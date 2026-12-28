import { canDraw, keepPace, renderLevel, tuned } from "./render-quality";
import * as THREE from "three";
import { COLS, crtProgram, STILL } from "./crt-program";

/**
 * The opening of /software: an old desktop computer on a wet-black floor, in a dark room with one spotlight above it.
 * It starts black; `begin()` strikes the light, then the tube warms up and starts running code. `zoom(p)` flies the
 * camera from the room (0) to where the picture on the tube fills the window (1).
 */
const W = 2.4, H = 2.97, SCREEN_Y = 1.83;
/** Seconds after the light is struck. */
const TUBE_AT = 1.35, CODE_AT = 2.1;
/** From this width/height on, the title stands on both sides of the computer; below it, above it (same query in gameplan.css). */
const WIDE = 5 / 4;

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A lamp that catches on the second try: two short flashes, then it comes up. */
const lamp = (t: number) => t < 0 ? 0 : t < .07 ? .5 : t < .17 ? .04 : t < .24 ? .75 : t < .38 ? .1 : .3 + .7 * smooth(.38, 1.7, t);

function rounded<T extends THREE.Path>(path: T, x: number, y: number, w: number, h: number, r: number): T {
  const l = x - w / 2, b = y - h / 2, R = l + w, t = b + h;
  path.moveTo(l + r, b); path.lineTo(R - r, b); path.quadraticCurveTo(R, b, R, b + r); path.lineTo(R, t - r); path.quadraticCurveTo(R, t, R - r, t);
  path.lineTo(l + r, t); path.quadraticCurveTo(l, t, l, t - r); path.lineTo(l, b + r); path.quadraticCurveTo(l, b, l + r, b);
  return path;
}
/** A plate standing between two depths, its edges softened. */
function plate(shape: THREE.Shape, back: number, front: number, edge: number) {
  return new THREE.ExtrudeGeometry(shape, { depth: front - back - 2 * edge, bevelEnabled: true, bevelSize: edge, bevelOffset: -edge, bevelThickness: edge, bevelSegments: 4, curveSegments: 10 })
    .translate(0, 0, back + edge);
}
const G = "M276.11 97.98C264 97 250 97 238.64 98.18C209.12 101.41 183.11 111.37 161.21 127.83C127.63 153.07 106.67 190.72 101.24 235.56C100.2 248 100.2 262 101.02 274.58C103.25 296.22 110.48 319.56 120.51 337.44C144.72 380.64 185.77 407.59 236.81 413.81C250 415.2 264 415.2 277.78 413.8C302.01 410.86 326.34 401.94 345.46 388.99C361.06 378.42 377.16 361.48 387.5 344.77C401.15 322.7 409.4 295.88 411.05 268.22L411.67 238.33L255.09 238.02V290.42H334.12L333.88 292.1C332.43 301.98 330.94 306.92 327.23 314.19C317.62 332.96 298.43 345.53 273.78 349.19C265.86 350.37 249.34 350.36 242.6 349.17C202.34 342.08 173.8 306.24 171.82 260.27C170.7 234.16 178.8 209.32 194.64 190.29C206.42 176.15 223.01 166.49 242.06 162.68C249.43 161.2 266.48 161.21 274.49 162.7C294.78 166.45 311.3 176.55 323.17 192.43L327.39 197.81L391.72 167.38C392.25 166.92 385.08 156.15 380.35 150.31C355.68 119.84 319.74 101.79 276.11 97.98Z";

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext("2d")!;
  draw(c);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return { texture, redraw: () => { draw(c); texture.needsUpdate = true; } };
}

