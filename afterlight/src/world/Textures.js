// Procedural PBR texture generation.
// Every surface texture is painted at load time on canvases: albedo, a height field (turned into a
// normal map) and a roughness/metalness map (G = roughness, B = metalness, as three.js expects).
// Resolution follows the quality tier, so weak devices use a fraction of the texture memory.
import * as THREE from 'three';
import { RNG } from '../core/Random.js';

// ---------------------------------------------------------------------------------------------
// Tileable noise tables (computed once, sampled by every texture with wrap-around).
// ---------------------------------------------------------------------------------------------
const NOISE_N = 256;

function buildTileNoise(seed, baseOctave = 2, octaves = 5) {
  const rng = new RNG(seed);
  const out = new Float32Array(NOISE_N * NOISE_N);
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const p = 1 << (o + baseOctave);
    const grid = new Float32Array(p * p);
    for (let i = 0; i < grid.length; i++) grid[i] = rng.next();
    const amp = Math.pow(0.55, o);
    norm += amp;
    for (let y = 0; y < NOISE_N; y++) {
      const gy = (y / NOISE_N) * p, y0 = Math.floor(gy), fy = gy - y0;
      const sy = fy * fy * (3 - 2 * fy), y1 = (y0 + 1) % p;
      for (let x = 0; x < NOISE_N; x++) {
        const gx = (x / NOISE_N) * p, x0 = Math.floor(gx), fx = gx - x0;
        const sx = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % p;
        const a = grid[y0 * p + x0], b = grid[y0 * p + x1], c = grid[y1 * p + x0], d = grid[y1 * p + x1];
        out[y * NOISE_N + x] += ((a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy) * amp;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

let NOISE = null;
function noiseTables() {
  if (!NOISE) NOISE = { a: buildTileNoise(11, 2, 5), b: buildTileNoise(37, 1, 4), c: buildTileNoise(91, 4, 3) };
  return NOISE;
}

/** Sample tileable noise at normalized coords (u,v), wrapping; scale = how many repeats. */
function nz(table, u, v, scale = 1) {
  let x = (u * scale * NOISE_N) % NOISE_N; if (x < 0) x += NOISE_N;
  let y = (v * scale * NOISE_N) % NOISE_N; if (y < 0) y += NOISE_N;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
  const x1 = (x0 + 1) % NOISE_N, y1 = (y0 + 1) % NOISE_N;
  const a = table[y0 * NOISE_N + x0], b = table[y0 * NOISE_N + x1];
  const c = table[y1 * NOISE_N + x0], d = table[y1 * NOISE_N + x1];
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

// ---------------------------------------------------------------------------------------------
// Painter: draws into albedo, height and roughness/metal canvases simultaneously.
// ---------------------------------------------------------------------------------------------
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

const gray = (v) => { const g = Math.max(0, Math.min(255, Math.round(v * 255))); return `rgb(${g},${g},${g})`; };
const rm = (r, m) => `rgb(0,${Math.round(Math.max(0, Math.min(1, r)) * 255)},${Math.round(Math.max(0, Math.min(1, m)) * 255)})`;

class Painter {
  constructor(w, h, { color = '#808080', height = 0.5, rough = 0.85, metal = 0 } = {}) {
    this.w = w; this.h = h;
    this.A = makeCanvas(w, h); this.a = this.A.getContext('2d', { willReadFrequently: true });
    this.H = makeCanvas(w, h); this.hx = this.H.getContext('2d', { willReadFrequently: true });
    this.R = makeCanvas(w, h); this.r = this.R.getContext('2d', { willReadFrequently: true });
    this.a.fillStyle = color; this.a.fillRect(0, 0, w, h);
    this.hx.fillStyle = gray(height); this.hx.fillRect(0, 0, w, h);
    this.r.fillStyle = rm(rough, metal); this.r.fillRect(0, 0, w, h);
  }

  /** Apply the same path to all three layers. s = {c, h, r, m, alpha} (undefined keys skip that layer). */
  shape(pathFn, s) {
    const layers = [];
    if (s.c !== undefined) layers.push([this.a, s.c]);
    if (s.h !== undefined) layers.push([this.hx, gray(s.h)]);
    if (s.r !== undefined) layers.push([this.r, rm(s.r, s.m ?? 0)]);
    for (const [ctx, style] of layers) {
      ctx.save();
      ctx.globalAlpha = s.alpha ?? 1;
      ctx.beginPath();
      pathFn(ctx, this.w, this.h);
      if (s.stroke) { ctx.strokeStyle = style; ctx.lineWidth = s.stroke * this.w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(); }
      else { ctx.fillStyle = style; ctx.fill(); }
      ctx.restore();
    }
  }

  rect(x, y, w, h, s) { this.shape((c, W, H) => c.rect(x * W, y * H, w * W, h * H), s); }

  ellipse(x, y, rx, ry, s) { this.shape((c, W, H) => c.ellipse(x * W, y * H, Math.max(0.5, rx * W), Math.max(0.5, ry * H), 0, 0, Math.PI * 2), s); }

  poly(points, s) {
    this.shape((c, W, H) => {
      points.forEach(([x, y], i) => (i ? c.lineTo(x * W, y * H) : c.moveTo(x * W, y * H)));
      if (!s.stroke) c.closePath();
    }, s);
  }

  /** Draw a shape 9 times with wrap offsets so it tiles seamlessly. */
  wrapped(fn) {
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) fn(ox, oy);
  }

  /** Per-pixel post process over all layers. fn(u, v, px) mutates px = {r,g,b,h,rough,metal}. */
  pixels(fn) {
    const { w, h } = this;
    const A = this.a.getImageData(0, 0, w, h), Hd = this.hx.getImageData(0, 0, w, h), Rd = this.r.getImageData(0, 0, w, h);
    const a = A.data, hd = Hd.data, rd = Rd.data;
    const px = { r: 0, g: 0, b: 0, h: 0, rough: 0, metal: 0 };
    for (let y = 0; y < h; y++) {
      const v = y / h;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        px.r = a[i] / 255; px.g = a[i + 1] / 255; px.b = a[i + 2] / 255;
        px.h = hd[i] / 255; px.rough = rd[i + 1] / 255; px.metal = rd[i + 2] / 255;
        fn(x / w, v, px, x, y);
        a[i] = px.r * 255; a[i + 1] = px.g * 255; a[i + 2] = px.b * 255;
        const hh = px.h * 255; hd[i] = hd[i + 1] = hd[i + 2] = hh;
        rd[i + 1] = px.rough * 255; rd[i + 2] = px.metal * 255;
      }
    }
    this.a.putImageData(A, 0, 0); this.hx.putImageData(Hd, 0, 0); this.r.putImageData(Rd, 0, 0);
  }

  /** Build three.js textures. */
  finish(normalStrength = 2.0, opts = {}) {
    const { w, h } = this;
    const hd = this.hx.getImageData(0, 0, w, h).data;
    const N = makeCanvas(w, h), nctx = N.getContext('2d');
    const out = nctx.createImageData(w, h), o = out.data;
    const H = (x, y) => hd[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
    const s = normalStrength * (w / 256);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (H(x + 1, y) - H(x - 1, y)) * s;
        const dy = (H(x, y - 1) - H(x, y + 1)) * s;
        let nx = -dx, ny = -dy, nzv = 1;
        const l = Math.hypot(nx, ny, nzv);
        nx /= l; ny /= l; nzv /= l;
        const i = (y * w + x) * 4;
        o[i] = (nx * 0.5 + 0.5) * 255; o[i + 1] = (ny * 0.5 + 0.5) * 255; o[i + 2] = (nzv * 0.5 + 0.5) * 255; o[i + 3] = 255;
      }
    }
    nctx.putImageData(out, 0, 0);
    const map = tex(this.A, true, opts);
    const normalMap = tex(N, false, opts);
    const ormMap = tex(this.R, false, opts);
    return { map, normalMap, ormMap, canvas: this.A };
  }
}

let ANISO = 4;
function tex(canvas, srgb, { repeat = true, aniso = ANISO } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

// Colour helpers ----------------------------------------------------------------------------------
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function jitterColor(hex, rng, amt = 0.08) {
  const [r, g, b] = hexToRgb(hex);
  const k = 1 + (rng.next() - 0.5) * 2 * amt;
  const t = (rng.next() - 0.5) * amt * 0.5;
  const f = (v) => Math.round(Math.max(0, Math.min(1, v * k + t)) * 255);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

// ---------------------------------------------------------------------------------------------
// Shared surface details
// ---------------------------------------------------------------------------------------------
function drawCrack(p, rng, x, y, len, width, s) {
  const pts = [[x, y]];
  let ang = rng.range(0, Math.PI * 2);
  let cx = x, cy = y;
  const steps = Math.max(4, Math.floor(len * 60));
  for (let i = 0; i < steps; i++) {
    ang += rng.range(-0.6, 0.6);
    cx += Math.cos(ang) * len / steps;
    cy += Math.sin(ang) * len / steps;
    pts.push([cx, cy]);
    if (rng.chance(0.08)) drawCrack(p, rng, cx, cy, len * 0.35, width * 0.6, s);
  }
  p.poly(pts, { ...s, stroke: width });
}

function grime(p, { amount = 0.25, scale = 2, streaks = 0, tint = [0.22, 0.2, 0.17], ao = 0 } = {}) {
  const N = noiseTables();
  p.pixels((u, v, px) => {
    let g = nz(N.a, u, v, scale);
    g = Math.max(0, (g - 0.45) * 2.2) * amount;
    if (streaks) {
      const s = nz(N.c, u * 6, v * 0.3, 1);
      g += Math.max(0, s - 0.55) * streaks * (0.4 + v);
    }
    if (ao) g += Math.pow(v, 6) * ao;
    g = Math.min(0.85, g);
    px.r = px.r * (1 - g) + tint[0] * g;
    px.g = px.g * (1 - g) + tint[1] * g;
    px.b = px.b * (1 - g) + tint[2] * g;
    px.rough = Math.min(1, px.rough + g * 0.15);
  });
}

// ---------------------------------------------------------------------------------------------
// Ground surfaces
// ---------------------------------------------------------------------------------------------
function asphalt(S, rng) {
  const p = new Painter(S, S, { color: '#46464a', height: 0.5, rough: 0.88 });
  const N = noiseTables();
  // Repair patches
  for (let i = 0; i < 4; i++) {
    const x = rng.next(), y = rng.next(), w = rng.range(0.12, 0.3), h = rng.range(0.08, 0.25);
    p.wrapped((ox, oy) => p.rect(x + ox, y + oy, w, h, { c: rng.chance(0.5) ? '#3a3a3d' : '#505054', h: 0.52, r: 0.8, alpha: 0.85 }));
  }
  // Oil stains
  for (let i = 0; i < 6; i++) {
    const x = rng.next(), y = rng.next(), r = rng.range(0.02, 0.07);
    p.wrapped((ox, oy) => p.ellipse(x + ox, y + oy, r, r * rng.range(0.6, 1.2), { c: '#232325', r: 0.45, alpha: 0.5 }));
  }
  // Cracks
  for (let i = 0; i < 9; i++) {
    const x = rng.range(0.1, 0.9), y = rng.range(0.1, 0.9);
    drawCrack(p, rng, x, y, rng.range(0.15, 0.4), 0.004, { c: '#1d1d1f', h: 0.15, r: 0.95 });
  }
  // Alligator cracking zone
  for (let i = 0; i < 26; i++) {
    const x = rng.range(0.55, 0.85), y = rng.range(0.15, 0.45);
    drawCrack(p, rng, x, y, 0.06, 0.0025, { c: '#222224', h: 0.2 });
  }
  p.pixels((u, v, px) => {
    const big = nz(N.a, u, v, 1), grain = nz(N.c, u, v, 8), fine = Math.random();
    const k = 0.82 + big * 0.3 + (grain - 0.5) * 0.25 + (fine - 0.5) * 0.12;
    px.r *= k; px.g *= k; px.b *= k * 1.01;
    // Pale aggregate stones
    if (fine > 0.985) { px.r = px.g = px.b = 0.42 + fine * 0.1; px.h = 0.62; }
    px.h = px.h * 0.85 + grain * 0.15;
    px.rough = Math.min(1, px.rough * (0.9 + big * 0.2));
  });
  return p.finish(1.6);
}

function sidewalk(S, rng) {
  const p = new Painter(S, S, { color: '#8e8c86', height: 0.55, rough: 0.9 });
  const N = noiseTables();
  // 2x2 slabs per tile, with slight colour difference each
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    p.rect(i / 2 + 0.004, j / 2 + 0.004, 0.492, 0.492, { c: jitterColor('#8e8c86', rng, 0.06), h: 0.56 + rng.range(-0.03, 0.03) });
  }
  // Joints with moss
  for (let i = 0; i <= 2; i++) {
    p.rect(i / 2 - 0.006, 0, 0.012, 1, { c: '#3e4a2c', h: 0.3, r: 0.95 });
    p.rect(0, i / 2 - 0.006, 1, 0.012, { c: '#3e4a2c', h: 0.3, r: 0.95 });
  }
  for (let i = 0; i < 5; i++) drawCrack(p, rng, rng.range(0.1, 0.9), rng.range(0.1, 0.9), rng.range(0.1, 0.3), 0.003, { c: '#4a4844', h: 0.3 });
  for (let i = 0; i < 7; i++) {
    const x = rng.next(), y = rng.next();
    p.wrapped((ox, oy) => p.ellipse(x + ox, y + oy, rng.range(0.03, 0.1), rng.range(0.03, 0.08), { c: '#5d5a52', alpha: 0.35 }));
  }
  p.pixels((u, v, px) => {
    const n = nz(N.a, u, v, 2), g = nz(N.c, u, v, 6);
    const k = 0.85 + n * 0.25 + (g - 0.5) * 0.12;
    px.r *= k; px.g *= k; px.b *= k;
    const moss = Math.max(0, nz(N.b, u, v, 1) - 0.62) * 2.5;
    px.r = px.r * (1 - moss) + 0.27 * moss; px.g = px.g * (1 - moss) + 0.33 * moss; px.b = px.b * (1 - moss) + 0.18 * moss;
    px.h = px.h * 0.9 + g * 0.1;
  });
  return p.finish(1.4);
}

function concrete(S, rng) {
  const p = new Painter(S, S, { color: '#9a978f', height: 0.5, rough: 0.92 });
  for (let i = 0; i < 4; i++) drawCrack(p, rng, rng.range(0.1, 0.9), rng.range(0.1, 0.9), rng.range(0.1, 0.25), 0.003, { c: '#55534d', h: 0.3 });
  const N = noiseTables();
  p.pixels((u, v, px) => {
    const n = nz(N.a, u, v, 2), g = nz(N.c, u, v, 6), f = Math.random();
    const k = 0.82 + n * 0.3 + (g - 0.5) * 0.1 + (f - 0.5) * 0.06;
    px.r *= k; px.g *= k; px.b *= k;
    if (f > 0.993) px.h = 0.35; else px.h = 0.5 + (g - 0.5) * 0.2;
  });
  grime(p, { amount: 0.35, scale: 1, streaks: 0.6 });
  return p.finish(1.2);
}

function grassGround(S, rng) {
  const p = new Painter(S, S, { color: '#4b5a2c', height: 0.5, rough: 0.95 });
  const N = noiseTables();
  for (let i = 0; i < 1400; i++) {
    const x = rng.next(), y = rng.next();
    const c = rng.pick(['#5b6b30', '#3f4d22', '#6b7436', '#7a6e3c', '#52622a']);
    p.ellipse(x, y, rng.range(0.002, 0.006), rng.range(0.006, 0.018), { c, h: 0.6, alpha: 0.8 });
  }
  p.pixels((u, v, px) => {
    const n = nz(N.a, u, v, 1), d = nz(N.b, u, v, 2), g = nz(N.c, u, v, 8);
    const dirt = Math.max(0, Math.min(1, (d - 0.55) * 4));
    px.r = px.r * (1 - dirt) + 0.36 * dirt; px.g = px.g * (1 - dirt) + 0.3 * dirt; px.b = px.b * (1 - dirt) + 0.21 * dirt;
    const k = 0.75 + n * 0.45 + (g - 0.5) * 0.2;
    px.r *= k; px.g *= k; px.b *= k;
    px.h = 0.4 + g * 0.3 + (1 - dirt) * 0.1;
  });
  return p.finish(2.2);
}

function dirt(S, rng) {
  const p = new Painter(S, S, { color: '#5e5242', height: 0.45, rough: 0.95 });
  for (let i = 0; i < 260; i++) {
    const x = rng.next(), y = rng.next(), r = rng.range(0.004, 0.018);
    const c = rng.pick(['#7b7264', '#6c6458', '#8a8273', '#4d453a']);
    p.wrapped((ox, oy) => p.ellipse(x + ox, y + oy, r, r * rng.range(0.6, 1), { c, h: 0.7 + rng.next() * 0.2, r: 0.85 }));
  }
  const N = noiseTables();
  p.pixels((u, v, px) => {
    const n = nz(N.a, u, v, 2), g = nz(N.c, u, v, 8);
    const k = 0.78 + n * 0.4;
    px.r *= k; px.g *= k; px.b *= k;
    px.h = px.h * 0.8 + g * 0.2;
  });
  return p.finish(2.5);
}

function roof(S, rng) {
  const p = new Painter(S, S, { color: '#4d4c49', height: 0.5, rough: 0.95 });
  const N = noiseTables();
  for (let i = 0; i < 5; i++) {
    const x = rng.next(), y = rng.next();
    p.wrapped((ox, oy) => p.ellipse(x + ox, y + oy, rng.range(0.05, 0.15), rng.range(0.05, 0.12), { c: '#3a3936', r: 0.7, alpha: 0.6 }));
  }
  p.pixels((u, v, px) => {
    const n = nz(N.a, u, v, 2), g = Math.random();
    const k = 0.8 + n * 0.35 + (g - 0.5) * 0.18;
    px.r *= k; px.g *= k; px.b *= k;
    px.h = 0.45 + g * 0.2;
    const moss = Math.max(0, nz(N.b, u, v, 1) - 0.6) * 2;
    px.g += moss * 0.06;
  });
  return p.finish(1.5);
}

// ---------------------------------------------------------------------------------------------
// Facades: one texture = a 4 x 4 bay of windows (12 m wide, 14 m tall).
// ---------------------------------------------------------------------------------------------
export const FACADE_TILE = { w: 12, h: 14, cols: 4, rows: 4 };

function glassPane(p, rng, x, y, w, h, { tint = '#2f3d48', reflect = 0.22 } = {}) {
  const state = rng.next();
  if (state < 0.1) {
    // Broken: dark interior with shards
    p.rect(x, y, w, h, { c: '#0c0d0e', h: 0.2, r: 0.95, m: 0 });
    for (let k = 0; k < 3; k++) {
      const sx = x + rng.next() * w, sy = y;
      p.poly([[sx, sy], [sx + w * 0.15, sy], [sx + w * 0.07, sy + h * rng.range(0.1, 0.4)]], { c: '#3c4a54', h: 0.3, r: 0.1, m: 0.6 });
    }
    return 'broken';
  }
  if (state < 0.2) {
    // Boarded up
    p.rect(x, y, w, h, { c: '#1a1a1a', h: 0.25 });
    const boards = 3 + Math.floor(rng.next() * 2);
    for (let k = 0; k < boards; k++) {
      const by = y + (k + 0.15) * h / boards;
      p.poly([[x - w * 0.05, by], [x + w * 1.05, by + rng.range(-0.02, 0.02) * h], [x + w * 1.05, by + h / boards * 0.75], [x - w * 0.05, by + h / boards * 0.7]],
        { c: jitterColor('#6b5641', rng, 0.15), h: 0.7, r: 0.85, m: 0 });
    }
    return 'boarded';
  }
  const grad = (ctx) => {
    const g = ctx.createLinearGradient(x * p.w, y * p.h, (x + w) * p.w, (y + h) * p.h);
    g.addColorStop(0, tint); g.addColorStop(0.55, jitterColor(tint, rng, 0.3)); g.addColorStop(1, '#161c22');
    return g;
  };
  p.a.fillStyle = grad(p.a); p.a.fillRect(x * p.w, y * p.h, w * p.w, h * p.h);
  p.rect(x, y, w, h, { h: 0.3, r: 0.08, m: 0.65 });
  // Sky streak reflection
  p.poly([[x + w * 0.1, y + h], [x + w * 0.45, y], [x + w * 0.6, y], [x + w * 0.25, y + h]], { c: '#9fb3c2', alpha: reflect * rng.range(0.3, 1) });
  if (state > 0.82) {
    // Curtains / blinds inside
    const c = rng.pick(['#6d5b4a', '#8a7f6a', '#5b4b45', '#7c6d5c', '#4d5a5e']);
    p.rect(x, y, w * rng.range(0.3, 0.5), h, { c, r: 0.8, m: 0, alpha: 0.85 });
  }
  // Grime on glass
  p.rect(x, y + h * 0.75, w, h * 0.25, { c: '#3a352e', alpha: 0.25, r: 0.4 });
  return 'glass';
}

function facadeBrick(S, rng) {
  const p = new Painter(S, S, { color: '#7a4a38', height: 0.55, rough: 0.9 });
  // Bricks
  const rows = 72, cols = 18;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * 0.5;
    for (let c = -1; c < cols + 1; c++) {
      const x = (c + off) / cols, y = r / rows;
      p.rect(x + 0.0012, y + 0.0018, 1 / cols - 0.0024, 1 / rows - 0.0036, { c: jitterColor(rng.pick(['#8a4f3a', '#7a4433', '#93593f', '#6e3d2e', '#80503d']), rng, 0.1), h: 0.62 });
    }
  }
  // Mortar recolour (behind)
  p.pixels((u, v, px) => { if (px.h < 0.6) { px.r = 0.52; px.g = 0.49; px.b = 0.45; px.h = 0.45; } });
  const cw = 1 / 4, rh = 1 / 4;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const x = i * cw + cw * 0.27, y = j * rh + rh * 0.24, w = cw * 0.46, h = rh * 0.52;
    p.rect(x - 0.012, y - 0.022, w + 0.024, 0.022, { c: '#a89c86', h: 0.75, r: 0.8 }); // lintel
    p.rect(x - 0.016, y + h, w + 0.032, 0.016, { c: '#b0a48e', h: 0.85, r: 0.8 }); // sill
    p.rect(x, y, w, h, { c: '#d8d2c4', h: 0.4, r: 0.6 }); // frame
    glassPane(p, rng, x + 0.006, y + 0.008, w - 0.012, h - 0.016, { tint: '#334049' });
    p.rect(x + w / 2 - 0.003, y, 0.006, h, { c: '#cfc8b9', h: 0.42 }); // mullion
  }
  grime(p, { amount: 0.3, scale: 1, streaks: 0.9 });
  return p.finish(2.0);
}

function facadeGlass(S, rng) {
  const p = new Painter(S, S, { color: '#3d454c', height: 0.5, rough: 0.5, metal: 0.6 });
  const cols = 8, rows = 4;
  for (let j = 0; j < rows; j++) {
    const y = j / rows;
    // Spandrel band
    p.rect(0, y + 0.75 / rows, 1, 0.25 / rows, { c: '#2a3036', h: 0.55, r: 0.35, m: 0.7 });
    for (let i = 0; i < cols; i++) {
      const x = i / cols;
      glassPane(p, rng, x + 0.004, y + 0.006, 1 / cols - 0.008, 0.74 / rows, { tint: rng.pick(['#2e4a5a', '#36505e', '#2b4250', '#3a5562']), reflect: 0.35 });
    }
  }
  // Mullions
  for (let i = 0; i <= cols; i++) p.rect(i / cols - 0.003, 0, 0.006, 1, { c: '#8d969c', h: 0.7, r: 0.35, m: 0.9 });
  for (let j = 0; j <= rows; j++) p.rect(0, j / rows - 0.004, 1, 0.008, { c: '#8d969c', h: 0.7, r: 0.35, m: 0.9 });
  grime(p, { amount: 0.18, scale: 1, streaks: 0.6, tint: [0.18, 0.18, 0.16] });
  return p.finish(1.2);
}

function facadeStone(S, rng) {
  const p = new Painter(S, S, { color: '#b49a74', height: 0.55, rough: 0.88 });
  const rows = 28, cols = 10;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * 0.5;
    for (let c = -1; c < cols + 1; c++) {
      p.rect((c + off) / cols + 0.001, r / rows + 0.0015, 1 / cols - 0.002, 1 / rows - 0.003, { c: jitterColor('#b39873', rng, 0.06), h: 0.6 });
    }
  }
  const cw = 1 / 4, rh = 1 / 4;
  for (let j = 0; j < 4; j++) {
    p.rect(0, j * rh + rh - 0.03, 1, 0.022, { c: '#c9b38e', h: 0.9, r: 0.8 }); // cornice band
    p.rect(0, j * rh + rh - 0.008, 1, 0.008, { c: '#6d5f4c', h: 0.3 });
  }
  for (let i = 0; i < 4; i++) {
    p.rect(i * cw - 0.012, 0, 0.024, 1, { c: '#c2aa84', h: 0.78 }); // pilasters
    for (let j = 0; j < 4; j++) {
      const x = i * cw + cw * 0.3, y = j * rh + rh * 0.24, w = cw * 0.4, h = rh * 0.5;
      // Arched window
      p.shape((c, W, H) => { c.rect(x * W, (y + w * 0.5) * H, w * W, (h - w * 0.5) * H); c.ellipse((x + w / 2) * W, (y + w * 0.5) * H, w / 2 * W, w * 0.5 * H, 0, Math.PI, 0); }, { c: '#e0d6c0', h: 0.4, r: 0.6 });
      p.shape((c, W, H) => { c.ellipse((x + w / 2) * W, (y + w * 0.5) * H, (w / 2 + 0.012) * W, (w * 0.5 + 0.012) * H, 0, Math.PI, 0); }, { c: '#cdb791', h: 0.8, alpha: 0.6 });
      glassPane(p, rng, x + 0.007, y + w * 0.5, w - 0.014, h - w * 0.5 - 0.008, { tint: '#2f3a40' });
      p.rect(x - 0.01, y + h, w + 0.02, 0.014, { c: '#d6c3a0', h: 0.9 });
    }
  }
  grime(p, { amount: 0.35, scale: 1, streaks: 1.1, tint: [0.25, 0.22, 0.18] });
  return p.finish(1.8);
}

