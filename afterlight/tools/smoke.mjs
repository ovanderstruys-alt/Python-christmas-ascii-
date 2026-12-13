// Browser smoke test: serves the game, boots it in headless Chromium at a desktop and a phone
// (landscape, touch) viewport, starts a new game, exercises the main systems through the real UI
// and input paths, and fails on any page error.
// Usage: npm run smoke   (needs Playwright with Chromium available)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let chromium, devices;
try { ({ chromium, devices } = require('playwright')); } catch {
  console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 8000 + Math.floor(Math.random() * 900);
const server = spawn(process.execPath, [path.join(root, 'tools/serve.mjs'), String(port)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = false;
const check = (cond, msg) => { console.log(`${cond ? '  ok  ' : '  FAIL'} ${msg}`); if (!cond) failed = true; };

async function run(name, ctxOpts) {
  console.log(`\n${name}`);
  const page = await (await browser.newContext(ctxOpts)).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const t0 = Date.now();
  await page.goto(`http://localhost:${port}/index.html`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  check(true, `booted in ${Date.now() - t0} ms`);
  check(await page.isVisible('text=New game'), 'title menu visible');
  await page.click('text=New game');
  await page.waitForFunction(() => window.__game.state.base === 'playing', null, { timeout: 15000 });
  await page.waitForTimeout(2500);
  const g = (fn) => page.evaluate(fn);
  check(await g(() => window.__game.interaction.prompt?.label === 'Search the glovebox'), 'glovebox prompt next to the car');
  await page.click('.prompt');
  await page.waitForFunction(() => window.__game.state.current === 'note', null, { timeout: 20000 });
  check(true, 'glovebox note opened through the prompt');
  await page.click('.note-card .btn');
  await page.waitForTimeout(600);
  check(await g(() => window.__game.missions.current.id === 'fumes'), 'objective advanced to "Running on Fumes"');
  await page.click('.top-btns .hbtn:nth-child(2)');
  await page.waitForTimeout(500);
  check(await page.isVisible('.slot img'), 'inventory shows item icons');
  await page.click('.sheet .xbtn >> visible=true');
  await page.waitForTimeout(400);
  // Jump: the touch button on the phone, Space on the desktop
  const touchJump = !!ctxOpts.hasTouch;
  if (touchJump) { await page.tap('.look-layer', { position: { x: 600, y: 120 } }); await page.waitForTimeout(400); }
  const viaButton = touchJump && await page.isVisible('.tbtn.jump');
  if (viaButton) await page.tap('.tbtn.jump'); else await page.keyboard.press('Space');
  await page.waitForFunction(() => (window.__game.stats.jumps || 0) > 0, null, { timeout: 10000 }).catch(() => {});
  check(await g(() => (window.__game.stats.jumps || 0) > 0), `jumped (${viaButton ? 'touch Jump button' : 'Space key'})`);
  await page.waitForTimeout(1500);
  check(await g(() => window.__game.player.ctrl.onGround), 'landed again');
  await g(() => window.__game.input.trigger('enterExit'));
  await page.waitForTimeout(2500);
  check(await g(() => window.__game.inCar && window.__game.car.physics.engine !== 'off'), 'entered the car and the engine cranks');
  await page.click('.top-btns .hbtn:nth-child(1)');
  await page.waitForTimeout(500);
  check(await page.isVisible('text=Save game'), 'pause menu opens');
  await page.click('text=Save game');
  await page.waitForTimeout(300);
  check(await g(() => !!window.__game.saves.read('manual')), 'manual save written');
  await page.click('text=Resume');
  await page.waitForTimeout(300);
  check(await g(() => window.__game.state.current === 'playing'), 'resumed');
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
  await page.close();
}

try {
  await run('Desktop 1280x720', { viewport: { width: 1280, height: 720 } });
  await run('Phone landscape 844x390 (touch)', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, userAgent: devices['iPhone 13'].userAgent });
} catch (e) {
  console.error(e);
  failed = true;
} finally {
  await browser.close();
  server.kill();
}
console.log(failed ? '\nSMOKE TEST FAILED' : '\nSMOKE TEST PASSED');
process.exit(failed ? 1 : 0);
