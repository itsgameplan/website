"use client";

import { useEffect, useState } from "react";
import { SiteNav } from "@/components/site-nav";
import { SmoothScroll } from "@/components/ui/smooth-scroll";
import dynamic from "next/dynamic";
import { HeroSection } from "@/components/sections/hero-section";
import { BuiltSection } from "@/components/sections/built-section";
import { AboutSection } from "@/components/sections/about-section";
import { VenturesSection } from "@/components/sections/ventures-section";
import { AdvisorySection } from "@/components/sections/advisory-section";
import { MomentumSection } from "@/components/sections/momentum-section";
import { SectorsSection } from "@/components/sections/sectors-section";
import { ProcessSection } from "@/components/sections/process-section";
import { SiteFooter } from "@/components/sections/site-footer";
import { type Chapter, type Dictionary, type Locale } from "@/i18n/translations";

const MorphingParticleScene = dynamic(() => import("@/components/ui/morphing-particle-scene").then((mod) => mod.MorphingParticleScene), { ssr: false });

export function GameplanHome({ locale, t }: { locale: Locale; t: Dictionary }) {
  const [soundOn, setSoundOn] = useState(false);
  const [replayKey, setReplayKey] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const jump = (id: Chapter) => {
    const target = document.getElementById(id);
    if (!target) return;
    // glide with the smooth-scroll engine when it is running, so jumps feel like the rest of the page
    if (window.__gpLenis && !reducedMotion) window.__gpLenis.scrollTo(target, { duration: 1.8 });
    else target.scrollIntoView({ behavior: reducedMotion ? "instant" : "smooth" });
  };
  const playSound = () => {
    if (!soundOn) return;
    try {
      const context = new AudioContext();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(620, context.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(390, context.currentTime + 0.07);
      gain.gain.setValueAtTime(0.025, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.09);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.09);
      oscillator.onended = () => void context.close();
    } catch { /* audio is optional */ }
  };
  const navClick = (id: Chapter) => { playSound(); jump(id); };

  return <div className={`gp-site gp-home ${locale === "ar" ? "gp-ar" : ""}`}>
    <SmoothScroll />
    <SiteNav locale={locale} t={t} page="home" home={{ onTop: () => navClick("home"), soundOn, onSound: () => setSoundOn(!soundOn) }} />

    <MorphingParticleScene />
    <main>
      <div id="gp-morph-track" className="gp-morph-track">
        <HeroSection t={t} onNavigate={navClick} replayKey={replayKey} />
        <BuiltSection t={t} />
        <SectorsSection locale={locale} />
        <ProcessSection t={t} locale={locale} />
        <VenturesSection t={t} />
        <AdvisorySection t={t} />
      </div>
      <MomentumSection t={t} />
      <AboutSection t={t} locale={locale} />
    </main>
    <SiteFooter t={t} locale={locale} onNavigate={navClick} onReplay={() => { jump("home"); setReplayKey((k) => k + 1); }} />
    {reducedMotion && <button className="gp-replay-floating" onClick={() => setReplayKey((k) => k + 1)}>{t.replay}</button>}
  </div>;
}