function facadeConcrete(S, rng) {
  const p = new Painter(S, S, { color: '#8f8c85', height: 0.55, rough: 0.9 });
  const rh = 1 / 4;
  for (let j = 0; j < 4; j++) {
    const y = j * rh;
    p.rect(0, y + rh * 0.3, 1, rh * 0.42, { c: '#5b6166', h: 0.35, r: 0.5 });
    for (let i = 0; i < 6; i++) glassPane(p, rng, i / 6 + 0.006, y + rh * 0.32, 1 / 6 - 0.012, rh * 0.38, { tint: '#34434c' });
    for (let i = 0; i <= 6; i++) p.rect(i / 6 - 0.003, y + rh * 0.3, 0.006, rh * 0.42, { c: '#6f7478', h: 0.5, r: 0.4, m: 0.6 });
    p.rect(0, y + rh - 0.004, 1, 0.004, { c: '#6c6962', h: 0.3 });
  }
  for (let i = 0; i <= 3; i++) p.rect(i / 3 - 0.002, 0, 0.004, 1, { c: '#6c6962', h: 0.35 });
  grime(p, { amount: 0.4, scale: 1, streaks: 1.4 });
  return p.finish(1.4);
}

function facadePlaster(S, rng) {
  const p = new Painter(S, S, { color: '#d9d3c7', height: 0.52, rough: 0.92 });
  const N = noiseTables();
  // Exposed brick where plaster fell off
  for (let k = 0; k < 4; k++) {
    const x = rng.next(), y = rng.next(), r = rng.range(0.025, 0.06);
    const n = 11, pts = [], lip = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, rr = r * rng.range(0.55, 1.25);
      pts.push([Math.cos(a) * rr * 1.5, Math.sin(a) * rr]);
      lip.push([Math.cos(a) * (rr * 1.5 + 0.004), Math.sin(a) * (rr + 0.004)]);
    }
    p.wrapped((ox, oy) => {
      p.poly(lip.map(([a, b]) => [x + ox + a, y + oy + b]), { c: '#b5ab9b', h: 0.62 });
      p.poly(pts.map(([a, b]) => [x + ox + a, y + oy + b]), { c: '#7d5444', h: 0.32 });
      // brick courses inside the patch
      for (let j = -3; j <= 3; j++) p.rect(x + ox - r * 1.1, y + oy + j * r * 0.28, r * 2.2, 0.0025, { c: '#9b8f80', h: 0.3 });
    });
  }
  const cw = 1 / 4, rh = 1 / 4;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const x = i * cw + cw * 0.3, y = j * rh + rh * 0.24, w = cw * 0.4, h = rh * 0.5;
    p.rect(x - 0.01, y - 0.01, w + 0.02, h + 0.02, { c: '#efe9dc', h: 0.6 });
    const st = glassPane(p, rng, x, y, w, h, { tint: '#3a464c' });
    if (st === 'glass' && rng.chance(0.45)) {
      // Wooden shutters
      const sc = rng.pick(['#4e6a5a', '#6b4b3a', '#5b6f7c', '#7d7154']);
      const closed = rng.chance(0.4);
      const sw = closed ? w / 2 : w * 0.45;
      p.rect(closed ? x : x - sw - 0.004, y, sw, h, { c: sc, h: 0.7, r: 0.8 });
      p.rect(closed ? x + w / 2 : x + w + 0.004, y, sw, h, { c: sc, h: 0.7, r: 0.8 });
    }
    p.rect(x - 0.014, y + h, w + 0.028, 0.012, { c: '#c4bdb0', h: 0.85 });
  }
  p.pixels((u, v, px) => {
    const n = nz(N.a, u, v, 2);
    const k = 0.88 + n * 0.2;
    px.r *= k; px.g *= k; px.b *= k;
  });
  grime(p, { amount: 0.4, scale: 1, streaks: 1.3, tint: [0.3, 0.27, 0.22] });
  return p.finish(1.4);
}

