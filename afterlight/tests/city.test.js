import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCity, CITY, POI_DEFS, locate } from '../src/world/CityGenerator.js';

const city = generateCity(1987);

test('generation is deterministic', () => {
  const again = generateCity(1987);
  assert.equal(again.buildings.length, city.buildings.length);
  assert.deepEqual(again.abandonedCars.map((c) => [c.x, c.z]), city.abandonedCars.map((c) => [c.x, c.z]));
});

test('all designed locations exist', () => {
  for (const p of POI_DEFS) assert.ok(city.pois.find((q) => q.id === p.id), p.id);
  assert.ok(city.pois.find((q) => q.id === 'bridge'));
});

test('the start position is on a road', () => {
  const L = locate(city.start.x, city.start.z);
  assert.ok(L.inCity && L.road);
});

test('blocked roads never disconnect the road network', () => {
  const key = (p) => `${p[0]},${p[1]}`;
  const adj = new Map();
  for (const s of city.roadSegments) {
    if (s.blocked) continue;
    for (const [a, b] of [[s.a, s.b], [s.b, s.a]]) {
      if (!adj.has(key(a))) adj.set(key(a), []);
      adj.get(key(a)).push(key(b));
    }
  }
  const seen = new Set(['2,9']);
  const q = ['2,9'];
  while (q.length) for (const n of adj.get(q.shift()) || []) if (!seen.has(n)) { seen.add(n); q.push(n); }
  assert.equal(seen.size, (CITY.blocks + 1) ** 2);
  assert.ok(city.roadSegments.some((s) => s.blocked));
});

test('buildings stay inside their blocks', () => {
  for (const b of city.buildings) {
    assert.ok(b.x0 >= b.block.x0 - 0.01 && b.x1 <= b.block.x1 + 0.01);
    assert.ok(b.z0 >= b.block.z0 - 0.01 && b.z1 <= b.block.z1 + 0.01);
    assert.ok(b.height > 2);
  }
});
