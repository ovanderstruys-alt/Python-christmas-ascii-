// The survivor's 3D model: a jointed rig (hips > spine > chest > neck > head, shoulders > elbows,
// hips > knees > ankles) dressed with sculpted parts: lathe-turned torso and limbs, a deformed head
// with a face, a knit beanie, a field jacket with collar, pockets and cuffs, cargo trousers with knee
// pads, laced boots, fingerless gloves, a belt with pouches and a loaded backpack.
// Parts are merged per bone and per material (cloth / gear / skin), all tinted with vertex colours,
// so the whole character costs about 25 draw calls.
import * as THREE from 'three';
import { GeoBuilder } from '../world/GeoBuilder.js';
import { mat4 } from '../world/Props.js';

// ------------------------------------------------------------------------------------ palette
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const C = {
  jacket: lin(0x55603f), jacketDark: lin(0x3d4630), collar: lin(0x4a5337),
  pants: lin(0x3b3f45), pantsDark: lin(0x2c3035), pad: lin(0x1f2226),
  scarf: lin(0x5e3a2e), beanie: lin(0x2e3338), beanieRib: lin(0x262a2e),
  pack: lin(0x6b5a3c), packDark: lin(0x4e4230), packStrap: lin(0x2b2620), roll: lin(0x40523f),
  skin: lin(0xc8916e), skinShade: lin(0xb07a5c), lips: lin(0x9a5b4c), brow: lin(0x3a2a20),
  beard: lin(0x5b4231), stubble: lin(0x9a7058), eyeWhite: lin(0xcfc6bc), iris: lin(0x3a2c20), lid: lin(0xa06a50),
  boot: lin(0x4a3527), sole: lin(0x1c1a18), lace: lin(0x8a7a60), leather: lin(0x3b2c22),
  glove: lin(0x24272a), metal: lin(0x9a9c9e), bottle: lin(0x5f7d8c)
};

// ------------------------------------------------------------------------------------ shapes
/** Tapered limb turned on a lathe: profile [[t, r], ...] with t from 0 (top) to 1 (bottom), along -Y. */
function limbGeo(len, profile, seg = 12) {
  const pts = [new THREE.Vector2(0.0001, 0.002)];
  for (const [t, r] of profile) pts.push(new THREE.Vector2(r, -t * len));
  pts.push(new THREE.Vector2(0.0001, -len - 0.002));
  // three's lathe expects points ordered bottom -> top for outward normals
  pts.reverse();
  return new THREE.LatheGeometry(pts, seg);
}

/** Rounded box: a subdivided box whose vertices are pushed onto a rounded shell. */
const rbCache = new Map();
function roundedBox(w, h, d, r, seg = 3) {
  const key = `${w}|${h}|${d}|${r}`;
  if (rbCache.has(key)) return rbCache.get(key);
  const g = new THREE.BoxGeometry(w, h, d, seg * 2, seg * 2, seg * 2);
  const p = g.attributes.position, n = g.attributes.normal;
  const ix = w / 2 - r, iy = h / 2 - r, iz = d / 2 - r;
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let k = 0; k < p.count; k++) {
    v.fromBufferAttribute(p, k);
    c.set(Math.max(-ix, Math.min(ix, v.x)), Math.max(-iy, Math.min(iy, v.y)), Math.max(-iz, Math.min(iz, v.z)));
    v.sub(c);
    const l = v.length() || 1;
    v.multiplyScalar(1 / l);
    n.setXYZ(k, v.x, v.y, v.z);
    p.setXYZ(k, c.x + v.x * r, c.y + v.y * r, c.z + v.z * r);
  }
  rbCache.set(key, g);
  return g;
}

