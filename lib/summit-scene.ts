/**
 * The fifth scene of /marketing: a mountain in front of a large sun, layer behind layer in the mist, and the bank of cloud the camera
 * rises through to get there. The title is drawn by the browser on a canvas and hung between the sun and the mountain.
 * The sheet is 1000 units to a window height on a wide screen, x from the middle, y pointing down; the summit is at (0, 318).
 */

/** `NOISE` (noise and grain) comes from lib/prism-scene.ts, which also draws this. */
export const summitShader = (noise: string) => `#version 300 es
precision highp float;
out vec4 colour;
uniform sampler2D uGrain, uTitle; uniform highp sampler2D uRidge;
uniform vec2 uSize, uMove; uniform float uTime, uDot, uGrit, uUnits, uTop, uLift, uOff, uBank, uWordsX, uWordsY, uShown, uAway, uSink; uniform vec2 uHold; uniform vec2 uWords;
${noise}
const vec3 DARK[8] = vec3[8](vec3(.36, .33, .40), vec3(.17, .19, .27), vec3(.17, .23, .32), vec3(.19, .27, .36), vec3(.36, .48, .56), vec3(.075, .145, .205), vec3(.06, .125, .185), vec3(.03, .075, .115));
const vec3 PALE[8] = vec3[8](vec3(.62, .54, .56), vec3(.62, .64, .71), vec3(.52, .60, .68), vec3(.52, .62, .69), vec3(.50, .61, .68), vec3(.24, .36, .44), vec3(.22, .34, .42), vec3(.05, .11, .155));
const vec3 MIST[8] = vec3[8](vec3(.86, .74, .70), vec3(.70, .76, .80), vec3(.71, .78, .81), vec3(.72, .79, .82), vec3(.70, .78, .81), vec3(.30, .43, .51), vec3(.25, .38, .46), vec3(.05, .11, .16));
// where the mist begins below each ridge and where it is all there is; the line each face falls away from; how near the layer is
const vec2 FADE[8] = vec2[8](vec2(20., 200.), vec2(120., 370.), vec2(60., 245.), vec2(30., 180.), vec2(5., 105.), vec2(40., 420.), vec2(40., 420.), vec2(20., 200.));
const float CREST[8] = float[8](290., 2., 34., 102., 140., -1500., 1500., 0.);
const float NEAR[8] = float[8](.55, .62, .69, .74, .80, .90, .96, 1.04);

float soft(vec2 p){
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * (3. - 2. * f);
  float a = texelFetch(uGrain, i & 255, 0).r, b = texelFetch(uGrain, (i + ivec2(1, 0)) & 255, 0).r, c = texelFetch(uGrain, (i + ivec2(0, 1)) & 255, 0).r, d = texelFetch(uGrain, (i + 1) & 255, 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
const mat2 R = mat2(.8, .6, -.6, .8);
float puff(vec2 p){ return soft(p) * .5 + soft(R * p * 2.1 + 3.) * .25 + soft(R * R * p * 4.3 + 7.) * .135 + soft(R * p * 8.9 + 11.) * .075 + soft(p * 18.) * .04; }

// one mountain: snow and rock in streaks that run down its two sides, sinking into mist
vec3 face(vec2 q, float d, int i, vec2 sun){
  float w = soft(q * .011 + float(i) * 5.) - .5, w2 = soft(q * .034 + float(i) * 9.) - .5;
  float x = q.x - CREST[i] - w * d * .55 - w2 * 16., right = smoothstep(-2., 2., x), way = x > 0. ? 1. : -1.;
  vec2 p = q + vec2(w, w2) * vec2(46., 20.);
  float across = p.x * .80 - way * p.y * .60, along = p.x * way * .60 + p.y * .80;
  float a = soft(vec2(across * .046, along * .0095) + float(i) * 13.), b = soft(vec2(across * .125, along * .023) + float(i) * 23.), c = soft(vec2(across * .30, along * .055) + 5.);
  float v = a * .42 + b * .36 + c * .22, crisp = .018 + .02 * smoothstep(0., 260., d);
  float snow = smoothstep(.53 - crisp, .53 + crisp, v + .05 * right - .10 * smoothstep(70., 0., d)), half_ = smoothstep(.43 - crisp, .43 + crisp, v);
  vec3 dark = DARK[i], pale = PALE[i];
  float warm = exp(-length(q - sun) / 300.) * (i < 4 ? 1. : 0.);
  dark = mix(dark, vec3(.33, .16, .15), warm * .8 * smoothstep(150., 0., d));
  pale = mix(pale, vec3(.95, .60, .44), warm * smoothstep(260., 0., d) * (.45 + .4 * right));
  vec3 col = mix(dark, mix(dark, pale, .30), half_);
  col = mix(col, pale, snow * (i == 7 ? .2 : i > 4 ? .55 : .85));
  // the edge the sun looks over
  col += vec3(.95, .36, .16) * warm * exp(-d / 5.) * 1.1;
  float haze = smoothstep(FADE[i].x, FADE[i].y, d + (soft(vec2(q.x * .006 + uTime * .025 * NEAR[i], q.y * .016)) - .5) * 95.);
  // between the near hills the valley lies in brighter mist
  vec3 mist = i == 5 || i == 6 ? mix(MIST[i], vec3(.60, .70, .75), smoothstep(430., 40., abs(q.x)) * .75) : MIST[i];
  return mix(col, mist, haze);
}

vec3 view(vec2 v){
  float px = uUnits * uAway / uSize.y;
  vec2 q0 = vec2(v.x * uUnits, uTop + v.y * uUnits), sun = vec2(0., 395.);
  // each layer slides on its own while the camera rises, and again when they all go down and leave the sun; the near ones most
  float ds[8]; vec2 qs[8];
  for (int i = 0; i < 8; i++) {
    vec2 q = q0 + vec2(uMove.x * NEAR[i], (uOff - uSink * 1.4) * NEAR[i] * uUnits + uMove.y * NEAR[i] + (i > 4 ? uLift : 0.));
    float u = (abs(mod(q.x + 1300. + 5200., 5200.) - 2600.) / 2600.) * 4094.; u = 4094. - u; int k = int(u);
    float r = mix(texelFetch(uRidge, ivec2(k, i / 4), 0)[i % 4], texelFetch(uRidge, ivec2(k + 1, i / 4), 0)[i % 4], u - float(k));
    ds[i] = q.y - r; qs[i] = q;
  }
  int top = -1, under = -1;
  for (int i = 7; i >= 0; i--) { if (top < 0) { if (ds[i] > -px) top = i; } else if (under < 0 && ds[i] > 0.) under = i; }
  float cover = top < 0 ? 0. : smoothstep(-px, px, ds[top]);
  vec3 c = vec3(0.);
  if (cover < 1.) {
    if (under >= 0) c = face(qs[under], ds[under], under, sun);
    else {
      vec2 s = q0 + vec2(uMove.x * .3, uOff * .42 * uUnits + uMove.y * .3);
      c = mix(vec3(.925, .905, .82), vec3(.985, .885, .765), smoothstep(-150., 420., s.y)); c = mix(c, vec3(.965, .775, .66), smoothstep(380., 760., s.y));
      c = mix(c, vec3(1., .875, .80), smoothstep(.48, .75, puff(s * vec2(.0026, .0068) + vec2(uTime * .006, 0.))) * .75);
      float far = length(s - sun), breath = 1. + .05 * sin(uTime * .6);
      c = mix(c, vec3(1., .90, .66), min(1., (exp(-max(far - 270., 0.) / 60.) * .5 + exp(-max(far - 270., 0.) / 240.) * .45) * breath));
      vec3 disc = mix(vec3(1., .755, .43), vec3(.965, .50, .33), smoothstep(150., 640., s.y));
      disc += vec3(.10, .09, .05) * exp(-length(s - sun - vec2(30., 40.)) / 150.) * breath;
      disc = mix(disc, vec3(.93, .52, .27), smoothstep(5., 0., 270. - far) * .55);
      c = mix(c, disc, smoothstep(px, -px, far - 270.));
      // the title hangs in front of the sun and behind everything else
      vec2 t = (v - vec2(uWordsX - uMove.x * .0004, uWordsY)) / uWords + .5;
      if (uShown > 0. && t == clamp(t, 0., 1.)) c = mix(c, mix(vec3(.085, .165, .225), vec3(.20, .21, .27), t.y), texture(uTitle, t).a * uShown);
    }
  }
  if (cover > 0.) c = mix(c, face(qs[top], max(ds[top], 0.), top, sun), cover);
  return c;
}

void main(){
  vec2 v = vec2((gl_FragCoord.x - uSize.x * .5) / uSize.y, 1. - gl_FragCoord.y / uSize.y);
  float e = v.y - uBank, cloud = 0.; vec3 white = vec3(1.);
  if (abs(e) < 1.25) {
    vec2 p = vec2(v.x * 1.5, e * 2.3) + vec2(uTime * .012, 0.);
    vec2 bend = vec2(puff(p * .8 + 20.), puff(p * .8 + 60.)) - .5;
    float n = puff(p * 1.25 + bend * 1.5), lit = n - puff(p * 1.25 + bend * 1.5 + vec2(.05, -.13));
    cloud = smoothstep(.42, .66, n + 1.42 - abs(e) * 1.75);
    white = mix(vec3(.66, .755, .81), vec3(1., .965, .92), clamp(.55 + lit * 3.4 + (n - .5) * .9, 0., 1.));
    white = mix(white, vec3(1., .85, .72), clamp(-e * .7, 0., .5));
  }
  float there = step(e, 0.); // below the middle of the bank one still sees the river
  vec3 c = there > 0. && cloud < 1. ? view(uHold + (v - uHold) * uAway) : white;
  colour = vec4(grainy(mix(c, white, cloud)), max(there, cloud));
}`;

