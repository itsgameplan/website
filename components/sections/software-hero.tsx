"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { AdoptionSection } from "@/components/sections/adoption-section";
import { ScrollHint } from "@/components/ui/scroll-hint";
import { softwareTitle } from "@/i18n/service-pages";
import type { Locale } from "@/i18n/translations";

/** How far the flight into the screen lasts, in window heights. The page then holds a little longer (.gp-crt-flight). */
const FLIGHT = 1.9;
const ease = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * The opening of /software: black, then a spotlight comes on over an old computer that is running code (lib/crt-scene.ts).
 * Scrolling flies the camera into its screen, and the page goes on in there: `data-inside` puts the glass of the tube over
 * everything that follows (.gp-page-software in gameplan.css), so a new section only has to be added after this one.
 */
export function SoftwareHero({ locale }: { locale: Locale }) {
  const canvas = useRef<HTMLCanvasElement>(null), track = useRef<HTMLDivElement>(null), stage = useRef<HTMLElement>(null), title = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState(false);
  const [failed, setFailed] = useState(false);
  const [inside, setInside] = useState(false);
  const [on, setOn] = useState(false);

  useEffect(() => {
    let scene: ReturnType<typeof import("@/lib/crt-scene").startCrtScene> | undefined, gone = false;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // no flight: the next section simply follows below the picture
    let flat = still;
    const follow = () => {
      const el = track.current, room = stage.current;
      if (!el || !room || !title.current) return;
      const height = window.innerHeight, top = el.getBoundingClientRect().top;
      if (flat) {
        const reached = room.getBoundingClientRect().bottom;
        setInside(reached < height * .35);
        if (reached < height * .75) setOn(true);
        return;
      }
      const p = Math.min(1, Math.max(0, -top / (height * FLIGHT)));
      scene?.zoom(p);
      room.style.opacity = String(1 - ease(.88, 1, p));
      room.style.visibility = p < 1 ? "" : "hidden";
      room.style.setProperty("--floor", String(1 - ease(.3, .6, p)));
      title.current.style.opacity = String(1 - ease(.04, .34, p));
      title.current.style.transform = `scale(${1 + 1.6 * p})`;
      setInside(p > .9);
      if (p > .92) setOn(true);
    };
    window.addEventListener("scroll", follow, { passive: true });
    window.addEventListener("resize", follow);
    follow();
    const fail = () => { // no WebGL, or a machine too weak for it: a picture of the same scene
      if (gone) return;
      flat = true;
      scene?.stop(); scene = undefined;
      setFailed(true); setLit(true);
      if (stage.current && title.current) { stage.current.style.cssText = ""; title.current.style.cssText = ""; }
      requestAnimationFrame(follow);
    };
    (async () => {
      try {
        const { startCrtScene } = await import("@/lib/crt-scene");
        if (gone || !canvas.current) return;
        scene = startCrtScene(canvas.current, still, () => setLit(true), fail);
        await scene.ready;
        // the wall between pages opens on a dark room first; the light is struck a moment later
        await document.querySelector(".gp-split i")?.getAnimations()[0]?.finished.catch(() => {});
        if (!still) await new Promise((done) => setTimeout(done, 450));
        if (!gone) { scene?.begin(); follow(); }
      } catch { fail(); }
    })();
    return () => { gone = true; scene?.stop(); window.removeEventListener("scroll", follow); window.removeEventListener("resize", follow); };
  }, []);

  return (
    <div ref={track} className="gp-crt-track" data-inside={inside || undefined} data-flat={failed || undefined}>
      <section ref={stage} className="gp-crt" data-lit={lit || undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {failed ? <img className="gp-crt-still" src="/services/software-computer.webp" alt="" /> : <canvas ref={canvas} aria-hidden="true" />}
        <div ref={title} className="gp-crt-head">
          <h1 className="gp-display gp-crt-title">
            {softwareTitle[locale].map((half) => (
              <Fragment key={half[0]}><span>{half.map((line) => <Fragment key={line}><span>{line}</span>{" "}</Fragment>)}</span>{" "}</Fragment>
            ))}
          </h1>
        </div>
      </section>
      <ScrollHint locale={locale} on={lit} />
      <AdoptionSection locale={locale} on={on} />
      <div className="gp-crt-flight" aria-hidden="true" />
    </div>
  );
}
