import { strict as assert } from "node:assert";
import { test } from "node:test";
import { budgetView, change, dataState, elapsedDays, forecast, formatPico, levelOf, percent, percentile, perUnit, period, sumMoney, workflowRates, type Activity, type MonthProgress } from "@/lib/telemetry/metrics";

/** The formulas, with numbers that can be checked by hand. */
const b = BigInt, usd = (n: number) => b(n) * b(1_000_000_000_000), T = { warn: 75, high: 90 };
const month = (start: string, end: string, now: string, over: Partial<MonthProgress> = {}): MonthProgress => ({ startMs: Date.parse(start), endMs: Date.parse(end), nowMs: Date.parse(now), activeDays: 99, silent: false, ...over });
const june = (now: string, over: Partial<MonthProgress> = {}) => month("2026-06-01T00:00Z", "2026-07-01T00:00Z", now, over);
const value = (used: number, m: MonthProgress) => { const f = forecast(usd(used), m); return "value" in f ? Number(f.value / b(10_000_000_000)) / 100 : f.gap; };

test("$120 of $200 after 15 of 30 days: 60% used, $80 left, $240 ahead, $40 over", () => {
  const v = budgetView(usd(200), usd(120), june("2026-06-16T00:00Z"), T);
  assert.deepEqual(v, { budget: String(usd(200)), used: String(usd(120)), remaining: String(usd(80)), percent: 60, level: "OK", projected: String(usd(240)), variance: String(usd(40)), gap: null });
});
test("a forecast only when the days so far say something", () => {
  assert.equal(value(5, june("2026-06-01T12:00Z")), "TOO_EARLY"); assert.equal(value(5, june("2026-06-03T23:59Z")), "TOO_EARLY"); assert.equal(value(3, june("2026-06-04T00:00Z")), 30);
  assert.equal(value(5, june("2026-06-21T00:00Z", { activeDays: 9 })), "SPARSE"); assert.equal(value(5, june("2026-06-21T00:00Z", { activeDays: 10 })), 7.5);
  assert.equal(value(5, june("2026-06-16T00:00Z", { silent: true })), "SILENT"); assert.equal(value(0, june("2026-06-16T00:00Z", { activeDays: 0 })), "NO_DATA");
  assert.equal(value(7, june("2026-07-02T00:00Z", { silent: true })), 7); // over: what was spent is what it cost
});
test("month lengths, a leap year, a month with a clock change, and a start in the middle", () => {
  const half = (start: string, end: string, now: string) => value(10, month(start, end, now));
  assert.equal(half("2028-02-01T00:00Z", "2028-03-01T00:00Z", "2028-02-11T00:00Z"), 29); assert.equal(half("2026-02-01T00:00Z", "2026-03-01T00:00Z", "2026-02-11T00:00Z"), 28); assert.equal(half("2026-12-01T00:00Z", "2027-01-01T00:00Z", "2026-12-11T00:00Z"), 31);
  // Berlin, October: 31 days and an hour
  const october = month("2026-09-30T22:00Z", "2026-10-31T23:00Z", "2026-10-31T23:00Z"); assert.ok(Math.abs(elapsedDays(october) - 31 - 1 / 24) < 1e-9);
  // first data on the 21st: 10 days of use, not 30
  assert.equal(value(5, month("2026-06-21T00:00Z", "2026-07-01T00:00Z", "2026-06-26T00:00Z", { activeDays: 5 })), 10);
});
test("levels at their exact limits, with zero and other thresholds", () => {
  const at = (used: number, budget = 200, t = T) => levelOf(usd(used), usd(budget), t);
  assert.deepEqual([149, 150, 179, 180, 199, 200, 201].map((n) => at(n)), ["OK", "WARN", "WARN", "HIGH", "HIGH", "REACHED", "EXCEEDED"]);
  assert.equal(at(0, 0), "OK"); assert.equal(at(1, 0), "EXCEEDED"); assert.equal(at(100, 200, { warn: 50, high: 60 }), "WARN");
  assert.equal(budgetView(b(0), b(0), june("2026-06-16T00:00Z"), T).percent, null);
  assert.equal(budgetView(usd(200), usd(200) - b(1), june("2026-06-16T00:00Z"), T).percent, 99.9); // never 100 before it is
});
test("nothing to divide by is unknown, and few cases say nothing", () => {
  assert.equal(percent(0, 0), null); assert.equal(perUnit("100", 0), null); assert.equal(change(5, 0), null); assert.equal(change(6, 3), null); assert.equal(change(30, 20), 50); assert.equal(change(0, 40), -100);
});
test("task rates come from endings the application reported, and running tasks don't count yet", () => {
  const a = (over: Partial<Activity>): Activity => ({ interactions: 0, workflows: 0, completed: 0, failed: 0, handedOff: 0, escalations: 0, uses: 0, unfinished: 0, ...over });
  assert.deepEqual(workflowRates(a({ workflows: 12, completed: 7, failed: 1, unfinished: 2, handedOff: 3 })), { eligible: 10, running: 2, success: 70, failure: 10, abandoned: 20, escalation: 25 });
  assert.equal(workflowRates(a({ workflows: 5, unfinished: 5 })).success, null); // never reports endings: no 0%
  assert.deepEqual(workflowRates(a({})), { eligible: 0, running: 0, success: null, failure: null, abandoned: null, escalation: null });
});
test("median and 95th percentile by nearest rank", () => {
  const step = (ms: number) => Math.ceil(Number((Math.log(ms) / Math.log(1.02)).toFixed(6))), of = (list: number[], p: number) => percentile(list.map((ms) => ({ step: step(ms), calls: 1 })), p);
  for (const [list, p, exact] of [[[100, 200, 300, 400, 5000], 0.5, 300], [Array.from({ length: 100 }, (_, i) => 10 * (i + 1)), 0.95, 950], [[42], 0.95, 42], [[0, 0, 900], 0.5, 1]] as const) assert.ok(Math.abs(of([...list].map((n) => n || 1), p)! - exact) <= Math.max(1, exact * 0.011), `${exact} ${of([...list], p)}`);
  assert.equal(percentile([], 0.5), null);
});
test("periods compare whole days with as many days before them", () => {
  const p = (range: Parameters<typeof period>[0], today = "2026-03-10", from?: string, to?: string) => { const x = period(range, today, from, to); return x && [x.from, x.to, x.compareTo, x.previousFrom, x.previousTo]; };
  assert.deepEqual(p("7d"), ["2026-03-04", "2026-03-10", "2026-03-09", "2026-02-26", "2026-03-03"]); assert.deepEqual(p("month"), ["2026-03-01", "2026-03-10", "2026-03-09", "2026-02-20", "2026-02-28"]);
  assert.deepEqual(p("today"), ["2026-03-10", "2026-03-10", null, null, null]); assert.deepEqual(p("prev"), ["2026-02-01", "2026-02-28", "2026-02-28", "2026-01-04", "2026-01-31"]);
  assert.deepEqual(p("prev", "2026-01-31")?.slice(0, 2), ["2025-12-01", "2025-12-31"]); assert.deepEqual(p("custom", "2026-03-10", "2026-03-01", "2026-04-01")?.slice(0, 3), ["2026-03-01", "2026-03-10", "2026-03-09"]);
  for (const [from, to] of [["2026-02-30", "2026-03-01"], ["2026-03-05", "2026-03-01"], ["2026-04-01", "2026-04-02"], ["2024-01-01", "2026-01-01"], [undefined, "2026-03-01"]]) assert.equal(p("custom", "2026-03-10", from, to), null);
});
test("what silence means depends on the application", () => {
  const now = Date.parse("2026-06-10T00:00Z"), d = (monitoring: "ACTIVE" | "PAUSED" | "ENDED", last: string | null, service_status = "RUNNING") => ({ monitoring, service_status, last_ingested_at: last }), old = "2026-06-01T00:00Z", fresh = "2026-06-09T12:00Z";
  assert.deepEqual([[], [d("ACTIVE", null)], [d("PAUSED", old)], [d("ENDED", old)], [d("ACTIVE", old)], [d("ACTIVE", old, "STOPPED"), d("ACTIVE", fresh)], [d("ACTIVE", fresh), d("ACTIVE", old)]].map((x) => dataState(x, now)), ["NO_DEPLOYMENT", "AWAITING", "PAUSED", "ENDED", "STALE", "RECEIVING", "STALE"]);
});
test("amounts: small ones stay visible, currencies stay apart", () => {
  assert.deepEqual([usd(1234), b(5_000_000_000), b(4_200_000_000), b(1), b(0), -usd(40)].map((n) => formatPico(n, "USD")), ["1,234.00 USD", "0.005 USD", "0.0042 USD", "<0.0001 USD", "0.00 USD", "−40.00 USD"]);
  assert.deepEqual(sumMoney([{ currency: "USD", pico: "1" }, { currency: "EUR", pico: "5" }, { currency: "USD", pico: "2" }]), [{ currency: "EUR", pico: "5" }, { currency: "USD", pico: "3" }]);
});
