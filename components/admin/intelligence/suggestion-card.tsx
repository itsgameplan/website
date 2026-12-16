"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronLeft, ChevronRight, History, Link2, Mail, MessageSquareQuote, Pencil, RotateCcw, Sparkles, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { EDITABLE, REVIEW_REASONS, SCOPE_LABELS, TYPE_LABELS, type ReviewReason, type Scope, type SourceType, type SuggestionType } from "@/lib/intelligence/types";
import { nextStatuses, SUGGESTED_STATUSES } from "@/lib/project-lifecycle";
import { ApiError, call, day, Empty, ErrorNote, label, NotEnabled, OkNote, Rows, send, Tag, toneOf, useApi, when } from "@/components/admin/intelligence/shared";
import { ThreadDrawer } from "@/components/admin/intelligence/thread-drawer";

/** Mirrors SuggestionRow in lib/intelligence/suggestions.ts, as JSON. */
export type Suggestion = {
  id: string; project_id: string; project_title?: string; thread_id: string | null; thread_subject?: string | null; type: SuggestionType; status: string; supported: boolean;
  target_type: string | null; target_id: string | null; title: string; description: string;
  original_payload: Record<string, unknown>; approved_payload: Record<string, unknown> | null; current_snapshot: Record<string, unknown> | null;
  evidence: { emailRef: string; messageId: string; quote: string }[] | null; reasoning: string; confidence: string; priority: string; risk: string;
  restricted_financial: boolean; contractual: boolean; model: string; prompt_version: string;
  execution_result: Record<string, unknown> | null; execution_error: string | null; executed_at: string | null; reverted_at?: string | null; expires_at: string | null; created_at: string;
  source_type?: SourceType | null; scope?: Scope | null; review_reasons?: ReviewReason[]; automatic?: "READY" | "APPLIED" | null;
  similar_task_id?: string | null; similar_task_title?: string | null; similar_task_status?: string | null;
};
type Decision = { decision: string; note: string; feedback: string | null; created_at: string; actor_name: string | null };
type Detail = { suggestion: Suggestion; decisions: Decision[]; canApprove: boolean; approveBlockedReason: string | null };

const FIELD_LABELS: Record<string, string> = { title: "Title", description: "Description", note: "Note", status: "Status", dueAt: "Due date", dueDate: "Due date", assigneeId: "Assignee", milestoneId: "Milestone", priority: "Priority", weight: "Weight", addTask: "Also create the task" };
/** payload key → snapshot key, for the current → proposed comparison */
const SNAPSHOT_KEY: Record<string, string> = { title: "title", description: "description", status: "status", dueAt: "due_at", dueDate: "due_date", assigneeId: "assignee_id" };
const TASK_STATUSES = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"];
/** What the project can move to from the status the suggestion was made in, and always what was proposed. */
const projectStatuses = (s: Suggestion) => SUGGESTED_STATUSES.filter((st) => st === s.original_payload?.status || nextStatuses(String(s.current_snapshot?.status), true).some((next) => next === st));
const FEEDBACK = [["USEFUL", "Useful"], ["NOT_USEFUL", "Not useful"], ["WRONG_PROJECT", "Wrong project"], ["INACCURATE", "Inaccurate"], ["DUPLICATE", "Duplicate"]] as const;

/* ───────────── project members / milestones (names for ids, options for the edit form) ───────────── */

type ProjectRefs = { members: { id: string; name: string }[]; milestones: { id: number | string; title: string }[]; tasks: { id: number | string; title: string; status: string }[] };
const refsCache = new Map<string, Promise<ProjectRefs | null>>();
function useProjectRefs(projectId: string, needed: boolean) {
  const [refs, setRefs] = useState<ProjectRefs | null>(null);
  useEffect(() => {
    if (!needed) return;
    let live = true;
    let p = refsCache.get(projectId);
    if (!p) {
      p = call<ProjectRefs>(`/api/admin/projects/${projectId}`).then((d) => ({ members: d.members ?? [], milestones: d.milestones ?? [], tasks: d.tasks ?? [] })).catch(() => null);
      refsCache.set(projectId, p);
    }
    p.then((r) => { if (live) setRefs(r); });
    return () => { live = false; };
  }, [projectId, needed]);
  return refs;
}

