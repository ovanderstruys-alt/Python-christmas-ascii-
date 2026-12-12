// UI orchestrator: owns the HUD, touch controls, menus, inventory, map and note screens and keeps
// the visible overlays in sync with the game state stack.
import { el, esc, overlay, button } from './dom.js';
import { icon } from './icons.js';
import { HUD } from './HUD.js';
import { TouchControls } from './TouchControls.js';
import { Menus } from './Menus.js';
import { InventoryUI } from './InventoryUI.js';
import { MapScreen } from './MapScreen.js';
import { MapRenderer } from './MapRenderer.js';
import { ItemThumbs } from './ItemThumbs.js';
import { States } from '../core/StateManager.js';

export class UI {
  constructor(game, root) {
    this.game = game;
    this.root = root;
    this.mapRenderer = new MapRenderer(game);
    this.thumbs = new ItemThumbs(game);
    // Layer order: look layer < HUD < touch buttons < overlays
    const lookRoot = el('div'); root.appendChild(lookRoot);
    this.hud = new HUD(game, root, this.mapRenderer);
    this.touch = new TouchControls(game, lookRoot, root);
    this.overlays = el('div');
    root.appendChild(this.overlays);
    this.inventory = new InventoryUI(this, this.overlays);
    this.mapScreen = new MapScreen(this, this.overlays, this.mapRenderer);
    this.buildNote();
    this.menus = new Menus(this, this.overlays);
    this.fade = el('div', 'fade', '<div class="f-big"></div><div class="f-sub"></div>');
    root.appendChild(this.fade);
    this.touch.setActive(false);
    game.bus.on('state:change', () => this.sync());
  }

  // ---------------------------------------------------------------------------------------- notes
  buildNote() {
    const o = overlay(this.overlays, 'dimbg');
    this.noteCard = el('div', 'note-card');
    o.appendChild(this.noteCard);
    o.addEventListener('click', (e) => { if (e.target === o) this.game.closeOverlay(); });
    this.note = o;
  }

  openNote(note) {
    const g = this.game;
    const radio = /WAVE|transmit/i.test(note.title);
    this.noteCard.className = `note-card ${radio ? 'radio' : ''}`;
    const names = (note.reveals || []).map((id) => g.world.poi(id)?.name).filter(Boolean);
    this.noteCard.innerHTML = `<h3>${esc(note.title)}</h3><div class="nt">${esc(note.text)}</div>${names.length ? `<div class="reveal">${icon('map')}<span>Marked on your map: ${names.map(esc).join(', ')}</span></div>` : ''}<div class="nb"></div>`;
    this.noteCard.querySelector('.nb').appendChild(button(g, 'Close', '', () => g.closeOverlay()));
    this.noteCard.scrollTop = 0;
    if (names.length) g.discovery.version++;
    g.state.push(States.NOTE);
  }

  openContainer(inv, onChange, title) {
    this.inventory.openContainer(inv, onChange, title);
    this.game.state.push(States.CONTAINER);
  }

  closeAll() { this.game.state.popTo(States.PLAYING); }

  // ---------------------------------------------------------------------------------------- state sync
  sync() {
    const st = this.game.state;
    const top = st.current, base = st.base;
    const playing = base === States.PLAYING;
    this.hud.show(playing && top !== States.MAP);
    this.root.classList.toggle('in-game', playing);
    this.touch.setActive(top === States.PLAYING);
    this.touch.root.style.visibility = top === States.PLAYING ? '' : 'hidden';
    this.menus.showMain(base === States.MENU && top === States.MENU);
    this.menus.showPause(top === States.PAUSED);
    if (top === States.INVENTORY) { if (!this.inventory.inv.classList.contains('show')) this.inventory.open(); } else this.inventory.close();
    if (top !== States.CONTAINER) this.inventory.closeContainer();
    if (top === States.MAP) { if (!this.mapScreen.open) this.mapScreen.show(); } else this.mapScreen.hide();
    this.note.classList.toggle('show', top === States.NOTE);
    if (top !== States.PAUSED && base !== States.MENU) { this.menus.closeSettings(); this.menus.help.classList.remove('show'); }
    if (base !== States.GAMEOVER && base !== States.ENDING) this.menus.hideEnds();
    if (base === States.MENU) { this.menus.closeSettings(); this.menus.help.classList.remove('show'); }
  }

  /** Fade to black, run fn while black, fade back. */
  fadeThrough(title, sub, fn, hold = 1400) {
    const f = this.fade;
    f.querySelector('.f-big').textContent = title || '';
    f.querySelector('.f-sub').textContent = sub || '';
    f.classList.add('show');
    return new Promise((resolve) => {
      setTimeout(() => {
        try { fn?.(); } catch (e) { console.error(e); }
        setTimeout(() => { f.classList.remove('show'); resolve(); }, hold);
      }, 1250);
    });
  }

  update(dt) {
    const st = this.game.state;
    if (st.base === States.PLAYING) {
      this.hud.update(dt);
      if (st.current === States.PLAYING) this.touch.update(dt);
      if (st.current === States.MAP) {
        this.mapTimer = (this.mapTimer || 0) - dt;
        if (this.mapTimer <= 0) { this.mapTimer = 0.25; this.mapScreen.draw(); }
      }
    }
  }
}
