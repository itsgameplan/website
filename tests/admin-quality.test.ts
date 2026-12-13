import { strict as assert } from "node:assert";
import { test } from "node:test";
import vm from "node:vm";
import { guessQuality, judgeFrames, MEASURED_KEY, MEASURED_TTL_MS, QUALITY_KEY, QUALITY_SCRIPT, resolveQuality, stepDown, type Measured, type QualityPreference, type Signals } from "@/lib/admin-quality";

/** Display quality for the admin panel: how a tier is chosen for a device. */

test("weak devices get a lower tier, strong ones the full look", () => {
  assert.equal(guessQuality({ cores: 8, memory: 8 }), "high");
  assert.equal(guessQuality({ cores: 16 }), "high", "memory is unknown outside Chromium");
  assert.equal(guessQuality({ cores: 4, memory: 8 }), "medium");
  assert.equal(guessQuality({ cores: 8, memory: 4 }), "medium");
  assert.equal(guessQuality({ cores: 8, memory: 8, touch: true }), "medium", "phones and tablets never start on high");
  assert.equal(guessQuality({ cores: 2, memory: 8 }), "low");
  assert.equal(guessQuality({ cores: 8, memory: 1 }), "low");
  assert.equal(guessQuality({ cores: 8, memory: 8, saveData: true }), "low");
  assert.equal(guessQuality({}), "medium", "nothing known: mid-range");
});

test("a fixed choice always wins; auto is lowered by a recent measurement, never raised", () => {
  const strong: Signals = { cores: 12, memory: 8 };
  const now = 1_800_000_000_000;
  assert.equal(resolveQuality("low", strong, null, now), "low");
  assert.equal(resolveQuality("high", { cores: 2 }, { tier: "low", at: now }, now), "high");
  assert.equal(resolveQuality("auto", strong, null, now), "high");
  assert.equal(resolveQuality("auto", strong, { tier: "medium", at: now - 1000 }, now), "medium");
  assert.equal(resolveQuality("auto", { cores: 4 }, { tier: "high", at: now }, now), "medium", "a measurement can't raise the tier");
  assert.equal(resolveQuality("auto", strong, { tier: "low", at: now - MEASURED_TTL_MS - 1 }, now), "high", "old measurements expire");
});

test("frame times: slow under about 40 fps, throttled pages are not judged", () => {
  const run = (ms: number, n = 90) => Array.from({ length: n }, () => ms);
  assert.equal(judgeFrames(run(16.7)), "ok");
  assert.equal(judgeFrames(run(8.3)), "ok");
  assert.equal(judgeFrames(run(33.4)), "slow");
  assert.equal(judgeFrames([...run(16.7, 80), ...run(120, 10)]), "ok", "a few long frames (loading) don't count");
  assert.equal(judgeFrames(run(400)), "unknown", "a background window is throttled, not slow");
  assert.equal(judgeFrames(run(40, 10)), "unknown");
  assert.equal(stepDown("high"), "medium");
  assert.equal(stepDown("medium"), "low");
  assert.equal(stepDown("low"), "low");
});

/** Runs the before-paint script against a fake browser and returns what it set on <html>. */
function runScript(pref: string | null, signals: Signals, measured: Measured | "garbage", now: number, broken = false) {
  const attrs: Record<string, string> = {};
  const store: Record<string, string> = {};
  if (pref !== null) store[QUALITY_KEY] = pref;
  if (measured === "garbage") store[MEASURED_KEY] = "{not json";
  else if (measured) store[MEASURED_KEY] = JSON.stringify(measured);
  const context = {
    document: { documentElement: { setAttribute: (k: string, v: string) => { attrs[k] = v; } } },
    localStorage: { getItem: (k: string) => { if (broken) throw new Error("blocked"); return store[k] ?? null; } },
    navigator: { hardwareConcurrency: signals.cores, deviceMemory: signals.memory, connection: { saveData: signals.saveData } },
    matchMedia: (q: string) => ({ matches: q.includes("any-pointer") ? !signals.touch : Boolean(signals.touch) }),
    Date: { now: () => now },
    JSON,
  };
  vm.runInNewContext(QUALITY_SCRIPT, context);
  return attrs;
}

test("the before-paint script makes the same choice as resolveQuality", () => {
  const now = 1_800_000_000_000;
  const prefs: (QualityPreference | null)[] = [null, "auto", "high", "medium", "low"];
  const devices: Signals[] = [{}, { cores: 2 }, { cores: 4, memory: 8 }, { cores: 8, memory: 8 }, { cores: 8, memory: 2 }, { cores: 8, memory: 8, touch: true }, { cores: 16, memory: 8, saveData: true }];
  const measurements: Measured[] = [null, { tier: "low", at: now - 5 }, { tier: "medium", at: now - 5 }, { tier: "high", at: now - 5 }, { tier: "low", at: now - MEASURED_TTL_MS - 5 }];
  for (const pref of prefs) for (const device of devices) for (const measured of measurements) {
    const mode = pref ?? "auto";
    assert.deepEqual(runScript(pref, device, measured, now), { "data-gx-quality": resolveQuality(mode, device, measured, now), "data-gx-quality-mode": mode }, JSON.stringify({ pref, device, measured }));
  }
});

test("the script survives bad stored values and blocked storage", () => {
  const now = 1_800_000_000_000;
  assert.equal(runScript("ultra", { cores: 8, memory: 8 }, null, now)["data-gx-quality-mode"], "auto");
  assert.equal(runScript(null, { cores: 8, memory: 8 }, "garbage", now)["data-gx-quality"], "high");
  assert.deepEqual(runScript(null, { cores: 8 }, null, now, true), { "data-gx-quality": "medium", "data-gx-quality-mode": "auto" });
});
