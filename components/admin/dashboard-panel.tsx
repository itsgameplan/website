"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import type { AppUser } from "@/lib/permissions";
import { Activity, ArrowUpRight, CalendarDays, Check, CircleCheck, Clock3, Coins, Flag, FolderOpen, Inbox, Layers, TriangleAlert, UsersRound } from "lucide-react";
import { CountUp, Ring, Sparkline, rise } from "@/components/admin/motion";
import { Smoke } from "@/components/admin/smoke";
import { ProjectCards } from "@/components/admin/project-cards";
import { percentOf } from "@/lib/money-input";
import { Bar, Due, ErrorLine, initials, money, useLoad, type Money, type Project } from "@/components/admin/workspace-shared";
import { ADMIN_TIME_ZONE, dueLabel, formatDate, humanize } from "@/lib/format";

type TaskItem = { id: number; project_id: number; title: string; due_at: string | null; project_title: string };
type MilestoneItem = { id: number; project_id: number; title: string; due_date: string | null; project_title: string; task_count: number; done_count: number; progress: number | null; state: "done" | "late" | "at_risk" | "on_track" | "no_tasks" };
type Dashboard = {
  projects: Project[]; total: number;
  summary: { total: number; active: number; completed: number; overdue: number; overall_progress: number | null; progress_projects: number; byStatus?: Record<string, number> };
  dueTasks: TaskItem[]; dueTasksTotal: number; myTasks: TaskItem[]; myTasksTotal: number;
  nextMilestones: MilestoneItem[]; nextMilestonesTotal: number;
  recentActivity: { id: number; project_id: number; action: string; created_at: string; project_title: string; actor_name?: string | null }[];
  activityByDay?: { day: string; count: number }[];
  finance?: Money[] | null;
};

const MILESTONE_STATE: Record<MilestoneItem["state"], { label: string; risk: boolean }> = {
  done: { label: "Finished", risk: false }, late: { label: "Late", risk: true }, at_risk: { label: "At risk", risk: true }, on_track: { label: "On track", risk: false }, no_tasks: { label: "No tasks yet", risk: false },
};

const STATUS_TONES: Record<string, string> = { PLANNED: "planned", ACTIVE: "active", REVIEW: "review", ON_HOLD: "on_hold", COMPLETED: "completed", CANCELLED: "cancelled" };

