// Title menu, pause menu, settings, how-to-play, confirm dialog, game over and ending screens.
import { el, esc, overlay, button, sheet, fmtDuration } from './dom.js';
import { icon } from './icons.js';
import { DEFAULT_SETTINGS } from '../core/Settings.js';

const SETTINGS_SPEC = {
  Graphics: [
    { k: 'quality', t: 'Quality', d: 'Auto adapts to your device and lowers detail if the frame rate drops. Texture detail changes apply on next launch.', seg: [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] },
    { k: 'renderScale', t: 'Resolution', d: 'Internal render resolution.', range: [0.5, 1, 0.05], fmt: (v) => `${Math.round(v * 100)}%` },
    { k: 'shadows', t: 'Shadows', d: 'Real-time sun and moon shadows.', toggle: true },
    { k: 'bloom', t: 'Bloom', d: 'Glow around lights. Used on High quality.', toggle: true },
    { k: 'viewDistance', t: 'View distance', range: [0.6, 1.4, 0.05], fmt: (v) => `${Math.round(v * 100)}%` },
    { k: 'vegetation', t: 'Grass density', range: [0.3, 1.5, 0.1], fmt: (v) => `${Math.round(v * 100)}%` },
    { k: 'fpsCap', t: 'Frame rate cap', d: '30 FPS saves battery and keeps weaker phones smooth.', seg: [[30, '30'], [60, '60']] },
    { k: 'showFps', t: 'Performance overlay', toggle: true }
  ],
  Audio: [
    { k: 'masterVolume', t: 'Master volume', range: [0, 1, 0.05], fmt: (v) => `${Math.round(v * 100)}` },
    { k: 'sfxVolume', t: 'Effects', range: [0, 1, 0.05], fmt: (v) => `${Math.round(v * 100)}` },
    { k: 'ambienceVolume', t: 'Ambience & weather', range: [0, 1, 0.05], fmt: (v) => `${Math.round(v * 100)}` },
    { k: 'musicVolume', t: 'Music', range: [0, 1, 0.05], fmt: (v) => `${Math.round(v * 100)}` }
  ],
  Controls: [
    { k: 'steering', t: 'Touch steering', d: 'Steering wheel or left / right buttons.', seg: [['wheel', 'Wheel'], ['buttons', 'Buttons']] },
    { k: 'lookSensitivity', t: 'Look sensitivity', range: [0.3, 2.5, 0.1], fmt: (v) => v.toFixed(1) },
    { k: 'invertY', t: 'Invert vertical look', toggle: true },
    { k: 'haptics', t: 'Vibration', d: 'Short vibrations on button presses and crashes (Android).', toggle: true }
  ],
  Game: [
    { k: 'difficulty', t: 'Difficulty', d: 'Scales hunger, thirst and crash damage.', seg: [['relaxed', 'Relaxed'], ['normal', 'Normal'], ['harsh', 'Harsh']] },
    { k: 'units', t: 'Speed units', seg: [['kmh', 'km/h'], ['mph', 'mph']] }
  ]
};

