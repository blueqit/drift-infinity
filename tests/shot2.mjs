// Configurable screenshot: node tests/shot2.mjs '<json>'
// {name, w, h, lang, preset, gfx, mode, cam, hour, weather, biome, speed, wait, touch, ff, js, settings}
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const c = JSON.parse(process.argv[2]);
const out = c.out || '/workspace/work/shots_v3';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctxOpts = { viewport: { width: c.w || 960, height: c.h || 540 }, deviceScaleFactor: c.dpr || 1 };
if (c.touch) { ctxOpts.hasTouch = true; ctxOpts.isMobile = true; ctxOpts.userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'; }
const p = await (await b.newContext(ctxOpts)).newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().split('\n').filter((l) => /ERROR|rror/.test(l)).slice(0, 4).join(' | ').slice(0, 400) || m.text().slice(0, 200)); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
const PRE = {
  shot: { resScale: 1, drawDist: 900, treeDist: 420, treeDensity: 1.0, treeHQ: 260, understorey: true, grass: 2, cloudQ: 2, reflections: true, texSize: 1024, shadows: true, shadowRes: 2048, post: true, bloom: true, ssao: false, msaa: 0, particles: 260, mirrors: true, physicsHz: 120, detail: 1 },
  low: { resScale: 0.7, drawDist: 600, treeDist: 260, treeDensity: 0.55, treeHQ: 0, understorey: false, grass: 0, cloudQ: 1, reflections: false, texSize: 512, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 80, mirrors: false, physicsHz: 120, detail: 0.6 },
};
const gfx = { ...(PRE[c.preset || 'shot']), ...(c.gfx || {}) };
// c.real = a named preset with its own values (v5.1 shots: what players get)
const st = c.real ? { v: 6, preset: c.real, autoQuality: false, lang: c.lang || 'en', seed: c.seed || 4242, timeOfDay: c.tod || 'day', weather: c.weather || 'clear', camera: c.cam || 'chase', showFps: false, ...(c.settings || {}) } : { v: 2, preset: 'custom', autoQuality: false, gfx, lang: c.lang || 'en', seed: c.seed || 4242, timeOfDay: c.tod || 'day', weather: c.weather || 'clear', camera: c.cam || 'chase', showFps: false, ...(c.settings || {}) };
await p.addInitScript((s) => { localStorage.setItem('driftinf.settings.v1', JSON.stringify(s)); }, st);
await p.addInitScript(() => { localStorage.setItem('driftinf.install.v1', 'dismissed'); }); // first-launch install guide must not cover the menu
await p.goto('http://localhost:8080/' + (c.app || 'drift-infinity') + '/');
await p.waitForFunction(() => window.__game && window.__game.state === 'garage' && window.__game.frameCount > 2, null, { timeout: 400000, polling: 500 });
await p.evaluate(async (c) => {
  const g = window.__game;
  if (c.mode) g.startMode(c.mode);
  if (c.hour != null) { g.settings.timeOfDay = 'cycle'; g.settings.cycleMinutes = 600; g.hour = c.hour; g.hourTarget = c.hour; } // v6: the clock glides to hourTarget
  if (c.weather && c.weather !== 'auto') { g.settings.weather = c.weather; g.applyWeather(); g.weather.update(30, new Float64Array(5).fill(0.2)); }
  if (c.biome != null) g.debugTeleport(c.biome, c.minF || 300, c.speed || 0);
  if (c.cam) { g.rig.setMode(c.cam); g.updateCameraVisibility(); }
  if (c.weather && c.weather !== 'auto') { g.weather.setState(c.weather, true); }
  if (c.ff) { g.autopilot = true; g.ai.drift = !!c.drift; g.ai.maxSpeed = c.maxSpeed || 30; g.fastForward(c.ff); g.autopilot = !!c.keepAuto; }
  if (c.js) await (new Function('g', c.js))(g);
  g.frame(); g.sky.refreshEnv(); g.frame();
}, c);
await p.waitForTimeout((c.wait ?? 8) * 1000);
await p.addStyleTag({ content: '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}' });
if (c.js2) await p.evaluate((js) => (new Function('g', js))(window.__game), c.js2);
await p.waitForTimeout(500);
await p.screenshot({ path: `${out}/${c.name}.png`, timeout: 400000 });
console.log(JSON.stringify(await p.evaluate(() => window.__game.stats())));
console.log([...new Set(errs)].slice(0, 12).join('\n') || 'no errors');
await b.close();
