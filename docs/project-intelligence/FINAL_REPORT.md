# Project Intelligence — final report

Level 2 "Observe and Recommend": per-member Gmail integration, matching, Claude analysis and human-approved suggestions, built into the existing admin panel. The AI never changes project data by itself; an authenticated, authorised person approves each change and the backend applies it through the existing project services. Every feature flag is **off by default**, so the code is inert after deploy until the owner turns it on.

## Readiness

| Stage | Ready? | Notes |
| --- | --- | --- |
| Merge code (flags off) | Yes | tsc clean, lint 0 errors, 176 tests pass, build passes. |
| Run migration | Needs owner | Additive SQL in `db:migrate`. **Not run against any real database.** Run it on a non-production Neon branch first. |
| Stage 1: mock AI, no Google | Ready after migration | `PROJECT_INTELLIGENCE_ENABLED`, `CLAUDE_INTELLIGENCE_ENABLED`, `INTELLIGENCE_AI_PROVIDER=mock`. |
| Stage 2: one-account Gmail pilot | Needs owner setup | Google Cloud project, OAuth client, encryption key (GOOGLE_SETUP.md). Polling only. |
| Stage 3: live Claude on real mail | **Blocked on owner decisions** | Google restricted-scope requirements (Internal app or verification + CASA) and Anthropic data terms must be confirmed first (SECURITY_MODEL.md). |
| UI | Built, **not browser-verified** | No safe database was available to run the app against. |

## Completed

All waves 0–10. Details per task in TASK_TRACKER.md.

- Wave 0: audit, plan, decision log, security model, 16-table additive schema, flags.
- Wave 1: Google OAuth (server-side code flow, PKCE S256, hashed single-use state, `openid email gmail.readonly` only, AES-256-GCM encrypted tokens with versioned keys), connect/disconnect/reconnect/status/scopes/last sync/manual sync/preferences; nothing imported until the member adds a rule; 30-day default; optional data deletion on disconnect.
- Wave 2: backfill (paged, cancellable, capped), History-API incremental sync (string cursors, forward-only, bounded per job), Pub/Sub push with OIDC verification, daily watch renewal check, 15-min reconcile, expired-cursor resync, dedupe, deletions and label changes, HTML cleaning, attachment metadata with authorised on-demand download.
- Wave 3: hybrid matching (thread link, reference, label, contact, domain, name, alias, task, keyword, capped semantic), thresholds 90/65, auto-assign only with deterministic evidence + owner sharing rule, unassigned inbox, manual corrections override.
- Wave 4: official Anthropic SDK (`messages.parse` + zod structured output, effort, prompt caching) behind a provider interface with a deterministic mock; model ids/effort/budgets/concurrency/timeouts from env; prompt-injection defences; output verification.
- Wave 5: 18 suggestion types, lifecycle PENDING → APPROVED → EXECUTING → APPLIED/FAILED (+ REJECTED, DISMISSED, SUPERSEDED, EXPIRED), edit & approve (original and approved payloads kept), reject/dismiss/feedback/revert, permission re-check at execution, finance access for financial/contractual, allowlisted handlers through `lib/projects.ts` / `lib/collaboration.ts`, no finance writes.
- Wave 6: `/admin/settings/email` (Gmail card), `/admin/intelligence` (Overview with admin health, Pending, Unassigned, Decisions, Follow-ups, Risks, filters), suggestion cards, thread drawer, project Communications + Intelligence tabs, compact blocks on dashboard and project overview, nav links shown only when on.
- Wave 7: grouped, rate-limited in-app notifications; `ai_suggestion.*` activity entries; rules-based follow-up detection; daily/weekly/management digests (counts only).
- Wave 8: independent security review; all High and most Medium/Low findings fixed (below).
- Wave 9: 174 TypeScript tests (unit + PGlite integration), 52-scenario synthetic dataset, evaluation script and report.
- Wave 10: `.env.example`, GOOGLE_SETUP, ANTHROPIC_SETUP, RUNBOOK (incl. staged rollout), USER_GUIDE.

## Not completed / limitations

- UI not rendered in a browser; API shapes were matched by reading code. First thing to check on a staging branch.
- Live Claude quality not measured (mock only). Run `INTELLIGENCE_EVAL_LIVE=1 npm run intelligence:eval` once a key and terms are in place.
- Selecting individual Gmail threads needs Gmail API thread ids; a "track this thread" action would be friendlier.
- Deleting a removed member's synced mail is a runbook step; removal already revokes the grant and wipes tokens.
- AI budget is check-then-spend (can overshoot by the calls in flight); acceptable at low concurrency.
- Notification titles that quote a thread subject are not scrubbed on withdrawal/deletion.
- Stale check and write in execution are separate statements (a concurrent manual edit in between is possible but rare).
- Newsletters from normal-looking addresses on an approved client domain can match a project (one eval false positive).
- Approvals are not required to come from inbound client mail; an internal "go ahead" can produce a RECORD_APPROVAL (still needs human approval).
- Prompt caching may not engage: the system prompt is about 1k tokens, possibly below the model's minimum.
- Pub/Sub push body size relies on Content-Length (only after OIDC verification).

