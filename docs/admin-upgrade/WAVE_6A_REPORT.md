# Wave 6A: production AI telemetry 

Branch `wave-6a-production-telemetry`, not committed. Finished on 16 December 2026 together with [Wave 6B](WAVE_6B_REPORT.md). Guides: [docs/production-intelligence](../production-intelligence/ARCHITECTURE.md).

## Built
- `packages/ai-telemetry`: SDK `@gameplan/ai-telemetry` (not published) and the event contract (`src/contract.ts`) that the server also uses. Guide: its README.
- `lib/telemetry-schema.ts`: 12 new tables, additive and repeatable, applied by `npm run db:migrate`. **Migrate before the new build starts**: the project page reads `project_ai_config`.
- `lib/telemetry/`: `projects.ts` (classification, deployments, keys), `keys.ts`, `ingest.ts`, `http.ts` (intake), `pricing.ts`, `price-list.ts` (prices read on 16 Dec 2026), `price-admin.ts`, `aggregate.ts` (daily totals, late prices, deleting old events).
- Intake: `POST /api/telemetry/v1/events` and `/batch`. Admin: `/api/admin/projects/[id]/ai/**`, `/api/admin/ai-prices`.
- Screens: AI section on New project, AI tab on a project, Settings > AI prices (`components/admin/ai/`).

## Rules
- Clients' usage is never written to `ai_usage_record`, so it can't use up Gameplan's own AI budget.
- No row in `project_ai_config` means nobody has answered, which is not "no".
- The key alone decides project and environment. Only a SHA-256 digest of it is stored.
- Costs are whole pico-units (10^-12) per currency. Unknown prices are UNPRICED or PARTIAL, never zero. Recorded amounts never change.
- Totals run in the worker, or the scheduled tick, with every AI switch off. The tick no longer answers `disabled: true`.
- Monitoring doesn't depend on delivery status. An archived project still accepts events, but its keys can only be managed after it is restored.

## Checked

- The results of the final run are in the [Wave 6B report](WAVE_6B_REPORT.md), which covers both waves.
- An independent security review gave 12 findings; all were fixed or are listed below.
- The classification and Deployments screens were opened in a browser. Not opened there: Settings > AI prices, creating a key, adding an invoice, and the AI section of New project. Their routes are tested.

## Known limits
- The limit of wrong keys trusts the first `X-Forwarded-For` address and is counted per server process.
- Gemini doesn't name its billing tier: priced as standard.
- The SDK ignores the server's `unlisted_feature` / `unlisted_intent` warnings.
- OpenAI fast, flex and regional prices, and Gemini search, have no confirmed price, so those costs show as unpriced or partial.
- No real provider answer and no real client application has been tried.

