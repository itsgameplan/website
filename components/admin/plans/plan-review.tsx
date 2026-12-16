"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from "lucide-react";
import { planApi, PlanRequestError, plural } from "@/components/admin/plans/plan-api";
import { PlanProblem } from "@/components/admin/plans/plan-import";
import type { FieldChange, ItemDiff, Review } from "@/lib/planning/diff";
import type { Plan, PlanMilestone, PlanTask } from "@/lib/planning/format";
import type { Issue } from "@/lib/planning/check";
import type { ImportDetail, ReviewState } from "@/lib/planning/store";

type Draft = { plan: Plan; review: Review };
type Member = ImportDetail["members"][number];
type Actions = {
  task: (key: string, patch: Partial<PlanTask>) => void; removeTask: (key: string) => void;
  milestone: (key: string, patch: Partial<PlanMilestone>) => void;
  assign: (keys: string[], member: string) => void; field: (id: string, use: "plan" | "keep") => void; item: (ref: string, action: NonNullable<Review["items"]>[string]) => void; select: (key: string, on: boolean) => void;
};
const FIELD: Record<string, string> = { title: "Title", description: "Description", priority: "Priority", weight: "Weight", due: "Deadline", milestone: "Milestone", dependencies: "Waits for" };
const BADGE: Record<ItemDiff["status"], string> = { new: "New", changed: "Changed", unchanged: "Unchanged", duplicate: "Already in project", gone: "Deleted earlier", omitted: "Not in this plan" };
const show = (c: FieldChange, v: FieldChange["from"]) => (v == null || v === "" ? "none" : c.field === "due" ? String(v).slice(0, 10) : String(v));
const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);
const nextKey = (letter: string, used: Iterable<string>) => { const taken = new Set(used); let n = 1; while (taken.has(`${letter}${n}`)) n++; return `${letter}${n}`; };

/**
 * Review and approval. Edits are kept here and saved shortly after typing stops; the server answers with the problems it
 * found and what approving would change. Approval sends that answer's fingerprint back, so what is approved is what was shown.
 */
