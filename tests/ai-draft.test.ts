import "./helpers/no-db";
import { strict as assert } from "node:assert";
import { afterEach, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { aiConfigured, describeAiError, draftModel } from "@/lib/ai";

/** "Draft a reply with AI" calls Anthropic directly: configuration and the messages admins see on failure. */
const saved = { ...process.env };
afterEach(() => { for (const k of ["ANTHROPIC_API_KEY", "AI_DRAFT_MODEL", "ANTHROPIC_FAST_MODEL"]) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

test("needs an Anthropic key and a model; AI_DRAFT_MODEL wins over ANTHROPIC_FAST_MODEL", () => {
  delete process.env.ANTHROPIC_API_KEY; delete process.env.AI_DRAFT_MODEL; delete process.env.ANTHROPIC_FAST_MODEL;
  assert.equal(aiConfigured(), false);
  process.env.ANTHROPIC_API_KEY = "sk-ant-api03-test";
  assert.equal(aiConfigured(), false);
  process.env.ANTHROPIC_FAST_MODEL = "fast-model";
  assert.equal(draftModel(), "fast-model");
  assert.equal(aiConfigured(), true);
  process.env.AI_DRAFT_MODEL = "draft-model";
  assert.equal(draftModel(), "draft-model");
});

test("API failures name Anthropic and say what to do", () => {
  const err = (status: number) => Anthropic.APIError.generate(status, { type: "error", error: { type: "x", message: "m" } }, "m", new Headers());
  assert.match(describeAiError(err(401)).message, /rejected the API key/);
  assert.match(describeAiError(err(429)).message, /rate-limiting/);
  assert.match(describeAiError(err(529)).message, /temporarily overloaded/);
  assert.match(describeAiError(err(500)).message, /temporarily/);
  assert.match(describeAiError(err(404)).message, /model/);
  for (const s of [401, 429, 529]) assert.equal(describeAiError(err(s)).status, 503);
  for (const s of [400, 401, 403, 404, 429, 500, 529]) assert.ok(!/gateway/i.test(describeAiError(err(s)).message));
  assert.equal(describeAiError(new Error("boom")).status, 500);
});

test("leaves room for thinking and keeps effort low; effort can be omitted for models without it", async () => {
  const { draftRequest } = await import("@/lib/ai");
  process.env.ANTHROPIC_FAST_MODEL = "fast-model";
  delete process.env.AI_DRAFT_EFFORT;
  const m = { id: 1, kind: "contact" as const, name: "Sam", email: "sam@visitor.example", company: null, phone: null, answers: {}, notes: null, message: "Hi", locale: "en" as const, page: null, createdAt: "2026-12-01T00:00:00Z" };
  const req = draftRequest(m);
  assert.ok(req.max_tokens >= 1500, "thinking counts toward max_tokens, so 400 can leave no room for text");
  assert.deepEqual(req.output_config, { effort: "low" });
  assert.ok(!("thinking" in req), "Haiku 5.5 / Opus 5.5 reject thinking: disabled; the param stays unset");
  process.env.AI_DRAFT_EFFORT = "none";
  assert.ok(!("output_config" in draftRequest(m)));
  delete process.env.AI_DRAFT_EFFORT;
});

test("empty, cut-off and refused drafts get their own messages", async () => {
  const { EmptyDraftError } = await import("@/lib/ai");
  assert.match(describeAiError(new EmptyDraftError("max_tokens", 2000)).message, /ran out of room/);
  assert.match(describeAiError(new EmptyDraftError("refusal", 3)).message, /declined/);
  assert.equal(describeAiError(new EmptyDraftError("refusal", 3)).status, 422);
  assert.match(describeAiError(new EmptyDraftError("end_turn", 0)).message, /empty draft/);
  assert.equal(new EmptyDraftError("max_tokens", 1).name, "EmptyDraftError");
});
