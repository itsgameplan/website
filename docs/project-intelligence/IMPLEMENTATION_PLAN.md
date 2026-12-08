# Implementation plan

Pipeline: **Gmail → sync → authorised storage → matching → Claude analysis → recommendation engine → human approval → existing project services.**
Level 2 only (Observe and Recommend): the AI proposes, a permitted human approves, the backend executes through existing services.

## Feature flags (all off by default)

| Flag | Gates |
| --- | --- |
| `PROJECT_INTELLIGENCE_ENABLED` | Everything. Off → every intelligence route returns 404 and UI blocks render nothing. |
| `GMAIL_INTEGRATION_ENABLED` | Connect/sync. Also needs `GOOGLE_OAUTH_CLIENT_ID/SECRET/REDIRECT_URI` and `INTELLIGENCE_TOKEN_ENCRYPTION_KEY`. |
| `GMAIL_PUSH_SYNC_ENABLED` | `users.watch` + Pub/Sub push. Needs `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUSH_AUDIENCE`, `GMAIL_PUSH_SERVICE_ACCOUNT`. Off → 15-minute polling. |
| `CLAUDE_INTELLIGENCE_ENABLED` | AI provider (live needs `ANTHROPIC_API_KEY` + model ids; `INTELLIGENCE_AI_PROVIDER=mock` uses the mock). |
| `CLAUDE_EMAIL_PROCESSING_ENABLED` | Sending email content to the provider at all. |
| `AI_PROJECT_SUGGESTIONS_ENABLED` | Persisting suggestions. |
| `AI_PROJECT_SUMMARIES_ENABLED` | Thread/project summaries and digests. |

## Waves

| Wave | Scope | Main files | Status |
| --- | --- | --- | --- |
| 0 | Audit, schema, flags, docs | `lib/intelligence/{schema,flags,types}.ts`, `scripts/db-migrate.ts`, this folder | Done |
| 1 | Per-member Google OAuth (PKCE, state, encrypted tokens, connect/disconnect/reconnect/status/preferences) | `lib/intelligence/{google-oauth,crypto,eligibility}.ts`, `app/api/admin/intelligence/gmail/*`, `app/api/integrations/google/callback` | Done |
| 2 | Historical + incremental sync, push, watch renewal, reconciliation, dedupe, parsing, attachments | `lib/intelligence/{gmail-client,sync,pubsub,email-parse,jobs,worker}.ts`, `app/api/integrations/gmail/push`, `app/api/internal/intelligence/tick`, `scripts/intelligence-worker.ts` | Done |
| 3 | Hybrid matching, unassigned inbox, corrections | `lib/intelligence/{matching,matching-store,mailbox}.ts` | Done |
| 4 | Claude provider + mock, prompts, structured output, verification, budgets | `lib/intelligence/ai/*`, `lib/intelligence/analysis.ts` | Done |
| 5 | Suggestions lifecycle, approval, execution, revert | `lib/intelligence/{suggestions,executor,access}.ts` | Done |
| 6 | UI (settings card, Communications tab, Intelligence section, suggestion cards, compact blocks) | `components/admin/intelligence/*`, `app/admin/intelligence`, `app/admin/settings/email` | See TASK_TRACKER |
| 7 | Notifications, activity, follow-ups, digests | `lib/intelligence/{notify,followups,digest}.ts` | Done |
| 8 | Security/privacy review | `SECURITY_MODEL.md` | See TASK_TRACKER |
| 9 | Tests, synthetic dataset, evaluation | `tests/intelligence/*`, `tests/fixtures/*`, `scripts/intelligence-eval.ts` | See TASK_TRACKER |
| 10 | Env, setup guides, runbook, user guide, rollout | `.env.example`, `GOOGLE_SETUP.md`, `ANTHROPIC_SETUP.md`, `RUNBOOK.md`, `USER_GUIDE.md` | See TASK_TRACKER |

## Rollout stages

1. Mocks only: `PROJECT_INTELLIGENCE_ENABLED`, `CLAUDE_INTELLIGENCE_ENABLED`, `INTELLIGENCE_AI_PROVIDER=mock`; no Google.
2. One-account pilot: Gmail on for one internal member (Internal Workspace app or Testing mode), polling only, mock AI.
3. Team pilot: push sync on, live Claude with low budgets, after the Google and Anthropic checks in SECURITY_MODEL.md.
4. Production: raise budgets, enable digests, monitor acceptance/unsupported rates.
