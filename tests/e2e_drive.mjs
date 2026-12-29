// In-browser driving test under a sub-path: autopilot + keyboard input, streaming, memory, scoring.
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const p = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 300)); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('requestfailed', (r) => errs.push('requestfailed: ' + r.url()));
await p.addInitScript(() => { if (!localStorage.getItem('driftinf.settings.v1')) localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 2, preset: 'custom', autoQuality: false, seed: 777, timeOfDay: 'day', weather: 'auto', gfx: { grass: 1, cloudQ: 1, reflections: false, texSize: 512, treeHQ: 150, understorey: true, resScale: 0.5, drawDist: 700, treeDist: 300, treeDensity: 0.6, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 80, mirrors: false, physicsHz: 240, detail: 0.6 } })); });
await p.addInitScript(() => { localStorage.setItem('driftinf.install.v1', 'dismissed'); }); // first-launch install guide must not cover the menu
await p.goto('http://localhost:8080/drift-infinity/');
await p.waitForFunction(() => window.__game && window.__game.state === 'garage' && window.__game.frameCount > 2, null, { timeout: 80000, polling: 500 });
await p.evaluate(() => { const g = window.__game; g.startMode("drift"); g.autopilot = true; g.ai.drift = true; g.ai.maxSpeed = 38; });
const rows = []; const heaps = [];
let maxLat = 0, nonFinite = 0;
for (let k = 0; k < 9; k++) {
  const s = await p.evaluate(() => { const st = window.__game.fastForward(5); st.raw = Math.round(performance.memory.usedJSHeapSize / 1048576); if (window.gc) { window.gc(); window.gc(); } st.heap = Math.round(performance.memory.usedJSHeapSize / 1048576); return st; });
  heaps.push(s.heap); maxLat = Math.max(maxLat, Math.abs(s.lateral)); if (!s.finite) nonFinite++;
  rows.push(`t=${(k + 1) * 5}s s=${(s.f * 2).toFixed(0)}m v=${(s.speed * 3.6).toFixed(0)} lat=${s.lateral.toFixed(1)} tiles=${s.tiles} chunks=${s.chunks} geo=${s.geometries} tex=${s.textures} heap(raw/afterGC)=${s.raw}/${s.heap}MB drift=${s.drift.total} nan=${s.nan}`);
}
// keyboard phase: real input path, real frames
await p.evaluate(() => { window.__game.autopilot = false; });
await p.keyboard.down('KeyW');
await p.evaluate(() => window.__game.fastForward(3));
await p.keyboard.down('KeyD'); await p.keyboard.down('Space');
await p.evaluate(() => window.__game.fastForward(0.4));
await p.keyboard.up('Space');
const kb = await p.evaluate(() => window.__game.fastForward(1.5));
await p.keyboard.up('KeyD'); await p.keyboard.up('KeyW');
await p.keyboard.down('KeyS');
const kb2 = await p.evaluate(() => window.__game.fastForward(3));
await p.keyboard.up('KeyS');
await p.waitForTimeout(1500);
// FPS: count real rAF frames over a window long enough to always contain several
// frames (software GL in headless Chromium is very slow: swiftshader on 2 CPUs),
// and also time the JS side of a frame directly.
const perf = await p.evaluate(async () => {
  const g = window.__game;
  const f0 = g.frameCount, t0 = performance.now();
  await new Promise((r) => { const chk = () => (g.frameCount - f0 >= 6 || performance.now() - t0 > 20000 ? r() : setTimeout(chk, 100)); chk(); });
  const raf = (g.frameCount - f0) / ((performance.now() - t0) / 1000);
  return { raf, hud: g.fpsAvg, frames: g.frameCount - f0 };
});
console.log(rows.join('\n'));
console.log(`keyboard: after handbrake turn speed=${(kb.speed*3.6).toFixed(0)}km/h finite=${kb.finite} | after braking speed=${(kb2.speed*3.6).toFixed(1)}km/h gear=${kb2.gear}`);
const growth = heaps[heaps.length - 1] - heaps[1];
console.log(`maxLateral=${maxLat.toFixed(1)}m nonFinite=${nonFinite} headlessFPS(640x360,low, swiftshader)=${perf.raf.toFixed(2)} (frames=${perf.frames}) hudFPS=${perf.hud.toFixed(2)}`);
console.log(`heap after GC: ${heaps.join(',')} MB  growth(t10->t45)=${growth}MB ${growth <= 4 ? 'FLAT OK' : 'GROWING FAIL'}`);
if (perf.frames < 1 || !(perf.hud > 0)) console.log('FPS FAIL');
console.log('ERRORS:', errs.length ? '\n' + errs.join('\n') : 'none');
await b.close();
