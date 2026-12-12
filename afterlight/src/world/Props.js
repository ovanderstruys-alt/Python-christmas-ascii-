// Procedural prop geometry library. Every prop is a map { materialName: BufferGeometry } in local space
// (origin on the ground, +Z forward) so it can be merged into chunk batches or used for instancing.
import * as THREE from 'three';
import { GeoBuilder } from './GeoBuilder.js';

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const V = new THREE.Vector3();
const S = new THREE.Vector3();

export function mat4(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  E.set(rx, ry, rz);
  Q.setFromEuler(E);
  V.set(x, y, z);
  S.set(sx, sy, sz);
  return new THREE.Matrix4().compose(V, Q, S);
}

const geoCache = new Map();
function cachedGeo(key, fn) {
  if (!geoCache.has(key)) geoCache.set(key, fn());
  return geoCache.get(key);
}
const CYL = (seg) => cachedGeo(`cyl${seg}`, () => new THREE.CylinderGeometry(1, 1, 1, seg, 1));
const CONE = (seg) => cachedGeo(`cone${seg}`, () => new THREE.CylinderGeometry(0.0, 1, 1, seg, 1));
const SPHERE = (d) => cachedGeo(`ico${d}`, () => new THREE.IcosahedronGeometry(1, d));
const TORUS = () => cachedGeo('torus', () => new THREE.TorusGeometry(1, 0.38, 8, 14));

export function cyl(b, x, y, z, r, h, seg = 8, tint, rx = 0, ry = 0, rz = 0, r2 = null) {
  if (r2 !== null) {
    const g = cachedGeo(`cylT${seg}_${(r2 / r).toFixed(2)}`, () => new THREE.CylinderGeometry(r2 / r, 1, 1, seg, 1));
    b.add(g, mat4(x, y, z, rx, ry, rz, r, h, r), tint);
  } else b.add(CYL(seg), mat4(x, y, z, rx, ry, rz, r, h, r), tint);
}
export function cone(b, x, y, z, r, h, seg = 8, tint, rx = 0, ry = 0, rz = 0) { b.add(CONE(seg), mat4(x, y, z, rx, ry, rz, r, h, r), tint); }
export function blob(b, x, y, z, sx, sy, sz, tint, d = 1, ry = 0) { b.add(SPHERE(d), mat4(x, y, z, 0, ry, 0, sx, sy, sz), tint); }

class PropSet {
  constructor() { this.b = {}; }
  g(name) { return (this.b[name] ||= new GeoBuilder()); }
  build() {
    const out = {};
    for (const [k, b] of Object.entries(this.b)) if (!b.empty) out[k] = b.build();
    return out;
  }
}

const gray = (v) => [v, v, v];

