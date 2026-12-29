// Service worker / offline test under the GitHub-Pages-like sub-path.
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
const p = await ctx.newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('requestfailed', (r) => errs.push('requestfailed: ' + r.url()));
await p.addInitScript(() => { if (!localStorage.getItem('driftinf.settings.v1')) localStorage.setItem('driftinf.settings.v1', JSON.stringify({ preset: 'custom', seed: 9, gfx: { resScale: 0.5, drawDist: 500, treeDist: 200, treeDensity: 0.4, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 50, mirrors: false, physicsHz: 120, detail: 0.6 } })); });
await p.addInitScript(() => { localStorage.setItem('driftinf.install.v1', 'dismissed'); }); // first-launch install guide must not cover the menu
await p.goto('http://localhost:8080/drift-infinity/');
await p.waitForFunction(() => window.__game && window.__game.state === 'garage', null, { timeout: 80000, polling: 500 });
const sw = await p.evaluate(async () => {
  const reg = await navigator.serviceWorker.ready;
  for (let i = 0; i < 60 && !navigator.serviceWorker.controller; i++) await new Promise(r => setTimeout(r, 500));
  const keys = await caches.keys();
  const c = await caches.open(keys[0]);
  const entries = (await c.keys()).length;
  const swText = await (await fetch('sw.js')).text();
  const expected = JSON.parse(swText.match(/PRECACHE = (\[[\s\S]*?\]);/)[1]).length;
  const version = swText.match(/VERSION = '([^']+)'/)[1];
  const urls = (await c.keys()).map((r) => new URL(r.url).pathname);
  const tex = urls.filter((u) => u.includes('/tex/')).length, icons = urls.filter((u) => u.includes('/icons/')).length;
  const texList = JSON.parse(swText.match(/PRECACHE = (\[[\s\S]*?\]);/)[1]).filter((u) => u.includes('tex/') || u.includes('icons/'));
  return { scope: reg.scope, controlled: !!navigator.serviceWorker.controller, caches: keys, entries, expected, version, tex, icons, texList };
});
console.log('SW', JSON.stringify(sw));
await ctx.setOffline(true);
const t0 = Date.now();
await p.reload();
await p.waitForFunction(() => window.__game && window.__game.state === 'garage', null, { timeout: 80000, polling: 500 });
const off = await p.evaluate(async () => { const g = window.__game; g.startMode('drift'); g.autopilot = true; const s = g.fastForward(3); const f0 = g.frameCount; const t0 = performance.now(); while (g.frameCount - f0 < 3 && performance.now() - t0 < 30000) await new Promise(r => setTimeout(r, 100)); return { realFrames: g.frameCount - f0, fontsOk: document.fonts.check('16px Vazirmatn'), online: navigator.onLine, controlled: !!navigator.serviceWorker.controller, state: s.state, speed: s.speed, finite: s.finite, label: document.getElementById('offlineLabel').textContent }; });
console.log('OFFLINE reload ok in', Date.now() - t0, 'ms', JSON.stringify(off));
// every texture + icon file answers from the cache while offline
const assets = await p.evaluate(async (list) => { let okN = 0; const bad = []; for (const u of list) { try { const r = await fetch(u); if (r.ok && (await r.blob()).size > 0) okN++; else bad.push(u); } catch (e) { bad.push(u); } } return { okN, bad }; }, sw.texList);
console.log('OFFLINE tex/ + icons/:', sw.tex, 'tex +', sw.icons, 'icons cached;', assets.okN + '/' + sw.texList.length, 'fetched offline', assets.bad.join(' '));
const pass = sw.controlled && sw.entries === sw.expected && sw.tex >= 40 && sw.icons >= 7 && assets.okN === sw.texList.length && sw.caches.length === 1 && off.state === 'playing' && off.finite && off.speed > 3 && off.realFrames >= 3 && !off.online && off.controlled && errs.length === 0;
console.log(pass ? 'OFFLINE PASS' : 'OFFLINE FAIL');
console.log('ERRORS:', errs.length ? '\n' + errs.join('\n') : 'none');
await b.close();
