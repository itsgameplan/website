import { canDraw, keepPace, renderLevel, tuned } from "./render-quality";
import * as THREE from "three";
import { glassStage, type GlassStage } from "@/lib/glass-stage";
import { MeshSurfaceSampler } from "three/examples/jsm/math/MeshSurfaceSampler.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { glassSculpture, type GlassShape } from "./glass-sculpture";
export type { GlassShape } from "./glass-sculpture";
export type GlassItem = { shape: GlassShape; slot: HTMLElement; link: HTMLElement };

/** Bake each sculpture's resting pose into the particle targets. */
function surfaceSampler(model: THREE.Group) {
  model.updateMatrixWorld(true);
  const surfaces: THREE.BufferGeometry[] = [];
  model.traverse(part => {
    if (!(part instanceof THREE.Mesh)) return;
    const surface = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    for (const key of Object.keys(surface.attributes)) if (key !== "position") surface.deleteAttribute(key);
    surfaces.push(surface.applyMatrix4(part.matrixWorld));
  });
  const merged = mergeGeometries(surfaces)!;
  const sampler = new MeshSurfaceSampler(new THREE.Mesh(merged)).build();
  surfaces.forEach(surface => surface.dispose());
  return sampler;
}

/** Analytic studio reflections keep the page visible through the clear faces. */
function crystal() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { reveal: { value: 1 } },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vEye;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.);
        vNormal = normalMatrix * normal;
        vEye = -view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 vEye;
      uniform float reveal;
      float strip(float d, float width) {
        return exp(-abs(d) / width);
      }
      void main() {
        vec3 eye = normalize(vEye);
        vec3 n = normalize(vNormal);
        vec3 r = reflect(-eye, n);
        r.y += .18 * sin(9. * eye.x + 5. * eye.y);
        float edge = pow(max(0., 1. - abs(dot(n, eye))), 3.);
        float key = r.x + .32*r.y + .62;
        float fill = r.y - .16*r.x + .38;
        float white = strip(key,.085) + .6*strip(fill,.055) + .16*strip(r.y-.75,.09);
        float amber = strip(r.x - .7 + .18*r.y,.065) + strip(r.y+.86,.045);
        float shine = .025 + 1.35*edge + .82*white + .52*amber;
        shine *= 1. - .75 * smoothstep(.80, .91, abs(n.y));
        vec3 tint = mix(vec3(.94,.96,1.), vec3(1.,.79,.54), smoothstep(.12,.72,amber));
        gl_FragColor = vec4(tint, min(1.,shine) * reveal * (gl_FrontFacing ? 1. : .32));
      }`,
  });
}

/**
 * Draws glass sculptures in the measured slots.
 * They float, lean towards the pointer and come forward when their link is hovered or focused.
 * Only draws while on screen. Returns the clean-up; throws if WebGL is unavailable.
 */
export function startGlassShapes(kind: keyof typeof glassStage, canvas: HTMLCanvasElement, items: GlassItem[], still: boolean, onReady: (ok: boolean) => void) {
  if (!canDraw()) throw new Error("No graphics card to draw with");
  const level = renderLevel(), pace = keepPace(() => measure());
  const renderer = tuned(new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }));
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xffffff, 2.2), rim = new THREE.DirectionalLight(0xffd9a0, 1.6);
  key.position.set(-0.6, 1, 0.9); rim.position.set(1, -0.5, 0.5);
  scene.add(key, rim);

  // one unit is one CSS pixel at the depth of the blocks
  const DISTANCE = 2200;
  const camera = new THREE.PerspectiveCamera(30, 1, 100, 4000);
  camera.position.z = DISTANCE;

  const trash: { dispose: () => void }[] = [];
  const shown = items.map(() => 1);
  const cleanups: (() => void)[] = [];
  let gone = false, raf = 0, onScreen = false, last = 0;

  const blocks = items.map((item, i) => {
    const clear = crystal();
    const gold = new THREE.MeshStandardMaterial({ color: 0xffbd62, emissive: 0xffab38, emissiveIntensity: 1.35, metalness: .7, roughness: .18, alphaHash: true });
    if (kind === "sectors") {
      gold.emissiveIntensity = .42;
      gold.metalness = .45;
    }
    const model = glassSculpture(item.shape, clear, gold);
    const glow = new THREE.SpriteMaterial({
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false,
    });
    if (item.shape === "chip" || item.shape === "rings") {
      const light = document.createElement("canvas");
      light.width = light.height = 128;
      const ctx = light.getContext("2d")!;
      const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      gradient.addColorStop(0, "#fff7df");
      gradient.addColorStop(.17, "#ffa838aa");
      gradient.addColorStop(.5, "#ff951e30");
      gradient.addColorStop(1, "#ff951e00");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 128);
      glow.map = new THREE.CanvasTexture(light);
      trash.push(glow.map);
      const halo = new THREE.Sprite(glow);
      halo.scale.setScalar(item.shape === "chip" ? .35 : .21);
      if (item.shape === "chip") halo.position.y = .05;
      model.add(halo);
    }
    trash.push(glow);
    const sampler = still ? null : surfaceSampler(model);
    trash.push(clear, gold);
    if (sampler) trash.push(sampler.geometry);
    model.traverse(part => { if (part instanceof THREE.Mesh) trash.push(part.geometry); });
    const block = new THREE.Group();
    block.add(model);
    scene.add(block);
    const state = { block, item, sampler, clear, gold, glow, shown: -1, x: 0, y: 0, size: 1, bob: 0, hover: 0, active: false, rx: 0, ry: 0, phase: i * 2.1 };
    const on = () => { state.active = true; ask(); }, off = () => { state.active = false; ask(); };
    const events: [string, () => void][] = [["pointerenter", on], ["pointerleave", off], ["focus", on], ["blur", off]];
    events.forEach(([name, fn]) => item.link.addEventListener(name, fn));
    cleanups.push(() => events.forEach(([name, fn]) => item.link.removeEventListener(name, fn)));
    return state;
  });

  const pointer = { x: NaN, y: NaN };
  let empty = false;
  const draw = (now: number) => {
    raf = 0;
    if (!still && !pace.frame(now)) { if (onScreen) ask(); return; }
    const dt = Math.min(0.05, (now - last) / 1000), t = now / 1000;
    last = now;
    const box = still ? null : canvas.getBoundingClientRect();
    for (const b of blocks) {
      let rx = 0, ry = 0; // the resting pose shows the thickness of the glass
      if (box) {
        rx += Math.sin(t * 0.7 + b.phase) * 0.05; ry = Math.sin(t * 0.5 + b.phase) * 0.13;
        if (!Number.isNaN(pointer.x)) {
          const near = (v: number) => Math.max(-1, Math.min(1, v / 420));
          const dx = near(pointer.x - box.left - b.x), dy = near(pointer.y - box.top - b.y), pull = b.active ? 1 : 0.45;
          ry += (dx * 0.18 - ry * 0.6) * pull; rx += (dy * 0.12 - rx * 0.6) * pull;
        }
      }
      const ease = still ? 1 : 1 - Math.exp(-dt * 6);
      b.rx += (rx - b.rx) * ease; b.ry += (ry - b.ry) * ease;
      b.hover += ((b.active ? 1 : 0) - b.hover) * ease;
      b.block.rotation.set(b.rx, b.ry, 0);
      b.block.scale.setScalar(b.size * (1 + b.hover * 0.07));
      b.bob = box ? Math.sin(t * 0.9 + b.phase) * (kind === "sectors" ? 3 : 7) : 0;
      b.block.position.set(b.x - width / 2, height / 2 - b.y + b.bob, 0);
      const to = Math.round(shown[blocks.indexOf(b)] * 200) / 200;
      if (to !== b.shown) {
        b.shown = b.clear.uniforms.reveal.value = b.glow.opacity = b.gold.opacity = to;
        b.block.visible = to > 0;
        b.item.link.style.setProperty("--shown", String(to));
      }
    }
    // nothing to draw while all the windows are still particles
    const none = blocks.every((b) => !b.block.visible);
    if (!none || !empty) renderer.render(scene, camera);
    empty = none;
    if (!still && onScreen) ask();
  };
  const ask = () => { if (!gone) raf ||= requestAnimationFrame(draw); };

  let width = 1, height = 1;
  const measure = () => {
    const box = canvas.getBoundingClientRect();
    width = canvas.clientWidth; height = canvas.clientHeight;
    // the thin edges of the glass need a little more than the page's own pixels where the machine allows it
    renderer.setPixelRatio(level === 2 ? Math.max(1.5, pace.ratio(width, height)) : pace.ratio(width, height));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = (2 * Math.atan(height / 2 / DISTANCE) * 180) / Math.PI;
    camera.updateProjectionMatrix();
    for (const b of blocks) {
      const slot = b.item.slot.getBoundingClientRect();
      b.x = slot.left - box.left + slot.width / 2;
      b.y = slot.top - box.top + slot.height / 2;
      b.size = kind === "sectors" ? slot.height * .91 : slot.width;
    }
    ask();
  };
  const sizes = new ResizeObserver(measure);
  sizes.observe(canvas);
  const seen = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; if (onScreen) ask(); });
  seen.observe(canvas);
  const move = (e: PointerEvent) => { if (e.pointerType === "mouse") { pointer.x = e.clientX; pointer.y = e.clientY; } };
  window.addEventListener("pointermove", move, { passive: true });
  let stage: GlassStage | null = null;
  const leave = () => { if (stage && glassStage[kind] === stage) glassStage[kind] = null; };
  const lost = () => { leave(); onReady(false); };
  canvas.addEventListener("webglcontextlost", lost);

  renderer.compileAsync(scene, camera).then(() => {
    if (gone) return;
    measure();
    draw(performance.now());
    onReady(true);
    if (!still) glassStage[kind] = stage = { canvas, windows: blocks, shown, scatter(from) {
      const at = new Float32Array(from.length / 3 * 4), point = new THREE.Vector3();
      const order = blocks.map((_, i) => i).sort((a,b) => blocks[a].x - blocks[b].x);
      for (let i = 0; i < from.length / 3; i++) {
        const side = Math.random() < .25 ? Math.random() : from[i * 3] / 8.8 + .5;
        const index = kind === "sectors" ? i % blocks.length : order[THREE.MathUtils.clamp(Math.floor(side * order.length), 0, order.length - 1)];
        blocks[index].sampler!.sample(point);
        const color = Math.random() < .22 ? (127 << 14) + (95 << 7) + 53 : (99 << 14) + (82 << 7) + 116;
        at.set([point.x, point.y, point.z, (index << 21) + color], i * 4);
      }
      return at;
    } };
  }).catch(() => { if (!gone) onReady(false); });

  return () => {
    gone = true;
    leave();
    cancelAnimationFrame(raf);
    sizes.disconnect(); seen.disconnect();
    window.removeEventListener("pointermove", move);
    canvas.removeEventListener("webglcontextlost", lost);
    cleanups.forEach((fn) => fn());
    trash.forEach((x) => x.dispose());
    renderer.dispose();
  };
}
