import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollLoot, rollPickup, LOOT_TABLES } from '../src/gameplay/Loot.js';
import { ITEMS } from '../src/gameplay/Items.js';

test('loot is deterministic per run seed and container id', () => {
  const a = rollLoot(42, 'c17', 'cabinet', 'kitchen');
  const b = rollLoot(42, 'c17', 'cabinet', 'kitchen');
  assert.deepEqual(a, b);
});

test('different runs produce different loot somewhere', () => {
  let differ = 0;
  for (let i = 0; i < 30; i++) if (JSON.stringify(rollLoot(1, `c${i}`, 'shelf', 'store')) !== JSON.stringify(rollLoot(2, `c${i}`, 'shelf', 'store'))) differ++;
  assert.ok(differ > 5);
});

test('every loot table entry is a real item and rolls are valid', () => {
  for (const [name, table] of Object.entries(LOOT_TABLES)) {
    for (const e of table) assert.ok(ITEMS[e.id], `${name}:${e.id}`);
    for (let i = 0; i < 20; i++) {
      for (const s of rollLoot(7, `${name}${i}`, 'crate', name)) { assert.ok(ITEMS[s.id]); assert.ok(s.n >= 1); }
      const p = rollPickup(7, `${name}p${i}`, name);
      assert.ok(ITEMS[p.id]);
    }
  }
});

test('guaranteed items are always included', () => {
  const items = rollLoot(3, 'garage-box', 'toolbox', 'tools', [{ id: 'repair_kit', n: 1 }]);
  assert.ok(items.some((s) => s.id === 'repair_kit'));
});
