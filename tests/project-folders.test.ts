import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";
import { addProject, addUser } from "./helpers/seed";

/** Project folders: create / rename / delete, filing a project at creation or later, and what deleting a folder leaves behind. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
const projects = () => import("@/lib/projects");
const folderOf = async (id: string | number) => (await db.pool.query(`SELECT folder_id FROM project WHERE id=$1`, [String(id)])).rows[0].folder_id;
const status = (e: unknown) => (e as { status?: number }).status;

before(async () => { db = await installTestDatabase(); await addUser(db.pool, "pm", "PROJECT_MANAGER", "Pat Manager"); });
after(async () => { await db.db.close(); });

test("folder names are trimmed, required and unique whatever the case", async () => {
  const { createFolder, renameFolder } = await projects();
  const f = await createFolder({ name: "  Client demos  " }, "pm");
  assert.equal(f.name, "Client demos");
  await assert.rejects(createFolder({ name: "client DEMOS" }, "pm"), (e) => status(e) === 409);
  await assert.rejects(createFolder({ name: "   " }, "pm"));
  const g = await createFolder({ name: "Internal" }, "pm");
  await assert.rejects(renameFolder(String(g.id), { name: "Client Demos" }), (e) => status(e) === 409);
  assert.equal((await renameFolder(String(g.id), { name: "Internal tools" })).name, "Internal tools");
  await assert.rejects(renameFolder("999999", { name: "Nope" }), (e) => status(e) === 404);
});

test("a project can be filed when it is created, moved later, and unfiled", async () => {
  const { createFolder, createProject, moveProjectToFolder } = await projects();
  const a = await createFolder({ name: "Folder A" }, "pm"), b = await createFolder({ name: "Folder B" }, "pm");
  const id = String(await createProject({ title: "Filed Demo", clientName: "Acme", folderId: a.id }, "pm"));
  assert.equal(String(await folderOf(id)), String(a.id));
  await moveProjectToFolder(id, b.id, "pm");
  assert.equal(String(await folderOf(id)), String(b.id));
  await moveProjectToFolder(id, null, "pm");
  assert.equal(await folderOf(id), null);
  await assert.rejects(moveProjectToFolder(id, 987654, "pm"), /[Ff]older/);
  await assert.rejects(createProject({ title: "Bad Folder", clientName: "Acme", folderId: 987654 }, "pm"), /[Ff]older/);
  assert.equal((await db.pool.query(`SELECT count(*)::int AS n FROM project_activity WHERE project_id=$1 AND action='project.moved'`, [id])).rows[0].n, 2);
});

test("several projects share a folder; deleting it keeps them, unfiled", async () => {
  const { createFolder, deleteFolder, moveProjectToFolder } = await projects();
  const f = await createFolder({ name: "To delete" }, "pm");
  const one = await addProject(db.pool, "one-2026", "One", "Acme", []), two = await addProject(db.pool, "two-2026", "Two", "Acme", []);
  await moveProjectToFolder(one, f.id, "pm");
  await moveProjectToFolder(two, f.id, "pm");
  assert.equal((await db.pool.query(`SELECT count(*)::int AS n FROM project WHERE folder_id=$1`, [String(f.id)])).rows[0].n, 2);
  await deleteFolder(String(f.id));
  assert.equal(await folderOf(one), null);
  assert.equal(await folderOf(two), null);
  assert.equal((await db.pool.query(`SELECT count(*)::int AS n FROM project WHERE id IN ($1,$2)`, [one, two])).rows[0].n, 2);
  await assert.rejects(deleteFolder(String(f.id)), (e) => status(e) === 404);
});

test("a project folder's colour can be set, changed with the name, and reset", async () => {
  const { createFolder, renameFolder } = await projects();
  const f = await createFolder({ name: "Coloured projects" }, "pm");
  const row = async () => (await db.pool.query(`SELECT name, hue FROM project_folder WHERE id=$1`, [f.id])).rows[0] as { name: string; hue: number | null };
  assert.equal((await row()).hue, null, "no colour chosen yet: the automatic one is used");
  await renameFolder(String(f.id), { hue: 125 });
  assert.deepEqual(await row(), { name: "Coloured projects", hue: 125 });
  await renameFolder(String(f.id), { name: "Renamed", hue: "300" });
  assert.deepEqual(await row(), { name: "Renamed", hue: 300 });
  await renameFolder(String(f.id), { hue: null });
  assert.equal((await row()).hue, null);
  await assert.rejects(renameFolder(String(f.id), { hue: 360 }), (e) => status(e) === 400);
  await assert.rejects(renameFolder(String(f.id), {}), (e) => status(e) === 400);
});
