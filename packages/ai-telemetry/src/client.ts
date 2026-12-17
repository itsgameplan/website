import { LIMITS, type ErrorCategory, type EventType, type TelemetryEvent } from "./contract.js";
import { createDelivery, type Verdict } from "./delivery.js";
import { categorize } from "./errors.js";
import { build, recheck, type ActivityInput, type Checked, type CommonInput, type FeatureInput, type ModelCallInput } from "./events.js";

/** Something went wrong inside the SDK. Holds codes and field names, never the key or what an event contained. */
export type TelemetryProblem = { code: string; message: string; field?: string; /** how many events it concerns */ count?: number };
export type TelemetryOptions = {
  /** Base address, e.g. https://host/api/telemetry/v1. https only, except on this machine. */
  endpoint?: string;
  apiKey?: string;
  /** "immediate" (default): record* resolves after delivery. "buffered": at once, and events go out in groups. */
  delivery?: "immediate" | "buffered";
  /** For one try. */
  timeoutMs?: number;
  maxRetries?: number;
  /** For one delivery with all its retries. */
  deadlineMs?: number;
  /** Buffered: send as soon as this many events wait. */
  flushAt?: number;
  /** Buffered: also send this long after an event. A convenience: the timer doesn't keep the process alive. */
  flushIntervalMs?: number;
  /** Most events kept in memory. The oldest go first. */
  maxQueue?: number;
  /** How long Gameplan is left alone after repeated failure. */
  pauseMs?: number;
  onError?: (problem: TelemetryProblem) => unknown;
  /** Takes over events that couldn't be delivered, e.g. into a table of your own. The SDK then forgets them. */
  onUndelivered?: (events: TelemetryEvent[]) => unknown;
  fetch?: typeof fetch;
};
/**
 * "queued": waiting in this process. "failed": not delivered; `code` says why, and the event waits for the next
 * delivery (or went to onUndelivered). "rejected": the event itself is wrong and is dropped.
 */
export type RecordResult = { status: "accepted" | "duplicate" | "rejected" | "queued" | "failed" | "disabled"; code?: string };
/** accepted, duplicate and rejected are final: an outbox can delete those. Keep failed (also an event from a clock that is ahead: in_future) and disabled. */
export type SendResult = { eventId: string | null; status: "accepted" | "duplicate" | "rejected" | "failed" | "disabled"; code?: string };
export type ObserveMeta = CommonInput & Pick<ModelCallInput, "provider" | "model" | "billing" | "retryOf"> & {
  /** Gets the delivery, so that the answer needn't wait for it: `(delivery) => after(() => delivery)` in Next.js. */
  waitUntil?: (delivery: Promise<unknown>) => unknown;
};
type Observe = <T>(meta: ObserveMeta, call: () => T | PromiseLike<T>, adapter: (result: T) => Partial<ModelCallInput>) => Promise<T>;
export type WorkflowInput = Pick<CommonInput, "workflowId" | "interactionId" | "sessionRef" | "feature" | "intent">;
export type Workflow = {
  id: string;
  started(): Promise<RecordResult>;
  completed(): Promise<RecordResult>;
  failed(errorCategory?: ErrorCategory): Promise<RecordResult>;
  escalate(): Promise<RecordResult>;
  recordModelCall(input: ModelCallInput): Promise<RecordResult>;
  observeModelCall: Observe;
};
export type GameplanTelemetry = {
  readonly enabled: boolean;
  recordModelCall(input: ModelCallInput): Promise<RecordResult>;
  trackFeature(input: FeatureInput): Promise<RecordResult>;
  escalate(input?: ActivityInput): Promise<RecordResult>;
  workflow(input?: WorkflowInput): Workflow;
  /** Runs the call, reports it, and returns or throws exactly what the call did. */
  observeModelCall: Observe;
  /** A finished event that is not sent: store it, and give it to `send` later. null = invalid (see onError). */
  prepare(type: EventType, input: ActivityInput | ModelCallInput): TelemetryEvent | null;
  prepareModelCall(input: ModelCallInput): TelemetryEvent | null;
  /** Delivers prepared events. Keeps nothing: whatever failed is still yours. */
  send(events: readonly unknown[]): Promise<SendResult[]>;
  /** Sends what waits, also during a pause. `remaining` = events still waiting in this process. */
  flush(): Promise<{ remaining: number }>;
  /** flush, and from then on every event is sent at once. */
  shutdown(): Promise<{ remaining: number }>;
};

