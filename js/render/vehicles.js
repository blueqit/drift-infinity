// The five procedural vehicles (all original designs, no real brands):
//   supercar - low, wide mid-engine wedge (main car)
//   truck    - cab-over semi tractor with dual rear wheels
//   rally    - AWD rally hatchback with roof scoop, wing, light pod
//   muscle   - long-bonnet classic muscle coupe
//   suv      - boxy 4x4 with roof rails and a spare wheel
// Vehicles have no model names: the UI shows only the vehicle type.
// Each builder returns body parts in body space (+Z forward, +X left, origin
// at the CG; ground at size.ground). Wheel centres come from the physics
// params so the drawn wheels sit exactly where the simulation puts them.
import * as THREE from '../../vendor/three.module.min.js';
import { buildParams, defaultTune } from '../physics/params.js';
import {
  sharedMaterials, carMaterials, loftLower, loftCabin, Probe, seat, adder, rbox, capsuleX, cylX, cylZ, bake, makeWheel, batchWheels, contactShadow, gauss, lerp, smoothstep,
 cockpitLower, cloneMat,
} from './vehicleCore.js';
import { clamp } from '../util.js';
import { partsOf } from '../game/parts.js';
import { buildParts, buildExhaust, wheelSpec } from './partsGeo.js';
import { EngineBay } from './engineBay.js';
import { INTERIOR } from './cockpit.js';
import { buildCoupe, buildSedan, buildHatch, buildPickup, buildGt } from './vehicles2.js';

export const VEHICLE_INFO = {
  supercar: { kind: { fa: 'سوپراسپرت', en: 'Supercar' }, drive: 'RWD' },
  truck: { kind: { fa: 'کامیون', en: 'Truck' }, drive: 'RWD' },
  rally: { kind: { fa: 'رالی', en: 'Rally' }, drive: 'AWD' },
  muscle: { kind: { fa: 'ماسل', en: 'Muscle' }, drive: 'RWD' },
  suv: { kind: { fa: 'شاسی‌بلند', en: 'SUV' }, drive: 'AWD' },
  coupe: { kind: { fa: 'کوپه دریفت', en: 'Drift coupe' }, drive: 'RWD' },
  sedan: { kind: { fa: 'سدان اسپرت', en: 'Sports sedan' }, drive: 'RWD' },
  hatch: { kind: { fa: 'هاچ‌بک اسپرت', en: 'Hot hatch' }, drive: 'FWD' },
  pickup: { kind: { fa: 'وانت پیکاپ', en: 'Pickup' }, drive: 'AWD' },
  gt: { kind: { fa: 'گرند تورر', en: 'Grand tourer' }, drive: 'RWD' },
};

// static wheel centre heights (body space) from springs and weight split
export function wheelLayout(p) {
  const g = 9.81, wb = p.wheelbase, zf = p.mounts[0][2], zr = p.mounts[2][2];
  const shareF = -zr / wb;
  const loadF = p.mass * g * shareF / 2, loadR = p.mass * g * (1 - shareF) / 2;
  const yF = p.mounts[0][1] - p.restLength + loadF / p.springK[0];
  const yR = p.mounts[2][1] - p.restLength + loadR / p.springK[2];
  return { x: p.track / 2, zf, zr, yF, yR, R: p.wheelRadius };
}

