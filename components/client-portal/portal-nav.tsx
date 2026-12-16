"use client";

import { useState, type CSSProperties, type PointerEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronsLeft, Globe, House, Languages, Lock, LogOut, MonitorPlay, Route, Sparkles } from "lucide-react";
import { preference } from "@/components/admin/appearance";
import { ThemePicker } from "@/components/admin/theme-picker";
import { leavePage } from "@/components/client-portal/portal-motion";
import { clientPortal } from "@/i18n/client-portal";
import type { Locale } from "@/i18n/translations";
import { asNavWidth, NAV_KEY } from "@/lib/portal-look";

const { set: setWidth, use: useWidth } = preference(NAV_KEY, asNavWidth);

/**
 * The portal's glass side bar; on a phone, a bar along the bottom. A light marker flows to the section you are in
 * (--at is its place in the list). Without a project, everything about projects is locked; the pages check that themselves.
 */
export function PortalNav({ locale, name, locked }: { locale: Locale; name: string; locked: boolean }) {
  const c = clientPortal[locale], base = `/${locale}/client`;
  const path = usePathname();
  const slim = useWidth() === "slim";
  const [busy, setBusy] = useState(false);
  const items = [
    { href: `${base}/dashboard`, label: c.home, Icon: House, free: true },
    { href: `${base}/demos`, label: c.demos, Icon: MonitorPlay, free: true },
    { href: `${base}/progress`, label: c.development, Icon: Route, also: `${base}/projects` },
    { href: `${base}/intelligence`, label: c.intelligence, Icon: Sparkles },
    { href: `${base}/solutions`, label: c.solutions, Icon: Globe },
  ];
  const at = Math.max(0, items.findIndex((i) => path.startsWith(i.href) || (i.also && path.startsWith(i.also))));
  const other = locale === "ar" ? "en" : "ar";
  const signOut = async () => {
    setBusy(true);
    const done = await fetch("/api/client/logout", { method: "POST" }).then((r) => r.ok, () => false);
    if (done) leavePage(() => window.location.replace(base)); else setBusy(false);
  };
  // the highlight on the glass follows the pointer
  const shine = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - box.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - box.top}px`);
  };
  return (
    <aside className="cp-side">
      <div className="cp-rail" onPointerMove={shine}>
        <div className="cp-brand">
          <Link href={`${base}/dashboard`} className="cp-logo" aria-label="Gameplan">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/gameplan-logo-white.png" alt="" /><span aria-hidden="true">G</span>
          </Link>
          <button type="button" className="cp-fold" aria-expanded={!slim} aria-label={slim ? c.expand : c.collapse} title={slim ? c.expand : c.collapse} onClick={() => setWidth(slim ? "wide" : "slim")}><ChevronsLeft size={16} aria-hidden="true" /></button>
        </div>
        <nav className="cp-tabs" aria-label={c.menu} style={{ "--at": at } as CSSProperties}>
          {/* phones: the bar itself, with a notch that the raised circle sits in */}
          <span className="cp-bar" aria-hidden="true"><span><i /><svg viewBox="0 0 120 72" preserveAspectRatio="none"><path d="M0 0C20 0 25 13 29 24C35 41 46 48 60 48S85 41 91 24C95 13 100 0 120 0V72H0Z" /></svg><i /></span></span>
          <span className="cp-blob" aria-hidden="true"><i /></span>
          {items.map(({ href, label, Icon, free }, i) => (locked && !free
            ? <span key={href} className="cp-tab is-locked" role="link" aria-disabled="true" tabIndex={0} aria-label={`${label}. ${c.locked}`} data-tip={c.locked}><Icon size={19} aria-hidden="true" /><span>{label}</span><Lock size={13} className="cp-lock" aria-hidden="true" /></span>
            : <Link key={href} href={href} className={`cp-tab ${i === at ? "is-on" : ""}`} aria-current={i === at ? "page" : undefined} aria-label={label} data-tip={label}><Icon size={19} aria-hidden="true" /><span>{label}</span></Link>
          ))}
        </nav>
        <div className="cp-tools">
          <span className="cp-who">{name}</span>
          <ThemePicker labels={c.look} />
          <a className="gx-icon-round" href={path.replace(/^\/[^/]+/, `/${other}`)} hrefLang={other} lang={other} aria-label={c.language} title={c.language}><Languages size={18} aria-hidden="true" /></a>
          <button type="button" className="gx-icon-round" disabled={busy} onClick={signOut} aria-label={c.signOut} title={c.signOut}><LogOut size={17} aria-hidden="true" /></button>
        </div>
      </div>
    </aside>
  );
}