// ------------------------------------------------------------------------------------------------
const BUILDERS = {
  streetLight(p) {
    const m = p.g('darkMetal');
    cyl(m, 0, 3.5, 0, 0.09, 7, 8, gray(0.8), 0, 0, 0, 0.06);
    cyl(m, 0, 0.3, 0, 0.16, 0.6, 8, gray(0.7));
    m.box(0, 6.95, 0.9, 0.08, 0.08, 1.8, { tint: gray(0.8) });
    m.box(0, 6.88, 1.75, 0.34, 0.16, 0.6, { tint: gray(0.6) });
    p.g('lens').box(0, 6.79, 1.75, 0.26, 0.03, 0.46, { tint: gray(1) });
  },
  lampPost(p) {
    const m = p.g('darkMetal');
    cyl(m, 0, 1.8, 0, 0.07, 3.6, 8, gray(0.7));
    cyl(m, 0, 0.2, 0, 0.14, 0.4, 8, gray(0.6));
    blob(p.g('lens'), 0, 3.75, 0, 0.22, 0.25, 0.22, gray(1), 1);
  },
  trafficLight(p) {
    const m = p.g('darkMetal');
    cyl(m, 0, 2.8, 0, 0.1, 5.6, 8, gray(0.7));
    m.box(2.2, 5.4, 0, 4.4, 0.12, 0.12, { tint: gray(0.7) });
    m.box(3.8, 4.85, 0, 0.36, 1.05, 0.3, { tint: gray(0.35) });
    const l = p.g('trafficLens');
    for (let k = 0; k < 3; k++) l.box(3.8, 5.2 - k * 0.33, 0.16, 0.2, 0.2, 0.02, { tint: [[0.35, 0.08, 0.06], [0.4, 0.28, 0.05], [0.07, 0.3, 0.12]][k] });
  },
  stopSign(p) {
    cyl(p.g('darkMetal'), 0, 1.25, 0, 0.035, 2.5, 6, gray(0.8));
    const s = p.g('streetSigns');
    s.quad([-0.38, 2.05, 0.04], [0.38, 2.05, 0.04], [0.38, 2.81, 0.04], [-0.38, 2.81, 0.04], [0, 0, 1], [[0, 0.5], [0.5, 0.5], [0.5, 1], [0, 1]]);
    s.quad([0.38, 2.05, 0.03], [-0.38, 2.05, 0.03], [-0.38, 2.81, 0.03], [0.38, 2.81, 0.03], [0, 0, -1], [[0.6, 0.6], [0.6, 0.6], [0.6, 0.6], [0.6, 0.6]], gray(0.5));
  },
  warningSign(p) {
    cyl(p.g('darkMetal'), 0, 1.25, 0, 0.035, 2.5, 6, gray(0.8));
    const s = p.g('streetSigns');
    s.quad([-0.4, 1.9, 0.04], [0.4, 1.9, 0.04], [0.4, 2.7, 0.04], [-0.4, 2.7, 0.04], [0, 0, 1], [[0.5, 0.5], [1, 0.5], [1, 1], [0.5, 1]]);
  },
  bench(p) {
    const w = p.g('wood');
    for (let k = 0; k < 3; k++) w.box(0, 0.48, -0.18 + k * 0.17, 1.8, 0.05, 0.13, { tint: [0.8, 0.7, 0.6] });
    for (let k = 0; k < 2; k++) w.box(0, 0.75 + k * 0.17, -0.3, 1.8, 0.12, 0.04, { tint: [0.8, 0.7, 0.6] });
    const m = p.g('darkMetal');
    for (const x of [-0.75, 0.75]) { m.box(x, 0.24, 0, 0.06, 0.48, 0.5, { tint: gray(0.6) }); m.box(x, 0.65, -0.3, 0.05, 0.6, 0.05, { tint: gray(0.6) }); }
  },
  hydrant(p) {
    const m = p.g('plastic');
    const red = [0.55, 0.12, 0.08];
    cyl(m, 0, 0.35, 0, 0.13, 0.7, 10, red);
    blob(m, 0, 0.72, 0, 0.14, 0.12, 0.14, red, 1);
    cyl(m, 0, 0.5, 0, 0.06, 0.4, 6, red, 0, 0, Math.PI / 2);
    cyl(m, 0, 0.04, 0, 0.18, 0.08, 10, red);
  },
  trashcanStatic(p) {
    const m = p.g('darkMetal');
    cyl(m, 0, 0.45, 0, 0.3, 0.9, 12, [0.35, 0.4, 0.33]);
    cyl(m, 0, 0.92, 0, 0.32, 0.05, 12, [0.3, 0.33, 0.3]);
  },
  mailbox(p) {
    const m = p.g('plastic');
    const blue = [0.12, 0.2, 0.4];
    m.box(0, 0.75, 0, 0.5, 0.9, 0.45, { tint: blue });
    cyl(m, 0, 1.2, 0, 0.25, 0.45, 10, blue, 0, 0, Math.PI / 2);
    m.box(0, 0.15, 0, 0.08, 0.3, 0.08, { tint: gray(0.2) });
  },
  busStop(p) {
    const m = p.g('darkMetal');
    for (const x of [-1.6, 1.6]) for (const z of [-0.6, 0.6]) m.box(x, 1.25, z, 0.07, 2.5, 0.07, { tint: gray(0.6) });
    m.box(0, 2.53, 0, 3.4, 0.08, 1.5, { tint: gray(0.5) });
    p.g('windowGlass').box(0, 1.35, -0.62, 3.2, 1.9, 0.02, {});
    const w = p.g('wood');
    w.box(0, 0.48, -0.35, 2.6, 0.06, 0.4, { tint: [0.7, 0.6, 0.5] });
    m.box(-1.2, 0.24, -0.35, 0.05, 0.48, 0.35, {}); m.box(1.2, 0.24, -0.35, 0.05, 0.48, 0.35, {});
  },
  rubble(p, rng) {
    const c = p.g('concrete');
    const n = 5 + Math.floor(rng() * 5);
    for (let k = 0; k < n; k++) {
      const s = 0.2 + rng() * 0.6;
      c.box((rng() - 0.5) * 1.8, s * 0.35, (rng() - 0.5) * 1.8, s * (0.8 + rng()), s * 0.7, s * (0.8 + rng()), { rotY: rng() * 3, uvScale: 1.5, tint: gray(0.75 + rng() * 0.25) });
    }
    const r = p.g('darkMetal');
    for (let k = 0; k < 2; k++) cyl(r, (rng() - 0.5) * 1.5, 0.2, (rng() - 0.5) * 1.5, 0.02, 1.4, 4, [0.4, 0.25, 0.15], 0.2, rng() * 3, Math.PI / 2 - 0.15);
  },
  trashbags(p, rng) {
    const m = p.g('plastic');
    for (let k = 0; k < 4; k++) blob(m, (rng() - 0.5) * 1.2, 0.25, (rng() - 0.5) * 1.2, 0.35, 0.3, 0.32, gray(0.08 + rng() * 0.06), 1, rng() * 3);
  },
  boxes(p, rng) {
    const m = p.g('plastic');
    for (let k = 0; k < 3; k++) {
      const s = 0.35 + rng() * 0.3;
      m.box((rng() - 0.5) * 1.1, s / 2 + (k === 2 ? 0.4 : 0), (rng() - 0.5) * 1.1, s, s * 0.8, s * 1.1, { rotY: rng() * 2, tint: [0.55, 0.42, 0.28] });
    }
  },
  dumpster(p) {
    const m = p.g('metal');
    const green = [0.35, 0.5, 0.38];
    m.box(0, 0.7, 0, 2.0, 1.2, 1.2, { tint: green, uvScale: 1.2 });
    m.box(0, 1.33, -0.05, 2.05, 0.06, 1.3, { tint: [0.25, 0.3, 0.26], rotY: 0 });
    const r = p.g('rubber');
    for (const x of [-0.8, 0.8]) for (const z of [-0.45, 0.45]) cyl(r, x, 0.08, z, 0.08, 0.06, 6, gray(1), Math.PI / 2);
  },
  sandbags(p) {
    const m = p.g('sandbag');
    for (let row = 0; row < 3; row++) for (let k = 0; k < 6 - row; k++) {
      blob(m, -1.4 + k * 0.56 + row * 0.28, 0.16 + row * 0.28, 0, 0.3, 0.15, 0.22, gray(0.9 + (k % 2) * 0.1), 1);
    }
  },
  barrier(p) {
    const shape = new THREE.Shape([new THREE.Vector2(-0.3, 0), new THREE.Vector2(0.3, 0), new THREE.Vector2(0.12, 0.3), new THREE.Vector2(0.1, 0.82), new THREE.Vector2(-0.1, 0.82), new THREE.Vector2(-0.12, 0.3)]);
    const g = cachedGeo('jersey', () => new THREE.ExtrudeGeometry(shape, { depth: 3, bevelEnabled: false }));
    p.g('concrete').add(g, mat4(-1.5, 0, 0, 0, Math.PI / 2, 0), gray(0.9));
  },
  // ---- dynamic props
  cone(p) {
    const m = p.g('plastic');
    cone(m, 0, 0.38, 0, 0.17, 0.7, 10, [0.85, 0.3, 0.06]);
    m.box(0, 0.02, 0, 0.42, 0.04, 0.42, { tint: [0.75, 0.25, 0.05] });
    cyl(m, 0, 0.42, 0, 0.1, 0.07, 10, gray(0.9), 0, 0, 0, 0.12);
  },
  barrel(p) {
    const m = p.g('rust');
    cyl(m, 0, 0.45, 0, 0.3, 0.9, 14, gray(1));
    for (const y of [0.25, 0.65]) cyl(m, 0, y, 0, 0.31, 0.04, 14, gray(0.8));
  },
  trashcan(p) {
    const m = p.g('metal');
    cyl(m, 0, 0.38, 0, 0.26, 0.76, 12, gray(1));
    cyl(m, 0, 0.78, 0, 0.28, 0.05, 12, gray(0.8));
  },
  tire(p) {
    p.g('rubber').add(TORUS(), mat4(0, 0.13, 0, Math.PI / 2, 0, 0, 0.3, 0.3, 0.36), gray(1));
  },
  pallet(p) {
    const w = p.g('wood');
    for (let k = 0; k < 5; k++) w.box(-0.48 + k * 0.24, 0.13, 0, 0.14, 0.03, 1.2, { tint: [0.85, 0.75, 0.6] });
    for (const z of [-0.5, 0, 0.5]) w.box(0, 0.06, z, 1.2, 0.1, 0.12, { tint: [0.7, 0.6, 0.5] });
  },
  trashbag(p) {
    blob(p.g('plastic'), 0, 0.26, 0, 0.34, 0.3, 0.3, gray(0.09), 1);
  },
  crate(p) {
    const w = p.g('wood');
    w.box(0, 0.35, 0, 0.7, 0.7, 0.7, { tint: [0.8, 0.68, 0.5], uvScale: 0.7 });
  },
  jerrycan(p) {
    const m = p.g('plastic');
    m.box(0, 0.24, 0, 0.18, 0.44, 0.34, { tint: [0.6, 0.12, 0.08] });
    m.box(0, 0.5, 0.05, 0.05, 0.06, 0.18, { tint: [0.5, 0.1, 0.06] });
  }
};

