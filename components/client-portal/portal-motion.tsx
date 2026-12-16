"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Page changes in the portal: the page you leave drifts away, then the next one opens and its parts rise in (.gx-rise).
 * `data-cp-leaving` on <html> is the exit; <PageArrived> in the next page ends it.
 */
const EXIT_MS = 380;
const WELCOME_MS = 4200;
const root = () => document.documentElement;
/** Asked for less motion, in the system's settings or by choosing the "Light" display quality. */
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches || root().dataset.gxQualityMode === "low";
let safety: ReturnType<typeof setTimeout> | undefined;

function arrive() { clearTimeout(safety); delete root().dataset.cpLeaving; }

/** Plays the exit, then runs `next` (a navigation). Straight away for people who asked for less motion. */
export function leavePage(next: () => void) {
  if (calm()) return next();
  root().dataset.cpLeaving = "";
  // a slow page shows its loading state after a moment, and a navigation that never happens gives the page back
  clearTimeout(safety);
  safety = setTimeout(arrive, EXIT_MS + 900);
  setTimeout(next, EXIT_MS);
}

/** Rendered by every portal page: shows the new page once it is there. */
export function PageArrived() {
  useEffect(() => { arrive(); }, []);
  return null;
}

/** Sends every link inside the portal through the exit, and plays the welcome after signing in. */
export function PortalMotion({ welcomeTo, portalName, skip }: { welcomeTo: string; portalName: string; skip: string }) {
  const router = useRouter();
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || calm()) return;
      const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const to = new URL(link.href), here = window.location;
      if (to.origin !== here.origin || (to.pathname === here.pathname && to.search === here.search)) return;
      e.preventDefault(); // in the capture phase, so <Link> sees it and doesn't navigate as well
      const inside = to.pathname.startsWith(`/${here.pathname.split("/")[1]}/client`);
      leavePage(() => (inside ? router.push(to.pathname + to.search, { scroll: !link.dataset.keepScroll }) : here.assign(to.href)));
    };
    // back to a page the browser kept as it was, mid-exit
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) arrive(); };
    document.addEventListener("click", onClick, true);
    window.addEventListener("pageshow", onShow);
    return () => { document.removeEventListener("click", onClick, true); window.removeEventListener("pageshow", onShow); };
  }, [router]);

  useEffect(() => {
    if (!root().dataset.cpWelcome) return;
    let gone: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (root().dataset.cpWelcome !== "in") return;
      root().dataset.cpWelcome = "out";
      gone = setTimeout(() => { delete root().dataset.cpWelcome; }, 1100);
    };
    const timer = setTimeout(finish, WELCOME_MS);
    const onKey = (e: KeyboardEvent) => { if (["Escape", "Enter", " "].includes(e.key)) finish(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", finish);
    return () => { clearTimeout(timer); clearTimeout(gone); document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", finish); };
  }, []);

  return (
    <div className="cp-welcome">
      <div className="cp-welcome-glow" aria-hidden="true" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/gameplan-logo-white.png" alt="Gameplan" />
      <p><span>{welcomeTo}</span> <strong>{portalName}</strong></p>
      <button type="button">{skip}</button>
    </div>
  );
}
