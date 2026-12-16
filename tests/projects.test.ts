import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";
import { addProject, addUser } from "./helpers/seed";

/** Project services: member removal, concurrent edits, archived projects, activity metadata, milestones, task due dates. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
const svc = () => import("@/lib/projects");
const status = (e: unknown) => (e as { status?: number }).status;
const activity = async (id: string, action: string) => (await db.pool.query(`SELECT metadata FROM project_activity WHERE project_id=$1 AND action=$2 ORDER BY id`, [id, action])).rows.map((r) => r.metadata as Record<string, unknown>);

before(async () => {
  db = await installTestDatabase();
  await addUser(db.pool, "pm", "PROJECT_MANAGER", "Pat Manager");
  await addUser(db.pool, "dev", "MEMBER", "Dana Dev");
  await addUser(db.pool, "gone", "MEMBER", "Gus Gone");
});
after(async () => { await db.db.close(); });

test("a removed member's tasks can still change status; a new assignee must be a member", async () => {
  const { addTask, updateTask, removeProjectMember } = await svc();
  const id = await addProject(db.pool, "gp20", "GP20", "Acme", [{ id: "pm", canEdit: true }, { id: "dev" }]);
  const task = String(await addTask(id, { title: "Ship it", assigneeId: "dev" }, "pm"));
  await removeProjectMember(id, "dev", "pm");
  await updateTask(id, task, { status: "IN_PROGRESS" }, "pm");
  await updateTask(id, task, { status: "DONE" }, "pm");
  assert.equal((await db.pool.query(`SELECT status,assignee_id FROM project_task WHERE id=$1`, [task])).rows[0].status, "DONE");
  await assert.rejects(updateTask(id, task, { assigneeId: "gone" }, "pm"), /project member/);
  await assert.rejects(updateTask(id, task, { milestoneId: "99999" }, "pm"), /Milestone/);
});

test("edits sent together do not overwrite each other, and only changed fields are logged by name", async () => {
  const { updateProject, createProject } = await svc();
  const id = String(await createProject({ title: "Race", clientName: "Acme", description: "start", dueDate: "2027-01-10" }, "pm"));
  await Promise.all([updateProject(id, { title: "Race renamed" }, "pm"), updateProject(id, { description: "new text" }, "pm"), updateProject(id, { status: "ACTIVE" }, "pm")]);
  const row = (await db.pool.query(`SELECT title,description,status,due_date::text AS due FROM project WHERE id=$1`, [id])).rows[0];
  assert.deepEqual(row, { title: "Race renamed", description: "new text", status: "ACTIVE", due: "2027-01-10" });
  const logs = await activity(id, "project.updated");
  assert.deepEqual(logs.map((l) => l.fields).sort(), [["description"], ["title"]]);
  assert.deepEqual(await activity(id, "project.status_changed"), [{ from: "PLANNED", to: "ACTIVE" }]); // a status change has its own entry
  await updateProject(id, { title: "Race renamed" }, "pm"); // nothing changed: no entry
  assert.equal((await activity(id, "project.updated")).length, 2);
  await updateProject(id, { dueDate: "" }, "pm"); // clearing a date works
  assert.equal((await db.pool.query(`SELECT due_date FROM project WHERE id=$1`, [id])).rows[0].due_date, null);
  await assert.rejects(updateProject(id, { startDate: "2027-02-01", dueDate: "2027-01-01" }, "pm"), /follow start/);
});

test("completing a project stamps completed_at and reopening clears it", async () => {
  const { updateProject, createProject } = await svc();
  const id = String(await createProject({ title: "Finish me", clientName: "Acme" }, "pm"));
  const done = async () => (await db.pool.query(`SELECT completed_at FROM project WHERE id=$1`, [id])).rows[0].completed_at;
  await updateProject(id, { status: "COMPLETED" }, "pm");
  assert.ok(await done());
  assert.deepEqual(await activity(id, "project.completed"), [{ from: "PLANNED", to: "COMPLETED" }]);
  await updateProject(id, { status: "ACTIVE" }, "pm");
  assert.equal(await done(), null);
});

test("archived projects reject task, milestone and member writes", async () => {
  const { addTask, updateTask, deleteTask, addMilestone, updateMilestone, deleteMilestone, archiveProject, removeProjectMember } = await svc();
  const id = await addProject(db.pool, "gp21", "GP21", "Acme", [{ id: "pm", canEdit: true }]);
  const task = String(await addTask(id, { title: "T" }, "pm"));
  const milestone = String(await addMilestone(id, { title: "M" }, "pm"));
  await archiveProject(id, "pm");
  for (const run of [() => updateTask(id, task, { status: "DONE" }, "pm"), () => deleteTask(id, task, "pm"), () => addTask(id, { title: "x" }, "pm"), () => addMilestone(id, { title: "x" }, "pm"), () => updateMilestone(id, milestone, { title: "y" }, "pm"), () => deleteMilestone(id, milestone, "pm"), () => removeProjectMember(id, "pm", "pm")]) {
    await assert.rejects(run(), (e) => status(e) === 404);
  }
});

test("an archived project is listed and can be restored once, with its work intact", async () => {
  const { addTask, updateTask, archiveProject, listArchivedProjects, restoreProject } = await svc();
  const id = await addProject(db.pool, "gp22", "GP22", "Acme", [{ id: "pm", canEdit: true }]);
  const task = String(await addTask(id, { title: "Kept" }, "pm"));
  await assert.rejects(restoreProject(id, "pm"), (e) => status(e) === 404, "a live project has nothing to restore");
  await archiveProject(id, "pm");
  assert.ok((await listArchivedProjects()).some((p) => p.id === Number(id)));
  await restoreProject(id, "pm");
  assert.ok(!(await listArchivedProjects()).some((p) => p.id === Number(id)));
  await updateTask(id, task, { status: "DONE" }, "pm");
  assert.equal((await activity(id, "project.restored")).length, 1);
  await assert.rejects(restoreProject(id, "pm"), (e) => status(e) === 404);
});

test("task and milestone activity carries the title; deleting keeps the title", async () => {
  const { addTask, updateTask, deleteTask, addMilestone, updateMilestone, deleteMilestone } = await svc();
  const id = await addProject(db.pool, "gp21b", "GP21b", "Acme", [{ id: "pm", canEdit: true }]);
  const m = String(await addMilestone(id, { title: "Launch", dueDate: "2027-03-01" }, "pm"));
  const t = String(await addTask(id, { title: "Write copy", milestoneId: m }, "pm"));
  await updateTask(id, t, { status: "DONE" }, "pm");
  await updateMilestone(id, m, { title: "Go live" }, "pm");
  await deleteTask(id, t, "pm");
  await deleteMilestone(id, m, "pm");
  assert.equal((await activity(id, "task.created"))[0].title, "Write copy");
  assert.equal((await activity(id, "task.updated"))[0].title, "Write copy");
  assert.equal((await activity(id, "task.deleted"))[0].title, "Write copy");
  assert.equal((await activity(id, "milestone.created"))[0].title, "Launch");
  assert.equal((await activity(id, "milestone.updated"))[0].title, "Go live");
  assert.equal((await activity(id, "milestone.deleted"))[0].title, "Go live");
});

test("milestones: due date set, changed and cleared; deleting keeps the tasks without a milestone", async () => {
  const { addTask, addMilestone, updateMilestone, deleteMilestone } = await svc();
  const id = await addProject(db.pool, "gp24", "GP24", "Acme", [{ id: "pm", canEdit: true }]);
  const m = String(await addMilestone(id, { title: "Beta", dueDate: "2027-05-01", description: "d" }, "pm"));
  const due = async () => (await db.pool.query(`SELECT due_date::text AS d FROM project_milestone WHERE id=$1`, [m])).rows[0].d;
  assert.equal(await due(), "2027-05-01");
  await updateMilestone(id, m, { dueDate: "2027-05-09" }, "pm");
  assert.equal(await due(), "2027-05-09");
  await updateMilestone(id, m, { dueDate: null }, "pm");
  assert.equal(await due(), null);
  await assert.rejects(updateMilestone(id, m, { dueDate: "31/12/2027" }, "pm"), /YYYY-MM-DD/);
  await assert.rejects(addMilestone(id, { title: "  " }, "pm"), /required/);
  await assert.rejects(addMilestone(id, { title: "x".repeat(200) }, "pm"), /maximum/);
  const t = String(await addTask(id, { title: "Keep me", milestoneId: m }, "pm"));
  await deleteMilestone(id, m, "pm");
  assert.equal((await db.pool.query(`SELECT milestone_id FROM project_task WHERE id=$1`, [t])).rows[0].milestone_id, null);
});

test("task weight is 1 to 1000; a date-only due date is stored at UTC midnight and can be cleared", async () => {
  const { addTask, updateTask } = await svc();
  const id = await addProject(db.pool, "gp23", "GP23", "Acme", [{ id: "pm", canEdit: true }]);
  await assert.rejects(addTask(id, { title: "Heavy", weight: 1001 }, "pm"), /1 to 1000/);
  await assert.rejects(addTask(id, { title: "Zero", weight: 0 }, "pm"), /1 to 1000/);
  await assert.rejects(addTask(id, { title: "Frac", weight: 1.5 }, "pm"), /1 to 1000/);
  const t = String(await addTask(id, { title: "Weighty", weight: "40", dueAt: "2027-06-15" }, "pm"));
  const row = async () => (await db.pool.query(`SELECT weight, to_char(due_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI') AS due FROM project_task WHERE id=$1`, [t])).rows[0];
  assert.deepEqual(await row(), { weight: 40, due: "2027-06-15T00:00" });
  await updateTask(id, t, { weight: 1000 }, "pm");
  assert.equal((await row()).weight, 1000);
  await updateTask(id, t, { dueAt: "" }, "pm");
  assert.equal((await row()).due, null);
  await assert.rejects(updateTask(id, t, { weight: "abc" }, "pm"), /1 to 1000/);
});

test("assigned members can only change the status of their own tasks", async () => {
  const { addTask, updateTask } = await svc();
  const id = await addProject(db.pool, "gp20b", "GP20b", "Acme", [{ id: "pm", canEdit: true }, { id: "dev" }]);
  const mine = String(await addTask(id, { title: "Mine", assigneeId: "dev" }, "pm"));
  const other = String(await addTask(id, { title: "Other" }, "pm"));
  await updateTask(id, mine, { status: "BLOCKED" }, "dev", true);
  await assert.rejects(updateTask(id, mine, { title: "Renamed" }, "dev", true), (e) => status(e) === 403);
  await assert.rejects(updateTask(id, other, { status: "DONE" }, "dev", true), (e) => status(e) === 403);
});

test("project creation writes one financial summary; unknown or disabled people are refused clearly", async () => {
  const { createProject, setProjectMember } = await svc();
  const id = String(await createProject({ title: "Summary", clientName: "Acme" }, "pm"));
  assert.equal((await db.pool.query(`SELECT count(*)::int AS n FROM project_financial_summary WHERE project_id=$1`, [id])).rows[0].n, 1);
  await assert.rejects(setProjectMember(id, { userId: "nobody" }, "pm", "OWNER"), (e) => status(e) === 404 && /does not exist or has been disabled/.test((e as Error).message));
  await db.pool.query(`UPDATE app_user_role SET disabled_at=now() WHERE user_id='gone'`);
  await assert.rejects(setProjectMember(id, { userId: "gone" }, "pm", "OWNER"), /disabled/);
  await assert.rejects(createProject({ title: "Bad team", clientName: "Acme", memberIds: ["gone"] }, "pm"), /disabled/);
  assert.equal((await db.pool.query(`SELECT count(*)::int AS n FROM project WHERE title='Bad team'`)).rows[0].n, 0);
  await assert.rejects(createProject({ title: "Summary", clientName: "Acme" }, "pm"), (e) => status(e) === 409);
});
