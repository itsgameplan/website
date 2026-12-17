"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BellRing, CircleCheck } from "lucide-react";
import { ago, ErrorNote, Rows, Tag, useApi } from "@/components/admin/intelligence/shared";
import { BarList, DayChart, Meter, type ChartSeries } from "@/components/admin/production/charts";
import { amounts, budgetSub, Card, category, Change, chartMoney, costChange, costGaps, CostNote, Filters, GAPS, Kpi, ms, num, pct, periodText, PROJECT_KEYS, providerName, short, STATES, StateTag, TONES, useFilterQuery } from "@/components/admin/production/parts";
import { unknownSpend } from "@/components/admin/production/rows";
import { Fact } from "@/components/admin/project-overview-cards";
import { formatDate } from "@/lib/format";
import { COMPLEXITY_INFO } from "@/lib/telemetry/classification";
import { elapsedDays, formatPico, LEVEL_LABELS, MIN_SAMPLE, percent, perUnit, picoToNumber, tokensUnknown, unmeasured, type BudgetView } from "@/lib/telemetry/metrics";
import type { Analytics, DayPoint, Usage } from "@/lib/telemetry/reporting";

/** One project's Production Intelligence: how its AI product is used, how well it works and what it costs. */

export type ReportView = "overview" | "usage" | "behaviour" | "performance";
const api = (id: string, query: string) => `/api/admin/projects/${id}/ai/analytics?${query}`;
const noActivity = "The applications don't report this, or a provider or model is chosen. Tasks and features aren't tied to one model.";

export function ProjectReport({ id, view }: { id: string; view: ReportView }) {
  const query = useFilterQuery(PROJECT_KEYS), { data, error, loading } = useApi<Analytics>(api(id, query));
  return <>
    <Filters project period={data?.period ?? null} choices={data?.choices ?? null}>{data && <span className="pi-state"><StateTag state={data.state} refused={data.refused} />{data.lastReceived && <small>last data {ago(data.lastReceived)}</small>}</span>}</Filters>
    <ErrorNote message={error} />
    {!data ? !error && <Rows count={3} tall /> : <div className="pi-stack" aria-busy={loading}>
      <StateNotice d={data} />
      {!data.usage ? null : view === "overview" ? <Summary d={data} id={id} /> : view === "usage" ? <UsageView d={data} u={data.usage} /> : view === "behaviour" ? <Behaviour d={data} /> : <Performance d={data} u={data.usage} />}
    </div>}
  </>;
}

/** Says why figures are missing or too low, before any figure is read. */
function StateNotice({ d }: { d: Analytics }) {
  if (d.state === "RECEIVING" && d.usage && !d.refused) return null;
  return <p className="pi-notice" role="status"><strong>{d.refused ? "Events refused" : d.usage || d.state !== "RECEIVING" ? STATES[d.state].label : "No data for this period"}.</strong> {d.refused ? "The last events an application sent were not accepted. The Deployments view says why." : !d.usage && d.state === "RECEIVING" ? d.first ? `The first data is from ${formatDate(d.first)}.` : "Events have arrived and are being added up." : STATES[d.state].hint}{d.state === "NO_DEPLOYMENT" && !d.refused && " Applications are added under Deployments."}</p>;
}

const values = (d: Analytics, of: (x: DayPoint) => number | null) => d.days.map((x) => (x.known ? of(x) : null));
function Days({ d, label, kind = "columns", series, format = num, axis = short, emptyText, reference }: { reference?: { label: string; value: number }; d: Analytics; label: string; kind?: "columns" | "lines"; series: ChartSeries[]; format?: (n: number) => string; axis?: (n: number) => string; emptyText?: string }) {
  return <DayChart kind={kind} days={d.days.map((x) => x.day)} unfinished={d.period.today} label={label} series={series} format={format} axis={axis} emptyText={emptyText} reference={reference} />;
}
const tokenSeries = (d: Analytics): ChartSeries[] => {
  const all = ([["input", "Input"], ["cacheRead", "Read from cache"], ["cacheWrite", "Written to cache"], ["output", "Output"]] as const).map(([key, label], i) => ({ key, label, slot: (i + 1) as 1 | 2 | 3 | 4, values: values(d, (x) => x.usage[key]) }));
  return all.filter((s) => s.key === "input" || s.key === "output" || d.usage![s.key] > 0);
};
const requests = (d: Analytics) => (d.intentUnit === "workflows" ? "tasks" : "requests");
const signed = (n: number | null) => (n === null ? "" : n === 0 ? "unchanged" : `${Math.abs(n)}% ${n > 0 ? "more" : "less"} than before`);

