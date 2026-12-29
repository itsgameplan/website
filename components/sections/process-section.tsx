import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { GlassLinks, type GlassLink } from "@/components/ui/glass-links";
import { siteNav } from "@/i18n/site-nav";
import type { Dictionary, Locale } from "@/i18n/translations";
import { canDraw } from "@/lib/render-quality";
import { pagePath } from "@/lib/site-links";
import { TEAM } from "@/lib/tunnel";

const { from: FROM, words: [START, THERE], to: TO } = TEAM.room;

/**
 * "Your turn": a white room with three black and gold objects on plinths, one for each page about what we do. The camera flies there from the marble
 * of the section before (lib/tunnel.ts, drawn behind the page), so this section lies over the end of that one and its words wait until it is there.
 */
export function ProcessSection({ t, locale }: { t: Dictionary; locale: Locale }) {
  const section = useRef<HTMLElement>(null);
  const links = useMemo<GlassLink[]>(() => {
    const { pages } = siteNav[locale];
    return [
      { shape: "queen", title: pages.operations, href: pagePath(locale, "operations") },
      { shape: "chip", title: pages.software, href: pagePath(locale, "software") },
      { shape: "rings", title: pages.marketing, href: pagePath(locale, "marketing") },
    ];
  }, [locale]);

  useEffect(() => {
    const el = section.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!canDraw()) { el.toggleAttribute("data-flat", true); return; }
    let raf = 0, last = 0, y = NaN, was = -1;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const to = FROM - el.getBoundingClientRect().top / (el.offsetHeight / (TO - FROM + 1)), dt = Math.min(.05, (now - last) / 1000);
      last = now;
      y = Number.isNaN(y) || Math.abs(to - y) > 3 ? to : y + (to - y) * (1 - Math.exp(-dt * 6));
      const shown = Math.round(Math.max(0, Math.min(1, (y - START) / (THERE - START))) * 200) / 200;
      if (shown === was) return;
      el.style.setProperty("--here", String(was = shown));
      el.toggleAttribute("data-on", shown > .5);
    };
    const sight = new IntersectionObserver(([e]) => { cancelAnimationFrame(raf); if (e.isIntersecting) raf = requestAnimationFrame(frame); });
    sight.observe(el);
    return () => { sight.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  /** A link is reached with the keyboard before the camera is there. */
  const arrive = () => { if (section.current && !section.current.matches("[data-on], [data-flat]")) section.current.scrollIntoView({ behavior: "instant" }); };

  return (
    <section ref={section} id="process" className="gp-turn" style={{ "--way": TO - FROM + 1, "--over": TEAM.end + 1 - FROM, "--there": THERE + .1 - FROM } as CSSProperties}>
      <div className="gp-turn-pin">
        <h2 className="gp-display gp-turn-title">{t.processTitle}</h2>
        <p className="gp-turn-sub">{t.processDesc}</p>
        <GlassLinks links={links} onFocus={arrive} />
      </div>
    </section>
  );
}
