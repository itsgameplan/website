/**
 * The third scene of /marketing: one landscape seen through four tall panels (red, gold, blue, night), with its reflection in a lake.
 * Hills, contour lines, sky and water are worked out in the shader; the rocks and the burning pine are drawn once, here, on canvases.
 * Everything is placed on a sheet 1000 units wide and 2000 high, y pointing down, with the waterline at 1066.
 */

/** A smooth line through points given as x, y, x, y…: its y at `at`. */
export function curve(p: number[], at: number) {
  const n = p.length / 2, x = (i: number) => p[i * 2], y = (i: number) => p[i * 2 + 1];
  const slope = (i: number) => i === 0 || i === n - 1 ? 0 : (y(i + 1) - y(i - 1)) / (x(i + 1) - x(i - 1));
  let k = 0;
  while (k < n - 2 && at > x(k + 1)) k++;
  const w = x(k + 1) - x(k), t = (at - x(k)) / w, u = 1 - t;
  return y(k) * u * u * (1 + 2 * t) + slope(k) * w * t * u * u + y(k + 1) * t * t * (3 - 2 * t) - slope(k + 1) * w * t * t * u;
}

/** The sky at the very top of each panel; the ribbons take on these colours as they run into them. */
export const TOPS = `const vec3 HIGH[4] = vec3[4](vec3(.52, .045, .03), vec3(.96, .72, .33), vec3(.13, .30, .38), vec3(.016, .036, .095));`;

