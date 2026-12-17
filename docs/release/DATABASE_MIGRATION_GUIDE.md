# Database migration

`npm run db:migrate` brings any earlier version to the current one: one transaction, only additions, repeatable. It waits at most 3 seconds for a table and tries up to 20 times. Never use `prisma migrate` or `prisma db push`.

**For this release:** production has the schema up to Wave 6C (17 Dec 2026). Since then one index was added, `project_activity_recent_idx`. No data is filled in or changed.

## Order

1. Make a backup: [BACKUP_AND_RECOVERY](BACKUP_AND_RECOVERY.md).
2. Use Node 24 and the direct connection. Check that `DATABASE_TARGET` is what you mean; the command prints it.
3. Run `npm run db:migrate`. Expect "Workspace schema ready."
4. Run the checks below, then deploy the website and the worker.

Building the index blocks new activity entries, normally for moments. The old version keeps working with the new schema.

The parts run in this order: roles, projects, collaboration, finance, intelligence, messages, client portal, demos, hosting, planning, communication, telemetry.

## Checks

```sql
SELECT count(*) FROM pg_indexes WHERE indexname='project_activity_recent_idx';   -- 1
SELECT conrelid::regclass, conname FROM pg_constraint WHERE NOT convalidated;    -- no rows
SELECT (SELECT count(*) FROM "user") users, (SELECT count(*) FROM project) projects, (SELECT count(*) FROM project_task) tasks,
       (SELECT count(*) FROM demo) demos, (SELECT count(*) FROM project_contract) contracts, (SELECT count(*) FROM project_collection_event) collections;
```

Run the last one before and after: the numbers must match, apart from normal use.

## Rehearsed

| From | Result |
| --- | --- |
| This release's change on 81 tables, 7,647 rows, twice | Every row identical |
| Before Wave 2 and before final Wave 6 (Wave 7A) | Old values unchanged, see [DATABASE_VERIFICATION](../final-review/DATABASE_VERIFICATION.md) |

Not rehearsed on a copy of the production data. A Neon branch is the way to do that.
