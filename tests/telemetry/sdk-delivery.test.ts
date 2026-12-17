import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createGameplanTelemetry, fromAnthropic, pseudonymize, validateEvent, type TelemetryEvent, type TelemetryOptions, type TelemetryProblem } from "../../packages/ai-telemetry/src/index";

/** Delivery against a fake server: nothing is lost quietly, nothing is sent twice at a time, nothing reaches the host. */

const KEY = "gpt_live_SECRETKEY123", SECRET = "the patient is called Ada";
const call = { provider: "anthropic", model: "claude-sonnet-4-5", tokens: { input: 10, output: 5 }, outcome: "success" as const };
type Sent = { url: string; init: RequestInit; events: TelemetryEvent[] };
type Answer = (sent: Sent, n: number) => Response | Promise<Response>;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const ok: Answer = ({ events }) => Response.json({ accepted: events.length, duplicates: 0, rejected: 0, results: events.map((e, index) => ({ index, eventId: e.eventId, status: "accepted" })) });
const status = (code: number, headers?: HeadersInit): Answer => () => new Response(SECRET + KEY, { status: code, headers });

function setup(answer: Answer, options: Partial<TelemetryOptions> = {}) {
  const sent: Sent[] = [], problems: TelemetryProblem[] = [];
  const fake = async (url: unknown, init?: RequestInit) => {
    const one = { url: String(url), init: init!, events: JSON.parse(String(init!.body)).events as TelemetryEvent[] };
    sent.push(one);
    return answer(one, sent.length);
  };
  const telemetry = createGameplanTelemetry({ endpoint: "https://gameplan.test/api/telemetry/v1/", apiKey: KEY, fetch: fake as typeof fetch, onError: (p) => problems.push(p), ...options });
  return { telemetry, sent, problems, codes: () => problems.map((p) => p.code), ids: () => sent.map((s) => s.events.map((e) => e.eventId)) };
}

test("immediate: one event, right address and headers, valid for the contract", async () => {
  const { telemetry, sent, problems } = setup(ok);
  assert.deepEqual(await telemetry.recordModelCall({ ...call, feature: "support_chat" }), { status: "accepted" });
  assert.equal(sent[0].url, "https://gameplan.test/api/telemetry/v1/batch");
  assert.equal(sent[0].init.redirect, "manual");
  assert.equal(new Headers(sent[0].init.headers).get("authorization"), `Bearer ${KEY}`);
  assert.ok(validateEvent(sent[0].events[0]).ok);
  assert.deepEqual(problems, []);
});

test("a retry keeps the event ids, and a duplicate is a success", async () => {
  const { telemetry, sent, ids } = setup((s, n) => n === 1 ? new Response("", { status: 503 }) : n === 2 ? Promise.reject(new TypeError("fetch failed")) : Response.json({ results: [{ index: 0, eventId: s.events[0].eventId, status: "duplicate" }] }));
  assert.deepEqual(await telemetry.trackFeature({ feature: "export_pdf" }), { status: "duplicate" });
  assert.equal(sent.length, 3);
  assert.equal(new Set(ids().flat()).size, 1);
  assert.deepEqual(sent[0].events, sent[2].events);
});

test("429 waits as long as the server says", async () => {
  const { telemetry, sent } = setup((s, n) => n === 1 ? new Response("", { status: 429, headers: { "retry-after": "1" } }) : ok(s, n)), start = performance.now();
  assert.equal((await telemetry.recordModelCall(call)).status, "accepted");
  assert.equal(sent.length, 2);
  assert.ok(performance.now() - start >= 990);
});

test("429 with a wait beyond the deadline: no waiting, and no further calls until then", async () => {
  const { telemetry, sent } = setup(status(429, { "retry-after": "60" }), { pauseMs: 0 }), start = performance.now();
  assert.deepEqual(await telemetry.recordModelCall(call), { status: "failed", code: "http_429" });
  assert.deepEqual(await telemetry.recordModelCall(call), { status: "queued", code: "paused" });
  assert.equal(sent.length, 1);
  assert.ok(performance.now() - start < 500);
});

