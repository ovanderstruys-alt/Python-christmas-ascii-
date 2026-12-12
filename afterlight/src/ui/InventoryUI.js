// Inventory (backpack, trunk, crafting, status) and the container transfer screen.
import { el, esc, overlay, button, sheet } from './dom.js';
import { icon } from './icons.js';
import { ITEMS, CATEGORY_LABEL, RECIPES, stackWeight } from '../gameplay/Items.js';

const EFFECT_LABEL = { hunger: 'food', thirst: 'water', health: 'health', stamina: 'stamina' };

export class InventoryUI {
  constructor(ui, root) {
    this.ui = ui;
    this.game = ui.game;
    this.root = root;
    this.tab = 'backpack';
    this.sel = null;
    this.buildInventory();
    this.buildContainer();
    this.game.bus.on('inventory:change', () => {
      if (this.inv.classList.contains('show')) this.render();
      if (this.cont.classList.contains('show')) this.renderContainer();
    });
  }

  get g() { return this.game; }
  thumb(id) { return this.ui.thumbs.get(id); }

  slotHtml(stack, selected) {
    if (!stack) return '<button class="slot empty" tabindex="-1"></button>';
    const d = ITEMS[stack.id];
    const fuel = stack.id === 'jerry_can' ? `<div class="fl"><i style="width:${Math.round(((stack.fuel || 0) / d.capacity) * 100)}%"></i></div>` : '';
    const n = stack.n > 1 ? `<span class="n">${stack.n}</span>` : '';
    const q = d.quest ? '<span class="q"></span>' : '';
    return `<button class="slot ${selected ? 'sel' : ''}" title="${esc(d.name)}"><img alt="" src="${this.thumb(stack.id)}">${n}${fuel}${q}${fuel ? '' : `<span class="nm">${esc(d.name)}</span>`}</button>`;
  }

  capHtml(inv) {
    const w = inv.weight, over = w > inv.maxWeight;
    return `<div class="cap ${over ? 'over' : ''}">${icon('backpack')}<span>${inv.items.length}/${inv.slots} slots</span><div class="bar"><i style="transform:scaleX(${Math.min(1, w / inv.maxWeight)})"></i></div><span>${w.toFixed(1)} / ${inv.maxWeight} kg</span></div>`;
  }

  // ---------------------------------------------------------------------------------------- inventory
  buildInventory() {
    const o = overlay(this.root, 'dimbg');
    const s = sheet('Inventory', '', () => this.g.closeOverlay(), icon('close'));
    this.invTabs = el('div', 'inv-tabs');
    this.invBody = el('div');
    s.body.append(this.invTabs, this.invBody);
    o.appendChild(s.sheet);
    this.inv = o;
    this.invSub = s.sub;
  }

  open(tab) {
    if (tab) this.tab = tab;
    if (this.tab === 'trunk' && !this.trunkAvailable()) this.tab = 'backpack';
    this.sel = null;
    this.render();
    this.inv.classList.add('show');
  }
  close() { this.inv.classList.remove('show'); }

  trunkAvailable() { return this.g.interaction.nearCar(4.2); }

  render() {
    const g = this.g;
    const tabs = [['backpack', 'Backpack'], ['trunk', 'Car trunk'], ['craft', 'Crafting'], ['status', 'Status']];
    this.invTabs.innerHTML = '';
    for (const [id, label] of tabs) {
      const b = el('button', `tab ${this.tab === id ? 'on' : ''}`, label);
      if (id === 'trunk' && !this.trunkAvailable()) { b.disabled = true; b.title = 'Stand next to your car'; b.style.opacity = 0.4; }
      b.addEventListener('click', () => { g.audio.play('click'); this.tab = id; this.sel = null; this.render(); });
      this.invTabs.appendChild(b);
    }
    this.invSub.textContent = `${g.inventory.weight.toFixed(1)} / ${g.inventory.maxWeight} kg`;
    if (this.tab === 'backpack') this.renderStorage(g.inventory, g.trunk, 'backpack');
    else if (this.tab === 'trunk') this.renderStorage(g.trunk, g.inventory, 'trunk');
    else if (this.tab === 'craft') this.renderCraft();
    else this.renderStatus();
  }