function facadeMetal(S, rng) {
  const p = new Painter(S, S, { color: '#9aa0a0', height: 0.5, rough: 0.6, metal: 0.55 });
  const N = noiseTables();
  // Clerestory windows near the top of the bay
  for (let i = 0; i < 8; i++) glassPane(p, rng, i / 8 + 0.01, 0.06, 1 / 8 - 0.02, 0.06, { tint: '#3b4850' });
  p.pixels((u, v, px) => {
    const ridge = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 48);
    if (v > 0.13) px.h = 0.35 + ridge * 0.4;
    const rust = Math.max(0, nz(N.a, u * 0.5, v, 2) - 0.5) * 2 + Math.max(0, nz(N.c, u * 8, v * 0.2, 1) - 0.6) * (0.5 + v);
    const r = Math.min(1, rust * 1.2);
    px.r = px.r * (1 - r) + 0.45 * r; px.g = px.g * (1 - r) + 0.26 * r; px.b = px.b * (1 - r) + 0.14 * r;
    px.rough = Math.min(1, px.rough + r * 0.35); px.metal = px.metal * (1 - r);
  });
  return p.finish(1.2);
}

function storefront(S, rng) {
  // 12 m wide x 4 m tall, 3 shop units across.
  const p = new Painter(S, S / 2, { color: '#3a3836', height: 0.5, rough: 0.8 });
  for (let k = 0; k < 3; k++) {
    const x0 = k / 3;
    p.rect(x0, 0, 1 / 3, 0.2, { c: jitterColor(rng.pick(['#2c3a40', '#40302a', '#2a2f26', '#3d3d3d']), rng, 0.2), h: 0.6, r: 0.6, m: 0.3 }); // sign band
    p.rect(x0 + 0.004, 0.2, 1 / 3 - 0.008, 0.68, { c: '#6e7275', h: 0.55, r: 0.4, m: 0.8 }); // frames
    const shutter = rng.chance(0.4);
    const panes = 3;
    for (let i = 0; i < panes; i++) {
      const px = x0 + 0.01 + i * (1 / 3 - 0.02) / panes;
      glassPane(p, rng, px + 0.004, 0.23, (1 / 3 - 0.02) / panes - 0.008, 0.6, { tint: '#28333a', reflect: 0.3 });
    }
    if (shutter) {
      const h = rng.range(0.3, 0.66);
      p.rect(x0 + 0.006, 0.2, 1 / 3 - 0.012, h, { c: '#7d8082', h: 0.5, r: 0.55, m: 0.7 });
      for (let y = 0.2; y < 0.2 + h; y += 0.02) p.rect(x0 + 0.006, y, 1 / 3 - 0.012, 0.004, { c: '#5f6264', h: 0.35 });
      // Graffiti
      for (let g = 0; g < 3; g++) {
        const col = rng.pick(['#c23b3b', '#e0c341', '#3aa6d9', '#ececec', '#8b4bd1', '#3bbf6a']);
        const pts = [];
        let gx = x0 + rng.range(0.03, 0.2), gy = 0.2 + rng.range(0.08, h - 0.05);
        for (let s = 0; s < 8; s++) { pts.push([gx, gy]); gx += rng.range(0.005, 0.02); gy += rng.range(-0.05, 0.05); }
        p.poly(pts, { c: col, stroke: 0.004, alpha: 0.85 });
      }
    }
    p.rect(x0, 0.88, 1 / 3, 0.12, { c: '#4a4846', h: 0.6, r: 0.9 }); // kick plate
  }
  grime(p, { amount: 0.35, scale: 1, streaks: 0.5, ao: 0.6 });
  return p.finish(1.3);
}

