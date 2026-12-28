import * as THREE from "three";

/**
 * The marble date palm (Phoenix dactylifera) at the end of /operations. It stands on the origin, y points up and z towards the viewer; it is
 * about .8 high, in the units of lib/palm-scene.ts. A real one puts out one leaf after the other, each 137.5 degrees further round: that order
 * places both the crown and what is left of the old leaves on the trunk, and everything grows a little differently.
 *
 * `solid` is the trunk and the stalks of the leaves: `info` says what a corner belongs to (0 trunk, 2 stalk), and where on it; `shade` how
 * open to the sky it is. `leaflets` are thousands of copies of one blade, bent in the vertex shader (BLADE), in three degrees of detail.
 */
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const GOLDEN = 2.399963, TALL = .47, LEAN = .143, RAD = Math.PI / 180;

const hash = (x: number, y: number, z: number) => { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); };
/** Smooth noise in space, from -1 to 1. */
function lumps(p: THREE.Vector3, k: number) {
  const x = p.x * k + 50, y = p.y * k + 50, z = p.z * k + 50, i = Math.floor(x), j = Math.floor(y), l = Math.floor(z), s = (t: number) => t * t * (3 - 2 * t), u = s(x - i), v = s(y - j), w = s(z - l);
  let sum = 0;
  for (let c = 0; c < 8; c++) sum += hash(i + (c & 1), j + ((c >> 1) & 1), l + (c >> 2)) * (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 4 ? w : 1 - w);
  return sum * 2 - 1;
}

/** The middle of the trunk: it leans, with the small changes of mind of something that has grown. */
const trunkAt = (t: number) => V(LEAN * Math.pow(Math.max(0, t), 1.9) + .006 * Math.sin(t * 7.3) * t, TALL * t - .045 * (1 - t), .007 * Math.sin(t * 5.1 + .6) * t);
const thick = (t: number) => .0245 + .012 * (1 - t) + .019 * Math.exp(-Math.max(0, t) * 8) + .0014 * Math.sin(t * 17) + .001 * Math.sin(t * 41 + 2);
const frameAt = (t: number) => {
  const c = trunkAt(t), way = trunkAt(t + .01).sub(trunkAt(t - .01)).normalize(), side = V(0, 0, 1).cross(way).normalize().negate(), front = side.clone().cross(way).normalize();
  return { c, way, side, front };
};

/** One blade of a leaflet along `y`, from 0 to 1, with its two edges and the fold between them. */
const blade = (rings: number) => {
  const corners: number[] = [], index: number[] = [];
  for (let j = 0; j <= rings; j++) for (const e of [-1, 0, 1]) corners.push(e, Math.pow(j / rings, .85), 0);
  for (let j = 0; j < rings; j++) for (let i = 0; i < 2; i++) { const a = j * 3 + i; index.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); }
  return { corners, index };
};

/** Places the corner `position` of a blade: `spot` is where it comes from, `along` and `over` how it lies, `form` its length, width, sag and twist, `life` its light, its number and its age. */
export const BLADE = `
attribute vec3 spot, along, over; attribute vec4 form; attribute vec3 life; uniform float uTime;
void bend(out vec3 at, out vec3 n){
  float t = position.y, e = position.x;
  // each one trembles by itself, and only towards its tip
  float air = (sin(uTime * (.7 + life.y * .9) + life.y * 91.) + .6 * sin(uTime * (1.7 + life.y) + life.y * 37. + spot.x * 9.)) * .0011 * t * t;
  vec3 sink = vec3(0., -form.z, 0.), way = normalize(along + sink * 2. * t), across = normalize(cross(along, over));
  at = spot + (along * t + sink * t * t) * form.x + across * air + over * air * .7;
  across = normalize(cross(way, over)); vec3 up = cross(across, way);
  float turn = form.w * t, c = cos(turn), s = sin(turn); vec3 a = across * c + up * s, u = up * c - across * s;
  float wide = form.y * (.42 + .58 * smoothstep(0., .16, t)) * pow(max(0., 1. - t), .62), fold = .50 * (1. - .5 * t);
  at += a * e * wide + u * abs(e) * wide * fold;
  n = normalize(u - a * e * fold * 1.1);
}`;

