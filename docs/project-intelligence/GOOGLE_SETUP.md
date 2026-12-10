# Google setup for Project Intelligence

This guide sets up the Google side of the Gmail integration: a Google Cloud project, the Gmail API, an OAuth client, and (optionally) Pub/Sub push notifications. Nothing here is needed for rollout stage 1 (mock AI, no Google). See `RUNBOOK.md` for the rollout stages.

Google changes its consoles and policies often. Anything marked **verify in Google's current docs** is something this guide could not confirm for certain; check it before relying on it.

Code references:

- OAuth flow, scopes, token storage: `lib/intelligence/google-oauth.ts`
- Gmail REST calls (read endpoints, `watch`/`stop`, and `messages.send` for replies a member sends): `lib/intelligence/gmail-client.ts`, `lib/intelligence/gmail-send.ts`
- Push verification: `lib/intelligence/pubsub.ts`, `app/api/integrations/gmail/push/route.ts`
- OAuth callback: `app/api/integrations/google/callback/route.ts`
- Flags and required env vars: `lib/intelligence/flags.ts`

## 1. Google Cloud project

1. In the Google Cloud console, create a project for GamePlan (for example `gameplan-intelligence`). Use a separate project for staging if you want staging and production to have separate OAuth clients and consent screens.
2. Note the **project ID**. You need it for the Pub/Sub topic name.
3. Enable these APIs (APIs & Services → Library):
   - **Gmail API**
   - **Cloud Pub/Sub API** (only if you will use push sync; polling works without it)

## 2. OAuth consent screen: Internal or External

Configure the consent screen (Google Auth Platform → Branding / Audience in the current console). The most important choice is the **user type**.

### What the app asks for

The app requests three scopes on connect (`REQUIRED_SCOPES` in `lib/intelligence/google-oauth.ts`), and a fourth only when a member chooses to send replies:

| Scope | Why |
| --- | --- |
| `openid` | Identifies the Google account (`sub`) that was connected. |
| `email` | Shows the member which Gmail address is connected, and matches Pub/Sub notifications (which carry the address) to a connection. |
| `https://www.googleapis.com/auth/gmail.readonly` | Reads messages, labels and history for the member's sync rules, and registers the push `watch`. |
| `https://www.googleapis.com/auth/gmail.send` *(optional, incremental)* | Sends a reply the member wrote on the admin Messages page, when they press Send. Requested with `include_granted_scopes=true` the first time they choose to send (or from **Allow sending replies** in Email settings), only while `GMAIL_SEND_ENABLED=true`. |

No modify, compose, delete, settings or full-access (`https://mail.google.com/`) scope is requested. The app never changes mail, and it only sends a message when a member presses Send on a reply they wrote; nothing is sent automatically. `gmail.send` cannot read mail. `gmail.readonly` is the narrowest Gmail scope that can read message bodies and call `users.watch`; `gmail.metadata` cannot read bodies, and `gmail.labels` cannot read messages. The callback rejects a grant that does not include `gmail.readonly` (`scope_missing`).

`gmail.readonly` is a **restricted** scope in Google's classification; `gmail.send` is **sensitive**. That drives everything below. Existing connections made before sending was added must grant `gmail.send` once (the Reply panel and the Email settings card both offer it).

### Internal (Google Workspace only)

- Available only if the Cloud project belongs to a Google Workspace organization.
- Only users in that Workspace organization can authorize the app. Personal `@gmail.com` accounts and accounts in other Workspace organizations cannot connect.
- Internal apps do not go through Google's public OAuth app verification, and the restricted-scope security assessment does not apply. Workspace admins can still restrict or block the app in the Admin console (API controls → App access control); if your admin has restricted third-party access to Gmail, they must mark this client as trusted. **Verify in Google's current docs** how your organization's API controls treat internal apps.
- This is the recommended option if every GamePlan member who will connect Gmail uses a mailbox in the studio's own Workspace domain.

### External

