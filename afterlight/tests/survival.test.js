import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Survival } from '../src/gameplay/Survival.js';
import { stubGame } from './helpers.js';

test('hunger and thirst drain over game time, faster when running', () => {
  const s1 = new Survival(stubGame()), s2 = new Survival(stubGame());
  s1.update(1, 60, { running: false });
  s2.update(1, 60, { running: true });
  assert.ok(s1.hunger < 72 && s1.thirst < 64);
  assert.ok(s2.thirst < s1.thirst);
});

test('starvation and dehydration kill and report the cause', () => {
  const g = stubGame();
  const s = new Survival(g);
  s.hunger = 0; s.thirst = 0;
  for (let i = 0; i < 200 && !s.dead; i++) s.update(1, 10, {});
  assert.ok(s.dead);
  assert.equal(s.causeOfDeath, 'dehydration');
  assert.ok(g.events.some((e) => e.type === 'player:died'));
});

test('consuming items applies their effects', () => {
  const s = new Survival(stubGame());
  s.hunger = 10;
  s.consume('canned_beans');
  assert.equal(s.hunger, 42);
  s.bleeding = true;
  s.consume('bandage');
  assert.equal(s.bleeding, false);
  s.sick = 100;
  s.consume('antibiotics');
  assert.equal(s.sick, 0);
});

test('stamina drains while sprinting and locks when exhausted', () => {
  const s = new Survival(stubGame());
  for (let i = 0; i < 80; i++) s.update(0.1, 0.1, { running: true });
  assert.equal(s.canSprint, false);
  for (let i = 0; i < 60; i++) s.update(0.1, 0.1, { running: false });
  assert.equal(s.canSprint, true);
});

test('difficulty scales the drain', () => {
  const easy = new Survival(stubGame({ settings: { difficultyScale: 0.6 } }));
  const hard = new Survival(stubGame({ settings: { difficultyScale: 1.45 } }));
  easy.update(1, 100, {}); hard.update(1, 100, {});
  assert.ok(hard.thirst < easy.thirst);
});