/** Immediate mode: events that come while this many requests are under way go together in the next one. */
const IN_FLIGHT = 4;
/** A full queue is reported at most this often, with the number lost since. */
const QUIET_MS = 10_000;
const LOCAL = ["localhost", "127.0.0.1", "[::1]"];
/** The batch address, or undefined if the key must not be sent there. */
function batchUrl(endpoint: string): string | undefined {
  let url: URL;
  try { url = new URL(endpoint.trim()); } catch { return undefined; }
  const safe = url.protocol === "https:" || (url.protocol === "http:" && LOCAL.includes(url.hostname));
  return safe && !url.username && !url.password && !url.search && !url.hash ? `${url.origin}${url.pathname.replace(/\/+$/, "")}/batch` : undefined;
}
const idOf = (event: unknown) => { try { const id = (Object(typeof event === "string" ? JSON.parse(event) : event) as { eventId?: unknown }).eventId; return typeof id === "string" ? id : null; } catch { return null; } };
/** Time gone by; left out when it is longer than an event may say, so the event itself still arrives. */
const since = (start: number) => { const ms = Math.round(performance.now() - start); return ms <= LIMITS.maxDurationMs ? ms : undefined; };
const whole = (value: unknown, fallback: number, min: number) => (typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.floor(value)) : fallback);

