// Persistent settings (localStorage) with quality presets and mobile detection.
import { DEFAULT_TUNE, defaultTune, VEHICLE_IDS } from './physics/params.js';
// vehicle ids saved by pre-release v3 builds (named vehicles) -> generic type ids
const LEGACY_VEHICLE_IDS = { simorgh: 'supercar', simorghs: 'supercar', alborz: 'truck', alborzhd: 'truck', kavir: 'rally', kavirr: 'rally', rostam: 'muscle', rostamv8: 'muscle', damavand: 'suv', damavand4x4: 'suv', damavand44: 'suv' };
export const migrateVehicleId = (id) => { const k = String(id == null ? '' : id).toLowerCase().replace(/[^a-z0-9]/g, ''); return LEGACY_VEHICLE_IDS[k] || id; };

const KEY = 'driftinf.settings.v1';
const TUNE_KEY = 'driftinf.tune.v1';
const BEST_KEY = 'driftinf.best.v1';

export const isMobile = (() => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const touch = (navigator.maxTouchPoints || 0) > 1;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (touch && /Macintosh/.test(ua));
})();

// Device class (v5). Phones and tablets (iOS and Android alike) are found by
// touch + small screen / mobile UA; low-end ones by deviceMemory /
// hardwareConcurrency where the browser exposes them, else (iOS) by a small
// 2x screen (SE / 8-class iPhones).
export const device = (() => {
  if (typeof navigator === 'undefined') return { cls: 'desktop', lowEnd: false };
  const ua = navigator.userAgent || '';
  const touch = (navigator.maxTouchPoints || 0) > 1;
  const sw = (typeof screen !== 'undefined' && screen.width) || 1280, sh = (typeof screen !== 'undefined' && screen.height) || 720;
  const minSide = Math.min(sw, sh);
  const ios = /iPhone|iPad|iPod/.test(ua) || (touch && /Macintosh/.test(ua));
  const mobUA = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (touch && /Macintosh/.test(ua));
  const cls = !mobUA && !(touch && minSide <= 900) ? 'desktop' : (minSide <= 540 ? 'phone' : 'tablet');
  const mem = navigator.deviceMemory || 0, cores = navigator.hardwareConcurrency || 0;
  const dpr = (typeof devicePixelRatio !== 'undefined' && devicePixelRatio) || 1;
  let lowEnd = false;
  if (cls !== 'desktop') lowEnd = (mem && mem <= 3) || (cores && cores <= 4 && !ios) || (ios && minSide <= 375 && dpr <= 2);
  else lowEnd = (mem && mem <= 4) || (cores && cores <= 2);
  return { cls, lowEnd: !!lowEnd, ios };
})();

