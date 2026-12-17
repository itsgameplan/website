import { pool } from "@/lib/db";
import { adminToday, dayInZone } from "@/lib/format";
import { canSeeFinance, isAdmin, type AppUser } from "@/lib/permissions";
import { ProjectError } from "@/lib/project-writes";
import { recentAlerts, type AlertView } from "@/lib/telemetry/alerts";
import { monthFor, monthStatus, type MonthView } from "@/lib/telemetry/budgets";
import { COMPLEXITIES, type Complexity } from "@/lib/telemetry/classification";
import { ENVIRONMENTS, type Environment } from "@/lib/telemetry/keys";
import { change, changeOfMoney, dataState, daysOf, MIN_SAMPLE, percentile, percentOfBig, spendUnknown, period, RANGES, sumMoney, workflowRates, type Activity, type DataState, type DeploymentState, type Money, type Period, type Range } from "@/lib/telemetry/metrics";
import { isModel, isProvider } from "@/packages/ai-telemetry/src/contract";

/**
 * Reads for Production Intelligence. Everything comes from the daily totals (never the events), for exactly the projects
 * the person may see; amounts only for those whose finances they may see. Gameplan's own AI spend is in another table
 * and can't get in here.
 */

/* ───────────── who and what ───────────── */

export type Filters = { period: Period; environment: Environment; complexity: Complexity | null; project: string | null; deployment: string | null; provider: string | null; model: string | null };
type Query = { get(name: string): string | null };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Reads the address. Something invalid is an error, never silently another figure. */
export function readFilters(q: Query, today: string): Filters {
  const get = (name: string) => q.get(name)?.trim() || null, range = get("range") ?? "month";
  const p = Object.hasOwn(RANGES, range) ? period(range as Range, today, get("from"), get("to")) : null;
  if (!p) throw new ProjectError("Choose a valid period of at most a year, starting today or earlier.");
  const environment = ENVIRONMENTS.find((e) => e === (get("environment") ?? "PRODUCTION")), complexity = get("complexity"), project = get("project"), deployment = get("deployment"), provider = get("provider"), model = get("model");
  if (!environment || (complexity && !COMPLEXITIES.includes(complexity as Complexity)) || (project && !/^[1-9]\d{0,17}$/.test(project)) || (deployment && !UUID.test(deployment)) || (provider && !isProvider(provider)) || (model && !isModel(model))) throw new ProjectError("Invalid filter.");
  return { period: p, environment, complexity: complexity as Complexity | null, project, deployment, provider, model };
}

type Scope = { id: string; title: string; client_name: string; complexity: Complexity; finance: boolean };
/** The AI projects this person may open, decided as in lib/permissions.ts: admins all, others their own. */
const scope = async (user: AppUser) => (await pool.query<Scope>(`SELECT p.id::text, p.title, p.client_name, c.complexity, ($2::boolean OR (m.user_id IS NOT NULL AND ($3::boolean OR ($4::boolean AND m.can_view_finance)))) AS finance
    FROM project p JOIN project_ai_config c ON c.project_id=p.id AND c.uses_ai LEFT JOIN project_member m ON m.project_id=p.id AND m.user_id=$1
    WHERE NOT p.archived AND ($2::boolean OR m.user_id IS NOT NULL) ORDER BY p.title, p.id`, [user.id, isAdmin(user), canSeeFinance(user), user.role === "PROJECT_MANAGER"])).rows;

/* ───────────── sums ───────────── */

