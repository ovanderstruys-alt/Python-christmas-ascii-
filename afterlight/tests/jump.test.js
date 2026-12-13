// Jumping and climbing: the character controller against hand-placed obstacles on flat ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CharacterController, JUMP } from '../src/physics/CharacterController.js';
import { PhysicsWorld } from '../src/physics/PhysicsWorld.js';

const flat = { height: () => 0, sample: (x, z, out) => { if (out) out.surface = 0; return 0; } };
const DT = 1 / 60;

function setup(build = () => {}) {
  const world = new PhysicsWorld();
  build(world);
  const c = new CharacterController(world, flat);
  c.teleport(0, 0);
  return c;
}

/** Run for `seconds` moving with velocity (vx, vz); jumpAt = list of times to press jump. Returns all events. */
function run(c, seconds, vx = 0, vz = 0, jumpAt = []) {
  const events = [];
  const pending = [...jumpAt];
  let maxY = c.pos.y;
  for (let t = 0; t < seconds; t += DT) {
    let jump = false;
    if (pending.length && t >= pending[0]) { pending.shift(); jump = true; }
    c.update(DT, new THREE.Vector3(vx, 0, vz), jump, true);
    events.push(...c.events.map((e) => (typeof e === 'string' ? e : { ...e })));
    maxY = Math.max(maxY, c.pos.y);
  }
  return { events, maxY };
}

/** Like run, but stops moving once cond() holds and lets the character settle. */
function runUntil(c, seconds, vx, vz, jumpAt, cond) {
  const events = [];
  const pending = [...jumpAt];
  for (let t = 0; t < seconds && !cond(); t += DT) {
    let jump = false;
    if (pending.length && t >= pending[0]) { pending.shift(); jump = true; }
    c.update(DT, new THREE.Vector3(vx, 0, vz), jump, true);
    events.push(...c.events);
  }
  events.push(...run(c, 0.6).events);
  return { events };
}

test('standing jump reaches about 1.1 m and lands again', () => {
  const c = setup();
  const { events, maxY } = run(c, 1.5, 0, 0, [0.1]);
  assert.ok(events.includes('jump'));
  assert.ok(maxY > 1.0 && maxY < 1.3, `apex ${maxY}`);
  const land = events.find((e) => e.type === 'land');
  assert.ok(land, 'landed');
  assert.ok(c.onGround);
  assert.equal(c.pos.y, 0);
  assert.ok(land.drop > 1.0 && land.drop < 1.3);
});

test('a waist-high crate blocks walking but can be jumped onto', () => {
  const c = setup((w) => w.addBox(0, 2, 0.55, 0.55, 0, -1, 0.85, { type: 'crate' }));
  run(c, 1.5, 0, 2);
  assert.ok(c.pos.z < 1.2, 'blocked without jumping');
  assert.equal(c.pos.y, 0);
  runUntil(c, 1.5, 0, 2, [0], () => c.onGround && c.pos.y > 0.8);
  assert.ok(Math.abs(c.pos.y - 0.85) < 0.02, `on top of the crate (y=${c.pos.y})`);
  assert.ok(c.pos.z > 1.45 && c.pos.z < 2.55);
});

test('jumping at a car-roof-high ledge climbs onto it (mantle)', () => {
  const c = setup((w) => w.addBox(0, 2.5, 1.0, 1.0, 0, -1, 1.5, { type: 'wreck' }));
  run(c, 1.0, 0, 2);
  const { events } = runUntil(c, 2.0, 0, 2, [0], () => c.onGround && c.pos.y > 1.4);
  assert.ok(events.includes('mantle'), 'mantled');
  assert.ok(Math.abs(c.pos.y - 1.5) < 0.02, `on the roof (y=${c.pos.y})`);
});

test('a container-high wall cannot be climbed from the ground', () => {
  const c = setup((w) => w.addBox(0, 3, 3, 1.2, 0, -1, 2.6, { type: 'container' }));
  run(c, 1.0, 0, 2);
  run(c, 3.0, 0, 2, [0, 0.9, 1.8]);
  assert.ok(c.pos.y < 0.01, `still on the ground (y=${c.pos.y})`);
});

