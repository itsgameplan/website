import { pool } from "@/lib/db";
import { addTask, deleteTask, updateMilestone, updateProject, updateTask } from "@/lib/projects";
import { addComment } from "@/lib/collaboration";
import { addSource, createFromSuggestion, undoCreatedTask } from "@/lib/intelligence/automatic";
import { log, ProjectError, transaction } from "@/lib/project-writes";
import { SOURCE_LABELS, type SourceType, type SuggestionType } from "@/lib/intelligence/types";

/**
 * Allowlisted handlers that apply an APPROVED suggestion through the existing project services, which do their
 * own validation, transactions, activity logging and notifications. There is no generic "run this update" path
 * and no SQL from the model: each type maps to exactly one service call with whitelisted fields.
 */
export type ExecContext = { projectId: string; actorId: string; actorName: string; /** the actor is an owner or admin */ admin: boolean; assignedOnly: boolean; suggestionId: string; threadSubject: string; sourceType: SourceType; eventId: string | null };
export type Snapshot = Record<string, unknown> | null;
type Handler = {
  /** current values of the fields this change touches (for the stale check and before/after audit) */
  read(ctx: ExecContext, targetId: string | null): Promise<Snapshot>;
  /** which snapshot fields must still match the suggestion's snapshot for the change to be safe */
  guard: string[];
  apply(ctx: ExecContext, targetId: string | null, payload: Record<string, unknown>): Promise<{ createdId?: string; createdTask?: boolean }>;
  revert?(ctx: ExecContext, targetId: string | null, before: Snapshot, result: { createdId?: string }): Promise<void>;
};

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));
const day = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : d == null ? null : String(d).slice(0, 10));

async function readTask(ctx: ExecContext, id: string | null) {
  if (!id) return null;
  const { rows } = await pool.query(`SELECT title, description, status, due_at, assignee_id, milestone_id, updated_at FROM project_task WHERE id=$1 AND project_id=$2`, [id, ctx.projectId]);
  const t = rows[0];
  return t ? { title: t.title, description: t.description, status: t.status, due_at: iso(t.due_at), assignee_id: t.assignee_id, updated_at: iso(t.updated_at) } : null;
}
async function readMilestone(ctx: ExecContext, id: string | null) {
  if (!id) return null;
  const { rows } = await pool.query(`SELECT title, due_date, updated_at FROM project_milestone WHERE id=$1 AND project_id=$2`, [id, ctx.projectId]);
  return rows[0] ? { title: rows[0].title, due_date: day(rows[0].due_date), updated_at: iso(rows[0].updated_at) } : null;
}
async function readProject(ctx: ExecContext) {
  const { rows } = await pool.query(`SELECT status, due_date, updated_at FROM project WHERE id=$1 AND archived=false`, [ctx.projectId]);
  return rows[0] ? { status: rows[0].status, due_date: day(rows[0].due_date), updated_at: iso(rows[0].updated_at) } : null;
}

const LABEL: Partial<Record<SuggestionType, string>> = {
  ADD_PROJECT_NOTE: "Note", RECORD_CLIENT_DECISION: "Client decision", RECORD_APPROVAL: "Client approval", ADD_PROJECT_RISK: "Risk",
  FLAG_SCOPE_CHANGE: "Possible scope change", ADD_BLOCKER: "Blocker",
};
function noteBody(type: SuggestionType, ctx: ExecContext, payload: Record<string, unknown>) {
  const note = String(payload.note ?? "").slice(0, 3500);
  // commercial notes are never copied into comments, which every project member can read
  const extra = [payload.dateIsCommitment === false && payload.dueDate ? "Date is a client preference, not a commitment." : ""].filter(Boolean).join("\n");
  const from = ctx.sourceType === "EMAIL" ? "email" : SOURCE_LABELS[ctx.sourceType];
  return `[${LABEL[type] ?? "Note"} · from ${from}, approved by ${ctx.actorName}]\n${note}${extra ? `\n${extra}` : ""}\nSource: ${ctx.sourceType === "EMAIL" ? `"${ctx.threadSubject.slice(0, 150)}"` : SOURCE_LABELS[ctx.sourceType]} (AI suggestion #${ctx.suggestionId})`.slice(0, 5000);
}

