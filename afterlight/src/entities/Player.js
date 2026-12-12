// The on-foot survivor: kinematic controller + a procedurally animated low-poly humanoid rig
// (idle breathing, walk/run cycles with foot-synced phase, turning lean, reaching, kneeling to
// search, sitting in the car) and a battery-powered flashlight.
import * as THREE from 'three';
import { CharacterController } from '../physics/CharacterController.js';
import { clamp, damp, dampAngle, wrapAngle, lerp } from '../core/math.js';
import { SURF } from '../world/CityGenerator.js';

const _v = new THREE.Vector3();
const _sample = { surface: 0 };
const _up = new THREE.Vector3(0, 1, 0);

function limb(mat, len, r0, r1, seg = 8) {
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1);
  g.translate(0, -len / 2, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}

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
    this.buildRig(world.materials);
    this.flashlight = new THREE.SpotLight(0xfff4e0, 0, 32, 0.42, 0.55, 1.4);
    this.flashlight.castShadow = false;
    world.scene.add(this.flashlight, this.flashlight.target);
  }

  buildRig(mats) {
    const jacket = mats.solid('fabric', 0x4a5040);
    const pants = mats.solid('fabric', 0x2c3038);
    const skin = mats.solid('skin');
    const boots = mats.solid('rubber', 0x2a2420);
    const pack = mats.solid('fabric', 0x5a4a32);
    const hair = mats.solid('fabric', 0x2a2018);
    const root = new THREE.Group();
    root.name = 'player';
    const hips = new THREE.Group(); hips.position.y = 0.98; root.add(hips);
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, 0.2), pants); pelvis.castShadow = true; hips.add(pelvis);
    const spine = new THREE.Group(); spine.position.y = 0.08; hips.add(spine);
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.16, 0.5, 10), jacket);
    torso.position.y = 0.27; torso.scale.z = 0.68; torso.castShadow = true; spine.add(torso);
    const chest = new THREE.Group(); chest.position.y = 0.5; spine.add(chest);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, 0.08, 8), jacket); collar.position.y = 0.02; chest.add(collar);
    const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.16), pack); backpack.position.set(0, -0.2, -0.18); backpack.castShadow = true; chest.add(backpack);
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.32, 8), mats.solid('fabric', 0x3a4a3a)); roll.rotation.z = Math.PI / 2; roll.position.set(0, 0.02, -0.2); chest.add(roll);
    const neck = new THREE.Group(); neck.position.y = 0.06; chest.add(neck);
    const head = new THREE.Group(); head.position.y = 0.08; neck.add(head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), skin); skull.scale.set(0.92, 1.08, 1); skull.position.y = 0.1; skull.castShadow = true; head.add(skull);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair); cap.position.y = 0.12; cap.scale.set(0.95, 1, 1.02); head.add(cap);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, 0.09), hair); brim.position.set(0, 0.155, 0.1); head.add(brim);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.04, 0.03), skin); nose.position.set(0, 0.09, 0.1); head.add(nose);
    const arms = [], legs = [];
    for (const side of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(side * 0.21, -0.02, 0); chest.add(sh);
      const upper = limb(jacket, 0.3, 0.055, 0.06); sh.add(upper);
      const elbow = new THREE.Group(); elbow.position.y = -0.3; sh.add(elbow);
      const fore = limb(jacket, 0.27, 0.045, 0.052); elbow.add(fore);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.035), skin); hand.position.y = -0.31; hand.castShadow = true; elbow.add(hand);
      arms.push({ sh, elbow, side, hand });
      const hip = new THREE.Group(); hip.position.set(side * 0.1, -0.06, 0); hips.add(hip);
      const thigh = limb(pants, 0.44, 0.065, 0.085); hip.add(thigh);
      const knee = new THREE.Group(); knee.position.y = -0.44; hip.add(knee);
      const shin = limb(pants, 0.42, 0.05, 0.062); knee.add(shin);
      const ankle = new THREE.Group(); ankle.position.y = -0.42; knee.add(ankle);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.25), boots); foot.position.set(0, -0.03, 0.05); foot.castShadow = true; ankle.add(foot);
      legs.push({ hip, knee, ankle, side });
    }
    // Flashlight held in the right hand when on
    const torch = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.18, 8), mats.solid('darkMetal'));
    torch.rotation.x = Math.PI / 2; torch.position.set(0, -0.33, 0.05);
    arms[0].elbow.add(torch);
    this.torch = torch;
    this.rig = { root, hips, spine, chest, neck, head, arms, legs };
    this.world.scene.add(root);
  }

  get pos() { return this.ctrl.pos; }

  teleport(x, z, yaw = this.yaw) {
    this.ctrl.teleport(x, z);
    this.yaw = this.moveYaw = yaw;
  }

  startAction(type, dur) { this.action = { type, t: 0, dur }; }

  /** move: {x,y} input; camYaw: camera heading; returns nothing. */
  update(dt, move, run, camYaw, canSprint) {
    const mag = Math.min(1, Math.hypot(move.x, move.y));
    const busy = this.action && (this.action.type === 'search' || this.action.type === 'cut');
    this.running = run && mag > 0.5 && canSprint && !busy;
    const maxSpeed = busy ? 0 : this.running ? 4.7 : 1.85 + mag * 0.35;
    const desired = _v.set(0, 0, 0);
    if (mag > 0.05 && !busy) {
      // Camera-relative: forward is the camera heading (0 = north/-Z)
      const ang = camYaw + Math.atan2(move.x, move.y);
      desired.set(Math.sin(ang), 0, -Math.cos(ang)).multiplyScalar(maxSpeed * mag);
      this.moveYaw = Math.atan2(desired.x, desired.z);
    }
    this.ctrl.update(dt, desired);
    const v = this.ctrl.vel;
    this.speed = Math.hypot(v.x, v.z);
    // Turn body toward the movement direction
    const prevYaw = this.yaw;
    if (this.speed > 0.2) this.yaw = dampAngle(this.yaw, this.moveYaw, this.running ? 9 : 11, dt);
    this.turnRate = damp(this.turnRate, wrapAngle(this.yaw - prevYaw) / Math.max(dt, 1e-4), 8, dt);

    // Footsteps synced to the gait phase
    const stride = this.running ? 2.3 : 1.35;
    this.phase += (this.speed * dt / stride) * Math.PI * 2;
    const stepIndex = Math.floor(this.phase / Math.PI);
    if (stepIndex !== this.lastStepPhase && this.speed > 0.4) {
      this.lastStepPhase = stepIndex;
      this.world.ground.sample(this.pos.x, this.pos.z, _sample);
      const wetPuddle = this.world.weather.wetness > 0.4 && (_sample.surface === SURF.ASPHALT || _sample.surface === SURF.CONCRETE);
      this.game.bus.emit('footstep', { surface: wetPuddle ? SURF.WATER : _sample.surface, run: this.running, x: this.pos.x, z: this.pos.z });
    }
    if (this.action) {
      this.action.t += dt;
      if (this.action.t >= this.action.dur) this.action = null;
    }
    // Flashlight battery
    if (this.flashlightOn) {
      this.battery = Math.max(0, this.battery - dt * 0.12);
      if (this.battery <= 0) { this.flashlightOn = false; this.game.bus.emit('toast', { text: 'Flashlight battery is dead', kind: 'warn' }); }
    }
  }

  animate(dt, t) {
    const r = this.rig;
    r.root.visible = this.visible;
    if (!this.visible) return;
    const sp = this.speed;
    const walkW = clamp(sp / 1.8, 0, 1), runW = clamp((sp - 2.2) / 2.2, 0, 1);
    const ph = this.phase;
    const s = Math.sin(ph), c = Math.cos(ph);
    const legAmp = lerp(0.45, 0.85, runW) * walkW;
    const armAmp = lerp(0.35, 0.95, runW) * walkW;
    const breathe = Math.sin(t * 1.7) * 0.012;
    let crouch = 0, reach = 0, cut = 0;
    if (this.action) {
      const k = this.action.t / this.action.dur;
      const env = Math.sin(Math.min(1, k) * Math.PI);
      if (this.action.type === 'search') crouch = clamp(Math.min(k * 5, (1 - k) * 5), 0, 1);
      else if (this.action.type === 'reach' || this.action.type === 'drink') reach = env;
      else if (this.action.type === 'cut') { crouch = 0.35 * clamp(Math.min(k * 5, (1 - k) * 5), 0, 1); cut = env; }
    }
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
    // Hips: bob, sway and crouch
    const bob = Math.abs(c) * lerp(0.03, 0.07, runW) * walkW;
    r.hips.position.y = 0.98 - bob - crouch * 0.42 + breathe * 0.3;
    r.hips.rotation.y = s * 0.12 * walkW;
    r.hips.rotation.z = -this.turnRate * 0.03 * walkW;
    // Spine leans forward with speed and when crouching / reaching
    r.spine.rotation.x = lerp(0.04, 0.25, runW) * walkW + crouch * 0.35 + reach * 0.25 + cut * 0.2;
    r.spine.rotation.y = -s * 0.1 * walkW;
    r.spine.rotation.z = clamp(-this.turnRate * 0.05, -0.2, 0.2);
    r.chest.scale.set(1 + breathe, 1 + breathe * 0.5, 1 + breathe);
    // Legs
    for (const L of r.legs) {
      const p = L.side < 0 ? 0 : Math.PI;
      const ls = Math.sin(ph + p), lc = Math.cos(ph + p);
      L.hip.rotation.x = -ls * legAmp - crouch * 1.3;
      L.hip.rotation.z = L.side * 0.03;
      L.knee.rotation.x = Math.max(0, lc) * lerp(0.7, 1.4, runW) * walkW + Math.max(0, -ls) * 0.25 * walkW + crouch * 2.1;
      L.ankle.rotation.x = -crouch * 0.8 + Math.max(0, ls) * 0.2 * walkW;
    }
    // Arms swing opposite to legs; right arm reaches/cuts during actions; holds the torch forward
    for (const A of r.arms) {
      const p = A.side < 0 ? Math.PI : 0;
      const as = Math.sin(ph + p);
      let shx = as * armAmp, elb = -0.25 - lerp(0.2, 1.1, runW) * walkW * (0.5 + 0.5 * Math.max(0, -as));
      if (A.side < 0 && this.flashlightOn && runW < 0.5) { shx = -0.95; elb = -0.35; }
      if (A.side < 0 && reach > 0) { shx = lerp(shx, -1.35, reach); elb = lerp(elb, -0.15, reach); }
      if (cut > 0) { shx = lerp(shx, -1.2 - Math.sin(this.action.t * 14) * 0.15 * cut, cut); elb = lerp(elb, -0.4, cut); }
      if (crouch > 0 && !cut) { shx = lerp(shx, -0.9 + Math.sin(t * 6 + A.side) * 0.25, crouch); elb = lerp(elb, -0.7, crouch); }
      A.sh.rotation.x = shx;
      A.sh.rotation.z = -A.side * (0.08 + runW * 0.08);
      A.elbow.rotation.x = elb;
    }
    // Head: counter the hips, look slightly down while crouching
    r.head.rotation.y = -r.hips.rotation.y * 0.6;
    r.head.rotation.x = crouch * 0.3 - reach * 0.2;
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

  serialize() { return { x: this.pos.x, z: this.pos.z, yaw: this.yaw, battery: this.battery, flashlight: this.flashlightOn }; }
}
