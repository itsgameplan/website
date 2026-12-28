"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ADOPTION, adoptionCopy, type Industry } from "@/i18n/service-pages";
import type { Locale } from "@/i18n/translations";

/** Counts up to the figure once the screen is on. The figure itself is always there for screen readers. */
function Percent({ value, on, wait }: { value: number; on: boolean; wait: number }) {
  const out = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = out.current;
    if (!on || !el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const start = performance.now() + wait;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 1300));
      el.textContent = String(Math.round(value * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    tick(performance.now());
    return () => { cancelAnimationFrame(frame); el.textContent = String(value); };
  }, [on, value, wait]);
  return <p className="gp-adopt-percent gp-display"><span className="gp-sr">{value}%</span><span aria-hidden="true" dir="ltr"><span ref={out}>{value}</span><small>%</small></span></p>;
}

/** The first page on the old computer's screen (components/sections/software-hero.tsx): who already uses AI, industry by industry. */
export function AdoptionSection({ locale, on }: { locale: Locale; on: boolean }) {
  const c = adoptionCopy[locale];
  const row = useRef<HTMLDivElement>(null);
  const objects = useRef<ReturnType<typeof import("@/lib/industry-objects").startIndustryObjects>>(undefined);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const el = row.current, canvas = el?.querySelector("canvas");
    if (!el || !canvas) return;
    let gone = false;
    (async () => {
      try {
        const { startIndustryObjects } = await import("@/lib/industry-objects");
        if (gone) return;
        const slots = Array.from(el.querySelectorAll<HTMLElement>("[data-object]"), (slot) => ({ shape: slot.dataset.object as Industry, slot }));
        objects.current = startIndustryObjects(canvas, slots, window.matchMedia("(prefers-reduced-motion: reduce)").matches);
        setDrawn(true);
      } catch { /* no WebGL: the figures stand on their own */ }
    })();
    return () => { gone = true; objects.current?.stop(); objects.current = undefined; };
  }, []);
  useEffect(() => { if (on && drawn) objects.current?.show(); }, [on, drawn]);

  return (
    <section className="gp-adopt" data-on={on || undefined}>
      <header>
        <p className="gp-mono gp-adopt-label"><span aria-hidden="true">&gt; </span>{c.label}</p>
        <h2 className="gp-display">{c.title}</h2>
      </header>
      <div ref={row} className="gp-adopt-row">
        <canvas aria-hidden="true" />
        <ul>
          {ADOPTION.map(({ id, percent, url }, i) => {
            const item = c.industries[id];
            return (
              <li key={id} style={{ "--i": i } as CSSProperties}>
                <h3>{item.name}</h3>
                <div className="gp-adopt-object" data-object={id} aria-hidden="true" />
                <Percent value={percent} on={on} wait={350 + i * 140} />
                <p className="gp-adopt-who">{item.who}</p>
                <a className="gp-mono" href={url} target="_blank" rel="noopener noreferrer"><span className="gp-sr">{c.source}: </span>{item.source}</a>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
