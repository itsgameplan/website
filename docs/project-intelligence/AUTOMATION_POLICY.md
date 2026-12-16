# What the AI may do by itself

Rules in `lib/intelligence/policy.ts`, checked again in `lib/intelligence/automatic.ts` at the moment of acting.

## Two switches, both needed

1. Workspace: `AI_AUTO_TASKS_ENABLED=true` on the web server and the worker. Off by default.
2. Project: Communications → **AI and client messages** → "Create clear tasks automatically". Without a setting a project works as before: shared email is read, every suggestion waits, discussions are not read.

Turning on starts now. Older messages never create a task by themselves.

## Allowed without a person

- **Create a task** in the backlog, with a description, acceptance criteria and a weight. Never a due date, never an assignee.
- **Attach a message to an open task** it clearly speaks about.

Anything else waits: dates, status, people, milestones, scope, money, approvals, closing or removing work, replies to clients.

## Every one of these makes an item wait

| Shown as | Rule |
| --- | --- |
| Suggest-only project, or workspace switch off | `REVIEW_MODE`, `AUTO_SWITCHED_OFF` |
| Project not Active or Review | `PROJECT_NOT_ACTIVE` |
| No approved plan, scope not shown, change, or excluded | `NO_APPROVED_PLAN`, `SCOPE_UNCLEAR`, `SCOPE_CHANGE`, `OUT_OF_SCOPE` |
| Not from a known client contact, or from the team. Every quoted message counts | `UNKNOWN_SENDER`, `FROM_TEAM` |
| Written before the switch was turned on | `BEFORE_ACTIVATION` |
| The thread belongs to several projects | `SEVERAL_PROJECTS` |
| Money anywhere in the message or the proposed text | `MONEY` |
| Contract wording | `CONTRACT` |
| Contradictions, vague request, or confidence under 75% | `CONFLICTING`, `UNCLEAR`, `UNSURE` |
| Similar open task, or a similar one is finished | `POSSIBLE_DUPLICATE`, `REPORTED_AGAIN` |
| An attempt to instruct the AI anywhere in the conversation | `SUSPICIOUS` |
| Approval, rejection, deadline and the like; or somebody took the same task back before | `NEEDS_DECISION` |
| More than 10 automatic tasks in 24 hours | `DAILY_LIMIT` |

The AI's confidence can only hold an item back. It never lets one through.

## Messages that try to instruct the AI

What such a message asks for is dropped and a person is asked to read it. Requests in other messages of the same conversation are kept, but wait. The AI has no tools, so a message can't make it do anything else.

## Undo

**Revert** removes the task while nobody has touched it. After an edit, a start or a linked message it stays, and you change it on the board. A task that was taken back is not created again by itself.
