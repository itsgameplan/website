"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { LOADER_PIVOT, VAULT_BARS, type FormName } from "@/lib/morph-shapes";
import { loadShapes, type SceneShapes } from "@/lib/scene-shapes";
import { drawSurveyMap } from "@/lib/survey-map";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createMomentumStage } from "@/components/ui/momentum-stage";
import { createSolidForms } from "@/components/ui/solid-forms";
import { glassStage, type GlassStage } from "@/lib/glass-stage";
import { canDraw, renderLevel, tuned } from "@/lib/render-quality";
import { openWall } from "@/components/ui/page-split";

const FORMS: FormName[] = ["origin", "sports", "loader", "vault"];
/**
 * Scroll story: fiber stream (home) → glass windows (process, drawn by lib/glass-shapes.ts) → loader (ventures / Cairo Tech) → vault (advisory)
 * → Momentum → sport balls (about). All sections also drive the background palette.
 */
const SECTION_IDS = ["home", "process", "ventures", "advisory", "momentum", "about", "apply"];
const WINDOWS = 1;
const LOADER = 2;
const VAULT = 3;
const MOMENTUM = 4;
const SPORTS = 5;

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (v: number) => v * v * (3 - 2 * v);
const damp = (current: number, target: number, lambda: number, dt: number) => current + (target - current) * (1 - Math.exp(-lambda * dt));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Per-form framing. `x` is a fraction of the visible half-width (0 = centre,
 * positive = right). Portrait screens always centre the object.
 */
const POSE = [
  { rx: 0.12, ry: 0.0, x: 0, scale: 1.0 },     // fiber stream
  { rx: 0.2, ry: -0.62, x: -0.1, scale: 1.0 }, // loader
  { rx: 0.06, ry: 0.0, x: 0, scale: 1.08 },    // vault
];
/** Middle of the bucket mouth, in the loader design space (the point the loader drives at the camera). */
const BUCKET_MOUTH: [number, number] = [1.98, -0.2];
/** English (copy on the left): the loader sits right of centre, between the copy and the survey drawing. */
const LOADER_X_LTR = 0.16;
const SPORTS_POSE = { rx: 0.1, ry: -0.28, x: 0.44, scale: 0.92 }; // balls, on the right
/** Void palette per section (same order as SECTION_IDS): gradient top, gradient bottom, light-beam colour. */
const PALETTES: [number, number, number][] = [
  [0x10263b, 0x05090f, 0x2f5fbf], // home — midnight, navy blue light
  [0x22163a, 0x08060f, 0xc4a2ff], // process — violet void
  [0x1f1d19, 0x0c0b09, 0xf2b632], // ventures (Cairo Tech) — charcoal survey map, site-yellow light
  [0x17130c, 0x050403, 0xe8b45a], // advisory (vault, ASL) — black lacquer, art deco gold
  [0x1b2a4c, 0x070a16, 0xa9c2f0], // momentum — periwinkle void, soft blue light
  [0x0f2c42, 0x050d16, 0x8ccfff], // about (sport balls) — deep ocean, cool light
  [0x3d150b, 0x100503, 0xff8a5a], // apply — ember
];

/**
 * Light-ray layout: four rays per section, six random numbers per ray (origin x, origin y, angle,
 * width, intensity, reach). They used to be hashed in the fragment shader with
 * fract(sin(n) * 43758.5453), which magnifies the last bits of sin() ten-thousand-fold: a GPU that
 * does not return bit-identical sin() on every frame redrew all the rays somewhere else for a
 * frame, which showed as flicker. These are the values that hash gave, frozen, so every device
 * draws the same steady rays.
 */
const RAYS_PER_SET = 4;
const RAY_RANDOM: number[][] = [
  // home
  [0.70702, 0.13073, 0.71093, 0.19531, 0.55859, 0.01172], [0.74999, 0.39453, 0.03125, 0.53515, 0.33984, 0.3789],
  [0.94824, 0.30468, 0.51952, 0.37109, 0.93163, 0.71093], [0.00391, 0.94824, 0.62499, 0.63532, 0.66405, 0.03417],
  // process
  [0.98436, 0.48437, 0.7578, 0.25487, 0.49218, 0.31737], [0.23437, 0.69725, 0.84764, 0.791, 0.78124, 0.76952],
  [0.79882, 0.30468, 0.78954, 0.02734, 0.06151, 0.125], [0.4121, 0.35351, 0.85155, 0.86131, 0.98045, 0.44286],
  // ventures (Cairo Tech)
  [0.78124, 0.53466, 0.15234, 0.40429, 0.62108, 0.94725], [0.08984, 0.88671, 0.89256, 0.26953, 0.01953, 0.17187],
  [0.15136, 0.77343, 0.66699, 0.65624, 0.44921, 0.91991], [0.71874, 0.38867, 0.44921, 0.9558, 0.66405, 0.53075],
  // advisory (vault, ASL)
  [0.90624, 0.19823, 0.26953, 0.23314, 0.3125, 0.03808], [0.01562, 0.91014, 0.98827, 0.78905, 0.35156, 0.27734],
  [0.22448, 0.14453, 0.15917, 0.17968, 0.28515, 0.70311], [0.15234, 0.55663, 0.24218, 0.01024, 0, 0.76514],
  // momentum
  [0.53124, 0.31054, 0.58202, 0.44738, 0.46874, 0.58983], [0.12109, 0.26562, 0.84764, 0.17187, 0.04297, 0.6328],
  [0.86865, 0.87499, 0.22656, 0.94139, 0.34374, 0.1914], [0.82811, 0.40429, 0.30468, 0.96092, 0.19531, 0.65464],
  // about (sport balls)
  [0.39453, 0.85936, 0.26171, 0.02636, 0.1289, 0.43799], [0.33984, 0.88475, 0.27343, 0.62108, 0.125, 0.07422],
  [0.02831, 0.92967, 0.95605, 0.36328, 0.07617, 0.36718], [0.95311, 0.58983, 0.2539, 0.71483, 0.78124, 0.80005],
  // apply
  [0.42187, 0.24609, 0.49218, 0.31346, 0.98827, 0.21922], [0.02344, 0.65038, 0.04687, 0.81444, 0.86717, 0.05078],
  [0.99316, 0.79686, 0.04834, 0.78124, 0.79199, 0.68749], [0.77538, 0.42187, 0.87889, 0.5664, 0.32421, 0.92186],
];
/**
 * Writes one section's rays into the shader's uRays array, two vec4 per ray:
 * (origin x as a fraction of the aspect, origin y, angle, width) and (intensity, extra reach, seed, flicker rate).
 */
function writeRaySet(out: Float32Array, slot: number, set: number) {
  const k = Math.min(Math.max(set, 0), RAY_RANDOM.length / RAYS_PER_SET - 1);
  for (let j = 0; j < RAYS_PER_SET; j++) {
    const r = RAY_RANDOM[k * RAYS_PER_SET + j];
    out.set([
      (r[0] - 0.5) * 1.7, 0.6 + r[1] * 0.3, (r[2] - 0.5) * 1.1, 0.022 + r[3] * 0.06,
      0.55 + r[4] * 0.6, r[5] * 0.4, k * 11 + j * 3.7 + 1, 0.35 + r[0] * 0.3,
    ], (slot * RAYS_PER_SET + j) * 8);
  }
}

/* ------------------------------------------------------------------ */
/* Background: coloured void + a distinct set of light rays per section */
/* ------------------------------------------------------------------ */

const backgroundVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const backgroundFragment = /* glsl */ `
  precision highp float;
  uniform vec3 uTop;
  uniform vec3 uBottom;
  uniform vec3 uBeam;
  uniform vec2 uFocus;
  uniform float uFocusAmount;
  uniform float uAspect;
  uniform float uTime;
  uniform float uScroll;
  uniform vec4 uRays[16];      // the outgoing section's four rays, then the incoming one's (see writeRaySet)
  uniform float uRayMix;       // 0 = only the outgoing set, 1 = only the incoming set
  uniform sampler2D uMap;      // Cairo Tech survey map (R lines, G labels, B grid)
  uniform vec4 uMapRect;       // section rect on screen: x, y (from top), w, h — fractions of the viewport
  uniform float uMapOn;
  uniform float uMapReveal;
  uniform float uMapLabels;
  uniform float uDeco;         // vault section art deco weight
  uniform float uDecoT;        // scroll position driving the art deco motion
  uniform sampler2D uLogo;     // ASL lockup (white, alpha)
  uniform vec4 uLogoRect;      // where it sits on screen: x, y (from top), w, h — fractions of the viewport
  uniform float uLogoAmt;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  // haze: 3 octaves are visually identical to 4 at this low frequency, for a quarter less work per pixel
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 3; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return v + 0.03125; // keeps the 4-octave mean brightness
  }
  // beam dust only modulates brightness slightly: 2 octaves are enough
  float fbm2(vec2 p) { return 0.5 * noise(p) + 0.25 * noise(p * 2.03 + 17.1) + 0.09375; }

  // A soft volumetric shaft entering from above the frame; 'reach' is how far down it has struck.
  float beam(vec2 p, vec2 origin, float angle, float width, float seed, float rate, float reach) {
    vec2 d = vec2(sin(angle), -cos(angle));
    vec2 rel = p - origin;
    float along = dot(rel, d);
    float across = dot(rel, vec2(-d.y, d.x));
    float w = width * (1.0 + along * 0.55);
    float shaft = exp(-(across * across) / (w * w));
    float core = exp(-(across * across) / (w * w * 0.08)) * 0.35;
    float falloff = smoothstep(-0.05, 0.3, along) * exp(-max(along, 0.0) * 0.4);
    float strike = 1.0 - smoothstep(reach - 0.45, reach, along);
    // most of the screen is outside any given shaft: skip the noise there (it would add < 1/255)
    float lit = (shaft + core) * falloff * strike;
    if (lit < 0.002) return 0.0;
    float dust = 0.55 + 0.45 * fbm2(vec2(across * 7.0 + seed, along * 1.6 - uTime * 0.07 + uScroll * 0.6));
    float flicker = 0.8 + 0.2 * sin(uTime * rate + seed * 4.0);
    return lit * dust * flicker;
  }

  // Each section owns four rays with their own origins, angles and widths; the layout comes in as
  // uniforms (never hashed here: see RAY_RANDOM). 'first' is where the set starts in uRays.
  float beamSet(vec2 p, int first, float w) {
    if (w < 0.002) return 0.0;
    float reach = mix(0.0, 2.8, smoothstep(0.0, 0.85, w));
    float total = 0.0;
    for (int j = 0; j < 4; j++) {
      vec4 a = uRays[first + j * 2];
      vec4 b = uRays[first + j * 2 + 1];
      vec2 origin = vec2(a.x * uAspect, a.y);
      float angle = a.z + sin(uTime * 0.05 + b.z) * 0.04;
      total += beam(p, origin, angle, a.w, b.z, b.w, reach + b.y) * b.x;
    }
    return total * smoothstep(0.0, 0.5, w);
  }

  /* ---- Art deco (vault section): gold line-work that moves with scroll ---- */
  float decoLine(float d, float w) { float fw = fwidth(d); return 1.0 - smoothstep(w, w + fw * 1.5, abs(d)); }
  // rectangle with stepped (ziggurat) corners, measured on the mirrored quadrant
  float steppedRect(vec2 q, vec2 h, float s) {
    float a = max(q.x - h.x, q.y - h.y + s * 2.0);
    float b = max(q.x - h.x + s, q.y - h.y + s);
    float c = max(q.x - h.x + s * 2.0, q.y - h.y);
    return min(min(a, b), c);
  }
  float artDeco(vec2 p, float t) {
    vec2 q = abs(p);
    float v = 0.0;
    // nested stepped frames streaming outward as you scroll (endless and reversible)
    for (int i = 0; i < 7; i++) {
      float k = fract(float(i) / 7.0 + t * 0.2);
      float sz = mix(0.06, 1.3, k);
      float d = steppedRect(q, vec2(sz * 0.8, sz), sz * 0.09);
      float life = smoothstep(0.0, 0.2, k) * (1.0 - smoothstep(0.72, 1.0, k));
      v += (decoLine(d, 0.0016) + decoLine(d + 0.016, 0.0009) * 0.65) * life; // doubled rule, deco style
    }
    // sunburst fanning down from above the frame; the rays sweep with scroll
    vec2 o = p - vec2(0.0, 0.8);
    float r = length(o);
    float ang = atan(o.x, -o.y);
    float rays = 24.0;
    float rd = r * (fract(ang * rays / 3.14159265 + t * 0.6) - 0.5) * 3.14159265 / rays;
    v += decoLine(rd, 0.0008) * smoothstep(0.3, 0.5, r) * (1.0 - smoothstep(0.95, 1.45, r)) * step(abs(ang), 1.2) * 0.5;
    // stepped columns on both sides; their tops rise and fall like a skyline as you scroll
    float side = uAspect * 0.5;
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float x0 = side * (0.58 + fi * 0.065), x1 = side * (0.58 + (fi + 1.0) * 0.065);
      float top = 0.34 - fi * 0.075 + 0.07 * sin(t * 2.2 + fi * 0.9);
      v += decoLine(q.x - x0, 0.0013) * step(p.y, top) * 0.85;
      v += decoLine(p.y - top, 0.0013) * step(x0, q.x) * 0.85; // turns 90° and runs out to the screen edge
    }
    // chevrons marching down beneath the vault
    float cy = p.y + q.x * 0.6;
    float chev = (fract(cy * 7.0 + t * 1.4) - 0.5) / 7.0;
    v += decoLine(chev, 0.0013) * step(p.y, -0.2) * step(q.x, 0.38) * 0.7;
    return v;
  }

  void main() {
    vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);

    float g = smoothstep(-0.65, 0.75, p.y + p.x * 0.18);
    vec3 col = mix(uBottom, uTop, g);
    float haze = fbm(p * 1.6 + vec2(uTime * 0.015, -uScroll * 0.35));
    col += uTop * (haze - 0.5) * 0.45;

    // old rays retract while the next section's rays strike in
    float b = beamSet(p, 0, 1.0 - uRayMix) + beamSet(p, 8, uRayMix);
    col += uBeam * b * 0.4;
    col += uBeam * b * b * 0.12;

    // Cairo Tech survey map: a fixed texture pinned to the section, swept in once like a plotter
    if (uMapOn > 0.5) {
      vec2 m = vec2((vUv.x - uMapRect.x) / uMapRect.z, ((1.0 - vUv.y) - uMapRect.y) / uMapRect.w);
      if (m.x >= 0.0 && m.x <= 1.0 && m.y >= 0.0 && m.y <= 1.0) {
        vec3 s = texture2D(uMap, vec2(m.x, 1.0 - m.y)).rgb;
        float edge = smoothstep(0.0, 0.1, m.y) * (1.0 - smoothstep(0.9, 1.0, m.y));
        float sweep = smoothstep(0.0, 0.04, uMapReveal * 1.12 - m.y - hash(floor(m * 90.0)) * 0.06);
        vec3 gold = vec3(0.95, 0.71, 0.2);
        col += gold * (s.r * 0.5 * sweep + s.b * 0.07 * uMapReveal) * edge;
        col += vec3(0.97, 0.78, 0.33) * s.g * 0.85 * uMapLabels * edge;
      }
    }

    // vault section: art deco line-work
    if (uDeco > 0.001) col += mix(uBeam, vec3(1.0, 0.92, 0.72), 0.25) * artDeco(p, uDecoT) * 0.5 * uDeco;

    vec2 fp = p - uFocus * vec2(uAspect * 0.5, 0.5);
    col += uBeam * exp(-dot(fp, fp) / 0.16) * 0.1 * uFocusAmount;

    col *= 1.0 - 0.5 * dot(p * vec2(0.75, 1.0), p * vec2(0.75, 1.0));

    // ASL mark: part of the backdrop, so the vault (and everything 3D) passes in front of it
    if (uLogoAmt > 0.001) {
      vec2 lm = vec2((vUv.x - uLogoRect.x) / uLogoRect.z, ((1.0 - vUv.y) - uLogoRect.y) / uLogoRect.w);
      if (lm.x >= 0.0 && lm.x <= 1.0 && lm.y >= 0.0 && lm.y <= 1.0) {
        float a = texture2D(uLogo, vec2(lm.x, 1.0 - lm.y)).a;
        col = mix(col, vec3(0.97, 0.96, 0.94), a * 0.92 * uLogoAmt);
      }
      // soft gold glow around the mark
      vec2 lc = vec2((vUv.x - uLogoRect.x - uLogoRect.z * 0.5) * uAspect, (1.0 - vUv.y) - uLogoRect.y - uLogoRect.w * 0.5);
      col += uBeam * exp(-dot(lc, lc) / (uLogoRect.w * uLogoRect.w * 0.35)) * 0.08 * uLogoAmt;
    }
    col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0 * 2.0;
    gl_FragColor = vec4(max(col, 0.0), 1.0);
  }
`;

/* ------------------------------------------------------------------ */
/* Ambient drifting specks covering the whole screen                    */
/* ------------------------------------------------------------------ */

const ambientVertex = /* glsl */ `
  attribute vec2 aSeed;
  uniform float uTime;
  uniform float uScroll;
  uniform float uScale;
  uniform vec2 uHalf;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    float span = uHalf.y * 2.6;
    p.y = mod(p.y + uScroll * (0.6 + aSeed.x * 0.8) + uTime * 0.04 * (0.5 + aSeed.y) + span * 0.5, span) - span * 0.5;
    p.x = p.x * uHalf.x * 1.15 + sin(uTime * 0.2 + aSeed.y * 30.0) * 0.08;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp((0.016 + aSeed.x * 0.03) * uScale / -mv.z, 1.0, 5.0);
    vAlpha = (0.25 + 0.75 * aSeed.y) * (0.55 + 0.45 * sin(uTime * (0.6 + aSeed.x) + aSeed.y * 40.0));
  }
`;

const ambientFragment = /* glsl */ `
  uniform vec3 uBeam;
  uniform float uAmount;   // 0 in the vault section: only the vault is rendered there
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, r) * vAlpha * 0.4 * uAmount;
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(vec3(1.0), uBeam, 0.55), a);
  }
`;

/* ------------------------------------------------------------------ */
/* Morphing object                                                      */
/* ------------------------------------------------------------------ */

