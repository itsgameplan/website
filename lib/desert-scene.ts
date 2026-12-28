import { canDraw, keepPace, renderLevel, tuned } from "./render-quality";
import * as THREE from "three";
import { stand, type Stalk } from "./desert-models";
import { DAWN, DETAIL, LENS, pitchFrame, tilt } from "./pitch-frame";

/**
 * The desert of /operations, in one flight. It opens on marble stones in blue dunes at night, with three small gates of light on the horizon.
 * As the page scrolls the camera goes forward, through the wheat and past the stones, until it stands before those gates. Then it looks up, to a
 * sky full of stars (the constellation in it is not drawn here: components/sections/constellation.tsx), and down again on another part of the desert, at dawn, until
 * a football pitch lies straight below it (lib/pitch-frame.ts; its players: components/sections/sport-pitch.tsx). The last flight, from 3 to 4,
 * is lib/palm-scene.ts.
 *
 * Two paintings are cut into layers, and every layer grows at the pace of its distance: the near stone, the dune with the tree, the dunes with
 * the small stones, some more dunes, and the ground with the gates. Nothing is ever faded in or out: all of it is there from the first moment,
 * what is near hides what is far, and leaves the window by its edges. The sky is too far away to grow. The wheat is solid.
 * Everything is measured in the units of the paintings, 1672 by 941 each. In a painting y points down; in space it points up.
 */

const WIDE = 1672, TALL = 941, STONE = 680;
/** Where the camera stands at first: this far in front of the first painting, at this point of it. */
const EYE = { x: 900, y: 455, far: 1500 };
/** The foot of the tall gate in the first painting and in the second, and how many times larger the second one shows it. */
const FAR_GATE = { x: 950, y: 461 }, GATE = { x: 867, y: 640 }, LARGER = 11.1;
/** How far away everything is. */
const AWAY = { stone: 1600, dune: 2400, dunes: 2950, gates: 4800 };
/** More dunes on the way, between those and the gates: how far away each is, and which part of the second painting's sand it shows. */
const SWELLS = [[4540, 250], [4350, 1500], [4140, 700], [3910, 2250], [3670, 1100], [3430, 2900], [3190, 1700]];
/** Where the second painting has its horizon. */
const HORIZON = 545;
/** Which part of the second painting its texture of the gates holds: left, top, width, height. */
const CUT = [240, 30, 1140, 700];
/** How far the camera looks up at the end, in heights of the window. */
export const LOOK_UP = 1.3;

