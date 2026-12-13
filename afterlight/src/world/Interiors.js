// Enterable building ground floors: thick walls with door and window openings, hinged doors,
// per-type furniture layouts, openable containers (fridges, lockers, crates, drawers), loose pickups,
// rest spots and light spots. Interior meshes live in their own group that is only shown up close.
import * as THREE from 'three';
import { BuilderSet } from './GeoBuilder.js';
import { mat4, cyl, blob, propGeometry } from './Props.js';
import { wreckGeometry } from './VehicleModels.js';
import { INTERIOR_TABLE } from '../gameplay/Loot.js';

const T = 0.25; // wall thickness

const NAMES = {
  store: ['CORNER MART', 'QUIK STOP', 'DELI & GROCERY', '24/7 MARKET', 'BODEGA'],
  cafe: ['BEAN THERE', 'CAFE LUNA', 'MORNING CUP', 'THE DAILY GRIND'],
  office: ['ARGYLE & SONS', 'CITY TITLE CO.', 'METRO INSURANCE'],
  apartment: ['THE BELMONT', 'HARBOR VIEW APTS', 'ELM COURT'],
  warehouse: ['DEPOT 7', 'NORTHSIDE STORAGE'],
  house: [], church: []
};

const POI_INFO = {
  gasShop: { label: 'ROUTE 9 MART', table: 'store' }, garage: { label: 'MERCER AUTO REPAIR' }, police: { label: 'POLICE · PRECINCT 14' },
  market: { label: 'FRESHWAY MARKET' }, pharmacy: { label: 'ST. AGNES PHARMACY' }, hospital: { label: 'MERCY GENERAL · EMERGENCY' },
  radio: { label: 'WAVE 101.4 FM' }, hardware: { label: 'HARLOW HARDWARE' }, diner: { label: 'LUCKY STAR DINER' }, church: { label: '' }
};

const SIGN_STYLE = {
  gasShop: { bg: '#1c3a52', accent: '#d2412e' }, garage: { bg: '#2b2b2b', accent: '#e0a020' }, police: { bg: '#14213d', accent: '#3a6fd8' },
  market: { bg: '#24452c', accent: '#e8c547' }, pharmacy: { bg: '#f0f0ea', fg: '#1f6f45', accent: '#1f6f45' }, hospital: { bg: '#e8e8e8', fg: '#b3261e', accent: '#b3261e' },
  radio: { bg: '#1a1a1a', fg: '#ff6a3d', accent: '#ff6a3d' }, hardware: { bg: '#7a1e12', accent: '#f0c419' }, diner: { bg: '#5b1220', fg: '#ffd9a0', accent: '#2ab3c0' }
};

const BAY_TYPES = new Set(['garage', 'warehouse', 'hardware']);