/* ───────────── overview ───────────── */

function Summary({ d, id }: { d: Analytics; id: string }) {
  const u = d.usage!, spent = amounts(u.cost, u), gaps = costGaps(u), f = d.month.finance, b = unknownSpend(d.month) ? null : f?.money, currency = u.cost?.[0]?.currency;
  return <>
    <div className="pi-kpis">
      {d.finance && <Kpi label="AI spend" value={<>{gaps.length > 0 && u.cost!.length ? "At least " : ""}{spent.main}</>} sub={<>{spent.rest.map((s) => <span key={s}>and {s}</span>)}<Change value={costChange(d.comparison, currency)} c={d.comparison} /></>} />}
      <Kpi label="Tokens" value={short(u.tokens)} title={num(u.tokens)} sub={<><span>{num(u.calls)} calls</span><Change value={d.comparison?.tokens ?? null} c={d.comparison} /></>} />
      {f && <Kpi label="Budget used this month" value={b ? pct(b.percent) : f.money ? "No data" : "No budget set"} sub={f.money && !b ? "Spend in production isn't known this month" : b ? <>{d.environment !== "PRODUCTION" && <span>Production only</span>}<span>{budgetSub(b, f.budget!.currency)}</span><span>{LEVEL_LABELS[b.level]}</span></> : <Link className="gx-link" href={`/admin/projects/${id}?tab=ai&view=budgets`} prefetch={false}>Set one</Link>}>{b && <Meter percent={b.percent} label="Budget used this month" tone={TONES[b.level]} marks={[d.month.thresholds.warn, d.month.thresholds.high]} />}</Kpi>}
      {f && <Kpi label="Expected by month end" value={f.projected?.length ? amounts(f.projected).main : "No forecast"} sub={f.projected?.length ? "If use goes on as this month so far" : GAPS[d.month.gap ?? "NO_DATA"]} />}
      <Kpi label="Tasks completed" value={d.rates ? pct(d.rates.success) : "Not available"} sub={d.rates?.eligible ? `of ${num(d.rates.eligible)} that ended or were left` : d.rates ? "No application reports how tasks end" : "Not known per provider or model"} />
      <Kpi label="Usual response time" value={ms(d.latency.median)} sub={d.latency.p95 !== null && `95% answer within ${ms(d.latency.p95)}`} />
    </div>
    <div className="pi-grid">
      <Card title={currency ? "Spend per day" : "Calls per day"} note={periodText(d.period)}>
        {currency ? <Days d={d} label={`Spend per day in ${currency}`} series={[{ key: "cost", label: "Spend", slot: 1, values: values(d, (x) => picoToNumber(x.usage.cost?.find((m) => m.currency === currency)?.pico ?? "0")) }]} format={chartMoney(currency)} /> : <Days d={d} label="Calls per day" series={[{ key: "calls", label: "Calls", slot: 1, values: values(d, (x) => x.usage.calls) }]} />}
        {d.finance && <CostNote u={u} />}
      </Card>
      <Card title="Recent alerts"><Alerts d={d} /></Card>
      <Card title="What people ask for" note={`Share of all ${requests(d)}`}><Intents d={d} max={5} /></Card>
      <Card title="Most used features"><Features d={d} max={5} /></Card>
    </div>
  </>;
}

const ALERT_TEXT: Record<Analytics["alerts"][number]["kind"], string> = { BUDGET: "AI budget", TOKENS: "Token budget", FORECAST: "Heading over the AI budget", UNPRICED: "Many calls without a known price", STALE: "An application stopped sending data" };
function Alerts({ d }: { d: Analytics }) {
  if (!d.alerts.length) return <p className="pi-calm"><CircleCheck size={18} aria-hidden="true" />None in the last 60 days.</p>;
  return <ul className="pi-alerts">{d.alerts.map((a) => <li key={a.id}><BellRing size={15} aria-hidden="true" /><span>{ALERT_TEXT[a.kind]}{(a.kind === "BUDGET" || a.kind === "TOKENS") && `: ${a.level === "EXCEEDED" ? "over" : "reached"} ${a.level === "WARN" || a.level === "HIGH" ? `${Math.floor(a.percent ?? 0)}%` : "100%"}`}</span><small>{formatDate(a.created_at)}</small></li>)}</ul>;
}

