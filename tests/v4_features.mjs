// v4 browser features: sparks on a guardrail (+ metal scrape sound), dust on the
// invisible edge wall, drag-to-look returns to centre, and world streaming
// (bounded memory, time-sliced: no long streaming frames).
// usage: node tests/v4_features.mjs [shotDir]
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const shotDir = process.argv[2] || '';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc', '--autoplay-policy=no-user-gesture-required'] });
const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage();
const errs = []; let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 3).join(' | ')));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.addInitScript(() => {
  localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 4, preset: 'medium', autoQuality: false, lang: 'en', seed: 4242, timeOfDay: 'day', weather: 'clear', traffic: 'off', vehicle: 'supercar' }));
  localStorage.setItem('driftinf.install.v1', 'dismissed');
});
await p.goto('http://localhost:8080/drift-infinity/');
await p.waitForFunction(() => window.__game && window.__game.state === 'garage', null, { timeout: 300000, polling: 500 });
await p.mouse.click(5, 5); // unlock audio (user gesture)

// ---------------------------------------------------------------- sparks
const sp = await p.evaluate(() => {
  const g = window.__game; g.renderer.setAnimationLoop(null);
  g.startMode('free'); g.rig.setMode('chase'); g.updateCameraVisibility();
  // first stretch with a guardrail, a little ahead
  let f = g.vehicle.wheels[0].hint + 40, side = 0;
  for (let k = 0; k < 4000 && !side; k++, f++) { g.world.ensureRoad && g.world.ensureRoad(f * 2 + 600); if (g.world.railAt(f, 1) && g.world.railAt(f + 60, 1)) side = 1; else if (g.world.railAt(f, -1) && g.world.railAt(f + 60, -1)) side = -1; }
  if (!side) return { side: 0 };
  g.placeCar(f, 24);
  const steer = side; // steer +1 moves the car to + lateral, where railAt(f, +1) is
  const poll = g.input.poll.bind(g.input);
  g.input.poll = (dt, v) => { const c = poll(dt, v); c.throttle = 0.7; c.steer = steer; c.brake = 0; return c; };
  // approach the rail with physics-only steps (rendering every step is ~1 s on swiftshader)
  for (let i = 0; i < 400; i++) { const ctl = g.input.poll(1 / 60, g.vehicle.speed); g.simulate(1 / 60, ctl); g.updateCarSystems(1 / 60, ctl); let lat = 0; for (const w of g.vehicle.wheels) lat = Math.max(lat, w.lateral * side); if (lat > 5.2) break; }
  let maxSparks = 0, railContacts = 0, scrapeMax = 0;
  for (let i = 0; i < 90; i++) {
    g.last = performance.now() - 16.7; g.frame();
    maxSparks = Math.max(maxSparks, g.sparks.count);
    for (const c of g.scrapes) if (c.kind === 'rail') railContacts++;
    if (g.audio.scr) scrapeMax = Math.max(scrapeMax, g.audio.scr.g.gain.value);
    if (maxSparks > 25 && i > 40) break;
  }
  g.input.poll = poll;
  return { side, maxSparks, railContacts, scrapeMax, emitted: g.sparks.emitted, finite: g.stats().finite, f };
});
ok(sp.side !== 0, 'found a guardrail stretch');
ok(sp.railContacts > 0 && sp.maxSparks > 10, `sparks fly on the guardrail (contacts ${sp.railContacts}, live sparks ${sp.maxSparks}, emitted ${sp.emitted})`);
ok(sp.scrapeMax > 0.02, `metal scrape sound plays (gain ${(+sp.scrapeMax).toFixed(3)})`);
ok(sp.finite, 'car state finite after the scrape');
if (shotDir && sp.maxSparks) {
  // a dusk frame of the sparks from a low chase angle
  await p.evaluate(() => { const g = window.__game; g.settings.timeOfDay = 'cycle'; g.hour = 18.75; g.hourTarget = null; g.last = performance.now() - 16.7; g.frame(); g.sky.refreshEnv(); });
  await p.evaluate((f) => {
    const g = window.__game; g.placeCar(f, 24);
    const side = g.world.railAt(f, 1) && g.world.railAt(f + 60, 1) ? 1 : -1, steer = side;
    const poll = g.input.poll.bind(g.input);
    g.input.poll = (dt, v) => { const c = poll(dt, v); c.throttle = 0.7; c.steer = steer; return c; };
    for (let i = 0; i < 400; i++) { const ctl = g.input.poll(1 / 60, g.vehicle.speed); g.simulate(1 / 60, ctl); g.updateCarSystems(1 / 60, ctl); let lat = 0; for (const w of g.vehicle.wheels) lat = Math.max(lat, w.lateral * side); if (lat > 5.2) break; }
    for (let i = 0; i < 60 && !(g.sparks.count > 40 && i > 30); i++) { g.last = performance.now() - 16.7; g.frame(); }
    g.input.poll = poll;
  }, sp.f);
  await p.screenshot({ path: shotDir + '/sparks_guardrail.png', timeout: 400000 });
}
// ---------------------------------------------------------------- dust on the edge wall
const du = await p.evaluate(() => {
  const g = window.__game;
  let f = g.vehicle.wheels[0].hint + 200, side = 0;
  for (let k = 0; k < 6000 && !side; k++, f++) { if (!g.world.railAt(f, 1) && !g.world.railAt(f + 80, 1)) side = 1; else if (!g.world.railAt(f, -1) && !g.world.railAt(f + 80, -1)) side = -1; }
  g.placeCar(f, 20);
  const steer = side;
  const poll = g.input.poll.bind(g.input);
  g.input.poll = (dt, v) => { const c = poll(dt, v); c.throttle = 0.6; c.steer = steer; return c; };
  for (let i = 0; i < 400; i++) { const ctl = g.input.poll(1 / 60, g.vehicle.speed); g.simulate(1 / 60, ctl); g.updateCarSystems(1 / 60, ctl); let lat = 0; for (const w of g.vehicle.wheels) lat = Math.max(lat, w.lateral * side); if (lat > 5.6) break; }
  let wall = 0; const s0 = g.smoke.emitted ?? null;
  for (let i = 0; i < 70; i++) { g.last = performance.now() - 16.7; g.frame(); for (const c of g.scrapes) if (c.kind === 'wall') wall++; }
  g.input.poll = poll;
  let lat = 0; for (const w of g.vehicle.wheels) lat = Math.max(lat, Math.abs(w.lateral));
  return { wall, lat, smokeN: g.smoke.count ?? (g.smoke.p ? g.smoke.p.length : -1) };
});
ok(du.wall > 0, `invisible edge wall holds the car (wall contacts ${du.wall}, max wheel lateral ${du.lat.toFixed(2)} m)`);
// ---------------------------------------------------------------- drag-to-look returns
const look = await p.evaluate(() => {
  const g = window.__game; g.placeCar(g.vehicle.wheels[0].hint + 50, 0); g.rig.setMode('chase'); g.updateCameraVisibility();
  for (let i = 0; i < 3; i++) { g.last = performance.now() - 16.7; g.frame(); }
  return { canvas: (() => { const r = g.canvas.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })() };
});
await p.mouse.move(look.canvas[0], look.canvas[1]);
await p.mouse.down();
await p.mouse.move(look.canvas[0] + 220, look.canvas[1] - 40, { steps: 8 });
const held = await p.evaluate(() => { const g = window.__game; g.last = performance.now() - 16.7; g.frame(); return { yaw: g.rig.free.yaw, pitch: g.rig.free.pitch }; });
await p.mouse.up();
const back = await p.evaluate(() => {
  const g = window.__game; const ys = [];
  for (let i = 0; i < 150; i++) { g.last = performance.now() - 16.7; g.frame(); if (i % 15 === 0) ys.push(+g.rig.free.yaw.toFixed(3)); }
  return { yaw: g.rig.free.yaw, pitch: g.rig.free.pitch, ys };
});
ok(Math.abs(held.yaw) > 0.4, `dragging on the view turns the camera (yaw ${held.yaw.toFixed(2)} rad)`);
ok(Math.abs(back.yaw) < 0.02 && Math.abs(back.pitch) < 0.02, `released: glides back to centre (yaw ${back.yaw.toFixed(3)}; path ${back.ys.join(' ')})`);
let mono = true; for (let i = 1; i < back.ys.length; i++) if (Math.abs(back.ys[i]) > Math.abs(back.ys[i - 1]) + 1e-3) mono = false;
ok(mono, 'glide back is monotonic (no overshoot)');
// ---------------------------------------------------------------- streaming: bounded memory, no long frames
const st = await p.evaluate(async () => {
  const g = window.__game;
  g.placeCar(g.vehicle.wheels[0].hint + 20, 30);
  g.autopilot = true; g.ai.drift = false; g.ai.maxSpeed = 45;
  const heap = []; const tiles = []; let worst = 0; const slices = [];
  // time the streaming work the game does per frame (terrain + road), over ~8 km at 45 m/s
  const T = g.terrain, R = g.roads;
  const tu = T.update.bind(T), ru = R.update.bind(R);
  let acc = 0;
  T.update = (...a) => { const t0 = performance.now(); const r = tu(...a); acc += performance.now() - t0; return r; };
  R.update = (...a) => { const t0 = performance.now(); const r = ru(...a); acc += performance.now() - t0; return r; };
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < 300; i++) {
      acc = 0;
      const ctl = g.input.poll(1 / 30, g.vehicle.speed); g.simulate(1 / 30, ctl); g.updateCarSystems(1 / 30, ctl);
      const pp = g.vehicle.pos; T.update(pp[0], pp[2], 4, false, 0, 0); R.update(pp[0], pp[2], g.vehicle.wheels[0].hint, 2.5);
      if (k > 0) { worst = Math.max(worst, acc); slices.push(acc); }
    }
    if (window.gc) { window.gc(); window.gc(); }
    heap.push(Math.round(performance.memory.usedJSHeapSize / 1048576)); tiles.push(T.tiles.size);
  }
  T.update = tu; R.update = ru;
  g.autopilot = false;
  slices.sort((a, b) => a - b);
  return { heap, tiles, worst, p95: slices[Math.floor(slices.length * 0.95)], km: (g.vehicle.wheels[0].hint * 2) / 1000, finite: g.stats().finite };
});
const growth = st.heap[st.heap.length - 1] - st.heap[1];
ok(growth < 25, `streaming memory bounded over ${st.km.toFixed(1)} km of road (heap after GC ${st.heap.join(' / ')} MB, growth ${growth} MB; tiles ${st.tiles.join('/')})`);
ok(st.p95 < 12 && st.worst < 60, `streaming work per frame: p95 ${st.p95.toFixed(1)} ms, worst ${st.worst.toFixed(1)} ms (swiftshader CPU; budget p95 < 12, worst < 60)`);
ok(st.finite, 'state finite after the long drive');
ok(errs.length === 0, 'console errors: ' + errs.length + (errs.length ? '\n' + errs.join('\n') : ''));
console.log(fails ? `V4 FEATURES: ${fails} FAILED` : 'V4 FEATURES ALL PASS');
await b.close();
process.exit(fails ? 1 : 0);
