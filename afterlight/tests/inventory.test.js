import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Inventory } from '../src/gameplay/Inventory.js';
import { ITEMS, RECIPES, stackWeight } from '../src/gameplay/Items.js';

test('stacks respect the per-item stack size and slot count', () => {
  const inv = new Inventory('bp', 2, 100);
  assert.equal(inv.add('canned_beans', 6), 6);
  assert.equal(inv.items.length, 2); // 4 + 2
  assert.equal(inv.add('canned_beans', 5), 2); // only room left in the second stack
  assert.equal(inv.count('canned_beans'), 8);
  assert.equal(inv.add('soda', 1), 0); // no free slot
});

test('weight limit blocks heavy items', () => {
  const inv = new Inventory('bp', 12, 3);
  assert.equal(inv.add('repair_kit', 2), 1);
  assert.ok(inv.weight <= inv.maxWeight + 1e-9);
  assert.equal(inv.add('crowbar', 1), 0);
});

test('jerry cans never stack and carry fuel weight', () => {
  const inv = new Inventory('bp', 12, 40);
  inv.add('jerry_can', 1, { fuel: 8 });
  inv.add('jerry_can', 1, { fuel: 0 });
  assert.equal(inv.items.length, 2);
  assert.equal(stackWeight(inv.items[0]), ITEMS.jerry_can.weight + 8 * 0.75);
});

test('transfer moves items between inventories and keeps extras', () => {
  const a = new Inventory('a', 4, 50), b = new Inventory('b', 4, 50);
  a.add('jerry_can', 1, { fuel: 5.5 });
  a.add('water_bottle', 3);
  assert.equal(a.transfer(a.items[0], b), 1);
  assert.equal(b.items[0].fuel, 5.5);
  assert.equal(a.transfer(a.find('water_bottle'), b, 2), 2);
  assert.equal(a.count('water_bottle'), 1);
  assert.equal(b.count('water_bottle'), 2);
});

test('serialize / restore round trip drops unknown items', () => {
  const a = new Inventory('a', 6, 50);
  a.add('bandage', 3); a.add('jerry_can', 1, { fuel: 2 });
  const data = a.serialize();
  data.push({ id: 'not_an_item', n: 1 });
  const b = new Inventory('b', 6, 50);
  b.restore(data);
  assert.deepEqual(b.serialize(), a.serialize());
});

test('every recipe references real items', () => {
  for (const r of RECIPES) {
    assert.ok(ITEMS[r.out], r.out);
    for (const id of Object.keys(r.needs)) assert.ok(ITEMS[id], id);
  }
});
