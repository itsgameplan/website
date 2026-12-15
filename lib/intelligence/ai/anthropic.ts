import { askStructured, parseEffort, sizeOf, structuredRequest } from "@/lib/intelligence/ai/client";
import { buildUserMessage, SYSTEM_PROMPT, type AnalysisInput } from "@/lib/intelligence/ai/prompt";
import { ThreadAnalysisSchema } from "@/lib/intelligence/ai/schemas";
import { AiUnavailableError, type IntelligenceProvider, type ProviderResult, type Tier } from "@/lib/intelligence/ai/provider";

/**
 * Thread analysis by Claude. No tools are offered to the model; output is constrained with structured outputs and
 * validated with zod. Model ids come from env (ANTHROPIC_FAST_MODEL / ANTHROPIC_REASONING_MODEL), never hardcoded.
 */
function request(input: AnalysisInput, tier: Tier) {
  const model = (tier === "fast" ? process.env.ANTHROPIC_FAST_MODEL : process.env.ANTHROPIC_REASONING_MODEL)?.trim();
  if (!model) throw new AiUnavailableError(`ANTHROPIC_${tier === "fast" ? "FAST" : "REASONING"}_MODEL is not set.`);
  const effort = tier === "fast" ? parseEffort(process.env.ANTHROPIC_FAST_EFFORT, "low") : parseEffort(process.env.ANTHROPIC_REASONING_EFFORT, "high");
  return structuredRequest({ model, maxTokens: 16000, effort, system: SYSTEM_PROMPT, user: buildUserMessage(input), schema: ThreadAnalysisSchema });
}

export class AnthropicProvider implements IntelligenceProvider {
  readonly name = "anthropic" as const;
  size(input: AnalysisInput, tier: Tier) { return sizeOf(request(input, tier)); }
  analyzeThread(input: AnalysisInput, tier: Tier): Promise<ProviderResult> {
    return askStructured(request(input, tier), ThreadAnalysisSchema, { refused: "The model declined to analyse this thread.", cutOff: "The analysis was cut off (max_tokens).", retryCutOff: tier === "fast" });
  }
}
