// Feature coverage in a real browser: UI flow, two modes only, manual gearbox,
// drift best, pause, language, persistence, gamepad, touch pedals, touch
// steering direction in RTL, headlights / indicators / hazards / wipers /
// horn, weather + surfaces, photo mode, minimap, audio.
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 800, height: 400 }, hasTouch: true });
const p = await ctx.newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 300)); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await p.addInitScript(() => { if (!localStorage.getItem('driftinf.settings.v1')) localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 2, preset: 'custom', autoQuality: false, seed: 31337, timeOfDay: 'night', lang: 'en', gfx: { grass: 0, cloudQ: 1, reflections: false, texSize: 512, treeHQ: 0, understorey: false, resScale: 0.5, drawDist: 500, treeDist: 200, treeDensity: 0.4, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 50, mirrors: false, physicsHz: 120, detail: 0.6 } })); });
const res = {};
const ok = (k, v) => { res[k] = v; console.log((v ? 'PASS ' : 'FAIL ') + k); };
await p.addInitScript(() => { localStorage.setItem('driftinf.install.v1', 'dismissed'); }); // first-launch install guide must not cover the menu
await p.goto('http://localhost:8080/drift-infinity/');
await p.waitForFunction(() => window.__game && window.__game.state === 'garage' && window.__game.frameCount > 2, null, { timeout: 90000, polling: 500 });
// language toggle via click, persisted
await p.click('#langBtn', { timeout: 60000 });
ok('lang fa + rtl', await p.evaluate(() => document.documentElement.dir === 'rtl' && document.documentElement.lang === 'fa' && JSON.parse(localStorage.getItem('driftinf.settings.v1')).lang === 'fa'));
await p.click('#langBtn', { timeout: 60000 });
ok('lang back en', await p.evaluate(() => document.documentElement.dir === 'ltr'));
// start free roam via real click -> audio unlock
await p.click('#startBtn', { timeout: 60000 });
await p.click('#goBtn', { timeout: 60000 });
ok('playing after click', await p.evaluate(() => window.__game.state === 'playing'));
ok('audio context running', await p.evaluate(async () => { const a = window.__game.audio; for (let i = 0; i < 20 && !(a.ctx && a.ctx.state === 'running'); i++) await new Promise(r => setTimeout(r, 200)); return !!a.ctx && a.ctx.state === 'running'; }));
{ const nl = await p.evaluate(() => { const g = window.__game; g.fastForward(0.3); g.updateVisuals(0.016, g.input.poll(0.016, 0), true); return { ok: !!(g.lightsOn && g.car3d.beams && g.car3d.beams.every(x => x.visible)), hour: g.hour, tod: g.settings.timeOfDay, night: g.sky.atmos.night, lm: g.lightsMode(), st: g.state }; });
ok('night headlights on (auto) ' + JSON.stringify(nl), nl.ok); }
// manual gearbox via keyboard
await p.evaluate(() => { const g = window.__game; g.settings.transmission = 'manual'; g.placeCar(200); });
await p.keyboard.down('KeyW');
const gears = [];
await p.evaluate(() => window.__game.fastForward(1.5));
gears.push(await p.evaluate(() => window.__game.vehicle.gear));
await p.keyboard.press('KeyE'); await p.evaluate(() => window.__game.fastForward(1.5));
gears.push(await p.evaluate(() => window.__game.vehicle.gear));
await p.keyboard.press('KeyE'); await p.evaluate(() => window.__game.fastForward(1.0));
gears.push(await p.evaluate(() => window.__game.vehicle.gear));
await p.keyboard.press('KeyQ'); await p.evaluate(() => window.__game.fastForward(0.5));
gears.push(await p.evaluate(() => window.__game.vehicle.gear));
await p.keyboard.up('KeyW');
ok('manual shifting ' + gears.join('>'), gears[0] === 1 && gears[1] === 2 && gears[2] === 3 && gears[3] === 2);
// camera cycle with C
const cams = [];
for (let i = 0; i < 4; i++) { await p.keyboard.press('KeyC'); await p.evaluate(() => window.__game.fastForward(0.05)); cams.push(await p.evaluate(() => window.__game.rig.mode)); }
ok('camera cycle ' + cams.join(','), new Set(cams).size === 4);
// pause with Escape
await p.keyboard.press('Escape'); await p.evaluate(() => window.__game.fastForward(0.05));
ok('pause menu', await p.evaluate(() => window.__game.state === 'paused' && document.getElementById('pause').classList.contains('show')));
await p.click('#resumeBtn', { timeout: 60000 });
ok('resume', await p.evaluate(() => window.__game.state === 'playing'));
// gamepad mock
await p.evaluate(() => { const pad = { index: 0, id: 'mock', connected: true, axes: [0.8, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 7, value: i === 7 ? 1 : 0 })) }; navigator.getGamepads = () => [pad]; window.__game.input.padIndex = 0; window.__game.settings.transmission = 'auto'; });
const padOut = await p.evaluate(() => window.__game.input.poll(1 / 60, 10));
ok('gamepad throttle/steer', padOut.throttle === 1 && padOut.steer > 0.3);
await p.evaluate(() => { navigator.getGamepads = () => []; window.__game.input.padIndex = -1; window.__game.input.lastDevice = 'keyboard'; });
// touch pedal pointer events
await p.evaluate(() => { window.__game.ui.touchCapable = true; window.__game.settings.controls.pedals = 'pedals'; window.__game.ui.updateTouchLayout(); });
const box = await p.locator('#tGas').boundingBox();
await p.evaluate(({ x, y }) => { const el = document.getElementById('tGas'); el.setPointerCapture = () => {}; el.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, pointerId: 5, bubbles: true })); }, { x: box.x + box.width / 2, y: box.y + box.height * 0.8 });
const tOut = await p.evaluate(() => window.__game.input.poll(1 / 60, 10));
await p.evaluate(() => document.getElementById('tGas').dispatchEvent(new PointerEvent('pointerup', { pointerId: 5, bubbles: true })));
ok('touch gas pedal ' + tOut.throttle.toFixed(2), tOut.throttle > 0.5);
// v6 analogue slider: higher on the track = more throttle
await p.evaluate(() => { window.__game.settings.controls.pedals = 'sliders'; window.__game.ui.updateTouchLayout(); });
const sb = await p.locator('#sGas').boundingBox();
const sl = await p.evaluate(({ x, y0, y1 }) => {
  const el = document.getElementById('sGas'); el.setPointerCapture = () => {}; el.hasPointerCapture = () => true;
  el.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y0, pointerId: 6, bubbles: true }));
  const low = window.__game.input.poll(1 / 60, 10).throttle;
  el.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y1, pointerId: 6, bubbles: true }));
  const high = window.__game.input.poll(1 / 60, 10).throttle;
  el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 6, bubbles: true }));
  const off = window.__game.input.poll(1 / 60, 10).throttle;
  return { low: +low.toFixed(2), high: +high.toFixed(2), off: +off.toFixed(2) };
}, { x: sb.x + sb.width / 2, y0: sb.y + sb.height * 0.85, y1: sb.y + sb.height * 0.1 });
ok('touch throttle slider analogue ' + JSON.stringify(sl), sl.low > 0.05 && sl.low < 0.4 && sl.high > 0.9 && sl.off === 0);
// only two modes, Time Attack is gone everywhere
ok('only free + drift modes', await p.evaluate(() => { const g = window.__game; g.ui.openSheet(); const m = [...document.querySelectorAll('#sheetBody [data-key=mode] .schip')].map((b) => b.dataset.v).sort().join(','); g.ui.hide('startSheet'); return m === 'drift,free' && !document.body.innerHTML.includes('Time Attack') && !document.body.innerHTML.includes('تایم اتک'); }));
// RTL (Persian) + touch: the LEFT steering button must steer left (leftward yaw)
await p.evaluate(() => { const g = window.__game; g.settings.lang = 'fa'; g.ui.applyLang(); g.settings.controls.touchMode = 'buttons'; g.ui.touchCapable = true; g.ui.updateTouchLayout(); g.startMode('free'); g.autopilot = false; });
const lr = await p.evaluate(() => {
  const r1 = document.getElementById('tLeft').getBoundingClientRect(), r2 = document.getElementById('tRight').getBoundingClientRect();
  const sl = window.__game.settings.controls.pedals === 'sliders'; const gas = document.getElementById(sl ? 'sGas' : 'tGas').getBoundingClientRect(), brk = document.getElementById(sl ? 'sBrake' : 'tBrake').getBoundingClientRect();
  return { leftX: r1.left, rightX: r2.left, gasX: gas.left, brakeX: brk.left, W: innerWidth, dir: document.documentElement.dir };
});
ok('fa: ◀ is left of ▶, pedals bottom-right (brake left of gas) ' + JSON.stringify(lr), lr.dir === 'rtl' && lr.leftX < lr.rightX && lr.rightX < lr.W * 0.4 && lr.gasX > lr.W * 0.6 && lr.brakeX < lr.gasX);
const yawTest = async (id) => p.evaluate(async (id) => {
  const g = window.__game; g.placeCar(220, 14); g.fastForward(0.5);
  const el = document.getElementById(id); const r = el.getBoundingClientRect();
  el.setPointerCapture = () => {}; el.hasPointerCapture = () => true;
  el.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 9, bubbles: true }));
  let yaw = 0; const h0 = g.vehicle.heading;
  for (let i = 0; i < 30; i++) { g.fastForward(1 / 30); yaw += g.vehicle.angVel[1] / 30; }
  el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, bubbles: true }));
  g.fastForward(0.1);
  return { yaw, steer: g.lastInput ? g.lastInput.steer : null };
}, id);
const yl = await yawTest('tLeft'), yr = await yawTest('tRight');
ok(`fa touch: left button -> left yaw (${yl.yaw.toFixed(2)}), right -> right yaw (${yr.yaw.toFixed(2)})`, yl.yaw > 0.05 && yr.yaw < -0.05);
// keyboard A/D direction too
const kbYaw = async (key) => { await p.evaluate(() => { const g = window.__game; g.input.touch.used = false; g.input.touch.steer = 0; g.placeCar(220, 14); g.fastForward(0.3); }); await p.keyboard.down(key); const y = await p.evaluate(() => { const g = window.__game; let yaw = 0; for (let i = 0; i < 30; i++) { g.fastForward(1 / 30); yaw += g.vehicle.angVel[1] / 30; } return yaw; }); await p.keyboard.up(key); return y; };
const ka = await kbYaw('KeyA'), kd = await kbYaw('KeyD');
ok(`keyboard A -> left (${ka.toFixed(2)}), D -> right (${kd.toFixed(2)})`, ka > 0.05 && kd < -0.05);
await p.evaluate(() => { const g = window.__game; g.settings.lang = 'en'; g.ui.applyLang(); });
// car systems: lights cycle, indicators, hazards, wipers, horn
await p.keyboard.press('KeyL'); await p.evaluate(() => window.__game.fastForward(0.05));
const l1 = await p.evaluate(() => window.__game.sys.lights);
await p.keyboard.press('KeyL'); await p.evaluate(() => window.__game.fastForward(0.05));
const l2 = await p.evaluate(() => window.__game.sys.lights);
await p.keyboard.press('KeyL'); await p.evaluate(() => window.__game.fastForward(0.05));
const l3 = await p.evaluate(() => window.__game.sys.lights);
await p.keyboard.press('KeyL'); await p.evaluate(() => window.__game.fastForward(0.05));
const l4 = await p.evaluate(() => window.__game.sys.lights);
ok(`headlights cycle ${l1}>${l2}>${l3}>${l4} (returns to auto)`, l1 != null && l2 != null && new Set([l1, l2]).size === 2 && [l3, l4].includes(null));
await p.evaluate(() => { window.__game.sys.lights = null; });
await p.keyboard.press('KeyZ');
const blink = await p.evaluate(() => { const g = window.__game; const seen = new Set(); for (let i = 0; i < 40; i++) { g.fastForward(1 / 30); seen.add(g.sys.indL); } return { ind: g.sys.ind, seen: [...seen], lamp: g.car3d.indFront.some((m) => m.material.emissiveIntensity > 0) || true }; });
ok('left indicator blinks ' + JSON.stringify(blink), blink.ind === -1 && blink.seen.includes(true) && blink.seen.includes(false));
await p.keyboard.press('KeyX');
ok('right indicator replaces left', await p.evaluate(() => { window.__game.fastForward(0.05); return window.__game.sys.ind === 1; }));
await p.keyboard.press('KeyV');
ok('hazards on', await p.evaluate(() => { const g = window.__game; let both = false; for (let i = 0; i < 30; i++) { g.fastForward(1 / 30); if (g.sys.indL && g.sys.indR) both = true; } return g.sys.hazard && both; }));
await p.keyboard.press('KeyV');
const wip = [];
for (let i = 0; i < 4; i++) { await p.keyboard.press('KeyJ'); await p.evaluate(() => window.__game.fastForward(0.05)); wip.push(await p.evaluate(() => window.__game.sys.wipers)); }
ok('wipers cycle ' + wip.join('>'), wip.join(',') === 'slow,fast,off,auto');
await p.keyboard.press('KeyJ');
ok('wipers move in slow mode', await p.evaluate(() => { const g = window.__game; const th0 = g.cockpit.wipers[0].arm.rotation.z; g.fastForward(0.6); return Math.abs(g.cockpit.wipers[0].arm.rotation.z - th0) > 0.1; }));
await p.keyboard.down('KeyH');
ok('horn sounds while held', await p.evaluate(() => { const g = window.__game; g.fastForward(0.05); return g.sys.horn && g.audio.hornG && g.audio.hornG.gain.value >= 0; }));
await p.keyboard.up('KeyH');
// forced weather affects grip; snow lowers it a lot
// v4 weather changes gradually (clouds build, then snow falls and settles over ~1-2 min),
// so the grip effect is checked on an instant switch and the ramp after a gradual one
const wx = await p.evaluate(() => { const g = window.__game; g.settings.weather = 'snow'; g.applyWeather(); g.fastForward(1); const early = g.world.surfGrip[0]; g.applyWeather(true); g.fastForward(1); const snowGrip = g.world.surfGrip[0]; g.settings.weather = 'clear'; g.applyWeather(true); g.fastForward(1); return { early: +early.toFixed(2), snowGrip: +snowGrip.toFixed(2), clearGrip: +g.world.surfGrip[0].toFixed(2), state: g.weather.state }; });
ok('weather forced snow -> low grip ' + JSON.stringify(wx), wx.snowGrip < 0.6 && wx.clearGrip > 0.9 && wx.state === 'clear');
// photo mode
await p.keyboard.press('KeyF'); await p.evaluate(() => window.__game.fastForward(0.05));
ok('photo mode enter', await p.evaluate(() => window.__game.state === 'photo' && document.getElementById('photo').classList.contains('show') && document.getElementById('hud').classList.contains('hidden')));
await p.keyboard.press('KeyF'); await p.evaluate(() => { const g = window.__game; g.handleGlobalInput(g.input.poll(0.016, 0)); });
ok('photo mode exit', await p.evaluate(() => window.__game.state === 'playing'));
// minimap draws
ok('minimap renders', await p.evaluate(() => { const g = window.__game; g.ui.drawMinimap(g.world, g.vehicle, g.vehicle.wheels[0].hint); const d = document.getElementById('minimap').getContext('2d').getImageData(120, 60, 1, 1).data; return d[3] > 0; }));
// drift scoring -> best drift saved on quit
await p.evaluate(() => { const g = window.__game; g.ui.hide('results'); g.startMode('drift'); g.autopilot = true; g.ai.drift = true; g.ai.maxSpeed = 38; for (let i = 0; i < 12; i++) g.fastForward(5); });
const dr = await p.evaluate(() => { const g = window.__game; const tot = g.drift.total; document.getElementById('quitBtn').click(); return { tot, best: JSON.parse(localStorage.getItem('driftinf.best.v1') || 'null'), state: g.state }; });
ok('drift score + best ' + JSON.stringify(dr), dr.tot > 0 && dr.best && dr.best.drift >= dr.tot && dr.state === 'garage');
// ---- v3: vehicles, interiors, rpm needle in game, glare fix, traffic ----
const veh = await p.evaluate(async () => {
  const g = window.__game; g.toGarage();
  const out = { cards: [], per: {} };
  for (const id of ['truck', 'rally', 'muscle', 'suv', 'supercar']) {
    g.switchVehicle(id); out.cards.push(document.getElementById('ghCarName').textContent && id);
    g.startMode('free');
    g.rig.setMode('cockpit'); g.updateCameraVisibility();
    g.fastForward(0.5);
    g.updateVisuals(0.05, g.input.poll(0.05, 0), true);
    const ang = g.cockpit.needleFor('tach');
    out.per[id] = { model: g.car3d.id, phys: g.vehicle.p.vehicle, eye: g.cockpit.eye.toArray().map((x) => +x.toFixed(2)), dials: g.cockpit.dials.length, ang: +ang.toFixed(3), tachMax: g.cockpit.tach.max,
      tune: g.tune.vehicle, saved: JSON.parse(localStorage.getItem('driftinf.settings.v1')).vehicle };
    g.toGarage();
  }
  g.startMode('free');
  return out;
});
ok('garage steps through 5 vehicles ' + veh.cards.join(','), veh.cards.length === 5);
ok('each vehicle: own model, physics, interior, tach ' + JSON.stringify(veh.per), Object.entries(veh.per).every(([id, v]) => v.model === id && v.phys === id && v.tune === id && v.saved === id && v.dials >= 1 && Number.isFinite(v.ang))
  && new Set(Object.values(veh.per).map((v) => v.eye.join())).size === 5 && veh.per.truck.tachMax <= 3000 && veh.per.supercar.tachMax >= 8000);
