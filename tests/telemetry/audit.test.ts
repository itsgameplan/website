import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { addProject, addUser } from "../helpers/seed";
import { installWave2, n, signInAs, type Db } from "../helpers/wave2";
import { fromAnthropic } from "@/packages/ai-telemetry/src/adapters";

/**
 * Audit of Wave 6 (docs/admin-upgrade/WAVE_6_FINAL_REPORT.md): expected amounts are worked out here by hand, in dollars,
 * and compared with what the screens get. Prices are made up.
 */
const NOW = new Date("2026-06-16T00:00:00Z"), DAY = 86_400_000;
let db: Db, seq = 0;
let P: typeof import("@/lib/telemetry/projects"), A: typeof import("@/lib/telemetry/aggregate"), I: typeof import("@/lib/telemetry/ingest"), R: typeof import("@/lib/telemetry/reporting"), prices: typeof import("@/lib/telemetry/price-admin");
const price = (provider: string, model: string, input: string, output: string, over: object = {}) => prices.addPrice({ provider, model, effectiveFrom: "2026-01-01", input, output, source: "fixture", verifiedOn: "2026-01-01", ...over }, "boss");

before(async () => {
  db = await installWave2(); await addUser(db.pool, "boss", "ADMIN");
  P = await import("@/lib/telemetry/projects"); A = await import("@/lib/telemetry/aggregate"); I = await import("@/lib/telemetry/ingest"); R = await import("@/lib/telemetry/reporting"); prices = await import("@/lib/telemetry/price-admin");
  await price("acme", "brief", "3", "15", { cacheRead: "0.3", cacheWrite: "3.75" }); await price("acme", "tiny", "0.000001", "0.000001"); await price("other", "brief", "1", "2");
  await price("acme", "brief-v2", "30", "150"); await price("euro", "modell", "4", "8", { currency: "EUR" });
});
beforeEach(async () => { signInAs(null); await db.pool.query(`UPDATE project SET archived=true`); });
after(async () => { await db.db.close(); });

type App = { id: string; deployment: string; key: string };
async function app(config: Record<string, unknown> = {}): Promise<App> {
  const id = await addProject(db.pool, `audit-${++seq}`, `Audit ${seq}`, "Acme", [{ id: "boss", canEdit: true }]);
  await P.saveAiConfig(id, { usesAi: true, complexity: "MEDIUM", timezone: "UTC", ...config }, "boss", { finance: true });
  const deployment = await P.addDeployment(id, { name: "Bot", environment: "PRODUCTION", applicationId: "bot" }, "boss");
  return { id, deployment, key: (await P.issueKey(id, deployment, {}, "boss")).key };
}
const call = (over: object = {}) => ({ schemaVersion: 1, eventId: randomUUID(), type: "model.call", occurredAt: "2026-06-10T10:00:00Z", provider: "acme", model: "brief", tokens: { input: 100_000, output: 20_000 }, outcome: "success", ...over });
const failed = (errorCategory: string, over: object = {}) => call({ tokens: { input: null, output: null }, outcome: "error", errorCategory, ...over });
async function feed(a: App, events: unknown[], now = NOW) {
  const sender = await I.authenticate(`Bearer ${a.key}`); assert.ok(!("status" in sender));
  const result = await I.ingest(sender, events, now.getTime());
  await A.aggregateDeployment(a.deployment); await db.pool.query(`UPDATE monitored_deployment SET last_ingested_at=$2 WHERE id=$1`, [a.deployment, new Date(now.getTime() - 3_600_000).toISOString()]);
  return result;
}
const view = async (a: App, query = "", now = NOW) => (await R.analytics(a.id, new URLSearchParams(query), true, now))!;
const usage = async (a: App, query = "", now = NOW) => (await view(a, query, now)).usage!;
/** Exact: dollars with up to 12 decimals as text, so that nothing is rounded on the way to the comparison. */
const exact = (cost: { currency: string; pico: string }[] | null, currency = "USD") => { const s = (cost!.find((m) => m.currency === currency)?.pico ?? "0").padStart(13, "0"); return `${s.slice(0, -12)}.${s.slice(-12)}`.replace(/\.?0+$/, ""); };
const cost = async (a: App, events: unknown[]) => { await feed(a, events); return exact((await usage(a)).cost); };

