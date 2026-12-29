import * as THREE from "three";
import { PLINTH, type GlassStage } from "@/lib/glass-stage";

/**
 * What lies behind the black hole on the home page: the camera flies into it, through a dim tunnel of rough stone rings, on through the dark
 * towards a light that sends out beams and gold dust, and into that light, which turns out to fall on white marble veined with gold.
 * From there it goes on past the golden veins into a white room, where the services stand on plinths (lib/glass-shapes.ts draws those).
 *
 * Everything follows `d`, how many window heights the page is into the team's section (components/sections/team-section.tsx); it starts at
 * -1, while the section before leaves. Lengths are in radii of the tunnel, and a length of 1 at a distance of 1 is as high as the window.
 */
export const TEAM = {
  /** The marble has come out of the light, and the words on it: from, to. */
  words: [3.6, 4.1],
  /** They leave again, and the camera sets off. */
  away: [4.95, 5.3],
  /** How far the section itself reaches. */
  end: 6.6,
  /** The section with the services lies over the last part of it: where it starts, when its words come, how long it stays. */
  room: { from: 5.6, words: [6.6, 7], to: 8.2 },
} as const;

/** Where the room's lines run together, below the middle of the window and in heights of it; the plinths' distance from the camera at the end. */
const LEVEL = .08, PLINTHS = .7;

