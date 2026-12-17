import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

export type AppRole = "OWNER" | "ADMIN" | "PROJECT_MANAGER" | "MEMBER" | "FINANCE" | "SALES";
export type AppUser = { id: string; name: string; email: string; role: AppRole };

export class PermissionError extends Error {
  constructor(message: string, public status: 401 | 403 | 404) { super(message); }
}

export const isAdmin = (user: AppUser) => user.role === "OWNER" || user.role === "ADMIN";
/** Who can open the Demos page. Sales staff see only the demos they own (lib/demo-access.ts). */
export const canUseDemos = (user: AppUser) => isAdmin(user) || user.role === "SALES";
export const canSeeFinance = (user: AppUser) => isAdmin(user) || user.role === "FINANCE";

export async function requireUser(reqHeaders?: Headers): Promise<AppUser> {
  const session = await auth.api.getSession({ headers: reqHeaders ?? (await headers()) }).catch(() => null);
  if (!session) throw new PermissionError("Unauthorized.", 401);
  const row = await prisma.app_user_role.findFirst({ where: { user_id: session.user.id, disabled_at: null }, select: { role: true, user: { select: { name: true, email: true } } } });
  if (!row) throw new PermissionError("Access denied.", 403);
  return { id: session.user.id, ...row.user, role: row.role as AppRole };
}

export async function requireAdmin(reqHeaders?: Headers): Promise<AppUser> {
  const user = await requireUser(reqHeaders);
  if (!isAdmin(user)) throw new PermissionError("Admin access required.", 403);
  return user;
}

const ID = /^[1-9]\d{0,17}$/;
const notFound = () => new PermissionError("Project not found.", 404);

/** An archived project is closed to everyone, admins included: every project route answers 404 until it is restored. */
async function assertLiveProject(projectId: string) {
  const row = await prisma.project.findUnique({ where: { id: BigInt(projectId) }, select: { archived: true } });
  if (!row || row.archived) throw notFound();
}

/** The caller's membership of a live project (404 when they are not on it, or it is archived). */
async function projectMembership(user: AppUser, projectId: string) {
  const row = await prisma.project_member.findUnique({
    where: { project_id_user_id: { project_id: BigInt(projectId), user_id: user.id } },
    select: { can_edit: true, can_view_finance: true, project: { select: { archived: true } } },
  });
  if (!row || row.project.archived) throw notFound();
  return row;
}

export async function requireProjectAccess(reqHeaders: Headers | undefined, projectId: string): Promise<AppUser> {
  const user = await requireUser(reqHeaders);
  if (!ID.test(projectId)) throw notFound();
  if (isAdmin(user)) await assertLiveProject(projectId);
  else await projectMembership(user, projectId);
  return user;
}

export async function requireProjectEdit(reqHeaders: Headers | undefined, projectId: string): Promise<AppUser> {
  const user = await requireUser(reqHeaders);
  if (!ID.test(projectId)) throw notFound();
  if (isAdmin(user)) { await assertLiveProject(projectId); return user; }
  const member = await projectMembership(user, projectId);
  if (user.role !== "PROJECT_MANAGER" || !member.can_edit) throw new PermissionError("Project edit access required.", 403);
  return user;
}

export async function requireFinanceAccess(reqHeaders?: Headers, projectId?: string): Promise<AppUser> {
  const user = await requireUser(reqHeaders);
  if (projectId && !ID.test(projectId)) throw notFound();
  if (canSeeFinance(user)) {
    if (projectId) await (isAdmin(user) ? assertLiveProject(projectId) : projectMembership(user, projectId));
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
