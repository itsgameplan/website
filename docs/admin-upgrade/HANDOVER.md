# Handover

**Current wave:** Wave 2 finished on 16 Dec 2026. Waves 3 to 7 are not started.
**Current task:** none. Wave 1 is committed on `main`. Wave 2 is neither committed nor deployed; it is in the working copy on `main`, on top of `416d1a8`.

## Exact next action

1. Owner reviews and commits Wave 2 on a branch.
2. Follow the migration steps in [WAVE_2_REPORT.md](WAVE_2_REPORT.md), section 6: migrate **before** deploying the app.
3. Start Wave 3 from [MASTER_PLAN.md](MASTER_PLAN.md).

## Read these

| Document | For |
| --- | --- |
| [WAVE_2_REPORT.md](WAVE_2_REPORT.md) | What Wave 2 built, migration, rollback, what is left |
| [TASK_TRACKER.md](TASK_TRACKER.md) | What was done, by whom, files and evidence |
| [TEST_RESULTS.md](TEST_RESULTS.md) | Tests run, measurements, review findings |
| [DECISION_LOG.md](DECISION_LOG.md) | Why |
| [DATABASE_PLAN.md](DATABASE_PLAN.md) | Schema changes and how to make more |
| [FUNCTIONALITY_MATRIX.md](FUNCTIONALITY_MATRIX.md) | State of each area |

Files changed: `git status`; the main ones per task are in the tracker. Failing tests: none.

## Isolated setup

`.env.local` has `DATABASE_TARGET=production`. Set these in the shell first; they win over the file. Never point them at Neon.

```
DATABASE_TARGET=local
LOCAL_DATABASE_URL=postgres://<user>@127.0.0.1:<port>/gameplan_test     (also LOCAL_DATABASE_URL_UNPOOLED)
PRODUCTION_DATABASE_URL= and PRODUCTION_DATABASE_URL_UNPOOLED=          (empty)
BETTER_AUTH_URL=http://localhost:3100   BETTER_AUTH_SECRET=<any 32+ characters>
ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME, DEV_SEED_PASSWORD              (invented)
INTELLIGENCE_AI_PROVIDER=mock   ANTHROPIC_API_KEY=                      (empty)
AWS_ENDPOINT_URL_S3=http://127.0.0.1:9                                  (no real storage)
```

Then: `npm run db:setup`, `npm run db:migrate`, `npx tsx scripts/dev-seed.ts`, `npm run build`, `npx next start -p 3100`, `node --test tests/e2e/workspace.e2e.mjs`. Sign in as `admin@gameplan.example` with the seed password. `sales@gameplan.example` owns some demos. The test clusters were temporary and have been stopped. Conversion under load: `node --import tsx --import ./tests/helpers/register.mjs scripts/race-conversion.ts`.

## Where Wave 3 plugs in

- `project_conversion.accepted_commit` and `accepted_deployment_id`: empty, to be written by `lib/demo-conversion.ts`.
- `deploymentState` in `lib/project-lifecycle.ts`: worked out from the staging and production links today.
- `lib/demo-access.ts`: every demo route goes through it, so new demo routes should too.
- A converted demo can't be deleted; "delete hosting" and "delete the local record" must respect that.
- A demo's link can contain a login; use `withoutLogin` in `lib/demos.ts` for copies a team sees.

## Behaviour the team will notice

- Existing demos have no owner, so sales staff see none until an admin sets one.
- Completed projects must go back to Active or Review before any other status. Only admins reopen a cancelled project.
- A converted demo can't be deleted.

- A contract with no start date has nothing due or overdue; the due day itself is not overdue.
- The contract value can't go below what was collected unless collected is lowered too. Changing currency reverses the old amount in the history.
- Cancelled projects bring no monthly income.
- A project manager may be told to ask an admin when resetting a client's password.
- Making a shared email private again removes its quotes and summaries from the project.

## Remaining limits and risks

- Before going back to an older build, run the rollback statements in [DATABASE_PLAN.md](DATABASE_PLAN.md); otherwise whole teams can open signed contracts.
- The AI prompt does not know the Review status (D-39).

- Not exercised for real: Gmail, Anthropic, object storage, the worker process end to end.
- Local timings only. The gain against Neon is not measured.
- Portal grant and revoke at the same instant, and simultaneous finance saves, were reviewed but not raced on real PostgreSQL.
- Sign-in limits are per server instance and trust the first `X-Forwarded-For` address. 60 wrong tries can still block one client's email for 15 minutes.
- Gmail import stops quietly at `BACKFILL_MAX_MESSAGES` (2,000). Failed AI suggestions can't be retried.
- The project page loads all its tasks at once. Documents stop at 500 per project. The CSV limit of 20,000 rows is untested.
- Index candidates, to add only if a slow query is measured: `project_task(due_at)` and `(assignee_id, due_at)` where not done, `project_activity(created_at desc)`, `project(updated_at desc)` where not archived, `project_collection_event(project_id, currency, created_at)`.

## External dependencies

- `Gameplan-Initial-Plan.json` was not found anywhere; Wave 4 can't be accepted without it. `docs/Gameplan-Platform-Audit.pdf` is not in the repository either.
- No new environment variables so far. Wave 3 needs a GitHub App and Cloudflare credentials from the owner to be tested for real.

## Continuation prompt

> Read CLAUDE.md and docs/admin-upgrade/HANDOVER.md. Waves 1 and 2 are complete. Use the isolated setup, confirm that types, lint, tests and build pass, then implement Wave 3 from MASTER_PLAN.md. Never use the production database.
