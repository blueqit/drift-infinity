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
await p.goto('http://localhost:8080/drift-infinity/');
await p.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 80000, polling: 500 });
const sw = await p.evaluate(async () => {
  const reg = await navigator.serviceWorker.ready;
  for (let i = 0; i < 60 && !navigator.serviceWorker.controller; i++) await new Promise(r => setTimeout(r, 500));
  const keys = await caches.keys();
  const c = await caches.open(keys[0]);
  const entries = (await c.keys()).length;
  return { scope: reg.scope, controlled: !!navigator.serviceWorker.controller, caches: keys, entries };
});
console.log('SW', JSON.stringify(sw));
await ctx.setOffline(true);
const t0 = Date.now();
await p.reload();
await p.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 80000, polling: 500 });
const off = await p.evaluate(() => { const g = window.__game; g.startMode('drift'); g.autopilot = true; const s = g.fastForward(3); return { online: navigator.onLine, controlled: !!navigator.serviceWorker.controller, state: s.state, speed: s.speed, finite: s.finite, label: document.getElementById('offlineLabel').textContent }; });
console.log('OFFLINE reload ok in', Date.now() - t0, 'ms', JSON.stringify(off));
console.log('ERRORS:', errs.length ? '\n' + errs.join('\n') : 'none');
await b.close();
