# Admin upgrade: master plan

Upgrade of the Gameplan admin and project platform, in waves. One rule organises everything: **the project is the central record**. Client, demo, folder, contract, payments, team, milestones, tasks, documents, communication, email, intelligence, environments and production AI usage all hang off it.

Read [HANDOVER.md](HANDOVER.md) first when resuming. Status per task is in [TASK_TRACKER.md](TASK_TRACKER.md).

| Wave | Scope | Status |
| --- | --- | --- |
| 0 | Baseline, audit, documentation | Done, 15 Dec 2026 |
| 1 | Improve the existing admin panel | Done, 15 Dec 2026 |
| 2 | Won-deal conversion (demo → project), project lifecycle | Done, 16 Dec 2026 ([report](WAVE_2_REPORT.md)) |
| 3 | GitHub + Cloudflare demo publishing | Built 16 Dec 2026; a live test with real accounts is open ([report](WAVE_3_REPORT.md)) |
| 4 | AI project plan importer | Not started |
| 5 | Communication → tasks | Not started |
| 6 | AI classification and production usage tracker | Not started |
| 7 | Independent final verification | Not started |

## Sources

- The owner's brief (15 Dec 2026), condensed below for Waves 2–7.
- `Gameplan-Platform-Audit.pdf` pages 4–8. **Not in the repository**; it was read from the owner's Downloads folder. Pages 1–3 and all SEO/GEO work are out of scope.
- `Gameplan-Initial-Plan.json` (the Wave 4 data contract). Never supplied; the format was rebuilt from page 6 of the audit PDF (D-50).

## Rules that hold in every wave

- Additive schema only, in the existing SQL strings applied by `db:migrate` ([DATABASE_PLAN.md](DATABASE_PLAN.md)). Never `prisma migrate` or `prisma db push`. Never reset or drop production data.
- Every sensitive operation is authorised on the server. The browser only hides what the server already refuses.
- One project system, one finance system, one intelligence pipeline, one auth system. Extend them.
- No deploys, live external changes, real emails or uncontrolled AI spend without the owner's explicit go-ahead.
- Manual workflows keep working when AI or an integration is down. Integration failures are shown, never swallowed.
- No public marketing, SEO, metadata or public navigation changes.
- A mocked integration is reported as mocked.

## Wave 2: project lifecycle

Done; what was built and what is left is in [WAVE_2_REPORT.md](WAVE_2_REPORT.md).

- A "Won" action on a demo: confirm client, destination folder, project name and delivery lead, then create the project through `createProject` and `addDemoLinks`.
- Save the accepted demo version (URL, and commit once Wave 3 exists) separately from the live one. Keep demo history.
- One conversion key per deal, enforced by a unique constraint inside the creating transaction. A retry or double click returns the same project and never duplicates finance rows, memberships or activity.
- Finance users attach the signed contract and complete the terms; missing commercial fields are shown as missing, never invented.
- Keep sales, delivery, finance, client and admin access apart. Demos are admin-only today, so a sales grant is needed for assigned demos only. A demo guest does not become a portal client without an explicit grant.

## Wave 3: GitHub and Cloudflare demos

- Keep manual URLs. Add: choose an authorised repository (GitHub App, least scope), `main`, root folder, build settings → Cloudflare deployment → status → last good URL → rebuild on push.
- Pages for static builds; a Workers build for server-rendered apps. Check compatibility first; do not assume any Next.js repository can be static. Read the current official docs before coding.
- Store repository id, owner, name, branch, provider, Cloudflare resource id, latest successful and attempted commit, status, last good URL, timestamps and a sanitised error.
- Handle duplicate and out-of-order webhooks. A failed build never replaces a good demo. Direct deployment URLs must not bypass guest access.
- Separate, confirmed actions: disconnect repository, unpublish, delete hosting, delete the local record. Never delete the GitHub repository or a production project. Never run repository build scripts on the admin server.
- Without credentials: ship a disabled state with tests and setup docs, and say deployment is unverified.

## Wave 4: AI project plan importer

