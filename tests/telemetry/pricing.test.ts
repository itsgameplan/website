import { strict as assert } from "node:assert";
import { test } from "node:test";
import { decimalToPico, priceBook, priceCall, type Price } from "@/lib/telemetry/pricing";
import { SEED_PRICES } from "@/lib/telemetry/price-list";
import { validateEvent, type ModelCallEvent } from "@/packages/ai-telemetry/src/contract";

/** The cost engine with invented prices, so the results can be worked out by hand. */
const b = BigInt, T0 = Date.parse("2026-01-01T00:00:00Z"), T1 = Date.parse("2026-06-01T00:00:00Z");
const price = (id: string, over: Partial<Price> = {}): Price => ({ id, provider: "acme", model: "m-1", tier: "standard", inputOver: 0, from: T0, to: null, currency: "USD", input: b(2_000_000), output: b(10_000_000), cacheRead: b(200_000), cacheWrite: b(2_500_000), cacheWriteLong: b(4_000_000), units: { webSearch: 10_000 }, regionalPercent: 10, ...over });
const book = priceBook([
  price("old"), price("new", { from: T1, input: b(3_000_000) }), price("new-long", { from: T1, input: b(6_000_000), inputOver: 1000 }),
  price("batch", { tier: "batch", input: b(1_000_000), output: b(5_000_000) }), price("bare", { model: "m-bare", cacheRead: null, units: {}, regionalPercent: null }),
  price("eur", { model: "m-eur", currency: "EUR" }), price("gone", { model: "m-gone", to: T1 }), price("snap", { model: "m-1-2026-02-02", input: b(9_000_000) }),
]);
type Call = Parameters<typeof priceCall>[1];
const call = (tokens: Partial<Call["tokens"]>, over: Partial<Call> = {}): Call => ({ provider: "acme", model: "m-1", tokens: { input: 0, output: 0, ...tokens }, ...over });
const at = "2026-03-01T00:00:00Z", later = "2026-07-01T00:00:00Z";

test("each pile of tokens at its own rate, reasoning not charged again, exact to the last pico", () => {
  const cost = priceCall(book, call({ input: 100, output: 50, cacheRead: 1000, cacheWrite: 10, cacheWriteLong: 1, reasoning: 40 }), at);
  assert.deepEqual(cost, { basis: "ESTIMATED", pico: b(100 * 2_000_000 + 50 * 10_000_000 + 1000 * 200_000 + 10 * 2_500_000 + 4_000_000), currency: "USD", priceId: "old" });
  assert.equal(priceCall(book, call({ input: 1 }), at).pico, b(2_000_000)); // $0.000002
});
test("the price of the moment of the call, and the long-prompt step counts cached tokens too", () => {
  assert.equal(priceCall(book, call({ input: 10 }), at).priceId, "old");
  assert.equal(priceCall(book, call({ input: 10 }), later).priceId, "new");
  assert.equal(priceCall(book, call({ input: 1000 }), later).priceId, "new");
  assert.equal(priceCall(book, call({ input: 1, cacheRead: 1000 }), later).priceId, "new-long");
  assert.equal(priceCall(book, call({ input: 1 }, { model: "m-gone" }), later).basis, "UNPRICED");
});
test("a new base price leaves the long-prompt price alone, and the other way round", () => {
  const steps = priceBook([price("base"), price("long", { inputOver: 1000 }), price("base-2", { from: T1 }), price("other", { model: "m-2" }), price("other-long", { model: "m-2", from: T1, inputOver: 1000 })]);
  const id = (model: string, input: number) => priceCall(steps, call({ input }, { model }), later).priceId;
  assert.deepEqual([id("m-1", 10), id("m-1", 5000), id("m-2", 10), id("m-2", 5000)], ["base-2", "long", "other", "other-long"]);
});
test("unknown model, tier or date is unpriced, never free; missing tokens are missing, not zero", () => {
  for (const c of [call({ input: 5 }, { model: "m-9" }), call({ input: 5 }, { provider: "other" }), call({ input: 5 }, { billing: { tier: "flex" } })]) assert.deepEqual(priceCall(book, c, at), { basis: "UNPRICED", pico: null, currency: null, priceId: null });
  assert.equal(priceCall(book, call({ input: 5 }), "2025-01-01T00:00:00Z").basis, "UNPRICED");
  for (const t of [{ input: null }, { output: null }]) assert.equal(priceCall(book, call(t), at).basis, "MISSING_USAGE");
});
test("a part without a rate makes the cost partial", () => {
  assert.equal(priceCall(book, call({ input: 5, cacheRead: 5 }, { model: "m-bare" }), at).basis, "PARTIAL");
  assert.equal(priceCall(book, call({ input: 5 }, { model: "m-bare", units: { webSearch: 1 } }), at).basis, "PARTIAL");
  assert.equal(priceCall(book, call({ input: 5 }, { model: "m-bare", billing: { regional: true } }), at).basis, "PARTIAL");
  assert.equal(priceCall(book, call({ input: 5, cacheRead: 0 }, { model: "m-bare", units: { webSearch: 0 } }), at).basis, "ESTIMATED");
});
test("batch, region, charges per use, currency, snapshots and the provider's own figure", () => {
  assert.equal(priceCall(book, call({ input: 10 }, { billing: { tier: "batch" } }), at).pico, b(10_000_000));
  assert.equal(priceCall(book, call({ input: 10 }, { billing: { regional: true } }), at).pico, b(22_000_000));
  assert.equal(priceCall(book, call({}, { units: { webSearch: 3 } }), at).pico, decimalToPico("0.03"));
  assert.equal(priceCall(book, call({ input: 1 }, { model: "m-eur" }), at).currency, "EUR");
  assert.equal(priceCall(book, call({ input: 1 }, { modelVersion: "m-1-2026-02-02" }), at).priceId, "snap");
  assert.equal(priceCall(book, call({ input: 1 }, { modelVersion: "m-1-2026-03-03" }), at).priceId, "old");
  assert.equal(priceCall(book, call({ input: 1 }, { model: "m-1@20260303" }), at).priceId, "old");
  assert.deepEqual(priceCall(book, call({ input: null }, { reportedCost: { amount: "0.00123", currency: "EUR" } }), at), { basis: "REPORTED", pico: b(1_230_000_000), currency: "EUR", priceId: null });
  assert.equal(decimalToPico("12.000000000001"), b("12000000000001"));
});
test("the built-in list: no doubles, no zero prices, every amount a whole number of millionths", () => {
  const keys = SEED_PRICES.map((p) => [p.provider, p.model, p.tier, p.inputOver, p.from].join());
  assert.equal(new Set(keys).size, keys.length);
  for (const p of SEED_PRICES) for (const r of p.rates) if (r !== null) assert.ok(r > 0 && Math.abs(r * 1e6 - Math.round(r * 1e6)) < 1e-6, `${p.model} ${r}`);
  const rates = (model: string, tier = "standard", over = 0) => SEED_PRICES.find((p) => p.model === model && p.tier === tier && p.inputOver === over)?.rates;
  assert.deepEqual(rates("claude-opus-5-5"), [4, 0.2, 5, 8, 20]); assert.deepEqual(rates("claude-opus-5-5", "fast"), [8, 0.4, 10, 16, 40]);
  assert.deepEqual(rates("gpt-5.5", "standard", 272_000), [10, 1, null, null, 45]); assert.equal(rates("gpt-6.3-astra", "fast"), undefined);
});

