import { renderLevel } from "./render-quality";
import * as THREE from "three";
import { BLADE, palmModel } from "./palm-model";
import { DAWN, DETAIL, type Frame, LENS } from "./pitch-frame";

/**
 * The end of /operations: from straight above the pitch the camera dives over the desert, comes level, and stands before a date palm of white marble
 * with golden veins (lib/palm-model.ts) while the sun comes up. Everything is solid here: the dunes have height, and the palm throws its shadow on them and on itself.
 * It is drawn by lib/desert-scene.ts, on the same canvas, and begins with exactly the view that the scene before it ends with.
 *
 * One unit is the distance from which the palm is seen in a wide window; x points right, y up, and the camera flies towards -z.
 * In Arabic the whole place is mirrored.
 */

/** How many units of this place the window is high when the camera is over the pitch. */
const TALL = 2.222;
const FAR = 7.6; // from the middle of the pitch to the palm
const GROUND = .16; // how high the sand is where it stands
const EYE = .15; // how high the eye is above that
const from = (up: number, side: number) => { const a = up * Math.PI / 180, b = side * Math.PI / 180; return new THREE.Vector3(Math.cos(a) * Math.sin(b), Math.sin(a), -Math.cos(a) * Math.cos(b)); };
/** Where the light on the dunes comes from: low, from the right and from behind the palm. */
const LIGHT = from(24, 52);
/** The palm and its shadow have the light of the sun one sees: the same bearing, and only its height is a little more, or the shadow would never end. */
const SUN_UP = 21;
/** The open sky behind the camera, which lights the side that the sun does not reach. */
const DOME = from(48, 205);
/** The desert is a fan of rings around the last place of the camera: so many corners around, and outwards. */
const FAN = [1000, 560];

/** The morning sky, from the horizon up: away from the sun, and above it. */
const HEIGHTS = [0, .007, .023, .045, .066, .098, .14, .183, .225, .289, .353, .416, .48, .544, .608, .667];
const AWAY = [[147,101,103],[147,101,103],[154,103,101],[165,110,101],[160,112,103],[141,108,108],[114,102,117],[92,96,122],[72,88,124],[54,79,125],[39,70,119],[30,61,114],[23,55,107],[19,51,101],[14,44,93],[12,40,88]];
const SUNNY = [[255,176,62],[255,180,66],[255,190,70],[255,198,76],[255,201,82],[255,189,102],[248,169,120],[216,152,134],[178,137,143],[126,117,150],[86,99,150],[59,86,147],[42,75,138],[32,68,130],[23,58,120],[19,54,115]];

const NOISE = `
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }`;

/** The sand that the wind has left around the foot of the palm: a bank against it, a tail behind it, and a hollow beside that. */
const DRIFT = `
float drift(vec2 q){
  float r = length(q * vec2(1., 1.12)), w = noise(q * 21. + 5.), bank = .024 * exp(-pow(max(r - .060, 0.) / .042, 1.5)) * (.55 + .75 * w + .30 * noise(q * 55.));
  float l = dot(q, vec2(-.86, -.51)), s = dot(q, vec2(.51, -.86)) + .02 * (noise(q * 9.) - .5);
  float tail = .011 * smoothstep(-.03, .07, l) * exp(-max(l, 0.) / .13) * exp(-s * s / .0034);
  float second = .006 * exp(-dot(q - vec2(.092, -.052), q - vec2(.092, -.052)) / .0016);
  return bank + tail + second - .007 * exp(-pow((r - .150) / .036, 2.)) * noise(q * 13. + 2.);
}`;

