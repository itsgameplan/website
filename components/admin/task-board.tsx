"use client";

import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Ban, CalendarDays, CheckCircle2, Circle, Clock3, Plus, X } from "lucide-react";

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
};

type Member = { id: string; name: string };
type Milestone = { id: number; title: string; task_count: number; done_count: number };
type Status = "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE";
const lanes = [
  { status: "TODO", label: "Backlog", Icon: Circle },
  { status: "IN_PROGRESS", label: "In Progress", Icon: Clock3 },
  { status: "BLOCKED", label: "Blocked", Icon: Ban },
  { status: "DONE", label: "Done", Icon: CheckCircle2 },
] as const;

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
const dateLabel = (value: string | null) => value ? new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "No due date";

export function TaskBoard({ projectId, tasks, members, milestones, userId, canEdit, onChange }: {
  projectId: string;
  tasks: BoardTask[];
  members: Member[];
  milestones: Milestone[];
  userId: string;
  canEdit: boolean;
  onChange: () => void;
}) {
  const [milestone, setMilestone] = useState("all");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [creating, setCreating] = useState<Status | null>(null);
  const [over, setOver] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const selected = tasks.find((task) => task.id === selectedId);
  const visible = tasks.filter((task) => milestone === "all" || (milestone === "none" ? task.milestone_id == null : String(task.milestone_id) === milestone));
  const done = visible.filter((task) => task.status === "DONE").length;
  const canMove = (task: BoardTask) => canEdit || task.assignee_id === userId;

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (selectedId !== null || creating !== null) {
      if (!node.open) node.showModal();
    } else if (node.open) node.close();
  }, [selectedId, creating]);

  async function save(path: string, method: "POST" | "PATCH", fields: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save task.");
      onChange();
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function move(task: BoardTask, status: Status) {
    if (!canMove(task) || task.status === status || busy) return;
    await save(`/api/admin/projects/${projectId}/tasks/${task.id}`, "PATCH", { status });
  }

  function drop(event: DragEvent<HTMLElement>, status: Status) {
    event.preventDefault();
    setOver(null);
    const id = Number(event.dataTransfer.getData("text/plain"));
    const task = tasks.find((item) => item.id === id);
    if (task) void move(task, status);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const payload = {
      title: String(fields.get("title") || ""),
      description: String(fields.get("description") || ""),
      status: String(fields.get("status") || "TODO"),
      priority: String(fields.get("priority") || "NORMAL"),
      assigneeId: fields.get("assigneeId") || null,
      milestoneId: fields.get("milestoneId") || null,
      dueAt: fields.get("dueAt") || null,
    };
    const path = selected ? `/api/admin/projects/${projectId}/tasks/${selected.id}` : `/api/admin/projects/${projectId}/tasks`;
    if (await save(path, selected ? "PATCH" : "POST", selected && !canEdit ? { status: payload.status } : payload)) dialog.current?.close();
  }

  return <section className="gp-task-workspace" aria-label="Task board">
    <div className="gp-task-toolbar">
      <div className="gp-task-milestone"><label htmlFor="gp-milestone-filter">Milestone</label><select id="gp-milestone-filter" value={milestone} onChange={(event) => setMilestone(event.target.value)}><option value="all">All milestones</option><option value="none">No milestone</option>{milestones.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></div>
      <div className="gp-task-count"><strong>{done} / {visible.length} tasks</strong><span className="gp-task-progress"><span style={{ width: `${visible.length ? 100 * done / visible.length : 0}%` }} /></span></div>
      {canEdit && <button type="button" className="ga-btn ga-btn-primary gp-task-add" onClick={() => { setError(""); setCreating("TODO"); }}><Plus size={18} /> Add task</button>}
    </div>
    {error && <p className="ga-error" role="alert">{error}</p>}
    <div className="gp-task-board">{lanes.map(({ status, label, Icon }) => {
      const laneTasks = visible.filter((task) => task.status === status);
      return <section key={status} className={`gp-task-lane gp-task-lane-${status.toLowerCase()} ${over === status ? "is-over" : ""}`} aria-label={`${label}: ${laneTasks.length} tasks`} onDragOver={(event) => { if (event.dataTransfer.types.includes("text/plain")) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; setOver(status); } }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(null); }} onDrop={(event) => drop(event, status)}>
        <header><Icon size={20} aria-hidden="true" /><h2>{label}</h2><span>{laneTasks.length}</span></header>
        <div className="gp-task-lane-cards">{laneTasks.map((task) => <article key={task.id} className="gp-task-card" draggable={canMove(task)} onDragStart={(event) => { event.dataTransfer.setData("text/plain", String(task.id)); event.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setOver(null)}><button type="button" className="gp-task-card-open" onClick={() => { setError(""); setSelectedId(task.id); }} aria-label={`View ${task.title}`}><strong>{task.title}</strong><span className="gp-task-card-meta"><span className={`gp-task-priority gp-task-priority-${task.priority.toLowerCase()}`}>{task.priority.toLowerCase()}</span><span><CalendarDays size={14} /> {dateLabel(task.due_at)}</span>{task.assignee_name && <span className="gp-task-avatar" title={task.assignee_name}>{initials(task.assignee_name)}</span>}</span></button></article>)}
          {!laneTasks.length && <p className="gp-task-empty">Drop a task here</p>}
        </div>
        {canEdit && <button type="button" className="gp-task-lane-add" onClick={() => { setError(""); setCreating(status); }}><Plus size={17} /> Add task</button>}
      </section>;
    })}</div>
    <dialog ref={dialog} className="gp-task-dialog" onClose={() => { setSelectedId(null); setCreating(null); setError(""); }} onClick={(event) => { if (event.target === dialog.current) dialog.current?.close(); }} aria-label={selected ? `Task: ${selected.title}` : "Add task"}>
      <div className="gp-task-dialog-head"><div><span className="ga-label">{selected ? `Task #${selected.id}` : "New task"}</span><h2>{selected?.title || "Add task"}</h2></div><button type="button" className="gp-task-dialog-close" aria-label="Close task details" onClick={() => dialog.current?.close()}><X size={20} /></button></div>
      {selected && <div className="gp-task-dialog-info"><span>Created {new Date(selected.created_at).toLocaleDateString()}</span><span>Updated {new Date(selected.updated_at).toLocaleDateString()}</span>{selected.completed_at && <span>Completed {new Date(selected.completed_at).toLocaleDateString()}</span>}</div>}
      {selected && !canEdit && !canMove(selected) ? <div className="gp-task-readonly"><p>{selected.description || "No description."}</p><p>Assignee: {selected.assignee_name || "Unassigned"}</p><p>Status: {lanes.find((lane) => lane.status === selected.status)?.label || selected.status}</p><p>Priority: {selected.priority}</p><p>Due: {dateLabel(selected.due_at)}</p><p>Milestone: {milestones.find((item) => item.id === selected.milestone_id)?.title || "None"}</p><p>Weight: {selected.weight}</p></div> : <form key={selected?.id ?? creating ?? "new"} className="gp-task-dialog-form" onSubmit={submit}>
        <label>Title<input name="title" defaultValue={selected?.title || ""} disabled={!canEdit} required maxLength={160} /></label>
        <label>Description<textarea name="description" defaultValue={selected?.description || ""} disabled={!canEdit} rows={4} placeholder="Add details for this task" /></label>
        <div className="gp-task-dialog-fields"><label>Status<select name="status" defaultValue={selected?.status || creating || "TODO"}>{lanes.map((lane) => <option key={lane.status} value={lane.status}>{lane.label}</option>)}</select></label><label>Priority<select name="priority" defaultValue={selected?.priority || "NORMAL"} disabled={!canEdit}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option></select></label><label>Assignee<select name="assigneeId" defaultValue={selected?.assignee_id || ""} disabled={!canEdit}><option value="">Unassigned</option>{members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label><label>Due date<input type="date" name="dueAt" defaultValue={selected?.due_at?.slice(0, 10) || ""} disabled={!canEdit} /></label><label>Milestone<select name="milestoneId" defaultValue={selected?.milestone_id || ""} disabled={!canEdit}><option value="">None</option>{milestones.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label></div>
        {selected && <p className="ga-muted">Weight: {selected.weight}</p>}
        {error && <p className="ga-error" role="alert">{error}</p>}
        <div className="gp-task-dialog-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={() => dialog.current?.close()}>Cancel</button><button className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Saving…" : selected ? "Save task" : "Create task"}</button></div>
      </form>}
    </dialog>
  </section>;
}
