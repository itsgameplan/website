import { pool } from "@/lib/db";
import type { AppUser } from "@/lib/permissions";
import { AccessError, isId, projectAccess, requireProjectView, requireThreadOwner, requireThreadView, visibleProjectIds } from "@/lib/intelligence/access";
import { intelligenceFlags } from "@/lib/intelligence/flags";
import { hasSendScope } from "@/lib/intelligence/google-oauth";
import { defaultPreferences, hasAnySource, validatePreferences } from "@/lib/intelligence/eligibility";
import { cancelBackfill, effectivePreferences, loadPreferences, savePreferences, startBackfill } from "@/lib/intelligence/sync";
import { projectContactEmails } from "@/lib/contact-emails";
import { enqueue } from "@/lib/intelligence/jobs";
import { removeSharedTraces, withdrawThread } from "@/lib/intelligence/retention";
import { internalDomains } from "@/lib/intelligence/matching-store";
import { budgets, priceOf } from "@/lib/intelligence/ai/provider";
import { MATCH_THRESHOLDS } from "@/lib/intelligence/types";

/**
 * Read and write operations behind the Gmail card, the unassigned inbox, the thread drawer and the project
 * Communications tab. Every function takes the signed-in user and enforces mailbox ownership / project access.
 */
const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));

async function myConnection(userId: string) {
  const { rows } = await pool.query(`SELECT c.id, c.status, c.email_address, c.granted_scopes, c.connected_at, c.disconnected_at, c.last_sync_at, c.last_error, c.last_error_at,
      s.backfill_status, s.backfill_scanned, s.backfill_imported, s.backfill_started_at, s.backfill_finished_at, s.last_incremental_at, s.watch_expiration, s.consecutive_failures
    FROM email_connection c LEFT JOIN email_sync_state s ON s.connection_id=c.id WHERE c.user_id=$1 AND c.provider='GMAIL'`, [userId]);
  return rows[0] ?? null;
}

export async function connectionStatus(user: AppUser) {
  const flags = intelligenceFlags();
  const c = await myConnection(user.id);
  const prefs = c ? await loadPreferences(String(c.id)) : defaultPreferences();
  // client contacts of the user's projects are approved automatically (shown read-only beside their own list)
  const projectAddresses = await projectContactEmails(user.id);
  const counts = c ? (await pool.query<{ state: string; n: number }>(`SELECT match_state AS state, count(*)::int AS n FROM email_thread WHERE connection_id=$1 GROUP BY match_state`, [c.id])).rows : [];
  return {
    available: flags.gmail, configured: flags.googleConfigured, requested: flags.gmailRequested, push: flags.gmailPush, aiAvailable: flags.claudeEmailProcessing,
    sendAvailable: flags.gmailSend, sendGranted: Boolean(c && hasSendScope(c.granted_scopes)),
    connection: c ? {
      status: c.status, email: c.email_address, scopes: c.granted_scopes, connectedAt: iso(c.connected_at), lastSyncAt: iso(c.last_sync_at),
      lastError: c.status === "ACTIVE" && !c.consecutive_failures ? null : c.last_error, needsReconnect: c.status === "NEEDS_RECONNECT",
      backfill: { status: c.backfill_status, scanned: c.backfill_scanned, imported: c.backfill_imported, startedAt: iso(c.backfill_started_at), finishedAt: iso(c.backfill_finished_at) },
      lastIncrementalAt: iso(c.last_incremental_at), watchExpiresAt: iso(c.watch_expiration),
    } : null,
    preferences: prefs, projectAddresses, hasRules: hasAnySource({ ...prefs, approvedAddresses: [...prefs.approvedAddresses, ...projectAddresses] }),
    threads: Object.fromEntries(counts.map((r) => [r.state, r.n])) as Record<string, number>,
  };
}

async function requireActiveConnection(user: AppUser) {
  const c = await myConnection(user.id);
  if (!c) throw new AccessError("Connect Gmail first.", 409);
  return c;
}

export async function updatePreferences(user: AppUser, input: Record<string, unknown>) {
  const c = await requireActiveConnection(user);
  let next;
  try { next = validatePreferences(input, await loadPreferences(String(c.id))); } catch (e) { throw new AccessError((e as Error).message, 400); }
  await savePreferences(String(c.id), next);
  return next;
}

