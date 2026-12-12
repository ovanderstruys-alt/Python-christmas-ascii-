// Renders inventory icons from the same 3D item models that appear in the world, using the game's
// WebGL renderer into a small offscreen target. Results are cached as data URLs.
import * as THREE from 'three';
import { makeItemMesh } from '../world/ItemModels.js';
import { ITEMS } from '../gameplay/Items.js';

const SIZE = 128;

export class ItemThumbs {
  constructor(game) {
    this.game = game;
    this.cache = new Map();
  }

  _setup() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(26, 1, 0.01, 20);
    const key = new THREE.DirectionalLight(0xfff2dc, 3.2);
    key.position.set(1.5, 2.5, 2);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 1.6);
    rim.position.set(-2, 1, -1.5);
    this.scene.add(key, rim, new THREE.HemisphereLight(0xdfe6ee, 0x3a3226, 1.4));
    this.rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { samples: 4 });
    this.rt.texture.colorSpace = THREE.SRGBColorSpace;
    this.pixels = new Uint8Array(SIZE * SIZE * 4);
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = SIZE;
    this.box = new THREE.Box3();
    this.sphere = new THREE.Sphere();
  }

  get(id) {
    if (!ITEMS[id]) return '';
    if (!this.cache.has(id)) {
      try { this.cache.set(id, this._render(id)); } catch (e) { console.warn('thumb failed', id, e); this.cache.set(id, ''); }
    }
    return this.cache.get(id);
  }

  _render(id) {
    if (!this.scene) this._setup();
    const r = this.game.renderer;
    const mesh = makeItemMesh(id, this.game.world.materials);
    const pivot = new THREE.Group();
    pivot.add(mesh);
    this.scene.add(pivot);
    this.box.setFromObject(mesh);
    this.box.getBoundingSphere(this.sphere);
    mesh.position.sub(this.sphere.center);
    pivot.rotation.set(0.35, -0.7, 0.06);
    const dist = this.sphere.radius / Math.sin(THREE.MathUtils.degToRad(13)) * 1.02;
    this.camera.position.set(0, 0, dist);
    this.camera.lookAt(0, 0, 0);
    this.camera.near = dist * 0.3; this.camera.far = dist * 3;
    this.camera.updateProjectionMatrix();

    const prevTarget = r.getRenderTarget();
    const prevClear = r.getClearColor(new THREE.Color()), prevAlpha = r.getClearAlpha();
    const prevShadow = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, this.camera);
    r.readRenderTargetPixels(this.rt, 0, 0, SIZE, SIZE, this.pixels);
    r.setRenderTarget(prevTarget);
    r.setClearColor(prevClear, prevAlpha);
    r.shadowMap.autoUpdate = prevShadow;
    this.scene.remove(pivot);

    // Flip rows and un-premultiply edges
    const ctx = this.canvas.getContext('2d');
    const img = ctx.createImageData(SIZE, SIZE);
    const P = this.pixels, D = img.data, row = SIZE * 4;
    for (let y = 0; y < SIZE; y++) {
      const src = (SIZE - 1 - y) * row, dst = y * row;
      for (let i = 0; i < row; i += 4) {
        const a = P[src + i + 3];
        D[dst + i] = P[src + i]; D[dst + i + 1] = P[src + i + 1]; D[dst + i + 2] = P[src + i + 2]; D[dst + i + 3] = a;
      }
    }
    ctx.putImageData(img, 0, 0);
    return this.canvas.toDataURL('image/png');
  }
}
