import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, CheckCircle2, Circle, ExternalLink, Flag, Globe, KeyRound, MessagesSquare } from "lucide-react";
import { clientPortal } from "@/i18n/client-portal";
import type { Locale } from "@/i18n/translations";
import { clientHome, clientProject, type ClientProjectCard } from "@/lib/client-portal";
import { currentClient } from "@/lib/client-session";
import { DiscussionForm, SignOutButton } from "@/components/client-portal/portal-actions";

/** Server halves of the client portal. Each reads the client session itself and sends unknown visitors to sign in. */

const fmtDate = (locale: Locale, iso: string | null, withTime = false) =>
  iso ? new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en-GB", withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }).format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso)) : "";

async function requireClient(locale: Locale) {
  const client = await currentClient();
  if (!client) redirect(`/${locale}/client`);
  return client;
}

function ProgressRing({ value, label }: { value: number | null; label: string }) {
  const r = 34, c = 2 * Math.PI * r, pct = value ?? 0;
  return (
    <span className="gp-portal-ring" role="img" aria-label={label}>
      <svg viewBox="0 0 80 80" aria-hidden="true">
        <circle cx="40" cy="40" r={r} className="gp-portal-ring-track" />
        <circle cx="40" cy="40" r={r} className="gp-portal-ring-bar" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} />
      </svg>
      <strong>{value == null ? "–" : `${pct}%`}</strong>
    </span>
  );
}

function Links({ p, c }: { p: ClientProjectCard; c: (typeof clientPortal)["en"] }) {
  return (
    <div className="gp-portal-links">
      {p.staging_url
        ? <a href={p.staging_url} target="_blank" rel="noopener noreferrer" className="gp-portal-link"><ExternalLink size={15} aria-hidden="true" />{c.staging}<ArrowUpRight size={14} aria-hidden="true" /></a>
        : null}
      {p.production_url
        ? <a href={p.production_url} target="_blank" rel="noopener noreferrer" className="gp-portal-link is-live"><Globe size={15} aria-hidden="true" />{c.production}<ArrowUpRight size={14} aria-hidden="true" /></a>
        : <span className="gp-portal-link is-off"><Globe size={15} aria-hidden="true" />{c.notLive}</span>}
    </div>
  );
}

