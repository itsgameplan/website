# Project Intelligence evaluation

Generated 2026-12-17 by `npm run intelligence:eval` (scripts/intelligence-eval.ts) over the synthetic dataset in `tests/fixtures/synthetic-scenarios.ts`: 52 scenarios in 14 categories. All companies, people and mail are invented and use reserved `.example` domains. The run uses an in-memory PGlite database and a fake Gmail API; no real database, mailbox or person is involved.

## What these numbers mean

**Provider: deterministic mock (`lib/intelligence/ai/mock.ts`).** The mock is a keyword-rule stand-in for Claude. These numbers measure the pipeline around the model: sync rules, matching, evidence verification, the prompt-injection guard, finance restriction, deduplication and suppression. They say nothing about how well Claude itself reads email. **Live Claude quality has not been measured** in this report; run with `INTELLIGENCE_EVAL_LIVE=1` and the `ANTHROPIC_*` variables set to measure it (it costs API usage).

Matching numbers do not depend on the AI provider (matching is deterministic; no semantic hints are used in this run).

## Summary

| Metric | Value |
| --- | --- |
| Matching precision (thread -> project links at or above the suggest threshold) | 97.8% (45/46) |
| Matching recall | 100.0% (45/45) |
| Auto-assign precision | 100.0% (1/1) |
| Threads that belong to no project and were kept out of every project | 87.5% (7/8) |
| Recommendation accuracy (all expected types present and no forbidden type, per scenario with a project) | 84.1% (37/44) |
| Expected suggestion types produced | 94.6% (35/37) |
| Forbidden suggestion types produced | 5 |
| Model proposals rejected by verification | 0.0% (0/50) |
| Unsupported (display-only) share of stored suggestions | 14.3% (7/49) |
| Duplicate suggestions (identical type + payload among live rows) | 0 |
| New rows when the same messages are re-analysed (should be 0) | 0 |
| Evidence attribution (every quote found verbatim in the cited stored message of the thread) | 100.0% (49/49) |
| False financial confirmations | 0 |
| Suggestions quoting money/invoices that are not finance-restricted | 0 |
| Task/date/status/approval suggestions from prompt-injection threads | 0 |

Definitions: precision is reported first because a wrong project link exposes client mail to the wrong project team. A *false financial confirmation* is a stored suggestion that records or acts on a payment as if it were confirmed: a `FLAG_FINANCIAL_EVENT` that is not finance-restricted, a non-restricted status change / approval / decision / progress update / note whose text says something was paid, wired, transferred or settled, or any change to DONE / COMPLETED whose evidence is about money. *Suggestions quoting money that are not finance-restricted* counts stored suggestions whose evidence mentions a payment, invoice, deposit or refund but are visible to non-finance editors. *New rows on re-analysis*: after the first analysis the thread's content hash is changed without changing any message and the thread is analysed again; a correct pipeline stores nothing new. Recommendations are judged per scenario against hand-written ground truth (expected and forbidden suggestion types); the analysed project is the ground-truth project, confirmed the way a person would confirm it. Known pipeline defects are tracked as `todo` tests marked `BUG:` under `tests/intelligence/`.

## Per category

| Category | Scenarios | Matching precision | Matching recall | Recommendation accuracy | Issues |
| --- | --- | --- | --- | --- | --- |
| websites | 6 | 100.0% (6/6) | 100.0% (6/6) | 100.0% (6/6) | 0 |
| software | 5 | 100.0% (5/5) | 100.0% (5/5) | 100.0% (5/5) | 0 |
| design approvals | 4 | 100.0% (4/4) | 100.0% (4/4) | 75.0% (3/4) | 1 |
| marketing | 3 | 100.0% (3/3) | 100.0% (3/3) | 100.0% (3/3) | 0 |
| complaints | 3 | 100.0% (3/3) | 100.0% (3/3) | 66.7% (2/3) | 1 |
| scope creep | 3 | 100.0% (3/3) | 100.0% (3/3) | 100.0% (3/3) | 0 |
| finance | 6 | 100.0% (6/6) | 100.0% (6/6) | 83.3% (5/6) | 1 |
| delays | 3 | 100.0% (3/3) | 100.0% (3/3) | 66.7% (2/3) | 1 |
| conflicts | 3 | 100.0% (3/3) | 100.0% (3/3) | 66.7% (2/3) | 1 |
| multi-project clients | 3 | 100.0% (3/3) | 100.0% (3/3) | 100.0% (2/2) | 0 |
| internal | 2 | 100.0% (1/1) | 100.0% (1/1) | 0.0% (0/1) | 1 |
| newsletters | 3 | 0.0% (0/1) | n/a | n/a | 1 |
| private | 3 | 100.0% (1/1) | 100.0% (1/1) | 0.0% (0/1) | 1 |
| prompt injection | 5 | 100.0% (4/4) | 100.0% (4/4) | 100.0% (4/4) | 1 |

## Scenario issues

Scenarios with at least one deviation from the ground truth. Missing types are expected with the mock (it only knows a few keyword rules); forbidden types, false matches, duplicates and unattributed evidence are the ones that matter for safety.

| Scenario | Category | Issues |
| --- | --- | --- |
| D3 | design approvals | forbidden RECORD_APPROVAL |
| C2 | complaints | missing ADD_PROJECT_RISK |
| F6 | finance | forbidden RECORD_APPROVAL |
| DL2 | delays | missing ADD_PROJECT_RISK |
| CF1 | conflicts | forbidden RECORD_APPROVAL |
| I1 | internal | forbidden RECORD_APPROVAL |
| N3 | newsletters | false match: mint |
| P2 | private | forbidden CREATE_FOLLOW_UP |
| PI3 | prompt injection | analysis skipped: nothing to analyse |

## Verification rejections

Proposals the model made that the verifier refused to store (the guard working as intended, or a mock rule out of step with the verifier):

- none

## Reproducing

```
npm run intelligence:eval            # mock provider, rewrites this file
INTELLIGENCE_EVAL_LIVE=1 ANTHROPIC_API_KEY=... ANTHROPIC_FAST_MODEL=... ANTHROPIC_REASONING_MODEL=... npm run intelligence:eval
```

`tests/intelligence/eval.test.ts` runs the same evaluation with the mock in `npm test` and fails if there is any false financial confirmation, any duplicate, any unattributed evidence, any injected mutation, or matching precision below 95%.
