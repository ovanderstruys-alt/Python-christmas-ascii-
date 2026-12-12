// Procedural city layout (pure data, no rendering).
// A 10 x 10 grid of blocks separated by roads, divided into districts (downtown towers, midtown brick
// and stone, outer low-rise). Hand-placed points of interest drive the missions; everything else
// (parcels, buildings, wrecks, trees, props, potholes, puddles, blocked roads) is generated from the seed.
import { RNG } from '../core/Random.js';
import { clamp } from '../core/math.js';

export const CITY = {
  blocks: 10,
  block: 64,
  road: 14,
  sidewalk: 3.5,
  curb: 0.15,
  pitch: 78,
  half: 397,
  outskirts: 520,
  riverNear: -420,
  riverFar: -512,
  bridgeStart: -400,
  bridgeEnd: -532,
  exitZ: -600,
  worldNorth: -660
};

export const SURF = { ASPHALT: 0, CONCRETE: 1, GRASS: 2, DIRT: 3, GRAVEL: 4, METAL: 5, WATER: 6, TILE: 7 };
export const SURF_NAMES = ['asphalt', 'concrete', 'grass', 'dirt', 'gravel', 'metal', 'water', 'tile'];

export const roadCenter = (i) => -CITY.half + CITY.road / 2 + i * CITY.pitch;
export const blockCenter = (i) => roadCenter(i) + CITY.pitch / 2;

/** Grid lookup: which block / road a world position falls into. */
export function locate(x, z) {
  const lx = x + CITY.half, lz = z + CITY.half;
  if (lx < 0 || lz < 0 || lx > CITY.half * 2 || lz > CITY.half * 2) return { inCity: false };
  const ux = lx % CITY.pitch, uz = lz % CITY.pitch;
  const roadX = ux < CITY.road, roadZ = uz < CITY.road;
  return {
    inCity: true,
    road: roadX || roadZ,
    roadX, roadZ,
    bi: Math.min(CITY.blocks - 1, Math.floor(lx / CITY.pitch)),
    bj: Math.min(CITY.blocks - 1, Math.floor(lz / CITY.pitch)),
    ux, uz
  };
}

// Designed points of interest. Block indices (i = west->east, j = north->south).
export const POI_DEFS = [
  { id: 'gas', name: 'Route 9 Gas Station', i: 2, j: 8, type: 'gas', icon: 'fuel' },
  { id: 'garage', name: 'Mercer Auto Repair', i: 5, j: 7, type: 'garage', icon: 'wrench' },
  { id: 'police', name: 'Precinct 14', i: 4, j: 6, type: 'police', icon: 'shield' },
  { id: 'market', name: 'FreshWay Market', i: 7, j: 5, type: 'market', icon: 'cart' },
  { id: 'pharmacy', name: 'St. Agnes Pharmacy', i: 3, j: 4, type: 'pharmacy', icon: 'cross' },
  { id: 'park', name: 'Founders Park', i: 4, j: 4, type: 'park', icon: 'tree' },
  { id: 'hospital', name: 'Mercy General Hospital', i: 8, j: 3, type: 'hospital', icon: 'cross' },
  { id: 'radio', name: 'WAVE 101.4 Radio', i: 6, j: 2, type: 'radio', icon: 'radio' },
  { id: 'hardware', name: 'Harlow Hardware', i: 1, j: 2, type: 'hardware', icon: 'hammer' },
  { id: 'diner', name: 'Lucky Star Diner', i: 1, j: 6, type: 'diner', icon: 'cup' },
  { id: 'church', name: 'Old Stone Church', i: 8, j: 7, type: 'plaza', icon: 'bell' }
];

const STYLE_BY_DISTRICT = {
  downtown: [{ w: 5, v: 'glass' }, { w: 3, v: 'panel' }, { w: 2, v: 'stone' }],
  midtown: [{ w: 4, v: 'brick' }, { w: 3, v: 'stone' }, { w: 2, v: 'plaster' }, { w: 1, v: 'panel' }],
  outer: [{ w: 4, v: 'plaster' }, { w: 4, v: 'brick' }, { w: 2, v: 'metalclad' }]
};

const TINTS = {
  brick: [[1, 1, 1], [0.92, 0.85, 0.82], [1.05, 0.95, 0.85], [0.85, 0.8, 0.78]],
  stone: [[1, 1, 1], [0.95, 0.93, 0.9], [1.02, 0.97, 0.9], [0.88, 0.86, 0.84]],
  glass: [[1, 1, 1], [0.9, 0.95, 1], [0.95, 1, 0.98]],
  panel: [[1, 1, 1], [0.92, 0.9, 0.86], [0.85, 0.86, 0.88]],
  plaster: [[0.95, 0.88, 0.75], [0.85, 0.88, 0.9], [0.95, 0.82, 0.78], [0.86, 0.9, 0.8], [1, 0.95, 0.88]],
  metalclad: [[0.75, 0.8, 0.85], [0.85, 0.75, 0.6], [0.7, 0.78, 0.7], [0.9, 0.9, 0.9]]
};

