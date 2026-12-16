/**
 * In-process PostgreSQL (PGlite, WASM) wired in as the app's shared `pool`, so integration tests run the
 * real SQL of lib/projects.ts, lib/collaboration.ts and lib/intelligence/* without any server or credentials.
 * lib/db.ts reuses globalThis.__gpPool when it is set, which is how this pool is injected.
 * Never points at a real database.
 */
import { PGlite, types } from "@electric-sql/pglite";

type Result = { rows: Record<string, unknown>[]; rowCount: number };

function normalise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalise);
  if (value && typeof value === "object" && !(value instanceof Date) && !(value instanceof Uint8Array)) return JSON.stringify(value);
  return value;
}

export async function createTestPool() {
  const db = await PGlite.create({
    // match node-postgres: BIGINT/NUMERIC come back as strings
    parsers: { [types.INT8]: (v: string) => v, [types.NUMERIC]: (v: string) => v },
  });
  let chain: Promise<unknown> = Promise.resolve();
  const run = async (text: string, params?: unknown[]): Promise<Result> => {
    if (params && params.length) {
      const r = await db.query(text, params.map(normalise));
      return { rows: r.rows as Record<string, unknown>[], rowCount: r.rows.length || r.affectedRows || 0 };
    }
    const results = await db.exec(text);
    const last = results[results.length - 1];
    return { rows: (last?.rows ?? []) as Record<string, unknown>[], rowCount: last?.rows.length || last?.affectedRows || 0 };
  };
  // one connection: serialise "clients" so a transaction is never interleaved with another query
  const pool = {
    query: (text: string, params?: unknown[]) => run(text, params),
    async connect() {
      let release!: () => void;
      const mine = new Promise<void>((resolve) => { release = resolve; });
      const previous = chain;
      chain = previous.then(() => mine);
      await previous;
      return { query: (text: string, params?: unknown[]) => run(text, params), release: () => release() };
    },
    end: async () => { await db.close(); },
  };
  return { pool, db };
}

export const BASE_AUTH_SCHEMA = `
CREATE TABLE IF NOT EXISTS "user" (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, "emailVerified" BOOLEAN NOT NULL DEFAULT false, image TEXT, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now());
`;

/** Creates the full workspace + intelligence schema and installs the pool as the app pool. */
export async function installTestDatabase() {
  const { pool, db } = await createTestPool();
  const g = globalThis as unknown as { __gpPool?: unknown; __gpPrisma?: unknown };
  g.__gpPool = pool;
  g.__gpPrisma = {}; // nothing under test reads through Prisma
  const { ROLE_SCHEMA } = await import("@/lib/roles-schema");
  const { PROJECT_SCHEMA } = await import("@/lib/projects-schema");
  const { COLLABORATION_SCHEMA } = await import("@/lib/collaboration-schema");
  const { FINANCE_SCHEMA } = await import("@/lib/finance-schema");
  const { INTELLIGENCE_SCHEMA } = await import("@/lib/intelligence/schema");
  const { CLIENT_PORTAL_SCHEMA } = await import("@/lib/client-portal-schema");
  const { PLANNING_SCHEMA } = await import("@/lib/planning-schema");
  const { COMMUNICATION_SCHEMA } = await import("@/lib/intelligence/communication-schema");
  const { TELEMETRY_SCHEMA } = await import("@/lib/telemetry-schema");
  for (const sql of [BASE_AUTH_SCHEMA, ROLE_SCHEMA, PROJECT_SCHEMA, COLLABORATION_SCHEMA, FINANCE_SCHEMA, INTELLIGENCE_SCHEMA, CLIENT_PORTAL_SCHEMA, PLANNING_SCHEMA, COMMUNICATION_SCHEMA, TELEMETRY_SCHEMA]) await db.exec(sql);
  return { pool, db };
}

/** The demo tables with everything added to them since (folders, project links, hosting). Repeatable, like the migration. */
export async function addDemoTables(db: { exec: (sql: string) => Promise<unknown> }) {
  const { DEMOS_SCHEMA, PROJECT_DEMO_SCHEMA } = await import("@/lib/demos-schema");
  const { HOSTING_SCHEMA } = await import("@/lib/hosting-schema");
  for (const sql of [DEMOS_SCHEMA, PROJECT_DEMO_SCHEMA, HOSTING_SCHEMA]) await db.exec(sql);
}
