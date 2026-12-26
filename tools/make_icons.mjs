// Renders the Infinity Drift icons (needs playwright at /tmp/tools): node tools/make_icons.mjs
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
import { writeFileSync } from 'node:fs';
import { iconSVG } from './icon.svg.mjs';
const out = new URL('../icons/', import.meta.url).pathname;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
const jobs = [
  ['icon-512.png', 512, { safe: 1 }], ['icon-192.png', 192, { safe: 1 }],
  ['maskable-512.png', 512, { safe: 0.82 }], ['maskable-192.png', 192, { safe: 0.82 }],
  ['apple-touch-icon.png', 180, { safe: 0.9 }], ['favicon-32.png', 32, { safe: 1.7, round: true }],
];
for (const [name, size, o] of jobs) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<html><body style="margin:0;background:transparent">${iconSVG(o).replace('<svg ', `<svg style="width:${size}px;height:${size}px;display:block" `)}</body></html>`);
  await p.screenshot({ path: out + name, omitBackground: true });
  console.log(name);
}
writeFileSync(out + 'icon.svg', iconSVG({ safe: 1 }));
await b.close();