/** Head: a sphere sculpted into a skull with a tapered jaw, chin, cheekbones and a flatter face. */
function headGeo(r, opts = {}) {
  const { band = null, seg = 22 } = opts;
  const g = band
    ? new THREE.SphereGeometry(r, seg, 16, band.phi0, band.phiLen, band.th0, band.thLen)
    : new THREE.SphereGeometry(r, seg, 18);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let k = 0; k < p.count; k++) {
    v.fromBufferAttribute(p, k);
    const y = v.y / r, z = v.z / r;
    // Narrow the lower head into a jaw; push the chin forward and down a little
    if (y < 0.1) {
      const t = Math.min(1, (0.1 - y) / 1.1);
      v.x *= 1 - 0.34 * t * t;
      v.z *= 1 - 0.12 * t;
      if (z > 0.2) { v.z += r * 0.1 * t * z; v.y -= r * 0.08 * t * z; }
    }
    // Flatten the face plane slightly, round the back of the skull
    if (z > 0.55) v.z -= (z - 0.55) * r * 0.25;
    if (z < -0.3) v.z *= 1.06;
    // Cheekbones
    if (y > -0.25 && y < 0.15 && z > 0.3) v.x *= 1.04;
    p.setXYZ(k, v.x * 0.9, v.y * 1.1, v.z);
  }
  g.computeVertexNormals();
  return g;
}

const SPH = (s = 14, r = 10) => new THREE.SphereGeometry(1, s, r);
const CYLG = (seg = 12, top = 1, bot = 1, open = false) => new THREE.CylinderGeometry(top, bot, 1, seg, 1, open);
const TORUS = (tube = 0.25, seg = 14) => new THREE.TorusGeometry(1, tube, 6, seg);

// ------------------------------------------------------------------------------------ cloth texture
let CLOTH = null;
/** Small tileable twill weave: albedo grain + normal map, shared by all character clothing. */
function clothTextures() {
  if (CLOTH) return CLOTH;
  const S = 128;
  const hgt = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const tw = Math.sin(((x + y) / S) * Math.PI * 2 * 24) * 0.5 + 0.5;          // diagonal twill
    const th = Math.sin((x / S) * Math.PI * 2 * 48) * Math.sin((y / S) * Math.PI * 2 * 48) * 0.25;
    hgt[y * S + x] = tw * 0.7 + th * 0.3 + (Math.random() - 0.5) * 0.12;
  }
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const A = mk(), N = mk();
  const a = A.getContext('2d'), nctx = N.getContext('2d');
  const ai = a.createImageData(S, S), ni = nctx.createImageData(S, S);
  const H = (x, y) => hgt[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    const g = 0.86 + H(x, y) * 0.14;
    ai.data[i] = ai.data[i + 1] = ai.data[i + 2] = g * 255; ai.data[i + 3] = 255;
    const dx = (H(x + 1, y) - H(x - 1, y)) * 1.6, dy = (H(x, y - 1) - H(x, y + 1)) * 1.6;
    const l = Math.hypot(dx, dy, 1);
    ni.data[i] = (-dx / l * 0.5 + 0.5) * 255; ni.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; ni.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; ni.data[i + 3] = 255;
  }
  a.putImageData(ai, 0, 0); nctx.putImageData(ni, 0, 0);
  const tex = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 3);
    t.anisotropy = 4;
    return t;
  };
  CLOTH = { map: tex(A, true), normalMap: tex(N, false) };
  return CLOTH;
}

function characterMaterials() {
  const cloth = clothTextures();
  return {
    cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0, map: cloth.map, normalMap: cloth.normalMap, normalScale: new THREE.Vector2(0.55, 0.55) }),
    gear: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 }),
    skin: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0 })
  };
}

