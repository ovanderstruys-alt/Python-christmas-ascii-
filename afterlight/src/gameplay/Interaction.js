// Context-sensitive interaction: finds the best thing in front of the player, builds the on-screen
// prompt and performs the action (doors, containers, pickups, notes, wrecks, pumps, rain barrels,
// the bridge gate, the radio, sleeping, and the player's own car). Long actions run as timed tasks
// with a progress ring and can be cancelled by moving away.
import * as THREE from 'three';
import { rollLoot } from './Loot.js';
import { ITEMS, RECIPES } from './Items.js';
import { NOTES } from './Notes.js';
import { Inventory } from './Inventory.js';

const _v = new THREE.Vector3();

export const RADIO_BROADCAST = {
  title: 'WAVE 101.4 — Live',
  text: `You key the transmitter. Static, then a voice, close and tired:

"...hear you. We hear you! This is the Route 9 convoy. We're holding at the staging area past Northgate Bridge, north side, until dawn tomorrow and every dawn after that, as long as we can.

The army chained the gate on the bridge. Harlow Hardware on the west side had bolt cutters. Bring fuel, at least fifteen litres, the road north is long.

Drive safe. We'll leave a light on."`,
  reveals: ['hardware', 'bridge']
};

export class Interaction {
  constructor(game) {
    this.game = game;
    this.target = null;
    this.prompt = null;
    this.busy = null;
    this.scanTimer = 0;
  }

  // ------------------------------------------------------------------------------------------ helpers
  get g() { return this.game; }
  toast(text, kind = 'info') { this.g.bus.emit('toast', { text, kind }); }
  sfx(name) { this.g.bus.emit('sfx', { name }); }

  nearCar(r = 3.6) {
    const g = this.g;
    if (g.inCar) return true;
    return g.player.pos.distanceTo(g.car.pos) < r;
  }

  jerryWithFuel() { return this.g.inventory.items.filter((s) => s.id === 'jerry_can' && (s.fuel || 0) > 0.05).sort((a, b) => b.fuel - a.fuel)[0]; }
  jerryWithRoom() { return this.g.inventory.items.filter((s) => s.id === 'jerry_can' && (s.fuel || 0) < ITEMS.jerry_can.capacity - 0.05).sort((a, b) => (b.fuel || 0) - (a.fuel || 0))[0]; }
  tankRoom() { return this.g.car.physics.spec.tankSize - this.g.car.fuel; }

  /** Run a timed action. fn runs on completion. */
  timed(label, dur, fn, anim = 'search') {
    const g = this.g;
    this.busy = { label, t: 0, dur, fn, start: g.player.pos.clone(), inCar: g.inCar };
    if (!g.inCar) g.player.startAction(anim, dur);
    this.sfx('rummage');
  }

  cancel(reason) {
    if (!this.busy) return;
    this.busy = null;
    if (!this.g.inCar) this.g.player.action = null;
    if (reason) this.toast(reason, 'warn');
  }

  // ------------------------------------------------------------------------------------------ targeting
  scan() {
    const g = this.g;
    if (g.inCar) { this.target = null; this.prompt = this.carPrompt(true); return; }
    const p = g.player.pos;
    const fx = Math.sin(g.player.yaw), fz = Math.cos(g.player.yaw);
    const cx = Math.sin(g.cameraCtl.heading), cz = -Math.cos(g.cameraCtl.heading);
    let best = null, bestScore = Infinity;
    g.world.nearby(p.x, p.z, 4, (o) => {
      if (o.taken || o.hidden) return;
      const dx = o.x - p.x, dz = o.z - p.z, dy = o.y - (p.y + 1.0);
      const d = Math.hypot(dx, dz);
      if (d > o.radius || Math.abs(dy) > 1.6) return;
      // Prefer things in front of the character / camera
      const dir = d > 0.01 ? (dx * fx + dz * fz) / d : 1;
      const dirC = d > 0.01 ? (dx * cx + dz * cz) / d : 1;
      const facing = Math.max(dir, dirC);
      if (facing < -0.2 && d > 0.9) return;
      // Line of sight (walls are colliders; doors themselves are exempt)
      // (stop short of the object so its own collider does not block the ray)
      const stop = o.kind === 'pump' || o.kind === 'wreck' || o.kind === 'barrel' || o.kind === 'gate' ? 1.1 : 0.45;
      if (o.kind !== 'door' && d > stop + 0.1) {
        const t = g.world.physics.raycast(p.x, p.z, o.x - dx / d * stop, o.z - dz / d * stop, p.y + 1.0, 0.02, true);
        if (t < 0.98) return;
      }
      const score = d * (1.6 - facing * 0.6);
      if (score < bestScore) { bestScore = score; best = o; }
    });
    this.target = best;
    this.prompt = best ? this.describe(best) : this.carPrompt(false);
  }

