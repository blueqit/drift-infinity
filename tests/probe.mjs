import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 400)); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await p.addInitScript(() => { localStorage.setItem('driftinf.settings.v1', JSON.stringify({ preset: 'low', gfx: { resScale: 0.5, drawDist: 500, treeDist: 200, treeDensity: 0.5, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 50, mirrors: false, physicsHz: 120, detail: 0.6 } })); });
await p.goto('http://localhost:8080/drift-infinity/');
for (let i = 0; i < 12; i++) {
  await new Promise(r => setTimeout(r, 4000));
  const s = await Promise.race([p.evaluate(() => window.__game ? { st: window.__game.state, fc: window.__game.frameCount, fps: window.__game.fpsAvg } : null), new Promise(r => setTimeout(() => r('eval timeout'), 8000))]);
  console.log(i, JSON.stringify(s));
}
console.log(errs.slice(0, 20).join('\n'));
await b.close();
