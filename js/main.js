// Drift Infinity — main orchestrator: renderer, streaming world, physics loop,
// game modes, cameras, audio and UI.
import * as THREE from '../vendor/three.module.min.js';
import { World } from './world/world.js';
import { BIOMES } from './world/terrain.js';
import { DS, EDGE, HALF_W } from './world/road.js';
import { Vehicle } from './physics/vehicle.js';
import { AutoPilot } from './physics/ai.js';
import { U } from './render/shaders.js';
import { Sky, TOD_PRESETS } from './render/sky.js';
import { TerrainManager } from './render/terrainMesh.js';
import { RoadManager } from './render/roadMesh.js';
import { makePropMaterials } from './render/props.js';
import { CarModel } from './render/carModel.js';
import { Cockpit } from './render/cockpit.js';
import { Smoke, SkidMarks } from './render/effects.js';
import { Post } from './render/post.js';
import { CameraRig } from './camera.js';
import { Input } from './input.js';
import { AudioSys } from './audio.js';
import { UI } from './ui.js';
import { t, fmtInt, num } from './i18n.js';
import { DriftScore, TimeAttack, CP_SPACING } from './game/scoring.js';
import { loadSettings, saveSettings, loadTune, saveTune, loadBest, saveBest, PRESETS, isMobile } from './settings.js';
import { clamp, lerp, wrapAngle } from './util.js';

const SPAWN_F = 200;
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

class Game {
  constructor() {
    this.settings = loadSettings();
    this.tune = loadTune();
    this.best = loadBest();
    this.state = 'loading';
    this.mode = 'free';
    this.canvas = document.getElementById('game');
    this.errors = [];
  }

