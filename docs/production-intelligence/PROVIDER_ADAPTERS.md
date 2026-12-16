# Provider adapters

An adapter turns a provider's answer into Gameplan's fields. Code: `packages/ai-telemetry/src/adapters/`. It reads only numbers and identifiers.

| Provider | What is special |
| --- | --- |
| Anthropic | `input_tokens` already leaves out cached tokens. Two kinds of cache writing, five minutes and one hour |
| OpenAI | Its input count includes cached tokens, so they are taken off. Reasoning is part of output |
| Gemini | Thinking tokens come apart from the answer and are added to output. It doesn't name the billing tier: priced as standard |

All three have a version for streams. A stream that breaks off is reported as `incomplete` with unknown counts as `null`.

Counts can't be compared exactly between providers, because each cuts text into tokens in its own way. Compare spend.

## Another provider

Use `defineAdapter` (example in the README). Keep to three rules:

- `input` leaves out cached tokens.
- `output` includes reasoning.
- What isn't known is left out, not 0.

Then an admin adds its prices under Settings, AI prices. Until then its calls show as "without a known price".

The adapters are tested with recorded shapes of answers. No live provider call has been made.
