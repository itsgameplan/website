import * as THREE from "three";

/**
 * The wheat in the desert of /operations: solid stalks, leaves and grains that bend in space.
 * One unit is one unit of the painting behind them (lib/desert-scene.ts); y points up.
 */

/** Two golden lamps in the sand, a cold moon, and the way from light to screen. */
const LIGHT = `
uniform vec3 uLamp[2]; uniform vec2 uReach;
const vec3 MOON = vec3(.46, .62, .63), WARM = vec3(1., .56, .155), COLD = vec3(.30, .46, .95);
// bright gold stays gold: only the very brightest turns pale
vec3 shine(vec3 c){ float m = max(c.r, max(c.g, c.b)) + 1e-5, k = 1. - exp(-m * 1.5); c = mix(c / m, vec3(1., .93, .74), .5 * smoothstep(1.2, 5., m)) * k; return pow(c, vec3(1. / 2.2)); }`;

/** Collects the parts of one plant. Each corner keeps `s`, the place on the stem it hangs on, and its offset from there, so that it follows when the stem bends. */
class Plant {
  offset: number[] = []; normal: number[] = []; kind: number[] = []; index: number[] = [];
  put(s: number, o: THREE.Vector3, n: THREE.Vector3, part: number, tone: number, tip: number) { this.offset.push(o.x, o.y, o.z); this.normal.push(n.x, n.y, n.z); this.kind.push(s, part, tone, tip); return this.offset.length / 3 - 1; }
  /** A round body along `way`, `radius(t)` thick. `s(t)` is where on the stem each ring hangs. */
  tube(sides: number, rings: number, centre: (t: number) => THREE.Vector3, radius: (t: number) => number, s: (t: number) => number, part: number, tone: number, flat = 1) {
    const start = this.offset.length / 3;
    for (let j = 0; j <= rings; j++) {
      const t = j / rings, c = centre(t), way = centre(Math.min(1, t + .02)).sub(centre(Math.max(0, t - .02)));
      if (way.lengthSq() < 1e-12) way.set(0, 1, 0);
      way.normalize();
      const a = new THREE.Vector3(0, 0, 1).cross(way); if (a.lengthSq() < 1e-4) a.set(1, 0, 0); a.normalize(); const b = way.clone().cross(a), r = radius(t), dr = (radius(Math.min(1, t + .05)) - radius(Math.max(0, t - .05))) / .1;
      for (let i = 0; i < sides; i++) {
        const q = (i / sides) * Math.PI * 2, n = a.clone().multiplyScalar(Math.cos(q)).addScaledVector(b, Math.sin(q) * flat);
        this.put(s(t), c.clone().addScaledVector(n, r), n.clone().addScaledVector(way, -dr * 1.4 / (rings > 3 ? .042 / .012 : 60)).normalize(), part, tone, t);
      }
    }
    for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) { const p = start + j * sides + i, q = start + j * sides + ((i + 1) % sides); this.index.push(p, q, p + sides, q, q + sides, p + sides); }
  }
  /** A folded leaf along `centre`. */
  leaf(rings: number, centre: (t: number) => THREE.Vector3, across: THREE.Vector3, width: (t: number) => number, s: (t: number) => number, tone: number) {
    const start = this.offset.length / 3;
    for (let j = 0; j <= rings; j++) {
      const t = j / rings, c = centre(t), way = centre(Math.min(1, t + .02)).sub(centre(Math.max(0, t - .02))); if (way.lengthSq() < 1e-12) way.set(0, 1, 0);
      const up = across.clone().cross(way.normalize()).normalize();
      for (const e of [-1, 0, 1]) this.put(s(t), c.clone().addScaledVector(across, e * width(t)).addScaledVector(up, Math.abs(e) * width(t) * .45), up.clone().addScaledVector(across, -e * .5).normalize(), 1, tone, t);
    }
    for (let j = 0; j < rings; j++) for (const e of [0, 1]) { const p = start + j * 3 + e; this.index.push(p, p + 1, p + 3, p + 1, p + 4, p + 3); }
  }
  done() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.offset, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute("aKind", new THREE.Float32BufferAttribute(this.kind, 4));
    g.setIndex(this.index);
    return g;
  }
}