export function generateCity(seed = 1987) {
  const rng = new RNG(seed);
  const city = {
    seed,
    blocks: [],
    buildings: [],
    roadSegments: [],
    pois: [],
    abandonedCars: [],
    trees: [],
    bushes: [],
    staticProps: [],
    dynamicProps: [],
    streetLights: [],
    trafficLights: [],
    puddles: [],
    potholes: [],
    barricades: [],
    pickups: [],
    start: { x: roadCenter(2) - 3.2, z: blockCenter(8) + 14, yaw: Math.PI }
  };
  const B = CITY.block, half = B / 2, inner = half - CITY.sidewalk;

  // ---------------------------------------------------------------- blocks & districts
  const poiAt = new Map(POI_DEFS.map((p) => [`${p.i},${p.j}`, p]));
  for (let j = 0; j < CITY.blocks; j++) {
    for (let i = 0; i < CITY.blocks; i++) {
      const cx = blockCenter(i), cz = blockCenter(j);
      const d = Math.max(Math.abs(cx), Math.abs(cz));
      const district = d < 130 ? 'downtown' : d < 280 ? 'midtown' : 'outer';
      const poi = poiAt.get(`${i},${j}`) || null;
      let type = 'buildings';
      if (poi) type = poi.type === 'park' ? 'park' : 'poi';
      else {
        const r = rng.next();
        if (r < (district === 'outer' ? 0.12 : 0.07)) type = 'park';
        else if (r < 0.15) type = 'parking';
        else if (r < 0.19 && district !== 'outer') type = 'plaza';
      }
      const block = {
        i, j, cx, cz, district, type, poi,
        x0: cx - half, z0: cz - half, x1: cx + half, z1: cz + half,
        ix0: cx - inner, iz0: cz - inner, ix1: cx + inner, iz1: cz + inner,
        surface: new Uint8Array(29 * 29).fill(SURF.GRASS), // 2 m grid over the inner area
        buildings: []
      };
      city.blocks.push(block);
      if (poi) {
        city.pois.push({ id: poi.id, name: poi.name, type: poi.type, icon: poi.icon, x: cx, z: cz, radius: 34, block });
      }
    }
  }
  city.pois.push({ id: 'bridge', name: 'Northgate Bridge', type: 'bridge', icon: 'bridge', x: 0, z: CITY.bridgeStart - 30, radius: 40 });
  city.pois.push({ id: 'start', name: 'Wreck Junction', type: 'start', icon: 'car', x: city.start.x, z: city.start.z, radius: 30 });

  const blockAt = (i, j) => city.blocks[j * CITY.blocks + i];
  city.blockAt = blockAt;

  // ---------------------------------------------------------------- road graph & blocked segments
  const N = CITY.blocks + 1;
  const segs = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N - 1; i++) segs.push({ a: [i, j], b: [i + 1, j], horizontal: true });
  for (let i = 0; i < N; i++) for (let j = 0; j < N - 1; j++) segs.push({ a: [i, j], b: [i, j + 1], horizontal: false });
  for (const s of segs) {
    s.x = (roadCenter(s.a[0]) + roadCenter(s.b[0])) / 2;
    s.z = (roadCenter(s.a[1]) + roadCenter(s.b[1])) / 2;
    s.blocked = false;
  }
  const connected = () => {
    const adj = new Map();
    const key = (p) => p[0] * 100 + p[1];
    for (const s of segs) {
      if (s.blocked) continue;
      const ka = key(s.a), kb = key(s.b);
      if (!adj.has(ka)) adj.set(ka, []);
      if (!adj.has(kb)) adj.set(kb, []);
      adj.get(ka).push(kb); adj.get(kb).push(ka);
    }
    const startK = key([2, 9]);
    const seen = new Set([startK]);
    const q = [startK];
    while (q.length) { const k = q.pop(); for (const n of adj.get(k) || []) if (!seen.has(n)) { seen.add(n); q.push(n); } }
    return seen.size === N * N;
  };
  const protectedSeg = (s) => {
    // Keep the start road, the central avenue to the bridge and the perimeter of the start area open.
    if (!s.horizontal && s.a[0] === 2 && s.a[1] >= 7) return true;
    if (!s.horizontal && s.a[0] === 5 && s.a[1] <= 2) return true;
    return false;
  };
  const order = rng.shuffle(segs.slice());
  let blockedCount = 0;
  for (const s of order) {
    if (blockedCount >= 16) break;
    if (protectedSeg(s)) continue;
    s.blocked = true;
    if (!connected()) { s.blocked = false; continue; }
    blockedCount++;
    city.barricades.push({ x: s.x, z: s.z, horizontal: s.horizontal, kind: rng.pick(['wrecks', 'military', 'collapse']) });
  }
  city.roadSegments = segs;

  // ---------------------------------------------------------------- buildings per block
  let bid = 0;
  const mkBuilding = (block, x0, z0, x1, z1, opts) => {
    const b = {
      id: `b${bid++}`, block, x0, z0, x1, z1,
      cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0,
      base: CITY.curb,
      ...opts
    };
    b.height = b.floors * b.floorH + (b.groundH - b.floorH);
    block.buildings.push(b);
    city.buildings.push(b);
    return b;
  };

  // Which side of a rectangle faces the nearest street (for doors/storefronts).
  const streetSide = (block, x0, z0, x1, z1) => {
    const opts = [
      { side: 'n', d: z0 - block.iz0 }, { side: 's', d: block.iz1 - z1 },
      { side: 'w', d: x0 - block.ix0 }, { side: 'e', d: block.ix1 - x1 }
    ];
    opts.sort((a, b) => a.d - b.d);
    return opts[0].side;
  };

  const markSurface = (block, x0, z0, x1, z1, code) => {
    for (let gz = 0; gz < 29; gz++) for (let gx = 0; gx < 29; gx++) {
      const wx = block.ix0 + gx * 2 + 1, wz = block.iz0 + gz * 2 + 1;
      if (wx >= x0 && wx <= x1 && wz >= z0 && wz <= z1) block.surface[gz * 29 + gx] = code;
    }
  };

  const genericEnterable = (district, r) => {
    if (district === 'downtown') return r.pick(['office', 'store', 'cafe', 'apartment']);
    if (district === 'midtown') return r.pick(['store', 'apartment', 'cafe', 'office', 'apartment']);
    return r.pick(['store', 'warehouse', 'apartment', 'house']);
  };

  for (const block of city.blocks) {
    const r = rng.fork(`block${block.i},${block.j}`);
    block.rng = r;
    if (block.type === 'poi') { buildPoiBlock(city, block, r, mkBuilding, markSurface); continue; }
    if (block.type === 'park') { markSurface(block, -1e9, -1e9, 1e9, 1e9, SURF.GRASS); markPaths(block, markSurface); continue; }
    if (block.type === 'parking') {
      markSurface(block, -1e9, -1e9, 1e9, 1e9, SURF.ASPHALT);
      // a small kiosk building in a corner
      const x0 = block.ix0 + 2, z0 = block.iz0 + 2;
      mkBuilding(block, x0, z0, x0 + 8, z0 + 6, { floors: 1, floorH: 3.4, groundH: 3.4, style: 'plaster', tint: r.pick(TINTS.plaster), roof: 'flat', storefront: false, enterable: r.chance(0.5) ? 'store' : null, door: 's' });
      continue;
    }
    if (block.type === 'plaza') { markSurface(block, -1e9, -1e9, 1e9, 1e9, SURF.CONCRETE); continue; }

    // Recursive parcel split
    const maxParcel = block.district === 'downtown' ? 34 : block.district === 'midtown' ? 30 : 22;
    const parcels = [];
    const split = (x0, z0, x1, z1, depth) => {
      const w = x1 - x0, d = z1 - z0;
      if ((w <= maxParcel && d <= maxParcel) || depth > 4) { parcels.push([x0, z0, x1, z1]); return; }
      if (w >= d) { const s = x0 + w * r.range(0.38, 0.62); split(x0, z0, s, z1, depth + 1); split(s, z0, x1, z1, depth + 1); }
      else { const s = z0 + d * r.range(0.38, 0.62); split(x0, z0, x1, s, depth + 1); split(x0, s, x1, z1, depth + 1); }
    };
    split(block.ix0, block.iz0, block.ix1, block.iz1, 0);
    block.parcels = parcels;
    let enterableLeft = r.chance(block.district === 'downtown' ? 0.35 : 0.5) ? 1 : 0;

    for (const [px0, pz0, px1, pz1] of parcels) {
      if (r.chance(block.district === 'outer' ? 0.18 : 0.08)) {
        // Empty overgrown lot
        markSurface(block, px0, pz0, px1, pz1, r.chance(0.6) ? SURF.GRASS : SURF.DIRT);
        continue;
      }
      const onEdge = (v, e) => Math.abs(v - e) < 0.01;
      const setback = block.district === 'downtown' ? r.range(0, 1.5) : block.district === 'midtown' ? r.range(0.5, 2.5) : r.range(2, 5);
      const gap = r.range(0.8, 3);
      const x0 = px0 + (onEdge(px0, block.ix0) ? setback : gap / 2);
      const x1 = px1 - (onEdge(px1, block.ix1) ? setback : gap / 2);
      const z0 = pz0 + (onEdge(pz0, block.iz0) ? setback : gap / 2);
      const z1 = pz1 - (onEdge(pz1, block.iz1) ? setback : gap / 2);
      if (x1 - x0 < 7 || z1 - z0 < 7) { markSurface(block, px0, pz0, px1, pz1, SURF.GRASS); continue; }
      const style = r.weighted(STYLE_BY_DISTRICT[block.district]).v;
      let floors;
      if (block.district === 'downtown') floors = r.int(7, style === 'glass' ? 28 : 18);
      else if (block.district === 'midtown') floors = r.int(3, 9);
      else floors = style === 'metalclad' ? 1 : r.int(1, 3);
      const floorH = style === 'metalclad' ? 7 : 3.5;
      const door = streetSide(block, x0, z0, x1, z1);
      let enterable = null;
      if (enterableLeft > 0 && x1 - x0 >= 10 && z1 - z0 >= 10 && style !== 'glass') {
        enterable = style === 'metalclad' ? 'warehouse' : genericEnterable(block.district, r);
        enterableLeft--;
      }
      const storefront = !enterable && block.district !== 'outer' && r.chance(0.55) && style !== 'metalclad';
      mkBuilding(block, x0, z0, x1, z1, {
        floors, floorH, groundH: style === 'metalclad' ? floorH : 4.0, style, tint: r.pick(TINTS[style]),
        roof: floors > 12 ? 'tower' : r.pick(['flat', 'flat', 'parapet', 'clutter']),
        setbackTiers: floors > 14 && r.chance(0.7) ? r.int(1, 2) : 0,
        storefront: storefront || (!!enterable && enterable !== 'house' && enterable !== 'apartment' && enterable !== 'warehouse'),
        enterable, door,
        ivy: r.chance(block.district === 'outer' ? 0.6 : block.district === 'midtown' ? 0.5 : 0.25),
        fireEscape: style === 'brick' && floors >= 3 && r.chance(0.6),
        damaged: r.chance(0.12)
      });
      markSurface(block, px0, pz0, px1, pz1, r.chance(0.5) ? SURF.GRASS : SURF.DIRT);
      markSurface(block, x0, z0, x1, z1, SURF.CONCRETE);
    }
  }

  // ---------------------------------------------------------------- road-side population
  const sidewalkInset = CITY.road / 2 + 1.0; // from road centre to street-light position
  let carId = 0;
  const CAR_TYPES = ['sedan', 'hatch', 'pickup', 'van', 'suv'];
  const CAR_COLORS = [0x7d2b25, 0x2f4f6f, 0xb9b3a3, 0x3e5b3c, 0x5c5c5c, 0x8a6a2f, 0x1f2a33, 0x9c8f7a, 0x6e2f4f, 0x2d6b6b];
  const startProtect = (x, z, r2) => Math.hypot(x - city.start.x, z - city.start.z) < r2;

  for (const s of segs) {
    const r = rng.fork(`seg${s.a}-${s.b}`);
    const len = CITY.pitch - CITY.road; // drivable length between intersections
    const along = (t) => s.horizontal ? [s.x + (t - 0.5) * len, s.z] : [s.x, s.z + (t - 0.5) * len];
    const perp = (off) => s.horizontal ? [0, off] : [off, 0];
    const dirYaw = s.horizontal ? Math.PI / 2 : 0;

    // Street lights on both sides, alternating
    for (let k = 0; k < 2; k++) {
      const t = 0.25 + k * 0.5;
      const side = k % 2 ? 1 : -1;
      const [ax, az] = along(t);
      const [px, pz] = perp(side * sidewalkInset);
      city.streetLights.push({ x: ax + px, z: az + pz, yaw: s.horizontal ? (side > 0 ? Math.PI : 0) : (side > 0 ? -Math.PI / 2 : Math.PI / 2), working: r.chance(0.16), flicker: r.chance(0.6) });
    }

    // Potholes and puddles
    const holes = r.int(1, 4);
    for (let k = 0; k < holes; k++) {
      const [ax, az] = along(r.range(0.1, 0.9));
      const [px, pz] = perp(r.range(-5.5, 5.5));
      const rad = r.range(0.4, 1.1);
      city.potholes.push({ x: ax + px, z: az + pz, r: rad, depth: r.range(0.06, 0.14) });
      if (r.chance(0.7)) city.puddles.push({ x: ax + px, z: az + pz, r: rad * r.range(1.6, 2.6), rot: r.range(0, Math.PI) });
    }
    for (let k = 0; k < r.int(1, 3); k++) {
      const [ax, az] = along(r.range(0.05, 0.95));
      const [px, pz] = perp(r.sign() * r.range(4.5, 6.4));
      city.puddles.push({ x: ax + px, z: az + pz, r: r.range(1.2, 3.2), rot: r.range(0, Math.PI) });
    }

    if (s.blocked) continue;

    // Abandoned cars
    const nCars = r.int(0, 3);
    for (let k = 0; k < nCars; k++) {
      const t = r.range(0.12, 0.88);
      const [ax, az] = along(t);
      const crashed = r.chance(0.25);
      const lane = crashed ? r.range(-3.5, 3.5) : r.sign() * r.range(4.6, 5.2);
      const [px, pz] = perp(lane);
      const x = ax + px, z = az + pz;
      if (startProtect(x, z, 26)) continue;
      if (Math.abs(x) < 9 && z < roadCenter(1)) continue; // keep the bridge approach readable
      const yaw = dirYaw + (r.chance(0.5) ? Math.PI : 0) + (crashed ? r.range(-0.9, 0.9) : r.range(-0.08, 0.08));
      city.abandonedCars.push({ id: `car${carId++}`, x, z, yaw, type: r.pick(CAR_TYPES), color: r.pick(CAR_COLORS), fuel: r.chance(0.55) ? r.range(0.5, 6) : 0, flat: r.chance(0.6) });
    }

    // Trees growing through the asphalt / at the curb, and loose debris
    if (r.chance(0.12)) {
      const [ax, az] = along(r.range(0.2, 0.8));
      const [px, pz] = perp(r.sign() * r.range(5.2, 6.3));
      if (!startProtect(ax + px, az + pz, 20)) city.trees.push({ x: ax + px, z: az + pz, type: r.chance(0.5) ? 'broadleaf' : 'dead', s: r.range(0.7, 1.0), rot: r.range(0, 6.28), road: true });
    }
    for (let k = 0; k < r.int(1, 4); k++) {
      const [ax, az] = along(r.range(0.05, 0.95));
      const [px, pz] = perp(r.sign() * r.range(3, 6.6));
      const x = ax + px, z = az + pz;
      if (startProtect(x, z, 10)) continue;
      city.dynamicProps.push({ type: r.pick(['cone', 'cone', 'barrel', 'trashcan', 'tire', 'pallet', 'trashbag', 'crate']), x, z, rot: r.range(0, 6.28) });
    }
  }

  // Intersections: traffic lights and stop signs
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const r = rng.fork(`int${i},${j}`);
    const x = roadCenter(i), z = roadCenter(j);
    const d = Math.max(Math.abs(x), Math.abs(z));
    const o = CITY.road / 2 + 1.2;
    if (d < 300 && r.chance(0.45)) {
      city.trafficLights.push({ x: x - o, z: z - o, yaw: 0, blinking: r.chance(0.3) });
      city.trafficLights.push({ x: x + o, z: z + o, yaw: Math.PI, blinking: r.chance(0.3) });
    } else if (r.chance(0.6)) {
      city.staticProps.push({ type: 'stopSign', x: x + o, z: z - o, rot: r.range(-0.2, 0.2) + Math.PI / 2 });
    }
    if (r.chance(0.2)) city.staticProps.push({ type: 'warningSign', x: x - o, z: z + o, rot: r.range(0, 6.28) });
  }

  // ---------------------------------------------------------------- block furniture: trees, bushes, props
  for (const block of city.blocks) {
    const r = block.rng.fork('veg');
    const isFree = (x, z, pad = 1.5) => {
      for (const b of block.buildings) if (x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad) return false;
      if (block.reserved) for (const q of block.reserved) if (x > q[0] && x < q[2] && z > q[1] && z < q[3]) return false;
      return true;
    };
    block.isFree = isFree;
    // Street trees along the sidewalk
    if (block.district !== 'downtown' || r.chance(0.5)) {
      const step = 14;
      for (let t = -half + 8; t < half - 6; t += step) {
        for (const [x, z] of [[block.cx + t, block.z0 + 1.6], [block.cx + t, block.z1 - 1.6], [block.x0 + 1.6, block.cz + t], [block.x1 - 1.6, block.cz + t]]) {
          if (r.chance(0.45) && !startProtect(x, z, 8)) city.trees.push({ x, z, type: r.chance(0.75) ? 'broadleaf' : 'dead', s: r.range(0.6, 0.95), rot: r.range(0, 6.28), street: true });
        }
      }
    }
    // Lot vegetation
    const target = block.type === 'park' ? 46 : block.type === 'parking' ? 4 : block.type === 'plaza' ? 6 : 12;
    let placed = 0, tries = 0;
    while (placed < target && tries++ < target * 8) {
      const x = r.range(block.ix0 + 1, block.ix1 - 1), z = r.range(block.iz0 + 1, block.iz1 - 1);
      if (!isFree(x, z, 2.5)) continue;
      const gx = clamp(Math.floor((x - block.ix0) / 2), 0, 28), gz = clamp(Math.floor((z - block.iz0) / 2), 0, 28);
      const sf = block.surface[gz * 29 + gx];
      if (sf !== SURF.GRASS && sf !== SURF.DIRT && block.type !== 'plaza') continue;
      if (block.type === 'park' && block.paths && block.paths(x, z)) continue;
      const kind = r.next();
      if (kind < 0.55) city.trees.push({ x, z, type: r.chance(block.district === 'outer' ? 0.5 : 0.25) ? 'pine' : r.chance(0.85) ? 'broadleaf' : 'dead', s: r.range(0.7, 1.25), rot: r.range(0, 6.28) });
      else city.bushes.push({ x, z, s: r.range(0.7, 1.6), rot: r.range(0, 6.28) });
      placed++;
    }
    // Props in plazas / parks
    if (block.type === 'park' || block.type === 'plaza') {
      for (let k = 0; k < 6; k++) {
        const x = r.range(block.ix0 + 4, block.ix1 - 4), z = r.range(block.iz0 + 4, block.iz1 - 4);
        if (isFree(x, z)) city.staticProps.push({ type: r.pick(['bench', 'bench', 'trashcanStatic', 'lampPost']), x, z, rot: r.pick([0, Math.PI / 2, Math.PI, -Math.PI / 2]) });
      }
    }
    // Sidewalk furniture
    for (let k = 0; k < 4; k++) {
      const t = r.range(-half + 6, half - 6);
      const side = r.int(0, 3);
      const pts = [[block.cx + t, block.z0 + 2.2, 0], [block.cx + t, block.z1 - 2.2, Math.PI], [block.x0 + 2.2, block.cz + t, Math.PI / 2], [block.x1 - 2.2, block.cz + t, -Math.PI / 2]];
      const [x, z, rot] = pts[side];
      if (startProtect(x, z, 6)) continue;
      city.staticProps.push({ type: r.pick(['bench', 'hydrant', 'trashcanStatic', 'mailbox', 'busStop', 'hydrant']), x, z, rot });
    }
    // Debris near buildings
    for (const b of block.buildings) {
      if (!r.chance(0.6)) continue;
      const n = r.int(1, 3);
      for (let k = 0; k < n; k++) {
        const side = r.int(0, 3);
        const x = side < 2 ? r.range(b.x0, b.x1) : side === 2 ? b.x0 - 0.8 : b.x1 + 0.8;
        const z = side >= 2 ? r.range(b.z0, b.z1) : side === 0 ? b.z0 - 0.8 : b.z1 + 0.8;
        city.staticProps.push({ type: r.pick(['rubble', 'trashbags', 'boxes', 'dumpster']), x, z, rot: r.range(0, 6.28) });
      }
    }
  }

  // ---------------------------------------------------------------- outskirts forest ring + riverside
  const rf = rng.fork('forest');
  for (let k = 0; k < 1500; k++) {
    const x = rf.range(-CITY.outskirts, CITY.outskirts), z = rf.range(CITY.worldNorth + 20, CITY.outskirts);
    const ax = Math.abs(x), az = Math.abs(z);
    const outside = ax > CITY.half + 6 || z > CITY.half + 6;
    const northStrip = z < -CITY.half - 6 && z > CITY.riverNear + 2;
    const farBank = z < CITY.riverFar - 4;
    if (!(outside || northStrip || farBank)) continue;
    if (z < -CITY.half && z > CITY.riverFar - 4 && !northStrip) continue; // river
    if (Math.abs(x) < 12 && z < -CITY.half + 5) continue; // bridge road corridor
    if (northStrip && rf.chance(0.6)) continue;
    if (Math.abs(x) < 12 && farBank) continue;
    city.trees.push({ x, z, type: rf.chance(0.62) ? 'pine' : rf.chance(0.85) ? 'broadleaf' : 'dead', s: rf.range(0.8, 1.5), rot: rf.range(0, 6.28), forest: true });
    if (rf.chance(0.3)) city.bushes.push({ x: x + rf.range(-3, 3), z: z + rf.range(-3, 3), s: rf.range(0.8, 1.8), rot: rf.range(0, 6.28) });
  }

  // Military checkpoint on the bridge approach
  city.bridge = { x: 0, z0: CITY.bridgeStart, z1: CITY.bridgeEnd, width: 14, gateZ: CITY.bridgeStart - 4, rise: 5 };
  city.staticProps.push({ type: 'sandbags', x: -5.5, z: CITY.bridgeStart + 6, rot: 0 });
  city.staticProps.push({ type: 'sandbags', x: 5.5, z: CITY.bridgeStart + 9, rot: 0 });
  city.staticProps.push({ type: 'barrier', x: -3.8, z: CITY.bridgeStart + 14, rot: 0.2 });
  city.staticProps.push({ type: 'barrier', x: 4.2, z: CITY.bridgeStart + 18, rot: -0.15 });
  city.abandonedCars.push({ id: `car${carId++}`, x: 4.5, z: CITY.bridgeStart + 26, yaw: 0.3, type: 'van', color: 0x4a5236, fuel: 3.5, flat: true });

  return city;
}

