/**
 * Project plan imports (Wave 4). Additive and repeatable, applied by `npm run db:migrate`.
 *  - project_plan_import: one uploaded plan, its proposal and what became of it. Nothing here touches live work until approval.
 *  - project_plan_item: which milestone or task a plan's item became, and the values the plan last gave it (the base for revisions).
 *  - project_task_dependency: "this task waits for that one". The composite keys keep both ends in the same project.
 */
export const PLANNING_SCHEMA = `
CREATE TABLE IF NOT EXISTS project_plan_import (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  plan_key TEXT NOT NULL,
  revision INTEGER,
  status TEXT NOT NULL CHECK (status IN ('PROCESSING','READY','APPLIED','FAILED','CANCELLED')),
  stage TEXT,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('JSON','DOCUMENT','TEXT')),
  source_name TEXT NOT NULL,
  source_digest TEXT NOT NULL,
  source_text TEXT,
  extracts JSONB NOT NULL DEFAULT '{}'::jsonb,
  original JSONB,
  proposal JSONB,
  review JSONB NOT NULL DEFAULT '{}'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  error TEXT,
  processing_ms INTEGER,
  result JSONB,
  created_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  approved_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  applied_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_plan_import_project_idx ON project_plan_import(project_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS project_plan_import_open_uidx ON project_plan_import(project_id, plan_key, source_digest) WHERE status IN ('PROCESSING','READY','FAILED');
CREATE UNIQUE INDEX IF NOT EXISTS project_plan_import_revision_uidx ON project_plan_import(project_id, plan_key, revision) WHERE status = 'APPLIED';
CREATE TABLE IF NOT EXISTS project_plan_item (
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  plan_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('MILESTONE','TASK')),
  item_key TEXT NOT NULL,
  milestone_id BIGINT REFERENCES project_milestone(id) ON DELETE SET NULL,
  task_id BIGINT REFERENCES project_task(id) ON DELETE SET NULL,
  import_id BIGINT NOT NULL REFERENCES project_plan_import(id) ON DELETE CASCADE,
  base JSONB NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, plan_key, kind, item_key)
);
CREATE INDEX IF NOT EXISTS project_plan_item_task_idx ON project_plan_item(task_id);
CREATE INDEX IF NOT EXISTS project_plan_item_milestone_idx ON project_plan_item(milestone_id);
CREATE INDEX IF NOT EXISTS project_plan_item_import_idx ON project_plan_item(import_id);
CREATE UNIQUE INDEX IF NOT EXISTS project_task_id_project_uidx ON project_task(id, project_id);
CREATE TABLE IF NOT EXISTS project_task_dependency (
  project_id BIGINT NOT NULL,
  task_id BIGINT NOT NULL,
  depends_on_id BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, depends_on_id),
  CHECK (task_id <> depends_on_id),
  FOREIGN KEY (task_id, project_id) REFERENCES project_task(id, project_id) ON DELETE CASCADE,
  FOREIGN KEY (depends_on_id, project_id) REFERENCES project_task(id, project_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS project_task_dependency_project_idx ON project_task_dependency(project_id);
CREATE INDEX IF NOT EXISTS project_task_dependency_on_idx ON project_task_dependency(depends_on_id);
`;
