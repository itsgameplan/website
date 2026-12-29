import * as THREE from "three";

/**
 * The black hole of the "We work across sectors" section on the home page (components/ui/home-scene.tsx): fine dust that
 * spirals into orbits around it, and the glowing gas behind. Lengths are in radii of the hole, angles run anticlockwise, the way everything turns.
 */

/** Two arms of gas feed the ring, one from the upper right and a weaker one from the lower left: how far out they are, `d` radians before the ring. */
const ARM = /* glsl */ `
  const float TAU = 6.2831853;
  const float ARM_END = 2.97;
  float armR(float d) { return exp(0.11 + 0.135 * d * d); }
`;

/** For vertex shaders: takes a point of the stream into its orbit. Needs `hash3`. */
export const HOLE_GLSL = /* glsl */ `
  ${ARM}
  uniform float uHole;     // 0 stream → 1 black hole
  uniform float uFree;     // 0 held by the hole → 1 let go
  uniform mat4 uHoleM;     // the hole's space → this object's space, and back
  uniform mat4 uHoleInv;

  // angle, distance and brightness of one grain; k: four random numbers of its own
  vec3 holeOrbit(vec4 k) {
    float t = uTime;
    if (k.x < 0.5) { // the ring
      float r = 1.015 + 0.8 * pow(k.y, 2.1);
      return vec3(k.z * TAU + 0.15 * t / pow(r, 1.5), r, 1.0 - 0.45 * k.y);
    }
    if (k.x < 0.74) { // the arms: grains travel along them and join the ring
      float d = 3.0 * fract(k.z - t * 0.012);
      float off = (k.y + fract(k.y * 91.7 + k.w) - 1.0) * (0.07 + 0.13 * d);
      return vec3(ARM_END - d + step(0.66, k.x) * 3.14159265, armR(d) * exp(off), smoothstep(0.0, 0.3, d) * (1.0 - smoothstep(2.4, 3.0, d)));
    }
    if (k.x < 0.86) { // single threads of grains further out
      vec3 h = hash3(floor(k.y * 44.0) * 7.3 + 2.0);
      float r = 1.65 + 2.6 * h.x;
      return vec3(h.y * TAU + k.z * (0.4 + h.z * 0.8) + 0.15 * t / pow(r, 1.5), r * (1.0 - 0.16 * k.z + 0.025 * sin(k.z * 8.0 + h.z * 20.0)), 0.75);
    }
    float r = 1.1 + 3.6 * pow(k.y, 1.35);
    return vec3(k.z * TAU + 0.15 * t / pow(r, 1.5), r, 0.8 - 0.4 * k.y);
  }

  // moves p; tells how far it has come (at), its colour and brightness there
  vec3 intoHole(vec3 p, vec4 k, out float at, out vec3 col, out float light) {
    at = clamp(uHole * 1.6 - k.w * 0.6, 0.0, 1.0);
    at = at * at * (3.0 - 2.0 * at);
    vec3 q = (uHoleInv * vec4(p, 1.0)).xyz, o = holeOrbit(k);
    float a0 = atan(q.y, q.x);
    float a = a0 + at * mod(o.x + uFree * 0.9 - a0, TAU); // always with the current
    float r = mix(length(q.xy), o.y * (1.0 + uFree * (0.25 + k.w)), at);
    q = vec3(cos(a) * r, sin(a) * r, mix(q.z, (k.w - 0.5) * 0.1 * r, at));
    float lit = 0.5 + 0.5 * cos(a + 1.15); // brightest at the lower right
    col = mix(vec3(0.62, 0.21, 0.03), vec3(1.0, 0.56, 0.13), clamp(lit * 0.65 + k.w * 0.4, 0.0, 1.0));
    col = mix(col, vec3(1.0, 0.83, 0.5), step(0.88, k.w) * 0.8);
    // cold gas outside the arms' upper edge
    float cold = smoothstep(0.1, 0.8, cos(a - 2.2)) * smoothstep(1.25, 1.7, r) * step(0.35, fract(k.w * 7.31 + k.y));
    col = mix(col, vec3(0.36, 0.45, 0.52), cold);
    light = o.z * (0.55 + 0.6 * lit);
    return (uHoleM * vec4(q, 1.0)).xyz;
  }
`;

