import { createHash } from "node:crypto";
import { pool } from "@/lib/db";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { enqueue } from "@/lib/intelligence/jobs";
import { FREE_MAIL } from "@/lib/intelligence/matching";
import type { AutomationMode, SenderCategory, SourceType } from "@/lib/intelligence/types";

/**
 * Communication events: every message that may be read for a project, once, whatever channel it came through.
 * A new channel needs a way to register its messages here and to load their text (lib/intelligence/analysis.ts);
 * everything after that is shared. Nothing here calls the AI.
 */
type Db = Pick<typeof pool, "query">;
export type Automation = { mode: AutomationMode; portal: boolean; team: boolean; autoSince: Date | null; portalSince: Date | null; teamSince: Date | null };
/** What a project without settings does: what it did before these settings existed. */
const DEFAULTS: Automation = { mode: "REVIEW_ONLY", portal: false, team: false, autoSince: null, portalSince: null, teamSince: null };

export async function automationOf(projectId: string, db: Db = pool): Promise<Automation> {
  const { rows } = await db.query<{ mode: AutomationMode; portal_messages: boolean; team_discussion: boolean; auto_since: Date | null; portal_since: Date | null; team_since: Date | null }>(`SELECT * FROM project_automation WHERE project_id=$1`, [projectId]);
  const r = rows[0];
  return r ? { mode: r.mode, portal: r.portal_messages, team: r.team_discussion, autoSince: r.auto_since, portalSince: r.portal_since, teamSince: r.team_since } : DEFAULTS;
}

/** SQL: the mailbox owner still allows the AI to read this thread for this project. Checked before every read, AI call and automatic action. */
export const threadAllowed = (thread: string, project: string) => `EXISTS (SELECT 1 FROM email_thread at JOIN email_connection ac ON ac.id=at.connection_id AND ac.status='ACTIVE'
  JOIN app_user_role aur ON aur.user_id=ac.user_id AND aur.disabled_at IS NULL JOIN email_sync_preference ap ON ap.connection_id=ac.id AND ap.allow_ai_processing
  JOIN project_email_link al ON al.thread_id=at.id AND al.project_id=${project} AND al.status='CONFIRMED' AND al.shared WHERE at.id=${thread})`;

