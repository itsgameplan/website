import { pool } from "@/lib/db";
import type { AppUser } from "@/lib/permissions";
import { SUGGESTED_STATUSES } from "@/lib/project-lifecycle";
import { isAdminRole } from "@/lib/roles";
import { AccessError, canApprove, canViewSuggestion, financeProjectIds, freshUser, isId, projectAccess, visibleProjectIds } from "@/lib/intelligence/access";
import { addSource } from "@/lib/intelligence/automatic";
import { HANDLERS, staleFields } from "@/lib/intelligence/executor";
import { notifyProjectMembers } from "@/lib/intelligence/notify";
import { lockProject, log, transaction } from "@/lib/project-writes";
import { EDITABLE, SUGGESTION_STATUSES, SUGGESTION_TYPES, type Intent, type ReviewReason, type Scope, type SourceType, type SuggestionType } from "@/lib/intelligence/types";

/**
 * Suggestion lifecycle: PENDING → APPROVED | REJECTED | DISMISSED | SUPERSEDED | EXPIRED, then
 * APPROVED → EXECUTING → APPLIED | FAILED. Every transition is a conditional UPDATE on the expected status,
 * so double clicks, two approvers or a retried request can never apply a change twice.
 */
export type SuggestionRow = {
  id: string; project_id: string; project_title?: string; thread_id: string | null; type: SuggestionType; status: string; supported: boolean;
  target_type: string | null; target_id: string | null; title: string; description: string;
  original_payload: Record<string, unknown>; approved_payload: Record<string, unknown> | null; current_snapshot: Record<string, unknown> | null;
  evidence: { emailRef: string; messageId: string; quote: string }[]; reasoning: string; confidence: string; priority: string; risk: string;
  restricted_financial: boolean; contractual: boolean; model: string; prompt_version: string; idempotency_key: string;
  execution_result: Record<string, unknown> | null; execution_error: string | null; executed_at: Date | null; reverted_at: Date | null; expires_at: Date | null; created_at: Date; updated_at: Date;
  thread_subject?: string | null;
  event_id: string | null; source_type: SourceType | null; intent: Intent | null; scope: Scope | null; review_reasons: ReviewReason[]; automatic: "READY" | "APPLIED" | null;
  /** an existing task this may be about */
  similar_task_id: string | null; similar_task_title: string | null; similar_task_status: string | null;
};
/** Quotes of a comment that was deleted since are not shown any more. */
const EVIDENCE = `(SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) FROM jsonb_array_elements(s.evidence) x WHERE NOT EXISTS (SELECT 1 FROM project_comment c
  WHERE c.id = CASE WHEN x->>'messageId' LIKE 'comment:%' THEN split_part(x->>'messageId', ':', 2)::bigint END AND c.deleted_at IS NOT NULL)) AS evidence`;

const COLUMNS = `s.id, s.project_id, p.title AS project_title, s.thread_id, s.type, s.status, s.supported, s.target_type, s.target_id, s.title, s.description, s.original_payload, s.approved_payload,
  s.current_snapshot, ${EVIDENCE}, s.reasoning, s.confidence, s.priority, s.risk, s.restricted_financial, s.contractual, s.model, s.prompt_version, s.idempotency_key,
  s.execution_result, s.execution_error, s.executed_at, s.reverted_at, s.expires_at, s.created_at, s.updated_at,
  s.event_id, s.source_type, s.intent, s.scope, s.review_reasons, s.automatic, s.similar_task_id, st.title AS similar_task_title, st.status AS similar_task_status,
  CASE WHEN EXISTS (SELECT 1 FROM project_email_link l WHERE l.thread_id=s.thread_id AND l.project_id=s.project_id AND l.status='CONFIRMED' AND l.shared) THEN t.subject END AS thread_subject`;
const FROM = `FROM ai_project_suggestion s JOIN project p ON p.id=s.project_id AND p.archived=false LEFT JOIN email_thread t ON t.id=s.thread_id LEFT JOIN project_task st ON st.id=s.similar_task_id AND st.project_id=s.project_id`;
const parse = (r: SuggestionRow): SuggestionRow => {
  const j = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
  return { ...r, event_id: r.event_id ? String(r.event_id) : null, similar_task_id: r.similar_task_id ? String(r.similar_task_id) : null, id: String(r.id), project_id: String(r.project_id), thread_id: r.thread_id ? String(r.thread_id) : null, original_payload: j(r.original_payload), approved_payload: j(r.approved_payload), current_snapshot: j(r.current_snapshot), evidence: j(r.evidence), execution_result: j(r.execution_result) };
};

