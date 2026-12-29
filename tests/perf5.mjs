// v5 render-cost probe with a GPU-cost proxy. For each preset (or 'phone' =
// whatever the app picks by itself on an iPhone with no saved settings):
// draw calls, triangles, shader programs, texture + renderbuffer memory (MB,
// from hooked WebGL allocations, mip chains included), canvas pixels, and
//   cpuMs  - Game.frame() wall time with the GPU drained before the frame
//   fullMs - Game.frame() + gl.readPixels after it (waits for the rasteriser):
//            on swiftshader the raster work is CPU work, so fullMs - cpuMs is a
//            proxy for fill-rate / shader cost at that resolution.
// usage: node tests/perf5.mjs [phone,low,...] [app dir] [device phone|desktop]
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const presets = (process.argv[2] || 'phone,battery,low,medium,high').split(',');
const app = process.argv[3] || process.env.APP || 'drift-infinity';
const device = process.argv[4] || 'phone';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const PHONE = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' };
const DESK = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 };
const DEVICES = { phone: PHONE, iphone: PHONE, desktop: DESK,
  android: { viewport: { width: 915, height: 412 }, deviceScaleFactor: 2.625, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36' },
  desk1080: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  desk768: { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 } };
const hook = () => {
  const mem = new Map(); let cur = new Map(); let rb = null; const rbs = new Map();
  window.__texMem = () => { let t = 0; for (const v of mem.values()) t += v; let r = 0; for (const v of rbs.values()) r += v; return { tex: t / 1048576, rb: r / 1048576 }; };
  const BPP = { 0x8058: 4, 0x8051: 4, 0x881A: 8, 0x8814: 16, 0x822D: 2, 0x822E: 4, 0x8229: 1, 0x822B: 2, 0x8C43: 4, 0x81A5: 2, 0x81A6: 4, 0x88F0: 4, 0x8CAC: 4, 0x8C3A: 4, 0x1908: 4, 0x1907: 4, 0x1909: 1, 0x190A: 2, 0x1906: 1 };
  for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
    const P = C.prototype;
    const o = { bind: P.bindTexture, del: P.deleteTexture, img: P.texImage2D, st: P.texStorage2D, st3: P.texStorage3D, img3: P.texImage3D, gm: P.generateMipmap, brb: P.bindRenderbuffer, rbs: P.renderbufferStorage, rbsm: P.renderbufferStorageMultisample, drb: P.deleteRenderbuffer };
    P.bindTexture = function (t, tex) { cur.set(t, tex); return o.bind.call(this, t, tex); };
    P.deleteTexture = function (tex) { mem.delete(tex); return o.del.call(this, tex); };
    const tb = (type) => (type === 0x1406 ? 4 : type === 0x140B || type === 0x8D61 ? 2 : 1);
    P.texImage2D = function (...a) {
      try {
        const tex = cur.get(a[0] === 0x8513 || (a[0] >= 0x8515 && a[0] <= 0x851A) ? 0x8513 : a[0]);
        if (tex && a[1] === 0) {
          let w, h, fmt, type;
          if (a.length >= 8) { w = a[3]; h = a[4]; fmt = a[6]; type = a[7]; } else { const s = a[5]; w = s.width || s.videoWidth || 0; h = s.height || s.videoHeight || 0; fmt = a[3]; type = a[4]; }
          const ch = fmt === 0x1908 ? 4 : fmt === 0x1907 ? 4 : fmt === 0x8227 ? 2 : fmt === 0x1903 || fmt === 0x1909 ? 1 : 4;
          const key = tex; const prev = a[0] === 0x8513 || a[0] >= 0x8515 ? (mem.get(key) || 0) : 0;
          mem.set(key, prev + w * h * ch * tb(type));
        }
      } catch (e) { /* ignore */ }
      return o.img.apply(this, a);
    };
    if (o.st) P.texStorage2D = function (t, lv, f, w, h) { const tex = cur.get(t); if (tex) { let s = 0; for (let i = 0; i < lv; i++) s += Math.max(1, w >> i) * Math.max(1, h >> i); mem.set(tex, s * (BPP[f] || 4) * (t === 0x8513 ? 6 : 1)); } return o.st.call(this, t, lv, f, w, h); };
    if (o.st3) P.texStorage3D = function (t, lv, f, w, h, d) { const tex = cur.get(t); if (tex) { let s = 0; for (let i = 0; i < lv; i++) s += Math.max(1, w >> i) * Math.max(1, h >> i) * d; mem.set(tex, s * (BPP[f] || 4)); } return o.st3.call(this, t, lv, f, w, h, d); };
    P.generateMipmap = function (t) { const tex = cur.get(t); if (tex && mem.has(tex) && !tex.__mip) { tex.__mip = 1; mem.set(tex, mem.get(tex) * 4 / 3); } return o.gm.call(this, t); };
    P.bindRenderbuffer = function (t, r) { rb = r; return o.brb.call(this, t, r); };
    P.renderbufferStorage = function (t, f, w, h) { if (rb) rbs.set(rb, w * h * (BPP[f] || 4)); return o.rbs.call(this, t, f, w, h); };
    if (o.rbsm) P.renderbufferStorageMultisample = function (t, s, f, w, h) { if (rb) rbs.set(rb, w * h * (BPP[f] || 4) * Math.max(1, s)); return o.rbsm.call(this, t, s, f, w, h); };
    P.deleteRenderbuffer = function (r) { rbs.delete(r); return o.drb.call(this, r); };
  }
};
for (const preset of presets) {
  const ctx = await b.newContext(DEVICES[device] || DESK);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.addInitScript(hook);
  await p.addInitScript((preset) => {
    localStorage.setItem('driftinf.install.v1', 'dismissed');
    // the sandbox has 2 cores: present a typical 8-core device so the default preset is the real one
    try { Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 }); } catch (e) { /* ignore */ }
    if (preset === 'phone') return; // app default for this device
    localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: preset === 'battery' ? 5 : 4, preset, autoQuality: false, lang: 'en', seed: 4242, timeOfDay: 'day', weather: 'clear', traffic: 'low' }));
  }, preset);
  await p.goto(`http://localhost:8080/${app}/`);
  try {
    await p.waitForFunction(() => window.__game && (window.__game.state === 'garage' || window.__game.state === 'menu') && window.__game.frameCount > 2, null, { timeout: 300000, polling: 500 });
  } catch (e) { console.log(JSON.stringify({ preset, error: 'load timeout', errs })); await ctx.close(); continue; }
  for (const cam of ['chase', 'cockpit']) {
    const r = await p.evaluate(async ([cam, preset]) => {
      const g = window.__game;
      if (g.state !== 'playing') {
        g.settings.seed = 4242; g.settings.weather = 'clear'; g.applyWeather(true);
        g.startMode('free'); g.debugTeleport(0, 300, 14);
      }
      g.renderer.setAnimationLoop(null);
      g.adaptiveQuality = () => {};
      g.rig.setMode(cam); g.updateCameraVisibility();
      g.settings.timeOfDay = 'day'; g.hour = 12; g.hourTarget = null;
      const gl = g.renderer.getContext(); const px = new Uint8Array(4);
      const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (let k = 0; k < 10; k++) { g.last = performance.now() - 16.7; g.frame(); sync(); }
      const cpu = [], full = [];
      for (let k = 0; k < 7; k++) {
        sync();
        g.last = performance.now() - 16.7;
        const t0 = performance.now(); g.frame(); const t1 = performance.now(); sync(); const t2 = performance.now();
        cpu.push(t1 - t0); full.push(t2 - t0);
      }
      cpu.sort((a, b) => a - b); full.sort((a, b) => a - b);
      const i = g.renderer.info, m = window.__texMem();
      const c = g.renderer.domElement;
      return { cam, gfxPreset: g.settings.preset, calls: i.render.calls, tris: i.render.triangles, programs: i.programs.length, textures: i.memory.textures, texMB: +m.tex.toFixed(1), rbMB: +m.rb.toFixed(1), px: c.width + 'x' + c.height, mpx: +(c.width * c.height / 1e6).toFixed(2), pr: +g.renderer.getPixelRatio().toFixed(2), cpuMs: +cpu[3].toFixed(1), fullMs: +full[3].toFixed(1), heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(0) : null };
    }, [cam, preset]);
    console.log(JSON.stringify({ app, device, preset, ...r }));
  }
  console.log(errs.length ? 'ERRORS: ' + errs.slice(0, 5).join(' | ') : 'no errors');
  await ctx.close();
}
await b.close();
