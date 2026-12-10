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
