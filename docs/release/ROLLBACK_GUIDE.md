# Rollback

| Situation | Do |
| --- | --- |
| New version does not start | Nothing: Render keeps the old one. Read the log for `[config]` |
| New version misbehaves | Render, website: roll back to the previous deploy. The same for the worker. **Leave the database as it is** |
| One feature misbehaves | Switch its flag off: [FEATURE_FLAGS](FEATURE_FLAGS.md) |
| Data is damaged | Stop both, then [restore](BACKUP_AND_RECOVERY.md) |

Going back to Wave 6C, 7A or 7B code needs no database change; the new index does no harm.

**Going back before Wave 2 is not safe by itself.** Whole teams could open signed contracts. First run the statements in [DATABASE_PLAN](../admin-upgrade/DATABASE_PLAN.md) (Waves 2 and 3). Restore a backup if projects, plans or telemetry of later waves must disappear.

Browsers remember the new HTTPS header for a year. A rollback does not undo that.
