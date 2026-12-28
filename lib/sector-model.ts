import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type SectorShape = "stethoscope" | "bell" | "scales" | "bag" | "robot" | "goods" | "excavator" | "arrow";
type Point = [number, number, number];

export function sectorModel(group: THREE.Group, shape: SectorShape, glass: THREE.Material, gold: THREE.Material) {
  function add(geometry: THREE.BufferGeometry, at: Point, material = glass) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...at);
    group.add(mesh);
    return mesh;
  }
  function box(at: Point, size: Point, radius = .025, material = glass) {
    return add(new RoundedBoxGeometry(...size, 3, radius), at, material);
  }
  function disc(at: Point, radius: number, height: number, material = glass) {
    return add(new THREE.CylinderGeometry(radius, radius, height, 48), at, material);
  }
  function turned(x: number, profile: [number, number][]) {
    return add(new THREE.LatheGeometry(profile.map(([r,y]) => new THREE.Vector2(r,y)), 56), [x,0,0]);
  }
  function tube(points: Point[], radius: number, material = glass) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    return add(new THREE.TubeGeometry(curve, points.length * 8, radius, 10), [0,0,0], material);
  }
  function beam(a: Point, b: Point, width: number, depth: number) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const middle = start.clone().lerp(end, .5);
    const bar = box([middle.x,middle.y,middle.z], [start.distanceTo(end) + width * .65, width, depth], width * .25);
    bar.rotation.z = Math.atan2(b[1]-a[1], b[0]-a[0]);
  }
  function pin(at: Point, radius: number, depth: number) {
    disc(at, radius, depth).rotation.x = Math.PI / 2;
    disc([at[0], at[1], at[2] + depth/2], radius * .64, .021, gold).rotation.x = Math.PI / 2;
  }
  function plate(outline: number[][], depth: number) {
    const path = new THREE.Shape(outline.map(([x,y]) => new THREE.Vector2(x,y)));
    path.closePath();
    add(new THREE.ExtrudeGeometry(path, { depth, bevelThickness: .018, bevelSize: .015, bevelSegments: 4 }), [0,0,-depth/2]);
  }
  group.rotation.x = .13;
  switch (shape) {
    case "stethoscope": {
      tube([[-.35,.41,0],[-.54,.35,0],[-.62,.03,0],[-.51,-.12,0],[-.29,-.06,0],[-.04,.31,0],[-.19,.41,0]], .027);
      for (const x of [-.35,-.19]) disc([x,.41,0],.042,.088,gold).rotation.z = Math.PI/2;
      tube([[-.48,-.12,0],[-.58,-.33,0],[-.31,-.44,.1],[.17,-.35,.1],[.47,-.15,0],[.17,-.04,-.1],[-.18,-.18,-.1],[-.06,-.28,-.1],[.44,-.31,0]],.031);
      disc([.5,-.38,0],.18,.05);
      disc([.5,-.32,0],.095,.1,gold);
      turned(.5,[[.05,-.31],[.08,-.22],[.134,-.18],[.125,-.16],[.04,-.21]]);
      disc([.5,-.18,0],.13,.012,gold);
      group.rotation.x = .35;
      break;
    }
    case "bell":
      turned(0,[[0,-.4],[.5,-.4],[.52,-.375],[.52,-.31],[.49,-.285],[.46,-.28],[.46,-.23],[0,-.23]]);
      disc([0,-.214,0],.46,.032,gold);
      add(new THREE.SphereGeometry(.448,64,32,0,Math.PI*2,0,Math.PI/2),[0,-.19,0]).scale.y = 1.06;
      disc([0,.28,0],.092,.04,gold);
      disc([0,.335,0],.046,.08,gold);
      disc([0,.393,0],.117,.04,gold);
      break;
    case "scales":
      turned(0,[[0,-.46],[.24,-.46],[.24,-.4],[.186,-.38],[.18,-.34],[.08,-.32],[.04,.29],[0,.31]]);
      disc([0,.322,0],.052,.11,gold);
      add(new THREE.SphereGeometry(.046),[0,.42,0],gold);
      for (const side of [-1,1]) {
        const x = side*.411;
        tube([[0,.326,0],[x*.35,.34,0],[x,.285,0]],.016,gold);
        add(new THREE.SphereGeometry(.028),[x,.285,0],gold);
        for (const z of [-.15,.15]) {
          tube([[x,.27,0],[x,-.102,z]],.005,gold);
        }
        for (const dx of [-.19,.19]) tube([[x,.27,0],[x+dx,-.102,0]],.005,gold);
        turned(x,[[0,-.24],[.092,-.227],[.165,-.18],[.212,-.105],[.19,-.11],[.14,-.174],[0,-.225]]);
        disc([x,-.106,0],.21,.008,gold);
      }
      break;
    case "bag":
      plate([[-.415,-.405],[.415,-.405],[.343,.19],[-.343,.19]],.29);
      for (const z of [-.162,.162]) {
        tube([[-.168,.13,z],[-.147,.36,z],[0,.47,z],[.147,.36,z],[.168,.13,z]],.018);
        for (const x of [-.168,.168]) pin([x,.13,z],.033,.024);
      }
      for (const x of [-.41,.41]) tube([[x,-.4,-.15],[x*.86,.17,0],[x,-.4,.15]],.009);
      group.rotation.y = .28;
      break;
    case "robot": {
      const shoulder: Point = [-.38,-.16,0], elbow: Point = [-.08,.336,0], wrist: Point = [.392,.21,0];
      disc([-.38,-.38,0],.27,.12);
      disc([-.38,-.305,0],.22,.026,gold);
      disc([-.38,-.25,0],.151,.1);
      beam(shoulder,elbow,.21,.19);
      beam(elbow,wrist,.15,.155);
      pin(shoulder,.132,.232);
      pin(elbow,.11,.225);
      pin(wrist,.084,.19);
      beam(wrist,[.475,.046,0],.088,.1);
      disc([.475,.052,0],.082,.058,gold);
      for (const side of [-1,1]) {
        const joint: Point = [.475+side*.117,-.07,0];
        beam([.475,.025,0],joint,.043,.05);
        beam(joint,[.475+side*.071,-.186,0],.037,.046);
      }
      group.rotation.y = -.25;
      break;
    }
    case "goods":
      turned(-.247,[[0,-.445],[.155,-.445],[.176,-.415],[.176,-.044],[.163,.06],[.1,.18],[.079,.26],[.079,.386],[0,.386]]);
      disc([-.247,.407,0],.096,.055,gold);
      disc([-.247,.237,0],.09,.012,gold);
      box([.213,-.225,0],[.356,.446,.32],.012);
      plate([[.039,.001],[.39,.001],[.39,.025],[.324,.116],[.102,.116],[.039,.025]],.28);
      group.rotation.y = .32;
      break;
    case "excavator": {
      for (const z of [-.165,.165]) {
        box([.176,-.344,z],[.805,.176,.155],.078);
        for (let i=0;i<5;i++) pin([-.119+i*.147,-.344,z],.063,.16);
      }
      box([.21,-.17,0],[.718,.143,.405]);
      box([.235,.031,0],[.34,.336,.345],.049);
      box([.213,.04,.177],[.241,.229,.016],.008);
      tube([[.23,-.1,.195],[.23,.18,.195]],.009,gold);
      const top: Point = [-.235,.381,0], pivot: Point = [-.002,.202,0], end: Point = [-.529,-.159,0];
      beam([.053,-.14,0],pivot,.116,.139);
      beam(pivot,top,.12,.14);
      beam(top,end,.102,.132);
      pin(top,.069,.16);
      pin(end,.056,.16);
      tube([[-.31,.36,.065],[-.559,-.13,.065]],.012,gold);
      plate([[-.59,-.17],[-.487,-.17],[-.37,-.374],[-.289,-.4],[-.527,-.413],[-.643,-.334],[-.647,-.246]],.245);
      group.rotation.y = -.26;
      break;
    }
    case "arrow":
      plate([[-.59,-.399],[-.031,.175],[-.223,.361],[.549,.421],[.486,-.32],[.302,-.128],[-.003,-.399]],.135);
      group.rotation.y = .23;
  }
}
