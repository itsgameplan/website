import { strict as assert } from "node:assert";
import { after, before, beforeEach, describe, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk"; // static: a dynamic import would load a second copy, whose error classes don't match
import type { AppUser } from "@/lib/permissions";
import type { FormMessage } from "@/lib/messages";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addProject, addThread, addUser, enableAll, shareThread } from "../helpers/seed";
import { addLiveConnection } from "../helpers/intel";

/** Every AI call site against a fake Anthropic client: what is recorded, what is asked twice, and what people see when it fails. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let owner: AppUser, project: string, conn: string;
const saved = { ...process.env };
let requests: { params: Anthropic.MessageCreateParamsNonStreaming; timeout?: number }[] = [];
let reply: (p: Anthropic.MessageCreateParamsNonStreaming) => { text: string; stop?: string } = () => ({ text: "" });
const usages = async () => (await db.pool.query(`SELECT purpose, project_id, user_id, model, output_tokens, cost_usd_micros::int AS cost FROM ai_usage_record ORDER BY id`)).rows;

before(async () => {
  enableAll();
  delete process.env.INTELLIGENCE_AI_PROVIDER; // Claude itself, through the fake client below
  Object.assign(process.env, { ANTHROPIC_API_KEY: "sk-ant-test", ANTHROPIC_FAST_MODEL: "claude-haiku-5-5", ANTHROPIC_REASONING_MODEL: "claude-opus-5-5", ANTHROPIC_DAILY_BUDGET_USD: "5", ANTHROPIC_MONTHLY_BUDGET_USD: "100" });
  db = await installTestDatabase();
  owner = await addUser(db.pool, "owner", "ADMIN", "Olive Owner");
  project = await addProject(db.pool, "calls-2026", "Calls", "Client", [{ id: "owner", canEdit: true }]);
  conn = await addLiveConnection(db.pool, "owner");
  (await import("@/lib/intelligence/ai/client")).setAnthropicForTests({ messages: { create: async (params, options) => {
    requests.push({ params, timeout: options?.timeout });
    await new Promise((r) => setTimeout(r, 60));
    const r = reply(params);
    return { model: `${params.model}-20261001`, stop_reason: r.stop ?? "end_turn", content: [{ type: "text", text: r.text }], usage: { input_tokens: 1000, output_tokens: 200 } } as unknown as Anthropic.Message;
  } } });
});
after(async () => {
  (await import("@/lib/intelligence/ai/client")).setAnthropicForTests(null);
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
  await db.db.close();
});
beforeEach(async () => { requests = []; await db.pool.query(`DELETE FROM ai_usage_record`); });

const form = (id: number): FormMessage => ({ id, kind: "contact", name: "Sam", email: "sam@visitor.example", company: null, phone: null, answers: {}, notes: null, message: "Hello", locale: "en", page: null, createdAt: "2026-12-01T00:00:00Z" });
const ai = () => import("@/lib/ai");

describe("website reply drafts", () => {
  test("recorded as website:draft without a project, with the Intelligence flags off", async () => {
    const flag = process.env.PROJECT_INTELLIGENCE_ENABLED;
    process.env.PROJECT_INTELLIGENCE_ENABLED = "false";
    reply = () => ({ text: "Hi Sam, thanks." });
    assert.equal(await (await ai()).draftReply(form(1), "owner"), "Hi Sam, thanks.");
    process.env.PROJECT_INTELLIGENCE_ENABLED = flag;
    // 1000 x $0.10 + 200 x $0.50 per million
    assert.deepEqual(await usages(), [{ purpose: "website:draft", project_id: null, user_id: "owner", model: "claude-haiku-5-5-20261001", output_tokens: 200, cost: 200 }]);
    assert.ok(requests[0].timeout! <= 60_000, "someone is waiting");
  });

  test("an unusable answer is still recorded: its tokens were billed", async () => {
    const { draftReply, describeAiError } = await ai();
    reply = () => ({ text: "", stop: "max_tokens" });
    await assert.rejects(draftReply(form(2), "owner"), (e) => /ran out of room/.test(describeAiError(e).message));
    assert.equal((await usages())[0].output_tokens, 200);
  });

  test("a reached budget has its own message and nothing is sent", async () => {
    const { draftReply, describeAiError } = await ai();
    await db.pool.query(`INSERT INTO ai_usage_record(provider,model,purpose,cost_usd_micros) VALUES('anthropic','m','analysis:fast',5000000)`);
    await assert.rejects(draftReply(form(3), "owner"), (e) => { const d = describeAiError(e); return d.status === 503 && /daily AI budget/.test(d.message) && /write the reply yourself/.test(d.message); });
    assert.equal(requests.length, 0);
  });

  test("a double click asks Claude once", async () => {
    const { draftReply, describeAiError } = await ai();
    reply = () => ({ text: "Hello" });
    const r = await Promise.allSettled([draftReply(form(4), "owner"), draftReply(form(4), "owner")]);
    assert.equal(requests.length, 1);
    assert.equal(describeAiError((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason).status, 409);
  });

  test("without the usage tables the draft fails visibly, before Claude is called", async () => {
    const { draftReply, describeAiError } = await ai();
    for (const table of ["ai_budget_reservation", "ai_usage_record"]) {
      await db.pool.query(`ALTER TABLE ${table} RENAME TO hidden_table`);
      try { await assert.rejects(draftReply(form(5), "owner"), (e) => { const d = describeAiError(e); return d.status === 503 && /db:migrate/.test(d.message); }, table); }
      finally { await db.pool.query(`ALTER TABLE hidden_table RENAME TO ${table}`); }
    }
    assert.equal(requests.length, 0);
  });
});

const brief = JSON.stringify({ summary: "Pat asks for the plan.", needsReply: true, urgency: "NORMAL", actions: [] });
const mail = async (body: string) => (await addThread(db.pool, conn, [{ from: "pat@client.example", to: ["owner@gameplan.example"], subject: "Plan", body }])).threadId;
const inbox = () => import("@/lib/intelligence/email-inbox");

describe("email briefs and drafts", () => {
  test("the same thread opened twice at once pays for one brief, and both get it", async () => {
    const { ensureBrief } = await inbox();
    const t = await mail("Can you send the plan?");
    reply = () => ({ text: brief });
    const [a, b] = await Promise.all([ensureBrief(owner, t), ensureBrief(owner, t)]);
    assert.deepEqual([a.summary, b.summary, requests.length], ["Pat asks for the plan.", "Pat asks for the plan.", 1]);
  });

  test("the worker reuses a brief that is still current", async () => {
    const { briefAndNotify } = await inbox();
    const t = await mail("Can you send the other plan?");
    reply = () => ({ text: brief });
    await briefAndNotify(t);
    await briefAndNotify(t); // a second new message in the thread, or the job run again
    assert.equal(requests.length, 1);
  });

  test("broken JSON is an error the member can read, and is recorded", async () => {
    const { ensureBrief, draftReply } = await inbox();
    const t = await mail("Can you call?");
    reply = () => ({ text: '{"summary":' });
    await assert.rejects(ensureBrief(owner, t), { name: "AiResponseError", message: /did not match/ });
    reply = () => ({ text: JSON.stringify({ reply: "   " }) });
    await assert.rejects(draftReply(owner, t), /empty draft/);
    assert.deepEqual((await usages()).map((u) => [u.purpose, u.project_id]), [["email:brief", null], ["email:draft", null]]);
  });
});

describe("thread analysis", () => {
  const analysis = JSON.stringify({ relevant: true, categories: ["FINANCIAL"], summary: "Money.", statements: [], suggestions: [], safetyFlags: [], escalate: true });
  const shared = async (body: string) => { const t = await mail(body); await shareThread(db.pool, t, project); return t; };

  test("a retry after the second pass failed doesn't pay for the first pass again", async () => {
    const { analyzeThread } = await import("@/lib/intelligence/analysis");
    const t = await shared("The invoice is paid.");
    reply = (p) => (p.model === "claude-opus-5-5" ? { text: "not json" } : { text: analysis });
    await assert.rejects(analyzeThread(t, project), { name: "AiResponseError" });
    reply = () => ({ text: analysis });
    assert.equal((await analyzeThread(t, project)).status, "COMPLETED");
    assert.deepEqual(requests.map((r) => r.params.model), ["claude-haiku-5-5", "claude-opus-5-5", "claude-opus-5-5"]);
    assert.deepEqual((await usages()).map((u) => [u.purpose, String(u.project_id)]), [["analysis:fast", project], ["analysis:reasoning", project], ["analysis:reasoning", project]]);
  });

  test("two workers on one thread: one analyses, the other's job waits without using an attempt", async () => {
    const { analyzeThread } = await import("@/lib/intelligence/analysis");
    const { enqueue, claim } = await import("@/lib/intelligence/jobs");
    const { runJob } = await import("@/lib/intelligence/worker");
    const t = await shared("The deposit is sent.");
    reply = () => ({ text: JSON.stringify({ ...JSON.parse(analysis), escalate: false, categories: ["REQUEST"] }) });
    await enqueue("ANALYZE_THREAD", { payload: { threadId: t, projectId: project } });
    const [job] = await claim("w2", 1);
    const first = analyzeThread(t, project);
    while (!requests.length) await new Promise((r) => setTimeout(r, 5));
    assert.equal(await runJob(job), "deferred");
    await first;
    assert.equal(requests.length, 1);
    assert.deepEqual((await db.pool.query(`SELECT status, attempts FROM intelligence_job WHERE id=$1`, [job.id])).rows[0], { status: "QUEUED", attempts: 0 });
  });
});

test("Anthropic's timeout reaches the budget as possibly billed, for drafts and structured calls", async () => {
  const { askStructured, sizeOf, structuredRequest } = await import("@/lib/intelligence/ai/client");
  const { meteredCall } = await import("@/lib/intelligence/ai/provider");
  const { z } = await import("zod");
  reply = () => { throw new Anthropic.APIConnectionTimeoutError(); };
  await assert.rejects((await ai()).draftReply(form(99), "owner"), Anthropic.APIConnectionTimeoutError);
  const schema = z.object({ a: z.string() });
  const params = structuredRequest({ model: "claude-haiku-5-5", maxTokens: 500, effort: null, system: "s", user: "u", schema });
  await assert.rejects(meteredCall({ projectId: null, userId: "owner", analysisId: null, provider: "anthropic", purpose: "structured" }, sizeOf(params), () => askStructured(params, schema, { refused: "r", cutOff: "c", retryCutOff: false })), /took too long/);
  const rows = await usages();
  assert.deepEqual(rows.map((r) => r.purpose), ["website:draft", "structured"]);
  assert.ok(rows.every((r) => Number(r.cost) > 0));
});
