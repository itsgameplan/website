/**
 * Import this FIRST in pure unit tests whose module graph reaches lib/db.ts. It installs a pool stub that throws
 * on use, so no real pg Pool / PrismaClient is ever created (and nothing can reach a real database).
 */
const g = globalThis as unknown as { __gpPool?: unknown; __gpPrisma?: unknown };
if (!g.__gpPool) {
  const refuse = async () => { throw new Error("unit test touched the database (import tests/helpers/pglite-pool instead)"); };
  g.__gpPool = { query: refuse, connect: refuse, end: async () => {} };
  g.__gpPrisma = {};
}
export {};