// ============================================================ SUPERCAR
function buildSupercar(ctx) {
  const { body, M, S, L, add } = ctx;
  const G = -0.5; // ground
  const Z0 = -2.27, Z1 = 2.25, wf = L.zf, wr = L.zr;
  const hw = (z) => {
    let w = 0.885 + 0.075 * gauss(z, wf, 0.5) + 0.115 * gauss(z, wr, 0.62) - 0.03 * gauss(z, -0.25, 0.4);
    if (z > 1.78) w *= 1 - 0.24 * Math.pow((z - 1.78) / 0.47, 2);
    if (z < -1.95) w *= 1 - 0.1 * Math.pow((-1.95 - z) / 0.32, 2);
    return w;
  };
  const yTop = (z) => {
    if (z > 0.8) return lerp(0.095, -0.175, Math.pow((z - 0.8) / (Z1 - 0.8), 1.25));
    if (z > -0.95) return lerp(0.095, 0.15, smoothstep(0.8, -0.95, z));
    return lerp(0.15, 0.125, smoothstep(-0.95, Z0, z)) + 0.05 * gauss(z, -2.13, 0.1);
  };
  const yBot = (z) => z > 1.85 ? lerp(-0.38, -0.33, smoothstep(1.85, Z1, z)) : z < -1.75 ? lerp(-0.38, -0.24, smoothstep(-1.75, Z0, z)) : -0.38;
  // side intake ahead of the rear wheel: depth window
  const intake = (y, z) => smoothstep(-1.03, -0.88, z) * (1 - smoothstep(-0.42, -0.22, z)) * smoothstep(-0.21, -0.13, y) * (1 - smoothstep(0.02, 0.09, y)) * lerp(1, 0.35, smoothstep(-0.88, -0.3, z));
  const lowerS = {
    Z0, Z1, hw, yTop, yBot, nBot: 4, nTop: 3.3, tumble: 0.13, crease: 0.022, creaseA: 0.32, NZ: 160,
    wheels: [{ z: wf, y: L.yF, r: 0.39 }, { z: wr, y: L.yR, r: 0.4 }], sill: -0.31,
    deform: (x, y, z, xf, yf, endF) => {
      if (yf > 0) {
        const ax = Math.abs(x);
        const peak = Math.exp(-Math.pow((ax - 0.72) / 0.14, 2));
        y += yf * yf * (0.095 * gauss(z, wf, 0.5) + 0.06 * gauss(z, wr, 0.6)) * peak * endF;
        y -= Math.pow(yf, 4) * 0.02 * Math.exp(-Math.pow(ax / 0.3, 2)) * gauss(z, 1.4, 0.7);
      }
      if (Math.abs(xf) > 0.6) x -= Math.sign(x) * 0.085 * intake(y, z);
      return [x, y];
    },
    hideTop: (cx, cy, cz, nx, ny) => ny > 0.55 && Math.abs(cx) < 0.62 && cz < 0.78 && cz > -1.9,
    trimRule: (cx, cy, cz) => intake(cy, cz) > 0.45 || (cz < -2.12 && cy < -0.17) || (cz > 2.1 && cy < -0.27),
  };
  const roofY = (z) => {
    if (z > -0.05) return lerp(0.62, 0.09, Math.pow(smoothstep(-0.05, 0.8, z), 0.9));
    if (z > -0.55) return 0.62 + 0.005 * Math.sin(((z + 0.55) / 0.5) * Math.PI);
    return lerp(0.62, 0.17, Math.pow(smoothstep(-0.55, -1.95, z), 1.1));
  };
  const cabinC = {
    zf: 0.8, zr: -1.95, roofY, NZ: 150, sx: 0.28, sy: 0.55, pow: 1.0,
    base: (z) => yTop(z) - 0.025,
    wBase: (z) => lerp(0.68, 0.8, Math.min(smoothstep(-1.95, -1.2, z), 1 - smoothstep(0.4, 0.8, z))) * Math.min(1, hw(z) / 0.88),
    wRoof: (z) => lerp(0.61, 0.6, 1 - smoothstep(0.2, 0.8, z)) + 0.08 * smoothstep(-0.7, -1.6, z) - 0.06 * smoothstep(-0.6, -1.5, z), // v4: wider greenhouse, A-pillars out of the driver's view
    g: { wsZ: -0.03, tCorner: 0.46, band: 0.07, sideT0: 0.12, sideZ: [-0.8, 0.46], rearZ: -0.58, rearBot: -1.25 },
  };
  ctx.loft(lowerS, cabinC);
  const P = ctx.probe;
  const shadowOff = { shadow: false };
  ctx.ext = { deck: { z: -1.98, mount: 'deck' }, hood: { z: 1.45, x: 0.33 }, front: { y: -0.39, z: 2.1 }, rear: { y: -0.3, z: -2.2 }, roof: { z: -0.3, w: 0.45, len: 0.6 }, roofY: 0.5 };
  // ---- engine cover louvres (behind the rear glass)
  for (let k = 0; k < 6; k++) {
    const z = -1.32 - k * 0.1;
    const h = P.top(0, z);
    const sl = seat(body, h, 0.004);
    add(new THREE.BoxGeometry(0.66 - k * 0.04, 0.012, 0.035), S.gloss, 0, 0, 0, 0.35, 0, 0, sl);
  }
  // ---- headlights: slim angular blades with a Y-shaped DRL
  ctx.headL = []; ctx.indF = [];
  for (const s of [1, -1]) {
    const h = P.top(s * 0.6, 1.92);
    const cl = seat(body, h, -0.006); cl.rotateY(s * 0.42);
    add(rbox(0.34, 0.03, 0.1, 0.012), S.housing, 0, 0, 0, 0, 0, 0, cl);
    add(rbox(0.345, 0.034, 0.104, 0.013), S.lens, 0, 0.004, 0, 0, 0, 0, cl);
    for (const px of [-0.09, 0.0, 0.09]) ctx.headL.push(add(new THREE.CylinderGeometry(0.017, 0.017, 0.012, 14), M.head, px * s, 0.012, 0.0, 0, 0, 0, cl));
    // Y-shaped DRL: one long stroke + a short diagonal
    add(capsuleX(0.004, 0.3), M.drl, 0, 0.018, 0.035, 0, 0, 0, cl);
    add(capsuleX(0.004, 0.09), M.drl, s * -0.1, 0.018, -0.005, 0, s * 0.7, 0, cl);
    ctx.indF.push(add(new THREE.BoxGeometry(0.06, 0.006, 0.02), s > 0 ? M.indL : M.indR, s * 0.15, 0.016, 0.02, 0, 0, 0, cl));
  }
  // ---- front: splitter, two big side intakes, centre nostril, frunk crease vents
  for (const s of [1, -1]) {
    const h = P.front(s * 0.56, -0.25, 2.1);
    const g = seat(body, h, 0.003, new THREE.Vector3(0, 0, 1));
    add(rbox(0.42, 0.11, 0.03, 0.025), S.trim, 0, 0, -0.012, 0, 0, s * -0.1, g);
    add(new THREE.PlaneGeometry(0.39, 0.085), S.grille, 0, 0, 0.004, 0, 0, s * -0.1, g);
    for (let k = -1; k <= 1; k++) add(new THREE.BoxGeometry(0.4, 0.004, 0.02), S.gloss, 0, k * 0.028, 0.008, 0, 0, s * -0.1, g);
    // hood vents
    if (ctx.keep('hood')) { const hv = seat(body, P.top(s * 0.3, 1.55), 0.002); add(new THREE.BoxGeometry(0.22, 0.008, 0.12), S.gloss, 0, 0, 0, 0, s * 0.15, 0, hv); }
  }
  {
    const h = P.front(0, -0.24, 2.2);
    const g = seat(body, h, 0.003, new THREE.Vector3(0, 0, 1));
    add(rbox(0.4, 0.07, 0.03, 0.02), S.trim, 0, 0, -0.012, 0, 0, 0, g);
    add(new THREE.PlaneGeometry(0.37, 0.05), S.grille, 0, 0, 0.004, 0, 0, 0, g);
  }
  if (ctx.keep('front')) add(rbox(1.62, 0.018, 0.16, 0.008), S.carbon, 0, -0.39, 2.06);
  // ---- side: intake fins, sill blade, mirrors, door handle recess
  for (const s of [1, -1]) {
    for (let k = 0; k < 3; k++) {
      const z = -0.62 - k * 0.1, y = -0.06 + k * 0.0;
      const h = P.side(s, y, z);
      add(new THREE.BoxGeometry(0.004, 0.2, 0.012), S.gloss, h.p.x - s * 0.02, y - 0.02, z, 0, 0, 0);
    }
    const sill = P.side(s, -0.34, -0.1);
    add(rbox(0.04, 0.03, 1.55, 0.012), S.carbon, sill.p.x - s * 0.005, -0.37, -0.12);
    // mirror: stalk from the door top, aero housing, glass and a repeater
    const mz = 0.42, my = 0.17;
    const ms = P.side(s, my, mz);
    const mx = ms.p.x;
    add(new THREE.BoxGeometry(0.11, 0.018, 0.045), S.trim, mx + s * 0.04, my + 0.01, mz, 0, 0, s * 0.25);
    const mh = new THREE.SphereGeometry(1, 20, 12); mh.scale(0.095, 0.05, 0.075);
    add(mh, M.paint, mx + s * 0.13, my + 0.045, mz - 0.01, 0, 0, 0, body, true);
    const mg = new THREE.CircleGeometry(1, 22); mg.scale(0.083, 0.041, 1);
    add(mg, S.mirrorGlass, mx + s * 0.13, my + 0.045, mz - 0.081, 0, Math.PI, 0);
    ctx.indF.push(add(new THREE.BoxGeometry(0.05, 0.006, 0.01), s > 0 ? M.indL : M.indR, mx + s * 0.17, my + 0.03, mz + 0.05, 0, s * 0.35, 0));
    const dh = P.side(s, 0.06, -0.3);
    add(new THREE.BoxGeometry(0.006, 0.018, 0.1), S.trim, dh.p.x - s * 0.002, 0.06, -0.3);
  }
  // ---- rear: slim light bar + hex lamps, mesh grille, diffuser, central quad exhaust, ducktail
  ctx.tails = []; ctx.revL = []; ctx.indRear = [];
  {
    const zb = P.back(0, 0.08, -2.25).p.z;
    ctx.tails.push(add(capsuleX(0.008, 1.3), M.tail, 0, 0.085, zb - 0.004));
    for (const s of [1, -1]) {
      const h = P.back(s * 0.68, 0.06, -2.2);
      const g = seat(body, h, 0.002, new THREE.Vector3(0, 0, -1));
      const hex = new THREE.CylinderGeometry(0.07, 0.07, 0.03, 6); hex.rotateX(Math.PI / 2); hex.scale(1.3, 0.55, 1);
      add(hex, S.gloss, 0, 0, 0, 0, 0, 0, g);
      const ring = new THREE.TorusGeometry(0.055, 0.007, 4, 6); ring.scale(1.3, 0.55, 1);
      ctx.tails.push(add(ring, M.tail, 0, 0, -0.018, 0, 0, Math.PI / 6, g));
      ctx.indRear.push(add(new THREE.BoxGeometry(0.06, 0.008, 0.01), s > 0 ? M.indL : M.indR, 0, 0.0, -0.018, 0, 0, 0, g));
      ctx.revL.push(add(new THREE.BoxGeometry(0.07, 0.016, 0.01), M.reverse, -s * 0.18, -0.02, -0.02, 0, 0, 0, g));
    }
    const gr = seat(body, P.back(0, -0.06, -2.2), 0.003, new THREE.Vector3(0, 0, -1));
    add(new THREE.PlaneGeometry(1.0, 0.11), S.grille, 0, 0, -0.003, 0, 0, 0, gr);
    // diffuser fins + quad exhausts in the centre
    if (ctx.keep('rear')) for (let k = -3; k <= 3; k++) add(new THREE.BoxGeometry(0.008, 0.04, 0.28), S.carbon, k * 0.2, -0.305, -2.0);
    for (const ex of [-0.11, 0.11]) for (const ey of [-0.205, -0.135]) {
      if (ctx.keep('exhaust')) { add(cylZ(0.033, 0.036, 0.14, 18, true), S.chrome, ex, ey, -2.2);
      add(new THREE.CircleGeometry(0.03, 14).rotateY(Math.PI), S.exhaust, ex, ey, -2.19); }
      ctx.exhausts.push([ex, ey, -2.27, 0, 0, -1, 0.03]);
    }
    // plate + third brake light on the engine cover
    add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.08, P.back(0, -0.08, -2.2).p.z - 0.008, 0, Math.PI, 0);
    ctx.tails.push(add(new THREE.BoxGeometry(0.26, 0.008, 0.012), M.tail, 0, P.top(0, -1.9).p.y + 0.01, -1.9, 0.3));
  }
  // ---- small rear wing on twin pylons
  if (ctx.keep('spoiler')) {
    const zW = -1.98, yb = P.top(0.45, zW).p.y;
    for (const s of [1, -1]) add(new THREE.BoxGeometry(0.02, 0.12, 0.1), S.carbon, s * 0.45, yb + 0.055, zW, 0.15);
    const wing = rbox(1.3, 0.018, 0.2, 0.008); add(wing, S.carbon, 0, yb + 0.12, zW - 0.03, -0.08, 0, 0, body, true);
    for (const s of [1, -1]) add(new THREE.BoxGeometry(0.012, 0.06, 0.22), S.carbon, s * 0.65, yb + 0.13, zW - 0.03);
  }
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.27, P.front(0, -0.27, 2.2).p.z + 0.006, -0.05, 0, 0);
  ctx.beamPos = [0.6, 0.0, 1.98];
  ctx.gaps = { door0: 0.62, door1: -0.46, hood: 0.86, hoodW: 0.5, boot: -1.25, side: 0.6, belt: 0.13, doorY0: -0.3 };
  ctx.wheel = { R: L.R, w: 0.255, wr: 0.3, rimR: 0.245, style: 'super', caliperMat: S.caliper };
  ctx.wind = { x: 0.6, z0: 0.78, z1: -0.04 };
  ctx.size = { w: 2.3, l: 4.9 };
}

