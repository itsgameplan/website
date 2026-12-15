/**
 * Additive schema for GamePlan Project Intelligence (Gmail integration + AI suggestions).
 * Run by `npm run db:migrate` after the project, collaboration and finance schemas.
 * Never drops or rewrites existing data; every statement is IF NOT EXISTS.
 *
 * Ownership model (see docs/project-intelligence/SECURITY_MODEL.md):
 *  - every mailbox row hangs off email_connection.user_id (the member who connected it);
 *  - mail becomes visible to anyone else only through a CONFIRMED + shared project_email_link;
 *  - AI output (analysis, suggestions) is scoped to a project and re-checked against the
 *    existing role/membership model at read, approval and execution time.
 */
export const INTELLIGENCE_SCHEMA = `
CREATE TABLE IF NOT EXISTS email_connection (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'GMAIL' CHECK (provider IN ('GMAIL')),
  google_subject TEXT,
  email_address TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','NEEDS_RECONNECT','REVOKED','DISCONNECTED','ERROR')),
  granted_scopes TEXT[] NOT NULL DEFAULT '{}',
  refresh_token_ciphertext TEXT,
  access_token_ciphertext TEXT,
  access_token_expires_at TIMESTAMPTZ,
  token_key_version INTEGER,
  last_error TEXT,
  last_error_at TIMESTAMPTZ,
  connected_at TIMESTAMPTZ,
  disconnected_at TIMESTAMPTZ,
  last_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider)
);
CREATE INDEX IF NOT EXISTS email_connection_address_idx ON email_connection(lower(email_address)) WHERE status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS email_oauth_state (
  state_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  code_verifier_ciphertext TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS email_oauth_state_expiry_idx ON email_oauth_state(expires_at);

CREATE TABLE IF NOT EXISTS email_sync_preference (
  connection_id BIGINT PRIMARY KEY REFERENCES email_connection(id) ON DELETE CASCADE,
  label_ids TEXT[] NOT NULL DEFAULT '{}',
  approved_addresses TEXT[] NOT NULL DEFAULT '{}',
  approved_domains TEXT[] NOT NULL DEFAULT '{}',
  selected_thread_ids TEXT[] NOT NULL DEFAULT '{}',
  excluded_addresses TEXT[] NOT NULL DEFAULT '{}',
  excluded_domains TEXT[] NOT NULL DEFAULT '{}',
  excluded_label_ids TEXT[] NOT NULL DEFAULT '{}',
  history_start_date DATE NOT NULL DEFAULT (CURRENT_DATE - 30),
  include_incoming BOOLEAN NOT NULL DEFAULT true,
  include_outgoing BOOLEAN NOT NULL DEFAULT true,
  allow_project_sharing BOOLEAN NOT NULL DEFAULT false,
  allow_ai_processing BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS email_sync_state (
  connection_id BIGINT PRIMARY KEY REFERENCES email_connection(id) ON DELETE CASCADE,
  history_id TEXT,
  watch_expiration TIMESTAMPTZ,
  backfill_status TEXT NOT NULL DEFAULT 'IDLE' CHECK (backfill_status IN ('IDLE','RUNNING','CANCEL_REQUESTED','CANCELLED','COMPLETED','FAILED')),
  backfill_page_token TEXT,
  backfill_scanned INTEGER NOT NULL DEFAULT 0,
  backfill_imported INTEGER NOT NULL DEFAULT 0,
  backfill_started_at TIMESTAMPTZ,
  backfill_finished_at TIMESTAMPTZ,
  last_incremental_at TIMESTAMPTZ,
  last_reconcile_at TIMESTAMPTZ,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS email_thread (
  id BIGSERIAL PRIMARY KEY,
  connection_id BIGINT NOT NULL REFERENCES email_connection(id) ON DELETE CASCADE,
  gmail_thread_id TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  participants TEXT[] NOT NULL DEFAULT '{}',
  message_count INTEGER NOT NULL DEFAULT 0,
  last_message_at TIMESTAMPTZ,
  content_hash TEXT NOT NULL DEFAULT '',
  privacy_tier TEXT NOT NULL DEFAULT 'PRIVATE' CHECK (privacy_tier IN ('PRIVATE','PERSONAL_PROCESSING','SHARING_AUTHORIZED','PROJECT_SHARED','RESTRICTED_FINANCIAL')),
  match_state TEXT NOT NULL DEFAULT 'PENDING' CHECK (match_state IN ('PENDING','UNASSIGNED','SUGGESTED','ASSIGNED','IGNORED')),
  ignored_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (connection_id, gmail_thread_id)
);
CREATE INDEX IF NOT EXISTS email_thread_connection_state_idx ON email_thread(connection_id, match_state, last_message_at DESC);

CREATE TABLE IF NOT EXISTS email_message (
  id BIGSERIAL PRIMARY KEY,
  connection_id BIGINT NOT NULL REFERENCES email_connection(id) ON DELETE CASCADE,
  thread_id BIGINT NOT NULL REFERENCES email_thread(id) ON DELETE CASCADE,
  gmail_message_id TEXT NOT NULL,
  rfc822_message_id TEXT,
  in_reply_to TEXT,
  fingerprint TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('INBOUND','OUTBOUND','INTERNAL')),
  from_address TEXT NOT NULL DEFAULT '',
  from_name TEXT NOT NULL DEFAULT '',
  to_addresses TEXT[] NOT NULL DEFAULT '{}',
  cc_addresses TEXT[] NOT NULL DEFAULT '{}',
  subject TEXT NOT NULL DEFAULT '',
  sent_at TIMESTAMPTZ,
  label_ids TEXT[] NOT NULL DEFAULT '{}',
  snippet TEXT NOT NULL DEFAULT '',
  body_text TEXT NOT NULL DEFAULT '',
  body_hash TEXT NOT NULL DEFAULT '',
  history_id TEXT,
  relevance TEXT NOT NULL DEFAULT 'ELIGIBLE' CHECK (relevance IN ('ELIGIBLE','EXCLUDED')),
  content_flags TEXT[] NOT NULL DEFAULT '{}',
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (connection_id, gmail_message_id)
);
CREATE INDEX IF NOT EXISTS email_message_thread_idx ON email_message(thread_id, sent_at);
CREATE INDEX IF NOT EXISTS email_message_rfc_idx ON email_message(rfc822_message_id) WHERE rfc822_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS email_message_fingerprint_idx ON email_message(fingerprint);

CREATE TABLE IF NOT EXISTS email_attachment (
  id BIGSERIAL PRIMARY KEY,
  message_id BIGINT NOT NULL REFERENCES email_message(id) ON DELETE CASCADE,
  part_id TEXT NOT NULL,
  gmail_attachment_id TEXT,
  filename TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  byte_size BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (message_id, part_id)
);

CREATE TABLE IF NOT EXISTS project_contact (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('ADDRESS','DOMAIN')),
  value TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, kind, value)
);
CREATE INDEX IF NOT EXISTS project_contact_value_idx ON project_contact(kind, value);

CREATE TABLE IF NOT EXISTS project_matching_rule (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT REFERENCES project(id) ON DELETE CASCADE,
  owner_user_id TEXT REFERENCES "user"(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('REFERENCE','LABEL','ALIAS','KEYWORD','THREAD','IGNORE_ADDRESS','IGNORE_DOMAIN','IGNORE_THREAD')),
  value TEXT NOT NULL,
  auto_share BOOLEAN NOT NULL DEFAULT false,
  created_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS project_matching_rule_unique ON project_matching_rule(COALESCE(project_id, 0), COALESCE(owner_user_id, ''), kind, value);

CREATE TABLE IF NOT EXISTS project_email_link (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  thread_id BIGINT NOT NULL REFERENCES email_thread(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('SUGGESTED','CONFIRMED','REJECTED')),
  source TEXT NOT NULL CHECK (source IN ('AUTO','MANUAL','RULE','AI')),
  score INTEGER NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  shared BOOLEAN NOT NULL DEFAULT false,
  decided_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, thread_id)
);
CREATE INDEX IF NOT EXISTS project_email_link_project_idx ON project_email_link(project_id, status) WHERE shared;
CREATE INDEX IF NOT EXISTS project_email_link_thread_idx ON project_email_link(thread_id);

CREATE TABLE IF NOT EXISTS intelligence_analysis (
  id BIGSERIAL PRIMARY KEY,
  thread_id BIGINT NOT NULL REFERENCES email_thread(id) ON DELETE CASCADE,
  project_id BIGINT REFERENCES project(id) ON DELETE CASCADE,
  content_hash TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('RUNNING','COMPLETED','FAILED','SKIPPED')),
  classification JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary TEXT NOT NULL DEFAULT '',
  safety_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  result JSONB,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd_micros BIGINT NOT NULL DEFAULT 0,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS intelligence_analysis_idem ON intelligence_analysis(thread_id, COALESCE(project_id, 0), content_hash, prompt_version);
CREATE INDEX IF NOT EXISTS intelligence_analysis_project_idx ON intelligence_analysis(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_project_suggestion (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  analysis_id BIGINT REFERENCES intelligence_analysis(id) ON DELETE SET NULL,
  thread_id BIGINT REFERENCES email_thread(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','DISMISSED','SUPERSEDED','EXPIRED','EXECUTING','APPLIED','FAILED')),
  supported BOOLEAN NOT NULL DEFAULT true,
  target_type TEXT,
  target_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  original_payload JSONB NOT NULL,
  approved_payload JSONB,
  current_snapshot JSONB,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  reasoning TEXT NOT NULL DEFAULT '',
  confidence NUMERIC(4,3) NOT NULL DEFAULT 0 CHECK (confidence >= 0 AND confidence <= 1),
  priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  risk TEXT NOT NULL DEFAULT 'LOW' CHECK (risk IN ('LOW','MEDIUM','HIGH')),
  restricted_financial BOOLEAN NOT NULL DEFAULT false,
  contractual BOOLEAN NOT NULL DEFAULT false,
  dedupe_key TEXT NOT NULL,
  superseded_by BIGINT REFERENCES ai_project_suggestion(id) ON DELETE SET NULL,
  model TEXT NOT NULL DEFAULT '',
  prompt_version TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT NOT NULL UNIQUE,
  execution_result JSONB,
  execution_error TEXT,
  executed_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  executed_at TIMESTAMPTZ,
  reverted_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_project_suggestion_pending_dedupe ON ai_project_suggestion(project_id, dedupe_key) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS ai_project_suggestion_project_status_idx ON ai_project_suggestion(project_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_project_suggestion_decision (
  id BIGSERIAL PRIMARY KEY,
  suggestion_id BIGINT NOT NULL REFERENCES ai_project_suggestion(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  decision TEXT NOT NULL CHECK (decision IN ('APPROVE','EDIT_APPROVE','REJECT','DISMISS','FEEDBACK','REVERT')),
  note TEXT NOT NULL DEFAULT '',
  feedback TEXT CHECK (feedback IS NULL OR feedback IN ('USEFUL','NOT_USEFUL','WRONG_PROJECT','INACCURATE','DUPLICATE')),
  edited_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_project_suggestion_decision_idx ON ai_project_suggestion_decision(suggestion_id, created_at);

CREATE TABLE IF NOT EXISTS ai_usage_record (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT REFERENCES project(id) ON DELETE SET NULL,
  user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  analysis_id BIGINT REFERENCES intelligence_analysis(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  purpose TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens INTEGER NOT NULL DEFAULT 0,
  cache_write_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd_micros BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_record_date_idx ON ai_usage_record(created_at);
CREATE INDEX IF NOT EXISTS ai_usage_record_project_idx ON ai_usage_record(project_id, created_at);

-- budget set aside for AI calls in progress (ai/provider.ts): replaced by an ai_usage_record when the call ends, expires after a crash
CREATE TABLE IF NOT EXISTS ai_budget_reservation (
  id BIGSERIAL PRIMARY KEY,
  request_key TEXT UNIQUE,
  purpose TEXT NOT NULL,
  model TEXT NOT NULL,
  amount_usd_micros BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS intelligence_job (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  connection_id BIGINT REFERENCES email_connection(id) ON DELETE CASCADE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','RUNNING','SUCCEEDED','FAILED','DEAD','CANCELLED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  run_after TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at TIMESTAMPTZ,
  locked_by TEXT,
  last_error TEXT,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS intelligence_job_idem ON intelligence_job(idempotency_key) WHERE idempotency_key IS NOT NULL AND status IN ('QUEUED','RUNNING');
CREATE INDEX IF NOT EXISTS intelligence_job_ready_idx ON intelligence_job(status, run_after) WHERE status = 'QUEUED';

CREATE TABLE IF NOT EXISTS gmail_push_event (
  pubsub_message_id TEXT PRIMARY KEY,
  email_address TEXT NOT NULL,
  history_id TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gmail_push_event_date_idx ON gmail_push_event(received_at);
ALTER TABLE email_message ADD COLUMN IF NOT EXISTS content_flags TEXT[] NOT NULL DEFAULT '{}';
-- human-initiated replies to website form messages, sent through the member's own Gmail (gmail.send)
ALTER TABLE email_oauth_state ADD COLUMN IF NOT EXISTS wants_send BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE email_oauth_state ADD COLUMN IF NOT EXISTS return_to TEXT;
CREATE TABLE IF NOT EXISTS form_message_reply (
  id BIGSERIAL PRIMARY KEY,
  form_message_id BIGINT NOT NULL,
  sent_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  connection_id BIGINT REFERENCES email_connection(id) ON DELETE SET NULL,
  client_token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SENDING' CHECK (status IN ('SENDING','SENT','UNKNOWN')),
  from_address TEXT,
  to_address TEXT NOT NULL,
  subject TEXT NOT NULL,
  gmail_message_id TEXT,
  gmail_thread_id TEXT,
  rfc822_message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS form_message_reply_token ON form_message_reply(sent_by, client_token);
CREATE INDEX IF NOT EXISTS form_message_reply_message_idx ON form_message_reply(form_message_id, created_at);
CREATE INDEX IF NOT EXISTS form_message_reply_sender_idx ON form_message_reply(sent_by, created_at);

-- client contacts on a project: optional phone and job title (additive)
ALTER TABLE project_contact ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
ALTER TABLE project_contact ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';

-- tracked email on a project: mail with this address or domain is added to the project's Communications by itself
ALTER TABLE project_contact ADD COLUMN IF NOT EXISTS track BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE project_contact ADD COLUMN IF NOT EXISTS tracked_by TEXT REFERENCES "user"(id) ON DELETE SET NULL;

-- Messages → Email: the mailbox owner's own view of their synced mail. A brief is the AI summary, suggested
-- actions and reply draft for one thread (one per thread, replaced when the thread changes). Owner only.
ALTER TABLE email_thread ADD COLUMN IF NOT EXISTS handled_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS email_thread_brief (
  thread_id BIGINT PRIMARY KEY REFERENCES email_thread(id) ON DELETE CASCADE,
  content_hash TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  needs_reply BOOLEAN NOT NULL DEFAULT false,
  urgency TEXT NOT NULL DEFAULT 'NORMAL' CHECK (urgency IN ('LOW','NORMAL','HIGH')),
  actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  reply_draft TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- replies a member sent to an email thread from the Email view, through their own Gmail (one click, never automatic)
CREATE TABLE IF NOT EXISTS email_thread_reply (
  id BIGSERIAL PRIMARY KEY,
  thread_id BIGINT NOT NULL REFERENCES email_thread(id) ON DELETE CASCADE,
  sent_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  connection_id BIGINT REFERENCES email_connection(id) ON DELETE SET NULL,
  client_token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SENDING' CHECK (status IN ('SENDING','SENT','UNKNOWN')),
  to_address TEXT NOT NULL,
  subject TEXT NOT NULL,
  gmail_message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS email_thread_reply_token ON email_thread_reply(sent_by, client_token);
CREATE INDEX IF NOT EXISTS email_thread_reply_thread_idx ON email_thread_reply(thread_id, created_at);
CREATE INDEX IF NOT EXISTS email_thread_reply_sender_idx ON email_thread_reply(sent_by, created_at);
`;
