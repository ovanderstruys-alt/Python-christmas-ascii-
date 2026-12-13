// Climbing spots: supply caches that scavengers hid up high, reachable only by jumping and climbing.
// Three layouts, placed procedurally in open lots and plazas:
//  - "stack":    a shipping container with a pallet and crate staircase up its side
//  - "scaffold": a two-deck scaffold tower reached via a dumpster, with a crate on the first deck
//  - "gap":      two containers with a 2.8 m gap; only the first has steps, so you need a running jump
// Every layout has real colliders (the tops are walkable), a red rag on a pole that is visible from a
// distance, and a lidded supply crate with good loot. A scavenger's note near the first cache explains
// the rags and reveals the nearest caches on the map.
import * as THREE from 'three';
import { mat4 } from './Props.js';

const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const CONTAINER = { L: 6.06, W: 2.44, H: 2.6 };
const CONTAINER_TINTS = [lin(0x8a3a26), lin(0x2f5878), lin(0x3d6a4a), lin(0x9a7a3a), lin(0x6a6e72)];
const VARIANTS = ['stack', 'scaffold', 'gap'];
const NAMES = { stack: 'Container cache', scaffold: 'Scaffold cache', gap: 'Twin containers cache' };
const GUARANTEED = [
  [{ id: 'jerry_can', fuel: 6 }], ['medkit', 'mre'], ['repair_kit'], [{ id: 'jerry_can', fuel: 8 }, 'water_bottle'],
  ['tyre_kit', 'batteries'], ['mre', 'water_bottle', 'water_bottle'], [{ id: 'jerry_can', fuel: 5 }, 'bandage'], ['medkit', 'purification_tablets']
];

/** Footprint half-extents (local u/v) of each layout, used for placement. */
const FOOT = { stack: [4.0, 3.4], scaffold: [4.4, 2.0], gap: [3.6, 6.2] };

