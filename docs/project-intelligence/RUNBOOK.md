# Project Intelligence runbook

Operating guide for the Gmail integration, the background worker and Claude analysis. Setup details are in `GOOGLE_SETUP.md` and `ANTHROPIC_SETUP.md`; member-facing behaviour is in `USER_GUIDE.md`.

Everything is off by default. With no Project Intelligence env vars set, the deploy behaves as if the feature did not exist: admin API routes return 404, the push endpoint returns 404, the tick endpoint returns 401 (no secret) and the worker schedules nothing.

## 1. Database migration

The schema is in `lib/intelligence/schema.ts` and is applied by `npm run db:migrate` (`scripts/db-migrate.ts`, in the same transaction as the workspace schema). It is additive only: `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`. It creates:

`email_connection`, `email_oauth_state`, `email_sync_preference`, `email_sync_state`, `email_thread`, `email_message`, `email_attachment`, `project_contact`, `project_matching_rule`, `project_email_link`, `intelligence_analysis`, `ai_project_suggestion`, `ai_project_suggestion_decision`, `ai_usage_record`, `intelligence_job`, `gmail_push_event`.

Steps (same procedure as `docs/workspace.md` → Deploy):

1. Take a backup or a Neon restore point of the target branch.
2. Run against a non-production branch first, then staging, then production:

   ```sh
   npm run db:migrate          # PowerShell: npm.cmd run db:migrate
   ```

   `db:migrate` uses the direct (unpooled) URL when present.
3. Deploy the app after the migration.
4. Optional: `npm run db:pull` refreshes `prisma/schema.prisma` and the Prisma client. The intelligence module reads and writes through raw SQL on the shared `pg` pool, so regenerating Prisma is not required for it to work.

Never run `prisma db push` or `prisma migrate` against production. Do not use `db:setup` for this deploy (it can reset the seeded admin password).

## 2. Running the worker

Page requests only enqueue work; Gmail sync, matching, analysis and scheduled jobs run in the worker. The queue is the `intelligence_job` table (Postgres, `FOR UPDATE SKIP LOCKED`), so several workers can run at once safely. Pick one of:

**A. Long-running process** (recommended where the host supports background workers):

```sh
npm run intelligence:worker
```

Runs a batch (up to 200 jobs or 55 s), sleeps `INTELLIGENCE_WORKER_POLL_MS` (default 10,000 ms), repeats. Stops cleanly on SIGINT/SIGTERM. Uses `.env.local` if present and `DATABASE_TARGET` like the app. Logs only counts.

**B. Cron one-shot** (every 1 to 5 minutes):

```sh
npm run intelligence:worker -- --once
```

**C. HTTP tick** for hosts without workers or cron shells:

```sh
curl -X POST https://<site>/api/internal/intelligence/tick \
  -H "Authorization: Bearer $INTELLIGENCE_CRON_SECRET"
```

`INTELLIGENCE_CRON_SECRET` must be at least 32 characters (`openssl rand -base64 48`); shorter or missing means every call gets 401. Each call processes up to 100 jobs or about 45 s (`maxDuration` 60 s) and returns counts only. Call it every 1 to 5 minutes from the host's cron.

Every run first calls `scheduleRecurring()` and then drains ready jobs.

### Scheduled work

Scheduled jobs are enqueued by whichever worker runs, keyed so each is enqueued at most once per time bucket (UTC):

