# Regression results

17 Dec 2026, on the final code.

| Check | Result |
| --- | --- |
| `npm test` (unit, integration, finance, permissions, SDK, telemetry, migration) | 4 + 774 pass, 0 failed, 0 skipped. 18 new. One of the full runs lost a test file at start: GP-QA-010 |
| `tests/e2e` on the production build | 13 of 13 |
| `npx tsc --noEmit` | No errors |
| `npm run lint` | 0 errors, 7 warnings |
| `npx prisma validate` | Valid |
| `npm run build` | Passes |
| `npm run intelligence:eval` (stand-in) | Expected suggestions in 37 of 44 messages, 5 unwanted ones; 38 and 4 on 15 Dec, before Wave 5 changed the stand-in |
| `npm run communication:eval` (stand-in) | Runs; some wrong automatic tasks remain in mixed-language and contradictory messages |

The evaluations measure the rule-based stand-in, not Claude. Automatic tasks should stay off until the live evaluation reaches 95%.
