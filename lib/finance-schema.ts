/** Additive finance schema. Run after the project schema, never via credential seeding. */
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
`;
