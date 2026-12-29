import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { SectorShape } from "./sector-model";

/**
 * The eight objects in the middle of the black hole on the home page ("We work across sectors"): black grained leather and satin black
 * paint, edged and fitted with brushed gold, lit by the warm ring around them. Each is about one unit high, its middle at 0.
 */
type P3 = [number, number, number];
type P2 = [number, number];
const { PI } = Math;

/** Heights of leather grain, 0 to 1: rounded cells with creases between them. Repeats seamlessly. */
function leatherGrain() {
  const SIZE = 384, CELLS = 26, data = new Uint8Array(SIZE * SIZE * 4), spots: P2[] = [];
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < CELLS * CELLS; i++) spots.push([.12 + random() * .76, .12 + random() * .76]);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const u = x / SIZE * CELLS, v = y / SIZE * CELLS, cx = Math.floor(u), cy = Math.floor(v);
    let first = 9, second = 9;
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
      const s = spots[(cy + j + CELLS) % CELLS * CELLS + (cx + i + CELLS) % CELLS];
      const d = Math.hypot(cx + i + s[0] - u, cy + j + s[1] - v);
      if (d < first) { second = first; first = d; } else if (d < second) second = d;
    }
    const crease = Math.min(1, (second - first) / .34);
    data.fill(Math.round(255 * (crease * (2 - crease) * .86 + .14 * random())), (y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4);
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.anisotropy = 4; texture.needsUpdate = true;
  return texture;
}

/**
 * Gives a material a fine relief that is the same size on every part, whatever its shape: `scale` is how often the grain repeats per
 * unit in each direction, `depth` how deep it is. `edge` is how strongly the orange ring glows along the outline of the part, `swell` how much flat faces take the light as if
 * they were slightly rounded, as real sheets of leather and metal are.
 */
function grained<T extends THREE.MeshStandardMaterial>(material: T, grain: THREE.Texture, scale: P3, depth: number, edge: number, swell: number) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uGrain: { value: grain }, uGrainScale: { value: new THREE.Vector3(...scale) }, uGrainDepth: { value: depth }, uEdge: { value: edge }, uSwell: { value: swell } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPart; varying vec3 vPartNormal; varying vec3 vSwell;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPart = position; vPartNormal = normal; vSwell = normalMatrix * position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vPart; varying vec3 vPartNormal; varying vec3 vSwell;
        uniform sampler2D uGrain; uniform vec3 uGrainScale; uniform float uGrainDepth, uEdge, uSwell;
        float relief(vec3 p, vec3 w) { return texture2D(uGrain, p.zy).r * w.x + texture2D(uGrain, p.xz).r * w.y + texture2D(uGrain, p.xy).r * w.z; }`)
      .replace("#include <normal_fragment_maps>", `
        normal = normalize(normal + (vSwell - normal * dot(vSwell, normal)) * uSwell);
        vec3 smoothNormal = normal;
        {
          vec3 w = pow(abs(normalize(vPartNormal)), vec3(6.)); w /= w.x + w.y + w.z;
          vec3 p = vPart * uGrainScale, px = dFdx(p), py = dFdy(p);
          float h = relief(p, w);
          vec2 slope = vec2(relief(p + px, w) - h, relief(p + py, w) - h) * uGrainDepth;
          slope *= smoothstep(1.2, 4.5, 1. / (26. * max(length(px), length(py)))); // cells smaller than a few dots would only flicker
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          float unit = length(sx) + length(sy);
          sx /= unit; sy /= unit;
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1) * faceDirection;
          normal = normalize(abs(det) * normal - sign(det) * (slope.x * r1 + slope.y * r2));
        }`)
      .replace("#include <opaque_fragment>", `
        {
          float rim = pow(1. - abs(dot(smoothNormal, normalize(vViewPosition))), 3.2);
          outgoingLight += vec3(1., .36, .07) * uEdge * rim * smoothstep(-.5, .9, smoothNormal.y + .55 * abs(smoothNormal.x));
        }
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => "grained";
  return material;
}

/** What the metal reflects: a dark room with a few warm lamps, and the glowing ring behind the visitor. */
function studio(renderer: THREE.WebGLRenderer) {
  const room = new THREE.Scene(), trash: { dispose: () => void }[] = [];
  const lamp = (geometry: THREE.BufferGeometry, color: number, power: number, at: P3) => {
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...at); mesh.lookAt(0, 0, 0);
    room.add(mesh); trash.push(geometry, material);
  };
  lamp(new THREE.SphereGeometry(20, 24, 16), 0x2a1a0c, .16, [0, 0, .01]);
  lamp(new THREE.PlaneGeometry(2.2, 9), 0xfff0dc, 10, [-7, 2, 3.5]);
  lamp(new THREE.PlaneGeometry(1.4, 8), 0xffe9cc, 9, [7.5, 1, 1.5]);
  lamp(new THREE.PlaneGeometry(7, 1.6), 0xffedd2, 8, [0, 8, 2.5]);
  lamp(new THREE.PlaneGeometry(6, 2), 0xffb870, 3, [1, -6, 5]);
  for (const x of [-9, 9]) lamp(new THREE.PlaneGeometry(4.5, 3.6), 0xffd49a, 5.5, [x, -.6, -7]); // these are what the gold sides show
  lamp(new THREE.TorusGeometry(5.4, .32, 12, 64), 0xffb060, 3.5, [0, 0, 9]);
  const maker = new THREE.PMREMGenerator(renderer), light = maker.fromScene(room, .015);
  maker.dispose(); trash.forEach((x) => x.dispose());
  return light;
}

