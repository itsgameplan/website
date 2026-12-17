import { LIMITS, type BatchResult, type TelemetryEvent } from "./contract.js";

/** "failed" is the only one that may be sent again; the other three are final. */
export type Verdict = { status: "accepted" | "duplicate" | "rejected" | "failed"; code?: string; field?: string };
export type DeliveryOptions = { url: string; apiKey: string; fetch?: typeof fetch; timeoutMs: number; maxRetries: number; deadlineMs: number; pauseMs: number };

/** Failed tries in a row, over all deliveries, after which Gameplan is left alone for a while. */
const PATIENCE = 3;
const MAX_PAUSE_MS = 10 * 60_000;
type Reply = { results: Verdict[] } | { code: string; final?: boolean; waitMs?: number };

const clock = () => performance.now();
// timers here keep the process alive on purpose: a delivery that is awaited must finish
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** The server's words reach onError, so only words that look like our codes and field names pass. */
const word = (value: unknown, key: string) => (typeof value === "string" && /^[A-Za-z0-9_.?]{1,60}$/.test(value) && !value.includes(key) ? value : undefined);

/** Groups that fit in one request. An event holds only ASCII (the contract's patterns), so length is size in bytes. */
function chunks(events: TelemetryEvent[]): { body: string; size: number }[] {
  const out: { body: string; size: number }[] = [];
  let parts: string[] = [], length = 0;
  const close = () => { if (parts.length) out.push({ body: `{"events":[${parts.join(",")}]}`, size: parts.length }); parts = []; length = 0; };
  for (const event of events) {
    const json = JSON.stringify(event);
    if (parts.length >= LIMITS.batchEvents || length + json.length + 20 > LIMITS.bodyBytes) close();
    parts.push(json);
    length += json.length + 1;
  }
  close();
  return out;
}

export function createDelivery(options: DeliveryOptions) {
  let failures = 0, pausedUntil = 0;

  /** One try. Its own timer ends it even when the given fetch ignores the signal. */
  async function attempt(body: string, size: number, ms: number): Promise<Reply> {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<Reply>((resolve) => { timer = setTimeout(() => { resolve({ code: "timeout" }); abort.abort(); }, ms); });
    const work = async (): Promise<Reply> => {
      const response = await (options.fetch ?? globalThis.fetch)(options.url, {
        // a redirect could carry the key to another host: it isn't followed, and counts as a wrong address
        method: "POST", redirect: "manual", signal: abort.signal, body, headers: { "content-type": "application/json", authorization: `Bearer ${options.apiKey}` },
      });
      const { status } = response;
      if (status === 200) return read(await response.json() as BatchResult, size, options.apiKey);
      response.body?.cancel().catch(() => {});
      if (status !== 408 && status !== 429 && status < 500) return { code: `http_${status}`, final: true };
      const seconds = status === 429 ? Number(response.headers.get("retry-after") ?? 0) : 0;
      return { code: `http_${status}`, waitMs: seconds > 0 ? Math.min(seconds * 1000, MAX_PAUSE_MS) : 0 };
    };
    // the error itself is dropped: its text may hold the address or the key
    try { return await Promise.race([work().catch((): Reply => ({ code: "network" })), late]); } finally { clearTimeout(timer); }
  }

  /** One request with its retries. `until` is the end of the whole delivery. */
  async function request(body: string, size: number, until: number, tries: number, insist: boolean): Promise<Reply> {
    let reply: Reply = { code: "deadline" };
    for (let n = 0; n < tries; n++) {
      const left = until - clock();
      if (left <= 0) { pausedUntil = Math.max(pausedUntil, clock() + options.pauseMs); break; }
      reply = await attempt(body, size, Math.min(options.timeoutMs, left));
      if ("results" in reply) { failures = 0; pausedUntil = 0; return reply; }
      failures = reply.final ? PATIENCE : failures + 1;
      const wait = Math.max(reply.waitMs ?? 0, 200 * 2 ** n * (0.75 + Math.random() / 2)), last = reply.final || n === tries - 1 || clock() + wait >= until;
      // a time named by the server (Retry-After) counts for the next deliveries too
      const pause = last && reply.waitMs ? reply.waitMs : failures >= PATIENCE || clock() + wait >= until ? options.pauseMs : 0;
      if (pause) pausedUntil = Math.max(pausedUntil, clock() + pause);
      if (last) break;
      await sleep(wait);
      // another delivery found out meanwhile that Gameplan is down: the application shouldn't wait for that twice
      if (!insist && clock() < pausedUntil) break;
    }
    return reply;
  }

  return {
    /** Gameplan failed repeatedly: the host application should not wait for it now. */
    paused: () => clock() < pausedUntil,
    /** One verdict per event, in order. Never rejects. `insist`: the caller asked for it, so use every try. */
    async deliver(events: TelemetryEvent[], insist: boolean): Promise<Verdict[]> {
      const until = clock() + options.deadlineMs, verdicts: Verdict[] = [], probing = !insist && failures >= PATIENCE;
      // after a pause one quick try finds out whether Gameplan is back, while other calls still keep away
      if (probing) pausedUntil = clock() + options.pauseMs;
      let stopped: Reply | undefined;
      const todo = chunks(events);
      for (let next = todo.shift(); next; next = todo.shift()) {
        const { body, size } = next, reply: Reply = stopped ?? await request(body, size, until, probing ? 1 : options.maxRetries + 1, insist);
        // something on the way takes less than Gameplan does: send halves, and give up only on a single event
        if (!("results" in reply) && reply.code === "http_413" && !stopped) {
          failures = 0; pausedUntil = 0;
          if (size === 1) { verdicts.push({ status: "rejected", code: "too_large" }); continue; }
          const { events: all } = JSON.parse(body) as { events: TelemetryEvent[] }, half = Math.ceil(size / 2);
          todo.unshift(...chunks(all.slice(0, half)), ...chunks(all.slice(half)));
          continue;
        }
        if ("results" in reply) { verdicts.push(...reply.results); continue; }
        stopped = reply;
        for (let i = 0; i < size; i++) verdicts.push({ status: "failed", code: reply.code });
      }
      return verdicts;
    },
  };
}

/** The server's answer per event. An event it says nothing about counts as not delivered: a repeat does no harm. */
function read(answer: BatchResult, size: number, key: string): Reply {
  if (!Array.isArray(answer?.results) || !answer.results.length) return { code: "bad_answer" };
  const results = Array.from({ length: size }, (): Verdict => ({ status: "failed", code: "no_result" }));
  for (const r of answer.results) {
    if (!Number.isInteger(r?.index) || !results[r.index] || !["accepted", "duplicate", "rejected"].includes(r.status)) continue;
    const code = word(r.code, key), field = word(r.field, key);
    results[r.index] = { status: r.status, ...(code ? { code } : {}), ...(field ? { field } : {}) };
  }
  return { results };
}