export const HELP_HTML = `
<div class="section-t">Goal</div>
<div class="hint-list">Get your old car running, gather fuel and supplies, and find a way across the river to the convoy waiting on <b>Route 9 North</b>. Follow the <b>objective</b> panel and the amber marker on the compass and minimap.</div>
<div class="section-t">Touch</div>
<div class="hint-list">
<b>On foot:</b> drag in the lower-left to walk (push past the edge or hold <b>Run</b> to sprint). Drag anywhere else to look. <b>Jump</b> hops over low obstacles; jump at a ledge to grab it and climb up. <b>Use</b> interacts with whatever is highlighted. <b>Drive</b> appears next to your car.<br>
<b>Driving:</b> turn the wheel (or switch to buttons in Settings), hold <b>Gas</b> / <b>Brake</b>. Hold Brake when stopped to reverse. <b>Handbrake</b> for tight turns. Indicators, hazards, lights, horn and camera are on screen.<br>
Tap the <b>minimap</b> for the full map. The backpack button opens your inventory.
</div>
<div class="section-t">Keyboard</div>
<div class="hint-list">
<kbd>W A S D</kbd> move / drive · <kbd>Shift</kbd> run · <kbd>Space</kbd> jump (on foot) / handbrake (driving) · <kbd>E</kbd> interact · <kbd>F</kbd> enter / exit car · <kbd>Tab</kbd> inventory · <kbd>M</kbd> map · <kbd>C</kbd> camera · <kbd>L</kbd> headlights · <kbd>Z</kbd>/<kbd>X</kbd> indicators · <kbd>V</kbd> hazards · <kbd>H</kbd> horn · <kbd>T</kbd> flashlight · <kbd>R</kbd> flip car · <kbd>Esc</kbd> pause. Drag the mouse to look. Gamepads work too.
</div>
<div class="section-t">Survival</div>
<div class="hint-list">
Hunger and thirst drain over time (faster when running). At zero they hurt you. Rainwater and wild apples can make you <b>sick</b>: purify water with tablets, cure sickness with antibiotics. Crashes injure you and can cause <b>bleeding</b>. Bandage it.<br>
The car burns fuel faster at high revs. A damaged engine misfires and loses power; repair kits fix it. Siphon fuel from wrecks with a hose and a jerry can, or crank the pumps at the gas station.<br>
Your backpack has limited slots and weight. Store extras in the <b>trunk</b>. Sleep on beds or sofas to pass the night. The game autosaves every minute.
</div>
<div class="section-t">Climbing</div>
<div class="hint-list">
Jumping costs a little stamina. You can stand on crates, cars, dumpsters and containers, and grab any ledge up to about chest height mid-jump. Concrete road barriers stop cars, not people: vault them.<br>
Scavengers hid <b>supply caches</b> up high and marked them with <b>red rags on poles</b>. Climb the crate stacks to reach them. Wide gaps need a running jump. Drops higher than about 3.5 m will hurt you.
</div>`;

export class Menus {
  constructor(ui, root) {
    this.ui = ui;
    this.game = ui.game;
    this.root = root;
    this.buildMain();
    this.buildPause();
    this.buildSettings();
    this.buildHelp();
    this.buildDialog();
    this.buildGameOver();
    this.buildEnding();
  }

  get g() { return this.game; }
  x() { return icon('close'); }

  // ------------------------------------------------------------------------------------ main menu
  buildMain() {
    const o = overlay(this.root, 'menu');
    const inner = el('div', 'menu-inner');
    inner.innerHTML = '<div class="logo"><span class="logo-a">AFTER</span><span class="logo-b">LIGHT</span></div><div class="logo-sub">THE LAST DRIVE</div>';
    this.btnContinue = button(this.g, 'Continue', 'primary', () => this.g.continueGame(), icon('play'));
    this.saveInfo = el('div', 'save-info');
    this.btnNew = button(this.g, 'New game', '', () => {
      if (this.g.saves.has()) this.confirm('Start a new game?', 'Your current progress will be overwritten when the new game autosaves.', 'Start', () => this.g.newGame(), true);
      else this.g.newGame();
    }, icon('car'));
    const bSet = button(this.g, 'Settings', '', () => this.openSettings(), icon('settings'));
    const bHelp = button(this.g, 'How to play', '', () => this.openHelp(), icon('info'));
    inner.append(this.btnContinue, this.saveInfo, this.btnNew, bSet, bHelp);
    o.appendChild(inner);
    this.mainFoot = el('div', 'menu-foot');
    o.appendChild(this.mainFoot);
    this.main = o;
  }

