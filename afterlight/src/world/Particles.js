// Pooled CPU particle systems rendered as one Points draw call per blend mode.
// Used for exhaust, engine smoke, tyre dust, water spray, rain splashes, collision sparks,
// chimney/fire smoke plumes and drifting dust motes.
import * as THREE from 'three';

const VERT = /* glsl */`
attribute float aSize;
attribute vec4 aColor;
uniform float uScale;
varying vec4 vColor;
#include <fog_pars_vertex>
void main() {
  vColor = aColor;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(-mvPosition.z, 0.1);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;
const FRAG = /* glsl */`
uniform sampler2D uMap;
varying vec4 vColor;
#include <fog_pars_fragment>
void main() {
  float a = texture2D(uMap, gl_PointCoord).a * vColor.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor.rgb, a);
  #include <fog_fragment>
}
`;

export const PARTICLE_TYPES = {
  exhaust: { life: [0.8, 1.6], size: [0.25, 1.1], color: [0.55, 0.55, 0.56], alpha: 0.22, gravity: -0.4, drag: 1.4, additive: false },
  smoke: { life: [1.8, 3.2], size: [0.6, 2.6], color: [0.18, 0.18, 0.19], alpha: 0.45, gravity: -1.2, drag: 0.8, additive: false },
  steam: { life: [1.0, 2.0], size: [0.4, 1.8], color: [0.85, 0.86, 0.88], alpha: 0.3, gravity: -1.0, drag: 1.0, additive: false },
  dust: { life: [0.9, 2.0], size: [0.5, 2.4], color: [0.55, 0.49, 0.4], alpha: 0.32, gravity: -0.15, drag: 1.6, additive: false },
  spray: { life: [0.4, 0.8], size: [0.2, 0.8], color: [0.75, 0.78, 0.8], alpha: 0.35, gravity: 6, drag: 1.0, additive: false },
  splash: { life: [0.18, 0.32], size: [0.08, 0.22], color: [0.8, 0.82, 0.85], alpha: 0.5, gravity: 4, drag: 0.5, additive: false },
  spark: { life: [0.25, 0.6], size: [0.08, 0.02], color: [1.0, 0.65, 0.25], alpha: 1.0, gravity: 9, drag: 0.6, additive: true },
  ember: { life: [1.0, 2.2], size: [0.07, 0.02], color: [1.0, 0.5, 0.15], alpha: 0.9, gravity: -1.2, drag: 0.8, additive: true },
  fire: { life: [0.35, 0.7], size: [0.6, 0.15], color: [1.0, 0.55, 0.18], alpha: 0.7, gravity: -2.5, drag: 1.0, additive: true },
  plume: { life: [9, 14], size: [4, 16], color: [0.16, 0.16, 0.17], alpha: 0.32, gravity: -2.2, drag: 0.15, additive: false },
  mote: { life: [4, 8], size: [0.03, 0.03], color: [1.0, 0.95, 0.8], alpha: 0.5, gravity: 0.0, drag: 0.2, additive: true }
};

class ParticlePool {
  constructor(capacity, texture, additive) {
    this.cap = capacity;
    this.n = 0;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.color = new Float32Array(capacity * 4);
    this.life = new Float32Array(capacity);
    this.max = new Float32Array(capacity);
    this.type = new Array(capacity);
    this.alpha0 = new Float32Array(capacity);
    this.sizeMul = new Float32Array(capacity);
    this.geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.colorAttr = new THREE.BufferAttribute(this.color, 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('aSize', this.sizeAttr);
    this.geo.setAttribute('aColor', this.colorAttr);
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uMap: { value: texture }, uScale: { value: 400 } }]),
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, fog: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    });
    this.mat.uniforms.uMap.value = texture;
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
  }

  spawn(type, def, x, y, z, vx, vy, vz, scale, tint) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    const l = def.life[0] + Math.random() * (def.life[1] - def.life[0]);
    this.life[i] = l; this.max[i] = l;
    this.type[i] = def;
    this.sizeMul[i] = scale * (0.8 + Math.random() * 0.4);
    const c = tint || def.color;
    const v = 0.9 + Math.random() * 0.2;
    this.color[i * 4] = c[0] * v; this.color[i * 4 + 1] = c[1] * v; this.color[i * 4 + 2] = c[2] * v;
    this.alpha0[i] = def.alpha;
    this.color[i * 4 + 3] = 0;
    this.size[i] = def.size[0] * this.sizeMul[i];
  }

  update(dt, lightLevel) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // swap-remove
        const j = --this.n;
        if (i !== j) {
          this.pos.copyWithin(i * 3, j * 3, j * 3 + 3);
          this.vel.copyWithin(i * 3, j * 3, j * 3 + 3);
          this.color.copyWithin(i * 4, j * 4, j * 4 + 4);
          this.life[i] = this.life[j]; this.max[i] = this.max[j]; this.type[i] = this.type[j];
          this.alpha0[i] = this.alpha0[j]; this.sizeMul[i] = this.sizeMul[j]; this.size[i] = this.size[j];
        }
        continue;
      }
      const def = this.type[i];
      const t = 1 - this.life[i] / this.max[i];
      const drag = Math.exp(-def.drag * dt);
      this.vel[i * 3] *= drag; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * drag - def.gravity * dt; this.vel[i * 3 + 2] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = (def.size[0] + (def.size[1] - def.size[0]) * t) * this.sizeMul[i];
      const fadeIn = Math.min(1, t * 8);
      const lit = def.additive ? 1 : lightLevel;
      this.color[i * 4 + 3] = this.alpha0[i] * fadeIn * (1 - t) * (def.additive ? 1 : 0.6 + lit * 0.4);
      i++;
    }
    this.geo.setDrawRange(0, this.n);
    this.posAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    this.posAttr.clearUpdateRanges(); this.posAttr.addUpdateRange(0, this.n * 3);
    this.sizeAttr.clearUpdateRanges(); this.sizeAttr.addUpdateRange(0, this.n);
    this.colorAttr.clearUpdateRanges(); this.colorAttr.addUpdateRange(0, this.n * 4);
  }
}

export class Particles {
  constructor(scene, texture, quality = 1) {
    this.quality = quality;
    this.normal = new ParticlePool(1400, texture, false);
    this.add = new ParticlePool(500, texture, true);
    scene.add(this.normal.points, this.add.points);
    this.lightLevel = 1;
    this.emitters = [];
    this._acc = new Map();
  }

  setScale(heightPx, fovDeg) {
    const s = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
    this.normal.mat.uniforms.uScale.value = s;
    this.add.mat.uniforms.uScale.value = s;
  }

  emit(typeName, x, y, z, vx = 0, vy = 0, vz = 0, scale = 1, tint = null) {
    const def = PARTICLE_TYPES[typeName];
    if (!def) return;
    (def.additive ? this.add : this.normal).spawn(typeName, def, x, y, z, vx, vy, vz, scale, tint);
  }

  /** Rate-based emission: call every frame with particles per second (quality scaled). */
  rate(key, typeName, perSecond, dt, fn) {
    let a = (this._acc.get(key) || 0) + perSecond * this.quality * dt;
    while (a >= 1) { a -= 1; fn((...args) => this.emit(typeName, ...args)); }
    this._acc.set(key, a);
  }

  burst(typeName, count, x, y, z, speed = 3, up = 2, scale = 1, tint = null) {
    const n = Math.max(1, Math.round(count * this.quality));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
      this.emit(typeName, x, y, z, Math.cos(a) * s, up * (0.4 + Math.random()), Math.sin(a) * s, scale, tint);
    }
  }

  update(dt) {
    this.normal.update(dt, this.lightLevel);
    this.add.update(dt, 1);
  }

  clear() { this.normal.n = 0; this.add.n = 0; }
}