function Intents({ d, max }: { d: Analytics; max: number }) {
  if (!d.rates) return <p className="pi-empty">{noActivity}</p>;
  return <BarList label="What people ask for" max={max} emptyText="No application has reported this in the period." items={d.intents.map((i) => ({
    key: i.code, label: category(i.code), value: i.count, text: i.share === null ? num(i.count) : `${i.share}%`, tag: i.isNew ? <Tag tone="blue">New</Tag> : undefined,
    detail: [`${num(i.count)} ${requests(d)}`, signed(i.change), i.success === null ? "" : `${i.success}% completed`].filter(Boolean).join(" · "),
  }))} />;
}
function Features({ d, max }: { d: Analytics; max: number }) {
  const counted = d.features.some((x) => x.uses > 0), sessions = new Map(d.sessions?.byFeature.map((s) => [s.code, s.sessions]));
  return <BarList label="Features" max={max} emptyText="No application has named its features in the period." items={d.features.filter((x) => x.code !== "" && (counted ? x.uses : x.usage.calls) > 0).map((x) => {
    const share = d.sessions && sessions.has(x.code) ? percent(sessions.get(x.code)!, d.sessions.active) : null;
    return { key: x.code, label: category(x.code), value: counted ? x.uses : x.usage.calls, text: counted ? `${num(x.uses)} uses` : `${num(x.usage.calls)} calls`, detail: [counted && x.usage.calls ? `${num(x.usage.calls)} calls` : "", signed(x.change), share === null ? "" : `in ${share}% of sessions`].filter(Boolean).join(" · ") };
  })} />;
}

/* ───────────── usage ───────────── */

/** Where the amounts and tokens went, the largest first. Amounts in the main currency are the bar; without finance access it's tokens. */
function Split({ items, total, currency, label }: { items: { key: string; label: string; usage: Usage }[]; total: Usage; currency?: string; label: string }) {
  const of = (u: Usage) => (currency ? picoToNumber(u.cost?.find((m) => m.currency === currency)?.pico ?? "0") : u.tokens), sum = of(total);
  return <BarList label={label} max={8} items={[...items].sort((a, b) => of(b.usage) - of(a.usage) || b.usage.tokens - a.usage.tokens).map(({ key, label: name, usage: u }) => {
    const share = percent(of(u), sum), gaps = costGaps(u);
    return { key, label: name, value: of(u), text: currency ? amounts(u.cost, u).main : short(u.tokens), detail: [share === null ? "" : `${share}%`, `${num(u.calls)} calls`, currency ? `${short(u.tokens)} tokens` : "", currency && gaps.length ? `incomplete: ${gaps.join(", ")}` : ""].filter(Boolean).join(" · ") };
  })} />;
}
function UsageView({ d, u }: { d: Analytics; u: Usage }) {
  const currency = u.cost?.[0]?.currency, known = d.days.filter((x) => x.known).length, done = d.activity?.completed ?? 0, tb = d.month.tokenBudget;
  const providers = new Map<string, Usage>(); for (const m of d.models) { const p = providers.get(m.provider); providers.set(m.provider, p ? add(p, m) : m); }
  const note = currency && u.cost!.length > 1 ? `In ${currency}. Other currencies are listed per row.` : currency ? `By spend in ${currency}` : "By tokens";
  return <>
    <Card title="Tokens per day" wide note={periodText(d.period)}>
      <Days d={d} label="Tokens per day" series={tokenSeries(d)} />
      <dl className="gp-facts pi-facts">
        <Fact label="Total">{num(u.tokens)}<small><Change value={d.comparison?.tokens ?? null} c={d.comparison} /></small></Fact><Fact label="Input">{num(u.input)}</Fact><Fact label="Output">{num(u.output)}{u.reasoning > 0 && <small>of it reasoning: {num(u.reasoning)}</small>}</Fact>
        <Fact label="Read from cache">{num(u.cacheRead)}</Fact><Fact label="Written to cache">{num(u.cacheWrite)}</Fact><Fact label="Average per day">{known ? num(Math.round(u.tokens / known)) : "Not available"}</Fact>
        <Fact label="Average per call">{u.countedCalls > 0 ? num(Math.round(u.countedTokens / u.countedCalls)) : "Not available"}</Fact><Fact label="Average per completed task">{done ? num(Math.round(u.tokens / done)) : "Not available"}{done > 0 && <small>includes tasks that weren&apos;t completed</small>}</Fact>
        {tb && <Fact label="Token budget this month">{tokensUnknown(d.month, tb.used) ? "Not known" : pct(tb.percent)}<small>of {num(tb.budget)}</small></Fact>}
      </dl>
      {u.noTokens > 0 && <p className="pi-note"><strong>{num(u.noTokens)} of {num(u.calls)} calls came without token counts,</strong> so the real total is higher.</p>}
      <p className="pi-note">The four kinds don&apos;t overlap, so they can be added up. Providers cut text into tokens differently: compare spend, not tokens, between providers.</p>
    </Card>
    <div className="pi-grid">
      <Card title="Models" note={note}><Split label="Models" currency={currency} total={u} items={d.models.map((m) => ({ key: `${m.provider}/${m.model}`, label: m.model, usage: m }))} /></Card>
      <Card title="Providers" note={note}><Split label="Providers" currency={currency} total={u} items={[...providers].map(([key, usage]) => ({ key, label: providerName(key), usage }))} /></Card>
      <Card title="Features" note={note} wide><Split label="Features" currency={currency} total={u} items={d.features.filter((x) => x.usage.calls > 0).map((x) => ({ key: x.code, label: category(x.code), usage: x.usage }))} />{d.finance && <CostNote u={u} />}</Card>
    </div>
  </>;
}
const COUNTS = ["calls", "unpriced", "partial", "missingUsage", "noTokens", "countedCalls", "countedTokens", "pricedCalls", "tokens"] as const;
/** Two rows of the same provider. Only what the list shows is added up. */
function add(a: Usage, b: Usage): Usage {
  const cost = new Map((a.cost ?? []).map((m) => [m.currency, BigInt(m.pico)])); for (const m of b.cost ?? []) cost.set(m.currency, (cost.get(m.currency) ?? BigInt(0)) + BigInt(m.pico));
  return { ...a, ...Object.fromEntries(COUNTS.map((k) => [k, a[k] + b[k]])), cost: a.cost && [...cost].map(([currency, pico]) => ({ currency, pico: String(pico) })) };
}

