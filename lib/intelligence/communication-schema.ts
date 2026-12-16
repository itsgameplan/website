/**
 * Communication intelligence (Wave 5). Additive and repeatable; runs after the client portal and planning schemas.
 *  - project_automation: what the AI may do with a project's messages. No row = as before this wave: shared email is
 *    analysed and every suggestion waits for a person; project discussions are not read.
 *  - communication_event: one message, once per project, with what became of it. It points at the message; it never copies the text.
 *  - project_task_source: which message a task came from, or which later messages are about it.
 */
export const COMMUNICATION_SCHEMA = `
CREATE TABLE IF NOT EXISTS project_automation (
  project_id BIGINT PRIMARY KEY REFERENCES project(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('DISABLED','REVIEW_ONLY','AUTO_CREATE_SAFE_TASKS')),
  portal_messages BOOLEAN NOT NULL DEFAULT false,
  team_discussion BOOLEAN NOT NULL DEFAULT false,
  -- only messages written after these moments count: switching something on never digs through history
  auto_since TIMESTAMPTZ,
  portal_since TIMESTAMPTZ,
  team_since TIMESTAMPTZ,
  updated_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS communication_event (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('EMAIL','PORTAL','DISCUSSION','ENQUIRY')),
  -- stable id of the message: an email's fingerprint (the same in every mailbox), a comment id, or a website message id
  source_key TEXT NOT NULL,
  thread_id BIGINT REFERENCES email_thread(id) ON DELETE CASCADE,
  email_message_id BIGINT REFERENCES email_message(id) ON DELETE CASCADE,
  comment_id BIGINT REFERENCES project_comment(id) ON DELETE CASCADE,
  form_message_id BIGINT,
  sender_category TEXT NOT NULL CHECK (sender_category IN ('CLIENT','TEAM','OTHER')),
  digest TEXT NOT NULL,
  occurred_at TIMESTAMPTZ,
  state TEXT NOT NULL DEFAULT 'NEW' CHECK (state IN ('NEW','DONE','SKIPPED')),
  -- why it waits (BUDGET, AI_ERROR) or why it was skipped
  reason TEXT,
  -- failed readings: the sweep tries again, ever more slowly, and finally asks a person to read it
  attempts INTEGER NOT NULL DEFAULT 0,
  tried_at TIMESTAMPTZ,
  analysis_id BIGINT REFERENCES intelligence_analysis(id) ON DELETE SET NULL,
  added_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  UNIQUE (project_id, source_type, source_key)
);
CREATE INDEX IF NOT EXISTS communication_event_open_idx ON communication_event(project_id, source_type, id) WHERE state = 'NEW';
CREATE INDEX IF NOT EXISTS communication_event_thread_idx ON communication_event(thread_id, project_id) WHERE thread_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS communication_event_message_idx ON communication_event(email_message_id) WHERE email_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS communication_event_comment_idx ON communication_event(comment_id) WHERE comment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS communication_event_form_idx ON communication_event(form_message_id) WHERE form_message_id IS NOT NULL;

-- an analysis of a project discussion has no email thread
ALTER TABLE intelligence_analysis ALTER COLUMN thread_id DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS intelligence_analysis_discussion_idem ON intelligence_analysis(project_id, content_hash, prompt_version) WHERE thread_id IS NULL;

ALTER TABLE ai_project_suggestion ADD COLUMN IF NOT EXISTS event_id BIGINT REFERENCES communication_event(id) ON DELETE SET NULL;
ALTER TABLE ai_project_suggestion ADD COLUMN IF NOT EXISTS source_type TEXT;
ALTER TABLE ai_project_suggestion ADD COLUMN IF NOT EXISTS intent TEXT;
ALTER TABLE ai_project_suggestion ADD COLUMN IF NOT EXISTS scope TEXT CHECK (scope IN ('IN_SCOPE','POTENTIAL_SCOPE_CHANGE','OUT_OF_SCOPE','UNCERTAIN'));
ALTER TABLE ai_project_suggestion ADD COLUMN IF NOT EXISTS similar_task_id BIGINT REFERENCES project_task(id) ON DELETE SET NULL;
-- why a person has to look at it (codes, see lib/intelligence/policy.ts); empty when the policy let it through
ALTER TABLE ai_project_suggestion ADD COLUMN IF NOT EXISTS review_reasons TEXT[] NOT NULL DEFAULT '{}';
-- READY: the policy allows it and it is about to be applied; APPLIED: applied without a person
ALTER TABLE ai_project_suggestion ADD COLUMN IF NOT EXISTS automatic TEXT CHECK (automatic IN ('READY','APPLIED'));
CREATE INDEX IF NOT EXISTS ai_project_suggestion_auto_idx ON ai_project_suggestion(project_id, id) WHERE automatic = 'READY' AND status = 'PENDING';
CREATE INDEX IF NOT EXISTS ai_project_suggestion_auto_done_idx ON ai_project_suggestion(project_id, executed_at DESC) WHERE automatic = 'APPLIED';

CREATE TABLE IF NOT EXISTS project_task_source (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL,
  task_id BIGINT NOT NULL,
  relation TEXT NOT NULL CHECK (relation IN ('CREATED','EVIDENCE')),
  source_type TEXT NOT NULL,
  event_id BIGINT REFERENCES communication_event(id) ON DELETE SET NULL,
  suggestion_id BIGINT REFERENCES ai_project_suggestion(id) ON DELETE SET NULL,
  automatic BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- a source can never tie a task to another project's message
  FOREIGN KEY (task_id, project_id) REFERENCES project_task(id, project_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS project_task_source_task_idx ON project_task_source(task_id);
CREATE INDEX IF NOT EXISTS project_task_source_project_idx ON project_task_source(project_id);
CREATE UNIQUE INDEX IF NOT EXISTS project_task_source_event_uidx ON project_task_source(task_id, event_id) WHERE event_id IS NOT NULL;
-- one suggestion makes at most one task, whatever crashes or runs twice
CREATE UNIQUE INDEX IF NOT EXISTS project_task_source_created_uidx ON project_task_source(suggestion_id) WHERE relation = 'CREATED' AND suggestion_id IS NOT NULL;

ALTER TABLE ai_usage_record ADD COLUMN IF NOT EXISTS duration_ms INTEGER;
`;
