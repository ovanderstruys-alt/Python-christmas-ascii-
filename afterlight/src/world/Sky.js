// Procedural sky dome: atmospheric gradient, sun with Mie halo, moon, twinkling stars,
// two-layer animated clouds and lightning. A small copy of the dome is rendered into a
// PMREM environment map periodically so PBR materials reflect the current sky.
import * as THREE from 'three';

const VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  p.z = p.w * 0.99999;
  gl_Position = p;
}
`;

const FRAG = /* glsl */`
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform vec3 uCloudLit;
uniform vec3 uCloudDark;
uniform float uCloud;
uniform float uHaze;
uniform float uStars;
uniform float uNight;
uniform float uFlash;
uniform float uTime;
uniform vec2 uCloudOffset;
uniform float uEnv;
varying vec3 vDir;

float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float h31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float hp = max(h, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(hp, 0.42));

  // Sun halo + disc
  float sd = dot(d, uSunDir);
  float clear = 1.0 - uCloud * 0.85;
  col += uSunColor * (pow(max(sd, 0.0), 6.0) * 0.22 + pow(max(sd, 0.0), 48.0) * 0.55) * clear;
  float disc = smoothstep(0.99935, 0.99968, sd);
  col += uSunColor * disc * (uEnv > 0.5 ? 2.0 : 14.0) * (1.0 - uCloud * 0.97);

  // Moon
  float md = dot(d, uMoonDir);
  float moon = smoothstep(0.99950, 0.99968, md);
  col += vec3(0.75, 0.82, 0.95) * moon * 1.2 * uNight * (1.0 - uCloud * 0.9);
  col += vec3(0.08, 0.1, 0.16) * pow(max(md, 0.0), 24.0) * uNight * (1.0 - uCloud * 0.6);

  // Stars
  if (uStars > 0.01 && h > 0.0 && uEnv < 0.5) {
    vec3 sp = d * 260.0;
    vec3 cell = floor(sp);
    float r = h31(cell);
    float tw = 0.65 + 0.35 * sin(uTime * (2.0 + r * 4.0) + r * 80.0);
    float star = step(0.9972, r) * smoothstep(0.42, 0.0, length(fract(sp) - 0.5)) * tw;
    col += vec3(0.9, 0.93, 1.0) * star * uStars * smoothstep(0.02, 0.2, h) * (1.0 - uCloud);
    // faint milky band
    float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.2, 0.93))) * 3.2, 2.0));
    col += vec3(0.04, 0.045, 0.06) * band * fbm(d.xz * 9.0) * uStars * (1.0 - uCloud);
  }

  // Clouds projected onto a dome-shaped layer
  float cloudMask = 0.0;
  if (h > -0.02) {
    vec2 uv = d.xz / (hp + 0.11) * 0.75 + uCloudOffset;
    float n = fbm(uv);
    float n2 = fbm(uv * 2.3 + 4.0) * 0.5;
    float base = n * 0.85 + n2 * 0.3;
    float thr = mix(0.7, 0.16, uCloud);
    float c = smoothstep(thr, thr + 0.32, base);
    float fade = smoothstep(-0.02, 0.16, h);
    cloudMask = c * fade;
    float ns = fbm(uv + uSunDir.xz * 0.06);
    float lit = clamp(0.5 + (n - ns) * 4.0 + (1.0 - c) * 0.35, 0.0, 1.0);
    vec3 cc = mix(uCloudDark, uCloudLit, lit);
    cc += uSunColor * pow(max(sd, 0.0), 5.0) * 0.6 * (1.0 - c * 0.6) * (1.0 - uNight);
    col = mix(col, cc, cloudMask * 0.96);
  }
  // Overcast blanket
  float blanket = uCloud * uCloud * smoothstep(-0.05, 0.35, h);
  col = mix(col, uCloudDark * 1.15 + uHorizon * 0.15, blanket * 0.6);

  // Horizon haze and ground below the horizon merge into fog colour
  float haze = exp(-hp * mix(7.0, 1.6, uHaze));
  col = mix(col, uFogColor, clamp(haze * (0.5 + uHaze * 0.5), 0.0, 1.0));
  col = mix(col, mix(uGround, uFogColor, 0.75), smoothstep(0.0, -0.08, h));

  // Lightning illuminates the cloud deck
  col += vec3(0.7, 0.75, 0.95) * uFlash * (0.35 + cloudMask * 0.9 + blanket * 0.6) * smoothstep(-0.1, 0.3, h);

  gl_FragColor = vec4(max(col, 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class Sky {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    const shared = {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
      uZenith: { value: new THREE.Color(0.1, 0.25, 0.6) },
      uHorizon: { value: new THREE.Color(0.6, 0.7, 0.8) },
      uGround: { value: new THREE.Color(0.2, 0.2, 0.2) },
      uSunColor: { value: new THREE.Color(1, 0.9, 0.8) },
      uFogColor: { value: new THREE.Color(0.6, 0.65, 0.7) },
      uCloudLit: { value: new THREE.Color(0.9, 0.9, 0.9) },
      uCloudDark: { value: new THREE.Color(0.4, 0.42, 0.45) },
      uCloud: { value: 0.3 },
      uHaze: { value: 0 },
      uStars: { value: 0 },
      uNight: { value: 0 },
      uFlash: { value: 0 },
      uTime: { value: 0 },
      uCloudOffset: { value: new THREE.Vector2() }
    };
    this.uniforms = shared;
    const mk = (env) => new THREE.ShaderMaterial({
      uniforms: { ...shared, uEnv: { value: env ? 1 : 0 } },
      vertexShader: VERT, fragmentShader: FRAG,
      side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false
    });
    this.material = mk(false);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), this.material);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1000;
    this.dome.name = 'sky';
    scene.add(this.dome);

    // Environment capture scene
    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(new THREE.SphereGeometry(40, 24, 12), mk(true));
    this.envScene.add(this.envDome);
    // Dark ground disc so reflections from below are not sky-bright
    const groundMat = new THREE.MeshBasicMaterial({ color: 0x0, side: THREE.DoubleSide });
    this.envGroundMat = groundMat;
    const g = new THREE.Mesh(new THREE.CircleGeometry(39, 24).rotateX(-Math.PI / 2), groundMat);
    g.position.y = -2;
    this.envScene.add(g);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.envTimer = 0;
    this.envDirty = true;
    this.cloudOffset = new THREE.Vector2();
  }

  setRadius(r) { this.dome.scale.setScalar(r); }

  update(dt, camera, env) {
    this.dome.position.copy(camera.position);
    const u = this.uniforms;
    u.uTime.value += dt;
    this.cloudOffset.x += env.windDir.x * env.wind * dt * 0.006 + dt * 0.0012;
    this.cloudOffset.y += env.windDir.y * env.wind * dt * 0.006;
    u.uCloudOffset.value.copy(this.cloudOffset);
    u.uSunDir.value.copy(env.sunDir);
    u.uMoonDir.value.copy(env.moonDir);
    u.uZenith.value.copy(env.zenith);
    u.uHorizon.value.copy(env.horizon);
    u.uGround.value.copy(env.groundColor);
    u.uSunColor.value.copy(env.sunSkyColor);
    u.uFogColor.value.copy(env.fogColor);
    u.uCloudLit.value.copy(env.cloudLit);
    u.uCloudDark.value.copy(env.cloudDark);
    u.uCloud.value = env.cloud;
    u.uHaze.value = env.haze;
    u.uStars.value = env.stars;
    u.uNight.value = env.night;
    u.uFlash.value = env.flash;
    this.envGroundMat.color.copy(env.groundColor).multiplyScalar(0.5);
  }

  /** Re-render the environment map (call at an interval; cost is one small cube render + blur). */
  updateEnvironment(force = false, interval = 10, dt = 0) {
    this.envTimer -= dt;
    if (!force && this.envTimer > 0) return false;
    this.envTimer = interval;
    const old = this.envRT;
    this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 100, { size: 128 });
    this.scene.environment = this.envRT.texture;
    if (old) old.dispose();
    return true;
  }

  dispose() {
    this.envRT?.dispose();
    this.pmrem.dispose();
  }
}