function markPaths(block, markSurface) {
  // Cross-shaped dirt/gravel paths through parks
  const w = 2.2;
  markSurface(block, block.cx - w, block.iz0, block.cx + w, block.iz1, SURF.GRAVEL);
  markSurface(block, block.ix0, block.cz - w, block.ix1, block.cz + w, SURF.GRAVEL);
  block.paths = (x, z) => Math.abs(x - block.cx) < w + 1 || Math.abs(z - block.cz) < w + 1;
}

// Hand-designed POI blocks -----------------------------------------------------------------------
function buildPoiBlock(city, block, r, mkBuilding, markSurface) {
  const { cx, cz } = block;
  const poi = block.poi;
  const base = (o) => ({ floorH: 3.5, groundH: 4.0, roof: 'parapet', setbackTiers: 0, ivy: true, fireEscape: false, damaged: false, storefront: true, poi: poi.id, ...o });
  markSurface(block, -1e9, -1e9, 1e9, 1e9, SURF.GRASS);
  block.reserved = [];
  switch (poi.type) {
    case 'gas': {
      // Forecourt facing the west road, shop behind, canopy over pumps.
      markSurface(block, block.ix0, cz - 22, block.ix0 + 34, cz + 22, SURF.ASPHALT);
      block.gas = { canopy: { x0: block.ix0 + 3, z0: cz - 9, x1: block.ix0 + 19, z1: cz + 9, h: 5.4 }, pumps: [[block.ix0 + 8, cz - 4], [block.ix0 + 8, cz + 4], [block.ix0 + 14, cz - 4], [block.ix0 + 14, cz + 4]] };
      block.reserved.push([block.ix0, cz - 22, block.ix0 + 34, cz + 22]);
      mkBuilding(block, block.ix0 + 24, cz - 9, block.ix0 + 38, cz + 9, base({ floors: 1, groundH: 4.2, floorH: 4.2, style: 'plaster', tint: [0.92, 0.9, 0.85], enterable: 'gasShop', door: 'w' }));
      markSurface(block, block.ix0 + 24, cz - 9, block.ix0 + 38, cz + 9, SURF.CONCRETE);
      break;
    }
    case 'garage': {
      markSurface(block, block.ix0, block.iz0, block.ix1, cz + 6, SURF.ASPHALT);
      mkBuilding(block, cx - 12, block.iz0 + 3, cx + 12, block.iz0 + 21, base({ floors: 1, groundH: 6, floorH: 6, style: 'metalclad', tint: [0.7, 0.75, 0.8], enterable: 'garage', door: 'n', roof: 'flat' }));
      mkBuilding(block, block.ix0 + 2, cz + 10, block.ix0 + 22, block.iz1 - 2, base({ floors: 3, style: 'brick', tint: [1, 1, 1], storefront: true }));
      mkBuilding(block, cx + 8, cz + 10, block.ix1 - 2, block.iz1 - 2, base({ floors: 2, style: 'plaster', tint: [0.9, 0.85, 0.75], storefront: false }));
      break;
    }
    case 'police': {
      markSurface(block, block.ix0, block.iz0, block.ix1, block.iz0 + 8, SURF.CONCRETE);
      mkBuilding(block, cx - 13, block.iz0 + 8, cx + 13, block.iz0 + 26, base({ floors: 3, style: 'stone', tint: [0.95, 0.93, 0.9], enterable: 'police', door: 'n', storefront: false }));
      mkBuilding(block, block.ix0 + 2, cz + 6, cx - 4, block.iz1 - 2, base({ floors: 6, style: 'brick', tint: [0.92, 0.85, 0.82], fireEscape: true }));
      mkBuilding(block, cx + 4, cz + 6, block.ix1 - 2, block.iz1 - 2, base({ floors: 4, style: 'panel', tint: [1, 1, 1] }));
      break;
    }
    case 'market': {
      markSurface(block, block.ix0, block.iz0, block.ix1, cz - 2, SURF.ASPHALT);
      mkBuilding(block, cx - 15, cz - 2, cx + 15, cz + 20, base({ floors: 1, groundH: 5, floorH: 5, style: 'panel', tint: [0.95, 0.95, 0.92], enterable: 'market', door: 'n', roof: 'clutter' }));
      block.reserved.push([block.ix0, block.iz0, block.ix1, cz - 2]);
      break;
    }
    case 'pharmacy': {
      mkBuilding(block, block.ix0 + 1, block.iz0 + 1, block.ix0 + 17, block.iz0 + 15, base({ floors: 2, style: 'brick', tint: [1.05, 0.95, 0.85], enterable: 'pharmacy', door: 'w' }));
      mkBuilding(block, block.ix0 + 20, block.iz0 + 1, block.ix1 - 1, cz - 2, base({ floors: 12, style: 'stone', tint: [1, 1, 1], storefront: true }));
      mkBuilding(block, block.ix0 + 1, cz + 3, cx + 4, block.iz1 - 1, base({ floors: 9, style: 'panel', tint: [0.92, 0.9, 0.86] }));
      mkBuilding(block, cx + 8, cz + 3, block.ix1 - 1, block.iz1 - 1, base({ floors: 16, style: 'glass', tint: [0.9, 0.95, 1], roof: 'tower', storefront: false }));
      break;
    }
    case 'hospital': {
      markSurface(block, block.ix0, block.iz0, block.ix1, block.iz0 + 10, SURF.ASPHALT);
      mkBuilding(block, cx - 14, block.iz0 + 10, cx + 14, block.iz0 + 28, base({ floors: 2, style: 'panel', tint: [0.95, 0.96, 0.97], enterable: 'hospital', door: 'n', storefront: false }));
      mkBuilding(block, cx - 22, cz + 2, cx + 22, block.iz1 - 2, base({ floors: 8, style: 'panel', tint: [0.9, 0.92, 0.95], storefront: false }));
      break;
    }
    case 'radio': {
      mkBuilding(block, cx - 12, cz - 10, cx + 12, cz + 8, base({ floors: 5, style: 'brick', tint: [0.85, 0.8, 0.78], enterable: 'radio', door: 's', storefront: false, antenna: true, roof: 'parapet' }));
      markSurface(block, cx - 16, cz + 8, cx + 16, block.iz1, SURF.CONCRETE);
      mkBuilding(block, block.ix0 + 1, block.iz0 + 1, cx - 16, cz - 2, base({ floors: 4, style: 'plaster', tint: [0.85, 0.88, 0.9] }));
      break;
    }
    case 'hardware': {
      markSurface(block, block.ix0, cz - 2, block.ix1, block.iz1, SURF.ASPHALT);
      mkBuilding(block, cx - 14, block.iz0 + 4, cx + 14, cz - 2, base({ floors: 1, groundH: 6.5, floorH: 6.5, style: 'metalclad', tint: [0.85, 0.75, 0.6], enterable: 'hardware', door: 's', roof: 'flat' }));
      block.reserved.push([block.ix0, cz - 2, block.ix1, block.iz1]);
      break;
    }
    case 'diner': {
      markSurface(block, block.ix0, block.iz0, block.ix1, block.iz0 + 24, SURF.ASPHALT);
      mkBuilding(block, block.ix0 + 2, block.iz0 + 2, block.ix0 + 20, block.iz0 + 14, base({ floors: 1, style: 'plaster', tint: [0.95, 0.85, 0.8], enterable: 'diner', door: 'w' }));
      mkBuilding(block, block.ix0 + 4, cz + 4, block.ix1 - 4, block.iz1 - 2, base({ floors: 5, style: 'brick', tint: [0.92, 0.85, 0.82], fireEscape: true, storefront: false }));
      break;
    }
    case 'plaza': {
      markSurface(block, -1e9, -1e9, 1e9, 1e9, SURF.CONCRETE);
      mkBuilding(block, cx - 8, cz - 14, cx + 8, cz + 12, base({ floors: 3, floorH: 5, groundH: 6, style: 'stone', tint: [0.9, 0.88, 0.85], enterable: 'church', door: 's', storefront: false, spire: true }));
      break;
    }
    default:
      break;
  }
}
