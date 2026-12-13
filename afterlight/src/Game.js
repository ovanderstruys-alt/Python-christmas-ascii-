// Game: owns the renderer, world, entities and every gameplay system, runs the main loop and
// moves the game between title, play, overlays, game over and the ending.
import * as THREE from 'three';
import { EffectComposer, RenderPass, UnrealBloomPass, OutputPass } from 'three-addons';
import { EventBus } from './core/EventBus.js';
import { Settings, QUALITY_PRESETS } from './core/Settings.js';
import { StateManager, States } from './core/StateManager.js';
import { Input } from './core/Input.js';
import { PerformanceMonitor, AdaptiveQuality } from './core/Performance.js';
import { detectDevice } from './core/Device.js';
import { clamp } from './core/math.js';
import { World } from './world/World.js';
import { CITY, SURF } from './world/CityGenerator.js';
import { WEATHER_TYPES } from './world/Weather.js';
import { makeOBB } from './physics/PhysicsWorld.js';
import { Car } from './entities/Car.js';
import { Player } from './entities/Player.js';
import { CameraController } from './entities/CameraController.js';
import { Inventory } from './gameplay/Inventory.js';
import { Survival } from './gameplay/Survival.js';
import { Missions } from './gameplay/Missions.js';
import { Discovery } from './gameplay/Discovery.js';
import { Interaction } from './gameplay/Interaction.js';
import { SaveSystem } from './gameplay/SaveSystem.js';
import { AudioManager } from './audio/AudioManager.js';
import { UI } from './ui/UI.js';
import { yawToHeading } from './ui/HUD.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();
const SURF_NOISE = { [SURF.ASPHALT]: 'road', [SURF.CONCRETE]: 'road', [SURF.METAL]: 'road', [SURF.TILE]: 'road', [SURF.GRASS]: 'grass', [SURF.DIRT]: 'gravel', [SURF.GRAVEL]: 'gravel', [SURF.WATER]: 'water' };
const freshStats = () => ({ searched: 0, items: 0, minutes: 0, driven: 0, walked: 0, crashes: 0 });
void SURF_NOISE;

export class Game {
  constructor(canvas, uiRoot) {
    this.canvas = canvas;
    this.uiRoot = uiRoot;
    this.bus = new EventBus();
    this.settings = new Settings(this.bus);
    this.state = new StateManager(this.bus);
    this.input = new Input(canvas, this.bus);
    this.perf = new PerformanceMonitor();
    this.adaptive = new AdaptiveQuality(this);
    this.audio = new AudioManager(this.settings);
    this.saves = new SaveSystem(this);
    this.flags = {};
    this.stats = freshStats();
    this.inCar = false;
    this.focus = new THREE.Vector3();
    this.time = 0;
    this.last = 0;
    this.lastRender = 0;
    this.fuelWarnT = 0;
    this.misfireT = 0;
    this._frame = (t) => this.frame(t);
  }

  // ======================================================================================== boot
  async init(onProgress = () => {}) {
    this.createRenderer();
    this.device = detectDevice(this.renderer);
    this.settings.detectedTier = this.device.tier;
    this.input.lastDevice = this.device.touch ? 'touch' : 'keyboard';
    this.quality = this.computeQuality();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 500);

    this.world = new World(this);
    await this.world.build(onProgress);
    onProgress(0.96, 'Waking up');
    await new Promise((r) => setTimeout(r, 0));

    this.car = new Car(this);
    this.player = new Player(this);
    this.carCollider = makeOBB(0, 0, 0.92, 2.12, 0);
    this.carCollider.enabled = false;
    this.player.ctrl.extraColliders.push(this.carCollider);
    this.cameraCtl = new CameraController(this, this.camera);
    this.inventory = new Inventory('Backpack', 12, 18, this.bus);
    this.trunk = new Inventory('Car trunk', 20, 80, this.bus);
    this.survival = new Survival(this);
    this.missions = new Missions(this);
    this.discovery = new Discovery(this);
    this.interaction = new Interaction(this);
    this.ui = new UI(this, this.uiRoot);