const COUNTS = ["calls", "succeeded", "failed", "timeouts", "retries", "noTokens", "unpriced", "partial", "missingUsage", "countedCalls", "countedTokens", "pricedCalls", "input", "output", "reasoning", "cacheRead", "cacheWrite", "tokens"] as const;
type Count = (typeof COUNTS)[number];
/** `cost` null: no finance access. `reported` is the part the providers stated themselves; the rest is worked out from prices. */
export type Usage = Record<Count, number> & { cost: Money[] | null; reported: Money[] | null };
const emptyUsage = (finance: boolean): Usage => ({ ...(Object.fromEntries(COUNTS.map((c) => [c, 0])) as Record<Count, number>), cost: finance ? [] : null, reported: finance ? [] : null });
type UsageRow = Record<Count | "cost" | "reported" | "currency", string> & { paid: boolean; project_id: string | null; day: string | null; provider: string | null; model: string | null; feature: string | null };
function addUsage(into: Usage, r: UsageRow) {
  for (const c of COUNTS) into[c] += Number(r[c]);
  // `paid`: some of it is money this person may see. Otherwise not even the currency is told
  if (r.currency && r.paid && into.cost) { into.cost = sumMoney([...into.cost, { currency: r.currency, pico: r.cost }]); into.reported = sumMoney([...into.reported!, { currency: r.currency, pico: r.reported }]); }
}
const TOKENS = "input_tokens+output_tokens+cache_read_tokens+cache_write_tokens"; // reasoning is a part of output and is not added again
const COLUMNS: Record<Count, string> = { calls: "calls", succeeded: "succeeded", failed: "failed", timeouts: "timeouts", retries: "retries", noTokens: "no_token_calls", unpriced: "unpriced_calls", partial: "partial_calls", missingUsage: "missing_usage_calls", countedCalls: "counted_calls", countedTokens: "counted_tokens", pricedCalls: "priced_calls", input: "input_tokens", output: "output_tokens", reasoning: "reasoning_tokens", cacheRead: "cache_read_tokens", cacheWrite: "cache_write_tokens", tokens: TOKENS };
/** What says how complete an amount is covers the same projects as the amount. */
const ABOUT_MONEY: readonly Count[] = ["unpriced", "partial", "missingUsage", "pricedCalls"];
const sums = (money: string | null) => COUNTS.map((c) => `COALESCE(sum(${COLUMNS[c]})${money && ABOUT_MONEY.includes(c) ? ` FILTER (WHERE ${money})` : ""},0)::text AS "${c}"`).join(",");

/** One WHERE for every table, so a filter means the same everywhere. `calls`: tables that know provider and model. */
function where(ids: string[], f: Filters, from: string, to: string, calls: boolean) {
  const params: unknown[] = [ids, f.environment, from, to];
  let sql = `project_id=ANY($1::bigint[]) AND environment=$2 AND day BETWEEN $3::date AND $4::date`;
  for (const [column, value] of [["deployment_id", f.deployment], ...(calls ? [["provider", f.provider], ["model", f.model]] : [])] as [string, string | null][]) if (value) sql += ` AND ${column}=$${params.push(value)}`;
  return { sql, params };
}
const entry = <T>(map: Map<string, T>, key: string, fresh: () => T) => { let v = map.get(key); if (v === undefined) map.set(key, v = fresh()); return v; };

const SETS = { project: "(project_id,currency)", day: "(day,currency)", model: "(provider,model,currency)", feature: "(feature,currency)" };
/** The same calls added up in several ways in one pass over the totals. */
async function usage(ids: string[], financeIds: string[], f: Filters, from: string, to: string, sets: (keyof typeof SETS)[]) {
  const finance = new Set(financeIds), fresh = () => emptyUsage(finance.size > 0), total = fresh();
  const by = { project: new Map<string, Usage>(), day: new Map<string, Usage>(), model: new Map<string, Usage & { provider: string; model: string }>(), feature: new Map<string, Usage>() };
  if (!ids.length) return { total, ...by };
  const w = where(ids, f, from, to, true), money = `project_id=ANY($${w.params.push(financeIds)}::bigint[])`;
  const column = (set: keyof typeof SETS, sql: string) => (sets.includes(set) ? sql : `NULL AS ${sql.split("::")[0]}`);
  const { rows } = await pool.query<UsageRow>(`SELECT ${column("project", "project_id::text")}, ${column("day", "day::text")}, ${column("model", "provider")}, ${column("model", "model")}, ${column("feature", "feature")}, currency, ${sums(finance.size ? money : null)}, COALESCE(sum(cost_pico) FILTER (WHERE ${money}),0)::text AS cost, COALESCE(sum(reported_pico) FILTER (WHERE ${money}),0)::text AS reported, bool_or(${money}) AS paid
    FROM ai_usage_daily WHERE ${w.sql} GROUP BY GROUPING SETS ((currency)${sets.map((s) => `,${SETS[s]}`).join("")})`, w.params);
  for (const r of rows) addUsage(r.project_id !== null ? entry(by.project, r.project_id, () => emptyUsage(finance.has(r.project_id!))) : r.day !== null ? entry(by.day, r.day, fresh)
    : r.model !== null ? entry(by.model, `${r.provider}\n${r.model}`, () => ({ ...fresh(), provider: r.provider!, model: r.model! })) : r.feature !== null ? entry(by.feature, r.feature, fresh) : total, r);
  return { total, ...by };
}

