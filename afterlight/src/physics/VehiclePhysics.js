// Raycast vehicle: a 6-DOF rigid body on four spring/damper suspension rays with a combined-slip
// tyre model, an engine with torque curve and automatic gearbox, fuel use, damage and collisions.
import * as THREE from 'three';
import { clamp, smoothstep, lerp } from '../core/math.js';
import { SURFACE_GRIP } from '../world/Ground.js';
import { SURF } from '../world/CityGenerator.js';
import { makeOBB } from './PhysicsWorld.js';

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _f = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Vector3(), _r = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _sample = { surface: 0 };

export const VEHICLE_SPEC = {
  mass: 1250,
  halfWidth: 0.86, halfLength: 2.06, // collision footprint
  bottom: -0.32, top: 0.95, // relative to the body origin (centre of mass)
  wheelRadius: 0.32,
  restLength: 0.34,
  spring: 34000,
  damperBump: 2900,
  damperRebound: 3600,
  antiRoll: 9000,
  wheelX: 0.73,
  wheelFront: 1.3, wheelRear: -1.25,
  wheelY: -0.12,           // suspension attach height relative to CoM
  maxSteer: 0.62,
  torque: 195,             // Nm peak
  idleRPM: 850, redline: 6900,
  gears: [3.35, 2.08, 1.45, 1.1, 0.86],
  reverse: 3.2,
  finalDrive: 4.06,
  efficiency: 0.86,
  frontBias: 0.42,         // AWD torque split
  brakeFront: 5200, brakeRear: 3000,
  handbrake: 4200,
  dragCoef: 0.5,
  tankSize: 45
};

