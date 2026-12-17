# Task tracker

Agents: **Lead** (orchestrator), **Projects**, **Finance** (dashboard, finance, read models), **Comms** (discussion, portal), **AI** (intelligence, budget), **Review** (independent security and quality). Acceptance for every task also includes: server-side checks, loading and error states, tests, docs, and the Lead's review. Commands and numbers are in [TEST_RESULTS.md](TEST_RESULTS.md).

## Wave 0

| ID | Task | Priority | Agent | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| GP-W0-001 | Baseline: types, lint, tests, build, migrations, measurements | High | Lead | – | Done |
| GP-W0-002 | Audit of architecture, permissions, data and functions | High | Lead | 001 | Done |
| GP-W0-003 | Isolated database, synthetic seed, end-to-end tests | High | Lead | 001 | Done |
| GP-W0-004 | Plan, matrix, tracker, decisions, handover, CLAUDE.md | High | Lead | 002 | Done |

## Wave 1

| ID | Task and acceptance | Priority | Agent | Depends on | Status | Main files | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GP-W1-001 | One weighted progress formula everywhere; no tasks is not 0% | High | Finance | – | Done | `lib/progress.ts`, `lib/workspace-read.ts` | `dashboard*.test.ts`, e2e |
| GP-W1-002 | Dashboard totals are right and limited to what the person may see | High | Finance | 001 | Done | `lib/workspace-read.ts` | `dashboard.test.ts` |
| GP-W1-003 | Dashboard items open the matching filtered list | Medium | Finance | 020 | Done | `dashboard-panel.tsx` | Browser |
| GP-W1-004 | Financial snapshot per currency | High | Finance | 010 | Done | `lib/finance-report.ts` | `finance-report.test.ts` |
| GP-W1-010 | Finance rules: due, overdue, reversals, currency change, ledger matches collected | High | Finance | – | Done | `lib/finance.ts` | `finance*.test.ts` |
| GP-W1-011 | Finance list: sort, pages, filters in the address; CSV of everything | Medium | Finance | 010 | Done | `lib/finance-report.ts`, `finance-panel.tsx` | `finance-report.test.ts`, browser |
| GP-W1-012 | Project finance form saves only on request and shows errors | Medium | Finance | 010 | Done | `project-finance-panel.tsx` | Browser |
| GP-W1-020 | Project search, filters, pages and view in the address | High | Projects | – | Done | `lib/admin-queries.ts`, `projects-panel.tsx` | `projects-query.test.ts`, browser |
| GP-W1-021 | Create and edit forms: validation, kept input, no double create | High | Projects | – | Done | `new-project-panel.tsx`, `project-detail-panel.tsx` | `projects.test.ts` |
| GP-W1-022 | Only changed fields are written; archived projects reject writes | High | Projects | – | Done | `lib/projects.ts` | `projects.test.ts`, e2e |
| GP-W1-023 | Board: drag, keyboard move, rollback, weight, delete, filters, blocked | High | Projects | 022 | Done | `task-board.tsx`, `task-board-logic.ts` | `task-board-logic.test.ts`, browser |
| GP-W1-024 | Milestones: create, edit, delete, weighted progress | High | Projects | 001 | Done | `milestone-panel.tsx` | `projects.test.ts` |
| GP-W1-025 | Project page: tab in the address, clearer layout | Medium | Projects | – | Done | `project-detail-panel.tsx` | Browser |
| GP-W1-026 | Archived projects can be listed and restored | Medium | Lead | 022 | Done | `archived-projects.tsx`, `lib/projects.ts` | `projects.test.ts`, e2e, browser |
| GP-W1-030 | Calendar dates never move a day | High | Lead | – | Done | `lib/db.ts` | e2e, finance tests |
| GP-W1-031 | Removed members can return; the last admin can't be removed | High | Lead | – | Done | `lib/admins.ts` | `admin-roles.test.ts`, e2e |
| GP-W1-040 | Newest messages first, earlier ones on request, beyond 500 | High | Comms | – | Done | `lib/collaboration.ts`, `project-discussion.tsx` | `collaboration.test.ts`, e2e with 620+ |
| GP-W1-041 | The same in the portal | High | Comms | 040 | Done | `portal-discussion.tsx` | `client-portal.test.ts`, e2e |
| GP-W1-042 | Edit own, delete own or moderate; text is kept | Medium | Comms, Lead | 040 | Done | `lib/collaboration.ts` | `collaboration.test.ts` |
| GP-W1-043 | Mentions, documents and notifications: no duplicates, none to removed people | Medium | Comms | – | Done | `lib/collaboration.ts` | `collaboration.test.ts` |
| GP-W1-044 | Clients see nothing internal | High | Comms, AI | – | Done | `lib/client-portal.ts`, `executor.ts` | `client-portal.test.ts`, e2e |
| GP-W1-045 | Portal access given, reset and revoked in one step | High | Comms | – | Done | `lib/client-portal.ts` | `client-portal.test.ts`; not raced on real Postgres |
| GP-W1-050 | Demos: search, folder in the address, single demo or live folder, unlink is not delete | Medium | Lead | – | Done | `demos-panel.tsx`, `project-demos.tsx` | `demo-folders.test.ts`, browser |
| GP-W1-060 | Fewer queries per page, measured | Medium | Finance | 002 | Done | `lib/workspace-read.ts` | TEST_RESULTS |
| GP-W1-070 | Intelligence filters and tabs in the address | High | AI | – | Done | `intelligence/filters.ts` | `filters.test.ts`, browser |
| GP-W1-071 | Website reply drafts are budgeted and recorded | High | AI | 072 | Done | `lib/ai.ts` | `ai-calls.test.ts` |
| GP-W1-072 | Parallel calls can't exceed the budget | High | AI | – | Done | `ai/provider.ts` | `budget.test.ts`, race on real Postgres |
| GP-W1-073 | One path for every AI call; no double payment | High | AI | 072 | Done | `ai/client.ts` | `ai-calls.test.ts` |
| GP-W1-074 | Spend without a project is shown; rows add up to the total | Medium | AI | – | Done | `mailbox.ts` | `budget.test.ts` |
| GP-W1-075 | Inbox paging, privacy clean-up, stuck jobs | Medium | AI | – | Done | `lib/intelligence/*` | `review-fixes.test.ts` |
| GP-W1-080 | Browser check at three widths | High | Lead | All | Done | – | TEST_RESULTS |
| GP-W1-090 | Independent security and quality review | High | Review | All | Done: 12 findings, all fixed | `lib/client-portal.ts`, `lib/workspace-read.ts`, `lib/rate-limit.ts`, `lib/finance.ts`, finance and project forms | [TEST_RESULTS.md](TEST_RESULTS.md) |

