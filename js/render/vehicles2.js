// v6.3 vehicles (original designs, no real brands):
//   coupe - compact front-engine RWD drift coupe: long low bonnet, fastback,
//           ducktail, slim lamps, quad round tail lamps, one big exhaust
// Same builder contract as js/render/vehicles.js (body space: +Z forward,
// +X left, origin at the CG).
import * as THREE from '../../vendor/three.module.min.js';
import { seat, rbox, capsuleX, cylZ, gauss, lerp, smoothstep } from './vehicleCore.js';

// ============================================================ COUPE
export function buildCoupe(ctx) {
  const { body, M, S, L, add } = ctx;
  const Z0 = -2.16, Z1 = 2.14, wf = L.zf, wr = L.zr;
  const hw = (z) => {
    let w = 0.83 + 0.04 * gauss(z, wf, 0.5) + 0.065 * gauss(z, wr, 0.55) - 0.01 * gauss(z, -0.1, 0.5);
    if (z > 1.86) w *= 1 - 0.13 * Math.pow((z - 1.86) / 0.28, 2);
    if (z < -1.95) w *= 1 - 0.07 * Math.pow((-1.95 - z) / 0.21, 2);
    return w;
  };
  // low, long bonnet falling to a sharp nose; flat deck with a ducktail kick
  const yTop = (z) => {
    if (z > 0.7) return lerp(0.19, 0.05, Math.pow(smoothstep(0.7, Z1, z), 1.3));
    if (z > -1.55) return lerp(0.19, 0.24, smoothstep(0.7, -1.55, z));
    return 0.24 + 0.06 * smoothstep(-1.75, -2.1, z);
  };
  const yBot = (z) => z > 1.8 ? lerp(-0.33, -0.27, smoothstep(1.8, Z1, z)) : z < -1.85 ? lerp(-0.33, -0.25, smoothstep(-1.85, Z0, z)) : -0.33;
  const lowerS = {
    Z0, Z1, hw, yTop, yBot, nBot: 4.2, nTop: 3.6, tumble: 0.09, crease: 0.02, creaseA: 0.42, NZ: 150, capF: 0.1, capR: 0.08, endShrink: 0.88,
    wheels: [{ z: wf, y: L.yF, r: 0.37 }, { z: wr, y: L.yR, r: 0.375 }], sill: -0.27,
    deform: (x, y, z, xf, yf) => {
      // two shallow bonnet ridges and rear haunches over the driven wheels
      if (yf > 0.55) y += 0.016 * smoothstep(0.7, 1.0, z) * (1 - smoothstep(1.7, 2.1, z)) * Math.exp(-Math.pow((Math.abs(x) - 0.33) / 0.09, 2));
      if (Math.abs(xf) > 0.5 && yf > 0) y += 0.02 * gauss(z, wr, 0.45) * yf;
      return [x, y];
    },
    hideTop: (cx, cy, cz, nx, ny) => ny > 0.55 && Math.abs(cx) < 0.62 && cz < 0.7 && cz > -1.72,
    trimRule: (cx, cy, cz) => (cz > 2.02 && cy < -0.2) || (cz < -2.06 && cy < -0.17),
  };
  // fastback: short flat roof, long rear glass into the deck
  const roofY = (z) => {
    if (z > 0.0) return lerp(0.74, 0.19, Math.pow(smoothstep(0.0, 0.7, z), 0.9));
    if (z > -0.55) return 0.74 - 0.01 * smoothstep(0.0, -0.55, z);
    return lerp(0.73, 0.27, Math.pow(smoothstep(-0.55, -1.72, z), 1.15));
  };
  const cabinC = {
    zf: 0.7, zr: -1.72, roofY, NZ: 130, sx: 0.32, sy: 0.58, pow: 1.25,
    base: (z) => yTop(z) - 0.025,
    wBase: (z) => 0.77 * Math.min(1, hw(z) / 0.84),
    wRoof: (z) => lerp(0.57, 0.6, smoothstep(0.6, 0.0, z)) - 0.03 * smoothstep(-0.7, -1.6, z),
    g: { wsZ: 0.0, tCorner: 0.46, band: 0.075, sideT0: 0.1, sideZ: [-1.05, 0.5], rearZ: -0.6, rearBot: -1.58, pillars: [[-0.32, 0.04]] },
  };
  ctx.loft(lowerS, cabinC);
  const P = ctx.probe;
  ctx.ext = { deck: { z: -1.98, mount: 'deck' }, hood: { z: 1.25, x: 0.3 }, front: { y: -0.27, z: 2.12 }, rear: { y: -0.25, z: -2.14 }, roof: { z: -0.3, w: 0.5, len: 0.8, lz: 0.02, lw: 0.95 }, roofY: 0.7 };

  // ---- headlamps: slim wraparound lens with two projectors and an amber corner
  ctx.headL = []; ctx.indF = [];
  for (const s of [1, -1]) {
    const h = P.top(s * 0.6, 1.9);
    const g = seat(body, h, -0.004); g.rotateY(s * 0.28); g.rotateX(-0.2);
    add(rbox(0.36, 0.035, 0.13, 0.015), S.housing, 0, 0, 0, 0, 0, 0, g);
    add(rbox(0.365, 0.04, 0.134, 0.016), S.lens, 0, 0.004, 0, 0, 0, 0, g);
    for (const px of [-0.06, 0.07]) ctx.headL.push(add(new THREE.CylinderGeometry(0.03, 0.03, 0.014, 16), M.head, px * s, 0.014, 0.01, 0, 0, 0, g));
    add(capsuleX(0.004, 0.26), M.drl, 0, 0.02, 0.05, 0, 0, 0, g);
    ctx.indF.push(add(new THREE.BoxGeometry(0.06, 0.008, 0.05), s > 0 ? M.indL : M.indR, s * 0.15, 0.016, 0.02, 0, 0, 0, g));
  }
  // ---- nose: wide mouth with a mesh grille, brake ducts, front lip
  {
    const g = seat(body, P.front(0, -0.17, 2.1), 0.003, new THREE.Vector3(0, 0, 1));
    add(rbox(1.0, 0.15, 0.03, 0.05), S.trim, 0, 0, -0.012, 0, 0, 0, g);
    add(new THREE.PlaneGeometry(0.94, 0.12), S.grille, 0, 0, 0.004, 0, 0, 0, g);
    for (const s of [1, -1]) {
      const d = seat(body, P.front(s * 0.66, -0.2, 2.0), 0.003, new THREE.Vector3(0, 0, 1));
      add(rbox(0.2, 0.08, 0.03, 0.03), S.trim, 0, 0, -0.012, 0, 0, 0, d);
      add(new THREE.PlaneGeometry(0.17, 0.06), S.grille, 0, 0, 0.004, 0, 0, 0, d);
    }
    const ul = seat(body, P.front(0, 0.0, 2.14), 0.002, new THREE.Vector3(0, 0, 1));
    add(new THREE.PlaneGeometry(0.42, 0.035), S.grille, 0, 0, 0.002, 0, 0, 0, ul);
    if (ctx.keep('front')) add(rbox(1.38, 0.02, 0.1, 0.008), S.plastic, 0, -0.33, 1.96);
  }
  // ---- side: skirts, small aero mirrors, flush handles, front fender vent
  for (const s of [1, -1]) {
    const sk = P.side(s, -0.3, -0.1);
    add(rbox(0.035, 0.05, 1.5, 0.015), S.plastic, sk.p.x - s * 0.004, -0.31, -0.08);
    const mz = 0.5, my = 0.27;
    const ms = P.side(s, my - 0.02, mz);
    add(new THREE.BoxGeometry(0.08, 0.025, 0.05), S.trim, ms.p.x + s * 0.025, my - 0.01, mz);
    add(rbox(0.15, 0.085, 0.08, 0.035), M.paint, ms.p.x + s * 0.1, my + 0.03, mz - 0.01, 0, 0, 0, body, true);
    add(new THREE.PlaneGeometry(0.13, 0.07), S.mirrorGlass, ms.p.x + s * 0.1, my + 0.03, mz - 0.052, 0, Math.PI, 0);
    const dh = P.side(s, 0.15, -0.35);
    add(new THREE.BoxGeometry(0.008, 0.02, 0.12), S.trim, dh.p.x + s * 0.002, 0.15, -0.35);
    const fv = P.side(s, 0.05, wf - 0.55);
    for (let k = 0; k < 3; k++) add(new THREE.BoxGeometry(0.006, 0.012, 0.16), S.gloss, fv.p.x - s * 0.002, 0.08 - k * 0.03, wf - 0.55);
  }
  // ---- rear: quad round lamps on a black panel, bumper, diffuser, one big exhaust
  ctx.tails = []; ctx.revL = []; ctx.indRear = [];
  const zb = P.back(0, 0.12, -2.1).p.z;
  add(rbox(1.42, 0.15, 0.03, 0.03), S.blackout, 0, 0.13, zb + 0.004);
  for (const s of [1, -1]) {
    for (const x of [0.58, 0.38]) {
      add(cylZ(0.065, 0.065, 0.03, 22), S.tailLens, s * x, 0.13, zb - 0.006);
      ctx.tails.push(add(new THREE.CircleGeometry(0.05, 22).rotateY(Math.PI), M.tail, s * x, 0.13, zb - 0.023));
    }
    ctx.indRear.push(add(new THREE.BoxGeometry(0.12, 0.03, 0.01), s > 0 ? M.indL : M.indR, s * 0.5, 0.03, zb - 0.01));
    ctx.revL.push(add(new THREE.BoxGeometry(0.07, 0.03, 0.01), M.reverse, s * 0.18, 0.04, zb - 0.01));
  }
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.08, P.back(0, -0.08, -2.1).p.z - 0.01, 0, Math.PI, 0);
  if (ctx.keep('rear')) add(new THREE.BoxGeometry(1.1, 0.05, 0.22), S.plastic, 0, -0.32, -1.98);
  if (ctx.keep('exhaust')) { add(cylZ(0.055, 0.058, 0.18, 18, true), S.chrome, -0.5, -0.29, zb + 0.02); add(new THREE.CircleGeometry(0.05, 14).rotateY(Math.PI), S.exhaust, -0.5, -0.29, zb + 0.04); }
  ctx.exhausts.push([-0.5, -0.29, zb - 0.07, 0, 0, -1, 0.05]);
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.26, P.front(0, -0.26, 2.0).p.z + 0.03);
  // ducktail lip in body colour
  if (ctx.keep('spoiler')) { const dy = yTop(-2.04); add(rbox(1.36, 0.02, 0.12, 0.01), M.paint, 0, dy + 0.012, -2.04, 0.22, 0, 0, body, true); }
  ctx.beamPos = [0.55, 0.0, 2.1];
  ctx.gaps = { door0: 0.55, door1: -0.55, hood: 0.72, hoodW: 0.6, boot: -1.75, side: 0.58, belt: 0.2, doorY0: -0.27, livery: 0, liveryColor: 0xf2f4f7, liveryColor2: 0xd8202a };
  ctx.wheel = { R: L.R, w: 0.235, wr: 0.255, rimR: 0.22, style: 'five', rimMat: S.rimGold, caliperMat: S.caliperRed };
  ctx.wind = { x: 0.58, z0: 0.68, z1: 0.01 };
  ctx.size = { w: 2.05, l: 4.65 };
}

