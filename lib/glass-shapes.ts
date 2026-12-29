import { canDraw, keepPace, renderLevel, tuned } from "./render-quality";
import * as THREE from "three";
import { glassStage, type GlassStage } from "@/lib/glass-stage";
import { gallery, glassSculpture, plinth, type GlassShape } from "./glass-sculpture";
import type { SectorShape } from "./sector-model";
import { createSectorObjects } from "./sector-objects";
export type { GlassShape } from "./glass-sculpture";
export type GlassItem = { shape: GlassShape | SectorShape; slot: HTMLElement; link: HTMLElement };

/**
 * Draws the objects of one section in the measured slots: turning ones in black and gold on plinths for the services (their room is drawn behind the page,
 * lib/tunnel.ts), black and gold ones (lib/sector-objects.ts) for the sectors. They come forward when their link is hovered or focused.
 * Only draws while on screen. Returns the clean-up; throws if WebGL is unavailable.
 */
export function startGlassShapes(kind: keyof typeof glassStage, canvas: HTMLCanvasElement, items: GlassItem[], still: boolean, onReady: (ok: boolean) => void) {
  if (!canDraw()) throw new Error("No graphics card to draw with");
  const level = renderLevel(), pace = keepPace(() => measure());
  const renderer = tuned(new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }));
  const scene = new THREE.Scene();
  // the sectors take turns in one place: only one of them is drawn at a time
  const turns = kind === "sectors" && !still;
  const objects = kind === "sectors" ? createSectorObjects(renderer, turns && level > 0) : null;
  if (objects) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = turns && level > 0;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    scene.add(objects.lights);
  }

  // one unit is one CSS pixel at the depth of the blocks
  const DISTANCE = turns ? 1000 : 2200;
  const camera = new THREE.PerspectiveCamera(30, 1, 100, 4000);
  camera.position.z = DISTANCE;

  const trash: { dispose: () => void }[] = objects ? [objects] : [];
  // the sectors come one after the other (components/sections/sectors-section.tsx)
  const shown = items.map(() => still ? 1 : 0);
  const cleanups: (() => void)[] = [];
  let gone = false, raf = 0, onScreen = false, last = 0;

  const blocks = items.map((item, i) => {
    const stuff = objects ? null : gallery();
    // building all the sectors takes a moment: they follow one by one, below
    const piece = stuff ? glassSculpture(item.shape as GlassShape, stuff) : null, model = piece?.model ?? new THREE.Group();
    const glow = new THREE.SpriteMaterial({ transparent: true, depthWrite: false });
    if (stuff && item.shape === "chip") {
      const light = document.createElement("canvas");
      light.width = light.height = 128;
      const ctx = light.getContext("2d")!, gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      [[0, "#fffbe4"], [.2, "#ffe07ad0"], [.5, "#ffc24a48"], [1, "#ffb63a00"]].forEach(([at, color]) => gradient.addColorStop(at as number, color as string));
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 128);
      glow.map = new THREE.CanvasTexture(light);
      trash.push(glow.map);
      const halo = new THREE.Sprite(glow);
      halo.scale.setScalar(.26);
      halo.position.y = .055;
      halo.renderOrder = 3;
      model.add(halo);
    }
    trash.push(glow);
    if (stuff) trash.push(stuff);
    const block = new THREE.Group();
    block.add(model);
    if (stuff) block.add(plinth(item.shape as GlassShape, stuff));
    block.traverse(part => { if (part instanceof THREE.Mesh) trash.push(part.geometry); });
    scene.add(block);
    const state = { block, model, piece, item, stuff, glow, turned: 0, shown: -1, x: 0, y: 0, size: 1, hover: 0, active: false, rx: 0, ry: 0, phase: i * 2.1 };
    const on = () => { state.active = true; ask(); }, off = () => { state.active = false; ask(); };
    const events: [string, () => void][] = [["pointerenter", on], ["pointerleave", off], ["focus", on], ["blur", off]];
    events.forEach(([name, fn]) => item.link.addEventListener(name, fn));
    cleanups.push(() => events.forEach(([name, fn]) => item.link.removeEventListener(name, fn)));
    return state;
  });

  let stage: GlassStage | null = null;
  const pointer = { x: NaN, y: NaN };
  let empty = false;
  const draw = (now: number) => {
    raf = 0;
    if (!still && !pace.frame(now)) { if (onScreen) ask(); return; }
    const dt = Math.min(0.05, (now - last) / 1000), t = now / 1000;
    last = now;
    const box = still ? null : canvas.getBoundingClientRect();
    const near = stage?.near ?? 1, level = stage?.level ?? height / 2;
    for (const b of blocks) {
      let rx = 0, ry = 0; // the resting pose shows the thickness of the glass
      if (box && objects) {
        rx += Math.sin(t * 0.7 + b.phase) * 0.05; ry = Math.sin(t * 0.5 + b.phase) * .24;
        if (!Number.isNaN(pointer.x)) {
          const close = (v: number) => Math.max(-1, Math.min(1, v / 420));
          const dx = close(pointer.x - box.left - b.x), dy = close(pointer.y - box.top - b.y), pull = b.active ? 1 : 0.45;
          ry += (dx * 0.18 - ry * 0.6) * pull; rx += (dy * 0.12 - rx * 0.6) * pull;
        }
      }
      const ease = still ? 1 : 1 - Math.exp(-dt * 6);
      b.rx += (rx - b.rx) * ease; b.ry += (ry - b.ry) * ease;
      b.hover += ((b.active ? 1 : 0) - b.hover) * ease;
      b.block.rotation.set(b.rx, b.ry, 0);
      b.block.scale.setScalar(b.size * (1 + b.hover * (objects ? 0.07 : 0.035)) * (turns ? .88 + .12 * shown[blocks.indexOf(b)] : 1));
      const bob = objects && box ? Math.sin(t * 0.9 + b.phase) * 3 : 0;
      b.block.position.set(b.x - width / 2, height / 2 - b.y + bob, 0);
      if (b.piece) {
        // all of the room comes nearer around the point its lines run to
        b.block.scale.multiplyScalar(near);
        b.block.position.set(b.block.position.x * near, height / 2 - (level + (b.y - level) * near), 0);
        if (box) b.piece.turn(b.turned += dt * (1 + b.hover * 1.6));
      }
      const to = Math.round(shown[blocks.indexOf(b)] * 200) / 200;
      if (to !== b.shown) {
        b.shown = b.glow.opacity = to;
        if (b.stuff) b.stuff.reveal.value = to;
        b.block.visible = to > 0;
        if (turns && to > 0) canvas.style.opacity = String(to);
        b.item.link.style.setProperty("--shown", String(to));
      }
      if (turns && b.block.visible) objects!.aim(b.block.position.x, b.block.position.y, b.size);
    }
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
      b.size = objects ? slot.height * (turns ? .93 : .86) : slot.width;
    }
    ask();
  };
  const sizes = new ResizeObserver(measure);
  sizes.observe(canvas);
  const seen = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; if (onScreen) ask(); });
  seen.observe(canvas);
  const move = (e: PointerEvent) => { if (e.pointerType === "mouse") { pointer.x = e.clientX; pointer.y = e.clientY; } };
  window.addEventListener("pointermove", move, { passive: true });
  const leave = () => { if (stage && glassStage[kind] === stage) glassStage[kind] = null; };
  const lost = () => { leave(); onReady(false); };
  canvas.addEventListener("webglcontextlost", lost);

  // one object at a time, so that scrolling goes on; each is drawn once unseen, so that nothing halts when its turn comes
  const built = !objects ? Promise.resolve() : blocks.reduce((before, b) => before.then(async () => {
    await new Promise((next) => setTimeout(next, 30));
    if (gone) return;
    b.model.add(objects.build(b.item.shape as SectorShape));
    b.model.traverse((part) => { if (part instanceof THREE.Mesh) trash.push(part.geometry); });
    await renderer.compileAsync(b.block, camera, scene);
    if (gone || !turns) return;
    const i = blocks.indexOf(b);
    measure();
    shown[i] = 1; draw(performance.now()); renderer.getContext().flush(); shown[i] = 0; draw(performance.now());
    canvas.style.opacity = "";
  }), Promise.resolve());
  built.then(() => gone ? undefined : renderer.compileAsync(scene, camera)).then(() => {
    if (gone) return;
    measure();
    draw(performance.now());
    onReady(true);
    if (!still) glassStage[kind] = stage = { windows: blocks, shown, near: 1, level: height / 2 };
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
