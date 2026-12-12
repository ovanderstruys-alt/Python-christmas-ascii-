// Day/night progression and the resulting lighting palette.
// Game time runs at `timeScale` game-minutes per real second. Combines with Weather to drive
// the sky, fog, sun/moon light, hemisphere light, exposure and artificial-light intensities.
import * as THREE from 'three';
import { clamp, smoothstep, lerp } from '../core/math.js';

const C = (r, g, b) => new THREE.Color(r, g, b);
// Palette keyed by sun elevation (sin of altitude)
const KEYS = [
  { e: -0.35, zenith: C(0.004, 0.006, 0.016), horizon: C(0.012, 0.016, 0.03), fog: C(0.014, 0.018, 0.028), sun: C(0.5, 0.6, 0.9), hemiSky: C(0.07, 0.09, 0.16), hemiGround: C(0.02, 0.02, 0.025), cloudLit: C(0.04, 0.045, 0.06), cloudDark: C(0.012, 0.014, 0.02) },
  { e: -0.12, zenith: C(0.015, 0.02, 0.05), horizon: C(0.07, 0.06, 0.08), fog: C(0.05, 0.05, 0.065), sun: C(0.6, 0.45, 0.5), hemiSky: C(0.12, 0.12, 0.2), hemiGround: C(0.03, 0.03, 0.03), cloudLit: C(0.1, 0.08, 0.1), cloudDark: C(0.03, 0.03, 0.045) },
  { e: 0.0, zenith: C(0.06, 0.09, 0.2), horizon: C(0.75, 0.38, 0.17), fog: C(0.42, 0.3, 0.24), sun: C(1.0, 0.42, 0.15), hemiSky: C(0.35, 0.32, 0.38), hemiGround: C(0.12, 0.08, 0.06), cloudLit: C(0.95, 0.5, 0.3), cloudDark: C(0.18, 0.14, 0.18) },
  { e: 0.12, zenith: C(0.12, 0.22, 0.45), horizon: C(0.82, 0.62, 0.45), fog: C(0.58, 0.5, 0.44), sun: C(1.0, 0.7, 0.45), hemiSky: C(0.5, 0.55, 0.65), hemiGround: C(0.2, 0.16, 0.12), cloudLit: C(1.0, 0.82, 0.66), cloudDark: C(0.38, 0.36, 0.4) },
  { e: 0.35, zenith: C(0.16, 0.32, 0.62), horizon: C(0.68, 0.72, 0.76), fog: C(0.62, 0.66, 0.7), sun: C(1.0, 0.9, 0.78), hemiSky: C(0.62, 0.7, 0.82), hemiGround: C(0.24, 0.22, 0.18), cloudLit: C(1.0, 0.97, 0.92), cloudDark: C(0.5, 0.52, 0.56) },
  { e: 0.9, zenith: C(0.12, 0.3, 0.66), horizon: C(0.62, 0.72, 0.84), fog: C(0.64, 0.7, 0.77), sun: C(1.0, 0.97, 0.92), hemiSky: C(0.66, 0.74, 0.88), hemiGround: C(0.26, 0.24, 0.2), cloudLit: C(1.0, 1.0, 0.98), cloudDark: C(0.55, 0.57, 0.6) }
];
const FIELDS = ['zenith', 'horizon', 'fog', 'sun', 'hemiSky', 'hemiGround', 'cloudLit', 'cloudDark'];

const _gray = new THREE.Color();

export class DayNight {
  constructor() {
    this.minutes = 7.5 * 60;   // 07:30
    this.day = 1;
    this.timeScale = 1;         // game minutes per real second
    this.env = {
      sunDir: new THREE.Vector3(), moonDir: new THREE.Vector3(), lightDir: new THREE.Vector3(),
      zenith: new THREE.Color(), horizon: new THREE.Color(), fogColor: new THREE.Color(), groundColor: new THREE.Color(),
      sunSkyColor: new THREE.Color(), lightColor: new THREE.Color(), hemiSky: new THREE.Color(), hemiGround: new THREE.Color(),
      cloudLit: new THREE.Color(), cloudDark: new THREE.Color(), fogSunColor: new THREE.Color(),
      lightIntensity: 1, hemiIntensity: 1, exposure: 1, night: 0, daylight: 1, stars: 0,
      cloud: 0, haze: 0, wind: 0.3, windDir: new THREE.Vector2(0.8, 0.6), flash: 0, fogDensity: 0.006, mist: 0,
      artificial: 0, envIntensity: 1
    };
  }

  get hours() { return this.minutes / 60; }

  setTime(minutes, day = this.day) { this.minutes = ((minutes % 1440) + 1440) % 1440; this.day = day; }

  advance(dt) {
    this.minutes += dt * this.timeScale;
    while (this.minutes >= 1440) { this.minutes -= 1440; this.day++; }
  }

  isNight() { return this.env.night > 0.5; }

