"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import type { AppUser } from "@/lib/permissions";
import { ProjectFinancePanel } from "@/components/admin/project-finance-panel";
import { majorToMinor } from "@/lib/money-input";
import {
  Activity, AlarmClock, ArrowUpRight, BriefcaseBusiness, CalendarClock, CheckCircle2, CircleDollarSign, Clock3, Flag,
  FolderKanban, LayoutGrid, List, ListTodo, Plus, Repeat, Search, TrendingUp, TriangleAlert, Wallet,
} from "lucide-react";
import { ProjectIcon, ProjectIconPicker } from "@/components/admin/project-icon";
import { TaskBoard, type BoardTask } from "@/components/admin/task-board";
import { CountUp, Ring, Sparkline, rise } from "@/components/admin/motion";
import { dueLabel, formatDate, humanize } from "@/lib/format";
import { PROJECTS_FIRST_QUERY } from "@/lib/admin-queries";

type Project = { id: number; title: string; slug: string; icon: string; client_name: string; description: string; status: string; priority: string; due_date: string | null; staging_url: string | null; production_url: string | null; progress: number | null; task_count: number; done_count?: number; team: { id: string; name: string }[] };
type Detail = { project: Project; members: { id: string; name: string; email: string; can_view_finance: boolean; can_edit: boolean }[]; tasks: BoardTask[]; milestones: { id: number; title: string; task_count: number; done_count: number }[]; activity: { id: number; action: string; actor_name: string | null; created_at: string }[] };
type Comment = { id: string; body: string; author_name: string; author_id: string; created_at: string; deleted_at: string | null; mentions: string[]; attachments: { id: string; name: string }[] };
type Document = { id: string; original_name: string; byte_size: string; description: string | null; created_at: string; assignments: { userId: string; name: string; acknowledgedAt: string | null }[] };
type Tab = "overview" | "tasks" | "discussion" | "documents" | "financials" | "activity";
type TaskItem = { id: number; project_id: number; title: string; due_at: string | null; project_title: string };
type Dashboard = {
  projects: Project[]; total: number;
  summary: { total: number; active: number; completed: number; overdue: number; overall_progress: number; byStatus?: Record<string, number> };
  dueTasks: TaskItem[]; myTasks: TaskItem[];
  nextMilestones: { id: number; project_id: number; title: string; due_date: string | null; project_title: string }[];
  recentActivity: { id: number; project_id: number; action: string; created_at: string; project_title: string; actor_name?: string | null }[];
  activityByDay?: { day: string; count: number }[];
};
type Money = Record<string, string | number> & { currency: string };
type Finance = { rows: (Money & { project_id: number; title: string; client_name: string })[]; totalsByCurrency: Money[]; monthlyTrend: { currency: string; billing_month: string; collected_minor: string }[]; collectedInRangeByCurrency: { currency: string; collected_minor: string }[]; overdueByCurrency: { currency: string; overdue_minor: string }[] };

const STATUSES = ["PLANNED", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"];

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { cache: "no-store", ...init });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed.");
  return data as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const money = (value: unknown, currency = "EGP") => { const minor = BigInt(String(value ?? 0)); const abs = minor < BigInt(0) ? -minor : minor; return `${minor < BigInt(0) ? "−" : ""}${(abs / BigInt(100)).toLocaleString("en-US")}.${String(abs % BigInt(100)).padStart(2, "0")} ${currency}`; };
const major = (value: unknown) => Number(BigInt(String(value ?? 0))) / 100;
const moneyFmt = (currency: string) => (n: number) => `${Math.round(n).toLocaleString("en-US")} ${currency}`;
const canFinance = (user: AppUser) => ["OWNER", "ADMIN", "FINANCE"].includes(user.role);
const canCreate = (user: AppUser) => ["OWNER", "ADMIN", "PROJECT_MANAGER"].includes(user.role);
const site = (url: string | null, label: string) => url ? <a className="ga-btn ga-btn-ghost gx-chip-btn" href={url} target="_blank" rel="noopener noreferrer">{label}<ArrowUpRight size={13} /></a> : <span className="ga-muted ga-small">{label} unavailable</span>;
const initials = (name: string) => name.split(/\s+/).map((word) => word[0]).slice(0, 2).join("").toUpperCase();
const statusLabel = (s: string) => s.replaceAll("_", " ").toLowerCase();

/**
 * Loads JSON from an API route. With `initial` (rendered on the server for this same path) the first
 * fetch is skipped; later path changes refetch while the previous data stays on screen.
 */