// ------------------------------------------------------------------------------------ builder
class Part {
  constructor() { this.b = { cloth: new GeoBuilder(), gear: new GeoBuilder(), skin: new GeoBuilder() }; }
  add(mat, geo, m, tint) { this.b[mat].add(geo, m, tint); return this; }
  attach(bone, mats) {
    for (const [k, b] of Object.entries(this.b)) {
      if (b.empty) continue;
      const mesh = new THREE.Mesh(b.build(), mats[k]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      bone.add(mesh);
    }
  }
}

/**
 * Builds the rig. Bone layout (and so the animation code) matches Player.animate:
 * hips (y 0.98) > spine (+0.08) > chest (+0.5) > neck (+0.06) > head (+0.08);
 * shoulders at chest (+-0.205, -0.035) > elbow (-0.31); hips (+-0.1, -0.06) > knee (-0.44) > ankle (-0.42).
 */
export function buildCharacter() {
  const mats = characterMaterials();
  const root = new THREE.Group();
  root.name = 'player';
  const hips = new THREE.Group(); hips.position.y = 0.98; root.add(hips);
  const spine = new THREE.Group(); spine.position.y = 0.08; hips.add(spine);
  const chest = new THREE.Group(); chest.position.y = 0.5; spine.add(chest);
  const neck = new THREE.Group(); neck.position.y = 0.06; chest.add(neck);
  const head = new THREE.Group(); head.position.y = 0.08; neck.add(head);

  // -------------------------------------------------------------- hips: pelvis, belt, pouches
  {
    const P = new Part();
    P.add('cloth', roundedBox(0.35, 0.21, 0.22, 0.075), mat4(0, -0.025, 0), C.pants);
    P.add('cloth', limbGeo(0.12, [[0, 0.158], [1, 0.16]], 16), mat4(0, 0.1, 0, 0, 0, 0, 1, 1, 0.72), C.pants); // waistband
    P.add('gear', CYLG(18, 1, 1, true), mat4(0, 0.045, 0, 0, 0, 0, 0.168, 0.045, 0.168 * 0.74), C.leather); // belt
    P.add('gear', roundedBox(0.06, 0.045, 0.012, 0.006), mat4(0, 0.045, 0.126), C.metal); // buckle
    for (const s of [-1, 1]) {
      P.add('gear', roundedBox(0.07, 0.09, 0.05, 0.015), mat4(s * 0.15, -0.0, -0.06, 0, s * 0.9, 0), C.packDark); // pouches
      P.add('gear', roundedBox(0.072, 0.03, 0.052, 0.01), mat4(s * 0.15, 0.045, -0.06, 0, s * 0.9, 0), C.leather);
    }
    P.attach(hips, mats);
  }

  // -------------------------------------------------------------- spine: torso / field jacket
  {
    const P = new Part();
    const torso = limbGeo(0.56, [[0, 0.075], [0.06, 0.13], [0.16, 0.178], [0.32, 0.186], [0.55, 0.176], [0.78, 0.158], [0.92, 0.16], [1, 0.162]], 18);
    P.add('cloth', torso, mat4(0, 0.54, 0, 0, 0, 0, 1, 1, 0.64), C.jacket);
    // Hem flaring over the belt
    P.add('cloth', limbGeo(0.09, [[0, 0.163], [1, 0.172]], 18), mat4(0, 0.03, 0, 0, 0, 0, 1, 1, 0.7), C.jacketDark);
    // Zip and placket
    P.add('cloth', roundedBox(0.03, 0.46, 0.02, 0.008), mat4(0, 0.26, 0.112, -0.03, 0, 0), C.jacketDark);
    P.add('gear', roundedBox(0.006, 0.44, 0.006, 0.002), mat4(0, 0.26, 0.123, -0.03, 0, 0), C.metal);
    for (const s of [-1, 1]) {
      // Chest pockets with flaps and hip pockets
      P.add('cloth', roundedBox(0.09, 0.1, 0.022, 0.01), mat4(s * 0.08, 0.34, 0.117, -0.08, s * 0.12, 0), C.jacket);
      P.add('cloth', roundedBox(0.096, 0.03, 0.028, 0.01), mat4(s * 0.08, 0.395, 0.12, -0.08, s * 0.12, 0), C.jacketDark);
      P.add('cloth', roundedBox(0.11, 0.1, 0.025, 0.012), mat4(s * 0.095, 0.11, 0.096, 0.05, s * 0.25, 0), C.jacket);
      // Shoulder yoke seams
      P.add('cloth', roundedBox(0.12, 0.018, 0.14, 0.008), mat4(s * 0.11, 0.5, 0, 0, 0, s * -0.35), C.jacketDark);
    }
    // Stand-up collar and scarf
    P.add('cloth', limbGeo(0.08, [[0, 0.072], [1, 0.088]], 16), mat4(0, 0.605, -0.006, 0, 0, 0, 1, 1, 0.9), C.collar);
    P.add('cloth', TORUS(0.34, 16), mat4(0, 0.53, 0.006, Math.PI / 2, 0, 0, 0.088, 0.08, 0.06), C.scarf);
    P.add('cloth', roundedBox(0.05, 0.09, 0.018, 0.008), mat4(0.035, 0.47, 0.117, -0.2, 0, 0.12), C.scarf); // scarf tail
    P.attach(spine, mats);
  }

  // -------------------------------------------------------------- chest: backpack, straps, neck
  {
    const P = new Part();
    const bz = -0.205;
    P.add('cloth', roundedBox(0.31, 0.43, 0.17, 0.06), mat4(0, -0.21, bz, 0.04, 0, 0), C.pack);
    P.add('cloth', roundedBox(0.33, 0.08, 0.19, 0.035), mat4(0, 0.0, bz - 0.004, 0.1, 0, 0), C.packDark); // lid
    P.add('cloth', roundedBox(0.23, 0.15, 0.05, 0.02), mat4(0, -0.28, bz - 0.1, 0.04, 0, 0), C.packDark); // front pocket
    for (const s of [-1, 1]) {
      P.add('cloth', roundedBox(0.055, 0.17, 0.12, 0.02), mat4(s * 0.175, -0.29, bz, 0.04, 0, 0), C.packDark); // side pockets
      P.add('gear', roundedBox(0.02, 0.16, 0.012, 0.005), mat4(s * 0.07, -0.12, bz - 0.09, 0.04, 0, 0), C.packStrap); // compression straps
      // Shoulder straps: over the shoulder and down the chest
      P.add('gear', roundedBox(0.055, 0.016, 0.2, 0.006), mat4(s * 0.1, 0.025, -0.02, 0.15, 0, s * 0.05), C.packStrap);
      P.add('gear', roundedBox(0.05, 0.3, 0.016, 0.006), mat4(s * 0.1, -0.13, 0.126, -0.1, 0, s * -0.04), C.packStrap);
    }
    P.add('gear', roundedBox(0.2, 0.022, 0.014, 0.005), mat4(0, -0.17, 0.134, -0.1, 0, 0), C.packStrap); // sternum strap
    P.add('gear', roundedBox(0.03, 0.03, 0.02, 0.006), mat4(0, -0.17, 0.142, -0.1, 0, 0), C.metal);
    // Sleeping roll under the pack, water bottle in a side pocket
    P.add('cloth', CYLG(14), mat4(0, -0.47, bz + 0.01, 0, 0, Math.PI / 2, 0.075, 0.38, 0.075), C.roll);
    for (const s of [-0.12, 0.12]) P.add('gear', CYLG(14, 1, 1, true), mat4(s, -0.47, bz + 0.01, 0, 0, Math.PI / 2, 0.078, 0.02, 0.078), C.packStrap);
    P.add('gear', CYLG(12), mat4(0.18, -0.16, bz + 0.02, 0, 0, 0, 0.032, 0.17, 0.032), C.bottle);
    P.add('gear', CYLG(10), mat4(0.18, -0.065, bz + 0.02, 0, 0, 0, 0.02, 0.03, 0.02), C.sole);
    P.attach(chest, mats);
    const N = new Part();
    N.add('skin', limbGeo(0.1, [[0, 0.052], [1, 0.058]], 12), mat4(0, 0.07, 0.008), C.skin);
    N.attach(neck, mats);
  }

  // -------------------------------------------------------------- head: face, beard, beanie
  {
    const H = new Part();
    const r = 0.105, hy = 0.072;
    H.add('skin', headGeo(r), mat4(0, hy, 0), C.skin);
    // Beard and moustache: a slightly larger shell over the lower face
    H.add('skin', headGeo(r * 1.018, { band: { phi0: Math.PI * 0.12, phiLen: Math.PI * 0.76, th0: Math.PI * 0.56, thLen: Math.PI * 0.34 }, seg: 18 }), mat4(0, hy, 0.001), C.stubble);
    H.add('skin', headGeo(r * 1.03, { band: { phi0: Math.PI * 0.3, phiLen: Math.PI * 0.4, th0: Math.PI * 0.68, thLen: Math.PI * 0.22 }, seg: 16 }), mat4(0, hy, 0.001), C.beard);
    H.add('skin', roundedBox(0.044, 0.008, 0.014, 0.004), mat4(0, hy - 0.036, 0.088, 0.15, 0, 0), C.beard);
    // Nose, lips, ears
    H.add('skin', roundedBox(0.018, 0.042, 0.03, 0.008), mat4(0, hy - 0.004, 0.092, -0.32, 0, 0), C.skin);
    H.add('skin', SPH(12, 8), mat4(0, hy - 0.022, 0.104, 0, 0, 0, 0.014, 0.012, 0.013), C.skin);
    for (const s of [-1, 1]) H.add('skin', SPH(8, 6), mat4(s * 0.011, hy - 0.026, 0.098, 0, 0, 0, 0.008, 0.007, 0.008), C.skinShade);
    H.add('skin', roundedBox(0.03, 0.007, 0.01, 0.0034), mat4(0, hy - 0.047, 0.087), C.lips);
    for (const s of [-1, 1]) {
      H.add('skin', SPH(10, 8), mat4(s * 0.094, hy + 0.0, -0.004, 0, s * 0.3, 0, 0.012, 0.028, 0.02), C.skinShade);
      // Eyes: white, iris, brow
      H.add('skin', SPH(10, 8), mat4(s * 0.033, hy + 0.008, 0.082, 0, 0, 0, 0.0115, 0.0068, 0.007), C.eyeWhite);
      H.add('skin', roundedBox(0.026, 0.006, 0.01, 0.003), mat4(s * 0.033, hy + 0.0145, 0.085, 0.2, 0, 0), C.lid);
      H.add('skin', SPH(8, 6), mat4(s * 0.033, hy + 0.0075, 0.0875, 0, 0, 0, 0.0062, 0.0062, 0.003), C.iris);
      H.add('skin', roundedBox(0.032, 0.0065, 0.01, 0.003), mat4(s * 0.034, hy + 0.025, 0.088, 0.1, 0, s * -0.1), C.brow);
    }
    // Short hair at the back and sides below the beanie
    H.add('skin', headGeo(r * 1.025, { band: { phi0: Math.PI * 0.85, phiLen: Math.PI * 1.3, th0: Math.PI * 0.36, thLen: Math.PI * 0.2 }, seg: 16 }), mat4(0, hy, 0), C.beard);
    H.attach(head, mats);
    const B = new Part();
    B.add('cloth', new THREE.SphereGeometry(0.111, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), mat4(0, hy + 0.06, -0.006, -0.14, 0, 0, 0.8, 0.95, 0.89), C.beanie);
    B.add('cloth', CYLG(18, 1, 1.03, false), mat4(0, hy + 0.062, -0.006, -0.14, 0, 0, 0.09, 0.042, 0.1), C.beanieRib);
    B.attach(head, mats);
  }

  // -------------------------------------------------------------- arms
  const arms = [];
  for (const side of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(side * 0.205, -0.035, 0); chest.add(sh);
    const elbow = new THREE.Group(); elbow.position.y = -0.31; sh.add(elbow);
    const U = new Part();
    U.add('cloth', SPH(14, 10), mat4(side * -0.006, -0.03, 0, 0, 0, 0, 0.059, 0.062, 0.058), C.jacket); // deltoid
    U.add('cloth', limbGeo(0.31, [[0, 0.05], [0.2, 0.056], [0.7, 0.051], [1, 0.046]], 12), mat4(0, 0, 0), C.jacket);
    U.add('cloth', roundedBox(0.06, 0.09, 0.02, 0.008), mat4(side * 0.055, -0.1, 0, 0, side * Math.PI / 2, 0), C.jacketDark); // sleeve pocket
    U.attach(sh, mats);
    const F = new Part();
    F.add('cloth', SPH(12, 8), mat4(0, 0, 0, 0, 0, 0, 0.048, 0.048, 0.048), C.jacket);
    F.add('cloth', limbGeo(0.265, [[0, 0.046], [0.3, 0.048], [1, 0.042]], 12), mat4(0, 0, 0), C.jacket);
    F.add('cloth', limbGeo(0.035, [[0, 0.047], [1, 0.047]], 12), mat4(0, -0.245, 0), C.jacketDark); // cuff
    // Fingerless glove: palm, knuckles, fingers, thumb. The palm faces the body (+-X).
    F.add('gear', roundedBox(0.034, 0.085, 0.08, 0.014), mat4(0, -0.322, 0.004), C.glove);
    F.add('skin', roundedBox(0.03, 0.065, 0.074, 0.012), mat4(side * 0.003, -0.39, 0.006, 0, 0, side * 0.12), C.skin);
    F.add('skin', limbGeo(0.055, [[0, 0.012], [1, 0.01]], 8), mat4(side * -0.012, -0.305, 0.04, 0.9, 0, side * 0.4), C.skin);
    F.add('gear', CYLG(10), mat4(0, -0.283, 0, 0, 0, 0, 0.044, 0.02, 0.044), C.glove);
    F.attach(elbow, mats);
    arms.push({ sh, elbow, side, hand: elbow });
  }

  // -------------------------------------------------------------- legs
  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(side * 0.1, -0.06, 0); hips.add(hip);
    const knee = new THREE.Group(); knee.position.y = -0.44; hip.add(knee);
    const ankle = new THREE.Group(); ankle.position.y = -0.42; knee.add(ankle);
    const T = new Part();
    T.add('cloth', SPH(14, 10), mat4(0, -0.01, 0, 0, 0, 0, 0.094, 0.08, 0.094), C.pants);
    T.add('cloth', limbGeo(0.44, [[0, 0.094], [0.2, 0.092], [0.6, 0.081], [1, 0.067]], 14), mat4(0, 0, 0), C.pants);
    T.add('cloth', roundedBox(0.03, 0.13, 0.11, 0.012), mat4(side * 0.086, -0.23, 0.005, 0, 0, side * 0.04), C.pantsDark); // cargo pocket
    T.add('cloth', roundedBox(0.034, 0.03, 0.116, 0.01), mat4(side * 0.088, -0.16, 0.005, 0, 0, side * 0.04), C.pantsDark);
    T.attach(hip, mats);
    const K = new Part();
    K.add('cloth', SPH(12, 8), mat4(0, 0, 0, 0, 0, 0, 0.068, 0.068, 0.068), C.pants);
    K.add('cloth', limbGeo(0.42, [[0, 0.067], [0.25, 0.07], [0.6, 0.063], [0.86, 0.06], [1, 0.06]], 14), mat4(0, 0, 0), C.pants);
    K.add('gear', roundedBox(0.09, 0.11, 0.03, 0.014), mat4(0, -0.02, 0.062, 0.12, 0, 0), C.pad); // knee pad
    K.attach(knee, mats);
    const A = new Part();
    // Boot: shaft, upper, toe cap, heel, sole, laces
    A.add('gear', limbGeo(0.15, [[0, 0.068], [1, 0.06]], 14), mat4(0, 0.12, -0.005), C.boot);
    A.add('gear', roundedBox(0.1, 0.075, 0.24, 0.035), mat4(0, -0.016, 0.045), C.boot);
    A.add('gear', roundedBox(0.098, 0.05, 0.08, 0.024), mat4(0, -0.03, 0.135), C.leather);
    A.add('gear', roundedBox(0.108, 0.026, 0.275, 0.01), mat4(0, -0.047, 0.045), C.sole);
    A.add('gear', roundedBox(0.09, 0.018, 0.07, 0.006), mat4(0, -0.05, -0.05), C.sole); // heel block
    for (const [ly, lz] of [[0.1, 0.062], [0.07, 0.064], [0.04, 0.068], [0.015, 0.082]]) A.add('gear', roundedBox(0.05, 0.008, 0.012, 0.003), mat4(0, ly, lz), C.lace);
    A.attach(ankle, mats);
    legs.push({ hip, knee, ankle, side });
  }

  // Flashlight held in the right hand when on
  const torch = new THREE.Group();
  const tb = new GeoBuilder();
  tb.add(CYLG(12, 1, 0.82), mat4(0, 0, 0, Math.PI / 2, 0, 0, 0.022, 0.2, 0.022), C.sole);
  tb.add(CYLG(12), mat4(0, 0, 0.105, Math.PI / 2, 0, 0, 0.028, 0.03, 0.028), C.metal);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.024, 12), new THREE.MeshBasicMaterial({ color: 0xfff2d0 }));
  lens.position.z = 0.121;
  const torchBody = new THREE.Mesh(tb.build(), mats.gear);
  torchBody.castShadow = true;
  torch.add(torchBody, lens);
  torch.position.set(0, -0.35, 0.06);
  arms[0].elbow.add(torch);

  root.traverse((o) => { if (o.isMesh) o.frustumCulled = true; });
  return { root, hips, spine, chest, neck, head, arms, legs, torch, materials: mats };
}