/** `NOISE` (noise and grain) comes from lib/prism-scene.ts, which also draws this. */
export const panelsShader = (noise: string) => `#version 300 es
precision highp float;
out vec4 colour;
uniform sampler2D uGrain, uRocks, uPine; uniform highp sampler2D uRidges;
uniform vec2 uSize, uMove; uniform float uTime, uDot, uGrit, uPan, uAcross, uBlock, uTall, uTop, uZoom; uniform vec2 uFocus, uCentre;
uniform vec3 uFill[28], uLow[28], uLine[28], uRim[28];
${noise}
const float WATER = 1066.;
${TOPS}
const vec3 NEAR[4] = vec3[4](vec3(1., .23, .10), vec3(1., .88, .56), vec3(.66, .75, .78), vec3(.035, .085, .21));
const vec3 SUN[4] = vec3[4](vec3(1., .30, .12), vec3(1., .93, .62), vec3(.93, .95, .92), vec3(.05, .11, .26));
const vec3 DEEP[4] = vec3[4](vec3(.20, .0, .0), vec3(.42, .19, .05), vec3(.02, .15, .20), vec3(0.));

// x: height of a ridge at x, y: its slope
vec2 ridge(float x, int i){
  float u = clamp((x + 20.) / 1040., .003, .996) * 511.; int k = int(u); float t = u - float(k);
  float z = texelFetch(uRidges, ivec2(k - 1, i), 0).r, a = texelFetch(uRidges, ivec2(k, i), 0).r, b = texelFetch(uRidges, ivec2(k + 1, i), 0).r, e = texelFetch(uRidges, ivec2(k + 2, i), 0).r;
  float p = (b - z) * .5, q = (e - a) * .5, v = 1. - t; // smooth in height and in slope: the contour lines show every kink
  return vec2(a * v * v * (1. + 2. * t) + p * t * v * v + b * t * t * (3. - 2. * t) - q * t * t * v, mix(p, q, t) * 511. / 1040.);
}
// noise again, blended here: the texture unit blends in steps, which thin lines would show
float even(vec2 p){
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  float a = texelFetch(uGrain, i & 255, 0).r, b = texelFetch(uGrain, (i + ivec2(1, 0)) & 255, 0).r, c = texelFetch(uGrain, (i + ivec2(0, 1)) & 255, 0).r, d = texelFetch(uGrain, (i + 1) & 255, 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float knot(vec2 q, vec2 c, vec2 r){ vec2 d = (q - c) / r; d.x *= uBlock / uTall; return exp(-dot(d, d)); }

// the panels can be wider than the sheet is drawn; what should keep its shape is measured with 'wider'
vec3 picture(vec2 q, int n, float px){
  float wider = uBlock / uTall;
  float up = smoothstep(0., 700., q.y);
  vec3 c = mix(HIGH[n], NEAR[n], n == 3 ? up * up : up);
  // long thin clouds, and stars in the night
  float cloud = smoothstep(.52, .80, noise(vec2(q.x * .006 + uTime * .02, q.y * .035)) * .7 + noise(vec2(q.x * .013 - uTime * .015, q.y * .09)) * .3) * smoothstep(330., 480., q.y) * smoothstep(760., 600., q.y);
  c = mix(c, c * (n == 0 ? vec3(.80, .55, .6) : vec3(1.14)), cloud * (n == 1 || n == 3 ? .15 : .55));
  if (n == 3) {
    vec2 g = q * vec2(wider, 1.) / 34., f = fract(g) - .5; float s = textureLod(uGrain, (floor(g) + .5) / 256., 0.).r;
    c += vec3(.8, .86, 1.) * step(.86, s) * smoothstep(1.7, .3, length(f * 34. + vec2(s * 40. - 37., 0.))) * (.45 + .4 * sin(uTime * (.6 + s) + s * 90.)) * smoothstep(620., 380., q.y);
  }
  vec2 sun = (q - vec2(499., 1045.)) * vec2(wider, 1.2);
  for (int i = 0; i < 7; i++) {
    int k = i * 4 + n;
    vec2 at = vec2(q.x + uMove.x * (float(i) - 3.) * 1.6, q.y);
    vec2 r = ridge(at.x, i);
    float d = (at.y - r.x) * mix(1. / sqrt(1. + r.y * r.y / wider / wider), .74, smoothstep(0., 110., at.y - r.x));
    // contour lines follow the ridge, wander further down, and close into rings round a few knots
    float f = d + (even(at * vec2(.0092 * wider, .0075) + float(i) * 17.) - .5) * 105. * smoothstep(0., 230., d) + (even(at * vec2(.019 * wider, .019) + float(i) * 31.) - .5) * 15. * smoothstep(0., 140., d);
    if (i == 0) f += 105. * knot(at, vec2(437., 572.), vec2(48., 70.)) + 60. * knot(at, vec2(720., 700.), vec2(30., 40.));
    if (i == 1) f += 70. * knot(at, vec2(371., 712.), vec2(38., 34.));
    if (i == 5) f += 100. * knot(at, vec2(4., 985.), vec2(60., 60.));
    float v = (f + uTime * .8) / (i == 6 ? 10.5 : 8.6), wide = fwidth(v);
    float line = smoothstep(.5 * wide + .085, max(.085 - .5 * wide, 0.), abs(fract(v) - .5)) * smoothstep(.62, .3, wide) * min(1., .55 + .06 / wide);
    float far = exp(-length(sun) / 175.);
    vec3 fill = mix(uFill[k], uLow[k], smoothstep(-10., 270., d));
    fill = mix(fill, uLine[k], line * (i == 2 && n == 2 ? .62 : .72) * (1. - .55 * far));
    fill = mix(fill, uRim[k], smoothstep(2.6 + px, 1.2, abs(d - 1.2)) * .95);
    fill += uRim[k] * exp(-max(d, 0.) / 16.) * (i == 2 || i >= 4 ? .16 : .03);
    fill = mix(fill, SUN[n], min(1., far * (n == 3 ? .25 : n == 0 ? .35 : n == 1 ? .92 : .74)));
    c = mix(c, fill, smoothstep(-px, px, d));
  }
  c += SUN[n] * exp(-length(sun) / 70.) * (n == 1 ? .30 : n == 2 ? .16 : .03);
  // the rocks and the pine, which lights them
  vec2 t = (q - vec2(590., 460.)) / vec2(420., 640.);
  if (t.x > -.6 && t.y > -.3 && t.y < 1.2) {
    vec2 in_ = clamp(t, 0., 1.);
    vec4 rock = textureLod(uRocks, in_, 0.) * step(abs(t.x - .5), .5) * step(abs(t.y - .5), .5);
    c = mix(c, rock.rgb / max(rock.a, .01), rock.a);
    float burn = .9 + .1 * noise(vec2(uTime * 1.3, 4.)), away = exp(-length(t - in_) * 9.);
    // the pine keeps its shape, standing where its trunk meets the rock
    vec2 pine_ = vec2((q.x - 915.) * wider + 915. - 590., q.y - 460.) / vec2(420., 640.), pin = clamp(pine_, 0., 1.);
    away = exp(-length(pine_ - pin) * 9.);
    vec2 sway = vec2((noise(vec2(q.y * .03, uTime * .5)) - .5) * .010 * smoothstep(.42, .1, t.y), 0.);
    vec4 pine = textureLod(uPine, pin + sway, max(0., log2(2. * px)));
    c = mix(c, pine.rgb / max(pine.a, .01) * (.95 + .15 * burn), pine.a);
    vec3 halo = textureLod(uPine, pin, 4.5).rgb * .55 + textureLod(uPine, pin, 6.).rgb * .75;
    c += halo * vec3(1., .52, .16) * burn * away * (n == 3 ? 1. : .35);
  }
  return c;
}

void main(){
  // the way in: 'uFocus' comes to 'uCentre', larger
  vec2 v = vec2((gl_FragCoord.x - uSize.x * .5) / uSize.y, 1. - gl_FragCoord.y / uSize.y);
  vec2 w = uFocus + (v - uCentre) / uZoom;
  vec2 s = vec2(w.x - uAcross, w.y + uPan - uTop) / vec2(uBlock, uTall) * 1000. + vec2(500., 0.);
  if (s.y < 0.) discard; // above this they are still ribbons
  int n = int(clamp(floor(s.x / 250.), 0., 3.));
  float px = 1000. / (uTall * uSize.y * uZoom), fine = 1000. / (uBlock * uSize.y * uZoom);
  vec2 b = abs(s - vec2(125.6 + 249.6 * float(n), 500.)) - vec2(119.5, 1490.) + 92.;
  float out_ = length(max(b, 0.)) + min(max(b.x, b.y), 0.) - 92., cover = smoothstep(fine * .6, -fine * .6, out_);
  vec2 q = s; float under = q.y - WATER, wet = step(0., under);
  if (under > 0.) {
    float w = smoothstep(0., 60., under);
    q.y = WATER - under * .985 + (even(vec2(q.x * .012, under * .055 - uTime * .4)) - .5) * 9. * w;
    q.x += (even(vec2(q.x * .01 + 9., under * .06 - uTime * .45)) - .5) * 12. * w;
  }
  vec3 c = picture(q, n, px * (1. + wet * 1.5));
  if (under > 0.) {
    c = mix(c, DEEP[n], smoothstep(120., 940., under) * .78);
    c *= .96 + .06 * even(vec2(q.x * .004, under * .07 - uTime * .3));
    c += SUN[n] * exp(-under / 5.) * .22 * (n == 3 ? .3 : 1.);
  }
  // a thin lit edge, as on glass
  c += (n == 3 ? vec3(.10, .13, .22) : c * .22 + .03) * smoothstep(fine * 1.6 + 1.2, 0., abs(out_ + 1.4)) * smoothstep(0., 260., s.y);
  colour = vec4(grainy(c), cover);
}`;