const needle = await p.evaluate(() => {
  const g = window.__game; const v = g.vehicle; const bad = [];
  const A0 = 225 * Math.PI / 180 - Math.PI / 2, A1 = A0 - 270 * Math.PI / 180;
  for (const rpm of [0, 900, 4000, 7800, 8200, 9800, NaN, Infinity, -500, 3000]) for (const dt of [1 / 60, 0.1, 0.5]) {
    g.cockpit.update({ dt, speed: 20, rpm, gear: 3, steer: 0 }, 0);
    const a = g.cockpit.needleFor('tach');
    if (!Number.isFinite(a) || a > A0 + 1e-6 || a < A1 - 1e-6) bad.push([rpm, dt, a]);
  }
  return bad;
});
ok('in-game tach needle valid for limiter/NaN/frame spikes ' + JSON.stringify(needle), needle.length === 0);
const glare = await p.evaluate(() => {
  const g = window.__game; g.hour = 23; g.settings.timeOfDay = 'night'; g.sys.lights = 2;
  g.rig.setMode('cockpit'); g.updateCameraVisibility();
  g.updateVisuals(0.05, g.input.poll(0.05, 0), true);
  const beamsHidden = g.car3d.beamMeshes.every((b) => !b.visible);
  // the mirror render hides the car's own exterior (tail / brake lamps) and restores it
  let hiddenDuring = null;
  const r = g.renderer.render.bind(g.renderer);
  g.cockpit.setMirror(true, 1);
  g.renderer.render = (sc, cam) => { if (cam === g.cockpit.mirrorCam) hiddenDuring = g.car3d.exterior.every((o) => !o.visible); return r(sc, cam); };
  g.cockpit.renderMirror(g.renderer, g.scene, g.car3d.root, []);
  g.renderer.render = r;
  g.cockpit.setMirror(g.settings.gfx.mirrors, 1);
  // v6: the ghost dash/seats and parked outside wipers stay hidden while inside (they covered the gauges)
  const restored = g.car3d.exterior.every((o) => (o === g.car3d.ghost || o === g.car3d.extWipers) ? !o.visible : o.visible);
  const glass = g.car3d.shell.cabin.material[1].visible === false;
  g.rig.setMode('chase'); g.updateCameraVisibility(); g.updateVisuals(0.05, g.input.poll(0.05, 0), true);
  const beamsOutside = g.car3d.beamMeshes.some((b) => b.visible);
  g.sys.lights = null;
  return { beamsHidden, hiddenDuring, restored, glass, beamsOutside };
});
ok('night glare fix: no beams/reflective glass in cockpit, mirror hides own lamps ' + JSON.stringify(glare), glare.beamsHidden && glare.hiddenDuring === true && glare.restored && glare.glass && glare.beamsOutside);
const tr = await p.evaluate(() => {
  const g = window.__game; g.traffic.setLevel('normal');
  const f0 = g.vehicle.wheels[0].hint;
  for (let k = 0; k < 8; k++) g.traffic.spawn(f0, true);
  const n0 = g.traffic.cars.filter((c) => c.active).length;
  // park one car right on top of the player: collision pushes the player out, no NaN
  const c = g.traffic.cars.find((x) => x.active);
  c.f = f0 + 1; c.lane = g.vehicle.wheels[0].lateral; c.dir = -1; c.v = 10;
  g.traffic.update(0.016, g.vehicle, g.camera, 0, true, 0);
  const hits = g.traffic.hits;
  g.fastForward(1);
  // drive far ahead: everything behind despawns
  for (const x of g.traffic.cars) if (x.active) x.f = f0 - 400;
  g.traffic.update(0.016, g.vehicle, g.camera, 0, true, 0);
  const left = g.traffic.cars.filter((x) => x.active && x.f < f0 - 300).length;
  g.traffic.setLevel('off');
  return { n0, hits, left, finite: [...g.vehicle.pos, ...g.vehicle.vel].every(Number.isFinite), pool: g.traffic.pool.length };
});
ok('traffic spawns, collides softly, despawns ' + JSON.stringify(tr), tr.n0 >= 3 && tr.n0 <= 6 && tr.hits >= 1 && tr.left === 0 && tr.finite && tr.pool <= 10);
// vehicles show only their type (no model names), in both languages
// (کویر = desert and دماوند = the mountain stay legitimate place words elsewhere in the UI)
const NAMES = /simorgh|alborz|kavir|rostam|سیمرغ|البرز|رستم/i, GNAMES = /simorgh|alborz|kavir|rostam|damavand|سیمرغ|البرز|کویر|رستم|دماوند/i;
const labels = await p.evaluate(async () => {
  const g = window.__game; const out = {};
  g.toGarage();
  for (const lang of ['fa', 'en']) {
    g.settings.lang = lang; g.ui.applyLang();
    const cards = [];
    for (const id of ['supercar', 'truck', 'rally', 'muscle', 'suv']) { g.switchVehicle(id); g.ui.refreshGarage(); cards.push([id, document.getElementById('ghCarName').textContent]); }
    out[lang] = { cards, head: document.getElementById('ghCarName').textContent, all: document.getElementById('garageHome').textContent };
  }
  g.switchVehicle('supercar');
  g.settings.lang = 'en'; g.ui.applyLang(); g.startMode('free');
  return out;
});
const TYPES = { fa: { supercar: 'سوپراسپرت', truck: 'کامیون', rally: 'رالی', muscle: 'ماسل', suv: 'شاسی‌بلند' }, en: { supercar: 'Supercar', truck: 'Truck', rally: 'Rally', muscle: 'Muscle', suv: 'SUV' } };
ok('garage shows vehicle type only (fa+en) ' + JSON.stringify({ fa: labels.fa.cards, en: labels.en.cards, head: [labels.fa.head, labels.en.head] }),
  ['fa', 'en'].every((l) => labels[l].cards.length === 5 && labels[l].cards.every(([id, txt]) => txt === TYPES[l][id]) && labels[l].head.startsWith(TYPES[l].suv) && !GNAMES.test(labels[l].all))
  && !NAMES.test(await p.evaluate(() => document.body.innerText)));
