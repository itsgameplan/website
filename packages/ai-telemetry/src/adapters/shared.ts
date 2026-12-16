import { BILLED_UNITS, BILLING_TIERS, isModel, isProvider, OUTCOMES, ERROR_CATEGORIES, TOKEN_KEYS, type BilledUnit, type BillingTier, type ErrorCategory, type ModelCallEvent, type Outcome, type Tokens } from "../contract.js";

/** The part of a model call that the provider's answer can tell. Spread it into `recordModelCall`. */
export type ProviderCall = {
  provider: string;
  /** "unknown" when neither the answer nor the caller names the model: the usage still counts, but has no price. */
  model: string;
  modelVersion?: string;
  providerRequestId?: string;
  tokens: Required<Tokens>;
  units?: Partial<Record<BilledUnit, number>>;
  billing?: ModelCallEvent["billing"];
  reportedCost?: ModelCallEvent["reportedCost"];
  outcome: Outcome;
  errorCategory?: ErrorCategory;
  /** What the provider didn't say, in plain words. For the developer: it is never sent. */
  limitations: string[];
};
/** What the caller knows better than the answer: the model as requested, the batch price list, a fixed region. */
export type AdapterOptions = { model?: string; tier?: BillingTier; regional?: boolean };
export type Adapter = (response: unknown, options?: AdapterOptions) => ProviderCall;
export type StreamCollector = { add(chunk: unknown): void; result(): ProviderCall };

/** What an adapter found; `finish` checks it and adds the caller's options. */
export type Found = Partial<Omit<ProviderCall, "tokens" | "limitations" | "provider" | "billing">> & { tokens?: Partial<Tokens>; tier?: BillingTier; regional?: boolean };

export type Raw = Record<string, unknown>;
export const obj = (value: unknown): Raw => (value && typeof value === "object" ? value : {}) as Raw;
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const str = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined);
/** A count as the provider gave it; anything else is "not said", which is not zero. */
export const count = (value: unknown): number | null => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null);
export const oneOf = <T extends string>(allowed: readonly T[], value: unknown): T | undefined => (allowed.includes(value as T) ? (value as T) : undefined);
/** The new values over the old ones, except where the new one is empty: stream counts are running totals with gaps. */
export const merge = (old: Raw, next: unknown): Raw => ({ ...old, ...Object.fromEntries(Object.entries(obj(next)).filter(([, v]) => v !== null && v !== undefined)) });

const DATED = /^(.+?)-(\d{8}|\d{4}-\d{2}-\d{2})$/;
const REQUEST_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

/** Ordinary input = total minus what came from or went to the cache, for providers that count those inside the total. */
export function ordinaryInput(total: number | null, inside: (number | null)[], limits: string[]): number | null {
  if (total === null) return null;
  const rest = inside.reduce<number>((left, part) => left - (part ?? 0), total);
  if (rest >= 0) return rest;
  limits.push("The cached tokens are more than the whole input, so the ordinary input is unknown.");
  return null;
}

/** Cache writes as [short-lived, long-lived]. Without a usable split everything goes to the short-lived pile. */
export function cacheWrites(total: number | null, short: number | null, long: number | null, limits: string[]): [number | null, number | null] {
  const split = short !== null || long !== null;
  if (split && (total === null || (short ?? 0) + (long ?? 0) === total)) return [short, long];
  if (total) limits.push(`The answer ${split ? "has a split of cache writes by lifetime that doesn't add up" : "doesn't split cache writes by lifetime"}: all are counted as short-lived.`);
  return [total, null];
}

