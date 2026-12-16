"use client";

import { useCallback, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Activity, Bot, ChevronLeft, ChevronRight, CircleDollarSign, Copy, Flag, Gauge, Inbox, ListChecks, Mail, MailQuestion, Maximize2, PlugZap, Scale, Settings2, ShieldAlert, Sparkles, TriangleAlert,
} from "lucide-react";
import type { AppUser } from "@/lib/permissions";
import { SUGGESTION_STATUSES, SUGGESTION_TYPES, TYPE_LABELS } from "@/lib/intelligence/types";
import { CountUp, Ring, rise } from "@/components/admin/motion";
import { setUrlParams } from "@/components/admin/url-state";
import { ScopeSwitch } from "@/components/admin/production/scope-switch";
import { filterChange, readFilters, tabChange, type InboxMode, type Tab } from "@/components/admin/intelligence/filters";
import { ago, call, Empty, ErrorNote, label, NotEnabled, OkNote, Rows, send, Tag, toneOf, usd, useApi, when } from "@/components/admin/intelligence/shared";
import { SuggestionList, type SuggestionView } from "@/components/admin/intelligence/suggestion-card";
import { AssignForm, IgnoreForm, reasonText, ThreadDrawer, useProjectOptions, type Reason } from "@/components/admin/intelligence/thread-drawer";

const TABS: { id: Tab; label: string; Icon: typeof Sparkles }[] = [
  { id: "overview", label: "Overview", Icon: Gauge },
  { id: "pending", label: "Pending", Icon: ListChecks },
  { id: "unassigned", label: "Unassigned", Icon: Inbox },
  { id: "automatic", label: "Done by AI", Icon: Bot },
  { id: "scope", label: "Scope", Icon: Maximize2 },
  { id: "duplicates", label: "Possible duplicates", Icon: Copy },
  { id: "decisions", label: "Decisions", Icon: Scale },
  { id: "follow_ups", label: "Follow-ups", Icon: Flag },
  { id: "risks", label: "Risks", Icon: ShieldAlert },
];

type Summary = { pending: number; high: number; risks: number; followups: number; unassignedMine: number };
type Health = {
  flags: Record<string, boolean>;
  connections: { member: string; status: string; last_sync_at: string | null; connected_at: string | null; consecutive_failures: number | null; backfill_status: string | null; watch_expiration: string | null; last_error: string | null }[];
  jobs: { status: string; kind: string; n: number }[];
  usage: { todayUsd: number; monthUsd: number; calls: number; reservedUsd: number | null; dailyBudgetUsd: number; monthlyBudgetUsd: number };
  analyses: Record<string, number>;
  costs: { projectId: string; title: string; usd: number; calls: number }[];
  unassociated: { usd: number; calls: number; byPurpose: { purpose: string; usd: number; calls: number }[] };
  unpricedModels: string[];
  metrics: { byTypeStatus: { type: string; status: string; n: number }[]; feedback: { feedback: string; n: number }[]; automatic?: { created: number; reverted: number }; acceptanceRate: number | null };
};
type InboxThread = {
  id: string; subject: string; participants: string[] | null; message_count: number; last_message_at: string | null; match_state: string; snippet: string | null;
  links: { projectId: string; projectTitle: string; status: string; score: number; shared: boolean; reasons: Reason[] | null }[];
};

const FLAG_NAMES: Record<string, string> = {
  projectIntelligence: "Project Intelligence", gmail: "Gmail connections", gmailPush: "Push sync", claude: "AI analysis",
  claudeEmailProcessing: "AI reads shared email", suggestions: "Suggestions", autoTasks: "Automatic tasks", summaries: "Summaries", mockAi: "Mock AI provider",
};

/**
 * Project Intelligence: review queue for AI suggestions drafted from shared email, the member's own
 * unassigned mail, and (for admins) integration health. Every list is permission-scoped on the server.
 */
