# Environment variables

Checked against the code on 17 Dec 2026; `tests/wave7c.test.ts` fails when the code reads a name that `.env.example` lacks. Everything stays on the server, except names starting with `NEXT_PUBLIC_`, which are public and fixed at build time.

**Where:** website and worker need the same values, except where noted. Locally they go in `.env.local`, in production in Render. After a change, restart both. "Replace" says whether a value can be changed without losing data.

At a production start the website refuses to run without a required value. A feature that is switched on but incomplete logs `[config] …` and stays off (`lib/config-check.ts`).

## Core, database, sign-in

| Name | Purpose | Needed | Example, and locally | Without it | Replace |
| --- | --- | --- | --- | --- | --- |
| `DATABASE_TARGET` | `local` or `production` | Recommended | `production`; locally `local` | Production, unless a local address is set outside production | – |
| `PRODUCTION_DATABASE_URL` or `DATABASE_URL` | Pooled connection | **Required** | `postgres://user:pass@host/db?sslmode=require` | No start | Yes |
| `PRODUCTION_DATABASE_URL_UNPOOLED` or `DATABASE_URL_UNPOOLED` | Direct connection for migrations | Recommended | same form | Migrations use the pooled one | Yes |
| `LOCAL_DATABASE_URL`, `LOCAL_DATABASE_URL_UNPOOLED` | Local database | Locally | `postgres://postgres:password@localhost:5432/gameplan` | Local start refused | Yes |
| `DATABASE_POOL_MAX` | Connections per process | Optional | `10` | 10 | – |
| `BETTER_AUTH_SECRET` | Signs sessions | **Required** | `openssl rand -base64 32` | No start | Yes; everyone signs in again. Also see below |
| `BETTER_AUTH_URL` | Address of the site | **Required** | `https://www.itsgameplan.com`; `http://localhost:3000` | No start | – |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | First admin, for `db:setup` only | First setup | – | No first admin | Remove afterwards |
| `NEXT_PUBLIC_ADMIN_TIME_ZONE` | Time zone of admin dates | Optional, public | `Africa/Cairo` | Africa/Cairo | – |
| `NEXT_PUBLIC_SITE_URL` | Public address in links | Optional, public | `https://www.itsgameplan.com` | That address | – |
| `NEXT_PUBLIC_WEB3FORMS_KEY` | Also emails website messages | Optional, public by design | – | Messages are only in the admin | Yes |

Telemetry ids are scrambled with the server's secret (decision D-83). Changing it makes known users of monitored products look new.

## Object storage

`AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`: all four together, for a private bucket named `assets`. Without them uploads are off. Keys can be replaced. Locally: `http://127.0.0.1:9` and no keys.

## Feature flags

Off unless exactly `true`: `PROJECT_INTELLIGENCE_ENABLED`, `GMAIL_INTEGRATION_ENABLED`, `GMAIL_PUSH_SYNC_ENABLED`, `GMAIL_SEND_ENABLED`, `CLAUDE_INTELLIGENCE_ENABLED`, `CLAUDE_EMAIL_PROCESSING_ENABLED`, `AI_PROJECT_SUGGESTIONS_ENABLED`, `AI_PROJECT_SUMMARIES_ENABLED`, `AI_AUTO_TASKS_ENABLED`, `DEMO_HOSTING_ENABLED`. See [FEATURE_FLAGS](FEATURE_FLAGS.md).

## Google, Gmail, Pub/Sub

| Name | Purpose | Needed | Without it | Replace |
| --- | --- | --- | --- | --- |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Google sign-in for mailboxes | For Gmail | Gmail off | Secret yes |
| `GOOGLE_OAUTH_REDIRECT_URI` | `<site>/api/integrations/google/callback` | For Gmail | Gmail off | – |
| `INTELLIGENCE_TOKEN_ENCRYPTION_KEY` | Encrypts Google tokens, base64 of 32 bytes | For Gmail | Gmail off. **If lost, everyone reconnects** | Yes, with the two below |
| `INTELLIGENCE_TOKEN_KEY_VERSION`, `INTELLIGENCE_TOKEN_ENCRYPTION_KEY_V<n>` | Number of the current key, and older keys | When replacing | Version 1 | RUNBOOK, key rotation |
| `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUSH_AUDIENCE`, `GMAIL_PUSH_SERVICE_ACCOUNT` | Mail noticed at once | Optional | Checked every 15 minutes | – |
| `GMAIL_BACKFILL_MAX_MESSAGES`, `GMAIL_INCREMENTAL_MAX_MESSAGES` | Import limits | Optional | 2000, 150 | – |

