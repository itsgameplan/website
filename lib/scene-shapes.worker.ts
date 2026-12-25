import { createBallSkins } from "@/lib/ball-skins";
import { sampleMomentumPoints } from "@/lib/momentum-points";
import { createMorphTargets } from "@/lib/morph-shapes";
import type { WorkerMessage } from "@/lib/scene-shapes";

/** Runs beside the page: the particle shapes first, then the ball patterns. */
const page = self as unknown as { onmessage: (e: MessageEvent<number>) => void; postMessage: (m: WorkerMessage, moved: ArrayBuffer[]) => void };

/** every array's memory, handed over instead of copied */
const buffers = (v: unknown): ArrayBuffer[] =>
  ArrayBuffer.isView(v) ? [v.buffer as ArrayBuffer] : v && typeof v === "object" ? Object.values(v).flatMap(buffers) : [];

page.onmessage = ({ data: count }) => {
  const shapes = { count, targets: createMorphTargets(count), momentum: sampleMomentumPoints(count) };
  page.postMessage(shapes, buffers(shapes));
  const skins = createBallSkins();
  page.postMessage({ skins }, buffers(skins));
};
