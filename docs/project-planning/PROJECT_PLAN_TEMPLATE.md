# Project plan format 1.0

Start from [PROJECT_PLAN_TEMPLATE.json](PROJECT_PLAN_TEMPLATE.json); [PROJECT_PLAN_EXAMPLE.json](PROJECT_PLAN_EXAMPLE.json) is a finished one. The machine-readable schema is [PROJECT_PLAN_SCHEMA.json](PROJECT_PLAN_SCHEMA.json), generated from `lib/planning/format.ts` by `npm run planning:docs`.

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Always `"1.0"` |
| `planKey` | Names this plan inside its project. Keep it the same in later versions |
| `revision` | 1, then 2, 3… Gameplan also counts approved revisions itself |
| `project` | `title`, `objective` |
| `sources` | Sections of the source document: `key`, `title`. Items point at them with `sourceRefs` |
| `scope` | `approved` and `excluded`, as lists of text |
| `deliverables` | `key`, `title`, `taskKeys`, `sourceRefs` |
| `milestones` | `key`, `title`, `description`, `objective`, `dueDate`, `acceptanceCriteria`, `sourceRefs`. Their order is the order in the list |
| `tasks` | `key`, `milestoneKey`, `title`, `description`, `priority`, `weight`, `ownerRole`, `dueAt`, `dependsOn`, `acceptanceCriteria`, `sourceRefs`, `basis` |
| `openQuestions` | `question`, `relatesTo` (keys) |
| `conflicts` | Contradictions in the source: `description`, `relatesTo` |
| `ai` | AI inside the client's product: `enabled`, `complexity`, `reason`, `budgets`, `intents`. Stored only; it switches nothing on |

Required: `schemaVersion`, `planKey`, `project.title`, `milestones`, `tasks`, and a `key` and `title` on each item. Everything else has a default.

Also accepted: `id` instead of `key`, tasks nested in their milestone under `tasks`, and open questions as plain text.