/* ───────────── the event contract ───────────── */

const now = Date.parse("2026-12-16T12:00:00Z");
const good = { schemaVersion: 1, eventId: "evt-00000001", type: "model.call", occurredAt: "2026-12-16T11:00:00+02:00", provider: "acme", model: "m-1", tokens: { input: 1, output: 2 }, outcome: "success" };
const reason = (over: object) => { const r = validateEvent({ ...good, ...over }, now); return r.ok ? "ok" : `${r.rejection.code}:${r.rejection.field ?? ""}`; };
test("an event holds agreed fields only, and unknown tokens stay unknown", () => {
  const r = validateEvent(good, now);
  assert.ok(r.ok); const e = r.event as ModelCallEvent;
  assert.equal(e.occurredAt, "2026-12-16T09:00:00.000Z"); assert.equal(e.tokens.cacheRead, null);
  for (const field of ["prompt", "response", "messages", "email", "project_id", "projectId", "environment", "deploymentId"]) assert.equal(reason({ [field]: "x" }), `unknown_field:${field}`);
  assert.equal(reason({ tokens: { input: 1, output: 2, text: "hi" } }), "unknown_field:tokens.text");
  assert.equal(reason({ "a secret sentence": 1 }), "unknown_field:?"); // a name that isn't one is not repeated
});
test("dates in versions and short database ids are fine", () => {
  const ok = (over: object) => validateEvent({ ...good, ...over }, now).ok;
  for (const modelVersion of ["2024-08-06", "20240806", "claude-sonnet-4@20250514"]) assert.ok(ok({ modelVersion }), modelVersion);
  assert.ok(ok({ interactionId: "4211", workflowId: "7" })); assert.ok(!ok({ eventId: "7" }));
});
test("wrong, personal and out-of-time values are refused", () => {
  assert.equal(reason({ sessionRef: "pat@example.com" }), "invalid_field:sessionRef"); assert.equal(reason({ sessionRef: "0020100123456789" }), "looks_personal:sessionRef");
  for (const model of ["pat@example.com", "pat@example.com:x", "I have a rash"]) assert.equal(reason({ model }), "invalid_field:model"); assert.equal(reason({ intent: "How much is a filling?" }), "invalid_field:intent");
  assert.equal(reason({ occurredAt: "2026-11-01T00:00:00Z" }), "too_old:occurredAt"); assert.equal(reason({ occurredAt: "2026-12-16T12:06:00Z" }), "in_future:occurredAt"); assert.equal(reason({ occurredAt: "2026-12-16" }), "invalid_field:occurredAt");
  assert.equal(reason({ tokens: { input: -1, output: 2 } }), "invalid_field:tokens.input"); assert.equal(reason({ tokens: { input: 1.5, output: 2 } }), "invalid_field:tokens.input"); assert.equal(reason({ tokens: { input: 1, output: 2, reasoning: 3 } }), "invalid_field:tokens.reasoning");
  assert.equal(reason({ schemaVersion: 2 }), "unsupported_version:schemaVersion"); assert.equal(reason({ type: "chat" }), "invalid_field:type"); assert.equal(reason({ reportedCost: { amount: "-1", currency: "USD" } }), "invalid_field:reportedCost.amount");
  for (const raw of [null, [], "x", 1]) assert.ok(!validateEvent(raw, now).ok);
});
