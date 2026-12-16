/**
 * Demos deployed from GitHub to Cloudflare (lib/hosting). Additive and repeatable; run by `npm run db:migrate` after the
 * demo and project tables. Holds no credentials: those live only in server environment variables.
 * A demo without a demo_hosting row is a plain link, exactly as before.
 */
export const HOSTING_SCHEMA = `
  -- the GitHub account whose repositories may be used; the id is GitHub's own installation id
  CREATE TABLE IF NOT EXISTS github_installation (
    id                    BIGINT PRIMARY KEY,
    account_login         TEXT NOT NULL,
    repository_selection  TEXT NOT NULL DEFAULT 'selected',
    status                TEXT NOT NULL DEFAULT 'CONNECTED' CHECK (status IN ('CONNECTED','SUSPENDED','REVOKED','DISCONNECTED')),
    connected_by          TEXT REFERENCES "user"(id) ON DELETE SET NULL,
    connected_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    synced_at             TIMESTAMPTZ
  );
  CREATE UNIQUE INDEX IF NOT EXISTS github_installation_one_idx ON github_installation ((true)) WHERE status <> 'DISCONNECTED';

  -- GitHub's numeric repository id survives renames and transfers. available = GitHub lets us read it;
  -- demo_allowed = an admin approved it for demos. Both are needed.
  CREATE TABLE IF NOT EXISTS github_repository (
    id               BIGINT PRIMARY KEY,
    installation_id  BIGINT NOT NULL REFERENCES github_installation(id) ON DELETE CASCADE,
    owner_id         BIGINT NOT NULL,
    owner            TEXT NOT NULL,
    name             TEXT NOT NULL,
    private          BOOLEAN NOT NULL DEFAULT true,
    default_branch   TEXT NOT NULL DEFAULT 'main',
    archived         BOOLEAN NOT NULL DEFAULT false,
    available        BOOLEAN NOT NULL DEFAULT true,
    demo_allowed     BOOLEAN NOT NULL DEFAULT false,
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS github_repository_installation_idx ON github_repository (installation_id);

  -- webhook deliveries already handled (GitHub repeats the same id when a delivery is sent again)
  CREATE TABLE IF NOT EXISTS github_delivery (
    delivery_id  TEXT PRIMARY KEY,
    event        TEXT NOT NULL,
    received_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS github_delivery_date_idx ON github_delivery (received_at);

  -- the result of the last "Check connection" for a provider, so pages never call it just to show a state
  CREATE TABLE IF NOT EXISTS hosting_check (
    provider    TEXT PRIMARY KEY CHECK (provider IN ('github','cloudflare')),
    ok          BOOLEAN NOT NULL,
    details     JSONB NOT NULL DEFAULT '{}'::jsonb,
    checked_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  -- what should be hosted for a demo (state, build settings) and what the provider is known to have (resource_id, applied_*).
  -- The row is also its own background job: due_at, locked_at, failures and wake (lib/hosting/reconcile.ts).
  -- RESTRICT: a demo can't be deleted while it still has hosting to clean up.
  CREATE TABLE IF NOT EXISTS demo_hosting (
    demo_id           BIGINT PRIMARY KEY REFERENCES demo(id) ON DELETE RESTRICT,
    request_key       UUID NOT NULL UNIQUE,
    repository_id     BIGINT NOT NULL REFERENCES github_repository(id) ON DELETE RESTRICT,
    branch            TEXT NOT NULL,
    root_dir          TEXT NOT NULL DEFAULT '',
    framework         TEXT NOT NULL,
    kind              TEXT NOT NULL CHECK (kind IN ('STATIC','WORKER')),
    build_command     TEXT NOT NULL DEFAULT '',
    output_dir        TEXT NOT NULL DEFAULT '',
    visibility        TEXT NOT NULL DEFAULT 'PRIVATE' CHECK (visibility IN ('PRIVATE','PUBLIC')),
    state             TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (state IN ('ACTIVE','DISCONNECTED','UNPUBLISHED','DELETING','DELETED')),
    state_changed_by  TEXT REFERENCES "user"(id) ON DELETE SET NULL,
    state_changed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    resource_name     TEXT NOT NULL UNIQUE,
    resource_id       TEXT,
    host              TEXT,
    access_app_id     TEXT,
    applied_config    TEXT,
    configured_at     TIMESTAMPTZ,
    applied_access    TEXT[],
    exposed           BOOLEAN NOT NULL DEFAULT false,
    pushed_commit     TEXT,
    pushed_at         TIMESTAMPTZ,
    problem           TEXT,
    failures          INTEGER NOT NULL DEFAULT 0,
    wake              BIGINT NOT NULL DEFAULT 0,
    due_at            TIMESTAMPTZ DEFAULT now(),
    locked_at         TIMESTAMPTZ,
    locked_by         TEXT,
    created_by        TEXT REFERENCES "user"(id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS demo_hosting_due_idx ON demo_hosting (due_at) WHERE due_at IS NOT NULL;
  CREATE INDEX IF NOT EXISTS demo_hosting_repository_idx ON demo_hosting (repository_id);

  -- every deployment attempt, kept as history
  CREATE TABLE IF NOT EXISTS demo_deployment (
    id                   BIGSERIAL PRIMARY KEY,
    demo_id              BIGINT NOT NULL REFERENCES demo_hosting(demo_id) ON DELETE CASCADE,
    provider_id          TEXT,
    trigger              TEXT NOT NULL CHECK (trigger IN ('FIRST','PUSH','REDEPLOY','RETRY')),
    status               TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','BUILDING','READY','FAILED','CANCELLED')),
    branch               TEXT NOT NULL,
    commit_sha           TEXT,
    commit_message       TEXT,
    url                  TEXT,
    failure              TEXT,
    initiated_by         TEXT REFERENCES "user"(id) ON DELETE SET NULL,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    dispatched_at        TIMESTAMPTZ,
    provider_created_at  TIMESTAMPTZ,
    finished_at          TIMESTAMPTZ,
    UNIQUE (demo_id, provider_id)
  );
  CREATE INDEX IF NOT EXISTS demo_deployment_recent_idx ON demo_deployment (demo_id, id DESC);
  -- one request waiting to be sent per demo: double clicks can't start two builds
  CREATE UNIQUE INDEX IF NOT EXISTS demo_deployment_waiting_idx ON demo_deployment (demo_id) WHERE provider_id IS NULL AND status = 'QUEUED';
  -- the last successful deployment; a failed attempt never changes it
  ALTER TABLE demo_hosting ADD COLUMN IF NOT EXISTS live_deployment_id BIGINT REFERENCES demo_deployment(id) ON DELETE SET NULL;

  ALTER TABLE demo ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

  -- which version the client accepted (accepted_commit and accepted_deployment_id exist since Wave 2). Copies, not links.
  ALTER TABLE project_conversion ADD COLUMN IF NOT EXISTS accepted_repository_id BIGINT;
  ALTER TABLE project_conversion ADD COLUMN IF NOT EXISTS accepted_repository TEXT;
  ALTER TABLE project_conversion ADD COLUMN IF NOT EXISTS accepted_deployment_url TEXT;
`;
