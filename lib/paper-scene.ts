/**
 * The fourth scene of /marketing: a river seen from above, cut out of stacked paper. An orange mountain on the left steps down to
 * light blue water, and on past it in teal; a boat lies in the bend. Each layer is everything to the left of one line, higher than
 * the next, so the lines, their shadows and their lit edges are all there is to work out. The boat is drawn once, here, on a canvas.
 * It is there all along as a miniature, in the gap between the golden and the blue panel: the camera only comes closer.
 * Units are those of the picture it follows: 750 wide, y pointing down, the boat at (380, 1100).
 */
import { curve } from "./panels-scene";

/** Where the mountain ends and the teal begins while the lines are still straight: the two sides of the gap between the panels. */
export const GAP = { left: 240, right: 640 };

/** `NOISE` (noise and grain) comes from lib/prism-scene.ts, which also draws this. */
export const paperShader = (noise: string) => `#version 300 es
precision highp float;
out vec4 colour;
uniform sampler2D uGrain, uBoat; uniform highp sampler2D uLines;
uniform vec2 uSize, uMove, uEye; uniform float uTime, uDot, uGrit, uUnits, uZoom, uSweep, uAmp, uMid, uSide;
${noise}
const vec3 INK[17] = vec3[17](
  vec3(.90, .36, .07), vec3(.93, .39, .08), vec3(.95, .41, .09), vec3(.97, .44, .11),
  vec3(.47, .78, .84), vec3(.51, .81, .865), vec3(.55, .835, .885), vec3(.59, .86, .905), vec3(.61, .875, .915),
  vec3(.24, .62, .68), vec3(.17, .56, .62), vec3(.045, .47, .53), vec3(.035, .445, .505), vec3(.03, .425, .485), vec3(.03, .41, .47), vec3(.028, .40, .455), vec3(.025, .385, .44));
// how far each layer stands above the next, as the length of its shadow
const float HIGH[16] = float[16](46., 40., 44., 58., 26., 34., 40., 62., 7., 13., 66., 58., 70., 60., 72., 64.);

// foam: the lines between cells that wander a little
float web(vec2 p){
  vec2 i = floor(p), f = p - i; float a = 9., b = 9.;
  for (int k = 0; k < 9; k++) {
    vec2 g = vec2(float(k % 3), float(k / 3)) - 1.;
    vec2 r = texelFetch(uGrain, ivec2(i + g) & 255, 0).rg;
    vec2 e = g + .5 + .42 * sin(uTime * .55 + r * 40.) - f; float d = dot(e, e);
    if (d < a) { b = a; a = d; } else b = min(b, d);
  }
  return sqrt(b) - sqrt(a);
}
// noise blended by hand and turned from step to step, so that no grid shows in the relief
float soft(vec2 p){
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  float a = texelFetch(uGrain, i & 255, 0).r, b = texelFetch(uGrain, (i + ivec2(1, 0)) & 255, 0).r, c = texelFetch(uGrain, (i + ivec2(0, 1)) & 255, 0).r, d = texelFetch(uGrain, (i + 1) & 255, 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float rough(vec2 p){
  const mat2 R = mat2(.8, .6, -.6, .8);
  p += (vec2(soft(p * .02), soft(p * .02 + 40.)) - .5) * 26.;
  float a = 1. - abs(soft(R * p * .042) * 2. - 1.), b = soft(R * R * p * .085 + 9.), c = soft(R * R * R * p * .19 + 23.);
  return a * .44 + b * .36 + c * .20;
}

void main(){
  vec2 v = vec2((gl_FragCoord.x - uSize.x * .5) / uSize.y, 1. - gl_FragCoord.y / uSize.y), o = v - uEye;
  float px = uUnits / (uZoom * uSize.y), crisp = 1. / (1. + px * .35);
  vec2 q = vec2(380., 1100.) + o * uUnits / uZoom;
  // seen from afar the lines run on, there and back
  float along = mod((q.y + 600.) / 2800. + 1., 2.) - 1., way = along < 0. ? -1. : 1.;
  float u = clamp(abs(along), .001, .998) * 1023.; int k = int(u);
  // on tall screens the shore swings away to the left below the boat, and leaves teal for the words
  float bend = clamp((q.y - 1215.) / 330., 0., 1.), swing = uSweep * bend * bend * (3. - 2. * bend), swung = uSweep * 6. * bend * (1. - bend) / 330.;
  vec4 at[4], lean[4];
  for (int r = 0; r < 4; r++) {
    vec4 z = texelFetch(uLines, ivec2(k - 1, r), 0), a = texelFetch(uLines, ivec2(k, r), 0), b = texelFetch(uLines, ivec2(k + 1, r), 0), e = texelFetch(uLines, ivec2(k + 2, r), 0);
    at[r] = mix(texelFetch(uLines, ivec2(0, r + 4), 0), mix(a, b, u - float(k)) - swing, uAmp); lean[r] = (mix(b - z, e - a, u - float(k)) * way * .5 * 1023. / 2800. - swung) * uAmp;
  }
  float torn = ((noise(q * .045) - .5) * 13. + (noise(q * .16) - .5) * 4.) * uAmp;
  // the rough face of the mountain, and the grain of the card
  float bump = (rough(q + vec2(-1.8, -2.5)) - rough(q)) * crisp;
  float card = (noise(q * .33 + vec2(0., .4)) - noise(q * .33)) * crisp;
  float fibre = (noise(q * vec2(.05, .11)) - noise(q * vec2(.05, .11) + vec2(.12, .3))) * crisp;
  vec3 c = INK[16] * (1. + card * .10 + fibre * .16);
  float shore = 0., deep = 0., pool = 0., hill = 0.;
  for (int i = 15; i >= 0; i--) {
    float m = lean[i / 4][i % 4], n = 1. / sqrt(1. + m * m), up = 1. - float(i) / 7.5;
    float d = (q.x - at[i / 4][i % 4] - up * (uMove.x - m * uMove.y) + (i < 4 ? torn : i > 9 ? torn * .3 : 0.)) * n;
    if (i == 8) d += sin(uTime * .5 + q.y * .012) * 5. * uAmp;
    // the light comes from the upper left: edges turned away from it throw a shadow, edges turned to it catch it
    float turned = (.60 - .80 * m) * n, long_ = HIGH[i] * max(turned, .10);
    float s = (1. - smoothstep(0., long_ + px, d)) * smoothstep(-.35, .55, turned);
    vec3 dark = i < 3 ? vec3(.46, .27, .16) : i < 8 ? vec3(.10, .37, .47) : i < 10 ? vec3(.62, .74, .78) : vec3(.03, .10, .13);
    c *= mix(vec3(1.), dark, s * s * .55 + s * .40);
    vec3 ink = INK[i];
    if (i < 4) ink *= 1. + clamp(bump * 2.3, -.42, .34);
    else if (i < 9) ink *= 1. + card * .05 + fibre * .10;
    else ink *= 1. + card * .10 + fibre * .16;
    float near = exp(min(d, 0.) / (i < 8 ? 15. : 9.)), lit = smoothstep(.25, -.5, turned);
    ink += (i < 4 ? vec3(.10, .13, .04) : i < 8 ? vec3(.16, .10, .07) : vec3(.05, .13, .13)) * near * lit * (i == 8 ? 0. : 1.);
    ink += (i < 4 ? vec3(.10, .14, .06) : i < 8 ? vec3(.20, .12, .09) : vec3(.10, .22, .22)) * smoothstep(1.6 + px, 0., abs(d + 1.)) * (.25 + lit) * (i == 8 ? 0. : 1.);
    c = mix(c, ink, smoothstep(px * .7, -px * .7, d));
    if (i == 10) deep = d;
    if (i == 8) shore = d;
    if (i == 7) pool = d;
    if (i == 3) hill = d;
  }
  // rings spreading from the boat
  vec2 b0 = (q - vec2(380., 1100.)) * vec2(1.9, 1.); float ring = length(b0), beat = ring / 21. - uTime * .32;
  c += vec3(.16, .11, .09) * smoothstep(.16, 0., abs(fract(beat) - .5)) * smoothstep(100., 118., ring) * smoothstep(215., 130., ring) * smoothstep(2., -8., shore) * smoothstep(0., 8., hill) * crisp;
  // foam: thick where the current turns, thinner further in
  if (shore > -26. && deep < 4. && pool > -2. && px < 6.) {
    vec2 w = q + (vec2(noise(q * .03), noise(q * .03 + 50.)) - .5) * 16.;
    float thick = mix(.17, .05, smoothstep(-6., 58., shore)) + (noise(q * .021 + uTime * .03) - .5) * .12, far = noise(q * .016 + 20.);
    float a = web(w / 13.5), b = web(w / 6.5 + 31.), blur = px / 11.;
    float foam = smoothstep(thick + blur + .03, thick * .35 - blur, a) + smoothstep(.17 + blur, .02, b) * smoothstep(34., -4., shore) * .75;
    foam *= smoothstep(-26., -3., shore + (noise(q * .09) - .5) * 22.) * smoothstep(4., -6., deep) * mix(1., smoothstep(.28, .62, far), smoothstep(25., 85., shore));
    c = mix(c, vec3(.97, .99, .97), min(foam, 1.) * .93 * smoothstep(6., 2., px));
  }
  // the boat, rocking, and its shadow on the sand
  float rock = sin(uTime * .7) * .035 + uMove.x * .0016;
  vec2 b = q - vec2(380., 1100.) - vec2(sin(uTime * .43) * 2., sin(uTime * .6) * 3.) - uMove * .35; b = mat2(cos(rock), sin(rock), -sin(rock), cos(rock)) * b;
  vec2 t = b / vec2(160., 280.) + .5, ts = (b - vec2(20., 50.)) / vec2(160., 280.) + .5;
  if (ts == clamp(ts, 0., 1.)) c *= 1. - vec3(.80, .58, .48) * textureLod(uBoat, ts, 2.6).a;
  if (t == clamp(t, 0., 1.)) { vec4 boat = textureLod(uBoat, t, max(0., log2(px * 3.))); c = mix(c, boat.rgb / max(boat.a, .01), boat.a); }
  // the river shows first, in the gap; the panels on both sides turn to paper as one comes closer
  float river = smoothstep(-px, px, hill) * smoothstep(px, -px, deep), gap = smoothstep(-px, px, q.x - ${GAP.left}. + 4.) * smoothstep(px, -px, q.x - ${GAP.right}. - 4.);
  colour = vec4(grainy(c), mix(uSide, uMid, max(river, gap)));
}`;

