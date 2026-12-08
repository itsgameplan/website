import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { installTestDatabase } from "../helpers/pglite-pool";
import { addConnection, addMilestone, addProject, addThread, addUser, enableAll, shareThread } from "../helpers/seed";

/**
 * End-to-end on a real (in-process) Postgres with the mock provider: the spec example email produces exactly
 * three pending suggestions, nothing changes until approval, approval applies through lib/projects + lib/collaboration.
 */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
before(async () => { enableAll(); db = await installTestDatabase(); });
after(async () => { await db.db.close(); });

test("spec example: approval + chatbot + Dec 20 preference → three pending suggestions, applied only on approval", async () => {
  const { pool } = db;
  const pm = await addUser(pool, "pm1", "PROJECT_MANAGER", "Pat Manager");
  const member = await addUser(pool, "mem1", "MEMBER", "Sam Member");
  const projectId = await addProject(pool, "acme-web-2026", "Acme Website", "Acme", [{ id: pm.id, canEdit: true }, { id: member.id }], { description: "Marketing website: homepage, about, contact." });
  const staging = await addMilestone(pool, projectId, "Staging release", "2027-01-10");
  const conn = await addConnection(pool, pm.id);
  const { threadId } = await addThread(pool, conn, [{
    from: "client@client.example", to: ["pm1@gameplan.example"], subject: "Homepage design",
    body: "Hi team,\nWe approved the homepage design, please proceed.\nWe'd also like an AI chatbot on the site.\nIdeally staging by Dec 20.\nThanks!",
  }]);
  await shareThread(pool, threadId, projectId);

  const { analyzeThread } = await import("@/lib/intelligence/analysis");
  const out = await analyzeThread(threadId, projectId);
  assert.equal(out.status, "COMPLETED");
  const { rows } = await pool.query(`SELECT id, type, status, payload FROM (SELECT id, type, status, original_payload AS payload FROM ai_project_suggestion WHERE project_id=$1) s ORDER BY type`, [projectId]);
  assert.deepEqual(rows.map((r) => r.type).sort(), ["FLAG_SCOPE_CHANGE", "RECORD_APPROVAL", "UPDATE_MILESTONE"]);
  assert.ok(rows.every((r) => r.status === "PENDING"));
  const milestoneSuggestion = rows.find((r) => r.type === "UPDATE_MILESTONE")!;
  const payload = typeof milestoneSuggestion.payload === "string" ? JSON.parse(milestoneSuggestion.payload as string) : milestoneSuggestion.payload;
  assert.equal(payload.dueDate, "2026-12-20");
  assert.equal(payload.dateIsCommitment, false, "a client wish is not a commitment");
  // nothing changed yet
  const ms = await pool.query(`SELECT due_date FROM project_milestone WHERE id=$1`, [staging]);
  assert.equal((ms.rows[0].due_date as Date).toISOString().slice(0, 10), "2027-01-10");

  // re-running on unchanged content does not call the model again or duplicate suggestions
  const again = await analyzeThread(threadId, projectId);
  assert.equal(again.status, "SKIPPED");

  const { approveSuggestion } = await import("@/lib/intelligence/suggestions");
  // a plain member cannot approve a milestone change
  await assert.rejects(approveSuggestion(member, String(milestoneSuggestion.id)), /edit access/);
  const applied = await approveSuggestion(pm, String(milestoneSuggestion.id));
  assert.equal(applied.status, "APPLIED");
  const ms2 = await pool.query(`SELECT due_date FROM project_milestone WHERE id=$1`, [staging]);
  assert.equal((ms2.rows[0].due_date as Date).toISOString().slice(0, 10), "2026-12-20");
  // double approval is rejected
  await assert.rejects(approveSuggestion(pm, String(milestoneSuggestion.id)), /already decided/);
  const activity = await pool.query(`SELECT metadata FROM project_activity WHERE project_id=$1 AND action='ai_suggestion.applied'`, [projectId]);
  assert.equal(activity.rowCount, 1);
});
