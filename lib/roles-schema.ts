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
