# Production AI monitoring: how it fits together

Clients' applications report what their AI did. Gameplan stores it, prices it and adds it up per day. The screens read only the daily totals.

```
client application + SDK
   | POST /api/telemetry/v1/events or /batch (key per application)
   v
lib/telemetry/ingest.ts   checks, prices and stores each event once
   |- ai_usage_event      one row per event (deleted after the retention period)
   |- ai_workflow         one row per task
   `- ai_usage_pending    days whose totals must be made again
   v  worker, or the scheduled tick
lib/telemetry/aggregate.ts
   |- ai_usage_daily        calls, tokens, cost
   |- ai_activity_daily     tasks, requests, features, hand-overs
   |- ai_call_detail_daily  response times and reasons for failures
   `- ai_session_day        active sessions (deleted with the events)
   v
lib/telemetry/alerts.ts      warnings
lib/telemetry/reporting.ts   the figures on the screens
```

## Rules

- **Separate from Gameplan's own AI.** Clients' use is never written to `ai_usage_record`, and Gameplan's own use never appears here. Neither can use up the other's budget.
- **The key decides.** Project and environment come from the key, never from the event.
- **A day's totals are always remade from its events**, under a lock per application. So duplicates, late events and two workers at once give the same result.
- **Unknown is not zero.** It is stored as missing and shown as "No data", "Not known" or "Not available".
- **Monitoring is independent of delivery.** Completed projects stay monitored. An archived project accepts nothing until it is restored: its pages are closed, so nobody could take a leaked key back.
- **Nothing here acts on a client's application.** Budgets only warn.

## Where things are

| Part | File |
| --- | --- |
| Tables | `lib/telemetry-schema.ts` |
| Event contract, shared by server and SDK | `packages/ai-telemetry/src/contract.ts` |
| Classification, applications, keys | `lib/telemetry/projects.ts`, `keys.ts` |
| Prices | `lib/telemetry/pricing.ts`, `price-list.ts`, `price-admin.ts` |
| Formulas, without a database | `lib/telemetry/metrics.ts` |
| Budgets and forecasts | `lib/telemetry/budgets.ts` |
| Screens | `components/admin/production/`, `components/admin/ai/` |
| Tests | `tests/telemetry/`, `packages/ai-telemetry/test` |

The background work runs in `scripts/intelligence-worker.ts` together with mail and demo hosting, also when every AI feature is switched off.