function useLoad<T>(path: string, initial?: T) {
  const [data, setData] = useState<T | null>(initial ?? null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(initial === undefined);
  const loaded = useRef<string | null>(initial === undefined ? null : path);
  const reload = useCallback(() => { setLoading(true); api<T>(path).then((v) => { setData(v); setError(""); }).catch((err) => setError(err.message)).finally(() => setLoading(false)); }, [path]);
  useEffect(() => {
    if (loaded.current === path) return;
    loaded.current = path;
    let active = true;
    queueMicrotask(() => { if (active) { setLoading(true); setError(""); } });
    api<T>(path).then((value) => { if (active) setData(value); }).catch((err) => { if (active) setError(err.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path]);
  return { data, error, loading, reload };
}

function Head({ title, description, action, eyebrow = "Gameplan workspace" }: { title: ReactNode; description?: ReactNode; action?: ReactNode; eyebrow?: ReactNode }) {
  return <header className="ga-head gx-rise"><div><p className="ga-label">{eyebrow}</p><h1>{title}</h1>{description && <p className="ga-muted">{description}</p>}</div>{action}</header>;
}
function ErrorLine({ message }: { message: string }) { return message ? <p role="alert" className="ga-error">{message}</p> : null; }
function Status({ value }: { value: string }) { return <span className={`gx-status gx-status-${value.toLowerCase()}`}>{statusLabel(value)}</span>; }
function Due({ value }: { value: string | null }) { const d = dueLabel(value); return <span className={`gx-due gx-due-${d.tone}`} suppressHydrationWarning>{d.text}</span>; }
function Team({ team }: { team: { id: string; name: string }[] }) {
  return <span className="gx-team">{team.slice(0, 4).map((m) => <span className="gp-avatar" title={m.name} key={m.id}>{initials(m.name)}</span>)}{team.length > 4 && <span className="gp-avatar gx-more">+{team.length - 4}</span>}</span>;
}
function Bar({ value, tone = "amber" }: { value: number; tone?: string }) {
  return <span className={`gx-bar gx-bar-${tone}`}><span style={{ ["--w" as string]: `${Math.max(0, Math.min(100, value))}%` }} /></span>;
}

function ProjectRows({ projects }: { projects: Project[] }) {
  if (!projects.length) return <div className="ga-empty gx-rise"><FolderKanban size={28} /><p>No projects found.</p></div>;
  return (
    <div className="gp-list">
      {projects.map((p, i) => (
        <article className="gp-row gx-project-row gx-rise" style={rise(i)} key={p.id}>
          <span className="gp-project-icon gx-icon-sm"><ProjectIcon icon={p.icon} /></span>
          <div className="gx-row-main"><Link href={`/admin/projects/${p.id}`}><strong>{p.title}</strong></Link><small>{p.client_name} · {p.slug}</small></div>
          <Status value={p.status} />
          <div className="gx-row-progress"><span>{p.progress == null ? "No tasks yet" : `${p.progress}%`}</span><Bar value={p.progress ?? 0} /></div>
          <span className="gx-row-due"><span className="ga-muted ga-small">{formatDate(p.due_date)}</span>{p.due_date && p.status !== "COMPLETED" && p.status !== "CANCELLED" && <Due value={p.due_date} />}</span>
          <Team team={p.team} />
          <span className="gp-chips gx-row-links">{p.staging_url && site(p.staging_url, "Staging")}{p.production_url && site(p.production_url, "Live")}</span>
        </article>
      ))}
    </div>
  );
}

function ProjectCards({ projects }: { projects: Project[] }) {
  if (!projects.length) return <div className="ga-empty gx-rise"><FolderKanban size={28} /><p>No projects found.</p></div>;
  return (
    <div className="gp-project-grid">
      {projects.map((p, i) => (
        <article className="gp-project-tile gx-glass gx-rise gx-shine" style={rise(i)} key={p.id}>
          <div className="gp-project-tile-top"><span className="gp-project-icon"><ProjectIcon icon={p.icon} /></span><Status value={p.status} /></div>
          <div className="gx-tile-body">
            <div className="gp-project-tile-main"><Link href={`/admin/projects/${p.id}`} className="gp-project-tile-title">{p.title}</Link><p>{p.client_name}</p></div>
            <Ring value={p.progress} size={58} label={`${p.title} progress`} />
          </div>
          <div className="gp-project-tile-progress"><span><span>{p.task_count} tasks</span>{p.done_count != null && <span>{p.done_count} done</span>}</span></div>
          <div className="gp-project-tile-footer"><span className="gx-tile-due"><CalendarClock size={13} />{formatDate(p.due_date)}</span><Team team={p.team} /></div>
          <div className="gp-project-tile-links"><Link href={`/admin/projects/${p.id}`}>Open project <ArrowUpRight size={14} /></Link>{p.staging_url && site(p.staging_url, "Staging")}{p.production_url && site(p.production_url, "Live")}</div>
        </article>
      ))}
    </div>
  );
}

/* ───────────────────────── dashboard ───────────────────────── */

function Kpi({ icon, label, value, note, tone = "", i = 0, children }: { icon: ReactNode; label: string; value?: number; note?: ReactNode; tone?: string; i?: number; children?: ReactNode }) {
  return (
    <article className={`gx-kpi gx-glass gx-rise ${tone}`} style={rise(i)}>
      <span className="gx-kpi-icon">{icon}</span>
      <span className="gx-kpi-label">{label}</span>
      {children ?? <strong className="gx-kpi-value"><CountUp value={value ?? 0} /></strong>}
      {note && <small>{note}</small>}
    </article>
  );
}

function ListCard({ title, icon, empty, children, i = 0, count }: { title: string; icon: ReactNode; empty: string; children: ReactNode[]; i?: number; count?: number }) {
  return (
    <section className="gx-card gx-glass gx-rise" style={rise(i)}>
      <header className="gx-card-head"><span className="gx-card-icon">{icon}</span><h2>{title}</h2>{count != null && count > 0 && <span className="ga-count">{count}</span>}</header>
      {children.length ? <ul className="gx-list">{children}</ul> : <p className="gx-empty-line">{empty}</p>}
    </section>
  );
}

const STATUS_TONES: Record<string, string> = { PLANNED: "planned", ACTIVE: "active", ON_HOLD: "on_hold", COMPLETED: "completed", CANCELLED: "cancelled" };

export function DashboardPanel({ user, initial, finance }: { user: AppUser; initial?: Dashboard; finance?: Money[] | null }) {
  const { data, error } = useLoad<Dashboard>("/api/admin/dashboard", initial);
  const s = data?.summary;
  const byStatus = s?.byStatus ?? {};
  const statusTotal = Object.values(byStatus).reduce((a, b) => a + b, 0);
  const activity = data?.activityByDay ?? [];
  const activityTotal = activity.reduce((a, b) => a + b.count, 0);
  const firstName = user.name.split(/\s+/)[0] || user.name;
  return (
    <section className="ga-pad gx-page">
      <Head eyebrow={<span suppressHydrationWarning>{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</span>} title={<>Welcome back, <span className="gx-grad">{firstName}</span></>} description="Projects, deadlines and the latest movement across your workspace."
        action={canCreate(user) ? <Link className="ga-btn ga-btn-primary gx-glow" href="/admin/projects/new"><Plus size={15} />New project</Link> : undefined} />
      <ErrorLine message={error} />
      {!data ? null : <>
        <div className="gx-kpis">
          <Kpi i={0} icon={<BriefcaseBusiness size={18} />} label="Projects" value={s?.total} note="Accessible, not archived" />
          <Kpi i={1} icon={<Activity size={18} />} label="Active" value={s?.active} tone="gx-tone-blue" note={`${byStatus.PLANNED ?? 0} planned · ${byStatus.ON_HOLD ?? 0} on hold`} />
          <Kpi i={2} icon={<CheckCircle2 size={18} />} label="Completed" value={s?.completed} tone="gx-tone-green" />
          <Kpi i={3} icon={<TriangleAlert size={18} />} label="Overdue" value={s?.overdue} tone={s?.overdue ? "gx-tone-red" : ""} note={s?.overdue ? "Past due date, still open" : "Nothing late"} />
          <Kpi i={4} icon={<TrendingUp size={18} />} label="Average progress" tone="gx-kpi-ring" note="No-task projects count as 0">
            <Ring value={s?.total ? s.overall_progress : null} size={76} stroke={7} />
          </Kpi>
        </div>

        <div className="gx-grid-2">
          <section className="gx-card gx-glass gx-rise" style={rise(5)}>
            <header className="gx-card-head"><span className="gx-card-icon"><FolderKanban size={16} /></span><h2>Portfolio status</h2></header>
            {statusTotal ? <>
              <div className="gx-stack" role="img" aria-label={STATUSES.map((st) => `${statusLabel(st)} ${byStatus[st] ?? 0}`).join(", ")}>
                {STATUSES.filter((st) => byStatus[st]).map((st, i) => <span key={st} className={`gx-stack-${STATUS_TONES[st]}`} style={{ flexGrow: byStatus[st], ...rise(i) }} />)}
              </div>
              <ul className="gx-legend">{STATUSES.map((st) => <li key={st}><i className={`gx-dot gx-stack-${STATUS_TONES[st]}`} />{statusLabel(st)}<strong>{byStatus[st] ?? 0}</strong></li>)}</ul>
            </> : <p className="gx-empty-line">No projects yet.</p>}
          </section>
          <section className="gx-card gx-glass gx-rise" style={rise(6)}>
            <header className="gx-card-head"><span className="gx-card-icon"><Activity size={16} /></span><h2>Activity</h2><span className="ga-muted ga-small gx-push">last 14 days</span></header>
            <div className="gx-spark-wrap"><strong className="gx-big"><CountUp value={activityTotal} /></strong><span className="ga-muted ga-small">updates across projects</span></div>
            <Sparkline values={activity.map((d) => d.count)} label={`Project activity per day, last 14 days: ${activity.map((d) => d.count).join(", ")}`} />
          </section>
        </div>

        {finance && finance.length > 0 && (
          <section className="gx-card gx-glass gx-rise" style={rise(7)}>
            <header className="gx-card-head"><span className="gx-card-icon"><Wallet size={16} /></span><h2>Financial snapshot</h2><Link href="/admin/finance" className="gx-push gx-link">Open finance <ArrowUpRight size={14} /></Link></header>
            <div className="gx-fin-snap">
              {finance.map((t) => {
                const contract = major(t.contract_minor), collected = major(t.collected_minor);
                return (
                  <div key={t.currency} className="gx-fin-cur">
                    <span className="ga-label">{t.currency}</span>
                    <dl>
                      <div><dt>Contracted</dt><dd><CountUp value={contract} format={moneyFmt(t.currency)} /></dd></div>
                      <div><dt>Collected</dt><dd><CountUp value={collected} format={moneyFmt(t.currency)} /></dd></div>
                      <div><dt>MRR</dt><dd><CountUp value={major(t.mrr_minor)} format={moneyFmt(t.currency)} /></dd></div>
                    </dl>
                    <Bar value={contract ? (100 * collected) / contract : 0} tone="green" />
                    <small className="ga-muted">{contract ? `${Math.round((100 * collected) / contract)}% of contract value collected` : "No contract value yet"}</small>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <div className="gx-grid-2">
          <ListCard i={8} title="Due soon" icon={<AlarmClock size={16} />} empty="No tasks due in the next two weeks." count={data.dueTasks.length}>
            {data.dueTasks.map((t) => <li key={t.id}><Link href={`/admin/projects/${t.project_id}?tab=tasks`}><span className="gx-li-main"><strong>{t.title}</strong><small>{t.project_title}</small></span><Due value={t.due_at} /></Link></li>)}
          </ListCard>
          <ListCard i={9} title="Assigned to me" icon={<ListTodo size={16} />} empty="No open tasks assigned to you." count={data.myTasks.length}>
            {data.myTasks.map((t) => <li key={t.id}><Link href={`/admin/projects/${t.project_id}?tab=tasks`}><span className="gx-li-main"><strong>{t.title}</strong><small>{t.project_title}</small></span>{t.due_at ? <Due value={t.due_at} /> : <span className="ga-muted ga-small">No date</span>}</Link></li>)}
          </ListCard>
          <ListCard i={10} title="Next milestones" icon={<Flag size={16} />} empty="No milestones in the next two weeks.">
            {data.nextMilestones.map((m) => <li key={m.id}><Link href={`/admin/projects/${m.project_id}?tab=tasks`}><span className="gx-li-main"><strong>{m.title}</strong><small>{m.project_title}</small></span><span className="ga-small ga-muted">{formatDate(m.due_date)}</span></Link></li>)}
          </ListCard>
          <section className="gx-card gx-glass gx-rise" style={rise(11)}>
            <header className="gx-card-head"><span className="gx-card-icon"><Clock3 size={16} /></span><h2>Recent activity</h2></header>
            {data.recentActivity.length ? (
              <ol className="gx-timeline">
                {data.recentActivity.map((a) => <li key={a.id}><Link href={`/admin/projects/${a.project_id}?tab=activity`}><strong>{humanize(a.action)}</strong><small>{a.project_title}{a.actor_name ? ` · ${a.actor_name}` : ""} · {formatDate(a.created_at)}</small></Link></li>)}
              </ol>
            ) : <p className="gx-empty-line">No project activity yet.</p>}
          </section>
        </div>

        <section className="gx-section gx-rise" style={rise(12)}>
          <header className="gx-section-head"><h2>Recently updated projects</h2><Link href="/admin/projects" className="gx-link">All projects <ArrowUpRight size={14} /></Link></header>
          <ProjectCards projects={data.projects.slice(0, 8)} />
        </section>
      </>}
    </section>
  );
}

/* ───────────────────────── projects ───────────────────────── */

export function ProjectsPanel({ user, initial }: { user: AppUser; initial?: { projects: Project[]; total: number } }) {
  const [search, setSearch] = useState(""); const [debounced, setDebounced] = useState(""); const [status, setStatus] = useState(""); const [sort, setSort] = useState("updated"); const [page, setPage] = useState(1); const [memberId, setMemberId] = useState(""); const [dueFrom, setDueFrom] = useState(""); const [dueTo, setDueTo] = useState(""); const [view, setView] = useState<"list" | "cards">("cards");
  useEffect(() => { const t = window.setTimeout(() => setDebounced(search), 250); return () => window.clearTimeout(t); }, [search]);
  const query = new URLSearchParams({ ...PROJECTS_FIRST_QUERY, search: debounced, status, sort, memberId, dueFrom, dueTo, page: String(page) });
  const { data, error, loading } = useLoad<{ projects: Project[]; total: number }>(`/api/admin/projects?${query}`, initial);
  const pages = Math.max(1, Math.ceil((data?.total || 0) / 20));
  return (
    <section className="ga-pad gx-page">
      <Head title="Projects" description={<><CountUp value={data?.total ?? 0} /> projects · search, track and open your work.</>} action={canCreate(user) ? <Link className="ga-btn ga-btn-primary gx-glow" href="/admin/projects/new"><Plus size={15} />New project</Link> : undefined} />
      <div className="gx-toolbar gx-glass gx-rise" style={rise(1)}>
        <label className="ga-search"><Search size={15} aria-hidden="true" /><input aria-label="Search projects" placeholder="Search project or client" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></label>
        <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}><option value="updated">Recently updated</option><option value="due">Due date</option><option value="title">Title</option><option value="status">Status</option></select>
        <select aria-label="Team filter" value={memberId} onChange={(e) => { setMemberId(e.target.value); setPage(1); }}><option value="">Any teammate</option><option value={user.id}>Assigned to me</option></select>
        <input aria-label="Due from" type="date" value={dueFrom} onChange={(e) => { setDueFrom(e.target.value); setPage(1); }} />
        <input aria-label="Due to" type="date" value={dueTo} onChange={(e) => { setDueTo(e.target.value); setPage(1); }} />
        <div className="gp-view-switch" role="group" aria-label="Project view">
          <button type="button" aria-pressed={view === "cards"} onClick={() => setView("cards")}><LayoutGrid size={16} /> Cards</button>
          <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}><List size={16} /> List</button>
        </div>
      </div>
      <ErrorLine message={error} />
      <div className="gx-results" aria-busy={loading} key={`${view}-${data?.projects.map((p) => p.id).join(",")}`}>
        {!data ? null : view === "list" ? <ProjectRows projects={data.projects} /> : <ProjectCards projects={data.projects} />}
      </div>
      <div className="ga-pager"><span className="ga-muted">{data?.total || 0} projects</span><div className="ga-actions"><button className="ga-btn ga-btn-ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span className="ga-muted">Page {page} of {pages}</span><button className="ga-btn ga-btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></div></div>
    </section>
  );
}

export function NewProjectPanel({ user }: { user: AppUser }) {
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false); const [memberIds, setMemberIds] = useState<string[]>([]); const [createdId, setCreatedId] = useState<number | null>(null);
  const { data } = useLoad<{ members: { id: string; name: string; email: string }[] }>("/api/admin/staff");
  const submit = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setBusy(true); setError(""); const form = new FormData(e.currentTarget); const fields = Object.fromEntries(form.entries()); try { const result = await api<{ id: number }>("/api/admin/projects", json("POST", { ...fields, memberIds })); setCreatedId(result.id); if (canFinance(user) && fields.contractValueMinor) await api(`/api/admin/projects/${result.id}/finance`, json("POST", { action: "contract", valueMinor: majorToMinor(String(fields.contractValueMinor)), currency: fields.currency || "EGP" })); window.location.assign(`/admin/projects/${result.id}`); } catch (err) { setError((err as Error).message); setBusy(false); } };
  if (!canCreate(user)) return <p role="alert">Project creation is not available for this role.</p>;
  return <><Head title="New project" description="Set up your project and its team." /><form className="gp-form" onSubmit={submit}><section className="gx-rise" style={rise(1)}><h2>Basic information</h2><label>Title<input name="title" required maxLength={160} /></label><label>Client<input name="clientName" required maxLength={160} /></label><label>Description<textarea name="description" rows={3} /></label><label>Status<select name="status"><option>PLANNED</option><option>ACTIVE</option><option>ON_HOLD</option></select></label><ProjectIconPicker /></section><section className="gx-rise" style={rise(2)}><h2>Team and schedule</h2><label>Team members<select aria-label="Add team member" value="" onChange={(e) => { if (e.target.value) setMemberIds([...new Set([...memberIds, e.target.value])]); }}><option value="">Select a member</option>{data?.members?.map((m) => <option value={m.id} key={m.id}>{m.name}</option>)}</select></label><div className="gp-chips">{memberIds.map((id) => <button type="button" className="gp-pill" key={id} onClick={() => setMemberIds(memberIds.filter((m) => m !== id))}>{data?.members?.find((m) => m.id === id)?.name || id} ×</button>)}</div><label>Start date<input name="startDate" type="date" /></label><label>Due date<input name="dueDate" type="date" /></label></section><section className="gx-rise" style={rise(3)}><h2>Environments</h2><label>Staging URL<input name="stagingUrl" type="url" placeholder="https://staging.example.com" /></label><label>Production URL<input name="productionUrl" type="url" placeholder="https://example.com" /></label></section>{canFinance(user) && <section className="gx-rise" style={rise(4)}><h2>Finance</h2><label>Contract value (whole currency units)<input name="contractValueMinor" type="text" inputMode="decimal" placeholder="80000.00" /></label><label>Currency<input name="currency" defaultValue="EGP" maxLength={3} pattern="[A-Z]{3}" /></label></section>}<ErrorLine message={error} />{createdId && <Link href={`/admin/projects/${createdId}`} className="ga-btn ga-btn-ghost">Open created project</Link>}<button className="ga-btn ga-btn-primary gx-glow" disabled={busy}>{busy ? "Creating…" : "Create project"}</button></form></>;
}

/* ───────────────────────── one project ───────────────────────── */

const TAB_LABELS: Record<Tab, string> = { overview: "Overview", tasks: "Tasks & Milestones", discussion: "Discussion", documents: "Documents", financials: "Financials", activity: "Activity" };

export function ProjectDetailPanel({ id, user, initial }: { id: string; user: AppUser; initial?: Detail }) {
  const { data, error, loading, reload } = useLoad<Detail>(`/api/admin/projects/${id}`, initial);
  const [tab, setTab] = useState<Tab>("overview");
  const [message, setMessage] = useState("");
  const mutate = async (path: string, method: string, body: unknown) => { setMessage(""); try { await api(path, json(method, body)); reload(); } catch (err) { setMessage((err as Error).message); } };
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab"); if (t && t in TAB_LABELS) queueMicrotask(() => setTab(t as Tab)); }, []);
  if (loading && !data) return null;
  if (!data) return <section className="ga-pad"><ErrorLine message={error || "Project unavailable."} /></section>;
  const p = data.project;
  const projectFinanceAccess = canFinance(user) || (user.role === "PROJECT_MANAGER" && Boolean(data.members.find((m) => m.id === user.id)?.can_view_finance));
  const canEditProject = user.role === "OWNER" || user.role === "ADMIN" || (user.role === "PROJECT_MANAGER" && Boolean(data.members.find((m) => m.id === user.id)?.can_edit));
  const done = data.tasks.filter((t) => t.status === "DONE").length;
  const open = data.tasks.length - done;
  const tabs = (Object.keys(TAB_LABELS) as Tab[]).filter((t) => t !== "financials" || projectFinanceAccess);
  return (
    <section className="ga-pad gx-page">
      <header className="gx-project-hero gx-glass gx-rise">
        <span className="gp-project-icon gx-icon-lg"><ProjectIcon icon={p.icon} /></span>
        <div className="gx-project-hero-main">
          <p className="ga-label"><Link href="/admin/projects" className="gx-crumb">Projects</Link> / {p.slug}</p>
          <h1>{p.title}</h1>
          <p className="ga-muted">{p.client_name} · <Status value={p.status} /> {p.due_date && <> · Due {formatDate(p.due_date)} {p.status !== "COMPLETED" && p.status !== "CANCELLED" && <Due value={p.due_date} />}</>}</p>
          <div className="gp-chips">{p.team.map((m) => <span className="gp-pill gx-member" key={m.id}><span className="gp-avatar">{initials(m.name)}</span>{m.name}{canEditProject && <button type="button" aria-label={`Remove ${m.name}`} className="gp-remove" onClick={async () => { if (confirm(`Remove ${m.name} from project?`)) { try { await api(`/api/admin/projects/${id}/members/${m.id}`, { method: "DELETE" }); reload(); } catch (err) { setMessage((err as Error).message); } } }}>×</button>}</span>)}</div>
        </div>
        <div className="gx-project-hero-side">
          <Ring value={p.progress} size={92} stroke={8} />
          <div className="gx-mini-stats"><span><strong><CountUp value={open} /></strong>open</span><span><strong><CountUp value={done} /></strong>done</span><span><strong><CountUp value={data.milestones.length} /></strong>milestones</span></div>
          <div className="ga-actions">{site(p.staging_url, "Staging")}{site(p.production_url, "Production")}</div>
        </div>
      </header>
      <nav className="gp-tabs gx-segment gx-rise" style={rise(1)} aria-label="Project sections">
        {tabs.map((t) => <button type="button" key={t} className={`ga-tab ${tab === t ? "is-on" : ""}`} aria-pressed={tab === t} onClick={() => setTab(t)}>{TAB_LABELS[t]}</button>)}
      </nav>
      <ErrorLine message={message} />
      <div className="gx-tab-panel" key={tab}>
        {tab === "overview" && <div className="gp-section gx-glass"><p>{p.description || "No description yet."}</p><p className="ga-muted">Due {formatDate(p.due_date)} · {p.task_count} tasks</p>{canEditProject && <form className="gp-inline" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); mutate(`/api/admin/projects/${id}`, "PATCH", { status: f.get("status") }); }}><select name="status" defaultValue={p.status}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select><button className="ga-btn ga-btn-ghost">Update status</button></form>}{canEditProject && <><ProjectEditForm project={p} onSave={(v) => mutate(`/api/admin/projects/${id}`, "PATCH", v)} /><TeamForm id={id} user={user} onDone={reload} /><button type="button" className="ga-btn ga-btn-danger" onClick={async () => { if (confirm("Archive this project?")) { try { await api(`/api/admin/projects/${id}`, { method: "DELETE" }); window.location.assign("/admin/projects"); } catch (err) { setMessage((err as Error).message); } } }}>Archive project</button></>}</div>}
        {tab === "tasks" && <><TaskBoard projectId={id} tasks={data.tasks} members={data.members} milestones={data.milestones} userId={user.id} canEdit={canEditProject} onChange={reload} />{canEditProject && <details className="gp-milestone-admin gx-glass"><summary>Manage milestones</summary>{data.milestones.map((m) => <div className="gx-milestone" key={m.id}><span>{m.title}</span><Bar value={m.task_count ? (100 * m.done_count) / m.task_count : 0} /><small className="ga-muted">{m.done_count}/{m.task_count} tasks</small></div>)}<QuickForm label="Add milestone" fields={["title"]} onSubmit={(v) => mutate("/api/admin/projects/" + id + "/milestones", "POST", v)} /></details>}</>}
        {tab === "discussion" && <Discussion id={id} members={data.members} user={user} />}
        {tab === "documents" && <Documents id={id} members={data.members} user={user} />}
        {tab === "financials" && projectFinanceAccess && <ProjectFinancePanel id={id} readOnly={user.role === "PROJECT_MANAGER"} />}
        {tab === "activity" && <div className="gp-section gx-glass"><ol className="gx-timeline">{data.activity.map((a) => <li key={a.id}><div><strong>{humanize(a.action)}</strong><small>{a.actor_name || "Former member"} · {formatDate(a.created_at)}</small></div></li>)}</ol>{!data.activity.length && <p className="gx-empty-line">No activity yet.</p>}</div>}
      </div>
    </section>
  );
}

function QuickForm({ label, fields, onSubmit }: { label: string; fields: string[]; onSubmit: (v: Record<string, string>) => void }) { return <form className="gp-inline" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); onSubmit(Object.fromEntries(f.entries()) as Record<string, string>); e.currentTarget.reset(); }}>{fields.map((f) => <input key={f} name={f} aria-label={f} placeholder={f[0].toUpperCase() + f.slice(1)} required />)}<button className="ga-btn ga-btn-primary">{label}</button></form>; }

function TeamForm({ id, user, onDone }: { id: string; user: AppUser; onDone: () => void }) {
  const { data } = useLoad<{ members: { id: string; name: string }[] }>("/api/admin/staff");
  const [error, setError] = useState("");
  return <form className="gp-inline" onSubmit={async (e) => { e.preventDefault(); const fields = Object.fromEntries(new FormData(e.currentTarget)); try { await api(`/api/admin/projects/${id}/members`, json("POST", { userId: fields.userId, canEdit: fields.canEdit === "on", ...(user.role === "OWNER" || user.role === "ADMIN" ? { canViewFinance: fields.canViewFinance === "on" } : {}) })); setError(""); onDone(); } catch (err) { setError((err as Error).message); } }}><select name="userId" aria-label="Team member" required><option value="">Add a member</option>{data?.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select><label><input name="canEdit" type="checkbox" /> Project manager edit</label>{(user.role === "OWNER" || user.role === "ADMIN") && <label><input name="canViewFinance" type="checkbox" /> Finance view</label>}<button className="ga-btn ga-btn-primary">Add to team</button><ErrorLine message={error} /></form>;
}

function AssignmentForm({ projectId, documentId, members, onDone }: { projectId: string; documentId: string; members: Detail["members"]; onDone: () => void }) {
  const [error, setError] = useState("");
  return <form className="gp-inline" onSubmit={async (e) => { e.preventDefault(); const form = new FormData(e.currentTarget); try { await api(`/api/admin/projects/${projectId}/documents/${documentId}/assignments`, json("POST", { userIds: form.getAll("userId"), dueAt: form.get("dueAt") || null })); setError(""); onDone(); } catch (err) { setError((err as Error).message); } }}><select name="userId" aria-label="Assign document to members" multiple size={Math.min(4, Math.max(2, members.length))} required>{members.map((m) => <option value={m.id} key={m.id}>{m.name}</option>)}</select><input name="dueAt" aria-label="Assignment due date" type="date" /><button className="ga-btn ga-btn-ghost">Assign</button><ErrorLine message={error} /></form>;
}

function ProjectEditForm({ project, onSave }: { project: Project; onSave: (fields: Record<string, string>) => void }) {
  return <details className="gp-card"><summary>Edit project</summary><form className="gp-form" onSubmit={(e) => { e.preventDefault(); onSave(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>); }}><ProjectIconPicker key={project.icon} defaultValue={project.icon} /><label>Title<input name="title" defaultValue={project.title} required /></label><label>Client<input name="clientName" defaultValue={project.client_name} required /></label><label>Due date<input name="dueDate" type="date" defaultValue={project.due_date?.slice(0, 10) || ""} /></label><label>Staging URL<input name="stagingUrl" type="url" defaultValue={project.staging_url || ""} /></label><label>Production URL<input name="productionUrl" type="url" defaultValue={project.production_url || ""} /></label><button className="ga-btn ga-btn-primary">Save project</button></form></details>;
}

function Discussion({ id, members, user }: { id: string; members: Detail["members"]; user: AppUser }) {
  const { data, error, reload } = useLoad<{ comments: Comment[] }>(`/api/admin/projects/${id}/comments`);
  const [body, setBody] = useState(""); const [mentions, setMentions] = useState<string[]>([]); const [message, setMessage] = useState(""); const [file, setFile] = useState<File | null>(null);
  const mentionMatch = body.match(/@([^@\n]*)$/);
  const submit = async (e: FormEvent) => { e.preventDefault(); let uploadedId: string | null = null; try { if (file) { const form = new FormData(); form.set("file", file); const uploaded = await api<{ id: string }>(`/api/admin/projects/${id}/documents`, { method: "POST", body: form }); uploadedId = uploaded.id; } await api(`/api/admin/projects/${id}/comments`, json("POST", { body, mentionIds: mentions, documentIds: uploadedId ? [uploadedId] : [] })); setBody(""); setMentions([]); setFile(null); reload(); } catch (err) { if (uploadedId) await api(`/api/admin/projects/${id}/documents/${uploadedId}`, { method: "DELETE" }).catch(() => {}); setMessage((err as Error).message); } };
  return <div className="gp-section gx-glass"><h2>Discussion</h2><ErrorLine message={error || message} />{data?.comments?.map((c, i) => <article className="gp-card gx-comment gx-rise" style={rise(i)} id={`comment-${c.id}`} key={c.id}><header><span className="gp-avatar">{initials(c.author_name || "?")}</span><strong>{c.author_name || "Former member"}</strong> <small>{formatDate(c.created_at)}</small></header><p>{c.deleted_at ? "Comment deleted." : c.body}</p>{c.attachments.map((a) => <a key={a.id} href={`/api/admin/projects/${id}/documents/${a.id}`} target="_blank" rel="noopener noreferrer">{a.name}</a>)}{!c.deleted_at && (c.author_id === user.id || canCreate(user)) && <button type="button" className="ga-link-btn ga-link-danger" onClick={async () => { if (confirm("Delete this comment?")) { await api(`/api/admin/projects/${id}/comments/${c.id}`, { method: "DELETE" }); reload(); } }}>Delete</button>}</article>)}<form onSubmit={submit} className="gp-form"><label>New comment<textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} required maxLength={5000} placeholder="Share an update. Type @ to mention a teammate." /></label>{mentionMatch && <label>Mention teammates<select value="" onChange={(e) => { const member = members.find((m) => m.id === e.target.value); if (member) { setMentions([...new Set([...mentions, member.id])]); setBody(body.slice(0, body.length - mentionMatch[0].length) + `@${member.name} `); } }}><option value="">Select teammate</option>{members.filter((m) => m.name.toLowerCase().includes(mentionMatch[1].toLowerCase())).map((m) => <option value={m.id} key={m.id}>{m.name}</option>)}</select></label>}<div className="gp-chips">{mentions.map((m) => <button type="button" className="gp-pill" key={m} onClick={() => setMentions(mentions.filter((id) => id !== m))}>@{members.find((member) => member.id === m)?.name} ×</button>)}</div><label>Attachment<input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.png,.jpg,.jpeg,.webp" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label><button className="ga-btn ga-btn-primary">Post comment</button></form></div>;
}

function Documents({ id, members, user }: { id: string; members: Detail["members"]; user: AppUser }) {
  const { data, error, reload } = useLoad<{ documents: Document[] }>(`/api/admin/projects/${id}/documents`);
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const upload = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setBusy(true); const element = e.currentTarget; const form = new FormData(element); try { await api(`/api/admin/projects/${id}/documents`, { method: "POST", body: form }); element.reset(); reload(); setMessage(""); } catch (err) { setMessage((err as Error).message); } finally { setBusy(false); } };
  return <div className="gp-section gx-glass"><h2>Documents</h2><ErrorLine message={error || message} />{data?.documents.map((d, i) => <article className="gp-card gx-rise" style={rise(i)} key={d.id}><a href={`/api/admin/projects/${id}/documents/${d.id}`} target="_blank" rel="noopener noreferrer">{d.original_name} ↗</a><p className="ga-muted">{d.description || `${Math.round(Number(d.byte_size) / 1024)} KB`} · {formatDate(d.created_at)}</p><small>Assigned: {d.assignments.map((a) => a.name + (a.acknowledgedAt ? " ✓" : "")).join(", ") || "Nobody"}</small><AssignmentForm projectId={id} documentId={d.id} members={members} onDone={reload} />{d.assignments.some((a) => a.userId === user.id && !a.acknowledgedAt) && <button type="button" className="ga-btn ga-btn-ghost" onClick={async () => { try { await api(`/api/admin/projects/${id}/documents/${d.id}/assignments`, { method: "PATCH" }); reload(); } catch (err) { setMessage((err as Error).message); } }}>Acknowledge</button>}</article>)}<form className="gp-inline" onSubmit={upload}><input name="file" type="file" required accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.png,.jpg,.jpeg,.webp" aria-label="Document" /><input name="description" placeholder="Description (optional)" aria-label="Description" /><button className="ga-btn ga-btn-primary" disabled={busy}>Upload</button></form></div>;
}

