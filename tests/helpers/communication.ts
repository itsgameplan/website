/** Building blocks for communication intelligence tests: a project with an approved plan, and messages through every channel. */
import { createHash } from "node:crypto";
import { PLAN, TASKS, type CommMessage } from "../fixtures/communication-scenarios";
import { addConnection, addProject, addTaskRow, addThread, shareThread } from "./seed";

type Pool = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount: number }> };
export const CLIENT = "pat@client.example";
const ADDRESS = { client: CLIENT, stranger: "joe@elsewhere.example", team: "pm@gameplan.example" } as const;

/** form_message belongs to the public website and has no schema file; only the columns the admin reads. */
export const FORM_TABLE = `CREATE TABLE IF NOT EXISTS form_message (id BIGSERIAL PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'contact', name TEXT NOT NULL, email TEXT NOT NULL, company TEXT, phone TEXT, answers JSONB NOT NULL DEFAULT '{}'::jsonb, notes TEXT,
  message TEXT NOT NULL, locale TEXT NOT NULL DEFAULT 'en', page TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;

export async function approvePlan(pool: Pool, projectId: string, scope: { approved: string[]; excluded: string[] } = PLAN, status = "APPLIED", revision: number | null = 1) {
  await pool.query(`INSERT INTO project_plan_import(project_id,plan_key,revision,status,source_kind,source_name,source_digest,proposal,applied_at) VALUES($1,'main',$2,$3,'JSON','plan.json',$4,$5::jsonb,now())`,
    [projectId, revision, status, createHash("sha256").update(JSON.stringify(scope) + status).digest("hex"), JSON.stringify({ scope, deliverables: [], milestones: [] })]);
}

export async function automate(pool: Pool, projectId: string, mode = "AUTO_CREATE_SAFE_TASKS", opts: { portal?: boolean; team?: boolean; since?: string } = {}) {
  const since = opts.since ?? new Date(Date.now() - 3_600_000).toISOString();
  await pool.query(`INSERT INTO project_automation(project_id,mode,portal_messages,team_discussion,auto_since,portal_since,team_since) VALUES($1,$2,$3,$4,$5,$5,$5)
    ON CONFLICT(project_id) DO UPDATE SET mode=EXCLUDED.mode, portal_messages=EXCLUDED.portal_messages, team_discussion=EXCLUDED.team_discussion, auto_since=EXCLUDED.auto_since`, [projectId, mode, opts.portal ?? true, opts.team ?? true, since]);
}

/** A running website project whose client is client.example, with an approved plan and automatic tasks on. */
export async function addWorkspace(pool: Pool, slug: string, members: { id: string; canEdit?: boolean; finance?: boolean }[], opts: { plan?: boolean; tasks?: readonly { title: string; status: string }[]; mode?: string } = {}) {
  const id = await addProject(pool, slug, `Hotel website ${slug}`, "Coral Hotel", members, { description: "Website for a hotel." });
  await pool.query(`INSERT INTO project_contact(project_id,kind,value) VALUES($1,'DOMAIN','client.example')`, [id]);
  if (opts.plan !== false) await approvePlan(pool, id);
  await automate(pool, id, opts.mode);
  const tasks = new Map<string, string>();
  for (const t of opts.tasks ?? TASKS) tasks.set(t.title, await addTaskRow(pool, id, t.title, { status: t.status }));
  await pool.query(`UPDATE project_task SET completed_at=now() - interval '5 days' WHERE project_id=$1 AND status='DONE'`, [id]);
  return { id, tasks };
}

/** A client portal account linked to the project. */
export async function addClient(pool: Pool, projectId: string, email = CLIENT, name = "Pat Client") {
  const { rows } = await pool.query(`INSERT INTO client_account(email,name,password_hash) VALUES($1,$2,'x') RETURNING id`, [email, name]);
  await pool.query(`INSERT INTO project_client(project_id,client_id) VALUES($1,$2)`, [projectId, rows[0].id]);
  return { id: String(rows[0].id), name, email };
}

const asFake = (m: CommMessage, subject: string) => ({ from: ADDRESS[m.from ?? "client"], to: [m.from === "team" ? CLIENT : "pm@gameplan.example"], subject, body: m.body, direction: m.from === "team" ? "OUTBOUND" as const : "INBOUND" as const, sentAt: m.at ?? new Date().toISOString() });
/** A new shared thread. */
export async function emailThread(pool: Pool, connection: string, projectId: string | null, messages: CommMessage[]) {
  const { threadId } = await addThread(pool, connection, messages.map((m) => asFake(m, "Website")));
  if (projectId) await shareThread(pool, threadId, projectId);
  return threadId;
}
/** One more message in a thread, as a sync would add it. */
export async function reply(pool: Pool, connection: string, threadId: string, message: CommMessage) {
  const m = asFake(message, "Re: Website"), extra = await addThread(pool, connection, [m]);
  await pool.query(`UPDATE email_message SET thread_id=$1 WHERE thread_id=$2`, [threadId, extra.threadId]);
  await pool.query(`DELETE FROM email_thread WHERE id=$1`, [extra.threadId]);
  await pool.query(`UPDATE email_thread SET content_hash=content_hash || $2, message_count=message_count+1, last_message_at=$3 WHERE id=$1`, [threadId, createHash("sha256").update(m.body).digest("hex").slice(0, 8), m.sentAt]);
}
export const connect = (pool: Pool, userId = "pm") => addConnection(pool, userId, { allowAi: true, allowSharing: true });
export const suggestionsOf = async (pool: Pool, projectId: string) => (await pool.query(`SELECT s.*, t.title AS target_task FROM ai_project_suggestion s LEFT JOIN project_task t ON t.id=s.target_id::bigint AND s.target_type='task' WHERE s.project_id=$1 ORDER BY s.id`, [projectId])).rows;
export const tasksOf = async (pool: Pool, projectId: string) => (await pool.query(`SELECT * FROM project_task WHERE project_id=$1 ORDER BY id`, [projectId])).rows;
