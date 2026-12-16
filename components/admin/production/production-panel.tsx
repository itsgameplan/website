"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, CircleCheck, Gauge, Search } from "lucide-react";
import { ago, Empty, ErrorNote, Rows, Tag, useApi } from "@/components/admin/intelligence/shared";
import { rise } from "@/components/admin/motion";
import { BarList, DayChart, Meter } from "@/components/admin/production/charts";
import { amounts, budgetSub, Card, category, Change, chartMoney, costChange, costGaps, CostNote, Filters, GAPS, Kpi, num, pct, periodText, short, StateTag, TONES, useFilterQuery } from "@/components/admin/production/parts";
import { concerns, isSort, portfolio, SORTS, unknownSpend, type SortKey } from "@/components/admin/production/rows";
import { ScopeSwitch } from "@/components/admin/production/scope-switch";
import { setUrlParams } from "@/components/admin/url-state";
import { COMPLEXITY_INFO } from "@/lib/telemetry/classification";
import { formatPico, picoToNumber } from "@/lib/telemetry/metrics";
import type { Overview, PortfolioRow } from "@/lib/telemetry/reporting";

const LINK_KEYS = ["range", "from", "to", "environment", "provider", "model"] as const;

/** Production Intelligence over all projects: what clients' AI products cost, how they are used and which need a look. */
export function ProductionPanel() {
  const query = useFilterQuery(), { data, error, loading } = useApi<Overview>(`/api/admin/production?${query}`), carry = useFilterQuery(LINK_KEYS);
  const link = (id: string, view = "overview") => `/admin/projects/${id}?tab=ai&view=${view}${view === "overview" && carry ? `&${carry}` : ""}`;
  return <section className="ga-pad gx-page gi-page">
    <header className="ga-head gx-rise"><div><h1>Production Intelligence</h1></div></header>
    <ScopeSwitch current="production" />
    <Filters period={data?.period ?? null} choices={data?.choices ?? null} />
    <ErrorNote message={error} />
    {!data ? !error && <Rows count={3} tall /> : !data.choices.projects.length
      ? <div className="gp-section gx-glass"><Empty icon={<Gauge size={26} aria-hidden="true" />}>None of your projects is marked as using AI. Open a project, choose its AI tab and answer whether its product uses AI.</Empty></div>
      : <div className="pi-stack" aria-busy={loading}><Figures data={data} /><div className="pi-grid"><Spend data={data} /><Attention rows={data.rows} link={link} /></div><Table data={data} link={link} /><div className="pi-grid"><Costs data={data} link={link} /><Intents data={data} /></div></div>}
  </section>;
}

