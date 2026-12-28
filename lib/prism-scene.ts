/**
 * The six scenes that open /marketing, told here from the last one, the prism, back to the first, the room; the page runs through
 * them the other way round (see `Hooks.progress`).
 *
 * The prism: a glass pyramid in a dark room and a beam of white light from the upper left that
 * the glass scatters into a rainbow.
 * One light shader draws it all. Everything is placed on a sheet 918 units wide with y pointing down (see `place`); the glass has
 * its corners at A, B, C and D.
 *
 * From there the camera turns and moves in until the rainbow falls straight down the middle of the window. There a second shader
 * hardens the light into six painted ribbons (read backwards: they melt into it), which drop to the floor and run out towards the viewer. Further on the camera follows
 * them over the edge of that floor and down, where they join into four panels with a landscape in them (lib/panels-scene.ts), and last
 * closes in on the gap between two of them, where a river of cut paper has been lying all along (lib/paper-scene.ts),
 * and from there looks up, through a bank of cloud, to a mountain in front of the sun (lib/summit-scene.ts).
 * Drawing back from that sun one finds it in a work on the wall of a room (lib/gallery-scene.ts).
 */
import { panelsArt, panelsShader, TOPS } from "./panels-scene";
import { GAP, paperArt, paperShader } from "./paper-scene";
import { galleryArt, galleryShader, INTRO, SUNSET } from "./gallery-scene";
import { summitArt, summitShader, summitTitle } from "./summit-scene";

const VERTEX = `#version 300 es
in vec2 at; void main(){ gl_Position = vec4(at, 0., 1.); }`;

const NOISE = `float noise(vec2 p){ vec2 i = floor(p), f = p - i; return textureLod(uGrain, (i + f * f * (3. - 2. * f) + .5) / 256., 0.).r; }
// film grain: a new frame of it 18 times a second, strongest in the half-light. uGrit is how much; a trace always stays, against banding
vec3 grainy(vec3 c){
  vec2 g = floor(gl_FragCoord.xy / uDot) + floor(vec2(noise(vec2(floor(uTime * 18.), 3.)), noise(vec2(floor(uTime * 18.), 90.))) * 256.);
  vec3 fleck = textureLod(uGrain, (g + .5) / 256., 0.).rgb - .5;
  float lum = dot(c, vec3(.3, .5, .2));
  return c + mix(fleck.ggg, fleck, .3) * (.075 + .15 * smoothstep(0., .35, lum) * (1. - .55 * smoothstep(.5, 1., lum))) * uGrit + fleck.r / 128.;
}
`;

