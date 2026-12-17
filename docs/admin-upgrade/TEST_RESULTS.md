# Test results

All runs used an isolated local PostgreSQL 18 cluster or in-process PGlite, mock AI, fake Gmail and fake storage. No production data, real email or paid AI call was involved.

## Baseline and after Wave 1

| Check | Before | After |
| --- | --- | --- |
| TypeScript | Pass | Pass |
| ESLint | 0 errors, 8 warnings | 0 errors, 6 warnings |
| `prisma validate` | Valid | Valid |
| `npm test` | 269 tests, 265 pass; the 4 failures came from my test environment | See "Final run" |
| `npm run intelligence:eval` | Not run | Completed; only the date in EVALUATION.md changed |
| Production build | Pass | Pass |
| `db:setup`, then `db:migrate` twice, fresh database | Pass | Pass |
| `db:migrate` twice on a seeded database | – | Pass; 60 projects, 2,360 tasks and 620 comments unchanged |
| End-to-end (`tests/e2e/workspace.e2e.mjs`) | – | 8 of 8 |

## Final run

On the final code, after the independent review's fixes:

- `npx tsc --noEmit`: clean. `npm run lint`: 0 errors. `npm run build`: exit 0.
- `npm test`: **397 pass, 0 fail** (4 + 393).
- End-to-end: 8 of 8, against that build.
- Browser: the changed finance, project, team and search forms, and the phone dashboard.

## Independent review

A separate agent read the whole change and reported 12 findings: 2 high, 4 medium, 6 low. All 12 are fixed. Findings 6 to 9 live in forms and were checked in the browser or by reading; the others have regression tests, except 12.

| # | Finding | Older than this work |
| --- | --- | --- |
| 1 | Contract figures were readable in project activity without finance access | Yes |
| 2 | A project manager could reset the password of a client shared with other projects and sign in as them | Yes |
| 3 | Anyone who knew a client's email could keep them locked out | No |
| 4 | Saving a form could undo a colleague's newer change | Partly |
| 5 | Monthly income stayed at zero after a cancelled project was reopened | No |
| 6 | An empty Collected box saved a different amount | No |
| 7 | Saving one finance card dropped unsaved edits in the other | Partly |
| 8 | Search dropped a space while typing | No |
| 9 | Granting finance to a manager removed their edit right | Yes |
| 10 | AI calls that timed out were not recorded | Not traced |
| 11 | Two people could overwrite each other's first contract | Yes |
| 12 | The first notification badge counted projects the person had left | Not traced |

## Performance

Same machine, same seed, production build, 25 requests each, admin user. Local database, so network time to Neon is not included. Reproduce with `scripts/measure-pages.mjs`.

| Page | Queries | Median ms | p95 ms | Body KB |
| --- | --- | --- | --- | --- |
| /admin/dashboard | 32 → 19 | 32.9 → 29.2 | 47.4 → 36.5 | 89 → 89 |
| /admin/projects | 12 → 7 | 29.6 → 30.1 | 34 → 31.7 | 124 → 122 |
| /admin/projects/1 | 17 → 10 | 18 → 16 | 31.6 → 30.9 | 73 → 68 |
| /admin/finance | 10 → 9 | 15.9 → 16.1 | 28.4 → 30.1 | 87 → 89 |
| /admin/demos | 8 → 10 | 15.4 → 15.3 | 28.2 → 19.4 | 61 → 62 |
| /admin/intelligence | 4 → 4 | 15.7 → 15.4 | 22.3 → 22.3 | 39 → 39 |
| /admin | 8 → 8 | 16 → 15.5 | 26.3 → 26.1 | 64 → 63 |
| /api/admin/dashboard | 18 → 11 | 14.8 → 7.5 | 20.5 → 8.7 | 11 → 11 |
| /api/admin/finance | 7 → 6 | 4.8 → 4 | 7 → 4.9 | 16 → 15 |
| /api/admin/projects/1 | 14 → 8 | 5.2 → 4.2 | 11 → 6.4 | 24 → 23 |
| /api/admin/projects/1/comments | 2 → 4 | 6.3 → 4.6 | 7.2 → 5.9 | 127 → 16 |

