import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { pool } from "@/lib/db";
import { hashPassword, randomPassword, verifyPassword } from "@/lib/passwords";
import { ProjectError } from "@/lib/projects";

/**
 * The client portal (/[lang]/client). Staff give a project's client contact portal access; that creates (or
 * reuses) a client account for the contact's email with a random password, shown to staff once. A client
 * signs in with it and sees, for each project they're linked to, only: progress, discussion (they can post)
 * and the activity log, plus the staging and production links. Nothing else (tasks detail, documents,
 * finance, team, email) is reachable from a client session. Demos opened for the same email show too.
 */

export const CLIENT_COOKIE = "gp_client";
export const SESSION_DAYS = 14;
const ID = /^[1-9]\d{0,18}$/;

export type ClientSession = { id: string; name: string; email: string };

const sha = (token: string) => createHash("sha256").update(token).digest("hex");

/* ───────────────────────── staff side: who has access ───────────────────────── */

export type PortalAccess = { clientId: string; email: string; name: string; grantedAt: string; lastLoginAt: string | null };

export async function listPortalAccess(projectId: string): Promise<PortalAccess[]> {
  const { rows } = await pool.query(
    `SELECT a.id, a.email, a.name, pc.created_at, a.last_login_at FROM project_client pc JOIN client_account a ON a.id=pc.client_id
     WHERE pc.project_id=$1 AND a.disabled_at IS NULL ORDER BY pc.created_at`, [projectId]);
  return rows.map((r) => ({ clientId: String(r.id), email: r.email, name: r.name, grantedAt: new Date(r.created_at).toISOString(), lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null }));
}

/**
 * Gives a project's client contact access to the portal. A new account gets a random password, returned once;
 * someone who already has an account (from another project) keeps their password, so `password` is null.
 */
export async function grantPortalAccess(projectId: string, contactId: string, actorId: string) {
  if (!ID.test(contactId)) throw new ProjectError("Contact not found.", 404);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const contact = (await client.query<{ id: string; name: string; value: string }>(
      `SELECT c.id, c.name, c.value FROM project_contact c JOIN project p ON p.id=c.project_id AND p.archived=false
       WHERE c.id=$1 AND c.project_id=$2 AND c.kind='ADDRESS'`, [contactId, projectId])).rows[0];
    if (!contact) throw new ProjectError("Contact not found.", 404);
    const existing = (await client.query<{ id: string; disabled_at: Date | null }>(
      `SELECT id, disabled_at FROM client_account WHERE lower(email)=lower($1) FOR UPDATE`, [contact.value])).rows[0];
    let password: string | null = null;
    let clientId: string;
    if (!existing) {
      password = randomPassword();
      clientId = String((await client.query<{ id: string }>(
        `INSERT INTO client_account(email,name,password_hash,created_by) VALUES($1,$2,$3,$4) RETURNING id`,
        [contact.value, contact.name || contact.value, await hashPassword(password), actorId])).rows[0].id);
    } else {
      clientId = String(existing.id);
      if (existing.disabled_at) {
        password = randomPassword();
        await client.query(`UPDATE client_account SET disabled_at=NULL, password_hash=$2, name=$3 WHERE id=$1`, [clientId, await hashPassword(password), contact.name || contact.value]);
      }
    }
    await client.query(`INSERT INTO project_client(project_id,client_id,contact_id,granted_by) VALUES($1,$2,$3,$4) ON CONFLICT(project_id,client_id) DO UPDATE SET contact_id=EXCLUDED.contact_id`,
      [projectId, clientId, contact.id, actorId]);
    await client.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'client.access_granted',$3)`, [projectId, actorId, JSON.stringify({ name: contact.name })]);
    await client.query("COMMIT");
    return { clientId, email: contact.value, name: contact.name, password };
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

async function linked(projectId: string, clientId: string) {
  if (!ID.test(clientId)) throw new ProjectError("Client not found.", 404);
  const { rows } = await pool.query<{ email: string; name: string }>(
    `SELECT a.email, a.name FROM project_client pc JOIN client_account a ON a.id=pc.client_id WHERE pc.project_id=$1 AND pc.client_id=$2 AND a.disabled_at IS NULL`, [projectId, clientId]);
  if (!rows[0]) throw new ProjectError("Client not found.", 404);
  return rows[0];
}

/** A new random password for a client on this project (signs them out everywhere). Returned once. */
export async function resetPortalPassword(projectId: string, clientId: string) {
  const who = await linked(projectId, clientId);
  const password = randomPassword();
  await pool.query(`UPDATE client_account SET password_hash=$2 WHERE id=$1`, [clientId, await hashPassword(password)]);
  await pool.query(`DELETE FROM client_session WHERE client_id=$1`, [clientId]);
  return { email: who.email, name: who.name, password };
}

/** Takes this project away from the client. With no projects left, their account is disabled and signed out. */
export async function revokePortalAccess(projectId: string, clientId: string, actorId: string) {
  const who = await linked(projectId, clientId);
  await pool.query(`DELETE FROM project_client WHERE project_id=$1 AND client_id=$2`, [projectId, clientId]);
  const left = await pool.query(`SELECT 1 FROM project_client WHERE client_id=$1 LIMIT 1`, [clientId]);
  if (!left.rowCount) {
    await pool.query(`UPDATE client_account SET disabled_at=now() WHERE id=$1`, [clientId]);
    await pool.query(`DELETE FROM client_session WHERE client_id=$1`, [clientId]);
  }
  await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'client.access_removed',$3)`, [projectId, actorId, JSON.stringify({ name: who.name })]);
}

