/**
 * Converts one demo many times at once against a real local PostgreSQL (the unit tests use a single connection, so
 * they can't race). Makes its own demo; refuses any database that is not on this machine:
 *   DATABASE_TARGET=local LOCAL_DATABASE_URL=… node --import tsx --import ./tests/helpers/register.mjs scripts/race-conversion.ts
 */
export {};

async function main() {
  const { databaseUrls } = await import("@/lib/database-url");
  const db = databaseUrls();
  if (db.target !== "local" || !["localhost", "127.0.0.1", "[::1]"].includes(db.pooled ? new URL(db.pooled).hostname : "")) throw new Error("Only runs against a local database (DATABASE_TARGET=local).");
  const { pool } = await import("@/lib/db");
  const { convertDemo } = await import("@/lib/demo-conversion");
  const one = async <T>(sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows[0] as T;
  const people = (await pool.query<{ id: string; name: string; email: string }>(`SELECT u.id,u.name,u.email FROM "user" u JOIN app_user_role r ON r.user_id=u.id AND r.role IN ('OWNER','ADMIN') AND r.disabled_at IS NULL LIMIT 3`)).rows;
  const { id } = await one<{ id: string }>(`INSERT INTO demo(title,url) VALUES('Race demo','https://race.example.com') RETURNING id`);
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => convertDemo(id, { title: "Race project", clientName: "Race client", newFolderName: "Race folder" }, { ...people[i % people.length], role: "ADMIN" })));
  const projects = new Set(results.map((r) => r.projectId));
  const [projectId] = projects;
  const rows = await one<Record<string, number>>(`SELECT (SELECT count(*)::int FROM project_conversion WHERE demo_id=$1) AS conversions, (SELECT count(*)::int FROM project WHERE title='Race project' AND id>=$2) AS projects,
    (SELECT count(*)::int FROM project_activity WHERE project_id=$2 AND action='demo.converted') AS activity, (SELECT count(*)::int FROM project_folder WHERE name='Race folder') AS folders`, [id, projectId]);
  const ok = projects.size === 1 && results.filter((r) => r.created).length === 1 && Object.values(rows).every((n) => n === 1);
  console.log(ok ? "PASS" : "FAIL", { requests: results.length, projects: projects.size, created: results.filter((r) => r.created).length, ...rows });
  await pool.end();
  if (!ok) process.exitCode = 1;
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
