// Garage part geometry (v4). Called by VehicleModel after a vehicle builder
// ran: every part is seated on the real body surface through the builder's
// raycast probe and its extents (ctx.ext), then baked with the rest of the
// small parts (one draw call per material, so parts cost no extra calls).
// Stock parts are drawn by the builders themselves (ctx.keep(slot)).
import * as THREE from '../../vendor/three.module.min.js';
import { rbox, cylX, cylZ, seat } from './vehicleCore.js';

// a wing profile (cambered aerofoil), chord along z, extruded along x
function aerofoil(span, chord, thick) {
  const s = new THREE.Shape();
  const N = 14;
  for (let i = 0; i <= N; i++) { const t = i / N, x = chord * (0.5 - t), y = thick * (0.6 * Math.sin(Math.PI * Math.pow(t, 0.7))) + 0.04 * chord * Math.sin(Math.PI * t); i ? s.lineTo(x, y) : s.moveTo(x, y); }
  for (let i = N; i >= 0; i--) { const t = i / N, x = chord * (0.5 - t), y = -thick * 0.25 * Math.sin(Math.PI * Math.pow(t, 0.7)) + 0.04 * chord * Math.sin(Math.PI * t); s.lineTo(x, y); }
  const g = new THREE.ExtrudeGeometry(s, { depth: span, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, -span / 2); g.rotateY(Math.PI / 2); // span along x, chord along z (+z = leading edge)
  return g;
}
// thin plate with a rounded outline in the y-z plane (wing endplates, canards)
function plate(w, h, t, r = 0.02) { const g = rbox(t, h, w, Math.min(r, t / 2 - 1e-3)); return g; }

export function buildParts(ctx) {
  const { body, M, S, add, parts: PT, ext: E, probe: P } = ctx;
  if (!E) return;
  const carbonFull = PT.carbon === 'full';
  const aeroMat = carbonFull ? S.carbon : S.carbon; // aero parts are carbon / black
  const halfW = (z) => (E.hw ? E.hw(z) : 0.85) * (PT.body === 'wide' ? 1.03 : 1);
  // ---------------------------------------------------------- spoiler
  const sp = PT.spoiler;
  if (sp !== 'stock' && sp !== 'none' && E.deck) {
    const D = E.deck;
    const z = D.z;
    const top = D.mount === 'roof' ? (D.y ?? P.top(0, z).p.y) : P.top(0, z).p.y;
    const w = Math.min(halfW(z), 0.95) * 2;
    const bodyMat = carbonFull ? S.carbon : M.paint;
    if (sp === 'lip') {
      if (D.mount === 'roof') {
        // roof spoiler: a short cambered visor continuing the roof line
        const g = aerofoil(w * 0.82, 0.26, 0.03);
        add(g, bodyMat, 0, top + 0.005, z - 0.08, -0.18, 0, 0, body, true);
      } else {
        // ducktail: a raked lip seated on the rear deck edge
        const lipZ = z - 0.16, ly = P.top(0, lipZ).p.y;
        const g = rbox(w * 0.86, 0.05, 0.16, 0.02);
        add(g, bodyMat, 0, ly + 0.02, lipZ, -0.38, 0, 0, body, true);
        for (const s of [1, -1]) add(rbox(0.04, 0.05, 0.14, 0.015), bodyMat, s * w * 0.42, ly + 0.02, lipZ, -0.38);
      }
    } else {
      const gt = sp === 'gt';
      const height = gt ? (D.mount === 'roof' ? 0.12 : 0.3) : (D.mount === 'roof' ? 0.06 : 0.16);
      const span = Math.min(gt ? 1.72 : 1.42, w + (gt ? 0.12 : -0.02));
      const chord = gt ? 0.3 : 0.24;
      const wy = top + height + 0.04, wz = z - (gt ? 0.1 : 0.04);
      add(aerofoil(span, chord, gt ? 0.04 : 0.032), aeroMat, 0, wy, wz, gt ? -0.1 : -0.06, 0, 0, body, true);
      if (gt) add(new THREE.BoxGeometry(span, 0.03, 0.008), aeroMat, 0, wy + 0.035, wz - chord / 2 + 0.004); // gurney flap
      // endplates
      for (const s of [1, -1]) add(plate(chord + 0.12, gt ? 0.24 : 0.14, 0.012, 0.03), aeroMat, s * span / 2, wy - (gt ? 0.05 : 0.02), wz - 0.02);
      // uprights: swan-neck (hung from the top) on the GT wing, plain pylons otherwise
      for (const s of [1, -1]) {
        const px = s * Math.min(0.48, span * 0.3);
        const baseY = D.mount === 'roof' ? top : P.top(px, z + 0.06).p.y;
        if (gt) {
          const neck = new THREE.TorusGeometry(0.15, 0.014, 6, 12, Math.PI * 0.9); neck.scale(1, (wy - baseY + 0.04) / 0.3, 1); neck.rotateY(Math.PI / 2);
          add(neck, aeroMat, px, baseY + 0.005, z + 0.02, 0, 0, 0);
          add(new THREE.BoxGeometry(0.02, 0.05, 0.08), S.trim, px, wy + 0.04, wz + 0.02);
        } else {
          add(new THREE.BoxGeometry(0.022, wy - baseY, 0.11), aeroMat, px, (wy + baseY) / 2, wz + 0.01, 0.12);
        }
      }
    }
  }
  // ---------------------------------------------------------- bonnet
  if (PT.hood !== 'stock' && E.hood) {
    const zc = E.hood.z;
    const h = P.top(0, zc);
    const hoodMat = PT.carbon !== 'none' ? S.carbon : M.paint;
    if (PT.hood === 'scoop') {
      const g = seat(body, h, -0.004);
      add(rbox(0.42, 0.085, 0.56, 0.035), hoodMat, 0, 0.035, -0.02, -0.03, 0, 0, g, true);
      add(new THREE.PlaneGeometry(0.34, 0.05), S.blackout, 0, 0.045, 0.262, 0, 0, 0, g);
      add(new THREE.PlaneGeometry(0.33, 0.045), S.grille, 0, 0.045, 0.263, 0, 0, 0, g);
    } else {
      // twin louvred extractor vents either side of the centre line
      for (const s of [1, -1]) {
        const hv = seat(body, P.top(s * E.hood.x, zc), 0.002);
        add(rbox(0.3, 0.012, 0.34, 0.03), S.trim, 0, 0, 0, 0, s * 0.08, 0, hv);
        for (let k = 0; k < 7; k++) add(new THREE.BoxGeometry(0.26, 0.012, 0.012), S.gloss, 0, 0.008, -0.14 + k * 0.045, -0.5, s * 0.08, 0, hv);
      }
    }
  }
  // ---------------------------------------------------------- front
  if (PT.front === 'splitter' || PT.front === 'race') {
    const F = E.front, fz = P.front(0, F.y + 0.04, F.z).p.z;
    const w = Math.min(halfW(fz - 0.2), 0.98) * 2 * 0.94;
    add(rbox(w, 0.02, 0.2, 0.008), S.carbon, 0, F.y - 0.01, fz - 0.03, 0, 0, 0, body, true);
    // splitter stays under the bumper lip, supports to the bumper
    for (const s of [1, -1]) add(new THREE.BoxGeometry(0.012, 0.06, 0.012), S.trim, s * w * 0.32, F.y + 0.02, fz - 0.06);
    if (PT.front === 'race') {
      for (const s of [1, -1]) {
        // canards: two stacked dive planes on each front corner
        for (const [dy, len] of [[0.06, 0.16], [0.13, 0.12]]) {
          const c = P.front(s * w * 0.42, F.y + dy, F.z);
          const g = seat(body, c, 0.0, new THREE.Vector3(0, 0, 1));
          add(new THREE.BoxGeometry(len, 0.008, 0.07), S.carbon, s * 0.04, 0, 0.03, 0.22, 0, s * 0.18, g);
        }
        add(plate(0.22, 0.1, 0.01), S.carbon, s * w * 0.5, F.y + 0.035, fz - 0.06);
      }
    }
  }
  if (PT.front === 'bull' && E.front) {
    const F = E.front, fz = P.front(0, F.y + 0.25, F.z).p.z + 0.12;
    const bw = E.front.bw || 1.2, by0 = F.y - 0.05, by1 = F.y + (E.front.bh || 0.6);
    const tube = (x0, y0, z0, x1, y1, z1, r) => {
      const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1), d = b.clone().sub(a);
      const g = new THREE.CylinderGeometry(r, r, d.length(), 10); g.translate(0, d.length() / 2, 0);
      const m = add(g, S.steel, x0, y0, z0); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return m;
    };
    const r = E.front.r || 0.03;
    for (const s of [1, -1]) {
      tube(s * bw * 0.32, by0, fz, s * bw * 0.32, by1, fz, r);
      tube(s * bw * 0.32, by1, fz, s * bw * 0.48, by1 - 0.08, fz - 0.06, r);
      tube(s * bw * 0.48, by1 - 0.08, fz - 0.06, s * bw * 0.5, by0 + 0.1, fz - 0.1, r);
      tube(s * bw * 0.32, by0 + 0.02, fz, s * bw * 0.32, by0 + 0.02, fz - 0.22, r * 1.2); // mount to the chassis
    }
    tube(-bw * 0.32, by1, fz, bw * 0.32, by1, fz, r);
    tube(-bw * 0.32, (by0 + by1) / 2, fz, bw * 0.32, (by0 + by1) / 2, fz, r * 0.8);
    add(rbox(bw * 0.6, 0.05, 0.015, 0.01), S.steel, 0, by0 + 0.06, fz + 0.01);
  }
  // ---------------------------------------------------------- rear
  if (PT.rear === 'diffuser' && E.rear) {
    const R = E.rear, rz = P.back(0, R.y + 0.05, R.z).p.z;
    const w = Math.min(halfW(rz + 0.2), 0.95) * 2 * 0.8;
    add(rbox(w, 0.015, 0.4, 0.006), S.carbon, 0, R.y - 0.02, rz + 0.18, -0.16, 0, 0, body, true);
    for (let k = -3; k <= 3; k++) add(new THREE.BoxGeometry(0.008, 0.07, 0.36), S.carbon, k * w / 7.5, R.y + 0.01, rz + 0.17, -0.16);
  }
  // ---------------------------------------------------------- roof
  if (E.roof && (PT.roof === 'scoop' || PT.roof === 'rack' || PT.roof === 'lightbar')) {
    const RF = E.roof;
    const h = P.top(0, RF.z);
    const roofMat = carbonFull ? S.carbon : M.paint;
    if (PT.roof === 'scoop') {
      const g = seat(body, h, 0.0);
      add(rbox(0.34, 0.07, 0.32, 0.03), roofMat, 0, 0.03, 0, 0, 0, 0, g, true);
      add(new THREE.PlaneGeometry(0.28, 0.045), S.blackout, 0, 0.035, 0.161, 0, 0, 0, g);
    } else if (PT.roof === 'rack') {
      const ry = h.p.y + 0.09, half = (RF.w || 0.62), len = RF.len || 1.3;
      for (const s of [1, -1]) {
        add(cylZ(0.014, 0.014, len, 8), S.trim, s * half, ry, RF.z);
        add(cylZ(0.012, 0.012, len - 0.1, 8), S.trim, s * (half - 0.1), ry + 0.08, RF.z);
        for (const dz of [-len / 2 + 0.08, len / 2 - 0.08]) add(new THREE.BoxGeometry(0.05, 0.1, 0.06), S.plastic, s * half, ry - 0.05, RF.z + dz);
      }
      for (let k = 0; k < 5; k++) add(cylX(0.012, 0.012, half * 2, 8), S.trim, 0, ry + 0.005, RF.z - len / 2 + 0.1 + k * (len - 0.2) / 4);
      add(cylX(0.012, 0.012, (half - 0.1) * 2, 8), S.trim, 0, ry + 0.08, RF.z + len / 2 - 0.08);
      add(cylX(0.012, 0.012, (half - 0.1) * 2, 8), S.trim, 0, ry + 0.08, RF.z - len / 2 + 0.08);
    } else {
      // light bar: a row of spot lamps at the front of the roof (they light up with the headlights)
      const lz = RF.lz ?? RF.z + 0.4, ly = (RF.ly ?? P.top(0, lz).p.y) + 0.08, n = RF.lamps || 6, span = RF.lw || 1.1;
      add(rbox(span + 0.08, 0.1, 0.08, 0.02), S.trim, 0, ly, lz);
      for (const s of [1, -1]) add(new THREE.BoxGeometry(0.03, 0.1, 0.04), S.trim, s * (span / 2 - 0.05), ly - 0.07, lz - 0.02);
      ctx.headL = ctx.headL || [];
      for (let k = 0; k < n; k++) {
        const x = -span / 2 + 0.06 + (k * (span - 0.12)) / (n - 1);
        ctx.headL.push(add(rbox(0.12, 0.07, 0.01, 0.01), M.head, x, ly, lz + 0.041));
        add(rbox(0.13, 0.08, 0.008, 0.01), S.lens, x, ly, lz + 0.047);
      }
    }
  }
}

