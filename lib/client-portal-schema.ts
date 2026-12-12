/**
 * Client portal: people at a client who sign in at /client to follow their projects. Kept apart from staff
 * accounts ("user" + app_user_role) so a client login can never open /admin. Additive and idempotent.
 */
export const CLIENT_PORTAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS client_account (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ,
  disabled_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS client_account_email_idx ON client_account(lower(email));

CREATE TABLE IF NOT EXISTS client_session (
  token_hash TEXT PRIMARY KEY,
  client_id BIGINT NOT NULL REFERENCES client_account(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS client_session_client_idx ON client_session(client_id);

CREATE TABLE IF NOT EXISTS project_client (
  project_id BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  client_id BIGINT NOT NULL REFERENCES client_account(id) ON DELETE CASCADE,
  contact_id BIGINT REFERENCES project_contact(id) ON DELETE SET NULL,
  granted_by TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, client_id)
);
CREATE INDEX IF NOT EXISTS project_client_client_idx ON project_client(client_id);

-- a client can write in their project's discussion
ALTER TABLE project_comment ADD COLUMN IF NOT EXISTS client_author_id BIGINT REFERENCES client_account(id) ON DELETE SET NULL;
`;