const ACTIVITY: Record<keyof Omit<Activity, "unfinished">, string> = { interactions: "interactions", workflows: "workflows", completed: "workflows_completed", failed: "workflows_failed", handedOff: "workflows_handed_off", escalations: "escalations", uses: "feature_uses" };
const ACTS = [...Object.keys(ACTIVITY), "unfinished"] as (keyof Activity)[];
const emptyActivity = () => Object.fromEntries(ACTS.map((c) => [c, 0])) as Activity;
/** What people did. A task counts as unfinished only where the application reports endings at all: otherwise one that doesn't would
 *  drag the others' rates down. Not known per provider or model, so with such a filter there is no answer instead of a wrong one. */
async function activity(ids: string[], f: Filters, from: string, to: string) {
  if (f.provider || f.model) return null;
  const total = emptyActivity(), by = { project: new Map<string, Activity>(), day: new Map<string, Activity>(), feature: new Map<string, Activity>(), intent: new Map<string, Activity>() };
  if (!ids.length) return { total, ...by };
  const w = where(ids, f, from, to, false), settled = `day < $${w.params.push(f.period.today)}::date - 1`;
  const { rows } = await pool.query<Record<string, string | null>>(`WITH ending AS MATERIALIZED (SELECT DISTINCT deployment_id AS reports FROM ai_activity_daily WHERE ${w.sql} AND workflows_completed+workflows_failed > 0)
    SELECT project_id::text, day::text, feature, intent, ${Object.entries(ACTIVITY).map(([name, column]) => `COALESCE(sum(${column}),0)::text AS "${name}"`).join(",")}, COALESCE(sum(workflows-workflows_completed-workflows_failed) FILTER (WHERE ${settled} AND reports IS NOT NULL),0)::text AS unfinished
    FROM ai_activity_daily LEFT JOIN ending ON reports=deployment_id WHERE ${w.sql} GROUP BY GROUPING SETS ((),(project_id),(day),(feature),(intent))`, w.params);
  for (const r of rows) {
    const key = (["project_id", "day", "feature", "intent"] as const).find((k) => r[k] !== null), into = key ? entry(by[key === "project_id" ? "project" : key], r[key]!, emptyActivity) : total;
    for (const c of ACTS) into[c] += Number(r[c]);
  }
  return { total, ...by };
}

/* ───────────── states ───────────── */

type AppRow = DeploymentState & { id: string; project_id: string; name: string; environment: Environment; last_refused_at: string | null; purged_before: string | null };
async function applications(ids: string[]): Promise<AppRow[]> {
  if (!ids.length) return [];
  const { rows } = await pool.query<AppRow>(`SELECT id::text,project_id::text,name,environment,monitoring,service_status,last_ingested_at,last_refused_at,purged_before::text FROM monitored_deployment WHERE project_id=ANY($1::bigint[]) ORDER BY name`, [ids]);
  return rows.map((d) => ({ ...d, last_ingested_at: d.last_ingested_at && new Date(d.last_ingested_at).toISOString(), last_refused_at: d.last_refused_at && new Date(d.last_refused_at).toISOString() }));
}
const refused = (d: AppRow) => d.monitoring === "ACTIVE" && d.last_refused_at !== null && (d.last_ingested_at === null || d.last_refused_at > d.last_ingested_at);
const newest = (apps: AppRow[]) => apps.reduce<string | null>((m, d) => (d.last_ingested_at && (!m || d.last_ingested_at > m) ? d.last_ingested_at : m), null);

