// DOM UI: menus, settings, garage, HUD, popups, touch controls, toasts.
import { t, setLang, getLang, num, fmtInt } from './i18n.js';
import { PRESETS, DEFAULT_KEYS, isMobile } from './settings.js';
import { TUNE_RANGES, DEFAULT_TUNE } from './physics/params.js';
import { BIOMES } from './world/terrain.js';
import { clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const PAINTS = ['#c1121f', '#f2f2f0', '#0f0f12', '#1f4fd1', '#ff7a00', '#f5c400', '#0e8a5f', '#6b2fd6', '#7f8790', '#e04d8f'];

export class UI {
  constructor(game) {
    this.game = game;
    this.s = game.settings;
    this.stack = [];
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
  }
  refreshBest() {
    const b = this.game.best;
    $('bestDrift').textContent = b.drift ? `${t('best')} ${fmtInt(b.drift)}` : '';
    $('bestAttack').textContent = b.attackDist ? `${t('best')} ${num(b.attackDist / 1000, 2)} ${t('km')}` : '';
  }

  show(id) { const el = $(id); el.classList.add('show'); }
  hide(id) { const el = $(id); el.classList.remove('show'); }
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
    document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => {
      g.audio.ui();
      const scr = b.closest('.screen');
      scr.classList.remove('show');
      if (scr.id === 'garage') g.closeGarage();
    }));
    // clicking the dim backdrop closes modals
    document.querySelectorAll('.screen.modal').forEach((m) => m.addEventListener('click', (e) => {
      if (e.target === m && m.id !== 'pause' && m.id !== 'results') m.classList.remove('show');
    }));
  }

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
    const wrap = document.createDocumentFragment();
    const r = document.createElement('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = get();
    const v = document.createElement('span'); v.className = 'val'; v.textContent = fmt(+r.value);
    r.oninput = () => { v.textContent = fmt(+r.value); set(+r.value); };
    return { r, v };
  }

  buildSettings() {
    const g = this.game, s = this.s;
    const tabs = $('setTabs'), body = $('setBody');
    tabs.innerHTML = '';
    for (const k of ['graphics', 'audio', 'controls', 'gameplay', 'world']) {
      const b = document.createElement('button'); b.textContent = t(k); if (k === this.setTab) b.className = 'on';
      b.onclick = () => { this.setTab = k; g.audio.ui(); this.buildSettings(); };
      tabs.appendChild(b);
    }
    body.innerHTML = '';
    const add = (el) => body.appendChild(el);
    const save = () => g.saveSettings();
    const gfx = (key, apply = true) => (v) => { s.gfx[key] = v; s.preset = 'custom'; save(); if (apply) g.applyGraphics(); const ps = body.querySelector('select[data-preset]'); if (ps) ps.value = 'custom'; };
    if (this.setTab === 'graphics') {
      const ps = this.select([['low', t('low')], ['medium', t('medium')], ['high', t('high')], ['ultra', t('ultra')], ['custom', t('custom')]], () => s.preset, (v) => {
        if (v !== 'custom') { s.preset = v; s.gfx = { ...PRESETS[v] }; save(); g.applyGraphics(); this.buildSettings(); }
      });
      ps.dataset.preset = '1';
      add(this.field(t('preset'), ps));
      let sl = this.slider(0.5, 1.25, 0.05, () => s.gfx.resScale, gfx('resScale')); add(this.field(t('resScale'), sl.r, sl.v));
      sl = this.slider(500, 1800, 50, () => s.gfx.drawDist, gfx('drawDist')); add(this.field(t('drawDist'), sl.r, sl.v));
      sl = this.slider(0.3, 1.5, 0.05, () => s.gfx.treeDensity, gfx('treeDensity')); add(this.field(t('treeDensity'), sl.r, sl.v));
      sl = this.slider(0, 400, 10, () => s.gfx.particles, gfx('particles')); add(this.field(t('particles'), sl.r, sl.v));
      add(this.field(t('shadows'), this.toggle(() => s.gfx.shadows, gfx('shadows'))));
      add(this.field(t('post'), this.toggle(() => s.gfx.post, gfx('post'))));
      add(this.field(t('bloom'), this.toggle(() => s.gfx.bloom, gfx('bloom'))));
      add(this.field(t('ssao'), this.toggle(() => s.gfx.ssao, gfx('ssao'))));
      add(this.field(t('msaa'), this.select([['0', t('off')], ['4', '4×']], () => s.gfx.msaa, (v) => gfx('msaa')(+v))));
      add(this.field(t('mirrors'), this.toggle(() => s.gfx.mirrors, gfx('mirrors'))));
      add(this.field(t('physicsHz'), this.select([['120', '120'], ['180', '180'], ['240', '240']], () => s.gfx.physicsHz, (v) => gfx('physicsHz')(+v))));
      add(this.field(t('showFps'), this.toggle(() => s.showFps, (v) => { s.showFps = v; save(); })));
    } else if (this.setTab === 'audio') {
      for (const k of ['master', 'engine', 'sfx']) {
        const sl = this.slider(0, 1, 0.05, () => s.volume[k], (v) => { s.volume[k] = v; save(); g.audio.setVolumes(s.volume); }, (v) => num(Math.round(v * 100)) + '%');
        add(this.field(t(k), sl.r, sl.v));
      }
    } else if (this.setTab === 'controls') {
      const c = s.controls;
      let sl = this.slider(0.4, 2, 0.05, () => c.steerSensitivity, (v) => { c.steerSensitivity = v; save(); }); add(this.field(t('steerSensitivity'), sl.r, sl.v));
      sl = this.slider(0, 0.3, 0.01, () => c.deadzone, (v) => { c.deadzone = v; save(); }); add(this.field(t('deadzone'), sl.r, sl.v));
      sl = this.slider(1, 3, 0.05, () => c.linearity, (v) => { c.linearity = v; save(); }); add(this.field(t('linearity'), sl.r, sl.v));
      sl = this.slider(0.4, 2, 0.05, () => c.steerSpeed, (v) => { c.steerSpeed = v; save(); }); add(this.field(t('steerSpeed'), sl.r, sl.v));
      add(this.field(t('touchMode'), this.select([['wheel', t('wheel')], ['tilt', t('tilt')], ['buttons', t('buttons')]], () => c.touchMode, async (v) => {
        c.touchMode = v; save();
        if (v === 'tilt') { const ok = await g.input.enableTilt(); if (!ok) this.toast('Gyro not available'); } else g.input.disableTilt();
        this.updateTouchLayout();
      })));
      add(this.field(t('vibration'), this.toggle(() => c.vibration, (v) => { c.vibration = v; save(); })));
      // key bindings
      const h = document.createElement('h3'); h.textContent = t('keyBindings'); h.style.gridColumn = '1/-1'; add(h);
      const names = { throttle: 'gas', brake: 'brk', left: '◀', right: '▶', handbrake: 'hbShort', shiftUp: '▲', shiftDown: '▼', clutch: 'Clutch', camera: 'camera', reset: 'reset', lookBack: 'Look back', lights: 'lights', pause: 'paused' };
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
      add(this.field(t('camera'), this.select([['cockpit', t('cockpit')], ['chase', t('chase')], ['hood', t('hood')], ['orbit', t('orbit')]], () => s.camera, (v) => { s.camera = v; save(); })));
      add(this.field(t('timeOfDay'), this.select(['dawn', 'day', 'sunset', 'night', 'cycle'].map((k) => [k, t(k)]), () => s.timeOfDay, (v) => { s.timeOfDay = v; save(); g.applyTimeOfDay(); })));
      add(this.field(t('weather'), this.select([['dry', t('dry')], ['wet', t('wet')]], () => s.weather, (v) => { s.weather = v; save(); g.applyWeather(); })));
      add(this.field(t('difficulty'), this.select(['easy', 'normal', 'hard'].map((k) => [k, t(k)]), () => s.difficulty, (v) => { s.difficulty = v; save(); })));
      for (const k of ['abs', 'tcs', 'esc', 'steerAssist', 'autoClutch']) add(this.field(t(k), this.toggle(() => s[k], (v) => { s[k] = v; save(); })));
    } else if (this.setTab === 'world') {
      const inp = document.createElement('input'); inp.type = 'number'; inp.value = s.seed; inp.min = 0; inp.max = 2147483647; inp.style.width = '140px';
      add(this.field(t('seed'), inp));
      const rnd = document.createElement('button'); rnd.className = 'btn ghost small'; rnd.textContent = t('randomize');
      rnd.onclick = () => { inp.value = Math.floor(Math.random() * 1e9); };
      const ap = document.createElement('button'); ap.className = 'btn small'; ap.textContent = t('apply');
      ap.onclick = () => { const v = Math.abs(parseInt(inp.value, 10)) % 2147483647 || 1; s.seed = v; save(); this.hide('settings'); g.newWorld(v); this.applyLang(); };
      const wrap = document.createElement('div'); wrap.style.display = 'flex'; wrap.style.gap = '8px'; wrap.append(rnd, ap);
      add(this.field('', wrap));
      const p = document.createElement('p'); p.className = 'help'; p.textContent = t('seedHint'); p.style.gridColumn = '1/-1'; add(p);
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
    // paint
    const sw = document.createElement('div'); sw.className = 'swatches';
    for (const c of PAINTS) {
      const b = document.createElement('button'); b.className = 'swatch' + (tune.paint === c ? ' on' : ''); b.style.background = c;
      b.onclick = () => { tune.paint = c; sw.querySelectorAll('.swatch').forEach((x) => x.classList.remove('on')); b.classList.add('on'); g.saveTune(); g.car3d.setPaint(c); g.audio.ui(); };
      sw.appendChild(b);
    }
    add(this.field(t('paint'), sw));
    add(this.field(t('drivetrain'), this.select(['RWD', 'AWD', 'FWD'].map((k) => [k, t(k)]), () => tune.drivetrain, (v) => { tune.drivetrain = v; apply(); })));
    add(this.field(t('diff'), this.select(['OPEN', 'LSD', 'LOCKED'].map((k) => [k, t(k)]), () => tune.diff, (v) => { tune.diff = v; apply(); })));
    for (const key of Object.keys(TUNE_RANGES)) {
      const [mn, mx, st] = TUNE_RANGES[key];
      const sl = this.slider(mn, mx, st, () => tune[key], (v) => { tune[key] = v; apply(); }, (v) => num(v, st < 0.05 ? 2 : st < 1 ? (st < 0.1 ? 2 : 1) : 0));
      add(this.field(t(key), sl.r, sl.v));
    }
    const rb = document.createElement('button'); rb.className = 'btn ghost small'; rb.textContent = t('resetTune');
    rb.onclick = () => { Object.assign(tune, DEFAULT_TUNE); apply(); g.car3d.setPaint(tune.paint); this.buildGarage(); };
    add(this.field('', rb));
  }

  // ---------- HUD ----------
  setHudVisible(v) { $('hud').classList.toggle('hidden', !v); }
  updateHud(state) {
    const s = this.s;
    const { car, mode, drift, attack, biome, fps, cameraMode } = state;
    const kmh = Math.abs(car.forwardSpeed) * 3.6;
    const spd = s.units === 'mph' ? kmh * 0.621371 : kmh;
    $('hud').classList.toggle('hud-cockpit', cameraMode === 'cockpit');
    $('spd').textContent = num(Math.round(spd));
    $('spdUnit').textContent = t(s.units);
    const gear = car.gear === 0 ? 'N' : car.gear < 0 ? 'R' : num(car.gear);
    $('gearLbl').textContent = gear;
    const frac = clamp(car.rpm / 8500, 0, 1);
    $('rpmArc').style.strokeDashoffset = String(252 * (1 - frac));
    $('rpmArc').style.stroke = car.rpm > 7600 ? '#ff3b46' : '';
    const aids = [];
    if (car.tcs < 0.95) aids.push('TCS');
    if (car.escActive) aids.push('ESC');
    if (car.wheels.some((w) => w.abs < 0.9)) aids.push('ABS');
    $('assistLbl').textContent = aids.join(' · ');
    if (biome !== this._biome) { this._biome = biome; $('biomeChip').textContent = BIOMES[biome].name[getLang()] || BIOMES[biome].name.en; }
    $('fps').textContent = s.showFps ? `${num(Math.round(fps))} ${t('fps')}` : '';
    // mode box
    const box = $('modeBox');
    if (mode === 'drift') {
      const live = drift.live();
      const ang = clamp(drift.angle / 70, 0, 1);
      const html = `<div class="sub">${t('score')}</div><div class="total">${fmtInt(drift.total)}</div>` +
        (drift.active ? `<div class="live">+${fmtInt(live)}<span class="mult">×${num(drift.mult, drift.mult % 1 ? 1 : 0)}</span></div><div class="angle-bar"><i style="width:${(ang * 100).toFixed(0)}%"></i></div>` : '');
      if (html !== this._mb) { box.innerHTML = html; this._mb = html; }
    } else if (mode === 'attack') {
      const tm = attack.time;
      const html = `<div class="timer ${tm < 10 ? 'low' : ''}">${num(tm, 1)}</div><div class="sub">${t('distance')} ${num(attack.distance / 1000, 2)} ${t('km')} · ${t('checkpoint')} ${num(Math.max(0, (attack.nextCpS() - car.wheels[0].hint * 2)) | 0)} ${t('m')}</div>` +
        (drift.active ? `<div class="live">+${fmtInt(drift.live())}<span class="mult">×${num(drift.mult, drift.mult % 1 ? 1 : 0)}</span></div>` : '');
      if (html !== this._mb) { box.innerHTML = html; this._mb = html; }
    } else {
      const html = `<div class="sub">${t('distance')}</div><div class="total">${num(state.dist / 1000, 1)} ${t('km')}</div>`;
      if (html !== this._mb) { box.innerHTML = html; this._mb = html; }
    }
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
    const show = isMobile || (navigator.maxTouchPoints || 0) > 0;
    this.touchCapable = show;
    const pedal = (id, key) => {
      const el = $(id);
      const set = (e, on) => {
        e.preventDefault();
        if (on) {
          // analog: lower on the pedal = more pressure
          const r = el.getBoundingClientRect();
          const v = clamp(1.15 - (e.clientY - r.top) / r.height * 0.6, 0.55, 1);
          T[key] = v; el.classList.add('on'); T.used = true; T.active = true;
        } else { T[key] = 0; el.classList.remove('on'); }
      };
      el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); set(e, true); g.audio.unlock(); });
      el.addEventListener('pointermove', (e) => { if (el.hasPointerCapture(e.pointerId)) set(e, true); });
      el.addEventListener('pointerup', (e) => set(e, false));
      el.addEventListener('pointercancel', (e) => set(e, false));
    };
    pedal('tGas', 'throttle');
    pedal('tBrake', 'brake');
    const hb = $('tHB');
    hb.addEventListener('pointerdown', (e) => { e.preventDefault(); hb.setPointerCapture(e.pointerId); T.handbrake = 1; hb.classList.add('on'); T.used = T.active = true; });
    const hbOff = () => { T.handbrake = 0; hb.classList.remove('on'); };
    hb.addEventListener('pointerup', hbOff); hb.addEventListener('pointercancel', hbOff);
    const edge = (id, name) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); g.input.touchEdges.add(name); T.active = true; });
    edge('tUp', 'shiftUp'); edge('tDown', 'shiftDown'); edge('tCam', 'camera');
    // wheel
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
    // buttons mode
    const sb = (id, v) => {
      const el = $(id);
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); T.steer = v; T.used = T.active = true; });
      const off = () => { if (T.steer === v) T.steer = 0; };
      el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off);
    };
    sb('tLeft', -1); sb('tRight', 1);
    document.addEventListener('touchmove', (e) => { if (!e.target.closest || !e.target.closest('.panel')) e.preventDefault(); }, { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('dblclick', (e) => e.preventDefault());
    this.updateTouchLayout();
  }
  updateTouchLayout() {
    const s = this.s;
    $('touch').classList.toggle('hidden', !this.touchCapable);
    $('hud').classList.toggle('touch-ui', !!this.touchCapable);
    $('tWheel').classList.toggle('hidden', s.controls.touchMode !== 'wheel');
    $('tSteerBtns').classList.toggle('hidden', s.controls.touchMode !== 'buttons');
    document.querySelector('.t-shift').classList.toggle('hidden', s.transmission !== 'manual');
    $('rotate').classList.toggle('enabled', this.touchCapable);
  }
  updateTouchVisual(steer) {
    if (this._wheelSvg && this.touchCapable) this._wheelSvg.style.transform = `rotate(${(steer * 108).toFixed(1)}deg)`;
  }
}
