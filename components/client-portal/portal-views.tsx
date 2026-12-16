import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, CheckCircle2, Circle, ExternalLink, Flag, Folder, FolderOpen, Globe, Lock, MessagesSquare, MonitorPlay, Route, Sparkles } from "lucide-react";
import { CountUp, Ring, Sparkline } from "@/components/admin/motion";
import { DiscussionPanel } from "@/components/client-portal/portal-discussion";
import { PageArrived } from "@/components/client-portal/portal-motion";
import { PortalNav } from "@/components/client-portal/portal-nav";
import { clientPortal, type ClientPortalCopy } from "@/i18n/client-portal";
import type { Locale } from "@/i18n/translations";
import { clientProject, clientProjects, clientPulse, grantedDemos, portalHome, type ClientDemo, type ClientFolder, type ClientProjectCard, type ClientSession } from "@/lib/client-portal";
import { currentViewer } from "@/lib/client-session";

/**
 * Server halves of the client portal. Each reads the session itself, sends unknown visitors to sign in, and sends
 * someone without a project from the project sections to their demos.
 */

const fmtDate = (locale: Locale, iso: string | null, withTime = false) =>
  iso ? new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en-GB", withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }).format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso)) : "";

// the same custom properties as rise() in components/admin/motion.tsx and hueStyle() in project-folders.tsx, which are client code
const rise = (i: number) => ({ "--i": Math.min(i, 14) }) as CSSProperties;
const hueStyle = (hue: number) => ({ "--fh": hue }) as CSSProperties;

async function requireViewer(locale: Locale) {
  const viewer = await currentViewer();
  if (!viewer) redirect(`/${locale}/client`);
  return viewer;
}
/** The client and their projects; at least one. */
async function requireProjects(locale: Locale): Promise<{ client: ClientSession; projects: ClientProjectCard[] }> {
  const { client } = await requireViewer(locale);
  const projects = client ? await clientProjects(client) : [];
  if (!client || !projects.length) redirect(`/${locale}/client/demos`);
  return { client, projects };
}

export async function PortalSide({ locale }: { locale: Locale }) {
  const viewer = await currentViewer();
  if (!viewer) return null; // the page itself sends them to sign in
  const locked = !viewer.client || !(await clientProjects(viewer.client)).length;
  return <PortalNav locale={locale} name={viewer.name} locked={locked} />;
}

export function PortalLoading() {
  return (
    <section className="cp-page" aria-busy="true">
      <div className="cp-skel cp-skel-title" />
      <div className="cp-grid">{[0, 1, 2].map((i) => <div key={i} className="cp-skel cp-skel-card" />)}</div>
    </section>
  );
}

/** The frame of every page. Give it a `key` where only the address' query changes, so the new view arrives like a page. */
function PortalPage({ title, intro, before, children }: { title: ReactNode; intro?: ReactNode; before?: ReactNode; children: ReactNode }) {
  return (
    <section className="cp-page">
      <PageArrived />
      <header className="cp-head gx-rise">{before && <div className="cp-before">{before}</div>}<h1>{title}</h1>{intro && <div className="ga-muted">{intro}</div>}</header>
      {children}
    </section>
  );
}

const Status = ({ p, c }: { p: ClientProjectCard; c: ClientPortalCopy }) => <span className={`gx-status gx-status-${p.status.toLowerCase()}`}>{c.status[p.status] ?? p.status}</span>;
const LiveStatus = ({ p, c }: { p: ClientProjectCard; c: ClientPortalCopy }) => <span className={`gx-status ${p.production_url ? "gx-status-completed" : "gx-status-planned"}`}>{p.production_url ? c.live : c.building}</span>;

function Links({ p, c }: { p: ClientProjectCard; c: ClientPortalCopy }) {
  if (!p.production_url && !p.staging_url) return null;
  return (
    <div className="cp-links">
      {p.production_url && <a href={p.production_url} target="_blank" rel="noopener noreferrer" className="ga-btn ga-btn-primary"><Globe size={15} aria-hidden="true" />{c.production}<ArrowUpRight size={14} aria-hidden="true" /></a>}
      {p.staging_url && <a href={p.staging_url} target="_blank" rel="noopener noreferrer" className="ga-btn ga-btn-ghost"><ExternalLink size={15} aria-hidden="true" />{c.staging}<ArrowUpRight size={14} aria-hidden="true" /></a>}
    </div>
  );
}

