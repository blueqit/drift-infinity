// v5 feature checks (node tests/v5_features.mjs):
//  1 device defaults: iPhone + Android -> Low (low-memory Android -> Battery), desktop -> Medium,
//    phone DPR capped (<= 1.5 x resScale), never High automatically
//  2 settings v4 -> v5 migration (auto High on a phone drops to Low; named preset picks v5 values;
//    custom keeps its values + gains the new fields)
//  3 Battery preset compiles the cheap shader path (program cache key -q0), no shadows/post/mirror
//  4 nitro: N key held -> boost + bar drains + flame visible + HUD bar; released -> recharges;
//    touch button works; fa/en labels
//  5 adaptive quality: a slow run steps resolution down within ~1 s, one step per FPS window,
//    climbs back only after sustained headroom, no oscillation
//  6 graphics toggles for the new effects are in Settings (fa + en), moon icon on clear nights
//  0 console errors everywhere
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const URL = 'http://localhost:8080/' + (process.env.APP || 'drift-infinity') + '/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failures = 0; const errs = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const IPHONE = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' };
const ANDROID = { viewport: { width: 915, height: 412 }, deviceScaleFactor: 2.625, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36' };
const DESK = { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 };
async function open(dev, settings, init) {
  const ctx = await b.newContext(dev);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  await p.addInitScript(([s, init]) => {
    localStorage.setItem('driftinf.install.v1', 'dismissed');
    if (s && !sessionStorage.getItem('seeded')) { localStorage.setItem('driftinf.settings.v1', JSON.stringify(s)); sessionStorage.setItem('seeded', '1'); }
    // the sandbox has few cores: present a typical 8-core device unless the case overrides it
    try { Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 }); } catch (e) { /* ignore */ }
    if (init) { try { Object.defineProperty(navigator, init.k, { get: () => init.v }); } catch (e) { /* ignore */ } }
  }, [settings, init]);
  await p.goto(URL);
  await p.waitForFunction(() => window.__game && window.__game.state === 'menu' && window.__game.frameCount > 1, null, { timeout: 300000, polling: 500 });
  return { ctx, p };
}
const S = (g) => ({ preset: g.settings.preset, gfx: g.settings.gfx, pr: g.renderer.getPixelRatio(), v: g.settings.v });

// 1 device defaults
for (const [name, dev, init, want] of [['iPhone', IPHONE, null, 'low'], ['Android', ANDROID, null, 'low'], ['Android 2 GB', ANDROID, { k: 'deviceMemory', v: 2 }, 'battery'], ['desktop', DESK, null, 'medium']]) {
  const { ctx, p } = await open(dev, null, init);
  const r = await p.evaluate(() => { const g = window.__game; return { preset: g.settings.preset, pr: g.renderer.getPixelRatio(), res: g.settings.gfx.resScale, cap: g.settings.gfx.dprCap, traffic: g.settings.traffic }; });
  const prOk = r.pr <= Math.min(dev.deviceScaleFactor, r.cap) * r.res + 1e-6;
  check(`default preset ${name}`, r.preset === want && prOk, JSON.stringify(r));
  await ctx.close();
}

// 2 migration
{
  const { ctx, p } = await open(IPHONE, { v: 4, preset: 'high', autoQuality: true, lang: 'en', seed: 4242, traffic: 'low' });
  const r = await p.evaluate(() => { const g = window.__game; return { preset: g.settings.preset, v: g.settings.v, shaderQ: g.settings.gfx.shaderQ, saved: JSON.parse(localStorage.getItem('driftinf.settings.v1')).v }; });
  check('v4 auto High on a phone migrates to Low (v5)', r.preset === 'low' && r.v === 5 && r.shaderQ === 1 && r.saved === 5, JSON.stringify(r));
  await ctx.close();
}
{
  const { ctx, p } = await open(DESK, { v: 4, preset: 'custom', autoQuality: false, lang: 'en', seed: 4242, gfx: { resScale: 0.66, drawDist: 700, treeDist: 400, treeDensity: 0.5, shadows: false, post: true, bloom: true, detail: 1, physicsHz: 180, particles: 90, grass: 1 } });
  const r = await p.evaluate(() => { const g = window.__game.settings; return { preset: g.preset, res: g.gfx.resScale, dd: g.gfx.drawDist, cap: g.gfx.dprCap, q: g.gfx.shaderQ, nb: g.gfx.nitroBloom, mr: g.gfx.mirrorRate }; });
  check('custom settings keep values + gain v5 fields', r.preset === 'custom' && r.res === 0.66 && r.dd === 700 && r.cap === 1.5 && r.q === 2 && r.nb !== undefined && r.mr !== undefined, JSON.stringify(r));
  await ctx.close();
}