Blockers: none for Wave 1.

## Wave 2

Design: [DATABASE_PLAN.md](DATABASE_PLAN.md). Report: [WAVE_2_REPORT.md](WAVE_2_REPORT.md).

| ID | Task and acceptance | Agent | Status | Main files |
| --- | --- | --- | --- | --- |
| GP-W2-001 | Verify Waves 0 and 1: types, lint, 400 tests pass on `416d1a8` | Lead | Done | – |
| GP-W2-002 | Lifecycle and database design | Lead | Done | `lib/project-lifecycle.ts`, DATABASE_PLAN |
| GP-W2-003 | Additive schema, safe to repeat | Lead | Done: old database of 60 projects upgraded twice, 11 tables identical; the old build still writes | `lib/*-schema.ts`, `prisma/schema.prisma` |
| GP-W2-004 | Demo conversion: one transaction, one project per demo | Lead | Done: 20 simultaneous requests, one project (`scripts/race-conversion.ts`) | `lib/demo-conversion.ts`, `api/admin/demos/[id]/convert` |
| GP-W2-005 | Sales role limited to own demos | Lead | Done: unit and end-to-end tests | `lib/demo-access.ts`, demo routes |
| GP-W2-006 | Status moves, manager, service status, activity | Lead | Done: unit, end-to-end and browser | `lib/projects.ts` |
| GP-W2-007 | Signed contract as a finance-only document | Lead | Done; a real upload needs storage | `lib/finance.ts`, `lib/collaboration.ts` |
| GP-W2-008 | Conversion form, demo cards, project workspace, contract form | Frontend | Done: checked in the browser, phone width included | `components/admin/*` |
| GP-W2-009 | Acceptance tests 01–20 | QA | Done: 435 of 435 pass, 4 bugs found and fixed | `tests/wave2-*.test.ts` |
| GP-W2-010 | End-to-end and browser checks on local PostgreSQL | Lead | Done: 10 of 10 | `tests/e2e` |
| GP-W2-011 | Independent security and performance review | Review | Done: 9 findings, see TEST_RESULTS | – |
| GP-W2-012 | Documents and WAVE_2_REPORT | Lead | Done | – |

The four bugs the QA tests found and the review findings are listed, with their fixes, in [TEST_RESULTS.md](TEST_RESULTS.md).

## Wave 3

Design: [DEPLOYMENT_ARCHITECTURE.md](DEPLOYMENT_ARCHITECTURE.md). Report: [WAVE_3_REPORT.md](WAVE_3_REPORT.md).

| ID | Task and acceptance | Agent | Status | Main files |
| --- | --- | --- | --- | --- |
| GP-W3-001 | Verify Wave 2 on `main` | Lead | Done | – |
| GP-W3-002 | Official documentation and architecture | Architect, GitHub, Cloudflare | Done | DEPLOYMENT_ARCHITECTURE |
| GP-W3-003 | Additive schema, migration rehearsed twice on Wave 2 data | Database | Done | `lib/hosting-schema.ts` |
| GP-W3-004 | GitHub App, repositories, detection, webhook | Backend | Done, simulated | `lib/hosting/github.ts`, `repositories.ts`, `detect.ts` |
| GP-W3-005 | Cloudflare Pages, Workers Builds and Access | Backend | Done, simulated | `lib/hosting/cloudflare.ts` |
| GP-W3-006 | Jobs, history, recovery | Backend | Done; raced on PostgreSQL | `lib/hosting/reconcile.ts` |
| GP-W3-007 | Demos page, details, Settings | Frontend | Done; checked in the browser | `components/admin/hosting/` |
| GP-W3-008 | Conversion keeps the accepted version | Backend | Done | `lib/demo-conversion.ts` |
| GP-W3-009 | 28 acceptance tests | QA | Done: 13 bugs found, all fixed | `tests/wave3-*.test.ts` |
| GP-W3-010 | Independent security and quality review | Review | Done | TEST_RESULTS |
| GP-W3-011 | Documents and setup guides | Lead | Done | this folder |
| GP-W3-012 | First live test with real accounts | Owner | **Open**: needs the accounts in GITHUB_SETUP and CLOUDFLARE_SETUP | – |

