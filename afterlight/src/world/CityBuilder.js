// Builds the city's static meshes from the generated layout, batched per chunk (2 x 2 blocks) and per
// material, and registers static colliders. Each chunk has a base group (roads, ground, building shells)
// and a detail group (ivy, roof clutter, props, markings) that is hidden at distance (LOD).
import * as THREE from 'three';
import { BuilderSet, GeoBuilder } from './GeoBuilder.js';
import { CITY, SURF, roadCenter, blockCenter } from './CityGenerator.js';
import { propGeometry, PROP_COLLIDERS, mat4, cyl, cone } from './Props.js';
import { wreckGeometry, CAR_SPECS } from './VehicleModels.js';
import { makeSignTexture } from './Textures.js';
import { RNG } from '../core/Random.js';
import { buildInterior } from './Interiors.js';
import { buildClimbSpots } from './ClimbSpots.js';

const CHUNK_BLOCKS = 2;
export const CHUNKS = Math.ceil(CITY.blocks / CHUNK_BLOCKS);
const CHUNK_SIZE = CITY.pitch * CHUNK_BLOCKS;

const SURF_MAT = { [SURF.GRASS]: ['grass', 7], [SURF.DIRT]: ['dirt', 6], [SURF.CONCRETE]: ['sidewalk', 3], [SURF.ASPHALT]: ['asphalt', 8], [SURF.GRAVEL]: ['dirt', 4], [SURF.TILE]: ['sidewalk', 3] };
const MAT_ALIAS = { lens: 'lampOff', trafficLens: 'plastic' };

export function chunkIndexAt(x, z) {
  const i = Math.max(0, Math.min(CHUNKS - 1, Math.floor((x + CITY.half) / CHUNK_SIZE)));
  const j = Math.max(0, Math.min(CHUNKS - 1, Math.floor((z + CITY.half) / CHUNK_SIZE)));
  return j * CHUNKS + i;
}

export class CityBuilder {
  constructor(world) {
    this.world = world;
    this.city = world.city;
    this.mats = world.materials;
    this.physics = world.physics;
    this.rng = new RNG(this.city.seed).fork('builder');
    this.chunks = [];
    for (let j = 0; j < CHUNKS; j++) for (let i = 0; i < CHUNKS; i++) {
      const cx = -CITY.half + (i + 0.5) * CHUNK_SIZE, cz = -CITY.half + (j + 0.5) * CHUNK_SIZE;
      this.chunks.push({ i, j, cx, cz, radius: CHUNK_SIZE * 0.75, base: new BuilderSet(), detail: new BuilderSet(), group: new THREE.Group(), baseGroup: new THREE.Group(), detailGroup: new THREE.Group(), maxHeight: 10 });
    }
    this.flickerLights = [];   // working street lamps (for dynamic point lights + flicker)
    this.blinkers = [];        // blinking traffic light lenses / aviation lights
    this.signMeshes = [];
    this.pumps = [];
    this.lightPools = [];
  }

  chunkAt(x, z) { return this.chunks[chunkIndexAt(x, z)]; }

  addProp(set, type, x, y, z, rot, variant = 0, alias = MAT_ALIAS, scale = 1) {
    const parts = propGeometry(type, variant);
    const m = mat4(x, y, z, 0, rot, 0, scale, scale, scale);
    for (const [mat, g] of Object.entries(parts)) set.get(alias[mat] || mat).add(g, m);
  }

  /** Same as build() but yields to the browser between steps so the loading screen stays responsive. */
  async buildAsync(progress = () => {}) {
    const yieldFrame = () => new Promise((r) => setTimeout(r, 0));
    this.buildRoads(); this.buildBlocks();
    progress(0.1); await yieldFrame();
    const list = this.city.buildings;
    for (let k = 0; k < list.length; k++) {
      this.buildBuilding(list[k]);
      if (k % 60 === 59) { progress(0.1 + 0.55 * (k / list.length)); await yieldFrame(); }
    }
    this.buildProps(); this.buildStreetLights(); this.buildPuddles(); this.buildBarricades(); this.buildGasStation();
    this.climb = buildClimbSpots(this);
    progress(0.7); await yieldFrame();
    this.interiors = [];
    let k = 0;
    for (const b of list) if (b.enterable) { this.interiors.push(buildInterior(this, b)); if (++k % 12 === 0) { progress(0.7 + 0.2 * (k / 50)); await yieldFrame(); } }
    progress(0.92); await yieldFrame();
    this.finish();
    progress(1);
    return this.chunks;
  }

  build() {
    this.buildRoads();
    this.buildBlocks();
    for (const b of this.city.buildings) this.buildBuilding(b);
    this.buildProps();
    this.buildStreetLights();
    this.buildPuddles();
    this.buildBarricades();
    this.buildGasStation();
    this.climb = buildClimbSpots(this);
    this.interiors = [];
    for (const b of this.city.buildings) if (b.enterable) this.interiors.push(buildInterior(this, b));
    this.finish();
    return this.chunks;
  }