const FRAGMENT = `#version 300 es
precision highp float;
out vec4 colour;
uniform sampler2D uBands, uGrain;
uniform vec2 uSize, uFocus, uMove; uniform float uScale, uTurn, uEven, uEdge, uTime, uDot, uGrit;
uniform float uLamp, uBeam, uInside, uOut, uGlow;

${NOISE}float smoke(vec2 p){ return noise(p) * .6 + noise(p * 2.3 + 7.) * .3 + noise(p * 5.3 + 3.) * .1; }
// rows of BANDS: 0 the light as it splits in the glass, 1 going out, 2 the stripes in the top of the glass, 3 the glow beside it
vec3 band(float u, float row){ return textureLod(uBands, vec2((clamp(u, 0., 1.) * 255. + .5) / 256., (row + .5) / 4.), 0.).rgb; }
// how far p lies to the right of the line from a to b
float beside(vec2 p, vec2 a, vec2 b){ vec2 d = normalize(b - a); return d.x * (p.y - a.y) - d.y * (p.x - a.x); }
// x: distance to the stretch from a to b, y: how far along it
vec2 along(vec2 p, vec2 a, vec2 b){ vec2 d = b - a; float s = clamp(dot(p - a, d) / dot(d, d), 0., 1.); return vec2(length(p - a - d * s), s); }
float within(float d){ return smoothstep(-.6, .6, d); }
float line(float d, float wide){ return smoothstep(wide + .7, wide - .5, d); }

vec3 light(vec2 p){
  vec2 A = vec2(462., 2.) + uMove * vec2(2., 1.), B = vec2(312., 386.) + uMove * vec2(-9., -4.), C = vec2(750., 262.) + uMove * vec2(-3., -2.), D = vec2(336., 128.) + uMove * vec2(8., 4.);
  float ab = -beside(p, A, B), ac = beside(p, A, C), bc = -beside(p, B, C), da = beside(p, D, A), bd = beside(p, B, D);
  float face = within(ab) * within(ac) * within(bc), flank = within(-ab) * within(da) * within(bd), glass = max(face, flank);
  float air = smoke(p * .011 + vec2(uTime * .03, 0.));
  float from = uEdge;

  // the room: a purple dark, warmer to the right
  vec3 c = vec3(.050, .022, .070) * exp(-dot((p - vec2(330., 40.)) / vec2(420., 260.), (p - vec2(330., 40.)) / vec2(420., 260.)));
  c += vec3(.060, .018, .022) * exp(-dot((p - vec2(800., 150.)) / vec2(260., 220.), (p - vec2(800., 150.)) / vec2(260., 220.))) * (.3 + .7 * uGlow);
  c = c * (.75 + .5 * air) + vec3(.006, .004, .010);

  // the light: a white beam up to the glass, opening into colours inside it, and a rainbow after it
  float turn = uMove.y * .012, enter = 330.;
  bool out_ = p.x > 540. && glass < .5;
  float mid = out_ ? 214. + .245 * (p.x - 322.) : glass > .5 ? 212. + .245 * (p.x - 322.) - flank * 13. : 205. + (.275 + turn) * (p.x - 322.);
  float wide = out_ ? mix(34. + .085 * (p.x - 700.), 58., uEven) : glass > .5 ? mix(19., 34., smoothstep(325., 640., p.x)) : 18. + .022 * (322. - p.x);
  float v = (p.y - mid) / wide;
  float edge = smoothstep(1.12, .72, abs(v));
  float reach = out_ ? smoothstep(0., -60., p.x - mix(640., 1700., uOut)) * smoothstep(0., .05, uOut)
    : glass > .5 ? smoothstep(0., -50., p.x - mix(290., 800., uInside)) * smoothstep(0., .05, uInside)
    : smoothstep(0., -70., p.x - mix(from - 80., enter + 70., uBeam)) * uLamp;
  float white = out_ ? 0. : glass > .5 ? 1. - smoothstep(345., 520., p.x + v * 14.) : 1.;
  float streaks = .88 + .24 * noise(vec2(v * 9. + 3., p.x * .006 - uTime * .15));
  vec3 ray = band(.5 + .5 * v, out_ ? 1. : 0.) * (out_ ? 1.55 : 1.4);
  ray = mix(ray, vec3(2.3, 2.4, 2.55) * smoothstep(1.1, .25, abs(v)), white);
  ray *= edge * reach * streaks * (glass > .5 ? mix(.80, 1.25, flank) : 1.);
  // a paler second image where the light turns out through the far corner
  float corner = face * smoothstep(655., 700., p.x + (p.y - 280.) * .5);
  ray = mix(ray, (band(.42 + .42 * v, 2.) * .9 + .15) * edge * reach, corner * .75);
  c += ray;
  // its haze, and the glare where it comes into the room
  c += mix(mix(vec3(.10, .16, .55), vec3(.22, .05, .34), smoothstep(-1., 1.5, v)), vec3(.42, .50, .66), white) * exp(-abs(v) * mix(.85, .55, white)) * .30 * reach * (1. - .6 * glass) * (.6 + .8 * air);
  vec2 g = (p - vec2(from - 6., 205. + (.275 + turn) * (from - 322.))) / vec2(120., 48.);
  c += vec3(.72, .88, 1.) * exp(-dot(g, g)) * 1.7 * uLamp * (1. - glass);
  c += vec3(.18, .30, .85) * exp(-length(g) * .8) * .34 * uLamp * (1. - glass);

  // broad stripes in the top of the glass, down to the line from D to C
  float t = -beside(p, D, C) / 160. + .035 * sin(p.x * .012 + 1.) + uMove.y * .01;
  float top = within(ac) * within(da) * smoothstep(-.035, .05, t);
  float bright = uGlow * smoothstep(330., 392., p.x + p.y * .12) * (.86 + .28 * noise(p * .02 + uTime * .1));
  c = mix(c, c * .35, top * uGlow);
  c += band(t, 2.) * 1.8 * top * bright;
  // the clear, smoky glass under it
  float under = face * (1. - smoothstep(-.03, .05, t));
  c += vec3(.082, .070, .105) * under * (.55 + .5 * uGlow) * (.7 + .6 * smoothstep(420., 180., p.y));
  c += vec3(.26, .27, .62) * under * smoothstep(-.42, -.02, t) * .62 * uGlow * smoothstep(380., 520., p.x);
  c += vec3(.20, .04, .34) * flank * (1. - top) * (.12 + .5 * uGlow) * (.4 + .6 * smoothstep(130., 330., p.y));

  // what the stripes throw past the glass, onto the wall
  vec2 r = along(p, A, C);
  float past = 1. - max(glass, top);
  c += band(r.y, 3.) * past * (exp(-r.x / 34.) * 1.15 + exp(-r.x / 105.) * .30) * uGlow * (.75 + .5 * air);
  vec2 l = along(p, A, D);
  c += mix(vec3(.75, .10, .85), vec3(.14, .30, .95), l.y) * past * exp(-l.x / 30.) * .62 * uGlow;

  // and what leaves through the bottom, onto the ground: a short fan of colour
  vec2 q = p - vec2(742., 252.); float a = atan(q.y, -q.x), s = length(q);
  float f = (a - .52) / .62;
  c += band(.98 - f * .62, 0.) * (1. - within(bc)) * smoothstep(-.12, .22, f) * smoothstep(1.25, .72, f) * smoothstep(30., 80., s) * exp(-s / 92.) * 2.1 * uGlow * (out_ ? 1. - .85 * edge : 1.);

  // the edges
  float rest = 1. - uGlow;
  float e = line(r.x, mix(3.1, 1.7, r.y));
  c = mix(c, mix(vec3(1., .86, 1.), vec3(.72, .80, 1.), r.y) * mix(1.5, .8, r.y), e * (.42 * rest + uGlow * .95));
  e = line(l.x, mix(2.9, 1.2, l.y)) * smoothstep(1., .55, l.y);
  c = mix(c, vec3(1., .80, .98) * 1.3, e * (.40 * rest + uGlow * .9));
  vec2 m = along(p, A, B); float two = 3.4 * smoothstep(0., .5, m.y) * smoothstep(1.02, .55, m.y) + .6;
  e = max(line(abs(abs(ab) - two), .55), line(abs(ab), .4) * .3) * step(m.x, two + 2.);
  vec3 tint = mix(vec3(.80, .74, .92), vec3(1.35), smoothstep(75., 30., abs(p.y - 205.)) * uInside);
  c = mix(c, tint * 1.05, e * (.62 + .25 * uGlow));
  m = along(p, B, C);
  e = max(line(abs(m.x - 2.2), .55), line(m.x, 2.4) * .35);
  c = mix(c, mix(vec3(.62, .56, .70), band(m.y * 1.1, 1.) * .55 + .28, uGlow * .8) * (.62 + .3 * m.y), e * .75);
  m = along(p, D, B);
  c = mix(c, vec3(.52, .36, .74), line(m.x, .7) * (.30 + .25 * uGlow) * smoothstep(0., .35, m.y));
  return c;
}

void main(){
  vec2 p = vec2(gl_FragCoord.x - uSize.x * .5, uSize.y * .5 - gl_FragCoord.y) / uScale;
  p = uFocus + vec2(cos(uTurn) * p.x + sin(uTurn) * p.y, cos(uTurn) * p.y - sin(uTurn) * p.x);
  // the ground: under the front of the glass it is a dark mirror, a little broken and softer with every step away from it
  float foot = 387. - .283 * (clamp(p.x, 312., 750.) - 312.), deep = p.y - foot;
  float ground = smoothstep(0., 5., deep) * smoothstep(760., 690., p.x);
  vec2 w = (vec2(noise(p * vec2(.03, .09)), noise(p * vec2(.026, .08) + 40.)) - .5) * vec2(10., 14.) * smoothstep(0., 40., deep);
  vec3 c = vec3(0.);
  for (int i = 0; i < 3; i++) { // the scene itself, then two looks at its reflection
    if (i > 0 && ground <= 0.) break;
    float k = float(i) * 2. - 3.;
    vec3 seen = light(i == 0 ? p : vec2(p.x + k * deep * .05, foot - deep * (1.5 + k * .1)) + w);
    c += i == 0 ? seen : min(seen, 1.6) * .12 * ground * exp(-deep / 260.);
  }
  c = 1. - exp(-c * 1.6);
  float grey = dot(c, vec3(.3, .5, .2)); c = max(vec3(0.), mix(vec3(grey), c, 1.1));
  colour = vec4(grainy(c), 1.);
}`;