/** One stalk of wheat, one unit tall: a stem, two leaves, and an ear of grains in four rows, each with its bristle. */
function wheatPlant() {
  const p = new Plant(), zero = new THREE.Vector3();
  let seed = 5; const any = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  p.tube(6, 18, () => zero.clone(), (t) => .0034 * (1.15 - .55 * t), (t) => t * .97, 0, .5);
  for (const [at, turn, long] of [[.26, .4, .36], [.45, 3.5, .3]]) {
    const out = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn)), across = new THREE.Vector3(-out.z, 0, out.x);
    p.leaf(9, (t) => out.clone().multiplyScalar(long * (.12 * t + .55 * t * t)).add(new THREE.Vector3(0, long * (.95 * t - .62 * t * t), 0)), across, (t) => .0075 * Math.sin(Math.PI * Math.min(1, .12 + t * .88)), () => at, .35);
  }
  const levels = 12;
  for (let i = 0; i < levels; i++) for (let k = 0; k < 4; k++) {
    const h = (i + (k % 2) * .5) / levels, turn = (k * Math.PI) / 2 + .5 + (any() - .5) * .35, size = (.72 + .4 * Math.sin(Math.PI * Math.min(1, h * .9 + .16))) * (.9 + any() * .2);
    const out = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn)), long = .040 * size, s = .775 + h * .195, spread = .42 + any() * .14;
    const along = (d: number) => out.clone().multiplyScalar(.0026 + d * Math.sin(spread) * (1 - d * 3.2)).add(new THREE.Vector3(0, d * Math.cos(spread), 0));
    p.tube(6, 6, (t) => along(t * long), (t) => .0052 * size * Math.pow(Math.sin(Math.PI * (.05 + .93 * Math.pow(t, .8))), .85), () => s, 2, .35 + any() * .65);
    const tip = along(long * .93), beard = (.055 + .05 * any()), way = out.clone().multiplyScalar(.30 + any() * .12).add(new THREE.Vector3((any() - .5) * .1, 1, (any() - .5) * .1)).normalize();
    p.tube(3, 2, (t) => tip.clone().addScaledVector(way, beard * t), (t) => .0010 * (1.05 - t), () => s, 3, .6 + any() * .4);
  }
  return p.done();
}

/** A blade of dry grass, one unit long. */
function bladePlant() {
  const p = new Plant();
  p.leaf(12, () => new THREE.Vector3(), new THREE.Vector3(1, 0, 0), (t) => .0085 * Math.pow(1 - t, .55) * (.55 + .45 * Math.min(1, t * 5)), (t) => t, .4);
  return p.done();
}

/** x, y, z of the root; height; how far it leans in x and z; its turn about itself; a number of its own. */
export type Stalk = [number, number, number, number, number, number, number, number];

