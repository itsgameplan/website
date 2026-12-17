import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { auth } from "@/lib/auth";
import { canSeeFinance, isAdmin, type AppRole, type AppUser } from "@/lib/permissions";
import type { FormMessage, MessageKind } from "@/lib/messages";
import { listInbox, type Box } from "@/lib/message-inbox";
import type { Scope } from "@/lib/read-sql";
import * as read from "@/lib/workspace-read";
import * as report from "@/lib/finance-report";

/**
 * Read side of the admin workspace. Pages call these on the server and stream the result straight into the panels
 * (no client fetch waterfall); the /api routes call the same functions for filter changes and reloads, so both
 * always return the same shapes. The queries live in lib/workspace-read.ts and lib/finance-report.ts (plain SQL on the
 * shared pool, covered by tests on an in-process Postgres); this file maps the signed-in user to the access scope.
 */

export { QueryError } from "@/lib/read-sql";
export type { ProjectCard, FoldersData, ProjectDetail } from "@/lib/workspace-read";
export type { FinanceData, FinanceFilters } from "@/lib/finance-report";

/** Owners, admins and project managers organise folders; for everyone else a folder's name is only visible through a project they can see. */
const canManageFolders = (user: AppUser) => user.role === "OWNER" || user.role === "ADMIN" || user.role === "PROJECT_MANAGER";
export const scopeOf = (user: AppUser): Scope => ({ userId: user.id, admin: isAdmin(user) });

/* ───────────────────────── session ───────────────────────── */

/** The signed-in staff member, read once per request (React cache) however many components ask. */
export const currentUser = cache(async (): Promise<AppUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() }).catch(() => null);
  if (!session) return null;
  const role = await prisma.app_user_role.findFirst({ where: { user_id: session.user.id, disabled_at: null }, select: { role: true, user: { select: { name: true, email: true } } } });
  return role ? { id: session.user.id, ...role.user, role: role.role as AppRole } : null;
});

/** Notifications that name an amount of money. */
const MONEY_KINDS = ["PRODUCTION_BUDGET", "PRODUCTION_FORECAST"];
/** Unseen notifications. Someone removed from a project keeps none about it (the link would only lead to "not found"), and
 *  someone who may no longer see a project's finance keeps none about its money. */
export const visibleNotifications = (user: { id: string; role: string }) => ({
  user_id: user.id, read_at: null,
  ...(user.role === "OWNER" || user.role === "ADMIN" ? {} : { OR: [{ project_id: null }, { project: { project_member: { some: { user_id: user.id } } } }],
    ...(user.role === "FINANCE" ? {} : { NOT: { kind: { in: MONEY_KINDS }, ...(user.role === "PROJECT_MANAGER" ? { project: { project_member: { none: { user_id: user.id, can_view_finance: true } } } } : {}) } }) }),
});
export async function unreadNotifications(user: { id: string; role: string }) {
  return prisma.project_notification.count({ where: visibleNotifications(user) });
}

/* ───────────────────────── projects, dashboard, finance ───────────────────────── */

export const listProjects = (user: AppUser, query: URLSearchParams) => read.listProjects(scopeOf(user), query);
export const listFolders = (user: AppUser) => read.listFolders(scopeOf(user), canManageFolders(user));
export const getProject = (id: string) => read.getProject(id);

/** The dashboard; people who may see finance also get their per-currency financial snapshot in the same response. */
export async function dashboardData(user: AppUser) {
  const scope = scopeOf(user);
  const [core, finance] = await Promise.all([read.dashboardData(scope), canSeeFinance(user) ? report.financeTotals(scope) : null]);
  return { ...core, finance };
}
export type DashboardData = Awaited<ReturnType<typeof dashboardData>>;

export const financeReport = (user: AppUser, input: report.FinanceFilters = {}) => report.financeReport(scopeOf(user), input);
export const financeExportRows = (user: AppUser, input: report.FinanceFilters = {}) => report.financeExportRows(scopeOf(user), input);

/* ───────────────────────── messages ───────────────────────── */

type MessageRow = Prisma.form_messageGetPayload<object>;
export const toMessage = (r: MessageRow): FormMessage => ({
  id: Number(r.id), kind: r.kind as MessageKind, name: r.name, email: r.email, company: r.company, phone: r.phone,
  answers: (r.answers ?? {}) as Record<string, string>, notes: r.notes, message: r.message, locale: r.locale === "ar" ? "ar" : "en", page: r.page,
  createdAt: r.created_at.toISOString(),
});

/** Admin message list: Inbox or Replied, filtered by form and search (see lib/message-inbox.ts). */
export async function listMessages(opts: { kind?: MessageKind; search?: string; page?: number; pageSize?: number; box?: Box }) {
  return listInbox(opts);
}
export type MessagesData = Awaited<ReturnType<typeof listMessages>>;
