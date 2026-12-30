// v6.2: one fixed forest world; the drive position is saved and resumed after a reload.
// usage: node tests/resume.mjs [shotDir]
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
import { mkdirSync } from 'node:fs';
const url = 'http://localhost:8080/drift-infinity/';
const out = process.argv[2] || '/tmp/shots'; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.addInitScript(() => { localStorage.setItem('driftinf.install.v1', 'dismissed'); if (!localStorage.getItem('driftinf.settings.v1')) localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 2, preset: 'custom', autoQuality: false, gfx: { grass: 0, cloudQ: 1, reflections: false, texSize: 512, treeHQ: 0, understorey: false, resScale: 0.5, drawDist: 600, treeDist: 260, treeDensity: 0.5, shadows: false, post: false, bloom: false, ssao: false, msaa: 0, particles: 80, mirrors: false, physicsHz: 120, detail: 0.6 } })); });
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (i ? ' ' + i : '')); };
const ready = () => p.waitForFunction(() => window.__game && window.__game.state === 'garage' && window.__game.frameCount > 2, null, { timeout: 110000, polling: 500 });
await p.goto(url); await ready();
const a = await p.evaluate(() => { const g = window.__game; return { home: g.homeF, seed: g.world.seed }; });
ok('fresh start at the road start', a.home === 200, JSON.stringify(a));
const d = await p.evaluate(() => { const g = window.__game; g.startMode('free'); g.autopilot = true; const s = g.fastForward(40); g.toGarage(); return { f: g.vehicle.wheels[0].hint, home: g.homeF, saved: JSON.parse(localStorage.getItem('driftinf.world.v1')), biomes: [...new Set(g.world.road.biome)] }; });
ok('drive saved while playing', d.saved && d.saved.f > 400 && Math.abs(d.saved.f - d.f) < 40, JSON.stringify({ f: Math.round(d.f), saved: d.saved && d.saved.f }));
ok('forest only on the road', d.biomes.length === 1 && d.biomes[0] === 0, JSON.stringify(d.biomes));
// pretend a long drive (60 km) and reload
await p.evaluate(() => localStorage.setItem('driftinf.world.v1', JSON.stringify({ f: 30200, t: Date.now() })));
const t0 = Date.now();
await p.reload(); await ready();
const r = await p.evaluate(() => { const g = window.__game; const fr = g.world.road.frameAt(g.homeF, {}); const v = g.vehicle.pos; return { home: g.homeF, seed: g.world.seed, dist: Math.hypot(v[0] - fr.x, v[2] - fr.z), b: g.world.road.b, km: g.homeKm() }; });
ok('resumed at the saved spot after reload', r.home === 30200 && r.dist < 3 && r.seed === a.seed, JSON.stringify(r) + ` boot ${Date.now() - t0} ms`);
await p.evaluate(() => { const g = window.__game; g.startMode('free'); g.autopilot = true; g.fastForward(3); });
await p.waitForTimeout(1500);
await p.screenshot({ path: out + '/resume_60km.png' });
const s = await p.evaluate(() => { const g = window.__game; g.toGarage(); g.ui.setTab = 'world'; g.ui.openSettings(); g.ui.setTab = 'world'; g.ui.buildSettings(); return document.getElementById('setBody') ? document.getElementById('setBody').textContent : document.querySelector('#settings').textContent; });
ok('settings shows progress + restart', /60(\.0)? km/.test(s) && /beginning/.test(s), s.slice(0, 160));
await p.evaluate(() => { document.querySelector('#settings [data-close]').click(); });
await p.evaluate(() => window.__game.restartFromStart());
await p.waitForFunction(() => window.__game.state === 'garage' && window.__game.homeF === 200, null, { timeout: 110000, polling: 500 });
ok('restart from the beginning', true);
ok('no errors', errs.length === 0, errs.slice(0, 5).join(' | '));
console.log(res.every(Boolean) ? 'RESUME PASS' : 'RESUME FAIL');
await b.close();