// Quality presets (v5: every preset cheaper than v4; phones never start above
// Low). shaderQ picks the terrain/road shader path (0: 2-3 taps, no detail
// noise; 1: 3-4 taps; 2: full). dprCap caps devicePixelRatio before resScale.
// Effect flags: clearcoat (physical car paint), carReflect (planar mirror of
// the car on the wet road), godRays, motionBlur (camera blur, car sharp),
// v5.1 resolution: each preset caps devicePixelRatio then scales it
// (Ultra native up to 3x, High 2x, Medium 1.75x, Low 1.5x, Battery 1.25x).
// Phones/tablets: Medium renders at 0.9 and Low at 1.75 x 0.86 (= 1.5x, so a
// 3x iPhone still gets >= 1.5 effective pixels per CSS pixel on Low).
export const PRESETS = {
  battery: { resScale: 0.75, dprCap: 1.25, drawDist: 440, treeDist: 300, treeDensity: 0.42, treeHQ: 0, lqDist: 0, macroDist: 260, understorey: false, grass: 0, cloudQ: 1, reflections: false, texSize: 256, photoTex: 256, shadows: false, shadowRes: 512, post: false, bloom: false, ssao: false, msaa: 0, particles: 36, mirrors: false, mirrorRate: 0, physicsHz: 120, detail: 0.5, shaderQ: 0, clearcoat: false, carReflect: false, godRays: false, motionBlur: false },
  low: { resScale: 0.85, dprCap: 1.5, drawDist: 520, treeDist: 370, treeDensity: 0.5, treeHQ: 0, lqDist: 0, macroDist: 320, understorey: false, grass: 0, cloudQ: 1, reflections: false, texSize: 256, photoTex: 256, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 60, mirrors: true, mirrorRate: 4, physicsHz: 120, detail: 0.6, shaderQ: 1, clearcoat: false, carReflect: false, godRays: false, motionBlur: false },
  medium: { resScale: 1.0, dprCap: 1.75, drawDist: 780, treeDist: 580, treeDensity: 0.75, treeHQ: 100, lqDist: 0, macroDist: 440, understorey: true, grass: 1, cloudQ: 1, reflections: false, texSize: 512, photoTex: 512, shadows: true, shadowRes: 1024, post: true, bloom: true, ssao: false, msaa: 0, particles: 120, mirrors: true, mirrorRate: 3, physicsHz: 180, detail: 1, shaderQ: 2, clearcoat: true, carReflect: false, godRays: false, motionBlur: false },
  high: { resScale: 1.0, dprCap: 2, drawDist: 1000, treeDist: 760, treeDensity: 0.95, treeHQ: 170, lqDist: 0, macroDist: 520, understorey: true, grass: 2, cloudQ: 2, reflections: true, texSize: 1024, photoTex: 512, shadows: true, shadowRes: 1536, post: true, bloom: true, ssao: false, msaa: 2, particles: 180, mirrors: true, mirrorRate: 2, physicsHz: 240, detail: 1, shaderQ: 2, clearcoat: true, carReflect: true, godRays: true, motionBlur: true },
  ultra: { resScale: 1.0, dprCap: 3, drawDist: 1450, treeDist: 1050, treeDensity: 1.25, treeHQ: 300, lqDist: 0, macroDist: 640, understorey: true, grass: 3, cloudQ: 2, reflections: true, texSize: 1024, photoTex: 512, shadows: true, shadowRes: 4096, post: true, bloom: true, ssao: true, msaa: 4, particles: 300, mirrors: true, mirrorRate: 2, physicsHz: 240, detail: 1, shaderQ: 2, clearcoat: true, carReflect: true, godRays: true, motionBlur: true },
};
// default preset for this device: phones/tablets Low (Battery when low-end),
// desktop Medium (Low on weak machines); never High automatically
export const defaultPreset = () => (device.cls !== 'desktop' ? (device.lowEnd ? 'battery' : 'low') : (device.lowEnd ? 'low' : 'medium'));
// grass levels -> [clumps per grid side, radius m]
// v5.1: thinner grass fields (overdraw is the most expensive layer at the higher v5.1 resolutions)
export const GRASS_LEVELS = [[0, 0], [100, 27], [168, 40], [220, 50]];
export const PRESET_ORDER = ['battery', 'low', 'medium', 'high', 'ultra'];

export const DEFAULT_KEYS = {
  throttle: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  handbrake: ['Space'],
  shiftUp: ['KeyE', 'ShiftLeft'],
  shiftDown: ['KeyQ', 'ControlLeft'],
  clutch: ['KeyK'],
  camera: ['KeyC'],
  reset: ['KeyR'],
  lookBack: ['KeyB'],
  lights: ['KeyL'],
  indLeft: ['KeyZ'],
  indRight: ['KeyX'],
  hazard: ['KeyV'],
  wipers: ['KeyJ'],
  horn: ['KeyH'],
  photo: ['KeyF'],
  map: ['KeyM'],
  pause: ['Escape', 'KeyP'],
};

if (device.cls !== 'desktop') {
  // v6.2 (owner: "too heavy to run"): phones render far fewer pixels. Effective pixel
  // ratio = dprCap x resScale: Battery 0.85, Low 1.1, Medium 1.3 (was 1.06 / 1.5 / 1.58).
  // The HUD is HTML, so it stays sharp; the 3D view is what gets cheaper.
  PRESETS.battery.dprCap = 1.0; PRESETS.battery.resScale = 0.85;
  PRESETS.medium.dprCap = 1.45; PRESETS.medium.resScale = 0.9;
  PRESETS.low.dprCap = 1.25; PRESETS.low.resScale = 0.88;
  // the cabin rear-view mirror is a second render of the whole scene: off on phone Low/Battery
  PRESETS.low.mirrors = false; PRESETS.low.mirrorRate = 0;
  // paid for by cutting what is hard to see on a phone screen: a little draw distance,
  // tree density and rear-mirror rate on Low
  Object.assign(PRESETS.low, { drawDist: 470, treeDist: 330, treeDensity: 0.44, mirrorRate: 5, particles: 48 });
}

