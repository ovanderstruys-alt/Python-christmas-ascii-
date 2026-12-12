// The player's car: couples the raycast vehicle physics with the visual model, lights,
// indicators, wipers, damage (dents, smoke, sparks) and forwards physics events to the game.
import * as THREE from 'three';
import { VehiclePhysics, VEHICLE_SPEC } from '../physics/VehiclePhysics.js';
import { buildPlayerCarModel } from '../world/VehicleModels.js';
import { SURF } from '../world/CityGenerator.js';
import { clamp, damp } from '../core/math.js';

const MODEL_OFFSET = 0.69; // physics centre of mass height above the model origin at rest
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();

export class Car {
  constructor(game) {
    this.game = game;
    const world = game.world;
    this.world = world;
    this.physics = new VehiclePhysics(VEHICLE_SPEC);
    this.model = buildPlayerCarModel(world.materials);
    this.root = new THREE.Group();
    this.root.name = 'car';
    this.model.root.position.y = -MODEL_OFFSET;
    this.root.add(this.model.root);
    world.scene.add(this.root);
    // Unique paint so dents do not affect other cars sharing the material
    this.paint = world.materials.get('carPaint').clone();
    this.paint.onBeforeCompile = world.materials.get('carPaint').onBeforeCompile;
    this.paint.customProgramCacheKey = world.materials.get('carPaint').customProgramCacheKey;
    this.paint.color.set(0x4d6b63);
    this.model.body.material = this.paint;
    this.bodyGeo = this.model.body.geometry;
    this.bodyRest = Float32Array.from(this.bodyGeo.attributes.position.array);

    this.headlights = false;
    this.indicator = 0;       // -1 left, 1 right, 0 off
    this.hazards = false;
    this.blink = 0;
    this.blinkOn = false;
    this.wiper = 0; this.wiperDir = 1; this.wiperActive = false;
    this.occupied = false;
    this.impactCooldown = 0;
    this.smokeT = 0;
    this.recoverCooldown = 0;
    this.spots = [];
    this.dents = [];
    this.buildHeadlights(game.quality);
    this.cockpitVisible = false;
  }

  buildHeadlights(q) {
    for (const s of this.spots) { s.parent?.remove(s); s.target.parent?.remove(s.target); }
    this.spots = [];
    const two = q.textureSize >= 1024;
    const xs = two ? [-0.55, 0.55] : [0];
    for (const x of xs) {
      const s = new THREE.SpotLight(0xfff1d6, 0, 55, 0.5, 0.45, 1.6);
      s.position.set(x, 0.76, 2.0);
      s.target.position.set(x * 1.6, 0.1, 14);
      s.castShadow = false;
      this.model.root.add(s, s.target);
      this.spots.push(s);
    }
    this.spotScale = two ? 1 : 1.7;
  }

  get pos() { return this.physics.pos; }
  get yaw() { return this.physics.yaw; }
  get speed() { return this.physics.speed; }
  get speedKmh() { return Math.abs(this.physics.speed) * 3.6; }
  get fuel() { return this.physics.fuel; }
  set fuel(v) { this.physics.fuel = clamp(v, 0, this.physics.spec.tankSize); }
  get condition() { return this.physics.condition; }
  get running() { return this.physics.engine === 'running'; }

  place(x, z, yaw) {
    const h = this.world.ground.height(x, z);
    this.physics.reset(x, h + MODEL_OFFSET + 0.05, z, yaw);
    this.syncModel(0);
  }

  toggleLights() { this.headlights = !this.headlights; this.game.bus.emit('sfx', { name: 'switch' }); }
  setIndicator(dir) {
    this.hazards = false;
    this.indicator = this.indicator === dir ? 0 : dir;
    this.game.bus.emit('sfx', { name: 'switch' });
  }
  toggleHazards() { this.hazards = !this.hazards; this.indicator = 0; this.game.bus.emit('sfx', { name: 'switch' }); }