/** Threads and clouds of gas, painted once: across is the angle, up is the distance. Repeats seamlessly both ways. */
const paintFragment = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p, vec2 n) {
    vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 a = mod(i, n), b = mod(i + 1.0, n);
    return mix(mix(hash(a), hash(vec2(b.x, a.y)), u.x), mix(hash(vec2(a.x, b.y)), hash(b), u.x), u.y);
  }
  float fbm(vec2 uv, vec2 n) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(uv * n, n); n *= 2.0; uv += 0.37; a *= 0.5; }
    return v;
  }
  // a thread of the same width everywhere, with a little glow around it
  float thread(vec2 uv, vec2 n) {
    float v = noise(uv * n, n) - 0.5, off = abs(v) / max(length(vec2(dFdx(v), dFdy(v))), 1e-5);
    return exp(-off / 1.3) + 0.16 * exp(-off / 8.0);
  }
  void main() {
    vec2 uv = vUv;
    // r: thin arcs, each at its own distance
    float arcs = pow(noise(uv * vec2(7.0, 170.0), vec2(7.0, 170.0)), 3.0) * 0.9
      + pow(noise(uv * vec2(11.0, 420.0) + 5.0, vec2(11.0, 420.0)), 5.0) * 1.3;
    // g: tangled filaments
    vec2 w = uv + (vec2(fbm(uv, vec2(6.0, 5.0)), fbm(uv + 0.53, vec2(6.0, 5.0))) - 0.5) * vec2(0.06, 0.2);
    float cloud = fbm(uv + 0.21, vec2(5.0, 3.0));
    float threads = thread(w, vec2(6.0, 9.0)) + 0.8 * thread(w + 0.31, vec2(9.0, 15.0)) + 0.6 * thread(w + 0.67, vec2(14.0, 27.0)) + 0.4 * thread(w + 0.83, vec2(23.0, 47.0));
    threads *= smoothstep(0.28, 0.66, cloud);
    // a: worn stone, for the tunnel behind the hole (lib/tunnel.ts)
    float rock = fbm(w + 0.11, vec2(26.0, 14.0)), crack = abs(fbm(uv + 0.41, vec2(17.0, 9.0)) - 0.48);
    rock = clamp((rock - 0.2) * 1.7, 0.0, 1.0) * (0.45 + 0.55 * smoothstep(0.0, 0.03, crack));
    // b: soft gas
    gl_FragColor = vec4(min(arcs, 1.0), min(threads, 1.0), clamp((fbm(w, vec2(8.0, 7.0)) - 0.25) * 1.9, 0.0, 1.0), rock);
  }
