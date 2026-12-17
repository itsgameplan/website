# Handover

**Current wave:** Wave 7C, the last one, on branch `wave-7c-release`, committed, not merged or deployed. Waves 1 to 7B are merged.
**State, 17 Dec 2026:** release prepared, no known blocker in the code; live checks open. Start with [FINAL_RELEASE_REPORT.md](../release/FINAL_RELEASE_REPORT.md).
**Where:** `lib/telemetry/`, `packages/ai-telemetry/`, `components/admin/production/`; start at [ARCHITECTURE](../production-intelligence/ARCHITECTURE.md).

## Exact next action

1. Done on 2026-12-17 for the schema up to Wave 6C. **Wave 7B adds one index, so run it again.** Run `npm run db:migrate` on production **before** the new version of web server and worker starts (Waves 4, 5 and 6 add tables the pages read).
2. Connect one staging application with the SDK ([QUICKSTART](../production-intelligence/QUICKSTART.md), or give the client project [CLIENT_INTEGRATION_PROMPT](../production-intelligence/CLIENT_INTEGRATION_PROMPT.md)), compare a day with the provider's own usage page, then production.
3. Run `INTELLIGENCE_EVAL_LIVE=1 npm run communication:eval`. Only with 95% precision for automatic tasks or better: set `AI_AUTO_TASKS_ENABLED=true` and try one project.
4. Wave 3 still needs its accounts: [GITHUB_SETUP.md](GITHUB_SETUP.md), [CLOUDFLARE_SETUP.md](CLOUDFLARE_SETUP.md), then the live test in step 7.
5. Measure planning with a real model: `npm run planning:eval` (WAVE_4_REPORT, section 17).

## Read these

| Document | For |
| --- | --- |
| [release/](../release/PRODUCTION_DEPLOYMENT.md), [user-guides/](../user-guides) | Deploying, operating, using |
| [final-review/](../final-review/WAVE_7A_REPORT.md) | Wave 7A: faults, results, what needs a live check |
| [WAVE_6_FINAL_REPORT.md](WAVE_6_FINAL_REPORT.md), [WAVE_6C_ISSUES.md](WAVE_6C_ISSUES.md) | Wave 6 as verified, limits, deployment and rollback |
| [WAVE_6B_REPORT.md](WAVE_6B_REPORT.md), [WAVE_6A_REPORT.md](WAVE_6A_REPORT.md) | What Wave 6 built, what is proven, what is left |
| [production-intelligence/](../production-intelligence/ARCHITECTURE.md) | Guides for AI monitoring |
| [WAVE_5_REPORT.md](WAVE_5_REPORT.md) | What Wave 5 built, what is proven, what is left |
| [WAVE_4_REPORT.md](WAVE_4_REPORT.md) | What Wave 4 built, what is proven, what is left |
| [WAVE_3_REPORT.md](WAVE_3_REPORT.md) | What Wave 3 built, what is proven, what is left |
| [DEPLOYMENT_ARCHITECTURE.md](DEPLOYMENT_ARCHITECTURE.md) | How demo hosting works |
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

## Where demo hosting lives

- `lib/hosting/demo-hosting.ts` records what people want; `reconcile.ts` (the worker) makes Cloudflare match; `read.ts` and `view.ts` feed the pages.
- Anything that changes who may open a demo must call `wakeDemo` (`wake.ts`).
- Anything that shows a demo's link to others must respect `HOSTING_CLOSED` (`read.ts`).
- Every demo route goes through `lib/demo-access.ts`.
- To see it without accounts: start the server with `tests/helpers/fake-providers.ts` in place of `fetch`, as `tests/helpers/wave3.ts` does.

## Behaviour the team will notice

- Archived demos leave the Demos page and close to their guests, plain links included. They are under Archived.
- Deleting a demo moved from the bin icon to the More menu.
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
- Wave 3 needs the owner's GitHub App and Cloudflare account; the variables are in `.env.example`.

## Continuation prompt

> Read CLAUDE.md and docs/admin-upgrade/HANDOVER.md. Waves 1 to 6 are built; Wave 3 awaits its live test, Wave 5 its measurement with Claude, Wave 6 its first real application. Wave 7A is complete; Wave 7C prepared the release (docs/release). Open work is in docs/release/KNOWN_LIMITATIONS.md. Use the isolated setup, confirm that types, lint, tests and build pass, then follow "Exact next action". Never use the production database.
