// Infinity Drift v4 — main orchestrator: renderer, procedural textures,
// streaming world (terrain, vegetation, grass, road), weather + sky, physics,
// car systems (lights, indicators, hazards, wipers, horn), game modes,
// cameras, photo mode, audio and UI.
import * as THREE from '../vendor/three.module.min.js';
import { World } from './world/world.js';
import { BIOMES } from './world/terrain.js';
import { WeatherSystem } from './world/weather.js';
import { DS, EDGE } from './world/road.js';
import { Vehicle } from './physics/vehicle.js';
import { AutoPilot } from './physics/ai.js';
import { U, setTextures, setShaderTier } from './render/shaders.js';
import { TextureFactory } from './render/textures.js';
import { Sky, TOD_PRESETS } from './render/sky.js';
import { TerrainManager } from './render/terrainMesh.js';
import { RoadManager } from './render/roadMesh.js';
import { makePropMaterials, makeTreeGeometries, makeUnderstorey, makeRockGeometry } from './render/props.js';
import { TreeImpostors } from './render/impostors.js';
import { VehicleModel, PAINT_OPTS } from './render/vehicles.js';
import { Cockpit, INTERIOR } from './render/cockpit.js';
import { Traffic } from './game/traffic.js';
import { Smoke, SkidMarks, Sparks } from './render/effects.js';
import { Grass } from './render/grass.js';
import { WeatherFx } from './render/weatherFx.js';
import { Post } from './render/post.js';
import { Garage } from './render/garage.js';
import { CameraRig } from './camera.js';
import { Input } from './input.js';
import { AudioSys } from './audio.js';
import { UI } from './ui.js';
import { t, fmtInt, num, getLang } from './i18n.js';
import { DriftScore } from './game/scoring.js';
const AQ_FEATURE_STEPS = 4; // adaptive quality: effect steps before any resolution step
import { loadSettings, saveSettings, loadTune, saveTune, loadBest, saveBest, PRESETS, PRESET_ORDER, GRASS_LEVELS, isMobile, device } from './settings.js';
import { clamp, lerp, smoothstep } from './util.js';

const SPAWN_F = 200;
// v6.2: one fixed world (no seed for the player); the drive is saved and resumed
const WORLD_SEED = 1405;
const HOME_KEY = 'driftinf.world.v1';
function loadHome() { try { const o = JSON.parse(localStorage.getItem(HOME_KEY) || 'null'); if (o && o.f > SPAWN_F) return Math.floor(o.f); } catch (e) { /* ignore */ } return SPAWN_F; }
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

// PWA install: Chrome fires beforeinstallprompt once, possibly before the game
// has finished loading, so keep it from the start (used by the install guide)
window.__installEvt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__installEvt = e; dispatchEvent(new Event('installready')); });
addEventListener('appinstalled', () => { window.__installEvt = null; window.__installed = true; dispatchEvent(new Event('installready')); });

class Game {
  constructor() {
    this.settings = loadSettings();
    this.tune = loadTune(this.settings.vehicle);
    this.best = loadBest();
    this.state = 'loading';
    this.frameCount = 0;
    this.mode = 'free';
    this.canvas = document.getElementById('game');
    this.errors = [];
    // driver-controlled car systems
    this.sys = { lights: null, ind: 0, hazard: false, wipers: 'auto', horn: false, blinkT: 0, blinkOn: false, indPeak: 0 };
  }

  setProgress(f, label) {
    const bar = document.getElementById('loadBar');
    if (bar) bar.style.width = `${Math.round(clamp(f, 0, 1) * 100)}%`;
    const pc = document.getElementById('loadPct');
    if (pc) pc.textContent = num(Math.round(clamp(f, 0, 1) * 100)) + '%';
    if (label) { const h = document.getElementById('loadStep'); if (h) h.textContent = label; }
  }

