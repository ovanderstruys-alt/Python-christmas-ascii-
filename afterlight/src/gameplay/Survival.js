// Survival needs: health, hunger, thirst, stamina, sickness and bleeding.
// Rates are per in-game minute and scaled by difficulty. Running, sickness and starvation interact,
// so food, water and medicine are always a trade-off against weight and time.
import { clamp } from '../core/math.js';
import { ITEMS } from './Items.js';

export class Survival {
  constructor(game) {
    this.game = game;
    this.reset();
  }

  reset() {
    this.health = 100;
    this.hunger = 72;     // 100 = full
    this.thirst = 64;
    this.stamina = 100;
    this.sick = 0;        // minutes of sickness remaining
    this.bleeding = false;
    this.exhaustedLock = false;
    this.dead = false;
    this.causeOfDeath = '';
    this.warned = {};
  }

  get canSprint() { return !this.exhaustedLock && this.stamina > 2; }

  /** dt: real seconds, gm: game minutes elapsed. */
  update(dt, gm, ctx) {
    if (this.dead) return;
    const d = this.game.settings.difficultyScale;
    const bus = this.game.bus;
    // Needs drain
    let hungerRate = 0.062, thirstRate = 0.09;
    if (ctx.running) { hungerRate *= 1.6; thirstRate *= 1.9; }
    if (ctx.inCar) { hungerRate *= 0.85; thirstRate *= 0.85; }
    if (this.sick > 0) thirstRate *= 1.6;
    this.hunger = clamp(this.hunger - hungerRate * gm * d, 0, 100);
    this.thirst = clamp(this.thirst - thirstRate * gm * d, 0, 100);
    // Stamina (real-time)
    if (ctx.running) {
      this.stamina = Math.max(0, this.stamina - dt * 14);
      if (this.stamina <= 0) this.exhaustedLock = true;
    } else {
      const regen = (this.hunger > 15 && this.thirst > 15 ? 11 : 4) * (ctx.wetCold ? 0.7 : 1);
      this.stamina = Math.min(100, this.stamina + dt * regen);
      if (this.stamina > 35) this.exhaustedLock = false;
    }
    // Health
    let dmg = 0;
    if (this.hunger <= 0) dmg += 0.22 * gm;
    if (this.thirst <= 0) dmg += 0.34 * gm;
    if (this.sick > 0) { dmg += 0.05 * gm; this.sick = Math.max(0, this.sick - gm); if (this.sick === 0) bus.emit('toast', { text: 'You feel better.', kind: 'good' }); }
    if (this.bleeding) dmg += 0.2 * gm;
    if (dmg > 0) this.damage(dmg * d, this.thirst <= 0 ? 'dehydration' : this.hunger <= 0 ? 'starvation' : this.bleeding ? 'blood loss' : 'illness', true);
    else if (this.hunger > 55 && this.thirst > 55 && this.sick === 0) this.health = Math.min(100, this.health + 0.05 * gm);

    // Warnings (once per threshold crossing)
    this._warn('hunger', this.hunger < 25, 'You are getting very hungry.');
    this._warn('thirst', this.thirst < 25, 'You are badly dehydrated. Find water.');
    this._warn('health', this.health < 30, 'Your health is low.');
  }

  _warn(key, cond, text) {
    if (cond && !this.warned[key]) { this.warned[key] = true; this.game.bus.emit('toast', { text, kind: 'warn' }); this.game.bus.emit('sfx', { name: 'warn' }); }
    if (!cond) this.warned[key] = false;
  }

  damage(amount, cause = 'injuries', quiet = false) {
    if (this.dead || amount <= 0) return;
    this.health = Math.max(0, this.health - amount);
    if (!quiet) this.game.bus.emit('player:hurt', { amount });
    if (this.health <= 0) {
      this.dead = true;
      this.causeOfDeath = cause;
      this.game.bus.emit('player:died', { cause });
    }
  }

  /** Apply an item's `use` block. Returns a feedback string. */
  consume(itemId) {
    const def = ITEMS[itemId];
    const u = def?.use;
    if (!u) return null;
    const parts = [];
    if (u.hunger) { this.hunger = clamp(this.hunger + u.hunger, 0, 100); parts.push(`${u.hunger > 0 ? '+' : ''}${u.hunger} food`); }
    if (u.thirst) { this.thirst = clamp(this.thirst + u.thirst, 0, 100); parts.push(`${u.thirst > 0 ? '+' : ''}${u.thirst} water`); }
    if (u.health) { this.health = clamp(this.health + u.health, 0, 100); parts.push(`+${u.health} health`); }
    if (u.stamina) { this.stamina = clamp(this.stamina + u.stamina, 0, 100); }
    if (u.bleeding && this.bleeding) { this.bleeding = false; parts.push('bleeding stopped'); }
    if (u.cure && this.sick > 0) { this.sick = 0; parts.push('sickness cured'); }
    if (u.sickChance && Math.random() < u.sickChance) {
      this.sick = Math.max(this.sick, 360);
      this.game.bus.emit('toast', { text: 'Your stomach turns. You feel sick.', kind: 'bad' });
    }
    return parts.join(', ');
  }

  /** Sleeping: time passes, needs drain at a reduced rate, health recovers if fed. */
  rest(minutes) {
    const fed = this.hunger > 20 && this.thirst > 20;
    this.hunger = clamp(this.hunger - minutes * 0.03, 0, 100);
    this.thirst = clamp(this.thirst - minutes * 0.045, 0, 100);
    if (fed) this.health = clamp(this.health + minutes * 0.06, 0, 100);
    this.stamina = 100;
    this.exhaustedLock = false;
    if (this.sick > 0) this.sick = Math.max(0, this.sick - minutes * 1.5);
  }

  serialize() { return { health: this.health, hunger: this.hunger, thirst: this.thirst, stamina: this.stamina, sick: this.sick, bleeding: this.bleeding }; }
  restore(s) { if (!s) return; this.reset(); Object.assign(this, s); this.dead = this.health <= 0; }
}
