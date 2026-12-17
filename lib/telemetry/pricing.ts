import { pool } from "@/lib/db";
import type { ModelCallEvent } from "@/packages/ai-telemetry/src/contract";

/**
 * What a model call cost. Whole numbers only: tokens x rate is exactly pico-units (10^-12) of the currency, so nothing
 * is rounded before amounts are added up. An unknown model, or a rate the provider doesn't publish, never becomes zero
 * or somebody else's price: the basis says what is known.
 *  - REPORTED       the provider stated the cost of this call
 *  - ESTIMATED      every token and unit has a published rate
 *  - PARTIAL        some part has no rate (a web search, a cache write...); the amount is a lower bound
 *  - UNPRICED       no price for this model, billing tier and date
 *  - NOT_BILLED     the provider refused the call before it did any work, so there is nothing to pay
 *  - MISSING_USAGE  the provider's answer didn't say how many tokens were used
 */
export type CostBasis = "REPORTED" | "ESTIMATED" | "PARTIAL" | "UNPRICED" | "NOT_BILLED" | "MISSING_USAGE";
export type Cost = { basis: CostBasis; pico: bigint | null; currency: string | null; priceId: string | null };
export type Price = {
  id: string; provider: string; model: string; tier: string; inputOver: number; from: number; to: number | null; currency: string;
  input: bigint; output: bigint; cacheRead: bigint | null; cacheWrite: bigint | null; cacheWriteLong: bigint | null; units: Record<string, number>; regionalPercent: number | null;
};
export type PriceBook = { prices: Map<string, Price[]>; loadedAt: string };
const PICO = BigInt("1000000000000");

const key = (provider: string, model: string, tier: string) => `${provider}\n${model.toLowerCase()}\n${tier}`;
export function priceBook(prices: Price[], loadedAt = new Date().toISOString()): PriceBook {
  const map = new Map<string, Price[]>();
  for (const p of prices) { const k = key(p.provider, p.model, p.tier); map.set(k, [...(map.get(k) ?? []), p]); }
  return { prices: map, loadedAt };
}

/** "0.00123" as pico-units, without passing through a float. */
export function decimalToPico(amount: string): bigint {
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * PICO + BigInt(fraction.padEnd(12, "0").slice(0, 12));
}

type Call = Pick<ModelCallEvent, "provider" | "model" | "modelVersion" | "tokens" | "units" | "billing" | "reportedCost"> & Partial<Pick<ModelCallEvent, "outcome" | "errorCategory">>;
/** Refused at the door. A timeout or a broken connection is not here: the provider may have answered, and charge for it. */
const AT_THE_DOOR = ["rate_limited", "overloaded", "authentication", "permission", "invalid_request", "context_length"];

/**
 * The row that applied at that moment: for every step of prompt size the newest price that had started, then the step for
 * a prompt of this size. So a new base price leaves the price for long prompts as it was, and the other way round.
 */
function findPrice(book: PriceBook, call: Call, at: number, prompt: number): Price | null {
  const tier = call.billing?.tier ?? "standard";
  // what answered counts more than what was asked for. A snapshot can have its own price; else its name without the date
  const undated = (name: string | undefined) => name?.replace(/[-@](\d{8}|\d{4}-\d{2}-\d{2})$/, "");
  for (const name of [call.modelVersion, undated(call.modelVersion), call.model, undated(call.model)]) {
    const rows = name ? (book.prices.get(key(call.provider, name, tier)) ?? []).filter((p) => p.from <= at) : [];
    const row = rows.filter((p) => p.inputOver === 0 || prompt > p.inputOver).sort((a, b) => b.inputOver - a.inputOver || b.from - a.from)[0];
    if (row && (row.to === null || row.to > at)) return row;
  }
  return null;
}

export function priceCall(book: PriceBook, call: Call, occurredAt: string | number | Date): Cost {
  if (call.reportedCost) return { basis: "REPORTED", pico: decimalToPico(call.reportedCost.amount), currency: call.reportedCost.currency, priceId: null };
  const t = call.tokens;
  if (t.input === null && t.output === null && call.outcome === "error" && AT_THE_DOOR.includes(call.errorCategory ?? "")) return { basis: "NOT_BILLED", pico: null, currency: null, priceId: null };
  if (t.input === null || t.output === null) return { basis: "MISSING_USAGE", pico: null, currency: null, priceId: null };
  const prompt = t.input + (t.cacheRead ?? 0) + (t.cacheWrite ?? 0) + (t.cacheWriteLong ?? 0);
  const price = findPrice(book, call, new Date(occurredAt).getTime(), prompt);
  if (!price) return { basis: "UNPRICED", pico: null, currency: null, priceId: null };
  let partial = false, pico = BigInt(0);
  // reasoning is left out on purpose: it is already inside output
  for (const [count, rate] of [[t.input, price.input], [t.cacheRead, price.cacheRead], [t.cacheWrite, price.cacheWrite], [t.cacheWriteLong, price.cacheWriteLong], [t.output, price.output]] as const) {
    if (!count) continue;
    if (rate === null) partial = true; else pico += BigInt(count) * rate;
  }
  if (call.billing?.regional) { if (price.regionalPercent === null) partial = true; else pico = (pico * BigInt(100 + price.regionalPercent) + BigInt(50)) / BigInt(100); }
  // a rate per use is in millionths of the currency: a million pico
  for (const [unit, count] of Object.entries(call.units ?? {})) if (count) { if (price.units[unit] === undefined) partial = true; else pico += BigInt(count) * BigInt(price.units[unit]) * BigInt(1_000_000); }
  return { basis: partial ? "PARTIAL" : "ESTIMATED", pico, currency: price.currency, priceId: price.id };
}

let cached: { book: PriceBook; until: number } | null = null;
export const forgetPrices = () => { cached = null; };
/** All prices, kept for a minute. A call that found no price in a copy that was just out of date is priced by the worker. */
export async function loadPrices(fresh = false): Promise<PriceBook> {
  if (!fresh && cached && cached.until > Date.now()) return cached.book;
  const loadedAt = new Date((await pool.query<{ now: string | Date }>(`SELECT clock_timestamp() AS now`)).rows[0].now).toISOString();
  const { rows } = await pool.query(`SELECT id::text, provider, model, billing_tier, input_over::text, effective_from, effective_to, currency, input_rate::text, output_rate::text, cache_read_rate::text, cache_write_rate::text, cache_write_long_rate::text, unit_rates, regional_percent FROM ai_model_price`);
  const big = (v: unknown) => (v === null ? null : BigInt(String(v)));
  const book = priceBook(rows.map((r) => ({
    id: r.id, provider: r.provider, model: r.model, tier: r.billing_tier, inputOver: Number(r.input_over), from: new Date(r.effective_from).getTime(), to: r.effective_to ? new Date(r.effective_to).getTime() : null, currency: r.currency,
    input: BigInt(r.input_rate), output: BigInt(r.output_rate), cacheRead: big(r.cache_read_rate), cacheWrite: big(r.cache_write_rate), cacheWriteLong: big(r.cache_write_long_rate),
    units: r.unit_rates, regionalPercent: r.regional_percent,
  })), loadedAt);
  cached = { book, until: Date.now() + 60_000 };
  return book;
}
