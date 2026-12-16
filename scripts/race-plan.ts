/** Real-PostgreSQL check that one plan is imported and approved once, however many people click (local database only).
 *  node --import tsx --import ./tests/helpers/register.mjs scripts/race-plan.ts */
import { readFileSync } from "node:fs";
async function main() {
  if (process.env.DATABASE_TARGET !== "local" || !/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.LOCAL_DATABASE_URL ?? "")) throw new Error("Set DATABASE_TARGET=local and a LOCAL_DATABASE_URL on this computer.");
  const { pool } = await import("@/lib/db");
  const { createImport, getImport } = await import("@/lib/planning/store"), { approveImport } = await import("@/lib/planning/apply"), { updateTask } = await import("@/lib/projects");
  const user = (await pool.query(`SELECT id FROM "user" LIMIT 1`)).rows[0].id, project = String((await pool.query(`INSERT INTO project(slug,title,client_name) VALUES($1,'Race','Race') RETURNING id`, [`race-${Date.now()}`])).rows[0].id);
  try {
    const text = readFileSync("docs/project-planning/PROJECT_PLAN_EXAMPLE.json", "utf8"), made = await Promise.all(Array.from({ length: 20 }, () => createImport(project, { text }, user)));
    const id = made[0].id, d = await getImport(project, id);
    const done = await Promise.allSettled(Array.from({ length: 20 }, () => approveImport(project, id, { version: d.version, basis: d.state!.basis }, user)));
    const count = async (t: string) => Number((await pool.query(`SELECT count(*) AS n FROM ${t} WHERE project_id=$1`, [project])).rows[0].n);
    console.log({ imports: new Set(made.map((m) => m.id)).size, approvalsAnswered: done.filter((r) => r.status === "fulfilled").length, tasks: await count("project_task"), milestones: await count("project_milestone"), dependencies: await count("project_task_dependency") });
    // approving a revision while somebody edits the same tasks: no deadlock, and a late approval is refused rather than blind
    const v2 = JSON.parse(text); v2.revision = 2; for (const t of v2.tasks) t.weight += 1;
    const next = await createImport(project, { text: JSON.stringify(v2) }, user), n = await getImport(project, next.id), tasks = (await pool.query(`SELECT id FROM project_task WHERE project_id=$1`, [project])).rows;
    const mixed = await Promise.allSettled([approveImport(project, next.id, { version: n.version, basis: n.state!.basis }, user), ...tasks.map((t) => updateTask(project, String(t.id), { title: `Edited ${t.id}` }, user))]);
    console.log({ approval: mixed[0].status === "fulfilled" ? "applied first" : String((mixed[0] as PromiseRejectedResult).reason.message), edits: mixed.slice(1).map((r) => r.status) });
  } finally { await pool.query(`DELETE FROM project WHERE id=$1`, [project]); await pool.end(); }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
