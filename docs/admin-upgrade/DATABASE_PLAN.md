# Database plan

## Who owns the schema

| Tables | Defined in | Applied by |
| --- | --- | --- |
| `user`, `session`, `account`, `verification` | Better Auth | `db:setup` (Better Auth migrations) |
| `form_message`, reply and inbox status columns | `lib/messages.ts`, `lib/message-inbox.ts` | `db:setup` (status also `db:migrate`) |
| `app_user_role` | `lib/roles-schema.ts` | `db:migrate` |
| `project`, `project_member`, `project_milestone`, `project_task`, `project_activity`, `project_folder` | `lib/projects-schema.ts` | `db:migrate` |
| comments, mentions, documents, assignments, notifications | `lib/collaboration-schema.ts` | `db:migrate` |
| contract, summary, collection events, legacy fee/charge/payment | `lib/finance-schema.ts` | `db:migrate` |
| email, suggestions, AI usage, jobs | `lib/intelligence/schema.ts` | `db:migrate` |
| portal accounts, sessions, access | `lib/client-portal-schema.ts` | `db:migrate` |
| `demo`, `demo_guest`, `demo_folder`, `demo_folder_guest`, `project_demo_link`, `project_conversion` | `lib/demos-schema.ts` | `db:setup` + `db:migrate` |
| `github_installation`, `github_repository`, `github_delivery`, `hosting_check`, `demo_hosting`, `demo_deployment`, `demo.archived_at` | `lib/hosting-schema.ts` | `db:migrate` |

- The SQL strings are the source of truth. `prisma/schema.prisma` is a hand-kept, **partial mirror** (only what Prisma reads); it creates nothing. `db:pull` rewrites the whole file, so for one new column edit the mirror by hand.
- `db:migrate` runs every string in one transaction, is safe to repeat, and never resets passwords. `db:setup` can reset the seeded admin's password, so it is not a deployment step.
- There is no runtime schema initialisation in request handlers.

## How to change it

1. Add to the owning SQL string: `CREATE … IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS` (nullable or with a default), or a constraint in a `DO … EXCEPTION WHEN duplicate_object` block. No drops, renames or type changes.
2. Backfill in the same string, guarded so that a second run changes nothing.
3. Rehearse twice on a throwaway database, then on a Neon branch of production.
4. Add the column to the Prisma mirror if Prisma reads that table.
5. Deploy order: restore point → `db:migrate` → app. Old code must keep working against the new schema.

Rollback: redeploy the previous app build. Additive columns and tables can stay. Use the Neon restore point only for a bad backfill, because it also discards newer writes.

## Wave 1 changes

| Change | Why | Effect on existing rows |
| --- | --- | --- |
| `project_comment.client_visible BOOLEAN NOT NULL DEFAULT true` | Keeps email-derived notes out of the client portal | Existing notes that begin `[… · from email, approved by` become hidden; everything else stays visible |
| Index `project_comment_project_page` | Paged discussion | None |
| Table `ai_budget_reservation` | Holds the estimated cost of AI calls in progress | None |

**Run `npm run db:migrate` before the new app starts.** Without it, discussions fail and every AI call is refused. The old app keeps working on the migrated database.

## Wave 2 changes

| Change | Why | Effect on existing rows |
| --- | --- | --- |
| `project.status` also accepts `REVIEW` | The only lifecycle step the five statuses could not express. The check is widened in place, once | None |
| `project.manager_id` → `user`, `ON DELETE SET NULL` | One named manager per project | Filled once, when the column is created: only where exactly one project manager has edit rights |
| `project.service_status` `NONE`, `ACTIVE`, `ENDED` | Ongoing service is separate from delivery | `NONE` |
| `app_user_role.role` also accepts `SALES` | Limited sales access | None |
| `demo.owner_id` → `user`, `ON DELETE SET NULL` | Sales staff reach only their own demos | Empty: admins only, as today |
| Table `project_conversion` (`project_id` primary key, `demo_id` unique, accepted title, link, description, cover, commit, deployment id) | One project per won demo, and what was accepted | None |
| `project_document.finance_only` | A signed contract must not be readable by the whole team | `false` |
| `project_contract.document_id` → `project_document`, `signature_date` | Points at the stored file, never a copy. `signed_at` stays the first due date of the payment schedule, as the app already uses it | Empty |

