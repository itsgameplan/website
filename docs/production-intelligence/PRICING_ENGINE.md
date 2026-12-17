# Prices

Code: `lib/telemetry/pricing.ts`. Built-in prices: `price-list.ts`, read from the providers' pages on 16 December 2026 and valid from that day.

## How a call is priced

1. If the provider stated the cost, that is used (`REPORTED`).
2. Otherwise the price valid at the time of the call is looked up by provider, model and billing tier: first for the model that answered (exact snapshot, then without its date), then for the model that was asked for.
3. Prompt size matters where the provider has steps.
4. Tokens x rate, per pile, in whole millionths of a millionth. Nothing is rounded before amounts are added.

| Basis | Meaning | Counted as |
| --- | --- | --- |
| `REPORTED` | Stated by the provider | The amount |
| `ESTIMATED` | Every part has a price | The amount |
| `PARTIAL` | One part has no price, for example a web search | The known part, so too low |
| `UNPRICED` | No price for this model, tier and date | Nothing, and shown as missing |
| `NOT_BILLED` | The provider refused the call before any work (too many requests, overloaded, wrong key, invalid request) and reported no tokens | Nothing, and not shown as a gap |
| `MISSING_USAGE` | No token counts | Nothing, and shown as missing |

## Changing prices

Admins do this under Settings, AI prices. A price is never edited: a new one with a later date is added. **Recorded amounts never change.** Only calls that had no price are filled in, once a price covers their date.

## Currencies

Each amount keeps the currency of its price. Currencies are never converted or added together. Spending in another currency than the budget is shown beside it and not counted against it.

## Invoices

Under Budgets, finance staff can record what the provider charged for a month. It is stored next to the calculated amount with the number of calls that weren't fully counted. The estimates stay as they are. A month can only be compared once all its days are added up.

## Not known

OpenAI fast, flex and regional prices and Gemini search have no confirmed price. Those calls show as unpriced or partial.
