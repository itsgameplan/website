import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { isAdmin, type AppUser } from "@/lib/permissions";
import { currentUser, unreadNotifications } from "@/lib/admin-data";
import { dbTarget } from "@/lib/db";
import { AdminFrame } from "@/components/admin/admin-frame";

/**
 * All workspace pages require an active staff role; legacy pages also require admin.
 * The frame (top bar + side panel) shows as soon as the user is known; the page's own data
 * streams in behind its own boundary, with a skeleton meanwhile.
 */
export async function AdminGate({ children, adminOnly = false }: { children: (user: AppUser) => ReactNode; adminOnly?: boolean }) {
  const user = await currentUser();
  if (!user) redirect("/admin/login");
  if (adminOnly && !isAdmin(user)) redirect("/admin/dashboard");
  const unread = await unreadNotifications(user.id).catch(() => 0);
  const target = process.env.NODE_ENV === "production" ? null : dbTarget();
  return (
    <AdminFrame user={user} unread={unread} dbTarget={target}>
      <Suspense fallback={<PanelSkeleton />}>{children(user)}</Suspense>
    </AdminFrame>
  );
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

/** Whole-page placeholder (before the session is known): the frame's outline plus a panel skeleton. */
export const AdminLoading = () => (
  <div className="ga-shell gx-bg">
    <header className="ga-top"><span className="gx-sk gx-sk-logo" /></header>
    <div className="ga-frame">
      <nav className="ga-side" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <span key={i} className="gx-sk gx-sk-nav" />)}</nav>
      <main className="ga-main"><PanelSkeleton /></main>
    </div>
  </div>
);
