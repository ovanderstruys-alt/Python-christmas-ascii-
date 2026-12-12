// Player settings with persistence and graphics quality presets.
import { readJSON, writeJSON } from './Storage.js';

const KEY = 'afterlight.settings.v1';

export const QUALITY_PRESETS = {
  low: {
    label: 'Low', pixelRatio: 1.0, renderScale: 0.75, shadows: false, shadowMapSize: 512, viewDistance: 170,
    grassRadius: 30, grassDensity: 0.45, treeDetailDistance: 45, bloom: false, textureSize: 256, anisotropy: 2,
    detailDistance: 80, rainDrops: 1400, antialias: false, envUpdateInterval: 25, particles: 0.5, shadowEvery: 3
  },
  medium: {
    label: 'Medium', pixelRatio: 1.5, renderScale: 0.9, shadows: true, shadowMapSize: 1024, viewDistance: 230,
    grassRadius: 42, grassDensity: 0.75, treeDetailDistance: 70, bloom: false, textureSize: 512, anisotropy: 4,
    detailDistance: 120, rainDrops: 2800, antialias: false, envUpdateInterval: 12, particles: 0.8, shadowEvery: 2
  },
  high: {
    label: 'High', pixelRatio: 2.0, renderScale: 1.0, shadows: true, shadowMapSize: 2048, viewDistance: 320,
    grassRadius: 56, grassDensity: 1.0, treeDetailDistance: 100, bloom: true, textureSize: 1024, anisotropy: 8,
    detailDistance: 170, rainDrops: 5000, antialias: true, envUpdateInterval: 6, particles: 1.0, shadowEvery: 1
  }
};

export const DEFAULT_SETTINGS = {
  quality: 'auto',          // auto | low | medium | high
  renderScale: 1.0,         // multiplier on top of the preset (user slider)
  shadows: true,
  bloom: true,
  viewDistance: 1.0,        // multiplier on preset view distance
  vegetation: 1.0,          // multiplier on grass density
  fpsCap: 60,               // 30 | 60
  showFps: false,
  masterVolume: 0.85,
  sfxVolume: 0.9,
  ambienceVolume: 0.75,
  musicVolume: 0.45,
  steering: 'wheel',        // wheel | buttons
  lookSensitivity: 1.0,
  invertY: false,
  haptics: true,
  units: 'kmh',             // kmh | mph
  difficulty: 'normal',     // relaxed | normal | harsh
  autoGearbox: true
};

export class Settings {
  constructor(bus) {
    this.bus = bus;
    this.values = { ...DEFAULT_SETTINGS, ...(readJSON(KEY, {}) || {}) };
    this.detectedTier = 'medium';
  }

  get(k) { return this.values[k]; }

  set(k, v) {
    if (this.values[k] === v) return;
    this.values[k] = v;
    this.save();
    this.bus.emit('settings:change', { key: k, value: v });
  }

  save() { writeJSON(KEY, this.values); }

  reset() {
    this.values = { ...DEFAULT_SETTINGS };
    this.save();
    this.bus.emit('settings:change', { key: '*', value: null });
  }

  /** The effective preset tier, resolving 'auto' with the detected device tier. */
  get tier() {
    return this.values.quality === 'auto' ? this.detectedTier : this.values.quality;
  }

  get preset() { return QUALITY_PRESETS[this.tier] || QUALITY_PRESETS.medium; }

  get difficultyScale() {
    return { relaxed: 0.6, normal: 1.0, harsh: 1.45 }[this.values.difficulty] || 1;
  }
}