  renderStorage(inv, other, kind) {
    const g = this.g;
    const wrap = el('div', 'inv-wrap');
    const left = el('div');
    left.innerHTML = this.capHtml(inv);
    const grid = el('div', 'slots');
    const cells = [];
    for (let i = 0; i < inv.slots; i++) cells.push(this.slotHtml(inv.items[i], inv.items[i] && inv.items[i] === this.sel));
    grid.innerHTML = cells.join('');
    [...grid.children].forEach((b, i) => {
      const st = inv.items[i];
      if (!st) return;
      b.addEventListener('click', () => { g.audio.play('click'); this.sel = st; this.render(); });
    });
    left.appendChild(grid);
    const right = el('div', 'detail');
    const st = this.sel && inv.items.includes(this.sel) ? this.sel : null;
    if (!st) {
      right.innerHTML = `<div class="empty-d">${inv.items.length ? 'Select an item to see what it does.' : kind === 'trunk' ? 'The trunk is empty.<br>Drop items here from your backpack while standing at the car.' : 'Your backpack is empty.'}</div>`;
    } else {
      const d = ITEMS[st.id];
      const eff = [];
      if (d.use) for (const [k, v] of Object.entries(d.use)) {
        if (EFFECT_LABEL[k]) eff.push(`<span class="${v > 0 ? 'pos' : 'neg'}">${v > 0 ? '+' : ''}${v} ${EFFECT_LABEL[k]}</span>`);
        else if (k === 'sickChance') eff.push(`<span class="neg">${Math.round(v * 100)}% sickness risk</span>`);
        else if (k === 'bleeding') eff.push('<span class="pos">stops bleeding</span>');
        else if (k === 'cure') eff.push('<span class="pos">cures sickness</span>');
      }
      if (d.repair) for (const [k, v] of Object.entries(d.repair)) eff.push(`<span class="pos">+${v}% ${k}</span>`);
      if (st.id === 'jerry_can') eff.push(`<span>${(st.fuel || 0).toFixed(1)} / ${d.capacity} L fuel</span>`);
      if (st.id === 'flashlight') eff.push(`<span>battery ${Math.round(g.player.battery)}%</span>`);
      eff.push(`<span>${stackWeight(st).toFixed(2)} kg</span>`);
      right.innerHTML = `<div class="dh"><img alt="" src="${this.thumb(st.id)}"><div><div class="dn">${esc(d.name)}${st.n > 1 ? ` ×${st.n}` : ''}</div><div class="dc">${CATEGORY_LABEL[d.cat] || d.cat}</div></div></div><div class="dd">${esc(d.desc)}</div><div class="eff">${eff.join('')}</div>`;
      const acts = el('div', 'acts');
      const near = this.trunkAvailable();
      if (kind === 'backpack') {
        const useLabel = d.use ? (d.cat === 'food' ? 'Eat' : d.cat === 'drink' ? 'Drink' : 'Use') : ({ jerry_can: 'Pour into car', repair_kit: 'Repair car', tyre_kit: 'Fix tyres', batteries: 'Load flashlight', flashlight: g.player.flashlightOn ? 'Switch off' : 'Switch on', empty_bottle: 'Collect rain' }[st.id]);
        if (useLabel) acts.appendChild(button(g, useLabel, 'primary', () => { g.interaction.useItem(st); if (!st.n || !g.inventory.items.includes(st)) this.sel = null; if (this.inv.classList.contains('show')) this.render(); }));
        if (near) acts.appendChild(button(g, 'Move to trunk', '', () => { const n = g.inventory.transfer(st, g.trunk); if (!n) this.ui.hud.toast('Trunk is full', 'warn'); this.sel = null; this.render(); }, icon('trunk')));
        if (!d.quest) acts.appendChild(button(g, near ? 'Drop' : 'Discard', 'danger', () => {
          if (near) { g.inventory.removeStack(st); this.ui.hud.toast(`Dropped ${d.name}`, 'info'); } else g.interaction.dropItem(st);
          this.sel = null; this.render();
        }));
      } else {
        acts.appendChild(button(g, 'Take', 'primary', () => {
          const n = g.trunk.transfer(st, g.inventory);
          if (!n) this.ui.hud.toast(g.inventory.free <= 0 ? 'Backpack is full' : 'Too heavy to carry', 'warn');
          else g.audio.play('pickup');
          this.sel = null; this.render();
        }, icon('backpack')));
        if (d.use) acts.appendChild(button(g, d.cat === 'food' ? 'Eat' : d.cat === 'drink' ? 'Drink' : 'Use', '', () => {
          const msg = g.survival.consume(st.id);
          g.trunk.removeStack(st, 1);
          if (d.leaves) g.trunk.add(d.leaves, 1);
          g.audio.play(d.cat === 'drink' ? 'drink' : d.cat === 'medical' ? 'bandage' : 'eat');
          this.ui.hud.toast(`${d.name}: ${msg || 'used'}`, 'good');
          this.sel = null; this.render();
        }));
      }
      right.appendChild(acts);
    }
    wrap.append(left, right);
    this.invBody.innerHTML = '';
    this.invBody.appendChild(wrap);
    void other;
  }