// v6 exhaust tips (stock tips are drawn by the builders)
let TITAN = null;
function titanMat() {
  if (!TITAN) {
    TITAN = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.24, metalness: 1 });
    // heat-blued titanium: straw -> purple -> blue along the tip
    TITAN.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vTz;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTz = position.z;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTz;').replace('#include <color_fragment>', `#include <color_fragment>
        float k = clamp(vTz * 6.0 + 0.5, 0.0, 1.0);
        vec3 c = mix(vec3(0.75, 0.6, 0.35), vec3(0.45, 0.28, 0.62), smoothstep(0.0, 0.5, k));
        c = mix(c, vec3(0.2, 0.38, 0.8), smoothstep(0.5, 1.0, k));
        diffuseColor.rgb = c;`);
    };
    TITAN.customProgramCacheKey = () => 'titan';
  }
  return TITAN;
}
export function buildExhaust(ctx) {
  const { body, S, add, parts: PT, ext: E, probe: P } = ctx;
  const ex = PT.exhaust;
  if (!ex || ex === 'stock' || ctx.vehicleId === 'truck' || !E || !E.rear) return;
  ctx.exhausts.length = 0;
  const y = E.rear.y + (ctx.vehicleId === 'supercar' ? 0.11 : 0.03);
  const hw = E.hw ? E.hw(E.rear.z + 0.2) : 0.85;
  const tip = (x, yy, r, len, mat, oval = 1) => {
    const z = P.back(x, yy, E.rear.z).p.z;
    const g = cylZ(r, r * 1.06, len, 22, true); g.scale(oval, 1, 1);
    add(g, mat, x, yy, z + len * 0.3);
    const inner = new THREE.CircleGeometry(r * 0.86, 16).rotateY(Math.PI); inner.scale(oval, 1, 1);
    add(inner, S.exhaust, x, yy, z + len * 0.42);
    add(new THREE.TorusGeometry(r * 0.97, r * 0.07, 6, 22).scale(oval, 1, 1), mat, x, yy, z - len * 0.2);
    ctx.exhausts.push([x, yy, z - len * 0.25, 0, 0, -1, r]);
  };
  if (ex === 'dual') for (const s of [1, -1]) tip(s * hw * 0.55, y, 0.045, 0.16, S.chrome);
  else if (ex === 'quad') for (const s of [1, -1]) for (const d of [-0.06, 0.06]) tip(s * hw * 0.55 + d, y, 0.036, 0.15, S.chrome);
  else if (ex === 'titanium') for (const s of [1, -1]) tip(s * hw * 0.5, y, 0.05, 0.2, titanMat(), 1.35);
  else if (ex === 'side') {
    for (const s of [1, -1]) {
      const z = ctx.L.zr + ctx.L.R + 0.18;
      const h = P.side(s, y - 0.02, z);
      const x = h.p.x - s * 0.04;
      const g = cylX(0.04, 0.044, 0.2, 18, true);
      add(g, S.chrome, x + s * 0.04, y - 0.04, z, 0, s * 0.35, 0);
      add(new THREE.CircleGeometry(0.035, 14).rotateY(s * Math.PI / 2), S.exhaust, x + s * 0.14, y - 0.04, z + 0.03);
      ctx.exhausts.push([x + s * 0.15, y - 0.04, z + 0.04, s, 0, 0, 0.04]);
    }
  }
}

// wheel options -> wheel spec for makeWheel
export function wheelSpec(W, parts, vehicleId) {
  const out = { ...W };
  const inch = parts.rimSize === 'p1' ? 1 : parts.rimSize === 'p2' ? 2 : parts.rimSize === 'm1' ? -1 : 0;
  out.rimR = Math.min(W.R - 0.05, W.rimR + inch * 0.0127);
  const tw = parts.tyre === 'wide' ? 1 : parts.tyre === 'extra' ? 2 : 0;
  out.w = W.w + tw * 0.022; if (W.wr) out.wr = W.wr + tw * 0.022;
  out.brake = parts.brakes === 'sport' ? 1 : parts.brakes === 'bbk' ? 2 : 0;
  const r = parts.rim;
  if (r && r !== 'stock') {
    if (vehicleId === 'truck') { out.rimMat = 'rim'; }
    else out.style = r;
    if (r === 'steel') out.rimMat = 'steelRim';
    else if (r === 'dish') out.rimMat = 'rim';
    else if (r === 'mesh') out.rimMat = 'rimGold';
    else if (r === 'split') out.rimMat = 'rimDark';
    else if (r === 'five') out.rimMat = 'rim';
  }
  return out;
}