/** Points of the eight ridges, from the back to the front: x, y, x, y… */
const RIDGES = [
  [-1300, 860, -300, 800, 100, 600, 230, 500, 290, 478, 340, 500, 420, 545, 480, 540, 560, 590, 660, 600, 760, 650, 900, 670, 1300, 760],
  [-1300, 800, -1000, 735, -820, 690, -700, 640, -640, 655, -560, 600, -470, 585, -400, 535, -320, 505, -260, 448, -205, 436, -140, 375, -100, 380, -48, 338, 0, 318, 40, 342, 72, 385, 130, 420, 170, 418, 240, 470, 310, 505, 380, 560, 470, 590, 560, 640, 700, 680, 1000, 760, 1300, 810],
  [-1300, 960, -500, 880, -340, 800, -220, 715, -130, 650, -60, 590, -10, 540, 34, 512, 80, 540, 130, 585, 190, 610, 270, 655, 350, 690, 430, 745, 560, 800, 800, 880, 1300, 940],
  [-1300, 990, -200, 880, -70, 790, 10, 705, 60, 650, 102, 618, 140, 640, 190, 690, 260, 735, 340, 780, 430, 850, 600, 920, 1300, 990],
  [-1300, 960, -560, 850, -420, 815, -330, 835, -200, 860, -60, 845, 60, 800, 140, 772, 210, 792, 320, 830, 460, 850, 1300, 960],
  [-1300, 470, -1100, 520, -900, 575, -760, 618, -640, 668, -520, 705, -400, 760, -290, 800, -170, 862, -40, 915, 100, 965, 300, 1040, 1300, 1300],
  [-1300, 1330, -300, 1060, -120, 990, 20, 940, 140, 885, 270, 825, 380, 770, 500, 715, 620, 672, 760, 612, 900, 580, 1100, 520, 1300, 460],
  [-1300, 905, -900, 935, -700, 968, -540, 1000, -300, 1040, 0, 1070, 300, 1045, 520, 1005, 700, 970, 900, 938, 1300, 900],
];

