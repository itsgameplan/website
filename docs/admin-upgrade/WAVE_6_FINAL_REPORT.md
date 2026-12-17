# Wave 6: final report

17 December 2026. Covers 6A (intake, prices, SDK), 6B (screens, budgets, warnings) and 6C (verification). Everything here was tested with made-up data on a local PostgreSQL 18 or an in-memory database. No client application reports yet, no AI provider was called, and nothing was published or deployed.

States used: **Verified** = built and tested. **Needs setup** = built, but depends on something outside this repository. **Partial** = part is missing. **Blocked** = can't go on.

## 1. Executive summary

Gameplan can register a client's AI application, receive its usage, calculate costs, show them per project, and warn about budgets. The whole way was run over real HTTP with an example application: every figure equalled the one worked out by hand.

The independent reviews and the browser check of 6C found no critical fault. They did find several important ones, among them events lost under load, a page that crashed, and a way to freeze the analytics pages. All findings, their priority and their state are in [WAVE_6C_ISSUES.md](WAVE_6C_ISSUES.md).

## 2. Completed functionality

| Area | State |
| --- | --- |
| AI yes or no, and its level, per project; also when creating one | Verified |
| Applications, keys, key replacement with overlap, revoking | Verified |
| Intake: duplicates, late and unordered events, limits | Verified |
| Costs, price list, later pricing of unknown models, currencies | Verified |
| Daily totals, overview of all projects, six views per project | Verified |
| Budgets, forecast, warnings, provider invoices | Verified |
| SDK for Node and Next.js; adapters for Anthropic, OpenAI, Gemini, others | Verified against recorded or simulated answers; **needs setup** for real ones |
| Guides and the prompt for client projects | Verified: every code sample is type-checked against the SDK |
| A real client application | **Needs setup** |

## 3. Production intelligence architecture

Application → SDK → `/api/telemetry/v1` → `ai_usage_event` → the existing worker → daily totals → screens and warnings. A day's totals are always remade from its events under a lock, so repeats and two workers give the same result. Gameplan's own AI spending stays in `ai_usage_record` and is never mixed in; a test guards this. Details: [ARCHITECTURE](../production-intelligence/ARCHITECTURE.md).

## 4. SDK architecture

`packages/ai-telemetry`, private, ES module, no dependencies. It runs on the server only, sends counts and never text, and returns or throws exactly what the AI call did. New in 6C: events recorded while four requests are under way share the next one; a batch that is too large for something on the way is halved; during an outage nobody waits longer than one try; `npm pack` builds first.

## 5. Integration example results

[`packages/ai-telemetry/example`](../../packages/ai-telemetry/example) simulates a client's assistant: two support chats, a ticket with three calls, a search, a failing provider with one repeat, and a hand-over. Everything is sent twice. Test: `tests/e2e/telemetry-roundtrip.e2e.mjs`.

| | Expected by hand | Shown |
| --- | --- | --- |
| Calls / tokens | 9 / 149,500 | 9 / 149,500 |
| Cost | 0.6267 USD | 0.6267 USD |
| Tasks, completed, failed | 6, 5, 1 | 6, 5, 1 |
| Hand-overs, repeats, sessions | 1, 1, 3 | 1, 1, 3 |
| Second delivery | 23 duplicates | 23 duplicates |

The staging application doesn't appear under Production. A project manager from outside gets 404, a signed-out visitor 401. After its key was revoked, the next event was refused at once and the application kept working.

## 6. Financial accuracy findings

- 100,000 input and 20,000 output tokens at 3 and 15 USD per million cost exactly 0.60 USD.
- Amounts are stored in trillionths of a currency unit. One token of a very cheap model and 2,000 calls at the size limit add up without rounding.
- 1,500 random calls over two months: events, days, models and both months agree to the last digit.
- In the demo data on PostgreSQL, the totals of every application and day equalled a separate count of the events.
- Nine faults were found and fixed (F1 to F9), for example the tokens of Anthropic's own summarising were missing, and calls refused before any work looked like missing spend.

Costs are estimates from list prices. The provider's invoice decides, and can be entered next to them.

## 7. Analytics accuracy findings

Sums on the overview matched their rows and the database. Corrected: averages now divide like by like; a comparison with silent days is not shown; one time zone per project; gaps of projects whose finance someone may not see no longer mark the amount they do see. Days totalled before this migration are totalled again by the worker.

## 8. Performance benchmarks

Measured on one Windows 11 laptop with the database on the same machine. Network time to a hosted database comes on top. Repeat with `scripts/telemetry-bench.ts`.

