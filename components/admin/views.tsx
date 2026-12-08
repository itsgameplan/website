import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { canSeeFinance, isAdmin, type AppUser } from "@/lib/permissions";
import { dashboardData, financeReport, getProject, listMessages, listProjects } from "@/lib/admin-data";
import { listDemos } from "@/lib/demos";
import { DashboardPanel, FinancePanel, ProjectDetailPanel, ProjectsPanel } from "@/components/admin/workspace-panels";
import { PROJECTS_FIRST_QUERY } from "@/lib/admin-queries";
import { MessagesPanel } from "@/components/admin/messages-panel";
import { DemosPanel } from "@/components/admin/demos-panel";

/**
 * Server halves of the admin pages: each reads its data with Prisma during the request and hands it
 * to the client panel as `initial`, so the first paint already has content (no fetch after hydration).
 * Filters, paging and reloads afterwards go through the /api routes, which call the same functions.
 */

export async function DashboardView({ user }: { user: AppUser }) {
  const [data, finance] = await Promise.all([dashboardData(user), canSeeFinance(user) ? financeReport(user, { limit: 1 }) : null]);
  return <DashboardPanel user={user} initial={data} finance={finance?.totalsByCurrency ?? null} />;
}

export async function ProjectsView({ user }: { user: AppUser }) {
  return <ProjectsPanel user={user} initial={await listProjects(user, new URLSearchParams(PROJECTS_FIRST_QUERY))} />;
}

export async function ProjectView({ user, id }: { user: AppUser; id: string }) {
  if (!/^[1-9]\d*$/.test(id)) notFound();
  if (!isAdmin(user)) {
    const member = await prisma.project_member.findUnique({ where: { project_id_user_id: { project_id: BigInt(id), user_id: user.id } }, select: { user_id: true } });
    if (!member) notFound();
  }
  const detail = await getProject(id).catch(() => null);
  if (!detail) notFound();
  return <ProjectDetailPanel id={id} user={user} initial={detail} />;
}

export async function FinanceView({ user }: { user: AppUser }) {
  return <FinancePanel user={user} initial={await financeReport(user, {})} />;
}

export async function MessagesView() {
  return <MessagesPanel initial={await listMessages({ page: 1, pageSize: 25 })} />;
}

export async function DemosView() {
  return <DemosPanel initial={await listDemos()} />;
}