// 3 battery preset + 4 nitro + 6 toggles (desktop, then touch)
{
  const { ctx, p } = await open(DESK, { v: 5, preset: 'battery', autoQuality: false, lang: 'en', seed: 4242, timeOfDay: 'day', weather: 'clear', traffic: 'off' });
  const r = await p.evaluate(() => {
    const g = window.__game;
    g.startMode('free'); g.debugTeleport(0, 300, 0);
    g.renderer.setAnimationLoop(null);
    for (let k = 0; k < 4; k++) { g.last = performance.now() - 16.7; g.frame(); }
    const keys = g.renderer.info.programs.map((pr) => pr.cacheKey || '');
    const terr = g.terrain && g.terrain.material;
    return { q0: keys.some((k) => /di-[a-z0-9]+-q0/.test(k)), q2: keys.some((k) => /di-[a-z0-9]+-q2/.test(k)), shadows: g.renderer.shadowMap.enabled, post: g.post.enabled, mirror: !!g.cockpit.mirrorRT, pr: g.renderer.getPixelRatio(), calls: g.renderer.info.render.calls };
  });
  check('Battery preset: cheap shader path, no shadows/post/mirror', r.q0 && !r.q2 && !r.shadows && !r.post && !r.mirror, JSON.stringify(r));
  // nitro by keyboard
  const n = await p.evaluate(async () => {
    const g = window.__game, v = g.vehicle;
    const step = (n) => { for (let k = 0; k < n; k++) { g.last = performance.now() - 33; g.frame(); } };
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' }));
    for (let k = 0; k < 60; k++) { v.step(1 / 120, { throttle: 1 }, { auto: true }); }
    // physics up to speed fast (render only a few frames)
    while (v.forwardSpeed < 22) for (let k = 0; k < 120; k++) v.step(1 / 120, { throttle: 1 }, { auto: true, tcs: true });
    step(2);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN', key: 'n' }));
    step(12);
    const on = { on: v.nitroOn, k: v.nitroK, bar: v.nitro, flame: g.car3d.flame.visible, fill: document.getElementById('nitroFill').style.transform, cls: document.getElementById('nitroFill').classList.contains('on') };
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyN', key: 'n' }));
    step(30); // the flame fades out over ~0.6 s
    const off = { on: v.nitroOn, bar: v.nitro, flame: g.car3d.flame.visible };
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w' }));
    return { on, off };
  });
  check('nitro: N held boosts, drains, flame + HUD bar', n.on.on && n.on.k > 0.5 && n.on.bar < 1 && n.on.flame && n.on.cls && /scaleX\(0\.9/.test(n.on.fill), JSON.stringify(n.on));
  check('nitro: released -> off, recharging, flame hidden', !n.off.on && !n.off.flame && n.off.bar > n.on.bar, JSON.stringify(n.off));
  // settings toggles (en) + fa labels
  const t = await p.evaluate(async () => {
    const g = window.__game; g.pause(); g.ui.setTab = 'graphics'; g.ui.openSettings();
    await new Promise((r) => setTimeout(r, 300));
    const txt = document.body.innerText;
    const en = ['Battery saver', 'Clear-coat car paint', 'Car reflection on wet road', 'Sun rays', 'Motion blur', 'Nitro flame glow'].filter((w) => !txt.includes(w));
    return { missing: en, sel: [...document.querySelectorAll('select[data-preset] option')].map((o) => o.value) };
  });
  check('Settings show the v5 graphics toggles + Battery preset (en)', !t.missing.length && t.sel[0] === 'battery', JSON.stringify(t));
  await ctx.close();
}
{
  const { ctx, p } = await open(IPHONE, { v: 5, preset: 'low', autoQuality: false, lang: 'fa', seed: 4242, timeOfDay: 'night', weather: 'clear', traffic: 'off' });
  const r = await p.evaluate(async () => {
    const g = window.__game, v = g.vehicle;
    g.startMode('free'); g.debugTeleport(0, 300, 0); g.hour = 23; g.hourTarget = 23;
    g.renderer.setAnimationLoop(null);
    while (v.forwardSpeed < 22) for (let k = 0; k < 120; k++) v.step(1 / 120, { throttle: 1 }, { auto: true, tcs: true });
    const btn = document.getElementById('tNitro'); const rc = btn.getBoundingClientRect();
    const ev = (type) => btn.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, clientX: rc.x + 5, clientY: rc.y + 5, isPrimary: true, pointerType: 'touch' }));
    const gas = document.getElementById('tGas'); const rg = gas.getBoundingClientRect();
    gas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 8, clientX: rg.x + rg.width / 2, clientY: rg.y + rg.height * 0.8, pointerType: 'touch' }));
    ev('pointerdown');
    for (let k = 0; k < 10; k++) { g.last = performance.now() - 33; g.frame(); }
    const res = { on: v.nitroOn, label: btn.innerText.trim(), visible: rc.width > 30 && rc.height > 30, wx: document.getElementById('wxIcon').innerHTML.includes('M15.5'), dir: document.documentElement.dir };
    ev('pointerup');
    return res;
  });
  check('touch nitro button (fa «نیترو»), moon icon on a clear night', r.on && r.label === 'نیترو' && r.visible && r.wx && r.dir === 'rtl', JSON.stringify(r));
  await ctx.close();
}