function finish(provider: string, found: Found, options: AdapterOptions, limits: string[]): ProviderCall {
  const returned = isModel(found.model) ? found.model : undefined, named = isModel(options.model) ? options.model : returned;
  const dated = named ? DATED.exec(named) : null, model = dated?.[1] ?? named ?? "unknown";
  if (!named) limits.push("The answer doesn't name the model.");
  const modelVersion = isModel(found.modelVersion) ? found.modelVersion : returned && returned !== model ? returned : dated ? named : undefined;

  const tokens = Object.fromEntries(TOKEN_KEYS.map((k) => [k, count(found.tokens?.[k])])) as Required<Tokens>;
  if (tokens.input === null) limits.push("The number of input tokens is unknown.");
  if (tokens.output === null) limits.push("The number of output tokens is unknown.");
  if (tokens.reasoning !== null && tokens.output !== null && tokens.reasoning > tokens.output) { tokens.reasoning = null; limits.push("The reasoning tokens are more than the whole output, so they are left out."); }

  const providerRequestId = found.providerRequestId && REQUEST_ID.test(found.providerRequestId) ? found.providerRequestId : undefined;
  if (!providerRequestId) limits.push("The answer has no usable id: the same answer reported under two event ids would count twice.");
  const units = Object.fromEntries(BILLED_UNITS.flatMap((k) => { const n = count(found.units?.[k]); return n === null ? [] : [[k, n]]; }));
  const tier = oneOf(BILLING_TIERS, options.tier) ?? found.tier, regional = typeof options.regional === "boolean" ? options.regional : found.regional;
  if (!tier) limits.push("The answer doesn't say which price list (service tier) applied.");
  const outcome = oneOf(OUTCOMES, found.outcome) ?? "incomplete", errorCategory = oneOf(ERROR_CATEGORIES, found.errorCategory);
  return {
    provider, model, ...(modelVersion ? { modelVersion } : {}), ...(providerRequestId ? { providerRequestId } : {}), tokens,
    ...(Object.keys(units).length ? { units } : {}),
    ...(tier || regional !== undefined ? { billing: { ...(tier ? { tier } : {}), ...(regional !== undefined ? { regional } : {}) } } : {}),
    ...(found.reportedCost ? { reportedCost: { amount: found.reportedCost.amount, currency: found.reportedCost.currency } } : {}),
    outcome, ...(errorCategory ? { errorCategory } : {}), limitations: limits,
  };
}

/** Runs a reader so that nothing it meets (no object, a getter that throws) reaches the host application. */
export function adapt(provider: string, options: AdapterOptions | undefined, read: (limits: string[]) => Found): ProviderCall {
  const name = isProvider(provider) ? provider : "unknown";
  try { const limits: string[] = []; return finish(name, read(limits), options ?? {}, limits); }
  catch { return finish(name, {}, {}, ["The answer could not be read."]); }
}

/** How an answer ended. A reason that isn't on the list is not called a success. */
export function ending(reason: string | undefined, known: Record<string, Pick<Found, "outcome" | "errorCategory">>, limits: string[]): Pick<Found, "outcome" | "errorCategory"> {
  if (reason && Object.hasOwn(known, reason)) return known[reason];
  limits.push(reason ? "The answer ended for a reason this version of the SDK doesn't know." : "The answer doesn't say how it ended: it was probably cut off.");
  return { outcome: "incomplete" };
}

/** A collector whose `add` never throws: a strange chunk is skipped. */
export function collector(take: (chunk: Raw) => void, result: () => ProviderCall): StreamCollector {
  return { add(chunk) { try { take(obj(chunk)); } catch { /* one unreadable chunk must not break the stream */ } }, result };
}

/** An adapter for a provider without one here. `read` picks the numbers; mistakes in it never reach the host application. */
export const defineAdapter = <T = unknown>(provider: string, read: (response: T) => Found) => (response: T, options?: AdapterOptions): ProviderCall =>
  adapt(provider, options, (limits) => { const found = obj(read(response)) as Found; return found.outcome ? found : { ...found, ...ending(undefined, {}, limits) }; });
/** For numbers that the caller already has in hand. */
export const fromCustom = ({ provider, ...found }: Found & { provider: string }, options?: AdapterOptions): ProviderCall => defineAdapter(provider, () => found)(undefined, options);
