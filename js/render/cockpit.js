// Per-vehicle interiors. The body shell itself (seen from inside through the
// model's inner-shell mesh) gives exact pillars, roof lining and door tops, so
// nothing here has to guess where the body is. This file adds what differs
// per vehicle: dashboard, instrument cluster (canvas dial faces with mesh
// needles driven by NeedleDamper), steering wheel, seats, console, levers and
// extras (rally roll cage, truck bunk). The windscreen rain layer is cast onto
// the real glass, and the wipers sweep that same surface.
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial, NOISE_GLSL } from './shaders.js';
import { rbox, capsuleX, cylX, cylZ, bake } from './vehicleCore.js';
import { NeedleDamper, needleAngle, tachRange, DIAL_START, DIAL_SWEEP } from './gauge.js';
import { clamp, lerp } from '../util.js';

const fa = (s) => String(s).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const WIPE_BINS = 64;
const TH0 = 0.07, TH1 = 1.78;

// ------------------------------------------------------------ interior specs
// eye: camera position; dash: driver-facing face z, top y, width; cluster: centre + style;
// wheel: centre, tilt (rad from vertical), radius, style; seat: hip point.
export const INTERIOR = {
  supercar: {
    eye: [0.35, 0.4, -0.46], hood: [0, 0.33, 0.95], speedMax: [340, 200], theme: 'modern', trim: 0x2f7bff,
    dash: { z: 0.22, top: 0.24, low: -0.06, width: 1.5, depth: 0.55 }, cluster: { style: 'twin', pos: [0.36, 0.15, 0.205], tilt: -0.34, hood: true },
    wheel: { pos: [0.36, 0.015, 0.0], tilt: -0.4, R: 0.155, style: 'd' }, seat: { x: 0.37, y: -0.2, z: -0.56, style: 'sport' },
    console: { w: 0.24, h: 0.3, z0: 0.15, z1: -0.75, y: -0.12 }, shifter: 'paddle', door: 0.7,
  },
  rally: {
    eye: [0.36, 0.62, -0.28], hood: [0, 0.62, 0.98], speedMax: [240, 160], theme: 'race', trim: 0xffb020,
    dash: { z: 0.36, top: 0.41, low: 0.05, width: 1.48, depth: 0.55 }, cluster: { style: 'single', pos: [0.36, 0.37, 0.335], tilt: -0.3, hood: true },
    wheel: { pos: [0.36, 0.28, 0.02], tilt: -0.32, R: 0.17, style: 'rally' }, seat: { x: 0.37, y: -0.02, z: -0.44, style: 'bucket' },
    console: { w: 0.26, h: 0.28, z0: 0.3, z1: -0.6, y: 0.06 }, shifter: 'sequential', door: 0.68, cage: true,
  },
  muscle: {
    eye: [0.38, 0.52, -0.55], hood: [0, 0.46, 0.75], speedMax: [280, 180], theme: 'classic', trim: 0xc9a24a,
    dash: { z: 0.3, top: 0.32, low: 0.0, width: 1.6, depth: 0.45 }, cluster: { style: 'classic', pos: [0.38, 0.25, 0.29], tilt: -0.05 },
    wheel: { pos: [0.38, 0.18, -0.02], tilt: -0.32, R: 0.2, style: 'wood' }, seat: { x: 0.38, y: -0.14, z: -0.64, style: 'classic' },
    console: { w: 0.26, h: 0.26, z0: 0.25, z1: -0.7, y: -0.08 }, shifter: 'hpattern', door: 0.74,
  },
  suv: {
    eye: [0.4, 0.83, -0.27], hood: [0, 0.78, 1.0], speedMax: [260, 160], theme: 'digital', trim: 0x2ec4b6,
    dash: { z: 0.4, top: 0.52, low: 0.12, width: 1.66, depth: 0.55 }, cluster: { style: 'digital', pos: [0.4, 0.525, 0.385], tilt: -0.28, hood: true },
    wheel: { pos: [0.4, 0.4, 0.08], tilt: -0.38, R: 0.19, style: 'suv' }, seat: { x: 0.4, y: 0.1, z: -0.48, style: 'comfort' },
    console: { w: 0.32, h: 0.34, z0: 0.35, z1: -0.7, y: 0.12 }, shifter: 'selector', door: 0.84,
  },
  // v6.3 drift coupe: low seat, deep bucket, small 3-spoke wheel, centre tacho, H-pattern + tall hydro handbrake
  coupe: {
    eye: [0.36, 0.42, -0.5], hood: [0, 0.36, 0.85], speedMax: [300, 180], theme: 'jdm', trim: 0xd8202a,
    dash: { z: 0.26, top: 0.27, low: -0.04, width: 1.46, depth: 0.5 }, cluster: { style: 'single', pos: [0.36, 0.2, 0.245], tilt: -0.3, hood: true },
    wheel: { pos: [0.36, 0.1, -0.04], tilt: -0.36, R: 0.165, style: 'rally' }, seat: { x: 0.36, y: -0.18, z: -0.6, style: 'bucket' },
    console: { w: 0.24, h: 0.26, z0: 0.2, z1: -0.7, y: -0.1 }, shifter: 'hpattern', door: 0.7,
  },
  // v6.3 sports sedan: executive cabin, wide digital binnacle, thick sport wheel, selector
  sedan: {
    eye: [0.38, 0.56, -0.38], hood: [0, 0.46, 1.0], speedMax: [300, 180], theme: 'exec', trim: 0x9fb4d6,
    dash: { z: 0.36, top: 0.38, low: 0.02, width: 1.6, depth: 0.55 }, cluster: { style: 'digital', pos: [0.38, 0.33, 0.35], tilt: -0.25, hood: true },
    wheel: { pos: [0.38, 0.22, 0.06], tilt: -0.38, R: 0.18, style: 'd' }, seat: { x: 0.38, y: -0.08, z: -0.5, style: 'sport' },
    console: { w: 0.3, h: 0.3, z0: 0.32, z1: -0.7, y: 0.0 }, shifter: 'selector', door: 0.78,
  },
  // v6.3 hot hatch: upright seat, twin dials in a cowl, red stitching, short H-pattern
  hatch: {
    eye: [0.36, 0.62, -0.25], hood: [0, 0.55, 1.05], speedMax: [260, 160], theme: 'hatch', trim: 0xd8202a,
    dash: { z: 0.5, top: 0.44, low: 0.08, width: 1.5, depth: 0.55 }, cluster: { style: 'twin', pos: [0.36, 0.38, 0.475], tilt: -0.3, hood: true },
    wheel: { pos: [0.36, 0.28, 0.17], tilt: -0.36, R: 0.17, style: 'd' }, seat: { x: 0.36, y: 0.02, z: -0.42, style: 'bucket' },
    console: { w: 0.24, h: 0.28, z0: 0.45, z1: -0.55, y: 0.06 }, shifter: 'hpattern', door: 0.72,
  },
  // v6.3 pickup: high seat, big chunky wheel, wide dash with a classic-digital mix, column-style selector
  pickup: {
    eye: [0.44, 0.92, -0.2], hood: [0, 0.82, 1.3], speedMax: [220, 140], theme: 'utility', trim: 0xf5a623,
    dash: { z: 0.66, top: 0.62, low: 0.2, width: 1.78, depth: 0.6 }, cluster: { style: 'classic', pos: [0.44, 0.56, 0.63], tilt: -0.2, hood: true },
    wheel: { pos: [0.44, 0.48, 0.3], tilt: -0.42, R: 0.2, style: 'suv' }, seat: { x: 0.44, y: 0.22, z: -0.42, style: 'comfort' },
    console: { w: 0.36, h: 0.36, z0: 0.6, z1: -0.7, y: 0.2 }, shifter: 'selector', door: 0.92,
  },
  // v6.3 grand tourer: low wrap-around cabin, twin dials with ivory faces, leather and paddles
  gt: {
    eye: [0.36, 0.36, -0.78], hood: [0, 0.3, 0.5], speedMax: [340, 200], theme: 'luxury', trim: 0xc9a24a,
    dash: { z: -0.04, top: 0.22, low: -0.08, width: 1.5, depth: 0.5 }, cluster: { style: 'twin', pos: [0.36, 0.15, -0.065], tilt: -0.3, hood: true },
    wheel: { pos: [0.36, 0.05, -0.28], tilt: -0.38, R: 0.17, style: 'd' }, seat: { x: 0.36, y: -0.22, z: -0.88, style: 'sport' },
    console: { w: 0.26, h: 0.3, z0: -0.1, z1: -1.05, y: -0.12 }, shifter: 'paddle', door: 0.7,
  },
  truck: {
    eye: [0.58, 1.22, 2.2], hood: [0, 1.95, 3.25], speedMax: [140, 90], theme: 'truck', trim: 0xffa31a,
    dash: { z: 2.74, top: 0.84, low: 0.3, width: 2.3, depth: 0.32 }, cluster: { style: 'truck', pos: [0.58, 0.94, 2.74], tilt: -0.62, hood: true },
    wheel: { pos: [0.58, 0.76, 2.47], tilt: -1.05, R: 0.24, style: 'truck' }, seat: { x: 0.58, y: 0.6, z: 1.95, style: 'truck' },
    console: null, shifter: 'truck', door: 1.18, bunk: true, look: 0.05,
  },
};

