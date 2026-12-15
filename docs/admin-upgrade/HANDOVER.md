# Handover

**Current wave:** Wave 1 finished on 15 Dec 2026. Waves 2 to 7 are not started.
**Current task:** none. Nothing is committed or deployed; all work is in the working copy on `main`.

## Exact next action

1. Owner reviews and commits Wave 1 on a branch.
2. Rehearse `npm run db:migrate` on a Neon branch of production, then run it on production **before** deploying the app. Without it, discussions fail and AI calls are refused.
3. Start Wave 2 from [MASTER_PLAN.md](MASTER_PLAN.md).

## Read these

| Document | For |
| --- | --- |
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

Then: `npm run db:setup`, `npm run db:migrate`, `npx tsx scripts/dev-seed.ts`, `npm run build`, `npx next start -p 3100`, `node --test tests/e2e/workspace.e2e.mjs`. Sign in as `admin@gameplan.example` with the seed password. The Wave 1 cluster was temporary and has been stopped.

## Behaviour the team will notice

- A contract with no start date has nothing due or overdue; the due day itself is not overdue.
- The contract value can't go below what was collected unless collected is lowered too. Changing currency reverses the old amount in the history.
- Cancelled projects bring no monthly income.
- A project manager may be told to ask an admin when resetting a client's password.
- Making a shared email private again removes its quotes and summaries from the project.

## Remaining limits and risks

- Not exercised for real: Gmail, Anthropic, object storage, the worker process end to end.
- Local timings only. The gain against Neon is not measured.
- Portal grant and revoke at the same instant, and simultaneous finance saves, were reviewed but not raced on real PostgreSQL.
- Sign-in limits are per server instance and trust the first `X-Forwarded-For` address. 60 wrong tries can still block one client's email for 15 minutes.
- Gmail import stops quietly at `BACKFILL_MAX_MESSAGES` (2,000). Failed AI suggestions can't be retried.
- The project page loads all its tasks at once. Documents stop at 500 per project. The CSV limit of 20,000 rows is untested.
- Index candidates, to add only if a slow query is measured: `project_task(due_at)` and `(assignee_id, due_at)` where not done, `project_activity(created_at desc)`, `project(updated_at desc)` where not archived, `project_collection_event(project_id, currency, created_at)`.

## External dependencies

- `Gameplan-Initial-Plan.json` was not found anywhere; Wave 4 can't be accepted without it. `docs/Gameplan-Platform-Audit.pdf` is not in the repository either.
- No new environment variables.

## Continuation prompt

> Read CLAUDE.md and docs/admin-upgrade/HANDOVER.md. Wave 1 is complete. Use the isolated setup, confirm that types, lint, tests and build pass, then implement Wave 2 from MASTER_PLAN.md. Never use the production database.
