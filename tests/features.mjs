// Feature coverage in a real browser: UI flow, manual gearbox, time attack +
// bests, pause, language, persistence, gamepad, touch pedals, headlights, audio.
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 800, height: 400 }, hasTouch: true });
const p = await ctx.newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 300)); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await p.addInitScript(() => { if (!localStorage.getItem('driftinf.settings.v1')) localStorage.setItem('driftinf.settings.v1', JSON.stringify({ preset: 'custom', seed: 31337, timeOfDay: 'night', lang: 'en', gfx: { resScale: 0.5, drawDist: 500, treeDist: 200, treeDensity: 0.4, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 50, mirrors: false, physicsHz: 120, detail: 0.6 } })); });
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
ok('night headlights on', await p.evaluate(() => { const g = window.__game; g.fastForward(0.3); return g.lightsOn && g.car3d.beams && g.car3d.beams.every(x => x.visible); }));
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
// time attack: autopilot through checkpoints, then time-up -> best saved
await p.evaluate(() => { const g = window.__game; g.ui.hide('pause'); g.startMode('attack'); g.autopilot = true; g.ai.drift = false; g.ai.maxSpeed = 45; });
const ta = await p.evaluate(() => { const g = window.__game; for (let i = 0; i < 80 && g.state === 'playing'; i++) g.fastForward(2); return { state: g.state, cps: g.attack.cpIndex - 1, dist: g.attack.distance, best: JSON.parse(localStorage.getItem('driftinf.best.v1') || 'null') }; });
ok('time attack ends with results + best ' + JSON.stringify(ta), ta.state === 'results' && ta.cps >= 1 && ta.best && ta.best.attackDist > 0);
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
