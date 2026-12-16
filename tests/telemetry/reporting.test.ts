import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { addProject, addUser } from "../helpers/seed";
import { ctx, installWave2, is, n, request, signInAs, type Db } from "../helpers/wave2";
import type { AppUser } from "@/lib/permissions";
import { percentile, type Money } from "@/lib/telemetry/metrics";

/**
 * Production Intelligence from event to screen data: events go in through the real intake, totals are made by the real
 * job, and every figure is compared with the events themselves. "Now" is fixed: 15 of June's 30 days are over.
 */
const NOW = new Date("2026-06-16T00:00:00Z"), DAY = 86_400_000;
let db: Db, seq = 0;
const who = {} as Record<"boss" | "fin" | "pm" | "pmfin" | "dev" | "outsider", AppUser>;
let P: typeof import("@/lib/telemetry/projects"), A: typeof import("@/lib/telemetry/aggregate"), I: typeof import("@/lib/telemetry/ingest"), R: typeof import("@/lib/telemetry/reporting"), W: typeof import("@/lib/telemetry/alerts");
let overviewRoute: typeof import("@/app/api/admin/production/route"), projectRoute: typeof import("@/app/api/admin/projects/[id]/ai/analytics/route");

before(async () => {
  db = await installWave2();
  for (const [id, role] of [["boss", "ADMIN"], ["fin", "FINANCE"], ["pm", "PROJECT_MANAGER"], ["pmfin", "PROJECT_MANAGER"], ["dev", "MEMBER"], ["outsider", "PROJECT_MANAGER"]] as const) who[id] = await addUser(db.pool, id, role);
  P = await import("@/lib/telemetry/projects"); A = await import("@/lib/telemetry/aggregate"); I = await import("@/lib/telemetry/ingest"); R = await import("@/lib/telemetry/reporting"); W = await import("@/lib/telemetry/alerts");
  overviewRoute = await import("@/app/api/admin/production/route"); projectRoute = await import("@/app/api/admin/projects/[id]/ai/analytics/route");
  await (await import("@/lib/telemetry/price-admin")).addPrice({ provider: "acme", model: "m-1", effectiveFrom: "2026-01-01", input: "2", output: "10", cacheRead: "0.2", source: "fixture", verifiedOn: "2026-01-01" }, "boss");
});
beforeEach(async () => { signInAs(null); await db.pool.query(`UPDATE project SET archived=true`); }); // every test has its own portfolio
after(async () => { await db.db.close(); });

type App = { id: string; deployment: string; key: string };
async function app(config: Record<string, unknown> = {}, opts: { id?: string; environment?: string } = {}): Promise<App> {
  const id = opts.id ?? await addProject(db.pool, `r-${++seq}`, `Project ${String(seq).padStart(2, "0")}`, "Acme", [{ id: "pm", canEdit: true }, { id: "pmfin", canEdit: true, finance: true }, { id: "dev" }, { id: "fin" }]);
  if (!opts.id) await P.saveAiConfig(id, { usesAi: true, complexity: "MEDIUM", timezone: "UTC", intents: ["price_enquiry", "booking"], features: ["chat", "search"], ...config }, "boss", { finance: true });
  const environment = opts.environment ?? "PRODUCTION", deployment = await P.addDeployment(id, { name: `Bot ${environment.toLowerCase()}`, environment, applicationId: "bot" }, "pm");
  return { id, deployment, key: (await P.issueKey(id, deployment, {}, "pm")).key };
}
const on = (day: string, time = "10:00:00") => `2026-${day}T${time}Z`;
const call = (at: string, over: object = {}) => ({ schemaVersion: 1, eventId: randomUUID(), type: "model.call", occurredAt: at, provider: "acme", model: "m-1", tokens: { input: 100, output: 10, cacheRead: 50, reasoning: 4 }, outcome: "success", durationMs: 700, ...over });
const paid = (at: string, amount: string, over: object = {}) => call(at, { reportedCost: { amount, currency: "USD" }, ...over });
const step = (type: string, at: string, over: object = {}) => ({ schemaVersion: 1, eventId: randomUUID(), type, occurredAt: at, ...over });
async function feed(a: App, events: unknown[], now = NOW) {
  const sender = await I.authenticate(`Bearer ${a.key}`); assert.ok(!("status" in sender));
  const result = await I.ingest(sender, events, now.getTime());
  await A.aggregateDeployment(a.deployment); await heard(a, new Date(now.getTime() - 3_600_000));
  return result;
}
const heard = (a: App, at: Date) => db.pool.query(`UPDATE monitored_deployment SET last_ingested_at=$2 WHERE id=$1`, [a.deployment, at.toISOString()]);
const q = (query: string) => new URLSearchParams(query);
const all = (query = "", user = who.boss, now = NOW) => R.overview(user, q(query), now);
const one = async (a: App, query = "", finance = true, now = NOW) => (await R.analytics(a.id, q(query), finance, now))!;
const usd = (amount: number) => String(BigInt(Math.round(amount * 1e6)) * BigInt(1_000_000)), dollars = (list: Money[] | null | undefined) => Number(list?.find((m) => m.currency === "USD")?.pico ?? 0) / 1e12;
const days = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `06-${String(from + i).padStart(2, "0")}`);

