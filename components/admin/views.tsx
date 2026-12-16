import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { isAdmin, type AppUser } from "@/lib/permissions";
import { dashboardData, financeReport, getProject, listFolders, listMessages, listProjects } from "@/lib/admin-data";
import { listDemos } from "@/lib/demos";
import { demoScope } from "@/lib/demo-access";
import { listDemoFolders } from "@/lib/demo-folders";
import { DashboardPanel, type DashboardMessages } from "@/components/admin/dashboard-panel";
import { ProjectsPanel } from "@/components/admin/projects-panel";
import { ProjectDetailPanel } from "@/components/admin/project-detail-panel";
import { FinancePanel } from "@/components/admin/finance-panel";
import { isGroupedView, parseProjectsQuery, projectsApiQuery } from "@/lib/admin-queries";
import { MessagesPanel } from "@/components/admin/messages-panel";
import { DemosPanel } from "@/components/admin/demos-panel";

/**
 * Server halves of the admin pages: each reads its data with Prisma during the request and hands it
 * to the client panel as `initial`, so the first paint already has content (no fetch after hydration).
 * Filters, paging and reloads afterwards go through the /api routes, which call the same functions.
 */

/** Website messages waiting for a reply (owners and admins only: they are the ones who can open Messages). */
async function dashboardMessages(user: AppUser): Promise<DashboardMessages | null> {
  if (!isAdmin(user)) return null;
  const inbox = await listMessages({ box: "inbox", page: 1, pageSize: 4 });
  const weekAgo = Date.now() - 7 * 86_400_000;
  const fresh = await prisma.form_message.count({ where: { created_at: { gte: new Date(weekAgo) } } });
  return {
    inbox: inbox.boxes.inbox,
    fresh: Math.min(fresh, inbox.boxes.inbox),
    recent: inbox.messages.map((m) => ({ id: m.id, name: m.name, excerpt: m.message.replace(/\s+/g, " ").slice(0, 90), createdAt: m.createdAt })),
  };
}

export async function DashboardView({ user }: { user: AppUser }) {
  const [data, messages] = await Promise.all([dashboardData(user), dashboardMessages(user)]);
  return <DashboardPanel user={user} initial={data} messages={messages} />;
}

export async function ProjectsView({ user, query = {} }: { user: AppUser; query?: Record<string, string> }) {
  // with folders in use, the first view shows them as cards and lists only the unfiled projects (as ProjectsPanel asks)
  const folders = await listFolders(user);
  const filters = parseProjectsQuery(query);
  const grouped = isGroupedView(filters, folders.folders.some((f) => f.count > 0));
  const projects = await listProjects(user, projectsApiQuery(filters, grouped));
  return <ProjectsPanel user={user} initial={projects} initialFolders={folders} initialQuery={query} />;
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

export async function DemosView({ user }: { user: AppUser }) {
  const scope = demoScope(user);
  const [demos, folders] = await Promise.all([listDemos(scope), listDemoFolders(scope)]);
  return <DemosPanel user={user} initial={demos} initialFolders={folders} />;
}
