/** Additive workspace migration. Unlike db:setup, this never resets passwords. */
export {};
process.env.DATABASE_USE_DIRECT = "1";

async function main() {
  const { databaseUrls } = await import("@/lib/database-url");
  const db = databaseUrls();
  if (!db.direct) throw new Error(`No database URL for DATABASE_TARGET=${db.target} (see .env.example).`);
  console.log(`Target database: ${db.target}`);
  const { pool } = await import("@/lib/db");
  const { ROLE_SCHEMA } = await import("@/lib/roles-schema");
  const { PROJECT_SCHEMA } = await import("@/lib/projects-schema");
  const { COLLABORATION_SCHEMA } = await import("@/lib/collaboration-schema");
  const { FINANCE_SCHEMA } = await import("@/lib/finance-schema");
  const { INTELLIGENCE_SCHEMA } = await import("@/lib/intelligence/schema");
  const { MESSAGE_STATUS_SCHEMA } = await import("@/lib/message-inbox");
  const { CLIENT_PORTAL_SCHEMA } = await import("@/lib/client-portal-schema");
  const { DEMOS_SCHEMA, PROJECT_DEMO_SCHEMA } = await import("@/lib/demos-schema");
  const { HOSTING_SCHEMA } = await import("@/lib/hosting-schema");
  const { PLANNING_SCHEMA } = await import("@/lib/planning-schema");
  const { COMMUNICATION_SCHEMA } = await import("@/lib/intelligence/communication-schema");
  const { TELEMETRY_SCHEMA } = await import("@/lib/telemetry-schema");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existed = await client.query<{ exists: boolean }>(`SELECT to_regclass('public.app_user_role') IS NOT NULL AS exists`);
    await client.query(ROLE_SCHEMA);
    if (!existed.rows[0].exists) {
      await client.query(`INSERT INTO app_user_role(user_id, role) SELECT id, 'ADMIN' FROM "user"`);
      const seedEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
      if (seedEmail) await client.query(
        `UPDATE app_user_role SET role = 'OWNER', updated_at = now()
         WHERE user_id = (SELECT id FROM "user" WHERE lower(email) = $1 LIMIT 1)`, [seedEmail],
      );
    }
    await client.query(PROJECT_SCHEMA);
    await client.query(COLLABORATION_SCHEMA);
    await client.query(FINANCE_SCHEMA);
    await client.query(INTELLIGENCE_SCHEMA);
    await client.query(MESSAGE_STATUS_SCHEMA);
    await client.query(CLIENT_PORTAL_SCHEMA);
    await client.query(DEMOS_SCHEMA); // db:setup creates these; repeated here for additions such as demo folders
    await client.query(PROJECT_DEMO_SCHEMA);
    await client.query(HOSTING_SCHEMA);
    await client.query(PLANNING_SCHEMA);
    await client.query(COMMUNICATION_SCHEMA);
    await client.query(TELEMETRY_SCHEMA);
    await client.query("COMMIT");
    console.log("Workspace schema ready.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => { console.error("Migration failed:", error instanceof Error ? error.message : error); process.exitCode = 1; });