// ============================================================ RALLY HATCH
function buildRally(ctx) {
  const { body, M, S, L, add } = ctx;
  const Z0 = -2.02, Z1 = 2.0, wf = L.zf, wr = L.zr;
  const hw = (z) => {
    let w = 0.83 + 0.08 * gauss(z, wf, 0.45) + 0.08 * gauss(z, wr, 0.45);
    if (z > 1.65) w *= 1 - 0.18 * Math.pow((z - 1.65) / 0.35, 2);
    if (z < -1.8) w *= 1 - 0.05 * Math.pow((-1.8 - z) / 0.22, 2);
    return w;
  };
  const yTop = (z) => {
    if (z > 0.9) return lerp(0.24, 0.1, Math.pow((z - 0.9) / (Z1 - 0.9), 1.5));
    return lerp(0.24, 0.3, smoothstep(0.9, -1.6, z)) + 0.0;
  };
  const yBot = (z) => z > 1.6 ? lerp(-0.3, -0.24, smoothstep(1.6, Z1, z)) : z < -1.6 ? lerp(-0.3, -0.22, smoothstep(-1.6, Z0, z)) : -0.3;
  const lowerS = {
    Z0, Z1, hw, yTop, yBot, nBot: 4.5, nTop: 3.2, tumble: 0.1, crease: 0.016, creaseA: 0.4, NZ: 130, capF: 0.15, capR: 0.08, endShrink: 0.82,
    wheels: [{ z: wf, y: L.yF, r: 0.385 }, { z: wr, y: L.yR, r: 0.385 }], sill: -0.24,
    hideTop: (cx, cy, cz, nx, ny) => ny > 0.55 && Math.abs(cx) < 0.66 && cz < 0.9 && cz > -1.98,
    trimRule: (cx, cy, cz) => (cz > 1.9 && cy < -0.12) || (cz < -1.95 && cy < -0.1),
  };
  const roofY = (z) => {
    if (z > 0.15) return lerp(0.9, 0.24, Math.pow(smoothstep(0.15, 0.92, z), 0.95));
    if (z > -1.1) return 0.9 - 0.03 * smoothstep(-0.4, -1.1, z);
    return lerp(0.87, 0.36, Math.pow(smoothstep(-1.1, -1.98, z), 1.3));
  };
  const cabinC = {
    zf: 0.92, zr: -1.98, roofY, NZ: 120, sx: 0.4, sy: 0.6, pow: 1.3,
    base: (z) => yTop(z) - 0.025,
    wBase: (z) => 0.78 * Math.min(1, hw(z) / 0.83) * lerp(0.95, 1, smoothstep(0.92, 0.6, z)),
    wRoof: (z) => lerp(0.6, 0.64, smoothstep(0.9, 0.2, z)),
    g: { wsZ: 0.17, tCorner: 0.46, band: 0.08, sideT0: 0.1, sideZ: [-1.38, 0.64], rearZ: -1.14, rearBot: -1.72, pillars: [[-0.42, 0.05]] },
  };
  ctx.loft(lowerS, cabinC);
  const P = ctx.probe;
  ctx.ext = { deck: { z: -1.86, mount: 'roof', y: P.top(0, -1.7).p.y }, hood: { z: 1.35, x: 0.3 }, front: { y: -0.31, z: 2.0 }, rear: { y: -0.29, z: -2.0 }, roof: { z: -0.4, w: 0.56, len: 1.2, lz: 0.08, lw: 1.0 }, roofY: 0.84 };
  // ---- fender flares (black plastic) and mud flaps
  for (const s of [1, -1]) for (const [z, y] of [[wf, L.yF], [wr, L.yR]]) {
    const flare = new THREE.TorusGeometry(0.4, 0.035, 6, 24, Math.PI); flare.scale(1, 1, 1.0); flare.rotateY(Math.PI / 2);
    const hx = P.side(s, y + 0.25, z).p.x;
    add(flare, S.plastic, hx - s * 0.005, y, z, 0, 0, 0);
    if (z < 0) add(new THREE.BoxGeometry(0.2, 0.16, 0.01), S.mud, s * (L.x - 0.02), y - 0.2, z - 0.4);
  }
  // ---- headlights (big rectangular), light pod on the bonnet, grille, bumper
  ctx.headL = []; ctx.indF = [];
  for (const s of [1, -1]) {
    const h = P.front(s * 0.55, 0.06, 1.95);
    const g = seat(body, h, 0.002, new THREE.Vector3(0, 0, 1));
    add(rbox(0.32, 0.11, 0.03, 0.02), S.gloss, 0, 0, -0.01, 0, 0, 0, g);
    add(rbox(0.32, 0.11, 0.032, 0.02), S.lens, 0, 0, -0.008, 0, 0, 0, g);
    for (const px of [-0.07, 0.06]) ctx.headL.push(add(cylZ(0.035, 0.035, 0.012, 16), M.head, s * px, 0.0, 0.006, 0, 0, 0, g));
    ctx.indF.push(add(new THREE.BoxGeometry(0.07, 0.025, 0.012), s > 0 ? M.indL : M.indR, s * 0.18, -0.02, 0.0, 0, 0, 0, g));
  }
  {
    const h = P.front(0, 0.02, 2.0);
    const g = seat(body, h, 0.002, new THREE.Vector3(0, 0, 1));
    add(rbox(0.52, 0.12, 0.02, 0.02), S.trim, 0, 0, -0.01, 0, 0, 0, g);
    add(new THREE.PlaneGeometry(0.49, 0.1), S.grille, 0, 0, 0.002, 0, 0, 0, g);
    const lb = seat(body, P.front(0, -0.2, 2.0), 0.002, new THREE.Vector3(0, 0, 1));
    add(rbox(1.2, 0.08, 0.03, 0.03), S.trim, 0, 0, -0.012, 0, 0, 0, lb);
    add(new THREE.PlaneGeometry(1.1, 0.06), S.grille, 0, 0, 0.004, 0, 0, 0, lb);
    // light pod: four round spot lamps on a bar across the nose
    const pz = 1.78, py = P.top(0, pz).p.y;
    add(new THREE.BoxGeometry(1.0, 0.03, 0.05), S.trim, 0, py + 0.1, pz + 0.12);
    for (const s of [1, -1]) add(new THREE.BoxGeometry(0.03, 0.12, 0.03), S.trim, s * 0.48, py + 0.05, pz + 0.1);
    for (const x of [-0.36, -0.12, 0.12, 0.36]) {
      add(cylZ(0.075, 0.08, 0.1, 18), S.gloss, x, py + 0.12, pz + 0.18);
      ctx.headL.push(add(new THREE.CircleGeometry(0.066, 18), M.head, x, py + 0.12, pz + 0.232));
      add(new THREE.TorusGeometry(0.07, 0.006, 4, 18), S.chrome, x, py + 0.12, pz + 0.233);
    }
    if (ctx.keep('front')) add(new THREE.BoxGeometry(1.55, 0.03, 0.12), S.plastic, 0, -0.31, 1.9);
  }
  // ---- roof scoop, roof vent, antenna, rear wing on the hatch, roll-cage visible through glass (cockpit adds)
  {
    if (ctx.keep('roof')) {
      const h = P.top(0, -0.15);
      const g = seat(body, h, 0.0);
      const sc = rbox(0.34, 0.07, 0.3, 0.03); add(sc, M.paint, 0, 0.03, 0, 0, 0, 0, g, true);
      add(new THREE.PlaneGeometry(0.28, 0.045), S.blackout, 0, 0.035, 0.151, 0, 0, 0, g);
    }
    add(new THREE.CylinderGeometry(0.004, 0.004, 0.28, 6), S.trim, 0.3, 0.14, -0.9, -0.3, 0, 0);
    const wz = -1.86, wy = P.top(0, -1.7).p.y;
    if (ctx.keep('spoiler')) {
      for (const s of [1, -1]) add(new THREE.BoxGeometry(0.03, 0.06, 0.18), S.plastic, s * 0.52, wy + 0.02, wz + 0.05);
      add(rbox(1.36, 0.03, 0.3, 0.012), S.plastic, 0, wy + 0.065, wz, 0.12, 0, 0, body, true);
      for (const s of [1, -1]) add(new THREE.BoxGeometry(0.014, 0.12, 0.34), S.plastic, s * 0.68, wy + 0.07, wz);
    }
  }
  // ---- side: mirrors, handles, number panel
  for (const s of [1, -1]) {
    const mz = 0.62, my = 0.38;
    const ms = P.side(s, my - 0.05, mz);
    add(new THREE.BoxGeometry(0.1, 0.03, 0.06), S.plastic, ms.p.x + s * 0.03, my - 0.03, mz);
    const mh = rbox(0.17, 0.11, 0.08, 0.03); add(mh, S.plastic, ms.p.x + s * 0.12, my + 0.02, mz - 0.01);
    add(new THREE.PlaneGeometry(0.15, 0.09), S.mirrorGlass, ms.p.x + s * 0.12, my + 0.02, mz - 0.052, 0, Math.PI, 0);
    ctx.indF.push(add(new THREE.BoxGeometry(0.04, 0.012, 0.01), s > 0 ? M.indL : M.indR, ms.p.x + s * 0.16, my + 0.0, mz + 0.03));
    const dh = P.side(s, 0.22, -0.1);
    add(new THREE.BoxGeometry(0.01, 0.025, 0.13), S.trim, dh.p.x + s * 0.002, 0.22, -0.1);
    const np = P.side(s, 0.02, 0.15);
    const g = seat(body, np, 0.002, new THREE.Vector3(1 * s, 0, 0));
    add(new THREE.CircleGeometry(0.13, 24), ctx.numberMat, 0, 0, 0, 0, s > 0 ? Math.PI / 2 : -Math.PI / 2, 0, g);
  }
  // ---- rear: tall tail lamps, bumper, twin exhaust, tow hook
  ctx.tails = []; ctx.revL = []; ctx.indRear = [];
  for (const s of [1, -1]) {
    const h = P.back(s * 0.66, 0.42, -2.0);
    const g = seat(body, h, 0.002, new THREE.Vector3(0, 0, -1));
    add(rbox(0.16, 0.3, 0.03, 0.03), S.tailLens, 0, 0, -0.008, 0, 0, 0, g);
    ctx.tails.push(add(rbox(0.12, 0.12, 0.01, 0.02), M.tail, 0, 0.06, -0.022, 0, 0, 0, g));
    ctx.indRear.push(add(new THREE.BoxGeometry(0.1, 0.05, 0.01), s > 0 ? M.indL : M.indR, 0, -0.06, -0.022, 0, 0, 0, g));
    ctx.revL.push(add(new THREE.BoxGeometry(0.08, 0.035, 0.01), M.reverse, 0, -0.115, -0.022, 0, 0, 0, g));
  }
  add(new THREE.BoxGeometry(1.6, 0.14, 0.1), S.plastic, 0, -0.22, P.back(0, -0.22, -2.0).p.z + 0.02);
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, 0.12, P.back(0, 0.12, -2.0).p.z - 0.008, 0, Math.PI, 0);
  for (const ex of [0.38, 0.5]) { if (ctx.keep('exhaust')) { add(cylZ(0.04, 0.042, 0.16, 16, true), S.chrome, -ex, -0.27, -2.0); add(new THREE.CircleGeometry(0.036, 12).rotateY(Math.PI), S.exhaust, -ex, -0.27, -1.98); } ctx.exhausts.push([-ex, -0.27, -2.08, 0, 0, -1, 0.036]); }
  add(new THREE.TorusGeometry(0.03, 0.008, 6, 12), S.caliperRed, 0.3, -0.3, -2.07, 0, Math.PI / 2, 0);
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.19, P.front(0, -0.19, 2.0).p.z + 0.03, 0, 0, 0);
  ctx.tails.push(add(new THREE.BoxGeometry(0.3, 0.014, 0.012), M.tail, 0, roofY(-1.62) - 0.025, -1.66, 0.6));
  ctx.beamPos = [0.55, 0.06, 1.98];
  ctx.gaps = { door0: 0.6, door1: -0.4, hood: 0.94, hoodW: 0.58, boot: -1.82, side: 0.6, belt: 0.3, doorY0: -0.22, livery: 1, liveryColor: 0x1f5fff, liveryColor2: 0xff7a1a };
  ctx.wheel = { R: L.R, w: 0.225, rimR: 0.215, style: 'rally', rimMat: S.rimGold, caliperMat: S.caliperRed };
  ctx.wind = { x: 0.66, z0: 0.9, z1: 0.17 };
  ctx.size = { w: 2.1, l: 4.4 };
}

