# Finding problems

No extra monitoring service is used. Logs are lines with a marker in brackets, in Render under each service. They hold names of errors and ids, not mail, passwords or keys.

| Sign | Look at |
| --- | --- |
| Does not start | `[config]` in the website log |
| Site up? Database up? | `/api/health`, `/api/health?database=1` |
| Database | `[db]`, `[health]` |
| Sign-in fails | 401 or 429 on `/api/auth/…`; 429 means too many tries, wait a minute |
| Projects, finance, documents | `[projects]`, `[project-finance]`, `[finance-export]`, `[api/admin/documents]` |
| Jobs | `[intelligence] job failed`, `[worker]`; Intelligence, Integration health |
| AI errors and spend | Intelligence, Integration health |
| Mail | The member's Email settings; `[intelligence:oauth-callback]` |
| GitHub, Cloudflare | Settings, Integrations; the demo's own card; `[hosting]`, `[github webhook]` |
| Plans | The message on the import; `[planning]` |
| Product monitoring | Production Intelligence, Needs attention; `[telemetry]`; [TROUBLESHOOTING](../production-intelligence/TROUBLESHOOTING.md) |

Each day, see whether Integration health shows dead jobs. Each week, look at AI spend and Needs attention. SQL for deeper questions is in the [RUNBOOK](../project-intelligence/RUNBOOK.md), section 3.

**Gaps:** nobody is alerted when the worker stops or the site is down, apart from what Render sends. Failed sign-ins are not listed in the admin.