Script size per admin page rose from 256 to 265 KB (gzip). Local page times are mostly within noise; the query reductions matter more where the database is a network hop away, which has **not** been measured.

## Concurrency on real PostgreSQL

- AI budget: 20 simultaneous calls against $1.00 → 4 ran ($0.80 recorded), 16 refused.
- The same request 10 times at once → 1 call, 9 refused. No reservation left behind.
- Portal grant/revoke and finance saves at the same instant: **not** proven on real PostgreSQL (tests use one connection); row locks were reviewed by reading.

## In the browser (1280, 768 and 375 px)

- A failed save rolls the dragged task back and says why; a successful move survives a refresh.
- Tabs and filters survive refresh, Back and a shared link; the Intelligence project filter survives a tab change.
- Discussion opens at the newest message; loading earlier ones does not move the page; a link to comment 30 of 620 scrolls to it.
- Archive, list and restore. Portal in English and Arabic. No console errors.
- Found and fixed here: Financials card squeezed into a third of the page, clipped Overdue label, wrapped tabs, discussion opening on its oldest loaded message, 4 px sideways scroll on the phone dashboard.

## Not tested

Real Gmail, real Anthropic answers, real object storage, the worker process end to end, screen readers, Safari and Firefox.

# Wave 2 (16 Dec 2026)

Local PostgreSQL 18 and PGlite, mock AI, no object storage. No production data was touched.

| Check | Before (`416d1a8`) | After |
| --- | --- | --- |
| TypeScript | Pass | Pass |
| ESLint | 0 errors, 6 warnings | 0 errors, 6 warnings |
| `prisma validate` | Not run | Valid |
| `npm test` | 400 pass | **435 pass, 0 fail** (4 + 431) |
| Production build | Not run | Pass |
| End-to-end | Not run | 10 of 10, against that build |
| `scripts/race-conversion.ts`, real PostgreSQL | – | 20 requests at once: 1 project, 1 activity entry, 1 folder |
| Upgrade of an old database, `db:migrate` twice | – | 60 projects and 2,360 tasks; 11 tables identical; the old build could still create, update and archive projects and save finance |
| Rollback statements | – | Run inside a transaction that was undone |

One old end-to-end expectation changed: a signed-in project manager now gets 403 instead of 401 on the Demos list.

## Acceptance tests

| Test | Where | Result |
| --- | --- | --- |
| 01 to 04, 04b | `wave2-conversion`, e2e, 02 and 03 also raced on PostgreSQL | Pass |
| 05 to 08 | `wave2-conversion`, 05 and 07 also e2e | Pass |
| 09, 10 | `wave2-contract`, 10 also e2e | Pass with stored rows; no real file was uploaded |
| 11 | `wave2-migration`, and the PostgreSQL rehearsal | Pass |
| 12 to 14 | `wave2-contract`, 12 also e2e | Pass |
| 15, 20 | `wave2-conversion` | Pass |
| 16, 18, 19 | `wave2-lifecycle` | Pass; 18 with mock AI |
| 17 | `wave2-lifecycle`, and a reload in the browser | Pass |

## Browser

As sales and as admin: own demos only, conversion drawer (focus, Escape, double click makes one project), status change, finance card, Review colour in all four themes. No sideways scrolling at 375 px on the project overview, Financials and the conversion form, or at 768 px on the project overview. Not checked: screen readers, Safari and Firefox.

## Bugs found by the QA tests, all fixed

1. Saving the team and the same manager together lost the manager.
2. A manager whose role was lowered stayed the manager.
3. An admin could not approve an AI suggestion to reopen a cancelled project.
4. A demo whose link contains a login could not be converted.

## Independent review

9 findings: none high, 4 medium, 5 low.

