import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { AiResponseError, AiUnavailableError, requestTimeoutMs, type CallSize, type Usage } from "@/lib/intelligence/ai/provider";

/**
 * The one Anthropic client (server side only, key from ANTHROPIC_API_KEY) behind thread analysis, email briefs and
 * drafts, website reply drafts, and project planning. Callers run it inside meteredCall, which checks and records the cost.
 */
type Params = Anthropic.MessageCreateParamsNonStreaming;
export type MessagesClient = { messages: { create(params: Params, options?: Anthropic.RequestOptions): PromiseLike<Anthropic.Message> } };
let client: { key: string; timeout: number; anthropic: Anthropic } | null = null;
let override: MessagesClient | null = null;
export function setAnthropicForTests(c: MessagesClient | null) { override = c; }

function getClient(): MessagesClient {
  if (override) return override;
  const key = process.env.ANTHROPIC_API_KEY?.trim(), timeout = requestTimeoutMs();
  if (!key) throw new AiUnavailableError("ANTHROPIC_API_KEY is not set.");
  if (client?.key !== key || client.timeout !== timeout) client = { key, timeout, anthropic: new Anthropic({ apiKey: key, timeout, maxRetries: 2 }) };
  return client.anthropic;
}

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
/** "none" (or anything unknown) omits the parameter, for models without effort. */
export const parseEffort = (raw: string | undefined, fallback: Effort): Effort | null => {
  const v = (raw ?? fallback).trim().toLowerCase();
  return EFFORTS.includes(v) ? (v as Effort) : null;
};

export const usageOf = (m: Anthropic.Message): Usage => ({
  inputTokens: m.usage?.input_tokens ?? 0, outputTokens: m.usage?.output_tokens ?? 0,
  cacheReadTokens: m.usage?.cache_read_input_tokens ?? 0, cacheWriteTokens: m.usage?.cache_creation_input_tokens ?? 0,
});
export const textOf = (m: Anthropic.Message) => m.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
export const sizeOf = (params: Params): CallSize => ({ model: params.model, text: JSON.stringify(params), maxOutputTokens: params.max_tokens });

/** One request. A person waiting for the answer gets a shorter timeout and one retry instead of two; `timeoutMs` (long background work) is tried once. */
export async function send(params: Params, interactive = false, timeoutMs?: number) {
  try { return await getClient().messages.create(params, timeoutMs ? { timeout: timeoutMs, maxRetries: 0 } : interactive ? { timeout: Math.min(requestTimeoutMs(), 60_000), maxRetries: 1 } : undefined); }
  catch (error) {
    // meteredCall records the estimated cost of a call that timed out
    if (error instanceof Anthropic.APIConnectionTimeoutError) Object.assign(error, { mayBeBilled: true });
    throw error;
  }
}

/** Request whose answer is JSON in the shape of `schema`. Frozen instructions first so the prefix caches across threads. */
export function structuredRequest(r: { model: string; maxTokens: number; effort: Effort | null; system: string; user: string; schema: z.ZodType }): Params {
  const { type, schema } = zodOutputFormat(r.schema);
  return {
    model: r.model, max_tokens: r.maxTokens,
    system: [{ type: "text", text: r.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: r.user }],
    output_config: { format: { type, schema }, ...(r.effort ? { effort: r.effort } : {}) },
  };
}

/** Sends a structured request. An answer we can't use still throws with its tokens (`billed`), because they were paid for. */
export async function askStructured<T>(params: Params, schema: z.ZodType<T>, o: { refused: string; cutOff: string; retryCutOff: boolean; interactive?: boolean; timeoutMs?: number }) {
  let response: Anthropic.Message;
  try { response = await send(params, o.interactive, o.timeoutMs); } catch (error) { throw toAiError(error); }
  const billed = { model: response.model, usage: usageOf(response) };
  if (response.stop_reason === "refusal") throw new AiResponseError(o.refused, false, billed);
  if (response.stop_reason === "max_tokens") throw new AiResponseError(o.cutOff, o.retryCutOff, billed);
  let json: unknown;
  try { json = JSON.parse(textOf(response)); } catch { json = undefined; }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new AiResponseError("The model returned output that did not match the schema.", true, billed);
  return { output: parsed.data, ...billed };
}

/** Anthropic's errors as ours. The messages are shown to members, so they never contain the key or the request. */
function toAiError(error: unknown) {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return new AiUnavailableError("Anthropic rejected the API key.");
  if (error instanceof Anthropic.NotFoundError) return new AiUnavailableError("Anthropic doesn't recognise the configured model.");
  if (error instanceof Anthropic.BadRequestError) return new AiResponseError(`Anthropic rejected the request (${error.status}).`, false);
  if (error instanceof Anthropic.RateLimitError) return new AiResponseError("Anthropic is rate-limiting requests. Try again in a minute.", true);
  if (error instanceof Anthropic.APIConnectionTimeoutError) return Object.assign(new AiResponseError("Anthropic took too long to answer. Try again.", true), { mayBeBilled: true });
  if (error instanceof Anthropic.APIConnectionError) return new AiResponseError("Couldn't reach Anthropic. Try again in a moment.", true);
  if (error instanceof Anthropic.APIError) return new AiResponseError(`Anthropic returned an error (${error.status ?? "unknown"}).`, true);
  return error;
}
