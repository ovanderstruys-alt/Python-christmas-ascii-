// Stack based game state manager.
// The simulation only advances while the top state is PLAYING; overlays (pause, inventory, map,
// container, note) are pushed on top and popped when closed.

export const States = Object.freeze({
  LOADING: 'loading',
  MENU: 'menu',
  PLAYING: 'playing',
  PAUSED: 'paused',
  INVENTORY: 'inventory',
  MAP: 'map',
  CONTAINER: 'container',
  NOTE: 'note',
  GAMEOVER: 'gameover',
  ENDING: 'ending'
});

export class StateManager {
  constructor(bus) {
    this.bus = bus;
    this.stack = [States.LOADING];
  }

  get current() { return this.stack[this.stack.length - 1]; }
  get base() { return this.stack[0]; }
  is(state) { return this.current === state; }
  has(state) { return this.stack.includes(state); }
  get simulating() { return this.current === States.PLAYING; }

  set(state) {
    const prev = this.current;
    this.stack = [state];
    this.bus.emit('state:change', { from: prev, to: state });
  }

  push(state) {
    if (this.current === state) return;
    const prev = this.current;
    this.stack.push(state);
    this.bus.emit('state:change', { from: prev, to: state });
  }

  pop() {
    if (this.stack.length <= 1) return this.current;
    const prev = this.stack.pop();
    this.bus.emit('state:change', { from: prev, to: this.current });
    return prev;
  }

  /** Pop overlays until `state` is on top (if present). */
  popTo(state) {
    while (this.stack.length > 1 && this.current !== state) this.pop();
  }
}