function ProjectCard({ p, c, locale, index }: { p: ClientProjectCard; c: ClientPortalCopy; locale: Locale; index: number }) {
  const Forward = locale === "ar" ? ArrowLeft : ArrowRight;
  return (
    <article className="gx-card gx-glass gx-rise cp-card" style={rise(index)}>
      <div className="cp-card-top">
        <div>
          <Status p={p} c={c} />
          <h2>{p.title}</h2>
          {p.due_date && <p className="cp-meta"><CalendarDays size={14} aria-hidden="true" />{c.due(fmtDate(locale, p.due_date))}</p>}
        </div>
        <Ring value={p.progress} size={78} stroke={7} label={`${c.progress}: ${p.progress ?? 0}%`} />
      </div>
      <p className="cp-meta">{p.tasks ? c.tasksDone(p.done, p.tasks) : c.noTasks}</p>
      {p.next_milestone && <p className="cp-meta"><Flag size={14} aria-hidden="true" />{c.nextMilestone}: <strong>{p.next_milestone.title}</strong>{p.next_milestone.due_date ? ` · ${fmtDate(locale, p.next_milestone.due_date)}` : ""}</p>}
      <Link href={`/${locale}/client/projects/${p.id}`} className="ga-btn ga-btn-ghost cp-card-go">{c.open}<Forward size={15} aria-hidden="true" /></Link>
    </article>
  );
}

/** The start page: the welcome, and a way into each section. */
export async function WelcomeView({ locale }: { locale: Locale }) {
  const c = clientPortal[locale], base = `/${locale}/client`;
  const viewer = await requireViewer(locale);
  const { projects, demos, folders } = await portalHome(viewer);
  const locked = !projects.length, live = projects.filter((p) => p.production_url).length;
  const tiles = [
    { href: `${base}/demos`, label: c.demos, Icon: MonitorPlay, value: demos.length, note: demos.length ? c.demoCount(demos.length) : c.noDemos, tone: "", free: true },
    { href: `${base}/progress`, label: c.development, Icon: Route, value: projects.length, note: c.projectCount(projects.length), tone: "gx-tone-blue" },
    { href: `${base}/intelligence`, label: c.intelligence, Icon: Sparkles, value: live, note: c.liveCount(live), tone: "gx-tone-violet" },
    { href: `${base}/solutions`, label: c.solutions, Icon: Globe, value: projects.length, note: c.liveCount(live), tone: "gx-tone-green" },
  ];
  return (
    <PortalPage before={<span className="gx-eyebrow">{c.hello(viewer.name)}</span>} title={<>{c.welcomeTo} <span className="gx-grad">{c.portalName}</span></>} intro={locked ? c.demosIntro : c.dashIntro}>
      <div className="cp-tiles">
        {tiles.map(({ href, label, Icon, value, note, tone, free }, i) => {
          const inside = <><span className="gx-kpi-icon"><Icon size={18} aria-hidden="true" /></span><span className="gx-kpi-label">{label}</span></>;
          return locked && !free
            ? <div key={href} className="gx-kpi gx-glass gx-rise cp-tile is-locked" style={rise(i + 1)}>{inside}<Lock size={20} className="cp-tile-lock" aria-hidden="true" /><small>{c.locked}</small></div>
            : <Link key={href} href={href} className={`gx-kpi gx-glass gx-rise cp-tile ${tone}`} style={rise(i + 1)}>{inside}<strong className="gx-kpi-value"><CountUp value={value} /></strong><small>{note}</small></Link>;
        })}
      </div>
      {locked && <p className="cp-note gx-rise" style={rise(5)}><Lock size={15} aria-hidden="true" />{c.lockedNote}</p>}
      {projects.length > 0 && <>
        <h2 className="cp-h2 gx-rise">{c.yourProjects}</h2>
        <div className="cp-grid">{projects.map((p, i) => <ProjectCard key={p.id} p={p} c={c} locale={locale} index={i + 5} />)}</div>
      </>}
      {(demos.length > 0 || folders.length > 0) && <>
        <h2 className="cp-h2 gx-rise">{c.yourDemos}</h2>
        <DemoShelf demos={demos} folders={folders} c={c} locale={locale} from={6 + projects.length} />
      </>}
    </PortalPage>
  );
}

