"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Copy, Download, FileUp, Loader2, X } from "lucide-react";
import { setUrlParams } from "@/components/admin/url-state";
import { ErrorLine } from "@/components/admin/workspace-shared";
import { PlanReview } from "@/components/admin/plans/plan-review";
import { planApi, PlanRequestError, plural } from "@/components/admin/plans/plan-api";
import { formatDate } from "@/lib/format";
import type { ImportDetail, ImportList } from "@/lib/planning/store";

export const openPlan = (plan: string | null) => setUrlParams({ plan }, "push");

/** The "Import Project Plan" flow inside the Tasks tab. The address holds which plan is open (?plan=new or ?plan=12). */
export function PlanImport({ projectId, plan, onApplied }: { projectId: string; plan: string; onApplied: () => void }) {
  return <section className="gp-section gx-glass pl-panel" aria-label="Import Project Plan">
    <header className="gp-section-head"><h2>Import Project Plan</h2><button type="button" className="ga-btn ga-btn-ghost" onClick={() => openPlan(null)}><X size={15} aria-hidden="true" /> Back to tasks</button></header>
    {plan === "new" ? <ChooseSource projectId={projectId} /> : <OnePlan key={plan} projectId={projectId} id={plan} onApplied={onApplied} />}
  </section>;
}

/* ───────────── step 1: choose the source ───────────── */

const SOURCES = { file: "Upload document", text: "Paste brief", json: "Import structured JSON" } as const;
const STATUS: Record<string, string> = { PROCESSING: "Being prepared", READY: "Waiting for review", APPLIED: "Approved", FAILED: "Needs attention" };

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type })), a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ChooseSource({ projectId }: { projectId: string }) {
  const [list, setList] = useState<ImportList | null>(null);
  const [source, setSource] = useState<keyof typeof SOURCES>("file");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [revises, setRevises] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<PlanRequestError | null>(null);

  useEffect(() => {
    let live = true;
    planApi<ImportList>(`/api/admin/projects/${projectId}/plans`).then((r) => {
      if (!live) return;
      setList(r);
      setRevises(r.imports.find((i) => i.status === "APPLIED")?.plan_key ?? ""); // a new document is usually the next version
      if (!r.aiAvailable) setSource("json");
    }, (e) => live && setError(e as PlanRequestError));
    return () => { live = false; };
  }, [projectId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(null);
    try {
      let init: RequestInit;
      if (source === "text" || (source === "json" && !file)) init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, revises: source === "text" ? revises : null }) };
      else { const form = new FormData(); form.set("file", file!); if (source === "file") form.set("revises", revises); init = { method: "POST", body: form }; }
      openPlan((await planApi<{ id: string }>(`/api/admin/projects/${projectId}/plans`, init)).id);
    } catch (cause) { setError(cause as PlanRequestError); setBusy(false); }
  }
  // loaded only when asked for: most visits to a project never need them
  const prompt = async () => (await import("@/lib/planning/external-prompt")).EXTERNAL_PROMPT;
  const template = async () => JSON.stringify((await import("@/docs/project-planning/PROJECT_PLAN_TEMPLATE.json")).default, null, 2);
  const copyPrompt = async () => {
    try { await navigator.clipboard.writeText(await prompt()); setCopied(true); window.setTimeout(() => setCopied(false), 2000); }
    catch { download("gameplan-plan-prompt.md", await prompt(), "text/markdown"); }
  };

  const approved = [...new Set(list?.imports.filter((i) => i.status === "APPLIED").map((i) => i.plan_key))];
  const needsAi = source !== "json", ready = source === "text" ? text.trim() : source === "json" ? file || text.trim() : file;
  return <>
    <form className="pl-choose" onSubmit={submit}>
      <div className="pl-sources" role="group" aria-label="Plan source">
        {(Object.keys(SOURCES) as (keyof typeof SOURCES)[]).map((s) => <button type="button" key={s} className={`ga-btn ga-btn-ghost ${source === s ? "is-on" : ""}`} aria-pressed={source === s} onClick={() => { setSource(s); setFile(null); setError(null); }}>{SOURCES[s]}</button>)}
      </div>
      {needsAi && list && !list.aiAvailable && <p className="pl-note" role="status">Planning from a document needs the AI, which is not switched on here. You can still import structured JSON.</p>}
      {source !== "text" && <label className="pl-drop"><FileUp size={20} aria-hidden="true" /><span>{file ? file.name : source === "json" ? "Choose a .json plan" : "Choose a PDF, Word (.docx), Markdown or text document"}</span><small className="ga-muted">Up to 10 MB</small>
        <input type="file" key={source} accept={source === "json" ? ".json,application/json" : ".pdf,.docx,.md,.markdown,.txt"} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>}
      {source !== "file" && <label>{source === "json" ? "Or paste the JSON" : "Project brief"}<textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder={source === "json" ? "{ \"schemaVersion\": \"1.0\", …" : "What the client needs, what was agreed, what is excluded, deadlines…"} /></label>}
      {needsAi && approved.length > 0 && <label>This document is<select value={revises} onChange={(e) => setRevises(e.target.value)}>{approved.map((k) => <option key={k} value={k}>a new version of {k}</option>)}<option value="">a separate plan</option></select></label>}
      {needsAi && <p className="ga-muted ga-small">The text of this document is sent to the AI provider. Leave out contracts, prices and personal data that planning doesn&apos;t need.</p>}
      <PlanProblem error={error} />
      <div className="pl-actions"><button className="ga-btn ga-btn-primary" disabled={busy || !ready || (needsAi && list?.aiAvailable === false)}>{busy ? "Uploading…" : source === "json" ? "Check this plan" : "Prepare a plan"}</button></div>
    </form>
    <div className="pl-tools">
      <p className="ga-muted ga-small">Planning with another AI? Copy the prompt into Claude, ChatGPT, Gemini or any other, add your brief, and import the JSON it returns.</p>
      <button type="button" className="ga-btn ga-btn-ghost" onClick={copyPrompt}>{copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}{copied ? "Copied" : "Copy AI prompt"}</button>
      <button type="button" className="ga-btn ga-btn-ghost" onClick={async () => download("gameplan-plan-prompt.md", await prompt(), "text/markdown")}><Download size={15} aria-hidden="true" /> Download prompt</button>
      <button type="button" className="ga-btn ga-btn-ghost" onClick={async () => download("gameplan-plan-template.json", await template(), "application/json")}><Download size={15} aria-hidden="true" /> Download template</button>
    </div>
    {list && list.imports.length > 0 && <div className="pl-history"><h3>Plans of this project</h3><ul>{list.imports.map((i) => <li key={i.id}>
      <button type="button" onClick={() => openPlan(i.id)}><strong>{i.source_name}</strong><small className="ga-muted">{i.plan_key}{i.revision ? `, revision ${i.revision}` : ""} · {STATUS[i.status] ?? i.status} · {formatDate(i.applied_at ?? i.created_at)}{i.approved_name ?? i.created_name ? ` · ${i.approved_name ?? i.created_name}` : ""}</small></button>
    </li>)}</ul></div>}
  </>;
}

