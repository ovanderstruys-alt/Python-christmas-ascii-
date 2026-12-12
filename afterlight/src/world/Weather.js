// Dynamic weather: a Markov chain of weather states with smooth transitions, rain wetness that
// soaks and dries the world, GPU-animated rain streaks around the camera and storm lightning.
import * as THREE from 'three';
import { RNG } from '../core/Random.js';
import { damp, clamp } from '../core/math.js';

export const WEATHER_TYPES = {
  clear: { label: 'Clear', cloud: 0.12, rain: 0, fog: 1.0, wind: 0.22, mist: 0.0, lightning: 0 },
  cloudy: { label: 'Cloudy', cloud: 0.45, rain: 0, fog: 1.1, wind: 0.38, mist: 0.01, lightning: 0 },
  overcast: { label: 'Overcast', cloud: 0.82, rain: 0, fog: 1.35, wind: 0.45, mist: 0.03, lightning: 0 },
  fog: { label: 'Fog', cloud: 0.7, rain: 0, fog: 3.4, wind: 0.08, mist: 0.22, lightning: 0 },
  rain: { label: 'Rain', cloud: 0.92, rain: 0.55, fog: 1.7, wind: 0.55, mist: 0.05, lightning: 0 },
  storm: { label: 'Storm', cloud: 1.0, rain: 1.0, fog: 2.0, wind: 0.95, mist: 0.08, lightning: 1 }
};

const TRANSITIONS = {
  clear: [{ v: 'clear', w: 1 }, { v: 'cloudy', w: 3 }, { v: 'fog', w: 0.8 }],
  cloudy: [{ v: 'clear', w: 2 }, { v: 'overcast', w: 3 }, { v: 'rain', w: 1.2 }],
  overcast: [{ v: 'cloudy', w: 2 }, { v: 'rain', w: 3 }, { v: 'fog', w: 1 }, { v: 'storm', w: 1 }],
  fog: [{ v: 'clear', w: 1 }, { v: 'cloudy', w: 2 }, { v: 'overcast', w: 1 }],
  rain: [{ v: 'overcast', w: 2 }, { v: 'storm', w: 1.4 }, { v: 'cloudy', w: 1 }],
  storm: [{ v: 'rain', w: 3 }, { v: 'overcast', w: 1 }]
};