const MOUNTAIN = [-600, 120, -420, 160, -250, 205, -100, 140, 0, 95, 100, 72, 230, 65, 300, 90, 400, 115, 480, 200, 560, 265, 640, 300, 690, 242, 740, 180, 800, 140, 920, 145, 980, 200, 1040, 288, 1090, 285, 1150, 255, 1250, 245, 1330, 290, 1400, 350, 1470, 400, 1560, 436, 1640, 415, 1740, 340, 1840, 320, 1960, 410, 2080, 440, 2200, 380];
const BANK = [-600, 300, -420, 350, -250, 330, -100, 260, 0, 200, 100, 150, 200, 125, 300, 165, 400, 275, 460, 380, 520, 425, 600, 433, 680, 385, 740, 280, 800, 222, 870, 208, 920, 270, 970, 390, 1010, 458, 1060, 478, 1130, 460, 1180, 400, 1230, 322, 1280, 305, 1330, 352, 1380, 470, 1430, 542, 1480, 556, 1550, 530, 1630, 440, 1710, 400, 1800, 440, 1900, 550, 2000, 590, 2200, 500];
const SHORE = [-600, 420, -420, 440, -250, 380, -100, 270, 0, 215, 100, 180, 200, 170, 290, 200, 350, 300, 400, 420, 450, 508, 520, 530, 600, 510, 680, 440, 750, 385, 820, 366, 880, 386, 940, 480, 1000, 568, 1080, 597, 1150, 560, 1220, 494, 1280, 496, 1320, 556, 1370, 628, 1440, 652, 1510, 625, 1590, 560, 1680, 545, 1780, 620, 1900, 700, 2050, 690, 2200, 620];
const WATER = [-600, 520, -420, 540, -250, 480, -100, 350, 0, 288, 100, 282, 170, 296, 240, 350, 300, 430, 380, 522, 460, 580, 530, 602, 600, 586, 680, 552, 770, 535, 860, 547, 940, 602, 1010, 662, 1080, 700, 1150, 698, 1230, 686, 1320, 712, 1400, 736, 1500, 728, 1600, 690, 1700, 692, 1800, 760, 1950, 830, 2080, 810, 2200, 740];