const PICTURE_V = "varying vec2 vP; uniform vec4 uWindow; void main(){ vP = uWindow.xy + vec2(position.x * .5 + .5, .5 - position.y * .5) * uWindow.zw; gl_Position = vec4(position.xy, 0., 1.); }";
const PICTURE_F = `
varying vec2 vP; uniform sampler2D uDunes, uDune, uStone, uNight, uGates; uniform vec2 uShift, uFoot; uniform float uBare, uFlown, uGrain;
uniform sampler2D uStars; uniform vec4 uWindow; uniform vec2 uFit; uniform float uUp, uStarry, uTime; // the sky above: how much of its picture fits the window, how far the camera has looked up
uniform vec4 uGrown; // how much larger the near stone, the dune with the tree, the dunes and the gates have become
uniform float uSky; // the size of a unit of the first painting in the second, at the end of the way
const vec2 SIZE = vec2(${WIDE}., ${TALL}.), FAR_GATE = vec2(${FAR_GATE.x}., ${FAR_GATE.y}.), GATE = vec2(${GATE.x}., ${GATE.y}.);
uniform sampler2D uDawn, uBeyond, uPitch; uniform vec4 uEye, uTilt; uniform vec2 uMid; uniform float uTurned; // the way down: see dawn()
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// a few stars that twinkle
float twinkle(vec2 p, float cell){
  vec2 i = floor(p / cell), at = vec2(hash(i + 3.1), hash(i + 7.7)) * .8 + .1;
  float s = hash(i + 13.3), t = .5 + .5 * sin(uTime * (.8 + 1.6 * s) + s * 40.);
  return step(.55, hash(i + 21.9)) * t * t * (1. - smoothstep(0., .8 + s * .9, length((p / cell - i - at) * cell)));
}
vec3 over(vec3 c, vec4 s, float a){ return c * (1. - s.a * a) + s.rgb * a; }
// sand without the light of the gates
vec3 cool(vec3 c, float k){ float l = dot(c, vec3(.35, .45, .2)); return mix(c, (1. - exp(-l * 6.)) * vec3(.065, .15, .34), k * smoothstep(.35, .8, c.r / (c.b + .03))); }
// one dune on the way: the front dune of the second painting, from its crest down
vec3 swell(vec3 c, vec2 from, float away, float at){
  float d = away - uFlown; if (d < 40.) return c;
  vec2 p = vec2(at, 522.) + (from + vec2(0., 16.)) * d * ${(LARGER / AWAY.gates).toFixed(6)};
  float x = abs(mod(p.x, 3344.) - 1672.), crest = 700. + 95. * pow(abs(x - 620.) / (x < 620. ? 620. : 1052.), 1.25);
  float a = smoothstep(crest - 5., crest + 7., p.y);
  if (a <= 0.) return c;
  vec3 sand = textureLod(uNight, vec2(x, min(p.y, 936.)) / SIZE, max(0., log2(d * .0035)) + 5. * smoothstep(850., 936., p.y)).rgb;
  sand = cool(sand, smoothstep(300., 1100., abs(p.x - at)));
  return mix(c, sand * mix(1., .55, smoothstep(860., 1500., p.y)), a);
}
vec3 heaven(vec2 t){ return texture2D(uStars, .5 + (t - .5) * uFit).rgb + vec3(.75, .85, 1.) * twinkle(t * uWindow.zw, 58.) * .9; }
// from the stars down to the pitch. uEye: how high the camera is, how far back, its lens, the shape of the window; uTilt: sine and cosine of
// its angle, how far the sky has risen, how far along the way it is; uMid: the ground it ends over
vec3 dawn(){
  vec2 t = (vP - uWindow.xy) / uWindow.zw; float x = (t.x - .5) * uEye.w, y = .5 - t.y;
  vec3 ray = vec3(x, uEye.z * uTilt.x + y * uTilt.y, uEye.z * uTilt.y - y * uTilt.x), haze = vec3(.93, .57, .33);
  vec3 seen = vec3(0.);
  if (ray.y >= 0.) {
    float high = ray.y / max(uTilt.y, .001);
    vec3 light = mix(mix(haze, vec3(.56, .31, .38), smoothstep(0., .17, high)), mix(vec3(.13, .18, .40), vec3(.02, .04, .13), smoothstep(.42, .85, high)), smoothstep(.10, .46, high));
    seen = heaven(t + vec2(0., uTilt.z)) * smoothstep(.12, .85, high) * uStarry + light * (1. - smoothstep(.45, .98, high));
  } else {
  float far = uEye.x / -ray.y; vec2 way = vec2(ray.x, ray.z) * far - vec2(0., uEye.y);
  vec2 g = uMid + (uTurned > .5 ? way.yx : vec2(way.x, -way.y)), gx = dFdx(g), gy = dFdy(g);
  // past the edge of the painting the desert goes on in equal pieces
  const vec2 ALL = vec2(${DAWN.wide}., ${DAWN.tall}.);
  vec2 b = (g + vec2(${DAWN.left}., ${DAWN.top}.)) / ALL; gx /= ALL; gy /= ALL;
  vec3 c = b.x > 0. && b.y > 0. && b.x < 1. && b.y < 1. ? textureGrad(uDawn, b, gx, gy).rgb : textureGrad(uBeyond, b * 2., gx * 2., gy * 2.).rgb;
  gx *= ALL; gy *= ALL;
  vec2 size = vec2(${DETAIL[2]}., ${DETAIL[3]}.), p = g - vec2(${DETAIL[0]}., ${DETAIL[1]}.), rim = min(p, size - p);
  float near = smoothstep(2., 16., min(rim.x, rim.y));
  if (near > 0.) c = mix(c, textureGrad(uPitch, p / size, gx / size, gy / size).rgb, near);
  // the light of the horizon lies over what is far away
  float air = 1. - exp(-max(0., far * length(ray) / uEye.x - 1.6) * .16);
  seen = mix(c, haze, air * (1. - smoothstep(.62, .95, uTilt.w)));
  }
  return seen;
}
void main(){
  if (uTilt.w > 0.) { gl_FragColor = vec4(dawn(), 1.); return; }

  // the sky the camera looks up to at the end, joined to the one over the gates
  vec2 t = (vP - uWindow.xy) / uWindow.zw + vec2(0., ${LOOK_UP} - uUp);
  float high = uStarry * (1. - smoothstep(.90, 1.28, t.y)); vec3 starry = vec3(0.);
  if (high > 0.) {
    starry = heaven(t);
    if (high >= 1.) { gl_FragColor = vec4(starry, 1.); return; }
  }
  vec2 from = vP - vec2(0., uUp * uWindow.w) - uFoot;

  // the sky keeps to the horizon, which rises a little as the gates come near
  vec2 p = vec2(GATE.x + from.x * uSky, ${HORIZON}. + (from.y + ${GATE.y - HORIZON}. * uGrown.w / ${LARGER}) * uSky);
  // above the painting its upper part goes on, back and forth
  if (p.y < 0.) p.y = 260. - abs(mod(-p.y, 520.) - 260.);
  vec3 c = textureLod(uNight, vec2(p.x, min(p.y, 505.)) / SIZE, 0.).rgb;

  // the ground with the gates; past the edges of the painting its sand runs on as its own reflection, out of their light
  p = GATE + from * ${LARGER} / uGrown.w;
  float ground = smoothstep(500., 535., p.y);
  if (ground > 0.) {
    vec3 sand = textureLod(uNight, vec2(p.x, min(p.y, 936.)) / SIZE, max(0., log2(uGrain)) + 5. * smoothstep(918., 941., p.y)).rgb;
    c = mix(c, cool(sand, smoothstep(-60., 60., abs(p.x - SIZE.x * .5) - SIZE.x * .5)) * mix(1., .6, smoothstep(930., 1300., p.y)), ground);
  }
  vec2 g = (p - vec2(${CUT[0]}., ${CUT[1]}.)) / vec2(${CUT[2]}., ${CUT[3]}.);
  if (all(greaterThan(g, vec2(0.))) && all(lessThan(g, vec2(1.)))) c = over(c, texture2D(uGates, g), 1.);

${SWELLS.map(([away, at]) => `  c = swell(c, from, ${away}., ${at}.);`).join("\n")}

  // the dunes with the small stones
  if (uGrown.z > 0.) c = over(c, texture2D(uDunes, clamp((FAR_GATE + from / uGrown.z) / SIZE, .001, .999)), 1.);
  // the dune with the tree
  if (uGrown.y > 0.) {
    p = FAR_GATE + from / uGrown.y;
    c = over(c, texture2D(uDune, clamp(p / SIZE, .001, .999)), step(0., p.y));
  }
  // the near stone; above the painting it goes on as its own reflection, sheared to follow its lean
  if (uGrown.x > 0.) {
    p = FAR_GATE + from / uGrown.x;
    vec2 d = (p - uShift - vec2(200., 900.)) / vec2(430., 210.);
    p -= uShift;
    if (p.y < 0.) p = vec2(p.x + p.y * .84, -p.y);
    if (uBare > .5 && p.x < ${STONE - 1}.) c = over(c, texture2D(uStone, vec2(abs(p.x) / ${STONE}., min(p.y / SIZE.y, .999))), 1.);
    // light that hangs in the air over the wheat
    c += vec3(1., .50, .13) * exp(-dot(d, d)) * mix(.08, .16, uBare) * (1. - smoothstep(1., 3., uGrown.x));
  }
  gl_FragColor = vec4(mix(c, starry, high), 1.);
}`;

