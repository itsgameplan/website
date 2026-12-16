# Wave 3 report: demos from GitHub to Cloudflare

16 Dec 2026, branch `wave-3-demo-deployments`, from `main` at `36debf4`. Not committed, not deployed.

## 1. Executive summary

Sales staff can create a demo from an approved GitHub repository, deploy it, follow its status, share it, convert it and retire it, without opening GitHub or Cloudflare. Existing demos work as before. Everything is built and tested against a simulator. **No real account has been connected, so live operation is not proven.** The feature is off until it is set up.

| State | What |
| --- | --- |
| **Implemented and verified** (no outside account needed) | Manual demos, archive and restore, detection rules, permissions, conversion with the accepted version, database migration, build without credentials, the screens |
| **Implemented but requires external configuration** (verified with a simulator only) | GitHub connection and webhook, static deployments on Pages, automatic updates, retry, disconnect, unpublish, delete, private demos through Access |
| **Partially implemented** | Server apps: only repositories already set up for Workers, and the least certain part of the API. Variables an app needs are listed, but a technical admin adds them in Cloudflare |
| **Blocked** | First live test: needs the owner's GitHub App and Cloudflare account |

## 2. Selected architecture

Cloudflare builds straight from GitHub (Option A): Pages for static sites, Workers Builds for server apps. A read-only GitHub App of our own lists and inspects repositories. Cloudflare Access keeps demos private. Details: [DEPLOYMENT_ARCHITECTURE.md](DEPLOYMENT_ARCHITECTURE.md).

## 3. Reasons

Least to maintain, nothing untrusted on our server, one thing that reacts to pushes, and documented APIs for creating and deleting.

## 4. GitHub implementation

Connect, refresh and disconnect an account; approve repositories one by one; search, branch, folder and latest commit. Repositories are followed by id, so renames and moves work. Removed, suspended, missing, rate-limited and unreachable cases have their own message. Signed webhooks are optional and only speed things up. No request can change anything on GitHub. Code: `lib/hosting/github.ts`, `repositories.ts`.

## 5. Cloudflare implementation

Creates the site with builds off, confirms privacy, then allows builds. Every resource has a random name `gpdemo-…`, and only such names are ever changed or deleted. Code: `lib/hosting/cloudflare.ts`.

## 6. Demo interface

Two methods in the same form; a status and one line of facts on the card; everything else in a More menu and a details panel. Deletion shows the demo, address, projects and consequences, and asks for the title. Code: `components/admin/hosting/`.

## 7. Automatic deployment

Cloudflare builds each push to the chosen branch. The worker records the result and never starts a second build. A failed or late build never replaces the live version.

## 8. Database changes

Six new tables and four new columns, all additions. See [DATABASE_PLAN.md](DATABASE_PLAN.md).

## 9. Integration with Wave 2

Conversion now stores repository, commit, deployment, its address, time and person. Later pushes don't change it. A demo that was never online can't be converted. The project shows an offline demo as "Not online".

## 10. Permissions and credentials

See [PERMISSION_MATRIX.md](PERMISSION_MATRIX.md). Credentials live only in server variables; the browser gets names of missing variables, never values.

## 11. Supported frameworks

Static: plain HTML, Vite, Create React App, Vue CLI, Astro, Gatsby, Docusaurus, VitePress, Eleventy, SvelteKit, Nuxt and Next.js when set to static output.

## 12. Unsupported or partial

Partial: Next.js and other server apps with a Cloudflare adapter. Not supported: Node servers, Python, PHP, Ruby, Go, .NET, Flutter, and apps tied to existing databases or addresses. They are explained in the form, and the link method stays available.

## 13. Environment variables

`DEMO_HOSTING_ENABLED`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY`, `CLOUDFLARE_DEMO_ACCOUNT_ID`, `CLOUDFLARE_DEMO_API_TOKEN`. Optional: `GITHUB_APP_WEBHOOK_SECRET`; for server apps `CLOUDFLARE_DEMO_BUILDS_TOKEN` and `CLOUDFLARE_DEMO_BUILD_TOKEN_UUID`.

## 14. One-time setup

[GITHUB_SETUP.md](GITHUB_SETUP.md), then [CLOUDFLARE_SETUP.md](CLOUDFLARE_SETUP.md). By hand only: creating the GitHub App, connecting Cloudflare's own GitHub app, turning on Zero Trust and one-time PIN.

## 15. Tests and evidence

505 tests, 10 end-to-end tests, races on PostgreSQL and a browser walk-through: [TEST_RESULTS.md](TEST_RESULTS.md).

## 16. Cost

No new paid service is required by the code. Usage counts against Cloudflare's plans: sites per account, builds, and one Zero Trust seat per person who opens a private demo. Check current limits through the links in CLOUDFLARE_SETUP.

## 17. Outstanding issues

- Guest access at Cloudflare ends when the worker runs; if it is stopped, it ends late.
- Withdrawing and re-approving a repository doesn't fetch pushes missed in between; use Redeploy.
- After a lost reply, changing the form and sending it again returns the demo made first.
- Next.js prints "needs to bail out of prerendering" messages during the build for the new admin routes, as for older ones. Harmless.

## 18. Remaining live verification

The list in [DEPLOYMENT_ARCHITECTURE.md](DEPLOYMENT_ARCHITECTURE.md#to-confirm-on-a-real-account) and the test in [CLOUDFLARE_SETUP.md](CLOUDFLARE_SETUP.md), step 7.

## 19. Rollback

Set `DEMO_HOSTING_ENABLED=false`: manual demos carry on and hosted ones stay online, but guest access at Cloudflare is then no longer updated, so unpublish first. To go back a build, see [DATABASE_PLAN.md](DATABASE_PLAN.md).

## 20. Readiness for Wave 4

Nothing in Wave 3 blocks it. Wave 4 still needs `Gameplan-Initial-Plan.json`, which was not found.