export function PlanReview({ data, path, reload, onApplied, onCancel }: { data: ImportDetail; path: string; reload: () => Promise<void>; onApplied: () => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<Draft>({ plan: data.proposal!, review: data.review });
  const [state, setState] = useState<ReviewState>(data.state!);
  const [saving, setSaving] = useState<"saved" | "dirty" | "saving">("saved");
  const [error, setError] = useState<PlanRequestError | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [approving, setApproving] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const version = useRef(data.version), latest = useRef(draft), running = useRef<Promise<boolean> | null>(null), pending = useRef(false);

  const change = useCallback((f: (d: Draft) => Draft) => {
    latest.current = f(latest.current); pending.current = true;
    setDraft(latest.current); setSaving("dirty"); setConfirming(false);
  }, []);
  /** Saves until nothing is left to save; one request at a time, so versions never race. */
  const save = useCallback((): Promise<boolean> => {
    running.current ??= (async () => {
      try {
        while (pending.current) {
          pending.current = false; setSaving("saving");
          const r = await planApi<{ version: number; state: ReviewState }>(path, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...latest.current, version: version.current }) });
          version.current = r.version; setState(r.state); setError(null);
        }
        setSaving("saved"); return true;
      } catch (cause) { setError(cause as PlanRequestError); setSaving("dirty"); return false; }
      finally { running.current = null; }
    })();
    return running.current;
  }, [path]);
  useEffect(() => { if (saving !== "dirty") return; const t = window.setTimeout(save, 900); return () => window.clearTimeout(t); }, [draft, saving, save]);
  useEffect(() => {
    if (saving === "saved") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saving]);
  // leaving inside the app: don't lose the last second of typing
  useEffect(() => () => { if (pending.current) void save(); }, [save]);

  const actions = useMemo<Actions>(() => ({
    task: (key, patch) => change((d) => ({ ...d, plan: { ...d.plan, tasks: d.plan.tasks.map((t) => (t.key === key ? { ...t, ...patch } : t)) } })),
    // whatever waited for a removed task stops waiting for it
    removeTask: (key) => {
      setSelected((s) => { const n = new Set(s); n.delete(key); return n; });
      change((d) => ({ ...d, plan: { ...d.plan, tasks: d.plan.tasks.filter((t) => t.key !== key).map((t) => (t.dependsOn.includes(key) ? { ...t, dependsOn: t.dependsOn.filter((k) => k !== key) } : t)), deliverables: d.plan.deliverables.map((x) => ({ ...x, taskKeys: x.taskKeys.filter((k) => k !== key) })) } }));
    },
    milestone: (key, patch) => change((d) => ({ ...d, plan: { ...d.plan, milestones: d.plan.milestones.map((m) => (m.key === key ? { ...m, ...patch } : m)) } })),
    assign: (keys, member) => change((d) => { const assignees = { ...d.review.assignees }; for (const k of keys) if (member) assignees[k] = member; else delete assignees[k]; return { ...d, review: { ...d.review, assignees } }; }),
    field: (id, use) => change((d) => ({ ...d, review: { ...d.review, fields: { ...d.review.fields, [id]: use } } })),
    item: (ref, action) => change((d) => ({ ...d, review: { ...d.review, items: { ...d.review.items, [ref]: action } } })),
    select: (key, on) => setSelected((s) => { const n = new Set(s); if (on) n.add(key); else n.delete(key); return n; }),
  }), [change]);

  const { plan, review } = draft, { diff, issues } = state, s = diff.summary;
  const diffs = useMemo(() => new Map(diff.items.map((i) => [i.ref, i])), [diff]);
  const byItem = useMemo(() => { const m = new Map<string, Issue[]>(); for (const i of issues) if (i.item) m.set(i.item, [...(m.get(i.item) ?? []), i]); return m; }, [issues]);
  const groups = useMemo(() => { const m = new Map<string | null, PlanTask[]>(); const known = new Set(plan.milestones.map((x) => x.key)); for (const t of plan.tasks) { const k = t.milestoneKey && known.has(t.milestoneKey) ? t.milestoneKey : null; m.set(k, [...(m.get(k) ?? []), t]); } return m; }, [plan]);
  const milestoneChoices = useMemo(() => plan.milestones.map((m) => ({ key: m.key, title: m.title })), [plan.milestones]);
  const titles = useMemo(() => new Map(plan.tasks.map((t) => [t.key, t.title])), [plan.tasks]);
  const manager = data.members.find((m) => m.manager);
  const total = plan.tasks.reduce((n, t) => n + t.weight, 0) || 1;
  const errors = issues.filter((i) => i.level === "error"), warnings = issues.filter((i) => i.level === "warning");
  const omitted = diff.items.filter((i) => i.status === "omitted"), conflicts = diff.items.filter((i) => i.changes.some((c) => c.state !== "update"));
  const revision = diff.items.some((i) => !["new", "duplicate"].includes(i.status));
  // nobody's skills are guessed: only the project's own manager is a certain match for a role
  const managerTasks = manager ? plan.tasks.filter((t) => /^project manager$/i.test(t.ownerRole ?? "") && !review.assignees?.[t.key] && diffs.get(`TASK:${t.key}`)?.action === "create").map((t) => t.key) : [];

  const move = (index: number, step: number) => change((d) => { const m = [...d.plan.milestones]; [m[index], m[index + step]] = [m[index + step], m[index]]; return { ...d, plan: { ...d.plan, milestones: m } }; });
  const usedKeys = (kind: "TASK" | "MILESTONE") => [...(kind === "TASK" ? plan.tasks : plan.milestones).map((x) => x.key), ...diff.items.filter((i) => i.kind === kind).map((i) => i.key)];
  const addMilestone = () => change((d) => ({ ...d, plan: { ...d.plan, milestones: [...d.plan.milestones, { key: nextKey("M", usedKeys("MILESTONE")), title: "New milestone", description: "", objective: null, dueDate: null, acceptanceCriteria: [], sourceRefs: [] }] } }));
  const addTask = (milestoneKey: string | null) => change((d) => ({ ...d, plan: { ...d.plan, tasks: [...d.plan.tasks, { key: nextKey("T", usedKeys("TASK")), milestoneKey, title: "New task", description: "", priority: "NORMAL", weight: 3, ownerRole: null, dueAt: null, dependsOn: [], acceptanceCriteria: [], sourceRefs: [], basis: "EXPLICIT" }] } }));
  const removeMilestone = (key: string) => change((d) => ({ ...d, plan: { ...d.plan, milestones: d.plan.milestones.filter((m) => m.key !== key), tasks: d.plan.tasks.map((t) => (t.milestoneKey === key ? { ...t, milestoneKey: null } : t)) } }));
  const moveSelected = (key: string) => { change((d) => ({ ...d, plan: { ...d.plan, tasks: d.plan.tasks.map((t) => (selected.has(t.key) ? { ...t, milestoneKey: key || null } : t)) } })); setSelected(new Set()); };

  async function approve() {
    setApproving(true);
    if (await save()) {
      try { await planApi(`${path}/approve`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: version.current, basis: state.basis }) }); onApplied(); return; }
      catch (cause) {
        const e = cause as PlanRequestError;
        setConfirming(false);
        // show what changed in the meantime, and keep the reason on screen
        if (e.status === 409) { const fresh = await planApi<ImportDetail>(path).catch(() => null); if (fresh?.state && fresh.version === version.current) setState(fresh.state); else if (fresh) { await reload(); return; } }
        setError(e);
      }
    }
    setApproving(false);
  }
  const row = (t: PlanTask) => <TaskRow key={t.key} task={t} diff={diffs.get(`TASK:${t.key}`)} issues={byItem.get(t.key)} share={t.weight / total} assignee={review.assignees?.[t.key] ?? ""} members={data.members} milestones={milestoneChoices} titles={titles} selected={selected.has(t.key)} actions={actions} />;
  const progress = `${diff.progress.now ?? 0}% → ${diff.progress.after ?? 0}%`;

  return <div className="pl-review">
    <p className="ga-muted ga-small">{data.source_name} · {data.plan_key}{revision ? " · new version of an approved plan" : ""} · nothing is created until you approve · <span role="status">{saving === "saved" ? "All changes saved" : saving === "saving" ? "Saving…" : "Unsaved changes"}</span></p>
    <dl className="pl-facts">
      <div><dt>Milestones</dt><dd>{plan.milestones.length}</dd></div><div><dt>Tasks</dt><dd>{plan.tasks.length}</dd></div><div><dt>Total weight</dt><dd>{total}</dd></div>
      <div><dt>Unassigned</dt><dd>{s.unassigned}</dd></div><div><dt>Open questions</dt><dd>{plan.openQuestions.length}</dd></div><div><dt>Project progress</dt><dd>{progress}</dd></div>
    </dl>
    <PlanProblem error={error} />
    {errors.length > 0 && <div className="pl-box is-error" role="alert"><strong>{plural(errors.length, "error")} to fix before approval</strong><ul>{errors.map((i, n) => <li key={n}>{i.message}</li>)}</ul></div>}
    {plan.conflicts.length > 0 && <div className="pl-box is-warn"><strong>The document contradicts itself</strong><ul>{plan.conflicts.map((c, i) => <li key={i}>{c.description}</li>)}</ul></div>}
    {conflicts.length > 0 && <div className="pl-box is-warn"><strong>{plural(conflicts.length, "item")} changed by hand or already done</strong><p className="ga-small">The project&apos;s version is kept unless you choose the plan&apos;s version on the item.</p><ul>{conflicts.map((i) => <li key={i.ref}>{i.key} {i.title}</li>)}</ul></div>}
    {warnings.length > 0 && <details className="pl-box"><summary>{plural(warnings.length, "thing")} to check</summary><ul>{warnings.map((i, n) => <li key={n}>{i.message}</li>)}</ul></details>}
    {plan.openQuestions.length > 0 && <details className="pl-box"><summary>{plural(plan.openQuestions.length, "open question")}</summary><ul>{plan.openQuestions.map((q, i) => <li key={i}>{q.question}{q.relatesTo.length ? <small className="ga-muted"> ({q.relatesTo.join(", ")})</small> : null}</li>)}</ul></details>}
    {plan.scope.excluded.length > 0 && <details className="pl-box"><summary>Out of scope ({plan.scope.excluded.length})</summary><ul>{plan.scope.excluded.map((x, i) => <li key={i}>{x}</li>)}</ul></details>}

    <div className="pl-bulk" role="group" aria-label="Actions for several tasks">
      <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setSelected(selected.size === plan.tasks.length ? new Set() : new Set(plan.tasks.map((t) => t.key)))}>{selected.size === plan.tasks.length && selected.size ? "Clear selection" : "Select all"}</button>
      {selected.size > 0 && <>
        <span>{selected.size} selected</span>
        <select aria-label="Assign selected tasks" value="" onChange={(e) => { actions.assign([...selected].filter((k) => diffs.get(`TASK:${k}`)?.action !== "link"), e.target.value === "-" ? "" : e.target.value); setSelected(new Set()); }}><option value="" disabled>Assign to…</option><option value="-">Nobody</option>{data.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        <select aria-label="Move selected tasks" value="" onChange={(e) => moveSelected(e.target.value)}><option value="" disabled>Move to…</option>{milestoneChoices.map((m) => <option key={m.key} value={m.key}>{m.title}</option>)}</select>
      </>}
      {managerTasks.length > 0 && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => actions.assign(managerTasks, manager!.id)}>Assign {plural(managerTasks.length, "project manager task")} to {manager!.name}</button>}
    </div>

    {plan.milestones.map((m, index) => {
      const own = groups.get(m.key) ?? [], weight = own.reduce((n, t) => n + t.weight, 0), d = diffs.get(`MILESTONE:${m.key}`);
      return <details key={m.key} className="pl-milestone" open={plan.tasks.length <= 40 || index === 0}>
        <summary><ChevronDown size={16} aria-hidden="true" /><strong>{m.title}</strong>{d && <Badge diff={d} />}<small className="ga-muted">{plural(own.length, "task")} · weight {weight} · {Math.round((100 * weight) / total)}% of the plan{m.dueDate ? ` · due ${m.dueDate}` : ""}</small></summary>
        <MilestoneEdit milestone={m} diff={d} first={index === 0} last={index === plan.milestones.length - 1} onMove={(step) => move(index, step)} onRemove={() => removeMilestone(m.key)} actions={actions} />
        <ul className="pl-tasks">{own.map(row)}</ul>
        <button type="button" className="ga-btn ga-btn-ghost" onClick={() => addTask(m.key)}><Plus size={14} aria-hidden="true" /> Add task</button>
      </details>;
    })}
    {groups.get(null) && <details className="pl-milestone" open><summary><ChevronDown size={16} aria-hidden="true" /><strong>Without a milestone</strong><small className="ga-muted">{plural(groups.get(null)!.length, "task")}</small></summary><ul className="pl-tasks">{groups.get(null)!.map(row)}</ul></details>}
    <button type="button" className="ga-btn ga-btn-ghost" onClick={addMilestone}><Plus size={14} aria-hidden="true" /> Add milestone</button>

    {omitted.length > 0 && <div className="pl-box"><strong>In the project, but not in this version of the plan</strong><p className="ga-small ga-muted">These stay unless you choose to delete them. Finished tasks always stay.</p>
      <ul className="pl-omitted">{omitted.map((i) => <li key={i.ref}><span>{i.key} {i.title}{i.done ? " (done)" : ""}</span>{!i.done && <select aria-label={`What to do with ${i.title}`} value={i.action} onChange={(e) => actions.item(i.ref, e.target.value as "keep" | "delete")}><option value="keep">Keep</option><option value="delete">Delete</option></select>}</li>)}</ul></div>}
    {data.has_text && <SourceText path={path} />}

    <footer className="pl-footer">
      {confirming ? <div className="pl-confirm" role="group" aria-label="Confirm import">
        <ul>
          <li>{plural(s.milestonesCreated, "milestone")} and {plural(s.tasksCreated, "task")} will be created{s.unassigned ? `, ${s.unassigned} without an assignee` : ""}.</li>
          {(s.tasksUpdated > 0 || s.milestonesUpdated > 0) && <li>{plural(s.tasksUpdated, "existing task")} and {plural(s.milestonesUpdated, "existing milestone")} will be updated.</li>}
          {s.linked > 0 && <li>{plural(s.linked, "item")} already in the project will be used instead of creating a copy.</li>}
          {s.completedPreserved > 0 && <li>{plural(s.completedPreserved, "completed task")} will stay as {s.completedPreserved === 1 ? "it is" : "they are"}.</li>}
          {plan.openQuestions.length > 0 && <li>{plural(plan.openQuestions.length, "open question")} will remain open.</li>}
          <li>{s.tasksDeleted || s.milestonesDeleted ? <strong>{plural(s.tasksDeleted, "task")} and {plural(s.milestonesDeleted, "milestone")} will be deleted for good.</strong> : "No existing tasks will be deleted."}</li>
          <li>Project progress: {progress}.</li><li>If this project has a client portal, the client will see the milestone titles, dates and progress.</li>
        </ul>
        <div className="pl-actions"><button type="button" className="ga-btn ga-btn-ghost" disabled={approving} onClick={() => setConfirming(false)}>Keep editing</button><button type="button" className="ga-btn ga-btn-primary" disabled={approving || saving !== "saved"} onClick={approve}>{approving ? "Creating…" : "Approve and create"}</button></div>
      </div> : <div className="pl-actions">
        {discarding ? <span role="group" aria-label="Confirm discard">Discard this plan? <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setDiscarding(false)}>Keep</button> <button type="button" className="ga-btn ga-btn-danger" onClick={() => { pending.current = false; onCancel(); }}>Discard</button></span> : <button type="button" className="ga-btn ga-btn-danger" onClick={() => setDiscarding(true)}>Discard plan</button>}
        <button type="button" className="ga-btn ga-btn-primary" disabled={errors.length > 0} onClick={async () => { if (await save()) setConfirming(true); }}>{errors.length ? "Fix the errors to continue" : "Continue to approval"}</button>
      </div>}
    </footer>
  </div>;
}

