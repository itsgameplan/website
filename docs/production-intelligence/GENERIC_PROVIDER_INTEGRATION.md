# Another provider, or your own model

Start with the [QUICKSTART](QUICKSTART.md).

```ts
import { createGameplanTelemetry, defineAdapter } from "@gameplan/ai-telemetry";

const telemetry = createGameplanTelemetry({ endpoint: process.env.GAMEPLAN_TELEMETRY_URL, apiKey: process.env.GAMEPLAN_TELEMETRY_KEY });

type Answer = { id: string; model: string; usage: { prompt_tokens: number; cached_tokens: number; completion_tokens: number } };
const fromMistral = defineAdapter("mistral", (r: Answer) => ({
  model: r.model, providerRequestId: r.id, outcome: "success",
  // this provider counts cached tokens inside the prompt: take them out
  tokens: { input: r.usage.prompt_tokens - r.usage.cached_tokens, cacheRead: r.usage.cached_tokens, output: r.usage.completion_tokens },
}));
const ask = async (): Promise<Answer> => ({ id: "answer-0001", model: "mistral-large", usage: { prompt_tokens: 900, cached_tokens: 400, completion_tokens: 120 } });

await telemetry.observeModelCall({ provider: "mistral", model: "mistral-large", feature: "search" }, ask, fromMistral);
```

## Rules

- **Nothing twice:** `input`, `cacheRead` and `cacheWrite` don't overlap. `reasoning` is a part of `output`.
- **Unknown is not zero:** leave out what the provider doesn't say, or use `null` for input and output. The cost is then shown as incomplete, not too low.
- **Give the answer's id** as `providerRequestId`: the same answer reported twice then counts once.
- **The provider states the cost itself?** Add `reportedCost: { amount: "0.00123", currency: "USD" }`. It is used as it is.
- **Otherwise** an admin adds the model's price under Settings, **AI prices**. Until then tokens are shown and the cost is unknown; calls of recent days get their cost once the price is there.
- Names of providers: lowercase letters, numbers, `_` and `-`.