/** Folders first, as on the team's Demos page, then the demos that were opened one by one. */
function DemoShelf({ demos, folders, c, locale, from = 1 }: { demos: ClientDemo[]; folders: ClientFolder[]; c: ClientPortalCopy; locale: Locale; from?: number }) {
  const loose = demos.filter((d) => !d.folderId);
  return <>
    {folders.length > 0 && <div className="gx-fcards">{folders.map((f, i) => <FolderCard key={f.id} folder={f} demos={demos.filter((d) => d.folderId === f.id)} c={c} locale={locale} index={from + i} />)}</div>}
    {folders.length > 0 && loose.length > 0 && <h2 className="cp-h2 gx-rise">{c.moreDemos}</h2>}
    <DemoGrid demos={loose} c={c} locale={locale} from={from + folders.length} />
  </>;
}

/** The folder card of the admin's Demos page (styles: .gx-fcard in app/admin/glass.css). */
function FolderCard({ folder, demos, c, locale, index }: { folder: ClientFolder; demos: ClientDemo[]; c: ClientPortalCopy; locale: Locale; index: number }) {
  const Forward = locale === "ar" ? ArrowLeft : ArrowRight, sheets = demos.slice(0, 3);
  return (
    <article className="gx-fcard gx-rise" style={{ ...hueStyle(folder.hue), ...rise(index) }}>
      <span className="gx-fcard-back" aria-hidden="true" />
      <span className="gx-fcard-papers" aria-hidden="true" style={{ "--sheets": sheets.length } as CSSProperties}>{sheets.map((d, n) => <span key={d.id} className="gx-fcard-paper" style={{ "--n": n } as CSSProperties}>{d.title}</span>)}</span>
      <div className="gx-fcard-front">
        <div className="gx-fcard-head">
          <span className="gx-fcard-icon" aria-hidden="true"><Folder size={18} className="gx-fcard-closed" /><FolderOpen size={18} className="gx-fcard-opened" /></span>
          <h3>{folder.name}</h3><b>{demos.length}</b>
        </div>
        <ul className="gx-fcard-items">
          {demos.slice(0, 4).map((d) => <li key={d.id}>{d.title}</li>)}
          {demos.length > 4 && <li className="gx-fcard-more">{c.more(demos.length - 4)}</li>}
        </ul>
        <span className="gx-fcard-cta">{c.openFolder}<Forward size={14} aria-hidden="true" /></span>
      </div>
      <Link href={`/${locale}/client/demos?folder=${folder.id}`} className="gx-fcard-open" aria-label={`${c.openFolder}: ${folder.name} (${demos.length})`} />
    </article>
  );
}

function DemoGrid({ demos, c, locale, from }: { demos: ClientDemo[]; c: ClientPortalCopy; locale: Locale; from: number }) {
  if (!demos.length) return null;
  return (
    <div className="cp-grid">
      {demos.map((d, i) => (
        <a key={d.id} href={d.url} target="_blank" rel="noopener noreferrer" className="gx-glass gx-rise cp-demo" style={rise(from + i)}>
          <span className="cp-demo-cover">
            {d.imageUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={d.imageUrl} alt="" />
              : <MonitorPlay size={30} aria-hidden="true" />}
          </span>
          <span className="cp-demo-body">
            <strong>{d.title}</strong>
            {d.description && <span className="ga-muted">{d.description}</span>}
            <small>{c.until(fmtDate(locale, d.endsAt, true))}</small>
            <span className="gx-link">{c.openDemo}<ArrowUpRight size={14} aria-hidden="true" /></span>
          </span>
        </a>
      ))}
    </div>
  );
}

type Search = Promise<Record<string, string | string[] | undefined>>;

export async function DemosView({ locale, searchParams }: { locale: Locale; searchParams: Search }) {
  const c = clientPortal[locale];
  const viewer = await requireViewer(locale);
  const { demos, folders } = await grantedDemos(viewer.grants);
  const asked = (await searchParams).folder;
  const folder = folders.find((f) => f.id === asked); // only a folder that was opened for this person
  if (folder) {
    const Back = locale === "ar" ? ArrowRight : ArrowLeft, inside = demos.filter((d) => d.folderId === folder.id);
    return (
      <PortalPage key={folder.id} title={<span className="cp-folder-title" style={hueStyle(folder.hue)}><FolderOpen size={30} aria-hidden="true" />{folder.name}</span>} intro={inside.length ? c.demoCount(inside.length) : undefined}
        before={<Link href={`/${locale}/client/demos`} className="gx-link"><Back size={14} aria-hidden="true" />{c.allDemos}</Link>}>
        {inside.length ? <DemoGrid demos={inside} c={c} locale={locale} from={1} /> : <p className="gx-empty-line">{c.emptyFolder}</p>}
      </PortalPage>
    );
  }
  return (
    <PortalPage key="all" title={c.demos} intro={c.demosIntro}>
      {demos.length || folders.length ? <DemoShelf demos={demos} folders={folders} c={c} locale={locale} /> : <p className="gx-empty-line">{c.noDemos}</p>}
    </PortalPage>
  );
}

