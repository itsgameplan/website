# Wave 6B: Production Intelligence

16 December 2026, branch `wave-6a-production-telemetry`, together with Wave 6A. Not committed, not deployed. Tested with made-up data only: no real client application reports yet.

## Screens

| Screen | Address |
| --- | --- |
| All projects | `/admin/intelligence/production` |
| One project: Overview, Usage, Behaviour, Performance, Budgets, Deployments | `/admin/projects/<id>?tab=ai&view=...` |
| Summary "AI in production" | Overview tab of a project that uses AI |

Intelligence now has two halves, Internal and Production. The existing pages are unchanged otherwise. User guide: [DASHBOARD_GUIDE](../production-intelligence/DASHBOARD_GUIDE.md).

## Formulas, assumptions, forecast

- Every figure: [ANALYTICS_DEFINITIONS](../production-intelligence/ANALYTICS_DEFINITIONS.md)
- Budgets, forecast, warnings: [BUDGET_MANAGEMENT](../production-intelligence/BUDGET_MANAGEMENT.md)
- What can and can't be trusted: [REPORTING_ACCURACY](../production-intelligence/REPORTING_ACCURACY.md)

The code is in `lib/telemetry/metrics.ts` (formulas), `budgets.ts`, `alerts.ts` and `reporting.ts`.

## Permissions

Use and performance: anyone who may open the project. Money, money budgets and their warnings: finance access. Details: [PERMISSION_MATRIX](PERMISSION_MATRIX.md). Checked against the running site with an admin, two project managers, a member, a finance person and a salesperson.

## Database

New: `ai_call_detail_daily`, `ai_session_day`, `ai_alert`; new columns on `ai_usage_daily`, `project_ai_config` and `ai_cost_reconciliation`. See [DATABASE_PLAN](DATABASE_PLAN.md). **Run `npm run db:migrate` before the new build starts.**

## Measured

PostgreSQL 18 on one Windows computer, `scripts/telemetry-bench.ts`:

| What | Result |
| --- | --- |
| 24,000 sends of the same 2,000 events from 12 senders at once | exactly 2,000 calls |
| Intake of 100,000 events in batches of 500 | 34,000 events a second; batch 113 ms median, 148 ms P95 |
| One event alone | 6 ms median, 8 ms P95 |
| Adding up a day with 100,000 calls | 1.5 s |
| Totals compared with the events | calls, tokens and cost identical |
| Page with 405 projects, 30 days, 1.17 million daily rows | 0.56 s median, 488 KB |
| The same, a whole year | 3.2 s median |
| One project with 100,000 events in the period | 6 ms median, 13 ms P95 |

Pages read daily totals, never single events. Neon and real networks were not measured.

## Checks

| Check | Result |
| --- | --- |
| TypeScript | clean |
| Lint | 0 errors, 6 warnings (in older files) |
| `npm test` | 727 passed, 0 failed |
| Production build | passes |
| `tests/e2e` on a local server | 10 of 10 |
| Browser | 1440, 1280, 768 and 375 px, no sideways scrolling, no console errors |

The 25 acceptance tests are covered by `tests/telemetry/{metrics,reporting,rows,server,pricing}.test.ts`, the e2e run (existing Intelligence) and the browser check (mobile and desktop).

## Review

Delegated to separate agents: the charts, the security review of Wave 6A (12 findings) and an independent final review of 6B (11 findings). The other roles in the brief were done in one session. All findings are fixed or listed as limits. The main ones from the final review:

- Billing tier and region were not stored, so a batch call could later get the standard price.
- An application that never reports endings lowered the completion rate of all others.
- Periods without data showed 0 in some places.
- Lowering a budget in July could warn about June.

While fixing these, the benchmark found that adding up a busy day could take minutes when PostgreSQL's statistics were old. That is fixed and was tested with deliberately wrong statistics.

## Limits

- No real provider answer and no real client application has been tried.
- Built-in prices count from 16 December 2026; earlier calls have no price until an admin adds one.
- Budgets count one currency. Spending in another is pointed out but causes no warning in the bell.
- A change in spend is hidden when more than 1% of the calls in either period lack a full price.
- A whole year over 400 projects takes about three seconds.
- Invoices are typed in by hand. Users can't be counted.
- Charts were not tried with a screen reader or on a touch screen.

## Ready for Wave 6C

Yes. `overview()` and `analytics()` in `reporting.ts` return finished, permission-checked figures with the gaps named. An assistant should answer from these and not from the tables.
