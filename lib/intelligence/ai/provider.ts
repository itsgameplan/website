import { pool } from "@/lib/db";
import type { AnalysisInput } from "@/lib/intelligence/ai/prompt";
import type { ThreadAnalysis } from "@/lib/intelligence/ai/schemas";
import { intelligenceFlags } from "@/lib/intelligence/flags";

/**
 * Provider abstraction. "anthropic" calls the Claude API through the official SDK; "mock" is a deterministic
 * rules engine used in tests, local development and the first rollout stage. Analysis code never knows which.
 */
export type Tier = "fast" | "reasoning";
export type Usage = { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
export type ProviderResult = { output: ThreadAnalysis; model: string; usage: Usage };
export interface IntelligenceProvider {
  readonly name: "anthropic" | "mock";
  analyzeThread(input: AnalysisInput, tier: Tier): Promise<ProviderResult>;
}

export class AiUnavailableError extends Error { retryable = false; }
export class BudgetExceededError extends Error { retryable = false; constructor(public scope: "daily" | "monthly") { super(`AI ${scope} budget reached.`); } }
export class AiResponseError extends Error { constructor(message: string, public retryable: boolean) { super(message); } }

let override: IntelligenceProvider | null = null;
export function setProviderForTests(p: IntelligenceProvider | null) { override = p; }

export async function getProvider(): Promise<IntelligenceProvider> {
  if (override) return override;
  const flags = intelligenceFlags();
  if (!flags.claude) throw new AiUnavailableError("Claude intelligence is not enabled or not configured.");
  if (flags.mockAi) return new (await import("@/lib/intelligence/ai/mock")).MockProvider();
  return new (await import("@/lib/intelligence/ai/anthropic")).AnthropicProvider();
}

/* ───────────── cost ───────────── */

/** USD per million tokens [input, output]. Override per model with ANTHROPIC_PRICE_<MODEL_ID_UPPER_SNAKE>="in,out". */
const PRICES: Record<string, [number, number]> = {
  "claude-haiku-5-5": [0.1, 0.5], "claude-sonnet-5-5": [2, 10], "claude-sonnet-5": [2, 10], "claude-opus-5-5": [4, 20],
  "claude-opus-5": [5, 25], "claude-haiku-4-5": [1, 5], "claude-sonnet-4-6": [3, 15], "claude-opus-4-8": [5, 25], mock: [0, 0],
};
export function costMicros(model: string, u: Usage) {
  const env = process.env[`ANTHROPIC_PRICE_${model.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`];
  const [inP, outP] = env && /^\d+(\.\d+)?,\d+(\.\d+)?$/.test(env) ? (env.split(",").map(Number) as [number, number]) : PRICES[model] ?? [5, 25];
  // cache reads bill at ~0.1x input, cache writes at ~1.25x input
  const usd = (u.inputTokens * inP + u.cacheReadTokens * inP * 0.1 + u.cacheWriteTokens * inP * 1.25 + u.outputTokens * outP) / 1_000_000;
  return Math.ceil(usd * 1_000_000);
}

export async function assertBudget() {
  const daily = Number(process.env.ANTHROPIC_DAILY_BUDGET_USD || 5), monthly = Number(process.env.ANTHROPIC_MONTHLY_BUDGET_USD || 100);
  const { rows } = await pool.query<{ day: string; month: string }>(
    `SELECT COALESCE(sum(cost_usd_micros) FILTER (WHERE created_at >= date_trunc('day', now())),0)::text AS day,
            COALESCE(sum(cost_usd_micros) FILTER (WHERE created_at >= date_trunc('month', now())),0)::text AS month FROM ai_usage_record WHERE created_at >= date_trunc('month', now())`);
  if (Number(rows[0].day) >= daily * 1_000_000) throw new BudgetExceededError("daily");
  if (Number(rows[0].month) >= monthly * 1_000_000) throw new BudgetExceededError("monthly");
}

export async function recordUsage(r: { projectId: string | null; userId: string | null; analysisId: string | null; provider: string; model: string; purpose: string; usage: Usage }) {
  const cost = costMicros(r.model, r.usage);
  await pool.query(`INSERT INTO ai_usage_record(project_id,user_id,analysis_id,provider,model,purpose,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,cost_usd_micros) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [r.projectId, r.userId, r.analysisId, r.provider, r.model.slice(0, 100), r.purpose, r.usage.inputTokens, r.usage.outputTokens, r.usage.cacheReadTokens, r.usage.cacheWriteTokens, cost]);
  return cost;
}

/* ───────────── concurrency ───────────── */

let active = 0;
const waiting: (() => void)[] = [];
export async function withConcurrency<T>(fn: () => Promise<T>): Promise<T> {
  const max = Math.max(1, Number(process.env.ANTHROPIC_MAX_CONCURRENT_REQUESTS) || 2);
  if (active >= max) await new Promise<void>((resolve) => waiting.push(resolve));
  active++;
  try { return await fn(); } finally { active--; waiting.shift()?.(); }
}