Not stored, because they are derived: task progress (`lib/progress.ts`), financial status (`lib/finance.ts`), contract status (from the contract row), deployment status (from the staging and production links until Wave 3). Archive stays `project.archived`.

Deletion: a converted demo can't be deleted (`ON DELETE RESTRICT`, and a clear message from the app). Extension points: `accepted_commit` and `accepted_deployment_id` wait for Wave 3 and nothing writes them yet; plan imports, AI classification, Cloudflare resources and production usage should get their own tables keyed by `project_id`.

Rollback: the additions can stay, but three kinds of data must be changed **before** the previous build runs again. Keep the ids that each statement returns, to undo it later.

```sql
BEGIN;
UPDATE app_user_role SET role = 'MEMBER' WHERE role = 'SALES' RETURNING user_id;   -- the old build does not know the role
UPDATE project SET status = 'ACTIVE' WHERE status = 'REVIEW' RETURNING id;         -- nor the status
UPDATE project_document SET deleted_at = now() WHERE finance_only AND deleted_at IS NULL RETURNING id; -- the old build shows every document to the whole team
COMMIT;
```

For the same reason, attach no signed contract while the old and the new build run side by side. In the old build, deleting a converted demo fails with a general error; that is intended.

## Wave 3 changes

All in `lib/hosting-schema.ts`. Only additions: no existing row changes.

| Change | Why |
| --- | --- |
| `github_installation`, `github_repository` | The connected account and its repositories by GitHub's own ids, so a rename or move changes nothing. At most one connected installation. `demo_allowed` starts as false |
| `github_delivery` | Webhook ids already handled; cleared after a while |
| `hosting_check` | Result of the last connection check, so a page never waits for a provider |
| `demo_hosting` (one per demo, `ON DELETE RESTRICT`) | What people want (`state`, branch, settings, privacy), what Cloudflare has (`resource_id`, `host`, `applied_*`, `configured_at`) and the job itself (`due_at`, `locked_at`, `failures`, `wake`). Unique `request_key` and `resource_name` stop duplicates |
| `demo_deployment` | History. Unique per provider id; at most one waiting request per demo |
| `demo.archived_at` | Archive |
| `project_conversion.accepted_repository_id`, `accepted_repository`, `accepted_deployment_url` | The accepted version, copied next to the Wave 2 columns `accepted_commit` and `accepted_deployment_id` |

No credential is stored. A demo with hosting can't be deleted before Cloudflare confirmed the clean-up, so no site is ever forgotten.

**Run `npm run db:migrate` before the new app starts**, also when the feature stays off: the Demos page reads the new tables.

Rollback: redeploy the previous build and leave the tables. Before that, delete or unpublish hosted demos you don't want to keep, because the old build shows them as plain links and lets an admin delete nothing about their hosting. Archived demos show up again in the old build. To remove everything, only after the hosting of every demo is deleted:

```sql
BEGIN;
SELECT demo_id, state FROM demo_hosting WHERE state <> 'DELETED'; -- must be empty
DELETE FROM project_notification WHERE kind LIKE 'DEMO\_%';
DROP TABLE demo_deployment, demo_hosting, hosting_check, github_delivery, github_repository, github_installation CASCADE;
ALTER TABLE project_conversion DROP COLUMN accepted_repository_id, DROP COLUMN accepted_repository, DROP COLUMN accepted_deployment_url;
ALTER TABLE demo DROP COLUMN archived_at;
COMMIT;
```

## Wave 4 changes

`lib/planning-schema.ts`, repeatable, tried twice over 60 projects and 2,360 tasks with those rows unchanged.

| Table | Holds |
| --- | --- |
| `project_plan_import` | One uploaded plan: source, proposal, review choices, result. One open import per plan and content; one row per approved revision |
| `project_plan_item` | Which milestone or task a plan key became, and the values the plan last gave it |
| `project_task_dependency` | Task waits for task. Composite foreign keys keep both in one project |

Approval locks the project (`FOR NO KEY UPDATE`), the import, then the project's milestones and tasks. Keep that order: task edits lock only their task. Rollback: WAVE_4_REPORT, section 21.

