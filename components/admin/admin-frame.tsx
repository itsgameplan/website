"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Inbox, LogOut, MonitorPlay, Settings } from "lucide-react";
import { authClient } from "@/lib/auth-client";

const SECTIONS = [
  { href: "/admin", label: "Messages", Icon: Inbox },
  { href: "/admin/demos", label: "Demos", Icon: MonitorPlay },
  { href: "/admin/settings", label: "Settings", Icon: Settings },
];

/** Top bar + side panel shared by every admin page. */
export function AdminFrame({ user, children }: { user: { name: string; email: string }; children: ReactNode }) {
  const path = usePathname();
  const signOut = async () => { await authClient.signOut(); window.location.assign("/admin/login"); };
  return (
    <div className="ga-shell">
      <header className="ga-top">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/gameplan-logo-white.png" alt="Gameplan" width={120} height={30} />
        <span className="ga-top-title">Admin</span>
        <div className="ga-top-user">
          <span className="ga-muted">{user.email}</span>
          <button type="button" className="ga-btn ga-btn-ghost" onClick={signOut}><LogOut size={15} />Sign out</button>
        </div>
      </header>
      <div className="ga-frame">
        <nav className="ga-side" aria-label="Admin sections">
          {SECTIONS.map(({ href, label, Icon }) => {
            const on = href === "/admin" ? path === "/admin" : path.startsWith(href);
            return (
              <a key={href} href={href} className={`ga-side-link ${on ? "is-on" : ""}`} aria-current={on ? "page" : undefined}>
                <Icon size={16} aria-hidden="true" />{label}
              </a>
            );
          })}
        </nav>
        <main className="ga-main">{children}</main>
      </div>
    </div>
  );
}
