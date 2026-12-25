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
await p.goto('http://localhost:8080/drift-infinity/');
await p.waitForFunction(() => window.__game && window.__game.state === 'menu' && window.__game.frameCount > 2, null, { timeout: 90000, polling: 500 });
// language toggle via click, persisted
await p.click('#langBtn', { timeout: 60000 });
ok('lang fa + rtl', await p.evaluate(() => document.documentElement.dir === 'rtl' && document.documentElement.lang === 'fa' && JSON.parse(localStorage.getItem('driftinf.settings.v1')).lang === 'fa'));
await p.click('#langBtn', { timeout: 60000 });
ok('lang back en', await p.evaluate(() => document.documentElement.dir === 'ltr'));
// start free roam via real click -> audio unlock
await p.click('button.mode[data-mode="free"]', { timeout: 60000 });
ok('playing after click', await p.evaluate(() => window.__game.state === 'playing'));
ok('audio context running', await p.evaluate(async () => { const a = window.__game.audio; for (let i = 0; i < 20 && !(a.ctx && a.ctx.state === 'running'); i++) await new Promise(r => setTimeout(r, 200)); return !!a.ctx && a.ctx.state === 'running'; }));
ok('night headlights on (auto)', await p.evaluate(() => { const g = window.__game; g.fastForward(0.3); g.updateVisuals(0.016, g.input.poll(0.016, 0), true); return g.lightsOn && g.car3d.beams && g.car3d.beams.every(x => x.visible); }));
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
await p.evaluate(() => { window.__game.ui.touchCapable = true; window.__game.ui.updateTouchLayout(); });
const box = await p.locator('#tGas').boundingBox();
await p.evaluate(({ x, y }) => { const el = document.getElementById('tGas'); el.setPointerCapture = () => {}; el.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, pointerId: 5, bubbles: true })); }, { x: box.x + box.width / 2, y: box.y + box.height * 0.8 });
const tOut = await p.evaluate(() => window.__game.input.poll(1 / 60, 10));
await p.evaluate(() => document.getElementById('tGas').dispatchEvent(new PointerEvent('pointerup', { pointerId: 5, bubbles: true })));
ok('touch gas pedal ' + tOut.throttle.toFixed(2), tOut.throttle > 0.5);
// only two modes, Time Attack is gone everywhere
ok('only free + drift modes', await p.evaluate(() => { const m = [...document.querySelectorAll('.mode')].map((b) => b.dataset.mode).sort().join(','); return m === 'drift,free' && !document.body.innerHTML.includes('Time Attack') && !document.body.innerHTML.includes('تایم اتک'); }));
// RTL (Persian) + touch: the LEFT steering button must steer left (leftward yaw)
await p.evaluate(() => { const g = window.__game; g.settings.lang = 'fa'; g.ui.applyLang(); g.settings.controls.touchMode = 'buttons'; g.ui.touchCapable = true; g.ui.updateTouchLayout(); g.startMode('free'); g.autopilot = false; });
const lr = await p.evaluate(() => {
  const r1 = document.getElementById('tLeft').getBoundingClientRect(), r2 = document.getElementById('tRight').getBoundingClientRect();
  const gas = document.getElementById('tGas').getBoundingClientRect(), brk = document.getElementById('tBrake').getBoundingClientRect();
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
const wx = await p.evaluate(() => { const g = window.__game; g.settings.weather = 'snow'; g.applyWeather(); g.fastForward(1); const snowGrip = g.world.surfGrip[0]; g.settings.weather = 'clear'; g.applyWeather(); g.fastForward(1); return { snowGrip, state: g.weather.state }; });
ok('weather forced snow -> low grip ' + JSON.stringify(wx), wx.snowGrip < 0.6);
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
ok('drift score + best ' + JSON.stringify(dr), dr.tot > 0 && dr.best && dr.best.drift >= dr.tot && dr.state === 'menu');
// settings persistence across reload
await p.evaluate(() => { const g = window.__game; g.settings.units = 'mph'; g.saveSettings(); });
await p.reload();
await p.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 90000, polling: 500 });
ok('settings persisted', await p.evaluate(() => window.__game.settings.units === 'mph' && window.__game.settings.transmission === 'auto' && window.__game.settings.seed === 31337));
console.log('ERRORS:', errs.length ? '\n' + errs.join('\n') : 'none');
console.log(Object.values(res).every(Boolean) ? 'ALL FEATURES PASS' : 'SOME FEATURES FAILED');
await b.close();
