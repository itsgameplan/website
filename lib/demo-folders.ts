import { pool } from "@/lib/db";
import { listFolderGuests, type FolderGuest } from "@/lib/demo-folder-guests";
import { DemoError } from "@/lib/demos";
import { folderHue, parseHue } from "@/lib/folder-color";
import { wakeAll, wakeDemo } from "@/lib/hosting/wake";

/**
 * Folders on the Demos page: a demo sits in one folder at most, and deleting a folder keeps its demos (unfiled).
 * A folder can have guests of its own (lib/demo-folder-guests.ts), who may open every demo in it, so moving a demo
 * changes who can open it. A demo's own guests are not affected by folders.
 */
export type DemoFolders = { folders: { id: number; name: string; count: number; hue: number; projects: number; guestCount: number; /** who they are: admins only */ guests: FolderGuest[] }[]; unfiled: number; total: number };

const isId = (v: unknown) => /^[1-9]\d{0,17}$/.test(String(v));
const duplicate = (error: unknown) => (error as { code?: string }).code === "23505";
const EXISTS = "A folder with that name already exists.";

function folderName(value: unknown) {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!name) throw new DemoError("Folder name is required.", 400);
  if (name.length > 80) throw new DemoError("Folder name must be 80 characters or fewer.", 400);
  return name;
}

/** null / "" = no folder; otherwise an existing folder's id. */
export async function demoFolderId(value: unknown) {
  if (value == null || value === "") return null;
  if (!isId(value) || !(await pool.query(`SELECT 1 FROM demo_folder WHERE id=$1`, [String(value)])).rowCount) throw new DemoError("Folder not found.", 404);
  return String(value);
}

/** All folders; with `ownerId`, only the folders that hold that person's demos, counting only those. */
export async function listDemoFolders(ownerId: string | null = null): Promise<DemoFolders> {
  const [folders, totals, guests] = await Promise.all([
    pool.query<{ id: string; name: string; hue: number | null; n: number; projects: number; guests: number }>(`SELECT f.id, f.name, f.hue, (SELECT count(*) FROM demo d WHERE d.folder_id=f.id AND d.archived_at IS NULL AND ($1::text IS NULL OR d.owner_id=$1))::int AS n,
      (SELECT count(*) FROM project_demo_link l JOIN project p ON p.id=l.project_id AND p.archived=false WHERE l.folder_id=f.id)::int AS projects,
      (SELECT count(*) FROM demo_folder_guest g WHERE g.folder_id=f.id)::int AS guests FROM demo_folder f WHERE $1::text IS NULL OR EXISTS (SELECT 1 FROM demo o WHERE o.folder_id=f.id AND o.owner_id=$1) ORDER BY lower(f.name), f.id`, [ownerId]),
    pool.query<{ total: number; unfiled: number }>(`SELECT count(*)::int AS total, count(*) FILTER (WHERE folder_id IS NULL)::int AS unfiled FROM demo WHERE archived_at IS NULL AND ($1::text IS NULL OR owner_id=$1)`, [ownerId]),
    ownerId ? [] : listFolderGuests(),
  ]);
  return { folders: folders.rows.map((f) => ({ id: Number(f.id), name: f.name, count: f.n, hue: folderHue(Number(f.id), f.hue), projects: f.projects,
    guestCount: f.guests, guests: guests.filter((g) => g.folderId === Number(f.id)) })), unfiled: totals.rows[0]?.unfiled ?? 0, total: totals.rows[0]?.total ?? 0 };
}

export async function createDemoFolder(input: { name?: unknown }) {
  const name = folderName(input.name);
  try {
    const { rows } = await pool.query<{ id: string }>(`INSERT INTO demo_folder(name) VALUES($1) RETURNING id`, [name]);
    return { id: Number(rows[0].id), name };
  } catch (error) { if (duplicate(error)) throw new DemoError(EXISTS, 409); throw error; }
}

/** Changes a folder's name and/or colour ({name?, hue?}; hue null = back to the automatic colour). */
export async function renameDemoFolder(id: unknown, input: { name?: unknown; hue?: unknown }) {
  if (!isId(id)) throw new DemoError("Folder not found.", 404);
  const values: unknown[] = [String(id)], sets: string[] = [];
  const name = input.name === undefined ? undefined : folderName(input.name);
  if (name !== undefined) { values.push(name); sets.push(`name=$${values.length}`); }
  if (input.hue !== undefined) {
    try { values.push(parseHue(input.hue)); } catch (error) { throw new DemoError((error as Error).message, 400); }
    sets.push(`hue=$${values.length}`);
  }
  if (!sets.length) throw new DemoError("Nothing to change.", 400);
  try {
    const result = await pool.query(`UPDATE demo_folder SET ${sets.join(",")} WHERE id=$1`, values);
    if (!result.rowCount) throw new DemoError("Folder not found.", 404);
    return { id: Number(id), name };
  } catch (error) { if (duplicate(error)) throw new DemoError(EXISTS, 409); throw error; }
}

/** Removes the folder and its own guests' access. Its demos and their guests stay (ON DELETE SET NULL). */
export async function deleteDemoFolder(id: unknown) {
  if (!isId(id)) throw new DemoError("Folder not found.", 404);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await wakeAll(client, `demo_id IN (SELECT id FROM demo WHERE folder_id=$1)`, [String(id)]); // while we still know which demos
    const result = await client.query(`DELETE FROM demo_folder WHERE id=$1`, [String(id)]);
    if (!result.rowCount) throw new DemoError("Folder not found.", 404);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

/** Files one demo under a folder (null = no folder). */
export async function moveDemoToFolder(demoId: unknown, folder: unknown) {
  if (!isId(demoId)) throw new DemoError("Demo not found.", 404);
  const target = await demoFolderId(folder);
  const result = await pool.query(`UPDATE demo SET folder_id=$2 WHERE id=$1`, [String(demoId), target]);
  if (!result.rowCount) throw new DemoError("Demo not found.", 404);
  await wakeDemo(String(demoId)); // other folder, other folder guests
  return { folderId: target === null ? null : Number(target) };
}
