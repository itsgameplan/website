/**
 * The sixth scene of /marketing: a room with a work of seven tall panels on its wall, whose sea runs out over the floor. The cloud with
 * its icy shore and the cliffs are pictures rendered beforehand (public/services/gallery-*.webp); room, skies, water and sand are
 * worked out here, so that the water moves. Units are those of the picture it follows: 626 wide and 1200 high, y pointing down, the wall
 * meeting the floor at 757 and the setting sun at (462, 711). The camera comes from close to that sun.
 */
import { curve } from "./panels-scene";

/**
 * The opening, in seconds: seven mirrors stand along the wall of an empty room; one after the other catches its picture and slides to
 * its place, the cloud billows out of the frame, and the sea runs out over the floor. `fade` is when the title over it begins to go
 * (the fifth panel sets off), `told` when the words at the side may come.
 */
export const INTRO = { first: .7, next: .42, each: 1.25, bloom: 3.9, pour: 4.1, poured: 6.7, fade: 2.65, told: 5.5, end: 6.8 };
const sec = (n: number) => n.toFixed(2);

/** The sun of the work, on which the camera has been looking. */
export const SUNSET = { x: 462, y: 711, r: 20.5 };

/** `NOISE` (noise and grain) comes from lib/prism-scene.ts, which also draws this. */
export const galleryShader = (noise: string) => `#version 300 es
precision highp float;
out vec4 colour;
uniform sampler2D uGrain, uShore, uPeaks; uniform highp sampler2D uBanks;
uniform vec2 uSize, uMove, uEye; uniform float uTime, uDot, uGrit, uUnits, uZoom, uHere, uWide, uSteep, uIntro, uGap, uPin;
${noise}
const float FLOOR = 757.;
const vec2 SUN = vec2(${SUNSET.x}., ${SUNSET.y}.);
// left edge, right edge, top and bottom of each panel
const vec4 SLAB[7] = vec4[7](vec4(102., 185., 11., 965.), vec4(185., 254., 11., 1157.), vec4(254., 316., 14., 1120.), vec4(316., 379., 43., 886.), vec4(379., 438., 78., 757.), vec4(438., 489., 130., 757.), vec4(489., 538., 211., 757.));
const vec3 HIGH[7] = vec3[7](vec3(.42, .47, .50), vec3(.36, .30, .23), vec3(.45, .48, .47), vec3(.56, .67, .82), vec3(.40, .52, .65), vec3(.36, .42, .45), vec3(.27, .22, .19));
const vec3 LOW[7] = vec3[7](vec3(.74, .60, .42), vec3(.82, .60, .34), vec3(.84, .70, .50), vec3(.36, .50, .70), vec3(.60, .50, .42), vec3(.86, .52, .24), vec3(.90, .25, .05));
const vec3 SEA[7] = vec3[7](vec3(.20, .22, .24), vec3(.25, .21, .17), vec3(.40, .40, .38), vec3(.27, .41, .61), vec3(.27, .36, .47), vec3(.36, .33, .33), vec3(.34, .12, .04));
const vec3 DUSK[7] = vec3[7](vec3(.42, .50, .58), vec3(.44, .47, .50), vec3(.46, .52, .57), vec3(.38, .51, .68), vec3(.30, .39, .50), vec3(.46, .36, .30), vec3(.60, .20, .035));

float soft(vec2 p){
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * (3. - 2. * f);
  float a = texelFetch(uGrain, i & 255, 0).r, b = texelFetch(uGrain, (i + ivec2(1, 0)) & 255, 0).r, c = texelFetch(uGrain, (i + ivec2(0, 1)) & 255, 0).r, d = texelFetch(uGrain, (i + 1) & 255, 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
const mat2 R = mat2(.8, .6, -.6, .8);
float puff(vec2 p){ return soft(p) * .5 + soft(p * 2.03 + 3.) * .25 + soft(p * 4.1 + 7.) * .14 + soft(p * 8.3 + 11.) * .075 + soft(p * 16.7) * .035; }
float gPx; // how much of the picture one pixel covers; ripples finer than that are left out
float fine(float n, float often){ return mix(.5, n, clamp(1.35 - often * gPx * 1.5, 0., 1.)); }
// waves lying down: long and thin, closer together towards the horizon; x is how bright, y how steep
vec2 waves(vec2 p, float horizon, float slow){
  float far = max(p.y - horizon, 0.), y = 34. * log(1. + far * .11), w = .040 / (1. + far * .010), often = 3.74 / (1. + far * .11);
  float a = soft(vec2(p.x * w + uTime * .05, y * .62 - uTime * slow)), b = soft(vec2(p.x * w * 2.7 - uTime * .08, y * 1.45 - uTime * slow * 1.5) + 9.), c = soft(vec2(p.x * w * 6. + uTime * .1, y * 3.1) + 21.);
  a = fine(a, often * .62); b = fine(b, often * 1.45); c = fine(c, often * 3.1);
  return vec2(a * .46 + b * .34 + c * .20, a - b);
}

// the sky of a panel down to its first horizon, the sea below that, and the dusk in which the sea is lost
vec3 slab(vec2 p, int k){
  float n = float(k), edge = k < 3 ? 520. : 424. - (n - 3.) * 5.;
  float t = clamp((p.y - SLAB[k].z) / (edge - SLAB[k].z), 0., 1.), heavy = k == 3 || k == 4 ? 1. : k > 4 ? .8 : .28;
  vec3 sky = mix(HIGH[k], LOW[k], pow(t, k == 6 ? 2.6 : 1.7));
  // clouds in flat banks, lit from below where the sun has gone
  float s = mix(1.1, 2.3, t); vec2 q = vec2(p.x * .0135 * (1. + t * .5) + n * 3.7 + uTime * .0035, p.y * .034 * s);
  q += (vec2(puff(q * .7 + 30.), puff(q * .7 + 50.)) - .5) * .9;
  float c = puff(q), below = puff(q + vec2(0., .22 * s)), bank = smoothstep(.40, .68, c) * heavy, lit = clamp((c - below) * 5., -1., 1.);
  vec3 dark = mix(HIGH[k] * .52, vec3(.13, .20, .30), .45), glow = mix(vec3(.80, .86, .93), LOW[k] * 1.35 + vec3(.12, .04, 0.), smoothstep(.45, 1., t));
  sky = mix(sky, mix(dark, glow, smoothstep(-.35, 1., lit)), bank * .80);
  // thin bright streaks
  float thin = puff(vec2(p.x * .010 + n, p.y * .20 + p.x * .012 * (k == 2 ? 1. : -.4)));
  sky += LOW[k] * smoothstep(.50, .80, thin) * .34 * smoothstep(.35, .9, t) * (1. - bank);
  if (k == 1) { float gold = puff(vec2(p.x * .03, p.y * .022) + 5.), g2 = puff(vec2(p.x * .03 + .05, p.y * .022 + .09) + 5.); sky = mix(sky, vec3(.86, .60, .34) * (.55 + clamp((gold - g2) * 4. + .35, 0., 1.) * .7), smoothstep(.44, .66, gold) * smoothstep(150., 210., p.y) * smoothstep(350., 290., p.y) * .85); }
  sky += vec3(1., .62, .25) * exp(-pow((p.y - edge + 60.) / 26., 2.)) * exp(-pow((p.x - 446.) / 34., 2.)) * .55;
  vec2 w = waves(p, edge, .22);
  vec3 sea = mix(LOW[k] * .80, SEA[k], smoothstep(0., 60., p.y - edge)) * (.76 + w.x * .46);
  float deep = p.y - edge, path = exp(-pow((p.x - 462.) * uWide / (13. + deep * .10), 2.)), wide = k >= 4 ? 1. : k == 3 ? .25 : .0;
  float spark = smoothstep(.40, .70, w.x + (path - .5) * .20);
  sea += (vec3(1.5, .80, .32) * spark * path + vec3(.95, .55, .26) * smoothstep(.54, .72, w.x) * .62 * exp(-pow((p.y - 575.) / 60., 2.))) * wide * smoothstep(0., 22., deep) * smoothstep(655., 590., p.y);
  if (k < 3) {
    // the shore above hangs upside down in still water
    vec2 m = vec2(p.x + (w.x - .5) * 9., 1066. - p.y + (w.y) * 9.) ; vec4 up = textureLod(uShore, (m + vec2(0., 34.)) / vec2(400., 566.), 1.5);
    sea = mix(sea, up.rgb / max(up.a, .02) * vec3(.52, .47, .43), up.a * .86 * smoothstep(690., 600., p.y));
  }
  vec3 dusk = DUSK[k] * mix(1.1, .82, smoothstep(620., 757., p.y));
  dusk *= .93 + .16 * puff(vec2(p.x * .012 + n, p.y * .05));
  float away = length((p - SUN) * vec2(uWide, 1.));
  dusk += (vec3(1., .42, .10) * exp(-away / 26.) * .55 + vec3(.9, .36, .10) * exp(-away / 85.) * .26) * (k > 3 ? 1. : .25);
  vec3 all = mix(sky, sea, smoothstep(-.8, .8, p.y - edge));
  return mix(all, dusk, smoothstep(596., 672., p.y));
}
vec3 disc(vec2 p, vec3 c, float px){
  float away = length((p - SUN) * vec2(uWide, 1.)), y = (p.y - SUN.y) / 20.5;
  vec3 sun = mix(vec3(1.35, 1.10, .70), vec3(1.25, .50, .20), smoothstep(-.9, 1., y));
  sun = mix(sun, vec3(1.15, .42, .20), smoothstep(.62, .75, puff(vec2(p.x * .02, p.y * .34 + 4.))) * .55);
  return mix(c, sun, smoothstep(.35 + px, -.35 - px, away - 20.5));
}
// the water on the floor mirrors what stands above it
vec3 stream(vec2 p, vec2 w){
  float far = p.y - FLOOR; vec2 m = vec2(p.x + (w.x - .5) * (8. + far * .07), FLOOR - far * .92 + w.y * (6. + far * .05));
  // each panel on the floor keeps to its own frame; beyond them the colours run into each other
  float in_ = p.x < 254. ? p.x : max(m.x, 254.);
  int k = in_ < 185. ? 0 : in_ < 254. ? 1 : in_ < 316. ? 2 : in_ < 379. ? 3 : in_ < 438. ? 4 : in_ < 489. ? 5 : 6;
  vec3 c = mix(DUSK[k], vec3(.47, .45, .43), smoothstep(60., 210., far) * step(2.5, float(k)));
  if (k < 3) {
    c = mix(DUSK[k] * .86, k == 1 ? vec3(.42, .30, .20) : k == 0 ? vec3(.25, .30, .37) : vec3(.44, .43, .41), smoothstep(90., 190., far));
    vec4 up = textureLod(uPeaks, (vec2(m.x, FLOOR - far * .78 + w.y * 7.) - vec2(100., 610.)) / vec2(290., 146.), 1.5);
    c = mix(c, up.rgb / max(up.a, .02) * vec3(.52, .55, .62), up.a * .88);
    vec4 high = textureLod(uShore, vec2(p.x + (w.x - .5) * 14., 1290. - p.y + w.y * 12.) / vec2(400., 566.), 2.);
    c = mix(c, high.rgb / max(high.a, .02) * vec3(.70, .52, .38), high.a * .75 * smoothstep(170., 230., far));
  }
  c *= .78 + w.x * .44;
  // the sun's path: straight down at first, then caught again in the bend
  float path = exp(-pow((p.x - 462.) * uWide / (17. + far * .10), 2.)) * smoothstep(135., 70., far), bend = exp(-pow((p.x - 352.) / 40., 2.)) * exp(-pow((far - 178.) / 62., 2.)) * step(316., p.x);
  float warm = smoothstep(395., 520., p.x) * smoothstep(135., 40., far);
  c = mix(c, mix(vec3(.50, .27, .14), vec3(.86, .38, .12), smoothstep(.36, .66, w.x)), warm * .84);
  c += vec3(1.6, .62, .17) * (path * smoothstep(.28, .72, w.x + path * .12) * .85 + bend * .62 * smoothstep(.32, .70, w.x)) ;
  c = mix(c, vec3(.52, .30, .20), bend * .45);
  c += vec3(.75, .80, .86) * smoothstep(.56, .78, w.x) * .20 * (1. - path) * (1. - bend);
  return c;
}
// rippled sand: how high it lies
float dune(vec2 p){
  vec2 q = p + (vec2(soft(p * .022), soft(p * .022 + 40.)) - .5) * 34.;
  // scallops cut by the wind: sharp crests with hollows between
  float a = soft(vec2(q.x * .034 + q.y * .02, q.y * .075)) * 2. - 1., b = soft(R * vec2(q.x * .075, q.y * .17) + 31.) * 2. - 1.;
  a = 1. - sqrt(a * a + .012); b = 1. - sqrt(b * b + .03);
  return soft(p * .030) * 6. + a * a * 3.6 + b * 1.1 + soft(R * p * .30) * .45 + soft(p * .8) * .16;
}

// a mirror in the empty room: the far wall and floor, and the light of a window running across the glass
vec3 mirror(vec2 q, vec4 b, float turn){
  float h = (FLOOR - q.y) / (FLOOR - b.z), slant = q.x - b.x + (q.y - 420.) * .16 - turn * 90.;
  vec3 c = mix(vec3(.40, .50, .59), vec3(.20, .30, .40), smoothstep(.1, 1., h));
  c = mix(vec3(.50, .59, .68) * (.80 + h * 1.6), c, smoothstep(.135, .150, h));
  c += vec3(.46, .54, .60) * (exp(-pow((slant - 16.) / 11., 2.)) * .55 + exp(-pow((slant - 41.) / 4.5, 2.)) * .42) * smoothstep(0., .25, h);
  // the ground edge of the glass
  float rim = min(min(q.x - b.x, b.y - q.x), min(q.y - b.z, FLOOR - q.y));
  c += vec3(.30, .36, .40) * smoothstep(1.3, .2, abs(rim - 5.));
  return c * (1.06 + .08 * soft(q * .02));
}

void main(){
  vec2 v = vec2((gl_FragCoord.x - uSize.x * .5) / uSize.y, 1. - gl_FragCoord.y / uSize.y);
  // a wide window has the panels broader and sees the floor at a lower angle, so that the work fills more of it
  vec2 p = SUN + (v - uEye) * uUnits / uZoom / vec2(uWide, 1.); p.y = p.y < FLOOR ? p.y : FLOOR + (p.y - FLOOR) * uSteep; float px = uUnits / (uZoom * uSize.y), near = smoothstep(2.2, 1., uZoom); gPx = p.y < FLOOR ? px : px * uSteep;
  // the room: plaster and a polished floor, daylight from the upper right
  float bloom = smoothstep(${sec(INTRO.bloom)}, ${sec(INTRO.bloom + 1.5)}, uIntro), pour = clamp((uIntro - ${sec(INTRO.pour)}) / ${sec(INTRO.poured - INTRO.pour)}, 0., 1.); pour = pour * (.45 + .55 * pour);
  float speck = soft(p * 1.3) - .5, stain = puff(p * .0052 + 3.) - .5;
  vec3 wall = mix(vec3(.105, .185, .275), vec3(.215, .335, .455), clamp(.42 + (p.x - 300.) * .00062 - (p.y - 380.) * .00040, 0., 1.)) * (1. + speck * .035 + stain * .16);
  wall *= mix(1., .70, smoothstep(640., 757., p.y) * smoothstep(757., 700., p.y) + smoothstep(730., 757., p.y) * .55);
  float front = clamp((p.y - FLOOR) / 440., 0., 1.4);
  vec3 ground = mix(vec3(.300, .390, .485), vec3(.500, .600, .690), smoothstep(0., .75, front)) * (1. + speck * .06 + stain * .14);
  ground *= 1. - .42 * exp(-(p.y - FLOOR) / 9.);
  ground += vec3(.62, .25, .07) * exp(-length((p - vec2(600., 830.)) * vec2(.7, 1.)) / 62.) * .26 * pour;
  vec3 c = p.y < FLOOR ? wall : ground;
  c += vec3(.50, .24, .08) * exp(-length(max(vec2(p.x - 538., max(400. - p.y, p.y - 757.)), 0.)) / 34.) * .13 * step(538., p.x) * bloom;

  // shadow of the panels on the wall, and of the two that come forward on the floor
  float shade = 0., shift = 0., got = 0., turn = 0., over = 0.; int k = -1; vec4 b = vec4(0.);
  for (int i = 0; i < 7; i++) {
    // the ones that have the furthest to go wait until the others are out of their way
    float n = float(i), wait = uPin > 5. ? 6. - n : n, t = clamp((uIntro - ${sec(INTRO.first)} - wait * ${sec(INTRO.next)}) / ${sec(INTRO.each)}, 0., 1.);
    float glide = smoothstep(.22, 1., t); glide = glide * (2. - glide); float dx = (n - uPin) * uGap * (1. - glide);
    vec4 a = SLAB[i]; a.xy += dx; a.z = mix(120., a.z, glide);
    float foot = i < 2 ? mix(757., a.w, step(1., pour)) : 757.;
    vec2 o = p - vec2(9., 11.), e = abs(o - vec2((a.x + a.y) * .5, (a.z + foot) * .5)) - vec2(a.y - a.x, foot - a.z) * .5;
    shade = max(shade, 1. - smoothstep(-6., 17., length(max(e, 0.)) + min(max(e.x, e.y), 0.)));
    if (p.x >= a.x && p.x < a.y) {
      if (p.y >= a.z && p.y < a.w) { k = i; b = a; shift = dx; turn = t; got = smoothstep(0., .62, t); }
      over = 1.;
    }
  }
  // the picture as it stands in its panel, wherever that is on its way
  vec2 q = vec2(p.x - shift, p.y);
  c *= 1. - shade * (p.y < FLOOR ? .62 : .45) * step(k < 0 ? 0. : 1., .5);
  // the bare floor, with a faint image of the mirrors in it
  vec3 dry = p.y < FLOOR ? c : ground * (1. - shade * .45) + vec3(.10, .13, .16) * over * exp(-(p.y - FLOOR) / 80.) * (1. - pour);

  float u = clamp((p.y - 740.) / 560., 0., .9985) * 1023.; int s = int(u);
  vec4 b0 = texelFetch(uBanks, ivec2(s, 0), 0), b1 = texelFetch(uBanks, ivec2(s + 1, 0), 0), bank = mix(b0, b1, u - float(s)), lean = (b1 - b0) * 1023. / 560.;
  float left = (p.x - bank.x) / sqrt(1. + lean.x * lean.x), right = (p.x - bank.y) / sqrt(1. + lean.y * lean.y), beach = (p.x - bank.z) / sqrt(1. + lean.z * lean.z);
  float ragged = (soft(p * .09) - .5) * 4. + (soft(p * .30) - .5) * 1.2;
  vec2 w = waves(p, 748., .30);
  bool lower = p.y >= FLOOR;
  // while the sea runs out: how far this spot is ahead of its edge, and whether the sand has settled behind it
  float down = p.y - FLOOR, ahead = down + ((soft(vec2(p.x * .021, 3.)) - .5) * 100. + (soft(p * .06 + uTime * .3) - .5) * 26.) * min(1., down / 50.) - pour * 840.;
  float settled = pour < 1. ? smoothstep(50., 230., -ahead) : 1.;
  if (k >= 0 && !lower) {
    c = slab(q, k);
    if (k > 3) c = disc(q, c, px);
  }
  // the water, on the panels lying on the floor and in the stream (worked out once: it is the dearest part)
  float open = step(888., p.y), in_ = max(-left * (1. - open) - open * 1e3, right);
  bool laid = lower && (k >= 0 && k < 4 || p.x >= 379. && left < 1. && p.y < 880.), runs = lower && in_ < 1. && p.y < 1290. && (open < .5 || p.x > 254.);
  vec3 water = laid || runs ? stream(p, w) : vec3(0.);
  if (laid) c = water;
  // the cliffs stand in mist on the second horizon
  if (k >= 0 && k < 4 && p.y > 612. && !lower) {
    vec4 rock = textureLod(uPeaks, (q - vec2(100., 610.)) / vec2(290., 146.), max(0., log2(4. * px)));
    c = mix(c, rock.rgb / max(rock.a, .01), rock.a);
    c = mix(c, vec3(.66, .78, .90), smoothstep(722., 757., p.y + (soft(vec2(q.x * .03 + uTime * .05, p.y * .08)) - .5) * 26.) * .62);
  }
  if (lower && p.x > 102. && p.x < 420.) c += vec3(.62, .74, .88) * smoothstep(.50, .62, w.x) * exp(-(p.y - FLOOR) / 26.) * .55 * step(left, 0.);

  if (lower && p.y < 1290.) {
    // the stream between its banks, wet at the edge, a lip of sand and foam around it
    float lip = right + ragged * .6 - 7., wetness = smoothstep(px + .6, -px - .6, in_);
    c *= 1. - .48 * smoothstep(17., 0., right - 6.) * step(0., right) * smoothstep(1240., 1190., p.y);
    if (runs) c = mix(c, water, wetness);
    float sandy = smoothstep(px + .5, -px - .5, max(lip, -(right + 7. + ragged)));
    // the first spit, reaching back to the left
    float spit = smoothstep(px + .5, -px - .5, abs(left + 2. + ragged * .3) - bank.w) * (1. - open);
    float mass = smoothstep(px + .5, -px - .5, max(-(beach + ragged * .7), lip)) * smoothstep(890., 905., p.y);
    float all = max(max(sandy, spit), mass) * smoothstep(1258., 1205., p.y + ragged * 4.) * settled;
    if (all > 0.) {
      float rise = min(min(max(beach, 0.), max(-lip, 0.)), 13.), h0 = dune(p), hx = dune(p + vec2(1.1, 0.)) - h0, hy = dune(p + vec2(0., 1.1)) - h0;
      vec3 n = normalize(vec3(-hx * .85 + smoothstep(9., 0., -lip) * .55 - smoothstep(13., 0., beach) * .5 * mass, -hy * .85, 1.));
      vec3 sand = mix(vec3(.80, .79, .77), vec3(.95, .92, .87), soft(p * .06)) * (1. + (soft(p * 2.3) - .5) * .13 * near);
      float sun = max(dot(n, normalize(vec3(.62, -.62, .48))), 0.);
      sand *= vec3(1.12, .98, .82) * sun * 1.12 + vec3(.25, .31, .39) * (.72 + .28 * n.y);
      sand = mix(sand * .55, sand, smoothstep(0., 8., mass > .5 ? beach + ragged * .7 : 8.));
      c = mix(c, sand, all);
    }
    // foam where water meets sand
    float shoreline = min(p.y > 985. ? 1e3 : abs(right + 7. + ragged), p.y > 896. ? abs(beach + ragged * .7 + 2. + sin(uTime * .6 + p.y * .05) * 1.4) : 1e3);
    if (open < .5) shoreline = min(shoreline, abs(left + 2. + ragged * .3 - bank.w - 1.));
    c = mix(c, vec3(.93, .94, .94), smoothstep(2.6, .4, shoreline + (soft(p * .5) - .5) * 3.4) * step(right, 2.) * step(p.y, 1225.) * (p.y > 985. ? .28 : .70) * settled);
    // the outer edge is a crust of salt
    float crust = smoothstep(3.4, .8, abs(lip + 2.2 + (soft(p * .24) - .5) * 3.)) * smoothstep(1235., 1200., p.y);
    c = mix(c, vec3(.92, .92, .90) * (.72 + .5 * soft(p * .5 + 5.)), crust * .78 * settled);
  }

  // the frames: black edges on top and at the right, the thickness of the panel, a sheen on the glass
  float seen = 1.;
  if (k >= 0) {
    float end = k < 2 ? b.w : 1e4;
    if (!lower) {
      if (got < 1.) {
        // the picture rises in the glass like water, with light along its edge
        float edge = got * 1.3 - .12 - (FLOOR - p.y) / (FLOOR - b.z) - (puff(vec2(q.x * .03, p.y * .012 + float(k) * 5.)) - .5) * .26;
        seen = smoothstep(-.02, .05, edge) * step(.0001, got);
        c = mix(mirror(p, b, turn), c, seen) + vec3(.70, .82, .90) * exp(-pow((edge - .01) / .035, 2.)) * .55 * smoothstep(0., .1, got);
        c = mix(c, vec3(.02, .028, .04), smoothstep(1.6 + px, 1.4 - px, min(min(p.x - b.x, p.y - b.z), FLOOR - p.y)) * .8 * (1. - got));
      }
      c *= 1. + .10 * smoothstep(34., 0., abs(p.x - b.x - (p.y - 300.) * .06 - 30.)) * near;
      c = mix(c, vec3(.012, .018, .028), smoothstep(1.5 + px, 1.3 - px, b.y - p.x) * (k < 2 ? .55 : .92));
      c += vec3(.30, .36, .42) * smoothstep(1.1, .1, abs(p.x - b.x - .7)) * .45;
      c = mix(c, vec3(.010, .014, .022), smoothstep(2.4 + px, 2.2 - px, p.y - b.z) * step(1.5, float(k)));
      c += vec3(.55) * smoothstep(1.2, .2, abs(p.y - b.z - .6)) * step(float(k), 1.5) * .5;
      // where a panel stands higher than the next, its side shows
    } else if (k < 2) {
      c = mix(c, vec3(.012, .016, .024), max(smoothstep(3. + px, 2.6 - px, end - p.y), smoothstep(1.8 + px, 1.5 - px, k == 0 ? p.x - b.x : p.y > 965. ? p.x - b.x : 1e3)));
      c = mix(c, vec3(.05, .06, .07), smoothstep(1.2 + px, .8 - px, b.y - p.x) * .8);
    }
  }

  // the water comes out from under the panels and runs down the floor, light on its edge
  if (lower && pour < 1.) {
    float wet = smoothstep(1.5, -1.5, ahead) * step(.0001, pour), there = smoothstep(.01, .08, length(c - dry)) * step(.0001, pour);
    dry *= 1. - .34 * smoothstep(20., 0., ahead) * there;
    // the edge stands up a little: bright on its back, dark at its foot
    c *= 1. - .22 * exp(-pow((ahead + 4.) / 4., 2.)) * there;
    c = mix(dry, c, wet) + vec3(.66, .75, .82) * exp(-pow((ahead + 13.) / 5., 2.)) * .42 * there;
  }

  // the cloud and its shore, in front of everything, spilling out over the frame; first the shadow it throws on the wall
  vec2 r = k >= 0 ? q : p;
  // outside the frame it comes last, billowing away from it
  if (k < 0) seen = bloom >= 1. ? 1. : smoothstep(0., 40., p.x - mix(130., -60., bloom) + (puff(p * .03) - .5) * 60.) * smoothstep(0., .1, bloom);
  if (r.x > -40. && r.x < 420. && p.y < 600.) {
    vec2 t = r / vec2(400., 566.);
    if (k < 0) c *= 1. - .50 * textureLod(uShore, clamp((p - vec2(12., 16.)) / vec2(400., 566.), 0., 1.), 5.).a * bloom * smoothstep(-6., 30., p.x) * smoothstep(585., 545., p.y);
    vec2 low = vec2(r.x + (w.x - .5) * 6., 1098. - p.y + (soft(vec2(r.x * .05, p.y * .5 - uTime * .5)) - .5) * 5.) / vec2(400., 566.);
    if (p.y > 540. && r.x < 385.) { vec4 under = textureLod(uShore, low, 2.); c = mix(c, under.rgb / max(under.a, .02) * vec3(.40, .37, .35), under.a * .80 * smoothstep(598., 556., p.y) * smoothstep(6., 22., r.x) * seen); }
    if (t == clamp(t, 0., 1.)) { vec4 shore = textureLod(uShore, t, max(0., log2(3. * px))); c = mix(c, shore.rgb / max(shore.a, .01) * vec3(.97, .96, .96), shore.a * seen); }
  }
  // as a lens would see it
  c *= 1. - .26 * smoothstep(.45, 1.25, length((v - vec2(0., .5)) * vec2(.95, 1.))) * near;
  c = c * (1. + c * .10) / (1. + c * .16);
  colour = vec4(grainy(c), uHere);
}`;