test('crate stairs lead up onto a container', () => {
  const c = setup((w) => {
    w.addBox(0, 1.5, 0.55, 0.55, 0, -1, 0.85, { type: 'crate' });
    w.addBox(0, 2.6, 0.55, 0.55, 0, -1, 1.7, { type: 'crate' });
    w.addBox(0, 4.4, 1.2, 1.25, 0, -1, 2.6, { type: 'container' });
  });
  runUntil(c, 4.0, 0, 2.2, [0, 0.9, 1.8, 2.7], () => c.onGround && c.pos.y > 2.5);
  assert.ok(Math.abs(c.pos.y - 2.6) < 0.02, `on the container (y=${c.pos.y})`);
});

test('walking off a high platform reports the fall height', () => {
  const c = setup((w) => w.addBox(0, 0, 1.5, 1.5, 0, -1, 4.6, { type: 'scaffold' }));
  c.teleport(0, 0, 4.6);
  const { events } = run(c, 3.0, 0, 2);
  const land = events.find((e) => e.type === 'land');
  assert.ok(land, 'landed');
  assert.ok(land.drop > 4.4 && land.drop < 4.8, `drop ${land.drop}`);
  assert.equal(c.pos.y, 0);
});

test('head bumps under a low platform; you can walk underneath it', () => {
  const c = setup((w) => w.addBox(0, 0, 2, 2, 0, 2.3, 2.45, { type: 'loft' }));
  const { events, maxY } = run(c, 1.2, 0, 0, [0]);
  assert.ok(events.includes('bump'));
  assert.ok(maxY + c.height <= 2.31, `head stayed below the platform (${maxY + c.height})`);
  run(c, 1.0, 0, 2);
  assert.ok(c.pos.z > 1.5, 'walked under the platform');
});

test('a running jump clears the 2.8 m container gap; walking jumps and step-offs do not', () => {
  const off = 1.22 + 1.4;
  const build = (w) => {
    w.addBox(0, -off, 3, 1.22, 0, -1, 2.6, { type: 'container' });
    w.addBox(0, off, 3, 1.22, 0, -1, 2.6, { type: 'container' });
  };
  const edge = -off + 1.22;
  const c = setup(build);
  c.teleport(0, edge - 1.6, 2.6);
  runUntil(c, 3, 0, 4.7, [0.3], () => c.onGround && c.pos.z > 0.5);
  assert.ok(c.pos.y > 2.55, `running jump made it across (y=${c.pos.y}, z=${c.pos.z})`);
  const w = setup(build);
  w.teleport(0, edge - 0.6, 2.6);
  run(w, 2.5, 0, 2.0, [0.28]);   // walking pace, jump right at the edge
  assert.ok(w.pos.y < 0.01, `walking jump falls short (y=${w.pos.y}, z=${w.pos.z})`);
  const d = setup(build);
  d.teleport(0, edge - 0.3, 2.6);
  run(d, 2.5, 0, 1.0);            // shuffle off the edge without jumping
  assert.ok(d.pos.y < 0.01, 'fell into the gap');
});

test('vehicle-only blockers do not stop people on foot', () => {
  const c = setup((w) => w.addBox(0, 3, 4, 2, 0, -1, 2.2, { type: 'barricade', vehicleOnly: true }));
  run(c, 3.0, 0, 2);
  assert.ok(c.pos.z > 4.5, `walked through (z=${c.pos.z})`);
});

test('jump input is buffered briefly before landing', () => {
  const c = setup();
  run(c, 0.2, 0, 0, [0]);
  // press again just before touching down: it should fire on landing
  const airtime = (2 * JUMP.speed) / JUMP.gravity;
  const { events } = run(c, airtime + 0.5, 0, 0, [airtime - 0.25]);
  assert.ok(events.filter((e) => e === 'jump').length === 1, 'buffered jump fired');
});