/** The height of the sand. \`uPalm\` is where the palm stands, as x and forwards; \`uFlat\` how far the ground around the pitch is level. */
const HEIGHT = `
uniform vec2 uPalm; uniform float uFlat;
// slowly up, and down the steep side: round at the foot and sharp at the top
float ridge(float t, float a){ t = fract(t); float x = t / a, y = (1. - t) / (1. - a), m = max(.16 - abs(x - y), 0.) / .16, u = min(x, y) - m * m * .04; u = max(u, 0.); return u * u * (1.7 - .7 * u); }
float height(vec2 p){
  vec2 w = p + 1.1 * vec2(noise(p * .42 + 3.), noise(p * .42 + 17.));
  float big = (.35 + .65 * noise(p * .43 + 31.)) * ridge((w.y * .93 + w.x * .42) / 2.1 + .5 * noise(w * .3 + 5.), .64);
  float less = smoothstep(.2, .8, noise(p * .6 + 3.)) * ridge((w.y * .95 - w.x * .34) / .95 + .6 * noise(w * .55 + 9.), .6);
  vec2 q = p - uPalm;
  // nothing hides the view from the palm to the sun
  float low = 1. - .55 * exp(-dot(q - vec2(.6, .4), q - vec2(.6, .4)) * .35);
  float h = (.24 * big + .065 * less) * low - .03;
  // the dune the palm stands on: its back runs down to the right, and falls off steeply behind
  float right = max(q.x, 0.), left = max(-q.x - .35, 0.), v = q.y - .13 + .16 * q.x - .1 * (noise(q * 1.7 + 8.) - .5);
  float back = ${GROUND} + .008 - .19 * right * right / (right + .75) - .035 * left * left;
  float mine = back - (v < 0. ? .022 * v * v : .42 * v * v / (v + .12)) - .5 * smoothstep(-2.9, -4.6, q.y);
  float k = clamp(.5 + .5 * (mine - h) / .035, 0., 1.);
  h = mix(h, mine, k) + .035 * k * (1. - k);
  h += drift(q);
  return h * smoothstep(uFlat, uFlat + 1.8, length(p));
}`;

/** Corner (x, y) of the fan: most of them ahead, where the camera ends up looking, and a third of the rings around the foot of the palm. */
const FAN_AT = `
uniform vec2 uCentre; uniform float uBack;
float ring(float s){
  float a = uBack - .34, b = uBack + .24;
  return s <= 0. ? 0. : s < .3 ? .015 * pow(a / .015, s / .3) : s < .64 ? mix(a, b, (s - .3) / .34) : b * pow(90. / b, (s - .64) / .36);
}
vec2 fan(vec2 c){
  float a = (c.x / ${FAN[0]}. - .5) * 2., side = abs(a) < .66 ? a / .66 * 1.0 : sign(a) * (1.0 + (abs(a) - .66) / .34 * (3.14159265 - 1.0));
  return uCentre + vec2(sin(side), cos(side)) * ring(c.y / ${FAN[1]}.);
}`;

const SKY = `
uniform sampler2D uTable; uniform vec3 uSun; // tangent of its bearing, how high it is, how much of it shines
vec3 sky(vec3 d){
  float bearing = atan(d.x, -d.z) - atan(uSun.x), h = max(0., d.y) / max(length(d.xz), .0001) * ${LENS.toFixed(2)};
  bearing = abs(mod(bearing + 3.14159265, 6.2831853) - 3.14159265);
  float near = exp(-bearing * bearing / .228);
  vec3 c = mix(texture2D(uTable, vec2(h / .667, .25)).rgb, texture2D(uTable, vec2(h / .667, .75)).rgb, near);
  return mix(c, vec3(.027, .10, .26), smoothstep(.55, 1.7, h) * .8);
}`;

/** The shadow of the palm: the farther away it falls, the softer it is. `CAST(x)` reads the depth that one light sees. */
const SHADOW = `
uniform sampler2D uCast; uniform mat4 uCastAt; uniform float uCastDeep;
float grain(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float shadow(vec3 at, float nearest, float slack){
  vec3 s = (uCastAt * vec4(at, 1.)).xyz * .5 + .5;
  if (s.x < 0. || s.y < 0. || s.x > 1. || s.y > 1. || s.z > 1.) return 1.;
  float turn = grain(gl_FragCoord.xy) * 6.2831853, hit = 0., sum = 0.;
  for (int i = 0; i < 12; i++) { float r = sqrt((float(i) + .5) / 12.), a = float(i) * 2.399963 + turn; float d = textureLod(uCast, s.xy + vec2(cos(a), sin(a)) * r * .02, 0.).r; if (d < s.z - slack) { hit += 1.; sum += d; } }
  if (hit < .5) return 1.;
  float soft = clamp((s.z - sum / hit) * uCastDeep * .0125, nearest, .03), lit = 0.;
  for (int i = 0; i < TAPS; i++) { float r = sqrt((float(i) + .5) / float(TAPS)), a = float(i) * 2.399963 + turn; lit += step(s.z - slack, textureLod(uCast, s.xy + vec2(cos(a), sin(a)) * r * soft, 0.).r); }
  return lit / float(TAPS);
}`;

