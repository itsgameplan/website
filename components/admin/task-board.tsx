"use client";

import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Ban, CalendarDays, CheckCircle2, Circle, Clock3, Plus, Scale, Sparkles, X } from "lucide-react";
import {
  changedFields, NO_FILTER, STATUS_LABELS, TASK_DRAG, TASK_STATUSES, applyPending, dueDay, dueText, filterTasks, finishMove, isFiltered, isOverdue, localToday,
  parseWeight, progressOf, reconcile, startMove, type PendingMap, type TaskFilter, type TaskStatus,
} from "@/components/admin/task-board-logic";
import { SOURCE_LABELS, type SourceType } from "@/lib/intelligence/types";

export type BoardTask = {
  id: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  assignee_id: string | null;
  assignee_name: string | null;
  milestone_id: number | null;
  due_at: string | null;
  weight: number;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  /** tasks this one waits for (a reminder, not a lock: the status stays a person's decision) */
  depends_on?: number[];
  /** the client messages behind this task: where they came from, never what they say */
  sources?: { relation: "CREATED" | "EVIDENCE"; source: SourceType; automatic: boolean; at: string }[] | null;
};

type Member = { id: string; name: string };
type Milestone = { id: number; title: string };
const lanes = [
  { status: "TODO", Icon: Circle },
  { status: "IN_PROGRESS", Icon: Clock3 },
  { status: "BLOCKED", Icon: Ban },
  { status: "DONE", Icon: CheckCircle2 },
] as const satisfies readonly { status: TaskStatus; Icon: typeof Circle }[];

/** "Created by AI from an email shared with the project · 2 later messages are about it" */
function TaskOrigin({ sources }: { sources: BoardTask["sources"] }) {
  if (!sources?.length) return null;
  const made = sources.find((s) => s.relation === "CREATED"), later = sources.length - (made ? 1 : 0);
  return <p className="gp-task-origin"><Sparkles size={13} aria-hidden="true" /><span>
    {made && <>{made.automatic ? "Created by AI" : "Created from an approved AI suggestion"}, from {SOURCE_LABELS[made.source]}</>}
    {later > 0 && <>{made ? " · " : ""}{later} {made ? "later " : ""}{later === 1 ? "message is" : "messages are"} about this task</>}
  </span></p>;
}

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
const asStatus = (value: string): TaskStatus => (TASK_STATUSES.find((s) => s === value) ?? "TODO");
async function request(path: string, method: "POST" | "PATCH" | "DELETE", fields?: Record<string, unknown>) {
  const response = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: fields ? JSON.stringify(fields) : undefined });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Could not save the task.");
  return result;
}

