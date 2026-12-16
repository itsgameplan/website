import { adapt, collector, count, ending, list, obj, ordinaryInput, str, type AdapterOptions, type ProviderCall, type StreamCollector } from "./shared.js";

const FILTERED = { outcome: "refused", errorCategory: "content_filter" } as const;
const ENDINGS = {
  STOP: { outcome: "success" }, MAX_TOKENS: { outcome: "incomplete" }, MALFORMED_FUNCTION_CALL: { outcome: "error", errorCategory: "tool_error" },
  SAFETY: FILTERED, RECITATION: FILTERED, BLOCKLIST: FILTERED, PROHIBITED_CONTENT: FILTERED, SPII: FILTERED,
} as const;

const sum = (...parts: (number | null)[]) => (parts.every((n) => n === null) ? null : parts.reduce<number>((total, n) => total + (n ?? 0), 0));
const searches = (candidates: unknown) => list(candidates).reduce<number>((total, c) => total + list(obj(obj(c).groundingMetadata).webSearchQueries).length, 0);

/** Answers that looked something up in Google Maps: billed per use, beside the tokens. */
const maps = (candidates: unknown) => list(candidates).filter((c) => list(obj(obj(c).groundingMetadata).groundingChunks).some((chunk) => obj(chunk).maps)).length;

type Seen = { id?: unknown; model?: unknown; usage?: unknown; reasons: (string | undefined)[]; blocked: boolean; webSearch: number; mapsGrounding: number };

/** Cached tokens are inside Google's prompt count; tool results are beside it, and thoughts are beside the answer. */
function read(seen: Seen, options?: AdapterOptions): ProviderCall {
  return adapt("google", options, (limits) => {
    const usage = obj(seen.usage), prompt = count(usage.promptTokenCount), cacheRead = count(usage.cachedContentTokenCount), reasoning = count(usage.thoughtsTokenCount);
    const own = ordinaryInput(prompt, [cacheRead], limits), answer = count(usage.candidatesTokenCount);
    if (prompt !== null && cacheRead === null) limits.push("The answer doesn't say how much input came from the cache: all is counted as ordinary input.");
    if (answer === null && reasoning !== null) limits.push("The answer has no count of its own tokens: the output is the thoughts alone.");
    // several candidates in one call: the worst ending speaks for the call
    const bad = seen.reasons.find((reason) => reason !== "STOP");
    return {
      model: str(seen.model), providerRequestId: str(seen.id),
      tokens: { input: own === null ? null : sum(own, count(usage.toolUsePromptTokenCount)), output: sum(answer, reasoning), cacheRead, reasoning },
      ...(seen.webSearch || seen.mapsGrounding ? { units: { ...(seen.webSearch ? { webSearch: seen.webSearch } : {}), ...(seen.mapsGrounding ? { mapsGrounding: seen.mapsGrounding } : {}) } } : {}),
      ...(seen.blocked ? FILTERED : ending(seen.reasons.includes(undefined) ? undefined : bad ?? seen.reasons[0], ENDINGS, limits)),
    };
  });
}

/** Reads a generateContent answer of the Gemini API. */
export function fromGemini(response: unknown, options?: AdapterOptions): ProviderCall {
  const stream = collectGemini(options);
  stream.add(response);
  return stream.result();
}

/** Gathers a streamGenerateContent stream. Each chunk may repeat the counts, and the last ones stand. */
export function collectGemini(options?: AdapterOptions): StreamCollector {
  const seen: Omit<Seen, "reasons"> = { blocked: false, webSearch: 0, mapsGrounding: 0 }, reasons = new Map<unknown, string | undefined>();
  return collector((chunk) => {
    seen.id = chunk.responseId ?? seen.id;
    seen.model = chunk.modelVersion ?? seen.model;
    seen.usage = chunk.usageMetadata ?? seen.usage;
    seen.blocked ||= Boolean(obj(chunk.promptFeedback).blockReason);
    seen.webSearch = Math.max(seen.webSearch, searches(chunk.candidates));
    seen.mapsGrounding = Math.max(seen.mapsGrounding, maps(chunk.candidates));
    for (const candidate of list(chunk.candidates).map(obj)) { const index = candidate.index ?? 0; reasons.set(index, str(candidate.finishReason) ?? reasons.get(index)); }
  }, () => read({ ...seen, reasons: [...reasons.values()] }, options));
}