  describe(o) {
    const g = this.g;
    switch (o.kind) {
      case 'door':
        if (o.locked) return { label: g.inventory.has('crowbar') ? 'Pry door open' : 'Locked door', hint: g.inventory.has('crowbar') ? '' : 'Needs a crowbar', enabled: g.inventory.has('crowbar') };
        return { label: o.open ? 'Close door' : 'Open door', enabled: true };
      case 'container':
        return { label: o.opened ? (o.items?.length ? `Open ${o.label}` : `${o.label} (empty)`) : `Search ${o.label}`, enabled: !o.opened || !!o.items?.length };
      case 'pickup': {
        const it = g.world.pickupItem(o);
        return { label: `Take ${ITEMS[it.id].name}${it.n > 1 ? ` ×${it.n}` : ''}`, enabled: true };
      }
      case 'note': return { label: `Read: ${NOTES[o.noteId].title}`, enabled: true };
      case 'wreck': {
        if (!o.searched) return { label: 'Search abandoned car', enabled: true };
        const fuelLeft = (o.car.fuel || 0) - (o.fuelTaken || 0);
        if (fuelLeft > 0.2) {
          const ok = g.inventory.has('siphon_hose') && this.jerryWithRoom();
          return { label: `Siphon fuel (~${fuelLeft.toFixed(1)} L)`, hint: ok ? '' : !g.inventory.has('siphon_hose') ? 'Needs a siphon hose' : 'Needs a jerry can with room', enabled: !!ok };
        }
        if (o.items?.length) return { label: 'Check abandoned car', enabled: true };
        return { label: 'Abandoned car (stripped)', enabled: false };
      }
      case 'pump': {
        if (g.world.state.pumpReserve <= 0.1) return { label: 'Pump (station tanks empty)', enabled: false };
        const carNear = g.car.pos.distanceTo(_v.set(o.x, g.car.pos.y, o.z)) < 8;
        if (carNear && this.tankRoom() > 0.5) return { label: 'Crank fuel into car', hint: `Station: ${g.world.state.pumpReserve.toFixed(0)} L`, enabled: true };
        const can = this.jerryWithRoom();
        return { label: 'Crank fuel into jerry can', hint: can ? '' : 'Park the car here or bring a jerry can', enabled: !!can };
      }
      case 'barrel':
        return { label: `Fill bottle at rain barrel (${Math.floor(o.water)})`, hint: g.inventory.has('empty_bottle') ? '' : 'Needs an empty bottle', enabled: g.inventory.has('empty_bottle') && o.water >= 1 };
      case 'gate':
        if (g.world.landscape.gate.open) return null;
        return { label: 'Cut the chains', hint: g.inventory.has('bolt_cutters') ? '' : 'Needs bolt cutters', enabled: g.inventory.has('bolt_cutters') };
      case 'radio':
        return { label: g.flags.radioUsed ? 'Transmitter (silent)' : 'Use radio transmitter', enabled: !g.flags.radioUsed };
      case 'rest': {
        const h = g.world.dayNight.hours;
        const night = h >= 19 || h < 5;
        return { label: night ? `Sleep on ${o.label.toLowerCase()} until morning` : `Rest on ${o.label.toLowerCase()} (2 h)`, enabled: true };
      }
      default: return null;
    }
  }