export function PlanProblem({ error }: { error: PlanRequestError | null }) {
  return <div aria-live="polite">{error && <>
    <ErrorLine message={error.message} />
    {error.details?.length ? <ul className="pl-details">{error.details.map((d, i) => <li key={i}>{d}</li>)}</ul> : null}
    {error.importId && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => openPlan(error.importId!)}>Open the earlier import</button>}
  </>}</div>;
}

/* ───────────── steps 2 to 5: one plan ───────────── */

const STAGES = [["queued", "Waiting to start"], ["reading", "Reading the document in parts"], ["analyzing", "Analysing requirements and preparing milestones and tasks"], ["validating", "Checking the plan"]] as const;

function OnePlan({ projectId, id, onApplied }: { projectId: string; id: string; onApplied: () => void }) {
  const path = `/api/admin/projects/${projectId}/plans/${id}`;
  const [data, setData] = useState<ImportDetail | null>(null);
  const [error, setError] = useState<PlanRequestError | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const load = useCallback(() => planApi<ImportDetail>(path).then((d) => { if (alive.current) { setData(d); setError(null); } }, (e) => { if (alive.current) setError(e as PlanRequestError); }), [path]);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [load]);
  const processing = data?.status === "PROCESSING";
  useEffect(() => {
    if (!processing) return;
    const timer = window.setInterval(load, 2500);
    return () => window.clearInterval(timer);
  }, [processing, load]);
  const act = async (action: "cancel" | "retry") => {
    setBusy(true);
    try { await planApi(`${path}/${action}`, { method: "POST" }); if (action === "cancel") openPlan(null); else await load(); }
    catch (cause) { setError(cause as PlanRequestError); }
    setBusy(false);
  };

  if (!data) return error ? <PlanProblem error={error} /> : <p className="ga-muted" role="status">Loading the plan…</p>;
  if (data.status === "PROCESSING") {
    const at = STAGES.findIndex(([key]) => key === data.stage);
    return <div className="pl-progress" role="status">
      <p><strong>{data.source_name}</strong></p>
      {/* "reading in parts" only happens for long documents, so it only shows while it does */}
      <ol>{STAGES.map(([key, label], i) => key === "reading" && data.stage !== "reading" ? null : <li key={key} className={i < at ? "is-done" : i === at ? "is-on" : ""}>{i < at ? <Check size={15} aria-hidden="true" /> : i === at ? <Loader2 size={15} className="pl-spin" aria-hidden="true" /> : <span className="pl-dot" />}{label}</li>)}</ol>
      <p className="ga-muted ga-small">{data.waiting ? "The last attempt didn't work. It will try again by itself in a moment." : "This can take a few minutes. You can leave this page; the plan will be here when you come back."}</p>
      <PlanProblem error={error} />
      <button type="button" className="ga-btn ga-btn-ghost" disabled={busy} onClick={() => act("cancel")}>Cancel</button>
    </div>;
  }
  if (data.status === "FAILED") return <div className="pl-progress">
    <p><strong>{data.source_name}</strong></p><ErrorLine message={data.error ?? "This plan could not be prepared."} /><PlanProblem error={error} />
    <div className="pl-actions">{data.has_text && <button type="button" className="ga-btn ga-btn-primary" disabled={busy} onClick={() => act("retry")}>Try again</button>}<button type="button" className="ga-btn ga-btn-ghost" onClick={() => openPlan("new")}>Use another source</button><button type="button" className="ga-btn ga-btn-danger" disabled={busy} onClick={() => act("cancel")}>Discard</button></div>
  </div>;
  if (data.status === "CANCELLED") return <p className="ga-muted">This plan was cancelled. Nothing was created.</p>;
  if (data.status === "APPLIED") return <Approved data={data} />;
  return <PlanReview key={data.version} data={data} path={path} reload={load} onApplied={() => { onApplied(); void load(); }} onCancel={() => act("cancel")} />;
}

