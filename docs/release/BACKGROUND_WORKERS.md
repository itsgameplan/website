# Background work

The website only adds work to queues in the database. It never starts a worker. The worker or the tick address does the work; both may run together, and several workers may too, because each job is locked by one.

| Job | Starts | Does |
| --- | --- | --- |
| `GMAIL_BACKFILL`, `GMAIL_INCREMENTAL` | Connecting; push; every 15 min | Reads mail |
| `GMAIL_RECONCILE_ALL`, `GMAIL_WATCH_RENEW` | Every 15 min; daily when due | Finds missed mail, renews push |
| `MATCH_THREAD`, `EMAIL_BRIEF` | New mail | Finds the project, writes the summary |
| `ANALYZE_THREAD`, `ANALYZE_DISCUSSION`, `COMMUNICATION_SWEEP` | New messages; every 15 min | Suggestions and tasks |
| `PROJECT_PLAN` | Document or brief uploaded | Prepares the plan |
| `FOLLOW_UP_SCAN`, `DIGEST` | Every 6 h; from 05:00 UTC, weekly on Monday | Reminders and summaries |
| `EXPIRE_SUGGESTIONS`, `RETENTION_SWEEP` | Hourly; daily | Clean-up |
| Demo hosting (`demo_hosting`) | A change, or when due | Makes Cloudflare match |
| Telemetry totals | New events | Adds up, checks budgets |

| Situation | What happens |
| --- | --- |
| Error | Retried later each time, then `DEAD` |
| Wrong credentials or request | `DEAD` at once |
| AI budget used up | Waits 6 hours (daily) or 24 hours (monthly), not a failure |
| Worker stops mid-job | Free again after 15 minutes; demo work after 5 |
| Same job twice | One key per job prevents it |
| AI too slow | Ends after `ANTHROPIC_REQUEST_TIMEOUT_MS`; the estimate is recorded as cost |
| Google, GitHub or Cloudflare down | Only that work waits |
| Restart of the website | No effect on jobs |

On a stop signal the worker finishes its round, up to 55 seconds plus the current job. Render waits 30 seconds by default, so set 300. The stop signal could not be tried on Windows.

**More speed:** one worker is enough to start. Add a second if jobs wait longer than a few minutes; AI calls at once are limited per process.

**Dead jobs:** Intelligence, Integration health shows the queue. Causes and repair: [RUNBOOK](../project-intelligence/RUNBOOK.md), sections 2 to 4.
