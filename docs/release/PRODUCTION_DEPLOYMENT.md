# Production deployment

The repository has no Render file, so the services are set up by hand in Render. The live settings were not visible from here: compare them with this page. Facts about Render are from its documentation, read on 17 Dec 2026.

| Part | Where | Needed |
| --- | --- | --- |
| Website, admin, portal, API, telemetry intake | Render web service | Always |
| Worker: mail, AI, plans, demos, telemetry totals, daily clean-up | One Render background worker | For those features |
| PostgreSQL | Neon | Always |
| Files | S3-compatible bucket `assets`, private | For documents |

One worker does all background work. Nothing needs its own service.

| Setting | Website | Worker |
| --- | --- | --- |
| Build | `npm ci && npm run build` | `npm ci` |
| Start | `npm run start` | `npm run intelligence:worker` |
| Health check | `/api/health` | None |
| Shutdown delay | 30 s (default) | **300 s**, so a job can finish |
| Node | 24 | 24 |

- `package.json` now asks for Node 24. A `NODE_VERSION` variable, `.node-version` or `.nvmrc` in Render wins over it.
- npm with `package-lock.json`. The build makes the Prisma client itself.
- `/api/health` does not touch the database, so a sleeping Neon database stays asleep. `/api/health?database=1` asks it too, and answers 503 if it fails.
- If `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` or the database address is missing, the new version stops at once and Render keeps the old one.

**Without a worker:** call every minute from a cron job: `curl -X POST -H "Authorization: Bearer $INTELLIGENCE_CRON_SECRET" https://<site>/api/internal/intelligence/tick`. Each call works up to about 45 seconds.

## Steps

1. Merge to `main` only when ready, if Render deploys `main` automatically.
2. Back up: [BACKUP_AND_RECOVERY](BACKUP_AND_RECOVERY.md).
3. `npm run db:migrate` against production: [guide](DATABASE_MIGRATION_GUIDE.md).
4. Deploy the website, then the worker, from the same commit.
5. [POST_DEPLOYMENT_CHECKLIST](POST_DEPLOYMENT_CHECKLIST.md). If it fails: [ROLLBACK_GUIDE](ROLLBACK_GUIDE.md).

Started locally: website, refusal without a secret, health address, tick address, worker with one round.