  renderCraft() {
    const g = this.g;
    const list = el('div', 'recipes');
    for (const r of RECIPES) {
      const can = g.interaction.canCraft(r);
      const needs = Object.entries(r.needs).map(([id, n]) => {
        const have = g.inventory.count(id);
        return `<span class="${have >= n ? 'have' : 'miss'}">${ITEMS[id].name} ${Math.min(have, n)}/${n}</span>`;
      }).join(' · ');
      const row = el('div', 'recipe', `<img alt="" src="${this.thumb(r.out)}"><div class="grow"><div class="rn">${esc(r.label)}</div><div class="rq">${needs}</div></div>`);
      const b = button(g, 'Craft', can ? 'primary' : '', () => { g.interaction.craft(r.id); this.render(); }, icon('craft'));
      b.disabled = !can;
      row.appendChild(b);
      list.appendChild(row);
    }
    const note = el('div', 'hint-list', 'Crafting uses materials from your backpack. Scrap metal and duct tape turn up in garages, hardware stores and car trunks.');
    note.style.marginTop = '.8rem';
    this.invBody.innerHTML = '';
    this.invBody.append(list, note);
  }

  renderStatus() {
    const g = this.g, s = g.survival, c = g.car.condition;
    const bar = (ic, label, v, max = 100, txt = null) => {
      const f = Math.max(0, Math.min(1, v / max));
      const cls = f < 0.3 ? 'lowc' : f < 0.6 ? 'mid' : '';
      return `<div class="vital ${cls}">${icon(ic)}<span>${label}</span><div class="bar"><i style="transform:scaleX(${f})"></i></div><span class="val">${txt ?? Math.round(v)}</span></div>`;
    };
    const conds = [];
    if (s.bleeding) conds.push('<span class="chip">Bleeding: use a bandage or first aid kit</span>');
    if (s.sick > 0) conds.push(`<span class="chip">Sick for ${Math.ceil(s.sick / 60)} h: antibiotics cure it</span>`);
    if (s.exhaustedLock) conds.push('<span class="chip info">Exhausted: rest a moment</span>');
    const w = g.inventory.weight;
    this.invBody.innerHTML = `<div class="inv-wrap"><div><div class="section-t">Survivor</div><div class="cond">
      ${bar('heart', 'Health', s.health)}${bar('food', 'Food', s.hunger)}${bar('drink', 'Water', s.thirst)}${bar('stamina', 'Stamina', s.stamina)}
      ${bar('flashlight', 'Flashlight', g.player.battery)}${bar('backpack', 'Load', g.inventory.maxWeight - w, g.inventory.maxWeight, `${w.toFixed(1)} kg`)}
      </div><div class="status-chips" style="margin-top:.7rem">${conds.join('') || '<span class="hint-list">No conditions.</span>'}</div></div>
      <div><div class="section-t">Car</div><div class="cond">
      ${bar('fuel', 'Fuel', g.car.fuel, g.car.physics.spec.tankSize, `${g.car.fuel.toFixed(1)} L`)}${bar('engine', 'Engine', c.engine, 100, `${Math.round(c.engine)}%`)}${bar('body', 'Body', c.body, 100, `${Math.round(c.body)}%`)}${bar('tyre', 'Tyres', c.tyres, 100, `${Math.round(c.tyres)}%`)}
      </div><div class="hint-list" style="margin-top:.7rem">${c.engine < 40 ? 'The engine is misfiring and weak. A repair kit would help a lot.<br>' : ''}${c.tyres < 40 ? 'Worn tyres slide on wet roads.<br>' : ''}Trunk: ${g.trunk.items.length}/${g.trunk.slots} slots · ${g.trunk.weight.toFixed(1)} kg</div></div></div>`;
  }

