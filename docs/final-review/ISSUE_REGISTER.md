# Issue register, Wave 7A

17 Dec 2026. No P0 and no P1 was found. Severity as defined in the Wave 7A brief. Tests are in `tests/wave7-fixes.test.ts` unless named.

| ID | Severity | Status | Issue |
| --- | --- | --- | --- |
| GP-QA-001 | P2 | Fixed | Follow-up suggestions showed payment wording to people without finance access |
| GP-QA-002 | P2 | Fixed | A client's "payment sent" message gave finance only a general notice, and nobody a notice if the team had no finance person |
| GP-QA-003 | P3 | Fixed | A manager's project rights came back after a demotion and a later promotion |
| GP-QA-004 | P3 | Fixed | Cancelling a Gmail import could be lost |
| GP-QA-005 | P3 | Fixed | Folder menu and dragging offered on projects the manager may not edit |
| GP-QA-006 | P3 | Fixed | A proxy error page showed "Unexpected token '<'"; a signed-out person got no hint |
| GP-QA-007 | P3 | Fixed | Closing the bell marked notifications as seen that arrived while it was open |
| GP-QA-008 | P2 | Fixed | On a phone the Tasks tab scrolled the whole page sideways |
| GP-QA-009 | P3 | Fixed in 7B | Project write routes accept a request without an `Origin` header |
| GP-QA-010 | P3 | Open | One test file's process ended once at start in a full run |
| GP-QA-011 | P2 | Fixed in 7B | Admin, portal and API had no headers against framing by other sites |
| GP-QA-012 | P3 | Fixed in 7B | Long Claude Haiku 5.5 prompts were recorded at a fifth of their price |
| GP-QA-013 | P3 | Fixed in 7B | Every admin page loaded the scripts of all panels |
| GP-QA-014 | P3 | Fixed in 7B | `cross-spawn` with a critical advisory |
| GP-QA-015 | P2 | Fixed in 7B | Finance amounts broke inside the number; page too wide at 1024 px |
| GP-QA-016 | P3 | Fixed in 7B | Accessible names, roles, headings and target sizes |
| GP-QA-017 | P3 | Fixed in 7B | Dashboard figures showed 0 before counting up |
| GP-QA-018 | P3 | Open | Prisma's command line tool contains `effect` with a high advisory |
| GP-QA-019 | P2 | Fixed in 7C | A production start without sign-in or database settings looked healthy |
| GP-QA-020 | P3 | Fixed in 7C | No Node version was fixed and the host had no health address |
| GP-QA-021 | P3 | Fixed in 7C | Storage settings and the public address were missing from `.env.example` |

## Details

**GP-QA-001** · `lib/intelligence/followups.ts`. *Reproduce:* share an email "Could you confirm the $5,000 payment was received?" and leave it unanswered for three days; every editor is notified with the subject, every member can read the quote. *Cause:* the only place that stores suggestions without the money check of `analysis.ts`. *Fix:* same check; restricted, and only finance access is notified. *Evidence:* test; a manager and a member can't see it, finance can. Suggestions stored earlier keep their old setting; they expire after 14 days.

**GP-QA-002** · `lib/intelligence/{analysis,notify}.ts`. *Reproduce:* a client writes "The second payment has been transferred." *Cause:* payment messages used the general notice and only team members get it. *Fix:* "A message mentions a payment: check it against the records"; to owners and admins if no one on the team has finance access. The amount collected never changes by itself. *Evidence:* test, and Atlas stage 8.

**GP-QA-003** · `lib/admins.ts`. *Reproduce:* manager with edit and finance rights, made a member, then manager again. *Cause:* the rights stayed in `project_member`. *Fix:* cleared when someone leaves or enters the manager roles. *Evidence:* test. There was no access while demoted.

**GP-QA-004** · `lib/intelligence/sync.ts`. *Reproduce:* Cancel while a page is read. *Cause:* the page's last write put "running" over the request. *Fix:* the request stays. *Evidence:* `tests/intelligence/sync.test.ts`.

**GP-QA-005** · `lib/workspace-read.ts`, `components/admin/{projects-panel,project-cards}.tsx`. *Reproduce:* a manager with view-only rights moves the project: refused. *Cause:* the screen checked the role only. *Fix:* the list says who may edit. *Evidence:* test and browser.

**GP-QA-006** · `components/admin/{workspace-shared,notification-bell,notifications-panel}.tsx`. *Cause:* the answer was read as JSON unchecked. *Fix:* plain sentences. *Evidence:* test.

**GP-QA-007** · bell, notifications page, `app/api/admin/notifications/route.ts`. *Cause:* closing marked everything. *Fix:* marks only up to the newest one shown. *Evidence:* types, the source check in the test and reading the code; not tried live.

**GP-QA-008** · `app/admin/workspace.css`. *Reproduce:* `/admin/projects/1?tab=tasks` at 375 px: page 858 px wide. *Cause:* hidden labels placed outside the board's scroll area. *Fix:* the board contains them. *Evidence:* browser, 375 px after the change; no automated test.

**GP-QA-009** · `lib/projects-http.ts`. Browsers always send `Origin` on writes from another site, and the session cookie is not sent with them, so it can't be used against anyone.

**GP-QA-010** · `tests/intelligence/email-inbox.test.ts`. No assertion failed and no error was printed; 18 tests did not start. It passed alone three times and in the full runs before and after. Cause not proven; many in-process databases run at once.

**GP-QA-019 to 021:** [FINAL_RELEASE_REPORT](../release/FINAL_RELEASE_REPORT.md), `tests/wave7c.test.ts`.

**GP-QA-009, 011 to 018:** details and evidence are in [WAVE_7B_REPORT](WAVE_7B_REPORT.md) and the reports it links. 009, 011, 012 and 013 have tests in `tests/wave7b.test.ts`; 015 to 017 were checked in the browser.

## Checked and not a fault

- Salespeople can only use a demo folder that already holds a demo of theirs.
- Archived projects accept no telemetry until restored ([ARCHITECTURE](../production-intelligence/ARCHITECTURE.md)). The brief asked for monitoring by service status; the earlier decision was kept, because nobody can open an archived project to take a leaked key back.
- Automatic tasks need the project to be Active.
- The stored monthly income of a cancelled project is corrected by every reader.
