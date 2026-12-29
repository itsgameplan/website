import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PLINTH } from "@/lib/glass-stage";

export type GlassShape = "queen" | "chip" | "rings";

/** How each material looks in the white room. `n` is the surface, `eye` the way to the camera, `r` what it mirrors. */
const PAINT = {
  // satin black: broad soft lights left, right and above, and the white room in its edges
  black: `
    float edge = pow(1.0 - max(dot(n, eye), 0.0), 3.5);
    float left = exp(-pow((r.x + 0.62) / 0.24, 2.0)) * smoothstep(-0.75, 0.25, r.y), right = exp(-pow((r.x - 0.74) / 0.17, 2.0)) * smoothstep(-0.6, 0.3, r.y);
    float above = smoothstep(0.35, 1.0, r.y);
    float grain = fract(sin(dot(floor(vAt.xy * 620.0) + floor(vAt.z * 620.0) * 7.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    float light = 0.012 + 0.17 * left + 0.1 * right + 0.06 * above + 0.17 * edge;
    vec3 col = vec3(1.0, 0.985, 0.965) * pow(light * (1.0 + 0.1 * grain), 0.8);
    vec2 off = vCore * vec2(1.0, 0.62);                              // the chip's glow on the squares around it
    float glow = warm * exp(-dot(off, off) / 0.0125) + 0.16 * warm * exp(-dot(off, off) / 0.04);
    col += vec3(1.0, 0.56, 0.13) * glow * (0.62 + 0.38 * abs(vUp));
    gl_FragColor = vec4(min(col, 1.0), reveal);`,
  // polished gold: the floor below, a dark line where it meets the walls, windows above
  gold: `
    float low = smoothstep(-0.02, -0.5, r.y), line = exp(-pow((r.y + 0.06 + 0.12 * r.x * r.x) / 0.2, 2.0)), edge = pow(1.0 - abs(dot(n, eye)), 3.0);
    vec3 col = mix(vec3(0.7, 0.42, 0.08), vec3(0.94, 0.66, 0.2), max(low, smoothstep(0.1, 0.8, r.y)));
    col = mix(col, vec3(0.27, 0.14, 0.015), 0.85 * line * (1.0 - edge));
    col = mix(col, vec3(1.0, 0.94, 0.74), max(0.9 * exp(-pow((r.x + 0.42) / 0.16, 2.0) - pow((r.y - 0.55) / 0.2, 2.0)), edge * 0.35));
    gl_FragColor = vec4(mix(col, vec3(1.0, 0.86, 0.42), lit), reveal);`,
  stone: `
    float side = 0.955 - 0.14 * pow(abs(n.x), 2.2) + 0.02 * n.x;
    float top = 0.985 - 0.34 * smoothstep(1.45, 0.7, length(vAt.xz) / foot);
    gl_FragColor = vec4(vec3(mix(side, top, smoothstep(0.4, 0.9, abs(vUp)))), reveal);`,
};
type Paint = keyof typeof PAINT;
/** lit: shines by itself; foot: how wide the object on a plinth stands; warm: how much of the chip's glow falls here, and from where. */
type Look = { lit?: number; foot?: number; warm?: number; core?: number };

/** What the services are made of. `reveal` is shared, so that a whole object fades as one. */
export function gallery() {
  const reveal = { value: 1 };
  const made: THREE.ShaderMaterial[] = [];
  const material = (paint: Paint, { lit = 0, foot = .2, warm = 0, core = 0 }: Look = {}) => {
    const m = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: { reveal, lit: { value: lit }, foot: { value: foot }, warm: { value: warm }, core: { value: new THREE.Vector3(0, 0, core) } },
      vertexShader: `
        uniform vec3 core;
        varying vec3 vNormal, vEye, vAt;
        varying vec2 vCore;
        varying float vUp;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalMatrix * normal; vEye = -view.xyz; vAt = position; vUp = normal.y;
          vCore = (view.xy - (modelViewMatrix * vec4(core, 1.0)).xy) / length(modelViewMatrix[0].xyz);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform float reveal, lit, foot, warm;
        varying vec3 vNormal, vEye, vAt;
        varying vec2 vCore;
        varying float vUp;
        void main() { vec3 eye = normalize(vEye), n = normalize(vNormal), r = reflect(-eye, n); ${PAINT[paint]} }`,
    });
    made.push(m);
    return m;
  };
  return {
    reveal, black: material("black"), gold: material("gold"), core: material("gold", { lit: .8 }),
    lit: (core: number, warm: number) => material("black", { core, warm }), stone: (foot: number) => material("stone", { foot }),
    dispose: () => made.forEach((m) => m.dispose()),
  };
}
export type Gallery = ReturnType<typeof gallery>;

