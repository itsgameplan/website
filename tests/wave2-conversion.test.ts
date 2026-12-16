import { strict as assert } from "node:assert";
import { after, before, beforeEach, test } from "node:test";
import { addUser } from "./helpers/seed";
import { addDemo, addGuest, ctx, installWave2, is, n, request, signInAs, type Db } from "./helpers/wave2";
import type { AppUser } from "@/lib/permissions";

/** Wave 2: a won demo becomes a project. Runs the real service and, for access, the real route handlers (see helpers/wave2). */
let db: Db;
const who = {} as Record<"boss" | "sally" | "sam" | "pm" | "pm2" | "fin" | "dev", AppUser>;
let convertDemo: typeof import("@/lib/demo-conversion").convertDemo;
let route: typeof import("@/app/api/admin/demos/[id]/convert/route");

before(async () => {
  db = await installWave2();
  for (const [id, role] of [["boss", "ADMIN"], ["sally", "SALES"], ["sam", "SALES"], ["pm", "PROJECT_MANAGER"], ["pm2", "PROJECT_MANAGER"], ["fin", "FINANCE"], ["dev", "MEMBER"]] as const) who[id] = await addUser(db.pool, id, role);
  ({ convertDemo } = await import("@/lib/demo-conversion"));
  route = await import("@/app/api/admin/demos/[id]/convert/route");
});
beforeEach(() => signInAs(null));
after(async () => { await db.db.close(); });

const TABLES = ["project", "project_member", "project_activity", "project_folder", "project_notification", "project_financial_summary", "project_conversion", "project_contact", "project_demo_link", "client_account", "project_client"];
const snapshot = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await n(db, `SELECT count(*) FROM ${t}`)])));
const projectRow = async (id: number) => (await db.pool.query(`SELECT * FROM project WHERE id=$1`, [id])).rows[0];
const folder = async (name: string) => String((await db.pool.query(`INSERT INTO project_folder(name) VALUES($1) RETURNING id`, [name])).rows[0].id);

test("01 a salesperson converts a demo they own into a project", async () => {
  const demo = await addDemo(db, "Nile shop", "sally");
  signInAs(who.sally);
  const options = await (await route.GET(request(), ctx({ id: demo }))).json();
  assert.equal(options.projectId, null);
  assert.ok(!JSON.stringify(options.staff).includes("@"), "staff are offered without their email addresses");
  // the form cannot set what is not the salesperson's to set
  const res = await route.POST(request("POST", { title: "Nile Shop", clientName: "Nile", status: "COMPLETED", productionUrl: "https://live.example.com", priority: "HIGH" }), ctx({ id: demo }));
  assert.equal(res.status, 201);
  const { projectId, created } = await res.json();
  assert.equal(created, true);
  const p = await projectRow(projectId);
  assert.deepEqual([p.title, p.client_name, p.slug, p.status, p.priority, p.production_url, p.staging_url, p.description, p.created_by], ["Nile Shop", "Nile", "nile-shop", "PLANNED", "NORMAL", null, "https://demo.example.com/", "As shown", "sally"]);
  const record = (await db.pool.query(`SELECT * FROM project_conversion WHERE project_id=$1`, [projectId])).rows[0];
  assert.deepEqual([String(record.demo_id), record.accepted_title, record.converted_by], [demo, "Nile shop", "sally"]);
  assert.equal((await (await route.GET(request(), ctx({ id: demo }))).json()).projectId, projectId);
});

test("02 repeating the conversion returns the same project and adds no rows", async () => {
  const demo = await addDemo(db, "Again", "sally");
  const input = { title: "Again", clientName: "Acme", newFolderName: "Again folder", managerId: "pm", memberIds: ["dev"], contactName: "Ann", contactEmail: "ann@acme.example" };
  const first = await convertDemo(demo, input, who.sally);
  assert.equal(first.created, true);
  const counts = await snapshot();
  assert.deepEqual(await convertDemo(demo, input, who.sally), { projectId: first.projectId, created: false });
  assert.deepEqual(await convertDemo(demo, { title: "Other", clientName: "Other", newFolderName: "Other folder", memberIds: ["pm2"] }, who.boss), { projectId: first.projectId, created: false });
  signInAs(who.sally);
  assert.equal((await route.POST(request("POST", input), ctx({ id: demo }))).status, 200);
  assert.deepEqual(await snapshot(), counts);
  assert.equal(await n(db, `SELECT count(*) FROM project_activity WHERE project_id=$1 AND action='demo.converted'`, [first.projectId]), 1);
  assert.equal(await n(db, `SELECT count(*) FROM project_financial_summary WHERE project_id=$1`, [first.projectId]), 1);
});