/* ───────────── behaviour ───────────── */

function Behaviour({ d }: { d: Analytics }) {
  const a = d.activity, r = d.rates;
  if (!a || !r) return <p className="pi-empty">{noActivity}</p>;
  const of = (get: (x: NonNullable<DayPoint["activity"]>) => number) => values(d, (x) => (x.activity ? get(x.activity) : null));
  return <>
    <Card title="Tasks per day" wide note="By the day they began">
      <Days d={d} label="Tasks per day by how they ended" emptyText="No application reports tasks in this period." series={a.workflows === 0 ? [] : [{ key: "ok", label: "Completed", slot: 1, values: of((x) => x.completed) }, { key: "bad", label: "Failed", slot: 2, values: of((x) => x.failed) }, { key: "open", label: "No ending reported", slot: 3, values: of((x) => Math.max(0, x.workflows - x.completed - x.failed)) }]} />
      <dl className="gp-facts pi-facts">
        <Fact label="Tasks">{num(a.workflows)}<small><Change value={d.comparison?.workflows ?? null} c={d.comparison} /></small></Fact>
        <Fact label="Completed">{pct(r.success)}{r.eligible > 0 && <small>{num(a.completed)} of {num(r.eligible)}</small>}</Fact><Fact label="Failed">{pct(r.failure)}{r.eligible > 0 && <small>{num(a.failed)}</small>}</Fact>
        <Fact label="Left unfinished">{pct(r.abandoned)}{r.eligible > 0 && <small>{num(a.unfinished)}, begun before yesterday</small>}</Fact><Fact label="Handed to a person">{pct(r.escalation)}<small>{num(a.escalations)} reported</small></Fact>
        <Fact label="Requests">{num(a.interactions)}</Fact><Fact label="Repeated calls">{num(d.usage!.retries)}<small>reported</small></Fact>
        <Fact label="Sessions">{d.sessions ? <>{num(d.sessions.active)}<small>{num(d.sessions.returning)} on more than one day</small></> : "Not reported"}</Fact><Fact label="Users">Not measured<small>Applications send no user names or ids</small></Fact>
      </dl>
      {d.sessions?.from && <p className="pi-note">Sessions are counted from {formatDate(d.sessions.from)} on: older ones have been deleted.</p>}
      <p className="pi-note">A task counts as completed only when the application says so. An answer from the AI provider doesn&apos;t mean the user got what they wanted.{r.eligible > 0 && r.eligible < MIN_SAMPLE && ` These rates rest on only ${r.eligible} tasks.`}</p>
    </Card>
    <div className="pi-grid"><Card title="What people ask for" note={`Share of all ${requests(d)}`}><Intents d={d} max={8} /></Card><Card title="Features"><Features d={d} max={8} /></Card></div>
  </>;
}

