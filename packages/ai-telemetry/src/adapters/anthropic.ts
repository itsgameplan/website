import { adapt, cacheWrites, collector, count, ending, list, merge, obj, oneOf, str, type AdapterOptions, type ProviderCall, type Raw, type StreamCollector } from "./shared.js";

const ENDINGS = {
  end_turn: { outcome: "success" }, stop_sequence: { outcome: "success" }, tool_use: { outcome: "success" }, pause_turn: { outcome: "success" },
  max_tokens: { outcome: "incomplete" }, model_context_window_exceeded: { outcome: "incomplete", errorCategory: "context_length" },
  refusal: { outcome: "refused" },
} as const;

/** Code that ran on Anthropic's machines is billed by time, which the answer doesn't say: the cost is then known only in part. */
const ranCode = (block: unknown) => { const b = obj(block); return b.type === "server_tool_use" && /code_execution/.test(str(b.name) ?? ""); };

/** The tokens of one usage report: the answer's own, or those of one step inside it. */
function piles(raw: unknown, limits: string[]) {
  const usage = obj(raw), split = obj(usage.cache_creation);
  const [cacheWrite, cacheWriteLong] = cacheWrites(count(usage.cache_creation_input_tokens), count(split.ephemeral_5m_input_tokens), count(split.ephemeral_1h_input_tokens), limits);
  return { input: count(usage.input_tokens), output: count(usage.output_tokens), cacheRead: count(usage.cache_read_input_tokens), cacheWrite, cacheWriteLong };
}
/** Summarising a long conversation on Anthropic's side is billed, but stands beside the answer's own totals. */
const withCompaction = (own: ReturnType<typeof piles>, usage: Raw, limits: string[]) => list(usage.iterations).filter((step) => obj(step).type === "compaction").reduce<typeof own>((sum, step) => {
  const more = piles(step, limits), plus = (a: number | null, b: number | null) => (a === null ? null : a + (b ?? 0)), either = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
  return { input: plus(sum.input, more.input), output: plus(sum.output, more.output), cacheRead: either(sum.cacheRead, more.cacheRead), cacheWrite: either(sum.cacheWrite, more.cacheWrite), cacheWriteLong: either(sum.cacheWriteLong, more.cacheWriteLong) };
}, own);

/** Reads a Message of the Anthropic API. Its input_tokens already leaves out everything that touched the cache. */
export function fromAnthropic(message: unknown, options?: AdapterOptions): ProviderCall {
  return adapt("anthropic", options, (limits) => {
    const m = obj(message), usage = obj(m.usage), tools = obj(usage.server_tool_use);
    const webSearch = count(tools.web_search_requests), codeExecution = list(m.content).filter(ranCode).length;
    return {
      model: str(m.model), providerRequestId: str(m.id),
      tokens: { ...withCompaction(piles(usage, limits), usage, limits), reasoning: count(obj(usage.output_tokens_details).thinking_tokens) },
      ...(webSearch !== null || codeExecution ? { units: { ...(webSearch !== null ? { webSearch } : {}), ...(codeExecution ? { codeExecution } : {}) } } : {}),
      tier: usage.speed === "fast" ? "fast" : oneOf(["standard", "priority", "batch"], usage.service_tier) ?? (str(usage.service_tier) ? "other" : undefined),
      ...(usage.inference_geo === "us" ? { regional: true } : {}),
      ...ending(str(m.stop_reason), ENDINGS, limits),
    };
  });
}

/** Gathers a Messages stream. The counts in message_delta are running totals, so the last one stands. */
export function collectAnthropic(options?: AdapterOptions): StreamCollector {
  const code: unknown[] = [];
  let id: unknown, model: unknown, stopReason: unknown, usage: Raw = {}, counted = false;
  return collector((event) => {
    if (event.type === "message_start") {
      const message = obj(event.message);
      ({ id, model } = message);
      usage = merge(usage, message.usage);
    } else if (event.type === "content_block_start") {
      if (ranCode(event.content_block)) code.push({ type: "server_tool_use", name: "code_execution" });
    } else if (event.type === "message_delta") {
      stopReason = obj(event.delta).stop_reason ?? stopReason;
      counted ||= count(obj(event.usage).output_tokens) !== null;
      usage = merge(usage, event.usage);
    }
    // the count in message_start is only a first token or so: as a total it would be wrong
  }, () => fromAnthropic({ id, model, content: code, stop_reason: stopReason, usage: counted ? usage : { ...usage, output_tokens: null, output_tokens_details: null } }, options));
}
