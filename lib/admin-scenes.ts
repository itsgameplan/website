/**
 * Shapes for the admin backgrounds (components/admin/scenes.tsx), new at random for every page. Plain geometry: each
 * function takes the width of a drawing that is H high, and a random source, so a phone gets a scene made for its shape.
 */
export const H = 900;
export type Rnd = () => number;
type Point = [number, number];
const between = (rnd: Rnd, min: number, max: number) => min + rnd() * (max - min);
const path = (points: Point[]) => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`;

/** One see-through ribbon across the screen. It twists (front and back alternate) and usually makes a loop. */
export function ribbon(w: number, rnd: Rnd = Math.random) {
  const N = 160, half = between(rnd, 46, 70), loops = rnd() < 0.7;
  const at = between(rnd, 0.35, 0.65), span = 0.28, radius = Math.min(w * 0.2, between(rnd, 100, 165));
  const rise = between(rnd, -220, 220), [a1, a2] = [between(rnd, 60, 150), between(rnd, 20, 60)], [p1, p2] = [rnd() * 6.3, rnd() * 6.3];
  const turns = between(rnd, 1.2, 2.4), p3 = rnd() * 3.1;
  const center = Array.from({ length: N + 1 }, (_, i): Point => {
    const t = i / N, k = Math.min(1, Math.max(0, (t - at) / span + 0.5)), turn = loops ? 2 * Math.PI * k * k * (3 - 2 * k) : 0;
    return [w * (1.3 * t - 0.15) + radius * Math.sin(turn), H / 2 + rise * (t - 0.5) + a1 * Math.sin(4 * t + p1) + a2 * Math.sin(9 * t + p2) + radius * (loops ? Math.cos(turn) : 0)];
  });
  const width = (i: number) => Math.cos(p3 + (turns * Math.PI * i) / N);
  const edge = (side: number) => center.map(([x, y], i): Point => {
    const [a, b] = [center[Math.max(0, i - 1)], center[Math.min(N, i + 1)]], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, off = side * half * width(i);
    return [x - ((b[1] - a[1]) / len) * off, y + ((b[0] - a[0]) / len) * off];
  });
  const top = edge(1), bottom = edge(-1), pieces: { d: string; back: boolean }[] = [];
  for (let from = 0, i = 1; i <= N; i++) {
    if (i < N && width(i) > 0 === width(from) > 0) continue;
    pieces.push({ d: `${path([...top.slice(from, i + 1), ...bottom.slice(from, i + 1).reverse()])}Z`, back: width(from) <= 0 });
    from = i;
  }
  return { pieces, edges: [path(top), path(bottom)] };
}

/** Five paper dunes, farthest first: long windward slopes, a crest, and a short steep lee side. */
export function dunes(w: number, rnd: Rnd = Math.random) {
  const lee = rnd() < 0.5 ? 1 : -1;
  return Array.from({ length: 5 }, (_, layer) => {
    const base = 430 + layer * 92, height = 70 + layer * 14, step = Math.max(260, w / between(rnd, 2.2, 3.6));
    let x = -step * between(rnd, 0.6, 1.4), y = base + between(rnd, 0, height), crest = rnd() < 0.5;
    let d = `M${x.toFixed(0)} ${H + 260}L${x.toFixed(0)} ${y.toFixed(0)}`;
    while (x < w + 80) {
      crest = !crest;
      const dx = step * (crest === lee > 0 ? between(rnd, 0.75, 1.05) : between(rnd, 0.4, 0.6)), nx = x + dx, ny = crest ? base - between(rnd, 0.3, 1) * height : base + between(rnd, 0.3, 1) * height;
      // a short handle at the crest keeps it crisp; a long one in the valley keeps it soft
      const [h1, h2] = crest ? [0.55, 0.22] : [0.22, 0.55];
      d += `C${(x + dx * h1).toFixed(0)} ${y.toFixed(0)} ${(nx - dx * h2).toFixed(0)} ${ny.toFixed(0)} ${nx.toFixed(0)} ${ny.toFixed(0)}`;
      [x, y] = [nx, ny];
    }
    return `${d}L${x.toFixed(0)} ${H + 260}Z`;
  });
}

export type Pyramid = { left: string; right: string; back: string };
export type Ray = { x: number; y: number; reach: number; wedges: string[] };
/** Three glass pyramids. On most pages a beam of light meets one, splits into a spectrum and may carry on through the others. */
export function prism(w: number, rnd: Rnd = Math.random) {
  const scale = Math.min(1.1, Math.max(0.5, w / 1400)), dir = rnd() < 0.5 ? 1 : -1;
  const spots = [0.17, 0.5, 0.83].map((at) => {
    const h = between(rnd, 190, 330) * scale, b = h * between(rnd, 0.55, 0.7), x = w * (at + between(rnd, -0.05, 0.05)), y = between(rnd, 420, 800), turn = between(rnd, -0.4, 0.4) * b;
    const [apex, l, r, front, back]: Point[] = [[x, y - h], [x - b, y], [x + b, y], [x + turn, y + h * 0.17], [x - turn, y - h * 0.15]];
    return { heart: [x, y - h * 0.42] as Point, h, shape: { left: `${path([apex, l, front])}Z`, right: `${path([apex, front, r])}Z`, back: `${path([l, back, r])}${path([apex, back])}` } satisfies Pyramid };
  });
  const order = dir > 0 ? spots : [...spots].reverse(), hits = rnd() < 0.75 ? 1 + Math.floor(rnd() * 3) : 0;
  const start: Point = [dir > 0 ? -40 : w + 40, between(rnd, 60, 420)];
  const rays = order.slice(0, hits).map(({ heart: [x, y] }, i): Ray => {
    const next = i + 1 < hits ? order[i + 1] : null;
    const [tx, ty, spread] = next ? [next.heart[0], next.heart[1], next.h * 0.28] : [x + dir * w * 0.95, y + between(rnd, -120, 420), 460];
    const wedges = Array.from({ length: 7 }, (_, k) => `${path([[x, y], [tx, ty + spread * (k / 7 - 0.5)], [tx, ty + spread * ((k + 1) / 7 - 0.5)]])}Z`);
    return { x, y, reach: Math.hypot(tx - x, ty - y), wedges };
  });
  return { pyramids: spots.map((s) => s.shape), beam: hits ? { from: start, to: order[0].heart } : null, rays };
}

/** The black void: one glow somewhere, or nothing at all. */
export function voidGlow(rnd: Rnd = Math.random) {
  return rnd() < 0.65 ? { x: between(rnd, 8, 92), y: between(rnd, 12, 88), size: between(rnd, 45, 80), color: ["accent", "blue", "violet"][Math.floor(rnd() * 3)] } : null;
}
