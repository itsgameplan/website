import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { isAdmin, requireUser, type AppUser } from "@/lib/permissions";
import { AdminFrame } from "@/components/admin/admin-frame";

/** All workspace pages require an active staff role; legacy pages also require admin. */
export async function AdminGate({ children, adminOnly = false }: { children: (user: AppUser) => ReactNode; adminOnly?: boolean }) {
  const user = await requireUser().catch(() => null);
  if (!user) redirect("/admin/login");
  if (adminOnly && !isAdmin(user)) redirect("/admin/dashboard");
  return <AdminFrame user={user}>{children(user)}</AdminFrame>;
}

export const AdminLoading = () => <main className="ga-shell"><p className="ga-muted ga-pad">Loading…</p></main>;