    this.setupComposer();
    this.applyRenderScale();
    this.bindEvents();
    this.setupNewGame(true);
    this.state.set(States.MENU);
    this.ui.sync();

    // Pre-compile shaders so the first frames do not hitch.
    try {
      this.world.update(1 / 60, this.camera, this.car.pos);
      this.cameraCtl.update(1 / 60);
      if (this.renderer.compileAsync) await this.renderer.compileAsync(this.world.scene, this.camera);
    } catch (e) { console.warn('precompile', e); }
    onProgress(1, 'Ready');
    requestAnimationFrame(this._frame);
  }

  createRenderer() {
    const mobileGuess = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);
    const r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !mobileGuess, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.enabled = true;
    // PCFShadowMap: PCFSoftShadowMap is deprecated in this three.js version and breaks manual shadow updates.
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;
    this.renderer = r;
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.contextLost = true; this.ui?.hud.toast('Graphics context lost. Reload the page if the screen stays frozen.', 'bad'); });
    this.canvas.addEventListener('webglcontextrestored', () => { this.contextLost = false; });
  }

  /** Effective quality = preset for the tier, adjusted by settings and the adaptive controller. */
  computeQuality() {
    const S = this.settings;
    const q = { ...(QUALITY_PRESETS[S.tier] || QUALITY_PRESETS.medium) };
    q.tier = S.tier;
    if (!S.get('shadows')) q.shadows = false;
    q.bloom = q.bloom && S.get('bloom');
    q.viewDistance *= S.get('viewDistance');
    q.grassDensity *= S.get('vegetation');
    const lvl = S.get('quality') === 'auto' ? this.adaptive.level : 0;
    if (lvl >= 1) { q.shadowMapSize = Math.min(q.shadowMapSize, 1024); q.shadowEvery = Math.max(q.shadowEvery, 2); q.bloom = false; }
    if (lvl >= 2) { q.grassDensity *= 0.55; q.grassRadius *= 0.75; q.viewDistance *= 0.85; q.particles *= 0.7; q.shadows = q.shadows && this.device?.isMobile !== true; }
    // Textures are generated once at boot; keep their size so budgets stay consistent.
    if (this.world?.textures) q.textureSize = this.world.quality.textureSize;
    return q;
  }

  applyQuality() {
    const q = this.computeQuality();
    this.quality = q;
    this.world.applyQuality(q);
    this.camera.far = Math.max(260, q.viewDistance * 1.25 + 40);
    this.camera.updateProjectionMatrix();
    this.setupComposer();
    this.applyRenderScale();
  }

  setupComposer() {
    const want = !!this.quality.bloom;
    if (want && !this.composer) {
      const size = this.renderer.getSize(new THREE.Vector2());
      const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: this.device?.isMobile ? 0 : 4 });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.world.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.32, 0.55, 0.92);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    } else if (!want && this.composer) {
      this.composer.dispose();
      this.composer = null;
      this.bloom = null;
    }
  }

  applyRenderScale() {
    const q = this.quality;
    const w = window.innerWidth, h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
    const scale = clamp(q.renderScale * this.settings.get('renderScale') * this.adaptive.scale, 0.35, 1.25);
    this.renderScaleEffective = scale;
    const pr = Math.max(0.4, dpr * scale);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    if (this.composer) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
    if (this.camera) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    this.world?.particles?.setScale?.(h * pr, this.camera?.fov || 62);
  }

  bindEvents() {
    const bus = this.bus, ui = this.ui, A = this.audio;
    bus.on('toast', ({ text, kind }) => { ui.hud.toast(text, kind); if (kind === 'warn' || kind === 'bad') A.play('warn', { volume: 0.5 }); else A.play('toast'); });
    bus.on('sfx', (e) => A.play(e.name, e));
    bus.on('footstep', (e) => A.play('footstep', { surface: e.surface, run: e.run, volume: this.inCar ? 0 : (e.volume ?? 1) }));
    bus.on('car:impact', (e) => this.onImpact(e));
    bus.on('car:propHit', (e) => { A.play('prop', { speed: e.speed }); if (e.speed > 6) this.cameraCtl.addShake(0.15); });
    bus.on('car:startFail', (e) => ui.hud.toast(e.reason === 'fuel' ? 'The starter turns but the engine won\'t catch. The tank is dry.' : 'The engine is too damaged to start. Repair it first.', 'warn'));
    bus.on('car:engineStart', () => { if (this.car.condition.engine < 30) A.play('backfire'); });
    bus.on('car:engineStop', (e) => {
      if (e.reason === 'fuel') ui.hud.toast('The engine sputters and dies. Out of fuel.', 'bad');
      else if (e.reason === 'stall') ui.hud.toast('The engine stalled.', 'warn');
      else if (e.reason === 'destroyed') ui.hud.toast('The engine is wrecked.', 'bad');
    });
    bus.on('car:shift', () => A.play('shift'));
    bus.on('car:misfire', () => { if (this.time > this.misfireT) { this.misfireT = this.time + 0.35; A.play('misfire'); } });
    bus.on('player:hurt', (e) => { ui.hud.hurt(e.amount); A.play('hurt'); });
    bus.on('player:died', (e) => this.gameOver(e.cause));
    bus.on('mission:complete', ({ mission, next }) => {
      A.play('mission');
      ui.hud.showBanner('Objective complete', mission.title, next ? `Next: ${next.title}` : '');
      ui.hud.flashObjective();
      if (this.state.base === States.PLAYING) setTimeout(() => this.saves.autosaveNow(), 500);
    });
    bus.on('discover', ({ poi }) => {
      if (this.state.base !== States.PLAYING) return;
      A.play('discover');
      ui.hud.showBanner('Discovered', poi.name, poi.type === 'bridge' ? 'The only way across the river' : '');
    });
    bus.on('gate:open', () => this.saves.autosaveNow());
    bus.on('settings:change', ({ key }) => this.onSetting(key));
    bus.on('state:change', ({ to }) => {
      const playing = to === States.PLAYING;
      A.duck(!playing && this.state.base === States.PLAYING);
      if (!playing) { this.input.clearAll(); this.input.touchHorn = false; }
      if (to === States.PAUSED || to === States.INVENTORY || to === States.MAP) A.play('open');
    });

    const resize = () => { this.applyRenderScale(); this.cameraCtl.initialized = false; };
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', () => setTimeout(resize, 250));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.state.current === States.PLAYING) this.pause();
        if (this.state.base === States.PLAYING && !this.survival.dead) this.saves.save('auto');
        A.suspend();
      } else A.resume();
    });
    window.addEventListener('pagehide', () => { if (this.state.base === States.PLAYING && !this.survival.dead) this.saves.save('auto'); });
    // Audio needs a user gesture before it may start.
    const unlock = () => { A.unlock(); };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  onSetting(key) {
    const graphics = ['quality', 'shadows', 'bloom', 'viewDistance', 'vegetation', '*'];
    if (graphics.includes(key)) {
      if (key === 'quality') { this.adaptive.scale = 1; this.adaptive.level = 0; }
      this.applyQuality();
    }
    if (key === 'renderScale' || key === '*') this.applyRenderScale();
    if (key.endsWith?.('Volume') || key === '*') this.audio.setVolumes();
  }

  // ======================================================================================== game flow
  setupNewGame(menuOnly = false) {
    const w = this.world, city = w.city;
    const runSeed = (Math.random() * 0x7fffffff) >>> 0;
    w.restoreState(null, runSeed);
    w.dayNight.setTime(7 * 60 + 30, 1);
    w.weather.set('fog', true);
    w.weather.wetness = 0.45;
    const s = city.start;
    this.car.restore({
      x: s.x, z: s.z, yaw: s.yaw, fuel: 1.5, condition: { engine: 35, body: 55, tyres: 70 }, headlights: false,
      dents: [[0.62, 0.78, 1.95, 13], [-0.8, 0.85, -1.35, 10], [0.86, 0.95, 0.2, 8]]
    });
    this.car.indicator = 0; this.car.hazards = false;
    this.inCar = false;
    this.car.occupied = false;
    this.player.seated = false;
    this.player.action = null;
    this.player.battery = 80;
    this.player.flashlightOn = false;
    const door = this.car.doorPoint(_v);
    const out = _w.subVectors(door, this.car.pos).setY(0).normalize();
    this.player.teleport(door.x + out.x * 0.5, door.z + out.z * 0.5, Math.atan2(-out.x, -out.z));
    this.survival.reset();
    this.inventory.restore([{ id: 'flashlight', n: 1 }, { id: 'water_bottle', n: 1 }, { id: 'energy_bar', n: 1 }]);
    this.trunk.restore([{ id: 'jerry_can', n: 1, fuel: 0 }, { id: 'bandage', n: 1 }]);
    this.missions.restore({ index: 0, completed: [] });
    this.discovery.reset();
    this.flags = {};
    this.stats = freshStats();
    this.interaction.busy = null;
    this.carCollider.enabled = true;
    this.cameraCtl.footMode = 'third';
    this.cameraCtl.carMode = 'chase';
    this.cameraCtl.snap(yawToHeading(this.player.yaw));
    this.cameraCtl.pitch = -0.18;
    this.player.visible = !menuOnly;
    this.syncCarCollider();
  }

  loadSnapshot(s) {
    const w = this.world;
    w.restoreState(s.world, s.runSeed);
    w.dayNight.setTime(s.time.minutes, s.time.day);
    w.weather.restore(s.weather);
    this.car.restore(s.car);
    this.inCar = false;
    this.car.occupied = false;
    this.player.seated = false;
    this.player.action = null;
    this.player.teleport(s.player.x, s.player.z, s.player.yaw, s.player.y ?? null);
    this.player.battery = s.player.battery ?? 100;
    this.player.flashlightOn = !!s.player.flashlight;
    this.survival.restore(s.survival);
    this.inventory.restore(s.inventory);
    this.trunk.restore(s.trunk);
    this.missions.restore(s.missions);
    this.discovery.restore(s.discovery);
    this.flags = { ...(s.flags || {}) };
    this.stats = { ...freshStats(), ...(s.stats || {}) };
    this.interaction.busy = null;
    this.carCollider.enabled = true;
    this.syncCarCollider();
    this.cameraCtl.snap(yawToHeading(this.player.yaw));
    if (s.inCar) this.enterCar(true, !!s.car.engine);
  }

  requestFullscreen() {
    if (!this.device?.isMobile) return;
    const de = document.documentElement;
    try {
      const p = (de.requestFullscreen || de.webkitRequestFullscreen)?.call(de, { navigationUI: 'hide' });
      if (p && p.then) p.then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
    } catch { /* not allowed here */ }
  }

  newGame() {
    this.audio.unlock();
    this.requestFullscreen();
    this.ui.menus.hideEnds();
    this.ui.fadeThrough('Day 1', 'You come to beside your old car…', () => {
      this.setupNewGame();
      this.state.set(States.PLAYING);
      this.saves.save('auto');
    }, 1500).then(() => {
      this.ui.hud.showBanner('Day 1', 'Awakening', 'Check the car over. Search the glovebox.');
    });
  }

  continueGame() {
    const s = this.saves.latest();
    if (!s) { this.ui.hud.toast('No saved game found', 'warn'); return; }
    this.audio.unlock();
    this.requestFullscreen();
    this.ui.menus.hideEnds();
    this.ui.fadeThrough(`Day ${s.summary.day}`, s.summary.mission, () => {
      try {
        this.loadSnapshot(s);
        this.state.set(States.PLAYING);
      } catch (e) {
        console.error('Load failed', e);
        this.setupNewGame();
        this.state.set(States.PLAYING);
        this.ui.hud.toast('The save could not be loaded. A new game was started.', 'bad');
      }
    }, 900);
  }

  saveGame() {
    const ok = this.saves.save('manual');
    this.saves.save('auto');
    this.ui.hud.toast(ok ? 'Game saved' : 'Saved for this session only (storage is blocked)', ok ? 'good' : 'warn');
    this.audio.play('save');
    this.ui.menus.showPause(true);
  }

  pause() { if (this.state.current === States.PLAYING) { this.state.push(States.PAUSED); if (!this.survival.dead) this.saves.save('auto'); } }
  resume() { this.state.popTo(States.PLAYING); }
  openInventory() { if (this.state.current === States.PLAYING) { this.interaction.cancel(); this.state.push(States.INVENTORY); } }
  openMap() { if (this.state.current === States.PLAYING) this.state.push(States.MAP); }
  closeOverlay() {
    const c = this.state.current;
    if ([States.PAUSED, States.INVENTORY, States.MAP, States.CONTAINER, States.NOTE].includes(c)) { this.state.pop(); this.audio.play('close'); }
  }

  quitToMenu(save = true) {
    if (save && this.state.base === States.PLAYING && !this.survival.dead) this.saves.save('auto');
    this.ui.fadeThrough('', '', () => {
      if (this.inCar) this.exitCar(true);
      this.car.physics.stopEngine();
      this.player.visible = false;
      this.state.set(States.MENU);
    }, 300);
  }

  gameOver(cause) {
    this.interaction.busy = null;
    setTimeout(() => {
      this.state.set(States.GAMEOVER);
      this.ui.menus.showGameOver(cause);
    }, 900);
    this.cameraCtl.addShake(0.4);
  }

  triggerEnding() {
    this.flags.escaped = true;
    this.missions.update(1);
    this.saves.save('auto');
    this.ui.fadeThrough('', '', () => {
      this.state.set(States.ENDING);
      this.ui.menus.showEnding();
      this.audio.play('mission');
    }, 400);
  }

  continueAfterEnding() {
    this.ui.menus.hideEnds();
    this.state.set(States.PLAYING);
  }

  /** Sleep / rest: fade out, advance time, recover, fade in. */
  sleep(minutes, label) {
    if (this.sleeping) return;
    this.sleeping = true;
    this.input.enabled = false;
    this.input.clearAll();
    const dn = this.world.dayNight;
    const total = dn.minutes + minutes;
    const newDay = dn.day + Math.floor(total / 1440);
    const hours = Math.round(minutes / 60);
    this.ui.fadeThrough(newDay > dn.day ? `Day ${newDay}` : `${hours} hour${hours === 1 ? '' : 's'} later`, `You rest on the ${String(label).toLowerCase()}`, () => {
      dn.setTime(total % 1440, newDay);
      this.survival.rest(minutes);
      this.stats.minutes += minutes;
      const W = this.world.weather;
      const keys = Object.keys(WEATHER_TYPES);
      W.set(keys[Math.floor(Math.random() * keys.length)], true);
      for (const b of this.world.rainBarrels) b.water = Math.min(6, b.water + minutes * 0.004);
    }, 1600).then(() => {
      this.sleeping = false;
      this.input.enabled = true;
      this.saves.autosaveNow();
      this.ui.hud.toast(this.survival.hunger < 25 || this.survival.thirst < 25 ? 'You wake up weak and parched.' : 'You feel rested.', 'info');
    });
  }

  toggleFlashlight() {
    const p = this.player;
    if (!this.inventory.has('flashlight')) { this.ui.hud.toast('You don\'t have a flashlight', 'warn'); return; }
    if (!p.flashlightOn && p.battery <= 0.5) { this.ui.hud.toast('The flashlight battery is dead. Find batteries.', 'warn'); return; }
    p.flashlightOn = !p.flashlightOn;
    this.audio.play('switch');
  }

  // ======================================================================================== car
  syncCarCollider() {
    const o = this.carCollider, p = this.car.physics;
    const a = p.yaw;
    o.x = p.pos.x; o.z = p.pos.z; o.angle = a;
    const c = Math.cos(a), s = Math.sin(a);
    o.axx = c; o.axz = -s; o.azx = s; o.azz = c;
  }

  tryEnterCar() {
    if (this.interaction.busy) return;
    const d = Math.hypot(this.player.pos.x - this.car.pos.x, this.player.pos.z - this.car.pos.z);
    if (d > 4.2) { this.ui.hud.toast('Your car is too far away', 'info'); return; }
    this.enterCar();
  }

  enterCar(silent = false, startEngine = true) {
    this.inCar = true;
    this.car.occupied = true;
    this.player.seated = true;
    this.player.action = null;
    this.player.ctrl.vel.set(0, 0, 0);
    this.carCollider.enabled = false;
    this.cameraCtl.snap();
    if (!silent) {
      this.audio.play('doorOpen');
      setTimeout(() => this.audio.play('doorClose'), 450);
    }
    if (startEngine) setTimeout(() => { if (this.inCar && this.state.base === States.PLAYING) this.car.physics.startEngine(); }, silent ? 50 : 750);
  }

  exitCar(force = false) {
    const car = this.car, P = this.world.physics;
    if (!force && car.speedKmh > 8) { this.ui.hud.toast('Slow down before getting out', 'warn'); return; }
    const c = car.pos;
    const cands = [
      car.doorPoint(new THREE.Vector3()),
      new THREE.Vector3(1.45, 0, 0.25).applyQuaternion(car.physics.quat).add(c),
      car.trunkPoint(new THREE.Vector3()),
      new THREE.Vector3(0, 0, 2.9).applyQuaternion(car.physics.quat).add(c)
    ];
    let spot = null;
    for (const p of cands) {
      const t = P.raycast(c.x, c.z, p.x, p.z, c.y + 0.3, 0.32, true);
      if (t >= 0.999 && Math.abs(this.world.ground.height(p.x, p.z) - (c.y - 0.6)) < 1.6) { spot = p; break; }
    }
    if (!spot) {
      if (!force) { this.ui.hud.toast('No room to open a door here', 'warn'); return; }
      spot = cands[0];
    }
    car.physics.stopEngine();
    car.indicator = 0;
    this.inCar = false;
    car.occupied = false;
    this.player.seated = false;
    const yaw = Math.atan2(spot.x - c.x, spot.z - c.z);
    this.player.teleport(spot.x, spot.z, yaw);
    this.carCollider.enabled = true;
    this.syncCarCollider();
    this.cameraCtl.snap(yawToHeading(car.yaw));
    this.cameraCtl.pitch = -0.15;
    if (!force) { this.audio.play('doorOpen'); setTimeout(() => this.audio.play('doorClose'), 500); }
  }

  onImpact(e) {
    const dmg = e.damage || {};
    this.audio.play('impact', { speed: e.speed });
    this.cameraCtl.addShake(clamp(e.speed / 20, 0.1, 1));
    if (this.settings.get('haptics') && navigator.vibrate && e.speed > 4) { try { navigator.vibrate(Math.min(120, e.speed * 6)); } catch { /* ignore */ } }
    if (e.speed > 6) this.stats.crashes++;
    if (this.inCar && dmg.player > 0) {
      this.survival.damage(dmg.player, 'a car crash');
      if (dmg.player > 10 && !this.survival.bleeding && Math.random() < 0.5) {
        this.survival.bleeding = true;
        this.ui.hud.toast('You hit your head on the wheel. You\'re bleeding.', 'bad');
      }
    }
    if (e.speed > 9 && dmg.engine > 4) this.ui.hud.toast(`Heavy impact: engine ${Math.round(this.car.condition.engine)}%`, 'warn');
  }

  // ======================================================================================== loop
  frame(now) {
    requestAnimationFrame(this._frame);
    if (this.contextLost) return;
    const cap = this.settings.get('fpsCap');
    if (cap <= 30 && now - this.lastRender < 1000 / 30 - 2) return;
    const st = this.state;
    // Overlays: the scene is static behind blurred panels, so render it slowly to save battery
    if (st.base === States.PLAYING && st.current !== States.PLAYING && now - this.lastRender < 100) return;
    const rawMs = this.last ? now - this.last : 16.7;
    this.last = now;
    this.lastRender = now;
    const dt = Math.min(0.1, rawMs / 1000);
    this.perf.frame(rawMs);
    this.renderer.info.reset();
    try {
      this.input.update();
      this.handleActions();
      this.update(dt);
      this.render();
    } catch (e) {
      console.error(e);
      if (!this._errShown) { this._errShown = true; this.ui?.hud.toast(`Error: ${e.message}`, 'bad'); }
    }
    this.input.endFrame();
  }

  handleActions() {
    const I = this.input, st = this.state;
    if (I.consume('pause')) {
      if (st.current === States.PLAYING) this.pause();
      else if (st.base === States.PLAYING) {
        if (this.ui.menus.settings.classList.contains('show')) this.ui.menus.closeSettings();
        else if (this.ui.menus.help.classList.contains('show')) this.ui.menus.help.classList.remove('show');
        else this.closeOverlay();
      }
      return;
    }
    if (st.current !== States.PLAYING) {
      if ((I.consume('inventory') && st.current === States.INVENTORY) || (I.consume('map') && st.current === States.MAP)) this.closeOverlay();
      return;
    }
    if (this.sleeping) return;
    if (I.consume('inventory')) return this.openInventory();
    if (I.consume('map')) return this.openMap();
    if (I.consume('enterExit')) { if (this.inCar) this.exitCar(); else this.tryEnterCar(); }
    if (I.consume('interact')) this.interaction.interact();
    if (I.consume('camera')) { this.cameraCtl.cycle(); this.audio.play('click'); }
    if (I.consume('flashlight')) this.toggleFlashlight();
    if (this.inCar) {
      const car = this.car;
      if (I.consume('lights')) car.toggleLights();
      if (I.consume('indicatorLeft')) car.setIndicator(-1);
      if (I.consume('indicatorRight')) car.setIndicator(1);
      if (I.consume('hazards')) car.toggleHazards();
      if (I.consume('recover')) { if (car.recover()) this.ui.hud.toast('You rock the car back onto its wheels', 'info'); }
      // Pressing the gas with the engine off tries to start it
      if (car.physics.engine === 'off' && I.state.throttle > 0.5 && !this._crankHeld) { this._crankHeld = true; car.physics.startEngine(); }
      if (I.state.throttle < 0.1) this._crankHeld = false;
    }
  }

  update(dt) {
    const st = this.state, w = this.world, I = this.input;
    this.time += dt;
    const sim = st.current === States.PLAYING && st.base === States.PLAYING;

    if (st.base === States.MENU || st.base === States.LOADING) {
      w.dayNight.advance(dt * 0.4);
      this.car.step(dt, I.state);
      this.focus.copy(this.car.pos);
      this.cameraCtl.update(dt);
      w.update(dt, this.camera, this.focus);
      this.car.update(dt, w.env, false);
      this.player.visible = false;
      this.player.animate(dt, this.time);
      this.player.updateFlashlight(this.camera, false, true);
      this.updateAudio(dt);
      return;
    }

    if (sim) {
      // Vehicle physics in equal sub-steps of at most 1/60 s
      const n = Math.min(6, Math.ceil(dt / (1 / 60)));
      const h = dt / n;
      for (let i = 0; i < n; i++) this.car.step(h, I.state);
      this.syncCarCollider();
      if (this.inCar) {
        this.stats.driven += Math.abs(this.car.physics.groundSpeed || this.car.speed) * dt;
      } else {
        // Sub-stepped like the car so jumps and climbs behave the same at low frame rates
        const jump = I.consume('jump'), move = { x: I.state.moveX, y: I.state.moveY };
        const pn = Math.min(5, Math.ceil(dt / (1 / 50)));
        for (let i = 0; i < pn; i++) this.player.update(dt / pn, move, I.state.run, this.cameraCtl.heading, this.survival.canSprint, jump && i === 0);
        this.stats.walked += this.player.speed * dt;
      }
      const dn = w.dayNight;
      const day0 = dn.day;
      dn.advance(dt);
      const gm = dt * dn.timeScale;
      this.stats.minutes += gm;
      if (dn.day !== day0) { this.ui.hud.showBanner(`Day ${dn.day}`, 'Another night survived', ''); }
      this.survival.update(dt, gm, {
        running: !this.inCar && this.player.running,
        inCar: this.inCar,
        wetCold: w.weather.rain > 0.4 && !w.insideInterior && !this.inCar
      });
      this.interaction.update(dt);
      this.missions.update(dt);
      this.focus.copy(this.inCar ? this.car.pos : this.player.pos);
      this.discovery.update(dt, this.focus, this.inCar);
      this.saves.update(dt);
      this.checkWorldRules(dt);
      this.cameraCtl.applyLook(I.lookDX, I.lookDY, this.settings.get('lookSensitivity'), this.settings.get('invertY'));
      this.adaptive.update(dt);
    }

    this.focus.copy(this.inCar ? this.car.pos : this.player.pos);
    this.cameraCtl.update(sim ? dt : 0);
    if (sim) {
      w.update(dt, this.camera, this.focus);
      this.drainWeatherEvents();
      const cockpit = this.inCar && this.cameraCtl.carMode === 'cockpit';
      this.car.update(dt, w.env, cockpit);
      // Seat the driver
      if (this.inCar) {
        const p = this.car.physics;
        _v.set(-0.38, -0.72, -0.3).applyQuaternion(p.quat).add(p.pos);
        this.player.rig.root.position.copy(_v);
        this.player.rig.root.quaternion.copy(p.quat);
        this.player.ctrl.pos.set(this.car.pos.x, this.world.ground.height(this.car.pos.x, this.car.pos.z), this.car.pos.z);
        this.player.visible = !cockpit;
      } else if (this.cameraCtl.footMode !== 'first') this.player.visible = true;
      this.player.animate(dt, this.time);
      this.player.updateFlashlight(this.camera, this.cameraCtl.firstPerson, this.inCar);
      this.updateAudio(dt);
    } else {
      this.camera.updateMatrixWorld();
    }
    this.ui.update(dt);
  }

  checkWorldRules(dt) {
    const car = this.car;
    // The way out: north past the bridge with enough fuel for the road
    if (this.inCar && !this.flags.escaped && car.pos.z < CITY.exitZ) {
      if (car.fuel >= 15) this.triggerEnding();
      else if (this.time > this.fuelWarnT) {
        this.fuelWarnT = this.time + 9;
        this.ui.hud.toast(`${car.fuel.toFixed(1)} L won't get you far up Route 9. You need at least 15 L.`, 'warn');
      }
    }
    // Fire barrels burn
    if (!this.inCar) {
      const p = this.player.pos;
      for (const f of this.world.fires) {
        const d = Math.hypot(f.x - p.x, f.z - p.z);
        if (d < 0.75) { this.survival.damage(dt * 9, 'burns', Math.random() > dt * 2); this.ui.hud.hurt(2); }
      }
    }
  }

  drainWeatherEvents() {
    const W = this.world.weather;
    for (const e of W.events) {
      if (e.type === 'lightning') this.audio.play('thunder', { delay: Math.min(5, (e.distance || 800) / 343), close: e.distance < 400, volume: e.power ?? 1 });
    }
    W.events.length = 0;
  }

  updateAudio(dt) {
    const w = this.world, car = this.car, p = car.physics;
    let skid = 0;
    for (const wh of p.wheels) if (wh.contact) skid = Math.max(skid, wh.skid || 0);
    const listener = this.inCar ? car.pos : this.state.base === States.MENU ? this.camera.position : this.player.pos;
    this.audio.update(dt, {
      indoor: w.weather.indoor > 0.5,
      inCar: this.inCar,
      car: {
        engine: p.engine, rpm: p.rpm, throttle: p.throttle, misfire: p.misfire, speed: p.speed,
        dist: this.inCar ? 0 : listener.distanceTo(car.pos),
        contact: p.wheels.some((x) => x.contact), surfaceNoise: p.surfaceNoise, skid
      },
      wetness: w.weather.wetness,
      wind: w.weather.wind,
      rain: w.weather.rain * (1 - w.weather.indoor * 0.6),
      night: w.dayNight.isNight(),
      horn: this.inCar && this.input.horn
    });
  }

  render() {
    const scene = this.world.scene;
    if (this.composer) this.composer.render();
    else this.renderer.render(scene, this.camera);
    this.perf.readRenderer(this.renderer);
  }
}

void _q;
