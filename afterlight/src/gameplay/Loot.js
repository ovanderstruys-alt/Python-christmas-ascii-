// Randomised, deterministic loot. Every container rolls its contents from a loot table using a stream
// seeded by the run seed and the container id, so the same container always holds the same items in a
// given playthrough (and a new game reshuffles everything).
import { RNG, hashString } from '../core/Random.js';

const T = (id, w, min = 1, max = 1, extra = null) => ({ id, w, min, max, extra });

export const LOOT_TABLES = {
  kitchen: [T('canned_beans', 8, 1, 2), T('canned_peaches', 6), T('crackers', 6), T('soda', 5), T('water_bottle', 5), T('chips', 5), T('energy_bar', 3), T('empty_bottle', 3)],
  fridge: [T('soda', 8, 1, 2), T('water_bottle', 7, 1, 2), T('canned_peaches', 2), T('empty_bottle', 3)],
  store: [T('chips', 6, 1, 2), T('crackers', 5), T('soda', 6), T('water_bottle', 5), T('energy_bar', 5), T('canned_beans', 4), T('batteries', 3), T('duct_tape', 2), T('purification_tablets', 2, 1, 3)],
  medical: [T('bandage', 8, 1, 3), T('painkillers', 7, 1, 2), T('antibiotics', 4), T('medkit', 2), T('purification_tablets', 4, 2, 5)],
  tools: [T('scrap_metal', 7, 1, 2), T('duct_tape', 6), T('batteries', 4, 1, 2), T('siphon_hose', 2), T('tyre_kit', 2), T('repair_kit', 1), T('crowbar', 1), T('flashlight', 1)],
  office: [T('crackers', 4), T('soda', 3), T('energy_bar', 4), T('batteries', 4), T('painkillers', 3), T('duct_tape', 2), T('water_bottle', 3)],
  locker: [T('bandage', 4), T('energy_bar', 4), T('batteries', 4), T('flashlight', 1), T('crowbar', 2), T('mre', 2), T('water_bottle', 3), T('painkillers', 3)],
  crate: [T('scrap_metal', 6, 1, 3), T('canned_beans', 3, 1, 2), T('mre', 2), T('duct_tape', 3), T('water_bottle', 3), T('tyre_kit', 1), T('empty_bottle', 3)],
  car: [T('water_bottle', 4), T('energy_bar', 4), T('chips', 3), T('painkillers', 3), T('batteries', 2), T('bandage', 3), T('duct_tape', 2), T('empty_bottle', 3), T('scrap_metal', 2)],
  trunk: [T('scrap_metal', 5, 1, 2), T('jerry_can', 2, 1, 1, { fuel: [0, 4] }), T('tyre_kit', 2), T('water_bottle', 3), T('duct_tape', 3), T('empty_bottle', 3)],
  mailbox: [T('batteries', 3), T('painkillers', 3), T('energy_bar', 3), T('purification_tablets', 2)],
  military: [T('mre', 6, 1, 2), T('water_bottle', 5, 1, 2), T('medkit', 2), T('bandage', 4, 1, 2), T('batteries', 3)],
  // Scavenger caches hidden up high: the climb is worth it
  cache: [T('mre', 5, 1, 2), T('water_bottle', 6, 1, 2), T('energy_bar', 4, 1, 2), T('medkit', 2), T('bandage', 4, 1, 2), T('repair_kit', 2), T('tyre_kit', 2),
    T('batteries', 4, 1, 2), T('purification_tablets', 3, 2, 4), T('scrap_metal', 3, 1, 2), T('jerry_can', 2, 1, 1, { fuel: [3, 7] })]
};

// Average number of item rolls per container kind; some come up empty (already looted by others).
const ROLLS = {
  fridge: [0, 2], cabinet: [0, 2], medicine: [1, 3], locker: [0, 2], crate: [1, 3], toolbox: [1, 3], desk: [0, 2],
  counter: [0, 2], mailbox: [0, 1], cooler: [0, 2], glovebox: [0, 2], trunk: [0, 2], shelf: [1, 2], vending: [2, 4], cache: [2, 3]
};

/**
 * Roll loot for a container.
 * @param {number} runSeed
 * @param {string} id container id (stable)
 * @param {string} kind container kind (fridge, cabinet, ...)
 * @param {string} table loot table name
 * @param {string[]} guaranteed item ids always included
 */
export function rollLoot(runSeed, id, kind, table, guaranteed = []) {
  const rng = new RNG(runSeed).fork(hashString(id));
  const items = [];
  const add = (iid, n, extra) => {
    const existing = items.find((s) => s.id === iid && !extra);
    if (existing && !extra) existing.n += n;
    else items.push({ id: iid, n, ...(extra || {}) });
  };
  for (const g of guaranteed) {
    if (typeof g === 'string') add(g, 1);
    else add(g.id, g.n || 1, g.fuel !== undefined ? { fuel: g.fuel } : null);
  }
  const [lo, hi] = ROLLS[kind] || [0, 2];
  const n = rng.int(lo, hi);
  const entries = LOOT_TABLES[table] || LOOT_TABLES.kitchen;
  for (let i = 0; i < n; i++) {
    const e = rng.weighted(entries);
    let extra = null;
    if (e.extra?.fuel) extra = { fuel: Math.round(rng.range(e.extra.fuel[0], e.extra.fuel[1]) * 10) / 10 };
    add(e.id, rng.int(e.min, e.max), extra);
  }
  return items;
}

/** Table used for loose pickups by interior type. */
export const INTERIOR_TABLE = {
  store: 'store', gasShop: 'store', market: 'store', cafe: 'kitchen', diner: 'kitchen', pharmacy: 'medical', hospital: 'medical',
  garage: 'tools', hardware: 'tools', warehouse: 'crate', office: 'office', radio: 'office', police: 'locker',
  apartment: 'kitchen', house: 'kitchen', church: 'kitchen'
};

export function rollPickup(runSeed, id, table) {
  const rng = new RNG(runSeed).fork(hashString(id));
  const e = rng.weighted(LOOT_TABLES[table] || LOOT_TABLES.store);
  const out = { id: e.id, n: 1 };
  if (e.extra?.fuel) out.fuel = Math.round(rng.range(e.extra.fuel[0], e.extra.fuel[1]) * 10) / 10;
  return out;
}
