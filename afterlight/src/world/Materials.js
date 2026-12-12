// PBR material library with shared shader patches:
//  - directional "sun scattering" fog plus a low ground mist (atmosphere)
//  - rain wetness: darker albedo + glossy roughness on wettable surfaces
//  - world-space macro variation to hide texture tiling on large ground surfaces
//  - GPU wind sway for trees, grass and ivy
import * as THREE from 'three';

export const WorldUniforms = {
  uTime: { value: 0 },
  uWetness: { value: 0 },
  uWind: { value: 0.3 },
  uWindDir: { value: new THREE.Vector2(0.8, 0.6) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uFogSunColor: { value: new THREE.Color(1, 0.9, 0.7) },
  uGroundMist: { value: 0.0 },
  uInterior: { value: 0.0 }
};

const VERT_PARS = /* glsl */`
uniform float uTime;
uniform float uWind;
uniform vec2 uWindDir;
varying vec3 vAfWorld;
`;

const FRAG_PARS = /* glsl */`
uniform float uTime;
uniform float uWetness;
uniform vec3 uSunDir;
uniform vec3 uFogSunColor;
uniform float uGroundMist;
varying vec3 vAfWorld;
float afHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float afNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(afHash(i), afHash(i + vec2(1.0, 0.0)), u.x), mix(afHash(i + vec2(0.0, 1.0)), afHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

const WIND_TREE = /* glsl */`
  {
    #ifdef USE_INSTANCING
      vec3 afIp = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
    #else
      vec3 afIp = vec3(modelMatrix[3][0], modelMatrix[3][1], modelMatrix[3][2]);
    #endif
    float afH = max(position.y, 0.0);
    float afPh = uTime * 1.1 + dot(afIp.xz, vec2(0.13, 0.09));
    float afSway = (sin(afPh) * 0.65 + sin(afPh * 2.37 + 1.3) * 0.25 + 0.35) * uWind;
    transformed.xz += uWindDir * afSway * afH * afH * 0.0045;
    float afLeaf = step(2.2, afH) * uWind;
    transformed += normal * sin(uTime * 7.0 + position.x * 3.1 + position.z * 2.3 + afIp.x) * 0.035 * afLeaf;
  }
`;

const WIND_GRASS = /* glsl */`
  {
    #ifdef USE_INSTANCING
      vec3 afIp = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
    #else
      vec3 afIp = vec3(modelMatrix[3][0], modelMatrix[3][1], modelMatrix[3][2]);
    #endif
    float afH = max(position.y, 0.0);
    float afPh = uTime * 2.2 + dot(afIp.xz, vec2(0.35, 0.27));
    float afSway = (sin(afPh) * 0.6 + sin(afPh * 2.7 + 0.5) * 0.3 + 0.4) * (0.25 + uWind);
    transformed.xz += uWindDir * afSway * afH * afH * 0.9;
  }
`;

const WIND_IVY = /* glsl */`
  transformed += normal * sin(uTime * 3.0 + position.y * 2.0 + position.x) * 0.03 * uWind;
`;

const WORLDPOS = /* glsl */`
  {
    vec4 afWp = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      afWp = instanceMatrix * afWp;
    #endif
    vAfWorld = (modelMatrix * afWp).xyz;
  }
`;

const FOG = /* glsl */`
#ifdef USE_FOG
  {
    float afD = vFogDepth;
    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * afD * afD);
    // Low ground mist: denser near the ground, fades with height.
    float afMist = uGroundMist * exp(-max(vAfWorld.y, 0.0) * 0.12) * (1.0 - exp(-afD * 0.012));
    fogFactor = clamp(fogFactor + afMist, 0.0, 1.0);
    vec3 afView = normalize(vAfWorld - cameraPosition);
    float afSun = pow(max(dot(afView, uSunDir), 0.0), 6.0);
    vec3 afFogCol = mix(fogColor, uFogSunColor, afSun * 0.85);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, afFogCol, fogFactor);
  }
