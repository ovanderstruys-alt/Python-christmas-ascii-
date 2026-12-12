// Procedural car bodies built from extruded side profiles with bevelled edges, wheel arches,
// glasshouse, bumpers, lights and wheels. Used for the player's car and the abandoned wrecks.
import * as THREE from 'three';
import { GeoBuilder } from './GeoBuilder.js';
import { mat4, cyl } from './Props.js';

// Side profiles: [x along length (rear -> front), y height]. Wheel arch centres in `wheels`.
export const CAR_SPECS = {
  sedan: {
    length: 4.6, width: 1.8, wheelR: 0.33, wheels: [-1.38, 1.42], track: 0.78,
    profile: [[-2.3, 0.38], [-2.34, 0.78], [-2.18, 0.98], [-1.35, 1.02], [-0.85, 1.42], [0.45, 1.45], [1.15, 1.02], [2.18, 0.86], [2.32, 0.6], [2.26, 0.38]],
    glass: { beltRear: -1.3, beltFront: 1.12, belt: 1.03, roofRear: -0.82, roofFront: 0.42, roof: 1.41 }
  },
  hatch: {
    length: 4.1, width: 1.74, wheelR: 0.32, wheels: [-1.25, 1.3], track: 0.76,
    profile: [[-2.04, 0.4], [-2.08, 0.82], [-1.95, 1.3], [-1.6, 1.43], [0.25, 1.46], [1.0, 1.0], [1.95, 0.86], [2.08, 0.6], [2.02, 0.4]],
    glass: { beltRear: -1.9, beltFront: 0.98, belt: 1.02, roofRear: -1.62, roofFront: 0.22, roof: 1.42 }
  },
  pickup: {
    length: 5.2, width: 1.9, wheelR: 0.38, wheels: [-1.65, 1.6], track: 0.82,
    profile: [[-2.6, 0.5], [-2.62, 1.05], [-0.75, 1.05], [-0.7, 1.78], [0.4, 1.8], [0.95, 1.18], [2.45, 1.08], [2.6, 0.75], [2.55, 0.5]],
    glass: { beltRear: -0.68, beltFront: 0.92, belt: 1.18, roofRear: -0.68, roofFront: 0.38, roof: 1.76 },
    bed: true
  },
  van: {
    length: 5.0, width: 1.95, wheelR: 0.36, wheels: [-1.55, 1.6], track: 0.84,
    profile: [[-2.48, 0.45], [-2.5, 2.05], [-2.35, 2.15], [1.0, 2.18], [1.7, 1.3], [2.42, 1.08], [2.52, 0.7], [2.46, 0.45]],
    glass: { beltRear: 0.4, beltFront: 1.6, belt: 1.32, roofRear: 0.4, roofFront: 0.98, roof: 2.1 }
  },
  suv: {
    length: 4.7, width: 1.9, wheelR: 0.38, wheels: [-1.45, 1.45], track: 0.82,
    profile: [[-2.32, 0.5], [-2.36, 1.1], [-2.25, 1.72], [-1.95, 1.8], [0.4, 1.82], [1.15, 1.22], [2.22, 1.08], [2.36, 0.75], [2.3, 0.5]],
    glass: { beltRear: -2.2, beltFront: 1.1, belt: 1.2, roofRear: -1.95, roofFront: 0.38, roof: 1.78 }
  }
};

function bodyShape(spec) {
  const s = new THREE.Shape();
  const pts = spec.profile;
  const [rearW, frontW] = spec.wheels;
  const ar = spec.wheelR + 0.07;
  const yb = pts[0][1];
  s.moveTo(pts[0][0], pts[0][1]);
  for (let k = 1; k < pts.length; k++) s.lineTo(pts[k][0], pts[k][1]);
  // Underside from front to rear with arches cut in
  s.lineTo(frontW + ar, yb);
  s.absarc(frontW, spec.wheelR, ar, 0, Math.PI, false);
  s.lineTo(rearW + ar, yb);
  s.absarc(rearW, spec.wheelR, ar, 0, Math.PI, false);
  s.lineTo(pts[0][0], pts[0][1]);
  return s;
}

