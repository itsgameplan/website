/**
 * The whole way of a client application's AI use, over HTTP: register, make a key, run the example application in its own
 * process, add up, read the screens' data, take the key back.
 *   npm run build  (in packages/ai-telemetry, once)
 *   BASE_URL=http://localhost:3100 DEV_SEED_PASSWORD=... INTELLIGENCE_CRON_SECRET=... node --test tests/e2e/telemetry-roundtrip.e2e.mjs
 * It writes to that database, so it only accepts a server on this machine. Not part of `npm test` (it needs a server).
 */
import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { before, test } from "node:test";
import { promisify } from "node:util";

const base = process.env.BASE_URL ?? "http://localhost:3100", password = process.env.DEV_SEED_PASSWORD ?? "", secret = process.env.INTELLIGENCE_CRON_SECRET ?? "";
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname)) throw new Error("e2e only runs against this machine.");
const cookies = {}, pause = (ms) => new Promise((r) => setTimeout(r, ms)), name = `Round trip ${Date.now().toString(36)}`;

async function signIn(who) {
  for (let i = 0; i < 8; i++) {
    const res = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ email: `${who}@gameplan.example`, password }) });
    if (res.status === 200) { cookies[who] = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "); return; }
    assert.equal(res.status, 429, `sign in ${who}`); await pause(4000);
  }
  throw new Error("still rate limited");
}
async function expect(status, who, method, path, body) {
  const res = await fetch(base + path, { method, redirect: "manual", headers: { ...(who ? { Cookie: cookies[who] } : {}), ...(method === "GET" ? {} : { Origin: base, "Content-Type": "application/json" }) }, body: body && JSON.stringify(body) });
  const text = await res.text(); assert.equal(res.status, status, `${who} ${method} ${path} → ${res.status} ${text.slice(0, 200)}`);
  return text.startsWith("{") ? JSON.parse(text) : text;
}
/** The example as its own process, knowing only an address and a key. */
const runExample = async (key) => JSON.parse((await promisify(execFile)(process.execPath, ["example/run.mjs"], { cwd: "packages/ai-telemetry", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, GAMEPLAN_TELEMETRY_URL: `${base}/api/telemetry/v1`, GAMEPLAN_TELEMETRY_KEY: key } })).stdout);
const addUp = async () => { const res = await fetch(`${base}/api/internal/intelligence/tick`, { method: "POST", headers: { Authorization: `Bearer ${secret}` } }); assert.equal(res.status, 200, "worker"); };

// what the provider's price list says, worked out by hand. In millionths of a dollar:
const HAIKU = 1000 * 0.1 + 200 * 0.5 + 4000 * 0.01;      //     240, five answers
const GPT = 2000 * 5 + 1000 * 0.5 + 500 * 30;            //  25,500, one answer; reasoning is inside the output
const FIXTURE = 100_000 * 3 + 20_000 * 15;               // 600,000, one answer
const EXPECTED = (5 * HAIKU + GPT + FIXTURE) / 1e6;      // 0.6267 dollars
let id, deployment, key;

before(async () => { for (const who of ["admin", "pm2"]) await signIn(who); });

test("register, make a key, run the application: every figure arrives as calculated by hand", async () => {
  const prices = (await expect(200, "admin", "GET", "/api/admin/ai-prices")).prices;
  if (!prices.some((p) => p.provider === "fixture_ai")) await expect(201, "admin", "POST", "/api/admin/ai-prices", { provider: "fixture_ai", model: "fixture-1", effectiveFrom: "2026-01-01", input: "3", output: "15", source: "made-up test price", verifiedOn: "2026-01-01" });
  id = (await expect(201, "admin", "POST", "/api/admin/projects", { title: name, clientName: "Example client" })).id;
  await expect(200, "admin", "PUT", `/api/admin/projects/${id}/ai`, { usesAi: true, complexity: "MEDIUM", features: ["support_chat", "ticketing", "knowledge_search", "open_source_link"], intents: ["opening_hours", "new_ticket", "product_question", "complaint"] });
  deployment = (await expect(201, "admin", "POST", `/api/admin/projects/${id}/ai/deployments`, { name: "Example app", environment: "STAGING", applicationId: "example-app" })).id;
  key = (await expect(201, "admin", "POST", `/api/admin/projects/${id}/ai/deployments/${deployment}/keys`, {})).key;

  const ran = await runExample(key);
  assert.deepEqual(ran, { enabled: true, events: 23, remaining: 0, secondDelivery: { accepted: 0, duplicate: 23, rejected: 0, failed: 0, disabled: 0 }, providerErrorReachedApp: 529, privateTextSent: false, problems: [] });

  let d;
  for (let i = 0; i < 20; i++) { await addUp(); d = await expect(200, "admin", "GET", `/api/admin/projects/${id}/ai/analytics?environment=STAGING`); if (d.usage?.calls) break; await pause(1500); }
  assert.deepEqual([d.usage.calls, d.usage.succeeded, d.usage.failed, d.usage.retries, d.usage.tokens, d.usage.reasoning], [9, 7, 2, 1, 5 * 5200 + 3500 + 120_000, 300]);
  assert.deepEqual(d.usage.cost, [{ currency: "USD", pico: String(Math.round(EXPECTED * 1e12)) }]);
  assert.deepEqual([d.activity.workflows, d.activity.completed, d.activity.failed, d.activity.escalations, d.activity.uses, d.rates.success], [6, 5, 1, 1, 1, 83.3], "three calls for one ticket are one task");
  assert.equal(d.sessions.active, 3); assert.deepEqual(d.errors, [{ category: "overloaded", calls: 2 }]);
  console.log("  measured", { calls: d.usage.calls, tokens: d.usage.tokens, costUSD: Number(d.usage.cost[0].pico) / 1e12, expectedUSD: EXPECTED });
});

test("the portfolio shows the project under its own environment and filter only, and only to who may see it", async () => {
  const path = `/api/admin/production?project=${id}`;
  const staging = await expect(200, "admin", "GET", `${path}&environment=STAGING`); assert.deepEqual([staging.rows.length, staging.rows[0].title, staging.totals.usage.calls], [1, name, 9]);
  assert.equal((await expect(200, "admin", "GET", path)).totals.usage, null, "test data stays out of production figures");
  assert.equal((await expect(200, "admin", "GET", `${path}&environment=STAGING&provider=openai`)).totals.usage.calls, 1);
  assert.equal((await expect(200, "pm2", "GET", "/api/admin/production?environment=STAGING")).rows.some((r) => r.id === id), false);
  await expect(404, "pm2", "GET", `/api/admin/projects/${id}/ai/analytics`); await expect(401, null, "GET", `/api/admin/projects/${id}/ai/analytics`);
});

test("a key that was taken back is refused at once, and the application keeps working", async () => {
  const view = await expect(200, "admin", "GET", `/api/admin/projects/${id}/ai`); assert.equal(JSON.stringify(view).includes(key), false, "the key is never readable again");
  const own = view.deployments.find((d) => d.id === deployment);
  await expect(200, "admin", "DELETE", `/api/admin/projects/${id}/ai/deployments/${deployment}/keys/${own.keys[0].id}`);
  const ran = await runExample(key);
  assert.equal(ran.providerErrorReachedApp, 529); assert.ok(ran.remaining > 0); assert.ok(ran.problems.includes("not_delivered"));
  await addUp(); assert.equal((await expect(200, "admin", "GET", `/api/admin/projects/${id}/ai/analytics?environment=STAGING`)).usage.calls, 9);
  await expect(200, "admin", "PATCH", `/api/admin/projects/${id}`, { archived: true }).catch(() => {}); // out of the way
});
