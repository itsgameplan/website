"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, BriefcaseBusiness, ChartNoAxesCombined, Database, Inbox, LayoutDashboard, LogOut, MonitorPlay, Settings } from "lucide-react";
import { authClient } from "@/lib/auth-client";

const SECTIONS = [
  { href: "/admin/dashboard", label: "Dashboard", Icon: LayoutDashboard, admin: false, finance: false },
  { href: "/admin/projects", label: "Projects", Icon: BriefcaseBusiness, admin: false, finance: false },
  { href: "/admin/finance", label: "Finance", Icon: ChartNoAxesCombined, admin: false, finance: true },
  { href: "/admin/notifications", label: "Notifications", Icon: Bell, admin: false, finance: false },
  { href: "/admin", label: "Messages", Icon: Inbox, admin: true, finance: false },
  { href: "/admin/demos", label: "Demos", Icon: MonitorPlay, admin: true, finance: false },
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
  const admin = user.role === "OWNER" || user.role === "ADMIN";
  const finance = admin || user.role === "FINANCE";
  const signOut = async () => { await authClient.signOut(); window.location.assign("/admin/login"); };
  return (
    <div className="ga-shell">
      <header className="ga-top">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/gameplan-logo-white.png" alt="Gameplan" width={120} height={30} />
        <span className="ga-top-title">Workspace</span>
        {dbTarget && (
          <span className={`gx-db gx-db-${dbTarget}`} title={`DATABASE_TARGET=${dbTarget}`}>
            <Database size={12} aria-hidden="true" />{dbTarget === "local" ? "Local DB" : "Production DB"}
          </span>
        )}
        <div className="ga-top-user">
          <span className="gx-me">
            <span className="gx-me-avatar" aria-hidden="true">{initials(user.name || user.email)}</span>
            <span className="gx-me-text"><strong>{user.name}</strong><small>{user.role?.replaceAll("_", " ").toLowerCase()}</small></span>
          </span>
          <button type="button" className="ga-btn ga-btn-ghost" onClick={signOut}><LogOut size={15} />Sign out</button>
        </div>
      </header>
      <div className="ga-frame">
        <nav className="ga-side" aria-label="Admin sections">
          {SECTIONS.filter((section) => (!section.admin || admin) && (!section.finance || finance)).map(({ href, label, Icon }, i) => {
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