  /** Compute the environment for current time + weather. */
  compute(weather, viewDistance) {
    const env = this.env;
    const h = this.minutes / 60;
    // Sun travels east (+X) -> south (+Z) -> west (-X); north is -Z.
    const a = ((h - 6) / 12) * Math.PI;
    env.sunDir.set(Math.cos(a), Math.sin(a) * 0.86, Math.sin(a) * 0.5 + 0.12).normalize();
    // Moon roughly opposite, slightly offset so it is not exactly antipodal
    const am = a + Math.PI + 0.25;
    env.moonDir.set(Math.cos(am), Math.sin(am) * 0.8, Math.sin(am) * 0.45 - 0.2).normalize();
    const e = env.sunDir.y;

    // Interpolate palette
    let k0 = KEYS[0], k1 = KEYS[KEYS.length - 1], t = 0;
    if (e <= KEYS[0].e) { k1 = k0; }
    else if (e >= k1.e) { k0 = k1; }
    else {
      for (let i = 0; i < KEYS.length - 1; i++) {
        if (e >= KEYS[i].e && e <= KEYS[i + 1].e) { k0 = KEYS[i]; k1 = KEYS[i + 1]; t = (e - k0.e) / (k1.e - k0.e); break; }
      }
    }
    const out = {};
    for (const f of FIELDS) out[f] = (this['_' + f] ||= new THREE.Color()).copy(k0[f]).lerp(k1[f], t);

    const cloud = weather.cloud;
    const daylight = smoothstep(-0.1, 0.18, e);
    const night = 1 - smoothstep(-0.16, 0.02, e);
    env.daylight = daylight;
    env.night = night;
    env.cloud = cloud;
    env.wind = weather.wind;
    env.windDir.copy(weather.windDir);
    env.flash = weather.flash;
    env.haze = clamp((weather.fog - 1) / 2.2, 0, 1);
    env.stars = night * (1 - cloud);

    // Weather desaturates and darkens
    const desat = (c, amt, dark) => {
      const l = c.r * 0.3 + c.g * 0.55 + c.b * 0.15;
      _gray.setRGB(l, l, l * 1.04);
      c.lerp(_gray, amt).multiplyScalar(dark);
      return c;
    };
    const cd = cloud * 0.85;
    env.zenith.copy(desat(out.zenith, cd, 1 - cloud * 0.45));
    env.horizon.copy(desat(out.horizon, cd, 1 - cloud * 0.3));
    env.fogColor.copy(desat(out.fog, cd * 0.9, 1 - cloud * 0.35));
    if (weather.fog > 1.5) env.fogColor.lerp(_gray.setRGB(0.55, 0.57, 0.58).multiplyScalar(0.1 + daylight * 0.9), clamp((weather.fog - 1.5) / 2, 0, 0.6));
    env.cloudLit.copy(desat(out.cloudLit, cloud * 0.6, 1 - cloud * 0.4));
    env.cloudDark.copy(desat(out.cloudDark, cloud * 0.5, 1 - cloud * 0.35));
    env.groundColor.copy(out.hemiGround);
    env.sunSkyColor.copy(out.sun);

    // Main directional light: sun by day, moon by night
    if (e > -0.04) {
      env.lightDir.copy(env.sunDir);
      if (env.lightDir.y < 0.08) { env.lightDir.y = 0.08; env.lightDir.normalize(); }
      env.lightColor.copy(out.sun);
      env.lightIntensity = 4.4 * smoothstep(-0.04, 0.25, e) * (1 - cloud * 0.8);
    } else {
      env.lightDir.copy(env.moonDir);
      if (env.lightDir.y < 0.15) { env.lightDir.y = 0.15; env.lightDir.normalize(); }
      env.lightColor.setRGB(0.55, 0.65, 0.95);
      env.lightIntensity = 0.22 * smoothstep(-0.04, -0.2, e) * (1 - cloud * 0.7);
    }
    env.hemiSky.copy(desat(out.hemiSky, cd, 1 - cloud * 0.2));
    env.hemiGround.copy(out.hemiGround);
    env.hemiIntensity = lerp(0.5, 0.55, daylight) * (1 + cloud * 0.7) + weather.flash * 3.5;
    env.fogSunColor.copy(out.sun).lerp(env.fogColor, 0.35 + cloud * 0.6).multiplyScalar(daylight * 0.9 + 0.1);

    // Fog: reaches ~95% at the view distance, scaled by weather
    env.fogDensity = (1.4 / viewDistance) * Math.sqrt(weather.fog) * (1 + night * 0.15);
    env.mist = weather.mist + smoothstep(0.25, 0.0, Math.abs(e - 0.02)) * 0.06;
    env.exposure = lerp(1.5, 0.95, daylight) * (1 + cloud * 0.15);
    env.artificial = smoothstep(0.25, -0.05, e - cloud * 0.12); // street lamps / windows brightness
    env.envIntensity = lerp(0.3, 0.75, daylight) * (1 - cloud * 0.2);
    return env;
  }

  clockString() {
    const m = Math.floor(this.minutes);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }

  period() {
    const h = this.hours;
    if (h < 5) return 'Night';
    if (h < 8) return 'Dawn';
    if (h < 12) return 'Morning';
    if (h < 17) return 'Afternoon';
    if (h < 20) return 'Dusk';
    return 'Night';
  }
}