function Figures({ data: d }: { data: Overview }) {
  const u = d.totals.usage, spent = amounts(u ? u.cost : d.finance === "NONE" ? null : [], u), m = d.month, gaps = u ? costGaps(u) : [], some = d.finance === "SOME" ? "Only projects whose finances you can see" : null;
  const main = m?.budgets[0], expected = m ? amounts(m.projected) : null;
  return <>
    <div className="pi-kpis gx-rise" style={rise(1)}>
      <Kpi label="Active AI projects" value={d.totals.active} sub={`of ${d.totals.projects} with AI`} />
      {d.finance !== "NONE" && <Kpi label="AI spend" value={u ? <>{gaps.length > 0 && u.cost?.length ? "At least " : ""}{spent.main}</> : "No data"} sub={<>{spent.rest.map((s) => <span key={s}>and {s}</span>)}<Change value={costChange(d.comparison, u?.cost?.[0]?.currency)} c={d.comparison} />{some && <span>{some}</span>}</>} />}
      <Kpi label="Tokens" value={u ? short(u.tokens) : "No data"} title={u ? num(u.tokens) : undefined} sub={<>{u && <span>{num(u.calls)} calls</span>}<Change value={d.comparison?.tokens ?? null} c={d.comparison} /></>} />
      {m && <Kpi label="Budget used this month" value={main ? pct(main.percent) : m.withBudget ? "No data" : "No budgets set"} sub={m.withBudget > 0 && <>{m.budgets.map((b) => <span key={b.currency}>{formatPico(b.used, b.currency)} of {formatPico(b.budget, b.currency)}</span>)}<span>{m.withBudget} of {d.totals.projects} projects have a budget{m.unknown > 0 && `, ${m.unknown} without data and left out`}</span></>}>
        {main && <Meter percent={main.percent} label="Budget used this month" tone={main.percent !== null && main.percent > 100 ? "over" : "ok"} />}</Kpi>}
      {expected && <Kpi label="Expected by month end" value={m!.projected.length ? expected.main : "No usage yet"} sub={<>{expected.rest.map((s) => <span key={s}>and {s}</span>)}{m!.unprojected > 0 && <span>{m!.unprojected} {m!.unprojected === 1 ? "project is" : "projects are"} counted at spend so far: too little data</span>}</>} />}
      <Kpi label="Tasks completed" value={d.totals.rates ? pct(d.totals.rates.success) : "Not available"} sub={!d.totals.rates ? "Not known per provider or model" : d.totals.rates.eligible ? `of ${num(d.totals.rates.eligible)} that ended or were left` : "No application reports how tasks end"} />
    </div>
    <dl className="pi-strip gx-glass gx-rise" style={rise(2)}>
      <div><dt>Period</dt><dd>{periodText(d.period)}</dd></div><div><dt>Calls</dt><dd>{u ? num(u.calls) : "No data"}</dd></div><div><dt>Applications monitored</dt><dd>{d.totals.deployments}</dd></div>
      {m && <><div><dt>Near budget</dt><dd>{m.near}</dd></div><div><dt>At or over budget</dt><dd>{m.over}</dd></div></>}
      <div><dt>Calls without a price</dt><dd>{u ? num(u.unpriced) : "No data"}</dd></div><div><dt>Projects without data</dt><dd>{d.rows.filter((r) => !r.usage || r.state === "STALE").length}</dd></div>
    </dl>
  </>;
}

function Spend({ data: d }: { data: Overview }) {
  const currency = d.totals.usage?.cost?.[0]?.currency, others = (d.totals.usage?.cost?.length ?? 0) > 1, days = d.days.map((x) => x.day), unfinished = d.period.today;
  if (!currency) return <Card title="Calls per day" wide><DayChart kind="columns" days={days} unfinished={unfinished} label="Calls per day" series={[{ key: "calls", label: "Calls", slot: 1, values: d.days.map((x) => (x.known ? x.usage.calls : null)) }]} format={num} axis={short} emptyText="No usage data for these days." /></Card>;
  return <Card title="Spend per day" wide note={others ? `In ${currency}. Other currencies are not drawn.` : undefined}>
    <DayChart kind="columns" days={days} unfinished={unfinished} label={`Spend per day in ${currency}`} series={[{ key: "cost", label: "Spend", slot: 1, values: d.days.map((x) => (x.known ? picoToNumber(x.usage.cost?.find((m) => m.currency === currency)?.pico ?? "0") : null)) }]} format={chartMoney(currency)} axis={short} />
    <CostNote u={d.totals.usage!} />
  </Card>;
}

function Attention({ rows, link }: { rows: PortfolioRow[]; link: (id: string, view?: string) => string }) {
  const list = rows.flatMap((r) => concerns(r).map((c) => ({ r, c }))).sort((a, b) => a.c.level - b.c.level), shown = list.slice(0, 7);
  return <Card title="Needs attention">
    {!list.length ? <p className="pi-calm"><CircleCheck size={18} aria-hidden="true" />Nothing right now.</p>
      : <ul className="pi-concerns">{shown.map(({ r, c }) => <li key={`${r.id}${c.text}`}><Link href={link(r.id, c.view)} prefetch={false}><strong>{r.title}</strong><span>{c.text}</span></Link><Tag tone={(["red", "amber", "muted"] as const)[c.level]}>{["Act", "Watch", "Set up"][c.level]}</Tag></li>)}</ul>}
    {list.length > shown.length && <p className="pi-note">And {list.length - shown.length} more. The table below shows every project.</p>}
  </Card>;
}

