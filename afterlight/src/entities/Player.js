// The on-foot survivor: kinematic controller + a procedurally animated humanoid rig (idle breathing,
// walk/run cycles with foot-synced phase and heel-to-toe roll, turning lean, reaching, kneeling to
// search, jumping, falling, landing, climbing onto ledges and sitting in the car) and a
// battery-powered flashlight.
import * as THREE from 'three';
import { CharacterController } from '../physics/CharacterController.js';
import { buildCharacter } from './CharacterModel.js';
import { clamp, damp, dampAngle, wrapAngle, lerp } from '../core/math.js';
import { SURF } from '../world/CityGenerator.js';

const _v = new THREE.Vector3();
const _sample = { surface: 0 };
const _up = new THREE.Vector3(0, 1, 0);

export const GAIT = {
  walkSpeed: 1.7, walkExtra: 0.3, runSpeed: 4.7,
  walkStride: 1.9,   // metres per full gait cycle (two steps) when walking
  runStride: 3.1,
  jumpStamina: 7,
  safeDrop: 3.6,     // falls up to this height are free
  dropDamage: 20     // health per metre beyond the safe height
};

export class Player {
  constructor(game) {
    this.game = game;
    const world = game.world;
    this.world = world;
    this.ctrl = new CharacterController(world.physics, world.ground);
    this.yaw = 0;            // body facing
    this.moveYaw = 0;
    this.speed = 0;
    this.phase = 0;
    this.lastStepPhase = 0;
    this.action = null;      // { type: 'reach'|'search'|'drink'|'cut', t, dur }
    this.seated = false;
    this.flashlightOn = false;
    this.battery = 100;
    this.running = false;
    this.turnRate = 0;
    this.visible = true;
    this.air = 0;            // 0 grounded .. 1 airborne (smoothed for animation)
    this.landT = 0;          // time left in the landing recovery
    this.landImpact = 0;     // 0..1 strength of the last landing
    this.landDip = 0;        // camera dip after landing (metres)
    this.mantleK = 0;
    this.ledgeTimer = 0;
    this.buildRig();
    this.flashlight = new THREE.SpotLight(0xfff4e0, 0, 32, 0.42, 0.55, 1.4);
    this.flashlight.castShadow = false;
    world.scene.add(this.flashlight, this.flashlight.target);
  }

  buildRig() {
    const c = buildCharacter();
    this.torch = c.torch;
    this.rig = c;
    this.world.scene.add(c.root);
  }

  get pos() { return this.ctrl.pos; }
  get airborne() { return this.ctrl.airborne; }
  get climbing() { return !!this.ctrl.mantle; }

  teleport(x, z, yaw = this.yaw, y = null) {
    this.ctrl.teleport(x, z, y);
    this.yaw = this.moveYaw = yaw;
    this.air = 0; this.landT = 0; this.landDip = 0;
  }

  startAction(type, dur) { this.action = { type, t: 0, dur }; }

