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
  -- the signed contract: a pointer to the stored document, and the day it was signed
  -- (signed_at, despite its name, is the first due date of the payment schedule)
  ALTER TABLE project_contract ADD COLUMN IF NOT EXISTS document_id BIGINT REFERENCES project_document(id) ON DELETE SET NULL;
  ALTER TABLE project_contract ADD COLUMN IF NOT EXISTS signature_date DATE;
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
