// Device matrix UI test: desktop (1920x1080, keyboard) and phone (844x390
// landscape / 390x844 portrait, real touch events, DPR 3, iPhone UA) in fa + en.
// Checks menu, settings tabs, about, garage, both modes, pause, touch controls
// (steer direction, pedals, horn, indicators, hazards, wipers, lights),
// orientation overlay, safe-area insets, text overflow / overlap, console errors.
// usage: node tests/devices.mjs <desktop|landscape|portrait> <fa|en> [shotDir|''] [ui|game|game2|all]
// (phases exist because software WebGL is slow; 'all' runs everything)
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const [dev = 'desktop', lang = 'en', shotDir = '', phase = 'all'] = process.argv.slice(2);
const UI = phase === 'ui' || phase === 'all', GAME = phase === 'game' || phase === 'all', GAME2 = phase === 'game2' || phase === 'all';
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  landscape: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, userAgent: IPHONE_UA },
  portrait: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, userAgent: IPHONE_UA },
}[dev];
const touch = !!DEV.hasTouch;
// iPhone 14 safe areas (notch side + home indicator)
const SAFE = dev === 'landscape' ? { top: 0, bottom: 21, left: 47, right: 47 } : dev === 'portrait' ? { top: 47, bottom: 34, left: 0, right: 0 } : null;

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext(DEV);
const p = await ctx.newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 300)); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('requestfailed', (r) => errs.push('requestfailed: ' + r.url()));
const cdp = await ctx.newCDPSession(p);
let safeEmulated = false;
if (SAFE) {
  try { await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: SAFE }); safeEmulated = true; } catch (e) { /* older chromium */ }
}
// light graphics so swiftshader keeps up; a fresh profile otherwise
await p.addInitScript((lang) => {
  if (sessionStorage.getItem('devtest')) return; sessionStorage.setItem('devtest', '1');
  localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 2, preset: 'custom', autoQuality: false, lang, seed: 4242, timeOfDay: 'day', weather: 'clear',
    gfx: { grass: 0, cloudQ: 1, reflections: false, texSize: 512, treeHQ: 0, understorey: false, resScale: 0.35, drawDist: 500, treeDist: 220, treeDensity: 0.4, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 60, mirrors: false, physicsHz: 120, detail: 0.5 } }));
}, lang);

// rotate the emulated safe-area insets together with the viewport
const SAFE_L = { top: 0, bottom: 21, left: 47, right: 47 }, SAFE_P = { top: 47, bottom: 34, left: 0, right: 0 };
let SAFE_NOW = SAFE;
const setView = async (v) => {
  // the game enters fullscreen on start (mobile); leave it first (a request may still be in flight)
  for (let k = 0; ; k++) {
    await p.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen().catch(() => {}); });
    await p.waitForTimeout(300);
    try { await p.setViewportSize(v); break; } catch (e) { if (k > 8) throw e; }
  }
  if (SAFE && safeEmulated) { SAFE_NOW = v.width > v.height ? SAFE_L : SAFE_P; await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: SAFE_NOW }); }
};
const res = [];
const ok = (name, cond, info = '') => { res.push({ name, ok: !!cond }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (info ? ' ' + info : '')); };