/** Seven ridges from the back to the front, as points the line passes through. */
const RIDGES = [
  [-20, 760, 60, 720, 130, 668, 175, 605, 245, 530, 300, 492, 345, 452, 385, 385, 437, 360, 485, 385, 520, 425, 550, 490, 590, 520, 625, 565, 665, 598, 700, 628, 745, 655, 800, 705, 860, 747, 1020, 830],
  [-20, 900, 100, 780, 160, 745, 245, 690, 290, 630, 335, 565, 380, 547, 420, 565, 460, 640, 500, 705, 540, 735, 620, 790, 760, 900, 1020, 1100],
  [-20, 1120, 200, 1000, 300, 900, 360, 852, 420, 815, 495, 785, 530, 755, 570, 695, 625, 661, 680, 690, 720, 745, 760, 795, 820, 825, 880, 850, 1020, 900],
  [-20, 900, 100, 800, 180, 765, 245, 800, 300, 815, 350, 855, 400, 895, 450, 950, 500, 1030, 540, 1100, 1020, 1300],
  [-20, 742, 50, 692, 105, 668, 140, 700, 180, 775, 245, 868, 300, 925, 350, 955, 420, 1000, 500, 1064, 560, 1110, 1020, 1300],
  [-20, 836, 30, 840, 80, 862, 130, 915, 190, 950, 245, 946, 300, 946, 350, 965, 410, 1010, 500, 1066, 540, 1110, 1020, 1300],
  [-20, 1300, 440, 1110, 505, 1030, 560, 1010, 600, 985, 645, 915, 680, 850, 715, 829, 750, 838, 790, 880, 830, 950, 880, 1030, 940, 1110, 1020, 1300],
];
/** For each ridge, its colours in the four panels: at the top, further down, the contour lines, and the line of the ridge itself. */
const INKS = [
  ["c62a1a d99a52 46687a 0b1b44", "f24a26 f0b565 8ba2aa 0a1636", "5c0d08 8c4a18 1a3543 2c5fa8", "7a120a a85a20 1c3a4a 3a72c0"],
  ["e23a20 f3c264 9db2b9 101f48", "ff5630 ffe08c c2cdcd 0c1a3c", "8a1609 b06c22 5a7683 2c5a9a", "a01c0c b8701f 6f8a95 3468ac"],
  ["a02212 dcaa66 174f69 0b224e", "c83420 f6d084 a3bac3 0a1a3c", "ff9566 fbe3ac c4e6f2 3d86d0", "ff7a50 f8dfa6 62cdf2 4a9ae6"],
  ["d42a18 d48732 8090a0 0a1836", "ee4224 f7c052 90a0b0 0a1836", "6c0a06 f8cf86 c0d0d8 305890", "ff5a38 ffd98c c0d0d8 305890"],
  ["470408 aa6428 607080 081428", "2a0204 dc9a3e 607080 081428", "d94a34 f2b768 c0d0d8 305890", "ff4e30 ffc66e c0d0d8 305890"],
  ["3a0306 94541f 506070 081428", "160102 d28a34 506070 081428", "e8603f f8cb80 c0d0d8 305890", "ff5534 ffcf78 c0d0d8 305890"],
  ["300204 94541f 54768a 0a1a3a", "300204 94541f b9c7cc 081430", "e06040 f8c878 f6dca6 b98d4c", "e06040 f8c878 ffe9b4 e0ae62"],
];

