# Database performance, Wave 7B

Measured with `pg_stat_statements` and `EXPLAIN ANALYZE` on the data of the [performance report](PERFORMANCE_REPORT.md). Production was not touched.

| Dashboard query | Before | After | Change |
| --- | --- | --- | --- |
| Newest activity of all projects | 32 ms | below 3.3 ms | New index `project_activity_recent_idx (created_at DESC, id DESC)` |
| Activity per day, 14 days | 54 ms | 35 ms | Groups by date instead of by text |

**The index needs `npm run db:migrate` on production.** It is additive. Building it briefly blocks writes to `project_activity`. The app works without it, only slower.

The test data puts all 84,000 entries in 14 days, which is far more than real use.

No other query on the measured pages took more than 10 ms on average, so no other index was added. The candidates in HANDOVER stay candidates. Query counts per page did not grow with the number of projects shown. Not measured: email matching, telemetry totals (see Wave 6C) and the worker.