  /** move: {x,y} input; camYaw: camera heading; jump: jump pressed this frame. */
  update(dt, move, run, camYaw, canSprint, jump = false) {
    const g = this.game;
    const mag = Math.min(1, Math.hypot(move.x, move.y));
    const busy = this.action && (this.action.type === 'search' || this.action.type === 'cut');
    const air = this.ctrl.airborne;
    this.running = run && mag > 0.5 && canSprint && !busy && !this.ctrl.mantle;
    let maxSpeed = busy ? 0 : this.running ? GAIT.runSpeed : GAIT.walkSpeed + mag * GAIT.walkExtra;
    if (this.landT > 0 && !air) maxSpeed *= lerp(1, 0.35, this.landImpact);
    const desired = _v.set(0, 0, 0);
    if (mag > 0.05 && !busy) {
      // Camera-relative: forward is the camera heading (0 = north/-Z)
      const ang = camYaw + Math.atan2(move.x, move.y);
      desired.set(Math.sin(ang), 0, -Math.cos(ang)).multiplyScalar(maxSpeed * mag);
      this.moveYaw = Math.atan2(desired.x, desired.z);
    }
    const canJump = !busy && !this.seated && (g.survival ? g.survival.stamina >= GAIT.jumpStamina * 0.8 : true);
    if (jump && !canJump && !busy && g.survival && !this.ctrl.airborne) g.bus.emit('toast', { text: 'Too exhausted to jump', kind: 'warn' });
    this.ctrl.update(dt, desired, jump && canJump, canJump);
    for (const e of this.ctrl.events) this.onMoveEvent(e);

    const v = this.ctrl.vel;
    this.speed = Math.hypot(v.x, v.z);
    // Turn body toward the movement direction
    const prevYaw = this.yaw;
    if (this.speed > 0.2 && !this.ctrl.mantle) this.yaw = dampAngle(this.yaw, this.moveYaw, this.running ? 9 : air ? 5 : 11, dt);
    this.turnRate = damp(this.turnRate, wrapAngle(this.yaw - prevYaw) / Math.max(dt, 1e-4), 8, dt);
    this.air = damp(this.air, this.ctrl.airborne ? 1 : 0, this.ctrl.airborne ? 14 : 22, dt);
    this.mantleK = this.ctrl.mantle ? Math.min(1, this.ctrl.mantle.t / this.ctrl.mantle.dur) : 0;
    this.landT = Math.max(0, this.landT - dt);
    this.landDip = damp(this.landDip, 0, 7, dt);

    // Footsteps synced to the gait phase (only while on the ground)
    if (!this.ctrl.airborne && !this.ctrl.mantle) {
      const stride = this.running ? GAIT.runStride : GAIT.walkStride;
      this.phase += (this.speed * dt / stride) * Math.PI * 2;
      const stepIndex = Math.floor(this.phase / Math.PI);
      if (stepIndex !== this.lastStepPhase && this.speed > 0.4) {
        this.lastStepPhase = stepIndex;
        this.step(this.running);
      }
    }
    // Pushing into something climbable while on the ground: teach the jump once
    if (this.ctrl.ledgeHint !== null && this.ctrl.ledgeHint <= 1.95 && mag > 0.5) {
      this.ledgeTimer += dt;
      if (this.ledgeTimer > 0.6 && g.flags && !g.flags.jumpHint) {
        g.flags.jumpHint = true;
        g.bus.emit('toast', { text: g.input?.lastDevice === 'touch' ? 'Tap Jump to climb onto it' : 'Press Space to jump and climb onto it', kind: 'info' });
      }
    } else this.ledgeTimer = 0;

    if (this.action) {
      this.action.t += dt;
      if (this.action.t >= this.action.dur) this.action = null;
    }
    // Flashlight battery
    if (this.flashlightOn) {
      this.battery = Math.max(0, this.battery - dt * 0.12);
      if (this.battery <= 0) { this.flashlightOn = false; g.bus.emit('toast', { text: 'Flashlight battery is dead', kind: 'warn' }); }
    }
  }

  step(run, volume = 1) {
    this.world.ground.sample(this.pos.x, this.pos.z, _sample);
    let surface = _sample.surface;
    const on = this.ctrl.standingOn;
    if (on) surface = on.data && (on.data.type === 'wreck' || on.data.type === 'pump' || on.data.type === 'container' || on.data.type === 'loft' || on.data.type === 'scaffold' || on.data.type === 'dumpster') ? SURF.METAL : on.data && on.data.type === 'furniture' ? SURF.TILE : SURF.CONCRETE;
    else if (this.world.weather.wetness > 0.4 && (surface === SURF.ASPHALT || surface === SURF.CONCRETE)) surface = SURF.WATER;
    this.game.bus.emit('footstep', { surface, run, x: this.pos.x, z: this.pos.z, volume });
  }

  onMoveEvent(e) {
    const g = this.game;
    if (e === 'jump') {
      if (g.survival) g.survival.stamina = Math.max(0, g.survival.stamina - GAIT.jumpStamina);
      g.bus.emit('sfx', { name: 'jump' });
      if (g.stats) g.stats.jumps = (g.stats.jumps || 0) + 1;
      return;
    }
    if (e === 'mantle') { g.bus.emit('sfx', { name: 'climb' }); return; }
    if (e === 'bump') { g.bus.emit('sfx', { name: 'bump' }); return; }
    if (e && e.type === 'land') {
      const drop = e.drop;
      this.landImpact = clamp((e.speed - 3) / 7, 0, 1);
      this.landT = 0.18 + this.landImpact * 0.45;
      this.landDip = Math.min(0.35, 0.05 + e.speed * 0.03);
      this.step(true, 0.6 + this.landImpact);
      if (e.speed > 4.5) g.bus.emit('sfx', { name: 'land', volume: Math.min(1, e.speed / 10) });
      if (drop > GAIT.safeDrop && g.survival) {
        const dmg = (drop - GAIT.safeDrop) * GAIT.dropDamage;
        g.survival.damage(dmg, 'a bad fall');
        if (dmg > 18 && Math.random() < 0.35 && !g.survival.dead) {
          g.survival.bleeding = true;
          g.bus.emit('toast', { text: 'You landed badly and cut yourself. You are bleeding.', kind: 'bad' });
        } else g.bus.emit('toast', { text: 'That drop hurt.', kind: 'warn' });
      }
    }
  }

