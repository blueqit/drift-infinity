// v4 render-cost probe. For each preset and camera: draw calls, triangles,
// shader programs, geometries, textures (renderer.info counts every pass of a
// frame) and CPU ms per frame: the wall time of Game.frame() with the GPU
// drained (readPixels) BEFORE each timed frame, so the number is JS + driver
// submission work only (swiftshader GPU time is excluded; compare before/after).
// usage: node tests/perf4.mjs [presets comma list] [app dir]
// prints one JSON line per scene
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const presets = (process.argv[2] || 'low,medium,high').split(',');
const app = process.argv[3] || process.env.APP || 'drift-infinity';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const preset of presets) {
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  // v3 preset tables (the v3 app does not expose PRESETS); v4 exposes game.PRESETS
  const V3 = {
    low: { resScale: 0.7, drawDist: 600, treeDist: 260, treeDensity: 0.55, treeHQ: 0, understorey: false, grass: 0, cloudQ: 1, reflections: false, texSize: 512, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 80, mirrors: false, physicsHz: 120, detail: 0.6 },
    medium: { resScale: 0.85, drawDist: 850, treeDist: 380, treeDensity: 0.8, treeHQ: 115, understorey: true, grass: 1, cloudQ: 1, reflections: false, texSize: 512, shadows: true, shadowRes: 1024, post: true, bloom: true, ssao: false, msaa: 0, particles: 160, mirrors: false, physicsHz: 180, detail: 1 },
    high: { resScale: 1.0, drawDist: 1100, treeDist: 480, treeDensity: 1.0, treeHQ: 240, understorey: true, grass: 2, cloudQ: 2, reflections: true, texSize: 1024, shadows: true, shadowRes: 2048, post: true, bloom: true, ssao: false, msaa: 4, particles: 260, mirrors: true, physicsHz: 240, detail: 1 },
  };
  await p.addInitScript(([preset, gfx]) => {
    const s = { v: 4, preset, autoQuality: false, lang: 'en', seed: 4242, timeOfDay: 'day', weather: 'clear', traffic: 'normal', installSeen: true };
    if (gfx) { s.v = 3; s.gfx = gfx; }
    localStorage.setItem('driftinf.settings.v1', JSON.stringify(s));
    localStorage.setItem('driftinf.install.v1', 'dismissed');
  }, [preset, app === 'v3' ? V3[preset] : null]);
  await p.goto(`http://localhost:8080/${app}/`);
  await p.waitForFunction(() => window.__game && window.__game.state === 'garage' && window.__game.frameCount > 2, null, { timeout: 200000, polling: 500 });
  for (const cam of ['chase', 'cockpit']) {
    const r = await p.evaluate(async (cam) => {
      const g = window.__game;
      if (g.state !== 'playing') {
        if (g.PRESETS && g.settings.preset !== 'custom') { g.settings.gfx = { ...g.PRESETS[g.settings.preset] }; await g.applyGraphics(); }
        g.startMode('free'); g.debugTeleport(0, 300, 0);
      }
      g.renderer.setAnimationLoop(null);
      g.dynScale = 1; g.resize();
      g.rig.setMode(cam); g.updateCameraVisibility();
      g.settings.timeOfDay = 'day'; g.hour = 12;
      g.adaptiveQuality = () => {};
      const gl = g.renderer.getContext(); const px = new Uint8Array(4);
      const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      // settle streaming
      for (let k = 0; k < 8; k++) { g.last = performance.now() - 16.7; g.frame(); sync(); }
      const times = [];
      for (let k = 0; k < 12; k++) {
        sync();
        g.last = performance.now() - 16.7;
        const t0 = performance.now(); g.frame(); times.push(performance.now() - t0);
      }
      sync();
      times.sort((a, b) => a - b);
      const i = g.renderer.info;
      const out = { cam, drawDist: g.settings.gfx.drawDist, calls: i.render.calls, triangles: i.render.triangles, programs: i.programs.length, geometries: i.memory.geometries, textures: i.memory.textures, cpuMsMedian: +times[6].toFixed(2), cpuMsMax: +times[11].toFixed(2), pixelRatio: +g.renderer.getPixelRatio().toFixed(2), traffic: g.traffic ? g.traffic.cars.filter((c) => c.active).length : 0 };
      g.renderer.setAnimationLoop(() => g.frame());
      return out;
    }, cam);
    console.log(JSON.stringify({ preset, ...r }));
  }
  console.log(errs.length ? 'ERRORS: ' + errs.slice(0, 5).join(' | ') : 'no errors');
  await p.close();
}
await b.close();
