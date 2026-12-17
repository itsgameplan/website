/**
 * The telemetry event contract, version 1. Gameplan's server and this SDK both use this file, so they always agree on
 * what an event may contain. It has no dependencies. In words: docs/production-intelligence/EVENT_SCHEMA.md.
 *
 * Every property is on a list, and every text value has a strict pattern without spaces, so there is no field for a prompt
 * or an answer. References (workflow, interaction, session) are the sender's own: don't make them from a name, an email
 * address or a phone number. What looks like one in sessionRef is refused, and Gameplan stores all three scrambled.
 */
export const SCHEMA_VERSION = 1;

export const EVENT_TYPES = ["model.call", "workflow.started", "workflow.completed", "workflow.failed", "human.escalation", "feature.used"] as const;
export type EventType = (typeof EVENT_TYPES)[number];
/** What became of one model call. "success" is the provider's answer, not proof that the user got what they wanted. */
export const OUTCOMES = ["success", "incomplete", "refused", "error", "timeout", "cancelled"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const ERROR_CATEGORIES = ["rate_limited", "overloaded", "authentication", "permission", "invalid_request", "context_length", "content_filter", "timeout", "network", "provider_error", "tool_error", "validation", "cancelled", "other"] as const;
export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];
/** The price list the provider charges this call from. */
export const BILLING_TIERS = ["standard", "batch", "flex", "fast", "priority", /* one this SDK doesn't know: never priced as if it were standard */ "other"] as const;
export type BillingTier = (typeof BILLING_TIERS)[number];
/** Things billed per use, besides tokens. */
export const BILLED_UNITS = ["webSearch", "fileSearch", "codeExecution", "mapsGrounding", "imageGeneration"] as const;
export type BilledUnit = (typeof BILLED_UNITS)[number];

/**
 * Tokens in separate piles: input, cacheRead, cacheWrite and cacheWriteLong never overlap, whatever the provider calls
 * them. Only `reasoning` is part of another pile (output). null = the provider didn't say, which is not zero.
 */
export type Tokens = {
  /** Prompt tokens at the normal price: without anything read from or written to a cache. */
  input: number | null;
  /** Everything written by the model, reasoning included. */
  output: number | null;
  cacheRead?: number | null;
  /** Written to the short-lived cache (Anthropic 5 minutes, OpenAI 30 minutes). */
  cacheWrite?: number | null;
  /** Written to the long-lived cache (Anthropic 1 hour, OpenAI 12 hours). */
  cacheWriteLong?: number | null;
  /** How much of `output` was reasoning. Information only: never charged a second time. */
  reasoning?: number | null;
};
export const TOKEN_KEYS = ["input", "output", "cacheRead", "cacheWrite", "cacheWriteLong", "reasoning"] as const;

type Common = {
  schemaVersion: typeof SCHEMA_VERSION;
  /** Made once per event and kept on every retry: the same id is never counted twice. */
  eventId: string;
  /** When it happened (ISO 8601 with a time zone). */
  occurredAt: string;
  /** One business process, however many model calls it takes. */
  workflowId?: string;
  /** One request by one user, however many model calls it takes. */
  interactionId?: string;
  /** A made-up reference for a session. Never a name, email, phone number or account number. */
  sessionRef?: string;
  feature?: string;
  intent?: string;
};
export type ModelCallEvent = Common & {
  type: "model.call";
  provider: string;
  model: string;
  /** The exact snapshot that answered, when the provider names it. */
  modelVersion?: string;
  /** The provider's id of this answer. The same answer reported under two event ids is counted once. */
  providerRequestId?: string;
  tokens: Tokens;
  units?: Partial<Record<BilledUnit, number>>;
  billing?: { tier?: BillingTier; /** charged the provider's surcharge for a fixed region */ regional?: boolean };
  /** What the provider itself says this call cost, as a decimal number in text: "0.00123". */
  reportedCost?: { amount: string; currency: string };
  durationMs?: number;
  outcome: Outcome;
  errorCategory?: ErrorCategory;
  /** The event id of the failed attempt that this call repeats. */
  retryOf?: string;
};
export type ActivityEvent = Common & { type: Exclude<EventType, "model.call">; errorCategory?: ErrorCategory; durationMs?: number };
export type TelemetryEvent = ModelCallEvent | ActivityEvent;

export const LIMITS = {
  batchEvents: 500,
  bodyBytes: 1_000_000,
  /** Older events are refused: the raw events of that day may already be gone. */
  maxAgeDays: 30,
  maxFutureMs: 5 * 60_000,
  maxTokens: 100_000_000,
  maxUnits: 10_000,
  maxDurationMs: 24 * 3_600_000,
} as const;