/** The first day there is anything for. Before it nothing is known, which is not zero. */
async function firstDays(ids: string[], f: Filters): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const params: unknown[] = [ids, f.environment], only = f.deployment ? ` AND deployment_id=$${params.push(f.deployment)}` : "";
  // one short look per project instead of a walk through all history
  const look = (table: string) => `LEFT JOIN LATERAL (SELECT day FROM ${table} WHERE project_id=p.id AND environment=$2${only} ORDER BY day LIMIT 1)`;
  const { rows } = await pool.query<{ id: string; day: string | null }>(`SELECT p.id::text AS id, LEAST(a.day,b.day)::text AS day FROM unnest($1::bigint[]) p(id) ${look("ai_usage_daily")} a ON true ${look("ai_activity_daily")} b ON true`, params);
  return new Map(rows.flatMap((r) => (r.day ? [[r.id, r.day] as const] : [])));
}
const earliest = (days: Iterable<string>) => [...days].sort()[0] ?? null;
const modelChoices = async (ids: string[], f: Filters) => (ids.length ? (await pool.query<{ provider: string; model: string }>(`SELECT DISTINCT provider,model FROM ai_usage_daily WHERE project_id=ANY($1::bigint[]) AND environment=$2 AND day BETWEEN $3::date AND $4::date ORDER BY 1,2 LIMIT 200`, [ids, f.environment, f.period.from, f.period.to])).rows : []);

export type DayPoint = { day: string; /** false: nothing is known for this day */ known: boolean; usage: Usage; activity: Activity | null };
/** Every day of the period; days before the first data and after everything went silent are unknown. */
function dayPoints(f: Filters, u: Map<string, Usage>, a: Map<string, Activity> | null, finance: boolean, first: string | null, apps: AppRow[], state: DataState, zone?: string): DayPoint[] {
  const last = newest(apps), until = state === "RECEIVING" || !last ? f.period.today : dayInZone(new Date(last), zone);
  return daysOf(f.period.from, f.period.to).map((day) => ({ day, known: first !== null && day >= first && (day <= until || u.has(day)), usage: u.get(day) ?? emptyUsage(finance), activity: a ? a.get(day) ?? emptyActivity() : null }));
}

export type Comparison = { from: string; to: string; calls: number | null; tokens: number | null; cost: { currency: string; now: string; before: string; change: number | null }[] | null; workflows: number | null };
async function compare(ids: string[], financeIds: string[], f: Filters, first: string | null, days: DayPoint[]) {
  const { from, compareTo, previousFrom, previousTo } = f.period;
  // an earlier period that was only partly measured would make any growth look like a jump
  if (!compareTo || !previousFrom || !previousTo || !first || first > previousFrom) return null;
  // and applications that went silent would make it look like a drop
  if (!days.find((d) => d.day === compareTo)?.known) return null;
  const [now, before, doneNow, doneBefore] = await Promise.all([usage(ids, financeIds, f, from, compareTo, []), usage(ids, financeIds, f, previousFrom, previousTo, []), activity(ids, f, from, compareTo), activity(ids, f, previousFrom, previousTo)]);
  const of = (u: Usage, currency: string) => u.cost!.find((m) => m.currency === currency)?.pico ?? "0", calls = now.total.calls + before.total.calls;
  // prices that came in between would look like a change in spending
  const gaps = (u: Usage) => (u.unpriced + u.partial + u.missingUsage) * 100 > u.calls, comparable = calls >= MIN_SAMPLE && !gaps(now.total) && !gaps(before.total);
  const view: Comparison = {
    from: previousFrom, to: previousTo, calls: change(now.total.calls, before.total.calls), tokens: calls >= MIN_SAMPLE ? change(now.total.tokens, before.total.tokens) : null,
    cost: now.total.cost && sumMoney([...now.total.cost, ...before.total.cost!]).map(({ currency }) => ({ currency, now: of(now.total, currency), before: of(before.total, currency), change: comparable ? changeOfMoney(of(now.total, currency), of(before.total, currency)) : null })),
    workflows: doneNow && doneBefore ? change(doneNow.total.workflows, doneBefore.total.workflows) : null,
  };
  return { view, doneNow, doneBefore };
}
/** People are counted by finished tasks where the application reports them, else by single requests. */
const unitOf = (a: { total: Activity } | null) => (a && a.total.workflows > 0 ? "workflows" : "interactions") as "workflows" | "interactions";

/* ───────────── all projects ───────────── */

