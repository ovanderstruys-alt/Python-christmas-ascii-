// Collision world for a mostly planar city.
// Static colliders are oriented boxes / circles extruded between y0 and y1, stored in a uniform grid.
// Dynamic bodies (props and wrecks) are 2D rigid bodies on the ground plane with impulse-based
// collision response, sleeping, and a simple "knock over / pop up" visual state.

const CELL = 12;
const key = (i, j) => (i + 2048) * 4096 + (j + 2048);

// ------------------------------------------------------------------------------------------------
// Narrow phase helpers (all in the XZ plane). Rotation convention matches three.js rotation.y:
// local X axis = (cos a, -sin a), local Z axis = (sin a, cos a).
// ------------------------------------------------------------------------------------------------
export function makeOBB(x, z, hx, hz, angle = 0) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x, z, hx, hz, angle, axx: c, axz: -s, azx: s, azz: c };
}

function setOBB(o, x, z, angle) {
  o.x = x; o.z = z; o.angle = angle;
  const c = Math.cos(angle), s = Math.sin(angle);
  o.axx = c; o.axz = -s; o.azx = s; o.azz = c;
}

/** Contact from box A to box B. Returns {nx,nz,depth,px,pz} with n pointing from A towards B, or null. */
export function obbVsObb(a, b, out) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const axes = [[a.axx, a.axz, 0], [a.azx, a.azz, 0], [b.axx, b.axz, 1], [b.azx, b.azz, 1]];
  let best = Infinity, bnx = 0, bnz = 0, bOwner = 0;
  for (const [lx, lz, owner] of axes) {
    const ra = a.hx * Math.abs(a.axx * lx + a.axz * lz) + a.hz * Math.abs(a.azx * lx + a.azz * lz);
    const rb = b.hx * Math.abs(b.axx * lx + b.axz * lz) + b.hz * Math.abs(b.azx * lx + b.azz * lz);
    const d = dx * lx + dz * lz;
    const o = ra + rb - Math.abs(d);
    if (o <= 0) return null;
    if (o < best) { best = o; const sg = d < 0 ? -1 : 1; bnx = lx * sg; bnz = lz * sg; bOwner = owner; }
  }
  // Contact point: deepest vertex of the other box along the normal.
  let px, pz;
  if (bOwner === 0) {
    // Face of A: vertex of B furthest along -n
    const sx = (b.axx * -bnx + b.axz * -bnz) > 0 ? 1 : -1, sz = (b.azx * -bnx + b.azz * -bnz) > 0 ? 1 : -1;
    px = b.x + b.axx * b.hx * sx + b.azx * b.hz * sz;
    pz = b.z + b.axz * b.hx * sx + b.azz * b.hz * sz;
  } else {
    const sx = (a.axx * bnx + a.axz * bnz) > 0 ? 1 : -1, sz = (a.azx * bnx + a.azz * bnz) > 0 ? 1 : -1;
    px = a.x + a.axx * a.hx * sx + a.azx * a.hz * sz;
    pz = a.z + a.axz * a.hx * sx + a.azz * a.hz * sz;
  }
  out.nx = bnx; out.nz = bnz; out.depth = best; out.px = px; out.pz = pz;
  return out;
}

/** Circle (cx,cz,r) vs box. n points from box towards circle. */
export function circleVsObb(cx, cz, r, b, out) {
  const dx = cx - b.x, dz = cz - b.z;
  const lx = dx * b.axx + dz * b.axz, lz = dx * b.azx + dz * b.azz;
  const qx = Math.max(-b.hx, Math.min(b.hx, lx)), qz = Math.max(-b.hz, Math.min(b.hz, lz));
  let nlx = lx - qx, nlz = lz - qz;
  let d2 = nlx * nlx + nlz * nlz;
  if (d2 > r * r) return null;
  let depth;
  if (d2 < 1e-9) {
    // Centre inside the box: push out along the shallowest axis.
    const px = b.hx - Math.abs(lx), pz = b.hz - Math.abs(lz);
    if (px < pz) { nlx = Math.sign(lx) || 1; nlz = 0; depth = px + r; } else { nlx = 0; nlz = Math.sign(lz) || 1; depth = pz + r; }
  } else {
    const d = Math.sqrt(d2);
    nlx /= d; nlz /= d; depth = r - d;
  }
  out.nx = nlx * b.axx + nlz * b.azx;
  out.nz = nlx * b.axz + nlz * b.azz;
  out.depth = depth;
  out.px = b.x + qx * b.axx + qz * b.azx;
  out.pz = b.z + qx * b.axz + qz * b.azz;
  return out;
}