export async function requestSync(user: AppUser, mode: "incremental" | "historical" | "cancel") {
  if (!intelligenceFlags().gmail) throw new AccessError("Gmail integration is not enabled.", 404);
  const c = await requireActiveConnection(user);
  if (c.status !== "ACTIVE") throw new AccessError("Reconnect Gmail to sync.", 409);
  const id = String(c.id);
  if (mode === "cancel") { await cancelBackfill(id); return { queued: false }; }
  if (!hasAnySource(await effectivePreferences(id))) throw new AccessError("Add at least one sync rule (label, client address or domain, or thread) first.", 400);
  if (mode === "historical") { await startBackfill(id); return { queued: true }; }
  await enqueue("GMAIL_INCREMENTAL", { connectionId: id, idempotencyKey: `incremental:${id}` });
  return { queued: true };
}

/* ───────────── unassigned inbox (owner only) ───────────── */

export const INBOX_STATES = ["NEEDS", "UNASSIGNED", "SUGGESTED", "ASSIGNED", "IGNORED", "ALL"] as const;
export type InboxState = (typeof INBOX_STATES)[number];

/** NEEDS = threads without a project decision yet (unassigned or only suggested). */
export async function listInbox(user: AppUser, state: InboxState = "ALL", limit = 50, page = 1) {
  const size = Math.max(1, Math.min(200, limit)), at = Math.max(1, Math.min(10_000, Math.floor(page) || 1));
  const c = await myConnection(user.id);
  if (!c) return { threads: [], total: 0, page: at, pageSize: size };
  const visible = await visibleProjectIds(user);
  const states = state === "ALL" ? null : state === "NEEDS" ? ["UNASSIGNED", "SUGGESTED"] : [state];
  const [{ rows }, total] = await Promise.all([
    pool.query(`SELECT t.id, t.subject, t.participants, t.message_count, t.last_message_at, t.match_state,
      (SELECT snippet FROM email_message m WHERE m.thread_id=t.id AND m.deleted_at IS NULL AND m.relevance='ELIGIBLE' ORDER BY sent_at DESC NULLS LAST, id DESC LIMIT 1) AS snippet,
      COALESCE((SELECT json_agg(json_build_object('projectId', l.project_id, 'projectTitle', p.title, 'status', l.status, 'score', l.score, 'shared', l.shared, 'reasons', l.reasons) ORDER BY l.score DESC)
        FROM project_email_link l JOIN project p ON p.id=l.project_id AND p.archived=false WHERE l.thread_id=t.id AND l.status<>'REJECTED' AND ($3::bigint[] IS NULL OR l.project_id = ANY($3::bigint[]))), '[]'::json) AS links
      FROM email_thread t WHERE t.connection_id=$1 AND ($2::text[] IS NULL OR t.match_state = ANY($2::text[])) ORDER BY t.last_message_at DESC NULLS LAST, t.id DESC LIMIT ${size} OFFSET ${(at - 1) * size}`, [c.id, states, visible]),
    pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM email_thread t WHERE t.connection_id=$1 AND ($2::text[] IS NULL OR t.match_state = ANY($2::text[]))`, [c.id, states]),
  ]);
  return { threads: rows.map((r) => ({ ...r, id: String(r.id), last_message_at: iso(r.last_message_at) })), total: total.rows[0].n, page: at, pageSize: size, thresholds: MATCH_THRESHOLDS };
}

export async function threadDetail(user: AppUser, threadId: string) {
  const v = await requireThreadView(user, threadId);
  const [t, msgs, links] = await Promise.all([
    pool.query(`SELECT id, subject, participants, match_state, last_message_at FROM email_thread WHERE id=$1`, [threadId]),
    pool.query(`SELECT m.id, m.direction, m.from_address, m.from_name, m.to_addresses, m.cc_addresses, m.subject, m.sent_at, m.body_text,
        COALESCE((SELECT json_agg(json_build_object('id', a.id, 'filename', a.filename, 'mimeType', a.mime_type, 'size', a.byte_size)) FROM email_attachment a WHERE a.message_id=m.id), '[]'::json) AS attachments
      FROM email_message m WHERE m.thread_id=$1 AND m.deleted_at IS NULL AND m.relevance='ELIGIBLE' ORDER BY m.sent_at NULLS FIRST, m.id`, [threadId]),
    pool.query(`SELECT l.project_id, p.title AS project_title, l.status, l.score, l.reasons, l.shared, l.source FROM project_email_link l JOIN project p ON p.id=l.project_id WHERE l.thread_id=$1 ORDER BY l.score DESC`, [threadId]),
  ]);
  // non-owners only learn about the projects they can see
  // owners too: a match against a project they cannot open must not reveal its title
  const ownerVisible = v.owner ? await visibleProjectIds(user) : null;
  const visibleLinks = v.owner ? links.rows.filter((l) => !ownerVisible || ownerVisible.includes(String(l.project_id))) : links.rows.filter((l) => v.projectIds.includes(String(l.project_id)));
  return {
    owner: v.owner,
    thread: { ...t.rows[0], id: String(t.rows[0].id), last_message_at: iso(t.rows[0].last_message_at) },
    messages: msgs.rows.map((m) => ({ ...m, id: String(m.id), sent_at: iso(m.sent_at), body_text: String(m.body_text) })),
    links: visibleLinks.map((l) => ({ ...l, project_id: String(l.project_id) })),
  };
}

/**
 * Owner assigns a thread to one or more projects (manual correction overrides matching). share=true makes it
 * visible to those projects' members and eligible for AI analysis (if the owner allows AI processing).
 */
export async function assignThread(user: AppUser, threadId: string, projectIds: unknown, share: boolean) {
  await requireThreadOwner(user, threadId);
  if (!Array.isArray(projectIds) || !projectIds.length || projectIds.length > 10 || !projectIds.every(isId)) throw new AccessError("Choose one to ten projects.", 400);
  for (const pid of projectIds) await requireProjectView(user, pid);
  for (const pid of new Set(projectIds)) {
    await pool.query(`INSERT INTO project_email_link(project_id,thread_id,status,source,score,shared,decided_by,decided_at) VALUES($1,$2,'CONFIRMED','MANUAL',100,$3,$4,now())
      ON CONFLICT(project_id,thread_id) DO UPDATE SET status='CONFIRMED', source='MANUAL', score=100, shared=$3, decided_by=$4, decided_at=now(), updated_at=now()`, [pid, threadId, share, user.id]);
    await pool.query(`INSERT INTO project_matching_rule(project_id,owner_user_id,kind,value,auto_share,created_by) SELECT $1,$2,'THREAD',gmail_thread_id,$3,$2 FROM email_thread WHERE id=$4
      ON CONFLICT (COALESCE(project_id, 0), COALESCE(owner_user_id, ''), kind, value) DO UPDATE SET auto_share=EXCLUDED.auto_share`, [pid, user.id, share, threadId]);
    // made private again: the project's members also lose what was quoted from it
    if (!share) await removeSharedTraces(threadId, pid);
  }
  // deciding on a project undoes an earlier "ignore this thread"
  await pool.query(`DELETE FROM project_matching_rule WHERE project_id IS NULL AND owner_user_id=$1 AND kind='IGNORE_THREAD' AND value=(SELECT gmail_thread_id FROM email_thread WHERE id=$2)`, [user.id, threadId]);
  await pool.query(`UPDATE email_thread SET match_state='ASSIGNED', ignored_at=NULL, updated_at=now() WHERE id=$1`, [threadId]);
  await refreshPrivacyTier(threadId);
  if (share && intelligenceFlags().claudeEmailProcessing) {
    const t = await pool.query<{ connection_id: string; content_hash: string }>(`SELECT connection_id, content_hash FROM email_thread WHERE id=$1`, [threadId]);
    for (const pid of new Set(projectIds)) await enqueue("ANALYZE_THREAD", { connectionId: t.rows[0].connection_id, payload: { threadId, projectId: pid }, idempotencyKey: `analyze:${threadId}:${pid}:${t.rows[0].content_hash}` });
  }
  return { assigned: [...new Set(projectIds)] };
}

/** The recorded tier follows the links: shared with any project, filed but private, or plain private. */
async function refreshPrivacyTier(threadId: string) {
  await pool.query(`UPDATE email_thread t SET privacy_tier=CASE WHEN EXISTS (SELECT 1 FROM project_email_link l WHERE l.thread_id=t.id AND l.status='CONFIRMED' AND l.shared) THEN 'PROJECT_SHARED'
    WHEN EXISTS (SELECT 1 FROM project_email_link l WHERE l.thread_id=t.id AND l.status='CONFIRMED') THEN 'SHARING_AUTHORIZED' ELSE 'PRIVATE' END WHERE t.id=$1`, [threadId]);
}

/** Owner rejects a suggested match, or withdraws a shared thread; a project editor may remove it from their project. */
export async function unlinkThread(user: AppUser, threadId: string, projectId: string) {
  if (!isId(projectId)) throw new AccessError("Project not found.", 404);
  const v = await requireThreadView(user, threadId);
  if (!v.owner && !(v.projectIds.includes(projectId) && (await projectAccess(user, projectId)).edit)) throw new AccessError("Only the mailbox owner or a project editor can remove this thread.", 403);
  const exists = await pool.query(`SELECT 1 FROM project_email_link WHERE thread_id=$1 AND project_id=$2`, [threadId, projectId]);
  if (!exists.rowCount) throw new AccessError("Link not found.", 404);
  await withdrawThread(threadId, projectId);
  await pool.query(`DELETE FROM project_matching_rule WHERE kind='THREAD' AND project_id=$1 AND value=(SELECT gmail_thread_id FROM email_thread WHERE id=$2)`, [projectId, threadId]);
  const left = await pool.query(`SELECT status FROM project_email_link WHERE thread_id=$1 AND status<>'REJECTED'`, [threadId]);
  await pool.query(`UPDATE email_thread SET match_state=$2, updated_at=now() WHERE id=$1`, [threadId, left.rows.some((r) => r.status === "CONFIRMED") ? "ASSIGNED" : left.rowCount ? "SUGGESTED" : "UNASSIGNED"]);
  await refreshPrivacyTier(threadId);
  return { removed: true };
}

export async function ignoreThread(user: AppUser, threadId: string, rule: "thread" | "sender" | "domain" = "thread") {
  await requireThreadOwner(user, threadId);
  const t = await pool.query<{ gmail_thread_id: string; from_address: string }>(`SELECT t.gmail_thread_id, (SELECT from_address FROM email_message m WHERE m.thread_id=t.id AND m.direction='INBOUND' ORDER BY sent_at DESC NULLS LAST LIMIT 1) AS from_address FROM email_thread t WHERE t.id=$1`, [threadId]);
  const row = t.rows[0];
  const value = rule === "thread" ? row.gmail_thread_id : rule === "sender" ? row.from_address : row.from_address?.split("@")[1];
  if (!value) throw new AccessError("No inbound sender to ignore in this thread.", 400);
  await pool.query(`INSERT INTO project_matching_rule(project_id,owner_user_id,kind,value,created_by) VALUES(NULL,$1,$2,$3,$1) ON CONFLICT DO NOTHING`, [user.id, `IGNORE_${rule === "thread" ? "THREAD" : rule === "sender" ? "ADDRESS" : "DOMAIN"}`, value.toLowerCase() === value || rule === "thread" ? value : value.toLowerCase()]);
  await pool.query(`UPDATE project_email_link SET status='REJECTED', shared=false, updated_at=now() WHERE thread_id=$1 AND status='SUGGESTED'`, [threadId]);
  await pool.query(`UPDATE email_thread SET match_state='IGNORED', ignored_at=now(), updated_at=now() WHERE id=$1`, [threadId]);
  return { ignored: true, alsoIgnored: rule === "thread" ? 0 : await ignoreSame(threadId, rule, value.toLowerCase()) };
}

/** The mailbox's other threads with only that sender or domain, unless they are already filed under a project. */
async function ignoreSame(threadId: string, rule: "sender" | "domain", value: string) {
  const { rows } = await pool.query<{ id: string; participants: string[]; own: string[] }>(
    `SELECT t.id, t.participants, ARRAY[lower(COALESCE(c.email_address,'')), lower(u.email)] AS own FROM email_thread src JOIN email_thread t ON t.connection_id=src.connection_id AND t.id<>src.id
     JOIN email_connection c ON c.id=t.connection_id JOIN "user" u ON u.id=c.user_id
     WHERE src.id=$1 AND t.match_state IN ('PENDING','UNASSIGNED','SUGGESTED')
       AND EXISTS (SELECT 1 FROM unnest(t.participants) a WHERE ($2='sender' AND lower(a)=$3) OR ($2='domain' AND split_part(lower(a),'@',2)=$3))`, [threadId, rule, value]);
  const internal = internalDomains(), domain = (a: string) => a.split("@")[1] ?? "";
  // same test as the matcher: everyone outside the team is the ignored sender
  const same = rows.filter((t) => t.participants.map((a) => a.toLowerCase()).filter((a) => !t.own.includes(a) && !internal.includes(domain(a))).every((a) => (rule === "sender" ? a : domain(a)) === value)).map((t) => t.id);
  if (!same.length) return 0;
  await pool.query(`UPDATE project_email_link SET status='REJECTED', shared=false, updated_at=now() WHERE thread_id = ANY($1::bigint[]) AND status='SUGGESTED'`, [same]);
  const r = await pool.query(`UPDATE email_thread SET match_state='IGNORED', ignored_at=now(), updated_at=now() WHERE id = ANY($1::bigint[]) AND match_state IN ('PENDING','UNASSIGNED','SUGGESTED')`, [same]);
  return r.rowCount ?? 0;
}

/* ───────────── project side ───────────── */

export async function projectCommunications(user: AppUser, projectId: string, limit = 50) {
  const access = await requireProjectView(user, projectId);
  const [threads, threadTotal, summary, counts, tracked] = await Promise.all([
    pool.query(`SELECT t.id, t.subject, t.message_count, t.last_message_at, l.source, l.decided_at, owner.name AS shared_by,
        (SELECT snippet FROM email_message m WHERE m.thread_id=t.id AND m.deleted_at IS NULL AND m.relevance='ELIGIBLE' ORDER BY sent_at DESC NULLS LAST, id DESC LIMIT 1) AS snippet,
        (SELECT direction FROM email_message m WHERE m.thread_id=t.id AND m.deleted_at IS NULL AND m.relevance='ELIGIBLE' ORDER BY sent_at DESC NULLS LAST, id DESC LIMIT 1) AS last_direction
      FROM project_email_link l JOIN email_thread t ON t.id=l.thread_id JOIN email_connection c ON c.id=t.connection_id JOIN "user" owner ON owner.id=c.user_id
      WHERE l.project_id=$1 AND l.status='CONFIRMED' AND l.shared ORDER BY t.last_message_at DESC NULLS LAST, t.id DESC LIMIT ${Math.max(1, Math.min(1000, Math.floor(limit) || 50))}`, [projectId]),
    pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM project_email_link WHERE project_id=$1 AND status='CONFIRMED' AND shared`, [projectId]),
    pool.query(`SELECT a.summary, a.classification, a.completed_at, a.model, a.thread_id, t.subject FROM intelligence_analysis a JOIN email_thread t ON t.id=a.thread_id
      JOIN project_email_link l ON l.thread_id=a.thread_id AND l.project_id=a.project_id AND l.status='CONFIRMED' AND l.shared
      WHERE a.project_id=$1 AND a.status='COMPLETED' ORDER BY a.completed_at DESC LIMIT 5`, [projectId]),
    pool.query<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM ai_project_suggestion WHERE project_id=$1 AND ($2 OR NOT restricted_financial) GROUP BY status`, [projectId, access.finance]),
    pool.query<{ id: string; kind: string; value: string; name: string; threads: number }>(`SELECT c.id, c.kind, c.value, c.name,
        (SELECT count(*) FROM project_email_link l JOIN email_thread t ON t.id=l.thread_id WHERE l.project_id=c.project_id AND l.status='CONFIRMED' AND l.shared
          AND EXISTS (SELECT 1 FROM unnest(t.participants) a WHERE (c.kind='ADDRESS' AND lower(a)=lower(c.value)) OR (c.kind='DOMAIN' AND split_part(lower(a),'@',2)=lower(c.value))))::int AS threads
      FROM project_contact c WHERE c.project_id=$1 AND c.track ORDER BY c.kind, c.value`, [projectId]),
  ]);
  return {
    canEdit: access.edit, canSeeFinance: access.finance,
    tracked: tracked.rows.map((r) => ({ id: String(r.id), kind: r.kind, value: r.value, name: r.name, threads: r.threads })),
    threadTotal: threadTotal.rows[0].n,
    threads: threads.rows.map((r) => ({ ...r, id: String(r.id), last_message_at: iso(r.last_message_at), decided_at: iso(r.decided_at) })),
    summaries: summary.rows.map((r) => ({ summary: r.summary, categories: typeof r.classification === "string" ? JSON.parse(r.classification) : r.classification, at: iso(r.completed_at), model: r.model, threadId: String(r.thread_id), subject: r.subject })),
    suggestionCounts: Object.fromEntries(counts.rows.map((r) => [r.status, r.n])) as Record<string, number>,
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/, DOMAIN = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const RULE_KINDS = ["REFERENCE", "LABEL", "ALIAS", "KEYWORD"];

export async function projectMatching(user: AppUser, projectId: string) {
  const a = await requireProjectView(user, projectId);
  const [contacts, rules] = await Promise.all([
    pool.query(`SELECT id, kind, value, name, company FROM project_contact WHERE project_id=$1 ORDER BY kind, value`, [projectId]),
    pool.query(`SELECT id, kind, value, auto_share, owner_user_id FROM project_matching_rule WHERE project_id=$1 AND kind = ANY($2::text[]) AND (owner_user_id IS NULL OR owner_user_id=$3) ORDER BY kind, value`, [projectId, RULE_KINDS, user.id]),
  ]);
  return { canEdit: a.edit, contacts: contacts.rows.map((r) => ({ ...r, id: String(r.id) })), rules: rules.rows.map((r) => ({ ...r, id: String(r.id), personal: Boolean(r.owner_user_id) })) };
}

/** Project contacts and shared rules need project edit rights; a member may add personal rules for their own mail. */
export async function addMatchingEntry(user: AppUser, projectId: string, input: Record<string, unknown>) {
  const a = await requireProjectView(user, projectId);
  const kind = String(input.kind ?? ""), value = String(input.value ?? "").trim();
  if (kind === "ADDRESS" || kind === "DOMAIN") {
    if (!a.edit) throw new AccessError("Project edit access required to add client contacts.", 403);
    const v = value.toLowerCase().replace(/^@/, "");
    if (!(kind === "ADDRESS" ? EMAIL : DOMAIN).test(v) || v.length > 320) throw new AccessError(`Enter a valid ${kind === "ADDRESS" ? "email address" : "domain"}.`, 400);
    await pool.query(`INSERT INTO project_contact(project_id,kind,value,name,company,created_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(project_id,kind,value) DO NOTHING`,
      [projectId, kind, v, String(input.name ?? "").slice(0, 160), String(input.company ?? "").slice(0, 160), user.id]);
    return { added: true };
  }
  if (!RULE_KINDS.includes(kind)) throw new AccessError("Unknown rule type.", 400);
  if (value.length < 3 || value.length > 120) throw new AccessError("Rule value must be 3-120 characters.", 400);
  const personal = input.personal === true || !a.edit;
  const autoShare = input.autoShare === true;
  await pool.query(`INSERT INTO project_matching_rule(project_id,owner_user_id,kind,value,auto_share,created_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
    [projectId, personal ? user.id : null, kind, value, autoShare && personal, user.id]);
  return { added: true, personal };
}

export async function removeMatchingEntry(user: AppUser, projectId: string, entry: { type: "contact" | "rule"; id: string }) {
  const a = await requireProjectView(user, projectId);
  if (!isId(entry.id)) throw new AccessError("Not found.", 404);
  const r = entry.type === "contact"
    ? (a.edit ? await pool.query(`DELETE FROM project_contact WHERE id=$1 AND project_id=$2`, [entry.id, projectId]) : null)
    : await pool.query(`DELETE FROM project_matching_rule WHERE id=$1 AND project_id=$2 AND (owner_user_id=$3 OR (owner_user_id IS NULL AND $4))`, [entry.id, projectId, user.id, a.edit]);
  if (!r?.rowCount) throw new AccessError("Not found or not allowed.", 404);
  return { removed: true };
}

/**
 * Tracked email: a project editor names an address (or a whole domain) whose mail belongs on this project.
 * From then on that mail is imported for the project's team (lib/intelligence/sync.ts), filed under the project
 * and shared to its Communications tab by the matcher, and analysed by the AI like any shared thread. Mail the
 * team already synced is re-matched now. A member's mail is only shared by itself when they allow project
 * sharing in their email settings, or tracked the address themselves (lib/intelligence/matching.ts).
 */
export async function setTracking(user: AppUser, projectId: string, input: Record<string, unknown>) {
  const a = await requireProjectView(user, projectId);
  if (!a.edit) throw new AccessError("Project edit access required to track email.", 403);
  if (input.track === false) {
    if (!isId(String(input.id ?? ""))) throw new AccessError("Not found.", 404);
    const r = await pool.query(`UPDATE project_contact SET track=false, tracked_by=NULL WHERE id=$1 AND project_id=$2 AND track`, [String(input.id), projectId]);
    if (!r.rowCount) throw new AccessError("Not found.", 404);
    return { tracked: false };
  }
  const value = String(input.value ?? "").trim().toLowerCase().replace(/^@/, "");
  const kind = value.includes("@") ? "ADDRESS" : "DOMAIN";
  if (value.length > 320 || !(kind === "ADDRESS" ? EMAIL : DOMAIN).test(value)) throw new AccessError("Enter an email address (client@example.com) or a domain (example.com).", 400);
  await pool.query(`INSERT INTO project_contact(project_id,kind,value,name,created_by,track,tracked_by) VALUES($1,$2,$3,$4,$5,true,$5)
    ON CONFLICT(project_id,kind,value) DO UPDATE SET track=true, tracked_by=$5`, [projectId, kind, value, String(input.name ?? "").trim().slice(0, 160), user.id]);
  await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'email.tracked',$3)`, [projectId, user.id, JSON.stringify({ value })]);

  // mail the team already synced: let the matcher file it now
  const existing = await pool.query<{ id: string; connection_id: string; content_hash: string }>(
    `SELECT t.id, t.connection_id, t.content_hash FROM email_thread t JOIN email_connection c ON c.id=t.connection_id
     WHERE t.match_state <> 'IGNORED' AND (c.user_id=$2 OR EXISTS (SELECT 1 FROM project_member m WHERE m.project_id=$1 AND m.user_id=c.user_id))
       AND EXISTS (SELECT 1 FROM unnest(t.participants) a WHERE ($3='ADDRESS' AND lower(a)=$4) OR ($3='DOMAIN' AND split_part(lower(a),'@',2)=$4))
     ORDER BY t.last_message_at DESC NULLS LAST LIMIT 500`, [projectId, user.id, kind, value]);
  for (const t of existing.rows) await enqueue("MATCH_THREAD", { connectionId: t.connection_id, payload: { threadId: String(t.id) }, idempotencyKey: `match:${t.id}:${t.content_hash}:tracked` });

  // and fetch what was never imported, from the tracker's own mailbox (the rest of the team picks it up on their next sync)
  let syncing = false;
  if (intelligenceFlags().gmail) {
    const c = await myConnection(user.id);
    if (c?.status === "ACTIVE" && c.backfill_status !== "RUNNING" && c.backfill_status !== "CANCEL_REQUESTED") {
      try { await startBackfill(String(c.id)); syncing = true; } catch { /* the scheduled sync still brings new mail in */ }
    }
  }
  return { tracked: true, kind, value, rematched: existing.rowCount ?? existing.rows.length, syncing };
}

/* ───────────── admin: integration health only (no mail content, no addresses) ───────────── */

export async function integrationHealth() {
  const [connections, jobs, spend, analyses] = await Promise.all([
    pool.query(`SELECT u.name AS member, c.status, c.last_sync_at, c.connected_at, s.consecutive_failures, s.backfill_status, s.watch_expiration,
        CASE WHEN c.last_error IS NULL THEN NULL ELSE left(c.last_error, 120) END AS last_error
      FROM email_connection c JOIN "user" u ON u.id=c.user_id LEFT JOIN email_sync_state s ON s.connection_id=c.id ORDER BY u.name`),
    pool.query<{ status: string; kind: string; n: number }>(`SELECT status, kind, count(*)::int AS n FROM intelligence_job WHERE created_at > now() - interval '7 days' GROUP BY status, kind ORDER BY kind, status`),
    aiSpend(),
    pool.query<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM intelligence_analysis WHERE created_at > now() - interval '7 days' GROUP BY status`),
  ]);
  return {
    flags: intelligenceFlags(),
    connections: connections.rows.map((r) => ({ ...r, last_sync_at: iso(r.last_sync_at), connected_at: iso(r.connected_at), watch_expiration: iso(r.watch_expiration) })),
    jobs: jobs.rows,
    ...spend,
    analyses: Object.fromEntries(analyses.rows.map((r) => [r.status, r.n])),
  };
}