export type PortfolioRow = {
  id: string; title: string; client: string; complexity: Complexity; state: DataState; deployments: { active: number; total: number }; refused: boolean;
  /** null: no day of the period was measured, so use is unknown */
  usage: Usage | null; month: MonthView; lastReceived: string | null; success: number | null;
};
export type Rates = ReturnType<typeof workflowRates>;
export type Overview = {
  period: Period; environment: Environment; finance: "ALL" | "SOME" | "NONE";
  totals: { projects: number; active: number; deployments: number; usage: Usage | null; rates: Rates | null };
  /** This month in production, whatever the filters on period, environment, provider and application say. */
  month: { withBudget: number; /** budgets left out because nothing is known about the spend */ unknown: number; budgets: { currency: string; budget: string; used: string; percent: number | null }[]; projected: Money[]; unprojected: number; near: number; over: number } | null;
  comparison: Comparison | null; days: DayPoint[]; intents: { code: string; count: number; share: number | null }[]; intentUnit: "workflows" | "interactions";
  rows: PortfolioRow[]; choices: { projects: { id: string; title: string }[]; models: { provider: string; model: string }[]; deployments: { id: string; name: string; environment: Environment }[] };
};

/** At most two at a time: a long period reads whole tables over six connections, and the rest of the workspace shares the pool. */
let reading = 0; const line: (() => void)[] = [];
export async function overview(user: AppUser, q: Query, now = new Date()): Promise<Overview> {
  if (reading >= 2) await new Promise<void>((next) => line.push(next)); else reading++;
  try { return await readOverview(user, q, now); } finally { const next = line.shift(); if (next) next(); else reading--; }
}
async function readOverview(user: AppUser, q: Query, now: Date): Promise<Overview> {
  const f = readFilters(q, adminToday(now)), everything = await scope(user), projects = everything.filter((p) => (!f.project || p.id === f.project) && (!f.complexity || p.complexity === f.complexity));
  const ids = projects.map((p) => p.id), financeIds = projects.filter((p) => p.finance).map((p) => p.id);
  const [u, a, all, months, firsts, models] = await Promise.all([usage(ids, financeIds, f, f.period.from, f.period.to, ["project", "day"]), activity(ids, f, f.period.from, f.period.to), applications(ids), monthStatus(ids, now), firstDays(ids, f), modelChoices(ids, f)]), first = earliest(firsts.values());
  const apps = all.filter((d) => d.environment === f.environment && (!f.deployment || d.id === f.deployment));
  const rows = projects.flatMap((p): PortfolioRow[] => {
    const own = apps.filter((d) => d.project_id === p.id), done = a?.project.get(p.id), month = months.get(p.id);
    if (!month) return []; // switched off a moment ago
    return [{ id: p.id, title: p.title, client: p.client_name, complexity: p.complexity, state: dataState(own, now.getTime()), deployments: { active: own.filter((d) => d.monitoring === "ACTIVE").length, total: own.length }, refused: own.some(refused),
      usage: u.project.get(p.id) ?? (dayPoints(f, new Map(), null, false, firsts.get(p.id) ?? null, own, dataState(own, now.getTime())).some((d) => d.known) ? emptyUsage(p.finance) : null), month: monthFor(month, p.finance), lastReceived: newest(own), success: done ? workflowRates(done).success : null }];
  });
  const paid = projects.filter((p) => p.finance).flatMap((p) => months.get(p.id) ?? []), budgets = new Map<string, { budget: bigint; used: bigint }>();
  for (const m of paid) if (m.money && !spendUnknown(m, m.money.used)) { const b = entry(budgets, m.budget!.currency, () => ({ budget: BigInt(0), used: BigInt(0) })); b.budget += BigInt(m.money.budget); b.used += BigInt(m.money.used); }
  const unit = unitOf(a), level = (...levels: string[]) => paid.filter((m) => m.money && levels.includes(m.money.level)).length;
  const days = dayPoints(f, u.day, a?.day ?? null, financeIds.length > 0, first, apps, apps.some((d) => dataState([d], now.getTime()) === "RECEIVING") ? "RECEIVING" : dataState(apps, now.getTime()));
  const comparison = await compare(ids, financeIds, f, first, days);
  const asked = projects.length ? projects : everything; // a filter that finds nothing doesn't change what a person may see
  return {
    period: f.period, environment: f.environment, finance: !asked.some((p) => p.finance) ? "NONE" : asked.every((p) => p.finance) ? "ALL" : "SOME",
    totals: { projects: projects.length, active: rows.filter((r) => r.state === "RECEIVING" || r.state === "STALE").length, deployments: apps.filter((d) => d.monitoring === "ACTIVE").length, usage: days.some((d) => d.known) ? u.total : null, rates: a ? workflowRates(a.total) : null },
    month: financeIds.length ? {
      withBudget: paid.filter((m) => m.money).length, unknown: paid.filter((m) => m.money && spendUnknown(m, m.money.used)).length, budgets: [...budgets].map(([currency, b]) => ({ currency, budget: String(b.budget), used: String(b.used), percent: percentOfBig(b.used, b.budget) })),
      // a project too new or too quiet to project counts with what it has spent so far, and is counted in `unprojected`
      projected: sumMoney(paid.flatMap((m) => m.projected ?? m.spent)), unprojected: paid.filter((m) => m.gap && m.gap !== "NO_DATA").length, near: level("WARN", "HIGH"), over: level("REACHED", "EXCEEDED"),
    } : null,
    comparison: comparison?.view ?? null, days,
    intents: a ? [...a.intent].map(([code, x]) => ({ code, count: x[unit], share: a.total[unit] ? Math.round((1000 * x[unit]) / a.total[unit]) / 10 : null })).filter((x) => x.count > 0).sort((x, y) => y.count - x.count).slice(0, 6) : [], intentUnit: unit,
    rows, choices: { projects: everything.map((p) => ({ id: p.id, title: p.title })), models, deployments: f.project ? all.map((d) => ({ id: d.id, name: d.name, environment: d.environment })) : [] },
  };
}