| # | Finding | Outcome |
| --- | --- | --- |
| 1 | Sales staff could read every project folder name | Fixed, tested |
| 2 | A login in a converted demo's link reached the project team | Fixed, tested |
| 3 | Going back to the old build would show contracts to the whole team | Rollback steps added to DATABASE_PLAN |
| 4 | AI suggestions refused Review and offered impossible moves | Fixed, tested; the prompt is unchanged (D-39) |
| 5 | Activity shows that a contract changed | Kept, no names or figures (D-38) |
| 6 | An old assignee could acknowledge a finance-only document | Fixed, tested |
| 7 | Sales staff got no intelligence digest | Fixed, no test |
| 8 | Arrow keys added team members; focus was lost after a status change | Fixed, checked in the browser |
| 9 | Duplicated role checks | Fixed |

## Performance

Same script and kind of seed as Wave 1, so compare with care: this database also holds the records made by the tests.

| Page | Queries, Wave 1 → 2 | Median ms, Wave 1 → 2 |
| --- | --- | --- |
| /admin/dashboard | 19 → 19 | 29.2 → 30 |
| /admin/projects | 7 → 7 | 30.1 → 29.5 |
| /admin/projects/1 | 10 → 11 | 16 → 16.1 (25.2 in one earlier run) |
| /admin/finance | 9 → 9 | 16.1 → 17.4 |
| /admin/demos | 10 → 14 | 15.3 → 15.5 |
| /api/admin/dashboard | 11 → 11 | 7.5 → 7.2 |
| /api/admin/projects/1 | 8 → 9 | 4.2 → 4 |

Scripts per admin page: 265 → 275 KB (gzip).

# Wave 3 (16 Dec 2026)

**No real GitHub or Cloudflare account was used.** The real clients, services, routes and worker ran against an in-memory simulator (`tests/helpers/fake-providers.ts`) that fails on any address it doesn't know. It behaves as the documentation says; that is not proof of how the live services behave.

| Check | Result on the final code |
| --- | --- |
| `npx tsc --noEmit` | Clean |
| `npm run lint` | 0 errors, the same 6 old warnings |
| `npx prisma validate` | Valid |
| `npm test` | 4 + 505 pass, 0 fail (435 before this wave) |
| `npm run build` without any GitHub or Cloudflare variable | Exit 0; no credential name in the browser files |
| End-to-end over HTTP, feature off | 10 of 10. Run before the last small change (a demo found open is checked again after 5 minutes), which unit tests cover |
| Migration | Twice over a seeded Wave 2 database: users, demos, projects, tasks, contracts, collections and conversions identical. Also twice on a fresh one |
| Rollback SQL | Ran inside a transaction that was rolled back |

## Acceptance tests

| # | Where | # | Where |
| --- | --- | --- | --- |
| 01–04, 08, 09 | `wave3-create` | 05–07 | `wave3-detect` |
| 10–16, 27 | `wave3-deploy` | 17–20, 22, 23 | `wave3-lifecycle` |
| 21, 24 | `wave3-safety` | 25 | `wave3-privacy` |
| 26 | The build above | 28 | `wave3-worker` and the whole suite |

Race on real PostgreSQL 18: 20 simultaneous creates made 1 demo; 12 workers at once made 1 site, 1 Access rule and 1 build; 20 redeploy clicks started 1 build; deleting while workers ran left nothing behind.

## Browser

With the simulator, as salesperson and admin: connect GitHub, approve repositories, check Cloudflare, create, build, live, failed update with the old version online, details, convert, unpublish, publish, archive, restore, delete hosting. At 375 px: card, menu, details and form, no sideways scrolling. One other theme looked at. Server apps were not walked through in the browser.

## Found and fixed

The QA agent's tests found 13 bugs. High: a `[[routes]]` table in wrangler.toml was missed, the client portal still listed closed demos, and a site made again under another address was open. The others: late guest expiry after an error, old settings built or never built, a vanished site reported as online, a path trick in branch names, bindings to other Workers, an endless "Queued", a forgotten Access rule, a second build from a queue, and a wrong output folder.

The independent review found 9. High: a public demo switched to private was called private while Cloudflare had not confirmed it. Medium: a lost Access rule was not repaired, withdrawing a repository did not stop its updates, and demos could hold up intelligence jobs. Low: five, around crossing requests, two wrangler files, the intelligence switch and the webhook's size limit. Regression tests: `wave3-review.test.ts`.

