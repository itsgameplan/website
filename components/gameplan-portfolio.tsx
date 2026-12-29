"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { AboutSection } from "@/components/sections/about-section";
import { AdvisorySection } from "@/components/sections/advisory-section";
import { BuiltSection } from "@/components/sections/built-section";
import { HeroSection } from "@/components/sections/hero-section";
import { MomentumSection } from "@/components/sections/momentum-section";
import { SiteFooter } from "@/components/sections/site-footer";
import { VenturesSection } from "@/components/sections/ventures-section";
import { SiteNav } from "@/components/site-nav";
import { SmoothScroll } from "@/components/ui/smooth-scroll";
import { useChapters } from "@/components/ui/use-chapters";
import type { Dictionary, Locale } from "@/i18n/translations";
import { pagePath } from "@/lib/site-links";

const MorphingParticleScene = dynamic(() => import("@/components/ui/morphing-particle-scene").then((mod) => mod.MorphingParticleScene), { ssr: false });

/** Our portfolio: the stream of particles that becomes Cairo Tech's loader, ASL's vault, Momentum and the balls of our heritage in sport. */
export function GameplanPortfolio({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { jump, go, reducedMotion, soundOn, onSound } = useChapters(locale);
  const [replayKey, setReplayKey] = useState(0);

  return <div className={`gp-site gp-home ${locale === "ar" ? "gp-ar" : ""}`}>
    <SmoothScroll />
    <SiteNav locale={locale} t={t} page="portfolio" home={{ soundOn, onSound }} />
    <MorphingParticleScene />
    <main>
      <div id="gp-morph-track" className="gp-morph-track">
        <HeroSection t={t} onNavigate={go} replayKey={replayKey} />
        <BuiltSection t={t} />
        <VenturesSection t={t} />
        <AdvisorySection t={t} />
      </div>
      <MomentumSection t={t} />
      <AboutSection t={t} locale={locale} />
    </main>
    <SiteFooter t={t} locale={locale} onNavigate={go} onReplay={() => { jump("home"); setReplayKey((k) => k + 1); }} langHref={pagePath(locale === "en" ? "ar" : "en", "portfolio")} />
    {reducedMotion && <button className="gp-replay-floating" onClick={() => setReplayKey((k) => k + 1)}>{t.replay}</button>}
  </div>;
}