export class VehiclePhysics {
  constructor(spec = VEHICLE_SPEC) {
    this.spec = spec;
    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.angVel = new THREE.Vector3();
    this.force = new THREE.Vector3();
    this.torque = new THREE.Vector3();
    const m = spec.mass, w = 1.75, h = 1.3, l = 4.1;
    // Inertia (box) with extra roll/pitch inertia for stability.
    this.invI = new THREE.Vector3(1 / (m / 12 * (h * h + l * l) * 1.3), 1 / (m / 12 * (w * w + l * l)), 1 / (m / 12 * (w * w + h * h) * 1.8));
    this.wheels = [];
    for (const [front, side] of [[1, -1], [1, 1], [0, -1], [0, 1]]) {
      this.wheels.push({
        local: new THREE.Vector3(side * spec.wheelX, spec.wheelY, front ? spec.wheelFront : spec.wheelRear),
        front: !!front, side, comp: 0, prevComp: 0, contact: false, surface: SURF.ASPHALT, load: 0,
        spin: 0, spinVel: 0, skid: 0, slip: 0, hubOffset: spec.restLength, contactPoint: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0)
      });
    }
    // Controls & powertrain state
    this.steer = 0;
    this.throttle = 0; this.brake = 0; this.handbrake = false;
    this.gear = 1; this.shiftTimer = 0; this.reverseTimer = 0;
    this.rpm = 0;
    this.engine = 'off'; // off | cranking | running
    this.crankTimer = 0;
    this.misfire = 0;
    this.fuel = 10;
    this.condition = { engine: 100, body: 100, tyres: 100 };
    this.wetness = 0;
    this.speed = 0;      // signed forward speed m/s
    this.obb = makeOBB(0, 0, spec.halfWidth, spec.halfLength, 0);
    this.events = [];    // drained by the Car entity each frame
    this.skidAmount = 0;
    this.surfaceNoise = 'road';
    this.groundSpeed = 0;
    this.airborne = 0;
    this.braking = false;
    this.reversing = false;
    this.wheelSpinVis = 0;
    this.lastImpact = 0;
    this.upsideTimer = 0;
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }

  get forward() { return _f.set(0, 0, 1).applyQuaternion(this.quat); }
  get yaw() { const f = _a.set(0, 0, 1).applyQuaternion(this.quat); return Math.atan2(f.x, f.z); }
  get upY() { return _a.set(0, 1, 0).applyQuaternion(this.quat).y; }

  reset(x, y, z, yaw) {
    this.pos.set(x, y, z);
    this.quat.setFromAxisAngle(UP, yaw);
    this.vel.set(0, 0, 0); this.angVel.set(0, 0, 0);
    for (const w of this.wheels) { w.comp = w.prevComp = 0.1; w.contact = false; }
    this.upsideTimer = 0;
  }

  // ---------------------------------------------------------------- engine control
  startEngine() {
    if (this.engine !== 'off') return;
    this.engine = 'cranking';
    this.crankTimer = this.condition.engine < 30 ? 1.5 : 0.9;
    this.emit('crank', { weak: this.condition.engine < 30 });
  }

  stopEngine(reason = 'off') {
    if (this.engine === 'off') return;
    this.engine = 'off';
    this.emit('engineStop', { reason });
  }

  get powerFactor() { return 0.42 + 0.58 * smoothstep(0, 75, this.condition.engine); }

  engineTorque(rpm) {
    const x = rpm / 1000;
    return this.spec.torque * (0.55 + 0.45 * smoothstep(1, 4.3, x) - 0.28 * smoothstep(5.2, 7.2, x));
  }

  _powertrain(dt, input, fwdSpeed) {
    const s = this.spec;
    // Engine state machine
    if (this.engine === 'cranking') {
      this.crankTimer -= dt;
      this.rpm = 250 + Math.sin(this.crankTimer * 40) * 80;
      if (this.crankTimer <= 0) {
        if (this.fuel <= 0.01) { this.engine = 'off'; this.rpm = 0; this.emit('startFail', { reason: 'fuel' }); }
        else if (this.condition.engine <= 3) { this.engine = 'off'; this.rpm = 0; this.emit('startFail', { reason: 'engine' }); }
        else { this.engine = 'running'; this.rpm = s.idleRPM + 500; this.emit('engineStart'); }
      }
    }
    const running = this.engine === 'running';

    // Gear selection (automatic) with drive / reverse switching on the pedals
    let throttle = input.throttle, brake = input.brake;
    if (running && this.shiftTimer <= 0) {
      if (this.gear > 0 && fwdSpeed < 0.6 && brake > 0.4 && throttle < 0.1) {
        this.reverseTimer += dt;
        if (this.reverseTimer > 0.3) { this.gear = -1; this.reverseTimer = 0; this.emit('shift', { gear: -1 }); }
      } else if (this.gear < 0 && fwdSpeed > -0.6 && throttle > 0.4 && brake < 0.1) {
        this.reverseTimer += dt;
        if (this.reverseTimer > 0.2) { this.gear = 1; this.reverseTimer = 0; this.emit('shift', { gear: 1 }); }
      } else this.reverseTimer = 0;
    }
    if (this.gear < 0) { const t = throttle; throttle = brake; brake = t; }
    this.reversing = this.gear < 0;
    this.braking = brake > 0.05;
    this.throttle = throttle;
    this.brake = brake;

    const ratio = (this.gear < 0 ? -s.reverse : s.gears[this.gear - 1]) * s.finalDrive;
    const r = s.wheelRadius;
    const wheelRPM = (fwdSpeed / (2 * Math.PI * r)) * 60;
    const lockedRPM = Math.abs(wheelRPM * ratio);
    let driveForce = 0;
    if (running) {
      if (this.shiftTimer > 0) this.shiftTimer -= dt;
      // Clutch: slips at low wheel speed so the engine can rev while launching.
      const launchRPM = s.idleRPM + throttle * 2600;
      const targetRPM = Math.max(lockedRPM, lockedRPM < launchRPM ? lerp(lockedRPM, launchRPM, 0.85) : 0, s.idleRPM);
      this.rpm = lerp(this.rpm, targetRPM, 1 - Math.exp(-(this.shiftTimer > 0 ? 6 : 14) * dt));
      let torque = this.engineTorque(this.rpm) * throttle;
      if (this.rpm > s.redline) torque = 0; // limiter
      if (this.gear < 0 && fwdSpeed < -7) torque *= Math.max(0, 1 - (-fwdSpeed - 7) * 0.5); // reverse speed limit
      if (this.shiftTimer > 0) torque *= 0.1;
      // Misfires on a badly damaged engine
      if (this.condition.engine < 35) {
        if (this.misfire > 0) { this.misfire -= dt; torque *= 0.15; }
        else if (Math.random() < dt * (35 - this.condition.engine) * 0.05) { this.misfire = 0.08 + Math.random() * 0.2; this.emit('misfire'); }
      }
      // Fuel starvation sputter
      if (this.fuel < 0.6 && Math.random() < dt * 2) { torque *= 0.2; this.emit('misfire'); }
      driveForce = (torque * ratio * s.efficiency * this.powerFactor) / r;
      // Engine braking when off-throttle
      if (throttle < 0.05 && Math.abs(fwdSpeed) > 1) driveForce -= Math.sign(fwdSpeed) * Math.min(900, 90 * Math.abs(ratio) * (this.rpm / s.redline));

      // Automatic upshift/downshift
      if (this.gear > 0 && this.shiftTimer <= 0) {
        if (this.rpm > 6300 && this.gear < s.gears.length && throttle > 0.1) { this.gear++; this.shiftTimer = 0.28; this.emit('shift', { gear: this.gear, up: true }); }
        else if (this.gear > 1 && lockedRPM < 2300) { this.gear--; this.shiftTimer = 0.2; this.emit('shift', { gear: this.gear, up: false }); }
      }
      // Fuel consumption (litres per second)
      const burn = (0.0045 + throttle * (this.rpm / s.redline) * 0.052) * (1.6 - this.powerFactor * 0.6);
      this.fuel = Math.max(0, this.fuel - burn * dt);
      if (this.fuel <= 0) { this.stopEngine('fuel'); this.emit('outOfFuel'); }
      // Stall at idle with a wrecked engine
      if (this.condition.engine < 12 && throttle < 0.05 && Math.random() < dt * 0.08) this.stopEngine('stall');
    } else if (this.engine === 'off') {
      this.rpm = Math.max(0, this.rpm - 3000 * dt);
    }
    return driveForce;
  }

  // ---------------------------------------------------------------- simulation
  step(dt, input, ground, world) {
    const s = this.spec;
    this.force.set(0, -9.81 * s.mass, 0);
    this.torque.set(0, 0, 0);
    const R = this.quat;
    const up = _n.set(0, 1, 0).applyQuaternion(R);
    const fwdBody = _f.set(0, 0, 1).applyQuaternion(R).clone();
    const rightBody = _s.set(1, 0, 0).applyQuaternion(R).clone();
    const fwdSpeed = this.vel.dot(fwdBody);
    this.speed = fwdSpeed;

    // Steering: speed-sensitive limit and rate
    const speedAbs = Math.abs(fwdSpeed);
    const maxSteer = s.maxSteer * (1 / (1 + speedAbs * 0.075));
    const target = clamp(input.steer, -1, 1) * maxSteer;
    const rate = (Math.abs(target) < Math.abs(this.steer) ? 3.6 : 2.4) * (1 / (1 + speedAbs * 0.02));
    this.steer += clamp(target - this.steer, -rate * dt, rate * dt);
    this.handbrake = !!input.handbrake;

    const driveForce = this._powertrain(dt, input, fwdSpeed);
    const tyreFactor = 0.72 + 0.28 * (this.condition.tyres / 100);

    let contacts = 0, skid = 0, wheelSurfaceNoise = 'road';
    const down = _d.copy(up).negate();
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const P = _a.copy(w.local).applyQuaternion(R).add(this.pos);
      const maxLen = s.restLength + s.wheelRadius;
      let hit = false, t = maxLen;
      if (down.y < -0.3) {
        // Iterative ray / heightfield intersection
        let h = ground.sample(P.x, P.z, _sample);
        let tt = (P.y - h) / -down.y;
        const qx = P.x + down.x * tt, qz = P.z + down.z * tt;
        h = ground.sample(qx, qz, _sample);
        tt = (P.y - h) / -down.y;
        if (tt <= maxLen && tt > -0.4) { hit = true; t = Math.max(0, tt); }
      }
      w.prevComp = w.comp;
      if (!hit) {
        w.contact = false; w.comp = 0; w.load = 0; w.skid = 0;
        w.hubOffset = s.restLength;
        continue;
      }
      contacts++;
      w.contact = true;
      w.surface = _sample.surface;
      const comp = maxLen - t;
      w.comp = comp;
      w.hubOffset = t - s.wheelRadius;
      const C = w.contactPoint.copy(P).addScaledVector(down, t);
      ground.normal(C.x, C.z, w.normal);
      const n = w.normal;
      // Spring + damper (+ bump stop)
      const compVel = (w.comp - w.prevComp) / dt;
      let Fs = s.spring * comp + (compVel > 0 ? s.damperBump : s.damperRebound) * compVel;
      if (comp > s.restLength * 0.85) Fs += (comp - s.restLength * 0.85) * s.spring * 8;
      Fs = Math.max(0, Fs);
      w.load = Fs;
      this._applyForce(_b.copy(up).multiplyScalar(Fs * Math.max(0.2, up.dot(n))), P);

      // Tyre frame projected on the ground plane
      const steer = w.front ? this.steer : 0;
      const cs = Math.cos(steer), sn = Math.sin(steer);
      const fw = _c.copy(fwdBody).multiplyScalar(cs).addScaledVector(rightBody, -sn);
      fw.addScaledVector(n, -fw.dot(n)).normalize();
      const sd = _r.crossVectors(n, fw).negate().normalize(); // right-hand side direction
      // Contact point velocity
      const rel = _b.copy(C).sub(this.pos);
      const vC = new THREE.Vector3().crossVectors(this.angVel, rel).add(this.vel);
      const vf = vC.dot(fw), vs = vC.dot(sd);
      const surf = SURFACE_GRIP[w.surface] || SURFACE_GRIP[SURF.ASPHALT];
      if (surf.noise !== 'road') wheelSurfaceNoise = surf.noise;
      const mu = surf.grip * (1 - surf.wetLoss * this.wetness) * tyreFactor * 1.05;
      const Fz = Fs;
      const share = s.mass / 4;
      // Longitudinal
      let Fx = 0;
      const rear = !w.front;
      const lockRear = this.handbrake && rear;
      if (!lockRear) {
        Fx += driveForce * (w.front ? s.frontBias : 1 - s.frontBias) * 0.5;
      }
      const brakeF = this.brake * (w.front ? s.brakeFront : s.brakeRear) + (lockRear ? s.handbrake : 0);
      if (brakeF > 0) Fx -= Math.sign(vf) * Math.min(brakeF, (Math.abs(vf) * share) / dt * 0.5);
      Fx -= Math.sign(vf) * Math.min(surf.roll * Fz, (Math.abs(vf) * share) / dt * 0.25);
      // Lateral (slip angle, Pacejka-like)
      const slipAngle = Math.atan2(vs, Math.max(Math.abs(vf), 4.0));
      let latMu = mu * (lockRear ? 0.55 : 1);
      let Fy = -latMu * Fz * Math.sin(1.35 * Math.atan(9 * slipAngle));
      // Low-speed lateral stiction so the car does not creep sideways on slopes
      if (Math.abs(vf) < 1.5) Fy = clamp(-vs * share / dt * 0.6, -latMu * Fz, latMu * Fz);
      // Friction circle
      const maxF = mu * Fz * (lockRear ? 0.85 : 1.08);
      const mag = Math.hypot(Fx, Fy);
      w.skid = 0;
      if (mag > maxF && mag > 1) {
        const k = maxF / mag;
        w.skid = Math.min(1, (mag - maxF) / maxF + (lockRear && Math.abs(vf) > 2 ? 0.5 : 0));
        Fx *= k; Fy *= k;
      }
      const lateralSlip = Math.abs(vs) / Math.max(1, Math.abs(vf) + Math.abs(vs));
      if (Math.abs(vf) + Math.abs(vs) > 4) w.skid = Math.max(w.skid, smoothstep(0.12, 0.45, lateralSlip));
      if (lockRear && Math.abs(vf) > 1.5) w.skid = Math.max(w.skid, 0.7);
      skid = Math.max(skid, w.skid * (w.surface === SURF.ASPHALT || w.surface === SURF.CONCRETE ? 1 : 0.6));
      // Apply tyre forces at a point lifted toward the CoM (reduces body roll)
      const lift = -rel.dot(up) * 0.55;
      const A = _b.copy(C).addScaledVector(up, lift);
      const tf = fw.clone().multiplyScalar(Fx).addScaledVector(sd, Fy);
      this._applyForce(tf, A);
      // Wheel spin for visuals
      const wheelSpin = lockRear || (this.brake > 0.95 && Math.abs(vf) > 3 && mag > maxF) ? 0 : vf / s.wheelRadius;
      w.spinVel = (Math.abs(driveForce) * 0.5 > maxF && !lockRear && this.throttle > 0.6 && Math.abs(vf) < 12) ? wheelSpin + Math.sign(driveForce) * 12 : wheelSpin;
    }
    for (const w of this.wheels) w.spin += w.spinVel * dt;

    // Anti-roll bars
    for (const [l, r] of [[0, 1], [2, 3]]) {
      const wl = this.wheels[l], wr = this.wheels[r];
      if (!wl.contact || !wr.contact) continue;
      const f = (wl.comp - wr.comp) * s.antiRoll;
      this._applyForce(_b.copy(up).multiplyScalar(f), _a.copy(wl.local).applyQuaternion(R).add(this.pos));
      this._applyForce(_b.copy(up).multiplyScalar(-f), _a.copy(wr.local).applyQuaternion(R).add(this.pos));
    }

    // Aerodynamic drag
    const v = this.vel.length();
    this.force.addScaledVector(this.vel, -s.dragCoef * v);

    // Chassis corners vs ground (keeps the body above ground when flipped or bottoming out)
    for (const cx of [-0.85, 0.85]) for (const cy of [s.bottom + 0.05, s.top]) for (const cz of [-2.0, 2.0]) {
      const P = _a.set(cx, cy, cz).applyQuaternion(R).add(this.pos);
      const h = ground.height(P.x, P.z);
      const pen = h - P.y;
      if (pen > 0) {
        const rel = _b.copy(P).sub(this.pos);
        const vP = new THREE.Vector3().crossVectors(this.angVel, rel).add(this.vel);
        const fN = pen * 220000 - Math.min(0, vP.y) * 18000;
        const vh = Math.hypot(vP.x, vP.z);
        const fric = new THREE.Vector3(vP.x, 0, vP.z).multiplyScalar(vh > 1e-4 ? -Math.min(Math.max(0, fN) * 0.6, vh * 4000) / vh : 0);
        this._applyForce(new THREE.Vector3(0, Math.max(0, fN), 0).add(fric), P);
      }
    }

    // Integrate
    this.vel.addScaledVector(this.force, dt / s.mass);
    // Angular: torque to local, scale by inverse inertia, back to world
    _qi.copy(this.quat).invert();
    const tl = _c.copy(this.torque).applyQuaternion(_qi).multiply(this.invI).applyQuaternion(this.quat);
    this.angVel.addScaledVector(tl, dt);
    this.angVel.multiplyScalar(contacts ? 1 - 0.6 * dt : 1 - 0.1 * dt);
    if (contacts === 0) this.vel.multiplyScalar(1 - 0.02 * dt);
    this.pos.addScaledVector(this.vel, dt);
    _q.set(this.angVel.x * dt * 0.5, this.angVel.y * dt * 0.5, this.angVel.z * dt * 0.5, 0).multiply(this.quat);
    this.quat.x += _q.x; this.quat.y += _q.y; this.quat.z += _q.z; this.quat.w += _q.w;
    this.quat.normalize();

    // Parked stability: kill tiny drift when stopped with brakes/handbrake
    if (contacts >= 3 && (this.handbrake || this.brake > 0.2 || this.engine !== 'running') && this.vel.lengthSq() < 0.04 && driveForce === 0) {
      this.vel.multiplyScalar(0.8);
      this.angVel.multiplyScalar(0.8);
    }

    this.airborne = contacts === 0 ? this.airborne + dt : 0;
    this.skidAmount = skid;
    this.surfaceNoise = wheelSurfaceNoise;
    this.groundSpeed = Math.hypot(this.vel.x, this.vel.z);

    this._collide(dt, world);

    // Flipped detection
    if (this.upY < 0.3 && this.groundSpeed < 1.5) this.upsideTimer += dt; else this.upsideTimer = 0;
  }

  _applyForce(F, P) {
    this.force.add(F);
    const r = _r.copy(P).sub(this.pos);
    this.torque.add(new THREE.Vector3().crossVectors(r, F));
  }

  _applyImpulse(J, P) {
    this.vel.addScaledVector(J, 1 / this.spec.mass);
    const r = new THREE.Vector3().copy(P).sub(this.pos);
    const t = new THREE.Vector3().crossVectors(r, J);
    _qi.copy(this.quat).invert();
    t.applyQuaternion(_qi).multiply(this.invI).applyQuaternion(this.quat);
    this.angVel.add(t);
  }

  _invMassAlong(P, n) {
    const r = new THREE.Vector3().copy(P).sub(this.pos);
    const rn = new THREE.Vector3().crossVectors(r, n);
    _qi.copy(this.quat).invert();
    rn.applyQuaternion(_qi).multiply(this.invI).applyQuaternion(this.quat);
    return 1 / this.spec.mass + new THREE.Vector3().crossVectors(rn, r).dot(n);
  }

  _collide(dt, world) {
    const s = this.spec;
    const f = _a.set(0, 0, 1).applyQuaternion(this.quat);
    const yawA = Math.atan2(f.x, f.z);
    const o = this.obb;
    const c = Math.cos(yawA), sn = Math.sin(yawA);
    o.x = this.pos.x; o.z = this.pos.z; o.angle = yawA; o.axx = c; o.axz = -sn; o.azx = sn; o.azz = c;
    const y0 = this.pos.y + s.bottom + 0.12, y1 = this.pos.y + s.top;
    let maxImpact = 0, impactPoint = null, impactFront = false;
    world.obbContacts(o, y0, y1, (hit, other, isBody) => {
      const n = new THREE.Vector3(hit.nx, 0, hit.nz);
      const P = new THREE.Vector3(hit.px, this.pos.y + 0.1, hit.pz);
      if (isBody) {
        // Two-body response: the wreck/prop moves too.
        const tot = 1 / s.mass + other.invMass;
        const push = hit.depth;
        this.pos.x += n.x * push * (1 / s.mass) / tot; this.pos.z += n.z * push * (1 / s.mass) / tot;
        other.x -= n.x * push * other.invMass / tot; other.z -= n.z * push * other.invMass / tot;
        const rel = new THREE.Vector3().copy(P).sub(this.pos);
        const vP = new THREE.Vector3().crossVectors(this.angVel, rel).add(this.vel);
        const orx = hit.px - other.x, orz = hit.pz - other.z;
        const ovx = other.vx + other.w * orz, ovz = other.vz - other.w * orx;
        const vn = (vP.x - ovx) * n.x + (vP.z - ovz) * n.z;
        if (vn >= 0) return;
        const rnB = orx * n.z - orz * n.x;
        const denom = this._invMassAlong(P, n) + other.invMass + rnB * rnB * other.invInertia;
        const e = other.mass < 100 ? 0.3 : 0.15;
        const j = -(1 + e) * vn / denom;
        this._applyImpulse(n.clone().multiplyScalar(j), P);
        world.impulse(other, -n.x * j, -n.z * j, hit.px, hit.pz, other.mass < 100 ? 1.5 : 0);
        const impact = -vn * Math.min(1, other.mass / 600);
        if (impact > maxImpact) { maxImpact = impact; impactPoint = P.clone(); }
        if (other.mass < 100 && -vn > 3) this.emit('propHit', { speed: -vn, body: other });
      } else {
        this.pos.x += n.x * hit.depth; this.pos.z += n.z * hit.depth;
        const rel = new THREE.Vector3().copy(P).sub(this.pos);
        const vP = new THREE.Vector3().crossVectors(this.angVel, rel).add(this.vel);
        const vn = vP.dot(n);
        if (vn >= 0) return;
        const denom = this._invMassAlong(P, n);
        const j = -(1 + 0.18) * vn / denom;
        this._applyImpulse(n.clone().multiplyScalar(j), P);
        // Friction along the wall
        const vt = vP.clone().addScaledVector(n, -vn); vt.y = 0;
        const vtl = vt.length();
        if (vtl > 0.01) {
          const jt = Math.min(j * 0.35, vtl / denom);
          this._applyImpulse(vt.multiplyScalar(-jt / vtl), P);
        }
        if (-vn > maxImpact) { maxImpact = -vn; impactPoint = P.clone(); }
      }
    });
    if (maxImpact > 2.2 && impactPoint) {
      const local = impactPoint.clone().sub(this.pos).applyQuaternion(_qi.copy(this.quat).invert());
      impactFront = local.z > 1.0;
      this.emit('impact', { speed: maxImpact, point: impactPoint, local, front: impactFront });
    }
  }

  /** Apply collision damage. Returns { body, engine, player } damage dealt. */
  applyDamage(speed, front, scale = 1) {
    const over = Math.max(0, speed - 3.0);
    const body = over * 3.6 * scale;
    const engine = over * (front ? 2.4 : 0.8) * scale;
    const tyres = speed > 9 ? over * 0.8 * scale : 0;
    this.condition.body = Math.max(0, this.condition.body - body);
    const overflow = this.condition.body <= 0 ? body * 0.5 : 0;
    this.condition.engine = Math.max(0, this.condition.engine - engine - overflow);
    this.condition.tyres = Math.max(0, this.condition.tyres - tyres);
    if (this.condition.engine <= 0 && this.engine === 'running') this.stopEngine('destroyed');
    return { body, engine, player: Math.max(0, speed - 8.5) * 2.6 * scale };
  }
}