// ============================================================ SEDAN
// four-door sports saloon: long wheelbase, upright kidney-less wide grille,
// L-shaped LED lamps, notchback boot with a lip, quad exhaust
export function buildSedan(ctx) {
  const { body, M, S, L, add } = ctx;
  const Z0 = -2.44, Z1 = 2.42, wf = L.zf, wr = L.zr;
  const hw = (z) => {
    let w = 0.9 + 0.03 * gauss(z, wf, 0.55) + 0.045 * gauss(z, wr, 0.6);
    if (z > 2.1) w *= 1 - 0.1 * Math.pow((z - 2.1) / 0.32, 2);
    if (z < -2.15) w *= 1 - 0.08 * Math.pow((-2.15 - z) / 0.29, 2);
    return w;
  };
  const yTop = (z) => {
    if (z > 0.8) return lerp(0.25, 0.14, Math.pow(smoothstep(0.8, Z1, z), 1.2));
    if (z > -1.5) return lerp(0.25, 0.28, smoothstep(0.8, -1.5, z));
    return 0.28 + 0.025 * smoothstep(-2.0, -2.34, z) - 0.04 * smoothstep(-2.36, Z0, z);
  };
  const yBot = (z) => z > 2.05 ? lerp(-0.34, -0.27, smoothstep(2.05, Z1, z)) : z < -2.1 ? lerp(-0.34, -0.24, smoothstep(-2.1, Z0, z)) : -0.34;
  const lowerS = {
    Z0, Z1, hw, yTop, yBot, nBot: 4.5, nTop: 4.0, tumble: 0.07, crease: 0.02, creaseA: 0.5, NZ: 150, capF: 0.08, capR: 0.07, endShrink: 0.9, endSquash: 0.92,
    wheels: [{ z: wf, y: L.yF, r: 0.385 }, { z: wr, y: L.yR, r: 0.39 }], sill: -0.28,
    deform: (x, y, z, xf, yf) => {
      if (yf > 0.55) y += 0.014 * smoothstep(0.8, 1.1, z) * (1 - smoothstep(1.9, 2.3, z)) * Math.exp(-Math.pow((Math.abs(x) - 0.3) / 0.08, 2));
      return [x, y];
    },
    hideTop: (cx, cy, cz, nx, ny) => ny > 0.55 && Math.abs(cx) < 0.66 && cz < 0.8 && cz > -1.5,
    trimRule: (cx, cy, cz) => (cz > 2.32 && cy < -0.2) || (cz < -2.36 && cy < -0.18),
  };
  const roofY = (z) => {
    if (z > 0.05) return lerp(0.84, 0.26, Math.pow(smoothstep(0.05, 0.8, z), 0.9));
    if (z > -0.85) return 0.84 - 0.02 * smoothstep(-0.2, -0.85, z);
    return lerp(0.82, 0.3, Math.pow(smoothstep(-0.85, -1.5, z), 1.05));
  };
  const cabinC = {
    zf: 0.8, zr: -1.5, roofY, NZ: 140, sx: 0.34, sy: 0.55, pow: 1.25,
    base: (z) => yTop(z) - 0.025,
    wBase: (z) => 0.82 * Math.min(1, hw(z) / 0.9),
    wRoof: () => 0.64,
    g: { wsZ: 0.1, tCorner: 0.46, band: 0.075, sideT0: 0.1, sideZ: [-1.22, 0.6], rearZ: -0.9, rearBot: -1.42, pillars: [[-0.3, 0.05]] },
  };
  ctx.loft(lowerS, cabinC);
  const P = ctx.probe;
  ctx.ext = { deck: { z: -2.28, mount: 'deck' }, hood: { z: 1.4, x: 0.3 }, front: { y: -0.26, z: 2.42 }, rear: { y: -0.25, z: -2.44 }, roof: { z: -0.4, w: 0.56, len: 1.1, lz: 0.05, lw: 1.05 }, roofY: 0.8 };
  // ---- headlamps: flat units with an L-shaped light guide and three LED cubes
  ctx.headL = []; ctx.indF = [];
  for (const s of [1, -1]) {
    const g = seat(body, P.front(s * 0.6, 0.08, 2.3), 0.002, new THREE.Vector3(0, 0, 1)); g.rotateY(s * 0.35);
    add(rbox(0.38, 0.1, 0.03, 0.02), S.housing, 0, 0, -0.01, 0, 0, 0, g);
    add(rbox(0.385, 0.104, 0.032, 0.022), S.lens, 0, 0, -0.008, 0, 0, 0, g);
    for (const px of [-0.1, -0.03, 0.04]) ctx.headL.push(add(new THREE.BoxGeometry(0.045, 0.035, 0.01), M.head, s * px, -0.01, 0.006, 0, 0, 0, g));
    add(new THREE.BoxGeometry(0.3, 0.008, 0.008), M.drl, s * 0.0, 0.038, 0.008, 0, 0, 0, g);
    add(new THREE.BoxGeometry(0.008, 0.07, 0.008), M.drl, s * 0.15, 0.005, 0.008, 0, 0, 0, g);
    ctx.indF.push(add(new THREE.BoxGeometry(0.05, 0.02, 0.01), s > 0 ? M.indL : M.indR, s * 0.12, -0.03, 0.006, 0, 0, 0, g));
  }
  // ---- wide grille with horizontal bars, lower intake, fog-lamp slots
  {
    const g = seat(body, P.front(0, 0.03, 2.42), 0.002, new THREE.Vector3(0, 0, 1));
    add(rbox(0.66, 0.16, 0.03, 0.04), S.chrome, 0, 0, -0.012, 0, 0, 0, g);
    add(new THREE.PlaneGeometry(0.62, 0.13), S.grille, 0, 0, 0.004, 0, 0, 0, g);
    for (let k = -2; k <= 2; k++) add(new THREE.BoxGeometry(0.6, 0.006, 0.012), S.gloss, 0, k * 0.026, 0.008, 0, 0, 0, g);
    const lo = seat(body, P.front(0, -0.2, 2.38), 0.002, new THREE.Vector3(0, 0, 1));
    add(rbox(1.1, 0.1, 0.03, 0.04), S.trim, 0, 0, -0.012, 0, 0, 0, lo);
    add(new THREE.PlaneGeometry(1.04, 0.075), S.grille, 0, 0, 0.004, 0, 0, 0, lo);
    for (const s of [1, -1]) {
      const fg = seat(body, P.front(s * 0.72, -0.18, 2.3), 0.002, new THREE.Vector3(0, 0, 1));
      add(rbox(0.16, 0.05, 0.02, 0.02), S.trim, 0, 0, -0.008, 0, 0, s * 0.1, fg);
    }
    if (ctx.keep('front')) add(rbox(1.5, 0.018, 0.08, 0.008), S.plastic, 0, -0.34, 2.28);
  }
  // ---- side: chrome window line, four flush handles, mirrors, gills
  for (const s of [1, -1]) {
    const bl = P.side(s, 0.27, -0.3);
    add(new THREE.BoxGeometry(0.008, 0.012, 1.85), S.chrome, bl.p.x - s * 0.01, 0.275, -0.31);
    for (const z of [0.12, -0.75]) { const dh = P.side(s, 0.17, z); add(new THREE.BoxGeometry(0.01, 0.022, 0.13), S.chrome, dh.p.x + s * 0.002, 0.17, z); }
    const mz = 0.62, my = 0.33;
    const ms = P.side(s, my - 0.02, mz);
    add(new THREE.BoxGeometry(0.08, 0.025, 0.06), S.trim, ms.p.x + s * 0.025, my - 0.01, mz);
    add(rbox(0.17, 0.1, 0.08, 0.035), M.paint, ms.p.x + s * 0.11, my + 0.03, mz - 0.01, 0, 0, 0, body, true);
    add(new THREE.PlaneGeometry(0.15, 0.085), S.mirrorGlass, ms.p.x + s * 0.11, my + 0.03, mz - 0.052, 0, Math.PI, 0);
    ctx.indF.push(add(new THREE.BoxGeometry(0.05, 0.01, 0.01), s > 0 ? M.indL : M.indR, ms.p.x + s * 0.16, my + 0.0, mz + 0.03));
    const gill = P.side(s, 0.06, wf - 0.62);
    add(rbox(0.012, 0.05, 0.18, 0.01), S.gloss, gill.p.x - s * 0.003, 0.06, wf - 0.62);
  }
  // ---- rear: L-shaped tail lamps, boot lip, bumper with diffuser and quad pipes
  ctx.tails = []; ctx.revL = []; ctx.indRear = [];
  for (const s of [1, -1]) {
    const g = seat(body, P.back(s * 0.64, 0.17, -2.4), 0.002, new THREE.Vector3(0, 0, -1)); g.rotateY(-s * 0.3);
    add(rbox(0.38, 0.12, 0.03, 0.02), S.tailLens, 0, 0, -0.008, 0, 0, 0, g);
    ctx.tails.push(add(new THREE.BoxGeometry(0.33, 0.016, 0.01), M.tail, 0, 0.03, -0.024, 0, 0, 0, g));
    ctx.tails.push(add(new THREE.BoxGeometry(0.016, 0.08, 0.01), M.tail, -s * 0.15, -0.005, -0.024, 0, 0, 0, g));
    ctx.indRear.push(add(new THREE.BoxGeometry(0.1, 0.025, 0.01), s > 0 ? M.indL : M.indR, s * 0.04, -0.03, -0.024, 0, 0, 0, g));
    ctx.revL.push(add(new THREE.BoxGeometry(0.07, 0.025, 0.01), M.reverse, -s * 0.07, -0.03, -0.024, 0, 0, 0, g));
  }
  const zb = P.back(0, 0.05, -2.44).p.z;
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, 0.07, zb - 0.01, 0, Math.PI, 0);
  add(new THREE.BoxGeometry(0.9, 0.008, 0.006), S.chrome, 0, 0.17, P.back(0, 0.17, -2.4).p.z - 0.01);
  if (ctx.keep('spoiler')) add(rbox(1.2, 0.015, 0.07, 0.008), M.paint, 0, yTop(-2.3) + 0.008, -2.3, 0.18, 0, 0, body, true);
  if (ctx.keep('rear')) add(new THREE.BoxGeometry(0.9, 0.06, 0.24), S.plastic, 0, -0.31, P.back(0, -0.3, -2.4).p.z + 0.1);
  for (const s of [1, -1]) for (const x of [0.46, 0.6]) {
    if (ctx.keep('exhaust')) { add(cylZ(0.038, 0.04, 0.14, 16, true), S.chrome, s * x, -0.255, zb + 0.08); add(new THREE.CircleGeometry(0.034, 12).rotateY(Math.PI), S.exhaust, s * x, -0.255, zb + 0.1); }
    ctx.exhausts.push([s * x, -0.255, zb - 0.0, 0, 0, -1, 0.034]);
  }
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.22, P.front(0, -0.22, 2.4).p.z + 0.03);
  ctx.beamPos = [0.6, 0.06, 2.36];
  ctx.gaps = { door0: 0.6, door1: -0.36, door2: -1.12, hood: 0.82, hoodW: 0.64, boot: -1.6, side: 0.62, belt: 0.27, doorY0: -0.28, livery: 0, liveryColor: 0xf2f4f7, liveryColor2: 0x1f5fff, metal: 0.5, rough: 0.25 };
  ctx.wheel = { R: L.R, w: 0.245, wr: 0.275, rimR: 0.235, style: 'split', rimMat: S.rimDark, caliperMat: S.caliperBlue || S.caliperRed };
  ctx.wind = { x: 0.62, z0: 0.78, z1: 0.11 };
  ctx.size = { w: 2.2, l: 5.15 };
}