  /** Flip the car back onto its wheels when stuck on its side or roof. */
  recover() {
    if (this.recoverCooldown > 0) return false;
    const p = this.physics;
    this.recoverCooldown = 3;
    p.reset(p.pos.x, this.world.ground.height(p.pos.x, p.pos.z) + MODEL_OFFSET + 0.4, p.pos.z, p.yaw);
    return true;
  }

  step(dt, input) {
    const p = this.physics;
    p.wetness = this.world.weather.wetness;
    const controls = this.occupied ? input : { steer: 0, throttle: 0, brake: 0, handbrake: true };
    p.step(dt, controls, this.world.ground, this.world.physics);
    if (this.impactCooldown > 0) this.impactCooldown -= dt;
    if (this.recoverCooldown > 0) this.recoverCooldown -= dt;
    // Drain physics events
    for (const e of p.events) this.handleEvent(e);
    p.events.length = 0;
  }

  handleEvent(e) {
    const bus = this.game.bus;
    switch (e.type) {
      case 'impact': {
        if (this.impactCooldown > 0) break;
        this.impactCooldown = 0.35;
        const dmg = this.physics.applyDamage(e.speed, e.front, this.game.settings.difficultyScale);
        this.dent(e.local, e.speed);
        const P = e.point;
        if (e.speed > 4) this.world.particles.burst('spark', Math.min(30, e.speed * 2), P.x, P.y, P.z, 3, 2.5);
        if (e.speed > 6) this.world.particles.burst('dust', 6, P.x, P.y - 0.3, P.z, 1.5, 0.5);
        bus.emit('car:impact', { speed: e.speed, damage: dmg, point: P });
        break;
      }
      case 'propHit': bus.emit('car:propHit', { speed: e.speed, body: e.body }); break;
      default: bus.emit(`car:${e.type}`, e);
    }
  }