/** "3h ago", "2d ago"; dates past a week fall back to the day. */
function ago(value: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)}h ago`;
  if (mins < 7 * 24 * 60) return `${Math.round(mins / 1440)}d ago`;
  return formatDate(value);
}
const shortDay = (value: string | null) => value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: ADMIN_TIME_ZONE }) : "—";

/** A headline number that opens the list it counts. */
function StatTile({ tone, icon, label, value, chip, i, href }: { tone: string; icon: ReactNode; label: string; value: number; chip?: ReactNode; i: number; href: string }) {
  return (
    <Link href={href} className={`gx-stat gx-stat-${tone} gx-rise gx-shine gx-stat-link`} style={rise(i)} aria-label={`${label}: ${value}. Open the list.`}>
      <span className="gx-stat-icon" aria-hidden="true">{icon}</span>
      <span className="gx-stat-label">{label}</span>
      <span className="gx-stat-row"><strong><CountUp value={value} /></strong>{chip && <span className="gx-stat-chip">{chip}</span>}</span>
    </Link>
  );
}

function CardHead({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return <header className="gx-card-head"><span className="gx-card-icon">{icon}</span><h2>{title}</h2>{children}</header>;
}

const DUE_TONES = ["amber", "green", "violet", "blue"];

export type DashboardMessages = { inbox: number; fresh: number; recent: { id: number; name: string; excerpt: string; createdAt: string }[] };

export function DashboardPanel({ user, initial, messages }: { user: AppUser; initial?: Dashboard; messages?: DashboardMessages | null }) {
  const { data, error } = useLoad<Dashboard>("/api/admin/dashboard", initial);
  const firstName = user.name.split(/\s+/)[0] || user.name;
  if (!data) return <section className="ga-pad gx-dash"><ErrorLine message={error} /></section>;
  const s = data.summary;
  const byStatus = s.byStatus ?? {};
  const total = s.total || 0;
  const pct = (n: number) => (total ? Math.round((100 * n) / total) : 0);
  const activity = data.activityByDay ?? [];
  const activityTotal = activity.reduce((a, b) => a + b.count, 0);
  const snapshot = data.finance ?? null;
  const milestone = data.nextMilestones[0];
  const milestoneInfo = milestone ? MILESTONE_STATE[milestone.state] : null;
  const progress = s.overall_progress;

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
          <StatTile i={0} href="/admin/projects" tone="amber" icon={<FolderOpen size={22} />} label="Projects" value={total} chip={`${byStatus.PLANNED ?? 0} planned`} />
          <StatTile i={1} href="/admin/projects?status=ACTIVE" tone="blue" icon={<CircleCheck size={22} />} label="Active" value={s.active} chip={`${pct(s.active)}% of all`} />
          <StatTile i={2} href="/admin/projects?status=COMPLETED" tone="green" icon={<Layers size={22} />} label="Completed" value={s.completed} chip={`${pct(s.completed)}% of all`} />
          <StatTile i={3} href="/admin/projects?overdue=1" tone="red" icon={<TriangleAlert size={22} />} label="Overdue" value={s.overdue} chip={s.overdue ? "past due date" : "none overdue"} />
        </div>

        <div className="gx-row-2">
          <section className="gx-card gx-glass gx-rise" style={rise(4)}>
            <CardHead icon={<Layers size={17} />} title="Portfolio Progress" />
            <div className="gx-progress-line"><Bar value={progress ?? 0} tone="violet" />{progress === null ? <strong className="ga-muted">No tasks yet</strong> : <strong><CountUp value={progress} format={(n) => `${Math.round(n)}%`} /></strong>}</div>
            <p className="ga-small ga-muted gx-progress-note">{s.progress_projects > 0 ? `Average of ${s.progress_projects} ${s.progress_projects === 1 ? "project" : "projects"} with tasks, by task weight. Cancelled projects and projects without tasks are left out.` : "Progress appears once a project has tasks."}</p>
            <ul className="gx-legend gx-legend-row">
              {[["COMPLETED", "Completed"], ["REVIEW", "In review"], ["ACTIVE", "In progress"], ["ON_HOLD", "On hold"], ["PLANNED", "Planned"], ["CANCELLED", "Cancelled"]].map(([st, label]) => <li key={st}><Link className="gx-legend-link" href={`/admin/projects?status=${st}`} aria-label={`${label}: ${byStatus[st] ?? 0} projects. Open the list.`}><i className={`gx-dot gx-stack-${STATUS_TONES[st]}`} />{label}<strong>{byStatus[st] ?? 0}</strong></Link></li>)}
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

        {snapshot && (
          <section className="gx-card gx-glass gx-rise gx-fin-strip" style={rise(6)} aria-label="Financial snapshot">
            <CardHead icon={<Coins size={17} />} title="Financial Snapshot"><Link href="/admin/finance" className="gx-push gx-link" aria-label="Open the Finance page">Open Finance <ArrowUpRight size={14} /></Link></CardHead>
            {snapshot.length ? snapshot.map((m) => {
              const cur = String(m.currency);
              const collectedShare = percentOf(m.collected_minor, m.contract_minor);
              return (
                <div className="gx-fin-currency" key={cur}>
                  {snapshot.length > 1 && <h3 className="gx-currency-title"><span className="gx-cur-badge">{cur}</span>totals</h3>}
                  <div className="gx-fin-cells">
                    <div><span>Contracted</span><strong className="gx-money">{money(m.contract_minor, cur)}</strong></div>
                    <div><span>Collected</span><strong className="gx-money gx-pos">{money(m.collected_minor, cur)}</strong></div>
                    <div><span>Outstanding</span><strong className="gx-money">{money(m.outstanding_minor, cur)}</strong></div>
                    <div><span>Overdue</span><strong className={`gx-money ${BigInt(String(m.overdue_minor)) > BigInt(0) ? "gx-neg" : ""}`}>{money(m.overdue_minor, cur)}</strong></div>
                    <div className="gx-fin-util"><Ring value={collectedShare ?? 0} size={70} stroke={7} label={collectedShare === null ? "Nothing contracted" : `${collectedShare}% of the contracted amount is collected`} /><span><b>Collected share</b><small>of contracted, {cur}</small></span></div>
                  </div>
                </div>
              );
            }) : <p className="gx-empty-line">No financial records yet.</p>}
            {snapshot.length > 1 && <p className="ga-small ga-muted gx-fin-note">Each currency is shown on its own; amounts in different currencies are never added together.</p>}
          </section>
        )}

        <div className="gx-row-2 gx-row-uneven">
          <section className="gx-card gx-glass gx-rise" style={rise(7)}>
            <CardHead icon={<CalendarDays size={17} />} title="Due Soon">{data.dueTasksTotal > 0 && <span className="gx-count-pill" aria-label={`${data.dueTasksTotal} tasks due`}>{data.dueTasksTotal}</span>}</CardHead>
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
            ) : <p className="gx-empty-line">No open tasks due in the next two weeks.</p>}
            {data.dueTasksTotal > 6 && <p className="ga-small ga-muted gx-more-note">Showing 6 of {data.dueTasksTotal}, earliest first.</p>}
          </section>
          <section className="gx-card gx-glass gx-rise gx-milestone-card" style={rise(8)}>
            <Smoke className="gx-smoke-peak" d="M60 360 C 220 350, 330 250, 470 120 C 520 70, 560 60, 600 110 C 650 180, 720 300, 860 340" />
            <CardHead icon={<Flag size={17} />} title="Next Milestone" />
            {milestone && milestoneInfo ? (
              <Link href={`/admin/projects/${milestone.project_id}?tab=tasks`} className="gx-milestone-body">
                <strong className="gx-milestone-title">{milestone.title}</strong>
                <span className="ga-muted">{milestone.project_title}</span>
                <span className="gx-progress-line"><Bar value={milestone.progress ?? 0} /><b>{milestone.progress === null ? "No tasks" : `${milestone.progress}%`}</b></span>
                <span className="gx-milestone-foot">
                  <span><CalendarDays size={14} />Due {formatDate(milestone.due_date)}</span>
                  <span className={`gx-track ${milestoneInfo.risk ? "is-risk" : ""}`}>{milestoneInfo.risk ? <TriangleAlert size={13} /> : <Check size={13} />}{milestoneInfo.label}</span>
                </span>
              </Link>
            ) : <p className="gx-empty-line">No unfinished milestones with a due date.</p>}
            {data.nextMilestonesTotal > 1 && <p className="ga-small ga-muted gx-more-note">{data.nextMilestonesTotal - 1} more unfinished {data.nextMilestonesTotal - 1 === 1 ? "milestone" : "milestones"} after this one.</p>}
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
                <li key={m.id}><Link href="/admin" aria-label={`Message from ${m.name}: ${m.excerpt}. Open the inbox.`}><span className="gp-avatar">{initials(m.name)}</span><span className="gx-li-main"><strong>{m.name}</strong><small>{m.excerpt}</small></span><time className="ga-small ga-muted" suppressHydrationWarning>{ago(m.createdAt)}</time></Link></li>
              ))}</ul>
            </> : <div className="gx-caught-up"><span><Check size={26} /></span><strong>Inbox clear</strong><p className="ga-muted">No website messages waiting for a reply.</p></div>}
          </section>
        )}

        <section className="gx-card gx-glass gx-rise" style={rise(3)}>
          <CardHead icon={<UsersRound size={17} />} title="Assigned to Me"><span className="gx-count-pill" aria-label={`${data.myTasksTotal} open tasks assigned to you`}>{data.myTasksTotal}</span></CardHead>
          {data.myTasks.length ? (
            <ul className="gx-list">{data.myTasks.slice(0, 6).map((t) => <li key={t.id}><Link href={`/admin/projects/${t.project_id}?tab=tasks`}><span className="gx-li-main"><strong>{t.title}</strong><small>{t.project_title}</small></span>{t.due_at ? <Due value={t.due_at} /> : <span className="ga-muted ga-small">No date</span>}</Link></li>)}</ul>
          ) : (
            <div className="gx-caught-up"><span><Check size={26} /></span><strong>You&apos;re all caught up!</strong><p className="ga-muted">No open tasks assigned to you.</p></div>
          )}
          {data.myTasksTotal > 6 && <p className="ga-small ga-muted gx-more-note">Showing 6 of {data.myTasksTotal}, earliest due first.</p>}
        </section>
      </div>

      <section className="gx-card gx-glass gx-rise gx-dash-bottom" style={rise(10)}>
        <CardHead icon={<Clock3 size={17} />} title="Recent Activity" />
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
