import { pool } from "@/lib/db";
import { assertSameOrigin, canUseDemos, isAdmin, PermissionError, requireUser, type AppUser } from "@/lib/permissions";
import { isAdminRole } from "@/lib/roles";

/**
 * Who may work with which demos. Owners and admins: all of them. Sales staff: the demos they own (demo.owner_id),
 * with their guests. Nobody else. Someone else's demo answers 404, so its existence isn't given away.
 */
export const demoScope = (user: AppUser): string | null => (isAdmin(user) ? null : user.id);

const ID = /^[1-9]\d{0,17}$/;
const notFound = () => new PermissionError("Demo not found.", 404);

async function demoUser(req: Request, write: boolean) {
  const user = await requireUser(req.headers);
  if (!canUseDemos(user)) throw new PermissionError("Demo access required.", 403);
  if (write) assertSameOrigin(req);
  return user;
}

/** The Demos page and its lists. */
export const requireDemos = (req: Request, opts: { write?: boolean } = {}) => demoUser(req, opts.write ?? false);

/** True when `user` may read and change this demo. The service-level rule, also used inside the conversion. */
export const ownsDemo = (user: Pick<AppUser, "id" | "role">, ownerId: string | null) => isAdminRole(user.role) || (user.role === "SALES" && ownerId === user.id);

/** One demo, to read or change. */
export async function requireDemo(req: Request, demoId: string, opts: { write?: boolean } = {}) {
  const user = await demoUser(req, opts.write ?? false);
  if (!ID.test(demoId)) throw notFound();
  const { rows } = await pool.query<{ owner_id: string | null }>(`SELECT owner_id FROM demo WHERE id=$1`, [demoId]);
  if (!rows[0] || !ownsDemo(user, rows[0].owner_id)) throw notFound();
  return user;
}

/** One guest, through the demo they belong to. */
export async function requireDemoGuest(req: Request, guestId: string) {
  const user = await demoUser(req, true);
  if (!ID.test(guestId)) throw new PermissionError("Guest not found.", 404);
  const { rows } = await pool.query<{ owner_id: string | null }>(`SELECT d.owner_id FROM demo_guest g JOIN demo d ON d.id=g.demo_id WHERE g.id=$1`, [guestId]);
  if (!rows[0] || !ownsDemo(user, rows[0].owner_id)) throw new PermissionError("Guest not found.", 404);
  return user;
}

/** Sales staff may file a demo only in a folder that already holds one of theirs: a folder can be linked to a project, and filing into it publishes the demo there. */
export async function assertFolderAllowed(user: AppUser, folderId: string | null) {
  if (!folderId || isAdmin(user)) return;
  if (!(await pool.query(`SELECT 1 FROM demo WHERE folder_id=$1 AND owner_id=$2 LIMIT 1`, [folderId, user.id])).rowCount) throw new PermissionError("Folder not found.", 404);
}
