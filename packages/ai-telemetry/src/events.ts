import { BILLED_UNITS, SCHEMA_VERSION, TOKEN_KEYS, validateEvent, type ActivityEvent, type ErrorCategory, type EventType, type ModelCallEvent, type Rejection, type TelemetryEvent, type Tokens } from "./contract.js";

/** Fields every event may have. `eventId` and `occurredAt` are filled in when left out. */
export type CommonInput = { eventId?: string; occurredAt?: string | Date; workflowId?: string; interactionId?: string; sessionRef?: string; feature?: string; intent?: string };
/** One model call. Without `tokens` the usage is reported as unknown, which is not zero. */
export type ModelCallInput = CommonInput & Pick<ModelCallEvent, "provider" | "model" | "modelVersion" | "providerRequestId" | "units" | "billing" | "reportedCost" | "durationMs" | "outcome" | "errorCategory" | "retryOf">
  & { tokens?: Tokens; /** from an adapter; never sent */ limitations?: string[] };
export type ActivityInput = CommonInput & Pick<ActivityEvent, "durationMs"> & { errorCategory?: ErrorCategory };
export type FeatureInput = ActivityInput & { feature: string };

type Raw = Record<string, unknown>;
const COMMON = ["eventId", "occurredAt", "workflowId", "interactionId", "sessionRef", "feature", "intent", "errorCategory", "durationMs"] as const;
const CALL = ["provider", "model", "modelVersion", "providerRequestId", "outcome", "retryOf"] as const;
const NESTED = { tokens: TOKEN_KEYS, units: BILLED_UNITS, billing: ["tier", "regional"], reportedCost: ["amount", "currency"] } as const;

/** Copies the listed fields and nothing else, so a prompt or answer lying beside them stays behind. */
function pick(source: unknown, keys: readonly string[]): Raw {
  const from = Object(source) as Raw, out: Raw = {};
  for (const key of keys) { const value = from[key]; if (value !== undefined && value !== null) out[key] = value; }
  return out;
}
function known(type: unknown, source: unknown): Raw {
  if (type !== "model.call") return pick(source, COMMON);
  const out = pick(source, [...COMMON, ...CALL]);
  for (const [key, keys] of Object.entries(NESTED)) {
    const value = Object(source)[key];
    if (value !== undefined && value !== null) out[key] = typeof value === "object" ? pick(value, keys) : value;
  }
  return out;
}

export type Checked = { ok: true; event: TelemetryEvent } | { ok: false; rejection: Rejection };
/** Every way of failing, a getter that throws included, becomes an answer with a code. */
function checked(make: () => Raw): Checked {
  try { return validateEvent(make()); } catch { return { ok: false, rejection: { code: "invalid_event" } }; }
}
/** A finished event from what the caller gave. `fill` supplies what is missing. */
export const build = (type: EventType, input: unknown, fill?: unknown): Checked => checked(() => {
  const event: Raw = { ...known(type, fill), ...known(type, input), schemaVersion: SCHEMA_VERSION, type };
  event.eventId ??= crypto.randomUUID();
  event.occurredAt ??= new Date().toISOString();
  if (event.occurredAt instanceof Date) event.occurredAt = event.occurredAt.toISOString();
  if (type === "model.call") event.tokens ??= { input: null, output: null };
  for (const key of ["units", "billing"]) if (event[key] && !Object.keys(event[key]).length) delete event[key];
  return event;
});
/** An event that was prepared earlier, perhaps read back from a database as text. Nothing is filled in: its id must be its own. */
export const recheck = (stored: unknown): Checked => checked(() => {
  const event: unknown = typeof stored === "string" ? JSON.parse(stored) : stored;
  const { schemaVersion, type } = Object(event) as Raw;
  return { ...known(type, event), schemaVersion, type };
});
