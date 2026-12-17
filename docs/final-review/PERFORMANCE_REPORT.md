# Performance report, Wave 7B

17 Dec 2026. Production build and PostgreSQL 18 on this machine, signed in as admin, `scripts/measure-pages.mjs`, 25 requests after warm-up. Data: 540 projects, 21,560 tasks, 84,000 activity entries. The delay to Neon is not included.

| Page | Script before → after (gzip KB) | Median before → after (ms) | p95 before → after (ms) | Queries |
| --- | --- | --- | --- | --- |
| Dashboard | 320 → 214 | 71 → 51 | 83 → 68 | 19 |
| Projects | 320 → 212 | 21 → 29 | 34 → 34 | 7 |
| Project | 320 → 284 | 18 → 19 | 44 → 30 | 11 |
| Finance | 320 → 208 | 16 → 16 | 28 → 29 | 9 |
| Demos | 320 → 225 | 18 → 18 | 32 → 36 | 16 |
| Messages | 320 → 220 | 16 → 15 | 20 → 23 | 8 |
| Dashboard API | – | 54 → 34 | 62 → 38 | 11 |

Every page is below the 300 ms target. Only the dashboard became clearly faster; small differences on the other pages, Projects included, are within what these runs vary by or unexplained. Project, Demos and Messages were measured before the last small style changes.

## Changes

- Every admin page sent the scripts of all panels, because one file imported them all. `components/admin/views/` now has one file per page. A test keeps it that way.
- Dashboard queries: [DATABASE_PERFORMANCE](DATABASE_PERFORMANCE.md).
- Numbers are right in the first paint. Before, they started at 0 and counted up.
- Entry animations last 0.28 s instead of 0.65 s, with a 15 ms step instead of 55 ms.

## Not measured

Interaction times in a browser, repository listing, document processing, large plan reviews, and anything against Neon. The project page still loads all its tasks at once.