const noteHandler = (type: SuggestionType): Handler => ({
  read: async () => null, guard: [],
  apply: async (ctx, _t, payload) => ({ createdId: String(await addComment(ctx.projectId, ctx.actorId, noteBody(type, ctx, payload), [], undefined, [], { clientVisible: false, fromAi: true })) }),
});
const taskField = (fields: string[], toInput: (p: Record<string, unknown>) => Record<string, unknown>): Handler => ({
  read: readTask, guard: fields,
  apply: async (ctx, id, payload) => { await updateTask(ctx.projectId, id!, toInput(payload), ctx.actorId, ctx.assignedOnly); return {}; },
  revert: async (ctx, id, before) => {
    if (!before) return;
    const map: Record<string, string> = { status: "status", due_at: "dueAt", assignee_id: "assigneeId", title: "title", description: "description" };
    await updateTask(ctx.projectId, id!, Object.fromEntries(fields.map((f) => [map[f], before[f]])), ctx.actorId, ctx.assignedOnly);
  },
});

/** Ties the message behind a suggestion to a task that already exists. The task itself stays as it is. */
export async function linkSource(ctx: Pick<ExecContext, "projectId" | "actorId" | "suggestionId" | "sourceType" | "eventId">, taskId: string) {
  await transaction(async (db) => {
    const { rows } = await db.query<{ title: string }>(`SELECT t.title FROM project_task t JOIN project p ON p.id=t.project_id AND p.archived=false WHERE t.id=$1 AND t.project_id=$2 FOR SHARE OF t`, [taskId, ctx.projectId]);
    if (!rows[0]) throw new ProjectError("Task not found.", 404);
    await addSource(db, ctx.projectId, taskId, { relation: "EVIDENCE", sourceType: ctx.sourceType, eventId: ctx.eventId, suggestionId: ctx.suggestionId, automatic: false });
    await log(db, ctx.projectId, ctx.actorId, "task.evidence_added", { id: taskId, title: rows[0].title, suggestionId: ctx.suggestionId });
  });
}