/* ───────────── performance ───────────── */

const ERRORS: Record<string, string> = { rate_limited: "Too many requests", overloaded: "Provider overloaded", authentication: "Key not accepted", permission: "Not permitted", invalid_request: "Invalid request", context_length: "Prompt too long", content_filter: "Blocked by a content filter", timeout: "Took too long", network: "Connection problem", provider_error: "Provider error", tool_error: "Tool failed", validation: "Answer not usable", cancelled: "Cancelled", other: "Other" };
function Performance({ d, u }: { d: Analytics; u: Usage }) {
  const line = (key: "median" | "p95") => d.latency.days.map((x) => x[key]), other = u.calls - u.succeeded - u.failed;
  return <>
    <div className="pi-kpis">
      <Kpi label="Calls answered" value={pct(percent(u.succeeded, u.calls))} sub={`${num(u.succeeded)} of ${num(u.calls)}`} />
      <Kpi label="Calls failed" value={pct(percent(u.failed, u.calls))} sub={`${num(u.failed)}, of which ${num(u.timeouts)} timed out`} />
      <Kpi label="Usual response time" value={ms(d.latency.median)} sub="Median of successful calls" />
      <Kpi label="Slow responses" value={ms(d.latency.p95)} sub="95% are faster than this" />
      <Kpi label="Tasks completed" value={d.rates ? pct(d.rates.success) : "Not available"} sub={d.rates?.eligible ? `of ${num(d.rates.eligible)}` : d.rates ? "No endings reported" : "Not known per provider or model"} />
      <Kpi label="Handed to a person" value={d.rates ? pct(d.rates.escalation) : "Not available"} sub="of all tasks, as reported" />
    </div>
    <Card title="Response time per day" wide><Days d={d} kind="lines" label="Response time per day" format={(n) => ms(Math.round(n))} axis={(n) => ms(Math.round(n))} emptyText="No successful calls with a time in this period." series={[{ key: "median", label: "Median", slot: 1, values: line("median") }, { key: "p95", label: "95th percentile", slot: 2, values: line("p95") }]} />
      <p className="pi-note">Within about 1% of the exact value.{d.latency.answers < MIN_SAMPLE && ` Only ${d.latency.answers} calls: too few to judge by.`}</p></Card>
    <div className="pi-grid">
      <Card title="Calls per day"><Days d={d} label="Calls per day by result" series={[{ key: "ok", label: "Answered", slot: 1, values: values(d, (x) => x.usage.succeeded) }, { key: "bad", label: "Failed", slot: 2, values: values(d, (x) => x.usage.failed) }, ...(other > 0 ? [{ key: "other", label: "Cut off, refused or cancelled", slot: 3 as const, values: values(d, (x) => x.usage.calls - x.usage.succeeded - x.usage.failed) }] : [])]} /></Card>
      <Card title="Why calls failed"><BarList label="Reasons" emptyText="No failed calls in this period." items={d.errors.map((e) => ({ key: e.category, label: ERRORS[e.category] ?? "Other", value: e.calls, text: num(e.calls) }))} />
        <dl className="gp-facts pi-facts"><Fact label="Repeated calls">{pct(percent(u.retries, u.calls))}<small>{num(u.retries)}</small></Fact><Fact label="Without token counts">{pct(percent(u.noTokens, u.calls))}<small>{num(u.noTokens)}</small></Fact></dl></Card>
    </div>
  </>;
}

/* ───────────── budgets ───────────── */

