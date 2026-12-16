import { pool } from "@/lib/db";
import { checkWindow, DemoError, type DemoGuest } from "@/lib/demos";
import { wakeAll } from "@/lib/hosting/wake";
import { hashPassword, randomPassword } from "@/lib/passwords";

/**
 * Guests of a whole demo folder: one email + password and one access window for every demo in it. Access follows the
 * folder as it is now, so a demo filed in it opens for them and one taken out closes. Signing in: guestAccess in lib/demos.ts.
 */
export type FolderGuest = Omit<DemoGuest, "demoId"> & { folderId: number };

type Row = { id: string; folder_id: string; name: string; email: string; starts_at: Date; ends_at: Date; created_at: Date };
const COLUMNS = "id,folder_id,name,email,starts_at,ends_at,created_at";
const toGuest = (g: Row): FolderGuest => ({
  id: Number(g.id), folderId: Number(g.folder_id), name: g.name, email: g.email,
  startsAt: g.starts_at.toISOString(), endsAt: g.ends_at.toISOString(), createdAt: g.created_at.toISOString(),
});
/** The deployed demos in a folder get their access lists checked now. */
const wakeFolder = (folderId: string | number) => wakeAll(pool, `demo_id IN (SELECT id FROM demo WHERE folder_id=$1)`, [folderId]);

export async function listFolderGuests(): Promise<FolderGuest[]> {
  return (await pool.query<Row>(`SELECT ${COLUMNS} FROM demo_folder_guest ORDER BY starts_at,id`)).rows.map(toGuest);
}

/** Adds a guest with a random password, returned once so the admin can pass it on. */
export async function addFolderGuest(folderId: number, input: { name: string; email: string; startsAt: unknown; endsAt: unknown }) {
  const { start, end } = checkWindow(input.startsAt, input.endsAt);
  const password = randomPassword();
  try {
    const { rows } = await pool.query<Row>(`INSERT INTO demo_folder_guest(folder_id,name,email,password_hash,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING ${COLUMNS}`,
      [folderId, input.name, input.email, await hashPassword(password), start, end]);
    await wakeFolder(folderId);
    return { guest: toGuest(rows[0]), password };
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "23505") throw new DemoError("That email is already a guest of this folder.", 409);
    if (code === "23503") throw new DemoError("Folder not found.", 404);
    throw err;
  }
}

/** Changes a folder guest's access window and/or gives them a new random password. */
export async function updateFolderGuest(id: number, input: { startsAt?: unknown; endsAt?: unknown; resetPassword?: boolean }) {
  const window = input.startsAt !== undefined || input.endsAt !== undefined ? checkWindow(input.startsAt, input.endsAt) : null;
  const password = input.resetPassword ? randomPassword() : undefined;
  if (!window && !password) throw new DemoError("Nothing to change.", 400);
  const { rows } = await pool.query<Row>(
    `UPDATE demo_folder_guest SET starts_at=COALESCE($2,starts_at), ends_at=COALESCE($3,ends_at), password_hash=COALESCE($4,password_hash) WHERE id=$1 RETURNING ${COLUMNS}`,
    [id, window?.start ?? null, window?.end ?? null, password ? await hashPassword(password) : null]);
  if (!rows[0]) throw new DemoError("Guest not found.", 404);
  if (window) await wakeFolder(rows[0].folder_id);
  return { guest: toGuest(rows[0]), password };
}

export async function removeFolderGuest(id: number) {
  const { rows } = await pool.query<{ folder_id: string }>(`DELETE FROM demo_folder_guest WHERE id=$1 RETURNING folder_id`, [id]);
  if (!rows[0]) throw new DemoError("Guest not found.", 404);
  await wakeFolder(rows[0].folder_id);
}