// PGlite has one connection and the test pool serialises transactions, so this shows the outcome of calls made together,
// not a real lock race. The race on separate connections is run apart from this suite; the unique demo_id is checked here.
test("03 conversions started together make one project", async () => {
  const demo = await addDemo(db, "Together", "sally");
  const before = await n(db, `SELECT count(*) FROM project`);
  const results = await Promise.all(Array.from({ length: 5 }, (_, i) => convertDemo(demo, { title: `Together ${i}`, clientName: "Acme" }, i % 2 ? who.boss : who.sally)));
  assert.equal(new Set(results.map((r) => r.projectId)).size, 1);
  assert.equal(results.filter((r) => r.created).length, 1);
  assert.equal(await n(db, `SELECT count(*) FROM project`), before + 1);
  const other = await n(db, `SELECT min(id) FROM project`);
  await assert.rejects(db.pool.query(`INSERT INTO project_conversion(project_id,demo_id,accepted_title,accepted_url) VALUES($1,$2,'x','x')`, [other, demo]), (e) => (e as { code?: string }).code === "23505");
});

test("04 nobody but the owner and admins can convert, at the route and in the service", async () => {
  const demo = await addDemo(db, "Guarded", "sally"), unowned = await addDemo(db, "Unowned", null);
  const input = { title: "Guarded", clientName: "Acme" };
  const counts = await snapshot();
  for (const [user, code] of [["sam", 404], ["pm", 403], ["fin", 403], ["dev", 403]] as const) {
    signInAs(who[user]);
    assert.equal((await route.POST(request("POST", input), ctx({ id: demo }))).status, code, `${user} POST`);
    assert.equal((await route.GET(request(), ctx({ id: demo }))).status, code, `${user} GET`);
    await assert.rejects(convertDemo(demo, input, who[user]), is(404), `${user} service`);
  }
  signInAs(null);
  assert.equal((await route.POST(request("POST", input), ctx({ id: demo }))).status, 401);
  signInAs(who.sally);
  assert.equal((await route.POST(request("POST", input), ctx({ id: unowned }))).status, 404, "a demo without an owner is for admins");
  assert.equal((await route.POST(request("POST", input, "https://evil.example"), ctx({ id: demo }))).status, 403, "another site");
  for (const id of ["0", "x", "999999", "1; DROP"]) assert.equal((await route.POST(request("POST", input), ctx({ id }))).status, 404);
  await db.pool.query(`UPDATE app_user_role SET disabled_at=now() WHERE user_id='sally'`);
  assert.equal((await route.POST(request("POST", input), ctx({ id: demo }))).status, 403, "a disabled salesperson");
  await db.pool.query(`UPDATE app_user_role SET disabled_at=NULL WHERE user_id='sally'`);
  assert.deepEqual(await snapshot(), counts);
  signInAs(who.boss);
  assert.equal((await route.POST(request("POST", input), ctx({ id: unowned }))).status, 201);
});

