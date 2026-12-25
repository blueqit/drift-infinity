// Interior: sculpted dashboard, A-pillars, door cards, seats, detailed
// rotating steering wheel with paddles + stalks, a full instrument cluster
// (high-DPI analog tach / speedo with damped needles, digital centre display
// with gear, speed, odometer/trip, fuel, coolant/oil temp, boost, clock,
// outside temperature and warning lights), rear-view mirror, windscreen rain
// with animated wipers.
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial, NOISE_GLSL } from './shaders.js';
import { roofY } from './carModel.js';
import { clamp, lerp } from '../util.js';

export const EYE = new THREE.Vector3(0.36, 0.5, -0.47);
const SWEEP0 = (225 * Math.PI) / 180, SWEEP = (270 * Math.PI) / 180;
const fa = (s) => String(s).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const WIPE_BINS = 24;
const WIPER = [{ px: 0.5, L: 0.56 }, { px: -0.03, L: 0.54 }];
const TH0 = 0.07, TH1 = 1.78;

// ---------------------------------------------------------------- dials
function drawDial(ctx, size, o) {
  const { max, step, minor, red, label, font, isFa } = o;
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  const g = ctx.createRadialGradient(c, c * 0.75, size * 0.05, c, c, c);
  g.addColorStop(0, '#141922'); g.addColorStop(0.85, '#06070a'); g.addColorStop(1, '#0c0e12');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, c - 2, 0, Math.PI * 2); ctx.fill();
  // chrome bezel
  const bz = ctx.createLinearGradient(0, 0, 0, size);
  bz.addColorStop(0, '#d9dde3'); bz.addColorStop(0.5, '#5d636b'); bz.addColorStop(1, '#b7bcc4');
  ctx.lineWidth = size * 0.022; ctx.strokeStyle = bz;
  ctx.beginPath(); ctx.arc(c, c, c - size * 0.014, 0, Math.PI * 2); ctx.stroke();
  const ang = (v) => SWEEP0 - (v / max) * SWEEP;
  const pt = (a, r) => [c + Math.cos(a) * r, c - Math.sin(a) * r];
  // blue accent ring
  ctx.strokeStyle = 'rgba(60,140,255,0.55)'; ctx.lineWidth = size * 0.006;
  ctx.beginPath(); ctx.arc(c, c, c * 0.93, -ang(0), -ang(max)); ctx.stroke();
  if (red !== undefined) {
    ctx.strokeStyle = '#e3182b'; ctx.lineWidth = size * 0.05;
    ctx.beginPath(); ctx.arc(c, c, c * 0.835, -ang(red), -ang(max), false); ctx.stroke();
  }
  for (let v = 0; v <= max + 1e-6; v += minor) {
    const major = Math.abs(v / step - Math.round(v / step)) < 1e-6;
    const mid = !major && Math.abs((v * 2) / step - Math.round((v * 2) / step)) < 1e-6;
    const a = ang(v);
    const [x0, y0] = pt(a, c * (major ? 0.73 : mid ? 0.78 : 0.81));
    const [x1, y1] = pt(a, c * 0.88);
    ctx.strokeStyle = red !== undefined && v >= red ? '#ff4d5a' : '#eef2f7';
    ctx.lineWidth = size * (major ? 0.014 : mid ? 0.008 : 0.004);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    if (major) {
      const [tx, ty] = pt(a, c * 0.6);
      const txt = String(Math.round(o.div ? v / o.div : v));
      ctx.fillStyle = red !== undefined && v >= red ? '#ff4d5a' : '#f4f7fb';
      ctx.font = `700 ${Math.round(size * (txt.length > 2 ? 0.068 : 0.085))}px ${font}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(isFa ? fa(txt) : txt, tx, ty);
    }
  }
  ctx.fillStyle = '#8fa2bd';
  ctx.font = `600 ${Math.round(size * 0.045)}px ${font}`;
  ctx.textAlign = 'center';
  ctx.fillText(label, c, c * 0.66);
  ctx.fillStyle = '#5b6b82'; ctx.font = `800 ${Math.round(size * 0.035)}px ${font}`;
  ctx.fillText('KAVEH', c, c * 1.62);
}

function needleMesh(len, width, color) {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, -len * 0.2); shape.lineTo(width / 2, -len * 0.2); shape.lineTo(width * 0.16, len); shape.lineTo(-width * 0.16, len); shape.closePath();
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
  m.position.z = 0.002; g.add(m);
  const cap = new THREE.Mesh(new THREE.CircleGeometry(width * 1.35, 20), new THREE.MeshStandardMaterial({ color: 0x1b1e23, metalness: 0.8, roughness: 0.3 }));
  cap.position.z = 0.004; g.add(cap);
  return g;
}

// windscreen rain overlay shader (drops + wiper-cleared areas)
const RAIN_VERT = `varying vec2 vQ; varying vec3 vViewPosition; void main(){ vQ = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vViewPosition = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const RAIN_FRAG = /* glsl */ `
uniform float uRainW, uTimeW, uSpeedW, uLightW; uniform float uWipe[${WIPE_BINS * 2}];
uniform vec2 uPiv0, uPiv1; uniform float uLen0, uLen1;
varying vec2 vQ; varying vec3 vViewPosition;
${NOISE_GLSL}
float lastWipe(vec2 q, vec2 piv, float L, int w){
  vec2 rel = q - piv; float r = length(rel);
  if (r < 0.07 || r > L) return -1e5;
  float th = atan(rel.y, -rel.x);
  if (th < ${TH0.toFixed(3)} || th > ${TH1.toFixed(3)}) return -1e5;
  int b = int(clamp((th - ${TH0.toFixed(3)}) / ${(TH1 - TH0).toFixed(3)} * ${WIPE_BINS.toFixed(1)}, 0.0, ${(WIPE_BINS - 1).toFixed(1)}));
  return uWipe[w * ${WIPE_BINS} + b];
}
void main(){
  vec2 q = vQ; // metres on the glass: x across (+ = left), y up the glass
  float lw = max(lastWipe(q, uPiv0, uLen0, 0), lastWipe(q, uPiv1, uLen1, 1));
  float age = uTimeW - lw;
  float density = 1.0 - exp(-age * uRainW * 0.9);
  vec3 col = vec3(0.0); float alpha = 0.0;
  for (int l = 0; l < 2; l++) {
    float sc = l == 0 ? 0.026 : 0.017;
    vec2 qq = q + vec2(0.0, uTimeW * uSpeedW * 0.004 * float(1 - l));
    vec2 cell = floor(qq / sc), f = fract(qq / sc) - 0.5;
    float h = dhash12(cell + float(l) * 17.0);
    // at most about half the cells carry a drop, so the glass stays readable
    if (h > density * (l == 0 ? 0.5 : 0.38)) continue;
    vec2 o = (vec2(dhash12(cell + 3.3), dhash12(cell + 7.7)) - 0.5) * 0.6;
    float rad = 0.12 + 0.17 * dhash12(cell + 11.0);
    vec2 d = (f - o) / rad;
    d.y *= 1.0 + uSpeedW * 0.01;
    float r = length(d);
    if (r < 1.0) {
      float rim = smoothstep(0.55, 1.0, r);
      float hl = smoothstep(0.35, 0.0, length(d - vec2(-0.3, 0.35)));
      // a drop refracts the darker scene below it: dark body, bright rim + small glint
      vec3 c = mix(vec3(0.015, 0.02, 0.025), vec3(0.42, 0.46, 0.5) * uLightW, 0.12 + 0.45 * rim) + hl * uLightW * 0.7;
      float a = (0.28 + 0.32 * rim) * smoothstep(1.0, 0.85, r);
      col = mix(col, c, a); alpha = max(alpha, a);
    }
  }
  // thin water film where not wiped recently
  float film = density * 0.05 * uRainW;
  gl_FragColor = vec4(col + vec3(0.5, 0.55, 0.6) * uLightW * film, max(alpha, film) * smoothstep(0.0, 0.05, uRainW));
}`;

export class Cockpit {
  constructor(renderer) {
    this.renderer = renderer;
    this.root = new THREE.Group();
    this.font = 'Vazirmatn, system-ui, sans-serif';
    const P = (opt, key, extra = {}) => patchMaterial(new THREE.MeshStandardMaterial(opt), extra, key);
    const dash = P({ color: 0x17181b, roughness: 0.86, metalness: 0.02 }, 'idash', {
      vertexPars: 'varying vec3 vOP;', vertexMain: 'vOP = position;', fragPars: 'varying vec3 vOP;',
      colorFrag: 'diffuseColor.rgb *= 0.9 + 0.12 * vnoise(vOP.xz * 400.0);',
    });
    const leather = P({ color: 0x1e1d1f, roughness: 0.62 }, 'ileather', {
      vertexPars: 'varying vec3 vOP;', vertexMain: 'vOP = position;', fragPars: 'varying vec3 vOP;',
      colorFrag: 'diffuseColor.rgb *= 0.88 + 0.2 * vnoise(vOP.xy * 220.0 + vOP.z * 90.0);',
    });
    const stitch = new THREE.MeshStandardMaterial({ color: 0x2f7bff, roughness: 0.6, emissive: 0x0a2a66, emissiveIntensity: 0.4 });
    const alcantara = P({ color: 0x26272b, roughness: 0.97 }, 'ialc');
    const carbon = P({ color: 0x101114, roughness: 0.25, metalness: 0.45 }, 'icarbon', {
      vertexPars: 'varying vec2 vUv2;', vertexMain: 'vUv2 = position.xz * 70.0 + position.y * 70.0;', fragPars: 'varying vec2 vUv2;',
      colorFrag: 'float cw = step(0.5, fract(vUv2.x + step(0.5, fract(vUv2.y)) * 0.5)); diffuseColor.rgb *= 0.65 + 0.7 * cw;',
    });
    const metal = P({ color: 0x9aa0a8, roughness: 0.25, metalness: 0.95 }, 'imetal');
    const blackGloss = P({ color: 0x050506, roughness: 0.12, metalness: 0.3 }, 'igloss');
    this.mats = { dash, leather, alcantara, carbon, metal, stitch, blackGloss };
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = this.root) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m;
    };

    // ---- dashboard: curved slab (profile extruded across, then bowed)
    {
      const shape = new THREE.Shape();
      shape.moveTo(0.64, -0.05); shape.lineTo(0.64, 0.19); shape.quadraticCurveTo(0.42, 0.255, 0.2, 0.225);
      shape.quadraticCurveTo(0.08, 0.2, 0.04, 0.12); shape.quadraticCurveTo(0.02, 0.04, 0.0, -0.05); shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.52, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 4, curveSegments: 14, steps: 24 });
      geo.translate(0, 0, -0.76);
      geo.rotateY(-Math.PI / 2);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, p.getZ(i) - 0.08 * (x / 0.76) * (x / 0.76)); }
      geo.computeVertexNormals();
      add(geo, dash, 0, 0, 0);
      // blue-stitched leather strip along the dash face
      const strip = new THREE.BoxGeometry(1.46, 0.004, 0.004);
      for (const y of [0.115, 0.165]) add(strip, stitch, 0, y, 0.035);
    }
    add(new THREE.BoxGeometry(1.36, 0.045, 0.012), carbon, 0, 0.14, 0.03);
    // air vents
    for (const x of [-0.58, -0.1, 0.1, 0.62]) {
      const v = new THREE.CapsuleGeometry(0.03, 0.08, 4, 10); v.rotateZ(Math.PI / 2);
      add(v, blackGloss, x, 0.09, 0.032, 0, 0, 0);
      for (let k = -1; k <= 1; k++) add(new THREE.BoxGeometry(0.13, 0.003, 0.012), metal, x, 0.09 + k * 0.016, 0.026);
    }
    // infotainment screen (map glow) + hazard button
    this.screenCanvas = document.createElement('canvas'); this.screenCanvas.width = 256; this.screenCanvas.height = 160;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas); this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.screenMat = new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false });
    add(new THREE.BoxGeometry(0.21, 0.135, 0.012), blackGloss, -0.02, 0.27, 0.16, -0.38, Math.PI, 0);
    add(new THREE.PlaneGeometry(0.195, 0.12), this.screenMat, -0.02, 0.27, 0.153, -0.38, Math.PI, 0);
    this.hazardMat = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2a2a, emissiveIntensity: 0.1 });
    add(new THREE.BoxGeometry(0.03, 0.018, 0.01), this.hazardMat, -0.02, 0.175, 0.07, -0.3);

    // ---- binnacle + cluster
    {
      const shape = new THREE.Shape();
      shape.moveTo(-0.26, 0); shape.quadraticCurveTo(0, 0.085, 0.26, 0); shape.lineTo(0.26, -0.016); shape.quadraticCurveTo(0, 0.068, -0.26, -0.016); shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.15, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 2, curveSegments: 20 });
      add(g, leather, 0.36, 0.37, 0.06, -0.14, 0, 0);
    }
    add(new THREE.BoxGeometry(0.5, 0.2, 0.02), dash, 0.36, 0.272, 0.21, -0.3, 0, 0);
    this.gaugeGroup = new THREE.Group();
    this.gaugeGroup.position.set(0.36, 0.284, 0.19);
    this.gaugeGroup.rotation.set(-0.3, Math.PI, 0);
    this.root.add(this.gaugeGroup);
    const mk = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv; };
    this.tachCanvas = mk(1024, 1024); this.speedCanvas = mk(1024, 1024);
    this.tachTex = new THREE.CanvasTexture(this.tachCanvas); this.speedTex = new THREE.CanvasTexture(this.speedCanvas);
    for (const t of [this.tachTex, this.speedTex]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; }
    this.faceMats = [];
    const face = (tex, x, r) => {
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
      this.faceMats.push(mat);
      const m = new THREE.Mesh(new THREE.CircleGeometry(r, 64), mat);
      m.position.set(x, 0, 0); this.gaugeGroup.add(m);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.002, 0.0045, 10, 64), metal);
      ring.position.set(x, 0, 0.002); this.gaugeGroup.add(ring);
      // glass cover catches reflections
      const gl = new THREE.Mesh(new THREE.CircleGeometry(r, 48), new THREE.MeshPhysicalMaterial({ color: 0x000000, transparent: true, opacity: 0.12, roughness: 0.05, metalness: 0, clearcoat: 1 }));
      gl.position.set(x, 0, 0.012); this.gaugeGroup.add(gl);
    };
    face(this.tachTex, -0.108, 0.07);
    face(this.speedTex, 0.108, 0.07);
    this.tachNeedle = needleMesh(0.06, 0.0065, 0xff6a1f); this.tachNeedle.position.set(-0.108, 0, 0.003); this.gaugeGroup.add(this.tachNeedle);
    this.speedNeedle = needleMesh(0.06, 0.0065, 0xff6a1f); this.speedNeedle.position.set(0.108, 0, 0.003); this.gaugeGroup.add(this.speedNeedle);
    // centre digital display
    this.dispCanvas = mk(640, 560);
    this.dispTex = new THREE.CanvasTexture(this.dispCanvas); this.dispTex.colorSpace = THREE.SRGBColorSpace; this.dispTex.anisotropy = 8;
    this.dispMat = new THREE.MeshBasicMaterial({ map: this.dispTex, toneMapped: false });
    this.faceMats.push(this.dispMat);
    add(new THREE.PlaneGeometry(0.11, 0.096), this.dispMat, 0, -0.004, 0.001, 0, 0, 0, this.gaugeGroup);
    // shift lights
    this.shiftLeds = [];
    const ledCols = [0x22ff66, 0x22ff66, 0x22ff66, 0xffcc00, 0xffcc00, 0xff2222, 0xff2222, 0x3b7bff];
    ledCols.forEach((c, i) => {
      const mat = new THREE.MeshBasicMaterial({ color: 0x111111, toneMapped: false });
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.0042, 14), mat);
      m.position.set((i - 3.5) * 0.012, 0.062, 0.002);
      this.gaugeGroup.add(m);
      this.shiftLeds.push({ mat, on: new THREE.Color(c).multiplyScalar(2.5), off: new THREE.Color(0x141416) });
    });

    // ---- steering wheel (D-shaped rim, grips, 3 spokes, hub, paddles)
    this.wheel = new THREE.Group();
    this.wheel.position.set(0.36, 0.19, -0.1);
    this.wheel.rotation.set(-0.42, 0, 0);
    this.wheel.scale.setScalar(0.92);
    this.root.add(this.wheel);
    this.wheelSpin = new THREE.Group();
    this.wheel.add(this.wheelSpin);
    {
      const pts = [];
      for (let k = 0; k < 64; k++) {
        const a = (k / 64) * Math.PI * 2;
        let x = Math.cos(a) * 0.178, y = Math.sin(a) * 0.178;
        if (y < -0.13) y = -0.13 + (y + 0.13) * 0.25; // flat bottom
        pts.push(new THREE.Vector3(x, y, 0));
      }
      const curve = new THREE.CatmullRomCurve3(pts, true);
      const rimG = new THREE.TubeGeometry(curve, 128, 0.0175, 14, true);
      // thicker grips at 9 and 3 o'clock
      const p = rimG.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i);
        const a = Math.atan2(y, x);
        const grip = Math.exp(-Math.pow(Math.min(Math.abs(a), Math.abs(Math.abs(a) - Math.PI)) / 0.35, 2)) * 0.2;
        const cx = Math.cos(a) * 0.178;
        const dx = x - cx, dy = y - Math.sin(a) * 0.178;
        p.setX(i, cx + dx * (1 + grip)); p.setZ(i, p.getZ(i) * (1 + grip));
      }
      rimG.computeVertexNormals();
      add(rimG, leather, 0, 0, 0, 0, 0, 0, this.wheelSpin);
      const mark = new THREE.Mesh(new THREE.TorusGeometry(0.178, 0.0182, 12, 8, 0.12), new THREE.MeshStandardMaterial({ color: 0x2f7bff, roughness: 0.6, emissive: 0x0b2a70, emissiveIntensity: 0.5 }));
      mark.rotation.z = Math.PI / 2 - 0.06; this.wheelSpin.add(mark);
      for (const a of [0, Math.PI, -Math.PI / 2]) {
        const shape = new THREE.Shape();
        shape.moveTo(0.04, -0.018); shape.lineTo(0.165, -0.012); shape.lineTo(0.165, 0.012); shape.lineTo(0.04, 0.022); shape.closePath();
        const sg = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2 });
        const sp = add(sg, a === -Math.PI / 2 ? carbon : blackGloss, 0, 0, -0.016, 0, 0, a, this.wheelSpin);
        sp.scale.set(a === -Math.PI / 2 ? 0.8 : 1, 1, 1);
      }
      const hub = new THREE.CylinderGeometry(0.058, 0.062, 0.045, 32); hub.rotateX(Math.PI / 2);
      add(hub, leather, 0, -0.005, -0.022, 0, 0, 0, this.wheelSpin);
      const badge = new THREE.CylinderGeometry(0.016, 0.016, 0.006, 20); badge.rotateX(Math.PI / 2);
      add(badge, new THREE.MeshStandardMaterial({ color: 0x2f7bff, metalness: 0.7, roughness: 0.3 }), 0, -0.005, -0.046, 0, 0, 0, this.wheelSpin);
      for (const s of [1, -1]) for (let k = 0; k < 3; k++) {
        const btn = new THREE.CylinderGeometry(0.0065, 0.0065, 0.006, 10); btn.rotateX(Math.PI / 2);
        add(btn, metal, s * (0.075 + k * 0.016), 0.004, -0.024, 0, 0, 0, this.wheelSpin);
      }
    }
    const col = new THREE.CylinderGeometry(0.035, 0.045, 0.14, 16); col.rotateX(Math.PI / 2);
    add(col, dash, 0, 0, 0.08, 0, 0, 0, this.wheel);
    for (const s of [1, -1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.085, 0.006), carbon);
      p.position.set(s * 0.155, 0.035, 0.03); p.rotation.z = s * 0.2; this.wheel.add(p);
    }
    // stalks: indicator (driver's left = +x side here) and wipers
    this.indStalk = new THREE.Group(); this.indStalk.position.set(0.07, 0.02, 0.07); this.wheel.add(this.indStalk);
    add(new THREE.CylinderGeometry(0.006, 0.008, 0.12, 8).rotateZ(Math.PI / 2), blackGloss, 0.06, 0, 0, 0, 0, 0, this.indStalk);
    this.wipStalk = new THREE.Group(); this.wipStalk.position.set(-0.07, 0.02, 0.07); this.wheel.add(this.wipStalk);
    add(new THREE.CylinderGeometry(0.006, 0.008, 0.12, 8).rotateZ(Math.PI / 2), blackGloss, -0.06, 0, 0, 0, 0, 0, this.wipStalk);

    // ---- pillars, header, roof liner, doors
    for (const s of [1, -1]) {
      const pts = [];
      for (let k = 0; k <= 12; k++) { const t = k / 12; const z = lerp(0.6, -0.04, t); pts.push(new THREE.Vector3(s * lerp(0.68, 0.52, t), roofY(z) - 0.045, z)); }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.022, 10, false); // slim A-pillar
      tube.scale(1, 1, 1);
      add(tube, alcantara, 0, 0, 0);
      add(new THREE.BoxGeometry(0.05, 0.42, 1.3), dash, s * 0.745, 0.02, -0.3);
      add(new THREE.BoxGeometry(0.1, 0.03, 1.25), leather, s * 0.705, 0.225, -0.3);
      add(new THREE.BoxGeometry(0.004, 0.004, 1.15), stitch, s * 0.656, 0.241, -0.3);
      add(new THREE.BoxGeometry(0.08, 0.05, 0.35), leather, s * 0.69, 0.06, -0.35); // armrest
      add(new THREE.BoxGeometry(0.015, 0.03, 0.1), metal, s * 0.715, 0.16, 0.0); // door handle
      add(new THREE.BoxGeometry(0.05, 0.36, 0.1), alcantara, s * 0.6, 0.46, -1.05, 0.5, 0, s * -0.12);
    }
    add(new THREE.BoxGeometry(1.0, 0.05, 0.1), alcantara, 0, roofY(-0.06) - 0.04, -0.06);
    add(new THREE.BoxGeometry(0.95, 0.015, 0.9), alcantara, 0, 0.765, -0.5);
    // centre console, shifter, handbrake
    add(new THREE.BoxGeometry(0.22, 0.32, 0.78), dash, 0.0, -0.1, -0.18);
    add(new THREE.BoxGeometry(0.235, 0.025, 0.72), carbon, 0.0, 0.065, -0.2);
    this.shifter = new THREE.Group(); this.shifter.position.set(0.04, 0.08, -0.12); this.root.add(this.shifter);
    add(new THREE.CylinderGeometry(0.008, 0.01, 0.14, 8), metal, 0, 0.07, 0, 0, 0, 0, this.shifter);
    add(new THREE.SphereGeometry(0.026, 18, 14), leather, 0, 0.15, 0, 0, 0, 0, this.shifter);
    const boot = new THREE.ConeGeometry(0.045, 0.06, 12, 1, true); add(boot, leather, 0.04, 0.1, -0.12);
    this.hbLever = new THREE.Group(); this.hbLever.position.set(0.02, 0.08, -0.42); this.root.add(this.hbLever);
    add(new THREE.BoxGeometry(0.035, 0.03, 0.24), leather, 0, 0.0, 0.1, 0, 0, 0, this.hbLever);
    // seats
    for (const s of [1, -1]) {
      add(new THREE.BoxGeometry(0.5, 0.12, 0.5), leather, s * 0.37, -0.2, -0.5);
      add(new THREE.BoxGeometry(0.46, 0.66, 0.12), alcantara, s * 0.37, 0.15, -0.82, -0.18, 0, 0);
      for (const b of [-1, 1]) add(new THREE.BoxGeometry(0.07, 0.6, 0.16), leather, s * 0.37 + b * 0.23, 0.12, -0.79, -0.18, 0, b * 0.15);
      add(new THREE.BoxGeometry(0.003, 0.6, 0.003), stitch, s * 0.37, 0.15, -0.755, -0.18, 0, 0);
    }
    add(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 10), metal, 0, 0.6, -1.08, 0, 0, Math.PI / 2);

    // ---- rear-view mirror (render target)
    this.mirrorRT = null;
    this.mirrorCam = new THREE.PerspectiveCamera(22, 3.2, 0.3, 1500);
    add(new THREE.BoxGeometry(0.27, 0.085, 0.03), blackGloss, 0.02, 0.69, 0.13, 0.12, 0.08, 0);
    this.mirrorMat = new THREE.MeshBasicMaterial({ color: 0x223344 });
    this.mirrorPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.07), this.mirrorMat);
    this.mirrorPlane.position.set(0.02, 0.69, 0.113);
    this.mirrorPlane.rotation.set(0.12, Math.PI + 0.08, 0);
    this.root.add(this.mirrorPlane);
    add(new THREE.CylinderGeometry(0.006, 0.006, 0.06), blackGloss, 0.02, 0.74, 0.14);

    // ---- windscreen rain overlay + wipers
    this.wipeTimes = new Float32Array(WIPE_BINS * 2).fill(-1e4);
    this.rainU = {
      uRainW: { value: 0 }, uTimeW: { value: 0 }, uSpeedW: { value: 0 }, uLightW: { value: 1 },
      uWipe: { value: this.wipeTimes }, uPiv0: { value: new THREE.Vector2(WIPER[0].px, -0.02) }, uPiv1: { value: new THREE.Vector2(WIPER[1].px, -0.02) },
      uLen0: { value: WIPER[0].L }, uLen1: { value: WIPER[1].L },
    };
    {
      // grid following the windscreen; uv = metres (x across, y along the glass)
      const NZ = 16, NX = 16, pos = [], uv = [], idx = [];
      let sAcc = [0];
      const zs = [];
      for (let k = 0; k <= NZ; k++) zs.push(lerp(0.63, -0.04, k / NZ));
      for (let k = 1; k <= NZ; k++) sAcc.push(sAcc[k - 1] + Math.hypot(zs[k] - zs[k - 1], roofY(zs[k]) - roofY(zs[k - 1])));
      for (let k = 0; k <= NZ; k++) for (let i = 0; i <= NX; i++) {
        const x = lerp(-0.62, 0.62, i / NX);
        const z = zs[k];
        const y = roofY(z) - 0.022 - 0.07 * Math.pow(x / 0.62, 2) * (1 - k / NZ * 0.5);
        pos.push(x, y, z - 0.008 * Math.pow(x / 0.62, 2)); uv.push(x, sAcc[k]);
      }
      for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) { const a = k * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      this.rainMesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.rainU, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      this.rainMesh.renderOrder = 7;
      this.root.add(this.rainMesh);
      this.glassS = sAcc;
      this.glassZ = zs;
    }
    this.wipers = WIPER.map((w) => {
      const piv = new THREE.Group();
      const z0 = 0.6, y0 = roofY(z0) + 0.025;
      piv.position.set(w.px, y0, z0 + 0.02);
      // align the local XY plane with the glass (rotate about X by the rake)
      const rake = Math.atan2(roofY(0.45) - roofY(0.62), 0.62 - 0.45);
      piv.rotation.x = -(Math.PI / 2 - rake);
      piv.rotation.order = 'XYZ';
      this.root.add(piv);
      const arm = new THREE.Group(); piv.add(arm);
      add(new THREE.BoxGeometry(w.L * 0.98, 0.012, 0.008), blackGloss, -w.L * 0.49, 0, 0.012, 0, 0, 0, arm);
      add(new THREE.BoxGeometry(w.L * 0.8, 0.006, 0.014), blackGloss, -w.L * 0.55, 0.0, 0.004, 0, 0, 0, arm);
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 10).rotateX(Math.PI / 2), blackGloss, 0, 0, 0.012, 0, 0, 0, arm);
      return { piv, arm, theta: TH0, prevTheta: TH0, L: w.L, px: w.px };
    });
    this.wiperPhase = 0;
    this.wiperT = 0;

    this.lastDisp = 0; this.lang = 'en'; this.units = 'kmh';
    this.needle = { rpm: 0, rpmV: 0, sp: 0, spV: 0 };
    this.trip = 0;
    this.redraw('en', 'kmh');
  }

  redraw(lang, units) {
    this.lang = lang; this.units = units;
    const isFa = lang === 'fa';
    const f = this.font;
    drawDial(this.tachCanvas.getContext('2d'), 1024, { max: 9000, step: 1000, minor: 250, red: 7800, div: 1000, label: isFa ? 'دور × ۱۰۰۰' : 'RPM ×1000', isFa, font: f });
    const mph = units === 'mph';
    drawDial(this.speedCanvas.getContext('2d'), 1024, { max: mph ? 200 : 320, step: mph ? 20 : 40, minor: mph ? 2.5 : 5, label: mph ? 'MPH' : isFa ? 'کیلومتر بر ساعت' : 'km/h', isFa, font: f });
    this.tachTex.needsUpdate = true; this.speedTex.needsUpdate = true;
    this.lastDisp = 0;
  }

  setMirror(enabled, quality) {
    if (enabled && !this.mirrorRT) {
      this.mirrorRT = new THREE.WebGLRenderTarget(quality > 1 ? 512 : 360, quality > 1 ? 160 : 112, { type: THREE.HalfFloatType });
      this.mirrorMat.map = this.mirrorRT.texture;
      this.mirrorMat.color.set(0xffffff);
      this.mirrorMat.needsUpdate = true;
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

  // wipers: mode 'off' | 'slow' | 'fast' (auto resolved by the caller)
  updateWipers(dt, mode, rain, time) {
    const period = mode === 'fast' ? 0.95 : mode === 'slow' ? 1.6 : 0;
    if (period) this.wiperPhase += dt / period;
    else if (this.wiperPhase % 1 > 1e-3) this.wiperPhase = Math.min(Math.ceil(this.wiperPhase), this.wiperPhase + dt / 1.4); // finish the stroke
    const ph = this.wiperPhase % 1;
    const theta = TH0 + (TH1 - TH0) * (0.5 - 0.5 * Math.cos(ph * Math.PI * 2));
    this.wipersMoving = period > 0 || ph > 1e-3;
    this.wipers.forEach((w, wi) => {
      w.arm.rotation.z = -theta; // blade along (-cos t, sin t) in glass space
      // mark the bins swept since the previous frame
      const a = Math.min(w.prevTheta, theta), b = Math.max(w.prevTheta, theta);
      if (b - a > 1e-4 || this.wipersMoving) {
        const k0 = Math.floor(((a - TH0) / (TH1 - TH0)) * WIPE_BINS), k1 = Math.floor(((b - TH0) / (TH1 - TH0)) * WIPE_BINS);
        for (let k = Math.max(0, k0); k <= Math.min(WIPE_BINS - 1, k1); k++) this.wipeTimes[wi * WIPE_BINS + k] = time;
      }
      w.prevTheta = theta;
    });
    this.rainU.uTimeW.value = time;
    this.rainU.uRainW.value = rain;
    this.wiperStroke = ph;
    return theta;
  }

  // s: speed, rpm, gear, steer, fuel, temp, odo, boost, lights, indL, indR, hazard, abs, tcs, hb, clock, outT, night, light
  update(s, night) {
    const kmh = Math.abs(s.speed) * 3.6;
    const sp = this.units === 'mph' ? kmh * 0.621371 : kmh;
    const maxS = this.units === 'mph' ? 200 : 320;
    const dt = Math.min(0.05, s.dt || 1 / 60);
    // damped needles (critically damped spring)
    const spring = (key, target, w) => {
      const n = this.needle;
      const x = n[key], v = n[key + 'V'];
      const a = w * w * (target - x) - 2 * w * v * 0.85;
      n[key + 'V'] = v + a * dt; n[key] = x + n[key + 'V'] * dt;
    };
    spring('rpm', clamp(s.rpm, 0, 9200), 26);
    spring('sp', clamp(sp, 0, maxS * 1.02), 18);
    this.tachNeedle.rotation.z = SWEEP0 - (clamp(this.needle.rpm, 0, 9000) / 9000) * SWEEP - Math.PI / 2;
    this.speedNeedle.rotation.z = SWEEP0 - (clamp(this.needle.sp, 0, maxS) / maxS) * SWEEP - Math.PI / 2;
    this.wheelSpin.rotation.z = s.steer * 3.9;
    // shift lights
    const frac = clamp((s.rpm - 5600) / (7700 - 5600), 0, 1);
    const flash = s.rpm > 7750 && Math.floor(performance.now() / 70) % 2 === 0;
    this.shiftLeds.forEach((l, i) => {
      const on = i < 7 ? flash || frac * 7 > i + 0.5 : flash;
      l.mat.color.copy(on ? (flash ? l.on.clone().setRGB(0.2, 0.5, 3) : l.on) : l.off);
    });
    // stalks / levers
    this.indStalk.rotation.z = s.indL && !s.hazard ? 0.12 : s.indR && !s.hazard ? -0.12 : 0;
    this.indStalk.userData.t = 0;
    this.wipStalk.rotation.x = s.wiperMode === 'fast' ? 0.25 : s.wiperMode === 'slow' ? 0.12 : s.wiperMode === 'auto' ? 0.06 : 0;
    this.hbLever.rotation.x = -0.35 * (s.hb || 0);
    this.hazardMat.emissiveIntensity = s.hazard && s.blink ? 3 : 0.15;
    this.shifter.rotation.x = s.gear > 0 ? (s.gear % 2 ? 0.2 : -0.2) : 0;
    this.shifter.rotation.z = s.gear > 0 ? (s.gear <= 2 ? 0.15 : s.gear <= 4 ? 0 : -0.15) : 0.25;
    // backlight: brighter at night (instrument illumination)
    const b = 0.82 + 0.35 * night;
    for (const m of this.faceMats) m.color.setScalar(b);
    this.screenMat.color.setScalar(0.7 + 0.4 * night);
    // digital display at ~10 Hz
    const now = performance.now();
    if (now - this.lastDisp > 100) { this.lastDisp = now; this.drawDisplay(s, sp); }
  }

  drawDisplay(s, sp) {
    const c = this.dispCanvas.getContext('2d');
    const W = 640, H = 560, isFa = this.lang === 'fa', F = this.font;
    const n = (v) => (isFa ? fa(v) : String(v));
    c.fillStyle = '#04070d'; c.fillRect(0, 0, W, H);
    const grd = c.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, 'rgba(40,110,255,0.18)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = grd; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(70,150,255,0.6)'; c.lineWidth = 4; c.strokeRect(6, 6, W - 12, H - 12);
    c.textBaseline = 'middle';
    // warning lights row
    const blink = s.blink;
    const icon = (x, y, color, on, draw) => { c.save(); c.translate(x, y); c.globalAlpha = on ? 1 : 0.13; c.fillStyle = color; c.strokeStyle = color; c.lineWidth = 6; draw(); c.restore(); };
    icon(48, 46, '#2bff6a', s.indL && blink, () => { c.beginPath(); c.moveTo(-26, 0); c.lineTo(4, -22); c.lineTo(4, -9); c.lineTo(26, -9); c.lineTo(26, 9); c.lineTo(4, 9); c.lineTo(4, 22); c.closePath(); c.fill(); });
    icon(W - 48, 46, '#2bff6a', s.indR && blink, () => { c.beginPath(); c.moveTo(26, 0); c.lineTo(-4, -22); c.lineTo(-4, -9); c.lineTo(-26, -9); c.lineTo(-26, 9); c.lineTo(-4, 9); c.lineTo(-4, 22); c.closePath(); c.fill(); });
    icon(130, 46, '#3b8bff', s.lights === 2, () => { c.beginPath(); c.arc(8, 0, 18, -Math.PI / 2, Math.PI / 2); c.closePath(); c.fill(); for (let k = -1; k <= 1; k++) { c.beginPath(); c.moveTo(-6, k * 11); c.lineTo(-30, k * 11); c.stroke(); } });
    icon(210, 46, '#2bff6a', s.lights === 1, () => { c.beginPath(); c.arc(8, 0, 18, -Math.PI / 2, Math.PI / 2); c.closePath(); c.fill(); for (let k = -1; k <= 1; k++) { c.beginPath(); c.moveTo(-6, k * 11); c.lineTo(-28, k * 11 + 8); c.stroke(); } });
    const tag = (x, txt, color, on) => icon(x, 46, color, on, () => { c.font = `900 26px ${F}`; c.textAlign = 'center'; c.beginPath(); c.arc(0, 0, 24, 0, Math.PI * 2); c.stroke(); c.fillText(txt, 0, 2); });
    tag(292, 'ABS', '#ffb020', s.absActive);
    tag(360, 'TCS', '#ffb020', s.tcsActive);
    tag(428, 'P', '#ff3040', s.hb > 0.1);
    icon(500, 46, '#ffb020', s.checkEngine, () => { c.fillRect(-22, -10, 36, 22); c.fillRect(14, -4, 10, 10); c.fillRect(-28, -4, 8, 10); c.fillRect(-12, -18, 14, 8); });
    // gear (big) + speed
    const gear = s.gear === 0 ? 'N' : s.gear < 0 ? 'R' : n(s.gear);
    c.textAlign = 'center';
    c.fillStyle = '#e9f1ff'; c.font = `800 150px ${F}`; c.fillText(n(Math.round(sp)), W / 2, 190);
    c.fillStyle = '#7fa6e0'; c.font = `600 32px ${F}`; c.fillText(this.units === 'mph' ? 'mph' : isFa ? 'کیلومتر/ساعت' : 'km/h', W / 2, 270);
    c.fillStyle = s.rpm > 7600 ? '#ff4d5a' : '#3b8bff'; c.font = `900 84px ${F}`; c.fillText(gear, W - 92, 180);
    c.strokeStyle = 'rgba(59,139,255,0.5)'; c.lineWidth = 3; c.strokeRect(W - 150, 120, 116, 122);
    c.fillStyle = '#7fa6e0'; c.font = `600 22px ${F}`; c.fillText(isFa ? 'دنده' : 'GEAR', W - 92, 260);
    // boost gauge (left)
    const boost = clamp(s.boost || 0, 0, 1);
    c.fillStyle = 'rgba(255,255,255,0.1)'; c.fillRect(40, 110, 24, 150);
    c.fillStyle = '#3b8bff'; c.fillRect(40, 260 - 150 * boost, 24, 150 * boost);
    c.fillStyle = '#7fa6e0'; c.font = `600 20px ${F}`; c.fillText(isFa ? 'توربو' : 'BOOST', 52, 284);
    c.fillStyle = '#e9f1ff'; c.font = `700 24px ${F}`; c.fillText(n((boost * 1.2).toFixed(1)), 104, 248);
    // bottom info grid
    const units = this.units === 'mph' ? (isFa ? 'مایل' : 'mi') : isFa ? 'کیلومتر' : 'km';
    const k = this.units === 'mph' ? 0.621371 : 1;
    const odo = Math.floor((s.odo / 1000) * k);
    const trip = ((s.trip || 0) / 1000) * k;
    c.fillStyle = 'rgba(59,139,255,0.25)'; c.fillRect(24, 308, W - 48, 3);
    const cell = (x, y, label, val) => { c.textAlign = 'center'; c.fillStyle = '#6f8fbf'; c.font = `600 22px ${F}`; c.fillText(label, x, y); c.fillStyle = '#e9f1ff'; c.font = `700 32px ${F}`; c.fillText(val, x, y + 36); };
    cell(110, 340, isFa ? 'کیلومترشمار' : 'ODO', `${n(odo)} ${units}`);
    cell(320, 340, isFa ? 'سفر' : 'TRIP', `${n(trip.toFixed(1))}`);
    cell(530, 340, isFa ? 'ساعت' : 'TIME', n(s.clock || '--:--'));
    const tC = Math.round(s.outT ?? 18);
    cell(110, 430, isFa ? 'دمای بیرون' : 'OUTSIDE', `${n(tC)}°C`);
    // coolant / oil temp bars
    const bar = (x, y, label, v, warn) => {
      c.textAlign = 'center'; c.fillStyle = '#6f8fbf'; c.font = `600 22px ${F}`; c.fillText(label, x, y);
      c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(x - 70, y + 24, 140, 14);
      c.fillStyle = v > warn ? '#ff4d5a' : '#3b8bff'; c.fillRect(x - 70, y + 24, 140 * clamp(v, 0, 1), 14);
    };
    bar(320, 430, isFa ? 'آب' : 'COOLANT', s.temp ?? 0.45, 0.85);
    bar(530, 430, isFa ? 'روغن' : 'OIL', clamp((s.temp ?? 0.45) * 1.05 + 0.03, 0, 1), 0.9);
    // fuel bar
    const fuel = clamp(s.fuel ?? 0.8, 0, 1);
    c.textAlign = 'left'; c.fillStyle = '#6f8fbf'; c.font = `600 22px ${F}`; c.fillText(isFa ? 'سوخت' : 'FUEL', 40, 510);
    for (let i = 0; i < 10; i++) { c.fillStyle = i < Math.round(fuel * 10) ? (fuel < 0.15 ? '#ff4d5a' : '#3b8bff') : 'rgba(255,255,255,0.12)'; c.fillRect(130 + i * 46, 498, 38, 24); }
    this.dispTex.needsUpdate = true;
    // infotainment: compass / heading + track name
    const sc = this.screenCanvas.getContext('2d');
    sc.fillStyle = '#030914'; sc.fillRect(0, 0, 256, 160);
    sc.strokeStyle = 'rgba(59,139,255,0.35)'; sc.lineWidth = 2;
    for (let i = 0; i < 6; i++) { sc.beginPath(); sc.moveTo(0, 20 + i * 26); sc.lineTo(256, 10 + i * 30); sc.stroke(); }
    sc.fillStyle = '#e9f1ff'; sc.font = `800 30px ${F}`; sc.textAlign = 'center'; sc.textBaseline = 'middle';
    sc.fillText(s.heading || '', 128, 60);
    sc.fillStyle = '#7fa6e0'; sc.font = `600 18px ${F}`; sc.fillText(s.area || '', 128, 104);
    sc.fillText(s.weather || '', 128, 132);
    this.screenTex.needsUpdate = true;
  }
}
