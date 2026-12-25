// v2 release screenshots. Each shot runs in its own browser via tests/shot2.mjs.
// usage: node tests/shot.mjs [all|name,name,...] [outDir]
// Fails (exit 1) if any shot logs a console error.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const which = process.argv[2] || 'all';
const out = process.argv[3] || '/workspace/work/shots_v2';
mkdirSync(out, { recursive: true });
const PHONE = { w: 844, h: 390, dpr: 3, touch: true, preset: 'low', gfx: { resScale: 0.5, grass: 1, treeHQ: 120, understorey: true, cloudQ: 2 } };
export const SHOTS = {
  menu_fa: { lang: 'fa', w: 1280, h: 720, wait: 6 },
  menu_en: { lang: 'en', w: 1280, h: 720, wait: 6 },
  desktop_settings: { lang: 'en', w: 1920, h: 1080, preset: 'low', wait: 3, js2: 'g.ui.openSettings();' },
  cockpit_day_forest: { mode: 'free', cam: 'cockpit', hour: 11, weather: 'clear', biome: 0, speed: 16, w: 1280, h: 720, wait: 8 },
  cockpit_rain_night_wipers: { mode: 'free', cam: 'cockpit', hour: 22.5, weather: 'rain', biome: 4, speed: 14, w: 1280, h: 720, wait: 8,
    js: "g.sys.lights = 1; g.sys.wipers = 'fast'; g.fastForward(0.4);" },
  // autopilot drifts until a slide is under way (smoke + score), then keeps driving through the capture
  chase_drift_desert_dirt: { mode: 'drift', cam: 'chase', hour: 16.5, weather: 'clear', biome: 2, speed: 18, w: 1280, h: 720, wait: 2,
    js: 'g.autopilot = true; g.ai.drift = true; g.ai.maxSpeed = 21; g.fastForward(2.5); for (let k = 0; k < 6; k++) { if (g.ai.phase === "grip") { const fr = g.world.road.frameAt(g.vehicle.wheels[0].hint + 15, {}); g.ai.phase = "entry"; g.ai.forceHold = true; g.ai.timer = 0; g.ai.dir = fr.k < 0 ? -1 : 1; } let hit = false; for (let i = 0; i < 25; i++) { g.fastForward(0.1); if (g.drift.active && g.drift.angle > 18 && g.drift.current > 40) { hit = true; break; } } if (hit) break; g.fastForward(1.5); }' },
  snow_mountain: { mode: 'free', cam: 'chase', hour: 13, weather: 'snow', biome: 1, speed: 14, w: 1280, h: 720, wait: 8 },
  lake: { mode: 'free', cam: 'chase', hour: 15.5, weather: 'clear', biome: 3, speed: 14, w: 1280, h: 720, wait: 8 },
  mobile_hud_fa: { ...PHONE, lang: 'fa', mode: 'free', cam: 'chase', hour: 10, weather: 'cloudy', biome: 4, speed: 18, wait: 6, settings: { controls: { touchMode: 'buttons' } } },
  mobile_hud_en: { ...PHONE, lang: 'en', mode: 'free', cam: 'cockpit', hour: 15, weather: 'clear', biome: 0, speed: 18, wait: 6, settings: { controls: { touchMode: 'buttons' } } },
};
const names = which === 'all' ? Object.keys(SHOTS) : which.split(',');
let bad = 0;
for (const name of names) {
  const c = { name, out, ...SHOTS[name] };
  const t0 = Date.now();
  let log = '';
  try { log = execFileSync('node', [new URL('./shot2.mjs', import.meta.url).pathname, JSON.stringify(c)], { encoding: 'utf8', timeout: 600000 }); } catch (e) { log = (e.stdout || '') + (e.stderr || '') + ' CRASH'; }
  const clean = /no errors\s*$/.test(log.trim());
  if (!clean) bad++;
  console.log(`${clean ? 'OK  ' : 'ERR '} ${name}.png (${((Date.now() - t0) / 1000).toFixed(0)} s)${clean ? '' : '\n' + log.trim().split('\n').slice(1).join('\n')}`);
}
console.log(bad ? `SHOTS: ${bad} with errors` : `SHOTS PASS (${names.length})`);
process.exit(bad ? 1 : 0);