/** What the stream follows on the floor, from y = 740 down to 1300: its left and right bank, where the beach begins, and how wide the first spit is. */
const BANKS = [
  [740, 379, 757, 379, 775, 402, 795, 413, 815, 404, 835, 374, 858, 330, 880, 290, 888, 284, 1300, 284],
  [740, 538, 757, 538, 775, 576, 795, 600, 815, 590, 840, 545, 865, 470, 890, 406, 920, 383, 950, 387, 980, 415, 1010, 465, 1040, 525, 1075, 556, 1110, 548, 1145, 510, 1175, 455, 1205, 385, 1235, 305, 1258, 235, 1300, 180],
  [740, 700, 890, 420, 930, 378, 960, 380, 982, 384, 992, 292, 1005, 304, 1020, 345, 1045, 393, 1065, 396, 1085, 370, 1105, 310, 1125, 264, 1140, 244, 1220, 236, 1300, 240],
  [740, 1, 757, 1.5, 800, 5, 830, 8, 855, 9, 878, 5, 888, .5, 1300, 0],
];

/** Puts the banks on texture unit 9, and the two pictures on 10 and 11 when they have come; until then they are clear. `onPicture` is called for each, also when it does not come. */
export function galleryArt(gl: WebGL2RenderingContext, onPicture: () => void) {
  const banks = Float32Array.from({ length: 4096 }, (_, i) => curve(BANKS[i & 3], 740 + (i >> 2) / 1023 * 560));
  const make = (unit: number, blend: number, small: number) => {
    const made = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, made);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, small], [gl.TEXTURE_MAG_FILTER, blend], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    return made;
  };
  const lines = make(9, gl.NEAREST, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1024, 1, 0, gl.RGBA, gl.FLOAT, banks);
  const pictures = ["shore", "peaks"].map((name, i) => {
    const made = make(10 + i, gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR), picture = new Image();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.generateMipmap(gl.TEXTURE_2D);
    picture.onload = () => {
      if (!gl.isTexture(made)) return;
      gl.activeTexture(gl.TEXTURE10 + i); gl.bindTexture(gl.TEXTURE_2D, made);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      onPicture();
    };
    picture.onerror = onPicture;
    picture.src = `/services/gallery-${name}.webp`;
    return made;
  });
  return [lines, ...pictures];
}
