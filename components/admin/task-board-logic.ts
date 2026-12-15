/**
 * Pure logic of the task board (no React, no DOM): optimistic moves with per-task pending state, weight-based
 * progress, date-only due dates and filters. Kept apart from task-board.tsx so it can be tested directly.
 */

export type TaskStatus = "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE";
export const TASK_STATUSES: readonly TaskStatus[] = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"];
export const STATUS_LABELS: Record<TaskStatus, string> = { TODO: "Backlog", IN_PROGRESS: "In progress", BLOCKED: "Blocked", DONE: "Done" };
/** Drag type of a task card: only drags carrying it are accepted, so text or files dragged in from elsewhere are ignored. */
export const TASK_DRAG = "application/x-gameplan-task";

export type TaskLike = { id: number; title: string; status: string; priority: string; assignee_id: string | null; milestone_id: number | null; due_at: string | null; weight: number };

/* ───────── optimistic moves ───────── */

/**
 * What the board shows for a task while its saves are running. `status` is the newest wanted status, `seq` numbers
 * the moves (so a late answer to an old move cannot undo a newer one), `inflight` counts saves not yet answered,
 * and `settled` marks an entry whose saves are all done and that is only waiting for the refreshed data.
 */
export type Pending = { status: TaskStatus; seq: number; inflight: number; settled: boolean };
export type PendingMap = Record<number, Pending>;

/** The tasks as shown: a pending move overrides the status the server last sent. */
export function applyPending<T extends { id: number; status: string }>(tasks: T[], pending: PendingMap): T[] {
  return tasks.map((task) => (pending[task.id] ? { ...task, status: pending[task.id].status } : task));
}
/** A new move of a task (the board shows it at once). Moves of one task get increasing `seq` numbers. */
export function startMove(pending: PendingMap, taskId: number, status: TaskStatus): { pending: PendingMap; seq: number } {
  const before = pending[taskId];
  const seq = (before?.seq ?? 0) + 1;
  return { pending: { ...pending, [taskId]: { status, seq, inflight: (before?.inflight ?? 0) + 1, settled: false } }, seq };
}
/**
 * One save was answered. A failed save of the newest move rolls the task back (the entry is removed, so the
 * server's status shows again) and asks for an error message; a failed save of an older move is ignored, because
 * a newer move is already on its way. Once no save is left the entry is `settled` and waits for the refreshed data.
 */
export function finishMove(pending: PendingMap, taskId: number, seq: number, ok: boolean): { pending: PendingMap; rolledBack: boolean } {
  const entry = pending[taskId];
  if (!entry) return { pending, rolledBack: false };
  const inflight = Math.max(0, entry.inflight - 1);
  if (!ok && entry.seq === seq) {
    const { [taskId]: _gone, ...rest } = pending; void _gone;
    return { pending: rest, rolledBack: true };
  }
  return { pending: { ...pending, [taskId]: { ...entry, inflight, settled: inflight === 0 } }, rolledBack: false };
}
/** Fresh data from the server arrived: settled entries are done, entries with saves still running stay. */
export function reconcile(pending: PendingMap): PendingMap {
  return Object.fromEntries(Object.entries(pending).filter(([, entry]) => !entry.settled)) as unknown as PendingMap;
}

/* ───────── progress ───────── */

export type Progress = { count: number; doneCount: number; totalWeight: number; doneWeight: number; percent: number };
/** Weight-based progress: completed weight over total weight (a task without a valid weight counts as 1). */
export function progressOf(tasks: { status: string; weight: number }[]): Progress {
  let totalWeight = 0, doneWeight = 0, doneCount = 0;
  for (const task of tasks) {
    const weight = Number.isFinite(task.weight) && task.weight > 0 ? task.weight : 1;
    totalWeight += weight;
    if (task.status === "DONE") { doneWeight += weight; doneCount += 1; }
  }
  return { count: tasks.length, doneCount, totalWeight, doneWeight, percent: totalWeight ? Math.round((100 * doneWeight) / totalWeight) : 0 };
}

/* ───────── dates ───────── */

/** The calendar day a due date means. Due dates are stored at UTC midnight, so the UTC date is the date the person picked. */
export const dueDay = (value: string | null | undefined) => (value ? value.slice(0, 10) : null);
/** Today in the viewer's own time zone as YYYY-MM-DD. */
export function localToday(now = new Date()) {
  const month = String(now.getMonth() + 1).padStart(2, "0"), day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}
const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
/** "15 Dec" for a due date, the same in every time zone (the day is read as UTC, not shifted to local time). */
export function dueText(value: string | null | undefined) {
  const day = dueDay(value);
  return day ? dayFormat.format(new Date(`${day}T00:00:00Z`)) : "No due date";
}
/** Past its day and not done. `today` is a YYYY-MM-DD string (see localToday). */
export const isOverdue = (task: { due_at: string | null; status: string }, today: string) => {
  const day = dueDay(task.due_at);
  return Boolean(day && day < today && task.status !== "DONE");
};

/* ───────── filters ───────── */

export type TaskFilter = { milestone: string; assignee: string; priority: string };
export const NO_FILTER: TaskFilter = { milestone: "all", assignee: "all", priority: "all" };
/** milestone: all | none | id; assignee: all | none | user id; priority: all | LOW | NORMAL | HIGH. */
export function filterTasks<T extends TaskLike>(tasks: T[], filter: TaskFilter): T[] {
  return tasks.filter((task) =>
    (filter.milestone === "all" || (filter.milestone === "none" ? task.milestone_id == null : String(task.milestone_id) === filter.milestone)) &&
    (filter.assignee === "all" || (filter.assignee === "none" ? task.assignee_id == null : task.assignee_id === filter.assignee)) &&
    (filter.priority === "all" || task.priority === filter.priority));
}
export const isFiltered = (filter: TaskFilter) => filter.milestone !== "all" || filter.assignee !== "all" || filter.priority !== "all";

/** Weight field text → a whole number 1..1000, or an error message. */
export function parseWeight(text: string): { value: number } | { error: string } {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return { error: "Weight must be a whole number from 1 to 1000." };
  const value = Number(trimmed);
  return value >= 1 && value <= 1000 ? { value } : { error: "Weight must be a whole number from 1 to 1000." };
}

/** The fields that differ from what the form opened with, so saving one edit never undoes a colleague's newer change to another. */
export function changedFields<T extends Record<string, unknown>>(opened: T, now: T): Partial<T> {
  return Object.fromEntries(Object.entries(now).filter(([key, value]) => value !== opened[key])) as Partial<T>;
}
