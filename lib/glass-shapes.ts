import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type GlassShape = "square" | "triangle" | "circle";
/** A picture, and the part of it the window looks at: `unit` picture pixels per window width, around `focus`. */
export type GlassView = { src: string; width: number; height: number; unit: number; focus: [number, number] };
export type GlassItem = { shape: GlassShape; view: GlassView; slot: HTMLElement; link: HTMLElement };

/** How far the rounded glass edge reaches past the outline, and the thickness of the block (its width is 1). */
const BEVEL = 0.05, DEPTH = 0.14;
/** How far behind the glass the picture hangs (in window widths): more makes it slide more as the glass turns. */
const BEHIND = 0.32;

/** The outline of a block 1 wide, centred on its middle; `inset` pulls it in on every side. */
function outline(kind: GlassShape, inset: number) {
  const s = new THREE.Shape();
  if (kind === "circle") return s.absarc(0, 0, 0.5 - inset, 0, Math.PI * 2);
  const corners = kind === "square"
    ? [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, y]) => new THREE.Vector2(x * (1 - 2 * inset), y * (1 - 2 * inset)))
    : [-150, -30, 90].map((deg) => new THREE.Vector2(0.62 - 2 * inset, 0).rotateAround(new THREE.Vector2(), (deg * Math.PI) / 180));
  const round = kind === "square" ? 0.12 : 0.16;
  corners.forEach((c, i) => {
    const before = corners.at(i - 1)!, after = corners[(i + 1) % corners.length];
    const from = c.clone().add(before.clone().sub(c).setLength(round)), to = c.clone().add(after.clone().sub(c).setLength(round));
    if (i) s.lineTo(from.x, from.y); else s.moveTo(from.x, from.y);
    s.quadraticCurveTo(c.x, c.y, to.x, to.y);
  });
  s.closePath();
  return s;
}

/** What is seen through the window: every point looks past the glass to a picture hanging behind it, dimmer towards the frame. */
const portal = (view: GlassView) => new THREE.ShaderMaterial({
  uniforms: {
    uMap: { value: null }, uBehind: { value: BEHIND },
    uFocus: { value: new THREE.Vector2(view.focus[0] / view.width, 1 - view.focus[1] / view.height) },
    uSpan: { value: new THREE.Vector2(view.unit / view.width, view.unit / view.height) },
  },
  vertexShader: `
    varying vec3 vAt; varying vec3 vLook;
    void main() {
      vAt = position;
      vLook = position - (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D uMap; uniform float uBehind; uniform vec2 uFocus; uniform vec2 uSpan;
    varying vec3 vAt; varying vec3 vLook;
    void main() {
      vec2 hit = vAt.xy + vLook.xy / max(0.2, -vLook.z) * uBehind;
      gl_FragColor = vec4(texture2D(uMap, uFocus + hit * uSpan).rgb, 1.0);
      #include <colorspace_fragment>
    }`,
});

/** A dark room with three long lamps: they show as clean streaks on the glass, and nothing else hazes it. */
function lamps() {
  const room = new THREE.Scene(), panel = new THREE.PlaneGeometry(1, 1);
  for (const [x, y, z, w, h, power] of [[-3, 3.4, 3, 1.1, 5, 9], [4, 1.5, 2.5, 0.5, 6, 7], [0, -4, 2, 6, 0.5, 4]]) {
    const lamp = new THREE.Mesh(panel, new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power), side: THREE.DoubleSide }));
    lamp.position.set(x, y, z); lamp.scale.set(w, h, 1); lamp.lookAt(0, 0, 0);
    room.add(lamp);
  }
  return room;
}

/**
 * Draws clear glass blocks, each a window onto a picture hanging behind it, one over each `slot`, on a transparent canvas behind the links.
 * They float, lean towards the pointer and come forward when their link is hovered or focused.
 * Only draws while on screen. Returns the clean-up; throws if WebGL is unavailable.
 */
