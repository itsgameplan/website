# Events

Version 1. The code that decides is `packages/ai-telemetry/src/contract.ts`; the server and the SDK both use it. Unknown fields are refused, so there is no place for a prompt, an answer or a name.

## Types

| Type | Meaning |
| --- | --- |
| `model.call` | One call to an AI model, failed ones included |
| `workflow.started`, `workflow.completed`, `workflow.failed` | A task of the user, however many calls it takes |
| `human.escalation` | A person took over |
| `feature.used` | A feature was used |

## Fields

| Field | For | Notes |
| --- | --- | --- |
| `schemaVersion` | all | `1` |
| `eventId` | all | 8 to 128 characters. The same id counts once, so retries are safe |
| `occurredAt` | all | ISO 8601 with time zone. At most 30 days old and 5 minutes ahead |
| `workflowId`, `interactionId` | all | Your own ids for a task and for one request. Required for `workflow.*`: `workflowId` |
| `sessionRef` | all | 16 to 128 characters, made up. Never a name, address, phone or account number |
| `feature`, `intent` | all | Names from the project's list, such as `support_chat`. Others are stored as `unlisted` |
| `provider`, `model` | call | Required |
| `modelVersion`, `providerRequestId` | call | Optional. The same answer under two event ids counts once, if the provider's id has 16 characters or more |
| `tokens` | call | `input` and `output` required, `null` when the provider didn't say. `cacheRead`, `cacheWrite`, `cacheWriteLong`, `reasoning` optional |
| `units` | call | `webSearch`, `fileSearch`, `codeExecution`, `mapsGrounding`, `imageGeneration` |
| `billing` | call | `tier`: standard, batch, flex, fast, priority, other. `regional`: true or false |
| `reportedCost` | call | `{ "amount": "0.00123", "currency": "USD" }`, only if the provider states it |
| `outcome` | call | success, incomplete, refused, error, timeout, cancelled |
| `errorCategory`, `durationMs` | all | Fixed list of categories; milliseconds |
| `retryOf` | call | Event id of the failed attempt |

`input`, `cacheRead`, `cacheWrite` and `cacheWriteLong` never overlap. `reasoning` is part of `output`.

## Example

```json
{
  "schemaVersion": 1, "eventId": "0f9d1c3e-6a51-4a0e-9c0e-2f1f3c1f8a10", "type": "model.call",
  "occurredAt": "2026-12-16T10:15:00Z", "workflowId": "claim-1042", "feature": "support_chat", "intent": "order_status",
  "provider": "anthropic", "model": "claude-haiku-5-5",
  "tokens": { "input": 820, "output": 140, "cacheRead": 3000 }, "durationMs": 910, "outcome": "success"
}
```

## Sending

`Authorization: Bearer <key>`, `Content-Type: application/json`, from a server. Browsers can't use it: no CORS headers are sent.

- `POST /api/telemetry/v1/events`: one event. 202 stored, 200 already known, 422 refused.
- `POST /api/telemetry/v1/batch`: `{ "events": [...] }`, at most 500 events and 1 MB. One result per event.

| Status | Meaning | Send again? |
| --- | --- | --- |
| 401 | Key missing, wrong or revoked | No |
| 403 | Monitoring is off | No |
| 413, 415, 422 | Too large, not JSON, not valid | No |
| 429 | More than 6,000 requests or 60,000 events a minute per application | After `Retry-After` |
| 503 | Not stored | Yes, with the same ids |