const RINGS = 4, APART = 3.1; // stone rings, and from the start of one to the next
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ramp = (v: number, a: number, b: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** How far the camera has come; the mouth of the tunnel is `mouth` away at the start, the light much further. */
function flight(d: number, mouth: number) {
  const inside = .4, through = RINGS * APART - .6, light = mouth + through + 14;
  let at: number;
  if (d < .15) { const t = clamp((d + 1) / 1.15), end = 1.15 * (through - inside) / 1.4; at = (mouth + inside) * t * t * (3 - 2 * t) + end * t * t * (t - 1); } // arrives at the pace of the tunnel
  else if (d < 1.55) at = mouth + inside + (through - inside) * (d - .15) / 1.4;
  else { const t = clamp((d - 1.55) / 1.75), far = light - mouth - through; at = light - far * Math.pow(.4 / far, .33 * t + .67 * t * t); }
  return { at, light: light - at };
}

const vertexShader = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const fragmentShader = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uGas;      // lib/black-hole.ts: r thin arcs, g threads, b clouds, a stone; across is the angle
  uniform sampler2D uMarble, uVeins; // the slab; a web of gold on white
  uniform float uAspect, uPixel, uTime;
  uniform float uIn;           // how far the camera is past the mouth
  uniform float uLight;        // distance to the light
  uniform float uLit;          // how much of it reaches here
  uniform float uBeams, uWhite, uStone;
  uniform float uFly, uRoom, uBack; // way past the veins, how much of the room shows, and how far the camera still has to go in it
  uniform float uFloor;
  uniform vec3 uPlinth[3];     // middle of its foot, and its width
  uniform float uEdge, uShift; // where the marble ends, from the top of the window, and how far it has moved up
  uniform float uLoaded;
  uniform vec2 uSway;
  const float TAU = 6.2831853;
  const float APART = ${APART.toFixed(2)};

  float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  vec4 grit(vec2 at, vec4 slope) { return textureGrad(uGas, at, slope.xy, slope.zw); }

  // rays in n directions: x cold light, y warm light
  vec2 rays(float a, float r, float n, float seed, float thin) {
    float c = (a / TAU + 0.5) * n, id = floor(c), h = hash(id + seed), h2 = hash(id * 1.7 + seed + 9.0), h3 = hash(id * 2.3 + seed + 31.0);
    float off = abs(fract(c) - 0.3 - 0.4 * h) / n * TAU;           // radians from the middle of the ray
    float wide = (thin * (0.25 + 2.2 * h2 * h2 * h2 * h2) + 0.0009 / r);
    float ray = exp(-off * off / (wide * wide));
    float from = 0.02 + 0.5 * h3 * h3, l = log(r);
    ray *= smoothstep(from * 0.6, from, r) * (0.35 + 0.65 * smoothstep(-0.4, 0.9, sin(l * (2.0 + 3.0 * h) - uIn * (0.5 + 0.5 * h3) - uTime * 0.35 + h * 40.0)));
    ray *= (0.12 + 1.5 * h2 * h2) * exp(-r * (0.5 + 1.8 * h3));
    return h3 > 0.62 ? vec2(0.12, 1.0) * ray : vec2(1.0, 0.0) * ray;
  }
  // sparks drawn out by the speed
  float sparks(float a, float r, float n, float seed) {
    float c = (a / TAU + 0.5) * n, id = floor(c), v = log(r) * 3.2 - uIn * 0.42 - uTime * 0.1 + hash(id + seed) * 20.0, row = floor(v);
    float h = hash(id * 3.1 + row * 17.7 + seed), y = fract(v);
    float off = abs(fract(c) - 0.5) / n * TAU * r;
    return step(0.8, h) * smoothstep(0.0, 0.08, y) * smoothstep(0.12 + 0.5 * hash(h * 91.0), 0.06, y) * smoothstep(0.0012 + 0.0045 * r * hash(h * 37.0), 0.0004, off);
  }

  vec2 onSlab(vec2 p) {
    bool tall = uAspect < 1.0;
    vec2 q = tall ? p.yx : p;                                       // an upright window sees it turned
    float across = tall ? 1.0 / uAspect : uAspect, k = (tall ? uAspect : 1.0) * max(1.0, across / 1.6) * (1.0 + 0.22 * (1.0 - uStone));
    return 0.5 + q / (vec2(1.6, 1.0) * k);
  }
  vec3 slab(sampler2D stone, vec2 at, out float gold) {
    vec3 c = texture2D(stone, at).rgb;
    float top = max(c.r, max(c.g, c.b)), low = min(c.r, min(c.g, c.b));
    gold = smoothstep(0.17, 0.34, (top - low) / max(top, 0.01));
    return c;
  }
  vec3 marble(vec2 p, out float gold) { return slab(uMarble, onSlab(p), gold); }

  // one sheet of golden veins, z away; a: how much of it is there
  vec4 veins(vec2 p, float z, float n) {
    float a = n * 2.1, c = cos(a), s = sin(a), g, g1, g2;
    vec2 q = mat2(c, s, -s, c) * p * vec2(mod(n, 2.0) < 0.5 ? 1.0 : -1.0, 1.0);
    q = mix(p, q, step(0.5, n)) * z;
    float e = max(uPixel * 1.5 * z, 0.0008);
    vec2 at = onSlab(q), rim = abs(at - 0.5) * 2.0;
    vec3 col = slab(uVeins, at, g);
    rim *= rim; rim *= rim;
    g *= smoothstep(1.0, 0.7, rim.x + rim.y);                    // each sheet is a ring around the way ahead
    float l = dot(col, vec3(0.34));
    vec2 tilt = vec2(dot(slab(uVeins, onSlab(q + vec2(e, 0.0)), g1), vec3(0.34)) - l, dot(slab(uVeins, onSlab(q + vec2(0.0, e)), g2), vec3(0.34)) - l);
    float shine = pow(max(dot(normalize(vec3(-tilt * 2.4, 1.0)), normalize(vec3(0.3 - p.x * 0.6, 0.5 - p.y * 0.6, 1.6))), 0.0), 18.0);
    col *= 0.8 + 0.8 * shine;
    float far = smoothstep(1.3, 3.6, z);                           // it comes out of the white
    return vec4(mix(col * vec3(1.04, 1.0, 0.92), vec3(1.0, 0.985, 0.96), far * 0.9), g * smoothstep(0.05, 0.3, z) * (1.0 - far));
  }

  vec3 room(vec2 q) {
    vec2 v = q + vec2(0.0, ${LEVEL.toFixed(3)});
    float wide = 0.43 * uAspect, high = 0.45;
    float back = 1.0 + uBack, side = wide / max(abs(v.x), 1e-4), under = uFloor / max(-v.y, 1e-4), over = high / max(v.y, 1e-4);
    float t = min(min(back, side), min(under, over)), z = t - uBack;
    vec3 at = vec3(v * t, z);
    float soft = uPixel * t * 1.5, c;
    float corner = exp(-(wide - abs(at.x)) * 14.0) + exp(-(1.0 - z) * 14.0), foot = exp(-(at.y + uFloor) * 16.0);
    if (t == under) {
      // polished: the wall and its light stand in it
      c = 0.915 + 0.05 * smoothstep(1.0, 0.45, z) - 0.03 * corner;
      c += 0.035 * exp(-pow(at.x / (wide * 0.55), 2.0));
      c += 0.03 * smoothstep(0.5, 1.0, sin((abs(at.x) - wide) * 24.0 + z * 3.0)) * smoothstep(0.5 * wide, wide, abs(at.x));
    } else if (t == over) {
      float slot = abs(at.x) - (wide - 0.13), d = max(abs(slot) - 0.05, z - 0.86);
      c = 0.955 - 0.03 * corner;
      c = mix(c, 0.80, smoothstep(0.03 + soft, 0.0, d) * step(0.0, d) * 0.8);
      c = mix(c, 1.0, smoothstep(soft, -soft, d));
    } else if (t == side) {
      c = 0.915 - 0.05 * exp(-(1.0 - z) * 9.0) - 0.035 * foot;
      float beam = at.y * 1.15 + z * 0.62;                          // sun through the skylights
      float sun = smoothstep(0.16, 0.26, beam) * smoothstep(0.42, 0.36, beam) + 0.75 * smoothstep(0.52, 0.58, beam) * smoothstep(0.72, 0.62, beam);
      c += 0.085 * sun * smoothstep(-uFloor, 0.08, at.y);
    } else {
      c = 0.945 + 0.04 * exp(-dot(at.xy / vec2(wide * 0.75, 0.4), at.xy / vec2(wide * 0.75, 0.4))) - 0.022 * (exp(-(wide - abs(at.x)) * 12.0) + foot);
    }
    vec3 col = vec3(c, c, c + 0.003);
    float near = ${PLINTHS.toFixed(2)} / (${PLINTHS.toFixed(2)} + uBack);
    for (int i = 0; i < 3; i++) {                                   // what the plinths do to the floor
      vec2 d = (v - (uPlinth[i].xy + vec2(0.0, ${LEVEL.toFixed(3)})) * near) / max(uPlinth[i].z * near, 1e-4);
      col *= 1.0 - (0.34 * exp(-d.x * d.x * 4.2 - d.y * d.y * 260.0) + 0.1 * exp(-d.x * d.x * 2.4 - d.y * d.y * 40.0)) * step(1e-3, uPlinth[i].z);
      float gleam = step(d.y, 0.0) * exp(d.y * 3.2) * smoothstep(0.0, -0.05, d.y) * step(1.0, uAspect);
      col = mix(col, vec3(1.0, 0.955, 0.87), 0.55 * gleam * exp(-d.x * d.x * 26.0) * (0.75 + 0.25 * sin(d.x * 34.0)));
    }
    return min(col, 1.0);
  }

  void main() {
    vec2 screen = (vUv - 0.5) * vec2(uAspect, 1.0), p = screen - uSway;
    float r = max(length(p), 1e-3), a = atan(p.y, p.x);
    vec3 col = vec3(0.0);
    float cover = 1.0;

    if (uStone < 0.999) {
      float warm = smoothstep(-0.75, 0.6, cos(a - 0.45));          // copper light on the right, cold on the lower left
      vec3 tint = mix(vec3(0.24, 0.43, 0.56), vec3(1.0, 0.47, 0.2), warm);
      float size = 0.9 / uLight, glow = uLit * (0.5 + 0.5 * smoothstep(0.02, 0.09, size));

      // the wall seen here, and which ring it belongs to
      float away = 1.0 / r, deep = uIn + away, k = floor(deep / APART), f = deep - k * APART;
      vec4 slope = vec4(-p.y / (TAU * r * r), -0.3 * p.x / (r * r * r), p.x / (TAU * r * r), -0.3 * p.y / (r * r * r)) * uPixel;
      vec4 broad = slope * vec4(1.0, 0.25, 1.0, 0.25);
      float turn = a / TAU;
      float torn = grit(vec2(turn + k * 0.31, 0.2 + k * 0.17), vec4(0.0008)).b, torn2 = grit(vec2(turn * 2.0 + k * 0.13, 0.7 + k * 0.29), vec4(0.0008)).b;
      float chip = grit(vec2(turn + k * 0.23, 0.4 + k * 0.21), vec4(0.0012)).a;
      float from = 0.03 + 0.08 * torn + 0.05 * chip, to = 1.72 + 0.16 * torn - 0.07 * torn2 - 0.09 * chip;
      vec3 haze = mix(vec3(0.012, 0.045, 0.055), vec3(0.03, 0.02, 0.018), warm) * (0.35 + 1.2 * exp(-r * 1.6)) * glow;
      cover = smoothstep(-0.02, 0.05, deep - from);
      if (k >= 0.0 && k < ${RINGS.toFixed(1)}) {
        vec4 g = grit(vec2(turn, deep * 0.3), slope), up = grit(vec2(turn + 0.0008, deep * 0.3 + 0.003), slope), wide = grit(vec2(turn * 3.0 + k * 0.4, deep * 0.075), broad);
        vec4 g2 = grit(vec2(turn * 3.0, deep * 0.9 + 0.3), slope * 3.0), up2 = grit(vec2(turn * 3.0 + 0.0012, deep * 0.9 + 0.304), slope * 3.0); // the grain close by
        float stone = (0.25 + 0.75 * wide.b + 0.3 * g.b) * (0.4 + 0.75 * g.a) * (0.65 + 0.5 * g2.a);
        float relief = 1.0 + 4.5 * (g.a - up.a) + 2.6 * (g2.a - up2.a) + 0.6 * (g.r - up.r);  // what faces the light catches it
        float on = smoothstep(from, from + 0.05, f) * smoothstep(to, to - 0.07, f);
        float ahead = max(uLight - away, 0.6);
        float light = glow * (0.32 + 2.6 / (1.0 + ahead * 0.22)) * (0.35 + 0.65 * smoothstep(0.0, 1.6, f)) * smoothstep(0.12, 0.85, away + 0.1);
        vec3 wall = mix(tint, vec3(1.0, 0.62, 0.38), 0.35 * smoothstep(7.0, 2.0, ahead)) * stone * max(relief, 0.08) * light * 1.5;
        wall += tint * vec3(1.0, 0.85, 0.7) * g.r * g.r * light * 0.3;
        float lip = exp(-abs(f - to + 0.06) * 26.0) + 0.7 * exp(-abs(f - from - 0.05) * 30.0);  // its broken rims
        wall += mix(tint, vec3(1.0, 0.8, 0.62), 0.4) * lip * light * (0.2 + 1.1 * chip) * 0.8;
        col = mix(haze, wall, on);
        // the front of the next ring stands in the gap
        float next = (k + 1.0) * APART - uIn, rho = r * next;
        if (k + 1.0 < ${RINGS.toFixed(1)} && f > to - 0.1) {
          float torn3 = grit(vec2(turn + (k + 1.0) * 0.31, 0.2 + (k + 1.0) * 0.17), vec4(0.0008)).b, thick = 0.05 + 0.2 * torn3;
          float reach = max(uLight - next, 0.6), l2 = glow * (0.3 + 2.2 / (1.0 + reach * 0.22));
          vec4 e = grit(vec2(turn * 1.0 + k * 0.2, log(max(rho, 1.0)) * 0.9 + k * 0.2), slope * 2.0);
          float face = smoothstep(0.98, 1.0, rho) * smoothstep(1.0 + thick, 1.0 + thick * 0.8, rho);
          col = mix(col, tint * (0.1 + 0.3 * e.b + 0.3 * e.r * e.r) * (0.4 + 1.2 * e.a) * l2 * 0.95 + tint * exp(-(rho - 1.0) * 60.0) * l2 * 0.6, face);
          col += tint * e.g * smoothstep(1.55, 1.0, rho) * smoothstep(0.98, 1.05, rho) * l2 * 0.95; // threads torn loose
        }
      } else if (k >= ${RINGS.toFixed(1)}) col = haze;

      // beams, once the light stands clear
      if (uBeams > 0.001) {
        float slow = a + uTime * 0.004;
        slow = mod(slow + 3.14159265, TAU) - 3.14159265;
        vec2 b = rays(slow, r, 46.0, 3.0, 0.012) + rays(slow, r, 90.0, 57.0, 0.005) * 0.85 + rays(slow, r, 170.0, 131.0, 0.0022) * 0.7;
        for (int i = 0; i < 2; i++) {                                 // two broad shafts
          float off = abs(mod(slow - (i == 0 ? 1.08 : -2.02) + 3.14159265, TAU) - 3.14159265);
          b.x += smoothstep(0.055, 0.045, off) * (0.55 + 0.45 * smoothstep(0.05, 0.0, off)) * 0.42 * exp(-r * 0.75) * smoothstep(0.02, 0.16, r);
        }
        float close = 1.0 + 0.9 * exp(-r * 6.0);
        col += (vec3(0.42, 0.58, 0.76) * b.x + vec3(1.0, 0.52, 0.24) * b.y) * uBeams * close * 0.95;
        col += vec3(1.0, 0.6, 0.3) * (sparks(a, r, 120.0, 5.0) + sparks(a, r, 210.0, 77.0) * 0.8) * uBeams * exp(-r * 1.1) * 1.1;
        float mist = texture2D(uGas, p * 0.16 + vec2(uTime * 0.002, 0.3)).b;
        col += vec3(0.035, 0.055, 0.085) * mist * mist * uBeams * smoothstep(0.05, 0.6, r);
      }
      // the light itself
      col += vec3(1.0, 0.56, 0.3) * glow * (mix(0.8, 1.7, uBeams) * pow(size * mix(1.0, 0.5, uBeams) / (r + size * 0.3), 1.8) + 0.12 * exp(-r * 3.0) * (1.0 + 2.0 * uBeams));
      col += vec3(1.0, 0.93, 0.84) * uLit * 5.0 * smoothstep(size * mix(1.12, 0.85, uBeams), size * mix(0.86, 0.05, uBeams), r); // a disc from afar, a star once its beams show
      col += vec3(1.0, 0.84, 0.66) * uWhite * uWhite * 6.0 * exp(-r * 2.2 * (1.0 - uWhite)); // it floods the view
      col = 1.0 - exp(-col * 1.25);
      col = mix(col, vec3(1.0, 0.985, 0.96), uWhite * uWhite * uWhite);
    }

    if (uStone > 0.001) {
      vec2 q = screen - vec2(0.0, uShift);
      float gold, g2, g3, near = max(1.0 - uFly, 0.0);
      q *= max(near, 0.02);
      vec3 c = marble(q, gold);
      float e = max(uPixel * 1.5, 0.0012), l = dot(c, vec3(0.34));
      vec2 tilt = vec2(dot(marble(q + vec2(e, 0.0), g2), vec3(0.34)) - l, dot(marble(q + vec2(0.0, e), g3), vec3(0.34)) - l);
      vec3 n = normalize(vec3(-tilt * 2.4, 1.0));
      vec2 lamp = vec2(0.55 * sin(uTime * 0.23), 0.35 + 0.25 * cos(uTime * 0.17)) - q;
      vec3 h = normalize(vec3(lamp * 0.9, 1.1) + vec3(0.0, 0.0, 1.0));
      float shine = pow(max(dot(n, h), 0.0), 26.0);
      c *= mix(1.0, 0.78 + 0.95 * shine, gold);
      c += vec3(1.0, 0.84, 0.5) * gold * pow(shine, 3.0) * 0.4;
      c *= 1.04 - 0.16 * dot(screen, screen) / (0.25 + 0.25 * uAspect * uAspect) * uStone;
      // on the way past the veins the stone brightens away and only the gold stays
      float bare = smoothstep(0.0, 0.62, uFly);
      float come = smoothstep(0.0, 1.0, uStone * 1.7 - 0.7 * exp(-dot(screen, screen) * 3.0)) * uLoaded; // it clears from the outside in
      col = mix(uStone < 0.999 ? col : vec3(1.0, 0.985, 0.96), c, come);

      if (uFly > 0.0) {
        vec3 beyond = vec3(1.0, 0.985, 0.96);
        if (uRoom > 0.0) beyond = mix(beyond, room(screen - vec2(0.0, uShift)), uRoom);
        for (int i = 6; i > 0; i--) {
          float z = 1.0 + 0.62 * float(i) - uFly;
          if (z < 0.05 || z > 3.6) continue;
          vec4 leaf = veins(screen, z, float(i));
          beyond = mix(beyond, leaf.rgb, leaf.a);
        }
        col = mix(beyond, col, max(1.0 - bare, gold * smoothstep(0.03, 0.25, near)));
      }

      // the room ends in a gold edge
      float under = (0.5 - screen.y) - uEdge;
      if (uEdge < 0.9999) {
        float px = uPixel, rim = smoothstep(-0.005 - px, -0.005, under);
        vec3 leaf = vec3(0.86, 0.6, 0.24) * (0.45 + 1.1 * texture2D(uGas, vec2(screen.x * 1.7, 0.52)).b);
        col = mix(col, leaf, rim);
        cover = smoothstep(px, -px, under);
        // and throws a shadow on what comes after
        float shadow = 0.55 * exp(-max(under, 0.0) * 22.0);
        col *= cover;
        cover = cover + (1.0 - cover) * shadow;
        gl_FragColor = vec4(col, cover);
        return;
      }
    }
    col += (hash(dot(gl_FragCoord.xy, vec2(0.0129898, 0.078233)) + fract(uTime)) - 0.5) / 170.0;
    gl_FragColor = vec4(max(col, 0.0) * cover, cover);
  }
`;

/** `gas` is the picture of threads and clouds the black hole paints. */
export function createTunnel(gas: THREE.Texture, grains: number) {
  const blank = new THREE.DataTexture(new Uint8Array([240, 238, 236, 255]), 1, 1), plinths = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  blank.needsUpdate = true;
  let marble: THREE.Texture | undefined, veins: THREE.Texture | undefined, gone = false;
  const uniforms = {
    uGas: { value: gas }, uMarble: { value: blank as THREE.Texture }, uVeins: { value: blank as THREE.Texture }, uAspect: { value: 1 }, uPixel: { value: .001 }, uTime: { value: 0 }, uIn: { value: 0 }, uLight: { value: 30 },
    uLit: { value: 0 }, uBeams: { value: 0 }, uWhite: { value: 0 }, uStone: { value: 0 }, uEdge: { value: 1 }, uShift: { value: 0 }, uLoaded: { value: 0 }, uFly: { value: 0 }, uRoom: { value: 0 }, uBack: { value: 3 }, uFloor: { value: .17 }, uPlinth: { value: plinths }, uSway: { value: new THREE.Vector2() },
  };
  const screen = new THREE.PlaneGeometry(2, 2);
  const view = new THREE.Mesh(screen, new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  view.frustumCulled = false; view.renderOrder = 5;

  // gold dust that drifts by: sharp in the distance, large and soft close to the eye
  const own = new Float32Array(grains * 4);
  for (let i = 0; i < own.length; i++) own[i] = Math.random();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(grains * 3), 3));
  geometry.setAttribute("aOwn", new THREE.BufferAttribute(own, 4));
  const goldUniforms = { ...uniforms, uGold: { value: 0 }, uHigh: { value: 900 } };
  const gold = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: goldUniforms, transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec4 aOwn;
      uniform float uAspect, uIn, uTime, uGold, uHigh, uWhite;
      uniform vec2 uSway;
      varying vec4 vCol;
      varying float vSoft;
      void main() {
        float z = 9.0 * fract(aOwn.x - uIn * 0.075 - uTime * 0.012) + 0.12;
        float a = aOwn.y * 6.2831853 + 0.12 * sin(uTime * 0.2 + aOwn.w * 30.0), out1 = 0.07 + 1.5 * aOwn.z * aOwn.z;
        vec2 p = uSway + vec2(cos(a), sin(a)) * out1 / z;
        gl_Position = vec4(p * vec2(2.0 / uAspect, 2.0), 0.0, 1.0);
        float size = (0.0035 + 0.02 * pow(aOwn.w, 5.0)) / z;
        vSoft = smoothstep(0.012, 0.045, size);
        gl_PointSize = clamp(size * uHigh, 1.5, 0.11 * uHigh);
        float light = smoothstep(9.0, 6.0, z) * smoothstep(0.12, 0.5, z) * mix(0.95, 0.3, vSoft) * (0.7 + 0.3 * sin(uTime * (0.6 + aOwn.y) + aOwn.w * 40.0));
        vCol = vec4(mix(vec3(1.0, 0.5, 0.18), vec3(1.0, 0.8, 0.46), fract(aOwn.w * 7.7)), light * uGold);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uWhite;
      varying vec4 vCol;
      varying float vSoft;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = mix(smoothstep(1.0, 0.1, r), smoothstep(1.0, 0.9, r) * (0.75 + 0.25 * r), vSoft) * vCol.a;
        if (a < 0.004) discard;
        // it glows in the dark, and is metal against the white
        gl_FragColor = vec4(mix(vCol.rgb, vec3(0.8, 0.55, 0.2), uWhite) * a, a * uWhite);
      }`,
  }));
  gold.frustumCulled = false; gold.renderOrder = 6;
  view.visible = gold.visible = false;

  return {
    view, gold,
    /** Fetches the marble and its veins before they are needed. */
    prepare() {
      if (marble) return;
      marble = new THREE.TextureLoader().load("/services/marble-gold.webp", (picture) => {
        if (gone) return;
        uniforms.uMarble.value = picture; uniforms.uLoaded.value = 1;
      });
      marble.anisotropy = 4;
      veins = new THREE.TextureLoader().load("/services/gold-veins.webp", (picture) => { if (!gone) uniforms.uVeins.value = picture; });
    },
    /**
     * `radius` is the black hole's, for a window `w` by `h`; `bottom` how far the end of the
     * room is below the window's top and `gone` how far it has moved up, all in pixels.
     * Returns how many times larger the hole looks by now, and whether anything but the tunnel can still be seen.
     */
    update(d: number, radius: number, w: number, h: number, bottom: number, gone: number, time: number, services: GlassStage | null) {
      const on = d > -1 && bottom > -.1 * h && radius > 0;
      view.visible = on;
      if (!on) { gold.visible = false; return { grown: 1, alone: false }; }
      this.prepare();
      const mouth = h / radius, { at, light } = flight(d, mouth), left = mouth - at;
      uniforms.uAspect.value = w / h; uniforms.uPixel.value = 1 / h; uniforms.uTime.value = time;
      uniforms.uIn.value = at - mouth + ramp(d, TEAM.away[0], TEAM.room.words[1]) * 14; uniforms.uLight.value = light;
      uniforms.uLit.value = ramp(d, -.75, .3);
      uniforms.uBeams.value = ramp(d, 1.15, 2.1);
      uniforms.uWhite.value = ramp(d, 2.75, 3.2);
      uniforms.uStone.value = ramp(d, 3.1, 3.95);
      const sway = ramp(d, .1, .8) * (1 - ramp(d, 2, 3)) * .035;
      uniforms.uSway.value.set(Math.sin(at * .33) * sway, Math.cos(at * .27) * sway);
      uniforms.uEdge.value = Math.min(1, bottom / h);
      uniforms.uShift.value = Math.max(0, gone / h);

      // past the veins into the room; the plinths come nearer with it
      const go = ramp(d, TEAM.away[0] + .1, TEAM.room.words[1]), back = 2.6 * (1 - go), show = ramp(go, .42, .85);
      uniforms.uFly.value = go * 4.9; uniforms.uBack.value = back; uniforms.uRoom.value = show;
      if (services) {
        services.near = PLINTHS / (PLINTHS + back); services.level = h * (.5 + LEVEL);
        services.shown.fill(show);
        let foot = 0;
        services.windows.forEach((b, i) => {
          const y = b.y + b.size * PLINTH.foot;
          foot = Math.max(foot, y / h);
          plinths[i].set((b.x - w / 2) / h, .5 - y / h, b.size * PLINTH.wide / h);
        });
        uniforms.uFloor.value = Math.max(.06, (foot - .5 - LEVEL) * PLINTHS);
      }
      goldUniforms.uGold.value = ramp(d, .7, 1.7) * (1 - ramp(d, 3.2, 3.7)) + .9 * ramp(d, 5.05, 5.5) * (1 - ramp(d, 6.1, 6.6)); goldUniforms.uHigh.value = h;
      gold.visible = goldUniforms.uGold.value > .002;
      return { grown: left > .08 ? mouth / left : Infinity, alone: left < .08 && bottom >= h };
    },
    /** Points are sized in the canvas's own pixels. */
    set ratio(pixels: number) { goldUniforms.uHigh.value *= pixels; },
    dispose() { gone = true; blank.dispose(); marble?.dispose(); veins?.dispose(); screen.dispose(); geometry.dispose(); (view.material as THREE.Material).dispose(); (gold.material as THREE.Material).dispose(); },
  };
}