test("04b demo access: salespeople see and change only their own demos, guests and folders", async () => {
  const access = await import("@/lib/demo-access");
  const { canUseDemos } = await import("@/lib/permissions");
  assert.deepEqual(Object.values(who).filter(canUseDemos).map((u) => u.id), ["boss", "sally", "sam"]);
  assert.deepEqual([access.demoScope(who.boss), access.demoScope(who.sally)], [null, "sally"]);
  assert.equal(access.ownsDemo(who.sally, null), false);
  assert.equal(access.ownsDemo(who.pm, "pm"), false, "ownership alone is not enough after a change of role");
  const folderId = Number((await db.pool.query(`INSERT INTO demo_folder(name) VALUES('Sam only') RETURNING id`)).rows[0].id);
  const mine = await addDemo(db, "Mine", "sally"), theirs = await addDemo(db, "Theirs", "sam", { folder: folderId });
  await addGuest(db, theirs, "t@guest.example");
  const guest = String(await n(db, `SELECT id FROM demo_guest WHERE demo_id=$1`, [theirs]));
  signInAs(who.sally);
  assert.equal((await access.requireDemo(request("PATCH"), mine, { write: true })).id, "sally");
  await assert.rejects(access.requireDemo(request(), theirs), is(404));
  await assert.rejects(access.requireDemoGuest(request("DELETE"), guest), is(404));
  await assert.rejects(access.assertFolderAllowed(who.sally, String(folderId)), is(404));
  await access.assertFolderAllowed(who.sam, String(folderId));
  const { listDemoFolders } = await import("@/lib/demo-folders");
  assert.ok(!(await listDemoFolders("sally")).folders.some((f) => f.name === "Sam only"));
  assert.ok((await listDemoFolders("sam")).folders.some((f) => f.name === "Sam only" && f.count === 1));
  signInAs(who.pm);
  await assert.rejects(access.requireDemos(request()), is(403));
});

test("05 the demo and its guests stay as they were, the accepted record is a copy, and the demo cannot be deleted", async () => {
  const demo = await addDemo(db, "Frozen", "sally");
  await addGuest(db, demo, "g@frozen.example");
  const read = async () => [(await db.pool.query(`SELECT * FROM demo WHERE id=$1`, [demo])).rows, (await db.pool.query(`SELECT * FROM demo_guest WHERE demo_id=$1`, [demo])).rows];
  const before = await read();
  const { projectId } = await convertDemo(demo, { title: "Frozen", clientName: "Acme" }, who.sally);
  assert.deepEqual(await read(), before);
  await db.pool.query(`UPDATE demo SET title='Changed',url='https://changed.example.com',description='New',image_key=NULL WHERE id=$1`, [demo]);
  const record = (await db.pool.query(`SELECT accepted_title,accepted_url,accepted_description,accepted_image_key FROM project_conversion WHERE demo_id=$1`, [demo])).rows[0];
  assert.deepEqual(record, { accepted_title: "Frozen", accepted_url: "https://demo.example.com/", accepted_description: "As shown", accepted_image_key: "demos/cover.webp" });
  const { getProject } = await import("@/lib/workspace-read");
  const shown = (await getProject(String(projectId))).accepted_demo!;
  assert.deepEqual([shown.title, shown.url, shown.converted_by], ["Frozen", "https://demo.example.com/", "sally"]);
  await assert.rejects(db.pool.query(`DELETE FROM demo WHERE id=$1`, [demo]), (e) => ["23503", "23001"].includes((e as { code: string }).code));
  assert.equal(await n(db, `SELECT count(*) FROM demo WHERE id=$1`, [demo]), 1);
});

test("06 the project goes into the chosen folder; a new folder name creates or reuses one", async () => {
  const chosen = await folder("Retail"), hidden = await folder("Another client");
  const inside = await projectRow((await convertDemo(await addDemo(db, "F zero", "sally"), { title: "F zero", clientName: "Acme", newFolderName: "Retail" }, who.sally)).projectId);
  assert.equal(String(inside.folder_id), chosen);
  const run = async (title: string, extra: object) => projectRow((await convertDemo(await addDemo(db, title, "sally"), { title, clientName: "Acme", ...extra }, who.sally)).projectId);
  assert.equal(String((await run("F one", { folderId: chosen })).folder_id), chosen);
  const made = await run("F two", { newFolderName: "  Food   and drink " });
  assert.equal((await db.pool.query(`SELECT name,created_by FROM project_folder WHERE id=$1`, [made.folder_id])).rows[0].name, "Food and drink");
  assert.equal((await run("F three", { newFolderName: "FOOD AND DRINK" })).folder_id, made.folder_id);
  assert.equal(String((await run("F four", { newFolderName: "retail" })).folder_id), chosen);
  assert.equal((await run("F five", {})).folder_id, null);
  await assert.rejects(run("F six", { folderId: "999999" }), is(404));
  // a folder's name can be a client's name: salespeople see and choose only folders holding a project they are on
  await assert.rejects(run("F eight", { folderId: hidden }), is(404));
  const names = async (user: AppUser) => { signInAs(user); return ((await (await route.GET(request(), ctx({ id: await addDemo(db, "F options", "sally") }))).json()).folders as { name: string }[]).map((f) => f.name); };
  const sales = await names(who.sally);
  assert.ok(sales.includes("Retail") && !sales.includes("Another client"));
  assert.ok((await names(who.boss)).includes("Another client"));
  await assert.rejects(run("F seven", { newFolderName: "x".repeat(81) }), is(400));
});

