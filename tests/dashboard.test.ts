import { strict as assert } from "node:assert";
import { after, before, describe, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";
import { addUser } from "./helpers/seed";

/**
 * Dashboard and project-list reads on an in-process Postgres (lib/workspace-read.ts). The clock is fixed:
 * now = 2026-06-10 10:00 UTC, which is 13:00 on 2026-06-10 in the workspace zone (Africa/Cairo, UTC+3 in summer).
 */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let read: typeof import("@/lib/workspace-read");
const NOW = new Date("2026-06-10T10:00:00Z");
const admin = { userId: "adm", admin: true };
const q = (text: string, params: unknown[] = []) => db.pool.query(text, params);

async function project(slug: string, status: string, due: string | null, members: string[] = ["adm"]) {
  const { rows } = await q(`INSERT INTO project(slug,title,client_name,status,due_date) VALUES($1,$2,'Client',$3,$4) RETURNING id`, [slug, `Project ${slug}`, status, due]);
  const id = String(rows[0].id);
  for (const m of members) await q(`INSERT INTO project_member(project_id,user_id) VALUES($1,$2)`, [id, m]);
  return id;
}
async function task(projectId: string, over: { status?: string; weight?: number; due?: string | null; assignee?: string | null; milestone?: string | null } = {}) {
  const { rows } = await q(`INSERT INTO project_task(project_id,title,status,weight,due_at,assignee_id,milestone_id) VALUES($1,'Task',$2,$3,$4,$5,$6) RETURNING id`,
    [projectId, over.status ?? "TODO", over.weight ?? 1, over.due ?? null, over.assignee ?? null, over.milestone ?? null]);
  return String(rows[0].id);
}
async function milestone(projectId: string, title: string, due: string | null) {
  const { rows } = await q(`INSERT INTO project_milestone(project_id,title,due_date) VALUES($1,$2,$3) RETURNING id`, [projectId, title, due]);
  return String(rows[0].id);
}

const ids: Record<string, string> = {};
before(async () => {
  db = await installTestDatabase();
  const { DEMOS_SCHEMA, PROJECT_DEMO_SCHEMA } = await import("@/lib/demos-schema");
  await db.db.exec(DEMOS_SCHEMA); await db.db.exec(PROJECT_DEMO_SCHEMA);
  read = await import("@/lib/workspace-read");
  await addUser(db.pool, "adm", "ADMIN", "Ada Admin");
  await addUser(db.pool, "mem", "MEMBER", "Max Member");
  ids.A = await project("a", "ACTIVE", "2026-06-01", ["adm", "mem"]);     // overdue
  ids.B = await project("b", "COMPLETED", "2026-05-01", ["adm", "mem"]);   // finished: never overdue, its work is not open
  ids.C = await project("c", "CANCELLED", "2026-05-02");
  ids.D = await project("d", "ACTIVE", null);                              // no tasks
  ids.E = await project("e", "ACTIVE", "2026-06-10");                      // due today: not overdue yet
  ids.F = await project("f", "PLANNED", "2026-06-09");                     // overdue by one day
  await task(ids.A, { status: "DONE", weight: 3 });
  await task(ids.A, { status: "TODO", weight: 1, due: "2026-06-12T09:00:00Z", assignee: "mem" });
  await task(ids.E, { status: "DONE", weight: 2 });
  await task(ids.C, { status: "TODO", weight: 5, due: "2026-06-11T09:00:00Z" });
  await task(ids.B, { status: "TODO", weight: 1, due: "2026-06-11T09:00:00Z", assignee: "mem" });
  for (let i = 0; i < 25; i++) await task(ids.E, { status: "IN_PROGRESS", due: "2026-06-11T09:00:00Z" });
  // milestones: late + unfinished (A), finished (A), no tasks (E), belongs to a completed project (B)
  const mLate = await milestone(ids.A, "Late one", "2026-06-05");
  await task(ids.A, { status: "TODO", weight: 2, milestone: mLate });
  await task(ids.A, { status: "DONE", weight: 2, milestone: mLate });
  const mDone = await milestone(ids.A, "Finished", "2026-06-20");
  await task(ids.A, { status: "DONE", weight: 1, milestone: mDone });
  await milestone(ids.E, "No tasks yet", "2026-06-12");
  const mClosed = await milestone(ids.B, "Closed project", "2026-06-11");
  await task(ids.B, { status: "TODO", milestone: mClosed });
  // activity: 00:30 on 10 June in Cairo is still 9 June in UTC
  await q(`INSERT INTO project_activity(project_id,actor_id,action,created_at) VALUES($1,'adm','task.created','2026-06-09T21:30:00Z'),($1,'adm','task.created','2026-06-09T20:30:00Z'),($1,'adm','task.created','2026-05-01T10:00:00Z')`, [ids.A]);
});
after(async () => { await db.db.close(); });

describe("dashboard", () => {
  test("overdue is one definition: the tile equals the list total, and finished or due-today projects are not in it", async () => {
    const d = await read.dashboardData(admin, NOW);
    const list = await read.listProjects(admin, new URLSearchParams({ overdue: "1" }), NOW);
    assert.equal(d.summary.overdue, 2);
    assert.equal(list.total, d.summary.overdue);
    assert.deepEqual(list.projects.map((p) => p.title).sort(), ["Project a", "Project f"]);
    assert.equal(d.total, 6);
    assert.equal((await read.listProjects(admin, new URLSearchParams({ overdue: "0" }), NOW)).total, 6);
    await assert.rejects(read.listProjects(admin, new URLSearchParams({ overdue: "maybe" }), NOW), /overdue/i);
  });

  test("overdue follows the workspace day, not UTC", async () => {
    // 20:30 UTC on 9 June is 23:30 in Cairo: F (due 9 June) is due today, not overdue
    assert.equal((await read.dashboardData(admin, new Date("2026-06-09T20:30:00Z"))).summary.overdue, 1);
    // 23:30 UTC is already 02:30 on 10 June in Cairo: F is overdue, E (due 10 June) is due today
    assert.equal((await read.dashboardData(admin, new Date("2026-06-09T23:30:00Z"))).summary.overdue, 2);
  });

  test("portfolio progress averages only projects that have tasks and are not cancelled, and says how many", async () => {
    const { summary } = await read.dashboardData(admin, NOW);
    // A: 6 of 9 weight = 67%; B (completed, unfinished tasks): 0%; E: 25 open + 2 done = 7%; cancelled C and task-less D are left out
    assert.equal(summary.progress_projects, 3);
    const cards = Object.fromEntries((await read.listProjects(admin, new URLSearchParams({ pageSize: "100" }), NOW)).projects.map((p) => [p.slug, p.progress]));
    assert.equal(cards.a, 67);
    assert.equal(cards.b, 0);
    assert.equal(cards.d, null);
    assert.equal(cards.e, 7);
    assert.equal(summary.overall_progress, Math.round((67 + 0 + 7) / 3));
  });

  test("a portfolio with no tasks anywhere has no progress figure (null, not 0%)", async () => {
    const none = await read.dashboardData({ userId: "nobody", admin: false }, NOW);
    assert.equal(none.summary.overall_progress, null);
    assert.equal(none.summary.progress_projects, 0);
    assert.equal(none.total, 0);
  });

  test("due tasks skip completed and cancelled projects, and the pill carries the true total while the list stops at 20", async () => {
    const d = await read.dashboardData(admin, NOW);
    assert.equal(d.dueTasks.length, 20);
    assert.equal(d.dueTasksTotal, 26); // A's open task + 25 on E; B (completed) and C (cancelled) are not counted
    assert.ok(d.dueTasks.every((t) => !["Project b", "Project c"].includes(t.project_title)));
    assert.equal(d.dueTasks[0].due_at, "2026-06-11T09:00:00.000Z"); // earliest first
  });

  test("my tasks: assigned to me, open, in open projects only; totals are real", async () => {
    const d = await read.dashboardData({ userId: "mem", admin: false }, NOW);
    assert.equal(d.myTasksTotal, 1); // the one on completed project B is not open work
    assert.equal(d.myTasks[0].project_title, "Project a");
    assert.equal(d.total, 2); // a member sees A and B only
    assert.equal(d.dueTasksTotal, 1);
    assert.ok(d.recentActivity.every((a) => ["Project a", "Project b"].includes(a.project_title)));
  });

  test("next milestones: nearest unfinished first, late ones marked, finished ones and closed projects left out, weights not counts", async () => {
    const d = await read.dashboardData(admin, NOW);
    assert.deepEqual(d.nextMilestones.map((m) => [m.title, m.state]), [["Late one", "late"], ["No tasks yet", "no_tasks"]]);
    assert.equal(d.nextMilestonesTotal, 2);
    const late = d.nextMilestones[0];
    assert.deepEqual([late.total_weight, late.done_weight, late.progress, late.task_count, late.done_count], [4, 2, 50, 2, 1]);
    assert.equal(d.nextMilestones[1].progress, null);
    const later = await read.dashboardData(admin, new Date("2026-07-20T10:00:00Z"));
    assert.deepEqual(later.nextMilestones.map((m) => m.state), ["late", "late"]);
  });

  test("activity per day uses the workspace day and always has 14 days", async () => {
    const d = await read.dashboardData(admin, NOW);
    assert.equal(d.activityByDay.length, 14);
    assert.equal(d.activityByDay[0].day, "2026-05-28");
    assert.equal(d.activityByDay[13].day, "2026-06-10");
    const by = Object.fromEntries(d.activityByDay.map((x) => [x.day, x.count]));
    assert.equal(by["2026-06-09"], 1);
    assert.equal(by["2026-06-10"], 1); // 21:30 UTC is already 10 June in Cairo
    assert.equal(d.activityByDay.reduce((n, x) => n + x.count, 0), 2); // the 1 May entry is outside the window
  });
});

describe("project list, folders and project page", () => {
  test("filters and paging return the real total", async () => {
    const all = await read.listProjects(admin, new URLSearchParams({ pageSize: "2", page: "2" }), NOW);
    assert.equal(all.total, 6);
    assert.equal(all.projects.length, 2);
    assert.equal((await read.listProjects(admin, new URLSearchParams({ status: "ACTIVE" }), NOW)).total, 3);
    assert.equal((await read.listProjects(admin, new URLSearchParams({ page: "9" }), NOW)).total, 6); // past the end: still reports the total
    assert.equal((await read.listProjects(admin, new URLSearchParams({ search: "100%" }), NOW)).total, 0); // % is literal
    assert.equal((await read.listProjects({ userId: "mem", admin: false }, new URLSearchParams(), NOW)).total, 2);
  });

  test("folders: a member only gets folders holding a project they can see; managers get every folder", async () => {
    await q(`INSERT INTO project_folder(name) VALUES('Secret client'),('Shared client')`);
    const [secret, shared] = (await q(`SELECT id FROM project_folder ORDER BY id`)).rows.map((r) => String(r.id));
    await q(`UPDATE project SET folder_id=$1 WHERE id=$2`, [secret, ids.F]); // F: mem is not a member
    await q(`UPDATE project SET folder_id=$1 WHERE id=$2`, [shared, ids.A]); // A: mem is a member
    const asMember = await read.listFolders({ userId: "mem", admin: false }, false);
    assert.deepEqual(asMember.folders.map((f) => f.name), ["Shared client"]);
    assert.equal(JSON.stringify(asMember).includes("Secret client"), false);
    assert.equal(asMember.total, 2);
    const asManager = await read.listFolders({ userId: "mem", admin: false }, true);
    assert.deepEqual(asManager.folders.map((f) => [f.name, f.count]), [["Secret client", 0], ["Shared client", 1]]);
    const asAdmin = await read.listFolders(admin, true);
    assert.deepEqual(asAdmin.folders.map((f) => [f.name, f.count]), [["Secret client", 1], ["Shared client", 1]]);
    assert.equal(asAdmin.unfiled, 4);
    assert.deepEqual(asAdmin.folders[1].items.map((i) => i.title), ["Project a"]);
  });

  test("the project page reports milestone progress by weight next to the counts", async () => {
    const detail = await read.getProject(ids.A);
    assert.equal(detail.project.progress, 67);
    const m = detail.milestones.find((x) => x.title === "Late one")!;
    assert.deepEqual([m.task_count, m.done_count, m.total_weight, m.done_weight, m.progress], [2, 1, 4, 2, 50]);
    assert.equal(detail.milestones.find((x) => x.title === "Finished")!.progress, 100);
    await assert.rejects(read.getProject("999"), /not found/i);
  });
});
