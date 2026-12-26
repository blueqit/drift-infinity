// v3: garage vehicle switching works offline and the choice persists across an offline reload.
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
await p.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 80000, polling: 500 });
await p.evaluate(async () => { await navigator.serviceWorker.ready; for (let i = 0; i < 60 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 500)); });
await ctx.setOffline(true);
await p.reload();
await p.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 80000, polling: 500 });
const sw = await p.evaluate(async () => {
  const g = window.__game; const out = {};
  for (const id of ['truck', 'rally', 'muscle', 'suv', 'supercar', 'suv']) {
    document.getElementById('garageBtn').click();
    document.querySelector(`#vehicleCards .vcard[data-vehicle="${id}"]`).click();
    document.querySelector('#garage [data-close]').click();
    g.startMode('free'); g.autopilot = true; const s = g.fastForward(2);
    out[id] = { model: g.car3d.id, phys: g.vehicle.p.vehicle, ok: s.finite && s.speed > 2, saved: JSON.parse(localStorage.getItem('driftinf.settings.v1')).vehicle };
    g.quitToMenu ? g.quitToMenu() : g.toMenu ? g.toMenu() : null;
  }
  return { out, online: navigator.onLine, state: g.state };
});
console.log('SWITCH', JSON.stringify(sw));
await p.reload();
await p.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 80000, polling: 500 });
const after = await p.evaluate(() => { const g = window.__game; g.startMode('free'); const s = g.fastForward(1); return { model: g.car3d.id, phys: g.vehicle.p.vehicle, finite: s.finite, online: navigator.onLine }; });
console.log('AFTER OFFLINE RELOAD', JSON.stringify(after));
const pass = !sw.online && Object.entries(sw.out).every(([id, v]) => v.model === id && v.phys === id && v.ok && v.saved === id) && after.model === 'suv' && after.phys === 'suv' && after.finite && !after.online && errs.length === 0;
console.log(pass ? 'OFFLINE VEHICLE PASS' : 'OFFLINE VEHICLE FAIL');
console.log('ERRORS:', errs.length ? '\n' + errs.join('\n') : 'none');
await b.close();
process.exit(pass ? 0 : 1);
