// Minimal game stub for testing gameplay systems without a renderer.
import { EventBus } from '../src/core/EventBus.js';

export function stubGame(extra = {}) {
  const bus = new EventBus();
  const events = [];
  const origEmit = bus.emit.bind(bus);
  bus.emit = (type, payload) => { events.push({ type, payload }); origEmit(type, payload); };
  return { bus, events, settings: { difficultyScale: 1, get: () => null }, ...extra };
}
