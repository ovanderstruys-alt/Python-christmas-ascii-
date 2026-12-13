// Mobile controls. A full-screen look layer sits under the controls: drags there rotate the camera,
// and on foot a touch in the lower-left spawns a floating joystick. Every control tracks its own
// pointer id, so steering, pedals and camera look can all be used at the same time.
import { icon } from './icons.js';
import { clamp, damp } from '../core/math.js';

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

const WHEEL_MAX = 2.4; // radians of wheel rotation at full lock

export class TouchControls {
  constructor(game, lookRoot, root) {
    this.game = game;
    this.input = game.input;
    this.look = el('div', 'look-layer');
    lookRoot.appendChild(this.look);
    this.root = el('div', 'touch');
    root.appendChild(this.root);
    this.mode = null;
    this.wheelAngle = 0;
    this.wheelHeld = false;
    this.steerTarget = 0;
    this.steerBtn = 0;
    this.joy = null;
    this.lookPtr = null;
    this.runHeld = false;
    this.visible = true;
    this.build();
    this.bindLook();
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' || e.pointerType === 'pen') this.input.lastDevice = 'touch'; }, true);
  }

  haptic(ms = 8) {
    if (this.game.settings.get('haptics') && navigator.vibrate) { try { navigator.vibrate(ms); } catch { /* unsupported */ } }
  }

