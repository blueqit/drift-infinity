// Interior: dashboard, analog gauges (canvas faces + 3D needles), shift
// lights, gear/odometer LCDs, steering wheel, pillars, rear-view mirror.
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial } from './shaders.js';
import { clamp, lerp } from '../util.js';

export const EYE = new THREE.Vector3(0.36, 0.5, -0.47);
const SWEEP0 = (225 * Math.PI) / 180, SWEEP = (270 * Math.PI) / 180;

function toFaDigits(s) { return String(s).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]); }

function drawDial(ctx, size, opts) {
  const { max, step, minor, red, label, unit, fa, font } = opts;
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  // bezel + face
  const g = ctx.createRadialGradient(c, c * 0.8, size * 0.05, c, c, c);
  g.addColorStop(0, '#1b1f26'); g.addColorStop(1, '#07080a');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, c - 2, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = size * 0.018; ctx.strokeStyle = '#8a8f98';
  ctx.beginPath(); ctx.arc(c, c, c - size * 0.012, 0, Math.PI * 2); ctx.stroke();
  const ang = (v) => SWEEP0 - (v / max) * SWEEP; // math angle (ccw from +x)
  const pt = (a, r) => [c + Math.cos(a) * r, c - Math.sin(a) * r];
  // redline arc
  if (red !== undefined) {
    ctx.strokeStyle = '#e11d2a'; ctx.lineWidth = size * 0.045;
    ctx.beginPath(); ctx.arc(c, c, c * 0.82, -ang(red), -ang(max), false); ctx.stroke();
  }
  // ticks
  for (let v = 0; v <= max + 1e-6; v += minor) {
    const major = Math.abs(v / step - Math.round(v / step)) < 1e-6;
    const a = ang(v);
    const [x0, y0] = pt(a, c * (major ? 0.74 : 0.8));
    const [x1, y1] = pt(a, c * 0.9);
    ctx.strokeStyle = red !== undefined && v >= red ? '#ff4d57' : '#e9edf2';
    ctx.lineWidth = size * (major ? 0.016 : 0.007);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    if (major) {
      const [tx, ty] = pt(a, c * 0.6);
      const txt = opts.div ? String(Math.round(v / opts.div)) : String(Math.round(v));
      ctx.fillStyle = red !== undefined && v >= red ? '#ff4d57' : '#f2f5f8';
      ctx.font = `600 ${Math.round(size * 0.085)}px ${font}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(fa ? toFaDigits(txt) : txt, tx, ty);
    }
  }
  ctx.fillStyle = '#9aa3ad';
  ctx.font = `500 ${Math.round(size * 0.05)}px ${font}`;
  ctx.textAlign = 'center';
  ctx.fillText(label, c, c * 0.62);
  if (unit) { ctx.font = `500 ${Math.round(size * 0.045)}px ${font}`; ctx.fillText(unit, c, c * 1.42); }
}

function drawSmall(ctx, size, lo, hi, icon, font) {
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#08090b'; ctx.beginPath(); ctx.arc(c, c, c - 2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#7d838c'; ctx.lineWidth = size * 0.03; ctx.beginPath(); ctx.arc(c, c, c - size * 0.03, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i <= 4; i++) {
    const a = (Math.PI * (150 - i * 30)) / 180;
    ctx.strokeStyle = i === 4 && icon === 'T' ? '#ff4d57' : i === 0 && icon === 'F' ? '#ff4d57' : '#e9edf2';
    ctx.lineWidth = size * 0.035;
    ctx.beginPath(); ctx.moveTo(c + Math.cos(a) * c * 0.62, c - Math.sin(a) * c * 0.62); ctx.lineTo(c + Math.cos(a) * c * 0.82, c - Math.sin(a) * c * 0.82); ctx.stroke();
  }
  ctx.fillStyle = '#cfd5dc'; ctx.font = `600 ${Math.round(size * 0.16)}px ${font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(lo, c - c * 0.55, c + c * 0.35); ctx.fillText(hi, c + c * 0.55, c + c * 0.35);
  ctx.fillText(icon === 'F' ? '⛽' : '🌡', c, c + c * 0.45);
}

function needle(len, width, color) {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, -len * 0.18); shape.lineTo(width / 2, -len * 0.18); shape.lineTo(width * 0.18, len); shape.lineTo(-width * 0.18, len); shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
  m.position.z = 0.002;
  g.add(m);
  const cap = new THREE.Mesh(new THREE.CircleGeometry(width * 1.2, 16), new THREE.MeshBasicMaterial({ color: 0x15171a }));
  cap.position.z = 0.004;
  g.add(cap);
  return g;
}

export class Cockpit {
  constructor(renderer) {
    this.renderer = renderer;
    this.root = new THREE.Group();
    this.font = 'Vazirmatn, system-ui, sans-serif';
    const dash = patchMaterial(new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.82, metalness: 0.05 }), {}, 'dash');
    const leather = patchMaterial(new THREE.MeshStandardMaterial({ color: 0x24201d, roughness: 0.7 }), {}, 'leather');
    const alcantara = patchMaterial(new THREE.MeshStandardMaterial({ color: 0x2a2b2f, roughness: 0.95 }), {}, 'alc');
    const carbon = patchMaterial(new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.3, metalness: 0.5 }), {
      vertexPars: 'varying vec2 vUv2;', vertexMain: 'vUv2 = position.xz * 60.0 + position.y * 60.0;', fragPars: 'varying vec2 vUv2;',
      colorFrag: 'float cw = step(0.5, fract(vUv2.x + step(0.5, fract(vUv2.y)) * 0.5)); diffuseColor.rgb *= 0.7 + 0.6 * cw;',
    }, 'carbon');
    const metal = patchMaterial(new THREE.MeshStandardMaterial({ color: 0x8c9096, roughness: 0.3, metalness: 0.9 }), {}, 'imetal');
    this.mats = { dash, leather, alcantara, carbon, metal };
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = this.root) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m;
    };

    // dashboard: lofted slab under the windshield
    {
      const shape = new THREE.Shape();
      shape.moveTo(0.62, -0.02); shape.lineTo(0.62, 0.2); shape.quadraticCurveTo(0.4, 0.25, 0.22, 0.21); shape.lineTo(0.1, 0.16); shape.lineTo(0.05, 0.1); shape.lineTo(0.0, -0.02); shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.5, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3, curveSegments: 10 });
      geo.translate(0, 0, -0.75);
      geo.rotateY(-Math.PI / 2); // extrude along X; profile in (z,y)
      const m = new THREE.Mesh(geo, dash);
      m.position.set(0, 0.0, 0.0);
      this.root.add(m);
    }
    // carbon trim strip
    add(new THREE.BoxGeometry(1.4, 0.05, 0.01), carbon, 0, 0.12, 0.055);
    // binnacle hood over the gauges: a shallow curved visor (no open edges facing the driver)
    {
      const shape = new THREE.Shape();
      shape.moveTo(-0.23, 0); shape.quadraticCurveTo(0, 0.07, 0.23, 0); shape.lineTo(0.23, -0.014); shape.quadraticCurveTo(0, 0.055, -0.23, -0.014); shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.13, bevelEnabled: false, curveSegments: 16 });
      add(g, alcantara, 0.36, 0.36, 0.07, -0.12, 0, 0);
    }
    // gauge panel back
    add(new THREE.BoxGeometry(0.44, 0.2, 0.02), dash, 0.36, 0.27, 0.2, -0.3, 0, 0);

    // gauges
    this.gaugeGroup = new THREE.Group();
    this.gaugeGroup.position.set(0.36, 0.282, 0.185);
    this.gaugeGroup.rotation.set(-0.3, Math.PI, 0); // face the driver (-Z)
    this.root.add(this.gaugeGroup);
    const mkCanvas = (s) => { const cv = document.createElement('canvas'); cv.width = cv.height = s; return cv; };
    this.tachCanvas = mkCanvas(512); this.speedCanvas = mkCanvas(512);
    this.tachTex = new THREE.CanvasTexture(this.tachCanvas); this.speedTex = new THREE.CanvasTexture(this.speedCanvas);
    for (const t of [this.tachTex, this.speedTex]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
    this.faceMats = [];
    const face = (tex, x, r) => {
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
      this.faceMats.push(mat);
      const m = new THREE.Mesh(new THREE.CircleGeometry(r, 48), mat);
      m.position.set(x, 0, 0);
      this.gaugeGroup.add(m);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.004, 8, 48), metal);
      ring.position.set(x, 0, 0.002);
      this.gaugeGroup.add(ring);
      return m;
    };
    // note: group is rotated PI about Y, so +x here is driver's right... place tach on the driver's left
    face(this.tachTex, -0.085, 0.066);
    face(this.speedTex, 0.085, 0.066);
    this.tachNeedle = needle(0.056, 0.007, 0xff5a1f); this.tachNeedle.position.set(-0.085, 0, 0.003); this.gaugeGroup.add(this.tachNeedle);
    this.speedNeedle = needle(0.056, 0.007, 0xff5a1f); this.speedNeedle.position.set(0.085, 0, 0.003); this.gaugeGroup.add(this.speedNeedle);
    // small gauges
    this.fuelCanvas = mkCanvas(128); this.tempCanvas = mkCanvas(128);
    this.fuelTex = new THREE.CanvasTexture(this.fuelCanvas); this.tempTex = new THREE.CanvasTexture(this.tempCanvas);
    const small = (tex, x) => {
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
      this.faceMats.push(mat);
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.022, 32), mat); m.position.set(x, -0.052, 0.001); this.gaugeGroup.add(m);
      const n = needle(0.017, 0.004, 0xff5a1f); n.position.set(x, -0.052, 0.003); this.gaugeGroup.add(n); return n;
    };
    this.fuelNeedle = small(this.fuelTex, 0.022);
    this.tempNeedle = small(this.tempTex, -0.022);
    // gear LCD + odometer LCD
    this.gearCanvas = document.createElement('canvas'); this.gearCanvas.width = 128; this.gearCanvas.height = 128;
    this.gearTex = new THREE.CanvasTexture(this.gearCanvas); this.gearTex.colorSpace = THREE.SRGBColorSpace;
    const gm = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.04), new THREE.MeshBasicMaterial({ map: this.gearTex, toneMapped: false }));
    gm.position.set(0, 0.012, 0.001); this.gaugeGroup.add(gm);
    this.odoCanvas = document.createElement('canvas'); this.odoCanvas.width = 256; this.odoCanvas.height = 64;
    this.odoTex = new THREE.CanvasTexture(this.odoCanvas); this.odoTex.colorSpace = THREE.SRGBColorSpace;
    const om = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.0125), new THREE.MeshBasicMaterial({ map: this.odoTex, toneMapped: false }));
    om.position.set(0.085, -0.03, 0.0025); this.gaugeGroup.add(om);
    // shift lights
    this.shiftLeds = [];
    const ledCols = [0x22ff55, 0x22ff55, 0x22ff55, 0xffcc00, 0xffcc00, 0xff2222, 0xff2222];
    ledCols.forEach((c, i) => {
      const mat = new THREE.MeshBasicMaterial({ color: 0x111111, toneMapped: false });
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.0045, 12), mat);
      m.position.set((i - 3) * 0.013, 0.07, 0.002);
      this.gaugeGroup.add(m);
      this.shiftLeds.push({ mat, on: new THREE.Color(c).multiplyScalar(2.5), off: new THREE.Color(0x151515) });
    });

    // steering wheel
    this.wheel = new THREE.Group();
    this.wheel.position.set(0.36, 0.19, -0.1);
    this.wheel.rotation.set(-0.42, 0, 0);
    this.wheel.scale.setScalar(0.92);
    this.root.add(this.wheel);
    this.wheelSpin = new THREE.Group();
    this.wheel.add(this.wheelSpin);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.017, 12, 48), alcantara);
    this.wheelSpin.add(rim);
    const mark = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.0175, 12, 6, 0.12), new THREE.MeshStandardMaterial({ color: 0xffcc00, roughness: 0.6 }));
    mark.rotation.z = Math.PI / 2 - 0.06; this.wheelSpin.add(mark);
    for (const a of [0, Math.PI, -Math.PI / 2]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.03, 0.012), carbon);
      sp.position.set(Math.cos(a) * 0.09, Math.sin(a) * 0.09, -0.01); sp.rotation.z = a;
      this.wheelSpin.add(sp);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.04, 24), leather);
    hub.rotation.x = Math.PI / 2; hub.position.z = -0.02; this.wheelSpin.add(hub);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.12, 12), dash);
    col.rotation.x = Math.PI / 2; col.position.set(0, 0, 0.07); this.wheel.add(col);
    // paddles
    for (const s of [1, -1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.07, 0.006), carbon);
      p.position.set(s * 0.15, 0.03, 0.035); this.wheel.add(p);
    }

    // A-pillars, header, roof liner
    for (const s of [1, -1]) {
      const a = new THREE.Vector3(s * 0.73, 0.24, 0.6), b = new THREE.Vector3(s * 0.6, 0.76, 0.02);
      const len = a.distanceTo(b);
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.07, len, 0.05), alcantara);
      pil.position.copy(a).add(b).multiplyScalar(0.5);
      pil.lookAt(b); pil.rotateX(Math.PI / 2);
      this.root.add(pil);
      // door panel + window sill
      add(new THREE.BoxGeometry(0.05, 0.36, 1.35), dash, s * 0.8, 0.06, -0.25);
      add(new THREE.BoxGeometry(0.11, 0.04, 1.35), leather, s * 0.76, 0.25, -0.25);
      // B/C pillar
      add(new THREE.BoxGeometry(0.06, 0.5, 0.12), alcantara, s * 0.72, 0.5, -1.0, 0.35, 0, s * -0.12);
    }
    add(new THREE.BoxGeometry(1.3, 0.06, 0.1), alcantara, 0, 0.75, 0.04);
    add(new THREE.BoxGeometry(1.3, 0.02, 1.1), alcantara, 0, 0.775, -0.5);
    // centre console + shifter
    add(new THREE.BoxGeometry(0.2, 0.32, 0.75), dash, 0.0, -0.1, -0.15);
    add(new THREE.BoxGeometry(0.22, 0.03, 0.7), carbon, 0.0, 0.065, -0.17);
    this.shifter = new THREE.Group(); this.shifter.position.set(0.04, 0.08, -0.12); this.root.add(this.shifter);
    add(new THREE.CylinderGeometry(0.008, 0.01, 0.14, 8), metal, 0, 0.07, 0, 0, 0, 0, this.shifter);
    add(new THREE.SphereGeometry(0.025, 16, 12), leather, 0, 0.15, 0, 0, 0, 0, this.shifter);
    // seats (passenger visible)
    for (const s of [1, -1]) {
      add(new THREE.BoxGeometry(0.5, 0.12, 0.5), leather, s * 0.37, -0.2, -0.5);
      add(new THREE.BoxGeometry(0.5, 0.65, 0.12), leather, s * 0.37, 0.15, -0.8, -0.18, 0, 0);
      add(new THREE.BoxGeometry(0.06, 0.55, 0.14), leather, s * 0.37 + 0.24, 0.1, -0.78, -0.18, 0, 0);
      add(new THREE.BoxGeometry(0.06, 0.55, 0.14), leather, s * 0.37 - 0.24, 0.1, -0.78, -0.18, 0, 0);
    }
    // hood vent + roll cage bar behind (motorsport touch)
    add(new THREE.CylinderGeometry(0.022, 0.022, 1.3, 10), metal, 0, 0.68, -1.05, 0, 0, Math.PI / 2);

    // rear-view mirror (render target)
    this.mirrorRT = null;
    this.mirrorCam = new THREE.PerspectiveCamera(22, 3.2, 0.3, 1500);
    const housing = add(new THREE.BoxGeometry(0.26, 0.08, 0.03), dash, 0.02, 0.69, 0.13, 0.12, 0.08, 0);
    this.mirrorMat = new THREE.MeshBasicMaterial({ color: 0x223344 });
    this.mirrorPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.066), this.mirrorMat);
    this.mirrorPlane.position.set(0.02, 0.69, 0.113);
    this.mirrorPlane.rotation.set(0.12, Math.PI + 0.08, 0);
    this.root.add(this.mirrorPlane);
    add(new THREE.CylinderGeometry(0.006, 0.006, 0.06), dash, 0.02, 0.74, 0.14);

    this.lastGear = null; this.lastOdo = -1; this.lang = 'en'; this.units = 'kmh';
    this.redraw('en', 'kmh');
  }

  redraw(lang, units) {
    this.lang = lang; this.units = units;
    const fa = lang === 'fa';
    const f = this.font;
    drawDial(this.tachCanvas.getContext('2d'), 512, { max: 9000, step: 1000, minor: 250, red: 7800, div: 1000, label: fa ? 'دور × ۱۰۰۰' : 'RPM ×1000', unit: '', fa, font: f });
    const mph = units === 'mph';
    drawDial(this.speedCanvas.getContext('2d'), 512, { max: mph ? 200 : 320, step: mph ? 20 : 40, minor: mph ? 5 : 10, label: mph ? 'MPH' : fa ? 'کیلومتر/ساعت' : 'km/h', unit: '', fa, font: f });
    drawSmall(this.fuelCanvas.getContext('2d'), 128, 'E', 'F', 'F', f);
    drawSmall(this.tempCanvas.getContext('2d'), 128, 'C', 'H', 'T', f);
    for (const t of [this.tachTex, this.speedTex, this.fuelTex, this.tempTex]) t.needsUpdate = true;
    this.lastGear = null; this.lastOdo = -1;
  }

  setMirror(enabled, quality) {
    if (enabled && !this.mirrorRT) {
      this.mirrorRT = new THREE.WebGLRenderTarget(quality > 1 ? 512 : 320, quality > 1 ? 160 : 100, { type: THREE.HalfFloatType });
      this.mirrorMat.map = this.mirrorRT.texture;
      this.mirrorMat.color.set(0xffffff);
      this.mirrorMat.needsUpdate = true;
      // mirror image: flip U
      const uv = this.mirrorPlane.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
      uv.needsUpdate = true;
    }
    if (!enabled && this.mirrorRT) {
      this.mirrorRT.dispose(); this.mirrorRT = null;
      this.mirrorMat.map = null; this.mirrorMat.color.set(0x223344); this.mirrorMat.needsUpdate = true;
      const uv = this.mirrorPlane.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
      uv.needsUpdate = true;
    }
  }

  renderMirror(renderer, scene, carRoot) {
    if (!this.mirrorRT) return;
    const cam = this.mirrorCam;
    // place at the mirror, looking backwards over the car
    const p = new THREE.Vector3(0.02, 0.62, 0.0).applyMatrix4(carRoot.matrixWorld);
    const t = new THREE.Vector3(0.0, 0.45, -20).applyMatrix4(carRoot.matrixWorld);
    cam.position.copy(p); cam.up.set(0, 1, 0).applyQuaternion(carRoot.quaternion); cam.lookAt(t);
    cam.updateMatrixWorld();
    const prevT = renderer.getRenderTarget();
    const vis = this.root.visible; this.root.visible = false;
    renderer.setRenderTarget(this.mirrorRT);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevT);
    this.root.visible = vis;
  }

  update(s, night) {
    const kmh = Math.abs(s.speed) * 3.6;
    const sp = this.units === 'mph' ? kmh * 0.621371 : kmh;
    const maxS = this.units === 'mph' ? 200 : 320;
    // smooth needles
    this._rpm = lerp(this._rpm ?? s.rpm, s.rpm, 0.35);
    this._sp = lerp(this._sp ?? sp, sp, 0.3);
    this.tachNeedle.rotation.z = SWEEP0 - (clamp(this._rpm, 0, 9000) / 9000) * SWEEP - Math.PI / 2;
    this.speedNeedle.rotation.z = SWEEP0 - (clamp(this._sp, 0, maxS) / maxS) * SWEEP - Math.PI / 2;
    this.fuelNeedle.rotation.z = (Math.PI * (150 - s.fuel * 120)) / 180 - Math.PI / 2;
    this.tempNeedle.rotation.z = (Math.PI * (150 - s.temp * 120)) / 180 - Math.PI / 2;
    // steering wheel (450 degrees lock-to-lock each way)
    this.wheelSpin.rotation.z = s.steer * 3.9;
    // shift lights
    const frac = clamp((s.rpm - 5600) / (7700 - 5600), 0, 1);
    const flash = s.rpm > 7750 && Math.floor(performance.now() / 70) % 2 === 0;
    this.shiftLeds.forEach((l, i) => {
      const on = flash || frac * 7 > i + 0.5;
      l.mat.color.copy(on ? (flash ? l.on.clone().setRGB(0.2, 0.5, 3) : l.on) : l.off);
    });
    // gear LCD
    const g = s.gear === 0 ? 'N' : s.gear < 0 ? 'R' : String(s.gear);
    if (g !== this.lastGear) {
      this.lastGear = g;
      const ctx = this.gearCanvas.getContext('2d');
      ctx.fillStyle = '#05080a'; ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = '#ffb31a'; ctx.font = `700 104px ${this.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(this.lang === 'fa' && g !== 'N' && g !== 'R' ? toFaDigits(g) : g, 64, 70);
      this.gearTex.needsUpdate = true;
    }
    const odoKm = Math.floor(s.odo / 100) / 10;
    if (odoKm !== this.lastOdo) {
      this.lastOdo = odoKm;
      const ctx = this.odoCanvas.getContext('2d');
      ctx.fillStyle = '#0a1410'; ctx.fillRect(0, 0, 256, 64);
      ctx.fillStyle = '#7dffb0'; ctx.font = `600 34px ${this.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const units = this.units === 'mph' ? 'mi' : 'km';
      const v = this.units === 'mph' ? odoKm * 0.621371 : odoKm;
      const txt = (s.tripKm !== undefined ? 'TRIP ' : '') + v.toFixed(1) + ' ' + units;
      ctx.fillText(this.lang === 'fa' ? toFaDigits(txt.replace('TRIP', 'سفر')) : txt, 128, 34);
      this.odoTex.needsUpdate = true;
    }
    // backlight intensity
    const b = 0.75 + 0.25 * (1 - night);
    for (const m of this.faceMats) m.color.setScalar(b);
    this.shifter.rotation.x = s.gear > 0 ? (s.gear % 2 ? 0.2 : -0.2) : 0;
    this.shifter.rotation.z = s.gear > 0 ? (s.gear <= 2 ? 0.15 : s.gear <= 4 ? 0 : -0.15) : 0.25;
  }
}