const bodyCache = new Map();
/** Returns BufferGeometry for the body shell oriented with +Z forward, X = width. */
export function carBodyGeometry(type) {
  if (bodyCache.has(type)) return bodyCache.get(type);
  const spec = CAR_SPECS[type];
  const bevel = 0.09;
  const depth = spec.width - bevel * 2;
  const g = new THREE.ExtrudeGeometry(bodyShape(spec), { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments: 3, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2);
  g.computeVertexNormals();
  // World-ish UVs for the rust/grime map: project from the side.
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getZ(i) * 0.45 + pos.getX(i) * 0.3, pos.getY(i) * 0.45);
  bodyCache.set(type, g);
  return g;
}

/**
 * Z of the outer body surface (side profile offset outward by the extrusion bevel) at height y,
 * choosing the crossing nearest to `near` (e.g. +L for the front face, a glass line for a screen).
 */
export function surfaceZ(spec, y, near) {
  const pts = spec.profile, r = 0.082;
  const xs = [];
  const take = (x) => xs.push(x);
  for (let k = 0; k < pts.length; k++) {
    const [vx, vy] = pts[k];
    if (Math.abs(y - vy) <= r) take(vx + Math.sign(vx) * Math.sqrt(r * r - (y - vy) ** 2)); // rounded corner, outer side
    if (k === pts.length - 1) break;
    const [x1, y1] = pts[k + 1];
    const dx = x1 - vx, dy = y1 - vy, len = Math.hypot(dx, dy) || 1;
    let nx = dy / len, ny = -dx / len;
    if (nx * ((vx + x1) / 2) + ny * ((vy + y1) / 2 - 0.9) < 0) { nx = -nx; ny = -ny; }
    const ax = vx + nx * r, ay = vy + ny * r, by = y1 + ny * r;
    if (ay === by || (y - ay) * (y - by) > 0) continue;
    take(ax + (dx * (y - ay)) / dy);
  }
  if (!xs.length) return near;
  // Nearest crossing, then the outermost of the crossings around it (overlapping corner arcs / offset edges)
  let seed = xs[0];
  for (const x of xs) if (Math.abs(x - near) < Math.abs(seed - near)) seed = x;
  const out = Math.sign(near) || 1;
  let best = seed;
  for (const x of xs) if (Math.abs(x - seed) < 0.15 && (x - best) * out > 0) best = x;
  return best;
}

/** Adds glass panels (side windows, windscreen, rear window) to a builder. */
function addGlass(b, spec, inset = 0.0) {
  const gl = spec.glass, hw = spec.width / 2 + 0.006 - inset;
  const topW = hw - 0.12; // greenhouse tumblehome
  const P = (x, y, side) => [side * (y > gl.belt + 0.05 ? topW : hw), y, x];
  for (const side of [-1, 1]) {
    // Side window quad (rear-bottom, front-bottom, front-top, rear-top)
    const a = P(gl.beltRear + 0.05, gl.belt + 0.03, side), c = P(gl.roofFront - 0.02, gl.roof - 0.06, side);
    const bb = P(gl.beltFront - 0.06, gl.belt + 0.03, side), d = P(gl.roofRear + 0.02, gl.roof - 0.06, side);
    const n = [side, 0.15, 0];
    if (side > 0) b.quad(bb, a, d, c, n);
    else b.quad(a, bb, c, d, n);
    // B-pillar strip is implied by the body colour between windows: draw a dark pillar line
  }
  // Windscreen and rear window sit on the outer (bevelled) body surface
  const wf = topW - 0.06, wb = hw - 0.12;
  const yb = gl.belt + 0.04, yt = gl.roof - 0.02;
  const fb = surfaceZ(spec, yb, gl.beltFront) + 0.012, ft = surfaceZ(spec, yt, gl.roofFront) + 0.012;
  b.quad([-wb, yb, fb], [wb, yb, fb], [wf, yt, ft], [-wf, yt, ft], [0, 0.6, 0.8]);
  const yr = Math.min(yt, gl.roof - 0.08); // rear glass stops where the roof starts to curve over
  const rb = surfaceZ(spec, yb, gl.beltRear) - 0.012, rt = surfaceZ(spec, yr, gl.roofRear) - 0.012;
  b.quad([wb, yb, rb], [-wb, yb, rb], [-wf, yr, rt], [wf, yr, rt], [0, 0.3, -0.95]);
}

