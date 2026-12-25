"use client";

import { useEffect } from "react";
import { BrandG } from "@/components/ui/brand-g";
import { locales } from "@/i18n/translations";

/**
 * Page changes on the public site (styles: app/nav.css). Every page arrives behind a wall in two halves: a line of
 * light runs down the middle, breaking around the golden G in its circle, and wall and emblem split open. That is CSS alone, so it never
 * waits for JavaScript. Leaving through a link closes the halves first (`data-gp-leaving` on <html>), then the
 * browser loads the next page, which starts closed and opens again.
 *
 * The home page keeps its wall closed until its 3D scene is drawn (`openWall`), and opens by itself after
 * --open-at if that never happens.
 */
const CLOSE_MS = 740;
/** The line and the emblem are complete (see app/nav.css); the wall never opens before that. */
const DRAWN_MS = 850;
const root = () => document.documentElement;
let safety: ReturnType<typeof setTimeout> | undefined;

function reopen() { clearTimeout(safety); delete root().dataset.gpLeaving; }

/** Plays the outro, then goes to `href`. Straight away for people who asked for less motion. */
export function leavePage(href: string) {
  const go = () => window.location.assign(href);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || "gpLeaving" in root().dataset) return go();
  root().dataset.gpLeaving = "";
  setTimeout(go, CLOSE_MS);
  // a slow or failed load gives the page back, so there is always something to read
  safety = setTimeout(reopen, CLOSE_MS + 2500);
}

/** Opens the home page's wall now, unless it already opened by itself. */
export function openWall() {
  const opening = document.querySelector(".gp-split i")?.getAnimations()[0];
  if (!opening) return;
  const at = Number(opening.currentTime ?? 0);
  if (at >= Number(opening.effect?.getTiming().delay ?? 0)) return;
  setTimeout(() => { root().dataset.gpOpen = ""; }, Math.max(0, DRAWN_MS - at));
}

/** Browsers that support it fetch a page when its link is hovered or pressed, so it is there when the halves close. */
const PREFETCH = JSON.stringify({
  prefetch: [{
    where: { and: [
      { href_matches: locales.flatMap((l) => [`/${l}`, `/${l}/*`]) },
      { not: { href_matches: locales.map((l) => `/${l}/client*`) } },
    ] },
    eagerness: "moderate",
  }],
});

export function PageSplit() {
  useEffect(() => {
    // on window, after every other handler, so a link that does its own thing is left alone
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const to = new URL(link.href), here = window.location;
      if (to.origin !== here.origin || (to.hash && to.pathname === here.pathname && to.search === here.search)) return;
      e.preventDefault();
      leavePage(to.href);
    };
    // back or forward to a page the browser kept as it was: open it again
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      root().dataset.gpLeaving = "";
      void root().offsetWidth; // restarts the opening
      reopen();
    };
    window.addEventListener("click", onClick);
    window.addEventListener("pageshow", onShow);
    return () => { window.removeEventListener("click", onClick); window.removeEventListener("pageshow", onShow); };
  }, []);

  return <>
    <div className="gp-split" aria-hidden="true"><i><BrandG /></i><i><BrandG /></i></div>
    <script type="speculationrules" dangerouslySetInnerHTML={{ __html: PREFETCH }} />
  </>;
}
