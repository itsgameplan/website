# Node servers, workers and functions

Start with the [QUICKSTART](QUICKSTART.md).

## A server that keeps running

Buffered mode: recording returns at once, and events go out in groups.

```ts
import { createServer } from "node:http";
import { createGameplanTelemetry } from "@gameplan/ai-telemetry";

export const telemetry = createGameplanTelemetry({
  endpoint: process.env.GAMEPLAN_TELEMETRY_URL, apiKey: process.env.GAMEPLAN_TELEMETRY_KEY,
  delivery: "buffered", flushIntervalMs: 5000,
  onError: (problem) => console.warn("gameplan telemetry", problem.code),
});
const server = createServer((_request, response) => { response.end("ok"); });

process.once("SIGTERM", async () => {
  // let running requests finish, but not forever
  await Promise.race([new Promise((resolve) => server.close(resolve)), new Promise((resolve) => setTimeout(resolve, 10_000))]);
  await telemetry.shutdown(); // sends what waits: at most about 8 seconds per group
  process.exit(0);
});
```

## A worker or script

The default mode delivers each event before it goes on. End with `shutdown()`.

```ts
import OpenAI from "openai";
import { createGameplanTelemetry, fromOpenAI } from "@gameplan/ai-telemetry";

const telemetry = createGameplanTelemetry({ endpoint: process.env.GAMEPLAN_TELEMETRY_URL, apiKey: process.env.GAMEPLAN_TELEMETRY_KEY });
const openai = new OpenAI(), model = "gpt-5.5";

for (const invoice of ["first", "second"]) {
  await telemetry.observeModelCall({ provider: "openai", model, feature: "invoice_reader" }, () => openai.responses.create({ model, input: invoice }), fromOpenAI);
}
await telemetry.shutdown();
```

## Serverless functions

Use the default mode and give the delivery to the platform's `waitUntil`, or await it. A function can be frozen as soon as it returns.

## One task across several processes

Pass the workflow's id along, for example in the queue message, and continue with it:

```ts
import { createGameplanTelemetry } from "@gameplan/ai-telemetry";
const telemetry = createGameplanTelemetry({ endpoint: process.env.GAMEPLAN_TELEMETRY_URL, apiKey: process.env.GAMEPLAN_TELEMETRY_KEY });

const first = telemetry.workflow({ feature: "claims", intent: "new_claim" });
await first.started();
const job = { workflowId: first.id }; // goes into the queue

const second = telemetry.workflow({ workflowId: job.workflowId, feature: "claims", intent: "new_claim" });
await second.completed();
```

## When every event must arrive

Memory is lost when a process crashes. Store events in your own database and send them from there: see "an outbox" in the [SDK's README](../../packages/ai-telemetry/README.md).