export function IntelligencePanel({ user }: { user: AppUser }) {
  const admin = user.role === "OWNER" || user.role === "ADMIN";
  const { tab, projectId, type, status, page } = readFilters(useSearchParams());
  const { projects, error: projectsError } = useProjectOptions();
  const { data: summaryData, error: summaryError, off } = useApi<{ summary: Summary | null }>("/api/admin/intelligence/summary");

  const choose = (t: Tab) => { if (t !== tab) setUrlParams(tabChange(t), "push"); };
  const filter = (changes: Parameters<typeof filterChange>[0]) => setUrlParams(filterChange(changes));

  const listTab = tab !== "overview" && tab !== "unassigned";
  return (
    <section className="ga-pad gx-page gi-page">
      <header className="ga-head gx-rise">
        <div>
          <h1>Project Intelligence</h1>
        </div>
        <Link href="/admin/settings/email" className="ga-btn ga-btn-ghost"><Settings2 size={15} />Email settings</Link>
      </header>
      <ScopeSwitch current="internal" />
      {off ? <div className="gp-section gx-glass"><NotEnabled /></div> : <>
        <nav className="gp-tabs gx-segment gx-rise gi-tabs" style={rise(1)} aria-label="Intelligence sections">
          {TABS.map(({ id, label: text, Icon }) => (
            <button type="button" key={id} className={`ga-tab ${tab === id ? "is-on" : ""}`} aria-pressed={tab === id} onClick={() => choose(id)}><Icon size={15} aria-hidden="true" />{text}</button>
          ))}
        </nav>
        {listTab && projectsError && <ErrorNote message={`The project list could not be loaded: ${projectsError}`} />}
        {listTab && (
          <div className="gx-toolbar gx-glass gx-rise" style={rise(2)} role="group" aria-label="Filters">
            <select aria-label="Project" value={projectId} onChange={(e) => filter({ project: e.target.value })}>
              <option value="">All projects</option>
              {projects?.map((p) => <option key={p.id} value={String(p.id)}>{p.title}</option>)}
              {projectId && !projects?.some((p) => String(p.id) === projectId) && <option value={projectId}>{projects ? "Unavailable project" : projectsError ? "Selected project" : "Loading…"}</option>}
            </select>
            <select aria-label="Suggestion type" value={type} onChange={(e) => filter({ type: e.target.value })}>
              <option value="">All types</option>
              {SUGGESTION_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
            </select>
            {tab !== "pending" && (
              <select aria-label="Status" value={status} onChange={(e) => filter({ status: e.target.value })}>
                <option value="">Any status</option>
                {SUGGESTION_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
              </select>
            )}
            {(projectId || type || status) && <button type="button" className="ga-btn ga-btn-ghost gx-chip-btn" onClick={() => filter({ project: "", type: "", status: "" })}>Clear filters</button>}
          </div>
        )}
        <div className="gx-tab-panel" key={tab}>
          {tab === "overview" && <Overview admin={admin} onOpen={choose} summary={summaryData?.summary ?? null} error={summaryError} />}
          {tab === "unassigned" && <MyInbox />}
          {listTab && <SuggestionList view={tab as SuggestionView} projectId={projectId || undefined} type={type || undefined} status={status || undefined} showProject page={page} onPage={(p) => setUrlParams({ page: p === 1 ? null : p }, "push")} />}
        </div>
      </>}
    </section>
  );
}

/* ───────────── overview ───────────── */

function Overview({ admin, onOpen, summary: s, error }: { admin: boolean; onOpen: (t: Tab) => void; summary: Summary | null; error: string }) {
  const { data: all } = useApi<{ counts: Record<string, number> }>("/api/admin/intelligence/suggestions?view=all&limit=1");
  const counts = all?.counts ?? {};
  const tiles: { tab: Tab; label: string; value: number; Icon: typeof Sparkles; tone: string }[] = s ? [
    { tab: "pending", label: "Pending review", value: s.pending, Icon: ListChecks, tone: "amber" },
    { tab: "pending", label: "High priority or risk", value: s.high, Icon: TriangleAlert, tone: "red" },
    { tab: "risks", label: "Risks and blockers", value: s.risks, Icon: ShieldAlert, tone: "violet" },
    { tab: "follow_ups", label: "Follow-ups", value: s.followups, Icon: Flag, tone: "blue" },
    { tab: "unassigned", label: "Your unassigned mail", value: s.unassignedMine, Icon: Inbox, tone: "green" },
  ] : [];
  return (
    <div className="ga-stack">
      <ErrorNote message={error} />
      {!s ? (error ? null : <Rows count={2} tall />) : (
        <div className="gi-tiles">
          {tiles.map((t, i) => (
            <button type="button" key={t.label} className={`gi-tile gi-tile-${t.tone} gx-glass gx-rise`} style={rise(i)} onClick={() => onOpen(t.tab)}>
              <t.Icon size={18} aria-hidden="true" /><span>{t.label}</span><strong><CountUp value={t.value} /></strong>
            </button>
          ))}
        </div>
      )}
      {Object.keys(counts).length > 0 && (
        <section className="gx-card gx-glass gx-rise" style={rise(5)}>
          <header className="gx-card-head"><span className="gx-card-icon"><Activity size={16} /></span><h2>All suggestions by status</h2></header>
          <span className="gi-tags">{Object.entries(counts).map(([k, n]) => <Tag key={k} tone={toneOf(k)}>{label(k)} · {n}</Tag>)}</span>
        </section>
      )}
      <section className="gx-card gx-glass gx-rise gi-how" style={rise(6)}>
        <header className="gx-card-head"><span className="gx-card-icon"><Sparkles size={16} /></span><h2>How it works</h2></header>
        <ol>
          <li>Each member connects their own Gmail in <Link href="/admin/settings/email">Email settings</Link> and chooses what may sync. Nobody else can read their mailbox.</li>
          <li>Synced threads are matched to projects. You confirm the match and decide whether to share a thread with the project team.</li>
          <li>Shared threads may be analysed. The AI drafts suggestions with quoted evidence; people with edit access approve, edit, or reject them.</li>
        </ol>
      </section>
      {admin && <HealthPanel />}
    </div>
  );
}

/** What AI spend without a project was for (ai_usage_record.purpose). Analyses land here once their project is deleted. */
const PURPOSES: Record<string, string> = {
  "email:brief": "Email summaries", "email:draft": "Email reply drafts", "website:draft": "Website reply drafts",
  "project_plan:extract": "Reading long project plans", "project_plan:generate": "Preparing project plans", "project_plan:review": "Correcting project plans",
  "analysis:fast": "Analyses of deleted projects", "analysis:reasoning": "Deeper analyses of deleted projects",
};

function Meter({ label: text, value, budget }: { label: string; value: number; budget: number }) {
  const pct = budget > 0 ? Math.min(100, Math.round((100 * value) / budget)) : 0;
  return (
    <div className="gi-meter">
      <span className="gi-meter-top"><span>{text}</span><strong>{usd(value)} <small className="ga-muted">of {usd(budget)}</small></strong></span>
      <span className={`gx-bar ${pct >= 90 ? "gi-bar-hot" : "gx-bar-green"}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${text}: ${pct}% of budget`}><span style={{ ["--w" as string]: `${pct}%` }} /></span>
    </div>
  );
}

/** Admins only: connection health (no mail, no addresses), queue, spend vs budget and suggestion quality. */
function HealthPanel() {
  const { data, error, loading, status } = useApi<Health>("/api/admin/intelligence/health");
  if (status === 403) return null;
  if (!data) return loading ? <Rows count={2} tall /> : <ErrorNote message={error} />;
  const byKind = data.jobs.reduce<Record<string, Record<string, number>>>((acc, j) => { (acc[j.kind] ??= {})[j.status] = j.n; return acc; }, {});
  const rate = data.metrics.acceptanceRate;
  return (
    <>
      <h2 className="gi-subhead">Integration health <small className="ga-muted">admins only · no email content</small></h2>
      <section className="gx-card gx-glass gx-rise">
        <header className="gx-card-head"><span className="gx-card-icon"><PlugZap size={16} /></span><h2>Features</h2></header>
        <span className="gi-tags">{Object.entries(FLAG_NAMES).filter(([k]) => k in data.flags).map(([k, name]) => <Tag key={k} tone={data.flags[k] ? "green" : "muted"}>{name}: {data.flags[k] ? "on" : "off"}</Tag>)}</span>
      </section>
      <div className="gx-row-2">
        <section className="gx-card gx-glass gx-rise">
          <header className="gx-card-head"><span className="gx-card-icon"><CircleDollarSign size={16} /></span><h2>AI spend</h2><span className="ga-small ga-muted gx-push">{data.usage.calls} calls this month</span></header>
          <Meter label="Today" value={data.usage.todayUsd} budget={data.usage.dailyBudgetUsd} />
          <Meter label="This month" value={data.usage.monthUsd} budget={data.usage.monthlyBudgetUsd} />
          {data.usage.reservedUsd === null && <p className="ga-error ga-small" role="alert">AI calls are stopped: a database table is missing. Run <code>npm run db:migrate</code>.</p>}
          {!!data.usage.reservedUsd && <p className="ga-small ga-muted">{usd(data.usage.reservedUsd)} more is held for calls running now.</p>}
          {data.unpricedModels.length > 0 && <p className="ga-error ga-small">No known price for {data.unpricedModels.join(", ")}: counted at the highest rate. Set ANTHROPIC_PRICE_… for the real one.</p>}
          {data.usage.calls > 0 && (
            <details className="gi-disclose" open><summary>Where this month&apos;s spend went</summary>
              <ul className="gi-kv">
                {data.costs.map((c) => <li key={c.projectId}><Link href={`/admin/projects/${c.projectId}?tab=intelligence`}>{c.title}</Link><span>{usd(c.usd)} · {c.calls} calls</span></li>)}
                {data.unassociated.byPurpose.map((p) => <li key={p.purpose}><span>{PURPOSES[p.purpose] ?? p.purpose} <small className="ga-muted">not tied to a project</small></span><span>{usd(p.usd)} · {p.calls} calls</span></li>)}
                <li><strong>Total this month</strong><strong>{usd(data.usage.monthUsd)} · {data.usage.calls} calls</strong></li>
              </ul>
            </details>
          )}
        </section>
        <section className="gx-card gx-glass gx-rise">
          <header className="gx-card-head"><span className="gx-card-icon"><Gauge size={16} /></span><h2>Suggestion quality</h2><span className="ga-small ga-muted gx-push">last 90 days</span></header>
          <div className="gi-quality">
            <Ring value={rate == null ? null : Math.round(rate * 100)} size={84} stroke={8} label={rate == null ? "No decided suggestions yet" : `${Math.round(rate * 100)}% of decided suggestions were applied`} />
            <div>
              <p className="ga-small">{rate == null ? "No decisions yet." : "Applied, out of everything decided."}</p>
              {data.metrics.feedback.length > 0 && <span className="gi-tags">{data.metrics.feedback.map((f) => <Tag key={f.feedback} tone={f.feedback === "USEFUL" ? "green" : "muted"}>{label(f.feedback)} · {f.n}</Tag>)}</span>}
            </div>
          </div>
          {Object.keys(data.analyses).length > 0 && <p className="ga-small ga-muted">Analyses, last 7 days: {Object.entries(data.analyses).map(([k, n]) => `${n} ${label(k)}`).join(" · ")}</p>}
        </section>
      </div>
      <section className="gx-card gx-glass gx-rise">
        <header className="gx-card-head"><span className="gx-card-icon"><Mail size={16} /></span><h2>Mailbox connections</h2><span className="gx-count-pill gx-push">{data.connections.length}</span></header>
        {data.connections.length ? (
          <div className="gi-table" role="table" aria-label="Mailbox connections">
            <div className="gi-tr gi-th" role="row"><span role="columnheader">Member</span><span role="columnheader">Status</span><span role="columnheader">Last sync</span><span role="columnheader">Failures</span><span role="columnheader">Import</span></div>
            {data.connections.map((c, i) => (
              <div className="gi-tr" role="row" key={`${c.member}-${i}`}>
                <span role="cell"><strong>{c.member}</strong>{c.last_error && <small className="ga-error">{c.last_error}</small>}</span>
                <span role="cell"><Tag tone={toneOf(c.status)}>{label(c.status)}</Tag></span>
                <span role="cell" title={when(c.last_sync_at)}>{ago(c.last_sync_at)}</span>
                <span role="cell">{c.consecutive_failures ?? 0}</span>
                <span role="cell">{c.backfill_status ? label(c.backfill_status) : "—"}</span>
              </div>
            ))}
          </div>
        ) : <p className="gx-empty-line">No member has connected Gmail yet.</p>}
      </section>
      <section className="gx-card gx-glass gx-rise">
        <header className="gx-card-head"><span className="gx-card-icon"><Activity size={16} /></span><h2>Job queue</h2><span className="ga-small ga-muted gx-push">last 7 days</span></header>
        {Object.keys(byKind).length ? (
          <ul className="gi-kv">{Object.entries(byKind).map(([kind, st]) => <li key={kind}><span>{label(kind)}</span><span className="gi-tags">{Object.entries(st).map(([k, n]) => <Tag key={k} tone={toneOf(k)}>{label(k)} · {n}</Tag>)}</span></li>)}</ul>
        ) : <p className="gx-empty-line">No jobs in the last 7 days.</p>}
      </section>
    </>
  );
}

/* ───────────── my unassigned mail ───────────── */

const MODES: { id: InboxMode; label: string }[] = [{ id: "NEEDS", label: "Needs a decision" }, { id: "ASSIGNED", label: "Assigned" }, { id: "IGNORED", label: "Ignored" }, { id: "ALL", label: "All" }];

/** Personal rule so future mail like this is matched to a project (only affects the member's own mail). */
function RuleForm({ onDone }: { onDone: (msg: string) => void }) {
  const { projects } = useProjectOptions();
  const [error, setError] = useState("");
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    try {
      await call(`/api/admin/intelligence/projects/${f.get("projectId")}/matching`, send("POST", { kind: f.get("kind"), value: f.get("value"), personal: true, autoShare: false }));
      form.reset(); setError(""); onDone("Rule added. Future mail that matches it is suggested for that project.");
    } catch (err) { setError((err as Error).message); }
  };
  return (
    <form className="gi-mini-form" onSubmit={submit}>
      <select name="projectId" aria-label="Project" required defaultValue=""><option value="" disabled>Project…</option>{projects?.map((p) => <option key={p.id} value={String(p.id)}>{p.title}</option>)}</select>
      <select name="kind" aria-label="Rule type" defaultValue="KEYWORD"><option value="REFERENCE">Reference</option><option value="KEYWORD">Keyword</option><option value="ALIAS">Alias</option><option value="LABEL">Gmail label</option></select>
      <input name="value" aria-label="Rule value" placeholder="e.g. a project code in the subject" required minLength={3} maxLength={120} />
      <button className="ga-btn ga-btn-ghost">Create rule</button>
      <ErrorNote message={error} />
    </form>
  );
}

function InboxRow({ t, onOpen, onDone }: { t: InboxThread; onOpen: () => void; onDone: (msg: string) => void }) {
  const [panel, setPanel] = useState<"" | "assign" | "ignore" | "rule">("");
  const top = t.links.find((l) => l.status === "SUGGESTED");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirm = async (share: boolean) => {
    if (!top) return;
    setBusy(true); setError("");
    try { await call(`/api/admin/intelligence/threads/${t.id}`, send("POST", { action: "assign", projectIds: [top.projectId], share })); onDone(share ? `Assigned to ${top.projectTitle} and shared.` : `Assigned to ${top.projectTitle}, private to you.`); }
    catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  const close = (msg: string) => { setPanel(""); onDone(msg); };
  return (
    <li className="gi-inbox-row">
      <div className="gi-inbox-main">
        <button type="button" className="gi-thread-title" onClick={onOpen}><strong>{t.subject || "(no subject)"}</strong></button>
        <span className="gi-tags"><Tag tone={toneOf(t.match_state)}>{label(t.match_state)}</Tag><span className="ga-small ga-muted">{t.message_count} msg · {ago(t.last_message_at)}</span></span>
        {t.snippet && <p className="ga-small ga-muted gi-snippet">{t.snippet}</p>}
        {!!t.participants?.length && <p className="ga-small ga-muted gi-snippet">{t.participants.slice(0, 4).join(", ")}{t.participants.length > 4 ? ` +${t.participants.length - 4}` : ""}</p>}
        {t.links.length > 0 && (
          <ul className="gi-matches" aria-label="Possible projects">
            {t.links.map((l) => (
              <li key={l.projectId}>
                <span className="gi-score" aria-label={`Match score ${l.score} of 100`}><span style={{ ["--w" as string]: `${l.score}%` }} /></span>
                <strong>{l.projectTitle}</strong> <Tag tone={toneOf(l.status)}>{label(l.status)}</Tag>{l.shared && <Tag tone="green">shared</Tag>}<span className="ga-small ga-muted">{l.score}/100</span>
                {!!l.reasons?.length && <small className="ga-muted gi-reasons">{l.reasons.map(reasonText).join(" · ")}</small>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="gi-inbox-actions">
        {top && t.match_state !== "ASSIGNED" && <>
          <button type="button" className="ga-btn ga-btn-primary gx-chip-btn" disabled={busy} onClick={() => confirm(false)}>Confirm {top.projectTitle}</button>
          <button type="button" className="ga-btn ga-btn-ghost gx-chip-btn" disabled={busy} onClick={() => confirm(true)}>Confirm and share</button>
        </>}
        <button type="button" className="ga-btn ga-btn-ghost gx-chip-btn" aria-expanded={panel === "assign"} onClick={() => setPanel(panel === "assign" ? "" : "assign")}>Assign…</button>
        {t.match_state !== "IGNORED" && <button type="button" className="ga-btn ga-btn-ghost gx-chip-btn" aria-expanded={panel === "ignore"} onClick={() => setPanel(panel === "ignore" ? "" : "ignore")}>Ignore…</button>}
        <button type="button" className="ga-btn ga-btn-ghost gx-chip-btn" aria-expanded={panel === "rule"} onClick={() => setPanel(panel === "rule" ? "" : "rule")}>Create rule…</button>
      </div>
      <ErrorNote message={error} />
      {panel === "assign" && <div className="gi-inbox-panel"><AssignForm threadId={t.id} preselect={top ? [top.projectId] : []} onDone={close} /></div>}
      {panel === "ignore" && <div className="gi-inbox-panel"><IgnoreForm threadId={t.id} onDone={close} /></div>}
      {panel === "rule" && <div className="gi-inbox-panel"><RuleForm onDone={close} /></div>}
    </li>
  );
}

/** The signed-in member's own synced threads that still need a project decision. Never anyone else's mail. */
function MyInbox() {
  const { show: mode, page } = readFilters(useSearchParams());
  const [thread, setThread] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const { data, error, loading, off, reload } = useApi<{ threads: InboxThread[]; total: number; pageSize: number; thresholds?: { auto: number; suggest: number } }>(`/api/admin/intelligence/inbox?state=${mode}&page=${page}`);
  const { data: gmail } = useApi<{ connection: { status: string } | null }>("/api/admin/intelligence/gmail");
  const done = useCallback((msg: string) => { setNote(msg); reload(); }, [reload]);
  if (off) return <NotEnabled />;
  const threads = data?.threads ?? [], pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const goPage = (p: number) => setUrlParams({ page: p === 1 ? null : p }, "push");
  const noMailbox = gmail && !gmail.connection;
  return (
    <div className="ga-stack">
      <div className="ga-tabs" role="group" aria-label="Show threads">
        {MODES.map((m) => <button type="button" key={m.id} className={`ga-tab ${mode === m.id ? "is-on" : ""}`} aria-pressed={mode === m.id} onClick={() => { setNote(""); setUrlParams(filterChange({ show: m.id === "NEEDS" ? "" : m.id })); }}>{m.label}</button>)}
      </div>
      <p className="ga-small ga-muted gi-lead">
        Only your own synced mail is listed here.
        {data?.thresholds && <> Matches scoring {data.thresholds.suggest}+ are suggested to you; only {data.thresholds.auto}+ with a sharing rule you created are assigned automatically.</>}
      </p>
      <OkNote message={note} />
      <ErrorNote message={error} />
      {!data && loading && <Rows count={3} tall />}
      {data && !threads.length && !loading && page === 1 && (noMailbox
        ? <Empty icon={<MailQuestion size={26} aria-hidden="true" />}>You haven&apos;t connected Gmail. <Link href="/admin/settings/email">Connect it in Email settings</Link> to match your project mail.</Empty>
        : <Empty icon={<Inbox size={26} aria-hidden="true" />}>{mode === "NEEDS" ? "Nothing needs a decision. New matching mail shows up here." : "No threads here."}</Empty>)}
      {threads.length > 0 && <ul className="gi-inbox" aria-busy={loading}>{threads.map((t) => <InboxRow key={t.id} t={t} onOpen={() => setThread(t.id)} onDone={done} />)}</ul>}
      {data && (pages > 1 || page > 1) && (
        <nav className="ga-pager" aria-label="Pages">
          <button type="button" className="ga-btn ga-btn-ghost" disabled={page <= 1} onClick={() => goPage(Math.min(page - 1, pages))}><ChevronLeft size={15} />Newer</button>
          <span className="ga-muted">Page {page} of {pages} · {data.total} threads</span>
          <button type="button" className="ga-btn ga-btn-ghost" disabled={page >= pages} onClick={() => goPage(page + 1)}>Older<ChevronRight size={15} /></button>
        </nav>
      )}
      <ThreadDrawer threadId={thread} onClose={() => setThread(null)} onChanged={reload} />
    </div>
  );
}
