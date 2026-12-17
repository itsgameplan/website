# Database verification

PostgreSQL 18 on this machine, 17 Dec 2026. Production was not touched. **Wave 7A changes no schema, so no migration is needed.**

| Rehearsal | Result |
| --- | --- |
| Empty database, migrated twice | 81 tables |
| Database built by the code before Wave 2, 683 rows | Every old value unchanged; 40 missing finance summaries added |
| Database built by the code before Wave 6 merged, 7,518 rows | Every old value unchanged |
| Upgraded against clean | Same columns, defaults, indexes and constraints; none left unvalidated |

Each upgrade ran twice. The comparison used a checksum of every old column in every old table.

Read by a reviewer, no fault found: Prisma against the SQL schema for the finance tables, foreign keys (a project with a contract can't be deleted), locks of finance saves, conversion, portal access and the last-admin rule.

`scripts/race-conversion.ts` on PostgreSQL: many simultaneous conversions gave one project. Not raced: simultaneous finance saves and portal grants.
