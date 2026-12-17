"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Activity, Check, Copy, KeyRound, Plus, Sparkles } from "lucide-react";
import { BudgetReport, ProjectReport, useView, type ReportView } from "@/components/admin/production/project-views";
import { Card } from "@/components/admin/production/parts";
import { setUrlParams } from "@/components/admin/url-state";
import { ClassificationFields, type Answer, type ClassificationValue } from "@/components/admin/ai/classification-fields";
import { call, ErrorNote, OkNote, send, Tag, useApi } from "@/components/admin/intelligence/shared";
import { Fact } from "@/components/admin/project-overview-cards";
import { money } from "@/components/admin/workspace-shared";
import { formatStamp } from "@/lib/format";
import { majorToMinor } from "@/lib/money-input";
import { AI_STATUSES, AI_STATUS_LABELS, COMPLEXITY_INFO, ENVIRONMENT_LABELS, INTENT_SETS, MONITORING_LABELS, RETENTION, SERVICE_LABELS } from "@/lib/telemetry/classification";
import { formatPico } from "@/lib/telemetry/metrics";
import type { AiView, DeploymentView, KeyView } from "@/lib/telemetry/projects";

type Run = (work: () => Promise<string>) => Promise<boolean>;
const lines = (text: FormDataEntryValue | null) => String(text ?? "").split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
const count = (value: string) => BigInt(value).toLocaleString("en-US");

const VIEWS = [["overview", "Overview"], ["usage", "Usage"], ["behaviour", "Behaviour"], ["performance", "Performance"], ["budgets", "Budgets"], ["setup", "Deployments"]] as const;
type View = (typeof VIEWS)[number][0];

/** A project's AI tab: how its product's AI is used and what it costs, its budgets, and the applications that report. */
export function AiTab({ id, onChanged }: { id: string; onChanged: () => void }) {
  const url = `/api/admin/projects/${id}/ai`;
  const { data, error, reload } = useApi<AiView>(url);
  const view = useView<View>(VIEWS.map(([key]) => key));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ ok: "", err: "" });
  const run: Run = async (work) => {
    setBusy(true); setMsg({ ok: "", err: "" });
    try { const ok = await work(); setMsg({ ok, err: "" }); reload(); onChanged(); return true; }
    catch (e) { setMsg({ ok: "", err: (e as Error).message }); return false; }
    finally { setBusy(false); }
  };
  if (!data) return error ? <ErrorNote message={error} /> : <p className="ga-muted">Loading…</p>;
  const on = Boolean(data.config?.uses_ai), classification = <Classification data={data} url={url} busy={busy} run={run} />;
  return <div className="gp-overview">
    <div aria-live="polite"><OkNote message={msg.ok} /><ErrorNote message={msg.err} /></div>
    {!on ? classification : <>
      <nav className="gp-tabs gx-segment pi-views" aria-label="AI sections">{VIEWS.map(([key, name]) => <button key={key} type="button" className={`ga-tab ${view === key ? "is-on" : ""}`} aria-current={view === key ? "page" : undefined} onClick={() => { if (view !== key) setUrlParams({ view: key === "overview" ? null : key }, "push"); }}>{name}</button>)}</nav>
      {view === "setup" ? <>{classification}<Deployments data={data} url={url} busy={busy} run={run} /><Settings key={JSON.stringify([data.config, data.features, data.intents])} data={data} url={url} busy={busy} run={run} /></>
        : view === "budgets" ? <BudgetReport key={JSON.stringify([data.config, data.budget])} id={id}>{() => <><BudgetSettings data={data} url={url} busy={busy} run={run} />{data.budget && <Invoices url={url} busy={busy} run={run} />}</>}</BudgetReport>
        : <ProjectReport id={id} view={view satisfies ReportView} />}
    </>}
    {!on && data.deployments.length > 0 && <p className="ga-muted ga-small">Monitoring is off. The {data.deployments.length === 1 ? "application" : `${data.deployments.length} applications`} registered earlier and their recorded usage are kept, and come back if you answer yes again.</p>}
  </div>;
}

/* ───────────── classification ───────────── */