export const SETTINGS_VERSION = 8;

export function defaultSettings() {
  const preset = defaultPreset();
  return {
    v: SETTINGS_VERSION,
    lang: (typeof navigator !== 'undefined' && /^fa/i.test(navigator.language || '')) ? 'fa' : 'en',
    preset,
    autoQuality: true,
    gfx: { ...PRESETS[preset] },
    timeOfDay: 'day', // dawn | day | sunset | night (v6: no automatic cycle)
    weather: 'clear', // clear | cloudy | rain | storm | fog | snow (v6: no automatic weather)
    road: 'twoway', // twoway | oneway (v6 start sheet)
    lastMode: 'free',
    camera: 'chase',
    units: 'kmh',
    transmission: 'auto',
    abs: true, tcs: false, esc: false,
    steerAssist: true,
    autoClutch: true,
    showMap: true,
    volume: { master: 0.8, engine: 0.85, sfx: 0.8, ambience: 0.7 },
    controls: { steerSensitivity: 1.0, deadzone: 0.08, linearity: 1.4, steerSpeed: 1.0, touchMode: 'buttons', vibration: true },
    keys: JSON.parse(JSON.stringify(DEFAULT_KEYS)),
    seed: Math.floor(Math.random() * 1e9),
    showFps: false,
    vehicle: 'supercar',
    traffic: preset === 'low' || preset === 'battery' ? 'off' : 'low', // off | low | normal
  };
}

