// World orchestrator: builds every world system, owns the scene, lights and environment, and runs
// per-frame world updates (LOD, culling distances, weather, day/night, animated objects, light pools).
import * as THREE from 'three';
import { generateTexturesAsync } from './Textures.js';
import { MaterialLibrary, WorldUniforms } from './Materials.js';
import { generateCity, CITY, locate, SURF } from './CityGenerator.js';
import { Ground } from './Ground.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { CityBuilder } from './CityBuilder.js';
import { Vegetation, InstanceField } from './Vegetation.js';
import { Landscape } from './Landscape.js';
import { Sky } from './Sky.js';
import { DayNight } from './DayNight.js';
import { Weather } from './Weather.js';
import { Particles } from './Particles.js';
import { wreckGeometry, CAR_SPECS } from './VehicleModels.js';
import { propGeometry, DYNAMIC_PROPS } from './Props.js';
import { makeItemMesh } from './ItemModels.js';
import { rollPickup } from '../gameplay/Loot.js';
import { NOTES } from '../gameplay/Notes.js';
import { RNG } from '../core/Random.js';
import { clamp, damp } from '../core/math.js';

const nextFrame = () => new Promise((r) => setTimeout(r, 0));
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0), _ax = new THREE.Vector3();
const _v = new THREE.Vector3();

