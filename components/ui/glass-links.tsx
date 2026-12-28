"use client";

import { useEffect, useRef } from "react";
import { ArrowUpRight } from "lucide-react";
import type { GlassShape } from "@/lib/glass-shapes";

export type GlassLink = { shape: GlassShape; title: string; href: string };

export function useGlassStage(kind: "services" | "sectors") {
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
        const items = Array.from(el.querySelectorAll<HTMLElement>("[data-shape]"), link => ({
          shape: link.dataset.shape as GlassShape,
          link,
          slot: link.querySelector<HTMLElement>("[data-glass-slot]")!,
        }));
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        stop = startGlassShapes(kind, canvas, items, still, (ok) => el.toggleAttribute("data-drawn", ok));
      } catch { /* no WebGL: the reference artwork stays */ }
    }, { rootMargin: "800px 0px" });
    near.observe(el);
    return () => { gone = true; near.disconnect(); stop?.(); };
  }, [kind]);
  return row;
}

export function GlassLinks({ links }: { links: GlassLink[] }) {
  const row = useGlassStage("services");

  return (
    <div ref={row} className="gp-glass">
      <canvas aria-hidden="true" />
      {links.map((l) => (
        <a key={l.shape} href={l.href} data-shape={l.shape}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <span className="gp-glass-slot" data-glass-slot><span><img src={"/services/glass-" + l.shape + ".webp"} alt="" loading="lazy" decoding="async" width={440} height={440} /></span></span>
          <span className="gp-glass-title gp-display">{l.title}<ArrowUpRight aria-hidden="true" /></span>
        </a>
      ))}
    </div>
  );
}