/** Puts the ridges on texture unit 7. Rock is broken up in smaller and smaller steps; the nearest ridge carries trees. */
export function summitArt(gl: WebGL2RenderingContext) {
  const out = new Float32Array(4096 * 4 * 2);
  const at = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
  const step = (x: number) => { const i = Math.floor(x), f = x - i; return at(i) + (at(i + 1) - at(i)) * f; };
  const rough = [13, 17, 14, 12, 9, 15, 15, 9];
  RIDGES.forEach((p, row) => {
    for (let s = 0, k = 0; s < 4096; s++) {
      const x = -1300 + s / 4095 * 2600;
      while (k < p.length / 2 - 2 && x > p[k * 2 + 2]) k++;
      let y = p[k * 2 + 1] + (p[k * 2 + 3] - p[k * 2 + 1]) * (x - p[k * 2]) / (p[k * 2 + 2] - p[k * 2]);
      const seed = row * 100;
      y -= rough[row] * ((step(x / 46 + seed) - .5) + (step(x / 21 + seed + 30) - .5) * .8 + (step(x / 9 + seed + 60) - .5) * .5 + (step(x / 3.6 + seed + 90) - .5) * .22);
      if (row === 7) { const n = Math.floor(x / 11), f = x / 11 - n - .5, tall = (9 + 26 * at(n + 7)) * (step(x / 150 + 3) > .42 ? 1 : .15); y -= Math.max(0, 1 - Math.abs(f) * 2.3) * tall; }
      out[((row >> 2) * 4096 + s) * 4 + (row & 3)] = y;
    }
  });
  const made = gl.createTexture();
  gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, made);
  for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4096, 2, 0, gl.RGBA, gl.FLOAT, out);
  return made;
}

