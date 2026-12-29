// Render-cost probe: draw calls, triangles, shader programs, geometries and
// JS frame time for fixed scenes (chase + cockpit) at a given preset.
// usage: node tests/perf.mjs [low|medium|high] [traffic 0|1]
// Prints one JSON line per scene. Numbers come from renderer.info after a
// steady frame; frame time is the mean wall time of Game.frame() in the
// software-GL test browser (absolute values are much slower than a phone GPU,
// compare before/after only).
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const preset = process.argv[2] || 'medium';
const traffic = process.argv[3] === '1';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.addInitScript(([preset, traffic]) => {
  const P = {
    low: { resScale: 0.7, drawDist: 600, treeDist: 260, treeDensity: 0.55, treeHQ: 0, understorey: false, grass: 0, cloudQ: 1, reflections: false, texSize: 512, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 80, mirrors: false, physicsHz: 120, detail: 0.6 },
    medium: { resScale: 0.85, drawDist: 850, treeDist: 380, treeDensity: 0.8, treeHQ: 115, understorey: true, grass: 1, cloudQ: 1, reflections: false, texSize: 512, shadows: true, shadowRes: 1024, post: true, bloom: true, ssao: false, msaa: 0, particles: 160, mirrors: false, physicsHz: 180, detail: 1 },
    high: { resScale: 1.0, drawDist: 1100, treeDist: 480, treeDensity: 1.0, treeHQ: 300, understorey: true, grass: 2, cloudQ: 2, reflections: true, texSize: 1024, shadows: true, shadowRes: 2048, post: true, bloom: true, ssao: false, msaa: 0, particles: 260, mirrors: true, physicsHz: 240, detail: 1 },
  };
  localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 3, preset: 'custom', autoQuality: false, lang: 'en', seed: 4242, timeOfDay: 'day', weather: 'clear', traffic, gfx: P[preset] }));
}, [preset, traffic]);
await p.goto('http://localhost:8080/' + (process.env.APP || 'drift-infinity') + '/');
await p.waitForFunction(() => window.__game && window.__game.state === 'garage' && window.__game.frameCount > 2, null, { timeout: 150000, polling: 500 });
const out = [];
for (const cam of ['chase', 'cockpit']) {
  const r = await p.evaluate(async (cam) => {
    const g = window.__game;
    if (g.state !== 'playing') { g.startMode('free'); g.debugTeleport(0, 300, 0); }
    g.dynScale = 1; g.resize();
    g.rig.setMode(cam); g.updateCameraVisibility();
    g.settings.timeOfDay = 'day'; g.hour = 12;
    g.adaptiveQuality = () => {};
    for (let k = 0; k < 3; k++) g.frame();
    const f = g.frame.bind(g);
    let tot = 0, n = 0;
    g.frame = () => { const t = performance.now(); f(); tot += performance.now() - t; n++; };
    await new Promise((r) => setTimeout(r, 4000));
    tot = 0; n = 0;
    await new Promise((r) => setTimeout(r, 4000));
    g.frame = f;
    // wall time of whole frames, GPU work included (readPixels waits for the GPU)
    const gl = g.renderer.getContext(); const px = new Uint8Array(4);
    g.frame(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t0 = performance.now();
    for (let k = 0; k < 3; k++) { g.frame(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    const fullMs = (performance.now() - t0) / 3;
    const i = g.renderer.info;
    return { cam, calls: i.render.calls, triangles: i.render.triangles, programs: i.programs.length, geometries: i.memory.geometries, textures: i.memory.textures, jsFrameMs: +(tot / Math.max(1, n)).toFixed(1), fullFrameMs: Math.round(fullMs), traffic: g.traffic ? g.traffic.cars.filter((c) => c.active).length : 0 };
  }, cam);
  out.push(r);
  console.log(JSON.stringify({ preset, ...r }));
}
console.log(errs.length ? 'ERRORS: ' + errs.slice(0, 5).join(' | ') : 'no errors');
await b.close();