## Wave 5 changes

`lib/intelligence/communication-schema.ts`, repeatable; applied over 60 projects, 2,360 tasks and 746 comments with every row count unchanged.

| Object | Holds |
| --- | --- |
| `project_automation` | What the AI may do with a project's messages, and since when. No row: as before this wave |
| `communication_event` | One message per project: pointer, digest, state, failed tries. Never the text |
| `project_task_source` | Which message made a task, or is about it. Composite foreign key to one project; one created task per suggestion |
| `ai_project_suggestion` | New columns: `event_id, source_type, intent, scope, similar_task_id, review_reasons, automatic` |
| `intelligence_analysis.thread_id` | May now be empty: an analysis of a discussion has no thread |
| `ai_usage_record.duration_ms` | Time of each AI call |

Lock order: project, then messages, suggestion, task. Rollback: WAVE_5_REPORT, section 18.

## Guests of a demo folder

`demo_folder_guest` (`lib/demos-schema.ts`) holds one login per person for a whole demo folder, deleted with the folder. Nothing is copied to `demo_guest`: `lib/demo-guest-sql.ts` joins both, and everything that decides who may open a demo reads that. **Run `npm run db:migrate` before the new web server and worker start**; the Demos page, guest sign-in, portal and hosting worker read the table. Rollback: redeploy the previous build; it ignores the table, so folder guests lose access.

`demo_guest_session` (`lib/demos-schema.ts`) holds client portal sessions of demo and folder guests: a hash of the token, the guest login it was opened with, and a digest of that login's password. Deleting the guest deletes it; a new password or closed dates make it invalid. Run `npm run db:migrate` before deploying this version, or guests cannot sign in.

## Wave 6: production AI monitoring

In `lib/telemetry-schema.ts`, applied by `npm run db:migrate`. Additive and repeatable, except that `ai_usage_daily.duration_buckets`, which was never deployed, is dropped. **Migrate before the new web server and worker start**: the project page reads `project_ai_config`.

| Table | For |
| --- | --- |
| `project_ai_config`, `project_ai_category` | Does the product use AI, its budgets, warning percentages, time zone, allowed names. No row: nobody has answered |
| `monitored_deployment`, `deployment_credential` | Applications and their keys (digest only) |
| `ai_model_price` | Prices; rows are never changed |
| `ai_usage_event`, `ai_workflow`, `ai_usage_pending` | Events, tasks, and days to add up again |
| `ai_usage_daily`, `ai_activity_daily` | Daily totals |
| `ai_call_detail_daily`, `ai_session_day` (6B) | Response times and failures; active sessions |
| `ai_alert` (6B) | Warnings given, with a unique index so none is given twice |
| `ai_cost_reconciliation` | Invoices next to calculated amounts |

Wave 6C adds `counted_calls`, `counted_tokens` and `priced_calls` to `ai_usage_daily`, allows `NOT_BILLED` in `ai_usage_event.cost_basis`, and puts days totalled before that into `ai_usage_pending`, so the worker totals them again. `monitored_deployment.timezone` is no longer used; the column stays. Ids sent by applications are stored scrambled with `BETTER_AUTH_SECRET`.

Rollback: go back to the older build and leave the tables. Nothing else reads or changes because of them. Projects with monitored applications can't be deleted while the tables exist.

## Reading DATE columns

`lib/db.ts` returns `DATE` as `"YYYY-MM-DD"`. By default node-postgres returns midnight in the server's own zone, which becomes the previous day through `toISOString()` anywhere east of UTC, and the old value was then written back on save. Prisma still returns UTC-midnight `Date`s.

## Isolated database for tests

- Service tests: PGlite in process, no server (`npm test`).
- Browser checks: a throwaway local PostgreSQL cluster, `db:setup`, `db:migrate`, then `scripts/dev-seed.ts`, which refuses any host other than this machine and any database that already has projects.
- **`.env.local` has `DATABASE_TARGET=production`.** Plain `npm run dev` and every `db:*` script therefore use the live database. Set `DATABASE_TARGET=local` and `LOCAL_DATABASE_URL` in the shell first; values set there win over the file.
