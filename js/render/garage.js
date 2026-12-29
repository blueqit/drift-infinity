// v6: the garage — the game's home screen. A small, cheap interior scene
// (one merged mesh per material, a baked room environment for the car's
// reflections, a half-resolution planar mirror for the epoxy floor) that is
// rendered instead of the open world while the player picks and builds a car.
// Nothing of the game runs here; the render loop sleeps once the picture is
// still (see Game.stillCheck).
import * as THREE from '../../vendor/three.module.min.js';
import { bake, rbox, cylX, cylZ, adder } from './vehicleCore.js';
import { clamp, lerp } from '../util.js';

const ROOM = { w: 15, d: 12, h: 4.4 };

function canvasTex(w, h, draw, srgb = true, rep = [1, 1]) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]);
  t.anisotropy = 4;
  return t;
}
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// epoxy floor: charcoal with fine coloured flakes (albedo) + roughness variation
function floorTextures() {
  const col = canvasTex(512, 512, (c, w, h) => {
    c.fillStyle = '#2a2d31'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const v = rnd();
      c.fillStyle = v < 0.45 ? '#3b3f45' : v < 0.75 ? '#1c1e21' : v < 0.9 ? '#555a61' : v < 0.97 ? '#2d3a52' : '#6a707a';
      const s = 0.8 + rnd() * 1.8;
      c.fillRect(rnd() * w, rnd() * h, s, s * (0.6 + rnd() * 0.6));
    }
  }, true, [7, 7]);
  const rough = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = 'rgb(70,70,70)'; c.fillRect(0, 0, w, h);
    // soft swirl marks from polishing + a few scuffs
    c.globalAlpha = 0.08;
    for (let i = 0; i < 90; i++) { c.strokeStyle = rnd() < 0.5 ? '#aaa' : '#222'; c.lineWidth = 2 + rnd() * 8; c.beginPath(); c.arc(rnd() * w, rnd() * h, 10 + rnd() * 60, rnd() * 6, rnd() * 6 + 2); c.stroke(); }
    c.globalAlpha = 1;
  }, false, [5, 5]);
  return { col, rough };
}
function slatTexture() {
  return canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#3a3e44'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) { c.fillStyle = '#25282c'; c.fillRect(0, y + 26, w, 6); c.fillStyle = '#4a4f56'; c.fillRect(0, y + 25, w, 1); }
  }, true, [6, 1]);
}
function wallTexture() {
  return canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#8f949b'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) { c.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.05)'; c.fillRect(rnd() * w, rnd() * h, 2, 2); }
    c.fillStyle = 'rgba(0,0,0,0.08)'; c.fillRect(0, 0, w, 2); c.fillRect(0, 0, 2, h); // block joints
  }, true, [8, 2]);
}
function pegboardTexture() {
  return canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = '#20242b'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#0c0e11';
    for (let y = 8; y < h; y += 16) for (let x = 8; x < w; x += 16) { c.beginPath(); c.arc(x, y, 2.2, 0, 7); c.fill(); }
    // tool silhouettes (wrenches, screwdrivers, hammer, pliers)
    c.lineCap = 'round';
    const tools = (x0, y0) => {
      for (let k = 0; k < 7; k++) { c.strokeStyle = '#a9b0ba'; c.lineWidth = 4 + k * 0.6; c.beginPath(); c.moveTo(x0 + k * 18, y0); c.lineTo(x0 + k * 18, y0 + 46 + k * 7); c.stroke(); c.lineWidth = 2; c.beginPath(); c.arc(x0 + k * 18, y0 - 3, 5 + k * 0.4, 0, 7); c.stroke(); }
      for (let k = 0; k < 5; k++) { c.strokeStyle = ['#d8202a', '#f5c400', '#1f6bff', '#0e8a5f', '#d8202a'][k]; c.lineWidth = 7; c.beginPath(); c.moveTo(x0 + 150 + k * 16, y0); c.lineTo(x0 + 150 + k * 16, y0 + 26); c.stroke(); c.strokeStyle = '#ccd'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x0 + 150 + k * 16, y0 + 26); c.lineTo(x0 + 150 + k * 16, y0 + 60); c.stroke(); }
      c.fillStyle = '#7a8088'; c.fillRect(x0 + 250, y0, 34, 14); c.strokeStyle = '#3b2a1c'; c.lineWidth = 7; c.beginPath(); c.moveTo(x0 + 267, y0 + 14); c.lineTo(x0 + 267, y0 + 80); c.stroke();
      c.strokeStyle = '#d8202a'; c.lineWidth = 6; c.beginPath(); c.moveTo(x0 + 310, y0); c.lineTo(x0 + 322, y0 + 70); c.moveTo(x0 + 330, y0); c.lineTo(x0 + 318, y0 + 70); c.stroke();
    };
    tools(40, 50); tools(40 + 380, 140);
  }, true, [1, 1]);
}
function neonTexture() {
  return canvasTex(1024, 256, (c, w, h) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const [blur, col] of [[28, '#1d5cff'], [12, '#4f8dff'], [0, '#e8f1ff']]) {
      c.shadowColor = col; c.shadowBlur = blur; c.fillStyle = col;
      c.font = '900 96px Vazirmatn, sans-serif'; c.fillText('دریفت بی‌نهایت', w / 2, 92);
      c.font = '800 54px Vazirmatn, sans-serif'; c.fillText('INFINITY DRIFT', w / 2, 192);
    }
  }, true, [1, 1]);
}
function doorTexture() {
  return canvasTex(256, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, 16);
    for (let y = 0; y < h; y += 16) { c.fillStyle = '#7d848d'; c.fillRect(0, y, w, 16); c.fillStyle = '#5b6168'; c.fillRect(0, y + 13, w, 3); c.fillStyle = '#9aa1aa'; c.fillRect(0, y + 1, w, 1); }
    void g;
  }, true, [3, 4]);
}

