import { strict as assert } from "node:assert";
import { after, before, beforeEach, test } from "node:test";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addConnection, addProject, addThread, addUser, enableAll, shareThread } from "../helpers/seed";
import { count } from "../helpers/intel";
import type { IntelligenceProvider } from "@/lib/intelligence/ai/provider";

/** AI budget: parallel calls can't overspend, failures give their reservation back, crashes expire, unknown prices cost money. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let project: string, conn: string;
const saved = { ...process.env };

before(async () => {
  enableAll();
  Object.assign(process.env, { ANTHROPIC_FAST_MODEL: "claude-opus-5-5", ANTHROPIC_REASONING_MODEL: "claude-opus-5-5", ANTHROPIC_MAX_CONCURRENT_REQUESTS: "20", ANTHROPIC_MONTHLY_BUDGET_USD: "100" });
  db = await installTestDatabase();
  await addUser(db.pool, "pm1", "PROJECT_MANAGER");
  project = await addProject(db.pool, "budget-2026", "Budget", "Client", [{ id: "pm1", canEdit: true }]);
  conn = await addConnection(db.pool, "pm1");
});
after(async () => {
  (await import("@/lib/intelligence/ai/provider")).setProviderForTests(null);
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
  await db.db.close();
});
beforeEach(async () => { await db.pool.query(`DELETE FROM ai_usage_record`); });

const output = { relevant: false, categories: [], summary: "s", statements: [], suggestions: [], safetyFlags: [], escalate: false };

test("parallel analyses stay within the daily budget", async () => {
  // each call costs $0.20 (10k output tokens at $20 per million); the day allows $1
  process.env.ANTHROPIC_DAILY_BUDGET_USD = "1";
  const slow: IntelligenceProvider = { name: "anthropic", size: () => ({ model: "claude-opus-5-5", text: "", maxOutputTokens: 16_000 }), analyzeThread: async () => {
    await new Promise((r) => setTimeout(r, 300));
    return { output, model: "claude-opus-5-5", usage: { inputTokens: 0, outputTokens: 10_000, cacheReadTokens: 0, cacheWriteTokens: 0 } };
  } };
  (await import("@/lib/intelligence/ai/provider")).setProviderForTests(slow);
  const { analyzeThread } = await import("@/lib/intelligence/analysis");
  const threads: string[] = [];
  for (let i = 0; i < 12; i++) {
    const { threadId } = await addThread(db.pool, conn, [{ from: "pat@client.example", subject: `Budget ${i}`, body: `Message ${i}` }]);
    await shareThread(db.pool, threadId, project);
    threads.push(threadId);
  }
  const results = await Promise.allSettled(threads.map((t) => analyzeThread(t, project)));
  const spent = await count(db.pool, `SELECT COALESCE(sum(cost_usd_micros),0)::int FROM ai_usage_record`);
  assert.ok(spent > 0 && spent <= 1_000_000, `spent $${spent / 1e6} of a $1 budget`);
  const refused = results.filter((r) => r.status === "rejected");
  assert.ok(refused.length > 0 && refused.every((r) => r.reason.name === "BudgetExceededError"));
});

const provider = () => import("@/lib/intelligence/ai/provider");
const meta = { projectId: null, userId: "pm1", analysisId: null, provider: "anthropic", purpose: "test" };
const size = { model: "claude-opus-5-5", text: "", maxOutputTokens: 10_000 }; // a little over $0.20
const usage = (outputTokens: number) => ({ inputTokens: 0, outputTokens, cacheReadTokens: 0, cacheWriteTokens: 0 });
const answer = (outputTokens = 100) => async () => ({ model: "claude-opus-5-5", usage: usage(outputTokens) });
const reserved = () => count(db.pool, `SELECT COALESCE(sum(amount_usd_micros),0)::int FROM ai_budget_reservation`);
const spent = () => count(db.pool, `SELECT COALESCE(sum(cost_usd_micros),0)::int FROM ai_usage_record`);

test("a call holds its estimated maximum while it runs, then only its real cost counts", async () => {
  const { meteredCall, estimateMicros } = await provider();
  let during = 0;
  await meteredCall(meta, size, async () => { during = await reserved(); return answer(100)(); });
  assert.equal(during, estimateMicros(size));
  assert.ok(during >= 200_000, "max output tokens at the model's price are part of the estimate");
  assert.deepEqual([await reserved(), await spent()], [0, 2_000]);
  assert.ok(estimateMicros({ ...size, text: "x".repeat(300_000) }) > during + 400_000, "so is the input");
});

test("another process's reservation counts; it is released on failure and expires after a crash", async () => {
  process.env.ANTHROPIC_DAILY_BUDGET_USD = "1";
  const { meteredCall } = await provider();
  // as left by another server: $0.90 held for a call in progress
  await db.pool.query(`INSERT INTO ai_budget_reservation(purpose,model,amount_usd_micros,expires_at) VALUES('x','m',900000,now()+interval '5 minutes')`);
  let called = false;
  await assert.rejects(meteredCall(meta, size, async () => { called = true; return answer()(); }), (e: Error & { scope?: string; temporary?: boolean }) => e.name === "BudgetExceededError" && e.scope === "daily" && e.temporary === true);
  assert.equal(called, false, "refused before anything is sent");
  await db.pool.query(`UPDATE ai_budget_reservation SET expires_at=now()-interval '1 second'`);
  await assert.rejects(meteredCall(meta, size, async () => { throw new Error("network down"); }), /network down/);
  assert.deepEqual([await reserved(), await spent()], [0, 0], "neither the crashed nor the failed call keeps budget");
  await meteredCall(meta, size, answer());
});

test("the monthly limit holds too, and spend from earlier this month is not a temporary refusal", async () => {
  Object.assign(process.env, { ANTHROPIC_DAILY_BUDGET_USD: "50", ANTHROPIC_MONTHLY_BUDGET_USD: "1" });
  const { meteredCall } = await provider();
  await db.pool.query(`INSERT INTO ai_usage_record(provider,model,purpose,cost_usd_micros) VALUES('anthropic','m','x',900000)`);
  await assert.rejects(meteredCall(meta, size, answer()), (e: Error & { scope?: string; temporary?: boolean }) => e.scope === "monthly" && e.temporary === false);
  process.env.ANTHROPIC_MONTHLY_BUDGET_USD = "100";
});

test("unreadable budget settings fall back to the default instead of switching the limit off; 0 stops calls", async () => {
  const { budgets, meteredCall } = await provider();
  Object.assign(process.env, { ANTHROPIC_DAILY_BUDGET_USD: "5 USD", ANTHROPIC_MONTHLY_BUDGET_USD: "abc" });
  assert.deepEqual(budgets(), { daily: 5, monthly: 100 });
  process.env.ANTHROPIC_DAILY_BUDGET_USD = "0";
  await assert.rejects(meteredCall(meta, size, answer()), { name: "BudgetExceededError" });
  Object.assign(process.env, { ANTHROPIC_DAILY_BUDGET_USD: "5", ANTHROPIC_MONTHLY_BUDGET_USD: "100" });
});

test("prices: dated ids share a price, unknown models cost the highest rate and are reported, env overrides win", async () => {
  const { costMicros, priceOf, meteredCall } = await provider();
  assert.equal(costMicros("claude-haiku-5-5-20261001", usage(1_000_000)), 500_000);
  assert.deepEqual(priceOf("claude-next-9"), { input: 10, output: 50, known: false });
  process.env.ANTHROPIC_PRICE_CLAUDE_NEXT_9 = "1,2";
  assert.deepEqual(priceOf("claude-next-9"), { input: 1, output: 2, known: true });
  delete process.env.ANTHROPIC_PRICE_CLAUDE_NEXT_9;
  await meteredCall(meta, { ...size, model: "claude-next-9" }, async () => ({ model: "claude-next-9", usage: usage(1000) }));
  const { aiSpend } = await import("@/lib/intelligence/mailbox");
  const s = await aiSpend();
  assert.deepEqual([s.usage.monthUsd, s.unpricedModels], [0.05, ["claude-next-9"]]);
});

test("spend survives the project being deleted during the call", async () => {
  const { meteredCall } = await provider();
  const gone = await addProject(db.pool, "gone-2026", "Gone", "Client", []);
  await meteredCall({ ...meta, projectId: gone }, size, async () => { await db.pool.query(`DELETE FROM project WHERE id=$1`, [gone]); return answer()(); });
  assert.equal(await count(db.pool, `SELECT count(*) FROM ai_usage_record WHERE project_id IS NULL AND cost_usd_micros=2000`), 1);
  assert.equal(await reserved(), 0);
});

test("one call at a time per request key", async () => {
  const { meteredCall } = await provider();
  let calls = 0;
  const run = () => meteredCall({ ...meta, requestKey: "k" }, size, async () => { calls++; await new Promise((r) => setTimeout(r, 50)); return answer()(); });
  const r = await Promise.allSettled([run(), run()]);
  assert.deepEqual([calls, r.filter((x) => x.status === "rejected" && x.reason.name === "AiBusyError").length], [1, 1]);
  await run();
});

test("background work can't use up the slots of people waiting, and slots never go over the limit", async () => {
  const { withConcurrency } = await provider();
  process.env.ANTHROPIC_MAX_CONCURRENT_REQUESTS = "2";
  let active = 0, most = 0, release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  const jobs = Array.from({ length: 6 }, () => withConcurrency(async () => { most = Math.max(most, ++active); await gate; active--; }));
  assert.equal(await withConcurrency(async () => "draft", "interactive"), "draft");
  release();
  await Promise.all(jobs);
  assert.equal(most, 2);
  process.env.ANTHROPIC_MAX_CONCURRENT_REQUESTS = "20";
});

test("health report: spend without a project is split by purpose, and all rows add up to the month", async () => {
  const add = (projectId: string | null, purpose: string, micros: number) => db.pool.query(`INSERT INTO ai_usage_record(project_id,provider,model,purpose,cost_usd_micros) VALUES($1,'anthropic','claude-opus-5-5',$2,$3)`, [projectId, purpose, micros]);
  for (let i = 0; i < 60; i++) await add(await addProject(db.pool, `cost-${i}`, `Cost ${i}`, "Client", []), "analysis:fast", 1_001);
  await add(null, "email:brief", 333); await add(null, "email:brief", 334); await add(null, "email:draft", 5); await add(null, "website:draft", 77);
  const { aiSpend } = await import("@/lib/intelligence/mailbox");
  const s = await aiSpend(), micros = (usd: number) => Math.round(usd * 1e6);
  assert.equal(s.costs.length, 60, "no project is left out");
  assert.deepEqual(s.unassociated.byPurpose.map((p) => [p.purpose, micros(p.usd), p.calls]), [["email:brief", 667, 2], ["website:draft", 77, 1], ["email:draft", 5, 1]]);
  assert.equal(s.costs.reduce((n, c) => n + micros(c.usd), 0) + s.unassociated.byPurpose.reduce((n, p) => n + micros(p.usd), 0), micros(s.usage.monthUsd));
  assert.equal(s.costs.reduce((n, c) => n + c.calls, 0) + s.unassociated.calls, s.usage.calls);
});

test("a call that timed out is recorded at its estimate, because it may have been billed", async () => {
  const { meteredCall, estimateMicros } = await provider();
  process.env.ANTHROPIC_DAILY_BUDGET_USD = "5";
  await assert.rejects(meteredCall(meta, size, async () => { throw Object.assign(new Error("late"), { mayBeBilled: true }); }), /late/);
  assert.deepEqual([await reserved(), await spent()], [0, estimateMicros(size)]);
});