/* ───────────────────────── client side: sign in and sessions ───────────────────────── */

export type ClientLogin =
  | { kind: "client"; token: string; expires: Date }
  | { kind: "invalid" };

/** Checks a client's email + password; on success opens a session (the raw token goes in an httpOnly cookie). */
export async function clientLogin(email: string, password: string): Promise<ClientLogin> {
  const { rows } = await pool.query<{ id: string; password_hash: string }>(
    `SELECT id, password_hash FROM client_account WHERE lower(email)=lower($1) AND disabled_at IS NULL`, [email]);
  const row = rows[0];
  // spend the same time when the email is unknown, so timing doesn't reveal which emails are clients
  const ok = await verifyPassword(password, row?.password_hash ?? "00:00");
  if (!row || !ok) return { kind: "invalid" };
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await pool.query(`INSERT INTO client_session(token_hash,client_id,expires_at) VALUES($1,$2,$3)`, [sha(token), row.id, expires]);
  await pool.query(`UPDATE client_account SET last_login_at=now() WHERE id=$1`, [row.id]);
  await pool.query(`DELETE FROM client_session WHERE client_id=$1 AND expires_at < now()`, [row.id]);
  return { kind: "client", token, expires };
}

export async function sessionClient(token: string | undefined | null): Promise<ClientSession | null> {
  if (!token || token.length > 100) return null;
  const { rows } = await pool.query<{ id: string; name: string; email: string }>(
    `SELECT a.id, a.name, a.email FROM client_session s JOIN client_account a ON a.id=s.client_id
     WHERE s.token_hash=$1 AND s.expires_at > now() AND a.disabled_at IS NULL`, [sha(token)]);
  return rows[0] ? { id: String(rows[0].id), name: rows[0].name, email: rows[0].email } : null;
}

export async function endSession(token: string | undefined | null) {
  if (token) await pool.query(`DELETE FROM client_session WHERE token_hash=$1`, [sha(token)]);
}

/* ───────────────────────── client side: what they can see ───────────────────────── */

export type ClientProjectCard = {
  id: string; title: string; client_name: string; status: string; start_date: string | null; due_date: string | null;
  staging_url: string | null; production_url: string | null; progress: number | null; tasks: number; done: number;
  next_milestone: { title: string; due_date: string | null } | null;
};
export type ClientDemo = { id: string; title: string; url: string; description: string | null; endsAt: string };

