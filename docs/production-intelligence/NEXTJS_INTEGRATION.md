# Next.js

Start with the [QUICKSTART](QUICKSTART.md). Use the SDK in route handlers and server actions on the Node runtime.

## One client for the whole server

```ts
// lib/telemetry.ts
import "server-only";
import { createGameplanTelemetry } from "@gameplan/ai-telemetry";

export const telemetry = createGameplanTelemetry({
  endpoint: process.env.GAMEPLAN_TELEMETRY_URL,
  apiKey: process.env.GAMEPLAN_TELEMETRY_KEY,
  onError: (problem) => console.warn("gameplan telemetry", problem.code, problem.field ?? ""),
});
```

`server-only` makes the build fail if a client component imports it. Without the two variables the SDK turns itself off and the application works as before.

## A route

`after` runs when the answer is on its way, so the user never waits for telemetry.

```ts
// app/api/chat/route.ts
import { after } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { fromAnthropic, pseudonymize } from "@gameplan/ai-telemetry";
import { telemetry } from "@/lib/telemetry";

const anthropic = new Anthropic(), model = "claude-haiku-5-5";
const later = (delivery: Promise<unknown>) => after(() => delivery);

export async function POST(request: Request) {
  const { question, userId } = await request.json();
  const flow = telemetry.workflow({ feature: "support_chat", intent: "general", sessionRef: await pseudonymize(userId, process.env.PSEUDONYM_SECRET!) });
  later(flow.started());
  try {
    const message = await flow.observeModelCall(
      { provider: "anthropic", model, waitUntil: later },
      () => anthropic.messages.create({ model, max_tokens: 1000, messages: [{ role: "user", content: question }] }),
      fromAnthropic,
    );
    later(flow.completed());
    return Response.json({ answer: message.content });
  } catch (error) {
    later(flow.failed("provider_error"));
    throw error;
  }
}
```

In real code take `userId` from the session, not from the request body.

## A streamed answer

```ts
import { after } from "next/server";
import OpenAI from "openai";
import { collectOpenAI } from "@gameplan/ai-telemetry";
import { telemetry } from "@/lib/telemetry";

const openai = new OpenAI(), model = "gpt-5.5";

export async function POST(request: Request) {
  const { question } = await request.json(), occurredAt = new Date(), usage = collectOpenAI();
  const stream = await openai.responses.create({ model, input: question, stream: true });
  let done = () => {};
  const finished = new Promise<void>((resolve) => { done = resolve; });
  after(async () => { await finished; await telemetry.recordModelCall({ ...usage.result(), occurredAt, durationMs: Date.now() - occurredAt.getTime(), feature: "writer" }); });

  const text = new TextEncoder();
  return new Response(new ReadableStream({
    async start(controller) {
      try {
        for await (const event of stream) { usage.add(event); if (event.type === "response.output_text.delta") controller.enqueue(text.encode(event.delta)); }
        controller.close();
      } catch (error) { controller.error(error); } finally { done(); }
    },
    cancel() { stream.controller.abort(); done(); },
  }));
}
```

If the user leaves, the call is reported as `incomplete`, with the counts known so far.

## Edge runtime

Only Node is tested. Set `export const runtime = "nodejs"` in routes that report.