export type ListFilters = { projectId?: string; status?: string; type?: string; view?: "pending" | "decisions" | "follow_ups" | "risks" | "automatic" | "scope" | "duplicates" | "all"; limit?: number; offset?: number };

export async function listSuggestions(user: AppUser, f: ListFilters = {}) {
  if (f.projectId && !isId(f.projectId)) throw new AccessError("Project not found.", 404);
  if (f.status && !(SUGGESTION_STATUSES as readonly string[]).includes(f.status)) throw new AccessError("Invalid status.", 400);
  if (f.type && !(SUGGESTION_TYPES as readonly string[]).includes(f.type)) throw new AccessError("Invalid type.", 400);
  const visible = await visibleProjectIds(user), finance = await financeProjectIds(user);
  const where = ["(s.expires_at IS NULL OR s.expires_at > now() OR s.status <> 'PENDING')"];
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  if (visible) where.push(`s.project_id = ANY(${p(visible)}::bigint[])`);
  if (finance) where.push(`(NOT s.restricted_financial OR s.project_id = ANY(${p(finance)}::bigint[]))`);
  if (f.projectId) where.push(`s.project_id = ${p(f.projectId)}`);
  if (f.status) where.push(`s.status = ${p(f.status)}`);
  if (f.type) where.push(`s.type = ${p(f.type)}`);
  if (f.view === "pending") where.push(`s.status = 'PENDING'`);
  if (f.view === "decisions") where.push(`s.type IN ('RECORD_APPROVAL','RECORD_CLIENT_DECISION')`);
  if (f.view === "follow_ups") where.push(`s.type = 'CREATE_FOLLOW_UP'`);
  if (f.view === "risks") where.push(`s.type IN ('ADD_PROJECT_RISK','ADD_BLOCKER','FLAG_SCOPE_CHANGE','FLAG_FINANCIAL_EVENT')`);
  if (f.view === "automatic") where.push(`s.automatic = 'APPLIED'`);
  if (f.view === "scope") where.push(`(s.type = 'FLAG_SCOPE_CHANGE' OR s.scope IN ('POTENTIAL_SCOPE_CHANGE','OUT_OF_SCOPE'))`);
  if (f.view === "duplicates") where.push(`s.similar_task_id IS NOT NULL`);
  const limit = Math.max(1, Math.min(200, f.limit ?? 50)), offset = Math.max(0, Math.min(100_000, f.offset ?? 0));
  const sql = `SELECT ${COLUMNS} ${FROM} WHERE ${where.join(" AND ")} ORDER BY CASE s.status WHEN 'PENDING' THEN 0 ELSE 1 END, CASE s.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END, s.created_at DESC, s.id DESC LIMIT ${limit} OFFSET ${offset}`;
  const [{ rows }, counts] = await Promise.all([
    pool.query<SuggestionRow>(sql, params),
    pool.query<{ status: string; n: number }>(`SELECT s.status, count(*)::int AS n ${FROM} WHERE ${where.join(" AND ")} GROUP BY s.status`, params),
  ]);
  return { suggestions: rows.map(parse), counts: Object.fromEntries(counts.rows.map((c) => [c.status, c.n])) as Record<string, number> };
}

async function load(id: string): Promise<SuggestionRow | null> {
  if (!isId(id)) return null;
  const { rows } = await pool.query<SuggestionRow>(`SELECT ${COLUMNS} ${FROM} WHERE s.id=$1`, [id]);
  return rows[0] ? parse(rows[0]) : null;
}

export async function getSuggestion(user: AppUser, id: string) {
  const s = await load(id);
  if (!s || !(await canViewSuggestion(user, s))) throw new AccessError("Suggestion not found.", 404);
  const decisions = await pool.query(`SELECT d.decision, d.note, d.feedback, d.created_at, u.name AS actor_name FROM ai_project_suggestion_decision d LEFT JOIN "user" u ON u.id=d.actor_id WHERE d.suggestion_id=$1 ORDER BY d.created_at`, [id]);
  const approval = await canApprove(user, s);
  return { suggestion: s, decisions: decisions.rows, canApprove: approval.ok, approveBlockedReason: approval.reason ?? null };
}

