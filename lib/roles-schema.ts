export const ROLE_SCHEMA = `
CREATE TABLE IF NOT EXISTS app_user_role (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'PROJECT_MANAGER', 'MEMBER', 'FINANCE')),
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- SALES: demos they own, and converting them; the check is only ever widened
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='app_user_role'::regclass AND conname='app_user_role_role_check' AND pg_get_constraintdef(oid) LIKE '%SALES%') THEN
    ALTER TABLE app_user_role DROP CONSTRAINT IF EXISTS app_user_role_role_check;
    ALTER TABLE app_user_role ADD CONSTRAINT app_user_role_role_check CHECK (role IN ('OWNER', 'ADMIN', 'PROJECT_MANAGER', 'MEMBER', 'FINANCE', 'SALES'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS app_user_role_active_role_idx ON app_user_role (role) WHERE disabled_at IS NULL;
`;
