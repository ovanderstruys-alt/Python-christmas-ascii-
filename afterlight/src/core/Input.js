// Unified input: merges on-screen touch controls, keyboard, mouse and gamepad into one control state.
// Continuous axes live in `state`; one-shot actions are queued and consumed by gameplay each frame.
import { clamp } from './math.js';

const KEYMAP = {
  KeyE: 'interact', KeyF: 'enterExit', Tab: 'inventory', KeyI: 'inventory', KeyM: 'map',
  Escape: 'pause', KeyP: 'pause', KeyL: 'lights', KeyC: 'camera', KeyZ: 'indicatorLeft',
  KeyX: 'indicatorRight', KeyV: 'hazards', KeyT: 'flashlight', KeyH: 'horn', KeyR: 'recover', Space: 'jump'
};

export class Input {
  constructor(element, bus) {
    this.el = element;
    this.bus = bus;
    this.keys = new Set();
    this.actions = new Set();
    this.lookDX = 0;
    this.lookDY = 0;
    this.horn = false;
    // Written by the touch controls each frame.
    this.touch = { steer: 0, throttle: 0, brake: 0, handbrake: false, moveX: 0, moveY: 0, run: false, active: false };
    this.state = { steer: 0, throttle: 0, brake: 0, handbrake: false, moveX: 0, moveY: 0, run: false };
    this.lastDevice = 'touch';
    this.enabled = true;
    this.gamepadIndex = null;
    this._padPrev = {};
    this._bind();
  }

  _bind() {
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (e.code === 'Tab' || e.code === 'Space') e.preventDefault(); // Space must not re-click a focused menu button
      if (!e.repeat) {
        const a = KEYMAP[e.code];
        if (a) this.trigger(a);
      }
      this.keys.add(e.code);
      this.lastDevice = 'keyboard';
      this.bus.emit('input:device', 'keyboard');
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    // Desktop mouse-drag camera look (touch look is handled by TouchControls' look layer).
    let dragging = false, lx = 0, ly = 0;
    this.el.addEventListener('mousedown', (e) => { if (e.button === 0 || e.button === 2) { dragging = true; lx = e.clientX; ly = e.clientY; } });
    window.addEventListener('mouseup', () => { dragging = false; });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      this.addLook(e.clientX - lx, e.clientY - ly);
      lx = e.clientX; ly = e.clientY;
    });
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('gamepadconnected', (e) => { this.gamepadIndex = e.gamepad.index; this.bus.emit('toast', { text: 'Controller connected', kind: 'info' }); });
    window.addEventListener('gamepaddisconnected', () => { this.gamepadIndex = null; });
  }

  addLook(dx, dy) { this.lookDX += dx; this.lookDY += dy; }

  trigger(action) { if (this.enabled) this.actions.add(action); }

  consume(action) {
    if (this.actions.has(action)) { this.actions.delete(action); return true; }
    return false;
  }

  key(...codes) { return codes.some((c) => this.keys.has(c)); }

  _pollGamepad() {
    if (this.gamepadIndex === null || !navigator.getGamepads) return null;
    const gp = navigator.getGamepads()[this.gamepadIndex];
    if (!gp) return null;
    const dz = (v) => (Math.abs(v) < 0.15 ? 0 : v);
    const btn = (i) => !!gp.buttons[i]?.pressed;
    const val = (i) => gp.buttons[i]?.value || 0;
    const edge = (i, action) => {
      const p = btn(i);
      if (p && !this._padPrev[i]) this.trigger(action);
      this._padPrev[i] = p;
    };
    edge(0, 'interact'); edge(3, 'enterExit'); edge(9, 'pause'); edge(8, 'map'); edge(2, 'inventory');
    edge(1, 'jump'); edge(12, 'lights'); edge(13, 'camera'); edge(14, 'indicatorLeft'); edge(15, 'indicatorRight');
    const rx = dz(gp.axes[2] || 0), ry = dz(gp.axes[3] || 0);
    if (rx || ry) this.addLook(rx * 9, ry * 7);
    const lx = dz(gp.axes[0] || 0), ly = dz(gp.axes[1] || 0);
    if (lx || ly || val(7) > 0.05 || val(6) > 0.05) this.lastDevice = 'gamepad';
    return { steer: lx, throttle: val(7), brake: val(6), handbrake: btn(1), moveX: lx, moveY: -ly, run: btn(10) || btn(4) };
  }

  update() {
    const k = (c) => this.keys.has(c);
    const up = k('KeyW') || k('ArrowUp');
    const down = k('KeyS') || k('ArrowDown');
    const left = k('KeyA') || k('ArrowLeft');
    const right = k('KeyD') || k('ArrowRight');
    const kb = {
      steer: (right ? 1 : 0) - (left ? 1 : 0),
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      handbrake: k('Space'),
      moveX: (right ? 1 : 0) - (left ? 1 : 0),
      moveY: (up ? 1 : 0) - (down ? 1 : 0),
      run: k('ShiftLeft') || k('ShiftRight')
    };
    const gp = this._pollGamepad() || { steer: 0, throttle: 0, brake: 0, handbrake: false, moveX: 0, moveY: 0, run: false };
    const t = this.touch;
    const s = this.state;
    if (!this.enabled) {
      s.steer = s.throttle = s.brake = s.moveX = s.moveY = 0; s.handbrake = s.run = false; return;
    }
    const pick = (...v) => v.reduce((best, x) => (Math.abs(x) > Math.abs(best) ? x : best), 0);
    s.steer = clamp(pick(kb.steer, gp.steer, t.steer), -1, 1);
    s.throttle = clamp(Math.max(kb.throttle, gp.throttle, t.throttle), 0, 1);
    s.brake = clamp(Math.max(kb.brake, gp.brake, t.brake), 0, 1);
    s.handbrake = kb.handbrake || gp.handbrake || t.handbrake;
    s.moveX = clamp(pick(kb.moveX, gp.moveX, t.moveX), -1, 1);
    s.moveY = clamp(pick(kb.moveY, gp.moveY, t.moveY), -1, 1);
    s.run = kb.run || gp.run || t.run;
    this.horn = k('KeyH') || this.touchHorn === true;
  }

  /** Called once per rendered frame after gameplay has read the input. */
  endFrame() {
    this.actions.clear();
    this.lookDX = 0;
    this.lookDY = 0;
  }

  clearAll() {
    this.keys.clear();
    this.actions.clear();
    this.lookDX = this.lookDY = 0;
    Object.assign(this.touch, { steer: 0, throttle: 0, brake: 0, handbrake: false, moveX: 0, moveY: 0, run: false });
  }
}