## Claude: models and budgets

| Name | Purpose | Needed | Without it |
| --- | --- | --- | --- |
| `ANTHROPIC_API_KEY` | Access, replaceable | For Claude | AI off, reply drafts included |
| `ANTHROPIC_FAST_MODEL`, `ANTHROPIC_REASONING_MODEL` | `claude-haiku-5-5`, `claude-opus-5-5` | For Claude | Analysis off |
| `ANTHROPIC_PLANNING_MODEL`, `AI_DRAFT_MODEL` | Models for plans and drafts | Optional | Reasoning model, fast model |
| `ANTHROPIC_FAST_EFFORT`, `ANTHROPIC_REASONING_EFFORT`, `ANTHROPIC_PLANNING_EFFORT`, `AI_DRAFT_EFFORT` | Thinking effort | Optional | low, high, medium, low |
| `ANTHROPIC_DAILY_BUDGET_USD`, `ANTHROPIC_MONTHLY_BUDGET_USD` | Hard limits; 0 stops AI | Recommended | **5 and 100 USD** |
| `ANTHROPIC_MAX_CONCURRENT_REQUESTS`, `ANTHROPIC_REQUEST_TIMEOUT_MS` | Limits per process | Optional | 2, 120000 |
| `ANTHROPIC_PRICE_<MODEL>` | Price override, `input,output` | Optional | Built-in prices |
| `INTELLIGENCE_AI_PROVIDER` | `mock` = simple rules, no cost | Local only | Claude. **Must not be `mock` in production** |

## Demos: GitHub and Cloudflare

| Name | Purpose | Needed | Without it |
| --- | --- | --- | --- |
| `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY` | Read repositories; the key is base64 of the `.pem` file | For hosting | Repositories off |
| `GITHUB_APP_WEBHOOK_SECRET` | New versions at once, 20+ characters | Optional | Within 15 minutes |
| `CLOUDFLARE_DEMO_ACCOUNT_ID`, `CLOUDFLARE_DEMO_API_TOKEN` | Account for demos only | For hosting | Deployment off |
| `CLOUDFLARE_DEMO_BUILDS_TOKEN`, `CLOUDFLARE_DEMO_BUILD_TOKEN_UUID` | Apps that need a server | Optional | Static demos only |

All secrets here can be replaced at the provider.

## Background work and tuning

| Name | Purpose | Without it |
| --- | --- | --- |
| `INTELLIGENCE_CRON_SECRET` | Opens the tick address, 32+ characters, replaceable. Website only | Address refuses everyone; not needed with a worker |
| `INTELLIGENCE_WORKER_POLL_MS` | Worker's pause between rounds. Worker only | 10000 |
| `INTELLIGENCE_INTERNAL_DOMAINS` | Own mail domains, e.g. `itsgameplan.com` | Colleagues may look like clients |
| `INTELLIGENCE_MATCH_AUTO_THRESHOLD`, `INTELLIGENCE_MATCH_SUGGEST_THRESHOLD` | Matching mail to projects | 90, 65 |
| `INTELLIGENCE_SUGGESTION_TTL_DAYS`, `INTELLIGENCE_FOLLOW_UP_DAYS`, `INTELLIGENCE_EMAIL_RETENTION_DAYS` | Days | 30, 3, 365 |

## Production telemetry

Gameplan needs no variable for it. In the client's application: `GAMEPLAN_TELEMETRY_URL` and `GAMEPLAN_TELEMETRY_KEY` (server side, replaceable).

## Never in production

`DEV_SEED_PASSWORD`, `INTELLIGENCE_EVAL_LIVE`, `PLANNING_EVAL_BUDGET_USD`, `PG_LOG`. Set by the tools themselves: `DATABASE_USE_DIRECT`, `NODE_ENV`.

**Audit result:** the four storage names and `NEXT_PUBLIC_SITE_URL` were missing from `.env.example` and are added. No obsolete name and no public secret was found.