test("07 the manager gets edit rights, the salesperson only follows, and a member cannot be manager", async () => {
  const demo = await addDemo(db, "Team", "sally");
  await assert.rejects(convertDemo(demo, { title: "Team", clientName: "Acme", managerId: "dev" }, who.sally), is(400));
  await assert.rejects(convertDemo(demo, { title: "Team", clientName: "Acme", managerId: "sally" }, who.sally), is(400));
  await assert.rejects(convertDemo(demo, { title: "Team", clientName: "Acme", managerId: "ghost" }, who.sally), is(404));
  const { projectId } = await convertDemo(demo, { title: "Team", clientName: "Acme", managerId: "pm", memberIds: ["dev"] }, who.sally);
  assert.equal((await projectRow(projectId)).manager_id, "pm");
  const members = (await db.pool.query(`SELECT user_id,can_edit,can_view_finance FROM project_member WHERE project_id=$1 ORDER BY user_id`, [projectId])).rows;
  assert.deepEqual(members, [{ user_id: "dev", can_edit: false, can_view_finance: false }, { user_id: "pm", can_edit: true, can_view_finance: false }, { user_id: "sally", can_edit: false, can_view_finance: false }]);
  const { requireProjectAccess, requireProjectEdit, requireFinanceAccess } = await import("@/lib/permissions");
  const headers = new Headers(), id = String(projectId);
  signInAs(who.sally);
  await requireProjectAccess(headers, id);
  await assert.rejects(requireProjectEdit(headers, id), is(403));
  await assert.rejects(requireFinanceAccess(headers, id), is(403));
  signInAs(who.pm);
  await requireProjectEdit(headers, id);
  const told = (await db.pool.query(`SELECT user_id FROM project_notification WHERE project_id=$1 ORDER BY user_id`, [projectId])).rows.map((r) => r.user_id);
  assert.deepEqual(told, ["dev", "pm"], "each person is told once");
});

test("08 demo guests get nothing on the project, even when one is the contact", async () => {
  const demo = await addDemo(db, "Guests", "sally");
  await addGuest(db, demo, "gina@guest.example"); await addGuest(db, demo, "other@guest.example");
  const { projectId } = await convertDemo(demo, { title: "Guests", clientName: "Guest Co", contactName: "Gina Guest", contactEmail: "Gina@guest.example" }, who.sally);
  const contacts = (await db.pool.query(`SELECT name,value,company FROM project_contact WHERE project_id=$1`, [projectId])).rows;
  assert.deepEqual(contacts, [{ name: "Gina Guest", value: "gina@guest.example", company: "Guest Co" }]);
  assert.equal(await n(db, `SELECT count(*) FROM project_client WHERE project_id=$1`, [projectId]), 0);
  assert.equal(await n(db, `SELECT count(*) FROM client_account WHERE lower(email) LIKE '%@guest.example'`), 0);
  assert.deepEqual((await db.pool.query(`SELECT user_id FROM project_member WHERE project_id=$1`, [projectId])).rows, [{ user_id: "sally" }]);
});