## Key decisions

See DECISION_LOG.md (21 entries). Most important: reuse existing systems; raw SQL on the shared pool (no Prisma models until `db:pull` on a safe DB); Postgres job queue; private-by-default mail; analysis only on confirmed + shared threads with the owner's AI opt-in; strict output verification; display-only types for progress/finance/documents; live AI off until Google/Anthropic terms are confirmed.

## Files

New:
- `lib/intelligence/` — `schema, flags, types, crypto, eligibility, email-parse, google-oauth, gmail-client, pubsub, jobs, sync, worker, matching, matching-store, access, analysis, executor, suggestions, notify, followups, digest, retention, mailbox, http` and `ai/{schemas, prompt, provider, anthropic, mock}`.
- API: `app/api/admin/intelligence/{gmail, gmail/connect, gmail/sync, gmail/labels, inbox, threads/[id], suggestions, suggestions/[id], projects/[id], projects/[id]/matching, health, summary, attachments/[id]}/route.ts`, `app/api/integrations/google/callback/route.ts`, `app/api/integrations/gmail/push/route.ts`, `app/api/internal/intelligence/tick/route.ts`.
- UI: `app/admin/intelligence/page.tsx`, `app/admin/settings/email/page.tsx`, `app/admin/intelligence.css`, `components/admin/intelligence/{shared, intelligence-block, gmail-card, thread-drawer, suggestion-card, communications-tab, intelligence-panel}.tsx`.
- Scripts: `scripts/intelligence-worker.ts`, `scripts/intelligence-eval.ts`.
- Tests: `tests/intelligence/*.test.ts` (19 files), `tests/helpers/*`, `tests/fixtures/synthetic-scenarios.ts`.
- Docs: this folder.

Changed (small, additive): `scripts/db-migrate.ts` (runs the intelligence schema), `package.json`/`package-lock.json` (`@anthropic-ai/sdk`, `jose`, `zod`, dev `@electric-sql/pglite`; scripts `test`, `intelligence:worker`, `intelligence:eval`), `.env.example`, `app/admin/layout.tsx` (CSS import), `components/admin/admin-frame.tsx` (nav + user-menu link), `components/admin/workspace-panels.tsx` (two project tabs, two compact blocks), `lib/admins.ts` (removing a member revokes their Gmail grant).

## Migrations

`lib/intelligence/schema.ts`, applied by `npm run db:migrate`: tables `email_connection, email_oauth_state, email_sync_preference, email_sync_state, email_thread, email_message, email_attachment, project_contact, project_matching_rule, project_email_link, intelligence_analysis, ai_project_suggestion, ai_project_suggestion_decision, ai_usage_record, intelligence_job, gmail_push_event` plus indexes and one `ADD COLUMN IF NOT EXISTS`. Additive and idempotent (tested twice on PGlite). **Not run against any real database.** Never use `prisma db push` / `migrate` on production.

## Environment variables

All in `.env.example` (Project Intelligence section): the 7 flags; `GOOGLE_OAUTH_CLIENT_ID/SECRET/REDIRECT_URI`; `INTELLIGENCE_TOKEN_ENCRYPTION_KEY` (+ `_KEY_VERSION`, `_V<n>`); `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUSH_AUDIENCE`, `GMAIL_PUSH_SERVICE_ACCOUNT`; `GMAIL_BACKFILL_MAX_MESSAGES`, `GMAIL_INCREMENTAL_MAX_MESSAGES`; `INTELLIGENCE_INTERNAL_DOMAINS`, `INTELLIGENCE_CRON_SECRET`, `INTELLIGENCE_WORKER_POLL_MS`, `INTELLIGENCE_AI_PROVIDER`, `INTELLIGENCE_MATCH_AUTO_THRESHOLD`, `INTELLIGENCE_MATCH_SUGGEST_THRESHOLD`, `INTELLIGENCE_SUGGESTION_TTL_DAYS`, `INTELLIGENCE_FOLLOW_UP_DAYS`, `INTELLIGENCE_EMAIL_RETENTION_DAYS`; `ANTHROPIC_API_KEY`, `ANTHROPIC_FAST_MODEL`, `ANTHROPIC_REASONING_MODEL`, `ANTHROPIC_FAST_EFFORT`, `ANTHROPIC_REASONING_EFFORT`, `ANTHROPIC_MAX_CONCURRENT_REQUESTS`, `ANTHROPIC_REQUEST_TIMEOUT_MS`, `ANTHROPIC_DAILY_BUDGET_USD`, `ANTHROPIC_MONTHLY_BUDGET_USD`, `ANTHROPIC_PRICE_<MODEL>`.

## Test results

