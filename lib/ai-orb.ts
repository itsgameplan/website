import { canDraw, keepPace, renderLevel, tuned } from "./render-quality";
import * as THREE from "three";

/**
 * The AI of "The time to integrate AI" on /software: an orb of light points over a faceted core, in the blues of the old
 * computer's screen. `say` gives it its next shape and sets it working; `rest` lets it settle once the words are out.
 */
const SHAPES = 4;
/** How far the canvas sees from the middle of the orb, whose radius is 1. */
const VIEW = 1.6;

/** The shapes the orb takes, shared with the colour orb in lib/finale-scene.ts. */
export const morph = /* glsl */ `
  uniform float uTime, uWork, uPixel;
  uniform vec4 uShape;
  vec3 turn(vec3 p) {
    p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
    return -1. + 2. * fract(sin(p) * 43758.5453);
  }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
    #define G(o) dot(turn(i + o), f - o)
    return mix(mix(mix(G(vec3(0,0,0)), G(vec3(1,0,0)), u.x), mix(G(vec3(0,1,0)), G(vec3(1,1,0)), u.x), u.y),
               mix(mix(G(vec3(0,0,1)), G(vec3(1,0,1)), u.x), mix(G(vec3(0,1,1)), G(vec3(1,1,1)), u.x), u.y), u.z);
  }
  // how far out the surface is in the direction n: a liquid drop, a rippling ball, a rounded cube, a cut crystal
  float reach(vec3 n) {
    vec3 a = abs(n), c = a * a * a;
    float drop = 1. + .62 * noise(n * 1.35 + vec3(0., uTime * .35, 0.));
    float ripple = .96 + .075 * sin(n.y * 13. - uTime * 3.2) + .1 * noise(n * 2. + uTime * .2);
    float cube = .84 * pow(dot(c, c), -1. / 6.);
    float crystal = 1.28 / pow(pow(a.x, 1.25) + pow(a.y, 1.25) + pow(a.z, 1.25), .8);
    float r = dot(uShape, vec4(drop, ripple, cube, crystal));
    return r + uWork * .13 * noise(n * 4.2 + uTime * 1.1);
  }`;

