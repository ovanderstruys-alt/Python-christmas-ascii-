// Trees, bushes and grass.
// Trees/bushes use InstanceFields: instanced meshes with a detailed near LOD and a cheap far LOD that are
// refilled from a spatial grid as the camera moves (distance culling + LOD + instancing).
// Grass is streamed procedurally in 8 m cells around the camera, placed only on grassy ground.
import * as THREE from 'three';
import { GeoBuilder } from './GeoBuilder.js';
import { mat4 } from './Props.js';
import { RNG } from '../core/Random.js';
import { SURF, locate, CITY } from './CityGenerator.js';
import { hash2 } from '../core/math.js';

// ------------------------------------------------------------------------------------------------
// Geometry generators
// ------------------------------------------------------------------------------------------------
function jitter(geo, amt, seed, scaleUV = 1) {
  const p = geo.attributes.position;
  const r = new RNG(seed);
  // Displace shared positions consistently (hash by rounded position) to keep the surface closed.
  const cache = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let d = cache.get(k);
    if (!d) { d = [r.range(-amt, amt), r.range(-amt, amt) * 0.6, r.range(-amt, amt)]; cache.set(k, d); }
    p.setXYZ(i, p.getX(i) + d[0], p.getY(i) + d[1], p.getZ(i) + d[2]);
  }
  if (scaleUV !== 1 && geo.attributes.uv) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * scaleUV, uv.getY(i) * scaleUV); }
  geo.computeVertexNormals();
  return geo;
}

function shade(geo, base, { dark = 0.55, height = 8, variation = 0.12, seed = 1 } = {}) {
  // Vertex colours: darker toward the bottom/inside of the canopy (cheap ambient occlusion).
  const p = geo.attributes.position, n = geo.attributes.normal;
  const col = new Float32Array(p.count * 3);
  const r = new RNG(seed);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const up = n ? n.getY(i) * 0.5 + 0.5 : 1;
    const k = (dark + (1 - dark) * Math.min(1, Math.max(0, y / height))) * (0.75 + up * 0.35) * (1 + r.range(-variation, variation));
    col[i * 3] = base[0] * k; col[i * 3 + 1] = base[1] * k; col[i * 3 + 2] = base[2] * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function trunk(b, h, r0, r1, seg, lean = 0, seed = 1) {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg, 3);
  g.translate(0, h / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + lean * (y / h) * (y / h)); }
  shade(g, [0.42, 0.36, 0.3], { dark: 0.6, height: h, seed });
  b.add(g, new THREE.Matrix4());
}

const _cu = new THREE.Vector3(), _cv = new THREE.Vector3(), _cn = new THREE.Vector3(), _cp = new THREE.Vector3();

/**
 * Double-sided alpha card. Corners from centre c with half-axes u, v. Both faces share a soft
 * "volumetric" normal n so foliage lights like a canopy rather than flat planes.
 */
function card(b, c, u, v, n, col, uv = [0, 0, 1, 1]) {
  const P = [
    [c.x - u.x - v.x, c.y - u.y - v.y, c.z - u.z - v.z, uv[0], uv[1]],
    [c.x + u.x - v.x, c.y + u.y - v.y, c.z + u.z - v.z, uv[2], uv[1]],
    [c.x + u.x + v.x, c.y + u.y + v.y, c.z + u.z + v.z, uv[2], uv[3]],
    [c.x - u.x + v.x, c.y - u.y + v.y, c.z - u.z + v.z, uv[0], uv[3]]
  ];
  const base = b.v;
  for (const p of P) b.vertex(p[0], p[1], p[2], n.x, n.y, n.z, p[3], p[4], col[0], col[1], col[2]);
  b.i.push(base, base + 1, base + 2, base, base + 2, base + 3, base, base + 2, base + 1, base, base + 3, base + 2);
}

function randomUnit(r, out) {
  const z = r.range(-1, 1), a = r.range(0, Math.PI * 2), s = Math.sqrt(1 - z * z);
  return out.set(Math.cos(a) * s, z, Math.sin(a) * s);
}

