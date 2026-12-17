import { pool } from "@/lib/db";
import type { AnalysisInput } from "@/lib/intelligence/ai/prompt";
import type { ThreadAnalysis } from "@/lib/intelligence/ai/schemas";
import { intelligenceFlags } from "@/lib/intelligence/flags";

/**
 * Provider abstraction. "anthropic" calls the Claude API through the official SDK; "mock" is a deterministic
 * rules engine used in tests, local development and the first rollout stage. Analysis code never knows which.
 * Every call to a model, from any feature, goes through meteredCall below.
 */
export type Tier = "fast" | "reasoning";
export type Usage = { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
export type ProviderResult = { output: ThreadAnalysis; model: string; usage: Usage };
export interface IntelligenceProvider {
  readonly name: "anthropic" | "mock";
  /** the request analyzeThread would send, for the budget estimate */
  size(input: AnalysisInput, tier: Tier): CallSize;
  analyzeThread(input: AnalysisInput, tier: Tier): Promise<ProviderResult>;
}

/** Model and tokens of an answer. An error carries it as `billed` when Claude answered but the answer was unusable. */
export type Billed = { model: string; usage: Usage };

export class AiUnavailableError extends Error { name = "AiUnavailableError"; retryable = false; }
/** `temporary`: the rest of the budget is only held by calls in progress, so trying again in a few minutes can work. */
export class BudgetExceededError extends Error {
  name = "BudgetExceededError"; retryable = false;
  constructor(public scope: "daily" | "monthly", public temporary = false) {
    super(temporary ? `The rest of the ${scope} AI budget is held by AI requests in progress. Try again in a few minutes.`
      : `The ${scope} AI budget is used up, or too little is left for this request.`);
  }
}
export class AiResponseError extends Error { name = "AiResponseError"; constructor(message: string, public retryable: boolean, public billed?: Billed) { super(message); } }
/** The same request is already running (second click, second tab, the worker). */
export class AiBusyError extends Error { name = "AiBusyError"; retryable = true; constructor(message = "The AI is already working on this. Try again in a moment.") { super(message); } }
/** Costs can't be recorded, so no call is made. */
export class AiAccountingError extends Error {
  name = "AiAccountingError"; retryable = true;
  constructor() { super("AI usage can't be recorded because the database is missing a table. Run npm run db:migrate, then try again."); }
}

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
  "claude-haiku-5-5": [0.1, 0.5], "claude-haiku-4-5": [1, 5],
  "claude-sonnet-5-5": [2, 10], "claude-sonnet-5": [2, 10], "claude-sonnet-4-6": [3, 15],
  "claude-opus-5-5": [4, 20], "claude-opus-5": [5, 25], "claude-opus-4-8": [5, 25],
  mock: [0, 0], "mock-fast": [0, 0], "mock-reasoning": [0, 0],
};
/** Dearer rates once a prompt passes a number of tokens, cached ones included: [tokens, input, output]. */
const LONG_PROMPT: Record<string, [number, number, number]> = { "claude-haiku-5-5": [100_000, 0.5, 2.5] };
/** A model without a known price is charged at the highest known rate, never as free, and is named in the health view. */
const UNKNOWN_PRICE: [number, number] = [10, 50];

const envPrice = (model: string): [number, number] | null => {
  const env = process.env[`ANTHROPIC_PRICE_${model.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`]?.trim();
  return env && /^\d+(\.\d+)?,\d+(\.\d+)?$/.test(env) ? (env.split(",").map(Number) as [number, number]) : null;
};
/** Price of a model id; "claude-x-20260101" and "claude-x-latest" share the price of "claude-x". */
export function priceOf(model: string, promptTokens = 0): { input: number; output: number; known: boolean } {
  const id = model.trim().toLowerCase(), base = id.replace(/-(\d{8}|latest)$/, "");
  const long = LONG_PROMPT[base];
  const p = envPrice(id) ?? envPrice(base) ?? (long && promptTokens > long[0] ? [long[1], long[2]] : PRICES[id] ?? PRICES[base]);
  return { input: (p ?? UNKNOWN_PRICE)[0], output: (p ?? UNKNOWN_PRICE)[1], known: Boolean(p) };
}
export function costMicros(model: string, u: Usage) {
  const p = priceOf(model, u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens);
  // cache reads bill at ~0.1x input, cache writes at ~1.25x input; USD per million tokens = micro-dollars per token
  return Math.ceil(u.inputTokens * p.input + u.cacheReadTokens * p.input * 0.1 + u.cacheWriteTokens * p.input * 1.25 + u.outputTokens * p.output);
}