function Costs({ data: d, link }: { data: Overview; link: (id: string) => string }) {
  const currency = d.totals.usage?.cost?.[0]?.currency;
  const of = (r: PortfolioRow) => (currency ? r.usage?.cost?.find((m) => m.currency === currency)?.pico : undefined);
  const items = d.rows.flatMap((r) => { const pico = of(r); return currency ? pico ? [{ key: r.id, label: r.title, value: picoToNumber(pico), text: formatPico(pico, currency), href: link(r.id) }] : [] : r.usage?.calls ? [{ key: r.id, label: r.title, value: r.usage.calls, text: num(r.usage.calls), href: link(r.id) }] : []; }).sort((a, b) => b.value - a.value);
  return <Card title={currency ? "Spend by project" : "Calls by project"} note={currency && d.totals.usage!.cost!.length > 1 ? `In ${currency} only` : undefined}><BarList items={items} label="Projects" max={6} emptyText="No usage in this period." /></Card>;
}

function Intents({ data: d }: { data: Overview }) {
  return <Card title="What people ask for" note={d.intentUnit === "workflows" ? "Share of all tasks" : "Share of all requests"}>
    {d.totals.rates === null ? <p className="pi-empty">Not known per provider or model. Clear those filters to see it.</p>
      : <BarList items={d.intents.map((i) => ({ key: i.code, label: category(i.code), value: i.count, text: `${i.share}%`, detail: `${num(i.count)} ${d.intentUnit === "workflows" ? "tasks" : "requests"}` }))} label="Intents" emptyText="No application has reported what people ask for in this period." />}
  </Card>;
}

/* ───────────── table ───────────── */

function Table({ data, link }: { data: Overview; link: (id: string, view?: string) => string }) {
  const search = useSearchParams(), wanted = search.get("sort"), sort: SortKey = isSort(wanted) ? wanted : "title", desc = search.get("dir") === "desc", q = search.get("q") ?? "";
  const t = portfolio(data.rows, { q, sort, desc, page: Number(search.get("page")) || 1 }), money = data.finance !== "NONE";
  const order = (key: SortKey, down: boolean) => setUrlParams({ sort: key === "title" ? null : key, dir: down ? "desc" : null, page: null });
  const head = (key: SortKey, text = SORTS[key][0]) => { const on = sort === key, Icon = desc ? ArrowDown : ArrowUp; return <th scope="col" aria-sort={on ? desc ? "descending" : "ascending" : undefined}><button type="button" onClick={() => order(key, on ? !desc : !["title", "state"].includes(key))}>{text}{on && <Icon size={12} aria-hidden="true" />}</button></th>; };
  const keys = (Object.keys(SORTS) as SortKey[]).filter((k) => money || !["cost", "budget", "remaining", "used", "projected"].includes(k));
  return <section className="gp-section gx-glass pi-card is-wide" aria-labelledby="pi-projects">
    <header><div><h2 id="pi-projects">Projects</h2>{money && <p>Calls, tokens and spend are for {periodText(data.period)}. Budgets are for this month in production.</p>}</div></header>
    <div className="pi-tools">
      <label className="ga-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label="Search projects and clients" placeholder="Search project or client" value={q} onChange={(e) => setUrlParams({ q: e.target.value || null, page: null })} /></label>
      <select aria-label="Sort by" value={sort} onChange={(e) => order(e.target.value as SortKey, desc)}>{keys.map((k) => <option key={k} value={k}>Sort by {k === "complexity" ? "AI level" : SORTS[k][0].toLowerCase()}</option>)}</select>
      <button type="button" className="ga-btn ga-btn-ghost gx-chip-btn" onClick={() => order(sort, !desc)}>{desc ? "Descending" : "Ascending"}</button>
    </div>
    {!t.rows.length ? <p className="pi-empty">No project matches.</p> : <table className="pi-projects">
      <thead><tr>{head("title")}{head("state")}{head("calls")}{head("tokens")}{money && <>{head("cost")}{head("used", "Budget used")}{head("remaining", "Left")}{head("projected", "Expected")}</>}</tr></thead>
      <tbody>{t.rows.map((r) => <Row key={r.id} r={r} href={link(r.id)} money={money} />)}</tbody>
    </table>}
    {t.pages > 1 && <nav className="ga-pager" aria-label="Pages"><button type="button" className="ga-btn ga-btn-ghost" disabled={t.page === 1} onClick={() => setUrlParams({ page: t.page === 2 ? null : t.page - 1 }, "push")}><ChevronLeft size={14} />Previous</button><span>Page {t.page} of {t.pages}, {t.found} projects</span><button type="button" className="ga-btn ga-btn-ghost" disabled={t.page === t.pages} onClick={() => setUrlParams({ page: t.page + 1 }, "push")}>Next<ChevronRight size={14} /></button></nav>}
  </section>;
}