test("$3 and $15 per million, 100,000 in and 20,000 out: $0.60", async () => { assert.equal(await cost(await app(), [call()]), "0.6"); });

test("providers and versions have their own price; an unknown one has none, not a neighbour's", async () => {
  assert.equal(await cost(await app(), [call(), call({ provider: "other" }), call({ model: "brief-v2" })]), "6.74", "0.60 + (0.10 + 0.04) + (3 + 3)");
  const a = await app(); await feed(a, [call(), call({ model: "brief-v3" }), call({ provider: "nobody" })]);
  const u = await usage(a); assert.deepEqual([exact(u.cost), u.unpriced], ["0.6", 2]);
});

test("what answered is priced, not what was asked for", async () => {
  assert.equal(await cost(await app(), [call({ modelVersion: "brief-v2-2026-05-01" })]), "6", "the dated snapshot of v2");
  assert.equal(await cost(await app(), [call({ model: "my-azure-deployment", modelVersion: "brief-2026-05-01" })]), "0.6");
});

test("cached and reasoning tokens are neither counted twice nor left out", async () => {
  assert.equal(await cost(await app(), [call({ tokens: { input: 10_000, output: 20_000, cacheRead: 80_000, cacheWrite: 10_000, reasoning: 15_000 } })]), "0.3915", "0.03 + 0.30 + 0.024 + 0.0375; reasoning is inside the output");
});

test("one token of the cheapest model, and 2,000 calls at the limit, without rounding", async () => {
  assert.equal(await cost(await app(), [call({ model: "tiny", tokens: { input: 1, output: 0 } })]), "0.000000000001");
  const a = await app(), big = () => call({ tokens: { input: 100_000_000, output: 100_000_000 } });
  for (let i = 0; i < 4; i++) await feed(a, Array.from({ length: 500 }, big));
  await feed(a, Array.from({ length: 3 }, () => call({ model: "tiny", tokens: { input: 1, output: 1 } })));
  const u = await usage(a); assert.equal(exact(u.cost), "3600000.000000000006"); assert.equal(u.tokens, 400_000_000_006);
});

test("raw events, daily totals, months and the screens agree to the last digit", async () => {
  const a = await app(); let x = 7; const random = (max: number) => (x = (x * 48_271) % 2_147_483_647) % max;
  const events = Array.from({ length: 1500 }, (_, i) => call({ occurredAt: new Date(NOW.getTime() - DAY * 25 + random(24 * 3600) * 1000 + random(24) * DAY).toISOString(), model: ["brief", "tiny", "brief-v2"][i % 3], tokens: { input: random(9999), output: random(777), cacheRead: i % 3 ? 0 : random(5000) } }));
  for (let i = 0; i < 1500; i += 500) await feed(a, events.slice(i, i + 500));
  const byHand = (events as unknown as { model: string; tokens: { input: number; output: number; cacheRead: number } }[]).reduce((sum, { model, tokens: t }) => sum + (model === "brief" ? t.input * 3_000_000 + t.output * 15_000_000 + t.cacheRead * 300_000 : model === "tiny" ? t.input + t.output : t.input * 30_000_000 + t.output * 150_000_000), 0);
  const raw = (await db.pool.query(`SELECT sum(cost_pico)::text AS pico, count(*)::int AS calls FROM ai_usage_event WHERE deployment_id=$1`, [a.deployment])).rows[0], d = await view(a, "range=custom&from=2026-05-20&to=2026-06-16");
  const perDay = d.days.reduce((sum, day) => sum + BigInt(day.usage.cost![0]?.pico ?? 0), BigInt(0)), perModel = d.models.reduce((sum, m) => sum + BigInt(m.cost![0].pico), BigInt(0));
  assert.deepEqual([raw.pico, d.usage!.cost![0].pico, String(perDay), String(perModel)], Array(4).fill(String(byHand))); assert.deepEqual([raw.calls, d.usage!.calls], [1500, 1500]);
  const pico = async (query: string) => BigInt((await usage(a, query)).cost![0].pico); assert.equal(String(await pico("range=prev") + await pico("")), String(byHand), "May and June together");
});

test("currencies are never added", async () => {
  const a = await app(); await feed(a, [call(), call({ provider: "euro", model: "modell" })]);
  const u = await usage(a); assert.deepEqual([u.cost!.length, exact(u.cost), exact(u.cost, "EUR")], [2, "0.6", "0.56"]);
});