/** With `shadows`, only one object can be lit at a time: the one the lamps are aimed at. */
export function createSectorObjects(renderer: THREE.WebGLRenderer, shadows: boolean) {
  const grain = leatherGrain(), light = studio(renderer);
  const paint = (options: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial({ envMap: light.texture, ...options });
  const leather = grained(paint({ color: 0x040404, roughness: .42, envMapIntensity: .3, specularIntensity: .8 }), grain, [2.3, 2.3, 2.3], .4, .5, .8);
  /** Satin black paint, powder-coated. */
  const satin = grained(paint({ color: 0x040404, roughness: .36, envMapIntensity: .42, clearcoat: .3, clearcoatRoughness: .3 }), grain, [9, 9, 9], .07, .6, .6);
  /** Polished black: lacquer, glass. */
  const gloss = grained(paint({ color: 0x040404, roughness: .16, envMapIntensity: .4, clearcoat: .8, clearcoatRoughness: .08 }), grain, [9, 9, 9], 0, .6, 0);
  const gold = grained(paint({ color: 0xe6ad5c, roughness: .3, metalness: 1, envMapIntensity: .85 }), grain, [.4, 11, .4], .035, .1, .9);
  const dull = grained(paint({ color: 0xb07f3c, roughness: .42, metalness: 1, envMapIntensity: .7 }), grain, [.4, 11, .4], .05, .05, .7);
  const thread = new THREE.MeshStandardMaterial({ color: 0x4a3018, roughness: .8, envMap: light.texture, envMapIntensity: .5 });
  const materials = [leather, satin, gloss, gold, dull, thread];

  // the lamps: one in front that brings out the grain, and the ring's orange light from behind on both sides
  const lights = new THREE.Group();
  for (const [color, power, at] of [[0xfff6ec, 1.7, [-.45, .8, 1]], [0xffeedd, .8, [.12, -.28, 1]], [0xff8a35, 1.5, [-1, .55, -.8]], [0xff9a45, 1.5, [1, .7, -.75]]] as [number, number, P3][]) {
    const lamp = new THREE.DirectionalLight(color, power);
    lamp.position.set(...at).multiplyScalar(2);
    lights.add(lamp, lamp.target);
  }
  const main = lights.children[0] as THREE.DirectionalLight, eye = main.shadow.camera;
  main.castShadow = shadows;
  main.shadow.mapSize.set(1024, 1024);
  main.shadow.radius = 3;
  main.shadow.bias = -.0006;
  /** Moves the lamps to an object of this size, at this place. */
  const aim = (x: number, y: number, size: number) => {
    lights.position.set(x, y, 0); lights.scale.setScalar(size);
    Object.assign(eye, { left: -.8 * size, right: .8 * size, top: .8 * size, bottom: -.8 * size, near: size, far: 4.5 * size });
    eye.updateProjectionMatrix();
    main.shadow.normalBias = .006 * size;
  };
  aim(0, 0, 1);

  function build(shape: SectorShape) {
    const model = new THREE.Group();
    let into: THREE.Object3D = model;
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], at: P3 = [0, 0, 0], turn: P3 = [0, 0, 0]) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(...at); mesh.rotation.set(...turn);
      mesh.castShadow = mesh.receiveShadow = true;
      into.add(mesh);
      return mesh;
    };
    const box = (at: P3, size: P3, material: THREE.Material = satin, r = .012, turn?: P3) => add(new RoundedBoxGeometry(...size, 3, Math.min(r, ...size.map((v) => v / 2.01))), material, at, turn);
    const ball = (at: P3, r: number, material: THREE.Material = gold) => add(new THREE.SphereGeometry(r, 28, 18), material, at);
    /** Turned on a lathe: [radius, height] from the bottom up. */
    const turned = (profile: P2[], material: THREE.Material, at?: P3, turn?: P3) => add(toCreasedNormals(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), Math.max(...profile.map((p) => p[0])) < .07 ? 28 : 72), .5), material, at, turn);
    /** A disc with softened edges, standing on y unless turned. */
    const disc = (at: P3, r: number, h: number, material: THREE.Material = gold, turn?: P3, soft = Math.min(.012, h * .3)) =>
      turned([[0, -h / 2], [r - soft, -h / 2], [r - soft * .3, -h / 2 + soft * .3], [r, -h / 2 + soft], [r, h / 2 - soft], [r - soft * .3, h / 2 - soft * .3], [r - soft, h / 2], [0, h / 2]], material, at, turn);
    const FRONT: P3 = [PI / 2, 0, 0]; // a disc facing the visitor
    const tube = (points: P3[], r: number, material: THREE.Material, closed = false, tension = .5) =>
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, "catmullrom", tension), Math.max(24, points.length * 9), r, 14, closed), material);
    const rod = (a: P3, b: P3, r: number, material: THREE.Material = gold) => {
      const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), mesh = disc([0, 0, 0], r, from.distanceTo(to), material);
      mesh.position.copy(from).lerp(to, .5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize());
      return mesh;
    };
    /** An outline with rounded corners. */
    const outline = (points: P2[], r: number) => {
      const path = new THREE.Shape(), n = points.length;
      points.forEach((p, i) => {
        const a = points[(i + n - 1) % n], b = points[(i + 1) % n];
        const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), ra = Math.min(r, la / 2.05) / la, rb = Math.min(r, lb / 2.05) / lb;
        path[i ? "lineTo" : "moveTo"](p[0] + (a[0] - p[0]) * ra, p[1] + (a[1] - p[1]) * ra);
        path.quadraticCurveTo(p[0], p[1], p[0] + (b[0] - p[0]) * rb, p[1] + (b[1] - p[1]) * rb);
      });
      path.closePath();
      return path;
    };
    /** Two circles joined by straight sides, for the links of an arm. */
    const link = (a: P2, ra: number, b: P2, rb: number) => {
      const away = Math.atan2(b[1] - a[1], b[0] - a[0]), lean = Math.acos((ra - rb) / Math.hypot(b[0] - a[0], b[1] - a[1])), path = new THREE.Shape();
      path.absarc(a[0], a[1], ra, away + lean, away - lean + 2 * PI, false);
      path.absarc(b[0], b[1], rb, away - lean, away + lean, false);
      path.closePath();
      return path;
    };
    /** Evenly spaced points along an outline, `inset` further in. */
    const along = (path: THREE.Shape, count: number, inset = 0) => {
      const points = path.getSpacedPoints(count).slice(0, -1), turns = THREE.ShapeUtils.isClockWise(points) ? -1 : 1;
      return points.map((p, i) => {
        const d = points[(i + 1) % points.length].clone().sub(points[(i + points.length - 1) % points.length]).normalize();
        return new THREE.Vector2(p.x - d.y * inset * turns, p.y + d.x * inset * turns);
      });
    };
    /** Gold wire along an outline. */
    const wire = (path: THREE.Shape, z: number, r = .0045, inset = 0) =>
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(along(path, 150, inset).map((p) => new THREE.Vector3(p.x, p.y, z)), true), 300, r, 8, true), gold);
    /** A row of stitches along an outline. */
    const stitches = (path: THREE.Shape, z: number, inset: number, gap = .02) => {
      const points = along(path, Math.round(path.getLength() / gap), inset), row = new THREE.InstancedMesh(new THREE.CapsuleGeometry(.0024, gap * .42, 3, 6), thread, points.length);
      const at = new THREE.Object3D();
      points.forEach((p, i) => {
        const q = points[(i + 1) % points.length];
        at.position.set(p.x, p.y, z); at.rotation.z = Math.atan2(q.y - p.y, q.x - p.x) - PI / 2; at.updateMatrix();
        row.setMatrixAt(i, at.matrix);
      });
      into.add(row);
    };
    /** Cut from a sheet: faces of one material, the edge all around of another, with a gold wire along both rims. */
    const plate = (path: THREE.Shape, z: number, depth: number, face: THREE.Material = leather, side: THREE.Material = gold, rim = .0045) => {
      add(new THREE.ExtrudeGeometry(path, { depth, bevelEnabled: false, curveSegments: 40 }), [face, side], [0, 0, z - depth / 2]);
      if (rim) { wire(path, z + depth / 2, rim); wire(path, z - depth / 2, rim); }
    };
    const bolts = (count: number, r: number, size: number, at: P3, turn?: P3) => {
      const ring = new THREE.InstancedMesh(new THREE.CylinderGeometry(size, size, size * 1.2, 6), gold, count), one = new THREE.Object3D();
      for (let i = 0; i < count; i++) { one.position.set(Math.cos(i / count * 2 * PI) * r, 0, Math.sin(i / count * 2 * PI) * r); one.rotation.y = i; one.updateMatrix(); ring.setMatrixAt(i, one.matrix); }
      ring.position.set(...at); if (turn) ring.rotation.set(...turn);
      into.add(ring);
    };

    switch (shape) {
      case "bag": {
        // the front stands forward of a wider back; gold gussets, folded once, close the sides
        const TOP = .16, FOOT = -.48, Z = .17;
        const front = outline([[-.43, FOOT], [.43, FOOT], [.375, TOP], [-.375, TOP]], .012);
        plate(front, Z, .02, leather, gold, .005);
        stitches(front, Z + .0105, .022);
        const back = outline([[-.535, FOOT], [.535, FOOT], [.4, TOP], [-.4, TOP]], .012);
        plate(back, -Z, .02, leather, gold, .005);
        for (const side of [-1, 1]) {
          const gusset = new THREE.BufferGeometry(), at: number[] = [], faces: number[] = [];
          const ROWS = 12, COLS = 12;
          for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= COLS; i++) {
            const v = j / ROWS, u = i / COLS, x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(.43, .375, v), THREE.MathUtils.lerp(.535, .4, v), u);
            at.push(side * (x - .03 * v * (1 - Math.abs(u * 2 - 1)) + .012 * Math.sin(v * PI)), THREE.MathUtils.lerp(FOOT, TOP, v), Z - u * 2 * Z);
          }
          for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
            const a = j * (COLS + 1) + i, b = a + 1, c = a + COLS + 1, d = c + 1;
            faces.push(...(side > 0 ? [a, b, c, b, d, c] : [a, c, b, b, c, d]));
          }
          gusset.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); gusset.setIndex(faces); gusset.computeVertexNormals();
          add(gusset, gold);
        }
        box([0, FOOT + .012, 0], [.85, .02, .31], satin);
        for (const z of [Z + .034, -Z - .03]) {
          const arch: P3[] = [[-.2, TOP - .02, z]];
          for (let i = 0; i <= 12; i++) { const a = PI - i / 12 * PI; arch.push([Math.cos(a) * .2, TOP + .125 + Math.sin(a) * .215, z * (1 - .12 * Math.sin(a))]); }
          arch.push([.2, TOP - .02, z]);
          tube(arch, .0215, leather);
          for (const x of [-.2, .2]) { disc([x, TOP - .045, z], .034, .06); disc([x, TOP - .012, z], .029, .012); }
        }
        model.rotation.set(.05, .1, 0);
        break;
      }
      case "stethoscope": {
        const X = -.2;
        for (const s of [-1, 1]) {
          tube([[X + s * .035, .02, 0], [X + s * .1, .12, 0], [X + s * .185, .27, .01], [X + s * .175, .42, .03], [X + s * .085, .5, .05]], .0135, gold);
          tube([[X, -.09, 0], [X + s * .012, -.04, 0], [X + s * .032, .015, 0], [X + s * .062, .065, 0]], .024, satin);
          rod([X + s * .088, .498, .05], [X + s * .062, .515, .055], .021, gold);
          ball([X + s * .046, .525, .059], .032, satin).scale.set(1.15, .95, .95);
        }
        tube([[X - .09, .105, 0], [X - .04, .165, -.012], [X + .04, .165, -.012], [X + .09, .105, 0]], .007, gold);
        // the tubing, in one easy loop down to the chest piece
        tube([[X, -.06, 0], [X - .012, -.2, 0], [X + .02, -.37, .02], [X + .16, -.47, .03], [X + .31, -.38, .02], [X + .36, -.17, 0], [X + .4, .05, -.02], [X + .53, .15, -.02], [X + .655, .06, 0], [X + .665, -.06, .01]], .0285, satin);
        disc([X, -.055, 0], .037, .035); disc([X + .665, -.055, .01], .036, .04);
        rod([X + .665, -.06, .01], [X + .665, -.17, .02], .017, gold);
        into = new THREE.Group();
        into.position.set(X + .665, -.31, .03); into.rotation.set(-.12, -.28, 0);
        model.add(into);
        turned([[0, -.075], [.05, -.075], [.075, -.062], [.082, -.035], [.12, -.022], [.168, -.012], [.176, 0], [.176, .018], [.168, .026], [.15, .028], [.146, .018], [0, .018]], gold, [0, 0, 0], FRONT);
        disc([0, 0, .02], .147, .014, leather, FRONT, .003);
        add(new THREE.TorusGeometry(.149, .0065, 12, 80), gold, [0, 0, .028]);
        add(new THREE.TorusGeometry(.178, .011, 12, 80), satin, [0, 0, .006]);
        add(new THREE.TorusGeometry(.058, .0025, 8, 64), gold, [0, 0, .0275]);
        disc([0, 0, .028], .016, .006, gold, FRONT);
        model.rotation.set(0, .1, 0); model.position.x = -.12;
        break;
      }
      case "bell":
        turned([[0, -.44], [.5, -.44], [.515, -.432], [.52, -.415], [.52, -.35], [.512, -.332], [.495, -.325], [0, -.325]], leather);
        for (const [r, y, w] of [[.519, -.422, .008], [.512, -.334, .008], [.46, -.318, .012]]) add(new THREE.TorusGeometry(r, w, 12, 120), gold, [0, y, 0], [PI / 2, 0, 0]);
        disc([0, -.31, 0], .3, .03, dull);
        turned([[.43, -.275], [.448, -.275], [.452, -.262], [.446, -.245], [.436, -.236], [.428, -.24], [.428, -.27]], gold);
        { // the dome, with a rolled lip
          const dome: P2[] = [];
          for (let i = 0; i <= 40; i++) { const a = i / 40 * PI / 2; dome.push([.43 * Math.cos(a) ** .92, -.24 + .43 * Math.sin(a)]); }
          turned(dome, gloss);
        }
        for (const [r, y] of [[.4235, -.17], [.417, -.147]]) add(new THREE.TorusGeometry(r, .004, 10, 120), gold, [0, y, 0], [PI / 2, 0, 0]);
        turned([[0, .17], [.13, .17], [.128, .186], [.1, .2], [.066, .208], [.05, .225], [.046, .25], [.055, .262], [0, .262]], gold);
        turned([[0, .25], [.029, .25], [.029, .345], [0, .345]], dull);
        turned([[0, .335], [.06, .335], [.098, .35], [.108, .368], [.102, .388], [.07, .402], [0, .408]], gold);
        disc([0, .405, 0], .055, .01, leather);
        model.rotation.x = .2;
        break;
      case "scales": {
        turned([[0, -.48], [.25, -.48], [.262, -.47], [.262, -.435], [.25, -.425], [0, -.425]], leather);
        turned([[.14, -.43], [.2, -.43], [.2, -.405], [.175, -.392], [.12, -.375], [.075, -.345], [.06, -.32], [0, -.32]], leather);
        for (const [r, y, w] of [[.262, -.468, .006], [.256, -.428, .006], [.2, -.405, .006], [.066, -.322, .011]]) add(new THREE.TorusGeometry(r, w, 10, 96), gold, [0, y, 0], [PI / 2, 0, 0]);
        turned([[.05, -.32], [.045, -.29], [.034, -.25], [.03, -.1], [.028, .12], [.034, .16], [.044, .19], [0, .19]], leather);
        for (const y of [-.25, -.05, .155]) turned([[.028, y - .012], [.04, y - .008], [.043, y], [.04, y + .008], [.028, y + .012]], gold);
        turned([[0, .185], [.05, .185], [.056, .2], [.042, .215], [.028, .235], [.026, .3], [.04, .315], [.036, .335], [.02, .345], [.012, .375], [.022, .392], [.028, .415], [.02, .44], [.006, .465], [0, .485]], gold);
        disc([0, .29, .0], .052, .075, gold, FRONT); disc([0, .29, .04], .03, .012, leather, FRONT);
        for (const s of [-1, 1]) {
          const X = s * .43, HOOK = .235, PAN = -.17;
          // a beam that narrows outwards
          const arm = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, .29, 0], [s * .13, .325, 0], [s * .29, .31, 0], [X, .262, 0]].map((p) => new THREE.Vector3(...p as P3))), 40, .021, 14);
          const at = arm.getAttribute("position");
          for (let i = 0; i < at.count; i++) { const far = Math.abs(at.getX(i)) / .43; at.setZ(i, at.getZ(i) * (1 - .5 * far)); }
          arm.computeVertexNormals(); add(arm, gold);
          ball([X, .26, 0], .025); add(new THREE.TorusGeometry(.017, .005, 10, 28), gold, [X, HOOK - .012, 0]);
          // chains, link by link
          const LINKS = 21, chain = new THREE.InstancedMesh(new THREE.TorusGeometry(.0105, .0033, 7, 14), gold, LINKS * 3), one = new THREE.Object3D(), a = new THREE.Vector3(X, HOOK - .03, 0), b = new THREE.Vector3();
          for (let c = 0; c < 3; c++) {
            const w = c / 3 * 2 * PI + .52; b.set(X + Math.cos(w) * .19, PAN + .012, Math.sin(w) * .19);
            for (let i = 0; i < LINKS; i++) {
              one.position.copy(a).lerp(b, (i + .5) / LINKS); one.up.set(0, 0, 1); one.lookAt(b); one.rotateY(PI / 2); one.rotateX(i % 2 * PI / 2); one.scale.set(1.35, .85, .85); one.updateMatrix();
              chain.setMatrixAt(c * LINKS + i, one.matrix);
            }
            ball([b.x, b.y, b.z], .009);
          }
          into.add(chain);
          turned([[0, PAN - .088], [.06, PAN - .083], [.13, PAN - .058], [.18, PAN - .02], [.2, PAN + .012], [.206, PAN + .012]], gold, [X, 0, 0]);
          turned([[.198, PAN + .012], [.178, PAN - .012], [.125, PAN - .048], [.06, PAN - .07], [0, PAN - .076]], dull, [X, 0, 0]);
          add(new THREE.TorusGeometry(.203, .0065, 10, 96), gold, [X, PAN + .012, 0], [PI / 2, 0, 0]);
          turned([[0, PAN - .112], [.014, PAN - .108], [.018, PAN - .097], [.032, PAN - .086], [0, PAN - .08]], gold, [X, 0, 0]);
        }
        model.rotation.set(.16, .24, 0);
        break;
      }
      case "robot": {
        const A: P2 = [-.36, -.16], B: P2 = [-.13, .33], C: P2 = [.34, .2];
        disc([A[0], -.445, 0], .285, .05, leather); add(new THREE.TorusGeometry(.284, .006, 10, 96), gold, [A[0], -.424, 0], [PI / 2, 0, 0]);
        bolts(10, .25, .013, [A[0], -.415, 0]);
        turned([[0, -.42], [.205, -.42], [.205, -.375], [.19, -.36], [0, -.36]], gold, [A[0], 0, 0]);
        turned([[0, -.36], [.18, -.36], [.18, -.335], [.165, -.3], [.14, -.28], [0, -.28]], satin, [A[0], 0, 0]);
        // two cheeks hold the shoulder
        for (const z of [-.125, .125]) plate(link([A[0], -.3], .13, A, .105), z, .035, satin, gold, .004);
        const joint = ([x, y]: P2, r: number, deep: number) => {
          disc([x, y, 0], r, deep, dull, FRONT);
          for (const s of [-1, 1]) {
            disc([x, y, s * deep / 2], r * .86, .02, gold, FRONT); disc([x, y, s * (deep / 2 + .012)], r * .58, .014, leather, FRONT);
            bolts(6, r * .72, r * .075, [x, y, s * (deep / 2 + .012)], FRONT); disc([x, y, s * (deep / 2 + .02)], r * .2, .012, gold, FRONT);
          }
        };
        const lower = link(A, .1, B, .082), upper = link(B, .08, C, .052);
        plate(lower, 0, .15, satin, satin, .0045); joint(A, .105, .3);
        plate(upper, 0, .115, satin, satin, .0045); joint(B, .088, .2);
        // sunk panels on the links, and what drives them
        for (const [a, b, r, z] of [[A, B, .036, .076], [B, C, .024, .0585]] as [P2, P2, number, number][]) {
          const at = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          plate(link(at(.33), r, at(.72), r * .85), z, .008, leather, gold, .003);
        }
        rod([-.47, -.06, .02], [-.37, .13, .02], .026, satin); rod([-.37, .13, .02], [-.225, .33, .02], .012, gold);
        disc([-.47, -.06, .02], .03, .06, gold, FRONT); disc([-.22, .335, .02], .024, .06, gold, FRONT);
        tube([[-.3, -.25, -.1], [-.2, -.08, -.13], [-.12, .12, -.13], [-.08, .3, -.12], [.05, .37, -.09], [.2, .31, -.07], [.32, .25, -.05]], .013, satin);
        joint(C, .062, .16);
        // the wrist and its gripper
        rod([.345, .19, 0], [.405, .055, 0], .044, satin); rod([.388, .092, 0], [.4, .066, 0], .052, gold);
        into = new THREE.Group(); into.position.set(.415, .03, 0); into.rotation.z = .3; model.add(into);
        disc([0, 0, 0], .062, .035, gold); disc([0, -.03, 0], .05, .035, satin); box([0, -.062, 0], [.2, .04, .075], satin); 
        for (const s of [-1, 1]) {
          box([s * .075, -.062, 0], [.03, .046, .083], gold, .006);
          const finger = outline([[s * .05, -.08], [s * .1, -.08], [s * .118, -.15], [s * .064, -.245], [s * .034, -.245], [s * .04, -.215], [s * .074, -.15]], .01);
          plate(finger, 0, .05, satin, gold, .003);
          box([s * .042, -.225, 0], [.014, .045, .054], leather, .004);
        }
        model.rotation.set(.1, -.3, 0);
        break;
      }
      case "goods": {
        const X = -.27;
        turned([[0, -.47], [.135, -.47], [.152, -.462], [.158, -.445], [.158, -.02], [.152, .05], [.132, .115], [.1, .175], [.072, .22], [.058, .26], [.054, .32], [.054, .365], [0, .365]], gloss, [X, 0, 0]);
        // a leather label, edged in gold
        turned([[.1585, -.37], [.1615, -.367], [.1615, -.083], [.1585, -.08]], leather, [X, 0, 0]);
        for (const y of [-.37, -.08]) add(new THREE.TorusGeometry(.161, .0045, 10, 96), gold, [X, y, 0], [PI / 2, 0, 0]);
        into = new THREE.Group(); into.position.x = X; into.rotation.y = -.3; model.add(into);
        disc([0, -.225, .161], .05, .008, gold, FRONT); disc([0, -.225, .165], .041, .006, leather, FRONT, .001); disc([0, -.225, .168], .013, .005, gold, FRONT, .001);
        into = model;
        turned([[.0555, .235], [.064, .24], [.062, .3], [.0565, .305]], gold, [X, 0, 0]);
        turned([[0, .355], [.064, .355], [.066, .362], [.066, .455], [.06, .468], [0, .47]], gold, [X, 0, 0]);
        for (let i = 0; i < 28; i++) box([X + Math.cos(i / 28 * 2 * PI) * .066, .405, Math.sin(i / 28 * 2 * PI) * .066], [.005, .07, .005], dull, .002, [0, -i / 28 * 2 * PI, 0]);
        // the carton: gold gable ends, like the sides of the bag
        const W = .165, D = .15, CX = .17, EAVES = .06, RIDGE = .215;
        const side = outline([[-D, -.47], [D, -.47], [D, EAVES], [.012, RIDGE], [-.012, RIDGE], [-D, EAVES]], .008);
        into = new THREE.Group(); into.position.x = CX; into.rotation.y = -.1; model.add(into);
        const body = new THREE.Group(); body.rotation.y = PI / 2; into.add(body); into = body;
        plate(side, 0, W * 2, gold, leather, .005);
        into = body.parent!;
        box([0, RIDGE + .03, 0], [W * 2, .075, .018], leather, .006); box([0, RIDGE + .068, 0], [W * 2 + .006, .008, .024], gold, .003);
        for (const x of [-W, W]) for (const z of [-D, D]) rod([x, -.47, z], [x, EAVES, z], .0045);
        for (const y of [-.47, EAVES]) rod([-W, y, D], [W, y, D], .0045);
        const front = outline([[-W, -.47], [W, -.47], [W, EAVES], [-W, EAVES]], .01);
        stitches(front, D + .001, .02);
        disc([0, -.2, D + .003], .062, .008, gold, FRONT); disc([0, -.2, D + .007], .052, .006, leather, FRONT, .001);
        for (const y of [-.31, -.335]) box([0, y, D + .002], [.14, .005, .004], gold, .001);
        // a cap on the slope of the roof
        into = new THREE.Group(); into.position.set(CX, 0, 0); into.rotation.y = -.1; model.add(into);
        const slope = Math.atan2(D - .012, RIDGE - EAVES);
        disc([0, (EAVES + RIDGE) / 2 + .012, D / 2 + .022], .046, .035, gold, [PI / 2 - slope + .28, 0, 0]);
        into = model;
        // and a small jar in front
        turned([[0, -.47], [.085, -.47], [.098, -.46], [.1, -.445], [.1, -.33], [.092, -.312], [0, -.312]], gloss, [.41, 0, .2]);
        turned([[0, -.315], [.1, -.315], [.103, -.31], [.103, -.262], [.097, -.254], [0, -.252]], gold, [.41, 0, .2]);
        disc([.41, -.252, .2], .085, .006, leather);
        model.rotation.set(.1, .3, 0);
        break;
      }
      case "excavator": {
        // tracks, shoe by shoe
        const L = .3, R = .085, Y = -.365;
        for (const z of [-.19, .19]) {
          plate(link([.18 - L, Y], R - .012, [.18 + L, Y], R - .012), z, .1, satin, satin, 0);
          const length = 4 * L + 2 * PI * R, COUNT = 40, shoes = new THREE.InstancedMesh(new RoundedBoxGeometry(length / COUNT * .84, .017, .145, 2, .004), leather, COUNT), ribs = new THREE.InstancedMesh(new RoundedBoxGeometry(.007, .014, .145, 1, .002), dull, COUNT), one = new THREE.Object3D();
          for (let i = 0; i < COUNT; i++) {
            let s = (i + .5) / COUNT * length, x, y, a;
            if (s < 2 * L) { x = -L + s; y = R; a = 0; }
            else if ((s -= 2 * L) < PI * R) { a = -s / R; x = L - Math.sin(a) * R; y = Math.cos(a) * R; }
            else if ((s -= PI * R) < 2 * L) { x = L - s; y = -R; a = PI; }
            else { s -= 2 * L; a = PI - s / R; x = -L - Math.sin(a) * R; y = Math.cos(a) * R; }
            one.position.set(.18 + x, Y + y, z); one.rotation.set(0, 0, a); one.updateMatrix(); shoes.setMatrixAt(i, one.matrix);
            one.translateY(.012); one.updateMatrix(); ribs.setMatrixAt(i, one.matrix);
          }
          for (const row of [shoes, ribs]) { row.castShadow = row.receiveShadow = true; into.add(row); }
          const out = Math.sign(z) * .052;
          for (const x of [-L, L]) { disc([.18 + x, Y, z + out], .062, .02, gold, FRONT); disc([.18 + x, Y, z + out * 1.24], .036, .014, leather, FRONT); bolts(6, .049, .005, [.18 + x, Y, z + out * 1.2], FRONT); }
          for (let i = 0; i < 5; i++) { disc([.18 - .18 + i * .09, Y - .04, z + out], .032, .02, gold, FRONT); disc([.18 - .18 + i * .09, Y - .04, z + out * 1.22], .014, .012, satin, FRONT); }
        }
        box([.18, -.3, 0], [.4, .07, .3], satin); disc([.18, -.25, 0], .17, .045, gold); bolts(18, .155, .007, [.18, -.225, 0]);
        // the house: engine at the back, cab in front on the near side
        const house = outline([[-.09, -.225], [.53, -.225], [.565, -.17], [.565, -.02], [.53, .045], [.16, .045], [.16, -.06], [-.09, -.06]], .03);
        plate(house, 0, .4, leather, satin, .005);
        const weight = outline([[.44, -.235], [.56, -.235], [.6, -.18], [.6, -.02], [.565, .02], [.44, .02]], .03);
        plate(weight, 0, .425, satin, gold, .004);
        for (let i = 0; i < 6; i++) box([.33, -.145 + i * .026, .203], [.13, .009, .008], gold, .002);
        rod([.4, .04, -.1], [.4, .15, -.1], .017, gold); rod([.4, .15, -.1], [.415, .172, -.1], .015, dull);
        for (const z of [-.19, .19]) { rod([.2, .11, z], [.52, .11, z], .006); for (const x of [.2, .36, .52]) rod([x, .04, z], [x, .11, z], .006); }
        const cab = outline([[-.08, -.06], [.15, -.06], [.15, .25], [.0, .25], [-.075, .1]], .025);
        plate(cab, .1, .19, gloss, satin, .0065);
        const pane = outline([[-.05, -.0], [.045, -.0], [.045, .215], [.01, .215], [-.05, .095]], .012), pane2 = outline([[.065, -.0], [.128, -.0], [.128, .215], [.065, .215]], .012);
        for (const p of [pane, pane2]) wire(p, .197, .0035);
        box([.045, .262, .1], [.21, .016, .21], leather, .007); box([-.045, .27, .1], [.035, .022, .12], gold, .006);
        // boom, stick and bucket
        const boom = outline([[-.0, -.17], [-.075, -.19], [-.115, -.12], [-.2, .19], [-.32, .37], [-.37, .4], [-.34, .44], [-.25, .425], [-.11, .27], [-.02, -.06]], .035);
        plate(boom, -.085, .085, satin, gold, .005);
        const stick = outline([[-.4, .47], [-.33, .455], [-.34, .37], [-.47, -.03], [-.515, -.04], [-.52, .0], [-.42, .38]], .025);
        plate(stick, -.085, .065, satin, gold, .0045);
        const pin = (x: number, y: number, r: number, deep = .12) => { disc([x, y, -.085], r, deep, gold, FRONT); disc([x, y, -.085 + deep / 2 + .003], r * .5, .008, satin, FRONT); };
        pin(-.355, .4, .034); pin(-.49, -.01, .026); pin(-.05, -.14, .036, .13);
        const ram = (a: P2, b: P2, z: number, r: number) => {
          const mid: P2 = [a[0] + (b[0] - a[0]) * .58, a[1] + (b[1] - a[1]) * .58];
          rod([...a, z], [...mid, z], r, satin); rod([...mid, z], [...b, z], r * .5, gold);
          rod([a[0] + (mid[0] - a[0]) * .93, a[1] + (mid[1] - a[1]) * .93, z], [...mid, z], r * 1.16, gold);
          disc([...a, z], r * 1.15, .035, gold, FRONT); disc([...b, z], r * .95, .035, gold, FRONT);
        };
        ram([-.13, -.17], [-.215, .2], -.015, .022); ram([-.17, .37], [-.385, .47], -.085, .021); ram([-.44, .33], [-.545, .02], -.085, .018);
        rod([-.545, .02, -.085], [-.565, -.075, -.085], .012, gold); rod([-.545, .02, -.085], [-.488, .03, -.085], .01, gold);
        const curve: P2[] = [[-.45, -.03], [-.59, -.05], [-.64, -.14], [-.63, -.24], [-.56, -.31], [-.44, -.33], [-.43, -.31]];
        const bucket = outline([...curve, [-.44, -.17]], .035);
        for (const z of [-.2, .03]) plate(bucket, z, .012, leather, gold, .004);
        const skin = new THREE.SplineCurve(curve.map((p) => new THREE.Vector2(...p))).getPoints(40), sheet = new THREE.Shape(skin);
        for (let i = skin.length - 1; i >= 0; i--) { const p = skin[i], c = [-.5, -.17], d = Math.hypot(p.x - c[0], p.y - c[1]); sheet.lineTo(p.x + (c[0] - p.x) / d * .012, p.y + (c[1] - p.y) / d * .012); }
        plate(sheet, -.085, .23, gold, satin, 0);
        for (let i = 0; i < 5; i++) box([-.405, -.325, -.185 + i * .05], [.075, .018, .024], gold, .005, [0, 0, .1]);
        model.rotation.set(.12, -.42, 0); model.position.x = .02;
        break;
      }
      case "arrow": {
        const path = outline([[-.56, -.36], [-.035, .165], [-.24, .37], [.5, .43], [.44, -.31], [.235, -.105], [-.29, -.63]].map(([x, y]) => [x + .02, y + .1]), .018);
        plate(path, 0, .2, leather, gold, .0065);
        stitches(path, .101, .028, .024);
        model.rotation.set(.08, .42, 0);
        model.scale.setScalar(.92);
      }
    }
    model.traverse((part) => { if (part instanceof THREE.InstancedMesh) part.computeBoundingSphere(); });
    return model;
  }

  return { build, lights, aim, dispose() { grain.dispose(); light.dispose(); materials.forEach((m) => m.dispose()); } };
}