/** Fill an ellipsoid canopy with randomly oriented leaf-cluster cards. */
function canopyCards(b, r, center, rad, count, size, tint, canopyCenter, canopyR) {
  for (let k = 0; k < count; k++) {
    randomUnit(r, _cp);
    const d = Math.cbrt(r.range(0.15, 1));
    const pos = new THREE.Vector3(center.x + _cp.x * rad.x * d, center.y + _cp.y * rad.y * d, center.z + _cp.z * rad.z * d);
    // card plane: random normal, then two perpendicular axes
    randomUnit(r, _cn);
    _cu.set(0, 1, 0).cross(_cn);
    if (_cu.lengthSq() < 1e-3) _cu.set(1, 0, 0);
    _cu.normalize();
    _cv.copy(_cn).cross(_cu).normalize();
    const sz = size * r.range(0.75, 1.2) * 0.5;
    _cu.multiplyScalar(sz); _cv.multiplyScalar(sz);
    const out = pos.clone().sub(canopyCenter);
    const dist = out.length() / canopyR;
    out.normalize();
    const n = out.multiplyScalar(0.85).add(new THREE.Vector3(0, 0.45, 0)).normalize();
    const shadeK = (0.45 + 0.55 * Math.min(1, dist)) * (0.8 + 0.3 * ((pos.y - (canopyCenter.y - canopyR)) / (canopyR * 2)));
    const v = r.range(0.9, 1.1);
    card(b, pos, _cu, _cv, n, [tint[0] * shadeK * v, tint[1] * shadeK * v, tint[2] * shadeK * v]);
  }
}

export function pineGeometry(detail) {
  const bark = new GeoBuilder(), leaves = new GeoBuilder();
  const r = new RNG(31);
  trunk(bark, 9.5, 0.28, 0.08, detail ? 7 : 4, 0.08, 3);
  const tiers = detail ? 9 : 5;
  const up = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < tiers; k++) {
    const t = k / (tiers - 1);
    const y = 1.8 + t * 8.6;
    const len = 3.1 * (1 - t * 0.82) + 0.4;
    const n = detail ? Math.max(5, Math.round(10 - t * 4)) : 5;
    const droop = 0.32 + (1 - t) * 0.2;
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2 + k * 0.9 + r.range(-0.2, 0.2);
      const rad = new THREE.Vector3(Math.cos(a) * Math.cos(droop), -Math.sin(droop), Math.sin(a) * Math.cos(droop));
      const tan = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      const w = len * 0.62 * (detail ? 1 : 1.3);
      const c = new THREE.Vector3(0, y, 0).addScaledVector(rad, len * 0.5);
      const u = tan.clone().multiplyScalar(w);
      const v = rad.clone().multiplyScalar(len * 0.5);
      const nrm = rad.clone().multiplyScalar(0.5).add(up).normalize();
      const sh = 0.55 + t * 0.45;
      card(leaves, c, u, v, nrm, [0.62 * sh, 0.72 * sh, 0.58 * sh]);
    }
  }
  // Tip
  for (let j = 0; j < 2; j++) {
    const a = j * Math.PI / 2;
    card(leaves, new THREE.Vector3(0, 11.0, 0), new THREE.Vector3(Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45), new THREE.Vector3(0, 0.9, 0), up, [0.7, 0.8, 0.65]);
  }
  return { bark: bark.build(), leaves: leaves.build(), leafMat: 'needles' };
}