// ---------------------------------------------------------------------------------------------
// Interiors, props and materials
// ---------------------------------------------------------------------------------------------
function interiorWall(S, rng) {
  const p = new Painter(S, S, { color: '#b9b2a1', height: 0.5, rough: 0.9 });
  const N = noiseTables();
  // Lower wainscot
  p.rect(0, 0.62, 1, 0.38, { c: '#7f8c7c', h: 0.5 });
  p.rect(0, 0.61, 1, 0.012, { c: '#5c5a50', h: 0.7 });
  // Peeling patches and water stains
  for (let i = 0; i < 6; i++) {
    const x = rng.next(), y = rng.next() * 0.6;
    p.wrapped((ox, oy) => p.ellipse(x + ox, y + oy, rng.range(0.03, 0.09), rng.range(0.02, 0.06), { c: '#8e877a', h: 0.42 }));
  }
  p.pixels((u, v, px) => {
    const n = nz(N.a, u, v, 2), s = nz(N.c, u * 4, v * 0.3, 1);
    const k = 0.8 + n * 0.3 - Math.max(0, s - 0.6) * 0.8;
    px.r *= k; px.g *= k * 0.99; px.b *= k * 0.96;
  });
  grime(p, { amount: 0.3, scale: 1, ao: 0.5 });
  return p.finish(1.0);
}

