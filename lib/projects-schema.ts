/** Additive schema used by db:migrate. Never resets existing data. */
export const PROJECT_SCHEMA = `
CREATE TABLE IF NOT EXISTS project (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'folder',
  client_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','ACTIVE','ON_HOLD','COMPLETED','CANCELLED')),
  priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH')),
  start_date DATE,
  due_date DATE,
  completed_at TIMESTAMPTZ,
  staging_url TEXT,
  production_url TEXT,
  created_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  archived BOOLEAN NOT NULL DEFAULT false
);
ALTER TABLE project ADD COLUMN IF NOT EXISTS icon TEXT NOT NULL DEFAULT 'folder';
CREATE INDEX IF NOT EXISTS project_status_due_idx ON project(status,due_date) WHERE archived = false;
CREATE INDEX IF NOT EXISTS project_client_idx ON project(lower(client_name));
CREATE TABLE IF NOT EXISTS project_member (
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  can_view_finance BOOLEAN NOT NULL DEFAULT false,
  can_edit BOOLEAN NOT NULL DEFAULT false,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id,user_id)
);
CREATE INDEX IF NOT EXISTS project_member_user_idx ON project_member(user_id,project_id);
CREATE TABLE IF NOT EXISTS project_milestone (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  due_date DATE,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_milestone_project_due_idx ON project_milestone(project_id,due_date);
CREATE TABLE IF NOT EXISTS project_task (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  milestone_id BIGINT REFERENCES project_milestone(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  assignee_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'TODO' CHECK (status IN ('TODO','IN_PROGRESS','BLOCKED','DONE')),
  priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH')),
  due_at TIMESTAMPTZ,
  weight INTEGER NOT NULL DEFAULT 1 CHECK (weight > 0),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_task_project_status_idx ON project_task(project_id,status);
CREATE INDEX IF NOT EXISTS project_task_assignee_due_idx ON project_task(assignee_id,due_at);
CREATE INDEX IF NOT EXISTS project_task_milestone_idx ON project_task(milestone_id);
CREATE TABLE IF NOT EXISTS project_activity (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_activity_project_date_idx ON project_activity(project_id,created_at DESC);
-- the dashboard reads the newest activity of all projects
CREATE INDEX IF NOT EXISTS project_activity_recent_idx ON project_activity(created_at DESC,id DESC);
-- folders group projects on the Projects page; deleting a folder leaves its projects unfiled
CREATE TABLE IF NOT EXISTS project_folder (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  created_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS project_folder_name_idx ON project_folder(lower(name));
-- a folder's colour as a hue (0-359); NULL = the automatic colour for its id
ALTER TABLE project_folder ADD COLUMN IF NOT EXISTS hue SMALLINT CHECK (hue BETWEEN 0 AND 359);
ALTER TABLE project ADD COLUMN IF NOT EXISTS folder_id BIGINT REFERENCES project_folder(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS project_folder_id_idx ON project(folder_id) WHERE archived = false;

-- delivery status gains REVIEW; the check is only ever widened, and only when it does not know the value yet
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='project'::regclass AND conname='project_status_check' AND pg_get_constraintdef(oid) LIKE '%REVIEW%') THEN
    ALTER TABLE project DROP CONSTRAINT IF EXISTS project_status_check;
    ALTER TABLE project ADD CONSTRAINT project_status_check CHECK (status IN ('PLANNED','ACTIVE','REVIEW','ON_HOLD','COMPLETED','CANCELLED'));
  END IF;
END $$;
-- ongoing service (hosting, maintenance) after or during delivery; says nothing about money
ALTER TABLE project ADD COLUMN IF NOT EXISTS service_status TEXT NOT NULL DEFAULT 'NONE' CHECK (service_status IN ('NONE','ACTIVE','ENDED'));
-- the one accountable manager. Filled once, as the column is created, where there is exactly one candidate
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='project'::regclass AND attname='manager_id' AND NOT attisdropped) THEN
    ALTER TABLE project ADD COLUMN manager_id TEXT REFERENCES "user"(id) ON DELETE SET NULL;
    UPDATE project p SET manager_id=c.user_id FROM (
      SELECT m.project_id, min(m.user_id) AS user_id FROM project_member m
        JOIN app_user_role r ON r.user_id=m.user_id AND r.role='PROJECT_MANAGER' AND r.disabled_at IS NULL
       WHERE m.can_edit GROUP BY m.project_id HAVING count(*)=1) c
     WHERE c.project_id=p.id;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS project_manager_idx ON project(manager_id) WHERE manager_id IS NOT NULL;
`;
