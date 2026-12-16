# Client messages and automatic tasks: guide for administrators

GamePlan can read client messages for a project, suggest work, and create the clearest tasks by itself. You choose how much, per project.

## Turn on automatic tasks

1. Approve a plan for the project (Tasks & Milestones → Import Project Plan). Without one the AI can't tell what is agreed, and everything waits.
2. Set `AI_AUTO_TASKS_ENABLED=true` for the web server and the worker, once for the whole workspace.
3. Open the project → **Communications** → **AI and client messages** → **Create clear tasks automatically** → Save.
4. Tick **Client portal messages** to include them. **Team discussion** includes internal comments; they only lead to suggestions.

It counts from that moment. Start with one project and look at **Done by AI** every day for the first week.

## Only suggestions, or nothing

**Suggest only**: a person approves everything. **Off**: the project's messages are not sent to the AI; messages written meanwhile are not read later either.

## Connect Gmail

Each person does this for their own mailbox: name (top right) → **Email settings** → **Connect Gmail**, add a rule for the client, then allow **AI processing**. Being connected is not enough: the AI reads a thread only when it is shared with the project *and* its owner allows AI. Details: [USER_GUIDE](USER_GUIDE.md).

## Check that messages are with the right project

- **Intelligence → Unassigned** lists email GamePlan could not place. The mailbox owner is notified. Email that fits several projects is never placed by itself.
- Website messages: **Messages** → open one → **Add to a project**. Until then the AI does not read it for any project.
- Wrong project: withdraw the thread under Communications, or press **Wrong project** on the suggestion.

## Look at what the AI did

- **Intelligence → Done by AI**, or the "Created by AI" mark on the task. Open the task for its source.
- Editors get a notice for each automatic task. In the activity it says "GamePlan AI".
- New tasks have no date and no assignee. Set them.

## Possible duplicates

**Intelligence → Possible duplicates** shows the similar task. **Add to this task** keeps one task and attaches the message. **Approve** creates a second one. **Reject** does nothing, and leaves the same request out for 30 days.

## Scope changes

**Intelligence → Scope.** **Approve** records it, without a task. **Approve & create task** adds the work to the board and the progress. Neither changes the plan, the price or the contract.

## Correct a mistake

- **Revert** in Done by AI removes the task if nobody touched it. Otherwise change or delete it on the board.
- **Not useful**, **Inaccurate**, **Wrong project** and **Duplicate** record what went wrong.
- Too many mistakes: switch the project to **Suggest only**. It works at once, also for what is already queued.

## "Read this message yourself"

The message tried to instruct the AI, was too long, or could not be read several times. Nothing was done with it. Read it, and add a task by hand if it needs one.

## What it costs

**Intelligence → Overview** shows spending against the daily and monthly budget (`ANTHROPIC_DAILY_BUDGET_USD`, `ANTHROPIC_MONTHLY_BUDGET_USD`). When it is used up messages wait, and the project says how many. Raise the budget, then press **Try again now**. Short thanks never reach the AI.