`;

const flatVertex = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const gasFragment = /* glsl */ `
  precision highp float;
  ${ARM}
  varying vec2 vUv;
  uniform sampler2D uGas;
  uniform vec3 uPlace;     // the hole's middle and radius, in heights of the window
  uniform float uAspect, uPixel, uTime, uHole, uFree;

  vec3 gas(vec2 at, vec4 slope) { return textureGrad(uGas, at, slope.xy, slope.zw).rgb; }
  vec3 fire(float h) {
    return mix(mix(vec3(0.0), vec3(0.62, 0.19, 0.02), min(h * 2.0, 1.0)), vec3(1.0, 0.6, 0.17), smoothstep(0.35, 1.0, h)) + vec3(0.5, 0.42, 0.28) * max(h - 0.95, 0.0);
  }

  void main() {
    vec2 q = ((vUv - 0.5) * vec2(uAspect, 1.0) - uPlace.xy) / uPlace.z / (1.0 + uFree * 0.7);
    float r = max(length(q), 1e-3), a = atan(q.y, q.x), far = log(r);
    // how the picture's two directions change from pixel to pixel; the angle jumps once around, so the card cannot tell itself
    float px = uPixel / uPlace.z;
    vec4 slope = vec4(-q.y / (TAU * r * r), q.x * 0.42 / (r * r), q.x / (TAU * r * r), q.y * 0.42 / (r * r)) * px;

    // the inner gas overtakes the outer. Two copies take turns, so that it never winds up
    float speed = 0.15 / pow(max(r, 0.7), 1.5), turn = uTime / 26.0;
    vec2 at = vec2(a / TAU, 0.42 * far);
    float p1 = fract(turn), p2 = fract(turn + 0.5);
    float still = 0.045 * uTime;
    vec3 g1 = gas(at - vec2((still + (speed - 0.045) * (p1 - 0.5) * 26.0) / TAU, 0.0), slope);
    vec3 g2 = gas(at - vec2((still + (speed - 0.045) * (p2 - 0.5) * 26.0) / TAU + 0.37, 0.13), slope);
    vec3 g = mix(g1, g2, abs(p1 * 2.0 - 1.0));

    float lit = 0.5 + 0.5 * cos(a + 1.15);
    float out1 = smoothstep(0.985, 1.02, r), d = max(r - 1.0, 0.0);
    float ring = out1 * exp(-d * 3.1) * (0.2 + 1.5 * g.r) * (0.36 + 0.8 * lit);
    ring += out1 * exp(-d * 9.0) * (0.1 + 0.55 * lit) * (0.6 + 0.7 * g.r);
    ring += exp(-abs(r - 1.012) * 90.0) * (0.45 + 0.65 * lit) + exp(-abs(r - 1.05) * 40.0) * 0.3 * g.r;
    ring += (1.0 - out1) * smoothstep(0.62, 1.0, r) * (0.02 + 0.3 * g.r * g.r); // a trace of it inside
    ring += out1 * exp(-d * 1.5) * 0.12 * g.b;

    // the arms: gas drawn along them towards the ring
    float arms = 0.0, cold = 0.0;
    for (int i = 0; i < 2; i++) {
      float side = float(i), back = mod(ARM_END - a + side * 3.14159265 + 0.5, TAU) - 0.5; // radians still to go to the ring
      float ends = smoothstep(-0.5, 0.25, back) * (1.0 - smoothstep(2.5, 3.3, back));
      if (ends <= 0.0) continue;
      float across = far - log(armR(max(back, 0.0)));
      float wide = 0.045 + 0.085 * max(back, 0.0);
      float body = exp(-across * across / (wide * wide)) * ends * (1.0 - 0.6 * side);
      vec3 f = gas(vec2(-back * 0.36 / TAU * 2.2 - uTime * 0.0045 + side * 0.4, across * 0.75 + side * 0.3), slope * vec4(0.8, 1.7, 0.8, 1.7));
      arms += body * (f.g * 1.25 + f.b * 0.13);
      cold += exp(-(across - wide * 0.7) * (across - wide * 0.7) / (wide * wide * 5.0)) * ends * f.b * (1.0 - 0.75 * side);
    }

    // it closes from two sides, where the ends of the stream come in
    float later = 0.5 - 0.5 * cos(2.0 * a - 0.8), come = clamp(uHole * 1.55 - 0.55, 0.0, 1.0);
    float drawn = smoothstep(later * 0.5, later * 0.5 + 0.5, come);
    float hold = 1.0 - smoothstep(0.05, 0.95, uFree);
    vec3 col = (fire(ring) + fire(arms) * 0.95) * drawn + vec3(0.13, 0.185, 0.225) * cold * 0.75 * smoothstep(0.4, 1.0, come);
    col += vec3(1.0, 0.4, 0.06) * 0.05 * exp(-d * 1.3) * out1 * drawn;
    col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 160.0 * drawn;
    float dark = smoothstep(0.05, 0.75, uHole) * (1.0 - smoothstep(0.1, 1.0, uFree));
    gl_FragColor = vec4(max(col, 0.0) * hold, dark);
  }
