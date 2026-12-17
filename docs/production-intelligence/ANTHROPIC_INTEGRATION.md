# Anthropic

Start with the [QUICKSTART](QUICKSTART.md).

```ts
import Anthropic from "@anthropic-ai/sdk";
import { collectAnthropic, createGameplanTelemetry, fromAnthropic } from "@gameplan/ai-telemetry";

const telemetry = createGameplanTelemetry({ endpoint: process.env.GAMEPLAN_TELEMETRY_URL, apiKey: process.env.GAMEPLAN_TELEMETRY_KEY });
const anthropic = new Anthropic(), model = "claude-haiku-5-5", messages = [{ role: "user" as const, content: "Hello" }];

// one answer
await telemetry.observeModelCall({ provider: "anthropic", model, feature: "support_chat" }, () => anthropic.messages.create({ model, max_tokens: 500, messages }), fromAnthropic);

// a stream
const usage = collectAnthropic(), occurredAt = new Date();
try {
  for await (const event of anthropic.messages.stream({ model, max_tokens: 500, messages })) usage.add(event);
} finally {
  await telemetry.recordModelCall({ ...usage.result(), occurredAt, feature: "writer" });
}
```

## What is read

- **Tokens:** input, cache reads, cache writes for 5 minutes and 1 hour, output. Thinking is part of the output.
- **Price list:** batch, priority and fast from the answer, and the surcharge for processing in the US.
- **Web searches** are counted and priced. **Code execution** is billed by time, which the answer doesn't state: its cost is marked as partial.
- **Outcome:** `max_tokens` gives `incomplete`, `refusal` gives `refused`.

## Good to know

- The Anthropic client retries by itself (`maxRetries`, 2 by default). Those attempts aren't visible to the SDK: only the final result is reported.
- In a tool loop, every request is a call of its own: report each one, in the same workflow.
- Compaction on Anthropic's side is billed beside the answer, and is added to its tokens.
- The advisor tool uses another model, whose tokens are not in the answer's totals and not reported by the adapter. Report that call yourself if you use it.
- Message Batches: report each result with `fromAnthropic(result.message, { tier: "batch" })`.
- Through Bedrock or Vertex the price differs. Say who is paid, for example `provider: "bedrock"`, and add that provider's prices in Gameplan.