#endif
`;

/**
 * Patch a built-in material.
 * opts: { wet: 0..1, macro: bool, wind: 'tree'|'grass'|'ivy'|null, interiorDim: bool }
 */
export function patchMaterial(mat, opts = {}) {
  const wet = opts.wet ?? 0;
  const key = `af:${wet}:${opts.macro ? 1 : 0}:${opts.wind || ''}:${opts.puddle ? 1 : 0}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, WorldUniforms);
    let vs = shader.vertexShader;
    vs = vs.replace('#include <common>', '#include <common>\n' + VERT_PARS);
    let windCode = '';
    if (opts.wind === 'tree') windCode = WIND_TREE;
    else if (opts.wind === 'grass') windCode = WIND_GRASS;
    else if (opts.wind === 'ivy') windCode = WIND_IVY;
    vs = vs.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + windCode);
    vs = vs.replace('#include <fog_vertex>', '#include <fog_vertex>\n' + WORLDPOS);
    shader.vertexShader = vs;

    let fs = shader.fragmentShader;
    fs = fs.replace('#include <common>', '#include <common>\n' + FRAG_PARS);
    if (opts.macro) {
      fs = fs.replace('#include <map_fragment>', `#include <map_fragment>
        {
          float afM = afNoise(vAfWorld.xz * 0.045) * 0.6 + afNoise(vAfWorld.xz * 0.17) * 0.4;
          diffuseColor.rgb *= 0.78 + afM * 0.42;
        }`);
    }
    if (wet > 0) {
      fs = fs.replace('#include <map_fragment>', `#include <map_fragment>
        float afWet = uWetness * ${wet.toFixed(2)};
        ${opts.macro ? 'afWet *= smoothstep(0.25, 0.6, afNoise(vAfWorld.xz * 0.11) + uWetness * 0.35);' : ''}
        diffuseColor.rgb *= mix(1.0, 0.58, afWet);`);
      if (fs.includes('#include <roughnessmap_fragment>')) {
        fs = fs.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.08, afWet * 0.92);`);
      }
    }
    if (opts.puddle) {
      fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // Rain ripples: animated rings perturbing the normal.
          vec2 afP = vAfWorld.xz * 2.2;
          vec2 afCell = floor(afP);
          vec2 afF = fract(afP) - 0.5;
          float afT = fract(uTime * 0.9 + afHash(afCell) * 7.0);
          float afR = length(afF);
          float afRing = sin((afR - afT * 0.5) * 40.0) * smoothstep(0.5, 0.0, afR) * (1.0 - afT);
          normal = normalize(normal + vec3(afF.x, afF.y, 0.0) * afRing * 0.6 * step(0.05, uWetness));
        }`);
    }
    fs = fs.replace('#include <fog_fragment>', FOG);
    shader.fragmentShader = fs;
  };
  return mat;
}

// ---------------------------------------------------------------------------------------------
export class MaterialLibrary {
  constructor(textures) {
    this.t = textures;
    this.m = {};
    this._build();
  }

  get(name) {
    const m = this.m[name];
    if (!m) throw new Error(`Unknown material ${name}`);
    return m;
  }

  _pbr(name, texName, allParams = {}, patch = {}) {
    const t = this.t[texName];
    const { normalScaleValue = 1, ...params } = allParams;
    const mat = new THREE.MeshStandardMaterial({
      map: t?.map || null,
      normalMap: t?.normalMap || null,
      roughnessMap: t?.ormMap || null,
      metalnessMap: t?.ormMap || null,
      roughness: 1,
      metalness: t?.ormMap ? 1 : 0,
      ...params
    });
    if (t?.normalMap) mat.normalScale = new THREE.Vector2(normalScaleValue, normalScaleValue);
    mat.name = name;
    patchMaterial(mat, patch);
    this.m[name] = mat;
    return mat;
  }

  _plain(name, params, patch = {}) {
    const mat = new THREE.MeshStandardMaterial(params);
    mat.name = name;
    patchMaterial(mat, patch);
    this.m[name] = mat;
    return mat;
  }