- `npx tsc --noEmit -p .`: clean.
- `npm run lint`: 0 errors, 7 warnings (pre-existing `<img>`/`window.location` warnings and one unused test variable).
- `npm test`: 2/2 existing `.mjs` tests, 174/174 TypeScript tests (unit + integration on in-process PGlite), 0 todo.
- `npm run build`: passes (prisma generate + next build; all new routes and pages compile).
- Evaluation (mock provider; measures the pipeline's guards, not Claude): matching precision 97.8%, recall 100%, auto-assign precision 100%, recommendation accuracy 86.4%, 0 duplicates, 100% evidence attribution, 0 false financial confirmations, 0 injected mutations. Full table: EVALUATION.md.

## Security findings and fixes

Review by an independent read-only agent, then by the tests. No Critical findings.

| Finding | Severity | Status |
| --- | --- | --- |
| Withdrawn thread's subject and quotes stayed visible via decided suggestions | High | Fixed: scrub all statuses on withdraw/delete (evidence, reasoning, description, note fields); subject only returned while the link is CONFIRMED + shared. |
| Attachments of excluded messages downloadable by project members | High | Fixed: route requires `relevance='ELIGIBLE'`; attachment rows deleted on exclusion. |
| Commercial commentary copied into project comments | Medium | Fixed: commercial notes kept only on finance-restricted items, never copied into comments. |
| Contractual items readable by non-finance members | Medium | Decided: viewers already see the shared thread; approval still needs finance. Documented. |
| Parser injection/hidden-content flags were discarded | Medium | Fixed: stored on `email_message.content_flags`; a flagged thread yields only notes/risks/display-only items. |
| Disabled members' mailboxes kept syncing | Medium | Fixed: token use, reconcile and analysis require an enabled role; member removal revokes the grant. |
| Large incremental syncs could restart forever after a timeout | Medium | Fixed: per-record cursor, `GMAIL_INCREMENTAL_MAX_MESSAGES` per job, continuation job. |
| Retention left AI paraphrases and per-project personal rules | Medium | Fixed for suggestions and rules; notification titles remain (limitation). |
| Owner saw titles of projects they cannot open in their thread view | Low | Fixed. |
| Cancelled jobs could be overwritten by finishing workers | Low | Fixed: `succeed`/`fail`/defer only from RUNNING. |
| Unexpected-error logs could include input values | Low | Fixed: log error name/code only. |
| A wrong `GOOGLE_OAUTH_CLIENT_SECRET` would flag every connection as revoked | (docs review) | Fixed: only `invalid_grant` marks NEEDS_RECONNECT. |
| Disconnect left the Gmail watch running | (docs review) | Fixed: best-effort `users.stop` before revoke. |
| Excluded messages kept their body | (docs review) | Fixed: body and snippet cleared. |
| Nested hidden HTML leaked into model input | High (tests) | Fixed: balanced removal of hidden elements. |
| Date evidence matched day and month separately; impossible dates accepted | Medium (tests) | Fixed: day+month must be written together, explicit year must match, real calendar dates only. |
| Amount evidence used substring matching ($500 from $5,000) | Medium (tests) | Fixed: numeric comparison. |
| Money/invoice items not finance-restricted unless the model labelled them | Medium (tests) | Fixed: deterministic money/payment wording check. |
| Superseded suggestions recreated on re-analysis | Low (tests) | Fixed. |
| Excluded message still counted in its thread | Low (tests) | Fixed: thread refreshed. |
| Budget check-then-spend; push body without Content-Length; non-atomic stale check; callback host behind proxy | Low | Open, documented above. |

## Performance

- Page requests never wait for Gmail or Claude; they enqueue jobs.
- Backfill: 50 messages per page, 2,000 cap; incremental: 150 messages per job.
- Analysis: idempotent per (thread, project, content hash, prompt version); at most 15 messages × 4,000 chars per call; fast model first, reasoning model only for sensitive categories or escalation; daily/monthly budgets; per-process concurrency limit.
- Matching is in-process scoring over the member's visible project facts (fine for tens to low hundreds of projects).

## Owner setup steps

1. Review and merge; deploy with flags off.
2. Create a Neon branch from production, run `npm run db:migrate` there, smoke-test the UI with stage 1 flags, then migrate production after a backup.
3. Generate `INTELLIGENCE_TOKEN_ENCRYPTION_KEY` (32 random bytes, base64) and `INTELLIGENCE_CRON_SECRET` (≥32 chars); store as server secrets.
4. Run the worker (`npm run intelligence:worker`) or a cron that POSTs to `/api/internal/intelligence/tick`.
5. Google: follow GOOGLE_SETUP.md; choose Internal (Workspace) or External (verification + CASA).
6. Anthropic: follow ANTHROPIC_SETUP.md; confirm data terms (consider zero data retention) before `CLAUDE_EMAIL_PROCESSING_ENABLED=true` with a live key.
7. Roll out in the four stages in RUNBOOK.md.