test("a server that hangs costs no more than the deadline, even if fetch ignores the signal", async () => {
  const { telemetry, sent, codes } = setup(() => new Promise(() => {}), { timeoutMs: 100, deadlineMs: 450, maxRetries: 50 }), start = performance.now();
  assert.deepEqual(await telemetry.recordModelCall(call), { status: "failed", code: "timeout" });
  const took = performance.now() - start;
  assert.ok(took < 800, `${took}`);
  assert.ok(sent.length >= 2 && sent.every((s) => s.init.signal!.aborted));
  assert.deepEqual(codes(), ["not_delivered"]);
});

test("a refused key: one request, then a pause; the events stay and go out when the key works", async () => {
  let good = false;
  const { telemetry, sent, codes, ids } = setup((s, n) => good ? ok(s, n) : status(401)(s, n));
  assert.deepEqual(await telemetry.recordModelCall(call), { status: "failed", code: "http_401" });
  for (let i = 0; i < 5; i++) assert.equal((await telemetry.recordModelCall(call)).status, "queued");
  assert.equal(sent.length, 1);
  assert.deepEqual(codes(), ["not_delivered"]);
  good = true;
  assert.deepEqual(await telemetry.flush(), { remaining: 0 });
  assert.equal(sent[1].events.length, 6);
  assert.equal(sent[1].events[0].eventId, ids()[0][0]);
  assert.equal((await telemetry.recordModelCall(call)).status, "accepted", "a success ends the pause");
});

test("400, 403, 415 and 422 are not retried", async () => {
  for (const code of [400, 403, 415, 422, 302]) {
    const { telemetry, sent } = setup((s, n) => code === 302 ? Response.redirect("https://elsewhere.test", 302) : status(code)(s, n));
    assert.deepEqual(await telemetry.recordModelCall(call), { status: "failed", code: `http_${code}` });
    assert.equal(sent.length, 1);
  }
});

test("a dead Gameplan: pause after three failed tries, then one probe", async () => {
  let alive = false;
  const { telemetry, sent } = setup((s, n) => alive ? ok(s, n) : status(500)(s, n), { pauseMs: 150 });
  assert.equal((await telemetry.recordModelCall(call)).status, "failed");
  assert.equal(sent.length, 3);
  assert.equal((await telemetry.recordModelCall(call)).status, "queued");
  await wait(170);
  const both = await Promise.all([telemetry.recordModelCall(call), telemetry.recordModelCall(call)]);
  assert.deepEqual(both.map((r) => r.status), ["failed", "queued"], "only one call finds out");
  assert.equal(sent.length, 4, "with a single try");
  alive = true;
  await wait(170);
  assert.equal((await telemetry.recordModelCall(call)).status, "accepted");
  assert.equal(sent[4].events.length, 5, "what waited travels along");
  assert.deepEqual(await telemetry.flush(), { remaining: 0 });
  assert.equal(sent.length, 5);
});

test("flush always tries, also during a pause", async () => {
  const { telemetry, sent } = setup(status(401));
  await telemetry.recordModelCall(call);
  assert.deepEqual(await telemetry.flush(), { remaining: 1 });
  assert.equal(sent.length, 2);
});

test("the queue is bounded: the oldest go, and it is reported", async () => {
  const { telemetry, problems, sent } = setup(ok, { delivery: "buffered", maxQueue: 3 });
  for (let i = 0; i < 5; i++) assert.equal((await telemetry.trackFeature({ feature: "export_pdf", eventId: `event-number-${i}` })).status, "queued");
  assert.deepEqual(problems.map((p) => [p.code, p.count]), [["queue_full", 1]]);
  await telemetry.flush(); assert.deepEqual(problems.map((p) => p.count), [1, 1], "the rest is told at the latest here");
  assert.deepEqual(sent[0].events.map((e) => e.eventId), ["event-number-2", "event-number-3", "event-number-4"]);
});

