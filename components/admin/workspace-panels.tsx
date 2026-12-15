"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import type { AppUser } from "@/lib/permissions";
import { ClientContacts } from "@/components/admin/client-contacts";
import { ProjectFinancePanel } from "@/components/admin/project-finance-panel";
import { majorToMinor } from "@/lib/money-input";
import {
  Activity, ArrowUpRight, BriefcaseBusiness, CalendarClock, CalendarDays, Check, CircleCheck,
  Clock3, Coins, Flag, FolderKanban, FolderOpen, Layers, LayoutGrid, List, Plus, Repeat, Search,
  TrendingUp, TriangleAlert, UsersRound, Wallet, File, FileText, FileSpreadsheet, FileImage, Presentation, Upload, Download, Trash2, UserPlus, Inbox,
} from "lucide-react";
import { ProjectIcon, ProjectIconPicker } from "@/components/admin/project-icon";
import { TaskBoard, type BoardTask } from "@/components/admin/task-board";
import { CountUp, Donut, Ring, Sparkline, rise } from "@/components/admin/motion";
import { Smoke } from "@/components/admin/smoke";
import { dueLabel, formatDate, humanize } from "@/lib/format";
import { PROJECTS_FIRST_QUERY } from "@/lib/admin-queries";
import { useIntelligenceStatus } from "@/components/admin/intelligence/integrations-settings";
import { CommunicationsTab } from "@/components/admin/intelligence/communications-tab";
import { DemoPicker, ProjectDemos, type DemoChoice } from "@/components/admin/project-demos";
import { FolderBar, FolderCards, FolderSelect, PROJECT_DRAG, type FolderFilter, type FolderItem, type Folders } from "@/components/admin/project-folders";

type Filing = { folders: FolderItem[]; onMove: (projectId: number, folderId: number | null) => void };
type Project = { folder_id?: number | null; id: number; title: string; slug: string; icon: string; client_name: string; description: string; status: string; priority: string; due_date: string | null; staging_url: string | null; production_url: string | null; progress: number | null; task_count: number; done_count?: number; team: { id: string; name: string }[] };
type Detail = { project: Project; demo_links: number; members: { id: string; name: string; email: string; can_view_finance: boolean; can_edit: boolean }[]; tasks: BoardTask[]; milestones: { id: number; title: string; task_count: number; done_count: number }[]; activity: { id: number; action: string; actor_name: string | null; created_at: string; metadata?: unknown }[] };
type Comment = { id: string; body: string; author_name: string; author_id: string; from_client?: boolean; created_at: string; deleted_at: string | null; mentions: string[]; attachments: { id: string; name: string }[] };
type Document = { id: string; original_name: string; byte_size: string; description: string | null; created_at: string; uploaded_by: string | null; assignments: { userId: string; name: string; acknowledgedAt: string | null }[] };
type Tab = "overview" | "tasks" | "discussion" | "documents" | "financials" | "activity" | "communications" | "demos";
type TaskItem = { id: number; project_id: number; title: string; due_at: string | null; project_title: string };
type Dashboard = {
  projects: Project[]; total: number;
  summary: { total: number; active: number; completed: number; overdue: number; overall_progress: number; byStatus?: Record<string, number> };
  dueTasks: TaskItem[]; myTasks: TaskItem[];
  nextMilestones: { id: number; project_id: number; title: string; due_date: string | null; project_title: string; task_count?: number; done_count?: number }[];
  recentActivity: { id: number; project_id: number; action: string; created_at: string; project_title: string; actor_name?: string | null }[];
  activityByDay?: { day: string; count: number }[];
};
type Money = Record<string, string | number> & { currency: string };
type Finance = { rows: (Money & { project_id: number; title: string; client_name: string })[]; totalsByCurrency: Money[]; monthlyTrend: { currency: string; billing_month: string; collected_minor: string }[]; collectedInRangeByCurrency: { currency: string; collected_minor: string }[] };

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
  // a reload asked for just before the path changed must not overwrite what the new path loaded
  const reload = useCallback(() => { setLoading(true); api<T>(path).then((v) => { if (loaded.current === path) { setData(v); setError(""); } }).catch((err) => { if (loaded.current === path) setError(err.message); }).finally(() => setLoading(false)); }, [path]);
  useEffect(() => {
    if (loaded.current === path) return;
    loaded.current = path;
    let active = true;
    queueMicrotask(() => { if (active) { setLoading(true); setError(""); } });
    api<T>(path).then((value) => { if (active) setData(value); }).catch((err) => { if (active) setError(err.message); }).finally(() => { if (active) setLoading(false); });
    // forget the path on cleanup, so the effect's second run in dev (StrictMode) loads again instead of dropping the result
    return () => { active = false; if (loaded.current === path) loaded.current = null; };
  }, [path]);
  return { data, error, loading, reload };
}