const RAIN_VERT = /* glsl */`
attribute vec4 aDrop;      // xyz: offset 0..1 in box, w: random
uniform float uTime;
uniform vec3 uCam;
uniform vec3 uBox;
uniform vec2 uWind;
uniform float uSpeed;
uniform float uAmount;
varying float vAlpha;
varying float vV;
void main() {
  float r = aDrop.w;
  float fall = uSpeed * (0.85 + r * 0.3);
  vec3 p;
  p.x = uCam.x + mod(aDrop.x * uBox.x - uCam.x, uBox.x) - uBox.x * 0.5;
  p.z = uCam.z + mod(aDrop.z * uBox.z - uCam.z, uBox.z) - uBox.z * 0.5;
  p.y = uCam.y - uBox.y * 0.35 + mod(aDrop.y * uBox.y - uTime * fall - uCam.y, uBox.y);
  vec3 dir = normalize(vec3(uWind.x * 0.35, -1.0, uWind.y * 0.35));
  vec3 toCam = normalize(cameraPosition - p);
  vec3 side = normalize(cross(dir, toCam));
  float len = 0.55 + r * 0.45;
  vec3 wp = p + dir * position.y * len + side * position.x * 0.012 * (1.0 + length(cameraPosition - p) * 0.06);
  float d = length(cameraPosition - p);
  vAlpha = step(r, uAmount) * smoothstep(1.0, 3.0, d) * (1.0 - smoothstep(uBox.x * 0.35, uBox.x * 0.5, d));
  vV = position.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;
const RAIN_FRAG = /* glsl */`
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
varying float vV;
void main() {
  float a = vAlpha * uOpacity * (1.0 - abs(vV - 0.5) * 2.0);
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

export class Weather {
  constructor(scene, seed = 7) {
    this.rng = new RNG(seed);
    this.state = 'cloudy';
    this.next = null;
    this.timer = 200;
    this.cur = { ...WEATHER_TYPES.cloudy };
    this.windDir = new THREE.Vector2(0.8, 0.6).normalize();
    this.windAngle = Math.atan2(0.6, 0.8);
    this.wetness = 0;
    this.flash = 0;
    this.flashTimer = 8;
    this.flashSeq = [];
    this.events = [];
    this.indoor = 0;
    this.locked = false;
    this.rainMesh = null;
    this.scene = scene;
    this.dropCount = 0;
  }

  get label() { return WEATHER_TYPES[this.state].label; }

  get cloud() { return this.cur.cloud; }
  get rain() { return this.cur.rain; }
  get fog() { return this.cur.fog; }
  get wind() { return this.cur.wind; }
  get mist() { return this.cur.mist; }

  /** Build the rain streak mesh with `count` drops. */
  buildRain(count) {
    if (this.rainMesh) {
      this.scene.remove(this.rainMesh);
      this.rainMesh.geometry.dispose();
    }
    this.dropCount = count;
    const pos = new Float32Array(count * 4 * 3);
    const drop = new Float32Array(count * 4 * 4);
    const idx = new (count * 4 > 65535 ? Uint32Array : Uint16Array)(count * 6);
    const r = new RNG(99);
    for (let i = 0; i < count; i++) {
      const ox = r.next(), oy = r.next(), oz = r.next(), w = r.next();
      const corners = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
      for (let c = 0; c < 4; c++) {
        const v = i * 4 + c;
        pos[v * 3] = corners[c][0]; pos[v * 3 + 1] = corners[c][1]; pos[v * 3 + 2] = 0;
        drop[v * 4] = ox; drop[v * 4 + 1] = oy; drop[v * 4 + 2] = oz; drop[v * 4 + 3] = w;
      }
      idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aDrop', new THREE.BufferAttribute(drop, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    if (!this.rainMat) {
      this.rainMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(36, 22, 36) },
          uWind: { value: new THREE.Vector2() }, uSpeed: { value: 15 }, uAmount: { value: 0 },
          uColor: { value: new THREE.Color(0.7, 0.72, 0.75) }, uOpacity: { value: 0.35 }
        },
        vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG,
        transparent: true, depthWrite: false, fog: false
      });
    }
    this.rainMesh = new THREE.Mesh(g, this.rainMat);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.renderOrder = 10;
    this.rainMesh.visible = false;
    this.scene.add(this.rainMesh);
  }

  /** Force a weather state (settings / debug / save restore). */
  set(state, instant = false) {
    if (!WEATHER_TYPES[state]) return;
    this.state = state;
    this.timer = this.rng.range(160, 420);
    if (instant) Object.assign(this.cur, WEATHER_TYPES[state]);
    this.events.push({ type: 'change', state });
  }

  _pickNext() {
    const opts = TRANSITIONS[this.state];
    const v = this.rng.weighted(opts).v;
    if (v !== this.state) this.set(v);
    else this.timer = this.rng.range(120, 300);
  }

  update(dt, camera, env, ground) {
    // State machine
    if (!this.locked) {
      this.timer -= dt;
      if (this.timer <= 0) this._pickNext();
    }
    const target = WEATHER_TYPES[this.state];
    const k = 0.025; // ~40 s transitions
    for (const key of ['cloud', 'rain', 'fog', 'wind', 'mist', 'lightning']) this.cur[key] = damp(this.cur[key], target[key], k, dt);
    // Wind direction slowly wanders
    this.windAngle += Math.sin(performance.now() * 0.00002) * dt * 0.01;
    this.windDir.set(Math.cos(this.windAngle), Math.sin(this.windAngle));

    // Wetness: soaks quickly in rain, dries slowly (faster in sun)
    if (this.cur.rain > 0.08) this.wetness = Math.min(1, this.wetness + dt * this.cur.rain * 0.035);
    else this.wetness = Math.max(0, this.wetness - dt * (0.0025 + env.daylight * (1 - this.cur.cloud) * 0.004));
    if (ground) ground.wetness = this.wetness;

    // Lightning
    this.flash = Math.max(0, this.flash - dt * 5);
    if (this.cur.lightning > 0.5) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.flashTimer = this.rng.range(5, 18);
        const dist = this.rng.range(300, 2200);
        const power = clamp(1.6 - dist / 2200, 0.3, 1.4);
        this.flashSeq = [{ t: 0, v: power }, { t: 0.12, v: power * 0.5 }, { t: 0.22, v: power * 0.9 }];
        if (this.rng.chance(0.5)) this.flashSeq.push({ t: 0.45, v: power * 0.6 });
        this.events.push({ type: 'lightning', distance: dist, power });
      }
    }
    if (this.flashSeq.length) {
      for (const f of this.flashSeq) f.t -= dt;
      while (this.flashSeq.length && this.flashSeq[0].t <= 0) this.flash = Math.max(this.flash, this.flashSeq.shift().v);
    }

    // Rain streaks
    if (this.rainMesh) {
      const amt = this.cur.rain * (1 - this.indoor);
      this.rainMesh.visible = amt > 0.01;
      const u = this.rainMat.uniforms;
      u.uTime.value += dt;
      u.uCam.value.copy(camera.position);
      u.uAmount.value = Math.min(1, amt * 1.05);
      u.uWind.value.copy(this.windDir).multiplyScalar(this.cur.wind);
      u.uSpeed.value = 13 + this.cur.rain * 5;
      const lum = 0.12 + env.daylight * 0.55 + this.flash * 0.8;
      u.uColor.value.setRGB(lum * 0.95, lum, lum * 1.06);
      u.uOpacity.value = 0.22 + this.cur.rain * 0.2;
    }
  }

  serialize() { return { state: this.state, timer: this.timer, wetness: this.wetness, cur: { ...this.cur } }; }

  restore(s) {
    if (!s || !WEATHER_TYPES[s.state]) return;
    this.state = s.state;
    this.timer = s.timer ?? 200;
    this.wetness = s.wetness ?? 0;
    if (s.cur) Object.assign(this.cur, s.cur);
  }
}