export function wheelGeometries() {
  const tyre = new THREE.CylinderGeometry(1, 1, 1, 18, 1);
  tyre.rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(1, 1, 1, 10, 1);
  rim.rotateZ(Math.PI / 2);
  return { tyre, rim };
}

/**
 * Merged single-material geometry for an abandoned car (vertex colours: body white so the instance
 * colour paints it; glass, tyres and trim darkened).
 */
const wreckCache = new Map();
export function wreckGeometry(type, flat = false) {
  const key = `${type}:${flat}`;
  if (wreckCache.has(key)) return wreckCache.get(key);
  const spec = CAR_SPECS[type];
  const b = new GeoBuilder();
  const sink = flat ? 0.1 : 0;
  b.add(carBodyGeometry(type), mat4(0, -sink, 0), [1, 1, 1]);
  const glass = new GeoBuilder();
  addGlass(glass, spec);
  b.add(glass.build(), mat4(0, -sink, 0), [0.07, 0.08, 0.09]);
  const { tyre, rim } = wheelGeometries();
  for (const z of spec.wheels) for (const side of [-1, 1]) {
    const x = side * (spec.width / 2 - 0.12);
    b.add(tyre, mat4(x, spec.wheelR - sink, z, 0, 0, 0, 0.22, spec.wheelR * (flat ? 0.82 : 1), spec.wheelR), [0.05, 0.05, 0.05]);
    b.add(rim, mat4(x + side * 0.02, spec.wheelR - sink, z, 0, 0, 0, 0.2, spec.wheelR * 0.55, spec.wheelR * 0.55), [0.35, 0.33, 0.3]);
  }
  // Bumpers and lights
  const L = spec.length / 2;
  b.box(0, 0.5 - sink, L - 0.02, spec.width - 0.1, 0.2, 0.14, { tint: [0.15, 0.15, 0.15] });
  b.box(0, 0.5 - sink, -L + 0.02, spec.width - 0.1, 0.2, 0.14, { tint: [0.15, 0.15, 0.15] });
  for (const side of [-1, 1]) {
    b.box(side * (spec.width / 2 - 0.3), 0.75 - sink, surfaceZ(spec, 0.75, spec.length / 2) - 0.01, 0.36, 0.14, 0.06, { tint: [0.55, 0.55, 0.5] });
    b.box(side * (spec.width / 2 - 0.25), 0.82 - sink, surfaceZ(spec, 0.82, -spec.length / 2) + 0.01, 0.3, 0.14, 0.06, { tint: [0.4, 0.06, 0.05] });
  }
  if (spec.bed) {
    // Open pickup bed interior
    b.box(0, 0.98, -1.6, spec.width - 0.3, 0.12, 1.75, { tint: [0.2, 0.2, 0.2] });
  }
  const g = b.build();
  wreckCache.set(key, g);
  return g;
}