  async init() {
    const s = this.settings;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: device.cls === 'desktop' && !s.gfx.post, powerPreference: 'high-performance', stencil: false }); // phones: the 1.5x+ v5.1 pixel ratio does the anti-aliasing
    } catch (e) {
      document.querySelector('#loading .hint').textContent = 'WebGL2 is required. ' + e.message;
      throw e;
    }
    this.renderer = renderer;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.info.autoReset = false; // counted per frame (all passes), reset in frame()
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = true;
    this.scene = new THREE.Scene();
    this.scene.background = null;
    this.camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.15, 16000);
    this.input = new Input(s);
    this.audio = new AudioSys();
    this.audio.setVolumes(s.volume);
    this.ui = new UI(this);
    this.setProgress(0.02, t('loadFonts'));
    try { await Promise.race([Promise.all([document.fonts.load('800 40px Vazirmatn'), document.fonts.load('400 20px Vazirmatn')]), new Promise((r) => setTimeout(r, 2500))]); } catch (e) { /* fonts optional */ }
    this.setProgress(0.05, t('loadTextures'));
    await nextFrame();
    this.texFactory = new TextureFactory(renderer);
    this.texSize = s.gfx.texSize || 1024; this.photoTex = s.gfx.photoTex ?? 512;
    setTextures(await this.texFactory.build(this.texSize, async (f) => { this.setProgress(0.05 + f * 0.3); await nextFrame(); }, { photo: this.photoTex }));
    this.post = new Post(renderer);
    this.propMats = makePropMaterials();
    // vegetation geometry is shared by every world; tree impostor atlas baked once
    this.vegShared = { treeGeos: makeTreeGeometries(), under: makeUnderstorey(), rockGeo: makeRockGeometry() };
    this.impCell = (s.gfx.texSize || 1024) <= 512 && (s.gfx.shaderQ ?? 2) < 2 ? 128 : 256;
    setShaderTier(s.gfx.shaderQ ?? 2);
    this.impostors = new TreeImpostors(renderer, this.vegShared.treeGeos, this.propMats, this.impCell);
    this.sky = new Sky(renderer, this.scene);
    this.rig = new CameraRig(this.camera, null, this.canvas);
    this.garage = new Garage(renderer, this.garageQuality());
    this.makeCar(this.settings.vehicle);
    this.smoke = new Smoke(this.scene, 500);
    this.sparks = new Sparks(this.scene, 320);
    this.scrapes = [];
    this.skids = new SkidMarks(this.scene, 3500);
    this.tracks = new SkidMarks(this.scene, 2500, [0.16, 0.12, 0.08], 0.55);
    this.grass = new Grass(renderer, this.scene);
    this.wfx = new WeatherFx(this.scene);
    this.drift = new DriftScore();
    this.hour = TOD_PRESETS[s.timeOfDay] ?? 12.5;
    this.lightsOn = false;
    this.fpsAvg = 60;
    this.markers = [];
    this.trip = 0;
    this.resize();
    addEventListener('resize', () => this.resize());
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 300));
    // leaving the app (home button, tab switch) pauses a running game
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'playing') this.pause(); });
    const unlock = () => { this.audio.unlock(); };
    addEventListener('pointerdown', unlock, { passive: true });
    addEventListener('keydown', unlock);
    // v5.1: any input / UI action wakes a sleeping still scene (menu, pause, garage)
    const wk = () => this.wake();
    for (const ev of ['pointerdown', 'pointerup', 'keydown', 'wheel', 'input', 'change', 'click', 'resize', 'orientationchange']) addEventListener(ev, wk, { passive: true, capture: true });
    addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') this.wake(); }, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.wake(); });
    this.setProgress(0.36, t('loading'));
    this.homeF = loadHome();
    await this.buildWorld(WORLD_SEED, true);
    this.applyGraphics();
    this.applyTimeOfDay(true);
    this.applyWeather(true);
    this.cockpit.redraw(s.lang, s.units);
    this.toGarage();
    this.setProgress(1, t('ready'));
    this.ui.hide('loading');
    this.last = performance.now();
    renderer.setAnimationLoop(() => this.frame());
    this.registerSW();
    this.ui.initInstall();
  }

  // ---------- world ----------
  async buildWorld(seed, initial) {
    if (!initial) { this.ui.show('loading'); this.setProgress(0.4, t('loading')); await nextFrame(); }
    if (this.terrain) { for (const tl of this.terrain.tiles.values()) this.terrain.disposeTile(tl); }
    if (this.roads) { for (const c of this.roads.chunks.values()) this.roads.disposeChunk(c); }
    for (const m of this.markers) this.scene.remove(m.obj);
    this.markers = [];
    this.world = new World(seed);
    // resume: generate the road up to the saved spot (sequential; ~0.2 s per 200 km on a desktop)
    const hf = this.homeF || SPAWN_F;
    if (hf > SPAWN_F) { for (let k = this.world.road.nReady; this.world.road.nReady < hf + 1800; k += 6000) { this.world.ensureRoad(Math.min(k + 6000, hf + 1800) * DS); this.world.road.trim(hf - 3000); } }
    this.world.ensureRoad(Math.max(4000, (hf + 1800) * DS));
    this.weather = new WeatherSystem(seed);
    this.weather.setForced(this.settings.weather);
    this.terrain = new TerrainManager(this.scene, this.world, this.propMats, this.vegShared);
    this.terrain.impostors = this.impostors;
    this.roads = new RoadManager(this.scene, this.world, this.propMats);
    this.rig.world = this.world;
    this.applyQualityToManagers();
    this.vehicle = new Vehicle(this.world, this.tune);
    if (this.traffic) this.traffic.dispose();
    this.traffic = new Traffic(this.scene, this.world);
    this.traffic.setLevel(this.settings.traffic);
    this.ai = new AutoPilot(this.world, { aggr: 0.82, drift: true, maxSpeed: 40 });
    this.placeCar(hf);
    if (hf === SPAWN_F) this.addStartGate();
    const fr = this.world.road.frameAt(hf, {});
    let done = false, iter = 0;
    while (!done && iter < 500) {
      const a = this.roads.update(fr.x, fr.z, hf, 30);
      const b = this.terrain.update(fr.x, fr.z, 40);
      done = a && b;
      iter++;
      const total = this.terrain.tiles.size + this.terrain.queue.length + 1;
      this.setProgress(0.36 + 0.6 * Math.min(1, this.terrain.tiles.size / total), t('loading'));
      await nextFrame();
    }
    this.grass.updateMap(new THREE.Vector3(fr.x, fr.y, fr.z), true);
    this.sky.refreshEnv();
    this.precompile();
    if (!initial) this.ui.hide('loading');
    this.skids.clear(); this.tracks.clear(); this.smoke.clear();
  }
  // saved spot on the endless road (road sample index of the car)
  saveHome(f) {
    this.homeF = Math.max(SPAWN_F, Math.floor(f));
    try { localStorage.setItem(HOME_KEY, JSON.stringify({ f: this.homeF, t: Date.now() })); } catch (e) { /* private mode */ }
  }
  homeKm() { return Math.max(0, ((this.homeF || SPAWN_F) - SPAWN_F) * DS / 1000); }
  // back to the very start of the road (rebuilds the world there)
  async restartFromStart() {
    this.saveHome(SPAWN_F);
    await this.newWorld(WORLD_SEED);
  }
  async newWorld(seed) {
    await this.buildWorld(seed, false);
    this.applyWeather(true);
    this.toGarage();
  }

  addStartGate() { this.addGate(SPAWN_F + 6, 'شروع · START', 0x2f7bff, 'start'); }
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
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w * 2 + 0.5, 1.1, 0.4), new THREE.MeshStandardMaterial({ color: 0x0c1222, roughness: 0.5 }));
    beam.position.y = 6.2; beam.castShadow = true; g.add(beam);
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 96;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#070b16'; ctx.fillRect(0, 0, 1024, 96);
    ctx.fillStyle = '#' + new THREE.Color(color).getHexString();
    for (let x = 0; x < 1024; x += 64) { ctx.fillRect(x, 0, 32, 10); ctx.fillRect(x + 32, 86, 32, 10); }
    ctx.font = '900 54px Vazirmatn, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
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

  // build the player's vehicle (exterior + its own interior) and point the cameras at it
  // deferCockpit: in the garage the interior is not visible, so a part change
  // rebuilds only the exterior (fast) and the cockpit is rebuilt on leaving
  makeCar(id, deferCockpit = false) {
    if (this.car3d) {
      if (this.car3d.root.parent) this.car3d.root.parent.remove(this.car3d.root);
      if (!(deferCockpit && this.cockpit)) this.cockpit.dispose();
      this.car3d.dispose();
    }
    this.car3d = new VehicleModel(id, this.tune.paint, { parts: this.tune.parts, caliper: this.tune.caliper, livColor: this.tune.livColor });
    this.applyClearcoat();
    if (this.state === 'garage' || this.state === 'loading') this.garage.setCar(this.car3d); else this.scene.add(this.car3d.root);
    if (deferCockpit && this.cockpit) { this.cockpitStale = true; this.audio.setProfile(this.car3d.id, this.car3d.p.engineProfile); return; }
    this.buildCockpit();
  }
  ensureCockpit() { if (this.cockpitStale) this.buildCockpit(); }
  buildCockpit() {
    if (this.cockpitStale && this.cockpit) this.cockpit.dispose();
    this.cockpitStale = false;
    this.cockpit = new Cockpit(this.renderer, this.car3d);
    this.car3d.body.add(this.cockpit.root);
    const I = INTERIOR[this.car3d.id], sz = this.car3d.p.size;
    this.rig.setVehicle({ eye: this.cockpit.eye, hood: I.hood, size: sz, look: I.look || 0 });
    if (this.settings.gfx) this.cockpit.setMirror(this.settings.gfx.mirrors, this.settings.gfx.resScale);
    this.cockpit.redraw(this.settings.lang, this.settings.units);
    this.audio.setProfile(this.car3d.id, this.car3d.p.engineProfile);
  }
  // garage: change one part, rebuild the car model at once (physics follows)
  setPart(slot, opt) {
    this.tune.parts = { ...(this.tune.parts || {}), [slot]: opt };
    this.saveTune();
    this.vehicle.setTune(this.tune);
    this.rebuildCar();
  }
  rebuildCar() {
    this.wake();
    const t0 = performance.now();
    const bay = this.car3d.bay && this.car3d.bay.target > 0;
    this.makeCar(this.car3d.id, this.state === 'garage');
    this.updateCameraVisibility();
    if (this.state === 'garage') {
      this.cockpit.root.visible = false; this.car3d.setInteriorMode(false);
      if (bay) { this.car3d.engineView(true); if (this.car3d.bay) { this.car3d.bay.t = 1; this.car3d.bay.update(0); } }
      this.precompileGarage();
    } else this.precompile();
    this.lastRebuildMs = performance.now() - t0;
  }
  carScale() { const sz = this.car3d && this.car3d.p.size; return sz ? Math.max(1, Math.max(sz.len / 4.6, sz.height / 1.6)) : 1; }
  switchVehicle(id, dir = 1) {
    if (id === this.car3d.id) return;
    this.settings.vehicle = id; this.saveSettings();
    this.tune = loadTune(id);
    const v = this.vehicle;
    const f = v.wheels[0].hint;
    this.makeCar(id, this.state === 'garage');
    v.setTune(this.tune);
    this.placeCar(Math.max(2, f));
    this.updateCameraVisibility();
    if (this.state === 'garage') { this.garage.swing(dir); this.garage.focus(this.garageFocus || 'home'); this.precompileGarage(); if (this.ui.refreshGarage) this.ui.refreshGarage(); } else this.precompile();
    this.wake();
  }
  // garage: compile the garage scene's programs (new car, opened engine bay)
  precompileGarage() {
    try { this.renderer.compile(this.garage.scene, this.garage.camera); } catch (e) { /* ignore */ }
  }
  garageQuality() {
    const g = this.settings.gfx;
    return { shadows: !!g.shadows, mirrorScale: (g.shaderQ ?? 2) >= 2 ? 0.5 : 0.36 };
  }
  // compile every shader the frame can need now (cockpit, beams, traffic) so the
  // first time something appears does not stall a frame
  precompile() {
    const r = this.renderer;
    const vis = [this.cockpit.root.visible, this.car3d.lowerIn && this.car3d.lowerIn.visible];
    this.cockpit.root.visible = true;
    if (this.car3d.lowerIn) { this.car3d.lowerIn.visible = true; this.car3d.cabinIn.visible = true; }
    for (const b of this.car3d.beamMeshes) b.visible = true;
    if (this.traffic) this.traffic.showAll(true);
    try { r.compile(this.scene, this.camera); } catch (e) { /* ignore */ }
    if (this.traffic) this.traffic.showAll(false);
    this.cockpit.root.visible = vis[0];
    if (this.car3d.lowerIn) { this.car3d.lowerIn.visible = !!vis[1]; this.car3d.cabinIn.visible = !!vis[1]; }
    for (const b of this.car3d.beamMeshes) b.visible = false;
  }

  placeCar(f, speed = 0) {
    const fr = this.world.road.frameAt(f, {});
    this.vehicle.reset(fr.x, fr.y, fr.z, fr.h, speed);
    for (const w of this.vehicle.wheels) w.hint = f;
    this.prev = { pos: this.vehicle.pos.slice(), q: this.vehicle.q.slice() };
    this.skids.last = [null, null, null, null];
    this.tracks.last = [null, null, null, null];
    this.rig.init = false;
    this.startF = f;
    this.offTimer = 0; this.flipTimer = 0;
    this.baseH = undefined;
    this._teleported = true;
  }

  resetCarOnRoad() {
    const v = this.vehicle;
    this.placeCar(Math.max(2, v.wheels[0].hint));
    this.drift.active = false; this.drift.current = 0; this.drift.mult = 1;
  }

  // ---------- settings application ----------
  applyQualityToManagers() {
    const g = this.settings.gfx;
    const q = { drawDist: g.drawDist, treeDist: g.treeDist ?? 450, treeDensity: g.treeDensity, shadows: g.shadows, treeHQ: g.treeHQ ?? 280, understorey: g.understorey ?? true, lqDist: g.lqDist ?? 0, macroDist: g.macroDist ?? 520 };
    if (this.terrain) this.terrain.setQuality(q);
    if (this.roads) this.roads.setQuality(q);
    this.sky.setDrawDistance(g.drawDist);
  }
  // clear coat (v5 toggle): physical paint lobe on, or off (one specular lobe, cheaper)
  applyClearcoat() {
    const on = this.settings.gfx.clearcoat !== false;
    PAINT_OPTS.clearcoat = on;
    const roots = [this.car3d && this.car3d.root, ...(this.traffic ? this.traffic.pool.map((p) => p.model.root) : [])].filter(Boolean);
    for (const r of roots) r.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m.isMeshPhysicalMaterial) continue;
        if (m.userData.cc0 === undefined) m.userData.cc0 = m.clearcoat;
        const want = on ? m.userData.cc0 : 0;
        if (m.clearcoat !== want) { m.clearcoat = want; m.needsUpdate = true; }
      }
    });
  }
  async applyGraphics() {
    this.wake();
    const g = this.settings.gfx;
    const r = this.renderer;
    // v6.1: compile the shader programs the new settings need a few at a time first
    // (shadows / post on = a new variant of every material: one big compile froze phones)
    const tok = this._applyTok = (this._applyTok || 0) + 1;
    if (this._tier !== undefined) { await this.warmPrograms(g); if (tok !== this._applyTok) return; }
    setShaderTier(g.shaderQ ?? 2);
    this.applyClearcoat();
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
    this.sparks.setMax(Math.max(90, Math.round(g.particles * 1.2)));
    this.cockpit.setMirror(g.mirrors, g.resScale);
    const [gG, gR] = GRASS_LEVELS[g.grass ?? 0] || [0, 0];
    if (this.grassLevel !== g.grass) { this.grass.setQuality(gG, gR); this.grassLevel = g.grass; if (this.vehicle) this.grass.updateMap(new THREE.Vector3(...this.vehicle.pos), true); }
    this.sky.setQuality(g.cloudQ ?? 1, !!g.reflections, g.resScale > 0.9 ? 0.5 : 0.4);
    this.wfx.setQuality(g.particles);
    U.uDetail.value = g.detail ?? 1;
    this.physDt = 1 / (g.physicsHz || 240);
    this.dynScale = 1;
    this._aqGrass = undefined;
    if (this.aq && this.aq.level) this.applyAdaptive();
    // v6: only a shader-tier change needs new programs (it used to flag every
    // material on every settings change -> a full recompile = the phone freeze).
    // The new programs are compiled in the background (parallel compile) first.
    const tier = g.shaderQ ?? 2;
    if (this._tier !== undefined && this._tier !== tier) {
      this.scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) if (m.customProgramCacheKey && m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey) m.needsUpdate = true; } });
      this.compileBackground();
    }
    this._tier = tier;
    if (this.garage) { this.garage.setQuality(this.garageQuality()); }
    this.resize();
    // texture resolution follows the preset (regenerated on the GPU, time-sliced over frames)
    if (((g.texSize || 1024) !== this.texSize || (g.photoTex ?? 512) !== this.photoTex) && this.texFactory) {
      this.texSize = g.texSize || 1024; this.photoTex = g.photoTex ?? 512;
      const old = { ...this.texFactory.tex };
      setTextures(await this.texFactory.build(this.texSize, async () => { await nextFrame(); }, { photo: this.photoTex }));
      for (const tx of Object.values(old)) if (tx && tx.dispose && !Object.values(this.texFactory.tex).includes(tx)) tx.dispose();
      this.wake();
    }
  }
  // v6.1: time-sliced warm-up for a settings change. Shadows / post on need a new
  // variant of every material, and drivers (ANGLE-Metal on iPhone, SwiftShader here)
  // build the pipeline at its first DRAW, not at compile. So each slice draws a few
  // materials, once each, under the state the new settings will have (shadow map on;
  // post: into a float target like post's scene target) into a 1-pixel viewport/target,
  // adapting the count to ~12 ms. The frames in between still show the old settings.
  async warmPrograms(g) {
    const r = this.renderer, post = this.post;
    const wantShadow = !!g.shadows && !r.shadowMap.enabled;
    const wantPost = !!g.post && !post.enabled;
    this.warmStats = { slices: 0, maxMs: 0, draws: 0 };
    if (!wantShadow && !wantPost) return;
    const tok = this._applyTok;
    const garage = this.state === 'garage';
    const scene = garage ? this.garage.scene : this.scene, cam = garage ? this.garage.camera : this.camera;
    const L = 31, lights = [], objs = [], seen = new Set();
    scene.traverse((o) => { if (o.isLight) lights.push(o); });
    scene.traverseVisible((o) => {
      if (!o.material || !(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.geometry) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      const key = ms.map((m) => m.uuid).join() + (o.isInstancedMesh ? 'i' : '') + Object.keys(o.geometry.attributes).sort().join();
      if (!seen.has(key)) { seen.add(key); objs.push(o); }
    });
    const rt = wantPost ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: g.msaa || 0, depthBuffer: true }) : null;
    const rtFs = wantPost ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }) : null;
    const sun = this.sky.sun, sm = r.shadowMap;
    // trees / props cast only once terrain shadows are on (harmless while the shadow map is off)
    if (wantShadow && this.terrain && !garage) this.terrain.setShadows(true);
    // allocate the shadow map at its final size now (a size change after the warm-up disposed it -> first-use cost again)
    if (wantShadow) { const res = g.shadowRes || 2048; if (sun.shadow.mapSize.x !== res) { sun.shadow.mapSize.set(res, res); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } } }
    let i = 0, k = 3, fsDone = !wantPost, full = false;
    while ((i < objs.length || !fsDone || !full) && tok === this._applyTok) {
      const t0 = performance.now();
      const chunk = objs.slice(i, i + k); i += chunk.length;
      const st = { rt: r.getRenderTarget(), sh: sm.enabled, au: sm.autoUpdate, nu: sm.needsUpdate, cast: sun.castShadow, tm: r.toneMapping, mask: cam.layers.mask, ac: r.autoClear, sc: r.getScissorTest() };
      const fc = chunk.map((o) => o.frustumCulled);
      try {
        // the shadow pass only sees this chunk too (it tests the camera's layers): warms the depth variants
        if (wantShadow) { sm.enabled = true; sm.autoUpdate = true; sun.castShadow = true; }
        if (wantPost) r.toneMapping = THREE.NoToneMapping;
        for (const o of chunk) { o.layers.enable(L); o.frustumCulled = false; }
        for (const l of lights) l.layers.enable(L);
        cam.layers.set(L);
        r.autoClear = false;
        if (rt) r.setRenderTarget(rt); else { r.setRenderTarget(null); r.setScissorTest(true); r.setScissor(0, 0, 1, 1); r.setViewport(0, 0, 1, 1); }
        if (chunk.length) { r.render(scene, cam); this.warmStats.draws += chunk.length; }
        else if (!full) { cam.layers.mask = st.mask; r.render(scene, cam); if (wantShadow) r.render(scene, cam); full = true; } // last: a whole 1-px frame catches anything missed; twice with shadows (three's depth pass uses the PREVIOUS render's light state, so the shadowed depth variants appear only on the 2nd)
        if (!fsDone && i >= objs.length && full) {
          // post's own passes: downsample / upsample / blur / ssao into a float target, composite to the screen
          for (const m of [post.downMat, post.upMat, post.blurMat, post.ssaoMat]) { post.quad.material = m; r.setRenderTarget(rtFs); r.render(post.fsScene, post.fsCam); }
          post.quad.material = post.compMat; r.setRenderTarget(null); r.setScissorTest(true); r.setScissor(0, 0, 1, 1); r.setViewport(0, 0, 1, 1); r.render(post.fsScene, post.fsCam);
          fsDone = true;
        }
      } catch (e) { i = objs.length; fsDone = true; full = true; } finally {
        chunk.forEach((o, j) => { o.layers.disable(L); o.frustumCulled = fc[j]; });
        for (const l of lights) l.layers.disable(L);
        cam.layers.mask = st.mask;
        sm.enabled = st.sh; sm.autoUpdate = st.au; sm.needsUpdate = st.nu; sun.castShadow = st.cast; r.toneMapping = st.tm; r.autoClear = st.ac;
        r.setRenderTarget(st.rt); r.setScissorTest(st.sc);
        const sz = r.getSize(new THREE.Vector2()); r.setViewport(0, 0, sz.x, sz.y); r.setScissor(0, 0, sz.x, sz.y);
      }
      const dt = performance.now() - t0;
      this.warmStats.slices++; this.warmStats.maxMs = Math.max(this.warmStats.maxMs, dt);
      k = Math.max(1, Math.min(24, Math.round(k * Math.min(2, 12 / Math.max(1, dt)))));
      if (i < objs.length || !fsDone || !full) { this.wake(); await nextFrame(); }
    }
    if (rt) rt.dispose(); if (rtFs) rtFs.dispose();
    sm.needsUpdate = true; // the warm passes left a partial shadow map
  }
  // v6: settings UI changes are applied once they settle (a slider fires on every step)
  queueGraphics() {
    clearTimeout(this._gfxT);
    this._gfxT = setTimeout(() => { this.applyGraphics(); }, 320);
  }
  compileBackground() {
    const r = this.renderer;
    const scene = this.state === 'garage' ? this.garage.scene : this.scene, cam = this.state === 'garage' ? this.garage.camera : this.camera;
    // without KHR_parallel_shader_compile compileAsync is a blocking compile plus a
    // console warning: then the programs simply compile on the next drawn frame
    try { if (r.compileAsync && r.extensions.has('KHR_parallel_shader_compile')) r.compileAsync(scene, cam).then(() => this.wake()).catch(() => {}); else this.wake(); } catch (e) { /* ignore */ }
  }
  // Picking a time of day glides the clock forward to it over a few seconds
  // (sun, sky, light and fog follow continuously) instead of jumping there.
  applyTimeOfDay(instant = false) {
    const tod = this.settings.timeOfDay;
    this.hourTarget = TOD_PRESETS[tod] ?? TOD_PRESETS.day; if (instant || this.state !== 'playing') this.hour = this.hourTarget;
    this.wake();
  }
  // a chosen weather builds up / clears gradually (instant only at load)
  applyWeather(instant = false) {
    if (this.weather) this.weather.setForced(this.settings.weather);
    // v5.1: outside a running game (menu, pause, garage) the change shows at once (nothing advances there)
    if (this.weather && this.settings.weather !== 'auto') this.weather.setState(this.settings.weather, instant || (this.state !== 'playing' && this.state !== 'loading'));
    if (this.weather && this.state !== 'playing' && this.state !== 'loading' && this.world) { const w = this.world.terrain._wW; if (w) this.weather.update(0, w); this.weather.events.length = 0; this.world.setWeather(this.weather.roadWet, this.weather.roadSnow); }
    this.wake();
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
    // v5.1: devicePixelRatio is capped per preset (Ultra 3, High 2, Medium 1.75, Low 1.5, Battery 1.25)
    // before the render scale; adaptive quality only scales it down as its last step
    const dpr = Math.min(window.devicePixelRatio || 1, g.dprCap || 1.5);
    const scale = (g.resScale || 1) * (this.dynScale || 1);
    this.renderer.setPixelRatio(dpr * scale);
    this.renderScale = Math.min(1, scale * dpr / (window.devicePixelRatio || 1)); // < 1: upscaled to the screen (sharpened in post)
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.checkPortrait();
    this.wake();
  }
  // Phones are landscape-only: when the rotate prompt covers the screen, pause
  // so the car is not driving blind; the pause menu waits after rotating back.
  portraitBlocked() {
    const r = document.getElementById('rotate');
    return !!(r && r.classList.contains('enabled') && matchMedia('(orientation: portrait) and (max-width: 820px) and (pointer: coarse)').matches);
  }
  checkPortrait() {
    if (this.state === 'playing' && this.portraitBlocked()) this.pause();
  }

  // ---------- modes ----------
  // v6: the garage is the home screen. Nothing of the open world runs or is
  // drawn here: the car sits on the garage turntable and only the small garage
  // scene renders (and sleeps once still).
  toGarage() {
    this.state = 'garage';
    document.body.classList.add('in-garage'); // the garage works upright too: no rotate prompt there
    this.mode = 'demo';
    for (const id of ['pause', 'results', 'photo', 'startSheet']) this.ui.hide(id);
    this.ui.setHudVisible(false);
    this.parkCar();
    if (this.traffic) this.traffic.clearAll();
    if (this.camera.view && this.camera.view.enabled) this.camera.clearViewOffset();
    this.garage.setCar(this.car3d);
    this.car3d.setInteriorMode(false);
    this.cockpit.root.visible = false;
    this.input.enabled = true;
    this.audio.horn(false); this.audio.scrape(0, true);
    this.sys.ind = 0; this.sys.hazard = false;
    this.audio.update(this.vehicle, 0, false, false);
    this.audio.garage && this.audio.garage(true);
    this.garageFocus = 'home';
    this.garage.focus('home'); this.garage.snap();
    this.ui.showGarage();
    this.precompileGarage();
    this.wake();
  }
  // leaving the garage for the road: the car goes back into the world
  leaveGarage() {
    document.body.classList.remove('in-garage');
    if (this.car3d.root.parent === this.scene) return;
    if (this.car3d.bay) { this.car3d.engineView(false); this.car3d.bay.t = 0; this.car3d.bay.update(0); this.car3d.bay.show(false); }
    this.garage.setCar(null);
    this.scene.add(this.car3d.root);
    this.ui.hideGarage();
    this.audio.garage && this.audio.garage(false);
    this.ensureCockpit();
  }
  // a parked car at the start line: placed, then settled on its springs with
  // physics only (no rendering)
  parkCar() {
    this.placeCar(this.homeF || SPAWN_F);
    const v = this.vehicle;
    for (let k = 0; k < 240; k++) v.step(1 / 120, { throttle: 0, brake: 1, handbrake: 1, steer: 0 }, { auto: true, abs: false, tcs: false, esc: false, autoClutch: true });
    this.prev = { pos: v.pos.slice(), q: v.q.slice() };
    this.alpha = 1; this.acc = 0;
  }
  // start sheet -> road: weather, time, traffic, road layout, mode
  startGame(opts = {}) {
    const s = this.settings;
    for (const k of ['weather', 'timeOfDay', 'traffic', 'road']) if (opts[k]) s[k] = opts[k];
    const mode = opts.mode === 'drift' ? 'drift' : 'free';
    s.lastMode = mode;
    this.saveSettings();
    // weather / time apply at once while still in the garage state (nothing glides there)
    this.applyWeather(true);
    this.applyTimeOfDay(true);
    U.uOneWay.value = s.road === 'oneway' ? 1 : 0;
    // the sky has not been updated in the garage: bring its light state to the chosen time now
    try { this.sky.update(this.hour, this.camera, this.car3d.root.position, this.fogTint || [0.7, 0.75, 0.8], 0, this.baseH ?? this.vehicle.pos[1] - 8, 0.016, this.weather); this.sky.envT = 0; } catch (e) { /* first frame does it */ }
    if (this.traffic) { this.traffic.oneWay = s.road === 'oneway'; this.traffic.setLevel(s.traffic); }
    this.startMode(mode);
    this.precompile();
  }
  startMode(mode) {
    if (mode !== 'drift') mode = 'free';
    if (this.state === 'garage') this.leaveGarage();
    this._recShown = false;
    this.mode = mode;
    this.state = 'playing';
    this.ui.setHudVisible(true);
    this.ui.updateTouchLayout();
    this.drift.reset();
    this.placeCar(this.homeF || SPAWN_F);
    if (this.traffic) this.traffic.clearAll();
    this.rig.orbit.noAuto = false;
    this.acc = 0;
    this.rig.setMode(this.settings.camera);
    this.updateCameraVisibility();
    this.skids.clear(); this.tracks.clear(); this.smoke.clear(); this.sparks.clear();
    this.distStart = SPAWN_F;
    this.trip = 0;
    this.playTime = 0;
    this.lowT = 0;
    this.audio.unlock();
    if (isMobile) this.goFullscreen();
    this.checkPortrait();
    this.last = performance.now();
    this.wake();
  }
  restart() { this.ui.hide('pause'); this.startMode(this.mode === 'demo' ? 'free' : this.mode); }
  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.audio.horn(false); this.audio.scrape(0, true);
    this.audio.update(this.vehicle, 0, false, false);
    this.ui.show('pause');
  }
  resume() { this.ui.hide('pause'); this.state = 'playing'; this.wake(); this.last = performance.now(); }
  // garage frame: the garage scene only (no world, physics, traffic or sky)
  garageFrame(dt) {
    const busy = this.garage.update(dt);
    this._garageBusy = busy;
    const fd = U.uFogDensity.value, mi = U.uMist.value, wt = U.uWet.value;
    U.uFogDensity.value = 0; U.uMist.value = 0; U.uWet.value = 0;
    const sh = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = true;
    this.garage.render(this.post, 1.0);
    this.renderer.shadowMap.autoUpdate = sh;
    U.uFogDensity.value = fd; U.uMist.value = mi; U.uWet.value = wt;
    if (this.captureNext) { this.captureNext = false; this.savePhoto(); }
  }
  enterPhoto() {
    if (this.state !== 'playing' && this.state !== 'paused') return;
    this.photoFrom = this.state;
    this.state = 'photo';
    this.ui.hide('pause');
    this.ui.setHudVisible(false);
    this.ui.show('photo');
    this.photoCam = this.rig.mode;
    this.rig.setMode('orbit');
    this.rig.orbit.auto = false; this.rig.orbit.noAuto = false; this.rig.orbit.dist = 6.5 * this.carScale(); this.rig.orbit.pitch = 0.15;
    this.updateCameraVisibility();
    this.audio.horn(false);
  }
  exitPhoto() {
    this.ui.hide('photo');
    this.state = 'playing';
    this.ui.setHudVisible(true);
    this.rig.setMode(this.photoCam || this.settings.camera);
    this.updateCameraVisibility();
    this.last = performance.now();
  }
  capturePhoto() { this.captureNext = true; }
  updateCameraVisibility() {
    if (this.state !== 'garage') this.ensureCockpit();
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
    } catch (e) { /* iOS Safari: standalone PWA is fullscreen */ }
  }

  // ---------- frame ----------
  frame() {
    const now = performance.now();
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!(dt > 0)) dt = 1 / 60;
    // FPS: real frames per wall-clock second over a ~0.5 s window, from the
    // unclamped frame time (the old smoothed 1/dt used the clamped dt and
    // could never read below 10). Gaps > 5 s (tab hidden) restart the window.
    if (dt > 5) { this._fpsN = 0; this._fpsT = 0; } else {
      this._fpsN = (this._fpsN || 0) + 1; this._fpsT = (this._fpsT || 0) + dt;
      if (this._fpsT >= 0.5) { this.fpsAvg = this._fpsN / this._fpsT; this._fpsN = 0; this._fpsT = 0; }
    }
    this.frameMs = (this.frameMs || 0) * 0.9 + 0.1 * Math.min(dt, 1) * 1000;
    dt = Math.min(dt, 0.1);
    this.frameCount = (this.frameCount || 0) + 1;
    this.renderer.info.reset();
    if (this.state === 'garage') { this.input.poll(dt, 0); this.garageFrame(dt); this.stillCheck(); return; }
    const ctl = this.input.poll(dt, this.vehicle.speed);
    this.handleGlobalInput(ctl);
    // v5.1: only a running game simulates (menu / pause / garage are still scenes)
    const running = this.state === 'playing';
    if (running) this.simulate(dt, ctl);
    this.updateCarSystems(dt, ctl);
    this.updateVisuals(dt, ctl, running);
    this.adaptiveQuality(dt);
    if (this.state === 'paused') this.stillCheck();
    else if (this._still) this._still.n = 0;
  }

  // v5.1 battery: in the menu, pause menu and garage nothing moves, so once the
  // picture is complete (camera still, framing glide done, world streamed in,
  // clock at its target) the render loop is stopped. Any input, resize or UI
  // action wakes it (wake()); the garage renders while the car is orbited.
  stillCheck() {
    const S = this._still || (this._still = { n: 0, m: new Float64Array(32) });
    const cam = this.state === 'garage' ? this.garage.camera : this.camera;
    const a = cam.matrixWorld.elements, b = cam.projectionMatrix.elements;
    let moved = false;
    for (let i = 0; i < 16; i++) { if (Math.abs(a[i] - S.m[i]) > 1e-5 || Math.abs(b[i] - S.m[16 + i]) > 1e-6) moved = true; S.m[i] = a[i]; S.m[16 + i] = b[i]; }
    let busy = moved || this.captureNext;
    if (this.state === 'garage') busy = busy || this._garageBusy;
    else busy = busy || Math.abs(this.viewShift || 0) > 0.002 || (this.hourTarget != null && this.hour !== this.hourTarget)
      || (this.terrain && this.terrain.queue && (this.terrain.queue.length || this.terrain.active));
    S.n = busy ? 0 : S.n + 1;
    if (S.n > 12 && !this.noSleep) this.sleep();
  }
  sleep() {
    if (this.sleeping) return;
    this.sleeping = true;
    this.renderer.setAnimationLoop(null);
    // a gamepad has no events: look at it a few times a second while asleep
    this._padT = setInterval(() => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const p of pads) if (p && p.connected && (p.buttons.some((x) => x.pressed) || p.axes.some((x) => Math.abs(x) > 0.5))) { this.wake(); return; }
    }, 200);
  }
  wake() {
    if (this._still) this._still.n = 0;
    if (!this.sleeping) return;
    this.sleeping = false;
    clearInterval(this._padT);
    this.last = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  handleGlobalInput(ctl) {
    if (ctl.pause) {
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused') this.resume();
      else if (this.state === 'photo') this.exitPhoto();
    }
    if (ctl.photo) { if (this.state === 'photo') this.exitPhoto(); else if (this.state === 'playing') this.enterPhoto(); }
    if (this.state === 'playing') {
      if (ctl.camera) { const m = this.rig.next(); this.settings.camera = m; this.saveSettings(); this.updateCameraVisibility(); this.ui.toast(t(m), 900); }
      if (ctl.reset) this.resetCarOnRoad();
      if (ctl.lights) this.cycleLights();
      if (ctl.indLeft) this.toggleIndicator(-1);
      if (ctl.indRight) this.toggleIndicator(1);
      if (ctl.hazard) this.toggleHazard();
      if (ctl.wipers) this.cycleWipers();
      if (ctl.map) { this.settings.showMap = !this.settings.showMap; this.saveSettings(); }
    }
    const horn = !!ctl.horn && this.state === 'playing';
    if (horn !== this.sys.horn) { this.sys.horn = horn; this.audio.horn(horn); }
  }

  // ---- car systems (driver controls) ----
  cycleLights() {
    // cycle: Auto -> the next manual state after what Auto shows now -> ... -> back to Auto.
    // Every press changes what the lamps do, and Auto is always one press away.
    if (this.sys.lights == null) {
      const e = this.autoLights() ? 1 : 0;
      this.sys.lightsFrom = e;
      this.sys.lights = (e + 1) % 3;
    } else {
      const n = (this.sys.lights + 1) % 3;
      this.sys.lights = n === this.sys.lightsFrom ? null : n;
    }
    const L = this.sys.lights;
    this.ui.toast(L == null ? `${t('lightsAuto')} (${t(this.autoLights() ? 'lightsLow' : 'lightsOff')})` : t(['lightsOff', 'lightsLow', 'lightsHigh'][L]), 900);
    this.audio.click(0.12, 1800);
  }
  toggleIndicator(dir) {
    this.sys.ind = this.sys.ind === dir ? 0 : dir;
    this.sys.indPeak = 0;
    if (this.sys.ind && !this.sys.hazard) { this.sys.blinkT = 0; }
    this.audio.click(0.1, 2200);
  }
  toggleHazard() {
    this.sys.hazard = !this.sys.hazard;
    this.sys.blinkT = 0;
    this.audio.click(0.12, 2000);
  }
  cycleWipers() {
    const order = ['off', 'auto', 'slow', 'fast'];
    this.sys.wipers = order[(order.indexOf(this.sys.wipers) + 1) % order.length];
    this.ui.toast(`${t('wipers')}: ${t('wip_' + this.sys.wipers)}`, 900);
    this.audio.click(0.1, 1600);
  }
  autoLights() {
    const a = this.sky.atmos, w = this.weather;
    return a.night > 0.25 || a.day < 0.35 || (w && (w.fogAmt > 0.45 || w.rainAmt > 0.35 || w.p.storm > 0.4));
  }
  lightsMode() {
    if (this.state === 'garage') return 0;
    return this.sys.lights ?? (this.autoLights() ? 1 : 0);
  }
  wiperMode() {
    const m = this.sys.wipers, w = this.weather;
    if (this.state === 'garage') return 'off';
    if (m !== 'auto') return m;
    const wet = w.rainAmt + w.snowAmt * 0.6;
    return wet > 0.55 ? 'fast' : wet > 0.04 ? 'slow' : 'off';
  }
  updateCarSystems(dt, ctl) {
    const S = this.sys, v = this.vehicle;
    // indicator self-cancel after the wheel returns from a turn
    if (S.ind && !S.hazard) {
      const st = ctl.steer * S.ind;
      S.indPeak = Math.max(S.indPeak, st);
      if (S.indPeak > 0.45 && st < 0.08) { S.ind = 0; }
    }
    const blinking = S.ind !== 0 || S.hazard;
    if (blinking) {
      S.blinkT += dt;
      const on = (S.blinkT % 0.72) < 0.38;
      if (on !== S.blinkOn) { S.blinkOn = on; if (this.state === 'playing') this.audio.relay(on, this.rig.mode === 'cockpit'); }
    } else if (S.blinkOn) { S.blinkOn = false; }
    S.indL = S.blinkOn && (S.hazard || S.ind < 0);
    S.indR = S.blinkOn && (S.hazard || S.ind > 0);
    // wipers
    const wm = this.wiperMode();
    const prevPh = this.cockpit.wiperStroke ?? 0;
    const rain = this.weather.rainAmt + this.weather.snowAmt * 0.5;
    this.wiperTime = (this.wiperTime || 0) + dt;
    this.cockpit.updateWipers(dt, wm, rain, this.wiperTime);
    const ph = this.cockpit.wiperStroke;
    if (this.state === 'playing' && this.cockpit.wipersMoving && ((prevPh < 0.5 && ph >= 0.5) || ph < prevPh)) this.audio.wiper(this.rig.mode === 'cockpit', wm === 'fast' ? 1.5 : 1);
    this.cockpit.rainU.uSpeedW.value = Math.abs(v.forwardSpeed);
  }

  simulate(dt, ctl) {
    const v = this.vehicle, s = this.settings;
    let inp, opts;
    if (this.autopilot) {
      inp = this.ai.control(v, dt);
      opts = { auto: true, abs: true, tcs: false, esc: false, autoClutch: true };
      if (this.ai.wantReset) { this.resetCarOnRoad(); this.ai.stuck = 0; }
    } else {
      inp = { ...ctl };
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
        const yaw = v.angVel[1];
        if (Math.abs(beta) > 0.55 && beta * yaw < 0) inp.throttle *= clamp(1 - (Math.abs(beta) - 0.55) * 2.5, 0.25, 1);
      }
      opts = { auto: s.transmission !== 'manual', abs: s.abs, tcs: s.tcs, esc: s.esc, autoClutch: s.autoClutch };
      this.input.rumble = Math.max(this.input.rumble || 0, clamp((v.impact || 0) / 4, 0, 1), v.wheels.some((w) => w.slip > 2) ? 0.15 : 0);
    }
    const h = this.physDt || 1 / 240;
    this.acc = Math.min((this.acc || 0) + dt, 0.1);
    let steps = 0, maxImpact = 0;
    const shiftUp = inp.shiftUp, shiftDown = inp.shiftDown;
    const scr = this.scrapes; scr.length = 0;
    while (this.acc >= h && steps < 30) {
      this.prev.pos = v.pos.slice(); this.prev.q = v.q.slice();
      const si = Object.assign(this._stepIn || (this._stepIn = {}), inp); si.shiftUp = steps === 0 && shiftUp; si.shiftDown = steps === 0 && shiftDown;
      v.step(h, si, opts);
      maxImpact = Math.max(maxImpact, v.impact);
      // barrier / ground scrapes of this substep (sparks, scrape sound)
      if (v.contacts) for (const c of v.contacts) if (scr.length < 24 && (c.kind !== 'wall' || c.slide > 1)) scr.push({ ...c, h });
      this.acc -= h;
      steps++;
    }
    this.alpha = this.acc / h;
    if (this.traffic && v.impact > maxImpact) maxImpact = v.impact;
    this.lastImpact = maxImpact;
    this.lastInput = inp;
    if (maxImpact > 1.2 && this.state === 'playing') {
      this.audio.impact(maxImpact);
      if (scr.some((c) => c.kind === 'rail') && maxImpact > 2) this.audio.clang(maxImpact);
    }
    this.emitScrapes(dt);
    if (v.p.vehicle === 'truck' && this.state === 'playing') {
      const bk = inp.brake || 0;
      if ((this._brakeHeld || 0) > 0.4 && bk < 0.1 && v.speed < 12) this.audio.airBrake();
      this._brakeHeld = bk > 0.4 ? (this._brakeHeld || 0) + dt : 0;
    }
    const f = v.wheels[0].hint;
    const road = this.world.road;
    const before = road.nReady;
    this.world.ensureRoad(f * DS + 3500, 120);
    if (road.nReady > before) this.markNewRoad(before, road.nReady);
    // keep memory bounded on very long drives: forget road > 12 km behind (in 8 km batches)
    if (f - 6000 - road.b > 4000) road.trim(f - 6000);
    if (v.upright < 0.3 && v.speed < 3) this.flipTimer += dt; else this.flipTimer = 0;
    const far = Math.abs(v.wheels[0].lateral) > 45;
    if (far) this.offTimer += dt; else this.offTimer = 0;
    if (this.flipTimer > 2.5 || this.offTimer > 6) this.resetCarOnRoad();
    // v6.2: remember where the drive is (every 2 s, only while the car is on the road and upright)
    if (this.state === 'playing') {
      this._homeT = (this._homeT || 0) + dt;
      if (this._homeT > 2 && this.flipTimer === 0 && Math.abs(v.wheels[0].lateral) < EDGE && v.upright > 0.8) { this._homeT = 0; if (Math.abs(f - (this.homeF || 0)) > 3) this.saveHome(f - 4); }
    }
    if (this.state === 'playing') {
      const onRoad = v.wheels.filter((w) => w.contact && Math.abs(w.lateral) < EDGE + 0.5).length / 4;
      if (this.mode === 'drift') {
        this.drift.update(dt, v, onRoad);
        for (const e of this.drift.events) this.onDriftEvent(e);
        this.drift.events.length = 0;
      }
      const d = Math.abs(v.forwardSpeed) * dt;
      this.best.totalKm = (this.best.totalKm || 0) + d / 1000;
      this.trip += d;
      this.playTime = (this.playTime || 0) + dt;
    }
    // weather: biome odds around the car, road grip follows wetness / snow
    const w = this.world.terrain._wW || (this.world.terrain._wW = new Float64Array(BIOMES.length));
    this.world.terrain.biomeWeights(v.pos[0], v.pos[2], w);
    this.weather.update(dt, w);
    this.world.setWeather(this.weather.roadWet, this.weather.roadSnow);
  }

  // sparks where metal scrapes metal (guardrails) or the body grinds on the
  // road, dust where the car rubs along the invisible edge; scrape sound
  emitScrapes(dt) {
    const v = this.vehicle, scr = this.scrapes;
    let metal = 0, rub = 0;
    const n = Math.max(1, scr.length);
    for (const c of scr) {
      const lvl = clamp((c.slide - 1.5) / 18, 0, 1);
      if (c.kind === 'rail' || c.kind === 'ground') metal = Math.max(metal, lvl); else rub = Math.max(rub, lvl);
      if (this.state !== 'playing') continue;
      if (c.kind === 'rail' || (c.kind === 'ground' && c.slide > 6)) {
        const rate = (c.kind === 'rail' ? 420 : 160) * clamp((c.slide - 2) / 14, 0, 1.4) / n;
        const cnt = Math.floor(rate * dt + Math.random());
        for (let k = 0; k < cnt; k++) {
          const sp = 0.35 + Math.random() * 0.5;
          this.sparks.emit(c.x, c.y + 0.05 + Math.random() * 0.25, c.z,
            v.vel[0] * sp + c.nx * (0.8 + Math.random() * 2.5) + (Math.random() - 0.5) * 3,
            1 + Math.random() * 3.2,
            v.vel[2] * sp + c.nz * (0.8 + Math.random() * 2.5) + (Math.random() - 0.5) * 3,
            c.kind === 'ground' ? c.y : c.y - 0.45);
        }
      } else if (c.kind === 'wall' && this.smoke.enabled && Math.random() < dt * 14 * clamp(c.slide / 10, 0, 1)) {
        const W = this.weather;
        this.smoke.emit(c.x, c.y + 0.1, c.z, v.vel[0] * 0.2, 0.5, v.vel[2] * 0.2, 0.9, 0.28 * (1 - W.roadWet * 0.7), [0.55, 0.5, 0.42]);
      }
    }
    if (this.state === 'playing') this.audio.scrape(Math.max(metal, rub * 0.8), metal >= rub);
    else this.audio.scrape(0, true);
  }

  onDriftEvent(e) {
    if (e.type === 'bank' && e.points > 0) {
      const word = e.points > 25000 ? t('insane') : e.points > 8000 ? t('great') : t('smooth');
      this.ui.popup(`${word} +${fmtInt(e.points)}`, 'good');
      if (this.drift.maxCombo > (this.best.driftCombo || 0)) { this.best.driftCombo = this.drift.maxCombo; saveBest(this.best); }
      if (this.drift.total > this.best.drift) {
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
    for (let i = a; i < b; i++) { const xi = r.x[i - r.b], zi = r.z[i - r.b]; x0 = Math.min(x0, xi); x1 = Math.max(x1, xi); z0 = Math.min(z0, zi); z1 = Math.max(z1, zi); }
    this.terrain.markDirtyNear(x0, z0, x1, z1);
  }

  updateVisuals(dt, ctl, running) {
    const v = this.vehicle, s = this.settings, W = this.weather;
    if (this.hourTarget != null && this.hour !== this.hourTarget) {
      // forward through the day toward the chosen time, eased, at most ~5 s
      let d = (this.hourTarget - this.hour + 24) % 24;
      if (d > 23.98) d = 0;
      const step = Math.max(dt * 0.25, d * (1 - Math.exp(-dt * 0.9)));
      this.hour = d <= step ? this.hourTarget : (this.hour + step) % 24;
    }
    U.uTime.value += dt;
    // weather uniforms
    U.uWet.value = W.roadWet; U.uSnowCover.value = W.snowCover; U.uRain.value = W.rainAmt; U.uWind.value = W.p.wind;
    const a = clamp(this.alpha ?? 1, 0, 1);
    const pos = [lerp(this.prev.pos[0], v.pos[0], a), lerp(this.prev.pos[1], v.pos[1], a), lerp(this.prev.pos[2], v.pos[2], a)];
    const q0 = (this._q0 || (this._q0 = new THREE.Quaternion())).set(this.prev.q[1], this.prev.q[2], this.prev.q[3], this.prev.q[0]);
    const q1 = (this._q1 || (this._q1 = new THREE.Quaternion())).set(v.q[1], v.q[2], v.q[3], v.q[0]);
    q0.slerp(q1, a);
    const night = this.sky.atmos.night;
    const lm = this.lightsMode();
    this.lightsOn = lm > 0;
    U.uHeadlights.value = lm > 0 ? (lm === 2 ? 1.3 : 1) : 0;
    const wheels = this._wst || (this._wst = [{}, {}, {}, {}]);
    for (let i = 0; i < 4; i++) { const w = v.wheels[i], o = wheels[i]; o.y = v.p.mounts[i][1] - (v.p.restLength - (w.contact ? Math.min(w.comp, v.p.maxTravel) : 0)); o.steer = w.steer; o.angle = w.angle; }
    const brake = (this.lastInput ? this.lastInput.brake : ctl.brake) + ctl.handbrake * 0.5;
    const cs = this._cs || (this._cs = { quat: [1, 0, 0, 0] });
    cs.pos = pos; cs.quat[0] = q0.w; cs.quat[1] = q0.x; cs.quat[2] = q0.y; cs.quat[3] = q0.z; cs.wheels = wheels; cs.steer = v.steerAngle; cs.brake = brake; cs.reverse = v.gear < 0;
    cs.lights = lm; cs.indL = this.sys.indL; cs.indR = this.sys.indR; cs.night = night; cs.haze = W.fogAmt * 0.8 + W.rainAmt * 0.6 + W.snowAmt * 0.6;
    this.car3d.update(cs, dt);
    this.car3d.enableBeams(this.scene, lm);
    this.car3d.root.updateMatrixWorld();
    this.rig.update(dt, this.car3d.root, v, { lookBack: ctl.lookBack && this.state === 'playing', still: this.state === 'paused' });
    // biome / environment
    const f = v.wheels[0].hint;
    const biome = this.world.biomeAtRoad(f);
    const w = this.world.terrain._w; this.world.terrain.biomeWeights(pos[0], pos[2], w);
    const bf = BIOMES[biome].fog;
    this.fogTint = this.fogTint || bf.slice();
    for (let i = 0; i < 3; i++) this.fogTint[i] = lerp(this.fogTint[i], bf[i], 1 - Math.exp(-dt * 0.5));
    {
      const k = 1 - Math.exp(-dt * 0.6);
      const gC = [0, 0, 0], rC = [0, 0, 0]; let snow = 0;
      for (let b = 0; b < w.length; b++) { for (let c = 0; c < 3; c++) { gC[c] += BIOMES[b].grass[c] * w[b]; rC[c] += BIOMES[b].rock[c] * w[b]; } snow += (b === 1 ? 1 : 0) * w[b]; } // v6.2: no snow caps on the forest hills
      if (this._teleported) { U.uBiomeGrass.value.setRGB(...gC); this._teleported = false; }
      const tc = this._tc || (this._tc = new THREE.Color());
      U.uBiomeGrass.value.lerp(tc.setRGB(gC[0], gC[1], gC[2]), k);
      this.sky.ringU.uGrassC.value.lerp(tc.setRGB(gC[0] * 0.85, gC[1] * 0.85, gC[2] * 0.85), k);
      this.sky.ringU.uRockC.value.lerp(tc.setRGB(rC[0] * 0.8, rC[1] * 0.8, rC[2] * 0.85), k);
      this.sky.ringU.uSnow.value = lerp(this.sky.ringU.uSnow.value, snow, k);
    }
    const lakeW = w[3];
    this.baseH = lerp(this.baseH ?? pos[1], lerp(pos[1] - 8, -14, lakeW), 1 - Math.exp(-dt * 0.8));
    const ft = this._ft || (this._ft = [0, 0, 0]);
    for (let i = 0; i < 3; i++) ft[i] = Math.round(this.fogTint[i] * 50) / 50;
    this.sky.update(this.hour, this.camera, this.car3d.root.position, ft, lakeW, this.baseH, dt, W);
    // ambient traffic
    if (this.traffic) this.traffic.update(dt, v, this.camera, night, running, lm);
    this.roads.poolMat.uniforms.uNight.value = night;
    // cockpit instruments
    if (this.cockpit.root.visible) {
      const outT = W.temperature(w, this.hour);
      this.cockpit.update({
        dt, shiftKick: v.shiftTimer > 0 ? (v.shiftTarget > v.gear ? -0.25 : 0.25) : 0, speed: v.forwardSpeed, rpm: v.rpm, gear: v.gear, steer: v.steerAngle / v.p.steerLock, fuel: v.fuel, temp: v.engineTemp, odo: v.odometer + 48200, trip: this.trip,
        boost: v.boost, lights: lm, indL: this.sys.ind < 0 || this.sys.hazard, indR: this.sys.ind > 0 || this.sys.hazard, blink: this.sys.blinkOn, hazard: this.sys.hazard,
        absActive: v.wheels.some((x) => x.abs < 0.9), tcsActive: v.tcs < 0.95, hb: this.lastInput ? this.lastInput.handbrake : 0, checkEngine: v.engineTemp > 0.9,
        clock: this.clockStr(), outT, wiperMode: this.sys.wipers, heading: this.headingStr(), area: BIOMES[biome].name[getLang()] || BIOMES[biome].name.en,
        weather: t('wx_' + W.state),
      }, night);
      this.cockpit.rainU.uLightW.value = 0.25 + 0.75 * (1 - night) * (1 - W.p.storm * 0.5) + lm * 0.15 * night;
      { const h = this.sky.hemi, k = Math.min(1.4, h.intensity * 0.9); this.cockpit.rainU.uSkyW.value.copy(h.color).multiplyScalar(k); this.cockpit.rainU.uGroundW.value.copy(h.groundColor).multiplyScalar(k * 0.6); }
    }
    // the drop layer only costs fill-rate when there is water on the glass
    this.cockpit.rainMesh.visible = this.cockpit.root.visible && this.cockpit.rainU.uRainW.value > 0.004;
    // world streaming
    const budget = this.state === 'playing' ? 4 : 16; // still scenes (pause) finish streaming fast, then sleep
    const fw = v.axis(2);
    this.terrain.update(pos[0], pos[2], budget, false, fw[0], fw[2]);
    this.roads.update(pos[0], pos[2], f, 2.5);
    // grass + weather visuals
    this.grass.updateMap(this.camera.position);
    this.grass.update(this.camera.position, this.car3d.root.position, this.sky, U.uBiomeGrass.value, this.camera);
    this.wfx.update(dt, this.camera, v.vel, W, this.sky);
    for (const e of W.events) if (e.type === 'lightning' && this.state === 'playing') this.audio.thunder(e.dist);
    W.events.length = 0;
    this.updateEffects(dt, running);
    // audio
    const playing = this.state === 'playing';
    this.audio.snowRoad = W.roadSnow;
    this.audio.update(v, dt, this.rig.mode === 'cockpit', playing);
    this.audio.updateAmbience({
      forest: w[0], mountain: w[1], desert: w[2], lake: w[3], meadow: w[4], day: this.sky.atmos.day, night,
      rain: W.rainAmt, snow: W.snowAmt, wind: W.p.wind, water: w[3] * (1 - smoothstep(4, 18, pos[1] - U.uWaterLevel.value)), interior: this.rig.mode === 'cockpit',
    }, dt);
    // rear-view mirror: every 3rd frame, low resolution, no shadow pass, no grass/particles
    if (this.cockpit.root.visible && this.cockpit.mirrorRT && (this.frameCount % (s.gfx.mirrorRate || 3)) === 0) {
      const sh = this.renderer.shadowMap.autoUpdate; this.renderer.shadowMap.autoUpdate = false;
      const hideM = this._mirHide || (this._mirHide = []); hideM.length = 0;
      for (const o of [this.grass.mesh, this.wfx.rain.mesh, this.wfx.snow.mesh, this.smoke.mesh]) if (o) hideM.push(o);
      this.cockpit.renderMirror(this.renderer, this.scene, this.car3d.root, hideM);
      this.renderer.shadowMap.autoUpdate = sh;
    }
    // HUD
    if (this.state === 'playing' || this.state === 'paused') {
      this.ui.updateHud({ car: v, mode: this.mode, drift: this.drift, biome, fps: this.fpsAvg, cameraMode: this.rig.mode, dist: (f - this.distStart) * DS, sys: this.sys, lights: lm, wiper: this.wiperMode(), weather: W, temp: W.temperature(w, this.hour), night: this.sky.atmos.night });
      this.ui.updateTouchVisual(ctl.steer);
      this.mapT = (this.mapT || 0) - dt;
      if (s.showMap && this.mapT <= 0) { this.mapT = 0.08; this.ui.drawMinimap(this.world, v, f); }
    }
    // menu framing
    const shift = 0;
    this.viewShift = lerp(this.viewShift || 0, shift, 1 - Math.exp(-dt * 4));
    if (Math.abs(this.viewShift) > 0.002) {
      const Wd = innerWidth, H = innerHeight;
      this.camera.setViewOffset(Wd, H, this.viewShift * Wd, 0, Wd, H);
    } else if (this.camera.view && this.camera.view.enabled) this.camera.clearViewOffset();
    // planar water reflection (High/Ultra)
    if ((this.frameCount & 1) === 0 || !this.sky.reflect.rt) {
      const hide = this._reflHide || (this._reflHide = []);
      hide.length = 0;
      for (const o of [this.grass.mesh, this.wfx.rain.mesh, this.wfx.snow.mesh, this.smoke.mesh, this.cockpit.root]) if (o) hide.push(o);
      for (const o of this.car3d.beamMeshes) if (o) hide.push(o);
      this.sky.renderReflection(this.renderer, this.scene, this.camera, hide);
    }
    // v5: planar reflection of the player car on the wet road (High+): car-only layer,
    // quarter-ish resolution (soft for free), every 2nd frame, composited in the road shader
    this.renderCarReflection(s.gfx.carReflect && !(this.aqCut && this.aqCut.fx) && U.uWet.value > 0.06 && this.rig.mode !== 'cockpit' && (this.state === 'playing' || this.state === 'photo'));
    // v5: in the dark the shadow pass is refreshed only every 20th frame (moonlight shadows are faint)
    if (s.gfx.shadows) { const sr = this.aqCut && this.aqCut.shadowRate || 1; this.renderer.shadowMap.autoUpdate = (this.sky.sun.intensity > 0.35 && (this.frameCount % sr) === 0) || (this.frameCount % 20) === 0; }
    // render
    const speedBlur = this.rig.mode === 'chase' || this.rig.mode === 'hood' ? clamp((v.speed - 25) / 50, 0, 1) * 0.9 : clamp((v.speed - 30) / 60, 0, 1) * 0.5;
    const lines = this.rig.mode === 'chase' && this.state === 'playing' ? clamp((v.speed - 33) / 30, 0, 1) : 0;
    // v5 sun rays (High+): sun projected to the screen; strongest with a low sun, gone under cloud / at night
    let rays = 0;
    const PP = this._pp || (this._pp = { sunUV: new THREE.Vector2(), rayCol: new THREE.Color(), v: new THREE.Vector3() });
    if (s.gfx.godRays && s.gfx.post && s.gfx.bloom && !(this.aqCut && this.aqCut.fx) && this.rig.mode !== 'cockpit') {
      const A = this.sky.atmos, sv = PP.v.copy(A.sunDir).multiplyScalar(2000).add(this.camera.position).project(this.camera);
      if (sv.z < 1 && A.elev > -0.02) {
        PP.sunUV.set(sv.x * 0.5 + 0.5, sv.y * 0.5 + 0.5);
        const off = Math.max(Math.abs(sv.x), Math.abs(sv.y));
        rays = (0.55 + 0.9 * A.golden) * (1 - 0.85 * smoothstep(0.3, 0.9, W.p.cloud)) * (1 - smoothstep(1.0, 1.8, off)) * (1 - night);
        PP.rayCol.setRGB(...A.sunCol);
      }
    }
    this.post.render(this.scene, this.camera, {
      exposure: this.sky.atmos.exposure, bloom: 0.09 + night * 0.06 + W.lightning * 0.1, speedBlur: this.state === 'playing' && s.gfx.motionBlur && !(this.aqCut && this.aqCut.fx) ? speedBlur : 0, sharpen: this.renderScale < 0.999 && (s.gfx.shaderQ ?? 2) >= 2 ? 0.6 : 0,
      vignette: this.state === 'photo' ? 0.3 : this.rig.mode === 'cockpit' ? 0.25 : 0.38, speedLines: lines,
      rays, sunUV: PP.sunUV, rayCol: PP.rayCol,
    });
    if (this.captureNext) { this.captureNext = false; this.savePhoto(); }
  }

  renderCarReflection(on) {
    U.uCarRefl.value = 0;
    const R = this.carRefl || (this.carRefl = { cam: new THREE.PerspectiveCamera(), rt: null, s: new THREE.Vector2(), p: new THREE.Vector3(), q: new THREE.Vector3(), t: new THREE.Vector3(), d: new THREE.Vector3(), tagged: null, skip: 0 });
    if (!on) { if (R.rt && !this.settings.gfx.carReflect) { R.rt.dispose(); R.rt = null; } return; }
    const r = this.renderer;
    const size = r.getDrawingBufferSize(R.s);
    const kd = 0.4 * Math.min(1, 1.25 / Math.max(1e-3, r.getPixelRatio())); // v5.1: from CSS pixels (soft image)
    const w = Math.max(64, Math.floor(size.x * kd)), h = Math.max(64, Math.floor(size.y * kd));
    if (!R.rt || R.rt.width !== w || R.rt.height !== h) { if (R.rt) R.rt.dispose(); R.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true }); R.skip = 0; }
    // tag the car (layer 3) once per model; lights join the layer so it is lit
    if (R.tagged !== this.car3d) {
      R.tagged = this.car3d;
      this.car3d.root.traverse((o) => { if (o.isMesh && o !== this.car3d.blob && !this.car3d.beamMeshes.includes(o)) o.layers.enable(3); });
      this.sky.sun.layers.enable(3); this.sky.hemi.layers.enable(3);
    }
    U.uResInv.value.set(1 / size.x, 1 / size.y);
    U.tCarRefl.value = R.rt.texture;
    U.uCarRefl.value = 1;
    if ((R.skip++ & 1) === 1) return; // half rate
    // mirror the CAR (not the camera: a mirrored view matrix would flip triangle winding)
    // about the horizontal plane through its ground contact; the sun and the sky/ground
    // light are mirrored for the pass too, so the underside reads as dark as in a real reflection
    const root = this.car3d.root, sun = this.sky.sun, hemi = this.sky.hemi, cam = this.camera;
    const gy = this.car3d.blob.getWorldPosition(R.p).y;
    const py = root.position.y, sy = root.scale.y;
    root.position.y = 2 * gy - py; root.scale.y = -sy; root.updateMatrixWorld(true);
    R.q.copy(sun.position).sub(sun.target.position); const spy = sun.position.y;
    sun.position.y = sun.target.position.y - R.q.y; sun.updateMatrixWorld();
    const hc = R.hc || (R.hc = new THREE.Color()); hc.copy(hemi.color); hemi.color.copy(hemi.groundColor); hemi.groundColor.copy(hc);
    const shI = sun.shadow.intensity; sun.shadow.intensity = 0; // shadow lookups below the ground are meaningless
    const mask = cam.layers.mask; cam.layers.set(3);
    const prevT = r.getRenderTarget(), sh = r.shadowMap.autoUpdate, cc = r.getClearAlpha(), bg = this.scene.background;
    r.shadowMap.autoUpdate = false; this.scene.background = null;
    r.setRenderTarget(R.rt); r.setClearAlpha(0); r.clear();
    r.render(this.scene, cam);
    r.setRenderTarget(prevT); r.setClearAlpha(cc);
    r.shadowMap.autoUpdate = sh; this.scene.background = bg;
    cam.layers.mask = mask; sun.shadow.intensity = shI;
    hemi.groundColor.copy(hemi.color); hemi.color.copy(hc);
    sun.position.y = spy; sun.updateMatrixWorld();
    root.position.y = py; root.scale.y = sy; root.updateMatrixWorld(true);
  }

  clockStr() {
    const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  headingStr() {
    const v = this.vehicle;
    const f = v.axis(2);
    // world: north = -Z
    let deg = (Math.atan2(f[0], -f[2]) * 180 / Math.PI + 360) % 360;
    const dirs = getLang() === 'fa' ? ['شمال', 'شمال‌شرق', 'شرق', 'جنوب‌شرق', 'جنوب', 'جنوب‌غرب', 'غرب', 'شمال‌غرب'] : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    return dirs[Math.round(deg / 45) % 8];
  }

  savePhoto() {
    try {
      this.canvas.toBlob((b) => {
        if (!b) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = `drift-infinity-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        this.ui.toast(t('photoSaved'), 1600);
        this.lastPhotoBytes = b.size;
      }, 'image/png');
    } catch (e) { this.ui.toast('Photo failed', 1600); }
  }

  updateEffects(dt, running) {
    const v = this.vehicle, W = this.weather;
    const light = (this._lc || (this._lc = new THREE.Color())).copy(this.sky.sun.color).multiplyScalar(this.sky.sun.intensity * 0.28);
    const amb = (this._ac || (this._ac = new THREE.Color())).copy(this.sky.hemi.color).multiplyScalar(this.sky.hemi.intensity * 0.55);
    if (running) {
      const vel = v.vel;
      const ex = v.axis(0);
      const snow = W.roadSnow, wet = W.roadWet;
      for (let i = 0; i < 4; i++) {
        const w = v.wheels[i];
        if (!w.contact) { this.skids.break(i); this.tracks.break(i); continue; }
        const slipAmt = clamp((w.slip - 2.4) / 2.5, 0, 1);
        const speed = v.speed;
        // rubber on asphalt; tyre tracks on dirt / gravel / snow
        if (w.surf === 0 && snow < 0.4 && slipAmt > 0.05 && speed > 2) this.skids.add(i, w.cp[0], w.cp[1] + 0.025, w.cp[2], ex[0], ex[2], i < 2 ? 0.22 : 0.25, clamp(slipAmt * 1.2, 0, 0.9) * (1 - wet * 0.5));
        else this.skids.add(i, 0, 0, 0, 0, 0, 0, 0);
        const softTrack = (w.surf === 5 || w.surf === 3 || w.surf === 1 || snow > 0.35) && speed > 1.5;
        if (softTrack) this.tracks.add(i, w.cp[0], w.cp[1] + 0.03, w.cp[2], ex[0], ex[2], 0.24, 0.35 + slipAmt * 0.5);
        else this.tracks.add(i, 0, 0, 0, 0, 0, 0, 0);
        if (!this.smoke.enabled) continue;
        const dusty = w.surf >= 1;
        let rate, col, size, alpha;
        if (snow > 0.35) { rate = clamp((speed - 4) / 14, 0, 1) * (0.25 + slipAmt) * 16; col = [0.92, 0.94, 0.98]; size = 0.7; alpha = 0.32; }
        else if (dusty) { rate = clamp((speed - 3) / 12, 0, 1) * (0.3 + slipAmt) * (w.surf === 5 ? 26 : 18) * (1 - wet * 0.8); col = w.surf === 5 ? [0.66, 0.52, 0.36] : w.surf === 3 ? [0.75, 0.62, 0.45] : w.surf === 2 ? [0.42, 0.38, 0.3] : [0.58, 0.52, 0.44]; size = 0.95; alpha = 0.34; }
        else if (wet > 0.3) { rate = clamp((speed - 8) / 20, 0, 1) * wet * 16 * (i >= 2 ? 1 : 0.4); col = [0.78, 0.8, 0.84]; size = 0.55; alpha = 0.2; }
        else { rate = slipAmt * clamp((speed - 2) / 6, 0, 1) * 34; col = [0.86, 0.86, 0.88]; size = 0.7; alpha = 0.42 * (0.4 + slipAmt); }
        if (rate > 0.5) {
          const n = rate * dt + Math.random();
          for (let k = 0; k < Math.floor(n); k++) {
            this.smoke.emit(w.cp[0] + (Math.random() - 0.5) * 0.3, w.cp[1] + 0.25, w.cp[2] + (Math.random() - 0.5) * 0.3,
              vel[0] * 0.25 + (Math.random() - 0.5) * 1.5, 0.4 + Math.random() * 0.6, vel[2] * 0.25 + (Math.random() - 0.5) * 1.5, size, alpha, col);
          }
        }
      }
    }
    this.smoke.update(running ? dt : 0, light, amb);
    this.sparks.update(running ? dt : 0);
  }

  // Adaptive quality aiming at a steady 60 fps (v5.1). A ladder of steps that
  // first gives up the expensive effects and keeps the pixels: 1 shadow map
  // half size + one grass level + fewer near trees, 2 sun rays / motion blur /
  // wet-road car reflection off + half particles, 3 shadows refreshed every 3rd
  // frame + no grass, 4 draw distance -18 %; only then resolution, in small
  // steps (never below 0.8 of the preset on High/Ultra) as the last resort.
  // Steps climb back after sustained headroom; a step that had to be undone
  // soon after going up is blocked for a while (no oscillation). With "Auto
  // quality" off nothing changes on its own.
  adaptiveQuality(dt) {
    if (this.state !== 'playing') return;
    const s = this.settings;
    const L = this.aq || (this.aq = { level: 0, lowT: 0, highT: 0, upAt: -1e9, block: 0, t: 0, fails: 0 });
    if (!s.autoQuality) { if (L.level) { L.level = 0; this.applyAdaptive(); } return; }
    L.t += dt;
    const fps = this.fpsAvg;
    const maxLevel = AQ_FEATURE_STEPS + this.aqRes().length;
    if (L.cool > 0) { L.cool -= dt; L.lowT = 0; L.highT = 0; return; }
    L.lowT = fps < 52 ? L.lowT + dt : Math.max(0, L.lowT - dt * 0.5);
    L.highT = fps > 58.5 ? L.highT + dt : 0;
    if (L.block > 0) L.block -= dt;
    let changed = false;
    const wait = fps < 30 ? 0.35 : fps < 42 ? 0.6 : 0.9;
    if (L.lowT > wait && L.level < maxLevel && (this.playTime || 0) > 1.5) {
      L.level = Math.min(maxLevel, L.level + (fps < 30 && L.level < AQ_FEATURE_STEPS - 1 ? 2 : 1));
      L.lowT = 0; changed = true;
      if (L.t - L.upAt < 20) { L.fails++; L.block = 30 * Math.min(4, L.fails); }
    } else if (L.highT > 6 && L.level > 0 && L.block <= 0) {
      L.level--; L.highT = 0; L.upAt = L.t; changed = true;
    }
    if (changed) { this.applyAdaptive(); L.cool = 0.6; }
    if ((this.playTime || 0) < 6) return;
    this.slowT = fps < 30 && L.level >= maxLevel ? (this.slowT || 0) + dt : 0;
    const idx = PRESET_ORDER.indexOf(s.preset);
    if (this.slowT > 4 && idx > 0) {
      this.slowT = 0;
      s.preset = PRESET_ORDER[idx - 1];
      s.gfx = { ...PRESETS[s.preset] };
      this.saveSettings();
      L.level = AQ_FEATURE_STEPS;
      this.applyGraphics();
      this.ui.toast(`${t('qualityLowered')}: ${t(s.preset)}`, 2400);
    }
  }
  adaptiveReset() { if (this.aq) { this.aq.level = 0; this.aq.fails = 0; this.aq.block = 0; } this.applyAdaptive(); }
  // resolution steps (fractions of the preset's render scale), used only after every feature step
  aqRes() { const hi = this.settings.preset === 'high' || this.settings.preset === 'ultra'; return hi ? [0.93, 0.86, 0.8] : [0.92, 0.85, 0.78, 0.72]; }
  // map the adaptive level onto the renderer / world settings
  applyAdaptive() {
    const L = this.aq || { level: 0 };
    const lv = L.level, F = AQ_FEATURE_STEPS;
    const resL = this.aqRes();
    this.dynScale = lv > F ? resL[Math.min(lv - F, resL.length) - 1] : 1;
    const g = this.settings.gfx;
    const cut = this.aqCut || (this.aqCut = {});
    cut.fx = lv >= 2; cut.shadowRate = lv >= 3 ? 3 : 1;
    const sh = this.sky.sun.shadow;
    const res = lv >= 1 ? Math.max(512, (g.shadowRes || 2048) / 2) : (g.shadowRes || 2048);
    if (g.shadows && sh.mapSize.x !== res) { sh.mapSize.set(res, res); if (sh.map) { sh.map.dispose(); sh.map = null; } }
    const gDrop = lv >= 3 ? 9 : lv >= 1 ? 1 : 0;
    const [gG, gR] = GRASS_LEVELS[Math.max(0, (g.grass ?? 0) - gDrop)] || [0, 0];
    const gl = (g.grass ?? 0) * 10 + gDrop;
    if (this._aqGrass !== gl) { this._aqGrass = gl; this.grass.setQuality(gG, gR); this.grass.updateMap(new THREE.Vector3(...this.vehicle.pos), true); }
    if (this.terrain) {
      this.terrain.treeHQ = (g.treeHQ ?? 280) * (lv >= 1 ? 0.6 : 1);
      const dd = g.drawDist * (lv >= 4 ? 0.82 : 1);
      if (this.terrain.drawDist !== dd) { this.terrain.drawDist = dd; this.roads.drawDist = dd; }
    }
    this.smoke.setMax(Math.round(g.particles * (lv >= 2 ? 0.5 : 1)));
    this.resize();
  }

  // ---------- service worker ----------
  registerSW() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
      this.swReg = reg;
      const onWaiting = (wk) => { this.ui.toast(t('update'), 0, () => { wk.postMessage({ type: 'SKIP_WAITING' }); }); };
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

  // test / debug hook: jump to the first road stretch of a biome (and build it)
  debugTeleport(biome, minF = 300, speed = 0) {
    const road = this.world.road;
    let f = -1;
    for (let tries = 0; tries < 40 && f < 0; tries++) {
      this.world.ensureRoad(road.nReady * DS + 4000);
      for (let i = Math.max(minF, road.b + 30); i < road.nReady - 700; i++) { let ok = true; for (let j = -30; j <= 600 && ok; j += 30) ok = road.biome[(i + j) - road.b] === biome; if (ok && biome === 2) ok = (road.dirt[(i + 60) - road.b] || 0) > 0.5; if (ok && biome === 3) { let wet = 0; for (let j = 50; j <= 130; j += 20) { const fr = road.frameAt(i + j, {}); for (const l of [-34, -24, 24, 34]) if (this.world.terrain.height(fr.x + fr.rx * l, fr.z + fr.rz * l) < -0.6) { wet++; break; } } ok = wet >= 4; } if (ok) { f = i + 40; break; } }
    }
    if (f < 0) return false;
    this.placeCar(f, speed);
    const fr = road.frameAt(f, {});
    for (let k = 0; k < 400; k++) { const a = this.roads.update(fr.x, fr.z, f, 50); const b = this.terrain.update(fr.x, fr.z, 50); if (a && b) break; }
    this.grass.updateMap(new THREE.Vector3(fr.x, fr.y, fr.z), true);
    this.fogTint = null;
    return f;
  }

  // test / debug hooks: advance the simulation (with streaming) without rendering
  fastForward(seconds, step = 1 / 30) {
    const n = Math.round(seconds / step);
    for (let i = 0; i < n; i++) {
      const ctl = this.input.poll(step, this.vehicle.speed);
      this.handleGlobalInput(ctl);
      if (this.state !== 'playing') break;
      this.simulate(step, ctl);
      this.updateCarSystems(step, ctl);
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
      geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs ? info.programs.length : 0, calls: info.render.calls, triangles: info.render.triangles,
      drift: { total: this.drift.total, live: this.drift.live(), active: this.drift.active, mult: this.drift.mult },
      camera: this.rig.mode, obstacles: this.world.obstacles.size,
      weather: this.weather.state, wet: +this.weather.roadWet.toFixed(2), snow: +this.weather.snowCover.toFixed(2), biome: this.world.biomeAtRoad(v.wheels[0].hint),
      lights: this.lightsMode(), ind: this.sys.ind, hazard: this.sys.hazard, wipers: this.sys.wipers, hour: +this.hour.toFixed(2),
    };
  }
}

const game = new Game();
game.THREE = THREE;
window.__game = game;
game.PRESETS = PRESETS;
game.init().catch((e) => { console.error(e); const h = document.querySelector('#loading .hint'); if (h) h.textContent = 'Error: ' + e.message; });
