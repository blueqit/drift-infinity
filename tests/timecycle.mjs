// Full day cycle: (1) every light parameter the sky drives changes smoothly minute
// by minute (no switch at sunset/sunrise, sun<->moon blend, stars fade);
// (2) rendered mean frame luminance across 24 h (every 6 game minutes) has no jumps.
// usage: node tests/timecycle.mjs [csvOut]
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
import { writeFileSync } from 'node:fs';
const csv = process.argv[2] || '/tmp/timecycle.csv';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 320, height: 180 } })).newPage();
const errs = []; let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.addInitScript(() => {
  localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 4, preset: 'low', autoQuality: false, lang: 'en', seed: 4242, timeOfDay: 'cycle', weather: 'clear', traffic: 'off' }));
  localStorage.setItem('driftinf.install.v1', 'dismissed');
});
await p.goto('http://localhost:8080/drift-infinity/');
await p.waitForFunction(() => window.__game && window.__game.state === 'garage', null, { timeout: 300000, polling: 500 });
// ---- 1) parameters, 1 game minute steps ----
const P = await p.evaluate(() => {
  const g = window.__game; g.renderer.setAnimationLoop(null);
  g.startMode('free'); g.rig.setMode('chase'); g.updateCameraVisibility();
  const sky = g.sky, rows = [];
  const ft = [0.7, 0.75, 0.8];
  for (let i = 0; i <= 1440; i++) {
    const h = (i / 60) % 24;
    sky.update(h, g.camera, g.car3d.root.position, ft, 0, g.baseH ?? 0, 0.05, g.weather);
    const s = sky.sun, U = sky.skyU, d = sky.lightDir;
    rows.push({ h, sunI: s.intensity, dx: d.x, dy: d.y, dz: d.z, sr: s.color.r, sg: s.color.g, sb: s.color.b, hemiI: sky.hemi.intensity, hr: sky.hemi.color.r, hg: sky.hemi.color.g, hb: sky.hemi.color.b,
      exp: sky.atmos.exposure, stars: U.uStars.value, nightS: U.uNightS.value, env: g.scene.environmentIntensity * (sky.envL || 1), fogR: U.uFogC.value.r, fogB: U.uFogC.value.b });
  }
  return rows;
});
const keys = Object.keys(P[0]).filter((k) => k !== 'h');
// a "jump" is a one-minute change far larger than the changes around it (a
// fast but continuous sunrise is fine; a step or a flip is not)
function spikes(arr, k) {
  const d = arr.map((r, i) => (i ? Math.abs(r[k] - arr[i - 1][k]) : 0));
  const range = Math.max(...arr.map((r) => r[k])) - Math.min(...arr.map((r) => r[k]));
  const eps = 0.004 * range + 1e-6;
  let worst = 0, at = 0;
  for (let i = 2; i < d.length - 2; i++) {
    let nb = 0, n = 0; for (let j = Math.max(1, i - 5); j <= Math.min(d.length - 1, i + 5); j++) if (j !== i) { nb += d[j]; n++; }
    const r = d[i] / (nb / n * 3 + eps);
    if (r > worst) { worst = r; at = arr[i].h; }
  }
  return { worst, at, maxStep: Math.max(...d), range };
}
for (const k of keys) {
  const r = spikes(P, k);
  ok(r.worst <= 1, `${k}: no jump (worst step / (3x local + eps) = ${r.worst.toFixed(2)} at ${r.at.toFixed(2)} h; max step ${r.maxStep.toFixed(4)}, day range ${r.range.toFixed(3)})`);
}
// light direction never swings more than 6 deg in a game minute
{
  let worst = 0, at = 0;
  for (let i = 1; i < P.length; i++) { const a = P[i - 1], c = P[i]; const dot = Math.min(1, a.dx * c.dx + a.dy * c.dy + a.dz * c.dz); const ang = Math.acos(dot) * 57.3; if (ang > worst) { worst = ang; at = c.h; } }
  ok(worst <= 6, `light direction: max ${worst.toFixed(2)} deg per game minute at ${at.toFixed(2)} h`);
}
// stars: dark at noon, out at midnight, monotone rise through dusk, gradual fade
const st = (h) => P[Math.round(h * 60)].stars;
const smax = Math.max(...P.map((r) => r.stars));
ok(st(12) < 0.001 && st(0) > 0.8, `stars noon ${st(12).toFixed(3)} midnight ${st(0).toFixed(3)}`);
let flips = 0; for (let i = 17 * 60; i < 21 * 60; i++) if (P[i + 1].stars < P[i].stars - 1e-6) flips++;
ok(flips === 0, 'stars rise monotonically through dusk (17-21 h)');
let mid = 0; for (let i = 0; i < P.length; i++) if (P[i].stars > 0.05 * smax && P[i].stars < 0.95 * smax) mid++;
ok(mid >= 60 && mid < 300, `stars fade in/out over ${mid} game minutes per day (60..300)`);
// ---- 2) rendered mean luminance, every 6 game minutes ----
const L = await p.evaluate(async () => {
  const g = window.__game, out = [];
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 36; const ctx = cv.getContext('2d', { willReadFrequently: true });
  g.vehicle.vel && g.vehicle.vel.fill && g.vehicle.vel.fill(0);
  // warm up at noon first: terrain/vegetation tiles stream in over the first frames after
  // startMode (a one-off step that is not part of the day cycle)
  for (let k = 0; k < 40; k++) { g.settings.timeOfDay = 'cycle'; g.hour = 12; g.hourTarget = null; g.sky.envT = 0; g.last = performance.now() - 16.7; g.frame(); }
  const t0 = performance.now();
  for (let i = 0; i <= 240; i++) {
    const h = ((i * 6) / 60 + 12) % 24; // start at noon, every 6 game minutes
    g.settings.timeOfDay = 'cycle'; g.hour = h; g.hourTarget = null;
    // in the game (24 real min per day) 6 game minutes take 6 s, far longer than the
    // 1 s env-map refresh throttle; one 16 ms frame per step would leave the env map
    // hours stale, so expire the throttle as real time would
    g.sky.envT = 0;
    g.last = performance.now() - 16.7; g.frame();
    ctx.drawImage(g.renderer.domElement, 0, 0, 64, 36);
    const d = ctx.getImageData(0, 0, 64, 36).data; let s = 0;
    for (let k = 0; k < d.length; k += 4) s += 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2];
    out.push({ h, l: s / (d.length / 4) / 255 });
  }
  return out;
});
const LS = spikes(L.map((x) => ({ h: x.h, l: x.l })), 'l');
// dusk itself takes the frame from ~0.5 to ~0.13 mean luminance over ~80 game min (= 80 s at
// the default 24 min day), so the largest 6-min step of a smooth dusk is ~0.055; a jump
// is caught by the spike ratio (worst <= 1)
ok(LS.worst <= 1 && LS.maxStep <= 0.065, `rendered luminance: no jump (worst ${LS.worst.toFixed(2)} at ${LS.at.toFixed(2)} h, max step ${LS.maxStep.toFixed(4)} per 6 game min, day range ${LS.range.toFixed(3)})`);
writeFileSync(csv, 'h,' + keys.join(',') + '\n' + P.map((r) => [r.h.toFixed(3), ...keys.map((k) => r[k].toFixed(4))].join(',')).join('\n') + '\n\nh,lum\n' + L.map((r) => r.h.toFixed(3) + ',' + r.l.toFixed(4)).join('\n'));
ok(errs.length === 0, 'console errors: ' + errs.length + (errs.length ? '\n' + errs.join('\n') : ''));
console.log(fails ? `TIME CYCLE: ${fails} FAILED` : 'TIME CYCLE ALL PASS');
await b.close();
process.exit(fails ? 1 : 0);
