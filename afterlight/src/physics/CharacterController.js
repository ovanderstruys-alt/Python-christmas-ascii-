// Kinematic character controller: a vertical capsule approximated by a circle on the ground plane,
// with acceleration, collision sliding, step-up onto curbs, gravity, jumping (with coyote time and
// input buffering), standing on top of colliders (crates, cars, containers, furniture), mantling
// onto ledges that are within reach, head bumps under platforms, landing reports for fall damage
// and light pushing of props.
import * as THREE from 'three';
import { damp } from '../core/math.js';
import { circleVsObb, circleVsCircle } from './PhysicsWorld.js';

export const JUMP = {
  speed: 5.55,       // take-off speed (m/s): apex of about 1.14 m under JUMP.gravity
  gravity: 13.5,     // slightly heavier than real gravity for a snappier arc
  coyote: 0.13,      // seconds after leaving a ledge during which a jump still counts
  buffer: 0.16,      // seconds a jump press is remembered before landing
  reach: 0.8,        // how far above the feet a ledge can be grabbed while airborne
  mantleTime: 0.42
};

const _c = { nx: 0, nz: 0, depth: 0, px: 0, pz: 0 };
const WAIST = 1.05;  // colliders starting above this height (from the feet) are overhead, not walls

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
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.apexY = 0;          // highest point of the current airborne phase (fall height)
    this.mantle = null;      // { from, to, t, dur }
    this.events = [];        // 'jump' | {type:'land', drop, speed} | 'mantle' | 'bump'
    this.ledgeHint = null;   // top height of a ledge the player is pushing against while grounded
    this.standingOn = null;  // collider the feet rest on (null = terrain)
  }

  teleport(x, z, y = null) {
    this.pos.set(x, y ?? this.ground.height(x, z), z);
    this.vel.set(0, 0, 0);
    this.onGround = true;
    this.mantle = null;
    this.apexY = this.pos.y;
  }

  get airborne() { return !this.onGround && !this.mantle; }

  /** Highest walkable surface under a circle at (x, z) whose top is at or below maxY. */
  floorAt(x, z, maxY, r = this.radius * 0.6) {
    let y = this.ground.height(x, z);
    let on = null;
    this.world.query(x - r, z - r, x + r, z + r, (s) => {
      if (s.y1 > maxY || s.y1 <= y || (s.data && (s.data.vehicleOnly || s.data.noStand))) return;
      const hit = s.type === 'box' ? circleVsObb(x, z, r, s, _c) : circleVsCircle(x, z, r, s.x, s.z, s.r, _c);
      if (hit) { y = s.y1; on = s; }
    });
    this._on = on;
    return y;
  }

  /** True if a standing capsule fits at (x, feetY, z). */
  clearAt(x, z, feetY, r = this.radius) {
    let clear = true;
    this.world.circleContacts(x, z, r, feetY + 0.05, feetY + this.height, (hit, s, isBody) => {
      if (!isBody && s.data && s.data.vehicleOnly) return;
      clear = false;
    });
    return clear;
  }

  /** desired: Vector3 horizontal velocity; jump: jump pressed this frame; canJump: stamina etc. */
  update(dt, desired, jump = false, canJump = true) {
    this.events.length = 0;
    if (jump) this.jumpBuffer = JUMP.buffer;
    else this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    if (this.mantle) { this._updateMantle(dt); return; }

    const accel = this.onGround ? 14 : 3.2;
    this.vel.x = damp(this.vel.x, desired.x, accel, dt);
    this.vel.z = damp(this.vel.z, desired.z, accel, dt);

    // ------------------------------------------------------------ take-off
    this.coyote = this.onGround ? JUMP.coyote : Math.max(0, this.coyote - dt);
    if (this.jumpBuffer > 0 && this.coyote > 0 && canJump) {
      this.vel.y = JUMP.speed;
      this.onGround = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
      this.apexY = this.pos.y;
      this.events.push('jump');
    }

    const prevX = this.pos.x, prevZ = this.pos.z, prevY = this.pos.y;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    if (!this.onGround) {
      this.vel.y -= JUMP.gravity * dt;
      this.pos.y += this.vel.y * dt;
      this.apexY = Math.max(this.apexY, this.pos.y);
    }

    // ------------------------------------------------------------ walls
    const feet = this.pos.y;
    const lo = feet + (this.onGround ? this.stepHeight : 0.06);
    this.blocked = false;
    let ledge = null;
    this.ledgeHint = null;
    for (let it = 0; it < 3; it++) {
      let any = false;
      this.world.circleContacts(this.pos.x, this.pos.z, this.radius, lo, feet + WAIST, (hit, other, isBody) => {
        if (!isBody && other.data && other.data.vehicleOnly) return;
        if (!isBody && other.y0 > feet + WAIST) return;
        if (isBody && other.mass < 120) {
          // Light props get nudged instead of fully blocking.
          const push = Math.max(0, this.vel.x * -hit.nx + this.vel.z * -hit.nz) * 6;
          if (push > 0) this.world.impulse(other, -hit.nx * push, -hit.nz * push, hit.px, hit.pz);
          this.pos.x += hit.nx * hit.depth * 0.5; this.pos.z += hit.nz * hit.depth * 0.5;
        } else {
          this.pos.x += hit.nx * hit.depth; this.pos.z += hit.nz * hit.depth;
        }
        // Pressing into a static whose top is within reach: a ledge to climb
        if (!isBody) {
          const into = -(desired.x * hit.nx + desired.z * hit.nz);
          const top = other.y1;
          if (into > 0.6 && top - feet > this.stepHeight && top - feet <= JUMP.reach + (this.onGround ? 1.2 : 0)) {
            const cand = { top, nx: hit.nx, nz: hit.nz };
            if (!ledge || top < ledge.top) ledge = cand;
          }
        }
        const vn = this.vel.x * hit.nx + this.vel.z * hit.nz;
        if (vn < 0) { this.vel.x -= vn * hit.nx; this.vel.z -= vn * hit.nz; }
        any = true; this.blocked = true;
      });
      for (const obb of this.extraColliders) {
        if (!obb || !obb.enabled) continue;
        const hit = circleVsObb(this.pos.x, this.pos.z, this.radius, obb, _c);
        if (hit) {
          this.pos.x += hit.nx * hit.depth; this.pos.z += hit.nz * hit.depth;
          const vn = this.vel.x * hit.nx + this.vel.z * hit.nz;
          if (vn < 0) { this.vel.x -= vn * hit.nx; this.vel.z -= vn * hit.nz; }
          any = true; this.blocked = true;
        }
      }
      if (!any) break;
    }

    // Terrain that rises too steeply (embankments) blocks like a wall
    const th = this.ground.height(this.pos.x, this.pos.z);
    if (th - this.pos.y > (this.onGround ? this.stepHeight : 0.05) && th > prevY + 0.05) {
      this.pos.x = prevX; this.pos.z = prevZ;
      this.vel.x = this.vel.z = 0;
    }

    // ------------------------------------------------------------ ceilings
    if (this.vel.y > 0) {
      const head = this.pos.y + this.height;
      let ceil = Infinity;
      this.world.circleContacts(this.pos.x, this.pos.z, this.radius * 0.8, feet + WAIST, head + 0.02, (hit, s, isBody) => {
        if (isBody || (s.data && s.data.vehicleOnly)) return;
        if (s.y0 > feet + WAIST && s.y0 < ceil) ceil = s.y0;
      });
      if (ceil < Infinity && head > ceil) {
        this.pos.y = ceil - this.height - 0.01;
        this.vel.y = 0;
        this.events.push('bump');
      }
    }

    // ------------------------------------------------------------ mantle onto a ledge
    if (ledge && !this.onGround && ledge.top - this.pos.y <= JUMP.reach && this.vel.y < 3.2) {
      if (this.tryMantle(ledge)) return;
    }
    if (ledge && this.onGround) this.ledgeHint = ledge.top - this.pos.y;

    // ------------------------------------------------------------ floor
    if (this.onGround) {
      const fy = this.floorAt(this.pos.x, this.pos.z, this.pos.y + this.stepHeight);
      this.standingOn = this._on;
      if (fy < this.pos.y - 0.32) {
        // Walked off an edge: start falling (coyote time still allows a late jump)
        this.onGround = false;
        this.vel.y = 0;
        this.apexY = this.pos.y;
      } else {
        this.pos.y = fy > this.pos.y ? damp(this.pos.y, fy, 22, dt) : damp(this.pos.y, fy, 30, dt);
        if (Math.abs(this.pos.y - fy) < 0.015) this.pos.y = fy;
        this.vel.y = 0;
      }
    } else {
      // Surfaces we were above at the start of the step can catch us
      const fy = this.floorAt(this.pos.x, this.pos.z, Math.max(prevY, this.pos.y) + 0.02);
      if (this.pos.y <= fy && this.vel.y <= 0) {
        const speed = -this.vel.y;
        const drop = this.apexY - fy;
        this.pos.y = fy;
        this.vel.y = 0;
        this.onGround = true;
        this.standingOn = this._on;
        this.events.push({ type: 'land', drop, speed });
      }
    }
  }

  /** Climb onto a ledge if there is room on top. Returns true when a mantle started. */
  tryMantle(ledge) {
    const reachIn = this.radius + 0.32;
    const tx = this.pos.x - ledge.nx * reachIn, tz = this.pos.z - ledge.nz * reachIn;
    const top = this.floorAt(tx, tz, ledge.top + 0.02, this.radius * 0.5);
    if (Math.abs(top - ledge.top) > 0.06) return false;
    if (!this.clearAt(tx, tz, top, this.radius * 0.9)) return false;
    this.mantle = { from: this.pos.clone(), to: new THREE.Vector3(tx, top, tz), t: 0, dur: JUMP.mantleTime * (0.75 + 0.35 * Math.min(1, (top - this.pos.y) / JUMP.reach)) };
    this.vel.set(0, 0, 0);
    this.events.push('mantle');
    return true;
  }

  _updateMantle(dt) {
    const m = this.mantle;
    m.t += dt;
    const k = Math.min(1, m.t / m.dur);
    // Rise first, then roll forward over the edge
    const up = 1 - Math.pow(1 - Math.min(1, k / 0.6), 2);
    const fwd = k < 0.35 ? 0 : Math.pow((k - 0.35) / 0.65, 1.4);
    this.pos.set(
      m.from.x + (m.to.x - m.from.x) * fwd,
      m.from.y + (m.to.y - m.from.y) * up,
      m.from.z + (m.to.z - m.from.z) * fwd
    );
    if (k >= 1) {
      this.pos.copy(m.to);
      this.mantle = null;
      this.onGround = true;
      this.apexY = this.pos.y;
      this.floorAt(this.pos.x, this.pos.z, this.pos.y + 0.02);
      this.standingOn = this._on;
    }
  }
}
