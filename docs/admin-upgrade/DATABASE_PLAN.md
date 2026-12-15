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
| `demo`, `demo_guest`, `demo_folder`, `project_demo_link` | `lib/demos-schema.ts` | `db:setup` + `db:migrate` |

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

## Reading DATE columns

`lib/db.ts` returns `DATE` as `"YYYY-MM-DD"`. By default node-postgres returns midnight in the server's own zone, which becomes the previous day through `toISOString()` anywhere east of UTC, and the old value was then written back on save. Prisma still returns UTC-midnight `Date`s.

## Isolated database for tests

- Service tests: PGlite in process, no server (`npm test`).
- Browser checks: a throwaway local PostgreSQL cluster, `db:setup`, `db:migrate`, then `scripts/dev-seed.ts`, which refuses any host other than this machine and any database that already has projects.
- **`.env.local` has `DATABASE_TARGET=production`.** Plain `npm run dev` and every `db:*` script therefore use the live database. Set `DATABASE_TARGET=local` and `LOCAL_DATABASE_URL` in the shell first; values set there win over the file.