## Wave 4

| Task | State | Evidence |
| --- | --- | --- |
| Plan format, rules, comparison | Done | `tests/wave4-planning.test.ts` |
| Document reading and AI planning | Done; real model not run | Both `tests/wave4-*.test.ts` |
| Import, approval, revisions, routes | Done | `tests/wave4-import.test.ts`, `scripts/race-plan.ts` |
| Review screens | Done | Browser, 800 and 375 px |
| Templates, prompt, guides | Done | Compared with the code in a test |
| Worker could not start (old fault) | Fixed | `tests/worker-loads.test.ts` |

## Wave 5

| Task | State | Evidence |
| --- | --- | --- |
| Messages of all channels, queue, sweep, retries | Done | `tests/intelligence/communication-{safety,losses}.test.ts` |
| Scope, duplicates, policy, automatic tasks | Done | `tests/intelligence/communication-tasks.test.ts`; race on PostgreSQL |
| Review screens, settings, website messages | Done | Browser, 800 and 375 px |
| Evaluation with 76 labelled messages | Done with the stand-in | `npm run communication:eval` |
| Independent review, 14 findings | All fixed | `communication-losses.test.ts` |
| Evaluation with Claude | **Open**: needs a key and a budget | `INTELLIGENCE_EVAL_LIVE=1` |
| Pilot on one real project | **Open**: after deployment and the live evaluation | – |

## Wave 6A and 6B

| Task | State | Evidence |
| --- | --- | --- |
| Intake, keys, prices, daily totals, SDK | Done | `tests/telemetry`, `scripts/telemetry-bench.ts` |
| Formulas, budgets, forecast, warnings | Done | `tests/telemetry/{metrics,reporting}.test.ts` |
| Portfolio and project screens | Done | Browser, 1440 to 375 px |
| Security review (12) and final review (11 findings) | Fixed, or listed as limits | `tests/telemetry` |
| Twelve guides | Done | `docs/production-intelligence` |
| First real application | **Open**: after deployment | – |
| Wave 6C: reviews, corrections, example application, guides, measurements | Done | [WAVE_6_FINAL_REPORT.md](WAVE_6_FINAL_REPORT.md), [WAVE_6C_ISSUES.md](WAVE_6C_ISSUES.md), `tests/telemetry/audit.test.ts` |

## Wave 7A

| Task | State | Evidence |
| --- | --- | --- |
| Four independent reviews, register | Done | [ISSUE_REGISTER](../final-review/ISSUE_REGISTER.md) |
| Atlas lifecycle, 12 stages | Done | `tests/wave7-atlas.test.ts` |
| Eight corrections | Done | `tests/wave7-fixes.test.ts`, `tests/intelligence/sync.test.ts`, browser |
| Migration rehearsals | Done | [DATABASE_VERIFICATION](../final-review/DATABASE_VERIFICATION.md) |
| Live checks with real accounts | **Open** | – |

## Wave 7B

| Task | State | Evidence |
| --- | --- | --- |
| Scripts, dashboard queries, headers, cost record | Done | `tests/wave7b.test.ts`, [WAVE_7B_REPORT](../final-review/WAVE_7B_REPORT.md) |
| Finance layout, motion, accessibility | Done | Browser at seven sizes, axe |
| Redesign of plan review, settings, intelligence, portal | **Open** | [UI_UX_REVIEW](../final-review/UI_UX_REVIEW.md) |
| Duplicate code, large files | **Open** | [CLEAN_CODE_REPORT](../final-review/CLEAN_CODE_REPORT.md) |
| Independent review | **Open** | – |

## Wave 7C

| Task | State | Evidence |
| --- | --- | --- |
| Settings audit and start check | Done | `lib/config-check.ts`, `tests/wave7c.test.ts` |
| Health address, Node version | Done | `app/api/health`, `package.json` |
| Migration, dump and restore rehearsal | Done | [DATABASE_MIGRATION_GUIDE](../release/DATABASE_MIGRATION_GUIDE.md) |
| Release documents and seven role guides | Done | [release](../release/FINAL_RELEASE_REPORT.md), [guides](../user-guides) |
| Live checks, independent review | **Open** | [KNOWN_LIMITATIONS](../release/KNOWN_LIMITATIONS.md) |
