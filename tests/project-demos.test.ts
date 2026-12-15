import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";
import { addProject, addUser } from "./helpers/seed";

/** Demos linked to a project: single demos, whole folders, at creation or later, and what deletion leaves behind. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
let project = "", single = 0, filed = 0, folder = 0;
const lib = () => import("@/lib/project-demos");
const status = (e: unknown) => (e as { status?: number }).status;
const addDemo = async (title: string, folderId: number | null = null) =>
  Number((await db.pool.query(`INSERT INTO demo(title,url,folder_id) VALUES($1,'https://demo.example.com',$2) RETURNING id`, [title, folderId])).rows[0].id);
const titles = async (id = project) => (await (await lib()).projectDemos(id)).demos.map((d) => d.title).sort();

before(async () => {
  db = await installTestDatabase();
  const { DEMOS_SCHEMA, PROJECT_DEMO_SCHEMA } = await import("@/lib/demos-schema");
  for (let i = 0; i < 2; i++) { await db.db.exec(DEMOS_SCHEMA); await db.db.exec(PROJECT_DEMO_SCHEMA); } // re-runnable
  await addUser(db.pool, "boss", "ADMIN", "Bo Boss");
  project = String(await addProject(db.pool, "linked-2026", "Linked", "Acme", []));
  folder = Number((await db.pool.query(`INSERT INTO demo_folder(name) VALUES('Acme demos') RETURNING id`)).rows[0].id);
  single = await addDemo("Single"); filed = await addDemo("Filed", folder); await addDemo("Unrelated");
});
after(async () => { await db.db.close(); });

test("links a demo and a folder; a demo reached both ways shows once; linking twice is harmless", async () => {
  const { linkDemos, projectDemos, countDemoLinks } = await lib();
  assert.equal(await countDemoLinks(project), 0);
  const all = [{ kind: "demo", id: single }, { kind: "folder", id: folder }, { kind: "demo", id: filed }];
  await linkDemos(project, all, "boss");
  await linkDemos(project, all, "boss");
  assert.equal(await countDemoLinks(project), 3);
  assert.deepEqual(await titles(), ["Filed", "Single"]);
  const { links, demos } = await projectDemos(project);
  assert.deepEqual([links[0].kind, links[0].name, links[0].count], ["folder", "Acme demos", 1]);
  assert.ok(!("guests" in demos[0]));
  assert.equal((await db.pool.query(`SELECT count(*)::int AS n FROM project_activity WHERE project_id=$1 AND action='project.demo_linked'`, [project])).rows[0].n, 3);
});

test("a linked folder is live, and unlinking leaves the demos alone", async () => {
  const { unlinkDemo } = await lib();
  await addDemo("Later", folder);
  assert.deepEqual(await titles(), ["Filed", "Later", "Single"]);
  await unlinkDemo(project, { kind: "folder", id: folder }, "boss");
  assert.deepEqual(await titles(), ["Filed", "Single"]);
  await assert.rejects(unlinkDemo(project, { kind: "folder", id: folder }, "boss"), (e) => status(e) === 404);
  await db.pool.query(`DELETE FROM demo WHERE id=$1`, [single]);
  assert.deepEqual(await titles(), ["Filed"]);
});

test("a new project can start with links; a bad one creates nothing", async () => {
  const { createProject } = await import("@/lib/projects");
  const id = String(await createProject({ title: "Born linked", clientName: "Acme", demoLinks: [{ kind: "folder", id: folder }] }, "boss"));
  assert.deepEqual(await titles(id), ["Filed", "Later"]);
  await assert.rejects(createProject({ title: "Bad link", clientName: "Acme", demoLinks: [{ kind: "demo", id: 999999 }] }, "boss"), (e) => status(e) === 404);
  assert.equal((await db.pool.query(`SELECT count(*)::int AS n FROM project WHERE title='Bad link'`)).rows[0].n, 0);
});

test("rejects malformed links", async () => {
  const { linkDemos } = await lib();
  for (const bad of [null, [], "demo", [{ kind: "guest", id: 1 }], [{ kind: "demo", id: "1; DROP" }], [{ kind: "demo", id: -1 }], [null]]) await assert.rejects(linkDemos(project, bad, "boss"), (e) => status(e) === 400);
});
