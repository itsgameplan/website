/**
 * One turn of the wheel, one swipe of the trackpad or one press of a key brings the reader from one scene of a pinned section to the
 * next. Below the last stop the page scrolls as it always does. Fingers scroll natively, with the snap points of the stylesheet; here
 * a page that has come to rest between two stops is only helped on.
 */
type Steps = {
  /** Where the page stands still, from the top down, in pixels. */
  stops: () => number[];
  /** How long it takes from stop i to the next one, in seconds. */
  seconds: number[];
};

const KEYS: Record<string, number> = { ArrowDown: 1, PageDown: 1, " ": 1, ArrowUp: -1, PageUp: -1 };
/** From rest to rest without haste; `push` is the speed it already has, so that who goes on while the page still moves feels no jolt. */
const glide = (t: number, push: number) => push * t * (1 - t) * (1 - t) + t * t * (3 - 2 * t);
const speed = (t: number, push: number) => push * (1 - t) * (1 - 3 * t) + 6 * t * (1 - t);

export function stepScenes({ stops, seconds }: Steps) {
  let goal = -1, goalY = 0, from = 0, until = 0; // the stop it goes to or stands at, and when it set off and arrives
  let push = 0, far = 0;
  let last = 0, sum = 0, spent = false, most = 0, least = 0; // the turn of the wheel in hand, and its strongest and weakest moment
  const moving = () => performance.now() < until;
  /** On its way, and too early to be sent further. */
  const busy = () => performance.now() < from + (until - from) * .5 && moving();
  const go = (i: number) => {
    const all = stops(), y = all[i], now = performance.now(), way = y - window.scrollY;
    const pace = moving() ? speed((now - from) / (until - from), push) * far / (until - from) : 0; // pixels in a millisecond
    const time = seconds[Math.max(0, Math.min(seconds.length - 1, way > 0 ? i - 1 : i))];
    goal = i; goalY = y; from = now; until = from + time * 1000;
    push = way ? Math.min(3, Math.max(-1, pace * time * 1000 / way)) : 0; far = way;
    const begun = push;
    if (window.__gpLenis) window.__gpLenis.scrollTo(y, { duration: time, easing: (t) => glide(t, begun), lock: true, force: true });
    else window.scrollTo({ top: y, behavior: "smooth" });
  };
  /** The next stop that way: -1 where the page scrolls by itself. */
  const next = (way: number) => {
    const all = stops(), at = moving() ? goalY : window.scrollY, end = all.length - 1;
    if (at > all[end] + 2) return -1;
    if (way > 0) return all.findIndex((y) => y > at + 2);
    for (let i = end; i >= 0; i--) if (all[i] < at - 2) return i;
    return -1;
  };

  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.shiftKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY) || window.__gpLenis?.isStopped) return;
    const now = performance.now(), way = Math.sign(e.deltaY), size = Math.abs(e.deltaY) * (e.deltaMode ? 32 : 1);
    // a new turn begins after a pause, or when the last one, running out, suddenly picks up again
    if (now - last > 180 || (size > 20 && size > least * 2.5)) { sum = 0; spent = false; most = least = size; }
    last = now; most = Math.max(most, size); least = Math.min(least, size);
    const all = stops(), end = all[all.length - 1], y = window.scrollY, late = now > until + 350 && size > most * .6; // still turning, long after it has arrived
    if (!moving() && y > end + 2) {
      // coming up from below, the last scene is a stop too
      if (way > 0 || (window.__gpLenis?.targetScroll ?? y) - size > end) return;
      e.preventDefault(); e.stopPropagation();
      spent = true;
      go(all.length - 1);
      return;
    }
    const i = next(way);
    if (i < 0 && !moving() && (!spent || late)) return;
    e.preventDefault(); e.stopPropagation();
    if (i < 0 || (spent && !late) || busy()) return;
    sum += size;
    if (sum < 16) return;
    sum = 0; spent = true;
    go(i);
  };

  const onKey = (e: KeyboardEvent) => {
    const way = e.key === " " && e.shiftKey ? -1 : KEYS[e.key], on = e.target instanceof Element ? e.target : null;
    if (!way || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || on?.closest("input, textarea, select, [contenteditable], [role=menu], [role=dialog]") || (e.key === " " && on?.closest("button, a, summary"))) return;
    const i = next(way);
    if (i < 0 && !moving()) return;
    e.preventDefault();
    if (i >= 0 && !busy()) go(i);
  };

  let touching = false, touched = 0, before = window.scrollY, way = 0, rest = 0;
  const onTouch = (e: TouchEvent) => { touching = e.touches.length > 0; touched = performance.now(); if (touching) until = 0; onScroll(); };
  const settle = () => {
    if (touching || moving() || performance.now() - touched > 4000) return;
    const all = stops(), y = window.scrollY, i = all.findIndex((stop) => stop > y);
    if (i < 1 || y - all[i - 1] < 3 || all[i] - y < 3) return;
    const share = (y - all[i - 1]) / (all[i] - all[i - 1]);
    go(way > 0 ? (share > .12 ? i : i - 1) : share < .88 ? i - 1 : i);
  };
  const onScroll = () => {
    const y = window.scrollY;
    if (Math.abs(y - before) > 1) { way = Math.sign(y - before); before = y; }
    clearTimeout(rest);
    if (touched) rest = window.setTimeout(settle, 180);
  };
  /** The stops move with the height of the window: whoever stands at one stays there. */
  const onResize = () => {
    if (goal < 0 || touched || moving() || Math.abs(window.scrollY - goalY) > 6) return;
    goalY = stops()[goal];
    if (window.__gpLenis) window.__gpLenis.scrollTo(goalY, { immediate: true, force: true }); else window.scrollTo(0, goalY);
  };

  // before Lenis, which listens on the same window
  addEventListener("wheel", onWheel, { passive: false, capture: true });
  addEventListener("keydown", onKey);
  addEventListener("touchstart", onTouch, { passive: true });
  addEventListener("touchend", onTouch, { passive: true });
  addEventListener("touchcancel", onTouch, { passive: true });
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onResize);
  return () => {
    clearTimeout(rest);
    removeEventListener("wheel", onWheel, { capture: true });
    removeEventListener("keydown", onKey);
    removeEventListener("touchstart", onTouch);
    removeEventListener("touchend", onTouch);
    removeEventListener("touchcancel", onTouch);
    removeEventListener("scroll", onScroll);
    removeEventListener("resize", onResize);
  };
}
