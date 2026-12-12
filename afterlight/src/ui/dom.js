// Tiny DOM helpers for the UI layer.
export function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** A full-screen overlay container. */
export function overlay(parent, cls = '') {
  const o = el('div', `overlay ${cls}`);
  parent.appendChild(o);
  return o;
}

/** Button with click sound. */
export function button(game, label, cls, fn, iconHtml = '') {
  const b = el('button', `btn ${cls || ''}`, `${iconHtml}<span>${label}</span>`);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    game.audio.unlock();
    game.audio.play('click');
    fn(e);
  });
  return b;
}

export function sheet(title, sub = '', onClose = null, closeIcon = '') {
  const s = el('div', 'sheet');
  const head = el('div', 'sheet-head', `<h2>${esc(title)}</h2><span class="sub">${esc(sub)}</span><span class="grow"></span>`);
  if (onClose) {
    const x = el('button', 'xbtn', closeIcon);
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', (e) => { e.stopPropagation(); onClose(); });
    head.appendChild(x);
  }
  const body = el('div', 'sheet-body');
  s.append(head, body);
  return { sheet: s, head, body, sub: head.querySelector('.sub'), title: head.querySelector('h2') };
}

export function fmtDuration(minutes) {
  const d = Math.floor(minutes / 1440), h = Math.floor((minutes % 1440) / 60), m = Math.floor(minutes % 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}
