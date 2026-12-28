import { useMemo } from "react";
import { GlassLinks, type GlassLink } from "@/components/ui/glass-links";
import { Reveal } from "@/components/ui/reveal";
import { siteNav } from "@/i18n/site-nav";
import type { Dictionary, Locale } from "@/i18n/translations";
import { pagePath } from "@/lib/site-links";

/**
 * "Your turn", right after the sector grid: three glass sculptures, one for each page about what we do. The hero's particles
 * settle into the sculptures (morphing-particle-scene.tsx), so the section is tall and its content stays pinned meanwhile.
 */
export function ProcessSection({ t, locale }: { t: Dictionary; locale: Locale }) {
  const links = useMemo<GlassLink[]>(() => {
    const { pages } = siteNav[locale];
    return [
      { shape: "queen", title: pages.operations, href: pagePath(locale, "operations") },
      { shape: "chip", title: pages.software, href: pagePath(locale, "software") },
      { shape: "rings", title: pages.marketing, href: pagePath(locale, "marketing") },
    ];
  }, [locale]);
  return (
      <section id="process" className="gp-turn">
        <div id="gp-turn-pin" className="gp-section gp-turn-pin"><div className="gp-section-inner">
          <Reveal delay={80}><h2 className="gp-display gp-turn-title">{t.processTitle}</h2></Reveal>
          <Reveal delay={140}><p className="gp-turn-sub">{t.processDesc}</p></Reveal>
          <GlassLinks links={links} />
        </div></div>
      </section>
  );
}