function deepMerge(base, over) {
  if (!over || typeof over !== 'object') return base;
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const k of Object.keys(over)) {
    if (base && typeof base[k] === 'object' && base[k] !== null && !Array.isArray(base[k])) out[k] = deepMerge(base[k], over[k]);
    else out[k] = over[k];
  }
  return out;
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const old = JSON.parse(raw);
      const s = deepMerge(defaultSettings(), old);
      // migrate v1 settings: new key map (X is now the right indicator), new
      // quality fields, weather modes and the default touch steering buttons
      if (!old.v || old.v < 2) {
        s.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS));
        if (PRESETS[s.preset]) s.gfx = { ...PRESETS[s.preset] };
        else s.gfx = { ...PRESETS.high, ...(old.gfx || {}) };
        if (!['auto', 'clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'].includes(s.weather)) s.weather = old.weather === 'wet' ? 'rain' : 'auto';
        s.controls.touchMode = 'buttons';
        delete s.difficulty;
        s.v = 2;
      }
      // v3: vehicle choice + ambient traffic (keep the player's graphics)
      // named presets pick up the v3 values (lighter tree LOD distances)
      if (s.v < 3) { if (PRESETS[s.preset]) s.gfx = { ...PRESETS[s.preset] }; s.v = 3; }
      // v4: named presets pick up the impostor / macro-tile distances; custom keeps its values + new defaults
      if (!old.gfx && PRESETS[s.preset]) s.gfx = { ...PRESETS[s.preset] }; // a preset name alone picks its values
      if (s.v < 4) { if (PRESETS[s.preset]) s.gfx = { ...PRESETS[s.preset] }; else s.gfx = { ...PRESETS.medium, ...s.gfx }; s.v = 4; }
      // v5: named presets pick up the lighter v5 values; phones that were left
      // on an automatically chosen High/Ultra drop to the device default;
      // custom settings keep their values and gain the new fields
      if (s.v < 5) {
        if (PRESETS[s.preset]) {
          if (device.cls !== 'desktop' && s.autoQuality !== false && (s.preset === 'high' || s.preset === 'ultra')) s.preset = defaultPreset();
          s.gfx = { ...PRESETS[s.preset] };
        } else s.gfx = { ...PRESETS.medium, ...s.gfx, dprCap: 1.5, shaderQ: s.gfx && s.gfx.detail < 0.8 ? 1 : 2 };
        s.v = 5; saveSettings(s);
      }
      // v6 (v5.1): a removed feature's key binding / graphics flag is dropped (any
      // key or gfx field the current version does not know);
      // named presets pick up the sharper v5.1 resolution values; custom keeps its own
      if (s.v < 6) {
        if (PRESETS[s.preset]) s.gfx = { ...PRESETS[s.preset] };
        s.v = 6; saveSettings(s);
      }
      // v7 (game v6): no automatic weather / day cycle any more; start-sheet road layout; analogue pedal sliders
      if (s.v < 7) {
        if (!['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'].includes(s.weather)) s.weather = 'clear';
        if (!['dawn', 'day', 'sunset', 'night'].includes(s.timeOfDay)) s.timeOfDay = 'day';
        delete s.cycleMinutes;
        s.v = 7; saveSettings(s);
      }
      // v8 (game v6.2): lighter phone presets -> re-apply the chosen named preset once
      if (s.v < 8) {
        if (PRESETS[s.preset]) s.gfx = { ...PRESETS[s.preset] };
        s.v = 8; saveSettings(s);
      }
      if (!['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'].includes(s.weather)) s.weather = 'clear';
      if (!['dawn', 'day', 'sunset', 'night'].includes(s.timeOfDay)) s.timeOfDay = 'day';
      if (!['twoway', 'oneway'].includes(s.road)) s.road = 'twoway';
      delete s.controls.pedals; // v6.2: touch sliders removed, pedals only
      delete s.cycleMinutes;
      if (s.gfx) for (const k of Object.keys(s.gfx)) if (!(k in PRESETS.medium)) delete s.gfx[k];
      if (s.keys) for (const k of Object.keys(s.keys)) if (!DEFAULT_KEYS[k]) delete s.keys[k];
      if (s.gfx) for (const [k, v] of Object.entries(PRESETS[s.preset] || PRESETS.medium)) if (s.gfx[k] === undefined) s.gfx[k] = v;
      if (s.gfx && s.gfx.photoTex === undefined) s.gfx.photoTex = (PRESETS[s.preset] || PRESETS.medium).photoTex; // v4 photo textures
      s.vehicle = migrateVehicleId(s.vehicle);
      if (!VEHICLE_IDS.includes(s.vehicle)) s.vehicle = 'supercar';
      migrateLegacyTunes();
      if (s.vehicle !== old.vehicle) saveSettings(s);
      if (s.traffic === true) s.traffic = 'low';
      if (!['off', 'low', 'normal'].includes(s.traffic)) s.traffic = s.preset === 'low' || s.preset === 'battery' ? 'off' : 'low';
      for (const k of Object.keys(DEFAULT_KEYS)) if (!s.keys[k]) s.keys[k] = DEFAULT_KEYS[k].slice();
      return s;
    }
  } catch (e) { /* ignore */ }
  const s = defaultSettings();
  saveSettings(s);
  return s;
}
export function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }
// one tune per vehicle (the supercar keeps the v1/v2 key so old tunes survive)
const tuneKey = (id) => (id === 'supercar' ? TUNE_KEY : TUNE_KEY + '.' + id);
// move tunes stored under legacy named ids to the generic id (never overwrite a newer one)
function migrateLegacyTunes() {
  try {
    for (const old of Object.keys(LEGACY_VEHICLE_IDS)) {
      const raw = localStorage.getItem(TUNE_KEY + '.' + old); if (raw == null) continue;
      const id = LEGACY_VEHICLE_IDS[old];
      if (localStorage.getItem(tuneKey(id)) == null) { const t = JSON.parse(raw); t.vehicle = id; localStorage.setItem(tuneKey(id), JSON.stringify(t)); }
      localStorage.removeItem(TUNE_KEY + '.' + old);
    }
  } catch (e) { /* ignore */ }
}
export function loadTune(id = 'supercar') {
  id = migrateVehicleId(id);
  if (!VEHICLE_IDS.includes(id)) id = 'supercar';
  try { const raw = localStorage.getItem(tuneKey(id)); if (raw) return { ...defaultTune(id), ...JSON.parse(raw), vehicle: id }; } catch (e) { /* ignore */ }
  return defaultTune(id);
}
export function saveTune(t) { try { localStorage.setItem(tuneKey(t.vehicle || 'supercar'), JSON.stringify(t)); } catch (e) { /* ignore */ } }
export function loadBest() {
  try { const raw = localStorage.getItem(BEST_KEY); if (raw) return JSON.parse(raw); } catch (e) { /* ignore */ }
  return { drift: 0, driftCombo: 0, totalKm: 0 };
}
export function saveBest(b) { try { localStorage.setItem(BEST_KEY, JSON.stringify(b)); } catch (e) { /* ignore */ } }