test("a price counts from its date, and old calls keep theirs; late events get the price and day of when they happened", async () => {
  await price("acme", "moving", "1", "1"); await price("acme", "moving", "2", "2", { effectiveFrom: "2026-06-01" });
  const a = await app(), at = (occurredAt: string) => call({ model: "moving", occurredAt, tokens: { input: 1_000_000, output: 0 } });
  await feed(a, [at("2026-06-02T00:00:00Z"), at("2026-06-01T00:00:00Z")]); await feed(a, [at("2026-05-31T23:59:59Z")]);
  assert.equal(exact((await usage(a)).cost), "4"); assert.equal(exact((await usage(a, "range=prev")).cost), "1");
});

test("usage belongs to the project's day, whatever an application is set to", async () => {
  const a = await app({ timezone: "Asia/Dubai" }); await db.pool.query(`UPDATE monitored_deployment SET timezone='America/Los_Angeles' WHERE id=$1`, [a.deployment]);
  await feed(a, [call({ occurredAt: "2026-05-31T21:00:00Z" })]); assert.equal((await usage(a)).calls, 1, "1 June in Dubai");
});

test("a part of the report, then the whole one: the whole one counts, once, in any order and also in one batch", async () => {
  const part = (id: string) => call({ providerRequestId: id, tokens: { input: 100_000, output: null }, outcome: "incomplete" }), whole = (id: string) => call({ providerRequestId: id });
  const a = await app(); await feed(a, [part("answer-0123456789-0001")]); assert.equal((await usage(a)).missingUsage, 1);
  assert.equal((await feed(a, [whole("answer-0123456789-0001")])).accepted, 1); assert.equal((await feed(a, [whole("answer-0123456789-0001"), part("answer-0123456789-0001")])).duplicates, 2);
  await feed(a, [whole("answer-0123456789-0002")]); await feed(a, [part("answer-0123456789-0002")]);
  assert.deepEqual((await feed(a, [part("answer-0123456789-0003"), whole("answer-0123456789-0003")])).results.map((r) => r.status), ["duplicate", "accepted"]);
  const u = await usage(a); assert.deepEqual([u.calls, u.missingUsage, u.tokens, exact(u.cost)], [3, 0, 360_000, "1.8"]);
});

test("refused at the door costs nothing; a timeout may have, and says so; a repeat with an answer of its own is paid again", async () => {
  const a = await app(), first = failed("rate_limited"); await feed(a, [first, failed("authentication"), call({ retryOf: first.eventId, providerRequestId: "answer-0123456789-1001" }), call({ providerRequestId: "answer-0123456789-1002" })]);
  let u = await usage(a); assert.deepEqual([u.calls, u.failed, u.retries, u.missingUsage, u.noTokens, exact(u.cost)], [4, 2, 1, 0, 0, "1.2"]);
  await feed(a, [failed("timeout"), failed("network")]); u = await usage(a); assert.equal(u.missingUsage, 2);
});

test("averages divide tokens and calls of the same kind", async () => {
  const a = await app(); await feed(a, [call({ tokens: { input: 100, output: 100 } }), call({ tokens: { input: 10_000, output: null }, outcome: "incomplete" }), failed("overloaded")]);
  const u = await usage(a); assert.deepEqual([u.calls, u.countedCalls, u.countedTokens, u.pricedCalls], [3, 1, 200, 1]);
});

test("no comparison with days on which the application was silent", async () => {
  const a = await app(), day = (d: number) => `2026-06-${String(d).padStart(2, "0")}T10:00:00Z`;
  await feed(a, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].flatMap((d) => Array.from({ length: 10 }, () => call({ occurredAt: day(d) }))));
  await db.pool.query(`UPDATE monitored_deployment SET last_ingested_at='2026-06-10T11:00:00Z' WHERE id=$1`, [a.deployment]);
  assert.equal((await view(a, "range=7d")).comparison, null);
});

test("with finance access to one project, another's gaps don't qualify its amount", async () => {
  const lead = await addUser(db.pool, `lead-${seq}`, "PROJECT_MANAGER"), seen = await app(), hidden = await app();
  for (const [a, finance] of [[seen, true], [hidden, false]] as const) await db.pool.query(`INSERT INTO project_member(project_id,user_id,can_edit,can_view_finance) VALUES($1,$2,true,$3)`, [a.id, lead.id, finance]);
  await feed(seen, [call()]); await feed(hidden, [call({ model: "nameless" }), call({ model: "nameless" })]);
  const u = (await R.overview(lead, new URLSearchParams(), NOW)).totals.usage!; assert.deepEqual([u.calls, u.unpriced, exact(u.cost)], [3, 0, "0.6"]);
});