/* ───────────────────────── finance ───────────────────────── */

function TrendChart({ items, currency }: { items: Finance["monthlyTrend"]; currency: string }) {
  const months = items.filter((m) => m.currency === currency).sort((a, b) => a.billing_month.localeCompare(b.billing_month)).slice(-12);
  if (!months.length) return <p className="gx-empty-line">No payments in this period.</p>;
  const max = Math.max(1, ...months.map((m) => Math.abs(major(m.collected_minor))));
  return (
    <div className="gx-chart" role="img" aria-label={`Collected per month, ${currency}: ${months.map((m) => `${m.billing_month} ${money(m.collected_minor, currency)}`).join("; ")}`}>
      {months.map((m, i) => {
        const v = major(m.collected_minor);
        return (
          <div className="gx-chart-col" key={m.billing_month} title={`${m.billing_month}: ${money(m.collected_minor, currency)}`}>
            <span className="gx-chart-val">{Math.round(v).toLocaleString("en-US")}</span>
            <span className="gx-chart-bar" style={{ ["--h" as string]: `${Math.max(3, (100 * Math.abs(v)) / max)}%`, ...rise(i) }} />
            <span className="gx-chart-label">{new Date(`${m.billing_month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}</span>
          </div>
        );
      })}
    </div>
  );
}

export function FinancePanel({ user, initial }: { user: AppUser; initial?: Finance }) {
  const [search, setSearch] = useState(""); const [debounced, setDebounced] = useState(""); const [status, setStatus] = useState(""); const [currency, setCurrency] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [sort, setSort] = useState("title");
  useEffect(() => { const t = window.setTimeout(() => setDebounced(search), 250); return () => window.clearTimeout(t); }, [search]);
  const query = new URLSearchParams({ search: debounced, status, currency: currency.length === 3 ? currency : "", from, to });
  const { data, error, loading } = useLoad<Finance>(`/api/admin/finance?${query}`, initial);
  if (!canFinance(user)) return <p role="alert">Finance access denied.</p>;
  const rows = [...(data?.rows || [])].sort((a, b) => { if (sort === "title") return String(a.title).localeCompare(String(b.title)); const key = sort === "collected" ? "collected_minor" : "outstanding_minor"; const left = BigInt(String(a[key] || 0)); const right = BigInt(String(b[key] || 0)); return left === right ? 0 : left > right ? -1 : 1; });
  return (
    <section className="ga-pad gx-page">
      <Head title="Finance" description="Contract commitments, charges and collected payments, per currency." action={<a className="ga-btn ga-btn-ghost" href={`/api/admin/finance/export?${query}`}>Download CSV</a>} />
      <div className="gx-toolbar gx-glass gx-rise" style={rise(1)}>
        <label className="ga-search"><Search size={15} aria-hidden="true" /><input aria-label="Search finance projects" placeholder="Search project or client" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        <select aria-label="Project status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
        <input aria-label="Currency" placeholder="Currency (EGP)" value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} className="gx-narrow" />
        <input aria-label="From date" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input aria-label="To date" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <select aria-label="Sort finance projects" value={sort} onChange={(e) => setSort(e.target.value)}><option value="title">Title</option><option value="collected">Collected</option><option value="outstanding">Outstanding</option></select>
      </div>
      <ErrorLine message={error} />
      <div className="gx-results" aria-busy={loading}>
        {data && !data.totalsByCurrency.length && <div className="ga-empty gx-rise"><Wallet size={28} /><p>No financial records yet.</p></div>}
        {data?.totalsByCurrency.map((total, ci) => {
          const cur = String(total.currency);
          const fmt = moneyFmt(cur);
          const overdue = data.overdueByCurrency.find((r) => r.currency === cur)?.overdue_minor;
          const inRange = data.collectedInRangeByCurrency.find((r) => r.currency === cur)?.collected_minor;
          const due = major(total.due_minor), collected = major(total.collected_minor);
          const fees = [["development", "Development"], ["additional", "Additional"], ["bonus", "Bonus"], ["cancellation", "Cancellation"]] as const;
          const feeTotal = fees.reduce((a, [k]) => a + major(total[`${k}_minor`]), 0);
          return (
            <div key={cur} className="gx-currency">
              <h2 className="gx-currency-title gx-rise" style={rise(ci * 8 + 2)}><span className="gx-cur-badge">{cur}</span>totals</h2>
              <div className="gx-kpis gx-kpis-6">
                <Kpi i={ci * 8 + 3} icon={<BriefcaseBusiness size={17} />} label="Contracted"><strong className="gx-kpi-value gx-money"><CountUp value={major(total.contract_minor)} format={fmt} /></strong></Kpi>
                <Kpi i={ci * 8 + 4} icon={<CircleDollarSign size={17} />} label="Collected, all time" tone="gx-tone-green"><strong className="gx-kpi-value gx-money"><CountUp value={collected} format={fmt} /></strong></Kpi>
                <Kpi i={ci * 8 + 5} icon={<CalendarClock size={17} />} label="Due to date"><strong className="gx-kpi-value gx-money"><CountUp value={due} format={fmt} /></strong></Kpi>
                <Kpi i={ci * 8 + 6} icon={<Wallet size={17} />} label="Outstanding" tone="gx-tone-blue"><strong className="gx-kpi-value gx-money"><CountUp value={major(total.outstanding_minor)} format={fmt} /></strong></Kpi>
                <Kpi i={ci * 8 + 7} icon={<TriangleAlert size={17} />} label="Overdue" tone={major(overdue) > 0 ? "gx-tone-red" : ""}><strong className="gx-kpi-value gx-money"><CountUp value={major(overdue)} format={fmt} /></strong></Kpi>
                <Kpi i={ci * 8 + 8} icon={<Repeat size={17} />} label="MRR"><strong className="gx-kpi-value gx-money"><CountUp value={major(total.mrr_minor)} format={fmt} /></strong></Kpi>
              </div>
              <div className="gx-grid-fin">
                <section className="gx-card gx-glass gx-rise" style={rise(ci * 8 + 9)}>
                  <header className="gx-card-head"><span className="gx-card-icon"><TrendingUp size={16} /></span><h2>Collected per month</h2><span className="gx-push ga-small ga-muted">{(from || to) ? "selected period" : "last 12 months with payments"}: {money(inRange, cur)}</span></header>
                  <TrendChart items={data.monthlyTrend} currency={cur} />
                </section>
                <section className="gx-card gx-glass gx-rise gx-collect" style={rise(ci * 8 + 10)}>
                  <header className="gx-card-head"><span className="gx-card-icon"><CircleDollarSign size={16} /></span><h2>Collection</h2></header>
                  <div className="gx-collect-ring"><Ring value={due ? Math.min(100, Math.round((100 * collected) / due)) : null} size={120} stroke={10} label="Collected as a share of the amount due to date" /><p className="ga-muted ga-small">of the amount due to date is collected</p></div>
                  <h3 className="ga-label">Fee schedule</h3>
                  {feeTotal ? <>
                    <div className="gx-stack">{fees.filter(([k]) => major(total[`${k}_minor`]) > 0).map(([k], i) => <span key={k} className={`gx-fee-${k}`} style={{ flexGrow: major(total[`${k}_minor`]), ...rise(i) }} />)}</div>
                    <ul className="gx-legend">{fees.map(([k, label]) => <li key={k}><i className={`gx-dot gx-fee-${k}`} />{label}<strong>{money(total[`${k}_minor`], cur)}</strong></li>)}</ul>
                  </> : <p className="gx-empty-line">No fees yet.</p>}
                </section>
              </div>
            </div>
          );
        })}
        {data && rows.length > 0 && (
          <section className="gx-card gx-glass gx-rise" style={rise(4)}>
            <header className="gx-card-head"><span className="gx-card-icon"><BriefcaseBusiness size={16} /></span><h2>Projects</h2><span className="ga-count">{rows.length}</span></header>
            <div className="gx-fin-table" role="table" aria-label="Projects by collected and outstanding">
              <div className="gx-fin-tr gx-fin-th" role="row"><span role="columnheader">Project</span><span role="columnheader">Contract</span><span role="columnheader">Collected</span><span role="columnheader">Outstanding</span><span role="columnheader">Collected share</span></div>
              {rows.map((r, i) => {
                const c = major(r.collected_minor), o = major(r.outstanding_minor);
                return (
                  <Link role="row" className="gx-fin-tr gx-rise" style={rise(i)} key={String(r.project_id)} href={`/admin/projects/${r.project_id}?tab=financials`}>
                    <span role="cell"><strong>{String(r.title)}</strong><small>{String(r.client_name)}</small></span>
                    <span role="cell">{money(r.contract_minor, String(r.currency))}</span>
                    <span role="cell" className="gx-pos">{money(r.collected_minor, String(r.currency))}</span>
                    <span role="cell" className={o > 0 ? "gx-neg" : ""}>{money(r.outstanding_minor, String(r.currency))}</span>
                    <span role="cell"><Bar value={c + o ? (100 * c) / (c + o) : 0} tone="green" /></span>
                  </Link>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </section>
  );
}

export function NotificationsPanel() {
  const { data, error, reload } = useLoad<{ notifications: { id: string; title: string; href: string; read_at: string | null; created_at: string }[] }>("/api/admin/notifications");
  return <><Head title="Notifications" description="Mentions and assignments." /><ErrorLine message={error} /><div className="gp-list">{data?.notifications?.length ? data.notifications.map((n, i) => <a href={n.href} className={`gp-row gx-rise ${n.read_at ? "" : "gx-unread"}`} style={rise(i)} key={n.id} onClick={() => { api("/api/admin/notifications", json("PATCH", { id: n.id })).then(reload).catch(() => {}); }}><strong>{n.title}</strong><span className="ga-muted">{formatDate(n.created_at)}</span>{!n.read_at && <span className="gp-pill">New</span>}</a>) : data ? <p className="ga-empty">No notifications.</p> : null}</div></>;
}
