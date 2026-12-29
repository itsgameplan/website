"use client";

import { useRef, useState, type CSSProperties, type SyntheticEvent } from "react";
import { ChevronDown, KeyRound, Volume2, VolumeX } from "lucide-react";
import { LangLabel } from "@/components/ui/lang-label";
import { PageSplit } from "@/components/ui/page-split";
import { ScrollStripes } from "@/components/ui/scroll-stripes";
import { useIsland } from "@/components/ui/use-island";
import { siteNav } from "@/i18n/site-nav";
import type { Dictionary, Locale } from "@/i18n/translations";
import { SERVICE_PAGES, pagePath, type SitePage } from "@/lib/site-links";

type NavPage = "home" | SitePage;
const hrefOf = (locale: Locale, page: NavPage) => (page === "home" ? `/${locale}` : pagePath(locale, page));

/** What the home page and the portfolio add to the bar: the click sound, and on the home page the logo glides to the top. */
export type HomeControls = { onTop?: () => void; soundOn: boolean; onSound: () => void };

/**
 * The public site's navigation: a black island on the top edge. At rest it shows the logo and the client portal
 * button; on hover (or near it), focus or a tap it opens to Home, Solutions, Our Portfolio and Contact. Solutions unfolds to what we do,
 * a picture from each page above its name (public/services/nav-*.webp); it is unfolded from the start, and a press on it folds it.
 * While the page is scrolled, it widens to show how far down the reader is. Styles: app/nav.css.
 */
export function SiteNav({ locale, t, page, home }: { locale: Locale; t: Dictionary; page: NavPage; home?: HomeControls }) {
  const c = siteNav[locale];
  const other: Locale = locale === "en" ? "ar" : "en";
  const bar = useRef<HTMLElement>(null);
  const { open, toggle, hide } = useIsland(bar);

  const [solutions, setSolutions] = useState(true), [was, setWas] = useState(open);
  if (was !== open) { // folded by hand, it is unfolded again the next time the bar opens
    setWas(open);
    if (open) setSolutions(true);
  }
  const unfolded = open && solutions;

  // the soft highlight glides to the link under the pointer or the keyboard
  const glide = (e: SyntheticEvent<HTMLUListElement>) => {
    const link = (e.target as Element).closest("a, button");
    if (!link) return;
    const list = e.currentTarget.style;
    // the pictures answer by growing instead
    const picture = !!link.closest(".gp-island-solutions");
    list.setProperty("--glow", picture ? "0" : "1");
    if (picture) return;
    // on wide windows the highlight is placed in the bar, on narrow ones in the list (app/nav.css)
    const frame = getComputedStyle(e.currentTarget).position === "static" && e.currentTarget.offsetParent;
    const all = (frame || e.currentTarget).getBoundingClientRect(), one = link.getBoundingClientRect();
    list.setProperty("--gx", `${one.left - all.left}px`); list.setProperty("--gy", `${one.top - all.top}px`);
    list.setProperty("--gw", `${one.width}px`); list.setProperty("--gh", `${one.height}px`);
  };

  return <>
    <header ref={bar} className="gp-island" data-open={open || undefined} data-solutions={unfolded || undefined}>
      <div className="gp-island-in">
        <a className="gp-island-home" data-island-home href={`/${locale}`} aria-label={c.toHome} onClick={home?.onTop && ((e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault(); hide(); home.onTop?.();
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
            <ul className="gp-island-list" onPointerOver={glide} onPointerMove={glide} onFocus={glide}>
              <li><a href={hrefOf(locale, "home")} aria-current={page === "home" ? "page" : undefined}>{c.pages.home}</a></li>
              <li className="gp-island-more">
                <button type="button" aria-expanded={unfolded} aria-controls="gp-island-solutions" data-here={SERVICE_PAGES.some((k) => k === page) || undefined}
                  onClick={() => setSolutions(!solutions)}>
                  {c.solutions}<ChevronDown size={15} aria-hidden="true" />
                </button>
                <div id="gp-island-solutions" className="gp-island-solutions">
                  <ul>
                    {SERVICE_PAGES.map((k, i) => (
                      <li key={k} style={{ "--i": i } as CSSProperties}>
                        <a href={hrefOf(locale, k)} aria-current={k === page ? "page" : undefined}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/services/nav-${k}.webp`} alt="" width={480} height={320} loading="lazy" /><span>{c.pages[k]}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              </li>
              <li style={{ "--i": 2 } as CSSProperties}><a href={hrefOf(locale, "portfolio")} aria-current={page === "portfolio" ? "page" : undefined}>{c.pages.portfolio}</a></li>
              <li style={{ "--i": 3 } as CSSProperties}><a href={hrefOf(locale, "contact")} aria-current={page === "contact" ? "page" : undefined}>{c.pages.contact}</a></li>
              <li className="gp-island-lang" style={{ "--i": 4 } as CSSProperties}>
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