- Any Google account can authorize the app, subject to the publishing status.
- **Testing** status:
  - Only listed test users can authorize (limit: 100 test users over the app's lifetime).
  - Users see an "unverified app" warning.
  - Refresh tokens for apps in Testing status that request scopes beyond basic profile **expire after 7 days**. Every connected member would drop to `NEEDS_RECONNECT` weekly. Fine for a short pilot, not for production.
- **In production** with a restricted scope:
  - The app must pass Google's **OAuth app verification** (brand verification, privacy policy, homepage, a demo video of the scope in use, justification for each scope).
  - Because `gmail.readonly` is restricted, the app must also pass an annual **third-party security assessment** (CASA, the Cloud Application Security Assessment) by a Google-approved assessor, and comply with the **Google API Services User Data Policy, including the Limited Use requirements**. The assessment is repeated every 12 months and has a cost. **Verify in Google's current docs** the current assessment tier and process.
  - Until verification completes, the app is capped (user limit) and shows the unverified warning.

### Recommendation

Use **Internal** if all connecting mailboxes are in one Workspace organization. Use **External / Testing** only for a short pilot with named test users and expect the 7-day refresh-token expiry. Do not put an External app into production with `gmail.readonly` without completing verification and the security assessment.

### Consent screen fields

- App name: GamePlan (or the studio's name). Must match what users see in the product.
- User support email and developer contact email.
- App domain, homepage, privacy policy and terms links (required for External; good practice for Internal).
- Authorized domains: the domain of `BETTER_AUTH_URL`.
- Scopes: add `openid`, `.../auth/userinfo.email` (shown as `email`), `.../auth/gmail.readonly`, and, if replies from GamePlan are enabled, `.../auth/gmail.send`. For an External app, the verification submission must justify `gmail.send` and show it in the demo video (a member writing a reply and pressing Send). **Verify in Google's current docs** how adding a sensitive scope affects an app that is already verified.

## 3. OAuth client

1. Credentials → Create credentials → **OAuth client ID** → Application type **Web application**.
2. **Authorized redirect URI**: exactly

   ```
   <BETTER_AUTH_URL>/api/integrations/google/callback
   ```

   For example `https://www.example.com/api/integrations/google/callback` in production and `http://localhost:3000/api/integrations/google/callback` locally. Scheme, host, port and path must match exactly; no trailing slash.
3. No authorized JavaScript origins are needed (the code exchange is server side).
4. Copy the client ID and secret into the environment:

   ```
   GOOGLE_OAUTH_CLIENT_ID=...apps.googleusercontent.com
   GOOGLE_OAUTH_CLIENT_SECRET=...
   GOOGLE_OAUTH_REDIRECT_URI=<BETTER_AUTH_URL>/api/integrations/google/callback
   ```

   The app does not derive the redirect URI from `BETTER_AUTH_URL`; `GOOGLE_OAUTH_REDIRECT_URI` must be set and must equal the URI registered in step 2.
5. Generate the token encryption key (required; without it the Gmail flag stays off):

   ```sh
   openssl rand -base64 32
   ```

   Set it as `INTELLIGENCE_TOKEN_ENCRYPTION_KEY`. It must decode to exactly 32 bytes. See `RUNBOOK.md` → Key rotation.

### How the flow works

- `POST /api/admin/intelligence/gmail/connect` (same-origin, signed-in member) creates a single-use `state` (stored hashed, 10-minute expiry, bound to the member) and a PKCE verifier (stored encrypted), then returns Google's consent URL with `access_type=offline`, `prompt=consent`, `include_granted_scopes=false`, PKCE S256 and a `login_hint` of the member's GamePlan email.
- Google redirects to `/api/integrations/google/callback`. The callback requires the same signed-in GamePlan member, consumes the state once, exchanges the code with the client secret and PKCE verifier, checks the granted scopes, and stores the refresh and access tokens encrypted (AES-256-GCM) on that member's own `email_connection` row.
- The browser is redirected to `/admin/settings/email?connected=1` or `?error=<code>`. No tokens or Google error text are put in the URL.
- The Gmail connection is separate from GamePlan login. Connecting Gmail does not sign anyone in, and the Google account does not have to match the GamePlan login email.
- Disconnect (`DELETE /api/admin/intelligence/gmail`) revokes the refresh token at `https://oauth2.googleapis.com/revoke` (best effort) and wipes the stored tokens.

## 4. Pub/Sub push (optional)

Without push, the worker polls every connected mailbox every 15 minutes (see `RUNBOOK.md`). Push makes new mail show up within seconds. Push only triggers a sync: the app never trusts the notification's `historyId` as its cursor; it always reads Gmail history from its own stored cursor.

### 4.1 Topic

1. Pub/Sub → Topics → Create topic, for example `gmail-intelligence`. Do not add a default subscription yet.
2. Full topic name: `projects/<project-id>/topics/gmail-intelligence`. Set it as `GMAIL_PUBSUB_TOPIC`.

### 4.2 Let Gmail publish

Grant the **Pub/Sub Publisher** role (`roles/pubsub.publisher`) on that topic to:

```
gmail-api-push@system.gserviceaccount.com
```

If your organization enforces the "Domain restricted sharing" org policy (`iam.allowedPolicyMemberDomains`), this grant can be refused because the account is outside your domain. You may need an exception for this project. **Verify in Google's current docs.**

### 4.3 Push identity (service account)

1. IAM → Service accounts → create one, for example `gmail-push-invoker@<project-id>.iam.gserviceaccount.com`. It needs no roles on its own.
2. The Pub/Sub service agent must be able to mint OIDC tokens for it. For projects created before 8 April 2021 you may have to grant `roles/iam.serviceAccountTokenCreator` on this service account to `service-<project-number>@gcp-sa-pubsub.iam.gserviceaccount.com`. **Verify in Google's current docs** whether this is still needed for your project.
3. Set `GMAIL_PUSH_SERVICE_ACCOUNT` to the service account's full email.

### 4.4 Push subscription

Create a subscription on the topic:

- Delivery type: **Push**
- Endpoint URL: `<site>/api/integrations/gmail/push` (public HTTPS with a valid certificate; for example `https://www.example.com/api/integrations/gmail/push`)
- **Enable authentication**: service account = the one from 4.3; **audience** = a fixed string you choose, for example the endpoint URL itself. Set the same string as `GMAIL_PUSH_AUDIENCE`.
- Acknowledgement deadline: the default is fine (the endpoint only inserts a row and enqueues a job).
- Retry policy: exponential backoff is a good choice. Optionally attach a dead-letter topic.
- Message retention: the default is fine; missed pushes are caught by the 15-minute reconcile anyway.

### 4.5 How the app verifies a push (`lib/intelligence/pubsub.ts`)

Before reading the body, the endpoint:

1. Returns 404 unless the push flag is on (`GMAIL_PUSH_SYNC_ENABLED=true` plus all three push env vars, plus the Gmail flags). Pub/Sub will retry 404s, so do not create the subscription until push is enabled.
2. Requires `Authorization: Bearer <JWT>`.
3. Verifies the JWT signature against Google's keys (`https://www.googleapis.com/oauth2/v3/certs`), with:
   - issuer `https://accounts.google.com` or `accounts.google.com`
   - audience equal to `GMAIL_PUSH_AUDIENCE`
   - 30 s clock tolerance
4. Requires the token's `email` claim to equal `GMAIL_PUSH_SERVICE_ACCOUNT` exactly (case-sensitive) and `email_verified` to be `true`.
5. Anything else gets 401.

Then it rejects bodies over 10 KB (413), parses `{emailAddress, historyId}` from `message.data` (historyId kept as text), de-duplicates by Pub/Sub `messageId` in `gmail_push_event`, and enqueues one `GMAIL_INCREMENTAL` job per active connection with that address. It answers 204 in every accepted case, including malformed messages, so Pub/Sub does not redeliver them.

### 4.6 Watch registration and renewal

- When a member connects (and push is enabled), the callback enqueues `GMAIL_WATCH_RENEW`. The worker calls `users.watch` with the topic. If the member's only sync rules are labels (no approved addresses or domains), the watch is limited to those labels (`labelFilterBehavior: include`); otherwise it watches the whole mailbox and the app filters locally.
- A Gmail watch expires after **7 days**. Every worker run checks for active connections whose watch is missing or expires within 2 days and enqueues a renewal (at most once per connection per UTC day). In practice watches are renewed every 5 days or so. Google recommends calling `watch` at least every 7 days; daily is also fine. (The code comment in `lib/intelligence/sync.ts` says "renewed daily"; the actual rule is "within 2 days of expiry, checked every run".)
- Disconnecting wipes the tokens and clears `watch_expiration` but does not call `users.stop`. Google keeps sending notifications for that address until the watch expires (up to 7 days); the push endpoint ignores them because no active connection matches.

### 4.7 Polling fallback

With push off (or broken), sync still runs: every 15 minutes the worker enqueues an incremental sync for every active connection (`GMAIL_RECONCILE_ALL`). The reconcile also runs when push is on, so a lost notification is picked up within 15 minutes.

## 5. Privacy policy and Limited Use disclosure

If the app is External (and as good practice if Internal), the app's privacy policy and, ideally, the Gmail connection page must state how Google user data is used. Google requires an explicit Limited Use statement; the standard wording is:

> GamePlan's use and transfer of information received from Google APIs to any other app will adhere to the Google API Services User Data Policy, including the Limited Use requirements.

Link "Google API Services User Data Policy" to Google's policy page. The privacy policy should also say, in plain language:

- what is read: Gmail messages, labels and history that match the member's own sync rules, plus the connected address;
- what is stored: the text of matching messages, sender/recipient addresses, subjects, dates and attachment names (not attachment contents, which are fetched on demand and never stored);
- that a member's mail is private to them until they share a thread with a project or set an explicit sharing rule;
- that shared threads may be sent to Anthropic (Claude) for analysis when the studio has enabled it and the member has allowed AI processing, and that Anthropic is a service provider for that purpose;
- that the data is not used for advertising, not sold, and not used to train general AI models;
- how long it is kept (`INTELLIGENCE_EMAIL_RETENTION_DAYS`, default 365 days after the thread's last message) and how a member disconnects and deletes it.

Sending Gmail content to Anthropic counts as a transfer under Limited Use. It is allowed only to provide or improve the user-facing feature, and you must not let the processor use it for anything else. Review this with whoever owns legal and privacy, and see `ANTHROPIC_SETUP.md` → Data terms. **Verify in Google's current docs** whether your use of an AI processor needs extra disclosure in the verification submission.

## 6. Checklist before enabling for real users

- [ ] Consent screen user type decided: Internal (Workspace) or External with verification completed.
- [ ] If External: OAuth verification approved, restricted-scope security assessment (CASA) passed and on the calendar for renewal, app in production status (not Testing).
- [ ] Only `openid`, `email`, `gmail.readonly` (and `gmail.send` if `GMAIL_SEND_ENABLED=true`) configured on the consent screen.
- [ ] Web OAuth client created; redirect URI exactly `<BETTER_AUTH_URL>/api/integrations/google/callback`; `GOOGLE_OAUTH_REDIRECT_URI` set to the same value.
- [ ] `INTELLIGENCE_TOKEN_ENCRYPTION_KEY` generated, stored in the host's secret store, backed up somewhere safe (losing it means every member must reconnect).
- [ ] Privacy policy published with the Limited Use statement and the points in section 5; the Gmail settings page links to it.
- [ ] If Workspace admin controls restrict third-party Gmail access: the OAuth client is marked trusted.
- [ ] If push: topic created, `gmail-api-push@system.gserviceaccount.com` is publisher, push subscription uses OIDC with the service account and audience matching `GMAIL_PUSH_SERVICE_ACCOUNT` / `GMAIL_PUSH_AUDIENCE`, endpoint is public HTTPS.
- [ ] Data terms with Anthropic reviewed before `CLAUDE_EMAIL_PROCESSING_ENABLED=true` (see `ANTHROPIC_SETUP.md`).
- [ ] Rollout stages 1 to 3 in `RUNBOOK.md` completed.