/**
 * Draws the title as large as it fits on texture unit 8: on one line where that is large enough, else each part on its own.
 * `room` is the space for it in window heights; returns the size it takes, in the same measure.
 */
export function summitTitle(gl: WebGL2RenderingContext, texture: WebGLTexture, title: HTMLElement, room: { wide: number; high: number }, pixels: number) {
  const parts = Array.from(title.children, (part) => (part.textContent ?? "").trim()), style = getComputedStyle(title);
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d")!;
  const font = (size: number) => `${style.fontWeight} ${size}px ${style.fontFamily}`;
  const measure = (text: string) => { g.font = font(200); g.direction = style.direction as CanvasDirection; g.textAlign = "center"; const m = g.measureText(text); return { text, wide: Math.max(m.actualBoundingBoxLeft, m.actualBoundingBoxRight) / 100, up: m.actualBoundingBoxAscent / 200, down: m.actualBoundingBoxDescent / 200 }; };
  const fit = (lines: ReturnType<typeof measure>[]) => {
    const high = lines.reduce((sum, line) => sum + line.up + line.down, 0) + .13 * (lines.length - 1);
    return { lines, high, size: Math.min(room.wide / Math.max(...lines.map((line) => line.wide)), room.high / high) };
  };
  const one = fit([measure(parts.join(" "))]), { lines, high, size } = one.size > .17 || parts.length < 2 ? one : fit(parts.map(measure));
  const em = size * pixels, edge = 6, wide = Math.max(...lines.map((line) => line.wide));
  canvas.width = Math.ceil(wide * em + edge * 2); canvas.height = Math.ceil(high * em + edge * 2);
  g.font = font(em); g.direction = style.direction as CanvasDirection; g.textAlign = "center"; g.fillStyle = "#fff";
  let y = edge;
  for (const line of lines) { g.fillText(line.text, canvas.width / 2, y + line.up * em); y += (line.up + line.down + .13) * em; }
  gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  return { wide: canvas.width / pixels, high: canvas.height / pixels };
}
