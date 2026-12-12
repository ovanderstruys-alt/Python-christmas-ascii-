// Slot + weight limited inventory. Used for the backpack and for the car's trunk.
// Stacks are { id, n, fuel? }. Jerry cans never stack so each keeps its own fuel level.
import { ITEMS, stackWeight } from './Items.js';

export class Inventory {
  constructor(name, slots, maxWeight, bus = null) {
    this.name = name;
    this.slots = slots;
    this.maxWeight = maxWeight;
    this.items = [];
    this.bus = bus;
  }

  get weight() { return this.items.reduce((w, s) => w + stackWeight(s), 0); }
  get free() { return this.slots - this.items.length; }

  count(id) { return this.items.reduce((n, s) => n + (s.id === id ? s.n : 0), 0); }
  has(id, n = 1) { return this.count(id) >= n; }
  find(id, pred = null) { return this.items.find((s) => s.id === id && (!pred || pred(s))); }

  /** How many of `id` would fit right now (weight, stack and slot limits). */
  fits(id, n = 1, extra = null) {
    const def = ITEMS[id];
    if (!def) return 0;
    const unit = def.weight + (extra?.fuel ? extra.fuel * 0.75 : 0);
    const byWeight = unit > 0 ? Math.floor((this.maxWeight - this.weight + 1e-6) / unit) : n;
    let room = 0;
    if (!extra) for (const s of this.items) if (s.id === id && !s.fuel) room += Math.max(0, def.stack - s.n);
    room += this.free * def.stack;
    return Math.max(0, Math.min(n, byWeight, room));
  }

  add(id, n = 1, extra = null) {
    const def = ITEMS[id];
    const can = this.fits(id, n, extra);
    let left = can;
    if (left <= 0) return 0;
    if (!extra) {
      for (const s of this.items) {
        if (left <= 0) break;
        if (s.id !== id || s.fuel !== undefined) continue;
        const k = Math.min(left, def.stack - s.n);
        if (k > 0) { s.n += k; left -= k; }
      }
    }
    while (left > 0 && this.items.length < this.slots) {
      const k = Math.min(left, extra ? 1 : def.stack);
      this.items.push({ id, n: k, ...(extra || {}) });
      left -= k;
    }
    this.changed();
    return can - left;
  }

  /** Remove n of `id` (from the smallest stacks first). Returns the number removed. */
  remove(id, n = 1) {
    let left = n;
    const stacks = this.items.filter((s) => s.id === id).sort((a, b) => a.n - b.n);
    for (const s of stacks) {
      if (left <= 0) break;
      const k = Math.min(left, s.n);
      s.n -= k; left -= k;
    }
    this.items = this.items.filter((s) => s.n > 0);
    this.changed();
    return n - left;
  }

  removeStack(stack, n = stack.n) {
    const k = Math.min(n, stack.n);
    stack.n -= k;
    if (stack.n <= 0) this.items.splice(this.items.indexOf(stack), 1);
    this.changed();
    return k;
  }

  /** Move a stack (or part) to another inventory. Returns moved count. */
  transfer(stack, other, n = stack.n) {
    const extra = stack.fuel !== undefined ? { fuel: stack.fuel } : null;
    const moved = other.add(stack.id, Math.min(n, stack.n), extra);
    if (moved > 0) this.removeStack(stack, moved);
    return moved;
  }

  changed() { this.bus?.emit('inventory:change', this); }

  serialize() { return this.items.map((s) => ({ ...s })); }
  restore(list) { this.items = (list || []).filter((s) => ITEMS[s.id]).map((s) => ({ ...s })); this.changed(); }
}
