// quick load check: prints distinct console errors (shader compile errors trimmed)
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 800, height: 450 } })).newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { const t = m.text(); const lines = t.split('\n'); const e = lines.filter((l) => /ERROR|error|Error|>/.test(l)).slice(0, 6).join(' | '); errs.push(m.type() + ': ' + (e || lines[0]).slice(0, 500)); } });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 3).join(' ')));
await p.addInitScript(() => { localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 2, preset: 'high', seed: 4242, lang: 'en', gfx: { resScale: 0.5, drawDist: 600, treeDist: 300, treeDensity: 0.8, treeHQ: 200, understorey: true, grass: 1, cloudQ: 2, reflections: true, texSize: 512, shadows: true, shadowRes: 1024, post: true, bloom: true, ssao: false, msaa: 0, particles: 200, mirrors: true, physicsHz: 120, detail: 1 } })); });
const t0 = Date.now();
await p.goto('http://localhost:8080/drift-infinity/');
await p.waitForFunction(() => window.__game && (window.__game.state === 'garage' || /Error/.test(document.querySelector('#loading .hint')?.textContent || '')), null, { timeout: 100000, polling: 500 }).catch(() => errs.push('timeout'));
console.log('menu after', Date.now() - t0, 'ms');
await p.waitForTimeout(+(process.argv[2] || 3000));
if (process.argv[3]) await p.evaluate(process.argv[3]).catch((e) => errs.push('eval: ' + e.message));
await p.waitForTimeout(+(process.argv[4] || 1000));
await p.screenshot({ path: '/tmp/shots/errs.png', timeout: 90000 }).catch((e) => errs.push('shot ' + e.message));
console.log(JSON.stringify(await p.evaluate(() => window.__game && window.__game.stats && window.__game.stats()).catch(() => null)));
console.log([...new Set(errs)].slice(0, 25).join('\n'));
await b.close();
