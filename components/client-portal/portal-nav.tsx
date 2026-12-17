"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Globe, House, Languages, LogOut, MonitorPlay, Route, Sparkles } from "lucide-react";
import { ThemePicker } from "@/components/admin/theme-picker";
import { leavePage } from "@/components/client-portal/portal-motion";
import { NameButton } from "@/components/ui/name-form";
import { SidePanel } from "@/components/ui/side-panel";
import { clientPortal } from "@/i18n/client-portal";
import type { Locale } from "@/i18n/translations";

/** The portal's side panel. Without a project, everything about projects is locked; the pages check that themselves. */
export function PortalNav({ locale, name, locked }: { locale: Locale; name: string; locked: boolean }) {
  const c = clientPortal[locale], base = `/${locale}/client`;
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  const items = [
    { href: `${base}/dashboard`, label: c.home, Icon: House },
    { href: `${base}/demos`, label: c.demos, Icon: MonitorPlay },
    { href: `${base}/progress`, label: c.development, Icon: Route, also: `${base}/projects`, locked },
    { href: `${base}/intelligence`, label: c.intelligence, Icon: Sparkles, locked },
    { href: `${base}/solutions`, label: c.solutions, Icon: Globe, locked },
  ];
  const at = Math.max(0, items.findIndex((i) => path.startsWith(i.href) || (i.also && path.startsWith(i.also))));
  const other = locale === "ar" ? "en" : "ar";
  const signOut = async () => {
    setBusy(true);
    const done = await fetch("/api/client/logout", { method: "POST" }).then((r) => r.ok, () => false);
    if (done) leavePage(() => window.location.replace(base)); else setBusy(false);
  };
  return (
    <SidePanel items={items} at={at} home={`${base}/dashboard`} labels={c} name={name} tools={<>
      <ThemePicker labels={c.look} />
      <NameButton url="/api/client/profile" name={name} labels={c.yourName} />
      <a className="gx-icon-round" href={path.replace(/^\/[^/]+/, `/${other}`)} hrefLang={other} lang={other} aria-label={c.language} title={c.language}><Languages size={18} aria-hidden="true" /></a>
      <button type="button" className="gx-icon-round" disabled={busy} onClick={signOut} aria-label={c.signOut} title={c.signOut}><LogOut size={17} aria-hidden="true" /></button>
    </>} />
  );
}
