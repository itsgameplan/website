/**
 * Picks the database the app, Prisma and the db:* scripts talk to.
 *
 *   DATABASE_TARGET=local       → LOCAL_DATABASE_URL       (+ LOCAL_DATABASE_URL_UNPOOLED)
 *   DATABASE_TARGET=production  → PRODUCTION_DATABASE_URL  (+ PRODUCTION_DATABASE_URL_UNPOOLED)
 *
 * PRODUCTION_* falls back to DATABASE_URL / DATABASE_URL_UNPOOLED (what Neon and Render set), so a host
 * that only sets DATABASE_URL keeps working. LOCAL_* never falls back: pointing at "local" without a local
 * URL is an error rather than a silent write to production.
 *
 * No imports on purpose: prisma.config.ts and the scripts load this outside Next.js.
 */
export type DatabaseTarget = "local" | "production";

export function databaseTarget(): DatabaseTarget {
  const raw = (process.env.DATABASE_TARGET ?? "").trim().toLowerCase();
  if (raw === "local" || raw === "production") return raw;
  if (raw) throw new Error(`DATABASE_TARGET must be "local" or "production" (got "${raw}").`);
  return process.env.LOCAL_DATABASE_URL && process.env.NODE_ENV !== "production" ? "local" : "production";
}

export function databaseUrls(): { target: DatabaseTarget; pooled: string | undefined; direct: string | undefined } {
  const target = databaseTarget();
  const env = process.env;
  const pooled = target === "local" ? env.LOCAL_DATABASE_URL : env.PRODUCTION_DATABASE_URL || env.DATABASE_URL;
  const direct = target === "local"
    ? env.LOCAL_DATABASE_URL_UNPOOLED || pooled
    : env.PRODUCTION_DATABASE_URL_UNPOOLED || env.DATABASE_URL_UNPOOLED || pooled;
  if (target === "local" && !pooled) throw new Error("DATABASE_TARGET=local but LOCAL_DATABASE_URL is not set.");
  // schema scripts (db:setup, db:migrate) set DATABASE_USE_DIRECT=1 to run over the direct connection
  return { target, pooled: (env.DATABASE_USE_DIRECT === "1" ? direct : pooled) || undefined, direct: direct || undefined };
}
