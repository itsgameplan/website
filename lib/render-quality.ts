/**
 * How much this machine can draw, for every 3D scene of the site. `renderLevel` is a first guess from what the browser tells about the
 * machine; `keepPace` then watches each scene while it runs and draws fewer pixels when frames come late.
 */
export type Level = 0 | 1 | 2;

/** Drawn without a graphics card: pictures of the scenes are shown instead. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software/i;
const WEAK = /mali-(t|4|g[35]\d\b)|adreno[^\d]*([1-5]\d\d|6[01]\d)\b|powervr|intel.*\b(u?hd|gma)\b(?!.*similar)|videocore|tegra/i;
const STRONG = /nvidia|geforce|quadro|radeon (rx|pro)|apple (m\d|gpu)|\barc\b|adreno[^\d]*(7[3-9]\d|8\d\d)|mali-g7[1-9]\d|immortalis/i;
/** By level: the most pixels in one picture, and the most pixels for one of the page's, along a side. */
const PIXELS = [1.1e6, 2.3e6, 4.2e6], SHARPEST = [1.25, 1.6, 2];
const KEPT = "gp-render"; // what this visit has shown about the machine, for the pages after this one

const recall = () => { try { const v = sessionStorage.getItem(KEPT); return v === null ? 2 : Number(v); } catch { return 2; } };
const remember = (level: number) => { try { sessionStorage.setItem(KEPT, String(level)); } catch { /* private window: guessed again next time */ } };

let level: number | undefined;
function judge() {
  if (level !== undefined) return level;
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  let card = "";
  try {
    const gl = document.createElement("canvas").getContext("webgl"), info = gl?.getExtension("WEBGL_debug_renderer_info");
    if (gl) card = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch { /* the scenes find out themselves */ }
  // Apple tells neither memory nor the true number of cores
  const scarce = !/apple/i.test(card) && ((nav.hardwareConcurrency || 8) <= 4 || (nav.deviceMemory ?? 8) <= 4);
  let guess = SOFTWARE.test(card) ? -1 : WEAK.test(card) || scarce || nav.connection?.saveData ? 0 : STRONG.test(card) ? 2 : 1;
  // a phone holds its pace for longer, and its battery too, a step below what it could do
  if (guess === 2 && window.matchMedia("(hover: none) and (pointer: coarse)").matches) guess = 1;
  return level = Math.min(guess, recall());
}

/** 0 for weak machines and most cheap phones, 1 for ordinary laptops and good phones, 2 for strong ones. */
export const renderLevel = () => Math.max(0, judge()) as Level;
/** Whether 3D is worth starting at all. If not, the pictures of the scenes stand in. */
export const canDraw = () => judge() >= 0;

/**
 * Settings every three.js renderer gets. Asking the graphics card for shader errors halts the page for up to half a second each time
 * something new comes into view; set it to true while working on a shader, or a mistake in one only shows as a missing object.
 */
export function tuned<T extends { debug: { checkShaderErrors: boolean } }>(renderer: T) {
  renderer.debug.checkShaderErrors = false;
  return renderer;
}

let scrolled = 0, listening = false;
const listen = () => {
  if (listening) return;
  listening = true;
  addEventListener("scroll", () => { scrolled = performance.now(); }, { passive: true });
};

/**
 * Keeps one scene at pace. `frame` is asked at every animation frame, before anything else, whether to draw; `changed` is called right
 * before a frame when the size of the picture (`ratio`) has to be taken anew. `hopeless` is called once, if even the smallest picture comes
 * far too late while the page still stands at its top: the pictures of the scenes can take over there without anything jumping.
 */
export function keepPace(changed: () => void, hopeless?: () => void) {
  listen();
  const WINDOW = 24, LEAST = renderLevel() === 0 ? .4 : .64; // below that the picture looks soft
  let share = 1, last = 0, drawn = 0, late = 0, sum = 0, given = false, was = 0, wasShare = 1, leave = 0;
  const gaps: number[] = [];
  return {
    /** Pixels of the picture for one of the page's, for a picture w by h. */
    ratio(w: number, h: number) {
      const l = renderLevel();
      return Math.max(.5, Math.min(window.devicePixelRatio || 1, SHARPEST[l], Math.sqrt(PIXELS[l] / Math.max(1, w * h))) * share);
    },
    frame(now: number) {
      const gap = now - last;
      last = now;
      // weak machines draw every other frame while nobody scrolls: cooler, and nothing is lost in slow movement
      const calm = renderLevel() === 0 && now - scrolled > 700;
      if (calm && now - drawn < 30) return false;
      const wait = calm ? Math.max(1, now - drawn - 17) : gap;
      drawn = now;
      if (wait <= 0 || wait > 1500) { gaps.length = sum = 0; return true; } // a tab that was away says nothing about the pace
      gaps.push(wait); sum += wait;
      if (gaps.length < WINDOW && (sum < 700 || gaps.length < 4)) return true;
      const middle = gaps.sort((a, b) => a - b)[gaps.length >> 1];
      gaps.length = sum = 0;
      if (leave > 0) { leave--; return true; }
      if (middle < 21) { late = 0; return true; }
      // twice in a row: something else on the computer can take a moment
      if (++late < 2 && middle < 40) return true;
      late = 0;
      // fewer pixels were no help: the processor is what is slow. Back to the sharper picture, and no more of it for a while
      if (was && middle < 45 && middle > was * .92 && share < wasShare) { share = wasShare; was = 0; leave = 25; changed(); return true; }
      if (share > LEAST) {
        was = middle; wasShare = share;
        share = Math.max(LEAST, share * Math.max(.5, Math.min(.85, Math.sqrt(18 / middle))));
        if (share < .7 && judge() > 0) remember(judge() - 1); // the next page starts lighter
        changed();
      } else if (middle > 70 && judge() === 0 && !given) {
        given = true;
        remember(-1); // pictures from the next page on, and here if nobody has set off yet
        if (window.scrollY < 40) hopeless?.();
      }
      return true;
    },
  };
}

/**
 * Starts something heavy before it is needed, while the page stands still: once the page has been open for a while, or when `el` comes
 * within `margin` pixels. Weak machines wait for the second. Returns the way to call it off.
 */
export function beforehand(el: Element, margin: number, start: () => void) {
  listen();
  let timer = 0, done = false, near = false, waited = 0;
  const attempt = () => {
    if (done) return;
    // whoever scrolls straight towards it does not wait for ever
    if (performance.now() - scrolled < 300 && !(near && ++waited > 8)) { timer = window.setTimeout(attempt, 150); return; }
    done = true; sight.disconnect();
    start();
  };
  const sight = new IntersectionObserver((all) => { if (all.some((e) => e.isIntersecting)) { near = true; sight.disconnect(); clearTimeout(timer); attempt(); } }, { rootMargin: `${margin}px 0px` });
  sight.observe(el);
  if (renderLevel() > 0) timer = window.setTimeout(attempt, 4500);
  return () => { done = true; clearTimeout(timer); sight.disconnect(); };
}
