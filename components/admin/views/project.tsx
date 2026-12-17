import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { isAdmin, type AppUser } from "@/lib/permissions";
import { getProject } from "@/lib/admin-data";
import { ProjectDetailPanel } from "@/components/admin/project-detail-panel";

/** Server half of the page; see views/dashboard.tsx. */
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
