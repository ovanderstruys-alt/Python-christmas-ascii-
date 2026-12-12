// Save / load through localStorage (with an in-memory fallback when storage is blocked).
// One autosave slot (written every minute and at key moments) and one manual slot.
import { readJSON, writeJSON, removeKey, storageAvailable } from '../core/Storage.js';

export const SAVE_VERSION = 3;
const KEYS = { auto: 'afterlight.save.auto.v3', manual: 'afterlight.save.manual.v3' };

export class SaveSystem {
  constructor(game) {
    this.game = game;
    this.autoTimer = 60;
  }

  get persistent() { return storageAvailable(); }

  snapshot() {
    const g = this.game;
    return {
      version: SAVE_VERSION,
      savedAt: Date.now(),
      runSeed: g.world.runSeed,
      time: { minutes: g.world.dayNight.minutes, day: g.world.dayNight.day },
      weather: g.world.weather.serialize(),
      inCar: g.inCar,
      player: g.player.serialize(),
      car: g.car.serialize(),
      survival: g.survival.serialize(),
      inventory: g.inventory.serialize(),
      trunk: g.trunk.serialize(),
      missions: g.missions.serialize(),
      discovery: g.discovery.serialize(),
      world: g.world.serialize(),
      flags: { ...g.flags },
      stats: { ...g.stats },
      summary: {
        day: g.world.dayNight.day, clock: g.world.dayNight.clockString(),
        mission: g.missions.current?.title || 'Escaped', health: Math.round(g.survival.health)
      }
    };
  }

  save(slot = 'manual') {
    const ok = writeJSON(KEYS[slot], this.snapshot());
    return ok;
  }

  read(slot) {
    const s = readJSON(KEYS[slot], null);
    if (!s || s.version !== SAVE_VERSION) return null;
    return s;
  }

  /** Most recent save across both slots. */
  latest() {
    const a = this.read('auto'), m = this.read('manual');
    if (a && m) return a.savedAt > m.savedAt ? a : m;
    return a || m;
  }

  has() { return !!this.latest(); }

  clear() { removeKey(KEYS.auto); removeKey(KEYS.manual); }

  update(dt) {
    this.autoTimer -= dt;
    if (this.autoTimer <= 0) {
      this.autoTimer = 60;
      this.save('auto');
      this.game.bus.emit('autosave');
    }
  }

  autosaveNow() { this.autoTimer = 60; this.save('auto'); this.game.bus.emit('autosave'); }
}
