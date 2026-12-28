"use client";

import { ArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Constellation } from "@/components/sections/constellation";
import { SportPitch } from "@/components/sections/sport-pitch";
import { ScrollHint } from "@/components/ui/scroll-hint";
import { gatesCopy, operationsEnd, operationsTitle } from "@/i18n/service-pages";
import type { Locale } from "@/i18n/translations";
import { tilt } from "@/lib/pitch-frame";
import { sceneWay } from "@/lib/scene-way";
import { pagePath } from "@/lib/site-links";

/**
 * The page's way through the scenes, in window heights: how long the flight to the gates, the look up to the stars, the one down to the
 * pitch and the dive to the palm last, and how long the picture stands still at the start, at each of them and at the end.
 */
const WAY = sceneWay([2.2, 1.8, 2.1, 2.4], [.1, .8, 1.1, 1.1, .7]);
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The opening of /operations: a desert at night with wheat moving in front, and the flight from there to the gates of light on its horizon
 * (lib/desert-scene.ts), where the next words stand. From there the camera looks up, to a constellation of departments,
 * and down again on a football pitch at dawn. The last flight dives to a marble palm at sunrise, and the way to the contact form.
 */
export function OperationsHero({ locale }: { locale: Locale }) {
  const canvas = useRef<HTMLCanvasElement>(null), root = useRef<HTMLElement>(null), title = useRef<HTMLHeadingElement>(null), gates = useRef<HTMLDivElement>(null), sky = useRef<HTMLDivElement>(null), pitch = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [there, setThere] = useState(false);
  const [up, setUp] = useState(false);
  const [down, setDown] = useState(false);
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (still() || failed) return;
    let scene: ReturnType<typeof import("@/lib/desert-scene").startDesert> | undefined, gone = false, lookUp = 1;
    const progress = () => WAY.at(root.current);
    const onWay = (way: number) => {
      setThere(way > .86);
      setUp(way > 1.84 && way < 2.1);
      setEnded(way > 3.8);
      setDown(way > 2.988 && way < 3.006); // the players stand still on the ground: not before the camera does
      // the words before the gates and the constellation move with the picture
      const look = Math.min(1, Math.max(0, way - 1)), risen = way > 2 ? Math.min(1.5, tilt(Math.min(1, way - 2)).risen) : 0;
      if (gates.current) gates.current.style.transform = look ? `translateY(${look * lookUp * 100}%)` : "";
      if (sky.current) sky.current.style.transform = `translateY(${((look - 1) * lookUp - risen) * 100}%)`;
      if (!title.current) return;
      // the title is left behind with the wheat
      const left = Math.min(1, way / .16);
      title.current.style.opacity = String(1 - left);
      title.current.style.scale = String(1 + left * .35);
      title.current.style.visibility = left < 1 ? "" : "hidden";
    };
    const fail = () => { // no WebGL, or a machine too weak for it: pictures of the same scenes
      if (gone) return;
      for (const moved of [title, gates, sky]) moved.current?.removeAttribute("style");
      setFailed(true);
    };
    (async () => {
      try {
        const { startDesert, LOOK_UP: far } = await import("@/lib/desert-scene");
        if (gone || !canvas.current) return;
        lookUp = far;
        scene = startDesert(canvas.current, progress, onWay, fail);
        await scene.ready;
        if (!gone) { scene.begin(); setShown(true); }
      } catch { fail(); }
    })();
    return () => { gone = true; scene?.stop(); };
  }, [failed]);

  /** Who comes to a star or a player with the keyboard is taken there. */
  const reach = (here: boolean, scene: number) => {
    if (!root.current || here || failed || still()) return;
    const y = WAY.place(root.current, scene);
    if (window.__gpLenis) window.__gpLenis.scrollTo(y, { immediate: true, force: true }); else window.scrollTo({ top: y, behavior: "instant" });
  };

  const { title: sentence, points } = gatesCopy[locale];
  return (
    <section ref={root} className="gp-desert" style={{ "--way": WAY.length } as CSSProperties} data-shown={shown || undefined} data-there={there || undefined} data-up={up || undefined} data-down={down || undefined} data-ended={ended || undefined} data-flat={failed || undefined}>
      <canvas ref={canvas} aria-hidden="true" />
      <ScrollHint locale={locale} on={shown || failed} />
      <div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/services/operations-still.webp" alt="" loading="lazy" />
        <h1 ref={title}>{operationsTitle[locale].map((line) => <span key={line}>{line} </span>)}</h1>
      </div>
      <div ref={gates} className="gp-gates">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/services/operations-gates-still.webp" alt="" loading="lazy" />
        <h2>{sentence}</h2>
        <ul>{points.map((point) => <li key={point}>{point}</li>)}</ul>
      </div>
      <Constellation ref={sky} locale={locale} onReach={() => reach(up, 2)} />
      <SportPitch ref={pitch} locale={locale} onReach={() => reach(down, 3)} />
      <div className="gp-palm">
        <picture>
          <source media="(max-aspect-ratio: 9/10)" srcSet="/services/operations-palm-still-tall.webp" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/services/operations-palm-still.webp" alt="" loading="lazy" />
        </picture>
        <div>
          <h2>{operationsEnd[locale].title}</h2>
          <a href={pagePath(locale, "contact")} onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) reach(ended, 4); }}>{operationsEnd[locale].cta}<ArrowUpRight size={20} aria-hidden="true" /></a>
        </div>
      </div>
    </section>
  );
}