/**
 * AI spend this month (admins only). Every figure comes from one query, so the projects plus what belongs to no
 * project always add up to the month. Spend without a project: email summaries and reply drafts, website reply
 * drafts, and analyses whose project was deleted since.
 */
export async function aiSpend() {
  const [{ rows }, reserved] = await Promise.all([
    pool.query<{ project_id: string | null; title: string | null; purpose: string; model: string; provider: string; micros: string; today: string; calls: number }>(
      `SELECT u.project_id, p.title, u.purpose, u.model, u.provider, sum(u.cost_usd_micros)::text AS micros, COALESCE(sum(u.cost_usd_micros) FILTER (WHERE u.created_at >= date_trunc('day', now())),0)::text AS today, count(*)::int AS calls
       FROM ai_usage_record u LEFT JOIN project p ON p.id=u.project_id WHERE u.created_at >= date_trunc('month', now()) GROUP BY u.project_id, p.title, u.purpose, u.model, u.provider`),
    // null = the table is missing, so AI calls are refused until the migration runs
    pool.query<{ micros: string }>(`SELECT COALESCE(sum(amount_usd_micros),0)::text AS micros FROM ai_budget_reservation WHERE expires_at > now()`).then((r) => Number(r.rows[0].micros) as number | null, (error: { code?: string }) => { if (error.code === "42P01") return null; throw error; }),
  ]);
  const group = (list: typeof rows, key: (r: (typeof rows)[number]) => string) => {
    const out = new Map<string, { title: string; micros: number; calls: number }>();
    for (const r of list) { const g = out.get(key(r)) ?? { title: r.title ?? "", micros: 0, calls: 0 }; g.micros += Number(r.micros); g.calls += r.calls; out.set(key(r), g); }
    return [...out].sort((a, b) => b[1].micros - a[1].micros);
  };
  const usd = (micros: number) => micros / 1e6, sum = (of: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + of(r), 0);
  const limit = budgets(), loose = rows.filter((r) => r.project_id === null);
  return {
    usage: { todayUsd: usd(sum((r) => Number(r.today))), monthUsd: usd(sum((r) => Number(r.micros))), calls: sum((r) => r.calls), reservedUsd: reserved === null ? null : usd(reserved), dailyBudgetUsd: limit.daily, monthlyBudgetUsd: limit.monthly },
    costs: group(rows.filter((r) => r.project_id !== null), (r) => String(r.project_id)).map(([projectId, g]) => ({ projectId, title: g.title, usd: usd(g.micros), calls: g.calls })),
    unassociated: { usd: usd(loose.reduce((n, r) => n + Number(r.micros), 0)), calls: loose.reduce((n, r) => n + r.calls, 0), byPurpose: group(loose, (r) => r.purpose).map(([purpose, g]) => ({ purpose, usd: usd(g.micros), calls: g.calls })) },
    unpricedModels: [...new Set(rows.filter((r) => r.provider !== "mock" && !priceOf(r.model).known).map((r) => r.model))].sort(),
  };
}