test("$200 budget, $120 spent on day 15 of 30: the same on both screens", async () => {
  const a = await app({ monthlyBudgetMinor: "20000", budgetCurrency: "USD" });
  await feed(a, days(1, 15).map((d) => paid(on(d), "8")));
  const month = (await one(a)).month, o = await all();
  assert.deepEqual(month.finance!.money, { budget: usd(200), used: usd(120), remaining: usd(80), percent: 60, level: "OK", projected: usd(240), variance: usd(40), gap: null });
  assert.deepEqual(o.rows[0].month, month); assert.deepEqual(o.month!.budgets, [{ currency: "USD", budget: usd(200), used: usd(120), percent: 60 }]); assert.deepEqual(o.month!.projected, [{ currency: "USD", pico: usd(240) }]);
  // a budget is for the whole month, whatever the screen is filtered on
  assert.deepEqual((await one(a, "range=7d&provider=acme")).month, month);
});

test("global totals are the sum of the projects', and both equal the events; filters agree; currencies stay apart", async () => {
  const [a, b] = [await app(), await app({ complexity: "HIGH" })], at = days(1, 15);
  const events = (i: number) => at.flatMap((d, k) => [call(on(d), { feature: "chat", tokens: { input: 100 * k + i, output: 7 * k, cacheRead: k, cacheWrite: 3, cacheWriteLong: 2, reasoning: k } }), paid(on(d, "12:00:00"), "0.5", { provider: "other", model: "x-1", feature: "search" }), call(on(d), { reportedCost: { amount: "2", currency: "EUR" } })]);
  await feed(a, events(1)); await feed(b, events(2));
  for (const query of ["", "range=7d", "range=custom&from=2026-06-03&to=2026-06-05", "provider=other", "model=m-1&provider=acme", "complexity=HIGH", `project=${a.id}`]) {
    const o = await all(query), f = R.readFilters(q(query), "2026-06-16"), u = o.totals.usage!;
    const params = [f.period.from, f.period.to, f.provider, f.model, o.rows.map((r) => r.id)], rows = `FROM ai_usage_event e JOIN monitored_deployment d ON d.id=e.deployment_id WHERE e.type='model.call' AND e.day BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR provider=$3) AND ($4::text IS NULL OR model=$4) AND d.project_id=ANY($5::bigint[])`;
    const raw = (await db.pool.query(`SELECT count(*)::int AS calls, sum(input_tokens+output_tokens+COALESCE(cache_read_tokens,0)+COALESCE(cache_write_tokens,0)+COALESCE(cache_write_long_tokens,0))::int AS tokens, sum(reasoning_tokens)::int AS reasoning ${rows}`, params)).rows[0];
    const money = Object.fromEntries((await db.pool.query(`SELECT cost_currency AS c, sum(cost_pico)::text AS p ${rows} GROUP BY 1`, params)).rows.map((r) => [r.c, r.p]));
    assert.deepEqual([u.calls, u.tokens, u.reasoning], [raw.calls, raw.tokens, raw.reasoning], query); assert.equal(u.tokens, u.input + u.output + u.cacheRead + u.cacheWrite);
    assert.deepEqual(Object.fromEntries(u.cost!.map((m) => [m.currency, m.pico])), money, query);
    for (const k of ["calls", "tokens", "unpriced"] as const) { assert.equal(o.rows.reduce((s, r) => s + r.usage![k], 0), u[k]); assert.equal(o.days.reduce((s, d) => s + d.usage[k], 0), u[k]); }
    for (const r of o.rows) { const p = await one({ id: r.id } as App, query.replace(/complexity=HIGH|project=\d+/, "")); assert.deepEqual(p.usage, r.usage); for (const list of [p.models, p.features.map((x) => x.usage)]) assert.equal(list.reduce((s, x) => s + x.tokens, 0), r.usage!.tokens); }
  }
  assert.equal((await all("complexity=HIGH")).rows.length, 1); assert.equal((await all("complexity=LOW")).totals.usage, null);
});

