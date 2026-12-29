// Garage (v6): customization categories move the camera to the part, the
// engine bay opens, parts rebuild the model at once, change the physics,
// persist across reload and cost no extra draw calls in a drive.
// usage: node tests/garage_parts.mjs [shotDir]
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
await p.waitForFunction(() => window.__game && window.__game.state === 'garage', null, { timeout: 300000, polling: 500 });
const frames = (n) => p.evaluate((n) => { const g = window.__game; for (let k = 0; k < n; k++) { g.last = performance.now() - 16.7; g.frame(); } }, n);
await p.evaluate(() => { window.__game.renderer.setAnimationLoop(null); });
await p.click('#customBtn');
await frames(20);
// each category frames its part: camera target moves, the engine bay opens for Engine
const cams = await p.evaluate(() => {
  const g = window.__game; const out = {};
  for (const c of ['paint', 'wheels', 'brakes', 'engine', 'exhaust', 'aero']) {
    document.querySelector(`#custCats .ccat[data-cat="${c}"]`).click();
    for (let k = 0; k < 40; k++) { g.last = performance.now() - 33; g.frame(); }
    const t = g.garage.cam.tgt; out[c] = { t: [t.x, t.y, t.z].map((x) => +x.toFixed(2)), yaw: +g.garage.cam.yaw.toFixed(2), bay: !!(g.car3d.bay && g.car3d.bay.root.visible), open: g.car3d.bay ? +g.car3d.bay.t.toFixed(2) : 0 };
  }
  return out;
});
const tset = new Set(Object.values(cams).map((c) => c.t.join(',') + c.yaw));
ok(tset.size >= 5, 'categories move the camera to their part ' + JSON.stringify(cams));
ok(cams.engine.bay && cams.engine.open > 0.95 && !cams.exhaust.bay, 'engine bay opens for Engine and closes after');
// drag on the canvas orbits the preview
{
  const y0 = await p.evaluate(() => window.__game.garage.cam.g.yaw);
  await p.mouse.move(640, 200); await p.mouse.down(); await p.mouse.move(800, 190, { steps: 6 }); await p.mouse.up();
  const y1 = await p.evaluate(() => window.__game.garage.cam.g.yaw);
  ok(Math.abs(y1 - y0) > 0.5, `drag orbits the car (yaw ${y0.toFixed(2)} -> ${y1.toFixed(2)})`);
}
// parts UI present for every vehicle; chips rebuild the model instantly
const before = await p.evaluate(async () => { const g = window.__game; const cats = [...document.querySelectorAll('#custCats .ccat')].map((c) => c.dataset.cat); return { mass: g.vehicle.p.mass, clA: g.vehicle.p.clA, track: g.vehicle.p.track, cats }; });
ok(before.cats.length >= 12, 'categories: ' + before.cats.join(','));
const CAT = { engine: 'engine', intake: 'engine', turbo: 'turbo', exhaust: 'exhaust', spoiler: 'aero', front: 'aero', rear: 'aero', body: 'aero', hood: 'bodywork', carbon: 'bodywork', roof: 'bodywork', rim: 'wheels', rimSize: 'wheels', tyre: 'tyres', brakes: 'brakes', suspension: 'suspension', finish: 'paint', tint: 'tint', livery: 'livery' };
const pick = async (slot, opt) => {
  await p.evaluate((c) => window.__game.ui.selectCat(c), CAT[slot]);
  await p.locator(`#custOpts .pchips[data-slot="${slot}"] .pchip[data-opt="${opt}"]`).click({ force: true, timeout: 60000 });
};
const t0 = Date.now();
const SET = { engine: 'v12', turbo: 'big', spoiler: 'gt', hood: 'vent', carbon: 'full', body: 'wide', front: 'race', rear: 'diffuser', roof: 'scoop', rim: 'dish', rimSize: 'p2', tyre: 'extra', finish: 'metallic', intake: 'pods', exhaust: 'titanium', brakes: 'bbk', suspension: 'track', tint: 'dark', livery: 'twotone' };
const times = [];
for (const [s, o] of Object.entries(SET)) { await pick(s, o); times.push(await p.evaluate(() => window.__game.lastRebuildMs)); }
console.log('rebuild ms per part:', times.map((x) => x.toFixed(0)).join(' '), ' (swiftshader, total click loop', Date.now() - t0, 'ms)');
ok(Math.max(...times) < 600, `model rebuild per change < 0.6 s on swiftshader (max ${Math.max(...times).toFixed(0)} ms)`);
await frames(3);
const after = await p.evaluate(() => { const g = window.__game; return { brakeScale: g.vehicle.p.brakeScale, rideDrop: g.vehicle.p.rideDrop, mass: g.vehicle.p.mass, clA: g.vehicle.p.clA, track: g.vehicle.p.track, redline: g.vehicle.p.redline, turbo: g.vehicle.p.turboLevel, parts: g.car3d.parts, tune: JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('driftinf.tune') && !/\.(truck|rally|muscle|suv)$/.test(k))) || 'null'), perf: document.getElementById('custPerf').textContent, carbon: g.car3d.mats.paintU.uCarbon.value, wheelR: g.car3d.wheels[0] ? 1 : 0 }; });
ok(after.brakeScale > 1.2 && after.rideDrop < -0.04, `v6 parts: brakes x${after.brakeScale}, ride drop ${after.rideDrop}`);
ok(after.clA > before.clA + 0.3 && after.track > before.track && after.redline > 7800 && after.turbo === 2, `physics follow the parts (clA ${before.clA}->${after.clA.toFixed(2)}, track ${before.track}->${after.track}, redline ${after.redline}, turbo ${after.turbo}, mass ${before.mass}->${after.mass})`);
ok(after.carbon === 2 && after.parts.spoiler === 'gt' && after.parts.body === 'wide', 'model built with the parts');
ok(after.tune && after.tune.parts && after.tune.parts.spoiler === 'gt', 'parts saved with the tune');
// colour picks: caliper + livery colour persist in the tune
await p.evaluate(() => { const g = window.__game; g.ui.selectCat('brakes'); document.querySelectorAll('#custOpts .swatch')[2].click(); g.ui.selectCat('livery'); document.querySelectorAll('#custOpts .swatch')[3].click(); });
if (shotDir) {
  await p.evaluate(() => { const g = window.__game; g.ui.selectCat('paint'); });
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
await p.waitForFunction(() => window.__game && window.__game.state === 'garage', null, { timeout: 300000, polling: 500 });
const re = await p.evaluate(() => { const g = window.__game; return { parts: g.car3d.parts, clA: g.vehicle.p.clA, mass: g.vehicle.p.mass, caliper: g.tune.caliper, liv: g.tune.livColor, calMat: '#' + g.car3d.caliperMat.color.getHexString() }; });
ok(Object.entries(SET).every(([s, o]) => re.parts[s] === o) && Math.abs(re.clA - after.clA) < 1e-9, 'all parts + physics survive a reload');
ok(re.caliper === '#f5c400' && re.calMat === '#f5c400' && re.liv === '#d8202a', 'caliper + livery colours survive a reload ' + JSON.stringify([re.caliper, re.calMat, re.liv]));
// every vehicle: every option builds without errors
const bad = await p.evaluate(async () => {
  const g = window.__game; const { slotsFor, optionsFor } = await import('./js/game/parts.js');
  const out = [];
  for (const id of ['supercar', 'truck', 'rally', 'muscle', 'suv']) {
    g.switchVehicle(id);
    try { g.car3d.engineView(true); } catch (e) { out.push(id + ': engine bay ' + e.message); }
    for (const s of slotsFor(id)) for (const o of optionsFor(s, id)) { try { g.setPart(s, o); g.frame(); } catch (e) { out.push(id + ':' + s + '=' + o + ' ' + e.message); } }
    g.car3d.engineView(false);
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