function Row({ r, href, money }: { r: PortfolioRow; href: string; money: boolean }) {
  const f = r.month.finance, b = f?.money, currency = f?.budget?.currency ?? "", spent = amounts(r.usage ? r.usage.cost : [], r.usage), gaps = r.usage ? costGaps(r.usage) : [], ahead = f ? f.projected ? amounts(f.projected).main : GAPS[r.month.gap ?? "NO_DATA"] : null;
  const unknown = unknownSpend(r.month), none = <span className="ga-muted">No data</span>;
  return <tr>
    <th scope="row"><Link href={href} prefetch={false}>{r.title}</Link><small>{r.client} · AI level {COMPLEXITY_INFO[r.complexity].label.toLowerCase()}</small></th>
    <td data-label="Status"><span><StateTag state={r.state} refused={r.refused} /><small>{r.deployments.active} of {r.deployments.total} {r.deployments.total === 1 ? "application" : "applications"} active{r.lastReceived && <>, last data {ago(r.lastReceived)}</>}</small></span></td>
    <td data-label="Calls">{r.usage ? num(r.usage.calls) : none}</td>
    <td data-label="Tokens">{r.usage ? <span title={num(r.usage.tokens)}>{short(r.usage.tokens)}</span> : none}</td>
    {money && <>
      <td data-label="Spend">{!r.usage ? none : <span>{spent.main}{spent.rest.map((s) => <small key={s}>and {s}</small>)}{gaps.length > 0 && r.usage.cost && <small title={gaps.join(", ")}>incomplete</small>}</span>}</td>
      <td data-label="Budget used">{b && unknown ? <span className="ga-muted">No data<small>budget {formatPico(b.budget, currency)}</small></span> : b ? <span className="pi-used"><span>{b.percent === null ? "Budget is 0" : `${b.percent}%`}<small>of {formatPico(b.budget, currency)}</small></span><Meter percent={b.percent} label={`${r.title}: budget used`} tone={TONES[b.level]} /></span> : <span className="ga-muted">{f ? "No budget" : "Not shown to you"}</span>}</td>
      <td data-label="Left">{b && unknown ? none : b ? budgetSub(b, currency).replace(/ left$/, "") : <span className="ga-muted">{f ? "No budget" : "Not shown to you"}</span>}</td>
      <td data-label="Expected">{f && b && unknown ? none : f?.projected?.length ? ahead : <span className="ga-muted">{ahead ?? "Not shown to you"}</span>}</td>
    </>}
  </tr>;
}
