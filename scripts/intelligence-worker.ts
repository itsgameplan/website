/**
 * Project Intelligence worker. `npm run intelligence:worker` keeps polling the job queue;
 * `npm run intelligence:worker -- --once` processes what is ready and exits (for cron).
 * Uses DATABASE_TARGET like the app. Logs counts only, never mail content or tokens.
 */
export {};

async function main() {
  const once = process.argv.includes("--once");
  // the worker signs nobody in, but needs the same database and integration settings as the website
  (await import("@/lib/config-check")).reportConfig("worker");
  const { runWorker } = await import("@/lib/intelligence/worker");
  const { intelligenceFlags } = await import("@/lib/intelligence/flags");
  const { pool } = await import("@/lib/db");
  let stopping = false;
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { stopping = true; });
  if (!intelligenceFlags().projectIntelligence) console.log("[worker] PROJECT_INTELLIGENCE_ENABLED is not true; only demo hosting (if it is set up) and the totals of production telemetry run.");
  do {
    const stats = await runWorker({ budgetMs: 55_000, maxJobs: 200 }).catch((error) => { console.error("[worker] tick failed:", error instanceof Error ? error.name : "error"); return null; });
    if (stats?.processed) console.log(`[worker] ${new Date().toISOString()}`, stats);
    if (!once && !stopping) await new Promise((r) => setTimeout(r, Number(process.env.INTELLIGENCE_WORKER_POLL_MS) || 10_000));
  } while (!once && !stopping);
  await pool.end();
}

main().catch((error) => { console.error("[worker] failed:", error instanceof Error ? error.name : "error"); process.exitCode = 1; });
