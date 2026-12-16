import { strict as assert } from "node:assert";
import { test } from "node:test";
import { categorize, collectAnthropic, collectGemini, collectOpenAI, createGameplanTelemetry, defineAdapter, fromAnthropic, fromCustom, fromGemini, fromOpenAI, type ProviderCall } from "../../packages/ai-telemetry/src/index";

/** Provider answers become token piles that never overlap. Shapes follow the providers' documentation. */

const SECRET = "the patient is called Ada";
/** Every result must be a valid event and hold nothing of the answer. */
function checked(call: ProviderCall) {
  const telemetry = createGameplanTelemetry({ onError: (p) => { if (p.code !== "missing_config") assert.fail(`${p.code} ${p.field}`); } });
  const event = telemetry.prepareModelCall(call);
  assert.ok(event);
  assert.ok(!JSON.stringify([call, event]).includes("Ada"));
  return call;
}
const says = (call: ProviderCall, part: RegExp) => assert.ok(call.limitations.some((l) => part.test(l)), `${part} in ${JSON.stringify(call.limitations)}`);

const claude = {
  id: "msg_01XFDUDYJgAACzvnptvVoYEL", type: "message", role: "assistant", model: "claude-sonnet-4-5-20250929", content: [{ type: "text", text: SECRET }], stop_reason: "end_turn",
  usage: {
    input_tokens: 2095, cache_creation_input_tokens: 2500, cache_read_input_tokens: 4000, cache_creation: { ephemeral_5m_input_tokens: 2000, ephemeral_1h_input_tokens: 500 },
    output_tokens: 503, output_tokens_details: { thinking_tokens: 120 }, server_tool_use: { web_search_requests: 2, web_fetch_requests: 1 }, service_tier: "standard", speed: "standard", inference_geo: "us",
  },
};

test("Anthropic: piles are taken as they are, dates are split off", () => {
  const call = checked(fromAnthropic(claude));
  assert.deepEqual(call, {
    provider: "anthropic", model: "claude-sonnet-4-5", modelVersion: "claude-sonnet-4-5-20250929", providerRequestId: claude.id,
    tokens: { input: 2095, output: 503, cacheRead: 4000, cacheWrite: 2000, cacheWriteLong: 500, reasoning: 120 },
    units: { webSearch: 2 }, billing: { tier: "standard", regional: true }, outcome: "success", limitations: [],
  });
});

test("Anthropic: fast, batch, endings, and cache writes without a split", () => {
  assert.equal(fromAnthropic({ ...claude, usage: { ...claude.usage, speed: "fast" } }).billing?.tier, "fast");
  assert.equal(fromAnthropic({ ...claude, usage: { ...claude.usage, service_tier: "batch" } }).billing?.tier, "batch");
  const outcomes = { tool_use: "success", stop_sequence: "success", pause_turn: "success", max_tokens: "incomplete", model_context_window_exceeded: "incomplete", refusal: "refused", something_new: "incomplete" };
  for (const [stop_reason, outcome] of Object.entries(outcomes)) assert.equal(checked(fromAnthropic({ ...claude, stop_reason })).outcome, outcome, stop_reason);
  const plain = checked(fromAnthropic({ ...claude, usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 700, cache_read_input_tokens: 0, cache_creation: null, server_tool_use: null, service_tier: null } }));
  assert.deepEqual(plain.tokens, { input: 10, output: 5, cacheRead: 0, cacheWrite: 700, cacheWriteLong: null, reasoning: null });
  assert.equal(plain.billing, undefined);
  says(plain, /lifetime/);
});

const claudeStream = [
  { type: "message_start", message: { ...claude, content: [], stop_reason: null, usage: { input_tokens: 25, cache_creation_input_tokens: 0, cache_read_input_tokens: 800, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 }, output_tokens: 1, service_tier: "standard" } } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: SECRET } },
  { type: "ping" },
  { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { input_tokens: null, cache_read_input_tokens: null, output_tokens: 15 } },
  { type: "message_delta", delta: {}, usage: { output_tokens: 42 } },
  { type: "message_stop" },
];
test("Anthropic stream: counts are running totals, the last one stands", () => {
  const stream = collectAnthropic();
  claudeStream.forEach(stream.add);
  const call = checked(stream.result());
  assert.deepEqual(call.tokens, { input: 25, output: 42, cacheRead: 800, cacheWrite: 0, cacheWriteLong: 0, reasoning: null });
  assert.equal(call.outcome, "success");
});
test("Anthropic stream cut off: the first count of output is not passed off as the total", () => {
  const stream = collectAnthropic();
  claudeStream.slice(0, 2).forEach(stream.add);
  const call = checked(stream.result());
  assert.equal(call.outcome, "incomplete");
  assert.equal(call.tokens.output, null);
  assert.equal(call.tokens.input, 25);
  says(call, /output tokens is unknown/);
});

