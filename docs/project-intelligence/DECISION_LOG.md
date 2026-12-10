# Decision log

Each entry: decision, reason, consequence. Newest last.

1. **Extend existing systems only.** Auth, roles, projects, tasks, milestones, comments, activity and notifications are reused. *Why:* the brief forbids parallel systems; reuse keeps permissions consistent. *Consequence:* approved suggestions go through `lib/projects.ts` / `lib/collaboration.ts`, which already validate and log.

2. **Raw parameterised SQL on the shared pool, no Prisma models (for now).** *Why:* adding models means `prisma db pull`, which needs a migrated database, and the only reachable one is production. *Consequence:* `lib/intelligence/*` uses `pool.query`. Running `npm run db:pull` after migrating a safe database is optional.

3. **Additive migration appended to `db:migrate`.** `lib/intelligence/schema.ts` uses `CREATE TABLE/INDEX IF NOT EXISTS` only; no existing table changes. *Consequence:* safe to run twice; nothing was run against a real database.

4. **Postgres job queue + worker, no new infrastructure.** `intelligence_job` with `FOR UPDATE SKIP LOCKED`, exponential backoff, `DEAD` after max attempts; run by `npm run intelligence:worker` or by cron calling `POST /api/internal/intelligence/tick` with a bearer secret. *Why:* the app had no job system and the brief bans unrelated infra. Page requests only enqueue.

5. **Gmail via REST + `fetch`, not `googleapis`.** *Why:* small surface (profile, labels, messages, history, watch, attachments), injectable fetch for tests, no heavy dependency. Only documented endpoints.

6. **Scopes: `openid email gmail.readonly`, plus `gmail.send` only on request (see 22).** No modify or compose scopes. Tokens: AES-256-GCM, versioned keys, AAD bound to the user id; PKCE verifier encrypted in `email_oauth_state`; state stored hashed and single-use.

7. **Nothing is imported until the member adds a rule.** Default preferences: last 30 days, SPAM/TRASH excluded, no labels/addresses/domains/threads → nothing eligible. Ineligible messages are not stored (only marked EXCLUDED if they were stored earlier).

8. **Private by default; a project sees a thread only after CONFIRMED + shared.** Owner confirmation or an explicit sharing rule the owner created. Admins see integration health, never content.

9. **Matching thresholds 90 / 65, auto-assign needs deterministic evidence *and* owner-enabled sharing.** Contacts alone never auto-share. Semantic-only matches are capped below the suggest threshold. Manual decisions (CONFIRMED/REJECTED, ignore rules) override future scoring.

10. **AI analysis only on confirmed, shared threads whose owner allowed AI processing** (`allow_ai_processing` defaults false). Emails truncated to 15 messages × 4000 characters per call to bound cost and exposure.

11. **Official Anthropic SDK behind a provider interface, with a deterministic mock.** `messages.parse` + `zodOutputFormat` structured output, frozen system prompt with prompt caching, no tools. Model ids and effort come from env (no ids in code). No `fallbacks` parameter: models are configured per tier; operators can change env to switch.

12. **Model output is never trusted.** `verifySuggestions` drops suggestions whose evidence quote is not verbatim in the thread, whose refs do not resolve, whose dates/amounts are not in the evidence, with confidence < 0.3, or proposing CANCELLED. Threads with prompt-injection signals keep only notes/risks/display-only types.

13. **Display-only suggestion types:** `UPDATE_PROJECT_PROGRESS`, `FLAG_FINANCIAL_EVENT`, `LINK_DOCUMENT`. Approving them records an acknowledgement; nothing is written to project or finance data. *Why:* no safe allowlisted service exists and finance must never change automatically.

14. **Note-type suggestions become project comments** labelled "[Type · from email, approved by Name]" via `addComment`.

15. **Approval re-checks permissions with a fresh role read** and uses conditional status transitions (`PENDING→APPROVED`, `APPROVED→EXECUTING`) so double approval applies once. Stale targets (record changed since the suggestion) fail instead of overwriting.

16. **Financial/contractual suggestions need finance access**; status/blocker changes on a member's own assigned task are allowed for that member; everything else needs project edit rights — the same as doing it by hand.

17. **Follow-ups are rules-based, never "unanswered".** The scan proposes a `CREATE_FOLLOW_UP` when an inbound question has no later outbound reply in the *synced* mail after N days, phrased as "may need a reply". Nothing is ever sent.

18. **Notifications reuse `project_notification`,** grouped by kind/project within 12 hours and capped at 30 per user per hour. Digests are counts only, no mail content.

19. **Tests use PGlite (in-process Postgres)** injected through `globalThis.__gpPool`, because the local Postgres password is unknown and production must never be touched.

20. **Member Gmail settings live at `/admin/settings/email`,** reachable by all staff, because `/admin/settings` is admin-only.

21. **Live AI on real Gmail stays off** until the Google restricted-scope requirements and Anthropic data terms are confirmed by the owner (see SECURITY_MODEL.md). Stage 1 rollout uses the mock provider.

22. **Human-initiated replies through the member's own Gmail (`gmail.send`).** Changes the Level 2 rule from "read-only" to "human-initiated sends only, never automatic". *Why:* admins asked to answer website form messages from GamePlan instead of switching to their email app. *How it stays safe:* the scope is requested incrementally (`include_granted_scopes`) only when a member chooses to send, behind `GMAIL_SEND_ENABLED`; only owners/admins (the Messages page rule) can send; the recipient is always the form message's sender; plain text only, headers validated and encoded; at most once per compose token, never retried on 5xx; per-message and per-member rate limits; no import of the send module outside its route (tested). Replies to the same message continue one Gmail thread (`threadId` + `In-Reply-To`/`References` from the earlier reply's Message-ID); form submissions are not Gmail messages, so the first reply starts the thread. *Consequence:* existing connections must grant the extra permission once; an External consent screen must list `gmail.send` in its verification submission.
