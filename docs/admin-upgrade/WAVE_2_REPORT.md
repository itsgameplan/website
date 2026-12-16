# Wave 2 report: project lifecycle

16 Dec 2026. Built on `416d1a8`. Committed on the branch `wave-2-project-lifecycle`. Nothing is deployed, and production was never touched.

## 1. Executive summary

A won demo can be turned into a project with a short form. The demo stays, its guests gain nothing, and what the client accepted is kept as a record. Pressing the button twice, or 20 times at once, gives one project. Sales staff have their own role and reach only their own demos. Each project has one page with its status, manager, team, contract, money and accepted demo, and money is shown only to people allowed to see it.

All checks pass: 435 tests, 10 end-to-end tests, types, lint and build. **Not tested for real:** uploading or downloading a contract file (no object storage in the test setup).

## 2. Architectural decisions

D-28 to D-39 in [DECISION_LOG.md](DECISION_LOG.md). The main ones:

- One project per demo, enforced by the database.
- Delivery, progress, payments, contract, deployment, ongoing service and archive are separate. Changing one never changes another. Only delivery and ongoing service are stored as statuses; the rest are worked out from the records.
- Status rules live in one file that both the server and the screens use: `lib/project-lifecycle.ts`.
- A signed contract is a project document marked finance-only, not a second file store.

## 3. Features implemented

- **Convert to project** on a demo: name, client, folder, manager; more details if wanted. Then the project opens.
- **Accepted demo** on the project: title, link, description and cover as they were at conversion.
- **Sales role** and a demo owner, set by an admin.
- **Review** status, allowed moves between statuses, and a warning when someone else changed the status first.
- **Project manager** and **ongoing service** per project.
- **Signed contract**: signing date and document, with missing pieces named.
- Activity entries for conversion, status, manager, service, folder and contract document. New assignments notify the person.

## 4. Existing functionality improved

- The project overview shows manager, deployment, next milestone, blocked tasks and a finance summary for those allowed.
- AI status suggestions no longer offer moves that would be refused.
- Lowering someone's role or removing them also ends their job as project manager.
- The client portal uses the same progress number as the workspace.

## 5. Database changes

Additive only; the table is in [DATABASE_PLAN.md](DATABASE_PLAN.md), "Wave 2 changes". New: `project_conversion`; columns on `project`, `demo`, `project_document` and `project_contract`; one more allowed project status and role. The only old rows that change are projects with exactly one project manager who can edit: that person becomes the manager.

## 6. Migration instructions

1. Rehearse on a Neon branch of production: `npm run db:migrate` twice.
2. Create a restore point for production.
3. Run `npm run db:migrate` on production **before** deploying the app.
4. Deploy. Attach no contracts until the old build has stopped.
5. In Settings, give sales staff the Sales role. On Demos, set the owner of each demo they should work with.

## 7. Permission changes

[PERMISSION_MATRIX.md](PERMISSION_MATRIX.md) has the full table. New: the Sales column, finance-only documents, and reopening a cancelled project (admins only). A signed-in person without demo access now gets 403 instead of 401 from the Demos list.

## 8. Files modified

<details><summary>14 new, 53 changed (documents not listed)</summary>

New:

- `app/api/admin/demos/[id]/convert/route.ts`
- `components/admin/convert-demo.tsx`
- `components/admin/project-overview-cards.tsx`
- `components/admin/signed-contract-card.tsx`
- `lib/demo-access.ts`
- `lib/demo-conversion.ts`
- `lib/project-lifecycle.ts`
- `scripts/race-conversion.ts`
- `tests/fixtures/pre-wave2-schema.ts`
- `tests/helpers/wave2.ts`
- `tests/wave2-contract.test.ts`
- `tests/wave2-conversion.test.ts`
- `tests/wave2-lifecycle.test.ts`
- `tests/wave2-migration.test.ts`

Changed:

- `app/admin/demos/page.tsx`
- `app/admin/glass.css`
- `app/api/admin/demo-folders/route.ts`
- `app/api/admin/demos/[id]/guests/route.ts`
- `app/api/admin/demos/[id]/route.ts`
- `app/api/admin/demos/route.ts`
- `app/api/admin/guests/[id]/route.ts`
- `app/api/admin/members/route.ts`
- `app/api/admin/projects/[id]/documents/[documentId]/assignments/route.ts`
- `app/api/admin/projects/[id]/documents/[documentId]/route.ts`
- `app/api/admin/projects/[id]/documents/route.ts`
- `app/api/admin/projects/[id]/finance/route.ts`
- `app/api/admin/projects/[id]/route.ts`
- `components/admin/admin-frame.tsx`
- `components/admin/dashboard-panel.tsx`
- `components/admin/demos-panel.tsx`
- `components/admin/intelligence/suggestion-card.tsx`
- `components/admin/notification-kinds.tsx`
- `components/admin/project-detail-panel.tsx`
- `components/admin/project-documents.tsx`
- `components/admin/project-finance-panel.tsx`
- `components/admin/settings-panel.tsx`
- `components/admin/views.tsx`
- `components/admin/workspace-shared.tsx`
- `i18n/client-portal.ts`
- `lib/admin-queries.ts`
- `lib/admins.ts`
- `lib/client-portal.ts`
- `lib/collaboration-schema.ts`
- `lib/collaboration.ts`
- `lib/contacts.ts`
- `lib/demo-folders.ts`
- `lib/demos-schema.ts`
- `lib/demos.ts`
- `lib/finance-schema.ts`
- `lib/finance.ts`
- `lib/intelligence/analysis.ts`
- `lib/intelligence/digest.ts`
- `lib/intelligence/executor.ts`
- `lib/intelligence/suggestions.ts`
- `lib/permissions.ts`
- `lib/project-demos.ts`
- `lib/projects-schema.ts`
- `lib/projects.ts`
- `lib/read-sql.ts`
- `lib/roles-schema.ts`
- `lib/roles.ts`
- `lib/workspace-read.ts`
- `prisma/schema.prisma`
- `scripts/dev-seed.ts`
- `tests/e2e/workspace.e2e.mjs`
- `tests/intelligence/verify.test.ts`
- `tests/projects.test.ts`

</details>

## 9. Performance findings

Page times are the same as after Wave 1 within noise. The project page makes 1 more query and the Demos page 4 more, all bounded. Admin scripts grew from 265 to 275 KB. Measured locally, not against Neon. Figures: [TEST_RESULTS.md](TEST_RESULTS.md).

## 10. Tests executed and results

All 20 acceptance tests pass; where each one lives is in [TEST_RESULTS.md](TEST_RESULTS.md). The QA tests found 4 bugs and the independent review 9 issues. The bugs are fixed, and so are the issues, except one kept on purpose (D-38) and one that is a rollback step.

The lead wrote the database, server and permission work. Separate agents built the screens, wrote the acceptance tests and did the review.

## 11. Outstanding issues

- Contract upload and download with real storage are untested.
- The AI does not suggest Review by itself yet (D-39).
- Not checked: screen readers, Safari, Firefox.
- The sales digest fix has no test of its own.
- The project page still loads all tasks at once (from Wave 1).

## 12. External configuration requirements

None new. No new environment variables.

## 13. Rollback instructions

1. Run the three statements under "Rollback" in [DATABASE_PLAN.md](DATABASE_PLAN.md) and keep the returned ids. Skipping them would show signed contracts to whole project teams.
2. Redeploy the previous build. Leave the new tables and columns in place.

The statements were tried on a local database and undone.

## 14. Readiness assessment for Wave 3

Ready to start. `project_conversion.accepted_commit` and `accepted_deployment_id` are waiting and empty, `deploymentState` is the one place to change when real deployments exist, and demo access goes through `lib/demo-access.ts`. Live deployment needs a GitHub App and Cloudflare credentials from the owner; without them Wave 3 can be built and tested only with stand-ins.
