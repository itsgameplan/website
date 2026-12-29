"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { DawnSection } from "@/components/sections/dawn-section";
import { ProcessSection } from "@/components/sections/process-section";
import { SectorsSection } from "@/components/sections/sectors-section";
import { SiteFooter } from "@/components/sections/site-footer";
import { TeamSection } from "@/components/sections/team-section";
import { SiteNav } from "@/components/site-nav";
import { SmoothScroll } from "@/components/ui/smooth-scroll";
import { useChapters } from "@/components/ui/use-chapters";
import type { Dictionary, Locale } from "@/i18n/translations";
import { PORTFOLIO_CHAPTERS, chapterPath } from "@/lib/site-links";

const HomeScene = dynamic(() => import("@/components/ui/home-scene").then((mod) => mod.HomeScene), { ssr: false });

export function GameplanHome({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { jump, go, soundOn, onSound } = useChapters(locale);
  const [replay, setReplay] = useState(0);

  // our work used to be on this page: links to it from elsewhere go on to the portfolio
  useEffect(() => {
    const moved = PORTFOLIO_CHAPTERS.find((id) => window.location.hash === `#${id}`);
    if (moved) window.location.replace(chapterPath(locale, moved));
  }, [locale]);

  return <div className={`gp-site gp-home gp-night ${locale === "ar" ? "gp-ar" : ""}`}>
    <SmoothScroll />
    <SiteNav locale={locale} t={t} page="home" home={{ onTop: () => go("home"), soundOn, onSound }} />
    <HomeScene replay={replay} />
    <main>
      <DawnSection key={replay} locale={locale} />
      <SectorsSection locale={locale} />
      <TeamSection locale={locale} />
      <ProcessSection t={t} locale={locale} />
    </main>
    <SiteFooter t={t} locale={locale} onNavigate={go} onReplay={() => { jump("home"); setReplay((k) => k + 1); }} />
  </div>;
}