const response = {
  id: "resp_67ccd2bed1ec8190b14f964abc054267", object: "response", status: "completed", model: "gpt-5.1-2025-11-13", service_tier: "default", error: null, incomplete_details: null,
  output: [
    { type: "web_search_call", id: "ws_1", action: { type: "search", query: SECRET } }, { type: "web_search_call", id: "ws_2", action: { type: "open_page", url: SECRET } },
    { type: "web_search_call", id: "ws_3" }, { type: "file_search_call", id: "fs_1", queries: [SECRET] }, { type: "message", content: [{ type: "output_text", text: SECRET }] },
  ],
  usage: { input_tokens: 12000, input_tokens_details: { cached_tokens: 4000, cache_write_tokens: 7000, cache_write_tokens_details: { ttl_30m_tokens: 6000, ttl_12h_tokens: 1000 } }, output_tokens: 900, output_tokens_details: { reasoning_tokens: 640 }, total_tokens: 12900 },
};
test("OpenAI Responses: cache reads and writes are taken out of the input", () => {
  assert.deepEqual(checked(fromOpenAI(response)), {
    provider: "openai", model: "gpt-5.1", modelVersion: "gpt-5.1-2025-11-13", providerRequestId: response.id,
    tokens: { input: 1000, output: 900, cacheRead: 4000, cacheWrite: 6000, cacheWriteLong: 1000, reasoning: 640 },
    units: { webSearch: 2, fileSearch: 1 }, billing: { tier: "standard" }, outcome: "success", limitations: [],
  });
});
test("OpenAI Responses: endings and service tiers", () => {
  const end = (more: object) => { const { outcome, errorCategory } = checked(fromOpenAI({ ...response, ...more })); return [outcome, errorCategory]; };
  assert.deepEqual(end({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }), ["incomplete", undefined]);
  assert.deepEqual(end({ status: "incomplete", incomplete_details: { reason: "content_filter" } }), ["refused", "content_filter"]);
  assert.deepEqual(end({ status: "failed", error: { code: "rate_limit_exceeded", message: SECRET } }), ["error", "rate_limited"]);
  assert.deepEqual(end({ status: "failed", error: null, usage: null }), ["error", "provider_error"]);
  assert.deepEqual(end({ status: "cancelled" }), ["cancelled", "cancelled"]);
  assert.deepEqual(end({ status: "in_progress" }), ["incomplete", undefined]);
  // charged beside the tokens: named, so the cost isn't called complete
  assert.deepEqual(fromOpenAI({ ...response, output: [{ type: "code_interpreter_call" }, { type: "image_generation_call" }, { type: "message" }] }).units, { codeExecution: 1, imageGeneration: 1 });
  const tier = (service_tier?: string) => fromOpenAI({ ...response, service_tier }).billing?.tier;
  assert.deepEqual(["default", "flex", "priority", "fast", "auto", undefined, "scale", "constructor"].map(tier), ["standard", "flex", "fast", "fast", undefined, undefined, "other", "other"]);
});

const chat = {
  id: "chatcmpl-B9MBs8CjcvOU2jLn4n570S5qMJKcT", object: "chat.completion", model: "gpt-4.1-2025-04-14", service_tier: "default", choices: [{ index: 0, message: { role: "assistant", content: SECRET }, finish_reason: "stop" }],
  usage: { prompt_tokens: 2006, prompt_tokens_details: { cached_tokens: 1920, audio_tokens: 0 }, completion_tokens: 300, completion_tokens_details: { reasoning_tokens: 0 }, total_tokens: 2306 },
};
test("OpenAI Chat Completions: same rules under other names", () => {
  const call = checked(fromOpenAI(chat));
  assert.deepEqual(call.tokens, { input: 86, output: 300, cacheRead: 1920, cacheWrite: null, cacheWriteLong: null, reasoning: 0 });
  assert.equal(call.model, "gpt-4.1");
  const end = (...reasons: (string | null)[]) => checked(fromOpenAI({ ...chat, choices: reasons.map((finish_reason, index) => ({ index, finish_reason })) })).outcome;
  assert.deepEqual([end("tool_calls"), end("length"), end("content_filter"), end("stop", "length"), end("stop", null)], ["success", "incomplete", "refused", "incomplete", "incomplete"]);
  const bare = checked(fromOpenAI({ ...chat, usage: { prompt_tokens: 50, completion_tokens: 5 } }));
  assert.equal(bare.tokens.input, 50);
  assert.equal(bare.tokens.cacheRead, null, "not said is not zero");
  says(bare, /came from the cache/);
});