const dateStr = (d: Date | string | null) => (d == null ? null : d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

const CARD_SQL = `
  SELECT p.id, p.title, p.client_name, p.status, p.start_date, p.due_date, p.staging_url, p.production_url,
    COALESCE(t.total,0)::int AS total_weight, COALESCE(t.done,0)::int AS done_weight, COALESCE(t.n,0)::int AS tasks, COALESCE(t.done_n,0)::int AS done,
    (SELECT json_build_object('title',m.title,'due_date',m.due_date) FROM project_milestone m
      WHERE m.project_id=p.id AND EXISTS (SELECT 1 FROM project_task x WHERE x.milestone_id=m.id AND x.status<>'DONE')
      ORDER BY m.due_date NULLS LAST, m.position LIMIT 1) AS next_milestone
  FROM project_client pc JOIN project p ON p.id=pc.project_id AND p.archived=false
  LEFT JOIN (SELECT project_id, sum(weight) AS total, sum(weight) FILTER (WHERE status='DONE') AS done, count(*) AS n, count(*) FILTER (WHERE status='DONE') AS done_n
             FROM project_task GROUP BY project_id) t ON t.project_id=p.id
  WHERE pc.client_id=$1`;

const toCard = (r: Record<string, unknown>): ClientProjectCard => ({
  id: String(r.id), title: String(r.title), client_name: String(r.client_name), status: String(r.status),
  start_date: dateStr(r.start_date as Date | null), due_date: dateStr(r.due_date as Date | null),
  staging_url: (r.staging_url as string) || null, production_url: (r.production_url as string) || null,
  progress: Number(r.total_weight) ? Math.round((100 * Number(r.done_weight)) / Number(r.total_weight)) : null,
  tasks: Number(r.tasks), done: Number(r.done),
  next_milestone: r.next_milestone ? { title: (r.next_milestone as { title: string }).title, due_date: dateStr((r.next_milestone as { due_date: string | null }).due_date) } : null,
});

/** Projects this client is linked to, plus the demos opened for their email whose access window is open now. */
export async function clientHome(client: ClientSession) {
  const projects = (await pool.query(`${CARD_SQL} ORDER BY p.updated_at DESC NULLS LAST, p.id DESC`, [client.id])).rows.map(toCard);
  let demos: ClientDemo[] = [];
  const hasDemos = (await pool.query(`SELECT to_regclass('public.demo_guest') IS NOT NULL AS ok`)).rows[0]?.ok;
  if (hasDemos) {
    demos = (await pool.query(
      `SELECT d.id, d.title, d.url, d.description, g.ends_at FROM demo_guest g JOIN demo d ON d.id=g.demo_id
       WHERE lower(g.email)=lower($1) AND g.starts_at <= now() AND now() < g.ends_at ORDER BY d.title`, [client.email])).rows
      .map((r) => ({ id: String(r.id), title: r.title, url: r.url, description: r.description, endsAt: new Date(r.ends_at).toISOString() }));
  }
  return { projects, demos };
}

/** Throws 404 unless this client is linked to this (live) project. */
export async function requireClientProject(client: ClientSession, projectId: string) {
  if (!ID.test(projectId)) throw new ProjectError("Project not found.", 404);
  const row = (await pool.query(`${CARD_SQL} AND p.id=$2`, [client.id, projectId])).rows[0];
  if (!row) throw new ProjectError("Project not found.", 404);
  return toCard(row);
}

export type ClientMilestone = { id: string; title: string; due_date: string | null; tasks: number; done: number };
export type ClientComment = { id: string; author: string; fromClient: boolean; mine: boolean; body: string | null; created_at: string; edited: boolean };
export type ClientActivity = { id: string; action: string; who: string | null; detail: string | null; created_at: string };

/** Activity a client may see: progress on the work itself, never finance, team, documents, email or access changes. */
const CLIENT_ACTIONS = ["project.created", "project.updated", "milestone.created", "milestone.updated", "milestone.deleted", "task.created", "task.updated", "task.deleted", "COMMENT_ADDED"];

export async function clientProject(client: ClientSession, projectId: string) {
  const project = await requireClientProject(client, projectId);
  const [milestones, statuses, comments, activity] = await Promise.all([
    pool.query(`SELECT m.id, m.title, m.due_date, count(t.id)::int AS tasks, count(t.id) FILTER (WHERE t.status='DONE')::int AS done
                FROM project_milestone m LEFT JOIN project_task t ON t.milestone_id=m.id WHERE m.project_id=$1
                GROUP BY m.id ORDER BY m.due_date NULLS LAST, m.position, m.id`, [projectId]),
    pool.query(`SELECT status, count(*)::int AS n FROM project_task WHERE project_id=$1 GROUP BY status`, [projectId]),
    pool.query(`SELECT c.id, CASE WHEN c.deleted_at IS NULL THEN c.body END AS body, c.created_at, c.edited_at, c.client_author_id,
                  COALESCE(u.name, ca.name) AS author
                FROM project_comment c LEFT JOIN "user" u ON u.id=c.author_id LEFT JOIN client_account ca ON ca.id=c.client_author_id
                WHERE c.project_id=$1 ORDER BY c.created_at ASC LIMIT 500`, [projectId]),
    pool.query(`SELECT a.id, a.action, a.metadata, a.created_at, u.name AS actor
                FROM project_activity a LEFT JOIN "user" u ON u.id=a.actor_id
                WHERE a.project_id=$1 AND a.action = ANY($2::text[]) ORDER BY a.created_at DESC LIMIT 60`, [projectId, CLIENT_ACTIONS]),
  ]);
  return {
    project,
    milestones: milestones.rows.map((m) => ({ id: String(m.id), title: m.title, due_date: dateStr(m.due_date), tasks: m.tasks, done: m.done })) as ClientMilestone[],
    statusCounts: Object.fromEntries(statuses.rows.map((r) => [r.status, r.n])) as Record<string, number>,
    comments: comments.rows.map((c) => ({
      id: String(c.id), author: c.author ?? "Former member", fromClient: c.client_author_id != null, mine: String(c.client_author_id) === client.id,
      body: c.body, created_at: new Date(c.created_at).toISOString(), edited: Boolean(c.edited_at),
    })) as ClientComment[],
    activity: activity.rows.map((a) => {
      const meta = (a.metadata ?? {}) as Record<string, unknown>;
      const detail = typeof meta.title === "string" ? meta.title : typeof meta.status === "string" ? meta.status : null;
      const who = a.actor ?? (typeof meta.client === "string" ? meta.client : null);
      return { id: String(a.id), action: a.action, who, detail, created_at: new Date(a.created_at).toISOString() };
    }) as ClientActivity[],
  };
}

/** A client writes in their project's discussion; the project team is notified. */
export async function addClientComment(client: ClientSession, projectId: string, body: unknown) {
  await requireClientProject(client, projectId);
  const text = typeof body === "string" ? body.trim() : "";
  if (!text || text.length > 5000) throw new ProjectError("Message must be 1–5000 characters.");
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const id = String((await db.query<{ id: string }>(`INSERT INTO project_comment(project_id,author_id,client_author_id,body) VALUES($1,NULL,$2,$3) RETURNING id`, [projectId, client.id, text])).rows[0].id);
    await db.query(`INSERT INTO project_notification(user_id,project_id,kind,title,href)
      SELECT pm.user_id,$1,'CLIENT_COMMENT',$2,$3 FROM project_member pm WHERE pm.project_id=$1`,
      [projectId, `${client.name} wrote in the project discussion`.slice(0, 200), `/admin/projects/${projectId}?tab=discussion#comment-${id}`]);
    await db.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,NULL,'COMMENT_ADDED',$2::jsonb)`, [projectId, JSON.stringify({ commentId: id, client: client.name })]);
    await db.query("COMMIT");
    return id;
  } catch (error) { await db.query("ROLLBACK"); throw error; } finally { db.release(); }
}