export function circleVsCircle(ax, az, ar, bx, bz, br, out) {
  const dx = ax - bx, dz = az - bz, d2 = dx * dx + dz * dz, rr = ar + br;
  if (d2 >= rr * rr) return null;
  const d = Math.sqrt(d2) || 1e-6;
  out.nx = dx / d; out.nz = dz / d; out.depth = rr - d;
  out.px = bx + out.nx * br; out.pz = bz + out.nz * br;
  return out;
}

// ------------------------------------------------------------------------------------------------
export class PhysicsWorld {
  constructor() {
    this.grid = new Map();
    this.statics = [];
    this.bodies = [];
    this.qid = 1;
    this._c = { nx: 0, nz: 0, depth: 0, px: 0, pz: 0 };
    this.onBodyImpact = null; // (body, speed) callback for sounds
  }

  _insert(c) {
    const i0 = Math.floor(c.minX / CELL), i1 = Math.floor(c.maxX / CELL);
    const j0 = Math.floor(c.minZ / CELL), j1 = Math.floor(c.maxZ / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = key(i, j);
      let a = this.grid.get(k);
      if (!a) { a = []; this.grid.set(k, a); }
      a.push(c);
    }
  }

  addBox(x, z, hx, hz, angle = 0, y0 = -1, y1 = 50, data = null) {
    const c = makeOBB(x, z, hx, hz, angle);
    c.type = 'box'; c.y0 = y0; c.y1 = y1; c.data = data; c.enabled = true; c._q = 0;
    const ex = Math.abs(c.axx) * hx + Math.abs(c.azx) * hz, ez = Math.abs(c.axz) * hx + Math.abs(c.azz) * hz;
    c.minX = x - ex; c.maxX = x + ex; c.minZ = z - ez; c.maxZ = z + ez;
    this.statics.push(c);
    this._insert(c);
    return c;
  }

  /** Axis-aligned convenience: from min/max corners. */
  addRect(x0, z0, x1, z1, y0 = -1, y1 = 50, data = null) {
    return this.addBox((x0 + x1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0) / 2, Math.abs(z1 - z0) / 2, 0, y0, y1, data);
  }

  addCircle(x, z, r, y0 = -1, y1 = 50, data = null) {
    const c = { type: 'circle', x, z, r, y0, y1, data, enabled: true, _q: 0, minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r };
    this.statics.push(c);
    this._insert(c);
    return c;
  }

  /** Visit static colliders overlapping the AABB (each at most once). */
  query(minX, minZ, maxX, maxZ, fn) {
    const q = ++this.qid;
    const i0 = Math.floor(minX / CELL), i1 = Math.floor(maxX / CELL);
    const j0 = Math.floor(minZ / CELL), j1 = Math.floor(maxZ / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = this.grid.get(key(i, j));
      if (!a) continue;
      for (const c of a) {
        if (c._q === q || !c.enabled) continue;
        c._q = q;
        if (c.maxX < minX || c.minX > maxX || c.maxZ < minZ || c.minZ > maxZ) continue;
        if (fn(c) === false) return;
      }
    }
  }

  // ---------------------------------------------------------------- dynamic bodies
  addBody({ shape = 'circle', r = 0.3, hx = 0.5, hz = 0.5, x, z, y = 0, angle = 0, mass = 10, friction = 4, restitution = 0.3, height = 1, data = null, canTip = false }) {
    const b = {
      shape, r, hx, hz, x, z, y, baseY: y, angle, vx: 0, vz: 0, vy: 0, w: 0, mass, invMass: 1 / mass,
      inertia: shape === 'circle' ? 0.5 * mass * r * r : mass * (hx * hx + hz * hz) / 3,
      friction, restitution, height, data, sleeping: true, sleepT: 0, canTip, tipped: 0, tipAxis: 0, tilt: 0, spin: 0,
      obb: shape === 'box' ? makeOBB(x, z, hx, hz, angle) : null, moved: true
    };
    b.invInertia = 1 / b.inertia;
    b.boundR = shape === 'circle' ? r : Math.hypot(hx, hz);
    this.bodies.push(b);
    return b;
  }

  wake(b) { b.sleeping = false; b.sleepT = 0; }