test("OpenAI streams, whole and cut off", () => {
  const whole = collectOpenAI();
  [{ type: "response.created", response: { id: response.id, model: response.model, service_tier: "auto", status: "in_progress", usage: null } }, { type: "response.output_text.delta", delta: SECRET }, { type: "response.completed", response }].forEach(whole.add);
  assert.deepEqual(checked(whole.result()), fromOpenAI(response));

  const cut = collectOpenAI();
  [{ type: "response.created", response: { id: response.id, model: response.model, status: "in_progress" } }, { type: "response.output_text.delta", delta: SECRET }].forEach(cut.add);
  const part = checked(cut.result());
  assert.deepEqual([part.model, part.providerRequestId, part.outcome, part.tokens.input, part.tokens.output], ["gpt-5.1", response.id, "incomplete", null, null]);

  const base = { id: chat.id, object: "chat.completion.chunk", model: chat.model, service_tier: "default" };
  const chunks = [{ ...base, choices: [{ index: 0, delta: { content: SECRET }, finish_reason: null }], usage: null }, { ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: null }, { ...base, choices: [], usage: chat.usage }];
  const full = collectOpenAI(), short = collectOpenAI();
  chunks.forEach(full.add);
  assert.deepEqual(checked(full.result()), fromOpenAI(chat));
  chunks.slice(0, 2).forEach(short.add);
  const noUsage = checked(short.result());
  assert.deepEqual([noUsage.outcome, noUsage.tokens.input, noUsage.tokens.output], ["success", null, null]);
  says(noUsage, /include_usage/);
  const early = collectOpenAI();
  early.add(chunks[0]);
  assert.equal(checked(early.result()).outcome, "incomplete");
});

