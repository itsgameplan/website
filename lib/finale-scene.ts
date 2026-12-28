import { canDraw, keepPace, renderLevel, tuned } from "./render-quality";
import * as THREE from "three";
import { morph } from "./ai-orb";

/**
 * The end of /software: the same orb on a modern screen, now in full colour, and the white room that screen stands in.
 * `glitch()` tears the old picture into the new one, or back again. `zoom(p)` takes the camera from the screen filling the window (0)
 * back to the whole monitor (1). Every shader here writes the colour it wants seen; there is no tone mapping.
 */
const W = 3.2, H = 1.8, SCREEN_Y = 1.36, TOP = SCREEN_Y + H / 2 + .03, FACE = .032;
/** Half the height the picture sees around the orb, whose radius is 1. */
const VIEW = 2.15;
const GLITCH = .95;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// pink, orange, gold, mint, blue, violet and round again: a wheel without the muddy greens and browns of a plain rainbow
const rainbow = /* glsl */ `
  uniform float uScale;
  vec3 hue(int i) { return i == 0 ? vec3(1., .16, .5) : i == 1 ? vec3(1., .4, .12) : i == 2 ? vec3(1., .78, .16) : i == 3 ? vec3(.08, .92, .66) : i == 4 ? vec3(.08, .52, 1.) : vec3(.5, .2, 1.); }
  vec3 rainbow(float t) { t = fract(t) * 6.; int i = int(floor(t)); float f = fract(t); return mix(hue(i % 6), hue((i + 1) % 6), f * f * (3. - 2. * f)); }`;

function plate(w: number, h: number, depth: number, r: number, edge = .004) {
  const s = new THREE.Shape(), x = w / 2 - edge, y = h / 2 - edge;
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  return new THREE.ExtrudeGeometry(s, { depth: depth - 2 * edge, bevelEnabled: true, bevelSize: edge, bevelThickness: edge, bevelSegments: 3, curveSegments: 12 }).translate(0, 0, edge);
}