/** What a call is about to send: the whole request as text, and the most the model may write. */
export type CallSize = { model: string; text: string; maxOutputTokens: number };
/** Upper estimate: 3 bytes per token (real text is nearer 4), all of it written to the cache, all output tokens used. */
export function estimateMicros(size: CallSize) {
  const p = priceOf(size.model, estimatedInput(size));
  return Math.ceil(estimatedInput(size) * p.input * 1.25 + size.maxOutputTokens * p.output);
}
const estimatedInput = (size: CallSize) => Math.ceil(Buffer.byteLength(size.text, "utf8") / 3) + 500;
const estimatedUsage = (size: CallSize): Usage => ({ inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: estimatedInput(size), outputTokens: size.maxOutputTokens });

/* ───────────── budget ───────────── */

/** A budget in USD. Unset or unreadable values use the default (never "no limit"); 0 stops all calls. */
const usdSetting = (name: string, fallback: number) => {
  const raw = process.env[name]?.trim();
  const n = raw ? Number(raw) : fallback;
  return Number.isFinite(n) ? Math.max(0, n) : fallback;
};
export const budgets = () => ({ daily: usdSetting("ANTHROPIC_DAILY_BUDGET_USD", 5), monthly: usdSetting("ANTHROPIC_MONTHLY_BUDGET_USD", 100) });

export const requestTimeoutMs = () => { const n = Number(process.env.ANTHROPIC_REQUEST_TIMEOUT_MS); return Number.isFinite(n) && n > 0 ? n : 120_000; };
/** A reservation outlives the slowest call (three attempts plus waits); after a crash it frees itself. */
const reservationMs = () => Math.max(10 * 60_000, requestTimeoutMs() * 3 + 3 * 60_000);
/** Advisory lock shared by every process that reserves budget. */
const BUDGET_LOCK = 740_072;

/** undefined table / column: the migration has not run */
const accounting = (error: unknown) => (["42P01", "42703"].includes(String((error as { code?: unknown } | null)?.code)) ? new AiAccountingError() : error);

/**
 * Sets the estimated cost aside, or refuses. The lock makes check-and-reserve one step across all processes, so
 * parallel calls cannot all see the same free budget: spent + reserved + this estimate never exceeds a limit.
 */
