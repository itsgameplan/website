/**
 * Synthetic workspace data for integration tests. No real people, addresses or mail: every domain is a
 * reserved example domain (RFC 2606) and every message is invented.
 */
import { createHash } from "node:crypto";
import type { AppRole, AppUser } from "@/lib/permissions";

type Pool = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount: number }> };

export const ENV_ALL_ON = {
  PROJECT_INTELLIGENCE_ENABLED: "true", GMAIL_INTEGRATION_ENABLED: "true", CLAUDE_INTELLIGENCE_ENABLED: "true",
  CLAUDE_EMAIL_PROCESSING_ENABLED: "true", AI_PROJECT_SUGGESTIONS_ENABLED: "true", AI_PROJECT_SUMMARIES_ENABLED: "true",
  INTELLIGENCE_AI_PROVIDER: "mock", INTELLIGENCE_INTERNAL_DOMAINS: "gameplan.example",
  GOOGLE_OAUTH_CLIENT_ID: "test-client.apps.googleusercontent.com", GOOGLE_OAUTH_CLIENT_SECRET: "test-secret", GOOGLE_OAUTH_REDIRECT_URI: "http://localhost:3000/api/integrations/google/callback",
  INTELLIGENCE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
};
export function enableAll() { Object.assign(process.env, ENV_ALL_ON); }

export async function addUser(pool: Pool, id: string, role: AppRole, name = id): Promise<AppUser> {
  const email = `${id}@gameplan.example`;
  await pool.query(`INSERT INTO "user"(id,name,email) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [id, name, email]);
  await pool.query(`INSERT INTO app_user_role(user_id,role) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role, disabled_at=NULL`, [id, role]);
  return { id, name, email, role };
}

export async function addProject(pool: Pool, slug: string, title: string, client: string, members: { id: string; canEdit?: boolean; finance?: boolean }[], extra: { description?: string; due?: string } = {}) {
  const { rows } = await pool.query(`INSERT INTO project(slug,title,client_name,description,status,due_date) VALUES($1,$2,$3,$4,'ACTIVE',$5) RETURNING id`, [slug, title, client, extra.description ?? "", extra.due ?? null]);
  const id = String(rows[0].id);
  for (const m of members) await pool.query(`INSERT INTO project_member(project_id,user_id,can_edit,can_view_finance) VALUES($1,$2,$3,$4)`, [id, m.id, m.canEdit ?? false, m.finance ?? false]);
  return id;
}

export async function addMilestone(pool: Pool, projectId: string, title: string, due: string | null = null) {
  const { rows } = await pool.query(`INSERT INTO project_milestone(project_id,title,due_date) VALUES($1,$2,$3) RETURNING id`, [projectId, title, due]);
  return String(rows[0].id);
}
export async function addTaskRow(pool: Pool, projectId: string, title: string, extra: { assignee?: string; status?: string } = {}) {
  const { rows } = await pool.query(`INSERT INTO project_task(project_id,title,assignee_id,status) VALUES($1,$2,$3,$4) RETURNING id`, [projectId, title, extra.assignee ?? null, extra.status ?? "TODO"]);
  return String(rows[0].id);
}

export async function addConnection(pool: Pool, userId: string, opts: { allowAi?: boolean; allowSharing?: boolean } = {}) {
  const { rows } = await pool.query(`INSERT INTO email_connection(user_id,email_address,status,granted_scopes,refresh_token_ciphertext,connected_at) VALUES($1,$2,'ACTIVE',$3,'v1.x.x.x',now()) RETURNING id`,
    [userId, `${userId}@gameplan.example`, ["https://www.googleapis.com/auth/gmail.readonly"]]);
  const id = String(rows[0].id);
  await pool.query(`INSERT INTO email_sync_preference(connection_id,allow_ai_processing,allow_project_sharing,approved_domains) VALUES($1,$2,$3,'{client.example}')`, [id, opts.allowAi ?? true, opts.allowSharing ?? false]);
  await pool.query(`INSERT INTO email_sync_state(connection_id) VALUES($1)`, [id]);
  return id;
}

let counter = 0;
export type FakeMessage = { from: string; to?: string[]; subject: string; body: string; direction?: "INBOUND" | "OUTBOUND" | "INTERNAL"; sentAt?: string };
/** Stores a synthetic thread directly (bypassing Gmail) and returns its id. */
export async function addThread(pool: Pool, connectionId: string, messages: FakeMessage[]) {
  const gmailThreadId = `t${(++counter).toString(16).padStart(12, "0")}`;
  const { rows } = await pool.query(`INSERT INTO email_thread(connection_id,gmail_thread_id,subject) VALUES($1,$2,$3) RETURNING id`, [connectionId, gmailThreadId, messages[0].subject]);
  const threadId = String(rows[0].id);
  for (const m of messages) {
    const gid = `m${(++counter).toString(16).padStart(12, "0")}`;
    const hash = createHash("sha256").update(m.body).digest("hex");
    await pool.query(`INSERT INTO email_message(connection_id,thread_id,gmail_message_id,rfc822_message_id,fingerprint,direction,from_address,to_addresses,subject,sent_at,body_text,body_hash,snippet)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [connectionId, threadId, gid, `${gid}@mail.example`, hash, m.direction ?? "INBOUND", m.from, m.to ?? [], m.subject, m.sentAt ?? "2026-12-01T10:00:00Z", m.body, hash, m.body.slice(0, 120)]);
  }
  const participants = [...new Set(messages.flatMap((m) => [m.from, ...(m.to ?? [])]))];
  await pool.query(`UPDATE email_thread SET participants=$2, message_count=$3, last_message_at=$4, content_hash=$5 WHERE id=$1`,
    [threadId, participants, messages.length, messages[messages.length - 1].sentAt ?? "2026-12-01T10:00:00Z", createHash("sha256").update(messages.map((m) => m.body).join("|")).digest("hex")]);
  return { threadId, gmailThreadId };
}

export async function shareThread(pool: Pool, threadId: string, projectId: string) {
  await pool.query(`INSERT INTO project_email_link(project_id,thread_id,status,source,score,shared,decided_at) VALUES($1,$2,'CONFIRMED','MANUAL',100,true,now())`, [projectId, threadId]);
}