/** Compact counts for the dashboard / project overview blocks. Restricted financial items only for finance users. */
export async function intelligenceSummary(user: AppUser, projectId?: string) {
  if (!intelligenceFlags().projectIntelligence) return null;
  if (projectId) await requireProjectView(user, projectId);
  const visible = projectId ? [projectId] : await visibleProjectIds(user);
  const { financeProjectIds } = await import("@/lib/intelligence/access");
  const finance = await financeProjectIds(user);
  const { rows } = await pool.query<{ pending: number; high: number; risks: number; followups: number }>(`SELECT
      count(*) FILTER (WHERE s.status='PENDING')::int AS pending,
      count(*) FILTER (WHERE s.status='PENDING' AND (s.priority IN ('HIGH','URGENT') OR s.risk='HIGH'))::int AS high,
      count(*) FILTER (WHERE s.status='PENDING' AND s.type IN ('ADD_PROJECT_RISK','ADD_BLOCKER','FLAG_SCOPE_CHANGE'))::int AS risks,
      count(*) FILTER (WHERE s.status='PENDING' AND s.type='CREATE_FOLLOW_UP')::int AS followups
    FROM ai_project_suggestion s JOIN project p ON p.id=s.project_id AND p.archived=false
    WHERE ($1::bigint[] IS NULL OR s.project_id = ANY($1::bigint[])) AND (NOT s.restricted_financial OR $2::bigint[] IS NULL OR s.project_id = ANY($2::bigint[]))
      AND (s.expires_at IS NULL OR s.expires_at > now())`, [visible, finance]);
  const unassigned = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM email_thread t JOIN email_connection c ON c.id=t.connection_id WHERE c.user_id=$1 AND t.match_state IN ('UNASSIGNED','SUGGESTED')`, [user.id]);
  return { ...rows[0], unassignedMine: unassigned.rows[0].n };
}
