# From a message to project work

Every channel ends in the same path. Nothing here is a second task system, queue or AI budget.

```
Gmail thread shared with a project ─┐
Client portal comment ──────────────┤  communication_event     analysis.ts            policy.ts          automatic.ts
Team comment (off by default) ──────┼─► one row per message ─► context, AI answer, ─► reasons to wait ─► task, source, notice
Website message an admin filed ─────┘  and project            checked in code        none → READY        (one transaction)
                                                                                     any → review queue
```

| Step | File | What it guarantees |
| --- | --- | --- |
| Register | `lib/intelligence/events.ts` | One row per message and project, however often it arrives or in how many mailboxes. Holds a pointer and a digest, never the text |
| Queue | `jobs.ts`, `worker.ts` | `ANALYZE_THREAD` as before, `ANALYZE_DISCUSSION` (a minute after a comment, so a series is read together), `COMMUNICATION_SWEEP` every 15 minutes |
| Context | `context.ts` | One project only: approved scope, milestones, open and recently finished tasks, members, the conversation. New messages are marked; the rest is context |
| Ask | `ai/prompt.ts`, `ai/provider.ts` | Through `meteredCall`: budget, usage record, duration. No database transaction is open. A second, stronger model is asked only for sensitive or doubtful answers |
| Check | `verifySuggestions` in `analysis.ts` | Quotes must be in the message, references must exist in this project, dates and amounts must be in the quote |
| Decide | `policy.ts` | See [AUTOMATION_POLICY](AUTOMATION_POLICY.md) |
| Store | `run` in `analysis.ts` | Project lock, then only messages still waiting count. Suggestions, handled messages and the finished analysis are one transaction |
| Apply | `automatic.ts` | Everything that can have changed is checked again on locked rows |

## States of a message

`NEW` waits, with a reason when something is wrong (`BUDGET`, `AI_ERROR`). `DONE` was read. `SKIPPED` was not read, and says why: `COURTESY`, `NOT_ALLOWED` (deleted or no longer permitted), `SWITCHED_OFF`, `AI_FAILED`.

- Failed readings are tried again after 1, 2, 3 … hours. After 8 tries a "Read this message yourself" item goes to the review queue and the editors are notified.
- Messages that failed are read one at a time, after the others, so one unreadable message holds up nobody.
- A conversation with more than 15 new messages is read in parts, oldest first. When a long thread is first shared, its newest 60 messages count.
- A message over 6,000 characters is read up to there, and a person is asked to read the rest.

## Adding a channel

Register its messages (an `INSERT` into `communication_event`), load their text in `discussionMessages`, and add the permission check to `stillAllowed`. Everything after that is shared.
