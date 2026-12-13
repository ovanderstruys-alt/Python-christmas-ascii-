// Mission chain and objective tracking. Each mission has a live progress readout, a waypoint for
// the compass / minimap and a completion test evaluated against real game state.
import { CITY } from '../world/CityGenerator.js';

const food = (g) => ['canned_beans', 'canned_peaches', 'energy_bar', 'crackers', 'mre', 'chips', 'apple'].reduce((n, id) => n + g.inventory.count(id) + g.trunk.count(id), 0);
const water = (g) => ['water_bottle', 'soda'].reduce((n, id) => n + g.inventory.count(id) + g.trunk.count(id), 0);
const poi = (g, id) => g.world.poi(id);

export const MISSIONS = [
  {
    id: 'awakening', title: 'Awakening',
    text: 'You came to beside your old car. Check it over: search the glovebox.',
    target: (g) => g.car.pos,
    progress: () => '',
    done: (g) => !!g.flags.glovebox
  },
  {
    id: 'fumes', title: 'Running on Fumes',
    text: 'The tank is almost dry. The Route 9 gas station is across the junction. The pumps have hand cranks. Get at least 10 L into the car.',
    target: (g) => { const p = g.world.cityBuilder.pumps[0]; return p ? { x: p.x, y: 0, z: p.z } : poi(g, 'gas'); },
    progress: (g) => `Fuel in car: ${g.car.fuel.toFixed(1)} / 10 L`,
    done: (g) => g.car.fuel >= 10
  },
  {
    id: 'hood', title: 'Under the Hood',
    text: 'The engine is coughing itself to death. Mercer Auto Repair should have a repair kit. Repair the engine to 70% or better.',
    target: (g) => poi(g, 'garage'),
    progress: (g) => `Engine: ${Math.round(g.car.condition.engine)}% / 70%`,
    done: (g) => g.car.condition.engine >= 70
  },
  {
    id: 'provisions', title: 'Provisions',
    text: 'Nobody crosses the river empty-handed. Gather 3 food and 3 drinks (backpack or trunk). FreshWay Market is a good bet.',
    target: (g) => poi(g, 'market'),
    progress: (g) => `Food ${Math.min(3, food(g))}/3 · Drinks ${Math.min(3, water(g))}/3`,
    done: (g) => food(g) >= 3 && water(g) >= 3
  },
  {
    id: 'static', title: 'Static',
    text: 'Someone is still broadcasting from WAVE 101.4. Reach the radio station and use the transmitter.',
    target: (g) => poi(g, 'radio'),
    progress: () => '',
    done: (g) => !!g.flags.radioUsed
  },
  {
    id: 'cutters', title: 'Cut Loose',
    text: 'The army chained the Northgate Bridge gate. Harlow Hardware had bolt cutters. They keep the good stock up in the storage loft.',
    target: (g) => poi(g, 'hardware'),
    progress: () => '',
    done: (g) => g.inventory.has('bolt_cutters') || g.trunk.has('bolt_cutters')
  },
  {
    id: 'gate', title: 'Northgate',
    text: 'Drive to the checkpoint on Northgate Bridge and cut the chains on the gate.',
    target: (g) => ({ x: 0, y: 0, z: g.world.city.bridge.gateZ + 2 }),
    progress: () => '',
    done: (g) => g.world.landscape.gate.open
  },
  {
    id: 'lastdrive', title: 'The Last Drive',
    text: 'Cross the bridge and follow Route 9 North to the convoy staging area. You will need at least 15 L of fuel.',
    target: () => ({ x: 0, y: 0, z: CITY.exitZ }),
    progress: (g) => `Fuel: ${g.car.fuel.toFixed(1)} / 15 L`,
    done: (g) => g.flags.escaped
  }
];

export class Missions {
  constructor(game) {
    this.game = game;
    this.index = 0;
    this.completed = [];
    this.timer = 0;
  }

  get current() { return MISSIONS[this.index] || null; }
  get finished() { return this.index >= MISSIONS.length; }

  target() { const m = this.current; return m ? m.target(this.game) : null; }
  progress() { const m = this.current; return m ? m.progress(this.game) : ''; }

  update(dt) {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.25;
    // Allow several missions to complete at once if the player did things out of order
    let guard = 0;
    while (this.current && this.current.done(this.game) && guard++ < MISSIONS.length) {
      const m = this.current;
      this.completed.push(m.id);
      this.index++;
      this.game.bus.emit('mission:complete', { mission: m, next: this.current });
    }
  }

  serialize() { return { index: this.index, completed: this.completed }; }
  restore(s) { if (!s) return; this.index = s.index || 0; this.completed = s.completed || []; }
}