function Head({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return <header className="ga-head gx-rise"><div><h1>{title}</h1></div>{action}</header>;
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

/** Makes a project card draggable onto a folder (only when the viewer can file projects). */
const dragProps = (p: Project, filing?: Filing) => filing ? { draggable: true, onDragStart: (e: DragEvent<HTMLElement>) => { e.dataTransfer.setData(PROJECT_DRAG, String(p.id)); e.dataTransfer.setData("text/plain", p.title); e.dataTransfer.effectAllowed = "move"; } } : {};

function ProjectRows({ projects, filing }: { projects: Project[]; filing?: Filing }) {
  if (!projects.length) return <div className="ga-empty gx-rise"><FolderKanban size={28} /><p>No projects found.</p></div>;
  return (
    <div className="gp-list">
      {projects.map((p, i) => (
        <article className={`gp-row gx-project-row gx-rise ${filing ? "gx-draggable" : ""}`} style={rise(i)} key={p.id} {...dragProps(p, filing)}>
          <span className="gp-project-icon gx-icon-sm"><ProjectIcon icon={p.icon} /></span>
          <div className="gx-row-main"><Link href={`/admin/projects/${p.id}`}><strong>{p.title}</strong></Link><small>{p.client_name} · {p.slug}</small></div>
          <Status value={p.status} />
          <div className="gx-row-progress"><span>{p.progress == null ? "No tasks yet" : `${p.progress}%`}</span><Bar value={p.progress ?? 0} /></div>
          <span className="gx-row-due"><span className="ga-muted ga-small">{formatDate(p.due_date)}</span>{p.due_date && p.status !== "COMPLETED" && p.status !== "CANCELLED" && <Due value={p.due_date} />}</span>
          <Team team={p.team} />
          <span className="gp-chips gx-row-links">{filing && <FolderSelect projectId={p.id} title={p.title} value={p.folder_id ?? null} folders={filing.folders} onMove={filing.onMove} />}{p.staging_url && site(p.staging_url, "Staging")}{p.production_url && site(p.production_url, "Live")}</span>
        </article>
      ))}
    </div>
  );
}

function ProjectCards({ projects, filing }: { projects: Project[]; filing?: Filing }) {
  if (!projects.length) return <div className="ga-empty gx-rise"><FolderKanban size={28} /><p>No projects found.</p></div>;
  return (
    <div className="gp-project-grid">
      {projects.map((p, i) => (
        <article className={`gp-project-tile gx-glass gx-rise gx-shine ${filing ? "gx-draggable" : ""}`} style={rise(i)} key={p.id} {...dragProps(p, filing)}>
          <div className="gp-project-tile-top"><span className="gp-project-icon"><ProjectIcon icon={p.icon} /></span><Status value={p.status} /></div>
          <div className="gx-tile-body">
            <div className="gp-project-tile-main"><Link href={`/admin/projects/${p.id}`} className="gp-project-tile-title">{p.title}</Link><p>{p.client_name}</p></div>
            <Ring value={p.progress} size={58} label={`${p.title} progress`} />
          </div>
          <div className="gp-project-tile-progress"><span><span>{p.task_count} tasks</span>{p.done_count != null && <span>{p.done_count} done</span>}</span></div>
          <div className="gp-project-tile-footer"><span className="gx-tile-due"><CalendarClock size={13} />{formatDate(p.due_date)}</span><Team team={p.team} /></div>
          {filing && <div className="gx-tile-folder"><FolderSelect projectId={p.id} title={p.title} value={p.folder_id ?? null} folders={filing.folders} onMove={filing.onMove} /></div>}
          <div className="gp-project-tile-links"><Link href={`/admin/projects/${p.id}`}>Open project <ArrowUpRight size={14} /></Link>{p.staging_url && site(p.staging_url, "Staging")}{p.production_url && site(p.production_url, "Live")}</div>
        </article>
      ))}
    </div>
  );
}

/* ───────────────────────── dashboard ───────────────────────── */

const STATUS_TONES: Record<string, string> = { PLANNED: "planned", ACTIVE: "active", ON_HOLD: "on_hold", COMPLETED: "completed", CANCELLED: "cancelled" };

/** "3h ago", "2d ago"; dates past a week fall back to the day. */
function ago(value: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)}h ago`;
  if (mins < 7 * 24 * 60) return `${Math.round(mins / 1440)}d ago`;
  return formatDate(value);
}
const shortDay = (value: string | null) => value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "—";

function StatTile({ tone, icon, label, value, chip, i }: { tone: string; icon: ReactNode; label: string; value: number; chip?: ReactNode; i: number }) {
  return (
    <article className={`gx-stat gx-stat-${tone} gx-rise gx-shine`} style={rise(i)}>
      <span className="gx-stat-icon">{icon}</span>
      <span className="gx-stat-label">{label}</span>
      <span className="gx-stat-row"><strong><CountUp value={value} /></strong>{chip && <span className="gx-stat-chip">{chip}</span>}</span>
    </article>
  );
}

function CardHead({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return <header className="gx-card-head"><span className="gx-card-icon">{icon}</span><h2>{title}</h2>{children}</header>;
}

const DUE_TONES = ["amber", "green", "violet", "blue"];

export type DashboardMessages = { inbox: number; fresh: number; recent: { id: number; name: string; excerpt: string; createdAt: string }[] };

export function DashboardPanel({ user, initial, finance, messages }: { user: AppUser; initial?: Dashboard; finance?: Money[] | null; messages?: DashboardMessages | null }) {
  const { data, error } = useLoad<Dashboard>("/api/admin/dashboard", initial);
  const firstName = user.name.split(/\s+/)[0] || user.name;
  if (!data) return <section className="ga-pad gx-dash"><ErrorLine message={error} /></section>;
  const s = data.summary;
  const byStatus = s.byStatus ?? {};
  const total = s.total || 0;
  const pct = (n: number) => (total ? Math.round((100 * n) / total) : 0);
  const activity = data.activityByDay ?? [];
  const activityTotal = activity.reduce((a, b) => a + b.count, 0);
  const fin = finance?.[0];
  const milestone = data.nextMilestones[0];
  const milestonePct = milestone?.task_count ? Math.round((100 * (milestone.done_count ?? 0)) / milestone.task_count) : 0;

  return (
    <section className="ga-pad gx-dash">
      <div className="gx-dash-main">
        <header className="gx-hero gx-rise">
          <div>
            <h1>Welcome back, <span className="gx-grad">{firstName}</span></h1>
          </div>
        </header>
        <ErrorLine message={error} />

        <div className="gx-stats">
          <StatTile i={0} tone="amber" icon={<FolderOpen size={22} />} label="Projects" value={total} chip={`${byStatus.PLANNED ?? 0} planned`} />
          <StatTile i={1} tone="blue" icon={<CircleCheck size={22} />} label="Active" value={s.active} chip={`${pct(s.active)}% of all`} />
          <StatTile i={2} tone="green" icon={<Layers size={22} />} label="Completed" value={s.completed} chip={`${pct(s.completed)}% of all`} />
          <StatTile i={3} tone="red" icon={<TriangleAlert size={22} />} label="Overdue" value={s.overdue} chip={s.overdue ? "needs attention" : "on time"} />
        </div>

        <div className="gx-row-2">
          <section className="gx-card gx-glass gx-rise" style={rise(4)}>
            <CardHead icon={<Layers size={17} />} title="Portfolio Progress" />
            <div className="gx-progress-line"><Bar value={total ? s.overall_progress : 0} tone="violet" /><strong><CountUp value={total ? s.overall_progress : 0} format={(n) => `${Math.round(n)}%`} /></strong></div>
            <ul className="gx-legend gx-legend-row">
              {[["COMPLETED", "Completed"], ["ACTIVE", "In progress"], ["ON_HOLD", "On hold"], ["PLANNED", "Planned"]].map(([st, label]) => <li key={st}><i className={`gx-dot gx-stack-${STATUS_TONES[st]}`} />{label}<strong>{byStatus[st] ?? 0}</strong></li>)}
            </ul>
          </section>
          <section className="gx-card gx-glass gx-rise" style={rise(5)}>
            <CardHead icon={<Activity size={17} />} title="Activity Overview"><span className="gx-pill-btn gx-push">Last 14 days</span></CardHead>
            <div className="gx-activity">
              <div className="gx-spark-wrap"><strong className="gx-big"><CountUp value={activityTotal} /></strong><span className="ga-muted ga-small">actions across projects</span></div>
              <Sparkline values={activity.map((d) => d.count)} label={`Project activity per day, last 14 days: ${activity.map((d) => d.count).join(", ")}`} />
            </div>
          </section>
        </div>

        {fin && (() => {
          const allocated = major(fin.contract_minor), collected = major(fin.collected_minor);
          const used = allocated ? Math.min(100, Math.round((100 * collected) / allocated)) : 0;
          return (
            <section className="gx-card gx-glass gx-rise gx-fin-strip" style={rise(6)}>
              <CardHead icon={<Coins size={17} />} title="Financial Snapshot"><Link href="/admin/finance" className="gx-push gx-link">Open Finance <ArrowUpRight size={14} /></Link></CardHead>
              <div className="gx-fin-cells">
                <div><span>Allocated</span><strong><CountUp value={allocated} format={moneyFmt(fin.currency)} /></strong></div>
                <div><span>Collected</span><strong><CountUp value={collected} format={moneyFmt(fin.currency)} /></strong></div>
                <div><span>Remaining</span><strong><CountUp value={Math.max(0, allocated - collected)} format={moneyFmt(fin.currency)} /></strong></div>
                <div className="gx-fin-util"><Ring value={used} size={70} stroke={7} label={`${used}% of allocated budget collected`} /><span><b>Utilization</b><small>of allocated budget</small></span></div>
              </div>
              {finance && finance.length > 1 && <p className="ga-small ga-muted gx-fin-note">Showing {fin.currency}. Other currencies are on the Finance page.</p>}
            </section>
          );
        })()}

        <div className="gx-row-2 gx-row-uneven">
          <section className="gx-card gx-glass gx-rise" style={rise(7)}>
            <CardHead icon={<CalendarDays size={17} />} title="Due Soon">{data.dueTasks.length > 0 && <span className="gx-count-pill">{data.dueTasks.length}</span>}</CardHead>
            {data.dueTasks.length ? (
              <ul className="gx-due-list">
                {data.dueTasks.slice(0, 6).map((t, i) => {
                  const late = t.due_at && dueLabel(t.due_at).tone === "bad";
                  return (
                    <li key={t.id} className={`gx-due-tone-${late ? "red" : DUE_TONES[i % DUE_TONES.length]}`}>
                      <Link href={`/admin/projects/${t.project_id}?tab=tasks`}>
                        <span className="gx-li-main"><strong>{t.title}</strong><small>{t.project_title}</small></span>
                        <span className={`gx-date-chip ${late ? "is-late" : ""}`}><CalendarDays size={12} />{shortDay(t.due_at)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="gx-empty-line">No tasks due in the next two weeks.</p>}
          </section>
          <section className="gx-card gx-glass gx-rise gx-milestone-card" style={rise(8)}>
            <Smoke className="gx-smoke-peak" d="M60 360 C 220 350, 330 250, 470 120 C 520 70, 560 60, 600 110 C 650 180, 720 300, 860 340" />
            <CardHead icon={<Flag size={17} />} title="Next Milestone" />
            {milestone ? (
              <Link href={`/admin/projects/${milestone.project_id}?tab=tasks`} className="gx-milestone-body">
                <strong className="gx-milestone-title">{milestone.title}</strong>
                <span className="ga-muted">{milestone.project_title}</span>
                <span className="gx-progress-line"><Bar value={milestonePct} /><b>{milestone.task_count ? `${milestonePct}%` : "No tasks"}</b></span>
                <span className="gx-milestone-foot">
                  <span><CalendarDays size={14} />Due {formatDate(milestone.due_date)}</span>
                  {(() => { const d = dueLabel(milestone.due_date); const behind = d.tone === "warn" && milestonePct < 75; return <span className={`gx-track ${behind ? "is-risk" : ""}`} suppressHydrationWarning><Check size={13} />{behind ? "At risk" : "On track"}</span>; })()}
                </span>
              </Link>
            ) : <p className="gx-empty-line">No milestones in the next 60 days.</p>}
          </section>
        </div>

        <section className="gx-section gx-rise" style={rise(9)}>
          <header className="gx-section-head"><h2>Recently updated projects</h2><Link href="/admin/projects" className="gx-link">All projects <ArrowUpRight size={14} /></Link></header>
          <ProjectCards projects={data.projects.slice(0, 6)} />
        </section>
      </div>

      <div className="gx-dash-pair">
        {messages && (
          <section className="gx-card gx-glass gx-rise gx-msg-card" style={rise(2)}>
            <CardHead icon={<Inbox size={17} />} title="Messages"><Link href="/admin" className="gx-push gx-link">Open inbox <ArrowUpRight size={14} /></Link></CardHead>
            {messages.inbox > 0 ? <>
              <p className="gx-msg-lead"><strong><CountUp value={messages.inbox} /></strong> waiting for a reply{messages.fresh > 0 && <span className="gx-new-pill">{messages.fresh} new this week</span>}</p>
              <ul className="gx-list">{messages.recent.map((m) => (
                <li key={m.id}><Link href="/admin"><span className="gp-avatar">{initials(m.name)}</span><span className="gx-li-main"><strong>{m.name}</strong><small>{m.excerpt}</small></span><time className="ga-small ga-muted" suppressHydrationWarning>{ago(m.createdAt)}</time></Link></li>
              ))}</ul>
            </> : <div className="gx-caught-up"><span><Check size={26} /></span><strong>Inbox clear</strong><p className="ga-muted">No website messages waiting for a reply.</p></div>}
          </section>
        )}

        <section className="gx-card gx-glass gx-rise" style={rise(3)}>
          <CardHead icon={<UsersRound size={17} />} title="Assigned to Me"><span className="gx-count-pill">{data.myTasks.length}</span></CardHead>
          {data.myTasks.length ? (
            <ul className="gx-list">{data.myTasks.slice(0, 6).map((t) => <li key={t.id}><Link href={`/admin/projects/${t.project_id}?tab=tasks`}><span className="gx-li-main"><strong>{t.title}</strong><small>{t.project_title}</small></span>{t.due_at ? <Due value={t.due_at} /> : <span className="ga-muted ga-small">No date</span>}</Link></li>)}</ul>
          ) : (
            <div className="gx-caught-up"><span><Check size={26} /></span><strong>You&apos;re all caught up!</strong><p className="ga-muted">No open tasks assigned to you.</p></div>
          )}
        </section>
      </div>

      <section className="gx-card gx-glass gx-rise gx-dash-bottom" style={rise(10)}>
        <CardHead icon={<Clock3 size={17} />} title="Recent Activity"><Link href={data.recentActivity[0] ? `/admin/projects/${data.recentActivity[0].project_id}?tab=activity` : "/admin/projects"} className="gx-push gx-link">View all <ArrowUpRight size={14} /></Link></CardHead>
        {data.recentActivity.length ? (
          <ol className="gx-feed gx-feed-wide">
            {data.recentActivity.slice(0, 8).map((a) => (
              <li key={a.id}><Link href={`/admin/projects/${a.project_id}?tab=activity`}><span className="gx-li-main"><strong>{humanize(a.action)}</strong><small>{a.project_title}{a.actor_name ? ` – by ${a.actor_name}` : ""}</small></span><time className="ga-small ga-muted" suppressHydrationWarning>{ago(a.created_at)}</time></Link></li>
            ))}
          </ol>
        ) : <p className="gx-empty-line">No project activity yet.</p>}
      </section>
    </section>
  );
}

/* ───────────────────────── projects ───────────────────────── */

export function ProjectsPanel({ user, initial, initialFolders }: { user: AppUser; initial?: { projects: Project[]; total: number }; initialFolders?: Folders }) {
  const [folder, setFolder] = useState<FolderFilter>(""); const [moveError, setMoveError] = useState("");
  const folders = useLoad<Folders>("/api/admin/folders", initialFolders);
  const [search, setSearch] = useState(""); const [debounced, setDebounced] = useState(""); const [status, setStatus] = useState(""); const [sort, setSort] = useState("updated"); const [page, setPage] = useState(1); const [memberId, setMemberId] = useState(""); const [dueFrom, setDueFrom] = useState(""); const [dueTo, setDueTo] = useState(""); const [view, setView] = useState<"list" | "cards">("cards");
  useEffect(() => { const t = window.setTimeout(() => setDebounced(search), 250); return () => window.clearTimeout(t); }, [search]);
  // "All projects" with nothing filtered: folders show as cards and the list below holds only the unfiled projects.
  // Searching or filtering goes back to one flat list, so nothing inside a folder is hidden from a search.
  const grouped = folder === "" && !debounced && !status && !memberId && !dueFrom && !dueTo && Boolean(folders.data?.folders.some((f) => f.count > 0));
  const query = new URLSearchParams({ ...PROJECTS_FIRST_QUERY, search: debounced, status, sort, memberId, dueFrom, dueTo, folder: grouped ? "none" : folder, page: String(page) });
  const { data, error, loading, reload } = useLoad<{ projects: Project[]; total: number }>(`/api/admin/projects?${query}`, initial);
  const pages = Math.max(1, Math.ceil((data?.total || 0) / 20));
  // file a project under a folder (drag and drop, or the folder menu on its card); the server checks edit rights
  const move = async (projectId: number, folderId: number | null) => {
    setMoveError("");
    try { await api(`/api/admin/projects/${projectId}/folder`, json("PUT", { folderId })); reload(); folders.reload(); }
    catch (err) { setMoveError((err as Error).message); }
  };
  const filing = canCreate(user) && folders.data ? { folders: folders.data.folders, onMove: move } : undefined;
  return (
    <section className="ga-pad gx-page">
      <Head title="Projects" action={canCreate(user) ? <Link className="ga-btn ga-btn-primary gx-glow" href={folder && folder !== "none" ? `/admin/projects/new?folder=${folder}` : "/admin/projects/new"}><Plus size={15} />New project</Link> : undefined} />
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
      <FolderBar data={folders.data} active={folder} onPick={(f) => { setFolder(f); setPage(1); }} onMove={move} onChanged={() => { folders.reload(); reload(); }} canManage={canCreate(user)} />
      <ErrorLine message={error || moveError || folders.error} />
      {grouped && folders.data && (
        <FolderCards folders={folders.data.folders} onOpen={(f) => { setFolder(f); setPage(1); }} onMove={move} onChanged={() => { folders.reload(); reload(); }} canManage={canCreate(user)} itemHref={(id) => `/admin/projects/${id}`} />
      )}
      {grouped && data && data.projects.length > 0 && <h2 className="gx-fcards-rest">Not in a folder</h2>}
      <div className="gx-results" aria-busy={loading} key={`${view}-${folder}-${data?.projects.map((p) => p.id).join(",")}`}>
        {!data || (grouped && !data.projects.length) ? null : view === "list" ? <ProjectRows projects={data.projects} filing={filing} /> : <ProjectCards projects={data.projects} filing={filing} />}
      </div>
      <div className="ga-pager"><span className="ga-muted">{data?.total || 0} projects</span><div className="ga-actions"><button className="ga-btn ga-btn-ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span className="ga-muted">Page {page} of {pages}</span><button className="ga-btn ga-btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></div></div>
    </section>
  );
}

export function NewProjectPanel({ user }: { user: AppUser }) {
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false); const [memberIds, setMemberIds] = useState<string[]>([]); const [createdId, setCreatedId] = useState<number | null>(null);
  const { data } = useLoad<{ members: { id: string; name: string; email: string }[] }>("/api/admin/staff");
  const folders = useLoad<Folders>("/api/admin/folders");
  // "" = no folder, "new" = create one with the typed name, otherwise an existing folder id (?folder= preselects it)
  const [folderChoice, setFolderChoice] = useState("");
  useEffect(() => { const f = new URLSearchParams(window.location.search).get("folder"); if (f && /^[1-9]\d*$/.test(f)) queueMicrotask(() => setFolderChoice(f)); }, []);
  // only admins see the Demos page, so only they can link demos
  const admin = user.role === "OWNER" || user.role === "ADMIN";
  const [demoLinks, setDemoLinks] = useState<DemoChoice[]>([]);
  const submit = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setBusy(true); setError(""); const form = new FormData(e.currentTarget); const { newFolderName, folderChoice: _choice, ...fields } = Object.fromEntries(form.entries()); void _choice; try { let folderId: string | number | null = folderChoice && folderChoice !== "new" ? folderChoice : null; if (folderChoice === "new") { const name = String(newFolderName ?? "").trim(); const existing = folders.data?.folders.find((f) => f.name.toLowerCase() === name.toLowerCase()); folderId = existing ? existing.id : (await api<{ id: number }>("/api/admin/folders", json("POST", { name }))).id; setFolderChoice(String(folderId)); folders.reload(); } const result = await api<{ id: number }>("/api/admin/projects", json("POST", { ...fields, memberIds, folderId, demoLinks: demoLinks.map(({ kind, id }) => ({ kind, id })) })); setCreatedId(result.id); if (canFinance(user) && fields.contractValueMinor) await api(`/api/admin/projects/${result.id}/finance`, json("PATCH", { valueMinor: majorToMinor(String(fields.contractValueMinor)), currency: fields.currency || "EGP", collectedMinor: "0" })); window.location.assign(`/admin/projects/${result.id}`); } catch (err) { setError((err as Error).message); setBusy(false); } };
  if (!canCreate(user)) return <p role="alert">Project creation is not available for this role.</p>;
  return <><Head title="New project" /><form className="gp-form" onSubmit={submit}><section className="gx-rise" style={rise(1)}><h2>Basic information</h2><label>Title<input name="title" required maxLength={160} /></label><label>Client<input name="clientName" required maxLength={160} /></label><label>Description<textarea name="description" rows={3} /></label><label>Status<select name="status"><option>PLANNED</option><option>ACTIVE</option><option>ON_HOLD</option></select></label><label>Folder<select name="folderChoice" value={folderChoice} onChange={(e) => setFolderChoice(e.target.value)}><option value="">No folder</option>{folders.data?.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}<option value="new">+ New folder…</option></select></label>{folderChoice === "new" && <label>New folder name<input name="newFolderName" required maxLength={80} placeholder="e.g. Client demos" /></label>}<ProjectIconPicker /></section><section className="gx-rise" style={rise(2)}><h2>Team and schedule</h2><label>Team members<select aria-label="Add team member" value="" onChange={(e) => { if (e.target.value) setMemberIds([...new Set([...memberIds, e.target.value])]); }}><option value="">Select a member</option>{data?.members?.map((m) => <option value={m.id} key={m.id}>{m.name}</option>)}</select></label><div className="gp-chips">{memberIds.map((id) => <button type="button" className="gp-pill" key={id} onClick={() => setMemberIds(memberIds.filter((m) => m !== id))}>{data?.members?.find((m) => m.id === id)?.name || id} ×</button>)}</div><label>Start date<input name="startDate" type="date" /></label><label>Due date<input name="dueDate" type="date" /></label></section><section className="gx-rise" style={rise(3)}><h2>Environments</h2><label>Staging URL<input name="stagingUrl" type="url" placeholder="https://staging.example.com" /></label><label>Production URL<input name="productionUrl" type="url" placeholder="https://example.com" /></label></section>{admin && <section className="gx-rise" style={rise(4)}><h2>Demos</h2><p className="ga-muted ga-small">Optional. Link demos or a whole demo folder; they show on the project&apos;s Demos tab.</p><DemoPicker value={demoLinks} busy={busy} onAdd={(c) => setDemoLinks((l) => [...l, c])} onRemove={(c) => setDemoLinks((l) => l.filter((x) => x.kind !== c.kind || x.id !== c.id))} /></section>}{canFinance(user) && <section className="gx-rise" style={rise(4)}><h2>Finance</h2><label>Contract value (whole currency units)<input name="contractValueMinor" type="text" inputMode="decimal" placeholder="80000.00" /></label><label>Currency<input name="currency" defaultValue="EGP" maxLength={3} pattern="[A-Z]{3}" /></label></section>}<ErrorLine message={error} />{createdId && <Link href={`/admin/projects/${createdId}`} className="ga-btn ga-btn-ghost">Open created project</Link>}<button className="ga-btn ga-btn-primary gx-glow" disabled={busy}>{busy ? "Creating…" : "Create project"}</button></form></>;
}

/* ───────────────────────── one project ───────────────────────── */

/** the client who did something (client-portal activity has no staff actor) */
const clientName = (meta: unknown) => (meta && typeof meta === "object" && typeof (meta as { client?: unknown }).client === "string" ? (meta as { client: string }).client : null);
const TAB_LABELS: Record<Tab, string> = { overview: "Overview", tasks: "Tasks & Milestones", discussion: "Discussion", documents: "Documents", financials: "Financials", activity: "Activity", communications: "Communications", demos: "Demos" };

export function ProjectDetailPanel({ id, user, initial }: { id: string; user: AppUser; initial?: Detail }) {
  const { data, error, loading, reload } = useLoad<Detail>(`/api/admin/projects/${id}`, initial);
  const [tab, setTab] = useState<Tab>("overview");
  const [message, setMessage] = useState("");
  const intelOn = Boolean(useIntelligenceStatus()?.enabled); // Communications tab once the feature is switched on
  const mutate = async (path: string, method: string, body: unknown) => { setMessage(""); try { await api(path, json(method, body)); reload(); } catch (err) { setMessage((err as Error).message); } };
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab"); if (t && t in TAB_LABELS) queueMicrotask(() => setTab(t as Tab));
    // the Intelligence subtab is gone for now: notifications that point at it open the same suggestions on the Intelligence page
    if (t === "intelligence") window.location.replace(`/admin/intelligence?tab=pending&project=${id}`);
  }, [id]);
  if (loading && !data) return null;
  if (!data) return <section className="ga-pad"><ErrorLine message={error || "Project unavailable."} /></section>;
  const p = data.project;
  const projectFinanceAccess = canFinance(user) || (user.role === "PROJECT_MANAGER" && Boolean(data.members.find((m) => m.id === user.id)?.can_view_finance));
  const canEditProject = user.role === "OWNER" || user.role === "ADMIN" || (user.role === "PROJECT_MANAGER" && Boolean(data.members.find((m) => m.id === user.id)?.can_edit));
  const done = data.tasks.filter((t) => t.status === "DONE").length;
  const open = data.tasks.length - done;
  const tabs = (Object.keys(TAB_LABELS) as Tab[]).filter((t) => (t !== "financials" || projectFinanceAccess) && (t !== "communications" || intelOn) && (t !== "demos" || data.demo_links > 0 || tab === "demos"));
  const admin = user.role === "OWNER" || user.role === "ADMIN";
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
        {tab === "overview" && admin && <ProjectDemos id={id} canLink onChanged={reload} />}
        {tab === "overview" && <ClientContacts id={id} canEdit={canEditProject} />}
        {tab === "tasks" && <><TaskBoard projectId={id} tasks={data.tasks} members={data.members} milestones={data.milestones} userId={user.id} canEdit={canEditProject} onChange={reload} />{canEditProject && <details className="gp-milestone-admin gx-glass"><summary>Manage milestones</summary>{data.milestones.map((m) => <div className="gx-milestone" key={m.id}><span>{m.title}</span><Bar value={m.task_count ? (100 * m.done_count) / m.task_count : 0} /><small className="ga-muted">{m.done_count}/{m.task_count} tasks</small></div>)}<QuickForm label="Add milestone" fields={["title"]} onSubmit={(v) => mutate("/api/admin/projects/" + id + "/milestones", "POST", v)} /></details>}</>}
        {tab === "discussion" && <Discussion id={id} members={data.members} user={user} />}
        {tab === "documents" && <Documents id={id} members={data.members} user={user} />}
        {tab === "financials" && projectFinanceAccess && <ProjectFinancePanel id={id} readOnly={user.role === "PROJECT_MANAGER"} />}
        {tab === "communications" && <CommunicationsTab projectId={id} />}
        {tab === "demos" && <ProjectDemos id={id} canLink={admin} cards onChanged={reload} />}
        {tab === "activity" && <div className="gp-section gx-glass"><ol className="gx-timeline">{data.activity.map((a) => <li key={a.id}><div><strong>{humanize(a.action)}</strong><small>{a.actor_name || (clientName(a.metadata) ? `${clientName(a.metadata)} (client)` : "Former member")} · {formatDate(a.created_at)}</small></div></li>)}</ol>{!data.activity.length && <p className="gx-empty-line">No activity yet.</p>}</div>}
      </div>
    </section>
  );
}

function QuickForm({ label, fields, onSubmit }: { label: string; fields: string[]; onSubmit: (v: Record<string, string>) => void }) { return <form className="gp-inline" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); onSubmit(Object.fromEntries(f.entries()) as Record<string, string>); e.currentTarget.reset(); }}>{fields.map((f) => <input key={f} name={f} aria-label={f} placeholder={f[0].toUpperCase() + f.slice(1)} required />)}<button className="ga-btn ga-btn-primary">{label}</button></form>; }

function TeamForm({ id, user, onDone }: { id: string; user: AppUser; onDone: () => void }) {
  const { data } = useLoad<{ members: { id: string; name: string; role: string }[] }>("/api/admin/staff");
  const [error, setError] = useState(""); const [picked, setPicked] = useState("");
  const admin = user.role === "OWNER" || user.role === "ADMIN";
  // edit and finance grants only apply to project managers; everyone else's access comes from their role
  const pm = data?.members.find((m) => m.id === picked)?.role === "PROJECT_MANAGER";
  const roleNote: Record<string, string> = { OWNER: "Owner", ADMIN: "Admin", PROJECT_MANAGER: "Project manager", FINANCE: "Finance", MEMBER: "Member" };
  return <form className="gp-inline" onSubmit={async (e) => { e.preventDefault(); const fields = Object.fromEntries(new FormData(e.currentTarget)); try { await api(`/api/admin/projects/${id}/members`, json("POST", { userId: fields.userId, ...(pm ? { canEdit: fields.canEdit === "on", ...(admin ? { canViewFinance: fields.canViewFinance === "on" } : {}) } : {}) })); setError(""); setPicked(""); e.currentTarget.reset(); onDone(); } catch (err) { setError((err as Error).message); } }}>
    <select name="userId" aria-label="Team member" required value={picked} onChange={(e) => setPicked(e.target.value)}><option value="">Add a member</option>{data?.members.map((m) => <option key={m.id} value={m.id}>{m.name} · {roleNote[m.role] ?? m.role}</option>)}</select>
    {pm && <label><input name="canEdit" type="checkbox" /> Can edit project</label>}
    {pm && admin && <label><input name="canViewFinance" type="checkbox" /> Can view finance</label>}
    <button className="ga-btn ga-btn-primary">Add to team</button><ErrorLine message={error} />
  </form>;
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
  return <div className="gp-section gx-glass"><h2>Discussion</h2><ErrorLine message={error || message} />{data?.comments?.map((c, i) => <article className="gp-card gx-comment gx-rise" style={rise(i)} id={`comment-${c.id}`} key={c.id}><header><span className="gp-avatar">{initials(c.author_name || "?")}</span><strong>{c.author_name || "Former member"}</strong>{c.from_client && <span className="gx-client-badge">Client</span>} <small>{formatDate(c.created_at)}</small></header><p>{c.deleted_at ? "Comment deleted." : c.body}</p>{c.attachments.map((a) => <a key={a.id} href={`/api/admin/projects/${id}/documents/${a.id}`} target="_blank" rel="noopener noreferrer">{a.name}</a>)}{!c.deleted_at && (c.author_id === user.id || canCreate(user)) && <button type="button" className="ga-link-btn ga-link-danger" onClick={async () => { if (confirm("Delete this comment?")) { await api(`/api/admin/projects/${id}/comments/${c.id}`, { method: "DELETE" }); reload(); } }}>Delete</button>}</article>)}<form onSubmit={submit} className="gp-form"><label>New comment<textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} required maxLength={5000} placeholder="Share an update. Type @ to mention a teammate." /></label>{mentionMatch && <label>Mention teammates<select value="" onChange={(e) => { const member = members.find((m) => m.id === e.target.value); if (member) { setMentions([...new Set([...mentions, member.id])]); setBody(body.slice(0, body.length - mentionMatch[0].length) + `@${member.name} `); } }}><option value="">Select teammate</option>{members.filter((m) => m.name.toLowerCase().includes(mentionMatch[1].toLowerCase())).map((m) => <option value={m.id} key={m.id}>{m.name}</option>)}</select></label>}<div className="gp-chips">{mentions.map((m) => <button type="button" className="gp-pill" key={m} onClick={() => setMentions(mentions.filter((id) => id !== m))}>@{members.find((member) => member.id === m)?.name} ×</button>)}</div><label>Attachment<input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.png,.jpg,.jpeg,.webp" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label><button className="ga-btn ga-btn-primary">Post comment</button></form></div>;
}

const DOC_KINDS: { test: RegExp; Icon: typeof FileText; tone: string; label: string }[] = [
  { test: /\.pdf$/i, Icon: FileText, tone: "red", label: "PDF" },
  { test: /\.(xlsx?|csv)$/i, Icon: FileSpreadsheet, tone: "green", label: "Sheet" },
  { test: /\.(pptx?|key)$/i, Icon: Presentation, tone: "amber", label: "Slides" },
  { test: /\.(png|jpe?g|webp|gif)$/i, Icon: FileImage, tone: "violet", label: "Image" },
  { test: /\.(docx?|txt|rtf)$/i, Icon: FileText, tone: "blue", label: "Document" },
];
const docKind = (name: string) => DOC_KINDS.find((k) => k.test.test(name)) ?? { Icon: File, tone: "blue", label: "File" };
const fileSize = (bytes: string) => { const n = Number(bytes); return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`; };

