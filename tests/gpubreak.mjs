// GPU-cost breakdown (swiftshader proxy): full frame time (frame + readPixels)
// with one category of objects hidden at a time; the drop is that category's
// raster/shader cost. usage: node tests/gpubreak.mjs [preset|phone] [app] [cam]
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const preset = process.argv[2] || 'phone', app = process.argv[3] || 'drift-infinity', cam = process.argv[4] || 'chase';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
const p = await ctx.newPage();
await p.addInitScript((preset) => { localStorage.setItem('driftinf.install.v1', 'dismissed'); if (preset !== 'phone') localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 4, preset, autoQuality: false, lang: 'en', seed: 4242, timeOfDay: 'day', weather: 'clear', traffic: 'low' })); }, preset);
await p.goto(`http://localhost:8080/${app}/`);
await p.waitForFunction(() => window.__game && window.__game.state === 'garage' && window.__game.frameCount > 2, null, { timeout: 300000, polling: 500 });
const r = await p.evaluate(async (cam) => {
  const g = window.__game;
  g.settings.seed = 4242; g.startMode('free'); g.debugTeleport(0, 300, 14);
  g.renderer.setAnimationLoop(null); g.adaptiveQuality = () => {};
  g.rig.setMode(cam); g.updateCameraVisibility(); g.hour = 12; g.hourTarget = null;
  const gl = g.renderer.getContext(); const px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  for (let k = 0; k < 8; k++) { g.frame(); sync(); }
  // freeze the world: render only (no streaming / physics changes between runs)
  const render = () => { sync(); const t0 = performance.now(); g.renderer.info.reset(); if (g.post) g.post.render(g.scene, g.camera, { exposure: g.sky.atmos.exposure, bloom: 0.1 }); else g.renderer.render(g.scene, g.camera); sync(); return performance.now() - t0; };
  const med = () => { const a = []; for (let k = 0; k < 4; k++) a.push(render()); a.sort((x, y) => x - y); return +a[1].toFixed(0); };
  const cats = {
    sky: (o) => o === g.sky.dome || o === g.sky.ring || (g.sky.clouds && o === g.sky.clouds),
    water: (o) => o === g.sky.water,
    terrain: (o) => o.material && o.material.userData && o.material.userData.terrain,
    road: (o) => o.material && /road|asph/i.test(o.material.name || ''),
    trees: (o) => o.isInstancedMesh && !(o.parent && o.parent.isGroup && g.car3d.root.getObjectById(o.id)),
    car: (o) => !!g.car3d.root.getObjectById(o.id),
    cockpit: (o) => !!g.cockpit.root.getObjectById(o.id),
  };
  const out = { all: med() };
  for (const [k, f] of Object.entries(cats)) {
    const hid = [];
    g.scene.traverse((o) => { if ((o.isMesh || o.isPoints) && o.visible && f(o)) { o.visible = false; hid.push(o); } });
    out[k] = { n: hid.length, ms: med() };
    for (const o of hid) o.visible = true;
  }
  const mats = {}; g.scene.traverseVisible((o) => { if (o.isMesh) { const m = Array.isArray(o.material) ? o.material[0] : o.material; const k = (m.name || m.type); mats[k] = (mats[k] || 0) + 1; } });
  out.mats = mats; out.px = g.renderer.domElement.width + 'x' + g.renderer.domElement.height;
  return out;
}, cam);
console.log(JSON.stringify(r));
await b.close();