  /** Prompt for the player's own car when nothing else is targeted. */
  carPrompt(inside) {
    const g = this.g;
    if (!inside && g.player.pos.distanceTo(g.car.pos) > 3.8) return null;
    if (!g.flags.glovebox) return { label: 'Search the glovebox', enabled: true, car: 'glovebox' };
    const can = this.jerryWithFuel();
    if (can && this.tankRoom() > 0.3) return { label: `Pour fuel into tank (${can.fuel.toFixed(1)} L)`, enabled: true, car: 'refuel' };
    const c = g.car.condition;
    if (g.inventory.has('repair_kit') && (c.engine < 99 || c.body < 99)) return { label: 'Repair the car (repair kit)', enabled: true, car: 'repair' };
    if (g.inventory.has('tyre_kit') && c.tyres < 99) return { label: 'Fix the tyres (tyre kit)', enabled: true, car: 'tyres' };
    if (inside) return null;
    return { label: 'Open trunk', enabled: true, car: 'trunk' };
  }

  // ------------------------------------------------------------------------------------------ actions
  interact() {
    const g = this.g;
    if (this.busy) return;
    const pr = this.prompt;
    if (!pr) return;
    if (pr.enabled === false) { if (pr.hint) this.toast(pr.hint, 'warn'); this.sfx('deny'); return; }
    if (pr.car) return this.carAction(pr.car);
    const o = this.target;
    if (!o) return;
    switch (o.kind) {
      case 'door': return this.doorAction(o);
      case 'container': return this.containerAction(o);
      case 'pickup': return this.pickupAction(o);
      case 'note': return this.readNote(o);
      case 'wreck': return this.wreckAction(o);
      case 'pump': return this.pumpAction(o);
      case 'barrel': return this.timed('Filling bottle', 1.6, () => {
        if (!g.inventory.has('empty_bottle') || o.water < 1) return;
        g.inventory.remove('empty_bottle', 1); g.inventory.add('dirty_water', 1);
        o.water -= 1; g.world.state.barrels[o.id] = o.water;
        this.toast('+ Rainwater (purify before drinking)', 'good'); this.sfx('water');
      }, 'reach');
      case 'gate': return this.timed('Cutting the chains', 3.5, () => {
        g.world.landscape.openGate();
        g.world.state.gateOpen = true;
        this.sfx('chain');
        this.toast('The chains drop. The gate swings open.', 'good');
        g.bus.emit('gate:open');
      }, 'cut');
      case 'radio': return this.timed('Tuning the transmitter', 3.0, () => {
        g.flags.radioUsed = true;
        this.sfx('radio');
        g.ui.openNote({ title: RADIO_BROADCAST.title, text: RADIO_BROADCAST.text });
        g.discovery.reveal(RADIO_BROADCAST.reveals, true);
      }, 'reach');
      case 'rest': return this.restAction(o);
    }
  }

  doorAction(o) {
    const g = this.g;
    if (o.locked) {
      return this.timed('Prying the door', 2.2, () => {
        o.locked = false; g.world.state.broken[o.id] = 1;
        g.world.setDoor(o, true);
        this.sfx('pry');
      }, 'reach');
    }
    // Don't close a door on yourself
    if (o.open && Math.hypot(g.player.pos.x - o.x, g.player.pos.z - o.z) < 0.7) { this.toast('Step out of the doorway first', 'warn'); return; }
    g.world.setDoor(o, !o.open);
    g.player.startAction('reach', 0.45);
    this.sfx(o.open ? 'doorOpen' : 'doorClose');
  }

  containerInventory(id, title, items) {
    const inv = new Inventory(title, 24, 999);
    inv.items = items; // share the array so world state stays in sync
    inv.containerId = id;
    return inv;
  }

