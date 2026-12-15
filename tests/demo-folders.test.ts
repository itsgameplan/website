import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { installTestDatabase } from "./helpers/pglite-pool";

/** Demo folders: create / rename / delete, filing a demo, counts, and what deleting a folder leaves behind. */
let db: Awaited<ReturnType<typeof installTestDatabase>>;
const lib = () => import("@/lib/demo-folders");
const status = (e: unknown) => (e as { status?: number }).status;
const addDemo = async (title: string, folderId: number | null = null) =>
  Number((await db.pool.query(`INSERT INTO demo(title,url,folder_id) VALUES($1,'https://demo.example.com',$2) RETURNING id`, [title, folderId])).rows[0].id);
const folderOf = async (id: number) => (await db.pool.query(`SELECT folder_id FROM demo WHERE id=$1`, [id])).rows[0].folder_id;

before(async () => {
  db = await installTestDatabase();
  const { DEMOS_SCHEMA, PROJECT_DEMO_SCHEMA } = await import("@/lib/demos-schema");
  await db.db.exec(DEMOS_SCHEMA);
  await db.db.exec(PROJECT_DEMO_SCHEMA);
  await db.db.exec(DEMOS_SCHEMA); // re-runnable
});
after(async () => { await db.db.close(); });

test("folder names are trimmed, required and unique whatever the case", async () => {
  const { createDemoFolder, renameDemoFolder } = await lib();
  assert.equal((await createDemoFolder({ name: "  Client   demos " })).name, "Client demos");
  await assert.rejects(createDemoFolder({ name: "client DEMOS" }), (e) => status(e) === 409);
  await assert.rejects(createDemoFolder({ name: "  " }), (e) => status(e) === 400);
  await assert.rejects(createDemoFolder({ name: "x".repeat(81) }), (e) => status(e) === 400);
  const other = await createDemoFolder({ name: "Internal" });
  await assert.rejects(renameDemoFolder(other.id, { name: "Client Demos" }), (e) => status(e) === 409);
  assert.equal((await renameDemoFolder(other.id, { name: "Internal tools" })).name, "Internal tools");
  await assert.rejects(renameDemoFolder(999999, { name: "Nope" }), (e) => status(e) === 404);
  await assert.rejects(renameDemoFolder("1; DROP TABLE demo", { name: "Nope" }), (e) => status(e) === 404);
});

test("several demos share a folder, a demo moves between folders, and counts follow", async () => {
  const { createDemoFolder, listDemoFolders, moveDemoToFolder, demoFolderId } = await lib();
  const a = await createDemoFolder({ name: "Folder A" }), b = await createDemoFolder({ name: "Folder B" });
  const one = await addDemo("One"), two = await addDemo("Two"), three = await addDemo("Three");
  await moveDemoToFolder(one, a.id);
  await moveDemoToFolder(two, a.id);
  assert.deepEqual(await moveDemoToFolder(three, b.id), { folderId: b.id });
  let list = await listDemoFolders();
  assert.equal(list.folders.find((f) => f.id === a.id)?.count, 2);
  assert.equal(list.folders.find((f) => f.id === b.id)?.count, 1);
  assert.deepEqual([list.total, list.unfiled], [3, 0]);
  await moveDemoToFolder(two, b.id);
  await moveDemoToFolder(three, null);
  list = await listDemoFolders();
  assert.equal(list.folders.find((f) => f.id === a.id)?.count, 1);
  assert.equal(list.folders.find((f) => f.id === b.id)?.count, 1);
  assert.equal(list.unfiled, 1);
  await assert.rejects(moveDemoToFolder(one, 987654), (e) => status(e) === 404);
  await assert.rejects(moveDemoToFolder(987654, a.id), (e) => status(e) === 404);
  assert.equal(String(await folderOf(one)), String(a.id), "a failed move changes nothing");
  assert.equal(await demoFolderId(""), null);
  assert.equal(await demoFolderId(String(a.id)), String(a.id));
});

test("deleting a folder keeps its demos and their guests, without a folder", async () => {
  const { createDemoFolder, deleteDemoFolder } = await lib();
  const f = await createDemoFolder({ name: "To delete" });
  const demo = await addDemo("Kept", f.id);
  await db.pool.query(`INSERT INTO demo_guest(demo_id,name,email,password_hash,starts_at,ends_at) VALUES($1,'Gia Guest','gia@guest.example','x',now(),now() + interval '1 day')`, [demo]);
  await deleteDemoFolder(f.id);
  assert.equal(await folderOf(demo), null);
  assert.equal((await db.pool.query(`SELECT count(*)::int AS n FROM demo_guest WHERE demo_id=$1`, [demo])).rows[0].n, 1);
  await assert.rejects(deleteDemoFolder(f.id), (e) => status(e) === 404);
});

test("a folder has an automatic colour until one is chosen; the colour can be reset", async () => {
  const { createDemoFolder, renameDemoFolder, listDemoFolders } = await lib();
  const { autoHue } = await import("@/lib/folder-color");
  const f = await createDemoFolder({ name: "Coloured" });
  const hue = async () => (await listDemoFolders()).folders.find((x) => x.id === f.id)?.hue;
  assert.equal(await hue(), autoHue(f.id));
  await renameDemoFolder(f.id, { hue: 210 });
  assert.equal(await hue(), 210);
  assert.equal((await listDemoFolders()).folders.find((x) => x.id === f.id)?.name, "Coloured", "setting the colour keeps the name");
  await renameDemoFolder(f.id, { name: "Coloured 2", hue: 0 });
  assert.equal(await hue(), 0);
  await renameDemoFolder(f.id, { hue: null });
  assert.equal(await hue(), autoHue(f.id));
  await assert.rejects(renameDemoFolder(f.id, { hue: 400 }), (e) => status(e) === 400);
  await assert.rejects(renameDemoFolder(f.id, { hue: "blue" }), (e) => status(e) === 400);
  await assert.rejects(renameDemoFolder(f.id, {}), (e) => status(e) === 400);
});
