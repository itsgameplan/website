/**
 * The prices the pricing table starts with, read from the providers' own pages on the date below. Only what a page
 * states is here; a rate it doesn't state is null, which makes a cost "partial" instead of guessed. Prices change by
 * adding a newer row (Settings > AI prices, or a new entry here), never by editing one: recorded costs point at it.
 * USD per million tokens: input, cache read, short cache write, long cache write, output.
 */
export const PRICES_VERIFIED_ON = "2026-12-16";
const START = `${PRICES_VERIFIED_ON}T00:00:00Z`;
const ANTHROPIC = "https://platform.claude.com/docs/en/about-claude/pricing", OPENAI = "https://developers.openai.com/api/docs/pricing", GOOGLE = "https://aistudio.google.com/docs/pricing";

export type Rates = [input: number, cacheRead: number | null, cacheWrite: number | null, cacheWriteLong: number | null, output: number];
export type SeedPrice = { provider: string; model: string; tier: string; inputOver: number; from: string; rates: Rates; regionalPercent: number | null; units: Record<string, number>; source: string };

const half = (r: Rates) => r.map((x) => (x === null ? null : x / 2)) as Rates;
const twice = (r: Rates) => r.map((x) => (x === null ? null : x * 2)) as Rates;

/* Claude: batch is half of everything, caching included; fast mode doubles everything on the four models that have it; inference_geo "us" adds 10% from 4.6 on. */
const claude: [string, Rates, { fast?: boolean; regional?: false; over?: [number, Rates] }?][] = [
  ["claude-fable-5-2", [8, 0.2, 10, 16, 40], { fast: true }], ["claude-mythos-5-2", [8, 0.2, 10, 16, 40], { fast: true }],
  ["claude-fable-5-1", [10, 0.25, 12.5, 20, 50]], ["claude-mythos-5-1", [10, 0.25, 12.5, 20, 50]],
  ["claude-fable-5", [10, 1, 12.5, 20, 50]], ["claude-mythos-5", [10, 1, 12.5, 20, 50]],
  ["claude-opus-5-5", [4, 0.2, 5, 8, 20], { fast: true }], ["claude-opus-5", [5, 0.5, 6.25, 10, 25], { fast: true }],
  ["claude-opus-4-8", [5, 0.5, 6.25, 10, 25]], ["claude-opus-4-7", [5, 0.5, 6.25, 10, 25]], ["claude-opus-4-6", [5, 0.5, 6.25, 10, 25]], ["claude-opus-4-5", [5, 0.5, 6.25, 10, 25], { regional: false }],
  ["claude-sonnet-5-5", [2, 0.1, 2.5, 4, 10]], ["claude-sonnet-5", [2, 0.2, 2.5, 4, 10]], ["claude-sonnet-4-6", [3, 0.3, 3.75, 6, 15]],
  ["claude-haiku-5-5", [0.1, 0.01, 0.125, 0.2, 0.5], { over: [100_000, [0.5, 0.05, 0.625, 1, 2.5]] }], ["claude-haiku-4-5", [1, 0.1, 1.25, 2, 5], { regional: false }],
];

/* OpenAI: above 272,000 input tokens the whole request costs the long rate. The batch table doesn't list cache writes.
   The 10% for a fixed region depends on release dates the page doesn't give, so it stays unknown. */
const LONG = 272_000;
const openai: [string, Rates, Rates | null, batch: [Rates, Rates | null] | null][] = [
  ["gpt-6.3-astra", [8, 0.4, 10, 20, 40], [16, 0.8, 20, 40, 60], [[4, 0.2, null, null, 20], [8, 0.4, null, null, 30]]],
  ["gpt-6.2-sol", [2, 0.1, 2.5, 5, 10], [4, 0.2, 5, 10, 15], [[1, 0.05, null, null, 5], [2, 0.1, null, null, 7.5]]],
  ["gpt-6.1-sol", [2, 0.1, 2.5, 5, 10], [4, 0.2, 5, 10, 15], [[1, 0.05, null, null, 5], [2, 0.1, null, null, 7.5]]],
  ["gpt-6-sol", [2, 0.2, 2.5, 5, 10], [4, 0.4, 5, 10, 15], [[1, 0.1, null, null, 5], [2, 0.2, null, null, 7.5]]],
  ["gpt-6.1-terra", [1, 0.05, 1.25, 2.5, 5], [2, 0.1, 2.5, 5, 7.5], [[0.5, 0.025, null, null, 2.5], [1, 0.05, null, null, 3.75]]],
  ["gpt-6-astra", [10, 1, 12.5, 25, 50], [20, 2, 25, 50, 75], [[5, 0.5, null, null, 25], [10, 1, null, null, 37.5]]],
  ["gpt-6-luna", [0.1, 0.01, 0.125, 0.25, 0.5], [0.2, 0.02, 0.25, 0.5, 0.75], [[0.05, 0.005, null, null, 0.25], [0.1, 0.01, null, null, 0.375]]],
  ["gpt-5.6-sol", [5, 0.5, 6.25, 12.5, 30], [10, 1, 12.5, 25, 45], [[2.5, 0.25, null, null, 15], [5, 0.5, null, null, 22.5]]],
  ["gpt-5.6-terra", [2, 0.2, 2.5, 5, 12], [4, 0.4, 5, 10, 18], [[1, 0.1, null, null, 6], [2, 0.2, null, null, 9]]],
  ["gpt-5.6-luna", [0.2, 0.02, 0.25, 0.5, 1.2], [0.4, 0.04, 0.5, 1, 1.8], [[0.1, 0.01, null, null, 0.6], [0.2, 0.02, null, null, 0.9]]],
  ["gpt-5.5", [5, 0.5, null, null, 30], [10, 1, null, null, 45], [[2.5, 0.25, null, null, 15], [5, 0.5, null, null, 22.5]]],
  ["gpt-5.4", [2.5, 0.25, null, null, 15], [5, 0.5, null, null, 22.5], [[1.25, 0.13, null, null, 7.5], [2.5, 0.25, null, null, 11.25]]],
  ["gpt-5.4-mini", [0.75, 0.075, null, null, 4.5], null, [[0.375, 0.0375, null, null, 2.25], null]],
  ["gpt-5.4-nano", [0.2, 0.02, null, null, 1.25], null, [[0.1, 0.01, null, null, 0.625], null]],
  ["gpt-4.1", [2, 0.5, null, null, 8], null, [[1, null, null, null, 4], null]], ["gpt-4.1-mini", [0.4, 0.1, null, null, 1.6], null, [[0.2, null, null, null, 0.8], null]],
  ["gpt-4o", [2.5, 1.25, null, null, 10], null, [[1.25, null, null, null, 5], null]], ["gpt-4o-mini", [0.15, 0.075, null, null, 0.6], null, [[0.075, null, null, null, 0.3], null]],
];
/** Older models are charged differently for the preview search tool, so their searches stay unpriced. */
const oldSearch = /^gpt-4/;

