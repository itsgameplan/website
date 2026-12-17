# Gemini

Start with the [QUICKSTART](QUICKSTART.md). The provider is called `google`.

```ts
import { GoogleGenAI } from "@google/genai";
import { collectGemini, createGameplanTelemetry, fromGemini } from "@gameplan/ai-telemetry";

const telemetry = createGameplanTelemetry({ endpoint: process.env.GAMEPLAN_TELEMETRY_URL, apiKey: process.env.GAMEPLAN_TELEMETRY_KEY });
const gemini = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }), model = process.env.GEMINI_MODEL!;

// one answer
await telemetry.observeModelCall({ provider: "google", model, feature: "search" }, () => gemini.models.generateContent({ model, contents: "Hello" }), fromGemini);

// a stream
const usage = collectGemini(), occurredAt = new Date();
try {
  for await (const chunk of await gemini.models.generateContentStream({ model, contents: "Hello" })) usage.add(chunk);
} finally {
  await telemetry.recordModelCall({ ...usage.result(), occurredAt, feature: "writer" });
}
```

## What is read

- **Tokens:** cached tokens are taken out of the prompt count, tokens of tool results are added to the input, and thoughts to the output. That is how Google charges them.
- **Google Search and Maps** grounding are counted per answer.
- **Outcome:** `MAX_TOKENS` gives `incomplete`; `SAFETY` and similar give `refused`.

## Good to know

- Gemini doesn't say which price list applied: calls are priced as standard. For batch calls, use `fromGemini(answer, { tier: "batch" })`.
- Through Vertex AI, say `provider: "vertex"` and add its prices in Gameplan.