/** Detailed model for the player's car: returns a Group with named parts for animation. */
export function buildPlayerCarModel(materials) {
  const type = 'hatch';
  const spec = CAR_SPECS[type];
  const root = new THREE.Group();
  root.name = 'playerCar';
  const body = new THREE.Mesh(carBodyGeometry(type).clone(), materials.get('carPaint'));
  body.castShadow = true; body.receiveShadow = true;
  body.name = 'body';
  root.add(body);

  const glassB = new GeoBuilder();
  addGlass(glassB, spec);
  const glass = new THREE.Mesh(glassB.build(), materials.get('carGlass'));
  glass.name = 'glass';
  root.add(glass);

  // Trim: bumpers, grille, mirrors, roof rack, plates (dark plastic / metal)
  const trim = new GeoBuilder();
  const L = spec.length / 2, hw = spec.width / 2;
  trim.box(0, 0.45, surfaceZ(spec, 0.45, spec.length / 2) - 0.02, spec.width - 0.05, 0.24, 0.16, { tint: [0.14, 0.14, 0.14] });
  trim.box(0, 0.45, surfaceZ(spec, 0.45, -spec.length / 2) + 0.02, spec.width - 0.05, 0.24, 0.16, { tint: [0.14, 0.14, 0.14] });
  trim.box(0, 0.64, surfaceZ(spec, 0.64, spec.length / 2) - 0.012, 0.66, 0.1, 0.05, { tint: [0.06, 0.06, 0.06] }); // grille
  trim.box(0, 0.42, surfaceZ(spec, 0.45, spec.length / 2) + 0.065, 0.5, 0.12, 0.02, { tint: [0.85, 0.85, 0.8] }); // plate
  trim.box(0, 0.64, surfaceZ(spec, 0.64, -spec.length / 2) - 0.004, 0.5, 0.12, 0.02, { tint: [0.85, 0.85, 0.8] });
  for (const side of [-1, 1]) {
    trim.box(side * (hw + 0.08), 1.08, 0.82, 0.14, 0.1, 0.16, { tint: [0.12, 0.12, 0.12] }); // mirrors
    trim.box(side * (hw - 0.02), 0.55, -0.15, 0.04, 0.07, 2.2, { tint: [0.1, 0.1, 0.1] }); // side rub strip
    // Roof rack rails
    trim.box(side * 0.55, 1.53, -0.6, 0.05, 0.05, 1.7, { tint: [0.2, 0.2, 0.2] });
  }
  for (const z of [-1.3, -0.6, 0.1]) trim.box(0, 1.56, z, 1.2, 0.04, 0.05, { tint: [0.2, 0.2, 0.2] });
  // Mud flaps
  for (const side of [-1, 1]) trim.box(side * (hw - 0.15), 0.22, -1.62, 0.28, 0.3, 0.02, { tint: [0.08, 0.08, 0.08] });
  const trimMesh = new THREE.Mesh(trim.build(), materials.get('darkMetal'));
  trimMesh.castShadow = true;
  root.add(trimMesh);

  // Roof cargo: spare tyre and a jerry can strapped on the rack
  const cargo = new THREE.Group();
  const { tyre, rim } = wheelGeometries();
  const spare = new THREE.Mesh(tyre, materials.solid('rubber'));
  spare.scale.set(0.2, 0.32, 0.32); spare.rotation.z = Math.PI / 2; spare.position.set(-0.2, 1.68, -0.9);
  cargo.add(spare);
  const can = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.48), materials.solid('plastic', 0x6b1810));
  can.position.set(0.35, 1.7, -0.75);
  cargo.add(can);
  cargo.traverse((o) => { o.castShadow = true; });
  root.add(cargo);

  // Lights (separate materials so we can switch them)
  const mkLens = (w, h, x, y, z, color) => {
    const m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0, roughness: 0.2, metalness: 0.1 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), m);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };
  const lights = {
    headL: mkLens(0.34, 0.12, -0.55, 0.7, surfaceZ(spec, 0.7, spec.length / 2) - 0.012, 0xfff3d8),
    headR: mkLens(0.34, 0.12, 0.55, 0.7, surfaceZ(spec, 0.7, spec.length / 2) - 0.012, 0xfff3d8),
    tailL: mkLens(0.26, 0.16, -0.6, 0.9, surfaceZ(spec, 0.9, -spec.length / 2) + 0.012, 0xb01810),
    tailR: mkLens(0.26, 0.16, 0.6, 0.9, surfaceZ(spec, 0.9, -spec.length / 2) + 0.012, 0xb01810),
    indFL: mkLens(0.12, 0.07, -0.8, 0.6, surfaceZ(spec, 0.6, spec.length / 2) - 0.012, 0xff9a1a),
    indFR: mkLens(0.12, 0.07, 0.8, 0.6, surfaceZ(spec, 0.6, spec.length / 2) - 0.012, 0xff9a1a),
    indRL: mkLens(0.12, 0.08, -0.62, 0.76, surfaceZ(spec, 0.76, -spec.length / 2) + 0.012, 0xff9a1a),
    indRR: mkLens(0.12, 0.08, 0.62, 0.76, surfaceZ(spec, 0.76, -spec.length / 2) + 0.012, 0xff9a1a),
    revL: mkLens(0.12, 0.07, -0.3, 0.9, surfaceZ(spec, 0.9, -spec.length / 2) + 0.012, 0xf0f0ff)
  };

  // Wheels with pivots: steer pivot > spin mesh
  const wheels = [];
  const tyreMat = materials.solid('rubber'), rimMat = materials.solid('chrome');
  for (const z of [spec.wheels[1], spec.wheels[0]]) for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * (hw - 0.14), spec.wheelR, z);
    const spin = new THREE.Group();
    const t = new THREE.Mesh(tyre, tyreMat); t.scale.set(0.22, spec.wheelR, spec.wheelR); t.castShadow = true;
    const r = new THREE.Mesh(rim, rimMat); r.scale.set(0.225, spec.wheelR * 0.6, spec.wheelR * 0.6);
    // Spokes so rotation is visible
    const spokes = new THREE.Mesh(new THREE.BoxGeometry(0.23, spec.wheelR * 1.05, 0.06), materials.solid('darkMetal'));
    const spokes2 = spokes.clone(); spokes2.rotation.x = Math.PI / 2;
    spin.add(t, r, spokes, spokes2);
    pivot.add(spin);
    root.add(pivot);
    wheels.push({ pivot, spin, side, front: z > 0, baseY: spec.wheelR });
  }

  // Cockpit (seen in the interior camera): dashboard, steering wheel, seats, pillars, roof liner.
  const cabin = new GeoBuilder();
  const gl = spec.glass;
  cabin.box(0, 0.86, gl.beltFront - 0.22, spec.width - 0.3, 0.2, 0.5, { tint: [1.5, 1.42, 1.32] }); // dash
  cabin.box(0, gl.belt, gl.beltFront - 0.12, spec.width - 0.3, 0.14, 0.32, { tint: [1.2, 1.15, 1.08] }); // dash top / cowl up to the windscreen base
  cabin.box(-0.38, 0.99, gl.beltFront - 0.36, 0.46, 0.08, 0.2, { tint: [0.8, 0.8, 0.8] }); // binnacle
  for (const side of [-1, 1]) {
    cabin.box(side * 0.38, 0.55, -0.35, 0.52, 0.14, 0.55, { tint: [3.4, 2.9, 2.4] }); // seat base
    cabin.box(side * 0.38, 0.9, -0.62, 0.5, 0.65, 0.12, { tint: [3.4, 2.9, 2.4], rotY: 0 }); // seat back
    cabin.box(side * (hw - 0.08), 0.75, 0.1, 0.06, 0.4, 1.6, { tint: [2.4, 2.25, 2.1] }); // door card
  }
  cabin.box(0, 0.55, -1.4, spec.width - 0.3, 0.14, 0.6, { tint: [3.4, 2.9, 2.4] }); // rear bench
  cabin.box(0, 0.78, -1.62, spec.width - 0.3, 0.5, 0.1, { tint: [3.4, 2.9, 2.4] });
  cabin.flat(-hw + 0.15, gl.roofRear, hw - 0.15, gl.roofFront, gl.roof - 0.08, { down: true, tint: [6.5, 6.2, 5.6] }); // roof liner
  const cabinMesh = new THREE.Mesh(cabin.build(), materials.get('carInterior'));
  cabinMesh.name = 'cabin';
  root.add(cabinMesh);
  // A-pillars (visible from the inside)
  const pillarMat = materials.solid('carInterior');
  for (const side of [-1, 1]) {
    const len = Math.hypot(gl.roofFront - gl.beltFront, gl.roof - gl.belt);
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, len, 0.08), pillarMat);
    p.position.set(side * (hw - 0.14), (gl.roof + gl.belt) / 2, (gl.roofFront + gl.beltFront) / 2);
    p.rotation.x = -Math.atan2(gl.beltFront - gl.roofFront, gl.roof - gl.belt);
    root.add(p);
  }
  // Steering wheel
  const steer = new THREE.Group();
  steer.position.set(-0.38, 1.0, gl.beltFront - 0.62);
  steer.rotation.x = -0.45;
  const rimG = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.022, 6, 20), materials.solid('carInterior'));
  const hub = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.03), materials.solid('carInterior'));
  const hub2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.18, 0.03), materials.solid('carInterior')); hub2.position.y = -0.09;
  steer.add(rimG, hub, hub2);
  root.add(steer);

  // Gauge glow (night readability inside)
  const gauge = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.11), new THREE.MeshBasicMaterial({ color: 0x8fe0ff, transparent: true, opacity: 0.0 }));
  gauge.position.set(-0.38, 1.06, gl.beltFront - 0.495); gauge.rotation.x = -0.35;
  root.add(gauge);

  // Windscreen rain overlay + wipers (animated by the Car entity)
  const wsMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { map: { value: materials.t.droplets.map }, uRain: { value: 0 }, uTime: { value: 0 }, uWiper: { value: 0 }, uWiperOn: { value: 0 } },
    vertexShader: 'varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      uniform sampler2D map; uniform float uRain; uniform float uTime; uniform float uWiper; uniform float uWiperOn;
      varying vec2 vUv; varying vec3 vP;
      void main(){
        vec4 d = texture2D(map, vUv * vec2(2.0, 1.2) + vec2(0.0, uTime * 0.01));
        // Angle of this fragment around the wiper pivots (bottom centre-left / centre-right)
        float a1 = atan(vUv.y + 0.05, vUv.x - 0.12);
        float a2 = atan(vUv.y + 0.05, vUv.x - 0.55);
        float w = uWiper; // wiper sweep angle mapped 0..1 = PI..0
        float s1 = abs(a1 - mix(3.0, 0.25, w)); float s2 = abs(a2 - mix(3.0, 0.25, w));
        float wiped = uWiperOn * (smoothstep(0.35, 0.0, s1) + smoothstep(0.35, 0.0, s2));
        float a = d.a * uRain * (1.0 - clamp(wiped, 0.0, 1.0)) * 0.85;
        gl_FragColor = vec4(d.rgb * 0.8, a);
      }`
  });
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(spec.width - 0.3, Math.hypot(gl.roofFront - gl.beltFront, gl.roof - gl.belt) - 0.05), wsMat);
  ws.position.set(0, (gl.roof + gl.belt) / 2 + 0.005, (gl.roofFront + gl.beltFront) / 2 - 0.02);
  ws.rotation.x = -(Math.PI / 2 - Math.atan2(gl.roof - gl.belt, gl.beltFront - gl.roofFront));
  ws.visible = false;
  ws.renderOrder = 5;
  root.add(ws);
  const wipers = [];
  for (const x of [-0.5, 0.12]) {
    const piv = new THREE.Group();
    piv.position.set(x, gl.belt + 0.06, gl.beltFront + 0.02);
    piv.rotation.x = ws.rotation.x;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.015, 0.02), materials.solid('darkMetal'));
    arm.position.x = 0.31;
    piv.add(arm);
    root.add(piv);
    wipers.push(piv);
  }

  // Headlight spot target helper (the Car entity attaches a SpotLight)
  return { root, body, glass, lights, wheels, steer, cabin: cabinMesh, gauge, windscreen: ws, wipers, cargo, spec };
}
