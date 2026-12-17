# End-to-end results: Atlas

`tests/wave7-atlas.test.ts`, 12 of 12 pass. It uses the real route handlers, services and worker functions on an in-process PostgreSQL. GitHub, Cloudflare and the AI are stand-ins; nothing was sent to anyone.

| Stage | Result |
| --- | --- |
| 1 Sales | Demo from an approved repository online; unapproved one refused; folder, guest and owner rules hold |
| 2 Update | One commit delivered three times gives one deployment; a failed build leaves the working version online |
| 3 Conversion | Three attempts, two at once: one project with manager, folder, contact and accepted commit |
| 4 Contract | 300,000 EGP; 100,000 collected; 200,000 left; 15,000 a month kept apart; finance page agrees |
| 5 Team | Manager edits, member only reads, finance figures closed to both, strangers refused |
| 6 Plan | 3 milestones, 12 tasks, weight 100; approving or importing again adds nothing |
| 7 Work | 40% in workspace, list, dashboard, portal list and portal project |
| 8 Messages | Bug: task. Repeat: linked to it. Mobile app: scope question, progress unchanged. Approval: waits as a record to confirm. Payment: finance told, nothing booked. Thanks: nothing |
| 9 Revision | Finished and hand-edited work kept, omitted task stays, two added, progress as announced, applied once |
| 10 Delivery | 100%, completed; 200,000 still owed, monthly service active |
| 11 Production AI | 4 calls, 14.20 USD, 4 tasks with 3 completed (75%), 4.73 USD per completed task, 7.1% of 200 USD; duplicates ignored; staging apart; cost hidden without finance access |
| 12 Archive | History and money unchanged, changes refused for manager, admin and finance, portal closed, telemetry refused until restored |

Differences from the brief: the client's approval becomes a suggestion a person confirms. Archived projects stop accepting telemetry (see [ISSUE_REGISTER](ISSUE_REGISTER.md)). The forecast itself is tested in `tests/telemetry`, not here: one day of data is too little for one.

Over HTTP against the production build and PostgreSQL 18: `tests/e2e`, 13 of 13 pass.