function Classification({ data, url, busy, run }: { data: AiView; url: string; busy: boolean; run: Run }) {
  const c = data.config, tip = data.suggestion;
  const [editing, setEditing] = useState(false);
  const start = (): ClassificationValue => c ? { usesAi: c.uses_ai ? "yes" : "no", complexity: c.complexity ?? "" } : tip ? { usesAi: (tip.uses_ai ? "yes" : "no") as Answer, complexity: tip.complexity ?? "" } : { usesAi: "", complexity: "" };
  const [value, setValue] = useState<ClassificationValue>(start);
  const [problem, setProblem] = useState("");
  const open = data.can_edit && (editing || !c);
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const explanation = new FormData(e.currentTarget).get("aiExplanation");
    if (value.usesAi === "yes" && !value.complexity) { setProblem("Choose how complex the AI is."); return; }
    setProblem("");
    if (c?.uses_ai && value.usesAi === "no" && data.deployments.length && !confirm("Switch AI off for this project? Its applications stop being monitored at once. Recorded usage is kept.")) return;
    const first = !c && value.usesAi === "yes" && tip?.intents.length ? { intents: tip.intents } : {};
    if (await run(async () => { await call(url, send("PUT", { usesAi: value.usesAi, ...(value.usesAi === "yes" ? { complexity: value.complexity, explanation, ...first } : {}) })); return "Saved."; })) setEditing(false);
  };
  return <section className="gp-section gx-glass gi-section">
    <header className="gx-card-head"><span className="gx-card-icon"><Sparkles size={16} /></span><h2>AI in the product</h2>
      <span className="gx-push"><Tag tone={!c ? "amber" : c.uses_ai ? "green" : "muted"}>{!c ? "Not classified yet" : c.uses_ai ? `Yes, ${COMPLEXITY_INFO[c.complexity!].label.toLowerCase()} complexity` : "No AI"}</Tag></span>
      {c && data.can_edit && !editing && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => { setValue(start()); setEditing(true); }}>Change</button>}
    </header>
    {open ? <form className="gp-edit-form gp-form" onSubmit={save}>
      {tip && <p className="ga-small">The imported project plan says: <strong>{tip.uses_ai ? `uses AI${tip.complexity ? `, ${COMPLEXITY_INFO[tip.complexity].label.toLowerCase()} complexity` : ""}` : "no AI"}</strong>.{tip.reason && <> {tip.reason}</>} Check it and save, or choose something else.</p>}
      <ClassificationFields value={value} explanation={c?.explanation} error={problem} allowOpen={false} onChange={setValue} />
      <div className="gp-form-actions">{editing && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setEditing(false)}>Cancel</button>}<button className="ga-btn ga-btn-primary" disabled={busy || !value.usesAi}>{busy ? "Saving…" : "Save"}</button></div>
    </form> : <>
      {!c && <p className="ga-muted">Nobody has said yet whether this project&apos;s product uses AI.</p>}
      {c?.uses_ai && <p>{c.explanation || <span className="ga-muted">{COMPLEXITY_INFO[c.complexity!].hint}</span>}</p>}
      {c && !c.uses_ai && <p className="ga-muted">The product doesn&apos;t use AI, so there is nothing to monitor.</p>}
      {c && <p className="ga-muted ga-small">Set {formatStamp(c.classified_at)}{c.classified_by ? ` by ${c.classified_by}` : ""}.</p>}
    </>}
  </section>;
}

/* ───────────── settings ───────────── */

