// Install guide: shows once on first launch (fa + en), reachable from the menu chip,
// dismiss persists across reload, platform steps ordered, hidden in standalone mode.
// usage: node tests/install_guide.mjs [shotDir]
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const shotDir = process.argv[2] || '';
const URL = 'http://localhost:8080/drift-infinity/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = []; let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
async function page(ctxOpts, init) {
  const ctx = await b.newContext(ctxOpts);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  if (init) await p.addInitScript(init);
  return { ctx, p };
}
const ready = (p) => p.waitForFunction(() => window.__game && window.__game.state === 'garage', null, { timeout: 300000, polling: 500 });
const shown = (p) => p.evaluate(() => document.getElementById('install').classList.contains('show'));
// 1) iPhone, Persian: first launch shows it, iOS steps first
{
  const { ctx, p } = await page({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
    () => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', 1); localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 4, preset: 'low', lang: 'fa', autoQuality: false })); } });
  await p.goto(URL); await ready(p);
  ok(await shown(p), 'fa iPhone: guide shown on first launch');
  const r = await p.evaluate(() => ({ first: document.querySelector('.ig-cols').firstElementChild.id, mine: document.getElementById('igIos').classList.contains('mine'), dir: document.documentElement.dir, title: document.querySelector('#install h2').textContent, native: !document.getElementById('igNative').classList.contains('hidden'), key: localStorage.getItem('driftinf.install.v1'), fits: (() => { const pn = document.querySelector('#install .panel').getBoundingClientRect(); return pn.left >= 0 && pn.right <= innerWidth + 1; })() }));
  ok(r.first === 'igIos' && r.mine, 'iOS steps first + marked as your device');
  ok(r.dir === 'rtl' && /نصب/.test(r.title), 'Persian RTL title: ' + r.title);
  ok(!r.native, 'no native install button on iOS');
  ok(r.key === 'shown', 'marked shown immediately');
  ok(r.fits, 'panel fits the phone screen');
  if (shotDir) {
    // let the modal's fade-in finish first (a shot taken right after opening caught it at ~0 opacity)
    await p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => 0))));
    await p.waitForTimeout(300);
    await p.screenshot({ path: shotDir + '/install_guide_fa.png' });
  }
  await p.click('#igClose');
  ok(!(await shown(p)), 'close hides it');
  await p.reload(); await ready(p);
  ok(!(await shown(p)), 'not shown again after reload');
  ok(await p.evaluate(() => !document.getElementById('installBtn').classList.contains('hidden')), 'menu chip visible');
  await p.click('#installBtn');
  ok(await shown(p), 'menu chip reopens the guide');
  await ctx.close();
}
// 2) Android Chrome, English, with a (synthetic) beforeinstallprompt
{
  const { ctx, p } = await page({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' },
    () => { localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 4, preset: 'low', lang: 'en', autoQuality: false })); });
  await p.goto(URL); await ready(p);
  ok(await shown(p), 'en Android: guide shown on first launch');
  await p.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.__prompted = true; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); dispatchEvent(e); });
  const r = await p.evaluate(() => ({ first: document.querySelector('.ig-cols').firstElementChild.id, mine: document.getElementById('igAndroid').classList.contains('mine'), native: !document.getElementById('igNative').classList.contains('hidden'), chip: document.getElementById('installBtn').textContent }));
  ok(r.first === 'igAndroid' && r.mine, 'Android steps first + marked');
  ok(r.native && r.chip === 'Install app', 'native install button appears after beforeinstallprompt');
  await p.click('#igNative'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.__prompted === true && !document.getElementById('install').classList.contains('show') && document.getElementById('installBtn').classList.contains('hidden')), 'native prompt called, accepted -> guide + chip hidden');
  await ctx.close();
}
// 3) running installed (standalone): never shown, chip hidden
{
  const { ctx, p } = await page({ viewport: { width: 844, height: 390 } }, () => {
    localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 4, preset: 'low', lang: 'en', autoQuality: false }));
    const mm = window.matchMedia.bind(window);
    window.matchMedia = (q) => (/display-mode: (standalone|fullscreen)/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q));
  });
  await p.goto(URL); await ready(p);
  ok(!(await shown(p)), 'standalone: guide not shown');
  ok(await p.evaluate(() => document.getElementById('installBtn').classList.contains('hidden')), 'standalone: menu chip hidden');
  await ctx.close();
}
ok(errs.length === 0, 'console errors: ' + errs.length + (errs.length ? '\n' + errs.join('\n') : ''));
console.log(fails ? `INSTALL GUIDE: ${fails} FAILED` : 'INSTALL GUIDE ALL PASS');
await b.close();
process.exit(fails ? 1 : 0);