// ============================================================ MUSCLE
function buildMuscle(ctx) {
  const { body, M, S, L, add } = ctx;
  const Z0 = -2.42, Z1 = 2.4, wf = L.zf, wr = L.zr;
  const hw = (z) => {
    let w = 0.9 + 0.035 * gauss(z, wf, 0.6) + 0.07 * gauss(z, wr, 0.6) - 0.012 * gauss(z, -0.1, 0.6);
    if (z > 2.05) w *= 1 - 0.07 * Math.pow((z - 2.05) / 0.35, 2);
    if (z < -2.1) w *= 1 - 0.06 * Math.pow((-2.1 - z) / 0.32, 2);
    return w;
  };
  const yTop = (z) => {
    if (z > 0.62) return lerp(0.23, 0.19, smoothstep(0.62, Z1, z)) + 0.035 * gauss(z, 1.3, 0.55) * 0;
    if (z > -1.25) return lerp(0.23, 0.26, smoothstep(0.62, -1.25, z));
    return 0.26 + 0.035 * gauss(z, -2.32, 0.1);
  };
  const yBot = (z) => z > 2.0 ? lerp(-0.34, -0.25, smoothstep(2.0, Z1, z)) : z < -2.0 ? lerp(-0.34, -0.24, smoothstep(-2.0, Z0, z)) : -0.34;
  const lowerS = {
    Z0, Z1, hw, yTop, yBot, nBot: 4, nTop: 4.2, tumble: 0.05, crease: 0.02, creaseA: 0.55, NZ: 150, capF: 0.06, capR: 0.07, endShrink: 0.92, endSquash: 0.9,
    wheels: [{ z: wf, y: L.yF, r: 0.39 }, { z: wr, y: L.yR, r: 0.395 }], sill: -0.28,
    deform: (x, y, z, xf, yf) => {
      // power bulge on the bonnet + coke-bottle rear haunch
      if (yf > 0.6) y += 0.04 * smoothstep(0.62, 0.9, z) * (1 - smoothstep(1.9, 2.3, z)) * Math.exp(-Math.pow(x / 0.28, 4));
      return [x, y];
    },
    hideTop: (cx, cy, cz, nx, ny) => ny > 0.55 && Math.abs(cx) < 0.64 && cz < 0.62 && cz > -1.62,
    trimRule: () => false,
  };
  const roofY = (z) => {
    if (z > -0.15) return lerp(0.74, 0.23, Math.pow(smoothstep(-0.15, 0.62, z), 0.85));
    if (z > -0.85) return 0.74;
    return lerp(0.74, 0.27, Math.pow(smoothstep(-0.85, -1.62, z), 1.05));
  };
  const cabinC = {
    zf: 0.62, zr: -1.62, roofY, NZ: 120, sx: 0.32, sy: 0.6, pow: 1.2,
    base: (z) => yTop(z) - 0.025,
    wBase: (z) => 0.8 * Math.min(1, hw(z) / 0.9),
    wRoof: () => 0.62,
    g: { wsZ: -0.13, tCorner: 0.46, band: 0.08, sideT0: 0.1, sideZ: [-1.1, 0.4], rearZ: -0.87, rearBot: -1.42 },
  };
  ctx.loft(lowerS, cabinC);
  const P = ctx.probe;
  ctx.ext = { deck: { z: -2.18, mount: 'deck' }, hood: { z: 1.3, x: 0.3 }, front: { y: -0.22, z: 2.4 }, rear: { y: -0.25, z: -2.4 }, roof: { z: -0.5, w: 0.55, len: 1.0, lz: 0.0, lw: 1.0 }, roofY: 0.68 };
  // ---- chrome bumpers, wide grille with quad round headlamps, bonnet scoop
  ctx.headL = []; ctx.indF = [];
  const zf = P.front(0, 0.0, 2.4).p.z;
  add(rbox(1.78, 0.2, 0.05, 0.02), S.trim, 0, 0.03, zf - 0.006);
  add(new THREE.PlaneGeometry(1.7, 0.17), S.grille, 0, 0.03, zf + 0.022);
  for (const s of [1, -1]) for (const x of [0.62, 0.42]) {
    add(cylZ(0.072, 0.075, 0.05, 20), S.chrome, s * x, 0.03, zf + 0.02);
    ctx.headL.push(add(new THREE.CircleGeometry(0.06, 20), M.head, s * x, 0.03, zf + 0.046));
    add(new THREE.CircleGeometry(0.064, 20), S.lens, s * x, 0.03, zf + 0.05);
  }
  add(rbox(1.86, 0.08, 0.1, 0.03), S.chrome, 0, -0.17, P.front(0, -0.17, 2.4).p.z - 0.01);
  for (const s of [1, -1]) ctx.indF.push(add(rbox(0.16, 0.04, 0.02, 0.012), s > 0 ? M.indL : M.indR, s * 0.55, -0.24, zf + 0.01));
  if (ctx.keep('hood')) {
    const h = P.top(0, 1.25);
    const g = seat(body, h, -0.005);
    add(rbox(0.36, 0.07, 0.6, 0.03), M.paint, 0, 0.028, 0, 0, 0, 0, g, true);
    add(new THREE.PlaneGeometry(0.3, 0.045), S.blackout, 0, 0.033, 0.301, 0, 0, 0, g);
  }
  // ---- side: chrome trim, mirrors, handles, side exhaust tips
  for (const s of [1, -1]) {
    const tr = P.side(s, -0.27, 0);
    add(new THREE.BoxGeometry(0.008, 0.012, 3.4), S.chrome, tr.p.x + s * 0.002, -0.24, -0.05);
    const mz = 0.45, my = 0.3;
    const ms = P.side(s, my, mz);
    add(new THREE.CylinderGeometry(0.01, 0.014, 0.06, 8), S.chrome, ms.p.x + s * 0.01, my + 0.02, mz, 0, 0, s * 0.6);
    add(cylZ(0.06, 0.055, 0.05, 18), S.chrome, ms.p.x + s * 0.04, my + 0.05, mz);
    add(new THREE.CircleGeometry(0.052, 18).rotateY(Math.PI), S.mirrorGlass, ms.p.x + s * 0.04, my + 0.05, mz - 0.026);
    const dh = P.side(s, 0.17, -0.42);
    add(capsuleX(0.008, 0.08).rotateY(Math.PI / 2), S.chrome, dh.p.x, 0.17, -0.42);
  }
  // ---- rear: full-width lamp panel, chrome bumper, dual exhausts, plate
  ctx.tails = []; ctx.revL = []; ctx.indRear = [];
  const zb = P.back(0, 0.05, -2.4).p.z;
  add(rbox(1.7, 0.16, 0.03, 0.02), S.trim, 0, 0.07, zb + 0.004);
  for (const s of [1, -1]) {
    for (const x of [0.33, 0.55, 0.77]) ctx.tails.push(add(rbox(0.19, 0.1, 0.012, 0.02), M.tail, s * x, 0.07, zb - 0.012));
    ctx.indRear.push(add(rbox(0.16, 0.04, 0.012, 0.01), s > 0 ? M.indL : M.indR, s * 0.62, -0.04, zb - 0.01));
    ctx.revL.push(add(new THREE.BoxGeometry(0.08, 0.04, 0.01), M.reverse, s * 0.12, 0.07, zb - 0.014));
    if (ctx.keep('exhaust')) { add(cylZ(0.042, 0.046, 0.18, 16, true), S.chrome, s * 0.55, -0.3, zb + 0.02);
    add(new THREE.CircleGeometry(0.038, 12).rotateY(Math.PI), S.exhaust, s * 0.55, -0.3, zb + 0.04); }
    ctx.exhausts.push([s * 0.55, -0.3, zb - 0.07, 0, 0, -1, 0.04]);
  }
  add(rbox(1.86, 0.08, 0.1, 0.03), S.chrome, 0, -0.17, P.back(0, -0.17, -2.4).p.z + 0.01);
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.06, zb - 0.012, 0, Math.PI, 0);
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.26, zf + 0.085, 0, 0, 0);
  ctx.beamPos = [0.52, 0.03, 2.4];
  ctx.gaps = { door0: 0.58, door1: -0.55, hood: 0.66, hoodW: 0.62, boot: -1.7, side: 0.66, belt: 0.24, doorY0: -0.26, livery: 2, liveryColor: 0xf2f2f2, metal: 0.4, rough: 0.28 };
  ctx.wheel = { R: L.R, w: 0.255, wr: 0.285, rimR: 0.24, style: 'muscle', rimMat: S.chrome, caliperMat: S.caliperRed };
  ctx.wind = { x: 0.62, z0: 0.6, z1: -0.13 };
  ctx.size = { w: 2.3, l: 5.2 };
}