/** The sixteen lines, left to right, four to a pixel: rows of 1024 from y = -600 to 2200, and below them where each would run if it were straight. */
function lines() {
  const out = new Float32Array(1024 * 4 * 8), wide = GAP.right - GAP.left;
  [-225, -128, -52, 0, ...[.13, .26, .4, .54, .68, .86, 1].map((t) => t * wide), ...[82, 190, 330, 500, 700].map((past) => wide + past)]
    .forEach((past, i) => { out[((4 + (i >> 2)) * 1024) * 4 + (i & 3)] = GAP.left + past; });
  // a wave that leans over, like the teal layers of the picture
  const wave = (y: number, long: number, phase: number) => { const a = y / long * Math.PI * 2 + phase; return Math.sin(a + .85 * Math.sin(a)); };
  for (let s = 0; s < 1024; s++) {
    const y = -600 + s / 1023 * 2800, hill = curve(MOUNTAIN, y), bank = curve(BANK, y), shore = curve(SHORE, y), water = curve(WATER, y);
    const x = [
      hill - 225 + 45 * wave(y, 610, 1), hill - 128 + 30 * wave(y, 470, 3.1), hill - 52 + 22 * wave(y, 390, .4), hill,
      ...[.24, .48, .74].map((t, i) => hill + (bank - hill) * (t + .08 * Math.sin(y * .013 + i * 2))), bank,
      shore, shore + (water - shore) * (.55 + .12 * Math.sin(y * .011)), water,
      water + 82 + 34 * wave(y, 520, 2.2), water + 190 + 44 * wave(y, 640, 4.4), water + 330 + 52 * wave(y, 560, .7), water + 500 + 62 * wave(y, 700, 3), water + 700 + 70 * wave(y, 600, 5.2),
    ];
    x.forEach((value, i) => { out[((i >> 2) * 1024 + s) * 4 + (i & 3)] = value; });
  }
  return out;
}