export function broadleafGeometry(detail, variant = 0) {
  const bark = new GeoBuilder(), leaves = new GeoBuilder();
  const r = new RNG(77 + variant);
  trunk(bark, 3.8, 0.3, 0.16, detail ? 7 : 5, r.range(-0.3, 0.3), variant);
  const blobs = [];
  const nb = 5;
  for (let k = 0; k < nb; k++) {
    const a = (k / nb) * Math.PI * 2 + r.range(0, 0.6);
    const rad = k === 0 ? 0 : r.range(1.1, 1.9);
    const s = r.range(1.6, 2.3);
    blobs.push({ c: new THREE.Vector3(Math.cos(a) * rad, 5.2 + r.range(-0.6, 1.0) + (k === 0 ? 1.0 : 0), Math.sin(a) * rad), s });
  }
  // Branches from the trunk top to each blob
  for (const bl of blobs) {
    if (bl.c.x === 0 && bl.c.z === 0) continue;
    const from = new THREE.Vector3(0, 3.2, 0), to = bl.c.clone();
    const dir = to.clone().sub(from), L = dir.length();
    const g = new THREE.CylinderGeometry(0.05, 0.12, L, detail ? 5 : 3);
    g.translate(0, L / 2, 0);
    shade(g, [0.4, 0.34, 0.28], { dark: 0.8, height: 2 });
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    bark.add(g, new THREE.Matrix4().compose(from, q, new THREE.Vector3(1, 1, 1)));
  }
  const tint = [[0.78, 0.86, 0.66], [0.86, 0.9, 0.62], [0.95, 0.88, 0.58], [0.74, 0.84, 0.7]][variant % 4];
  const cc = new THREE.Vector3(0, 5.6, 0);
  for (const bl of blobs) {
    const rad = new THREE.Vector3(bl.s, bl.s * 0.8, bl.s);
    canopyCards(leaves, r, bl.c, rad, detail ? 18 : 5, detail ? 2.0 : 3.4, tint, cc, 3.4);
  }
  return { bark: bark.build(), leaves: leaves.build(), leafMat: 'foliage' };
}

export function deadTreeGeometry(detail) {
  const bark = new GeoBuilder();
  const r = new RNG(5);
  trunk(bark, 5.5, 0.3, 0.1, detail ? 6 : 4, 0.4, 9);
  const branch = (x, y, z, len, rad, ax, az, depth) => {
    const g = new THREE.CylinderGeometry(rad * 0.4, rad, len, 4);
    g.translate(0, len / 2, 0);
    shade(g, [0.38, 0.33, 0.29], { dark: 0.8, height: len });
    const m = mat4(x, y, z, ax, 0, az);
    bark.add(g, m);
    if (depth > 0 && detail) {
      const tip = new THREE.Vector3(0, len, 0).applyMatrix4(m);
      for (let k = 0; k < 2; k++) branch(tip.x, tip.y, tip.z, len * 0.6, rad * 0.5, ax + r.range(-0.6, 0.6), az + r.range(-0.6, 0.6), depth - 1);
    }
  };
  for (let k = 0; k < 4; k++) branch(0, 2.5 + k * 0.7, 0, r.range(1.6, 2.6), 0.1, r.range(-1, 1), r.range(-1, 1), 1);
  return { bark: bark.build(), leaves: null };
}

export function bushGeometry(detail) {
  const leaves = new GeoBuilder();
  const r = new RNG(12);
  const cc = new THREE.Vector3(0, 0.55, 0);
  canopyCards(leaves, r, cc, new THREE.Vector3(1.1, 0.6, 1.1), detail ? 16 : 6, detail ? 1.1 : 1.6, [0.72, 0.8, 0.6], cc, 1.1);
  return { bark: null, leaves: leaves.build(), leafMat: 'foliage' };
}

