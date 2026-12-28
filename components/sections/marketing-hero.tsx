"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import { chosenCopy, contentCopy, growthCopy, mediaCopy, prismCopy } from "@/i18n/service-pages";
import type { Locale } from "@/i18n/translations";
import { stepScenes } from "@/lib/scene-steps";
import { pagePath } from "@/lib/site-links";

/** Where each scene stands complete, in the measure of lib/prism-scene.ts, and how many seconds it takes from one to the next. */
const STOPS = [5.53, 3.82, 2.84, 1.86, .92, 0], SECONDS = [3.6, 3, 3, 3, 4];
/** How far apart they lie on the page, and how long the prism stays at the end, in window heights. The section's height is made of the same. */
const LEG = 1.1, REST = .12, LEGS = STOPS.length - 1;

/** Where a line leaves, counted like the way itself: down to 0, which is the prism. */
const at = (share: number) => ({ "--at": share }) as CSSProperties;

/**
 * The opening of /marketing: six scenes in one picture that is held in place while one scrolls (lib/prism-scene.ts). It opens on a room
 * where seven mirrors catch their pictures and move together into one work, out of which water runs over the floor; the camera goes in on the sun in it, mountains rise in front, it goes down through cloud to a river of
 * cut paper, out of that to four panels, up along ribbons of colour, and ends at a glass prism that makes them out of white light.
 * `--go` on the section says how far it still is to the prism and `--down` how far down the camera is. Until the first scene is ready
 * a picture of it stands there. Without WebGL, scripts or movement, the scenes are pictures one under the other (`data-flat`).
 */
export function MarketingHero({ locale }: { locale: Locale }) {
  const growth = growthCopy[locale], chosen = chosenCopy[locale], content = contentCopy[locale], media = mediaCopy[locale], prism = prismCopy[locale];
  const section = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null), sign = useRef<HTMLHeadingElement>(null);
  const [live, setLive] = useState(false), [fading, setFading] = useState(false), [told, setTold] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return; // pictures, from the stylesheet
    let scene: ReturnType<typeof import("@/lib/prism-scene").startPrism> | undefined, gone = false;
    const root = section.current;
    const progress = () => {
      if (!root) return STOPS[0];
      const box = root.getBoundingClientRect(), room = Math.max(1, box.height - window.innerHeight);
      const way = Math.min(1, Math.max(0, -box.top / room)) * (LEGS + REST / LEG), i = Math.min(LEGS - 1, Math.floor(way));
      return STOPS[i] + (STOPS[i + 1] - STOPS[i]) * Math.min(1, way - i);
    };
    // one scroll, one scene
    const unstep = stepScenes({
      stops: () => {
        const box = root!.getBoundingClientRect(), room = Math.max(1, box.height - window.innerHeight), top = box.top + window.scrollY;
        return STOPS.map((_, i) => Math.round(top + room * i / (LEGS + REST / LEG)));
      },
      seconds: SECONDS,
    });
    let shown = "";
    const onProgress = (t: number, down: number) => {
      const next = t.toFixed(4);
      if (next === shown || !root) return;
      shown = next;
      root.style.setProperty("--go", next);
      root.style.setProperty("--down", down.toFixed(4));
      root.toggleAttribute("data-past", t > .1); // the words at the prism are not there yet: out of reach of the keyboard too
    };
    const onFail = () => { if (!gone) { unstep(); scene?.stop(); scene = undefined; setFailed(true); } };
    const since = performance.now();
    (async () => {
      try {
        const { startPrism } = await import("@/lib/prism-scene");
        if (gone || !canvas.current) return;
        scene = startPrism(canvas.current, { progress, onProgress, onFail, onFade: () => setFading(true), onTold: () => setTold(true), title: () => sign.current });
        await scene.ready;
        if (gone) return;
        setLive(true);
        // the mirrors begin to move while the wall between pages is still drawing back
        const wall = document.querySelector(".gp-split i")?.getAnimations()[0];
        const left = wall ? Number(wall.effect?.getComputedTiming().endTime ?? 0) - Number(wall.currentTime ?? 0) - 500 : 0;
        if (left > 0) await new Promise((next) => setTimeout(next, left));
        // after a long wait the words are about to come by themselves (14s, in the stylesheet): no opening then
        if (gone) return;
        scene?.begin(performance.now() - since > 8000);
      } catch { // no WebGL: pictures of the same scenes
        onFail();
      }
    })();
    return () => { gone = true; unstep(); scene?.stop(); };
  }, []);

  return (
    <section className="gp-prism" ref={section} data-past="" data-live={live || undefined} data-fading={fading || undefined} data-told={told || undefined} data-flat={failed || undefined}>
      {/* where a finger's scroll comes to rest */}
      {STOPS.map((stop, i) => <i key={stop} className="gp-prism-stop" style={{ top: `${i * LEG * 100}svh` }} aria-hidden="true" />)}
      <div className="gp-prism-stage"><canvas ref={canvas} aria-hidden="true" /></div>
      <div className="gp-people">
        {/* in the middle of the room while the mirrors move; it fades as the work comes together */}
        <h1 style={at(4.98)}><span>{prism.title}</span></h1>
        <div>
          <p className="gp-display" style={at(4.98)}>{prism.intro}</p>
        </div>
      </div>
      <div className="gp-media">
        {/* drawn behind the mountain by the scene, which reads the words and the font from here */}
        <h2 className="gp-display" ref={sign}><span>{media.title[0]}</span> <span>{media.title[1]}</span></h2>
        {[media.what, media.how].map(([name, text], i) => <div key={name} style={at(3.52 + i * .07)}><h3>{name}</h3><p>{text}</p></div>)}
      </div>
      <div className="gp-content">
        <div>
          <h2 className="gp-display" style={at(2.47)}>{content.title}</h2>
          <p style={at(2.52)}>{content.intro}</p>
          <dl>
            {content.points.map(([name, text], i) => <div key={name} style={at(2.56 + i * .035)}><dt>{name}</dt><dd>{text}</dd></div>)}
          </dl>
        </div>
      </div>
      <div className="gp-chosen">
        <div>
          <h2 className="gp-display" style={at(1.34)}>{chosen.title}</h2>
          <p style={at(1.41)}>{chosen.intro}</p>
          <ol>
            {chosen.steps.map((step, i) => <li key={step} style={at(1.46 + i * .035)}>{step}</li>)}
          </ol>
        </div>
      </div>
      <div className="gp-growth">
        <div>
          <h2 className="gp-display" style={at(.52)}>{growth.title}</h2>
          <p style={at(.56)}>{growth.intro}</p>
        </div>
        <ul>
          {growth.points.map((point, i) => (
            <li key={point.name} style={at(.6 + i * .032)}><b className="gp-display">{point.name}</b><span>{point.desc}</span></li>
          ))}
        </ul>
      </div>
      <div className="gp-prism-words">
        <h2 className="gp-display">{prism.end}</h2>
        <div>
          <a className="gp-primary" href={pagePath(locale, "contact")}>{prism.cta}<ArrowUpRight size={19} aria-hidden="true" /></a>
        </div>
      </div>
    </section>
  );
}
