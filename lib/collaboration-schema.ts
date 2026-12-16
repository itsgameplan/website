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
-- true = only people with access to the project's finance see it (signed contracts)
ALTER TABLE project_document ADD COLUMN IF NOT EXISTS finance_only BOOLEAN NOT NULL DEFAULT false;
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