function Settings({ data, url, busy, run }: { data: AiView; url: string; busy: boolean; run: Run }) {
  const c = data.config!;
  const [editing, setEditing] = useState(false);
  const [intents, setIntents] = useState(data.intents.join("\n"));
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (await run(async () => {
      await call(url, send("PUT", {
        status: f.get("status"), retentionDays: f.get("retention"), features: lines(f.get("features")), intents: lines(intents),
      }));
      return "Saved.";
    })) setEditing(false);
  };
  const add = (set: readonly string[]) => setIntents((text) => [...new Set([...lines(text), ...set])].join("\n"));
  return <section className="gp-section gx-glass gi-section" aria-labelledby="ai-settings">
    <header className="gp-section-head"><h2 id="ai-settings">Categories and storage</h2>{data.can_edit && !editing && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setEditing(true)}>Edit</button>}</header>
    {editing ? <form className="gp-edit-form gp-form" onSubmit={save}>
      <div className="gp-form-pair">
        <label>AI status<select name="status" defaultValue={c.status}>{AI_STATUSES.map((s) => <option key={s} value={s}>{AI_STATUS_LABELS[s]}</option>)}</select><small>For information. To stop collecting, end monitoring of each application below.</small></label>
        <label>Keep single events for (days)<input name="retention" type="number" min={RETENTION.min} max={RETENTION.max} defaultValue={c.retention_days} required /></label>
      </div>
      <p className="ga-muted ga-small">Daily totals are kept after single events are deleted.</p>
      <div className="gp-form-pair">
        <label>Features<textarea name="features" rows={5} defaultValue={data.features.join("\n")} placeholder={"One per line, e.g.\nsupport_chat"} /></label>
        <label>Intents<textarea rows={5} value={intents} onChange={(e) => setIntents(e.target.value)} placeholder={"What people want, one per line, e.g.\nprice_enquiry"} /></label>
      </div>
      <p className="ga-muted ga-small">Applications can report only these names, and &ldquo;other&rdquo;. Add a usual set: {INTENT_SETS.map((s) => <button key={s.id} type="button" className="ga-btn ga-btn-ghost gx-chip-btn" onClick={() => add(s.intents)}>{s.label}</button>)}</p>
      <div className="gp-form-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={() => { setIntents(data.intents.join("\n")); setEditing(false); }}>Cancel</button><button className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button></div>
    </form> : <dl className="gp-facts">
      <Fact label="AI status">{AI_STATUS_LABELS[c.status]}</Fact>
      <Fact label="Single events kept">{c.retention_days} days</Fact>
      <Fact label="Features">{data.features.join(", ") || "None yet"}</Fact>
      <Fact label="Intents">{data.intents.join(", ") || "None yet"}</Fact>
    </dl>}
  </section>;
}

/* ───────────── budgets ───────────── */

function BudgetSettings({ data, url, busy, run }: { data: AiView; url: string; busy: boolean; run: Run }) {
  const c = data.config!, b = data.budget;
  const [editing, setEditing] = useState(false);
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget), amount = String(f.get("budget") ?? "").trim();
    if (await run(async () => {
      await call(url, send("PUT", {
        timezone: String(f.get("timezone")).trim(), monthlyTokenBudget: String(f.get("tokens")).replace(/[,\s]/g, ""), warnPercent: f.get("warn"), highPercent: f.get("high"),
        ...(b ? amount ? { monthlyBudgetMinor: majorToMinor(amount), budgetCurrency: f.get("currency") } : { monthlyBudgetMinor: null } : {}),
      }));
      return "Budget saved.";
    })) setEditing(false);
  };
  return <Card title="Budget settings" wide action={data.can_edit && !editing && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setEditing(true)}>Edit</button>}>
    {editing ? <form className="gp-edit-form gp-form" onSubmit={save}>
      <div className="gp-form-pair">
        {b && <label>AI budget per month<input name="budget" inputMode="decimal" defaultValue={b.minor ? (Number(b.minor) / 100).toFixed(2) : ""} placeholder="No budget set" /></label>}
        {b && <label>Currency<input name="currency" defaultValue={b.currency ?? "USD"} maxLength={3} /></label>}
        <label>Token budget per month<input name="tokens" inputMode="numeric" defaultValue={c.monthly_token_budget ?? ""} placeholder="Optional" /></label>
      </div>
      <div className="gp-form-pair">
        <label>First warning at (%)<input name="warn" type="number" min={1} max={98} required defaultValue={c.warn_percent} /></label>
        <label>Second warning at (%)<input name="high" type="number" min={2} max={99} required defaultValue={c.high_percent} /></label>
        <label>Reporting time zone<input name="timezone" defaultValue={c.timezone} required maxLength={64} placeholder="Africa/Cairo" /></label>
      </div>
      <p className="ga-muted ga-small">People are also told when a budget is reached, when it is passed, and when the month is heading over it. A new time zone counts for usage from now on.</p>
      <div className="gp-form-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={() => setEditing(false)}>Cancel</button><button className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button></div>
    </form> : <dl className="gp-facts">
      {b && <Fact label="AI budget per month">{b.minor ? money(b.minor, b.currency!) : "Not set"}</Fact>}
      <Fact label="Token budget per month">{c.monthly_token_budget ? count(c.monthly_token_budget) : "Not set"}</Fact>
      <Fact label="Warnings at">{c.warn_percent}%, {c.high_percent}% and 100%</Fact>
      <Fact label="Time zone">{c.timezone}</Fact>
    </dl>}
  </Card>;
}