## Performance

Same method as above, 12 demos, of which one is hosted. /admin/demos: 15 queries (10 after Wave 1), median 16.8 ms. /admin/projects/1: 11 queries, 19.5 ms. The worker ran at the same time and its queries are counted too.

## Not tested

Anything live; cover image uploads; repository lists over 100; the 30-day clean-up at Cloudflare; the standalone worker process (the tick endpoint was used).

# Wave 4 (16 Dec 2026)

| Check | Result |
| --- | --- |
| Types, `prisma validate`, build | Pass |
| Lint | 0 errors, the same 6 old warnings |
| `npm test` | 4 + 542 pass (505 before this wave) |
| End-to-end, real server and PostgreSQL 18 | 10 of 10 |
| Migration, twice, over 60 projects and 2,360 tasks | Projects, milestones, tasks and finance rows identical |
| 20 imports, then 20 approvals at once (PostgreSQL) | 1 import, 3 tasks, 2 milestones |
| Approval during edits of the same tasks (PostgreSQL), 7 runs | All applied, no deadlock |
| Standalone worker | Finishes a waiting plan |
| Browser, 800 and 375 px | Brief to approved tasks; 120-task plan without sideways scrolling |

Found by these tests and fixed: a deadlock between approval and task edits; links lost with a deleted task shown as hand edits; page titles such as "Phase 1" taken for page headers; and an older fault, present on `main`: the standalone worker could not load the mail sync, so every tick failed.

Not tested: a real AI model, real scanned or very complex PDFs, screen readers. No independent review was done.

# Wave 5 (16 Dec 2026)

| Check | Result |
| --- | --- |
| Types, `prisma validate`, build | Pass |
| Lint | 0 errors, the same 6 old warnings |
| `npm test` | 4 + 600 pass (4 + 542 before this wave) |
| End-to-end, real server and PostgreSQL 18 | 10 of 10 |
| Migration over a database of `c63f707` with 60 projects; twice; rollback and again | Row counts unchanged, schema identical |
| 25 rounds on PostgreSQL: 9 operations at once (analyses, a new comment, sweep, a person deciding) | Never more than one automatic task, no message left waiting, no deadlock |
| Browser, 800 and 375 px | Settings, review, Done by AI, task board, activity, website message filed and read by the running server |
| Labelled messages, stand-in | [COMMUNICATION_EVALUATION](../project-intelligence/COMMUNICATION_EVALUATION.md) |

**Independent review:** 14 findings, 6 of them serious: repeated requests dropped, two tasks from overlapping analyses, one suspicious message silencing others, failures without retry, money and sender judged only by what the AI quoted. All fixed, each with a test, and checked again with the reviewer's own scripts. The fixes themselves were not reviewed by a second person or agent.

Found in the browser and fixed: the AI's work was shown as "Former member" in the activity.

Not tested: Claude, live Gmail, production data, screen readers.

## Wave 6A and 6B, 16 Dec 2026

727 tests passed, 0 failed; e2e 10 of 10; build passes; lint 0 errors. Measurements and review findings: [WAVE_6B_REPORT.md](WAVE_6B_REPORT.md).

## Wave 6C, 17 December 2026

| Check | Result |
| --- | --- |
| Types, `prisma validate`, SDK build, production build | Pass |
| Lint | 0 errors, 7 warnings |
| `npm test` | 4 + 756 pass, 0 failed, 0 skipped |
| End-to-end, real server and PostgreSQL 18 | 10 of 10, and the telemetry round trip 3 of 3 |
| Migration: empty database, twice, with data, with a table in use | Pass |
| SDK packed, installed in an empty project, loaded with `import` and `require` | Pass |
| Daily totals against events, every application and day of the demo data | No difference |
| Browser, 1440 and 375 px | All views of the AI tab, the overview, AI prices, new project, new key, invoice |

Measurements: [WAVE_6_FINAL_REPORT.md](WAVE_6_FINAL_REPORT.md), section 8. Not tested: real providers, a real client application, production data, screen readers.
