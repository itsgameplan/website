# Cloudflare setup for demos

Done once by an administrator. Do [GITHUB_SETUP.md](GITHUB_SETUP.md) first. About the design: [DEPLOYMENT_ARCHITECTURE.md](DEPLOYMENT_ARCHITECTURE.md).

## 1. Use a separate Cloudflare account

**Make an account that holds only demos.** Demos run code from other repositories. In an account of their own, no demo and no token can ever reach Gameplan's website, domains or client projects. Gameplan only touches names that start with `gpdemo-`, but a separate account is the real boundary.

## 2. Turn on privacy (Zero Trust)

1. In the Cloudflare dashboard open **Zero Trust** and choose a team name and a plan. Cloudflare asks for this once, by hand.
2. Under the login methods, add **One-time PIN**. New accounts don't have it by default. Guests then confirm their email with a code and need no other account.

Every person who opens a private demo uses a seat, and keeps it until removed. Turn on **seat expiration** so that old guests free theirs. Check the [current plans](https://www.cloudflare.com/plans/zero-trust-services/) and [how seats work](https://developers.cloudflare.com/cloudflare-one/team-and-resources/users/seat-management/).

## 3. Let Cloudflare read the repositories

In **Workers & Pages**, start creating a Pages project with **Connect to Git**, sign in to GitHub, and install Cloudflare's app for the demo repositories. Then leave without finishing; no project is needed. This can't be done through an API.

## 4. API token

Create a token limited to the demo account. Names can differ slightly between the dashboard's lists.

| Permission (account) | For |
| --- | --- |
| Cloudflare Pages: Edit | Static demos |
| Access: Apps and Policies: Edit | Privacy |
| Access: Organizations, Identity Providers, and Groups: Read | Checking that one-time PIN is on |
| Workers Scripts: Edit | Only for server apps |

Give it no zone, DNS or other permissions.

| Variable | Value |
| --- | --- |
| `CLOUDFLARE_DEMO_ACCOUNT_ID` | The demo account's id |
| `CLOUDFLARE_DEMO_API_TOKEN` | The token |

Set them on the website and on the worker, restart, then choose **Settings → Integrations → Cloudflare → Check connection**. The check only reads.

## 5. Server apps (optional)

Needed only for apps such as a Next.js app with the OpenNext adapter.

1. Open **Workers & Pages** once so the account gets its `workers.dev` address.
2. Workers Builds accepts only a token **that belongs to a person**, not an account token. Create one under your profile with *Workers Builds Configuration: Edit* (it can also be listed as *Workers CI*) and *Workers Scripts: Read*, for the demo account only: `CLOUDFLARE_DEMO_BUILDS_TOKEN`. It stops working if that person leaves the account.
3. Builds publish with a separate build token. Make one in the Workers Builds settings with *Workers Scripts: Edit* and nothing else, and put its UUID (not its value) in `CLOUDFLARE_DEMO_BUILD_TOKEN_UUID`. The UUID is listed by `GET /accounts/{account_id}/builds/tokens`.

## 6. Worker

Deployments, privacy changes and clean-up run in the existing background worker: `npm run intelligence:worker`, or a call to `POST /api/internal/intelligence/tick` with the cron secret at least every minute. It needs the same database and variables as the website. It works even when Project Intelligence is off.

**Keep it running.** While it is stopped nothing is deployed, and a guest whose access ended is not removed. The Demos page says so when a demo waits longer than two minutes.

## 7. First live test

Use a throwaway repository. Automated tests use a simulated Cloudflare, so this is the first real proof.

1. Put a small Vite or plain HTML site in a test repository, approve it, and deploy it as a private demo.
2. Open the address in a private window: Cloudflare must ask for an email. Try an address of an older version too.
3. Add yourself as a guest with access for ten minutes. Sign in with the code, then check that you are asked again after it ends.
4. Push a change to main and watch it arrive. Push one that breaks the build: the old version must stay online and the demo must say "Update failed".
5. Choose Try again, Disconnect, Unpublish, Publish, then Delete hosting. In Cloudflare, check that the project and its Access application are gone and that nothing else changed.

## Costs and limits

Limits change, so check Cloudflare's pages: [Pages](https://developers.cloudflare.com/pages/platform/limits/) (projects per account, builds per month, builds at once), [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/) (build minutes), [Access](https://developers.cloudflare.com/cloudflare-one/account-limits/) (applications) and Zero Trust seats. What uses them up:

- Each static demo is one Pages project, and each private demo one Access application. Delete hosting that is no longer needed.
- Every push to a connected branch is a build. Disconnect finished demos; archived and unpublished ones stop by themselves.

## Troubleshooting

| You see | Do |
| --- | --- |
| Cloudflare refused the connection | The token was deleted, expired or lacks a permission from step 4 |
| Private demos need Cloudflare Access | Do step 2, then Check connection |
| Cloudflare could not read the repository | Step 3: add the repository to Cloudflare's GitHub app |
| The build failed | A developer opens the project in Cloudflare and reads its log. Gameplan does not copy logs, because they can contain secrets |
| Waiting for the background worker | Step 6 |
| Not private | The address opened without signing in. Gameplan makes the rule again within about five minutes. If it stays, check the Access application `gpdemo-…` in Zero Trust, or delete the hosting |
| Deletion not finished | It is tried again by itself; "Delete hosting" starts it at once. Our record stays until Cloudflare confirms |
