// v2 release screenshots. Each shot runs in its own browser via tests/shot2.mjs.
// usage: node tests/shot.mjs [all|name,name,...] [outDir]
// Fails (exit 1) if any shot logs a console error.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const which = process.argv[2] || 'all';
const out = process.argv[3] || '/workspace/work/shots_v3';
mkdirSync(out, { recursive: true });
const PHONE = { w: 844, h: 390, dpr: 3, touch: true, preset: 'low', gfx: { resScale: 0.5, grass: 1, treeHQ: 120, understorey: true, cloudQ: 2 } };
const V = (vehicle) => ({ settings: { vehicle, traffic: 'off' } });
export const SHOTS = {
  // per vehicle: one chase + one cockpit, across times of day and weathers
  chase_supercar_day: { ...V('supercar'), mode: 'free', cam: 'chase', hour: 11, weather: 'clear', biome: 0, speed: 16, w: 1280, h: 720, wait: 4 },
  cockpit_supercar_night_glarefix: { ...V('supercar'), mode: 'free', cam: 'cockpit', hour: 22.5, weather: 'clear', biome: 4, speed: 14, w: 1280, h: 720, wait: 4, js: 'g.sys.lights = 1;' },
  chase_supercar_night: { ...V('supercar'), mode: 'free', cam: 'chase', hour: 23, weather: 'clear', biome: 4, speed: 14, w: 1280, h: 720, wait: 4, js: 'g.sys.lights = 1;' },
  chase_truck_dusk_rain: { ...V('truck'), mode: 'free', cam: 'chase', hour: 17.6, weather: 'rain', biome: 4, speed: 12, w: 1280, h: 720, wait: 4, js: 'g.sys.lights = 1;' },
  cockpit_truck_night_rain: { ...V('truck'), mode: 'free', cam: 'cockpit', hour: 22.8, weather: 'rain', biome: 0, speed: 12, w: 1280, h: 720, wait: 4, js: "g.sys.lights = 1; g.sys.wipers = 'fast'; g.fastForward(0.4);" },
  chase_truck_night: { ...V('truck'), mode: 'free', cam: 'chase', hour: 23, weather: 'clear', biome: 0, speed: 12, w: 1280, h: 720, wait: 4, js: 'g.sys.lights = 1;' },
  chase_rally_desert_dirt: { ...V('rally'), mode: 'free', cam: 'chase', hour: 15.5, weather: 'clear', biome: 2, speed: 16, w: 1280, h: 720, wait: 4 },
  cockpit_rally_snow: { ...V('rally'), mode: 'free', cam: 'cockpit', hour: 12.5, weather: 'snow', biome: 1, speed: 12, w: 1280, h: 720, wait: 4 },
  chase_muscle_sunset: { ...V('muscle'), mode: 'free', cam: 'chase', hour: 17.35, weather: 'clear', biome: 3, speed: 16, w: 1280, h: 720, wait: 4 },
  cockpit_muscle_dawn_fog: { ...V('muscle'), mode: 'free', cam: 'cockpit', hour: 6.9, weather: 'fog', biome: 4, speed: 14, w: 1280, h: 720, wait: 4, js: 'g.sys.lights = 1;' },
  chase_suv_snow: { ...V('suv'), mode: 'free', cam: 'chase', hour: 13, weather: 'snow', biome: 1, speed: 12, w: 1280, h: 720, wait: 4 },
  cockpit_suv_dawn_rain: { ...V('suv'), mode: 'free', cam: 'cockpit', hour: 7.2, weather: 'rain', biome: 0, speed: 12, w: 1280, h: 720, wait: 4, js: "g.sys.wipers = 'slow'; g.fastForward(0.4);" },
  traffic_day: { settings: { vehicle: 'supercar', traffic: 'normal' }, mode: 'free', cam: 'chase', hour: 10.5, weather: 'cloudy', biome: 4, speed: 18, w: 1280, h: 720, wait: 4,
    js: "g.traffic.setLevel('normal'); for (let k = 0; k < 6; k++) g.traffic.spawn(g.vehicle.wheels[0].hint, true); for (const c of g.traffic.cars) { if (!c.active) continue; c.f = g.vehicle.wheels[0].hint + (c.dir > 0 ? 14 + Math.random() * 30 : 25 + Math.random() * 40); }" },
  garage_fa: { lang: 'fa', w: 1280, h: 720, wait: 3, js2: "g.ui.openGarage();" },
  garage_en: { lang: 'en', w: 1280, h: 720, wait: 3, js2: "g.ui.openGarage();", settings: { vehicle: 'rally' } },
  mobile_hud_fa: { ...PHONE, lang: 'fa', mode: 'free', cam: 'chase', hour: 10, weather: 'cloudy', biome: 4, speed: 18, wait: 4, settings: { controls: { touchMode: 'buttons' }, vehicle: 'muscle', traffic: 'off' } },
  // v4 release set
  v4_cockpit_supercar_clear: { ...V('supercar'), mode: 'free', cam: 'cockpit', hour: 11.5, weather: 'clear', biome: 4, speed: 14, w: 1280, h: 720, wait: 4 },
  v4_dawn: { ...V('supercar'), mode: 'free', cam: 'chase', hour: 6.6, weather: 'clear', biome: 3, speed: 14, w: 1280, h: 720, wait: 4, js: 'g.sys.lights = 1;' },
  v4_sunset: { ...V('supercar'), mode: 'free', cam: 'chase', hour: 17.6, weather: 'clear', biome: 1, speed: 14, w: 1280, h: 720, wait: 4 },
  v4_night: { ...V('supercar'), mode: 'free', cam: 'chase', hour: 22.5, weather: 'clear', biome: 0, speed: 14, w: 1280, h: 720, wait: 4, js: 'g.sys.lights = 1;' },
  v4_rain: { ...V('supercar'), mode: 'free', cam: 'chase', hour: 14, weather: 'rain', biome: 0, speed: 12, w: 1280, h: 720, wait: 4, js: 'g.sys.lights = 1;' },
  v4_snow: { ...V('rally'), mode: 'free', cam: 'chase', hour: 12.5, weather: 'snow', biome: 1, speed: 12, w: 1280, h: 720, wait: 4 },
  v4_texture_closeup: { ...V('rally'), mode: 'free', cam: 'chase', hour: 15, weather: 'clear', biome: 2, speed: 0, w: 1280, h: 720, wait: 4, js: 'g.rig.setMode("orbit"); g.rig.orbit.auto = false; g.rig.orbit.pitch = 0.5; g.rig.orbit.dist = 4.2; g.rig.orbit.yaw = 1.2;' },
  v4_mobile_hud_fa: { ...PHONE, lang: 'fa', mode: 'free', cam: 'chase', hour: 10, weather: 'clear', biome: 0, speed: 18, wait: 4, settings: { controls: { touchMode: 'buttons' }, vehicle: 'supercar', traffic: 'off' } },
  // v5 release set
  v5_cockpit_supercar: { ...V('supercar'), mode: 'free', cam: 'cockpit', hour: 11.5, weather: 'clear', biome: 4, speed: 14, w: 1280, h: 720, wait: 4 },
  v5_cockpit_rally: { ...V('rally'), mode: 'free', cam: 'cockpit', hour: 15, weather: 'clear', biome: 2, speed: 14, w: 1280, h: 720, wait: 4 },
  v5_cockpit_truck: { ...V('truck'), mode: 'free', cam: 'cockpit', hour: 10, weather: 'cloudy', biome: 0, speed: 12, w: 1280, h: 720, wait: 4 },
  v5_ext_muscle_f34: { ...V('muscle'), mode: 'free', cam: 'chase', hour: 16.5, weather: 'clear', biome: 3, speed: 0, w: 1280, h: 720, wait: 4, js: 'g.rig.free.held = true; g.rig.free.yaw = 2.45; g.rig.free.pitch = 0.08;' },
  v5_ext_suv_f34: { ...V('suv'), mode: 'free', cam: 'chase', hour: 11, weather: 'clear', biome: 4, speed: 0, w: 1280, h: 720, wait: 4, js: 'g.rig.free.held = true; g.rig.free.yaw = 2.45; g.rig.free.pitch = 0.08;' },
  v5_sunset: { ...V('supercar'), mode: 'free', cam: 'chase', hour: 17.55, weather: 'clear', biome: 1, speed: 14, w: 1280, h: 720, wait: 4 },
  v5_night: { ...V('supercar'), mode: 'free', cam: 'chase', hour: 22.5, weather: 'clear', biome: 0, speed: 14, w: 1280, h: 720, wait: 4, js: 'g.sys.lights = 1;' },
  v5_rain_wet_road: { ...V('supercar'), mode: 'free', cam: 'chase', hour: 15, weather: 'rain', biome: 0, speed: 12, w: 1280, h: 720, wait: 4, js: 'g.sys.lights = 1; g.weather.roadWet = 1;' },
  v5_mobile_hud_fa: { ...PHONE, lang: 'fa', mode: 'free', cam: 'chase', hour: 10, weather: 'clear', biome: 0, speed: 18, wait: 4, settings: { controls: { touchMode: 'buttons' }, vehicle: 'supercar', traffic: 'off' } },
  v5_garage_en: { lang: 'en', w: 1280, h: 720, wait: 3, js2: "g.ui.openGarage(); for (let k = 0; k < 24; k++) { g.last = performance.now() - 100; g.frame(); }", settings: { vehicle: 'supercar' } },
  // v5.1 release set: real presets (what players get), phone 844x390@3 fa + desktop 1920x1080
  v51_menu_phone_fa: { w: 844, h: 390, dpr: 3, touch: true, real: 'low', lang: 'fa', wait: 3 },
  v51_settings_phone_fa: { w: 844, h: 390, dpr: 3, touch: true, real: 'low', lang: 'fa', wait: 3, js2: "g.ui.setTab = 'graphics'; g.ui.openSettings();" },
  v51_garage_phone_fa: { w: 844, h: 390, dpr: 3, touch: true, real: 'low', lang: 'fa', wait: 3, js2: "g.ui.openGarage(); for (let k = 0; k < 24; k++) { g.last = performance.now() - 100; g.frame(); }" },
  v51_hud_phone_fa: { w: 844, h: 390, dpr: 3, touch: true, real: 'low', lang: 'fa', mode: 'free', cam: 'chase', hour: 10.5, weather: 'clear', biome: 0, speed: 18, wait: 4, settings: { controls: { touchMode: 'buttons' }, vehicle: 'supercar', traffic: 'off' } },
  v51_cockpit_phone_fa: { w: 844, h: 390, dpr: 3, touch: true, real: 'low', lang: 'fa', mode: 'free', cam: 'cockpit', hour: 11, weather: 'clear', biome: 4, speed: 14, wait: 4, settings: { controls: { touchMode: 'buttons' }, vehicle: 'supercar', traffic: 'off' } },
  v51_menu_desk: { w: 1920, h: 1080, real: 'medium', lang: 'en', wait: 3 },
  v51_settings_desk: { w: 1920, h: 1080, real: 'medium', lang: 'en', wait: 3, js2: "g.ui.setTab = 'graphics'; g.ui.openSettings();" },
  v51_garage_desk: { w: 1920, h: 1080, real: 'high', lang: 'en', wait: 3, js2: "g.ui.openGarage(); for (let k = 0; k < 24; k++) { g.last = performance.now() - 100; g.frame(); }", settings: { vehicle: 'supercar' } },
  v51_chase_day: { ...V('supercar'), real: 'ultra', mode: 'free', cam: 'chase', hour: 11, weather: 'clear', biome: 0, speed: 16, w: 1920, h: 1080, wait: 4 },
  v51_cockpit_supercar: { ...V('supercar'), real: 'high', mode: 'free', cam: 'cockpit', hour: 11.5, weather: 'clear', biome: 4, speed: 14, w: 1920, h: 1080, wait: 4 },
  v51_cockpit_truck: { ...V('truck'), real: 'high', mode: 'free', cam: 'cockpit', hour: 10, weather: 'cloudy', biome: 0, speed: 12, w: 1920, h: 1080, wait: 4 },
  v51_cockpit_rally: { ...V('rally'), real: 'high', mode: 'free', cam: 'cockpit', hour: 15, weather: 'clear', biome: 2, speed: 14, w: 1920, h: 1080, wait: 4 },
  v51_cockpit_muscle: { ...V('muscle'), real: 'high', mode: 'free', cam: 'cockpit', hour: 16, weather: 'clear', biome: 3, speed: 14, w: 1920, h: 1080, wait: 4 },
  v51_cockpit_suv: { ...V('suv'), real: 'high', mode: 'free', cam: 'cockpit', hour: 12, weather: 'clear', biome: 0, speed: 14, w: 1920, h: 1080, wait: 4 },
  v51_rain_road: { ...V('supercar'), real: 'high', mode: 'free', cam: 'chase', hour: 15, weather: 'rain', biome: 0, speed: 12, w: 1920, h: 1080, wait: 4, js: 'g.sys.lights = 1; g.weather.roadWet = 1;' },
  v51_night: { ...V('supercar'), real: 'high', mode: 'free', cam: 'chase', hour: 22.5, weather: 'clear', biome: 0, speed: 14, w: 1920, h: 1080, wait: 4, js: 'g.sys.lights = 1;' },
  v51_snow: { ...V('rally'), real: 'medium', mode: 'free', cam: 'chase', hour: 12.5, weather: 'snow', biome: 1, speed: 12, w: 1920, h: 1080, wait: 4 },
  v51_rain_phone_fa: { w: 844, h: 390, dpr: 3, touch: true, real: 'low', lang: 'fa', mode: 'free', cam: 'chase', hour: 15, weather: 'rain', biome: 0, speed: 12, wait: 4, js: 'g.sys.lights = 1; g.weather.roadWet = 1;', settings: { controls: { touchMode: 'buttons' }, vehicle: 'supercar', traffic: 'off' } },
  v51_desert: { ...V('rally'), real: 'medium', mode: 'free', cam: 'chase', hour: 15.5, weather: 'clear', biome: 2, speed: 16, w: 1920, h: 1080, wait: 4 },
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