function floorTile(S, rng) {
  const p = new Painter(S, S, { color: '#9c978c', height: 0.5, rough: 0.55 });
  const n = 8;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const c = (i + j) % 2 ? '#a8a294' : '#7d796f';
    p.rect(i / n + 0.002, j / n + 0.002, 1 / n - 0.004, 1 / n - 0.004, { c: jitterColor(c, rng, 0.05), h: 0.55, r: rng.range(0.4, 0.7) });
    if (rng.chance(0.08)) drawCrack(p, rng, (i + 0.5) / n, (j + 0.5) / n, 0.08, 0.002, { c: '#3d3a35', h: 0.3 });
  }
  grime(p, { amount: 0.45, scale: 1, tint: [0.25, 0.22, 0.18] });
  return p.finish(0.8);
}

function wood(S, rng) {
  const p = new Painter(S, S, { color: '#7a5c40', height: 0.5, rough: 0.8 });
  const planks = 6;
  for (let i = 0; i < planks; i++) {
    p.rect(i / planks + 0.003, 0, 1 / planks - 0.006, 1, { c: jitterColor('#7a5c40', rng, 0.15), h: 0.55 });
  }
  const N = noiseTables();
  p.pixels((u, v, px) => {
    const grain = Math.sin((u * 60 + nz(N.a, u, v, 1) * 8) * Math.PI) * 0.5 + 0.5;
    const k = 0.85 + grain * 0.15;
    px.r *= k; px.g *= k; px.b *= k;
    px.h = px.h * 0.9 + grain * 0.05;
  });
  grime(p, { amount: 0.35, scale: 1 });
  return p.finish(1.0);
}