// 5 adaptive quality (fake slow FPS readings, real ladder + timing)
{
  const { ctx, p } = await open(DESK, { v: 5, preset: 'medium', autoQuality: true, lang: 'en', seed: 4242, traffic: 'off' });
  const r = await p.evaluate(() => {
    const g = window.__game;
    g.startMode('free'); g.debugTeleport(0, 300, 0); g.renderer.setAnimationLoop(null);
    g.playTime = 10;
    const run = (fps, secs) => { const out = []; for (let t = 0; t < secs; t += 1 / 30) { g.fpsAvg = fps; g.adaptiveQuality(1 / 30); out.push(g.aq.level); } return out; };
    const slow = run(24, 1.0); // 24 fps for 1 s
    const firstStep = slow.findIndex((l) => l > 0) / 30;
    const slow2 = run(24, 1.2); // keep slow: steps spaced by the cooldown
    const steps = [...slow, ...slow2]; let changes = 0; for (let i = 1; i < steps.length; i++) if (steps[i] !== steps[i - 1]) changes++;
    const lvl = g.aq.level, scale = g.dynScale;
    const mid = run(57, 6); // good but not great: no climb, no drop
    const good = run(60, 9.5); // sustained headroom: climbs one step
    return { firstStep, changes, lvl, scale, midStable: mid.every((l) => l === lvl), climbed: good[good.length - 1] === lvl - 1 };
  });
  check('adaptive quality: first step < 1 s, resolution first, spaced, no oscillation', r.firstStep > 0 && r.firstStep < 1 && r.changes >= 2 && r.changes <= 4 && r.scale < 1 && r.midStable && r.climbed, JSON.stringify(r));
  await ctx.close();
}

check('0 console errors', errs.length === 0, errs.slice(0, 5).join(' | '));
await b.close();
console.log(failures ? `${failures} FAILED` : 'V5 FEATURES ALL PASS');
process.exit(failures ? 1 : 0);
