import { SEED_PRICES_SQL } from "@/lib/telemetry/price-list";

/**
 * Production AI monitoring (Wave 6A, lib/telemetry). Additive and repeatable; run by `npm run db:migrate`.
 *
 * The AI spend of clients' products lives here and nowhere else. Gameplan's own AI use stays in ai_usage_record, which
 * the internal budget (lib/intelligence/ai/provider.ts) adds up: the two are never mixed, so neither can use up the other.
 *
 * Money per event is in pico-units: 10^-12 of the currency, whole numbers. A rate is stored in millionths of the
 * currency per million tokens, so tokens x rate is exactly that unit and nothing is rounded on the way.
 */
export const TELEMETRY_SCHEMA = `
-- Does the client's product use AI? No row = nobody has said yet, which is not "no".
CREATE TABLE IF NOT EXISTS project_ai_config (
  project_id BIGINT PRIMARY KEY REFERENCES project(id) ON DELETE CASCADE,
  uses_ai BOOLEAN NOT NULL,
  complexity TEXT CHECK (complexity IN ('LOW','MEDIUM','HIGH','COMPLEX')),
  explanation TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','LIVE','PAUSED','ENDED')),
  monthly_budget_minor BIGINT CHECK (monthly_budget_minor > 0),
  budget_currency TEXT CHECK (budget_currency ~ '^[A-Z]{3}$'),
  monthly_token_budget BIGINT CHECK (monthly_token_budget > 0),
  timezone TEXT NOT NULL,
  retention_days INTEGER NOT NULL DEFAULT 180 CHECK (retention_days BETWEEN 60 AND 730),
  classified_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  classified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (uses_ai = (complexity IS NOT NULL)),
  CHECK ((monthly_budget_minor IS NULL) = (budget_currency IS NULL))
);

-- the only feature and intent names this project's applications may report
CREATE TABLE IF NOT EXISTS project_ai_category (
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('FEATURE','INTENT')),
  code TEXT NOT NULL CHECK (code ~ '^[a-z][a-z0-9_]{1,47}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, kind, code)
);

-- one application in one environment, wherever it is hosted. RESTRICT: usage is never deleted along with something else.
-- project and environment never change: they decide whose account past usage belongs to.
CREATE TABLE IF NOT EXISTS monitored_deployment (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('PRODUCTION','STAGING','DEVELOPMENT')),
  application_id TEXT NOT NULL CHECK (application_id ~ '^[a-z0-9][a-z0-9-]{1,59}$'),
  url TEXT,
  service_status TEXT NOT NULL DEFAULT 'PLANNED' CHECK (service_status IN ('PLANNED','RUNNING','STOPPED')),
  monitoring TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (monitoring IN ('ACTIVE','PAUSED','ENDED')),
  timezone TEXT,
  last_event_at TIMESTAMPTZ,
  last_ingested_at TIMESTAMPTZ,
  last_refused_at TIMESTAMPTZ,
  last_refusal TEXT,
  last_rotated_at TIMESTAMPTZ,
  purged_before DATE,
  created_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, environment, application_id),
  UNIQUE (id, project_id, environment)
);

-- only a digest of the key: the key itself is shown once and can't be read back
CREATE TABLE IF NOT EXISTS deployment_credential (
  id BIGSERIAL PRIMARY KEY,
  deployment_id UUID NOT NULL REFERENCES monitored_deployment(id) ON DELETE CASCADE,
  key_prefix TEXT NOT NULL UNIQUE,
  key_digest TEXT NOT NULL,
  created_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT REFERENCES "user"(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS deployment_credential_deployment_idx ON deployment_credential(deployment_id);

-- Rates: millionths of the currency per million tokens; unit_rates: millionths per use. NULL = the provider's page doesn't say.
-- Rows are never changed. The set with the newest effective_from at the time of a call applies; within it, the row with
-- the highest input_over below the size of the prompt.
CREATE TABLE IF NOT EXISTS ai_model_price (
  id BIGSERIAL PRIMARY KEY,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  billing_tier TEXT NOT NULL DEFAULT 'standard',
  input_over BIGINT NOT NULL DEFAULT 0 CHECK (input_over >= 0),
  effective_from TIMESTAMPTZ NOT NULL,
  effective_to TIMESTAMPTZ,
  currency TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  input_rate BIGINT NOT NULL CHECK (input_rate >= 0),
  output_rate BIGINT NOT NULL CHECK (output_rate >= 0),
  cache_read_rate BIGINT CHECK (cache_read_rate >= 0),
  cache_write_rate BIGINT CHECK (cache_write_rate >= 0),
  cache_write_long_rate BIGINT CHECK (cache_write_long_rate >= 0),
  unit_rates JSONB NOT NULL DEFAULT '{}'::jsonb,
  regional_percent INTEGER CHECK (regional_percent BETWEEN 0 AND 200),
  source TEXT NOT NULL,
  verified_on DATE NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, model, billing_tier, input_over, effective_from),
  CHECK (effective_to IS NULL OR effective_to > effective_from)
);

-- One row per event, and for a model call one ledger entry. Metadata only: there is no column for text.
-- day: the calendar day in the deployment's reporting time zone on which the call happened.
CREATE TABLE IF NOT EXISTS ai_usage_event (
  id BIGSERIAL PRIMARY KEY,
  deployment_id UUID NOT NULL REFERENCES monitored_deployment(id) ON DELETE RESTRICT,
  event_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('model.call','workflow.started','workflow.completed','workflow.failed','human.escalation','feature.used')),
  occurred_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  day DATE NOT NULL,
  workflow_id TEXT,
  interaction_id TEXT,
  session_digest TEXT,
  feature TEXT,
  intent TEXT,
  provider TEXT,
  model TEXT,
  model_version TEXT,
  provider_request_id TEXT,
  billing_tier TEXT,
  regional BOOLEAN,
  input_tokens BIGINT,
  output_tokens BIGINT,
  cache_read_tokens BIGINT,
  cache_write_tokens BIGINT,
  cache_write_long_tokens BIGINT,
  reasoning_tokens BIGINT,
  units JSONB,
  duration_ms INTEGER,
  outcome TEXT,
  error_category TEXT,
  retry_of TEXT,
  cost_basis TEXT CHECK (cost_basis IN ('REPORTED','ESTIMATED','PARTIAL','UNPRICED','MISSING_USAGE')),
  cost_pico BIGINT CHECK (cost_pico >= 0),
  cost_currency TEXT,
  price_id BIGINT REFERENCES ai_model_price(id) ON DELETE RESTRICT,
  price_checked_at TIMESTAMPTZ,
  UNIQUE (deployment_id, event_id),
  CHECK ((type = 'model.call') = (provider IS NOT NULL AND model IS NOT NULL AND outcome IS NOT NULL AND cost_basis IS NOT NULL)),
  CHECK ((cost_pico IS NULL) = (cost_currency IS NULL)),
  CHECK (cost_basis IS NULL OR (cost_pico IS NOT NULL) = (cost_basis IN ('REPORTED','ESTIMATED','PARTIAL')))
);
-- the same answer of a provider reported twice under different event ids is one call
CREATE UNIQUE INDEX IF NOT EXISTS ai_usage_event_answer_uidx ON ai_usage_event(deployment_id, provider, provider_request_id) WHERE provider_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ai_usage_event_day_idx ON ai_usage_event(deployment_id, day);
-- led by the interaction (its id is scrambled per deployment, so it is unique): see ACTIVITY in lib/telemetry/aggregate.ts
CREATE INDEX IF NOT EXISTS ai_usage_event_first_idx ON ai_usage_event(interaction_id, occurred_at) INCLUDE (deployment_id, day) WHERE interaction_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ai_usage_event_unpriced_idx ON ai_usage_event(provider, model, price_checked_at) WHERE cost_basis = 'UNPRICED';
CREATE INDEX IF NOT EXISTS ai_usage_event_unpriced_id_idx ON ai_usage_event(id) WHERE cost_basis = 'UNPRICED';

-- one business process, put together from its events in whatever order they arrive
CREATE TABLE IF NOT EXISTS ai_workflow (
  deployment_id UUID NOT NULL REFERENCES monitored_deployment(id) ON DELETE RESTRICT,
  workflow_id TEXT NOT NULL,
  first_at TIMESTAMPTZ NOT NULL,
  day DATE NOT NULL,
  last_at TIMESTAMPTZ NOT NULL,
  feature TEXT,
  intent TEXT,
  state TEXT NOT NULL DEFAULT 'OPEN' CHECK (state IN ('OPEN','COMPLETED','FAILED')),
  ended_at TIMESTAMPTZ,
  error_category TEXT,
  handed_off BOOLEAN NOT NULL DEFAULT false,
  -- the day it was counted on before an earlier event arrived: that day must be added up again
  moved_from DATE,
  PRIMARY KEY (deployment_id, workflow_id)
);
CREATE INDEX IF NOT EXISTS ai_workflow_day_idx ON ai_workflow(deployment_id, day);

-- days whose totals must be made again. Only ever added to by arriving events, so they never wait for the worker.
CREATE TABLE IF NOT EXISTS ai_usage_pending (
  id BIGSERIAL PRIMARY KEY,
  deployment_id UUID NOT NULL REFERENCES monitored_deployment(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  marked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_pending_deployment_idx ON ai_usage_pending(deployment_id, day);

-- Daily totals of model calls; every column can be added up over any of the keys. '' = none. Kept after the events are gone.
CREATE TABLE IF NOT EXISTS ai_usage_daily (
  deployment_id UUID NOT NULL,
  project_id BIGINT NOT NULL,
  environment TEXT NOT NULL,
  day DATE NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  feature TEXT NOT NULL,
  intent TEXT NOT NULL,
  currency TEXT NOT NULL,
  calls BIGINT NOT NULL,
  succeeded BIGINT NOT NULL,
  failed BIGINT NOT NULL,
  retries BIGINT NOT NULL,
  input_tokens BIGINT NOT NULL,
  output_tokens BIGINT NOT NULL,
  cache_read_tokens BIGINT NOT NULL,
  cache_write_tokens BIGINT NOT NULL,
  reasoning_tokens BIGINT NOT NULL,
  cost_pico NUMERIC(38,0) NOT NULL,
  reported_pico NUMERIC(38,0) NOT NULL,
  partial_calls BIGINT NOT NULL,
  unpriced_calls BIGINT NOT NULL,
  missing_usage_calls BIGINT NOT NULL,
  duration_calls BIGINT NOT NULL,
  duration_ms_sum BIGINT NOT NULL,
  duration_ms_max INTEGER NOT NULL,
  PRIMARY KEY (deployment_id, day, provider, model, feature, intent, currency),
  FOREIGN KEY (deployment_id, project_id, environment) REFERENCES monitored_deployment(id, project_id, environment) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS ai_usage_daily_project_idx ON ai_usage_daily(project_id, environment, day);
CREATE INDEX IF NOT EXISTS ai_usage_daily_day_idx ON ai_usage_daily(environment, day);

-- Daily totals of what people did. Apart from the calls: one interaction can use five models and is still one.
CREATE TABLE IF NOT EXISTS ai_activity_daily (
  deployment_id UUID NOT NULL,
  project_id BIGINT NOT NULL,
  environment TEXT NOT NULL,
  day DATE NOT NULL,
  feature TEXT NOT NULL,
  intent TEXT NOT NULL,
  interactions BIGINT NOT NULL DEFAULT 0,
  workflows BIGINT NOT NULL DEFAULT 0,
  workflows_completed BIGINT NOT NULL DEFAULT 0,
  workflows_failed BIGINT NOT NULL DEFAULT 0,
  workflows_handed_off BIGINT NOT NULL DEFAULT 0,
  escalations BIGINT NOT NULL DEFAULT 0,
  feature_uses BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (deployment_id, day, feature, intent),
  FOREIGN KEY (deployment_id, project_id, environment) REFERENCES monitored_deployment(id, project_id, environment) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS ai_activity_daily_project_idx ON ai_activity_daily(project_id, environment, day);

-- what a provider really charged for a month, next to what was calculated. Events are never changed by it.
CREATE TABLE IF NOT EXISTS ai_cost_reconciliation (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE RESTRICT,
  environment TEXT NOT NULL CHECK (environment IN ('PRODUCTION','STAGING','DEVELOPMENT')),
  provider TEXT NOT NULL,
  month DATE NOT NULL CHECK (extract(day FROM month) = 1),
  currency TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  invoiced_minor BIGINT NOT NULL CHECK (invoiced_minor >= 0),
  calculated_pico NUMERIC(38,0) NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_cost_reconciliation_idx ON ai_cost_reconciliation(project_id, month);

/* ───────────── Wave 6B: what the Production Intelligence screens need ───────────── */

-- calls whose provider didn't say how many tokens they used, and calls that ran out of time
ALTER TABLE ai_usage_daily ADD COLUMN IF NOT EXISTS no_token_calls BIGINT NOT NULL DEFAULT 0;
ALTER TABLE ai_usage_daily ADD COLUMN IF NOT EXISTS timeouts BIGINT NOT NULL DEFAULT 0;
-- Wave 6C. Averages divide like by like: calls with complete token counts and their tokens, and calls with a known cost
ALTER TABLE ai_usage_daily ADD COLUMN IF NOT EXISTS counted_calls BIGINT NOT NULL DEFAULT 0;
ALTER TABLE ai_usage_daily ADD COLUMN IF NOT EXISTS counted_tokens BIGINT NOT NULL DEFAULT 0;
ALTER TABLE ai_usage_daily ADD COLUMN IF NOT EXISTS priced_calls BIGINT NOT NULL DEFAULT 0;
-- days that were added up before these columns existed are added up again, as long as their events are there
INSERT INTO ai_usage_pending(deployment_id, day)
  SELECT u.deployment_id, u.day FROM ai_usage_daily u JOIN monitored_deployment d ON d.id=u.deployment_id WHERE u.day >= COALESCE(d.purged_before, '-infinity'::date)
  GROUP BY 1,2 HAVING sum(u.calls) > sum(u.failed) + sum(u.missing_usage_calls) AND sum(u.counted_calls + u.priced_calls) = 0
    AND EXISTS (SELECT 1 FROM ai_usage_event e WHERE e.deployment_id=u.deployment_id AND e.day=u.day)
    AND NOT EXISTS (SELECT 1 FROM ai_usage_pending p WHERE p.deployment_id=u.deployment_id AND p.day=u.day);
-- NOT_BILLED: refused before any work was done
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='ai_usage_event'::regclass AND conname='ai_usage_event_cost_basis_check' AND pg_get_constraintdef(oid) LIKE '%NOT_BILLED%') THEN
    ALTER TABLE ai_usage_event DROP CONSTRAINT IF EXISTS ai_usage_event_cost_basis_check;
    ALTER TABLE ai_usage_event ADD CONSTRAINT ai_usage_event_cost_basis_check CHECK (cost_basis IN ('REPORTED','ESTIMATED','PARTIAL','UNPRICED','NOT_BILLED','MISSING_USAGE'));
  END IF;
END $$;
-- replaced by ai_call_detail_daily, whose steps are fine enough for a median
ALTER TABLE ai_usage_daily DROP COLUMN IF EXISTS duration_buckets;

-- How long answers took (value = step of lib/telemetry/metrics.ts) and why calls failed (value = error category), per day.
CREATE TABLE IF NOT EXISTS ai_call_detail_daily (
  deployment_id UUID NOT NULL,
  project_id BIGINT NOT NULL,
  environment TEXT NOT NULL,
  day DATE NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('LATENCY','ERROR')),
  value TEXT NOT NULL,
  calls BIGINT NOT NULL,
  PRIMARY KEY (deployment_id, day, provider, model, kind, value),
  FOREIGN KEY (deployment_id, project_id, environment) REFERENCES monitored_deployment(id, project_id, environment) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS ai_call_detail_daily_project_idx ON ai_call_detail_daily(project_id, environment, day);

-- Which scrambled sessions were active on a day, and with which feature. Deleted together with the events.
CREATE TABLE IF NOT EXISTS ai_session_day (
  deployment_id UUID NOT NULL REFERENCES monitored_deployment(id) ON DELETE RESTRICT,
  day DATE NOT NULL,
  session_digest TEXT NOT NULL,
  feature TEXT NOT NULL,
  PRIMARY KEY (deployment_id, day, session_digest, feature)
);

-- percentages of the budget at which people are warned; reaching and exceeding it always warns
ALTER TABLE project_ai_config ADD COLUMN IF NOT EXISTS warn_percent INTEGER NOT NULL DEFAULT 75 CHECK (warn_percent BETWEEN 1 AND 98);
ALTER TABLE project_ai_config ADD COLUMN IF NOT EXISTS high_percent INTEGER NOT NULL DEFAULT 90 CHECK (high_percent BETWEEN 2 AND 99);
ALTER TABLE project_ai_config ADD COLUMN IF NOT EXISTS alerts_checked_at TIMESTAMPTZ;
-- calls that the calculated amount leaves out or counts only in part, when an invoice was recorded
ALTER TABLE ai_cost_reconciliation ADD COLUMN IF NOT EXISTS incomplete_calls BIGINT NOT NULL DEFAULT 0;

-- One row per warning that was given, so nobody gets it twice. period: the month, or for silence the moment of the last data.
CREATE TABLE IF NOT EXISTS ai_alert (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('BUDGET','TOKENS','FORECAST','UNPRICED','STALE')),
  subject TEXT NOT NULL DEFAULT '',
  period TEXT NOT NULL,
  level TEXT NOT NULL,
  percent NUMERIC(30,1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- the budget was raised afterwards: crossing the new one warns again
  cleared_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_alert_once_uidx ON ai_alert(project_id, kind, subject, period, level) WHERE cleared_at IS NULL;
CREATE INDEX IF NOT EXISTS ai_alert_recent_idx ON ai_alert(project_id, created_at DESC);

${SEED_PRICES_SQL}
`;
