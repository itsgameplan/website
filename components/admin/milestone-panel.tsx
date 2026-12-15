"use client";

import { useState, type FormEvent } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Bar, Due } from "@/components/admin/workspace-shared";
import { dueDay, progressOf } from "@/components/admin/task-board-logic";
import type { BoardTask } from "@/components/admin/task-board";
import { formatDate } from "@/lib/format";

export type MilestoneItem = { id: number; title: string; description?: string; due_date?: string | null };

async function send(path: string, method: "POST" | "PATCH" | "DELETE", body?: Record<string, unknown>) {
  const response = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Could not save the milestone.");
}

/** Milestones of a project: weight-based progress (from the tasks on the board), due date, edit and delete. */
export function MilestonePanel({ projectId, milestones, tasks, canEdit, onChange }: { projectId: string; milestones: MilestoneItem[]; tasks: BoardTask[]; canEdit: boolean; onChange: () => void }) {
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!milestones.length && !canEdit) return null;

  async function run(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); onChange(); return true; }
    catch (cause) { setError((cause as Error).message); return false; }
    finally { setBusy(false); }
  }
  return <section className="gp-milestones gx-glass" aria-label="Milestones">
    <header><h2>Milestones</h2>{canEdit && editing !== "new" && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => { setError(""); setEditing("new"); }}><Plus size={15} aria-hidden="true" /> Add milestone</button>}</header>
    <div aria-live="polite">{error && <p className="ga-error" role="alert">{error}</p>}</div>
    {editing === "new" && <MilestoneForm busy={busy} onCancel={() => setEditing(null)} onSubmit={async (fields) => { if (await run(() => send(`/api/admin/projects/${projectId}/milestones`, "POST", fields))) setEditing(null); }} />}
    <ul>{milestones.map((m) => {
      const progress = progressOf(tasks.filter((t) => t.milestone_id === m.id));
      if (editing === m.id) return <li key={m.id}><MilestoneForm milestone={m} busy={busy} onCancel={() => setEditing(null)} onSubmit={async (fields) => { if (await run(() => send(`/api/admin/projects/${projectId}/milestones/${m.id}`, "PATCH", fields))) setEditing(null); }} /></li>;
      return <li key={m.id} className="gp-milestone">
        <div className="gp-milestone-main">
          <strong>{m.title}</strong>
          <small className="ga-muted">{m.due_date ? <>Due {formatDate(m.due_date)} {!(progress.count && progress.doneCount === progress.count) && <Due value={m.due_date} />}</> : "No due date"}</small>
          {m.description && <small className="ga-muted gp-milestone-note">{m.description}</small>}
        </div>
        <div className="gp-milestone-progress" title="Completed weight over total weight"><span>{progress.count ? `${progress.percent}%` : "No tasks"}</span><Bar value={progress.percent} /><small className="ga-muted">{progress.doneCount}/{progress.count} done</small></div>
        {canEdit && <div className="gp-milestone-actions">
          {deleting === m.id
            ? <span role="group" aria-label={`Confirm delete ${m.title}`}>Delete? Its tasks stay. <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setDeleting(null)} disabled={busy}>Keep</button> <button type="button" className="ga-btn ga-btn-danger" disabled={busy} onClick={async () => { if (await run(() => send(`/api/admin/projects/${projectId}/milestones/${m.id}`, "DELETE"))) setDeleting(null); }}>{busy ? "Deleting…" : "Delete"}</button></span>
            : <><button type="button" className="gp-icon-btn" aria-label={`Edit ${m.title}`} onClick={() => { setError(""); setEditing(m.id); }}><Pencil size={15} /></button><button type="button" className="gp-icon-btn" aria-label={`Delete ${m.title}`} onClick={() => { setError(""); setDeleting(m.id); }}><Trash2 size={15} /></button></>}
        </div>}
      </li>;
    })}</ul>
    {!milestones.length && <p className="gx-empty-line">No milestones yet. They group tasks and set the dates the dashboard shows.</p>}
  </section>;
}

function MilestoneForm({ milestone, busy, onSubmit, onCancel }: { milestone?: MilestoneItem; busy: boolean; onSubmit: (fields: Record<string, unknown>) => Promise<void>; onCancel: () => void }) {
  // controlled, so what was typed stays when the save fails
  const [form, setForm] = useState({ title: milestone?.title ?? "", dueDate: dueDay(milestone?.due_date) ?? "", description: milestone?.description ?? "" });
  const set = (name: keyof typeof form) => (event: { target: { value: string } }) => setForm((f) => ({ ...f, [name]: event.target.value }));
  const submit = (event: FormEvent) => { event.preventDefault(); void onSubmit({ title: form.title, dueDate: form.dueDate || null, description: form.description }); };
  return <form className="gp-milestone-form" onSubmit={submit}>
    <label>Title<input value={form.title} onChange={set("title")} required maxLength={160} autoFocus /></label>
    <label>Due date<input type="date" value={form.dueDate} onChange={set("dueDate")} /></label>
    <label className="gp-milestone-desc">Description<input value={form.description} onChange={set("description")} maxLength={2000} placeholder="Optional" /></label>
    <div className="gp-milestone-form-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={onCancel}>Cancel</button><button className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Saving…" : milestone ? "Save milestone" : "Add milestone"}</button></div>
  </form>;
}