| Job | When | What |
| --- | --- | --- |
| `GMAIL_RECONCILE_ALL` | every 15 minutes (Gmail flag on) | enqueues `GMAIL_INCREMENTAL` for each `ACTIVE` connection; this is the polling fallback and also catches missed pushes |
| `GMAIL_WATCH_RENEW` | each run, for connections whose watch is missing or expires within 2 days; at most once per connection per day (push flag on) | calls Gmail `users.watch` (7-day expiry) |
| `EXPIRE_SUGGESTIONS` | hourly | `PENDING` suggestions past `expires_at` → `EXPIRED` |
| `FOLLOW_UP_SCAN` | every 6 hours (00, 06, 12, 18 UTC) | deterministic follow-up suggestions (suggestions flag on) |
| `DIGEST` DAILY | daily after 05:00 UTC | digest notifications (summaries flag on) |
| `DIGEST` WEEKLY and MANAGEMENT | Mondays after 05:00 UTC | same |
| `RETENTION_SWEEP` | daily after 05:00 UTC | deletes threads older than `INTELLIGENCE_EMAIL_RETENTION_DAYS` (default 365) since their last message, OAuth states older than a day, push receipts older than 14 days, and succeeded/cancelled jobs older than 14 days |

Event-driven jobs: `GMAIL_BACKFILL` (one page of 50 messages, re-enqueues itself up to `GMAIL_BACKFILL_MAX_MESSAGES`, default 2,000), `GMAIL_INCREMENTAL` (from push, reconcile, member "sync now"; imports at most `GMAIL_INCREMENTAL_MAX_MESSAGES`, default 150, then saves its cursor and continues in a new job), `MATCH_THREAD` (after a stored thread changes), `ANALYZE_THREAD` (after a thread is confirmed and shared, if email processing is on).

### Retries and dead letters

- Failed jobs retry with exponential backoff (30 s, 60 s, 2 min, ... capped at 6 h), up to `max_attempts` (default 5). Then the job becomes `DEAD`.
- Not retried (straight to `DEAD`): revoked/disconnected Gmail (`OAuthError` revoked, not_connected, not_configured), Gmail 4xx other than rate limits, Claude unavailable (flag off or bad key), Claude 400 or refusal.
- Budget reached: the job is re-queued without using an attempt (6 h for daily, 24 h for monthly).
- A job left `RUNNING` by a crashed worker is returned to `QUEUED` after 15 minutes.
- After 3 consecutive Gmail sync failures, the mailbox owner gets one "Gmail sync is failing" notification.

## 3. Monitoring

### Admin overview

Admins (OWNER/ADMIN) get integration health from `GET /api/admin/intelligence/health`, shown on the admin Intelligence overview: effective flags, each member's connection status (name, status, last sync, consecutive failures, backfill state, watch expiry, a short last error; no mailbox addresses, no mail content), job counts by kind and status for the last 7 days, today's and this month's AI spend against the budgets, analyses by status, and this month's cost per project. Admin rights never open anyone's private mail.

Watch for: connections in `NEEDS_RECONNECT`; `consecutive_failures` above 0 for long; any `DEAD` jobs; spend close to budget; `FAILED` analyses.

### SQL snippets

Run against the target database (read-only unless stated).

Queue state:

```sql
SELECT kind, status, count(*) FROM intelligence_job
WHERE created_at > now() - interval '24 hours' GROUP BY 1, 2 ORDER BY 1, 2;
```

Dead letters:

```sql
SELECT id, kind, connection_id, attempts, last_error, updated_at
FROM intelligence_job WHERE status = 'DEAD' ORDER BY updated_at DESC LIMIT 50;
```

Requeue one dead job after fixing the cause (writes):

```sql
UPDATE intelligence_job SET status = 'QUEUED', attempts = 0, run_after = now(),
  locked_at = NULL, locked_by = NULL, finished_at = NULL, updated_at = now()
WHERE id = <job id> AND status = 'DEAD';
```

If this fails with a unique violation, an identical job (same idempotency key) is already queued; leave the dead one. Requeue all dead jobs of one kind by replacing `id = ...` with `kind = '<KIND>'` (same caveat).

Jobs stuck running:

```sql
SELECT id, kind, locked_by, locked_at FROM intelligence_job
WHERE status = 'RUNNING' AND locked_at < now() - interval '15 minutes';
```

(The next claim resets these automatically.)

Suggestions stuck in `EXECUTING` (approval runs inside the web request; a crash mid-request can leave one):

