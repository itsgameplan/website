/** The workspace tables exactly as they were before Wave 2 (commit 416d1a8), frozen here so the upgrade test starts from a real old database. Never edit. */
export const ROLE_SCHEMA = `
CREATE TABLE IF NOT EXISTS app_user_role (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'PROJECT_MANAGER', 'MEMBER', 'FINANCE')),
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_user_role_active_role_idx ON app_user_role (role) WHERE disabled_at IS NULL;
`;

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
`;

export const COLLABORATION_SCHEMA = `
CREATE TABLE IF NOT EXISTS project_comment (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  parent_id BIGINT REFERENCES project_comment(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  edited_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_comment_project_date ON project_comment(project_id, created_at DESC);
-- false = team only (never shown in the client portal): notes Project Intelligence writes from emails
ALTER TABLE project_comment ADD COLUMN IF NOT EXISTS client_visible BOOLEAN NOT NULL DEFAULT true;
UPDATE project_comment SET client_visible=false WHERE client_visible AND body LIKE '[% \u00b7 from email, approved by %';
CREATE INDEX IF NOT EXISTS project_comment_project_page ON project_comment(project_id, created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS project_comment_mention (
  comment_id BIGINT NOT NULL REFERENCES project_comment(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  PRIMARY KEY (comment_id, user_id)
);
CREATE TABLE IF NOT EXISTS project_document (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  uploaded_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size BIGINT NOT NULL CHECK (byte_size > 0 AND byte_size <= 20971520),
  object_key TEXT NOT NULL UNIQUE,
  description TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_document_project_date ON project_document(project_id, created_at DESC);
CREATE TABLE IF NOT EXISTS comment_attachment (
  comment_id BIGINT NOT NULL REFERENCES project_comment(id) ON DELETE CASCADE,
  document_id BIGINT NOT NULL REFERENCES project_document(id) ON DELETE CASCADE,
  PRIMARY KEY (comment_id, document_id)
);
CREATE TABLE IF NOT EXISTS document_assignment (
  document_id BIGINT NOT NULL REFERENCES project_document(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  assigned_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  PRIMARY KEY (document_id, user_id)
);
CREATE INDEX IF NOT EXISTS document_assignment_user_due ON document_assignment(user_id, due_at) WHERE acknowledged_at IS NULL;
CREATE TABLE IF NOT EXISTS project_notification (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  project_id BIGINT REFERENCES project(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  href TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_notification_unread ON project_notification(user_id, created_at DESC) WHERE read_at IS NULL;
`;

/**
 * Additive finance schema. Run after the project schema, never via credential seeding.
 *
 * v2 (simple model): a project has a contract (paid upfront or in N monthly instalments, with the amount
 * collected so far) and/or a subscription (expected monthly income). The older fee / charge / payment tables
 * are kept untouched for history; the first run of v2 carries their totals over (collected, monthly income,
 * instalment count) once, for contracts whose collected_minor is still NULL.
 */
export const FINANCE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS project_contract (
    project_id BIGINT PRIMARY KEY REFERENCES project(id) ON DELETE RESTRICT,
    value_minor BIGINT NOT NULL DEFAULT 0 CHECK (value_minor >= 0),
    currency CHAR(3) NOT NULL DEFAULT 'EGP' CHECK (currency ~ '^[A-Z]{3}$'),
    signed_at DATE,
    notes TEXT,
    updated_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS project_fee (
    id BIGSERIAL PRIMARY KEY,
    project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE RESTRICT,
    type TEXT NOT NULL CHECK (type IN ('DEVELOPMENT','MONTHLY_RECURRING','BONUS','CANCELLATION','ADDITIONAL')),
    label TEXT NOT NULL,
    amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
    currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    state TEXT NOT NULL CHECK (state IN ('PLANNED','ACTIVE','TRIGGERED','WAIVED','CANCELLED')),
    effective_at DATE,
    due_at DATE,
    created_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS project_fee_project_idx ON project_fee(project_id, type, state);
  CREATE TABLE IF NOT EXISTS project_charge (
    id BIGSERIAL PRIMARY KEY,
    project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE RESTRICT,
    fee_id BIGINT REFERENCES project_fee(id) ON DELETE RESTRICT,
    label TEXT NOT NULL,
    amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
    currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    billing_period DATE,
    due_at DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'DUE' CHECK (status IN ('DRAFT','DUE','PARTIALLY_PAID','PAID','VOID')),
    created_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(fee_id, billing_period)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS project_charge_one_time_idx ON project_charge(fee_id) WHERE fee_id IS NOT NULL AND billing_period IS NULL;
  CREATE INDEX IF NOT EXISTS project_charge_due_idx ON project_charge(project_id, due_at, status);
  CREATE TABLE IF NOT EXISTS project_payment (
    id BIGSERIAL PRIMARY KEY,
    charge_id BIGINT NOT NULL REFERENCES project_charge(id) ON DELETE RESTRICT,
    amount_minor BIGINT NOT NULL CHECK (amount_minor <> 0),
    paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    method TEXT,
    reference TEXT,
    reversal_of BIGINT UNIQUE REFERENCES project_payment(id) ON DELETE RESTRICT,
    recorded_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS project_payment_charge_idx ON project_payment(charge_id, paid_at);
  CREATE TABLE IF NOT EXISTS project_financial_summary (
    project_id BIGINT PRIMARY KEY REFERENCES project(id) ON DELETE RESTRICT,
    currency CHAR(3) NOT NULL,
    contract_minor BIGINT NOT NULL DEFAULT 0,
    development_minor BIGINT NOT NULL DEFAULT 0,
    bonus_minor BIGINT NOT NULL DEFAULT 0,
    additional_minor BIGINT NOT NULL DEFAULT 0,
    cancellation_minor BIGINT NOT NULL DEFAULT 0,
    mrr_minor BIGINT NOT NULL DEFAULT 0,
    due_minor BIGINT NOT NULL DEFAULT 0,
    collected_minor BIGINT NOT NULL DEFAULT 0,
    outstanding_minor BIGINT NOT NULL DEFAULT 0,
    calculated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS project_financial_summary_currency_idx ON project_financial_summary(currency);
  INSERT INTO project_financial_summary(project_id,currency)
  SELECT id,'EGP' FROM project ON CONFLICT(project_id) DO NOTHING;

  -- v2: simple contracts and subscriptions
  ALTER TABLE project_contract ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'UPFRONT';
  ALTER TABLE project_contract ADD COLUMN IF NOT EXISTS instalments INT NOT NULL DEFAULT 1;
  ALTER TABLE project_contract ADD COLUMN IF NOT EXISTS collected_minor BIGINT;
  ALTER TABLE project_contract ADD COLUMN IF NOT EXISTS monthly_minor BIGINT NOT NULL DEFAULT 0;
  ALTER TABLE project_contract ADD COLUMN IF NOT EXISTS subscription_start DATE;
  DO $$ BEGIN
    ALTER TABLE project_contract ADD CONSTRAINT project_contract_plan_chk CHECK (plan IN ('UPFRONT','INSTALMENTS'));
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN
    ALTER TABLE project_contract ADD CONSTRAINT project_contract_instalments_chk CHECK (instalments BETWEEN 1 AND 120);
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN
    ALTER TABLE project_contract ADD CONSTRAINT project_contract_amounts_chk CHECK (COALESCE(collected_minor,0) >= 0 AND monthly_minor >= 0);
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  ALTER TABLE project_financial_summary ADD COLUMN IF NOT EXISTS overdue_minor BIGINT NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS project_collection_event (
    id BIGSERIAL PRIMARY KEY,
    project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    delta_minor BIGINT NOT NULL CHECK (delta_minor <> 0),
    recorded_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS project_collection_event_project_idx ON project_collection_event(project_id, created_at);

  -- one-time carry-over from fees / charges / payments (only contracts not yet on v2)
  INSERT INTO project_contract(project_id, value_minor, currency)
  SELECT DISTINCT ON (t.project_id) t.project_id, 0, t.currency
  FROM (SELECT project_id, currency FROM project_fee UNION ALL SELECT project_id, currency FROM project_charge) t
  ORDER BY t.project_id
  ON CONFLICT(project_id) DO NOTHING;
  INSERT INTO project_collection_event(project_id, currency, delta_minor, recorded_by, created_at)
  SELECT ch.project_id, ch.currency, p.amount_minor, p.recorded_by, p.paid_at
  FROM project_payment p JOIN project_charge ch ON ch.id = p.charge_id
  JOIN project_contract c ON c.project_id = ch.project_id AND c.collected_minor IS NULL;
  WITH one_time AS (
    SELECT ch.project_id, count(*) AS n, min(ch.due_at) AS first_due, sum(ch.amount_minor) AS total
    FROM project_charge ch LEFT JOIN project_fee f ON f.id = ch.fee_id
    WHERE ch.status NOT IN ('DRAFT','VOID') AND (f.type IS NULL OR f.type <> 'MONTHLY_RECURRING')
    GROUP BY ch.project_id
  ), paid AS (
    SELECT ch.project_id, sum(p.amount_minor) AS total FROM project_payment p JOIN project_charge ch ON ch.id = p.charge_id GROUP BY ch.project_id
  ), monthly AS (
    SELECT project_id, sum(amount_minor) AS total, min(effective_at) AS starts
    FROM project_fee WHERE type = 'MONTHLY_RECURRING' AND state = 'ACTIVE' GROUP BY project_id
  )
  UPDATE project_contract c SET
    value_minor = CASE WHEN c.value_minor = 0 THEN COALESCE(o.total, 0) ELSE c.value_minor END,
    plan = CASE WHEN COALESCE(o.n, 0) > 1 THEN 'INSTALMENTS' ELSE 'UPFRONT' END,
    instalments = LEAST(120, GREATEST(1, COALESCE(o.n, 1)::int)),
    signed_at = COALESCE(c.signed_at, o.first_due),
    collected_minor = GREATEST(0, COALESCE(pd.total, 0)),
    monthly_minor = COALESCE(m.total, 0),
    subscription_start = m.starts
  FROM project_contract c2
  LEFT JOIN one_time o ON o.project_id = c2.project_id
  LEFT JOIN paid pd ON pd.project_id = c2.project_id
  LEFT JOIN monthly m ON m.project_id = c2.project_id
  WHERE c2.project_id = c.project_id AND c.collected_minor IS NULL;
  -- summaries are rebuilt from the v2 columns on next read
  UPDATE project_financial_summary SET calculated_at = '2000-01-01';
`;

/** Tables for demos and their guests (kept apart from lib/demos so db-setup needs no storage SDK). */
/** Idempotent: safe to run on every `npm run db:setup`, and run again by `npm run db:migrate` for later additions. */
export const DEMOS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS demo (
    id           BIGSERIAL PRIMARY KEY,
    title        TEXT NOT NULL,
    url          TEXT NOT NULL,
    description  TEXT,
    image_key    TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS demo_guest (
    id             BIGSERIAL PRIMARY KEY,
    demo_id        BIGINT NOT NULL REFERENCES demo(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    email          TEXT NOT NULL,
    password_hash  TEXT NOT NULL,
    starts_at      TIMESTAMPTZ NOT NULL,
    ends_at        TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (demo_id, email)
  );
  CREATE INDEX IF NOT EXISTS demo_guest_email_idx ON demo_guest (lower(email));
  -- folders on the Demos page: a demo is in one folder at most; deleting a folder keeps its demos
  CREATE TABLE IF NOT EXISTS demo_folder (
    id          BIGSERIAL PRIMARY KEY,
    name        TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS demo_folder_name_idx ON demo_folder (lower(name));
  -- a folder's colour as a hue (0-359); NULL = the automatic colour for its id
  ALTER TABLE demo_folder ADD COLUMN IF NOT EXISTS hue SMALLINT CHECK (hue BETWEEN 0 AND 359);
  ALTER TABLE demo ADD COLUMN IF NOT EXISTS folder_id BIGINT REFERENCES demo_folder(id) ON DELETE SET NULL;
  CREATE INDEX IF NOT EXISTS demo_folder_id_idx ON demo (folder_id);
`;

/** Demos linked to projects (lib/project-demos.ts). Needs both the project and the demo tables, so only db:migrate runs it. */
export const PROJECT_DEMO_SCHEMA = `
  -- one row per link: a single demo, or a whole demo folder
  CREATE TABLE IF NOT EXISTS project_demo_link (
    id          BIGSERIAL PRIMARY KEY,
    project_id  BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    demo_id     BIGINT REFERENCES demo(id) ON DELETE CASCADE,
    folder_id   BIGINT REFERENCES demo_folder(id) ON DELETE CASCADE,
    created_by  TEXT REFERENCES "user"(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(demo_id, folder_id) = 1),
    UNIQUE (project_id, demo_id),
    UNIQUE (project_id, folder_id)
  );
  CREATE INDEX IF NOT EXISTS project_demo_link_demo_idx ON project_demo_link (demo_id);
  CREATE INDEX IF NOT EXISTS project_demo_link_folder_idx ON project_demo_link (folder_id);
`;