/** A stand of wheat or grass. It moves as `uTime` runs. */
export function stand(plant: "wheat" | "blade", stalks: Stalk[], shared: Record<string, THREE.IUniform>) {
  const g = plant === "wheat" ? wheatPlant() : bladePlant();
  const flat = new Float32Array(stalks.flat()), pair = new THREE.InstancedInterleavedBuffer(flat, 8);
  g.setAttribute("aRoot", new THREE.InterleavedBufferAttribute(pair, 4, 0));
  g.setAttribute("aLean", new THREE.InterleavedBufferAttribute(pair, 4, 4));
  g.instanceCount = stalks.length;
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...shared },
    vertexShader: `
      attribute vec4 aKind, aRoot, aLean; uniform float uTime;
      varying vec3 vN, vW; varying vec4 vKind; varying float vSeed;

      // a breeze that crosses the field: gusts roll over the ground, and every stalk swings in them at its own pace, to the side as well
      vec2 wind(vec3 at, float lag){
        float t = uTime - lag, x = at.x * .0042 - at.z * .0031, own = aLean.w * 6.2831, quick = 1.5 + .7 * aLean.w;
        float gust = .5 + .5 * sin(t * .62 - x * 1.6 + .8 * sin(t * .23));
        float sway = sin(t * quick + own) * .55 + sin(t * quick * 1.73 + own * 2.1) * .2;
        return vec2(.03 + .20 * gust + sway * (.05 + .07 * gust), sin(t * quick * .83 + own * 3.7) * (.05 + .06 * gust) + .05 * sin(t * .41 - x));
      }
      void main(){
        float s = aKind.x, tall = aRoot.w, c = cos(aLean.z), q = sin(aLean.z);
        mat3 spin = mat3(c, 0., -q, 0., 1., 0., q, 0., c);
        // the stem is an arc in space: its angle grows towards the top, and the heavy ear hangs over further and later
        vec2 swing = wind(aRoot.xyz, s * .28); float drop = ${plant === "wheat" ? "smoothstep(.62, 1., s) * .55" : "s * s * .7"};
        vec3 at = vec3(0.); vec2 b = vec2(0.);
        for (int i = 0; i < 8; i++) {
          float t = s * (float(i) + .5) / 8.;
          b = aLean.xy * (.35 + t * .9 + ${plant === "wheat" ? "smoothstep(.62, 1., t) * .55" : "t * t * .7"}) + swing * t * (1.1 + .7 * t);
          float a = length(b) + 1e-4; at += vec3(b.x / a * sin(a), cos(a), b.y / a * sin(a)) * s / 8.;
        }
        b = aLean.xy * (.35 + s * .9 + drop) + swing * s * (1.1 + .7 * s);
        float a = length(b) + 1e-4, sa = sin(a), ca = cos(a); vec3 d = vec3(b.x, 0., b.y) / a;
        vec3 o = spin * (position), n = spin * normal;
        if (aKind.y == 1. || aKind.y == 3.) o += vec3(1., 0., .6) * sin(uTime * 3.1 + aLean.w * 50. + s * 9.) * aKind.w * aKind.w * (aKind.y == 1. ? .010 : .0022);
        // turn the cross-section with the stem, without twisting it
        #define TURN(v) (v + d * (dot(v, d) * (ca - 1.) + v.y * sa) + vec3(0., 1., 0.) * (v.y * (ca - 1.) - dot(v, d) * sa))
        vec3 w = aRoot.xyz + (at + TURN(o)) * tall;
        vN = normalize(TURN(n)); vKind = aKind; vSeed = aLean.w;
        vec4 e = modelMatrix * vec4(w, 1.); vW = e.xyz;
        gl_Position = projectionMatrix * viewMatrix * e;
      }`,
    fragmentShader: `${LIGHT}
      varying vec3 vN, vW; varying vec4 vKind; varying float vSeed; uniform float uFloor;
      void main(){
        vec3 eye = normalize(cameraPosition - vW), n = normalize(vN); if (!gl_FrontFacing) n = -n;
        vec3 c = vKind.y < .5 ? vec3(.70, .47, .17) : vKind.y < 1.5 ? vec3(.42, .26, .09) : vKind.y < 2.5 ? mix(vec3(.72, .38, .11), vec3(1., .74, .36), vKind.z) : vec3(1., .80, .42);
        c *= .55 + .6 * vSeed;
        // a grain is darkest where it sits in the ear, and furrowed
        if (vKind.y > 1.5 && vKind.y < 2.5) c *= mix(.30, 1.12, smoothstep(0., .55, vKind.w));
        float deep = smoothstep(-20., 210., vW.y - uFloor);
        vec3 light = COLD * (.030 + .02 * n.y) + COLD * .16 * max(0., dot(n, MOON));
        for (int i = 0; i < 2; i++) {
          vec3 l = uLamp[i] - vW; float d = length(l); l /= d;
          float front = max(0., dot(n, l)), through = max(0., -dot(n, l)) * (vKind.y == 2. ? .22 : .5);
          float gloss = pow(max(0., dot(n, normalize(l + eye))), 26.) * .5;
          light += WARM * (front + through * .9 + .045 + gloss) * uReach.y * 1.05 / (1. + pow(d / (uReach.x * .92), 2.2));
        }
        gl_FragColor = vec4(shine(c * light * mix(.16, 1., deep)), 1.);
      }`,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  return mesh;
}
