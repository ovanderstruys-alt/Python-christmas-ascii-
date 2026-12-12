// Safe wrapper around localStorage. Some embedded or private browsers throw on access, so every call
// is guarded and we fall back to an in-memory store (the game keeps working, saves just don't persist).

const memory = new Map();
let available = null;

export function storageAvailable() {
  if (available !== null) return available;
  try {
    const k = '__afterlight_probe__';
    window.localStorage.setItem(k, '1');
    window.localStorage.removeItem(k);
    available = true;
  } catch {
    available = false;
  }
  return available;
}

export function readJSON(key, fallback = null) {
  try {
    const raw = storageAvailable() ? window.localStorage.getItem(key) : memory.get(key);
    if (raw == null) return fallback;
    return JSON.parse(raw);
  } catch (e) {
    console.warn('[Storage] read failed', key, e);
    return fallback;
  }
}

export function writeJSON(key, value) {
  const raw = JSON.stringify(value);
  try {
    if (storageAvailable()) window.localStorage.setItem(key, raw);
    else memory.set(key, raw);
    return true;
  } catch (e) {
    console.warn('[Storage] write failed', key, e);
    memory.set(key, raw);
    return false;
  }
}

export function removeKey(key) {
  try { if (storageAvailable()) window.localStorage.removeItem(key); } catch { /* ignore */ }
  memory.delete(key);
}
