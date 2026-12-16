# Wave 4: project plans into milestones and tasks

Branch `wave-4-project-planning`, from `main` at `c63f707`. 16 Dec 2026. Not deployed.

## 1. Summary
A project manager imports a plan (JSON, PDF, Word, Markdown, text or pasted brief), reviews and edits the proposal, and approves it. Milestones, tasks and dependencies are then created in one transaction. A later version is compared with the project and never overwrites finished or hand-edited work by itself.

| Status | What |
| --- | --- |
| **Implemented and verified** | JSON import, document reading, review, approval, revisions, dependencies, permissions, budget and cost records, recovery, templates and prompt |
| **Implemented, needs external configuration** | Plans from documents: needs the two AI switches and the Anthropic key. Never run against the real model |
| **Partially implemented** | Suggesting people: only "Project manager" is matched to a person, because skills are stored nowhere. Reordering milestones in a revision of an approved plan does not move existing ones |
| **Blocked** | Nothing. `Gameplan-Initial-Plan.json` was never supplied; see 7 |

## 2 to 5. How it works
- `lib/planning/format.ts` is the one definition of a plan; schema, template test, AI answers and the review all use it. `check.ts` holds the rules, `diff.ts` the comparison. Both are pure.
- `documents.ts` reads files (`unpdf`, `mammoth`), removes repeated headers and numbers the sections. The original file is not stored; its text is kept for "Text read from the document" and deleted 30 days after the import ends, or at once when discarded.
- `ai.ts` makes one call for the whole plan. Documents over 120,000 characters are first read in parts with the fast model, and finished parts are reused on a retry. At most one correction call. No tools are offered to the model.
- `process.ts` is the job `PROJECT_PLAN` in the existing queue. The web server starts it after answering; the worker takes over if that process stops.
- `store.ts` and `apply.ts` hold import, editing and approval. `lib/projects.ts` gained `insertMilestone` and `insertTask`, which the normal forms use too.

## 6. Database
New: `project_plan_import`, `project_plan_item`, `project_task_dependency`, and a unique index on `project_task(id, project_id)`. Existing rows are untouched. `lib/planning-schema.ts`.

## 7. Plan format
[project-planning/](../project-planning/PROJECT_PLAN_TEMPLATE.md). The supplied starting file was not in the repository or on this machine. The format follows page 6 of `Gameplan-Platform-Audit.pdf` (camelCase fields, `planKey`, `ownerRole`, `openQuestions`, date and AI rules), and the example has the two milestones, three tasks and weight 7 the brief describes. **If you find the original, import it once**; a difference in field names would be a small change in `tidy()` in `format.ts`.

## 8 to 10. Weights, dependencies, revisions
- Progress still comes only from `lib/progress.ts`. The review shows progress now and after approval.
- A dependency is information ("Waits for" in the task window). It never blocks or changes a status. The database refuses links between projects.
- Each field is compared three ways: last approved plan, project now, new plan. See [IMPORT_GUIDE](../project-planning/IMPORT_GUIDE.md), "Revise".

## 11. AI cost
Every call goes through `meteredCall` with project, person, model, tokens and cost, as `project_plan:extract`, `project_plan:generate` or `project_plan:review`. Duration is on the import (`processing_ms`). A plan reserves up to about 1 USD with Opus 5.5 while it runs and then records the real cost, so a daily budget under that refuses it.

## 12. Permissions
Every route needs edit rights on that project (`requireProjectEdit`); writes check the origin. Viewing proposals needs the same. Members, other managers, sales and signed-out visitors were refused on all seven operations. The client portal reads none of the new tables.

## 13. Files
New: `lib/planning/*`, `lib/planning-schema.ts`, `lib/contact-emails.ts`, `components/admin/plans/*`, `app/admin/plans.css`, `app/api/admin/projects/[id]/plans/**`, `docs/project-planning/*`, `scripts/{planning-docs,planning-eval,race-plan}.ts`, `tests/wave4-*.test.ts`, `tests/worker-loads.test.ts`, `tests/fixtures/planning-briefs.ts`. Changed: see `git diff --stat`.

## 14 and 15. Migration and configuration
1. Back up, then `npm run db:migrate` **before** the new version starts. Without it every project page fails, because it reads `project_task_dependency`.
2. Optional: `ANTHROPIC_PLANNING_MODEL` (else the reasoning model) and `ANTHROPIC_PLANNING_EFFORT` (default medium). JSON import needs no setting.
3. Keep the worker or the tick endpoint running.

## 16. Tests
See [TEST_RESULTS.md](TEST_RESULTS.md), "Wave 4". All 40 acceptance tests are covered by automated tests (40 by the rest of the suite). 33 and 34 were also checked in the browser.

## 17. AI evaluation
Ten invented briefs in `tests/fixtures/planning-briefs.ts`, scored by `tests/helpers/plan-eval.ts`. In `npm test` they run through the rules-based stand-in: all ten passed. **That proves the pipeline, not the quality of Claude's plans, which has not been measured.** To measure it, put a key, the models and `PLANNING_EVAL_BUDGET_USD` (at most 10) in `.env.eval.local` and run `npm run planning:eval`. It uses a throw-away database and prints coverage, invented dates, tokens, cost and time.

## 18. Performance
120 tasks: review loads in 49 ms, slowest keystroke 32 ms at phone size. 150 tasks with 149 dependencies: import, compare and approve in 0.2 s (in-process database).

## 19. Known limitations
- Scanned PDFs are refused; there is no OCR.
- The check for excluded scope compares words, so it can miss a paraphrase.
- Dependencies are edited in a plan, not on the task board.
- No independent reviewer or specialist agents were used in this wave, to save tokens. The code had self-review and tests only.

## 20. From you
Run the migration; the live AI evaluation; the original JSON, if it exists.

## 21. Rollback
Deploy the previous version; it ignores the new tables. To remove them (this deletes plan history and dependencies, not tasks), tried in a rolled-back transaction:
```sql
DROP TABLE IF EXISTS project_task_dependency;
DROP TABLE IF EXISTS project_plan_item;
DROP TABLE IF EXISTS project_plan_import;
DROP INDEX IF EXISTS project_task_id_project_uidx;
```

## 22. Ready for Wave 5
Yes. Wave 5 can add tasks through `insertTask` and the same queue. The AI classification in a plan is stored in `proposal.ai` for Wave 6.
