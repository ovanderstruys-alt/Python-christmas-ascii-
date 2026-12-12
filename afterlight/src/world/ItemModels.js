// Small 3D models for loose items (shown where loot lies in the world and in the player's hands).
import * as THREE from 'three';
import { GeoBuilder } from './GeoBuilder.js';
import { mat4 } from './Props.js';
import { ITEMS } from '../gameplay/Items.js';

const cache = new Map();
const col = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };

function cylinder(b, x, y, z, r, h, tint, seg = 10, rx = 0, rz = 0) {
  b.add(new THREE.CylinderGeometry(r, r, h, seg), mat4(x, y, z, rx, 0, rz), tint);
}
function box(b, x, y, z, sx, sy, sz, tint, ry = 0, rz = 0) {
  b.add(new THREE.BoxGeometry(sx, sy, sz), mat4(x, y, z, 0, ry, rz), tint);
}

const BUILD = {
  can(b, c) { cylinder(b, 0, 0.055, 0, 0.037, 0.11, c); cylinder(b, 0, 0.112, 0, 0.034, 0.006, [0.75, 0.75, 0.75]); cylinder(b, 0, 0.003, 0, 0.034, 0.006, [0.6, 0.6, 0.6]); },
  bottle(b, c) { cylinder(b, 0, 0.1, 0, 0.035, 0.2, c, 10); b.add(new THREE.CylinderGeometry(0.014, 0.035, 0.05, 10), mat4(0, 0.225, 0), c); cylinder(b, 0, 0.255, 0, 0.015, 0.018, [0.2, 0.35, 0.7]); },
  bar(b, c) { box(b, 0, 0.012, 0, 0.13, 0.024, 0.045, c); },
  box(b, c) { box(b, 0, 0.1, 0, 0.16, 0.2, 0.07, c); box(b, 0, 0.13, 0.0352, 0.12, 0.06, 0.001, [0.95, 0.92, 0.85]); },
  bag(b, c) { b.add(new THREE.SphereGeometry(0.1, 10, 6), mat4(0, 0.05, 0, 0, 0, 0, 1, 0.45, 0.65), c); },
  apple(b, c) { b.add(new THREE.SphereGeometry(0.045, 10, 8), mat4(0, 0.045, 0), c); cylinder(b, 0, 0.095, 0, 0.004, 0.02, [0.3, 0.2, 0.1]); },
  pills(b, c) { cylinder(b, 0, 0.04, 0, 0.022, 0.08, c, 10); cylinder(b, 0, 0.085, 0, 0.024, 0.014, [0.95, 0.95, 0.95]); },
  bandage(b, c) { cylinder(b, 0, 0.03, 0, 0.035, 0.06, c, 12); },
  medkit(b, c) { box(b, 0, 0.06, 0, 0.26, 0.12, 0.17, c); box(b, 0, 0.06, 0.0855, 0.08, 0.025, 0.001, [1, 1, 1]); box(b, 0, 0.06, 0.0855, 0.025, 0.08, 0.001, [1, 1, 1]); box(b, 0, 0.13, 0, 0.1, 0.02, 0.03, [0.15, 0.15, 0.15]); },
  jerrycan(b, c) {
    box(b, 0, 0.23, 0, 0.17, 0.42, 0.34, c);
    box(b, 0, 0.47, -0.06, 0.05, 0.04, 0.16, c);
    cylinder(b, 0, 0.47, 0.12, 0.025, 0.06, [0.15, 0.15, 0.15], 8, 0.6);
    for (const s of [-1, 1]) box(b, s * 0.086, 0.23, 0, 0.004, 0.3, 0.24, [c[0] * 0.75, c[1] * 0.75, c[2] * 0.75]);
  },
  hose(b, c) { b.add(new THREE.TorusGeometry(0.12, 0.018, 6, 18), mat4(0, 0.02, 0, Math.PI / 2, 0, 0), c); b.add(new THREE.TorusGeometry(0.1, 0.018, 6, 18), mat4(0, 0.05, 0, Math.PI / 2, 0, 0), c); },
  toolbox(b, c) { box(b, 0, 0.09, 0, 0.42, 0.18, 0.2, c); box(b, 0, 0.2, 0, 0.26, 0.025, 0.03, [0.15, 0.15, 0.15]); box(b, 0, 0.181, 0, 0.43, 0.01, 0.21, [0.2, 0.2, 0.2]); },
  scrap(b, c) { const g = new THREE.IcosahedronGeometry(0.11, 0); b.add(g, mat4(0, 0.06, 0, 0.3, 0.5, 0, 1.4, 0.5, 1), c); box(b, 0.08, 0.02, 0.05, 0.2, 0.01, 0.06, [0.5, 0.45, 0.4], 0.6); },
  tape(b, c) { b.add(new THREE.TorusGeometry(0.045, 0.02, 6, 16), mat4(0, 0.02, 0, Math.PI / 2, 0, 0), c); },
  flashlight(b, c) { cylinder(b, 0, 0.022, 0, 0.02, 0.18, c, 10, Math.PI / 2); b.add(new THREE.CylinderGeometry(0.032, 0.022, 0.05, 10), mat4(0, 0.03, 0.105, Math.PI / 2, 0, 0), c); },
  batteries(b, c) { for (const x of [-0.015, 0.015]) { cylinder(b, x, 0.025, 0, 0.0135, 0.05, c, 8); cylinder(b, x, 0.051, 0, 0.005, 0.004, [0.8, 0.8, 0.8], 6); } },
  crowbar(b, c) { box(b, 0, 0.012, 0, 0.022, 0.022, 0.62, c); box(b, 0, 0.03, 0.33, 0.022, 0.06, 0.03, c, 0, 0); },
  cutters(b, c) {
    for (const s of [-1, 1]) { box(b, s * 0.03, 0.02, 0.1, 0.025, 0.025, 0.55, c, s * 0.05); box(b, s * 0.03, 0.02, -0.25, 0.022, 0.03, 0.16, [0.5, 0.5, 0.52], s * 0.05); }
    box(b, 0, 0.02, -0.15, 0.08, 0.04, 0.05, [0.3, 0.3, 0.3]);
  }
};

/** Geometry (vertex coloured) for an item id. */
export function itemGeometry(itemId) {
  const def = ITEMS[itemId];
  const model = def?.model || 'box';
  const key = `${model}:${def?.color}`;
  if (cache.has(key)) return cache.get(key);
  const b = new GeoBuilder();
  const c = col(def?.color ?? 0x888888);
  (BUILD[model] || BUILD.box)(b, c);
  const g = b.build();
  cache.set(key, g);
  return g;
}

let itemMaterial = null;
export function getItemMaterial(materials) {
  if (!itemMaterial) itemMaterial = materials.variant('plastic', 'items', { vertexColors: true, color: new THREE.Color(1, 1, 1), roughness: 0.55, metalness: 0.15 });
  return itemMaterial;
}

export function makeItemMesh(itemId, materials) {
  const m = new THREE.Mesh(itemGeometry(itemId), getItemMaterial(materials));
  m.castShadow = false;
  m.receiveShadow = true;
  return m;
}
