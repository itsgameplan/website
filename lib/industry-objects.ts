import { canDraw, keepPace, renderLevel, tuned } from "./render-quality";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Industry } from "@/i18n/service-pages";
import { sectorModel } from "./sector-model";

/**
 * The five objects of "The world is adopting AI" on /software, drawn as if by the old computer's screen: one blue phosphor,
 * brighter where the light falls, in scan lines. One canvas covers the row; each object is drawn over its own slot.
 */
/** The camera's distance, and how much height it sees there. */
const AWAY = 3.63, VIEW = 1.54;
type Slot = { shape: Industry; slot: HTMLElement };
const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

function monitorScreen() {
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 384;
  const c = canvas.getContext("2d")!, texture = new THREE.CanvasTexture(canvas);
  // one heartbeat, a pulse wave and a breath, each a height for a moment between 0 and 1
  const bump = (x: number, at: number, w: number) => Math.exp(-(((x - at) / w) ** 2));
  const waves = [
    (x: number) => .12 * bump(x, .2, .04) - .16 * bump(x, .31, .012) + bump(x, .34, .014) - .28 * bump(x, .37, .014) + .22 * bump(x, .55, .05),
    (x: number) => .8 * bump(x, .3, .1) + .35 * bump(x, .52, .1),
    (x: number) => .4 + .4 * Math.sin(x * Math.PI * 2),
  ];
  return {
    texture,
    draw(time: number) {
      c.fillStyle = "#0c0c0c"; c.fillRect(0, 0, 512, 384);
      const sweep = (time * .22) % 1;
      waves.forEach((wave, i) => {
        const base = 112 + i * 112, beats = i === 2 ? 1.5 : 3;
        c.lineWidth = 6; c.lineJoin = "round"; c.strokeStyle = "#fff";
        c.beginPath();
        for (let x = 0; x <= 340; x += 3) {
          const u = x / 340, gap = (u - sweep + 1) % 1 < .07;
          const y = base - 74 * wave((u * beats) % 1);
          if (gap) c.moveTo(x + 18, y); else c.lineTo(x + 18, y);
        }
        c.stroke();
        c.fillStyle = "#ddd"; c.font = "700 66px monospace"; c.textAlign = "right"; c.fillText(["72", "98", "16"][i], 496, base);
      });
      texture.needsUpdate = true;
    },
  };
}

function build(shape: Industry, group: THREE.Group, body: THREE.Material, bright: THREE.Material, dark: THREE.Material, glow: THREE.Material) {
  const add = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, material = body, parent: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, r = .015) => new RoundedBoxGeometry(w, h, d, 3, r);
  if (shape === "education") {
    // width, thickness, depth, turn: a pile nobody has straightened
    let y = -.44;
    for (const [w, h, d, turn, shade] of [[.98, .15, .68, .1, 0], [.9, .1, .64, -.12, 1], [.94, .13, .62, .2, 0], [.78, .08, .58, -.3, 1], [.86, .14, .6, .05, 0], [.74, .12, .54, -.2, 1]] as const) {
      const book = new THREE.Group(), cover = shade ? body : dark;
      book.position.y = y + h / 2; book.rotation.y = turn;
      group.add(book);
      add(box(w, .018, d, .006), 0, h / 2 - .009, 0, cover, book);
      add(box(w, .018, d, .006), 0, -h / 2 + .009, 0, cover, book);
      add(box(.022, h, d, .008), -w / 2 + .011, 0, 0, cover, book); // the spine
      add(new THREE.BoxGeometry(w - .05, h - .036, d - .05), .004, 0, 0, bright, book);
      for (const z of [-.2, .2]) add(new THREE.BoxGeometry(.006, h * .9, .02), -w / 2 - .002, 0, z, bright, book);
      y += h + .004;
    }
    group.rotation.y = -.5;
  } else if (shape === "finance") {
    const coin = new THREE.CylinderGeometry(.2, .2, .052, 48), rim = new THREE.TorusGeometry(.176, .01, 8, 48).rotateX(Math.PI / 2);
    [[-.42, .16, 4], [.02, -.04, 9], [.42, .14, 14]].forEach(([x, z, count], s) => {
      for (let i = 0; i < count; i++) {
        const wobble = Math.sin(i * 12.9 + s * 4) * .012, y = -.44 + i * .061;
        add(coin, x + wobble, y, z - wobble, i % 2 ? body : bright);
        if (i === count - 1) add(rim, x + wobble, y + .026, z - wobble, bright);
      }
    });
  } else if (shape === "healthcare") {
    add(box(1.06, .84, .3, .05), 0, .04, 0);
    add(box(.94, .66, .04, .03), 0, .09, .145, dark);
    add(new THREE.PlaneGeometry(.86, .6), 0, .09, .1665, glow);
    for (let i = 0; i < 5; i++) add(new THREE.CylinderGeometry(.018, .018, .03, 16).rotateX(Math.PI / 2), -.32 + i * .09, -.31, .155, bright);
    add(new THREE.CylinderGeometry(.048, .048, .05, 32).rotateX(Math.PI / 2), .38, -.31, .16, bright);
    add(box(.09, .5, .2, .02), -.57, .02, -.02, dark);
    add(new THREE.TorusGeometry(.2, .026, 12, 32, Math.PI), 0, .46, 0);
    add(box(.7, .06, .4, .02), 0, -.42, 0, dark);
    group.rotation.y = -.32;
  } else {
    sectorModel(group, shape === "legal" ? "scales" : "robot", body, shape === "legal" ? body : bright);
    group.rotation.x = 0;
  }
}