const gemini = {
  responseId: "mAitaLmkHPPlz7IPvtfUqQ4", modelVersion: "gemini-2.5-flash",
  candidates: [{ index: 0, content: { role: "model", parts: [{ text: SECRET }] }, finishReason: "STOP", groundingMetadata: { webSearchQueries: [SECRET, "b"] } }],
  usageMetadata: { promptTokenCount: 5000, cachedContentTokenCount: 4000, candidatesTokenCount: 200, thoughtsTokenCount: 300, toolUsePromptTokenCount: 50, totalTokenCount: 5550 },
};
test("Gemini: thoughts are added to the output, tool results to the input, the cache taken out", () => {
  const call = checked(fromGemini(gemini)), u = gemini.usageMetadata;
  assert.deepEqual(call.tokens, { input: 1050, output: 500, cacheRead: 4000, cacheWrite: null, cacheWriteLong: null, reasoning: 300 });
  assert.equal(call.tokens.input! + call.tokens.cacheRead! + call.tokens.output!, u.totalTokenCount);
  assert.deepEqual([call.provider, call.model, call.units?.webSearch, call.outcome], ["google", "gemini-2.5-flash", 2, "success"]);
  const end = (finishReason: string) => checked(fromGemini({ ...gemini, candidates: [{ finishReason }] })).outcome;
  assert.deepEqual(["MAX_TOKENS", "SAFETY", "SPII", "MALFORMED_FUNCTION_CALL", "OTHER"].map(end), ["incomplete", "refused", "refused", "error", "incomplete"]);
  const blocked = checked(fromGemini({ responseId: gemini.responseId, modelVersion: gemini.modelVersion, promptFeedback: { blockReason: "SAFETY" }, usageMetadata: { promptTokenCount: 12, totalTokenCount: 12 } }));
  assert.deepEqual([blocked.outcome, blocked.errorCategory, blocked.tokens.input, blocked.tokens.output], ["refused", "content_filter", 12, null]);
});
test("Gemini stream: the last counts stand", () => {
  const stream = collectGemini(), head = { responseId: gemini.responseId, modelVersion: gemini.modelVersion };
  stream.add({ ...head, candidates: [{ content: { parts: [{ text: SECRET }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4 } });
  assert.equal(checked(stream.result()).outcome, "incomplete");
  stream.add({ ...head, candidates: [{ finishReason: "STOP" }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 9, thoughtsTokenCount: 6 } });
  const call = checked(stream.result());
  assert.deepEqual([call.outcome, call.tokens.output], ["success", 15]);
});

test("inconsistent numbers become unknown, never negative", () => {
  const openai = checked(fromOpenAI({ ...chat, usage: { ...chat.usage, prompt_tokens: 100 } }));
  assert.equal(openai.tokens.input, null);
  says(openai, /more than the whole input/);
  assert.equal(checked(fromGemini({ ...gemini, usageMetadata: { ...gemini.usageMetadata, promptTokenCount: 1 } })).tokens.input, null);
  assert.equal(checked(fromOpenAI({ ...chat, usage: { ...chat.usage, completion_tokens_details: { reasoning_tokens: 9999 } } })).tokens.reasoning, null);
  const split = checked(fromAnthropic({ ...claude, usage: { ...claude.usage, cache_creation: { ephemeral_5m_input_tokens: 1, ephemeral_1h_input_tokens: 1 } } }));
  assert.deepEqual([split.tokens.cacheWrite, split.tokens.cacheWriteLong], [2500, null]);
});

test("the caller's options win, and the version that answered is kept", () => {
  const call = checked(fromOpenAI(response, { model: "my-alias", tier: "batch", regional: false }));
  assert.deepEqual([call.model, call.modelVersion, call.billing], ["my-alias", "gpt-5.1-2025-11-13", { tier: "batch", regional: false }]);
});

test("no input makes an adapter throw", () => {
  const trap = new Proxy({}, { get() { throw new Error(SECRET); }, has() { throw new Error(SECRET); } });
  const strange = [undefined, null, 0, "text", [], {}, { usage: 5, choices: 7 }, { choices: [null] }, { usage: { input_tokens: "12", prompt_tokens: -1 } }, { usage: { input_tokens: 1.5 } }, { id: SECRET, model: SECRET, modelVersion: SECRET, responseId: SECRET }, trap, { usage: trap }, { usageMetadata: trap }];
  for (const read of [fromAnthropic, fromOpenAI, fromGemini]) for (const value of strange) {
    const call = checked(read(value));
    assert.notEqual(call.outcome, "success");
    assert.equal(call.tokens.input, null);
    assert.ok(call.limitations.length);
  }
  for (const collect of [collectAnthropic, collectOpenAI, collectGemini]) { const c = collect(); for (const value of strange) c.add(value); checked(c.result()); }
});

test("other providers", () => {
  const read = defineAdapter("mistral", (r: { model: string; usage: { p: number; c: number } }) => ({ model: r.model, outcome: "success", tokens: { input: r.usage.p, output: r.usage.c } }));
  assert.deepEqual(checked(read({ model: "mistral-large", usage: { p: 3, c: 4 } })).tokens, { input: 3, output: 4, cacheRead: null, cacheWrite: null, cacheWriteLong: null, reasoning: null });
  assert.equal(checked(read(null as never)).outcome, "incomplete");
  assert.equal(checked(fromCustom({ provider: "cohere", model: "command", tokens: { input: 1, output: 1 } })).outcome, "incomplete", "success must be said");
});

test("failures are sorted by status, code and name; the message is never read", () => {
  const kind = (e: unknown) => { const { outcome, errorCategory } = categorize(e); return `${outcome}/${errorCategory}`; };
  class APIUserAbortError extends Error {}
  assert.equal(kind(new APIUserAbortError()), "cancelled/cancelled");
  assert.equal(kind(new DOMException("x", "TimeoutError")), "timeout/timeout");
  assert.equal(kind(new TypeError("fetch failed", { cause: Object.assign(new Error(), { code: "ECONNREFUSED" }) })), "error/network");
  assert.equal(kind({ status: 400, code: "context_length_exceeded" }), "error/context_length");
  assert.deepEqual([400, 401, 403, 429, 500, 503, 529].map((status) => kind({ status })), ["error/invalid_request", "error/authentication", "error/permission", "error/rate_limited", "error/provider_error", "error/overloaded", "error/overloaded"]);
  assert.equal(kind(new Error("rate limit timeout 429")), "error/other");
  assert.equal(kind(undefined), "error/other");
  assert.equal(kind({ get message() { throw new Error("read"); }, status: 401 }), "error/authentication");
});
