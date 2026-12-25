import { basketColor, footballColor, soccerColor, tennisColor, type BALLS } from "@/lib/morph-shapes";

/** The sport balls' surface patterns as pixels, wrapped for THREE.SphereGeometry (twice as wide as high). */
export type Ball = keyof typeof BALLS;
export type BallSkins = Record<Ball, Uint8ClampedArray<ArrayBuffer>>;
export const SKIN_WIDTH: Record<Ball, number> = { soccer: 1024, basket: 1024, tennis: 512, football: 1024 };

function skin(color: (d: [number, number, number]) => [number, number, number], w: number) {
  const h = w / 2;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let py = 0; py < h; py++) {
    const theta = Math.PI * (py + 0.5) / h;
    const st = Math.sin(theta), ct = Math.cos(theta);
    for (let px = 0; px < w; px++) {
      const phi = Math.PI * 2 * (px + 0.5) / w;
      const c = color([-Math.cos(phi) * st, ct, Math.sin(phi) * st]);
      data.set([c[0] * 255, c[1] * 255, c[2] * 255, 255], (py * w + px) * 4);
    }
  }
  return data;
}

export const createBallSkins = (): BallSkins => ({
  soccer: skin(soccerColor, SKIN_WIDTH.soccer),
  basket: skin(basketColor, SKIN_WIDTH.basket),
  tennis: skin(tennisColor, SKIN_WIDTH.tennis),
  football: skin(footballColor, SKIN_WIDTH.football),
});