const SAND_F = `
#define TAPS 28
${NOISE} ${SKY} ${SHADOW}
uniform sampler2D uDawn, uBeyond, uPitch; uniform vec4 uMid; uniform vec3 uLight, uCam; uniform float uFlat, uClear; uniform vec2 uPalm;
varying vec3 vAt; varying vec3 vLie;
void main(){
  vec2 p = vec2(vAt.x, -vAt.z); float away = distance(vAt, uCam);
  // around the pitch it is the painting of the scene before
  vec2 way = vec2(vAt.x * uMid.w, p.y) * abs(uMid.z), g = uMid.xy + (uMid.z < 0. ? way.yx : vec2(way.x, -way.y));
  const vec2 ALL = vec2(${DAWN.wide}., ${DAWN.tall}.), SIZE = vec2(${DETAIL[2]}., ${DETAIL[3]}.);
  vec2 b = (g + vec2(${DAWN.left}., ${DAWN.top}.)) / ALL, d = (g - vec2(${DETAIL[0]}., ${DETAIL[1]}.));
  vec2 bx = dFdx(b), by = dFdy(b), rim = min(d, SIZE - d);
  vec3 painted = b.x > 0. && b.y > 0. && b.x < 1. && b.y < 1. ? textureGrad(uDawn, b, bx, by).rgb : textureGrad(uBeyond, b * 2., bx * 2., by * 2.).rgb;
  float sharp = smoothstep(2., 16., min(rim.x, rim.y));
  if (sharp > 0.) painted = mix(painted, textureGrad(uPitch, d / SIZE, bx * ALL / SIZE, by * ALL / SIZE).rgb, sharp);
  float own = smoothstep(uFlat - .1, uFlat + 1.7, length(p) + .7 * (noise(p * 1.3) - .5) * smoothstep(uFlat, uFlat + .6, length(p)));

  // ripples of the wind, as fine as the window can show
  vec2 wind = normalize(vec2(.36, .93)); float wave = (dot(p, wind) + .10 * noise(p * 2.3) + .022 * noise(p * 11.) + .035 * exp(-dot(p - uPalm, p - uPalm) / .016)) * 205., fine = 1. - smoothstep(.5, 2.4, fwidth(wave));
  float bend = cos(wave) + .35 * cos(wave * 2. + .8), patches = .35 + .65 * smoothstep(.2, .7, noise(p * 1.1 + 40.));
  vec3 n = normalize(vec3(vLie.x, 1., vLie.y)); n = normalize(n + vec3(-wind.x, 0., wind.y) * bend * .10 * fine * patches * (1. - .7 * exp(-dot(p - uPalm, p - uPalm) / .009)));
  n = normalize(n + (vec3(hash(floor(p * 900.)), .5, hash(floor(p * 900.) + 9.)) - .5) * .16 * (1. - smoothstep(.2, 1.1, away)));
  float facing = dot(n, uLight), open = shadow(vAt + vec3(0., .002, 0.), .0012, .0012), sun = smoothstep(.13, .56, facing) * vLie.z * mix(.06, 1., open);
  vec2 q = p - uPalm; float foot = length(q);
  vec3 dark = mix(vec3(.205, .185, .265), vec3(.33, .25, .285), clamp(n.y * 1.6 - .75 + .5 * noise(p * .8), 0., 1.) * .8);
  vec3 c = mix(dark, vec3(.90, .575, .335), sun);
  c += vec3(.16, .07, .0) * pow(sun, 3.) * fine * max(0., bend) * .5;
  // close to the stone hardly any sky is left
  c *= 1. - (.28 * exp(-foot * foot / .0105) + .30 * exp(-pow(max(0., foot - .052) / .022, 2.))) * (1. - .35 * sun);
  // the air: nearer to the sun it glows
  vec3 look = normalize(vAt - uCam), air = sky(vec3(look.x, 0., look.z)) * vec3(.97, .93, .95);
  c = mix(c, air, 1. - exp(-pow(max(0., away - .6) * .062, 1.15)));
  c = mix(painted, c, own * uClear + (1. - uClear) * smoothstep(uFlat, uFlat + 1.8, length(p)));
  gl_FragColor = vec4(c + (hash(gl_FragCoord.xy) - .5) / 200., 1.);
}`;