/** Nothing in here throws into, or rejects in, the application that uses it. */
export function createGameplanTelemetry(config: TelemetryOptions): GameplanTelemetry {
  let options: TelemetryOptions = {};
  try { options = { ...config }; } catch { /* unreadable settings count as none */ }
  const { onError, onUndelivered } = options;

  function report(code: string, message: string, more: Omit<TelemetryProblem, "code" | "message"> = {}) {
    try { Promise.resolve(onError?.({ code, message, ...more })).catch(() => {}); } catch { /* the host's own callback failed */ }
  }
  const invalid = (code: string, field?: string) => report(code, `An event was dropped: ${code}${field ? ` (${field})` : ""}.`, field ? { field } : {});

  const apiKey = typeof options.apiKey === "string" ? options.apiKey.trim() : "", endpoint = typeof options.endpoint === "string" ? options.endpoint : "", url = batchUrl(endpoint);
  const problem = typeof window !== "undefined" && typeof document !== "undefined" ? ["browser", "Telemetry is off: the key must never be in a browser. Use the SDK on the server."]
    : !endpoint.trim() || !apiKey ? ["missing_config", "Telemetry is off: endpoint or apiKey is missing."]
    : !url ? ["invalid_endpoint", "Telemetry is off: the endpoint must be an https address without a query (http only on this machine)."]
    : !/^[\x21-\x7e]+$/.test(apiKey) ? ["invalid_key", "Telemetry is off: the apiKey has characters that a key can't have."] : undefined;
  if (problem) report(problem[0], problem[1]);
  const enabled = !problem;

  const timeoutMs = whole(options.timeoutMs, 3000, 1), flushAt = whole(options.flushAt, 50, 1), flushIntervalMs = whole(options.flushIntervalMs, 0, 0), maxQueue = whole(options.maxQueue, 1000, 0);
  const delivery = createDelivery({
    url: url ?? "", apiKey, fetch: typeof options.fetch === "function" ? options.fetch : undefined, timeoutMs,
    maxRetries: whole(options.maxRetries, 2, 0), deadlineMs: whole(options.deadlineMs, 8000, 1), pauseMs: whole(options.pauseMs, 30_000, 0),
  });
  let buffered = options.delivery === "buffered", timer: ReturnType<typeof setTimeout> | undefined;
  /** Events that wait. A delivery takes its events out of here, so no event is ever in two requests at a time. */
  let queue: TelemetryEvent[] = [];
  const running = new Set<Promise<unknown>>();
  const waiting: { event: TelemetryEvent; done: (result: RecordResult) => void }[] = [];
  let dropped = 0, toldAt = -Infinity;
  function tellDropped(now = performance.now()) {
    if (dropped && now - toldAt >= QUIET_MS) { toldAt = now; report("queue_full", "The queue is full: the oldest events were dropped.", { count: dropped }); dropped = 0; }
  }

  /** Waits for the host to store them, but not forever. */
  async function handOver(events: TelemetryEvent[]) {
    let wait: ReturnType<typeof setTimeout> | undefined;
    const stored = (async () => { try { await onUndelivered!(events); } catch { report("undelivered_callback_failed", "onUndelivered failed: these events are lost.", { count: events.length }); } })();
    await Promise.race([stored, new Promise<void>((resolve) => { wait = setTimeout(resolve, timeoutMs); })]);
    clearTimeout(wait);
  }
  async function keep(events: TelemetryEvent[], front: boolean) {
    queue = front ? [...events, ...queue] : [...queue, ...events];
    const lost = queue.splice(0, Math.max(0, queue.length - maxQueue));
    if (!lost.length) return;
    if (typeof onUndelivered === "function") await handOver(lost);
    else { dropped += lost.length; tellDropped(); }
  }

  async function deliver(events: TelemetryEvent[], insist: boolean): Promise<Verdict[]> {
    // a clock that is ahead: the event becomes valid by itself, so someone who stores events gets it back
    const verdicts = (await delivery.deliver(events, insist)).map((v): Verdict => (v.code === "in_future" && typeof onUndelivered === "function" ? { status: "failed", code: v.code } : v)), failed = events.filter((_, i) => verdicts[i].status === "failed");
    for (const v of verdicts) if (v.status === "rejected") invalid(v.code ?? "rejected", v.field);
    if (failed.length) {
      const code = verdicts.find((v) => v.status === "failed")?.code ?? "failed";
      report("not_delivered", `Events could not be delivered: ${code}.`, { count: failed.length });
      await (typeof onUndelivered === "function" ? handOver(failed) : keep(failed, true));
    }
    return verdicts;
  }
  /** A delivery that flush and shutdown wait for. */
  function ship(events: TelemetryEvent[], insist = false): Promise<Verdict[]> {
    const job = deliver(events, insist).finally(() => { running.delete(job); more(); });
    running.add(job);
    return job;
  }
  /** Buffered: sends a full group, one at a time, and sets the timer for the rest. */
  function more() {
    pump();
    if (!buffered || !queue.length) return;
    if (queue.length >= flushAt && !running.size && !delivery.paused()) void ship(queue.splice(0, LIMITS.batchEvents));
    else if (flushIntervalMs && !timer) {
      timer = setTimeout(() => { timer = undefined; if (queue.length && !running.size && !delivery.paused()) void ship(queue.splice(0, LIMITS.batchEvents)); else more(); }, flushIntervalMs);
      (timer as unknown as { unref?: () => void }).unref?.();
    }
  }

  /** During a pause the application doesn't wait. */
  async function setAside(event: TelemetryEvent): Promise<RecordResult> {
    if (typeof onUndelivered === "function") { await handOver([event]); return { status: "failed", code: "paused" }; }
    await keep([event], false);
    return { status: "queued", code: "paused" };
  }
  /** Immediate mode: sends what waits for a free request, older events with it. */
  function pump() {
    while (waiting.length && (delivery.paused() || running.size < IN_FLIGHT)) {
      if (delivery.paused()) { for (const { event, done } of waiting.splice(0)) void setAside(event).then(done); return; }
      const group = waiting.splice(0, LIMITS.batchEvents);
      void ship([...group.map((g) => g.event), ...queue.splice(0, LIMITS.batchEvents - group.length)]).then((verdicts) => group.forEach(({ done }, i) => { const { status, code } = verdicts[i]; done({ status, ...(code ? { code } : {}) }); }));
    }
  }

  async function record({ event, rejection }: { event?: TelemetryEvent; rejection?: { code: string; field?: string } }): Promise<RecordResult> {
    if (!event) { invalid(rejection!.code, rejection!.field); return { status: "rejected", code: rejection!.code }; }
    if (buffered) { await keep([event], false); more(); return { status: "queued" }; }
    return new Promise((done) => { waiting.push({ event, done }); pump(); });
  }
  const add = (type: EventType, input: unknown, fill?: unknown): Promise<RecordResult> => (enabled ? record(build(type, input, fill)) : Promise.resolve({ status: "disabled" }));

  const observe = (fill?: unknown): Observe => async (meta, call, adapter) => {
    const occurredAt = new Date(), start = performance.now();
    const done = async (details: () => Partial<ModelCallInput>) => {
      const durationMs = since(start);
      try {
        let found: Partial<ModelCallInput>;
        // what an adapter leaves out or doesn't know must not hide what is known here: the call returned, with this model
        try { found = { outcome: "success", ...Object.fromEntries(Object.entries(details()).filter(([, v]) => v !== undefined)) }; } catch { found = { outcome: "success" }; report("adapter_failed", "The adapter failed: the call is reported without its usage."); }
        // the caller knows which model was asked for, even when the answer doesn't say
        if (found.model === "unknown") delete found.model;
        const { provider, model, billing, retryOf, eventId, workflowId, interactionId, sessionRef, feature, intent } = Object(meta) as ObserveMeta;
        const base = { provider, model, billing, retryOf, eventId, workflowId, interactionId, sessionRef, feature, intent };
        const filled = Object.fromEntries(Object.entries(base).filter(([, v]) => v !== undefined && v !== null));
        // and whom it pays (a cloud may resell the model), and from which price list
        const sent = add("model.call", { occurredAt, durationMs, ...filled, ...found, provider: provider ?? found.provider, billing: { ...found.billing, ...billing } }, fill), later = meta?.waitUntil;
        if (typeof later !== "function") { await sent; return; }
        try { Promise.resolve(later(sent)).catch(() => {}); } catch { await sent; }
      } catch { report("observe_failed", "A model call could not be reported."); }
    };
    let result;
    try { result = await call(); } catch (error) { await done(() => categorize(error)); throw error; }
    await done(() => adapter(result));
    return result;
  };

  const prepare = (type: EventType, input: unknown) => {
    const made: Checked = build(type, input);
    if (made.ok) return made.event;
    invalid(made.rejection.code, made.rejection.field);
    return null;
  };
  async function flush() {
    if (enabled && queue.length) void ship(queue.splice(0), true);
    do { pump(); await Promise.all(running); } while (waiting.length || running.size);
    toldAt = -Infinity; tellDropped();
    return { remaining: queue.length };
  }

  return {
    enabled,
    recordModelCall: (input) => add("model.call", input),
    trackFeature: (input) => add("feature.used", input),
    escalate: (input) => add("human.escalation", input),
    observeModelCall: observe(),
    workflow(input) {
      let fields: WorkflowInput = {}, start: number | undefined;
      try { const { workflowId, interactionId, sessionRef, feature, intent } = Object(input) as WorkflowInput; fields = { workflowId, interactionId, sessionRef, feature, intent }; } catch { /* starts empty */ }
      const id = fields.workflowId ?? crypto.randomUUID();
      fields.workflowId = id;
      const end = (type: EventType, errorCategory?: ErrorCategory) => add(type, { errorCategory, durationMs: start === undefined ? undefined : since(start) }, fields);
      return {
        id,
        started() { start = performance.now(); return add("workflow.started", {}, fields); },
        completed: () => end("workflow.completed"),
        failed: (errorCategory) => end("workflow.failed", errorCategory),
        escalate: () => add("human.escalation", {}, fields),
        recordModelCall: (call) => add("model.call", call, fields),
        observeModelCall: observe(fields),
      };
    },
    prepare,
    prepareModelCall: (input) => prepare("model.call", input),
    async send(events) {
      let given: unknown[] = [];
      try { given = [...events]; } catch { report("invalid_event", "send expects a list of events."); }
      if (!enabled) return given.map((event) => { const made = recheck(event); return { eventId: made.ok ? made.event.eventId : null, status: "disabled" }; });
      const made = given.map(recheck), valid = made.flatMap((m) => (m.ok ? [m.event] : [])), verdicts = valid.length ? await delivery.deliver(valid, true) : [];
      let next = 0;
      return made.map((m, i): SendResult => {
        const { status, code, field }: Verdict = m.ok ? verdicts[next++] : { status: "rejected", ...m.rejection };
        // time makes it valid: it stays with the caller
        if (code === "in_future") return { eventId: idOf(given[i]), status: "failed", code };
        if (status === "rejected") invalid(code ?? "rejected", field);
        return { eventId: m.ok ? m.event.eventId : null, status, ...(code ? { code } : {}) };
      });
    },
    flush,
    shutdown() { buffered = false; clearTimeout(timer); timer = undefined; return flush(); },
  };
}
