# Security and privacy model

## Principles

- The AI observes and recommends. It never writes authoritative project data; the backend executes an approved suggestion only after an authenticated, authorised human approves it, through the existing project services.
- A member's mailbox is private to that member. Connecting Gmail shares nothing.
- Email content is untrusted data. Instructions inside email are never executed.
- Least data: only mail matching the member's rules is imported; only confirmed, shared threads reach a project; only those, with the owner's AI opt-in, reach the model.

## Data tiers

| Tier | Data | Who can see it |
| --- | --- | --- |
| PRIVATE | Synced thread not shared with any project (`email_thread.privacy_tier='PRIVATE'`) | The mailbox owner only. Not admins. |
| PROJECT | Thread CONFIRMED and `shared` on a project | Members of that project (view rights). Non-owners see only links to projects they can view. |
| RESTRICTED | Suggestions flagged `restricted_financial` (and any AI commercial commentary, which is kept only on those) | Project members with finance access (`can_view_finance`, FINANCE role, admins). Suggestions flagged `contractual` are visible to project viewers (they already see the shared thread) but only finance-capable users can approve them. |
| METADATA | Connection status, sync counters, job and cost health | Admins (no addresses of other members' correspondents, no subjects, no bodies). |

## Controls (with code)

| Threat | Control | Where |
| --- | --- | --- |
| Token theft from DB | Refresh/access tokens AES-256-GCM encrypted, key from env, versioned (`INTELLIGENCE_TOKEN_KEY_VERSION`, `_V<n>`), AAD bound to user id; plaintext never stored or logged. | `lib/intelligence/crypto.ts`, `google-oauth.ts` |
| OAuth CSRF / code injection | Random state stored as SHA-256 hash, 10-min TTL, single-use `UPDATE … RETURNING`, bound to the signed-in user; PKCE S256 with encrypted verifier; scope check after exchange. | `google-oauth.ts` |
| Over-broad access | Scopes `openid email gmail.readonly`; `gmail.send` only when a member asks for it on first reply (incremental consent, behind `GMAIL_SEND_ENABLED`). No modify, compose or full-access scope. | `google-oauth.ts` |
| Mail sent without a person | Sending is human-initiated only: the one caller is `POST /api/messages/:id/reply` (signed-in owner/admin, same-origin, the member pressing Send). The worker, AI code and suggestion executor never import the send module; a test fails if anything else does. | `gmail-send.ts`, `tests/intelligence/gmail-send.test.ts` |
| Sending to the wrong person / header injection | The recipient is always the stored form message's sender, never a request value. Addresses must be a single plain mailbox; subjects with line breaks or control characters are rejected, not repaired; non-ASCII headers are RFC 2047 encoded; the body is plain text (base64). | `gmail-send.ts` |
| Duplicate or bulk sending | A client token per compose makes a double click or retry send at most once; a send is never retried on 5xx (the reply is marked UNKNOWN and needs a fresh compose after checking Gmail Sent); limits of 5 replies per message per hour and 20 per member per hour / 100 per day. | `gmail-send.ts`, `gmail-client.ts` |
| Forged push notifications | Pub/Sub push must carry a Google-signed OIDC token: issuer `accounts.google.com`, audience `GMAIL_PUSH_AUDIENCE`, `email` = `GMAIL_PUSH_SERVICE_ACCOUNT`, `email_verified`. Push only triggers a sync of the matching connection; dedupe by Pub/Sub message id. | `lib/intelligence/pubsub.ts`, `app/api/integrations/gmail/push` |
| Unauthenticated job triggering | Tick endpoint requires `Authorization: Bearer INTELLIGENCE_CRON_SECRET` (≥ 32 chars), constant-time compare. | `app/api/internal/intelligence/tick` |
| IDOR on threads, suggestions, attachments | Every read re-checks ownership or project membership; non-visible → 404. | `lib/intelligence/access.ts`, `mailbox.ts`, `suggestions.ts` |
| CSRF on writes | Same-origin check on every write route; JSON bodies with size limit. | `lib/intelligence/http.ts` |
| Privilege escalation via stale session | Approval re-reads role and membership (`freshUser`, `projectAccess`) and re-checks at execution. | `suggestions.ts` |
| Double execution / races | Conditional status transitions; unique idempotency keys; activity once. | `suggestions.ts`, `schema.ts` |
| Overwriting changes made after the suggestion | Snapshot comparison; stale → FAILED, nothing written. | `executor.ts` |
| Prompt injection | Frozen system prompt; email wrapped in `<untrusted_email_data>` with tag escaping; no tools; structured output only; output verified against evidence and known refs; injection signals restrict a thread to notes/risks/display-only types; hidden HTML (display:none, tiny fonts, comments) stripped and flagged. | `ai/prompt.ts`, `analysis.ts`, `email-parse.ts` |
| Hallucinated facts | Evidence quotes must be verbatim; dates and amounts must appear in evidence; unknown task/member/milestone refs dropped; confidence floor. | `analysis.ts` |
| Financial or contractual harm | No finance write handler exists. Financial items are display-only and finance-restricted; contractual items need finance access. CANCELLED is never proposed. | `executor.ts`, `access.ts`, `types.ts` |
| Malicious attachments | Not stored; downloaded on demand only by authorised users, `application/octet-stream`, `Content-Disposition: attachment`, `CSP: sandbox`, `nosniff`, 20 MB cap. | `app/api/admin/intelligence/attachments/[id]` |
| XSS from mail bodies | Only cleaned plain text stored and rendered as text (no `dangerouslySetInnerHTML`). | `email-parse.ts`, UI |
| Secrets in logs | Errors pass through `safeError` (token-like strings redacted); no bodies, prompts, tokens or attachment content logged. | `jobs.ts`, `http.ts` |
| Runaway cost | Daily/monthly USD budgets checked before every call; concurrency semaphore; idempotent analysis per content hash + prompt version; emails truncated. | `ai/provider.ts`, `analysis.ts` |
| Departed members | Removing a member (`lib/admins.ts` `removeAdmin`) revokes their Gmail grant and wipes tokens; token use, reconcile and analysis all require an enabled role. Deleting their synced mail is a runbook step (`deleteUserMailData`). | `lib/admins.ts`, `google-oauth.ts`, `worker.ts`, `analysis.ts` |
| Data retention | Mail older than `INTELLIGENCE_EMAIL_RETENTION_DAYS` (365) swept daily; disconnect can delete all synced data; leaving members' data deletable with `deleteUserMailData`; withdrawing a thread scrubs evidence quotes from suggestions. | `retention.ts` |

## Sending replies (human-initiated only)

Level 2 was read-only. It now allows exactly one kind of write to Gmail: **a reply a member wrote themselves, sent when they press Send** on a website form message (admin Messages page). The rule is "human-initiated sends only, never automatic":

- No job, schedule, AI output, suggestion approval or email content can trigger a send. The AI draft only fills the text box.
- The member sends from **their own** connected Gmail, after granting `gmail.send` themselves (incremental consent). Existing connections must grant it again; reconnecting keeps it once granted.
- Each reply is recorded on the form message (`form_message_reply`: who, when, recipient, subject, Gmail message and thread ids). The body is not stored in GamePlan; it is in the member's Gmail Sent folder.
- Switch it off with `GMAIL_SEND_ENABLED=false`; the Reply button then falls back to the member's email app (mailto).

## Google API Services User Data Policy

`gmail.readonly` is a **restricted scope**, and the optional `gmail.send` is a **sensitive scope**. Before real users outside a Workspace test group connect:

- Internal app (Google Workspace, users in the same org only): no public verification; still follow the policy.
- External app: OAuth app verification **and** an annual third-party security assessment (CASA) for restricted scopes; until verified, Testing mode limits to 100 test users and refresh tokens expire after 7 days. Adding `gmail.send` adds it to the verification submission (its own justification and demo of the Send button); the security assessment is already required by `gmail.readonly`.
- **Limited Use**: Gmail data may only be used to provide the user-facing project features described in the privacy policy; no advertising, no selling, no human reading except with consent, for security, legal reasons, or as aggregated/anonymised operations; transfer to Anthropic only as part of providing the feature. The privacy policy must disclose this. Details: GOOGLE_SETUP.md (verify against Google's current policy text).

## Anthropic data terms

Email content sent to Claude is customer data under the Anthropic commercial terms. Before enabling `CLAUDE_EMAIL_PROCESSING_ENABLED` with a live key, the owner should confirm current retention and training terms, and consider a zero-data-retention agreement (ANTHROPIC_SETUP.md). Until then, use `INTELLIGENCE_AI_PROVIDER=mock`.

## Security review findings

See FINAL_REPORT.md → "Security review" for the findings of the Wave 8 review and their fixes.