const Badge = ({ diff }: { diff: ItemDiff }) => <span className={`pl-badge is-${diff.status}`}>{diff.done ? "Done" : BADGE[diff.status]}</span>;

/** How an item differs from the project, with the choice for each difference. */
function Differences({ diff, actions }: { diff: ItemDiff; actions: Actions }) {
  return <>
    {diff.similarTo && <p className="pl-hint">Looks similar to the existing task &ldquo;{diff.similarTo}&rdquo;.</p>}
    {(diff.status === "duplicate" || diff.status === "gone") && <label className="pl-inline">{diff.status === "duplicate" ? "The project already has this title." : "This was created by an earlier version and deleted since."}
      <select value={diff.action} onChange={(e) => actions.item(diff.ref, e.target.value as "create")}>{diff.status === "duplicate" ? <option value="link">Use the existing one</option> : <option value="skip">Leave it out</option>}<option value="create">Create it{diff.status === "gone" ? " again" : " anyway"}</option></select></label>}
    {diff.changes.length > 0 && <ul className="pl-changes">{diff.changes.map((c) => <li key={c.field}>
      <strong>{FIELD[c.field] ?? c.field}</strong>{c.state !== "update" && <span className="pl-badge is-changed">{c.state === "completed" ? "Task is done" : "Edited by hand"}</span>}
      <div className="pl-versions"><span><small className="ga-muted">Project</small>{show(c, c.from)}</span><span><small className="ga-muted">Plan</small>{show(c, c.to)}</span></div>
      <select aria-label={`Version of ${FIELD[c.field] ?? c.field} to use for ${diff.title}`} value={c.use} onChange={(e) => actions.field(`${diff.ref}.${c.field}`, e.target.value as "plan")}><option value="keep">Keep the project&apos;s</option><option value="plan">Use the plan&apos;s</option></select>
    </li>)}</ul>}
  </>;
}

