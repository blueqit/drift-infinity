// DOM UI: menus, settings, garage, HUD, minimap, popups, touch controls,
// photo mode, toasts. Touch controls live in a dir="ltr" container and use
// physical left/right, so steering never mirrors with the Persian RTL UI.
import { t, setLang, getLang, num, fmtInt } from './i18n.js';
import { PRESETS, DEFAULT_KEYS, isMobile } from './settings.js';
import { tuneRanges, defaultTune, VEHICLE_IDS, VEHICLE_BASE } from './physics/params.js';
import { VEHICLE_INFO } from './render/vehicles.js';
import { BIOMES } from './world/terrain.js';
import { clamp } from './util.js';
import { slotsFor, optionsFor, optionLabel, partsOf, perfSummary, PART_LABELS } from './game/parts.js';

const $ = (id) => document.getElementById(id);
const PAINTS = ['#1846d6', '#0a1f5c', '#2fa8ff', '#e8edf5', '#0d0e12', '#c1121f', '#ff7a00', '#f5c400', '#0e8a5f', '#6b2fd6', '#7f8790', '#e04d8f'];
const WX_ICON = {
  clearNight: '<svg viewBox="0 0 24 24"><path d="M15.5 3.2a8.6 8.6 0 104.9 14.6A7.2 7.2 0 0115.5 3.2z" fill="#dfe8ff"/><circle cx="6" cy="5" r="1" fill="#dfe8ff"/><circle cx="19.5" cy="9" r="0.8" fill="#dfe8ff"/></svg>',
  clear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="#ffd24a"/><g stroke="#ffd24a" stroke-width="2" stroke-linecap="round"><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></g></svg>',
  cloudy: '<svg viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 000-8 6 6 0 00-11.3 1.8A3.2 3.2 0 007 18z" fill="#c9d6ee"/></svg>',
  rain: '<svg viewBox="0 0 24 24"><path d="M7 14h10a4 4 0 000-8 6 6 0 00-11.3 1.8A3.2 3.2 0 007 14z" fill="#9fb3d6"/><g stroke="#5ec8ff" stroke-width="2" stroke-linecap="round"><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/></g></svg>',
  storm: '<svg viewBox="0 0 24 24"><path d="M7 13h10a4 4 0 000-8 6 6 0 00-11.3 1.8A3.2 3.2 0 007 13z" fill="#7d8aa6"/><path d="M12 13l-3 5h3l-2 5 5-7h-3l2-3z" fill="#ffd24a"/></svg>',
  fog: '<svg viewBox="0 0 24 24"><g stroke="#c9d6ee" stroke-width="2" stroke-linecap="round"><path d="M3 8h18M5 12h14M3 16h18M7 20h10"/></g></svg>',
  snow: '<svg viewBox="0 0 24 24"><g stroke="#e8f2ff" stroke-width="1.8" stroke-linecap="round"><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/></g></svg>',
};
const BIOME_MAP_COL = ['#1d5a2c', '#6b6f78', '#b98a52', '#2c6fb0', '#5f9a37'];

export class UI {
  constructor(game) {
    this.game = game;
    this.s = game.settings;
    this.applyLang();
    this.bindMenu();
    this.bindTouch();
    this.setTab = 'graphics';
  }

  // ---------- language ----------
  applyLang() {
    setLang(this.s.lang);
    const fa = getLang() === 'fa';
    document.documentElement.lang = fa ? 'fa' : 'en';
    document.documentElement.dir = fa ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    $('langBtn').textContent = fa ? 'فا · EN' : 'EN · فا';
    this.refreshBest();
    if ($('settings').classList.contains('show')) this.buildSettings();
    if ($('garage').classList.contains('show')) this.buildGarage();
    $('seedLabel').textContent = `${t('seed')}: ${num(this.s.seed)}`;
    // the HUD is laid out LTR (arrows/indicators), but Persian number+unit
    // pairs must read right-to-left: "۵۹ کیلومتر/ساعت", "۱٫۲ کیلومتر"
    document.querySelector('#readout .spd').dir = fa ? 'rtl' : 'ltr';
    $('modeBox').dir = fa ? 'rtl' : 'ltr';
    this._biome = -1; this._mb = null;
    if (this._syncInstall) this._syncInstall();
  }
  refreshBest() {
    const b = this.game.best;
    $('bestDrift').textContent = b.drift ? `${t('best')} ${fmtInt(b.drift)}` : '';
    $('bestKm').textContent = b.totalKm > 0.05 ? `${num(b.totalKm, 1)} ${t('km')}` : '';
    $('seedLabel').textContent = `${t('seed')}: ${num(this.s.seed)}`;
  }

