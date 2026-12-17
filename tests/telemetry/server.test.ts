import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { addProject, addUser } from "../helpers/seed";
import { ctx, installWave2, is, n, request, signInAs, type Db } from "../helpers/wave2";
import type { AppUser } from "@/lib/permissions";
import type { AiView } from "@/lib/telemetry/projects";

/** Classification, deployments, keys, intake, totals and prices against real SQL, through the real routes where there is one. */
let db: Db;
const who = {} as Record<"boss" | "fin" | "pm" | "pmfin" | "dev" | "outsider", AppUser>;
let P: typeof import("@/lib/telemetry/projects"), A: typeof import("@/lib/telemetry/aggregate"), prices: typeof import("@/lib/telemetry/price-admin"), projects: typeof import("@/lib/projects");
let batch: (r: Request) => Promise<Response>, single: (r: Request) => Promise<Response>;
let ai: typeof import("@/app/api/admin/projects/[id]/ai/route"), keysRoute: typeof import("@/app/api/admin/projects/[id]/ai/deployments/[deployment]/keys/route"), pricesRoute: typeof import("@/app/api/admin/ai-prices/route");

before(async () => {
  db = await installWave2();
  for (const [id, role] of [["boss", "ADMIN"], ["fin", "FINANCE"], ["pm", "PROJECT_MANAGER"], ["pmfin", "PROJECT_MANAGER"], ["dev", "MEMBER"], ["outsider", "PROJECT_MANAGER"]] as const) who[id] = await addUser(db.pool, id, role);
  P = await import("@/lib/telemetry/projects"); A = await import("@/lib/telemetry/aggregate"); prices = await import("@/lib/telemetry/price-admin"); projects = await import("@/lib/projects");
  batch = (await import("@/app/api/telemetry/v1/batch/route")).POST; single = (await import("@/app/api/telemetry/v1/events/route")).POST;
  ai = await import("@/app/api/admin/projects/[id]/ai/route"); keysRoute = await import("@/app/api/admin/projects/[id]/ai/deployments/[deployment]/keys/route"); pricesRoute = await import("@/app/api/admin/ai-prices/route");
  await prices.addPrice({ provider: "acme", model: "m-1", effectiveFrom: "2026-01-01", input: "2", output: "10", cacheRead: "0.2", source: "fixture", verifiedOn: "2026-01-01" }, "boss");
});
beforeEach(() => signInAs(null));
after(async () => { await db.db.close(); });