// ============================================================ SUV
function buildSuv(ctx) {
  const { body, M, S, L, add } = ctx;
  const Z0 = -2.37, Z1 = 2.36, wf = L.zf, wr = L.zr;
  const hw = (z) => {
    let w = 0.93 + 0.04 * gauss(z, wf, 0.55) + 0.04 * gauss(z, wr, 0.55);
    if (z > 2.12) w *= 1 - 0.06 * Math.pow((z - 2.12) / 0.24, 2);
    return w;
  };
  const yTop = (z) => z > 0.95 ? lerp(0.32, 0.25, smoothstep(0.95, Z1, z)) : lerp(0.32, 0.36, smoothstep(0.95, -2.0, z));
  const yBot = (z) => z > 1.95 ? lerp(-0.3, -0.12, smoothstep(1.95, Z1, z)) : z < -1.95 ? lerp(-0.3, -0.15, smoothstep(-1.95, Z0, z)) : -0.3;
  const lowerS = {
    Z0, Z1, hw, yTop, yBot, nBot: 6, nTop: 5, tumble: 0.04, crease: 0.018, creaseA: 0.5, NZ: 130, capF: 0.08, capR: 0.05, endShrink: 0.9, endSquash: 0.92,
    wheels: [{ z: wf, y: L.yF, r: 0.46 }, { z: wr, y: L.yR, r: 0.46 }], sill: -0.12,
    hideTop: (cx, cy, cz, nx, ny) => ny > 0.55 && Math.abs(cx) < 0.74 && cz < 0.95 && cz > -2.33,
    trimRule: () => false,
  };
  const roofY = (z) => {
    if (z > 0.22) return lerp(1.08, 0.33, Math.pow(smoothstep(0.22, 0.95, z), 0.95));
    if (z > -2.15) return 1.08 - 0.015 * smoothstep(-0.8, -2.15, z);
    return lerp(1.065, 0.45, smoothstep(-2.15, -2.33, z));
  };
  const cabinC = {
    zf: 0.95, zr: -2.33, roofY, NZ: 130, sx: 0.3, sy: 0.45, pow: 1.2,
    base: (z) => yTop(z) - 0.025,
    wBase: (z) => 0.88 * Math.min(1, hw(z) / 0.93),
    wRoof: () => 0.78,
    g: { wsZ: 0.24, tCorner: 0.42, band: 0.08, sideT0: 0.08, sideZ: [-2.1, 0.68], rearZ: -2.16, rearBot: -2.3, pillars: [[-0.3, 0.07], [-1.45, 0.08]] },
  };
  ctx.loft(lowerS, cabinC);
  const P = ctx.probe;
  ctx.ext = { deck: { z: -2.25, mount: 'roof', y: roofY(-2.15) }, hood: { z: 1.5, x: 0.35 }, front: { y: -0.25, z: 2.4, bw: 1.5, bh: 0.62, r: 0.032 }, rear: { y: -0.27, z: -2.37 }, roof: { z: -0.9, w: 0.66, len: 2.0, lz: 0.12, lw: 1.25, lamps: 8 }, roofY: 1.0 };
  // ---- cladding: arch flares, sill rails, skid plates
  for (const s of [1, -1]) for (const [z, y] of [[wf, L.yF], [wr, L.yR]]) {
    const flare = new THREE.TorusGeometry(0.47, 0.045, 6, 24, Math.PI); flare.rotateY(Math.PI / 2);
    add(flare, S.plastic, P.side(s, y + 0.3, z).p.x - s * 0.01, y, z);
  }
  for (const s of [1, -1]) add(cylZ(0.03, 0.03, 1.55, 10), S.steel, s * 0.86, -0.36, -0.12);
  add(new THREE.BoxGeometry(1.0, 0.03, 0.5), S.steel, 0, -0.34, 2.05, 0.2);
  // ---- front: upright grille with bars, square lamps, tow hooks, bumper
  ctx.headL = []; ctx.indF = [];
  const zf = P.front(0, 0.12, 2.36).p.z;
  add(rbox(0.86, 0.26, 0.04, 0.02), S.trim, 0, 0.12, zf);
  for (let k = 0; k < 5; k++) add(new THREE.BoxGeometry(0.82, 0.018, 0.02), S.chrome, 0, 0.03 + k * 0.045, zf + 0.022);
  for (const s of [1, -1]) {
    add(rbox(0.26, 0.17, 0.05, 0.02), S.gloss, s * 0.66, 0.13, zf - 0.01);
    ctx.headL.push(add(new THREE.CircleGeometry(0.065, 20), M.head, s * 0.66, 0.13, zf + 0.018));
    add(new THREE.TorusGeometry(0.075, 0.008, 4, 20), M.drl, s * 0.66, 0.13, zf + 0.02);
    add(rbox(0.26, 0.17, 0.02, 0.02), S.lens, s * 0.66, 0.13, zf + 0.022);
    ctx.indF.push(add(new THREE.BoxGeometry(0.12, 0.04, 0.02), s > 0 ? M.indL : M.indR, s * 0.66, 0.0, zf + 0.01));
    add(new THREE.TorusGeometry(0.035, 0.012, 6, 12), S.caliperRed, s * 0.5, -0.26, zf + 0.06, 0, Math.PI / 2, 0);
  }
  add(rbox(1.9, 0.16, 0.18, 0.04), S.plastic, 0, -0.16, zf + 0.02);
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.16, zf + 0.112);
  // ---- roof rails, mirrors, handles, side step
  const ry = roofY(-0.8);
  for (const s of [1, -1]) {
    if (ctx.parts.roof !== 'rack') {
      add(cylZ(0.016, 0.016, 2.2, 8), S.steel, s * 0.66, ry + 0.07, -0.95);
      for (const z of [0.12, -0.95, -2.0]) add(new THREE.BoxGeometry(0.04, 0.07, 0.06), S.plastic, s * 0.66, ry + 0.035, z);
    }
    const mz = 0.72, my = 0.46;
    const ms = P.side(s, my - 0.04, mz);
    add(new THREE.BoxGeometry(0.12, 0.04, 0.06), S.plastic, ms.p.x + s * 0.05, my - 0.03, mz);
    add(rbox(0.12, 0.2, 0.1, 0.03), S.plastic, ms.p.x + s * 0.14, my + 0.05, mz - 0.01);
    add(new THREE.PlaneGeometry(0.1, 0.17), S.mirrorGlass, ms.p.x + s * 0.14, my + 0.05, mz - 0.062, 0, Math.PI, 0);
    ctx.indF.push(add(new THREE.BoxGeometry(0.03, 0.012, 0.01), s > 0 ? M.indL : M.indR, ms.p.x + s * 0.19, my, mz + 0.04));
    for (const z of [-0.05, -1.25]) { const dh = P.side(s, 0.28, z); add(new THREE.BoxGeometry(0.014, 0.03, 0.15), S.plastic, dh.p.x + s * 0.004, 0.28, z); }
    add(new THREE.BoxGeometry(0.16, 0.03, 1.4), S.plastic, s * 0.86, -0.27, -0.12);
  }
  // ---- rear: vertical lamps, spare wheel, bumper, single exhaust
  ctx.tails = []; ctx.revL = []; ctx.indRear = [];
  const zb = P.back(0, 0.3, -2.36).p.z;
  for (const s of [1, -1]) {
    add(rbox(0.12, 0.42, 0.03, 0.02), S.tailLens, s * 0.82, 0.42, zb - 0.0);
    ctx.tails.push(add(rbox(0.09, 0.16, 0.012, 0.015), M.tail, s * 0.82, 0.52, zb - 0.016));
    ctx.indRear.push(add(new THREE.BoxGeometry(0.08, 0.08, 0.012), s > 0 ? M.indL : M.indR, s * 0.82, 0.36, zb - 0.016));
    ctx.revL.push(add(new THREE.BoxGeometry(0.08, 0.06, 0.012), M.reverse, s * 0.82, 0.26, zb - 0.016));
  }
  {
    const sw = makeWheel({ R: 0.37, w: 0.22, rimR: 0.24, style: 'suv', rimMat: S.rimDark, lod: 1 }, false);
    sw.rotation.y = Math.PI / 2; sw.position.set(0, 0.38, zb - 0.14);
    body.add(sw);
    add(cylZ(0.38, 0.38, 0.05, 24), S.plastic, 0, 0.38, zb - 0.27);
  }
  add(rbox(1.92, 0.18, 0.16, 0.04), S.plastic, 0, -0.17, zb + 0.0);
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, 0.0, zb - 0.01, 0, Math.PI, 0);
  if (ctx.keep('exhaust')) add(cylZ(0.04, 0.042, 0.14, 14, true), S.chrome, -0.6, -0.3, zb + 0.03);
  ctx.exhausts.push([-0.6, -0.3, zb - 0.04, 0, 0, -1, 0.04]);
  ctx.tails.push(add(new THREE.BoxGeometry(0.3, 0.014, 0.012), M.tail, 0, ry + 0.0, -2.31));
  ctx.beamPos = [0.66, 0.13, 2.36];
  ctx.gaps = { door0: 0.72, door1: -1.42, hood: 0.98, hoodW: 0.7, boot: -2.33, side: 0.72, belt: 0.35, doorY0: -0.2, metal: 0.35, rough: 0.4 };
  ctx.wheel = { R: L.R, w: 0.26, rimR: 0.245, style: 'suv', rimMat: S.rimDark, caliperMat: S.caliper };
  ctx.wind = { x: 0.78, z0: 0.93, z1: 0.24 };
  ctx.size = { w: 2.4, l: 5.1 };
}

