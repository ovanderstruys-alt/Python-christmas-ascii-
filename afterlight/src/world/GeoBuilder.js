// Accumulates many boxes/quads/merged geometries into one BufferGeometry per material.
// Static city geometry is batched this way per chunk to keep draw calls low on mobile GPUs.
import * as THREE from 'three';

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _m3 = new THREE.Matrix3();

export class GeoBuilder {
  constructor() {
    this.p = []; this.n = []; this.u = []; this.c = []; this.i = [];
    this.v = 0;
  }

  get empty() { return this.v === 0; }

  vertex(x, y, z, nx, ny, nz, u, v, r = 1, g = 1, b = 1) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v); this.c.push(r, g, b);
    return this.v++;
  }

  /** Quad from 4 corners [x,y,z] in CCW order seen from the front. */
  quad(a, b, c, d, n, uv = [[0, 0], [1, 0], [1, 1], [0, 1]], col = null) {
    const base = this.v;
    const cols = col && Array.isArray(col[0]) ? col : [col || [1, 1, 1], col || [1, 1, 1], col || [1, 1, 1], col || [1, 1, 1]];
    const pts = [a, b, c, d];
    for (let k = 0; k < 4; k++) this.vertex(pts[k][0], pts[k][1], pts[k][2], n[0], n[1], n[2], uv[k][0], uv[k][1], cols[k][0], cols[k][1], cols[k][2]);
    this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /**
   * Vertical wall from (x0,z0) to (x1,z1), facing the side to the right of the direction (x0,z0)->(x1,z1)
   * when looking from above with +Y up... i.e. normal = (dz, 0, -dx) normalized.
   * uv tiled in metres / (tileW, tileH). Adds a darker band near the base for fake ambient occlusion.
   */
  wall(x0, z0, x1, z1, y0, y1, { tileW = 1, tileH = 1, uOff = 0, vOff = 0, tint = [1, 1, 1], ao = 0.62, aoHeight = 2.2, flip = false } = {}) {
    let dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4 || y1 - y0 < 1e-4) return;
    let nx = dz / len, nz = -dx / len;
    if (flip) { nx = -nx; nz = -nz; }
    const rows = [y0];
    if (ao < 1 && y1 - y0 > aoHeight * 1.2) rows.push(y0 + aoHeight);
    rows.push(y1);
    const colAt = (y) => {
      const k = ao < 1 ? Math.min(1, ao + (1 - ao) * Math.min(1, (y - y0) / aoHeight)) : 1;
      return [tint[0] * k, tint[1] * k, tint[2] * k];
    };
    const u0 = uOff, u1 = uOff + len / tileW;
    for (let r = 0; r < rows.length - 1; r++) {
      const ya = rows[r], yb = rows[r + 1];
      const va = vOff + ya / tileH, vb = vOff + yb / tileH;
      const ca = colAt(ya), cb = colAt(yb);
      if (!flip) {
        this.quad([x1, ya, z1], [x0, ya, z0], [x0, yb, z0], [x1, yb, z1], [nx, 0, nz], [[u0, va], [u1, va], [u1, vb], [u0, vb]], [ca, ca, cb, cb]);
      } else {
        this.quad([x0, ya, z0], [x1, ya, z1], [x1, yb, z1], [x0, yb, z0], [nx, 0, nz], [[u0, va], [u1, va], [u1, vb], [u0, vb]], [ca, ca, cb, cb]);
      }
    }
  }

  /** Horizontal rectangle (top face, facing +Y unless down=true). */
  flat(x0, z0, x1, z1, y, { uvScale = 1, uOff = 0, vOff = 0, tint = [1, 1, 1], down = false } = {}) {
    const uv = [[x0 / uvScale + uOff, -z1 / uvScale + vOff], [x1 / uvScale + uOff, -z1 / uvScale + vOff], [x1 / uvScale + uOff, -z0 / uvScale + vOff], [x0 / uvScale + uOff, -z0 / uvScale + vOff]];
    if (!down) this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], uv, tint);
    else this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, -1, 0], [uv[3], uv[2], uv[1], uv[0]], tint);
  }

  /**
   * Box centred at (cx, cy, cz) with size (sx, sy, sz), optional Y rotation.
   * UVs are world-scaled (uvScale metres per texture repeat).
   */
  box(cx, cy, cz, sx, sy, sz, { rotY = 0, uvScale = 1, tint = [1, 1, 1], bottom = false, top = true, ao = 1 } = {}) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const cs = Math.cos(rotY), sn = Math.sin(rotY);
    const tr = (x, y, z) => [cx + x * cs + z * sn, cy + y, cz - x * sn + z * cs];
    const rn = (x, y, z) => [x * cs + z * sn, y, -x * sn + z * cs];
    const cBot = [tint[0] * ao, tint[1] * ao, tint[2] * ao];
    const side = (corners, n, w, h) => {
      const uv = [[0, 0], [w / uvScale, 0], [w / uvScale, h / uvScale], [0, h / uvScale]];
      this.quad(tr(...corners[0]), tr(...corners[1]), tr(...corners[2]), tr(...corners[3]), rn(...n), uv, [cBot, cBot, tint, tint]);
    };
    side([[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]], [0, 0, 1], sx, sy); // +Z
    side([[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]], [0, 0, -1], sx, sy); // -Z
    side([[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]], [1, 0, 0], sz, sy); // +X
    side([[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]], [-1, 0, 0], sz, sy); // -X
    if (top) {
      const uv = [[0, 0], [sx / uvScale, 0], [sx / uvScale, sz / uvScale], [0, sz / uvScale]];
      this.quad(tr(-hx, hy, hz), tr(hx, hy, hz), tr(hx, hy, -hz), tr(-hx, hy, -hz), rn(0, 1, 0), uv, tint);
    }
    if (bottom) {
      const uv = [[0, 0], [sx / uvScale, 0], [sx / uvScale, sz / uvScale], [0, sz / uvScale]];
      this.quad(tr(-hx, -hy, -hz), tr(hx, -hy, -hz), tr(hx, -hy, hz), tr(-hx, -hy, hz), rn(0, -1, 0), uv, cBot);
    }
  }

  /** Merge an arbitrary BufferGeometry transformed by a Matrix4, optionally tinted. */
  add(geometry, matrix, tint = [1, 1, 1]) {
    const pos = geometry.attributes.position, nor = geometry.attributes.normal, uv = geometry.attributes.uv, col = geometry.attributes.color;
    _m3.getNormalMatrix(matrix);
    const base = this.v;
    for (let k = 0; k < pos.count; k++) {
      _v.fromBufferAttribute(pos, k).applyMatrix4(matrix);
      if (nor) _n.fromBufferAttribute(nor, k).applyMatrix3(_m3).normalize(); else _n.set(0, 1, 0);
      const r = col ? col.getX(k) * tint[0] : tint[0], g = col ? col.getY(k) * tint[1] : tint[1], b = col ? col.getZ(k) * tint[2] : tint[2];
      this.vertex(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z, uv ? uv.getX(k) : 0, uv ? uv.getY(k) : 0, r, g, b);
    }
    if (geometry.index) {
      const idx = geometry.index.array;
      for (let k = 0; k < idx.length; k++) this.i.push(base + idx[k]);
    } else {
      for (let k = 0; k < pos.count; k++) this.i.push(base + k);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.v > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** A set of GeoBuilders keyed by material name. */
export class BuilderSet {
  constructor() { this.map = new Map(); }
  get(name) {
    let b = this.map.get(name);
    if (!b) { b = new GeoBuilder(); this.map.set(name, b); }
    return b;
  }
  /** Create meshes into `group` using the material library. */
  toMeshes(group, materials, { castShadow = true, receiveShadow = true, noShadow = [] } = {}) {
    const meshes = [];
    for (const [name, b] of this.map) {
      if (b.empty) continue;
      const mesh = new THREE.Mesh(b.build(), materials.get(name));
      mesh.castShadow = castShadow && !noShadow.includes(name);
      mesh.receiveShadow = receiveShadow;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.name = name;
      group.add(mesh);
      meshes.push(mesh);
    }
    return meshes;
  }
}