  /** Press-and-hold control with pointer capture. */
  hold(e, down, up) {
    let id = null;
    e.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      if (id !== null) return;
      id = ev.pointerId;
      try { e.setPointerCapture(id); } catch { /* ignore */ }
      e.classList.add('pressed');
      this.haptic(6);
      down(ev);
    });
    const end = (ev) => {
      if (ev.pointerId !== id) return;
      id = null;
      e.classList.remove('pressed');
      up(ev);
    };
    e.addEventListener('pointerup', end);
    e.addEventListener('pointercancel', end);
    e.addEventListener('lostpointercapture', end);
    return e;
  }

  /** Tap button: fires on press for responsiveness. */
  tap(e, fn) {
    return this.hold(e, () => fn(), () => {});
  }

  btn(cls, ic, label, parent) {
    const b = el('button', `tbtn ${cls}`, `${icon(ic)}${label ? `<span class="lbl">${label}</span>` : ''}`);
    b.setAttribute('aria-label', label || ic);
    b.classList.add('tc');
    b.style.position = 'relative';
    (parent || this.root).appendChild(b);
    return b;
  }

  build() {
    const R = this.root, inp = this.input;
    // ---------------------------------------------------------------- car controls
    this.car = el('div', 'car-ctl');
    R.appendChild(this.car);
    // Steering wheel
    this.wheel = el('div', 'tc wheel', `<div class="rot"><div class="rim"></div><div class="spokes"><div class="spoke h"></div><div class="spoke v"></div></div><div class="mark"></div><div class="hub">${icon('wheel')}</div></div>`);
    this.wheelRot = this.wheel.querySelector('.rot');
    this.car.appendChild(this.wheel);
    this.bindWheel();
    // Steering buttons (alternative)
    this.steerBtns = el('div', 'tc steer-btns');
    const bl = this.btn('', 'left', '', this.steerBtns), br = this.btn('', 'right', '', this.steerBtns);
    bl.classList.remove('tc'); br.classList.remove('tc');
    this.hold(bl, () => { this.steerBtn = -1; }, () => { if (this.steerBtn < 0) this.steerBtn = 0; });
    this.hold(br, () => { this.steerBtn = 1; }, () => { if (this.steerBtn > 0) this.steerBtn = 0; });
    this.car.appendChild(this.steerBtns);
    // Indicators row
    this.indRow = el('div', 'tc ind-row');
    this.bIndL = this.btn('sm', 'indL', '', this.indRow);
    this.bHaz = this.btn('sm', 'hazard', '', this.indRow);
    this.bIndR = this.btn('sm', 'indR', '', this.indRow);
    this.bRecover = this.btn('sm accent', 'recover', 'Flip', this.indRow);
    for (const b of [this.bIndL, this.bHaz, this.bIndR, this.bRecover]) b.classList.remove('tc');
    this.tap(this.bIndL, () => inp.trigger('indicatorLeft'));
    this.tap(this.bIndR, () => inp.trigger('indicatorRight'));
    this.tap(this.bHaz, () => inp.trigger('hazards'));
    this.tap(this.bRecover, () => inp.trigger('recover'));
    this.car.appendChild(this.indRow);
    // Pedals
    const pedals = el('div', 'tc pedals');
    this.brake = el('div', 'pedal brake', '<span>Brake</span>');
    this.gas = el('div', 'pedal gas', '<span>Gas</span>');
    pedals.append(this.brake, this.gas);
    this.hold(this.gas, () => { inp.touch.throttle = 1; }, () => { inp.touch.throttle = 0; });
    this.hold(this.brake, () => { inp.touch.brake = 1; }, () => { inp.touch.brake = 0; });
    this.car.appendChild(pedals);
    this.hb = el('button', 'tc tbtn hbrake', 'Handbrake');
    this.hold(this.hb, () => { inp.touch.handbrake = true; }, () => { inp.touch.handbrake = false; });
    this.car.appendChild(this.hb);
    // Car action column
    this.carCol = el('div', 'tc car-col');
    this.bCarAct = this.btn('sm accent', 'hand', 'Use', this.carCol);
    this.bLights = this.btn('sm', 'headlight', 'Lights', this.carCol);
    this.bCam = this.btn('sm', 'camera', 'View', this.carCol);
    this.bHorn = this.btn('sm', 'horn', 'Horn', this.carCol);
    this.bExit = this.btn('sm', 'exit', 'Exit', this.carCol);
    for (const b of this.carCol.children) b.classList.remove('tc');
    this.tap(this.bCarAct, () => inp.trigger('interact'));
    this.tap(this.bLights, () => inp.trigger('lights'));
    this.tap(this.bCam, () => inp.trigger('camera'));
    this.hold(this.bHorn, () => { inp.touchHorn = true; }, () => { inp.touchHorn = false; });
    this.tap(this.bExit, () => inp.trigger('enterExit'));
    this.car.appendChild(this.carCol);

    // ---------------------------------------------------------------- foot controls
    this.foot = el('div', 'foot-ctl');
    R.appendChild(this.foot);
    this.joyEl = el('div', 'joy', '<div class="knob"></div>');
    this.joyEl.style.left = '18%'; this.joyEl.style.top = '72%';
    this.foot.appendChild(this.joyEl);
    this.footCol = el('div', 'tc foot-col');
    this.bRun = this.btn('', 'run', 'Run', this.footCol);
    this.bEnter = this.btn('', 'enter', 'Drive', this.footCol);
    this.bAct = this.btn('lg act', 'hand', 'Use', this.footCol);
    this.bJump = this.btn('lg jump accent', 'jump', 'Jump', this.footCol);
    for (const b of this.footCol.children) b.classList.remove('tc');
    this.hold(this.bRun, () => { this.runHeld = true; }, () => { this.runHeld = false; });
    this.tap(this.bEnter, () => inp.trigger('enterExit'));
    this.tap(this.bAct, () => inp.trigger('interact'));
    this.tap(this.bJump, () => inp.trigger('jump'));
    this.foot.appendChild(this.footCol);
    this.footSide = el('div', 'tc foot-side');
    this.bTorch = this.btn('sm', 'flashlight', 'Light', this.footSide);
    this.bFootCam = this.btn('sm', 'camera', 'View', this.footSide);
    for (const b of this.footSide.children) b.classList.remove('tc');
    this.tap(this.bTorch, () => inp.trigger('flashlight'));
    this.tap(this.bFootCam, () => inp.trigger('camera'));
    this.foot.appendChild(this.footSide);
  }

  bindWheel() {
    const w = this.wheel;
    let id = null, startAng = 0, startWheel = 0, center = null, startX = 0, byDrag = false;
    w.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (id !== null) return;
      id = e.pointerId;
      try { w.setPointerCapture(id); } catch { /* ignore */ }
      const r = w.getBoundingClientRect();
      center = { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
      const dx = e.clientX - center.x, dy = e.clientY - center.y;
      byDrag = Math.hypot(dx, dy) < center.r * 0.38;
      startAng = Math.atan2(dy, dx);
      startWheel = this.wheelAngle;
      startX = e.clientX;
      this.wheelHeld = true;
      w.classList.add('active');
    });
    w.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      if (byDrag) {
        this.wheelAngle = clamp(startWheel + ((e.clientX - startX) / center.r) * WHEEL_MAX, -WHEEL_MAX, WHEEL_MAX);
      } else {
        const a = Math.atan2(e.clientY - center.y, e.clientX - center.x);
        let d = a - startAng;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        // accumulate so the wheel can be turned past 180 degrees
        this.wheelAngle = clamp(this.wheelAngle + d, -WHEEL_MAX, WHEEL_MAX);
        startAng = a;
      }
    });
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      this.wheelHeld = false;
      w.classList.remove('active');
    };
    w.addEventListener('pointerup', end);
    w.addEventListener('pointercancel', end);
    w.addEventListener('lostpointercapture', end);
  }

  bindLook() {
    const L = this.look;
    L.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const g = this.game;
      const W = window.innerWidth, H = window.innerHeight;
      const touch = e.pointerType !== 'mouse';
      if (touch && this.mode === 'foot' && !this.joy && e.clientX < W * 0.42 && e.clientY > H * 0.3) {
        this.joy = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
        try { L.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        this.joyEl.style.left = `${e.clientX}px`;
        this.joyEl.style.top = `${e.clientY}px`;
        this.joyEl.classList.add('active');
        return;
      }
      if (this.lookPtr) return;
      this.lookPtr = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
      try { L.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      void g;
    });
    L.addEventListener('pointermove', (e) => {
      if (this.joy && e.pointerId === this.joy.id) {
        const r = this.joyEl.offsetWidth / 2 || 60;
        let dx = e.clientX - this.joy.x, dy = e.clientY - this.joy.y;
        const d = Math.hypot(dx, dy);
        this.joy.run = d > r * 1.12;
        if (d > r) { dx = (dx / d) * r; dy = (dy / d) * r; }
        this.joy.dx = dx / r; this.joy.dy = dy / r;
        this.joyEl.firstChild.style.transform = `translate(${dx}px, ${dy}px)`;
        this.joyEl.classList.toggle('run', !!this.joy.run);
        return;
      }
      if (this.lookPtr && e.pointerId === this.lookPtr.id) {
        const dx = e.clientX - this.lookPtr.x, dy = e.clientY - this.lookPtr.y;
        this.lookPtr.x = e.clientX; this.lookPtr.y = e.clientY;
        this.lookPtr.moved += Math.abs(dx) + Math.abs(dy);
        const k = e.pointerType === 'mouse' ? 1 : 1.35;
        this.input.addLook(dx * k, dy * k);
      }
    });
    const end = (e) => {
      if (this.joy && e.pointerId === this.joy.id) {
        this.joy = null;
        this.joyEl.classList.remove('active', 'run');
        this.joyEl.firstChild.style.transform = '';
        this.joyEl.style.left = '18%'; this.joyEl.style.top = '72%';
      }
      if (this.lookPtr && e.pointerId === this.lookPtr.id) this.lookPtr = null;
    };
    L.addEventListener('pointerup', end);
    L.addEventListener('pointercancel', end);
    L.addEventListener('lostpointercapture', end);
    L.addEventListener('wheel', (e) => { e.preventDefault(); }, { passive: false });
  }

  setVisible(v) {
    if (v === this.visible) return;
    this.visible = v;
    this.root.style.display = v ? '' : 'none';
    if (!v) this.reset();
  }

  setActive(active) {
    this.look.style.display = active ? '' : 'none';
    if (!active) this.reset();
  }

  reset() {
    this.joy = null;
    this.lookPtr = null;
    this.wheelHeld = false;
    this.steerBtn = 0;
    this.runHeld = false;
    this.input.touchHorn = false;
    Object.assign(this.input.touch, { steer: 0, throttle: 0, brake: 0, handbrake: false, moveX: 0, moveY: 0, run: false });
    for (const p of this.root.querySelectorAll('.pressed')) p.classList.remove('pressed');
    this.joyEl.classList.remove('active', 'run');
  }

  update(dt) {
    const g = this.game, t = this.input.touch;
    const mode = g.inCar ? 'car' : 'foot';
    if (mode !== this.mode) {
      this.mode = mode;
      this.reset();
      this.car.style.display = mode === 'car' ? '' : 'none';
      this.foot.style.display = mode === 'foot' ? '' : 'none';
    }
    // Show touch controls on touch devices, hide after keyboard/gamepad use
    const ld = this.input.lastDevice;
    this.setVisible(ld === 'touch');
    if (!this.visible) return;
    if (mode === 'car') {
      const buttons = g.settings.get('steering') === 'buttons';
      this.wheel.style.display = buttons ? 'none' : '';
      this.steerBtns.style.display = buttons ? '' : 'none';
      this.car.classList.toggle('btns', buttons);
      if (buttons) {
        const target = this.steerBtn;
        t.steer = damp(t.steer, target, target === 0 ? 14 : 5, dt);
        if (Math.abs(t.steer) < 0.01 && target === 0) t.steer = 0;
      } else {
        if (!this.wheelHeld) this.wheelAngle = damp(this.wheelAngle, 0, 9, dt);
        const n = this.wheelAngle / WHEEL_MAX;
        t.steer = Math.sign(n) * Math.min(1, Math.abs(n) ** 1.15);
        this.wheelRot.style.transform = `rotate(${this.wheelAngle}rad)`;
      }
      const car = g.car;
      this.bIndL.classList.toggle('on', car.indicator < 0 && car.blinkOn);
      this.bIndR.classList.toggle('on', car.indicator > 0 && car.blinkOn);
      this.bHaz.classList.toggle('on', car.hazards && car.blinkOn);
      this.bLights.classList.toggle('on', car.headlights);
      const stuck = car.physics.upY < 0.55 || car.physics.upsideTimer > 1;
      this.bRecover.style.display = stuck ? '' : 'none';
      const pr = g.interaction.prompt;
      this.bCarAct.style.display = pr ? '' : 'none';
      this.bExit.classList.toggle('disabled', car.speedKmh > 8);
    } else {
      if (this.joy) { t.moveX = this.joy.dx; t.moveY = -this.joy.dy; }
      else { t.moveX = 0; t.moveY = 0; }
      t.run = this.runHeld || !!(this.joy && this.joy.run);
      const pr = g.interaction.prompt;
      const near = g.player.pos.distanceTo(g.car.pos) < 4.2;
      this.bEnter.style.display = near ? '' : 'none';
      this.bAct.classList.toggle('blink', !!pr && pr.enabled !== false && !g.interaction.busy);
      this.bAct.classList.toggle('disabled', !pr);
      this.bTorch.classList.toggle('on', g.player.flashlightOn);
      this.bRun.classList.toggle('on', t.run);
      const st = g.survival.stamina;
      this.bJump.classList.toggle('disabled', st < 6 || g.player.climbing);
      this.bJump.classList.toggle('hint', g.player.ctrl.ledgeHint !== null && g.player.ctrl.ledgeHint <= 1.95);
    }
  }
}