/** The wheat in front: the same field on every visit. Places are given as they look in the window, and set back to their depth in space. */
function field(count: number, blades: number) {
  let seed = 9; const any = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const plant = (x: number, y: number, z: number, tall: number, leanX: number, leanZ: number): Stalk => {
    const k = (EYE.far - z) / EYE.far;
    return [EYE.x + (x - EYE.x) * k, -(EYE.y + (y - EYE.y) * k), z, tall * k, leanX, leanZ, any() * 6.283, any()];
  };
  const wheat: Stalk[] = [], grass: Stalk[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i + any()) / count, x = -130 + 930 * Math.pow(t, 1.12), edge = 1 - Math.max(0, x) / 900, z = 60 + 560 * any();
    wheat.push(plant(x, 1000 + z * .16, z, (330 + 250 * any()) * (.60 + .46 * edge), .30 + .42 * any(), (any() - .5) * .55));
  }
  for (let i = 0; i < blades; i++) {
    const t = (i + any()) / blades, x = -160 + 1080 * Math.pow(t, 1.1), edge = 1 - Math.max(0, x) / 1000, z = 20 + 620 * any();
    grass.push(plant(x, 985 + z * .16, z, (150 + 250 * any()) * (.55 + .5 * edge), .15 + .8 * any() - (any() < .2 ? .7 : 0), (any() - .5) * .9));
  }
  return { wheat, grass };
}

