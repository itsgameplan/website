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
  -- guests of a whole folder: one login for every demo that is in it at that moment; deleting the folder ends it
  CREATE TABLE IF NOT EXISTS demo_folder_guest (
    id             BIGSERIAL PRIMARY KEY,
    folder_id      BIGINT NOT NULL REFERENCES demo_folder(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    email          TEXT NOT NULL,
    password_hash  TEXT NOT NULL,
    starts_at      TIMESTAMPTZ NOT NULL,
    ends_at        TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (folder_id, email)
  );
  CREATE INDEX IF NOT EXISTS demo_folder_guest_email_idx ON demo_folder_guest (lower(email));
  -- a demo or folder guest signed in to the client portal. credential = a digest of the password they signed in with, so a
  -- new password ends the session, as removing the guest does; their dates are checked on every page
  CREATE TABLE IF NOT EXISTS demo_guest_session (
    token_hash       TEXT NOT NULL,
    guest_id         BIGINT REFERENCES demo_guest(id) ON DELETE CASCADE,
    folder_guest_id  BIGINT REFERENCES demo_folder_guest(id) ON DELETE CASCADE,
    credential       TEXT NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at       TIMESTAMPTZ NOT NULL,
    CHECK (num_nonnulls(guest_id, folder_guest_id) = 1)
  );
  CREATE INDEX IF NOT EXISTS demo_guest_session_token_idx ON demo_guest_session (token_hash);
  CREATE INDEX IF NOT EXISTS demo_guest_session_guest_idx ON demo_guest_session (guest_id);
  CREATE INDEX IF NOT EXISTS demo_guest_session_folder_guest_idx ON demo_guest_session (folder_guest_id);
  -- the salesperson who looks after the demo; NULL = owners and admins only
  ALTER TABLE demo ADD COLUMN IF NOT EXISTS owner_id TEXT REFERENCES "user"(id) ON DELETE SET NULL;
  CREATE INDEX IF NOT EXISTS demo_owner_idx ON demo (owner_id) WHERE owner_id IS NOT NULL;
`;

/** Demos linked to projects (lib/project-demos.ts). Needs both the project and the demo tables, so only db:migrate runs it. */
export const PROJECT_DEMO_SCHEMA = `
  -- one row per link: a single demo, or a whole demo folder
  CREATE TABLE IF NOT EXISTS project_demo_link (
    id          BIGSERIAL PRIMARY KEY,
    project_id  BIGINT NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    demo_id     BIGINT REFERENCES demo(id) ON DELETE CASCADE,
    folder_id   BIGINT REFERENCES demo_folder(id) ON DELETE CASCADE,
    created_by  TEXT REFERENCES "user"(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(demo_id, folder_id) = 1),
    UNIQUE (project_id, demo_id),
    UNIQUE (project_id, folder_id)
  );
  CREATE INDEX IF NOT EXISTS project_demo_link_demo_idx ON project_demo_link (demo_id);
  CREATE INDEX IF NOT EXISTS project_demo_link_folder_idx ON project_demo_link (folder_id);
  -- a won demo and the project made from it, with the demo as the client accepted it (later edits to the demo don't
  -- change these). One project per demo: the unique demo_id is what stops a second conversion.
  -- accepted_commit and accepted_deployment_id are filled for demos deployed from GitHub (more columns: lib/hosting-schema.ts).
  CREATE TABLE IF NOT EXISTS project_conversion (
    project_id              BIGINT PRIMARY KEY REFERENCES project(id) ON DELETE CASCADE,
    demo_id                 BIGINT NOT NULL UNIQUE REFERENCES demo(id) ON DELETE RESTRICT,
    accepted_title          TEXT NOT NULL,
    accepted_url            TEXT NOT NULL,
    accepted_description    TEXT,
    accepted_image_key      TEXT,
    accepted_commit         TEXT,
    accepted_deployment_id  TEXT,
    converted_by            TEXT REFERENCES "user"(id) ON DELETE SET NULL,
    converted_at            TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

