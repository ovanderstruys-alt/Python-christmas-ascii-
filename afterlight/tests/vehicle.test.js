import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VehiclePhysics, VEHICLE_SPEC } from '../src/physics/VehiclePhysics.js';
import { PhysicsWorld } from '../src/physics/PhysicsWorld.js';
import { Ground } from '../src/world/Ground.js';
import { generateCity, roadCenter, CITY } from '../src/world/CityGenerator.js';

const city = generateCity(1987);
const ground = new Ground(city);
const world = new PhysicsWorld();

function makeCar() {
  const v = new VehiclePhysics(VEHICLE_SPEC);
  // A long straight avenue (x = roadCenter(5)), heading south (+Z)
  const x = roadCenter(5) + 3, z = -300;
  v.reset(x, ground.height(x, z) + 0.75, z, 0);
  v.fuel = 30;
  return v;
}

function run(v, seconds, input) {
  for (let t = 0; t < seconds; t += 1 / 60) v.step(1 / 60, input, ground, world);
}

test('engine will not start without fuel', () => {
  const v = makeCar();
  v.fuel = 0;
  v.startEngine();
  run(v, 2, { steer: 0, throttle: 0, brake: 0, handbrake: false });
  assert.equal(v.engine, 'off');
  assert.ok(v.events.some((e) => e.type === 'startFail'));
});

test('accelerates, burns fuel and brakes to a stop', () => {
  const v = makeCar();
  v.startEngine();
  run(v, 1.5, { steer: 0, throttle: 0, brake: 0, handbrake: false });
  assert.equal(v.engine, 'running');
  const fuel0 = v.fuel;
  run(v, 8, { steer: 0, throttle: 1, brake: 0, handbrake: false });
  const kmh = Math.abs(v.speed) * 3.6;
  assert.ok(kmh > 60, `speed ${kmh}`);
  assert.ok(v.fuel < fuel0);
  assert.ok(v.upY > 0.9, 'stays upright');
  let t = 0;
  while (v.speed > 0.3 && t < 8) { v.step(1 / 60, { steer: 0, throttle: 0, brake: 1, handbrake: false }, ground, world); t += 1 / 60; }
  assert.ok(t < 6, `stopping took ${t.toFixed(1)} s`);
  // Keep holding the brake at a standstill: reverse engages
  run(v, 3, { steer: 0, throttle: 0, brake: 1, handbrake: false });
  assert.ok(v.reversing && v.speed < -1, 'holding brake when stopped reverses');
});

test('a damaged engine is slower', () => {
  const healthy = makeCar(), broken = makeCar();
  broken.condition.engine = 20;
  for (const v of [healthy, broken]) { v.startEngine(); run(v, 1.6, { steer: 0, throttle: 0, brake: 0, handbrake: false }); run(v, 6, { steer: 0, throttle: 1, brake: 0, handbrake: false }); }
  assert.ok(Math.abs(broken.speed) < Math.abs(healthy.speed));
});

test('steering turns the car', () => {
  const v = makeCar();
  v.startEngine();
  run(v, 1.5, { steer: 0, throttle: 0, brake: 0, handbrake: false });
  run(v, 3, { steer: 0, throttle: 0.6, brake: 0, handbrake: false });
  const yaw0 = v.yaw;
  run(v, 1.5, { steer: 1, throttle: 0.4, brake: 0, handbrake: false });
  assert.ok(Math.abs(v.yaw - yaw0) > 0.3);
  void CITY;
});
