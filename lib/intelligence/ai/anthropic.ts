import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { buildUserMessage, SYSTEM_PROMPT, type AnalysisInput } from "@/lib/intelligence/ai/prompt";
import { ThreadAnalysisSchema } from "@/lib/intelligence/ai/schemas";
import { AiResponseError, AiUnavailableError, type IntelligenceProvider, type ProviderResult, type Tier } from "@/lib/intelligence/ai/provider";

/**
 * Claude via the official Anthropic SDK, server side only, API key from ANTHROPIC_API_KEY.
 * No tools are offered to the model; output is constrained with structured outputs and validated with zod.
 * Model ids come from env (ANTHROPIC_FAST_MODEL / ANTHROPIC_REASONING_MODEL), never hardcoded.
 */
type Effort = "low" | "medium" | "high" | "xhigh" | "max";
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const effortFor = (tier: Tier): Effort | null => {
  const raw = (tier === "fast" ? process.env.ANTHROPIC_FAST_EFFORT ?? "low" : process.env.ANTHROPIC_REASONING_EFFORT ?? "high").trim();
  return EFFORTS.includes(raw) ? (raw as Effort) : null; // "none" omits the parameter for models without effort
};

let client: Anthropic | null = null;
function getClient() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new AiUnavailableError("ANTHROPIC_API_KEY is not set.");
  client ??= new Anthropic({ apiKey, timeout: Number(process.env.ANTHROPIC_REQUEST_TIMEOUT_MS) || 120_000, maxRetries: 2 });
  return client;
}

export class AnthropicProvider implements IntelligenceProvider {
  readonly name = "anthropic" as const;

  async analyzeThread(input: AnalysisInput, tier: Tier): Promise<ProviderResult> {
    const model = tier === "fast" ? process.env.ANTHROPIC_FAST_MODEL : process.env.ANTHROPIC_REASONING_MODEL;
    if (!model) throw new AiUnavailableError(`ANTHROPIC_${tier === "fast" ? "FAST" : "REASONING"}_MODEL is not set.`);
    const effort = effortFor(tier);
    try {
      const response = await getClient().messages.parse({
        model,
        max_tokens: 16000,
        // frozen instructions first so the prefix caches across threads
        system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: buildUserMessage(input) }],
        output_config: { format: zodOutputFormat(ThreadAnalysisSchema), ...(effort ? { effort } : {}) },
      });
      if (response.stop_reason === "refusal") throw new AiResponseError("The model declined to analyse this thread.", false);
      if (response.stop_reason === "max_tokens") throw new AiResponseError("The analysis was cut off (max_tokens).", tier === "fast");
      if (!response.parsed_output) throw new AiResponseError("The model returned output that did not match the schema.", true);
      const u = response.usage;
      return {
        output: ThreadAnalysisSchema.parse(response.parsed_output),
        model: response.model,
        usage: { inputTokens: u.input_tokens, outputTokens: u.output_tokens, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0 },
      };
    } catch (error) {
      if (error instanceof AiResponseError || error instanceof AiUnavailableError) throw error;
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) throw new AiUnavailableError("Anthropic rejected the API key.");
      if (error instanceof Anthropic.BadRequestError) throw new AiResponseError(`Anthropic rejected the request (${error.status}).`, false);
      if (error instanceof Anthropic.RateLimitError) throw new AiResponseError("Anthropic rate limit; will retry.", true);
      if (error instanceof Anthropic.APIConnectionTimeoutError || error instanceof Anthropic.APIConnectionError) throw new AiResponseError("Anthropic connection failed; will retry.", true);
      if (error instanceof Anthropic.APIError) throw new AiResponseError(`Anthropic error ${error.status ?? ""}; will retry.`, true);
      throw error;
    }
  }
}