export function buildInterior(cb, b) {
  const world = cb.world, mats = cb.mats, physics = cb.physics;
  const ch = cb.chunkAt(b.cx, b.cz);
  const rng = cb.rng.fork(`int_${b.id}`);
  const type = b.enterable;
  const base = b.base;
  const H = b.groundH;
  const top = base + H;
  const set = new BuilderSet(); // interior-only batches
  const ext = ch.base;          // exterior faces stay with the chunk
  const group = new THREE.Group();
  group.name = `interior_${b.id}`;
  const interior = {
    id: b.id, type, building: b, group, cx: b.cx, cz: b.cz,
    rect: [b.x0 + T, b.z0 + T, b.x1 - T, b.z1 - T], base, height: H,
    doors: [], containers: [], pickups: [], rests: [], specials: [], lightSpots: [], visible: true
  };
  const storefront = !!b.storefront;
  const bay = BAY_TYPES.has(type);

  // ------------------------------------------------------------------ wall lines (clockwise)
  const lines = {
    n: { a: [b.x0, b.z0], b: [b.x1, b.z0] },
    e: { a: [b.x1, b.z0], b: [b.x1, b.z1] },
    s: { a: [b.x1, b.z1], b: [b.x0, b.z1] },
    w: { a: [b.x0, b.z1], b: [b.x0, b.z0] }
  };
  for (const L of Object.values(lines)) {
    L.len = Math.hypot(L.b[0] - L.a[0], L.b[1] - L.a[1]);
    L.dx = (L.b[0] - L.a[0]) / L.len; L.dz = (L.b[1] - L.a[1]) / L.len;
    L.nx = L.dz; L.nz = -L.dx; // outward normal
    L.P = (s) => [L.a[0] + L.dx * s, L.a[1] + L.dz * s];
    L.Pin = (s) => [L.a[0] + L.dx * s - L.nx * T, L.a[1] + L.dz * s - L.nz * T];
    L.openings = [];
  }
  const door = lines[b.door];
  const doorW = bay ? Math.min(5.2, door.len - 4) : 1.3;
  const doorH = bay ? 3.6 : 2.4;
  const doorS = door.len / 2 + (bay ? 0 : rng.range(-1, 1) * Math.max(0, door.len / 2 - 4));
  door.openings.push({ s0: doorS - doorW / 2, s1: doorS + doorW / 2, y0: 0, y1: doorH, kind: 'door' });

  // Windows
  for (const [side, L] of Object.entries(lines)) {
    const front = side === b.door;
    const big = front && (storefront || type === 'diner' || type === 'cafe' || type === 'market' || type === 'gasShop');
    const ww = big ? 2.4 : 1.3;
    const sill = big ? 0.45 : 1.0, lintel = big ? Math.min(H - 0.6, 3.0) : Math.min(H - 0.8, 2.5);
    const step = big ? 3.1 : 3.4;
    for (let s = 1.6; s + ww < L.len - 1.2; s += step) {
      const s0 = s, s1 = s + ww;
      if (L.openings.some((o) => s1 > o.s0 - 0.8 && s0 < o.s1 + 0.8)) continue;
      if (!front && !rng.chance(bay ? 0.25 : 0.55)) continue;
      L.openings.push({ s0, s1, y0: sill, y1: lintel, kind: 'window', state: rng.next() < 0.6 ? 'glass' : rng.next() < 0.5 ? 'broken' : 'boarded' });
    }
    L.openings.sort((p, q) => p.s0 - q.s0);
  }

  // ------------------------------------------------------------------ wall pieces
  const extMat = storefront ? 'storefront' : b.style;
  const intMat = 'interiorWall';
  const intTint = bay ? [0.72, 0.72, 0.7] : type === 'hospital' ? [1.05, 1.05, 1.05] : [0.95, 0.92, 0.88];
  const hquad = (bld, pts, up) => {
    const [p0, p1, p2] = pts;
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    const ny = uz * vx - ux * vz;
    const ordered = (ny > 0) === up ? pts : [pts[3], pts[2], pts[1], pts[0]];
    bld.quad(ordered[0], ordered[1], ordered[2], ordered[3], [0, up ? 1 : -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  };
  for (const [side, L] of Object.entries(lines)) {
    const tileExtW = storefront ? (L.len / Math.max(1, Math.round(L.len / 4))) * 3 : (L.len / Math.max(1, Math.round(L.len / 3))) * 4;
    const tileExtH = storefront ? H : b.floorH * 4;
    const vOffExt = storefront ? -base / H : -(base + (H - b.floorH)) / tileExtH;
    const piece = (s0, s1, ya, yb) => {
      if (s1 - s0 < 0.01 || yb - ya < 0.01) return;
      const [ax, az] = L.P(s0), [bx, bz] = L.P(s1);
      ext.get(extMat).wall(ax, az, bx, bz, base + ya, base + yb, { tileW: tileExtW, tileH: tileExtH, uOff: s0 / tileExtW, vOff: vOffExt, tint: storefront ? [1, 1, 1] : b.tint, ao: ya < 0.01 ? 0.68 : 1 });
      const [cx, cz] = L.Pin(s0), [dx, dz] = L.Pin(s1);
      set.get(intMat).wall(dx, dz, cx, cz, base + ya, base + yb, { tileW: 4, tileH: 3.6, uOff: (L.len - s1) / 4, vOff: -base / 3.6, tint: intTint, ao: ya < 0.01 ? 0.7 : 1, aoHeight: 0.9 });
    };
    const capV = (s, ya, yb, dir) => {
      const [ax, az] = L.P(s), [bx, bz] = L.Pin(s);
      if (dir > 0) ext.get('concrete').wall(ax, az, bx, bz, base + ya, base + yb, { tileW: 1, tileH: 1, ao: 1 });
      else ext.get('concrete').wall(bx, bz, ax, az, base + ya, base + yb, { tileW: 1, tileH: 1, ao: 1 });
    };
    const capH = (s0, s1, y, up) => {
      const [ax, az] = L.P(s0), [bx, bz] = L.P(s1), [cx, cz] = L.Pin(s1), [dx, dz] = L.Pin(s0);
      hquad(ext.get('concrete'), [[ax, base + y, az], [bx, base + y, bz], [cx, base + y, cz], [dx, base + y, dz]], up);
    };
    let cursor = 0;
    const solidSpans = [];
    let spanStart = 0;
    for (const o of L.openings) {
      piece(cursor, o.s0, 0, H);
      capV(o.s0, o.y0, o.y1, 1);
      capV(o.s1, o.y0, o.y1, -1);
      if (o.y0 > 0) { piece(o.s0, o.s1, 0, o.y0); capH(o.s0, o.s1, o.y0, true); }
      piece(o.s0, o.s1, o.y1, H); capH(o.s0, o.s1, o.y1, false);
      if (o.kind === 'door') { solidSpans.push([spanStart, o.s0]); spanStart = o.s1; }
      if (o.kind === 'window') {
        const [ax, az] = L.P(o.s0), [bx, bz] = L.P(o.s1);
        const off = T / 2;
        const mx0 = ax - L.nx * off, mz0 = az - L.nz * off, mx1 = bx - L.nx * off, mz1 = bz - L.nz * off;
        if (o.state === 'glass') {
          set.get('windowGlass').wall(mx0, mz0, mx1, mz1, base + o.y0, base + o.y1, { ao: 1 });
          ext.get('windowGlass').wall(mx1, mz1, mx0, mz0, base + o.y0, base + o.y1, { ao: 1 });
        } else if (o.state === 'boarded') {
          const n = 3;
          for (let k = 0; k < n; k++) {
            const y = o.y0 + (k + 0.5) * (o.y1 - o.y0) / n;
            const bxm = (ax + bx) / 2 + L.nx * 0.05, bzm = (az + bz) / 2 + L.nz * 0.05;
            const len = o.s1 - o.s0 + 0.3;
            ext.get('wood').add(new THREE.BoxGeometry(len, 0.22, 0.04), mat4(bxm, base + y, bzm, 0, Math.atan2(-L.dz, L.dx), (rng.next() - 0.5) * 0.2), [0.85, 0.75, 0.6]);
          }
        }
      }
      cursor = o.s1;
    }
    piece(cursor, L.len, 0, H);
    solidSpans.push([spanStart, L.len]);
    // Colliders for solid spans (windows block too)
    for (const [s0, s1] of solidSpans) {
      if (s1 - s0 < 0.05) continue;
      const [ax, az] = L.P(s0), [bx, bz] = L.P(s1), [cx, cz] = L.Pin(s1);
      physics.addRect(Math.min(ax, bx, cx), Math.min(az, bz, cz), Math.max(ax, bx, cx), Math.max(az, bz, cz), -1, top + 1, { type: 'wall', id: b.id });
    }
    // Wall above the door/bay to the roof
    for (const o of L.openings) if (o.kind === 'door') {
      const [ax, az] = L.P(o.s0), [bx, bz] = L.P(o.s1), [cx, cz] = L.Pin(o.s1);
      physics.addRect(Math.min(ax, bx, cx), Math.min(az, bz, cz), Math.max(ax, bx, cx), Math.max(az, bz, cz), base + o.y1, top + 1, { type: 'lintel' });
    }
  }

  // Floor and ceiling
  const [rx0, rz0, rx1, rz1] = interior.rect;
  const floorMat = bay ? 'concrete' : 'floorTile';
  set.get(floorMat).flat(rx0, rz0, rx1, rz1, base + 0.006, { uvScale: bay ? 3 : 4, tint: [0.9, 0.9, 0.9] });
  set.get('interiorWall').flat(rx0, rz0, rx1, rz1, top - 0.02, { uvScale: 3.5, down: true, tint: [0.7, 0.7, 0.68] });
  // The exterior roof for single storey buildings is added by CityBuilder; add a slab edge so the
  // ceiling isn't visible from outside through the doorway.

  // Ceiling light fixtures (most dead; some still glow from a battery backup)
  const lit = rng.chance(0.35);
  for (let x = rx0 + 3; x < rx1 - 2; x += 5) for (let z = rz0 + 3; z < rz1 - 2; z += 5) {
    set.get(lit && rng.chance(0.5) ? 'lampCold' : 'lampOff').box(x, top - 0.08, z, 1.3, 0.06, 0.2, { tint: [1, 1, 1] });
  }
  interior.lightSpots.push({ x: b.cx, y: top - 0.6, z: b.cz, kind: 'bounce', color: bay ? 0xbfc8d0 : 0xffe6c8, intensity: 1 });
  if (lit) interior.lightSpots.push({ x: rx0 + 3, y: top - 0.3, z: rz0 + 3, kind: 'fluoro', color: 0xd8f0ff, intensity: 1, flicker: true });

  // Door leaf or roll-up shutter
  const doorWorld = door.P(doorS);
  interior.door = { x: doorWorld[0] - door.nx * 0.5, z: doorWorld[1] - door.nz * 0.5, nx: door.nx, nz: door.nz };
  interior.entrance = { x: doorWorld[0] + door.nx * 1.6, z: doorWorld[1] + door.nz * 1.6 };
  if (bay) {
    const sh = new THREE.Mesh(new THREE.BoxGeometry(doorW, 0.9, 0.08), mats.solid('metal', 0x8a8f92));
    const [sx, sz] = door.P(doorS);
    sh.position.set(sx - door.nx * 0.12, base + doorH - 0.45 + 0.05, sz - door.nz * 0.12);
    sh.rotation.y = Math.atan2(-door.dz, door.dx);
    ch.detailGroup.add(sh);
  } else {
    const [hx, hz] = door.P(doorS - doorW / 2);
    const pivot = new THREE.Group();
    pivot.position.set(hx - door.nx * T * 0.5, base, hz - door.nz * T * 0.5);
    pivot.rotation.y = Math.atan2(-door.dz, door.dx);
    const leafGeo = new THREE.BoxGeometry(doorW - 0.05, doorH - 0.04, 0.05);
    leafGeo.translate((doorW - 0.05) / 2, (doorH - 0.04) / 2, 0);
    const leafMat = rng.chance(0.5) ? mats.solid('wood', 0x7a6450) : mats.solid('paintedMetal', rng.pick([0x5f7a6e, 0x7c3b2e, 0x3d4f66]));
    const leaf = new THREE.Mesh(leafGeo, leafMat);
    leaf.castShadow = true;
    pivot.add(leaf);
    // Handle
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.06), mats.solid('chrome'));
    handle.position.set(doorW - 0.2, 1.0, 0.05);
    pivot.add(handle);
    ch.detailGroup.add(pivot);
    const [cx, cz] = door.P(doorS);
    const along = Math.abs(door.dx) > 0.5;
    const col = along ? physics.addRect(cx - doorW / 2, cz - 0.12, cx + doorW / 2, cz + 0.12, -1, base + doorH, { type: 'door' })
      : physics.addRect(cx - 0.12, cz - doorW / 2, cx + 0.12, cz + doorW / 2, -1, base + doorH, { type: 'door' });
    const poi = !!b.poi;
    interior.doors.push({
      id: `${b.id}:door`, kind: 'door', pivot, collider: col, open: false, angle: 0, target: 0,
      locked: !poi && rng.chance(0.3), x: cx, y: base + 1.2, z: cz, radius: 2.0, building: b.id
    });
  }

  // ------------------------------------------------------------------ furnishing (room-local u/v frame)
  // u runs along the door wall, v goes from the door wall inward.
  const innerA = door.Pin(0);
  const W = door.len - 2 * T;
  const D = (b.door === 'n' || b.door === 's' ? b.z1 - b.z0 : b.x1 - b.x0) - 2 * T;
  const uDir = [door.dx, door.dz], vDir = [-door.nx, -door.nz];
  const O = [innerA[0] + uDir[0] * T, innerA[1] + uDir[1] * T];
  const toWorld = (u, v) => [O[0] + uDir[0] * u + vDir[0] * v, O[1] + uDir[1] * u + vDir[1] * v];
  const faceDoorYaw = Math.atan2(door.nx, door.nz); // local +Z faces the door
  const uDoor = doorS - T;
  const occupied = [[uDoor - (bay ? 3.5 : 1.6), -1, uDoor + (bay ? 3.5 : 1.6), bay ? 9 : 3.2]];
  const free = (u0, v0, u1, v1) => u0 >= 0.1 && v0 >= 0.1 && u1 <= W - 0.1 && v1 <= D - 0.1 && !occupied.some((r) => u1 > r[0] && u0 < r[2] && v1 > r[1] && v0 < r[3]);
  const occupy = (u0, v0, u1, v1) => occupied.push([u0, v0, u1, v1]);
  const S = (name) => set.get(name);
  const colliderAt = (u, v, hu, hv, h) => {
    const [x, z] = toWorld(u, v);
    const alongU = Math.abs(uDir[0]) > 0.5;
    const hx = alongU ? hu : hv, hz = alongU ? hv : hu;
    physics.addRect(x - hx, z - hz, x + hx, z + hz, -1, base + h, { type: 'furniture' });
  };
  /** A collider between two heights above the floor (platforms you can walk under and stand on). */
  const platformAt = (u, v, hu, hv, y0, y1, type = 'loft') => {
    const [x, z] = toWorld(u, v);
    const alongU = Math.abs(uDir[0]) > 0.5;
    const hx = alongU ? hu : hv, hz = alongU ? hv : hu;
    physics.addRect(x - hx, z - hz, x + hx, z + hz, base + y0, base + y1, { type });
  };
  // Object yaw: rot 0 = facing the door (toward -v), PI = facing back wall, +-PI/2 sideways
  const yawOf = (rot) => faceDoorYaw + rot;
  const box = (mat, u, v, y, su, sy, sv, rot = 0, tint = [1, 1, 1], uv = 1) => {
    const [x, z] = toWorld(u, v);
    // sizes given in object local frame (width along local X, depth along local Z)
    S(mat).box(x, base + y, z, su, sy, sv, { rotY: yawOf(rot), tint, uvScale: uv });
  };

  const addPickup = (u, v, y) => {
    const [x, z] = toWorld(u, v);
    interior.pickups.push({ id: `${b.id}:p${interior.pickups.length}`, kind: 'pickup', x, y: base + y, z, radius: 1.5, table: (POI_INFO[type]?.table) || INTERIOR_TABLE[type] || 'store' });
  };

  const containerDefs = {
    fridge: { size: [0.85, 2.0, 0.75], mat: 'paintedMetal', tint: [0.92, 0.93, 0.92], mode: 'hinge', label: 'Fridge', table: 'fridge', time: 1.2 },
    cabinet: { size: [0.5, 1.32, 0.62], mat: 'paintedMetal', tint: [0.55, 0.58, 0.55], mode: 'slide', label: 'Filing cabinet', table: 'office', time: 1.6 },
    medicine: { size: [0.9, 1.9, 0.45], mat: 'paintedMetal', tint: [0.9, 0.92, 0.95], mode: 'hinge', label: 'Medicine cabinet', table: 'medical', time: 2.0 },
    locker: { size: [0.5, 1.9, 0.5], mat: 'paintedMetal', tint: [0.4, 0.5, 0.6], mode: 'hinge', label: 'Locker', table: 'locker', time: 1.5 },
    crate: { size: [1.0, 0.7, 0.75], mat: 'wood', tint: [0.85, 0.72, 0.55], mode: 'lid', label: 'Crate', table: 'crate', time: 2.2 },
    toolbox: { size: [0.9, 1.0, 0.5], mat: 'paintedMetal', tint: [0.75, 0.18, 0.12], mode: 'slide', label: 'Tool chest', table: 'tools', time: 2.0 },
    desk: { size: [1.5, 0.76, 0.75], mat: 'wood', tint: [0.7, 0.55, 0.42], mode: 'slide', label: 'Desk', table: 'office', time: 1.4 },
    counter: { size: [2.4, 1.0, 0.7], mat: 'wood', tint: [0.6, 0.5, 0.42], mode: 'slide', label: 'Counter drawers', table: 'store', time: 1.4 },
    mailbox: { size: [1.4, 0.9, 0.3], mat: 'paintedMetal', tint: [0.7, 0.62, 0.4], mode: 'hinge', label: 'Mailboxes', table: 'mailbox', time: 2.5 },
    cupboard: { size: [1.2, 0.9, 0.6], mat: 'wood', tint: [0.85, 0.82, 0.76], mode: 'hinge', label: 'Cupboard', table: 'kitchen', time: 1.5 },
    vending: { size: [1.0, 1.9, 0.85], mat: 'paintedMetal', tint: [0.7, 0.15, 0.12], mode: 'none', label: 'Vending machine', table: 'store', time: 3.0, needs: 'crowbar' }
  };

  const addContainer = (kind, u, v, rot = 0, opts = {}) => {
    const def = containerDefs[kind];
    const [sx, sy, sz] = def.size;
    const across = Math.abs(Math.sin(rot)) > 0.5;
    const hu = (across ? sz : sx) / 2 + 0.05, hv = (across ? sx : sz) / 2 + 0.05;
    if (!opts.force && !free(u - hu, v - hv, u + hu, v + hv)) return null;
    occupy(u - hu, v - hv, u + hu, v + hv);
    const y0 = opts.y ?? 0;
    // Body
    if (!opts.noBody) box(def.mat, u, v, y0 + sy / 2, sx, sy, sz, rot, def.tint, 0.8);
    if (kind === 'desk') { for (const du of [-0.6, 0.6]) box('darkMetal', u + du * Math.cos(rot), v, 0.35, 0.05, 0.7, 0.6, rot, [0.6, 0.6, 0.6]); }
    if (kind === 'vending') {
      box('windowGlass', u, v - 0.0, y0 + 1.15, sx * 0.6, 1.1, sz + 0.02, rot);
      for (let k = 0; k < 4; k++) box('plastic', u - 0.12, v, y0 + 0.75 + k * 0.28, 0.45, 0.1, sz * 0.9, rot, [[0.8, 0.2, 0.2], [0.2, 0.4, 0.8], [0.9, 0.7, 0.2], [0.3, 0.7, 0.3]][k]);
    }
    if (!opts.noCollider) colliderAt(u, v, hu - 0.05, hv - 0.05, y0 + sy);
    // Moving part
    const [x, z] = toWorld(u, v);
    const yaw = yawOf(rot);
    const holder = new THREE.Group();
    holder.position.set(x, base + y0, z);
    holder.rotation.y = yaw;
    const partMat = mats.solid(def.mat, new THREE.Color(def.tint[0] * 0.95, def.tint[1] * 0.95, def.tint[2] * 0.95).getHex());
    let pivot = null;
    if (def.mode === 'hinge') {
      pivot = new THREE.Group();
      pivot.position.set(-sx / 2, 0, sz / 2 + 0.01);
      const g = new THREE.BoxGeometry(sx, sy * 0.96, 0.04); g.translate(sx / 2, sy / 2, 0.02);
      pivot.add(new THREE.Mesh(g, partMat));
      holder.add(pivot);
    } else if (def.mode === 'slide') {
      pivot = new THREE.Group();
      pivot.position.set(0, sy * 0.72, sz / 2 - 0.2);
      const g = new THREE.BoxGeometry(sx * 0.85, Math.min(0.28, sy * 0.25), 0.42);
      pivot.add(new THREE.Mesh(g, partMat));
      holder.add(pivot);
    } else if (def.mode === 'lid') {
      pivot = new THREE.Group();
      pivot.position.set(0, sy + 0.01, -sz / 2);
      const g = new THREE.BoxGeometry(sx + 0.02, 0.05, sz + 0.02); g.translate(0, 0.025, sz / 2);
      pivot.add(new THREE.Mesh(g, partMat));
      holder.add(pivot);
    }
    group.add(holder);
    const c = {
      id: `${b.id}:c${interior.containers.length}`, kind: 'container', ctype: kind, label: def.label, table: opts.table || def.table,
      guaranteed: opts.guaranteed || [], x: x + Math.sin(yaw) * (sz / 2 + 0.3), y: base + y0 + Math.min(1.2, sy * 0.6), z: z + Math.cos(yaw) * (sz / 2 + 0.3),
      radius: 1.5, searchTime: def.time, pivot, mode: def.mode, open: 0, target: 0, opened: false, items: null, needs: def.needs || null, building: b.id
    };
    interior.containers.push(c);
    return c;
  };

  const shelf = (u, v, len, rot, h = 1.9, items = true) => {
    const along = Math.abs(Math.sin(rot)) < 0.5; // shelf length runs along u
    const hu = along ? len / 2 : 0.3, hv = along ? 0.3 : len / 2;
    if (!free(u - hu, v - hv, u + hu, v + hv)) return false;
    occupy(u - hu - 0.2, v - hv - 0.2, u + hu + 0.2, v + hv + 0.2);
    const tint = [0.7, 0.72, 0.74];
    box('paintedMetal', u, v, h / 2, along ? len : 0.08, h, along ? 0.08 : len, 0, tint);
    for (let k = 0; k < 4; k++) {
      const y = 0.12 + k * (h - 0.2) / 3;
      box('paintedMetal', u, v, y, along ? len : 0.55, 0.04, along ? 0.55 : len, 0, tint);
      if (!items) continue;
      // Product boxes and cans, some fallen
      for (let t = -len / 2 + 0.2; t < len / 2 - 0.2; t += 0.3) {
        if (!rng.chance(0.45)) continue;
        const pu = along ? u + t : u + (rng.next() - 0.5) * 0.3, pv = along ? v + (rng.next() - 0.5) * 0.3 : v + t;
        const hh = rng.range(0.12, 0.3);
        box('plastic', pu, pv, y + 0.02 + hh / 2, 0.18, hh, 0.14, rng.range(-0.3, 0.3), [rng.range(0.3, 0.9), rng.range(0.3, 0.8), rng.range(0.2, 0.7)]);
      }
      if (rng.chance(0.35)) addPickup(along ? u + rng.range(-len / 2 + 0.3, len / 2 - 0.3) : u, along ? v : v + rng.range(-len / 2 + 0.3, len / 2 - 0.3), y + 0.04);
    }
    colliderAt(u, v, hu, hv, h);
    return true;
  };

  const counter = (u, v, len, rot = 0, withDrawer = true) => {
    const across = Math.abs(Math.sin(rot)) > 0.5;
    const hu = across ? 0.4 : len / 2, hv = across ? len / 2 : 0.4;
    if (!free(u - hu, v - hv, u + hu, v + hv)) return false;
    occupy(u - hu, v - hv, u + hu, v + hv);
    box('wood', u, v, 0.48, across ? 0.7 : len, 0.96, across ? len : 0.7, 0, [0.55, 0.45, 0.38]);
    box('concrete', u, v, 0.99, across ? 0.8 : len + 0.05, 0.05, across ? len + 0.05 : 0.8, 0, [0.9, 0.9, 0.9]);
    box('darkMetal', u, v, 1.15, 0.45, 0.28, 0.35, rot, [0.4, 0.4, 0.4]); // register
    colliderAt(u, v, hu, hv, 1.0);
    if (rng.chance(0.5)) addPickup(u + (across ? 0 : len * 0.3), v + (across ? len * 0.3 : 0), 1.03);
    if (withDrawer) addContainer('counter', u + (across ? 0 : -len * 0.3), v + (across ? -len * 0.3 : 0), rot + Math.PI, { force: true, noCollider: true, noBody: true, y: 0 });
    return true;
  };

  const table = (u, v, rot = 0, chairs = 4) => {
    if (!free(u - 0.9, v - 0.9, u + 0.9, v + 0.9)) return false;
    occupy(u - 0.9, v - 0.9, u + 0.9, v + 0.9);
    box('wood', u, v, 0.74, 1.2, 0.05, 0.8, rot, [0.6, 0.48, 0.38]);
    box('darkMetal', u, v, 0.37, 0.08, 0.72, 0.08, rot, [0.5, 0.5, 0.5]);
    for (let k = 0; k < chairs; k++) {
      const a = (k / chairs) * Math.PI * 2;
      const cu = u + Math.cos(a) * 0.9, cv = v + Math.sin(a) * 0.75;
      const fallen = rng.chance(0.25);
      box('wood', cu, cv, fallen ? 0.2 : 0.45, 0.42, 0.05, 0.42, a, [0.5, 0.4, 0.32]);
      if (!fallen) box('wood', cu + Math.cos(a) * 0.2, cv + Math.sin(a) * 0.2, 0.7, 0.42, 0.5, 0.05, a + Math.PI / 2, [0.5, 0.4, 0.32]);
    }
    colliderAt(u, v, 0.6, 0.45, 0.8);
    if (rng.chance(0.4)) addPickup(u + 0.2, v, 0.78);
    return true;
  };

  const restSpot = (kind, u, v, rot = 0) => {
    const along = Math.abs(Math.sin(rot)) < 0.5;
    const [lu, lv] = kind === 'bed' ? [0.95, 2.0] : [2.0, 0.9];
    const hu = (along ? lu : lv) / 2, hv = (along ? lv : lu) / 2;
    if (!free(u - hu, v - hv, u + hu, v + hv)) return false;
    occupy(u - hu, v - hv, u + hu, v + hv);
    if (kind === 'bed') {
      box('darkMetal', u, v, 0.3, lu, 0.12, lv, rot, [0.75, 0.75, 0.75]);
      box('fabric', u, v, 0.45, lu - 0.05, 0.18, lv - 0.05, rot, [0.85, 0.85, 0.8]);
      box('fabric', u, v - (along ? lv / 2 - 0.3 : 0), 0.58, 0.6, 0.1, 0.35, rot, [0.95, 0.95, 0.92]);
    } else {
      box('fabric', u, v, 0.25, lu, 0.45, lv, rot, [0.45, 0.32, 0.25]);
      box('fabric', u, v, 0.65, lu, 0.5, 0.25, rot, [0.4, 0.28, 0.22]);
    }
    colliderAt(u, v, hu, hv, 0.6);
    const [x, z] = toWorld(u, v);
    interior.rests.push({ id: `${b.id}:r${interior.rests.length}`, kind: 'rest', x, y: base + 0.6, z, radius: 1.8, label: kind === 'bed' ? 'Bed' : 'Sofa' });
    return true;
  };

  const wallSpot = (side, t, depth = 0.4) => {
    // side: 'back' | 'left' | 'right' ; t in [0,1]; returns [u, v, rot]
    if (side === 'back') return [0.6 + t * (W - 1.2), D - depth, Math.PI * 0];
    if (side === 'left') return [depth, 1.0 + t * (D - 2.0), -Math.PI / 2];
    return [W - depth, 1.0 + t * (D - 2.0), Math.PI / 2];
  };
  // Containers placed against walls face into the room: rot so local +Z points away from the wall.
  const againstWall = (kind, side, t, opts = {}) => {
    const def = containerDefs[kind];
    const depth = def.size[2] / 2 + 0.06;
    const [u, v] = wallSpot(side, t, depth);
    const rot = side === 'back' ? 0 : side === 'left' ? Math.PI / 2 : -Math.PI / 2;
    // rot 0 faces the door (-v) which is "away" from the back wall.
    return addContainer(kind, u, v, side === 'back' ? 0 : -rot, opts);
  };

  const scatterDebris = (n) => {
    for (let k = 0; k < n; k++) {
      const u = rng.range(0.5, W - 0.5), v = rng.range(0.5, D - 0.5);
      if (!free(u - 0.2, v - 0.2, u + 0.2, v + 0.2)) continue;
      const r = rng.next();
      if (r < 0.4) box('plastic', u, v, 0.12, rng.range(0.3, 0.6), 0.24, rng.range(0.3, 0.5), rng.range(0, 3), [0.55, 0.42, 0.28]);
      else if (r < 0.7) box('note', u, v, 0.012, 0.21, 0.004, 0.3, rng.range(0, 3));
      else box('interiorWall', u, v, 0.02, 0.6, 0.03, 0.6, rng.range(0, 3), [0.75, 0.74, 0.7]); // fallen ceiling tile
    }
  };

  const guaranteedFor = (t) => ({
    gasShop: [['counter', ['siphon_hose']], ['fridge', ['water_bottle']], ['crate', [{ id: 'jerry_can', fuel: 0 }]]],
    garage: [['toolbox', ['repair_kit', 'scrap_metal']], ['locker', ['duct_tape']], ['toolbox', ['tyre_kit']], ['crate', [{ id: 'jerry_can', fuel: 3 }]]],
    hardware: [['toolbox', ['duct_tape', 'scrap_metal']], ['crate', ['crowbar']]], // the bolt cutters are up in the loft
    market: [['fridge', ['water_bottle', 'water_bottle']], ['fridge', ['soda']], ['crate', ['canned_beans', 'canned_beans']], ['counter', ['energy_bar']]],
    pharmacy: [['medicine', ['medkit', 'antibiotics']], ['medicine', ['purification_tablets']]],
    hospital: [['medicine', ['medkit']], ['cabinet', ['bandage', 'bandage']]],
    police: [['locker', ['crowbar', 'flashlight']], ['locker', ['batteries']], ['locker', ['mre']]],
    radio: [['desk', ['batteries']]]
  }[t] || []);

  // Harlow Hardware: a storage loft along the back wall. Its ladder has collapsed, so the only way up
  // is the crate stack the last scavengers left: jump from crate to crate and climb onto the deck.
  if (type === 'hardware') {
    const LOFT = 2.75;
    const uL = Math.max(4, W * 0.5), u1 = W - 0.05, v0 = D - 3.0, v1 = D - 0.02;
    occupy(uL - 0.2, v0 - 0.4, W, D);
    // Deck, edge beam, posts and a railing along most of the front edge
    box('darkMetal', (uL + u1) / 2, (v0 + v1) / 2, LOFT - 0.09, u1 - uL, 0.14, v1 - v0, 0, [0.5, 0.5, 0.52]);
    box('wood', (uL + u1) / 2, (v0 + v1) / 2, LOFT - 0.01, u1 - uL - 0.04, 0.03, v1 - v0 - 0.04, 0, [0.82, 0.72, 0.56]);
    box('paintedMetal', (uL + u1) / 2, v0 + 0.06, LOFT - 0.2, u1 - uL, 0.22, 0.12, 0, [0.85, 0.62, 0.12]);
    for (const pu of [uL + 0.08, (uL + u1) / 2, u1 - 0.1]) {
      box('paintedMetal', pu, v0 + 0.08, (LOFT - 0.2) / 2, 0.12, LOFT - 0.2, 0.12, 0, [0.85, 0.62, 0.12]);
      colliderAt(pu, v0 + 0.08, 0.07, 0.07, LOFT - 0.2);
    }
    const railU0 = uL + 1.7;
    box('paintedMetal', (railU0 + u1) / 2, v0 + 0.05, LOFT + 1.0, u1 - railU0, 0.05, 0.05, 0, [0.85, 0.62, 0.12]);
    box('paintedMetal', (railU0 + u1) / 2, v0 + 0.05, LOFT + 0.5, u1 - railU0, 0.04, 0.04, 0, [0.85, 0.62, 0.12]);
    for (let pu = railU0; pu <= u1; pu += 1.5) box('paintedMetal', pu, v0 + 0.05, LOFT + 0.5, 0.05, 1.0, 0.05, 0, [0.85, 0.62, 0.12]);
    platformAt((railU0 + u1) / 2, v0 + 0.05, (u1 - railU0) / 2, 0.05, LOFT, LOFT + 1.05, 'rail');
    platformAt((uL + u1) / 2, (v0 + v1) / 2, (u1 - uL) / 2, (v1 - v0) / 2, LOFT - 0.16, LOFT);
    // The fallen ladder, lying on the floor below the loft edge
    for (const s of [-0.22, 0.22]) box('darkMetal', uL - 1.0 + s, v0 - 1.0, 0.04, 0.06, 0.05, 3.0, 0.5, [0.6, 0.6, 0.62]);
    for (let r = 0; r < 9; r++) box('darkMetal', uL - 1.0 - 0.65 + r * 0.16, v0 - 2.3 + r * 0.32, 0.05, 0.46, 0.03, 0.04, 0.5, [0.55, 0.55, 0.58]);
    // Crate stack: 0.85 m, then 1.7 m against the loft edge
    const CR = 0.85;
    const crate = (u, v, n) => {
      for (let i = 0; i < n; i++) {
        box('wood', u, v, i * CR + CR / 2, 1.08, CR - 0.03, 1.08, (i % 2) * 0.12, [0.84, 0.7, 0.5]);
        box('wood', u, v, i * CR + CR / 2, 1.1, 0.08, 1.1, (i % 2) * 0.12, [0.56, 0.45, 0.32]);
      }
      colliderAt(u, v, 0.55, 0.55, n * CR);
    };
    crate(uL - 0.6, D - 1.5, 2);
    crate(uL - 1.8, D - 1.5, 1);
    occupy(uL - 2.5, D - 2.2, uL, D - 0.8);
    // Up top: the bolt cutter crate, more stock, and a loose pickup
    addContainer('crate', W - 1.3, D - 0.6, 0, { y: LOFT, guaranteed: ['bolt_cutters'], force: true, noCollider: true });
    platformAt(W - 1.3, D - 0.6, 0.5, 0.375, LOFT, LOFT + 0.7, 'furniture');
    for (const [cu, cv] of [[uL + 1.0, D - 0.7], [uL + 2.3, D - 0.65]]) {
      box('wood', cu, cv, LOFT + 0.4, 0.8, 0.8, 0.8, 0.2, [0.8, 0.66, 0.48]);
      platformAt(cu, cv, 0.42, 0.42, LOFT, LOFT + 0.8, 'furniture');
    }
    addPickup(Math.max(1.5, uDoor - 2.5), 2.2, 0.02); // floor spot near the entrance (the stock card note goes here)
    addPickup(uL + 1.6, D - 1.9, LOFT + 0.02);
    // Route points (world space): approach, first crate, top crate, loft deck, bolt cutter crate
    interior.loft = { top: base + LOFT, route: [toWorld(uL - 3.4, D - 1.5), toWorld(uL - 1.8, D - 1.5), toWorld(uL - 0.6, D - 1.5), toWorld(uL + 0.9, D - 1.5), toWorld(W - 1.3, D - 1.3)] };
  }

  // Type-specific layouts
  const guaranteed = guaranteedFor(type);
  const placeGuaranteed = () => {
    for (const [kind, items] of guaranteed) {
      let placed = null;
      for (const side of ['back', 'left', 'right']) {
        for (let tries = 0; tries < 6 && !placed; tries++) placed = againstWall(kind, side, rng.next(), { guaranteed: items });
        if (placed) break;
      }
      if (!placed) {
        for (let tries = 0; tries < 20 && !placed; tries++) placed = addContainer(kind, rng.range(1, W - 1), rng.range(3, D - 1), 0, { guaranteed: items });
      }
    }
  };
  placeGuaranteed();

  const rowsOfShelves = (spacing = 3.0, start = 4.0, h = 1.9) => {
    for (let v = start; v < D - 2.2; v += spacing) {
      let u = 1.4;
      while (u < W - 2) {
        const len = Math.min(rng.range(3, 5.5), W - 1.4 - u);
        if (len > 1.5) shelf(u + len / 2, v, len, 0, h);
        u += len + 1.6;
      }
    }
  };

  switch (type) {
    case 'store': case 'gasShop': case 'market': {
      counter(Math.min(W - 2, uDoor + 3.2), 2.2, 2.6, 0);
      const nf = type === 'market' ? 6 : 3;
      for (let k = 0; k < nf; k++) againstWall('fridge', 'back', (k + 0.5) / nf);
      rowsOfShelves(type === 'market' ? 2.8 : 3.0, 4.2);
      if (rng.chance(0.6)) againstWall('vending', rng.chance(0.5) ? 'left' : 'right', 0.15);
      scatterDebris(type === 'market' ? 22 : 10);
      break;
    }
    case 'pharmacy': {
      counter(W / 2, D - 2.0, Math.min(5, W - 3), 0);
      for (let k = 0; k < 3; k++) againstWall('medicine', 'left', (k + 0.5) / 3);
      for (let k = 0; k < 2; k++) againstWall('medicine', 'right', (k + 0.5) / 2);
      rowsOfShelves(3.0, 3.8, 1.6);
      scatterDebris(10);
      break;
    }
    case 'garage': {
      // Workbench along a side wall, tool chests, an abandoned car on the floor
      const wbU = 0.5;
      box('wood', wbU, D * 0.5, 0.45, 0.8, 0.9, Math.min(5, D - 3), 0, [0.5, 0.42, 0.35]);
      colliderAt(wbU, D * 0.5, 0.4, Math.min(5, D - 3) / 2, 0.95);
      occupy(0, D * 0.5 - 2.5, 1.1, D * 0.5 + 2.5);
      for (let k = 0; k < 3; k++) againstWall('toolbox', 'right', (k + 0.5) / 3);
      againstWall('locker', 'back', 0.85); againstWall('locker', 'back', 0.92);
      const cu = W * 0.62, cv = D * 0.58;
      if (free(cu - 1.1, cv - 2.5, cu + 1.1, cv + 2.5)) {
        occupy(cu - 1.1, cv - 2.5, cu + 1.1, cv + 2.5);
        const [x, z] = toWorld(cu, cv);
        set.get('rust').add(wreckGeometry('sedan', true), mat4(x, base, z, 0, yawOf(0) + Math.PI / 2 * 0 + (Math.abs(uDir[0]) > 0.5 ? 0 : 0), 0), [0.55, 0.5, 0.45]);
        colliderAt(cu, cv, 0.95, 2.3, 1.5);
      }
      for (let k = 0; k < 4; k++) { const u = rng.range(1, W - 1), v = rng.range(D * 0.75, D - 0.6); if (free(u - 0.4, v - 0.4, u + 0.4, v + 0.4)) { occupy(u - 0.4, v - 0.4, u + 0.4, v + 0.4); const [x, z] = toWorld(u, v); for (const [m, g] of Object.entries(propGeometry('tire'))) for (let s = 0; s < 3; s++) set.get(m).add(g, mat4(x, base + s * 0.26, z)); } }
      for (let k = 0; k < 3; k++) addPickup(wbU + 0.1, D * 0.5 + (k - 1) * 1.2, 0.92);
      break;
    }
    case 'hardware': case 'warehouse': {
      for (let v = 5; v < D - 2.5; v += 3.6) {
        for (let u = 2; u < W - 3; u += 6.5) shelf(u + 2.2, v, 4.4, 0, 3.2);
      }
      for (let k = 0; k < 4; k++) againstWall('crate', rng.pick(['back', 'left', 'right']), rng.next());
      if (type === 'hardware') againstWall('toolbox', 'left', 0.2);
      scatterDebris(12);
      break;
    }
    case 'office': case 'radio': {
      for (let v = 3.2; v < D - 1.5; v += 2.6) for (let u = 1.6; u < W - 1.5; u += 2.8) {
        if (rng.chance(0.7)) addContainer('desk', u, v, rng.chance(0.85) ? 0 : Math.PI);
      }
      for (let k = 0; k < 3; k++) againstWall('cabinet', 'back', (k + 0.5) / 3 * 0.6);
      if (type === 'radio') {
        // Broadcast console against the back wall
        const [u, v] = [W * 0.75, D - 0.6];
        box('darkMetal', u, v, 0.5, 2.6, 1.0, 0.8, 0, [0.35, 0.35, 0.38]);
        box('darkMetal', u, v + 0.25, 1.35, 2.6, 0.7, 0.25, 0, [0.25, 0.25, 0.28]);
        for (let k = 0; k < 8; k++) box('lampAmber', u - 1.1 + k * 0.3, v - 0.15, 1.05, 0.06, 0.03, 0.02, 0);
        box('lampRed', u + 1.0, v + 0.1, 1.55, 0.05, 0.05, 0.02, 0);
        colliderAt(u, v, 1.3, 0.45, 1.6);
        occupy(u - 1.4, v - 1.0, u + 1.4, v + 0.5);
        const [x, z] = toWorld(u, v - 0.9);
        interior.specials.push({ id: 'radio_console', kind: 'radio', x, y: base + 1.1, z, radius: 1.8, label: 'Use radio transmitter' });
        interior.lightSpots.push({ x, y: base + 1.6, z, kind: 'lantern', color: 0xff9a4a, intensity: 0.9, flicker: true });
      }
      scatterDebris(16);
      break;
    }
    case 'police': {
      counter(W / 2, 3.0, Math.min(5, W - 4), 0);
      for (let k = 0; k < 5; k++) againstWall('locker', 'left', (k + 0.5) / 5);
      for (let k = 0; k < 2; k++) addContainer('desk', W * 0.7, 6 + k * 2.6, 0);
      restSpot('sofa', W * 0.75, D - 1.2, Math.PI);
      scatterDebris(12);
      break;
    }
    case 'hospital': {
      counter(W * 0.3, 2.8, 3.5, 0);
      for (let k = 0; k < 4; k++) restSpot('bed', 1.2 + k * 2.4, D - 1.4, 0);
      for (let k = 0; k < 3; k++) againstWall('medicine', 'right', (k + 0.5) / 3);
      againstWall('cabinet', 'left', 0.5);
      scatterDebris(14);
      break;
    }
    case 'apartment': {
      for (let k = 0; k < 2; k++) againstWall('mailbox', 'left', 0.25 + k * 0.3);
      restSpot('sofa', W * 0.6, D * 0.55, Math.PI / 2);
      table(W * 0.35, D * 0.6, 0, 2);
      againstWall('cupboard', 'back', 0.3);
      againstWall('fridge', 'back', 0.6);
      scatterDebris(8);
      break;
    }
    case 'house': {
      restSpot('bed', W * 0.8, D - 1.3, 0);
      restSpot('sofa', W * 0.3, D * 0.45, Math.PI);
      table(W * 0.55, D * 0.4, 0, 4);
      againstWall('cupboard', 'left', 0.7);
      againstWall('fridge', 'left', 0.4);
      scatterDebris(6);
      break;
    }
    case 'cafe': case 'diner': {
      counter(W * 0.55, D - 2.2, Math.min(6, W - 4), 0);
      for (let k = 0; k < 3; k++) table(1.6 + k * 2.6, 3.2, 0, 2);
      for (let k = 0; k < 2; k++) againstWall('fridge', 'back', 0.15 + k * 0.12);
      againstWall('cupboard', 'back', 0.85);
      scatterDebris(8);
      break;
    }
    case 'church': {
      for (let v = 3; v < D - 4; v += 1.6) for (const u of [W * 0.3, W * 0.7]) {
        if (!free(u - 1.6, v - 0.3, u + 1.6, v + 0.3)) continue;
        occupy(u - 1.6, v - 0.3, u + 1.6, v + 0.3);
        box('wood', u, v, 0.45, 3.0, 0.08, 0.45, 0, [0.5, 0.38, 0.28]);
        box('wood', u, v + 0.25, 0.7, 3.0, 0.6, 0.06, 0, [0.5, 0.38, 0.28]);
        colliderAt(u, v, 1.5, 0.3, 0.9);
      }
      box('stone', W / 2, D - 1.5, 0.5, 2.5, 1.0, 1.0, 0, [0.9, 0.88, 0.85], 2);
      colliderAt(W / 2, D - 1.5, 1.25, 0.5, 1.0);
      const [x, z] = toWorld(W / 2, D - 2.3);
      interior.lightSpots.push({ x, y: base + 1.3, z, kind: 'lantern', color: 0xffb060, intensity: 1.1, flicker: true });
      for (let k = 0; k < 6; k++) box('lampWarm', W / 2 - 1 + k * 0.4, D - 1.5, 1.08, 0.04, 0.14, 0.04, 0);
      againstWall('crate', 'left', 0.8, { table: 'military' });
      againstWall('cabinet', 'right', 0.8);
      restSpot('sofa', W * 0.15, D - 1.5, Math.PI / 2);
      break;
    }
    default: scatterDebris(8);
  }
  // A few loose pickups anywhere on the floor
  for (let k = 0; k < 2; k++) { const u = rng.range(1, W - 1), v = rng.range(2, D - 1); if (free(u - 0.2, v - 0.2, u + 0.2, v + 0.2)) addPickup(u, v, 0.02); }
  // Survivor camp lantern in some interiors (warm light at night)
  if (rng.chance(0.4)) {
    const u = rng.range(1, W - 1), v = rng.range(2, D - 1);
    const [x, z] = toWorld(u, v);
    interior.lightSpots.push({ x, y: base + 0.6, z, kind: 'lantern', color: 0xffa050, intensity: 0.8, flicker: true });
    const lm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.25, 8), mats.get('lampWarm'));
    lm.position.set(x, base + 0.13, z);
    group.add(lm);
  }

  // Build interior meshes
  set.toMeshes(group, mats, { castShadow: false, receiveShadow: true });
  for (const m of group.children) if (m.material?.transparent) m.renderOrder = 1;
  ch.group.add(group);

  // Name sign
  if (b.poi && POI_INFO[type]?.label) cb.addSign(b, POI_INFO[type].label, b.door, SIGN_STYLE[type] || {});
  else if (NAMES[type]?.length && (storefront || type === 'apartment' || type === 'office' || type === 'warehouse')) cb.addSign(b, rng.pick(NAMES[type]), b.door, { bg: rng.pick(['#203038', '#3a2a24', '#2c3a2a', '#2a2a36']), accent: rng.pick(['#c8553d', '#e0b040', '#4aa0c0']) });

  // Mark interior floor for surface lookups and register the room for camera/lighting logic
  const block = b.block;
  block.interiors = block.interiors || [];
  block.interiors.push(interior);
  block.interiorAt = (x, z) => block.interiors.find((r) => x > r.rect[0] && x < r.rect[2] && z > r.rect[1] && z < r.rect[3]) || null;
  return interior;
}
