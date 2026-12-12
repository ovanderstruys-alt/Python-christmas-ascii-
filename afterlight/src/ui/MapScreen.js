// Full-screen map with pan (drag), zoom (pinch / wheel / buttons), fog of war, discovered and
// revealed locations, the car, the player and the current objective.
import { el, esc, overlay } from './dom.js';
import { icon } from './icons.js';
import { yawToHeading } from './HUD.js';
import { clamp } from '../core/math.js';

export class MapScreen {
  constructor(ui, root, mapRenderer) {
    this.ui = ui;
    this.game = ui.game;
    this.map = mapRenderer;
    const o = overlay(root, 'map-ov');
    this.cv = document.createElement('canvas');
    o.appendChild(this.cv);
    const top = el('div', 'map-top');
    this.title = el('div', 'map-title glass', '');
    const grow = el('div'); grow.style.flex = '1';
    const close = el('button', 'hbtn', icon('close'));
    close.setAttribute('aria-label', 'Close map');
    close.addEventListener('click', () => this.game.closeOverlay());
    top.append(this.title, grow, close);
    o.appendChild(top);
    this.legend = el('div', 'map-legend glass');
    o.appendChild(this.legend);
    const zoom = el('div', 'map-zoom');
    const zb = (ic, fn, label) => { const b = el('button', 'hbtn', ic); b.setAttribute('aria-label', label); b.addEventListener('click', fn); zoom.appendChild(b); };
    zb('<span style="font-size:1.3rem;line-height:1">+</span>', () => this.zoomBy(1.4), 'Zoom in');
    zb('<span style="font-size:1.3rem;line-height:1">−</span>', () => this.zoomBy(1 / 1.4), 'Zoom out');
    zb(icon('target'), () => this.centerOn(this.game.focus.x, this.game.focus.z), 'Centre on me');
    o.appendChild(zoom);
    this.ov = o;
    this.view = { x: 0, z: 0, s: 1 };
    this.ptrs = new Map();
    this.bind();
  }

  get open() { return this.ov.classList.contains('show'); }

  show() {
    const g = this.game, f = g.focus;
    const r = this.cv.getBoundingClientRect();
    this.view.x = f.x; this.view.z = f.z;
    this.view.s = Math.max(r.height || window.innerHeight, 300) / 520;
    this.renderLegend();
    this.ov.classList.add('show');
    this.draw();
  }

  hide() { this.ov.classList.remove('show'); this.ptrs.clear(); }

  centerOn(x, z) { this.view.x = x; this.view.z = z; this.draw(); }
  zoomBy(k) { this.view.s = clamp(this.view.s * k, 0.25, 8); this.draw(); }