  async init() {
    const s = this.settings;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !isMobile, powerPreference: 'high-performance', stencil: false });
    } catch (e) {
      document.querySelector('#loading .hint').textContent = 'WebGL2 is required. ' + e.message;
      throw e;
    }
    this.renderer = renderer;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = true;
    this.scene = new THREE.Scene();
    this.scene.background = null;
    this.camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.15, 16000);
    this.post = new Post(renderer);
    this.input = new Input(s);
    this.audio = new AudioSys();
    this.audio.setVolumes(s.volume);
    this.ui = new UI(this);
    this.propMats = makePropMaterials();
    this.sky = new Sky(renderer, this.scene);
    this.car3d = new CarModel(this.tune.paint);
    this.scene.add(this.car3d.root);
    this.cockpit = new Cockpit(renderer);
    this.car3d.body.add(this.cockpit.root);
    this.smoke = new Smoke(this.scene, 400);
    this.skids = new SkidMarks(this.scene, 3500);
    this.rig = new CameraRig(this.camera, null, this.canvas);
    this.drift = new DriftScore();
    this.attack = null;
    this.hour = TOD_PRESETS[s.timeOfDay] ?? 18.6;
    this.lightsOn = false;
    this.fpsAvg = 60;
    this.markers = [];
    this.resize();
    addEventListener('resize', () => this.resize());
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 300));
    // first gesture unlocks audio (iOS)
    const unlock = () => { this.audio.unlock(); };
    addEventListener('pointerdown', unlock, { passive: true });
    addEventListener('keydown', unlock);
    await this.buildWorld(s.seed, true);
    this.applyGraphics();
    this.applyTimeOfDay();
    this.applyWeather();
    this.cockpit.redraw(s.lang, s.units);
    this.toMenu();
    this.ui.hide('loading');
    this.last = performance.now();
    renderer.setAnimationLoop(() => this.frame());
    this.registerSW();
    addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault(); this.installEvt = e;
      const b = document.getElementById('installBtn'); b.classList.remove('hidden');
      b.onclick = async () => { b.classList.add('hidden'); this.installEvt.prompt(); };
    });
  }

  // ---------- world ----------
  async buildWorld(seed, initial) {
    const bar = document.getElementById('loadBar');
    if (!initial) { this.ui.show('loading'); bar.style.width = '0%'; await nextFrame(); }
    if (this.terrain) { for (const t of this.terrain.tiles.values()) this.terrain.disposeTile(t); }
    if (this.roads) { for (const c of this.roads.chunks.values()) this.roads.disposeChunk(c); }
    for (const m of this.markers) { this.scene.remove(m.obj); }
    this.markers = [];
    this.world = new World(seed);
    this.world.ensureRoad(4000);
    this.terrain = new TerrainManager(this.scene, this.world, this.propMats);
    this.roads = new RoadManager(this.scene, this.world, this.propMats);
    this.rig.world = this.world;
    this.applyQualityToManagers();
    this.vehicle = new Vehicle(this.world, this.tune);
    this.ai = new AutoPilot(this.world, { aggr: 0.82, drift: true, maxSpeed: 42 });
    this.placeCar(SPAWN_F);
    this.addStartGate();
    // synchronous-ish initial build with progress
    const fr = this.world.road.frameAt(SPAWN_F, {});
    let done = false, iter = 0;
    while (!done && iter < 400) {
      const a = this.roads.update(fr.x, fr.z, SPAWN_F, 30);
      const b = this.terrain.update(fr.x, fr.z, 40);
      done = a && b;
      iter++;
      const total = this.terrain.tiles.size + this.terrain.queue.length + 1;
      bar.style.width = `${Math.min(100, (this.terrain.tiles.size / total) * 100).toFixed(0)}%`;
      await nextFrame();
    }
    this.sky.refreshEnv();
    // compile shaders up front to avoid hitches
    try { this.renderer.compile(this.scene, this.camera); } catch (e) { /* ignore */ }
    if (!initial) this.ui.hide('loading');
    this.skids.clear(); this.smoke.clear();
  }
  async newWorld(seed) {
    await this.buildWorld(seed, false);
    this.toMenu();
  }

  addStartGate() {
    const f = SPAWN_F + 6;
    this.addGate(f, 'START', 0xff6b1a, 'start');
  }
  addGate(f, label, color, kind) {
    const road = this.world.road;
    const fr = road.frameAt(f, {});
    const g = new THREE.Group();
    const mat = this.propMats.metal;
    const emiss = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: new THREE.Color(color), emissiveIntensity: 2.2 });
    const w = EDGE + 1.2;
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6.2, 0.5), mat);
      p.position.set(s * w, 3.1, 0); p.castShadow = true; g.add(p);
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.3, 0.52), emiss); st.position.set(s * w, 5.2, 0); g.add(st);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w * 2 + 0.5, 1.1, 0.4), new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.5 }));
    beam.position.y = 6.2; beam.castShadow = true; g.add(beam);
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 96;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#0d0f14'; ctx.fillRect(0, 0, 1024, 96);
    ctx.fillStyle = '#' + new THREE.Color(color).getHexString();
    for (let x = 0; x < 1024; x += 64) { ctx.fillRect(x, 0, 32, 10); ctx.fillRect(x + 32, 86, 32, 10); }
    ctx.font = '900 58px Vazirmatn, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff'; ctx.fillText(label, 512, 50);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const signMat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.9, roughness: 0.6 });
    for (const s of [1, -1]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(w * 2 - 0.4, (w * 2 - 0.4) * 96 / 1024 * 1.9), signMat);
      sign.position.set(0, 6.2, s * 0.21); if (s < 0) sign.rotation.y = Math.PI; g.add(sign);
    }
    g.position.set(fr.x, fr.y, fr.z);
    g.rotation.y = Math.atan2(fr.fx, fr.fz);
    this.scene.add(g);
    this.markers.push({ obj: g, f, kind });
    return g;
  }
  clearMarkers(kind) {
    this.markers = this.markers.filter((m) => { if (!kind || m.kind === kind) { this.scene.remove(m.obj); return false; } return true; });
  }

  placeCar(f, speed = 0) {
    const fr = this.world.road.frameAt(f, {});
    const lat = 0;
    this.vehicle.reset(fr.x + fr.rx * lat, fr.y, fr.z + fr.rz * lat, fr.h, speed);
    for (const w of this.vehicle.wheels) w.hint = f;
    this.prev = { pos: this.vehicle.pos.slice(), q: this.vehicle.q.slice() };
    this.skids.last = [null, null, null, null];
    this.rig.init = false;
    this.startF = f;
    this.offTimer = 0; this.flipTimer = 0;
    this.baseH = undefined;
    this._teleported = true;
  }

  resetCarOnRoad() {
    const v = this.vehicle;
    const f = Math.max(2, v.wheels[0].hint);
    this.placeCar(f);
    this.drift.active = false; this.drift.current = 0; this.drift.mult = 1;
  }

  // ---------- settings application ----------
  applyQualityToManagers() {
    const g = this.settings.gfx;
    const q = { drawDist: g.drawDist, treeDist: g.treeDist ?? 450, treeDensity: g.treeDensity, shadows: g.shadows };
    if (this.terrain) this.terrain.setQuality(q);
    if (this.roads) this.roads.setQuality(q);
    this.sky.setDrawDistance(g.drawDist);
  }
  applyGraphics() {
    const g = this.settings.gfx;
    const r = this.renderer;
    this.applyQualityToManagers();
    if (this.terrain) this.terrain.setShadows(g.shadows);
    r.shadowMap.enabled = g.shadows;
    this.sky.sun.castShadow = g.shadows;
    if (g.shadows) {
      const res = g.shadowRes || 2048;
      if (this.sky.sun.shadow.mapSize.x !== res) {
        this.sky.sun.shadow.mapSize.set(res, res);
        if (this.sky.sun.shadow.map) { this.sky.sun.shadow.map.dispose(); this.sky.sun.shadow.map = null; }
      }
    }
    this.post.configure({ enabled: g.post, bloom: g.bloom, ssao: g.ssao && g.post, samples: g.post ? (g.msaa || 0) : 0 });
    this.smoke.setMax(g.particles);
    this.smoke.enabled = g.particles > 0;
    this.cockpit.setMirror(g.mirrors, g.resScale);
    U.uDetail.value = g.detail ?? 1;
    this.physDt = 1 / (g.physicsHz || 240);
    this.dynScale = 1;
    // force material recompiles (shadow toggles change programs)
    this.scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) m.needsUpdate = true; } });
    this.resize();
  }
  applyTimeOfDay() {
    const tod = this.settings.timeOfDay;
    if (tod !== 'cycle') this.hour = TOD_PRESETS[tod];
  }
  applyWeather() {
    const wet = this.settings.weather === 'wet';
    U.uWet.value = wet ? 1 : 0;
    this.world.surfGrip = wet ? [0.78, 0.62, 0.5, 0.5, 0.6] : [1.0, 0.72, 0.6, 0.55, 0.7];
  }
  applyTune() {
    this.vehicle.setTune(this.tune);
    this.car3d.setPaint(this.tune.paint);
  }
  saveSettings() { saveSettings(this.settings); }
  saveTune() { saveTune(this.tune); }
  onLangChange() { this.cockpit.redraw(this.settings.lang, this.settings.units); this.ui.refreshBest(); }

  resize() {
    const g = this.settings.gfx;
    const dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 2 : 2);
    const scale = (g.resScale || 1) * (this.dynScale || 1);
    this.renderer.setPixelRatio(dpr * scale);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  // ---------- modes ----------
  toMenu() {
    this.state = 'menu';
    this.mode = 'demo';
    this.clearMarkers('cp');
    this.ui.hide('pause'); this.ui.hide('results'); this.ui.hide('garage');
    this.ui.setHudVisible(false);
    this.ui.show('menu');
    this.rig.setMode('orbit');
    this.rig.orbit.dist = 7.2; this.rig.orbit.pitch = 0.12; this.rig.orbit.auto = true;
    this.car3d.setInteriorMode(false);
    this.cockpit.root.visible = false;
    this.input.enabled = true;
    this.demoTime = 0;
    this.ui.refreshBest();
    document.getElementById('seedLabel').textContent = `${t('seed')}: ${num(this.settings.seed)}`;
  }
  startMode(mode) {
    this._recShown = false;
    this.mode = mode;
    this.state = 'playing';
    this.ui.hide('menu');
    this.ui.setHudVisible(true);
    this.ui.updateTouchLayout();
    this.drift.reset();
    this.clearMarkers('cp');
    this.placeCar(SPAWN_F);
    this.attack = mode === 'attack' ? new TimeAttack(SPAWN_F, this.settings.difficulty) : null;
    if (this.attack) this.addGate(SPAWN_F + CP_SPACING / DS, 'CHECKPOINT', 0x46d9ff, 'cp');
    this.rig.setMode(this.settings.camera);
    this.updateCameraVisibility();
    this.skids.clear(); this.smoke.clear();
    this.distStart = SPAWN_F;
    this.audio.unlock();
    if (isMobile) this.goFullscreen();
  }
  restart() { this.ui.hide('pause'); this.startMode(this.mode === 'demo' ? 'free' : this.mode); }
  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.ui.show('pause');
  }
  resume() { this.ui.hide('pause'); this.state = 'playing'; this.last = performance.now(); }
  openGarage(fromPause) {
    this.garageFrom = this.state;
    this.state = 'garage';
    this.ui.hide('menu');
    this.rig.setMode('orbit');
    this.rig.orbit.dist = 6.2; this.rig.orbit.pitch = 0.1; this.rig.orbit.auto = true;
    this.cockpit.root.visible = false; this.car3d.setInteriorMode(false);
  }
  closeGarage() {
    if (this.garageFrom === 'paused' || this.garageFrom === 'playing') {
      this.state = 'paused'; this.ui.show('pause');
      this.rig.setMode(this.settings.camera); this.updateCameraVisibility();
    } else this.toMenu();
  }
  finishAttack() {
    const a = this.attack;
    const dist = a.distance;
    let rec = false;
    if (dist > this.best.attackDist) { this.best.attackDist = dist; this.best.attackCps = a.cpIndex - 1; rec = true; }
    saveBest(this.best);
    this.state = 'results';
    document.getElementById('resTitle').textContent = t('timeUp');
    document.getElementById('resBody').innerHTML = `<div class="big">${num(dist / 1000, 2)} ${t('km')}</div><div>${t('checkpoint')}: ${num(a.cpIndex - 1)}</div><div>${t('score')}: ${fmtInt(this.drift.total)}</div>${rec ? `<div class="rec">${t('newRecord')}</div>` : ''}`;
    this.ui.show('results');
  }
  updateCameraVisibility() {
    const inside = this.rig.mode === 'cockpit';
    this.cockpit.root.visible = inside;
    this.car3d.setInteriorMode(inside);
  }
  goFullscreen() {
    const el = document.documentElement;
    try {
      const rq = el.requestFullscreen || el.webkitRequestFullscreen;
      if (rq && !document.fullscreenElement && !document.webkitFullscreenElement) {
        const p = rq.call(el, { navigationUI: 'hide' });
        if (p && p.then) p.then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* ignore */ } }).catch(() => {});
      }
    } catch (e) { /* iOS Safari: no fullscreen API on iPhone; standalone PWA is fullscreen */ }
  }

  // ---------- frame ----------
  frame() {
    const now = performance.now();
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!(dt > 0)) dt = 1 / 60;
    dt = Math.min(dt, 0.1);
    this.fpsAvg = lerp(this.fpsAvg, 1 / Math.max(dt, 1e-3), 0.05);
    this.frameCount = (this.frameCount || 0) + 1;
    const ctl = this.input.poll(dt, this.vehicle.speed);
    this.handleGlobalInput(ctl);
    const running = this.state === 'playing' || this.state === 'menu';
    if (running) this.simulate(dt, ctl);
    this.updateVisuals(dt, ctl, running);
    this.adaptiveResolution(dt);
  }

  handleGlobalInput(ctl) {
    if (ctl.pause) {
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused') this.resume();
    }
    if (this.state === 'playing') {
      if (ctl.camera) { const m = this.rig.next(); this.settings.camera = m; this.saveSettings(); this.updateCameraVisibility(); this.ui.toast(t(m), 900); }
      if (ctl.reset) this.resetCarOnRoad();
      if (ctl.lights) this.lightsManual = !(this.lightsManual ?? this.lightsOn);
    }
  }

  simulate(dt, ctl) {
    const v = this.vehicle, s = this.settings;
    let inp;
    let opts;
    if (this.state === 'menu' || this.autopilot) {
      inp = this.ai.control(v, dt);
      opts = { auto: true, abs: true, tcs: false, esc: false, autoClutch: true };
      if (this.ai.wantReset) { this.resetCarOnRoad(); this.ai.stuck = 0; }
    } else {
      inp = { ...ctl };
      // steering assist: speed-sensitive lock + counter-steer help (digital inputs)
      const beta = v.slipAngle;
      if (s.steerAssist) {
        const sp = v.speed;
        const counter = Math.sign(inp.steer) !== 0 && Math.sign(inp.steer) === -Math.sign(beta) && Math.abs(beta) > 0.05;
        const lim = counter ? 1 : clamp(1 / (1 + Math.pow(sp / 32, 2)) + Math.abs(beta) * 1.5, 0.28, 1);
        inp.steer = clamp(inp.steer, -lim, lim);
        if (Math.abs(beta) > 0.06 && sp > 6) {
          const help = -beta / v.p.steerLock * 0.55;
          inp.steer = clamp(inp.steer + help * (1 - Math.abs(inp.steer) * 0.5), -1, 1);
        }
        // drift assist: ease the throttle when a slide is about to become a spin
        const yaw = v.angVel[1];
        if (Math.abs(beta) > 0.55 && beta * yaw < 0) inp.throttle *= clamp(1 - (Math.abs(beta) - 0.55) * 2.5, 0.25, 1);
      }
      opts = { auto: s.transmission !== 'manual', abs: s.abs, tcs: s.tcs, esc: s.esc, autoClutch: s.autoClutch };
      this.input.rumble = Math.max(this.input.rumble || 0, clamp((v.impact || 0) / 4, 0, 1), v.wheels.some((w) => w.slip > 2) ? 0.15 : 0);
    }
    // fixed-step physics
    const h = this.physDt || 1 / 240;
    this.acc = Math.min((this.acc || 0) + dt, 0.1);
    let steps = 0;
    let maxImpact = 0;
    const shiftUp = inp.shiftUp, shiftDown = inp.shiftDown;
    while (this.acc >= h && steps < 30) {
      this.prev.pos = v.pos.slice(); this.prev.q = v.q.slice();
      v.step(h, { ...inp, shiftUp: steps === 0 && shiftUp, shiftDown: steps === 0 && shiftDown }, opts);
      maxImpact = Math.max(maxImpact, v.impact);
      this.acc -= h;
      steps++;
    }
    this.alpha = this.acc / h;
    this.lastImpact = maxImpact;
    if (maxImpact > 1.2 && this.state === 'playing') this.audio.impact(maxImpact);
    // streaming ahead
    const f = v.wheels[0].hint;
    const road = this.world.road;
    const before = road.nReady;
    this.world.ensureRoad(f * DS + 3500, 120);
    if (road.nReady > before) this.markNewRoad(before, road.nReady);
    // auto-recover when flipped or far off
    if (v.upright < 0.3 && v.speed < 3) this.flipTimer += dt; else this.flipTimer = 0;
    const far = Math.abs(v.wheels[0].lateral) > 45;
    if (far) this.offTimer += dt; else this.offTimer = 0;
    if (this.flipTimer > 2.5 || this.offTimer > 6) this.resetCarOnRoad();
    // scoring
    if (this.state === 'playing') {
      const onRoad = v.wheels.filter((w) => w.contact && Math.abs(w.lateral) < EDGE + 0.5).length / 4;
      if (this.mode === 'drift' || this.mode === 'attack') {
        this.drift.update(dt, v, onRoad);
        for (const e of this.drift.events) this.onDriftEvent(e);
        this.drift.events.length = 0;
      }
      if (this.attack) {
        this.attack.update(dt, f, this.world.biomeAtRoad(f));
        for (const e of this.attack.events) {
          if (e.type === 'checkpoint') {
            this.ui.popup(`${t('checkpoint')} +${num(e.bonus)}s`, 'link');
            this.audio.click(0.25, 1800);
            this.clearMarkers('cp');
            this.addGate(this.attack.nextCpS() / DS, 'CHECKPOINT', 0x46d9ff, 'cp');
          }
          if (e.type === 'timeup') this.finishAttack();
        }
        this.attack.events.length = 0;
      }
      this.best.totalKm = (this.best.totalKm || 0) + Math.abs(v.forwardSpeed) * dt / 1000;
    }
  }

  onDriftEvent(e) {
    if (e.type === 'bank' && e.points > 0) {
      const word = e.points > 25000 ? t('insane') : e.points > 8000 ? t('great') : t('smooth');
      this.ui.popup(`${word} +${fmtInt(e.points)}`, 'good');
      if (this.mode === 'drift' && this.drift.maxCombo > (this.best.driftCombo || 0)) { this.best.driftCombo = this.drift.maxCombo; saveBest(this.best); }
      if (this.mode === 'drift' && this.drift.total > this.best.drift) {
        const first = !this._recShown && this.best.drift > 0;
        this.best.drift = this.drift.total; saveBest(this.best);
        if (first) { this.ui.popup(t('newRecord'), 'link'); this._recShown = true; }
      }
    } else if (e.type === 'link') this.ui.popup(`${t('tandem')} ×${num(e.mult)}`, 'link');
    else if (e.type === 'crash') this.ui.popup(t('crashed'), 'bad');
    else if (e.type === 'offroad') this.ui.popup(t('offroad'), 'bad');
  }

  markNewRoad(a, b) {
    const r = this.world.road;
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (let i = a; i < b; i++) { x0 = Math.min(x0, r.x[i]); x1 = Math.max(x1, r.x[i]); z0 = Math.min(z0, r.z[i]); z1 = Math.max(z1, r.z[i]); }
    this.terrain.markDirtyNear(x0, z0, x1, z1);
  }

  updateVisuals(dt, ctl, running) {
    const v = this.vehicle, s = this.settings;
    // time of day
    if (s.timeOfDay === 'cycle' && running) this.hour = (this.hour + dt * (24 / 1440)) % 24; // 24 min day
    U.uTime.value += dt;
    // interpolated car pose
    const a = clamp(this.alpha ?? 1, 0, 1);
    const pos = [lerp(this.prev.pos[0], v.pos[0], a), lerp(this.prev.pos[1], v.pos[1], a), lerp(this.prev.pos[2], v.pos[2], a)];
    const q0 = new THREE.Quaternion(this.prev.q[1], this.prev.q[2], this.prev.q[3], this.prev.q[0]);
    const q1 = new THREE.Quaternion(v.q[1], v.q[2], v.q[3], v.q[0]);
    q0.slerp(q1, a);
    const night = this.sky.atmos.night;
    const autoLights = night > 0.25 || this.sky.atmos.day < 0.35;
    this.lightsOn = this.lightsManual ?? autoLights;
    if (this.state === 'menu') this.lightsOn = autoLights;
    const wheels = v.wheels.map((w, i) => ({ y: v.p.mounts[i][1] - (v.p.restLength - (w.contact ? Math.min(w.comp, v.p.maxTravel) : 0)), steer: w.steer, angle: w.angle }));
    this.car3d.update({ pos, quat: [q0.w, q0.x, q0.y, q0.z], wheels, steer: v.steerAngle, brake: this.state === 'menu' ? 0 : ctl.brake + ctl.handbrake * 0.5, reverse: v.gear < 0, lights: this.lightsOn, night }, dt);
    this.car3d.enableBeams(this.scene, this.lightsOn, false);
    this.car3d.root.updateMatrixWorld();
    // camera
    this.rig.update(dt, this.car3d.root, v, { lookBack: ctl.lookBack && this.state === 'playing' });
    // cockpit instruments
    if (this.cockpit.root.visible) {
      this.cockpit.update({ speed: v.forwardSpeed, rpm: v.rpm, gear: v.gear, steer: v.steerAngle / v.p.steerLock, fuel: v.fuel, temp: v.engineTemp, odo: v.odometer }, night);
    }
    // world streaming around the car
    const budget = this.state === 'menu' ? 3 : 4;
    this.terrain.update(pos[0], pos[2], budget);
    this.roads.update(pos[0], pos[2], v.wheels[0].hint, 2.5);
    // atmosphere / sky
    const f = v.wheels[0].hint;
    const biome = this.world.biomeAtRoad(f);
    const bf = BIOMES[biome].fog;
    this.fogTint = this.fogTint || bf.slice();
    for (let i = 0; i < 3; i++) this.fogTint[i] = lerp(this.fogTint[i], bf[i], 1 - Math.exp(-dt * 0.5));
    const w = this.world.terrain._w; this.world.terrain.biomeWeights(pos[0], pos[2], w);
    {
      const k = 1 - Math.exp(-dt * 0.6);
      const gC = [0, 0, 0], rC = [0, 0, 0]; let snow = 0;
      for (let b = 0; b < w.length; b++) { for (let c = 0; c < 3; c++) { gC[c] += BIOMES[b].grass[c] * w[b]; rC[c] += BIOMES[b].rock[c] * w[b]; } snow += (b === 2 || b === 3 ? 0.15 : 1) * w[b]; }
      if (this._teleported) { U.uBiomeGrass.value.setRGB(...gC); this._teleported = false; }
      U.uBiomeGrass.value.lerp(new THREE.Color(...gC), k);
      this.sky.ringU.uGrassC.value.lerp(new THREE.Color(gC[0] * 0.85, gC[1] * 0.85, gC[2] * 0.85), k);
      this.sky.ringU.uRockC.value.lerp(new THREE.Color(rC[0] * 0.8, rC[1] * 0.8, rC[2] * 0.85), k);
      this.sky.ringU.uSnow.value = lerp(this.sky.ringU.uSnow.value, snow, k);
    }
    const coastW = w[3];
    this.baseH = lerp(this.baseH ?? pos[1], lerp(pos[1] - 8, -45, coastW), 1 - Math.exp(-dt * 0.8));
    this.sky.update(this.hour, this.camera, this.car3d.root.position, this.fogTint.map((x) => Math.round(x * 50) / 50), coastW, this.baseH, dt);
    this.roads.poolMat.uniforms.uNight.value = night;
    // effects
    this.updateEffects(dt, running);
    if (this.state === 'playing' || this.state === 'menu') this.audio.update(v, dt, this.rig.mode === 'cockpit', true);
    else this.audio.update(v, dt, this.rig.mode === 'cockpit', false);
    // mirror (every other frame)
    if (this.cockpit.root.visible && this.cockpit.mirrorRT && (this.frameCount & 1) === 0) {
      const sh = this.renderer.shadowMap.autoUpdate; this.renderer.shadowMap.autoUpdate = false;
      this.cockpit.renderMirror(this.renderer, this.scene, this.car3d.root);
      this.renderer.shadowMap.autoUpdate = sh;
    }
    // HUD
    if (this.state === 'playing' || this.state === 'paused') {
      this.ui.updateHud({ car: v, mode: this.mode, drift: this.drift, attack: this.attack, biome, fps: this.fpsAvg, cameraMode: this.rig.mode, dist: (f - this.distStart) * DS });
      this.ui.updateTouchVisual(ctl.steer);
    }
    // menu framing: shift the projection so the car sits beside the menu column
    const shift = this.state === 'menu' ? (document.documentElement.dir === 'rtl' ? 1 : -1) * 0.2 : 0;
    this.viewShift = lerp(this.viewShift || 0, shift, 1 - Math.exp(-dt * 4));
    if (Math.abs(this.viewShift) > 0.002) {
      const W = innerWidth, H = innerHeight;
      this.camera.setViewOffset(W, H, this.viewShift * W, 0, W, H);
    } else if (this.camera.view && this.camera.view.enabled) this.camera.clearViewOffset();
    // render
    const speedBlur = this.rig.mode === 'chase' || this.rig.mode === 'hood' ? clamp((v.speed - 25) / 50, 0, 1) * 0.9 : clamp((v.speed - 30) / 60, 0, 1) * 0.5;
    this.post.render(this.scene, this.camera, { exposure: this.sky.atmos.exposure * 1.0, bloom: 0.09 + night * 0.06, speedBlur: this.state === 'playing' ? speedBlur : 0, vignette: this.rig.mode === 'cockpit' ? 0.25 : 0.38 });
  }

  updateEffects(dt, running) {
    const v = this.vehicle;
    const light = this.sky.sun.color.clone().multiplyScalar(this.sky.sun.intensity * 0.28);
    const amb = new THREE.Color().copy(this.sky.hemi.color).multiplyScalar(this.sky.hemi.intensity * 0.55);
    if (running) {
      const vel = v.vel;
      for (let i = 0; i < 4; i++) {
        const w = v.wheels[i];
        if (!w.contact) { this.skids.break(i); continue; }
        const slipAmt = clamp((w.slip - 2.4) / 2.5, 0, 1);
        const speed = v.speed;
        const lx = -w.n[2], lz = w.n[0];
        // lateral dir of the car for the mark width
        const ex = v.axis(0);
        // skid marks on paved surfaces
        if (w.surf <= 1 && slipAmt > 0.05 && speed > 2) {
          this.skids.add(i, w.cp[0], w.cp[1] + 0.025, w.cp[2], ex[0], ex[2], i < 2 ? 0.22 : 0.25, clamp(slipAmt * 1.2, 0, 0.9) * (w.surf === 1 ? 0.5 : 1));
        } else this.skids.add(i, 0, 0, 0, 0, 0, 0, 0);
        // smoke / dust
        const dusty = w.surf >= 1;
        const rate = dusty ? clamp((speed - 3) / 12, 0, 1) * (0.3 + slipAmt) * 18 : slipAmt * clamp((speed - 2) / 6, 0, 1) * 34;
        if (rate > 0.5 && this.smoke.enabled) {
          const n = rate * dt + Math.random();
          for (let k = 0; k < Math.floor(n); k++) {
            const col = dusty ? (w.surf === 3 ? [0.75, 0.62, 0.45] : w.surf === 2 ? [0.42, 0.38, 0.3] : [0.58, 0.52, 0.44]) : [0.86, 0.86, 0.88];
            this.smoke.emit(w.cp[0] + (Math.random() - 0.5) * 0.3, w.cp[1] + 0.25, w.cp[2] + (Math.random() - 0.5) * 0.3,
              vel[0] * 0.25 + (Math.random() - 0.5) * 1.5, 0.4 + Math.random() * 0.6, vel[2] * 0.25 + (Math.random() - 0.5) * 1.5,
              dusty ? 0.9 : 0.7, dusty ? 0.32 : 0.42 * (0.4 + slipAmt), col);
          }
        }
      }
    }
    this.smoke.update(running ? dt : 0, light, amb);
  }

  adaptiveResolution(dt) {
    // Gentle dynamic resolution if the frame rate is too low for a while
    if (this.state !== 'playing') return;
    this.lowT = this.fpsAvg < 45 ? (this.lowT || 0) + dt : 0;
    this.highT = this.fpsAvg > 58 ? (this.highT || 0) + dt : 0;
    if (this.lowT > 3 && this.dynScale > 0.6) { this.dynScale = Math.max(0.6, this.dynScale - 0.1); this.lowT = 0; this.resize(); }
    if (this.highT > 8 && this.dynScale < 1) { this.dynScale = Math.min(1, this.dynScale + 0.1); this.highT = 0; this.resize(); }
  }

  // ---------- service worker ----------
  registerSW() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
      this.swReg = reg;
      const onWaiting = (w) => {
        this.ui.toast(t('update'), 0, () => { w.postMessage({ type: 'SKIP_WAITING' }); });
      };
      if (reg.waiting && navigator.serviceWorker.controller) onWaiting(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw && nw.addEventListener('statechange', () => {
          if (nw.state === 'installed') {
            if (navigator.serviceWorker.controller) onWaiting(nw);
            else { document.getElementById('offlineLabel').textContent = '✓ ' + t('offline'); }
          }
        });
      });
      if (navigator.serviceWorker.controller) document.getElementById('offlineLabel').textContent = '✓ ' + t('offline');
    }).catch((e) => console.warn('SW registration failed', e));
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (refreshing) return; refreshing = true; if (this.swReg && this.swReg.active && this._hadController) location.reload(); });
    this._hadController = !!navigator.serviceWorker.controller;
  }

  // test / debug hooks: advance the simulation (with streaming) without rendering
  fastForward(seconds, step = 1 / 30) {
    const n = Math.round(seconds / step);
    for (let i = 0; i < n; i++) {
      const ctl = this.input.poll(step, this.vehicle.speed);
      this.handleGlobalInput(ctl);
      if (this.state !== 'playing' && this.state !== 'menu') break;
      this.simulate(step, ctl);
      const p = this.vehicle.pos;
      this.terrain.update(p[0], p[2], 2);
      this.roads.update(p[0], p[2], this.vehicle.wheels[0].hint, 2);
      this.updateEffects(step, true);
    }
    return this.stats();
  }
  stats() {
    const v = this.vehicle;
    const info = this.renderer.info;
    return {
      state: this.state, mode: this.mode, fps: this.fpsAvg,
      pos: v.pos.slice(), speed: v.speed, rpm: v.rpm, gear: v.gear, lateral: v.wheels[0].lateral, f: v.wheels[0].hint,
      upright: v.upright, nan: v.nanRecoveries || 0, finite: [...v.pos, ...v.vel, ...v.angVel].every(Number.isFinite),
      tiles: this.terrain.tiles.size, tileQueue: this.terrain.queue.length, chunks: this.roads.chunks.size, roadSamples: this.world.road.nReady,
      geometries: info.memory.geometries, textures: info.memory.textures, calls: info.render.calls, triangles: info.render.triangles,
      drift: { total: this.drift.total, live: this.drift.live(), active: this.drift.active, mult: this.drift.mult },
      camera: this.rig.mode, obstacles: this.world.obstacles.size,
    };
  }
}

const game = new Game();
window.__game = game;
game.init().catch((e) => { console.error(e); const h = document.querySelector('#loading .hint'); if (h) h.textContent = 'Error: ' + e.message; });
