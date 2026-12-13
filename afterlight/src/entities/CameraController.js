// Camera rig: smooth chase and cockpit cameras for driving, third/first person on foot, a slow
// cinematic orbit for the menu, with collision against buildings, look input and impact shake.
import * as THREE from 'three';
import { clamp, damp, dampAngle, wrapAngle, lerp } from '../core/math.js';

const _t = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _look = new THREE.Vector3();

export const CAMERA_MODES = { car: ['chase', 'cockpit'], foot: ['third', 'first'] };

export class CameraController {
  constructor(game, camera) {
    this.game = game;
    this.camera = camera;
    this.carMode = 'chase';
    this.footMode = 'third';
    this.heading = 0;        // 0 = north (-Z), radians clockwise
    this.pitch = -0.12;
    this.orbitYaw = 0;       // user look offset while driving
    this.orbitPitch = 0;
    this.lookIdle = 0;
    this.shake = 0;
    this.pos = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.dist = 5.5;
    this.baseFov = 62;
    this.menuT = 0;
    this.initialized = false;
    this.bob = 0;
  }

  get firstPerson() { return this.game.inCar ? this.carMode === 'cockpit' : this.footMode === 'first'; }

  cycle() {
    if (this.game.inCar) this.carMode = this.carMode === 'chase' ? 'cockpit' : 'chase';
    else this.footMode = this.footMode === 'third' ? 'first' : 'third';
    this.initialized = false;
  }

  addShake(a) { this.shake = Math.min(1.2, this.shake + a); }

  applyLook(dx, dy, sens, invert) {
    const k = 0.0042 * sens;
    const yawD = dx * k, pitchD = dy * k * (invert ? 1 : -1);
    if (this.game.inCar) {
      this.orbitYaw = wrapAngle(this.orbitYaw + yawD);
      this.orbitPitch = clamp(this.orbitPitch + pitchD, -0.5, 0.6);
      if (Math.abs(dx) + Math.abs(dy) > 0.5) this.lookIdle = 0;
    } else {
      this.heading = wrapAngle(this.heading + yawD);
      this.pitch = clamp(this.pitch + pitchD, this.footMode === 'first' ? -1.35 : -1.0, this.footMode === 'first' ? 1.3 : 0.6);
    }
  }

  /** Clamp a camera position so it does not pass through buildings or below the ground. */
  collide(from, to, radius = 0.25) {
    const P = this.game.world.physics;
    const t = P.raycast(from.x, from.z, to.x, to.z, (from.y + to.y) * 0.5, radius, !this.game.inCar);
    if (t < 1) to.lerpVectors(from, to, Math.max(0.08, t - 0.04));
    const gh = this.game.world.ground.height(to.x, to.z) + 0.3;
    if (to.y < gh) to.y = gh;
    return to;
  }

  update(dt) {
    const g = this.game, cam = this.camera;
    if (g.state.base === 'menu' || g.state.current === 'loading') return this.updateMenu(dt);
    if (g.inCar) this.updateCar(dt); else this.updateFoot(dt);
    // Shake
    if (this.shake > 0.001) {
      const s = this.shake * 0.12;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
      this.shake = damp(this.shake, 0, 6, dt);
    }
    cam.updateMatrixWorld();
  }

