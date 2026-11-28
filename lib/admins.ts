import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { randomPassword } from "@/lib/passwords";

export type AdminMember = { id: string; name: string; email: string; createdAt: string };

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The signed-in admin for a route handler, or null. */
export async function adminSession(reqHeaders?: Headers) {
  return auth.api.getSession({ headers: reqHeaders ?? (await headers()) }).catch(() => null);
}

export async function listAdmins(): Promise<AdminMember[]> {
  const { rows } = await pool.query<{ id: string; name: string; email: string; createdAt: Date }>(
    `SELECT id, name, email, "createdAt" FROM "user" ORDER BY "createdAt" ASC`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, email: r.email, createdAt: r.createdAt.toISOString() }));
}

/** Creates an admin who signs in with email + a random first password (returned once, never stored in clear). */
export async function createAdmin(name: string, email: string) {
  const ctx = await auth.$context;
  if (await ctx.internalAdapter.findUserByEmail(email)) throw new AdminError("There is already an admin with that email.", 409);
  const password = randomPassword();
  const hash = await ctx.password.hash(password);
  const user = await ctx.internalAdapter.createUser({ email, name, emailVerified: true }, { method: "admin" });
  await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: hash });
  return { member: { id: user.id, name: user.name, email: user.email, createdAt: new Date(user.createdAt).toISOString() } as AdminMember, password };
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
  const { rows } = await pool.query<{ count: string }>(`SELECT count(*) FROM "user"`);
  if (Number(rows[0].count) <= 1) throw new AdminError("You can't remove the last admin.", 400);
  if (!(await ctx.internalAdapter.findUserById(id))) throw new AdminError("Admin not found.", 404);
  await ctx.internalAdapter.deleteAccounts(id);
  await ctx.internalAdapter.deleteUser(id);
}

export class AdminError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