export function TaskBoard({ projectId, tasks, members, milestones, userId, canEdit, onChange }: {
  projectId: string;
  tasks: BoardTask[];
  members: Member[];
  milestones: Milestone[];
  userId: string;
  canEdit: boolean;
  onChange: () => void;
}) {
  const [filter, setFilter] = useState<TaskFilter>(NO_FILTER);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [creating, setCreating] = useState<TaskStatus | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<PendingMap>({});
  const [seen, setSeen] = useState(tasks);
  const pendingRef = useRef<PendingMap>({});
  const queues = useRef<Record<number, Promise<void>>>({});
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const today = localToday();

  const update = (next: PendingMap) => { pendingRef.current = next; setPending(next); };
  // fresh data from the server: entries whose saves are all done have served their purpose
  if (seen !== tasks) { setSeen(tasks); setPending(reconcile(pending)); }
  useEffect(() => { pendingRef.current = pending; }, [pending]);

  const shown = applyPending(tasks, pending);
  const selected = shown.find((task) => task.id === selectedId);
  const visible = filterTasks(shown, filter);
  const progress = progressOf(visible);
  const blocked = visible.filter((task) => task.status === "BLOCKED").length;
  const canMove = (task: BoardTask) => canEdit || task.assignee_id === userId;
  const filtered = isFiltered(filter);

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (selectedId !== null || creating !== null) { if (!node.open) node.showModal(); }
    else if (node.open) node.close();
  }, [selectedId, creating]);

  function open(task: BoardTask | null, status: TaskStatus = "TODO") {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setError("");
    if (task) setSelectedId(task.id); else setCreating(status);
  }

  /** Shows the move at once, then saves; saves of one task run in click order. A failure rolls back and names the task. */
  function move(task: BoardTask, status: TaskStatus) {
    if (!canMove(task)) return;
    const current = pendingRef.current[task.id]?.status ?? asStatus(task.status);
    if (current === status) return;
    setError("");
    const started = startMove(pendingRef.current, task.id, status);
    update(started.pending);
    queues.current[task.id] = (queues.current[task.id] ?? Promise.resolve()).then(async () => {
      let failure = "";
      try { await request(`/api/admin/projects/${projectId}/tasks/${task.id}`, "PATCH", { status }); }
      catch (cause) { failure = (cause as Error).message; }
      const done = finishMove(pendingRef.current, task.id, started.seq, !failure);
      update(done.pending);
      if (done.rolledBack) setError(`Could not move "${task.title}" to ${STATUS_LABELS[status]}: ${failure}`);
      const left = pendingRef.current[task.id];
      if (!left || left.inflight === 0) onChange(); // reconcile with the server
    });
  }

  function drop(event: DragEvent<HTMLElement>, status: TaskStatus) {
    event.preventDefault();
    setOver(null);
    const id = Number(event.dataTransfer.getData(TASK_DRAG));
    const task = shown.find((item) => item.id === id);
    if (task) move(task, status);
  }

  /** Saves the dialog's form. Returns an error message (the dialog stays open with the input kept) or "" on success. */
  async function save(fields: Record<string, unknown>) {
    try {
      await request(selected ? `/api/admin/projects/${projectId}/tasks/${selected.id}` : `/api/admin/projects/${projectId}/tasks`, selected ? "PATCH" : "POST", fields);
    } catch (cause) { return (cause as Error).message; }
    dialog.current?.close();
    onChange();
    return "";
  }
  async function remove() {
    if (!selected) return "";
    try { await request(`/api/admin/projects/${projectId}/tasks/${selected.id}`, "DELETE"); }
    catch (cause) { return (cause as Error).message; }
    dialog.current?.close();
    onChange();
    return "";
  }

  const select = (name: keyof TaskFilter) => (value: string) => setFilter((f) => ({ ...f, [name]: value }));
  return <section className="gp-task-workspace" aria-label="Task board">
    <div className="gp-task-toolbar">
      <div className="gp-task-filters">
        <label>Milestone<select value={filter.milestone} onChange={(e) => select("milestone")(e.target.value)}><option value="all">All milestones</option><option value="none">No milestone</option>{milestones.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <label>Assignee<select value={filter.assignee} onChange={(e) => select("assignee")(e.target.value)}><option value="all">Anyone</option><option value={userId}>Me</option><option value="none">Unassigned</option>{members.filter((m) => m.id !== userId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label>Priority<select value={filter.priority} onChange={(e) => select("priority")(e.target.value)}><option value="all">Any priority</option><option value="HIGH">High</option><option value="NORMAL">Normal</option><option value="LOW">Low</option></select></label>
        {filtered && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setFilter(NO_FILTER)}>Clear filters</button>}
      </div>
      <div className="gp-task-count" title="Completed weight over total weight">
        <strong>{progress.percent}%</strong>
        <span className="gp-task-progress" role="progressbar" aria-label="Task progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}><span style={{ width: `${progress.percent}%` }} /></span>
        <span className="ga-muted">{progress.doneCount} of {progress.count} done</span>
        {blocked > 0 && <span className="gp-task-blocked-badge"><Ban size={13} aria-hidden="true" />{blocked} blocked</span>}
      </div>
      {canEdit && <button type="button" className="ga-btn ga-btn-primary gp-task-add" onClick={() => open(null)}><Plus size={18} /> Add task</button>}
    </div>
    <div aria-live="polite">{error && <p className="ga-error" role="alert">{error}</p>}</div>
    <div className="gp-task-board">{lanes.map(({ status, Icon }) => {
      const label = STATUS_LABELS[status];
      const laneTasks = visible.filter((task) => task.status === status);
      return <section key={status} className={`gp-task-lane gp-task-lane-${status.toLowerCase()} ${over === status ? "is-over" : ""}`} aria-label={`${label}: ${laneTasks.length} tasks`}
        onDragOver={(event) => { if (event.dataTransfer.types.includes(TASK_DRAG)) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; setOver(status); } }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(null); }}
        onDrop={(event) => drop(event, status)}>
        <header><Icon size={20} aria-hidden="true" /><h2>{label}</h2><span>{laneTasks.length}</span></header>
        <div className="gp-task-lane-cards">{laneTasks.map((task) => {
          const overdue = isOverdue(task, today);
          return <article key={task.id} className={`gp-task-card ${pending[task.id] ? "is-pending" : ""} ${task.status === "BLOCKED" ? "is-blocked" : ""}`} aria-busy={Boolean(pending[task.id] && !pending[task.id].settled)}
            draggable={canMove(task)}
            onDragStart={(event) => { event.dataTransfer.setData(TASK_DRAG, String(task.id)); event.dataTransfer.effectAllowed = "move"; }}
            onDragEnd={() => setOver(null)}>
            <button type="button" className="gp-task-card-open" onClick={() => open(task)} aria-label={`Open ${task.title}`}>
              <strong>{task.title}</strong>
              <span className="gp-task-card-meta">
                <span className={`gp-task-priority gp-task-priority-${task.priority.toLowerCase()}`}>{task.priority.toLowerCase()}</span>
                <span className={overdue ? "gp-task-overdue" : ""}><CalendarDays size={14} aria-hidden="true" /> {dueText(task.due_at)}{overdue && <b> · overdue</b>}</span>
                {task.weight !== 1 && <span className="gp-task-weight" title={`Weight ${task.weight}`}><Scale size={13} aria-hidden="true" />{task.weight}</span>}
                {task.sources?.some((s) => s.relation === "CREATED" && s.automatic) && <span className="gp-task-ai"><Sparkles size={13} aria-hidden="true" />Created by AI</span>}
                {task.assignee_name && <span className="gp-task-avatar" title={task.assignee_name}>{initials(task.assignee_name)}</span>}
              </span>
            </button>
            {canMove(task) && <label className="gp-task-move"><span className="gp-sr">Move {task.title} to</span>
              <select value={asStatus(task.status)} onChange={(event) => move(task, asStatus(event.target.value))}>{TASK_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}</select>
            </label>}
          </article>;
        })}
          {!laneTasks.length && <p className="gp-task-empty">{filtered ? "No matching tasks" : canEdit ? "Drop a task here" : "Nothing here"}</p>}
        </div>
        {canEdit && <button type="button" className="gp-task-lane-add" onClick={() => open(null, status)}><Plus size={17} /> Add task</button>}
      </section>;
    })}</div>
    <dialog ref={dialog} className="gp-task-dialog" aria-labelledby="gp-task-dialog-title"
      onClose={() => { setSelectedId(null); setCreating(null); returnFocus.current?.focus(); }}
      onClick={(event) => { if (event.target === dialog.current) dialog.current?.close(); }}>
      <div className="gp-task-dialog-head"><div><span className="ga-label">{selected ? `Task #${selected.id}` : "New task"}</span><h2 id="gp-task-dialog-title">{selected?.title || "Add task"}</h2></div><button type="button" className="gp-task-dialog-close" aria-label="Close" onClick={() => dialog.current?.close()}><X size={20} /></button></div>
      {(selected || creating) && <TaskForm key={selected?.id ?? `new-${creating}`} task={selected ?? null} waitsFor={tasks.filter((t) => selected?.depends_on?.includes(t.id))} startStatus={creating ?? "TODO"} members={members} milestones={milestones} canEdit={canEdit} canMove={selected ? canMove(selected) : canEdit}
        onSave={save} onDelete={remove} onCancel={() => dialog.current?.close()} />}
    </dialog>
  </section>;
}

