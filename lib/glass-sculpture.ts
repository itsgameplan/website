import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { sectorModel, type SectorShape } from "./sector-model";

export type GlassShape = SectorShape | "queen" | "chip" | "rings";

export function glassSculpture(shape: GlassShape, glass: THREE.Material, gold: THREE.Material) {
  const model = new THREE.Group();
  function mesh(geometry: THREE.BufferGeometry, material = glass) {
    const part = new THREE.Mesh(geometry, material);
    model.add(part);
    return part;
  }
  function bevel(path: THREE.Shape, depth: number, edge: number) {
    return toCreasedNormals(new THREE.ExtrudeGeometry(path, {
      depth, bevelEnabled: true, bevelSize: edge, bevelThickness: edge, bevelSegments: 4, curveSegments: 80,
    }).translate(0, 0, -depth / 2), .58);
  }
  if (shape === "rings") {
    for (const radius of [.43, .295, .16]) {
      const circle = new THREE.Shape();
      circle.absarc(0, 0, radius, 0, Math.PI * 2, false);
      const hole = new THREE.Path();
      hole.absarc(0, 0, radius - .022, 0, Math.PI * 2, true);
      circle.holes.push(hole);
      mesh(bevel(circle, .085, .006));
    }
    mesh(new THREE.SphereGeometry(.014, 24, 16), gold);
    model.rotation.y = -.78;
  } else if (shape === "chip") {
    const plate = new THREE.Shape();
    plate.moveTo(-.30,-.30); plate.lineTo(.30,-.30); plate.lineTo(.30,.30); plate.lineTo(-.30,.30); plate.closePath();
    for (const y of [-.26, 0, .26]) {
      const slab = mesh(bevel(plate, .035, .012));
      slab.rotation.x = -Math.PI / 2;
      slab.position.y = y;
    }
    mesh(new THREE.BoxGeometry(.115,.028,.115), gold).position.y = .044;
    // Route one bank of pins in the plane of the board, then repeat on all four sides.
    const traces: THREE.Shape[] = [];
    const halfWidth = .0025;
    for (let pin = -3; pin <= 3; pin++) {
      const start = pin * .018;
      const end = pin * .05;
      const bend = .132 - Math.abs(pin) * .016;
      const exit = bend + Math.abs(end - start); // equal run and rise for a 45? turn
      const tip = .245 - Math.abs(pin) * .012;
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
      traces.push(trace);
    }
    const bank = new THREE.ExtrudeGeometry(traces, { depth: .004, bevelEnabled: false });
    bank.rotateX(-Math.PI / 2);
    for (let side = 0; side < 4; side++) {
      const circuit = mesh(bank, gold);
      circuit.rotation.y = side * Math.PI / 2;
      circuit.position.y = .033;
    }
    model.rotation.set(.43,.72,0);
  } else if (shape === "queen") {
    // Turn the stepped foot, tapered stem and double collar as one continuous piece.
    const profile = new THREE.Path();
    profile.moveTo(0, -.46);
    profile.lineTo(.198, -.46);
    profile.bezierCurveTo(.236, -.46, .236, -.416, .207, -.414);
    profile.lineTo(.202, -.405);
    profile.bezierCurveTo(.241, -.39, .21, -.35, .175, -.339);
    profile.quadraticCurveTo(.137, -.325, .131, -.298);
    profile.bezierCurveTo(.16, -.29, .151, -.27, .124, -.27);
    profile.bezierCurveTo(.09, -.232, .062, .021, .079, .083);
    profile.quadraticCurveTo(.085, .103, .128, .112);
    profile.bezierCurveTo(.166, .12, .151, .151, .104, .148);
    profile.lineTo(.097, .16);
    profile.bezierCurveTo(.13, .164, .126, .185, .098, .19);
    profile.quadraticCurveTo(.081, .21, .098, .238);
    profile.lineTo(0, .238);
    mesh(new THREE.LatheGeometry(profile.getPoints(10), 96));

    // Cut rounded valleys between the crown points on both sides of the glass rim.
    const points = 10;
    const crown = new THREE.LatheGeometry([
      new THREE.Vector2(.091, .228), new THREE.Vector2(.112, .253),
      new THREE.Vector2(.176, .369), new THREE.Vector2(.175, .377),
      new THREE.Vector2(.164, .377), new THREE.Vector2(.105, .266),
      new THREE.Vector2(.085, .246), new THREE.Vector2(.091, .228),
    ], points * 24);
    const positions = crown.getAttribute("position");
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
      if (y < .35) continue;
      const angle = Math.atan2(x, z);
      const cut = Math.abs(Math.sin(angle * points / 2));
      const scale = 1 - .23 * cut;
      positions.setXYZ(i, x * scale, y - .087 * cut, z * scale);
    }
    crown.computeVertexNormals();
    mesh(crown);
    for (let i = 0; i < points; i++) {
      const angle = i * 2 * Math.PI / points;
      const tip = mesh(new THREE.SphereGeometry(.014, 20, 12));
      tip.position.set(.17 * Math.sin(angle), .378, .17 * Math.cos(angle));
    }

    const dome = mesh(new THREE.SphereGeometry(.095, 48, 32));
    dome.position.y = .289;
    dome.scale.y = 1.14;
    mesh(new THREE.SphereGeometry(.04, 40, 24)).position.y = .432;
    for (const [radius, height] of [[.204, -.409], [.108, .155], [.104, .244], [.028, .399]]) {
      const trim = mesh(new THREE.TorusGeometry(radius, .0023, 8, 96), gold);
      trim.rotation.x = Math.PI / 2;
      trim.position.y = height;
    }
    model.rotation.y = .14;
  } else {
    sectorModel(model, shape, glass, gold);
  }
  return model;
}
