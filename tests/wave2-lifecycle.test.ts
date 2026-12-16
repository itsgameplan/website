import { strict as assert } from "node:assert";
import { after, before, beforeEach, test } from "node:test";
import { addProject, addUser, enableAll } from "./helpers/seed";
import { addSuggestion } from "./helpers/intel";
import { ctx, installWave2, is, request, signInAs, type Db } from "./helpers/wave2";
import { DELIVERY_STATUSES, contractState, deploymentState, nextStatuses, type DeliveryStatus } from "@/lib/project-lifecycle";
import type { AppUser } from "@/lib/permissions";

/** Wave 2: delivery status moves, the project manager, and one progress figure everywhere. */
let db: Db;
const who = {} as Record<"boss" | "pm" | "pm2" | "dev", AppUser>;
let projects: typeof import("@/lib/projects");
before(async () => {
  enableAll();
  db = await installWave2();
  for (const [id, role] of [["boss", "ADMIN"], ["pm", "PROJECT_MANAGER"], ["pm2", "PROJECT_MANAGER"], ["dev", "MEMBER"]] as const) who[id] = await addUser(db.pool, id, role);
  projects = await import("@/lib/projects");
});
beforeEach(() => signInAs(null));
after(async () => { await db.db.close(); });

let seq = 0;
const make = () => addProject(db.pool, `life-${++seq}`, `Life ${seq}`, "Acme", [{ id: "pm", canEdit: true }, { id: "dev" }]);
const row = async (id: string) => (await db.pool.query(`SELECT * FROM project WHERE id=$1`, [id])).rows[0];
const log = async (id: string, like: string) => (await db.pool.query(`SELECT action,metadata FROM project_activity WHERE project_id=$1 AND action LIKE $2 ORDER BY id`, [id, like])).rows;

// written out here on purpose, so a change to the rules in lib/project-lifecycle.ts has to be made twice
const ALLOWED: Record<DeliveryStatus, DeliveryStatus[]> = {
  PLANNED: ["ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"], ACTIVE: ["PLANNED", "REVIEW", "ON_HOLD", "COMPLETED", "CANCELLED"], REVIEW: ["ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"],
  ON_HOLD: ["PLANNED", "ACTIVE", "REVIEW", "CANCELLED"], COMPLETED: ["ACTIVE", "REVIEW"], CANCELLED: ["PLANNED", "ACTIVE"],
};

test("every status move: the allowed ones are saved and logged with both ends, the others are refused", async () => {
  const id = await make();
  for (const from of DELIVERY_STATUSES) for (const to of DELIVERY_STATUSES) {
    if (from === to) continue;
    await db.pool.query(`UPDATE project SET status=$2,completed_at=CASE WHEN $2='COMPLETED' THEN now() END WHERE id=$1`, [id, from]);
    await db.pool.query(`DELETE FROM project_activity WHERE project_id=$1`, [id]);
    const name = `${from} to ${to}`, allowed = ALLOWED[from].includes(to);
    assert.equal(nextStatuses(from, true).includes(to), allowed, name);
    const move = projects.updateProject(id, { status: to }, "boss", { admin: true });
    if (!allowed) {
      await assert.rejects(move, is(409), name);
      assert.equal((await row(id)).status, from, name);
      assert.deepEqual(await log(id, "%"), [], name);
      continue;
    }
    await move;
    const saved = await row(id);
    assert.deepEqual([saved.status, saved.completed_at !== null], [to, to === "COMPLETED"], name);
    assert.deepEqual(await log(id, "%"), [{ action: to === "COMPLETED" ? "project.completed" : "project.status_changed", metadata: { from, to } }], name);
  }
  await assert.rejects(projects.updateProject(id, { status: "ARCHIVED" }, "boss", { admin: true }), is(400));
});

test("only admins reopen a cancelled project, also through the route", async () => {
  const id = await make();
  await projects.updateProject(id, { status: "CANCELLED" }, "pm");
  assert.deepEqual(nextStatuses("CANCELLED", false), []);
  await assert.rejects(projects.updateProject(id, { status: "ACTIVE" }, "pm"), is(403));
  const route = await import("@/app/api/admin/projects/[id]/route");
  const patch = (body: object) => route.PATCH(request("PATCH", body), ctx({ id }));
  signInAs(who.pm);
  assert.equal((await patch({ status: "ACTIVE" })).status, 403);
  assert.equal((await patch({ status: "ACTIVE", admin: true, undo: true })).status, 403, "the body cannot claim admin or undo");
  assert.equal((await patch({ title: "Renamed while cancelled" })).status, 200);
  signInAs(who.dev);
  assert.equal((await patch({ status: "ACTIVE" })).status, 403);
  signInAs(who.boss);
  assert.equal((await patch({ status: "ACTIVE" })).status, 200);
  assert.equal((await row(id)).status, "ACTIVE");
});