// ============================================================ HOT HATCH
// short FWD three-door: steep screen, long roof, roof spoiler over a near
// vertical hatch, honeycomb grille, red pin-stripe lip, centre twin exhaust
export function buildHatch(ctx) {
  const { body, M, S, L, add } = ctx;
  const Z0 = -1.98, Z1 = 2.06, wf = L.zf, wr = L.zr;
  const hw = (z) => {
    let w = 0.85 + 0.045 * gauss(z, wf, 0.45) + 0.05 * gauss(z, wr, 0.45);
    if (z > 1.75) w *= 1 - 0.15 * Math.pow((z - 1.75) / 0.31, 2);
    if (z < -1.8) w *= 1 - 0.05 * Math.pow((-1.8 - z) / 0.18, 2);
    return w;
  };
  const yTop = (z) => {
    if (z > 1.0) return lerp(0.25, 0.1, Math.pow(smoothstep(1.0, Z1, z), 1.4));
    return lerp(0.25, 0.3, smoothstep(1.0, -1.6, z));
  };
  const yBot = (z) => z > 1.7 ? lerp(-0.31, -0.25, smoothstep(1.7, Z1, z)) : z < -1.6 ? lerp(-0.31, -0.22, smoothstep(-1.6, Z0, z)) : -0.31;
  const lowerS = {
    Z0, Z1, hw, yTop, yBot, nBot: 4.6, nTop: 3.6, tumble: 0.1, crease: 0.018, creaseA: 0.42, NZ: 130, capF: 0.13, capR: 0.06, endShrink: 0.86,
    wheels: [{ z: wf, y: L.yF, r: 0.375 }, { z: wr, y: L.yR, r: 0.37 }], sill: -0.25,
    hideTop: (cx, cy, cz, nx, ny) => ny > 0.55 && Math.abs(cx) < 0.66 && cz < 1.0 && cz > -1.94,
    trimRule: (cx, cy, cz) => (cz > 1.98 && cy < -0.2) || (cz < -1.95 && cy < -0.2),
  };
  const roofY = (z) => {
    if (z > 0.3) return lerp(0.9, 0.26, Math.pow(smoothstep(0.3, 1.0, z), 0.92));
    if (z > -0.95) return 0.9 - 0.03 * smoothstep(-0.3, -0.95, z);
    return lerp(0.87, 0.42, Math.pow(smoothstep(-0.95, -1.94, z), 1.15));
  };
  const cabinC = {
    zf: 1.0, zr: -1.94, roofY, NZ: 120, sx: 0.36, sy: 0.6, pow: 1.3,
    base: (z) => yTop(z) - 0.025,
    wBase: (z) => 0.8 * Math.min(1, hw(z) / 0.85),
    wRoof: (z) => lerp(0.62, 0.66, smoothstep(0.95, 0.3, z)) - 0.02 * smoothstep(-1.0, -1.8, z),
    g: { wsZ: 0.32, tCorner: 0.46, band: 0.08, sideT0: 0.1, sideZ: [-1.15, 0.78], rearZ: -1.05, rearBot: -1.84, pillars: [[-0.55, 0.06]] },
  };
  ctx.loft(lowerS, cabinC);
  const P = ctx.probe;
  ctx.ext = { deck: { z: -1.1, mount: 'roof', y: roofY(-0.95) }, hood: { z: 1.4, x: 0.3 }, front: { y: -0.27, z: 2.04 }, rear: { y: -0.25, z: -1.98 }, roof: { z: -0.5, w: 0.56, len: 1.2, lz: 0.08, lw: 1.0 }, roofY: 0.86 };
  // ---- headlamps: swept, joined by the grille bar; honeycomb grille + red lip line
  ctx.headL = []; ctx.indF = [];
  for (const s of [1, -1]) {
    const g = seat(body, P.front(s * 0.55, 0.04, 1.95), 0.002, new THREE.Vector3(0, 0, 1)); g.rotateY(s * 0.2);
    add(rbox(0.34, 0.1, 0.03, 0.03), S.housing, 0, 0, -0.01, 0, 0, s * 0.08, g);
    add(rbox(0.345, 0.104, 0.032, 0.032), S.lens, 0, 0, -0.008, 0, 0, s * 0.08, g);
    for (const px of [-0.07, 0.05]) ctx.headL.push(add(new THREE.CylinderGeometry(0.032, 0.032, 0.012, 16).rotateX(Math.PI / 2), M.head, s * px, 0.0, 0.006, 0, 0, 0, g));
    add(new THREE.BoxGeometry(0.28, 0.008, 0.008), M.drl, 0, -0.04, 0.008, 0, 0, s * 0.08, g);
    ctx.indF.push(add(new THREE.BoxGeometry(0.05, 0.02, 0.01), s > 0 ? M.indL : M.indR, s * 0.14, 0.03, 0.006, 0, 0, 0, g));
  }
  {
    const g = seat(body, P.front(0, 0.07, 2.06), 0.002, new THREE.Vector3(0, 0, 1));
    add(rbox(0.66, 0.08, 0.025, 0.02), S.gloss, 0, 0, -0.01, 0, 0, 0, g);
    add(new THREE.PlaneGeometry(0.62, 0.06), S.grille, 0, 0, 0.004, 0, 0, 0, g);
    add(new THREE.BoxGeometry(0.64, 0.008, 0.006), S.caliperRed, 0, -0.045, 0.006, 0, 0, 0, g);
    const lo = seat(body, P.front(0, -0.15, 2.04), 0.002, new THREE.Vector3(0, 0, 1));
    add(rbox(1.0, 0.14, 0.03, 0.05), S.gloss, 0, 0, -0.012, 0, 0, 0, lo);
    add(new THREE.PlaneGeometry(0.94, 0.11), S.grille, 0, 0, 0.004, 0, 0, 0, lo);
    for (const s of [1, -1]) {
      const fg = seat(body, P.front(s * 0.66, -0.17, 1.95), 0.002, new THREE.Vector3(0, 0, 1));
      add(rbox(0.16, 0.1, 0.02, 0.03), S.gloss, 0, 0, -0.008, 0, s * 0.3, 0, fg);
    }
    if (ctx.keep('front')) add(rbox(1.2, 0.016, 0.07, 0.006), S.plastic, 0, -0.3, 1.93);
  }
  // ---- side: black mirror caps, handles, side skirt, thin red sill line
  for (const s of [1, -1]) {
    const mz = 0.82, my = 0.37;
    const ms = P.side(s, my - 0.03, mz);
    add(new THREE.BoxGeometry(0.08, 0.025, 0.06), S.trim, ms.p.x + s * 0.025, my - 0.02, mz);
    add(rbox(0.16, 0.1, 0.08, 0.035), S.gloss, ms.p.x + s * 0.1, my + 0.03, mz - 0.01);
    add(new THREE.PlaneGeometry(0.14, 0.085), S.mirrorGlass, ms.p.x + s * 0.1, my + 0.03, mz - 0.052, 0, Math.PI, 0);
    ctx.indF.push(add(new THREE.BoxGeometry(0.04, 0.012, 0.01), s > 0 ? M.indL : M.indR, ms.p.x + s * 0.15, my + 0.0, mz + 0.03));
    const dh = P.side(s, 0.22, -0.2);
    add(new THREE.BoxGeometry(0.01, 0.022, 0.12), S.trim, dh.p.x + s * 0.002, 0.22, -0.2);
    const sk = P.side(s, -0.26, -0.15);
    add(rbox(0.03, 0.05, 1.35, 0.015), S.gloss, sk.p.x - s * 0.004, -0.27, -0.13);
    add(new THREE.BoxGeometry(0.006, 0.006, 1.3), S.caliperRed, sk.p.x + s * 0.012, -0.25, -0.13);
  }
  // ---- rear: wrap lamps, roof spoiler, black diffuser, centre twin exhaust
  ctx.tails = []; ctx.revL = []; ctx.indRear = [];
  for (const s of [1, -1]) {
    const g = seat(body, P.back(s * 0.62, 0.34, -1.95), 0.002, new THREE.Vector3(0, 0, -1)); g.rotateY(-s * 0.45);
    add(rbox(0.3, 0.13, 0.03, 0.03), S.tailLens, 0, 0, -0.008, 0, 0, 0, g);
    ctx.tails.push(add(rbox(0.24, 0.05, 0.01, 0.02), M.tail, 0, 0.025, -0.024, 0, 0, 0, g));
    ctx.indRear.push(add(new THREE.BoxGeometry(0.09, 0.025, 0.01), s > 0 ? M.indL : M.indR, s * 0.06, -0.035, -0.024, 0, 0, 0, g));
    ctx.revL.push(add(new THREE.BoxGeometry(0.06, 0.025, 0.01), M.reverse, -s * 0.06, -0.035, -0.024, 0, 0, 0, g));
  }
  const zb = P.back(0, 0.05, -1.98).p.z;
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, 0.08, zb - 0.01, 0, Math.PI, 0);
  if (ctx.keep('spoiler')) {
    const ry = roofY(-0.95);
    add(rbox(1.12, 0.025, 0.26, 0.01), M.paint, 0, ry + 0.012, -1.04, 0.12, 0, 0, body, true);
    for (const s of [1, -1]) add(new THREE.BoxGeometry(0.02, 0.05, 0.2), S.gloss, s * 0.56, ry - 0.005, -1.04);
  }
  if (ctx.keep('rear')) add(new THREE.BoxGeometry(1.0, 0.07, 0.22), S.gloss, 0, -0.27, P.back(0, -0.26, -1.98).p.z + 0.08);
  for (const x of [0.07, -0.07]) {
    if (ctx.keep('exhaust')) { add(cylZ(0.042, 0.044, 0.14, 16, true), S.chrome, x, -0.25, zb + 0.08); add(new THREE.CircleGeometry(0.037, 12).rotateY(Math.PI), S.exhaust, x, -0.25, zb + 0.1); }
    ctx.exhausts.push([x, -0.25, zb, 0, 0, -1, 0.037]);
  }
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.07, P.front(0, -0.07, 2.0).p.z + 0.02);
  ctx.tails.push(add(new THREE.BoxGeometry(0.3, 0.014, 0.012), M.tail, 0, roofY(-0.95) + 0.035, -1.17));
  ctx.beamPos = [0.56, 0.1, 1.97];
  ctx.gaps = { door0: 0.84, door1: -0.45, hood: 1.02, hoodW: 0.6, boot: -1.6, side: 0.6, belt: 0.32, doorY0: -0.25, livery: 0, liveryColor: 0x0d0e12, liveryColor2: 0xd8202a };
  ctx.wheel = { R: L.R, w: 0.225, rimR: 0.215, style: 'mesh', rimMat: S.rimDark, caliperMat: S.caliperRed };
  ctx.wind = { x: 0.62, z0: 0.98, z1: 0.33 };
  ctx.size = { w: 2.05, l: 4.3 };
}

