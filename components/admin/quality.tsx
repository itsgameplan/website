"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Gauge } from "lucide-react";
import { isQuality, judgeFrames, MEASURED_KEY, QUALITY_EVENT, QUALITY_KEY, resolveQuality, stepDown, type Measured, type Quality, type QualityPreference, type Signals } from "@/lib/admin-quality";

const root = () => document.documentElement;
const announce = () => window.dispatchEvent(new Event(QUALITY_EVENT));

function signals(): Signals {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return {
    cores: nav.hardwareConcurrency || undefined, memory: nav.deviceMemory || undefined, saveData: Boolean(nav.connection?.saveData),
    touch: window.matchMedia("(pointer: coarse)").matches && !window.matchMedia("(any-pointer: fine)").matches,
  };
}
function readMeasured(): Measured {
  try { return JSON.parse(localStorage.getItem(MEASURED_KEY) || "null"); } catch { return null; }
}
function apply(tier: Quality, mode: QualityPreference) {
  root().dataset.gxQuality = tier;
  root().dataset.gxQualityMode = mode;
  announce();
}

/** The tier in use right now (for code that draws differently per tier). */
export function currentQuality(): Quality {
  const q = typeof document === "undefined" ? null : root().dataset.gxQuality;
  return isQuality(q) ? q : "high";
}
const currentMode = (): QualityPreference => {
  const m = root().dataset.gxQualityMode;
  return isQuality(m) ? m : "auto";
};

/** Choose a tier, or "auto" to let the device decide again (forgets any earlier measurement). */
export function setQualityPreference(pref: QualityPreference) {
  try {
    if (pref === "auto") { localStorage.removeItem(QUALITY_KEY); localStorage.removeItem(MEASURED_KEY); }
    else localStorage.setItem(QUALITY_KEY, pref);
  } catch { /* private mode: the choice lasts for this page only */ }
  apply(resolveQuality(pref, signals(), null, Date.now()), pref);
  if (pref === "auto") window.dispatchEvent(new Event("gx-quality-probe"));
}

const subscribe = (fn: () => void) => { window.addEventListener(QUALITY_EVENT, fn); return () => window.removeEventListener(QUALITY_EVENT, fn); };
export const useQuality = () => useSyncExternalStore(subscribe, currentQuality, () => "high" as Quality);
const useQualityMode = () => useSyncExternalStore(subscribe, currentMode, () => "auto" as QualityPreference);

/** Collects frame times while the page is in front; resolves with them, or null when it could not measure. */
function sampleFrames(frames: number, signal: AbortSignal) {
  return new Promise<number[] | null>((resolve) => {
    const deltas: number[] = [];
    let last = 0;
    const giveUp = window.setTimeout(() => resolve(null), 20_000);
    const tick = (now: number) => {
      if (signal.aborted) { window.clearTimeout(giveUp); return resolve(null); }
      // a hidden or unfocused page is throttled by the browser: start the run again when it is back
      if (document.visibilityState !== "visible" || !document.hasFocus()) { deltas.length = 0; last = 0; }
      else { if (last) deltas.push(now - last); last = now; }
      if (deltas.length >= frames) { window.clearTimeout(giveUp); return resolve(deltas); }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/**
 * In auto mode, watches how smoothly the page actually draws and steps the quality down (high → medium → low)
 * when it can't keep up. The result is remembered on this device for a week. It never steps up by itself, so the
 * look doesn't flip back and forth; choosing a tier by hand turns this off.
 */
export function QualityMonitor() {
  useEffect(() => {
    let stop = new AbortController();
    const run = async () => {
      stop.abort(); stop = new AbortController();
      const { signal } = stop;
      for (let round = 0; round < 2; round++) {
        await new Promise((r) => window.setTimeout(r, 2500)); // let the page load and its entrance animations finish
        if (signal.aborted || currentMode() !== "auto" || currentQuality() === "low") return;
        const deltas = await sampleFrames(90, signal);
        if (!deltas || signal.aborted || currentMode() !== "auto" || judgeFrames(deltas) !== "slow") return;
        const tier = stepDown(currentQuality());
        try { localStorage.setItem(MEASURED_KEY, JSON.stringify({ tier, at: Date.now() })); } catch { /* fine */ }
        apply(tier, "auto");
      }
    };
    run();
    window.addEventListener("gx-quality-probe", run);
    // another tab changed the choice
    const onStorage = (e: StorageEvent) => {
      if (e.key !== QUALITY_KEY && e.key !== MEASURED_KEY) return;
      const pref = localStorage.getItem(QUALITY_KEY);
      const mode: QualityPreference = isQuality(pref) ? pref : "auto";
      apply(resolveQuality(mode, signals(), readMeasured(), Date.now()), mode);
    };
    window.addEventListener("storage", onStorage);
    return () => { stop.abort(); window.removeEventListener("gx-quality-probe", run); window.removeEventListener("storage", onStorage); };
  }, []);
  return null;
}

const OPTIONS: { value: QualityPreference; label: string; hint: string }[] = [
  { value: "auto", label: "Auto", hint: "Picks for this device" },
  { value: "high", label: "High", hint: "All effects" },
  { value: "medium", label: "Balanced", hint: "No blur or looping motion" },
  { value: "low", label: "Light", hint: "Fastest, minimal effects" },
];
const TIER_LABEL: Record<Quality, string> = { high: "High", medium: "Balanced", low: "Light" };

/** The display quality choice in the account menu (saved on this device). */
export function QualityPicker() {
  const mode = useQualityMode();
  const tier = useQuality();
  return (
    <fieldset className="gx-quality">
      <legend><Gauge size={14} aria-hidden="true" />Display quality</legend>
      <div className="gx-quality-options" role="radiogroup" aria-label="Display quality">
        {OPTIONS.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={mode === o.value} title={o.hint} className={mode === o.value ? "is-on" : ""} onClick={() => setQualityPreference(o.value)}>{o.label}</button>
        ))}
      </div>
      <p className="ga-muted ga-small" aria-live="polite">{mode === "auto" ? `Auto is using ${TIER_LABEL[tier]} on this device.` : OPTIONS.find((o) => o.value === mode)?.hint}</p>
    </fieldset>
  );
}