export class Garage {
  constructor(renderer, quality = {}) {
    this.r = renderer;
    this.q = quality;
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0d10);
    this.world = new THREE.Group(); // everything mirrored by the floor (not the floor)
    scene.add(this.world);
    this.camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.05, 60);
    this.buildRoom();
    this.buildLights();
    // the car's environment: the lit room, baked once (before any car is in it)
    const pm = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene(); envScene.background = scene.background;
    envScene.add(this.world.clone(true));
    for (const l of this.lights) envScene.add(l.clone());
    envScene.add(this.hemi.clone());
    this.envRT = pm.fromScene(envScene, 0.035, 0.1, 40);
    pm.dispose();
    scene.environment = this.envRT.texture;
    scene.environmentIntensity = 0.9;
    // stage: turntable + car (car root parented here while in the garage)
    this.stage = new THREE.Group();
    this.world.add(this.stage);
    this.turn = new THREE.Group();
    this.stage.add(this.turn);
    this.buildTurntable();
    // camera rig
    this.cam = { yaw: 0.75, pitch: 0.13, dist: 6.2, tgt: new THREE.Vector3(0, 0.62, 0), g: { yaw: 0.75, pitch: 0.13, dist: 6.2, tgt: new THREE.Vector3(0, 0.62, 0) }, base: 6.2 };
    this.shift = 0; this.shiftT = 0; this.shiftY = 0; this.shiftYc = 0; // view offsets (customize panel at the bottom)
    this.mirror = { rt: null, s: new THREE.Vector2() };
    this.spin = 0; this.spinV = 0; // car switch animation
    this.car = null;
  }

  // ------------------------------------------------------------ room
  buildRoom() {
    const { w, d, h } = ROOM;
    const g = new THREE.Group(), add = adder(g);
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const ft = floorTextures();
    // floor (own mesh: drawn with the mirror)
    const floorMat = std({ map: ft.col, roughness: 1, roughnessMap: ft.rough, metalness: 0.0, color: 0xffffff });
    this.floorU = { tMirror: { value: null }, uResInv: { value: new THREE.Vector2(1, 1) }, uMirror: { value: 0 } };
    floorMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.floorU);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tMirror; uniform vec2 uResInv; uniform float uMirror;')
        .replace('#include <opaque_fragment>', `
          if (uMirror > 0.5) {
            vec2 suv = gl_FragCoord.xy * uResInv;
            float bl = (0.0025 + roughnessFactor * 0.012) * (1.0 + 0.4 * length(vViewPosition) * 0.1);
            vec3 rc = texture2D(tMirror, suv).rgb * 0.4;
            rc += texture2D(tMirror, suv + vec2(bl, 0.0)).rgb * 0.15 + texture2D(tMirror, suv - vec2(bl, 0.0)).rgb * 0.15;
            rc += texture2D(tMirror, suv + vec2(0.0, bl * 1.6)).rgb * 0.15 + texture2D(tMirror, suv - vec2(0.0, bl * 1.6)).rgb * 0.15;
            float nv = clamp(dot(normalize(vViewPosition), vec3(0.0, 0.0, 1.0)), 0.0, 1.0);
            float fr = 0.34 + 0.5 * pow(1.0 - nv, 4.0);
            outgoingLight = outgoingLight * (1.0 - fr * 0.5) + rc * fr * (1.0 - roughnessFactor * 0.45);
          }
          #include <opaque_fragment>`);
    };
    floorMat.customProgramCacheKey = () => 'garage-floor';
    // mirror: floor roughness ~0.3 overall
    floorMat.roughness = 0.62;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), floorMat);
    floor.receiveShadow = true;
    this.floor = floor;
    this.scene.add(floor);
    // painted floor lines: lift bay outline + a work zone border
    const lineMat = std({ color: 0xf2c200, roughness: 0.5 });
    const line = (x, z, lx, lz) => add(new THREE.BoxGeometry(lx, 0.004, lz), lineMat, x, 0.003, z);
    line(-5.2, -1.2, 3.6, 0.07); line(-5.2, 2.2, 3.6, 0.07); line(-3.4, 0.5, 0.07, 3.4);
    // walls: slatwall wainscot + painted block above
    const slat = std({ map: slatTexture(), roughness: 0.7, metalness: 0.2 });
    const wall = std({ map: wallTexture(), roughness: 0.92 });
    const ceil = std({ color: 0x15171a, roughness: 0.95 });
    const wh = 1.25;
    // back (-z) wall, front (+z) wall, left (+x), right (-x)
    for (const [px, pz, ry, len] of [[0, -d / 2, 0, w], [0, d / 2, Math.PI, w], [w / 2, 0, -Math.PI / 2, d], [-w / 2, 0, Math.PI / 2, d]]) {
      const lo = new THREE.PlaneGeometry(len, wh); lo.translate(0, wh / 2, 0); lo.rotateY(ry); lo.translate(px, 0, pz);
      add(lo, slat);
      const hi = new THREE.PlaneGeometry(len, h - wh); hi.translate(0, wh + (h - wh) / 2, 0); hi.rotateY(ry); hi.translate(px, 0, pz);
      add(hi, wall);
      add(new THREE.BoxGeometry(ry === 0 || ry === Math.PI ? len : 0.04, 0.05, ry === 0 || ry === Math.PI ? 0.04 : len), std({ color: 0x1a1c1f, roughness: 0.6, metalness: 0.4 }), px * 0.995, wh, pz * 0.995); // chair rail
    }
    add(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2).translate(0, h, 0), ceil);
    // roll-up door on the back wall
    const door = std({ map: doorTexture(), roughness: 0.45, metalness: 0.75 });
    add(new THREE.PlaneGeometry(4.6, 3.2).translate(1.2, 1.6, -d / 2 + 0.02), door);
    const frame = std({ color: 0x24272b, roughness: 0.5, metalness: 0.6 });
    for (const x of [-1.15, 3.55]) add(new THREE.BoxGeometry(0.12, 3.3, 0.12), frame, x, 1.65, -d / 2 + 0.06);
    add(new THREE.BoxGeometry(4.82, 0.3, 0.3), frame, 1.2, 3.35, -d / 2 + 0.15);
    // neon sign above the bench wall (left/back)
    const neon = new THREE.MeshBasicMaterial({ map: neonTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(1.8, 1.8, 1.8) });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.85), neon);
    sign.position.set(-4.2, 2.85, -d / 2 + 0.05); this.world.add(sign);
    // pegboard + workbench + tool chest (back-left)
    add(new THREE.PlaneGeometry(3.6, 1.6).translate(-4.2, 1.85 - 0.25, -d / 2 + 0.03), std({ map: pegboardTexture(), roughness: 0.7, metalness: 0.2 }));
    const benchTop = std({ color: 0x6b4a2b, roughness: 0.6 });
    const steel = std({ color: 0x2b2f35, roughness: 0.5, metalness: 0.6 });
    add(new THREE.BoxGeometry(3.6, 0.06, 0.75), benchTop, -4.2, 0.93, -d / 2 + 0.45);
    add(new THREE.BoxGeometry(3.6, 0.86, 0.7), steel, -4.2, 0.45, -d / 2 + 0.42);
    for (let k = 0; k < 6; k++) add(new THREE.BoxGeometry(0.5, 0.02, 0.02), std({ color: 0x9aa1aa, metalness: 1, roughness: 0.3 }), -5.65 + k * 0.58, 0.72, -d / 2 + 0.78);
    // red rolling tool chest with drawers
    const red = new THREE.MeshPhysicalMaterial({ color: 0xb3121f, roughness: 0.28, metalness: 0.4, clearcoat: 0.8 });
    const chrome = std({ color: 0xdfe2e6, roughness: 0.12, metalness: 1 });
    add(rbox(1.1, 1.05, 0.55, 0.02), red, -1.6, 0.62, -d / 2 + 0.4);
    add(rbox(1.1, 0.45, 0.5, 0.02), red, -1.6, 1.38, -d / 2 + 0.38);
    for (let k = 0; k < 6; k++) add(new THREE.BoxGeometry(0.9, 0.018, 0.02), chrome, -1.6, 0.25 + k * 0.17, -d / 2 + 0.68);
    for (const x of [-2.05, -1.15]) for (const z of [-d / 2 + 0.2, -d / 2 + 0.6]) add(cylX(0.05, 0.05, 0.04, 12), steel, x, 0.05, z);
    // two-post lift (right side, -x) with arms
    const liftMat = std({ color: 0x1f5fd6, roughness: 0.45, metalness: 0.5 });
    for (const z of [-0.9, 2.0]) {
      add(new THREE.BoxGeometry(0.32, 3.6, 0.32), liftMat, -5.6, 1.8, z);
      add(new THREE.BoxGeometry(0.5, 0.06, 0.5), steel, -5.6, 0.03, z);
      add(new THREE.BoxGeometry(1.25, 0.08, 0.12), steel, -5.05, 0.18, z + (z < 0 ? 0.25 : -0.25), 0, 0.35 * (z < 0 ? 1 : -1), 0);
      add(cylX(0.08, 0.08, 0.05, 14), std({ color: 0x111111, roughness: 0.9 }), -4.45, 0.24, z + (z < 0 ? 0.45 : -0.45));
    }
    add(new THREE.BoxGeometry(0.2, 0.2, 3.2), liftMat, -5.6, 3.55, 0.55);
    // tyre stacks + rack (right side, front)
    const tyre = std({ color: 0x111214, roughness: 0.88 });
    const tg = new THREE.TorusGeometry(0.32, 0.12, 10, 24); tg.rotateX(Math.PI / 2); tg.scale(1, 1.25, 1);
    for (const [x, z, n] of [[-6.3, 4.2, 4], [-5.55, 4.6, 3], [-6.2, 3.3, 2]]) for (let k = 0; k < n; k++) add(tg, tyre, x, 0.15 + k * 0.3, z);
    const rack = std({ color: 0x30353b, roughness: 0.5, metalness: 0.6 });
    add(new THREE.BoxGeometry(0.06, 2.6, 0.06), rack, -7.2, 1.3, -2.6); add(new THREE.BoxGeometry(0.06, 2.6, 0.06), rack, -7.2, 1.3, -4.4);
    for (const y of [0.6, 1.4, 2.2]) {
      add(new THREE.BoxGeometry(0.6, 0.04, 1.9), rack, -7.0, y, -3.5);
      for (let k = 0; k < 3; k++) { const tt = new THREE.TorusGeometry(0.3, 0.11, 8, 20); add(tt, tyre, -7.0, y + 0.33, -4.05 + k * 0.55, 0, Math.PI / 2, 0); }
    }
    // shelving with boxes + oil cans (left side, +x)
    const shelf = std({ color: 0x2f343a, roughness: 0.55, metalness: 0.6 });
    for (const z of [1.0, 3.8]) add(new THREE.BoxGeometry(0.06, 2.4, 0.06), shelf, 7.1, 1.2, z);
    for (const y of [0.4, 1.1, 1.8, 2.35]) {
      add(new THREE.BoxGeometry(0.55, 0.04, 2.9), shelf, 7.15, y, 2.4);
      for (let k = 0; k < 5; k++) {
        const t = rnd();
        if (t < 0.5) add(rbox(0.38, 0.28, 0.42, 0.01), std({ color: t < 0.25 ? 0x8a6a3e : 0x1f2a3a, roughness: 0.85 }), 7.15, y + 0.16, 1.2 + k * 0.58);
        else for (let j = 0; j < 3; j++) add(new THREE.CylinderGeometry(0.06, 0.06, 0.24, 12), std({ color: [0xd8202a, 0x1f5fd6, 0xf5c400][j], roughness: 0.4, metalness: 0.3 }), 7.15, y + 0.14, 1.05 + k * 0.58 + j * 0.14);
      }
    }
    // compressor + hose reel, floor jack, cones, extinguisher
    add(new THREE.CylinderGeometry(0.28, 0.28, 0.8, 16), red, 6.2, 0.45, -4.9, 0, 0, Math.PI / 2);
    add(rbox(0.3, 0.25, 0.3, 0.02), steel, 6.2, 0.98, -4.9);
    add(rbox(0.32, 0.12, 0.9, 0.03), red, -3.2, 0.12, 4.4);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 8), steel, -3.2, 0.5, 4.95, 0.9);
    const cone = std({ color: 0xff6a00, roughness: 0.6 });
    for (const [x, z] of [[4.6, 4.9], [5.2, 5.0]]) { add(new THREE.ConeGeometry(0.16, 0.5, 14), cone, x, 0.27, z); add(new THREE.BoxGeometry(0.36, 0.03, 0.36), std({ color: 0x111111 }), x, 0.015, z); }
    add(new THREE.CylinderGeometry(0.09, 0.09, 0.5, 12), std({ color: 0xc8101a, roughness: 0.35 }), 7.35, 0.75, -1.0);
    // posters (car silhouettes) on the right wall
    const poster = canvasTex(256, 360, (c, W, H) => {
      const gr = c.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#0b1d4a'); gr.addColorStop(1, '#2f7bff'); c.fillStyle = gr; c.fillRect(0, 0, W, H);
      c.fillStyle = '#eaf2ff'; c.beginPath(); c.moveTo(30, 250); c.quadraticCurveTo(70, 200, 130, 196); c.quadraticCurveTo(200, 196, 226, 236); c.lineTo(226, 256); c.lineTo(30, 262); c.fill();
      c.fillStyle = '#0b1d4a'; for (const x of [70, 190]) { c.beginPath(); c.arc(x, 260, 20, 0, 7); c.fill(); }
      c.font = '900 34px Vazirmatn, sans-serif'; c.textAlign = 'center'; c.fillStyle = '#fff'; c.fillText('DRIFT', W / 2, 60); c.font = '700 26px Vazirmatn, sans-serif'; c.fillText('دریفت', W / 2, 100);
    });
    add(new THREE.PlaneGeometry(1.0, 1.4).rotateY(Math.PI / 2).translate(-w / 2 + 0.02, 2.4, -3.2), std({ map: poster, roughness: 0.5 }));
    this.roomBaked = bake(g);
    this.world.add(g);
    // hex LED ceiling grid (emissive tubes) + light bars over the bench
    const led = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.2, 3.4) });
    const lg = new THREE.Group(), ladd = adder(lg);
    const R = 0.62, tube = new THREE.BoxGeometry(R, 0.03, 0.045);
    const seen = new Set();
    for (let i = -4; i <= 4; i++) for (let j = -3; j <= 3; j++) {
      const cx = i * R * 1.5, cz = j * R * Math.sqrt(3) + (i & 1) * R * Math.sqrt(3) / 2;
      if (Math.abs(cx) > 4.4 || Math.abs(cz) > 3.8) continue;
      for (let k = 0; k < 6; k++) {
        const a = k * Math.PI / 3 + Math.PI / 6;
        const mx = cx + Math.cos(a) * R * Math.sqrt(3) / 2, mz = cz + Math.sin(a) * R * Math.sqrt(3) / 2;
        const key = Math.round(mx * 50) + ':' + Math.round(mz * 50);
        if (seen.has(key)) continue; seen.add(key);
        ladd(tube, led, mx, h - 0.04, mz, 0, -a + Math.PI / 2, 0);
      }
    }
    for (const x of [-5.4, -3.0]) ladd(new THREE.BoxGeometry(1.2, 0.03, 0.08), led, x, 2.45, -d / 2 + 0.35);
    bake(lg);
    this.world.add(lg);
    lg.traverse((o) => o.layers.enable(2)); // reflected in the floor
  }

  buildLights() {
    this.hemi = new THREE.HemisphereLight(0xdfe6ff, 0x2a2622, 0.35);
    this.scene.add(this.hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(1.5, 8, 2); key.target.position.set(0, 0, 0);
    key.shadow.mapSize.set(1024, 1024);
    const sc = key.shadow.camera; sc.left = -4; sc.right = 4; sc.top = 4; sc.bottom = -4; sc.near = 1; sc.far = 14;
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 3;
    this.key = key;
    const fill1 = new THREE.PointLight(0xbfd4ff, 18, 14, 1.6); fill1.position.set(-4, 3.2, 3);
    const fill2 = new THREE.PointLight(0xffe7cc, 14, 14, 1.6); fill2.position.set(4.5, 3.2, -2.5);
    this.lights = [key, fill1, fill2];
    for (const l of this.lights) { this.world.add(l); l.layers.enable(2); }
    this.hemi.layers.enable(2);
    this.world.add(key.target);
  }

  buildTurntable() {
    const std = (o) => new THREE.MeshStandardMaterial(o);
    // polished black top that mirrors like the epoxy (same reflection lookup)
    const discMat = std({ color: 0x1a1c20, roughness: 0.3, metalness: 0.6 });
    discMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.floorU);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tMirror; uniform vec2 uResInv; uniform float uMirror;')
        .replace('#include <opaque_fragment>', `
          if (uMirror > 0.5 && normal.y > -2.0) {
            vec2 suv = gl_FragCoord.xy * uResInv;
            vec3 rc = texture2D(tMirror, suv).rgb * 0.5 + texture2D(tMirror, suv + vec2(0.003, 0.0)).rgb * 0.25 + texture2D(tMirror, suv - vec2(0.003, 0.0)).rgb * 0.25;
            float nv = clamp(dot(normalize(vViewPosition), vec3(0.0, 0.0, 1.0)), 0.0, 1.0);
            float fr = 0.28 + 0.6 * pow(1.0 - nv, 4.0);
            outgoingLight = outgoingLight * (1.0 - fr * 0.4) + rc * fr * 0.8;
          }
          #include <opaque_fragment>`);
    };
    discMat.customProgramCacheKey = () => 'garage-disc';
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.75, 0.06, 72), discMat);
    disc.position.y = 0.03; disc.receiveShadow = true;
    this.turn.add(disc);
    // radial brushed rings
    const rings = new THREE.Group(), ra = adder(rings);
    const rm = std({ color: 0x3b3f46, roughness: 0.25, metalness: 0.95 });
    for (const r of [1.0, 1.8, 2.45]) ra(new THREE.TorusGeometry(r, 0.012, 4, 96).rotateX(Math.PI / 2), rm, 0, 0.062, 0);
    bake(rings); this.turn.add(rings);
    const ringLed = new THREE.Mesh(new THREE.TorusGeometry(2.73, 0.018, 6, 128).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.4, 4.0) }));
    ringLed.position.y = 0.05;
    this.stage.add(ringLed);
    ringLed.layers.enable(2);
    this.topY = 0.062;
  }

  // ------------------------------------------------------------ car
  setCar(model) {
    if (this.car && this.car.root.parent === this.turn) this.turn.remove(this.car.root);
    this.car = model;
    if (!model) return;
    this.turn.add(model.root);
    // the floor mirror draws only layer 2: the car, the turntable ring and the ceiling LEDs (cheap)
    model.root.traverse((o) => o.layers.enable(2));
    this.poseCar();
  }
  poseCar() {
    const m = this.car; if (!m) return;
    const p = m.p, L = m.layout;
    m.root.position.set(0, this.topY - p.size.ground - (p.rideDrop || 0) * 0, 0);
    m.root.quaternion.identity();
    m.root.scale.set(1, 1, 1);
    // wheels at static ride height, straight
    for (let i = 0; i < 4; i++) {
      const w = m.wheels[i];
      w.position.y = i < 2 ? L.yF : L.yR;
      w.rotation.y = i % 2 === 0 ? 0 : Math.PI;
      if (w.userData.spin) w.userData.spin.rotation.x = 0;
    }
    m.wheelBatch.update();
    if (m.blob) { m.blob.position.y = (L.yF + L.yR) / 2 - p.wheelRadius + 0.02; m.blob.material.opacity = 0.62; }
    // lamps: DRL + low beams glow in the garage
    const M = m.mats;
    M.head.emissiveIntensity = 3; M.drl.emissiveIntensity = 3.5; M.tail.emissiveIntensity = 2.2;
    M.indL.emissiveIntensity = 0; M.indR.emissiveIntensity = 0; M.reverse.emissiveIntensity = 0;
    for (const b of m.beamMeshes) b.visible = false;
    m.root.updateMatrixWorld(true);
    // base framing distance from the car size
    const sz = p.size;
    this.cam.base = Math.max(5.6, Math.max(sz.len * 1.22, sz.height * 2.6));
    this.key.castShadow = !!this.q.shadows;
  }
  // car-switch animation: turntable swings the new car in from one side
  swing(dir) { this.spin = -dir * 1.1; }

  // ------------------------------------------------------------ camera
  // focus presets (car space; yaw 0 = in front of the car)
  focus(name, model = this.car) {
    const c = this.cam, g = c.g, B = c.base;
    if (!model) return;
    const L = model.layout, sz = model.p.size, gy = this.topY - sz.ground; // body origin height above floor
    // wide, short screens (phones in landscape) see less vertically: back off a little
    const asp = clamp((innerWidth / Math.max(1, innerHeight) - 1.6) / 0.8, 0, 1);
    const set = (yaw, pitch, dist, x, y, z) => { g.yaw = yaw; g.pitch = pitch; g.dist = dist * (name === 'home' ? 1 : 1 + 0.22 * asp); g.tgt.set(x, y, z); };
    const mid = Math.max(0.5, sz.height * 0.42);
    const front = model.id !== 'supercar';
    switch (name) {
      case 'wheel': set(1.15, 0.08, 2.35, L.x * 0.9, gy + L.yF, L.zf); break;
      case 'brake': set(1.3, 0.04, 1.7, L.x, gy + L.yF + 0.03, L.zf); break;
      case 'low': set(1.45, 0.0, B * 0.75, 0, mid * 0.75, 0); break;
      case 'side': set(Math.PI / 2, 0.06, B * 0.95, 0, mid, 0); break;
      case 'engine': if (front) set(0.6, 0.55, 4.2, 0, gy + 0.1, L.zf); else set(Math.PI - 0.55, 0.6, 4.3, 0, gy + 0.12, -1.35); break;
      // exhaust view: from the right-rear (the lift stands on the left), low enough to see the tips under the bumper; truck: the stacks behind the cab
      case 'rear': if (model.id === 'truck') set(Math.PI - 0.7, 0.14, 6.6, 0, gy + 1.25, 0.2); else set(Math.PI - 0.36, 0.14, 3.0, 0, gy + 0.12, -sz.len / 2); break;
      case 'rear3q': set(Math.PI - 0.75, 0.2, B * 0.95, 0, mid, -0.2); break;
      case 'top': set(0.6, 0.72, B * 0.95, 0, mid, 0); break;
      case 'glass': set(0.95, 0.16, B * 0.8, 0, mid + 0.25, 0); break;
      case 'home': set(0.75, 0.13, B, 0, mid, 0); break;
      default: set(0.72, 0.12, B * 0.92, 0, mid, 0); // side3q
    }
  }
  snap() { const c = this.cam; c.yaw = c.g.yaw; c.pitch = c.g.pitch; c.dist = c.g.dist; c.tgt.copy(c.g.tgt); }
  orbit(dx, dy) { const g = this.cam.g; g.yaw -= dx * 0.008; g.pitch = clamp(g.pitch + dy * 0.005, -0.05, 1.2); }
  zoom(k) { const g = this.cam.g; g.dist = clamp(g.dist * k, 1.1, this.cam.base * 1.6); }

  // ------------------------------------------------------------ frame
  // returns true while anything still moves (keeps the loop awake)
  update(dt) {
    const c = this.cam, g = c.g;
    const k = 1 - Math.exp(-dt * 5.5);
    let dy = g.yaw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    c.yaw += dy * k; c.pitch += (g.pitch - c.pitch) * k; c.dist += (g.dist - c.dist) * k; c.tgt.lerp(g.tgt, k);
    const busyCam = Math.abs(dy) > 1e-4 || Math.abs(g.pitch - c.pitch) > 1e-4 || Math.abs(g.dist - c.dist) > 1e-3 || c.tgt.distanceToSquared(g.tgt) > 1e-7;
    if (!busyCam) { c.yaw = g.yaw; c.pitch = g.pitch; c.dist = g.dist; c.tgt.copy(g.tgt); }
    // car swing-in
    let busySpin = false;
    if (Math.abs(this.spin) > 1e-4) { this.spin *= Math.exp(-dt * 4.2); if (Math.abs(this.spin) < 0.002) this.spin = 0; busySpin = true; }
    this.turn.rotation.y = this.spin;
    const busyBay = this.car ? this.car.updateGarage(dt) : false;
    this.shift += (this.shiftT - this.shift) * k;
    this.shiftYc += (this.shiftY - this.shiftYc) * k;
    const busyShift = Math.abs(this.shiftT - this.shift) > 0.001 || Math.abs(this.shiftY - this.shiftYc) > 0.001;
    if (!busyShift) { this.shift = this.shiftT; this.shiftYc = this.shiftY; }
    // camera placement: orbit around the target (car space = world here), never under the floor
    const cp = Math.cos(c.pitch), cam = this.camera;
    // portrait phones: a wider lens and a step back so the whole car fits the narrow screen
    const W = innerWidth, H = innerHeight, por = clamp((1.3 - W / Math.max(1, H)) / 0.84, 0, 1);
    const dist = c.dist * (1 + 0.6 * por);
    cam.position.set(c.tgt.x + Math.sin(c.yaw) * cp * dist, Math.max(0.12, c.tgt.y + Math.sin(c.pitch) * dist), c.tgt.z + Math.cos(c.yaw) * cp * dist);
    // stay inside the room
    cam.position.x = clamp(cam.position.x, -ROOM.w / 2 + 0.4, ROOM.w / 2 - 0.4);
    cam.position.z = clamp(cam.position.z, -ROOM.d / 2 + 0.4, ROOM.d / 2 - 0.4);
    cam.position.y = Math.min(cam.position.y, ROOM.h - 0.3);
    // a wall stopped the step back (big truck, upright phone): widen the lens instead
    const got = cam.position.distanceTo(c.tgt), want = Math.max(got, dist);
    let fov = 42 + 18 * por;
    if (want > got * 1.02) fov = Math.min(80, 2 * Math.atan(Math.tan(fov * Math.PI / 360) * want / got) * 180 / Math.PI);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.lookAt(c.tgt);
    if (cam.aspect !== W / H) { cam.aspect = W / H; cam.updateProjectionMatrix(); }
    if (Math.abs(this.shift) > 0.002 || Math.abs(this.shiftYc) > 0.002) cam.setViewOffset(W, H, this.shift * W, this.shiftYc * H, W, H); else if (cam.view && cam.view.enabled) cam.clearViewOffset();
    return busyCam || busySpin || busyBay || busyShift;
  }

  // planar mirror of the room in the epoxy floor (half resolution, no shadow pass), then the frame
  render(post, exposure = 1) {
    const r = this.r, cam = this.camera;
    const size = r.getDrawingBufferSize(this.mirror.s);
    const k = this.q.mirrorScale ?? 0.5;
    const w = Math.max(64, Math.floor(size.x * k)), h = Math.max(64, Math.floor(size.y * k));
    const M = this.mirror;
    if (!M.rt || M.rt.width !== w || M.rt.height !== h) { if (M.rt) M.rt.dispose(); M.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType }); }
    const shAuto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    this.world.scale.y = -1; this.world.updateMatrixWorld(true);
    this.floor.visible = false;
    this.floorU.tMirror.value = null; this.floorU.uMirror.value = 0;
    const prev = r.getRenderTarget(), mask = cam.layers.mask;
    cam.layers.set(2);
    r.setRenderTarget(M.rt); r.clear(); r.render(this.scene, cam);
    cam.layers.mask = mask;
    r.setRenderTarget(prev);
    this.floor.visible = true;
    this.world.scale.y = 1; this.world.updateMatrixWorld(true);
    r.shadowMap.autoUpdate = shAuto;
    this.floorU.tMirror.value = M.rt.texture; this.floorU.uMirror.value = 1;
    this.floorU.uResInv.value.set(1 / size.x, 1 / size.y);
    post.render(this.scene, cam, { exposure, bloom: 0.12, vignette: 0.42, speedBlur: 0, speedLines: 0, rays: 0 });
  }

  setQuality(q) { this.q = q; this.key.castShadow = !!q.shadows; }
  dispose() {
    if (this.mirror.rt) this.mirror.rt.dispose();
    this.envRT.dispose();
    this.scene.traverse((o) => { if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose(); });
  }
}