test("onUndelivered takes the events over: after a failure, during a pause, and from a full queue", async () => {
  const taken: string[][] = [], take = async (events: TelemetryEvent[]) => { await wait(5); taken.push(events.map((e) => e.eventId)); };
  const dead = setup(status(401), { onUndelivered: take });
  assert.equal((await dead.telemetry.recordModelCall({ ...call, eventId: "first-event" })).status, "failed");
  assert.deepEqual(await dead.telemetry.recordModelCall({ ...call, eventId: "second-event" }), { status: "failed", code: "paused" });
  assert.deepEqual(taken, [["first-event"], ["second-event"]]);
  assert.deepEqual(await dead.telemetry.flush(), { remaining: 0 });
  const full = setup(ok, { delivery: "buffered", maxQueue: 1, onUndelivered: take });
  await full.telemetry.recordModelCall({ ...call, eventId: "third-event" });
  await full.telemetry.recordModelCall({ ...call, eventId: "fourth-event" });
  assert.deepEqual(taken[2], ["third-event"]);
  const stuck = setup(status(401), { timeoutMs: 50, onUndelivered: () => new Promise(() => {}) });
  assert.equal((await stuck.telemetry.recordModelCall(call)).status, "failed", "a callback that hangs is not waited for forever");
});

test("buffered: sends at flushAt, and by the timer", async () => {
  const group = setup(ok, { delivery: "buffered", flushAt: 3 });
  for (let i = 0; i < 4; i++) await group.telemetry.recordModelCall(call);
  await wait(20);
  assert.deepEqual(group.sent.map((s) => s.events.length), [3]);
  const timed = setup(ok, { delivery: "buffered", flushIntervalMs: 30 });
  await timed.telemetry.recordModelCall(call);
  assert.equal(timed.sent.length, 0);
  await wait(90);
  assert.equal(timed.sent.length, 1);
});

test("flushes at the same time share one delivery; what is recorded meanwhile is not lost", async () => {
  const { telemetry, sent, ids } = setup(async (s, n) => { await wait(40); return ok(s, n); }, { delivery: "buffered" });
  for (let i = 0; i < 5; i++) await telemetry.recordModelCall(call);
  const flushes = [telemetry.flush(), telemetry.flush(), telemetry.flush()];
  await telemetry.recordModelCall(call);
  assert.deepEqual((await Promise.all(flushes))[2], { remaining: 1 });
  assert.equal(sent.length, 1);
  assert.deepEqual(await telemetry.shutdown(), { remaining: 0 });
  assert.equal(new Set(ids().flat()).size, 6);
  assert.equal(ids().flat().length, 6);
});

test("many immediate events at a time: each is sent once", async () => {
  const { telemetry, ids } = setup(async (s, n) => { await wait(Math.random() * 20); return ok(s, n); });
  const results = await Promise.all(Array.from({ length: 50 }, () => telemetry.recordModelCall(call)));
  assert.ok(results.every((r) => r.status === "accepted"));
  assert.equal(ids().flat().length, 50);
  assert.equal(new Set(ids().flat()).size, 50);
});

test("shutdown sends the rest, and later events go out at once", async () => {
  const { telemetry, sent } = setup(ok, { delivery: "buffered", flushIntervalMs: 60_000 });
  await telemetry.recordModelCall(call);
  assert.deepEqual(await telemetry.shutdown(), { remaining: 0 });
  assert.equal((await telemetry.recordModelCall(call)).status, "accepted");
  assert.equal(sent.length, 2);
});

