// Analytic ground: height and surface type anywhere in the world.
// Used by the vehicle suspension raycasts, the character controller, prop placement and grass scatter.
import { CITY, SURF, locate } from './CityGenerator.js';
import { fbm2, smoothstep, clamp } from '../core/math.js';

const CELL = 8;

export class Ground {
  constructor(city) {
    this.city = city;
    this.hash = new Map();
    for (const p of city.potholes) this._insert(p, p.r, 'hole');
    for (const p of city.puddles) this._insert(p, p.r, 'puddle');
    this.wetness = 0;
  }

  _insert(obj, r, kind) {
    const x0 = Math.floor((obj.x - r) / CELL), x1 = Math.floor((obj.x + r) / CELL);
    const z0 = Math.floor((obj.z - r) / CELL), z1 = Math.floor((obj.z + r) / CELL);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const k = i * 4096 + j;
      if (!this.hash.has(k)) this.hash.set(k, []);
      this.hash.get(k).push({ o: obj, kind });
    }
  }

  _near(x, z) { return this.hash.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)); }

  /** Terrain height outside the city grid (rolling hills in the forest ring and far river bank). */
  terrain(x, z) {
    const b = this.city.bridge;
    // Far bank road corridor stays flat
    if (z < CITY.riverFar && Math.abs(x) < 9) return 0;
    let dist;
    if (z < CITY.riverFar) dist = CITY.riverFar - z;
    else dist = Math.max(Math.abs(x), z) - CITY.half;
    const corridor = z < CITY.riverFar ? smoothstep(9, 30, Math.abs(x)) : 1;
    return smoothstep(2, 70, dist) * (fbm2(x * 0.011, z * 0.011, 3, 5) * 9 - 1.5) * corridor + (b ? 0 : 0);
  }

  /** Returns height; if `out` given, also fills out.surface. */
  sample(x, z, out = null) {
    const b = this.city.bridge;
    // Bridge deck
    if (b && Math.abs(x) <= b.width / 2 + 0.6 && z <= b.z0 + 2 && z >= b.z1 - 2) {
      const t = clamp((b.z0 - z) / (b.z0 - b.z1), 0, 1);
      if (out) out.surface = SURF.ASPHALT;
      return b.rise * Math.sin(Math.PI * t) + 0.02;
    }
    const L = locate(x, z);
    if (!L.inCity) {
      // River
      if (z < CITY.riverNear && z > CITY.riverFar) {
        if (out) out.surface = SURF.WATER;
        const t = (z - CITY.riverFar) / (CITY.riverNear - CITY.riverFar);
        return -1.2 - Math.sin(t * Math.PI) * 2.5;
      }
      // Riverside promenade strip north of the city
      if (z < -CITY.half && z >= CITY.riverNear) {
        if (out) out.surface = Math.abs(x) < 8 ? SURF.ASPHALT : SURF.GRASS;
        return 0.0;
      }
      if (z < CITY.riverFar && Math.abs(x) < 6) { if (out) out.surface = SURF.ASPHALT; return 0; }
      if (out) out.surface = SURF.GRASS;
      return this.terrain(x, z);
    }
    if (L.road) {
      let h = 0;
      let surface = SURF.ASPHALT;
      const near = this._near(x, z);
      if (near) {
        for (const e of near) {
          const dx = x - e.o.x, dz = z - e.o.z, d2 = dx * dx + dz * dz, r2 = e.o.r * e.o.r;
          if (d2 >= r2) continue;
          if (e.kind === 'hole') { const k = 1 - d2 / r2; h -= e.o.depth * k * k; }
          else if (this.wetness > 0.25 && d2 < r2 * 0.5) surface = SURF.WATER;
        }
      }
      if (out) out.surface = surface;
      return h;
    }
    // Inside a block
    if (out) {
      const block = this.city.blocks[L.bj * CITY.blocks + L.bi];
      const lx = L.ux - CITY.road, lz = L.uz - CITY.road; // 0..64 within block
      if (lx < CITY.sidewalk || lz < CITY.sidewalk || lx > CITY.block - CITY.sidewalk || lz > CITY.block - CITY.sidewalk) out.surface = SURF.CONCRETE;
      else {
        const gx = clamp(Math.floor((lx - CITY.sidewalk) / 2), 0, 28), gz = clamp(Math.floor((lz - CITY.sidewalk) / 2), 0, 28);
        out.surface = block.surface[gz * 29 + gx];
        if (block.interiorAt) { const r = block.interiorAt(x, z); if (r) out.surface = SURF.TILE; }
      }
    }
    return CITY.curb;
  }

  height(x, z) { return this.sample(x, z, null); }

  normal(x, z, out) {
    const e = 0.35;
    const hl = this.height(x - e, z), hr = this.height(x + e, z);
    const hd = this.height(x, z - e), hu = this.height(x, z + e);
    out.set(hl - hr, 2 * e, hd - hu).normalize();
    return out;
  }
}

/** Grip and rolling resistance per surface for the tyre model. */
export const SURFACE_GRIP = {
  [SURF.ASPHALT]: { grip: 1.0, roll: 0.012, wetLoss: 0.28, noise: 'road' },
  [SURF.CONCRETE]: { grip: 0.95, roll: 0.014, wetLoss: 0.25, noise: 'road' },
  [SURF.GRASS]: { grip: 0.62, roll: 0.05, wetLoss: 0.2, noise: 'grass' },
  [SURF.DIRT]: { grip: 0.68, roll: 0.045, wetLoss: 0.3, noise: 'gravel' },
  [SURF.GRAVEL]: { grip: 0.6, roll: 0.04, wetLoss: 0.15, noise: 'gravel' },
  [SURF.METAL]: { grip: 0.85, roll: 0.012, wetLoss: 0.35, noise: 'road' },
  [SURF.WATER]: { grip: 0.55, roll: 0.06, wetLoss: 0.0, noise: 'water' },
  [SURF.TILE]: { grip: 0.8, roll: 0.012, wetLoss: 0.2, noise: 'road' }
};