test("Anthropic's own summarising of a long conversation is paid for and counted", async () => {
  const { limitations, ...found } = fromAnthropic({ id: "msg_000000001", model: "brief", stop_reason: "end_turn", usage: { input_tokens: 23_000, output_tokens: 1000, iterations: [{ type: "compaction", input_tokens: 180_000, output_tokens: 3500 }, { type: "message", input_tokens: 23_000, output_tokens: 1000 }] } });
  assert.equal(limitations.length, 1, "only the price list is unsaid"); assert.deepEqual([found.tokens.input, found.tokens.output], [203_000, 4500]);
  assert.equal(await cost(await app(), [call({ ...found, provider: "acme" })]), "0.6765");
});

test("Gameplan's own AI use and the clients' live in different tables and never meet", async () => {
  const a = await app(); await feed(a, [call()]);
  const before = await n(db, `SELECT count(*) FROM ai_usage_record`); assert.equal(before, 0, "a client's call isn't Gameplan's");
  const { readdirSync, readFileSync } = await import("node:fs"), read = (dir: string) => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).map((f) => [f, readFileSync(`${dir}/${f}`, "utf8")] as const);
  assert.deepEqual(read("lib/telemetry").filter(([, s]) => /ai_usage_record/.test(s)).map(([f]) => f), []);
  assert.deepEqual(read("lib/intelligence").filter(([, s]) => /ai_usage_(event|daily)|ai_activity_daily/.test(s)).map(([f]) => f), []);
});

test("models without a price are listed with a tier, also when the application names none, and get their cost once priced", async () => {
  const a = await app(); await feed(a, [call({ model: "newcomer" }), call({ model: "newcomer", billing: { tier: "standard" } })]);
  assert.deepEqual((await prices.unpricedModels()).filter((u) => u.model === "newcomer").map((u) => [u.billing_tier, u.calls]), [["standard", 2]]);
  await price("acme", "newcomer", "3", "15"); await A.repriceUnpriced(1000, "0 seconds"); await A.aggregateDeployment(a.deployment); assert.equal(exact((await usage(a)).cost), "1.2");
});

test("applications whose totals fail keep nobody else waiting, and budget warnings go on", async () => {
  const broken = await Promise.all(Array.from({ length: 6 }, () => app())), healthy = await app(), P0 = (id: string) => db.pool.query(`INSERT INTO ai_usage_pending(deployment_id,day,marked_at) VALUES($1,'2026-06-10',now() - interval '1 hour')`, [id]);
  await db.pool.query(`DELETE FROM ai_usage_pending`); for (const a of [...broken, healthy]) { const s = await I.authenticate(`Bearer ${a.key}`); assert.ok(!("status" in s)); await I.ingest(s, [call()], NOW.getTime()); }
  await db.pool.query(`DELETE FROM ai_usage_pending`); for (const a of broken) await P0(a.deployment); await P0(healthy.deployment);
  await db.pool.query(`CREATE FUNCTION audit_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.deployment_id = ANY(TG_ARGV[0]::uuid[]) THEN RAISE EXCEPTION 'broken'; END IF; RETURN NEW; END $$`);
  await db.pool.query(`CREATE TRIGGER audit_fail BEFORE INSERT ON ai_usage_daily FOR EACH ROW EXECUTE FUNCTION audit_fail('{${broken.map((a) => a.deployment).join(",")}}')`);
  const quiet = console.error; console.error = () => {};
  try { for (let i = 0; i < 30; i++) await A.runDueTelemetry("0 seconds"); } finally { console.error = quiet; await db.pool.query(`DROP TRIGGER audit_fail ON ai_usage_daily`); }
  assert.equal(await n(db, `SELECT sum(calls) FROM ai_usage_daily WHERE deployment_id=$1`, [healthy.deployment]), 1);
  assert.equal(await n(db, `SELECT count(*) FROM project_ai_config c JOIN project p ON p.id=c.project_id WHERE c.project_id=$1 AND c.alerts_checked_at IS NOT NULL`, [broken[0].id]), 1, "checked for warnings");
});
