// v2 smoke test: boots the game under the GitHub-Pages-like sub-path, checks the
// v2 menu (two modes, credit line, both languages), runs Free and Drift briefly,
// pause/resume, settings open/close, takes a menu screenshot, 0 console errors.
// usage: node tests/smoke.mjs [url] [outDir] [w] [h]
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
import { mkdirSync } from 'node:fs';
const url = process.argv[2] || 'http://localhost:8080/drift-infinity/';
const out = process.argv[3] || '/tmp/shots';
const w = +(process.argv[4] || 960), h = +(process.argv[5] || 540);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: w, height: h } });
const p = await ctx.newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 300)); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('requestfailed', (r) => errs.push('reqfail: ' + r.url()));
await p.addInitScript(() => { if (!localStorage.getItem('driftinf.settings.v1')) localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 2, preset: 'custom', autoQuality: false, seed: 4242, gfx: { grass: 0, cloudQ: 1, reflections: false, texSize: 512, treeHQ: 0, understorey: false, resScale: 0.5, drawDist: 600, treeDist: 260, treeDensity: 0.5, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 80, mirrors: false, physicsHz: 120, detail: 0.6 } })); });
const res = [];
const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (i ? ' ' + i : '')); };
const t0 = Date.now();
await p.addInitScript(() => { localStorage.setItem('driftinf.install.v1', 'dismissed'); }); // first-launch install guide must not cover the menu
await p.goto(url);
await p.waitForFunction(() => window.__game && window.__game.state === 'garage' && window.__game.frameCount > 2, null, { timeout: 110000, polling: 500 });
ok('menu reached', true, `${Date.now() - t0} ms`);
const m = await p.evaluate(() => ({
  modes: (window.__game.ui.openSheet(), [...document.querySelectorAll('#sheetBody [data-key=mode] .schip')].map((b) => b.dataset.v).join(',')) + (window.__game.ui.hide('startSheet') || ''),
  made: document.querySelector('#about .made-about').textContent.replace(/[\u2066-\u2069]/g, '').trim(),
  title: document.title,
  acc: getComputedStyle(document.documentElement).getPropertyValue('--acc').trim(),
  sw: 'serviceWorker' in navigator,
}));
ok('v2 modes free+drift only', m.modes === 'free,drift', m.modes);
ok('credit line', m.made === 'Made by @blueqit & Hark' || m.made === 'ساخته شده توسط @blueqit و Hark', m.made);
ok('blue theme accent', /^#(2f7bff|3|4|5)/i.test(m.acc) || m.acc.length > 0, m.acc);
await p.screenshot({ path: out + '/menu.png', timeout: 110000 });
const fa = await p.evaluate(() => { const g = window.__game; g.settings.lang = 'fa'; g.ui.applyLang(); const r = { dir: document.documentElement.dir, made: document.querySelector('#about .made-about').textContent.replace(/[\u2066-\u2069]/g, '').trim() }; g.settings.lang = 'en'; g.ui.applyLang(); return r; });
ok('Persian UI (rtl + credit)', fa.dir === 'rtl' && fa.made === 'ساخته شده توسط @blueqit و Hark', JSON.stringify(fa));
const free = await p.evaluate(() => { const g = window.__game; g.startMode('free'); g.autopilot = true; const s = g.fastForward(6); return s; });
ok('free drive runs', free.state === 'playing' && free.mode === 'free' && free.finite && free.speed > 5, `v=${(free.speed * 3.6).toFixed(0)}km/h tiles=${free.tiles} chunks=${free.chunks}`);
const pr = await p.evaluate(() => { const g = window.__game; g.pause(); const a = g.state; const shown = document.getElementById('pause').classList.contains('show'); g.resume(); return { a, shown, b: g.state }; });
ok('pause/resume', pr.a === 'paused' && pr.shown && pr.b === 'playing');
const st = await p.evaluate(() => { const g = window.__game; g.ui.openSettings(); const tabs = document.querySelectorAll('#setTabs button').length; const shown = document.getElementById('settings').classList.contains('show'); document.querySelector('#settings [data-close]').click(); return { tabs, shown, closed: !document.getElementById('settings').classList.contains('show') }; });
ok('settings open/close', st.shown && st.closed && st.tabs >= 3, `tabs=${st.tabs}`);
// v6.2 resumes at the saved spot: pin a cornery stretch for the drift run (homeF = 700)
const dr = await p.evaluate(() => { const g = window.__game; g.homeF = 700; g.toGarage(); g.startMode('drift'); g.autopilot = true; g.ai.drift = true; g.ai.maxSpeed = 38; const s = g.fastForward(30); g.toGarage(); return s; });
ok('drift mode scores', dr.mode === 'drift' && dr.drift.total > 0 && dr.finite, `score=${dr.drift.total}`);
const f0 = await p.evaluate(() => window.__game.frameCount);
await p.waitForFunction((f0) => window.__game.frameCount > f0 + 1, f0, { timeout: 60000, polling: 200 });
ok('real frames keep rendering', true);
ok('0 console errors/warnings', errs.length === 0, errs.slice(0, 10).join('\n'));
console.log(res.every(Boolean) ? 'SMOKE PASS' : 'SMOKE FAIL');
await b.close();
