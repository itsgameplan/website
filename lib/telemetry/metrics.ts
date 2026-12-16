import { addDays, daysBetween } from "@/lib/format";

/**
 * The formulas of Production Intelligence, without a database, so the screens, the warnings and the tests share them.
 * In words: docs/production-intelligence/ANALYTICS_DEFINITIONS.md. Safe in the browser.
 *
 * Money is in pico-units (10^-12 of a currency): text between server and browser, BigInt in sums, always per currency.
 * "Unknown" is null everywhere and is never shown as 0.
 */
const B = BigInt, ZERO = B(0), HUNDRED = B(100);
/** A minor unit (cent) is 10^10 pico. */
export const PICO_PER_MINOR = B(10_000_000_000);
export type Money = { currency: string; pico: string };

/** "1,234.50 USD"; amounts below 1 keep enough digits to say something ("0.0042 USD"). */
export function formatPico(pico: string | bigint, currency: string): string {
  const value = B(pico), abs = value < ZERO ? -value : value, sign = value < ZERO ? "−" : "", cents = (abs + PICO_PER_MINOR / B(2)) / PICO_PER_MINOR;
  if (cents >= HUNDRED || abs === ZERO) return `${sign}${(cents / HUNDRED).toLocaleString("en-US")}.${String(cents % HUNDRED).padStart(2, "0")} ${currency}`;
  const amount = Number(abs) / 1e12;
  return amount < 0.0001 ? `${sign}<0.0001 ${currency}` : `${sign}${amount.toFixed(4).replace(/0{1,2}$/, "")} ${currency}`;
}
/** For drawing only; amounts in words come from formatPico. */
export const picoToNumber = (pico: string | bigint) => Number(pico) / 1e12;
/** Added up per currency, the largest first. */
export function sumMoney(items: readonly Money[]): Money[] {
  const by = new Map<string, bigint>();
  for (const m of items) by.set(m.currency, (by.get(m.currency) ?? ZERO) + B(m.pico));
  return [...by].sort(([a, x], [b, y]) => (x === y ? a.localeCompare(b) : x > y ? -1 : 1)).map(([currency, pico]) => ({ currency, pico: String(pico) }));
}

/* ───────────── ratios ───────────── */

/** part of whole in percent with one decimal; null when there is nothing to divide by. */
export const percent = (part: number, whole: number): number | null => (whole > 0 ? Math.round((1000 * part) / whole) / 10 : null);
/** The same for budgets: exact, and rounded down so 99.99% never reads as 100%. */
export const percentOfBig = (part: bigint, whole: bigint): number | null => (whole > ZERO ? Number((part * B(1000)) / whole) / 10 : null);
export const perUnit = (total: string | bigint, count: number): string | null => (count > 0 ? String(B(total) / B(count)) : null);

/** With fewer cases than this in the two periods together, a change in percent says nothing, so none is shown. */
export const MIN_SAMPLE = 20;
/** Change against the earlier period in percent; null when the earlier one is empty or there are too few cases. */
export const change = (now: number, before: number): number | null => (before > 0 && now + before >= MIN_SAMPLE ? Math.round((1000 * (now - before)) / before) / 10 : null);
export const changeOfMoney = (now: string, before: string): number | null => (B(before) > ZERO ? Math.round(Number(((B(now) - B(before)) * B(10_000)) / B(before)) / 10) / 10 : null);

/* ───────────── workflows ───────────── */

export type Activity = { interactions: number; workflows: number; completed: number; failed: number; handedOff: number; escalations: number; uses: number; /** no ending reported, and begun before yesterday */ unfinished: number };
/**
 * How tasks ended, from what the application reported, never from whether the AI provider answered. Tasks that began
 * today or yesterday and haven't ended may still be running and don't count yet. An application that never reports
 * endings has no rates at all, instead of 0%.
 */
