# Importing a project plan

For project managers with edit rights on the project, and admins. Nothing changes in the project until you approve.

## Make a plan
Open the project, **Tasks & Milestones**, **Import Project Plan**. Then one of:
- **Upload document** (PDF, Word, Markdown, text) or **Paste brief**: Gameplan's AI prepares the plan. You can leave the page meanwhile. The text goes to the AI provider, so leave out contracts and prices.
- **Import structured JSON**: needs no AI. To get the JSON from Claude, ChatGPT, Gemini or another AI: **Copy AI prompt**, paste it there with your brief at the end, and save the answer. **Download template** gives you the empty format.

## Review
- Open a milestone, then a task, to change its title, description, acceptance criteria, priority, weight, deadline, milestone or what it waits for. Changes save by themselves.
- Weight is effort (1 very small, 3 standard, 13 major). The percentage next to it is its share of the plan.
- **Assign**: pick a person on the task, or select several tasks and use **Assign to**. Only project members are listed. The role in brackets is the plan's suggestion.
- Red errors must be fixed. "Things to check" and open questions are for you to judge.

## Approve
**Continue to approval** shows what will be created, changed and deleted, and the effect on progress. **Approve and create** does it all in one step, or nothing if something fails. New tasks start in Backlog. Clients with a portal see the milestone titles, dates and progress, never the plan itself.

## Revise
Import the new version the same way. For a document, choose "a new version of…". For JSON, keep the `planKey` and the keys of unchanged items. The review then marks every item:
- **New / Changed / Unchanged.** Changes to fields nobody touched are taken over.
- **Edited by hand** or **Task is done**: the project's version stays unless you choose "Use the plan's".
- **Already in project**: a task with the same title exists and is used. Choose "Create it anyway" for a second one.
- **Deleted earlier**: somebody deleted it. It stays out unless you choose "Create it again".
- **Not in this version of the plan**: stays unless you choose Delete. Finished tasks can't be deleted here.

Assignees and statuses of existing tasks never change. Earlier revisions stay under **Plans of this project**.

## If something goes wrong
| Message | What to do |
| --- | --- |
| No readable text | The PDF is a scan. Upload one with selectable text or paste the text |
| Already been imported | It is the same plan. Change it first, or open the earlier import |
| AI budget is used up | Try later, ask an admin to raise the budget, or import JSON |
| The project changed while you were reviewing | Someone edited it. Check the refreshed comparison and approve again |
| Someone else changed this plan | Reload to see their version |
