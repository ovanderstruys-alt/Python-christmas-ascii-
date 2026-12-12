// Kinematic character controller: a vertical capsule approximated by a circle on the ground plane,
// with acceleration, collision sliding, step-up onto curbs, gravity and light pushing of props.
import * as THREE from 'three';
import { damp } from '../core/math.js';

export class CharacterController {
  constructor(world, ground) {
    this.world = world;
    this.ground = ground;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.radius = 0.34;
    this.height = 1.8;
    this.stepHeight = 0.45;
    this.onGround = true;
    this.extraColliders = []; // e.g. the player's car OBB
    this.blocked = false;
  }

  teleport(x, z) {
    this.pos.set(x, this.ground.height(x, z), z);
    this.vel.set(0, 0, 0);
  }

  /** desired: Vector3 horizontal velocity. */
  update(dt, desired) {
    const accel = this.onGround ? 14 : 2;
    this.vel.x = damp(this.vel.x, desired.x, accel, dt);
    this.vel.z = damp(this.vel.z, desired.z, accel, dt);
    const prevX = this.pos.x, prevZ = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // Resolve collisions (a few iterations for corners)
    const y0 = this.pos.y + this.stepHeight, y1 = this.pos.y + this.height;
    this.blocked = false;
    for (let it = 0; it < 3; it++) {
      let any = false;
      this.world.circleContacts(this.pos.x, this.pos.z, this.radius, y0, y1, (hit, other, isBody) => {
        if (isBody && other.mass < 120) {
          // Light props get nudged instead of fully blocking.
          const push = Math.max(0, this.vel.x * -hit.nx + this.vel.z * -hit.nz) * 6;
          if (push > 0) this.world.impulse(other, -hit.nx * push, -hit.nz * push, hit.px, hit.pz);
          this.pos.x += hit.nx * hit.depth * 0.5; this.pos.z += hit.nz * hit.depth * 0.5;
        } else {
          this.pos.x += hit.nx * hit.depth; this.pos.z += hit.nz * hit.depth;
        }
        const vn = this.vel.x * hit.nx + this.vel.z * hit.nz;
        if (vn < 0) { this.vel.x -= vn * hit.nx; this.vel.z -= vn * hit.nz; }
        any = true; this.blocked = true;
      });
      for (const obb of this.extraColliders) {
        if (!obb || !obb.enabled) continue;
        const c = {};
        const hit = circleObb(this.pos.x, this.pos.z, this.radius, obb, c);
        if (hit) {
          this.pos.x += hit.nx * hit.depth; this.pos.z += hit.nz * hit.depth;
          const vn = this.vel.x * hit.nx + this.vel.z * hit.nz;
          if (vn < 0) { this.vel.x -= vn * hit.nx; this.vel.z -= vn * hit.nz; }
          any = true; this.blocked = true;
        }
      }
      if (!any) break;
    }

    // Ground following with step-up limit
    const h = this.ground.height(this.pos.x, this.pos.z);
    if (h - this.pos.y > this.stepHeight) {
      // Too high to step onto: undo horizontal move
      this.pos.x = prevX; this.pos.z = prevZ;
      this.vel.x = this.vel.z = 0;
    } else if (h >= this.pos.y - 0.05) {
      this.pos.y = damp(this.pos.y, h, 25, dt);
      if (Math.abs(this.pos.y - h) < 0.02) this.pos.y = h;
      this.vel.y = 0;
      this.onGround = true;
    } else {
      // Falling
      this.vel.y -= 9.81 * dt;
      this.pos.y += this.vel.y * dt;
      if (this.pos.y <= h) { this.pos.y = h; this.vel.y = 0; this.onGround = true; }
      else this.onGround = this.pos.y - h < 0.3;
    }
  }
}

function circleObb(cx, cz, r, b, out) {
  const dx = cx - b.x, dz = cz - b.z;
  const lx = dx * b.axx + dz * b.axz, lz = dx * b.azx + dz * b.azz;
  const qx = Math.max(-b.hx, Math.min(b.hx, lx)), qz = Math.max(-b.hz, Math.min(b.hz, lz));
  let nlx = lx - qx, nlz = lz - qz;
  const d2 = nlx * nlx + nlz * nlz;
  if (d2 > r * r) return null;
  let depth;
  if (d2 < 1e-9) {
    const px = b.hx - Math.abs(lx), pz = b.hz - Math.abs(lz);
    if (px < pz) { nlx = Math.sign(lx) || 1; nlz = 0; depth = px + r; } else { nlx = 0; nlz = Math.sign(lz) || 1; depth = pz + r; }
  } else { const d = Math.sqrt(d2); nlx /= d; nlz /= d; depth = r - d; }
  out.nx = nlx * b.axx + nlz * b.azx; out.nz = nlx * b.axz + nlz * b.azz; out.depth = depth;
  return out;
}