test("large batches are split by number and by size", async () => {
  const { telemetry, sent } = setup(ok), long = "x".repeat(110);
  const events = Array.from({ length: 1200 }, () => telemetry.prepareModelCall({ ...call, workflowId: long, interactionId: long, retryOf: long, modelVersion: long, providerRequestId: long })!);
  const results = await telemetry.send(events);
  assert.deepEqual(results.map((r) => r.eventId), events.map((e) => e.eventId));
  assert.ok(results.every((r) => r.status === "accepted"));
  assert.ok(sent.length >= 3);
  for (const s of sent) { assert.ok(s.events.length <= 500); assert.ok(Buffer.byteLength(String(s.init.body)) <= 1_000_000); }
});

test("an outbox: prepared events survive storage, and each gets its own answer", async () => {
  const { telemetry, sent, problems } = setup(({ events }) => Response.json({ results: [{ index: 0, status: "accepted" }, { index: 1, status: "duplicate" }, { index: 2, status: "rejected", code: "feature_not_approved", field: "feature" }].slice(0, events.length) }));
  const events = Array.from({ length: 4 }, () => telemetry.prepare("feature.used", { feature: "export_pdf" })!);
  assert.equal(sent.length, 0);
  const stored = [JSON.stringify(events[0]), ...events.slice(1).map((e) => JSON.parse(JSON.stringify(e))), { junk: SECRET }];
  const results = await telemetry.send(stored);
  assert.deepEqual(results.map((r) => [r.status, r.code]), [["accepted", undefined], ["duplicate", undefined], ["rejected", "feature_not_approved"], ["failed", "no_result"], ["rejected", "missing_field"]]);
  assert.deepEqual(results.map((r) => r.eventId), [...events.map((e) => e.eventId), null]);
  assert.ok(problems.some((p) => p.code === "feature_not_approved" && p.field === "feature"));
  assert.deepEqual(await telemetry.flush(), { remaining: 0 }, "send keeps nothing");
  const off = createGameplanTelemetry({});
  assert.equal(off.prepareModelCall(call)?.type, "model.call", "an outbox can be filled before the key exists");
  assert.equal((await off.send(events))[0].status, "disabled");
});

test("an invalid event is dropped and reported by field, not sent", async () => {
  const { telemetry, sent, problems } = setup(ok);
  assert.deepEqual(await telemetry.recordModelCall({ ...call, sessionRef: "ada.lovelace@example.com" }), { status: "rejected", code: "invalid_field" });
  assert.equal(telemetry.prepareModelCall({ ...call, tokens: { input: -1, output: 0 } }), null);
  assert.equal(sent.length, 0);
  assert.deepEqual(problems.map((p) => [p.code, p.field]), [["invalid_field", "sessionRef"], ["invalid_field", "tokens.input"]]);
  assert.ok(!JSON.stringify(problems).includes("ada"));
});

test("extra fields never leave the process", async () => {
  const { telemetry, sent } = setup(ok);
  const extra = { prompt: SECRET, messages: [{ content: SECRET }], response: SECRET, limitations: [SECRET], tokens: { input: 1, output: 1, text: SECRET }, units: { webSearch: 1, query: SECRET }, billing: { note: SECRET } as object };
  assert.equal((await telemetry.recordModelCall({ ...call, ...extra })).status, "accepted");
  assert.equal((await telemetry.escalate({ reason: SECRET } as object)).status, "accepted");
  const [prepared] = [telemetry.prepareModelCall(call)!];
  assert.equal((await telemetry.send([{ ...prepared, prompt: SECRET }]))[0].status, "accepted");
  assert.ok(!JSON.stringify(sent.map((s) => s.init.body)).includes("Ada"));
});