type Invoice = { id: string; environment: keyof typeof ENVIRONMENT_LABELS; provider: string; month: string; currency: string; invoiced_minor: string; calculated_pico: string; incomplete_calls: number; reference: string };
/** What the provider really charged, next to what was calculated. Estimates stay as they are. */
function Invoices({ url, busy, run }: { url: string; busy: boolean; run: Run }) {
  const { data, error, reload } = useApi<{ items: Invoice[]; can_add: boolean }>(`${url}/reconciliations`);
  const [adding, setAdding] = useState(false);
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)), { amount, ...rest } = f;
    if (await run(async () => { await call(`${url}/reconciliations`, send("POST", { ...rest, invoicedMinor: majorToMinor(String(amount)) })); return "Invoice recorded."; })) { setAdding(false); reload(); }
  };
  return <Card title="Provider invoices" note="What the provider charged, next to what Gameplan calculated" wide action={data?.can_add && !adding && <button type="button" className="ga-btn ga-btn-ghost" onClick={() => setAdding(true)}><Plus size={14} aria-hidden="true" /> Add invoice</button>}>
    <ErrorNote message={error} />
    {adding && <form className="gp-edit-form gp-form" onSubmit={save}>
      <div className="gp-form-pair"><label>Provider<input name="provider" required maxLength={40} autoFocus placeholder="anthropic" /></label><label>Month<input name="month" type="month" required /></label>
        <label>Environment<select name="environment" defaultValue="PRODUCTION">{Object.entries(ENVIRONMENT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label></div>
      <div className="gp-form-pair"><label>Amount charged<input name="amount" inputMode="decimal" required /></label><label>Currency<input name="currency" defaultValue="USD" required maxLength={3} /></label><label>Invoice number<input name="reference" maxLength={200} placeholder="Optional" /></label></div>
      <div className="gp-form-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={() => setAdding(false)}>Cancel</button><button className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button></div>
    </form>}
    {data && !data.items.length && !adding && <p className="ga-muted">No invoices recorded yet.</p>}
    {data && data.items.length > 0 && <ul className="pi-invoices">{data.items.map((i) => <li key={i.id}><span><strong>{i.provider}</strong> {i.month}{i.environment !== "PRODUCTION" && `, ${ENVIRONMENT_LABELS[i.environment].toLowerCase()}`}{i.reference && <small>{i.reference}</small>}</span>
      <span>{money(i.invoiced_minor, i.currency)} charged<small>{formatPico(i.calculated_pico, i.currency)} calculated{i.incomplete_calls > 0 && `, ${i.incomplete_calls.toLocaleString("en-US")} calls not fully counted`}</small></span></li>)}</ul>}
  </Card>;
}

/* ───────────── deployments ───────────── */

function Deployments({ data, url, busy, run }: { data: AiView; url: string; busy: boolean; run: Run }) {
  const [adding, setAdding] = useState(false);
  // shown once, and kept only in this component's memory: gone on leaving the page
  const [issued, setIssued] = useState<{ name: string; key: string } | null>(null);
  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    if (await run(async () => { await call(`${url}/deployments`, send("POST", f)); return "Application added. Create a key for it next."; })) setAdding(false);
  };
  return <section className="gp-section gx-glass gi-section" aria-labelledby="ai-apps">
    <header className="gx-card-head"><span className="gx-card-icon"><Activity size={16} /></span><h2 id="ai-apps">Monitored applications</h2>
      {data.can_edit && !adding && <button type="button" className="ga-btn ga-btn-ghost gx-push" onClick={() => setAdding(true)}><Plus size={14} aria-hidden="true" /> Add application</button>}</header>
    {issued && <KeyBox key={issued.key} name={issued.name} value={issued.key} onClose={() => setIssued(null)} />}
    {adding && <form className="gp-edit-form gp-form" onSubmit={add}>
      <div className="gp-form-pair">
        <label>Name<input name="name" required maxLength={80} autoFocus placeholder="Clinic chatbot" /></label>
        <label>Environment<select name="environment" defaultValue="PRODUCTION">{Object.entries(ENVIRONMENT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      </div>
      <div className="gp-form-pair">
        <label>Application ID<input name="applicationId" required maxLength={60} pattern="[A-Za-z0-9][A-Za-z0-9\-]+" title="Letters, numbers and hyphens" placeholder="clinic-chatbot" /></label>
        <label>Address<input name="url" type="url" maxLength={500} placeholder="Optional, on any host" /></label>
      </div>
      <p className="ga-muted ga-small">The environment and application ID can&apos;t be changed later, because recorded usage is filed under them.</p>
      <div className="gp-form-actions"><button type="button" className="ga-btn ga-btn-ghost" onClick={() => setAdding(false)}>Cancel</button><button className="ga-btn ga-btn-primary" disabled={busy}>{busy ? "Adding…" : "Add application"}</button></div>
    </form>}
    {!data.deployments.length && !adding && <p className="ga-muted">No application reports for this project yet. Add one for each place the product runs, for example production and staging.</p>}
    {data.deployments.map((d) => <Deployment key={d.id} d={d} url={`${url}/deployments/${d.id}`} canEdit={data.can_edit} busy={busy} run={run} onKey={(key) => setIssued({ name: `${d.name}, ${ENVIRONMENT_LABELS[d.environment].toLowerCase()}`, key })} />)}
  </section>;
}

/** Is it working? In words, from what was really received. */
function connection(d: DeploymentView): { tone: "green" | "amber" | "muted"; text: string } {
  if (d.monitoring !== "ACTIVE") return { tone: "muted", text: `Monitoring ${MONITORING_LABELS[d.monitoring].toLowerCase()}` };
  if (d.last_refused_at && (!d.last_ingested_at || d.last_refused_at > d.last_ingested_at)) return { tone: "amber", text: "Last events refused" };
  return d.last_ingested_at ? { tone: "green", text: "Receiving events" } : { tone: "amber", text: "Waiting for the first event" };
}
const REFUSALS: Record<string, string> = {
  key_inactive: "an expired or revoked key was used", rate_limited: "too many requests; send events in batches", too_large: "a request was too large", invalid_json: "a request was not valid JSON", too_old: "an event was older than 30 days", in_future: "an event had a time in the future (check the server's clock)",
  looks_personal: "a field contained what looks like an email address or phone number", unknown_field: "an event had a field that isn't allowed", feature_not_approved: "a feature isn't on this project's list", unsupported_version: "the SDK version isn't supported", missing_field: "a field was missing", invalid_field: "a field had a value that isn't allowed",
};
const refusal = (code: string) => { const [name, field] = code.split(":"); return `${REFUSALS[name] ?? "an event was refused"}${field ? ` (${field})` : ""}`; };
const KEY_STATES: Record<KeyView["state"], string> = { ACTIVE: "Working", EXPIRING: "Being replaced", EXPIRED: "Expired", REVOKED: "Revoked" };

function Deployment({ d, url, canEdit, busy, run, onKey }: { d: DeploymentView; url: string; canEdit: boolean; busy: boolean; run: Run; onKey: (key: string) => void }) {
  const state = connection(d), live = d.keys.filter((k) => k.state === "ACTIVE" || k.state === "EXPIRING");
  const patch = (body: Record<string, string>, ok: string) => run(async () => { await call(url, send("PATCH", body)); return ok; });
  const monitoring = (next: string) => {
    if (next === "ENDED" && !confirm(`End monitoring of ${d.name}? Its keys stop working at once. Recorded usage is kept.`)) return;
    void patch({ monitoring: next }, "Saved.");
  };
  const issue = (overlapHours: number) => run(async () => { const r = await call<{ key: string }>(`${url}/keys`, send("POST", { overlapHours })); onKey(r.key); return live.length ? `New key created. The old one works for ${overlapHours} more hours.` : "Key created."; });
  const revoke = (k: KeyView) => { if (confirm(`Revoke ${k.prefix}…? An application that still uses it can't report any more.`)) void run(async () => { await call(`${url}/keys/${k.id}`, { method: "DELETE" }); return "Key revoked."; }); };
  const row = (label: string, value: ReactNode) => <Fact label={label}>{value}</Fact>;
  return <article className="ai-app">
    <header className="gx-card-head"><h3>{d.name}</h3><Tag tone={d.environment === "PRODUCTION" ? "blue" : "muted"}>{ENVIRONMENT_LABELS[d.environment]}</Tag><span className="gx-push"><Tag tone={state.tone}>{state.text}</Tag></span></header>
    <dl className="gp-facts">
      {row("Application ID", <code>{d.application_id}</code>)}
      {d.url && row("Address", <a href={d.url} target="_blank" rel="noopener noreferrer">{d.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a>)}
      {row("Last received", d.last_ingested_at ? formatStamp(d.last_ingested_at) : "Never")}
      {d.last_event_at && row("Latest event happened", formatStamp(d.last_event_at))}
      {d.last_rotated_at && row("Key last replaced", formatStamp(d.last_rotated_at))}
    </dl>
    {d.last_refused_at && d.last_refusal && <p className="ga-small ga-muted">Last problem, {formatStamp(d.last_refused_at)}: {refusal(d.last_refusal)}.</p>}
    {canEdit && <>
      <div className="gp-form-pair gp-edit-form gp-form">
        <label>Service<select value={d.service_status} disabled={busy} onChange={(e) => patch({ serviceStatus: e.target.value }, "Saved.")}>{Object.entries(SERVICE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>Monitoring<select value={d.monitoring} disabled={busy} onChange={(e) => monitoring(e.target.value)}>{Object.entries(MONITORING_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      </div>
      {d.keys.length > 0 && <ul className="ai-keys" aria-label={`Keys of ${d.name}`}>{d.keys.map((k) => <li key={k.id}>
        <code>{k.prefix}…</code><span className="ga-small ga-muted">{KEY_STATES[k.state]}{k.state === "EXPIRING" && k.expires_at ? `, works until ${formatStamp(k.expires_at)}` : ""} · created {formatStamp(k.created_at)} · {k.last_used_at ? `last used ${formatStamp(k.last_used_at)}` : "never used"}</span>
        {live.includes(k) && <button type="button" className="ga-btn ga-btn-ghost gx-chip-btn" disabled={busy} onClick={() => revoke(k)} aria-label={`Revoke ${k.prefix}`}>Revoke</button>}
      </li>)}</ul>}
      {d.monitoring !== "ENDED" && <div><button type="button" className="ga-btn ga-btn-ghost" disabled={busy} onClick={() => issue(24)}><KeyRound size={14} aria-hidden="true" /> {live.length ? "Replace key" : "Create key"}</button></div>}
    </>}
  </article>;
}

function KeyBox({ name, value, onClose }: { name: string; value: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(value); setCopied(true); } catch { /* clipboard blocked: the text can still be selected */ } };
  return <div className="ga-cred" role="status">
    <div className="ga-cred-head"><KeyRound size={16} aria-hidden="true" /><strong>Key for {name}</strong></div>
    <p><code>{value}</code></p>
    <p className="ga-muted">Copy it now: only a fingerprint is stored, so it can&apos;t be shown again. Put it in a secret setting of the application&apos;s server, such as GAMEPLAN_TELEMETRY_KEY. Never put it in a web page or an app people download.</p>
    <p className="ga-muted">The address for GAMEPLAN_TELEMETRY_URL is <code>{window.location.origin}/api/telemetry/v1</code></p>
    <div className="gp-form-actions"><button type="button" className="ga-btn ga-btn-primary" onClick={copy}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? "Copied" : "Copy key"}</button><button type="button" className="ga-btn ga-btn-ghost" onClick={onClose}>Done</button></div>
  </div>;
}