// ============================================================ TRUCK (cab-over semi tractor)
function buildTruck(ctx) {
  const { body, M, S, L, add } = ctx;
  const G = -1.1;
  const cabF = 3.12, cabR = 1.02, cabB = 0.1, cabT = 1.9, cabW = 1.22;
  // chassis rails, cross members, fifth wheel, fuel / air tanks, battery box
  for (const s of [1, -1]) add(new THREE.BoxGeometry(0.1, 0.28, 6.0), S.trim, s * 0.42, -0.42, -0.1, 0, 0, 0, body, true);
  for (const z of [2.3, 0.6, -0.8, -2.0, -3.0]) add(new THREE.BoxGeometry(0.84, 0.18, 0.08), S.trim, 0, -0.42, z);
  add(new THREE.CylinderGeometry(0.6, 0.6, 0.06, 28), S.steel, 0, -0.18, -2.2, 0, 0, 0, body, true);
  add(new THREE.BoxGeometry(0.06, 0.05, 0.5), S.trim, 0, -0.14, -2.62);
  for (const s of [1, -1]) {
    add(cylZ(0.29, 0.29, 1.3, 24), S.chrome, s * 0.85, -0.5, -0.45, 0, 0, 0, body, true);
    for (const z of [-1.0, 0.1]) add(cylZ(0.3, 0.3, 0.04, 24), S.trim, s * 0.85, -0.5, z);
    add(cylZ(0.12, 0.12, 0.7, 14), S.steel, s * 0.62, -0.62, 0.55);
    // mud guards (quarter fenders) over the duals
    const mg = new THREE.CylinderGeometry(0.62, 0.62, 0.64, 20, 1, true, Math.PI * 0.2, Math.PI * 0.65); mg.rotateZ(Math.PI / 2);
    mg.scale(1, 1, 1); add(mg, S.plastic, s * L.x, L.yR, L.zr);
    const fg = new THREE.CylinderGeometry(0.6, 0.6, 0.4, 20, 1, true, Math.PI * 0.05, Math.PI * 0.9); fg.rotateZ(Math.PI / 2);
    add(fg, S.plastic, s * L.x, L.yF, L.zf);
    add(new THREE.BoxGeometry(0.62, 0.42, 0.012), S.mud, s * L.x, L.yR - 0.28, L.zr - 0.62);
    // steps
    for (const [y, z] of [[-0.62, 1.45], [-0.25, 1.5]]) add(new THREE.BoxGeometry(0.34, 0.03, 0.24), S.steel, s * 1.05, y, z);
  }
  // exhaust stack + air intake behind the cab
  add(new THREE.CylinderGeometry(0.075, 0.075, 2.3, 16, 1, true), S.chrome, -1.0, 1.05, 0.88);
  if (!ctx.keep('exhaust')) { add(new THREE.CylinderGeometry(0.075, 0.075, 2.3, 16, 1, true), S.chrome, 1.0, 1.05, 0.88); ctx.exhausts.push([1.0, 2.2, 0.88, 0, 1, 0, 0.075]); }
  ctx.exhausts.push([-1.0, 2.2, 0.88, 0, 1, 0, 0.075]);
  add(new THREE.CylinderGeometry(0.085, 0.085, 0.5, 16, 1, true), S.steel, -1.0, 0.4, 0.88);
  add(new THREE.CylinderGeometry(0.11, 0.11, 1.2, 16), S.trim, 1.0, 1.0, 0.88);
  // cab shell (painted) - a bevelled box with a sloped front and a roof fairing
  const cab = rbox(cabW * 2, cabT - cabB, cabF - cabR, 0.12, 3);
  add(cab, M.paint, 0, (cabT + cabB) / 2, (cabF + cabR) / 2, 0, 0, 0, body, true);
  ctx.ext = { front: { y: -0.45, z: cabF + 0.25, bw: 2.3, bh: 0.78, r: 0.045 }, roof: { z: cabF - 0.6, lz: cabF - 0.12, ly: cabT - 0.02, lw: 1.9, lamps: 8 }, hw: () => cabW };
  // roof fairing (aero deflector)
  if (ctx.keep('spoiler')) {
    const sh = new THREE.Shape();
    sh.moveTo(cabF - 0.25, 0); sh.lineTo(cabR + 0.05, 0); sh.lineTo(cabR + 0.05, 0.62); sh.quadraticCurveTo(cabR + 0.9, 0.66, cabF - 0.25, 0.08); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: cabW * 2 - 0.2, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 10 });
    g.translate(0, 0, -(cabW * 2 - 0.2) / 2); g.rotateY(-Math.PI / 2);
    add(g, M.paint, 0, cabT - 0.02, 0, 0, 0, 0, body, true);
    // the fairing extrudes along x after the rotation; z values came from the shape
  }
  // windscreen (flat, slightly raked), side windows, sleeper windows
  const wy0 = 0.82, wy1 = 1.62, wz0 = cabF + 0.012, wz1 = cabF + 0.012;
  const ws = new THREE.PlaneGeometry(cabW * 2 - 0.22, wy1 - wy0);
  const wm = add(ws, S.glass, 0, (wy0 + wy1) / 2, cabF + 0.012);
  ctx.glassMeshes = [wm];
  add(new THREE.BoxGeometry(0.03, 0.05, 0.02), S.trim, 0, (wy0 + wy1) / 2, cabF + 0.012);
  for (const s of [1, -1]) {
    const sw = new THREE.PlaneGeometry(1.0, 0.72);
    ctx.glassMeshes.push(add(sw, S.glass, s * (cabW + 0.004), 1.18, cabF - 0.62, 0, s * Math.PI / 2, 0));
    add(new THREE.PlaneGeometry(0.3, 0.22), S.glass, s * (cabW + 0.004), 1.35, cabR + 0.35, 0, s * Math.PI / 2, 0);
    // door seams + handle + grab rail
    add(new THREE.BoxGeometry(0.004, 1.55, 0.008), S.trim, s * (cabW + 0.002), 0.78, cabF - 1.22);
    add(new THREE.BoxGeometry(0.004, 1.55, 0.008), S.trim, s * (cabW + 0.002), 0.78, cabF - 0.08);
    add(new THREE.BoxGeometry(0.02, 0.03, 0.16), S.chrome, s * (cabW + 0.012), 0.62, cabF - 1.0);
    add(new THREE.CylinderGeometry(0.014, 0.014, 0.7, 8), S.chrome, s * (cabW + 0.04), 0.65, cabF - 1.3);
    // big mirrors on arms (main + wide-angle)
    const ax = s * (cabW + 0.36);
    add(new THREE.BoxGeometry(0.4, 0.025, 0.025), S.trim, s * (cabW + 0.18), 1.62, cabF - 0.18, 0, 0, s * -0.12);
    add(new THREE.BoxGeometry(0.4, 0.025, 0.025), S.trim, s * (cabW + 0.18), 0.95, cabF - 0.18, 0, 0, s * 0.12);
    add(rbox(0.2, 0.5, 0.06, 0.03), S.plastic, ax, 1.3, cabF - 0.18);
    add(new THREE.PlaneGeometry(0.17, 0.46), S.mirrorGlass, ax, 1.3, cabF - 0.212, 0, Math.PI, 0);
    add(rbox(0.18, 0.16, 0.05, 0.02), S.plastic, ax, 0.92, cabF - 0.12);
    add(new THREE.PlaneGeometry(0.15, 0.13), S.mirrorGlass, ax, 0.92, cabF - 0.147, 0, Math.PI, 0);
  }
  // sun visor, roof marker lights, horns
  add(new THREE.BoxGeometry(cabW * 2 + 0.02, 0.04, 0.26), M.paint, 0, wy1 + 0.1, cabF + 0.1, -0.15);
  ctx.markers = [];
  for (let k = -2; k <= 2; k++) ctx.markers.push(add(rbox(0.09, 0.04, 0.05, 0.015), M.marker, k * 0.32, wy1 + 0.16, cabF + 0.16));
  for (const s of [1, -1]) add(cylZ(0.03, 0.05, 0.36, 10), S.chrome, s * 0.4, cabT + 0.05, cabF - 0.6);
  // grille, badge-free emblem plate, bumper with headlamps, fog lamps
  ctx.headL = []; ctx.indF = [];
  add(rbox(1.5, 0.72, 0.04, 0.04), S.trim, 0, 0.32, cabF + 0.02);
  for (let k = 0; k < 6; k++) add(new THREE.BoxGeometry(1.42, 0.03, 0.03), S.chrome, 0, 0.04 + k * 0.11, cabF + 0.045);
  add(rbox(cabW * 2 + 0.06, 0.36, 0.3, 0.06), S.plastic, 0, -0.38, cabF + 0.05, 0, 0, 0, body, true);
  for (const s of [1, -1]) {
    add(rbox(0.42, 0.16, 0.04, 0.03), S.gloss, s * 0.86, -0.3, cabF + 0.19);
    for (const x of [0.76, 0.96]) ctx.headL.push(add(new THREE.CircleGeometry(0.055, 18), M.head, s * x, -0.3, cabF + 0.212));
    add(rbox(0.42, 0.16, 0.02, 0.03), S.lens, s * 0.86, -0.3, cabF + 0.215);
    ctx.indF.push(add(new THREE.BoxGeometry(0.12, 0.05, 0.02), s > 0 ? M.indL : M.indR, s * 1.1, -0.3, cabF + 0.2));
    add(cylZ(0.05, 0.05, 0.04, 14), S.chrome, s * 0.45, -0.45, cabF + 0.2);
    ctx.indF.push(add(new THREE.BoxGeometry(0.02, 0.06, 0.16), s > 0 ? M.indL : M.indR, s * (cabW + 0.01), 0.12, cabF - 0.25));
  }
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.43, cabF + 0.202);
  // rear: lamp bar on the chassis end, plate, mud flaps already, cab back wall details
  ctx.tails = []; ctx.revL = []; ctx.indRear = [];
  add(new THREE.BoxGeometry(2.1, 0.12, 0.08), S.trim, 0, -0.5, -3.08);
  for (const s of [1, -1]) {
    ctx.tails.push(add(new THREE.BoxGeometry(0.22, 0.08, 0.02), M.tail, s * 0.82, -0.5, -3.13));
    ctx.indRear.push(add(new THREE.BoxGeometry(0.12, 0.08, 0.02), s > 0 ? M.indL : M.indR, s * 0.58, -0.5, -3.13));
    ctx.revL.push(add(new THREE.BoxGeometry(0.08, 0.08, 0.02), M.reverse, s * 0.4, -0.5, -3.13));
  }
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.66, -3.1, 0, Math.PI, 0);
  ctx.tails.push(add(new THREE.BoxGeometry(0.5, 0.03, 0.02), M.tail, 0, cabT - 0.15, cabR - 0.02));
  ctx.noLoft = true;
  ctx.beamPos = [0.86, -0.3, 3.3];
  ctx.gaps = { door0: 9, door1: 9, hood: 9, hoodW: 0, boot: -9, side: 9, metal: 0.25, rough: 0.35 };
  ctx.wheel = { R: L.R, w: 0.3, rimR: 0.29, style: 'truck', rimMat: S.steel, dualRear: true };
  ctx.wind = { plane: true, x: cabW - 0.12, y0: wy0, y1: wy1, z0: wz0, z1: wz1 };
  ctx.size = { w: 3.0, l: 7.0 };
  ctx.cab = { cabF, cabR, cabB, cabT, cabW };
}

const BUILDERS = { supercar: buildSupercar, truck: buildTruck, rally: buildRally, muscle: buildMuscle, suv: buildSuv, coupe: buildCoupe, sedan: buildSedan, hatch: buildHatch, pickup: buildPickup, gt: buildGt };

