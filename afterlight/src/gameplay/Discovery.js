// Map discovery: a fog-of-war grid revealed around the player, visited locations (entering their
// radius) and locations revealed by notes or the radio (shown on the map before being visited).
const MIN = -720, MAX = 720, CELL = 12;
export const FOG_N = Math.ceil((MAX - MIN) / CELL);

export class Discovery {
  constructor(game) {
    this.game = game;
    this.fog = new Uint8Array(FOG_N * FOG_N);
    this.visited = new Set();
    this.revealed = new Set();
    this.version = 0;
    this.timer = 0;
  }

  reset() { this.fog.fill(0); this.visited.clear(); this.revealed.clear(); this.version++; }

  static cellOf(x, z) { return [Math.floor((x - MIN) / CELL), Math.floor((z - MIN) / CELL)]; }

  explored(x, z) {
    const [i, j] = Discovery.cellOf(x, z);
    if (i < 0 || j < 0 || i >= FOG_N || j >= FOG_N) return false;
    return this.fog[j * FOG_N + i] === 1;
  }

  reveal(ids, silent = false) {
    const names = [];
    for (const id of ids) {
      if (this.revealed.has(id) || this.visited.has(id)) continue;
      this.revealed.add(id);
      const p = this.game.world.poi(id);
      if (p?.name) names.push(p.name);
    }
    if (names.length && !silent) this.game.bus.emit('toast', { text: `Map updated: ${names.join(', ')}`, kind: 'info' });
    if (names.length) this.version++;
  }

  update(dt, pos, inCar) {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.3;
    const R = inCar ? 48 : 36;
    const [ci, cj] = Discovery.cellOf(pos.x, pos.z);
    const rc = Math.ceil(R / CELL);
    let changed = false;
    for (let i = ci - rc; i <= ci + rc; i++) for (let j = cj - rc; j <= cj + rc; j++) {
      if (i < 0 || j < 0 || i >= FOG_N || j >= FOG_N) continue;
      const dx = (i + 0.5) * CELL + MIN - pos.x, dz = (j + 0.5) * CELL + MIN - pos.z;
      if (dx * dx + dz * dz > R * R) continue;
      const k = j * FOG_N + i;
      if (!this.fog[k]) { this.fog[k] = 1; changed = true; }
    }
    if (changed) this.version++;
    for (const p of this.game.world.city.pois) {
      if (this.visited.has(p.id)) continue;
      const r = p.radius || 30;
      if ((p.x - pos.x) ** 2 + (p.z - pos.z) ** 2 < r * r) {
        this.visited.add(p.id);
        this.revealed.delete(p.id);
        this.version++;
        if (p.id !== 'start') this.game.bus.emit('discover', { poi: p });
      }
    }
  }

  get progress() {
    let n = 0, total = 0;
    for (const p of this.game.world.city.pois) { if (p.id === 'start') continue; total++; if (this.visited.has(p.id)) n++; }
    return { visited: n, total };
  }

  serialize() {
    // Run-length encode the fog grid to keep saves small
    const runs = [];
    let cur = this.fog[0], len = 0;
    for (let k = 0; k < this.fog.length; k++) {
      if (this.fog[k] === cur) len++;
      else { runs.push(len); cur = this.fog[k]; len = 1; }
    }
    runs.push(len);
    return { first: this.fog[0], runs, visited: [...this.visited], revealed: [...this.revealed] };
  }

  restore(s) {
    this.reset();
    if (!s) return;
    let k = 0, v = s.first || 0;
    for (const len of s.runs || []) { this.fog.fill(v, k, k + len); k += len; v = v ? 0 : 1; }
    for (const id of s.visited || []) this.visited.add(id);
    for (const id of s.revealed || []) this.revealed.add(id);
    this.version++;
  }
}

export const MAP_BOUNDS = { min: MIN, max: MAX, cell: CELL };