test("15 a failure at any point leaves nothing behind", async () => {
  const demo = await addDemo(db, "Fails", "sally");
  const base = { title: "Fails", clientName: "Acme", newFolderName: "Must not exist" };
  const counts = await snapshot();
  const bad: [object, number][] = [
    [{ contactName: "Ann", contactEmail: "not-an-email" }, 400], [{ contactEmail: "ann@acme.example" }, 400], [{ memberIds: ["ghost"] }, 400], [{ managerId: "dev" }, 400],
    [{ title: "" }, 400], [{ clientName: "" }, 400], [{ startDate: "2027-02-01", dueDate: "2027-01-01" }, 400], [{ dueDate: "2027-02-30" }, 400],
  ];
  for (const [extra, code] of bad) {
    await assert.rejects(convertDemo(demo, { ...base, ...extra }, who.sally), is(code), JSON.stringify(extra));
    assert.deepEqual(await snapshot(), counts, JSON.stringify(extra));
  }
  assert.equal((await convertDemo(demo, base, who.sally)).created, true, "and it can still be converted afterwards");
});

test("20 folder links stay live and old demo links keep working after conversion", async () => {
  const { createProject } = await import("@/lib/projects");
  const { projectDemos } = await import("@/lib/project-demos");
  const demoFolder = Number((await db.pool.query(`INSERT INTO demo_folder(name) VALUES('Live folder') RETURNING id`)).rows[0].id);
  const demo = await addDemo(db, "Live one", "sally", { folder: demoFolder });
  await addGuest(db, demo, "old@guest.example");
  const byFolder = String(await createProject({ title: "By folder", clientName: "Acme", demoLinks: [{ kind: "folder", id: demoFolder }] }, "boss"));
  const byDemo = String(await createProject({ title: "By demo", clientName: "Acme", demoLinks: [{ kind: "demo", id: Number(demo) }] }, "boss"));
  const { projectId } = await convertDemo(demo, { title: "Live one", clientName: "Acme" }, who.sally);
  const titles = async (id: string) => (await projectDemos(id)).demos.map((d) => d.title).sort();
  await addDemo(db, "Filed later", "sally", { folder: demoFolder });
  assert.deepEqual(await titles(byFolder), ["Filed later", "Live one"]);
  assert.deepEqual(await titles(byDemo), ["Live one"]);
  assert.deepEqual(await titles(String(projectId)), ["Live one"], "the project shows its own demo, not the whole folder");
  const { guestAccess } = await import("@/lib/demos");
  const access = await guestAccess("old@guest.example", "guest-password-1");
  assert.ok(access.ok && access.demos[0].url === "https://demo.example.com/", "the guest's link and password still open the demo");
});

test("an Arabic title and clashing titles still convert", async () => {
  const run = async (title: string) => { const demo = await addDemo(db, "Any", "sally"); return { demo, slug: (await projectRow((await convertDemo(demo, { title, clientName: "Acme" }, who.sally)).projectId)).slug }; };
  const arabic = await run("متجر النيل");
  assert.equal(arabic.slug, `project-d${arabic.demo}`);
  await run("Same name");
  const clash = await run("Same name");
  assert.equal(clash.slug, `same-name-d${clash.demo}`);
  const long = "Long title ".repeat(14).trim();
  await run(long);
  assert.ok(String((await run(long)).slug).length <= 80);
});

test("every address a demo accepts can be converted", async () => {
  const { cleanUrl } = await import("@/lib/demos");
  for (const raw of ["http://plain.example.com", "https://عربي.example/a?b=c#d", "https://preview:secret@staging.example.com/"]) {
    const url = cleanUrl(raw);
    if (!url) continue; // the Demos page refuses it, so it never reaches a conversion
    const demo = await addDemo(db, "Address", "sally", { url });
    const { projectId } = await convertDemo(demo, { title: "Address", clientName: "Acme" }, who.sally);
    const { projectDemos } = await import("@/lib/project-demos");
    const { getProject } = await import("@/lib/workspace-read");
    assert.ok(!JSON.stringify([await projectDemos(String(projectId)), await getProject(String(projectId))]).includes("secret"), "a login in the demo's link is not shown to the project team");
  }
});