/** The ribbons. Lengths are parts of the window's height; uWide is how wide the six are together. */
const RIBBONS = `#version 300 es
precision highp float;
out vec4 colour;
uniform sampler2D uGrain;
uniform vec2 uSize; uniform float uTime, uDot, uGrit, uWide, uSolid, uBend, uSpread, uSwing, uPan, uAcross, uBlock, uTop;
${NOISE}
${TOPS}
const float EDGE = 1.07; // the floor ends just below the window
const vec3 LIT[6] = vec3[6](vec3(.96, .25, .16), vec3(1., .34, .07), vec3(1., .97, .74), vec3(.95, .94, .71), vec3(.35, .61, .73), vec3(.21, .39, .53));
const vec3 DIM[6] = vec3[6](vec3(.25, .015, .01), vec3(.31, .03, .01), vec3(.33, .20, .07), vec3(.17, .19, .09), vec3(.01, .12, .16), vec3(.015, .08, .17));
const vec3 LAID[6] = vec3[6](vec3(.79, .15, .09), vec3(.82, .22, .07), vec3(.91, .74, .49), vec3(.69, .65, .41), vec3(.23, .40, .46), vec3(.16, .30, .40));
// what each ribbon turns into when it melts: the rainbow's own colour in that place
const vec3 PURE[6] = vec3[6](vec3(.90, .06, .90), vec3(1., .12, .20), vec3(1., .56, .16), vec3(.96, .88, .22), vec3(.56, .86, .74), vec3(.10, .58, 1.));
void main(){
  vec2 s = vec2((gl_FragCoord.x - uSize.x * .5) / uSize.y - uAcross, 1. - gl_FragCoord.y / uSize.y + uPan);
  float melt = 1. - uSolid;
  // past the bend the ribbons lie on the floor and come nearer, so they widen
  float over = s.y - uBend, soft = .0075, past = soft * log(1. + exp(min(over / soft, 60.)));
  float drop = s.y - EDGE; past = min(past, max(0., EDGE - uBend));
  float open = 1. + uSpread * past, x = (s.x + uSwing * past) / (uWide * open) + .5;
  float at = x * 237. / 41., i = floor(at), f = at - i, thin = 237. / 41. / (uWide * open * uSize.y);
  int n = int(clamp(i, 0., 5.));
  float wide = .78, on = step(0., x) * step(i, 5.);
  float cover = on * smoothstep(-.5, .5, f / thin) * smoothstep(-.5, .5, (wide - f) / thin);
  float down = s.y / uBend, floor_ = smoothstep(-.002, .012, over), sheen = .03 * sin(uTime * .5 + float(n) * .35);
  // standing: lit from above, dark further down, and a bright roll of light where they turn
  vec3 c = mix(LIT[n], DIM[n], smoothstep(.12 + sheen, .84, down));
  c = mix(c, LIT[n] * 1.04, exp(-pow((down - .945 - sheen * .2) / .036, 2.)) * smoothstep(1.2, .9, uBend));
  c = mix(c, LAID[n] * (1.04 - .16 * smoothstep(0., .3, over)), floor_);
  c *= .975 + .05 * noise(vec2(at * 1.5, s.y * 14.));
  // the side of each ribbon that faces the middle, once it lies down
  float inward = n < 3 ? f - wide : 1. - f, side = on * floor_ * step(0., inward) * smoothstep(.075, .055, inward) * (n < 3 ? step(wide, f) : step(wide, f));
  int m = n < 3 ? n : min(n + 1, 5);
  vec3 room = mix(vec3(.006, .009, .024), vec3(.030, .044, .066) * exp(-abs(s.x) * .9), smoothstep(-.03, .10, over));
  vec3 glow = LIT[n] * on * .05;
  c = mix(room + glow * (1. - floor_), c, cover);
  c = mix(c, LAID[m] * .30, side * (1. - cover) * (n < 5 ? 1. : 0.));
  if (drop > 0.) {
    // over the edge they fall, and draw together: two and two into the first panels, the last two one each
    float fall = min(1., drop / (uTop - EDGE)), e = smoothstep(.06, .94, fall), span = uWide * open, dot = 1. / uSize.y;
    c = mix(room, vec3(.006, .009, .024), smoothstep(0., .25, fall));
    for (int k = 0; k < 6; k++) {
      int p = k < 4 ? k / 2 : k - 2;
      float a = (float(k) * 41. / 237. - .5) * span - uSwing * past, b = a + .78 * 41. / 237. * span, l = -.4939 + .2496 * float(p), r = l + .239, half_ = l + .1195;
      if (k < 4) { if (k % 2 == 0) r = half_; else l = half_; }
      l = mix(a, l * uBlock, e); r = mix(b, r * uBlock, e);
      float deep = .013 * span * (1. - smoothstep(0., .5, fall)), on_ = k < 3 ? smoothstep(-dot, dot, s.x - l) * step(s.x, r + deep) : step(l - deep, s.x) * smoothstep(dot, -dot, s.x - r);
      c = mix(c, LAID[k] * .30, on_ * step(.0001, deep));
      vec3 ink = mix(LAID[k] * mix(.70, .92, smoothstep(0., .5, fall)), HIGH[p], smoothstep(.12, .96, fall));
      ink += LIT[k] * .55 * exp(-pow((drop - .012) / .016, 2.)) + LAID[k] * .10 * exp(-pow((fall - .5 - sheen) / .16, 2.));
      // halves that belong together meet without a seam
      float left = k == 1 || k == 3 ? mix(dot, 0., step(.999, e)) : dot, right = k == 0 || k == 2 ? mix(dot, 0., step(.999, e)) : dot;
      c = mix(c, ink, smoothstep(-left - 1e-5, left, s.x - l) * smoothstep(right + 1e-5, -right, s.x - r));
    }
    cover = 0.;
  }
  if (melt > 0.) {
    // over their whole length at once the gaps close, the edges run into each other and the paint begins to shine; the light itself lies under it
    float half_ = mix(.39, .60, smoothstep(0., .5, melt)), run = .012 + .75 * melt * melt + .30 * smoothstep(.05, .5, melt), sum = 0.; vec3 all = vec3(0.);
    for (int k = 0; k < 6; k++) {
      float w = smoothstep(-run, run, half_ - abs(at - float(k) - mix(.39, .5, smoothstep(0., .5, melt))));
      vec3 own = mix(LIT[k], DIM[k], smoothstep(.12, .84, down) * (1. - smoothstep(0., .45, melt)) * (1. - floor_));
      all += w * mix(own, PURE[k], smoothstep(.08, .62, melt)); sum += w;
    }
    c = mix(c, mix(room, all / max(sum, 1e-3), min(sum, 1.)), smoothstep(0., .14, melt));
  }
  colour = vec4(grainy(c), 1. - smoothstep(.42, 1., melt));
}`;

