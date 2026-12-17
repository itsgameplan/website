# Wave 6C: issue tracker

Findings of the independent reviews of 17 December 2026. P0 critical, P1 important, P2 improvement, P3 minor. No P0 was found.
Tests are in `tests/telemetry/`: `audit` (money), `sdk-delivery`, `server`.

## Money and analytics

| # | | Finding | State |
| --- | --- | --- | --- |
| F1 | P2 | Anthropic compaction tokens were not counted | Fixed, `audit` |
| F2 | P2 | A partial report blocked the complete one for the same answer | Fixed: the complete one replaces it, `audit` |
| F3 | P2 | Calls refused before any work (429, 401) were shown as missing spend | Fixed: basis `NOT_BILLED`, `audit` |
| F4 | P2 | The requested model was priced instead of the one that answered | Fixed, `audit` |
| F5 | P3 | An application's own time zone moved usage to another project day | Fixed: always the project's zone, `audit` |
| F6 | P3 | Comparisons counted silent days as zero | Fixed, `audit` |
| F7 | P3 | "Average per call" mixed complete and incomplete calls | Fixed: new columns, `audit` |
| F8 | P3 | Gaps of projects without finance access qualified the visible amount | Fixed, `audit` |
| F9 | P3 | Labels: tasks under a provider filter, budget under a staging filter | Fixed |

## SDK and intake

| # | | Finding | State |
| --- | --- | --- | --- |
| S1 | P1 | Immediate mode lost events at about 50 a second | Fixed: shared requests, limit 6,000 requests and 60,000 events a minute, `sdk-delivery` |
| S2 | P2 | During an outage many requests waited 8 s each | Fixed: at most one try (3 s), then none, `sdk-delivery` |
| S3 | P2 | One 413 blocked all later events | Fixed: halves, `sdk-delivery` |
| S4 | P2 | Short answer ids that repeat made different calls one | Fixed: only ids of 16 characters or more, `server` |
| S5 | P2 | Keys of an archived project couldn't be stopped | Fixed: they rest until it is restored, `server` |
| S6 | P2 | An adapter that left something out lost the call | Fixed, `sdk-delivery` |
| S7 | P2 | `in_future` was final when recording | Fixed with `onUndelivered`, `sdk-delivery` |
| S8 | P1 | `npm pack` could ship an empty package | Fixed: `prepack` builds. Packed from a clean state, installed in an empty project, loaded with `import` and `require` |
| S9 | P2 | The SIGTERM sample cut off running requests | Fixed |
| S10 | P2 | `redirect: "error"` isn't available everywhere | Fixed: `manual`, 3xx is final |
| S11 | P3 | Node versions without `require(esm)` | Fixed: Node 20.19 or newer |
| S12 | P3 | Error names in streams, empty answers, gzip | Fixed |

## Security and privacy

| # | | Finding | State |
| --- | --- | --- | --- |
| P1 | P1 | Thousands of made-up currencies froze the analytics pages | Fixed: only ISO 4217 currencies, `server` |
| P2 | P2 | Thousands of made-up model names grew permanent tables | Fixed: 100 models per application, the rest is "other", `server` |
| P3 | P2 | Event and answer ids, and model names, could hold personal data | Fixed for ids (scrambled) and for names with nine digits in a row, `server`. Other text in a model name is still stored: documented |
| P4 | P2 | Same as S5 | Fixed |
| P5 | P3 | Scrambled references could be guessed from the database alone | Fixed: keyed with the server's secret, `server` |
| P6 | P3 | More than 10 working keys: the oldest were hidden | Fixed, no test of its own |
| P7 | P3 | The wrong-key limit trusted a header the sender controls | Fixed: the address our own host adds; 403 counts too. The key lookup still comes before the limit |
| P8 | P3 | Budget warnings stayed visible after finance access was withdrawn | Fixed |
| P9 | P3 | AI status "Ended" doesn't stop collection, and nothing says so | Fixed: said next to the field |

## Architecture and database

| # | | Finding | State |
| --- | --- | --- | --- |
| A1 | P1 | One application whose totals failed stopped budget warnings and deletion for all projects | Fixed: every step on its own, `audit` |
| A2 | P2 | Five failing applications kept all other totals waiting | Fixed: a failed one rests 5 to 60 minutes, `audit` |
| A3 | P2 | A very large day is counted again every 30 seconds | Eased: it rests ten times as long as it took. Above roughly 10 million calls a day for one application (estimate) the 60 second limit would be reached |
| A4 | P2 | A migration waiting for one table blocked the site (8 s measured) | Fixed: gives up after 3 s and tries again. Measured again: longest read 1.8 s |
| A5 | P2 | Long overviews took all database connections | Eased: two at a time, the rest wait. A year over very many projects stays slow |
| A6 | P3 | An event sent before and again after this deployment counts twice, because ids are now scrambled | Accepted: no application reports yet |
| A7 | P3 | A wrong key costs one small query even above the limit | Accepted: checking first would also shut out working keys behind the same address |
| A8 | P3 | Looking for calls without a price read the whole table | Fixed: index |
| A9 | P3 | Misleading comment; a query without its provider | Fixed |
| A10 | P3 | `ingest()`, `overview()` and `analytics()` are dense | Open: worth splitting when next changed |

## Screens

| # | | Finding | State |
| --- | --- | --- | --- |
| U1 | P1 | Settings > AI prices crashed as soon as a call without a billing tier had no price | Fixed, `audit` |
| U2 | P2 | "Per call" was empty for days added up before this wave's migration | Fixed: the migration has them added up again |
| U3 | P3 | "Open AI" read like the company; no way forward from an empty AI tab; the address for the SDK wasn't shown with a new key | Fixed |
| U4 | P3 | The Service and Monitoring fields were flat | Fixed |
| U5 | P2 | On a phone, an application card ran off the right edge | Fixed, checked at 375 px |