  containerAction(o) {
    const g = this.g;
    const open = () => {
      const inv = this.containerInventory(o.id, o.label, o.items);
      g.ui.openContainer(inv, () => { g.world.state.containers[o.id] = inv.items; o.items = inv.items; });
    };
    if (o.opened) { if (o.items.length) open(); return; }
    this.timed(`Searching ${o.label.toLowerCase()}`, o.searchTime || 1.5, () => {
      const items = rollLoot(g.world.runSeed, o.id, o.ctype, o.table, o.guaranteed);
      g.world.openContainer(o, items);
      g.stats.searched++;
      this.sfx(o.mode === 'hinge' ? 'doorOpen' : 'drawer');
      if (items.length) open(); else this.toast(`${o.label}: nothing useful`, 'info');
    }, o.y - g.player.pos.y < 0.9 ? 'search' : 'reach');
  }

  pickupAction(o) {
    const g = this.g;
    const it = g.world.pickupItem(o);
    const extra = it.fuel !== undefined ? { fuel: it.fuel } : null;
    const n = g.inventory.add(it.id, it.n, extra);
    if (n <= 0) { this.toast(g.inventory.free <= 0 ? 'Backpack is full' : 'Too heavy to carry', 'warn'); this.sfx('deny'); return; }
    if (n < it.n) { it.n -= n; this.toast(`+ ${ITEMS[it.id].name} ×${n} (no room for the rest)`, 'good'); }
    else { g.world.markTaken(o); this.toast(`+ ${ITEMS[it.id].name}${n > 1 ? ` ×${n}` : ''}`, 'good'); }
    g.stats.items += n;
    g.player.startAction('reach', 0.5);
    this.sfx('pickup');
  }

  readNote(o) {
    const g = this.g;
    const note = NOTES[o.noteId];
    g.world.markTaken(o);
    g.world.state.notesRead[o.noteId] = 1;
    g.ui.openNote(note);
    g.discovery.reveal(o.reveals || note.reveals, !o.reveals);
    this.sfx('paper');
  }

  wreckAction(o) {
    const g = this.g;
    const save = () => { g.world.saveWreck(o); g.world.state.containers[o.id] = o.items; };
    if (!o.searched) {
      return this.timed('Searching the car', 2.6, () => {
        o.searched = true;
        o.items = rollLoot(g.world.runSeed, o.id, 'car', 'car', []);
        const trunk = rollLoot(g.world.runSeed, `${o.id}:trunk`, 'trunk', 'trunk', []);
        for (const s of trunk) o.items.push(s);
        save();
        g.stats.searched++;
        this.sfx('doorOpen');
        if (o.items.length) g.ui.openContainer(this.containerInventory(o.id, 'Abandoned car', o.items), save);
        else this.toast('Nothing useful in this car', 'info');
      });
    }
    const fuelLeft = (o.car.fuel || 0) - (o.fuelTaken || 0);
    if (fuelLeft > 0.2) {
      return this.timed('Siphoning fuel', 4.0, () => {
        const can = this.jerryWithRoom();
        if (!can) return;
        const room = ITEMS.jerry_can.capacity - (can.fuel || 0);
        const amt = Math.min(room, fuelLeft);
        if (g.inventory.weight + amt * 0.75 > g.inventory.maxWeight + 0.01) { this.toast('Too heavy to carry more fuel', 'warn'); return; }
        can.fuel = Math.round(((can.fuel || 0) + amt) * 10) / 10;
        o.fuelTaken = (o.fuelTaken || 0) + amt;
        save();
        g.inventory.changed();
        this.toast(`Siphoned ${amt.toFixed(1)} L into the jerry can`, 'good');
        this.sfx('fuel');
      });
    }
    if (o.items?.length) g.ui.openContainer(this.containerInventory(o.id, 'Abandoned car', o.items), save);
  }

