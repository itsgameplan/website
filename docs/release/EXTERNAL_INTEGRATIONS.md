# External services

**None of these was tested with a real account.** The guides were written from the providers' documentation in earlier waves and were not read again against it in Wave 7C. If a provider's screen differs, follow the provider and correct the guide.

| Service | Guide | In short | Check |
| --- | --- | --- | --- |
| GitHub | [GITHUB_SETUP](../admin-upgrade/GITHUB_SETUP.md) | Create a GitHub App with read access to Contents and Metadata; an organisation owner installs it on chosen repositories; webhook optional | Settings, Integrations: connect, approve one repository |
| Cloudflare | [CLOUDFLARE_SETUP](../admin-upgrade/CLOUDFLARE_SETUP.md) | Account only for demos; Zero Trust; let Cloudflare read the repositories; limited token | Check connection, then the guide's first live test, with deletion at the end |
| Google | [GOOGLE_SETUP](../project-intelligence/GOOGLE_SETUP.md) | Project, Gmail API, consent screen, web client with the exact callback address; Pub/Sub optional | One member connects and sees recent mail |
| Anthropic | [ANTHROPIC_SETUP](../project-intelligence/ANTHROPIC_SETUP.md) | Key, two models, daily and monthly budget | Draft one reply; the spend appears |
| Storage | `neon.ts`, `lib/storage.ts` | Private bucket `assets`, four variables | Upload, open and delete one document |
| Telemetry | [QUICKSTART](../production-intelligence/QUICKSTART.md) | Project, AI, Deployments: create a key; add the SDK to the client's staging application | Events appear; compare a day with the bill |

Documents have no automatic end date; deleting one removes its file. Mail is deleted after `INTELLIGENCE_EMAIL_RETENTION_DAYS`.

**Already present:** the code, and on Render what you have set so far. **Yours to do:** everything in the [setup checklist](ADMIN_SETUP_CHECKLIST.md).
