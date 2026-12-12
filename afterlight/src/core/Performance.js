// Frame-time monitoring and adaptive graphics quality.
// The monitor keeps a rolling window of frame times. In "auto" quality the AdaptiveQuality controller
// lowers the internal render scale (and then shadows/vegetation) when the frame rate drops, and slowly
// raises it again when there is headroom.

export class PerformanceMonitor {
  constructor(size = 120) {
    this.samples = new Float32Array(size);
    this.size = size;
    this.index = 0;
    this.count = 0;
    this.fps = 60;
    this.avgMs = 16.7;
    this.low1 = 60;
    this.drawCalls = 0;
    this.triangles = 0;
  }

  frame(ms) {
    ms = Math.min(ms, 250);
    this.samples[this.index] = ms;
    this.index = (this.index + 1) % this.size;
    this.count = Math.min(this.count + 1, this.size);
    if (this.index % 15 === 0) this._compute();
  }

  _compute() {
    let sum = 0, worst = 0;
    const sorted = Array.from(this.samples.subarray(0, this.count)).sort((a, b) => b - a);
    for (let i = 0; i < this.count; i++) sum += this.samples[i];
    this.avgMs = sum / Math.max(1, this.count);
    this.fps = 1000 / this.avgMs;
    worst = sorted[Math.floor(this.count * 0.01)] || this.avgMs;
    this.low1 = 1000 / worst;
  }

  readRenderer(renderer) {
    this.drawCalls = renderer.info.render.calls;
    this.triangles = renderer.info.render.triangles;
    this.geometries = renderer.info.memory.geometries;
    this.textures = renderer.info.memory.textures;
  }
}

export class AdaptiveQuality {
  constructor(game) {
    this.game = game;
    this.scale = 1.0;           // adaptive multiplier applied to the render scale
    this.minScale = 0.55;
    this.timer = 0;
    this.cooldown = 4;          // wait for things to settle after boot
    this.level = 0;             // 0 = nothing reduced, 1 = shadows reduced, 2 = vegetation reduced
  }

  get target() { return this.game.settings.get('fpsCap') >= 60 ? 50 : 28; }

  update(dt) {
    const s = this.game.settings;
    if (s.get('quality') !== 'auto') { this.scale = 1; this.level = 0; return; }
    if (this.cooldown > 0) { this.cooldown -= dt; return; }
    const fps = this.game.perf.fps;
    this.timer += dt;
    if (this.timer < 2.5) return;
    this.timer = 0;
    const target = this.target;
    if (fps < target * 0.82) {
      if (this.scale > this.minScale + 0.01) {
        this.scale = Math.max(this.minScale, this.scale - 0.1);
        this.game.applyRenderScale();
      } else if (this.level < 2) {
        this.level++;
        this.game.applyQuality();
      }
      this.cooldown = 2;
    } else if (fps > target * 1.12 && this.game.perf.low1 > target * 0.8) {
      if (this.level > 0 && this.scale >= 0.95) {
        this.level--;
        this.game.applyQuality();
        this.cooldown = 6;
      } else if (this.scale < 1) {
        this.scale = Math.min(1, this.scale + 0.05);
        this.game.applyRenderScale();
        this.cooldown = 5;
      }
    }
  }
}
