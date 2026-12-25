// Persistent settings (localStorage) with quality presets and mobile detection.
import { DEFAULT_TUNE } from './physics/params.js';

const KEY = 'driftinf.settings.v1';
const TUNE_KEY = 'driftinf.tune.v1';
const BEST_KEY = 'driftinf.best.v1';

export const isMobile = (() => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const touch = (navigator.maxTouchPoints || 0) > 1;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (touch && /Macintosh/.test(ua));
})();

// Low / Medium stay light for phones: no GPU grass on Low, sparse grass on
// Medium, LQ trees beyond a short range, layered (not ray-marched) clouds,
// no water reflections. High / Ultra go all-out.
export const PRESETS = {
  low: { resScale: 0.7, drawDist: 600, treeDist: 260, treeDensity: 0.55, treeHQ: 0, understorey: false, grass: 0, cloudQ: 1, reflections: false, texSize: 512, shadows: false, shadowRes: 1024, post: false, bloom: false, ssao: false, msaa: 0, particles: 80, mirrors: false, physicsHz: 120, detail: 0.6 },
  medium: { resScale: 0.85, drawDist: 850, treeDist: 380, treeDensity: 0.8, treeHQ: 150, understorey: true, grass: 1, cloudQ: 1, reflections: false, texSize: 512, shadows: true, shadowRes: 1024, post: true, bloom: true, ssao: false, msaa: 0, particles: 160, mirrors: false, physicsHz: 180, detail: 1 },
  high: { resScale: 1.0, drawDist: 1100, treeDist: 480, treeDensity: 1.0, treeHQ: 300, understorey: true, grass: 2, cloudQ: 2, reflections: true, texSize: 1024, shadows: true, shadowRes: 2048, post: true, bloom: true, ssao: false, msaa: 4, particles: 260, mirrors: true, physicsHz: 240, detail: 1 },
  ultra: { resScale: 1.0, drawDist: 1450, treeDist: 600, treeDensity: 1.25, treeHQ: 430, understorey: true, grass: 3, cloudQ: 2, reflections: true, texSize: 1024, shadows: true, shadowRes: 4096, post: true, bloom: true, ssao: true, msaa: 4, particles: 400, mirrors: true, physicsHz: 240, detail: 1 },
};
// grass levels -> [clumps per grid side, radius m]
export const GRASS_LEVELS = [[0, 0], [110, 28], [190, 42], [260, 55]];
export const PRESET_ORDER = ['low', 'medium', 'high', 'ultra'];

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

export const SETTINGS_VERSION = 2;

export function defaultSettings() {
  const preset = isMobile ? 'low' : 'high';
  return {
    v: SETTINGS_VERSION,
    lang: (typeof navigator !== 'undefined' && /^fa/i.test(navigator.language || '')) ? 'fa' : 'en',
    preset,
    autoQuality: true,
    gfx: { ...PRESETS[preset] },
    timeOfDay: 'cycle', // dawn | day | sunset | night | cycle
    cycleMinutes: 24, // length of a full day when cycling
    weather: 'auto', // auto | clear | cloudy | rain | storm | fog | snow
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
      if (!old.v || old.v < SETTINGS_VERSION) {
        s.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS));
        if (PRESETS[s.preset]) s.gfx = { ...PRESETS[s.preset] };
        else s.gfx = { ...PRESETS.high, ...(old.gfx || {}) };
        if (!['auto', 'clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'].includes(s.weather)) s.weather = old.weather === 'wet' ? 'rain' : 'auto';
        s.controls.touchMode = 'buttons';
        delete s.difficulty;
        s.v = SETTINGS_VERSION;
      }
      for (const k of Object.keys(DEFAULT_KEYS)) if (!s.keys[k]) s.keys[k] = DEFAULT_KEYS[k].slice();
      return s;
    }
  } catch (e) { /* ignore */ }
  const s = defaultSettings();
  saveSettings(s);
  return s;
}
export function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }
export function loadTune() {
  try { const raw = localStorage.getItem(TUNE_KEY); if (raw) return { ...DEFAULT_TUNE, ...JSON.parse(raw) }; } catch (e) { /* ignore */ }
  return { ...DEFAULT_TUNE };
}
export function saveTune(t) { try { localStorage.setItem(TUNE_KEY, JSON.stringify(t)); } catch (e) { /* ignore */ } }
export function loadBest() {
  try { const raw = localStorage.getItem(BEST_KEY); if (raw) return JSON.parse(raw); } catch (e) { /* ignore */ }
  return { drift: 0, driftCombo: 0, totalKm: 0 };
}
export function saveBest(b) { try { localStorage.setItem(BEST_KEY, JSON.stringify(b)); } catch (e) { /* ignore */ } }
