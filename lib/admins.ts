import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { randomPassword } from "@/lib/passwords";
import { requireAdmin, type AppRole } from "@/lib/permissions";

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

/** Creates a staff account. The first password is returned once. Only an owner may create another owner. */
export async function createAdmin(name: string, email: string, role: AppRole = "ADMIN", actor?: { role: AppRole }) {
  if (role === "OWNER" && actor?.role !== "OWNER") throw new AdminError("Only an owner can add another owner.", 403);
  const ctx = await auth.$context;
  if (await ctx.internalAdapter.findUserByEmail(email)) throw new AdminError("There is already an admin with that email.", 409);
  const password = randomPassword();
  const hash = await ctx.password.hash(password);
  const user = await ctx.internalAdapter.createUser({ email, name, emailVerified: true }, { method: "admin" });
  await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: hash });
  await pool.query(`INSERT INTO app_user_role (user_id, role) VALUES ($1, $2)`, [user.id, role]);
  return { member: { id: user.id, name: user.name, email: user.email, role, createdAt: new Date(user.createdAt).toISOString() } as AdminMember, password };
}

/** Gives an admin a fresh random password (and signs them out everywhere). */
export async function resetAdminPassword(id: string) {
  const ctx = await auth.$context;
  const found = await ctx.internalAdapter.findUserById(id);
  if (!found) throw new AdminError("Admin not found.", 404);
  const password = randomPassword();
  await ctx.internalAdapter.updatePassword(id, await ctx.password.hash(password));
  await ctx.internalAdapter.deleteUserSessions(id);
  return password;
}

export async function removeAdmin(id: string) {
  const ctx = await auth.$context;
  const { rows } = await pool.query<{ count: string }>(`SELECT count(*) FROM app_user_role WHERE role IN ('OWNER','ADMIN') AND disabled_at IS NULL`);
  if (!(await ctx.internalAdapter.findUserById(id))) throw new AdminError("Admin not found.", 404);
  const role = await pool.query<{ role: AppRole }>(`SELECT role FROM app_user_role WHERE user_id = $1 AND disabled_at IS NULL`, [id]);
  if (!role.rows[0]) throw new AdminError("Member not found.", 404);
  if ((role.rows[0].role === "ADMIN" || role.rows[0].role === "OWNER") && Number(rows[0].count) <= 1) throw new AdminError("You can't remove the last admin.", 400);
  await pool.query(`UPDATE app_user_role SET disabled_at = now(), updated_at = now() WHERE user_id = $1`, [id]);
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

export const ROLES: AppRole[] = ["OWNER", "ADMIN", "PROJECT_MANAGER", "MEMBER", "FINANCE"];

/**
 * Changes another member's role. Only an owner may make someone an owner or change an owner's role, and the
 * workspace always keeps at least one active owner/admin. Takes effect on their next request (roles are read
 * from the database every time); their open sessions stay signed in.
 */
export async function changeRole(actor: { id: string; role: AppRole }, id: string, role: AppRole) {
  if (!ROLES.includes(role)) throw new AdminError("Invalid role.", 400);
  if (id === actor.id) throw new AdminError("You can't change your own role.", 400);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // lock the admin rows so two simultaneous demotions can't both pass the "last admin" check
    const admins = await client.query<{ user_id: string; role: AppRole }>(`SELECT user_id, role FROM app_user_role WHERE role IN ('OWNER','ADMIN') AND disabled_at IS NULL FOR UPDATE`);
    const current = await client.query<{ role: AppRole }>(`SELECT role FROM app_user_role WHERE user_id = $1 AND disabled_at IS NULL FOR UPDATE`, [id]);
    const from = current.rows[0]?.role;
    if (!from) throw new AdminError("Member not found.", 404);
    if ((from === "OWNER" || role === "OWNER") && actor.role !== "OWNER") throw new AdminError("Only an owner can make someone an owner or change an owner's role.", 403);
    const isAdminRole = (r: AppRole) => r === "OWNER" || r === "ADMIN";
    if (isAdminRole(from) && !isAdminRole(role) && admins.rows.length <= 1) throw new AdminError("You can't remove the last admin.", 400);
    if (from !== role) await client.query(`UPDATE app_user_role SET role = $2, updated_at = now() WHERE user_id = $1`, [id, role]);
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