/** SQL on project_comment c + project_automation pa: this comment may be read by the AI now. */
export const commentAllowed = `c.deleted_at IS NULL AND pa.mode <> 'DISABLED' AND ((c.client_author_id IS NOT NULL AND pa.portal_messages AND c.created_at >= pa.portal_since)
  OR (c.author_id IS NOT NULL AND pa.team_discussion AND c.created_at >= pa.team_since AND NOT c.body LIKE '[% · from %approved by %'))`;

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const internal = () => (process.env.INTELLIGENCE_INTERNAL_DOMAINS ?? "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);

/** Who writes to this project on the client's side: its contacts, their company domains and its portal accounts. */
async function clientAddresses(projectId: string, db: Db) {
  const { rows } = await db.query<{ kind: string; value: string }>(`SELECT kind, lower(value) AS value FROM project_contact WHERE project_id=$1
    UNION SELECT 'ADDRESS', lower(a.email) FROM project_client pc JOIN client_account a ON a.id=pc.client_id WHERE pc.project_id=$1`, [projectId]);
  const own = internal();
  return (address: string): SenderCategory => {
    const a = address.toLowerCase(), domain = a.split("@")[1] ?? "";
    if (own.includes(domain)) return "TEAM";
    return rows.some((r) => (r.kind === "ADDRESS" ? r.value === a : r.value === domain && !FREE_MAIL.has(domain))) ? "CLIENT" : "OTHER";
  };
}

/** The newest messages of a long thread; what is older than that is history when the thread is first shared. */
const MAX_THREAD_MESSAGES = 60;
/** Registers a shared thread's messages for a project. Mail an earlier analysis already read counts as handled. */
export async function registerThread(threadId: string, projectId: string) {
  const [messages, before, category] = await Promise.all([
    pool.query<{ id: string; fingerprint: string; direction: string; from_address: string; sent_at: Date | null; body_hash: string; created_at: Date }>(
      `SELECT id, fingerprint, direction, from_address, sent_at, body_hash, created_at FROM email_message WHERE thread_id=$1 AND deleted_at IS NULL AND relevance='ELIGIBLE' ORDER BY sent_at DESC NULLS LAST, id DESC LIMIT ${MAX_THREAD_MESSAGES}`, [threadId]),
    pool.query<{ at: Date | null }>(`SELECT max(created_at) AS at FROM intelligence_analysis WHERE thread_id=$1 AND project_id=$2 AND status='COMPLETED'`, [threadId, projectId]),
    clientAddresses(projectId, pool),
  ]);
  const last = before.rows[0]?.at ? new Date(before.rows[0].at).getTime() : 0;
  for (const m of messages.rows) {
    const sender = m.direction === "INBOUND" ? category(m.from_address) : "TEAM", old = last > 0 && new Date(m.created_at).getTime() <= last;
    // the same email in a second mailbox is the same event; it moves there only when the first mailbox may no longer be read
    await pool.query(`INSERT INTO communication_event AS e (project_id,source_type,source_key,thread_id,email_message_id,sender_category,digest,occurred_at,state,reason,processed_at)
        VALUES($1,'EMAIL',$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $8='DONE' THEN now() END)
      ON CONFLICT (project_id,source_type,source_key) DO UPDATE SET thread_id=EXCLUDED.thread_id, email_message_id=EXCLUDED.email_message_id, sender_category=EXCLUDED.sender_category, digest=EXCLUDED.digest, state='NEW', reason=NULL, processed_at=NULL
        WHERE (e.thread_id=EXCLUDED.thread_id AND e.digest <> EXCLUDED.digest) OR (e.state='NEW' AND e.thread_id <> EXCLUDED.thread_id AND NOT ${threadAllowed("e.thread_id", "e.project_id")})`,
      [projectId, m.fingerprint, threadId, m.id, sender, m.body_hash, m.sent_at, old ? "DONE" : "NEW", old ? "EARLIER_ANALYSIS" : null]);
  }
}

/** The job that reads waiting discussion messages. A minute's delay lets a client finish a series of short messages. */
export const enqueueDiscussion = (projectId: string, key: string, delayMs = 60_000) =>
  enqueue("ANALYZE_DISCUSSION", { payload: { projectId }, idempotencyKey: `discussion:${projectId}:${key}`, runAfter: new Date(Date.now() + delayMs) });

async function insertComments(where: string, params: unknown[], limit: number) {
  const { rows } = await pool.query<{ project_id: string; id: string; body: string; client: boolean; created_at: Date }>(
    `SELECT c.id, c.project_id, c.body, c.client_author_id IS NOT NULL AS client, c.created_at FROM project_comment c JOIN project p ON p.id=c.project_id AND p.archived=false
     JOIN project_automation pa ON pa.project_id=c.project_id WHERE ${commentAllowed} AND ${where} AND NOT EXISTS (SELECT 1 FROM communication_event e WHERE e.comment_id=c.id) ORDER BY c.id LIMIT ${limit}`, params);
  for (const c of rows) await pool.query(`INSERT INTO communication_event(project_id,source_type,source_key,comment_id,sender_category,digest,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
    [c.project_id, c.client ? "PORTAL" : "DISCUSSION", String(c.id), c.id, c.client ? "CLIENT" : "TEAM", digest(c.body), c.created_at]);
  return rows;
}

/**
 * Called after a comment was saved. It never fails the comment: a message missed here (a crash, the AI switched off for a
 * while) is found by the sweep.
 */
export async function commentSaved(projectId: string, commentId: string) {
  try {
    const flags = intelligenceFlags();
    if (!flags.claude || !flags.suggestions) return;
    if ((await insertComments(`c.id=$1 AND c.project_id=$2`, [commentId, projectId], 1)).length) await enqueueDiscussion(projectId, commentId);
  } catch (error) { console.error("[intelligence] comment not queued; the sweep will pick it up", error instanceof Error ? error.name : "error"); }
}

/** Ties a website message to a project: a person's decision, which is what makes it readable for that project. */
export async function registerEnquiry(m: { id: number; email: string; message: string; createdAt: string }, projectId: string, userId: string, db: Db = pool) {
  const category = await clientAddresses(projectId, db);
  const { rowCount } = await db.query(`INSERT INTO communication_event(project_id,source_type,source_key,form_message_id,sender_category,digest,occurred_at,added_by) VALUES($1,'ENQUIRY',$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
    [projectId, String(m.id), m.id, category(m.email), digest(m.message), m.createdAt, userId]);
  return Boolean(rowCount);
}

/** Every quarter of an hour: comments that were never registered, and waiting messages that have no job. */
export async function sweepCommunication() {
  const flags = intelligenceFlags();
  if (!flags.claude || !flags.suggestions) return { registered: 0, requeued: 0 };
  const found = await insertComments(`c.created_at > now() - interval '14 days' AND c.created_at < now() - interval '2 minutes'`, [], 500);
  // a thread its owner no longer lets the AI read is not tried; a failed reading is, an hour later, then two, then three
  const waiting = await pool.query<{ project_id: string; thread_id: string | null; connection_id: string | null; top: string; tries: number }>(
    `SELECT e.project_id, e.thread_id, t.connection_id, max(e.id) AS top, sum(e.attempts)::int AS tries FROM communication_event e LEFT JOIN email_thread t ON t.id=e.thread_id
     JOIN project p ON p.id=e.project_id AND p.archived=false LEFT JOIN project_automation pa ON pa.project_id=e.project_id
     WHERE e.state='NEW' AND (e.reason IS DISTINCT FROM 'AI_ERROR' OR e.tried_at < now() - e.attempts * interval '1 hour') AND COALESCE(pa.mode,'') <> 'DISABLED'
       AND (e.thread_id IS NULL OR ($1 AND ${threadAllowed("e.thread_id", "e.project_id")}))
       AND NOT EXISTS (SELECT 1 FROM intelligence_job j WHERE j.status IN ('QUEUED','RUNNING') AND j.kind IN ('ANALYZE_THREAD','ANALYZE_DISCUSSION') AND j.payload->>'projectId'=e.project_id::text
         AND (j.kind='ANALYZE_DISCUSSION' OR j.payload->>'threadId'=e.thread_id::text) AND (j.kind='ANALYZE_DISCUSSION') = (e.thread_id IS NULL))
     GROUP BY e.project_id, e.thread_id, t.connection_id ORDER BY min(e.id) LIMIT 200`, [flags.claudeEmailProcessing]);
  for (const w of waiting.rows) await requeue(w, `sweep:${w.top}:${w.tries}`);
  // allowed by the policy but never applied, because the job that should have done it gave up
  const ready = await pool.query<{ project_id: string }>(`SELECT DISTINCT s.project_id FROM ai_project_suggestion s JOIN project p ON p.id=s.project_id AND p.archived=false WHERE s.automatic='READY' AND s.status='PENDING' AND s.created_at < now() - interval '5 minutes' LIMIT 100`);
  const { applyAutomatic } = await import("@/lib/intelligence/automatic");
  for (const r of ready.rows) await applyAutomatic(String(r.project_id));
  return { registered: found.length, requeued: waiting.rows.length };
}
export async function requeue(w: { project_id: string; thread_id: string | null; connection_id: string | null }, key: string) {
  if (w.thread_id) await enqueue("ANALYZE_THREAD", { connectionId: w.connection_id, payload: { threadId: String(w.thread_id), projectId: String(w.project_id) }, idempotencyKey: `analyze:${w.thread_id}:${w.project_id}:${key}` });
  else await enqueueDiscussion(String(w.project_id), key, 0);
}

/** A person asks to read the waiting messages again, after the AI failed or the budget was raised. */
export async function retryWaiting(projectId: string) {
  const { rows } = await pool.query<{ project_id: string; thread_id: string | null; connection_id: string | null }>(
    `WITH open AS (UPDATE communication_event SET reason=NULL, attempts=0 WHERE project_id=$1 AND state='NEW' RETURNING project_id, thread_id)
     SELECT DISTINCT o.project_id, o.thread_id, t.connection_id FROM open o LEFT JOIN email_thread t ON t.id=o.thread_id`, [projectId]);
  for (const w of rows) {
    // a job that waits for tomorrow's budget runs now instead of being queued twice
    const moved = await pool.query(`UPDATE intelligence_job SET run_after=now(), updated_at=now() WHERE status='QUEUED' AND payload->>'projectId'=$1 AND kind=$2 AND ($3::text IS NULL OR payload->>'threadId'=$3)`,
      [projectId, w.thread_id ? "ANALYZE_THREAD" : "ANALYZE_DISCUSSION", w.thread_id ? String(w.thread_id) : null]);
    if (!moved.rowCount) await requeue(w, "retry");
  }
  return { queued: rows.length };
}

/** Waiting messages that are dealt with now. One that another analysis handled in the meantime stays as that one left it. */
export async function markEvents(ids: string[], state: "DONE" | "SKIPPED", reason: string | null, analysisId: string | null = null, db: Db = pool) {
  if (ids.length) await db.query(`UPDATE communication_event SET state=$2, reason=$3, analysis_id=COALESCE($4::bigint, analysis_id), processed_at=now() WHERE id=ANY($1::bigint[]) AND state='NEW'`, [ids, state, reason, analysisId]);
}

/** After this many failed readings a person is asked to read the message. With the waits in between that is more than a day. */
export const MAX_ATTEMPTS = 8;
/** The reading did not happen: the messages keep waiting, and say why. Returns those that have failed too often. */
export async function keepWaiting(ids: string[], reason: "BUDGET" | "AI_ERROR" | null) {
  if (!ids.length) return [];
  const { rows } = await pool.query<{ id: string; attempts: number }>(`UPDATE communication_event SET reason=$2, attempts=attempts + CASE WHEN $2='AI_ERROR' THEN 1 ELSE 0 END, tried_at=now() WHERE id=ANY($1::bigint[]) AND state='NEW' RETURNING id, attempts`, [ids, reason]);
  return rows.filter((r) => reason === "AI_ERROR" && r.attempts >= MAX_ATTEMPTS).map((r) => String(r.id));
}

/** Messages waiting to be read and why, for the project's settings. */
export async function waitingMessages(projectId: string) {
  const { rows } = await pool.query<{ source_type: SourceType; reason: string | null; n: number }>(`SELECT source_type, reason, count(*)::int AS n FROM communication_event WHERE project_id=$1 AND state='NEW' GROUP BY source_type, reason`, [projectId]);
  return { total: rows.reduce((a, r) => a + r.n, 0), budget: rows.filter((r) => r.reason === "BUDGET").reduce((a, r) => a + r.n, 0), failed: rows.filter((r) => r.reason === "AI_ERROR").reduce((a, r) => a + r.n, 0) };
}