test("invalid filters are refused, not ignored", async () => {
  for (const query of ["range=forever", "range=custom&from=2026-06-31&to=2026-07-01", "range=custom", "environment=PROD", "complexity=HUGE", "project=1%20OR%201", "deployment=x", "provider=A'B", "model=a%20b"]) await assert.rejects(all(query), is(400), query);
  signInAs(who.boss); assert.equal((await overviewRoute.GET(new Request("http://localhost/api?range=constructor"))).status, 400);
});

test("staging and Gameplan's own AI use are left out unless asked for", async () => {
  const a = await app(), s = await app({}, { id: a.id, environment: "STAGING" });
  await feed(a, [paid(on("06-10"), "1")]); await feed(s, [paid(on("06-10"), "50"), paid(on("06-10"), "50")]);
  await db.pool.query(`INSERT INTO ai_usage_record(project_id,provider,model,operation,status,cost_micros,actual_cost_micros) VALUES($1,'anthropic','claude','TEST','COMPLETED',900000000,900000000)`, [a.id]).catch((e) => assert.match(String(e), /column|null/)); // whatever it holds, it is another table
  assert.equal(dollars((await all()).totals.usage!.cost), 1); assert.equal(dollars((await one(a)).month.finance!.spent), 1);
  assert.equal(dollars((await all("environment=STAGING")).totals.usage!.cost), 100); assert.equal((await one(a, "environment=STAGING")).usage!.calls, 2);
});