export async function ProgressView({ locale }: { locale: Locale }) {
  const c = clientPortal[locale], { projects } = await requireProjects(locale);
  return <PortalPage title={c.development} intro={c.developmentIntro}><div className="cp-grid">{projects.map((p, i) => <ProjectCard key={p.id} p={p} c={c} locale={locale} index={i + 1} />)}</div></PortalPage>;
}

/** What is really known about a solution today: whether it is live, and the team's recorded work. AI usage says it is not connected. */
export async function IntelligenceView({ locale }: { locale: Locale }) {
  const c = clientPortal[locale], { client, projects } = await requireProjects(locale);
  const pulse = await clientPulse(client);
  return (
    <PortalPage title={c.intelligence} intro={c.intelligenceIntro}>
      <div className="cp-grid">
        {projects.map((p, i) => {
          const days = pulse.get(p.id) ?? Array<number>(30).fill(0), total = days.reduce((a, b) => a + b, 0);
          return (
            <article key={p.id} className="gx-card gx-glass gx-rise cp-card" style={rise(i + 1)}>
              <div className="cp-card-top"><h2>{p.title}</h2><LiveStatus p={p} c={c} /></div>
              <div className="cp-pulse"><p className="cp-meta">{c.pulse}<strong className="gx-push">{c.steps(total)}</strong></p><Sparkline values={days} label={`${c.pulse}: ${c.steps(total)}`} /></div>
              <div className="cp-quiet"><strong><Sparkles size={15} aria-hidden="true" />{c.aiUsage}</strong><p className="ga-muted">{c.aiUsageNote}</p></div>
            </article>
          );
        })}
      </div>
    </PortalPage>
  );
}

export async function SolutionsView({ locale }: { locale: Locale }) {
  const c = clientPortal[locale], { projects } = await requireProjects(locale);
  const Forward = locale === "ar" ? ArrowLeft : ArrowRight;
  return (
    <PortalPage title={c.solutions} intro={c.solutionsIntro}>
      <div className="cp-grid">
        {projects.map((p, i) => (
          <article key={p.id} className="gx-card gx-glass gx-rise cp-card" style={rise(i + 1)}>
            <div className="cp-card-top"><h2>{p.title}</h2><LiveStatus p={p} c={c} /></div>
            {p.production_url || p.staging_url ? <Links p={p} c={c} /> : <p className="cp-meta">{c.nothingToOpen}</p>}
            <Link href={`/${locale}/client/projects/${p.id}`} className="gx-link">{c.followProgress}<Forward size={14} aria-hidden="true" /></Link>
          </article>
        ))}
      </div>
    </PortalPage>
  );
}

const TABS = ["progress", "discussion", "activity"] as const;
type Tab = (typeof TABS)[number];

