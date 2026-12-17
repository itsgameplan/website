# Backup and recovery

## Before each migration

Either a Neon branch of production (Neon console, Branches, from the current moment), or a file:

```sh
pg_dump "<direct production URL>" -Fc --no-owner -f gameplan-<date>.dump
```

Use a `pg_dump` at least as new as the server. The file holds client data, contracts and encrypted tokens: store it privately and delete it when no longer needed.

Keep these apart from the database: `BETTER_AUTH_SECRET`, `INTELLIGENCE_TOKEN_ENCRYPTION_KEY` and its older versions. **The bucket is not in the dump.** Documents need their own copy.

## Restore

1. Stop the worker, then the website.
2. Restore into a **new, empty** database, never over the old one: `pg_restore -d "<new database URL>" --no-owner gameplan-<date>.dump`.
3. Run the count query of the [migration guide](DATABASE_MIGRATION_GUIDE.md).
4. Point website and worker to it and start them.

Everything entered after the backup is lost, so restore only when data is damaged.

**Rehearsed 17 Dec 2026:** dump and restore of a local test database, all 81 tables identical. Not rehearsed: Neon restore and the bucket. Check how far back your Neon plan can restore.
