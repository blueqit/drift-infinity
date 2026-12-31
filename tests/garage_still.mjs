// v6 garage home (+ pause) are still scenes: no world, physics, traffic, time or
// weather run; only the small garage scene draws, the loop sleeps once the picture
// is still and wakes on input; drag orbits, a quick swipe never changes the car (arrows do).
// usage: node tests/garage_still.mjs
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const URL = 'http://localhost:8080/' + (process.env.APP || 'drift-infinity') + '/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failures = 0; const errs = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
const p = await ctx.newPage();
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.addInitScript(() => {
  localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 5, preset: 'low', autoQuality: false, lang: 'en', seed: 4242, timeOfDay: 'day', weather: 'rain', traffic: 'normal', vehicle: 'supercar' }));
  localStorage.setItem('driftinf.install.v1', 'dismissed');
});
await p.goto(URL);
await p.waitForFunction(() => window.__game && window.__game.state === 'garage', null, { timeout: 300000, polling: 500 });
const snap = () => p.evaluate(() => { const g = window.__game; return { st: g.state, sl: !!g.sleeping, fc: g.frameCount, pos: g.vehicle.pos.map((x) => +x.toFixed(4)), sp: +g.vehicle.speed.toFixed(3), hour: g.hour, traffic: g.traffic ? g.traffic.cars.filter((c) => c.active).length : 0, wx: JSON.stringify(g.weather.p), cam: g.camera.position.toArray().map((x) => +x.toFixed(3)) }; });
await p.waitForFunction(() => window.__game.sleeping, null, { timeout: 240000, polling: 500 }).catch(() => {});
const a = await snap();
await p.waitForTimeout(4000);
const b2 = await snap();
check('garage: render loop sleeps', a.sl && b2.sl && b2.fc === a.fc, JSON.stringify({ a: a.fc, b: b2.fc, sl: b2.sl }));
check('garage: car parked, not moving', a.sp < 0.05 && JSON.stringify(a.pos) === JSON.stringify(b2.pos), JSON.stringify([a.pos, b2.pos, a.sp]));
check('garage: no traffic, time + weather frozen, camera still', a.traffic === 0 && a.hour === b2.hour && a.wx === b2.wx && JSON.stringify(a.cam) === JSON.stringify(b2.cam), JSON.stringify({ t: a.traffic, h: [a.hour, b2.hour] }));
// input wakes it, then it sleeps again
await p.mouse.move(320, 180); await p.mouse.down(); await p.mouse.up();
const w = await snap();
await p.waitForTimeout(1500);
const w2 = await snap();
check('garage: input wakes the loop (frames drawn) and it sleeps again', w2.fc > w.fc, JSON.stringify({ w: w.fc, w2: w2.fc, sl: w2.sl }));
// garage orbit renders; quick swipe changes the car; world never advances
const gr = await p.evaluate(async () => {
  const g = window.__game;
  for (let i = 0; i < 240 && !g.sleeping; i++) await new Promise((r) => setTimeout(r, 500));
  const f0 = g.frameCount; const y0 = g.garage.cam.yaw; const t0 = window.__U ? 0 : 0;
  const road0 = g.world.road.nReady, tiles0 = g.terrain.tiles.size;
  const cv = g.renderer.domElement, r = cv.getBoundingClientRect();
  const ev = (t, x, id = 1) => cv.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: x, clientY: r.height / 2, buttons: t === 'pointerup' ? 0 : 1, pointerId: id }));
  const sl0 = g.sleeping;
  ev('pointerdown', 300); for (let i = 1; i <= 8; i++) { ev('pointermove', 300 + i * 20); await new Promise((r) => setTimeout(r, 400)); } ev('pointerup', 460);
  await new Promise((r) => setTimeout(r, 1500));
  const out = { sl0, drew: g.frameCount - f0, yaw: g.garage.cam.yaw - y0, car0: g.car3d.id };
  // v6.2: a quick swipe only turns the camera (the car must NOT change); the arrows change it
  ev('pointerdown', 500, 2); ev('pointermove', 380, 2); ev('pointermove', 300, 2); ev('pointerup', 300, 2);
  await new Promise((r) => setTimeout(r, 600));
  out.car1 = g.car3d.id;
  document.getElementById('ghNext').click();
  out.car2 = g.car3d.id;
  document.getElementById('ghPrev').click();
  out.car3 = g.car3d.id;
  out.inGarageScene = g.car3d.root.parent === g.garage.turn;
  out.worldStill = g.world.road.nReady === road0 && g.terrain.tiles.size === tiles0 && g.traffic.cars.filter((c) => c.active).length === 0;
  return out;
});
check('garage: sleeps when idle, renders while orbiting', gr.sl0 && gr.drew > 2 && Math.abs(gr.yaw) > 0.05, JSON.stringify(gr));
check('garage: swipe keeps the car, arrows change it', gr.car1 === gr.car0 && gr.car2 !== gr.car0 && gr.car3 === gr.car0 && gr.inGarageScene, JSON.stringify(gr));
check('garage: open world does not run (road, terrain, traffic unchanged)', gr.worldStill, JSON.stringify(gr));
// start fresh, drive, pause stops simulation
const pl = await p.evaluate(async () => {
  const g = window.__game; g.startMode('free');
  const st = { pos: g.vehicle.pos.slice(), sl: g.sleeping };
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' }));
  await new Promise((r) => setTimeout(r, 2500));
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w' }));
  const moved = g.vehicle.speed; const h0 = g.hour;
  g.pause();
  for (let i = 0; i < 300 && !g.sleeping; i++) await new Promise((r) => setTimeout(r, 500));
  const p1 = g.vehicle.pos.slice(), f1 = g.frameCount, h1 = g.hour;
  await new Promise((r) => setTimeout(r, 2000));
  return { st, moved, sleeping: g.sleeping, same: JSON.stringify(p1) === JSON.stringify(g.vehicle.pos), frames: g.frameCount - f1, hourFrozen: h1 === g.hour, state: g.state };
});
check('start: game starts awake and the car drives', !pl.st.sl && pl.moved > 0.2, JSON.stringify(pl));
check('pause: simulation stops, loop sleeps, clock frozen', pl.state === 'paused' && pl.sleeping && pl.same && pl.frames === 0 && pl.hourFrozen, JSON.stringify(pl));
const rs = await p.evaluate(async () => { const g = window.__game; g.resume(); const f = g.frameCount; await new Promise((r) => setTimeout(r, 4000)); return { st: g.state, d: g.frameCount - f, sl: g.sleeping }; });
check('resume: loop runs again', rs.st === 'playing' && rs.d > 2 && !rs.sl, JSON.stringify(rs));
const tm = await p.evaluate(async () => { const g = window.__game; g.toGarage(); await new Promise((r) => setTimeout(r, 300)); return { sp: g.vehicle.speed, st: g.state, tt: g.car3d.root.parent === g.garage.turn }; });
check('back to garage: car parked again, on the turntable', tm.st === 'garage' && tm.sp < 0.05 && tm.tt, JSON.stringify(tm));
check('0 console errors', errs.length === 0, errs.join(' | '));
await b.close();
if (failures) { console.log(failures + ' FAILED'); process.exit(1); } else console.log('GARAGE STILL ALL PASS');
