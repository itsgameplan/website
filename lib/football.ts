/** A football seen from above, drawn point by point on a small canvas, so that it can really roll. */

const G = (1 + Math.sqrt(5)) / 2;
const unit = (v: number[]) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
const spread = (a: number, b: number) => [1, -1].flatMap((s) => [1, -1].flatMap((t) => [[0, s * a, t * b], [s * a, t * b, 0], [t * b, 0, s * a]]));
/** The middles of the twelve black patches and of the twenty white ones. */
const BLACK = spread(1, G).map(unit);
const WHITE = [...spread(1 / G, G), ...[1, -1].flatMap((x) => [1, -1].flatMap((y) => [1, -1].map((z) => [x, y, z])))].map(unit);

export type Turn = number[]; // a rotation, three rows of three
export const START_TURN: Turn = [.86, -.3, .41, .39, .91, -.15, -.33, .29, .9];

/** Rolls the ball by a way over the ground, both in pixels. */
export function roll(turn: Turn, dx: number, dy: number, radius: number): Turn {
  const way = Math.hypot(dx, dy); if (way < 1e-4) return turn;
  // it turns about the line that lies across its way
  const x = -dy / way, y = dx / way, a = way / radius, c = Math.cos(a), s = Math.sin(a), k = 1 - c;
  const r = [c + x * x * k, x * y * k, y * s, x * y * k, c + y * y * k, -x * s, -y * s, x * s, c];
  const out: Turn = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out.push(r[i * 3] * turn[j] + r[i * 3 + 1] * turn[3 + j] + r[i * 3 + 2] * turn[6 + j]);
  return out;
}

/** `sun` is where the light comes from: right, down, towards the eye. */
export function drawBall(canvas: HTMLCanvasElement, turn: Turn, sun: number[]) {
  const ink = canvas.getContext("2d"), size = canvas.width; if (!ink || !size) return;
  const image = ink.createImageData(size, size), half = size / 2, light = unit(sun);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const x = (px + .5 - half) / (half - 1), y = (py + .5 - half) / (half - 1), d = x * x + y * y;
    if (d > 1.08) continue;
    const z = Math.sqrt(Math.max(0, 1 - d));
    // back to the ball at rest
    const a = turn[0] * x + turn[3] * y + turn[6] * z, b = turn[1] * x + turn[4] * y + turn[7] * z, c = turn[2] * x + turn[5] * y + turn[8] * z;
    let dark = -1, first = -1, second = -1;
    for (const v of BLACK) dark = Math.max(dark, v[0] * a + v[1] * b + v[2] * c);
    for (const v of WHITE) { const n = v[0] * a + v[1] * b + v[2] * c; if (n > first) { second = first; first = n; } else if (n > second) second = n; }
    const black = Math.min(1, Math.max(0, (dark - .936) * 60)), seam = Math.max(0, 1 - (first - second) * 45) * .35;
    const lit = .34 + .78 * Math.max(0, light[0] * x + light[1] * y + light[2] * z), tone = (1 - seam) * (1 - black) + .1 * black, i = (py * size + px) * 4;
    image.data[i] = 255 * tone * lit * 1.04; image.data[i + 1] = 246 * tone * lit; image.data[i + 2] = 230 * tone * (lit * .94 + .06);
    image.data[i + 3] = 255 * Math.min(1, Math.max(0, (1 - Math.sqrt(d)) * half + .5));
  }
  ink.putImageData(image, 0, 0);
}