/** A list edited as lines. Keeps the raw text while typing, so a new line isn't swallowed. */
function LinesField({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join("\n"));
  return <label>{label}<textarea rows={Math.min(6, Math.max(2, value.length))} value={text} onChange={(e) => { setText(e.target.value); onChange(lines(e.target.value).map((l) => l.slice(0, 500)).slice(0, 20)); }} /></label>;
}
/** A title can't be saved empty, so an emptied box waits for new text and falls back when left. */
function TitleField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  return <label>Title<input value={text} maxLength={160} onChange={(e) => { setText(e.target.value); if (e.target.value.trim()) onChange(e.target.value); }} onBlur={() => { if (!text.trim()) setText(value); }} /></label>;
}
function WeightField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value)), n = Number(text), ok = Number.isInteger(n) && n >= 1 && n <= 1000;
  return <label>Weight<input type="number" min={1} max={1000} step={1} value={text} aria-invalid={!ok} onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (Number.isInteger(v) && v >= 1 && v <= 1000) onChange(v); }} onBlur={() => { if (!ok) setText(String(value)); }} /><small className="ga-muted">Effort, 1 to 1000. 3 is a standard task.</small></label>;
}

function MilestoneEdit({ milestone: m, diff, first, last, onMove, onRemove, actions }: { milestone: PlanMilestone; diff?: ItemDiff; first: boolean; last: boolean; onMove: (step: number) => void; onRemove: () => void; actions: Actions }) {
  const [open, setOpen] = useState(false);
  return <div className="pl-milestone-tools">
    <button type="button" className="ga-btn ga-btn-ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : diff?.changes.length ? "Edit and compare" : "Edit milestone"}</button>
    <button type="button" className="gp-icon-btn" aria-label={`Move ${m.title} up`} disabled={first} onClick={() => onMove(-1)}><ArrowUp size={15} /></button>
    <button type="button" className="gp-icon-btn" aria-label={`Move ${m.title} down`} disabled={last} onClick={() => onMove(1)}><ArrowDown size={15} /></button>
    <button type="button" className="gp-icon-btn" aria-label={`Remove ${m.title} from the plan; its tasks stay`} onClick={onRemove}><Trash2 size={15} /></button>
    {open && <div className="pl-edit">
      {diff && <Differences diff={diff} actions={actions} />}
      <TitleField value={m.title} onChange={(title) => actions.milestone(m.key, { title })} />
      <label>Description<textarea rows={2} maxLength={2000} value={m.description} onChange={(e) => actions.milestone(m.key, { description: e.target.value })} /></label>
      <label>Due date<input type="date" value={m.dueDate ?? ""} onChange={(e) => actions.milestone(m.key, { dueDate: e.target.value || null })} /></label>
      <LinesField label="Done when (one per line)" value={m.acceptanceCriteria} onChange={(acceptanceCriteria) => actions.milestone(m.key, { acceptanceCriteria })} />
    </div>}
  </div>;
}