/* ───────────── edited payload validation (human version) ───────────── */

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export function validateEdit(type: SuggestionType, original: Record<string, unknown>, edit: unknown): Record<string, unknown> {
  if (!edit || typeof edit !== "object" || Array.isArray(edit)) throw new AccessError("Edited values must be an object.", 400);
  const allowed = EDITABLE[type] ?? [];
  const out: Record<string, unknown> = { ...original };
  for (const [k, v] of Object.entries(edit as Record<string, unknown>)) {
    if (!allowed.includes(k)) throw new AccessError(`"${k}" cannot be edited for this suggestion.`, 400);
    if (v !== null && typeof v !== "string") throw new AccessError(`"${k}" must be text.`, 400);
    const s = (v ?? "").trim();
    if (k === "title" && (!s || s.length > 160)) throw new AccessError("Title must be 1-160 characters.", 400);
    if ((k === "description" && s.length > 3000) || (k === "note" && (!s || s.length > 3500))) throw new AccessError("Text is too long or empty.", 400);
    if ((k === "dueDate" || k === "dueAt") && s && (!DATE.test(s.slice(0, 10)) || Number.isNaN(Date.parse(s)))) throw new AccessError("Use a valid YYYY-MM-DD date.", 400);
    if (k === "status" && type === "CHANGE_TASK_STATUS" && !["TODO", "IN_PROGRESS", "BLOCKED", "DONE"].includes(s)) throw new AccessError("Invalid task status.", 400);
    if (k === "status" && type === "CHANGE_PROJECT_STATUS" && !SUGGESTED_STATUSES.includes(s)) throw new AccessError("Projects cannot be cancelled from a suggestion.", 400);
    if (k === "priority" && !["LOW", "NORMAL", "HIGH"].includes(s)) throw new AccessError("Priority must be low, normal or high.", 400);
    if (k === "weight" && (!/^\d{1,4}$/.test(s) || Number(s) < 1 || Number(s) > 1000)) throw new AccessError("Weight must be a whole number from 1 to 1000.", 400);
    if (k === "addTask" && s !== "YES" && s !== "NO") throw new AccessError("Choose whether to create the task.", 400);
    if ((k === "assigneeId" || k === "milestoneId") && s.length > 255) throw new AccessError("Invalid reference.", 400);
    if (k === "weight") { out[k] = Number(s); continue; }
    out[k] = k === "dueAt" && s ? `${s.slice(0, 10)}T17:00:00.000Z` : s || null;
  }
  return out;
}

/* ───────────── decisions ───────────── */

async function recordDecision(id: string, actorId: string, decision: string, note = "", feedback: string | null = null, edited: Record<string, unknown> | null = null) {
  await pool.query(`INSERT INTO ai_project_suggestion_decision(suggestion_id,actor_id,decision,note,feedback,edited_payload) VALUES($1,$2,$3,$4,$5,$6::jsonb)`,
    [id, actorId, decision, note.slice(0, 1000), feedback, edited ? JSON.stringify(edited) : null]);
}

async function expireIfDue(s: SuggestionRow) {
  if (s.status === "PENDING" && s.expires_at && new Date(s.expires_at) < new Date()) {
    await pool.query(`UPDATE ai_project_suggestion SET status='EXPIRED', updated_at=now() WHERE id=$1 AND status='PENDING'`, [s.id]);
    throw new AccessError("This suggestion expired. It is kept for reference only.", 409);
  }
}

