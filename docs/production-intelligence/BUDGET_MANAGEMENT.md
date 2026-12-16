# Budgets, forecasts and warnings

**A budget never stops a client's application.** It only warns.

## Setting one

Project, AI, Budgets, Edit. Possible are a money budget with currency, a token budget, two warning percentages (75 and 90 at first) and the reporting time zone. The token budget, percentages and time zone need edit access to the project; the money budget also needs finance access.

A budget is for one calendar month in the project's time zone, for production only, for all providers and models together. Filters on the screens don't change it. It starts again at 0 each month.

| Used | Shown as |
| --- | --- |
| Below 75% | Within budget |
| From 75% | Approaching budget |
| From 90% | High use |
| Exactly 100% | Budget reached |
| Above 100% | Over budget |

Spending in another currency isn't counted against the budget. The page says how much there was. It causes no warning in the bell, but shows under Needs attention.

## Forecast

> used so far / time gone x length of the month

Example: 120 USD of 200 after 15 of 30 days is 60% used, 80 left, 240 expected, 40 over.

- Time is exact to the second in the project's time zone. So months of 28 to 31 days and the change to summer time work by themselves.
- If the first data came during the month, time counts from that day.
- It assumes that use and prices stay as they are. It knows nothing about weekends or campaigns.
- It contains only what is known. Calls without a price make it too low.

There is no forecast, with the reason shown, when

| Reason | When |
| --- | --- |
| No usage this month yet | No day with data |
| Needs 3 days of data | Fewer than 3 days gone |
| Too few days with usage | Data on fewer than half of the days |
| Data stopped arriving | An application went quiet, or nothing is being monitored |

In the total of all projects, projects without a forecast count with what they have spent so far. The page says how many.

## Warnings

They arrive in the bell like other notifications. The worker checks each project at most every 15 minutes.

| Warning | When | Who |
| --- | --- | --- |
| AI budget | Each level above, once a month | Project members with finance access |
| Heading over the AI budget | The forecast is above the budget, once a month | The same |
| Token budget | Each level, once a month | Members who may edit the project |
| Calls without a known price | From 20 calls and 5% of the month's calls, once a month | The same |
| An application stopped sending | More than 48 hours without data, once per silence | The same |

If no member fits, the owners are told. Passing several levels at once gives one message, about the highest. If the budget is raised so that a level no longer holds, reaching it again gives a new warning. Events that arrive up to three days after a month ended can still give a warning for that month.

## What the provider really charged

Budgets, Provider invoices. Finance staff and admins can add an invoice; project managers with finance access can read it. See [PRICING_ENGINE.md](PRICING_ENGINE.md).
