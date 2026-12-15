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
