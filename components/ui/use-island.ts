"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** How close the mouse comes before the bar opens, and how far it goes before it closes (px). */
const NEAR = { x: 90, y: 70 };
const FAR = { x: 120, y: 90 };
const CLOSE_AFTER_MS = 260;

/**
 * Opens the navigation bar when the mouse is on or near it, when the keyboard moves into it and when its button is
 * pressed; closes it when they leave, on Escape and on a press elsewhere. Until this runs, CSS opens it on
 * hover and focus (app/nav.css).
 */
export function useIsland(ref: RefObject<HTMLElement | null>) {
  const [open, setOpen] = useState(false);
  // `shut`: closed on purpose, so it stays closed until the mouse has been away
  const now = useRef({ open: false, shut: false, since: 0, timer: 0 });

  const show = useCallback(() => {
    const s = now.current;
    clearTimeout(s.timer); s.timer = 0;
    if (s.open) return;
    s.open = true; s.since = performance.now();
    setOpen(true);
  }, []);
  const hide = useCallback((after = 0) => {
    const s = now.current;
    if (!s.open || (after && s.timer)) return;
    clearTimeout(s.timer);
    s.timer = window.setTimeout(() => { s.timer = 0; s.open = false; setOpen(false); }, after);
  }, []);
  const toggle = useCallback(() => {
    const s = now.current;
    if (!s.open) { s.shut = false; show(); }
    // the mouse opened it on its way to the button: that press meant "open"
    else if (performance.now() - s.since > 600) { s.shut = true; hide(); }
  }, [show, hide]);

  useEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const s = now.current;
    const typing = () => bar.contains(document.activeElement) && !!document.activeElement?.matches(":focus-visible");
    let frame = 0, x = 0, y = 0;

    const look = () => {
      frame = 0;
      const box = bar.getBoundingClientRect(), edge = s.open ? FAR : NEAR;
      const near = x > box.left - edge.x && x < box.right + edge.x && y < box.bottom + edge.y;
      if (near) { if (!s.shut) show(); }
      else { s.shut = false; if (!typing()) hide(CLOSE_AFTER_MS); }
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.buttons) return;
      x = e.clientX; y = e.clientY;
      frame ||= requestAnimationFrame(look);
    };
    const onLeaveWindow = () => { cancelAnimationFrame(frame); frame = 0; if (!typing()) hide(CLOSE_AFTER_MS); };
    const onFocusIn = (e: FocusEvent) => { if (!s.shut && (e.target as Element).matches(":focus-visible")) show(); };
    const onFocusOut = (e: FocusEvent) => { if (!bar.contains(e.relatedTarget as Node | null)) { s.shut = false; hide(CLOSE_AFTER_MS); } };
    const onPress = (e: PointerEvent) => { if (!bar.contains(e.target as Node)) hide(); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !s.open) return;
      s.shut = true;
      if (bar.contains(document.activeElement)) bar.querySelector<HTMLElement>("[data-island-home]")?.focus();
      hide();
    };

    bar.dataset.ready = "";
    if (bar.matches(":hover, :focus-within")) show();
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onPress, { passive: true });
    window.addEventListener("keydown", onKey);
    document.documentElement.addEventListener("mouseleave", onLeaveWindow);
    bar.addEventListener("focusin", onFocusIn);
    bar.addEventListener("focusout", onFocusOut);
    return () => {
      cancelAnimationFrame(frame); clearTimeout(s.timer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onPress);
      window.removeEventListener("keydown", onKey);
      document.documentElement.removeEventListener("mouseleave", onLeaveWindow);
      bar.removeEventListener("focusin", onFocusIn);
      bar.removeEventListener("focusout", onFocusOut);
    };
  }, [ref, show, hide]);

  return { open, toggle, hide };
}