  // ---------------------------------------------------------------------------------------- container
  buildContainer() {
    const o = overlay(this.root, 'dimbg');
    const s = sheet('Container', '', () => this.g.closeOverlay(), icon('close'));
    this.contBody = s.body;
    this.contTitle = s.title;
    this.contHead = s.head;
    this.takeAll = button(this.g, 'Take all', 'primary', () => this.takeAllItems(), icon('backpack'));
    s.head.insertBefore(this.takeAll, s.head.lastChild);
    o.appendChild(s.sheet);
    this.cont = o;
  }

  openContainer(inv, onChange, title) {
    this.cInv = inv;
    this.cChange = onChange;
    this.contTitle.textContent = title || inv.name || 'Container';
    this.renderContainer();
    this.cont.classList.add('show');
  }

  closeContainer() {
    if (this.cont.classList.contains('show') && this.cChange) this.cChange();
    this.cont.classList.remove('show');
    this.cInv = null;
  }

  takeAllItems() {
    const g = this.g, c = this.cInv;
    if (!c) return;
    let moved = 0, failed = false;
    for (const st of [...c.items]) {
      const n = c.transfer(st, g.inventory);
      if (n) { moved += n; g.stats.items += n; } else failed = true;
    }
    if (moved) g.audio.play('pickup');
    if (failed) this.ui.hud.toast(g.inventory.free <= 0 ? 'Backpack is full' : 'Too heavy to carry everything', 'warn');
    this.cChange?.();
    this.renderContainer();
  }

  renderContainer() {
    const g = this.g, c = this.cInv;
    if (!c) return;
    const isTrunk = c === g.trunk;
    const wrap = el('div', 'xfer');
    const mk = (inv, title, dest, count) => {
      const col = el('div');
      col.innerHTML = `<h4><span>${esc(title)}</span><span class="num">${inv === g.inventory || isTrunk && inv === g.trunk ? `${inv.weight.toFixed(1)}/${inv.maxWeight} kg` : `${inv.items.length} items`}</span></h4>`;
      const grid = el('div', 'slots');
      const cells = [];
      for (let i = 0; i < count; i++) cells.push(this.slotHtml(inv.items[i], false));
      grid.innerHTML = cells.join('');
      [...grid.children].forEach((b, i) => {
        const st = inv.items[i];
        if (!st) return;
        b.addEventListener('click', () => {
          const n = inv.transfer(st, dest);
          if (!n) { this.ui.hud.toast(dest === g.inventory ? (g.inventory.free <= 0 ? 'Backpack is full' : 'Too heavy to carry') : 'No room', 'warn'); g.audio.play('deny'); }
          else { g.audio.play('pickup'); if (dest === g.inventory && !isTrunk) g.stats.items += n; }
          this.cChange?.();
          this.renderContainer();
        });
      });
      col.appendChild(grid);
      return col;
    };
    const cCount = Math.max(isTrunk ? c.slots : 6, Math.ceil((c.items.length + 1) / 6) * 6);
    wrap.append(mk(c, this.contTitle.textContent, g.inventory, Math.min(c.slots, cCount)), mk(g.inventory, 'Backpack', c, g.inventory.slots));
    const hint = el('div', 'hint-list', 'Tap an item to move it between the two sides.');
    hint.style.marginTop = '.7rem';
    this.contBody.innerHTML = '';
    this.contBody.append(wrap, hint);
    this.takeAll.disabled = c.items.length === 0;
  }
}
