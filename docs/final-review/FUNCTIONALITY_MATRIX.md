# Functionality matrix, Wave 7A

**A** Atlas test · **T** other automated tests · **H** over HTTP on the real build · **B** screen opened in a browser (375 px) · **R** code read by a reviewer

| Area | Result | Evidence | Limit |
| --- | --- | --- | --- |
| Dashboard | Works | A T H B | |
| Messages, drafts, replies | Works with a fake Gmail | T B R | Real Gmail not used |
| Demos, folders, guests, conversion | Works | A T H B | |
| GitHub and Cloudflare deployment | Works with stand-ins | A T R | Real accounts needed |
| Projects, folders, team, archive, restore | Works | A T H B | |
| Tasks, milestones, dependencies | Works | A T H B | All tasks load at once |
| Plans and revisions | Works | A T B | Real AI not measured |
| Documents | Rules work | T B R | Upload and download need real storage |
| Finance, schedule, CSV | Works | A T H B | Collected is one running total with a history |
| Project Intelligence | Works with the stand-in | A T B | Real AI not measured |
| Production AI monitoring | Works | A T H B | No real client application yet |
| Settings, members, roles | Works | T H B | |
| Client portal | Works | A T H R | Screens not opened again in this wave |
| Notifications | Works | T B | In-app only |
| Background worker | Starts, runs once, stops cleanly | T and one real run | That run had Intelligence switched off; stopping it mid-job is tested only in parts |

## Failure and recovery

Tested automatically: double submission, simultaneous approval and conversion, duplicate webhooks and events, removed and disabled people, missing configuration, invalid uploads, failed transactions, AI timeout, invalid answer and empty budget, unknown price, failed build and clean-up, several currencies, projects without tasks, team or contract.

Not tested: every button clicked by hand, a project with thousands of tasks, screen readers.