function Documents({ id, members, user }: { id: string; members: Detail["members"]; user: AppUser }) {
  const { data, error, reload } = useLoad<{ documents: Document[] }>(`/api/admin/projects/${id}/documents`);
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false); const [assigning, setAssigning] = useState<string | null>(null);
  const canManage = user.role === "OWNER" || user.role === "ADMIN" || Boolean(members.find((m) => m.id === user.id)?.can_edit);
  const upload = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setBusy(true); const element = e.currentTarget; const form = new FormData(element); try { await api(`/api/admin/projects/${id}/documents`, { method: "POST", body: form }); element.reset(); reload(); setMessage(""); } catch (err) { setMessage((err as Error).message); } finally { setBusy(false); } };
  const remove = async (d: Document) => { if (!confirm(`Delete “${d.original_name}”? This can't be undone.`)) return; try { await api(`/api/admin/projects/${id}/documents/${d.id}`, { method: "DELETE" }); reload(); } catch (err) { setMessage((err as Error).message); } };
  const docs = data?.documents ?? [];
  return (
    <div className="gp-section gx-glass">
      <div className="gx-docs-head"><h2>Documents</h2><span className="ga-count">{docs.length}</span>
        <form className="gx-doc-upload" onSubmit={upload}>
          <input name="file" type="file" required accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.png,.jpg,.jpeg,.webp" aria-label="Document" />
          <input name="description" placeholder="Description (optional)" aria-label="Description" />
          <button className="ga-btn ga-btn-primary" disabled={busy}><Upload size={15} />{busy ? "Uploading…" : "Upload"}</button>
        </form>
      </div>
      <ErrorLine message={error || message} />
      {data && !docs.length && <p className="gx-empty-line">No documents yet. Upload the first one above.</p>}
      <div className="gx-doc-grid">
        {docs.map((d, i) => {
          const k = docKind(d.original_name);
          const mine = d.assignments.find((a) => a.userId === user.id && !a.acknowledgedAt);
          return (
            <article className={`gx-doc gx-tone-${k.tone} gx-rise`} style={rise(i)} key={d.id}>
              <a className="gx-doc-main" href={`/api/admin/projects/${id}/documents/${d.id}`} download title={`Download ${d.original_name}`}>
                <span className="gx-doc-icon"><k.Icon size={26} /><small>{k.label}</small></span>
                <strong className="gx-doc-title">{d.original_name}</strong>
                {d.description && <span className="gx-doc-desc">{d.description}</span>}
                <span className="gx-doc-meta"><CalendarDays size={12} />{formatDate(d.created_at)}<span aria-hidden="true">·</span>{fileSize(d.byte_size)}</span>
              </a>
              <div className="gx-doc-actions">
                {d.assignments.length > 0 && <span className="gx-doc-assigned" title={d.assignments.map((a) => a.name + (a.acknowledgedAt ? " ✓" : "")).join(", ")}><UsersRound size={13} />{d.assignments.length}</span>}
                {mine && <button type="button" className="ga-link-btn" onClick={async () => { try { await api(`/api/admin/projects/${id}/documents/${d.id}/assignments`, { method: "PATCH" }); reload(); } catch (err) { setMessage((err as Error).message); } }}>Acknowledge</button>}
                <button type="button" className="gx-doc-btn" aria-label={`Assign ${d.original_name}`} aria-expanded={assigning === d.id} onClick={() => setAssigning(assigning === d.id ? null : d.id)}><UserPlus size={15} /></button>
                <a className="gx-doc-btn" href={`/api/admin/projects/${id}/documents/${d.id}`} download aria-label={`Download ${d.original_name}`}><Download size={15} /></a>
                {(canManage || d.uploaded_by === user.id) && <button type="button" className="gx-doc-btn gx-doc-del" aria-label={`Delete ${d.original_name}`} onClick={() => remove(d)}><Trash2 size={15} /></button>}
              </div>
              {assigning === d.id && <div className="gx-doc-assign"><AssignmentForm projectId={id} documentId={d.id} members={members} onDone={() => { setAssigning(null); reload(); }} /></div>}
            </article>
          );
        })}
      </div>
    </div>
  );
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