  animate(dt, t) {
    const r = this.rig;
    r.root.visible = this.visible;
    if (!this.visible) return;
    const sp = this.speed;
    const ground = 1 - this.air;
    const walkW = clamp(sp / 1.6, 0, 1) * ground * (this.ctrl.mantle ? 0 : 1);
    const runW = clamp((sp - 2.3) / 2.0, 0, 1);
    const ph = this.phase;
    const s = Math.sin(ph), c = Math.cos(ph);
    const legAmp = lerp(0.5, 0.82, runW) * walkW;
    const armAmp = lerp(0.3, 0.9, runW) * walkW;
    const breathe = Math.sin(t * 1.5) * 0.012;
    let crouch = 0, reach = 0, cut = 0;
    if (this.action) {
      const k = this.action.t / this.action.dur;
      const env = Math.sin(Math.min(1, k) * Math.PI);
      if (this.action.type === 'search') crouch = clamp(Math.min(k * 5, (1 - k) * 5), 0, 1);
      else if (this.action.type === 'reach' || this.action.type === 'drink') reach = env;
      else if (this.action.type === 'cut') { crouch = 0.35 * clamp(Math.min(k * 5, (1 - k) * 5), 0, 1); cut = env; }
    }
    // Landing squash
    const land = this.landT > 0 ? Math.sin(Math.min(1, this.landT / (0.18 + this.landImpact * 0.45)) * Math.PI * 0.5) * (0.25 + this.landImpact * 0.75) : 0;
    crouch = Math.max(crouch, land * 0.55);
    if (this.seated) {
      // Root transform is set by the game from the car's seat
      r.hips.position.y = 0.55; r.hips.rotation.set(0, 0, 0);
      r.spine.rotation.set(-0.2, 0, 0);
      for (const L of r.legs) { L.hip.rotation.set(-1.45, 0, L.side * 0.08); L.knee.rotation.x = 1.5; L.ankle.rotation.x = -0.1; }
      for (const A of r.arms) { A.sh.rotation.set(-1.1, 0, -A.side * 0.15); A.elbow.rotation.x = -0.6; }
      r.head.rotation.set(0, 0, 0);
      return;
    }
    r.root.position.copy(this.pos);
    r.root.quaternion.setFromAxisAngle(_up, this.yaw);

    // Airborne pose: rising = knees tucked, arms up; falling = legs reaching down, arms out for balance
    const vy = this.ctrl.vel.y;
    const rise = clamp(vy / 4, 0, 1) * this.air, fall = clamp(-vy / 5, 0, 1) * this.air;
    const tuck = this.air * (0.55 + rise * 0.45) * (1 - fall * 0.5);
    // Mantle: hands plant on the ledge, body pulls up and swings the legs over
    const mk = this.mantleK, mw = this.ctrl.mantle ? Math.sin(Math.min(1, mk * 1.4) * Math.PI * 0.5) : 0;

    // Hips: bob (lowest as each foot plants), sway, crouch
    const bob = (1 - Math.abs(s)) * lerp(0.035, 0.07, runW) * walkW;
    r.hips.position.y = 0.98 - bob - crouch * 0.42 + breathe * 0.3 - tuck * 0.1 - mw * 0.25;
    r.hips.rotation.y = s * lerp(0.1, 0.16, runW) * walkW;
    r.hips.rotation.z = -this.turnRate * 0.03 * walkW + c * 0.04 * walkW * (1 - runW);
    r.hips.rotation.x = 0;
    // Spine leans forward with speed and when crouching / reaching / climbing
    r.spine.rotation.x = lerp(0.05, 0.28, runW) * walkW + crouch * 0.35 + reach * 0.25 + cut * 0.2 + tuck * 0.22 - fall * 0.08 + mw * 0.55;
    r.spine.rotation.y = -s * lerp(0.08, 0.14, runW) * walkW;
    r.spine.rotation.z = clamp(-this.turnRate * 0.05, -0.2, 0.2);
    r.chest.scale.set(1 + breathe, 1 + breathe * 0.5, 1 + breathe);
    // Legs: thigh swing, knee lifts in the swing phase, heel strike and toe-off at the ankle
    for (const L of r.legs) {
      const p = L.side < 0 ? 0 : Math.PI;
      const ls = Math.sin(ph + p), lc = Math.cos(ph + p);
      const swing = Math.max(0, lc); // leg moving forward through the air
      let hip = -ls * legAmp - crouch * 1.3;
      let knee = swing * lerp(0.75, 1.5, runW) * walkW + Math.max(0, -ls) * 0.22 * walkW + crouch * 2.1;
      let ankle = -crouch * 0.8 + (ls > 0 ? -ls * 0.25 : -ls * 0.35) * walkW * (1 - swing * 0.6);
      // Air: one leg leads (asymmetric tuck), the other trails
      const lead = L.side < 0 ? 1 : 0.7;
      hip = lerp(hip, -0.95 * lead * tuck + fall * -0.35, this.air);
      knee = lerp(knee, 1.5 * lead * tuck + fall * 0.35, this.air);
      ankle = lerp(ankle, -0.3 * this.air, this.air);
      if (mw > 0) { hip = lerp(hip, L.side < 0 ? -1.5 : -0.6, mw); knee = lerp(knee, L.side < 0 ? 2.0 : 1.1, mw); }
      L.hip.rotation.x = hip;
      L.hip.rotation.z = L.side * (0.03 + fall * 0.12);
      L.knee.rotation.x = knee;
      L.ankle.rotation.x = ankle;
    }
    // Arms swing opposite to legs, forearms lag; right arm reaches/cuts during actions; holds the torch forward
    for (const A of r.arms) {
      const p = A.side < 0 ? Math.PI : 0;
      const as = Math.sin(ph + p);
      let shx = as * armAmp, elb = -0.22 - lerp(0.15, 1.15, runW) * walkW * (0.55 + 0.45 * Math.max(0, -as));
      let shz = -A.side * (0.08 + runW * 0.08);
      if (A.side < 0 && this.flashlightOn && runW < 0.5 && this.air < 0.5 && !mw) { shx = -0.95; elb = -0.35; }
      if (A.side < 0 && reach > 0) { shx = lerp(shx, -1.35, reach); elb = lerp(elb, -0.15, reach); }
      if (cut > 0) { shx = lerp(shx, -1.2 - Math.sin(this.action.t * 14) * 0.15 * cut, cut); elb = lerp(elb, -0.4, cut); }
      if (crouch > 0 && !cut) { shx = lerp(shx, -0.9 + Math.sin(t * 6 + A.side) * 0.25 * (land > 0 ? 0 : 1), crouch); elb = lerp(elb, -0.7, crouch); }
      // Air: arms swing up on take-off, spread out while falling
      shx = lerp(shx, -1.6 * rise - 0.4 * fall - 0.5 * (1 - rise - fall), this.air);
      elb = lerp(elb, -0.5, this.air);
      shz = lerp(shz, -A.side * (0.25 + fall * 0.9), this.air);
      if (mw > 0) { const push = clamp((mk - 0.35) / 0.65, 0, 1); shx = lerp(shx, lerp(-2.7, -0.6, push), mw); elb = lerp(elb, lerp(-0.2, -1.2, push), mw); shz = lerp(shz, -A.side * 0.2, mw); }
      A.sh.rotation.x = shx;
      A.sh.rotation.z = shz;
      A.elbow.rotation.x = elb;
    }
    // Head: counter the hips, look slightly down while crouching, look at the ledge while climbing
    r.head.rotation.y = -r.hips.rotation.y * 0.7 - r.spine.rotation.y * 0.5;
    r.head.rotation.x = crouch * 0.3 - reach * 0.2 - r.spine.rotation.x * 0.45 + fall * 0.25;
    this.torch.visible = this.flashlightOn;
  }

  /** Aim the flashlight: from the camera in first person, from the hand otherwise. */
  updateFlashlight(camera, firstPerson, inCar) {
    const L = this.flashlight;
    const on = this.flashlightOn && !inCar;
    L.intensity = on ? 70 * (0.6 + 0.4 * Math.min(1, this.battery / 30)) : 0;
    if (!on) return;
    const dir = camera.getWorldDirection(_v);
    if (firstPerson) {
      L.position.copy(camera.position).addScaledVector(dir, 0.3);
      L.position.y -= 0.15;
    } else {
      L.position.set(this.pos.x, this.pos.y + 1.25, this.pos.z);
      L.position.x += Math.sin(this.yaw) * 0.35; L.position.z += Math.cos(this.yaw) * 0.35;
      // blend toward the body facing so the beam follows the character
      dir.set(lerp(dir.x, Math.sin(this.yaw), 0.4), dir.y * 0.6 - 0.12, lerp(dir.z, Math.cos(this.yaw), 0.4)).normalize();
    }
    L.target.position.copy(L.position).addScaledVector(dir, 10);
    L.target.updateMatrixWorld();
  }

  serialize() { return { x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw, battery: this.battery, flashlight: this.flashlightOn }; }
}