export class World {
  constructor(game) {
    this.game = game;
    this.renderer = game.renderer;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x8899aa, 0.006);
    this.citySeed = 1987;
    this.runSeed = 1;
    this.quality = game.quality;
    this.viewDistance = this.quality.viewDistance;
    this.landmarks = [];
    this.interactables = [];
    this.grid = new Map();
    this.state = this.freshState();
    this.lodTimer = 0;
    this.lampTimer = 0;
    this.frame = 0;
    this.focus = new THREE.Vector3();
    this.activeAnims = new Set();
    this.fires = [];
    this.plumes = [];
    this.rainBarrels = [];
    this.insideInterior = null;
  }

  freshState() {
    return { taken: {}, containers: {}, doors: {}, wrecks: {}, pumpReserve: 120, barrels: {}, gateOpen: false, notesRead: {}, broken: {} };
  }

  // ------------------------------------------------------------------------------------------- build
  async build(onProgress = () => {}) {
    const q = this.quality;
    onProgress(0.02, 'Painting textures');
    this.textures = await generateTexturesAsync(q.textureSize, q.anisotropy, (p) => onProgress(0.02 + p * 0.3, 'Painting textures'));
    this.materials = new MaterialLibrary(this.textures);
    onProgress(0.34, 'Planning the city');
    await nextFrame();
    this.city = generateCity(this.citySeed);
    this.ground = new Ground(this.city);
    this.physics = new PhysicsWorld();
    onProgress(0.38, 'Raising buildings');
    await nextFrame();
    this.cityBuilder = new CityBuilder(this);
    this.chunks = await this.cityBuilder.buildAsync((p) => onProgress(0.38 + p * 0.37, p < 0.7 ? 'Raising buildings' : 'Furnishing interiors'));
    for (const ch of this.chunks) this.scene.add(ch.group);
    this.interiors = this.cityBuilder.interiors;
    onProgress(0.78, 'Growing vegetation');
    await nextFrame();
    this.vegetation = new Vegetation(this);
    this.landscape = new Landscape(this);
    onProgress(0.86, 'Scattering wrecks');
    await nextFrame();
    this.buildWrecks();
    this.buildDynamicProps();
    this.buildCampFires();
    this.buildRainBarrels();
    this.buildLights();
    onProgress(0.92, 'Lighting the sky');
    await nextFrame();
    this.dayNight = new DayNight();
    this.weather = new Weather(this.scene, 7);
    this.weather.buildRain(q.rainDrops);
    this.sky = new Sky(this.renderer, this.scene);
    this.sky.setRadius(10);
    this.particles = new Particles(this.scene, this.textures.dot.map, q.particles);
    this.collectInteractables();
    this.applyQuality(q);
    onProgress(1, 'Ready');
  }

  // ------------------------------------------------------------------------------------------- wrecks
  buildWrecks() {
    this.wreckGroup = new THREE.Group();
    this.wreckGroup.name = 'wrecks';
    this.scene.add(this.wreckGroup);
    const mat = this.materials.variant('carPaint', 'wreck', { vertexColors: true, color: new THREE.Color(1, 1, 1) });
    const groups = new Map();
    for (const car of this.city.abandonedCars) {
      const spec = CAR_SPECS[car.type];
      const y = this.ground.height(car.x, car.z);
      car.y = y;
      const key = `${car.type}:${car.flat}`;
      if (!groups.has(key)) groups.set(key, []);
      const c = new THREE.Color(car.color);
      groups.get(key).push({ x: car.x, y, z: car.z, rot: car.yaw, s: 1, color: c });
      // Collider top = the roof, so the player can climb onto (and stand on) abandoned cars
      const roof = Math.max(...spec.profile.map((p) => p[1])) + 0.08 - (car.flat ? 0.06 : 0);
      car.collider = this.physics.addBox(car.x, car.z, spec.width / 2, spec.length / 2, car.yaw, -1, y + roof, { type: 'wreck', car });
      car.spec = spec;
    }
    this.wreckFields = [];
    for (const [key, items] of groups) {
      const [type, flat] = key.split(':');
      const geo = wreckGeometry(type, flat === 'true');
      this.wreckFields.push(new InstanceField(this.wreckGroup, [
        { parts: [{ geometry: geo, material: mat }], maxDist: 70, shadow: true },
        { parts: [{ geometry: geo, material: mat }], maxDist: 260, shadow: false }
      ], items, 40));
    }
  }

  // ------------------------------------------------------------------------------------------- props
  buildDynamicProps() {
    this.propTypes = {};
    for (const p of this.city.dynamicProps) {
      const def = DYNAMIC_PROPS[p.type];
      if (!def) continue;
      const y = this.ground.height(p.x, p.z);
      const body = this.physics.addBody({
        shape: 'circle', r: def.r, x: p.x, z: p.z, y, angle: p.rot, mass: def.mass, height: def.h,
        friction: p.type === 'tire' ? 2.5 : 5, restitution: p.type === 'tire' ? 0.5 : 0.25,
        data: { type: p.type, prop: true }, canTip: ['cone', 'trashcan', 'barrel', 'crate', 'trashbag'].includes(p.type)
      });
      body.def = def;
      (this.propTypes[p.type] ||= { bodies: [], meshes: [] }).bodies.push(body);
    }
    this.propGroup = new THREE.Group();
    this.scene.add(this.propGroup);
    for (const [type, t] of Object.entries(this.propTypes)) {
      const parts = propGeometry(type, 0);
      for (const [mat, geo] of Object.entries(parts)) {
        const m = new THREE.InstancedMesh(geo, this.materials.get(mat === 'lens' ? 'lampOff' : mat), t.bodies.length);
        m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.propGroup.add(m);
        t.meshes.push(m);
      }
    }
  }

  updateProps(cam) {
    const R = Math.min(110, this.viewDistance * 0.6), R2 = R * R;
    for (const t of Object.values(this.propTypes)) {
      let n = 0;
      for (const b of t.bodies) {
        const dx = b.x - cam.x, dz = b.z - cam.z;
        if (dx * dx + dz * dz > R2) continue;
        _q.setFromAxisAngle(_up, b.angle);
        let lift = 0;
        if (b.tipped) {
          const tilt = Math.min(b.tilt, Math.PI / 2);
          _ax.set(Math.cos(b.tipAxis), 0, -Math.sin(b.tipAxis));
          _q2.setFromAxisAngle(_ax, tilt);
          _q.premultiply(_q2);
          lift = Math.sin(tilt) * b.def.r * 0.9;
        }
        _p.set(b.x, b.y + lift, b.z);
        _m.compose(_p, _q, _s);
        for (const m of t.meshes) m.setMatrixAt(n, _m);
        n++;
      }
      for (const m of t.meshes) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; }
    }
  }

  // ------------------------------------------------------------------------------------------- fires / smoke
  buildCampFires() {
    const s = this.city.start;
    const spots = [
      { x: s.x - 6.2, z: s.z + 7 },                       // near the starting car
      { x: -5, z: CITY.bridgeStart + 22 },               // checkpoint
      { x: this.poi('park').x + 6, z: this.poi('park').z - 4 },
      { x: this.poi('church').x - 10, z: this.poi('church').z + 6 }
    ];
    const geo = propGeometry('barrel', 1);
    for (const sp of spots) {
      const y = this.ground.height(sp.x, sp.z);
      for (const [mat, g] of Object.entries(geo)) {
        const m = new THREE.Mesh(g, this.materials.get(mat));
        m.position.set(sp.x, y, sp.z);
        m.castShadow = true;
        this.scene.add(m);
      }
      void geo;
      this.physics.addCircle(sp.x, sp.z, 0.34, -1, y + 1, { type: 'barrel' });
      this.fires.push({ x: sp.x, y: y + 0.95, z: sp.z, phase: Math.random() * 10, light: true, kind: 'fire', color: 0xff8a3a });
    }
    // Smoke plumes from a few damaged towers (landmarks visible from afar)
    const rng = new RNG(this.citySeed).fork('plumes');
    const tall = this.city.buildings.filter((b) => b.damaged && b.height > 18);
    for (let k = 0; k < Math.min(4, tall.length); k++) {
      const b = tall[rng.int(0, tall.length - 1)];
      this.plumes.push({ x: b.cx, y: b.base + b.height, z: b.cz });
    }
  }

  poi(id) { return this.city.pois.find((p) => p.id === id) || { x: 0, z: 0 }; }

  buildRainBarrels() {
    const rng = new RNG(this.citySeed).fork('barrels');
    const mat = this.materials.solid('plastic', 0x2f4f6f);
    const geo = new THREE.CylinderGeometry(0.42, 0.38, 1.05, 14);
    geo.translate(0, 0.525, 0);
    const lid = new THREE.CylinderGeometry(0.44, 0.44, 0.04, 14);
    const candidates = this.city.buildings.filter((b) => b.enterable === 'house' || b.enterable === 'apartment' || b.poi === 'church' || b.poi === 'diner');
    const picks = rng.shuffle(candidates.slice()).slice(0, 14);
    for (const b of picks) {
      // place beside the building on the side opposite to the door
      const side = { n: 's', s: 'n', e: 'w', w: 'e' }[b.door] || 's';
      let x = b.cx, z = b.cz;
      if (side === 'n') z = b.z0 - 0.7; if (side === 's') z = b.z1 + 0.7;
      if (side === 'e') x = b.x1 + 0.7; if (side === 'w') x = b.x0 - 0.7;
      x += rng.range(-1.5, 1.5) * (side === 'n' || side === 's' ? 1 : 0);
      z += rng.range(-1.5, 1.5) * (side === 'e' || side === 'w' ? 1 : 0);
      const y = this.ground.height(x, z);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.castShadow = true;
      const l = new THREE.Mesh(lid, mat); l.position.set(x, y + 1.06, z);
      this.scene.add(m, l);
      this.physics.addCircle(x, z, 0.42, -1, y + 1.1, { type: 'barrel' });
      const id = `barrel:${b.id}`;
      this.rainBarrels.push({ id, kind: 'barrel', x, y: y + 1.0, z, radius: 1.8, label: 'Rain barrel', water: 2 });
    }
  }

  // ------------------------------------------------------------------------------------------- lights
  buildLights() {
    const q = this.quality;
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.near = 1; sc.far = 260;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0x8899bb, 0x332a22, 0.8);
    this.scene.add(this.hemi);
    this.lampLights = [];
    this.roomLights = [];
    this.setLightBudget(q);
  }

  setLightBudget(q) {
    const tier = q.textureSize >= 1024 ? 'high' : q.textureSize >= 512 ? 'medium' : 'low';
    const nLamp = { high: 4, medium: 3, low: 2 }[tier];
    const nRoom = { high: 3, medium: 2, low: 1 }[tier];
    for (const l of this.lampLights) this.scene.remove(l);
    for (const l of this.roomLights) this.scene.remove(l);
    this.lampLights = []; this.roomLights = [];
    for (let i = 0; i < nLamp; i++) {
      const l = new THREE.PointLight(0xffc98a, 0, 24, 1.6);
      l.userData.src = null;
      this.scene.add(l);
      this.lampLights.push(l);
    }
    for (let i = 0; i < nRoom; i++) {
      const l = new THREE.PointLight(0xffe0c0, 0, 13, 1.6);
      l.userData.src = null;
      this.scene.add(l);
      this.roomLights.push(l);
    }
  }

  applyQuality(q) {
    this.quality = q;
    const vd = q.viewDistance;
    this.viewDistance = vd;
    const shadows = q.shadows;
    this.renderer.shadowMap.enabled = shadows;
    this.sun.castShadow = shadows;
    const size = q.shadowMapSize;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    const ext = size >= 2048 ? 48 : size >= 1024 ? 38 : 30;
    const sc = this.sun.shadow.camera;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
    sc.updateProjectionMatrix();
    this.shadowExtent = ext;
    this.renderer.shadowMap.autoUpdate = q.shadowEvery <= 1;
    if (this.vegetation) this.vegetation.applyQuality(q, 1);
    for (const f of this.wreckFields || []) {
      f.lods[0].maxDist = Math.min(80, vd * 0.45);
      f.lods[1].maxDist = vd * 0.95;
      f.update(f.lastPos, true);
    }
    if (this.particles) this.particles.quality = q.particles;
    if (this.weather && this.weather.dropCount !== q.rainDrops) this.weather.buildRain(q.rainDrops);
    if (this.lampLights && this._lightTier !== q.textureSize) { this._lightTier = q.textureSize; this.setLightBudget(q); }
    // Materials compile differently with/without shadows; force a refresh only when that changes
    if (this._shadowState !== undefined && this._shadowState !== shadows) {
      this.scene.traverse((o) => { if (o.material && !Array.isArray(o.material)) o.material.needsUpdate = true; });
    }
    this._shadowState = shadows;
    this.lodTimer = 0;
  }

  // ------------------------------------------------------------------------------------------- interactables
  collectInteractables() {
    this.interactables = [];
    this.grid.clear();
    const add = (o) => {
      this.interactables.push(o);
      const k = `${Math.floor(o.x / 16)},${Math.floor(o.z / 16)}`;
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(o);
    };
    for (const it of this.interiors) {
      for (const d of it.doors) { d.interior = it; d.baseYaw = d.pivot.rotation.y; add(d); }
      for (const c of it.containers) { c.interior = it; if (c.pivot) c.baseZ = c.pivot.position.z; add(c); }
      // A note replaces the first loose pickup in key locations
      const noteId = it.building.poi ? `note_${it.type}` : null;
      if (noteId && NOTES[noteId] && it.pickups.length) {
        // Prefer a spot within reach of the floor (not up on a loft)
        const idx = Math.max(0, it.pickups.findIndex((q) => q.y - it.base < 1.4));
        const p = it.pickups.splice(idx, 1)[0];
        add({ id: noteId, kind: 'note', noteId, x: p.x, y: p.y, z: p.z, radius: 1.6, interior: it, label: NOTES[noteId].title });
      }
      for (const p of it.pickups) { p.interior = it; add(p); }
      for (const r of it.rests) { r.interior = it; add(r); }
      for (const s of it.specials) { s.interior = it; add(s); }
    }
    for (const car of this.city.abandonedCars) {
      add({ id: car.id, kind: 'wreck', x: car.x, y: car.y + 0.9, z: car.z, radius: 3.3, car, label: 'Abandoned car' });
    }
    this.cityBuilder.pumps.forEach((p, i) => add({ id: `pump${i}`, kind: 'pump', x: p.x, y: 1.1, z: p.z, radius: 2.4, label: 'Fuel pump (hand crank)' }));
    for (const b of this.rainBarrels) add(b);
    add(this.landscape.gate.interact);
    for (const o of this.cityBuilder.climb?.interactables || []) add(o);
    for (const o of this.interactables) this._attachState(o);
    this.buildWorldNotes();
  }

  /** Notes lying outside buildings (always loaded, unlike interior pickups). */
  buildWorldNotes() {
    for (const o of this.interactables) {
      if (o.kind !== 'note' || !o.worldNote || o.taken || o.mesh) continue;
      o.mesh = this._noteMesh(o);
      this.scene.add(o.mesh);
    }
  }

  _attachState(o) {
    const st = this.state;
    if (o.kind === 'door' && st.doors[o.id]) { o.open = true; o.locked = false; o.target = -1.45; o.angle = -1.45; o.collider.enabled = false; this.activeAnims.add(o); }
    if (o.kind === 'door' && st.broken[o.id]) o.locked = false;
    if (o.kind === 'container' && st.containers[o.id]) { o.opened = true; o.items = st.containers[o.id]; o.target = 1; o.open = 1; this.activeAnims.add(o); }
    if ((o.kind === 'pickup' || o.kind === 'note') && st.taken[o.id]) o.taken = true;
    if (o.kind === 'wreck' && st.wrecks[o.id]) Object.assign(o, st.wrecks[o.id]);
    if (o.kind === 'barrel' && st.barrels[o.id] !== undefined) o.water = st.barrels[o.id];
  }

  /** Re-apply persisted world state after loading a save. */
  restoreState(state, runSeed) {
    this.state = { ...this.freshState(), ...(state || {}) };
    this.runSeed = runSeed;
    for (const it of this.interiors) it.pickupsBuilt = false;
    for (const it of this.interiors) for (const p of it.pickups) { if (p.mesh) { p.mesh.parent?.remove(p.mesh); p.mesh = null; } p.taken = false; p.item = null; }
    for (const o of this.interactables) {
      if (o.kind === 'note' && o.mesh) { o.mesh.parent?.remove(o.mesh); o.mesh = null; }
      if (o.kind === 'door') { o.open = false; o.angle = 0; o.target = 0; o.collider.enabled = true; o.pivot.rotation.y = o.baseYaw; }
      if (o.kind === 'container') { o.opened = false; o.items = null; o.open = 0; o.target = 0; }
      if (o.kind === 'note') o.taken = false;
      this._attachState(o);
    }
    if (this.state.gateOpen) this.landscape.openGate(true);
    this.buildWorldNotes();
  }

  nearby(x, z, r, fn) {
    const i0 = Math.floor((x - r) / 16), i1 = Math.floor((x + r) / 16);
    const j0 = Math.floor((z - r) / 16), j1 = Math.floor((z + r) / 16);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const list = this.grid.get(`${i},${j}`);
      if (list) for (const o of list) fn(o);
    }
  }

  pickupItem(p) {
    if (!p.item) p.item = rollPickup(this.runSeed, p.id, p.table);
    return p.item;
  }

  markTaken(o) {
    o.taken = true;
    this.state.taken[o.id] = 1;
    if (o.mesh) { o.mesh.parent?.remove(o.mesh); o.mesh = null; }
  }

  setDoor(door, open) {
    door.open = open;
    door.target = open ? -1.45 : 0;
    door.collider.enabled = !open;
    if (open) this.state.doors[door.id] = 1; else delete this.state.doors[door.id];
    this.activeAnims.add(door);
  }

  openContainer(c, items) {
    c.opened = true;
    c.target = 1;
    c.items = items;
    this.state.containers[c.id] = items;
    this.activeAnims.add(c);
  }

  saveWreck(o) { this.state.wrecks[o.id] = { searched: !!o.searched, fuelTaken: o.fuelTaken || 0 }; }

  interiorAt(x, z) {
    const L = locate(x, z);
    if (!L.inCity || L.road) return null;
    const block = this.city.blocks[L.bj * CITY.blocks + L.bi];
    return block.interiorAt ? block.interiorAt(x, z) : null;
  }

  // ------------------------------------------------------------------------------------------- per frame
  update(dt, camera, focus) {
    this.frame++;
    const q = this.quality;
    const cam = camera.position;
    this.focus.copy(focus);
    const inside = this.interiorAt(cam.x, cam.z);
    this.insideInterior = inside && cam.y < inside.base + inside.height + 0.5 ? inside : null;
    this.weather.indoor = damp(this.weather.indoor, this.insideInterior ? 1 : 0, 6, dt);

    // Environment
    const env = this.dayNight.compute(this.weather, this.viewDistance);
    this.env = env;
    this.scene.fog.color.copy(env.fogColor);
    this.scene.fog.density = env.fogDensity;
    this.renderer.toneMappingExposure = env.exposure * (1 + this.weather.indoor * 0.25);
    this.sun.color.copy(env.lightColor);
    this.sun.intensity = env.lightIntensity * (1 - this.weather.indoor * 0.6);
    this.hemi.color.copy(env.hemiSky);
    this.hemi.groundColor.copy(env.hemiGround);
    this.hemi.intensity = env.hemiIntensity * (1 - this.weather.indoor * 0.45);
    this.scene.environmentIntensity = env.envIntensity * (1 - this.weather.indoor * 0.5);
    WorldUniforms.uTime.value += dt;
    WorldUniforms.uWetness.value = this.weather.wetness;
    WorldUniforms.uWind.value = this.weather.wind;
    WorldUniforms.uWindDir.value.copy(this.weather.windDir);
    WorldUniforms.uSunDir.value.copy(env.night > 0.5 ? env.moonDir : env.sunDir);
    WorldUniforms.uFogSunColor.value.copy(env.fogSunColor);
    WorldUniforms.uGroundMist.value = env.mist;
    WorldUniforms.uInterior.value = this.weather.indoor;

    // Sun shadow follows the focus, snapped to shadow texels to avoid shimmering
    const ext = this.shadowExtent || 38;
    const texel = (ext * 2) / this.sun.shadow.mapSize.x;
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, focus.y, fz);
    this.sun.position.set(fx + env.lightDir.x * 120, focus.y + env.lightDir.y * 120, fz + env.lightDir.z * 120);
    this.sun.target.updateMatrixWorld();
    if (q.shadows && q.shadowEvery > 1 && this.frame % q.shadowEvery === 0) this.renderer.shadowMap.needsUpdate = true;

    this.sky.update(dt, camera, env);
    if (this.sky.updateEnvironment(!this.scene.environment, q.envUpdateInterval, dt)) { /* refreshed */ }

    // Artificial light materials
    const art = env.artificial;
    const M = this.materials.m;
    M.lampWarm.color.setRGB(1, 0.85, 0.63).multiplyScalar(0.6 + art * 2.6);
    M.windowLit.color.setRGB(1, 0.7, 0.42).multiplyScalar(0.3 + art * 1.4);
    M.lightPool.opacity = 0.55 * art;

    // Chunk LOD / distance culling
    this.lodTimer -= dt;
    if (this.lodTimer <= 0) {
      this.lodTimer = 0.25;
      const vd = this.viewDistance, dd = q.detailDistance;
      for (const ch of this.chunks) {
        const d = Math.max(0, Math.hypot(ch.cx - cam.x, ch.cz - cam.z) - ch.radius);
        ch.group.visible = d < vd;
        ch.detailGroup.visible = d < dd;
      }
      for (const it of this.interiors) {
        const d = Math.hypot(it.cx - cam.x, it.cz - cam.z);
        const vis = d < 46 || this.insideInterior === it;
        if (vis !== it.group.visible) it.group.visible = vis;
        if (vis && !it.pickupsBuilt) this.buildPickupMeshes(it);
      }
      for (const f of this.wreckFields) f.update(cam);
    }
    this.vegetation.update(cam);
    this.updateProps(cam);
    this.landscape.update(dt);
    this.updateAnims(dt);
    this.updateBlinkers();
    this.updateLamps(dt, cam, art);
    this.updateEffects(dt, cam, env);
    this.weather.update(dt, camera, env, this.ground);
    this.particles.lightLevel = clamp(env.daylight + art * 0.2, 0.15, 1);
    this.particles.update(dt);
    this.physics.step(dt, this.ground);
  }

  buildPickupMeshes(it) {
    it.pickupsBuilt = true;
    for (const p of it.pickups) {
      if (p.taken) continue;
      const item = this.pickupItem(p);
      const m = makeItemMesh(item.id, this.materials);
      m.position.set(p.x, p.y, p.z);
      m.rotation.y = (p.x * 13.1 + p.z * 7.7) % 6.28;
      it.group.add(m);
      p.mesh = m;
    }
    for (const o of this.interactables) {
      if (o.kind !== 'note' || o.interior !== it || o.taken || o.mesh) continue;
      o.mesh = this._noteMesh(o);
      it.group.add(o.mesh);
    }
  }

  _noteMesh(o) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.28), this.materials.get('note'));
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = (o.x * 3.1) % 1;
    m.position.set(o.x, o.y + 0.005, o.z);
    return m;
  }

  updateAnims(dt) {
    for (const o of this.activeAnims) {
      if (o.kind === 'door') {
        o.angle = damp(o.angle, o.target, 5, dt);
        if (Math.abs(o.angle - o.target) < 0.002) o.angle = o.target;
        o.pivot.rotation.y = o.baseYaw + o.angle;
        if (o.angle === o.target) this.activeAnims.delete(o);
      } else if (o.kind === 'container' && o.pivot) {
        o.open = damp(o.open, o.target, 4, dt);
        if (Math.abs(o.open - o.target) < 0.002) o.open = o.target;
        if (o.mode === 'hinge') o.pivot.rotation.y = -o.open * 1.9;
        else if (o.mode === 'slide') o.pivot.position.z = o.baseZ + o.open * 0.36;
        else if (o.mode === 'lid') o.pivot.rotation.x = -o.open * 1.5;
        if (o.open === o.target) this.activeAnims.delete(o);
      } else this.activeAnims.delete(o);
    }
  }

  updateBlinkers() {
    const t = WorldUniforms.uTime.value;
    for (const b of this.cityBuilder.blinkers) {
      const on = ((t / b.period + b.phase) % 1) < (b.kind === 'amber' ? 0.5 : 0.12);
      if (b.mesh.userData.on !== on) {
        b.mesh.userData.on = on;
        b.mesh.material = on ? (b.kind === 'amber' ? this.materials.m.lampAmber : this.materials.m.lampRed) : this.materials.m.lampOff;
      }
    }
  }

  /** Assign the small pool of real point lights to the closest working lamps / fires / room lights. */
  updateLamps(dt, cam, art) {
    const t = WorldUniforms.uTime.value;
    this.lampTimer -= dt;
    if (this.lampTimer <= 0) {
      this.lampTimer = 0.4;
      const cands = [];
      if (art > 0.02) {
        for (const l of this.cityBuilder.flickerLights) {
          const d = (l.x - cam.x) ** 2 + (l.z - cam.z) ** 2;
          if (d < 75 * 75) cands.push({ src: l, d });
        }
      }
      for (const f of this.fires) {
        const d = (f.x - cam.x) ** 2 + (f.z - cam.z) ** 2;
        if (d < 70 * 70) cands.push({ src: f, d: d * 0.5 });
      }
      cands.sort((a, b) => a.d - b.d);
      this.lampLights.forEach((L, i) => { L.userData.src = cands[i]?.src || null; });
      // Room lights: the light spots of the interior the camera is in or nearest
      const rc = [];
      for (const it of this.interiors) {
        if (!it.group.visible) continue;
        for (const s of it.lightSpots) {
          const d = (s.x - cam.x) ** 2 + (s.z - cam.z) ** 2 + (this.insideInterior === it ? 0 : 400);
          if (d < 40 * 40) rc.push({ src: s, d });
        }
      }
      rc.sort((a, b) => a.d - b.d);
      this.roomLights.forEach((L, i) => {
        const s = rc[i]?.src || null;
        L.userData.src = s;
        if (s) { L.color.set(s.color); L.position.set(s.x, s.y, s.z); }
      });
    }
    for (const L of this.lampLights) {
      const s = L.userData.src;
      if (!s) { L.intensity = 0; continue; }
      L.position.set(s.x, s.y, s.z);
      if (s.kind === 'fire') {
        L.color.set(0xff8a3a);
        L.distance = 16;
        L.intensity = 14 * (0.75 + Math.sin(t * 13 + s.phase) * 0.12 + Math.sin(t * 23.7 + s.phase * 2) * 0.1) * (0.35 + art * 0.65);
      } else {
        L.color.set(0xffc98a);
        L.distance = 24;
        let k = 1;
        if (s.flicker) {
          const n = Math.sin(t * 17 + s.phase) + Math.sin(t * 7.3 + s.phase * 3) + Math.sin(t * 31 + s.phase);
          k = n > 1.4 ? 0.08 : n > 1.1 ? 0.5 : 1;
          if (s.pool) s.pool.visible = k > 0.3;
        }
        L.intensity = 38 * art * k;
      }
    }
    for (const L of this.roomLights) {
      const s = L.userData.src;
      if (!s) { L.intensity = 0; continue; }
      let k = 1;
      if (s.flicker) {
        const n = Math.sin(t * 11 + s.x) + Math.sin(t * 5.3 + s.z) * 0.8 + Math.sin(t * 29 + s.x * 2) * 0.5;
        k = s.kind === 'fluoro' ? (n > 1.3 ? 0.05 : 1) : 0.85 + n * 0.08;
      }
      const base = s.kind === 'bounce' ? 3.2 * (1 - this.env.night * 0.85) : s.kind === 'fluoro' ? 7 : 6;
      L.intensity = base * s.intensity * k;
      L.distance = s.kind === 'bounce' ? 14 : 10;
    }
  }

  updateEffects(dt, cam, env) {
    const P = this.particles;
    for (const f of this.fires) {
      const d2 = (f.x - cam.x) ** 2 + (f.z - cam.z) ** 2;
      if (d2 > 90 * 90) continue;
      P.rate(f, 'fire', 18, dt, (e) => e(f.x + (Math.random() - 0.5) * 0.4, f.y, f.z + (Math.random() - 0.5) * 0.4, 0, 1.2, 0, 1));
      P.rate(f.phase, 'smoke', 3, dt, (e) => e(f.x, f.y + 0.6, f.z, env.windDir.x * env.wind, 1.2, env.windDir.y * env.wind, 0.8));
      P.rate(`${f.phase}e`, 'ember', 2.5, dt, (e) => e(f.x, f.y + 0.2, f.z, (Math.random() - 0.5) * 0.6, 1.6, (Math.random() - 0.5) * 0.6, 1));
    }
    for (const p of this.plumes) {
      const d2 = (p.x - cam.x) ** 2 + (p.z - cam.z) ** 2;
      if (d2 > 700 * 700) continue;
      P.rate(p, 'plume', 0.9, dt, (e) => e(p.x + (Math.random() - 0.5) * 3, p.y, p.z + (Math.random() - 0.5) * 3, env.windDir.x * (1 + env.wind * 4), 1.5, env.windDir.y * (1 + env.wind * 4), 1));
    }
    // Rain splashes on nearby ground
    const rain = this.weather.rain * (1 - this.weather.indoor);
    if (rain > 0.05) {
      P.rate('splash', 'splash', 90 * rain, dt, (e) => {
        const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * 12;
        const x = cam.x + Math.cos(a) * r, z = cam.z + Math.sin(a) * r;
        const y = this.ground.height(x, z) + 0.03;
        if (this.interiorAt(x, z)) return;
        e(x, y, z, (Math.random() - 0.5) * 0.8, 1.2 + Math.random(), (Math.random() - 0.5) * 0.8, 1);
      });
    }
    // Dust motes drifting inside buildings
    if (this.insideInterior) {
      P.rate('mote', 'mote', 6, dt, (e) => e(cam.x + (Math.random() - 0.5) * 8, cam.y + (Math.random() - 0.5) * 2, cam.z + (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 0.1, 0.03, (Math.random() - 0.5) * 0.1, 1));
    }
  }

  serialize() {
    return { ...this.state, gateOpen: this.landscape.gate.open };
  }
}

export { SURF };
