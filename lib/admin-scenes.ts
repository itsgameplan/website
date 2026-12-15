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

/**
 * The pyramids of Giza, where they really stand: metres east and north of the Great Pyramid, half the base, and height.
 * Farthest first. They are seen from the south-south-east, so Menkaure's is nearest, on the left, and Khufu's on the right.
 */
const GIZA = [[0, 0, 115, 147], [-334, -354, 108, 144], [-574, -740, 54, 65]];
const VIEW = { turn: 0.38, distance: 1700, eye: 260, size: 1.4 };

/** The fixed part of the prism background, the same on every page: the three pyramids and the stars above them. */
export function giza(w: number) {
  const [sin, cos] = [Math.sin(VIEW.turn), Math.cos(VIEW.turn)];
  const project = (east: number, north: number, up: number): Point => {
    const near = VIEW.distance / (VIEW.distance + north * cos - east * sin);
    return [(east * cos + north * sin) * near, (VIEW.eye - up) * near];
  };
  const solids = GIZA.map(([e, n, half, height]) => {
    const b = half * VIEW.size, up = height * VIEW.size;
    return [project(e, n, up), project(e - b, n - b, 0), project(e + b, n - b, 0), project(e + b, n + b, 0), project(e - b, n + b, 0), project(e, n, up * 0.42)];
  });
  // fit the group to the width of the drawing, standing near its foot
  const xs = solids.flat().map(([x]) => x), min = Math.min(...xs), scale = (w * 0.94) / (Math.max(...xs) - min), foot = Math.max(...solids.flat().map(([, y]) => y));
  const pyramids = solids.map((points) => {
    const [apex, sw, se, ne, nw, heart] = points.map(([x, y]): Point => [w * 0.03 + (x - min) * scale, H * 0.93 + (y - foot) * scale]);
    return { heart, left: `${path([apex, sw, se])}Z`, right: `${path([apex, se, ne])}Z`, back: `${path([sw, nw, ne])}${path([apex, nw])}` };
  });
  // a fixed seed puts the stars in the same places every time; four layers, so they don't all glimmer together
  let seed = 4021;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, count = Math.round(8 + w / 110);
  const stars = [0, 1, 2, 3].map(() => [1.5, 2.6].map((size, big) => ({
    size, d: Array.from({ length: big ? Math.ceil(count / 4) : count }, () => `M${(rnd() * w).toFixed(1)} ${(H * 0.62 * rnd() ** 1.25).toFixed(1)}h0`).join(""),
  })));
  return { pyramids, stars };
}

/** The light: one ray from the sky to one pyramid, never the one it met last time, and one rainbow out of its other side. */
export function lightPick(last: number | null, rnd: Rnd = Math.random) {
  const others = [0, 1, 2].filter((i) => i !== last), target = others[Math.floor(rnd() * others.length)];
  // the outer pyramids (0 is on the right, 2 on the left) send their rainbow inwards, across the screen, and get a steeper ray so it stays in view
  return { target, dir: target === 0 ? -1 : target === 2 ? 1 : rnd() < 0.5 ? 1 : -1, slant: between(rnd, 0.2, 0.55) * (target === 1 ? 0.8 : 0.28), drop: between(rnd, -0.22, 0.06) };
}
export function light(w: number, { target, dir, slant, drop }: ReturnType<typeof lightPick>) {
  const [x, y] = giza(w).pyramids[target].heart, reach = w * 1.05, spread = reach * 0.3;
  const end = (k: number): Point => [x + dir * reach, y + reach * drop + spread * (k / 7 - 0.5)];
  return { x, y, reach, from: [x - dir * slant * w, -40] as Point, wedges: Array.from({ length: 7 }, (_, k) => `${path([[x, y], end(k), end(k + 1)])}Z`) };
}

/** The black void: one glow somewhere, or nothing at all. */
export function voidGlow(rnd: Rnd = Math.random) {
  return rnd() < 0.65 ? { x: between(rnd, 8, 92), y: between(rnd, 12, 88), size: between(rnd, 45, 80), color: ["accent", "blue", "violet"][Math.floor(rnd() * 3)] } : null;
}
