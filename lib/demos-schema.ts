/** Tables for demos and their guests (kept apart from lib/demos so db-setup needs no storage SDK). */
/** Idempotent: safe to run on every `npm run db:setup`. */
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
`;