function paintedMetal(S, rng) {
  const p = new Painter(S, S, { color: '#cfcfcf', height: 0.5, rough: 0.55, metal: 0.4 });
  for (let i = 0; i < 40; i++) {
    const x = rng.next(), y = rng.next();
    p.poly([[x, y], [x + rng.range(-0.08, 0.08), y + rng.range(-0.02, 0.02)]], { c: '#8a8a8a', h: 0.4, stroke: 0.002, alpha: 0.6 });
  }
  const N = noiseTables();
  p.pixels((u, v, px) => {
    const rust = Math.max(0, nz(N.a, u, v, 2) - 0.58) * 3 + Math.max(0, nz(N.c, u * 3, v * 0.3, 1) - 0.65) * v * 2;
    const r = Math.min(1, rust);
    px.r = px.r * (1 - r) + 0.42 * r; px.g = px.g * (1 - r) + 0.24 * r; px.b = px.b * (1 - r) + 0.13 * r;
    px.rough = Math.min(1, px.rough + r * 0.4); px.metal *= 1 - r * 0.8;
    px.h = 0.5 + r * 0.1;
  });
  return p.finish(1.0);
}

function rust(S, rng) {
  const p = new Painter(S, S, { color: '#ffffff', height: 0.5, rough: 0.55, metal: 0.2 });
  const N = noiseTables();
  p.pixels((u, v, px) => {
    const n = nz(N.a, u, v, 2), c = nz(N.c, u, v, 3);
    const rr = Math.max(0, Math.min(1, (n - 0.52) * 3.5 + (c - 0.5)));
    // Base stays white (tinted by instance colour); rusty areas become orange-brown.
    px.r = 1 - rr * 0.45; px.g = 1 - rr * 0.68; px.b = 1 - rr * 0.82;
    const dirt = Math.max(0, nz(N.b, u, v, 2) - 0.5) * 0.8;
    px.r *= 1 - dirt; px.g *= 1 - dirt; px.b *= 1 - dirt;
    px.rough = 0.45 + rr * 0.5 + dirt * 0.2;
    px.metal = 0.25 * (1 - rr);
    px.h = 0.5 + rr * 0.12 + c * 0.05;
  });
  return p.finish(1.2);
}

function bark(S, rng) {
  const p = new Painter(S, S, { color: '#4a3c2e', height: 0.5, rough: 0.95 });
  const N = noiseTables();
  p.pixels((u, v, px) => {
    const s = nz(N.c, u * 4, v * 0.25, 1);
    const ridge = Math.pow(Math.abs(Math.sin((u * 14 + s * 3) * Math.PI)), 0.5);
    const k = 0.6 + ridge * 0.5;
    px.r *= k; px.g *= k; px.b *= k;
    px.h = ridge;
  });
  return p.finish(3.0);
}

