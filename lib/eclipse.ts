import * as THREE from "three";

/**
 * The light that opens the home page: a black sphere in front of a sun. The sun breaks past its edge at one side, and from there the edge lights
 * up as a thin, broken arc. As the page scrolls the arc closes into the ring of the black hole (lib/black-hole.ts).
 * Lengths are in heights of the window; angles along the edge are counted from the sun, upwards.
 */
const fragmentShader = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec3 uPlace;     // the sphere's middle (from the middle of the window, upwards) and radius
  uniform vec2 uSun;       // direction of the sun from the sphere's middle
  uniform float uAspect, uPixel, uTime;
  uniform float uReach;    // how far along the edge the light has come
  uniform float uGlare, uFlare; // strength of the sun, and how far its streak reaches
  uniform float uClose;    // 0 broken arc → 1 closed ring of gold
  uniform float uLevel;

  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(float x) { float i = floor(x), f = x - i; return mix(hash(vec2(i, 3.0)), hash(vec2(i + 1.0, 3.0)), f * f * (3.0 - 2.0 * f)); }
  float piece(float a, float from, float to) { return smoothstep(from, from + 0.035, a) * (1.0 - smoothstep(to - 0.035, to, a)); }

  void main() {
    vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0), q = p - uPlace.xy;
    float r = length(q), d = r - uPlace.z, inward = uSun.x > 0.0 ? -1.0 : 1.0;
    float a = -inward * atan(uSun.x * q.y - uSun.y * q.x, dot(q, uSun)), far = abs(a);
    float outside = smoothstep(-uPixel, uPixel, d);

    // the edge: bright pieces, thin ones and gaps
    float bright = 1.5 * exp(-a * a * 16.0) + 0.06
      + 0.45 * piece(a, 0.2, 0.47) + 1.0 * piece(a, 0.5, 0.79) + 0.3 * piece(a, 0.8, 0.95) + 0.85 * piece(a, 0.98, 1.12) + 0.2 * piece(a, 1.13, 1.7)
      + 0.3 * piece(a, -0.41, -0.18) + 1.5 * piece(a, -0.77, -0.44) + 0.16 * piece(a, -1.32, -0.79) + 0.5 * piece(a, -1.42, -1.33);
    bright *= 0.6 + 0.8 * noise(a * 34.0);
    float wide = 0.0009 + 0.0026 * exp(-a * a * 5.0) + 0.0026 * piece(a, -0.77, -0.44) + 0.0012 * piece(a, 0.5, 0.79);
    float ends = (1.0 - smoothstep(1.45, 1.95, far)) * (1.0 - smoothstep(uReach - 0.3, uReach, far));
    float shut = smoothstep(far * 0.3 - 0.12, far * 0.3 + 0.06, uClose); // it closes from the sun's side round to the other
    bright = mix(bright * ends, 0.85 + 0.25 * cos(a), shut);
    wide = max(mix(wide, 0.0024, shut), uPixel * 0.75);
    float line = exp(-d * d / (wide * wide)) + 0.16 * exp(-abs(d) / 0.006) + outside * 0.025 * exp(-d / 0.03);
    vec3 white = mix(vec3(0.93, 0.96, 1.0), vec3(1.0, 0.66, 0.27), shut);
    vec3 col = white * line * bright * 1.5;

    // sparks where the arc runs out
    for (int i = 0; i < 2; i++) {
      float at = i == 0 ? 1.74 : -1.56, off = length(vec2((a - at) * uPlace.z, d));
      col += white * (exp(-off / 0.0022) * 1.4 + exp(-off / 0.012) * 0.22) * smoothstep(far - 0.1, far + 0.1, uReach) * (1.0 - uClose);
    }

    // the sun itself, and what the lens makes of it
    vec2 g = (p - uPlace.xy - uSun * uPlace.z) * max(1.0, 0.45 / uPlace.z);
    float x = g.x * inward, near = length(g), up = abs(g.y), glare = uGlare;
    col += vec3(1.0, 0.97, 0.93) * glare * (0.0005 / (near * near + 0.00016) + 0.42 * exp(-near / 0.045));
    col += vec3(0.62, 0.5, 0.42) * glare * outside * (0.5 * exp(-near / 0.09) + 0.1 * exp(-near / 0.2));
    col += vec3(0.05, 0.12, 0.42) * glare * (1.0 - outside) * (0.7 * exp(-length(g * vec2(0.75, 1.2)) / 0.11) + 0.07 * exp(-near / 0.3));
    float reach = x > 0.0 ? 0.52 : 0.3;
    vec3 streak = x > 0.0 ? mix(vec3(0.3, 0.85, 1.0), vec3(0.08, 0.24, 1.0), smoothstep(0.05, 0.75, x)) : mix(vec3(0.55, 0.6, 1.0), vec3(0.26, 0.16, 0.95), smoothstep(0.0, 0.3, -x));
    float along = exp(-abs(x) / (reach * max(uFlare, 0.02)));
    col += streak * glare * along * (0.95 * exp(-up / 0.0022) + 0.3 * exp(-up / 0.011) + 0.06 * exp(-up / 0.05));

    col = 1.0 - exp(-col * 1.35);
    // film grain, which also keeps the soft glows free of steps
    float grain = hash(gl_FragCoord.xy + floor(uTime * 14.0) * 17.0) - 0.5;
    col += grain * (0.016 + 0.05 * dot(col, vec3(0.33)) * (1.0 - col.g));
    gl_FragColor = vec4(max(col, 0.0) * uLevel, 0.0);
  }
`;

export function createEclipse() {
  const uniforms = {
    uPlace: { value: new THREE.Vector3(0, 0, .5) }, uSun: { value: new THREE.Vector2(-1, 0) }, uAspect: { value: 1 }, uPixel: { value: .001 }, uTime: { value: 0 },
    uReach: { value: 0 }, uGlare: { value: 0 }, uFlare: { value: 0 }, uClose: { value: 0 }, uLevel: { value: 1 },
  };
  const view = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms, fragmentShader, vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  }));
  view.frustumCulled = false; view.renderOrder = 2;
  return {
    view,
    /** `x`, `y` (from the middle, upwards) and `radius` in pixels of a window `w` by `h`; `sun` is the angle the light comes from. */
    place(x: number, y: number, radius: number, sun: number, w: number, h: number) {
      uniforms.uPlace.value.set(x / h, y / h, radius / h);
      uniforms.uSun.value.set(Math.cos(sun), Math.sin(sun));
      uniforms.uAspect.value = w / h; uniforms.uPixel.value = 1 / h;
    },
    light(level: number, reach: number, glare: number, flare: number, close: number, time: number) {
      view.visible = level > .002;
      uniforms.uLevel.value = level; uniforms.uReach.value = reach; uniforms.uGlare.value = glare; uniforms.uFlare.value = flare; uniforms.uClose.value = close; uniforms.uTime.value = time;
    },
    dispose() { view.geometry.dispose(); view.material.dispose(); },
  };
}
