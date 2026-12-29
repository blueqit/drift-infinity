// Dev helper: load the game with a preset, start free roam (optionally teleport
// to a biome), run some frames, print stats + console errors, take a screenshot.
// usage: node tests/quick.mjs [preset] [cam] [out.png] [biome] [hour] [weather] [vehicle] [lang] [WxH]
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const [preset = 'medium', cam = 'chase', out = '/tmp/quick.png', biome = '0', hour = '12', weather = 'clear', vehicle = 'supercar', lang = 'en', size = '960x540'] = process.argv.slice(2);
const [W, H] = size.split('x').map(Number);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: W, height: H } });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 3).join(' | ')));
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 300)); });
await p.addInitScript(([preset, weather, vehicle, lang]) => {
  localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 4, preset, autoQuality: false, lang, seed: 4242, timeOfDay: 'day', weather, traffic: 'off', vehicle }));
  localStorage.setItem('driftinf.install.v1', 'dismissed');
}, [preset, weather, vehicle, lang]);
const t0 = Date.now();
await p.goto(`http://localhost:8080/${process.env.APP || 'drift-infinity'}/`);
await p.waitForFunction(() => window.__game && (window.__game.state === 'garage' || window.__game.errors.length), null, { timeout: 300000, polling: 500 }).catch((e) => errs.push('menu timeout'));
console.log('load s', (Date.now() - t0) / 1000);
const r = await p.evaluate(async ([cam, biome, hour]) => {
  const g = window.__game;
  if (g.state !== 'playing') { g.startMode('free'); if (+biome >= 0) g.debugTeleport(+biome, 300, 0); }
  g.rig.setMode(cam); g.updateCameraVisibility();
  g.settings.timeOfDay = 'cycle'; g.hour = +hour; g.hourTarget = +hour;
  g.renderer.setAnimationLoop(null);
  for (let k = 0; k < 6; k++) { g.last = performance.now() - 16.7; g.frame(); }
  g.renderer.setAnimationLoop(() => g.frame());
  return g.stats();
}, [cam, biome, hour]);
console.log(JSON.stringify(r));
await p.screenshot({ path: out, timeout: 400000 });
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no errors');
await b.close();