/** A slim meter for the finance cards: how big this figure is against its reference. */
function Meter({ value, of, tone }: { value: number; of: number; tone: string }) {
  const pct = of > 0 ? Math.max(0, Math.min(100, (100 * value) / of)) : 0;
  return <span className={`gx-meter gx-meter-${tone}`} aria-hidden="true"><span style={{ ["--w" as string]: `${pct}%` }} /></span>;
}

export function FinancePanel({ user, initial }: { user: AppUser; initial?: Finance }) {
  const [search, setSearch] = useState(""); const [debounced, setDebounced] = useState(""); const [status, setStatus] = useState(""); const [currency, setCurrency] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [sort, setSort] = useState("title");
  useEffect(() => { const t = window.setTimeout(() => setDebounced(search), 250); return () => window.clearTimeout(t); }, [search]);
  const query = new URLSearchParams({ search: debounced, status, currency: currency.length === 3 ? currency : "", from, to });
  const { data, error, loading } = useLoad<Finance>(`/api/admin/finance?${query}`, initial);
  if (!canFinance(user)) return <p role="alert">Finance access denied.</p>;
  const rows = [...(data?.rows || [])].sort((a, b) => { if (sort === "title") return String(a.title).localeCompare(String(b.title)); const key = sort === "collected" ? "collected_minor" : "outstanding_minor"; const left = BigInt(String(a[key] || 0)); const right = BigInt(String(b[key] || 0)); return left === right ? 0 : left > right ? -1 : 1; });
  const many = (data?.totalsByCurrency.length ?? 0) > 1;
  return (
    <section className="ga-pad gx-page">
      <Head title="Finance" action={<a className="ga-btn ga-btn-ghost" href={`/api/admin/finance/export?${query}`}>Download CSV</a>} />
      <ErrorLine message={error} />
      {data && !data.totalsByCurrency.length && <div className="ga-empty gx-rise"><Wallet size={28} /><p>No financial records yet.</p></div>}
      {data?.totalsByCurrency.map((total, ci) => {
        const cur = String(total.currency);
        const fmt = moneyFmt(cur);
        const contract = major(total.contract_minor), collected = major(total.collected_minor), remaining = major(total.outstanding_minor);
        const due = major(total.due_minor), overdue = major(total.overdue_minor), mrr = major(total.mrr_minor);
        const pct = contract ? Math.round((100 * collected) / contract) : 0;
        return (
          <div key={cur} className="gx-currency">
            {many && <h2 className="gx-currency-title gx-rise" style={rise(ci * 6)}><span className="gx-cur-badge">{cur}</span>totals</h2>}
            <div className="gx-fin-row">
              <article className="gx-fin-hero gx-glass gx-rise" style={rise(ci * 6 + 1)}>
                <Donut size={132} stroke={16} label={`${pct}% of ${fmt(contract)} contracted is collected`} parts={[{ value: collected, className: "gx-arc-collected" }, { value: Math.max(0, contract - collected), className: "gx-arc-remaining" }]}>
                  <strong><CountUp value={pct} format={(n) => `${Math.round(n)}%`} /></strong><small>collected</small>
                </Donut>
                <div className="gx-fin-hero-text">
                  <div><span><i className="gx-dot gx-arc-contract" />Contracted</span><strong className="gx-money"><CountUp value={contract} format={fmt} /></strong></div>
                  <div><span><i className="gx-dot gx-arc-collected" />Collected</span><strong className="gx-money gx-pos"><CountUp value={collected} format={fmt} /></strong></div>
                </div>
              </article>
              <article className="gx-fin-tile gx-glass gx-rise" style={rise(ci * 6 + 2)}>
                <span className="gx-fin-tile-top"><Wallet size={16} />Remaining</span>
                <strong className="gx-money"><CountUp value={remaining} format={fmt} /></strong>
                <Meter value={remaining} of={contract} tone="amber" /><small>{contract ? `${Math.round((100 * remaining) / contract)}% of contracted` : "No contracts"}</small>
              </article>
              <article className="gx-fin-tile gx-glass gx-rise" style={rise(ci * 6 + 3)}>
                <span className="gx-fin-tile-top"><CalendarClock size={16} />Due to date</span>
                <strong className="gx-money"><CountUp value={due} format={fmt} /></strong>
                <Meter value={Math.min(collected, due)} of={due} tone="green" /><small>{due ? `${Math.round((100 * Math.min(collected, due)) / due)}% of it collected` : "Nothing due yet"}</small>
              </article>
              <article className={`gx-fin-tile gx-glass gx-rise ${overdue > 0 ? "is-alert" : ""}`} style={rise(ci * 6 + 4)}>
                <span className="gx-fin-tile-top"><TriangleAlert size={16} />Overdue</span>
                <strong className="gx-money"><CountUp value={overdue} format={fmt} /></strong>
                <Meter value={overdue} of={due} tone="red" /><small>{overdue > 0 ? "past its due date" : "Nothing late"}</small>
              </article>
              <article className="gx-fin-tile gx-glass gx-rise" style={rise(ci * 6 + 5)}>
                <span className="gx-fin-tile-top"><Repeat size={16} />Monthly income</span>
                <strong className="gx-money"><CountUp value={mrr} format={fmt} /></strong>
                <span className="gx-fin-bars" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }} className={mrr ? "is-on" : ""} />)}</span><small>{mrr ? `${fmt(mrr * 12)} a year` : "No subscriptions"}</small>
              </article>
            </div>
          </div>
        );
      })}

      <div className="gx-toolbar gx-glass gx-rise" style={rise(8)}>
        <label className="ga-search"><Search size={15} aria-hidden="true" /><input aria-label="Search finance projects" placeholder="Search project or client" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        <select aria-label="Project status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
        <input aria-label="Currency" placeholder="Currency (EGP)" value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} className="gx-narrow" />
        <input aria-label="From date" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input aria-label="To date" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <select aria-label="Sort finance projects" value={sort} onChange={(e) => setSort(e.target.value)}><option value="title">Title</option><option value="collected">Collected</option><option value="outstanding">Remaining</option></select>
      </div>

      <div className="gx-results" aria-busy={loading}>
        {data?.totalsByCurrency.map((total, ci) => {
          const cur = String(total.currency);
          const inRange = data.collectedInRangeByCurrency.find((r) => r.currency === cur)?.collected_minor;
          return (
            <section key={cur} className="gx-card gx-glass gx-rise" style={rise(9 + ci)}>
              <header className="gx-card-head"><span className="gx-card-icon"><TrendingUp size={16} /></span><h2>Collected per month{many ? ` · ${cur}` : ""}</h2><span className="gx-push ga-small ga-muted">{(from || to) ? "selected period" : "recent months"}: {money(inRange, cur)}</span></header>
              <TrendChart items={data.monthlyTrend} currency={cur} />
            </section>
          );
        })}
        {data && rows.length > 0 && (
          <section className="gx-card gx-glass gx-rise" style={rise(11)}>
            <header className="gx-card-head"><span className="gx-card-icon"><BriefcaseBusiness size={16} /></span><h2>Projects</h2><span className="ga-count">{rows.length}</span></header>
            <div className="gx-fin-table" role="table" aria-label="Projects by collected and remaining">
              <div className="gx-fin-tr gx-fin-th" role="row"><span role="columnheader">Project</span><span role="columnheader">Contract</span><span role="columnheader">Collected</span><span role="columnheader">Remaining</span><span role="columnheader">Collected share</span></div>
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