/** The white plinth with a gold foot that a service stands on. */
export function plinth(shape: GlassShape, stuff: Gallery) {
  const group = new THREE.Group(), r = PLINTH.wide / 2, top = -PLINTH.top, foot = -PLINTH.foot;
  const line = [[0, top], [r - .008, top], [r - .002, top - .003], [r, top - .01], [r, foot + .014]].map(([x, y]) => new THREE.Vector2(x, y));
  const stone = new THREE.Mesh(toCreasedNormals(new THREE.LatheGeometry(line.reverse(), 128), .6), stuff.stone(shape === "queen" ? .24 : .17));
  const trim = new THREE.Mesh(new THREE.CylinderGeometry(r + .001, r - .006, .014, 128, 1).translate(0, foot + .007, 0), stuff.gold);
  group.add(stone, trim);
  return group;
}

/** The object in satin black with gold inlays, and what turns it: `turn` takes the seconds it has been turning. */
export function glassSculpture(shape: GlassShape, stuff: Gallery) {
  const { black, gold, core } = stuff;
  const model = new THREE.Group();
  let turn = (_t: number) => { void _t; };
  function mesh(geometry: THREE.BufferGeometry, material: THREE.Material = black, into: THREE.Object3D = model) {
    const part = new THREE.Mesh(geometry, material);
    into.add(part);
    return part;
  }
  /** A square with round corners, `half` wide each way. */
  function square<T extends THREE.Path>(path: T, half: number, round: number) {
    const k = half - round;
    path.moveTo(-k, -half); path.lineTo(k, -half); path.absarc(k, -k, round, -Math.PI / 2, 0, false);
    path.lineTo(half, k); path.absarc(k, k, round, 0, Math.PI / 2, false);
    path.lineTo(-k, half); path.absarc(-k, k, round, Math.PI / 2, Math.PI, false);
    path.lineTo(-half, -k); path.absarc(-k, -k, round, Math.PI, Math.PI * 1.5, false);
    return path;
  }

  if (shape === "rings") {
    // each ring turns about an axis of its own around the gold, like the shells of a Dyson sphere
    const shells = [
      { radius: .396, tube: .044, axis: new THREE.Vector3(.16, 1, 0), pace: .2, from: .3 },
      { radius: .284, tube: .038, axis: new THREE.Vector3(1, .3, .1), pace: -.27, from: -.35 },
      { radius: .172, tube: .032, axis: new THREE.Vector3(-.55, 1, .2), pace: .38, from: -1.15 },
    ].map(({ radius, tube, axis, pace, from }) => {
      const ring = new THREE.Group();
      model.add(ring);
      mesh(new THREE.TorusGeometry(radius, tube, 40, 200), black, ring);
      for (const side of [-1, 1]) mesh(new THREE.TorusGeometry(radius, .0052, 10, 200), gold, ring).position.z = side * (tube - .0016);
      return { ring, axis: axis.normalize(), pace, from };
    });
    mesh(new THREE.SphereGeometry(.078, 64, 40), gold);
    turn = (t) => shells.forEach(({ ring, axis, pace, from }) => ring.quaternion.setFromAxisAngle(axis, from + t * pace));
  } else if (shape === "chip") {
    const THICK = .02, TOP = THICK + .008; // half the thickness, and where the face is
    // neighbours turn against each other, the middle one with its circuit
    const layers = [-.26, 0, .26].map((y) => {
      const layer = new THREE.Group();
      layer.position.y = y;
      model.add(layer);
      const plate = new THREE.ExtrudeGeometry(square(new THREE.Shape(), .3, .012), { depth: THICK * 2, bevelEnabled: true, bevelSize: .008, bevelThickness: .008, bevelSegments: 4, curveSegments: 10 });
      mesh(toCreasedNormals(plate.translate(0, 0, -THICK), .58), y < 0 ? stuff.lit(TOP + .06, .42) : stuff.lit(TOP + .02 - y, y ? .72 : .5), layer).rotation.x = -Math.PI / 2;
      const frame = square(new THREE.Shape(), .283, .01);
      frame.holes.push(square(new THREE.Path(), .2785, .008));
      mesh(new THREE.ExtrudeGeometry(frame, { depth: .0015, bevelEnabled: false, curveSegments: 8 }).rotateX(-Math.PI / 2), gold, layer).position.y = TOP;
      return layer;
    });
    const board = layers[1];
    mesh(new THREE.BoxGeometry(.115, .024, .115), core, board).position.y = TOP + .012;
    // Route one bank of pins in the plane of the board, then repeat on all four sides.
    const traces: THREE.Shape[] = [];
    const halfWidth = .0029;
    for (let pin = -3; pin <= 3; pin++) {
      const start = pin * .018;
      const end = pin * .05;
      const bend = .132 - Math.abs(pin) * .016;
      const exit = bend + Math.abs(end - start); // equal run and rise for a 45° turn
      const tip = .24 - Math.abs(pin) * .012;
      const trace = new THREE.Shape();
      trace.moveTo(start - halfWidth, .057);
      // Miter the corners to keep the diagonal the same width as the straight runs.
      const miter = halfWidth * Math.sign(pin) * (Math.SQRT2 - 1);
      if (pin !== 0) {
        trace.lineTo(start - halfWidth, bend + miter);
        trace.lineTo(end - halfWidth, exit + miter);
      }
      trace.lineTo(end - halfWidth, tip);
      trace.lineTo(end + halfWidth, tip);
      if (pin !== 0) {
        trace.lineTo(end + halfWidth, exit - miter);
        trace.lineTo(start + halfWidth, bend - miter);
      }
      trace.lineTo(start + halfWidth, .057);
      trace.closePath();
      const pad = new THREE.Shape();
      pad.absarc(end, tip, .0068, 0, Math.PI * 2, false);
      traces.push(trace, pad);
    }
    const bank = new THREE.ExtrudeGeometry(traces, { depth: .004, bevelEnabled: false, curveSegments: 10 });
    bank.rotateX(-Math.PI / 2);
    for (let side = 0; side < 4; side++) {
      const circuit = mesh(bank, gold, board);
      circuit.rotation.y = side * Math.PI / 2;
      circuit.position.y = TOP;
    }
    model.rotation.x = .43;
    turn = (t) => layers.forEach((layer, i) => { layer.rotation.y = .72 + (i === 1 ? -1 : 1) * t * .24; });
  } else {
    // Turn the stepped foot, tapered stem and double collar as one continuous piece.
    const profile = new THREE.Path();
    profile.moveTo(0, -.47);
    profile.lineTo(.2, -.47);
    profile.bezierCurveTo(.238, -.468, .238, -.416, .212, -.412);
    profile.lineTo(.205, -.402);
    profile.bezierCurveTo(.246, -.39, .22, -.335, .172, -.322);
    profile.quadraticCurveTo(.14, -.314, .134, -.296);
    profile.bezierCurveTo(.163, -.29, .154, -.262, .126, -.262);
    profile.bezierCurveTo(.1, -.225, .068, .021, .082, .083);
    profile.quadraticCurveTo(.088, .106, .13, .114);
    profile.bezierCurveTo(.168, .121, .154, .15, .106, .149);
    profile.lineTo(.1, .16);
    profile.lineTo(.1, .184);
    profile.quadraticCurveTo(.088, .205, .1, .232);
    profile.lineTo(0, .238);
    const body = new THREE.LatheGeometry(profile.getPoints(18), 192), at = body.getAttribute("position");
    // shallow flutes up the stem, running out at both ends
    const FLUTES = 16;
    for (let i = 0; i < at.count; i++) {
      const y = at.getY(i), run = THREE.MathUtils.smoothstep(y, -.25, -.17) * (1 - THREE.MathUtils.smoothstep(y, .0, .075));
      if (!run) continue;
      const cut = 1 - .085 * run * Math.pow(Math.abs(Math.cos(Math.atan2(at.getX(i), at.getZ(i)) * FLUTES / 2)), 5);
      at.setXYZ(i, at.getX(i) * cut, y, at.getZ(i) * cut);
    }
    body.computeVertexNormals();
    mesh(body);

    // the crown: leaves that open outwards, each with a gold bead at its tip
    const LEAVES = 9, LONG = .096, LEAN = .43;
    const leaf = new THREE.SphereGeometry(1, 40, 32), leafAt = leaf.getAttribute("position");
    for (let i = 0; i < leafAt.count; i++) {
      const y = leafAt.getY(i), slim = y > 0 ? 1 - .5 * y * y : 1 - .12 * y * y, bow = .012 * y * y;
      leafAt.setXYZ(i, leafAt.getX(i) * .047 * slim, y * LONG, leafAt.getZ(i) * .019 + bow);
    }
    leaf.computeVertexNormals();
    for (let i = 0; i < LEAVES; i++) {
      const stand = new THREE.Group();
      stand.rotation.y = i * 2 * Math.PI / LEAVES;
      model.add(stand);
      const lean = new THREE.Group();
      lean.position.set(0, .218, .082);
      lean.rotation.x = LEAN;
      stand.add(lean);
      mesh(leaf, black, lean).position.y = LONG * .86;
      mesh(new THREE.SphereGeometry(.0165, 28, 18), gold, lean).position.set(0, LONG * 1.86 + .009, .012);
    }
    const dome = mesh(new THREE.SphereGeometry(.092, 64, 40));
    dome.position.y = .29;
    dome.scale.y = 1.12;
    mesh(new THREE.CylinderGeometry(.021, .03, .02, 40)).position.y = .394;
    mesh(new THREE.SphereGeometry(.041, 48, 30), gold).position.y = .434;
    for (const [radius, height, thick] of [[.208, -.407, .0075], [.1, .172, .0125], [.143, .134, .0045]]) {
      const trim = mesh(new THREE.TorusGeometry(radius, thick, 16, 128), gold);
      trim.rotation.x = Math.PI / 2;
      trim.position.y = height;
    }
    turn = (t) => { model.rotation.y = .14 + t * .26; };
  }
  turn(0);
  return { model, turn };
}
