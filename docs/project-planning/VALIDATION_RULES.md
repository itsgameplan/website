# Validation rules

**Refused at upload** (nothing is stored): invalid JSON, another `schemaVersion`, unknown fields, missing titles or keys, a weight that is not a whole number from 1 to 1000, a priority other than LOW, NORMAL or HIGH, a date that does not exist or a time without its offset, more than 60 milestones or 500 tasks.

**Errors that block approval** (can be fixed in the review): two items with the same key, a milestone or dependency that is not in the plan, a task that depends on itself, a circle of dependencies, a description with its acceptance criteria over 3,000 characters (2,000 for a milestone), no tasks.

**Things to check** (do not block): a vague title, no acceptance criteria, two tasks with the same title, an assumption, a task that may be out of scope, a task due after its milestone or before a task it waits for, a task without a milestone, a milestone without tasks, a deliverable without tasks.

**Documents**: PDF, .docx, .md or .txt; at most 10 MB, 200 pages and 400,000 characters. Scans without selectable text, password-protected files, damaged files and texts that are too short are refused with the reason.

**Plans made by the AI** go through the same rules. In addition, a deadline the document does not state is removed and becomes an open question, and references to sections that do not exist are removed.