/* ───────────── one project ───────────── */

export type CategoryRow = { code: string; count: number; share: number | null; change: number | null; isNew: boolean; success: number | null };
export type FeatureRow = { code: string; usage: Usage; uses: number; workflows: number; change: number | null };
export type Sessions = { active: number; returning: number; byFeature: { code: string; sessions: number }[]; /** deleted before this day, so the count starts there */ from: string | null };
export type Analytics = {
  period: Period; environment: Environment; finance: boolean; complexity: Complexity; status: string; state: DataState; lastReceived: string | null; first: string | null; refused: boolean;
  usage: Usage | null; activity: Activity | null; rates: Rates | null; comparison: Comparison | null; month: MonthView; days: DayPoint[];
  models: (Usage & { provider: string; model: string })[]; features: FeatureRow[]; intents: CategoryRow[]; intentUnit: "workflows" | "interactions"; sessions: Sessions | null;
  latency: { answers: number; median: number | null; p95: number | null; days: { day: string; median: number | null; p95: number | null }[] }; errors: { category: string; calls: number }[];
  alerts: AlertView[]; choices: Overview["choices"];
};

async function callDetails(id: string, f: Filters) {
  const w = where([id], f, f.period.from, f.period.to, true);
  const { rows } = await pool.query<{ kind: string; value: string; day: string; calls: string }>(`SELECT kind,value,day::text,sum(calls)::text AS calls FROM ai_call_detail_daily WHERE ${w.sql} GROUP BY kind,value,day`, w.params);
  const steps = rows.filter((r) => r.kind === "LATENCY").map((r) => ({ step: Number(r.value), day: r.day, calls: Number(r.calls) })), days = new Map<string, typeof steps>(), errors = new Map<string, number>();
  for (const s of steps) entry(days, s.day, (): typeof steps => []).push(s);
  for (const r of rows) if (r.kind === "ERROR") errors.set(r.value, (errors.get(r.value) ?? 0) + Number(r.calls));
  const both = (list: typeof steps) => ({ median: percentile(list, 0.5), p95: percentile(list, 0.95) });
  return {
    latency: { answers: steps.reduce((n, s) => n + s.calls, 0), ...both(steps), days: daysOf(f.period.from, f.period.to).map((day) => ({ day, ...both(days.get(day) ?? []) })) },
    errors: [...errors].map(([category, calls]) => ({ category, calls })).sort((a, b) => b.calls - a.calls),
  };
}

/** Sessions, never people: the applications send a scrambled session reference and nothing about who it is. */
async function sessions(f: Filters, apps: AppRow[]): Promise<Sessions | null> {
  const kept = apps.reduce<string | null>((m, d) => (d.purged_before && (!m || d.purged_before > m) ? d.purged_before : m), null);
  if (f.provider || f.model || !apps.length || (kept && kept > f.period.to)) return null;
  const params = [apps.map((d) => d.id), f.period.from, f.period.to], rows = `ai_session_day WHERE deployment_id=ANY($1::uuid[]) AND day BETWEEN $2::date AND $3::date`;
  const [all, features] = await Promise.all([
    pool.query<{ active: number; returning: number }>(`SELECT count(*)::int AS active, (count(*) FILTER (WHERE days > 1))::int AS returning FROM (SELECT count(DISTINCT day) AS days FROM ${rows} GROUP BY deployment_id,session_digest) s`, params),
    pool.query<{ code: string; sessions: number }>(`SELECT feature AS code, count(DISTINCT (deployment_id,session_digest))::int AS sessions FROM ${rows} AND feature <> '' GROUP BY feature ORDER BY 2 DESC`, params),
  ]);
  return all.rows[0].active ? { ...all.rows[0], byFeature: features.rows, from: kept && kept > f.period.from ? kept : null } : null;
}

