import { wakeAll } from "@/lib/hosting/wake";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { randomPassword } from "@/lib/passwords";
import { requireAdmin, type AppRole } from "@/lib/permissions";
import { personName } from "@/lib/person-name";
import { canAssignRole, canManageRole, MANAGER_ROLES } from "@/lib/roles";

export type AdminMember = { id: string; name: string; email: string; role: AppRole; createdAt: string };

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The signed-in admin for a route handler, or null. */
export async function adminSession(reqHeaders?: Headers) {
  return requireAdmin(reqHeaders ?? (await headers())).then((user) => ({ user })).catch(() => null);
}

export async function listAdmins(): Promise<AdminMember[]> {
  const { rows } = await pool.query<{ id: string; name: string; email: string; role: AppRole; createdAt: Date }>(
    `SELECT u.id, u.name, u.email, r.role, u."createdAt"
     FROM "user" u JOIN app_user_role r ON r.user_id = u.id
     WHERE r.disabled_at IS NULL ORDER BY u."createdAt" ASC`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, email: r.email, role: r.role, createdAt: r.createdAt.toISOString() }));
}

/** Creates a staff account. The first password is returned once. You can add only roles below your own (an owner may add owners). */
export async function createAdmin(name: string, email: string, role: AppRole = "ADMIN", actor?: { role: AppRole }) {
  if (role === "OWNER" && actor?.role !== "OWNER") throw new AdminError("Only an owner can add another owner.", 403);
  if (actor && !canAssignRole(actor.role, role)) throw new AdminError("You can only add people with a role below your own.", 403);
  const ctx = await auth.$context;
  const password = randomPassword();
  const hash = await ctx.password.hash(password);
  const existing = await ctx.internalAdapter.findUserByEmail(email);
  if (existing) return { member: await reinstate(existing.user.id, name, role, hash, ctx), password };
  const user = await ctx.internalAdapter.createUser({ email, name, emailVerified: true }, { method: "admin" });
  await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: hash });
  await pool.query(`INSERT INTO app_user_role (user_id, role) VALUES ($1, $2)`, [user.id, role]);
  await staffChanged();
  return { member: { id: user.id, name: user.name, email: user.email, role, createdAt: new Date(user.createdAt).toISOString() } as AdminMember, password };
}

/**
 * Someone who was removed earlier keeps their account row (their past work stays attributed to them), so adding the
 * same email again brings that account back with a new role and password. They start with no project access: old
 * memberships are dropped, and whoever runs a project adds them again.
 */
async function reinstate(id: string, name: string, role: AppRole, hash: string, ctx: Awaited<typeof auth.$context>): Promise<AdminMember> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // only one of two simultaneous requests gets the row while it is still disabled
    const back = await client.query(`UPDATE app_user_role SET role=$2, disabled_at=NULL, updated_at=now() WHERE user_id=$1 AND disabled_at IS NOT NULL`, [id, role]);
    if (!back.rowCount) throw new AdminError("There is already a member with that email.", 409);
    await client.query(`DELETE FROM project_member WHERE user_id=$1`, [id]);
    await client.query(`UPDATE "user" SET name=$2, "updatedAt"=now() WHERE id=$1`, [id, name]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  await staffChanged();
  await ctx.internalAdapter.deleteUserSessions(id);
  await ctx.internalAdapter.deleteAccounts(id);
  await ctx.internalAdapter.linkAccount({ userId: id, providerId: "credential", accountId: id, password: hash });
  const { rows } = await pool.query<{ name: string; email: string; createdAt: Date }>(`SELECT name, email, "createdAt" FROM "user" WHERE id=$1`, [id]);
  return { id, name: rows[0].name, email: rows[0].email, role, createdAt: new Date(rows[0].createdAt).toISOString() };
}

const staffChanged = () => wakeAll(pool, "visibility='PRIVATE'"); // admins and sales can open private demos, so those lists follow

/** The target's active role, after checking the actor ranks above them. */
async function assertCanManage(actor: { id: string; role: AppRole }, id: string) {
  if (id === actor.id) throw new AdminError("You can't do that to your own account here.", 400);
  const { rows } = await pool.query<{ role: AppRole }>(`SELECT role FROM app_user_role WHERE user_id = $1 AND disabled_at IS NULL`, [id]);
  if (!rows[0]) throw new AdminError("Member not found.", 404);
  if (!canManageRole(actor.role, rows[0].role)) throw new AdminError(rows[0].role === "OWNER" ? "Owners can't be changed or removed by other members." : "You can only manage people with a role below your own.", 403);
  return rows[0].role;
}

const NAME_RULE = "Enter a name of at most 120 characters.";

/** Anyone on the staff may change their own name. */
export async function renameSelf(id: string, input: unknown) {
  const name = personName(input);
  if (!name) throw new AdminError(NAME_RULE, 400);
  await pool.query(`UPDATE "user" SET name=$2, "updatedAt"=now() WHERE id=$1`, [id, name]);
  return name;
}

