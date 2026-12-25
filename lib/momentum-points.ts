/**
 * Dimensions of the Momentum stage (components/ui/momentum-stage.ts) and the particle targets on its
 * objects. No three.js here, so the targets can be worked out in a worker (lib/scene-shapes.ts).
 */
export const Y0 = -1.15;          // glass bottom
export const H = 2.3;             // glass height
export const Y1 = Y0 + H;         // glass rim
export const R_BOT = 0.64;
export const R_TOP = 0.86;
export const WATER_Y = Y0 + H * 0.66;
export const BASE_Y = Y0 + 0.16;  // top of the thick glass base
export const radiusAt = (y: number) => R_BOT + (R_TOP - R_BOT) * ((y - Y0) / H);

export const LOGO_W = 6.4;
export const LOGO_H = 6.4 * (665 / 2048);
export const LOGO_POS: [number, number, number] = [0, 0.85, -2.4];
export const SACHET_W = 2.0;
export const SACHET_H = 2.0 * (370 / 1400);

type Triple = [number, number, number];
export const SACHETS: { file: string; base: Triple; rot: Triple; dark: number; light: number; pourer?: boolean }[] = [
  { file: "kl", base: [-2.5, 1.45, -0.6], rot: [0.15, 0.35, 0.42], dark: 0x2c6e3d, light: 0x9fd0ae },
  { file: "br", base: [2.85, -0.45, -0.4], rot: [-0.15, -0.4, -0.32], dark: 0x1f5f7d, light: 0x9bd3e2 },
  { file: "wp", base: [1.35, -1.85, 0.7], rot: [0.1, 0.45, 0.2], dark: 0xe5776b, light: 0xf1b9a6 },
  { file: "pl", base: [2.3, 1.25, 0.45], rot: [0.1, -0.3, 0.38], dark: 0xb94a7f, light: 0xf0b8d0, pourer: true },
];

const rgb = (h: number): Triple => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
export const sachetPillow = (x: number, y: number) => 0.07 * (1 - (y / (SACHET_H / 2)) ** 2) * (1 - Math.pow(Math.abs(x / (SACHET_W / 2)), 8));

/**
 * Particle targets on every Momentum object, in each object's own space.
 * part: 0 glass + water (stage space), 1 logo, 2.. sachets (in SACHETS order).
 * Sorted along the axis the other forms use so the vault streams in coherently.
 */
export function sampleMomentumPoints(count: number) {
  let seed = 977;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const glassWhite: Triple = [0.9, 0.95, 1.0];
  const water: Triple = [0.62, 0.8, 0.96];
  const cream = rgb(0xf8f0d4);
  const panel = rgb(0x8aa6d3);
  type Pt = { p: Triple; part: number; c: Triple; key: number };
  const pts: Pt[] = [];
  const key = (p: Triple) => p[0] * 0.78 + p[1] * 0.5 + p[2] * 0.36;

  for (let i = 0; i < count; i++) {
    const u = rand();
    if (u < 0.55) {
      // glass wall, rim, base and the water inside
      const v = rand();
      const a = rand() * Math.PI * 2;
      let y: number, r: number;
      if (v < 0.6) { y = Y0 + rand() * H; r = radiusAt(y); }
      else if (v < 0.68) { y = Y1; r = R_TOP - rand() * 0.035; }
      else if (v < 0.76) { y = Y0 + rand() * 0.16; r = Math.sqrt(rand()) * (R_BOT - 0.02); }
      else { y = WATER_Y; r = Math.sqrt(rand()) * (radiusAt(WATER_Y) - 0.045); }
      const p: Triple = [Math.cos(a) * r, y, Math.sin(a) * r];
      pts.push({ p, part: 0, c: y <= WATER_Y + 0.001 ? water : glassWhite, key: key(p) });
    } else if (u < 0.75) {
      // logo panel with a band of cream "lettering"
      const x = (rand() - 0.5) * LOGO_W * 0.98;
      const y = (rand() - 0.5) * LOGO_H * 0.96;
      const letters = Math.abs(y) < LOGO_H * 0.17 && Math.abs(x) < LOGO_W * 0.4 && Math.sin(x * 9.0) > -0.35;
      const p: Triple = [x, y, 0];
      pts.push({ p, part: 1, c: letters ? cream : panel, key: key([x + LOGO_POS[0], y + LOGO_POS[1], LOGO_POS[2]]) });
    } else {
      // sachets: dark flavour colour, lighter fruit end, cream wordmark band
      const k = Math.min(SACHETS.length - 1, Math.floor(((u - 0.75) / 0.25) * SACHETS.length));
      const s = SACHETS[k];
      const x = (rand() - 0.5) * SACHET_W * 0.96;
      const y = (rand() - 0.5) * SACHET_H * 0.86;
      const lightEnd = x > SACHET_W * 0.14;
      const word = !lightEnd && Math.abs(y) < 0.05 && x > -0.55 && x < 0.2;
      const p: Triple = [x, y, sachetPillow(x, y)];
      pts.push({ p, part: 2 + k, c: word ? cream : rgb(lightEnd ? s.light : s.dark), key: key([x + s.base[0], y + s.base[1], s.base[2]]) });
    }
  }
  pts.sort((a, b) => a.key - b.key);
  const pos = new Float32Array(count * 3);
  const part = new Float32Array(count);
  const col = new Float32Array(count * 3);
  pts.forEach((q, i) => { pos.set(q.p, i * 3); part[i] = q.part; col.set(q.c, i * 3); });
  return { pos, part, col };
}