function grassClumpGeometry() {
  const b = new GeoBuilder();
  const r = new RNG(3);
  for (let k = 0; k < 9; k++) {
    const a = r.range(0, Math.PI * 2), d = r.range(0, 0.3);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const h = r.range(0.3, 0.75), w = r.range(0.035, 0.06);
    const ba = r.range(0, Math.PI), lean = r.range(0.05, 0.25);
    const cx = Math.cos(ba) * w, cz = Math.sin(ba) * w;
    const lx = Math.cos(a) * lean, lz = Math.sin(a) * lean;
    const c0 = [0.13, 0.19, 0.06], c1 = [0.3, 0.42, 0.12], c2 = [0.55, 0.62, 0.28];
    const base = b.v;
    b.vertex(x - cx, 0, z - cz, 0, 1, 0, 0, 0, ...c0);
    b.vertex(x + cx, 0, z + cz, 0, 1, 0, 1, 0, ...c0);
    b.vertex(x - cx * 0.6 + lx * 0.4, h * 0.55, z - cz * 0.6 + lz * 0.4, 0, 1, 0, 0, 0.5, ...c1);
    b.vertex(x + cx * 0.6 + lx * 0.4, h * 0.55, z + cz * 0.6 + lz * 0.4, 0, 1, 0, 1, 0.5, ...c1);
    b.vertex(x + lx, h, z + lz, 0, 1, 0, 0.5, 1, ...c2);
    b.i.push(base, base + 1, base + 3, base, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  return b.build();
}

function flowerGeometry() {
  const b = new GeoBuilder();
  const r = new RNG(8);
  for (let k = 0; k < 4; k++) {
    const x = r.range(-0.3, 0.3), z = r.range(-0.3, 0.3), h = r.range(0.3, 0.55);
    // stem
    const base = b.v;
    b.vertex(x - 0.01, 0, z, 0, 1, 0, 0, 0, 0.2, 0.3, 0.1); b.vertex(x + 0.01, 0, z, 0, 1, 0, 0, 0, 0.2, 0.3, 0.1); b.vertex(x, h, z, 0, 1, 0, 0, 0, 0.3, 0.4, 0.15);
    b.i.push(base, base + 1, base + 2);
    // head: small cross of two quads
    const s = 0.05;
    for (const [dx, dz] of [[s, 0], [0, s]]) {
      const v0 = b.v;
      b.vertex(x - dx, h - s * 0.3, z - dz, 0, 1, 0, 0, 0, 1, 0.85, 0.2);
      b.vertex(x + dx, h - s * 0.3, z + dz, 0, 1, 0, 0, 0, 1, 0.85, 0.2);
      b.vertex(x + dx, h + s, z + dz, 0, 1, 0, 0, 0, 1, 0.9, 0.35);
      b.vertex(x - dx, h + s, z - dz, 0, 1, 0, 0, 0, 1, 0.9, 0.35);
      b.i.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
    }
  }
  return b.build();
}

// ------------------------------------------------------------------------------------------------
// Instance fields
// ------------------------------------------------------------------------------------------------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

export class InstanceField {
  /**
   * lods: [{ parts: [{geometry, material}], maxDist, shadow }] near -> far
   * items: [{x, y, z, rot, s}]
   */
  constructor(parent, lods, items, cell = 40) {
    this.items = items;
    this.cell = cell;
    this.grid = new Map();
    for (const it of items) {
      const k = `${Math.floor(it.x / cell)},${Math.floor(it.z / cell)}`;
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(it);
    }
    this.lods = lods.map((l) => ({
      ...l,
      meshes: l.parts.filter((p) => p.geometry).map((p) => {
        const m = new THREE.InstancedMesh(p.geometry, p.material, Math.max(1, items.length));
        m.count = 0; m.frustumCulled = false;
        m.castShadow = !!l.shadow; m.receiveShadow = true;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        parent.add(m);
        return m;
      })
    }));
    this.lastPos = new THREE.Vector3(1e9, 0, 0);
    this.distScale = 1;
  }

  update(cam, force = false) {
    if (!force && cam.distanceToSquared(this.lastPos) < 16) return;
    this.lastPos.copy(cam);
    const maxD = this.lods[this.lods.length - 1].maxDist * this.distScale;
    const c = this.cell;
    const i0 = Math.floor((cam.x - maxD) / c), i1 = Math.floor((cam.x + maxD) / c);
    const j0 = Math.floor((cam.z - maxD) / c), j1 = Math.floor((cam.z + maxD) / c);
    const counts = this.lods.map(() => 0);
    const lim = this.lods.map((l) => (l.maxDist * this.distScale) ** 2);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const list = this.grid.get(`${i},${j}`);
      if (!list) continue;
      for (const it of list) {
        const dx = it.x - cam.x, dz = it.z - cam.z, d2 = dx * dx + dz * dz;
        let li = -1;
        for (let k = 0; k < lim.length; k++) if (d2 < lim[k]) { li = k; break; }
        if (li < 0) continue;
        _q.setFromAxisAngle(_up, it.rot);
        _p.set(it.x, it.y, it.z);
        _s.setScalar(it.s);
        _m.compose(_p, _q, _s);
        const idx = counts[li]++;
        for (const mesh of this.lods[li].meshes) { mesh.setMatrixAt(idx, _m); if (it.color) mesh.setColorAt(idx, it.color); }
      }
    }
    this.lods.forEach((l, k) => {
      for (const mesh of l.meshes) {
        mesh.count = counts[k];
        mesh.visible = counts[k] > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    });
  }

  setShadows(on) { this.lods[0].meshes.forEach((m) => { m.castShadow = on && !!this.lods[0].shadow; }); }
}

// ------------------------------------------------------------------------------------------------
export class Vegetation {
  constructor(world) {
    this.world = world;
    const mats = world.materials;
    this.group = new THREE.Group();
    this.group.name = 'vegetation';
    world.scene.add(this.group);
    const city = world.city;
    const ground = world.ground;
    const items = { pine: [], broadleaf: [[], [], [], []], dead: [], bush: [] };
    for (const t of city.trees) {
      const it = { x: t.x, z: t.z, y: ground.height(t.x, t.z) - 0.1, rot: t.rot, s: t.s };
      if (t.type === 'pine') items.pine.push(it);
      else if (t.type === 'dead') items.dead.push(it);
      else items.broadleaf[Math.floor(hash2(t.x * 10, t.z * 10) * 4)].push(it);
    }
    for (const bsh of city.bushes) items.bush.push({ x: bsh.x, z: bsh.z, y: ground.height(bsh.x, bsh.z), rot: bsh.rot, s: bsh.s });
    this.items = items;

    const bark = mats.get('bark');
    const leafMat = (g) => mats.get(g.leafMat || 'leaves');
    const mk = (near, far, list, nearDist, farDist) => new InstanceField(this.group, [
      { parts: [{ geometry: near.bark, material: bark }, { geometry: near.leaves, material: near.leaves ? leafMat(near) : null }], maxDist: nearDist, shadow: true },
      { parts: [{ geometry: far.bark, material: bark }, { geometry: far.leaves, material: far.leaves ? leafMat(far) : null }], maxDist: farDist, shadow: false }
    ], list);
    const q = world.quality;
    this.fields = [
      mk(pineGeometry(true), pineGeometry(false), items.pine, q.treeDetailDistance, q.viewDistance),
      mk(deadTreeGeometry(true), deadTreeGeometry(false), items.dead, q.treeDetailDistance, q.viewDistance * 0.8),
      mk(bushGeometry(true), bushGeometry(false), items.bush, q.treeDetailDistance * 0.7, q.viewDistance * 0.5)
    ];
    for (let v = 0; v < 4; v++) this.fields.push(mk(broadleafGeometry(true, v), broadleafGeometry(false, v), items.broadleaf[v], q.treeDetailDistance, q.viewDistance));

    // Tree trunk colliders
    for (const t of city.trees) world.physics.addCircle(t.x, t.z, t.type === 'pine' ? 0.32 * t.s : 0.36 * t.s, -1, 6, { type: 'tree' });

    // Grass
    this.grassGeo = grassClumpGeometry();
    this.flowerGeo = flowerGeometry();
    this.grassMat = mats.get('grassBlades');
    this.flowerMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.flowerMat.onBeforeCompile = this.grassMat.onBeforeCompile;
    this.flowerMat.customProgramCacheKey = this.grassMat.customProgramCacheKey;
    this.grassCap = 9000;
    this.grass = new THREE.InstancedMesh(this.grassGeo, this.grassMat, this.grassCap);
    this.grass.frustumCulled = false; this.grass.count = 0;
    this.grass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.grass.receiveShadow = true;
    this.flowers = new THREE.InstancedMesh(this.flowerGeo, this.flowerMat, 1500);
    this.flowers.frustumCulled = false; this.flowers.count = 0;
    this.group.add(this.grass, this.flowers);
    this.grassColor = new THREE.Color();
    this.grass.setColorAt(0, this.grassColor.setRGB(1, 1, 1));
    this.cellCache = new Map();
    this.lastCell = null;
    this.sample = { surface: 0 };
  }

  applyQuality(q, vegScale = 1) {
    this.grassRadius = q.grassRadius;
    this.grassDensity = q.grassDensity * vegScale;
    for (const f of this.fields) {
      f.lods[0].maxDist = q.treeDetailDistance;
      f.lods[1].maxDist = Math.min(q.viewDistance, this.world.viewDistance);
      f.setShadows(q.shadows);
      f.update(f.lastPos, true);
    }
    this.cellCache.clear();
    this.lastCell = null;
  }

  _cell(ci, cj) {
    const key = ci * 100000 + cj;
    let c = this.cellCache.get(key);
    if (c) return c;
    const ground = this.world.ground;
    const out = [];
    const n = Math.round(42 * this.grassDensity);
    for (let k = 0; k < n; k++) {
      const x = (ci + hash2(ci, cj, k * 3 + 1)) * 8, z = (cj + hash2(ci, cj, k * 3 + 2)) * 8;
      const y = ground.sample(x, z, this.sample);
      const sf = this.sample.surface;
      let keep = 0;
      if (sf === SURF.GRASS) keep = 1;
      else if (sf === SURF.DIRT) keep = 0.35;
      else if (sf === SURF.GRAVEL) keep = 0.25;
      else if (sf === SURF.CONCRETE || sf === SURF.ASPHALT) {
        // Weeds along curbs and in cracks
        const L = locate(x, z);
        if (L.inCity && L.road) {
          const e = Math.min(L.roadX ? Math.min(L.ux, CITY.road - L.ux) : 99, L.roadZ ? Math.min(L.uz, CITY.road - L.uz) : 99);
          keep = e < 0.9 ? 0.45 : 0.012;
        } else keep = 0.08;
      }
      if (hash2(ci * 7, cj * 13, k) > keep) continue;
      const r = hash2(ci, cj, k * 5 + 3);
      out.push(x, y - 0.02, z, r * Math.PI * 2, (0.7 + hash2(ci, cj, k * 7 + 4) * 0.8) * (sf === SURF.GRASS ? 1 : 0.55), hash2(ci, cj, k * 11 + 5));
    }
    c = new Float32Array(out);
    this.cellCache.set(key, c);
    if (this.cellCache.size > 900) this.cellCache.delete(this.cellCache.keys().next().value);
    return c;
  }

  updateGrass(cam) {
    const ci = Math.floor(cam.x / 8), cj = Math.floor(cam.z / 8);
    const key = `${ci},${cj}`;
    if (key === this.lastCell) return;
    this.lastCell = key;
    const R = Math.ceil(this.grassRadius / 8);
    let n = 0, nf = 0;
    const r2 = this.grassRadius * this.grassRadius;
    for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++) {
      const dx = (i + 0.5) * 8 - cam.x, dz = (j + 0.5) * 8 - cam.z;
      if (dx * dx + dz * dz > r2) continue;
      const c = this._cell(i, j);
      for (let k = 0; k < c.length; k += 6) {
        if (n >= this.grassCap) break;
        _q.setFromAxisAngle(_up, c[k + 3]);
        _p.set(c[k], c[k + 1], c[k + 2]);
        const s = c[k + 4];
        _s.set(s, s * (0.8 + c[k + 5] * 0.5), s);
        _m.compose(_p, _q, _s);
        if (c[k + 5] > 0.93 && nf < 1500) { this.flowers.setMatrixAt(nf++, _m); }
        this.grass.setMatrixAt(n, _m);
        const dry = c[k + 5];
        this.grassColor.setRGB(0.85 + dry * 0.45, 0.9 + dry * 0.2, 0.8 - dry * 0.25);
        this.grass.setColorAt(n, this.grassColor);
        n++;
      }
    }
    this.grass.count = n;
    this.flowers.count = nf;
    this.grass.instanceMatrix.needsUpdate = true;
    if (this.grass.instanceColor) this.grass.instanceColor.needsUpdate = true;
    this.flowers.instanceMatrix.needsUpdate = true;
  }

  update(cam) {
    for (const f of this.fields) f.update(cam);
    this.updateGrass(cam);
  }
}