  /** Contacts of a circle against statics and bodies. Calls fn(contact, collider|body, isBody). */
  circleContacts(x, z, r, y0, y1, fn, ignoreBody = null) {
    const c = this._c;
    this.query(x - r, z - r, x + r, z + r, (s) => {
      if (s.y1 < y0 || s.y0 > y1) return;
      const hit = s.type === 'box' ? circleVsObb(x, z, r, s, c) : circleVsCircle(x, z, r, s.x, s.z, s.r, c);
      if (hit) fn(hit, s, false);
    });
    for (const b of this.bodies) {
      if (b === ignoreBody) continue;
      const dx = b.x - x, dz = b.z - z, rr = b.boundR + r;
      if (dx * dx + dz * dz > rr * rr) continue;
      if (b.y + b.height < y0 || b.y > y1) continue;
      const hit = b.shape === 'box' ? circleVsObb(x, z, r, b.obb, c) : circleVsCircle(x, z, r, b.x, b.z, b.r, c);
      if (hit) fn(hit, b, true);
    }
  }

  /** Contacts of an oriented box against statics and bodies. n points from the obstacle to the box. */
  obbContacts(obb, y0, y1, fn, ignoreBody = null) {
    const c = this._c;
    const ex = Math.abs(obb.axx) * obb.hx + Math.abs(obb.azx) * obb.hz, ez = Math.abs(obb.axz) * obb.hx + Math.abs(obb.azz) * obb.hz;
    this.query(obb.x - ex, obb.z - ez, obb.x + ex, obb.z + ez, (s) => {
      if (s.y1 < y0 || s.y0 > y1) return;
      let hit;
      if (s.type === 'box') hit = obbVsObb(s, obb, c);
      else {
        hit = circleVsObb(s.x, s.z, s.r, obb, c);
        if (hit) { hit.nx = -hit.nx; hit.nz = -hit.nz; }
      }
      if (hit) fn(hit, s, false);
    });
    const R = Math.hypot(obb.hx, obb.hz);
    for (const b of this.bodies) {
      if (b === ignoreBody) continue;
      const dx = b.x - obb.x, dz = b.z - obb.z, rr = b.boundR + R;
      if (dx * dx + dz * dz > rr * rr) continue;
      if (b.y + b.height < y0 || b.y > y1) continue;
      let hit;
      if (b.shape === 'box') hit = obbVsObb(b.obb, obb, c);
      else { hit = circleVsObb(b.x, b.z, b.r, obb, c); if (hit) { hit.nx = -hit.nx; hit.nz = -hit.nz; } }
      if (hit) fn(hit, b, true);
    }
  }

  /** 2D segment cast at height y; returns the hit fraction in [0,1] (1 = no hit). onFoot skips vehicle-only blockers. */
  raycast(x0, z0, x1, z1, y, radius = 0, onFoot = false) {
    const dx = x1 - x0, dz = z1 - z0;
    let tBest = 1;
    this.query(Math.min(x0, x1) - radius, Math.min(z0, z1) - radius, Math.max(x0, x1) + radius, Math.max(z0, z1) + radius, (s) => {
      if (y < s.y0 || y > s.y1) return;
      if (onFoot && s.data && s.data.vehicleOnly) return;
      let t;
      if (s.type === 'box') {
        // Slab test in local space (box inflated by radius)
        const ox = x0 - s.x, oz = z0 - s.z;
        const lx = ox * s.axx + oz * s.axz, lz = ox * s.azx + oz * s.azz;
        const ldx = dx * s.axx + dz * s.axz, ldz = dx * s.azx + dz * s.azz;
        let tmin = 0, tmax = 1;
        for (const [o, d, h] of [[lx, ldx, s.hx + radius], [lz, ldz, s.hz + radius]]) {
          if (Math.abs(d) < 1e-9) { if (o < -h || o > h) return; continue; }
          let ta = (-h - o) / d, tb = (h - o) / d;
          if (ta > tb) [ta, tb] = [tb, ta];
          tmin = Math.max(tmin, ta); tmax = Math.min(tmax, tb);
          if (tmin > tmax) return;
        }
        t = tmin;
      } else {
        const fx = x0 - s.x, fz = z0 - s.z, R = s.r + radius;
        const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - R * R;
        const disc = b * b - 4 * a * c;
        if (disc < 0 || a < 1e-9) return;
        t = (-b - Math.sqrt(disc)) / (2 * a);
        if (t < 0) t = c < 0 ? 0 : 1;
      }
      if (t < tBest) tBest = t;
    });
    return tBest;
  }

