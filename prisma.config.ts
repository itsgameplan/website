import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";
import { databaseUrls } from "./lib/database-url";

// The Prisma CLI doesn't read .env.local on its own; the app (Next.js) does.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

/**
 * The schema mirrors the tables created by `npm run db:setup` and `npm run db:migrate` (raw SQL, additive).
 * Refresh it after a schema change with `npm run db:pull`, then `npm run db:generate`.
 * DATABASE_TARGET (local | production) picks the database, see lib/database-url.ts.
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: { url: databaseUrls().direct ?? "" },
});