test("who sees what: members use, finance people money, others nothing", async () => {
  const a = await app({ monthlyBudgetMinor: "20000", budgetCurrency: "USD", monthlyTokenBudget: "1000" }), hidden = await addProject(db.pool, `r-${++seq}`, "Hidden", "Secret Ltd", []);
  await P.saveAiConfig(hidden, { usesAi: true, complexity: "LOW", timezone: "UTC" }, "boss", { finance: true });
  await feed(a, days(1, 15).map((d) => paid(on(d), "12")));
  const { checkAlerts } = W; await checkAlerts(a.id, NOW);
  for (const user of [who.dev, who.pm]) {
    const o = await all("", user), p = await one(a, "", false), text = JSON.stringify([o, p]);
    assert.equal(o.rows.length, 1); assert.equal(o.totals.usage!.calls, 15); assert.equal(o.finance, "NONE"); assert.equal(o.month, null); assert.equal(o.totals.usage!.cost, null);
    assert.ok(!/USD|"180|Secret|BUDGET|FORECAST/.test(text.replace(/"tokenBudget":\{[^}]*\}/g, "")), "no amount, currency or money warning");
  }
  for (const user of [who.fin, who.pmfin]) { const o = await all("", user); assert.deepEqual([o.finance, o.rows.length, dollars(o.totals.usage!.cost)], ["ALL", 1, 180]); }
  assert.equal((await all("", who.outsider)).rows.length, 0); assert.equal((await all(`project=${a.id}`, who.outsider)).totals.usage, null); assert.equal((await all()).rows.length, 2);
  const get = async (user: AppUser | null) => { signInAs(user); const r = await projectRoute.GET(request(), ctx({ id: a.id })); return [r.status, r.status === 200 ? (await r.json()).finance : null]; };
  assert.deepEqual(await get(who.dev), [200, false]); assert.deepEqual(await get(who.pm), [200, false]); assert.deepEqual(await get(who.pmfin), [200, true]); assert.deepEqual(await get(who.fin), [200, true]);
  assert.ok([403, 404].includes((await get(who.outsider))[0] as number)); assert.equal((await get(null))[0], 401);
  signInAs(null); assert.equal((await overviewRoute.GET(request())).status, 401);
  assert.ok(!JSON.stringify([await all(), await one(a)]).match(/key_digest|key_prefix|gpt_|session_digest/));
});

test("money of some projects only: the totals cover those and say so", async () => {
  const [a, b] = [await app(), await app()]; await db.pool.query(`UPDATE project_member SET can_view_finance=false WHERE project_id=$1 AND user_id='pmfin'`, [b.id]);
  await feed(a, [paid(on("06-10"), "1")]); await feed(b, [call(on("06-10"), { reportedCost: { amount: "7", currency: "EUR" } })]);
  const o = await all("", who.pmfin); assert.equal(o.finance, "SOME"); assert.equal(o.totals.usage!.calls, 2); assert.deepEqual(o.totals.usage!.cost, [{ currency: "USD", pico: usd(1) }]); assert.equal(o.rows.find((r) => r.id === b.id)!.usage!.cost, null);
  assert.ok(!JSON.stringify(o).includes("EUR"));
});

test("missing is never zero: each reason has its own name", async () => {
  const none = await addProject(db.pool, `r-${++seq}`, "None", "Acme", [{ id: "pm", canEdit: true }]); await P.saveAiConfig(none, { usesAi: true, complexity: "LOW", timezone: "UTC" }, "boss", { finance: true });
  const waiting = await app(), stale = await app(), paused = await app(), quiet = await app(), mixed = await app(), delivered = await app();
  for (const a of [stale, paused, delivered]) await feed(a, [call(on("06-05"))]);
  await heard(stale, new Date(NOW.getTime() - 5 * DAY)); await db.pool.query(`UPDATE monitored_deployment SET monitoring='PAUSED' WHERE id=$1`, [paused.deployment]); await db.pool.query(`UPDATE project SET status='Delivered' WHERE id=$1`, [delivered.id]).catch(() => {});
  await feed(quiet, [call("2026-05-20T10:00:00Z")]);
  await feed(mixed, [call(on("06-05")), call(on("06-05"), { model: "nobody-knows" }), call(on("06-05"), { tokens: { input: null, output: null } }), paid(on("06-05"), "1", { tokens: { input: null, output: null } })]);
  const o = await all(), row = (id: string) => o.rows.find((r) => r.id === id)!;
  assert.deepEqual([none, waiting.id, stale.id, paused.id, quiet.id, delivered.id].map((id) => row(id).state), ["NO_DEPLOYMENT", "AWAITING", "STALE", "PAUSED", "RECEIVING", "RECEIVING"]);
  assert.deepEqual([none, waiting.id].map((id) => row(id).usage), [null, null]); assert.equal(row(quiet.id).usage!.calls, 0); assert.equal(row(delivered.id).usage!.calls, 1);
  const m = row(mixed.id).usage!; assert.deepEqual([m.calls, m.unpriced, m.missingUsage, m.noTokens], [4, 1, 1, 2]); assert.deepEqual(m.reported, [{ currency: "USD", pico: usd(1) }]);
  const s = await one(stale); assert.deepEqual(["2026-06-04", "2026-06-05", "2026-06-11", "2026-06-12"].map((d) => s.days.find((x) => x.day === d)!.known), [false, true, true, false]); // silent from the 11th on
  assert.equal(s.month.gap, "SILENT"); assert.equal((await one(waiting)).usage, null);
});

test("repeats change nothing, late events are added to their own day", async () => {
  const a = await app(), events = [call(on("06-10")), call(on("06-12"))]; await feed(a, events); const before = (await one(a)).usage;
  await feed(a, events); assert.deepEqual((await one(a)).usage, before);
  await feed(a, [call(on("06-10", "23:59:00"))]); const x = await one(a); assert.deepEqual(x.days.filter((d) => d.usage.calls).map((d) => [d.day, d.usage.calls]), [["2026-06-10", 2], ["2026-06-12", 1]]);
});

test("tasks: many calls are one task, success is the task's ending, and nothing is divided by zero", async () => {
  const a = await app(), flow = (id: string, day: string, end?: string, over: object = {}) => [step("workflow.started", on(day), { workflowId: id, intent: "booking", feature: "chat" }), ...[1, 2, 3].map((m) => call(on(day, `10:0${m}:00`), { workflowId: id })), ...(end ? [step(end, on(day, "10:09:00"), { workflowId: id, ...over })] : [])];
  await feed(a, [...flow("w1", "06-10", "workflow.completed"), ...flow("w2", "06-10", "workflow.failed"), ...flow("w3", "06-10"), ...flow("w4", "06-15"), step("human.escalation", on("06-10", "10:05:00"), { workflowId: "w2" }), call(on("06-11"), { outcome: "error", errorCategory: "overloaded", retryOf: "evt-12345678" })]);
  const x = await one(a); assert.deepEqual(x.rates, { eligible: 3, running: 1, success: 33.3, failure: 33.3, abandoned: 33.3, escalation: 25 });
  assert.deepEqual([x.usage!.calls, x.usage!.succeeded, x.usage!.failed, x.usage!.retries, x.activity!.workflows], [13, 12, 1, 1, 4]); assert.deepEqual(x.errors, [{ category: "overloaded", calls: 1 }]);
  assert.deepEqual(x.intents.map((i) => [i.code, i.count, i.share, i.success]), [["booking", 4, 100, 33.3]]); assert.equal(x.intentUnit, "workflows");
  assert.equal((await one(a, "provider=acme")).rates, null); // tasks have no provider
  const b = await app(); await feed(b, [call(on("06-10"))]); const y = await one(b); assert.deepEqual([y.rates!.success, y.rates!.escalation, y.comparison, y.sessions], [null, null, null, null]);
});

test("the comparison uses as many whole days before, and only if they were measured", async () => {
  const a = await app(), many = (day: string, count: number, over: object = {}) => Array.from({ length: count }, () => call(day, over));
  await feed(a, [...many("2026-05-28T10:00:00Z", 1), ...many(on("06-03"), 10, { workflowId: "o1", intent: "booking" }), ...many(on("06-08"), 10), ...many(on("06-09"), 100), ...many(on("06-10"), 30), ...many(on("06-15"), 10, { feature: "search" })]);
  const c = (await one(a, "range=7d")).comparison!; // 10 to 15 June against 4 to 9 June
  assert.deepEqual([c.from, c.to], ["2026-06-04", "2026-06-09"]); assert.equal(c.calls, -63.6); assert.equal(c.cost![0].change, -63.6); assert.equal(c.workflows, null);
  assert.equal((await one(a, "range=30d")).comparison, null); assert.equal((await one(a, "range=today")).comparison, null);
});

test("new kinds of request are marked, features by the sessions that used them", async () => {
  const a = await app(), s = (n2: number) => `session-reference-${n2}`;
  await feed(a, [call("2026-05-25T10:00:00Z", { interactionId: "i1", intent: "booking" }), call(on("06-02"), { interactionId: "i2", intent: "booking", sessionRef: s(1), feature: "chat" }), call(on("06-03"), { interactionId: "i3", intent: "price_enquiry", sessionRef: s(1), feature: "search" }), call(on("06-03"), { interactionId: "i4", intent: "brand_new_thing", sessionRef: s(2), feature: "chat" })]);
  const x = await one(a); assert.deepEqual(x.intents.map((i) => [i.code, i.isNew]).sort(), [["booking", false], ["price_enquiry", true], ["unlisted", true]]); assert.equal(x.intentUnit, "interactions");
  assert.deepEqual(x.sessions, { active: 2, returning: 1, byFeature: [{ code: "chat", sessions: 2 }, { code: "search", sessions: 1 }], from: null });
});

test("median and 95th percentile are within 1% of the exact ones, over several days", async () => {
  const a = await app(); let seed = 7; const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647, times = Array.from({ length: 600 }, () => Math.round(80 * Math.exp(4 * random())));
  for (let i = 0; i < 600; i += 300) await feed(a, times.slice(i, i + 300).map((durationMs, k) => call(on(days(1, 15)[k % 15]), { durationMs })).concat([call(on("06-01"), { outcome: "timeout", durationMs: 60_000 })]));
  const sorted = [...times].sort((x, y) => x - y), l = (await one(a)).latency; assert.equal(l.answers, 600); // the timeout isn't a response time
  for (const [got, p] of [[l.median!, 0.5], [l.p95!, 0.95]]) { const exact = sorted[Math.ceil(p * 600) - 1]; assert.ok(Math.abs(got - exact) <= exact * 0.011 + 1, `${got} ${exact}`); }
  assert.equal(percentile([], 0.95), null);
});

test("the month begins at midnight where the project is", async () => {
  const a = await app({ timezone: "Asia/Tokyo" }); await feed(a, [paid("2026-05-31T14:59:00Z", "1"), paid("2026-05-31T15:00:00Z", "2")]);
  const x = await one(a); assert.equal(dollars(x.month.finance!.spent), 2); assert.equal(x.month.progress.startMs, Date.parse("2026-05-31T15:00:00Z")); assert.equal(x.month.progress.endMs, Date.parse("2026-06-30T15:00:00Z"));
  assert.equal((await one(a, "", true, new Date("2026-06-30T15:00:00Z"))).month.month, "2026-07");
});

/* ───────────── warnings ───────────── */

const told = async (a: App) => (await db.pool.query(`SELECT user_id,kind,title FROM project_notification WHERE project_id=$1 ORDER BY user_id,kind`, [a.id])).rows.map((r) => `${r.user_id} ${String(r.kind).replace("PRODUCTION_", "")}`);
const clear = (a: App) => db.pool.query(`DELETE FROM project_notification WHERE project_id=$1`, [a.id]);

test("a budget warns once per level, only people who may see money, and again after a raise or in a new month", async () => {
  const a = await app({ monthlyBudgetMinor: "10000", budgetCurrency: "USD" }), money = async (amount: string, at = on("06-15")) => { await clear(a); await feed(a, [paid(at, amount)]); await W.checkAlerts(a.id, NOW); await W.checkAlerts(a.id, NOW); return told(a); };
  assert.deepEqual(await money("74"), []); assert.deepEqual(await money("1"), ["fin BUDGET", "pmfin BUDGET"]); assert.deepEqual(await money("1"), []); // 76%: already told
  assert.deepEqual(await money("24"), ["fin BUDGET", "pmfin BUDGET"]); assert.equal(await n(db, `SELECT count(*) FROM ai_alert WHERE project_id=$1`, [a.id]), 3); // 75, then 90 and 100 in one message
  assert.deepEqual(await money("5"), ["fin BUDGET", "pmfin BUDGET"]);
  await P.saveAiConfig(a.id, { monthlyBudgetMinor: "12000", budgetCurrency: "USD" }, "boss", { finance: true }); assert.deepEqual(await money("0.01"), []); assert.deepEqual(await money("15.99"), ["fin BUDGET", "pmfin BUDGET"]);
  const july = new Date("2026-07-20T00:00:00Z"); await clear(a); await feed(a, [paid("2026-07-10T10:00:00Z", "100")], july); await W.checkAlerts(a.id, july); assert.deepEqual(await told(a), ["fin BUDGET", "pmfin BUDGET"]);
  assert.equal((await db.pool.query(`SELECT monitoring FROM monitored_deployment WHERE id=$1`, [a.deployment])).rows[0].monitoring, "ACTIVE"); // never switched off
});
test("heading over, tokens, unpriced calls and silence", async () => {
  const a = await app({ monthlyBudgetMinor: "20000", budgetCurrency: "USD" }); await feed(a, days(1, 15).map((d) => paid(on(d), "8"))); await W.checkAlerts(a.id, NOW); assert.deepEqual(await told(a), ["fin FORECAST", "pmfin FORECAST"]);
  const b = await app({ monthlyTokenBudget: "160" }); await feed(b, [call(on("06-15"))]); await W.checkAlerts(b.id, NOW); assert.deepEqual(await told(b), ["pm TOKENS", "pmfin TOKENS"]);
  const c = await app(); await feed(c, Array.from({ length: 20 }, () => call(on("06-15"), { model: "nobody-knows" }))); await W.checkAlerts(c.id, NOW); assert.deepEqual(await told(c), ["pm UNPRICED", "pmfin UNPRICED"]);
  const d = await app(); await feed(d, [call(on("06-12"))]); await heard(d, new Date("2026-06-12T10:00:00Z")); for (let i = 0; i < 2; i++) await W.checkAlerts(d.id, NOW); assert.deepEqual(await told(d), ["pm STALE", "pmfin STALE"]);
  await heard(d, NOW); await clear(d); await W.checkAlerts(d.id, NOW); assert.deepEqual(await told(d), []); await heard(d, new Date("2026-06-13T10:00:00Z")); await W.checkAlerts(d.id, NOW); assert.equal((await told(d)).length, 2); // silent a second time
});
test("the worker checks each project once per quarter of an hour; a new budget is checked at once", async () => {
  const a = await app({ monthlyTokenBudget: "1" }); await feed(a, [call(new Date().toISOString())], new Date()); await db.pool.query(`UPDATE project_ai_config SET alerts_checked_at=now() WHERE project_id<>$1`, [a.id]);
  assert.equal(await W.checkDueAlerts(), true); assert.equal((await told(a)).length, 2); assert.equal(await W.checkDueAlerts(), false);
  await P.saveAiConfig(a.id, { warnPercent: 50 }, "boss", { finance: true }); assert.equal(await W.checkDueAlerts(), true); assert.equal((await told(a)).length, 2);
  await assert.rejects(P.saveAiConfig(a.id, { warnPercent: 95 }, "boss", { finance: true }), is(400));
});

/* ───────────── found by the independent review ───────────── */

test("billing tier and region are stored, and a standard price never prices a batch call later", async () => {
  const a = await app(), prices = await import("@/lib/telemetry/price-admin");
  await feed(a, [call(on("06-10"), { model: "m-late", billing: { tier: "batch", regional: true } }), call(on("06-10"), { model: "m-late" })]);
  const read = async () => (await db.pool.query(`SELECT billing_tier,regional,cost_basis FROM ai_usage_event WHERE deployment_id=$1 ORDER BY billing_tier`, [a.deployment])).rows;
  assert.deepEqual((await read()).map((r) => [r.billing_tier, r.regional]), [["batch", true], ["standard", null]]);
  await prices.addPrice({ provider: "acme", model: "m-late", effectiveFrom: "2026-01-01", input: "1", output: "1", cacheRead: "1", source: "fixture", verifiedOn: "2026-01-01" }, "boss");
  await A.repriceUnpriced(1000, "0 seconds"); assert.deepEqual((await read()).map((r) => r.cost_basis), ["UNPRICED", "ESTIMATED"]);
});

test("an application that never reports endings doesn't lower the completion rate of the others", async () => {
  const good = await app(), silent = await app();
  await feed(good, Array.from({ length: 10 }, (_, i) => ["started", "completed"].map((s) => step(`workflow.${s}`, on("06-05", `10:00:0${s === "started" ? 0 : 5}`), { workflowId: `g-${i}` }))).flat());
  await feed(silent, Array.from({ length: 30 }, (_, i) => call(on("06-05"), { workflowId: `s-${i}` })));
  const o = await all(); assert.deepEqual([o.totals.rates!.success, o.totals.rates!.eligible, o.totals.usage!.calls], [100, 10, 30]);
});

test("a period that wasn't measured has no figures instead of zeros", async () => {
  const a = await app(); await feed(a, [call(on("06-10"))]);
  assert.equal((await one(a, "range=prev")).usage, null); let o = await all("range=prev"); assert.equal(o.totals.usage, null); assert.equal(o.rows[0].usage, null);
  assert.equal((await one(a, "range=today")).usage!.calls, 0, "measured, and really nothing");
  await heard(a, new Date(NOW.getTime() - 5 * DAY)); o = await all("range=today"); assert.equal(o.totals.usage, null); assert.equal(o.rows[0].usage, null);
});

test("budgets whose spend isn't known are left out of the total and counted", async () => {
  await app({ monthlyBudgetMinor: "20000", budgetCurrency: "USD" }); // never reported
  const unpriced = await app({ monthlyBudgetMinor: "20000", budgetCurrency: "USD" }); await feed(unpriced, [call(on("06-10"), { model: "m-none" })]);
  let o = await all(); assert.deepEqual([o.month!.budgets, o.month!.withBudget, o.month!.unknown], [[], 2, 2]);
  const known = await app({ monthlyBudgetMinor: "1000", budgetCurrency: "USD" }); await feed(known, [paid(on("06-10"), "5")]);
  o = await all(); assert.equal(o.month!.budgets[0].percent, 50); assert.equal(o.month!.unknown, 2);
});

test("a price that came in between isn't shown as a change in spending", async () => {
  const a = await app(), month = days(1, 14);
  await feed(a, month.slice(0, 7).flatMap((d) => Array.from({ length: 5 }, () => call(on(d), { model: "m-none" })).concat(paid(on(d), "1"))));
  await feed(a, month.slice(7).flatMap((d) => Array.from({ length: 6 }, () => paid(on(d), "1"))));
  const c = (await one(a, "range=custom&from=2026-06-08&to=2026-06-14")).comparison!; assert.equal(c.calls, 0); assert.equal(c.cost![0].change, null);
});

test("a person without finance access sees none also when a filter finds nothing", async () => {
  await app(); assert.equal((await all("complexity=HIGH", who.dev)).finance, "NONE"); assert.equal((await all("complexity=HIGH")).finance, "ALL");
});

test("a budget set in July says nothing about June; a new budget takes the old forecast warning back", async () => {
  const a = await app({ monthlyBudgetMinor: "20000", budgetCurrency: "USD" }), july = new Date("2026-07-02T00:00:00Z"), saved = (at: string) => db.pool.query(`UPDATE project_ai_config SET updated_at=$2 WHERE project_id=$1`, [a.id, at]);
  await feed(a, days(1, 15).map((d) => paid(on(d), "8"))); await saved("2026-06-01T00:00:00Z");
  assert.equal(await W.checkAlerts(a.id, NOW), 1); assert.equal((await W.recentAlerts(a.id, true))[0].kind, "FORECAST"); assert.equal(await W.checkAlerts(a.id, NOW), 0);
  await P.saveAiConfig(a.id, { monthlyBudgetMinor: "100000", budgetCurrency: "USD" }, "boss", { finance: true }); await saved("2026-06-16T00:00:00Z");
  assert.equal(await W.checkAlerts(a.id, NOW), 0); assert.deepEqual(await W.recentAlerts(a.id, true), []);
  await P.saveAiConfig(a.id, { monthlyBudgetMinor: "10000", budgetCurrency: "USD" }, "boss", { finance: true }); await saved("2026-07-01T10:00:00Z");
  await W.checkAlerts(a.id, july); assert.equal(await n(db, `SELECT count(*) FROM ai_alert WHERE project_id=$1 AND kind='BUDGET'`, [a.id]), 0);
});