function BudgetCard({ title, b, unknown, text, children }: { title: string; b: BudgetView; unknown: boolean; text: (value: string) => string; children?: ReactNode }) {
  const left = BigInt(b.remaining), ahead = b.variance === null ? null : BigInt(b.variance), size = (v: bigint) => text(String(v < BigInt(0) ? -v : v));
  return <section className="pi-budget" aria-label={title}>
    <header><h3>{title}</h3><strong>{unknown ? "No data" : pct(b.percent)}</strong>{!unknown && <Tag tone={b.level === "OK" ? "green" : b.level === "WARN" || b.level === "HIGH" ? "amber" : "red"}>{LEVEL_LABELS[b.level]}</Tag>}</header>
    {!unknown && children}
    <dl className="gp-facts pi-facts"><Fact label="Used">{unknown ? "Not known" : text(b.used)}</Fact><Fact label="Budget">{text(b.budget)}</Fact><Fact label={left < BigInt(0) ? "Over by" : "Left"}>{unknown ? "Not known" : size(left)}</Fact>
      <Fact label="Expected by month end">{b.projected ? text(b.projected) : "No forecast"}<small>{ahead === null ? GAPS[b.gap!] : ahead > BigInt(0) ? `${size(ahead)} over budget` : `${size(ahead)} below budget`}</small></Fact></dl>
  </section>;
}

