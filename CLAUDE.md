@AGENTS.md

# Gameplan website and admin platform

Public site, staff workspace (`/admin`), client portal (`/[lang]/client`) and an email intelligence worker. The project is the central record.

- Resuming the admin upgrade: start at [docs/admin-upgrade/HANDOVER.md](docs/admin-upgrade/HANDOVER.md); structure is in `ARCHITECTURE_AUDIT.md`, rules per wave in `MASTER_PLAN.md`.
- **`.env.local` points at the production database.** Never run `npm run dev` or `db:*` without setting `DATABASE_TARGET=local` and `LOCAL_DATABASE_URL` in the shell first. HANDOVER has the isolated setup.
- Releasing, settings, worker, rollback: `docs/release/`. A new environment variable goes in `.env.example` and `docs/release/ENVIRONMENT_VARIABLES.md`; required ones and flags also in `lib/config-check.ts`.
- Schema: additive, repeatable SQL in `lib/*-schema.ts`, applied by `npm run db:migrate`. Never `prisma migrate` or `prisma db push`.
- Every route checks access on the server with `lib/permissions.ts`, and writes check the origin.
- Money is integer minor units and is never added across currencies. Progress comes only from `lib/progress.ts`. `DATE` values are `"YYYY-MM-DD"` strings.
- Every AI call goes through `meteredCall` in `lib/intelligence/ai/provider.ts`.
- Filters and tabs live in the address (`components/admin/url-state.ts`).
- Admin colours come only from the theme variables in `app/admin/themes.css`, as `rgb(var(--c-accent) / .2)`; never write a fixed colour in an admin stylesheet or component.
- Checks: `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`; `tests/e2e` needs a running local server.
- Leave SEO, metadata and public marketing pages alone unless asked.