export function startGlassShapes(canvas: HTMLCanvasElement, items: GlassItem[], still: boolean, onReady: (ok: boolean) => void) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.transmissionResolutionScale = 1.5; // keeps the pictures sharp through the glass
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(lamps(), 0.01);
  scene.environment = env.texture;
  const key = new THREE.DirectionalLight(0xffffff, 2.2), rim = new THREE.DirectionalLight(0xffd9a0, 1.6);
  key.position.set(-0.6, 1, 0.9); rim.position.set(1, -0.5, 0.5);
  scene.add(key, rim);

  // one unit is one CSS pixel at the depth of the blocks
  const DISTANCE = 2200;
  const camera = new THREE.PerspectiveCamera(30, 1, 100, 4000);
  camera.position.z = DISTANCE;

  const glass = new THREE.MeshPhysicalMaterial({
    transmission: 1, thickness: 0.1, ior: 1.5, roughness: 0, metalness: 0, dispersion: 3,
    clearcoat: 1, clearcoatRoughness: 0.03,
  });
  const night = new THREE.MeshBasicMaterial({ color: 0x07060d });
  const trash: { dispose: () => void }[] = [glass, night, env, pmrem];
  const loader = new THREE.TextureLoader();
  const cleanups: (() => void)[] = [];
  let gone = false, raf = 0, onScreen = false, last = 0;

  const blocks = items.map((item, i) => {
    const body = toCreasedNormals(new THREE.ExtrudeGeometry(outline(item.shape, BEVEL), {
      depth: DEPTH - 0.1, bevelThickness: 0.05, bevelSize: BEVEL, bevelSegments: 10, curveSegments: 40,
    }).translate(0, 0, 0.05 - DEPTH / 2), 0.6);
    // the window ends inside the block, so its rim is clear glass over the dark, bending the picture at the edge
    const face = new THREE.ShapeGeometry(outline(item.shape, BEVEL * 1.05), 40);
    const picture = portal(item.view);
    trash.push(body, face, picture);
    const plate = new THREE.Mesh(face, picture);
    plate.position.z = -DEPTH * 0.42;
    const back = new THREE.ShapeGeometry(outline(item.shape, BEVEL * 0.55), 40);
    trash.push(back);
    const dark = new THREE.Mesh(back, night);
    dark.position.z = -DEPTH * 0.45;
    const block = new THREE.Group();
    block.add(new THREE.Mesh(body, glass), plate, dark);
    scene.add(block);
    const state = { block, item, picture, x: 0, y: 0, size: 1, hover: 0, active: false, rx: 0, ry: 0, phase: i * 2.1 };
    const on = () => { state.active = true; ask(); }, off = () => { state.active = false; ask(); };
    const events: [string, () => void][] = [["pointerenter", on], ["pointerleave", off], ["focus", on], ["blur", off]];
    events.forEach(([name, fn]) => item.link.addEventListener(name, fn));
    cleanups.push(() => events.forEach(([name, fn]) => item.link.removeEventListener(name, fn)));
    return state;
  });

  const pointer = { x: NaN, y: NaN };
  const draw = (now: number) => {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000), t = now / 1000;
    last = now;
    const box = still ? null : canvas.getBoundingClientRect();
    for (const b of blocks) {
      let rx = 0.06, ry = -0.13; // the resting pose shows the thickness of the glass
      if (box) {
        rx += Math.sin(t * 0.7 + b.phase) * 0.05; ry = Math.sin(t * 0.5 + b.phase) * 0.13;
        if (!Number.isNaN(pointer.x)) {
          const near = (v: number) => Math.max(-1, Math.min(1, v / 420));
          const dx = near(pointer.x - box.left - b.x), dy = near(pointer.y - box.top - b.y), pull = b.active ? 1 : 0.45;
          ry += (dx * 0.42 - ry * 0.6) * pull; rx += (dy * 0.34 - rx * 0.6) * pull;
        }
      }
      const ease = still ? 1 : 1 - Math.exp(-dt * 6);
      b.rx += (rx - b.rx) * ease; b.ry += (ry - b.ry) * ease;
      b.hover += ((b.active ? 1 : 0) - b.hover) * ease;
      b.block.rotation.set(b.rx, b.ry, 0);
      b.block.scale.setScalar(b.size * (1 + b.hover * 0.07));
      b.block.position.set(b.x - width / 2, height / 2 - b.y + (box ? Math.sin(t * 0.9 + b.phase) * 7 : 0), 0);
    }
    renderer.render(scene, camera);
    if (!still && onScreen) ask();
  };
  const ask = () => { if (!gone) raf ||= requestAnimationFrame(draw); };

  let width = 1, height = 1;
  const measure = () => {
    const box = canvas.getBoundingClientRect();
    width = canvas.clientWidth; height = canvas.clientHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = (2 * Math.atan(height / 2 / DISTANCE) * 180) / Math.PI;
    camera.updateProjectionMatrix();
    for (const b of blocks) {
      const slot = b.item.slot.getBoundingClientRect();
      b.x = slot.left - box.left + slot.width / 2;
      b.y = slot.top - box.top + slot.height / 2 + (b.item.shape === "triangle" ? slot.height * 0.1 : 0); // its middle sits low
      b.size = slot.width * (b.item.shape === "square" ? 0.86 : b.item.shape === "circle" ? 0.96 : 1);
    }
    ask();
  };
  const sizes = new ResizeObserver(measure);
  sizes.observe(canvas);
  const seen = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; if (onScreen) ask(); });
  seen.observe(canvas);
  const move = (e: PointerEvent) => { if (e.pointerType === "mouse") { pointer.x = e.clientX; pointer.y = e.clientY; } };
  window.addEventListener("pointermove", move, { passive: true });
  const lost = () => onReady(false);
  canvas.addEventListener("webglcontextlost", lost);

  Promise.all(blocks.map(async (b) => {
    const map = await loader.loadAsync(b.item.view.src);
    trash.push(map);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    map.wrapS = map.wrapT = THREE.MirroredRepeatWrapping; // looking past the edge at a steep angle
    b.picture.uniforms.uMap.value = map;
  })).then(() => {
    if (gone) { trash.forEach((x) => x.dispose()); return; }
    measure();
    draw(performance.now());
    onReady(true);
  }, () => onReady(false));

  return () => {
    gone = true;
    cancelAnimationFrame(raf);
    sizes.disconnect(); seen.disconnect();
    window.removeEventListener("pointermove", move);
    canvas.removeEventListener("webglcontextlost", lost);
    cleanups.forEach((fn) => fn());
    trash.forEach((x) => x.dispose());
    renderer.dispose();
  };
}