```sql
SELECT id, project_id, type, updated_at FROM ai_project_suggestion
WHERE status = 'EXECUTING' AND updated_at < now() - interval '10 minutes';
```

For each, check whether the change landed:

```sql
SELECT action, created_at FROM project_activity
WHERE metadata->>'suggestionId' = '<suggestion id>' ORDER BY created_at;
```

If there is an `ai_suggestion.applied` (or `ai_suggestion.acknowledged`) row, set it `APPLIED`; otherwise set it `FAILED` so a person can redo it by hand (writes):

```sql
UPDATE ai_project_suggestion SET status = 'FAILED',
  execution_error = 'Interrupted during apply; check the project and redo by hand if needed.', updated_at = now()
WHERE id = <suggestion id> AND status = 'EXECUTING';
```

Spend:

```sql
SELECT date_trunc('day', created_at) AS day, model, count(*) AS calls,
  sum(input_tokens) AS input, sum(output_tokens) AS output, sum(cache_read_tokens) AS cache_read,
  round(sum(cost_usd_micros) / 1e6, 4) AS usd
FROM ai_usage_record WHERE created_at >= date_trunc('month', now())
GROUP BY 1, 2 ORDER BY 1 DESC, 2;
```

Spend per project this month:

```sql
SELECT p.title, count(*) AS calls, round(sum(u.cost_usd_micros) / 1e6, 4) AS usd
FROM ai_usage_record u JOIN project p ON p.id = u.project_id
WHERE u.created_at >= date_trunc('month', now()) GROUP BY p.title ORDER BY usd DESC;
```

Connections:

```sql
SELECT c.id, u.name, c.status, c.last_sync_at, s.consecutive_failures, s.backfill_status,
  s.watch_expiration, left(c.last_error, 120) AS last_error
FROM email_connection c JOIN "user" u ON u.id = c.user_id
LEFT JOIN email_sync_state s ON s.connection_id = c.id ORDER BY u.name;
```

Failed analyses:

```sql
SELECT id, thread_id, project_id, model, error, created_at FROM intelligence_analysis
WHERE status = 'FAILED' ORDER BY created_at DESC LIMIT 20;
```

## 4. Incident playbooks

### Token revoked / NEEDS_RECONNECT

Cause: the member removed GamePlan from their Google account, changed their password, an admin revoked access, the refresh token expired (External app in Testing status: every 7 days), or Google returned 400/401 on refresh.

Effect: the connection moves to `NEEDS_RECONNECT`, its access token is wiped, the member gets one "Reconnect Gmail" notification, Gmail jobs for it go `DEAD` without retrying. Stored mail stays.

Fix: the member reconnects from Settings → Email. Sync resumes from the stored cursor (or a controlled resync if it expired). If many connections flip at once, suspect the OAuth client: a wrong or rotated `GOOGLE_OAUTH_CLIENT_SECRET` makes Google answer 400/401 on every refresh, and the code then marks every connection `NEEDS_RECONNECT`. Fix the secret first, then ask members to reconnect.

### Google outage or 429s

The Gmail client retries 429, 5xx and `rateLimitExceeded` 403s up to 4 times in-process (honouring `Retry-After`, max 30 s), then the job retries with backoff. Nothing to do for short outages. For long ones, jobs may go `DEAD` after 5 attempts; requeue them (SQL above) once Google recovers, or just wait: the 15-minute reconcile enqueues a fresh incremental sync for every active connection anyway. If one member hits per-user quota repeatedly during a large backfill, lower `GMAIL_BACKFILL_MAX_MESSAGES` or ask them to narrow their rules.

### Expired history cursor

Gmail answers 404 to `history.list` when the stored `historyId` is too old (typically after about a week without sync). The worker handles it: it takes a fresh cursor from the profile and starts a bounded backfill over the member's rules (controlled resync). Messages already stored are upserts, so nothing is duplicated. Check `email_sync_state.backfill_status` moves to `COMPLETED`.