// ============================================================ PICKUP
// full-size 4x4 pickup: tall flat bonnet, crew cab, open load bed with a
// tailgate, big chrome-framed grille, step bars, roof marker lamps
export function buildPickup(ctx) {
  const { body, M, S, L, add } = ctx;
  const Z0 = -2.74, Z1 = 2.6, wf = L.zf, wr = L.zr;
  const cabR = -0.92; // back of the cab = front of the bed
  const hw = (z) => {
    let w = 0.96 + 0.035 * gauss(z, wf, 0.55) + 0.035 * gauss(z, wr, 0.55);
    if (z > 2.4) w *= 1 - 0.06 * Math.pow((z - 2.4) / 0.2, 2);
    return w;
  };
  const yTop = (z) => z > 1.2 ? lerp(0.42, 0.36, smoothstep(1.2, Z1, z)) : z > cabR ? 0.44 : 0.47;
  const yBot = (z) => z > 2.25 ? lerp(-0.2, -0.02, smoothstep(2.25, Z1, z)) : z < -2.5 ? lerp(-0.2, -0.08, smoothstep(-2.5, Z0, z)) : -0.2;
  const inBed = (cz) => cz < cabR - 0.04 && cz > Z0 + 0.08;
  const lowerS = {
    Z0, Z1, hw, yTop, yBot, nBot: 7, nTop: 6, tumble: 0.03, crease: 0.016, creaseA: 0.5, NZ: 160, capF: 0.06, capR: 0.04, endShrink: 0.94, endSquash: 0.94,
    wheels: [{ z: wf, y: L.yF, r: 0.5 }, { z: wr, y: L.yR, r: 0.5 }], sill: -0.06,
    // the cab floor and the whole bed are open on top (the bed gets its own tub below)
    hideTop: (cx, cy, cz, nx, ny) => ny > 0.55 && ((Math.abs(cx) < 0.8 && cz < 1.2 && cz > cabR) || (Math.abs(cx) < 0.86 && inBed(cz))),
    trimRule: () => false,
  };
  const roofY = (z) => {
    if (z > 0.55) return lerp(1.2, 0.44, Math.pow(smoothstep(0.55, 1.2, z), 0.95));
    if (z > cabR + 0.1) return 1.2 - 0.01 * smoothstep(0.0, cabR, z);
    return lerp(1.19, 0.47, smoothstep(cabR + 0.1, cabR, z));
  };
  const cabinC = {
    zf: 1.2, zr: cabR, roofY, NZ: 120, sx: 0.26, sy: 0.4, pow: 1.1,
    base: (z) => yTop(z) - 0.025,
    wBase: (z) => 0.9 * Math.min(1, hw(z) / 0.96),
    wRoof: () => 0.82,
    g: { wsZ: 0.58, tCorner: 0.42, band: 0.08, sideT0: 0.09, sideZ: [-0.84, 0.95], rearZ: cabR + 0.12, rearBot: cabR + 0.06, pillars: [[-0.05, 0.07]] },
  };
  ctx.loft(lowerS, cabinC);
  const P = ctx.probe;
  ctx.ext = { deck: { z: cabR + 0.02, mount: 'roof', y: 1.18 }, hood: { z: 1.85, x: 0.36 }, front: { y: -0.08, z: 2.6, bw: 1.6, bh: 0.66, r: 0.034 }, rear: { y: -0.14, z: -2.74 }, roof: { z: -0.2, w: 0.7, len: 1.0, lz: 0.25, lw: 1.35, lamps: 8 }, roofY: 1.17 };
  // ---- load bed: floor with ribs, inner walls, wheel tubs, bed rail caps, tailgate
  {
    const zA = cabR - 0.02, zB = Z0 + 0.06, len = zA - zB, zc = (zA + zB) / 2, fy = 0.02;
    add(new THREE.BoxGeometry(1.66, 0.03, len), S.plastic, 0, fy, zc);
    for (let k = -3; k <= 3; k++) add(new THREE.BoxGeometry(0.06, 0.016, len - 0.06), S.plastic, k * 0.24, fy + 0.022, zc);
    for (const s of [1, -1]) {
      add(new THREE.BoxGeometry(0.03, 0.46, len), S.plastic, s * 0.86, fy + 0.22, zc);
      add(rbox(0.1, 0.035, len + 0.02, 0.012), S.plastic, s * 0.89, 0.48, zc);
      add(rbox(0.3, 0.2, 0.9, 0.05), S.plastic, s * 0.72, fy + 0.1, wr);
    }
    add(new THREE.BoxGeometry(1.7, 0.46, 0.03), S.plastic, 0, fy + 0.22, zA);
    // tailgate (painted) with a handle and the tail lamps beside it
    add(rbox(1.72, 0.58, 0.05, 0.015), M.paint, 0, 0.18, Z0 + 0.01, 0, 0, 0, body, true);
    add(new THREE.BoxGeometry(0.22, 0.04, 0.012), S.trim, 0, 0.35, Z0 - 0.018);
  }
  // ---- front: tall chrome-framed grille, C-shaped LED lamps, skid plate, tow hooks
  ctx.headL = []; ctx.indF = [];
  const zf = P.front(0, 0.2, 2.6).p.z;
  add(rbox(1.24, 0.42, 0.05, 0.03), S.chrome, 0, 0.14, zf - 0.008);
  add(new THREE.PlaneGeometry(1.16, 0.36), S.grille, 0, 0.14, zf + 0.02);
  for (let k = -1; k <= 1; k++) add(new THREE.BoxGeometry(1.16, 0.02, 0.02), S.chrome, 0, 0.14 + k * 0.11, zf + 0.025);
  for (const s of [1, -1]) {
    const g = seat(body, P.front(s * 0.78, 0.2, 2.55), 0.002, new THREE.Vector3(0, 0, 1));
    add(rbox(0.26, 0.2, 0.03, 0.03), S.housing, 0, 0, -0.01, 0, 0, 0, g);
    add(rbox(0.265, 0.204, 0.032, 0.03), S.lens, 0, 0, -0.008, 0, 0, 0, g);
    ctx.headL.push(add(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 18).rotateX(Math.PI / 2), M.head, 0, 0.01, 0.006, 0, 0, 0, g));
    add(new THREE.BoxGeometry(0.2, 0.012, 0.008), M.drl, 0, 0.085, 0.008, 0, 0, 0, g);
    add(new THREE.BoxGeometry(0.2, 0.012, 0.008), M.drl, 0, -0.07, 0.008, 0, 0, 0, g);
    add(new THREE.BoxGeometry(0.012, 0.16, 0.008), M.drl, -s * 0.1, 0.008, 0.008, 0, 0, 0, g);
    ctx.indF.push(add(new THREE.BoxGeometry(0.06, 0.03, 0.01), s > 0 ? M.indL : M.indR, s * 0.07, -0.04, 0.006, 0, 0, 0, g));
    add(new THREE.TorusGeometry(0.035, 0.012, 6, 12), S.caliperRed, s * 0.5, -0.15, zf + 0.02);
  }
  add(rbox(1.9, 0.16, 0.12, 0.04), S.plastic, 0, -0.12, P.front(0, -0.12, 2.6).p.z - 0.02);
  if (ctx.keep('front')) add(new THREE.BoxGeometry(1.0, 0.03, 0.5), S.steel, 0, -0.22, 2.3, 0.18);
  // ---- side: wheel arch flares, step bars, big mirrors, handles, roof markers
  for (const s of [1, -1]) {
    for (const [z, y] of [[wf, L.yF], [wr, L.yR]]) {
      const flare = new THREE.TorusGeometry(0.52, 0.05, 6, 24, Math.PI); flare.rotateY(Math.PI / 2);
      add(flare, S.plastic, P.side(s, y + 0.35, z).p.x - s * 0.01, y, z);
    }
    add(rbox(0.16, 0.04, 1.7, 0.015), S.steel, s * 0.95, -0.22, -0.05);
    const mz = 1.0, my = 0.6;
    const ms = P.side(s, my - 0.05, mz);
    add(new THREE.BoxGeometry(0.12, 0.04, 0.06), S.trim, ms.p.x + s * 0.04, my - 0.02, mz);
    add(rbox(0.2, 0.26, 0.09, 0.04), S.gloss, ms.p.x + s * 0.15, my + 0.06, mz - 0.01);
    add(new THREE.PlaneGeometry(0.18, 0.23), S.mirrorGlass, ms.p.x + s * 0.15, my + 0.06, mz - 0.058, 0, Math.PI, 0);
    ctx.indF.push(add(new THREE.BoxGeometry(0.06, 0.015, 0.01), s > 0 ? M.indL : M.indR, ms.p.x + s * 0.22, my - 0.02, mz + 0.035));
    for (const z of [0.3, -0.55]) { const dh = P.side(s, 0.36, z); add(new THREE.BoxGeometry(0.012, 0.03, 0.16), S.chrome, dh.p.x + s * 0.002, 0.36, z); }
  }
  for (const x of [-0.25, 0, 0.25]) add(new THREE.BoxGeometry(0.07, 0.02, 0.03), S.tailLens, x, roofY(0.5) + 0.012, 0.62);
  // ---- rear: tall vertical lamps, step bumper, plate, single exhaust
  ctx.tails = []; ctx.revL = []; ctx.indRear = [];
  for (const s of [1, -1]) {
    const x = s * 0.92, z = Z0 + 0.0;
    add(rbox(0.06, 0.42, 0.04, 0.012), S.tailLens, x, 0.22, z - 0.004);
    ctx.tails.push(add(new THREE.BoxGeometry(0.045, 0.16, 0.01), M.tail, x, 0.32, z - 0.026));
    ctx.indRear.push(add(new THREE.BoxGeometry(0.045, 0.08, 0.01), s > 0 ? M.indL : M.indR, x, 0.18, z - 0.026));
    ctx.revL.push(add(new THREE.BoxGeometry(0.045, 0.07, 0.01), M.reverse, x, 0.08, z - 0.026));
  }
  add(rbox(1.92, 0.14, 0.14, 0.03), S.chrome, 0, -0.14, Z0 - 0.03);
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.14, Z0 - 0.104, 0, Math.PI, 0);
  if (ctx.keep('exhaust')) { add(cylZ(0.048, 0.05, 0.2, 16, true), S.chrome, -0.62, -0.24, Z0 + 0.05); add(new THREE.CircleGeometry(0.044, 12).rotateY(Math.PI), S.exhaust, -0.62, -0.24, Z0 - 0.04); }
  ctx.exhausts.push([-0.62, -0.24, Z0 - 0.1, 0, 0, -1, 0.044]);
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.15, P.front(0, -0.15, 2.6).p.z + 0.06);
  ctx.beamPos = [0.78, 0.2, 2.57];
  ctx.gaps = { door0: 1.0, door1: -0.1, hood: 1.24, hoodW: 0.8, boot: -9, side: 0.84, belt: 0.44, doorY0: -0.18, livery: 0, liveryColor: 0x0d0e12, liveryColor2: 0xf5c400 };
  ctx.wheel = { R: L.R, w: 0.28, rimR: 0.25, style: 'suv', rimMat: S.rimDark, caliperMat: S.caliperRed };
  ctx.wind = { x: 0.8, z0: 1.18, z1: 0.6 };
  ctx.size = { w: 2.45, l: 5.7 };
}

