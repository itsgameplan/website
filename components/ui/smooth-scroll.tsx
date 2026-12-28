"use client";

import { useEffect } from "react";
import type Lenis from "lenis";
import { renderLevel } from "@/lib/render-quality";

declare global {
  interface Window { __gpLenis?: Lenis }
}

/**
 * Smooth scrolling: the page answers the wheel at once and eases to a stop, instead of stepping. Exposed on
 * window.__gpLenis so in-page navigation can glide the same way.
 */
export function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // touch screens already scroll with native momentum (Lenis leaves touch alone anyway):
    // skip it there so phones don't run an extra animation loop for nothing
    if (window.matchMedia("(hover: none) and (pointer: coarse)").matches) return;
    // on weak machines the browser's own scrolling is the quickest: it goes on while the page is busy drawing
    if (renderLevel() === 0) return;
    let lenis: Lenis | undefined;
    let frame = 0;
    let active = true;
    import("lenis").then(({ default: LenisCtor }) => {
      if (!active) return;
      lenis = new LenisCtor({
        lerp: 0.16,           // lower = more glide / drag after you stop, and a later answer to the wheel
        smoothWheel: true,
        wheelMultiplier: 1,
        touchMultiplier: 1.1,
      });
      window.__gpLenis = lenis;
      const raf = (time: number) => {
        lenis?.raf(time);
        frame = requestAnimationFrame(raf);
      };
      frame = requestAnimationFrame(raf);
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      lenis?.destroy();
      if (window.__gpLenis === lenis) delete window.__gpLenis;
    };
  }, []);
  return null;
}