  show(id) { $(id).classList.add('show'); }
  hide(id) { $(id).classList.remove('show'); }
  toast(msg, ms = 2600, onClick) {
    const el = $('toast');
    el.textContent = msg; el.classList.add('show');
    el.onclick = onClick || null;
    el.style.pointerEvents = onClick ? 'auto' : 'none';
    clearTimeout(this._tt);
    if (ms > 0) this._tt = setTimeout(() => el.classList.remove('show'), ms);
  }

  // ---------- menu wiring ----------
  bindMenu() {
    const g = this.game;
    const click = (id, fn) => $(id).addEventListener('click', () => { g.audio.unlock(); g.audio.ui(); fn(); });
    document.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => { g.audio.unlock(); g.audio.ui(); g.startMode(b.dataset.mode); }));
    click('langBtn', () => { this.s.lang = this.s.lang === 'fa' ? 'en' : 'fa'; g.saveSettings(); this.applyLang(); g.onLangChange(); });
    click('settingsBtn', () => this.openSettings());
    click('pSettingsBtn', () => this.openSettings());
    click('garageBtn', () => this.openGarage());
    click('pGarageBtn', () => { this.hide('pause'); this.openGarage(true); });
    click('aboutBtn', () => this.show('about'));
    click('resumeBtn', () => g.resume());
    click('restartBtn', () => g.restart());
    click('quitBtn', () => g.toMenu());
    click('resRetry', () => { this.hide('results'); g.restart(); });
    click('resMenu', () => { this.hide('results'); g.toMenu(); });
    click('pauseBtn', () => g.pause());
    click('photoBtn', () => g.enterPhoto());
    click('pPhotoBtn', () => g.enterPhoto());
    click('captureBtn', () => g.capturePhoto());
    click('exitPhotoBtn', () => g.exitPhoto());
    click('camBtn', () => { g.input.touchEdges.add('camera'); g.input.touch.active = true; });
    document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => {
      g.audio.ui();
      const scr = b.closest('.screen');
      scr.classList.remove('show');
      if (scr.id === 'garage') g.closeGarage();
    }));
    document.querySelectorAll('.screen.modal').forEach((m) => m.addEventListener('click', (e) => {
      if (e.target === m && m.id !== 'pause' && m.id !== 'results') m.classList.remove('show');
    }));
  }

  // ---------- install guide (first launch; menu chip opens it again) ----------
  static isStandalone() {
    try { return !!(navigator.standalone || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: minimal-ui)').matches); } catch (e) { return false; }
  }
  static platform() {
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Android/.test(ua)) return 'android';
    return 'desktop';
  }
  initInstall() {
    const KEY = 'driftinf.install.v1';
    const chip = $('installBtn'), native = $('igNative');
    const standalone = UI.isStandalone();
    const plat = UI.platform();
    $('igAndroid').classList.toggle('mine', plat === 'android');
    $('igIos').classList.toggle('mine', plat === 'ios');
    // the detected platform's steps first
    if (plat === 'ios') $('igIos').parentNode.insertBefore($('igIos'), $('igAndroid'));
    const sync = () => {
      const can = !!window.__installEvt && !window.__installed;
      native.classList.toggle('hidden', !can);
      chip.classList.toggle('hidden', standalone || window.__installed);
      chip.textContent = can ? t('install') : t('installHelp');
    };
    this._syncInstall = sync;
    sync();
    addEventListener('installready', sync);
    chip.onclick = () => { this.game.audio.ui(); this.openInstall(); };
    native.onclick = async () => {
      const e = window.__installEvt; if (!e) return;
      window.__installEvt = null; sync();
      try { e.prompt(); const r = await e.userChoice; if (r && r.outcome === 'accepted') { window.__installed = true; this.hide('install'); } } catch (err) { /* prompt can only be used once */ }
      sync();
    };
    $('igClose').onclick = () => { this.game.audio.ui(); this.hide('install'); try { localStorage.setItem(KEY, 'dismissed'); } catch (e) { /* private mode */ } };
    // first launch: show once (marked as shown right away); never inside the installed app
    let seen = null; try { seen = localStorage.getItem(KEY); } catch (e) { seen = 'na'; }
    if (!standalone && !seen) {
      try { localStorage.setItem(KEY, 'shown'); } catch (e) { /* ignore */ }
      this.openInstall();
    }
  }
  openInstall() { if (this._syncInstall) this._syncInstall(); this.show('install'); }

  openSettings() { this.buildSettings(); this.show('settings'); }
  openGarage(fromPause = false) { this.buildGarage(); this.show('garage'); this.game.openGarage(fromPause); }

  // ---------- settings UI ----------
  field(label, control, val) {
    const f = document.createElement('div'); f.className = 'field';
    const l = document.createElement('label'); l.textContent = label; f.appendChild(l);
    if (val) f.appendChild(val);
    f.appendChild(control);
    return f;
  }
  toggle(get, set) {
    const b = document.createElement('button'); b.className = 'switch' + (get() ? ' on' : '');
    b.setAttribute('role', 'switch');
    b.onclick = () => { set(!get()); b.classList.toggle('on', get()); this.game.audio.ui(); };
    return b;
  }
  select(opts, get, set) {
    const s = document.createElement('select');
    for (const [v, label] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = label; s.appendChild(o); }
    s.value = String(get());
    s.onchange = () => set(s.value);
    return s;
  }
  slider(min, max, step, get, set, fmt = (v) => num(v, step < 0.1 ? 2 : step < 1 ? 1 : 0)) {
    const r = document.createElement('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = get();
    const v = document.createElement('span'); v.className = 'val'; v.textContent = fmt(+r.value);
    r.oninput = () => { v.textContent = fmt(+r.value); set(+r.value); };
    return { r, v };
  }

  buildSettings() {
    const g = this.game, s = this.s;
    const tabs = $('setTabs'), body = $('setBody');
    tabs.innerHTML = '';
    for (const k of ['graphics', 'world', 'audio', 'controls', 'gameplay']) {
      const b = document.createElement('button'); b.textContent = t(k); if (k === this.setTab) b.className = 'on';
      b.onclick = () => { this.setTab = k; g.audio.ui(); this.buildSettings(); };
      tabs.appendChild(b);
    }
    body.innerHTML = '';
    const add = (el) => body.appendChild(el);
    const save = () => g.saveSettings();
    const gfx = (key, apply = true) => (v) => { s.gfx[key] = v; s.preset = 'custom'; save(); if (apply) g.applyGraphics(); const ps = body.querySelector('select[data-preset]'); if (ps) ps.value = 'custom'; };
    if (this.setTab === 'graphics') {
      const ps = this.select([['battery', t('battery')], ['low', t('low')], ['medium', t('medium')], ['high', t('high')], ['ultra', t('ultra')], ['custom', t('custom')]], () => s.preset, (v) => {
        if (v !== 'custom') { s.preset = v; s.gfx = { ...PRESETS[v] }; save(); g.applyGraphics(); this.buildSettings(); }
      });
      ps.dataset.preset = '1';
      add(this.field(t('preset'), ps));
      add(this.field(t('autoQuality'), this.toggle(() => s.autoQuality, (v) => { s.autoQuality = v; save(); })));
      let sl = this.slider(0.5, 1.25, 0.05, () => s.gfx.resScale, gfx('resScale')); add(this.field(t('resScale'), sl.r, sl.v));
      sl = this.slider(400, 1800, 50, () => s.gfx.drawDist, gfx('drawDist')); add(this.field(t('drawDist'), sl.r, sl.v));
      sl = this.slider(0.3, 1.5, 0.05, () => s.gfx.treeDensity, gfx('treeDensity')); add(this.field(t('treeDensity'), sl.r, sl.v));
      sl = this.slider(0, 500, 10, () => s.gfx.treeHQ ?? 300, gfx('treeHQ')); add(this.field(t('treeHQ'), sl.r, sl.v));
      add(this.field(t('grassLevel'), this.select([['0', t('off')], ['1', t('low')], ['2', t('high')], ['3', t('ultra')]], () => s.gfx.grass ?? 0, (v) => gfx('grass')(+v))));
      add(this.field(t('cloudQ'), this.select([['1', t('cloudsLayered')], ['2', t('cloudsVolumetric')]], () => s.gfx.cloudQ ?? 1, (v) => gfx('cloudQ')(+v))));
      add(this.field(t('reflections'), this.toggle(() => !!s.gfx.reflections, gfx('reflections'))));
      add(this.field(t('texSize'), this.select([['256', '256'], ['512', '512'], ['1024', '1024']], () => s.gfx.texSize ?? 1024, (v) => gfx('texSize')(+v))));
      sl = this.slider(0, 400, 10, () => s.gfx.particles, gfx('particles')); add(this.field(t('particles'), sl.r, sl.v));
      add(this.field(t('shadows'), this.toggle(() => s.gfx.shadows, gfx('shadows'))));
      add(this.field(t('post'), this.toggle(() => s.gfx.post, gfx('post'))));
      add(this.field(t('bloom'), this.toggle(() => s.gfx.bloom, gfx('bloom'))));
      add(this.field(t('ssao'), this.toggle(() => s.gfx.ssao, gfx('ssao'))));
      add(this.field(t('msaa'), this.select([['0', t('off')], ['2', '2×'], ['4', '4×']], () => s.gfx.msaa, (v) => gfx('msaa')(+v))));
      add(this.field(t('mirrors'), this.toggle(() => s.gfx.mirrors, gfx('mirrors'))));
      add(this.field(t('clearcoat'), this.toggle(() => !!s.gfx.clearcoat, gfx('clearcoat'))));
      add(this.field(t('carReflect'), this.toggle(() => !!s.gfx.carReflect, gfx('carReflect'))));
      add(this.field(t('godRays'), this.toggle(() => !!s.gfx.godRays, gfx('godRays'))));
      add(this.field(t('motionBlur'), this.toggle(() => !!s.gfx.motionBlur, gfx('motionBlur'))));
      add(this.field(t('nitroBloom'), this.toggle(() => !!s.gfx.nitroBloom, gfx('nitroBloom'))));
      add(this.field(t('physicsHz'), this.select([['120', '120'], ['180', '180'], ['240', '240']], () => s.gfx.physicsHz, (v) => gfx('physicsHz')(+v))));
      add(this.field(t('showFps'), this.toggle(() => s.showFps, (v) => { s.showFps = v; save(); })));
    } else if (this.setTab === 'world') {
      add(this.field(t('weather'), this.select(['auto', 'clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'].map((k) => [k, t('wx_' + k)]), () => s.weather, (v) => { s.weather = v; save(); g.applyWeather(); })));
      add(this.field(t('timeOfDay'), this.select(['dawn', 'day', 'sunset', 'night', 'cycle'].map((k) => [k, t(k)]), () => s.timeOfDay, (v) => { s.timeOfDay = v; save(); g.applyTimeOfDay(); })));
      const sl = this.slider(2, 60, 1, () => s.cycleMinutes || 24, (v) => { s.cycleMinutes = v; save(); }); add(this.field(t('cycleMinutes'), sl.r, sl.v));
      const inp = document.createElement('input'); inp.type = 'number'; inp.value = s.seed; inp.min = 0; inp.max = 2147483647; inp.style.width = '140px';
      add(this.field(t('seed'), inp));
      const rnd = document.createElement('button'); rnd.className = 'btn ghost small'; rnd.textContent = t('randomize');
      rnd.onclick = () => { inp.value = Math.floor(Math.random() * 1e9); };
      const ap = document.createElement('button'); ap.className = 'btn small'; ap.textContent = t('apply');
      ap.onclick = () => { const v = Math.abs(parseInt(inp.value, 10)) % 2147483647 || 1; s.seed = v; save(); this.hide('settings'); g.newWorld(v); this.applyLang(); };
      const wrap = document.createElement('div'); wrap.style.display = 'flex'; wrap.style.gap = '8px'; wrap.append(rnd, ap);
      add(this.field('', wrap));
      const p = document.createElement('p'); p.className = 'help'; p.textContent = t('seedHint'); p.style.gridColumn = '1/-1'; add(p);
    } else if (this.setTab === 'audio') {
      for (const k of ['master', 'engine', 'sfx', 'ambience']) {
        const sl = this.slider(0, 1, 0.05, () => s.volume[k] ?? 0.7, (v) => { s.volume[k] = v; save(); g.audio.setVolumes(s.volume); }, (v) => num(Math.round(v * 100)) + '%');
        add(this.field(t(k), sl.r, sl.v));
      }
    } else if (this.setTab === 'controls') {
      const c = s.controls;
      add(this.field(t('touchMode'), this.select([['buttons', t('buttons')], ['wheel', t('wheel')], ['tilt', t('tilt')]], () => c.touchMode, async (v) => {
        c.touchMode = v; save();
        if (v === 'tilt') { const ok = await g.input.enableTilt(); if (!ok) this.toast('Gyro not available'); } else g.input.disableTilt();
        this.updateTouchLayout();
      })));
      let sl = this.slider(0.4, 2, 0.05, () => c.steerSensitivity, (v) => { c.steerSensitivity = v; save(); }); add(this.field(t('steerSensitivity'), sl.r, sl.v));
      sl = this.slider(0, 0.3, 0.01, () => c.deadzone, (v) => { c.deadzone = v; save(); }); add(this.field(t('deadzone'), sl.r, sl.v));
      sl = this.slider(1, 3, 0.05, () => c.linearity, (v) => { c.linearity = v; save(); }); add(this.field(t('linearity'), sl.r, sl.v));
      sl = this.slider(0.4, 2, 0.05, () => c.steerSpeed, (v) => { c.steerSpeed = v; save(); }); add(this.field(t('steerSpeed'), sl.r, sl.v));
      add(this.field(t('vibration'), this.toggle(() => c.vibration, (v) => { c.vibration = v; save(); })));
      const h = document.createElement('h3'); h.textContent = t('keyBindings'); h.style.gridColumn = '1/-1'; add(h);
      const names = { throttle: 'gas', brake: 'brk', left: '◀', right: '▶', handbrake: 'hbShort', shiftUp: '▲', shiftDown: '▼', clutch: 'Clutch', camera: 'camera', reset: 'reset', nitro: 'nitro', lookBack: 'Look back', lights: 'lights', indLeft: 'indLeft', indRight: 'indRight', hazard: 'hazard', wipers: 'wipers', horn: 'horn', photo: 'photo', map: 'map', pause: 'paused' };
      for (const action of Object.keys(DEFAULT_KEYS)) {
        const b = document.createElement('button'); b.className = 'keybtn';
        const label = () => (s.keys[action] || []).map((k) => k.replace(/^Key/, '').replace(/^Arrow/, '↕').replace('Left', 'L').replace('Right', 'R')).join(' / ');
        b.textContent = label();
        b.onclick = () => {
          b.classList.add('wait'); b.textContent = t('pressKey');
          g.input.listening = (code) => { b.classList.remove('wait'); if (code !== 'Escape') { s.keys[action] = [code, ...(s.keys[action] || []).filter((k) => k !== code)].slice(0, 2); save(); } b.textContent = label(); };
        };
        const nm = names[action];
        add(this.field(t(nm) !== nm ? t(nm) : nm, b));
      }
      const rb = document.createElement('button'); rb.className = 'btn ghost small'; rb.textContent = t('resetKeys');
      rb.onclick = () => { s.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS)); save(); this.buildSettings(); };
      add(this.field('', rb));
    } else if (this.setTab === 'gameplay') {
      add(this.field(t('language'), this.select([['en', 'English'], ['fa', 'فارسی']], () => s.lang, (v) => { s.lang = v; save(); this.applyLang(); g.onLangChange(); })));
      add(this.field(t('units'), this.select([['kmh', t('kmh')], ['mph', t('mph')]], () => s.units, (v) => { s.units = v; save(); g.onLangChange(); })));
      add(this.field(t('transmission'), this.select([['auto', t('auto')], ['manual', t('manual')]], () => s.transmission, (v) => { s.transmission = v; save(); this.updateTouchLayout(); })));
      add(this.field(t('camera'), this.select([['chase', t('chase')], ['cockpit', t('cockpit')], ['hood', t('hood')], ['orbit', t('orbit')]], () => s.camera, (v) => { s.camera = v; save(); })));
      add(this.field(t('showMap'), this.toggle(() => s.showMap, (v) => { s.showMap = v; save(); })));
      add(this.field(t('traffic'), this.select([['off', t('trafficOff')], ['low', t('trafficLow')], ['normal', t('trafficNormal')]], () => s.traffic, (v) => { s.traffic = v; save(); if (g.traffic) g.traffic.setLevel(v); })));
      for (const k of ['abs', 'tcs', 'esc', 'steerAssist', 'autoClutch']) add(this.field(t(k), this.toggle(() => s[k], (v) => { s[k] = v; save(); })));
    }
  }

  // ---------- garage ----------
  buildGarage() {
    const g = this.game, tune = g.tune;
    const body = $('garageBody');
    body.innerHTML = '';
    body.style.gridTemplateColumns = '1fr';
    const add = (el) => body.appendChild(el);
    const apply = () => { g.saveTune(); g.applyTune(); };
    // vehicle picker: one card per vehicle with its key numbers
    const lang = this.s.lang === 'fa' ? 'fa' : 'en';
    const cards = document.createElement('div'); cards.className = 'vcards'; cards.id = 'vehicleCards';
    for (const id of VEHICLE_IDS) {
      const info = VEHICLE_INFO[id], B = VEHICLE_BASE[id];
      const peak = Math.max(...B.torqueCurve.map((p) => p[1]));
      const c = document.createElement('button');
      c.className = 'vcard' + (g.car3d.id === id ? ' on' : ''); c.dataset.vehicle = id;
      c.innerHTML = `<b>${info.kind[lang]}</b><span>${t(info.drive)}</span><small>${num(B.mass)} ${t('kg')} · ${num(peak)} ${t('nm')}</small>`;
      c.onclick = () => { g.switchVehicle(id); g.audio.ui(); this.buildGarage(); };
      cards.appendChild(c);
    }
    add(this.field(t('vehicle'), cards));
    { const inf = VEHICLE_INFO[g.car3d.id]; const cn = document.getElementById('carName'); if (cn) cn.textContent = `${inf.kind[lang]} · ${t(inf.drive)}`; }
    const sw = document.createElement('div'); sw.className = 'swatches';
    for (const c of PAINTS) {
      const b = document.createElement('button'); b.className = 'swatch' + (tune.paint === c ? ' on' : ''); b.style.background = c;
      b.setAttribute('aria-label', c);
      b.onclick = () => { tune.paint = c; sw.querySelectorAll('.swatch').forEach((x) => x.classList.remove('on')); b.classList.add('on'); g.saveTune(); g.car3d.setPaint(c); g.audio.ui(); };
      sw.appendChild(b);
    }
    const pick = document.createElement('input'); pick.type = 'color'; pick.value = tune.paint; pick.style.width = '36px'; pick.style.height = '30px'; pick.style.border = '0'; pick.style.background = 'none';
    pick.oninput = () => { tune.paint = pick.value; g.saveTune(); g.car3d.setPaint(pick.value); };
    sw.appendChild(pick);
    add(this.field(t('paint'), sw));
    // ---- parts: one row of option chips per slot; a tap rebuilds the car at once
    const PL = PART_LABELS[lang];
    const perf = document.createElement('div'); perf.className = 'perf'; perf.id = 'perfBox';
    const showPerf = () => {
      const ps = perfSummary(g.vehicle.p);
      perf.innerHTML = [[PL.power, `${num(Math.round(ps.hp))} ${PL.hp}`], [PL.torque, `${num(Math.round(ps.torque))} ${t('nm')}`], [PL.weight, `${num(Math.round(ps.mass))} ${t('kg')}`], [PL.downforce, num(ps.downforce, 2)], [PL.grip, num(ps.grip, 2)]]
        .map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('');
    };
    showPerf();
    { const f = this.field(PL.perfTitle, perf); f.classList.add('stack'); add(f); }
    const hint = document.createElement('p'); hint.className = 'drag-hint'; hint.textContent = PL.dragHint;
    add(hint);
    const head = document.createElement('h3'); head.className = 'parts-h'; head.textContent = PL.partsTitle; add(head);
    const cur = partsOf(tune);
    for (const slot of slotsFor(g.car3d.id)) {
      const row = document.createElement('div'); row.className = 'pchips'; row.dataset.slot = slot;
      for (const opt of optionsFor(slot, g.car3d.id)) {
        const b = document.createElement('button'); b.className = 'pchip' + (cur[slot] === opt ? ' on' : ''); b.dataset.opt = opt;
        b.textContent = optionLabel(lang, slot, opt);
        b.onclick = () => {
          if (b.classList.contains('on')) return;
          row.querySelectorAll('.pchip').forEach((x) => x.classList.remove('on')); b.classList.add('on');
          g.audio.ui(); g.setPart(slot, opt); showPerf();
        };
        row.appendChild(b);
      }
      { const f = this.field(PL[slot], row); f.classList.add('stack'); add(f); }
    }
    add(this.field(t('drivetrain'), this.select(['RWD', 'AWD', 'FWD'].map((k) => [k, t(k)]), () => tune.drivetrain, (v) => { tune.drivetrain = v; apply(); })));
    add(this.field(t('diff'), this.select(['OPEN', 'LSD', 'LOCKED'].map((k) => [k, t(k)]), () => tune.diff, (v) => { tune.diff = v; apply(); })));
    const RANGES = tuneRanges(g.car3d.id);
    for (const key of Object.keys(RANGES)) {
      const [mn, mx, st] = RANGES[key];
      const sl = this.slider(mn, mx, st, () => tune[key], (v) => { tune[key] = v; apply(); }, (v) => num(v, st < 0.05 ? 2 : st < 1 ? (st < 0.1 ? 2 : 1) : 0));
      add(this.field(t(key), sl.r, sl.v));
    }
    const rb = document.createElement('button'); rb.className = 'btn ghost small'; rb.textContent = t('resetTune');
    rb.onclick = () => { Object.assign(tune, defaultTune(g.car3d.id)); g.saveTune(); g.vehicle.setTune(tune); g.rebuildCar(); this.buildGarage(); };
    add(this.field('', rb));
  }

  // ---------- HUD ----------
  setHudVisible(v) { $('hud').classList.toggle('hidden', !v); }
  updateHud(state) {
    const s = this.s;
    const { car, mode, drift, biome, fps, cameraMode, sys, lights, wiper, weather, temp } = state;
    const kmh = Math.abs(car.forwardSpeed) * 3.6;
    const spd = s.units === 'mph' ? kmh * 0.621371 : kmh;
    $('hud').classList.toggle('hud-cockpit', cameraMode === 'cockpit');
    $('spd').textContent = num(Math.round(spd));
    $('spdUnit').textContent = t(s.units);
    const gear = car.gear === 0 ? 'N' : car.gear < 0 ? 'R' : num(car.gear);
    const gl = $('gearLbl'); gl.textContent = gear; gl.classList.toggle('red', car.rpm > 7600);
    $('rpmFill').style.width = `${(clamp(car.rpm / 8500, 0, 1) * 100).toFixed(1)}%`;
    if (state.nitro) {
      const n = state.nitro, q = Math.round(n.amt * 50) / 50, key = q + (n.on ? 'o' : '') + (n.ready ? 'r' : '');
      if (key !== this._nitroKey) {
        this._nitroKey = key;
        const f = $('nitroFill'); f.style.transform = `scaleX(${q})`; f.classList.toggle('on', n.on);
        const b = $('tNitro'); if (b) { b.style.setProperty('--n', q); b.classList.toggle('empty', !n.ready); }
      }
    }
    const aids = [];
    if (car.tcs < 0.95) aids.push('TCS');
    if (car.escActive) aids.push('ESC');
    if (car.wheels.some((w) => w.abs < 0.9)) aids.push('ABS');
    $('assistLbl').textContent = aids.join(' · ');
    $('indLHud').classList.toggle('on', !!sys.indL);
    $('indRHud').classList.toggle('on', !!sys.indR);
    if (biome !== this._biome) { this._biome = biome; $('biomeChip').textContent = BIOMES[biome].name[getLang()] || BIOMES[biome].name.en; }
    const wxKey = weather.state === 'clear' && state.night > 0.5 ? 'clearNight' : weather.state; // v5: moon on clear nights
    if (wxKey !== this._wx) { this._wx = wxKey; $('wxIcon').innerHTML = WX_ICON[wxKey] || ''; $('wxIcon').title = t('wx_' + weather.state); }
    const tr = Math.round(temp);
    if (tr !== this._temp) { this._temp = tr; $('tempLbl').textContent = `${num(tr)}°`; }
    $('fps').textContent = s.showFps ? `${num(Math.round(fps))} ${t('fps')}` : '';
    $('mapWrap').classList.toggle('hidden', !s.showMap);
    // tool buttons state
    $('tLights').classList.toggle('on', lights === 1);
    $('tLights').classList.toggle('hi', lights === 2);
    $('tIndL').classList.toggle('on', sys.ind < 0 || sys.hazard); $('tIndL').classList.toggle('lit', !!sys.indL);
    $('tIndR').classList.toggle('on', sys.ind > 0 || sys.hazard); $('tIndR').classList.toggle('lit', !!sys.indR);
    $('tHazard').classList.toggle('on', sys.hazard && sys.blinkOn);
    $('tWipers').classList.toggle('on', wiper !== 'off');
    $('wipLbl').textContent = sys.wipers === 'auto' ? 'A' : sys.wipers === 'slow' ? '1' : sys.wipers === 'fast' ? '2' : '';
    $('tHorn').classList.toggle('on', !!sys.horn);
    const box = $('modeBox');
    let html;
    if (mode === 'drift') {
      const live = drift.live();
      const ang = clamp(drift.angle / 70, 0, 1);
      html = `<div class="sub">${t('score')}</div><div class="total">${fmtInt(drift.total)}</div>` +
        (drift.active ? `<div class="live">+${fmtInt(live)}<span class="mult">×${num(drift.mult, drift.mult % 1 ? 1 : 0)}</span></div><div class="angle-bar"><i style="width:${(ang * 100).toFixed(0)}%"></i></div>` : '');
    } else {
      html = `<div class="sub">${t('distance')}</div><div class="total">${num(state.dist / 1000, 1)} ${t('km')}</div>`;
    }
    if (html !== this._mb) { box.innerHTML = html; this._mb = html; }
  }

  // rotating minimap: road around the car, heading up
  drawMinimap(world, car, f) {
    const cv = $('minimap');
    if (!cv || cv.offsetParent === null) return;
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height, R = W / 2;
    const road = world.road;
    const fwd = car.axis(2), left = car.axis(0);
    const scale = R / 420; // 420 m radius
    const cx = car.pos[0], cz = car.pos[2];
    // heading up; the car's left is drawn on the screen's left
    const proj = (x, z) => {
      const dx = x - cx, dz = z - cz;
      const fc = dx * fwd[0] + dz * fwd[2], lc = dx * left[0] + dz * left[2];
      return [R - lc * scale, R - fc * scale];
    };
    ctx.clearRect(0, 0, W, H);
    const b = BIOME_MAP_COL[world.biomeAtRoad(f)] || '#234';
    const grd = ctx.createRadialGradient(R, R, 10, R, R, R);
    grd.addColorStop(0, b + 'cc'); grd.addColorStop(1, '#04102a');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    // water hint
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const i0 = Math.max(0, Math.floor(f - 260)), i1 = Math.min(road.nReady - 1, Math.floor(f + 260));
    for (const [w, c] of [[14, 'rgba(0,0,0,0.45)'], [8, '#dfe9ff']]) {
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath();
      for (let i = i0; i <= i1; i += 2) { const [x, y] = proj(road.x[(i) - road.b], road.z[(i) - road.b]); if (i === i0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // travelled part in blue
    ctx.strokeStyle = '#2f7bff'; ctx.lineWidth = 8; ctx.beginPath();
    for (let i = i0; i <= Math.floor(f); i += 2) { const [x, y] = proj(road.x[(i) - road.b], road.z[(i) - road.b]); if (i === i0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.stroke();
    // car marker
    ctx.fillStyle = '#5ec8ff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(R, R - 16); ctx.lineTo(R + 11, R + 12); ctx.lineTo(R, R + 6); ctx.lineTo(R - 11, R + 12); ctx.closePath(); ctx.fill(); ctx.stroke();
    // north marker rotates with the map (world north = -Z)
    const [nx, ny] = proj(cx, cz - 1000);
    const dx = nx - R, dy = ny - R, L = Math.hypot(dx, dy) || 1;
    const nEl = cv.parentElement.querySelector('.north');
    if (nEl) { const px = 50 + (dx / L) * 40, py = 50 + (dy / L) * 40; nEl.style.left = px + '%'; nEl.style.top = `calc(${py}% - 7px)`; }
  }

  popup(text, cls = 'good') {
    const el = document.createElement('div'); el.className = 'pop ' + cls; el.textContent = text;
    const host = $('popups');
    host.appendChild(el);
    while (host.children.length > 3) host.removeChild(host.firstChild);
    setTimeout(() => el.remove(), 1700);
  }

  // ---------- touch controls ----------
  bindTouch() {
    const g = this.game, T = g.input.touch;
    this.touchCapable = isMobile || (navigator.maxTouchPoints || 0) > 0;
    const hold = (el, on, off, drive = true) => {
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ } g.audio.unlock(); T.active = true; if (drive) T.used = true; on(e); });
      el.addEventListener('pointermove', (e) => { if (el.hasPointerCapture && el.hasPointerCapture(e.pointerId)) on(e, true); });
      el.addEventListener('pointerup', (e) => off(e));
      el.addEventListener('pointercancel', (e) => off(e));
      el.addEventListener('lostpointercapture', (e) => off(e));
    };
    const pedal = (id, key) => {
      const el = $(id);
      hold(el, (e) => {
        const r = el.getBoundingClientRect();
        // pressing lower on the pedal = more pressure (like a real pedal)
        T[key] = clamp(0.55 + (e.clientY - r.top) / r.height * 0.6, 0.55, 1);
        el.classList.add('on');
      }, () => { T[key] = 0; el.classList.remove('on'); });
    };
    pedal('tGas', 'throttle');
    pedal('tBrake', 'brake');
    const hb = $('tHB');
    hold(hb, () => { T.handbrake = 1; hb.classList.add('on'); }, () => { T.handbrake = 0; hb.classList.remove('on'); });
    const edge = (id, name) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); g.audio.unlock(); g.input.touchEdges.add(name); T.active = true; });
    edge('tUp', 'shiftUp'); edge('tDown', 'shiftDown');
    edge('tLights', 'lights'); edge('tIndL', 'indLeft'); edge('tIndR', 'indRight'); edge('tHazard', 'hazard'); edge('tWipers', 'wipers');
    const nb = $('tNitro');
    if (nb) hold(nb, () => { T.nitro = 1; nb.classList.add('on'); }, () => { T.nitro = 0; nb.classList.remove('on'); }, false);
    const horn = $('tHorn');
    hold(horn, () => { T.horn = 1; }, () => { T.horn = 0; }, false);
    // steering buttons: LEFT button always steers left (-1), RIGHT always right (+1)
    const sb = (id, v) => {
      const el = $(id);
      hold(el, () => { T.steer = v; el.classList.add('on'); this._steerBtn = id; }, () => { if (T.steer === v) T.steer = 0; el.classList.remove('on'); });
    };
    sb('tLeft', -1); sb('tRight', 1);
    // on-screen wheel
    const wheel = $('tWheel'), svg = wheel.querySelector('svg');
    let wp = null;
    const wheelAngle = (e) => {
      const r = wheel.getBoundingClientRect();
      return Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2)));
    };
    wheel.addEventListener('pointerdown', (e) => { e.preventDefault(); wheel.setPointerCapture(e.pointerId); wp = { a0: wheelAngle(e), s0: T.steer }; T.used = T.active = true; });
    wheel.addEventListener('pointermove', (e) => {
      if (!wp || !wheel.hasPointerCapture(e.pointerId)) return;
      let d = wheelAngle(e) - wp.a0;
      if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      T.steer = clamp(wp.s0 + d / (Math.PI * 0.6), -1, 1);
    });
    const release = () => { wp = null; T.steer = 0; };
    wheel.addEventListener('pointerup', release); wheel.addEventListener('pointercancel', release);
    this._wheelSvg = svg;
    // desktop: tool row is clickable with the mouse too
    document.addEventListener('touchmove', (e) => { if (!e.target.closest || !e.target.closest('.panel')) e.preventDefault(); }, { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('dblclick', (e) => e.preventDefault());
    this.updateTouchLayout();
  }
  updateTouchLayout() {
    const s = this.s;
    $('hud').classList.toggle('touch-ui', !!this.touchCapable);
    $('tWheel').classList.toggle('hidden', s.controls.touchMode !== 'wheel');
    $('tSteerBtns').classList.toggle('hidden', s.controls.touchMode !== 'buttons');
    document.querySelector('.t-shift').classList.toggle('hidden', s.transmission !== 'manual');
    $('rotate').classList.toggle('enabled', this.touchCapable);
  }
  updateTouchVisual(steer) {
    if (this._wheelSvg && this.touchCapable && this.s.controls.touchMode === 'wheel') this._wheelSvg.style.transform = `rotate(${(steer * 108).toFixed(1)}deg)`;
  }
}