export async function ClientProjectView({ locale, params, searchParams }: { locale: Locale; params: Promise<{ id: string }>; searchParams: Search }) {
  const c = clientPortal[locale];
  const { client } = await requireViewer(locale);
  if (!client) redirect(`/${locale}/client/demos`);
  const { id } = await params;
  const raw = (await searchParams).tab;
  const tab: Tab = TABS.includes(raw as Tab) ? (raw as Tab) : "progress";
  const data = await clientProject(client, id).catch(() => null);
  if (!data) redirect(`/${locale}/client/progress`);
  const { project: p } = data;
  const Back = locale === "ar" ? ArrowRight : ArrowLeft;
  const tabLabel: Record<Tab, string> = { progress: c.tabProgress, discussion: c.tabDiscussion, activity: c.tabActivity };
  const order = ["DONE", "IN_PROGRESS", "TODO", "BLOCKED"];
  const total = order.reduce((n, s) => n + (data.statusCounts[s] ?? 0), 0);

  return (
    <PortalPage key={tab} title={p.title} before={<><Link href={`/${locale}/client/progress`} className="gx-link"><Back size={14} aria-hidden="true" />{c.back}</Link><Status p={p} c={c} /></>}
      intro={p.due_date && <span className="cp-meta"><CalendarDays size={14} aria-hidden="true" />{c.due(fmtDate(locale, p.due_date))}</span>}>
      <div className="cp-project-bar gx-rise" style={rise(1)}>
        <nav className="cp-seg" aria-label={p.title}>
          {TABS.map((t) => (
            <Link key={t} href={`/${locale}/client/projects/${p.id}?tab=${t}`} className={t === tab ? "is-on" : ""} aria-current={t === tab ? "page" : undefined} scroll={false} data-keep-scroll="1">{tabLabel[t]}</Link>
          ))}
        </nav>
        <Links p={p} c={c} />
        <Ring value={p.progress} size={72} label={`${c.progress}: ${p.progress ?? 0}%`} />
      </div>

      {tab === "progress" && (
        <div className="gp-portal-panels">
          <article className="gx-card gx-glass gx-rise gp-portal-panel" style={rise(2)}>
            <h2 className="gp-portal-h3">{c.progress}</h2>
            <p className="cp-meta">{total ? c.tasksDone(data.statusCounts.DONE ?? 0, total) : c.noTasks}</p>
            {total > 0 && <>
              <div className="gp-portal-stack" aria-hidden="true">
                {order.map((s) => (data.statusCounts[s] ? <span key={s} className={`is-${s.toLowerCase()}`} style={{ flexGrow: data.statusCounts[s] }} /> : null))}
              </div>
              <ul className="gp-portal-legend">
                {order.filter((s) => data.statusCounts[s]).map((s) => <li key={s}><i className={`is-${s.toLowerCase()}`} />{c.taskStatus[s]} <strong>{data.statusCounts[s]}</strong></li>)}
              </ul>
            </>}
          </article>
          <article className="gx-card gx-glass gx-rise gp-portal-panel" style={rise(2)}>
            <h2 className="gp-portal-h3">{c.milestones}</h2>
            {!data.milestones.length && <p className="gx-empty-line">{c.noMilestones}</p>}
            <ol className="gp-portal-milestones">
              {data.milestones.map((m) => {
                const done = m.tasks > 0 && m.done === m.tasks;
                const pct = m.progress ?? 0; // weighted like the project's progress; the counts below are secondary
                return (
                  <li key={m.id} className={done ? "is-done" : ""}>
                    {done ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
                    <span className="gp-portal-ms-main">
                      <strong>{m.title}</strong>
                      <small>{m.due_date ? fmtDate(locale, m.due_date) : ""}{m.progress != null ? `${m.due_date ? " · " : ""}${m.progress}%` : ""}{m.tasks ? ` · ${c.tasksDone(m.done, m.tasks)}` : ""}</small>
                      <span className="gp-portal-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </article>
        </div>
      )}

      {tab === "discussion" && (
        <article className="gx-card gx-glass gx-rise gp-portal-panel" style={rise(2)}>
          <h2 className="gp-portal-h3"><MessagesSquare size={18} aria-hidden="true" />{c.tabDiscussion}</h2>
          <p className="cp-meta">{c.discussionIntro}</p>
          <DiscussionPanel projectId={p.id} locale={locale} initial={{ comments: data.comments, hasMore: data.commentsHasMore, nextCursor: data.commentsCursor }}
            labels={{ you: c.you, team: c.team, edited: c.edited, removed: c.removed, noComments: c.noComments, write: c.write, send: c.send, sending: c.sending, signedOut: c.signedOut, loadEarlier: c.loadEarlier, loadingEarlier: c.loadingEarlier, loadFailed: c.loadFailed, retry: c.retry }} />
        </article>
      )}

      {tab === "activity" && (
        <article className="gx-card gx-glass gx-rise gp-portal-panel" style={rise(2)}>
          <h2 className="gp-portal-h3">{c.tabActivity}</h2>
          {!data.activity.length && <p className="gx-empty-line">{c.noActivity}</p>}
          <ol className="gp-portal-activity">
            {data.activity.map((a) => (
              <li key={a.id}>
                <span className="gp-portal-dot" aria-hidden="true" />
                <span>
                  <strong>{c.actions[a.action] ?? a.action}</strong>
                  {a.detail && <> · {a.action === "task.updated" ? (c.taskStatus[a.detail] ?? a.detail) : a.detail}</>}
                  <small>{a.who ?? c.someone} · {fmtDate(locale, a.created_at, true)}</small>
                </span>
              </li>
            ))}
          </ol>
        </article>
      )}
    </PortalPage>
  );
}
