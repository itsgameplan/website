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

