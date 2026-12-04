"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Bell, BriefcaseBusiness, ChartNoAxesCombined, Inbox, LayoutDashboard, LogOut, MonitorPlay, Settings } from "lucide-react";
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

/** Top bar + side panel shared by every admin page. */
export function AdminFrame({ user, children }: { user: { name: string; email: string; role?: string }; children: ReactNode }) {
  const path = usePathname();
  const [unread, setUnread] = useState(0);
  useEffect(() => { fetch("/api/admin/notifications", { cache: "no-store" }).then((res) => res.ok ? res.json() : null).then((data) => setUnread(data?.unread || 0)).catch(() => {}); }, [path]);
  const admin = user.role === "OWNER" || user.role === "ADMIN";
  const finance = admin || user.role === "FINANCE";
  const signOut = async () => { await authClient.signOut(); window.location.assign("/admin/login"); };
  return (
    <div className="ga-shell">
      <header className="ga-top">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/gameplan-logo-white.png" alt="Gameplan" width={120} height={30} />
        <span className="ga-top-title">Workspace</span>
        <div className="ga-top-user">
          <span className="ga-muted">{user.email}</span>
          <button type="button" className="ga-btn ga-btn-ghost" onClick={signOut}><LogOut size={15} />Sign out</button>
        </div>
      </header>
      <div className="ga-frame">
        <nav className="ga-side" aria-label="Admin sections">
          {SECTIONS.filter((section) => (!section.admin || admin) && (!section.finance || finance)).map(({ href, label, Icon }) => {
            const on = href === "/admin" ? path === "/admin" : path.startsWith(href);
            return (
              <a key={href} href={href} className={`ga-side-link ${on ? "is-on" : ""}`} aria-current={on ? "page" : undefined}>
                <Icon size={16} aria-hidden="true" />{label}{href === "/admin/notifications" && unread > 0 && <span className="ga-count">{unread}</span>}
              </a>
            );
          })}
        </nav>
        <main className="ga-main">{children}</main>
      </div>
    </div>
  );
}