const vertexShader = /* glsl */ `
  attribute vec3 aPos1;
  attribute vec3 aPos2;
  attribute vec3 aPos3;
  attribute vec3 aCol0;
  attribute vec3 aCol1;
  attribute vec3 aCol2;
  attribute vec3 aCol3;
  attribute vec2 aMeta;  // x: random seed, y: vault part / dust tag
  attribute vec4 aExtra; // xyz: ball centre (sports), w: lift-arm flag (loader)
  attribute vec4 aGlass; // Momentum target xyz and object index in w, sharing a vertex attribute
  attribute vec3 aGlassCol;  // colour of that spot on the object
  attribute vec4 aSector;
  attribute vec4 aWin;       // xyz: target point on a glass window, in that window's space, w: which window and its colour there (packed, see GlassStage)

  uniform float uStage;
  uniform float uTime;
  uniform float uDisperse;
  uniform float uSpread;
  uniform float uDoor;
  uniform float uSpin;
  uniform float uSize;
  uniform float uScale;
  uniform float uHover;
  uniform float uIdle;
  uniform float uStreamScale; // stretches the hero stream across the full screen width
  uniform float uStreamPhase; // ripple phase along the stream, integrated per frame from its (scroll-driven) speed
  uniform float uSolid;  // 1 while the solid model has replaced the particles
  uniform vec4 uLocal;   // x: stream energy, y: balls apart, z: arm lift
  uniform vec2 uPointer;
  uniform vec2 uHinge;
  uniform vec2 uHub;
  uniform vec2 uPivot;
  uniform mat4 uMT[6];        // each Momentum object's space → this object's space
  uniform mat4 uSectorM[8];
  uniform vec3 uSectorProgress[8]; // arrival, glass opacity, departure
  uniform float uSectorQuiet;
  uniform mat4 uWinM[3];      // each glass window's space → this object's space
  uniform vec3 uWin;          // stream → window morph progress, per window
  uniform vec3 uWinSolid;     // 1 while the real window has replaced its particles
  uniform float uToGlass;     // vault → Momentum morph progress
  uniform float uSolidM;      // 1 while the solid Momentum objects have replaced the particles
  uniform float uToSports;    // Momentum → sport balls morph progress
  uniform float uSolidS;      // 1 while the solid balls have replaced the particles
  uniform float uQuiet;       // 1 in the vault section: hide the dust shell so only the vault renders
  uniform float uGlassPoint;  // point-size factor so particles read at the stage's scale

  varying vec3 vColor;
  varying float vAlpha;

  vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }
  vec2 rot2(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
  vec3 hash3(float n) { return fract(sin(vec3(n, n + 1.7, n + 3.1) * vec3(43758.5453, 22578.1459, 19642.349))); }

  vec3 gStreamPos;
  vec3 gStreamCol;

  // 01 — fiber stream: a twisting ribbon of strands, energised by scroll.
  void stream(float r) {
    float x = position.x;
    float v = position.y;
    float E = uLocal.x;
    float t = uTime;
    float yc = 0.45 * sin(x * 0.62 + t * 0.32) + 0.14 * sin(x * 1.7 - t * 0.55);
    float h = (0.55 + 0.22 * sin(x * 0.5 + 1.3 + t * 0.12)) * (1.0 + E * 1.2);
    float tw = x * 0.8 + t * 0.35 + E * 2.2;
    float c = cos(tw), s = sin(tw);
    vec3 p = vec3(x * (1.0 + E * 0.3) * uStreamScale, yc * (1.0 + E * 0.8) + v * h * c, v * h * s * 1.15 + position.z);
    // scroll makes the strands ripple faster and harder. The ripple's phase is integrated on the CPU
    // (uStreamPhase), so a change in E speeds the wave up instead of jumping it: with t * E here, any
    // scroll change shifted the phase by up to 6 * t radians and the strand shook while the page moved.
    p.y += sin(x * 3.2 - uStreamPhase + v * 1.5) * 0.06 * (0.3 + E * 1.6);
    gStreamPos = p;
    float crossing = pow(1.0 - abs(c), 3.0);
    vec3 base = mix(vec3(0.42, 0.5, 0.6), vec3(0.85, 0.85, 0.8), 0.5 + 0.5 * v * s);
    gStreamCol = mix(base, vec3(0.98, 0.78, 0.46), clamp(crossing * 0.95 + E * 0.25, 0.0, 1.0));
  }

  // 02 — balls drift apart and spin on their own axes.
  vec3 sportsPos() {
    vec3 c = aExtra.xyz;
    float u = uLocal.y;
    vec3 local = rotY(aPos1 - c, u * (1.6 + fract(length(c) * 3.7) * 1.4));
    return c * (1.0 + u * 0.85) + vec3(0.0, 0.0, u * 0.35) + local;
  }

  // 03 — lift arm and bucket raise around the arm pivot.
  vec3 loaderPos() {
    vec3 p = aPos2;
    if (aExtra.w > 0.5) p.xy = uPivot + rot2(p.xy - uPivot, uLocal.z * 0.95);
    return p;
  }

  // 04 — handle spins, then the door swings on its hinge.
  vec3 vaultPos() {
    vec3 p = aPos3;
    float part = aMeta.y;
    if (part > 1.5 && part < 2.5) p.xy = uHub + rot2(p.xy - uHub, uSpin);
    if (part > 0.5 && part < 2.5) {
      vec3 h = vec3(uHinge.x, p.y, uHinge.y);
      p = h + rotY(p - h, -uDoor);
    }
    return p;
  }

  mat4 targetMat(float k) {
    if (k < 0.5) return uMT[0];
    if (k < 1.5) return uMT[1];
    if (k < 2.5) return uMT[2];
    if (k < 3.5) return uMT[3];
    if (k < 4.5) return uMT[4];
    return uMT[5];
  }

  // scroll story order: 0 fiber stream → 1 loader → 2 vault (then Momentum, then the balls)
  vec3 posAt(float k) {
    if (k < 0.5) return gStreamPos;
    if (k < 1.5) return loaderPos();
    return vaultPos();
  }
  vec3 colAt(float k) {
    if (k < 0.5) return gStreamCol;
    if (k < 1.5) return aCol2;
    return aCol3;
  }

  void main() {
    float r = aMeta.x;
    bool dust = aMeta.y > 2.5;
    if (dust) { gStreamPos = position * 1.4; gStreamCol = aCol0; } else stream(r);

    float st = clamp(uStage, 0.0, 2.0);
    float i = min(floor(st), 1.0);
    float f = st - i;
    vec3 A = posAt(i);
    vec3 B = posAt(i + 1.0);
    vec3 dir = normalize(hash3(r * 91.7) - 0.5 + 1e-4);

    // Each row draws its share of the DNA stream onto the sector models.
    int sector = int(floor(aSector.w / 2097152.0));
    vec3 progress = uSectorProgress[sector];
    float landed = 0.0;
    if (!dust && i < 0.5 && progress.x > 0.0) {
      landed = smoothstep(0., 1., progress.x * 1.55 - r * .55);
      vec3 destination = (uSectorM[sector] * vec4(aSector.xyz, 1.)).xyz;
      // Scatter from the sampled surface. The service morph starts from this cloud.
      float release = smoothstep(0., 1., progress.z * 1.35 - r * .35);
      vec3 cloud = (hash3(r * 173.2) - .5) * vec3(8. * uStreamScale, 4.6, 2.);
      cloud += .24 * sin(dir * 5. + uTime * .85);
      A = mix(A, mix(destination, cloud, release), landed);
    }

    // Gather the released particles into the three service models.
    float code = aWin.w, wn = floor(code / 2097152.0);
    vec3 which = vec3(wn < 0.5, wn > 0.5 && wn < 1.5, wn > 1.5);
    vec3 winCol = mod(floor(code / vec3(16384.0, 128.0, 1.0)), 128.0) / 127.0;
    float ws = 0.0, go = dot(uWin, which);
    if (!dust && i < 0.5 && go > 0.0) {
      ws = clamp(go * 1.7 - r * 0.7, 0.0, 1.0);
      ws = ws * ws * ws * (ws * (ws * 6.0 - 15.0) + 10.0);
      A = mix(A, ((wn < 0.5 ? uWinM[0] : wn < 1.5 ? uWinM[1] : uWinM[2]) * vec4(aWin.xyz, 1.0)).xyz, ws) + dir * sin(3.14159265 * ws) * 0.35;
    }

    // staggered wave: particles on the left leave first, with a little randomness
    float sweep = clamp(0.5 + A.x * 0.12 + (r - 0.5) * 0.45, 0.0, 1.0);
    float e = clamp(f * 1.8 - sweep * 0.8, 0.0, 1.0);
    e = e * e * e * (e * (e * 6.0 - 15.0) + 10.0);
    float arc = sin(3.14159265 * e);

    float inWin = ws * (1.0 - e);
    vec3 p = mix(A, B, e);
    p += (dir * 0.55 + normalize(p + 1e-4) * 0.3) * arc * uSpread;
    p += vec3(sin(uTime * 1.3 + r * 40.0), cos(uTime * 1.1 + r * 31.0), sin(uTime * 0.9 + r * 17.0)) * (0.07 * arc + 0.006 * uIdle);

    if (dust) p = rotY(p, uTime * 0.03 * uIdle);

    // 04 → Momentum: the vault's particles stream into the glass, logo and sachets
    float gs = 0.0;
    if (!dust && uToGlass > 0.0) {
      gs = clamp(uToGlass * 1.7 - r * 0.7, 0.0, 1.0);
      gs = gs * gs * gs * (gs * (gs * 6.0 - 15.0) + 10.0);
      vec3 gp = (targetMat(aGlass.w) * vec4(aGlass.xyz, 1.0)).xyz;
      p = mix(p, gp, gs) + dir * sin(3.14159265 * gs) * 0.22;
    }
    // Momentum → sport balls: the stage's particles fly out to the balls on the right
    float ss = 0.0;
    if (!dust && uToSports > 0.0) {
      ss = clamp(uToSports * 1.7 - r * 0.7, 0.0, 1.0);
      ss = ss * ss * ss * (ss * (ss * 6.0 - 15.0) + 10.0);
      p = mix(p, sportsPos(), ss) + dir * sin(3.14159265 * ss) * 0.35;
    }
    // finale (after the balls): everything breaks back into particles that scatter and vanish
    p += dir * uDisperse * (0.5 + r * 1.4);

    // smaller and fainter the further a particle is from the centre
    // (the hero stream is stretched to the screen width, so measure its fade before the stretch)
    float sx = mix(uStreamScale, 1.0, clamp(uStage, 0.0, 1.0));
    float fade = smoothstep(1.6, 4.6, length(vec3(p.x / sx, p.y, p.z))) * (1.0 - inWin);

    vec4 world = modelMatrix * vec4(p, 1.0);
    vec2 d = world.xy - uPointer;
    float infl = uHover * exp(-dot(d, d) / 0.5) * (1.0 - 0.8 * inWin);
    world.xy += normalize(d + 1e-4) * infl * 0.5;
    world.z += infl * 0.45;

    vec4 mv = viewMatrix * world;
    gl_Position = projectionMatrix * mv;
    // particles fade and shrink away while the solid model materialises in their place
    float solid = dust ? 0.0 : uSolid;
    float size = uSize * (dust ? 0.7 : 1.0) * (0.85 + r * 0.3) * (1.0 + arc * 0.2) * (1.0 - 0.65 * fade) * (1.0 - 0.6 * solid);
    // the camera is inside the vault by now, so scale points to the glass's framing as soon as the morph begins
    // (and back to normal as they leave for the balls)
    size *= mix(1.0, uGlassPoint, max(gs, clamp(uToGlass * 3.0, 0.0, 1.0)) * (1.0 - ss));
    gl_PointSize = clamp(size * uScale / -mv.z, 0.8, 12.0);

    vColor = mix(mix(colAt(i), winCol, ws), colAt(i + 1.0), e) * (1.0 + infl * 0.35);
    vec3 sectorColor = mod(floor(aSector.w / vec3(16384., 128., 1.)), 128.) / 127.;
    vColor = mix(vColor, sectorColor, landed * (1. - ws) * (1. - e));
    vColor = mix(vColor, aGlassCol, gs);
    vColor = mix(vColor, aCol1, ss);
    // dust bows out as the vault turns into Momentum; the rest hand over to (and back from) the solid objects
    float handover = dust ? (1.0 - uToGlass) * (1.0 - uQuiet) : (1.0 - uSolidM) * (1.0 - uSolidS);
    vAlpha = (dust ? 0.35 : 1.0) * (1.0 - uDisperse) * (1.0 - 0.92 * fade) * (1.0 - solid) * handover * (1.0 - dot(uWinSolid, which) * inWin);
    // Keep particles for later rows out of the copy until they approach their targets.
    float arriving = smoothstep(.35, .96, landed);
    vAlpha *= mix(1., arriving, uSectorQuiet);
    vAlpha *= 1. - progress.y * landed * (1. - ws);
    // Thin out the free particles between rows so the headings stay readable.
    float drifting = smoothstep(.18, .85, progress.z) * (1. - ws) * landed * (1. - e);
    vAlpha *= 1. - mix(.86, .97, uSectorQuiet) * drifting;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    float edge = smoothstep(0.5, 0.36, r);
    if (edge < 0.35) discard;
    float a = edge * vAlpha * uOpacity;
    if (a < 0.015) discard;
    gl_FragColor = vec4(vColor * (1.0 - r * 0.45), a);
  }
`;