export const HANDLERS: Partial<Record<SuggestionType, Handler>> = {
  CREATE_TASK: {
    read: async () => null, guard: [],
    apply: async (ctx, _t, p) => ({ createdId: await createFromSuggestion(ctx.projectId, ctx.suggestionId, { title: p.title, description: p.description, dueAt: p.dueAt ? `${String(p.dueAt).slice(0, 10)}T17:00:00.000Z` : null, assigneeId: p.assigneeId ?? null, milestoneId: p.milestoneId ?? null,
      ...(p.priority ? { priority: p.priority } : {}), ...(p.weight ? { weight: p.weight } : {}) }, ctx.actorId) }),
    revert: async (ctx, _t, _b, r) => { if (r.createdId) await undoCreatedTask(ctx.projectId, r.createdId, ctx.actorId); },
  },
  UPDATE_TASK: taskField(["title", "description"], (p) => ({ ...(p.title ? { title: p.title } : {}), ...(p.description ? { description: p.description } : {}) })),
  CHANGE_TASK_STATUS: taskField(["status"], (p) => ({ status: p.status })),
  ASSIGN_TASK: taskField(["assignee_id"], (p) => ({ assigneeId: p.assigneeId })),
  CHANGE_TASK_DEADLINE: taskField(["due_at"], (p) => ({ dueAt: p.dueAt })),
  CHANGE_PROJECT_STATUS: {
    read: (ctx) => readProject(ctx), guard: ["status"],
    apply: async (ctx, _t, p) => { await updateProject(ctx.projectId, { status: p.status }, ctx.actorId, { admin: ctx.admin }); return {}; },
    revert: async (ctx, _t, before) => { if (before) await updateProject(ctx.projectId, { status: before.status }, ctx.actorId, { undo: true }); },
  },
  CHANGE_PROJECT_DEADLINE: {
    read: (ctx) => readProject(ctx), guard: ["due_date"],
    apply: async (ctx, _t, p) => { await updateProject(ctx.projectId, { dueDate: p.dueDate }, ctx.actorId); return {}; },
    revert: async (ctx, _t, before) => { if (before) await updateProject(ctx.projectId, { dueDate: before.due_date ?? "" }, ctx.actorId); },
  },
  UPDATE_MILESTONE: {
    read: readMilestone, guard: ["due_date", "title"],
    apply: async (ctx, id, p) => { await updateMilestone(ctx.projectId, id!, { ...(p.dueDate ? { dueDate: p.dueDate } : {}), ...(p.title ? { title: p.title } : {}) }, ctx.actorId); return {}; },
    revert: async (ctx, id, before) => { if (before) await updateMilestone(ctx.projectId, id!, { dueDate: before.due_date ?? "", title: before.title }, ctx.actorId); },
  },
  ADD_PROJECT_NOTE: noteHandler("ADD_PROJECT_NOTE"),
  RECORD_CLIENT_DECISION: noteHandler("RECORD_CLIENT_DECISION"),
  RECORD_APPROVAL: noteHandler("RECORD_APPROVAL"),
  ADD_PROJECT_RISK: noteHandler("ADD_PROJECT_RISK"),
  // accepted extra work can go straight to the task board; that is when it starts to count in the progress
  FLAG_SCOPE_CHANGE: {
    read: async () => null, guard: [],
    apply: async (ctx, t, p) => {
      const note = await noteHandler("FLAG_SCOPE_CHANGE").apply(ctx, t, p);
      if (p.addTask !== "YES") return note;
      return { createdId: await createFromSuggestion(ctx.projectId, ctx.suggestionId, { title: p.title, description: p.taskDescription || p.note, weight: p.weight ?? 3 }, ctx.actorId), createdTask: true };
    },
  },
  LINK_TO_TASK: {
    read: readTask, guard: [],
    apply: async (ctx, id) => { await linkSource(ctx, id!); return {}; },
  },
  CREATE_FOLLOW_UP: {
    read: async () => null, guard: [],
    apply: async (ctx, _t, p) => ({ createdId: String(await addTask(ctx.projectId, { title: p.title, description: p.description, dueAt: p.dueAt ? `${String(p.dueAt).slice(0, 10)}T17:00:00.000Z` : null, assigneeId: p.assigneeId ?? null }, ctx.actorId)) }),
    revert: async (ctx, _t, _b, r) => { if (r.createdId) await deleteTask(ctx.projectId, r.createdId, ctx.actorId); },
  },
  ADD_BLOCKER: {
    read: readTask, guard: ["status"],
    apply: async (ctx, id, p) => {
      if (id && p.status === "BLOCKED") await updateTask(ctx.projectId, id, { status: "BLOCKED" }, ctx.actorId, ctx.assignedOnly);
      return { createdId: String(await addComment(ctx.projectId, ctx.actorId, noteBody("ADD_BLOCKER", ctx, p), [], undefined, [], { clientVisible: false, fromAi: true })) };
    },
  },
};

/** Fields of `before` the change depends on must equal the suggestion's snapshot, else the record moved on. */
export function staleFields(handler: Handler, snapshot: Snapshot, current: Snapshot): string[] {
  if (!handler.guard.length || !snapshot) return [];
  if (!current) return ["record deleted"];
  return handler.guard.filter((f) => f in snapshot && String(snapshot[f] ?? "") !== String(current[f] ?? ""));
}
