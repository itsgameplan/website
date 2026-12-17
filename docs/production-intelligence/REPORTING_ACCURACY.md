# How far the figures can be trusted

## Exact

- An event counts once, however often it is sent.
- Daily totals equal the stored events. Checked with 100,000 events on PostgreSQL: calls, tokens and cost were identical.
- Money is added in whole numbers without rounding. Currencies are never mixed.

## Estimated

- **Cost** is tokens times the published price, unless the provider stated it. Discounts, credits, taxes and minimum charges of a contract are unknown. The invoice decides: record it under Budgets to compare.
- **Forecast** continues the average so far. See [BUDGET_MANAGEMENT.md](BUDGET_MANAGEMENT.md).
- **Response times** are within about 1%.

## Missing, and shown as such

| Gap | Shown |
| --- | --- |
| No price for a model | "without a known price". The amount says "At least" |
| The provider gave no token counts | "without token counts" |
| A web search or similar has no price | "counted only in part" |
| The application doesn't report endings, features or sessions | Not available, Not reported |
| An application went quiet | Days are left empty, no forecast, a warning |

## Limits

- Gameplan knows only what applications report. Calls that aren't reported are invisible. Compare with the invoice.
- Events lost in a crash are gone unless the application uses an outbox (see the SDK's README).
- Events older than 30 days are refused, so history can't be loaded later.
- Built-in prices count from 16 December 2026. Earlier calls have no price until an admin adds one with an earlier date.
- Costs depend on what the application reports. An answer cut off without token counts is shown as missing, never as free.
- At most 100 models are named per application; further ones are stored as "other", priced when they arrive under their own name.
- Changing the time zone counts from then on. Earlier days keep their old limits, so the day of the change can be longer or shorter.
- A change on an application that reports late shows after the next calculation, usually within a minute while the worker runs. Without the worker, it waits for the scheduled tick.
- If a request lasts longer than the retention period, it can count twice.
- Small numbers say little. Below 20 cases there is no percentage change, and the pages say when a rate rests on few cases.
- Users can't be counted: applications send no user identifier.