export function palmModel() {
  const place: number[] = [], info: number[] = [], shade: number[] = [], index: number[] = [];
  let seed = 19; const any = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, about = (spread: number) => (any() - .5) * 2 * spread;
  const put = (p: THREE.Vector3, part: number, u: number, v: number, dark: number) => { place.push(p.x, p.y, p.z); info.push(part, u, v); shade.push(dark); };
  /** Joins the last (across + 1) by (along + 1) corners to a surface. */
  const weave = (from: number, across: number, along: number) => { for (let j = 0; j < along; j++) for (let i = 0; i < across; i++) { const p = from + j * (across + 1) + i, q = p + across + 1; index.push(p, p + 1, q, p + 1, q + 1, q); } };
  const count = () => place.length / 3;

  // the trunk itself, which shows only in the gaps
  {
    const from = count(), round = 56, rows = 110;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows * 1.02, { c, side, front } = frameAt(t), r = thick(t) * (1 - .45 * step(.86, .97, t)) * Math.sqrt(Math.max(0, 1 - step(.95, 1.0, t)));
      for (let i = 0; i <= round; i++) { const a = i / round * Math.PI * 2, p = c.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(front, Math.sin(a) * r); p.addScaledVector(p.clone().sub(c).normalize(), .0016 * lumps(V(Math.cos(a), t * 9, Math.sin(a)), 4)); put(p, 0, i / round, t, .34); }
    }
    weave(from, round, rows);
  }
  // the feet of the leaves it has lost: broad where they hold on, broken off above, each over the foot of the ones below
  const FEET = 232;
  for (let n = 0; n < FEET; n++) {
    const t0 = -.03 + n / FEET * 1.0 + about(.006), old = 1 - t0;
    if (any() < .05 && t0 < .85) continue;
    const angle = n * GOLDEN + about(.17), r = thick(t0), fresh = step(.72, 1, t0);
    const half = .0172 * (.78 + .5 * any()) * Math.pow(r / .034, .7), long = (.054 + .016 * fresh) * (.72 + .56 * any()), out = (.0075 + .0075 * any() + .008 * fresh) * (1 - .30 * step(.5, 1, old));
    const lie = about(.20), slant = about(.42), narrow = .42 + .24 * any(), ridge = 1 + 1.2 * any(), ragged = .04 + .10 * any(), own = n * 7.31;
    if (t0 + long / TALL > .92) continue; // none of them reaches in between the living leaves
    const across = 12, body = 13, end = 4, from = count();
    for (let j = 0; j <= body + end; j++) for (let i = 0; i <= across; i++) {
      const u = i / across * 2 - 1, v = Math.min(1, j / body), past = Math.max(0, j - body) / end;
      const top = 1 + slant * u * .28 + ragged * lumps(V(u * 2.3, own, 0), 1.7); // the uneven break
      const y = v * top * long, w = half * (1.12 - narrow * Math.pow(v, 1.3)), t = t0 + (y + u * w * lie) / TALL, turn = angle + (u * w - lie * y) / r;
      const { c, side, front, way } = frameAt(t), radial = side.clone().multiplyScalar(Math.cos(turn)).addScaledVector(front, Math.sin(turn));
      const round = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.4)), .6), lift = -.004 + (out * .55 + .004) * Math.pow(v, 1.15), high = (.0012 + out * (.35 + .65 * v)) * round * (1 + .22 * ridge * Math.exp(-u * u * 9));
      const back = past ? (1 - Math.pow(past, 1.6)) : 1, p = c.clone().addScaledVector(radial, thick(t) + (lift + high) * back - .004 * (1 - back)).addScaledVector(way, .004 * Math.sin(past * Math.PI * .8));
      const chip = V(p.x + own, p.y, p.z);
      p.addScaledVector(radial, (.0009 * lumps(chip, 55) + .00022 * lumps(chip, 170)) * (.3 + .7 * v));
      put(p, 0, own + u, v + past * .1, (.30 + .70 * step(.12, .72, v)) * (.62 + .38 * round) * (past ? .8 - .25 * past : 1) * (1 - .35 * step(.86, 1.02, t0)));
    }
    weave(from, across, body + end);
  }

  // an old leaf that would hang down in front of the trunk makes room to one side
  const aside = (a: number, age: number) => { const front = Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2)); return age > .45 && Math.abs(front) < .75 ? a + (front < 0 ? -1 : 1) * (.85 - Math.abs(front) * .6) : a; };

  // the crown, from the spear in the middle to the oldest leaves, which hang
  const LEAVES = 37, blades = { spot: [] as number[], along: [] as number[], over: [] as number[], form: [] as number[], life: [] as number[] };
  for (let n = 0; n < LEAVES; n++) {
    const age = n / (LEAVES - 1), heading0 = aside(n * GOLDEN + .55 + about(.16), age), rise = 86 - 104 * Math.pow(age, .92) + about(7), long = (.20 + .195 * step(0, .30, age) - .075 * step(.66, 1, age)) * (.9 + .2 * any());
    const bend = (18 + 74 * step(.02, .42, age) - 30 * step(.7, 1, age)) * (.82 + .36 * any()), swerve = about(.55), roll = about(.75), young = 1 - step(0, .16, age);
    const base = frameAt(1.0 - .085 * age), out = base.side.clone().multiplyScalar(Math.cos(heading0)).addScaledVector(base.front, Math.sin(heading0));
    const N = 44, here = base.c.clone().addScaledVector(out, .006 + .024 * step(0, .5, age)), spine: { p: THREE.Vector3; way: THREE.Vector3; side: THREE.Vector3; up: THREE.Vector3 }[] = [];
    for (let k = 0; k <= N; k++) {
      const s = k / N, tilt = Math.max(-86, rise - bend * Math.pow(s, 1.45) - 5 * Math.sin(s * 5 + n)) * RAD, head = heading0 + swerve * s * s;
      const flat = V(Math.cos(head), 0, Math.sin(head)), way = flat.clone().multiplyScalar(Math.cos(tilt)).add(V(0, Math.sin(tilt), 0)), level = V(-Math.sin(head), 0, Math.cos(head)), over = flat.clone().multiplyScalar(-Math.sin(tilt)).add(V(0, Math.cos(tilt), 0));
      const a = roll * s, side = level.clone().multiplyScalar(Math.cos(a)).addScaledVector(over, Math.sin(a)), up = over.clone().multiplyScalar(Math.cos(a)).addScaledVector(level, -Math.sin(a));
      spine.push({ p: here.clone(), way, side, up }); here.addScaledVector(way, long / N);
    }
    const at = (s: number) => { const f = Math.min(N - .001, Math.max(0, s * N)), i = Math.floor(f), m = f - i, a = spine[i], b = spine[i + 1]; return { p: a.p.clone().lerp(b.p, m), way: a.way.clone().lerp(b.way, m).normalize(), side: a.side.clone().lerp(b.side, m).normalize(), up: a.up.clone().lerp(b.up, m).normalize() }; };
    // the stalk: broad and flat where it leaves the trunk, thin as a reed at the tip
    const ring = 9, from = count();
    for (let k = 0; k <= N; k++) {
      const s = k / N, { p, side, up } = spine[k], r = .0036 * Math.pow(1 - s, .8) + .0007 + (.0062 - .0025 * young) * Math.exp(-s * 13), wide = 1.15 + .7 * Math.exp(-s * 9);
      for (let i = 0; i <= ring; i++) { const a = -i / ring * Math.PI * 2; put(p.clone().addScaledVector(side, Math.cos(a) * r * wide).addScaledVector(up, Math.sin(a) * r * (Math.sin(a) > 0 ? .7 : 1)), 2, n * 3.7 + i / ring, s, .34 + .66 * step(.02, .34, s)); }
    }
    weave(from, ring, N);
    // the leaflets, set in twos and threes that point in different directions; the lowest are only thorns
    const each = Math.round(80 * Math.pow(long / .39, .7)), planes = [38, 6, -16, 24, -4];
    for (const hand of [-1, 1]) for (let i = 0; i < each; i++) {
      if (any() < .045) continue;
      const s = Math.min(.995, .055 + .945 * (i + .5 + about(.42)) / each), f = at(s), thorn = 1 - step(.07, .16, s), plane = (planes[(i + (hand > 0 ? 2 : 0)) % 5] * (1 - .45 * s) + about(9)) * RAD;
      const open = ((61 - 39 * Math.pow(s, 1.3)) * (1 - .72 * young) + about(8)) * RAD, size = (.082 * step(.05, .32, s) * (1 - .52 * Math.pow(s, 2.6)) + .014 * thorn) * (.84 + .32 * any()) * Math.min(1.05, long / .38);
      const away = f.side.clone().multiplyScalar(hand * Math.cos(plane)).addScaledVector(f.up, Math.sin(plane)), along = f.way.clone().multiplyScalar(Math.cos(open)).addScaledVector(away, Math.sin(open)).normalize();
      const over = f.up.clone().multiplyScalar(Math.cos(plane)).addScaledVector(f.side, -hand * Math.sin(plane)); over.addScaledVector(along, -over.dot(along)).normalize();
      blades.spot.push(f.p.x, f.p.y, f.p.z); blades.along.push(along.x, along.y, along.z); blades.over.push(over.x, over.y, over.z);
      blades.form.push(size, (.0037 + .0011 * any()) * (1 - .3 * s) * (1 - .45 * thorn), (.05 + .16 * any() + .20 * step(.45, 1, age)) * (1 - thorn), about(.9));
      blades.life.push((.36 + .64 * step(.03, .42, s)) * (1 - .22 * step(.55, 1, age)), any(), age);
    }
  }

  const solid = new THREE.BufferGeometry();
  solid.setAttribute("position", new THREE.Float32BufferAttribute(place, 3)); solid.setAttribute("info", new THREE.Float32BufferAttribute(info, 3)); solid.setAttribute("shade", new THREE.Float32BufferAttribute(shade, 1));
  solid.setIndex(index); solid.computeVertexNormals();
  const shared = { spot: new THREE.InstancedBufferAttribute(new Float32Array(blades.spot), 3), along: new THREE.InstancedBufferAttribute(new Float32Array(blades.along), 3), over: new THREE.InstancedBufferAttribute(new Float32Array(blades.over), 3), form: new THREE.InstancedBufferAttribute(new Float32Array(blades.form), 4), life: new THREE.InstancedBufferAttribute(new Float32Array(blades.life), 3) };
  const leaflets = [9, 5, 3].map((rings) => {
    const { corners, index: order } = blade(rings), shape = new THREE.InstancedBufferGeometry();
    shape.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3)); shape.setIndex(order); shape.instanceCount = blades.spot.length / 3;
    for (const [name, list] of Object.entries(shared)) shape.setAttribute(name, list);
    return shape;
  });
  return { solid, leaflets };
}
