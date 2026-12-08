import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

export type AppRole = "OWNER" | "ADMIN" | "PROJECT_MANAGER" | "MEMBER" | "FINANCE";
export type AppUser = { id: string; name: string; email: string; role: AppRole };

export class PermissionError extends Error {
  constructor(message: string, public status: 401 | 403 | 404) { super(message); }
}

export const isAdmin = (user: AppUser) => user.role === "OWNER" || user.role === "ADMIN";
export const canSeeFinance = (user: AppUser) => isAdmin(user) || user.role === "FINANCE";

export async function requireUser(reqHeaders?: Headers): Promise<AppUser> {
  const session = await auth.api.getSession({ headers: reqHeaders ?? (await headers()) }).catch(() => null);
  if (!session) throw new PermissionError("Unauthorized.", 401);
  const row = await prisma.app_user_role.findFirst({ where: { user_id: session.user.id, disabled_at: null }, select: { role: true } });
  if (!row) throw new PermissionError("Access denied.", 403);
  return { id: session.user.id, name: session.user.name, email: session.user.email, role: row.role as AppRole };
}

export async function requireAdmin(reqHeaders?: Headers): Promise<AppUser> {
  const user = await requireUser(reqHeaders);
  if (!isAdmin(user)) throw new PermissionError("Admin access required.", 403);
  return user;
}

async function projectMembership(user: AppUser, projectId: string) {
  const row = await prisma.project_member.findUnique({
    where: { project_id_user_id: { project_id: BigInt(projectId), user_id: user.id } },
    select: { can_edit: true, can_view_finance: true },
  });
  if (!row) throw new PermissionError("Project not found.", 404);
  return row;
}

export async function requireProjectAccess(reqHeaders: Headers | undefined, projectId: string): Promise<AppUser> {
  const user = await requireUser(reqHeaders);
  if (!/^[1-9]\d*$/.test(projectId)) throw new PermissionError("Project not found.", 404);
  if (!isAdmin(user)) await projectMembership(user, projectId);
  return user;
}

export async function requireProjectEdit(reqHeaders: Headers | undefined, projectId: string): Promise<AppUser> {
  const user = await requireUser(reqHeaders);
  if (!/^[1-9]\d*$/.test(projectId)) throw new PermissionError("Project not found.", 404);
  if (isAdmin(user)) return user;
  const member = await projectMembership(user, projectId);
  if (user.role !== "PROJECT_MANAGER" || !member.can_edit) throw new PermissionError("Project edit access required.", 403);
  return user;
}

export async function requireFinanceAccess(reqHeaders?: Headers, projectId?: string): Promise<AppUser> {
  const user = await requireUser(reqHeaders);
  if (projectId && !/^[1-9]\d*$/.test(projectId)) throw new PermissionError("Project not found.", 404);
  if (canSeeFinance(user)) {
    if (projectId && user.role === "FINANCE") await projectMembership(user, projectId);
    return user;
  }
  if (projectId && user.role === "PROJECT_MANAGER" && (await projectMembership(user, projectId)).can_view_finance) return user;
  throw new PermissionError("Finance access required.", 403);
}

/** Custom cookie-authenticated mutation routes must reject cross-site requests. */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost: string | null = null;
  try { originHost = origin ? new URL(origin).host : null; } catch { /* reject below */ }
  if (!originHost || !host || originHost !== host) throw new PermissionError("Invalid request origin.", 403);
}