async function reserve(size: CallSize, purpose: string, requestKey: string | null): Promise<string> {
  const limit = budgets(), amount = estimateMicros(size);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock($1)`, [BUDGET_LOCK]);
    await client.query(`DELETE FROM ai_budget_reservation WHERE expires_at <= now()`);
    if (requestKey && (await client.query(`SELECT 1 FROM ai_budget_reservation WHERE request_key=$1`, [requestKey])).rowCount) throw new AiBusyError();
    const { rows } = await client.query<{ day: string; month: string; reserved: string }>(
      `SELECT COALESCE(sum(cost_usd_micros) FILTER (WHERE created_at >= date_trunc('day', now())),0)::text AS day, COALESCE(sum(cost_usd_micros),0)::text AS month,
              (SELECT COALESCE(sum(amount_usd_micros),0)::text FROM ai_budget_reservation) AS reserved FROM ai_usage_record WHERE created_at >= date_trunc('month', now())`);
    const held = Number(rows[0].reserved);
    // the month first: when both are used up, tomorrow doesn't help
    for (const [scope, spent, usd] of [["monthly", Number(rows[0].month), limit.monthly], ["daily", Number(rows[0].day), limit.daily]] as const) {
      const max = usd * 1_000_000;
      // refused only because other calls hold the rest: that frees up in minutes
      if (spent >= max || spent + held + amount > max) throw new BudgetExceededError(scope, spent < max && spent + amount <= max);
    }
    const r = await client.query<{ id: string }>(`INSERT INTO ai_budget_reservation(request_key,purpose,model,amount_usd_micros,expires_at) VALUES($1,$2,$3,$4, now() + ($5 || ' milliseconds')::interval) RETURNING id`,
      [requestKey, purpose, size.model.slice(0, 100), amount, String(reservationMs())]);
    await client.query("COMMIT");
    return String(r.rows[0].id);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw accounting(error);
  } finally { client.release(); }
}

/** Swaps the reservation for the real cost in one statement, so the total never dips or counts twice. */
async function settle(reservationId: string, r: CallMeta, { model, usage }: Billed, durationMs: number) {
  const insert = (projectId: string | null, userId: string | null, analysisId: string | null) => pool.query(
    `WITH done AS (DELETE FROM ai_budget_reservation WHERE id=$12)
     INSERT INTO ai_usage_record(project_id,user_id,analysis_id,provider,model,purpose,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,cost_usd_micros,duration_ms) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$13)`,
    [projectId, userId, analysisId, r.provider, model.slice(0, 100), r.purpose, usage.inputTokens, usage.outputTokens, usage.cacheReadTokens, usage.cacheWriteTokens, costMicros(model, usage), reservationId, durationMs]);
  try { await insert(r.projectId, r.userId, r.analysisId); }
  catch (error) {
    // the project, member or analysis was deleted during the call: the money is spent all the same
    if ((error as { code?: string }).code !== "23503") throw accounting(error);
    await insert(null, null, null);
  }
}

/** A failed call gives its reservation back. If even that fails, the reservation expires by itself. */
async function release(reservationId: string) {
  await pool.query(`DELETE FROM ai_budget_reservation WHERE id=$1`, [reservationId])
    .catch((error) => console.error("[intelligence] budget reservation not released; it will expire", error instanceof Error ? error.name : "error"));
}

export type CallMeta = {
  projectId: string | null; userId: string | null; analysisId: string | null; provider: string; purpose: string;
  /** one call at a time per key, across processes: a double click or a second tab gets AiBusyError instead of paying twice */
  requestKey?: string;
  /** interactive calls have their own slots, so background analysis never keeps a person waiting */
  lane?: Lane;
};

/** The only way to call a model: waits for a slot, reserves budget, calls, then records what it really cost. */
export async function meteredCall<T extends Billed>(meta: CallMeta, size: CallSize, call: () => Promise<T>): Promise<T> {
  return withConcurrency(async () => {
    const reservation = await reserve(size, meta.purpose, meta.requestKey ?? null);
    // an answer under a name we have no price for costs what the requested model costs
    const started = Date.now();
    const record = ({ model, usage }: Billed) => settle(reservation, meta, { usage, model: priceOf(model).known || !priceOf(size.model).known ? model : size.model }, Date.now() - started);
    let result: T;
    try { result = await call(); }
    catch (error) {
      const billed = (error as { billed?: Billed } | null)?.billed;
      // no answer in time: Claude may have done the work and billed it, so the estimate is recorded rather than nothing
      const unknown = (error as { mayBeBilled?: boolean } | null)?.mayBeBilled ? { model: size.model, usage: estimatedUsage(size) } : null;
      await (billed ?? unknown ? record((billed ?? unknown)!) : release(reservation));
      throw error;
    }
    await record(result);
    return result;
  }, meta.lane);
}

/* ───────────── concurrency ───────────── */

export type Lane = "background" | "interactive";
const lanes: Record<Lane, { active: number; waiting: (() => void)[] }> = { background: { active: 0, waiting: [] }, interactive: { active: 0, waiting: [] } };
/** At most ANTHROPIC_MAX_CONCURRENT_REQUESTS calls per lane in this process. A finished call hands its slot to the next in line. */
export async function withConcurrency<T>(fn: () => Promise<T>, name: Lane = "background"): Promise<T> {
  const max = Math.max(1, Number(process.env.ANTHROPIC_MAX_CONCURRENT_REQUESTS) || 2), lane = lanes[name];
  if (lane.active >= max) await new Promise<void>((resolve) => lane.waiting.push(resolve));
  else lane.active++;
  try { return await fn(); } finally { const next = lane.waiting.shift(); if (next) next(); else lane.active--; }
}
