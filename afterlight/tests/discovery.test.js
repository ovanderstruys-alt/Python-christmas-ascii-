import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Discovery } from '../src/gameplay/Discovery.js';
import { generateCity } from '../src/world/CityGenerator.js';
import { stubGame } from './helpers.js';

const city = generateCity(1987);
const game = stubGame({ world: { city, poi: (id) => city.pois.find((p) => p.id === id) } });

test('exploring reveals fog and discovers locations', () => {
  const d = new Discovery(game);
  const gas = city.pois.find((p) => p.id === 'gas');
  d.update(1, { x: gas.x, z: gas.z }, false);
  assert.ok(d.explored(gas.x, gas.z));
  assert.ok(d.visited.has('gas'));
  assert.ok(game.events.some((e) => e.type === 'discover' && e.payload.poi.id === 'gas'));
});

test('fog-of-war survives a save round trip', () => {
  const d = new Discovery(game);
  for (let i = 0; i < 20; i++) { d.timer = 0; d.update(1, { x: -300 + i * 30, z: 100 }, true); }
  d.reveal(['radio'], true);
  const copy = new Discovery(game);
  copy.restore(JSON.parse(JSON.stringify(d.serialize())));
  assert.deepEqual(Array.from(copy.fog), Array.from(d.fog));
  assert.ok(copy.revealed.has('radio'));
});
