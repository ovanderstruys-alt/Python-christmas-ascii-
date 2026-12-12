// In-game heads-up display: vitals, objective, compass, minimap, clock & weather, dashboard cluster,
// interaction prompt and progress ring, toasts, banners, damage vignette and the performance overlay.
import { icon } from './icons.js';
import { MAP_SCALE } from './MapRenderer.js';
import { clamp, wrapAngle } from '../core/math.js';

const TAU = Math.PI * 2;
const WEATHER_ICON = { clear: 'sun', cloudy: 'cloud', overcast: 'cloud', fog: 'fog', rain: 'rain', storm: 'storm' };
const WEATHER_NAME = { clear: 'Clear', cloudy: 'Cloudy', overcast: 'Overcast', fog: 'Fog', rain: 'Rain', storm: 'Storm' };

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

/** Heading (0 = north, clockwise) from a three.js yaw (0 = +Z). */
export const yawToHeading = (yaw) => Math.atan2(Math.sin(yaw), -Math.cos(yaw));

export class HUD {
  constructor(game, root, mapRenderer) {
    this.game = game;
    this.map = mapRenderer;
    this.root = el('div', 'hud');
    root.appendChild(this.root);
    this.timer = 0;
    this.canvasTimer = 0;
    this.toastList = [];
    this.lastToast = '';
    this.build();
  }

  build() {
    const r = this.root;
    // Vitals
    this.vitals = el('div', 'vitals glass');
    this.v = {};
    for (const [k, ic] of [['health', 'heart'], ['hunger', 'food'], ['thirst', 'drink'], ['stamina', 'stamina']]) {
      const row = el('div', `vital ${k}`, `${icon(ic)}<div class="bar"><i></i></div><span class="val">100</span>`);
      row.title = k;
      this.vitals.appendChild(row);
      this.v[k] = { row, fill: row.querySelector('i'), val: row.querySelector('.val'), last: -1 };
    }
    this.chips = el('div', 'status-chips');
    this.vitals.appendChild(this.chips);
    r.appendChild(this.vitals);

    // Objective
    this.obj = el('div', 'objective glass', `<div class="ob-head">${icon('target')}<span>Objective</span><span class="ob-dist num"></span></div><div class="ob-title"></div><div class="ob-text"></div><div class="ob-prog"></div>`);
    this.obj.addEventListener('click', () => { this.obj.classList.toggle('collapsed'); this.game.audio.play('click'); });
    this.objTitle = this.obj.querySelector('.ob-title');
    this.objText = this.obj.querySelector('.ob-text');
    this.objProg = this.obj.querySelector('.ob-prog');
    this.objDist = this.obj.querySelector('.ob-dist');
    r.appendChild(this.obj);

    // Compass
    this.compass = el('div', 'compass glass');
    this.compassCv = document.createElement('canvas');
    this.compass.appendChild(this.compassCv);
    r.appendChild(this.compass);

    // Minimap + clock
    const mw = el('div', 'mini-wrap');
    this.mini = el('div', 'minimap');
    this.miniCv = document.createElement('canvas');
    this.mini.appendChild(this.miniCv);
    this.mini.addEventListener('click', () => this.game.openMap());
    this.clock = el('div', 'clock glass', `${icon('sun')}<span></span>`);
    mw.append(this.mini, this.clock);
    r.appendChild(mw);

    // Top buttons: pause, inventory, map
    const tb = el('div', 'top-btns');
    const mk = (ic, title, fn) => {
      const b = el('button', 'hbtn', icon(ic));
      b.title = title; b.setAttribute('aria-label', title);
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      tb.appendChild(b);
      return b;
    };
    this.btnPause = mk('pause', 'Pause (Esc)', () => this.game.pause());
    this.btnInv = mk('backpack', 'Inventory (Tab)', () => this.game.openInventory());
    this.btnMap = mk('map', 'Map (M)', () => this.game.openMap());
    r.appendChild(tb);

    // Dashboard cluster
    this.speedo = el('div', 'speedo off');
    this.speedoCv = document.createElement('canvas');
    this.speedo.appendChild(this.speedoCv);
    r.appendChild(this.speedo);

    // Prompt
    this.prompt = el('div', 'prompt glass', `<div class="key">${icon('hand')}</div><div><div class="p-label"></div><div class="p-hint"></div></div>`);
    this.pLabel = this.prompt.querySelector('.p-label');
    this.pHint = this.prompt.querySelector('.p-hint');
    this.prompt.addEventListener('click', (e) => { e.stopPropagation(); this.game.input.trigger('interact'); });
    r.appendChild(this.prompt);

    // Busy ring
    this.busy = el('div', 'busy', `<svg viewBox="0 0 40 40"><circle class="trk" cx="20" cy="20" r="17"/><circle class="arc" cx="20" cy="20" r="17" stroke-dasharray="106.8" stroke-dashoffset="106.8"/></svg><div class="b-label"></div>`);
    this.busyArc = this.busy.querySelector('.arc');
    this.busyLabel = this.busy.querySelector('.b-label');
    r.appendChild(this.busy);

    this.toasts = el('div', 'toasts');
    r.appendChild(this.toasts);
    this.banner = el('div', 'banner', '<div class="b-kicker"></div><div class="b-title"></div><div class="b-sub"></div><div class="b-line"></div>');
    r.appendChild(this.banner);
    this.vignette = el('div', 'vignette');
    r.appendChild(this.vignette);
    this.cross = el('div', 'crosshair');
    r.appendChild(this.cross);
    this.perf = el('div', 'perf hidden');
    r.appendChild(this.perf);
  }

