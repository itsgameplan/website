"use client";

import { useEffect, useRef } from "react";
import { ArrowUpRight } from "lucide-react";
import type { GlassShape } from "@/lib/glass-shapes";
import { beforehand } from "@/lib/render-quality";

export type GlassLink = { shape: GlassShape; title: string; href: string };

export function useGlassStage(kind: "services" | "sectors") {
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = row.current, canvas = el?.querySelector("canvas");
    if (!el || !canvas) return;
    let stop: (() => void) | undefined, gone = false;
    const callOff = beforehand(el, 800, async () => {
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
      } catch { /* no WebGL: the pictures stay */ }
    });
    return () => { gone = true; callOff(); stop?.(); };
  }, [kind]);
  return row;
}

export function GlassLinks({ links, onFocus }: { links: GlassLink[]; onFocus?: () => void }) {
  const row = useGlassStage("services");

  return (
    <div ref={row} className="gp-glass" onFocus={onFocus}>
      <canvas aria-hidden="true" />
      {links.map((l) => (
        <a key={l.shape} href={l.href} data-shape={l.shape}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <span className="gp-glass-slot" data-glass-slot><span><img src={"/services/room-" + l.shape + ".webp"} alt="" loading="lazy" decoding="async" width={440} height={484} /></span></span>
          <span className="gp-glass-title gp-display">{l.title}<ArrowUpRight aria-hidden="true" /></span>
        </a>
      ))}
    </div>
  );
}
