import type { AppUser } from "@/lib/permissions";
import { listFolders, listProjects } from "@/lib/admin-data";
import { ProjectsPanel } from "@/components/admin/projects-panel";
import { isGroupedView, parseProjectsQuery, projectsApiQuery } from "@/lib/admin-queries";

/** Server half of the page; see views/dashboard.tsx. */
export async function ProjectsView({ user, query = {} }: { user: AppUser; query?: Record<string, string> }) {
  // with folders in use, the first view shows them as cards and lists only the unfiled projects (as ProjectsPanel asks)
  const folders = await listFolders(user);
  const filters = parseProjectsQuery(query);
  const grouped = isGroupedView(filters, folders.folders.some((f) => f.count > 0));
  const projects = await listProjects(user, projectsApiQuery(filters, grouped));
  return <ProjectsPanel user={user} initial={projects} initialFolders={folders} initialQuery={query} />;
}