/** The current month in production against its budgets: not narrowed by the filters of the other views. */
export function BudgetReport({ id, children }: { id: string; children: (d: Analytics) => ReactNode }) {
  const { data: d, error } = useApi<Analytics>(api(id, "range=month"));
  if (!d) return error ? <ErrorNote message={error} /> : <Rows count={3} tall />;
  const m = d.month, f = m.finance, u = d.usage, elapsed = elapsedDays(m.progress), currency = f?.budget?.currency ?? f?.spent[0]?.currency, spent = currency ? f?.spent.find((x) => x.currency === currency)?.pico ?? "0" : null, others = f?.spent.filter((x) => x.currency !== currency) ?? [];
  const priced = u?.pricedCalls ?? 0, done = d.activity?.completed ?? 0, change = d.comparison?.cost?.find((x) => x.currency === currency), marks = [m.thresholds.warn, m.thresholds.high];
  const [year, month] = m.month.split("-").map(Number), name = new Date(Date.UTC(year, month - 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const total = d.days.reduce<number[]>((list, x) => [...list, (list.at(-1) ?? 0) + picoToNumber(x.usage.cost?.find((c) => c.currency === currency)?.pico ?? "0")], []);
  return <div className="pi-stack">
    <StateNotice d={d} />
    <Card title={name} wide note={`Production, every provider. Months begin at midnight in ${m.timezone}.`}>
      <div className="pi-budgets">
        {f?.money && <BudgetCard title="AI budget" unknown={unknownSpend(m)} b={f.money} text={(v) => formatPico(v, currency!)}><Meter percent={f.money.percent} label="AI budget used" tone={TONES[f.money.level]} marks={marks} /></BudgetCard>}
        {m.tokenBudget && <BudgetCard title="Token budget" unknown={tokensUnknown(m, m.tokenBudget.used)} b={m.tokenBudget} text={num}><Meter percent={m.tokenBudget.percent} label="Token budget used" tone={TONES[m.tokenBudget.level]} marks={marks} /></BudgetCard>}
        {!f?.money && !m.tokenBudget && <p className="ga-muted">No budget is set for this project.</p>}
      </div>
      {others.length > 0 && f?.money && <p className="pi-note"><strong>Not counted against the budget: {others.map((x) => formatPico(x.pico, x.currency)).join(" and ")}</strong> in other currencies. They are never converted.</p>}
      {!unmeasured(m) && <p className="pi-note">The forecast is the use so far divided by the time gone ({elapsed.toFixed(1)} {m.midMonth ? "days since the first data" : "days"}), times the length of the {m.midMonth ? "rest of the " : ""}month. It rests on {m.progress.activeDays} {m.progress.activeDays === 1 ? "day" : "days"} with usage and assumes that use and prices stay as they are. A budget only warns: it never stops the client&apos;s application.</p>}
      {costGaps(m).length > 0 && <p className="pi-note"><strong>{f ? "Real spend is higher" : "Incomplete"}: {costGaps(m).join(", ")}.</strong></p>}
    </Card>
    {f && spent !== null && u && <Card title="Spend" wide note={f.budget ? `Adding up over the month, against the budget of ${formatPico(f.money!.budget, currency!)}` : "Adding up over the month"}>
      <Days d={d} kind="lines" label={`Spend so far this month in ${currency}`} format={chartMoney(currency!)} reference={f.money ? { label: "Budget", value: picoToNumber(f.money.budget) } : undefined} series={[{ key: "total", label: "Spend so far", slot: 1, values: d.days.map((x, i) => (x.known ? total[i] : null)) }]} />
      <dl className="gp-facts pi-facts">
        <Fact label="This month">{formatPico(spent, currency!)}</Fact>
        <Fact label="Same days before">{change ? formatPico(change.before, currency!) : "Not available"}{change ? <small>{formatDate(d.comparison!.from)} to {formatDate(d.comparison!.to)}, against {formatPico(change.now, currency!)} without today</small> : <small>Not measured for long enough</small>}</Fact>
        <Fact label="Change">{change?.change == null ? "Not available" : `${change.change > 0 ? "+" : ""}${change.change}%`}</Fact>
        <Fact label="Average per day">{elapsed >= 1 ? formatPico(BigInt(spent) * BigInt(1000) / BigInt(Math.round(elapsed * 1000)), currency!) : "Not available"}</Fact>
        <Fact label="Per call">{others.length ? "Several currencies" : priced > 0 ? formatPico(perUnit(spent, priced)!, currency!) : "Not available"}</Fact>
        <Fact label="Per completed task">{others.length ? "Several currencies" : done ? formatPico(perUnit(spent, done)!, currency!) : "Not available"}{done > 0 && !others.length && <small>All spend, tasks that failed included</small>}</Fact>
      </dl>
      <CostNote u={u} />
    </Card>}
    {children(d)}
    <Card title="Recent alerts" wide><Alerts d={d} /></Card>
  </div>;
}

/* ───────────── on the project's Overview tab ───────────── */

export function AiSummary({ id, onOpen }: { id: string; onOpen: () => void }) {
  const { data: d, error } = useApi<Analytics>(api(id, "range=month")), u = d?.usage, unknown = d ? unknownSpend(d.month) : true, b = d?.month.finance?.money;
  return <section className="gp-section gx-glass" aria-labelledby="gp-ai">
    <header className="gp-section-head"><h2 id="gp-ai">AI in production</h2><Link className="gx-link" href={`/admin/projects/${id}?tab=ai`} prefetch={false} onNavigate={(e) => { e.preventDefault(); onOpen(); }}>Open the AI tab</Link></header>
    <ErrorNote message={error} />
    {!d && !error && <p className="ga-muted">Loading…</p>}
    {d && <dl className="gp-facts">
      <Fact label="Monitoring"><StateTag state={d.state} refused={d.refused} />{d.lastReceived && <small>Last data {ago(d.lastReceived)}</small>}</Fact>
      <Fact label="AI level">{COMPLEXITY_INFO[d.complexity].label}<small>{d.choices.deployments.filter((x) => x.environment === "PRODUCTION").length} in production</small></Fact>
      <Fact label="Tokens this month">{u ? short(u.tokens) : "No data"}{u && <small>{num(u.calls)} calls</small>}</Fact>
      {d.finance && <Fact label="Spend this month">{u ? amounts(u.cost, u).main : "No data"}{u && costGaps(u).length > 0 && <small>Incomplete</small>}</Fact>}
      {d.finance && <Fact label="Budget">{!b ? "Not set" : unknown ? formatPico(b.budget, d.month.finance!.budget!.currency) : budgetSub(b, d.month.finance!.budget!.currency)}{b && <small>{unknown ? "Use not known" : `${pct(b.percent)} used`}</small>}</Fact>}
      {u && <Fact label="Tasks completed">{d.rates ? pct(d.rates.success) : "Not available"}{d.latency.median !== null && <small>Usual response {ms(d.latency.median)}</small>}</Fact>}
      {d.intents[0] && <Fact label="Asked for most">{category(d.intents[0].code)}{d.intents[0].share !== null && <small>{d.intents[0].share}% of {requests(d)}</small>}</Fact>}
      {d.alerts[0] && <Fact label="Latest alert">{ALERT_TEXT[d.alerts[0].kind]}<small>{formatDate(d.alerts[0].created_at)}</small></Fact>}
    </dl>}
  </section>;
}

/** The view in the address, "overview" when there is none. */
export function useView<T extends string>(views: readonly T[]): T { const v = useSearchParams().get("view"); return views.find((x) => x === v) ?? views[0]; }