  /** Push body vertices near a local impact point inwards to show damage. */
  dent(local, speed) {
    if (!local || speed < 5) return;
    const pos = this.bodyGeo.attributes.position;
    const arr = pos.array;
    // Model space: physics local + model offset
    const cx = local.x, cy = local.y + MODEL_OFFSET, cz = local.z;
    const R = 0.45 + Math.min(0.6, speed * 0.04), depth = Math.min(0.14, speed * 0.008);
    for (let i = 0; i < pos.count; i++) {
      const x = arr[i * 3], y = arr[i * 3 + 1], z = arr[i * 3 + 2];
      const dx = x - cx, dy = y - cy, dz = z - cz;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > R) continue;
      const k = (1 - d / R) ** 2 * depth;
      // push toward the car's centre line
      arr[i * 3] -= Math.sign(x) * k * (Math.abs(cx) > 0.6 ? 1 : 0.2);
      arr[i * 3 + 2] -= Math.sign(z) * k * (Math.abs(cz) > 1.6 ? 1 : 0.2);
      arr[i * 3 + 1] -= k * 0.3;
    }
    pos.needsUpdate = true;
    this.bodyGeo.computeVertexNormals();
    this.dents.push([cx, cy, cz, speed]);
    if (this.dents.length > 24) this.dents.shift();
  }

  /** Restore dents proportionally to body condition after a repair. */
  repairVisual() {
    const c = this.physics.condition.body;
    if (c > 90) {
      this.bodyGeo.attributes.position.array.set(this.bodyRest);
      this.bodyGeo.attributes.position.needsUpdate = true;
      this.bodyGeo.computeVertexNormals();
      this.dents = [];
    } else {
      const keep = this.dents.slice(0, Math.ceil(this.dents.length * (1 - c / 100)));
      this.bodyGeo.attributes.position.array.set(this.bodyRest);
      this.dents = [];
      for (const d of keep) this.dent({ x: d[0], y: d[1] - MODEL_OFFSET, z: d[2] }, d[3]);
      this.bodyGeo.attributes.position.needsUpdate = true;
      this.bodyGeo.computeVertexNormals();
    }
  }

  syncModel(dt) {
    const p = this.physics, m = this.model;
    this.root.position.copy(p.pos);
    this.root.quaternion.copy(p.quat);
    for (let i = 0; i < 4; i++) {
      const w = p.wheels[i], mw = m.wheels[i];
      mw.pivot.position.y = MODEL_OFFSET + p.spec.wheelY - w.hubOffset;
      mw.pivot.rotation.y = w.front ? -p.steer : 0;
      mw.spin.rotation.x = w.spin;
    }
    m.steer.rotation.z = p.steer * 6.5;
  }

  update(dt, env, cockpit) {
    const p = this.physics, m = this.model, L = m.lights;
    this.syncModel(dt);
    // Indicators blink at ~1.5 Hz
    this.blink += dt;
    if (this.blink > 0.36) { this.blink = 0; this.blinkOn = !this.blinkOn; if ((this.indicator || this.hazards) && this.occupied) this.game.bus.emit('sfx', { name: this.blinkOn ? 'tick' : 'tock' }); }
    const left = (this.hazards || this.indicator < 0) && this.blinkOn;
    const right = (this.hazards || this.indicator > 0) && this.blinkOn;
    // Auto-cancel indicator after a completed turn
    if (this.indicator !== 0 && Math.abs(p.steer) > 0.25) this._turning = true;
    if (this._turning && Math.abs(p.steer) < 0.05) { this._turning = false; this.indicator = 0; }
    const electrics = p.engine !== 'off' || this.headlights || this.hazards;
    const head = this.headlights ? 3.2 : 0;
    L.headL.material.emissiveIntensity = head; L.headR.material.emissiveIntensity = head;
    const brake = p.braking && electrics ? 4.5 : 0;
    const tail = this.headlights ? 1.2 : 0;
    L.tailL.material.emissiveIntensity = Math.max(brake, tail); L.tailR.material.emissiveIntensity = Math.max(brake, tail);
    // Model +X is the vehicle's left side (the lenses named *R sit at +X)
    L.indFR.material.emissiveIntensity = left ? 4 : 0; L.indRR.material.emissiveIntensity = left ? 4 : 0;
    L.indFL.material.emissiveIntensity = right ? 4 : 0; L.indRL.material.emissiveIntensity = right ? 4 : 0;
    L.revL.material.emissiveIntensity = p.reversing && p.engine === 'running' ? 3 : 0;
    // Headlight spots: dimmer when the engine is off (battery)
    const beam = this.headlights ? (p.engine === 'running' ? 1 : 0.6) : 0;
    for (const s of this.spots) s.intensity = beam * 160 * this.spotScale;
    m.gauge.material.opacity = (p.engine !== 'off' && cockpit) ? 0.18 + env.night * 0.25 : 0;

    // Wipers & windscreen rain (visible from the cockpit)
    const rain = this.world.weather.rain * (1 - this.world.weather.indoor);
    this.wiperActive = this.occupied && rain > 0.05 && p.engine !== 'off';
    if (this.wiperActive || this.wiper > 0.01) {
      this.wiper += this.wiperDir * dt * (1.2 + rain * 1.4);
      if (this.wiper >= 1) { this.wiper = 1; this.wiperDir = -1; }
      if (this.wiper <= 0) { this.wiper = 0; this.wiperDir = this.wiperActive ? 1 : 0; if (!this.wiperActive) this.wiperDir = 1; }
      if (!this.wiperActive && this.wiper <= 0.01) this.wiper = 0;
    }
    for (const wp of m.wipers) wp.rotation.z = this.wiper * 2.4;
    const ws = m.windscreen.material.uniforms;
    ws.uTime.value += dt;
    ws.uRain.value = damp(ws.uRain.value, rain > 0.02 ? 0.4 + rain * 0.6 : 0, 0.5, dt);
    ws.uWiper.value = this.wiper;
    ws.uWiperOn.value = this.wiperActive ? 1 : 0;
    m.windscreen.visible = cockpit && ws.uRain.value > 0.02;
    m.cabin.visible = cockpit || this.occupied;

    // Particles: exhaust, damage smoke, tyre smoke and dust/spray
    const P = this.world.particles;
    const fwd = _v.set(0, 0, 1).applyQuaternion(p.quat);
    if (p.engine === 'running') {
      const ex = _w.set(0.45, -0.38, -2.1).applyQuaternion(p.quat).add(p.pos);
      P.rate(this, 'exhaust', 6 + p.throttle * 18, dt, (e) => e(ex.x, ex.y, ex.z, -fwd.x * 1.2 + (Math.random() - 0.5) * 0.3, 0.2, -fwd.z * 1.2 + (Math.random() - 0.5) * 0.3, 1));
    }
    const eng = p.condition.engine;
    if (eng < 40 && p.engine !== 'off') {
      const hood = _w.set(0, 0.5, 1.5).applyQuaternion(p.quat).add(p.pos);
      const type = eng < 18 ? 'smoke' : 'steam';
      P.rate(this.paint, type, (40 - eng) * 0.4, dt, (e) => e(hood.x, hood.y, hood.z, (Math.random() - 0.5) * 0.5, 0.8, (Math.random() - 0.5) * 0.5, 0.7));
    }
    let skidWheels = 0;
    for (const w of p.wheels) {
      if (!w.contact) continue;
      const cp = w.contactPoint;
      const loose = w.surface === SURF.DIRT || w.surface === SURF.GRAVEL || w.surface === SURF.GRASS;
      const sp = p.groundSpeed;
      if (w.skid > 0.35 && !loose && w.surface !== SURF.WATER) {
        skidWheels++;
        P.rate(w, 'smoke', w.skid * 26, dt, (e) => e(cp.x, cp.y + 0.15, cp.z, (Math.random() - 0.5), 0.5, (Math.random() - 0.5), 0.9, [0.75, 0.75, 0.76]));
      } else if (loose && sp > 3) {
        P.rate(w, 'dust', Math.min(20, sp * 1.2) * (1 - this.world.weather.wetness * 0.8), dt, (e) => e(cp.x, cp.y + 0.1, cp.z, -fwd.x * 0.6 + (Math.random() - 0.5), 0.6, -fwd.z * 0.6 + (Math.random() - 0.5), 1));
      } else if ((w.surface === SURF.WATER || this.world.weather.wetness > 0.5) && sp > 6) {
        P.rate(w, 'spray', Math.min(24, sp * (w.surface === SURF.WATER ? 2 : 0.6)), dt, (e) => e(cp.x, cp.y + 0.1, cp.z, -fwd.x * sp * 0.15 + (Math.random() - 0.5) * 1.5, 1.5 + Math.random(), -fwd.z * sp * 0.15 + (Math.random() - 0.5) * 1.5, 1));
      }
    }
    this.skidWheels = skidWheels;
  }

  serialize() {
    const p = this.physics;
    return {
      x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, fuel: p.fuel, condition: { ...p.condition },
      headlights: this.headlights, engine: p.engine === 'running', dents: this.dents
    };
  }

  restore(s) {
    if (!s) return;
    const p = this.physics;
    this.place(s.x, s.z, s.yaw);
    p.fuel = s.fuel;
    Object.assign(p.condition, s.condition);
    this.headlights = !!s.headlights;
    this.bodyGeo.attributes.position.array.set(this.bodyRest);
    this.dents = [];
    for (const d of s.dents || []) this.dent({ x: d[0], y: d[1] - MODEL_OFFSET, z: d[2] }, d[3]);
    p.engine = 'off';
  }

  /** World-space point next to the driver's door (right-hand drive: driver sits at local -X). */
  doorPoint(out = new THREE.Vector3()) {
    return out.set(-1.45, 0, 0.25).applyQuaternion(this.physics.quat).add(this.physics.pos);
  }

  trunkPoint(out = new THREE.Vector3()) {
    return out.set(0, 0, -2.75).applyQuaternion(this.physics.quat).add(this.physics.pos);
  }

  /** Driver head position for the cockpit camera. */
  seatPoint(out = new THREE.Vector3()) {
    return out.set(-0.38, 0.62, -0.28).applyQuaternion(this.physics.quat).add(this.physics.pos);
  }
}

export { MODEL_OFFSET };
void _q;