test("workflow: its fields are on every event", async () => {
  const { telemetry, sent } = setup(ok);
  const flow = telemetry.workflow({ feature: "claims", intent: "new_claim", interactionId: "request-0001" });
  await flow.started(); await flow.recordModelCall(call); await flow.escalate(); await flow.failed("validation"); await flow.completed();
  const events = sent.flatMap((s) => s.events);
  assert.deepEqual(events.map((e) => e.type), ["workflow.started", "model.call", "human.escalation", "workflow.failed", "workflow.completed"]);
  assert.ok(events.every((e) => e.workflowId === flow.id && e.feature === "claims" && e.intent === "new_claim" && e.interactionId === "request-0001"));
  assert.equal(events[3].errorCategory, "validation");
  assert.equal(telemetry.workflow({ workflowId: "order-000123" }).id, "order-000123");
});

test("observeModelCall gives back exactly what the call did", async () => {
  const { telemetry, sent, codes } = setup(ok), meta = { provider: "anthropic", model: "claude-sonnet-4-5", feature: "chat" };
  const message = { id: "msg_0123456789", model: "claude-sonnet-4-5-20250929", stop_reason: "end_turn", content: SECRET, usage: { input_tokens: 7, output_tokens: 3 } };
  assert.equal(await telemetry.observeModelCall(meta, async () => { await wait(20); return message; }, fromAnthropic), message);
  const event = sent[0].events[0];
  assert.ok(event.type === "model.call" && event.modelVersion === message.model && event.tokens.input === 7 && event.durationMs! >= 15 && event.feature === "chat");

  const boom = Object.assign(new Error(SECRET), { status: 429 });
  await assert.rejects(telemetry.observeModelCall(meta, () => { throw boom; }, fromAnthropic), (e) => e === boom);
  await assert.rejects(telemetry.observeModelCall(meta, () => Promise.reject(undefined), fromAnthropic), (e) => e === undefined);
  assert.deepEqual(sent.slice(1).map((s) => { const e = s.events[0]; return e.type === "model.call" && [e.outcome, e.errorCategory, e.tokens.input]; }), [["error", "rate_limited", null], ["error", "other", null]]);

  assert.equal(await telemetry.observeModelCall(meta, () => 5, () => { throw new Error(SECRET); }), 5);
  assert.equal(await telemetry.observeModelCall(null as never, () => 6, null as never), 6);
  assert.equal(await telemetry.observeModelCall(meta, () => 7, () => fromAnthropic({})), 7);
  const last = sent.at(-1)!.events[0];
  assert.ok(last.type === "model.call" && last.model === "claude-sonnet-4-5", "the model asked for, when the answer names none");
  assert.ok(codes().includes("adapter_failed"));
  assert.ok(!JSON.stringify(sent.map((s) => s.init.body)).includes("Ada"));
});

test("observeModelCall with waitUntil doesn't wait for the delivery", async () => {
  const { telemetry, sent } = setup(async (s, n) => { await wait(80); return ok(s, n); }), later: Promise<unknown>[] = [], start = performance.now();
  await telemetry.observeModelCall({ provider: "anthropic", model: "claude", waitUntil: (p) => later.push(p) }, () => 1, () => call);
  assert.ok(performance.now() - start < 70);
  await Promise.all(later);
  assert.equal(sent.length, 1);
  const refused = await telemetry.observeModelCall({ provider: "anthropic", model: "claude", waitUntil: () => { throw new Error("outside a request"); } }, () => 2, () => call);
  assert.equal(refused, 2);
  assert.equal(sent.length, 2, "then it is awaited after all");
});

