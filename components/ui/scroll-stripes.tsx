"use client";

import { useEffect, useRef, type CSSProperties, type RefObject } from "react";

const COUNT = 36;
/** How many stripes are growing at once, at the front of the sequence. */
const FRONT = 5;
/** The bar expands past SHOW_AT and rests again above HIDE_AT (px), so it doesn't flicker around one point. */
const SHOW_AT = 60, HIDE_AT = 20;
/** Blue at the top of the page, violet halfway, gold at the end. */
const COLOURS = [[46, 160, 255], [122, 92, 255], [216, 164, 93]];

function colourAt(t: number) {
  const k = Math.min(COLOURS.length - 2, Math.floor(t * (COLOURS.length - 1))), f = t * (COLOURS.length - 1) - k;
  return `rgb(${COLOURS[k].map((v, i) => Math.round(v + (COLOURS[k + 1][i] - v) * f)).join(" ")})`;
}
const STRIPES = Array.from({ length: COUNT }, (_, i) => {
  const t = i / (COUNT - 1);
  return { "--h": (0.45 + 0.55 * t).toFixed(3), "--c": colourAt(t) } as CSSProperties;
});

/**
 * How far down the page the reader is: a row of stripes that lengthen and take colour one after another,
 * all of them by the last section before the footer.
 * Marks the bar with `data-scrolled` once the page has moved (styles: app/nav.css).
 */
export function ScrollStripes({ bar }: { bar: RefObject<HTMLElement | null> }) {
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const island = bar.current, stripes = row.current?.children;
    if (!island || !stripes) return;
    const shown = new Array<number>(COUNT).fill(0);
    let end = 0, frame = 0;
    const draw = () => {
      frame = 0;
      const y = window.scrollY;
      if (end > SHOW_AT && y > SHOW_AT) island.dataset.scrolled = "";
      else if (y < HIDE_AT) delete island.dataset.scrolled;
      const front = (end > 0 ? Math.min(1, Math.max(0, y / end)) : 0) * (COUNT + FRONT);
      for (let i = 0; i < COUNT; i++) {
        const level = Math.round(Math.min(1, Math.max(0, (front - i) / FRONT)) * 50) / 50;
        if (level === shown[i]) continue; // only the few at the front change
        shown[i] = level;
        (stripes[i] as HTMLElement).style.setProperty("--l", String(level));
      }
    };
    const ask = () => { frame ||= requestAnimationFrame(draw); };
    // full once the reader is in the last section: when it fills the window, or the footer is next to come in.
    // a page that ends in a scene held in place while it plays (/software) has no such section: there, the footer alone decides
    const measure = () => {
      const footer = document.querySelector(".gp-site-footer"), last = document.querySelector("main > section:last-child");
      const topOf = (el: Element) => el.getBoundingClientRect().top + window.scrollY;
      end = (footer ? topOf(footer) : document.documentElement.scrollHeight) - window.innerHeight;
      const start = last ? topOf(last) : 0;
      if (start > SHOW_AT) end = Math.min(end, start);
      ask();
    };
    const sizes = new ResizeObserver(measure);
    sizes.observe(document.body);
    window.addEventListener("resize", measure, { passive: true });
    window.addEventListener("scroll", ask, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", ask);
    };
  }, [bar]);

  return (
    <div className="gp-fold gp-island-stripes" aria-hidden="true">
      <div><div ref={row}>{STRIPES.map((style, i) => <i key={i} style={style} />)}</div></div>
    </div>
  );
}
