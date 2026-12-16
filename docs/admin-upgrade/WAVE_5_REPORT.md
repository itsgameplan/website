# Wave 5: client messages into project work

Branch `wave-5-communication-intelligence`, from `main` at `c34b496`. 16 Dec 2026. Not committed, not deployed.

## 1. Summary

Client messages become tasks, evidence on existing tasks, or items for review. Clear requests inside an approved plan can become tasks without a person, when switched on. **Broad use of automatic tasks is not recommended yet**: Claude has not been measured, and the 95% target is not met with the stand-in either (88.9%).

| Status | What |
| --- | --- |
| **Implemented and verified** | Registering messages, scope check, duplicate protection, policy, automatic tasks, review, undo, settings, notices, retries, permissions, with the stand-in AI and PostgreSQL |
| **Implemented, needs external configuration** | Reading with Claude, live Gmail, automatic tasks (`AI_AUTO_TASKS_ENABLED`) |
| **Partially implemented** | Duplicates and scope across two languages (see 19) |
| **Blocked** | Proof of the 95% target: needs an API key and a small budget |

## 2. Reused
Gmail sync and sharing, thread matching, job queue and worker, `meteredCall` with budgets, suggestions with review and approval, notifications, approved plans (Wave 4), `lib/progress.ts`, project and finance permissions.

## 3. New
Portal, team and website messages as sources; one record per message; scope decisions; automatic tasks and links with their source; tabs Done by AI, Scope and Possible duplicates; project setting; "Read this message yourself"; 76 labelled messages. The task writers moved to `lib/project-writes.ts`, so the worker can use them.

## 4. AI processing
[COMMUNICATION_PIPELINE](../project-intelligence/COMMUNICATION_PIPELINE.md). One call per conversation; a second, stronger one only for sensitive or doubtful answers. No tools for the model, no open transaction during a call.

## 5. Which project
- Email: the existing rules. A thread that fits several projects is never placed by itself, and its owner is now notified.
- Portal and team comments: the project they were written in.
- Website messages: only after an administrator adds them.
- The AI never chooses the project.

## 6 to 9. Rules
[SCOPE_CLASSIFICATION](../project-intelligence/SCOPE_CLASSIFICATION.md) · [AUTOMATION_POLICY](../project-intelligence/AUTOMATION_POLICY.md) (automatic tasks and what needs approval) · [DUPLICATE_PREVENTION](../project-intelligence/DUPLICATE_PREVENTION.md)

## 10. Database
[DATABASE_PLAN](DATABASE_PLAN.md), "Wave 5 changes". Three new tables, new columns, one column that may now be empty. No row is changed.

## 11. Privacy and permissions
- Email is read only while it is shared, its owner allows AI and the mailbox is connected. All three are checked again before a task is made.
- Withdrawn email and deleted comments lose their quotes and the text the AI wrote from them. The title of a task that exists stays.
- The client portal shows no AI text, task title or source. Notices and activity carry no quotes. Items about money go only to people with finance access.
- See [PERMISSION_MATRIX](PERMISSION_MATRIX.md).

## 12. Evaluation
Stand-in only: [COMMUNICATION_EVALUATION](../project-intelligence/COMMUNICATION_EVALUATION.md).

| | Measured (stand-in) | Target |
| --- | --- | --- |
| Automatic task precision | 88.9% (24 of 27) | 95% |
| Precision / recall of requests | 93.0% / 95.7% | – |
| Duplicates prevented | 13 of 13 | – |

## 13 and 14. Tokens and cost
Nothing was spent. **Estimates, not measurements:** instructions and context average 6,840 characters over the 75 test calls, plus 5,800 for the answer format, so about 3,600 tokens in. Answers are assumed at 600 tokens (1,500 for the second call).

| Call | Model assumed | Estimate per message |
| --- | --- | --- |
| First | Haiku 5.5 (0.10 / 0.50 USD per million tokens) | 0.0007 USD |
| Second, when needed | Sonnet 5.5 (2 / 10) | 0.02 USD |

Real projects have more tasks and longer threads, so expect more. Every call records its real tokens, cost and duration.

## 15. Performance
- The pipeline without AI takes about 28 ms per test message (in-memory database).
- The sweep's search over 746 comments took 0.6 ms on PostgreSQL.
- Saving a comment adds three or four small queries. Page times were not measured again.

## 16. Configuration

| Variable | Effect |
| --- | --- |
| `AI_AUTO_TASKS_ENABLED` | New, default `false`. Web server **and** worker |
| `PROJECT_INTELLIGENCE_ENABLED`, `CLAUDE_INTELLIGENCE_ENABLED`, `AI_PROJECT_SUGGESTIONS_ENABLED`, `CLAUDE_EMAIL_PROCESSING_ENABLED` | Existing, needed for reading |

Then the setting per project: [COMMUNICATION_USER_GUIDE](../project-intelligence/COMMUNICATION_USER_GUIDE.md).

The prompt changed, so an already analysed thread becomes due again when a new message arrives in it. Messages read before are only context.

## 17. Migration
Back up, run `npm run db:migrate`, then start the new web server and worker. It can be repeated.

## 18. Rollback
To stop: `AI_AUTO_TASKS_ENABLED=false`, or projects on "Suggest only". To go back to the old build, stop the worker and run the statements below (tried on PostgreSQL). Tasks stay; their sources and the settings are lost.

```sql
BEGIN;
DROP TABLE IF EXISTS project_task_source, project_automation;
ALTER TABLE ai_project_suggestion DROP COLUMN event_id, DROP COLUMN source_type, DROP COLUMN intent, DROP COLUMN scope,
  DROP COLUMN similar_task_id, DROP COLUMN review_reasons, DROP COLUMN automatic;
DROP TABLE IF EXISTS communication_event;
DELETE FROM intelligence_analysis WHERE thread_id IS NULL;
DROP INDEX IF EXISTS intelligence_analysis_discussion_idem;
ALTER TABLE intelligence_analysis ALTER COLUMN thread_id SET NOT NULL;
ALTER TABLE ai_usage_record DROP COLUMN duration_ms;
COMMIT;
```

Suggestions made from discussions stay, without their analysis.

## 19. Limits
- Claude and live Gmail were not tried.
- Arabic request, English task: no shared words, so only the AI can see a duplicate or the link to the plan.
- Two contradictory requests in one message are noticed only if the AI says so.
- "Alike" compares words. Different wording for the same work can pass.
- Attachments are not read.
- The same request is left out for 30 days after a rejection.
- After a failure, retries come hours apart. **Try again now** is at once.

## 20. Ready for Wave 6?
**Yes, for building it.** Tokens, cost, model, purpose, duration and project are recorded per call, and each decision keeps its reasons, so Wave 6 has the data it needs. Automatic tasks should stay off, apart from a pilot project, until the live evaluation reaches the target.