`;

type Shared = Record<"uTime" | "uScale" | "uLocal" | "uStreamScale" | "uStreamPhase", { value: unknown }>;

/**
 * `stream` is the shader function that says where a grain of dust starts out (it reads `position` and sets gStreamPos and gStreamCol) and
 * `shared` the uniforms it needs.
 */
export function createBlackHole(renderer: THREE.WebGLRenderer, stream: string, shared: Shared, grains: number, fine: boolean) {
  const uniforms = { uHole: { value: 0 }, uFree: { value: 0 }, uHoleM: { value: new THREE.Matrix4() }, uHoleInv: { value: new THREE.Matrix4() } };
  const screen = new THREE.PlaneGeometry(2, 2);

  const painted = new THREE.WebGLRenderTarget(fine ? 4096 : 2048, 1024, {
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8, depthBuffer: false,
  });
  let ready = false;
  const paint = () => {
    ready = true;
    const brush = new THREE.ShaderMaterial({ vertexShader: flatVertex, fragmentShader: paintFragment, depthTest: false, depthWrite: false });
    const sheet = new THREE.Mesh(screen, brush);
    sheet.frustumCulled = false;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(painted);
    renderer.render(sheet, new THREE.Camera());
    renderer.setRenderTarget(before);
    brush.dispose();
  };

  const place = new THREE.Vector3(0, 0, .3);
  const gasUniforms = { ...uniforms, uTime: shared.uTime, uGas: { value: painted.texture }, uPlace: { value: place }, uAspect: { value: 1 }, uPixel: { value: .001 } };
  const gas = new THREE.Mesh(screen, new THREE.ShaderMaterial({
    uniforms: gasUniforms, vertexShader: flatVertex, fragmentShader: gasFragment, transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, // glows, and darkens what is behind
  }));
  gas.frustumCulled = false;
  gas.renderOrder = 1;

  const at = new Float32Array(grains * 3), own = new Float32Array(grains * 4);
  for (let i = 0; i < grains; i++) {
    at.set([(Math.random() - .5) * 8.8, Math.random() * 2 - 1, (Math.random() - .5) * .1], i * 3);
    own.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(at, 3));
  geometry.setAttribute("aHole", new THREE.BufferAttribute(own, 4));
  const dust = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: { ...uniforms, ...shared }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aHole;
      uniform float uTime, uScale, uStreamScale, uStreamPhase;
      uniform vec4 uLocal;
      varying vec4 vCol;
      vec3 hash3(float n) { return fract(sin(vec3(n, n + 1.7, n + 3.1) * vec3(43758.5453, 22578.1459, 19642.349))); }
      ${stream}
      ${HOLE_GLSL}
      void main() {
        stream();
        float at, light; vec3 col;
        vec3 p = intoHole(gStreamPos, aHole, at, col, light);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float size = (0.008 + 0.011 * aHole.w * aHole.w) * uScale / -mv.z;
        gl_PointSize = clamp(size, 1.4, 5.0);
        // grains smaller than a dot are drawn as a fainter dot
        vCol = vec4(mix(gStreamCol, col, at), smoothstep(0.02, 0.5, at) * light * min(1.0, size / 1.4) * (1.0 - smoothstep(0.0, 0.75, uFree)));
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 vCol;
      void main() {
        float a = smoothstep(0.5, 0.15, length(gl_PointCoord - 0.5)) * vCol.a;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vCol.rgb, a * 0.85);
      }`,
  }));
  dust.frustumCulled = false;
  dust.renderOrder = 1.5;
  dust.visible = gas.visible = false;

  return {
    uniforms, gas, dust, painted: painted.texture,
    /** Paints the gas before it is needed. */
    prepare: () => { if (!ready) paint(); },
    /** `x`, `y` (from the middle, upwards) and `radius` in pixels of a window `w` by `h`; `half` is half its height in the scene; `back` is world → particles. */
    update(formed: number, free: number, x: number, y: number, radius: number, w: number, h: number, half: number, back: THREE.Matrix4) {
      uniforms.uHole.value = formed;
      uniforms.uFree.value = free;
      const on = dust.visible = gas.visible = formed > .001 && free < .999;
      if (!on && formed <= .001) return;
      if (!ready) paint();
      place.set(x / h, y / h, radius / h);
      gasUniforms.uAspect.value = w / h;
      gasUniforms.uPixel.value = 1 / h;
      const unit = 2 * half / h;
      uniforms.uHoleM.value.makeScale(radius * unit, radius * unit, radius * unit).setPosition(x * unit, y * unit, 0).premultiply(back);
      uniforms.uHoleInv.value.copy(uniforms.uHoleM.value).invert();
    },
    dispose() {
      screen.dispose(); painted.dispose(); geometry.dispose();
      (gas.material as THREE.Material).dispose(); (dust.material as THREE.Material).dispose();
    },
  };
}