/** Memoised: typing in one task doesn't draw the other hundred again. */
const TaskRow = memo(function TaskRow({ task: t, diff, issues, share, assignee, members, milestones, titles, selected, actions }: {
  task: PlanTask; diff?: ItemDiff; issues?: Issue[]; share: number; assignee: string; members: Member[]; milestones: { key: string; title: string }[]; titles: Map<string, string>; selected: boolean; actions: Actions;
}) {
  const [open, setOpen] = useState(false);
  const problem = issues?.some((i) => i.level === "error") ? "is-error" : issues?.length ? "is-warn" : "";
  const existing = Boolean(diff?.liveId) && diff?.action !== "create";
  return <li className={`pl-task ${problem}`}>
    <div className="pl-task-line">
      <input type="checkbox" aria-label={`Select ${t.title}`} checked={selected} onChange={(e) => actions.select(t.key, e.target.checked)} />
      <button type="button" className="pl-task-open" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span><small className="ga-muted">{t.key}</small> {t.title}</span>
        <small className="ga-muted">weight {t.weight} ({Math.round(share * 1000) / 10}%) · {t.priority.toLowerCase()}{t.dueAt ? ` · due ${t.dueAt.slice(0, 10)}` : ""}{t.dependsOn.length ? ` · waits for ${t.dependsOn.join(", ")}` : ""}{issues?.length ? ` · ${plural(issues.length, "note")}` : ""}</small>
      </button>
      {diff && <Badge diff={diff} />}
      {existing ? <small className="ga-muted">Assignee unchanged</small> : <label className="pl-assign"><span className="pl-sr">Assignee of {t.title}</span><select value={assignee} onChange={(e) => actions.assign([t.key], e.target.value)}><option value="">{t.ownerRole ? `Unassigned (${t.ownerRole})` : "Unassigned"}</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
    </div>
    {open && <div className="pl-edit">
      {issues?.map((i, n) => <p key={n} className="pl-hint">{i.message}</p>)}
      {diff && <Differences diff={diff} actions={actions} />}
      <TitleField value={t.title} onChange={(title) => actions.task(t.key, { title })} />
      <label>Description<textarea rows={3} maxLength={3000} value={t.description} onChange={(e) => actions.task(t.key, { description: e.target.value })} /></label>
      <LinesField label="Done when (one per line)" value={t.acceptanceCriteria} onChange={(acceptanceCriteria) => actions.task(t.key, { acceptanceCriteria })} />
      <div className="pl-fields">
        <label>Priority<select value={t.priority} onChange={(e) => actions.task(t.key, { priority: e.target.value as PlanTask["priority"] })}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option></select></label>
        <WeightField value={t.weight} onChange={(weight) => actions.task(t.key, { weight })} />
        <label>Deadline<input type="date" value={t.dueAt?.slice(0, 10) ?? ""} onChange={(e) => actions.task(t.key, { dueAt: e.target.value || null })} /></label>
        <label>Milestone<select value={t.milestoneKey ?? ""} onChange={(e) => actions.task(t.key, { milestoneKey: e.target.value || null })}><option value="">None</option>{milestones.map((m) => <option key={m.key} value={m.key}>{m.title}</option>)}</select></label>
      </div>
      <div className="pl-deps"><span>Waits for</span>
        {t.dependsOn.map((k) => <button type="button" key={k} className="pl-chip" aria-label={`Stop waiting for ${titles.get(k) ?? k}`} onClick={() => actions.task(t.key, { dependsOn: t.dependsOn.filter((x) => x !== k) })}>{k} {titles.get(k) ?? "(missing)"} ×</button>)}
        <select aria-label={`Add a task ${t.title} waits for`} value="" onChange={(e) => actions.task(t.key, { dependsOn: [...t.dependsOn, e.target.value] })}><option value="" disabled>Add…</option>{[...titles].filter(([k]) => k !== t.key && !t.dependsOn.includes(k)).map(([k, title]) => <option key={k} value={k}>{k} {title}</option>)}</select>
      </div>
      <p className="ga-muted ga-small">{t.basis === "EXPLICIT" ? "Asked for in the source" : t.basis === "IMPLIED" ? "Needed to deliver what was asked" : "An assumption to confirm"}{t.ownerRole ? ` · suggested role: ${t.ownerRole}` : ""}{t.sourceRefs.length ? ` · source: ${t.sourceRefs.join(", ")}` : ""}</p>
      <button type="button" className="ga-btn ga-btn-danger" onClick={() => actions.removeTask(t.key)}>Remove from the plan</button>
    </div>}
  </li>;
});

function SourceText({ path }: { path: string }) {
  const [text, setText] = useState<string | null>(null);
  return <details className="pl-box" onToggle={(e) => { if (e.currentTarget.open && text === null) planApi<{ text: string }>(`${path}?source=1`).then((r) => setText(r.text), (cause) => setText((cause as Error).message)); }}><summary>Text read from the document</summary><pre className="pl-source">{text ?? "Loading…"}</pre></details>;
}
