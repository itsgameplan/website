import { pool } from "@/lib/db";
import { isAdmin, type AppUser } from "@/lib/permissions";
import { AccessError, freshUser, isId, projectAccess, requireThreadOwner, visibleProjectIds } from "@/lib/intelligence/access";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { hasSendScope } from "@/lib/intelligence/google-oauth";
import { AiBusyError, AiResponseError, getProvider, meteredCall } from "@/lib/intelligence/ai/provider";
import { prepareBrief, prepareDraft, type Brief, type BriefActionType, type BriefInput } from "@/lib/intelligence/ai/brief";
import { assignThread, ignoreThread } from "@/lib/intelligence/mailbox";
import { notifyUser } from "@/lib/intelligence/notify";

/**
 * Messages → Email: the signed-in member's own synced Gmail, as an inbox to work through. Everything here is
 * owner-only (a thread is read through its connection's user_id), so nobody sees another member's mail here,
 * whatever their role. Mail still gets in only through the member's sync rules (lib/intelligence/eligibility.ts).
 *
 * AI briefs follow the same two gates as thread analysis: the workspace flag for AI on email
 * (CLAUDE_EMAIL_PROCESSING_ENABLED) and the member's own "Allow AI processing" setting.
 */
const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));
const clip = (s: unknown, n: number) => String(s ?? "").replace(/\s+$/, "").slice(0, n);

type Conn = { id: string; status: string; email_address: string | null; granted_scopes: string[] | null; last_sync_at: Date | null; allow_ai: boolean; approved_domains: string[] };

async function connectionOf(userId: string) {
  const { rows } = await pool.query<Conn>(
    `SELECT c.id, c.status, c.email_address, c.granted_scopes, c.last_sync_at, COALESCE(p.allow_ai_processing,false) AS allow_ai, COALESCE(p.approved_domains,'{}') AS approved_domains
     FROM email_connection c LEFT JOIN email_sync_preference p ON p.connection_id=c.id WHERE c.user_id=$1 AND c.provider='GMAIL'`, [userId]);
  const c = rows[0];
  return c && !["DISCONNECTED", "REVOKED", "PENDING"].includes(c.status) ? c : null;
}

/** The member's approved domains: their own sync list plus the client contacts and tracked domains of their projects. */
async function approvedDomainsFor(userId: string, conn: Conn) {
  const { rows } = await pool.query<{ domain: string }>(
    `SELECT DISTINCT CASE c.kind WHEN 'DOMAIN' THEN lower(c.value) ELSE split_part(lower(c.value),'@',2) END AS domain
     FROM project_contact c JOIN project p ON p.id=c.project_id AND p.archived=false
     WHERE c.tracked_by=$1 OR EXISTS (SELECT 1 FROM project_member m WHERE m.project_id=c.project_id AND m.user_id=$1)`, [userId]);
  return [...new Set([...conn.approved_domains.map((d) => d.toLowerCase()), ...rows.map((r) => r.domain)])].filter(Boolean).sort();
}

export type AiState = "on" | "needs_permission" | "off";
const aiState = (conn: Pick<Conn, "allow_ai">): AiState => (!intelligenceFlags().claudeEmailProcessing ? "off" : conn.allow_ai ? "on" : "needs_permission");

export const EMAIL_VIEWS = ["inbox", "all", "done"] as const;
export type EmailView = (typeof EMAIL_VIEWS)[number];
export type InboxQuery = { view?: EmailView; domain?: string; approvedOnly?: boolean; project?: string; q?: string; page?: number };

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const PAGE = 25;
/** Part of a stored brief's hash: raise it when the brief's format changes, so older ones are rewritten when opened. */
const BRIEF_VERSION = "v2:";