/** Colours from top to bottom, or from the lower line of the glass up to its tip; the shader blends between them. */
const BANDS = [
  [[.02, .08, .60], [.10, .45, 1], [.62, .84, .86], [1, .78, .06], [1, .50, .02], [1, .06, .16], [.80, .03, .92], [.08, .02, .85]],
  [[.02, .08, .72], [.04, .36, 1], [.38, .74, .40], [1, .80, .04], [1, .46, .01], [1, .02, .03], [.80, .02, .66], [.10, .02, .95]],
  [[.16, .36, 1], [.50, .82, 1], [.86, .95, .62], [1, .88, .03], [1, .80, .10], [1, .52, .90], [1, .06, .92], [.90, .10, 1]],
  [[1, .30, 1], [1, .08, .88], [1, .05, .58], [1, .16, .22], [1, .34, .06], [.90, .20, .05], [.45, .08, .10], [.10, .10, .42]],
];

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Where the sheet lies in a window of w by h: its scale, and the point of it in the window's top left corner. */
function place(w: number, h: number) {
  const wide = w > h, scale = wide ? Math.min(w / 918, h * .62 / 398) : Math.min(w / 520, h * .5 / 398);
  return { scale, x: (wide ? 459 : 528) - w / 2 / scale, y: -(wide ? h * .072 : 84) / scale };
}

