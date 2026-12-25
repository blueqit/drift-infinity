// usage: node shot.mjs <name> <w> <h> <preset> <action-js> <waitSec>
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const [name = 'menu', W = '800', H = '450', preset = 'low', action = '', wait = '20', lang = 'en', extra = '{}'] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctxOpts = { viewport: { width: +W, height: +H } };
Object.assign(ctxOpts, JSON.parse(extra));
const p = await (await b.newContext(ctxOpts)).newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 300)); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
const PRESETS = {
  low: { resScale: 0.6, drawDist: 600, treeDist: 260, treeDensity: 0.55, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 80, mirrors: false, physicsHz: 120, detail: 0.6 },
  high: { resScale: 1.0, drawDist: 1100, treeDist: 480, treeDensity: 1.0, shadows: true, shadowRes: 2048, post: true, bloom: true, ssao: false, msaa: 4, particles: 260, mirrors: true, physicsHz: 240, detail: 1 },
  ultra: { resScale: 1.0, drawDist: 1450, treeDist: 600, treeDensity: 1.25, shadows: true, shadowRes: 4096, post: true, bloom: true, ssao: true, msaa: 4, particles: 400, mirrors: true, physicsHz: 240, detail: 1 },
};
await p.addInitScript(([g, lang, tod]) => { localStorage.setItem('driftinf.settings.v1', JSON.stringify({ preset: 'custom', gfx: g, lang, seed: 4242, timeOfDay: tod || 'sunset' })); }, [PRESETS[preset], lang, process.env.TOD]);
await p.goto('http://localhost:8080/drift-infinity/');
await p.waitForFunction(() => window.__game && window.__game.state === 'menu' && window.__game.frameCount > 3, null, { timeout: 80000, polling: 1000 });
if (action) await p.evaluate(action);
await p.waitForTimeout(+wait * 1000);
await p.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
await p.waitForTimeout(300);
console.log('visible screens:', await p.evaluate(() => [...document.querySelectorAll('.screen.show')].map(e => e.id).join(',')));
await p.screenshot({ path: `/tmp/shots/${name}.png`, timeout: 60000 });
console.log(JSON.stringify(await p.evaluate(() => window.__game.stats())));
console.log(errs.filter(e => !e.includes('sw.js') && !e.includes('ServiceWorker')).slice(0, 20).join('\n'));
await b.close();
