import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/lib/generated/prisma/client";
import { databaseUrls } from "@/lib/database-url";

/**
 * One shared PostgreSQL pool for the whole server. Better Auth and the remaining raw SQL use it directly;
 * Prisma runs on top of the same pool through its pg adapter, so both share connections.
 * Which database: DATABASE_TARGET (local | production), see lib/database-url.ts.
 * In dev both are kept on globalThis so hot reloads don't open new connections each time.
 */
const globalForDb = globalThis as unknown as { __gpPool?: Pool; __gpPrisma?: PrismaClient };

function createPool() {
  const { pooled, target } = databaseUrls();
  if (!pooled) console.warn(`[db] no database URL for target "${target}": form messages and admin login will not work.`);
  // DATABASE_POOL_MAX: lower it on small hosted plans with few connections (default 10)
  return new Pool({
    connectionString: pooled,
    max: Number(process.env.DATABASE_POOL_MAX) || 10,
    idleTimeoutMillis: 30_000,
    // a cold serverless database can take a few seconds to wake; fail clearly instead of hanging forever
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
  });
}

export const pool = globalForDb.__gpPool ?? createPool();
export const prisma = globalForDb.__gpPrisma ?? new PrismaClient({ adapter: new PrismaPg(pool) });
if (process.env.NODE_ENV !== "production") {
  globalForDb.__gpPool = pool;
  globalForDb.__gpPrisma = prisma;
}

export const dbTarget = () => databaseUrls().target;
