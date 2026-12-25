import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 640, height: 400 } })).newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => { localStorage.setItem('driftinf.settings.v1', JSON.stringify({ preset: 'custom', seed: 4242, timeOfDay: 'day', gfx: { resScale: 1, drawDist: 500, treeDist: 200, treeDensity: 0.4, shadows: true, shadowRes: 1024, post: true, bloom: true, ssao: false, msaa: 4, particles: 50, mirrors: false, physicsHz: 120, detail: 1 } })); });
await p.goto('http://localhost:8080/drift-infinity/');
await p.waitForFunction(() => window.__game && window.__game.state === 'menu' && window.__game.frameCount > 3, null, { timeout: 80000, polling: 1000 });
await p.evaluate(() => { const g = window.__game; g.openGarage(false); document.getElementById('menu').classList.remove('show'); g.rig.orbit.auto = false; g.rig.orbit.dist = 5.2; g.rig.orbit.pitch = 0.08; });
const views = (process.argv[2] || '0.4,1.57,2.7,3.6,-1.2').split(',').map(Number);
for (const [i, yaw] of views.entries()) {
  await p.evaluate((y) => { const g = window.__game; g.rig.orbit.yaw = g.vehicle.heading * -1 + Math.PI / 2 + y; g.rig.init = false; }, yaw);
  await p.waitForTimeout(2500);
  await p.screenshot({ path: `/tmp/shots/car${i}.png`, timeout: 60000 });
}
console.log(errs.join('\n'));
await b.close();