function leaves(S, rng) {
  const p = new Painter(S, S, { color: '#3c5426', height: 0.4, rough: 0.85 });
  for (let i = 0; i < 900; i++) {
    const x = rng.next(), y = rng.next(), r = rng.range(0.008, 0.022);
    const c = rng.pick(['#4f6d2e', '#3a5222', '#5e7d36', '#2f461c', '#6c8a3c', '#455f28']);
    p.wrapped((ox, oy) => p.ellipse(x + ox, y + oy, r, r * 0.6, { c, h: 0.5 + rng.next() * 0.5, r: 0.7 }));
  }
  return p.finish(2.5);
}

// Leaf-cluster card with transparent background (broadleaf canopies and bushes).
function foliage(S, rng) {
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  // twigs
  ctx.strokeStyle = '#3d3326'; ctx.lineWidth = Math.max(1, S / 180);
  for (let k = 0; k < 7; k++) {
    const a = rng.range(0, Math.PI * 2);
    ctx.beginPath(); ctx.moveTo(S / 2, S / 2);
    ctx.lineTo(S / 2 + Math.cos(a) * S * 0.38, S / 2 + Math.sin(a) * S * 0.38); ctx.stroke();
  }
  const cols = ['#4a6a2a', '#3b5a22', '#5a7c32', '#2f4a1c', '#68893a', '#43622a', '#7a9442'];
  for (let i = 0; i < 520; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = Math.pow(rng.next(), 0.6) * 0.44;
    const x = 0.5 + Math.cos(a) * d, y = 0.5 + Math.sin(a) * d;
    const r = rng.range(0.018, 0.034) * S;
    const shade = 1 - d * 0.6;
    ctx.save();
    ctx.translate(x * S, y * S);
    ctx.rotate(a + rng.range(-0.6, 0.6));
    ctx.fillStyle = rng.pick(cols);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.5, r * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    // midrib highlight
    ctx.strokeStyle = `rgba(200,220,150,${0.18 * shade})`; ctx.lineWidth = Math.max(0.5, r * 0.12);
    ctx.beginPath(); ctx.moveTo(-r * 1.3, 0); ctx.lineTo(r * 1.3, 0); ctx.stroke();
    ctx.restore();
  }
  return { map: tex(c, true, { repeat: false }) };
}

// Fir branch card: stem with dense needles, for pine trees.
function needles(S, rng) {
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  const cols = ['#24391c', '#2d4522', '#1d3016', '#34502a', '#3d5a2c'];
  // main stem from bottom-centre (attachment) to top
  for (let b = 0; b < 3; b++) {
    const x0 = S * (0.5 + (b - 1) * 0.18), len = S * (b === 1 ? 0.95 : 0.7);
    ctx.strokeStyle = '#3a2e22'; ctx.lineWidth = Math.max(1, S / 120);
    ctx.beginPath(); ctx.moveTo(S * 0.5, S); ctx.lineTo(x0, S - len); ctx.stroke();
    for (let i = 0; i < 260; i++) {
      const t = rng.next();
      const px = S * 0.5 + (x0 - S * 0.5) * t, py = S - len * t;
      const w = (1 - t * 0.7) * S * 0.16;
      const side = rng.next() < 0.5 ? -1 : 1;
      ctx.strokeStyle = rng.pick(cols);
      ctx.lineWidth = Math.max(1, S / 200);
      ctx.beginPath(); ctx.moveTo(px, py);
      ctx.lineTo(px + side * w * rng.range(0.4, 1), py - w * rng.range(0.2, 0.6)); ctx.stroke();
    }
  }
  return { map: tex(c, true, { repeat: false }) };
}

function ivy(S, rng) {
  // Transparent background, leaves thin out toward the top so panels end organically.
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) {
    const x = rng.next();
    const y = Math.pow(rng.next(), 0.65); // more leaves toward the bottom
    const edge = Math.min(x, 1 - x);
    if (rng.next() > 0.35 + y * 0.9 + edge * 1.2) continue;
    const r = rng.range(0.008, 0.02) * S;
    ctx.fillStyle = rng.pick(['#3f5f26', '#2e4a1b', '#527532', '#61843a', '#3a5520', '#2a3f18']);
    ctx.beginPath();
    ctx.ellipse(x * S, y * S, r, r * 0.75, rng.range(0, Math.PI), 0, Math.PI * 2);
    ctx.fill();
  }
  // Vines
  ctx.strokeStyle = '#3b3322'; ctx.lineWidth = Math.max(1, S / 300);
  for (let k = 0; k < 10; k++) {
    let x = rng.next() * S, y = S;
    ctx.beginPath(); ctx.moveTo(x, y);
    while (y > S * rng.range(0, 0.4)) { x += rng.range(-6, 6) * S / 256; y -= rng.range(4, 10) * S / 256; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  const t = tex(c, true);
  return { map: t };
}

function waterNormal(S) {
  const p = new Painter(S, S, { height: 0.5 });
  const N = noiseTables();
  p.pixels((u, v, px) => { px.h = nz(N.a, u, v, 2) * 0.6 + nz(N.c, u, v, 4) * 0.4; });
  return p.finish(3.0);
}

function softDot(S) {
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return tex(c, false, { repeat: false, aniso: 1 });
}

function lightPool(S) {
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.4, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return tex(c, true, { repeat: false, aniso: 1 });
}

function paint(S, rng) {
  // Worn road paint (alpha mask)
  const c = makeCanvas(S, S / 4), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S / 4);
  const N = noiseTables();
  for (let y = 0; y < S / 4; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    const wear = nz(N.a, x / S, y / (S / 4) * 0.25, 3) * 0.7 + Math.random() * 0.3;
    img.data[i] = 235; img.data[i + 1] = 232; img.data[i + 2] = 220;
    img.data[i + 3] = wear > 0.42 ? 220 : wear > 0.36 ? 90 : 0;
  }
  ctx.putImageData(img, 0, 0);
  return tex(c, true);
}

function droplets(S, rng) {
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  for (let i = 0; i < 520; i++) {
    const x = rng.next() * S, y = rng.next() * S, r = rng.range(0.6, 2.6) * S / 256;
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.5, 'rgba(190,205,220,0.35)'); g.addColorStop(1, 'rgba(120,130,140,0.05)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, r, r * rng.range(0.8, 1.3), 0, 0, Math.PI * 2); ctx.fill();
  }
  // A few trailing streaks
  ctx.strokeStyle = 'rgba(220,230,240,0.25)';
  for (let i = 0; i < 30; i++) {
    const x = rng.next() * S, y = rng.next() * S;
    ctx.lineWidth = rng.range(0.6, 1.5) * S / 256;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + rng.range(-3, 3), y + rng.range(10, 30) * S / 256); ctx.stroke();
  }
  return tex(c, false);
}