/** What the monitor shows: the orb, the silk of colour running off it, and sparks falling away. */
function picture(keep: <T extends { dispose(): void }>(x: T) => T) {
  const scene = new THREE.Scene(), orb = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2 * Math.atan(VIEW / 8)), W / H, 1, 20);
  camera.position.z = 8;
  const uniforms = { uTime: { value: 6 }, uWork: { value: .55 }, uPixel: { value: 1 }, uShape: { value: new THREE.Vector4(1, 0, 0, 0) }, uScale: { value: 1 } };

  const silk = new THREE.Mesh(keep(new THREE.PlaneGeometry(2, 2)), keep(new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false,
    vertexShader: "varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy, 1., 1.); }",
    fragmentShader: `${morph}${rainbow}
      varying vec2 vP;
      void main() {
        vec2 p = vP * vec2(${(W / H).toFixed(4)}, 1.) * ${VIEW.toFixed(2)} / uScale;
        float r = length(p);
        p.y += .16 * r * r; // it runs off the orb and is pulled down
        float far = length(p); vec2 way = p / max(far, .001);
        vec3 col = vec3(0.);
        for (int i = 0; i < 5; i++) {
          float k = float(i);
          float f = noise(vec3(way * (1.1 + k * .22) + k * 7.3, far * .85 - uTime * (.3 + k * .03)));
          f += .35 * noise(vec3(way * 3.1 - k * 3.7, far * 1.6 - uTime * .42));
          float line = exp(-abs(f) * 34.) + .34 * exp(-abs(f) * 7.);
          col += rainbow(k * .19 + far * .24 - uTime * .09 + way.x * .16) * line * (.62 - k * .05);
        }
        col *= smoothstep(.55, 1.15, r) * (1. - smoothstep(1.5, 4.3, r));
        col += rainbow(way.x * .22 + way.y * .18 - uTime * .07) * .34 * exp(-max(0., r - .9) * 1.9);
        col = 1. - exp(-col * 1.35);
        col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
        gl_FragColor = vec4(col, 1.);
      }`,
  })));
  silk.frustumCulled = false; silk.renderOrder = -1;

  const body = new THREE.Mesh(keep(new THREE.SphereGeometry(1, 180, 110)), keep(new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `${morph}
      varying vec3 vN, vV, vD; varying float vR;
      void main() {
        vec3 n = normalize(position), a = normalize(abs(n.y) < .9 ? cross(n, vec3(0., 1., 0.)) : cross(n, vec3(1., 0., 0.))), b = cross(n, a);
        float r = reach(n), e = .02;
        vec3 p = n * r, pa = normalize(n + a * e), pb = normalize(n + b * e);
        vN = normalMatrix * normalize(cross(pa * reach(pa) - p, pb * reach(pb) - p)) * -1.;
        if (dot(vN, normalMatrix * n) < 0.) vN = -vN;
        vec4 v = modelViewMatrix * vec4(p * .985, 1.);
        vV = -v.xyz; vD = n; vR = r;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `uniform float uTime; ${rainbow}
      varying vec3 vN, vV, vD; varying float vR;
      void main() {
        vec3 n = normalize(vN), v = normalize(vV), l = normalize(vec3(-.5, .8, .7));
        float face = max(0., dot(n, v)), rim = pow(1. - face, 2.4);
        float hue = vD.y * .34 + vD.x * .22 + vR * .55 + (1. - face) * .5 - uTime * .08;
        vec3 col = rainbow(hue) * (.26 + .7 * max(0., dot(n, l)) + .12 * face);
        col += rainbow(hue + .28) * rim * 1.25;
        col += vec3(1.) * (pow(max(0., dot(n, normalize(l + v))), 90.) * .9 + pow(max(0., dot(n, normalize(vec3(.8, -.2, .5) + v))), 40.) * .22);
        gl_FragColor = vec4(1. - exp(-col * 1.5), 1.);
      }`,
  })));

  // the digital skin of the orb, finer than on the old screen, and the sparks that leave it
  const cloud = (count: number, spark: boolean) => {
    const at = new Float32Array(count * 3), seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const y = 1 - (2 * (i + .5)) / count, r = Math.sqrt(1 - y * y), a = i * 2.399963, x = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
      at.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
      seed[i] = x - Math.floor(x);
    }
    const geometry = keep(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.BufferAttribute(at, 3));
    geometry.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
    const points = new THREE.Points(geometry, keep(new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `${morph}${rainbow}
        attribute float seed; varying vec3 vC;
        void main() {
          vec3 n = position; float r = reach(n), size, light;
          vec4 p;
          ${spark ? `
          float life = fract(seed + uTime * (.09 + .07 * fract(seed * 17.)));
          p = modelMatrix * vec4(n * (r + life * (.5 + 1.7 * fract(seed * 31.))), 1.);
          p.x += sin(uTime * .7 + seed * 40.) * .18 * life; p.y -= life * life * 1.5 * uScale;
          p = viewMatrix * p;
          light = smoothstep(0., .08, life) * pow(1. - life, 1.3) * 1.25;
          size = .012 + .026 * pow(fract(seed * 53.), 4.);
          vC = rainbow(seed * .3 + n.x * .22 + life * .5 - uTime * .08);` : `
          p = modelViewMatrix * vec4(n * r, 1.);
          light = .2 + .5 * pow(.5 + .5 * sin(uTime * 2. + seed * 90.), 3.);
          size = .0075 + .004 * seed;
          vC = mix(rainbow(n.y * .34 + n.x * .22 + r * .55 - uTime * .08 + .12), vec3(1.), .45);`}
          vC *= light;
          gl_PointSize = max(1., uPixel * size * uScale);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: "varying vec3 vC; void main(){ gl_FragColor = vec4(vC, smoothstep(.5, .15, length(gl_PointCoord - .5))); }",
    })));
    points.frustumCulled = false;
    return points;
  };
  orb.add(body, cloud(16000, false), cloud(4200, true));
  scene.add(silk, orb);

  const weights = [1, 0, 0, 0];
  return {
    scene, camera, uniforms,
    step(dt: number) {
      const t = uniforms.uTime.value += dt, now = Math.floor(t / 3.4) % 4, ease = 1 - Math.exp(-dt * 2.2);
      weights.forEach((w, i) => { weights[i] = w + ((i === now ? 1 : 0) - w) * ease; });
      uniforms.uShape.value.fromArray(weights);
      orb.rotation.set(.32 + Math.sin(t * .23) * .16, t * .28, 0);
    },
    size(scale: number) { uniforms.uScale.value = scale; orb.scale.setScalar(scale); },
  };
}

