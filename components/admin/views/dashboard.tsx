import { prisma } from "@/lib/db";
import { isAdmin, type AppUser } from "@/lib/permissions";
import { dashboardData, listMessages } from "@/lib/admin-data";
import { DashboardPanel, type DashboardMessages } from "@/components/admin/dashboard-panel";

/**
 * Server halves of the admin pages: each reads its data with Prisma during the request and hands it
 * to the client panel as `initial`, so the first paint already has content (no fetch after hydration).
 * Filters, paging and reloads afterwards go through the /api routes, which call the same functions.
 * One file per page, so a page only ships the scripts of its own panel.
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