/** The route has checked that the person may open the project. null: its product doesn't use AI. */
export async function analytics(id: string, q: Query, finance: boolean, now = new Date()): Promise<Analytics | null> {
  const config = (await pool.query<{ timezone: string; complexity: Complexity; status: string }>(`SELECT timezone,complexity,status FROM project_ai_config WHERE project_id=$1 AND uses_ai`, [id])).rows[0];
  if (!config) return null;
  const f: Filters = { ...readFilters(q, dayInZone(now, config.timezone)), project: id, complexity: null }, ids = [id], financeIds = finance ? ids : [];
  const [u, a, all, months, firsts, models, detail, alerts] = await Promise.all([usage(ids, financeIds, f, f.period.from, f.period.to, ["day", "model", "feature"]), activity(ids, f, f.period.from, f.period.to), applications(ids), monthStatus(ids, now), firstDays(ids, f), modelChoices(ids, f), callDetails(id, f), recentAlerts(id, finance)]), first = earliest(firsts.values());
  const apps = all.filter((d) => d.environment === f.environment && (!f.deployment || d.id === f.deployment)), state = dataState(apps, now.getTime()), month = months.get(id);
  if (!month) return null;
  const days = dayPoints(f, u.day, a?.day ?? null, finance, first, apps, state, config.timezone), measured = days.some((d) => d.known);
  const [earlier, people, seen] = await Promise.all([compare(ids, financeIds, f, first, days), sessions(f, apps), a && a.intent.size ? pool.query<{ intent: string; day: string }>(`SELECT intent, min(day)::text AS day FROM ai_activity_daily WHERE project_id=$1 AND environment=$2 GROUP BY intent`, [id, f.environment]) : null]);
  const unit = unitOf(a), firstSeen = new Map(seen?.rows.map((r) => [r.intent, r.day]));
  const changeOf = (kind: "intent" | "feature", code: string, of: (x: Activity) => number) => (earlier?.doneNow && earlier.doneBefore ? change(of(earlier.doneNow[kind].get(code) ?? emptyActivity()), of(earlier.doneBefore[kind].get(code) ?? emptyActivity())) : null);
  return {
    period: f.period, environment: f.environment, finance, complexity: config.complexity, status: config.status, state, lastReceived: newest(apps), first, refused: apps.some(refused),
    usage: measured ? u.total : null, activity: a && measured ? a.total : null, rates: a ? workflowRates(a.total) : null, comparison: earlier?.view ?? null, month: monthFor(month, finance),
    days, models: [...u.model.values()].sort((x, y) => y.tokens - x.tokens),
    features: [...new Set([...u.feature.keys(), ...(a ? a.feature.keys() : [])])].map((code) => { const done = a?.feature.get(code); return { code, usage: u.feature.get(code) ?? emptyUsage(finance), uses: done?.uses ?? 0, workflows: done?.workflows ?? 0, change: changeOf("feature", code, (x) => x.uses) }; }).sort((x, y) => y.uses - x.uses || y.usage.calls - x.usage.calls),
    intents: a ? [...a.intent].filter(([, x]) => x[unit] > 0).map(([code, x]) => ({
      code, count: x[unit], share: a.total[unit] ? Math.round((1000 * x[unit]) / a.total[unit]) / 10 : null, change: changeOf("intent", code, (y) => y[unit]), success: workflowRates(x).success,
      isNew: code !== "" && first !== null && first < f.period.from && (firstSeen.get(code) ?? "") >= f.period.from,
    })).sort((x, y) => y.count - x.count) : [],
    intentUnit: unit, sessions: people, ...detail, alerts, choices: { projects: [], models, deployments: all.map((d) => ({ id: d.id, name: d.name, environment: d.environment })) },
  };
}