| Events | Intake, one sender | Totals of the day | Project page, median / P95 |
| --- | --- | --- | --- |
| 1,000 | 0.1 s | 22 ms | 2 / 2 ms |
| 10,000 | 0.8 s | 88 ms | 2 / 3 ms |
| 100,000 | 7.4 s | 1.0 s | 2 / 2 ms |

| | |
| --- | --- |
| Intake, 8 senders | about 39,000 events a second; batch of 500: 98 ms median, 125 ms P95; single event 3 / 4 ms |
| 24,000 sends of the same 2,000 events from 12 senders at once | exactly 2,000 stored |
| Queries | 12 for a project's page, 11 for the overview, whatever the number of events |
| Overview, 30 days / a full year, by number of projects | 300: 0.3 / 2.0 s; 807: 0.9 / 5.2 s; 1,212: 1.3 / 8.6 s |
| SDK | 13 µs per call (P95 20 µs, worst 0.9 ms); 39 MB for 10,000 waiting events; 10,000 sent in 22 ms |

Page times are for the server's answer. Drawing in the browser was looked at, not timed.

## 9. Privacy and authorization findings

Confirmed by the review: 14 kinds of user on 14 requests got exactly the access intended; keys work for one application only and are stored as fingerprints; clients' users can't reach any AI spending; unknown fields such as a prompt are refused.

Fixed in 6C: every id an application sends is scrambled with the server's secret; made-up currencies are refused; at most 100 model names per application; keys of archived projects rest; budget warnings disappear with finance access.

Remaining: a model name is stored as sent, so an application could put other text there. Names with nine digits in a row are replaced.

## 10. Defects identified and corrected

See [WAVE_6C_ISSUES.md](WAVE_6C_ISSUES.md).

## 11. Database migration requirements

`npm run db:migrate` before the new version starts. It adds three columns to `ai_usage_daily`, allows the cost state `NOT_BILLED`, and marks days for the worker to total again. It can be repeated and deletes nothing. Run locally twice on an empty database, on one with data, and while a table was in use: it gives up after 3 seconds and tries again, up to 20 times. It must run **before** the new version starts, which can't show its pages or store some events without it. **Not run on production.**

## 12. Required environment variables

Gameplan needs no new ones. `BETTER_AUTH_SECRET` now also scrambles references: if it changes, events sent again after the change count as new ones, and sessions can't be linked to earlier ones.

Client application, on its server only: `GAMEPLAN_TELEMETRY_URL` and `GAMEPLAN_TELEMETRY_KEY`.

## 13. External configuration requirements

- The background worker, or a regular call of `/api/internal/intelligence/tick`, must run; otherwise totals stand still.
- The price list needs a look at the providers' price pages now and then (Settings > AI prices).

## 14. Known limitations

- No real provider answer and no real client application was tested. Only Node is tested; other runtimes are not.
- A call cut off without token counts is shown as missing. Some providers charge for it.
- After a temporary price ends, calls have no price until a new one is entered.
- Server-side tool loops that cross a price step, and blocked Gemini prompts, may be priced slightly wrong or shown as missing. Not tested.
- Limits per minute count per server process.
- A warning mail or message outside Gameplan is not sent; warnings are notifications in the workspace.
- Screen readers were not tried, and crashes of the worker in the middle of its work were not provoked on real PostgreSQL; its totals are made in one transaction.
- The overview for a whole year gets slow with many hundreds of projects.

## 15. Remaining issues

Rows marked open, eased or accepted in [WAVE_6C_ISSUES.md](WAVE_6C_ISSUES.md). None is P0 or P1.

**Who reviewed what.** Finance, SDK and reliability, security and privacy, and architecture with database and code quality were reviewed by four separate reviewers who hadn't written the code. Screens and regression were checked by the author of the corrections.

## 16. Deployment checklist

1. Back up the database or note a restore point.
2. `npm run db:migrate` against production. Done on 2026-12-17: no row count changed.
3. Deploy web server and worker.
4. Open Settings > AI prices and Intelligence > Production.
5. Register one **staging** application, send events, and compare one day with the provider's usage page.
6. Only then production.

## 17. Rollback instructions

Go back to the previous version; the new columns can stay. First run this, so that the older version shows these calls as missing instead of leaving them out of its counts:

```sql
UPDATE ai_usage_event SET cost_basis='MISSING_USAGE' WHERE cost_basis='NOT_BILLED';
```

To stop only the intake, set Monitoring of the applications to Ended. Client applications go on working without Gameplan.

## 18. Readiness for Wave 7

Yes for starting Wave 7. Before relying on the figures for a client, do step 5 of the checklist.