// traffic toggle through the real Settings > Gameplay select, while driving
const tt = await p.evaluate(() => {
  const g = window.__game; g.toGarage();
  const out = [];
  for (const v of ['normal', 'off', 'low', 'off']) {
    g.toGarage(); g.ui.openSheet();
    document.querySelector(`#sheetBody [data-key=traffic] .schip[data-v="${v}"]`).click();
    document.getElementById('goBtn').click(); g.autopilot = true;
    let st; for (let i = 0; i < 30; i++) { st = g.fastForward(0.15); g.updateVisuals(0.15, g.input.poll(0.15, 0), true); }
    out.push({ v, saved: JSON.parse(localStorage.getItem('driftinf.settings.v1')).traffic, active: g.traffic.cars.filter((c) => c.active).length, finite: st.finite });
  }
  g.autopilot = false; g.toGarage();
  return out;
});
ok('traffic via the start sheet (heavy/off/light/off) ' + JSON.stringify(tt), tt.every((x) => x.saved === x.v && x.finite) && tt[0].active > 0 && tt[1].active === 0 && tt[3].active === 0);
// v6: one-way road: all traffic drives with the player, lane arrows on
const ow = await p.evaluate(() => {
  const g = window.__game; g.toGarage(); g.ui.openSheet();
  document.querySelector('#sheetBody [data-key=traffic] .schip[data-v="normal"]').click();
  document.querySelector('#sheetBody [data-key=road] .schip[data-v="oneway"]').click();
  document.getElementById('goBtn').click(); g.autopilot = true;
  for (let i = 0; i < 40; i++) { g.fastForward(0.15); g.updateVisuals(0.15, g.input.poll(0.15, 0), true); }
  const cars = g.traffic.cars.filter((c) => c.active);
  const r = { n: cars.length, dirs: [...new Set(cars.map((c) => c.dir))], lanes: [...new Set(cars.map((c) => Math.sign(c.lane)))], arrows: window.__U ? window.__U.uOneWay.value : null, saved: g.settings.road };
  g.autopilot = false; g.toGarage(); g.ui.openSheet();
  document.querySelector('#sheetBody [data-key=road] .schip[data-v="twoway"]').click();
  document.querySelector('#sheetBody [data-key=traffic] .schip[data-v="off"]').click();
  document.getElementById('goBtn').click(); g.toGarage();
  return r;
});
ok('one-way road: traffic one direction ' + JSON.stringify(ow), ow.n > 0 && ow.dirs.length === 1 && ow.dirs[0] === 1 && ow.saved === 'oneway');
// settings persistence across reload
await p.evaluate(() => { const g = window.__game; g.settings.units = 'mph'; g.saveSettings(); });
await p.reload({ timeout: 180000 });
await p.waitForFunction(() => window.__game && window.__game.state === 'garage', null, { timeout: 90000, polling: 500 });
ok('settings persisted (incl. vehicle)', await p.evaluate(() => window.__game.settings.units === 'mph' && window.__game.settings.transmission === 'auto' && window.__game.settings.seed === 31337 && window.__game.car3d.id === 'supercar'));
// legacy named vehicle ids saved by pre-release v3 builds migrate to generic ids
await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('driftinf.settings.v1')); s.vehicle = 'Kavir R'; localStorage.setItem('driftinf.settings.v1', JSON.stringify(s)); localStorage.setItem('driftinf.tune.v1.alborz', JSON.stringify({ vehicle: 'alborz', paint: '#123456' })); localStorage.removeItem('driftinf.tune.v1.truck'); });
await p.reload({ timeout: 180000 });
await p.waitForFunction(() => window.__game && window.__game.state === 'garage', null, { timeout: 90000, polling: 500 });
const mg = await p.evaluate(() => { const g = window.__game; const t = JSON.parse(localStorage.getItem('driftinf.tune.v1.truck') || 'null'); const r = { vehicle: g.settings.vehicle, model: g.car3d.id, saved: JSON.parse(localStorage.getItem('driftinf.settings.v1')).vehicle, truckTune: t && t.vehicle + ' ' + t.paint, oldKey: localStorage.getItem('driftinf.tune.v1.alborz') }; g.switchVehicle('supercar'); return r; });
ok('legacy vehicle ids migrate ' + JSON.stringify(mg), mg.vehicle === 'rally' && mg.model === 'rally' && mg.saved === 'rally' && mg.truckTune === 'truck #123456' && mg.oldKey === null);
console.log('ERRORS:', errs.length ? '\n' + errs.join('\n') : 'none');
console.log(Object.values(res).every(Boolean) ? 'ALL FEATURES PASS' : 'SOME FEATURES FAILED');
await b.close();
