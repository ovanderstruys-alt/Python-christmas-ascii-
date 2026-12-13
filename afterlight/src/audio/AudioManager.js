// Fully synthesized WebAudio sound: no audio files are downloaded.
// Engine (RPM-driven oscillators + intake noise through a load-dependent filter), starter motor,
// tyres (rolling + skid per surface), wind, rain, thunder, ambience (birds by day, crickets at night,
// distant city drone), footsteps per surface, collisions, world interaction sounds, UI sounds and a
// generative ambient score. Everything routes through sfx / ambience / music buses with a limiter.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class AudioManager {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.ready = false;
    this.muffle = 0;
    this.musicTimer = 2;
    this.birdTimer = 3;
    this.cricketTimer = 0;
    this.creakTimer = 15;
    this.lastHorn = false;
  }

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch { return; }
    const c = this.ctx;
    this.limiter = c.createDynamicsCompressor();
    this.limiter.threshold.value = -10; this.limiter.ratio.value = 8; this.limiter.attack.value = 0.003; this.limiter.release.value = 0.2;
    this.master = c.createGain();
    this.master.connect(this.limiter); this.limiter.connect(c.destination);
    // A low-pass on the world buses muffles sound when inside the car or a building
    this.worldFilter = c.createBiquadFilter(); this.worldFilter.type = 'lowpass'; this.worldFilter.frequency.value = 20000;
    this.worldFilter.connect(this.master);
    this.sfx = c.createGain(); this.sfx.connect(this.master);
    this.amb = c.createGain(); this.amb.connect(this.worldFilter);
    this.music = c.createGain(); this.music.connect(this.master);
    this.ui = c.createGain(); this.ui.connect(this.master);
    this.noise = this._noiseBuffer(2);
    this.brown = this._noiseBuffer(4, true);
    this._buildEngine();
    this._buildLoops();
    this.setVolumes();
    this.ready = true;
    if (c.state === 'suspended') c.resume();
  }

  setVolumes() {
    if (!this.ctx) return;
    const s = this.settings;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.get('masterVolume'), t, 0.05);
    this.sfx.gain.setTargetAtTime(this.ducked ? 0 : s.get('sfxVolume'), t, 0.05);
    this.ui.gain.setTargetAtTime(s.get('sfxVolume') * 0.8, t, 0.05);
    this.amb.gain.setTargetAtTime((this.ducked ? 0.35 : 1) * s.get('ambienceVolume'), t, 0.05);
    this.music.gain.setTargetAtTime(s.get('musicVolume') * 0.5, t, 0.05);
  }

  /** Fade the world (sfx + ambience) down while menus are open; UI and music stay audible. */
  duck(on) {
    if (!this.ctx || this.ducked === on) return;
    this.ducked = on;
    const t = this.ctx.currentTime, s = this.settings;
    this.sfx.gain.setTargetAtTime(on ? 0 : s.get('sfxVolume'), t, 0.12);
    this.amb.gain.setTargetAtTime((on ? 0.35 : 1) * s.get('ambienceVolume'), t, 0.2);
  }

  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  _noiseBuffer(seconds, brown = false) {
    const c = this.ctx, n = Math.floor(c.sampleRate * seconds);
    const b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return b;
  }

  _loopNoise(buffer, dest, type, freq, q = 0.7) {
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = buffer; src.loop = true;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(dest);
    src.start();
    return { src, f, g };
  }

  _buildEngine() {
    const c = this.ctx;
    const out = c.createGain(); out.gain.value = 0; out.connect(this.sfx);
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 2.2); }
    shaper.curve = curve;
    const filter = c.createBiquadFilter(); filter.type = 'lowpass'; filter.Q.value = 2.5; filter.frequency.value = 600;
    shaper.connect(filter); filter.connect(out);
    const mk = (type, gain) => { const o = c.createOscillator(); o.type = type; const g = c.createGain(); g.gain.value = gain; o.connect(g); g.connect(shaper); o.start(); return { o, g }; };
    const o1 = mk('sawtooth', 0.35), o2 = mk('square', 0.22), o3 = mk('sawtooth', 0.12), o4 = mk('triangle', 0.3);
    // Intake / exhaust breath
    const intake = this._loopNoise(this.noise, out, 'bandpass', 500, 1.2);
    // Starter motor
    const starter = c.createOscillator(); starter.type = 'sawtooth'; starter.frequency.value = 160;
    const stG = c.createGain(); stG.gain.value = 0;
    const stF = c.createBiquadFilter(); stF.type = 'bandpass'; stF.frequency.value = 900; stF.Q.value = 1.5;
    const lfo = c.createOscillator(); lfo.frequency.value = 11; const lfoG = c.createGain(); lfoG.gain.value = 0;
    lfo.connect(lfoG); lfoG.connect(stG.gain);
    starter.connect(stF); stF.connect(stG); stG.connect(this.sfx); starter.start(); lfo.start();
    this.engine = { out, filter, o1, o2, o3, o4, intake, starter, stG, lfoG };
    // Tyre loops
    this.roll = this._loopNoise(this.brown, this.sfx, 'lowpass', 300);
    this.gravel = this._loopNoise(this.noise, this.sfx, 'highpass', 2500);
    this.skid = this._loopNoise(this.noise, this.sfx, 'bandpass', 1150, 6);
    this.splashLoop = this._loopNoise(this.noise, this.sfx, 'bandpass', 1800, 0.8);
    this.carWind = this._loopNoise(this.noise, this.sfx, 'lowpass', 900);
  }

  _buildLoops() {
    this.wind = this._loopNoise(this.brown, this.amb, 'lowpass', 520, 0.9);
    this.windHi = this._loopNoise(this.noise, this.amb, 'bandpass', 700, 3);
    this.rain = this._loopNoise(this.noise, this.amb, 'highpass', 1400, 0.5);
    this.rainLow = this._loopNoise(this.brown, this.amb, 'lowpass', 1200, 0.5);
    this.roof = this._loopNoise(this.noise, this.sfx, 'bandpass', 2600, 0.6); // rain on the car roof
    this.drone = this._loopNoise(this.brown, this.amb, 'lowpass', 140, 0.5);
    this.drone.g.gain.value = 0.18;
  }

  _env(g, t, a, peak, d) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  _tone(type, f0, f1, dur, peak, dest = this.sfx, delay = 0, attack = 0.005) {
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = c.createGain();
    o.connect(g); g.connect(dest);
    this._env(g, t, attack, peak, dur);
    o.start(t); o.stop(t + attack + dur + 0.05);
  }

  _burst(type, freq, dur, peak, dest = this.sfx, delay = 0, q = 1, attack = 0.002, rate = 1, buffer = this.noise) {
    const c = this.ctx, t = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = buffer; s.playbackRate.value = rate;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    s.connect(f); f.connect(g); g.connect(dest);
    this._env(g, t, attack, peak, dur);
    s.start(t, Math.random() * 1.5); s.stop(t + attack + dur + 0.05);
  }

  /** One-shot sounds by name. */
  play(name, o = {}) {
    if (!this.ready) return;
    const v = o.volume ?? 1;
    switch (name) {
      // UI
      case 'click': this._tone('sine', 880, 660, 0.06, 0.18 * v, this.ui); break;
      case 'open': this._tone('sine', 520, 780, 0.12, 0.14 * v, this.ui); this._tone('sine', 780, 1040, 0.1, 0.08 * v, this.ui, 0.05); break;
      case 'close': this._tone('sine', 780, 480, 0.12, 0.12 * v, this.ui); break;
      case 'toast': this._tone('triangle', 1200, 1200, 0.08, 0.06 * v, this.ui); break;
      case 'deny': this._tone('square', 140, 110, 0.16, 0.08 * v, this.ui); break;
      case 'pickup': this._tone('triangle', 660, 990, 0.09, 0.14 * v, this.ui); this._tone('triangle', 990, 1320, 0.08, 0.1 * v, this.ui, 0.06); break;
      case 'mission': [523, 659, 784, 1046].forEach((f, i) => this._tone('triangle', f, f, 0.9 - i * 0.1, 0.11 * v, this.ui, i * 0.12, 0.02)); break;
      case 'discover': [392, 523, 659].forEach((f, i) => this._tone('sine', f, f, 1.1, 0.09 * v, this.ui, i * 0.18, 0.05)); break;
      case 'warn': this._tone('sine', 440, 440, 0.15, 0.1 * v, this.ui); this._tone('sine', 330, 330, 0.2, 0.1 * v, this.ui, 0.18); break;
      case 'save': this._tone('sine', 660, 880, 0.15, 0.06 * v, this.ui); break;
      // Car
      case 'tick': this._burst('highpass', 3000, 0.02, 0.12 * v, this.sfx); this._tone('square', 1800, 1700, 0.015, 0.04 * v); break;
      case 'tock': this._burst('bandpass', 1500, 0.025, 0.1 * v, this.sfx, 0, 3); break;
      case 'switch': this._burst('bandpass', 2500, 0.03, 0.15 * v, this.sfx, 0, 2); break;
      case 'door': this._burst('lowpass', 400, 0.18, 0.5 * v); this._burst('bandpass', 1800, 0.06, 0.2 * v, this.sfx, 0.01, 2); break;
      case 'trunk': this._burst('lowpass', 300, 0.25, 0.45 * v); this._tone('sawtooth', 220, 180, 0.12, 0.03 * v); break;
      case 'shift': this._burst('bandpass', 900, 0.05, 0.08 * v, this.sfx, 0, 3); break;
      case 'misfire': this._burst('lowpass', 250, 0.12, 0.7 * v, this.sfx, 0, 1, 0.001, 0.6); break;
      case 'backfire': this._burst('lowpass', 180, 0.3, 1.0 * v, this.sfx, 0, 1, 0.001, 0.5); break;
      case 'impact': {
        const k = clamp(v, 0.1, 1.5);
        this._tone('sine', 90, 35, 0.35, 0.9 * k);
        this._burst('lowpass', 1200, 0.25 + k * 0.3, 0.9 * k, this.sfx, 0, 0.7);
        this._burst('bandpass', 3200, 0.2 + k * 0.4, 0.35 * k, this.sfx, 0.02, 1.5);
        if (k > 0.6) for (let i = 0; i < 5; i++) this._tone('triangle', 2000 + Math.random() * 3000, 1500, 0.08, 0.05 * k, this.sfx, 0.05 + i * 0.04 + Math.random() * 0.05);
        break;
      }
      case 'prop': this._burst('bandpass', 700 + Math.random() * 900, 0.15, 0.4 * v, this.sfx, 0, 2); this._tone('triangle', 300, 180, 0.12, 0.15 * v); break;
      case 'horn': break;
      // World
      case 'doorOpen': this._tone('sawtooth', 180, 120, 0.5, 0.025 * v, this.sfx, 0, 0.05); this._burst('bandpass', 600, 0.25, 0.12 * v, this.sfx, 0, 4); break;
      case 'doorClose': this._burst('lowpass', 350, 0.2, 0.5 * v); break;
      case 'drawer': this._burst('bandpass', 1400, 0.25, 0.15 * v, this.sfx, 0, 2, 0.02); this._burst('lowpass', 500, 0.08, 0.2 * v, this.sfx, 0.25); break;
      case 'rummage': for (let i = 0; i < 4; i++) this._burst('bandpass', 1200 + Math.random() * 2000, 0.08, 0.1 * v, this.sfx, i * 0.18 + Math.random() * 0.1, 1.5); break;
      case 'paper': this._burst('highpass', 3500, 0.25, 0.12 * v, this.sfx, 0, 0.5, 0.02); break;
      case 'fuel': for (let i = 0; i < 6; i++) this._tone('sine', 220 + Math.random() * 120, 120, 0.12, 0.12 * v, this.sfx, i * 0.13); break;
      case 'water': for (let i = 0; i < 4; i++) this._tone('sine', 500 + Math.random() * 400, 300, 0.1, 0.1 * v, this.sfx, i * 0.1); break;
      case 'repair': for (let i = 0; i < 3; i++) { this._tone('triangle', 1600 + i * 200, 1400, 0.15, 0.08 * v, this.sfx, i * 0.22); this._burst('bandpass', 2500, 0.05, 0.2 * v, this.sfx, i * 0.22, 4); } break;
      case 'pry': this._tone('sawtooth', 120, 90, 0.4, 0.06 * v); this._burst('bandpass', 1200, 0.3, 0.4 * v, this.sfx, 0.3, 3); break;
      case 'chain': this._burst('highpass', 3000, 0.08, 0.6 * v); for (let i = 0; i < 8; i++) this._tone('triangle', 2400 + Math.random() * 1600, 2000, 0.06, 0.06 * v, this.sfx, 0.1 + i * 0.05); break;
      case 'radio': this._burst('bandpass', 2000, 1.6, 0.25 * v, this.sfx, 0, 0.6, 0.05); this._tone('sine', 1000, 1000, 0.3, 0.05 * v, this.sfx, 1.4); break;
      case 'eat': for (let i = 0; i < 3; i++) this._burst('bandpass', 900, 0.08, 0.2 * v, this.sfx, i * 0.22, 2); break;
      case 'drink': for (let i = 0; i < 4; i++) this._tone('sine', 300, 180, 0.1, 0.12 * v, this.sfx, i * 0.2); break;
      case 'bandage': this._burst('highpass', 2500, 0.4, 0.1 * v, this.sfx, 0, 0.6, 0.05); break;
      case 'hurt': this._tone('sine', 200, 80, 0.25, 0.25 * v); break;
      case 'thunder': {
        const d = o.delay || 0;
        this._burst('lowpass', 160, 2.5 + Math.random() * 2, 1.0 * v, this.amb, d, 0.5, 0.05, 0.4, this.brown);
        this._burst('lowpass', 600, 0.6, 0.5 * v * (o.close ? 1 : 0.3), this.amb, d, 0.5, 0.01, 0.8);
        break;
      }
      case 'bird': {
        const f = 2400 + Math.random() * 1800, n = 2 + Math.floor(Math.random() * 4);
        for (let i = 0; i < n; i++) this._tone('sine', f, f * (0.75 + Math.random() * 0.5), 0.07 + Math.random() * 0.05, 0.03 * v, this.amb, i * 0.11);
        break;
      }
      case 'cricket': for (let i = 0; i < 3; i++) this._tone('sine', 4300 + Math.random() * 300, 4300, 0.03, 0.02 * v, this.amb, i * 0.06); break;
      case 'creak': this._tone('sawtooth', 70 + Math.random() * 40, 55, 1.2, 0.02 * v, this.amb, 0, 0.3); break;
      case 'footstep': this._footstep(o.surface, o.run, v); break;
      case 'jump': this._burst('bandpass', 700, 0.14, 0.16 * v, this.sfx, 0, 1.2, 0.01); this._burst('highpass', 2500, 0.08, 0.05 * v, this.sfx, 0.02); break;
      case 'land': this._burst('lowpass', 200, 0.16, 0.7 * v, this.sfx, 0, 1, 0.002); this._burst('bandpass', 1400, 0.08, 0.15 * v, this.sfx, 0.01, 1.5); break;
      case 'climb': for (let i = 0; i < 2; i++) this._burst('bandpass', 1100 + i * 500, 0.1, 0.16 * v, this.sfx, i * 0.16, 1.4, 0.01); this._burst('lowpass', 300, 0.1, 0.3 * v, this.sfx, 0.3); break;
      case 'bump': this._burst('lowpass', 350, 0.1, 0.4 * v, this.sfx, 0, 1); this._tone('sine', 160, 90, 0.12, 0.12 * v); break;
      default: break;
    }
  }

  _footstep(surface, run, v) {
    const k = (run ? 1.3 : 0.9) * v;
    switch (surface) {
      case 2: this._burst('bandpass', 1800, 0.12, 0.12 * k, this.sfx, 0, 0.8, 0.01); break; // grass
      case 3: case 4: this._burst('bandpass', 2600, 0.1, 0.22 * k, this.sfx, 0, 1.2, 0.002); this._burst('highpass', 4000, 0.06, 0.1 * k, this.sfx, 0.02); break; // dirt / gravel
      case 6: this._burst('bandpass', 1300, 0.16, 0.25 * k, this.sfx, 0, 0.9, 0.005); this._tone('sine', 700, 300, 0.06, 0.05 * k); break; // water
      case 5: this._burst('bandpass', 900, 0.05, 0.3 * k, this.sfx, 0, 4); this._tone('triangle', 400, 300, 0.06, 0.06 * k); break; // metal
      case 7: this._burst('bandpass', 2800, 0.035, 0.22 * k, this.sfx, 0, 2.5); break; // tile
      default: this._burst('lowpass', 600, 0.06, 0.35 * k, this.sfx, 0, 1); this._burst('bandpass', 3000, 0.03, 0.08 * k, this.sfx, 0, 2); break; // asphalt / concrete
    }
  }

  /** Continuous sounds, called every frame. */
  update(dt, s) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime, T = 0.06;
    const set = (param, v, tc = T) => param.setTargetAtTime(v, t, tc);
    // Muffle: inside the car or a building
    const muffle = s.indoor ? 0.75 : s.inCar ? 0.55 : 0;
    set(this.worldFilter.frequency, 20000 * (1 - muffle) + 600 * muffle, 0.2);

    // Engine
    const E = this.engine, car = s.car;
    const running = car && car.engine === 'running';
    const rpm = car ? car.rpm : 0;
    const f0 = Math.max(18, (rpm / 60) * 2);
    const near = s.inCar ? 1 : car ? clamp(1 - car.dist / 40, 0, 1) : 0;
    set(E.o1.o.frequency, f0); set(E.o2.o.frequency, f0 * 0.5); set(E.o3.o.frequency, f0 * 2.01); set(E.o4.o.frequency, f0 * 1.5);
    const load = car ? car.throttle : 0;
    set(E.filter.frequency, 220 + load * 1800 + rpm * 0.18);
    const misfire = car && car.misfire > 0 ? 0.25 : 1;
    set(E.out.gain, running ? (0.16 + load * 0.16) * near * misfire : 0, running ? 0.05 : 0.3);
    set(E.intake.g.gain, running ? (0.02 + load * 0.12) * near * (rpm / 6000) : 0);
    set(E.intake.f.frequency, 300 + rpm * 0.25);
    const cranking = car && car.engine === 'cranking';
    set(E.stG.gain, cranking ? 0.09 * near : 0, 0.03);
    set(E.lfoG.gain, cranking ? 0.07 * near : 0, 0.03);

    // Tyres and road
    const speed = car ? Math.abs(car.speed) : 0;
    const onRoad = car && car.surfaceNoise === 'road';
    set(this.roll.g.gain, car && car.contact ? clamp(speed / 30, 0, 1) * 0.35 * near * (onRoad ? 1 : 0.6) : 0);
    set(this.roll.f.frequency, 120 + speed * 14);
    set(this.gravel.g.gain, car && car.surfaceNoise === 'gravel' ? clamp(speed / 15, 0, 1) * 0.12 * near : car && car.surfaceNoise === 'grass' ? clamp(speed / 15, 0, 1) * 0.05 * near : 0);
    set(this.skid.g.gain, car ? clamp(car.skid, 0, 1) * 0.28 * near * (onRoad ? 1 : 0.15) : 0, 0.04);
    set(this.skid.f.frequency, 900 + clamp(car ? car.skid : 0, 0, 1) * 500);
    set(this.splashLoop.g.gain, car && (car.surfaceNoise === 'water' || s.wetness > 0.5) ? clamp(speed / 20, 0, 1) * 0.12 * near : 0);
    set(this.carWind.g.gain, s.inCar ? clamp(speed / 45, 0, 1) ** 2 * 0.25 : 0);
    set(this.carWind.f.frequency, 400 + speed * 25);

    // Weather
    const w = s.wind;
    set(this.wind.g.gain, (0.05 + w * 0.32) * (s.indoor ? 0.4 : 1), 0.5);
    set(this.wind.f.frequency, 250 + w * 700 + Math.sin(t * 0.3) * 120, 0.5);
    set(this.windHi.g.gain, w > 0.5 ? (w - 0.5) * 0.08 * (1 + Math.sin(t * 0.7) * 0.6) : 0, 0.5);
    set(this.rain.g.gain, s.rain * 0.22, 0.6);
    set(this.rainLow.g.gain, s.rain * 0.18, 0.6);
    set(this.roof.g.gain, s.inCar ? s.rain * 0.35 : s.indoor ? s.rain * 0.15 : 0, 0.4);
    set(this.drone.g.gain, 0.12 + (s.night ? 0.05 : 0), 1);

    // Ambience one-shots
    this.birdTimer -= dt;
    if (this.birdTimer <= 0) {
      this.birdTimer = 1.5 + Math.random() * 6;
      if (!s.night && s.rain < 0.3) this.play('bird', { volume: 0.6 + Math.random() * 0.6 });
    }
    this.cricketTimer -= dt;
    if (this.cricketTimer <= 0) {
      this.cricketTimer = 0.35 + Math.random() * 0.9;
      if (s.night && s.rain < 0.2) this.play('cricket', { volume: 0.7 });
    }
    this.creakTimer -= dt;
    if (this.creakTimer <= 0) { this.creakTimer = 14 + Math.random() * 30; if (w > 0.3) this.play('creak', { volume: 0.8 }); }

    // Horn
    if (s.horn !== this.lastHorn) {
      this.lastHorn = s.horn;
      if (s.horn) {
        this.hornNodes = [400, 505].map((f) => { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f; const g = c.createGain(); g.gain.value = 0; const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 1800; o.connect(fl); fl.connect(g); g.connect(this.sfx); o.start(); g.gain.setTargetAtTime(0.06, t, 0.01); return { o, g }; });
      } else if (this.hornNodes) {
        for (const n of this.hornNodes) { n.g.gain.setTargetAtTime(0, t, 0.02); n.o.stop(t + 0.2); }
        this.hornNodes = null;
      }
    }

    // Generative ambient score: sparse minor-key notes and slow pads
    this.musicTimer -= dt;
    if (this.musicTimer <= 0 && this.settings.get('musicVolume') > 0.01) {
      const scale = s.night ? [196, 233.1, 261.6, 293.7, 349.2] : [220, 261.6, 293.7, 329.6, 392];
      const f = scale[Math.floor(Math.random() * scale.length)] * (Math.random() < 0.3 ? 2 : 1);
      this._tone('triangle', f, f, 3.5, 0.05, this.music, 0, 0.8);
      if (Math.random() < 0.4) this._tone('sine', f * 0.5, f * 0.5, 6, 0.05, this.music, 0.3, 2.0);
      this.musicTimer = 2.5 + Math.random() * 5;
    }
  }
}