  show(v) { this.root.classList.toggle('show', v); }

  // ---------------------------------------------------------------------------------------- events
  toast(text, kind = 'info') {
    if (!text) return;
    const now = performance.now();
    if (text === this.lastToast && now - this.lastToastT < 2500) return;
    this.lastToast = text; this.lastToastT = now;
    const ic = { good: 'check', warn: 'warn', bad: 'warn', info: 'info' }[kind] || 'info';
    const t = el('div', `toast glass ${kind}`, `${icon(ic)}<span></span>`);
    t.querySelector('span').textContent = text;
    this.toasts.appendChild(t);
    while (this.toasts.children.length > 4) this.toasts.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 420); }, 3400);
  }

  showBanner(kicker, title, sub = '') {
    const b = this.banner;
    b.querySelector('.b-kicker').textContent = kicker;
    b.querySelector('.b-title').textContent = title;
    b.querySelector('.b-sub').textContent = sub;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }

  hurt(amount) {
    this.vignette.classList.add('hit');
    clearTimeout(this._hurtT);
    this._hurtT = setTimeout(() => this.vignette.classList.remove('hit'), 120 + Math.min(400, amount * 30));
  }

  flashObjective() {
    this.obj.classList.remove('flash', 'collapsed');
    void this.obj.offsetWidth;
    this.obj.classList.add('flash');
  }

  // ---------------------------------------------------------------------------------------- per frame
  update(dt) {
    const g = this.game;
    this.timer -= dt;
    if (this.timer <= 0) { this.timer = 0.12; this.updateSlow(); }
    this.canvasTimer -= dt;
    if (this.canvasTimer <= 0) {
      this.canvasTimer = 1 / 30;
      this.drawCompass();
      this.drawMinimap();
      if (g.inCar) this.drawSpeedo();
    }
    // Prompt & busy
    const it = g.interaction;
    if (it.busy) {
      this.busy.classList.add('show');
      this.busyArc.setAttribute('stroke-dashoffset', String(106.8 * (1 - clamp(it.busy.t / it.busy.dur, 0, 1))));
      if (this.busyLabel.textContent !== it.busy.label) this.busyLabel.textContent = it.busy.label;
      this.prompt.classList.remove('show');
    } else {
      this.busy.classList.remove('show');
      const pr = it.prompt;
      if (pr) {
        if (this.pLabel.textContent !== pr.label) this.pLabel.textContent = pr.label;
        const hint = pr.hint || '';
        if (this.pHint.textContent !== hint) this.pHint.textContent = hint;
        this.pHint.style.display = hint ? '' : 'none';
        this.prompt.classList.add('show');
        this.prompt.classList.toggle('disabled', pr.enabled === false);
        this.prompt.classList.toggle('foot', !g.inCar);
      } else this.prompt.classList.remove('show');
    }
    const fp = g.cameraCtl.firstPerson && !g.inCar;
    this.cross.classList.toggle('show', fp);
    this.cross.classList.toggle('target', fp && !!it.target);
  }

  updateSlow() {
    const g = this.game, s = g.survival;
    const setV = (k, v) => {
      const o = this.v[k];
      const r = Math.round(v);
      if (r === o.last) return;
      o.last = r;
      o.fill.style.transform = `scaleX(${clamp(v / 100, 0, 1)})`;
      o.val.textContent = r;
      o.row.classList.toggle('low', v < (k === 'stamina' ? 15 : 25));
    };
    setV('health', s.health); setV('hunger', s.hunger); setV('thirst', s.thirst); setV('stamina', s.stamina);
    // Status chips
    const chips = [];
    if (s.bleeding) chips.push(['bleed', 'Bleeding', '']);
    if (s.sick > 0) chips.push(['sick', 'Sick', '']);
    if (g.inventory.weight > g.inventory.maxWeight * 0.9) chips.push(['backpack', 'Heavy', 'info']);
    const key = chips.map((c) => c[1]).join();
    if (key !== this.chipKey) {
      this.chipKey = key;
      this.chips.innerHTML = chips.map(([ic, t, c]) => `<span class="chip ${c}">${icon(ic)}${t}</span>`).join('');
    }
    this.vignette.classList.toggle('low', s.health < 25);

    // Objective
    const m = g.missions.current;
    if (m) {
      if (this.objTitle.textContent !== m.title) { this.objTitle.textContent = m.title; this.objText.textContent = m.text; }
      const p = g.missions.progress();
      if (this.objProg.textContent !== p) this.objProg.textContent = p;
      this.objProg.style.display = p ? '' : 'none';
      const t = g.missions.target();
      if (t) {
        const f = g.focus;
        const d = Math.hypot(t.x - f.x, t.z - f.z);
        this.objDist.textContent = d < 15 ? 'here' : d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 5) * 5} m`;
      } else this.objDist.textContent = '';
      this.obj.style.display = '';
    } else this.obj.style.display = 'none';

    // Clock & weather
    const dn = g.world.dayNight, w = g.world.weather;
    const ws = w.state;
    const night = dn.isNight();
    const ic = ws === 'clear' || ws === 'cloudy' ? (night ? 'moon' : WEATHER_ICON[ws]) : WEATHER_ICON[ws];
    const txt = `Day ${dn.day} · ${dn.clockString()} · ${WEATHER_NAME[ws] || ws}`;
    if (txt !== this.clockTxt || ic !== this.clockIc) {
      this.clockTxt = txt; this.clockIc = ic;
      this.clock.innerHTML = `${icon(ic)}<span>${txt}</span>`;
    }

    // Perf overlay
    const showFps = g.settings.get('showFps');
    this.perf.classList.toggle('hidden', !showFps);
    if (showFps) {
      const p = g.perf;
      this.perf.textContent = `${p.fps.toFixed(0)} fps  1%low ${p.low1.toFixed(0)}  ${p.drawCalls} calls  ${(p.triangles / 1000).toFixed(0)}k tris\n${g.settings.tier} · scale ${(g.renderScaleEffective || 1).toFixed(2)} · adapt L${g.adaptive.level} · tex ${g.device?.compressed?.join('/') || 'none'}`;
    }
    this.speedo.classList.toggle('off', !g.inCar);
  }

  _fitCanvas(cv) {
    const r = cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    return { w, h, dpr };
  }

  drawCompass() {
    const g = this.game;
    const { w, h, dpr } = this._fitCanvas(this.compassCv);
    const ctx = this.compassCv.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const head = g.cameraCtl.heading;
    const hd = ((head * 180) / Math.PI + 360) % 360;
    const span = 150; // degrees visible
    const ppd = w / span;
    const cx = w / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    for (let d = Math.floor((hd - span / 2) / 5) * 5; d <= hd + span / 2; d += 5) {
      const x = cx + (d - hd) * ppd;
      const dd = ((d % 360) + 360) % 360;
      const edge = 1 - Math.abs(x - cx) / (w / 2);
      ctx.globalAlpha = clamp(edge * 1.6, 0, 1);
      if (names[dd] !== undefined) {
        ctx.fillStyle = dd === 0 ? '#e8a54b' : '#e8e2cf';
        ctx.font = `${dd % 90 === 0 ? 600 : 500} ${(dd % 90 === 0 ? 12 : 10) * dpr}px system-ui, sans-serif`;
        ctx.fillText(names[dd], x, h * 0.46);
      } else {
        ctx.fillStyle = 'rgba(232,226,207,0.45)';
        const tall = dd % 15 === 0;
        ctx.fillRect(x - 0.5 * dpr, h * (tall ? 0.3 : 0.38), 1 * dpr, h * (tall ? 0.32 : 0.18));
      }
    }
    ctx.globalAlpha = 1;
    const f = g.focus;
    const mark = (tx, tz, color, size, label) => {
      const b = (Math.atan2(tx - f.x, -(tz - f.z)) * 180) / Math.PI;
      let rel = ((b - hd + 540) % 360) - 180;
      const out = Math.abs(rel) > span / 2 - 4;
      rel = clamp(rel, -span / 2 + 4, span / 2 - 4);
      const x = cx + rel * ppd;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, h - 2 * dpr); ctx.lineTo(x - size * dpr, h - (2 + size * 1.4) * dpr); ctx.lineTo(x + size * dpr, h - (2 + size * 1.4) * dpr);
      ctx.closePath(); ctx.fill();
      if (out) { ctx.fillRect(x - 1 * dpr, h * 0.2, 2 * dpr, h * 0.25); }
      void label;
    };
    // Known POIs nearby
    for (const p of this.map.knownPois()) {
      const d = Math.hypot(p.x - f.x, p.z - f.z);
      if (d < 400 && d > 25) mark(p.x, p.z, 'rgba(134,188,216,0.8)', 3);
    }
    if (!g.inCar) mark(g.car.pos.x, g.car.pos.z, 'rgba(143,192,122,0.95)', 3.5);
    const t = g.missions.target();
    if (t) mark(t.x, t.z, '#e8a54b', 5);
    // Centre tick
    ctx.fillStyle = '#e8e2cf';
    ctx.fillRect(cx - 1 * dpr, 0, 2 * dpr, h * 0.2);
  }

  drawMinimap() {
    const g = this.game;
    const { w, h, dpr } = this._fitCanvas(this.miniCv);
    const ctx = this.miniCv.getContext('2d');
    const f = g.focus;
    const head = g.cameraCtl.heading;
    const R = g.inCar ? clamp(70 + g.car.speedKmh * 0.9, 70, 150) : 52; // metres to edge
    this.miniR = this.miniR ? this.miniR + (R - this.miniR) * 0.05 : R;
    const k = (w / 2) / this.miniR; // px per metre
    ctx.save();
    ctx.fillStyle = '#0d100f';
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-head);
    ctx.scale(k, k);
    ctx.translate(-f.x, -f.z);
    this.map.drawWorld(ctx);
    ctx.restore();
    // Screen-space markers (upright)
    const toScreen = (x, z) => {
      const dx = (x - f.x) * k, dz = (z - f.z) * k;
      const c = Math.cos(-head), s = Math.sin(-head);
      return [w / 2 + dx * c - dz * s, h / 2 + dx * s + dz * c];
    };
    const rad = w / 2 - 9 * dpr;
    const clampEdge = (p) => {
      const dx = p[0] - w / 2, dy = p[1] - h / 2, d = Math.hypot(dx, dy);
      if (d <= rad) return [p, false];
      return [[w / 2 + (dx / d) * rad, h / 2 + (dy / d) * rad], true];
    };
    for (const p of this.map.knownPois()) {
      if (p.id === 'start') continue;
      const [sp, out] = clampEdge(toScreen(p.x, p.z));
      if (out) continue;
      this.map.drawIcon(ctx, p.icon, sp[0], sp[1], 13 * dpr, '#86bcd8');
    }
    if (!g.inCar) {
      const [sp] = clampEdge(toScreen(g.car.pos.x, g.car.pos.z));
      this.map.drawIcon(ctx, 'car', sp[0], sp[1], 14 * dpr, '#8fc07a', 'rgba(12,14,15,0.9)', 'rgba(143,192,122,0.6)');
    }
    const t = g.missions.target();
    if (t) {
      const [sp, out] = clampEdge(toScreen(t.x, t.z));
      ctx.save();
      ctx.translate(sp[0], sp[1]);
      ctx.fillStyle = '#e8a54b';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.5 * dpr;
      if (out) {
        ctx.rotate(Math.atan2(sp[1] - h / 2, sp[0] - w / 2) + Math.PI / 2);
        ctx.beginPath(); ctx.moveTo(0, -7 * dpr); ctx.lineTo(5 * dpr, 4 * dpr); ctx.lineTo(-5 * dpr, 4 * dpr); ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else {
        const pulse = 1 + Math.sin(performance.now() * 0.006) * 0.2;
        ctx.beginPath(); ctx.arc(0, 0, 5 * dpr * pulse, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, 9 * dpr * pulse, 0, TAU); ctx.strokeStyle = 'rgba(232,165,75,0.6)'; ctx.stroke();
      }
      ctx.restore();
    }
    // Player arrow (body facing relative to the map rotation)
    const fh = g.inCar ? yawToHeading(g.car.yaw) : yawToHeading(g.player.yaw);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(wrapAngle(fh - head));
    ctx.beginPath();
    ctx.moveTo(0, -8 * dpr); ctx.lineTo(6 * dpr, 7 * dpr); ctx.lineTo(0, 3.5 * dpr); ctx.lineTo(-6 * dpr, 7 * dpr); ctx.closePath();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 1.5 * dpr;
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // North marker on the rim
    const nx = w / 2 + Math.sin(-head) * (w / 2 - 8 * dpr), ny = h / 2 - Math.cos(-head) * (h / 2 - 8 * dpr);
    ctx.fillStyle = 'rgba(12,14,15,0.85)';
    ctx.beginPath(); ctx.arc(nx, ny, 6.5 * dpr, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e8a54b'; ctx.font = `700 ${9 * dpr}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 0.5 * dpr);
    // Inner shading ring
    const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.36, w / 2, h / 2, w * 0.5);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);
    void MAP_SCALE;
  }

  drawSpeedo() {
    const g = this.game, car = g.car, p = car.physics;
    const { w, h, dpr } = this._fitCanvas(this.speedoCv);
    const ctx = this.speedoCv.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h * 0.66, R = Math.min(w * 0.27, h * 0.6);
    // Backplate
    const bg = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.25);
    bg.addColorStop(0, 'rgba(12,15,16,0.82)'); bg.addColorStop(1, 'rgba(12,15,16,0)');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.25, 0, TAU); ctx.fill();
    // RPM arc
    const a0 = Math.PI * 0.8, a1 = Math.PI * 2.2;
    const maxRpm = 7500, red = p.spec.redline || 6900;
    ctx.lineCap = 'round';
    ctx.lineWidth = 5 * dpr;
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.beginPath(); ctx.arc(cx, cy, R, a0, a1); ctx.stroke();
    ctx.strokeStyle = 'rgba(224,89,75,0.45)';
    ctx.beginPath(); ctx.arc(cx, cy, R, a0 + (a1 - a0) * (red / maxRpm), a1); ctx.stroke();
    const rf = clamp(p.rpm / maxRpm, 0, 1);
    if (rf > 0.005) {
      ctx.strokeStyle = p.rpm > red ? '#e0594b' : '#e8a54b';
      ctx.shadowColor = 'rgba(232,165,75,0.6)'; ctx.shadowBlur = 8 * dpr;
      ctx.beginPath(); ctx.arc(cx, cy, R, a0, a0 + (a1 - a0) * rf); ctx.stroke();
      ctx.shadowBlur = 0;
    }
    // Ticks
    ctx.strokeStyle = 'rgba(232,226,207,0.5)'; ctx.lineWidth = 1.2 * dpr;
    for (let i = 0; i <= 7; i++) {
      const a = a0 + (a1 - a0) * (i / 7);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (R - 9 * dpr), cy + Math.sin(a) * (R - 9 * dpr));
      ctx.lineTo(cx + Math.cos(a) * (R - 14 * dpr), cy + Math.sin(a) * (R - 14 * dpr));
      ctx.stroke();
    }
    // Speed
    const mph = g.settings.get('units') === 'mph';
    const spd = Math.round(mph ? car.speedKmh * 0.621 : car.speedKmh);
    ctx.fillStyle = '#e8e2cf'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = `300 ${34 * dpr}px system-ui, sans-serif`;
    ctx.fillText(String(spd), cx, cy + 4 * dpr);
    ctx.font = `600 ${8.5 * dpr}px system-ui, sans-serif`;
    ctx.fillStyle = '#9b9787';
    ctx.fillText(mph ? 'MPH' : 'KM/H', cx, cy + 16 * dpr);
    // Gear
    const gear = p.engine === 'off' ? '–' : p.reversing ? 'R' : Math.abs(p.speed) < 0.3 && p.throttle < 0.05 ? 'N' : String(p.gear);
    ctx.font = `600 ${12 * dpr}px system-ui, sans-serif`;
    ctx.fillStyle = gear === 'R' ? '#e0594b' : '#e8a54b';
    ctx.fillText(gear, cx, cy - 29 * dpr);
    // Fuel gauge (left)
    const tank = p.spec.tankSize;
    const ff = clamp(p.fuel / tank, 0, 1);
    const fx = cx - R - 26 * dpr, fy = cy + 8 * dpr, fh = 46 * dpr;
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fillRect(fx - 3 * dpr, fy - fh, 6 * dpr, fh);
    ctx.fillStyle = ff < 0.12 ? '#e0594b' : '#e8e2cf';
    ctx.fillRect(fx - 3 * dpr, fy - fh * ff, 6 * dpr, fh * ff);
    ctx.font = `600 ${8 * dpr}px system-ui, sans-serif`;
    ctx.fillStyle = '#9b9787';
    ctx.fillText('F', fx, fy - fh - 4 * dpr);
    ctx.fillText('E', fx, fy + 10 * dpr);
    ctx.fillStyle = ff < 0.12 ? '#e0594b' : '#e8e2cf';
    ctx.font = `500 ${9.5 * dpr}px system-ui, sans-serif`;
    ctx.fillText(`${p.fuel.toFixed(1)}L`, fx, fy + 21 * dpr);
    // Condition (right)
    const c = p.condition;
    const rows = [['engine', c.engine], ['body', c.body], ['tyres', c.tyres]];
    const rx = cx + R + 14 * dpr;
    ctx.textAlign = 'left';
    rows.forEach(([k, v], i) => {
      const y = cy - 26 * dpr + i * 16 * dpr;
      const col = v < 30 ? '#e0594b' : v < 60 ? '#e8a54b' : '#8fc07a';
      ctx.fillStyle = 'rgba(255,255,255,0.09)';
      ctx.fillRect(rx, y, 26 * dpr, 4 * dpr);
      ctx.fillStyle = col;
      ctx.fillRect(rx, y, 26 * dpr * clamp(v / 100, 0, 1), 4 * dpr);
      ctx.fillStyle = '#9b9787';
      ctx.font = `600 ${7 * dpr}px system-ui, sans-serif`;
      ctx.fillText(k.toUpperCase(), rx, y - 2.5 * dpr);
    });
    // Warning lamps row
    const lamps = [];
    const blink = car.blinkOn;
    if ((car.indicator < 0 || car.hazards) && blink) lamps.push(['◀', '#8fc07a', -1]);
    if ((car.indicator > 0 || car.hazards) && blink) lamps.push(['▶', '#8fc07a', 1]);
    ctx.textAlign = 'center';
    ctx.font = `${11 * dpr}px system-ui, sans-serif`;
    for (const [s, col, side] of lamps) { ctx.fillStyle = col; ctx.fillText(s, cx + side * 26 * dpr, cy - 27 * dpr); }
    const icons = [];
    if (car.headlights) icons.push(['HEAD', '#86bcd8']);
    if (g.input.state.handbrake) icons.push(['BRAKE', '#e0594b']);
    if (p.engine === 'off') icons.push(['ENGINE OFF', '#9b9787']);
    else if (c.engine < 30) icons.push(['CHECK ENGINE', '#e8a54b']);
    if (ff < 0.12) icons.push(['LOW FUEL', '#e0594b']);
    ctx.font = `700 ${6.8 * dpr}px system-ui, sans-serif`;
    let x = cx - (icons.length - 1) * 24 * dpr;
    for (const [t, col] of icons) { ctx.fillStyle = col; ctx.fillText(t, x, h - 3 * dpr); x += 48 * dpr; }
  }
}
