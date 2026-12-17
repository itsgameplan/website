# Final release report

17 Dec 2026, branch `wave-7c-release`.

## 1. Summary and recommendation

**CONDITIONALLY READY — CONFIGURATION REQUIRED**

The core (sign-in, projects, tasks, finance, demos as links, portal) passes every check here, and no known critical, authorization or financial defect is open. Conditions for deploying the core: backup, migration, the [core settings](ADMIN_SETUP_CHECKLIST.md) and the [checks afterwards](POST_DEPLOYMENT_CHECKLIST.md). Each connected service needs its own live test before the team relies on it. Nobody independent reviewed Waves 7B and 7C.

## 2. Functions

36 capabilities: 28 verified, 7 waiting for outside configuration, 1 partial, none blocked or failed. [Matrix](RELEASE_READINESS_MATRIX.md).

## 3. Waves

| Wave | Result |
| --- | --- |
| 0–1 | Audit; base for permissions, dates and tests |
| 2 | Project life cycle, conversion, sales role |
| 3 | Demos from GitHub to Cloudflare. Live test open |
| 4 | Plan import and revisions. Measurement with Claude open |
| 5 | Messages become suggestions and tasks. Measurement open |
| 6 | Monitoring of AI in clients' products. First real application open |
| 7A | Whole life cycle tested, eight faults fixed |
| 7B | Measured problems fixed; redesign and clean-up partly done |
| 7C | Start check, health address, Node version, rehearsal, documents |

## 4. Incomplete

[KNOWN_LIMITATIONS](KNOWN_LIMITATIONS.md).

## 5. Tests, on the final code

| Check | Result |
| --- | --- |
| `npm test` | 4 + 780 pass, 0 failed, 0 skipped |
| End-to-end on the production build | 13 of 13 |
| TypeScript, Prisma, build, SDK types | Pass |
| Lint | 0 errors, 7 warnings |
| `npm ci` | Dry run only |
| Start without a secret; website; worker | Refused as intended; runs; runs |
| Evaluations with the stand-in | Automatic tasks 88.9%; not a measure of Claude |

Not run: anything with a real provider, and the paid evaluations.

## 6. Open defects

P0 none, P1 none, P2 none. P3: GP-QA-010 and GP-QA-018 ([register](../final-review/ISSUE_REGISTER.md)).

## 7. Security and permissions

Access is checked on the server; all 90 routes were reviewed in Wave 7A. The new health address is public and says only whether the server and database answer. [Security report](../final-review/DEFENSIVE_SECURITY_REPORT.md).

## 8. Performance

Local median 15 to 51 ms per admin page with 540 projects. [Report](../final-review/PERFORMANCE_REPORT.md). Not measured against Neon.

## 9. Database

Ready. One new index since production's last migration. [Guide](DATABASE_MIGRATION_GUIDE.md).

## 10–12. AI, integrations, hosting

Claude key, two models and budgets ([settings](ENVIRONMENT_VARIABLES.md)); [services](EXTERNAL_INTEGRATIONS.md); one web service, one worker, Neon, one bucket ([deployment](PRODUCTION_DEPLOYMENT.md)).

## 13. Your actions

[ADMIN_SETUP_CHECKLIST](ADMIN_SETUP_CHECKLIST.md).

## 14. Costs

- Worker: from 7 USD a month, Render's smallest paid size on 17 Dec 2026. Whether 512 MB is enough was not measured.
- Claude for Gameplan itself: at most the budget, 100 USD a month and 5 USD a day unless changed.
- Neon, storage, Cloudflare and the web service depend on your plans; no estimate.

## 15–17. Activation, rollback, limits

[FEATURE_FLAGS](FEATURE_FLAGS.md), [ROLLBACK_GUIDE](ROLLBACK_GUIDE.md), [KNOWN_LIMITATIONS](KNOWN_LIMITATIONS.md).

## 18. Release decision

Deploy the core once its conditions are met. Then follow the stages one at a time. Keep automatic tasks off until Claude reaches 95% in the live evaluation.