/** Large painted sign with a location name. */
export function makeSignTexture(text, { bg = '#1d2a2e', fg = '#e8e2cf', accent = '#c8553d', w = 512, h = 128, sub = '' } = {}) {
  const c = makeCanvas(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = accent; ctx.fillRect(0, h - 10, w, 10);
  ctx.fillStyle = fg;
  ctx.font = `700 ${Math.floor(h * (sub ? 0.42 : 0.52))}px "Arial Narrow", Arial, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text.toUpperCase(), w / 2, h * (sub ? 0.4 : 0.47), w * 0.92);
  if (sub) { ctx.font = `600 ${Math.floor(h * 0.18)}px Arial, sans-serif`; ctx.globalAlpha = 0.8; ctx.fillText(sub.toUpperCase(), w / 2, h * 0.75, w * 0.9); ctx.globalAlpha = 1; }
  // Weathering
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = Math.random();
    if (n > 0.97) { d[i] *= 0.6; d[i + 1] *= 0.6; d[i + 2] *= 0.6; }
    const y = Math.floor(i / 4 / w) / h;
    const fade = 0.75 + 0.25 * Math.sin(i * 0.00003) - y * 0.1;
    d[i] *= fade; d[i + 1] *= fade; d[i + 2] *= fade;
  }
  ctx.putImageData(img, 0, 0);
  const t = tex(c, true, { repeat: false, aniso: 4 });
  return t;
}

function streetSign(S) {
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  // 4 sign faces in quadrants: stop, warning, no-entry, parking
  const q = S / 2;
  const oct = (cx, cy, r) => { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } ctx.closePath(); };
  ctx.fillStyle = '#6b6b6b'; ctx.fillRect(0, 0, S, S);
  oct(q / 2, q / 2, q * 0.46); ctx.fillStyle = '#f0f0f0'; ctx.fill(); oct(q / 2, q / 2, q * 0.42); ctx.fillStyle = '#a3241e'; ctx.fill();
  ctx.fillStyle = '#f0f0f0'; ctx.font = `700 ${q * 0.24}px Arial`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('STOP', q / 2, q / 2);
  ctx.save(); ctx.translate(q * 1.5, q / 2); ctx.rotate(Math.PI / 4); ctx.fillStyle = '#1b1b1b'; ctx.fillRect(-q * 0.33, -q * 0.33, q * 0.66, q * 0.66); ctx.fillStyle = '#e8c232'; ctx.fillRect(-q * 0.3, -q * 0.3, q * 0.6, q * 0.6); ctx.restore();
  ctx.fillStyle = '#1b1b1b'; ctx.font = `700 ${q * 0.4}px Arial`; ctx.fillText('!', q * 1.5, q / 2);
  ctx.beginPath(); ctx.arc(q / 2, q * 1.5, q * 0.44, 0, Math.PI * 2); ctx.fillStyle = '#b5261f'; ctx.fill(); ctx.fillStyle = '#f0f0f0'; ctx.fillRect(q * 0.2, q * 1.44, q * 0.6, q * 0.12);
  ctx.fillStyle = '#1d4f9c'; ctx.fillRect(q * 1.08, q * 1.08, q * 0.84, q * 0.84); ctx.fillStyle = '#f0f0f0'; ctx.font = `700 ${q * 0.6}px Arial`; ctx.fillText('P', q * 1.5, q * 1.52);
  const img = ctx.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const k = 0.75 + Math.random() * 0.25; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
  ctx.putImageData(img, 0, 0);
  return tex(c, true, { repeat: false });
}

function note(S) {
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  ctx.fillStyle = '#e6dcc0'; ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = '#5a5240'; ctx.lineWidth = S / 128;
  for (let y = S * 0.15; y < S * 0.9; y += S / 12) { ctx.beginPath(); ctx.moveTo(S * 0.1, y); ctx.lineTo(S * (0.4 + Math.random() * 0.5), y); ctx.stroke(); }
  return tex(c, true, { repeat: false });
}

// ---------------------------------------------------------------------------------------------
export function generateTextures(size, anisotropy, onProgress = () => {}) {
  ANISO = anisotropy;
  const rng = new RNG(4242);
  const S = size, s2 = Math.max(128, size / 2);
  const jobs = [
    ['asphalt', () => asphalt(S, rng.fork('asphalt'))],
    ['sidewalk', () => sidewalk(s2, rng.fork('sidewalk'))],
    ['concrete', () => concrete(s2, rng.fork('concrete'))],
    ['grass', () => grassGround(s2, rng.fork('grass'))],
    ['dirt', () => dirt(s2, rng.fork('dirt'))],
    ['roof', () => roof(s2, rng.fork('roof'))],
    ['brick', () => facadeBrick(S, rng.fork('brick'))],
    ['glass', () => facadeGlass(S, rng.fork('glassf'))],
    ['stone', () => facadeStone(S, rng.fork('stone'))],
    ['panel', () => facadeConcrete(S, rng.fork('panel'))],
    ['plaster', () => facadePlaster(S, rng.fork('plaster'))],
    ['metalclad', () => facadeMetal(s2, rng.fork('metalclad'))],
    ['storefront', () => storefront(S, rng.fork('store'))],
    ['interiorWall', () => interiorWall(s2, rng.fork('iwall'))],
    ['floorTile', () => floorTile(s2, rng.fork('floor'))],
    ['wood', () => wood(s2, rng.fork('wood'))],
    ['paintedMetal', () => paintedMetal(s2, rng.fork('pmetal'))],
    ['rust', () => rust(s2, rng.fork('rust'))],
    ['bark', () => bark(Math.max(128, s2 / 2), rng.fork('bark'))],
    ['leaves', () => leaves(s2, rng.fork('leaves'))],
    ['ivy', () => ivy(s2, rng.fork('ivy'))],
    ['foliage', () => foliage(s2, rng.fork('foliage'))],
    ['needles', () => needles(Math.max(128, s2 / 2), rng.fork('needles'))],
    ['water', () => waterNormal(s2)],
    ['dot', () => ({ map: softDot(64) })],
    ['pool', () => ({ map: lightPool(128) })],
    ['paint', () => ({ map: paint(s2, rng.fork('paint')) })],
    ['droplets', () => ({ map: droplets(s2, rng.fork('drops')) })],
    ['signs', () => ({ map: streetSign(256) })],
    ['note', () => ({ map: note(128) })]
  ];
  const out = {};
  return { jobs, out };
}

export async function generateTexturesAsync(size, anisotropy, onProgress = () => {}) {
  const { jobs, out } = generateTextures(size, anisotropy);
  noiseTables();
  let i = 0;
  for (const [name, fn] of jobs) {
    out[name] = fn();
    i++;
    onProgress(i / jobs.length, name);
    // Yield so the loading screen can repaint.
    if (i % 3 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  return out;
}