  pumpAction(o) {
    const g = this.g;
    const st = g.world.state;
    const carNear = g.car.pos.distanceTo(_v.set(o.x, g.car.pos.y, o.z)) < 8;
    if (carNear && this.tankRoom() > 0.5) {
      return this.timed('Cranking the pump', 5.0, () => {
        const amt = Math.min(10, st.pumpReserve, this.tankRoom());
        g.car.fuel += amt; st.pumpReserve -= amt;
        this.toast(`+${amt.toFixed(1)} L in the tank (${g.car.fuel.toFixed(1)} L)`, 'good');
        this.sfx('fuel');
      }, 'reach');
    }
    this.timed('Cranking the pump', 4.0, () => {
      const can = this.jerryWithRoom();
      if (!can) return;
      const room = ITEMS.jerry_can.capacity - (can.fuel || 0);
      const amt = Math.min(room, st.pumpReserve);
      if (g.inventory.weight + amt * 0.75 > g.inventory.maxWeight + 0.01) { this.toast('Too heavy to carry a full can', 'warn'); return; }
      can.fuel = Math.round(((can.fuel || 0) + amt) * 10) / 10;
      st.pumpReserve -= amt;
      g.inventory.changed();
      this.toast(`Jerry can: ${can.fuel.toFixed(1)} L`, 'good');
      this.sfx('fuel');
    }, 'reach');
  }

  restAction(o) {
    const g = this.g;
    const s = g.survival;
    if (s.hunger < 8 || s.thirst < 8) { this.toast('You are too hungry and thirsty to sleep', 'warn'); return; }
    const h = g.world.dayNight.hours;
    const night = h >= 19 || h < 5;
    const minutes = night ? ((7 * 60 - g.world.dayNight.minutes + 1440) % 1440) : 120;
    g.sleep(minutes, o.label);
  }

  carAction(kind) {
    const g = this.g;
    const car = g.car;
    switch (kind) {
      case 'glovebox':
        return this.timed('Searching the glovebox', 1.2, () => {
          g.flags.glovebox = true;
          g.ui.openNote(NOTES.note_start);
          g.discovery.reveal(NOTES.note_start.reveals, true);
          this.sfx('paper');
        }, 'reach');
      case 'refuel':
        return this.timed('Pouring fuel', 3.0, () => {
          const can = this.jerryWithFuel();
          if (!can) return;
          const amt = Math.min(can.fuel, this.tankRoom());
          car.fuel += amt; can.fuel = Math.round((can.fuel - amt) * 10) / 10;
          g.inventory.changed();
          this.toast(`+${amt.toFixed(1)} L — tank ${car.fuel.toFixed(1)} L`, 'good');
          this.sfx('fuel');
        }, 'reach');
      case 'repair': return this.useRepair('repair_kit');
      case 'tyres': return this.useRepair('tyre_kit');
      case 'trunk':
        g.ui.openContainer(g.trunk, null, 'Car trunk');
        this.sfx('trunk');
        return;
    }
  }

  useRepair(id) {
    const g = this.g;
    if (!this.nearCar()) { this.toast('Get next to your car to use this', 'warn'); return; }
    if (g.inCar) { this.toast('Step out of the car to work on it', 'warn'); return; }
    const def = ITEMS[id];
    this.timed(id === 'repair_kit' ? 'Repairing the engine' : 'Patching the tyres', id === 'repair_kit' ? 6 : 4, () => {
      if (!g.inventory.has(id)) return;
      g.inventory.remove(id, 1);
      const c = g.car.condition;
      for (const [k, v] of Object.entries(def.repair)) c[k] = Math.min(100, c[k] + v);
      g.car.repairVisual();
      this.toast(`Engine ${Math.round(c.engine)}% · Body ${Math.round(c.body)}% · Tyres ${Math.round(c.tyres)}%`, 'good');
      this.sfx('repair');
    }, 'search');
  }

