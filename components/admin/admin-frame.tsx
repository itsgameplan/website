"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, BriefcaseBusiness, ChartNoAxesCombined, ChevronDown, Inbox, LayoutDashboard, LayoutGrid, LogOut, Mail, MonitorPlay, Settings, Sparkles } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { NotificationBell } from "@/components/admin/notification-bell";
import { QualityPicker } from "@/components/admin/quality";
import { ThemePicker } from "@/components/admin/theme-picker";

const SECTIONS = [
  { href: "/admin/dashboard", label: "Dashboard", Icon: LayoutDashboard, admin: false, finance: false },
  { href: "/admin/projects", label: "Projects", Icon: BriefcaseBusiness, admin: false, finance: false },
  { href: "/admin/finance", label: "Finance", Icon: ChartNoAxesCombined, admin: false, finance: true },
  { href: "/admin/notifications", label: "Notifications", Icon: Bell, admin: false, finance: false },
  { href: "/admin/intelligence", label: "Intelligence", Icon: Sparkles, admin: false, finance: false },
  { href: "/admin", label: "Messages", Icon: Inbox, admin: true, finance: false },
  { href: "/admin/demos", label: "Demos", Icon: MonitorPlay, admin: true, finance: false, sales: true },
  { href: "/admin/settings", label: "Settings", Icon: Settings, admin: true, finance: false },
];

const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

/** Top bar + side panel shared by every admin page. */
export function AdminFrame({ user, unread: initialUnread = 0, dbTarget, children }: { user: { name: string; email: string; role?: string }; unread?: number; dbTarget?: "local" | "production" | null; children: ReactNode }) {
  const path = usePathname();
  const [unread, setUnread] = useState(initialUnread);
  const first = useRef(true);
  // the server sent the count with the page; refresh it (cheap count query) on later navigations
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    fetch("/api/admin/notifications?count=1", { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).then((data) => setUnread(data?.unread || 0)).catch(() => {});
  }, [path]);
  // the Notifications page announces changes so the badge stays in step
  useEffect(() => {
    const on = (e: Event) => setUnread(Number((e as CustomEvent).detail) || 0);
    window.addEventListener("gx-unread", on);
    return () => window.removeEventListener("gx-unread", on);
  }, []);
  const admin = user.role === "OWNER" || user.role === "ADMIN";
  const finance = admin || user.role === "FINANCE";
  const sales = user.role === "SALES";
  const signOut = async () => { await authClient.signOut(); window.location.assign("/admin/login"); };
  return (
    <div className="ga-shell">
      <header className="ga-top">
        <Link href="/admin/dashboard" className="gx-brand" aria-label="Gameplan workspace home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/gameplan-logo-white.png" alt="Gameplan" width={120} height={30} />
        </Link>
        <div className="gx-top-bar">
          <span className="gx-top-chip"><LayoutGrid size={15} aria-hidden="true" />Workspace</span>
          {dbTarget && (
            <span className={`gx-db gx-db-${dbTarget}`} title={`DATABASE_TARGET=${dbTarget} (switch with npm run db:local / db:production)`}>
              <i aria-hidden="true" />{dbTarget === "local" ? "Local" : "Production"}
            </span>
          )}
          <div className="ga-top-user">
            <ThemePicker />
            <NotificationBell unread={unread} onUnread={setUnread} />
            <details className="gx-me-menu">
              <summary className="gx-me">
                <span className="gp-sr">Account menu</span>
                <span className="gx-me-avatar" aria-hidden="true">{initials(user.name || user.email)}</span>
                <span className="gx-me-text"><strong>{user.name}</strong><small>{user.role?.replaceAll("_", " ").toLowerCase()}</small></span>
                <ChevronDown size={16} className="gx-me-chev" aria-hidden="true" />
              </summary>
              <div className="gx-me-pop">
                <span className="ga-muted ga-small">{user.email}</span>
                <QualityPicker />
                <Link href="/admin/settings/email" className="ga-btn ga-btn-ghost"><Mail size={15} />Email settings</Link>
                <button type="button" className="ga-btn ga-btn-ghost" onClick={signOut}><LogOut size={15} />Sign out</button>
              </div>
            </details>
          </div>
        </div>
      </header>
      <div className="ga-frame">
        <nav className="ga-side" aria-label="Admin sections">
          {SECTIONS.filter((section) => (!section.admin || admin || (sales && section.sales)) && (!section.finance || finance)).map(({ href, label, Icon }, i) => {
            const on = href === "/admin" ? path === "/admin" : path.startsWith(href);
            return (
              <Link key={href} href={href} prefetch className={`ga-side-link ${on ? "is-on" : ""}`} aria-current={on ? "page" : undefined} style={{ ["--i" as string]: i }}>
                <Icon size={17} aria-hidden="true" /><span>{label}</span>
                {href === "/admin/notifications" && unread > 0 && <span className="ga-count gx-pulse">{unread}</span>}
              </Link>
            );
          })}
        </nav>
        <main className="ga-main">{children}</main>
      </div>
    </div>
  );
}