### Pub/Sub not delivering

Symptoms: new mail appears only every 15 minutes; `gmail_push_event` gets no new rows.

Check, in order:

1. Push flag effective: the health endpoint's `flags.gmailPush` is `true` (needs `GMAIL_PUSH_SYNC_ENABLED=true` and `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUSH_AUDIENCE`, `GMAIL_PUSH_SERVICE_ACCOUNT`).
2. Watches registered: `email_sync_state.watch_expiration` is in the future for active connections. If null, check `GMAIL_WATCH_RENEW` jobs for errors (a 403 usually means `gmail-api-push@system.gserviceaccount.com` lacks Publisher on the topic, or the topic name is wrong).
3. Subscription delivery metrics in the Cloud console: 401s mean the audience or service account does not match the env vars exactly (the email check is case-sensitive); 404s mean the push flag is off in the app; 5xx means the app or database is down.
4. Endpoint URL is public HTTPS and not blocked by a firewall or auth proxy.

Sync keeps working through polling meanwhile; this is a latency issue, not data loss.

### Anthropic outage or budget reached

- Outage / 5xx / 429 / timeouts: the SDK retries twice, then the job retries with backoff. Long outages can push `ANALYZE_THREAD` jobs to `DEAD`; requeue them afterwards. Suggestions simply arrive later.
- Bad key (401/403): jobs go `DEAD` with "Anthropic rejected the API key". Fix `ANTHROPIC_API_KEY`, restart, requeue.
- 400 (for example a model that rejects `effort`): set that tier's `ANTHROPIC_*_EFFORT=none` or fix the model id, then requeue.
- Budget reached: jobs are deferred (6 h daily, 24 h monthly) without using attempts. To resume sooner, raise `ANTHROPIC_DAILY_BUDGET_USD` / `ANTHROPIC_MONTHLY_BUDGET_USD` and restart; deferred jobs still wait for their `run_after`, so if needed set `run_after = now()` on `QUEUED` `ANALYZE_THREAD` jobs. Before raising the budget, check the spend query for a runaway project.

### Suspected prompt injection

The model is told email content is data. A thread it flags `PROMPT_INJECTION` only yields notes and risks; every suggestion still needs verbatim evidence and a human approval; the model has no tools.

If someone reports a suspicious suggestion:

1. Reject or dismiss it with feedback (`INACCURATE`).
2. Look at the analysis: `SELECT safety_flags, classification, summary, result FROM intelligence_analysis WHERE id = <analysis_id>;` (`analysis_id` is on the suggestion).
3. If the sender is hostile, the mailbox owner can ignore the sender or domain (unassigned inbox) or withdraw the thread from the project; withdrawing dismisses pending suggestions quoting it and deletes its analyses.
4. If something was applied, revert it from the suggestion (where supported) or fix it by hand; `project_activity` holds before/after values.
5. To stop all AI analysis immediately, see Emergency kill switch.

### Wrong project association

- The mailbox owner (or a project editor for their own project) removes the link from the thread; it becomes `REJECTED`, is unshared, pending suggestions from it are dismissed and its analyses deleted. Matching never re-creates a rejected link.
- If the match came from a shared rule or contact (project matching settings), fix the rule so it does not recur.
- Applied changes from that thread are not undone automatically; revert them from each suggestion or by hand.
- Feedback `WRONG_PROJECT` on suggestions helps measure the problem.

### A member leaves

Mailbox data belongs to the member. When someone leaves:

1. Preferably, before access is removed, they disconnect with "delete synced mail" (revokes at Google, cancels jobs, deletes the data).
2. Otherwise run, from a machine with the production env (non-interactive; verify on staging first):

   ```sh
   node --env-file-if-exists=.env.local --import tsx -e "(async () => { const { disconnect } = await import('./lib/intelligence/google-oauth.ts'); const { deleteUserMailData } = await import('./lib/intelligence/retention.ts'); const { pool } = await import('./lib/db.ts'); console.log(await disconnect('<user id>', true)); await deleteUserMailData('<user id>'); await pool.end(); })()"
   ```

   `disconnect(userId, true)` revokes the token at Google (best effort), wipes tokens, cancels queued jobs and deletes the synced mail. `deleteUserMailData(userId)` (`lib/intelligence/retention.ts`) deletes the mail for every connection of that user and wipes tokens; it does **not** revoke at Google or cancel jobs on its own, which is why `disconnect` runs first.

   If the `-e` form fails to resolve the project's `@/` imports in your environment, run the same two calls from a small script under `scripts/` with `node --env-file-if-exists=.env.local --import tsx <script>`.
3. What happens to their data: threads, messages, attachment metadata, links and analyses are deleted. Decided suggestions stay as an audit trail with their evidence quotes removed; pending ones from that mail are dismissed. Changes already applied to projects stay (they are project records).
4. Removing the member's GamePlan role does not by itself delete mailbox data; nothing in the members admin flow calls `deleteUserMailData` yet.

### Key rotation (`INTELLIGENCE_TOKEN_ENCRYPTION_KEY`)

Ciphertexts are `v<version>.<iv>.<tag>.<ciphertext>` (AES-256-GCM, `lib/intelligence/crypto.ts`). To rotate:

1. Generate a new key: `openssl rand -base64 32`.
2. If the current version is N (`INTELLIGENCE_TOKEN_KEY_VERSION`, default 1):
   - `INTELLIGENCE_TOKEN_ENCRYPTION_KEY_V<N>` = the old key
   - `INTELLIGENCE_TOKEN_ENCRYPTION_KEY` = the new key
   - `INTELLIGENCE_TOKEN_KEY_VERSION` = N+1
3. Deploy app and worker together.

New ciphertexts use the new key. Access tokens are re-encrypted on their next refresh (within about an hour). **Refresh tokens are only re-encrypted when a member reconnects**, so keep `_V<N>` until every active connection has reconnected after the rotation (check `SELECT token_key_version, count(*) FROM email_connection WHERE status = 'ACTIVE' GROUP BY 1;`). Removing an old key early makes those members' syncs fail with "Token encryption key is not configured" until they reconnect.

If a key is compromised: rotate as above, then ask every member to reconnect (or disconnect all connections, which revokes at Google), then remove the old key.

### Emergency kill switch

Set the flag to `false` (or remove it) and restart the app and worker. Flags are read at call time; the worker and serverless instances pick up changes on restart or redeploy.

| To stop | Set false |
| --- | --- |
| Everything (API 404, worker schedules nothing, tick returns `disabled`) | `PROJECT_INTELLIGENCE_ENABLED` |
| All Gmail sync and new connections | `GMAIL_INTEGRATION_ENABLED` |
| Push only (polling continues) | `GMAIL_PUSH_SYNC_ENABLED` |
| All Claude calls | `CLAUDE_INTELLIGENCE_ENABLED` |
| Sending email text to Claude | `CLAUDE_EMAIL_PROCESSING_ENABLED` (queued analyses complete as skipped) |
| New suggestions and follow-ups | `AI_PROJECT_SUGGESTIONS_ENABLED` |
| Digests | `AI_PROJECT_SUMMARIES_ENABLED` |

Also available: revoke the Anthropic key in the Console, or lower the budgets to `0`. Stored data is untouched by any flag; use the deletion steps below to remove it.

### Data deletion requests