test("a change made on an outdated screen is a 409 and saves nothing", async () => {
  const id = await make(), title = `Life ${seq}`;
  await projects.updateProject(id, { status: "REVIEW", expectedStatus: "ACTIVE" }, "pm");
  await assert.rejects(projects.updateProject(id, { status: "ON_HOLD", expectedStatus: "ACTIVE", title: "Lost" }, "pm"), is(409));
  const p = await row(id);
  assert.deepEqual([p.status, p.title], ["REVIEW", title]);
});

test("contract and deployment states are named from what is recorded", () => {
  const c = { value_minor: "0", monthly_minor: "0", document_id: null, signature_date: null };
  assert.deepEqual([contractState(null), contractState(c), contractState({ ...c, value_minor: "5" }), contractState({ ...c, document_id: "1" }), contractState({ ...c, signature_date: "2026-01-01" }), contractState({ ...c, document_id: "1", signature_date: "2026-01-01" })],
    ["MISSING", "MISSING", "UNSIGNED", "UNSIGNED", "NO_DOCUMENT", "SIGNED"]);
  assert.deepEqual([[null, null], ["s", null], ["s", "p"], [null, "p"]].map(([staging_url, production_url]) => deploymentState({ staging_url, production_url })), ["NONE", "STAGING", "LIVE", "LIVE"]);
});

test("a manager who leaves the team or loses edit rights is no longer the manager", async () => {
  const manager = async (id: string) => (await row(id)).manager_id;
  const id = await make();
  const assign = () => projects.updateProject(id, { managerId: "pm2" }, "boss", { admin: true });
  await assign();
  assert.equal(await manager(id), "pm2");
  await projects.removeProjectMember(id, "pm2", "boss");
  assert.equal(await manager(id), null);
  await assign();
  await projects.setProjectMember(id, { userId: "pm2", canEdit: false }, "boss", "ADMIN");
  assert.equal(await manager(id), null);
  await assign();
  await projects.updateProject(id, { memberIds: ["pm", "dev"] }, "boss", { admin: true });
  assert.equal(await manager(id), null);
  await assign();
  await projects.updateProject(id, { managerId: "" }, "boss", { admin: true });
  assert.equal(await manager(id), null);
  assert.equal((await db.pool.query(`SELECT can_edit FROM project_member WHERE project_id=$1 AND user_id='pm2'`, [id])).rows[0].can_edit, true, "clearing the manager leaves their access alone");
  await assert.rejects(projects.updateProject(id, { managerId: "dev" }, "boss", { admin: true }), is(400));
});

test("naming the same manager in a save that changes the team keeps them as manager and on the team", async () => {
  const id = await make();
  await projects.updateProject(id, { managerId: "pm2" }, "boss", { admin: true });
  await projects.updateProject(id, { memberIds: ["pm"], managerId: "pm2" }, "boss", { admin: true });
  assert.equal((await row(id)).manager_id, "pm2");
  assert.equal((await db.pool.query(`SELECT 1 FROM project_member WHERE project_id=$1 AND user_id='pm2'`, [id])).rowCount, 1);
});

test("a manager whose role is changed to member does not stay the manager once their edit rights are taken away", async () => {
  const id = await make();
  await addUser(db.pool, "demoted", "PROJECT_MANAGER");
  await projects.updateProject(id, { managerId: "demoted" }, "boss", { admin: true });
  await (await import("@/lib/admins")).changeRole(who.boss, "demoted", "MEMBER");
  await projects.setProjectMember(id, { userId: "demoted", canEdit: false }, "boss", "ADMIN");
  assert.equal((await row(id)).manager_id, null);
});

test("16 progress is the same number in the list, the project, the dashboard and the client portal", async () => {
  const { listProjects, getProject, dashboardData } = await import("@/lib/workspace-read");
  const contacts = await import("@/lib/contacts"), portal = await import("@/lib/client-portal");
  const scope = { userId: "pm", admin: false };
  const start = await make();
  await contacts.addContact(start, "pm", { name: "C", email: "c@client.example" });
  const granted = await portal.grantPortalAccess(start, (await contacts.listContacts(start))[0].id, "pm");
  const login = await portal.clientLogin("c@client.example", granted.password!);
  const client = (await portal.sessionClient(login.kind === "client" ? login.token : ""))!;
  // [done weight, open weight, expected]; 1/8 = 12.5 and 5/8 = 62.5 round up, 29/200 = 14.5 is where floating point slips
  for (const [done, open, expected] of [[1, 7, 13], [5, 3, 63], [29, 171, 15], [1, 2, 33], [3, 0, 100], [0, 4, 0], [0, 0, null]] as const) {
    const id = await make(), search = `life-${seq}`;
    await db.pool.query(`INSERT INTO project_client(project_id,client_id) VALUES($1,$2)`, [id, granted.clientId]);
    const milestoneId = await projects.addMilestone(id, { title: "M", dueDate: "2027-01-01" }, "pm");
    if (done) await projects.addTask(id, { title: "d", weight: done, status: "DONE", milestoneId }, "pm");
    if (open) await projects.addTask(id, { title: "o", weight: open, milestoneId }, "pm");
    await db.pool.query(`UPDATE project SET updated_at=now()+interval '1 hour' WHERE id=$1`, [id]); // the dashboard shows the latest few
    const number = Number(id), page = await getProject(id), seen = await portal.clientProject(client, id), board = await dashboardData(scope);
    const all = {
      list: (await listProjects(scope, new URLSearchParams({ search }))).projects.find((p) => p.id === number)!.progress,
      page: page.project.progress, dashboard: board.projects.find((p) => p.id === number)!.progress, portal: seen.project.progress,
      home: (await portal.clientHome(client)).projects.find((p) => p.id === id)!.progress,
      pageMilestone: page.milestones[0].progress, portalMilestone: seen.milestones[0].progress,
    };
    assert.deepEqual(all, Object.fromEntries(Object.keys(all).map((k) => [k, expected])), `${done}/${done + open}`);
  }
});

