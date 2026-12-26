// Garage (v4): live 3D preview (car centred in the free part of the screen,
// drag orbits it), parts rebuild the model at once, change the physics,
// persist across reload (offline via the service worker too) and cost no
// extra draw calls in a drive. usage: node tests/garage_parts.mjs [shotDir]
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const shotDir = process.argv[2] || '';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
const p = await ctx.newPage();
const errs = []; let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 3).join(' | ')));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.addInitScript(() => {
  if (!sessionStorage.getItem('init')) {
    sessionStorage.setItem('init', 1);
    localStorage.clear();
    localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 4, preset: 'low', autoQuality: false, lang: 'fa', seed: 4242, timeOfDay: 'day', weather: 'clear', traffic: 'off', vehicle: 'supercar' }));
    localStorage.setItem('driftinf.install.v1', 'dismissed');
  }
});
const URL = 'http://localhost:8080/drift-infinity/';
await p.goto(URL);
await p.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 300000, polling: 500 });
const frames = (n) => p.evaluate((n) => { const g = window.__game; for (let k = 0; k < n; k++) { g.last = performance.now() - 16.7; g.frame(); } }, n);
await p.evaluate(() => { window.__game.renderer.setAnimationLoop(null); });
await p.click('#garageBtn');
await frames(40); // the framing glides in
// live preview: car projected into the middle of the area the (RTL, left) panel leaves free
const fr = await p.evaluate(() => {
  const g = window.__game; g.frameGarageView(); g.rig.orbit.auto = false;
  const v = g.car3d.root.position.clone(); g.camera.updateMatrixWorld(); v.project(g.camera);
  const r = document.querySelector('#garage .side-panel').getBoundingClientRect();
  return { sx: (v.x * 0.5 + 0.5) * innerWidth, left: r.left, right: r.right, W: innerWidth, view: !!g.camera.view && g.camera.view.enabled };
});
const freeC = fr.left < fr.W / 2 ? (fr.right + fr.W) / 2 : fr.left / 2;
ok(fr.view && Math.abs(fr.sx - freeC) < 40, `car centred in the free area (car x ${fr.sx.toFixed(0)} px, free centre ${freeC.toFixed(0)} px, panel ${fr.left.toFixed(0)}..${fr.right.toFixed(0)})`);
// drag on the canvas orbits the preview
{
  const y0 = await p.evaluate(() => window.__game.rig.orbit.yaw);
  const x = fr.left < fr.W / 2 ? fr.right + 200 : 200;
  await p.mouse.move(x, 360); await p.mouse.down(); await p.mouse.move(x + 160, 340, { steps: 6 }); await p.mouse.up();
  const y1 = await p.evaluate(() => window.__game.rig.orbit.yaw);
  ok(Math.abs(y1 - y0) > 0.5, `drag orbits the car (yaw ${y0.toFixed(2)} -> ${y1.toFixed(2)})`);
}
// parts UI present for every vehicle; chips rebuild the model instantly
const before = await p.evaluate(() => { const g = window.__game; return { mass: g.vehicle.p.mass, clA: g.vehicle.p.clA, track: g.vehicle.p.track, hp: 0, calls: 0, slots: [...document.querySelectorAll('#garageBody .pchips')].map((r) => r.dataset.slot) }; });
ok(before.slots.length >= 12, 'parts rows: ' + before.slots.join(','));
const pick = async (slot, opt) => { await p.locator(`#garageBody .pchips[data-slot="${slot}"] .pchip[data-opt="${opt}"]`).click({ force: true, timeout: 60000 }); };
const t0 = Date.now();
const SET = { engine: 'v12', turbo: 'big', spoiler: 'gt', hood: 'vent', carbon: 'full', body: 'wide', front: 'race', rear: 'diffuser', roof: 'scoop', rim: 'dish', rimSize: 'p2', tyre: 'extra', finish: 'metallic' };
const times = [];
for (const [s, o] of Object.entries(SET)) { await pick(s, o); times.push(await p.evaluate(() => window.__game.lastRebuildMs)); }
console.log('rebuild ms per part:', times.map((x) => x.toFixed(0)).join(' '), ' (swiftshader, total click loop', Date.now() - t0, 'ms)');
ok(Math.max(...times) < 600, `model rebuild per change < 0.6 s on swiftshader (max ${Math.max(...times).toFixed(0)} ms)`);
await frames(3);
const after = await p.evaluate(() => { const g = window.__game; return { mass: g.vehicle.p.mass, clA: g.vehicle.p.clA, track: g.vehicle.p.track, redline: g.vehicle.p.redline, turbo: g.vehicle.p.turboLevel, parts: g.car3d.parts, tune: JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('driftinf.tune') && !/\.(truck|rally|muscle|suv)$/.test(k))) || 'null'), perf: document.getElementById('perfBox').textContent, carbon: g.car3d.mats.paintU.uCarbon.value, wheelR: g.car3d.wheels[0] ? 1 : 0 }; });
ok(after.clA > before.clA + 0.3 && after.track > before.track && after.redline > 7800 && after.turbo === 2, `physics follow the parts (clA ${before.clA}->${after.clA.toFixed(2)}, track ${before.track}->${after.track}, redline ${after.redline}, turbo ${after.turbo}, mass ${before.mass}->${after.mass})`);
ok(after.carbon === 2 && after.parts.spoiler === 'gt' && after.parts.body === 'wide', 'model built with the parts');
ok(after.tune && after.tune.parts && after.tune.parts.spoiler === 'gt', 'parts saved with the tune');
if (shotDir) {
  await p.evaluate(() => { const g = window.__game; g.rig.orbit.auto = false; g.rig.orbit.yaw = 2.35; g.rig.orbit.pitch = 0.16; g.rig.orbit.idle = -999; });
  await frames(30);
  await p.screenshot({ path: shotDir + '/garage_live_preview_fa.png', timeout: 400000 });
}
// draw calls: parts are baked into the existing per-material meshes
const calls = await p.evaluate(() => { const g = window.__game; const c = (o) => { let n = 0; o.traverse((x) => { if (x.isMesh && x.visible) n++; }); return n; }; const a = c(g.car3d.root); return a; });
await p.evaluate(() => { const g = window.__game; for (const k of Object.keys(g.tune.parts)) g.tune.parts[k] = 'stock'; });
await p.evaluate(() => window.__game.setPart('carbon', 'none'));
const callsStock = await p.evaluate(() => { const g = window.__game; let n = 0; g.car3d.root.traverse((x) => { if (x.isMesh && x.visible) n++; }); return n; });
ok(calls <= callsStock + 2, `car meshes with all parts ${calls} vs stock ${callsStock} (<= +2)`);
// restore the full set, reload: everything persists
for (const [s, o] of Object.entries(SET)) await p.evaluate(([s, o]) => window.__game.setPart(s, o), [s, o]);
await p.reload();
await p.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 300000, polling: 500 });
const re = await p.evaluate(() => { const g = window.__game; return { parts: g.car3d.parts, clA: g.vehicle.p.clA, mass: g.vehicle.p.mass }; });
ok(Object.entries(SET).every(([s, o]) => re.parts[s] === o) && Math.abs(re.clA - after.clA) < 1e-9, 'all parts + physics survive a reload');
// every vehicle: every option builds without errors
const bad = await p.evaluate(async () => {
  const g = window.__game; const { slotsFor, optionsFor } = await import('./js/game/parts.js');
  const out = [];
  for (const id of ['supercar', 'truck', 'rally', 'muscle', 'suv']) {
    g.switchVehicle(id);
    for (const s of slotsFor(id)) for (const o of optionsFor(s, id)) { try { g.setPart(s, o); } catch (e) { out.push(id + ':' + s + '=' + o + ' ' + e.message); } }
    for (const s of slotsFor(id)) g.setPart(s, optionsFor(s, id)[0]);
  }
  g.switchVehicle('supercar');
  return out;
});
ok(bad.length === 0, 'every option of every vehicle builds: ' + (bad.join('; ') || 'ok'));
ok(errs.length === 0, 'console errors: ' + errs.length + (errs.length ? '\n' + errs.join('\n') : ''));
console.log(fails ? `GARAGE: ${fails} FAILED` : 'GARAGE ALL PASS');
await b.close();
process.exit(fails ? 1 : 0);