/** Where the camera ends: this point of the rainbow in the middle of the window, its light falling straight down. */
const END = { x: 1075, y: 398.5, turn: Math.PI / 2 - Math.atan(.245) };
/**
 * Shares of the way. They are counted from the prism, but the page is read the other way round: it opens on the room (5.5) and
 * scrolls down to the prism (0), so everything below happens backwards. The camera moves and comes to rest, the light hardens,
 * the ribbons bend and come forward.
 */
const CAMERA = [.01, .33], HARDEN = [.29, .66], LAND = [.46, .8];
/** And past 1: the camera goes down to the panels, and then drifts a little further. */
const DOWN = [1.02, 1.5], DRIFT = [1.46, 1.85];
/** Then straight in on the gap between the golden and the blue panel, until the river in it fills the window. */
const INTO = [1.9, 2.64];
/** And up: the bank of cloud comes down past the window, the mountain settles behind it, the title rises. */
const UP = [2.95, 3.42], SETTLE = [3.02, 3.52], RISE = [3.3, 3.6];
/** The words go and the mountains sink, until only the sun is left; */
const SINK = [4.04, 4.46];
/** and back, away from the sun, until the whole room is in view. */
const BACK = [4.48, 5.16];
/** Where the panels begin, in window heights below the top of the second scene. */
const TOP = 1.66;
/** Where the page opens. */
const OPENING = 5.53;

type Hooks = {
  /** How far it still is to the prism: 5.5 where the page opens, 0 at the end. */
  progress: () => number;
  /** The opening is far enough for its title to begin to fade. */
  onFade?: () => void;
  /** The room has been set up: time for the words in it. */
  onTold?: () => void;
  /** One of the later scenes cannot be drawn on this machine. */
  onFail?: () => void;
  /** The same, eased, for what moves along with it, and how many window heights the camera has gone down. */
  onProgress?: (t: number, down: number) => void;
  /** The heading that is drawn behind the mountain, one child for each part that must stay on one line. */
  title?: () => HTMLElement | null;
};