/** Build (and cache) a prop's geometries. Random variants use a seeded generator. */
export function propGeometry(type, variant = 0) {
  return cachedGeo(`prop_${type}_${variant}`, () => {
    const p = new PropSet();
    let s = (variant + 1) * 9301;
    const rng = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    BUILDERS[type](p, rng);
    return p.build();
  });
}

/** Collision footprint for props: [kind, a, b] -> circle radius or box half extents, and height. */
export const PROP_COLLIDERS = {
  streetLight: ['circle', 0.15, 7], lampPost: ['circle', 0.15, 3.6], trafficLight: ['circle', 0.15, 5.6],
  stopSign: ['circle', 0.06, 2.6], warningSign: ['circle', 0.06, 2.6], bench: ['box', 0.9, 0.3, 0.9],
  hydrant: ['circle', 0.2, 0.8], trashcanStatic: ['circle', 0.32, 1], mailbox: ['box', 0.26, 0.24, 1.4],
  busStop: ['box', 1.7, 0.7, 2.6], rubble: ['circle', 0.9, 0.6], trashbags: ['circle', 0.6, 0.5], boxes: ['circle', 0.5, 0.8],
  dumpster: ['box', 1.0, 0.6, 1.4], sandbags: ['box', 1.6, 0.3, 0.9], barrier: ['box', 1.5, 0.3, 0.82]
};

export const DYNAMIC_PROPS = {
  cone: { r: 0.22, mass: 4, h: 0.75 },
  barrel: { r: 0.31, mass: 60, h: 0.9 },
  trashcan: { r: 0.27, mass: 15, h: 0.8 },
  tire: { r: 0.32, mass: 10, h: 0.26 },
  pallet: { r: 0.6, mass: 20, h: 0.15 },
  trashbag: { r: 0.33, mass: 6, h: 0.55 },
  crate: { r: 0.42, mass: 25, h: 0.7 }
};