function TaskForm({ task, waitsFor, startStatus, members, milestones, canEdit, canMove, onSave, onDelete, onCancel }: {
  task: BoardTask | null; waitsFor: BoardTask[]; startStatus: TaskStatus; members: Member[]; milestones: Milestone[]; canEdit: boolean; canMove: boolean;
  onSave: (fields: Record<string, unknown>) => Promise<string>; onDelete: () => Promise<string>; onCancel: () => void;
}) {
  // controlled fields: what was typed stays when a save fails
  const [opened] = useState({
    title: task?.title ?? "", description: task?.description ?? "", status: task ? asStatus(task.status) : startStatus, priority: task?.priority ?? "NORMAL",
    assigneeId: task?.assignee_id ?? "", dueAt: dueDay(task?.due_at) ?? "", milestoneId: task?.milestone_id ? String(task.milestone_id) : "", weight: String(task?.weight ?? 1),
  });
  const [form, setForm] = useState(opened);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const set = (name: keyof typeof form) => (event: { target: { value: string } }) => setForm((f) => ({ ...f, [name]: event.target.value }));
  const readOnly = Boolean(task) && !canEdit && !canMove;

  async function run(work: () => Promise<string>) {
    setBusy(true); setError("");
    const message = await work();
    if (message) { setError(message); setBusy(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const changed = changedFields(opened, form);
    if (task && !Object.keys(changed).length) return onCancel();
    if (!canEdit) return void run(() => onSave({ status: form.status }));
    const weight = parseWeight(form.weight);
    if ("error" in weight) return setError(weight.error);
    const fields = { title: form.title, description: form.description, status: form.status, priority: form.priority, assigneeId: form.assigneeId || null, milestoneId: form.milestoneId || null, dueAt: form.dueAt || null, weight: weight.value };
    void run(() => onSave(task ? Object.fromEntries(Object.entries(fields).filter(([key]) => key in changed)) : fields));
  }

  const dependencies = waitsFor.length > 0 && <div className="gp-task-waits"><strong>Waits for</strong><ul>{waitsFor.map((t) => <li key={t.id}>{t.title} <small className="ga-muted">{STATUS_LABELS[asStatus(t.status)]}</small></li>)}</ul></div>;
  if (readOnly && task) return <>
    <TaskOrigin sources={task.sources} />
    <dl className="gp-task-readonly">
      <dt>Status</dt><dd>{STATUS_LABELS[asStatus(task.status)]}</dd><dt>Priority</dt><dd>{task.priority.toLowerCase()}</dd><dt>Assignee</dt><dd>{task.assignee_name || "Unassigned"}</dd>
      <dt>Due</dt><dd>{dueText(task.due_at)}</dd><dt>Milestone</dt><dd>{milestones.find((m) => m.id === task.milestone_id)?.title || "None"}</dd><dt>Weight</dt><dd>{task.weight}</dd>
      <dt>Description</dt><dd>{task.description || "No description."}</dd>
    </dl>
    {dependencies}
  </>;

  const removedAssignee = task?.assignee_id && !members.some((m) => m.id === task.assignee_id);
  return <form className="gp-task-dialog-form" onSubmit={submit}>
    {task && <div className="gp-task-dialog-info"><span>Created {new Date(task.created_at).toLocaleDateString()}</span><span>Updated {new Date(task.updated_at).toLocaleDateString()}</span>{task.completed_at && <span>Completed {new Date(task.completed_at).toLocaleDateString()}</span>}</div>}
    <TaskOrigin sources={task?.sources} />
    <label>Title<input value={form.title} onChange={set("title")} disabled={!canEdit} required maxLength={160} autoFocus={!task} /></label>
    <label>Description<textarea value={form.description} onChange={set("description")} disabled={!canEdit} rows={4} maxLength={3000} placeholder="Add details for this task" /></label>
    {dependencies}
    <div className="gp-task-dialog-fields">
      <label>Status<select value={form.status} onChange={set("status")}>{TASK_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}</select></label>
      <label>Priority<select value={form.priority} onChange={set("priority")} disabled={!canEdit}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option></select></label>
      <label>Assignee<select value={form.assigneeId} onChange={set("assigneeId")} disabled={!canEdit}><option value="">Unassigned</option>{removedAssignee && task && <option value={task.assignee_id ?? ""}>{task.assignee_name} (left the project)</option>}{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <label>Due date<input type="date" value={form.dueAt} onChange={set("dueAt")} disabled={!canEdit} /></label>
      <label>Milestone<select value={form.milestoneId} onChange={set("milestoneId")} disabled={!canEdit}><option value="">None</option>{milestones.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</select></label>
      <label>Weight (1–1000)<input type="number" inputMode="numeric" min={1} max={1000} step={1} value={form.weight} onChange={set("weight")} disabled={!canEdit} required aria-describedby="gp-weight-hint" /><small id="gp-weight-hint" className="ga-muted">How much this task counts toward progress.</small></label>
    </div>
    <div aria-live="polite">{error && <p className="ga-error" role="alert">{error}</p>}</div>
    <div className="gp-task-dialog-actions">
      {task && canEdit && (confirming
        ? <span className="gp-task-confirm" role="group" aria-label="Confirm delete"><span>Delete this task for good?</span><button type="button" className="ga-btn ga-btn-ghost" onClick={() => setConfirming(false)} disabled={busy}>Keep</button><button type="button" className="ga-btn ga-btn-danger" disabled={busy} onClick={() => run(onDelete)}>{busy ? "Deleting…" : "Delete"}</button></span>
        : <button type="button" className="ga-btn ga-btn-danger gp-task-delete" onClick={() => setConfirming(true)} disabled={busy}>Delete task</button>)}
      <button type="button" className="ga-btn ga-btn-ghost" onClick={onCancel}>Cancel</button>
      <button className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Saving…" : task ? "Save task" : "Create task"}</button>
    </div>
  </form>;
}
