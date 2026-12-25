"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import type { GlassShape, GlassView } from "@/lib/glass-shapes";

export type GlassLink = { shape: GlassShape; view: GlassView; title: string; href: string };

/** The same view of the picture as through the glass, for the plain cut-out. */
const place = ({ width, height, unit, focus }: GlassView): CSSProperties => ({
  width: `${(width / unit) * 100}%`, left: `${(0.5 - focus[0] / unit) * 100}%`, top: `${(0.5 - focus[1] / unit) * 100}%`, aspectRatio: `${width} / ${height}`,
});

/**
 * A row of links, each a 3D glass window onto a picture (lib/glass-shapes.ts, loaded as the row gets near).
 * Until it is drawn, or without WebGL or JavaScript, the same pictures show cut to shape. Styles: app/gameplan.css.
 */
export function GlassLinks({ links }: { links: GlassLink[] }) {
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = row.current, canvas = el?.querySelector("canvas");
    if (!el || !canvas) return;
    let stop: (() => void) | undefined, gone = false;
    const near = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      try {
        const { startGlassShapes } = await import("@/lib/glass-shapes");
        if (gone) return;
        const anchors = el.querySelectorAll<HTMLAnchorElement>("a");
        const items = links.map(({ shape, view }, i) => ({ shape, view, link: anchors[i], slot: anchors[i].querySelector<HTMLElement>(".gp-glass-slot")! }));
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        stop = startGlassShapes(canvas, items, still, (ok) => el.toggleAttribute("data-drawn", ok));
      } catch { /* no WebGL: the cut-out pictures stay */ }
    }, { rootMargin: "800px 0px" });
    near.observe(el);
    return () => { gone = true; near.disconnect(); stop?.(); };
  }, [links]);

  return (
    <div ref={row} className="gp-glass">
      <canvas aria-hidden="true" />
      {links.map((l) => (
        <a key={l.shape} href={l.href} data-shape={l.shape}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <span className="gp-glass-slot"><span><img src={l.view.src} alt="" loading="lazy" decoding="async" style={place(l.view)} /></span></span>
          <span className="gp-glass-title gp-display">{l.title}<ArrowUpRight aria-hidden="true" /></span>
        </a>
      ))}
    </div>
  );
}