/** threads of one connection with their latest message; `waiting` = the other side wrote last and it is not marked done */
const BASE = `SELECT t.id, t.subject, t.participants, t.message_count, t.last_message_at, t.match_state, t.handled_at, t.content_hash,
    lm.direction AS last_direction, lm.from_address, lm.from_name, lm.snippet,
    (lm.direction='INBOUND' AND (t.handled_at IS NULL OR t.handled_at < t.last_message_at)) AS waiting
  FROM email_thread t
  LEFT JOIN LATERAL (SELECT m.direction, m.from_address, m.from_name, m.snippet FROM email_message m
    WHERE m.thread_id=t.id AND m.deleted_at IS NULL AND m.relevance='ELIGIBLE' ORDER BY m.sent_at DESC NULLS LAST, m.id DESC LIMIT 1) lm ON true
  WHERE t.connection_id=$1 AND t.message_count > 0 AND t.match_state <> 'IGNORED'`;

export async function emailInbox(user: AppUser, query: InboxQuery = {}) {
  const flags = intelligenceFlags();
  const conn = await connectionOf(user.id);
  const base = { gmailAvailable: flags.gmail, aiMode: flags.claudeLive ? "live" : flags.mockAi && flags.claude ? "mock" : "off", sendAvailable: flags.gmailSend };
  if (!conn) return { ...base, connected: false as const };

  const own = (conn.email_address ?? "").toLowerCase();
  const approved = await approvedDomainsFor(user.id, conn);
  const visible = await visibleProjectIds(user);
  const view: EmailView = EMAIL_VIEWS.includes(query.view as EmailView) ? (query.view as EmailView) : "inbox";
  const page = Math.max(1, Math.min(10_000, Math.floor(query.page || 1)));

  const params: unknown[] = [conn.id];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const filters: string[] = [];
  if (view === "inbox") filters.push("b.waiting");
  if (view === "done") filters.push("NOT COALESCE(b.waiting,false)");
  const domain = (query.domain ?? "").trim().toLowerCase().replace(/^@/, "");
  if (domain) { if (domain.length > 253) throw new AccessError("Invalid domain.", 400); filters.push(`EXISTS (SELECT 1 FROM unnest(b.participants) a WHERE split_part(lower(a),'@',2) = ${p(domain)})`); }
  if (query.approvedOnly) filters.push(`EXISTS (SELECT 1 FROM unnest(b.participants) a WHERE lower(a) <> ${p(own)} AND split_part(lower(a),'@',2) = ANY(${p(approved)}::text[]))`);
  if (query.project === "none") filters.push(`NOT EXISTS (SELECT 1 FROM project_email_link l WHERE l.thread_id=b.id AND l.status='CONFIRMED')`);
  else if (query.project) {
    if (!isId(query.project)) throw new AccessError("Project not found.", 404);
    filters.push(`EXISTS (SELECT 1 FROM project_email_link l WHERE l.thread_id=b.id AND l.status='CONFIRMED' AND l.project_id = ${p(query.project)})`);
  }
  const q = (query.q ?? "").trim().slice(0, 160);
  if (q) { const v = p(like(q)); filters.push(`(b.subject ILIKE ${v} OR COALESCE(b.from_address,'') ILIKE ${v} OR COALESCE(b.from_name,'') ILIKE ${v} OR COALESCE(b.snippet,'') ILIKE ${v} OR EXISTS (SELECT 1 FROM unnest(b.participants) a WHERE a ILIKE ${v}))`); }
  const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const vis = p(visible);

  const [list, total, counts, domains, projects] = await Promise.all([
    pool.query(`WITH b AS (${BASE})
      SELECT b.*, br.summary, br.needs_reply, br.urgency, br.actions, (br.content_hash = '${BRIEF_VERSION}' || b.content_hash) AS brief_fresh,
        COALESCE((SELECT json_agg(json_build_object('projectId', l.project_id::text, 'projectTitle', pr.title, 'status', l.status, 'shared', l.shared) ORDER BY l.score DESC)
          FROM project_email_link l JOIN project pr ON pr.id=l.project_id AND pr.archived=false
          WHERE l.thread_id=b.id AND l.status<>'REJECTED' AND (${vis}::bigint[] IS NULL OR l.project_id = ANY(${vis}::bigint[]))), '[]'::json) AS links
      FROM b LEFT JOIN email_thread_brief br ON br.thread_id=b.id ${where}
      ORDER BY b.last_message_at DESC NULLS LAST, b.id DESC LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, params),
    pool.query<{ n: number }>(`WITH b AS (${BASE}) SELECT count(*)::int AS n FROM b ${where}`, params.slice(0, params.length - 1)),
    pool.query<{ inbox: number; all: number }>(`WITH b AS (${BASE}) SELECT count(*) FILTER (WHERE b.waiting)::int AS inbox, count(*)::int AS all FROM b`, [conn.id]),
    pool.query<{ domain: string; n: number }>(`WITH b AS (${BASE}) SELECT split_part(lower(a),'@',2) AS domain, count(DISTINCT b.id)::int AS n FROM b, unnest(b.participants) a
      WHERE lower(a) <> $2 AND position('@' in a) > 0 GROUP BY 1 ORDER BY n DESC, 1 LIMIT 40`, [conn.id, own]),
    pool.query<{ id: string; title: string }>(`SELECT id, title FROM project WHERE archived=false AND ($1::bigint[] IS NULL OR id = ANY($1::bigint[])) ORDER BY title LIMIT 2000`, [visible]),
  ]);
  const c = counts.rows[0] ?? { inbox: 0, all: 0 };
  return {
    ...base, connected: true as const,
    connection: { email: conn.email_address, status: conn.status, needsReconnect: conn.status !== "ACTIVE", lastSyncAt: iso(conn.last_sync_at) },
    ai: aiState(conn), sendGranted: hasSendScope(conn.granted_scopes),
    view, page, pageSize: PAGE, total: total.rows[0]?.n ?? 0,
    counts: { inbox: c.inbox, all: c.all, done: c.all - c.inbox },
    domains: domains.rows.map((d) => ({ domain: d.domain, count: d.n, approved: approved.includes(d.domain) })),
    approvedDomains: approved,
    projects: projects.rows.map((r) => ({ id: String(r.id), title: r.title })),
    threads: list.rows.map((r) => ({
      id: String(r.id), subject: r.subject as string, messageCount: r.message_count as number, lastMessageAt: iso(r.last_message_at), lastDirection: r.last_direction as string | null,
      from: r.from_address as string | null, fromName: r.from_name as string | null, snippet: r.snippet as string | null, waiting: Boolean(r.waiting), handled: Boolean(r.handled_at),
      links: r.links as { projectId: string; projectTitle: string; status: string; shared: boolean }[],
      brief: r.summary == null ? null : { summary: r.summary as string, needsReply: Boolean(r.needs_reply), urgency: r.urgency as string, actionCount: Array.isArray(r.actions) ? r.actions.length : 0, fresh: Boolean(r.brief_fresh) },
    })),
  };
}
export type EmailInboxData = Awaited<ReturnType<typeof emailInbox>>;

/* ───────────── one thread ───────────── */

export type StoredAction = { type: BriefActionType; label: string; detail: string; projectId: string | null; projectTitle: string | null; taskTitle: string | null };
type BriefRow = { summary: string; needs_reply: boolean; urgency: string; actions: unknown; provider: string; model: string; created_at: Date; content_hash: string };

const toBrief = (b: BriefRow, threadHash: string) => ({
  summary: b.summary, needsReply: b.needs_reply, urgency: b.urgency, provider: b.provider, at: iso(b.created_at), fresh: b.content_hash === BRIEF_VERSION + threadHash,
  actions: (typeof b.actions === "string" ? JSON.parse(b.actions) : b.actions ?? []) as StoredAction[],
});

async function storedBrief(threadId: string) {
  const { rows } = await pool.query<BriefRow & { thread_hash: string }>(`SELECT b.*, t.content_hash AS thread_hash FROM email_thread_brief b JOIN email_thread t ON t.id=b.thread_id WHERE b.thread_id=$1`, [threadId]);
  return rows[0] ? toBrief(rows[0], rows[0].thread_hash) : null;
}

/** The thread as its owner reads it: messages oldest first, the projects it is filed under, and its stored brief. */
export async function emailThread(user: AppUser, threadId: string) {
  await requireThreadOwner(user, threadId);
  const visible = await visibleProjectIds(user);
  const [t, msgs, links, brief] = await Promise.all([
    pool.query(`SELECT id, subject, participants, match_state, last_message_at, handled_at FROM email_thread WHERE id=$1`, [threadId]),
    pool.query(`SELECT m.id, m.direction, m.from_address, m.from_name, m.to_addresses, m.sent_at, m.body_text FROM email_message m
      WHERE m.thread_id=$1 AND m.deleted_at IS NULL AND m.relevance='ELIGIBLE' ORDER BY m.sent_at NULLS FIRST, m.id`, [threadId]),
    pool.query(`SELECT l.project_id, p.title, l.status, l.shared FROM project_email_link l JOIN project p ON p.id=l.project_id AND p.archived=false
      WHERE l.thread_id=$1 AND l.status<>'REJECTED' AND ($2::bigint[] IS NULL OR l.project_id = ANY($2::bigint[])) ORDER BY l.score DESC`, [threadId, visible]),
    storedBrief(threadId),
  ]);
  const conn = await connectionOf(user.id);
  return {
    thread: { id: String(t.rows[0].id), subject: t.rows[0].subject as string, participants: t.rows[0].participants as string[], lastMessageAt: iso(t.rows[0].last_message_at), handled: Boolean(t.rows[0].handled_at), ignored: t.rows[0].match_state === "IGNORED" },
    messages: msgs.rows.map((m) => ({ id: String(m.id), direction: m.direction as string, from: m.from_address as string, fromName: m.from_name as string, to: m.to_addresses as string[], sentAt: iso(m.sent_at), text: String(m.body_text) })),
    links: links.rows.map((l) => ({ projectId: String(l.project_id), projectTitle: l.title as string, status: l.status as string, shared: Boolean(l.shared) })),
    brief, ai: conn ? aiState(conn) : ("off" as AiState),
  };
}

/* ───────────── AI brief ───────────── */

async function briefInput(threadId: string, owner: AppUser) {
  const [t, msgs, links, visible] = await Promise.all([
    pool.query<{ subject: string; content_hash: string; email_address: string | null }>(`SELECT t.subject, t.content_hash, c.email_address FROM email_thread t JOIN email_connection c ON c.id=t.connection_id WHERE t.id=$1`, [threadId]),
    pool.query<{ direction: string; from_address: string; from_name: string; sent_at: Date | null; body_text: string }>(
      `SELECT direction, from_address, from_name, sent_at, body_text FROM (SELECT * FROM email_message WHERE thread_id=$1 AND deleted_at IS NULL AND relevance='ELIGIBLE' ORDER BY sent_at DESC NULLS LAST, id DESC LIMIT 8) m ORDER BY sent_at NULLS FIRST, id`, [threadId]),
    pool.query<{ project_id: string }>(`SELECT project_id FROM project_email_link WHERE thread_id=$1 AND status='CONFIRMED'`, [threadId]),
    visibleProjectIds(owner),
  ]);
  const projects = await pool.query<{ id: string; title: string; client_name: string }>(
    `SELECT id, title, client_name FROM project WHERE archived=false AND status <> 'CANCELLED' AND ($1::bigint[] IS NULL OR id = ANY($1::bigint[])) ORDER BY updated_at DESC LIMIT 60`, [visible]);
  const refs = new Map(projects.rows.map((p, i) => [`P${i + 1}`, { id: String(p.id), title: p.title }]));
  const refOf = new Map([...refs].map(([ref, p]) => [p.id, ref]));
  const input: BriefInput = {
    owner: { name: owner.name, address: t.rows[0].email_address ?? owner.email },
    subject: t.rows[0].subject,
    emails: msgs.rows.map((m) => ({ direction: m.direction, from: m.from_address, fromName: m.from_name, date: iso(m.sent_at), text: m.body_text })),
    projects: projects.rows.map((p, i) => ({ ref: `P${i + 1}`, title: p.title, client: p.client_name })),
    linkedRefs: links.rows.map((l) => refOf.get(String(l.project_id))).filter((r): r is string => Boolean(r)),
  };
  return { input, refs, hash: t.rows[0].content_hash, linked: links.rows.map((l) => String(l.project_id)) };
}

/**
 * Model output → what is stored: refs mapped back to real projects, unknown refs dropped, lengths capped. Keeps the
 * one action to recommend: replying when an answer is expected, otherwise the first one that is possible.
 */
export function normaliseBrief(out: Brief, refs: Map<string, { id: string; title: string }>, linked: string[]) {
  const actions: StoredAction[] = [];
  for (const a of out.actions.slice(0, 6)) {
    let project = a.projectRef ? refs.get(a.projectRef.trim().toUpperCase()) ?? null : null;
    if (a.type === "ASSIGN_PROJECT" && (!project || linked.includes(project.id))) continue;
    if (a.type === "CREATE_TASK") {
      project ??= [...refs.values()].find((p) => p.id === linked[0]) ?? null;
      if (!project || !a.taskTitle?.trim()) continue;
    }
    if (a.type === "REPLY" && !out.needsReply) continue;
    if (actions.some((x) => x.type === a.type && x.projectId === (project?.id ?? null))) continue;
    const scoped = a.type === "ASSIGN_PROJECT" || a.type === "CREATE_TASK";
    actions.push({ type: a.type, label: clip(a.label, 80) || a.type, detail: clip(a.detail, 240), projectId: scoped ? project!.id : null, projectTitle: scoped ? project!.title : null, taskTitle: a.type === "CREATE_TASK" ? clip(a.taskTitle, 160) : null });
  }
  const plain = { projectId: null, projectTitle: null, taskTitle: null };
  const best = out.needsReply
    ? actions.find((a) => a.type === "REPLY") ?? { type: "REPLY" as const, label: "Reply", detail: "The latest message is waiting for your answer.", ...plain }
    : actions[0] ?? { type: "MARK_DONE" as const, label: "Mark as done", detail: "Nothing is waiting on you.", ...plain };
  return { summary: clip(out.summary.replace(/\s+/g, " ").trim(), 400), needsReply: out.needsReply, urgency: out.urgency, actions: [best] };
}

const BRIEF_WAIT_MS = 45_000;
const briefKey = (threadId: string) => `email:brief:${threadId}`;

/**
 * One brief per thread at a time: the same thread open in two tabs, or opened while the worker writes its brief,
 * waits for that request and shares its result instead of paying for a second one.
 */
async function generateBrief(threadId: string, owner: AppUser) {
  const started = Date.now();
  try { return await writeBrief(threadId, owner, true); }
  catch (error) {
    if (!(error instanceof AiBusyError)) throw error;
    // the brief is stored just after its reservation goes, so look a few times more once it is gone
    for (let gone = 0; gone < 6 && Date.now() - started < BRIEF_WAIT_MS;) {
      await new Promise((r) => setTimeout(r, 300));
      if ((await pool.query(`SELECT 1 FROM ai_budget_reservation WHERE request_key=$1 AND expires_at > now()`, [briefKey(threadId)])).rowCount) continue;
      const brief = await storedBrief(threadId);
      if (brief?.fresh) return brief;
      gone++;
    }
    throw error;
  }
}

async function writeBrief(threadId: string, owner: AppUser, interactive: boolean) {
  const { input, refs, hash, linked } = await briefInput(threadId, owner);
  if (!input.emails.length) throw new AccessError("This thread has no readable messages.", 409);
  const provider = await getProvider();
  const ai = prepareBrief(provider.name, input, interactive);
  const result = await meteredCall({ projectId: null, userId: owner.id, analysisId: null, provider: provider.name, purpose: "email:brief", requestKey: briefKey(threadId), lane: interactive ? "interactive" : "background" }, ai.size, ai.run);
  const b = normaliseBrief(result.output, refs, linked);
  await pool.query(
    `INSERT INTO email_thread_brief(thread_id,content_hash,summary,needs_reply,urgency,actions,provider,model) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
     ON CONFLICT(thread_id) DO UPDATE SET content_hash=EXCLUDED.content_hash, summary=EXCLUDED.summary, needs_reply=EXCLUDED.needs_reply, urgency=EXCLUDED.urgency,
       actions=EXCLUDED.actions, reply_draft='', provider=EXCLUDED.provider, model=EXCLUDED.model, created_at=now()`,
    [threadId, BRIEF_VERSION + hash, b.summary, b.needsReply, b.urgency, JSON.stringify(b.actions), provider.name, result.model.slice(0, 100)]);
  return (await storedBrief(threadId))!;
}

/** Owner of the thread, with both AI gates open. */
async function requireAi(user: AppUser, threadId: string) {
  await requireThreadOwner(user, threadId);
  const conn = await connectionOf(user.id);
  const state = conn ? aiState(conn) : "off";
  if (state === "off") throw new AccessError("AI on email is not enabled for this workspace.", 409);
  if (state === "needs_permission") throw new AccessError("Allow AI processing of your email first.", 409);
}

/** Writes a reply draft for the member to send or edit. Nothing is stored or sent here. */
export async function draftReply(user: AppUser, threadId: string) {
  await requireAi(user, threadId);
  const { input } = await briefInput(threadId, user);
  if (!input.emails.some((e) => e.direction === "INBOUND")) throw new AccessError("There is no one to reply to in this thread yet.", 409);
  const provider = await getProvider();
  const ai = prepareDraft(provider.name, input);
  const result = await meteredCall({ projectId: null, userId: user.id, analysisId: null, provider: provider.name, purpose: "email:draft", requestKey: `email:draft:${threadId}`, lane: "interactive" }, ai.size, ai.run);
  const draft = clip(result.output.reply, 8000).trim();
  if (!draft) throw new AiResponseError("The AI returned an empty draft. Try again.", true);
  return { draft };
}

/** The brief for a thread the member opened: the stored one while the thread is unchanged, otherwise a new one. */
export async function ensureBrief(user: AppUser, threadId: string, force = false) {
  await requireAi(user, threadId);
  const existing = await storedBrief(threadId);
  if (existing?.fresh && !force) return existing;
  return generateBrief(threadId, user);
}

/* ───────────── one-click actions ───────────── */

export async function setHandled(user: AppUser, threadId: string, handled: boolean) {
  await requireThreadOwner(user, threadId);
  await pool.query(`UPDATE email_thread SET handled_at=${handled ? "now()" : "NULL"}, updated_at=now() WHERE id=$1`, [threadId]);
  return { handled };
}

/**
 * The recommended action under a summary, and the same buttons by hand. Each one is something the member could do by hand and runs with their own rights:
 * filing a thread shares it with the project (so it shows on that project's Communications tab and is analysed),
 * and creating a task needs edit rights on that project.
 */
export async function runThreadAction(user: AppUser, threadId: string, input: Record<string, unknown>) {
  await requireThreadOwner(user, threadId);
  const action = String(input.action ?? "");
  if (action === "assign") {
    const projectId = String(input.projectId ?? "");
    if (!isId(projectId)) throw new AccessError("Choose a project.", 400);
    await assignThread(user, threadId, [projectId], input.share !== false);
    return { done: "assigned", projectId };
  }
  if (action === "task") {
    const projectId = String(input.projectId ?? ""), title = clip(input.title, 160).trim();
    if (!isId(projectId)) throw new AccessError("Choose a project.", 400);
    if (!title) throw new AccessError("Add a task title.", 400);
    if (!(await projectAccess(user, projectId)).edit) throw new AccessError("You need edit access to that project to add a task.", 403);
    const t = await pool.query<{ subject: string }>(`SELECT subject FROM email_thread WHERE id=$1`, [threadId]);
    // loaded here, not at the top: the worker imports this module for briefs and must not load the project write services
    const { addTask } = await import("@/lib/projects");
    const taskId = await addTask(projectId, { title, description: `From email: ${clip(t.rows[0]?.subject, 200) || "(no subject)"}` }, user.id);
    return { done: "task", projectId, taskId };
  }
  if (action === "ignore") { await ignoreThread(user, threadId, "sender"); return { done: "ignored" }; }
  if (action === "done" || action === "undone") { await setHandled(user, threadId, action === "done"); return { done: action }; }
  throw new AccessError("Unknown action.", 400);
}

/* ───────────── worker: brief new mail and tell its owner ───────────── */

/**
 * Runs once for each new inbound email (job EMAIL_BRIEF, queued by the importer). Writes the brief when both AI
 * gates are open, then adds one notification for the mailbox owner; a failed or disabled AI never holds the
 * notification back. Unread notifications of the same kind are grouped by notifyUser.
 */
export async function briefAndNotify(threadId: string) {
  if (!isId(String(threadId))) return { status: "SKIPPED", reason: "bad thread id" };
  const { rows } = await pool.query<{ owner: string; subject: string; match_state: string; allow_ai: boolean; status: string; direction: string | null; from_address: string | null; from_name: string | null }>(
    `SELECT c.user_id AS owner, c.status, t.subject, t.match_state, COALESCE(p.allow_ai_processing,false) AS allow_ai, lm.direction, lm.from_address, lm.from_name
     FROM email_thread t JOIN email_connection c ON c.id=t.connection_id LEFT JOIN email_sync_preference p ON p.connection_id=c.id
     LEFT JOIN LATERAL (SELECT direction, from_address, from_name FROM email_message m WHERE m.thread_id=t.id AND m.deleted_at IS NULL AND m.relevance='ELIGIBLE' ORDER BY sent_at DESC NULLS LAST, id DESC LIMIT 1) lm ON true
     WHERE t.id=$1`, [threadId]);
  const t = rows[0];
  if (!t || t.status !== "ACTIVE" || t.match_state === "IGNORED") return { status: "SKIPPED", reason: "thread unavailable or ignored" };
  const owner = await freshUser(t.owner);
  if (!owner) return { status: "SKIPPED", reason: "owner inactive" };

  let brief: Awaited<ReturnType<typeof storedBrief>> = null;
  if (aiState(t) === "on") {
    // several new messages in one thread, or a job that runs again, queue this more than once: one brief per state of the thread
    try { brief = await storedBrief(String(threadId)); if (!brief?.fresh) { brief = null; brief = await writeBrief(String(threadId), owner, false); } }
    catch (error) { console.warn("[intelligence] email brief failed", { threadId: String(threadId), error: error instanceof Error ? error.name : "error" }); }
  }
  if (t.direction !== "INBOUND") return { status: "COMPLETED", notified: false, briefed: Boolean(brief) };
  const who = t.from_name?.trim() || t.from_address || "someone";
  const subject = t.subject?.trim() || "(no subject)";
  const href = isAdmin(owner) ? `/admin?view=email&thread=${threadId}` : "/admin/intelligence";
  const outcome = brief?.needsReply
    ? await notifyUser(owner.id, null, "EMAIL_REPLY_NEEDED", `Reply needed: ${who} · ${subject}`, href)
    : await notifyUser(owner.id, null, "EMAIL_NEW", `New email from ${who}: ${subject}`, href);
  return { status: "COMPLETED", notified: outcome !== "rate_limited", briefed: Boolean(brief) };
}