/** `progress` says how far along the flight the page stands, 0 to 1, from there to 2 how far it has looked up, and to 3 how far down again. `onWay` is told where the picture is, which follows a little behind. */
export function startDesert(canvas: HTMLCanvasElement, progress: () => number, onWay: (way: number) => void, onFail?: () => void) {
  if (!canDraw()) throw new Error("No graphics card to draw with");
  const level = renderLevel(), pace = keepPace(() => size(), onFail);
  const renderer = tuned(new THREE.WebGLRenderer({ canvas, antialias: level > 0, alpha: false, powerPreference: "high-performance" }));
  renderer.setClearColor(0x01040d);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the shaders write screen colours themselves
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const small = Math.min(window.innerWidth, window.innerHeight) < 600 || level === 0;

  const dunes = new THREE.Texture(), dune = new THREE.Texture(), rock = new THREE.Texture(), night = new THREE.Texture(), gates = new THREE.Texture(), stars = new THREE.Texture(), dawn = new THREE.Texture(), beyond = new THREE.Texture(), pitch = new THREE.Texture();
  const uTime = { value: 40 }, uWindow = { value: new THREE.Vector4() }, uShift = { value: new THREE.Vector2() }, uBare = { value: 1 }, uFloor = { value: 0 };
  const uFoot = { value: new THREE.Vector2() }, uSky = { value: 1 }, uFlown = { value: 0 }, uGrain = { value: 1 }, uFit = { value: new THREE.Vector2(1, 1) }, uUp = { value: 0 }, uStarry = { value: 0 }, uEye = { value: new THREE.Vector4() }, uTilt = { value: new THREE.Vector4() }, uMid = { value: new THREE.Vector2() }, uTurned = { value: 0 }, uGrown = { value: new THREE.Vector4() };
  const lamps = [new THREE.Vector3(), new THREE.Vector3()];

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: PICTURE_V, fragmentShader: PICTURE_F, depthTest: false, depthWrite: false,
    uniforms: { uDunes: { value: dunes }, uDune: { value: dune }, uStone: { value: rock }, uNight: { value: night }, uGates: { value: gates }, uWindow, uShift, uBare, uFoot, uSky, uFlown, uGrain, uGrown, uStars: { value: stars }, uFit, uUp, uStarry, uTime, uDawn: { value: dawn }, uBeyond: { value: beyond }, uPitch: { value: pitch }, uEye, uTilt, uMid, uTurned },
  }));
  picture.frustumCulled = false; picture.renderOrder = -1;
  const crop = field(small ? 44 : 92, small ? 200 : 520), plants = new THREE.Group();
  const lit = { uTime, uFloor, uLamp: { value: lamps }, uReach: { value: new THREE.Vector2(300, 7.2) } };
  plants.add(stand("blade", crop.grass, lit), stand("wheat", crop.wheat, lit));
  scene.add(picture, plants);

  let gone = false, frame = 0, seen = true, started = false, last = 0, at = -1, drawn = -1, starry = false, tallGround = 1, stirred = 0, palm: Awaited<ReturnType<typeof import("./palm-scene").startPalm>> | undefined;
  const view = { x: 0, y: 0, w: 1, h: 1 }, end = { x: 0, y: 0, w: 1, h: 1 };

  const size = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    renderer.setPixelRatio(pace.ratio(w, h));
    renderer.setSize(w, h, false);
    // wide windows show the whole painting; the narrower the window, the more sky stands above the stones by the tree
    const narrow = Math.min(1, Math.max(0, (1.3 - w / h) / .75));
    const scale = Math.max(w / (WIDE - 50), (h * (1 - .42 * narrow)) / (TALL - 75));
    // there the camera also looks further left, so that the gates on the horizon stand well inside the window
    const left = 370 * narrow;
    const wide = w / scale, tall = h / scale, spare = TALL - 15 - tall;
    view.w = wide; view.h = tall;
    view.x = Math.min(WIDE - 25 - wide, Math.max(25, 25 + (WIDE - 50 - wide) * .5 * (1 - narrow) + (1230 - wide / 2) * narrow) - left);
    // the desert stands a little lower than painted, which leaves sky for the title; the near stone keeps to the bottom of the window
    view.y = Math.min(spare, -72 + 50 * Math.min(1, Math.max(0, 5 - tall / 173)));
    // the near stone and its wheat step to the left, to leave the middle to the title
    const aside = 235 * narrow - 85 * (1 - narrow), shift = aside - left, lift = view.y - spare;
    // the window on the second painting, where the flight ends: all three gates, or the tall one alone on upright windows
    const a = w / h;
    end.w = a < .7 ? 1326 * a : Math.max(960 * a, 1180); end.h = end.w / a;
    end.x = (a < .7 ? GATE.x : WIDE / 2) - end.w / 2; end.y = a < .9 ? GATE.y - .70 * end.h : 910 - end.h;
    uFit.value.set(Math.min(1, a / (WIDE / TALL)), Math.min(1, WIDE / TALL / a));
    const ground = pitchFrame(w, h, getComputedStyle(canvas).direction === "rtl");
    uMid.value.set(ground.x, ground.y); uTurned.value = ground.turned ? 1 : 0; tallGround = ground.unit * h;
    palm?.fit(w, h, ground, getComputedStyle(canvas).direction === "rtl");
    drawn = -1;
    uWindow.value.set(view.x, view.y, wide, tall); uShift.value.set(shift, lift);
    // upright windows have no room for the near stone: the wheat stands alone there
    uBare.value = narrow < .62 ? 1 : 0;
    plants.position.set(aside * (aside > 0 ? 1.25 : 1), -lift, 0); // the wheat stays with the ground, which leaves more of it in the window
    uFloor.value = -960 - lift;
    lamps[0].set(70 + shift, -850 - lift, 230); lamps[1].set(430 + shift, -960 - lift, 330);
  };

  const draw = (now: number) => {
    const dt = Math.min(.05, Math.max(0, (now - last) / 1000)); last = now;
    uTime.value += dt;
    const to = Math.min(palm ? 4 : 3, progress());
    if (at < 0) at = to;
    at += (to - at) * (1 - Math.exp(-dt * (touch ? 10 : 18)));
    if (Math.abs(to - at) < .0002) at = to;
    // before the gates and over the pitch nothing moves any more, and nothing needs to be drawn again; by the palm only
    // the tips of the leaflets do, thirty times in a second, and not on phones
    if (at === drawn && (at === 1 || at === 3 || (at === 4 && (touch || level === 0 || now - stirred < 32)))) return;
    drawn = at; onWay(at);
    if (at > 3 && palm) { stirred = now; palm.render(at - 3, touch || level === 0 ? 0 : uTime.value); return; }
    const way = Math.min(1, at); uUp.value = LOOK_UP * (Math.min(2, at) - way);
    const down = Math.max(0, at - 2), { angle, risen } = tilt(down);
    uTilt.value.set(Math.sin(angle), Math.cos(angle), risen, down);
    // it comes from a little way off, and from lower down
    uEye.value.set(LENS * tallGround * (.5 + .5 * down), LENS * tallGround * 1.15 * Math.pow(1 - down, 1.3), LENS, canvas.clientWidth / canvas.clientHeight);
    if (starry) uStarry.value = Math.min(1, uStarry.value + dt * 2);
    // the gates grow by the same share at every step, and everything nearer has to fit that
    const most = LARGER * view.w / end.w, grown = Math.pow(most, way), flown = AWAY.gates * (1 - 1 / grown);
    const larger = (away: number) => flown < away * .97 ? away / (away - flown) : 0;
    uGrown.value.set(larger(AWAY.stone), larger(AWAY.dune), larger(AWAY.dunes), grown);
    // how many points of the second painting fall on one of the screen: the finer copy to read when it is small
    uGrain.value = Math.max(1, (LARGER / grown) * (view.w / renderer.domElement.width) * (2200 / WIDE));
    uFlown.value = flown; uSky.value = end.w / view.w;
    // the head turns on the way, so that the foot of the tall gate ends where the second picture has it
    const turn = way * way * (3 - 2 * way);
    const footX = FAR_GATE.x + (view.x + (GATE.x - end.x) / end.w * view.w - FAR_GATE.x) * turn, footY = FAR_GATE.y + (view.y + (GATE.y - end.y) / end.h * view.h - FAR_GATE.y) * turn;
    uFoot.value.set(footX, footY);
    // the wheat is passed on the way, stalk by stalk
    const { x, y, far: z } = EYE, n = 30, k = n / z, left = view.x - (footX - FAR_GATE.x) - x, top = y - view.y + (footY - FAR_GATE.y);
    plants.visible = flown < z + 100;
    camera.position.set(x, -y, z - flown);
    camera.projectionMatrix.makePerspective(left * k, (left + view.w) * k, top * k, (top - view.h) * k, n, 4000);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    renderer.render(scene, camera);
  };
  const loop = (now: number) => { frame = 0; if (gone || !started) return; if (pace.frame(now)) draw(now); if (seen) frame = requestAnimationFrame(loop); };
  const wake = () => { if (!frame && !gone) { last = performance.now(); frame = requestAnimationFrame(loop); } };

  const watch = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; if (seen) wake(); });
  const fit = new ResizeObserver(() => { size(); wake(); });
  watch.observe(canvas); fit.observe(canvas); size();

  const load = async (texture: THREE.Texture, name: string) => {
    const answer = await fetch(`/services/operations-${name}.webp`);
    if (!answer.ok) throw new Error(`${name} did not load.`);
    // unpacked in the background, in the form the graphics card takes it, so that handing it over does not halt the page
    texture.image = await createImageBitmap(await answer.blob(), { premultiplyAlpha: texture.premultiplyAlpha ? "premultiply" : "none", colorSpaceConversion: "none" });
    bitmaps.push(texture.image as ImageBitmap);
    texture.colorSpace = THREE.NoColorSpace; texture.flipY = false; texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter; texture.needsUpdate = true;
  };
  const bitmaps: ImageBitmap[] = [];
  for (const cut of [rock, dunes, dune, gates]) cut.premultiplyAlpha = true;
  beyond.wrapS = beyond.wrapT = THREE.RepeatWrapping;
  dawn.anisotropy = beyond.anisotropy = pitch.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  stars.wrapS = stars.wrapT = night.wrapS = night.wrapT = THREE.MirroredRepeatWrapping;

  return {
    ready: Promise.all([load(dunes, "desert"), load(dune, "dune"), load(rock, "stone"), load(night, "night"), load(gates, "gates"), renderer.compileAsync(scene, camera)]),
    begin() {
      if (started) return;
      started = true; draw(performance.now()); wake();
      // the sky above can come after the beginning; without it the night over the gates goes on
      // One after the other, with a rest between, so that the wheat does not halt
      const rest = () => new Promise((done) => setTimeout(done, 120));
      (async () => {
        for (const [texture, name] of [[stars, "sky"], [dawn, "dawn"], [beyond, "dunes"], [pitch, "pitch"]] as const) {
          await load(texture, name).catch(() => {});
          if (gone) return;
          if (texture.image) renderer.initTexture(texture);
          if (texture === stars) starry = !!texture.image;
          drawn = -1;
          await rest();
        }
        // the last scene, before anyone gets there
        const { startPalm } = await import("./palm-scene");
        if (gone) return;
        const last = startPalm(renderer, { dawn, beyond, pitch }, !touch && level === 2, load), w = canvas.clientWidth, h = canvas.clientHeight, rtl = getComputedStyle(canvas).direction === "rtl";
        last.fit(w, h, pitchFrame(w, h, rtl), rtl);
        await last.ready(rest, () => gone);
        if (gone) { last.stop(); return; }
        palm = last; size();
      })();
    },
    stop() {
      gone = true; cancelAnimationFrame(frame); palm?.stop(); watch.disconnect(); fit.disconnect();
      scene.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      for (const texture of [dunes, dune, rock, night, gates, stars, dawn, beyond, pitch]) texture.dispose();
      for (const bitmap of bitmaps) bitmap.close();
      renderer.dispose();
    },
  };
}