export async function ClientDashboard({ locale }: { locale: Locale }) {
  const c = clientPortal[locale];
  const client = await requireClient(locale);
  const { projects, demos } = await clientHome(client);
  const Forward = locale === "ar" ? ArrowLeft : ArrowRight;
  return (
    <section className="gp-page-hero gp-portal">
      <div className="gp-page-inner gp-portal-inner">
        <header className="gp-portal-head">
          <div>
            <span className="gp-page-tag gp-mono">{c.tag}</span>
            <h1 className="gp-display gp-portal-title">{c.hello(client.name)}</h1>
            <p className="gp-page-intro">{c.dashIntro}</p>
          </div>
          <SignOutButton locale={locale} label={c.signOut} />
        </header>

        <h2 className="gp-portal-h2 gp-mono">{c.yourProjects}</h2>
        {!projects.length && <p className="gp-portal-empty">{c.noProjects}</p>}
        <div className="gp-portal-grid">
          {projects.map((p) => (
            <article key={p.id} className="gp-demo-card gp-portal-card">
              <div className="gp-portal-card-top">
                <div>
                  <span className={`gp-portal-status is-${p.status.toLowerCase()}`}>{c.status[p.status] ?? p.status}</span>
                  <h3>{p.title}</h3>
                  {p.due_date && <p className="gp-portal-meta"><CalendarDays size={14} aria-hidden="true" />{c.due(fmtDate(locale, p.due_date))}</p>}
                </div>
                <ProgressRing value={p.progress} label={`${c.progress}: ${p.progress ?? 0}%`} />
              </div>
              <p className="gp-portal-meta">{p.tasks ? c.tasksDone(p.done, p.tasks) : c.noTasks}</p>
              {p.next_milestone && <p className="gp-portal-meta"><Flag size={14} aria-hidden="true" />{c.nextMilestone}: <strong>{p.next_milestone.title}</strong>{p.next_milestone.due_date ? ` · ${fmtDate(locale, p.next_milestone.due_date)}` : ""}</p>}
              <Links p={p} c={c} />
              <Link href={`/${locale}/client/projects/${p.id}`} className="gp-primary gp-portal-open">{c.open}<Forward size={17} aria-hidden="true" /></Link>
            </article>
          ))}
        </div>

        {demos.length > 0 && <>
          <h2 className="gp-portal-h2 gp-mono">{c.yourDemos}</h2>
          <ul className="gp-demo-choices gp-portal-demos">
            {demos.map((d) => (
              <li key={d.id}>
                <a href={d.url} target="_blank" rel="noopener noreferrer" className="gp-demo-choice">
                  <span className="gp-demo-choice-ph" aria-hidden="true"><KeyRound size={20} /></span>
                  <span>
                    <strong>{d.title}</strong>
                    {d.description && <span className="gp-demo-desc">{d.description}</span>}
                    <span className="gp-demo-until gp-mono">{c.until(fmtDate(locale, d.endsAt, true))}</span>
                  </span>
                  <ArrowUpRight size={18} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </>}
      </div>
    </section>
  );
}

const TABS = ["progress", "discussion", "activity"] as const;
type Tab = (typeof TABS)[number];

export async function ClientProjectView({ locale, params, searchParams }: { locale: Locale; params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const c = clientPortal[locale];
  const client = await requireClient(locale);
  const { id } = await params;
  const raw = (await searchParams).tab;
  const tab: Tab = TABS.includes(raw as Tab) ? (raw as Tab) : "progress";
  const data = await clientProject(client, id).catch(() => null);
  if (!data) redirect(`/${locale}/client/dashboard`);
  const { project: p } = data;
  const Back = locale === "ar" ? ArrowRight : ArrowLeft;
  const tabLabel: Record<Tab, string> = { progress: c.tabProgress, discussion: c.tabDiscussion, activity: c.tabActivity };
  const order = ["DONE", "IN_PROGRESS", "TODO", "BLOCKED"];
  const total = order.reduce((n, s) => n + (data.statusCounts[s] ?? 0), 0);

  return (
    <section className="gp-page-hero gp-portal">
      <div className="gp-page-inner gp-portal-inner">
        <header className="gp-portal-head">
          <div>
            <Link href={`/${locale}/client/dashboard`} className="gp-portal-back gp-mono"><Back size={14} aria-hidden="true" />{c.back}</Link>
            <span className={`gp-portal-status is-${p.status.toLowerCase()}`}>{c.status[p.status] ?? p.status}</span>
            <h1 className="gp-display gp-portal-title">{p.title}</h1>
            {p.due_date && <p className="gp-portal-meta"><CalendarDays size={14} aria-hidden="true" />{c.due(fmtDate(locale, p.due_date))}</p>}
          </div>
          <div className="gp-portal-head-side">
            <ProgressRing value={p.progress} label={`${c.progress}: ${p.progress ?? 0}%`} />
            <Links p={p} c={c} />
          </div>
        </header>

        <nav className="gp-portal-tabs" aria-label={p.title}>
          {TABS.map((t) => (
            <Link key={t} href={`/${locale}/client/projects/${p.id}?tab=${t}`} className={t === tab ? "is-on" : ""} aria-current={t === tab ? "page" : undefined} scroll={false}>{tabLabel[t]}</Link>
          ))}
        </nav>

        {tab === "progress" && (
          <div className="gp-portal-panels">
            <article className="gp-demo-card gp-portal-panel">
              <h2 className="gp-portal-h3">{c.progress}</h2>
              <p className="gp-portal-meta">{total ? c.tasksDone(data.statusCounts.DONE ?? 0, total) : c.noTasks}</p>
              {total > 0 && <>
                <div className="gp-portal-stack" aria-hidden="true">
                  {order.map((s) => (data.statusCounts[s] ? <span key={s} className={`is-${s.toLowerCase()}`} style={{ flexGrow: data.statusCounts[s] }} /> : null))}
                </div>
                <ul className="gp-portal-legend">
                  {order.filter((s) => data.statusCounts[s]).map((s) => <li key={s}><i className={`is-${s.toLowerCase()}`} />{c.taskStatus[s]} <strong>{data.statusCounts[s]}</strong></li>)}
                </ul>
              </>}
            </article>
            <article className="gp-demo-card gp-portal-panel">
              <h2 className="gp-portal-h3">{c.milestones}</h2>
              {!data.milestones.length && <p className="gp-portal-empty">{c.noMilestones}</p>}
              <ol className="gp-portal-milestones">
                {data.milestones.map((m) => {
                  const done = m.tasks > 0 && m.done === m.tasks;
                  const pct = m.tasks ? Math.round((100 * m.done) / m.tasks) : 0;
                  return (
                    <li key={m.id} className={done ? "is-done" : ""}>
                      {done ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
                      <span className="gp-portal-ms-main">
                        <strong>{m.title}</strong>
                        <small>{m.due_date ? fmtDate(locale, m.due_date) : ""}{m.tasks ? `${m.due_date ? " · " : ""}${c.tasksDone(m.done, m.tasks)}` : ""}</small>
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
          <article className="gp-demo-card gp-portal-panel">
            <h2 className="gp-portal-h3"><MessagesSquare size={18} aria-hidden="true" />{c.tabDiscussion}</h2>
            <p className="gp-portal-meta">{c.discussionIntro}</p>
            {!data.comments.length && <p className="gp-portal-empty">{c.noComments}</p>}
            <ol className="gp-portal-thread">
              {data.comments.map((m) => (
                <li key={m.id} className={m.mine ? "is-mine" : m.fromClient ? "is-client" : "is-team"}>
                  <header><strong>{m.mine ? c.you : m.author}</strong>{!m.fromClient && <span className="gp-portal-badge gp-mono">{c.team}</span>}<time dateTime={m.created_at}>{fmtDate(locale, m.created_at, true)}</time>{m.edited && <em>{c.edited}</em>}</header>
                  <p>{m.body ?? <em>{c.removed}</em>}</p>
                </li>
              ))}
            </ol>
            <DiscussionForm projectId={p.id} placeholder={c.write} send={c.send} sending={c.sending} signInAgain={c.signedOut} />
          </article>
        )}

        {tab === "activity" && (
          <article className="gp-demo-card gp-portal-panel">
            <h2 className="gp-portal-h3">{c.tabActivity}</h2>
            {!data.activity.length && <p className="gp-portal-empty">{c.noActivity}</p>}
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
      </div>
    </section>
  );
}