/** Device tier: phones, tablets and low-end machines get a lighter setup. */
function deviceTier() {
  const mobile = window.innerWidth < 700;
  const touch = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  const level = renderLevel();
  return { mobile, touch, level, lowEnd: level === 0 };
}

/**
 * Full-screen scene: a shader-drawn coloured void with light rays, an ambient
 * particle field, and one morphing particle object. Every motion is a pure
 * function of scroll position (smoothed), so it plays forwards and backwards.
 *
 * The particle shapes are worked out in the background first (lib/scene-shapes.ts), so the page
 * answers taps and scrolling while that happens.
 */
export function MorphingParticleScene() {
  const [shapes, setShapes] = useState<SceneShapes | null>(null);
  useEffect(() => {
    const { mobile, touch, lowEnd } = deviceTier();
    return loadShapes(mobile ? 15000 : lowEnd || touch ? 22000 : 30000, setShapes);
  }, []);
  return shapes && <Scene shapes={shapes} />;
}

function Scene({ shapes }: { shapes: SceneShapes }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    const track = document.getElementById("gp-morph-track");
    if (!container || !track) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const { mobile, touch, level, lowEnd } = deviceTier();
    const deviceRatio = window.devicePixelRatio || 1;
    // MSAA is expensive and adds little at high pixel ratios (the particles already antialias their own edges)
    const antialias = !mobile && !touch && !lowEnd && deviceRatio < 1.5;

    let renderer: THREE.WebGLRenderer;
    try {
      if (!canDraw()) throw new Error("No graphics card to draw with");
      renderer = tuned(new THREE.WebGLRenderer({ antialias, powerPreference: "high-performance" }));
    } catch {
      openWall();
      return; // the CSS gradient on <body> remains as the fallback
    }

    const { count, targets, momentum: momentumPoints } = shapes;

    /* ---- morphing object ---- */
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(targets.origin.positions, 3));
    geometry.setAttribute("aPos1", new THREE.BufferAttribute(targets.sports.positions, 3));
    geometry.setAttribute("aPos2", new THREE.BufferAttribute(targets.loader.positions, 3));
    geometry.setAttribute("aPos3", new THREE.BufferAttribute(targets.vault.positions, 3));
    FORMS.forEach((form, k) => geometry.setAttribute(`aCol${k}`, new THREE.BufferAttribute(targets[form].colors, 3)));
    const meta = new Float32Array(count * 2);
    const extra = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      meta[i * 2] = ((i * 0.61803398875) % 1 + 1) % 1;
      meta[i * 2 + 1] = targets.parts[i];
      extra[i * 4] = targets.sportsCenters[i * 3];
      extra[i * 4 + 1] = targets.sportsCenters[i * 3 + 1];
      extra[i * 4 + 2] = targets.sportsCenters[i * 3 + 2];
      extra[i * 4 + 3] = targets.loaderArm[i];
    }
    geometry.setAttribute("aMeta", new THREE.BufferAttribute(meta, 2));
    geometry.setAttribute("aExtra", new THREE.BufferAttribute(extra, 4));
    const momentumTarget = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
    for (let i = 0; i < count; i++) {
      const p = i * 3;
      momentumTarget.setXYZW(i, momentumPoints.pos[p], momentumPoints.pos[p + 1], momentumPoints.pos[p + 2], momentumPoints.part[i]);
    }
    geometry.setAttribute("aGlass", momentumTarget);
    geometry.setAttribute("aGlassCol", new THREE.BufferAttribute(momentumPoints.col, 3));
    // filled in once the glass windows are ready (see attachWindows)
    const winAt = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
    geometry.setAttribute("aWin", winAt);
    const sectorAt = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
    geometry.setAttribute("aSector", sectorAt);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 8);

    const uniforms = {
      uStage: { value: 0 },
      uTime: { value: 0 },
      uDisperse: { value: 0 },
      uSpread: { value: 1 },
      uDoor: { value: 0 },
      uSpin: { value: 0 },
      uSize: { value: mobile ? 0.048 : 0.036 },
      uScale: { value: 500 },
      uHover: { value: 0 },
      uIdle: { value: reducedMotion ? 0 : 1 },
      uStreamScale: { value: 1 },
      uStreamPhase: { value: 0 },
      uSolid: { value: 0 },
      uMT: { value: Array.from({ length: 6 }, () => new THREE.Matrix4()) },
      uSectorM: { value: Array.from({ length: 8 }, () => new THREE.Matrix4()) },
      uSectorProgress: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
      uSectorQuiet: { value: 0 },
      uWinM: { value: Array.from({ length: 3 }, () => new THREE.Matrix4()) },
      uWin: { value: new THREE.Vector3() },
      uWinSolid: { value: new THREE.Vector3() },
      uToGlass: { value: 0 },
      uSolidM: { value: 0 },
      uToSports: { value: 0 },
      uSolidS: { value: 0 },
      uQuiet: { value: 0 },
      uGlassPoint: { value: 1 },
      uLocal: { value: new THREE.Vector4() },
      uPointer: { value: new THREE.Vector2(99, 99) },
      uHinge: { value: new THREE.Vector2(...targets.vaultHinge) },
      uHub: { value: new THREE.Vector2(...targets.vaultHub) },
      uPivot: { value: new THREE.Vector2(...targets.loaderPivot) },
      uOpacity: { value: 1 },
    };
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: true, depthTest: true });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 2;
    const model = new THREE.Group();
    model.add(points);

    /* ---- void background ---- */
    const palette = PALETTES.map((p) => p.map((c) => new THREE.Color(c)));
    const bgUniforms = {
      uTop: { value: palette[0][0].clone() },
      uBottom: { value: palette[0][1].clone() },
      uBeam: { value: palette[0][2].clone() },
      uFocus: { value: new THREE.Vector2() },
      uFocusAmount: { value: 1 },
      uAspect: { value: 1 },
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uRays: { value: new Float32Array(RAYS_PER_SET * 2 * 8) },
      uRayMix: { value: 0 },
      uMap: { value: null as THREE.Texture | null },
      uMapRect: { value: new THREE.Vector4(0, 2, 1, 1) },
      uMapOn: { value: 0 },
      uMapReveal: { value: 0 },
      uMapLabels: { value: 0 },
      uDeco: { value: 0 },
      uDecoT: { value: 0 },
      uLogo: { value: null as THREE.Texture | null },
      uLogoRect: { value: new THREE.Vector4(0, 2, 0.1, 0.1) },
      uLogoAmt: { value: 0 },
    };
    const background = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({ uniforms: bgUniforms, vertexShader: backgroundVertex, fragmentShader: backgroundFragment, depthTest: false, depthWrite: false }),
    );
    background.frustumCulled = false;
    background.renderOrder = -1;

    /* ---- ambient particle field ---- */
    const ambientCount = mobile ? 500 : 1100;
    const ambientPos = new Float32Array(ambientCount * 3);
    const ambientSeed = new Float32Array(ambientCount * 2);
    for (let i = 0; i < ambientCount; i++) {
      const h = (n: number) => { const v = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
      ambientPos.set([h(1) * 2 - 1, (h(2) - 0.5) * 12, -5 + h(3) * 6], i * 3);
      ambientSeed.set([h(4), h(5)], i * 2);
    }
    const ambientGeometry = new THREE.BufferGeometry();
    ambientGeometry.setAttribute("position", new THREE.BufferAttribute(ambientPos, 3));
    ambientGeometry.setAttribute("aSeed", new THREE.BufferAttribute(ambientSeed, 2));
    const ambientUniforms = {
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uScale: uniforms.uScale,
      uHalf: { value: new THREE.Vector2(6, 3.3) },
      uBeam: bgUniforms.uBeam,
      uAmount: { value: 1 },
    };
    const ambient = new THREE.Points(ambientGeometry, new THREE.ShaderMaterial({
      uniforms: ambientUniforms, vertexShader: ambientVertex, fragmentShader: ambientFragment,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    ambient.frustumCulled = false;
    ambient.renderOrder = 1;

    const momentum = createMomentumStage(renderer, { mirror: !!document.querySelector(".gp-ar") });
    const solids = createSolidForms(targets, shapes.skins);
    model.add(solids.sports, solids.loader, solids.vault);
    const scene = new THREE.Scene();
    // the Momentum stage hangs off a camera-relative anchor (see frame())
    /* ---- Cairo Tech survey map: drawn once into a texture, pinned to its section ---- */
    /* ---- ASL mark for the vault section (drawn in the backdrop, behind the vault) ---- */
    // Arabic reads right-to-left: the balls (and the ASL mark) sit on the opposite side
    const sideSign = document.querySelector(".gp-ar") ? -1 : 1;
    const poses = POSE.map((p, n) => (n === 1 && sideSign > 0 ? { ...p, x: LOADER_X_LTR } : p));
    const LOGO_ASPECT = 1037 / 811;
    let logoTexture: THREE.Texture | null = null;
    new THREE.TextureLoader().load("/asl/asl-lockup-white.svg", (tex) => {
      logoTexture = tex;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      bgUniforms.uLogo.value = tex;
    });
    const rtl = document.documentElement.dir === "rtl" || sideSign < 0;
    function updateLogo(amount: number) {
      // (runs every frame: uses the cached viewport size, never touches the DOM)
      const vw = drawnW;
      // phones: the copy covers the right-hand side, so the mark is left out there
      bgUniforms.uLogoAmt.value = logoTexture && vw >= 700 ? amount : 0;
      // right-hand side, vertically centred (mirrored for Arabic)
      const mobileLayout = vw < 700;
      const w = mobileLayout ? 0.3 : Math.min(0.17, 260 / vw);
      const h = (w * vw) / LOGO_ASPECT / viewH;
      const x = rtl ? 0.065 : 1 - 0.065 - w;
      const y = mobileLayout ? 0.12 : 0.5 - h / 2;
      bgUniforms.uLogoRect.value.set(x, y, w, h);
    }

    /* ---- loader → gold bar: a veil in the loader paint closes over the screen as the bucket fills it ---- */
    const veilEl = document.createElement("div");
    veilEl.className = "gp-morph-veil";
    container.appendChild(veilEl);
    let veilLast = -1;
    function setVeil(v: number) {
      const q = Math.round(v * 1000) / 1000;
      if (q === veilLast) return;
      veilLast = q;
      veilEl.style.opacity = String(q);
    }

    /* ---- pinned section copy (loader, vault) driven by the 3D timeline ---- */
    const pinLoader = document.getElementById("gp-pin-loader");
    const pinVault = document.getElementById("gp-pin-vault");
    const pinCache = new Map<HTMLElement, string>();
    function setPin(el: HTMLElement | null, inV: number, outV: number) {
      if (!el) return;
      const key = `${inV.toFixed(3)}|${outV.toFixed(3)}`;
      if (pinCache.get(el) === key) return;
      pinCache.set(el, key);
      el.style.setProperty("--in", inV.toFixed(3));
      el.style.setProperty("--out", outV.toFixed(3));
      const shown = inV * (1 - outV);
      el.classList.toggle("is-live", shown > 0.6);
      el.classList.toggle("is-hidden", shown < 0.002);
    }

    const mapSection = document.getElementById(SECTION_IDS[LOADER]);
    let mapTexture: THREE.CanvasTexture | null = null;
    let mapDrawStart = -1;
    // the section's box in page coordinates, measured in resize() so the frame loop never forces a layout
    const mapBox = { left: 0, top: 0, width: 1, height: 1 };
    const startMap = () => {
      if (!mapSection) return;
      const build = () => {
        const r = mapSection.getBoundingClientRect();
        // phones show the map at well under 1024 device pixels across: a smaller canvas saves ~24 MB
        const w = mobile || lowEnd ? 1024 : 2048;
        const h = Math.min(4096, Math.round(w * (r.height / Math.max(1, r.width))));
        mapTexture = new THREE.CanvasTexture(drawSurveyMap(w, h));
        mapTexture.anisotropy = 8;
        bgUniforms.uMap.value = mapTexture;
        bgUniforms.uMapOn.value = 1;
      };
      // wait for the mono font so the elevation labels render in it
      document.fonts.load('600 14px "IBM Plex Mono"').then(build, build);
    };
    function updateSurveyMap(t: number, scrollY: number) {
      if (!mapSection || !mapTexture) return;
      const top = mapBox.top - scrollY;
      bgUniforms.uMapRect.value.set(mapBox.left / drawnW, top / viewH, mapBox.width / drawnW, mapBox.height / viewH);
      // plot it the first time the section comes into view; after that it stays drawn
      if (mapDrawStart < 0 && top < viewH * 0.75 && top + mapBox.height > 0) mapDrawStart = t;
      const since = mapDrawStart < 0 ? 0 : (reducedMotion ? 10 : t - mapDrawStart);
      bgUniforms.uMapReveal.value = smooth(clamp(since / 2.8));
      bgUniforms.uMapLabels.value = smooth(clamp((since - 2.3) / 0.8));
    }

    const anchor = new THREE.Group();
    anchor.matrixAutoUpdate = false;
    anchor.add(momentum.group);
    scene.add(background, ambient, model, anchor);

    // studio lighting for the solid models (the particle and void shaders are unlit)
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envMap;
    scene.environmentIntensity = 0.85;
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.4);
    keyLight.position.set(-4, 6, 7);
    const rimLight = new THREE.DirectionalLight(0xbfd6ff, 1.4);
    rimLight.position.set(5, 2, -4);
    scene.add(keyLight, rimLight);
    // the loader is lit like a real machine on site: the key light casts soft shadows (only the
    // loader's meshes cast/receive them), sky/ground bounce fills the shadows, and a low warm light
    // from the site-yellow beam picks out the underside of the arm and bucket
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // the shadow pass is only needed while the solid loader is on screen: frame() requests it then
    renderer.shadowMap.autoUpdate = false;
    keyLight.castShadow = true;
    const shadowSize = mobile || touch || lowEnd ? 1024 : 2048;
    keyLight.shadow.mapSize.set(shadowSize, shadowSize);
    keyLight.shadow.radius = 5;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.025;
    keyLight.shadow.intensity = 0;
    Object.assign(keyLight.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.5, far: 30 });
    keyLight.shadow.camera.updateProjectionMatrix();
    const skyFill = new THREE.HemisphereLight(0xfff3dd, 0x2b2114, 0);
    const bounce = new THREE.DirectionalLight(0xffb43a, 0);
    bounce.position.set(3, -3, 5);
    scene.add(skyFill, bounce);
    const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
    const vaultBars = new THREE.Vector3(...targets.vaultBars);
    // top face of the top (hallmarked) gold bar, in the vault's normalised space
    const vf = targets.frames.vault;
    const topBar = VAULT_BARS[VAULT_BARS.length - 1];
    const topBarTop = new THREE.Vector3((topBar[0] - vf.center[0]) * vf.scale, (topBar[1] + 0.075 - vf.center[1]) * vf.scale, (topBar[2] - vf.center[2]) * vf.scale);
    const topBarWorld = new THREE.Vector3();
    const overheadPos = new THREE.Vector3();
    const overheadOffset = new THREE.Vector3(0, 1.18, 0.001); // straight above the bar, inside the vault
    const upInto = new THREE.Vector3(0, 0, -1);
    // centre of the hallmark emblem: 70px above the middle of the 840px-tall, 0.56-deep bar face (towards -z)
    const emblemOffset = new THREE.Vector3(0, 0, -(70 / 840) * 0.56 * vf.scale);
    const emblemWorld = new THREE.Vector3();
    const zoomLook = new THREE.Vector3();
    const zoomUp = new THREE.Vector3();
    const ZOOM_START = 0.07; // camera height above the emblem centre when the veil lifts

    /* ---- adaptive resolution: the backdrop is soft, so it can drop resolution to hold the frame rate ---- */
    // start conservatively on phones / weak machines and let the quality governor (see frame()) adjust it
    const maxRatio = Math.min(deviceRatio, lowEnd ? 1 : mobile || touch ? 1.5 : level === 1 ? 1.25 : 1.75);
    const minRatio = Math.min(maxRatio, lowEnd ? 0.6 : mobile || touch ? 0.75 : 0.85);
    let pixelRatio = Math.min(maxRatio, lowEnd ? 0.9 : mobile || touch || level === 1 ? 1.15 : 1.5);
    renderer.setPixelRatio(pixelRatio);
    renderer.domElement.setAttribute("aria-hidden", "true");
    renderer.domElement.className = "gp-morph-canvas";
    container.prepend(renderer.domElement);

    /* ---- layout ---- */
    let anchors = SECTION_IDS.map(() => 0);
    let trackEnd = 1;
    let momentumEnd = 2;
    let sportsEnd = 3;
    let viewH = window.innerHeight;
    let halfW = 6, halfH = 3.3, camDist = 10;
    let portrait = false;
    const drawSize = new THREE.Vector2();

    let drawnW = 0, drawnH = 0;

    /** point sizes are in drawing-buffer pixels, so they follow the pixel ratio */
    function updatePointScale() {
      renderer.getDrawingBufferSize(drawSize);
      uniforms.uScale.value = drawSize.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      momentum.setPointScale(uniforms.uScale.value);
    }

    /**
     * Quality governor: watches the real frame time and steps the render resolution down while the
     * device can't keep up (weak GPUs, phones, battery saver), and back up when it has headroom.
     * It never climbs back above a ratio that already proved too slow, so it settles instead of
     * oscillating. Changes are applied inside frame(), right before rendering, so no blank frame shows.
     */
    const governor = { sum: 0, frames: 0, windowStart: 0, goodWindows: 0, ceiling: maxRatio, warmup: 2.5 };
    function govern(now: number, dtMs: number, t: number) {
      if (t < governor.warmup || dtMs > 250 || document.hidden) { governor.windowStart = now; governor.sum = governor.frames = 0; return; }
      governor.sum += dtMs;
      governor.frames++;
      if (now - governor.windowStart < 1000) return;
      const avg = governor.sum / governor.frames;
      governor.windowStart = now;
      governor.sum = governor.frames = 0;
      let next = pixelRatio;
      if (avg > 22 && pixelRatio > minRatio) {
        // under ~45 fps: drop resolution, and remember this ratio is too much for this device
        governor.ceiling = pixelRatio * 0.97;
        next = Math.max(minRatio, pixelRatio * (avg > 34 ? 0.75 : 0.87));
        governor.goodWindows = 0;
      } else if (avg < 18.5) {
        // holding 60 fps (or better) for a few seconds: try a little more sharpness
        if (++governor.goodWindows >= 3 && pixelRatio < governor.ceiling) {
          next = Math.min(governor.ceiling, maxRatio, pixelRatio * 1.12);
          governor.goodWindows = 0;
        }
      } else governor.goodWindows = 0;
      if (Math.abs(next - pixelRatio) > 0.01) {
        pixelRatio = next;
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(drawnW, drawnH, false);
        updatePointScale();
      }
    }

    /* ---- glass windows: the page's own canvas draws them, the particles fly to wherever they are ---- */
    const sectorSection = document.getElementById("sectors");
    const sectorInner = sectorSection?.firstElementChild;
    let sectorTop = 0;
    let sectors: GlassStage | null = null;
    const turnPin = document.getElementById("gp-turn-pin");
    let glass: GlassStage | null = null;
    // the section's place in the page, how far it stays pinned, and where the windows' canvas sits in it
    const pinned = { top: 0, hold: 0, left: 0, down: 0, width: 1 };
    function measureWindows() {
      sectorTop = (sectorSection?.getBoundingClientRect().top ?? 0) + window.scrollY;
      const section = turnPin?.parentElement;
      if (!glass || !turnPin || !section) return;
      const box = section.getBoundingClientRect(), pin = turnPin.getBoundingClientRect(), canvas = glass.canvas.getBoundingClientRect();
      Object.assign(pinned, { top: box.top + window.scrollY, hold: box.height - pin.height, left: canvas.left, down: canvas.top - pin.top, width: container!.clientWidth });
    }
    function attachWindows() {
      if (!reducedMotion && sectors !== glassStage.sectors) {
        sectors = glassStage.sectors;
        if (sectors) {
          sectorAt.set(sectors.scatter(targets.origin.positions));
          sectorAt.needsUpdate = true;
        } else {
          uniforms.uSectorProgress.value.forEach(p => p.set(0, 0, 0));
          uniforms.uSectorQuiet.value = 0;
        }
      }
      if (reducedMotion || glass === glassStage.services) return;
      glass = glassStage.services;
      if (!glass) return;
      winAt.set(glass.scatter(targets.origin.positions));
      winAt.needsUpdate = true;
      measureWindows();
    }

    /** Page layout changed (fonts, content streaming in, …): re-measure the scroll anchors. */
    function resize() {
      const width = Math.max(1, window.innerWidth);
      // the scene is sized to the *large* viewport (CSS: 100lvh), so a phone's address bar sliding in
      // and out while scrolling no longer resizes (and wipes) the canvas mid-scroll
      const height = Math.max(1, container!.clientHeight || window.innerHeight);
      // Setting the renderer's size wipes the canvas, and this also runs from a ResizeObserver, after
      // the frame was drawn: touching it on every page-height change flashed the backdrop during load.
      const firstRun = drawnW === 0;
      const sizeChanged = width !== drawnW || height !== drawnH;
      drawnW = width;
      drawnH = height;
      viewH = height;
      portrait = width / height < 0.9;
      if (sizeChanged) renderer.setSize(width, height, false);
      camera.aspect = width / height;
      const vfov = THREE.MathUtils.degToRad(camera.fov);
      // landscape: the object fills ~68% of the half-height; portrait: sized by width
      halfH = portrait ? 2.25 / 0.86 / camera.aspect : 2.25 / 0.68;
      halfW = halfH * camera.aspect;
      camDist = halfH / Math.tan(vfov / 2);
      camera.updateProjectionMatrix();
      updatePointScale();
      uniforms.uStreamScale.value = portrait ? 1 : Math.max(1, (halfW * 1.04) / 4.4); // stream half-width is 4.4
      bgUniforms.uAspect.value = camera.aspect;
      ambientUniforms.uHalf.value.set(halfW, halfH);
      anchors = SECTION_IDS.map((id) => {
        const el = document.getElementById(id);
        return el ? el.getBoundingClientRect().top + window.scrollY : 0;
      });
      trackEnd = track!.getBoundingClientRect().bottom + window.scrollY;
      const m = document.getElementById(SECTION_IDS[MOMENTUM]);
      momentumEnd = m ? m.getBoundingClientRect().bottom + window.scrollY : trackEnd + 1;
      const sp = document.getElementById(SECTION_IDS[SPORTS]);
      sportsEnd = sp ? sp.getBoundingClientRect().bottom + window.scrollY : momentumEnd + 1;
      if (mapSection) {
        const r = mapSection.getBoundingClientRect();
        Object.assign(mapBox, { left: r.left, top: r.top + window.scrollY, width: r.width, height: r.height });
      }
      measureWindows();
      // a real window resize did wipe the canvas: repaint now so no empty frame reaches the screen
      if (sizeChanged && !firstRun) renderer.render(scene, camera);
    }
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(track);
    resizeObserver.observe(document.body);
    window.addEventListener("resize", resize, { passive: true });

    /* ---- scroll → continuous targets ---- */
    const span = (y: number, from: number, to: number) => clamp((y - from) / Math.max(1, to - from));
    function readScroll() {
      const y = window.scrollY;
      const vh = viewH;
      const A = anchors;
      // fiber stream → loader → vault: each morph plays while its section rises from 75% to 25% of the viewport
      // (the loader → vault hand-over is not a particle morph any more: see `cut`)
      const stage = span(y, A[LOADER] - vh * 0.75, A[LOADER] - vh * 0.25);
      // per-form motion, active for the whole time each form is on screen
      const local0 = span(y, 0, sectorTop);                               // stream energises
      // stream → glass windows: together while their section is pinned, or one by one as each scrolls in (phones)
      const parting = 1 - (pinned.hold > 1 ? span(y, A[LOADER] - vh, A[LOADER] - vh * 0.8) : span(y, A[LOADER] - vh * 0.85, A[LOADER] - vh * 0.65));
      const windows = [0, 1, 2].map((n) => {
        if (!glass) return { win: 0, solid: 0 };
        const at = pinned.top + pinned.down + glass.windows[n].y;
        return pinned.hold > 1
          ? { win: span(y, pinned.top - vh * 0.65, pinned.top + vh * 0.2), solid: span(y, pinned.top + vh * 0.1, pinned.top + vh * 0.28) * parting }
          : { win: span(y, at - vh * 1.2, at - vh * 0.8), solid: span(y, at - vh * 0.9, at - vh * 0.72) * parting };
      });
      // the loader lifts its arm, turns and drives at the screen until it fills it; the gold bar follows
      const cut = span(y, A[VAULT] - vh * 0.85, A[VAULT] - vh * 0.1);
      // the vault plays backwards: from the top-down gold bar out of the vault, door shuts and locks
      // (local3 keeps its old meaning — 0 locked/outside, 1 overhead — so it runs 1 → 0 here)
      const local3 = 1 - span(y, A[VAULT] + vh * 0.05, trackEnd - vh * 1.1);
      let tone = 0;
      for (let k = 1; k < SECTION_IDS.length; k++) tone += span(y, A[k] - vh * 0.75, A[k] - vh * 0.05);

      // Vault → Momentum, all from where the camera already is (no pull-back)
      const mA = A[MOMENTUM];
      const mE = momentumEnd;
      const toGlass = span(y, mA - vh * 0.65, mA - vh * 0.15);   // bar particles stream into glass, logo, sachets
      const mReveal = span(y, mA - vh * 0.22, mA + vh * 0.08)    // solid objects dissolve in over them…
        * (1 - span(y, mE - vh * 1.15, mE - vh * 0.85));          // …and back into particles at the end
      const mProgress = span(y, mA + vh * 0.08, mE - vh * 1.2);  // the pour, while the copy is pinned

      // Momentum → sport balls on the right; the camera eases home on the way
      const sA = A[SPORTS];
      const sE = sportsEnd;
      const toSports = span(y, mE - vh * 0.9, mE - vh * 0.3);
      const homeBack = span(y, mE - vh * 0.9, mE - vh * 0.35);
      // the heritage copy is pinned from sA until sE - 1vh, so the whole ball sequence plays while it is on screen
      const sReveal = span(y, mE - vh * 0.32, mE - vh * 0.05)    // solid balls take over…
        * (1 - span(y, sE - vh * 1.3, sE - vh * 1.1));            // …and break back into particles at the end
      const local1 = span(y, sA + vh * 0.05, sE - vh * 1.32);     // balls drift apart
      const disperse = span(y, sE - vh * 1.15, sE - vh * 0.75);   // finale: the particles scatter and vanish
      return { stage, cut, local0, local1, local3, tone, toGlass, mReveal, mProgress, toSports, sReveal, disperse, homeBack, windows, y };
    }

    /* ---- pointer ---- */
    const raycaster = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const hit = new THREE.Vector3();
    const ndc = new THREE.Vector2();
    let pointerInside = false;
    let parallaxX = 0, parallaxY = 0, targetParX = 0, targetParY = 0;
    const onPointerMove = (event: PointerEvent) => {
      if (reducedMotion || event.pointerType === "touch") return;
      const nx = event.clientX / window.innerWidth;
      const ny = event.clientY / window.innerHeight;
      targetParX = nx - 0.5;
      targetParY = ny - 0.5;
      pointerInside = true;
      ndc.set(nx * 2 - 1, -(ny * 2 - 1));
      raycaster.setFromCamera(ndc, camera);
      if (raycaster.ray.intersectPlane(plane, hit)) uniforms.uPointer.value.set(hit.x, hit.y);
    };
    const onPointerLeave = () => { pointerInside = false; targetParX = targetParY = 0; };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);

    /* ---- loop ---- */
    const initial = readScroll();
    const state = { ...initial, hover: 0, scroll: initial.y };
    let raf = 0;
    let last = performance.now();
    const start = last;
    const focus = new THREE.Vector3();
    const camPos = new THREE.Vector3();
    const camLook = new THREE.Vector3();
    const barsWorld = new THREE.Vector3();
    const dollyPos = new THREE.Vector3();
    const dollyOffset = new THREE.Vector3(0, 0.3, 2.15); // where the camera ends up, relative to the bars
    const bucketWorld = new THREE.Vector3();
    const driveCam = new THREE.Vector3();
    const driveOffset = new THREE.Vector3();
    const homePos = new THREE.Vector3();
    const homeLook = new THREE.Vector3();
    const focusM = new THREE.Vector3();
    const anchorScale = new THREE.Matrix4();
    const modelInverse = new THREE.Matrix4();
    const dollyFrame = new THREE.Matrix4();
    const dollyEuler = new THREE.Euler();
    const dollyScale = new THREE.Vector3();
    const homeCamInverse = new THREE.Matrix4();
    const windowAt = new THREE.Vector3(), windowSize = new THREE.Vector3(), windowEuler = new THREE.Euler(), windowTurn = new THREE.Quaternion();

    /** The two ray sets on screen: the section being left and the one being entered. */
    let raySet = -1;
    function applyRays(tone: number) {
      const t = clamp(tone, 0, PALETTES.length - 1);
      const k = Math.floor(t);
      if (k !== raySet) {
        raySet = k;
        writeRaySet(bgUniforms.uRays.value, 0, k);
        writeRaySet(bgUniforms.uRays.value, 1, k + 1);
      }
      bgUniforms.uRayMix.value = t - k;
    }
    applyRays(initial.tone);

    function applyPalette(tone: number) {
      const t = clamp(tone, 0, PALETTES.length - 1);
      const i = Math.min(PALETTES.length - 2, Math.floor(t));
      const f = smooth(t - i);
      bgUniforms.uTop.value.copy(palette[i][0]).lerp(palette[i + 1][0], f);
      bgUniforms.uBottom.value.copy(palette[i][1]).lerp(palette[i + 1][1], f);
      bgUniforms.uBeam.value.copy(palette[i][2]).lerp(palette[i + 1][2], f);
    }

    let loaderOnLast = false;
    function frame(now: number) {
      const rawMs = now - last;
      const dt = Math.min(0.05, rawMs / 1000);
      last = now;
      const t = (now - start) / 1000;
      if (!reducedMotion) govern(now, rawMs, t);
      attachWindows();
      const target = readScroll();

      if (reducedMotion) {
        Object.assign(state, target);
        state.stage = Math.round(target.stage);
        state.scroll = target.y;
      } else {
        const gap = Math.abs(target.stage - state.stage), quick = dt * 1.7; // how closely the scene keeps to the scroll
        state.windows = state.windows.map((w, n) => ({ win: damp(w.win, target.windows[n].win, 5, quick), solid: damp(w.solid, target.windows[n].solid, 6, quick) }));
        state.stage = damp(state.stage, target.stage, 4.2, quick);
        state.local0 = damp(state.local0, target.local0, 5, quick);
        state.local1 = damp(state.local1, target.local1, 5, quick);
        state.local3 = damp(state.local3, target.local3, 5, quick);
        state.cut = damp(state.cut, target.cut, 5, quick);
        state.mReveal = damp(state.mReveal, target.mReveal, 5, quick);
        state.disperse = damp(state.disperse, target.disperse, 5, quick);
        state.mProgress = damp(state.mProgress, target.mProgress, 5, quick);
        state.tone = damp(state.tone, target.tone, 3, quick);
        state.toGlass = damp(state.toGlass, target.toGlass, 5, quick);
        state.homeBack = damp(state.homeBack, target.homeBack, 5, quick);
        state.toSports = damp(state.toSports, target.toSports, 5, quick);
        state.sReveal = damp(state.sReveal, target.sReveal, 5, quick);
        state.scroll = damp(state.scroll, target.y, 5, quick);
        state.hover = damp(state.hover, pointerInside ? 1 : 0, 5, dt);
        uniforms.uSpread.value = damp(uniforms.uSpread.value, 1 + Math.min(gap * 0.9, 0.9), 3, dt);
        parallaxX = damp(parallaxX, targetParX, 2.5, dt);
        parallaxY = damp(parallaxY, targetParY, 2.5, dt);
      }

      const idle = reducedMotion ? 0 : 1;
      // loader → gold bar (cut): 0→.6 the loader lifts its arm, turns and drives at the screen while the
      // veil closes over it (.42→.6); the vault swaps in behind the veil (.6→.64); the veil lifts on the
      // centre of the hallmark emblem (.64→.76) and the camera zooms out to the whole bar (.66→1)
      const cut = clamp(state.cut);
      const drive = smooth(clamp(cut / 0.6));
      const veil = smooth(clamp((cut - 0.42) / 0.18)) * (1 - smooth(clamp((cut - 0.64) / 0.12)));
      const s = clamp(state.stage, 0, 1) + smooth(clamp((cut - 0.6) / 0.04));
      const zoom = smooth(clamp((cut - 0.66) / 0.34));
      const i = Math.min(1, Math.floor(s));
      const f = s - i;
      const eased = smooth(clamp((f - 0.1) / 0.8));
      const a = poses[i], b = poses[i + 1];
      // how present each form is right now (1 when settled, fades during morphs): 0 stream, 1 loader, 2 vault
      const w = [0, 1, 2].map((n) => clamp(1 - Math.abs(s - n)));
      const back = smooth(clamp(state.homeBack));
      // the balls take over the model's framing once Momentum hands over to them
      const sp = smooth(clamp(state.toSports));

      // vault timeline (local3, played from 1 down to 0 as you scroll): the camera starts straight above
      // the hallmarked bar (.95→.55 it drops back from it), backs out of the vault (.5→.1) as the door
      // swings shut (.45→.15), and the handle spins to lock it (.18→0)
      const dolly = smooth(clamp((state.local3 - 0.1) / 0.4)) * w[2];
      const overhead = smooth(clamp((state.local3 - 0.55) / 0.4)) * w[2];
      const driving = drive * w[1];
      // hold the object steady while the camera is inside the vault or the loader is driving at it
      const calm = 1 - Math.max(dolly * (1 - back), driving);

      // pinned copy follows the objects: loader copy rises in as the loader forms and leaves as it
      // starts its drive; vault copy rises in once the camera is out and leaves as Momentum takes over
      const loaderIn = smooth(clamp((s - 0.62) / 0.38));
      const loaderOut = smooth(clamp(cut / 0.22));
      setPin(pinLoader, loaderIn, loaderOut);
      setPin(pinVault, smooth(clamp((s - 1.62) / 0.38)) * (1 - smooth(clamp((dolly - 0.05) / 0.3))), smooth(clamp(state.toGlass / 0.35)));
      setVeil(veil);
      const loaderOn = loaderIn > 0.85 && loaderOut < 0.4;
      if (loaderOn !== loaderOnLast) { loaderOnLast = loaderOn; document.documentElement.classList.toggle("gp-loader-on", loaderOn); }

      // scroll-linked turning while each form plays its motion
      const twirl = Math.sin(Math.PI * eased) * 0.9;
      // the loader swings round until its bucket points straight at the screen
      const turn = smooth(clamp(cut / 0.45)) * w[1];
      const baseRy = lerp(lerp(a.ry, b.ry, eased) + twirl, -Math.PI / 2, turn);
      // the arm lifts in the same move (no separate lift beforehand)
      const lift = smooth(clamp(cut / 0.5)) * 0.95 * w[1];
      const ballsRy = SPORTS_POSE.ry * sideSign + state.local1 * 0.5;
      model.rotation.y = lerp(baseRy, ballsRy, sp) + (Math.sin(t * 0.22) * 0.14 * idle + parallaxX * 0.35) * calm;
      model.rotation.x = lerp(lerp(a.rx, b.rx, eased), SPORTS_POSE.rx, sp) + (Math.sin(t * 0.17) * 0.04 * idle + parallaxY * 0.18) * calm;
      const x = portrait ? 0 : lerp(lerp(a.x, b.x, eased), SPORTS_POSE.x * sideSign, sp) * halfW;
      // phones: objects sit in the upper part of the screen, a touch smaller, leaving the lower half to the copy
      const y = portrait ? halfH * 0.36 : 0;
      model.position.set(x, y + Math.sin(t * 0.6) * 0.05 * idle, 0);
      model.scale.setScalar(lerp(lerp(a.scale, b.scale, eased) * (1 + w[0] * state.local0 * 0.08), SPORTS_POSE.scale, sp) * (portrait ? 0.86 : 1));

      // loader: the camera pans upwards with the lifting arm
      const pan = (lift / 0.95) * halfH * 0.15;
      camPos.set(0, pan, camDist);
      camLook.set(0, pan, 0);
      // the bucket comes at the camera until it fills the screen
      if (driving > 0.0001) {
        const ca = Math.cos(lift), sa = Math.sin(lift);
        const dx = BUCKET_MOUTH[0] - LOADER_PIVOT[0], dy = BUCKET_MOUTH[1] - LOADER_PIVOT[1];
        const lf = targets.frames.loader;
        bucketWorld.set(
          (LOADER_PIVOT[0] + dx * ca - dy * sa - lf.center[0]) * lf.scale,
          (LOADER_PIVOT[1] + dx * sa + dy * ca - lf.center[1]) * lf.scale,
          (0 - lf.center[2]) * lf.scale,
        );
        model.updateMatrixWorld(true);
        bucketWorld.applyMatrix4(model.matrixWorld);
        // stop just short of the bucket's mouth (it overfills the frame there; the veil hides any gap)
        driveCam.copy(bucketWorld).add(driveOffset.set(0, 0.05, 0.75 * model.scale.x));
        const ease = driving * driving * (3 - 2 * driving);
        camPos.lerp(driveCam, ease);
        camLook.lerp(bucketWorld, Math.min(1, driving * 1.6));
      }
      if (dolly > 0.0001 && back < 0.9999) {
        // the vault's own framing (before the balls' framing takes over the model)
        dollyFrame.makeRotationFromEuler(dollyEuler.set(lerp(a.rx, b.rx, eased), baseRy, 0));
        dollyFrame.scale(dollyScale.setScalar(lerp(a.scale, b.scale, eased) * (portrait ? 0.86 : 1)));
        dollyFrame.setPosition(portrait ? 0 : lerp(a.x, b.x, eased) * halfW, y + Math.sin(t * 0.6) * 0.05 * idle, 0);
        barsWorld.copy(vaultBars).applyMatrix4(dollyFrame);
        camPos.lerp(dollyPos.copy(barsWorld).add(dollyOffset), dolly);
        camLook.lerp(barsWorld, dolly);
        // then rise over the stack and tilt down until we look straight down on the hallmarked top bar
        if (overhead > 0.0001) {
          topBarWorld.copy(topBarTop).applyMatrix4(dollyFrame);
          // it starts right on the centre of the hallmark emblem and zooms out to the whole bar;
          // the height grows exponentially so the zoom reads at an even pace
          emblemWorld.copy(topBarTop).add(emblemOffset).applyMatrix4(dollyFrame);
          const h = ZOOM_START * Math.pow(overheadOffset.y / ZOOM_START, zoom);
          const g = (h - ZOOM_START) / (overheadOffset.y - ZOOM_START);
          zoomLook.copy(emblemWorld).lerp(topBarWorld, g);
          overheadPos.copy(zoomLook).add(zoomUp.set(0, h, 0.001));
          camPos.lerp(overheadPos, overhead);
          camPos.y += Math.sin(Math.PI * overhead) * 0.18; // a gentle arc as it climbs over the bars
          camLook.lerp(zoomLook, overhead);
        }
      }
      // Momentum → balls: the camera returns home as the particles fly out to the balls
      camPos.lerp(homePos.set(0, 0, camDist), back);
      camLook.lerp(homeLook.set(0, 0, 0), back);
      camera.position.copy(camPos);
      // looking straight down needs a different "up" (into the vault) so the bar reads upright
      camera.up.set(0, 1, 0).lerp(upInto, overhead * (1 - back)).normalize();
      camera.lookAt(camLook);
      camera.updateMatrixWorld();

      // Momentum is anchored to the camera: it keeps its usual on-screen framing wherever the
      // camera is (scaling about the camera keeps the projection identical), so it appears right
      // where the gold bars were instead of after a zoom-out.
      const mP = smooth(clamp(state.mReveal));
      const k = camPos.distanceTo(camLook) / camDist;
      homeCamInverse.makeTranslation(0, 0, -camDist); // home camera sits at (0, 0, camDist) looking down -z
      anchor.matrix.copy(camera.matrixWorld).multiply(anchorScale.makeScale(k, k, k)).multiply(homeCamInverse);
      anchor.matrixWorldNeedsUpdate = true;
      momentum.group.position.set(0, portrait ? halfH * 0.38 : -0.1, 0);
      momentum.group.scale.setScalar(Math.min(1, halfW / 3.4));
      momentum.update({ reveal: mP, progress: state.mProgress, time: t * idle });
      anchor.updateMatrixWorld(true);
      model.updateMatrixWorld(true);
      // particle targets follow each Momentum object (sachets bob and pour, the logo floats)
      modelInverse.copy(model.matrixWorld).invert();
      momentum.targets.forEach((obj, n) => uniforms.uMT.value[n].copy(modelInverse).multiply(obj.matrixWorld));
      if (sectors && sectorInner && sectorSection) {
        const serviceTop = anchors[WINDOWS];
        uniforms.uSectorQuiet.value = span(target.y, sectorTop - viewH * .54, sectorTop - viewH * .12)
          * (1 - span(target.y, serviceTop - viewH * .6, serviceTop));
        if (target.y < serviceTop) {
          const bounds = sectors.canvas.getBoundingClientRect();
          const pixel = 2 * halfH / viewH;
          const pinnedGrid = sectorSection.offsetHeight > sectorInner.clientHeight + 1;
          const { windows, shown } = sectors;
          windows.forEach((w, n) => {
            const center = bounds.top + w.y;
            const travel = pinnedGrid
              ? span(target.y, sectorTop - viewH * .65, sectorTop + viewH * .03)
              : span(-center, -viewH * 1.23, -viewH * .76);
            const progress = uniforms.uSectorProgress.value[n];
            // Pinned grids release together. In a long grid each row releases as it scrolls up.
            const departure = pinnedGrid
              ? span(target.y, serviceTop - viewH * 1.13, serviceTop - viewH * .48)
              : span(-center, -viewH * .31, viewH * .12);
            progress.x = damp(progress.x, travel, 8, dt);
            progress.z = damp(progress.z, departure, 10, dt);
            progress.y = smooth(clamp((progress.x - .78) / .22)) * (1 - smooth(clamp(progress.z / .29)));
            shown[n] = progress.y;
            windowAt.set((bounds.left + w.x) * pixel - halfW, halfH - (center - w.bob) * pixel, 0);
            windowTurn.setFromEuler(windowEuler.set(w.rx, w.ry, 0));
            uniforms.uSectorM.value[n].compose(windowAt, windowTurn, windowSize.setScalar(w.size * pixel)).premultiply(modelInverse);
          });
        } else if (uniforms.uSectorProgress.value.some(p => p.z !== 1)) {
          sectors.shown.fill(0);
          uniforms.uSectorProgress.value.forEach(p => p.set(1, 0, 1));
        }
      }
      if (glass) {
        const pixel = (2 * halfH) / viewH, down = pinned.top + pinned.down + clamp(target.y - pinned.top, 0, pinned.hold) - target.y;
        glass.windows.forEach((w, n) => {
          windowAt.set(((2 * (pinned.left + w.x)) / pinned.width - 1) * halfW, halfH - (down + w.y - w.bob) * pixel, 0);
          windowTurn.setFromEuler(windowEuler.set(w.rx, w.ry, 0));
          uniforms.uWinM.value[n].compose(windowAt, windowTurn, windowSize.setScalar(w.size * pixel)).premultiply(modelInverse);
          uniforms.uWin.value.setComponent(n, state.windows[n].win);
          const solid = smooth(clamp(state.windows[n].solid));
          glass!.shown[n] = solid;
          uniforms.uWinSolid.value.setComponent(n, solid);
        });
      } else uniforms.uWin.value.setScalar(0);
      uniforms.uToGlass.value = state.toGlass;
      uniforms.uSolidM.value = mP;
      uniforms.uGlassPoint.value = k;
      uniforms.uToSports.value = state.toSports;
      const sR = smooth(clamp(state.sReveal));
      uniforms.uSolidS.value = sR;

      // the stream's ripple speeds up with its energy; integrating speed × dt keeps the wave continuous
      // however fast the energy changes (e.g. a programmatic glide back to the top)
      uniforms.uStreamPhase.value = (uniforms.uStreamPhase.value + dt * (2 + clamp(state.local0) * 6) * idle) % (Math.PI * 2000);
      uniforms.uLocal.value.set(state.local0, state.local1, lift / 0.95, state.local3);
      // vault: unlock the handle, then swing the door fully open
      uniforms.uSpin.value = smooth(clamp(state.local3 / 0.18)) * Math.PI * 1.25;
      uniforms.uDoor.value = smooth(clamp((state.local3 - 0.15) / 0.3)) * 1.9;
      uniforms.uStage.value = s;
      uniforms.uTime.value = t;
      // cursor push is off for the Momentum morph (the camera is very close there, so it would scatter the glass)
      // (it comes back once the particles head out to the balls and the camera is home)
      uniforms.uHover.value = state.hover * (1 - smooth(clamp(state.toGlass / 0.25)) * (1 - sp));
      uniforms.uDisperse.value = smooth(clamp(state.disperse));
      // (with reduced motion nothing forms the windows, so the stream leaves instead of lying behind them)
      points.visible = uniforms.uDisperse.value < 0.999 && !(reducedMotion && state.stage < 0.5 && target.y > sectorTop - viewH * 0.5);

      // once particles settle into a form, the solid model dissolves in and takes over;
      // it dissolves back out as soon as the next morph (or the vault → glass morph) begins
      const settle = (n: number) => smooth(clamp((w[n] - 0.55) / 0.4));
      const loaderSolid = settle(1);
      // loader-only lighting fades with the solid loader (the shadow pass can't see the dissolve)
      const loaderLit = smooth(clamp((loaderSolid - 0.7) / 0.3));
      keyLight.shadow.intensity = 0.9 * loaderLit;
      // redraw the shadow map only while the solid loader is visible (it was a full extra pass every frame)
      if (loaderSolid > 0.002) renderer.shadowMap.needsUpdate = true;
      skyFill.intensity = 0.22 * loaderSolid;
      bounce.intensity = 0.55 * loaderSolid;
      const vaultSolid = settle(2) * (1 - smooth(clamp(state.toGlass / 0.3)));
      uniforms.uSolid.value = Math.max(loaderSolid, vaultSolid);
      solids.update({ reveal: [sR, loaderSolid, vaultSolid], apart: state.local1, lift, spin: uniforms.uSpin.value, door: uniforms.uDoor.value });

      applyPalette(state.tone);
      focus.copy(model.position).lerp(momentum.group.getWorldPosition(focusM), Math.max(mP, state.toGlass) * (1 - sp)).project(camera);
      bgUniforms.uFocus.value.set(focus.x, focus.y);
      bgUniforms.uFocusAmount.value = Math.max(1 - dolly, state.toGlass * (1 - sp), mP, sR) * (1 - uniforms.uDisperse.value);
      bgUniforms.uTime.value = t * idle;
      bgUniforms.uScroll.value = state.scroll / viewH;
      applyRays(state.tone);
      updateSurveyMap(t, target.y);
      // the art deco line-work belongs to the vault section and moves with the scroll position
      bgUniforms.uDeco.value = smooth(clamp(1 - Math.abs(state.tone - VAULT) * 1.3));
      // vault section: no floating specks or dust — only the vault itself
      ambientUniforms.uAmount.value = 1 - bgUniforms.uDeco.value;
      uniforms.uQuiet.value = bgUniforms.uDeco.value;
      bgUniforms.uDecoT.value = state.scroll / viewH;
      // the ASL mark shows with the vault section and is gone once the camera is inside the vault
      // (it waits for the camera to come back out of the vault, and stays clear of the loader drive)
      updateLogo(bgUniforms.uDeco.value * w[2] * (1 - smooth(clamp((dolly - 0.2) / 0.4))));
      ambientUniforms.uTime.value = t * idle;
      ambientUniforms.uScroll.value = (state.scroll / viewH) * halfH * 0.9;

      renderer.render(scene, camera);
      if (!reducedMotion) raf = requestAnimationFrame(frame);
    }

    let onStaticScroll: (() => void) | undefined;
    if (reducedMotion) {
      onStaticScroll = () => frame(performance.now());
      window.addEventListener("scroll", onStaticScroll, { passive: true });
      frame(performance.now());
    } else {
      frame(performance.now());
    }
    container.classList.add("is-ready");

    // compile every material up front (the solid loader, vault, balls and Momentum objects are hidden
    // at first), so the first time each one appears mid-scroll doesn't stall on shader compilation;
    // (compile() only starts the GPU link, which runs in parallel where the browser supports it;
    // compileAsync() is avoided: it throws on a material it can't prepare ahead of time)
    const hasIdle = typeof window.requestIdleCallback === "function";
    const warmup = () => { try { renderer.compile(scene, camera); } catch { /* compiles lazily instead */ } };
    let warmJob: number | ReturnType<typeof setTimeout> = 0;

    // The page opens on the finished scene: once the graphics card has drawn the first frame and frames come
    // at an even pace, the wall in front of it splits (page-split.tsx). The work for the sections further down
    // waits until the wall is out of the way, so nothing competes with it.
    let laterTimer = 0, settleRaf = 0;
    const later = () => {
      startMap();
      warmJob = hasIdle ? window.requestIdleCallback(warmup, { timeout: 2000 }) : globalThis.setTimeout(warmup, 300);
    };
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const drawn = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    let before = performance.now(), even = 0, drawnAt = 0;
    const settle = (now: number) => {
      if (!drawnAt && (!drawn || gl.getSyncParameter(drawn, gl.SYNC_STATUS) === gl.SIGNALED)) drawnAt = now;
      even = drawnAt && now - before < 40 ? even + 1 : 0;
      before = now;
      if (even < 3 && !(drawnAt && now - drawnAt > 500)) { settleRaf = requestAnimationFrame(settle); return; }
      gl.deleteSync(drawn);
      openWall();
      laterTimer = window.setTimeout(later, 1100);
    };
    if (reducedMotion) later(); else settleRaf = requestAnimationFrame(settle);

    return () => {
      sectors?.shown.fill(1);
      glass?.shown.fill(1); // nobody forms the windows any more: show them
      cancelAnimationFrame(raf);
      cancelAnimationFrame(settleRaf);
      window.clearTimeout(laterTimer);
      if (onStaticScroll) window.removeEventListener("scroll", onStaticScroll);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      resizeObserver.disconnect();
      geometry.dispose();
      material.dispose();
      background.geometry.dispose();
      (background.material as THREE.Material).dispose();
      (logoTexture as THREE.Texture | null)?.dispose();
      (mapTexture as THREE.CanvasTexture | null)?.dispose();
      ambientGeometry.dispose();
      (ambient.material as THREE.Material).dispose();
      momentum.dispose();
      solids.dispose();
      if (hasIdle) window.cancelIdleCallback(warmJob as number); else globalThis.clearTimeout(warmJob as ReturnType<typeof setTimeout>);
      envMap.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      veilEl.remove();
      document.documentElement.classList.remove("gp-loader-on");
    };
  }, [shapes]);

  return <div ref={containerRef} className="gp-morph-scene" aria-hidden="true" />;
}