const PALM_F = `
#define TAPS 16
${NOISE} ${SKY} ${SHADOW} ${DRIFT}
uniform sampler2D uStone, uGrain, uDome; uniform mat4 uDomeAt; uniform vec3 uLight, uSkyward, uCam;
varying vec3 vAt, vOwn, vN; varying vec4 vInfo; varying float vShade;
vec3 clear(vec3 c){ return pow(c, vec3(2.2)); }
// the light of the wide sky: soft, but not where other leaves are in the way
float open(vec3 at){
  vec3 s = (uDomeAt * vec4(at, 1.)).xyz * .5 + .5; float turn = grain(gl_FragCoord.yx + 7.) * 6.2831853, lit = 0.;
  for (int i = 0; i < 14; i++) { float r = sqrt((float(i) + .5) / 14.), a = float(i) * 2.399963 + turn; lit += smoothstep(-.0065, -.0012, textureLod(uDome, s.xy + vec2(cos(a), sin(a)) * r * .034, 0.).r - s.z); }
  return lit / 14.;
}
// light that comes back from a rough surface (GGX)
float glint(float nh, float nv, float nl, float rough){ float a = rough * rough, q = a * a, d = nh * nh * (q - 1.) + 1.; return q / (3.14159 * d * d) * .5 / max(.02, mix(2. * nl * nv, nl + nv, a)) * nl; }
vec3 around(vec3 d, float rough){ vec3 up = sky(normalize(vec3(d.x, max(d.y, 0.) + .28 * rough, d.z))); return clear(mix(up, vec3(.60, .38, .27), smoothstep(.10, -.35, d.y))); }
void main(){
  vec3 n = normalize(vN), look = normalize(uCam - vAt); if (dot(n, look) < 0.) n = -n;
  bool leaf = vInfo.x > .5 && vInfo.x < 1.5; vec4 stone; vec3 grit; vec3 p = vOwn * 2.6;
  if (leaf) {
    // every leaflet is cut from another piece of the stone
    vec2 u = vec2(vInfo.w * 7.3 + vInfo.y * .009, vInfo.w * 23.1 + vInfo.z * .20); stone = texture2D(uStone, u); grit = texture2D(uGrain, u * 2.).xyz;  stone.x *= .45;
    n = normalize(n + vec3(grit.xy - .5, 0.) * .3);
  } else {
    // from three sides, so that nothing is drawn out
    vec3 k = pow(abs(n), vec3(4.)); k /= k.x + k.y + k.z; vec2 a = p.zy + .13, b = p.xz + .41, c = p.xy;
    stone = texture2D(uStone, a) * k.x + texture2D(uStone, b) * k.y + texture2D(uStone, c) * k.z;
    vec3 ga = texture2D(uGrain, a).xyz, gb = texture2D(uGrain, b).xyz, gc = texture2D(uGrain, c).xyz, fa = texture2D(uGrain, a * 5.).xyz, fc = texture2D(uGrain, c * 5.).xyz;
    grit = ga * k.x + gb * k.y + gc * k.z;
    n = normalize(n + (vec3(0., ga.y - .5, ga.x - .5) * k.x + vec3(gb.x - .5, 0., gb.y - .5) * k.y + vec3(gc.x - .5, gc.y - .5, 0.) * k.z) * .85 + (vec3(0., fa.y - .5, fa.x - .5) * k.x + vec3(fc.x - .5, fc.y - .5, 0.) * k.z) * .30);
    // the fibres of the old leaves, as a chisel would leave them, along the trunk
    vec3 across = normalize(cross(vec3(.28, .96, 0.), n)); float fibre = texture2D(uGrain, vec2(vInfo.y * .55, vInfo.z * .07 + vInfo.y * .013)).x + texture2D(uGrain, vec2(vInfo.y * 1.7, vInfo.z * .15)).x - 1.;
    n = normalize(n + across * fibre * (vInfo.x < .5 ? .62 : .25));
  }
  float gold = smoothstep(.16, .36, stone.z), rough = clamp(grit.z, .3, .85);
  vec3 pale = mix(vec3(.90, .885, .85), vec3(.80, .80, .805), stone.y * .75); pale = mix(pale, vec3(.88, .82, .72), smoothstep(.62, .95, noise(vOwn.xy * 17. + vOwn.z * 11.)) * .35); pale = mix(pale, vec3(.36, .375, .42), min(1., stone.x * 1.15) * .78);
  // dust and sand at the foot
  float low = vAt.y - (${GROUND} + .008 + drift(vec2(vOwn.x, -vOwn.z))), dust = vInfo.x < .5 ? (1. - smoothstep(-.004, .046, low + .046 * (noise(vOwn.xy * 80. + vOwn.z * 60.) - .6))) * .94 + smoothstep(.30, .75, n.y) * (1. - smoothstep(.02, .16, low)) * .5 : 0.;
  dust = clamp(dust, 0., 1.); gold *= 1. - dust; rough = mix(rough, .95, dust);
  vec3 skin = mix(clear(pale), vec3(.46, .25, .125), dust);

  float nl = dot(n, uLight), direct = shadow(vAt + normalize(vN) * sign(dot(vN, uLight)) * (leaf ? .0010 : .0030), .0014, leaf ? .0006 : .0009), air = open(vAt + n * .002) * .78 + .22, ao = vShade * mix(.55, 1., air);
  vec3 sun = vec3(1., .64, .35) * 5.6, toSun = normalize(vec3(uLight.x, 0., uLight.z));
  // the sky: blue above and behind, rose along the horizon, gold where the sun is; the sand throws back a little warmth
  vec3 dome = mix(vec3(.29, .235, .215), mix(vec3(.31, .285, .36), vec3(.19, .27, .50), smoothstep(0., .8, n.y)), smoothstep(-.55, .15, n.y)) * .95 + vec3(1., .56, .28) * .40 * pow(max(0., dot(n, toSun)), 1.6);
  vec3 light = dome * ao + vec3(.42, .52, .80) * .62 * max(0., dot(n, uSkyward) * .8 + .2) * air * vShade + sun * max(0., nl) * direct;
  // light goes a little way into marble: it creeps round the edge of the shadow, and shines through the thin blades
  float soak = max(0., (nl + .32) / 1.32); light += sun * vec3(1., .60, .38) * (soak * soak - max(0., nl) * max(0., nl)) * .16 * mix(.3, 1., direct) * vShade;
  if (leaf) light += sun * vec3(.82, .92, 1.10) * max(0., -nl) * .24 * direct;
  // the edges towards the sun catch it first
  light += sun * vec3(1., .74, .46) * pow(1. - max(0., dot(n, look)), 2.5) * smoothstep(-.1, .7, dot(n, toSun)) * .55 * mix(.25, 1., direct) * vShade;
  float nv = max(.04, dot(n, look)); vec3 halfway = normalize(uLight + look), back = reflect(-look, n);
  float nh = max(0., dot(n, halfway)), edge = pow(1. - max(0., dot(look, halfway)), 5.), rim = pow(1. - nv, 5.);
  vec3 seen = around(back, rough) * ao, c = skin * light + sun * glint(nh, nv, max(0., nl), rough) * (.04 + .96 * edge) * direct * (1. - dust) + seen * (.04 + .55 * rim * (1. - rough)) * (1. - dust);
  // gold has no colour of its own: it only shows the morning around it
  float worn = .22 + .20 * grit.z; back = normalize(back + vec3(grit.xy - .5, .5 - grit.x) * 1.3); vec3 metal = vec3(1., .72, .27); metal += (1. - metal) * rim;
  vec3 ore = metal * ((around(back, worn) * .75 + vec3(.95, .72, .48) * (.16 + .85 * pow(max(0., dot(back, toSun) * .5 + .5), 2.5))) * ao + light * .10 + sun * glint(nh, nv, max(0., nl), worn) * direct);
  c = mix(c, ore, gold);
  // as film would take it: bright edges keep their drawing
  c *= .98; c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14);
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  // deeper shadows; from the middle tones up nothing changes
  c *= mix(.42, 1., smoothstep(.10, .60, dot(c, vec3(.30, .59, .11))));
  gl_FragColor = vec4(c, 1.);
}`;