test("wrong settings turn it off, with one message and without the key", async () => {
  const cases: [Partial<TelemetryOptions>, string | null][] = [
    [{ endpoint: undefined }, "missing_config"], [{ apiKey: " " }, "missing_config"], [{ endpoint: "nonsense" }, "invalid_endpoint"], [{ endpoint: "http://gameplan.test/v1" }, "invalid_endpoint"],
    [{ endpoint: "http://localhost.evil.test/v1" }, "invalid_endpoint"], [{ endpoint: "https://a:b@gameplan.test/v1" }, "invalid_endpoint"], [{ endpoint: "ftp://localhost/v1" }, "invalid_endpoint"], [{ apiKey: `${KEY}\nx: y` }, "invalid_key"],
    [{ endpoint: "http://localhost:3000/v1" }, null], [{ endpoint: "http://127.0.0.1:3000/v1" }, null], [{ endpoint: "http://[::1]:3000/v1" }, null],
  ];
  for (const [options, code] of cases) {
    const { telemetry, sent, codes, problems } = setup(ok, options);
    assert.equal(telemetry.enabled, code === null);
    assert.equal((await telemetry.recordModelCall(call)).status, code ? "disabled" : "accepted");
    assert.equal(await telemetry.observeModelCall({ provider: "openai", model: "gpt-5" }, () => "answer", () => call), "answer");
    assert.deepEqual(await telemetry.shutdown(), { remaining: 0 });
    assert.deepEqual(codes(), code ? [code] : []);
    assert.equal(sent.length, code ? 0 : 2);
    assert.ok(!JSON.stringify(problems).includes(KEY));
  }
  const g = globalThis as Record<string, unknown>;
  g.window = g.document = {};
  try { const { telemetry, codes } = setup(ok); assert.equal(telemetry.enabled, false); assert.deepEqual(codes(), ["browser"]); } finally { delete g.window; delete g.document; }
});

test("nothing throws into the host, whatever it is given", async () => {
  const trap = new Proxy({}, { get() { throw new Error(SECRET); }, ownKeys() { throw new Error(SECRET); } }), circular: Record<string, unknown> = { ...call };
  circular.self = circular; circular.units = circular;
  const strange = [undefined, null, 5, "text", [], trap, circular, { ...call, tokens: trap }, { ...call, tokens: circular }, { ...call, occurredAt: new Date(NaN) }, { ...call, eventId: Symbol("x") }, { ...call, durationMs: BigInt(10) }] as never[];
  for (const onError of [() => { throw new Error("host"); }, async () => { throw new Error("host"); }, 5 as never]) {
    const clients = [
      setup(ok, { onError }), setup(ok, { onError, delivery: "buffered" }), setup(() => { throw new Error(KEY); }, { onError, maxRetries: 0, onUndelivered: () => { throw new Error("host"); } }),
      setup(() => new Response("<html>"), { onError, maxRetries: 0 }), setup(() => Response.json({ results: [null, { index: "length", status: "accepted" }, { index: 9, status: "accepted" }] }), { onError, maxRetries: 0 }), setup((() => 7) as never, { onError, maxRetries: 0 }),
    ].map((s) => s.telemetry);
    for (const t of [...clients, createGameplanTelemetry(undefined as never), createGameplanTelemetry(trap), createGameplanTelemetry({ endpoint: 5, apiKey: {}, maxQueue: "x" } as never)]) {
      for (const value of strange) {
        const flow = t.workflow(value);
        for (const r of await Promise.all([t.recordModelCall(value), t.trackFeature(value), t.escalate(value), flow.started(), flow.failed(value), flow.recordModelCall(value)])) assert.ok(r.status);
        t.prepare(value, value); t.prepareModelCall(value);
        await t.send(value); await t.send([value]);
        assert.equal(await t.observeModelCall(value, () => 1, () => value), 1);
      }
      await t.flush(); await t.shutdown();
    }
  }
});

test("the key and the events are never in what onError gets", async () => {
  const answers: Answer[] = [status(401), status(500), () => { throw new Error(`Bearer ${KEY} ${SECRET}`); }, () => new Response(KEY), ({ events }) => Response.json({ results: events.map((_, index) => ({ index, status: "rejected", code: KEY, field: SECRET })) })];
  for (const answer of answers) {
    const { telemetry, problems } = setup(answer, { maxRetries: 0 });
    const results = [await telemetry.recordModelCall({ ...call, feature: "support_chat", eventId: "event-secret-id" })];
    assert.ok(problems.length);
    for (const word of [KEY, "Ada", "support_chat", "event-secret-id", "claude"]) assert.ok(!JSON.stringify([problems, results]).includes(word), word);
  }
});

