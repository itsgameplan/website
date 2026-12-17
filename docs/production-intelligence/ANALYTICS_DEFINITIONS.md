# What each figure means

The formulas are in `lib/telemetry/metrics.ts` and tested in `tests/telemetry/metrics.test.ts`. "Not available" always means that there is nothing to calculate from. It is never shown as 0.

## Periods

- Days follow the project's reporting time zone, for all its applications. On the page with all projects, "today" is the admin time zone's.
- This month runs from the first day to today. A period has at most 366 days.
- **Comparison:** whole days only, against the same number of days just before. Today is left out because it isn't over. There is no comparison if the earlier days weren't fully measured, if an application was silent, or with fewer than 20 cases in both periods together.

## Use

| Figure | Definition |
| --- | --- |
| Calls | Calls to a model, failed and repeated ones included. One event id counts once |
| Tokens | Input + read from cache + written to cache + output. Reasoning is part of output and isn't added again |
| Average per call | Tokens of calls with complete counts / those calls |
| Average per day | Tokens / days in the period for which data is known |
| Average per completed task | All tokens / completed tasks, so failed tasks are included |
| Task | One `workflowId`, however many calls. Counted on the day it began |
| Request | One `interactionId` |
| Session | One scrambled session reference. "More than one day" means it was active on two or more days |
| Active AI project | Classified as using AI, with at least one monitored application that has reported |

## Results

| Figure | Definition |
| --- | --- |
| Ended or left | Completed + failed + unfinished tasks. Unfinished: no ending reported and begun before yesterday |
| Tasks completed | Completed / (ended or left) |
| Failed, left unfinished | The same, with failed or unfinished on top |
| Handed to a person | Tasks with a hand-over / all tasks |
| Calls answered | Calls with outcome `success` / all calls |
| Calls failed | Calls with outcome `error` or `timeout` / all calls |
| Usual response time | Median of successful calls |
| Slow responses | 95% of successful calls were at most this slow |

If an application never reports how tasks end, there is no completion rate. An answer from the provider is not proof that the user got what they wanted.

Response times are kept in steps of 2%, so the median and the 95th percentile are within about 1% of the exact value.

With a provider or model selected, tasks, requests and features are not available: one task can use several models.

## What people ask for

Share of all tasks, or of all requests if the application reports no tasks. "New" means first seen in this period, in a project that was already being measured before it. Names that aren't on the project's list are kept together as "Not on the project's list". "Not stated" means the application gave none.

## Money

| Figure | Definition |
| --- | --- |
| Spend | Sum of stated and estimated costs, per currency |
| Average per day | Spend / days gone in the month, or since the first data |
| Per call | Spend / calls with a known cost. Not shown with several currencies |
| Per completed task | All spend / completed tasks |
| Budget used | Spend in the budget's currency / budget, rounded down, so 99.9% never reads as 100% |
| Expected by month end | See [BUDGET_MANAGEMENT.md](BUDGET_MANAGEMENT.md) |

"At least" in front of an amount means that some calls are missing from it. The note below it says how many and why.

## State of the data

| Shown | Meaning |
| --- | --- |
| No application connected | Nothing registered in this environment |
| Waiting for first event | Registered, never reported |
| Receiving data | Something arrived in the last 48 hours |
| Gone quiet | One of the applications has sent nothing for over 48 hours, and it wasn't marked as stopped |
| Monitoring paused, ended | Switched off in Gameplan |
| Events refused | The last thing that arrived was not accepted |