  // ---------------------------------------------------------------- simulation of dynamic bodies
  step(dt, ground) {
    const c = this._c;
    for (const b of this.bodies) {
      if (b.sleeping) continue;
      b.moved = true;
      // Ground friction (flat tyres / scraping) and air
      const sp = Math.hypot(b.vx, b.vz);
      if (sp > 0) {
        const dec = Math.min(sp, b.friction * dt);
        b.vx -= (b.vx / sp) * dec; b.vz -= (b.vz / sp) * dec;
      }
      b.w *= Math.max(0, 1 - 3.5 * dt);
      b.x += b.vx * dt; b.z += b.vz * dt; b.angle += b.w * dt;
      // Vertical pop (visual tumble for light props)
      const gh = ground.height(b.x, b.z);
      if (b.y > gh || b.vy > 0) {
        b.vy -= 9.81 * dt; b.y += b.vy * dt;
        if (b.y <= gh) {
          b.y = gh;
          if (b.vy < -2 && this.onBodyImpact) this.onBodyImpact(b, -b.vy * 0.5);
          b.vy = b.vy < -1.5 ? -b.vy * 0.25 : 0;
        }
      } else b.y = gh;
      if (b.spin) { b.tilt += b.spin * dt; b.spin *= Math.max(0, 1 - 2 * dt); }
      if (b.obb) setOBB(b.obb, b.x, b.z, b.angle);

      // Collide with statics
      const handle = (hit, other, isBody) => {
        if (isBody && other.sleeping) this.wake(other);
        const n = { x: hit.nx, z: hit.nz };
        // Separate
        if (isBody) {
          const tot = b.invMass + other.invMass;
          b.x += n.x * hit.depth * (b.invMass / tot); b.z += n.z * hit.depth * (b.invMass / tot);
          other.x -= n.x * hit.depth * (other.invMass / tot); other.z -= n.z * hit.depth * (other.invMass / tot);
          if (other.obb) setOBB(other.obb, other.x, other.z, other.angle);
        } else { b.x += n.x * hit.depth; b.z += n.z * hit.depth; }
        // Impulse
        const rx = hit.px - b.x, rz = hit.pz - b.z;
        // Point velocity of a body rotating about +Y: v + (w * rz, -w * rx)
        let vrx = b.vx + b.w * rz, vrz = b.vz - b.w * rx;
        let orx = 0, orz = 0;
        if (isBody) { orx = hit.px - other.x; orz = hit.pz - other.z; vrx -= other.vx + other.w * orz; vrz -= other.vz - other.w * orx; }
        const vn = vrx * n.x + vrz * n.z;
        if (vn >= 0) return;
        const rnA = rx * n.z - rz * n.x;
        let denom = b.invMass + rnA * rnA * b.invInertia;
        let rnB = 0;
        if (isBody) { rnB = orx * n.z - orz * n.x; denom += other.invMass + rnB * rnB * other.invInertia; }
        const j = -(1 + b.restitution) * vn / denom;
        b.vx += j * n.x * b.invMass; b.vz += j * n.z * b.invMass; b.w += -rnA * j * b.invInertia * 0.5;
        if (isBody) { other.vx -= j * n.x * other.invMass; other.vz -= j * n.z * other.invMass; other.w -= -rnB * j * other.invInertia * 0.5; }
        if (-vn > 2.5 && this.onBodyImpact) this.onBodyImpact(b, -vn);
      };
      if (b.shape === 'box') this.obbContacts(b.obb, b.y + 0.1, b.y + b.height, handle, b);
      else this.circleContacts(b.x, b.z, b.r, b.y + 0.05, b.y + b.height, handle, b);
      if (b.obb) setOBB(b.obb, b.x, b.z, b.angle);

      // Sleep
      if (Math.hypot(b.vx, b.vz) < 0.06 && Math.abs(b.w) < 0.06 && Math.abs(b.vy) < 0.01 && b.y <= gh + 0.01) {
        b.sleepT += dt;
        if (b.sleepT > 0.6) { b.sleeping = true; b.vx = b.vz = b.w = b.vy = 0; }
      } else b.sleepT = 0;
    }
  }

  /** Apply an impulse to a body at a world point (from the vehicle or the player). */
  impulse(b, jx, jz, px, pz, up = 0) {
    this.wake(b);
    b.vx += jx * b.invMass; b.vz += jz * b.invMass;
    const rx = px - b.x, rz = pz - b.z;
    b.w += (rz * jx - rx * jz) * b.invInertia * 0.5;
    const sp = Math.hypot(jx, jz) * b.invMass;
    if (b.canTip && sp > 3.5) {
      b.vy = Math.min(5, sp * 0.35 + up);
      b.tipped = 1; b.tipAxis = Math.atan2(jx, jz); b.spin = sp * 2.5;
    }
  }
}