const PATTERNS = {
  id: /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/,
  /** the application's own ids: database numbers are fine */
  reference: /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/,
  session: /^[A-Za-z0-9_-]{16,128}$/,
  category: /^[a-z][a-z0-9_]{1,47}$/,
  provider: /^[a-z][a-z0-9_-]{1,39}$/,
  // "@" only before a Vertex snapshot, "/" for gateways
  model: /^(?=.{1,120}$)[A-Za-z0-9][A-Za-z0-9._:/-]*(@[A-Za-z0-9-]{1,30})?$/,
  amount: /^\d{1,6}(\.\d{1,12})?$/,
  currency: /^[A-Z]{3}$/,
  time: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/,
} as const;
/** Real currencies only: made-up ones would each open a column of their own in every total. */
const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));
/** An email address or a phone number, in a field that should hold an identifier. */
const personal = (s: string) => /@[^@]*\.[A-Za-z]{2,}$/.test(s) || /^\+?[\d.:-]{8,20}$/.test(s);
export const isCategory = (value: unknown): value is string => typeof value === "string" && PATTERNS.category.test(value);
export const isProvider = (value: unknown): value is string => typeof value === "string" && PATTERNS.provider.test(value);
export const isModel = (value: unknown): value is string => typeof value === "string" && PATTERNS.model.test(value);

export type RejectionCode = "invalid_event" | "unsupported_version" | "unknown_field" | "missing_field" | "invalid_field" | "looks_personal" | "too_old" | "in_future";
export type Rejection = { code: RejectionCode; field?: string };
/** Checks throw this; validateEvent turns it into an answer. It never carries the offending value. */
class Invalid extends Error { constructor(readonly rejection: Rejection) { super(rejection.code); } }
const refuse = (code: RejectionCode, field?: string): never => { throw new Invalid({ code, ...(field ? { field } : {}) }); };

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const given = (value: unknown) => value !== undefined && value !== null;
const only = (o: Raw, keys: readonly string[], at = "") => { for (const k of Object.keys(o)) if (!keys.includes(k)) refuse("unknown_field", `${at}${/^[A-Za-z0-9_]{1,40}$/.test(k) ? k : "?"}`); };
function text(o: Raw, key: string, pattern: RegExp, required: boolean, at = ""): string | undefined {
  const value = o[key];
  if (!given(value)) return required ? refuse("missing_field", at + key) : undefined;
  if (typeof value !== "string" || !pattern.test(value)) return refuse("invalid_field", at + key);
  return value;
}
/** Text that must not be a person's address or number. */
function identifier(o: Raw, key: string, pattern: RegExp, required = false) { const v = text(o, key, pattern, required); return v !== undefined && personal(v) ? refuse("looks_personal", key) : v; }
/** Event and workflow ids may be plain numbers (databases make them); an email address is refused by the pattern. */
const idText = (o: Raw, key: string, required = false, pattern: RegExp = PATTERNS.id) => text(o, key, pattern, required);
function oneOf<T extends string>(o: Raw, key: string, allowed: readonly T[], required: boolean, at = ""): T | undefined {
  const value = o[key];
  if (!given(value)) return required ? refuse("missing_field", at + key) : undefined;
  return allowed.includes(value as T) ? value as T : refuse("invalid_field", at + key);
}
function whole(o: Raw, key: string, max: number, at = ""): number | null {
  const value = o[key];
  if (!given(value)) return null;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max ? value : refuse("invalid_field", at + key);
}

const COMMON_KEYS = ["schemaVersion", "eventId", "type", "occurredAt", "workflowId", "interactionId", "sessionRef", "feature", "intent"];
const CALL_KEYS = [...COMMON_KEYS, "provider", "model", "modelVersion", "providerRequestId", "tokens", "units", "billing", "reportedCost", "durationMs", "outcome", "errorCategory", "retryOf"];
const ACTIVITY_KEYS = [...COMMON_KEYS, "errorCategory", "durationMs"];
const put = <K extends string, V>(key: K, value: V | undefined | null) => (given(value) ? { [key]: value } : {}) as { [P in K]?: V };

