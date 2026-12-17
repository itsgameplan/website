# @gameplan/ai-telemetry

Reports the AI usage of your application to Gameplan: which model, how many tokens, how it ended, which feature. Never prompts, answers or personal data: the SDK copies a fixed list of fields and leaves everything else where it is. Server only, Node 20.19 or newer, no dependencies.

Nothing in the SDK throws into your application. If it is set up wrongly it turns itself off and tells `onError` once.

```ts
import { createGameplanTelemetry, fromAnthropic } from "@gameplan/ai-telemetry";

export const telemetry = createGameplanTelemetry({
  endpoint: process.env.GAMEPLAN_TELEMETRY_URL,   // https://.../api/telemetry/v1
  apiKey: process.env.GAMEPLAN_TELEMETRY_KEY,     // never in a NEXT_PUBLIC_ variable
  onError: (problem) => console.warn("telemetry", problem.code, problem.field ?? ""),
});
```

Create it once per process, not per request.

## Next.js route

`after` delivers when the response is already on its way, so your user doesn't wait for it.

```ts
import { after } from "next/server";

export async function POST(request: Request) {
  const { question } = await request.json();
  const message = await telemetry.observeModelCall(
    { provider: "anthropic", model: MODEL, feature: "support_chat", waitUntil: (delivery) => after(() => delivery) },
    () => anthropic.messages.create({ model: MODEL, max_tokens: 1000, messages: [{ role: "user", content: question }] }),
    fromAnthropic,
  );
  return Response.json({ answer: message.content });
}
```

Events that are recorded while four requests are under way travel together in the next one.

`observeModelCall` returns or throws exactly what the call did. Without `waitUntil` it returns after the delivery. A failed call is reported with a category made from its status, code and name; the message is not read.

## Node server

Buffered mode sends in groups, at `flushAt` events or `flushIntervalMs` after the first one that waits.

```ts
const telemetry = createGameplanTelemetry({ endpoint, apiKey, delivery: "buffered", flushIntervalMs: 5000 });

process.once("SIGTERM", async () => {
  // let running requests finish, but not forever
  await Promise.race([new Promise((resolve) => server.close(resolve)), new Promise((resolve) => setTimeout(resolve, 10_000))]);
  await telemetry.shutdown();
  process.exit(0);
});
```

## Worker

```ts
for await (const job of jobs) {
  const response = await openai.responses.create(job.request);
  await telemetry.recordModelCall({ ...fromOpenAI(response), feature: "invoice_reader" });
}
await telemetry.shutdown();
```

## Serverless function

Use the default immediate mode, and await the result or hand it to the platform's `waitUntil`. A function may be frozen as soon as it returns, and timers then stop too.

```ts
export default {
  async fetch(request, env, context) {
    const response = await gemini.models.generateContent(body);
    context.waitUntil(telemetry.recordModelCall({ ...fromGemini(response), feature: "search" }));
    return Response.json(answer(response));
  },
};
```

## Streaming

```ts
const usage = collectOpenAI();
try {
  for await (const chunk of stream) { usage.add(chunk); write(chunk); }
} finally {
  await telemetry.recordModelCall({ ...usage.result(), feature: "writer" });
}
```

A stream that breaks off gives what is known, with outcome `incomplete` and unknown counts as `null`. For Chat Completions set `stream_options: { include_usage: true }`, or there is no usage at all.

## Adapters

`fromAnthropic`, `fromOpenAI` (Responses and Chat Completions), `fromGemini`, and `collectAnthropic`, `collectOpenAI`, `collectGemini` for streams. Say what the answer can't: `fromOpenAI(response, { tier: "batch", model: "the-alias-you-asked-for", regional: true })`. `limitations` in the result says in words what the provider left out; it isn't sent.

Another provider:

```ts
const fromMistral = defineAdapter("mistral", (r: MistralResponse) => ({
  model: r.model, providerRequestId: r.id, outcome: "success",
  tokens: { input: r.usage.prompt_tokens, output: r.usage.completion_tokens },
}));
```

`input` must not include cached tokens, and `output` must include reasoning. Leave out what you don't know: that is not the same as 0.

## Workflows

```ts
const flow = telemetry.workflow({ feature: "claims", intent: "new_claim", sessionRef: await pseudonymize(user.id, process.env.PSEUDONYM_SECRET!) });
await flow.started();
try {
  const message = await flow.observeModelCall({ provider: "anthropic", model: MODEL }, callModel, fromAnthropic);
  if (needsPerson(message)) await flow.escalate();
  await flow.completed();
} catch (error) {
  await flow.failed("provider_error");
  throw error;
}
```

To continue in another process, pass the same `workflowId`. `telemetry.trackFeature({ feature: "export_pdf" })` reports use without a model.

## Nothing may be lost: an outbox

Memory is gone when a process crashes. If every event counts, store it in your own database, in the same transaction as the work, and send from there.

```sql
CREATE TABLE telemetry_outbox (
  id text PRIMARY KEY,
  event jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
```

```ts
const event = telemetry.prepareModelCall({ ...fromAnthropic(message), feature: "claims" });
if (event) await tx.query("INSERT INTO telemetry_outbox (id, event) VALUES ($1, $2)", [event.eventId, event]);

// in a worker
for (;;) {
  const { rows } = await db.query("SELECT id, event FROM telemetry_outbox ORDER BY created_at LIMIT 200");
  const results = await telemetry.send(rows.map((row) => row.event));
  // one result per event, in the same order
  const done = rows.filter((_, i) => ["accepted", "duplicate", "rejected"].includes(results[i].status)).map((row) => row.id);
  await db.query("DELETE FROM telemetry_outbox WHERE id = ANY($1)", [done]);
  if (rows.length < 200 || !done.length) await sleep(30_000);
}
```

`accepted`, `duplicate` and `rejected` are final (a rejected event will never be valid; see `onError`). Keep `failed` and `disabled`. An event from a clock that runs ahead is `failed` with `in_future`, because it becomes valid by itself. Two workers that send the same row do no harm: an event id counts once. Gameplan refuses events older than 30 days.

## When Gameplan is unreachable

| What | Default |
| --- | --- |
| One try (`timeoutMs`) | 3 s |
| Retries (`maxRetries`) on 408, 429, 5xx, timeout, network | 2, with the same event ids |
| One delivery in total (`deadlineMs`) | 8 s |
| Pause after three failed tries in a row, or a refused key (`pauseMs`) | 30 s: events wait in memory and your calls don't |
| Events kept in memory (`maxQueue`) | 1000, the oldest go first |

With `onUndelivered(events)` you take over what couldn't be delivered, for example into the outbox above; the SDK then forgets it. It is waited for, at most `timeoutMs` on top of the deadline.

## Limits to know about

- A crash, a kill or a frozen function loses what is only in memory: events with status `queued` or `failed`. Only an outbox prevents that.
- Waiting events go out with the next event, `flush()` or the buffered timer. In immediate mode there is no timer.
- `success` means that the provider answered, not that the answer was good.
- Costs are calculated by Gameplan. The SDK knows no prices.
- Redirects are not followed, so that the key can't travel to another host. Only Node is tested.
- `pseudonymize` with the same secret gives the same reference, so events of one person can be linked to each other. Keep the secret to yourself.
