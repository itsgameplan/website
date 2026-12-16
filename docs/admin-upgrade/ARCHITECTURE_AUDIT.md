# Architecture audit (Wave 0, 15 Dec 2026)

What the platform is built from, and what the audit found. Rules for changing the schema are in [DATABASE_PLAN.md](DATABASE_PLAN.md), access rules in [PERMISSION_MATRIX.md](PERMISSION_MATRIX.md).

## Stack

Next.js 16.4.5 (App Router, `cacheComponents`), React 19.3, TypeScript 5.9, Tailwind 4, Prisma 7 for typed reads, raw `pg` for transactional writes over the same pool, Better Auth, Neon Postgres, S3-compatible storage through `files-sdk`, the Anthropic SDK, Gmail over OAuth and Pub/Sub. Tests run on PGlite. The app and a separate intelligence worker run on Render.

## How a request travels

1. **Page**: `app/admin/*/page.tsx` → `<Suspense><AdminGate>` (session and role) → a server view in `components/admin/views.tsx` that loads the first data → a client panel that starts from it.
2. **API**: `app/api/admin/**/route.ts` → wrapper in `lib/projects-http.ts` or `app/api/admin/http.ts` (session, origin check, JSON errors, `no-store`) → `requireProjectAccess/Edit/FinanceAccess` → a service in `lib/`.
3. **Portal**: `app/api/client/**` uses its own session (`lib/client-session.ts`) and its own services (`lib/client-portal.ts`). A client account is never a staff account. Demo and folder guests sign in here too (`sessionViewer`) and see only their demos. Its pages are in `app/(portal)`, a root layout of their own that reuses the admin's glass styles, themes and backgrounds.
4. **Background work**: `scripts/intelligence-worker.ts` takes jobs from Postgres (`lib/intelligence/jobs.ts`).

## Where things live

| Area | Service | Screen |
| --- | --- | --- |
| Projects, milestones, tasks | `lib/projects.ts`, `lib/progress.ts` | `projects-panel`, `project-detail-panel`, `task-board`, `milestone-panel` |
| Read models (dashboard, lists) | `lib/admin-data.ts`, `lib/workspace-read.ts` | `dashboard-panel`, `views` |
| Finance | `lib/finance.ts`, `lib/finance-report.ts`, `lib/finance-csv.ts` | `finance-panel`, `project-finance-panel` |
| Comments, documents, notifications | `lib/collaboration.ts`, `lib/storage.ts` | `project-discussion`, `project-documents` |
| Client portal | `lib/client-portal.ts` | `components/client-portal/*` |
| Demos, folders, guests | `lib/demos.ts`, `lib/demo-folders.ts`, `lib/project-demos.ts` | `demos-panel`, `project-demos` |
| Email and intelligence | `lib/intelligence/**` | `components/admin/intelligence/*` |
| Staff and roles | `lib/admins.ts`, `lib/permissions.ts`, `lib/roles.ts` | `settings-panel` |

## What was sound and is kept

- One project record, with everything else keyed to it.
- Money in integer minor units; an append-only finance ledger with reversals.
- Permission helpers on the server in front of project routes.
- Suggestions from AI go through a review queue; approval executes them.
- Separate staff and client sessions; encrypted Gmail tokens; private email by default.

## Findings

| # | Finding | Severity | Result |
| --- | --- | --- | --- |
| A1 | Postgres `DATE` values became local-midnight `Date`s: in Cairo, 15 Dec was returned as 14 Dec, so saving an unrelated field could move a deadline | High | Fixed in `lib/db.ts` |
| A2 | Portal comments were read `ASC LIMIT 500`: from comment 501 on, new ones were never shown | High | Fixed |
| A3 | Admins could still write to archived projects through the API | Medium | Fixed in `lib/permissions.ts` |
| A4 | A removed team member could not be added again (email stays taken) | Medium | Fixed in `lib/admins.ts` |
| A5 | Two admins removing each other at once could leave no admin | Medium | Fixed (row locks) |
| A6 | Project edits rewrote every column, so two people saving at once undid each other | Medium | Fixed: only changed fields are written |
| A7 | Filters and tabs were component state: refresh, Back and shared links lost them, and the Intelligence project filter vanished on a tab change | Medium | Fixed: state is in the address |
| A8 | `lib/ai.ts` called the model without recording usage or checking the budget; the budget check and the spend were not atomic | High | Fixed |
| A9 | `workspace-panels.tsx` held eight screens in one file | Low | Split by screen |
| A10 | `.env.local` on the development machine sets `DATABASE_TARGET=production`, so plain `npm run dev` and `db:*` use the live database | High, operational | **Not changed.** Use the isolated setup in [HANDOVER.md](HANDOVER.md) |
| A11 | The login rate limiter trusts the first `X-Forwarded-For` value, which a caller can set | Medium | Open; depends on how Render passes the header |
| A12 | No `CLAUDE.md` | Low | Added |
| A13 | Archiving a project had no way back | Medium | Fixed: admins can list and restore |
| A14 | Notes taken from private emails were shown to portal clients | High | Fixed, older notes hidden by the migration |
| A15 | Contract figures were readable in project activity without finance access | High | Fixed in `lib/workspace-read.ts` |
| A16 | A project manager could reset the login of a client shared with other projects | High | Fixed in `lib/client-portal.ts` |

Evidence for each fix is in [TASK_TRACKER.md](TASK_TRACKER.md) and [TEST_RESULTS.md](TEST_RESULTS.md).