// the screens' own use of this (tab clicks, Back, reload) is checked in the browser
test("17 changing a tab or filter keeps the rest of the address", async () => {
  const { nextUrl } = await import("@/components/admin/url-state");
  const at = "https://x.example/admin/projects/7?tab=tasks&status=DONE&from=list#task-3";
  assert.equal(nextUrl(at, { tab: "financials" }), "/admin/projects/7?tab=financials&status=DONE&from=list#task-3");
  assert.equal(nextUrl(at, { status: "", tab: null }), "/admin/projects/7?from=list#task-3");
});

test("18 approving and undoing an AI status suggestion works, including COMPLETED back to PLANNED", async () => {
  const { approveSuggestion, revertSuggestion } = await import("@/lib/intelligence/suggestions");
  for (const [from, to] of [["PLANNED", "COMPLETED"], ["ACTIVE", "ON_HOLD"], ["ON_HOLD", "ACTIVE"]] as const) {
    const id = await make();
    await db.pool.query(`UPDATE project SET status=$2 WHERE id=$1`, [id, from]);
    const s = await addSuggestion(db.pool, id, { type: "CHANGE_PROJECT_STATUS", payload: { status: to }, snapshot: { status: from } });
    const applied = await approveSuggestion(who.pm, s);
    assert.deepEqual([applied.status, applied.error, (await row(id)).status], ["APPLIED", null, to]);
    assert.deepEqual(await revertSuggestion(who.pm, s), { reverted: true });
    const p = await row(id);
    assert.deepEqual([p.status, p.completed_at], [from, null]);
    assert.equal((await log(id, "project.%")).length, 2);
  }
  const id = await make();
  await projects.updateProject(id, { status: "COMPLETED" }, "pm");
  await assert.rejects(projects.updateProject(id, { status: "PLANNED" }, "pm"), is(409), "the same step by hand is refused");
  await projects.updateProject(id, { status: "PLANNED" }, "pm", { undo: true });
  assert.equal((await row(id)).status, "PLANNED");
});

test("18b an admin who approves a suggestion to reopen a cancelled project reopens it", async () => {
  const { approveSuggestion } = await import("@/lib/intelligence/suggestions");
  const id = await make();
  await projects.updateProject(id, { status: "CANCELLED" }, "pm");
  const s = await addSuggestion(db.pool, id, { type: "CHANGE_PROJECT_STATUS", payload: { status: "ACTIVE" }, snapshot: { status: "CANCELLED" } });
  const applied = await approveSuggestion(who.boss, s);
  assert.deepEqual([applied.status, applied.error, (await row(id)).status], ["APPLIED", null, "ACTIVE"]);
});

test("19 creating a project without any of the new fields works as before", async () => {
  const id = String(await projects.createProject({ title: "Plain Project", clientName: "Acme", memberIds: ["dev"] }, "pm"));
  const p = await row(id);
  assert.deepEqual([p.slug, p.status, p.priority, p.service_status, p.manager_id, p.folder_id, p.completed_at, p.created_by], ["plain-project", "PLANNED", "NORMAL", "NONE", null, null, null, "pm"]);
  assert.deepEqual((await db.pool.query(`SELECT user_id,can_edit FROM project_member WHERE project_id=$1 ORDER BY 1`, [id])).rows, [{ user_id: "dev", can_edit: false }, { user_id: "pm", can_edit: true }]);
  assert.deepEqual((await log(id, "%")).map((a) => a.action), ["project.created"]);
  const { getProject } = await import("@/lib/workspace-read");
  const page = await getProject(id);
  assert.deepEqual([page.accepted_demo, page.manager, page.service_status, page.completed_at], [null, null, "NONE", null]);
  await assert.rejects(projects.createProject({ title: "Plain Project", clientName: "Acme" }, "pm"), is(409));
});