  bind() {
    const cv = this.cv;
    let pinch = null;
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.ptrs.size === 2) {
        const [a, b] = [...this.ptrs.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: this.view.s };
      }
    });
    cv.addEventListener('pointermove', (e) => {
      const p = this.ptrs.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.ptrs.size >= 2 && pinch) {
        const [a, b] = [...this.ptrs.values()];
        this.view.s = clamp(pinch.s * (Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.d)), 0.25, 8);
      } else {
        this.view.x -= dx / this.view.s;
        this.view.z -= dy / this.view.s;
      }
      this.draw();
    });
    const end = (e) => { this.ptrs.delete(e.pointerId); if (this.ptrs.size < 2) pinch = null; };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
  }

  renderLegend() {
    const g = this.game;
    const pois = g.world.city.pois.filter((p) => p.id !== 'start');
    const d = g.discovery;
    const known = pois.filter((p) => d.visited.has(p.id) || d.revealed.has(p.id));
    const prog = d.progress;
    this.title.innerHTML = `<b>Map</b><span>${prog.visited} of ${prog.total} places found</span><span>${Math.round(this.exploredPct())}% explored</span>`;
    const f = g.focus;
    const items = known.map((p) => {
      const dist = Math.hypot(p.x - f.x, p.z - f.z);
      const visited = d.visited.has(p.id);
      return `<button class="leg" data-id="${p.id}">${icon(p.icon)}<span>${esc(p.name)}${visited ? '' : ' <span style="color:var(--dim)">(unvisited)</span>'}</span><span class="ld">${dist >= 1000 ? `${(dist / 1000).toFixed(1)}km` : `${Math.round(dist)}m`}</span></button>`;
    });
    const unknown = pois.length - known.length;
    if (unknown > 0) items.push(`<div class="leg unknown">${icon('info')}<span>${unknown} unknown location${unknown > 1 ? 's' : ''}</span></div>`);
    const t = g.missions.target();
    const head = t ? `<button class="leg" data-target="1">${icon('target')}<span>${esc(g.missions.current.title)}</span></button>` : '';
    const car = !g.inCar ? `<button class="leg" data-car="1">${icon('car')}<span>Your car</span></button>` : '';
    this.legend.innerHTML = head + car + items.join('');
    for (const b of this.legend.querySelectorAll('button')) {
      b.addEventListener('click', () => {
        g.audio.play('click');
        if (b.dataset.target) { const tt = g.missions.target(); this.centerOn(tt.x, tt.z); }
        else if (b.dataset.car) this.centerOn(g.car.pos.x, g.car.pos.z);
        else { const p = g.world.poi(b.dataset.id); this.centerOn(p.x, p.z); }
      });
    }
  }

  exploredPct() {
    // Share of the city area (plus the bridge corridor) that has been explored
    const d = this.game.discovery;
    let n = 0, tot = 0;
    for (let x = -390; x <= 390; x += 12) for (let z = -390; z <= 390; z += 12) { tot++; if (d.explored(x, z)) n++; }
    return (n / tot) * 100;
  }

  draw() {
    if (!this.open && !this.ov.classList.contains('show')) return;
    const g = this.game;
    const cv = this.cv;
    const r = cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const ctx = cv.getContext('2d');
    const s = this.view.s * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0e0d';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(s, s);
    ctx.translate(-this.view.x, -this.view.z);
    this.map.drawWorld(ctx);
    ctx.restore();
    const toS = (x, z) => [w / 2 + (x - this.view.x) * s, h / 2 + (z - this.view.z) * s];
    // Grid lines (every 100 m)
    ctx.strokeStyle = 'rgba(232,226,207,0.04)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -700; x <= 700; x += 100) { const [sx] = toS(x, 0); ctx.moveTo(sx, 0); ctx.lineTo(sx, h); }
    for (let z = -700; z <= 700; z += 100) { const [, sz] = toS(0, z); ctx.moveTo(0, sz); ctx.lineTo(w, sz); }
    ctx.stroke();
    // Labels for districts
    const d = g.discovery;
    const fontPx = 11 * dpr;
    for (const p of g.world.city.pois) {
      if (p.id === 'start') continue;
      const visited = d.visited.has(p.id), revealed = d.revealed.has(p.id);
      if (!visited && !revealed) continue;
      const [x, y] = toS(p.x, p.z);
      this.map.drawIcon(ctx, p.icon, x, y, 20 * dpr, visited ? '#e8e2cf' : '#9b9787', visited ? 'rgba(20,24,24,0.92)' : 'rgba(20,24,24,0.7)', visited ? 'rgba(134,188,216,0.8)' : 'rgba(155,151,135,0.5)');
      if (this.view.s > 0.55) {
        ctx.font = `600 ${fontPx}px system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.lineWidth = 3 * dpr; ctx.strokeStyle = 'rgba(8,10,10,0.85)';
        const label = visited ? p.name : `${p.name}?`;
        ctx.strokeText(label, x, y + 16 * dpr);
        ctx.fillStyle = visited ? '#e8e2cf' : '#9b9787';
        ctx.fillText(label, x, y + 16 * dpr);
      }
    }
    // Objective + route hint
    const f = g.focus;
    const t = g.missions.target();
    if (t) {
      const [tx, ty] = toS(t.x, t.z), [px, py] = toS(f.x, f.z);
      ctx.setLineDash([6 * dpr, 6 * dpr]);
      ctx.strokeStyle = 'rgba(232,165,75,0.55)'; ctx.lineWidth = 2 * dpr;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#e8a54b';
      ctx.beginPath(); ctx.arc(tx, ty, 7 * dpr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(232,165,75,0.5)'; ctx.lineWidth = 2 * dpr;
      ctx.beginPath(); ctx.arc(tx, ty, 13 * dpr, 0, Math.PI * 2); ctx.stroke();
    }
    if (!g.inCar) {
      const [cx, cy] = toS(g.car.pos.x, g.car.pos.z);
      this.map.drawIcon(ctx, 'car', cx, cy, 20 * dpr, '#8fc07a', 'rgba(12,14,15,0.92)', 'rgba(143,192,122,0.7)');
    }
    // Player
    const [px, py] = toS(f.x, f.z);
    const hd = g.inCar ? yawToHeading(g.car.yaw) : yawToHeading(g.player.yaw);
    ctx.save();
    ctx.translate(px, py); ctx.rotate(hd);
    ctx.beginPath(); ctx.moveTo(0, -11 * dpr); ctx.lineTo(8 * dpr, 9 * dpr); ctx.lineTo(0, 4.5 * dpr); ctx.lineTo(-8 * dpr, 9 * dpr); ctx.closePath();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2 * dpr; ctx.fill(); ctx.stroke();
    ctx.restore();
    // Scale bar
    const m = this.view.s < 0.6 ? 200 : this.view.s < 2 ? 100 : 25;
    const len = m * s;
    ctx.fillStyle = 'rgba(232,226,207,0.8)';
    ctx.fillRect(w / 2 - len / 2, h - 22 * dpr, len, 2 * dpr);
    ctx.font = `${10 * dpr}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(`${m} m`, w / 2, h - 26 * dpr);
  }
}
