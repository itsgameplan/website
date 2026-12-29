import { createBallSkins, type BallSkins } from "@/lib/ball-skins";
import { sampleMomentumPoints } from "@/lib/momentum-points";
import { createMorphTargets, type MorphSet } from "@/lib/morph-shapes";

/**
 * Everything the portfolio's 3D scene has to calculate before it can draw. It is seconds of work on a slow
 * phone, so it runs in a worker (lib/scene-shapes.worker.ts) and the page stays responsive. The ball
 * patterns are only needed far down the page, so they follow separately and the scene never waits for them.
 */
export type SceneShapes = { count: number; targets: MorphSet; momentum: ReturnType<typeof sampleMomentumPoints>; skins: Promise<BallSkins> };
export type WorkerMessage = Omit<SceneShapes, "skins"> | { skins: BallSkins };

/** Calls `onReady` once the shapes are there; returns a function that stops the work. */
export function loadShapes(count: number, onReady: (shapes: SceneShapes) => void) {
  let stopped = false, ready = false;
  let worker: Worker | undefined;
  let gotSkins: (skins: BallSkins) => void = () => undefined;
  const skins = new Promise<BallSkins>((resolve) => { gotSkins = resolve; });
  // no worker (very old browser, or its file failed to load): do the work here, as a last resort
  const here = () => {
    worker?.terminate();
    if (stopped) return;
    if (!ready) { ready = true; onReady({ count, targets: createMorphTargets(count), momentum: sampleMomentumPoints(count), skins }); }
    setTimeout(() => { if (!stopped) gotSkins(createBallSkins()); }, 3000);
  };
  try {
    worker = new Worker(new URL("./scene-shapes.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
      if ("skins" in data) { gotSkins(data.skins); worker?.terminate(); }
      else { ready = true; onReady({ ...data, skins }); }
    };
    worker.onerror = here;
    worker.postMessage(count);
  } catch { setTimeout(here); }
  return () => { stopped = true; worker?.terminate(); };
}