export function workflowRates(a: Activity) {
  const ended = a.completed + a.failed, reports = ended > 0, eligible = reports ? ended + a.unfinished : 0;
  return {
    eligible, running: Math.max(0, a.workflows - ended - a.unfinished), success: percent(a.completed, eligible), failure: percent(a.failed, eligible), abandoned: percent(a.unfinished, eligible),
    // a hand-over is known at once, so here every task that began counts
    escalation: percent(a.handedOff, a.workflows),
  };
}

/* ───────────── response times ───────────── */

/**
 * Times are kept per day in steps of 2%, so days can be added up and a median or 95th percentile is still within 1% of
 * the exact one. latencyStep is the SQL that files a time.
 */
export const latencyStep = (ms: string) => `ceil(round((ln(GREATEST(${ms},1)::float8)/ln(1.02::float8))::numeric,6))::int`;
const latencyOf = (step: number) => (step <= 0 ? 1 : Math.pow(1.02, step - 0.5));
/** Nearest rank: the smallest time that at least `p` of the answers stayed within. */
export function percentile(steps: readonly { step: number; calls: number }[], p: number): number | null {
  const rank = Math.ceil(p * steps.reduce((n, s) => n + s.calls, 0) - 1e-9);
  let seen = 0;
  for (const s of [...steps].sort((a, b) => a.step - b.step)) { seen += s.calls; if (seen >= rank) return Math.round(latencyOf(s.step)); }
  return null;
}

/* ───────────── periods ───────────── */

export const RANGES = { today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", month: "This month", prev: "Last month", custom: "Custom dates" } as const;
export type Range = keyof typeof RANGES;
export const MAX_DAYS = 366;
/** from..to is what is shown. Comparisons use whole days only: from..compareTo against the same number of days before it. */
export type Period = { range: Range; from: string; to: string; today: string; compareTo: string | null; previousFrom: string | null; previousTo: string | null };

const isDay = (v: string | null | undefined): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && addDays(v, 0) === v);
const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
/** null: the dates make no sense. */
export function period(range: Range, today: string, from?: string | null, to?: string | null): Period | null {
  const lastMonthEnd = addDays(monthStart(today), -1);
  const [a, b] = { today: [today, today], "7d": [addDays(today, -6), today], "30d": [addDays(today, -29), today], month: [monthStart(today), today], prev: [monthStart(lastMonthEnd), lastMonthEnd], custom: [from, to] }[range];
  if (!isDay(a) || !isDay(b) || a > b || a > today || daysBetween(a, b) >= MAX_DAYS) return null;
  const end = b > today ? today : b, compareTo = end === today ? addDays(today, -1) : end, days = daysBetween(a, compareTo) + 1;
  return { range, from: a, to: end, today, ...(days > 0 ? { compareTo, previousFrom: addDays(a, -days), previousTo: addDays(a, -1) } : { compareTo: null, previousFrom: null, previousTo: null }) };
}
export const daysOf = (from: string, to: string) => Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));

/* ───────────── is anything arriving? ───────────── */

export const STALE_HOURS = 48;
export type DataState = "NO_DEPLOYMENT" | "AWAITING" | "PAUSED" | "ENDED" | "STALE" | "RECEIVING";
export type DeploymentState = { monitoring: "ACTIVE" | "PAUSED" | "ENDED"; service_status: string; last_ingested_at: string | null };
/** An application that was stopped on purpose is not expected to report. */
export const isStale = (d: DeploymentState, now: number) => d.monitoring === "ACTIVE" && d.service_status !== "STOPPED" && d.last_ingested_at !== null && now - Date.parse(d.last_ingested_at) > STALE_HOURS * 3_600_000;
/** What can be said about several applications together; one that went silent is enough for STALE. */
export function dataState(deployments: readonly DeploymentState[], now: number): DataState {
  if (!deployments.length) return "NO_DEPLOYMENT";
  const active = deployments.filter((d) => d.monitoring === "ACTIVE");
  if (!active.length) return deployments.some((d) => d.monitoring === "PAUSED") ? "PAUSED" : "ENDED";
  if (!active.some((d) => d.last_ingested_at)) return "AWAITING";
  return active.some((d) => isStale(d, now)) ? "STALE" : "RECEIVING";
}