test("pseudonymize: stable, dependent on the secret, fit for sessionRef", async () => {
  const ref = await pseudonymize("ada@example.com", "secret-1");
  assert.match(ref!, /^[0-9a-f]{64}$/);
  assert.equal(ref, await pseudonymize("ada@example.com", "secret-1"));
  assert.notEqual(ref, await pseudonymize("ada@example.com", "secret-2"));
  for (const secret of ["", "  ", undefined as never]) assert.equal(await pseudonymize("ada@example.com", secret), undefined);
  assert.ok(setup(ok).telemetry.prepareModelCall({ ...call, sessionRef: ref }));
});

/* ───────────── found by the audit of Wave 6C ───────────── */

test("under load, immediate events share requests and none is lost", async () => {
  const { telemetry, sent, problems } = setup(async (s, n) => { await wait(20); return ok(s, n); });
  const results = await Promise.all(Array.from({ length: 3000 }, () => telemetry.recordModelCall(call)));
  assert.ok(results.every((r) => r.status === "accepted")); assert.ok(sent.length <= 12, `${sent.length} requests`); assert.equal(new Set(sent.flatMap((s) => s.events.map((e) => e.eventId))).size, 3000); assert.deepEqual(problems, []);
});

test("a Gameplan that never answers holds nobody longer than one try", async () => {
  const { telemetry } = setup(() => new Promise<Response>(() => {}), { timeoutMs: 100, deadlineMs: 5000, pauseMs: 2000 }), waits: number[] = [];
  await Promise.all(Array.from({ length: 30 }, async (_, i) => { await wait(i * 15); const start = performance.now(); const answer = await telemetry.observeModelCall(call, () => "the answer", () => ({ tokens: call.tokens })); assert.equal(answer, "the answer"); waits.push(performance.now() - start); }));
  assert.ok(Math.max(...waits) < 900, `${Math.round(Math.max(...waits))} ms`); assert.ok(waits.filter((ms) => ms < 20).length >= 10, "once the pause began nobody waits");
});

test("something on the way that takes less than Gameplan: halves, until they fit", async () => {
  const { telemetry, sent } = setup((s, n) => (s.events.length > 100 ? new Response("", { status: 413 }) : ok(s, n)), { delivery: "buffered", flushAt: 10_000 });
  for (let i = 0; i < 300; i++) await telemetry.recordModelCall(call);
  assert.deepEqual(await telemetry.flush(), { remaining: 0 }); assert.equal(sent.filter((s) => s.events.length <= 100).reduce((sum, s) => sum + s.events.length, 0), 300);
  const { telemetry: never, codes } = setup(status(413)); assert.deepEqual(await never.recordModelCall(call), { status: "rejected", code: "too_large" }); assert.deepEqual(codes(), ["too_large"]);
});

test("an adapter that leaves something out doesn't lose the call", async () => {
  const { telemetry, sent, problems } = setup(ok);
  await telemetry.observeModelCall({ provider: "acme", model: "m-1" }, () => ({}) as { model?: string }, (r) => ({ model: r.model, tokens: { input: 1, output: 2 } }));
  const e = sent[0].events[0]; assert.ok(e.type === "model.call"); assert.deepEqual([e.model, e.outcome, e.tokens.input], ["m-1", "success", 1]); assert.deepEqual(problems, []);
});

test("an event from a clock that is ahead goes back to whoever stores events", async () => {
  const kept: TelemetryEvent[] = [], early: Answer = (s) => Response.json({ results: s.events.map((e, index) => ({ index, eventId: e.eventId, status: "rejected", code: "in_future" })) });
  const { telemetry } = setup(early, { onUndelivered: (events) => { kept.push(...events); } });
  assert.deepEqual(await telemetry.recordModelCall(call), { status: "failed", code: "in_future" }); assert.equal(kept.length, 1);
});