export function startCrtScene(canvas: HTMLCanvasElement, still: boolean, onLight: () => void, onFail?: () => void) {
  if (!canDraw()) throw new Error("No graphics card to draw with");
  const level = renderLevel(), pace = keepPace(() => resize(), onFail);
  const renderer = tuned(new THREE.WebGLRenderer({ canvas, antialias: level > 0, powerPreference: "high-performance" }));
  renderer.setClearColor(0x000000);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; // nothing that casts a shadow moves
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1, .5, 60);
  const trash: { dispose(): void }[] = [renderer];
  const keep = <T extends { dispose(): void }>(x: T) => { trash.push(x); return x; };

  /* ---- the computer ---- */
  const computer = new THREE.Group();
  scene.add(computer);
  const grain = keep(canvasTexture(256, 256, (c) => {
    const px = c.createImageData(256, 256);
    for (let i = 0; i < px.data.length; i += 4) { px.data[i] = px.data[i + 1] = px.data[i + 2] = 110 + Math.random() * 60; px.data[i + 3] = 255; }
    c.putImageData(px, 0, 0);
  }).texture);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.repeat.set(3, 3);
  const plastic = keep(new THREE.MeshStandardMaterial({ color: 0xa6b3bd, roughness: .55, bumpMap: grain, bumpScale: .35, dithering: true }));
  const dark = keep(new THREE.MeshStandardMaterial({ color: 0x07090b, roughness: .9 }));
  const bezel = keep(new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: .32 }));
  const part = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(keep(geometry), material);
    mesh.castShadow = mesh.receiveShadow = true;
    computer.add(mesh);
    return mesh;
  };
  const BASE = .13, mid = (H + BASE) / 2, tall = H - BASE;
  const body = (cut = 0) => {
    if (!cut) return rounded(new THREE.Shape(), 0, mid, W, tall, .09);
    // the hollow in the top that a hand goes into
    const s = new THREE.Shape(), r = .09, a = W / 2, g = .62;
    s.moveTo(-a + r, BASE); s.lineTo(a - r, BASE); s.quadraticCurveTo(a, BASE, a, BASE + r); s.lineTo(a, H - r); s.quadraticCurveTo(a, H, a - r, H);
    s.lineTo(g, H); s.lineTo(g - .05, H - cut); s.lineTo(-g + .05, H - cut); s.lineTo(-g, H);
    s.lineTo(-a + r, H); s.quadraticCurveTo(-a, H, -a, H - r); s.lineTo(-a, BASE + r); s.quadraticCurveTo(-a, BASE, -a + r, BASE);
    return s;
  };
  part(plate(body(), .28, .72, .012), plastic);
  part(plate(body(.3), -.42, .28, .012), plastic);
  part(plate(body(), -1.2, -.42, .03), plastic);
  // the foot, a little narrower than the case
  part(plate(rounded(new THREE.Shape(), 0, .075, W - .14, .15, .03), -1.1, 1.02, .015), plastic);
  // a raised rim round the front, and the face sunk into it
  const rim = rounded(new THREE.Shape(), 0, mid, W, tall, .09);
  rim.holes.push(rounded(new THREE.Path(), 0, mid, W - .15, tall - .15, .05));
  part(plate(rim, .72, 1.2, .035), plastic);
  const face = rounded(new THREE.Shape(), 0, mid, W - .1, tall - .1, .05);
  face.holes.push(rounded(new THREE.Path(), 0, SCREEN_Y, 1.98, 1.5, .13));
  // the disk slot: a long slit with a wider mouth for a thumb
  const slot = new THREE.Path(), sx = -.06, sy = .56;
  slot.moveTo(sx, sy - .022); slot.lineTo(sx + .66, sy - .022); slot.lineTo(sx + .7, sy - .085); slot.lineTo(sx + 1, sy - .085);
  slot.lineTo(sx + 1, sy + .085); slot.lineTo(sx + .7, sy + .085); slot.lineTo(sx + .66, sy + .022); slot.lineTo(sx, sy + .022);
  face.holes.push(slot);
  part(plate(face, .7, 1.14, .03), plastic);
  part(new THREE.BoxGeometry(1.02, .035, .3), dark).position.set(sx + .52, sy, 1.02);
  part(new THREE.BoxGeometry(.24, .05, .2), plastic).position.set(sx + .85, sy - .05, 1.01);
  part(new THREE.CylinderGeometry(.014, .014, .02, 12).rotateX(Math.PI / 2), dark).position.set(sx + 1.055, sy - .06, 1.135);
  // the maker's badge
  const badge = keep(canvasTexture(128, 128, (c) => {
    c.fillStyle = "#8f999f"; c.fillRect(0, 0, 128, 128);
    c.fillStyle = "#aab3b8"; c.fillRect(5, 5, 118, 118);
    c.translate(14, 14); c.scale(100 / 512, 100 / 512); c.fillStyle = "#39434a"; c.fill(new Path2D(G));
  }).texture);
  badge.colorSpace = THREE.SRGBColorSpace;
  part(new THREE.PlaneGeometry(.19, .19), keep(new THREE.MeshStandardMaterial({ map: badge, roughness: .45 }))).position.set(-.92, .42, 1.143);
  // the black surround of the tube
  const surround = rounded(new THREE.Shape(), 0, SCREEN_Y, 1.98, 1.5, .13);
  surround.holes.push(rounded(new THREE.Path(), 0, SCREEN_Y, 1.72, 1.24, .15));
  part(plate(surround, .72, .95, .06), bezel);

  /* ---- the tube ---- */
  const program = crtProgram();
  if (still) program.lines.push(...STILL);
  let cursor = true;
  const TW = 1024, TH = 740, PAD = 74, LINE = 46;
  const text = canvasTexture(TW, TH, (c) => {
    c.fillStyle = "#000"; c.fillRect(0, 0, TW, TH);
    c.font = '500 36px "IBM Plex Mono", "Courier New", monospace'; c.textBaseline = "top";
    const cell = (TW - 2 * PAD) / COLS;
    program.lines.forEach((line, i) => {
      c.fillStyle = line.startsWith(">") ? "#fff" : "#b4b4b4";
      for (let k = 0; k < line.length; k++) if (line[k] !== " ") c.fillText(line[k], PAD + k * cell, PAD + i * LINE);
    });
    const row = Math.max(0, program.lines.length - 1);
    if (cursor) { c.fillStyle = "#fff"; c.fillRect(PAD + (program.lines[row]?.length ?? 0) * cell + 3, PAD + row * LINE + 2, cell - 4, 36); }
  });
  keep(text.texture);
  void document.fonts?.load('500 36px "IBM Plex Mono"').then(text.redraw, () => {});
  const glass = new THREE.PlaneGeometry(1.8, 1.32, 40, 30), gp = glass.getAttribute("position");
  for (let i = 0; i < gp.count; i++) gp.setZ(i, -.085 * (gp.getX(i) ** 2 + gp.getY(i) ** 2));
  const tube = keep(new THREE.ShaderMaterial({
    uniforms: { uText: { value: text.texture }, uOn: { value: 0 }, uTime: { value: 0 }, uLamp: { value: 0 }, uNear: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `
      varying vec2 vUv; uniform sampler2D uText; uniform float uOn, uTime, uLamp, uNear;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec2 p = vUv * 2. - 1.;
        // distance in from the rounded edge of the picture
        vec2 q = abs(p) * vec2(1.8, 1.32) * .5 - vec2(.86, .62) + .13;
        float edge = -(length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .13);
        // the tube opens as a bright line that grows to the full picture
        float grow = max(.006, smoothstep(.12, .75, uOn)), wide = smoothstep(0., .22, uOn);
        float open = smoothstep(grow + .02, grow - .01, abs(p.y)) * smoothstep(wide + .02, wide - .02, abs(p.x)) * step(.001, uOn);
        vec2 uv = vec2(vUv.x, .5 + p.y / grow * .5);
        float t = texture2D(uText, uv).r;
        float glow = texture2D(uText, uv, 2.5).r * .5 + texture2D(uText, uv, 4.5).r * .8;
        float words = 1. - smoothstep(.62, .86, uNear); // the text clears before the next page comes up
        t *= words; glow *= words;
        float rimlight = exp(-max(edge, 0.) * 13.);
        vec3 col = mix(vec3(.012, .032, .052), vec3(.02, .05, .075), vUv.y);
        col += vec3(.03, .19, .62) * rimlight * (.6 + .4 * vUv.y) + vec3(.0, .10, .12) * rimlight * smoothstep(.3, 1., abs(p.x));
        col += vec3(.62, .86, 1.) * t * 1.15 + vec3(.05, .20, .38) * glow;
        float line = vUv.y * 170.; col *= 1. - .3 * smoothstep(.45, .15, fwidth(line)) * (.5 + .5 * sin(line * 6.2832));
        col *= .97 + .03 * sin(uTime * 7.) + .07 * smoothstep(.12, 0., abs(fract(vUv.y + uTime * .11) - .5));
        col += (hash(vUv * 400. + fract(uTime) * 9.) - .5) * .03;
        col = col * open + vec3(.35, .65, 1.) * open * (1. - smoothstep(.2, .8, uOn)) * .55;
        // the room in the glass: a soft reflection of the light above
        col += vec3(.75, .85, .95) * uLamp * .035 * smoothstep(.2, 1.3, p.y + p.x * .35) + vec3(.002, .003, .004);
        gl_FragColor = vec4(mix(vec3(.002), col, smoothstep(0., .018, edge)), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  const tubeMesh = part(glass, tube);
  tubeMesh.position.set(0, SCREEN_Y, .9);
  tubeMesh.castShadow = false;

  /* ---- the light ---- */
  const key = new THREE.SpotLight(0xfff3e2, 0, 0, .36, .8, 2);
  key.position.set(-.9, 9.6, 3.5);
  key.target.position.set(0, 1, .1);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 4; key.shadow.camera.far = 16;
  key.shadow.radius = 7; key.shadow.bias = -.0006; key.shadow.normalBias = .035;
  const bounce = new THREE.HemisphereLight(0x8fa3b8, 0x39414c, 0);
  const shine = new THREE.PointLight(0x6fa8e8, 0, 6, 2);
  shine.position.set(0, SCREEN_Y - .1, 1.75);
  scene.add(key, key.target, bounce, shine);

  // the beam in the air, and the dust in it. Neither shows in the floor.
  const air = new THREE.Group();
  scene.add(air);
  const beamMat = keep(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uLamp: { value: 0 } },
    vertexShader: "varying vec3 vN, vV; varying float vY; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -p.xyz; vY = uv.y; gl_Position = projectionMatrix * p; }",
    fragmentShader: `varying vec3 vN, vV; varying float vY; uniform float uLamp;
      void main(){ float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.6);
        float a = f * (.05 + .30 * pow(vY, 1.5)) * smoothstep(0., .25, vY) * uLamp;
        a += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
        gl_FragColor = vec4(vec3(1., .95, .87) * max(a, 0.), 1.); }`,
  }));
  const beam = new THREE.Mesh(keep(new THREE.CylinderGeometry(.12, 3.1, 10, 72, 1, true)), beamMat);
  beam.position.set(.12, 5, .6);
  air.add(beam);
  const DUST = 260, seeds = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    const y = Math.random() * 6, r = Math.sqrt(Math.random()) * 2.6 * (1 - y / 11), a = Math.random() * Math.PI * 2;
    seeds.set([Math.cos(a) * r, y, .6 + Math.sin(a) * r], i * 3);
  }
  const dustMat = keep(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uLamp: { value: 0 }, uTime: { value: 0 }, uSize: { value: 1 } },
    vertexShader: `uniform float uTime, uSize; varying float vA;
      void main(){ float s = fract(position.x * 91.7 + position.z * 37.3); vec3 p = position;
        p.y = mod(p.y - uTime * (.03 + .05 * s), 6.); p.x += sin(uTime * .25 + s * 40.) * .18; p.z += cos(uTime * .2 + s * 70.) * .18;
        vA = (.25 + .75 * s) * smoothstep(0., .6, p.y) * smoothstep(6., 4.5, p.y) * (.6 + .4 * sin(uTime * (.6 + s) + s * 90.));
        vec4 v = modelViewMatrix * vec4(p, 1.); gl_PointSize = uSize * (.7 + 1.1 * s) / -v.z; gl_Position = projectionMatrix * v; }`,
    fragmentShader: "varying float vA; uniform float uLamp; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(vec3(1., .95, .87) * smoothstep(.5, 0., d) * vA * uLamp * .3, 1.); }",
  }));
  air.add(new THREE.Points(keep(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(seeds, 3))), dustMat));

  /* ---- the floor: lit like any surface, plus what a second camera sees from below it, softer further from the machine ---- */
  const mirror = keep(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
  const below = new THREE.PerspectiveCamera(), toMirror = new THREE.Matrix4();
  const floorMat = keep(new THREE.MeshStandardMaterial({ color: 0x14171b, roughness: .5, dithering: true }));
  floorMat.onBeforeCompile = (s) => {
    s.uniforms.uMirror = { value: mirror.texture };
    s.uniforms.uToMirror = { value: toMirror };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform mat4 uToMirror; varying vec4 vMirror; varying vec3 vFloor;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvec4 wp = modelMatrix * vec4(position, 1.); vFloor = wp.xyz; vMirror = uToMirror * wp;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uMirror; varying vec4 vMirror; varying vec3 vFloor;")
      .replace("#include <opaque_fragment>", `
        vec2 muv = vMirror.xy / vMirror.w;
        float away = max(0., vFloor.z - 1.1);
        float spread = .0008 + .0055 * smoothstep(0., 4., away);
        float turn = 6.2831 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
        vec3 seen = vec3(0.);
        for (int i = 0; i < 14; i++) {
          float r = sqrt((float(i) + .5) / 14.), a = float(i) * 2.39996 + turn;
          seen += texture2D(uMirror, muv + vec2(cos(a), sin(a) * 1.7) * r * spread, .6 + 1.8 * smoothstep(0., 4., away)).rgb;
        }
        float glance = 1. - saturate(dot(normal, geometryViewDir));
        outgoingLight += seen / 14. * (.36 + .6 * pow(glance, 2.5)) * (1. - .5 * smoothstep(0., 5., away));
        #include <opaque_fragment>`);
  };
  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2)), floorMat);
  floor.receiveShadow = true;
  scene.add(floor);
  scene.fog = new THREE.Fog(0x000000, 14, 34);

  /* ---- the view ---- */
  const look = new THREE.Vector3(0, 1.5, 0), ahead = new THREE.Vector3(0, 0, 1), eye = new THREE.Vector3(), aim = { x: 0, y: 0 }, now = { x: 0, y: 0 };
  const from = new THREE.Vector3(), at = new THREE.Vector3();
  let distance = 12, near = 0, closest = 2;
  let shift = 0;
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = pace.ratio(w, h), aspect = w / h, wide = aspect >= WIDE;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    const less = [.35, .5, .6][level];
    mirror.setSize(Math.round(w * ratio * less), Math.round(h * ratio * less));
    const tallView = wide ? H / .52 : Math.max(H / .52, (W / .76) / aspect);
    distance = tallView / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) + 1.1;
    camera.aspect = aspect;
    shift = wide ? .045 : -.07;
    // so close that the picture covers the window whatever its shape
    closest = Math.min(1.2, 1.64 / aspect) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    dustMat.uniforms.uSize.value = h * ratio * .055;
    scene.fog = new THREE.Fog(0x000000, distance + 3, distance + 22);
  };
  const draw = () => {
    // the distance shrinks by the same share at every step, which reads as a steady flight; the aim settles on the tube early
    const fly = near * near * (3 - 2 * near), turn = smooth(0, .75, near), free = 1 - turn;
    from.set(now.x * 1.5, look.y + distance * .2 + now.y * .45, distance).sub(at.set(0, SCREEN_Y, .9));
    const far = from.length();
    from.normalize().lerp(ahead, turn).normalize();
    eye.copy(at).addScaledVector(from, far * Math.pow(closest / far, fly));
    camera.position.copy(eye);
    at.lerpVectors(look, at, turn);
    camera.lookAt(at);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    camera.setViewOffset(w, h, 0, h * shift * free, w, h);
    camera.updateMatrixWorld();
    below.position.set(eye.x, -eye.y, eye.z);
    below.up.set(0, -1, 0);
    below.lookAt(at.x, -at.y, at.z);
    below.updateMatrixWorld();
    below.projectionMatrix.copy(camera.projectionMatrix);
    below.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    toMirror.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(below.projectionMatrix).multiply(below.matrixWorldInverse);
    // close up neither floor nor air is in the picture
    const room = near < .7;
    floor.visible = air.visible = false;
    if (room) {
      renderer.setRenderTarget(mirror);
      renderer.render(scene, below);
      renderer.setRenderTarget(null);
    }
    floor.visible = air.visible = room;
    renderer.render(scene, camera);
  };

  let running = false, clock = 0, last = 0, frame = 0, seen = true, blink = 0, lit = false, over = false;
  const set = (t: number, time: number) => {
    const power = lamp(t), on = still ? 1 : Math.max(0, Math.min(1, (t - TUBE_AT) / .7));
    key.intensity = 560 * power;
    bounce.intensity = .4 * power;
    shine.intensity = .75 * on;
    tube.uniforms.uOn.value = on;
    tube.uniforms.uTime.value = dustMat.uniforms.uTime.value = time;
    tube.uniforms.uNear.value = near;
    tube.uniforms.uLamp.value = beamMat.uniforms.uLamp.value = dustMat.uniforms.uLamp.value = power;
  };
  const tick = (ms: number) => {
    if (near >= 1) return; // out of sight behind what follows; zoom() starts it again
    frame = requestAnimationFrame(tick);
    if (!pace.frame(ms)) return;
    const dt = Math.min(.05, Math.max(0, ms - last) / 1000); // the first frame can be stamped before `run`
    last = ms;
    const t = clock += dt; // a tab that was away picks up where it was
    if (!lit && t > .38) { lit = true; onLight(); }
    set(t, t);
    if (t > CODE_AT) {
      const wasOn = cursor;
      blink += dt;
      if (program.step(dt)) { blink = 0; cursor = true; text.redraw(); } else { cursor = blink % 1.06 < .53; if (cursor !== wasOn) text.redraw(); }
    }
    now.x += (aim.x - now.x) * Math.min(1, dt * 2.5);
    now.y += (aim.y - now.y) * Math.min(1, dt * 2.5);
    draw();
  };
  const run = () => {
    cancelAnimationFrame(frame);
    if (over || !running || !seen || near >= 1 || document.hidden) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };
  const onMove = (e: PointerEvent) => { if (e.pointerType === "mouse") { aim.x = (e.clientX / innerWidth) * 2 - 1; aim.y = 1 - (e.clientY / innerHeight) * 2; } };
  const stillFrame = () => { set(99, 0); text.redraw(); draw(); };
  const size = new ResizeObserver(() => { resize(); if (still) stillFrame(); });
  const sight = new IntersectionObserver((all) => { seen = all[all.length - 1].isIntersecting; run(); });
  // held in the dark until begin()
  resize();
  set(-1, 0);
  renderer.shadowMap.needsUpdate = true;

  return {
    /** Ready to be shown without a hitch: everything the first frames need is on the graphics card. */
    ready: renderer.compileAsync(scene, camera).then(() => { if (!over) draw(); }),
    begin() {
      if (over) return;
      size.observe(canvas);
      if (still) { lit = true; onLight(); stillFrame(); void document.fonts?.ready.then(() => { if (!over) stillFrame(); }); return; }
      running = true;
      sight.observe(canvas);
      addEventListener("pointermove", onMove, { passive: true });
      document.addEventListener("visibilitychange", run);
      run();
    },
    zoom(p: number) {
      const was = near;
      near = p;
      // somebody who scrolls before the show is over, or comes back to a place further down, finds everything on
      if (p > .02 && clock < TUBE_AT + .3 * p) clock = TUBE_AT + .3 * p;
      if (p > .5) clock = Math.max(clock, CODE_AT);
      if (was >= 1 && p < 1) run();
    },
    stop() {
      over = true;
      cancelAnimationFrame(frame);
      size.disconnect(); sight.disconnect();
      removeEventListener("pointermove", onMove);
      document.removeEventListener("visibilitychange", run);
      trash.reverse().forEach((x) => x.dispose());
    },
  };
}
