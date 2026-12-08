# Task tracker

Agents: **Lead** (architecture/DB, OAuth, sync/jobs, matching, Claude integration, recommendation engine, notifications — done in the lead session so one writer owned `lib/intelligence/*`), **Frontend**, **Testing**, **Deploy/Docs**, **Security** (read-only review). No two agents edited the same file at the same time.

| ID | Task | Agent | Deps | Status | Acceptance criteria | Files | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PI-00 | Architecture audit, plan, decisions, security model | Lead | – | Done | Every area in the brief audited; decisions logged | `docs/project-intelligence/{ARCHITECTURE_AUDIT,IMPLEMENTATION_PLAN,DECISION_LOG,SECURITY_MODEL,TASK_TRACKER}.md` | – |
| PI-01 | Additive schema (16 tables) + migration hook | Lead | PI-00 | Done | Idempotent, no change to existing tables | `lib/intelligence/schema.ts`, `scripts/db-migrate.ts` | `schema.test.ts` (applies twice on PGlite) |
| PI-02 | Feature flags, all off by default | Lead | – | Done | Off → 404 routes, hidden UI | `lib/intelligence/flags.ts`, `http.ts` | flag tests |
| PI-10 | Per-member Google OAuth (PKCE, state, encrypted tokens, scope check, reconnect, disconnect + optional delete) | Lead | PI-01 | Done | gmail.readonly only; tokens encrypted; state single-use | `google-oauth.ts`, `crypto.ts`, `app/api/admin/intelligence/gmail/*`, `app/api/integrations/google/callback` | OAuth integration tests |
| PI-11 | Sync preferences and eligibility (nothing imported without a rule, 30-day default) | Lead | PI-10 | Done | Default imports nothing; exclusions win | `eligibility.ts`, `mailbox.ts` | eligibility unit tests |
| PI-20 | Gmail client, backfill, incremental history, push, watch renewal, reconcile, expired cursor, dedupe, deletions/labels | Lead | PI-10 | Done | Cursor forward-only, bounded work per job, 404 → controlled resync | `gmail-client.ts`, `sync.ts`, `pubsub.ts`, `email-parse.ts`, `app/api/integrations/gmail/push` | sync/pubsub tests |
| PI-21 | Job queue + worker + tick endpoint + schedule | Lead | PI-01 | Done | SKIP LOCKED, backoff, dead letter, budget deferral | `jobs.ts`, `worker.ts`, `scripts/intelligence-worker.ts`, `app/api/internal/intelligence/tick` | job tests |
| PI-30 | Hybrid matching, thresholds 90/65, unassigned inbox, manual corrections | Lead | PI-20 | Done | Auto only with deterministic evidence + sharing rule + owner opt-in | `matching.ts`, `matching-store.ts`, `mailbox.ts` | matching tests, eval |
| PI-40 | Anthropic provider (SDK, structured output, effort, caching, budgets, concurrency) + mock | Lead | – | Done | No ids in code; typed errors; mock deterministic | `ai/provider.ts`, `ai/anthropic.ts`, `ai/mock.ts`, `ai/schemas.ts`, `ai/prompt.ts` | provider tests |
| PI-41 | Analysis + verification (evidence, refs, dates, amounts, injection) | Lead | PI-30, PI-40 | Done | Unsupported output dropped; idempotent per content hash | `analysis.ts` | `pipeline.test.ts`, verify tests |
| PI-50 | Suggestion lifecycle, approval, edit, reject, dismiss, feedback, revert, expiry | Lead | PI-41 | Done | Permission re-check; conditional transitions; original vs approved stored | `suggestions.ts`, `access.ts`, `executor.ts` | lifecycle tests |
| PI-60 | Email settings page + Gmail card | Frontend | PI-10 | Done (not browser-verified) | Member-accessible; all states | `app/admin/settings/email/page.tsx`, `components/admin/intelligence/gmail-card.tsx` | tsc, eslint |
| PI-61 | Project Communications + Intelligence tabs, thread drawer, matching settings | Frontend | PI-30 | Done (not browser-verified) | Plain-text bodies; corrections | `communications-tab.tsx`, `thread-drawer.tsx`, `components/admin/workspace-panels.tsx` (small) | tsc, eslint |
| PI-62 | Intelligence admin section, suggestion cards, compact blocks, nav | Frontend | PI-50 | Done (not browser-verified) | Pending AI visually distinct; flags off → nothing | `app/admin/intelligence/page.tsx`, `intelligence-panel.tsx`, `suggestion-card.tsx`, `intelligence-block.tsx`, `admin-frame.tsx` (small), `app/admin/intelligence.css` | tsc, eslint |
| PI-70 | Notifications (grouped, capped), activity entries, follow-ups, digests | Lead | PI-50 | Done | No sending; follow-ups never claim "unanswered" | `notify.ts`, `followups.ts`, `digest.ts` | follow-up/notify tests |
| PI-80 | Security review + fixes | Security, Lead | all | Done | No open critical/high | see FINAL_REPORT.md | regression tests |
| PI-90 | Unit/integration tests, synthetic dataset (40+), evaluation | Testing | all | See FINAL_REPORT.md | `npm test` green | `tests/intelligence/*`, `tests/fixtures/*`, `scripts/intelligence-eval.ts`, `EVALUATION.md` | – |
| PI-100 | Env, Google/Anthropic setup, runbook, user guide, rollout | Docs | all | Done | Every env var documented | `.env.example`, `GOOGLE_SETUP.md`, `ANTHROPIC_SETUP.md`, `RUNBOOK.md`, `USER_GUIDE.md` | – |

## Open issues

- UI not rendered in a browser (no safe database: local Postgres password unknown, `.env.local` is production).
- Choosing specific Gmail threads requires typing Gmail API thread ids; a "track this thread" action from the inbox would be better.
- `deleteUserMailData` for departed members is a runbook step; removal already revokes the grant and wipes tokens.
- Budget check is check-then-spend; concurrent workers can overshoot by the calls in flight.
- Notification titles that quote a thread subject are not scrubbed when the thread is withdrawn or deleted.