/* ───────────── budgets and forecasts ───────────── */

export type ForecastGap = "NO_DATA" | "TOO_EARLY" | "SPARSE" | "SILENT";
export const FORECAST_MIN_DAYS = 3, FORECAST_MIN_COVERAGE = 0.5;
/** startMs: the start of the month, or of the first day with data when that was later. activeDays: days with data. */
export type MonthProgress = { startMs: number; endMs: number; nowMs: number; activeDays: number; silent: boolean };
/** Days gone since startMs. */
export const elapsedDays = (m: MonthProgress) => Math.max(0, Math.min(m.nowMs, m.endMs) - m.startMs) / 86_400_000;

/**
 * What the month will have used at its end if it goes on as it has: used / time gone x whole time. Says why not when the
 * figures say too little. A month that is over needs no forecast.
 */
export function forecast(used: bigint, m: MonthProgress): { value: bigint } | { gap: ForecastGap } {
  if (!m.activeDays) return { gap: "NO_DATA" };
  if (m.nowMs >= m.endMs) return { value: used };
  const days = elapsedDays(m);
  if (m.silent) return { gap: "SILENT" };
  if (days < FORECAST_MIN_DAYS) return { gap: "TOO_EARLY" };
  if (m.activeDays / Math.ceil(days) < FORECAST_MIN_COVERAGE) return { gap: "SPARSE" };
  return { value: (used * B(Math.round(m.endMs - m.startMs))) / B(Math.round(m.nowMs - m.startMs)) };
}

export type Level = "OK" | "WARN" | "HIGH" | "REACHED" | "EXCEEDED";
export const LEVEL_LABELS: Record<Level, string> = { OK: "Within budget", WARN: "Approaching budget", HIGH: "High use", REACHED: "Budget reached", EXCEEDED: "Over budget" };
export type Thresholds = { warn: number; high: number };
export const DEFAULT_THRESHOLDS: Thresholds = { warn: 75, high: 90 };
export function levelOf(used: bigint, budget: bigint, t: Thresholds): Level {
  if (used > budget) return "EXCEEDED";
  if (budget <= ZERO) return "OK";
  if (used === budget) return "REACHED";
  return used * HUNDRED >= budget * B(t.high) ? "HIGH" : used * HUNDRED >= budget * B(t.warn) ? "WARN" : "OK";
}

/** Nothing arrived this month and nobody is reporting: use is unknown, so a budget isn't "0% used". */
export const unmeasured = (m: { calls: number; state: DataState }) => m.calls === 0 && m.state !== "RECEIVING";
/** The same when there were calls but none of them could be priced, or counted. */
export const spendUnknown = (m: { calls: number; state: DataState; unpriced: number; missingUsage: number }, used: string) => unmeasured(m) || (B(used) === ZERO && m.unpriced + m.missingUsage > 0);
export const tokensUnknown = (m: { calls: number; state: DataState; noTokens: number }, used: string) => unmeasured(m) || (B(used) === ZERO && m.noTokens > 0);

/** percent null: a budget of zero. variance: projected minus budget, so above zero is too much. */
export type BudgetView = { budget: string; used: string; remaining: string; percent: number | null; level: Level; projected: string | null; variance: string | null; gap: ForecastGap | null };
/** Used against a budget, both in pico-units or both in tokens. */
export function budgetView(budget: bigint, used: bigint, month: MonthProgress, t: Thresholds): BudgetView {
  const f = forecast(used, month), ahead = "value" in f ? f.value : null;
  return { budget: String(budget), used: String(used), remaining: String(budget - used), percent: percentOfBig(used, budget), level: levelOf(used, budget, t), projected: ahead === null ? null : String(ahead), variance: ahead === null ? null : String(ahead - budget), gap: "gap" in f ? f.gap : null };
}