  _build() {
    const t = this.t;
    // Ground
    this._pbr('asphalt', 'asphalt', { color: 0xb8b8b8, vertexColors: true }, { wet: 1, macro: true });
    this._pbr('sidewalk', 'sidewalk', { vertexColors: true }, { wet: 0.9, macro: true });
    this._pbr('concrete', 'concrete', { vertexColors: true }, { wet: 0.6 });
    this._pbr('grass', 'grass', { vertexColors: true }, { wet: 0.5, macro: true });
    this._pbr('dirt', 'dirt', { vertexColors: true }, { wet: 0.7, macro: true });
    this._pbr('roof', 'roof', { vertexColors: true }, { wet: 0.8 });
    // Facades (vertex colours tint each building and add a little contact darkening at the base)
    for (const f of ['brick', 'glass', 'stone', 'panel', 'plaster', 'metalclad', 'storefront']) {
      this._pbr(f, f, { vertexColors: true, envMapIntensity: f === 'glass' ? 1.3 : 1.0 }, { wet: 0.3 });
    }
    // Interiors
    this._pbr('interiorWall', 'interiorWall', { vertexColors: true, envMapIntensity: 0.35 });
    this._pbr('floorTile', 'floorTile', { vertexColors: true, envMapIntensity: 0.45 });
    this._pbr('wood', 'wood', { vertexColors: true });
    this._pbr('paintedMetal', 'paintedMetal', { vertexColors: true });
    this._pbr('rust', 'rust', { vertexColors: true }, { wet: 0.4 });
    this._pbr('metal', 'paintedMetal', { color: 0x6c7175, vertexColors: true }, { wet: 0.3 });
    // Vegetation
    this._pbr('bark', 'bark', { vertexColors: true }, { wind: 'tree' });
    this._pbr('leaves', 'leaves', { vertexColors: true, roughness: 1, metalness: 0 , normalScaleValue: 0.8}, { wind: 'tree', wet: 0.3 });
    this.m.leaves.metalnessMap = null; this.m.leaves.metalness = 0;
    for (const [name, texName] of [['foliage', 'foliage'], ['needles', 'needles']]) {
      const f = new THREE.MeshStandardMaterial({ map: t[texName].map, alphaTest: 0.5, vertexColors: true, roughness: 0.82, metalness: 0, side: THREE.FrontSide });
      f.name = name;
      patchMaterial(f, { wind: 'tree', wet: 0.3 });
      this.m[name] = f;
    }
    const grass = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    grass.name = 'grassBlades';
    patchMaterial(grass, { wind: 'grass' });
    this.m.grassBlades = grass;
    const ivy = new THREE.MeshStandardMaterial({ map: t.ivy.map, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
    ivy.name = 'ivy';
    patchMaterial(ivy, { wind: 'ivy', wet: 0.3 });
    this.m.ivy = ivy;

    // Water & puddles
    const water = new THREE.MeshStandardMaterial({ color: 0x1d2a2a, roughness: 0.04, metalness: 0.1, normalMap: t.water.normalMap, envMapIntensity: 1.4 });
    water.normalScale.set(0.35, 0.35);
    water.name = 'water';
    patchMaterial(water, {});
    this.m.water = water;
    const puddle = new THREE.MeshStandardMaterial({ color: 0x2b2a26, roughness: 0.02, metalness: 0.15, alphaMap: t.pool.map, transparent: true, depthWrite: false, envMapIntensity: 1.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    puddle.name = 'puddle';
    patchMaterial(puddle, { puddle: true });
    this.m.puddle = puddle;

    // Generic props
    this._plain('rubber', { vertexColors: true, color: 0x1b1b1b, roughness: 0.92, metalness: 0 }, { wet: 0.4 });
    this._plain('chrome', { vertexColors: true, color: 0xc8ccd0, roughness: 0.22, metalness: 1 });
    this._plain('darkMetal', { color: 0x2c2f31, roughness: 0.55, metalness: 0.7, vertexColors: true }, { wet: 0.3 });
    this._plain('plastic', { color: 0xffffff, roughness: 0.6, metalness: 0, vertexColors: true });
    this._plain('fabric', { color: 0xffffff, roughness: 0.95, metalness: 0, vertexColors: true });
    this._plain('skin', { color: 0xc68e6e, roughness: 0.65, metalness: 0 });
    this._plain('sandbag', { vertexColors: true, color: 0x8a7d5c, roughness: 1, metalness: 0, map: t.concrete.map, normalMap: t.concrete.normalMap }, { wet: 0.5 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x8aa2ae, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.28, depthWrite: false, envMapIntensity: 1.6 });
    glass.name = 'windowGlass';
    patchMaterial(glass, {});
    this.m.windowGlass = glass;

    // Car
    this._plain('carPaint', { color: 0x3f6d72, roughness: 0.42, metalness: 0.35, map: t.rust.map, roughnessMap: t.rust.ormMap, normalMap: t.rust.normalMap, envMapIntensity: 1.2 }, { wet: 0.4 });
    this.m.carPaint.normalScale.set(0.4, 0.4);
    const carGlass = new THREE.MeshStandardMaterial({ color: 0x0b1014, roughness: 0.05, metalness: 0.35, transparent: true, opacity: 0.84, envMapIntensity: 1.6 }); // outward-facing only: invisible from the cockpit
    carGlass.name = 'carGlass';
    patchMaterial(carGlass, {});
    this.m.carGlass = carGlass;
    this._plain('carInterior', { color: 0x2a2826, roughness: 0.85, metalness: 0.05, vertexColors: true });

    // Emissive light materials (bloom picks these up on high quality)
    const emissive = (name, color, intensity = 1) => {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), toneMapped: true });
      mat.name = name;
      patchMaterial(mat, {});
      this.m[name] = mat;
    };
    emissive('lampOff', 0x3a3a35);
    emissive('lampWarm', 0xffd9a0, 3.0);
    emissive('lampCold', 0xdff2ff, 2.5);
    emissive('lampRed', 0xff2a1a, 3.0);
    emissive('lampAmber', 0xffa21a, 3.0);
    emissive('windowLit', 0xffb46a, 1.6);

    const pool = new THREE.MeshBasicMaterial({ map: t.pool.map, color: 0xffc98a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    pool.name = 'lightPool';
    this.m.lightPool = pool;

    const paint = new THREE.MeshStandardMaterial({ map: t.paint.map, vertexColors: true, transparent: true, roughness: 0.7, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    paint.name = 'roadPaint';
    patchMaterial(paint, { wet: 0.8 });
    this.m.roadPaint = paint;

    const signs = new THREE.MeshStandardMaterial({ map: t.signs.map, roughness: 0.6, metalness: 0.3 });
    signs.name = 'streetSigns';
    patchMaterial(signs, {});
    this.m.streetSigns = signs;

    const note = new THREE.MeshStandardMaterial({ map: t.note.map, roughness: 0.9, side: THREE.DoubleSide });
    note.name = 'note';
    patchMaterial(note, {});
    this.m.note = note;
  }

  /** Variant of a material without vertex colours, for plain three.js geometries. */
  solid(name, color = null) {
    const key = `${name}#solid${color ?? ''}`;
    if (!this.m[key]) {
      const base = this.get(name);
      const m = base.clone();
      m.vertexColors = false;
      if (color !== null) m.color = new THREE.Color(color);
      m.onBeforeCompile = base.onBeforeCompile;
      m.customProgramCacheKey = base.customProgramCacheKey;
      this.m[key] = m;
    }
    return this.m[key];
  }

  /** Clone of a material with changed parameters, keeping the shared shader patch. */
  variant(name, suffix, params) {
    const key = `${name}#${suffix}`;
    if (!this.m[key]) {
      const base = this.get(name);
      const m = base.clone();
      Object.assign(m, params);
      m.onBeforeCompile = base.onBeforeCompile;
      m.customProgramCacheKey = base.customProgramCacheKey;
      m.name = key;
      this.m[key] = m;
    }
    return this.m[key];
  }

  makeSignMaterial(texture) {
    const m = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.7, metalness: 0.1, emissive: 0x000000 });
    patchMaterial(m, {});
    return m;
  }
}
