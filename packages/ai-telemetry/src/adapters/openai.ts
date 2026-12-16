import type { BillingTier } from "../contract.js";
import { categorize } from "../errors.js";
import { adapt, cacheWrites, collector, count, ending, list, merge, obj, ordinaryInput, str, type AdapterOptions, type Found, type ProviderCall, type Raw, type StreamCollector } from "./shared.js";

const TIERS: Record<string, BillingTier> = { default: "standard", flex: "flex", priority: "fast", fast: "fast" };
const FILTERED = { outcome: "refused", errorCategory: "content_filter" } as const;
const INCOMPLETE = { max_output_tokens: { outcome: "incomplete" }, content_filter: FILTERED } as const;
const FINISHED = { stop: { outcome: "success" }, tool_calls: { outcome: "success" }, function_call: { outcome: "success" }, length: { outcome: "incomplete" }, content_filter: FILTERED } as const;

const tierOf = (value: unknown) => { const tier = str(value); return !tier || tier === "auto" ? undefined : Object.hasOwn(TIERS, tier) ? TIERS[tier] : "other"; };

/** Both APIs count cache reads and writes inside the input, and reasoning inside the output. They differ in the names. */
function tokensOf(total: unknown, details: Raw, output: unknown, outputDetails: Raw, limits: string[]): Found["tokens"] {
  const cacheRead = count(details.cached_tokens), written = count(details.cache_write_tokens), split = obj(details.cache_write_tokens_details);
  const [cacheWrite, cacheWriteLong] = cacheWrites(written, count(split.ttl_30m_tokens), count(split.ttl_12h_tokens), limits);
  if (count(total) !== null && cacheRead === null) limits.push("The answer doesn't say how much input came from the cache: all is counted as ordinary input.");
  return { input: ordinaryInput(count(total), written === null ? [cacheRead, cacheWrite, cacheWriteLong] : [cacheRead, written], limits), output: count(output), cacheRead, cacheWrite, cacheWriteLong, reasoning: count(outputDetails.reasoning_tokens) };
}

function fromChat(r: Raw, limits: string[]): Found {
  const usage = obj(r.usage), reasons = list(r.choices).map((choice) => str(obj(choice).finish_reason));
  // several answers in one call: the worst ending speaks for the call
  const reason = ["content_filter", "length"].find((bad) => reasons.includes(bad)) ?? (reasons.includes(undefined) ? undefined : reasons[0]);
  return {
    model: str(r.model), providerRequestId: str(r.id), tier: tierOf(r.service_tier),
    tokens: tokensOf(usage.prompt_tokens, obj(usage.prompt_tokens_details), usage.completion_tokens, obj(usage.completion_tokens_details), limits),
    ...ending(reason, FINISHED, limits),
  };
}

function fromResponses(r: Raw, limits: string[]): Found {
  const usage = obj(r.usage), items = list(r.output).map(obj);
  const webSearch = items.filter((item) => item.type === "web_search_call" && (!item.action || obj(item.action).type === "search")).length;
  const used = (type: string) => items.filter((item) => item.type === type).length;
  const units = Object.fromEntries(Object.entries({ webSearch, fileSearch: used("file_search_call"), codeExecution: used("code_interpreter_call"), imageGeneration: used("image_generation_call") }).filter(([, n]) => n));
  const status = str(r.status);
  const end = status === "completed" ? { outcome: "success" as const }
    : status === "cancelled" ? { outcome: "cancelled" as const, errorCategory: "cancelled" as const }
    : status === "failed" ? { outcome: "error" as const, errorCategory: categorize(r.error, "provider_error").errorCategory }
    : ending(status === "incomplete" ? str(obj(r.incomplete_details).reason) : undefined, INCOMPLETE, limits);
  return {
    model: str(r.model), providerRequestId: str(r.id), tier: tierOf(r.service_tier),
    tokens: tokensOf(usage.input_tokens, obj(usage.input_tokens_details), usage.output_tokens, obj(usage.output_tokens_details), limits),
    ...(Object.keys(units).length ? { units } : {}),
    ...end,
  };
}

/** Reads an answer of the Responses API or of Chat Completions. Both number cached tokens inside the input. */
export function fromOpenAI(response: unknown, options?: AdapterOptions): ProviderCall {
  return adapt("openai", options, (limits) => {
    const r = obj(response);
    return Array.isArray(r.choices) || "prompt_tokens" in obj(r.usage) ? fromChat(r, limits) : fromResponses(r, limits);
  });
}

/** Gathers a stream of either API. Of the answer itself only the ids, the ending and the counts are kept. */
export function collectOpenAI(options?: AdapterOptions): StreamCollector {
  let seen: Raw = {}, usage: unknown, final: ProviderCall | undefined;
  const reasons = new Map<unknown, unknown>();
  return collector((chunk) => {
    const type = str(chunk.type) ?? "";
    if (type.startsWith("response.")) {
      const response = obj(chunk.response);
      if (type === "response.completed" || type === "response.incomplete" || type === "response.failed") final = fromOpenAI(response, options);
      else seen = merge(seen, { id: response.id, model: response.model, service_tier: response.service_tier });
      return;
    }
    if (!Array.isArray(chunk.choices)) return;
    seen = merge(seen, { id: chunk.id, model: chunk.model, service_tier: chunk.service_tier });
    usage = chunk.usage ?? usage;
    for (const choice of chunk.choices.map(obj)) reasons.set(choice.index, choice.finish_reason ?? reasons.get(choice.index));
  }, () => {
    if (final) return final;
    if (!reasons.size && !usage) return fromOpenAI(seen, options);
    const call = fromOpenAI({ ...seen, usage, choices: [...(reasons.size ? reasons.values() : [undefined])].map((finish_reason) => ({ finish_reason })) }, options);
    if (!usage) call.limitations.push("The stream had no usage: set stream_options.include_usage on the request, and read the stream to its end.");
    return call;
  });
}