/** Changes a member's name and email, for people below the actor. The email is what they sign in with; their password and open sessions stay. */
export async function updateMember(actor: { id: string; role: AppRole }, id: string, input: { name?: unknown; email?: unknown }) {
  const name = personName(input.name), email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (!name) throw new AdminError(NAME_RULE, 400);
  if (email.length > 254 || !EMAIL_RE.test(email)) throw new AdminError("A valid email is required.", 400);
  await assertCanManage(actor, id);
  const taken = () => new AdminError("Another account already uses that email.", 409);
  if ((await pool.query(`SELECT 1 FROM "user" WHERE lower(email)=$1 AND id<>$2`, [email, id])).rowCount) throw taken();
  try {
    await pool.query(`UPDATE "user" SET name=$2, email=$3, "updatedAt"=now() WHERE id=$1`, [id, name, email]);
  } catch (error) { throw (error as { code?: string }).code === "23505" ? taken() : error; }
  await staffChanged(); // private demos open by email
  return { id, name, email };
}

/** Gives a member a fresh random password (and signs them out everywhere). Only for people below the actor. */
export async function resetAdminPassword(id: string, actor: { id: string; role: AppRole }) {
  await assertCanManage(actor, id);
  const ctx = await auth.$context;
  const found = await ctx.internalAdapter.findUserById(id);
  if (!found) throw new AdminError("Admin not found.", 404);
  const password = randomPassword();
  await ctx.internalAdapter.updatePassword(id, await ctx.password.hash(password));
  await ctx.internalAdapter.deleteUserSessions(id);
  return password;
}

export async function removeAdmin(id: string, actor: { id: string; role: AppRole }) {
  await assertCanManage(actor, id);
  const ctx = await auth.$context;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // lock the admin rows so two simultaneous removals can't both pass the "last admin" check (as changeRole does)
    const admins = await client.query<{ user_id: string }>(`SELECT user_id FROM app_user_role WHERE role IN ('OWNER','ADMIN') AND disabled_at IS NULL ORDER BY user_id FOR UPDATE`);
    if (admins.rows.length <= 1 && admins.rows.some((r) => r.user_id === id)) throw new AdminError("You can't remove the last admin.", 400);
    const removed = await client.query(`UPDATE app_user_role SET disabled_at = now(), updated_at = now() WHERE user_id = $1 AND disabled_at IS NULL`, [id]);
    if (!removed.rowCount) throw new AdminError("Member not found.", 404);
    await client.query(`UPDATE project SET manager_id = NULL WHERE manager_id = $1`, [id]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  await staffChanged();
  await ctx.internalAdapter.deleteUserSessions(id);
  await ctx.internalAdapter.deleteAccounts(id);
  // Project Intelligence: revoke their Gmail grant and wipe stored tokens (synced mail is removed per the runbook)
  try {
    const { disconnect } = await import("@/lib/intelligence/google-oauth");
    await disconnect(id, false);
  } catch (error) {
    console.warn("[intelligence] could not disconnect Gmail for removed member", error instanceof Error ? error.name : "error");
  }
}

export const ROLES: AppRole[] = ["OWNER", "ADMIN", "PROJECT_MANAGER", "MEMBER", "FINANCE", "SALES"];

/**
 * Changes another member's role. You can change only people below you, only to a role below your own (an owner may
 * make owners), and the workspace always keeps at least one active owner/admin. Takes effect on their next request (roles are read
 * from the database every time); their open sessions stay signed in.
 */
export async function changeRole(actor: { id: string; role: AppRole }, id: string, role: AppRole) {
  if (!ROLES.includes(role)) throw new AdminError("Invalid role.", 400);
  if (id === actor.id) throw new AdminError("You can't change your own role.", 400);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // lock the admin rows so two simultaneous demotions can't both pass the "last admin" check
    const admins = await client.query<{ user_id: string; role: AppRole }>(`SELECT user_id, role FROM app_user_role WHERE role IN ('OWNER','ADMIN') AND disabled_at IS NULL ORDER BY user_id FOR UPDATE`);
    const current = await client.query<{ role: AppRole }>(`SELECT role FROM app_user_role WHERE user_id = $1 AND disabled_at IS NULL FOR UPDATE`, [id]);
    const from = current.rows[0]?.role;
    if (!from) throw new AdminError("Member not found.", 404);
    if ((from === "OWNER" || role === "OWNER") && actor.role !== "OWNER") throw new AdminError("Only an owner can make someone an owner or change an owner's role.", 403);
    if (!canManageRole(actor.role, from)) throw new AdminError("You can only change people with a role below your own.", 403);
    if (!canAssignRole(actor.role, role)) throw new AdminError("You can only give roles below your own.", 403);
    const isAdminRole = (r: AppRole) => r === "OWNER" || r === "ADMIN";
    if (isAdminRole(from) && !isAdminRole(role) && admins.rows.length <= 1) throw new AdminError("You can't remove the last admin.", 400);
    if (from !== role) await client.query(`UPDATE app_user_role SET role = $2, updated_at = now() WHERE user_id = $1`, [id, role]);
    if (!MANAGER_ROLES.includes(role)) await client.query(`UPDATE project SET manager_id = NULL WHERE manager_id = $1`, [id]);
    // edit and finance rights on single projects were given to a manager; they must not come back by themselves with a later promotion
    if (!MANAGER_ROLES.includes(role) || !MANAGER_ROLES.includes(from)) await client.query(`UPDATE project_member SET can_edit = false, can_view_finance = false WHERE user_id = $1 AND (can_edit OR can_view_finance)`, [id]);
    await wakeAll(client, "visibility='PRIVATE'");
    await client.query("COMMIT");
    return { id, role, previous: from };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export class AdminError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
