# OpenAI

Start with the [QUICKSTART](QUICKSTART.md). `fromOpenAI` reads both the Responses API and Chat Completions.

```ts
import OpenAI from "openai";
import { collectOpenAI, createGameplanTelemetry, fromOpenAI } from "@gameplan/ai-telemetry";

const telemetry = createGameplanTelemetry({ endpoint: process.env.GAMEPLAN_TELEMETRY_URL, apiKey: process.env.GAMEPLAN_TELEMETRY_KEY });
const openai = new OpenAI(), model = "gpt-5.5";

// one answer
await telemetry.observeModelCall({ provider: "openai", model, feature: "support_chat" }, () => openai.responses.create({ model, input: "Hello" }), fromOpenAI);

// a Chat Completions stream: without include_usage there are no token counts at all
const usage = collectOpenAI(), occurredAt = new Date();
try {
  const stream = await openai.chat.completions.create({ model, messages: [{ role: "user", content: "Hello" }], stream: true, stream_options: { include_usage: true } });
  for await (const chunk of stream) usage.add(chunk);
} finally {
  await telemetry.recordModelCall({ ...usage.result(), occurredAt, feature: "writer" });
}
```

## What is read

- **Tokens:** OpenAI counts cached tokens inside the input; the SDK takes them out, so nothing is counted twice. Reasoning is part of the output.
- **Price list:** standard, flex and fast from `service_tier`. One it doesn't know is stored as `other` and gets no price.
- **Web search, file search, code interpreter and image generation** are counted from the answer of the Responses API.
- **Outcome:** `length` or `max_output_tokens` gives `incomplete`, the content filter gives `refused`.

## Good to know

- The OpenAI client retries by itself. Those attempts aren't visible: only the final result is reported.
- Batch API: report each result with `fromOpenAI(body, { tier: "batch" })`.
- Azure: say `provider: "azure"` and add its prices in Gameplan.
- A model without a price shows its tokens, and its cost as unknown. Settings, **AI prices** lists such models.