  // ------------------------------------------------------------------------------------------- roads
  buildRoads() {
    const half = CITY.road / 2;
    const N = CITY.blocks + 1;
    const rng = this.rng.fork('roads');
    const edgeTint = (t) => { const k = 0.72 + 0.28 * Math.min(1, t); return [k, k, k * 0.98]; };
    const roadQuad = (b, x0, z0, x1, z1, alongX) => {
      // Three strips across the width so the gutters can be darker (dirt and moss collects there).
      const w = alongX ? z1 - z0 : x1 - x0;
      const cuts = [0, 1.2, w - 1.2, w];
      for (let k = 0; k < 3; k++) {
        const a = cuts[k], c = cuts[k + 1];
        const ta = k === 0 ? 0 : 1, tc = k === 2 ? 0 : 1;
        if (alongX) {
          const za = z0 + a, zc = z0 + c;
          b.quad([x0, 0, zc], [x1, 0, zc], [x1, 0, za], [x0, 0, za], [0, 1, 0],
            [[x0 / 8, -zc / 8], [x1 / 8, -zc / 8], [x1 / 8, -za / 8], [x0 / 8, -za / 8]], [edgeTint(tc), edgeTint(tc), edgeTint(ta), edgeTint(ta)]);
        } else {
          const xa = x0 + a, xc = x0 + c;
          b.quad([xa, 0, z1], [xc, 0, z1], [xc, 0, z0], [xa, 0, z0], [0, 1, 0],
            [[xa / 8, -z1 / 8], [xc / 8, -z1 / 8], [xc / 8, -z0 / 8], [xa / 8, -z0 / 8]], [edgeTint(ta), edgeTint(tc), edgeTint(tc), edgeTint(ta)]);
        }
      }
    };
    const paint = (set, x0, z0, x1, z1, alongX, tint = [1, 1, 1]) => {
      const len = alongX ? x1 - x0 : z1 - z0;
      const u0 = rng.next() * 4;
      const y = 0.012;
      if (alongX) set.get('roadPaint').quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], [[u0, 0], [u0 + len / 4, 0], [u0 + len / 4, 1], [u0, 1]], tint);
      else set.get('roadPaint').quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], [[u0, 0], [u0, 1], [u0 + len / 4, 1], [u0 + len / 4, 0]], tint);
    };
    const yellow = [0.95, 0.78, 0.35];
    for (const s of this.city.roadSegments) {
      const ch = this.chunkAt(s.x, s.z);
      const b = ch.base.get('asphalt');
      if (s.horizontal) {
        const x0 = roadCenter(s.a[0]) + half, x1 = roadCenter(s.b[0]) - half, z = roadCenter(s.a[1]);
        roadQuad(b, x0, z - half, x1, z + half, true);
        for (let x = x0 + 2; x < x1 - 4; x += 6) paint(ch.detail, x, z - 0.08, x + 3, z + 0.08, true, yellow);
        paint(ch.detail, x0, z - half + 0.6, x1, z - half + 0.72, true);
        paint(ch.detail, x0, z + half - 0.72, x1, z + half - 0.6, true);
      } else {
        const z0 = roadCenter(s.a[1]) + half, z1 = roadCenter(s.b[1]) - half, x = roadCenter(s.a[0]);
        roadQuad(b, x - half, z0, x + half, z1, false);
        for (let z = z0 + 2; z < z1 - 4; z += 6) paint(ch.detail, x - 0.08, z, x + 0.08, z + 3, false, yellow);
        paint(ch.detail, x - half + 0.6, z0, x - half + 0.72, z1, false);
        paint(ch.detail, x + half - 0.72, z0, x + half - 0.6, z1, false);
      }
    }
    // Intersections with occasional crosswalks
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = roadCenter(i), z = roadCenter(j);
      const ch = this.chunkAt(x, z);
      ch.base.get('asphalt').flat(x - half, z - half, x + half, z + half, 0, { uvScale: 8, tint: [0.95, 0.95, 0.95] });
      if (rng.chance(0.35)) {
        for (const [dx, dz, alongX] of [[0, -1, true], [0, 1, true], [-1, 0, false], [1, 0, false]]) {
          if (!rng.chance(0.7)) continue;
          for (let k = -5; k <= 5; k++) {
            if (alongX) { const cx = x + k * 1.1, cz = z + dz * (half + 1.8); paint(ch.detail, cx - 0.3, cz - 1.4, cx + 0.3, cz + 1.4, false); }
            else { const cz = z + k * 1.1, cx = x + dx * (half + 1.8); paint(ch.detail, cx - 1.4, cz - 0.3, cx + 1.4, cz + 0.3, true); }
          }
        }
      }
    }
    // Riverside promenade road continuing to the bridge (north of the grid)
    const ch = this.chunkAt(0, -CITY.half + 10);
    roadQuad(ch.base.get('asphalt'), -half, CITY.bridgeStart + 1, half, -CITY.half, false);
  }

  // ------------------------------------------------------------------------------------------- blocks
  buildBlocks() {
    const c = CITY.curb;
    for (const block of this.city.blocks) {
      const ch = this.chunkAt(block.cx, block.cz);
      const sw = ch.base.get('sidewalk');
      const { x0, z0, x1, z1, ix0, iz0, ix1, iz1 } = block;
      // Sidewalk ring
      sw.flat(x0, z0, x1, iz0, c, { uvScale: 3 });
      sw.flat(x0, iz1, x1, z1, c, { uvScale: 3 });
      sw.flat(x0, iz0, ix0, iz1, c, { uvScale: 3 });
      sw.flat(ix1, iz0, x1, iz1, c, { uvScale: 3 });
      // Curb faces
      const cb = ch.base.get('concrete');
      const curbOpts = { tileW: 2, tileH: 2, ao: 1 };
      cb.wall(x0, z0, x1, z0, 0, c, curbOpts);
      cb.wall(x1, z0, x1, z1, 0, c, curbOpts);
      cb.wall(x1, z1, x0, z1, 0, c, curbOpts);
      cb.wall(x0, z1, x0, z0, 0, c, curbOpts);
      // Inner lots: merge runs of equal surface per row
      for (let gz = 0; gz < 29; gz++) {
        let gx = 0;
        while (gx < 29) {
          const code = block.surface[gz * 29 + gx];
          let end = gx + 1;
          while (end < 29 && block.surface[gz * 29 + end] === code) end++;
          const [mat, uv] = SURF_MAT[code] || SURF_MAT[SURF.GRASS];
          const ax = ix0 + gx * 2, bx = Math.min(ix1, ix0 + end * 2);
          const az = iz0 + gz * 2, bz = Math.min(iz1, iz0 + (gz + 1) * 2);
          if (bx > ax && bz > az) ch.base.get(mat).flat(ax, az, bx, bz, c + 0.002, { uvScale: uv, tint: code === SURF.ASPHALT ? [0.9, 0.9, 0.9] : [1, 1, 1] });
          gx = end;
        }
      }
      if (block.type === 'parking') {
        // Parking bay lines
        for (let x = ix0 + 4; x < ix1 - 2; x += 3) ch.detail.get('roadPaint').quad([x, c + 0.012, block.cz - 6], [x + 0.12, c + 0.012, block.cz - 6], [x + 0.12, c + 0.012, block.cz - 11], [x, c + 0.012, block.cz - 11], [0, 1, 0], [[0, 0], [0, 1], [1.2, 1], [1.2, 0]]);
      }
    }
  }

  // ------------------------------------------------------------------------------------------- buildings
  facade(set, mat, x0, z0, x1, z1, y0, y1, { tint, uOff = 0, cols = 3.0, tileH = 14, ao = 0.62, vOff = null }) {
    const sides = [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]];
    const b = set.get(mat);
    for (const [ax, az, bx, bz] of sides) {
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.round(len / cols));
      const tileW = (len / n) * 4;
      b.wall(ax, az, bx, bz, y0, y1, { tileW, tileH, uOff, vOff: vOff ?? -y0 / tileH, tint, ao });
    }
  }

  buildBuilding(b) {
    const ch = this.chunkAt(b.cx, b.cz);
    const rng = this.rng.fork(b.id);
    const base = b.base;
    const top = base + b.height;
    const groundTop = base + b.groundH;
    ch.maxHeight = Math.max(ch.maxHeight, top);
    const tint = b.tint;
    const uOff = rng.int(0, 3) * 0.25;
    const B = ch.base, D = ch.detail;
    let { x0, z0, x1, z1 } = b;

    // Ground floor
    if (!b.enterable) {
      if (b.storefront) {
        const sides = [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]];
        for (const [ax, az, bx, bz] of sides) {
          const len = Math.hypot(bx - ax, bz - az);
          const units = Math.max(1, Math.round(len / 4));
          B.get('storefront').wall(ax, az, bx, bz, base, groundTop, { tileW: (len / units) * 3, tileH: b.groundH, uOff: rng.int(0, 2) / 3, vOff: -base / b.groundH, tint: [1, 1, 1], ao: 0.7 });
        }
        // Awning ledge
        this.trimRing(D, x0, z0, x1, z1, groundTop - 0.1, 0.18, 0.35);
      } else {
        this.facade(B, b.style, x0, z0, x1, z1, base, groundTop, { tint, uOff, tileH: b.floorH * 4, vOff: -(base + (b.groundH - b.floorH)) / (b.floorH * 4) });
      }
      this.physics.addRect(x0, z0, x1, z1, -1, top + 1, { type: 'building', id: b.id });
    }

    // Upper floors (with optional setback tiers for towers and a collapsed half for damaged buildings)
    let yStart = groundTop;
    if (b.damaged && b.floors > 2) {
      const splitX = (x0 + x1) / 2;
      const lowTop = groundTop + Math.max(1, Math.floor((b.floors - 1) * rng.range(0.3, 0.6))) * b.floorH;
      this.facade(B, b.style, x0, z0, splitX, z1, yStart, top, { tint, uOff, tileH: b.floorH * 4 });
      this.facade(B, b.style, splitX, z0, x1, z1, yStart, lowTop, { tint, uOff, tileH: b.floorH * 4 });
      B.get('roof').flat(x0, z0, splitX, z1, top, { uvScale: 6 });
      B.get('roof').flat(splitX, z0, x1, z1, lowTop, { uvScale: 6 });
      // Rubble and exposed beams on the collapsed part
      for (let k = 0; k < 8; k++) this.addProp(D, 'rubble', rng.range(splitX + 1, x1 - 1), lowTop, rng.range(z0 + 1, z1 - 1), rng.range(0, 6), k % 3);
      for (let k = 0; k < 4; k++) cyl(D.get('darkMetal'), splitX + rng.range(0.2, 2), lowTop + 1, rng.range(z0 + 1, z1 - 1), 0.08, 3, 4, [0.5, 0.35, 0.25], rng.range(-0.6, 0.6), 0, rng.range(-0.5, 0.5));
      this.trimRing(D, x0, z0, splitX, z1, top, 0.3, 0.9, true);
      return this.buildDetails(b, ch, rng, top);
    }
    let tiers = b.setbackTiers || 0;
    let tierTop = tiers ? groundTop + Math.floor((b.floors - 1) * 0.6) * b.floorH : top;
    while (true) {
      this.facade(B, b.style, x0, z0, x1, z1, yStart, tierTop, { tint, uOff, tileH: b.floorH * 4, ao: yStart <= groundTop + 0.01 && b.enterable ? 0.8 : 1 });
      if (tierTop >= top - 0.01) break;
      // Setback ledge
      B.get('roof').flat(x0, z0, x1, z1, tierTop, { uvScale: 6 });
      this.trimRing(D, x0, z0, x1, z1, tierTop, 0.3, 1.0, true);
      const inset = Math.min((x1 - x0), (z1 - z0)) * 0.14;
      x0 += inset; x1 -= inset; z0 += inset; z1 -= inset;
      yStart = tierTop;
      tiers--;
      tierTop = tiers > 0 ? yStart + Math.floor((top - yStart) / b.floorH * 0.55) * b.floorH : top;
    }
    B.get('roof').flat(x0, z0, x1, z1, top, { uvScale: 6 });
    this.buildDetails(b, ch, rng, top, [x0, z0, x1, z1]);
  }

  /** Thin boxes along the edges of a rectangle (parapet/cornice). */
  trimRing(set, x0, z0, x1, z1, y, thick, height, inside = false) {
    const t = set.get('concrete');
    const o = inside ? -thick / 2 : thick / 2 - 0.05;
    const w = x1 - x0, d = z1 - z0;
    t.box((x0 + x1) / 2, y + height / 2, z0 - o, w + (inside ? 0 : thick * 2), height, thick, { uvScale: 2 });
    t.box((x0 + x1) / 2, y + height / 2, z1 + o, w + (inside ? 0 : thick * 2), height, thick, { uvScale: 2 });
    t.box(x0 - o, y + height / 2, (z0 + z1) / 2, thick, height, d - (inside ? thick * 2 : 0), { uvScale: 2 });
    t.box(x1 + o, y + height / 2, (z0 + z1) / 2, thick, height, d - (inside ? thick * 2 : 0), { uvScale: 2 });
  }

  buildDetails(b, ch, rng, top, roofRect = null) {
    const D = ch.detail;
    const [x0, z0, x1, z1] = roofRect || [b.x0, b.z0, b.x1, b.z1];
    const groundTop = b.base + b.groundH;
    // Cornices for stone/brick, parapets for others
    if (b.style === 'stone' || b.style === 'brick') {
      this.trimRing(D, b.x0, b.z0, b.x1, b.z1, groundTop - 0.25, 0.3, 0.25);
      this.trimRing(D, x0, z0, x1, z1, top - 0.45, 0.4, 0.45);
    }
    if (b.roof !== 'tower' || b.style !== 'glass') this.trimRing(D, x0, z0, x1, z1, top, 0.3, b.roof === 'parapet' ? 1.1 : 0.7, true);
    // Roof clutter
    const w = x1 - x0, d = z1 - z0;
    const m = D.get('metal');
    if (b.roof === 'clutter' || b.roof === 'parapet' || b.roof === 'flat') {
      const n = Math.max(1, Math.floor(w * d / 120));
      for (let k = 0; k < n; k++) {
        const ax = rng.range(x0 + 2, x1 - 2), az = rng.range(z0 + 2, z1 - 2);
        m.box(ax, top + 0.5, az, rng.range(1, 2.2), 1, rng.range(1, 1.8), { uvScale: 1.5, tint: [0.85, 0.85, 0.85] });
      }
      if (rng.chance(0.5)) D.get('concrete').box(rng.range(x0 + 2.5, x1 - 2.5), top + 1.4, rng.range(z0 + 2.5, z1 - 2.5), 3, 2.8, 3, { uvScale: 2 });
      // Classic wooden water tower on older buildings
      if ((b.style === 'brick' || b.style === 'stone') && b.floors >= 4 && rng.chance(0.55)) {
        const tx = rng.range(x0 + 3, x1 - 3), tz = rng.range(z0 + 3, z1 - 3);
        const wd = D.get('wood');
        cyl(wd, tx, top + 4.2, tz, 1.6, 3.2, 14, [0.75, 0.6, 0.45]);
        cone(wd, tx, top + 6.3, tz, 1.75, 1.0, 14, [0.5, 0.4, 0.32]);
        for (const [dx, dz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) cyl(D.get('darkMetal'), tx + dx, top + 1.3, tz + dz, 0.08, 2.6, 5, [0.6, 0.6, 0.6]);
      }
    }
    if (b.roof === 'tower') {
      const pw = w * 0.45, pd = d * 0.45;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      D.get('panel').box(cx, top + 2.5, cz, pw, 5, pd, { uvScale: 4, tint: [0.7, 0.7, 0.72] });
      for (let k = 0; k < 2; k++) {
        const ax = cx + rng.range(-pw / 3, pw / 3), az = cz + rng.range(-pd / 3, pd / 3);
        cyl(D.get('darkMetal'), ax, top + 5 + 4, az, 0.12, 8, 5, [0.6, 0.6, 0.6]);
        const lens = new THREE.Mesh(new THREE.SphereGeometry(0.25, 6, 4), this.mats.get('lampRed'));
        lens.position.set(ax, top + 13.1, az);
        ch.detailGroup.add(lens);
        this.blinkers.push({ mesh: lens, period: 1.6 + rng.next(), phase: rng.next(), kind: 'aviation' });
      }
    }
    // Radio station mast
    if (b.antenna) {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const mm = D.get('darkMetal');
      const H = 34;
      for (const [dx, dz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) cyl(mm, cx + dx * (1 - 0), top + H / 2, cz + dz, 0.07, H, 5, [0.75, 0.3, 0.25]);
      for (let y = 2; y < H; y += 2.5) {
        mm.box(cx, top + y, cz - 0.8, 1.6, 0.06, 0.06, { tint: [0.8, 0.8, 0.8] });
        mm.box(cx, top + y, cz + 0.8, 1.6, 0.06, 0.06, { tint: [0.8, 0.8, 0.8] });
        mm.box(cx - 0.8, top + y, cz, 0.06, 0.06, 1.6, { tint: [0.8, 0.8, 0.8] });
        mm.box(cx + 0.8, top + y, cz, 0.06, 0.06, 1.6, { tint: [0.8, 0.8, 0.8] });
      }
      cyl(mm, cx, top + H + 3, cz, 0.06, 6, 5, [0.8, 0.8, 0.8]);
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), this.mats.get('lampRed'));
      lens.position.set(cx, top + H + 6.2, cz);
      ch.baseGroup.add(lens);
      this.blinkers.push({ mesh: lens, period: 1.2, phase: 0, kind: 'aviation' });
      this.world.landmarks.push({ x: cx, y: top + H + 6, z: cz, name: 'radio mast' });
    }
    // Church spire
    if (b.spire) {
      const cx = (x0 + x1) / 2, cz = z1 - 4;
      D.get('stone').box(cx, top + 5, cz, 6, 10, 6, { uvScale: 14, tint: [0.9, 0.88, 0.85] });
      cone(D.get('roof'), cx, top + 16, cz, 4.4, 12, 4, [0.6, 0.6, 0.65], 0, Math.PI / 4);
      cyl(D.get('darkMetal'), cx, top + 23, cz, 0.06, 3, 4, [0.6, 0.6, 0.6]);
      D.get('darkMetal').box(cx, top + 23.6, cz, 1.0, 0.08, 0.08, { tint: [0.6, 0.6, 0.6] });
    }
    // Ivy creeping up the walls, and vines hanging from the roof edge
    if (b.ivy) {
      const n = rng.int(1, 4);
      const iv = D.get('ivy');
      for (let k = 0; k < n; k++) {
        const side = rng.int(0, 3);
        const len = side % 2 === 0 ? b.x1 - b.x0 : b.z1 - b.z0;
        const pw = Math.min(len - 0.5, rng.range(3, 9));
        if (pw < 1.5) continue;
        const h = Math.min(b.height, rng.range(3.5, 13));
        const t0 = rng.range(0, len - pw);
        const off = 0.07;
        const y0 = b.base, y1 = b.base + h;
        const u0 = rng.next(), u1 = u0 + pw / 4;
        if (side === 0) { const z = b.z0 - off, a = b.x0 + t0; iv.quad([a + pw, y0, z], [a, y0, z], [a, y1, z], [a + pw, y1, z], [0, 0, -1], [[u0, 1], [u1, 1], [u1, 0], [u0, 0]]); }
        if (side === 2) { const z = b.z1 + off, a = b.x0 + t0; iv.quad([a, y0, z], [a + pw, y0, z], [a + pw, y1, z], [a, y1, z], [0, 0, 1], [[u0, 1], [u1, 1], [u1, 0], [u0, 0]]); }
        if (side === 1) { const x = b.x1 + off, a = b.z0 + t0; iv.quad([x, y0, a + pw], [x, y0, a], [x, y1, a], [x, y1, a + pw], [1, 0, 0], [[u0, 1], [u1, 1], [u1, 0], [u0, 0]]); }
        if (side === 3) { const x = b.x0 - off, a = b.z0 + t0; iv.quad([x, y0, a], [x, y0, a + pw], [x, y1, a + pw], [x, y1, a], [-1, 0, 0], [[u0, 1], [u1, 1], [u1, 0], [u0, 0]]); }
      }
      if (rng.chance(0.5) && b.height < 30) {
        // Hanging curtain of vines from the roof line (texture flipped: dense at the top)
        const hgt = rng.range(2, 5), z = b.z0 - 0.08, a = rng.range(b.x0, Math.max(b.x0, b.x1 - 6)), pw = Math.min(6, b.x1 - a);
        const y1 = top, y0 = top - hgt;
        iv.quad([a + pw, y0, z], [a, y0, z], [a, y1, z], [a + pw, y1, z], [0, 0, -1], [[0, 0], [pw / 4, 0], [pw / 4, 1], [0, 1]]);
      }
    }
    // Fire escape on a side wall
    if (b.fireEscape) {
      const m2 = D.get('darkMetal');
      const side = rng.chance(0.5) ? 1 : -1;
      const x = side > 0 ? b.x1 + 0.6 : b.x0 - 0.6;
      const zc = (b.z0 + b.z1) / 2;
      for (let f = 1; f < b.floors; f++) {
        const y = groundTop + (f - 1) * b.floorH;
        m2.box(x, y, zc, 1.2, 0.06, 3.2, { tint: [0.45, 0.4, 0.38] });
        m2.box(x + side * 0.6, y + 0.5, zc, 0.04, 1.0, 3.2, { tint: [0.45, 0.4, 0.38] });
        m2.box(x, y + 1.0, zc - 1.6, 1.2, 0.04, 0.04, {}); m2.box(x, y + 1.0, zc + 1.6, 1.2, 0.04, 0.04, {});
        if (f < b.floors - 1) {
          const stair = new THREE.BoxGeometry(0.7, 0.06, Math.hypot(b.floorH, 2.6));
          m2.add(stair, mat4(x, y + b.floorH / 2, zc, Math.atan2(b.floorH, 2.6) * (f % 2 ? 1 : -1), 0, 0), [0.4, 0.36, 0.34]);
        }
      }
    }
  }

  // ------------------------------------------------------------------------------------------- props
  buildProps() {
    let v = 0;
    for (const p of this.city.staticProps) {
      const ch = this.chunkAt(p.x, p.z);
      const y = this.world.ground.height(p.x, p.z);
      this.addProp(ch.detail, p.type, p.x, y, p.z, p.rot, (v++) % 4);
      const col = PROP_COLLIDERS[p.type];
      if (!col) continue;
      if (col[0] === 'circle') this.physics.addCircle(p.x, p.z, col[1], y - 0.5, y + col[2], { type: 'prop' });
      else this.physics.addBox(p.x, p.z, col[1], col[2], p.rot, y - 0.5, y + col[3], { type: 'prop' });
    }
    for (const t of this.city.trafficLights) {
      const ch = this.chunkAt(t.x, t.z);
      this.addProp(ch.detail, 'trafficLight', t.x, 0.15, t.z, t.yaw);
      this.physics.addCircle(t.x, t.z, 0.15, -1, 6, { type: 'pole' });
      if (t.blinking) {
        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.03), this.mats.get('lampAmber'));
        const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
        lens.position.set(t.x + 3.8 * c + 0.18 * s, 0.15 + 4.87, t.z - 3.8 * s + 0.18 * c);
        lens.rotation.y = t.yaw;
        ch.detailGroup.add(lens);
        this.blinkers.push({ mesh: lens, period: 1.4, phase: Math.random(), kind: 'amber' });
      }
    }
  }

  buildStreetLights() {
    const poolGeo = new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2);
    for (const l of this.city.streetLights) {
      const ch = this.chunkAt(l.x, l.z);
      const alias = l.working ? { lens: 'lampWarm', trafficLens: 'plastic' } : MAT_ALIAS;
      this.addProp(ch.detail, 'streetLight', l.x, CITY.curb, l.z, l.yaw, 0, alias);
      this.physics.addCircle(l.x, l.z, 0.16, -1, 7.5, { type: 'pole' });
      if (l.working) {
        const s = Math.sin(l.yaw), c = Math.cos(l.yaw);
        const hx = l.x + 1.75 * s, hz = l.z + 1.75 * c;
        const pool = new THREE.Mesh(poolGeo, this.mats.get('lightPool'));
        pool.position.set(hx, 0.05, hz);
        pool.renderOrder = 2;
        ch.detailGroup.add(pool);
        this.lightPools.push(pool);
        this.flickerLights.push({ x: hx, y: 6.7, z: hz, flicker: l.flicker, pool, phase: Math.random() * 100, chunk: ch });
      }
    }
  }

  buildPuddles() {
    for (const p of this.city.puddles) {
      const ch = this.chunkAt(p.x, p.z);
      const g = ch.base.get('puddle');
      const y = this.world.ground.height(p.x, p.z) + 0.018;
      const c = Math.cos(p.rot), s = Math.sin(p.rot);
      const rx = p.r, rz = p.r * 0.65;
      const P = (lx, lz) => [p.x + lx * c + lz * s, y, p.z - lx * s + lz * c];
      g.quad(P(-rx, rz), P(rx, rz), P(rx, -rz), P(-rx, -rz), [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
  }

  buildBarricades() {
    for (const bar of this.city.barricades) {
      const ch = this.chunkAt(bar.x, bar.z);
      const rng = this.rng.fork(`bar${bar.x},${bar.z}`);
      const D = ch.detail;
      const along = bar.horizontal; // road runs along X -> barricade spans Z
      const span = CITY.road / 2 - 1.4; // leave a pedestrian gap on one side
      const gapSide = rng.sign();
      const P = (t, off = 0) => (along ? [bar.x + off, bar.z + t] : [bar.x + t, bar.z + off]);
      if (bar.kind === 'wrecks' || bar.kind === 'collapse') {
        const types = Object.keys(CAR_SPECS);
        for (let k = -1; k <= 1; k++) {
          const t = k * 4.0 - gapSide * 0.8;
          const [x, z] = P(t, rng.range(-1, 1));
          const yaw = (along ? 0 : Math.PI / 2) + rng.range(-0.5, 0.5);
          const type = rng.pick(types);
          const tilt = k === 0 && bar.kind === 'collapse' ? 0.3 : 0;
          D.get('rust').add(wreckGeometry(type, true), mat4(x, 0, z, 0, yaw, tilt), [0.45 + rng.next() * 0.3, 0.38, 0.32]);
          // Climbable on foot: collider up to the roof line
          const spec = CAR_SPECS[type];
          const roof = Math.max(...spec.profile.map((p) => p[1])) + 0.02 + (tilt ? 0.25 : 0);
          this.physics.addBox(x, z, spec.width / 2, spec.length / 2, yaw, -1, roof, { type: 'wreck' });
        }
        if (bar.kind === 'collapse') for (let k = 0; k < 6; k++) {
          const [x, z] = P(rng.range(-span, span), rng.range(-3, 3));
          this.addProp(D, 'rubble', x, 0, z, rng.range(0, 6), k % 4, MAT_ALIAS, 1.6);
          this.physics.addCircle(x, z, 0.9 * 1.6 * 0.8, -1, 0.6 * 1.6, { type: 'rubble' });
        }
      } else {
        for (let k = -2; k <= 2; k++) {
          const [x, z] = P(k * 3.0 - gapSide * 0.8, 0);
          this.addProp(D, 'barrier', x, 0, z, along ? Math.PI / 2 : 0);
          // Waist-high concrete: blocks walking, but you can vault it
          this.physics.addBox(x, z, 1.5, 0.3, along ? Math.PI / 2 : 0, -1, 0.82, { type: 'barrier' });
        }
        const [sx, sz] = P(gapSide * -2, 2.2);
        this.addProp(D, 'sandbags', sx, 0, sz, along ? Math.PI / 2 : 0);
        this.physics.addBox(sx, sz, 1.6, 0.3, along ? Math.PI / 2 : 0, -1, 0.9, { type: 'sandbags' });
        const [wx, wz] = P(0, -3);
        this.addProp(D, 'warningSign', wx, 0, wz, along ? -Math.PI / 2 : 0);
      }
      // Collider spanning the road except the gap
      const c0 = -CITY.road / 2, c1 = CITY.road / 2;
      const g0 = gapSide > 0 ? c0 : c0 + 1.3, g1 = gapSide > 0 ? c1 - 1.3 : c1;
      // Vehicles can't get through at all; people on foot meet the individual pieces above
      if (along) this.physics.addRect(bar.x - 2.2, bar.z + g0, bar.x + 2.2, bar.z + g1, -1, 2.2, { type: 'barricade', vehicleOnly: true });
      else this.physics.addRect(bar.x + g0, bar.z - 2.2, bar.x + g1, bar.z + 2.2, -1, 2.2, { type: 'barricade', vehicleOnly: true });
    }
  }

  buildGasStation() {
    const block = this.city.blocks.find((b) => b.gas);
    if (!block) return;
    const { canopy, pumps } = block.gas;
    const ch = this.chunkAt(block.cx, block.cz);
    const B = ch.base, D = ch.detail;
    const y = CITY.curb;
    // Canopy roof
    const cx = (canopy.x0 + canopy.x1) / 2, cz = (canopy.z0 + canopy.z1) / 2;
    B.get('plaster').box(cx, y + canopy.h, cz, canopy.x1 - canopy.x0, 0.7, canopy.z1 - canopy.z0, { uvScale: 4, tint: [0.85, 0.82, 0.78], bottom: true });
    B.get('storefront').box(cx, y + canopy.h + 0.05, cz, canopy.x1 - canopy.x0 + 0.1, 0.5, canopy.z1 - canopy.z0 + 0.1, { uvScale: 3, top: false });
    for (const [px, pz] of [[canopy.x0 + 2, canopy.z0 + 2], [canopy.x1 - 2, canopy.z0 + 2], [canopy.x0 + 2, canopy.z1 - 2], [canopy.x1 - 2, canopy.z1 - 2]]) {
      B.get('concrete').box(px, y + canopy.h / 2, pz, 0.6, canopy.h, 0.6, { uvScale: 2 });
      this.physics.addRect(px - 0.3, pz - 0.3, px + 0.3, pz + 0.3, -1, 7, { type: 'pillar' });
    }
    // Hanging vines along the canopy edges
    const iv = D.get('ivy');
    for (const z of [canopy.z0 - 0.02, canopy.z1 + 0.02]) {
      const flip = z > cz ? 1 : -1;
      for (let x = canopy.x0; x < canopy.x1 - 1; x += 3.2) {
        const h = 1.2 + Math.random() * 1.8;
        const yb = y + canopy.h - 0.35;
        if (flip > 0) iv.quad([x, yb - h, z], [x + 3, yb - h, z], [x + 3, yb + 0.4, z], [x, yb + 0.4, z], [0, 0, 1], [[0, 0], [0.75, 0], [0.75, 1], [0, 1]]);
        else iv.quad([x + 3, yb - h, z], [x, yb - h, z], [x, yb + 0.4, z], [x + 3, yb + 0.4, z], [0, 0, -1], [[0, 0], [0.75, 0], [0.75, 1], [0, 1]]);
      }
    }
    // Moss/ivy blanket on top of the canopy
    for (let k = 0; k < 6; k++) {
      const x = canopy.x0 + Math.random() * (canopy.x1 - canopy.x0 - 4), z = canopy.z0 + Math.random() * (canopy.z1 - canopy.z0 - 4);
      iv.quad([x, y + canopy.h + 0.37, z + 4], [x + 4, y + canopy.h + 0.37, z + 4], [x + 4, y + canopy.h + 0.37, z], [x, y + canopy.h + 0.37, z], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
    // Pumps
    for (const [px, pz] of pumps) {
      const pm = D.get('plastic');
      D.get('concrete').box(px, y + 0.1, pz, 1.4, 0.2, 2.6, { uvScale: 1 });
      pm.box(px, y + 1.0, pz, 0.6, 1.6, 0.9, { tint: [0.75, 0.72, 0.65] });
      pm.box(px, y + 1.55, pz, 0.62, 0.4, 0.92, { tint: [0.6, 0.15, 0.12] });
      pm.box(px + 0.32, y + 1.15, pz, 0.04, 0.3, 0.5, { tint: [0.1, 0.12, 0.12] });
      cyl(D.get('rubber'), px + 0.36, y + 0.9, pz + 0.3, 0.03, 0.8, 5, [1, 1, 1]);
      this.physics.addRect(px - 0.35, pz - 0.5, px + 0.35, pz + 0.5, -1, 2, { type: 'pump' });
      this.pumps.push({ x: px, z: pz });
    }
    // Tall price sign
    const sx = canopy.x0 - 1, sz = canopy.z1 + 5;
    cyl(D.get('darkMetal'), sx, y + 4, sz, 0.15, 8, 6, [0.6, 0.6, 0.6]);
    const tex = makeSignTexture('ROUTE 9', { bg: '#1c3a52', fg: '#f2e6c8', accent: '#d2412e', w: 256, h: 256, sub: 'GAS · DIESEL · FOOD' });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3, 3), this.mats.makeSignMaterial(tex));
    sign.position.set(sx, y + 8.6, sz);
    ch.detailGroup.add(sign);
    this.signMeshes.push(sign);
  }

  /** Name sign above a building entrance. */
  addSign(b, text, side, opts = {}) {
    const ch = this.chunkAt(b.cx, b.cz);
    const tex = makeSignTexture(text, opts);
    const len = side === 'n' || side === 's' ? b.x1 - b.x0 : b.z1 - b.z0;
    const w = Math.min(len - 1, Math.max(4, text.length * 0.55));
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), this.mats.makeSignMaterial(tex));
    const y = b.base + b.groundH - 0.55;
    const off = 0.32;
    if (side === 'n') { mesh.position.set(b.cx, y, b.z0 - off); mesh.rotation.y = Math.PI; }
    if (side === 's') { mesh.position.set(b.cx, y, b.z1 + off); }
    if (side === 'e') { mesh.position.set(b.x1 + off, y, b.cz); mesh.rotation.y = Math.PI / 2; }
    if (side === 'w') { mesh.position.set(b.x0 - off, y, b.cz); mesh.rotation.y = -Math.PI / 2; }
    ch.detailGroup.add(mesh);
    this.signMeshes.push(mesh);
    return mesh;
  }

  finish() {
    for (const ch of this.chunks) {
      ch.base.toMeshes(ch.baseGroup, this.mats, { noShadow: ['puddle', 'asphalt', 'sidewalk', 'grass', 'dirt'] });
      ch.detail.toMeshes(ch.detailGroup, this.mats, { noShadow: ['roadPaint', 'ivy', 'lampWarm', 'lampOff'] });
      for (const m of ch.baseGroup.children) if (m.material?.transparent) m.renderOrder = 1;
      ch.group.add(ch.baseGroup, ch.detailGroup);
      ch.base = ch.detail = null; // release builders
    }
  }
}