function show(key: string, value: unknown, refs: ProjectRefs | null): string {
  if (value === null || value === undefined || value === "") return "—";
  const v = String(value);
  if (key === "dueAt" || key === "dueDate") return day(v.slice(0, 10));
  if (key === "status" || key === "priority") return label(v);
  if (key === "addTask") return v === "YES" ? "Yes" : "No";
  if (key === "assigneeId") return refs?.members.find((m) => m.id === v)?.name ?? "Another member";
  if (key === "milestoneId") return refs?.milestones.find((m) => String(m.id) === v)?.title ?? "A milestone";
  return v;
}

/** Current → proposed, for every field the suggestion would set. */
function Compare({ s, refs }: { s: Suggestion; refs: ProjectRefs | null }) {
  const payload = s.approved_payload ?? s.original_payload ?? {};
  const keys = Object.keys(FIELD_LABELS).filter((k) => k in payload);
  if (!keys.length) return null;
  const snap = s.current_snapshot;
  return (
    <dl className="gi-compare" aria-label="Current and proposed values">
      {keys.map((k) => {
        const hasCurrent = Boolean(snap && SNAPSHOT_KEY[k] && SNAPSHOT_KEY[k] in snap);
        const long = k === "description" || k === "note";
        return (
          <div key={k} className={long ? "is-long" : ""}>
            <dt>{FIELD_LABELS[k]}</dt>
            <dd>
              {hasCurrent && <><span className="gi-old"><span className="gi-sr">Current: </span>{show(k, snap![SNAPSHOT_KEY[k]], refs)}</span><ArrowRight size={13} aria-hidden="true" /></>}
              <span className="gi-new"><span className="gi-sr">{hasCurrent ? "Proposed: " : "New: "}</span>{show(k, payload[k], refs)}</span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function EditForm({ s, refs, busy, onSubmit, onCancel }: { s: Suggestion; refs: ProjectRefs | null; busy: boolean; onSubmit: (edited: Record<string, string | null>, note: string) => void; onCancel: () => void }) {
  const fields = EDITABLE[s.type] ?? [];
  const original = s.original_payload ?? {};
  const initial = (k: string) => { const v = original[k]; return v == null ? "" : k === "dueAt" || k === "dueDate" ? String(v).slice(0, 10) : String(v); };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const edited: Record<string, string | null> = {};
    for (const k of fields) {
      const v = String(f.get(k) ?? "").trim();
      if (v !== initial(k)) edited[k] = v || null;
    }
    onSubmit(edited, String(f.get("decisionNote") ?? ""));
  };
  const id = (k: string) => `edit-${s.id}-${k}`;
  return (
    <form className="gi-edit" onSubmit={submit}>
      <p className="ga-small ga-muted">Change what the AI proposed, then approve. Only your version is applied.</p>
      {fields.map((k) => {
        const common = { id: id(k), name: k, defaultValue: initial(k) };
        let input: ReactNode;
        if (k === "description" || k === "note") input = <textarea {...common} rows={4} maxLength={k === "note" ? 3500 : 3000} required={k === "note"} />;
        else if (k === "dueAt" || k === "dueDate") input = <input {...common} type="date" />;
        else if (k === "status") input = <select {...common}>{(s.type === "CHANGE_TASK_STATUS" ? TASK_STATUSES : projectStatuses(s)).map((st) => <option key={st} value={st}>{label(st)}</option>)}</select>;
        else if (k === "assigneeId") input = <select {...common}><option value="">Unassigned</option>{refs?.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>;
        else if (k === "milestoneId") input = <select {...common}><option value="">None</option>{refs?.milestones.map((m) => <option key={m.id} value={String(m.id)}>{m.title}</option>)}</select>;
        else if (k === "priority") input = <select {...common}>{["LOW", "NORMAL", "HIGH"].map((p) => <option key={p} value={p}>{label(p)}</option>)}</select>;
        else if (k === "weight") input = <input {...common} type="number" min={1} max={1000} step={1} required />;
        else if (k === "addTask") input = <select {...common}><option value="NO">No, only record it</option><option value="YES">Yes, add it to the task board</option></select>;
        else input = <input {...common} maxLength={160} required={k === "title"} />;
        return <label key={k} className="gi-field" htmlFor={id(k)}><span>{FIELD_LABELS[k] ?? k}</span>{input}</label>;
      })}
      <label className="gi-field"><span>Note for the record (optional)</span><input name="decisionNote" maxLength={1000} /></label>
      <div className="ga-actions">
        <button className="ga-btn ga-btn-primary" disabled={busy}><Check size={15} />{busy ? "Applying…" : "Approve my version"}</button>
        <button type="button" className="ga-btn ga-btn-ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function RejectForm({ busy, kind, onSubmit, onCancel }: { busy: boolean; kind: "reject" | "dismiss"; onSubmit: (note: string, feedback: string | null) => void; onCancel: () => void }) {
  return (
    <form className="gi-edit" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); onSubmit(String(f.get("note") ?? ""), String(f.get("feedback") ?? "") || null); }}>
      <label className="gi-field"><span>{kind === "reject" ? "Why is this wrong? (optional)" : "Note (optional)"}</span><textarea name="note" rows={2} maxLength={1000} /></label>
      <label className="gi-field"><span>Feedback (optional)</span>
        <select name="feedback" defaultValue=""><option value="">No feedback</option>{FEEDBACK.filter(([v]) => v !== "USEFUL").map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
      </label>
      <div className="ga-actions">
        <button className={`ga-btn ${kind === "reject" ? "ga-btn-danger" : "ga-btn-ghost"}`} disabled={busy}><X size={15} />{busy ? "Saving…" : kind === "reject" ? "Reject" : "Dismiss"}</button>
        <button type="button" className="ga-btn ga-btn-ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** "This is about a task we already have." */
function LinkForm({ s, refs, busy, onSubmit, onCancel }: { s: Suggestion; refs: ProjectRefs | null; busy: boolean; onSubmit: (taskId: string) => void; onCancel: () => void }) {
  return (
    <form className="gi-edit" onSubmit={(e) => { e.preventDefault(); onSubmit(String(new FormData(e.currentTarget).get("task") ?? "")); }}>
      <label className="gi-field"><span>Which task is this about?</span>
        <select name="task" required defaultValue={s.similar_task_id ?? ""} key={refs ? "loaded" : "loading"}><option value="">{refs ? "Choose a task" : "Loading…"}</option>{refs?.tasks.map((t) => <option key={t.id} value={String(t.id)}>{t.title} ({label(t.status)})</option>)}</select>
      </label>
      <p className="ga-small ga-muted">The message is linked to that task and this suggestion is closed. No new task is created.</p>
      <div className="ga-actions">
        <button className="ga-btn ga-btn-primary" disabled={busy || !refs}><Link2 size={15} />{busy ? "Linking…" : "Add to this task"}</button>
        <button type="button" className="ga-btn ga-btn-ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/**
 * One AI suggestion. Pending items look different from confirmed project data (dashed frame, "AI suggestion ·
 * pending review"); nothing changes in the project until a person with the right access approves it, and the
 * server re-checks that access on every decision.
 */
export function SuggestionCard({ s, showProject = false, onChanged, onOpenThread }: { s: Suggestion; showProject?: boolean; onChanged: (message?: string) => void; onOpenThread?: (threadId: string) => void }) {
  const [mode, setMode] = useState<"idle" | "edit" | "reject" | "dismiss" | "link">("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [blocked, setBlocked] = useState<string | null>(null);
  const [history, setHistory] = useState<Detail | null>(null);
  const [thanked, setThanked] = useState(false);
  const payload = s.approved_payload ?? s.original_payload ?? {};
  const pending = s.status === "PENDING";
  const needsRefs = "assigneeId" in payload || "milestoneId" in payload || mode === "link" || (mode === "edit" && (EDITABLE[s.type] ?? []).some((k) => k === "assigneeId" || k === "milestoneId"));
  const refs = useProjectRefs(s.project_id, needsRefs);
  const confidence = Math.round(Number(s.confidence) * 100);
  const automatic = s.automatic === "APPLIED", linkable = ["CREATE_TASK", "FLAG_SCOPE_CHANGE", "CREATE_FOLLOW_UP"].includes(s.type);
  const reasons = (s.review_reasons ?? []).filter((r) => r !== "NEEDS_DECISION");
  const hasDate = "dueAt" in payload || "dueDate" in payload;

  const act = async (body: Record<string, unknown>, success: string) => {
    setBusy(true); setError(""); setOk("");
    try {
      const r = await call<{ status?: string; error?: string | null }>(`/api/admin/intelligence/suggestions/${s.id}`, send("POST", body));
      if (r?.status === "FAILED") setError(r.error || "The change could not be applied.");
      else setOk(success);
      setMode("idle");
      onChanged(r?.status === "FAILED" ? undefined : success);
    } catch (err) {
      const msg = (err as Error).message;
      if (err instanceof ApiError && err.status === 403) setBlocked(msg);
      setError(msg);
    }
    setBusy(false);
  };
  const loadHistory = async () => {
    if (history) return;
    try {
      const d = await call<Detail>(`/api/admin/intelligence/suggestions/${s.id}`);
      setHistory(d);
      if (!d.canApprove) setBlocked(d.approveBlockedReason ? `You cannot approve this: ${d.approveBlockedReason}.` : "You cannot approve this suggestion.");
    } catch (err) { setError((err as Error).message); }
  };
  const feedback = async (value: string) => {
    try { await call(`/api/admin/intelligence/suggestions/${s.id}`, send("POST", { action: "feedback", feedback: value })); setThanked(true); }
    catch (err) { setError((err as Error).message); }
  };

  return (
    <article className={`gi-sugg ${pending ? "is-pending" : `is-${s.status.toLowerCase()}`}`} aria-label={`${pending ? "Pending AI suggestion" : "AI suggestion"}: ${s.title}`}>
      <header className="gi-sugg-head">
        <span className="gi-ai-label"><Sparkles size={13} aria-hidden="true" />{automatic ? (s.reverted_at ? "Done by AI · undone" : "Done by AI") : pending ? "AI suggestion · pending review" : `AI suggestion · ${label(s.status)}`}</span>
        <span className="gi-tags">
          <Tag tone="violet">{TYPE_LABELS[s.type] ?? label(s.type)}</Tag>
          {s.priority !== "NORMAL" && s.priority !== "LOW" && <Tag tone={toneOf(s.priority)}>{label(s.priority)} priority</Tag>}
          {s.risk !== "LOW" && <Tag tone={s.risk === "HIGH" ? "red" : "amber"}>{label(s.risk)} risk</Tag>}
          {s.contractual && <Tag tone="amber" title="Touches the agreed scope, deadline or contract">contractual</Tag>}
          {s.restricted_financial && <Tag tone="red" title="Visible to finance access only">finance only</Tag>}
          {s.scope && s.scope !== "UNCERTAIN" && <Tag tone={s.scope === "IN_SCOPE" ? "green" : "amber"} title={typeof payload.scopeBasis === "string" ? `Approved plan: ${payload.scopeBasis}` : undefined}>{SCOPE_LABELS[s.scope]}</Tag>}
          {!s.supported && <Tag title="Approving records it; nothing in the project changes">record only</Tag>}
        </span>
      </header>
      <h3 className="gi-sugg-title">{s.title}</h3>
      <p className="gi-sugg-meta ga-small ga-muted">
        {showProject && s.project_title && <><Link href={`/admin/projects/${s.project_id}?tab=intelligence`}>{s.project_title}</Link> · </>}
        <span title="How sure the model is">{Number.isFinite(confidence) ? `${confidence}% confidence` : "confidence unknown"}</span>
        {" · "}suggested {when(s.created_at)}
        {pending && s.expires_at && <> · expires {day(s.expires_at)}</>}
      </p>
      {s.description && <p className="gi-sugg-desc">{s.description}</p>}
      <Compare s={s} refs={refs} />

      {(hasDate && payload.dateIsCommitment === false) || payload.scopeImpact || payload.financialImpact || payload.commercialNote || (Array.isArray(payload.contradictions) && payload.contradictions.length > 0) ? (
        <div className="gi-flags">
          {hasDate && payload.dateIsCommitment === false && <Tag tone="blue">Client preference, not a commitment</Tag>}
          {!s.scope && typeof payload.scopeImpact === "string" && payload.scopeImpact !== "NONE" && <Tag tone={payload.scopeImpact === "OUT_OF_SCOPE" ? "amber" : "muted"}>Scope: {label(payload.scopeImpact)}</Tag>}
          {typeof payload.financialImpact === "string" && payload.financialImpact !== "NO" && <Tag tone={payload.financialImpact === "YES" ? "amber" : "muted"}>Financial impact: {label(payload.financialImpact)}</Tag>}
          {typeof payload.commercialNote === "string" && payload.commercialNote && <p className="ga-small"><strong>Commercial note:</strong> {payload.commercialNote}</p>}
          {Array.isArray(payload.contradictions) && payload.contradictions.length > 0 && (
            <div className="ga-small"><strong>Contradictions in the thread:</strong><ul>{payload.contradictions.map((c, i) => <li key={i}>{String(c)}</li>)}</ul></div>
          )}
        </div>
      ) : null}

      {["LINK_TO_TASK", "REVIEW_TASK"].includes(s.type) && typeof s.current_snapshot?.title === "string" && <p className="ga-small">Task: <Link href={`/admin/projects/${s.project_id}?tab=tasks`}>{s.current_snapshot.title}</Link></p>}
      {pending && reasons.length > 0 && (
        <div className="gi-why ga-small"><strong>Why this waits for you</strong><ul>{reasons.map((r) => <li key={r}>{REVIEW_REASONS[r] ?? label(r)}</li>)}</ul></div>
      )}
      {pending && s.similar_task_id && s.similar_task_title && (
        <p className="gi-similar ga-small">Similar {s.similar_task_status === "DONE" ? "finished" : "open"} task: <Link href={`/admin/projects/${s.project_id}?tab=tasks`}>{s.similar_task_title}</Link>
          {linkable && mode === "idle" && <button type="button" className="ga-btn ga-btn-ghost gx-chip-btn" disabled={busy} onClick={() => act({ action: "link", taskId: s.similar_task_id }, "Added to the existing task.")}><Link2 size={13} />Add to this task</button>}</p>
      )}
      {!!s.evidence?.length && (
        <div className="gi-evidence">
          <span className="gi-evidence-label"><MessageSquareQuote size={14} aria-hidden="true" />Evidence</span>
          {s.evidence.map((e, i) => <blockquote key={`${e.messageId}-${i}`}><span dir="auto">{e.quote}</span></blockquote>)}
        </div>
      )}
      <p className="gi-source ga-small">
        {s.thread_id && onOpenThread ? <button type="button" className="ga-link-btn" onClick={() => onOpenThread(s.thread_id!)}><Mail size={13} />{s.thread_subject || "Open source thread"}</button> : s.thread_subject ? <span className="ga-muted"><Mail size={13} /> {s.thread_subject}</span> : null}
      </p>
      {s.reasoning && <details className="gi-disclose"><summary>Why the AI suggests this</summary><p className="ga-small">{s.reasoning}</p><p className="ga-small ga-muted">{s.model} · prompt {s.prompt_version}</p></details>}

      {s.status === "FAILED" && s.execution_error && <p className="ga-error ga-small">Not applied: {s.execution_error}</p>}
      {s.status === "APPLIED" && <p className="gi-ok ga-small">{s.reverted_at ? `Reverted ${when(s.reverted_at)}` : <>{s.supported ? "Applied" : "Recorded (nothing in the project changed)"} {s.executed_at ? when(s.executed_at) : ""}</>}</p>}
      <OkNote message={ok} />
      <ErrorNote message={error} />

      {pending && mode === "idle" && (
        <div className="gi-sugg-actions">
          <span className="gi-approve-wrap">
            <button type="button" className="ga-btn ga-btn-primary" disabled={busy || Boolean(blocked)} aria-describedby={blocked ? `blocked-${s.id}` : undefined}
              onClick={() => act({ action: "approve" }, s.supported ? "Approved and applied." : "Approved and recorded.")}><Check size={15} />{busy ? "Applying…" : "Approve"}</button>
            {blocked && <small id={`blocked-${s.id}`} className="ga-muted">{blocked}</small>}
          </span>
          {s.type === "FLAG_SCOPE_CHANGE" && typeof payload.title === "string" && <button type="button" className="ga-btn ga-btn-ghost" disabled={busy || Boolean(blocked)} onClick={() => act({ action: "approve", edited: { addTask: "YES" } }, "Approved, and the task was created.")}><Check size={14} />Approve &amp; create task</button>}
          {linkable && <button type="button" className="ga-btn ga-btn-ghost" disabled={busy} onClick={() => setMode("link")}><Link2 size={14} />About an existing task</button>}
          {(EDITABLE[s.type] ?? []).length > 0 && <button type="button" className="ga-btn ga-btn-ghost" disabled={busy || Boolean(blocked)} onClick={() => setMode("edit")}><Pencil size={14} />Edit &amp; approve</button>}
          <button type="button" className="ga-btn ga-btn-ghost" disabled={busy} onClick={() => setMode("reject")}><X size={14} />Reject</button>
          <button type="button" className="ga-btn ga-btn-ghost" disabled={busy} onClick={() => setMode("dismiss")}>Dismiss</button>
        </div>
      )}
      {pending && mode === "link" && <LinkForm s={s} refs={refs} busy={busy} onCancel={() => setMode("idle")} onSubmit={(taskId) => act({ action: "link", taskId }, "Added to the existing task.")} />}
      {pending && mode === "edit" && <EditForm s={s} refs={refs} busy={busy} onCancel={() => setMode("idle")} onSubmit={(edited, note) => act({ action: "approve", ...(Object.keys(edited).length ? { edited } : {}), note }, "Your version was approved and applied.")} />}
      {pending && (mode === "reject" || mode === "dismiss") && <RejectForm kind={mode} busy={busy} onCancel={() => setMode("idle")} onSubmit={(note, fb) => act({ action: mode, note, ...(fb ? { feedback: fb } : {}) }, mode === "reject" ? "Rejected." : "Dismissed.")} />}
      {s.status === "APPLIED" && s.supported && !s.reverted_at && !s.execution_result?.linkedId && s.type !== "LINK_TO_TASK" && (
        <div className="gi-sugg-actions">
          <button type="button" className="ga-btn ga-btn-ghost" disabled={busy} onClick={() => { if (window.confirm("Undo this change? It only works if nobody changed the record since.")) act({ action: "revert" }, "Reverted."); }}><RotateCcw size={14} />Revert</button>
        </div>
      )}

      <footer className="gi-sugg-foot">
        {thanked ? <span className="ga-small ga-muted">Thanks, feedback recorded.</span> : (
          <span className="gi-feedback" role="group" aria-label="Rate this suggestion">
            <button type="button" className="ga-link-btn" onClick={() => feedback("USEFUL")}><ThumbsUp size={13} />Useful</button>
            <button type="button" className="ga-link-btn" onClick={() => feedback("NOT_USEFUL")}><ThumbsDown size={13} />Not useful</button>
            {FEEDBACK.slice(2).map(([v, t]) => <button key={v} type="button" className="ga-link-btn" onClick={() => feedback(v)}>{t}</button>)}
          </span>
        )}
        <details className="gi-disclose gi-history" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) loadHistory(); }}>
          <summary><History size={13} />History</summary>
          {!history ? <Rows count={1} /> : history.decisions.length ? (
            <ul className="gi-decisions">{history.decisions.map((d, i) => <li key={i}><strong>{label(d.decision)}</strong> by {d.actor_name || "a former member"} · {when(d.created_at)}{d.feedback ? ` · ${label(d.feedback)}` : ""}{d.note ? <q>{d.note}</q> : null}</li>)}</ul>
          ) : <p className="ga-small ga-muted">No decisions yet.</p>}
        </details>
      </footer>
    </article>
  );
}

/* ───────────── list ───────────── */

export type SuggestionView = "automatic" | "scope" | "duplicates" | "pending" | "decisions" | "follow_ups" | "risks" | "all";
const PAGE = 20;
const EMPTY: Record<SuggestionView, string> = {
  pending: "Nothing is waiting for review.", decisions: "No client decisions or approvals were picked up yet.",
  follow_ups: "No follow-ups suggested.", risks: "No risks, blockers or scope changes flagged.", all: "No AI suggestions yet.",
  automatic: "The AI has not done anything by itself.", scope: "No requests outside the approved plans.", duplicates: "Nothing looks like a duplicate.",
};

/** Paged list of suggestions for a view, optionally filtered by project, type and status. Owns the thread drawer, and the page number unless given one. */
export function SuggestionList({ view = "all", projectId, type, status, showProject = false, onCounts, page: given, onPage }: { view?: SuggestionView; projectId?: string; type?: string; status?: string; showProject?: boolean; onCounts?: (c: Record<string, number>) => void; page?: number; onPage?: (page: number) => void }) {
  const [own, setOwn] = useState(1);
  const page = given ?? own, setPage = onPage ?? setOwn;
  const [thread, setThread] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const filterKey = `${view}|${projectId}|${type}|${status}`;
  const [lastKey, setLastKey] = useState(filterKey);
  if (lastKey !== filterKey) { setLastKey(filterKey); setOwn(1); }
  const q = new URLSearchParams({ view, limit: String(PAGE), offset: String((page - 1) * PAGE) });
  if (projectId) q.set("projectId", projectId);
  if (type) q.set("type", type);
  if (status) q.set("status", status);
  const { data, error, loading, off, reload } = useApi<{ suggestions: Suggestion[]; counts: Record<string, number> }>(`/api/admin/intelligence/suggestions?${q}`);
  useEffect(() => { if (data && onCounts) onCounts(data.counts); }, [data, onCounts]);
  if (off) return <NotEnabled />;
  const total = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : 0, pages = Math.max(1, Math.ceil(total / PAGE));
  return (
    <div className="gi-list" aria-busy={loading}>
      <OkNote message={note} />
      <ErrorNote message={error} />
      {!data && loading && <Rows count={3} tall />}
      {data && !data.suggestions.length && !loading && <Empty icon={<Sparkles size={26} aria-hidden="true" />}>{total ? "Nothing on this page." : status ? `No ${label(status)} suggestions here.` : EMPTY[view]}</Empty>}
      {data?.suggestions.map((s) => <SuggestionCard key={`${s.id}-${s.status}`} s={s} showProject={showProject} onChanged={(m) => { if (m) setNote(m); reload(); }} onOpenThread={setThread} />)}
      {data && (page > 1 || pages > 1) && (
        <div className="ga-pager">
          <span className="ga-muted">Page {page} of {pages} · {total} in total</span>
          <div className="ga-actions">
            <button type="button" className="ga-btn ga-btn-ghost" disabled={page <= 1} onClick={() => setPage(Math.min(page - 1, pages))}><ChevronLeft size={14} />Previous</button>
            <button type="button" className="ga-btn ga-btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next<ChevronRight size={14} /></button>
          </div>
        </div>
      )}
      <ThreadDrawer threadId={thread} onClose={() => setThread(null)} onChanged={reload} projectId={projectId} />
    </div>
  );
}
