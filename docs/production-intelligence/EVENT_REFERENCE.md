# What to report, and when

The exact fields and limits are in [EVENT_SCHEMA](EVENT_SCHEMA.md). This page is about using them well.

| SDK call | Event | Report it when |
| --- | --- | --- |
| `observeModelCall(meta, call, adapter)` | `model.call` | Around every request to a provider. Failures are reported too |
| `recordModelCall(input)` | `model.call` | After a stream, or when you can't wrap the call |
| `workflow(...).started()` | `workflow.started` | A person's request begins |
| `.completed()` | `workflow.completed` | The person **has what they came for**: the ticket exists, the appointment is booked |
| `.failed(category)` | `workflow.failed` | They don't, and won't |
| `.escalate()` or `escalate(...)` | `human.escalation` | A person takes over |
| `trackFeature({ feature })` | `feature.used` | A feature without a model call was used |

## How it is counted

| | Counted |
| --- | --- |
| Three calls for one ticket | 3 calls, 1 task |
| The same event sent five times | Once (same `eventId`) |
| The same answer under two event ids | Once (same `providerRequestId`, at least 16 characters). A complete report replaces one without token counts |
| A failed attempt and its repeat | 2 calls, 1 retry (`retryOf`). Each keeps its own cost |
| A task that ends twice | Once; the later ending counts |
| A task without an ending | "Left" after two days, and lowers the success rate. Only if the application reports endings at all |
| An event of yesterday that arrives today | Added to yesterday |

A model's answer is not a success. Report `completed` where your own code knows that the work was done.

## Names

`feature` is the part of the product, `intent` is what the person wanted. Both come from the project's list in Gameplan, such as `support_chat` and `order_status`: lowercase, numbers and `_`. Choose 5 to 20 intents that help someone decide something. Never build a name from user text.

## Error categories

`rate_limited`, `overloaded`, `authentication`, `permission`, `invalid_request`, `context_length`, `content_filter`, `timeout`, `network`, `provider_error`, `tool_error`, `validation`, `cancelled`, `other`

`observeModelCall` chooses one from the error's status, code and name. It never reads the message.