  /** Use an item from the backpack (from the inventory screen). Returns true if the UI should refresh. */
  useItem(stack) {
    const g = this.g;
    const def = ITEMS[stack.id];
    if (!def) return false;
    if (def.use) {
      const msg = g.survival.consume(stack.id);
      g.inventory.removeStack(stack, 1);
      if (def.leaves) g.inventory.add(def.leaves, 1);
      if (!g.inCar) g.player.startAction('drink', 1.0);
      this.sfx(def.cat === 'drink' ? 'drink' : def.cat === 'medical' ? 'bandage' : 'eat');
      this.toast(`${def.name}: ${msg || 'used'}`, 'good');
      return true;
    }
    switch (stack.id) {
      case 'jerry_can':
        if (!(stack.fuel > 0.05)) { this.toast('The jerry can is empty', 'warn'); return false; }
        if (!this.nearCar()) { this.toast('Stand next to your car to pour fuel', 'warn'); return false; }
        g.ui.closeAll();
        this.carAction('refuel');
        return true;
      case 'repair_kit': case 'tyre_kit':
        g.ui.closeAll();
        this.useRepair(stack.id);
        return true;
      case 'batteries':
        if (g.player.battery > 95) { this.toast('Flashlight is already charged', 'info'); return false; }
        g.inventory.removeStack(stack, 1);
        g.player.battery = 100;
        this.toast('Fresh batteries in the flashlight', 'good');
        this.sfx('click');
        return true;
      case 'flashlight':
        g.toggleFlashlight();
        return true;
      case 'empty_bottle': {
        const w = g.world.weather;
        if (w.rain < 0.2 || g.inCar || g.world.insideInterior) { this.toast('Stand outside in the rain to collect water', 'warn'); return false; }
        g.ui.closeAll();
        this.timed('Collecting rainwater', 6, () => {
          if (!g.inventory.has('empty_bottle')) return;
          g.inventory.remove('empty_bottle', 1); g.inventory.add('dirty_water', 1);
          this.toast('+ Rainwater', 'good'); this.sfx('water');
        }, 'drink');
        return true;
      }
      default:
        this.toast(def.desc, 'info');
        return false;
    }
  }

  canCraft(recipe) { return Object.entries(recipe.needs).every(([id, n]) => this.g.inventory.has(id, n)); }

  craft(id) {
    const g = this.g;
    const r = RECIPES.find((x) => x.id === id);
    if (!r || !this.canCraft(r)) return false;
    for (const [iid, n] of Object.entries(r.needs)) g.inventory.remove(iid, n);
    const added = g.inventory.add(r.out, r.count);
    if (!added) g.trunk.add(r.out, r.count);
    this.toast(`Crafted ${r.label}`, 'good');
    this.sfx('repair');
    return true;
  }

  dropItem(stack, n = stack.n) {
    const g = this.g;
    // Dropped items go into the trunk when standing at the car; otherwise they are discarded.
    if (this.nearCar()) { const moved = g.inventory.transfer(stack, g.trunk, n); this.toast(moved ? `Moved to trunk: ${ITEMS[stack.id].name}` : 'Trunk is full', moved ? 'info' : 'warn'); return moved > 0; }
    g.inventory.removeStack(stack, n);
    this.toast(`Dropped ${ITEMS[stack.id].name}`, 'info');
    return true;
  }

  update(dt) {
    const g = this.g;
    // Rain barrels slowly fill
    const rain = g.world.weather.rain;
    if (rain > 0.1) for (const b of g.world.rainBarrels) b.water = Math.min(6, b.water + rain * dt * 0.012);
    if (this.busy) {
      const b = this.busy;
      b.t += dt;
      if (b.inCar !== g.inCar || (!g.inCar && g.player.pos.distanceTo(b.start) > 1.2)) { this.cancel('Interrupted'); return; }
      if (b.t >= b.dur) { this.busy = null; b.fn(); }
      return;
    }
    this.scanTimer -= dt;
    if (this.scanTimer <= 0) { this.scanTimer = 0.12; this.scan(); }
  }
}