const SKY_F = `
${NOISE} ${SKY}
varying vec3 vRay;
void main(){
  vec3 d = normalize(vRay), c = sky(d); vec2 at = vec2(d.x, d.y) / max(.0001, -d.z) - uSun.xy; if (d.z > 0.) at = vec2(9.);
  // the sun, a little larger than life, with its glow
  float r = length(at), edge = fwidth(r) + .0006;
  c += vec3(.34, .20, .05) * exp(-r * 9.) * uSun.z;
  c = mix(c, mix(vec3(1., .90, .42), vec3(1., .985, .70), smoothstep(-.02, .05, at.y)), (1. - smoothstep(.05 - edge, .05 + edge, r)) * uSun.z);
  gl_FragColor = vec4(c + (hash(gl_FragCoord.xy) - .5) / 160., 1.);
}`;

export function startPalm(renderer: THREE.WebGLRenderer, ground: { dawn: THREE.Texture; beyond: THREE.Texture; pitch: THREE.Texture }, fine: boolean, load: (texture: THREE.Texture, name: string) => Promise<void>) {
  const table = new THREE.DataTexture(new Uint8Array(256 * 4), 128, 2, THREE.RGBAFormat); {
    const data = table.image.data as Uint8Array;
    for (const [row, colours] of [AWAY, SUNNY].entries()) for (let i = 0; i < 128; i++) {
      const h = i / 127 * .667, k = Math.min(HEIGHTS.length - 2, HEIGHTS.findLastIndex((v) => v <= h)), m = (h - HEIGHTS[k]) / (HEIGHTS[k + 1] - HEIGHTS[k]);
      for (let c = 0; c < 4; c++) data[(row * 128 + i) * 4 + c] = c === 3 ? 255 : colours[k][c] + (colours[k + 1][c] - colours[k][c]) * m;
    }
    table.minFilter = table.magFilter = THREE.LinearFilter; table.needsUpdate = true;
  }
  const uniforms = {
    uPalm: { value: new THREE.Vector2(0, FAR) }, uFlat: { value: 2.4 }, uCentre: { value: new THREE.Vector2() }, uLie: { value: null as THREE.Texture | null },
    uTable: { value: table }, uSun: { value: new THREE.Vector3(.5, 0, 1) }, uLight: { value: LIGHT }, uCam: { value: new THREE.Vector3() }, uClear: { value: 0 }, uBack: { value: 1 }, uTime: { value: 0 },
    uDawn: { value: ground.dawn }, uBeyond: { value: ground.beyond }, uPitch: { value: ground.pitch }, uMid: { value: new THREE.Vector4() }, uTurn: { value: new THREE.Matrix4() },
  };
  const camera = new THREE.PerspectiveCamera(), scene = new THREE.Scene(), plain = () => ({ uniforms: { ...uniforms }, side: THREE.DoubleSide });

  // the lie of the land, worked out once by the graphics card: height, slope to the right, slope forwards, and what the dunes leave of the sun
  const lie = new THREE.WebGLRenderTarget(FAN[0] + 1, FAN[1] + 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
  uniforms.uLie.value = lie.texture;
  const survey = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false, vertexShader: "void main(){ gl_Position = vec4(position.xy, 0., 1.); }",
    fragmentShader: `${NOISE} ${DRIFT} ${HEIGHT} ${FAN_AT} uniform vec3 uLight;
void main(){
  vec2 p = fan(floor(gl_FragCoord.xy)); float e = (.003 + .006 * distance(p, uCentre)) * mix(.32, 1., smoothstep(.10, .45, distance(p, uPalm))), h = height(p), lit = 1.;
  vec2 slope = vec2(height(p + vec2(e, 0.)) - height(p - vec2(e, 0.)), height(p + vec2(0., e)) - height(p - vec2(0., e))) / (2. * e);
  vec2 to = normalize(vec2(uLight.x, -uLight.z)); float rise = uLight.y / length(uLight.xz), t = .02;
  for (int i = 0; i < 30; i++) { lit = min(lit, .5 + 4.5 * (h + .004 + t * rise - height(p + to * t)) / (t + .12)); t *= 1.17; }
  gl_FragColor = vec4(h, slope, clamp(lit, 0., 1.));
}`,
  }));
  survey.frustumCulled = false;

  const fan = new THREE.BufferGeometry(), wide = FAN[0] + 1, corners = new Float32Array(wide * (FAN[1] + 1) * 3), index = new Uint32Array(FAN[0] * FAN[1] * 6);
  for (let j = 0, k = 0, f = 0; j <= FAN[1]; j++) for (let i = 0; i <= FAN[0]; i++) {
    corners[k++] = i; corners[k++] = j; k++;
    if (j < FAN[1] && i < FAN[0]) { const a = j * wide + i; index.set([a, a + 1, a + wide, a + 1, a + wide + 1, a + wide], f); f += 6; }
  }
  fan.setAttribute("position", new THREE.BufferAttribute(corners, 3)); fan.setIndex(new THREE.BufferAttribute(index, 1));
  const sand = new THREE.Mesh(fan, new THREE.ShaderMaterial({
    ...plain(), fragmentShader: SAND_F,
    vertexShader: `${FAN_AT} uniform sampler2D uLie; varying vec3 vAt, vLie;
void main(){ vec2 p = fan(position.xy); vec4 l = texelFetch(uLie, ivec2(position.xy), 0); vAt = vec3(p.x, l.x, -p.y); vLie = vec3(-l.y, l.z, l.w); gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.); }`,
  }));
  // the marble, on two pictures that go on seamlessly on all sides: grey veins, clouds and gold; and its slopes, with how rough it is
  const quarry = ["marble", "marble-grain"].map((name) => {
    const picture = new THREE.Texture(); picture.wrapS = picture.wrapT = THREE.RepeatWrapping; picture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    return { picture, name };
  });
  const model = palmModel(), palm = new THREE.Group(), marble = { ...uniforms, uStone: { value: quarry[0].picture }, uGrain: { value: quarry[1].picture }, uDome: { value: null as THREE.Texture | null }, uDomeAt: { value: new THREE.Matrix4() }, uSkyward: { value: DOME } };
  const OUT = "varying vec3 vAt, vOwn, vN; varying vec4 vInfo; varying float vShade;", END = "gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.);";
  const TRUNK_V = `attribute vec3 info; attribute float shade; ${OUT} void main(){ vOwn = position; vInfo = vec4(info, 0.); vShade = shade; vN = normal; vAt = (modelMatrix * vec4(position, 1.)).xyz; ${END} }`;
  const LEAF_V = `${BLADE} ${OUT} void main(){ vec3 at, n; bend(at, n); vOwn = at; vN = n; vInfo = vec4(1., position.x, position.y, life.y); vShade = life.x * mix(.72, 1., smoothstep(0., .4, position.y)); vAt = (modelMatrix * vec4(at, 1.)).xyz; ${END} }`;
  const trunk = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(model.solid, new THREE.ShaderMaterial({ uniforms: marble, side: THREE.DoubleSide, vertexShader: TRUNK_V, fragmentShader: PALM_F }));
  const leaves = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(model.leaflets[0], new THREE.ShaderMaterial({ uniforms: marble, side: THREE.DoubleSide, vertexShader: LEAF_V, fragmentShader: PALM_F }));
  palm.add(trunk, leaves); palm.position.set(0, GROUND, -FAR); palm.updateMatrixWorld();
  const above = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    ...plain(), fragmentShader: SKY_F, depthWrite: false,
    vertexShader: "uniform mat4 uTurn; varying vec3 vRay; void main(){ vRay = (uTurn * vec4(position.xy, 1., 1.)).xyz; gl_Position = vec4(position.xy, .99999, 1.); }",
  }));
  for (const thing of [sand, trunk, leaves, above]) thing.frustumCulled = false;
  scene.add(sand, palm, above);
  sand.renderOrder = 1; above.renderOrder = 2;

  // the palm as the sun sees it, and as the sky behind the camera does: only how far away everything is
  const SPAN = .62, DEEP = 8, middle = palm.position.clone().add(new THREE.Vector3(.09, .36, 0)), sunward = new THREE.Vector3();
  const shapes = [[trunk, "void main(){ gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }"], [leaves, `${BLADE} void main(){ vec3 at, n; bend(at, n); gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(at, 1.); }`]] as const;
  const outlines = shapes.map(([, vertexShader]) => new THREE.ShaderMaterial({ uniforms: marble, side: THREE.DoubleSide, colorWrite: false, vertexShader, fragmentShader: "void main(){ gl_FragColor = vec4(1.); }" }));
  const watcher = (size: number) => ({ eye: new THREE.OrthographicCamera(-SPAN, SPAN, SPAN, -SPAN, 0, DEEP), cast: new THREE.WebGLRenderTarget(size, size, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType) }) });
  const weak = renderLevel() === 0, bySun = watcher(fine ? 4096 : weak ? 1024 : 2048), bySky = watcher(1024);
  const watchFrom = ({ eye, cast }: typeof bySun, light: THREE.Vector3, at: THREE.Matrix4) => {
    eye.position.copy(middle).addScaledVector(light, 1.2); eye.lookAt(middle); eye.updateMatrixWorld();
    at.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
    const usual = shapes.map(([thing]) => thing.material); shapes.forEach(([thing], i) => { thing.material = outlines[i]; });
    only.add(palm); renderer.setRenderTarget(cast); renderer.clear(); renderer.render(only, eye); scene.add(palm);
    shapes.forEach(([thing], i) => { thing.material = usual[i]; });
  };
  const castAt = new THREE.Matrix4(), sees = { uCast: { value: bySun.cast.depthTexture as THREE.Texture | null }, uCastAt: { value: castAt }, uCastDeep: { value: DEEP / (SPAN * 2) } };
  Object.assign(sand.material.uniforms, sees); Object.assign(marble, sees, { uLight: { value: sunward } }); marble.uDome.value = bySky.cast.depthTexture;
  for (const thing of [trunk, leaves]) thing.material.uniforms = marble;

  const end = new THREE.Vector3();
  let aspect = 0, level = 0, hand = 1, sunAt = .5, stale = true, seen = false, fitted = "", bearing = 24, drawnFor = -1;
  const only = new THREE.Scene();
  const prepare = () => {
    stale = false;
    const before = renderer.getRenderTarget();
    if (!seen) {
      seen = true;
      watchFrom(bySky, DOME, marble.uDomeAt.value);
    }
    if (Math.abs(bearing - drawnFor) > .001) { drawnFor = bearing; sunward.copy(from(SUN_UP, bearing)); watchFrom(bySun, sunward, castAt); }
    only.add(survey); renderer.setRenderTarget(lie); renderer.render(only, camera); only.remove(survey);
    renderer.setRenderTarget(before);
  };

  const start = new THREE.Vector3(0, LENS * TALL, 0), one = new THREE.Vector3(), two = new THREE.Vector3(), turn = new THREE.Euler(0, 0, 0, "YXZ");
  const path = new THREE.CubicBezierCurve3(start, one, two, end);
  const inverse = new THREE.Matrix4();
  return {
    /** Gets everything onto the graphics card in small portions, long before it is seen, so that the dive begins without a halt. */
    async ready(rest: () => Promise<unknown>, stopped: () => boolean) {
      await Promise.all(quarry.map(({ picture, name }) => load(picture, name)));
      only.add(survey); await renderer.compileAsync(only, camera); only.remove(survey);
      const proof = new THREE.WebGLRenderTarget(8, 8, { samples: 4 }), draw = (what: THREE.Object3D) => { renderer.setRenderTarget(proof); renderer.render(what, camera); renderer.setRenderTarget(null); };
      await renderer.compileAsync(scene, camera);
      for (const work of [...quarry.map(({ picture }) => () => renderer.initTexture(picture)), prepare, () => draw(sand), () => draw(trunk), () => draw(leaves), () => draw(above)]) { await rest(); if (stopped()) break; work(); }
      proof.dispose();
    },
    fit(w: number, h: number, frame: Frame, rtl: boolean) {
      const now = `${w} ${h} ${rtl}`; if (now === fitted) return;
      fitted = now; aspect = w / h; hand = rtl ? -1 : 1;
      const upright = aspect < .9, back = upright ? Math.max(2.25, .97 / aspect) : Math.max(1.06, 1.86 / aspect), middleAt = upright ? .5 : .305;
      const horizon = upright ? .74 : .67; // in upright windows all of it stays below the title and the button
      level = Math.atan((horizon - .5) / LENS);
      end.set((.5 - middleAt) * aspect * back / LENS + .165, GROUND + EYE, -(FAR - back));
      one.set(0, 2.05, -1.5); two.set(end.x + .75, end.y + .22, end.z + 2.5);
      sunAt = (upright ? .30 : .31) * aspect / LENS;
      uniforms.uCentre.value.set(end.x, -end.z); uniforms.uFlat.value = Math.hypot(aspect, 1) * TALL / 2 + .05;
      uniforms.uMid.value.set(frame.x, frame.y, (frame.unit * h / TALL) * (frame.turned ? -1 : 1), hand);
      uniforms.uBack.value = back;
      // the light has the bearing of the sun; in upright windows that stands almost behind the palm, and gives way a little
      bearing = Math.max(20, Math.atan(sunAt) * 180 / Math.PI);
      stale = true;
    },
    /** `p` from 0, over the pitch, to 1, before the palm. */
    render(p: number, time: number) {
      uniforms.uTime.value = time;
      if (stale) prepare();
      path.getPoint(p, camera.position);
      const lift = p * p * (3 - 2 * p), swing = Math.sin(Math.PI * Math.pow(p, .85));
      turn.set(-Math.PI / 2 + (Math.PI / 2 + level) * Math.pow(lift, .82), .20 * swing * p, -.24 * swing);
      camera.quaternion.setFromEuler(turn); camera.updateMatrixWorld();
      const near = .02, up = near * .5 / LENS, side = up * aspect;
      camera.projectionMatrix.makePerspective(-side, side, up, -up, near, 140);
      camera.projectionMatrix.elements[0] *= hand;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      inverse.extractRotation(camera.matrixWorld); uniforms.uTurn.value.copy(inverse).multiply(camera.projectionMatrixInverse);
      uniforms.uCam.value.copy(camera.position); uniforms.uClear.value = Math.min(1, p * 2);
      // as many corners in a leaflet as one can see from here
      const away = camera.position.distanceTo(middle);
      leaves.geometry = model.leaflets[weak || away > 3.4 ? 2 : away > 1.9 || !fine ? 1 : 0];
      // it comes up while the camera arrives
      const risen = Math.min(1, Math.max(0, (p - .5) / .5));
      uniforms.uSun.value.set(sunAt, -.062 + .064 * risen * risen * (3 - 2 * risen), 1);
      renderer.render(scene, camera);
    },
    stop() {
      for (const thing of [sand, trunk, leaves, above, survey]) { thing.geometry.dispose(); thing.material.dispose(); }
      for (const thing of [...model.leaflets, ...outlines, ...quarry.map(({ picture }) => picture)]) thing.dispose();
      table.dispose(); lie.dispose(); for (const { cast } of [bySun, bySky]) { cast.depthTexture?.dispose(); cast.dispose(); }
    },
  };
}