// ------------------------------------------------------------ dial faces
const THEMES = {
  modern: { face0: '#141922', face1: '#06070a', tick: '#eef2f7', num: '#f4f7fb', red: '#e3182b', accent: 'rgba(60,140,255,0.55)', label: '#8fa2bd', bezel: true, needle: 0xff6a1f },
  race: { face0: '#f4f4f2', face1: '#d9dadb', tick: '#111', num: '#111', red: '#d8202a', accent: 'rgba(255,176,32,0.9)', label: '#333', bezel: false, needle: 0xd8202a },
  classic: { face0: '#efe6cf', face1: '#d8ccaa', tick: '#1a1a1a', num: '#1a1a1a', red: '#b3121f', accent: 'rgba(120,90,40,0.5)', label: '#4a3a20', bezel: true, needle: 0xc0291c, serif: true },
  digital: { face0: '#071318', face1: '#020608', tick: '#7fe9df', num: '#d9fffb', red: '#ff5a5f', accent: 'rgba(46,196,182,0.8)', label: '#5fb8af', bezel: false, needle: 0x2ef2dd },
  jdm: { face0: '#0d0f12', face1: '#030405', tick: '#f3f3f3', num: '#ffffff', red: '#e3182b', accent: 'rgba(216,32,42,0.75)', label: '#c9cdd3', bezel: true, needle: 0xff2a1f },
  exec: { face0: '#0a0d14', face1: '#020306', tick: '#dfe7f5', num: '#eef3fb', red: '#ff4b55', accent: 'rgba(120,160,230,0.7)', label: '#8d9bb4', bezel: false, needle: 0xff6a3a },
  hatch: { face0: '#111317', face1: '#040506', tick: '#f2f2f2', num: '#ffffff', red: '#ff2a35', accent: 'rgba(255,42,53,0.7)', label: '#b4b9c1', bezel: true, needle: 0xff2a35 },
  utility: { face0: '#14161a', face1: '#07080a', tick: '#f2f2f2', num: '#f2f2f2', red: '#e3182b', accent: 'rgba(245,166,35,0.75)', label: '#b9bec6', bezel: true, needle: 0xf5a623 },
  luxury: { face0: '#efe9dc', face1: '#d6cdb8', tick: '#1b1b1b', num: '#1b1b1b', red: '#b3121f', accent: 'rgba(201,162,74,0.7)', label: '#5a4a30', bezel: true, needle: 0xc0291c },
  truck: { face0: '#101214', face1: '#050607', tick: '#f2f2f2', num: '#f2f2f2', red: '#e3182b', accent: 'rgba(255,163,26,0.7)', label: '#a9b0b8', bezel: true, needle: 0xffa31a },
};
function drawDial(ctx, size, o) {
  const { max, step, minor, red, label, font, isFa, theme: T, brand } = o;
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  const g = ctx.createRadialGradient(c, c * 0.75, size * 0.05, c, c, c);
  g.addColorStop(0, T.face0); g.addColorStop(0.85, T.face1); g.addColorStop(1, T.face1);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, c - 2, 0, Math.PI * 2); ctx.fill();
  if (T.bezel) {
    const bz = ctx.createLinearGradient(0, 0, 0, size);
    bz.addColorStop(0, '#d9dde3'); bz.addColorStop(0.5, '#5d636b'); bz.addColorStop(1, '#b7bcc4');
    ctx.lineWidth = size * 0.022; ctx.strokeStyle = bz;
    ctx.beginPath(); ctx.arc(c, c, c - size * 0.014, 0, Math.PI * 2); ctx.stroke();
  }
  const ang = (v) => DIAL_START - (v / max) * DIAL_SWEEP;
  const pt = (a, r) => [c + Math.cos(a) * r, c - Math.sin(a) * r];
  ctx.strokeStyle = T.accent; ctx.lineWidth = size * (o.theme === THEMES.digital ? 0.02 : 0.006);
  ctx.beginPath(); ctx.arc(c, c, c * 0.93, -ang(0), -ang(max)); ctx.stroke();
  if (red !== undefined) {
    ctx.strokeStyle = T.red; ctx.lineWidth = size * 0.05;
    ctx.beginPath(); ctx.arc(c, c, c * 0.835, -ang(red), -ang(max), false); ctx.stroke();
  }
  const F = T.serif ? `Georgia, ${font}` : font;
  ctx.strokeStyle = T.tick; ctx.globalAlpha = 0.55; ctx.lineWidth = size * 0.0025;
  for (let v = minor / 2; v < max; v += minor) {
    const [x0, y0] = pt(ang(v), c * 0.845), [x1, y1] = pt(ang(v), c * 0.88);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (let v = 0; v <= max + 1e-6; v += minor) {
    const major = Math.abs(v / step - Math.round(v / step)) < 1e-6;
    const mid = !major && Math.abs((v * 2) / step - Math.round((v * 2) / step)) < 1e-6;
    const a = ang(v);
    const [x0, y0] = pt(a, c * (major ? 0.73 : mid ? 0.78 : 0.81));
    const [x1, y1] = pt(a, c * 0.88);
    ctx.strokeStyle = red !== undefined && v >= red ? T.red : T.tick;
    ctx.lineWidth = size * (major ? 0.014 : mid ? 0.008 : 0.004);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    if (major) {
      const [tx, ty] = pt(a, c * 0.6);
      const txt = String(Math.round(o.div ? v / o.div : v));
      ctx.fillStyle = red !== undefined && v >= red ? T.red : T.num;
      ctx.font = `700 ${Math.round(size * (txt.length > 2 ? 0.068 : 0.085))}px ${F}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(isFa ? fa(txt) : txt, tx, ty);
    }
  }
  ctx.fillStyle = T.label;
  ctx.font = `600 ${Math.round(size * 0.045)}px ${F}`;
  ctx.textAlign = 'center';
  ctx.fillText(label, c, c * 0.66);
  if (brand) { ctx.font = `800 ${Math.round(size * 0.035)}px ${F}`; ctx.fillText(brand, c, c * 1.62); }
}
function smallGauge(ctx, x, y, r, frac, label, T, font) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = T.face1; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#9a9a9a'; ctx.lineWidth = r * 0.08; ctx.stroke();
  ctx.strokeStyle = T.tick; ctx.lineWidth = r * 0.05;
  for (let k = 0; k <= 4; k++) { const a = Math.PI * (1.15 - k * 0.325); ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.62, -Math.sin(a) * r * 0.62); ctx.lineTo(Math.cos(a) * r * 0.82, -Math.sin(a) * r * 0.82); ctx.stroke(); }
  const a = Math.PI * (1.15 - clamp(frac, 0, 1) * 1.3);
  ctx.strokeStyle = '#c0291c'; ctx.lineWidth = r * 0.09; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * 0.78, -Math.sin(a) * r * 0.78); ctx.stroke();
  ctx.fillStyle = T.label; ctx.font = `700 ${Math.round(r * 0.32)}px ${font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, 0, r * 0.42);
  ctx.restore();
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

// v6 windscreen water (ideas from the minus-34 rally reference: glass-plane
// coordinates, a per-angle "last wiped" history for each blade, drops that
// build up again after a pass, a short-lived smear following the rubber with
// fine radial streak lines, beads left at the edges of the swept arcs).
// q = (x, s): car-space x and arc length up the glass from its foot.
const RAIN_VERT = 'varying vec2 vQ; varying vec3 vViewPosition; void main(){ vQ = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vViewPosition = mv.xyz; gl_Position = projectionMatrix * mv; }';
const RAIN_FRAG = /* glsl */ `
uniform float uRainW, uTimeW, uSpeedW, uLightW, uNightW, uTintW; uniform float uWipe[${WIPE_BINS * 2}];
uniform vec2 uPiv0, uPiv1; uniform vec2 uR0, uR1; uniform vec3 uSkyW, uGroundW;
varying vec2 vQ; varying vec3 vViewPosition;
${NOISE_GLSL}
// last time a blade passed this point (-1e5: never; outside its arc)
float lastWipe(vec2 q, vec2 piv, vec2 rr, int w, out float edge){
  vec2 rel = q - piv; float r = length(rel);
  float th = atan(rel.y, -rel.x);
  edge = 0.0;
  if (r < rr.x - 0.03 || r > rr.y + 0.03 || th < ${TH0.toFixed(3)} - 0.06 || th > ${TH1.toFixed(3)} + 0.06) return -1e5;
  // edges of the swept arc collect a band of beads (outer stop, tip, inner end)
  edge = max(max(smoothstep(0.03, 0.0, abs(r - rr.y)), smoothstep(0.025, 0.0, abs(r - rr.x))), smoothstep(0.05, 0.0, abs(th - ${TH1.toFixed(3)})) * step(rr.x, r) * step(r, rr.y));
  if (r < rr.x || r > rr.y || th < ${TH0.toFixed(3)} || th > ${TH1.toFixed(3)}) return -1e5;
  int b = int(clamp((th - ${TH0.toFixed(3)}) / ${(TH1 - TH0).toFixed(3)} * ${WIPE_BINS.toFixed(1)}, 0.0, ${(WIPE_BINS - 1).toFixed(1)}));
  return uWipe[w * ${WIPE_BINS} + b];
}
// streak lines left by the rubber: fine arcs (constant radius) with a broken, uneven load
float streaks(vec2 q, vec2 piv, float seed){
  vec2 rel = q - piv; float r = length(rel); float th = atan(rel.y, -rel.x);
  float lines = vnoise(vec2(r * 820.0, seed)) * 0.6 + vnoise(vec2(r * 260.0, seed + 3.0)) * 0.4;
  float broken = smoothstep(0.35, 0.75, vnoise(vec2(th * 9.0 + seed, r * 30.0)));
  return smoothstep(0.55, 0.85, lines) * (0.35 + 0.65 * broken);
}
void main(){
  vec2 q = vQ;
  float e0, e1;
  float w0 = lastWipe(q, uPiv0, uR0, 0, e0), w1 = lastWipe(q, uPiv1, uR1, 1, e1);
  float lw = max(w0, w1);
  float age = uTimeW - lw;
  float edge = max(e0, e1);
  float light = uLightW * (1.0 - 0.7 * uNightW);
  vec3 sky = uSkyW * light, gnd = uGroundW * light;
  vec4 acc = vec4(0.0);
  // ---- drops: three sizes; each cell's drop lands at its own time after the last pass
  float fill = 4.5 / max(uRainW, 0.05); // seconds for the glass to fill up again after a pass
  for (int l = 0; l < 3; l++) {
    float sc = l == 0 ? 0.011 : l == 1 ? 0.021 : 0.038;
    float fl = float(l);
    // big drops creep up the glass with the airflow once the car is moving
    float creep = l == 2 ? uTimeW * clamp(uSpeedW - 8.0, 0.0, 30.0) * 0.0012 : 0.0;
    vec2 qq = q + vec2(0.0, -creep);
    vec2 cell = floor(qq / sc), f = fract(qq / sc) - 0.5;
    float h = dhash12(cell + fl * 31.7);
    float tLand = h * h * fill * (1.0 + fl * 0.6) + 0.15;
    float dens = l == 0 ? 0.5 : l == 1 ? 0.42 : 0.2;
    if (dhash12(cell + 5.1 + fl) > dens + edge * 0.5) continue;
    if (age < tLand) continue;
    vec2 o = (vec2(dhash12(cell + 3.3), dhash12(cell + 7.7)) - 0.5) * 0.5;
    float grow = clamp((age - tLand) / (fill * 1.5), 0.0, 1.0);
    float rad = (0.16 + 0.2 * dhash12(cell + 11.0)) * (0.7 + 0.3 * grow) * (1.0 + edge * 0.4);
    vec2 d = (f - o) / rad;
    d.x *= 1.0 + 0.25 * (dhash12(cell + 2.0) - 0.5);
    if (l == 2) d.y *= 1.0 - 0.35 * clamp(uSpeedW / 30.0, 0.0, 1.0) * sign(d.y) ;
    float r2 = dot(d, d);
    if (r2 >= 1.0) continue;
    // a water lens: shows the world upside down (sky at its bottom, ground at its top),
    // dark meniscus at the rim, a small specular glint
    float nz = sqrt(1.0 - r2);
    vec3 lens = mix(gnd, sky, smoothstep(0.6, -0.6, d.y));
    float rim = smoothstep(0.55, 1.0, sqrt(r2));
    vec3 c = lens * (0.85 + 0.3 * nz) * (1.0 - 0.45 * rim);
    float spec = pow(max(0.0, dot(normalize(vec3(d * 0.9, nz)), normalize(vec3(-0.35, 0.55, 0.75)))), 40.0);
    c += vec3(1.0) * spec * (0.9 * light + 0.15);
    float a = (0.2 + 0.42 * rim) * smoothstep(1.0, 0.86, sqrt(r2)) * (l == 0 ? 0.7 : 1.0);
    acc.rgb = mix(acc.rgb, c, a); acc.a = max(acc.a, a);
  }
  // ---- smear behind the rubber: bright fresh film, then fine streak arcs that fade
  if (lw > -1e4) {
    float st = max(w0 > -1e4 ? streaks(q, uPiv0, 1.0) : 0.0, w1 > -1e4 ? streaks(q, uPiv1, 7.0) : 0.0);
    float fresh = exp(-age * 5.0);
    float smear = fresh * 0.13 + exp(-age * 0.9) * st * 0.14 + st * 0.03;
    smear *= smoothstep(0.0, 0.15, uRainW + 0.1 * st);
    vec3 sc2 = mix(sky, vec3(0.85), 0.3) * (0.5 + 0.7 * fresh);
    acc.rgb = mix(acc.rgb, sc2, smear * (1.0 - acc.a)); acc.a = max(acc.a, smear);
  }
  // ---- a thin general water film where nothing wipes (veils contrast a little)
  float film = (lw < -1e4 ? 0.06 : 0.02) * uRainW;
  acc.rgb = mix(acc.rgb, sky * 0.9, film * (1.0 - acc.a)); acc.a = max(acc.a, film);
  acc.a *= smoothstep(0.0, 0.04, uRainW + 0.02 * edge);
  gl_FragColor = acc;
}`;

// ------------------------------------------------------------ cockpit
export class Cockpit {
  constructor(renderer, model) {
    this.renderer = renderer;
    this.model = model;
    this.id = model.id;
    const I = this.I = INTERIOR[this.id];
    this.eye = new THREE.Vector3(...I.eye);
    this.root = new THREE.Group();
    this.root.visible = false;
    this.font = 'Vazirmatn, system-ui, sans-serif';
    this.p = model.p;
    this.tach = tachRange(this.p);
    const P = (opt, key, extra = {}) => patchMaterial(new THREE.MeshStandardMaterial(opt), extra, key);
    const trimC = new THREE.Color(I.trim);
    const M = this.mats = {
      dash: P({ color: I.theme === 'classic' ? 0x2a1d14 : I.theme === 'truck' ? 0x2b2d30 : 0x17181b, roughness: 0.86, metalness: 0.02 }, 'idash', {
        vertexPars: 'varying vec3 vOP;', vertexMain: 'vOP = position;', fragPars: 'varying vec3 vOP;',
        colorFrag: 'float dg = vnoise(vOP.xz * 400.0 + vOP.y * 150.0); diffuseColor.rgb *= 0.9 + 0.12 * dg;',
        normalFrag: 'float gf = 1.0 - smoothstep(0.5, 1.6, length(vViewPosition)); normal = normalize(normal + gf * 0.11 * vec3(vnoise(vOP.xz * 700.0) - 0.5, vnoise(vOP.zy * 700.0 + 7.0) - 0.5, 0.0));',
        roughFrag: 'roughnessFactor *= 0.92 + 0.12 * dg;',
      }),
      leather: P({ color: I.theme === 'classic' ? 0x3a1a14 : I.theme === 'truck' ? 0x34363a : 0x1e1d1f, roughness: 0.62 }, 'ileather', {
        vertexPars: 'varying vec3 vOP;', vertexMain: 'vOP = position;', fragPars: 'varying vec3 vOP;',
        // grain + v6 perforation (tiny dark dots in a staggered grid)
        normalFrag: 'float lf = 1.0 - smoothstep(0.4, 1.4, length(vViewPosition)); normal = normalize(normal + lf * 0.14 * vec3(vnoise(vOP.xy * 500.0 + vOP.z * 200.0) - 0.5, vnoise(vOP.zy * 500.0 + 3.0) - 0.5, 0.0));',
        colorFrag: 'diffuseColor.rgb *= 0.88 + 0.2 * vnoise(vOP.xy * 220.0 + vOP.z * 90.0); { vec2 pg = (vOP.xy + vOP.z * 0.7) * 260.0; pg.x += step(1.0, mod(floor(pg.y), 2.0)) * 0.5; float dd = length(fract(pg) - 0.5); diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(0.2, 0.12, dd) * (1.0 - smoothstep(0.6, 1.5, length(vViewPosition))); }',
      }),
      alc: P({ color: 0x26272b, roughness: 0.97 }, 'ialc'),
      carbon: P({ color: 0x101114, roughness: 0.25, metalness: 0.45 }, 'icarbon', {
        vertexPars: 'varying vec2 vUv2;', vertexMain: 'vUv2 = position.xz * 70.0 + position.y * 70.0;', fragPars: 'varying vec2 vUv2;',
        colorFrag: 'float cw = step(0.5, fract(vUv2.x + step(0.5, fract(vUv2.y)) * 0.5)); diffuseColor.rgb *= 0.65 + 0.7 * cw;',
      }),
      metal: P({ color: 0x9aa0a8, roughness: 0.25, metalness: 0.95 }, 'imetal'),
      gloss: P({ color: 0x050506, roughness: 0.12, metalness: 0.3 }, 'igloss'),
      wood: P({ color: 0x6b3a1c, roughness: 0.35, metalness: 0.0 }, 'iwood', {
        vertexPars: 'varying vec3 vOP;', vertexMain: 'vOP = position;', fragPars: 'varying vec3 vOP;',
        colorFrag: 'float wq = vOP.y * 260.0 + vOP.z * 90.0 + vnoise(vOP.xz * 9.0) * 5.0 + vnoise(vOP.xy * 60.0) * 0.8; float wl = smoothstep(0.0, 0.5, abs(fract(wq) - 0.5)); diffuseColor.rgb *= 0.72 + 0.2 * wl + 0.16 * vnoise(vOP.xz * 4.0 + vOP.y * 2.0);',
        roughFrag: 'roughnessFactor = 0.22 + 0.12 * (1.0 - wl);',
      }),
      cage: P({ color: 0xd8dade, roughness: 0.35, metalness: 0.6 }, 'icage'),
      fabric: P({ color: 0x232428, roughness: 1.0 }, 'ifabric'),
      stitch: new THREE.MeshStandardMaterial({ color: trimC, roughness: 0.6, emissive: trimC.clone().multiplyScalar(0.25), emissiveIntensity: 0.4 }),
      accent: new THREE.MeshStandardMaterial({ color: trimC, roughness: 0.5, metalness: 0.3 }),
      // v6: dashed stitching thread (alpha-tested dash texture along the seam)
      thread: (() => {
        const cv = document.createElement('canvas'); cv.width = 64; cv.height = 4;
        const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, 40, 4);
        const tx = new THREE.CanvasTexture(cv); tx.wrapS = THREE.RepeatWrapping; tx.repeat.set(220, 1);
        return new THREE.MeshStandardMaterial({ color: I.theme === 'classic' ? 0xd9c9a4 : trimC, alphaMap: tx, alphaTest: 0.5, roughness: 0.8 });
      })(),
      // faint tint where the glass is (from inside): no reflections, so no glare at night
      tint: new THREE.MeshBasicMaterial({ color: 0x0a0f14, transparent: true, opacity: 0.07, depthWrite: false }),
    };
    // v6: the cabin is shaded by the roof: soft materials take less of the open-sky
    // environment light (sky-blue sheen on arm rests / door tops read as a bright strip)
    for (const k of ['dash', 'leather', 'alc', 'fabric', 'wood']) M[k].envMapIntensity = 0.45;
    M.carbon.envMapIntensity = 0.7;
    this.static = new THREE.Group(); this.root.add(this.static);
    this.add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, parent = this.static) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m;
    };
    this.buildDash();
    this.buildCluster();
    this.buildWheel();
    this.buildSeats();
    this.buildConsole();
    if (I.cage) this.buildCage();
    if (this.id === 'truck') this.buildTruckCab();
    this.buildDetails();
    this.tuckShell();
    this.buildGlass();
    this.buildMirror();
    bake(this.static);
    this.lastDisp = 0; this.lang = 'en'; this.units = 'kmh';
    this.trip = 0;
    this.redraw('en', 'kmh');
  }

  // ---------------------------------------------------------------- dashboard
  buildDash() {
    const I = this.I, D = I.dash, M = this.mats, add = this.add;
    const W = D.width, cx = this.id === 'truck' ? 0 : 0;
    // profile in (z, y): driver face at D.z, rising to the top, running forward under the glass
    const shape = new THREE.Shape();
    const z0 = D.z, z1 = D.z + D.depth;
    shape.moveTo(z1, D.low - 0.05); shape.lineTo(z1, D.top - 0.03); shape.quadraticCurveTo(lerp(z0, z1, 0.4), D.top + 0.02, z0 + 0.05, D.top);
    shape.quadraticCurveTo(z0 - 0.01, D.top - 0.03, z0, D.top - 0.12); shape.quadraticCurveTo(z0 - 0.01, (D.top + D.low) / 2, z0 + 0.03, D.low); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: W, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.015, bevelSegments: 3, curveSegments: 12, steps: 20 });
    geo.translate(0, 0, -W / 2); geo.rotateY(-Math.PI / 2);
    // shape x -> z after the rotation; keep the dash under the windscreen (trim its top to the glass)
    const p = geo.attributes.position;
    const glassY = this.glassYAt.bind(this);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      // bow the face (centre further forward)
      p.setZ(i, z + 0.05 * (1 - Math.pow(x / (W / 2), 2)) * (this.id === 'truck' ? 0.3 : 1));
      const gy = glassY(x, p.getZ(i));
      if (gy !== null && p.getY(i) > gy - 0.02) p.setY(i, gy - 0.02);
    }
    geo.computeVertexNormals();
    add(geo, I.theme === 'race' ? M.fabric : M.dash, cx, 0, 0);
    // trim strip along the face
    const trimMat = I.theme === 'classic' ? M.wood : I.theme === 'race' ? M.carbon : M.carbon;
    add(new THREE.BoxGeometry(W * 0.9, 0.04, 0.012), trimMat, cx, D.top - 0.09, D.z + 0.03);
    for (const y of [D.top - 0.065, D.top - 0.115]) add(new THREE.BoxGeometry(W * 0.92, 0.004, 0.004), M.stitch, cx, y, D.z + 0.022);
    // vents
    const vents = this.id === 'truck' ? [-0.95, -0.25, 0.25, 0.95] : [-W * 0.38, -0.1, 0.1, W * 0.4];
    for (const x of vents) {
      if (Math.abs(x - I.cluster.pos[0]) < 0.16) continue;
      this.vent(x, D.top - 0.17, D.z + 0.016, I.theme === 'classic');
    }
    // infotainment / centre stack
    this.screenCanvas = document.createElement('canvas'); this.screenCanvas.width = 256; this.screenCanvas.height = 160;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas); this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.screenMat = new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false });
    const sx = this.id === 'truck' ? 0.0 : -0.02;
    const big = this.id === 'suv' ? 1.5 : this.id === 'muscle' ? 0 : 1;
    if (big) {
      const sw = 0.2 * big, sh = 0.125 * big;
      const sy = this.id === 'suv' ? D.top + 0.07 : D.top - 0.05, sz = this.id === 'suv' ? D.z + 0.06 : D.z + 0.0;
      const tilt = this.id === 'suv' ? -0.18 : -0.3;
      const scr = new THREE.Group(); scr.position.set(sx, sy, sz); scr.rotation.set(tilt, 0, 0); this.static.add(scr);
      add(rbox(sw + 0.016, sh + 0.016, 0.014, 0.006), M.gloss, 0, 0, 0.004, 0, 0, 0, scr);
      const pl = add(new THREE.PlaneGeometry(sw, sh), this.screenMat, 0, 0, -0.0045, 0, Math.PI, 0, scr);
      pl.userData.keep = true;
    } else {
      // classic radio with chrome knobs
      add(rbox(0.22, 0.06, 0.03, 0.01), M.metal, sx, D.top - 0.17, D.z + 0.0);
      add(new THREE.PlaneGeometry(0.12, 0.03), this.screenMat, sx, D.top - 0.17, D.z - 0.016, 0, Math.PI, 0).userData.keep = true;
      for (const s of [1, -1]) add(cylZ(0.012, 0.012, 0.02, 12), M.metal, sx + s * 0.085, D.top - 0.17, D.z - 0.02);
    }
    this.hazardMat = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2a2a, emissiveIntensity: 0.1 });
    const hz = add(new THREE.BoxGeometry(0.03, 0.018, 0.01), this.hazardMat, sx, D.top - 0.235, D.z + 0.0, -0.1);
    hz.userData.keep = true;
    // glovebox line + passenger grab handle
    add(new THREE.BoxGeometry(0.42, 0.003, 0.004), M.gloss, -I.cluster.pos[0], D.low + 0.08, D.z + 0.035);
    add(new THREE.BoxGeometry(0.14, 0.022, 0.03), M.dash, -I.cluster.pos[0], D.top - 0.05, D.z + 0.03);
  }

  // v6.1: the cockpit copy of the lower body has ledges (belt-line crease, sill top)
  // that reach a few cm inside the door cards: from the seat they showed as a
  // painted diagonal band along the door (blue on the supercar). Press every
  // vertex of the cabin section that sits inside the door plane out behind it.
  tuckShell() {
    const geo = this.model.lowerCk, I = this.I;
    if (!geo || this.id === 'truck' || geo.userData.tucked) return;
    const P = geo.attributes.position, D = I.dash, S = I.seat, out = I.door + 0.02;
    const z0 = S.z - 0.7, z1 = D.z - 0.02, y0 = S.y - 0.12, y1 = D.top + 0.03;
    let moved = 0;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), ax = Math.abs(x);
      if (z < z0 || z > z1 || y < y0 || y > y1 || ax < I.door * 0.6 || ax >= out) continue;
      P.setX(i, Math.sign(x) * out); moved++;
    }
    if (moved) { P.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere(); }
    geo.userData.tucked = true;
  }

  // v6 air vent on the dash face (faces the driver, -z): bezel, dark duct, slats, tab
  vent(x, y, z, round = false) {
    const M = this.mats, add = this.add;
    if (round) {
      add(new THREE.TorusGeometry(0.03, 0.005, 8, 24), M.metal, x, y, z - 0.004);
      add(new THREE.CircleGeometry(0.03, 20).rotateY(Math.PI), M.gloss, x, y, z + 0.002);
      for (let k = -1; k <= 1; k++) add(new THREE.BoxGeometry(0.052 - Math.abs(k) * 0.012, 0.0025, 0.006), M.metal, x, y + k * 0.013, z - 0.002);
      add(cylZ(0.005, 0.005, 0.012, 8), M.metal, x, y, z - 0.008);
      return;
    }
    const w = 0.13, h = 0.046;
    add(rbox(w + 0.012, h + 0.012, 0.012, 0.006), M.metal, x, y, z + 0.004);
    add(rbox(w, h, 0.014, 0.004), M.gloss, x, y, z + 0.002);
    for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(w - 0.006, 0.0025, 0.012), M.dash, x, y - h / 2 + 0.008 + k * (h - 0.016) / 3, z - 0.004, 0.25);
    add(rbox(0.014, 0.009, 0.01, 0.003), M.metal, x, y - 0.002, z - 0.011);
  }

  // y of the windscreen above body point (x, z), or null
  glassYAt(x, z) {
    const md = this.model;
    if (md.cab) return z > md.cab.cabF - 0.05 ? null : null;
    if (!md.roofY) return null;
    const w = md.wind;
    if (z > w.z0 + 0.02) return md.yTop(z);
    return md.roofY(z) - 0.03 - 0.06 * Math.pow(x / 0.75, 2);
  }

  // ---------------------------------------------------------------- cluster
  buildCluster() {
    const I = this.I, C = I.cluster, M = this.mats, add = this.add;
    const T = this.theme = THEMES[I.theme];
    const gg = this.gaugeGroup = new THREE.Group();
    gg.position.set(...C.pos);
    gg.rotation.set(C.tilt, Math.PI, 0);
    this.root.add(gg);
    const mk = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv; };
    this.faceMats = [];
    this.dials = [];
    const face = (kind, x, y, r, res = 1024) => {
      const cv = mk(res, res);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
      this.faceMats.push(mat);
      const m = new THREE.Mesh(new THREE.CircleGeometry(r, 64), mat); m.position.set(x, y, 0); gg.add(m);
      if (T.bezel || I.theme === 'race') { const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.002, 0.0045, 8, 48), M.metal); ring.position.set(x, y, 0.002); gg.add(ring); }
      const needle = needleMesh(r * 0.86, r * 0.093, T.needle); needle.position.set(x, y, 0.003); gg.add(needle);
      // v6: recessed dial pot + a faint curved-glass sheen over the face
      { const pot = new THREE.Mesh(cylZ(r + 0.001, r + 0.004, 0.022, 48, true), M.gloss); pot.position.set(x, y, -0.008); gg.add(pot); }
      { const gl = new THREE.Mesh(new THREE.CircleGeometry(r + 0.002, 48), this.glassSheen()); gl.position.set(x, y, 0.009); gl.renderOrder = 3; gg.add(gl); }
      const max = kind === 'tach' ? this.tach.max : 1;
      const damper = new NeedleDamper(0, kind === 'tach' ? this.tach.max : 400, kind === 'tach' ? 24 : 16);
      this.dials.push({ kind, cv, tex, needle, damper, r, max });
      return m;
    };
    const backing = (w, h, y = 0, mat = M.dash) => { const b = new THREE.Mesh(rbox(w, h, 0.02, 0.02), mat); b.position.set(0, y, -0.014); gg.add(b); };
    this.shiftLeds = [];
    const leds = (y, n = 8, sp = 0.012) => {
      const ledCols = [0x22ff66, 0x22ff66, 0x22ff66, 0xffcc00, 0xffcc00, 0xff2222, 0xff2222, 0x3b7bff];
      for (let i = 0; i < n; i++) {
        const mat = new THREE.MeshBasicMaterial({ color: 0x111111, toneMapped: false });
        const m = new THREE.Mesh(new THREE.CircleGeometry(0.0042, 12), mat);
        m.position.set((i - (n - 1) / 2) * sp, y, 0.002); gg.add(m);
        this.shiftLeds.push({ mat, on: new THREE.Color(ledCols[i]).multiplyScalar(2.5), off: new THREE.Color(0x141416) });
      }
    };
    const display = (x, y, w, h, cw = 640, ch = 560) => {
      this.dispCanvas = mk(cw, ch);
      this.dispTex = new THREE.CanvasTexture(this.dispCanvas); this.dispTex.colorSpace = THREE.SRGBColorSpace; this.dispTex.anisotropy = 8;
      this.dispMat = new THREE.MeshBasicMaterial({ map: this.dispTex, toneMapped: false });
      this.faceMats.push(this.dispMat);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.dispMat); m.position.set(x, y, 0.001); gg.add(m);
    };
    if (C.style === 'twin') {
      backing(0.5, 0.2);
      face('tach', -0.108, 0, 0.07); face('speed', 0.108, 0, 0.07);
      display(0, -0.004, 0.11, 0.096);
      leds(0.062);
    } else if (C.style === 'single') {
      backing(0.36, 0.2, 0, M.carbon);
      face('tach', -0.04, 0, 0.085);
      display(0.105, -0.01, 0.1, 0.087);
      leds(0.098, 8, 0.016);
      this.speedDigital = true;
    } else if (C.style === 'classic') {
      backing(0.52, 0.2, 0, M.wood);
      face('speed', -0.115, 0, 0.082); face('tach', 0.115, 0, 0.082);
      this.auxCanvas = mk(512, 128);
      this.auxTex = new THREE.CanvasTexture(this.auxCanvas); this.auxTex.colorSpace = THREE.SRGBColorSpace;
      const am = new THREE.MeshBasicMaterial({ map: this.auxTex, transparent: true }); this.faceMats.push(am);
      const aux = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.0375), am); aux.position.set(0, -0.06, 0.001); gg.add(aux);
    } else if (C.style === 'digital') {
      backing(0.5, 0.17, 0, M.gloss);
      face('tach', -0.15, 0, 0.068, 512); face('speed', 0.15, 0, 0.068, 512);
      display(0, 0, 0.19, 0.14, 640, 480);
    } else if (C.style === 'truck') {
      backing(0.62, 0.24);
      face('speed', -0.13, 0.0, 0.085); face('tach', 0.13, 0.0, 0.085);
      display(0, -0.01, 0.12, 0.105);
      this.auxCanvas = mk(512, 128);
      this.auxTex = new THREE.CanvasTexture(this.auxCanvas); this.auxTex.colorSpace = THREE.SRGBColorSpace;
      const am = new THREE.MeshBasicMaterial({ map: this.auxTex, transparent: true }); this.faceMats.push(am);
      const aux = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.06), am); aux.position.set(0, -0.09, 0.001); gg.add(aux);
    }
    // binnacle hood over the cluster
    if (C.hood) {
      // v4: a low, flat cowl that shades the dials without rising into the
      // driver's sightline over the dashboard
      const w = C.style === 'truck' ? 0.66 : C.style === 'single' ? 0.4 : 0.54;
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2, 0); shape.quadraticCurveTo(0, 0.034, w / 2, 0); shape.lineTo(w / 2, -0.014); shape.quadraticCurveTo(0, 0.02, -w / 2, -0.014); shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: C.style === 'truck' ? 0.07 : 0.12, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 2, curveSegments: 16 });
      const hm = new THREE.Mesh(g, I.theme === 'race' ? M.carbon : M.leather);
      // stitched lip along the cowl's front edge
      if (I.theme !== 'race') { const lp = []; for (let k = 0; k <= 24; k++) { const x = -w / 2 + 0.01 + (w - 0.02) * k / 24; lp.push(new THREE.Vector3(x, 0.034 * (1 - Math.pow(2 * x / w, 2)) * 0.98 + 0.001, (C.style === 'truck' ? 0.07 : 0.12) + 0.006)); }
        const st = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lp), 48, 0.0012, 4), M.thread); hm.add(st); }
      hm.position.set(0, (C.style === 'truck' ? 0.125 : C.style === 'single' ? 0.098 : 0.088), C.style === 'truck' ? -0.065 : -0.115);
      gg.add(hm);
    }
  }

  // v6: shared glass sheen for gauge covers (an off-centre soft highlight + rim glint)
  glassSheen() {
    if (this._sheen) return this._sheen;
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(80, 70, 10, 110, 100, 170);
    g.addColorStop(0, 'rgba(255,255,255,0.20)'); g.addColorStop(0.45, 'rgba(255,255,255,0.05)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 256, 256);
    c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 5; c.beginPath(); c.arc(128, 128, 122, Math.PI * 1.05, Math.PI * 1.55); c.stroke();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    this._sheen = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0.9 });
    return this._sheen;
  }

  // ---------------------------------------------------------------- wheel
  buildWheel() {
    const I = this.I, Wd = I.wheel, M = this.mats;
    this.wheel = new THREE.Group();
    this.wheel.position.set(...Wd.pos);
    this.wheel.rotation.set(-Wd.tilt, 0, 0); // top of the rim leans towards the dash
    this.root.add(this.wheel);
    this.wheelSpin = new THREE.Group();
    this.wheel.add(this.wheelSpin);
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = this.wheelSpin) => this.add(geo, mat, x, y, z, rx, ry, rz, parent);
    const R = Wd.R, st = Wd.style;
    const tube = st === 'wood' ? 0.011 : st === 'truck' ? 0.02 : st === 'rally' ? 0.019 : 0.0175;
    const pts = [];
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      let x = Math.cos(a) * R, y = Math.sin(a) * R;
      if (st === 'd' && y < -R * 0.73) y = -R * 0.73 + (y + R * 0.73) * 0.25;
      if (st === 'suv' && y < -R * 0.85) y = -R * 0.85 + (y + R * 0.85) * 0.4;
      pts.push(new THREE.Vector3(x, y, 0));
    }
    const rimG = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 96, tube, 10, true);
    if (st !== 'wood' && st !== 'truck') {
      const p = rimG.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), a = Math.atan2(y, x);
        const grip = Math.exp(-Math.pow(Math.min(Math.abs(a), Math.abs(Math.abs(a) - Math.PI)) / 0.35, 2)) * 0.2;
        const cx = Math.cos(a) * R, cy = Math.sin(a) * R;
        p.setX(i, cx + (x - cx) * (1 + grip)); p.setZ(i, p.getZ(i) * (1 + grip));
      }
      rimG.computeVertexNormals();
    }
    add(rimG, st === 'wood' ? M.wood : st === 'rally' ? M.alc : M.leather, 0, 0, 0);
    // v6: contrast stitching along the inner edge of the rim, both faces (dashed thread)
    if (st !== 'wood') {
      const sc = new THREE.CatmullRomCurve3(pts.map((v) => v.clone().multiplyScalar((R - tube * 0.82) / R)), true);
      for (const zs of [1, -1]) add(new THREE.TubeGeometry(sc, 160, 0.0012, 4, true), M.thread, 0, 0, zs * tube * 0.55);
    }
    // top-centre marker
    if (st !== 'wood' && st !== 'truck') { const mk = new THREE.Mesh(new THREE.TorusGeometry(R, tube + 0.0008, 8, 6, 0.12), M.accent); mk.rotation.z = Math.PI / 2 - 0.06; this.wheelSpin.add(mk); }
    // spokes
    const spoke = (a, len, w0, w1, mat, depth = 0.012, zoff = -0.016) => {
      const shape = new THREE.Shape();
      shape.moveTo(0.04, -w0); shape.lineTo(len, -w1); shape.lineTo(len, w1); shape.lineTo(0.04, w0); shape.closePath();
      const sg = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1 });
      add(sg, mat, 0, 0, zoff, 0, 0, a);
    };
    const dish = st === 'rally' ? -0.05 : 0;
    if (st === 'd') { for (const a of [0, Math.PI]) spoke(a, R - 0.012, 0.02, 0.012, M.gloss); spoke(-Math.PI / 2, R * 0.78, 0.018, 0.01, M.carbon); }
    else if (st === 'rally') { for (const a of [0, Math.PI, -Math.PI / 2]) { const sp = spoke(a, R - 0.012, 0.016, 0.01, M.metal, 0.006, -0.02); } }
    else if (st === 'wood') { for (const a of [0, Math.PI, -Math.PI / 2]) spoke(a, R - 0.008, 0.012, 0.007, M.metal, 0.004, -0.008); }
    else if (st === 'suv') { for (const a of [0.25, Math.PI - 0.25, -1.1, -Math.PI + 1.1]) spoke(a, R - 0.012, 0.024, 0.014, M.leather); }
    else if (st === 'truck') { for (const a of [0, Math.PI, -Math.PI / 2, Math.PI / 2]) spoke(a, R - 0.014, 0.02, 0.014, M.gloss, 0.01, -0.03); }
    // hub (rally: deep dish -> hub sits towards the dash)
    const hubR = st === 'suv' ? 0.075 : st === 'truck' ? 0.07 : st === 'wood' ? 0.035 : 0.058;
    add(cylZ(hubR, hubR * 1.06, 0.045, 28), st === 'wood' ? M.metal : M.leather, 0, -0.004, -0.022 + dish * 0.3);
    add(cylZ(hubR * 0.3, hubR * 0.3, 0.006, 16), M.accent, 0, -0.004, -0.046 + dish * 0.3);
    if (st === 'd' || st === 'suv' || st === 'truck') for (const s of [1, -1]) {
      const px = s * (st === 'suv' ? 0.1 : st === 'truck' ? 0.11 : 0.088), pz = st === 'truck' ? -0.036 : -0.026;
      add(rbox(0.05, 0.036, 0.008, 0.006), M.gloss, px, 0.006, pz);
      for (const [bx, by] of [[-0.012, 0.008], [0.012, 0.008], [-0.012, -0.008], [0.012, -0.008]]) add(rbox(0.016, 0.011, 0.005, 0.003), M.dash, px + bx, 0.006 + by, pz - 0.005);
      add(cylZ(0.0035, 0.0035, 0.004, 8), M.accent, px + s * 0.019, 0.019, pz - 0.004);
    }
    bake(this.wheelSpin);
    // column + shroud; paddles / stalks stay put
    const colLen = st === 'truck' ? 0.3 : 0.16;
    this.add(cylZ(0.035, 0.05, colLen, 14), M.dash, 0, 0, colLen / 2 + 0.02, 0, 0, 0, this.wheel);
    this.add(rbox(0.13, 0.08, 0.12, 0.03), M.dash, 0, -0.01, 0.1, 0, 0, 0, this.wheel);
    if (I.shifter === 'paddle') for (const s of [1, -1]) this.add(new THREE.BoxGeometry(0.04, 0.085, 0.006), M.carbon, s * 0.15, 0.035, 0.03, 0, 0, s * 0.2, this.wheel);
    this.indStalk = new THREE.Group(); this.indStalk.position.set(0.065, 0.02, 0.08); this.wheel.add(this.indStalk);
    this.add(cylX(0.006, 0.008, 0.12, 8), M.gloss, 0.06, 0, 0, 0, 0, 0, this.indStalk);
    this.wipStalk = new THREE.Group(); this.wipStalk.position.set(-0.065, 0.02, 0.08); this.wheel.add(this.wipStalk);
    this.add(cylX(0.006, 0.008, 0.12, 8), M.gloss, -0.06, 0, 0, 0, 0, 0, this.wipStalk);
  }

  // ---------------------------------------------------------------- seats
  buildSeats() {
    const I = this.I, S = I.seat, M = this.mats, add = this.add;
    const st = S.style;
    const sides = this.id === 'truck' ? [S.x, -S.x] : [S.x, -S.x];
    for (const x of sides) {
      const g = new THREE.Group(); g.position.set(x, S.y, S.z); this.static.add(g);
      const w = st === 'truck' ? 0.56 : st === 'comfort' ? 0.52 : st === 'classic' ? 0.54 : 0.48;
      const main = st === 'bucket' ? M.alc : st === 'sport' ? M.alc : M.leather;
      add(rbox(w, 0.12, 0.5, 0.04), M.leather, 0, 0, 0.02, 0, 0, 0, g);
      const backH = st === 'classic' ? 0.55 : st === 'bucket' ? 0.78 : 0.68;
      const back = new THREE.Group(); back.position.set(0, 0.05, -0.24); back.rotation.x = -0.2; g.add(back);
      add(rbox(w - 0.04, backH, 0.12, 0.05), main, 0, backH / 2, 0, 0, 0, 0, back);
      for (const b of [-1, 1]) add(rbox(0.07, backH * 0.85, 0.17, 0.03), M.leather, b * (w / 2 - 0.02), backH * 0.45, 0.02, 0, 0, b * (st === 'bucket' ? 0.25 : 0.12), back);
      add(new THREE.BoxGeometry(0.003, backH * 0.9, 0.003), M.stitch, 0, backH / 2, 0.062, 0, 0, 0, back);
      if (st === 'bucket') {
        // harness: shoulder belts + lap belt
        for (const b of [-1, 1]) add(new THREE.BoxGeometry(0.045, backH * 0.75, 0.006), M.accent, b * 0.09, backH * 0.6, 0.07, 0.05, 0, 0, back);
        add(new THREE.BoxGeometry(0.06, 0.06, 0.02), M.metal, 0, backH * 0.25, 0.08, 0, 0, 0, back);
        add(rbox(w - 0.1, 0.06, 0.05, 0.02), M.leather, 0, backH - 0.03, 0.09, 0, 0, 0, back);
      } else if (st !== 'classic') {
        // headrest on posts
        add(rbox(0.25, 0.15, 0.09, 0.04), main, 0, backH + 0.11, 0.01, 0, 0, 0, back);
        for (const b of [-1, 1]) add(new THREE.CylinderGeometry(0.006, 0.006, 0.08, 6), M.metal, b * 0.07, backH + 0.02, 0.0, 0, 0, 0, back);
      }
      if (st === 'truck') for (const b of [-1, 1]) add(rbox(0.06, 0.05, 0.36, 0.02), M.leather, b * 0.32, 0.2, -0.02, 0, 0, 0, g);
      // seat rails / base
      add(new THREE.BoxGeometry(w * 0.8, st === 'truck' ? 0.4 : 0.06, 0.4), M.gloss, 0, st === 'truck' ? -0.26 : -0.08, 0.02, 0, 0, 0, g);
    }
  }

  // ---------------------------------------------------------------- centre console + levers
  buildConsole() {
    const I = this.I, C = I.console, M = this.mats, add = this.add;
    if (C) {
      add(rbox(C.w, C.h, C.z0 - C.z1, 0.03), M.dash, 0, C.y, (C.z0 + C.z1) / 2);
      add(new THREE.BoxGeometry(C.w + 0.01, 0.02, (C.z0 - C.z1) * 0.9), I.theme === 'classic' ? M.wood : M.carbon, 0, C.y + C.h / 2 + 0.002, (C.z0 + C.z1) / 2);
    }
    const top = C ? C.y + C.h / 2 : 0;
    this.shifter = new THREE.Group(); this.root.add(this.shifter);
    this.hbLever = new THREE.Group(); this.root.add(this.hbLever);
    const sh = I.shifter;
    if (sh === 'sequential') {
      // tall sequential lever on a raised base, hydraulic handbrake behind it
      this.shifter.position.set(0.12, top + 0.02, 0.05);
      add(rbox(0.08, 0.06, 0.1, 0.01), M.gloss, 0.12, top + 0.02, 0.05);
      // v5.1: shorter lever + smaller grip (the v5 knob covered the centre display)
      add(new THREE.CylinderGeometry(0.007, 0.009, 0.15, 10), M.metal, 0, 0.085, 0, 0, 0, 0, this.shifter);
      add(new THREE.CylinderGeometry(0.014, 0.012, 0.055, 14), M.alc, 0, 0.18, 0, 0, 0, 0, this.shifter);
      add(new THREE.CylinderGeometry(0.0145, 0.0145, 0.006, 14), M.accent, 0, 0.152, 0, 0, 0, 0, this.shifter);
      this.hbLever.position.set(0.16, top + 0.02, -0.18);
      // v5: shorter hydraulic lever with a slim grip (the v4 knob reached dash height)
      add(new THREE.CylinderGeometry(0.008, 0.01, 0.24, 8), M.metal, 0, 0.12, 0, 0, 0, 0, this.hbLever);
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.065, 10), M.accent, 0, 0.225, 0, 0, 0, 0, this.hbLever);
      this.hbAxis = 'x'; this.hbAmt = -0.5;
    } else if (sh === 'hpattern') {
      this.shifter.position.set(0.05, top, 0.0);
      add(new THREE.CylinderGeometry(0.007, 0.009, 0.24, 8), M.metal, 0, 0.12, 0, 0, 0, 0, this.shifter);
      add(new THREE.SphereGeometry(0.028, 16, 12), M.metal, 0, 0.25, 0, 0, 0, 0, this.shifter);
      add(new THREE.ConeGeometry(0.05, 0.05, 12, 1, true), M.leather, 0.05, top + 0.02, 0.0);
      // console gauge pod
      for (const k of [-1, 0, 1]) add(cylZ(0.022, 0.022, 0.03, 14).rotateX(-0.9), M.metal, k * 0.05, top + 0.04, C.z0 - 0.05);
      this.hbLever.position.set(-0.0, top + 0.0, -0.4);
      add(new THREE.BoxGeometry(0.03, 0.025, 0.2), M.metal, 0, 0, 0.09, 0, 0, 0, this.hbLever);
    } else if (sh === 'selector') {
      this.shifter.position.set(0.05, top, 0.1);
      add(rbox(0.05, 0.08, 0.09, 0.02), M.metal, 0, 0.04, 0, 0, 0, 0, this.shifter);
      add(cylZ(0.03, 0.03, 0.02, 20).rotateX(-Math.PI / 2), M.metal, -0.06, top + 0.012, -0.05);
      this.hbLever.position.set(0.05, top + 0.0, -0.2);
      add(new THREE.BoxGeometry(0.03, 0.012, 0.04), M.accent, 0, 0.005, 0, 0, 0, 0, this.hbLever);
    } else if (sh === 'truck') {
      // gear lever on the floor beside the seat, parking valve on the dash
      this.shifter.position.set(0.18, 0.25, 2.3);
      add(new THREE.CylinderGeometry(0.012, 0.014, 0.5, 8), M.metal, 0, 0.25, 0, 0, 0, 0, this.shifter);
      add(rbox(0.06, 0.09, 0.06, 0.02), M.gloss, 0, 0.52, 0, 0, 0, 0, this.shifter);
      this.hbLever.position.set(0.25, I.dash.top - 0.12, I.dash.z - 0.01);
      add(rbox(0.04, 0.04, 0.04, 0.01), new THREE.MeshStandardMaterial({ color: 0xd8b020, roughness: 0.5 }), 0, 0, 0, 0, 0, 0, this.hbLever);
    } else {
      // paddle-shift supercar: short selector + carbon handbrake
      this.shifter.position.set(0.04, top, -0.05);
      add(rbox(0.05, 0.05, 0.08, 0.015), M.carbon, 0, 0.025, 0, 0, 0, 0, this.shifter);
      this.hbLever.position.set(0.02, top, -0.38);
      add(new THREE.BoxGeometry(0.035, 0.03, 0.24), M.leather, 0, 0.0, 0.1, 0, 0, 0, this.hbLever);
    }
    // door cards (driver + passenger): arm rest + handle + pocket, sits on the inner shell
    const dx = I.door;
    if (this.id !== 'truck') for (const s of [1, -1]) {
      add(rbox(0.06, 0.05, 0.42, 0.02), M.leather, s * (dx - 0.04), I.seat.y + 0.24, I.seat.z + 0.24);
      add(new THREE.BoxGeometry(0.01, 0.018, 0.08), M.gloss, s * (dx - 0.012), I.seat.y + 0.38, I.dash.z - 0.25);
      add(new THREE.BoxGeometry(0.0025, 0.0025, 0.9), M.thread, s * (dx - 0.012), I.seat.y + 0.33, I.seat.z + 0.35);
    }
  }

  // ---------------------------------------------------------------- v4 extra detail
  // door cards, speakers, window switches, A-pillar tweeters, defrost grille,
  // start button, floor mats, pedals and seat belts. Existing materials only,
  // baked with the rest of the static interior: no extra draw calls.
  buildDetails() {
    const I = this.I, M = this.mats, add = this.add, D = I.dash, S = I.seat;
    const truck = this.id === 'truck';
    const dx = I.door, W = D.width;
    // door cards (not the truck: its cab walls carry their own)
    if (!truck) for (const s of [1, -1]) {
      const zc = (D.z + S.z) / 2 - 0.02, len = Math.max(0.5, D.z - S.z + 0.25);
      add(rbox(0.018, 0.3, len, 0.008), M.dash, s * (dx - 0.002), S.y + 0.17, zc);
      add(new THREE.BoxGeometry(0.0025, 0.0025, len * 0.95), M.thread, s * (dx - 0.012), S.y + 0.31, zc);
      // speaker: chrome ring + dark grille, low and forward
      const sp = new THREE.Group(); sp.position.set(s * (dx - 0.012), S.y + 0.1, D.z - 0.12); sp.rotation.y = s * Math.PI / 2; this.static.add(sp);
      add(new THREE.CircleGeometry(0.06, 24), M.gloss, 0, 0, 0.001, 0, 0, 0, sp);
      add(new THREE.TorusGeometry(0.06, 0.005, 6, 24), M.metal, 0, 0, 0.002, 0, 0, 0, sp);
      for (let k = -2; k <= 2; k++) add(new THREE.BoxGeometry(0.1 - Math.abs(k) * 0.02, 0.003, 0.002), M.metal, 0, k * 0.02, 0.003, 0, 0, 0, sp);
      // pull handle
      add(rbox(0.02, 0.025, 0.12, 0.008), M.metal, s * (dx - 0.03), S.y + 0.27, S.z + 0.42);
      // v6 upper door trim up to the belt line + padded top roll: the painted inner
      // body showed as a coloured diagonal strip above the card from the seat
      { const y0 = S.y + 0.3, y1 = D.top + (this.id === 'supercar' ? 0.0 : 0.03);
        if (y1 > y0 + 0.02) { add(rbox(0.016, y1 - y0 + 0.02, len * 0.98, 0.006), M.leather, s * (dx + 0.004), (y0 + y1) / 2, zc, 0, 0, s * 0.06); }
        add(rbox(0.16, 0.03, len, 0.014), M.dash, s * (dx + 0.06), Math.max(y0, y1) + 0.005, zc);
        add(new THREE.BoxGeometry(0.0025, 0.0025, len * 0.96), M.thread, s * (dx - 0.016), Math.max(y0, y1) + 0.018, zc); }
      // window switches on the driver's arm rest
      if (s > 0) for (let k = 0; k < 2; k++) add(rbox(0.018, 0.008, 0.03, 0.004), M.gloss, s * (dx - 0.05), S.y + 0.27, S.z + 0.2 + k * 0.04);
    }
    // v5.1 footwell tub (cockpit-only): floor pan, firewall under the dash and lower
    // door sills. The door cards stop above the floor and nothing closed the footwell,
    // so the road showed under the dash and below the doors (muscle/SUV cockpit shots)
    if (!truck) {
      const fy = S.y - 0.135, zf = D.z + 0.12, zb = S.z - 0.45, len = zf - zb;
      add(new THREE.BoxGeometry(2 * dx, 0.02, len), M.alc, 0, fy, (zf + zb) / 2);
      const fh = Math.max(0.05, D.low + 0.02 - fy);
      add(new THREE.BoxGeometry(2 * dx, fh, 0.02), M.dash, 0, fy + fh / 2, zf);
      const top = S.y + 0.05, sh = top - fy;
      for (const s of [1, -1]) add(new THREE.BoxGeometry(0.03, sh, len), M.dash, s * (dx - 0.004), fy + sh / 2, (zf + zb) / 2);
    }
    // v5.1 supercar: inner window sill from the dash end back past the seat. The low
    // dash ends short of the wide body, and from the driver's eye the painted outer
    // shoulder showed as a blue edge at the dash corners; the sill (cockpit-only
    // mesh, never drawn from outside) covers it like a real door top
    if (this.id === 'supercar') for (const s of [1, -1]) {
      const z1 = D.z + 0.34, z2 = S.z - 0.15, len = z1 - z2;
      add(rbox(0.3, 0.05, len, 0.012), M.dash, s * (dx + 0.13), D.top + 0.012, (z1 + z2) / 2);
    }
    // A-pillar tweeters + defrost grille at the foot of the windscreen
    if (!truck) {
      for (const s of [1, -1]) {
        const x = s * (W / 2 - 0.12), z = D.z + 0.28, gy = this.glassYAt(x, z);
        if (gy !== null) { const tw = new THREE.SphereGeometry(0.025, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2); add(tw, M.gloss, x, gy - 0.045, z); add(new THREE.TorusGeometry(0.025, 0.003, 4, 16).rotateX(Math.PI / 2), M.metal, x, gy - 0.045, z); }
      }
      const zg = D.z + 0.38, gyc = this.glassYAt(0, zg);
      if (gyc !== null) for (let k = 0; k < 9; k++) add(new THREE.BoxGeometry(0.5, 0.003, 0.008), M.gloss, 0, gyc - 0.03, zg - 0.04 + k * 0.012);
    }
    // engine start button (red ring) beside the hazard switch
    {
      const x = (truck ? 0.0 : -0.02) + (truck ? 0.35 : 0.07), y = D.top - 0.235, z = D.z;
      add(cylZ(0.016, 0.016, 0.012, 16), M.metal, x, y, z - 0.002);
      add(cylZ(0.012, 0.012, 0.014, 16), M.gloss, x, y, z - 0.004);
      add(new THREE.TorusGeometry(0.0125, 0.002, 4, 16), this.hazardMat ? M.accent : M.accent, x, y, z - 0.012);
    }
    // floor mats + pedals in the driver's footwell
    {
      const fy = truck ? 0.08 : S.y - 0.12, px = I.wheel.pos[0], pz = D.z - 0.02;
      for (const s of [1, -1]) add(rbox(0.42, 0.012, 0.5, 0.03), M.alc, s * px, fy, pz - 0.15);
      const pedals = (this.p.drivetrain === 'AWD' || I.shifter === 'hpattern' || I.shifter === 'truck') ? [0.12, 0.0, -0.12] : [0.07, -0.07];
      pedals.forEach((dxp, k) => {
        const g = new THREE.Group(); g.position.set(px - dxp, fy + 0.12, pz - 0.02); g.rotation.x = -0.5; this.static.add(g);
        const big = k === 1 && pedals.length === 3 || (pedals.length === 2 && k === 1);
        add(rbox(big ? 0.09 : 0.06, 0.1, 0.012, 0.01), M.metal, 0, 0, 0, 0, 0, 0, g);
        for (let r = -1; r <= 1; r++) add(new THREE.BoxGeometry(big ? 0.08 : 0.05, 0.006, 0.006), M.gloss, 0, r * 0.03, 0.007, 0, 0, 0, g);
        add(new THREE.BoxGeometry(0.012, 0.16, 0.012), M.gloss, 0, 0.12, 0.02, 0.4, 0, 0, g);
      });
    }
    // three-point belts (passenger seat; the driver's sits out of view on the B-pillar)
    if (I.seat.style !== 'bucket') {
      for (const s of [1, -1]) {
        const x = s * S.x, ox = s * (S.x + 0.22);
        const g = new THREE.Group(); g.position.set(x, S.y + 0.45, S.z - 0.08); g.rotation.set(-0.2, 0, s * -0.62); this.static.add(g);
        add(new THREE.BoxGeometry(0.045, 0.62, 0.004), M.fabric, 0, 0, 0.0, 0, 0, 0, g);
        add(rbox(0.04, 0.05, 0.02, 0.006), M.gloss, -s * 0.2, S.y + 0.06, S.z + 0.05);
        add(new THREE.BoxGeometry(0.02, 0.12, 0.02), M.gloss, ox - s * 0.02, S.y + 0.78, S.z - 0.2);
      }
    }
  }

  // ---------------------------------------------------------------- rally roll cage
  buildCage() {
    const M = this.mats, md = this.model, add = this.add;
    const tube = (a, b, r = 0.017) => {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
      const len = A.distanceTo(B);
      const g = new THREE.CylinderGeometry(r, r, len, 10, 1, true);
      const m = add(g, M.cage, 0, 0, 0);
      m.position.copy(A).add(B).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    };
    const floor = -0.2, z0 = 0.62, zh = -0.72, zr = -1.45;
    const ry = (z) => md.roofY(z) - 0.035;
    const xw = 0.66, xt = 0.58;
    for (const s of [1, -1]) {
      tube([s * xw, floor, zh], [s * xt, ry(zh), zh]); // main hoop legs
      tube([s * 0.72, 0.26, z0], [s * xt, ry(0.12), 0.12]); // A-pillar bar
      tube([s * xt, ry(0.12), 0.12], [s * xt, ry(zh), zh]); // roof rail
      tube([s * xw, floor + 0.1, zh], [s * 0.66, 0.15, z0 - 0.05]); // door bar
      tube([s * xw, floor + 0.4, zh], [s * 0.66, -0.05, z0 - 0.2]); // door X
      tube([s * xt, ry(zh), zh], [s * 0.6, floor + 0.05, zr]); // rear stays
    }
    tube([xt, ry(zh), zh], [-xt, ry(zh), zh]);
    tube([xt, ry(0.12), 0.12], [-xt, ry(0.12), 0.12]);
    tube([xt, ry(zh), zh], [-xw, floor + 0.05, zh]); // diagonal
    tube([xt, ry(0.1), 0.1], [-xt, ry(zh), zh], 0.016); // roof X
  }

  // ---------------------------------------------------------------- truck cab walls
  buildTruckCab() {
    const M = this.mats, add = this.add, c = this.model.cab;
    const wall = M.dash, lin = M.fabric;
    const W = c.cabW - 0.04, F = c.cabF - 0.04, Rz = c.cabR + 0.06, B = c.cabB + 0.08, T = c.cabT - 0.06;
    const wy0 = 0.82, wy1 = 1.62;
    // floor, roof lining, back wall
    add(new THREE.BoxGeometry(W * 2, 0.04, F - Rz), M.gloss, 0, B + 0.1, (F + Rz) / 2);
    add(new THREE.BoxGeometry(W * 2, 0.03, F - Rz), lin, 0, T, (F + Rz) / 2);
    add(new THREE.BoxGeometry(W * 2, T - B, 0.04), lin, 0, (T + B) / 2, Rz);
    // front: header above the glass, A-posts either side, panel below is the dash
    add(new THREE.BoxGeometry(W * 2, T - wy1, 0.05), wall, 0, (T + wy1) / 2, F);
    for (const s of [1, -1]) add(new THREE.BoxGeometry(0.1, wy1 - wy0, 0.06), wall, s * (W - 0.05), (wy0 + wy1) / 2, F);
    add(new THREE.BoxGeometry(0.04, wy1 - wy0, 0.04), wall, 0, (wy0 + wy1) / 2, F + 0.005);
    // side walls with the door window cut out (window z F-1.12..F-0.12, y 0.82..1.54)
    const z0w = c.cabF - 1.12, z1w = c.cabF - 0.12, y0w = 0.82, y1w = 1.54;
    for (const s of [1, -1]) {
      const x = s * W;
      add(new THREE.BoxGeometry(0.04, y0w - B, F - Rz), wall, x, (y0w + B) / 2, (F + Rz) / 2);
      add(new THREE.BoxGeometry(0.04, T - y1w, F - Rz), wall, x, (T + y1w) / 2, (F + Rz) / 2);
      add(new THREE.BoxGeometry(0.04, y1w - y0w, z0w - Rz), wall, x, (y0w + y1w) / 2, (z0w + Rz) / 2);
      add(new THREE.BoxGeometry(0.04, y1w - y0w, F - z1w), wall, x, (y0w + y1w) / 2, (F + z1w) / 2);
      // door pull + window crank + storage
      add(rbox(0.05, 0.05, 0.5, 0.02), M.leather, s * (W - 0.03), 0.72, c.cabF - 0.62);
      add(rbox(0.06, 0.3, 0.06, 0.02), M.gloss, s * (W - 0.04), 1.75, c.cabF - 0.6);
    }
    // sun visors + roof console with CB radio and switches
    for (const s of [1, -1]) add(rbox(0.55, 0.025, 0.18, 0.01), lin, s * 0.6, wy1 + 0.07, F - 0.1, 0.3);
    add(rbox(0.8, 0.1, 0.26, 0.03), wall, 0, T - 0.05, F - 0.6);
    add(new THREE.PlaneGeometry(0.16, 0.04), new THREE.MeshBasicMaterial({ color: 0x3bff9a, toneMapped: false }), 0, T - 0.06, F - 0.731, 0, Math.PI, 0);
    // sleeper bunk + curtain behind the seats
    add(rbox(W * 2 - 0.1, 0.16, 0.7, 0.04), M.leather, 0, 0.82, Rz + 0.4);
    add(new THREE.BoxGeometry(W * 2 - 0.1, 0.45, 0.02), lin, 0, 1.55, Rz + 0.75);
    // engine tunnel between the seats
    add(rbox(0.7, 0.28, 1.0, 0.08), M.gloss, 0, B + 0.25, c.cabF - 0.75);
  }

  // ---------------------------------------------------------------- glass: rain layer + tint + wipers
  buildGlass() {
    const md = this.model, I = this.I, add = this.add, M = this.mats;
    const NZ = 14, NX = 16;
    const pos = [], uv = [], idx = [];
    let rows = [];
    if (md.wind.plane) {
      const w = md.wind;
      for (let k = 0; k <= NZ; k++) {
        const y = lerp(w.y0 + 0.01, w.y1 - 0.01, k / NZ), row = [];
        for (let i = 0; i <= NX; i++) row.push(new THREE.Vector3(lerp(-w.x, w.x, i / NX), y, md.cab.cabF - 0.03));
        rows.push(row);
      }
    } else {
      // cast every grid point from the eye onto the real windscreen
      const ray = new THREE.Raycaster();
      const tmp = new THREE.Mesh(md.shell.cabin.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      const w = md.wind;
      for (let k = 0; k <= NZ; k++) {
        const z = lerp(w.z0, w.z1, k / NZ), row = [];
        for (let i = 0; i <= NX; i++) {
          const x = lerp(-w.x, w.x, i / NX);
          const target = new THREE.Vector3(x, md.roofY(z), z);
          const o = this.eye.clone(); o.x = x * 0.3;
          ray.set(o, target.clone().sub(o).normalize());
          const hit = ray.intersectObject(tmp, false)[0];
          row.push(hit ? hit.point.clone().addScaledVector(ray.ray.direction, -0.008) : target);
        }
        rows.push(row);
      }
    }
    const sAcc = [0];
    for (let k = 1; k <= NZ; k++) sAcc.push(sAcc[k - 1] + rows[k][NX >> 1].distanceTo(rows[k - 1][NX >> 1]));
    for (let k = 0; k <= NZ; k++) for (let i = 0; i <= NX; i++) { const p = rows[k][i]; pos.push(p.x, p.y, p.z); uv.push(p.x, sAcc[k]); }
    for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) { const a = k * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.computeVertexNormals();
    const half = md.wind.x;
    // blade sweeps radii [r0, r1] around its pivot; the arm reaches the middle of the blade
    // blades reach ~70 % up the glass (the lower part hides behind the dash from the seat)
    const gl = sAcc[NZ], LW = Math.min(half * 1.08, gl * 0.74);
    this.glassLen = gl;
    const WIPER = md.wind.plane ? [{ px: half * 0.85, L: half * 0.95 }, { px: -half * 0.1, L: half * 0.9 }] : [{ px: half * 0.8, L: LW }, { px: -half * 0.04, L: LW * 0.95 }];
    for (const w of WIPER) { w.r1 = w.L; w.r0 = w.L * 0.24; w.la = (w.r0 + w.r1) / 2; w.lb = w.r1 - w.r0; }
    this.wiperSpec = WIPER;
    this.rainU = {
      uRainW: { value: 0 }, uTimeW: { value: 0 }, uSpeedW: { value: 0 }, uLightW: { value: 1 }, uNightW: { value: 0 }, uTintW: { value: 0 },
      uWipe: { value: (this.wipeTimes = new Float32Array(WIPE_BINS * 2).fill(-1e5)) },
      uPiv0: { value: new THREE.Vector2(WIPER[0].px, -0.02) }, uPiv1: { value: new THREE.Vector2(WIPER[1].px, -0.02) },
      uR0: { value: new THREE.Vector2(WIPER[0].r0, WIPER[0].r1) }, uR1: { value: new THREE.Vector2(WIPER[1].r0, WIPER[1].r1) },
      uSkyW: { value: new THREE.Color(0.75, 0.8, 0.88) }, uGroundW: { value: new THREE.Color(0.22, 0.24, 0.22) },
    };
    this.rainMesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.rainU, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.rainMesh.renderOrder = 7; this.rainMesh.userData.keep = true;
    this.root.add(this.rainMesh);
    // wipers (v6): pivot spindle + cap at the foot of the glass, a tapered arm with its
    // spring cover reaching the middle of the blade; the blade (spine, aero strip, rubber)
    // lies flat on the glass. Parked flat along the cowl.
    const r0 = rows[0], r1 = rows[1];
    const wm = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.45, metalness: 0.5 });
    const rub = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.9 });
    this.wiperMats = [wm, rub];
    this.wipers = WIPER.map((w) => {
      const i = Math.round((w.px + md.wind.x) / (2 * md.wind.x) * NX);
      const base = r0[clamp(i, 0, NX)], up = rows[Math.min(NZ, 4)][clamp(i, 0, NX)].clone().sub(base);
      // orthonormal frame in the glass plane (the old frame was skewed: the glass rows
      // drift sideways, so the arm swung out of the glass and under the dash)
      const ex = new THREE.Vector3(1, 0, 0);
      up.x = 0; up.normalize();
      const ez = new THREE.Vector3().crossVectors(ex, up).normalize();
      const piv = new THREE.Group(); piv.userData.wiper = true;
      // just outside the glass (ez points out of the car)
      piv.position.copy(base).addScaledVector(up, -0.02).addScaledVector(ez, 0.006);
      piv.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ex, up, ez));
      this.root.add(piv);
      const arm = new THREE.Group(); piv.add(arm);
      const A = (geo, m, x, y, z, rz = 0) => this.add(geo, m, x, y, z, 0, 0, rz, arm);
      A(cylZ(0.018, 0.02, 0.022, 14), wm, 0, 0, 0.004);
      A(cylZ(0.008, 0.008, 0.012, 10), wm, 0, 0, 0.018);
      // spring cover (thick) then the tapering arm, lifted off the glass, dropping to the blade
      A(rbox(0.16, 0.024, 0.018, 0.006), wm, -0.08, 0, 0.016);
      const armLen = w.la - 0.15;
      const armG = new THREE.BoxGeometry(armLen, 0.011, 0.008);
      const ap = armG.attributes.position; for (let k = 0; k < ap.count; k++) { const x = ap.getX(k); const t = (x + armLen / 2) / armLen; ap.setY(k, ap.getY(k) * (1 - 0.3 * t)); ap.setZ(k, ap.getZ(k) + 0.014 * t); }
      armG.computeVertexNormals();
      A(armG, wm, -0.15 - armLen / 2, 0, 0.004);
      A(new THREE.BoxGeometry(0.03, 0.014, 0.012), wm, -w.la, 0, 0.006); // hook / adapter
      // blade: spine, aero strip, rubber
      A(new THREE.BoxGeometry(w.lb, 0.012, 0.007), wm, -w.la, 0, -0.001);
      A(new THREE.BoxGeometry(w.lb * 0.96, 0.006, 0.009), wm, -w.la, 0.007, 0.002, 0);
      A(new THREE.BoxGeometry(w.lb, 0.004, 0.004), rub, -w.la, -0.003, -0.006);
      for (const e of [-1, 1]) A(new THREE.BoxGeometry(0.012, 0.014, 0.009), wm, -w.la + e * w.lb / 2, 0, -0.001);
      return { piv, arm, theta: TH0, prevTheta: TH0, L: w.L, px: w.px };
    });
    this.glassTop = rows[NZ][NX >> 1].clone();
    this.wiperPhase = 0;
  }

  // ---------------------------------------------------------------- rear-view mirror
  buildMirror() {
    this.mirrorRT = null;
    this.mirrorPlane = null;
    if (this.id === 'truck') return; // trucks use the big door mirrors
    const top = this.glassTop;
    const y = top.y - 0.075, z = top.z - 0.05, x = 0.02;
    const add = this.add, M = this.mats;
    this.mirrorCam = new THREE.PerspectiveCamera(22, 3.2, 0.3, 1500);
    add(rbox(0.22, 0.07, 0.03, 0.02), M.gloss, x, y, z + 0.016, 0.12, 0.08, 0);
    add(new THREE.CylinderGeometry(0.006, 0.006, 0.07), M.gloss, x, y + 0.055, z + 0.03);
    this.mirrorMat = new THREE.MeshBasicMaterial({ color: 0x34404e });
    this.mirrorPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.056), this.mirrorMat);
    this.mirrorPlane.position.set(x, y, z);
    this.mirrorPlane.rotation.set(0.12, Math.PI + 0.08, 0);
    this.mirrorPlane.userData.keep = true;
    this.root.add(this.mirrorPlane);
    this.mirrorPos = new THREE.Vector3(x, y - 0.05, z - 0.1);
  }

  redraw(lang, units) {
    this.lang = lang; this.units = units;
    const isFa = lang === 'fa', f = this.font, T = this.theme;
    const mph = units === 'mph';
    const tr = this.tach;
    for (const d of this.dials) {
      const ctx = d.cv.getContext('2d'), size = d.cv.width;
      if (d.kind === 'tach') {
        drawDial(ctx, size, { max: tr.max, step: tr.step, minor: tr.minor, red: tr.red, div: tr.max > 5000 ? 1000 : 100, label: isFa ? (tr.max > 5000 ? 'دور × ۱۰۰۰' : 'دور × ۱۰۰') : (tr.max > 5000 ? 'RPM ×1000' : 'RPM ×100'), isFa, font: f, theme: T });
        d.max = tr.max; d.damper.setRange(0, tr.max);
      } else {
        const max = mph ? this.I.speedMax[1] : this.I.speedMax[0];
        const step = max > 250 ? 40 : max > 150 ? 20 : 10;
        drawDial(ctx, size, { max, step, minor: step / 4, label: mph ? 'MPH' : isFa ? 'کیلومتر بر ساعت' : 'km/h', isFa, font: f, theme: T });
        d.max = max; d.damper.setRange(0, max);
      }
      d.tex.needsUpdate = true;
    }
    this.lastDisp = 0;
  }

  setMirror(enabled, quality) {
    if (!this.mirrorPlane) return;
    if (enabled && !this.mirrorRT) {
      // half the v2 resolution, LDR target: it is a small mirror
      this.mirrorRT = new THREE.WebGLRenderTarget(quality >= 1 ? 384 : 256, quality >= 1 ? 120 : 80); // v5.1: sharper at full render scale
      this.mirrorRT.texture.colorSpace = THREE.SRGBColorSpace;
      this.mirrorMat.map = this.mirrorRT.texture; this.mirrorMat.color.set(0xffffff); this.mirrorMat.needsUpdate = true;
      const uv = this.mirrorPlane.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
      uv.needsUpdate = true;
      // v6: the door mirrors show the same rear view (each its own side of it)
      this.sideMirrorMat = new THREE.MeshBasicMaterial({ map: this.mirrorRT.texture, color: 0xc9d0d8 });
      this.model.sideMirrorMat = this.sideMirrorMat; this.model.setInteriorMode(this.model.inside);
    }
    if (!enabled && this.mirrorRT) {
      if (this.sideMirrorMat) { this.model.sideMirrorMat = null; this.model.setInteriorMode(this.model.inside); this.sideMirrorMat.dispose(); this.sideMirrorMat = null; }
      this.mirrorRT.dispose(); this.mirrorRT = null;
      this.mirrorMat.map = null; this.mirrorMat.color.set(0x34404e); this.mirrorMat.needsUpdate = true;
      const uv = this.mirrorPlane.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
      uv.needsUpdate = true;
    }
  }

  // The mirror sees through the rear window: the car's own outside (and its
  // brake / tail lamps, which glared in v2) is hidden, the cabin stays.
  renderMirror(renderer, scene, carRoot, hide = []) {
    if (!this.mirrorRT) return;
    const cam = this.mirrorCam;
    const p = (this._mp || (this._mp = new THREE.Vector3())).copy(this.mirrorPos).applyMatrix4(carRoot.matrixWorld);
    const t = (this._mt || (this._mt = new THREE.Vector3())).set(0, this.mirrorPos.y - 0.15, -20).applyMatrix4(carRoot.matrixWorld);
    cam.position.copy(p); cam.up.set(0, 1, 0).applyQuaternion(carRoot.quaternion); cam.lookAt(t);
    cam.updateMatrixWorld();
    const prevT = renderer.getRenderTarget();
    const vis = [];
    this.model.setExteriorVisible(false);
    for (const o of hide) { vis.push(o.visible); o.visible = false; }
    const rv = this.rainMesh.visible; this.rainMesh.visible = false;
    renderer.setRenderTarget(this.mirrorRT);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevT);
    this.rainMesh.visible = rv;
    hide.forEach((o, i) => { o.visible = vis[i]; });
    this.model.setExteriorVisible(true);
  }

  // wipers: mode 'off' | 'slow' | 'fast' (auto resolved by the caller)
  updateWipers(dt, mode, rain, time) {
    const period = mode === 'fast' ? 0.95 : mode === 'slow' ? 1.6 : 0;
    if (period) this.wiperPhase += dt / period;
    else if (this.wiperPhase % 1 > 1e-3) this.wiperPhase = Math.min(Math.ceil(this.wiperPhase), this.wiperPhase + dt / 1.4);
    const ph = this.wiperPhase % 1;
    const theta = TH0 + (TH1 - TH0) * (0.5 - 0.5 * Math.cos(ph * Math.PI * 2));
    this.wipersMoving = period > 0 || ph > 1e-3;
    this.wipers.forEach((w, wi) => {
      w.arm.rotation.z = -theta;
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

  // needle angle for a dial kind at a value (exposed for tests)
  needleFor(kind) { const d = this.dials.find((x) => x.kind === kind); return d ? d.needle.rotation.z : null; }

  // s: speed, rpm, gear, steer, fuel, temp, odo, boost, lights, indL, indR, hazard, abs, tcs, hb, clock, outT
  update(s, night) {
    const kmh = Math.abs(s.speed) * 3.6;
    const sp = this.units === 'mph' ? kmh * 0.621371 : kmh;
    const dt = s.dt || 1 / 60;
    for (const d of this.dials) {
      const v = d.damper.update(d.kind === 'tach' ? s.rpm : sp, dt);
      d.needle.rotation.z = needleAngle(v, d.max);
    }
    this.wheelSpin.rotation.z = (Number.isFinite(s.steer) ? s.steer : 0) * (this.id === 'truck' ? 6 : 3.9);
    const red = this.p.redline, lim = this.p.limiter;
    const frac = clamp((s.rpm - red * 0.72) / (red * 0.99 - red * 0.72), 0, 1);
    const flash = s.rpm > red * 0.995 && Math.floor(performance.now() / 70) % 2 === 0;
    this.shiftLeds.forEach((l, i) => {
      const on = i < 7 ? flash || frac * 7 > i + 0.5 : flash;
      if (on) { if (flash) l.mat.color.setRGB(0.2, 0.5, 3); else l.mat.color.copy(l.on); } else l.mat.color.copy(l.off);
    });
    this.indStalk.rotation.z = s.indL && !s.hazard ? 0.12 : s.indR && !s.hazard ? -0.12 : 0;
    this.wipStalk.rotation.x = s.wiperMode === 'fast' ? 0.25 : s.wiperMode === 'slow' ? 0.12 : s.wiperMode === 'auto' ? 0.06 : 0;
    this.hbLever.rotation.x = (this.hbAmt ?? -0.35) * (s.hb || 0);
    this.hazardMat.emissiveIntensity = s.hazard && s.blink ? 3 : 0.15;
    if (this.I.shifter === 'sequential') this.shifter.rotation.x = s.shiftKick || 0;
    else if (this.I.shifter === 'selector') this.shifter.position.z = 0.1 - (s.gear < 0 ? 0.03 : s.gear === 0 ? 0.015 : 0);
    else {
      this.shifter.rotation.x = s.gear > 0 ? (s.gear % 2 ? 0.2 : -0.2) : 0;
      this.shifter.rotation.z = s.gear > 0 ? (s.gear <= 2 ? 0.15 : s.gear <= 4 ? 0 : -0.15) : 0.25;
    }
    const b = 0.82 + 0.35 * night;
    for (const m of this.faceMats) m.color.setScalar(b);
    if (this._sheen) this._sheen.opacity = 0.9 * (1 - 0.85 * night);
    this.screenMat.color.setScalar(0.7 + 0.4 * night);
    this.rainU.uNightW.value = night;
    const now = performance.now();
    if (now - this.lastDisp > 100) { this.lastDisp = now; this.drawDisplay(s, sp); }
  }

  drawDisplay(s, sp) {
    const isFa = this.lang === 'fa', F = this.font;
    const n = (v) => (isFa ? fa(v) : String(v));
    const gear = s.gear === 0 ? 'N' : s.gear < 0 ? 'R' : n(s.gear);
    const T = this.theme;
    if (this.dispCanvas) {
      const c = this.dispCanvas.getContext('2d');
      const W = this.dispCanvas.width, H = this.dispCanvas.height;
      const acc = this.I.theme === 'digital' ? '46,196,182' : this.I.theme === 'truck' ? '255,163,26' : this.I.theme === 'race' ? '255,176,32' : '59,139,255';
      c.fillStyle = '#04070d'; c.fillRect(0, 0, W, H);
      const grd = c.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, `rgba(${acc},0.18)`); grd.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = grd; c.fillRect(0, 0, W, H);
      c.strokeStyle = `rgba(${acc},0.6)`; c.lineWidth = 4; c.strokeRect(6, 6, W - 12, H - 12);
      c.textBaseline = 'middle'; c.textAlign = 'center';
      const blink = s.blink;
      const icon = (x, y, color, on, draw) => { c.save(); c.translate(x, y); c.globalAlpha = on ? 1 : 0.13; c.fillStyle = color; c.strokeStyle = color; c.lineWidth = 6; draw(); c.restore(); };
      icon(48, 46, '#2bff6a', s.indL && blink, () => { c.beginPath(); c.moveTo(-26, 0); c.lineTo(4, -22); c.lineTo(4, -9); c.lineTo(26, -9); c.lineTo(26, 9); c.lineTo(4, 9); c.lineTo(4, 22); c.closePath(); c.fill(); });
      icon(W - 48, 46, '#2bff6a', s.indR && blink, () => { c.beginPath(); c.moveTo(26, 0); c.lineTo(-4, -22); c.lineTo(-4, -9); c.lineTo(-26, -9); c.lineTo(-26, 9); c.lineTo(-4, 9); c.lineTo(-4, 22); c.closePath(); c.fill(); });
      icon(130, 46, '#3b8bff', s.lights === 2, () => { c.beginPath(); c.arc(8, 0, 18, -Math.PI / 2, Math.PI / 2); c.closePath(); c.fill(); for (let k = -1; k <= 1; k++) { c.beginPath(); c.moveTo(-6, k * 11); c.lineTo(-30, k * 11); c.stroke(); } });
      icon(210, 46, '#2bff6a', s.lights === 1, () => { c.beginPath(); c.arc(8, 0, 18, -Math.PI / 2, Math.PI / 2); c.closePath(); c.fill(); for (let k = -1; k <= 1; k++) { c.beginPath(); c.moveTo(-6, k * 11); c.lineTo(-28, k * 11 + 8); c.stroke(); } });
      const tag = (x, txt, color, on) => icon(x, 46, color, on, () => { c.font = `900 26px ${F}`; c.beginPath(); c.arc(0, 0, 24, 0, Math.PI * 2); c.stroke(); c.fillText(txt, 0, 2); });
      if (W >= 600) { tag(292, 'ABS', '#ffb020', s.absActive); tag(360, 'TCS', '#ffb020', s.tcsActive); tag(428, 'P', '#ff3040', s.hb > 0.1); }
      c.fillStyle = '#e9f1ff'; c.font = `800 150px ${F}`; c.fillText(n(Math.round(sp)), W / 2 - (this.I.cluster.style === 'single' ? 0 : 0), H * 0.34);
      c.fillStyle = `rgb(${acc})`; c.font = `600 32px ${F}`; c.fillText(this.units === 'mph' ? 'mph' : isFa ? 'کیلومتر/ساعت' : 'km/h', W / 2, H * 0.48);
      c.fillStyle = s.rpm > this.p.redline * 0.97 ? '#ff4d5a' : `rgb(${acc})`; c.font = `900 ${this.I.cluster.style === 'single' ? 140 : 84}px ${F}`;
      c.fillText(gear, this.I.cluster.style === 'single' ? W / 2 : W - 92, this.I.cluster.style === 'single' ? H * 0.72 : H * 0.32);
      if (this.I.cluster.style !== 'single') {
        const units = this.units === 'mph' ? (isFa ? 'مایل' : 'mi') : isFa ? 'کیلومتر' : 'km';
        const k = this.units === 'mph' ? 0.621371 : 1;
        const cell = (x, y, label, val) => { c.fillStyle = '#6f8fbf'; c.font = `600 22px ${F}`; c.fillText(label, x, y); c.fillStyle = '#e9f1ff'; c.font = `700 32px ${F}`; c.fillText(val, x, y + 36); };
        const y0 = H * 0.62;
        cell(W * 0.17, y0, isFa ? 'کیلومترشمار' : 'ODO', `${n(Math.floor((s.odo / 1000) * k))} ${units}`);
        cell(W * 0.5, y0, isFa ? 'سفر' : 'TRIP', n((((s.trip || 0) / 1000) * k).toFixed(1)));
        cell(W * 0.83, y0, isFa ? 'ساعت' : 'TIME', n(s.clock || '--:--'));
        const fuel = clamp(s.fuel ?? 0.8, 0, 1);
        c.textAlign = 'left'; c.fillStyle = '#6f8fbf'; c.font = `600 22px ${F}`; c.fillText(isFa ? 'سوخت' : 'FUEL', 40, H * 0.9);
        for (let i = 0; i < 10; i++) { c.fillStyle = i < Math.round(fuel * 10) ? (fuel < 0.15 ? '#ff4d5a' : `rgb(${acc})`) : 'rgba(255,255,255,0.12)'; c.fillRect(130 + i * ((W - 180) / 10), H * 0.9 - 12, (W - 180) / 10 - 8, 24); }
        c.textAlign = 'center';
        c.fillStyle = '#6f8fbf'; c.font = `600 22px ${F}`; c.fillText(`${isFa ? 'دمای بیرون' : 'OUTSIDE'} ${n(Math.round(s.outT ?? 18))}°C`, W / 2, H * 0.79);
      }
      this.dispTex.needsUpdate = true;
    }
    if (this.auxCanvas) {
      const c = this.auxCanvas.getContext('2d');
      c.clearRect(0, 0, 512, 128);
      if (this.id === 'truck') {
        // air pressure (brakes) + fuel + oil
        const air = 0.75 + 0.1 * Math.sin((this.trip || 0) * 0.01);
        smallGauge(c, 64, 64, 56, air, isFa ? 'هوا ۱' : 'AIR 1', T, F);
        smallGauge(c, 192, 64, 56, air - 0.04, isFa ? 'هوا ۲' : 'AIR 2', T, F);
        smallGauge(c, 320, 64, 56, s.fuel ?? 0.8, isFa ? 'سوخت' : 'FUEL', T, F);
        smallGauge(c, 448, 64, 56, s.temp ?? 0.45, isFa ? 'دما' : 'TEMP', T, F);
      } else {
        smallGauge(c, 64, 64, 56, s.fuel ?? 0.8, isFa ? 'سوخت' : 'FUEL', T, F);
        smallGauge(c, 192, 64, 56, s.temp ?? 0.45, isFa ? 'دما' : 'TEMP', T, F);
        smallGauge(c, 320, 64, 56, 0.55, isFa ? 'روغن' : 'OIL', T, F);
        smallGauge(c, 448, 64, 56, 0.62, isFa ? 'باتری' : 'VOLT', T, F);
      }
      this.auxTex.needsUpdate = true;
    }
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

  dispose() {
    this.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    if (this.mirrorRT) this.mirrorRT.dispose();
    if (this.sideMirrorMat && this.model.sideMirrorMat === this.sideMirrorMat) { this.model.sideMirrorMat = null; this.model.setInteriorMode(this.model.inside); }
    for (const d of this.dials) d.tex.dispose();
    if (this.dispTex) this.dispTex.dispose();
  }
}