// ---- layout audit of everything visible inside a root ----
const audit = (rootSel, label) => p.evaluate(({ rootSel, safe, label }) => {
  const root = document.querySelector(rootSel);
  const W = innerWidth, H = innerHeight;
  const issues = [];
  const vis = (el) => { const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const visibleChain = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; } return true; };
  const hasText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const els = [...root.querySelectorAll('*')].filter((el) => visibleChain(el) && vis(el) && !el.closest('svg') && el.tagName !== 'svg');
  const targets = els.filter((el) => hasText(el) || ['BUTTON', 'INPUT', 'SELECT'].includes(el.tagName) || el.classList.contains('pedal') || el.classList.contains('ibtn'));
  // inside a scroll container? then clipping by the container is fine
  const scroller = (el) => { for (let e = el.parentElement; e && e !== root.parentElement; e = e.parentElement) { const cs = getComputedStyle(e); if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1)) return e; } return null; };
  for (const el of targets) {
    const r = el.getBoundingClientRect();
    const name = (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '')) + ' "' + (el.textContent || '').trim().slice(0, 18) + '"';
    const sc = scroller(el);
    if (!sc) {
      if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) issues.push('offscreen ' + name + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round));
      const interactive = ['BUTTON', 'INPUT', 'SELECT'].includes(el.tagName) || el.classList.contains('pedal');
      if (safe && interactive && (r.left < safe.left - 1 || r.right > W - safe.right + 1 || r.top < safe.top - 1 || r.bottom > H - safe.bottom + 1)) issues.push('unsafe-area ' + name + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round));
    } else {
      const sr = sc.getBoundingClientRect();
      // a horizontal strip (category tabs, chips) may clip its items: it scrolls sideways
      const hScroll = /(auto|scroll)/.test(getComputedStyle(sc).overflowX) && sc.scrollWidth > sc.clientWidth + 1;
      if (!hScroll && (r.left < sr.left - 1 || r.right > sr.right + 1)) issues.push('h-clipped-in-scroller ' + name);
    }
    if (hasText(el)) {
      const cs = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && cs.overflowX !== 'visible') issues.push('text-clipped ' + name + ` ${el.scrollWidth}>${el.clientWidth}`);
      // text wider than its own box spilling out (overflow visible)
      const range = document.createRange(); range.selectNodeContents(el); const tr = range.getBoundingClientRect();
      if (tr.width > r.width + 3 && cs.whiteSpace !== 'normal') issues.push('text-spill ' + name + ` ${Math.round(tr.width)}>${Math.round(r.width)}`);
    }
  }
  // pairwise overlap of leaf targets (not ancestor/descendant)
  const leaves = targets.filter((el) => !targets.some((o) => o !== el && el.contains(o)));
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
    const a = leaves[i], c = leaves[j];
    if (a.contains(c) || c.contains(a)) continue;
    const ra = a.getBoundingClientRect(), rc = c.getBoundingClientRect();
    const ox = Math.min(ra.right, rc.right) - Math.max(ra.left, rc.left), oy = Math.min(ra.bottom, rc.bottom) - Math.max(ra.top, rc.top);
    if (ox > 2 && oy > 2) {
      // ignore the pair when one is hidden under a scroller edge
      if (scroller(a) || scroller(c)) { const sa = scroller(a) || scroller(c); const sr = sa.getBoundingClientRect(); if (ra.bottom > sr.bottom || rc.bottom > sr.bottom || ra.top < sr.top || rc.top < sr.top) continue; }
      const n = (el) => (el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + (typeof el.className === 'string' ? el.className.split(' ')[0] : '')) + '"' + el.textContent.trim().slice(0, 12) + '"';
      issues.push(`overlap ${n(a)} x ${n(c)} (${Math.round(ox)}x${Math.round(oy)})`);
    }
  }
  return { label, n: targets.length, issues };
}, { rootSel, safe: SAFE_NOW, label });
const report = async (rootSel, label) => {
  const a = await audit(rootSel, label);
  ok(`${dev}/${lang} layout ${label} (${a.n} elements)`, a.issues.length === 0, a.issues.length ? '\n    ' + a.issues.slice(0, 12).join('\n    ') : '');
};
const shot = async (name) => { if (shotDir) await p.screenshot({ path: `${shotDir}/${dev}_${lang}_${name}.png`, timeout: 120000 }); };


// Portrait phones: starting a mode must auto-pause under the rotate prompt;
// rotating to landscape and tapping Resume continues the run.
const portraitStart = async () => {
  if (dev !== 'portrait') return;
  const st = await p.evaluate(() => ({ state: window.__game.state, rot: getComputedStyle(document.getElementById('rotate')).display !== 'none' }));
  ok('portrait: mode start auto-pauses under the rotate prompt', st.state === 'paused' && st.rot, JSON.stringify(st));
  await p.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
  await p.waitForTimeout(300);
  await setView({ width: 844, height: 390 });
  await p.waitForTimeout(600);
  const r2 = await p.evaluate(() => ({ rot: getComputedStyle(document.getElementById('rotate')).display !== 'none', pause: document.getElementById('pause').classList.contains('show') }));
  ok('portrait -> landscape: prompt gone, pause menu waiting', !r2.rot && r2.pause, JSON.stringify(r2));
  await tap('#resumeBtn');
  ok('resume after rotating', await p.evaluate(() => window.__game.state === 'playing'));
};