export function startFinale(canvas: HTMLCanvasElement, still: boolean, place: (top: number, bottom: number) => void) {
  if (!canDraw()) throw new Error("No graphics card to draw with");
  const level = renderLevel(), pace = keepPace(() => resize());
  const renderer = tuned(new THREE.WebGLRenderer({ canvas, antialias: level > 0, powerPreference: "high-performance" }));
  renderer.setClearColor(0x000000);
  const trash: { dispose(): void }[] = [renderer];
  const keep = <T extends { dispose(): void }>(x: T) => { trash.push(x); return x; };
  const show = picture(keep);
  const mips = { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter } as const;
  const film = keep(new THREE.WebGLRenderTarget(4, 4, { samples: level === 2 ? 4 : level * 2, ...mips }));
  film.texture.anisotropy = 8;

  /* ---- the monitor ---- */
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28, 1, .05, 40);
  const metal = (color: number, gloss: number) => keep(new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color).convertLinearToSRGB() }, uGloss: { value: gloss } },
    vertexShader: "varying vec3 vN, vW; void main(){ vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `varying vec3 vN, vW; uniform vec3 uColor; uniform float uGloss;
      void main(){ vec3 n = normalize(vN), r = reflect(normalize(vW - cameraPosition), n);
        float light = .62 + .3 * n.y + .12 * n.x + .1 * n.z, room = smoothstep(-.3, .9, r.y) * .8 + .2 * smoothstep(.2, .0, abs(r.x - .35));
        gl_FragColor = vec4(uColor * light + room * uGloss * (.35 + .65 * pow(1. - abs(dot(n, normalize(cameraPosition - vW))), 3.)), 1.); }`,
  }));
  const silver = metal(0xc3c8ce, .3), black = metal(0x0b0c0e, .12);
  const part = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(keep(geometry), material);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  };
  part(plate(W + .05, H + .05, .026, .04), black, 0, SCREEN_Y, .004);
  part(plate(W + .054, H + .054, .022, .042), silver, 0, SCREEN_Y, -.018);
  part(plate(1.3, .9, .07, .05), silver, 0, SCREEN_Y - .15, -.085);
  part(plate(.3, 1.1, .035, .012), silver, 0, .56, -.15);
  part(plate(1.05, .62, .024, .05).rotateX(-Math.PI / 2), silver, 0, 0, .02);
  const glass = keep(new THREE.ShaderMaterial({
    uniforms: { uFilm: { value: film.texture }, uTear: { value: 0 }, uOld: { value: 0 }, uTime: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `varying vec2 vUv; uniform sampler2D uFilm; uniform float uTear, uOld, uTime;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec2 uv = vUv; float beat = floor(uTime * 16.);
        float row = floor(uv.y * 11. + hash(vec2(beat, 3.)) * 5.), thin = floor(uv.y * 64.);
        float push = (hash(vec2(row, beat)) - .5) * step(.55, hash(vec2(beat, row + 9.))) * .13 + (hash(vec2(thin, beat)) - .5) * step(.88, hash(vec2(beat, thin))) * .1;
        uv.x += push * uTear;
        float split = uTear * (.004 + .05 * abs(push));
        vec3 col = uTear > .001 ? vec3(texture2D(uFilm, uv + vec2(split, 0.)).r, texture2D(uFilm, uv).g, texture2D(uFilm, uv - vec2(split, 0.)).b) : texture2D(uFilm, uv).rgb;
        float lum = dot(col, vec3(.35, .5, .15));
        vec3 old = (mix(vec3(.02, .1, .18), vec3(.3, .66, 1.), lum) + lum * lum * .5) * (.78 + .22 * sin(gl_FragCoord.y * 2.1));
        col = mix(col, old, uOld);
        col += uTear * step(.965, hash(vec2(row, beat + 5.))) * vec3(.25, .5, .7);
        gl_FragColor = vec4(col, 1.);
      }`,
  }));
  part(new THREE.PlaneGeometry(W, H), glass, 0, SCREEN_Y, FACE);

  /* ---- the room: white walls, a little darker where they meet ---- */
  const RX = 5.4, RY = 9, BACK = -3.4, FRONT = 16;
  const dither = "(fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 160.";
  const walls = new THREE.Mesh(keep(new THREE.BoxGeometry(RX * 2, RY, FRONT - BACK)), [0, 1, 2, 3, 4, 5].map((side) => keep(new THREE.ShaderMaterial({
    side: THREE.BackSide, visible: side !== 3, // the floor is its own mirror
    uniforms: { uFilm: { value: film.texture } },
    vertexShader: "varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `varying vec3 vW; uniform sampler2D uFilm;
      float near(float d){ return 1. - .13 * exp(-d * 1.5) - .1 * exp(-d * 7.); }
      void main(){
        float a = near(vW.y) * near(${RY}. - vW.y + .0) ${side < 2 ? `* near(vW.z - (${BACK.toFixed(1)}))` : `* near(${RX.toFixed(1)} - abs(vW.x))`};
        vec3 col = vec3(.955, .965, .975) * a * (${side < 2 ? ".93" : "1."} - .05 * smoothstep(3.5, 0., vW.y));
        ${side === 5 || side === 4 ? "col += .035 * exp(-dot(vW.xy - vec2(0., 2.6), vW.xy - vec2(0., 2.6)) * .12);" : ""}
        gl_FragColor = vec4(col + ${dither}, 1.);
      }`.replace(`${RY}. -`, `${RY.toFixed(1)} -`),
  }))));
  walls.position.set(0, RY / 2, (FRONT + BACK) / 2);
  scene.add(walls);

  const mirror = keep(new THREE.WebGLRenderTarget(4, 4, { samples: 2, ...mips }));
  const below = new THREE.PerspectiveCamera(), toMirror = new THREE.Matrix4();
  const floor = part(new THREE.PlaneGeometry(RX * 2, FRONT - BACK).rotateX(-Math.PI / 2), keep(new THREE.ShaderMaterial({
    uniforms: { uMirror: { value: mirror.texture }, uFilm: { value: film.texture }, uToMirror: { value: toMirror } },
    vertexShader: "uniform mat4 uToMirror; varying vec4 vM; varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vM = uToMirror * w; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform sampler2D uMirror, uFilm; varying vec4 vM; varying vec3 vW;
      float near(float d){ return 1. - .13 * exp(-d * 1.5) - .1 * exp(-d * 7.); }
      void main(){
        vec2 uv = vM.xy / vM.w; float away = max(0., vW.z - .3);
        float spread = .0006 + .0032 * smoothstep(0., 3.5, away);
        vec3 seen = vec3(0.);
        for (int i = 0; i < 16; i++) { float r = sqrt((float(i) + .5) / 16.), a = float(i) * 2.39996; seen += texture2D(uMirror, uv + vec2(cos(a), sin(a) * 1.6) * r * spread, 1. + 2.2 * smoothstep(0., 3.5, away)).rgb; }
        seen /= 16.;
        vec2 foot = max(abs(vW.xz - vec2(0., .02)) - vec2(.5, .29), 0.), wide = vW.xz / vec2(1.7, .8);
        float shade = (1. - .5 * exp(-length(foot) * 16.)) * (1. - .16 * exp(-dot(wide, wide)));
        vec3 col = vec3(.9, .912, .925) * near(vW.z - (${BACK.toFixed(1)})) * near(${RX.toFixed(1)} - abs(vW.x)) * shade;
        float glance = 1. - normalize(cameraPosition - vW).y;
        col = mix(col, seen, .46 + .3 * glance * glance);
        // the light of the picture on the ground in front of it
        vec3 light = texture2D(uFilm, vec2(.5 + vW.x * .16, .5), 6.5).rgb;
        col += light * .16 * exp(-abs(vW.x) * .5) * smoothstep(0., .5, vW.z) * exp(-vW.z * .55);
        gl_FragColor = vec4(col + ${dither}, 1.);
      }`,
  })), 0, 0, (FRONT + BACK) / 2);

  /* ---- the view ---- */
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), heart = new THREE.Vector3(0, SCREEN_Y, FACE), look = new THREE.Vector3(), at = new THREE.Vector3(), ahead = new THREE.Vector3(0, 0, 1), from = new THREE.Vector3();
  const aim = { x: 0, y: 0 }, now = { x: 0, y: 0 };
  let near = still ? 1 : 0, closest = 2, distance = 10, fit = 1;
  const pose = (p: number, mx: number, my: number) => {
    const fly = p * p * p * (p * (6 * p - 15) + 10), turn = smooth(.1, 1, p);
    from.set(mx * .9, .5 + my * .3, distance).normalize();
    from.lerp(ahead, 1 - turn).normalize();
    at.lerpVectors(heart, look, smooth(0, 1, fly));
    camera.position.copy(at).addScaledVector(from, closest * Math.pow(distance / closest, fly));
    camera.lookAt(at);
    camera.updateMatrixWorld();
  };
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = pace.ratio(w, h), aspect = w / h;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    const tall = Math.round(Math.min([720, 1080, 1440][level], Math.max(h, w * H / W) * ratio));
    film.setSize(Math.round(tall * W / H), tall);
    show.uniforms.uPixel.value = tall / 2 / VIEW * 2;
    const less = [.35, .5, .6][level];
    mirror.setSize(Math.round(w * ratio * less), Math.round(h * ratio * less));
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    // so close that the picture covers the window whatever its shape; so far that the monitor leaves room for the words
    closest = Math.min(H, W / aspect) / 2 / tan * .985;
    const view = Math.max(TOP / .5, W / .86 / aspect);
    distance = view / 2 / tan;
    look.set(0, TOP / 2 + view * (aspect > 1 ? .035 : -.01), 0);
    fit = Math.min(1, VIEW * aspect * .68, W / H / aspect);
    pose(1, 0, 0);
    const y = (height: number, z: number) => (.5 - .5 * from.set(0, height, z).project(camera).y) * h;
    place(y(TOP, 0), y(0, .33));
  };
  const draw = () => {
    show.size(fit + (1 - fit) * smooth(.1, .8, near));
    renderer.setRenderTarget(film);
    renderer.render(show.scene, show.camera);
    pose(near, now.x, now.y);
    const room = near > .015;
    walls.visible = room; floor.visible = false;
    if (room) {
      const e = camera.position;
      below.position.set(e.x, -e.y, e.z);
      below.up.set(0, -1, 0);
      below.lookAt(at.x, -at.y, at.z);
      below.updateMatrixWorld();
      below.projectionMatrix.copy(camera.projectionMatrix);
      below.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      toMirror.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(below.projectionMatrix).multiply(below.matrixWorldInverse);
      renderer.setRenderTarget(mirror);
      renderer.render(scene, below);
    }
    floor.visible = room;
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  };

  let frame = 0, last = 0, seen = false, wanted = false, over = false, torn = 9, back = false;
  const tick = (ms: number) => {
    frame = requestAnimationFrame(tick);
    if (!pace.frame(ms)) return;
    const dt = Math.min(.05, Math.max(0, ms - last) / 1000); // the first frame can be stamped before `run`
    last = ms;
    show.step(dt);
    torn += dt;
    const left = Math.max(0, 1 - torn / GLITCH);
    glass.uniforms.uTime.value += dt;
    glass.uniforms.uTear.value = left && left * (.35 + .65 * Math.abs(Math.sin(torn * 21)));
    glass.uniforms.uOld.value = torn < .16 ? 1 : torn < .24 ? .2 : torn < .4 ? .85 : left * .6;
    if (back) glass.uniforms.uOld.value = torn < .1 ? .3 : torn < .2 ? .9 : torn < .28 ? .15 : 1;
    else if (!left) glass.uniforms.uOld.value = 0;
    now.x += (aim.x - now.x) * Math.min(1, dt * 2.5);
    now.y += (aim.y - now.y) * Math.min(1, dt * 2.5);
    draw();
  };
  const run = () => {
    cancelAnimationFrame(frame);
    if (over || still || !prepared || !seen || !wanted || document.hidden) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };
  const onMove = (e: PointerEvent) => { if (e.pointerType === "mouse") { aim.x = (e.clientX / innerWidth) * 2 - 1; aim.y = 1 - (e.clientY / innerHeight) * 2; } };
  let prepared = false; // drawing sooner would halt the page until every shader is built
  const size = new ResizeObserver(() => { resize(); if (prepared) draw(); });
  const sight = new IntersectionObserver((all) => { seen = all[all.length - 1].isIntersecting; run(); });
  show.step(.001);
  resize();
  size.observe(canvas); sight.observe(canvas);
  addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("visibilitychange", run);

  return {
    /** Everything is on the graphics card, the room included, so that nothing stutters on the way. */
    ready: Promise.all([renderer.compileAsync(show.scene, show.camera), renderer.compileAsync(scene, camera)]).then(() => { if (!over) { prepared = true; const p = near; near = 1; draw(); near = p; draw(); run(); } }),
    /** Whether the picture is on. It only costs anything while it is. */
    play(on: boolean) { if (on !== wanted) { wanted = on; run(); } },
    glitch(toOld: boolean) { torn = 0; back = toOld; },
    zoom(p: number) { near = p; },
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
