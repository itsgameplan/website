# Release readiness

17 Dec 2026. **VERIFIED** means tested here with automated tests and a local PostgreSQL, not in production. Nothing is BLOCKED or FAILED.

"Core" is the database address, `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`. Other groups are in [ENVIRONMENT_VARIABLES](ENVIRONMENT_VARIABLES.md), setup steps in [EXTERNAL_INTEGRATIONS](EXTERNAL_INTEGRATIONS.md). Tests are in `tests/`.

| Capability | Status | Evidence and tests | Settings and services | Data | Limitation or remaining setup |
| --- | --- | --- | --- | --- | --- |
| Authentication | VERIFIED | e2e, `admin-roles`, `rate-limit` | Core | `user`, `session` | Sessions can last 5 min after removal |
| User management | VERIFIED | `admin-roles`, e2e | Core | `app_user_role` | – |
| Permissions | VERIFIED | e2e, `wave7-atlas`, 90 routes reviewed | Core | `project_member` | – |
| Dashboard | VERIFIED | `dashboard`, browser | Core | project tables | – |
| Messages | VERIFIED | `message-inbox`, e2e | Core | `form_message` | Sending replies needs Gmail |
| Demos (links, guests) | VERIFIED | `demo-folder-guests`, e2e | Core | `demo` | Pictures need storage |
| Demo folders | VERIFIED | `demo-folders` | Core | demo folders | – |
| GitHub integration | IMPLEMENTED — EXTERNAL CONFIGURATION REQUIRED | `wave3-*` with stand-ins | GitHub | hosting | Never run live |
| Cloudflare integration | IMPLEMENTED — EXTERNAL CONFIGURATION REQUIRED | `wave3-*` with stand-ins | Cloudflare | `demo_hosting` | Never run live |
| Project conversion | VERIFIED | `wave2-conversion`, Atlas | Core | `project_conversion` | – |
| Project management | VERIFIED | `projects`, e2e, Atlas | Core | `project` | – |
| Project folders | VERIFIED | `project-folders` | Core | `project_folder` | – |
| Team management | VERIFIED | e2e, `wave7-fixes` | Core | `project_member` | – |
| Tasks | VERIFIED | `task-board-logic`, e2e | Core | `project_task` | All load at once |
| Task dependencies | VERIFIED | `wave4-*`, Atlas | Core | task dependencies | – |
| Milestones | VERIFIED | Atlas, browser | Core | `project_milestone` | – |
| Project planning: JSON | VERIFIED | `wave4-import`, Atlas | Core | planning | – |
| Project planning: AI | IMPLEMENTED — EXTERNAL CONFIGURATION REQUIRED | `wave4-planning` with stand-in | Claude, storage | planning | Quality not measured |
| Plan revisions | VERIFIED | `wave4-*`, Atlas | Core | planning | – |
| Project documents | IMPLEMENTED — EXTERNAL CONFIGURATION REQUIRED | Rules tested with a stand-in | Storage | documents | Live upload not tried |
| Financial management | VERIFIED | `finance*`, e2e, Atlas | Core | `project_financial_summary` | Simultaneous saves not raced |
| Contracts | VERIFIED | `finance`, `wave2-contract` | Core | `project_contract` | File needs storage |
| Subscriptions | VERIFIED | `finance`, Atlas | Core | finance | Monthly income only, no invoices |
| Payments | VERIFIED | `finance`, Atlas | Core | `project_collection_event` | Running total with history |
| Notifications | VERIFIED | `wave7-fixes`, browser | Core | notifications | In the admin only |
| Client portal | VERIFIED | `client-portal`, `portal-guests`, Atlas | Core | portal | Screens signed in not looked at in Wave 7 |
| Gmail | IMPLEMENTED — EXTERNAL CONFIGURATION REQUIRED | `intelligence/*` with a fake Gmail | Google, flags | `email_*` | Never run live |
| Communication intelligence | IMPLEMENTED — EXTERNAL CONFIGURATION REQUIRED | `communication-*` with stand-in | Claude, flags | `intelligence_*` | Quality not measured |
| Automatic task creation | PARTIALLY IMPLEMENTED | Rules tested; 88.9% with the stand-in | `AI_AUTO_TASKS_ENABLED` | `intelligence_*` | Keep off until 95% is proven |
| AI usage monitoring (own use) | VERIFIED | `intelligence/*`, `wave7b` | Claude | `ai_usage_record` | – |
| Production telemetry | IMPLEMENTED — EXTERNAL CONFIGURATION REQUIRED | `telemetry/*`, e2e round trip | None; worker | `ai_*` | No real client application yet |
| SDK | VERIFIED | Builds; e2e round trip | In the client's app | – | Not published |
| Production Intelligence | VERIFIED | `telemetry/reporting`, browser | Core; worker | `ai_*` | Needs data |
| Budget forecasting | VERIFIED | `telemetry/metrics` | Core; worker | `ai_*` | Warns, never stops an app |
| Background workers | VERIFIED | Started locally, `worker-loads` | Same as website | `intelligence_job` | Needs a service in Render |
| Database migrations | VERIFIED | Three rehearsals | Core | 81 tables | Not rehearsed on a production copy |