// ---- real input helpers ----
const center = async (sel) => { const bb = await p.locator(sel).boundingBox(); return { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2, bb }; };
const touchDown = async (x, y, id = 1) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id }] });
const touchUp = async () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
const tap = async (sel) => { if (touch) { const c = await center(sel); await touchDown(c.x, c.y); await touchUp(); } else { const c = await center(sel); await p.mouse.click(c.x, c.y); } };
const press = async (sel) => { await tap(sel); };
const ff = (s) => p.evaluate((s) => window.__game.fastForward(s), s);

await p.addInitScript(() => { localStorage.setItem('driftinf.install.v1', 'dismissed'); }); // first-launch install guide must not cover the menu
await p.goto('http://localhost:8080/drift-infinity/');
await p.waitForFunction(() => window.__game && window.__game.state === 'garage' && window.__game.frameCount > 2, null, { timeout: 110000, polling: 500 });
await p.addStyleTag({ content: '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}' });
const env = await p.evaluate(() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang, touchUI: document.getElementById('hud').classList.contains('touch-ui'), sat: getComputedStyle(document.documentElement).getPropertyValue('--sal') }));
ok(`${dev}/${lang} boots: dir=${env.dir} touchUI=${env.touchUI} safeAreaEmulated=${safeEmulated}`, env.dir === (lang === 'fa' ? 'rtl' : 'ltr') && env.touchUI === touch);
const made = await p.evaluate(() => document.querySelector('#about .made-about').textContent.replace(/[\u2066-\u2069]/g, '').trim());
ok(`credit text "${made}"`, made === (lang === 'fa' ? 'ساخته شده توسط @blueqit و Hark' : 'Made by @blueqit & Hark'));

if (dev === 'portrait') {
  // v6: the garage works upright, so no rotate prompt there; it is still armed for driving
  // (the mid-game orientation check below asserts it shows once the game runs)
  const rot = await p.evaluate(() => { const r = document.getElementById('rotate'); const cs = getComputedStyle(r); return { shown: cs.display !== 'none', armed: r.classList.contains('enabled'), text: r.innerText.trim(), z: cs.zIndex }; });
  ok(`portrait garage: rotate overlay hidden but armed ("${rot.text}")`, !rot.shown && rot.armed && rot.text.length > 5);
  await report('#rotate', 'rotate-overlay');
  await shot('rotate');
  // underlying UI must still be sane if the user ignores it (e.g. iPad split): hide overlay and audit
  await p.addStyleTag({ content: '#rotate.audit-off{display:none!important}' });
  await p.evaluate(() => document.getElementById('rotate').classList.add('audit-off'));
}