function Approved({ data }: { data: ImportDetail }) {
  const r = data.result ?? {}, plan = data.proposal;
  return <div className="pl-approved">
    <p role="status"><Check size={16} aria-hidden="true" /> <strong>Revision {data.revision} approved</strong>{data.approved_name ? ` by ${data.approved_name}` : ""} on {formatDate(data.applied_at)}.</p>
    <p className="ga-muted">{plural(r.milestones ?? 0, "milestone")} and {plural(r.tasks ?? 0, "task")} created, {plural(r.updated ?? 0, "item")} updated, {r.deleted ?? 0} deleted.{r.unassigned ? ` ${plural(r.unassigned, "new task")} without an assignee.` : ""}</p>
    <div className="pl-actions"><button type="button" className="ga-btn ga-btn-primary" onClick={() => openPlan(null)}>Open the task board</button><button type="button" className="ga-btn ga-btn-ghost" onClick={() => openPlan("new")}>Import a new version</button></div>
    {plan && <>
      {plan.openQuestions.length > 0 && <details open><summary>{plural(plan.openQuestions.length, "open question")}</summary><ul className="pl-details">{plan.openQuestions.map((q, i) => <li key={i}>{q.question}</li>)}</ul></details>}
      <details><summary>The plan as approved</summary>{plan.milestones.map((m) => <div key={m.key} className="pl-old"><strong>{m.key} {m.title}</strong><ul>{plan.tasks.filter((t) => t.milestoneKey === m.key).map((t) => <li key={t.key}>{t.key} {t.title} <small className="ga-muted">weight {t.weight}</small></li>)}</ul></div>)}</details>
      <button type="button" className="ga-btn ga-btn-ghost" onClick={() => download(`${plan.planKey}-revision-${data.revision}.json`, JSON.stringify(plan, null, 2), "application/json")}><Download size={15} aria-hidden="true" /> Download this revision</button>
    </>}
  </div>;
}
