// Everything outside the city grid: rolling terrain ring, the river with its quay walls,
// the Northgate arch bridge with its locked military gate, the far-bank road and world boundaries.
import * as THREE from 'three';
import { BuilderSet } from './GeoBuilder.js';
import { mat4, cyl } from './Props.js';
import { CITY, SURF } from './CityGenerator.js';
import { patchMaterial } from './Materials.js';
import { makeSignTexture } from './Textures.js';
import { fbm2, clamp } from '../core/math.js';

const RIVER_Y = -0.9;

function chainLinkTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 32); ctx.lineTo(32, 0); ctx.lineTo(64, 32); ctx.lineTo(32, 64); ctx.closePath();
  ctx.moveTo(-32, 32); ctx.lineTo(0, 0); ctx.moveTo(64, 0); ctx.lineTo(96, 32);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Landscape {
  constructor(world) {
    this.world = world;
    this.group = new THREE.Group();
    this.group.name = 'landscape';
    world.scene.add(this.group);
    const mats = world.materials;
    this.mats = mats;
    this.time = 0;
    this.gate = null;
    this.buildTerrain();
    this.buildRiver();
    this.buildBridge();
    this.buildGate();
    this.buildFarRoad();
    this.buildBoundaries();
  }

  // --------------------------------------------------------------------------------------- terrain
  buildTerrain() {
    const ground = this.world.ground;
    const S = 8;
    const X0 = -720, X1 = 720, Z0 = -780, Z1 = 700;
    const TILE = 160;
    const sample = { surface: 0 };
    const inCity = (x, z) => x > -CITY.half + 0.01 && x < CITY.half - 0.01 && z > -CITY.half + 0.01 && z < CITY.half - 0.01;
    // Three bands so the river banks can be vertical quay walls rather than smeared slopes.
    const bands = [
      { z0: CITY.riverNear, z1: Z1, kind: 'land' },
      { z0: CITY.riverFar, z1: CITY.riverNear, kind: 'bed' },
      { z0: Z0, z1: CITY.riverFar, kind: 'land' }
    ];
    for (let tx = X0; tx < X1; tx += TILE) {
      for (let tz = Z0; tz < Z1; tz += TILE) {
        const set = new BuilderSet();
        for (const band of bands) {
          const za = Math.max(tz, band.z0), zb = Math.min(tz + TILE, band.z1);
          if (zb <= za) continue;
          const b = set.get(band.kind === 'bed' ? 'dirt' : 'grass');
          // Build vertex lattice for this tile/band
          const xs = [], zs = [];
          for (let x = tx; x <= tx + TILE + 0.01; x += S) xs.push(x);
          for (let z = za; z < zb - 0.01; z += S) zs.push(z);
          zs.push(zb);
          // Exact city edges so the terrain meets the city ground without gaps
          for (const e of [-CITY.half, CITY.half]) {
            if (e > tx && e < tx + TILE && !xs.includes(e)) xs.push(e);
            if (e > za && e < zb && !zs.includes(e)) zs.push(e);
          }
          xs.sort((p, q) => p - q); zs.sort((p, q) => p - q);
          const idx = [];
          for (let j = 0; j < zs.length; j++) {
            const row = [];
            for (let i = 0; i < xs.length; i++) {
              const x = xs[i], z = zs[j];
              let y;
              if (band.kind === 'bed') {
                const t = clamp((z - CITY.riverFar) / (CITY.riverNear - CITY.riverFar), 0, 1);
                y = -1.2 - Math.sin(t * Math.PI) * 2.5;
              } else {
                const zz = band.z1 === CITY.riverFar ? Math.min(z, CITY.riverFar - 0.02) : z;
                y = ground.sample(x, zz, sample) - 0.05;
                if (z <= CITY.riverNear + 0.01 && z > CITY.riverFar) y = -0.05;
              }
              const n = fbm2(x * 0.02, z * 0.02, 3, 11);
              const dry = clamp(n * 1.4 - 0.2, 0, 1);
              const k = 0.7 + n * 0.45;
              const col = band.kind === 'bed' ? [0.45, 0.42, 0.36] : [k * (0.85 + dry * 0.35), k * (0.95 + dry * 0.1), k * (0.75 - dry * 0.15)];
              row.push(b.vertex(x, y, z, 0, 1, 0, x / 6, -z / 6, ...col));
            }
            idx.push(row);
          }
          for (let j = 0; j < zs.length - 1; j++) {
            for (let i = 0; i < xs.length - 1; i++) {
              const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
              if (inCity(xs[i], zs[j]) && inCity(xs[i + 1], zs[j + 1])) continue;
              if (inCity(cx, cz) && band.kind === 'land') continue;
              const a = idx[j][i], bb = idx[j][i + 1], c = idx[j + 1][i + 1], d = idx[j + 1][i];
              // CCW seen from above (+Y): a(x0,z0) -> d(x0,z1) -> c(x1,z1) -> b(x1,z0)
              b.i.push(a, d, c, a, c, bb);
            }
          }
        }
        // Recompute normals for proper lighting on the hills
        const g = new THREE.Group();
        const meshes = set.toMeshes(g, this.mats, { castShadow: false });
        for (const m of meshes) m.geometry.computeVertexNormals();
        if (meshes.length) this.group.add(g);
      }
    }
  }

  // --------------------------------------------------------------------------------------- river
  buildRiver() {
    const mats = this.mats;
    const set = new BuilderSet();
    const conc = set.get('concrete');
    const W = 760;
    // Quay walls: south bank faces north, far bank faces south
    conc.wall(W, CITY.riverNear, -W, CITY.riverNear, -4.2, 0.05, { tileW: 4, tileH: 4, ao: 0.5, aoHeight: 2.5 });
    conc.wall(-W, CITY.riverFar, W, CITY.riverFar, -4.2, 0.05, { tileW: 4, tileH: 4, ao: 0.5, aoHeight: 2.5 });
    // Wall caps
    conc.box(0, 0.08, CITY.riverNear + 0.3, W * 2, 0.16, 0.7, { uvScale: 4 });
    conc.box(0, 0.08, CITY.riverFar - 0.3, W * 2, 0.16, 0.7, { uvScale: 4 });
    // Railings along both banks (gap for the bridge road)
    const rail = set.get('paintedMetal');
    for (const [zr, dir] of [[CITY.riverNear + 0.35, 1], [CITY.riverFar - 0.35, -1]]) {
      for (const side of [-1, 1]) {
        const x0 = side * 7.4, x1 = side * W;
        const len = Math.abs(x1 - x0), cx = (x0 + x1) / 2;
        rail.box(cx, 1.05, zr, len, 0.07, 0.07, { tint: [0.55, 0.6, 0.55] });
        rail.box(cx, 0.6, zr, len, 0.05, 0.05, { tint: [0.5, 0.55, 0.5] });
        for (let x = x0; Math.abs(x) < W; x += side * 2.4) rail.box(x, 0.55, zr, 0.07, 1.0, 0.07, { tint: [0.5, 0.55, 0.5] });
        this.world.physics.addRect(Math.min(x0, x1), zr - 0.2, Math.max(x0, x1), zr + 0.2, -6, 3, { type: 'rail' });
      }
      void dir;
    }
    const g = new THREE.Group();
    set.toMeshes(g, mats, { castShadow: false });
    this.group.add(g);

    // Water surface
    const geo = new THREE.PlaneGeometry(W * 2, CITY.riverNear - CITY.riverFar, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (W * 2) / 14, uv.getY(i) * (CITY.riverNear - CITY.riverFar) / 14);
    this.waterMat = mats.get('water');
    this.waterTex = this.waterMat.normalMap;
    const water = new THREE.Mesh(geo, this.waterMat);
    water.position.set(0, RIVER_Y, (CITY.riverNear + CITY.riverFar) / 2);
    water.receiveShadow = true;
    water.name = 'river';
    this.group.add(water);
    this.water = water;
  }

  // --------------------------------------------------------------------------------------- bridge
  deckY(z) {
    const b = this.world.city.bridge;
    const t = clamp((b.z0 - z) / (b.z0 - b.z1), 0, 1);
    return b.rise * Math.sin(Math.PI * t) + 0.02;
  }

  buildBridge() {
    const b = this.world.city.bridge;
    const set = new BuilderSet();
    const asphalt = set.get('asphalt'), conc = set.get('concrete'), steel = set.get('paintedMetal'), rust = set.get('rust');
    const N = 48;
    const hw = b.width / 2;
    const steelTint = [0.42, 0.5, 0.48];
    for (let k = 0; k < N; k++) {
      const za = b.z0 - (k / N) * (b.z0 - b.z1), zb = b.z0 - ((k + 1) / N) * (b.z0 - b.z1);
      const ya = this.deckY(za), yb = this.deckY(zb);
      // Road surface (z decreasing northwards): quad CCW from above
      const dz = za - zb;
      const n = [0, dz, yb - ya]; const nl = Math.hypot(n[1], n[2]); n[1] /= nl; n[2] /= nl;
      asphalt.quad([-hw + 1.4, ya, za], [hw - 1.4, ya, za], [hw - 1.4, yb, zb], [-hw + 1.4, yb, zb], n,
        [[(-hw + 1.4) / 8, -za / 8], [(hw - 1.4) / 8, -za / 8], [(hw - 1.4) / 8, -zb / 8], [(-hw + 1.4) / 8, -zb / 8]], [0.9, 0.9, 0.9]);
      for (const s of [-1, 1]) {
        const xa = s < 0 ? -hw : hw - 1.4, xb = s < 0 ? -hw + 1.4 : hw;
        conc.quad([xa, ya + 0.01, za], [xb, ya + 0.01, za], [xb, yb + 0.01, zb], [xa, yb + 0.01, zb], n,
          [[xa / 3, -za / 3], [xb / 3, -za / 3], [xb / 3, -zb / 3], [xa / 3, -zb / 3]], [0.85, 0.85, 0.82]);
        // Side fascia
        conc.wall(s * hw, s < 0 ? za : zb, s * hw, s < 0 ? zb : za, Math.min(ya, yb) - 1.3, Math.max(ya, yb) + 0.05, { tileW: 3, tileH: 3, ao: 1, flip: false });
        // Railing posts + top rail
        const ym = (ya + yb) / 2, zm = (za + zb) / 2;
        steel.box(s * (hw - 0.15), ym + 0.55, zm, 0.08, 1.1, 0.08, { tint: steelTint });
        const len = Math.hypot(dz, ya - yb);
        steel.add(new THREE.BoxGeometry(0.1, 0.1, len), mat4(s * (hw - 0.15), ym + 1.1, zm, Math.atan2(-(yb - ya), -dz) + Math.PI, 0, 0), steelTint);
        steel.add(new THREE.BoxGeometry(0.06, 0.06, len), mat4(s * (hw - 0.15), ym + 0.6, zm, Math.atan2(-(yb - ya), -dz) + Math.PI, 0, 0), steelTint);
      }
      // Underside
      conc.quad([-hw, yb - 1.3, zb], [hw, yb - 1.3, zb], [hw, ya - 1.3, za], [-hw, ya - 1.3, za], [0, -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], [0.5, 0.5, 0.5]);
    }
    // Railing colliders along the deck
    for (const s of [-1, 1]) this.world.physics.addRect(s * hw - 0.25, b.z1 - 2, s * hw + 0.25, b.z0 + 2, -6, 14, { type: 'rail' });

    // Piers in the river
    for (const zp of [-432, -466, -500]) {
      const y = this.deckY(zp);
      for (const s of [-1, 1]) {
        conc.box(s * 4.5, (y - 1.3 - 4.5) / 2, zp, 2.2, y - 1.3 + 4.5, 3.2, { uvScale: 3, tint: [0.75, 0.74, 0.7] });
        this.world.physics.addRect(s * 4.5 - 1.1, zp - 1.6, s * 4.5 + 1.1, zp + 1.6, -6, y - 1.4, { type: 'pier' });
      }
      conc.box(0, y - 1.6, zp, b.width, 0.8, 3.6, { uvScale: 3, tint: [0.7, 0.7, 0.66] });
    }
    // Twin steel through-arches with hangers and portal bracing
    const A = 22, za0 = b.z0 - 3, za1 = b.z1 + 3;
    const archY = (z) => {
      const t = (za0 - z) / (za0 - za1);
      return this.deckY(z) + 0.2 + A * 4 * t * (1 - t);
    };
    const NA = 32;
    for (const s of [-1, 1]) {
      const x = s * (hw + 0.6);
      for (let k = 0; k < NA; k++) {
        const z0 = za0 - (k / NA) * (za0 - za1), z1 = za0 - ((k + 1) / NA) * (za0 - za1);
        const y0 = archY(z0), y1 = archY(z1);
        const dz = z1 - z0, dy = y1 - y0, L = Math.hypot(dz, dy);
        steel.add(new THREE.BoxGeometry(0.9, 1.2, L + 0.15), mat4(x, (y0 + y1) / 2, (z0 + z1) / 2, Math.atan2(-dy, dz), 0, 0), steelTint);
        // Hangers
        if (k > 0 && k < NA) {
          const yd = this.deckY(z0) + 0.1;
          if (y0 - yd > 1) cyl(rust, x - s * 0.1, (y0 + yd) / 2, z0, 0.05, y0 - yd, 5, [0.55, 0.55, 0.55]);
        }
      }
      // Arch feet
      conc.box(x, this.deckY(za0) + 0.7, za0 + 0.6, 1.4, 1.8, 2.2, { uvScale: 2 });
      conc.box(x, this.deckY(za1) + 0.7, za1 - 0.6, 1.4, 1.8, 2.2, { uvScale: 2 });
      this.world.physics.addRect(x - 0.7, za0 - 0.5, x + 0.7, za0 + 1.7, -6, 20, { type: 'arch' });
      this.world.physics.addRect(x - 0.7, za1 - 1.7, x + 0.7, za1 + 0.5, -6, 20, { type: 'arch' });
    }
    // Cross bracing between arches (high above the road)
    for (let k = 4; k <= NA - 4; k += 3) {
      const z = za0 - (k / NA) * (za0 - za1), y = archY(z);
      steel.box(0, y + 0.1, z, b.width + 1.2, 0.5, 0.5, { tint: steelTint });
      if (k % 2 === 0) {
        steel.add(new THREE.BoxGeometry(0.25, 0.25, Math.hypot(b.width, 5)), mat4(0, y + 0.1, z - 2.5, 0, Math.atan2(b.width, 5), 0), steelTint);
      }
    }
    const g = new THREE.Group();
    set.toMeshes(g, this.mats, { noShadow: ['asphalt'] });
    this.group.add(g);
    this.bridgeGroup = g;
    // Aviation lights on the arch crowns
    this.archLights = [];
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), this.mats.get('lampRed'));
      m.position.set(s * (hw + 0.6), archY((za0 + za1) / 2) + 0.8, (za0 + za1) / 2);
      this.group.add(m);
      this.archLights.push(m);
    }
    this.archTop = archY((za0 + za1) / 2);
  }

  // --------------------------------------------------------------------------------------- gate
  buildGate() {
    const b = this.world.city.bridge;
    const z = b.gateZ;
    const y = this.deckY(z);
    const hw = b.width / 2;
    const linkMat = new THREE.MeshStandardMaterial({ map: chainLinkTexture(), color: 0xa8acae, metalness: 0.75, roughness: 0.45, alphaTest: 0.45, side: THREE.DoubleSide });
    patchMaterial(linkMat, { wet: 0.3 });
    const frameMat = this.mats.solid('paintedMetal', 0x6f7468);
    const gate = { leaves: [], open: false, angle: 0, target: 0, z, y };
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * (hw - 0.3), y, z);
      const leafW = hw - 0.35, H = 2.5;
      const frame = new THREE.Group();
      const tube = (w, h, d, px, py, pz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat); m.position.set(px, py, pz); m.castShadow = true; frame.add(m); };
      const dir = -s; // leaf extends towards the centre
      tube(leafW, 0.08, 0.08, dir * leafW / 2, 0.1, 0);
      tube(leafW, 0.08, 0.08, dir * leafW / 2, H, 0);
      tube(leafW, 0.06, 0.06, dir * leafW / 2, H / 2, 0);
      tube(0.08, H, 0.08, 0, H / 2 + 0.05, 0);
      tube(0.08, H, 0.08, dir * leafW, H / 2 + 0.05, 0);
      // diagonal brace
      const diag = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(leafW, H), 0.05, 0.05), frameMat);
      diag.position.set(dir * leafW / 2, H / 2, 0); diag.rotation.z = Math.atan2(H, leafW) * -dir; frame.add(diag);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(leafW, H - 0.1), linkMat);
      mesh.position.set(dir * leafW / 2, H / 2 + 0.05, 0);
      const uv = mesh.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * leafW * 5, uv.getY(i) * H * 5);
      frame.add(mesh);
      // Barbed wire coil on top
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.012, 4, 10), frameMat);
      for (let k = 0; k < leafW / 0.3; k++) { const c = coil.clone(); c.position.set(dir * (0.15 + k * 0.3), H + 0.2, 0); c.rotation.y = Math.PI / 2 + 0.3; frame.add(c); }
      pivot.add(frame);
      // Post
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.0, 0.22), frameMat);
      post.position.set(s * (hw - 0.2), y + 1.5, z);
      post.castShadow = true;
      this.group.add(post, pivot);
      gate.leaves.push({ pivot, side: s });
    }
    // Chains and padlock where the leaves meet
    const chainGroup = new THREE.Group();
    const linkGeo = new THREE.TorusGeometry(0.05, 0.014, 5, 10);
    const chainMat = this.mats.solid('metal', 0x9a9c9e);
    for (let k = 0; k < 14; k++) {
      const l = new THREE.Mesh(linkGeo, chainMat);
      const a = (k / 14) * Math.PI * 2;
      l.position.set(Math.cos(a) * 0.16, 1.2 + Math.sin(a) * 0.3, 0.06 * Math.sin(a * 2));
      l.rotation.set(0, k % 2 ? Math.PI / 2 : 0, a);
      chainGroup.add(l);
    }
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.04), this.mats.solid('metal', 0xb08d3a));
    lock.position.set(0, 0.86, 0.04);
    chainGroup.add(lock);
    chainGroup.position.set(0, y, z + 0.05);
    this.group.add(chainGroup);
    gate.chain = chainGroup;
    // Warning sign
    const tex = makeSignTexture('Military Checkpoint', { bg: '#2c3322', fg: '#efe6c8', accent: '#b8962e', sub: 'Bridge closed by order — no entry', w: 512, h: 160 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.0), this.mats.makeSignMaterial(tex));
    sign.position.set(-3.2, y + 1.6, z + 0.07);
    this.group.add(sign);
    gate.sign = sign;
    gate.collider = this.world.physics.addRect(-hw, z - 0.18, hw, z + 0.18, -2, 10, { type: 'gate' });
    gate.interact = { id: 'bridge_gate', kind: 'gate', x: 0, y: y + 1.0, z: z + 0.8, radius: 2.6, label: 'Chained gate' };
    this.gate = gate;
  }

  openGate(instant = false) {
    const g = this.gate;
    if (!g || g.open) return;
    g.open = true;
    g.target = 1.75;
    g.collider.enabled = false;
    g.chain.visible = false;
    if (instant) g.angle = g.target;
  }

  // --------------------------------------------------------------------------------------- far bank
  buildFarRoad() {
    const set = new BuilderSet();
    const a = set.get('asphalt');
    for (let z = CITY.riverFar; z > -780; z -= 20) a.flat(-6, z - 20, 6, z, 0.0, { uvScale: 8, tint: [0.85, 0.85, 0.85] });
    // Edge posts
    const p = set.get('paintedMetal');
    for (let z = CITY.riverFar - 10; z > -760; z -= 16) for (const s of [-1, 1]) p.box(s * 6.8, 0.5, z, 0.12, 1.0, 0.12, { tint: [0.9, 0.9, 0.88] });
    const g = new THREE.Group();
    set.toMeshes(g, this.mats, { noShadow: ['asphalt'] });
    this.group.add(g);
    const tex = makeSignTexture('Route 9 North', { bg: '#1f4a2c', fg: '#f2f2ea', accent: '#f2f2ea', sub: 'Leaving city limits', w: 512, h: 160 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 1.25), this.mats.makeSignMaterial(tex));
    sign.position.set(8, 3.4, CITY.riverFar - 30);
    sign.rotation.y = 0;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.4, 6), this.mats.solid('paintedMetal', 0x8a8d8a));
    pole.position.set(8, 1.7, CITY.riverFar - 30.05);
    this.group.add(sign, pole);
  }

  buildBoundaries() {
    const P = this.world.physics;
    P.addRect(-640, -800, -630, 720, -10, 60, { type: 'bound' });
    P.addRect(630, -800, 640, 720, -10, 60, { type: 'bound' });
    P.addRect(-640, 640, 640, 650, -10, 60, { type: 'bound' });
    P.addRect(-640, -790, 640, -780, -10, 60, { type: 'bound' });
  }

  update(dt) {
    this.time += dt;
    if (this.waterTex) {
      this.waterTex.offset.set(this.time * 0.012, this.time * 0.03);
    }
    const g = this.gate;
    if (g && g.angle !== g.target) {
      g.angle += (g.target - g.angle) * Math.min(1, dt * 1.6);
      if (Math.abs(g.angle - g.target) < 0.002) g.angle = g.target;
      for (const l of g.leaves) l.pivot.rotation.y = -l.side * g.angle;
    }
    const blink = (Math.sin(this.time * 3) > 0.6);
    for (const m of this.archLights) m.visible = blink;
  }
}

export { RIVER_Y, SURF };