Built on 16 Dec 2026, not deployed: [WAVE_4_REPORT.md](WAVE_4_REPORT.md).

- Upload inside a project: JSON (no AI call), text, Markdown, and PDF/DOCX where safe. Versioned schema, blank template, filled example, a prompt for other AIs, field notes.
- Reject unknown fields, impossible dates, duplicate keys, missing or circular dependencies. Milestone `dueDate` is a date; task `dueAt` is a timestamp with offset or null. Status `TODO`; priority `LOW|NORMAL|HIGH`; weight 1–1000. Owner roles map to a confirmed member or stay unassigned.
- Uploaded text is untrusted data. Never invent money, deadlines, people or commitments.
- Review screen → one approval → one transaction (milestones, then tasks); any failure rolls everything back. Revisions show a diff; completed or hand-edited work is never overwritten; omitted tasks are never deleted. Identify items by project + plan key + item key, retries by revision + digest.
- Acceptance: the supplied example gives 2 milestones, 3 tasks, total weight 7; finishing T1 gives 29%; reimport gives 0 duplicates; a cycle fails before any write.

## Wave 5: communication intelligence

Built on 16 Dec 2026, off by default: [WAVE_5_REPORT.md](WAVE_5_REPORT.md). Real-model quality still to be measured.

- Extend the existing pipeline. Sources: portal comments, project discussion, shared Gmail threads whose owner allows AI, and website enquiries explicitly tied to a project.
- Clear in-scope request → one `TODO` with a short acceptance check. Concern → an investigation task without a guessed cause. Thanks or small talk → nothing. Unclear, commercial or out-of-scope → the existing review queue, with no weight counted until accepted.
- Always need approval: deadlines, contract values, payments, scope, closing tasks, ownership, anything sent to a client.
- Deduplicate on project + channel + source message + action key, and against open tasks across channels. Retries must not duplicate. Keep source references; never expose private sources.

## Wave 6: AI classification and production usage

6A (intake, prices, SDK) and 6B (screens, budgets, forecast, warnings) built on 16 Dec 2026: [WAVE_6B_REPORT.md](WAVE_6B_REPORT.md). 6C (verification) done on 17 Dec 2026: [WAVE_6_FINAL_REPORT.md](WAVE_6_FINAL_REPORT.md). Open: the first real application.

- Project `usesAI`; when true, a complexity of `LOW|MEDIUM|HIGH|COMPLEX` plus the reason; when false, none. Using AI internally does not make a client's product an AI product.
- Three separate cost domains: internal, client production, development/staging. `assertBudget` sums `ai_usage_record` globally, so production usage needs its own ledger.
- Authenticated server-to-server ingestion. The project comes from the deployment credential, never from the payload. Unique event ids, rate limits, rotation, retention; no prompts, answers or personal data. A small TypeScript helper and docs for client apps.
- Versioned prices per model and token category. Tell apart verified, estimated, unpriced, missing telemetry and true zero.
- Budgets (money and tokens), utilisation, projection (example: $120 of $200 after 15 of 30 days → 60% used, $240 projected, $40 over), warning thresholds, never an automatic cut-off. Filters by project, dates, provider, model, environment, feature, complexity. Monitoring continues after delivery.

## Wave 7: final verification

**7A complete, 17 Dec 2026:** [WAVE_7A_REPORT.md](../final-review/WAVE_7A_REPORT.md). 7B partly complete: [WAVE_7B_REPORT.md](../final-review/WAVE_7B_REPORT.md). **7C complete:** [FINAL_RELEASE_REPORT.md](../release/FINAL_RELEASE_REPORT.md).

Walk the whole lifecycle plus the failure cases (duplicates, concurrent approvals, missing credentials, archived projects, revoked access, failed builds, bad plans, duplicate telemetry, unpriced models, interrupted jobs, rolled-back transactions). Compare with the Wave 0 baseline in [TEST_RESULTS.md](TEST_RESULTS.md). Write FINAL_REPORT, DEPLOYMENT_GUIDE, ROLLBACK_GUIDE, INTEGRATION_SETUP, USER_GUIDE and AI_TRACKING_GUIDE.
