"use client";

import type { ReactNode } from "react";
import { SiteNav } from "@/components/site-nav";
import { leavePage } from "@/components/ui/page-split";
import { SmoothScroll } from "@/components/ui/smooth-scroll";
import { SiteFooter } from "@/components/sections/site-footer";
import type { Chapter, Dictionary, Locale } from "@/i18n/translations";
import { pagePath, type SitePage } from "@/lib/site-links";

/** Shared frame for the standalone pages: backdrop, navigation bar, footer. */
export function PageShell({ locale, t, page, children }: { locale: Locale; t: Dictionary; page: SitePage; children: ReactNode }) {
  const other: Locale = locale === "en" ? "ar" : "en";
  const goHome = (id: Chapter) => leavePage(id === "home" ? `/${locale}` : `/${locale}#${id}`);
  return (
    <div className={`gp-site gp-page gp-page-${page} ${locale === "ar" ? "gp-ar" : ""}`}>
      <SmoothScroll />
      <div className="gp-page-backdrop" aria-hidden="true"><span /><span /><span /></div>
      <SiteNav locale={locale} t={t} page={page} />
      <main>{children}</main>
      <SiteFooter t={t} locale={locale} onNavigate={goHome} onReplay={() => goHome("home")} langHref={pagePath(other, page)} />
    </div>
  );
}
