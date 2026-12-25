"use client";

import { useRef, type CSSProperties, type SyntheticEvent } from "react";
import { KeyRound, Volume2, VolumeX } from "lucide-react";
import { LangLabel } from "@/components/ui/lang-label";
import { PageSplit } from "@/components/ui/page-split";
import { ScrollStripes } from "@/components/ui/scroll-stripes";
import { useIsland } from "@/components/ui/use-island";
import { siteNav } from "@/i18n/site-nav";
import type { Dictionary, Locale } from "@/i18n/translations";
import { SERVICE_PAGES, pagePath, type SitePage } from "@/lib/site-links";

type NavPage = "home" | SitePage;
const PAGES: Exclude<NavPage, "client" | "verticals">[] = ["home", "solutions", ...SERVICE_PAGES, "contact"];
const hrefOf = (locale: Locale, page: NavPage) => (page === "home" ? `/${locale}` : pagePath(locale, page));

/** What only the home page adds to the bar: the logo glides to the top, and the click sound. */
export type HomeControls = { onTop: () => void; soundOn: boolean; onSound: () => void };

/**
 * The public site's navigation: a black island on the top edge. At rest it shows the logo and the client portal
 * button; on hover (or near it), focus or a tap it opens to every page.
 * While the page is scrolled, it widens to show how far down the reader is. Styles: app/nav.css.
 */
export function SiteNav({ locale, t, page, home }: { locale: Locale; t: Dictionary; page: NavPage; home?: HomeControls }) {
  const c = siteNav[locale];
  const other: Locale = locale === "en" ? "ar" : "en";
  const bar = useRef<HTMLElement>(null);
  const { open, toggle, hide } = useIsland(bar);

  // the soft highlight glides to the link under the pointer or the keyboard
  const glide = (e: SyntheticEvent<HTMLUListElement>) => {
    const link = (e.target as Element).closest<HTMLElement>("li");
    if (!link) return;
    const list = e.currentTarget.style;
    list.setProperty("--gx", `${link.offsetLeft}px`); list.setProperty("--gy", `${link.offsetTop}px`);
    list.setProperty("--gw", `${link.offsetWidth}px`); list.setProperty("--gh", `${link.offsetHeight}px`);
  };

  return <>
    <header ref={bar} className="gp-island" data-open={open || undefined}>
      <div className="gp-island-in">
        <a className="gp-island-home" data-island-home href={`/${locale}`} aria-label={c.toHome} onClick={home && ((e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault(); hide(); home.onTop();
        })}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon-192.png" alt="" width={28} height={28} /><span>{c.name}</span>
        </a>

        <ScrollStripes bar={bar} />

        <button type="button" className="gp-island-toggle" aria-expanded={open} aria-controls="gp-island-pages" aria-label={open ? c.close : c.open} onClick={toggle}>
          <i /><i />
        </button>

        <nav id="gp-island-pages" className="gp-fold gp-island-pages" aria-label={t.primaryNavigation}>
          <div>
            <ul onPointerOver={glide} onFocus={glide}>
              {PAGES.map((k, i) => (
                <li key={k} style={{ "--i": i } as CSSProperties}>
                  <a href={hrefOf(locale, k)} aria-current={k === page ? "page" : undefined}>{c.pages[k]}</a>
                </li>
              ))}
              <li className="gp-island-lang" style={{ "--i": PAGES.length } as CSSProperties}>
                <a href={hrefOf(other, page)} hrefLang={other} aria-label={t.switchLanguage}><LangLabel locale={locale} /></a>
                {home && <button type="button" className="gp-island-sound" onClick={home.onSound} aria-label={home.soundOn ? t.muteSounds : t.enableSounds} aria-pressed={home.soundOn}>
                  {home.soundOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>}
              </li>
            </ul>
          </div>
        </nav>

        <a className="gp-island-portal" href={pagePath(locale, "client")}><KeyRound size={14} aria-hidden="true" />{c.pages.client}</a>

      </div>
    </header>
    <PageSplit />
  </>;
}