- **A member, for their own mailbox**: Settings → Email → Disconnect and delete synced mail (`DELETE /api/admin/intelligence/gmail?deleteData=1`).
- **A member, for one thread in a project**: withdraw it from the project (unshares it, dismisses pending suggestions quoting it, deletes its analyses for that project).
- **A departed member or an admin-handled request**: see "A member leaves".
- **A client asking to remove their emails**: ask each mailbox owner holding them to add an exclusion for the client's address or domain and withdraw the threads; for a full purge, delete the matching threads per connection (`DELETE FROM email_thread WHERE id IN (...)` cascades to messages, attachments, links and analyses) after scrubbing suggestions (`UPDATE ai_project_suggestion SET evidence = '[]'::jsonb, status = CASE WHEN status = 'PENDING' THEN 'DISMISSED' ELSE status END WHERE thread_id IN (...)`).
- **Anthropic side**: data sent for analysis is subject to Anthropic's retention terms (see `ANTHROPIC_SETUP.md`); it cannot be deleted from here.
- Ordinary retention: threads are deleted automatically `INTELLIGENCE_EMAIL_RETENTION_DAYS` (default 365) after their last message.

## 5. Rollout stages

Nothing live is enabled by default. Move to the next stage only after the checks pass.

### Stage 1: mocks only (no Google, no Anthropic)

Enable (local or staging):

```
PROJECT_INTELLIGENCE_ENABLED=true
CLAUDE_INTELLIGENCE_ENABLED=true
CLAUDE_EMAIL_PROCESSING_ENABLED=true
AI_PROJECT_SUGGESTIONS_ENABLED=true
AI_PROJECT_SUMMARIES_ENABLED=true
INTELLIGENCE_AI_PROVIDER=mock
INTELLIGENCE_CRON_SECRET=<32+ chars>
```

Leave `GMAIL_INTEGRATION_ENABLED` off and no Google or Anthropic credentials set.

Verify: `npm test` passes (includes `tests/intelligence/`); migration applies cleanly on a fresh branch; worker runs and schedules expiry/follow-up/digest/retention jobs; tick returns 401 without the secret and counts with it; admin routes return 404 when the master flag is off; suggestion approve / edit / reject / revert work end to end on seeded data; finance-restricted items are hidden from non-finance users.

### Stage 2: one-account pilot

Add: Google setup done (`GOOGLE_SETUP.md`), Internal app or External in Testing with one test user; `GMAIL_INTEGRATION_ENABLED=true`, `GOOGLE_OAUTH_*`, `INTELLIGENCE_TOKEN_ENCRYPTION_KEY`, `INTELLIGENCE_INTERNAL_DOMAINS`. Keep `INTELLIGENCE_AI_PROVIDER=mock`. Optionally push.

Verify with one mailbox (yours): connecting imports nothing until a rule is added; backfill respects the rules and the history start date; excluded labels and senders never appear; new mail arrives within 15 minutes (or seconds with push); deleting a message in Gmail hides it; a thread reaches a project only when shared; disconnect with delete removes the data and the app disappears from the Google account's third-party access list; job errors contain no tokens or mail text.

Then switch the pilot to live Claude: remove `INTELLIGENCE_AI_PROVIDER`, set `ANTHROPIC_API_KEY`, `ANTHROPIC_FAST_MODEL`, `ANTHROPIC_REASONING_MODEL`, low budgets (for example `ANTHROPIC_DAILY_BUDGET_USD=1`), after the data terms are reviewed. Verify suggestions have real evidence, costs are recorded, the budget defers jobs when reached.

### Stage 3: team pilot

Add a few members (External/Testing: add them as test users; remember the 7-day refresh-token expiry). Keep budgets low. Verify: each member sees only their own mail; admins see only integration health; project members see only shared threads; approvals respect roles (finance/contract items need finance access); acceptance rate and feedback on the health endpoint look reasonable; no `DEAD` jobs left unexplained for a week; on-call knows this runbook.

### Stage 4: production

Prerequisites: everything in the `GOOGLE_SETUP.md` checklist (verification and security assessment if External), data terms with Anthropic settled, privacy policy updated, worker or tick cron running in production, monitoring of the health endpoint, budgets set to the agreed amounts with a Console workspace spend limit as backstop. Enable the same flags in production. Announce to members with a link to `USER_GUIDE.md`.