/* Gemini: output includes thinking; batch and flex cost the same. Grounding has a free monthly share per account, so a single search can't be priced. */
const gemini: [string, Rates, Rates, from?: string][] = [
  ["gemini-4-carbon", [4, 0.2, null, null, 20], [2, 0.1, null, null, 10]], ["gemini-4-neon", [3, 0.15, null, null, 15], [1.5, 0.075, null, null, 7.5]], ["gemini-4-hydrogen", [1.5, 0.075, null, null, 7.5], [0.75, 0.0375, null, null, 3.75]],
  ["gemini-3.8-flash", [0.75, 0.075, null, null, 3.75], [0.375, 0.0375, null, null, 1.875]], ["gemini-3.6-flash", [0.75, 0.075, null, null, 3.75], [0.375, 0.0375, null, null, 1.875]],
  // announced on the page: double from 1 January 2027
  ["gemini-3.8-flash", [1.5, 0.15, null, null, 7.5], [0.75, 0.075, null, null, 3.75], "2027-01-01T00:00:00Z"], ["gemini-3.6-flash", [1.5, 0.15, null, null, 7.5], [0.75, 0.075, null, null, 3.75], "2027-01-01T00:00:00Z"],
  ["gemini-3.5-flash-lite", [0.3, 0.03, null, null, 2.5], [0.15, 0.015, null, null, 1.25]],
];

export const SEED_PRICES: SeedPrice[] = [
  ...claude.flatMap(([model, rates, o = {}]) => {
    const base = { provider: "anthropic", model, from: START, regionalPercent: o.regional === false ? null : 10, units: { webSearch: 0.01 }, source: ANTHROPIC };
    return [
      { ...base, tier: "standard", inputOver: 0, rates }, { ...base, tier: "batch", inputOver: 0, rates: half(rates) },
      ...(o.fast ? [{ ...base, tier: "fast", inputOver: 0, rates: twice(rates) }] : []),
      ...(o.over ? [{ ...base, tier: "standard", inputOver: o.over[0], rates: o.over[1] }, { ...base, tier: "batch", inputOver: o.over[0], rates: half(o.over[1]) }] : []),
    ];
  }),
  ...openai.flatMap(([model, short, long, batch]) => {
    const base = { provider: "openai", model, from: START, regionalPercent: null, units: (oldSearch.test(model) ? {} : { webSearch: 0.01, fileSearch: 0.0025 }) as Record<string, number>, source: OPENAI };
    return [
      { ...base, tier: "standard", inputOver: 0, rates: short }, ...(long ? [{ ...base, tier: "standard", inputOver: LONG, rates: long }] : []),
      ...(batch ? [{ ...base, tier: "batch", inputOver: 0, rates: batch[0] }, ...(batch[1] ? [{ ...base, tier: "batch", inputOver: LONG, rates: batch[1] }] : [])] : []),
    ];
  }),
  ...gemini.flatMap(([model, rates, cheap, from = START]) => {
    const base = { provider: "google", model, from, regionalPercent: null, inputOver: 0, units: {}, source: GOOGLE };
    return [{ ...base, tier: "standard", rates }, { ...base, tier: "batch", rates: cheap }, { ...base, tier: "flex", rates: cheap }];
  }),
];

const micros = (usd: number | null) => (usd === null ? "NULL" : String(Math.round(usd * 1_000_000)));
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
/** Repeatable: a price that is already there is left alone. */
export const SEED_PRICES_SQL = `INSERT INTO ai_model_price(provider,model,billing_tier,input_over,effective_from,currency,input_rate,cache_read_rate,cache_write_rate,cache_write_long_rate,output_rate,unit_rates,regional_percent,source,verified_on) VALUES
${SEED_PRICES.map((p) => `(${q(p.provider)},${q(p.model)},${q(p.tier)},${p.inputOver},${q(p.from)},'USD',${p.rates.map(micros).join(",")},${q(JSON.stringify(Object.fromEntries(Object.entries(p.units).map(([k, v]) => [k, Math.round(v * 1_000_000)]))))}::jsonb,${p.regionalPercent ?? "NULL"},${q(p.source)},${q(PRICES_VERIFIED_ON)})`).join(",\n")}
ON CONFLICT (provider,model,billing_tier,input_over,effective_from) DO NOTHING;`;