/** 160 by 280 units, at four pixels to one, the boat in the middle with its bow up. */
function drawBoat() {
  const canvas = document.createElement("canvas");
  canvas.width = 640; canvas.height = 1120;
  const g = canvas.getContext("2d")!;
  g.scale(4, 4); g.translate(80, 140); g.lineJoin = "round"; g.lineCap = "round";
  const hull = (s: number, top = -98, foot = 97) => { g.beginPath(); g.moveTo(0, top); g.bezierCurveTo(10 * s, top + 26, 22 * s, -46, 23 * s, -4); g.bezierCurveTo(23 * s, 34, 18 * s, 70, 11 * s, foot); g.quadraticCurveTo(0, foot + 4, -11 * s, foot); g.bezierCurveTo(-18 * s, 70, -23 * s, 34, -23 * s, -4); g.bezierCurveTo(-22 * s, -46, -10 * s, top + 26, 0, top); g.closePath(); };
  const shine = g.createLinearGradient(-23, 0, 23, 0);
  shine.addColorStop(0, "#2a8391"); shine.addColorStop(.45, "#14525f"); shine.addColorStop(1, "#0b3540");
  hull(1); g.fillStyle = shine; g.fill();
  hull(.80, -84, 89); g.fillStyle = "#0a2c36"; g.fill();
  g.save(); g.clip();
  // planks along the bottom, and the shade of the left side
  g.strokeStyle = "rgba(52,128,140,.35)"; g.lineWidth = .8;
  for (let x = -14; x <= 14; x += 4.6) { g.beginPath(); g.moveTo(x * .3, -84); g.quadraticCurveTo(x * 1.25, 0, x * .7, 92); g.stroke(); }
  const shade = g.createLinearGradient(-19, 0, 4, 0);
  shade.addColorStop(0, "rgba(0,8,12,.75)"); shade.addColorStop(1, "rgba(0,8,12,0)");
  g.fillStyle = shade; g.fillRect(-24, -100, 48, 200);
  for (const [y, h] of [[-52, 4], [-24, 5], [28, 5.5], [58, 5]] as const) {
    g.fillStyle = "rgba(0,6,10,.6)"; g.fillRect(-24, y + 2, 48, h + 3);
    g.fillStyle = "#1e6c79"; g.fillRect(-24, y, 48, h);
    g.fillStyle = "#3b98a5"; g.fillRect(-24, y, 48, .9);
  }
  g.fillStyle = "#1a5f6c"; g.beginPath(); g.moveTo(-9, 93); g.lineTo(0, 74); g.lineTo(9, 93); g.fill();
  g.restore();
  hull(.99, -97, 96); g.strokeStyle = "rgba(96,186,196,.75)"; g.lineWidth = .9; g.stroke();
  // the oars, then the rower: shoulders, arms, a straw hat
  for (const [x1, y1, x2, y2] of [[-44, 9, -8, 14], [50, 27, 8, 17]] as const) {
    g.strokeStyle = "#0a2a33"; g.lineWidth = 2.4; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    g.strokeStyle = "#c98a4a"; g.lineWidth = 1; g.beginPath(); g.moveTo(x1, y1 - .5); g.lineTo(x2, y2 - .5); g.stroke();
    g.save(); g.translate(x1, y1); g.rotate(Math.atan2(y1 - y2, x1 - x2)); g.fillStyle = "#17606d"; g.beginPath(); g.ellipse(5, 0, 9, 3.2, 0, 0, 7); g.fill(); g.restore();
  }
  g.strokeStyle = "#d9570f"; g.lineWidth = 5; g.beginPath(); g.moveTo(-10, 13); g.quadraticCurveTo(0, 21, 10, 16); g.stroke();
  g.fillStyle = "#ef6a18"; g.beginPath(); g.ellipse(0, 18, 9.5, 7, 0, 0, 7); g.fill();
  g.fillStyle = "rgba(60,16,0,.5)"; g.beginPath(); g.arc(1.6, 17.4, 7.4, 0, 7); g.fill();
  g.fillStyle = "#f7a648"; g.beginPath(); g.arc(0, 15, 7.4, 0, 7); g.fill();
  g.strokeStyle = "rgba(160,74,10,.55)"; g.lineWidth = .6; g.beginPath(); g.arc(0, 15, 5.4, 0, 7); g.stroke();
  g.fillStyle = "#ffc878"; g.beginPath(); g.arc(-.8, 14.2, 3.4, 0, 7); g.fill();
  return canvas;
}

/** Puts the lines on texture unit 5 and the boat on 6. */
export function paperArt(gl: WebGL2RenderingContext) {
  return [lines(), drawBoat()].map((source, i) => {
    const made = gl.createTexture();
    gl.activeTexture(gl.TEXTURE5 + i); gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (source instanceof Float32Array) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1024, 8, 0, gl.RGBA, gl.FLOAT, source);
    } else {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    return made;
  });
}
