# GitHub setup for demos

Done once by someone who owns the organisation's GitHub account. Sales staff never need a GitHub login. About the design: [DEPLOYMENT_ARCHITECTURE.md](DEPLOYMENT_ARCHITECTURE.md).

Two GitHub Apps are involved. **Ours** (this page) lets Gameplan list repositories and read their files. **Cloudflare's** lets Cloudflare build them, and is installed during [CLOUDFLARE_SETUP.md](CLOUDFLARE_SETUP.md), step 3.

## 1. Create the app

On GitHub: organisation **Settings → Developer settings → GitHub Apps → New GitHub App**.

| Field | Value |
| --- | --- |
| Name | Anything unique, e.g. "Gameplan demos" |
| Homepage URL | Your website |
| Callback URL, "Request user authorization" | Leave empty and off |
| Setup URL | `https://<your site>/admin/settings?tab=integrations` (optional: brings you back after installing) |
| Webhook | Active, `https://<your site>/api/integrations/github/webhook` |
| Webhook secret | A long random text (20 characters or more), e.g. from `openssl rand -hex 32` |
| Repository permissions | **Contents: Read-only** and **Metadata: Read-only**. Nothing else |
| Subscribe to events | **Push** and **Repository** |
| Where can it be installed | **Only on this account**. This matters: it keeps strangers from installing it |

The webhook is optional. Without it, new versions still go online by themselves; Gameplan just notices within 15 minutes instead of at once.

## 2. Private key and variables

On the app's page choose **Generate a private key**. Turn the downloaded file into one line and keep it as a secret on the server (Render → Environment). Set the variables on the website **and** on the worker, if that is a separate service.

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\to\key.pem")) | Set-Clipboard
```

| Variable | Value |
| --- | --- |
| `DEMO_HOSTING_ENABLED` | `true` |
| `GITHUB_APP_CLIENT_ID` | "Client ID" on the app's page |
| `GITHUB_APP_SLUG` | The last part of the app's public link, `github.com/apps/<slug>` |
| `GITHUB_APP_PRIVATE_KEY` | The one line from above |
| `GITHUB_APP_WEBHOOK_SECRET` | The webhook secret |

Delete the downloaded file afterwards. Never put any of these in the repository or in a `NEXT_PUBLIC_` variable.

## 3. Install and connect

1. In Gameplan: **Settings → Integrations → GitHub → Install on GitHub**. Choose **Only select repositories** and pick the ones used for demos.
2. Back in Gameplan: **Find accounts**, choose your organisation, **Connect**.
3. Approve each repository that sales staff may use. New repositories always start unapproved, so the website's own repository is never offered by accident.

## Later

- **Add a repository:** add it to the app on GitHub, choose Refresh in Settings, then approve it. Also add it to Cloudflare's app.
- **Withdraw approval:** no new demos from that repository, and automatic updates of its demos stop. They stay online.
- **Renamed or moved repositories** are followed by their GitHub id.
- **Disconnect** stops new demos and redeploys from Gameplan. Demos already online stay online, and Cloudflare keeps building them on every push, because that is Cloudflare's own connection. To stop that for a demo, use **Disconnect repository** on the demo.
- **New key:** generate a second key on GitHub, replace the variable, restart, then delete the old key.

## Troubleshooting

| You see | Do |
| --- | --- |
| Not configured | Set the variables that Settings names, then restart |
| The private key can't be read | Make the one-line value again from the original file |
| GitHub refused the connection | The client ID and key must come from the same app |
| Access revoked | The app was uninstalled: install it again, then connect |
| Paused | The installation is suspended: resume it on GitHub, then Refresh |
| A repository is missing | Add it to the app on GitHub, then Refresh |
| New versions appear late | App page → Advanced → Recent deliveries. 401 = wrong secret, 404 = webhook variable missing on the server. GitHub does not send failed deliveries again by itself; nothing is lost, only later |

GitHub's limits: [rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api). Official guide: [registering a GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app).