export function buildClimbSpots(cb) {
  const city = cb.city, physics = cb.physics, ground = cb.world.ground;
  const rng = cb.rng.fork('climbspots');
  const spots = [];
  const interactables = [];

  // ------------------------------------------------------------------ placement
  const candidates = city.blocks.filter((b) => b.type === 'parking' || b.type === 'plaza');
  const start = city.start;
  candidates.sort((a, b) => Math.hypot(a.cx - start.x, a.cz - start.z) - Math.hypot(b.cx - start.x, b.cz - start.z));
  const isClear = (x, z, hu, hv, rot) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    const ex = Math.abs(c) * hu + Math.abs(s) * hv + 1.2, ez = Math.abs(s) * hu + Math.abs(c) * hv + 1.2;
    let clear = true;
    physics.query(x - ex, z - ez, x + ex, z + ez, () => { clear = false; return false; });
    if (!clear) return false;
    for (const b of physics.bodies) if (Math.abs(b.x - x) < ex && Math.abs(b.z - z) < ez) return false;
    for (const t of city.trees) if (Math.abs(t.x - x) < ex && Math.abs(t.z - z) < ez) return false;
    for (const s2 of spots) if (Math.hypot(s2.x - x, s2.z - z) < 140) return false;
    return true;
  };
  const maxSpots = 8;
  for (const block of candidates) {
    if (spots.length >= maxSpots) break;
    // The first (nearest the start) is the gentle "stack" layout; the rest cycle through all three
    const variant = spots.length === 0 ? 'stack' : VARIANTS[(spots.length + rng.int(0, 2)) % 3];
    const [hu, hv] = FOOT[variant];
    for (let tries = 0; tries < 14; tries++) {
      const rot = rng.pick([0, Math.PI / 2, Math.PI, -Math.PI / 2]) + rng.range(-0.12, 0.12);
      const m = Math.max(hu, hv) + 1.5;
      const x = rng.range(block.ix0 + m, block.ix1 - m), z = rng.range(block.iz0 + m, block.iz1 - m);
      if (block.ix1 - block.ix0 < m * 2 || block.iz1 - block.iz0 < m * 2) break;
      if (!isClear(x, z, hu, hv, rot)) continue;
      spots.push({ x, z, rot, variant, block, id: `cache${spots.length}` });
      break;
    }
  }

  // ------------------------------------------------------------------ building blocks
  for (let k = 0; k < spots.length; k++) {
    const sp = spots[k];
    const ch = cb.chunkAt(sp.x, sp.z);
    const D = ch.detail;
    const y0 = ground.height(sp.x, sp.z);
    const cs = Math.cos(sp.rot), sn = Math.sin(sp.rot);
    // local (u, v) -> world; matches three.js rotation.y (local +X = (cos, -sin), local +Z = (sin, cos))
    const W = (u, v) => [sp.x + u * cs + v * sn, sp.z - u * sn + v * cs];
    const solid = (u, v, hu, hv, top, type, bottom = -1) => {
      const [x, z] = W(u, v);
      return physics.addBox(x, z, hu, hv, sp.rot, bottom === -1 ? -1 : y0 + bottom, y0 + top, { type });
    };
    const box = (mat, u, v, y, su, sy, sv, tint, rx = 0, rz = 0) => {
      const [x, z] = W(u, v);
      D.get(mat).add(BOX, mat4(x, y0 + y, z, rx, sp.rot, rz, su, sy, sv), tint);
    };

    const container = (u, v, tint, along = true, yb = 0) => {
      const L = CONTAINER.L, Wd = CONTAINER.W, H = CONTAINER.H;
      const su = along ? L : Wd, sv = along ? Wd : L;
      box('paintedMetal', u, v, yb + H / 2, su - 0.04, H - 0.04, sv - 0.04, tint);
      // Corrugated ribs on the long sides
      const n = Math.floor(L / 0.3);
      for (let i = 0; i < n; i++) {
        const t = -L / 2 + 0.25 + i * ((L - 0.5) / (n - 1));
        for (const s of [-1, 1]) {
          if (along) box('paintedMetal', u + t, v + s * (Wd / 2 - 0.005), yb + H / 2, 0.07, H - 0.22, 0.04, tint.map((c) => c * 0.82));
          else box('paintedMetal', u + s * (Wd / 2 - 0.005), v + t, yb + H / 2, 0.04, H - 0.22, 0.07, tint.map((c) => c * 0.82));
        }
      }
      // Frame rails and corner castings
      for (const s of [-1, 1]) {
        for (const yy of [yb + 0.06, yb + H - 0.06]) {
          if (along) box('darkMetal', u, v + s * (Wd / 2 - 0.02), yy, L, 0.12, 0.1, [0.5, 0.45, 0.4]);
          else box('darkMetal', u + s * (Wd / 2 - 0.02), v, yy, 0.1, 0.12, L, [0.5, 0.45, 0.4]);
        }
        for (const s2 of [-1, 1]) for (const yy of [yb + 0.1, yb + H - 0.1]) {
          const cu = along ? s * (L / 2 - 0.08) : s2 * (Wd / 2 - 0.08), cv = along ? s2 * (Wd / 2 - 0.08) : s * (L / 2 - 0.08);
          box('darkMetal', u + cu, v + cv, yy, 0.18, 0.2, 0.18, [0.35, 0.33, 0.3]);
        }
      }
      // Door end: two leaves with locking bars
      const dEnd = along ? [u + L / 2, v] : [u, v + L / 2];
      for (let b = 0; b < 4; b++) {
        const off = -Wd / 2 + 0.35 + b * ((Wd - 0.7) / 3);
        if (along) box('darkMetal', dEnd[0] + 0.03, dEnd[1] + off, yb + H / 2, 0.05, H - 0.3, 0.05, [0.6, 0.6, 0.6]);
        else box('darkMetal', dEnd[0] + off, dEnd[1] + 0.03, yb + H / 2, 0.05, H - 0.3, 0.05, [0.6, 0.6, 0.6]);
      }
      // Roof panel, slightly darker and weathered
      box('paintedMetal', u, v, yb + H + 0.005, (along ? L : Wd) - 0.3, 0.02, (along ? Wd : L) - 0.3, tint.map((c) => c * 0.7));
      const hu2 = (along ? L : Wd) / 2, hv2 = (along ? Wd : L) / 2;
      solid(u, v, hu2, hv2, yb + H, 'container', yb > 0 ? yb : -1);
      return yb + H;
    };
    const crateStack = (u, v, su, sv, levels, h = 0.82) => {
      for (let i = 0; i < levels; i++) {
        const y = i * h, jitter = (i % 2 ? 0.04 : -0.03);
        box('wood', u + jitter, v - jitter, y + h / 2, su - 0.04, h - 0.03, sv - 0.04, [0.82, 0.68, 0.5]);
        // plank lines and dark edge frames
        for (const s of [-1, 1]) {
          box('wood', u + jitter, v - jitter + s * (sv / 2 - 0.01), y + h / 2, su - 0.02, 0.07, 0.03, [0.55, 0.45, 0.33]);
          box('wood', u + jitter + s * (su / 2 - 0.01), v - jitter, y + h / 2, 0.03, 0.07, sv - 0.02, [0.55, 0.45, 0.33]);
        }
      }
      solid(u, v, su / 2, sv / 2, levels * h, 'crate');
      return levels * h;
    };
    const palletStack = (u, v, n) => {
      for (let i = 0; i < n; i++) {
        const y = i * 0.15;
        for (let s = 0; s < 5; s++) box('wood', u, v - 0.48 + s * 0.24, y + 0.13, 1.2, 0.025, 0.16, [0.7, 0.6, 0.45]);
        for (const s of [-1, 0, 1]) box('wood', u + s * 0.52, v, y + 0.06, 0.1, 0.11, 1.0, [0.6, 0.5, 0.38]);
      }
      solid(u, v, 0.6, 0.5, n * 0.15, 'crate');
      return n * 0.15;
    };
    const flag = (u, v, base) => {
      box('darkMetal', u, v, base + 1.1, 0.05, 2.2, 0.05, [0.5, 0.5, 0.5]);
      box('fabric', u + 0.42, v, base + 1.92, 0.82, 0.46, 0.015, lin(0xc22a1f), 0, -0.08);
      box('fabric', u + 0.8, v, base + 1.8, 0.22, 0.28, 0.012, lin(0x9a2019), 0, -0.25);
      solid(u, v, 0.08, 0.08, base + 2.2, 'pole', base);
    };
    const scaffold = (u0, u1, v0, v1, decks) => {
      const posts = [[u0, v0], [u1, v0], [u0, v1], [u1, v1], [(u0 + u1) / 2, v0], [(u0 + u1) / 2, v1]];
      const topH = decks[decks.length - 1].top + 1.0;
      for (const [pu, pv] of posts) box('darkMetal', pu, pv, topH / 2, 0.06, topH, 0.06, [0.62, 0.62, 0.6]);
      for (const d of decks) {
        // Planks with small gaps, toe boards and a guard rail on the far side
        const n = Math.max(3, Math.round((d.v1 - d.v0) / 0.26));
        for (let i = 0; i < n; i++) {
          const pv = d.v0 + (i + 0.5) * ((d.v1 - d.v0) / n);
          box('wood', (d.u0 + d.u1) / 2, pv, d.top - 0.03, d.u1 - d.u0, 0.05, (d.v1 - d.v0) / n - 0.025, [0.78, 0.66, 0.48]);
        }
        box('darkMetal', (d.u0 + d.u1) / 2, d.v0, d.top - 0.09, d.u1 - d.u0, 0.06, 0.06, [0.6, 0.6, 0.6]);
        box('darkMetal', (d.u0 + d.u1) / 2, d.v1, d.top - 0.09, d.u1 - d.u0, 0.06, 0.06, [0.6, 0.6, 0.6]);
        if (d.rail) {
          box('darkMetal', (d.u0 + d.u1) / 2, d.v1, d.top + 0.95, d.u1 - d.u0, 0.05, 0.05, [0.7, 0.45, 0.15]);
          solid((d.u0 + d.u1) / 2, d.v1, (d.u1 - d.u0) / 2, 0.05, d.top + 1.0, 'rail', d.top);
        }
        solid((d.u0 + d.u1) / 2, (d.v0 + d.v1) / 2, (d.u1 - d.u0) / 2, (d.v1 - d.v0) / 2, d.top, 'scaffold', d.top - 0.15);
      }
      // Cross braces on the long sides
      for (const pv of [v0, v1]) {
        const len = Math.hypot(u1 - u0, decks[0].top);
        const ang = Math.atan2(decks[0].top, u1 - u0);
        const [x, z] = W((u0 + u1) / 2, pv);
        D.get('darkMetal').add(BOX, mat4(x, y0 + decks[0].top / 2, z, 0, sp.rot, ang, len, 0.04, 0.04), [0.55, 0.55, 0.55]);
      }
    };
    const cache = (u, v, top, faceU = -1) => {
      // Lidded supply crate (olive drab) with stencil band
      const [x, z] = W(u, v);
      box('paintedMetal', u, v, top + 0.24, 0.92, 0.48, 0.56, lin(0x4f5c3a));
      box('paintedMetal', u, v, top + 0.33, 0.94, 0.06, 0.58, lin(0x3a4430));
      solid(u, v, 0.47, 0.29, top + 0.5, 'prop', top);
      const holder = new THREE.Group();
      holder.position.set(x, y0 + top + 0.48, z);
      holder.rotation.y = sp.rot + (faceU < 0 ? -Math.PI / 2 : Math.PI / 2); // local +Z faces the open side
      const pivot = new THREE.Group();
      pivot.position.set(0, 0, -0.47);
      const lidGeo = new THREE.BoxGeometry(0.6, 0.05, 0.95); lidGeo.translate(0, 0.025, 0.475);
      const lid = new THREE.Mesh(lidGeo, cb.mats.solid('paintedMetal', 0x46523a));
      lid.castShadow = true;
      pivot.add(lid);
      holder.add(pivot);
      ch.detailGroup.add(holder);
      // Interaction point: in front of the crate
      const [ix, iz] = W(u + faceU * 0.55, v);
      const c = {
        id: sp.id, kind: 'container', ctype: 'cache', label: 'Supply cache', table: 'cache',
        guaranteed: GUARANTEED[k % GUARANTEED.length], x: ix, y: y0 + top + 0.4, z: iz, radius: 1.7, searchTime: 2.4,
        pivot, mode: 'lid', open: 0, target: 0, opened: false, items: null, climbSpot: sp
      };
      interactables.push(c);
      return c;
    };

    const tint = CONTAINER_TINTS[k % CONTAINER_TINTS.length];
    if (sp.variant === 'stack') {
      const top = container(0, 0, tint);
      palletStack(-2.25, 1.95, 5);              // 0.75 m
      crateStack(-1.0, 1.85, 1.1, 1.1, 2);      // 1.64 m, against the container side
      crateStack(-3.35, 2.6, 0.8, 0.8, 1, 0.6); // a low first step
      cache(2.0, 0, top, -1);
      flag(2.75, -0.85, top);
      sp.note = W(-2.25, 2.0);
      sp.top = top;
    } else if (sp.variant === 'scaffold') {
      scaffold(-1.5, 1.5, -0.95, 0.95, [
        { u0: -1.5, u1: 1.5, v0: -0.95, v1: 0.95, top: 2.3, rail: false },
        { u0: 0.0, u1: 1.5, v0: -0.95, v1: 0.95, top: 4.3, rail: true }
      ]);
      // Dumpster against the low deck: 1.4 m, then the deck at 2.3 m
      const [dx, dz] = W(-2.75, 0);
      cb.addProp(D, 'dumpster', dx, y0, dz, sp.rot + Math.PI / 2);
      solid(-2.75, 0, 0.6, 1.0, 1.4, 'dumpster');
      // Crate on the low deck to reach the high deck
      const ct = 2.3;
      for (const [su, sv] of [[-0.75, 0]]) {
        box('wood', su, sv, ct + 0.42, 0.95, 0.84, 0.95, [0.8, 0.66, 0.48]);
        solid(su, sv, 0.475, 0.475, ct + 0.84, 'crate', ct);
      }
      cache(0.85, 0, 4.3, -1);
      flag(1.35, 0.75, 4.3);
      sp.top = 4.3;
    } else {
      // Two containers side by side across v with a 2.4 m gap; steps only on the first
      const gap = 2.8, off = CONTAINER.W / 2 + gap / 2;
      const topA = container(0, -off, tint);
      container(0, off, CONTAINER_TINTS[(k + 2) % CONTAINER_TINTS.length]);
      palletStack(-1.9, -off - 2.0, 5);
      crateStack(-0.7, -off - 1.85, 1.1, 1.1, 2);
      cache(1.6, off + 0.3, topA, -1);
      flag(2.6, off + 0.8, topA);
      sp.top = topA;
    }
    sp.name = `${NAMES[sp.variant]}`;
  }

  // Map entries (found by walking close, or revealed by the scavenger's note)
  for (const sp of spots) city.pois.push({ id: sp.id, name: sp.name, type: 'cache', icon: 'backpack', x: sp.x, z: sp.z, radius: 16, cache: true });

  // Scavenger's note beside the first cache, revealing the nearest others
  if (spots.length && spots[0].note) {
    const [nx, nz] = spots[0].note;
    const others = spots.slice(1).sort((a, b) => Math.hypot(a.x - nx, a.z - nz) - Math.hypot(b.x - nx, b.z - nz)).slice(0, 3);
    interactables.push({ id: 'note_caches', kind: 'note', noteId: 'note_caches', x: nx, y: ground.height(nx, nz) + 0.77, z: nz, radius: 1.6, worldNote: true, reveals: others.map((s) => s.id), label: 'Scavenger\'s note' });
  }
  return { spots, interactables };
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