export async function rejectSuggestion(user: AppUser, id: string, decision: "REJECT" | "DISMISS", note = "", feedback: string | null = null) {
  const s = await load(id);
  if (!s || !(await canViewSuggestion(user, s))) throw new AccessError("Suggestion not found.", 404);
  const a = await canApprove(user, s);
  if (!a.ok) throw new AccessError(`You cannot decide this suggestion: ${a.reason}.`, 403);
  const status = decision === "REJECT" ? "REJECTED" : "DISMISSED";
  const r = await pool.query(`UPDATE ai_project_suggestion SET status=$2, updated_at=now() WHERE id=$1 AND status='PENDING'`, [id, status]);
  if (!r.rowCount) throw new AccessError("This suggestion was already decided.", 409);
  await recordDecision(id, user.id, decision, note, feedback);
  if (decision === "REJECT") await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'ai_suggestion.rejected',$3::jsonb)`, [s.project_id, user.id, JSON.stringify({ suggestionId: id, type: s.type })]);
  return { status };
}

export async function feedbackSuggestion(user: AppUser, id: string, feedback: string, note = "") {
  if (!["USEFUL", "NOT_USEFUL", "WRONG_PROJECT", "INACCURATE", "DUPLICATE"].includes(feedback)) throw new AccessError("Unknown feedback.", 400);
  const s = await load(id);
  if (!s || !(await canViewSuggestion(user, s))) throw new AccessError("Suggestion not found.", 404);
  await recordDecision(id, user.id, "FEEDBACK", note, feedback);
}

/**
 * Approve (optionally with edits) and apply. The approver's role and membership are re-read from the database,
 * the record is checked for changes since the suggestion was made, and the change runs through the existing
 * project service. Returns the final status (APPLIED for display-only items: acknowledged, nothing mutated).
 */
export async function approveSuggestion(sessionUser: AppUser, id: string, opts: { edited?: unknown; note?: string } = {}) {
  const user = await freshUser(sessionUser.id);
  if (!user) throw new AccessError("Access denied.", 403);
  const s = await load(id);
  if (!s || !(await canViewSuggestion(user, s))) throw new AccessError("Suggestion not found.", 404);
  await expireIfDue(s);
  const approval = await canApprove(user, s);
  if (!approval.ok) throw new AccessError(`You cannot approve this suggestion: ${approval.reason}.`, 403);
  const payload = opts.edited !== undefined && opts.edited !== null ? validateEdit(s.type, s.original_payload, opts.edited) : s.original_payload;
  // recording a scope change is a note; putting the work on the task board is an edit
  if (s.type === "FLAG_SCOPE_CHANGE" && payload.addTask === "YES" && !(await projectAccess(user, s.project_id)).edit) throw new AccessError("Creating the task needs project edit access.", 403);
  const claimed = await pool.query(`UPDATE ai_project_suggestion SET status='APPROVED', approved_payload=$2::jsonb, updated_at=now() WHERE id=$1 AND status='PENDING'`, [id, JSON.stringify(payload)]);
  if (!claimed.rowCount) throw new AccessError("This suggestion was already decided.", 409);
  await recordDecision(id, user.id, opts.edited ? "EDIT_APPROVE" : "APPROVE", opts.note ?? "", null, opts.edited ? payload : null);
  return executeSuggestion(user, id, approval.assignedOnly ?? false);
}

async function executeSuggestion(user: AppUser, id: string, assignedOnly: boolean) {
  const go = await pool.query(`UPDATE ai_project_suggestion SET status='EXECUTING', updated_at=now() WHERE id=$1 AND status='APPROVED'`, [id]);
  if (!go.rowCount) throw new AccessError("This suggestion is not ready to apply.", 409);
  const s = (await load(id))!;
  const payload = s.approved_payload ?? s.original_payload;
  const finish = async (status: "APPLIED" | "FAILED", result: Record<string, unknown> | null, error: string | null) => {
    await pool.query(`UPDATE ai_project_suggestion SET status=$2, execution_result=$3::jsonb, execution_error=$4, executed_by=$5, executed_at=now(), updated_at=now() WHERE id=$1 AND status='EXECUTING'`,
      [id, status, result ? JSON.stringify(result) : null, error, user.id]);
    return { status, result, error };
  };
  if (!s.supported) {
    await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'ai_suggestion.acknowledged',$3::jsonb)`, [s.project_id, user.id, JSON.stringify({ suggestionId: id, type: s.type })]);
    return finish("APPLIED", { acknowledged: true, mutated: false }, null);
  }
  const handler = HANDLERS[s.type];
  if (!handler) return finish("FAILED", null, "No handler for this suggestion type.");
  const ctx = { projectId: s.project_id, actorId: user.id, actorName: user.name, admin: isAdminRole(user.role), assignedOnly, suggestionId: id, threadSubject: s.thread_subject ?? "", sourceType: s.source_type ?? "EMAIL" as const, eventId: s.event_id };
  try {
    const before = await handler.read(ctx, s.target_id);
    const stale = staleFields(handler, s.current_snapshot, before);
    if (stale.length) return finish("FAILED", { before }, `The record changed since this suggestion was made (${stale.join(", ")}). Review it again before applying.`);
    const applied = await handler.apply(ctx, s.target_id, payload);
    // the change is in the project now: nothing after this may report it as failed
    const after = await handler.read(ctx, s.target_id).catch(() => null);
    const done = await finish("APPLIED", { before, after, createdId: applied.createdId ?? null }, null);
    const logged = pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'ai_suggestion.applied',$3::jsonb)`, [s.project_id, user.id, JSON.stringify({
      suggestionId: id, type: s.type, before, after, createdId: applied.createdId ?? null, approverId: user.id,
      sourceThreadId: s.thread_id, sourceMessageIds: s.evidence.map((e) => e.messageId), idempotencyKey: s.idempotency_key, edited: Boolean(s.approved_payload && JSON.stringify(s.approved_payload) !== JSON.stringify(s.original_payload)),
    })]);
    const notified = notifyProjectMembers(s.project_id, "AI_SUGGESTION_APPLIED", `Applied: ${s.title}`, `/admin/projects/${s.project_id}?tab=intelligence`, { excludeUserId: user.id, financeOnly: s.restricted_financial, editorsOnly: true });
    for (const r of await Promise.allSettled([logged, notified])) if (r.status === "rejected") console.error("[intelligence] applied, but not logged or notified", { suggestionId: id, error: r.reason instanceof Error ? r.reason.name : "error" });
    return done;
  } catch (error) {
    const message = error instanceof Error && "status" in error ? error.message : "The change could not be applied.";
    if (!(error instanceof Error && "status" in error)) console.error("[intelligence] execution failed", { suggestionId: id, type: s.type, error: error instanceof Error ? error.message : "unknown" });
    return finish("FAILED", null, message.slice(0, 300));
  }
}

/** "This is about a task we already have": ties the message to that task and closes the suggestion. Nothing new is created. */
export async function linkSuggestionToTask(sessionUser: AppUser, id: string, taskId: unknown) {
  if (!isId(taskId)) throw new AccessError("Choose a task.", 400);
  const user = await freshUser(sessionUser.id);
  if (!user) throw new AccessError("Access denied.", 403);
  const s = await load(id);
  if (!s || !(await canViewSuggestion(user, s))) throw new AccessError("Suggestion not found.", 404);
  if (!(await projectAccess(user, s.project_id)).edit) throw new AccessError("Project edit access required.", 403);
  await expireIfDue(s);
  await transaction(async (db) => {
    await lockProject(db, s.project_id);
    const { rows } = await db.query<{ title: string }>(`SELECT title FROM project_task WHERE id=$1 AND project_id=$2`, [taskId, s.project_id]);
    if (!rows[0]) throw new AccessError("Task not found.", 404);
    const claimed = await db.query(`UPDATE ai_project_suggestion SET status='APPLIED', similar_task_id=$2, execution_result=$3::jsonb, executed_by=$4, executed_at=now(), updated_at=now() WHERE id=$1 AND status='PENDING'`,
      [id, taskId, JSON.stringify({ linkedId: taskId }), user.id]);
    if (!claimed.rowCount) throw new AccessError("This suggestion was already decided.", 409);
    await addSource(db, s.project_id, taskId, { relation: "EVIDENCE", sourceType: s.source_type ?? "EMAIL", eventId: s.event_id, suggestionId: id, automatic: false });
    await db.query(`INSERT INTO ai_project_suggestion_decision(suggestion_id,actor_id,decision,note,feedback) VALUES($1,$2,'APPROVE','Added to an existing task','DUPLICATE')`, [id, user.id]);
    await log(db, s.project_id, user.id, "task.evidence_added", { id: taskId, title: rows[0].title, suggestionId: id });
  });
  return { status: "APPLIED" };
}

/** Reverts an applied change where the handler supports it and the record still holds the applied values. */
export async function revertSuggestion(sessionUser: AppUser, id: string) {
  const user = await freshUser(sessionUser.id);
  if (!user) throw new AccessError("Access denied.", 403);
  const s = await load(id);
  if (!s || !(await canViewSuggestion(user, s))) throw new AccessError("Suggestion not found.", 404);
  const approval = await canApprove(user, s);
  if (!approval.ok) throw new AccessError(`You cannot revert this suggestion: ${approval.reason}.`, 403);
  const handler = HANDLERS[s.type];
  if (s.status !== "APPLIED" || !handler?.revert || !s.supported || s.execution_result?.linkedId) throw new AccessError("This change cannot be reverted automatically.", 409);
  const ctx = { projectId: s.project_id, actorId: user.id, actorName: user.name, admin: isAdminRole(user.role), assignedOnly: approval.assignedOnly ?? false, suggestionId: id, threadSubject: s.thread_subject ?? "", sourceType: s.source_type ?? "EMAIL" as const, eventId: s.event_id };
  const result = (s.execution_result ?? {}) as { before?: Record<string, unknown>; after?: Record<string, unknown>; createdId?: string };
  const now = await handler.read(ctx, s.target_id);
  if (handler.guard.length && staleFields(handler, result.after ?? null, now).length) throw new AccessError("The record changed after this suggestion was applied; revert it by hand.", 409);
  const claimed = await pool.query(`UPDATE ai_project_suggestion SET reverted_at=now(), updated_at=now() WHERE id=$1 AND status='APPLIED' AND reverted_at IS NULL`, [id]);
  if (!claimed.rowCount) throw new AccessError("Already reverted.", 409);
  try { await handler.revert(ctx, s.target_id, result.before ?? null, { createdId: result.createdId ?? undefined }); }
  catch (error) {
    // nothing was undone, so it must not read as reverted
    await pool.query(`UPDATE ai_project_suggestion SET reverted_at=NULL, updated_at=now() WHERE id=$1`, [id]);
    throw error;
  }
  await recordDecision(id, user.id, "REVERT");
  await pool.query(`INSERT INTO project_activity(project_id,actor_id,action,metadata) VALUES($1,$2,'ai_suggestion.reverted',$3::jsonb)`, [s.project_id, user.id, JSON.stringify({ suggestionId: id, type: s.type })]);
  return { reverted: true };
}

export { expireSuggestions } from "@/lib/intelligence/suggestion-cleanup";

/** Quality metrics for the admin overview (no email content). */
export async function suggestionMetrics(user: AppUser) {
  const visible = await visibleProjectIds(user);
  const { rows } = await pool.query<{ type: string; status: string; n: number }>(
    `SELECT type, status, count(*)::int AS n FROM ai_project_suggestion WHERE automatic IS DISTINCT FROM 'APPLIED' AND created_at > now() - interval '90 days' AND ($1::bigint[] IS NULL OR project_id = ANY($1::bigint[])) GROUP BY type, status`, [visible]);
  const fb = await pool.query<{ feedback: string; n: number }>(
    `SELECT d.feedback, count(*)::int AS n FROM ai_project_suggestion_decision d JOIN ai_project_suggestion s ON s.id=d.suggestion_id WHERE d.feedback IS NOT NULL AND ($1::bigint[] IS NULL OR s.project_id = ANY($1::bigint[])) GROUP BY d.feedback`, [visible]);
  const auto = await pool.query<{ created: number; reverted: number }>(`SELECT count(*)::int AS created, count(reverted_at)::int AS reverted FROM ai_project_suggestion WHERE automatic='APPLIED' AND type='CREATE_TASK' AND created_at > now() - interval '90 days' AND ($1::bigint[] IS NULL OR project_id = ANY($1::bigint[]))`, [visible]);
  const decided = rows.filter((r) => ["APPLIED", "REJECTED", "DISMISSED", "FAILED"].includes(r.status));
  const applied = decided.filter((r) => r.status === "APPLIED").reduce((a, r) => a + r.n, 0);
  const total = decided.reduce((a, r) => a + r.n, 0);
  return { byTypeStatus: rows, feedback: fb.rows, automatic: auto.rows[0], acceptanceRate: total ? applied / total : null };
}