/** The same numbers on every visit. */
function dice(seed: number) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Rocks and pine on canvases of their own: the piece of the sheet from (590, 460) to (1010, 1100), at twice its size. */
function drawRocks() {
  const make = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 840; canvas.height = 1280;
    const g = canvas.getContext("2d")!;
    g.scale(2, 2); g.translate(-590, -460); g.lineJoin = "round"; g.lineCap = "round";
    return { canvas, g };
  };
  const rocks = make(), pine = make(), roll = dice(11);

  {
    const g = rocks.g;
    const outline = [598, 1072, 612, 1062, 632, 1056, 650, 1036, 676, 1026, 700, 1030, 712, 1010, 738, 990, 756, 970, 772, 962, 780, 940, 800, 932, 806, 900, 818, 872, 822, 842, 838, 836, 850, 800, 866, 786, 868, 750, 884, 732, 908, 722, 934, 728, 950, 706, 972, 700, 984, 688, 1012, 682, 1012, 1080, 598, 1080];
    const top = (x: number) => { for (let i = 0; i < outline.length - 6; i += 2) if (x <= outline[i + 2]) return outline[i + 1] + (outline[i + 3] - outline[i + 1]) * Math.max(0, (x - outline[i]) / (outline[i + 2] - outline[i] || 1)); return 1080; };
    g.beginPath(); outline.forEach((v, i) => { if (i % 2 === 0) { if (i) g.lineTo(v, outline[i + 1]); else g.moveTo(v, outline[1]); } }); g.closePath();
    g.fillStyle = "#04050a"; g.fill(); g.save(); g.clip();
    // tall split blocks, from the back at the top to the front at the water
    const blocks = Array.from({ length: 300 }, () => { const x = 600 + roll() * 412, y = top(x) + Math.pow(roll(), 1.2) * (1085 - top(x)); return { x, y }; }).sort((a, b) => a.y - b.y);
    for (const { x, y } of blocks) {
      const steep = Math.max(0, Math.min(1, (x - 740) / 120)), big = Math.pow(roll(), 2), w = 7 + roll() * 10 + big * 20, h = (8 + roll() * 9 + big * 18) * (1 + steep * 1.9), lean = (roll() - .5) * 7;
      const p = [x - w, y + h * .35, x - w * .86 + lean, y - h * (.62 + roll() * .2), x - w * .3 + lean, y - h * (.8 + roll() * .16), x + w * .62 + lean, y - h * (.74 + roll() * .2), x + w, y - h * (.1 + roll() * .4), x + w * .8, y + h, x - w * .7, y + h];
      const warm = Math.max(0, 1 - Math.hypot(x - 905, (y - 715) * .8) / 215), shade = 5 + roll() * 9;
      const fill = g.createLinearGradient(x - w, y - h, x + w * .6, y + h);
      fill.addColorStop(0, `rgb(${shade + 8 + warm * 62} ${shade + 9 + warm * 24} ${shade + 17 - warm * 6})`); fill.addColorStop(.5, `rgb(${shade * .6 + warm * 16} ${shade * .6 + warm * 6} ${shade * .9})`); fill.addColorStop(1, "#010103");
      g.beginPath(); for (let i = 0; i < p.length; i += 2) if (i) g.lineTo(p[i], p[i + 1]); else g.moveTo(p[0], p[1]); g.closePath();
      g.fillStyle = fill; g.fill();
      g.strokeStyle = "rgba(0,0,0,.75)"; g.lineWidth = 1.1; g.stroke();
      g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[2], p[3]); g.lineTo(p[4], p[5]); g.lineTo(p[6], p[7]);
      g.strokeStyle = warm > .04 ? `rgba(${255},${120 + warm * 50},${40 + warm * 20},${Math.min(.9, warm * 1.15)})` : `rgba(70,92,125,${.10 + roll() * .16})`; g.lineWidth = .7 + warm * .7; g.stroke();
    }
    g.restore();
  }

  {
    const g = pine.g;
    // trunk and boughs: a dark core with a lit side
    const boughs: [number, number[]][] = [
      [9.5, [917, 730, 914, 700, 896, 682, 889, 655]], [6.4, [889, 655, 880, 632, 890, 612, 886, 590]], [4, [886, 590, 880, 566, 892, 548, 886, 516]],
      [3.4, [888, 654, 872, 640, 850, 654, 822, 646]], [3.2, [893, 668, 916, 646, 930, 654, 956, 640]], [2.6, [886, 612, 868, 588, 850, 602, 832, 586]], [2.6, [888, 604, 904, 588, 920, 596, 936, 584]], [2, [887, 556, 872, 546, 860, 550, 848, 544]], [2, [888, 552, 904, 544, 912, 552, 924, 548]],
    ];
    for (const [ink, scale, shift] of [["#3a1204", 1, 0], ["#a8480f", .7, -.8], ["#ff9c3c", .2, -2.6]] as const) for (const [w, p] of boughs) {
      g.beginPath(); g.moveTo(p[0] + shift, p[1]); g.bezierCurveTo(p[2] + shift, p[3], p[4] + shift, p[5], p[6] + shift, p[7]);
      g.strokeStyle = ink; g.lineWidth = w * scale * (w > 5 ? 1.45 : 1.2); g.stroke();
    }
    // pads of needles, each a fan of short strokes, dark underneath and white-hot on top
    const pads = [[886, 506, 27, 17], [866, 520, 20, 11], [908, 522, 20, 11], [850, 541, 25, 12], [886, 536, 18, 9], [922, 547, 23, 11], [832, 580, 33, 14], [858, 574, 16, 9], [936, 581, 31, 13], [912, 578, 15, 8], [812, 643, 37, 16], [844, 636, 25, 13], [832, 626, 22, 9], [934, 622, 32, 14], [962, 636, 33, 15], [918, 614, 16, 8]];
    for (const [cx, cy, rx, ry] of pads) for (let i = 0; i < 520; i++) {
      const depth = i / 520, a = roll() * Math.PI * 2, r = Math.sqrt(roll());
      const x = cx + Math.cos(a) * r * rx, y = cy + Math.sin(a) * r * ry * .72 + ry * .12;
      const way = Math.atan2((y - cy) * 1.5 - ry * .75, x - cx) + (roll() - .5) * .8, long = 4 + roll() * 6.5;
      const hot = Math.max(0, Math.min(1, .5 - (y - cy) / ry * .5 + (roll() - .5) * .5)) * depth;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(way) * long, y + Math.sin(way) * long);
      g.strokeStyle = `rgb(255 ${Math.round(72 + hot * 150 + depth * 28)} ${Math.round(4 + hot * hot * 120)} / ${.55 + depth * .4})`; g.lineWidth = .55 + roll() * .5; g.stroke();
    }
  }
  return { rocks: rocks.canvas, pine: pine.canvas };
}

/** Puts what the shader looks up on texture units 2, 3 and 4. `list` gives the colours for its four lists. */
export function panelsArt(gl: WebGL2RenderingContext) {
  const heights = new Float32Array(512 * RIDGES.length);
  RIDGES.forEach((p, row) => {
    for (let s = 0; s < 512; s++) {
      const at = -20 + s / 511 * 1040;
      heights[row * 512 + s] = curve(p, at) + Math.sin(at * .13 + row) * (row === 0 ? 2.2 : .8);
    }
  });
  const make = (unit: number) => { const made = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, made); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return made; };
  const ridges = make(2);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 512, RIDGES.length, 0, gl.RED, gl.FLOAT, heights);
  const art = drawRocks();
  const pictures = [art.rocks, art.pine].map((canvas, i) => {
    const made = make(3 + i);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    return made;
  });
  const list = (which: number) => Float32Array.from(INKS.flatMap((row) => row[which].split(" ").flatMap((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255))));
  return { textures: [ridges, ...pictures], colours: { uFill: list(0), uLow: list(1), uLine: list(2), uRim: list(3) } };
}
