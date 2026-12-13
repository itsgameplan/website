/**
 * Display quality for the admin panel. Three tiers, set as `data-gx-quality` on <html> and styled in
 * app/admin/quality.css:
 *   high   — everything: frosted glass, moving background light, all motion
 *   medium — no backdrop blur (solid panels instead), background light drawn once and left still, no looping effects
 *   low    — as medium, plus no background light, no entrance animations, lighter shadows
 *
 * The preference is per device (localStorage). "auto" picks a tier from what the browser says about the device, and
 * steps down when the page measurably can't keep up (see QualityMonitor).
 */
export type Quality = "high" | "medium" | "low";
export type QualityPreference = "auto" | Quality;

export const QUALITY_KEY = "gx-quality";
export const MEASURED_KEY = "gx-quality-measured";
export const QUALITY_EVENT = "gx-quality";
/** a measured step-down is trusted for a week, then the device is judged afresh */
export const MEASURED_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const ORDER: Record<Quality, number> = { low: 0, medium: 1, high: 2 };
export const isQuality = (v: unknown): v is Quality => v === "high" || v === "medium" || v === "low";
export const lower = (a: Quality, b: Quality): Quality => (ORDER[a] <= ORDER[b] ? a : b);
export const stepDown = (q: Quality): Quality => (q === "high" ? "medium" : "low");

export type Signals = {
  /** navigator.hardwareConcurrency (logical CPU cores); undefined when the browser hides it */
  cores?: number;
  /** navigator.deviceMemory in GB (Chromium only) */
  memory?: number;
  /** the visitor asked the browser to save data */
  saveData?: boolean;
  /** a touch-only device (phone or tablet) */
  touch?: boolean;
};
export type Measured = { tier: Quality; at: number } | null;

/** What the hardware suggests, before any measurement. Unknown values count as mid-range. */
export function guessQuality({ cores = 4, memory = 8, saveData = false, touch = false }: Signals): Quality {
  if (saveData || cores <= 2 || memory <= 2) return "low";
  if (cores <= 4 || memory <= 4 || touch) return "medium";
  return "high";
}

/** The tier to show: a fixed choice wins; auto uses the guess, lowered by a recent measurement. */
export function resolveQuality(pref: QualityPreference, signals: Signals, measured: Measured, now: number): Quality {
  if (pref !== "auto") return pref;
  const guess = guessQuality(signals);
  return measured && isQuality(measured.tier) && now - measured.at < MEASURED_TTL_MS ? lower(guess, measured.tier) : guess;
}

/**
 * The same decision as resolveQuality, as a script that runs before first paint (so the page never flashes the
 * wrong tier). Kept in step with the functions above by tests/admin-quality.test.ts.
 */
export const QUALITY_SCRIPT = `(function(){var d=document.documentElement;try{var L=localStorage,p=L.getItem("${QUALITY_KEY}"),t=p;if(p!=="high"&&p!=="medium"&&p!=="low"){p="auto";var n=navigator,c=n.hardwareConcurrency||4,m=n.deviceMemory||8,s=!!(n.connection&&n.connection.saveData),h=matchMedia("(pointer: coarse)").matches&&!matchMedia("(any-pointer: fine)").matches;t=(s||c<=2||m<=2)?"low":(c<=4||m<=4||h)?"medium":"high";var r=null;try{r=JSON.parse(L.getItem("${MEASURED_KEY}")||"null")}catch(e){}var o={low:0,medium:1,high:2};if(r&&o[r.tier]!==undefined&&Date.now()-r.at<${MEASURED_TTL_MS}&&o[r.tier]<o[t])t=r.tier}d.setAttribute("data-gx-quality",t);d.setAttribute("data-gx-quality-mode",p)}catch(e){d.setAttribute("data-gx-quality","medium");d.setAttribute("data-gx-quality-mode","auto")}})()`;

/**
 * Judges a run of frame times (ms between animation frames). "slow" = the page is not keeping up at this tier.
 * A very long median means the browser is throttling the page (background window, occluded tab), which says
 * nothing about the device, so it is ignored.
 */
export function judgeFrames(deltas: number[]): "ok" | "slow" | "unknown" {
  if (deltas.length < 30) return "unknown";
  const sorted = [...deltas].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  if (median > 250) return "unknown";
  return median > 24 ? "slow" : "ok"; // under about 40 frames a second
}