  showMain(v) {
    if (v) {
      const s = this.g.saves.latest();
      this.btnContinue.style.display = s ? '' : 'none';
      this.saveInfo.style.display = s ? '' : 'none';
      if (s) {
        const when = new Date(s.savedAt);
        this.saveInfo.innerHTML = `Day ${s.summary.day} · ${esc(s.summary.clock)} · ${esc(s.summary.mission)}<br>Saved ${when.toLocaleDateString()} ${when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        this.btnNew.classList.remove('primary');
      } else this.btnNew.classList.add('primary');
      const d = this.g.device;
      this.mainFoot.innerHTML = `${this.g.saves.persistent ? '' : 'Saving is unavailable in this browser session<br>'}Quality: ${esc(this.g.settings.get('quality'))} (${esc(this.g.settings.tier)})${d ? ` · ${d.isMobile ? 'mobile' : 'desktop'}` : ''}`;
    }
    this.main.classList.toggle('show', v);
  }

  // ------------------------------------------------------------------------------------ pause
  buildPause() {
    const o = overlay(this.root, 'dimbg');
    const s = sheet('Paused', '', () => this.g.resume(), this.x());
    const grid = el('div', 'pause-grid');
    const col = el('div', 'col');
    col.append(
      button(this.g, 'Resume', 'primary block', () => this.g.resume(), icon('play')),
      this.btnSave = button(this.g, 'Save game', 'block', () => this.g.saveGame(), icon('save')),
      this.btnLoad = button(this.g, 'Load last save', 'block', () => this.confirm('Load your last save?', 'Unsaved progress since then will be lost.', 'Load', () => this.g.continueGame()), icon('load')),
      button(this.g, 'Settings', 'block', () => this.openSettings(), icon('settings')),
      button(this.g, 'How to play', 'block', () => this.openHelp(), icon('info')),
      button(this.g, 'Quit to title', 'block danger', () => this.confirm('Quit to the title screen?', 'The game is autosaved when you quit.', 'Quit', () => this.g.quitToMenu()), icon('exit'))
    );
    this.pauseStats = el('div');
    grid.append(col, this.pauseStats);
    s.body.appendChild(grid);
    o.appendChild(s.sheet);
    this.pause = o;
    this.pauseSub = s.sub;
  }

  showPause(v) {
    if (v) {
      const g = this.g, dn = g.world.dayNight, disc = g.discovery.progress;
      this.pauseSub.textContent = `Day ${dn.day} · ${dn.clockString()} · ${dn.period()}`;
      const m = g.missions.current;
      const stats = [
        ['Objective', m ? m.title : 'Escaped'],
        ['Objectives done', `${g.missions.completed.length} / 8`],
        ['Places found', `${disc.visited} / ${disc.total}`],
        ['Time survived', fmtDuration(g.stats.minutes || 0)],
        ['Distance driven', `${((g.stats.driven || 0) / 1000).toFixed(1)} km`],
        ['Distance walked', `${((g.stats.walked || 0) / 1000).toFixed(1)} km`],
        ['Containers searched', g.stats.searched || 0],
        ['Items collected', g.stats.items || 0]
      ];
      this.pauseStats.innerHTML = `<div class="stat-grid">${stats.map(([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>`
        + `<div class="hint-list" style="margin-top:.9rem">${g.saves.persistent ? 'Autosaves every minute and when you pause.' : 'This browser blocks storage, so saves only last until the page is closed.'}</div>`;
      this.btnLoad.disabled = !g.saves.has();
    }
    this.pause.classList.toggle('show', v);
  }

  // ------------------------------------------------------------------------------------ settings
  buildSettings() {
    const o = overlay(this.root, 'dimbg');
    o.style.zIndex = 5;
    const s = sheet('Settings', '', () => this.closeSettings(), this.x());
    const wrap = el('div', 'set-wrap');
    const tabs = el('div', 'tabs');
    this.setRows = el('div', 'set-rows');
    this.setTab = 'Graphics';
    this.tabBtns = {};
    for (const name of [...Object.keys(SETTINGS_SPEC), 'Data']) {
      const t = el('button', 'tab', name);
      t.addEventListener('click', () => { this.g.audio.play('click'); this.setTab = name; this.renderSettings(); });
      tabs.appendChild(t);
      this.tabBtns[name] = t;
    }
    wrap.append(tabs, this.setRows);
    s.body.appendChild(wrap);
    o.appendChild(s.sheet);
    this.settings = o;
  }

  openSettings() { this.renderSettings(); this.settings.classList.add('show'); }
  closeSettings() { this.settings.classList.remove('show'); }

  renderSettings() {
    const S = this.g.settings;
    for (const [n, b] of Object.entries(this.tabBtns)) b.classList.toggle('on', n === this.setTab);
    const rows = this.setRows;
    rows.innerHTML = '';
    if (this.setTab === 'Data') {
      const r1 = el('div', 'row', '<div class="rl"><div class="t">Reset settings</div><div class="d">Restore every option to its default.</div></div>');
      r1.appendChild(button(this.g, 'Reset', '', () => { S.reset(); this.renderSettings(); this.ui.hud.toast('Settings reset', 'info'); }));
      const r2 = el('div', 'row', '<div class="rl"><div class="t">Delete saved games</div><div class="d">Removes the autosave and manual save from this browser.</div></div>');
      r2.appendChild(button(this.g, 'Delete', 'danger', () => this.confirm('Delete all saves?', 'This cannot be undone.', 'Delete', () => { this.g.saves.clear(); this.ui.hud.toast('Saves deleted', 'info'); if (this.main.classList.contains('show')) this.showMain(true); }, true)));
      const d = this.g.device || {};
      const r3 = el('div', 'row', `<div class="rl"><div class="t">Device</div><div class="d">${esc(d.gpu || 'unknown GPU')}<br>Detected tier: ${esc(S.detectedTier)} · ${d.cores || '?'} cores · compressed textures: ${esc((d.compressed || []).join(', ') || 'none')}</div></div>`);
      rows.append(r1, r2, r3);
      return;
    }
    for (const spec of SETTINGS_SPEC[this.setTab]) {
      const row = el('div', 'row', `<div class="rl"><div class="t">${spec.t}</div>${spec.d ? `<div class="d">${spec.d}</div>` : ''}</div>`);
      const v = S.get(spec.k);
      if (spec.seg) {
        const seg = el('div', 'seg');
        for (const [val, label] of spec.seg) {
          const b = el('button', val === v ? 'on' : '', label);
          b.addEventListener('click', () => { this.g.audio.play('click'); S.set(spec.k, val); this.renderSettings(); });
          seg.appendChild(b);
        }
        row.appendChild(seg);
      } else if (spec.toggle) {
        const t = el('button', `toggle ${v ? 'on' : ''}`);
        t.setAttribute('aria-pressed', String(!!v));
        t.addEventListener('click', () => { this.g.audio.play('switch'); S.set(spec.k, !S.get(spec.k)); this.renderSettings(); });
        row.appendChild(t);
      } else if (spec.range) {
        const [min, max, step] = spec.range;
        const sl = el('div', 'slider', `<input type="range" min="${min}" max="${max}" step="${step}" value="${v ?? DEFAULT_SETTINGS[spec.k]}"><span class="sv">${spec.fmt(v)}</span>`);
        const inp = sl.querySelector('input'), sv = sl.querySelector('.sv');
        inp.addEventListener('input', () => { sv.textContent = spec.fmt(parseFloat(inp.value)); if (spec.k.endsWith('Volume')) S.set(spec.k, parseFloat(inp.value)); });
        inp.addEventListener('change', () => { S.set(spec.k, parseFloat(inp.value)); this.g.audio.play('click'); });
        row.appendChild(sl);
      }
      rows.appendChild(row);
    }
  }

  // ------------------------------------------------------------------------------------ help
  buildHelp() {
    const o = overlay(this.root, 'dimbg');
    o.style.zIndex = 5;
    const s = sheet('How to play', '', () => o.classList.remove('show'), this.x());
    s.body.innerHTML = HELP_HTML;
    o.appendChild(s.sheet);
    this.help = o;
  }
  openHelp() { this.help.classList.add('show'); }

  // ------------------------------------------------------------------------------------ dialog
  buildDialog() {
    const o = overlay(this.root, 'dimbg');
    o.style.zIndex = 8;
    const d = el('div', 'dialog sheet');
    d.innerHTML = '<div class="t"></div><p></p><div class="btns"></div>';
    o.appendChild(d);
    this.dialog = o;
    this.dlg = d;
  }

  confirm(title, text, okLabel, onOk, danger = false) {
    const d = this.dlg;
    d.querySelector('.t').textContent = title;
    d.querySelector('p').textContent = text;
    const btns = d.querySelector('.btns');
    btns.innerHTML = '';
    btns.append(
      button(this.g, 'Cancel', '', () => this.dialog.classList.remove('show')),
      button(this.g, okLabel, danger ? 'danger' : 'primary', () => { this.dialog.classList.remove('show'); onOk(); })
    );
    this.dialog.classList.add('show');
  }

  // ------------------------------------------------------------------------------------ game over / ending
  statsHtml() {
    const g = this.g, disc = g.discovery.progress;
    const st = [
      ['Days', g.world.dayNight.day],
      ['Time survived', fmtDuration(g.stats.minutes || 0)],
      ['Places found', `${disc.visited} / ${disc.total}`],
      ['Distance driven', `${((g.stats.driven || 0) / 1000).toFixed(1)} km`],
      ['Items collected', g.stats.items || 0],
      ['Objectives', `${g.missions.completed.length} / 8`]
    ];
    return `<div class="stat-grid">${st.map(([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>`;
  }

  buildGameOver() {
    const o = overlay(this.root, 'gameover');
    this.go = el('div', 'endcard');
    o.appendChild(this.go);
    this.gameover = o;
  }

  showGameOver(cause) {
    const g = this.g;
    this.go.innerHTML = `<div class="k">You did not make it</div><h1>LIGHTS OUT</h1><p>Cause of death: ${esc(cause || 'unknown')}.<br>The city keeps its silence.</p>${this.statsHtml()}<div class="btns"></div>`;
    const b = this.go.querySelector('.btns');
    if (g.saves.has()) b.appendChild(button(g, 'Load last save', 'primary', () => g.continueGame(), icon('load')));
    b.appendChild(button(g, 'New game', g.saves.has() ? '' : 'primary', () => g.newGame(), icon('car')));
    b.appendChild(button(g, 'Title screen', '', () => g.quitToMenu(false)));
    this.gameover.classList.add('show');
  }

  buildEnding() {
    const o = overlay(this.root, 'ending');
    this.end = el('div', 'endcard');
    o.appendChild(this.end);
    this.ending = o;
  }

  showEnding() {
    const g = this.g;
    const fuel = g.car.fuel.toFixed(1);
    this.end.innerHTML = `<div class="k">Route 9 North</div><h1>THE LAST DRIVE</h1><p>Past the last streetlight the road opens into fields. At the staging area a line of trucks idles in the grey light, and someone waves a torch at your headlights.<br><br>You made it out with ${fuel} litres in the tank and ${Math.round(g.survival.health)}% health.</p>${this.statsHtml()}<div class="btns"></div>`;
    const b = this.end.querySelector('.btns');
    b.appendChild(button(g, 'Keep exploring', 'primary', () => g.continueAfterEnding(), icon('play')));
    b.appendChild(button(g, 'Title screen', '', () => g.quitToMenu(false)));
    this.ending.classList.add('show');
  }

  hideEnds() { this.gameover.classList.remove('show'); this.ending.classList.remove('show'); }
}
