import { useMemo } from "react";
import { GlassLinks, type GlassLink } from "@/components/ui/glass-links";
import { Reveal } from "@/components/ui/reveal";
import { siteNav } from "@/i18n/site-nav";
import type { Dictionary, Locale } from "@/i18n/translations";
import { pagePath } from "@/lib/site-links";

/** "Your turn": three glass windows, one for each page about what we do. */
export function ProcessSection({ t, locale }: { t: Dictionary; locale: Locale }) {
  const links = useMemo<GlassLink[]>(() => {
    const { pages } = siteNav[locale];
    return [
      { shape: "square", title: pages.operations, href: pagePath(locale, "operations"), view: { src: "/services/operations.webp", width: 1024, height: 1536, unit: 1020, focus: [512, 838] } },
      { shape: "triangle", title: t.aiTitle, href: pagePath(locale, "software"), view: { src: "/services/software.webp", width: 1200, height: 1200, unit: 960, focus: [600, 600] } },
      { shape: "circle", title: pages.marketing, href: pagePath(locale, "marketing"), view: { src: "/services/marketing.webp", width: 736, height: 1040, unit: 700, focus: [358, 440] } },
    ];
  }, [locale, t]);
  return (
      <section id="process" className="gp-section gp-turn">
        <div className="gp-section-inner">
          <Reveal delay={80}><h2 className="gp-display gp-turn-title">{t.processTitle}</h2></Reveal>
          <Reveal delay={140}><p className="gp-turn-sub">{t.processDesc}</p></Reveal>
          <Reveal delay={200}><GlassLinks links={links} /></Reveal>
        </div>
      </section>
  );
}
