// Renders the city plan once into an offscreen canvas (terrain, river, blocks, roads, buildings,
// barricades, bridge, route north) plus a soft fog-of-war layer from the discovery grid.
// The minimap and the full-screen map both draw from these canvases.
import { CITY, roadCenter } from '../world/CityGenerator.js';
import { MAP_BOUNDS, FOG_N } from '../gameplay/Discovery.js';
import { iconImage } from './icons.js';

const SIZE = 1536;
const W = MAP_BOUNDS.max - MAP_BOUNDS.min;
export const MAP_SCALE = SIZE / W; // px per metre

export class MapRenderer {
  constructor(game) {
    this.game = game;
    this.base = document.createElement('canvas');
    this.base.width = this.base.height = SIZE;
    this.fog = document.createElement('canvas');
    this.fog.width = this.fog.height = FOG_N;
    this.fogVersion = -1;
    this.drawn = false;
  }

  /** World -> base canvas pixel. */
  px(x) { return (x - MAP_BOUNDS.min) * MAP_SCALE; }

  drawBase() {
    const city = this.game.world.city;
    const ctx = this.base.getContext('2d');
    const s = MAP_SCALE, P = (v) => this.px(v);
    // Land
    ctx.fillStyle = '#1a1f1b';
    ctx.fillRect(0, 0, SIZE, SIZE);
    // Subtle terrain noise
    for (let i = 0; i < 2200; i++) {
      const x = Math.random() * SIZE, y = Math.random() * SIZE, r = 2 + Math.random() * 9;
      ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '40,52,38' : '20,24,20'},0.35)`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // River
    const rz0 = P(CITY.riverFar), rz1 = P(CITY.riverNear);
    const grad = ctx.createLinearGradient(0, rz0, 0, rz1);
    grad.addColorStop(0, '#16303a'); grad.addColorStop(0.5, '#1b3946'); grad.addColorStop(1, '#16303a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, rz0, SIZE, rz1 - rz0);
    ctx.strokeStyle = 'rgba(134,188,216,0.25)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, rz0); ctx.lineTo(SIZE, rz0); ctx.moveTo(0, rz1); ctx.lineTo(SIZE, rz1); ctx.stroke();
    // City footprint = road colour; blocks drawn over it
    const h = CITY.half;
    ctx.fillStyle = '#3c4144';
    ctx.fillRect(P(-h), P(-h), 2 * h * s, 2 * h * s);
    for (const b of city.blocks) {
      const x0 = P(b.x0), z0 = P(b.z0), w = (b.x1 - b.x0) * s, d = (b.z1 - b.z0) * s;
      ctx.fillStyle = '#5a5f5e'; // sidewalk ring
      ctx.fillRect(x0, z0, w, d);
      const inset = CITY.sidewalk * s;
      ctx.fillStyle = b.type === 'park' ? '#25382a' : b.type === 'parking' ? '#2e3233' : b.type === 'plaza' ? '#3a3a36' : '#262a2b';
      ctx.fillRect(x0 + inset, z0 + inset, w - inset * 2, d - inset * 2);
    }
    // Lane markings on avenues
    ctx.strokeStyle = 'rgba(232,200,120,0.18)'; ctx.lineWidth = 1; ctx.setLineDash([4, 5]);
    ctx.beginPath();
    for (let i = 0; i <= CITY.blocks; i++) {
      const c = P(roadCenter(i));
      ctx.moveTo(c, P(-h)); ctx.lineTo(c, P(h));
      ctx.moveTo(P(-h), c); ctx.lineTo(P(h), c);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    // Buildings
    for (const b of city.buildings) {
      const x0 = P(b.x0), z0 = P(b.z0), w = b.w * s, d = b.d * s;
      const tall = Math.min(1, (b.height || 10) / 80);
      const l = Math.round(58 + tall * 30);
      ctx.fillStyle = `rgb(${l},${l + 3},${l + 5})`;
      ctx.fillRect(x0, z0, w, d);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 0.5, z0 + 0.5, w - 1, d - 1);
    }
    // Blocked road segments (barricades / wreck piles)
    ctx.strokeStyle = '#a5483c'; ctx.lineWidth = 3;
    for (const seg of city.roadSegments) {
      if (!seg.blocked) continue;
      const x = P(seg.x), z = P(seg.z), r = 6;
      ctx.beginPath(); ctx.moveTo(x - r, z - r); ctx.lineTo(x + r, z + r); ctx.moveTo(x + r, z - r); ctx.lineTo(x - r, z + r); ctx.stroke();
    }
    // Bridge + road north
    const br = city.bridge;
    ctx.fillStyle = '#4a4f52';
    ctx.fillRect(P(-br.width / 2), P(br.z1), br.width * s, (br.z0 - br.z1) * s);
    ctx.strokeStyle = '#8a8f90'; ctx.lineWidth = 1.5;
    ctx.strokeRect(P(-br.width / 2), P(br.z1), br.width * s, (br.z0 - br.z1) * s);
    ctx.fillStyle = '#3c4144';
    ctx.fillRect(P(-6), P(-780), 12 * s, (br.z1 - -780) * s);
    ctx.fillRect(P(-7), P(br.z0 - 1), 14 * s, (-h + 1 - (br.z0 - 1)) * s);
    // Gate line
    ctx.strokeStyle = '#d9b25a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(P(-br.width / 2), P(br.gateZ)); ctx.lineTo(P(br.width / 2), P(br.gateZ)); ctx.stroke();
    // Exit marker
    ctx.strokeStyle = 'rgba(232,165,75,0.8)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(P(-14), P(CITY.exitZ)); ctx.lineTo(P(14), P(CITY.exitZ)); ctx.stroke();
    ctx.setLineDash([]);
    this.drawn = true;
  }

  updateFog() {
    const d = this.game.discovery;
    if (d.version === this.fogVersion) return false;
    this.fogVersion = d.version;
    const ctx = this.fog.getContext('2d');
    const img = ctx.createImageData(FOG_N, FOG_N);
    const f = d.fog;
    for (let k = 0; k < f.length; k++) {
      img.data[k * 4] = 9; img.data[k * 4 + 1] = 11; img.data[k * 4 + 2] = 11;
      img.data[k * 4 + 3] = f[k] ? 0 : 205;
    }
    ctx.putImageData(img, 0, 0);
    return true;
  }

  /** Draw base + fog into ctx, with the world->screen transform already applied by the caller. */
  drawWorld(ctx) {
    if (!this.drawn) this.drawBase();
    this.updateFog();
    const o = MAP_BOUNDS.min;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.base, o, o, W, W);
    ctx.drawImage(this.fog, o, o, W, W);
  }

  /** POIs visible to the player: visited or revealed. */
  knownPois() {
    const d = this.game.discovery;
    return this.game.world.city.pois.filter((p) => d.visited.has(p.id) || d.revealed.has(p.id));
  }

  drawIcon(ctx, name, x, y, size, color, bg = 'rgba(12,14,15,0.85)', ring = null) {
    ctx.beginPath();
    ctx.arc(x, y, size * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = bg; ctx.fill();
    if (ring) { ctx.strokeStyle = ring; ctx.lineWidth = Math.max(1, size * 0.09); ctx.stroke(); }
    const img = iconImage(name, color, 2.2);
    if (img.complete && img.naturalWidth) ctx.drawImage(img, x - size * 0.45, y - size * 0.45, size * 0.9, size * 0.9);
  }
}
