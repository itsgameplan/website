# Demo deployment architecture

Decided 16 Dec 2026 for Wave 3, from the official documentation as read that day (sources at the end). Setup: [GITHUB_SETUP.md](GITHUB_SETUP.md), [CLOUDFLARE_SETUP.md](CLOUDFLARE_SETUP.md). Daily use: [DEMO_DEPLOYMENT_GUIDE.md](DEMO_DEPLOYMENT_GUIDE.md).

## Decision

**Option A: Cloudflare builds straight from GitHub.** Cloudflare Pages hosts static sites, and Workers Builds hosts apps that need a server. A small read-only GitHub App of our own lets staff choose a repository and lets Gameplan inspect it. Cloudflare Access keeps demos private.

```
Sales form ──> Gameplan (records what is wanted) ──> worker ──> Cloudflare API: project, privacy, settings, first build
                    │                                   ▲
GitHub App (read) ──┘        GitHub push webhook ───────┘  "look now" (never starts a build)
GitHub repository ──────────────push─────────────> Cloudflare builds and publishes by itself
```

## Options compared

| | A. Cloudflare's Git integration | B. Our GitHub App drives builds | C. Our own CI (e.g. GitHub Actions) |
| --- | --- | --- | --- |
| First setup | Two GitHub Apps installed once (ours and Cloudflare's) | One app, plus build infrastructure | A workflow and secrets in a central or in every repository |
| Create a demo through an API | Yes, Pages and Workers Builds | Yes | Yes |
| New build on a push to main | Built in | We write and run it | We write and run it |
| Private repositories | Yes | Yes | Yes |
| Where untrusted code is built | In Cloudflare | Wherever we host builds | In the CI provider |
| Parts we must keep working | Status sync only | Queue, builders, uploads | Workflow, uploads, secrets |
| Delete a deployment | API | API | API |
| Cost | Cloudflare's build allowance | Plus build machines | Plus CI minutes |

B and C add machinery for something A already does, and each would be a second thing that can start builds. Only Cloudflare starts builds on a push. Gameplan starts one only when a person clicks Deploy, Redeploy or Try again, and first adopts a build that is already on its way.

## How each kind of app is hosted

| App | Hosted on | Why |
| --- | --- | --- |
| Static site | Pages project made with the GitHub source | Documented API, an own address for every version, one account token |
| App that needs a server, already set up for Workers | Worker plus Workers Builds | The route Cloudflare documents for server-rendered apps. Pages runs Next.js servers on the Edge runtime only |
| Anything else | Not deployed: the form explains why and offers the existing link method | A repository is never changed to make it fit |

## Privacy

A Cloudflare address is public by default, and Gameplan's guest password protects only the page that shows the link. So a private demo gets a Cloudflare Access application that covers the main address **and** a wildcard for every old version and branch address. It allows the emails of admins, the demo's salesperson and guests whose access is running; they confirm with a one-time code.

- Order: create the project with builds off → confirm Access → turn builds on. Nothing is built before privacy is confirmed, and the answer from Access is checked, not assumed.
- Access has no expiry date per person. The worker updates the list when a guest's access starts or ends, and ends open sessions whenever somebody is taken off. **If the worker is stopped, expired guests keep access until it runs again.**
- After each change the worker visits the address as a stranger. If it opens, the demo is marked **Not private** and admins are notified.
- Unpublish and Archive close the address to everyone through the same rule.
- Old links added by hand are outside this: their privacy is whatever their own host provides.

Not chosen: long secret addresses (not a privacy measure), and a proxy through Gameplan (our server would carry the demo's traffic and its untrusted pages).

## Background work

The existing worker and tick endpoint run it. Each `demo_hosting` row is its own job (`due_at`, `locked_at`, `failures`, `wake`) instead of a row in `intelligence_job`: one demo must never be handled twice at once, and a change made while it is being handled must not be lost. The step compares what is wanted with what Cloudflare has, so repeating it is safe. After a restart it continues; a lock older than five minutes is taken over.

Looking again: every 10 to 60 seconds while a build runs, otherwise every 6 hours with the webhook or 15 minutes without it, and exactly when a guest's access starts or ends. Failures wait 15 seconds, doubling to an hour; a waiting deployment is reported as failed after six tries.

## What the status means

Stored: `state` (ACTIVE, DISCONNECTED, UNPUBLISHED, DELETING, DELETED) says what people want, and every attempt has its own status (QUEUED, BUILDING, READY, FAILED, CANCELLED). "Live" points at the newest attempt that succeeded, by Cloudflare's creation time, so a failed or late build never replaces it. Everything else on the page is derived in `lib/hosting/view.ts`.

## To confirm on a real account

The documentation we read does not settle these. The code checks or copes with each, but a live test is needed:

1. An Access application for a `pages.dev` address can be made through the API (the Pages guide shows the dashboard).
2. A failed Pages build leaves the previous version online (expected; not stated).
3. Partial updates of a Pages project's source settings.
4. The `workers.dev` switch endpoint for a Worker (`/workers/scripts/{name}/subdomain`): its reference page could not be found, so it comes from earlier knowledge.
5. Uploading the placeholder Worker, and that Workers Builds puts our name over the one in the repository's wrangler file (documented for Wrangler 3 and later). An OpenNext app that refers to itself by its old name may still fail.

Pages deletes versions older than 30 days, except the 100 newest and the live one. An accepted version's address can therefore stop working; its commit is the lasting record.

## Sources

GitHub: [App tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-json-web-token-jwt-for-a-github-app) · [Apps API](https://docs.github.com/en/rest/apps/apps) · [installation repositories](https://docs.github.com/en/rest/apps/installations) · [permissions](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps) · [trees](https://docs.github.com/en/rest/git/trees) · [contents](https://docs.github.com/en/rest/repos/contents) · [setup URL warning](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/about-the-setup-url) · [webhook signatures](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries) · [failed deliveries](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries) · [rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)

Cloudflare: [Pages project API](https://developers.cloudflare.com/api/resources/pages/subresources/projects/methods/create/) · [Pages Git integration](https://developers.cloudflare.com/pages/configuration/git-integration/) · [Pages limits](https://developers.cloudflare.com/pages/platform/limits/) · [rollbacks and retention](https://developers.cloudflare.com/pages/configuration/rollbacks/) · [known issues](https://developers.cloudflare.com/pages/platform/known-issues/) · [Workers Builds API](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/) · [Workers Builds limits](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/) · [Workers Builds troubleshooting](https://developers.cloudflare.com/workers/ci-cd/builds/troubleshoot/) · [Next.js on Workers](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/) · [OpenNext](https://opennext.js.org/cloudflare) · [Access applications API](https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/applications/methods/create/) · [Access policies](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/) · [sessions](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/) · [one-time PIN](https://developers.cloudflare.com/cloudflare-one/identity/one-time-pin/) · [seats](https://developers.cloudflare.com/cloudflare-one/team-and-resources/users/seat-management/)
