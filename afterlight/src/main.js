// Entry point: checks WebGL support, shows the loading screen and boots the game.
import { Game } from './Game.js';

const TIPS = [
  'Rainwater fills barrels and bottles, but drink it unpurified and you may get sick.',
  'A damaged engine misfires and drinks more fuel. Repair kits fix it.',
  'Siphon fuel from abandoned cars with a hose and a jerry can.',
  'Notes left behind by survivors mark new places on your map.',
  'The trunk holds far more than your backpack. Park close to where you search.',
  'Nights are dark. Carry spare batteries for the flashlight.',
  'Hold the brake when stopped to reverse. Use the handbrake for tight turns.',
  'Sleep in beds or on sofas to skip the night.'
];

const fill = document.getElementById('loadFill');
const text = document.getElementById('loadText');
const tip = document.getElementById('loadTip');
const loading = document.getElementById('loading');
const rotate = document.getElementById('rotate');

tip.textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
const tipTimer = setInterval(() => { tip.textContent = TIPS[Math.floor(Math.random() * TIPS.length)]; }, 5200);

function fail(msg) {
  clearInterval(tipTimer);
  text.innerHTML = `<span class="load-error">${msg}</span>`;
  fill.style.width = '100%';
  fill.style.background = 'var(--bad)';
}

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

async function boot() {
  if (!webglAvailable()) { fail('Your browser does not support WebGL, which AFTERLIGHT needs to run. Try a recent Chrome, Safari or Firefox.'); return; }
  const game = new Game(document.getElementById('game'), document.getElementById('ui'));
  window.__game = game;
  try {
    await game.init((p, label) => {
      fill.style.width = `${Math.round(p * 100)}%`;
      if (label) text.textContent = label;
    });
  } catch (e) {
    console.error(e);
    fail(`Something went wrong while building the city: ${e.message}. Reload the page to try again.`);
    return;
  }
  clearInterval(tipTimer);
  loading.classList.remove('show');
  rotate.classList.add('armed');
  window.__ready = true;
}

window.addEventListener('error', (e) => console.error('Uncaught', e.error || e.message));
boot();