// v6 emblem (original design: a chrome ring around a blue chevron "drift" mark)
let EMBLEM = null;
function emblemMat() {
  if (EMBLEM) return EMBLEM;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(54, 48, 8, 64, 64, 64); g.addColorStop(0, '#f4f6fa'); g.addColorStop(0.8, '#8d949e'); g.addColorStop(1, '#3a3f46');
  c.fillStyle = g; c.beginPath(); c.arc(64, 64, 63, 0, 7); c.fill();
  c.fillStyle = '#0d2f8a'; c.beginPath(); c.arc(64, 64, 50, 0, 7); c.fill();
  c.fillStyle = '#e9eef6'; c.beginPath(); c.moveTo(30, 82); c.lineTo(64, 40); c.lineTo(98, 82); c.lineTo(84, 82); c.lineTo(64, 58); c.lineTo(44, 82); c.closePath(); c.fill();
  c.fillStyle = '#5ec8ff'; c.fillRect(46, 88, 36, 6);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  EMBLEM = new THREE.MeshStandardMaterial({ map: t, roughness: 0.25, metalness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  return EMBLEM;
}
// number roundel for the rally car
let NUMBER_MAT = null;
function numberMat() {
  if (NUMBER_MAT) return NUMBER_MAT;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.beginPath(); c.arc(64, 64, 62, 0, Math.PI * 2); c.fill();
  c.lineWidth = 6; c.strokeStyle = '#1f5fff'; c.stroke();
  c.fillStyle = '#0b1530'; c.font = '900 72px Vazirmatn, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('۷', 64, 70);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  NUMBER_MAT = new THREE.MeshStandardMaterial({ map: t, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 });
  return NUMBER_MAT;
}

// ================================================================ model
// v5: clear coat off on Battery/Low (set by the game before models are built)
export const PAINT_OPTS = { clearcoat: true };
export class VehicleModel {
  // opts: { lod: 0 full / 1 traffic, parts: garage parts {slot: option} }
  constructor(id = 'supercar', paintHex, opts = {}) {
    this.id = BUILDERS[id] ? id : 'supercar';
    this.lod = opts.lod || 0;
    const parts = partsOf({ vehicle: this.id, parts: opts.parts || {} });
    this.parts = parts;
    const p = buildParams({ ...defaultTune(this.id), parts });
    this.p = p;
    const L = wheelLayout(p);
    this.layout = L;
    const S = sharedMaterials();
    this.S = S;
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    const partsG = new THREE.Group();
    this.body.add(partsG);
    const ctx = { body: partsG, S, L, vehicleId: this.id, add: adder(partsG), numberMat: numberMat(), parts, keep: (slot) => parts[slot] === 'stock', exhausts: [] };
    // builders need the paint material up front; gaps come back from the builder (set below)
    ctx.M = carMaterials(paintHex || defaultTune(this.id).paint);
    this.mats = ctx.M;
    ctx.loft = (lowerS, cabinC) => {
      // wide body: flared arches over the wider track (the cabin keeps its own width)
      if (parts.body === 'wide') { const hw0 = lowerS.hw; lowerS.hw = (z) => hw0(z) + 0.036 * gauss(z, L.zf, 0.42) + 0.044 * gauss(z, L.zr, 0.46); }
      ctx.hwFn = lowerS.hw;
      const lower = new THREE.Mesh(loftLower(lowerS), [ctx.M.paint, S.trim, S.hidden]);
      lower.castShadow = true; lower.receiveShadow = true; lower.userData.keep = true;
      const cabin = new THREE.Mesh(loftCabin(cabinC), [ctx.M.paint, S.glass]);
      cabin.castShadow = true; cabin.userData.keep = true;
      this.body.add(lower); this.body.add(cabin);
      this.shell = { lower, cabin };
      lower.updateMatrixWorld(true); cabin.updateMatrixWorld(true);
      ctx.probe = new Probe([lower, cabin]);
      this.roofY = cabinC.roofY; this.yTop = lowerS.yTop;
    };
    BUILDERS[this.id](ctx);
    // garage parts seated on this body (baked below with the other small parts)
    if (ctx.ext) {
      if (!ctx.ext.hw && ctx.hwFn) ctx.ext.hw = ctx.hwFn;
      if (!ctx.probe) {
        const V = (x, y, z) => new THREE.Vector3(x, y, z);
        ctx.probe = { top: (x, z) => ({ p: V(x, ctx.ext.topY ?? 0, z), n: V(0, 1, 0) }), front: (x, y, fb = 2) => ({ p: V(x, y, fb), n: V(0, 0, 1) }), back: (x, y, fb = -2) => ({ p: V(x, y, fb), n: V(0, 0, -1) }), side: (s, y, z, fb = 0.9) => ({ p: V(s * fb, y, z), n: V(s, 0, 0) }) };
      }
      buildParts(ctx);
      buildExhaust(ctx);
      // v6: small original emblems on the nose and tail (chrome ring, blue enamel chevron)
      if (!this.lod && ctx.probe && ctx.ext.front && this.id !== 'truck') {
        const em = emblemMat();
        const fh = ctx.probe.front(0, ctx.ext.front.y + 0.16, (ctx.ext.front.z || 2) + 0.3);
        const gf = seat(partsG, fh, 0.004, new THREE.Vector3(0, 0, 1));
        ctx.add(new THREE.CircleGeometry(0.034, 24), em, 0, 0, 0, 0, 0, 0, gf);
        if (ctx.ext.rear) {
          const rh = ctx.probe.back(0, ctx.ext.rear.y + 0.3, (ctx.ext.rear.z || -2) - 0.3);
          const gr = seat(partsG, rh, 0.004, new THREE.Vector3(0, 0, 1));
          ctx.add(new THREE.CircleGeometry(0.03, 24), em, 0, 0, 0, 0, 0, 0, gr);
        }
      }
    }
    // paint finish + carbon panels
    {
      const pm = ctx.M.paint, f = parts.finish;
      if (f === 'gloss') { pm.metalness = 0.12; pm.roughness = 0.16; pm.clearcoat = 1; }
      else if (f === 'metallic') { pm.metalness = 0.85; pm.roughness = 0.3; pm.clearcoat = 1; }
      else if (f === 'matte') { pm.metalness = 0.15; pm.roughness = 0.62; pm.clearcoat = 0; }
      else if (f === 'satin') { pm.metalness = 0.35; pm.roughness = 0.42; pm.clearcoat = 0.35; pm.clearcoatRoughness = 0.25; }
      else if (f === 'pearl') { pm.metalness = 0.4; pm.roughness = 0.2; pm.clearcoat = 1; pm.sheen = 1; pm.sheenRoughness = 0.35; pm.sheenColor.setRGB(0.9, 0.85, 1.0); }
      ctx.M.paintU.uCarbon.value = parts.carbon === 'full' ? 2 : parts.carbon === 'hood' ? 1 : 0;
      ctx.M.paintU.uRoofY.value = ctx.ext && ctx.ext.roofY != null ? ctx.ext.roofY : 9;
      this.finishSet = f !== 'stock';
      if (!PAINT_OPTS.clearcoat) { pm.userData.cc0 = pm.clearcoat; pm.clearcoat = 0; }
    }
    // parked wiper arms at the foot of the windscreen (exterior detail)
    {
      const wd = ctx.wind;
      // v6: own group, hidden from the cockpit (which draws its own wipers)
      const wg = new THREE.Group(); this.body.add(wg); this.extWipers = wg;
      if (wd.plane) {
        for (const px of [0.55, -0.45]) ctx.add(new THREE.BoxGeometry(0.85, 0.016, 0.014), S.trim, px, wd.y0 + 0.03, wd.z0 + 0.012, 0, 0, 0.04, wg);
      } else if (ctx.probe) {
        for (const px of [wd.x * 0.62, -wd.x * 0.12]) {
          const h = ctx.probe.top(px, wd.z0 - 0.04);
          const g = seat(wg, h, 0.008);
          ctx.add(new THREE.BoxGeometry(wd.x * 0.85, 0.01, 0.012), S.trim, 0, 0, 0, 0, 0, 0, g);
          ctx.add(new THREE.BoxGeometry(wd.x * 0.75, 0.006, 0.02), S.trim, -0.02, 0.006, 0.0, 0, 0, 0, g);
        }
      }
    }
    for (const [k, v] of Object.entries(ctx.gaps || {})) {
      const map = { door0: 'uDoorF', door1: 'uDoorR', hood: 'uHoodZ', hoodW: 'uHoodW', boot: 'uBootZ', side: 'uSideX', livery: 'uLivery', belt: 'uBelt', doorY0: 'uDoorY0' };
      if (map[k]) ctx.M.paintU[map[k]].value = v;
      if (k === 'liveryColor') ctx.M.paintU.uLivC.value.set(v);
      if (k === 'liveryColor2') ctx.M.paintU.uLivC2.value.set(v);
      if (k === 'metal' && !this.finishSet) ctx.M.paint.metalness = v;
      if (k === 'rough' && !this.finishSet) ctx.M.paint.roughness = v;
    }
    // v6 livery (stock keeps the builder's) + colour
    {
      const LV = { none: 0, rally: 1, stripes: 2, twotone: 3, side: 4 };
      if (parts.livery !== 'stock' && LV[parts.livery] != null) ctx.M.paintU.uLivery.value = LV[parts.livery];
      if (opts.livColor && parts.livery !== 'none') ctx.M.paintU.uLivC.value.set(opts.livColor);
      if (parts.livery === 'twotone' && !opts.livColor) ctx.M.paintU.uLivC.value.set(0x0d0e12);
    }
    // v6 window tint: per-car glass (exterior)
    if (!this.lod) {
      const TINT = { stock: null, light: [0x1c2833, 0.72, 2.6], dark: [0x020304, 0.94, 1.9], limo: [0x000000, 0.985, 1.3] }[parts.tint];
      if (TINT && this.shell) {
        const gm = cloneMat(S.glass);
        gm.color.set(TINT[0]); gm.opacity = TINT[1]; gm.envMapIntensity = TINT[2];
        this.glassMat = gm;
        this.shell.cabin.material[1] = gm;
        for (const gmesh of ctx.glassMeshes || []) if (gmesh.material === S.glass) gmesh.material = gm;
      }
      this.tintK = { stock: 0.25, light: 0.15, dark: 0.45, limo: 0.7 }[parts.tint] ?? 0.25;
    }
    // v6 exterior seats / wheel silhouettes seen through the glass (hidden from the cockpit)
    if (!this.lod && INTERIOR[this.id] && this.shell) {
      const I = INTERIOR[this.id], gh = new THREE.Group(), ga = adder(gh);
      for (const sx of [1, -1]) {
        const x = sx * I.seat.x;
        ga(rbox(0.46, 0.12, 0.48, 0.05), S.plastic, x, I.seat.y + 0.02, I.seat.z + 0.05);
        ga(rbox(0.46, 0.62, 0.12, 0.06), S.plastic, x, I.seat.y + 0.34, I.seat.z - 0.2, -0.22);
        ga(rbox(0.24, 0.16, 0.1, 0.04), S.plastic, x, I.seat.y + 0.72, I.seat.z - 0.3, -0.15);
      }
      const wr = new THREE.TorusGeometry(I.wheel.R, 0.016, 6, 24);
      ga(wr, S.trim, I.wheel.pos[0], I.wheel.pos[1], I.wheel.pos[2], I.wheel.tilt);
      ga(new THREE.BoxGeometry(I.dash.width, 0.12, 0.3), S.trim, 0, I.dash.top - 0.06, I.dash.z + 0.08);
      bake(gh);
      this.ghost = gh;
      this.body.add(gh);
    }
    this.ctx = ctx;
    this.wind = ctx.wind; this.cab = ctx.cab; this.glassMeshes = ctx.glassMeshes || [];
    this.headL = ctx.headL || []; this.tails = ctx.tails || [];
    this.indFront = ctx.indF || []; this.indRear = ctx.indRear || [];
    // ---- wheels
    this.wheels = [];
    const W = wheelSpec(ctx.wheel, parts, this.id);
    if (typeof W.rimMat === 'string') W.rimMat = S[W.rimMat];
    // v6: caliper colour is per car (garage colour pick)
    if (!this.lod) {
      const base = W.caliperMat || S.caliper;
      this.caliperMat = cloneMat(base);
      if (opts.caliper) this.caliperMat.color.set(opts.caliper);
      this.caliperMat.emissive.copy(this.caliperMat.color); this.caliperMat.emissiveIntensity = 0.1; // readable under the arch
      W.caliperMat = this.caliperMat;
    }
    if (this.id === 'truck') W.truckTyre = true;
    const pos = [[L.x, L.zf, L.yF], [-L.x, L.zf, L.yF], [L.x, L.zr, L.yR], [-L.x, L.zr, L.yR]];
    pos.forEach(([x, z, y], i) => {
      const rear = i >= 2;
      const w = makeWheel({ ...W, w: rear && W.wr ? W.wr : W.w, dual: rear && W.dualRear, lod: this.lod }, rear);
      if (x < 0) w.rotation.y = Math.PI;
      w.position.set(x + (rear && W.dualRear ? Math.sign(x) * 0.0 : 0), y, z);
      this.root.add(w);
      this.wheels.push(w);
    });
    this.wheelBatch = batchWheels(this.root, this.wheels);
    this.wheelBatch.update();
    // ---- contact shadow
    this.blob = contactShadow(ctx.size.w, ctx.size.l);
    this.groundY = p.size.ground;
    this.root.add(this.blob);
    // ---- beams (player car only)
    this.beamMeshes = [];
    this.beamPos = ctx.beamPos;
    if (!this.lod) {
      for (const s of [1, -1]) {
        const cone = new THREE.ConeGeometry(4.5, 26, 24, 1, true);
        cone.translate(0, -13, 0); cone.rotateX(-Math.PI / 2 - 0.04);
        const bm = new THREE.Mesh(cone, S.beam.clone());
        bm.position.set(s * ctx.beamPos[0], ctx.beamPos[1], ctx.beamPos[2] + 0.1);
        bm.renderOrder = 6; bm.visible = false; bm.frustumCulled = false; bm.userData.dynamic = true;
        this.body.add(bm); this.beamMeshes.push(bm);
      }
    }
    // ---- interior shell (inside faces of the body), only drawn in the cockpit view
    if (this.shell && !this.lod) {
      // v5: the cockpit view swaps in a copy of the lower body whose fender
      // peaks ahead of the windscreen are pressed down to the bonnet centre
      // line (they rose above the lowered dashboards as two humps), and the
      // inner shell keeps only the faces behind the windscreen foot (its
      // back faces z-fought the bonnet/fenders -> dark blotches over the dash)
      this.lowerGeo = this.shell.lower.geometry;
      const ck = cockpitLower(this.lowerGeo, ctx.wind.z0);
      this.lowerCk = ck.outer;
      this.lowerIn = new THREE.Mesh(ck.inner, [S.shellIn, S.shellIn, S.hidden]);
      this.cabinIn = new THREE.Mesh(this.shell.cabin.geometry, [S.shellIn, S.hidden]);
      for (const m of [this.lowerIn, this.cabinIn]) { m.visible = false; m.userData.keep = true; this.body.add(m); }
    }
    // bake every small part into one mesh per material
    this.baked = bake(partsG, { shadowMats: [] });
    if (this.extWipers) bake(this.extWipers);
    // v6 side mirrors seen from the driver's seat show the rear view (the cabin mirror's
    // render target, see Cockpit.setMirror): each glass samples its own side of that image
    this.sideGlass = [];
    if (!this.lod) for (const m of this.baked || []) if (m.material === S.mirrorGlass) {
      const P = m.geometry.attributes.position, T = m.geometry.attributes.uv;
      for (let i = 0; i < P.count; i++) {
        const left = P.getX(i) > 0, u = T.getX(i), v = T.getY(i);
        T.setXY(i, (left ? 0.6 : 0.02) + (1 - u) * 0.38, 0.12 + v * 0.76);
      }
      T.needsUpdate = true;
      this.sideGlass.push(m);
    }
    this.sideMirrorMat = null;
    this.beams = null;
    this.inside = false;
    this.exterior = [partsG, ...(this.shell ? [this.shell.lower, this.shell.cabin] : []), ...this.wheelBatch.meshes, this.blob, ...(this.ghost ? [this.ghost] : []), ...(this.extWipers ? [this.extWipers] : [])];
    // the lights the driver must never see reflected in the cabin mirror
    this.lampMats = [ctx.M.tail, ctx.M.reverse, ctx.M.indL, ctx.M.indR];
  }

  setPaint(hex) { this.mats.paint.color.set(hex); }
  syncWheels() { this.wheelBatch.update(); }

  // mode 0 off, 1 low, 2 high
  enableBeams(scene, mode) {
    const on = mode > 0;
    if (on && !this.beams && !this.lod) {
      this.beams = [];
      for (const s of [1, -1]) {
        const l = new THREE.SpotLight(0xfff2dd, 320, 110, 0.45, 0.55, 1.3);
        l.position.set(s * this.beamPos[0], this.beamPos[1], this.beamPos[2]);
        l.target.position.set(s * 0.3, this.beamPos[1] - 0.98, this.beamPos[2] + 12);
        this.body.add(l); this.body.add(l.target);
        this.beams.push(l);
      }
    }
    if (this.beams) {
      for (const b of this.beams) {
        b.visible = on;
        if (mode === 2) { b.intensity = 700; b.distance = 220; b.angle = 0.36; b.target.position.y = this.beamPos[1] - 0.33; b.target.position.z = this.beamPos[2] + 28; }
        else { b.intensity = 320; b.distance = 110; b.angle = 0.45; b.target.position.y = this.beamPos[1] - 0.98; b.target.position.z = this.beamPos[2] + 12; }
      }
    }
  }

  // state: pos, quat, wheels, steer, brake, reverse, lights (0/1/2), indL, indR (lamp on now), night, haze
  update(state, dt) {
    const { pos, quat, wheels, brake, reverse, night } = state;
    const lights = state.lights | 0;
    this.root.position.set(pos[0], pos[1], pos[2]);
    this.root.quaternion.set(quat[1], quat[2], quat[3], quat[0]);
    let wy = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i], ws = wheels[i];
      w.position.y = ws.y; wy += ws.y;
      const left = i % 2 === 0;
      w.rotation.y = (left ? 0 : Math.PI) + (i < 2 ? -ws.steer : 0);
      w.userData.spin.rotation.x = left ? ws.angle : -ws.angle;
    }
    this.wheelBatch.update();
    if (this.blob) { this.blob.position.y = wy / 4 - this.p.wheelRadius + 0.025; this.blob.material.opacity = state.blobOpacity ?? 0.5; }
    const M = this.mats;
    M.tail.emissiveIntensity = brake > 0.05 ? 9 : lights ? 2.4 : 0.9;
    M.head.emissiveIntensity = lights === 2 ? 14 : lights ? 8 : 0.8;
    M.drl.emissiveIntensity = 3.5;
    M.reverse.emissiveIntensity = reverse ? 5 : 0;
    M.indL.emissiveIntensity = state.indL ? 7 : 0;
    M.indR.emissiveIntensity = state.indR ? 7 : 0;
    M.marker.emissiveIntensity = lights ? 2.5 : 0.3;
    // beam cones: a haze effect seen from outside. Never drawn from the
    // driver's seat (from inside the cone they read as a glow on the glass).
    const bi = lights && !this.inside ? (lights === 2 ? 1.3 : 0.9) * clamp((night || 0) * 0.8 + (state.haze || 0) * 1.2, 0, 1.4) : 0;
    for (const b of this.beamMeshes) { b.visible = bi > 0.02; b.scale.set(1, 1, lights === 2 ? 1.6 : 1); b.material.uniforms.uI.value = bi; }
  }

  setInteriorMode(inside) {
    this.inside = inside;
    if (this.shell && !this.lod) {
      this.lowerIn.visible = inside; this.cabinIn.visible = inside;
      this.shell.lower.geometry = inside ? this.lowerCk : this.lowerGeo;
      // the glass is not drawn from inside: the cockpit draws its own faint, non-reflective tint
      this.shell.cabin.material[1] = inside ? this.S.hidden : this.S.glass;
    }
    for (const g of this.glassMeshes) g.visible = !inside;
    for (const m of this.sideGlass || []) m.material = inside && this.sideMirrorMat ? this.sideMirrorMat : this.S.mirrorGlass;
    if (this.ghost) this.ghost.visible = !inside;
    if (this.extWipers) this.extWipers.visible = !inside;
  }
  // v6 garage: open the bonnet / engine cover and show the engine bay
  engineView(on) {
    if (on && !this.bay) this.bay = new EngineBay(this);
    if (this.bay) this.bay.setOpen(on);
    return !!(this.bay && this.bay.ok);
  }
  updateGarage(dt) { return this.bay ? this.bay.update(dt) : false; }

  // hide / show the outside of the car (rear-view mirror render)
  // (the ghost seats/dash and the parked outside wipers stay hidden while the driver is inside:
  // restoring them after the mirror pass put the ghost dash in front of the gauges)
  setExteriorVisible(v) {
    for (const o of this.exterior) o.visible = v;
    for (const b of this.beamMeshes) if (!v) b.visible = false;
    if (v && this.inside) { if (this.ghost) this.ghost.visible = false; if (this.extWipers) this.extWipers.visible = false; }
  }

  dispose() {
    this.root.traverse((o) => { if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
    if (this.lowerCk) { this.lowerCk.dispose(); this.lowerGeo.dispose(); }
    for (const m of Object.values(this.mats)) if (m && m.dispose) m.dispose();
    if (this.caliperMat) this.caliperMat.dispose();
    if (this.glassMat) this.glassMat.dispose();
    if (this.bay) this.bay.dispose();
  }
}
