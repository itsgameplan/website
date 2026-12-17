# Decision log

Newest last. Each entry: what was decided, and why.

| ID | Decision | Why |
| --- | --- | --- |
| D-01 | The schema stays in the additive SQL strings applied by `db:migrate`; `prisma/schema.prisma` is a mirror | That is how production is migrated today. Two migration systems would drift |
| D-02 | All work and tests use a separate local Postgres cluster, never `.env.local` | `.env.local` points at production |
| D-03 | `DATE` columns come back from the pool as `YYYY-MM-DD` strings | A calendar date has no time zone; a JavaScript `Date` gives it one and moves it a day |
| D-04 | Progress is completed weight ÷ total weight everywhere; a project with no tasks shows "No tasks yet" | One rule for list, detail, dashboard, milestones and portal |
| D-05 | The dashboard average counts only projects that have tasks and are not cancelled | The old rule counted an empty project as 0%, which understated real progress. `docs/workspace.md` is updated |
| D-06 | Archived projects answer 404 on every project route, admins included | An archived record should not change. Previously only lists hid it |
| D-07 | Tabs and filters live in the address: tabs add a history entry, filters replace it | Refresh, Back and shared links work, and the dashboard can link to a filtered list |
| D-08 | Amounts in different currencies are never added; each currency has its own total | There is no exchange-rate source, so a sum would be invented |
| D-09 | A removed team member who is added again is reinstated with a new password and no old project access | The email is unique, and old access should not come back silently |
| D-10 | Unlinking a demo or demo folder from a project never deletes it; deleting a folder says which projects lose the link | Links and records are different things |
| D-11 | Performance claims use `scripts/measure-pages.mjs` numbers from the same machine and seed | Local timings are not production timings, so only before and after are compared |
| D-12 | `workspace-panels.tsx` was split mechanically before being changed | Reviewable files, and several people can work at once |
| D-13 | Deleting a comment hides it and keeps the stored text | It may be the only record of what a client wrote |
| D-14 | Text of messages deleted in Gmail is hidden, and removed by the normal retention sweep, not at once | Immediate erasure is a new deletion policy, which is the owner's choice |
| D-15 | Notes taken from emails are never shown in the client portal | They can quote private mail and name the approver |
| D-16 | AI calls reserve their highest likely cost first, then record the real cost. A model without a known price is charged at the highest rate and flagged | Parallel calls could all pass the old check and overspend |
| D-17 | A contract without a start date has nothing due or overdue | It used to count as due "today", every day, so it could never become overdue |
| D-18 | An instalment is overdue from the day after its due date | On the day itself it is due |
| D-19 | The contract value can't go below what was collected unless the same save lowers the collected amount | Received money used to disappear silently |
| D-20 | Cancelled projects bring no monthly income; completed ones still do | Hosting and maintenance normally continue after delivery |
| D-21 | Admins can list and restore archived projects | Archiving had no way back, so a misclick needed database access |
| D-22 | No extra indexes for the dashboard | No slow query was measured. Candidates are in HANDOVER |
| D-23 | Resetting a portal password needs an owner or admin, or edit rights on every project that client is linked to | The login is shared: whoever resets it could read the other projects |
| D-24 | Activity sent to the project page carries only the client's name from its stored details | The details hold contract figures |
| D-25 | Only wrong passwords count toward the portal limit: 8 per email and address, 60 per email, in 15 minutes | Counting every try let a stranger lock a client out |
| D-26 | Edit forms send only the fields changed since they opened | A save must not undo a colleague's newer change |
| D-27 | An AI call that times out is recorded at its estimated cost | It may have been billed; recording nothing would hide it |
| D-28 | One project per demo, enforced by a unique `demo_id` in `project_conversion` and a row lock on the demo | Double clicks, retries and two people at once must end with the same project |
| D-29 | Sales is a role (`SALES`) plus `demo.owner_id`; a demo without an owner is for admins only | Nobody gains access to existing demos by accident |
| D-30 | `REVIEW` is the only new delivery status; contract, deployment and payment states are derived, ongoing service has its own column | One status for everything would let a delivery change alter money |
| D-31 | Completed work is reopened before anything else; only admins reopen a cancelled project | Keeps the history honest |
| D-32 | The signed contract is an ordinary project document marked `finance_only` | Reuses storage and checks; a second file system would drift |
| D-33 | A converted demo can't be deleted, and its accepted cover is kept | It is the record of what the client accepted |
| D-34 | The manager is filled in for old projects only where exactly one project manager has edit rights | Anything else would be a guess |
| D-35 | A user name and password inside a demo's link are left out of everything conversion shows the project team. A demo that an admin links by hand keeps its link as before | The person converting doesn't choose to publish the login |
| D-36 | Sales staff see and choose only project folders that hold a project they are on, but may type a new folder name | A folder's name can be a client's name; the conversion form still needs a destination |
| D-37 | A salesperson who converts a demo joins the project without edit rights | They follow the work; the delivery team runs it |
| D-38 | Activity says that contract finance or a document changed, without names or figures, also to people without finance access | Same as the existing `finance.updated` entry. Found in review and kept |
| D-39 | The AI prompt does not mention `REVIEW` yet; a person can choose it when editing a suggestion. Impossible moves are dropped | A prompt change makes every thread eligible for paid analysis again. Do it with the next prompt version |
| D-40 | Cloudflare builds demos straight from GitHub; Gameplan never builds and never reacts to a push with a build | One pipeline, no untrusted code on our server ([DEPLOYMENT_ARCHITECTURE.md](DEPLOYMENT_ARCHITECTURE.md)) |
| D-41 | Pages for static sites, Workers Builds for server apps that already carry a Cloudflare adapter | The documented route for each; repositories are never rewritten |
| D-42 | Our own GitHub App is read only; a repository is offered only after an admin approved it | Sales staff see nothing they weren't given, the company site included |
| D-43 | Privacy by Cloudflare Access, confirmed before the first build and tested from outside afterwards | A guest password on our page doesn't protect a public address |
| D-44 | Public demos, build settings and branches: admins only. Deleting the hosting of a won demo: admins only, with the title typed | Hard to undo, or visible to everyone |
| D-45 | Each `demo_hosting` row is its own job instead of an `intelligence_job` | One demo is never handled twice at once, and a change made meanwhile isn't lost |
| D-46 | "Live" is the newest success by Cloudflare's creation time | Late or failed builds can't replace it |
| D-47 | Publish, Reconnect and Restore build the newest version again | Pushes and settings from the time in between were not built |
| D-48 | A separate Cloudflare account for demos | The only full separation from production |
| D-49 | Build logs are not copied into Gameplan | They can contain secrets; the failed step is shown |
| D-50 | The plan format is rebuilt from the audit PDF | The supplied JSON was never found; `id`, nested tasks and text questions are accepted too |
| D-51 | Plans are stored apart from tasks, in three tables | Nothing can affect progress before approval |
| D-52 | One AI call per plan, not per task; code checks the rules | Cheaper, and a circle or an invented date is found for certain |
| D-53 | A deadline the document doesn't state is removed and asked about | An invented date would become a commitment |
| D-54 | Same title in the project: use the existing task | Importing twice must not double the work |
| D-55 | One activity entry and one notification per person for an approval | 100 tasks must not bury everything else |
| D-56 | The uploaded file is not kept, only its text, for 30 days | Members without edit rights can open project documents |
| D-57 | No specialist agents in this wave | The owner asked to save tokens |
| D-58 | Automatic tasks need a workspace switch and a project switch, and count only from that moment | Nothing starts acting on old mail or on every project at once |
| D-59 | Fixed rules decide; the AI's confidence can only hold back | A confident wrong answer must not act |
| D-60 | An automatic task never has a due date or an assignee | Both are commitments of a person |
| D-61 | No approved plan: everything waits | There is nothing to check the scope against |
| D-62 | Team comments only ever lead to suggestions | Colleagues think aloud |
| D-63 | Excluded or possibly extra work is a scope change, not a task | It must not change the progress before someone agrees |
| D-64 | Messages are registered by pointer and digest, without their text | Deleting the source deletes the content |
| D-65 | Every message quoted must be the client's and written after activation | One harmless quote must not carry someone else's request |
| D-66 | Money anywhere in the message makes the item wait, also when the AI didn't quote it | The AI chooses its quotes |
| D-67 | A repeated request waits, also after the task was done or taken back; only a rejected one is left out for 30 days | Silence would lose a client's reminder |
| D-68 | Unread, cut off or held-back messages end in "Read this message yourself" | Nothing a client writes may vanish |
| D-69 | Website messages belong to a project only after an administrator adds them | The address in a form proves nothing |
| D-70 | Clients' AI usage has its own tables, apart from `ai_usage_record` | Gameplan's own AI budget adds that table up; a client must not use it up |
| D-71 | The key decides project and environment; the event can't name them | A leaked or wrong setting can't write into another project |
| D-72 | Daily totals are always remade from their events | Duplicates, late events and two workers then can't make them wrong |
| D-73 | An amount once recorded never changes; only calls without a price are filled in later | Past months must not move when a price does |
| D-74 | A money budget is per project, month and production, untouched by filters | A budget that shrinks with a filter would mislead |
| D-75 | Comparisons use whole days, and none appears when the earlier days weren't fully measured | Otherwise every start of monitoring looks like a jump |
| D-76 | Unknown use is "No data", also in budgets, and sorts last | Silence must not look like thrift |
| D-77 | No completion rate unless the application reports endings | An answer from the AI is not a satisfied user |
| D-78 | Response times are stored per day in steps of 2% | Median and P95 over any period without reading events, within 1% |
| D-79 | Budget warnings go only to people with finance access; the others go to editors | A title with "158% of budget" is financial information |
| D-80 | Nested loops are switched off while totals are made | Right after a burst PostgreSQL expects few rows and needed over a minute for 100,000 calls; now about 1 second |
| D-81 | A call refused before any work is `NOT_BILLED`, not missing | It cost nothing, and the gap warning must mean something |
| D-82 | A complete report replaces a partial one of the same answer; ids under 16 characters don't identify an answer | Some servers count answers from 1 again |
| D-83 | Ids sent by applications are stored scrambled with the server's secret | Someone with only the database can't find a phone number by trying |
| D-84 | At most 100 model names per application, real currencies only | Daily totals are kept for good, and one key must not fill them or slow the pages |
| D-85 | Keys of an archived project rest | Nobody can open it to revoke them |
| D-86 | Usage belongs to the project's day; an application has no time zone of its own | A budget month must mean the same for all applications |
| D-87 | The SDK groups events while requests are under way, also in immediate mode | One request per event ran into the limit at about 10 a second |
| D-88 | Protective headers only on private areas; no script policy yet | Public pages were out of scope, and a script policy needs nonces on every page |
| D-89 | One server view file per admin page | A shared file sent every panel to every page |
| D-90 | A production start without a required setting stops | The host then keeps the running version, instead of a site where nobody can sign in |
| D-91 | The health address leaves the database alone unless asked | Checks every few seconds would keep a sleeping Neon database awake, and a database fault would take the public site down |
| D-92 | Node fixed at 24 | Everything was tested with it; an open range moves to new versions unasked |