// ============================================================ GT
// front-mid-engine grand tourer: very long bonnet with a power bulge, cabin
// set far back, fastback into a short kamm tail with a full-width light bar,
// side gills behind the front wheels, quad exhaust in a diffuser
export function buildGt(ctx) {
  const { body, M, S, L, add } = ctx;
  const Z0 = -2.2, Z1 = 2.5, wf = L.zf, wr = L.zr;
  const hw = (z) => {
    let w = 0.9 + 0.06 * gauss(z, wf, 0.55) + 0.1 * gauss(z, wr, 0.6) - 0.025 * gauss(z, 0.0, 0.5);
    if (z > 2.2) w *= 1 - 0.18 * Math.pow((z - 2.2) / 0.3, 2);
    if (z < -1.95) w *= 1 - 0.08 * Math.pow((-1.95 - z) / 0.25, 2);
    return w;
  };
  const yTop = (z) => {
    if (z > 0.45) return lerp(0.18, 0.02, Math.pow(smoothstep(0.45, Z1, z), 1.35));
    if (z > -1.7) return lerp(0.18, 0.21, smoothstep(0.45, -1.7, z));
    return 0.21 + 0.035 * smoothstep(-1.85, -2.12, z);
  };
  const yBot = (z) => z > 2.1 ? lerp(-0.36, -0.3, smoothstep(2.1, Z1, z)) : z < -1.85 ? lerp(-0.36, -0.24, smoothstep(-1.85, Z0, z)) : -0.36;
  const lowerS = {
    Z0, Z1, hw, yTop, yBot, nBot: 4, nTop: 3.4, tumble: 0.12, crease: 0.02, creaseA: 0.35, NZ: 160, capF: 0.12, capR: 0.1, endShrink: 0.86,
    wheels: [{ z: wf, y: L.yF, r: 0.39 }, { z: wr, y: L.yR, r: 0.4 }], sill: -0.32,
    deform: (x, y, z, xf, yf) => {
      if (yf > 0.5) {
        y += 0.035 * smoothstep(0.45, 0.8, z) * (1 - smoothstep(1.6, 2.2, z)) * Math.exp(-Math.pow(x / 0.32, 4)); // power bulge
        y += yf * yf * 0.05 * gauss(z, wr, 0.55) * Math.exp(-Math.pow((Math.abs(x) - 0.78) / 0.14, 2)); // rear haunches
      }
      return [x, y];
    },
    hideTop: (cx, cy, cz, nx, ny) => ny > 0.55 && Math.abs(cx) < 0.62 && cz < 0.45 && cz > -1.88,
    trimRule: (cx, cy, cz) => (cz > 2.38 && cy < -0.25) || (cz < -2.1 && cy < -0.16),
  };
  const roofY = (z) => {
    if (z > -0.3) return lerp(0.66, 0.16, Math.pow(smoothstep(-0.3, 0.45, z), 0.9));
    if (z > -1.0) return 0.66 - 0.01 * smoothstep(-0.6, -1.0, z);
    return lerp(0.65, 0.24, Math.pow(smoothstep(-1.0, -1.88, z), 1.0));
  };
  const cabinC = {
    zf: 0.45, zr: -1.88, roofY, NZ: 130, sx: 0.3, sy: 0.56, pow: 1.1,
    base: (z) => yTop(z) - 0.025,
    wBase: (z) => 0.78 * Math.min(1, hw(z) / 0.9),
    wRoof: (z) => lerp(0.56, 0.6, smoothstep(0.4, -0.3, z)) - 0.06 * smoothstep(-0.9, -1.7, z),
    g: { wsZ: -0.3, tCorner: 0.46, band: 0.075, sideT0: 0.11, sideZ: [-1.32, 0.25], rearZ: -1.06, rearBot: -1.76, pillars: [[-0.85, 0.05]] },
  };
  ctx.loft(lowerS, cabinC);
  const P = ctx.probe;
  ctx.ext = { deck: { z: -2.0, mount: 'deck' }, hood: { z: 1.2, x: 0.34 }, front: { y: -0.32, z: 2.48 }, rear: { y: -0.26, z: -2.2 }, roof: { z: -0.55, w: 0.48, len: 0.6, lz: -0.1, lw: 0.9 }, roofY: 0.62 };
  // ---- headlamps: long narrow units swept up the wings
  ctx.headL = []; ctx.indF = [];
  for (const s of [1, -1]) {
    const g = seat(body, P.top(s * 0.66, 2.12), -0.004); g.rotateY(s * 0.5); g.rotateX(-0.15);
    add(rbox(0.42, 0.03, 0.1, 0.012), S.housing, 0, 0, 0, 0, 0, 0, g);
    add(rbox(0.425, 0.034, 0.104, 0.013), S.lens, 0, 0.004, 0, 0, 0, 0, g);
    for (const px of [-0.12, -0.02, 0.08]) ctx.headL.push(add(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 14), M.head, px * s, 0.012, 0.0, 0, 0, 0, g));
    add(capsuleX(0.0045, 0.38), M.drl, 0, 0.018, 0.04, 0, 0, 0, g);
    ctx.indF.push(add(new THREE.BoxGeometry(0.07, 0.006, 0.02), s > 0 ? M.indL : M.indR, s * 0.18, 0.016, 0.02, 0, 0, 0, g));
  }
  // ---- nose: wide low grille with a chrome surround and vertical slats, side intakes
  {
    const g = seat(body, P.front(0, -0.18, 2.48), 0.003, new THREE.Vector3(0, 0, 1));
    add(rbox(0.96, 0.17, 0.03, 0.06), S.chrome, 0, 0, -0.012, 0, 0, 0, g);
    add(new THREE.PlaneGeometry(0.9, 0.13), S.grille, 0, 0, 0.004, 0, 0, 0, g);
    for (let k = -8; k <= 8; k++) add(new THREE.BoxGeometry(0.006, 0.12, 0.012), S.gloss, k * 0.05, 0, 0.008, 0, 0, 0, g);
    for (const s of [1, -1]) {
      const d = seat(body, P.front(s * 0.72, -0.22, 2.3), 0.003, new THREE.Vector3(0, 0, 1));
      add(rbox(0.22, 0.08, 0.03, 0.03), S.trim, 0, 0, -0.012, 0, 0, s * 0.12, d);
      add(new THREE.PlaneGeometry(0.19, 0.06), S.grille, 0, 0, 0.004, 0, 0, s * 0.12, d);
    }
    if (ctx.keep('front')) add(rbox(1.5, 0.018, 0.12, 0.008), S.carbon, 0, -0.37, 2.33);
    if (ctx.keep('hood')) for (const s of [1, -1]) { const hv = seat(body, P.top(s * 0.42, 1.45), 0.002); add(new THREE.BoxGeometry(0.16, 0.008, 0.3), S.gloss, 0, 0, 0, 0, s * 0.08, 0, hv); }
  }
  // ---- side: gills behind the front wheels, sill blade, slim mirrors, flush handles
  for (const s of [1, -1]) {
    for (let k = 0; k < 3; k++) {
      const z = wf - 0.6 - k * 0.07, h = P.side(s, 0.02, z);
      add(new THREE.BoxGeometry(0.006, 0.16, 0.014), S.chrome, h.p.x - s * 0.004, 0.02, z, 0.25, 0, 0);
    }
    const sl = P.side(s, -0.34, -0.3);
    add(rbox(0.04, 0.03, 1.9, 0.012), S.carbon, sl.p.x - s * 0.004, -0.36, -0.3);
    const mz = 0.2, my = 0.16;
    const ms = P.side(s, my, mz);
    add(new THREE.BoxGeometry(0.06, 0.02, 0.04), S.trim, ms.p.x + s * 0.02, my + 0.02, mz);
    add(rbox(0.15, 0.075, 0.08, 0.035), M.paint, ms.p.x + s * 0.09, my + 0.05, mz - 0.01, 0, 0, 0, body, true);
    add(new THREE.PlaneGeometry(0.13, 0.06), S.mirrorGlass, ms.p.x + s * 0.09, my + 0.05, mz - 0.052, 0, Math.PI, 0);
    ctx.indF.push(add(new THREE.BoxGeometry(0.05, 0.008, 0.01), s > 0 ? M.indL : M.indR, ms.p.x + s * 0.14, my + 0.03, mz + 0.03));
    const dh = P.side(s, 0.1, -0.55);
    add(new THREE.BoxGeometry(0.008, 0.018, 0.12), S.chrome, dh.p.x + s * 0.002, 0.1, -0.55);
  }
  // ---- rear: full-width light bar, kamm tail lip, diffuser, quad exhaust
  ctx.tails = []; ctx.revL = []; ctx.indRear = [];
  const zb = P.back(0, 0.12, -2.2).p.z;
  add(rbox(1.58, 0.05, 0.03, 0.02), S.tailLens, 0, 0.14, zb + 0.004);
  ctx.tails.push(add(new THREE.BoxGeometry(1.5, 0.016, 0.01), M.tail, 0, 0.145, zb - 0.014));
  for (const s of [1, -1]) {
    ctx.tails.push(add(rbox(0.18, 0.04, 0.012, 0.01), M.tail, s * 0.66, 0.14, zb - 0.016));
    ctx.indRear.push(add(new THREE.BoxGeometry(0.1, 0.012, 0.01), s > 0 ? M.indL : M.indR, s * 0.5, 0.12, zb - 0.016));
    ctx.revL.push(add(new THREE.BoxGeometry(0.08, 0.012, 0.01), M.reverse, s * 0.3, 0.12, zb - 0.016));
  }
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.04, P.back(0, -0.04, -2.2).p.z - 0.01, 0, Math.PI, 0);
  if (ctx.keep('spoiler')) add(rbox(1.3, 0.015, 0.08, 0.008), M.paint, 0, yTop(-2.08) + 0.01, -2.08, 0.25, 0, 0, body, true);
  if (ctx.keep('rear')) {
    const zd = P.back(0, -0.28, -2.2).p.z;
    add(new THREE.BoxGeometry(1.2, 0.04, 0.3), S.carbon, 0, -0.33, zd + 0.12);
    for (const x of [-0.3, -0.1, 0.1, 0.3]) add(new THREE.BoxGeometry(0.012, 0.1, 0.28), S.carbon, x, -0.29, zd + 0.12);
  }
  for (const s of [1, -1]) for (const x of [0.5, 0.64]) {
    if (ctx.keep('exhaust')) { add(cylZ(0.04, 0.042, 0.14, 16, true), S.chrome, s * x, -0.25, zb + 0.08); add(new THREE.CircleGeometry(0.036, 12).rotateY(Math.PI), S.exhaust, s * x, -0.25, zb + 0.1); }
    ctx.exhausts.push([s * x, -0.25, zb, 0, 0, -1, 0.036]);
  }
  add(new THREE.PlaneGeometry(0.46, 0.1), S.plate, 0, -0.3, P.front(0, -0.3, 2.4).p.z + 0.02);
  ctx.beamPos = [0.66, 0.02, 2.3];
  ctx.gaps = { door0: 0.3, door1: -0.85, hood: 0.5, hoodW: 0.66, boot: -1.9, side: 0.6, belt: 0.15, doorY0: -0.32, livery: 0, liveryColor: 0xf2f2f2, liveryColor2: 0x0e8a5f, metal: 0.55, rough: 0.22 };
  ctx.wheel = { R: L.R, w: 0.245, wr: 0.29, rimR: 0.245, style: 'super', rimMat: S.chrome, caliperMat: S.caliperRed };
  ctx.wind = { x: 0.56, z0: 0.43, z1: -0.29 };
  ctx.size = { w: 2.3, l: 5.0 };
}