function check(raw: unknown, now: number): TelemetryEvent {
  if (!isObject(raw)) return refuse("invalid_event");
  if (raw.schemaVersion !== SCHEMA_VERSION) refuse(given(raw.schemaVersion) ? "unsupported_version" : "missing_field", "schemaVersion");
  const type = oneOf(raw, "type", EVENT_TYPES, true)!;
  only(raw, type === "model.call" ? CALL_KEYS : ACTIVITY_KEYS);
  const eventId = idText(raw, "eventId", true)!, occurredAt = text(raw, "occurredAt", PATTERNS.time, true)!, at = Date.parse(occurredAt);
  if (Number.isNaN(at)) refuse("invalid_field", "occurredAt");
  if (at < now - LIMITS.maxAgeDays * 86_400_000) refuse("too_old", "occurredAt");
  if (at > now + LIMITS.maxFutureMs) refuse("in_future", "occurredAt");
  const common = {
    schemaVersion: SCHEMA_VERSION as typeof SCHEMA_VERSION, eventId, occurredAt: new Date(at).toISOString(),
    ...put("workflowId", idText(raw, "workflowId", type.startsWith("workflow."), PATTERNS.reference)), ...put("interactionId", idText(raw, "interactionId", false, PATTERNS.reference)),
    ...put("sessionRef", identifier(raw, "sessionRef", PATTERNS.session)),
    ...put("feature", text(raw, "feature", PATTERNS.category, type === "feature.used")), ...put("intent", text(raw, "intent", PATTERNS.category, false)),
  };
  const extra = { ...put("errorCategory", oneOf(raw, "errorCategory", ERROR_CATEGORIES, false)), ...put("durationMs", whole(raw, "durationMs", LIMITS.maxDurationMs)) };
  if (type !== "model.call") return { ...common, type, ...extra };

  const outcome = oneOf(raw, "outcome", OUTCOMES, true)!;
  if (!isObject(raw.tokens)) return refuse(given(raw.tokens) ? "invalid_field" : "missing_field", "tokens");
  only(raw.tokens, TOKEN_KEYS, "tokens.");
  const tokens = Object.fromEntries(TOKEN_KEYS.map((k) => [k, whole(raw.tokens as Raw, k, LIMITS.maxTokens, "tokens.")])) as Required<Tokens>;
  // reasoning is part of output: more of it than output means the sender counted it apart
  if (tokens.reasoning !== null && tokens.output !== null && tokens.reasoning > tokens.output) refuse("invalid_field", "tokens.reasoning");
  let units: ModelCallEvent["units"];
  if (given(raw.units)) {
    if (!isObject(raw.units)) return refuse("invalid_field", "units");
    only(raw.units, BILLED_UNITS, "units.");
    units = Object.assign({}, ...BILLED_UNITS.map((k) => put(k, whole(raw.units as Raw, k, LIMITS.maxUnits, "units."))));
  }
  let billing: ModelCallEvent["billing"];
  if (given(raw.billing)) {
    if (!isObject(raw.billing)) return refuse("invalid_field", "billing");
    only(raw.billing, ["tier", "regional"], "billing.");
    if (given(raw.billing.regional) && typeof raw.billing.regional !== "boolean") refuse("invalid_field", "billing.regional");
    billing = { ...put("tier", oneOf(raw.billing, "tier", BILLING_TIERS, false, "billing.")), ...put("regional", raw.billing.regional as boolean | undefined) };
  }
  let reportedCost: ModelCallEvent["reportedCost"];
  if (given(raw.reportedCost)) {
    if (!isObject(raw.reportedCost)) return refuse("invalid_field", "reportedCost");
    only(raw.reportedCost, ["amount", "currency"], "reportedCost.");
    if (typeof raw.reportedCost.currency === "string" && PATTERNS.currency.test(raw.reportedCost.currency) && !CURRENCIES.has(raw.reportedCost.currency)) refuse("invalid_field", "reportedCost.currency");
    reportedCost = { amount: text(raw.reportedCost, "amount", PATTERNS.amount, true, "reportedCost.")!, currency: text(raw.reportedCost, "currency", PATTERNS.currency, true, "reportedCost.")! };
  }
  return {
    ...common, type, provider: text(raw, "provider", PATTERNS.provider, true)!, model: text(raw, "model", PATTERNS.model, true)!,
    ...put("modelVersion", text(raw, "modelVersion", PATTERNS.model, false)), ...put("providerRequestId", idText(raw, "providerRequestId")),
    tokens, ...put("units", units), ...put("billing", billing), ...put("reportedCost", reportedCost), ...extra, outcome, ...put("retryOf", idText(raw, "retryOf")),
  };
}

/** The event with only the agreed fields, or the reason it is refused. The reason names a field, never its value. */
export function validateEvent(raw: unknown, now: number = Date.now()): { ok: true; event: TelemetryEvent } | { ok: false; rejection: Rejection } {
  try { return { ok: true, event: check(raw, now) }; }
  catch (error) { if (error instanceof Invalid) return { ok: false, rejection: error.rejection }; throw error; }
}

/** Answer of POST /api/telemetry/v1/batch. Events are named by their place in the batch. */
export type BatchResult = {
  accepted: number; duplicates: number; rejected: number;
  results: { index: number; eventId: string | null; status: "accepted" | "duplicate" | "rejected"; code?: RejectionCode; field?: string; warnings?: ("unlisted_feature" | "unlisted_intent")[] }[];
};
