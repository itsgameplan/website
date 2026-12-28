"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { IntegrateSection } from "@/components/sections/integrate-section";
import { finaleCopy } from "@/i18n/service-pages";
import type { Locale } from "@/i18n/translations";
import { pagePath } from "@/lib/site-links";

/** In window heights, counted from when the section before it is fully read: the glitch, then the camera's way out of the screen. The rest is .gp-finale-run. */
const GLITCH = .4, OUT = [1.15, 2.75], WORDS = [2.4, 2.8];
/** How long the picture takes to tear back into the old one, in ms (gp-finale-back in gameplan.css). */
const BACK = 650;
const ease = ([a, b]: number[], x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * The way out of the old computer on /software. "The time to integrate AI" stays put, its picture tears, and the orb is there in
 * full colour on a modern screen (lib/finale-scene.ts); scrolling on backs the camera out into a white room, and scrolling up tears it back into the old picture. `data-hd` takes the
 * glass of the tube away again (.gp-page-software in gameplan.css), for this section and the footer after it.
 */
export function FinaleSection({ locale }: { locale: Locale }) {
  const c = finaleCopy[locale];
  const track = useRef<HTMLDivElement>(null), before = useRef<HTMLDivElement>(null), stage = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [hd, setHd] = useState(false);
  const [back, setBack] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = track.current, first = before.current, room = stage.current, picture = canvas.current;
    if (!el || !first || !room || !picture) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let scene: ReturnType<typeof import("@/lib/finale-scene").startFinale> | undefined, gone = false, flat = still, on = false, leaving = 0;
    const follow = () => {
      const height = window.innerHeight;
      const s = flat ? 0 : (height - first.offsetHeight - el.getBoundingClientRect().top) / height;
      const now = flat ? room.getBoundingClientRect().top < height * .5 : s > GLITCH;
      if (now !== on) {
        on = now; setHd(now);
        clearTimeout(leaving);
        leaving = now || flat ? 0 : window.setTimeout(() => { leaving = 0; setBack(false); follow(); }, BACK);
        setBack(leaving > 0);
        scene?.glitch(!now);
      }
      if (flat) return;
      const p = Math.min(1, Math.max(0, (s - OUT[0]) / (OUT[1] - OUT[0]))), words = ease(WORDS, s);
      scene?.play(s > GLITCH - .15 || leaving > 0);
      scene?.zoom(p);
      room.style.setProperty("--words", String(words));
      room.toggleAttribute("data-words", words > .5);
    };
    const measure = new ResizeObserver(() => { el.style.setProperty("--before", `${first.offsetHeight}px`); follow(); });
    measure.observe(first);
    window.addEventListener("scroll", follow, { passive: true });
    window.addEventListener("resize", follow);
    const near = new IntersectionObserver(async (all) => {
      if (!all.some((e) => e.isIntersecting)) return;
      near.disconnect();
      try {
        const { startFinale } = await import("@/lib/finale-scene");
        if (gone) return;
        scene = startFinale(picture, still, (top, bottom) => { room.style.setProperty("--over", `${top}px`); room.style.setProperty("--under", `${bottom}px`); });
        follow();
        await scene.ready;
      } catch { // no WebGL: the monitor drawn in CSS, as an ordinary section
        if (gone) return;
        flat = true;
        setFailed(true);
        room.style.cssText = "";
        requestAnimationFrame(follow);
      }
    }, { rootMargin: "1400px 0px" });
    near.observe(el);
    return () => { gone = true; clearTimeout(leaving); near.disconnect(); measure.disconnect(); scene?.stop(); window.removeEventListener("scroll", follow); window.removeEventListener("resize", follow); };
  }, []);

  // the button is out of sight until the camera is back; reaching it with the keyboard brings the page there
  const reveal = () => {
    const el = track.current;
    if (el && !stage.current?.hasAttribute("data-words") && getComputedStyle(stage.current!).position === "sticky")
      window.scrollTo({ top: el.getBoundingClientRect().bottom + window.scrollY - window.innerHeight * 1.1 });
  };

  return (
    <div ref={track} className="gp-finale" data-hd={hd || undefined} data-back={back || undefined} data-flat={failed || undefined}>
      <div ref={before} className="gp-finale-before"><IntegrateSection locale={locale} covered={hd} /></div>
      <section ref={stage} className="gp-finale-stage">
        <div className="gp-finale-monitor" aria-hidden="true"><i /></div>
        {!failed && <canvas ref={canvas} aria-hidden="true" />}
        <div className="gp-finale-title"><h2 className="gp-display">{c.title}</h2></div>
        <div className="gp-finale-end">
          <p className="gp-display">{c.waiting}</p>
          <a className="gp-finale-cta" href={pagePath(locale, "contact")} onFocus={reveal}>{c.cta}<ArrowUpRight size={20} aria-hidden="true" /></a>
        </div>
      </section>
      <div className="gp-finale-run" aria-hidden="true" />
    </div>
  );
}