  updateCar(dt) {
    const car = this.game.car, cam = this.camera, p = car.physics;
    const yaw = p.yaw; // car heading in three's rotation-y sense (0 = +Z)
    const kmh = car.speedKmh;
    this.lookIdle += dt;
    if (this.lookIdle > 1.6 && kmh > 8) {
      this.orbitYaw = dampAngle(this.orbitYaw, 0, 2.5, dt);
      this.orbitPitch = damp(this.orbitPitch, 0, 2.5, dt);
    }
    if (this.carMode === 'cockpit') {
      car.seatPoint(cam.position);
      _q.copy(p.quat);
      _e.set(this.orbitPitch * 0.8 - 0.1, this.orbitYaw + Math.PI, 0, 'YXZ');
      cam.quaternion.copy(_q).multiply(new THREE.Quaternion().setFromEuler(_e));
      cam.near = 0.05;
      cam.fov = damp(cam.fov, 74 + Math.min(10, kmh * 0.05), 3, dt);
      cam.updateProjectionMatrix();
      this.heading = wrapAngle(Math.PI - yaw - this.orbitYaw);
      this.initialized = true;
      return;
    }
    cam.near = 0.1;
    // Chase: orbit around the car, behind its heading
    const camYaw = yaw + this.orbitYaw + Math.PI; // direction from car to camera
    const dist = 6.0 + Math.min(2.4, kmh * 0.02);
    const height = 2.05 + this.orbitPitch * 3.2;
    _t.copy(p.pos); _t.y += 1.05;
    const desired = _d.set(_t.x + Math.sin(camYaw) * dist, _t.y + height, _t.z + Math.cos(camYaw) * dist);
    this.collide(_t, desired, 0.3);
    if (!this.initialized) { this.pos.copy(desired); this.target.copy(_t); this.initialized = true; }
    const stiff = 7 + Math.min(6, kmh * 0.05);
    this.pos.x = damp(this.pos.x, desired.x, stiff, dt);
    this.pos.z = damp(this.pos.z, desired.z, stiff, dt);
    this.pos.y = damp(this.pos.y, desired.y, 5, dt);
    // Keep within collision after smoothing
    this.collide(_t, this.pos, 0.2);
    // Look slightly ahead of the car
    const fwd = _look.set(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(Math.min(4, Math.abs(p.speed) * 0.25) * Math.sign(p.speed || 1));
    this.target.x = damp(this.target.x, _t.x + fwd.x, 10, dt);
    this.target.y = damp(this.target.y, _t.y + 0.25, 10, dt);
    this.target.z = damp(this.target.z, _t.z + fwd.z, 10, dt);
    cam.position.copy(this.pos);
    cam.lookAt(this.target);
    cam.fov = damp(cam.fov, this.baseFov + Math.min(14, kmh * 0.11), 3, dt);
    cam.updateProjectionMatrix();
    _d.subVectors(this.target, this.pos);
    this.heading = Math.atan2(_d.x, -_d.z);
  }

  updateFoot(dt) {
    const pl = this.game.player, cam = this.camera;
    cam.near = 0.06;
    const h = this.heading, pt = this.pitch;
    const dir = _d.set(Math.sin(h) * Math.cos(pt), Math.sin(pt), -Math.cos(h) * Math.cos(pt));
    // Vertical follow: tight on the ground, softer through jumps and climbs so the view does not jerk
    if (!this.footInit) { this.footY = pl.pos.y; this.footInit = true; }
    const vk = pl.airborne || pl.climbing ? 9 : 20;
    this.footY = damp(this.footY, pl.pos.y, vk, dt);
    if (Math.abs(this.footY - pl.pos.y) > 3) this.footY = pl.pos.y;
    const footY = this.footY - pl.landDip;
    if (this.footMode === 'first') {
      // One dip per footstep (the gait phase advances by PI per step), sideways sway once per stride
      const amp = Math.min(1, pl.speed / 2) * (pl.airborne ? 0 : 1);
      const bobY = -Math.abs(Math.sin(pl.phase)) * (pl.running ? 0.05 : 0.032) * amp;
      const bobX = Math.sin(pl.phase) * 0.022 * amp;
      const crouch = pl.action && pl.action.type === 'search' ? 0.55 : 0;
      cam.position.set(pl.pos.x + Math.cos(h) * bobX, footY + 1.64 + bobY - crouch, pl.pos.z + Math.sin(h) * bobX);
      cam.position.addScaledVector(_look.set(Math.sin(h), 0, -Math.cos(h)), 0.12);
      _t.copy(cam.position).add(dir);
      cam.lookAt(_t);
      pl.visible = false;
      cam.fov = damp(cam.fov, 72, 4, dt);
    } else {
      pl.visible = true;
      const crouch = pl.action && pl.action.type === 'search' ? 0.35 : 0;
      _t.set(pl.pos.x, footY + 1.55 - crouch, pl.pos.z);
      // Over-the-shoulder offset to the right of the view direction
      const right = _look.set(Math.cos(h), 0, Math.sin(h));
      _t.addScaledVector(right, 0.36);
      const dist = 3.6;
      const desired = new THREE.Vector3(_t.x - dir.x * dist, _t.y - dir.y * dist + 0.15, _t.z - dir.z * dist);
      const from = new THREE.Vector3(pl.pos.x, _t.y, pl.pos.z);
      this.collide(from, desired, 0.22);
      if (!this.initialized) { this.pos.copy(desired); this.initialized = true; }
      this.pos.x = damp(this.pos.x, desired.x, 18, dt);
      this.pos.y = damp(this.pos.y, desired.y, 18, dt);
      this.pos.z = damp(this.pos.z, desired.z, 18, dt);
      this.collide(from, this.pos, 0.18);
      cam.position.copy(this.pos);
      cam.lookAt(_t.x + dir.x * 4, _t.y + dir.y * 4, _t.z + dir.z * 4);
      cam.fov = damp(cam.fov, 65, 4, dt);
    }
    cam.updateProjectionMatrix();
  }

  /** Slow cinematic orbit around the car at the start location for the title screen. */
  updateMenu(dt) {
    const g = this.game, cam = this.camera;
    this.menuT += dt;
    const c = g.car ? g.car.pos : _t.set(0, 0, 0);
    const a = this.menuT * 0.05 + 2.2;
    const r = 9 + Math.sin(this.menuT * 0.07) * 2;
    cam.position.set(c.x + Math.sin(a) * r, c.y + 2.2 + Math.sin(this.menuT * 0.1) * 0.6, c.z + Math.cos(a) * r);
    this.collide(_d.copy(c).setY(c.y + 1.5), cam.position, 0.3);
    cam.lookAt(c.x, c.y + 0.9, c.z);
    cam.fov = 50; cam.near = 0.1;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /** Reset when switching between car and foot so the camera starts behind the subject. */
  snap(heading) {
    if (heading !== undefined) this.heading = heading;
    this.footInit = false;
    this.orbitYaw = 0; this.orbitPitch = 0;
    this.initialized = false;
  }
}

void lerp;
