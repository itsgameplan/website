import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { isAdmin, type AppUser } from "@/lib/permissions";
import { currentUser, unreadNotifications } from "@/lib/admin-data";
import { dbTarget } from "@/lib/db";
import { AdminFrame } from "@/components/admin/admin-frame";
import { SidePanelLoading } from "@/components/ui/side-panel";

/** Every workspace page requires an active staff role; some also require admin. The page's own data streams in behind its own boundary, with a skeleton meanwhile. */
export async function AdminGate({ children, adminOnly = false }: { children: (user: AppUser) => ReactNode; adminOnly?: boolean }) {
  const user = await currentUser();
  if (!user) redirect("/admin/login");
  if (adminOnly && !isAdmin(user)) redirect("/admin/dashboard");
  return <Suspense fallback={<PanelSkeleton />}>{children(user)}</Suspense>;
}

/** The side panel and top bar around the workspace pages. Pages check access themselves; without a user there is no frame, only the page's redirect. */
export async function WorkspaceFrame({ children }: { children: ReactNode }) {
  const user = await currentUser();
  if (!user) return children;
  const unread = await unreadNotifications(user).catch(() => 0);
  const target = process.env.NODE_ENV === "production" ? null : dbTarget();
  return <AdminFrame user={user} unread={unread} dbTarget={target}>{children}</AdminFrame>;
}

/** Placeholder for a page's content while its data loads. */
export function PanelSkeleton() {
  return (
    <section className="ga-pad gx-skeleton" aria-busy="true" aria-label="Loading">
      <div className="gx-sk gx-sk-title" />
      <div className="gx-sk gx-sk-line" />
      <div className="gx-sk-grid">{Array.from({ length: 4 }, (_, i) => <div key={i} className="gx-sk gx-sk-tile" />)}</div>
      <div className="gx-sk gx-sk-block" />
      <div className="gx-sk gx-sk-block gx-sk-short" />
    </section>
  );
}

/** The frame's outline, before the session is known. */
export const FrameLoading = () => (
  <div className="sp-shell">
    <SidePanelLoading />
    <div className="sp-col"><header className="ga-top" /><main className="ga-main"><PanelSkeleton /></main></div>
  </div>
);