export function startPrism(canvas: HTMLCanvasElement, { progress, onProgress, onFade, onTold, onFail, title }: Hooks) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("WebGL 2 is not available");
  const build = (source: string) => {
    const program = gl.createProgram(), parts = ([[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, source]] as const).map(([kind, text]) => {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(program, shader);
      return shader;
    });
    gl.bindAttribLocation(program, 0, "at");
    gl.linkProgram(program);
    const spots = new Map<string, WebGLUniformLocation | null>();
    const spot = (name: string) => { if (!spots.has(name)) spots.set(name, gl.getUniformLocation(program, name)); return spots.get(name)!; };
    return {
      set(name: string, ...v: number[]) { if (v.length === 1) gl.uniform1f(spot(name), v[0]); else gl.uniform2f(spot(name), v[0], v[1]); },
      async ready() {
        const parallel = gl.getExtension("KHR_parallel_shader_compile");
        while (parallel && !over && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) await new Promise((next) => setTimeout(next, 16));
        if (over) return;
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getShaderInfoLog(parts[1]) || "The scene could not be drawn");
        gl.useProgram(program);
        gl.uniform1i(spot("uBands"), 0);
        gl.uniform1i(spot("uGrain"), 1);
      },
      units(units: Record<string, number>, lists: Record<string, Float32Array>) {
        gl.useProgram(program);
        for (const name in units) gl.uniform1i(spot(name), units[name]);
        for (const name in lists) gl.uniform3fv(spot(name), lists[name]);
      },
      use() { gl.useProgram(program); },
      drop() { parts.forEach((shader) => gl.deleteShader(shader)); gl.deleteProgram(program); },
    };
  };
  type Scene = ReturnType<typeof build>;
  let over = false;
  // the room is what the page opens on, so it is built by itself; the others follow in the order in which one comes to them
  const gallery = build(galleryShader(NOISE));
  let summit!: Scene, paper!: Scene, panels!: Scene, ribbons!: Scene, beam!: Scene;
  let high = false, cut = false, hung = false, set = false;
  /** How far one can go for now: a scene that is not ready yet is not shown, the one before it waits. */
  const limit = () => intro < INTRO.end ? OPENING : !high ? 4.7 : !cut ? 3.3 : !hung ? 2.66 : !set ? 1.55 : 0;
  const made: (WebGLTexture | null)[] = [], sign = gl.createTexture();
  let words = { wide: 0, high: 0 }, hungFor = 0;
  /** The title is drawn anew when the window changes shape, and first once its font is there. */
  const letter = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight, heading = title?.();
    if (over || !high || !w || !h || !heading || Math.abs(hungFor - w / h) < .004) return;
    hungFor = w / h;
    words = summitTitle(gl, sign, heading, { wide: Math.min(w / h * .9, 1.9), high: w > h ? .29 : .27 }, Math.min(canvas.height, 1600));
  };
  const touch = matchMedia("(hover: none) and (pointer: coarse)").matches;
  const free = getComputedStyle(canvas).direction === "rtl" ? -1 : 1; // where the words leave room
  const pictures = new Promise<void>((done) => { let left = 2; made.push(...galleryArt(gl, () => { if (!--left) done(); })); });
  const rest = async () => {
    summit = build(summitShader(NOISE));
    made.push(summitArt(gl));
    await summit.ready();
    if (over) return;
    summit.units({ uRidge: 7, uTitle: 8 }, {});
    await document.fonts.ready;
    if (over) return;
    high = true;
    letter();
    paper = build(paperShader(NOISE));
    made.push(...paperArt(gl));
    await paper.ready();
    if (over) return;
    paper.units({ uLines: 5, uBoat: 6 }, {});
    cut = true;
    panels = build(panelsShader(NOISE));
    const art = panelsArt(gl);
    made.push(...art.textures);
    await panels.ready();
    if (over) return;
    panels.units({ uRidges: 2, uRocks: 3, uPine: 4 }, art.colours);
    hung = true;
    ribbons = build(RIBBONS); beam = build(FRAGMENT);
    await Promise.all([ribbons.ready(), beam.ready()]);
    set = !over;
  };
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // colours and noise are looked up, not worked out, which keeps the shader quick to build
  const texture = (unit: number, wrap: number, height: number, pixels: Uint8Array) => {
    const made = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, made);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return made;
  };
  const bands = texture(0, gl.CLAMP_TO_EDGE, BANDS.length, Uint8Array.from({ length: BANDS.length * 1024 }, (_, i) => {
    const row = BANDS[i >> 10], u = ((i >> 2) & 255) / 255 * 7, k = Math.min(6, Math.floor(u)), c = i & 3;
    return c === 3 ? 255 : 255 * (row[k][c] + (row[k + 1][c] - row[k][c]) * smooth(0, 1, u - k));
  }));
  const grain = texture(1, gl.REPEAT, 256, Uint8Array.from({ length: 262144 }, () => Math.random() * 256));

  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  const aim = { x: 0, y: 0 }, now = { x: 0, y: 0 };
  let sharp = 2, frame = 0, last = 0, clock = 0, seen = true, going = false, fading = false, told = false, pace = 0, intro = 0, slow = 0, ready = false, go = progress();
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    // never more than about four million pixels
    const ratio = Math.min(sharp, Math.max(1, devicePixelRatio), Math.sqrt(4e6 / (w * h)));
    const W = Math.round(w * ratio), H = Math.round(h * ratio);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  };
  /** The way down: how far, how far across (to the side the words leave free), how wide the panels are and how tall their sheet, in window heights. */
  const pan = (w: number, h: number) => {
    const wide = w > h && w > 860, block = wide ? w / h * .6 : Math.min(w / h * .95, .72), tall = wide ? Math.min(.8, Math.max(.7, block / 1.5)) : block;
    const rest = TOP + tall * 1.066 - (wide ? .54 : .47), t = smooth(DOWN[0], DOWN[1], go);
    const side = wide ? (w / h * .475 - block / 2) * (getComputedStyle(canvas).direction === "rtl" ? -1 : 1) : 0;
    return { block, tall, down: rest * t + (wide ? .02 : 0) * smooth(DRIFT[0], DRIFT[1], go), across: side * t };
  };
  const draw = () => {
    if (!canvas.width || !canvas.clientWidth || !ready) return;
    const t = clock, w = canvas.clientWidth, h = canvas.clientHeight, dots = canvas.width / w;
    const at = place(w, h), wide = Math.min(h * .26, w * .4), c = smooth(CAMERA[0], CAMERA[1], go), hard = smooth(HARDEN[0], HARDEN[1], go);
    const mix = (a: number, b: number) => a + (b - a) * c, dot = Math.max(1, Math.round(dots * 1.1));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.BLEND);
    const view = pan(w, h);
    const into = smooth(INTO[0], INTO[1], go), flat = w > h && w > 860;
    // how much larger the gap has to become for the river to fill it; `near` is the river's own scale, 1 when one has arrived
    const units = flat ? 1000 : 1400, eye = { x: flat ? -.21 * w / h : .02, y: flat ? .52 : .27 };
    const most = (GAP.right - GAP.left) / units / (.0106 * view.block), zoom = Math.pow(most, into), near = zoom / most;
    const between = (a: number, b: number) => smooth(Math.log(a), Math.log(b), Math.log(zoom));
    // the panels turn to paper once the golden and the blue one fill the window, in the shares the mountain and the teal will have
    const side = between(5, 15);
    // the middle of the gap goes to where the river will lie, and the river with it
    const gapY = TOP + view.tall * 1.066 - view.down, there = smooth(0, .5, into), axis = ((GAP.left + GAP.right) / 2 - 380) * near / units;
    const middle = { x: view.across + (eye.x + axis - view.across) * there, y: gapY + (eye.y - gapY) * there };
    // the way up: where the middle of the cloud is, in window heights from the top
    const rise = smooth(UP[0], UP[1], go), bank = -1.15 + 3.3 * rise;
    if (bank < .6) {
    if (hard < 1) {
      beam.use();
      beam.set("uSize", canvas.width, canvas.height); beam.set("uDot", dot); beam.set("uGrit", .6 * (1 - smooth(.02, .2, go))); beam.set("uTime", t);
      beam.set("uScale", at.scale * Math.pow(wide / 116 / at.scale, c) * dots);
      beam.set("uFocus", mix(at.x + w / 2 / at.scale, END.x), mix(at.y + h / 2 / at.scale, END.y));
      beam.set("uTurn", END.turn * c); beam.set("uEven", c); beam.set("uEdge", at.x);
      beam.set("uMove", now.x + Math.sin(t * .31) * .25, now.y + Math.sin(t * .43) * .25);
      beam.set("uLamp", 1 + .03 * Math.sin(t * 1.7));
      beam.set("uBeam", 1); beam.set("uInside", 1); beam.set("uOut", 1); beam.set("uGlow", 1 + .05 * Math.sin(t * .9));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (view.down > TOP + .02 || go > INTO[0]) { gl.clearColor(.006, .009, .024, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    else if (hard > 0) {
      const land = smooth(LAND[0], LAND[1], go);
      gl.enable(gl.BLEND);
      ribbons.use();
      ribbons.set("uSize", canvas.width, canvas.height); ribbons.set("uDot", dot); ribbons.set("uGrit", 0); ribbons.set("uPan", view.down); ribbons.set("uAcross", view.across); ribbons.set("uBlock", view.block); ribbons.set("uTop", TOP); ribbons.set("uTime", t);
      ribbons.set("uWide", wide / h); ribbons.set("uSolid", hard);
      ribbons.set("uBend", 1.3 - (w > h ? .57 : .49) * land); ribbons.set("uSpread", 3.5 + 5 * land); ribbons.set("uSwing", now.x * .12);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (view.down > 0 && side < 1) {
      gl.enable(gl.BLEND);
      panels.use();
      panels.set("uSize", canvas.width, canvas.height); panels.set("uDot", dot); panels.set("uTime", t); panels.set("uGrit", 0);
      panels.set("uPan", view.down); panels.set("uAcross", view.across); panels.set("uBlock", view.block); panels.set("uTall", view.tall); panels.set("uTop", TOP);
      panels.set("uFocus", view.across, gapY); panels.set("uCentre", middle.x, middle.y); panels.set("uZoom", zoom);
      panels.set("uMove", now.x, now.y);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (into > 0) {
      gl.enable(gl.BLEND);
      paper.use();
      paper.set("uSize", canvas.width, canvas.height); paper.set("uDot", dot); paper.set("uGrit", 0); paper.set("uTime", t);
      // the boat ends up left of the words, or above them
      paper.set("uEye", middle.x - axis, middle.y + rise * 2.2);
      paper.set("uUnits", units); paper.set("uSweep", flat ? 0 : 480 + 770 * w / h);
      paper.set("uZoom", near * (1 + .05 * smooth(INTO[1], 2.95, go))); paper.set("uAmp", between(3, 17));
      paper.set("uMid", between(1.3, 4)); paper.set("uSide", side);
      paper.set("uMove", now.x * 13, now.y * 9 + Math.max(0, go - INTO[1]) * 40);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    }
    const sheet = flat ? 1000 : 1500, top = flat ? 0 : 318 - .36 * 1500, back = smooth(BACK[0], BACK[1], go);
    // both suns are kept the same size in the same place while one scene gives way to the other
    const art = flat ? 1100 : 2060, close = 270 / sheet / (SUNSET.r / art), away = Math.pow(close, back), here = smooth(.01, .16, back), sunY = (395 - top) / sheet;
    if (rise > 0 && here < 1) {
      const came = smooth(RISE[0], RISE[1], go);
      gl.enable(gl.BLEND);
      summit.use();
      summit.set("uSize", canvas.width, canvas.height); summit.set("uDot", dot); summit.set("uGrit", 0); summit.set("uTime", t);
      summit.set("uUnits", sheet); summit.set("uTop", top); summit.set("uLift", flat ? 0 : 190); summit.set("uBank", bank);
      summit.set("uAway", away); summit.set("uSink", smooth(SINK[0], SINK[1], go)); summit.set("uHold", 0, sunY);
      summit.set("uOff", .7 * (1 - smooth(SETTLE[0], SETTLE[1], go))); summit.set("uMove", now.x * 14, now.y * 8);
      // its lower edge ends a little below the summit
      summit.set("uWords", Math.max(words.wide, .001), Math.max(words.high, .001)); summit.set("uWordsX", 0);
      summit.set("uWordsY", (318 - top) / sheet + .072 - words.high / 2 + .62 * (1 - came)); summit.set("uShown", words.wide && came > 0 ? 1 - smooth(4, 4.13, go) : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (back > 0) {
      const moved = smooth(.12, 1, back);
      // the work ends up on the side the words leave free, or above them
      // it takes what the words (`.gp-people > div`) leave of a wide window, in window heights
      const words = Math.min(w / h * .46, w / h - .82, 800 / h) + w / h * .05, half = Math.min(.4, Math.max(.27, (w / h - words - .08) / 2)), broad = flat ? half * art / 295 : 1;
      const x = (flat ? free * (w / h / 2 - half - .03) : 0) + (SUNSET.x - 312) * broad / art, y = (flat ? .05 : .1) + SUNSET.y / art;
      gl.enable(gl.BLEND);
      gallery.use();
      gallery.set("uSize", canvas.width, canvas.height); gallery.set("uDot", dot); gallery.set("uGrit", .12 * smooth(.4, 1, back)); gallery.set("uTime", t);
      gallery.set("uUnits", art); gallery.set("uZoom", close / away * (1 - .02 * (1 - smooth(BACK[1], 5.5, go)) * back)); gallery.set("uEye", x * moved + now.x * -.004 * back, sunY + (y - sunY) * moved);
      gallery.set("uMove", now.x, now.y); // during the opening the panels stand spread out: along the whole wall, or as wide as a narrow window is
      const spread = ((flat ? w / h * .945 - half - .03 + (free > 0 ? 226 : 210) * broad / art : w / h * .88) * art / broad - 436) / 6;
      gallery.set("uIntro", intro); gallery.set("uGap", Math.max(0, spread)); gallery.set("uPin", flat ? (free > 0 ? 6 : 0) : 3);
      gallery.set("uWide", broad); gallery.set("uSteep", flat ? 1.5 : 1); gallery.set("uHere", here);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };
  const tick = (ms: number) => {
    frame = requestAnimationFrame(tick);
    const gap = Math.max(0, ms - last), dt = Math.min(.05, gap / 1000); // the first frame can be stamped before `run`
    last = ms;
    clock += dt;
    const there = progress();
    // whoever scrolls on does not have to wait for the opening
    if (intro < INTRO.end) intro += there < OPENING - .1 ? dt * 9 : dt;
    if (!fading && intro >= INTRO.fade) { fading = true; onFade?.(); }
    if (!told && intro >= INTRO.told) { told = true; onTold?.(); }
    const to = Math.max(there, limit());
    const gone = Math.abs(to - go), before = go;
    if (gone < .0004 && Math.abs(pace) < .002) { go = to; pace = 0; }
    // a finger moves the page in jerks and lets it snap: the scene follows like something heavy
    else if (touch) { pace += (4.4 * (to - go) - 4.2 * pace) * dt; go += pace * dt; }
    // the page itself glides; when the scene has to catch up with it, nothing jumps
    else go += Math.sign(to - go) * Math.min(gone * Math.min(1, dt * 8), Math.max(1.1, gone * .9) * dt);
    if ((before - to) * (go - to) < 0) { go = to; pace = 0; }
    onProgress?.(go, pan(canvas.clientWidth, canvas.clientHeight).down);
    now.x += (aim.x - now.x) * Math.min(1, dt * 2.2);
    now.y += (aim.y - now.y) * Math.min(1, dt * 2.2);
    // a machine that cannot keep up draws fewer pixels
    slow = gap > 24 && gap < 400 ? slow + 1 : Math.max(0, slow - .25);
    if (slow > 14 && sharp > .6) { sharp *= .8; slow = 0; resize(); }
    draw();
  };
  const run = () => {
    cancelAnimationFrame(frame);
    if (over || !going || !seen || document.hidden) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };
  const onMove = (e: PointerEvent) => { if (e.pointerType === "mouse") { aim.x = (e.clientX / innerWidth) * 2 - 1; aim.y = (e.clientY / innerHeight) * 2 - 1; } };
  const size = new ResizeObserver(() => { resize(); letter(); draw(); });
  const sight = new IntersectionObserver((all) => { seen = all[all.length - 1].isIntersecting; run(); });
  const onLost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(frame); };
  canvas.addEventListener("webglcontextlost", onLost);

  return {
    /** The room can be seen. The shaders are built in the background where the browser can; rejects if this one cannot be built. */
    ready: (async () => {
      await Promise.all([gallery.ready(), pictures]);
      if (over) return;
      gallery.units({ uBanks: 9, uShore: 10, uPeaks: 11 }, {});
      if (progress() < OPENING - .3) intro = INTRO.end; // opened further down
      go = Math.max(progress(), limit());
      ready = true;
      resize(); draw();
      rest().catch(() => { if (!over) onFail?.(); });
    })(),
    /** `late`: the room is shown as it ends up, without the opening. */
    begin(late = false) {
      if (over) return;
      if (late) intro = INTRO.end;
      going = true;
      size.observe(canvas); sight.observe(canvas);
      addEventListener("pointermove", onMove, { passive: true });
      document.addEventListener("visibilitychange", run);
      run();
    },
    stop() {
      over = true;
      cancelAnimationFrame(frame);
      size.disconnect(); sight.disconnect();
      removeEventListener("pointermove", onMove);
      document.removeEventListener("visibilitychange", run);
      canvas.removeEventListener("webglcontextlost", onLost);
      [gallery, summit, paper, panels, ribbons, beam].forEach((scene?: Scene) => scene?.drop()); [...made, sign].forEach((one) => gl.deleteTexture(one)); gl.deleteBuffer(buffer);
      [bands, grain].forEach((made) => gl.deleteTexture(made));
    },
  };
}