let seq = 0;
const project = () => addProject(db.pool, `ai-${++seq}`, `AI ${seq}`, "Acme", [{ id: "pm", canEdit: true }, { id: "pmfin", canEdit: true, finance: true }, { id: "dev" }, { id: "fin" }]);
async function app(opts: { id?: string; environment?: string; applicationId?: string } = {}) {
  const id = opts.id ?? await project();
  if (!opts.id) await P.saveAiConfig(id, { usesAi: true, complexity: "MEDIUM", timezone: "UTC", intents: ["price_enquiry"], features: ["chat"] }, "pm", { finance: false });
  const deployment = await P.addDeployment(id, { name: "Bot", environment: opts.environment ?? "PRODUCTION", applicationId: opts.applicationId ?? "bot" }, "pm");
  return { id, deployment, key: (await P.issueKey(id, deployment, {}, "pm")).key };
}
const event = (over: object = {}) => ({ schemaVersion: 1, eventId: randomUUID(), type: "model.call", occurredAt: new Date().toISOString(), provider: "acme", model: "m-1", tokens: { input: 100, output: 10, cacheRead: 50, reasoning: 4 }, outcome: "success", durationMs: 700, ...over });
const post = (key: string, body: unknown, headers: Record<string, string> = {}) => new Request("http://localhost/api/telemetry/v1/batch", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const send = async (key: string, ...events: unknown[]) => { const r = await batch(post(key, { events })); return { status: r.status, body: await r.json() }; };
const daily = async (deployment: string) => { await A.aggregateDeployment(deployment); return (await db.pool.query(`SELECT COALESCE(sum(calls),0)::int AS calls, COALESCE(sum(input_tokens),0)::int AS input, COALESCE(sum(output_tokens),0)::int AS output, COALESCE(sum(cost_pico),0)::text AS cost, COALESCE(sum(unpriced_calls),0)::int AS unpriced FROM ai_usage_daily WHERE deployment_id=$1`, [deployment])).rows[0]; };
const activity = async (deployment: string) => { await A.aggregateDeployment(deployment); return (await db.pool.query(`SELECT COALESCE(sum(interactions),0)::int AS interactions, COALESCE(sum(workflows),0)::int AS workflows, COALESCE(sum(workflows_completed),0)::int AS completed, COALESCE(sum(workflows_failed),0)::int AS failed, COALESCE(sum(escalations),0)::int AS escalations, COALESCE(sum(feature_uses),0)::int AS uses FROM ai_activity_daily WHERE deployment_id=$1`, [deployment])).rows[0]; };
const COST = String(100 * 2_000_000 + 10 * 10_000_000 + 50 * 200_000);

/* ───────────── classification ───────────── */

test("new projects: yes needs a valid complexity, no clears it, no answer leaves it open", async () => {
  const create = (over: object) => projects.createProject({ title: `New ${++seq}`, clientName: "Acme", ...over }, "pm");
  const config = async (id: number) => (await db.pool.query(`SELECT uses_ai,complexity FROM project_ai_config WHERE project_id=$1`, [id])).rows[0];
  for (const c of ["LOW", "MEDIUM", "HIGH", "COMPLEX"]) assert.deepEqual(await config(await create({ usesAi: "yes", aiComplexity: c })), { uses_ai: true, complexity: c });
  assert.deepEqual(await config(await create({ usesAi: "no", aiComplexity: "HIGH" })), { uses_ai: false, complexity: null });
  assert.equal(await config(await create({})), undefined);
  for (const bad of [{ usesAi: "yes" }, { usesAi: "yes", aiComplexity: "HUGE" }, { usesAi: "maybe" }]) await assert.rejects(create(bad), is(400));
  await assert.rejects(db.pool.query(`INSERT INTO project_ai_config(project_id,uses_ai,timezone) VALUES($1,true,'UTC')`, [await project()]), /check/i); // the database insists too
});

test("an existing project is 'not answered', and a plan's AI note is only a suggestion", async () => {
  const id = await project(), view = await P.readAi(id, { edit: true, finance: false });
  assert.equal(view.config, null); assert.equal(view.suggestion, null);
  await db.pool.query(`INSERT INTO project_plan_import(project_id,plan_key,revision,status,source_kind,source_name,source_digest,proposal) VALUES($1,'p',1,'APPLIED','JSON','p.json',$2,$3)`, [id, "a".repeat(64), JSON.stringify({ ai: { enabled: true, complexity: "high", reason: "Chatbot", budgets: null, intents: ["price_enquiry"] } })]);
  assert.deepEqual((await P.readAi(id, { edit: true, finance: false })).suggestion, { uses_ai: true, complexity: "HIGH", reason: "Chatbot", intents: ["price_enquiry"] });
  assert.equal((await P.readAi(id, { edit: true, finance: false })).config, null);
});

test("the project page works before and after answering, and says which it is", async () => {
  const { getProject } = await import("@/lib/workspace-read"), id = await project();
  assert.equal((await getProject(id)).ai, null);
  await P.saveAiConfig(id, { usesAi: "no" }, "pm", { finance: false });
  assert.deepEqual((await getProject(id)).ai, { uses_ai: false, complexity: null, status: "PLANNED" });
});

test("routes: members read, editors change, the money budget is for finance access only", async () => {
  const id = await project(), c = ctx({ id });
  const get = async () => { const r = await ai.GET(request(), c); return { status: r.status, body: await r.json() as AiView }; };
  const put = async (body: object, origin?: string) => (await ai.PUT(request("PUT", body, origin), c)).status;
  signInAs(null); assert.equal((await get()).status, 401);
  signInAs(who.outsider); assert.equal((await get()).status, 404); assert.equal(await put({ usesAi: true, complexity: "LOW" }), 404);
  signInAs(who.dev); assert.equal((await get()).status, 200); assert.equal(await put({ usesAi: true, complexity: "LOW" }), 403);
  signInAs(who.pm); assert.equal(await put({ usesAi: true, complexity: "LOW" }, "https://evil.example"), 403); assert.equal(await put({ usesAi: true, complexity: "LOW" }), 200); assert.equal(await put({ monthlyBudgetMinor: 5000, budgetCurrency: "USD" }), 403);
  signInAs(who.pmfin); assert.equal(await put({ monthlyBudgetMinor: 5000, budgetCurrency: "usd", monthlyTokenBudget: "1000000" }), 200);
  assert.deepEqual((await get()).body.budget, { minor: "5000", currency: "USD" });
  signInAs(who.pm); const seen = (await get()).body; assert.equal(seen.budget, null); assert.ok(!JSON.stringify(seen).includes("5000")); assert.equal(seen.config!.monthly_token_budget, "1000000");
  assert.equal(await put({ explanation: "x" }), 200); signInAs(who.boss); assert.equal((await get()).body.budget!.minor, "5000"); // an editor without finance access doesn't wipe it
  const log = JSON.stringify((await db.pool.query(`SELECT metadata FROM project_activity WHERE project_id=$1`, [id])).rows); assert.ok(!log.includes("5000"));
  for (const bad of [{ timezone: "Mars/Base" }, { timezone: "+02:00" }, { retentionDays: 5 }, { intents: ["Wie viel kostet das?"] }, { monthlyBudgetMinor: -1, budgetCurrency: "USD" }, { monthlyBudgetMinor: 1, budgetCurrency: "x" }]) assert.equal(await put(bad), 400, JSON.stringify(bad));
});

/* ───────────── deployments and keys ───────────── */

test("several deployments per project; none for a project without AI; a double is refused", async () => {
  const a = await app();
  for (const [environment, applicationId] of [["STAGING", "bot"], ["DEVELOPMENT", "bot"], ["PRODUCTION", "search"]]) await P.addDeployment(a.id, { name: "X", environment, applicationId, url: "https://client.example.net/app" }, "pm");
  assert.equal((await P.readAi(a.id, { edit: true, finance: false })).deployments.length, 4);
  await assert.rejects(P.addDeployment(a.id, { name: "X", environment: "PRODUCTION", applicationId: "bot" }, "pm"), is(409));
  await assert.rejects(P.addDeployment(await project(), { name: "X", environment: "PRODUCTION", applicationId: "bot" }, "pm"), is(409));
  await assert.rejects(P.addDeployment(a.id, { name: "X", environment: "PROD", applicationId: "z1" }, "pm"), is(400));
  await assert.rejects(P.updateDeployment(await project(), a.deployment, { name: "stolen" }, "pm"), is(404)); // through another project
});

test("a key is readable once, only its digest is stored, and only editors manage or see keys", async () => {
  const a = await app(), c = ctx({ id: a.id, deployment: a.deployment });
  for (const user of [who.dev, who.outsider]) { signInAs(user); assert.ok([403, 404].includes((await keysRoute.POST(request("POST", {}), c)).status)); }
  signInAs(who.pm); const made = await keysRoute.POST(request("POST", { overlapHours: 0 }), c), { key, prefix } = await made.json();
  assert.equal(made.status, 201); assert.match(key, /^gplan_p_[0-9a-f]{10}_/); assert.equal(made.headers.get("cache-control"), "no-store");
  const secret = key.slice(prefix.length + 1);
  for (const table of ["deployment_credential", "project_activity", "monitored_deployment"]) assert.ok(!JSON.stringify((await db.pool.query(`SELECT * FROM ${table}`)).rows).includes(secret), table);
  assert.ok(!JSON.stringify(await P.readAi(a.id, { edit: true, finance: true })).includes(secret));
  assert.deepEqual((await P.readAi(a.id, { edit: false, finance: false })).deployments[0].keys, []);
  assert.equal((await send(a.key, event())).status, 401); // replaced with no overlap
  assert.equal((await send(key, event())).status, 200);
});

test("replacing a key keeps the old one for a while; revoking and ending stop at once; nothing else opens with it", async () => {
  const a = await app(), next = (await P.issueKey(a.id, a.deployment, { overlapHours: 1 }, "pm")).key;
  assert.equal((await send(a.key, event())).status, 200); assert.equal((await send(next, event())).status, 200);
  await db.pool.query(`UPDATE deployment_credential SET expires_at=now() - interval '1 second' WHERE deployment_id=$1 AND expires_at IS NOT NULL`, [a.deployment]);
  assert.equal((await send(a.key, event())).status, 401); assert.equal((await send(next, event())).status, 200);
  const view = (await P.readAi(a.id, { edit: true, finance: false })).deployments[0]; assert.deepEqual(view.keys.map((k) => k.state), ["ACTIVE", "EXPIRED"]); assert.equal(view.last_refusal, "key_inactive"); assert.ok(view.last_rotated_at);
  await P.revokeKey(a.id, a.deployment, view.keys[0].id, "pm"); assert.equal((await send(next, event())).status, 401);
  const third = (await P.issueKey(a.id, a.deployment, {}, "pm")).key;
  assert.equal((await ai.GET(new Request("http://localhost/x", { headers: { authorization: `Bearer ${third}` } }), ctx({ id: a.id }))).status, 401);
  await P.updateDeployment(a.id, a.deployment, { monitoring: "PAUSED" }, "pm"); assert.equal((await send(third, event())).status, 403);
  await P.updateDeployment(a.id, a.deployment, { monitoring: "ACTIVE" }, "pm"); assert.equal((await send(third, event())).status, 200);
  await P.updateDeployment(a.id, a.deployment, { monitoring: "ENDED" }, "pm"); await P.updateDeployment(a.id, a.deployment, { monitoring: "ACTIVE" }, "pm"); assert.equal((await send(third, event())).status, 401);
  for (const key of ["", "x", `gplan_p_${"0".repeat(10)}_${"A".repeat(43)}`, `${third.slice(0, -1)}${third.endsWith("A") ? "B" : "A"}`]) assert.equal((await send(key, event())).status, 401);
});

/* ───────────── intake ───────────── */

test("an event counts for the key's own deployment, whatever it claims", async () => {
  const a = await app(), other = await app();
  for (const claim of [{ project_id: other.id }, { projectId: other.id }, { deploymentId: other.deployment }, { environment: "STAGING" }]) { const r = await send(a.key, event(claim)); assert.equal(r.body.rejected, 1); assert.equal(r.body.results[0].code, "unknown_field"); }
  assert.equal(await n(db, `SELECT count(*) FROM ai_usage_event WHERE deployment_id IN ($1,$2)`, [a.deployment, other.deployment]), 0);
  const e = event(); await send(a.key, e); assert.equal((await send(other.key, e)).body.accepted, 1); // the same id elsewhere is another event
  assert.equal((await daily(other.deployment)).calls, 1);
});

test("repeats never raise calls, tokens, cost or activity: same batch, same event, same answer of the provider", async () => {
  const a = await app(), one = event({ workflowId: "flow-0001", interactionId: "turn-0001", providerRequestId: "resp-0000000000000001" }), done = { ...event(), type: "workflow.completed", workflowId: "flow-0001" };
  for (const k of ["provider", "model", "tokens", "outcome"]) delete (done as Record<string, unknown>)[k];
  assert.deepEqual((await send(a.key, one, one, done)).body.results.map((r: { status: string }) => r.status), ["accepted", "duplicate", "accepted"]);
  for (let i = 0; i < 3; i++) assert.equal((await send(a.key, one, done)).body.duplicates, 2);
  assert.equal((await send(a.key, event({ providerRequestId: "resp-0000000000000001" }))).body.duplicates, 1);
  assert.deepEqual(await daily(a.deployment), { calls: 1, input: 100, output: 10, cost: COST, unpriced: 0 });
  const act = { interactions: 1, workflows: 1, completed: 1, failed: 0, escalations: 0, uses: 0 };
  assert.deepEqual(await activity(a.deployment), act); await db.pool.query(`INSERT INTO ai_usage_pending(deployment_id,day) SELECT deployment_id,day FROM ai_usage_event WHERE deployment_id=$1`, [a.deployment]);
  assert.deepEqual(await activity(a.deployment), act);
});

test("one bad event doesn't hold up the batch, and the answer says which and why without repeating it", async () => {
  const a = await app(), r = await send(a.key, event(), event({ prompt: "my tooth hurts" }), event({ intent: "price_enquiry", feature: "chat" }), event({ intent: "secret_plan" }), null);
  assert.deepEqual([r.body.accepted, r.body.rejected], [3, 2]); assert.deepEqual(r.body.results[1], { index: 1, eventId: r.body.results[1].eventId, status: "rejected", code: "unknown_field", field: "prompt" });
  assert.ok(!JSON.stringify(r.body).includes("tooth")); assert.deepEqual(r.body.results[3].warnings, ["unlisted_intent"]);
  assert.deepEqual((await db.pool.query(`SELECT intent FROM ai_usage_event WHERE deployment_id=$1 ORDER BY id`, [a.deployment])).rows.map((x) => x.intent).sort(), [null, "price_enquiry", "unlisted"].sort());
  assert.equal((await P.readAi(a.id, { edit: false, finance: false })).deployments[0].last_refusal, "unknown_field");
});

test("requests that can't be read get a clear answer; single events have their own codes", async () => {
  const a = await app(), code = async (r: Response | Promise<Response>) => { const x = await r; return [x.status, (await x.json()).error?.code]; };
  assert.deepEqual(await code(batch(post(a.key, "{nope"))), [400, "invalid_json"]); assert.deepEqual(await code(batch(post(a.key, { events: [] }))), [422, "invalid_batch"]); assert.deepEqual(await code(batch(post(a.key, { events: [event()], project: a.id }))), [422, "invalid_batch"]);
  assert.deepEqual(await code(batch(post(a.key, { events: Array(501).fill({}) }))), [413, "too_many_events"]); assert.deepEqual(await code(batch(post(a.key, " ".repeat(1_000_001)))), [413, "too_large"]); assert.deepEqual(await code(batch(post(a.key, {}, { "content-type": "text/plain" }))), [415, "unsupported_media_type"]);
  const e = event(); assert.equal((await single(post(a.key, e))).status, 202); assert.equal((await single(post(a.key, e))).status, 200); assert.deepEqual(await code(single(post(a.key, event({ messages: [] })))), [422, "unknown_field"]);
});

test("a runaway sender is slowed down, others are not", async () => {
  const a = await app(), b = await app(), { REQUESTS_PER_MINUTE } = await import("@/lib/telemetry/http");
  for (let i = 0; i < REQUESTS_PER_MINUTE; i++) assert.equal((await batch(post(a.key, {}))).status, 422);
  const r = await batch(post(a.key, { events: [event()] })); assert.equal(r.status, 429); assert.ok(Number(r.headers.get("retry-after")) > 0); assert.equal((await send(b.key, event())).status, 200);
});

test("the keys of an archived project rest until it is restored", async () => {
  const a = await app(), code = codeOf; await db.pool.query(`UPDATE project SET archived=true WHERE id=$1`, [a.id]); assert.deepEqual(await code(batch(post(a.key, { events: [event()] }))), [403, "monitoring_off"]);
  await db.pool.query(`UPDATE project SET archived=false WHERE id=$1`, [a.id]); assert.equal((await send(a.key, event())).body.accepted, 1);
});
test("numbers that a server gives its answers again and again don't make different calls one", async () => {
  const a = await app(); await send(a.key, event({ providerRequestId: "chatcmpl-123" })); assert.equal((await send(a.key, event({ providerRequestId: "chatcmpl-123" }))).body.accepted, 1);
});
test("a compressed body is refused with its reason", async () => {
  const a = await app(), code = codeOf, request = post(a.key, {}); request.headers.set("content-encoding", "gzip"); assert.deepEqual(await code(batch(request)), [415, "unsupported_encoding"]);
});

/* ───────────── what is counted ───────────── */

test("five calls in one workflow are five calls and one workflow, in whatever order the events arrive", async () => {
  const a = await app(), base = Date.now() - 60_000, at = (s: number) => new Date(base + s * 1000).toISOString();
  const step = (type: string, s: number, over = {}) => ({ schemaVersion: 1, eventId: randomUUID(), type, occurredAt: at(s), workflowId: "flow-five", ...over });
  await send(a.key, step("workflow.completed", 9)); await send(a.key, ...[1, 2, 3, 4, 5].map((s) => event({ occurredAt: at(s), workflowId: "flow-five", interactionId: "turn-five" }))); await send(a.key, step("workflow.started", 0, { intent: "price_enquiry" }), step("human.escalation", 6), step("feature.used", 7, { feature: "chat" }));
  assert.equal((await daily(a.deployment)).calls, 5); assert.deepEqual(await activity(a.deployment), { interactions: 1, workflows: 1, completed: 1, failed: 0, escalations: 1, uses: 1 });
  assert.deepEqual((await db.pool.query(`SELECT state,intent,handed_off FROM ai_workflow WHERE deployment_id=$1`, [a.deployment])).rows[0], { state: "COMPLETED", intent: "price_enquiry", handed_off: true });
  await send(a.key, event({ workflowId: "flow-fail" }), step("workflow.failed", 20, { workflowId: "flow-fail", errorCategory: "timeout" })); const x = await activity(a.deployment); assert.deepEqual([x.workflows, x.failed], [2, 1]); // the provider answered, the job still failed
});

test("a workflow or interaction that turns out to have begun a day earlier moves there instead of counting twice", async () => {
  const a = await app(), noon = new Date(); noon.setUTCHours(0, 30, 0, 0); const before = new Date(noon.getTime() - 3_600_000);
  const at = { workflowId: "flow-night", interactionId: "turn-night" };
  await send(a.key, event({ ...at, occurredAt: noon.toISOString() })); await activity(a.deployment); await send(a.key, event({ ...at, occurredAt: before.toISOString() }));
  const total = await activity(a.deployment); assert.deepEqual([total.workflows, total.interactions], [1, 1]);
  assert.equal((await db.pool.query(`SELECT day::text AS day FROM ai_activity_daily WHERE deployment_id=$1 AND workflows > 0`, [a.deployment])).rows[0].day, before.toISOString().slice(0, 10));
});

test("the day is the one of the reporting time zone", async () => {
  const { dayIn } = await import("@/lib/telemetry/ingest");
  assert.equal(dayIn("Africa/Cairo", "2026-12-15T22:30:00Z"), "2026-12-16"); assert.equal(dayIn("America/New_York", "2026-12-16T03:00:00Z"), "2026-12-15");
});

/* ───────────── money ───────────── */

test("staging, production and Gameplan's own AI budget are three separate accounts", async () => {
  const a = await app(), staging = await app({ id: a.id, environment: "STAGING" }), before = await n(db, `SELECT count(*) FROM ai_usage_record`);
  assert.match(staging.key, /^gplan_s_/); await send(a.key, event()); await send(staging.key, event(), event()); // and a huge one
  await send(a.key, ...Array.from({ length: 20 }, () => event({ tokens: { input: 90_000_000, output: 90_000_000 } })));
  assert.equal((await daily(staging.deployment)).calls, 2); assert.equal((await daily(a.deployment)).calls, 21);
  assert.deepEqual((await db.pool.query(`SELECT environment,sum(calls)::int AS calls FROM ai_usage_daily WHERE project_id=$1 GROUP BY 1 ORDER BY 1`, [a.id])).rows, [{ environment: "PRODUCTION", calls: 21 }, { environment: "STAGING", calls: 2 }]);
  assert.equal(await n(db, `SELECT count(*) FROM ai_usage_record`), before);
  const { meteredCall } = await import("@/lib/intelligence/ai/provider"), usage = { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };
  await meteredCall({ projectId: a.id, userId: null, analysisId: null, provider: "mock", purpose: "t" }, { model: "claude-haiku-4-5", text: "hi", maxOutputTokens: 10 }, async () => ({ model: "claude-haiku-4-5", usage })); // $18,000 of client spend doesn't block it
  assert.equal((await daily(a.deployment)).calls, 21);
});

test("a price added later fills in unpriced calls only; recorded amounts and other currencies never change", async () => {
  const a = await app(); await send(a.key, event(), event({ model: "m-new" }));
  let d = await daily(a.deployment); assert.deepEqual([d.cost, d.unpriced], [COST, 1]); assert.equal((await prices.unpricedModels()).find((u) => u.model === "m-new")?.calls, 1);
  const today = new Date().toISOString().slice(0, 10), price = (over: object) => prices.addPrice({ provider: "acme", model: "m-new", effectiveFrom: "2026-01-01", input: "1", output: "1", cacheRead: "1", currency: "EUR", source: "fixture", verifiedOn: today, ...over }, "boss");
  await price({}); await price({ model: "m-1", effectiveFrom: today, input: "900", output: "900", currency: "USD" });
  await A.repriceUnpriced(1000, "0 seconds"); d = await daily(a.deployment); assert.equal(d.unpriced, 0);
  assert.deepEqual((await db.pool.query(`SELECT currency,cost_pico::text AS cost FROM ai_usage_daily WHERE deployment_id=$1 ORDER BY 1`, [a.deployment])).rows, [{ currency: "EUR", cost: "160000000" }, { currency: "USD", cost: COST }]);
  await assert.rejects(price({}), is(409)); await assert.rejects(price({ model: "x-1", input: "" }), is(400)); await assert.rejects(price({ model: "x-1", input: "1000" }), is(400)); await assert.rejects(price({ model: "x-1", input: "1e3" }), is(400));
  await db.pool.query(`DELETE FROM ai_model_price WHERE provider='acme' AND effective_from=$1::timestamptz`, [`${today}T00:00:00Z`]); (await import("@/lib/telemetry/pricing")).forgetPrices();
});

test("missing usage and the provider's own figure are told apart from estimates", async () => {
  const a = await app(); await send(a.key, event({ tokens: { input: null, output: null } }), event({ reportedCost: { amount: "0.5", currency: "USD" } }), event());
  assert.deepEqual((await db.pool.query(`SELECT cost_basis,cost_pico::text AS c FROM ai_usage_event WHERE deployment_id=$1 ORDER BY cost_basis`, [a.deployment])).rows, [{ cost_basis: "ESTIMATED", c: COST }, { cost_basis: "MISSING_USAGE", c: null }, { cost_basis: "REPORTED", c: "500000000000" }]);
  await A.aggregateDeployment(a.deployment); const month = new Date().toISOString().slice(0, 7);
  const r = await prices.reconcileMonth(a.id, { environment: "PRODUCTION", provider: "acme", month, currency: "USD", invoicedMinor: "49" }, "fin"); assert.equal(r.calculatedPico, String(BigInt(COST) + BigInt("500000000000"))); assert.equal((await prices.listReconciliations(a.id)).length, 1);
  assert.equal((await daily(a.deployment)).calls, 3);
});

test("only admins see and change the price list", async () => {
  for (const user of [who.pm, who.fin, who.dev]) { signInAs(user); assert.equal((await pricesRoute.GET(request())).status, 403); assert.equal((await pricesRoute.POST(request("POST", {}))).status, 403); }
  signInAs(who.boss); const list = await (await pricesRoute.GET(request())).json() as { prices: { model: string; input: string; in_use: boolean; effective_from: string }[] };
  assert.equal(list.prices.find((p) => p.model === "claude-haiku-5-5")?.input, "0.1"); assert.ok(list.prices.some((p) => p.model === "m-1" && p.in_use));
});

/* ───────────── life after delivery ───────────── */

test("a delivered project keeps reporting; 'no AI' stops it but keeps the history, and 'yes' brings it back", async () => {
  const a = await app(); await db.pool.query(`UPDATE project SET status='COMPLETED',completed_at=now() WHERE id=$1`, [a.id]);
  assert.equal((await send(a.key, event())).body.accepted, 1);
  await P.saveAiConfig(a.id, { usesAi: false }, "pm", { finance: false }); assert.equal((await send(a.key, event())).status, 403);
  assert.equal((await daily(a.deployment)).calls, 1); assert.equal((await P.readAi(a.id, { edit: true, finance: true })).config!.complexity, null);
  await P.saveAiConfig(a.id, { usesAi: true, complexity: "COMPLEX" }, "pm", { finance: false }); assert.equal((await send(a.key, event())).body.accepted, 1); assert.equal((await daily(a.deployment)).calls, 2);
});

test("old events are deleted after the retention, their daily totals stay", async () => {
  const a = await app(); await send(a.key, event(), event()); await db.pool.query(`UPDATE ai_usage_event SET day=day-200 WHERE deployment_id=$1`, [a.deployment]); await db.pool.query(`UPDATE ai_usage_pending SET day=day-200 WHERE deployment_id=$1`, [a.deployment]);
  await send(a.key, event()); while (await A.purgeOldEvents());
  assert.equal(await n(db, `SELECT count(*) FROM ai_usage_event WHERE deployment_id=$1`, [a.deployment]), 1);
  await db.pool.query(`INSERT INTO ai_usage_pending(deployment_id,day) SELECT deployment_id,day FROM ai_usage_daily WHERE deployment_id=$1`, [a.deployment]); assert.equal((await daily(a.deployment)).calls, 3);
});

test("a first report without usage doesn't block the complete one", async () => {
  const a = await app(), answer = { providerRequestId: "resp_0123456789abcdef" };
  assert.equal((await send(a.key, event({ ...answer, tokens: { input: null, output: null }, outcome: "incomplete" }))).body.accepted, 1);
  assert.equal((await send(a.key, event(answer))).body.accepted, 1); assert.equal((await send(a.key, event(answer))).body.duplicates, 1);
  assert.equal((await daily(a.deployment)).cost, COST);
});
test("a feature that isn't on the list is kept as 'unlisted', and references are stored scrambled", async () => {
  const a = await app(), r = await send(a.key, event({ type: "feature.used", feature: "brand_new", workflowId: "Omar.Badawy", interactionId: "201001234567", provider: undefined, model: undefined, tokens: undefined, outcome: undefined }));
  assert.deepEqual(r.body.results[0].warnings, ["unlisted_feature"]);
  const { rows } = await db.pool.query(`SELECT e.feature,e.workflow_id,e.interaction_id,w.workflow_id AS w FROM ai_usage_event e JOIN ai_workflow w USING(deployment_id) WHERE e.deployment_id=$1`, [a.deployment]);
  assert.equal(rows[0].feature, "unlisted"); assert.equal(rows[0].w, rows[0].workflow_id); assert.ok(!/omar|2010/i.test(JSON.stringify(rows)));
});
test("two endings at the same moment: failed, in either order", async () => {
  const at = new Date().toISOString(), end = (type: string) => ({ schemaVersion: 1, eventId: randomUUID(), type, occurredAt: at, workflowId: "flow-tie" });
  for (const order of [["workflow.completed", "workflow.failed"], ["workflow.failed", "workflow.completed"]]) { const a = await app(); for (const type of order) await send(a.key, end(type)); const x = await activity(a.deployment); assert.deepEqual([x.workflows, x.completed, x.failed], [1, 0, 1]); }
});
test("a task still going on survives the deletion of old events; an old finished one doesn't", async () => {
  const a = await app(), day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  await db.pool.query(`INSERT INTO ai_workflow(deployment_id,workflow_id,first_at,day,last_at,state) VALUES($1,'busy',$2,$2::timestamptz::date,now(),'OPEN'),($1,'done',$2,$2::timestamptz::date,$2,'COMPLETED')`, [a.deployment, day(400)]);
  await send(a.key, event()); while (await A.purgeOldEvents());
  assert.deepEqual((await db.pool.query(`SELECT workflow_id FROM ai_workflow WHERE deployment_id=$1`, [a.deployment])).rows, [{ workflow_id: "busy" }]);
});
test("the worker makes the totals with every AI switch off", async () => {
  for (const k of Object.keys(process.env)) if (/_ENABLED$/.test(k)) delete process.env[k];
  const a = await app(); await send(a.key, event()); await db.pool.query(`UPDATE ai_usage_pending SET marked_at=now() - interval '1 minute'`);
  await (await import("@/lib/intelligence/worker")).runWorker({ budgetMs: 5000 }); assert.equal(await n(db, `SELECT COALESCE(sum(calls),0) FROM ai_usage_daily WHERE deployment_id=$1`, [a.deployment]), 1); assert.equal(await A.runDueTelemetry(), false);
});

test("the schema can be applied again without changing anything", async () => {
  const { TELEMETRY_SCHEMA } = await import("@/lib/telemetry-schema"), count = async () => [await n(db, `SELECT count(*) FROM ai_model_price`), await n(db, `SELECT count(*) FROM ai_usage_event`)], before = await count();
  await db.db.exec(TELEMETRY_SCHEMA); assert.deepEqual(await count(), before);
});

test("keys and values stay out of logs and browser code", async () => {
  const a = await app(), said: string[] = [], original = console.error; console.error = (...x: unknown[]) => { said.push(x.map(String).join(" ")); };
  const pool = db.pool as { query: unknown }, query = pool.query; pool.query = (text: string, p: unknown[]) => (text.includes("FROM ai_model_price") || text.startsWith("UPDATE monitored_deployment SET last_ingested") ? Promise.reject(Object.assign(new Error(`row contains ${a.key}`), { code: "XX000" })) : (query as (t: string, p: unknown[]) => unknown)(text, p));
  (await import("@/lib/telemetry/pricing")).forgetPrices();
  try { const r = await batch(post(a.key, { events: [event({ sessionRef: "s".repeat(20) })] })); assert.equal(r.status, 503); assert.ok(!(await r.text()).includes(a.key)); } finally { pool.query = query; console.error = original; }
  assert.equal(said.length, 1); assert.ok(!said[0].includes("gplan_") && !said[0].includes("ssss"));
  for (const file of ["components/admin/ai/ai-tab.tsx", "components/admin/ai/prices-settings.tsx", "components/admin/ai/classification-fields.tsx", ...["charts.tsx", "parts.tsx", "production-panel.tsx", "project-views.tsx", "rows.ts", "scope-switch.tsx"].map((f) => `components/admin/production/${f}`)]) { const text = readFileSync(file, "utf8"); assert.ok(!/localStorage|sessionStorage|console\.|NEXT_PUBLIC/.test(text), file); assert.ok(!/import \{[^}]*\} from "@\/lib\/telemetry\/(?!classification|metrics)/.test(text.replace(/import type [^\n]*/g, "")), file); }
  for (const file of ["metrics", "classification"]) assert.ok(!/^import (?!type).*from "(?!@\/lib\/format"|@\/packages\/ai-telemetry\/src\/contract")/m.test(readFileSync(`lib/telemetry/${file}.ts`, "utf8")), file); // the two modules the browser may load pull in nothing else
});

/* ───────────── found by the audit of Wave 6C ───────────── */

const codeOf = async (r: Response | Promise<Response>) => { const x = await r; return [x.status, (await x.json()).error?.code]; };
test("made-up currencies are refused, and made-up models can't fill the permanent tables", async () => {
  const a = await app(); assert.deepEqual((await send(a.key, event({ reportedCost: { amount: "1", currency: "QQQ" } }))).body.results[0].field, "reportedCost.currency");
  await batch(post(a.key, { events: Array.from({ length: 300 }, (_, i) => event({ model: `invented-${i}` })) })); await batch(post(a.key, { events: [event({ model: "caller-01001234567" })] }));
  await A.aggregateDeployment(a.deployment); assert.equal(await n(db, `SELECT count(DISTINCT model) FROM ai_usage_daily WHERE deployment_id=$1`, [a.deployment]), 101); assert.equal(await n(db, `SELECT sum(calls) FROM ai_usage_daily WHERE deployment_id=$1`, [a.deployment]), 301, "and no call is lost");
  assert.equal(await n(db, `SELECT count(*) FROM ai_usage_event WHERE deployment_id=$1 AND model LIKE '%0100%'`, [a.deployment]), 0);
});
test("no id that an application sends can be read in the database", async () => {
  const a = await app(), phone = "201001234567"; await send(a.key, event({ eventId: phone, workflowId: phone, interactionId: phone, providerRequestId: "sara.ali.gmail.com", retryOf: phone }));
  const { rows } = await db.pool.query(`SELECT to_jsonb(e) - 'occurred_at' - 'received_at' AS e, to_jsonb(w) AS w FROM ai_usage_event e JOIN ai_workflow w USING(deployment_id) WHERE e.deployment_id=$1`, [a.deployment]);
  assert.equal(rows.length, 1); assert.ok(!/201001234567|sara/i.test(JSON.stringify(rows)));
});
