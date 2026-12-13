// Stroke icon set (24x24 viewBox) shared by the HUD, touch controls, menus and the map canvas.
const P = {
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  food: '<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10"/><path d="M16 21V3c2.5 1.5 3.5 4 3.5 8H16"/>',
  drink: '<path d="M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11z"/>',
  stamina: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  fuel: '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M6 9h6"/><path d="M14 10h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V8l-3-3"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3.5 17.3a1.8 1.8 0 0 0 2.6 2.6l5.8-5.8a4 4 0 0 0 5.2-5.4l-2.5 2.5-2.3-.6-.6-2.3z"/>',
  shield: '<path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z"/>',
  cart: '<path d="M3 4h2l2.4 11h10.2L20 7H6.3"/><circle cx="9" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>',
  cross: '<path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z"/>',
  tree: '<path d="M12 22v-6M12 3 6 11h3l-4 5h14l-4-5h3z"/>',
  radio: '<path d="M4 10h16v10H4zM7 10l9-6"/><circle cx="9" cy="15" r="2.2"/><path d="M14 14h3M14 17h3"/>',
  hammer: '<path d="m14 7 3-3 3 3-3 3zM15.5 8.5 5 19a1.4 1.4 0 0 1-2-2L13.5 6.5"/><path d="M11 4c2-1.5 4-1.5 6 0"/>',
  cup: '<path d="M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 2v3M12 2v3"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
  bridge: '<path d="M2 17h20M4 17v-4M20 17v-4M2 13c4-6 16-6 20 0M8 10.6V17M12 9.8V17M16 10.6V17"/>',
  car: '<path d="M5 16V12l2-5h10l2 5v4M3 12h18M5 16h14"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16.5" cy="16.5" r="1.8"/>',
  backpack: '<path d="M6 9a6 6 0 0 1 12 0v11a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1zM9 4.5V3h6v1.5M9 13h6v4H9z"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M7 4v16l13-8z"/>',
  headlight: '<path d="M10 6c-4 0-6 2.7-6 6s2 6 6 6c1.5 0 2-1 2-6s-.5-6-2-6z"/><path d="M15 8h6M15 12h6M15 16h6"/>',
  camera: '<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/>',
  horn: '<path d="M4 10v4h3l6 5V5L7 10z"/><path d="M17 8a5 5 0 0 1 0 8M19.5 5.5a8.5 8.5 0 0 1 0 13"/>',
  flashlight: '<path d="M8 3h8l-1 5H9zM9 8h6v12a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z"/><path d="M12 12v3"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V5.5a1.5 1.5 0 0 1 3 0V13M17 9.5a1.5 1.5 0 0 1 3 0V15a7 7 0 0 1-7 7h-1a7 7 0 0 1-5.6-2.8L3.5 15a1.5 1.5 0 0 1 2.3-2L8 15"/>',
  door: '<path d="M5 21V4a1 1 0 0 1 1-1h9v18M3 21h18M15 5l4 1v15"/><circle cx="12" cy="12.5" r="0.8"/>',
  enter: '<path d="M10 17l5-5-5-5M15 12H3M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5"/>',
  exit: '<path d="M14 17l5-5-5-5M19 12H8M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5"/>',
  left: '<path d="M14 6l-6 6 6 6"/>',
  right: '<path d="M10 6l6 6-6 6"/>',
  indL: '<path d="M10 5 3 12l7 7v-4h11V9H10z"/>',
  indR: '<path d="M14 5l7 7-7 7v-4H3V9h11z"/>',
  hazard: '<path d="M12 3 2 20h20z"/><path d="M12 9.5 7.5 17h9z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  cloud: '<path d="M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 9.5a4 4 0 0 1-.5 8.5z"/>',
  rain: '<path d="M7 14a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 5.5a4 4 0 0 1-.5 8.5zM8 17l-1 3M12 17l-1 3M16 17l-1 3"/>',
  fog: '<path d="M7 11a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 2.5M3 14h18M5 18h14M8 22h8"/>',
  storm: '<path d="M7 14a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 5.5a4 4 0 0 1-.5 8.5M13 12l-3 5h4l-3 5"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
  trunk: '<path d="M3 9h18v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 9l3-4h12l3 4M10 13h4"/>',
  recover: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/>',
  jump: '<path d="M12 16V4M6.5 9.5L12 4l5.5 5.5"/><path d="M4 20.5h16"/><path d="M8.5 20.5l1-3h5l1 3" opacity=".6"/>',
  run: '<circle cx="14" cy="4" r="2"/><path d="M8 21l3-6 3 2v5M6 12l3-4 4 1 3 4 3 1M11 15l1.5-5"/>',
  save: '<path d="M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7"/>',
  load: '<path d="M4 15v5h16v-5M12 4v11M7 10l5 5 5-5"/>',
  craft: '<path d="M4 20l7-7M13 11l2-2M10 6l8 8M14 3l7 7-3 3-7-7z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  warn: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  note: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7"/>',
  engine: '<path d="M4 10h3l2-3h6v3h3l2 2v5h-2v2H8l-2-3H4zM9 4h5"/>',
  tyre: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3v5.5M12 15.5V21M3 12h5.5M15.5 12H21"/>',
  body: '<path d="M3 15v-3l3-5h9l4 5h2v3zM3 15h18"/><circle cx="7" cy="16" r="1.5"/><circle cx="17" cy="16" r="1.5"/>',
  bleed: '<path d="M12 3s-5 6-5 10a5 5 0 0 0 10 0c0-4-5-10-5-10z"/><path d="M10 14a2 2 0 0 0 2 2"/>',
  sick: '<circle cx="12" cy="12" r="9"/><path d="M8 10h.01M16 10h.01M8 16c2.5-2 5.5-2 8 0"/>',
  sleep: '<path d="M3 20h18M4 20v-7h16v7M4 13V8M7 13a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2"/><path d="M15 3h4l-4 4h4"/>',
  wheel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M3.5 10.5h6.6M13.9 10.5h6.6M12 14v7"/>',
  arrow: '<path d="M12 3l7 18-7-4-7 4z"/>'
};

export const ICON_PATHS = P;

export function icon(name, cls = '') {
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || P.info}</svg>`;
}

/** Icons rasterised for canvas drawing (map / minimap). */
const imgCache = new Map();
export function iconImage(name, color = '#e8e2cf', width = 2) {
  const key = `${name}|${color}|${width}`;
  if (imgCache.has(key)) return imgCache.get(key);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${P[name] || P.info}</svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  imgCache.set(key, img);
  return img;
}