export function startIndustryObjects(canvas: HTMLCanvasElement, slots: Slot[], still: boolean) {
  if (!canDraw()) throw new Error("No graphics card to draw with");
  const pace = keepPace(() => resize());
  const renderer = tuned(new THREE.WebGLRenderer({ canvas, alpha: true, antialias: renderLevel() > 0 }));
  renderer.setClearColor(0, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const camera = new THREE.PerspectiveCamera(24, 1, .5, 12);
  camera.position.set(0, .72, 3.55);
  camera.lookAt(0, -.02, 0);
  const screen = monitorScreen();
  screen.draw(.8);

  const items = slots.map(({ shape, slot }, i) => {
    const uniforms = { uShown: { value: still ? 1 : 0 }, uLine: { value: 3 }, uTop: { value: 0 }, uTall: { value: 1 }, uTime: { value: 0 } };
    // lit like any surface, then the brightness alone goes through the phosphor
    const phosphor = <T extends THREE.Material>(m: T) => {
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, uniforms);
        s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uShown, uLine, uTop, uTall, uTime;")
          .replace("#include <opaque_fragment>", `
            float down = (uTop - gl_FragCoord.y) / uTall; // 0 at the top of the slot, 1 at the bottom
            if (down > uShown * 1.1) discard;
            float lum = dot(outgoingLight, vec3(.3, .5, .2));
            lum = 2.1 * lum / (1. + .9 * lum);
            vec3 tone = mix(vec3(.015, .09, .18), vec3(.20, .56, .86), smoothstep(.0, .48, lum));
            tone = mix(tone, vec3(.80, .95, 1.), smoothstep(.42, 1.15, lum));
            tone *= .80 + .20 * sin(gl_FragCoord.y * 6.2832 / uLine);
            tone += vec3(.55, .85, 1.) * smoothstep(.05, 0., abs(down - uShown * 1.1)) * step(uShown, .999);
            outgoingLight = tone;
            #include <opaque_fragment>`)
          .replace("#include <colorspace_fragment>", "");
      };
      return m;
    };
    const body = phosphor(new THREE.MeshStandardMaterial({ color: 0x9aa4ac, roughness: .5 }));
    const bright = phosphor(new THREE.MeshStandardMaterial({ color: 0xeef3f6, roughness: .42 }));
    const dark = phosphor(new THREE.MeshStandardMaterial({ color: 0x39434c, roughness: .45 }));
    const glow = phosphor(new THREE.MeshBasicMaterial({ map: screen.texture }));
    const scene = new THREE.Scene(), turn = new THREE.Group(), model = new THREE.Group();
    build(shape, model, body, bright, dark, glow);
    model.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    // every object the same size to the eye, whatever its own measurements, and turning about its middle
    const bounds = new THREE.Box3().setFromObject(model), size = bounds.getSize(new THREE.Vector3()), middle = bounds.getCenter(new THREE.Vector3());
    const scale = 1.12 / Math.max(size.x, size.y * 1.05, size.z);
    turn.scale.setScalar(scale);
    model.position.sub(middle);
    turn.add(model);
    // how far it reaches from the axis it turns about, and how tall it is: what a card has to have room for
    let reach = 0;
    const p = new THREE.Vector3();
    turn.updateMatrixWorld(true);
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const at = o.geometry.getAttribute("position");
      for (let k = 0; k < at.count; k++) { p.fromBufferAttribute(at, k).applyMatrix4(o.matrixWorld); reach = Math.max(reach, Math.hypot(p.x, p.z)); }
    });
    const tall = size.y * scale;
    const key = new THREE.DirectionalLight(0xffffff, 3.1), edge = new THREE.DirectionalLight(0xffffff, 1.7);
    key.position.set(-1.4, 2.6, 2.2); edge.position.set(2.2, .8, -1.6);
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512); key.shadow.radius = 3; key.shadow.normalBias = .02;
    Object.assign(key.shadow.camera, { left: -1, right: 1, top: 1, bottom: -1, near: .5, far: 6 });
    scene.add(turn, key, edge, new THREE.HemisphereLight(0xffffff, 0x445566, .55));
    return { slot, scene, turn, uniforms, i, reach, tall, lean: 0, over: false };
  });

  let ratio = 1, frame = 0, seen = false, over = false, on = still ? 1e3 : -1, last = 0;
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    ratio = pace.ratio(w, h);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
  };
  const draw = (time: number, dt: number) => {
    const frameBox = canvas.getBoundingClientRect(), columns = innerWidth > 860; // as in gameplan.css
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    if (on >= 0 && !still) screen.draw(time);
    for (const it of items) {
      const r = it.slot.getBoundingClientRect(), y = frameBox.bottom - r.bottom;
      if (on < 0 || !r.width || r.bottom < 0 || r.top > innerHeight) continue;
      const u = it.uniforms;
      u.uShown.value = still ? 1 : smooth((on - .35 - it.i * .14) / 1.1);
      if (!u.uShown.value) continue;
      u.uLine.value = 3 * ratio; u.uTop.value = (y + r.height) * ratio; u.uTall.value = r.height * ratio;
      it.lean += ((it.over ? .75 : 0) - it.lean) * Math.min(1, dt * 4);
      it.turn.rotation.y = (still ? .12 : Math.sin(time * .5 + it.i * 1.1) * .32) + it.lean;
      camera.aspect = r.width / r.height;
      // in columns the view steps back until the whole object fits, whichever way it is turned; the small rows on phones are filled
      const view = columns ? Math.max(VIEW, it.tall * 1.5, (it.reach * 2 * 1.42) / camera.aspect) : VIEW;
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(view / 2 / AWAY));
      camera.updateProjectionMatrix();
      renderer.setViewport(r.left - frameBox.left, y, r.width, r.height);
      renderer.setScissor(r.left - frameBox.left, y, r.width, r.height);
      renderer.render(it.scene, camera);
    }
  };
  const tick = (ms: number) => {
    frame = requestAnimationFrame(tick);
    if (!pace.frame(ms)) return;
    const dt = Math.min(.05, Math.max(0, ms - last) / 1000); // the first frame can be stamped before `run`
    last = ms;
    if (on >= 0) on += dt;
    draw(ms / 1000, dt);
  };
  const run = () => {
    cancelAnimationFrame(frame);
    if (over || still || on < 0 || !seen || document.hidden) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };
  const size = new ResizeObserver(() => { resize(); draw(0, 0); });
  const sight = new IntersectionObserver((all) => { seen = all[all.length - 1].isIntersecting; run(); if (still && seen) draw(0, 0); });
  const hovers = items.map((it) => {
    const card = it.slot.parentElement!, enter = () => { it.over = true; }, leave = () => { it.over = false; };
    card.addEventListener("pointerenter", enter); card.addEventListener("pointerleave", leave);
    return () => { card.removeEventListener("pointerenter", enter); card.removeEventListener("pointerleave", leave); };
  });
  // on the graphics card before anybody gets here
  for (const it of items) void renderer.compileAsync(it.scene, camera);
  size.observe(canvas); sight.observe(canvas);
  document.addEventListener("visibilitychange", run);

  return {
    show() { if (on < 0) { on = 0; run(); } },
    stop() {
      over = true;
      cancelAnimationFrame(frame);
      size.disconnect(); sight.disconnect();
      document.removeEventListener("visibilitychange", run);
      hovers.forEach((off) => off());
      for (const it of items) it.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
        if (o instanceof THREE.DirectionalLight) o.dispose();
      });
      screen.texture.dispose();
      renderer.dispose();
    },
  };
}
