"use client";

import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { ChevronsLeft, Lock, type LucideIcon } from "lucide-react";
import { preference } from "@/components/admin/appearance";
import { asNavWidth, NAV_KEY } from "@/lib/side-panel";

const { set: setWidth, use: useWidth } = preference(NAV_KEY, asNavWidth);

export type SideItem = { href: string; label: string; Icon: LucideIcon; locked?: boolean; badge?: number };
export type SideLabels = { menu: string; collapse: string; expand: string; locked?: string };

/**
 * The side panel of the admin and the client portal; on a phone, a bar along the bottom. A raised circle sits in a notch at the
 * section you are in (`at`, -1 for none) and glides to the next one. `tools` are the round buttons under the sections.
 * Styles: app/admin/side-panel.css.
 */
export function SidePanel({ items, at, home, labels, name, tools }: { items: SideItem[]; at: number; home: string; labels: SideLabels; name?: string; tools?: ReactNode }) {
  const slim = useWidth() === "slim";
  const fold = slim ? labels.expand : labels.collapse;
  return (
    <aside className="sp-side">
      {/* without a section the marker and its notch wait outside the panel */}
      <div className={`sp-rail ${tools ? "has-tools" : ""}`} style={{ "--at": at < 0 ? -3 : at, "--n": items.length } as CSSProperties}>
        <span className="sp-bar" aria-hidden="true"><span><i /><svg viewBox="0 0 120 72" preserveAspectRatio="none"><path d="M0 0C20 0 25 13 29 24C35 41 46 48 60 48S85 41 91 24C95 13 100 0 120 0V72H0Z" /></svg><i /></span></span>
        <div className="sp-brand">
          <Link href={home} className="sp-logo" aria-label="Gameplan">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/gameplan-logo-white.png" alt="" /><span aria-hidden="true">G</span>
          </Link>
          <button type="button" className="sp-fold" aria-expanded={!slim} aria-label={fold} title={fold} onClick={() => setWidth(slim ? "wide" : "slim")}><ChevronsLeft size={16} aria-hidden="true" /></button>
        </div>
        <nav className="sp-tabs" aria-label={labels.menu}>
          <span className={`sp-blob ${at < 0 ? "is-off" : ""}`} aria-hidden="true" />
          {items.map(({ href, label, Icon, locked, badge }, i) => (locked
            ? <span key={href} className="sp-tab is-locked" role="link" aria-disabled="true" tabIndex={0} aria-label={`${label}. ${labels.locked}`} data-tip={labels.locked}><Icon size={19} aria-hidden="true" /><span>{label}</span><Lock size={13} className="sp-lock" aria-hidden="true" /></span>
            : <Link key={href} href={href} className={`sp-tab ${i === at ? "is-on" : ""}`} aria-current={i === at ? "page" : undefined} aria-label={badge ? `${label} (${badge})` : label} data-tip={label}>
                <Icon size={19} aria-hidden="true" /><span>{label}</span>{!!badge && <b className="sp-badge">{badge > 99 ? "99+" : badge}</b>}
              </Link>
          ))}
        </nav>
        {tools && <div className="sp-tools">{name && <span className="sp-who">{name}</span>}{tools}</div>}
      </div>
    </aside>
  );
}

/** The empty panel, while it isn't known yet who is signed in. */
export const SidePanelLoading = () => <aside className="sp-side" aria-hidden="true"><div className="sp-rail is-empty" /></aside>;
