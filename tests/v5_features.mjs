// v5 feature checks (node tests/v5_features.mjs):
//  1 device defaults: iPhone + Android -> Low (low-memory Android -> Battery), desktop -> Medium,
//    v5.1 sharper: phones on Low render >= 1.5 px per CSS px, desktop Medium native; never High automatically
//  2 settings v4 -> v5 migration (auto High on a phone drops to Low; named preset picks v5 values;
//    custom keeps its values + gains the new fields)
//  3 Battery preset compiles the cheap shader path (program cache key -q0), no shadows/post/mirror
//  4 (v5.1) the boost feature is gone: no N2O button / HUD bar / N binding; unknown old key
//    bindings and gfx flags are dropped on load
//  5 adaptive quality (v5.1): a slow run first drops effects (resolution untouched), resolution only
//    as the last steps (floor 0.8 on High/Ultra), climbs back after sustained headroom, no oscillation;
//    Auto quality off = no changes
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
  await p.waitForFunction(() => window.__game && window.__game.state === 'garage' && window.__game.frameCount > 1, null, { timeout: 300000, polling: 500 });
  return { ctx, p };
}
const S = (g) => ({ preset: g.settings.preset, gfx: g.settings.gfx, pr: g.renderer.getPixelRatio(), v: g.settings.v });

// 1 device defaults
for (const [name, dev, init, want] of [['iPhone', IPHONE, null, 'low'], ['Android', ANDROID, null, 'low'], ['Android 2 GB', ANDROID, { k: 'deviceMemory', v: 2 }, 'battery'], ['desktop', DESK, null, 'medium']]) {
  const { ctx, p } = await open(dev, null, init);
  const r = await p.evaluate(() => { const g = window.__game; return { preset: g.settings.preset, pr: g.renderer.getPixelRatio(), res: g.settings.gfx.resScale, cap: g.settings.gfx.dprCap, traffic: g.settings.traffic }; });
  const prOk = Math.abs(r.pr - Math.min(dev.deviceScaleFactor, r.cap) * r.res) < 1e-6 && (want !== 'low' || r.pr >= 1.5) && (want !== 'medium' || r.pr >= 1);
  check(`default preset ${name}`, r.preset === want && prOk, JSON.stringify(r));
  await ctx.close();
}

// 2 migration
{
  const { ctx, p } = await open(IPHONE, { v: 4, preset: 'high', autoQuality: true, lang: 'en', seed: 4242, traffic: 'low' });
  const r = await p.evaluate(() => { const g = window.__game; return { preset: g.settings.preset, v: g.settings.v, shaderQ: g.settings.gfx.shaderQ, saved: JSON.parse(localStorage.getItem('driftinf.settings.v1')).v }; });
  check('v4 auto High on a phone migrates to Low (v6)', r.preset === 'low' && r.v >= 6 && r.shaderQ === 1 && r.saved >= 6, JSON.stringify(r));
  await ctx.close();
}
{
  const { ctx, p } = await open(DESK, { v: 4, preset: 'custom', autoQuality: false, lang: 'en', seed: 4242, keys: { boost: ['KeyN'] }, gfx: { flameGlow: true, resScale: 0.66, drawDist: 700, treeDist: 400, treeDensity: 0.5, shadows: false, post: true, bloom: true, detail: 1, physicsHz: 180, particles: 90, grass: 1 } });
  const r = await p.evaluate(() => { const g = window.__game.settings; return { preset: g.preset, res: g.gfx.resScale, dd: g.gfx.drawDist, cap: g.gfx.dprCap, q: g.gfx.shaderQ, nb: g.gfx.flameGlow, mr: g.gfx.mirrorRate, nk: g.keys.boost, saved: localStorage.getItem('driftinf.settings.v1') }; });
  check('custom settings keep values + gain v5 fields, unknown old fields dropped', r.preset === 'custom' && r.res === 0.66 && r.dd === 700 && r.cap === 1.5 && r.q === 2 && r.nb === undefined && r.nk === undefined && !/flameGlow|boost/.test(r.saved) && r.mr !== undefined, JSON.stringify({ ...r, saved: undefined }));
  await ctx.close();
}

// 3 battery preset + 4 boost removed + 6 toggles (desktop, then touch)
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
  // v5.1: the boost feature is gone (HUD, touch, key map, help text)
  const nn = await p.evaluate(() => ({ keyN: Object.values(window.__game.settings.keys).some((k) => k.includes('KeyN')), txt: /N2O|\bN (hold)|View\/Select/.test(document.documentElement.innerHTML + JSON.stringify(window.__game.ui && Object.keys(window.__game.settings))) }));
  check('boost removed: no N binding / N2O button / help text', !nn.keyN && !nn.txt, JSON.stringify(nn));
  // settings toggles (en) + fa labels
  const t = await p.evaluate(async () => {
    const g = window.__game; g.pause(); g.ui.setTab = 'graphics'; g.ui.openSettings();
    await new Promise((r) => setTimeout(r, 300));
    const txt = document.body.innerText;
    const en = ['Battery saver', 'Clear-coat car paint', 'Car reflection on wet road', 'Sun rays', 'Motion blur', 'Auto quality', 'Resolution'].filter((w) => !txt.includes(w));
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
    for (let k = 0; k < 10; k++) { g.last = performance.now() - 33; g.frame(); }
    const res = { boostBtn: /N2O/.test(document.getElementById('touch') ? document.getElementById('touch').innerHTML : ''), wx: document.getElementById('wxIcon').innerHTML.includes('M15.5'), dir: document.documentElement.dir };
    return res;
  });
  check('touch HUD (fa): no N2O button, moon icon on a clear night', !r.boostBtn && r.wx && r.dir === 'rtl', JSON.stringify(r));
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
    const lvlEarly = g.aq.level, scaleEarly = g.dynScale, fxCut = !!(g.aqCut && g.aqCut.fx);
    run(24, 12); // keeps failing: the resolution steps come last
    const lvl = g.aq.level, scale = g.dynScale;
    const mid = run(57, 6); // good but not great: no climb, no drop
    const good = run(60, 7.5); // sustained headroom: climbs one step
    const climbedScale = g.dynScale;
    g.settings.preset = 'high'; const hiFloor = Math.min(...g.aqRes()); g.settings.preset = 'medium';
    g.settings.autoQuality = false; run(20, 3); const offLevel = g.aq.level, offScale = g.dynScale; g.settings.autoQuality = true;
    return { firstStep, changes, lvlEarly, scaleEarly, fxCut, lvl, scale, midStable: mid.every((l) => l === lvl), climbed: good[good.length - 1] === lvl - 1, climbedScale, hiFloor, offLevel, offScale };
  });
  check('adaptive quality: first step < 1 s, effects before resolution, spaced, res last + climbs back, High floor 0.8, off = no change', r.firstStep > 0 && r.firstStep < 1 && r.changes >= 2 && r.changes <= 4 && r.scaleEarly === 1 && r.fxCut && r.scale < 1 && r.scale >= 0.7 && r.midStable && r.climbed && r.climbedScale > r.scale && r.hiFloor >= 0.8 && r.offLevel === 0 && r.offScale === 1, JSON.stringify(r));
  await ctx.close();
}

check('0 console errors', errs.length === 0, errs.slice(0, 5).join(' | '));
await b.close();
console.log(failures ? `${failures} FAILED` : 'V5 FEATURES ALL PASS');
process.exit(failures ? 1 : 0);