if (UI) {
await report('#garageHome', 'garage-home');
await shot('garage-home');
// v6 customize panel + start sheet layouts
await tap('#customBtn'); await report('#custom', 'customize'); if (dev !== 'desktop') await shot('customize');
await p.evaluate(() => window.__game.ui.selectCat('wheels')); await report('#custom', 'customize[wheels]');
await tap('#custDone');
await tap('#startBtn'); await report('#startSheet', 'start-sheet'); await shot('start-sheet'); await tap('#startSheet [data-close]');

// settings: every tab
await tap('#settingsBtn');
const tabs = await p.evaluate(() => [...document.querySelectorAll('#setTabs button')].map((b, i) => i));
ok('settings opens with tabs', (await p.evaluate(() => document.getElementById('settings').classList.contains('show'))) && tabs.length >= 3, `tabs=${tabs.length}`);
for (const i of tabs) {
  await p.evaluate((i) => document.querySelectorAll('#setTabs button')[i].click(), i);
  const nm = await p.evaluate((i) => document.querySelectorAll('#setTabs button')[i].textContent.trim(), i);
  await report('#settings', `settings[${nm}]`);
  if (i === 0 && dev === 'desktop') await shot('settings');
}
await tap('#settings [data-close]');
ok('settings closes', await p.evaluate(() => !document.getElementById('settings').classList.contains('show')));
await p.evaluate(() => window.__game.ui.show('about')); await report('#about', 'about'); await tap('#about [data-close]');
ok('back on garage home', await p.evaluate(() => window.__game.state === 'garage' && document.getElementById('garageHome').classList.contains('show')));

}
if (GAME) {
// ---- free mode ----
await p.evaluate(() => document.getElementById('rotate').classList.remove('audit-off'));
await p.evaluate(() => { const g = window.__game; g.ui.openSheet(); g.ui.sheet.mode = 'free'; document.getElementById('goBtn').click(); }); // the rotate prompt covers the garage in portrait
await p.waitForFunction(() => window.__game.state !== 'garage', null, { timeout: 30000 });
await portraitStart();
await p.evaluate(() => { const g = window.__game; g.autopilot = false; g.placeCar(220, 0); });
await ff(0.3);
await p.waitForTimeout(600);
await report('#hud', 'hud(free)');
await shot('hud');
const yawWhile = async (holdFn, releaseFn, secs = 1) => { await p.evaluate(() => { const g = window.__game; g.placeCar(220, 14); g.fastForward(0.3); }); await holdFn(); const r = await p.evaluate((secs) => { const g = window.__game; let yaw = 0; const n = Math.round(secs * 30); let st = 0; for (let i = 0; i < n; i++) { g.fastForward(1 / 30); yaw += g.vehicle.angVel[1] / 30; st += g.lastInput ? g.lastInput.steer : 0; } return { yaw, steer: st / n }; }, secs); await releaseFn(); await ff(0.1); return r; };
if (touch) {
  // real multi-step touch: hold the steer button
  const L = await center('#tLeft'), R = await center('#tRight');
  ok('◀ is physically left of ▶', L.x < R.x, `${Math.round(L.x)} < ${Math.round(R.x)}`);
  const yl = await yawWhile(() => touchDown(L.x, L.y), touchUp);
  const yr = await yawWhile(() => touchDown(R.x, R.y), touchUp);
  ok(`touch ◀ steers left / ▶ right`, yl.yaw > 0.05 && yr.yaw < -0.05 && yl.steer < 0 && yr.steer > 0, `yawL=${yl.yaw.toFixed(2)} yawR=${yr.yaw.toFixed(2)} steerL=${yl.steer.toFixed(2)} steerR=${yr.steer.toFixed(2)}`);
  // v6: analogue sliders are the default (finger height = amount); classic pedals otherwise
  const sl = await p.evaluate(() => document.getElementById('hud').classList.contains('pedal-sliders'));
  const G = await center(sl ? '#sGas' : '#tGas'), B = await center(sl ? '#sBrake' : '#tBrake');
  if (sl) { G.y = G.bb.y + G.bb.height * 0.12; B.y = B.bb.y + B.bb.height * 0.12; }
  const vw = await p.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  ok('pedals bottom-right, brake left of gas', G.x > vw.w * 0.55 && B.x < G.x && G.bb.y + G.bb.height > vw.h * 0.6);
  await p.evaluate(() => { const g = window.__game; g.placeCar(220, 0); g.fastForward(0.2); });
  await touchDown(G.x, sl ? G.y : G.y + G.bb.height * 0.3);
  const thr = await p.evaluate(() => { const g = window.__game; g.fastForward(2); return { t: g.lastInput.throttle, v: g.vehicle.speed }; });
  await touchUp();
  ok('touch gas accelerates', thr.t > 0.5 && thr.v > 3, `throttle=${thr.t.toFixed(2)} v=${(thr.v * 3.6).toFixed(0)}km/h`);
  await touchDown(B.x, B.y);
  const brk = await p.evaluate(() => { const g = window.__game; const v0 = g.vehicle.speed; g.fastForward(0.8); return { b: g.lastInput.brake, v0, v: g.vehicle.speed }; });
  await touchUp();
  ok('touch brake slows', brk.b > 0.5 && brk.v < brk.v0, `brake=${brk.b.toFixed(2)} ${(brk.v0 * 3.6).toFixed(0)}->${(brk.v * 3.6).toFixed(0)}km/h`);
  const H = await center('#tHorn');
  await touchDown(H.x, H.y);
  const horn = await p.evaluate(() => { const g = window.__game; g.fastForward(0.05); return g.sys.horn; });
  await touchUp(); await ff(0.05);
  ok('touch horn while held', horn && !(await p.evaluate(() => window.__game.sys.horn)));
} else {
  const ka = await yawWhile(() => p.keyboard.down('KeyA'), () => p.keyboard.up('KeyA'));
  const kd = await yawWhile(() => p.keyboard.down('KeyD'), () => p.keyboard.up('KeyD'));
  ok('keyboard A steers left / D right', ka.yaw > 0.05 && kd.yaw < -0.05, `A=${ka.yaw.toFixed(2)} D=${kd.yaw.toFixed(2)}`);
  await p.evaluate(() => { const g = window.__game; g.placeCar(220, 0); g.fastForward(0.2); });
  await p.keyboard.down('KeyW'); const v1 = await p.evaluate(() => { window.__game.fastForward(2); return window.__game.vehicle.speed; }); await p.keyboard.up('KeyW');
  await p.keyboard.down('KeyS'); const v2 = await p.evaluate(() => { window.__game.fastForward(0.6); return window.__game.vehicle.speed; }); await p.keyboard.up('KeyS');
  ok('keyboard W accelerates, S brakes', v1 > 3 && v2 < v1, `${(v1 * 3.6).toFixed(0)} -> ${(v2 * 3.6).toFixed(0)} km/h`);
  await p.keyboard.down('KeyH'); const hn = await p.evaluate(() => { window.__game.fastForward(0.05); return window.__game.sys.horn; }); await p.keyboard.up('KeyH');
  ok('keyboard horn', hn);
}
// lights / indicators / hazards / wipers via the on-screen tool row (touch) or keys
const act = async (touchSel, key) => { if (touch) await tap(touchSel); else await p.keyboard.press(key); await ff(0.05); };
const l0 = await p.evaluate(() => window.__game.lightsMode());
await act('#tLights', 'KeyL'); const l1 = await p.evaluate(() => window.__game.lightsMode());
await act('#tLights', 'KeyL'); const l2 = await p.evaluate(() => window.__game.lightsMode());
ok(`lights cycle ${l0}>${l1}>${l2}`, new Set([l0, l1, l2]).size === 3);
await act('#tIndL', 'KeyZ'); const iL = await p.evaluate(() => window.__game.sys.ind);
await act('#tIndR', 'KeyX'); const iR = await p.evaluate(() => window.__game.sys.ind);
await act('#tIndR', 'KeyX'); const i0 = await p.evaluate(() => window.__game.sys.ind);
ok(`indicators left=${iL} right=${iR} off=${i0}`, iL === -1 && iR === 1 && i0 === 0);
await act('#tHazard', 'KeyV'); const hz = await p.evaluate(() => { const g = window.__game; let both = false; for (let i = 0; i < 30; i++) { g.fastForward(1 / 30); if (g.sys.indL && g.sys.indR) both = true; } return g.sys.hazard && both; });
await act('#tHazard', 'KeyV'); const hzOff = await p.evaluate(() => !window.__game.sys.hazard);
ok('hazards on/off', hz && hzOff);
const wp = [];
for (let i = 0; i < 4; i++) { await act('#tWipers', 'KeyJ'); wp.push(await p.evaluate(() => window.__game.sys.wipers)); }
ok('wipers cycle ' + wp.join('>'), new Set(wp).size === 4);
if (touch) { const lbl = await p.evaluate(() => document.getElementById('wipLbl').textContent); ok(`wiper label shown "${lbl}"`, lbl.length > 0 || wp[3] === 'off'); }

// pause
if (touch) await tap('#pauseBtn'); else await p.keyboard.press('Escape');
await ff(0.02);
ok('pause opens', await p.evaluate(() => window.__game.state === 'paused' && document.getElementById('pause').classList.contains('show')));
await report('#pause', 'pause');
await tap('#pSettingsBtn'); await report('#settings', 'settings(from pause)'); await tap('#settings [data-close]');
ok('settings from pause returns to pause', await p.evaluate(() => window.__game.state === 'paused' && document.getElementById('pause').classList.contains('show')));
await tap('#resumeBtn');
ok('resume', await p.evaluate(() => window.__game.state === 'playing'));

}
if (GAME2) {
// drift mode
if (await p.evaluate(() => window.__game.state === 'playing')) {
  if (touch) await tap('#pauseBtn'); else await p.keyboard.press('Escape');
  await ff(0.02);
  await tap('#quitBtn');
  ok('quit to menu', await p.evaluate(() => window.__game.state === 'garage'));
}
await p.evaluate(() => document.getElementById('rotate').classList.remove('audit-off'));
await p.evaluate(() => { const g = window.__game; g.ui.openSheet(); g.ui.sheet.mode = 'drift'; document.getElementById('goBtn').click(); });
await p.waitForFunction(() => window.__game.state !== 'garage', null, { timeout: 30000 });
await portraitStart();
const dm = await p.evaluate(() => { const g = window.__game; g.autopilot = true; g.ai.drift = true; g.ai.maxSpeed = 36; g.fastForward(12); g.autopilot = false; return { mode: g.mode, total: g.drift.total }; });
{ const f0 = await p.evaluate(() => window.__game.frameCount); await p.waitForFunction((f0) => window.__game.frameCount > f0 + 1, f0, { timeout: 30000, polling: 100 }); }
dm.box = await p.evaluate(() => document.getElementById('modeBox').innerText.trim());
dm.scoreLbl = await p.evaluate(() => document.querySelector('#modeBox .sub') && document.querySelector('#modeBox .sub').textContent);
ok(`drift mode runs (score ${dm.total})`, dm.mode === 'drift' && dm.scoreLbl === (lang === 'fa' ? 'امتیاز' : 'Score') || dm.scoreLbl && dm.mode === 'drift' && !/Distance|مسافت/.test(dm.box), `box="${dm.box.replace(/\s+/g, ' ').slice(0, 40)}"`);
await p.waitForTimeout(400);
await report('#hud', 'hud(drift)');

// orientation change mid-game on phones
if (touch) {
  const cur = await p.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const other = { width: cur.height, height: cur.width };
  // the game enters fullscreen on start (mobile); leave it so the viewport can be resized like a rotation
  await p.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
  await p.waitForTimeout(300);
  await setView(other);
  await p.waitForTimeout(800);
  const o = await p.evaluate(() => ({ rot: getComputedStyle(document.getElementById('rotate')).display !== 'none', cw: document.getElementById('game').clientWidth, W: innerWidth }));
  const st2 = await p.evaluate(() => window.__game.state);
  ok(`orientation change -> ${other.width}x${other.height}: canvas resized, rotate overlay ${o.rot ? 'shown' : 'hidden'}, state=${st2}`, o.cw === o.W && o.rot === (other.width < other.height) && (other.width > other.height || st2 === 'paused'));
  await setView(cur);
  await p.waitForTimeout(500);
}

// language toggle round trip from the menu
await p.evaluate(() => { document.getElementById('quitBtn').click(); });
await p.evaluate(() => { const g = window.__game; if (g.state !== 'garage') g.toGarage(); });
await tap('#langBtn');
const flipped = await p.evaluate(() => document.documentElement.dir);
ok('language toggle flips direction', flipped === (lang === 'fa' ? 'ltr' : 'rtl'));
await report('#garageHome', 'garage(after toggle)');
await tap('#langBtn');

}
const real = errs.filter((e) => !/GPU stall due to ReadPixels|GL_CLOSE_PATH_NV|Automatic fallback to software WebGL/.test(e));
ok('no console errors/warnings', real.length === 0, real.slice(0, 8).join('\n'));
const failed = res.filter((r) => !r.ok).length;
console.log(`${dev}/${lang}: ${res.length - failed}/${res.length} passed`);
console.log(failed ? 'DEVICE TEST FAILED' : 'DEVICE TEST PASS');
await b.close();
