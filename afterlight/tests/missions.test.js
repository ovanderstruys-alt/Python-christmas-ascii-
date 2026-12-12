import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Missions, MISSIONS } from '../src/gameplay/Missions.js';
import { Inventory } from '../src/gameplay/Inventory.js';
import { stubGame } from './helpers.js';

function game() {
  const g = stubGame();
  g.flags = {};
  g.inventory = new Inventory('bp', 12, 40);
  g.trunk = new Inventory('trunk', 20, 80);
  g.car = { fuel: 1.5, condition: { engine: 35 }, pos: { x: 0, y: 0, z: 0 } };
  g.world = { poi: () => ({ x: 1, z: 2 }), city: { bridge: { gateZ: -404 } }, landscape: { gate: { open: false } }, cityBuilder: { pumps: [{ x: 5, z: 6 }] } };
  return g;
}

test('missions complete in order from real game state', () => {
  const g = game();
  const m = new Missions(g);
  const tick = () => { m.timer = 0; m.update(1); };
  tick(); assert.equal(m.current.id, 'awakening');
  g.flags.glovebox = true; tick(); assert.equal(m.current.id, 'fumes');
  g.car.fuel = 12; tick(); assert.equal(m.current.id, 'hood');
  g.car.condition.engine = 75; tick(); assert.equal(m.current.id, 'provisions');
  g.inventory.add('canned_beans', 2); g.trunk.add('mre', 1); g.trunk.add('water_bottle', 3); tick(); assert.equal(m.current.id, 'static');
  g.flags.radioUsed = true; tick(); assert.equal(m.current.id, 'cutters');
  g.trunk.add('bolt_cutters', 1); tick(); assert.equal(m.current.id, 'gate');
  g.world.landscape.gate.open = true; tick(); assert.equal(m.current.id, 'lastdrive');
  g.flags.escaped = true; tick();
  assert.ok(m.finished);
  assert.equal(g.events.filter((e) => e.type === 'mission:complete').length, MISSIONS.length);
});

test('every mission has a target and progress readout', () => {
  const g = game();
  for (const mm of MISSIONS) { const t = mm.target(g); assert.ok(Number.isFinite(t.x) && Number.isFinite(t.z), mm.id); assert.equal(typeof mm.progress(g), 'string'); }
});
