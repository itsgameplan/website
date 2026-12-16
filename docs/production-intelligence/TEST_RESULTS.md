# Test results

Run on 16 December 2026. The results, measurements and limits of both waves are in [WAVE_6B_REPORT.md](../admin-upgrade/WAVE_6B_REPORT.md).

## Run them again

```
npm test                                    all tests, in-memory database
node --import tsx --import ./tests/helpers/register.mjs --test tests/telemetry/*.test.ts
node --import tsx --import ./tests/helpers/register.mjs scripts/telemetry-bench.ts
```

The last one needs a throwaway local PostgreSQL (see HANDOVER, "Isolated setup"). It refuses any other database, and adds a lot of data: use a fresh one each time.

| File | Proves |
| --- | --- |
| `metrics.test.ts` | Formulas, forecast, month lengths, periods |
| `reporting.test.ts` | Every figure against its events, permissions, warnings |
| `rows.test.ts` | Table: search, sort, what needs attention |
| `server.test.ts` | Intake, keys, duplicates, late events, retention |
| `pricing.test.ts`, `adapters.test.ts` | Prices; providers' token counts |