export function startOrb(canvas: HTMLCanvasElement, still: boolean) {
  if (!canDraw()) throw new Error("No graphics card to draw with");
  const pace = keepPace(() => resize());
  const renderer = tuned(new THREE.WebGLRenderer({ canvas, alpha: true, antialias: renderLevel() > 0 }));
  renderer.setClearColor(0, 0);
  const camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2 * Math.atan(VIEW / 6)), 1, 1, 12);
  camera.position.z = 6;
  const uniforms = { uTime: { value: 4 }, uWork: { value: 0 }, uPixel: { value: 1 }, uShape: { value: new THREE.Vector4(1, 0, 0, 0) } };
  const scene = new THREE.Scene(), orb = new THREE.Group();
  scene.add(orb);

  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 14), new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `${morph}
      varying vec3 vAt;
      void main() { vec3 n = normalize(position); vec4 p = modelViewMatrix * vec4(n * reach(n) * .965, 1.); vAt = p.xyz; gl_Position = projectionMatrix * p; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vAt;
      void main() {
        vec3 n = normalize(cross(dFdx(vAt), dFdy(vAt))), eye = normalize(-vAt);
        float edge = pow(1. - abs(dot(n, eye)), 2.2), lit = max(0., dot(n, normalize(vec3(-.5, .8, .6))));
        vec3 tone = mix(vec3(.012, .06, .14), vec3(.07, .32, .62), lit * lit) + vec3(.35, .75, 1.) * edge * .75;
        gl_FragColor = vec4(tone, 1.);
      }`,
  }));

  const chance = (i: number) => { const x = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };
  // an even spread of points over the ball; the last few float around it as dust
  const COUNT = 7000, DUST = 420, at = new Float32Array(COUNT * 3), kind = new Float32Array(COUNT * 2);
  for (let i = 0; i < COUNT; i++) {
    const y = 1 - (2 * (i + .5)) / COUNT, r = Math.sqrt(1 - y * y), a = i * 2.399963, k = chance(i);
    at.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
    kind.set([chance(i + COUNT) < DUST / COUNT ? .05 + .3 * k * k : 0, k], i * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(at, 3));
  geometry.setAttribute("kind", new THREE.BufferAttribute(kind, 2));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `${morph}
      attribute vec2 kind;
      varying float vLight;
      void main() {
        vec3 n = position;
        float r = reach(n), band = smoothstep(.82, 1., sin(n.y * 2.4 + n.x * .8 - uTime * 1.7));
        r += kind.x * (1. + .25 * sin(uTime + kind.y * 40.));
        vec4 p = modelViewMatrix * vec4(n * r, 1.);
        gl_Position = projectionMatrix * p;
        float blink = .5 + .5 * sin(uTime * 2.4 + kind.y * 90.);
        vLight = .3 + .3 * blink * kind.y + band * (.1 + .16 * uWork) + smoothstep(1., 1.35, r) * .15;
        gl_PointSize = uPixel * (.0095 + .0025 * band + .005 * kind.y * kind.y);
      }`,
    fragmentShader: /* glsl */ `
      varying float vLight;
      void main() {
        float disc = 1. - smoothstep(.32, .5, length(gl_PointCoord - .5));
        gl_FragColor = vec4(mix(vec3(.22, .6, 1.), vec3(.86, .97, 1.), vLight) * vLight, vLight * disc);
      }`,
  }));
  orb.add(core, points);

  const weights = uniforms.uShape.value.toArray(), target = [1, 0, 0, 0];
  let frame = 0, last = 0, seen = false, over = false, held = false, working = 0;
  const draw = () => renderer.render(scene, camera);
  const tick = (ms: number) => {
    frame = requestAnimationFrame(tick);
    if (!pace.frame(ms)) return;
    const dt = Math.min(.05, Math.max(0, ms - last) / 1000), ease = 1 - Math.exp(-dt * 2.6);
    last = ms;
    uniforms.uTime.value += dt * (1 + uniforms.uWork.value * .5);
    uniforms.uWork.value += (working - uniforms.uWork.value) * ease;
    weights.forEach((w, i) => { weights[i] = w + (target[i] - w) * ease; });
    uniforms.uShape.value.fromArray(weights);
    orb.rotation.y += dt * .28;
    orb.rotation.x = .32 + Math.sin(uniforms.uTime.value * .23) * .16;
    draw();
  };
  orb.rotation.set(.32, .5, 0);
  const run = () => {
    cancelAnimationFrame(frame);
    if (over || still || !prepared || held || !seen || document.hidden) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };
  const resize = () => {
    const side = canvas.clientWidth;
    if (!side) return;
    const ratio = pace.ratio(side, side);
    renderer.setPixelRatio(ratio);
    renderer.setSize(side, side, false);
    uniforms.uPixel.value = Math.max(side, 330) * ratio;
  };
  let prepared = false;
  const size = new ResizeObserver(() => { resize(); if (prepared) draw(); });
  void renderer.compileAsync(scene, camera).then(() => { if (!over) { prepared = true; draw(); run(); } });
  const sight = new IntersectionObserver((all) => { seen = all[all.length - 1].isIntersecting; run(); });
  size.observe(canvas); sight.observe(canvas);
  document.addEventListener("visibilitychange", run);

  return {
    say(turn: number) { target.fill(0); target[turn % SHAPES] = 1; working = 1; },
    rest() { working = 0; },
    /** Stops the drawing while something else covers the orb. */
    hold(on: boolean) { held = on; run(); },
    stop() {
      over = true;
      cancelAnimationFrame(frame);
      size.disconnect(); sight.disconnect();
      document.removeEventListener("visibilitychange", run);
      for (const o of [core, points]) { o.geometry.dispose(); o.material.dispose(); }
      renderer.dispose();
    },
  };
}
