/** Stands in for the AI providers: answers shaped like theirs, with made-up text and known token counts. Costs nothing. */
let n = 0;
const id = (prefix) => `${prefix}_example_${process.pid}_${Date.now().toString(36)}_${++n}`;

export const anthropic = { messages: { create: async ({ model }) => ({
  id: id("msg"), type: "message", role: "assistant", model, stop_reason: "end_turn", content: [{ type: "text", text: "Made-up answer" }],
  usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 4000, cache_creation_input_tokens: 0 },
}) } };

export const openai = { responses: { create: async ({ model }) => ({
  id: id("resp"), object: "response", model, status: "completed", output_text: "Made-up answer",
  // OpenAI counts cached tokens inside input_tokens, and reasoning inside output_tokens
  usage: { input_tokens: 3000, input_tokens_details: { cached_tokens: 1000 }, output_tokens: 500, output_tokens_details: { reasoning_tokens: 300 }, total_tokens: 3500 },
}) } };

/** A provider without an adapter of its own: 100,000 tokens in, 20,000 out. */
export const fixtureAi = { complete: async ({ model }) => ({ id: id("fx"), model, usage: { prompt: 100_000, completion: 20_000 } }) };

/** Fails the first `times` calls, like an overloaded provider. */
export function failing(times) {
  let left = times;
  return async (call) => { if (left-- > 0) throw Object.assign(new Error("Overloaded: text that must never be reported"), { status: 529 }); return call(); };
}
