// Procedural vegetation + roadside geometry and the shared prop materials.
// Trees come in two levels of detail: HQ (textured bark + alpha-tested leaf
// cards from the procedural leaf atlas) and LQ (vertex-coloured low-poly
// silhouettes used for distant tiles and on the Low preset).
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial, mergeGeometries, prep, U, BUMP_GLSL } from './shaders.js';
import { rng } from '../util.js';

// ---------------------------------------------------------------- helpers
function jitter(geo, amt, seed) {
  const r = rng(seed);
  const p = geo.attributes.position;
  const map = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let d = map.get(k);
    if (!d) { d = [(r() - 0.5) * amt, (r() - 0.5) * amt, (r() - 0.5) * amt]; map.set(k, d); }
    p.setXYZ(i, p.getX(i) + d[0], p.getY(i) + d[1], p.getZ(i) + d[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

function shade(geo, c0, c1, yMin, yMax) {
  const p = geo.attributes.position;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, Math.max(0, (p.getY(i) - yMin) / (yMax - yMin)));
    for (let k = 0; k < 3; k++) c[i * 3 + k] = c0[k] + (c1[k] - c0[k]) * t;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}

// Builds an indexed geometry with position/normal/uv/color and material groups
class GeoBuilder {
  constructor(nGroups) { this.g = Array.from({ length: nGroups }, () => ({ p: [], n: [], uv: [], c: [], i: [] })); }
  // append a three geometry (uv kept, colour constant or per-vertex fn)
  addGeo(group, geo, color, uvScale = [1, 1]) {
    const G = this.g[group], base = G.p.length / 3;
    const pa = geo.attributes.position, na = geo.attributes.normal, ua = geo.attributes.uv;
    for (let k = 0; k < pa.count; k++) {
      G.p.push(pa.getX(k), pa.getY(k), pa.getZ(k));
      G.n.push(na.getX(k), na.getY(k), na.getZ(k));
      G.uv.push(ua ? ua.getX(k) * uvScale[0] : 0, ua ? ua.getY(k) * uvScale[1] : 0);
      const c = typeof color === 'function' ? color(pa.getX(k), pa.getY(k), pa.getZ(k)) : color;
      G.c.push(c[0], c[1], c[2]);
    }
    const idx = geo.index ? geo.index.array : [...Array(pa.count).keys()];
    for (const v of idx) G.i.push(v + base);
  }
  // leaf card: base point o, main axis d (unit), width axis w (unit),
  // length L, width W, atlas quadrant q, outward normal hint nh, colour c
  card(group, o, d, w, L, W, q, nh, c, droop = 0.15) {
    const G = this.g[group], base = G.p.length / 3;
    const u0 = (q % 2) * 0.5, v0 = Math.floor(q / 2) * 0.5;
    const fn = new THREE.Vector3().crossVectors(w, d).normalize();
    if (fn.dot(nh) < 0) fn.negate();
    const N = fn.clone().multiplyScalar(0.45).add(nh.clone().multiplyScalar(0.55)).normalize();
    const segs = 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const along = d.clone().multiplyScalar(L * t);
      along.y -= droop * L * t * t; // tip droops
      for (const side of [-1, 1]) {
        const pnt = o.clone().add(along).addScaledVector(w, side * W * 0.5);
        G.p.push(pnt.x, pnt.y, pnt.z);
        G.n.push(N.x, N.y, N.z);
        G.uv.push(u0 + (side < 0 ? 0.002 : 0.498), v0 + 0.002 + t * 0.496);
        const ao = 0.75 + 0.25 * t;
        G.c.push(c[0] * ao, c[1] * ao, c[2] * ao);
      }
    }
    for (let s = 0; s < segs; s++) {
      const a = base + s * 2;
      G.i.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  // one geometry per group (so each can get its own instanced mesh)
  buildParts() {
    return this.g.map((G) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(G.p, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(G.n, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(G.c, 3));
      geo.setIndex(G.i);
      geo.computeBoundingSphere();
      return geo;
    });
  }
  build() {
    const geo = new THREE.BufferGeometry();
    const P = [], Nn = [], UV = [], C = [], I = [];
    let start = 0;
    this.g.forEach((G, gi) => {
      const base = P.length / 3;
      P.push(...G.p); Nn.push(...G.n); UV.push(...G.uv); C.push(...G.c);
      for (const v of G.i) I.push(v + base);
      geo.addGroup(start, G.i.length, gi); start += G.i.length;
    });
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    geo.setIndex(I);
    geo.computeBoundingSphere();
    return geo;
  }
}

function trunkGeo(h, r0, r1, seg = 8, bend = 0.15, seed = 1) {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg, 5, true);
  g.translate(0, h / 2, 0);
  const r = rng(seed), bx = (r() - 0.5) * bend, bz = (r() - 0.5) * bend;
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), t = y / h;
    const flare = 1 + 0.6 * Math.exp(-y * 3); // root flare
    p.setXYZ(i, p.getX(i) * flare + bx * t * t * h, y, p.getZ(i) * flare + bz * t * t * h);
  }
  g.computeVertexNormals();
  return g;
}
function branchGeo(a, b, r0, r1) {
  const d = new THREE.Vector3().subVectors(b, a);
  const L = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, L, 5, 1, true);
  g.translate(0, L / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  g.applyQuaternion(q); g.translate(a.x, a.y, a.z);
  return g;
}

const UP = new THREE.Vector3(0, 1, 0);
function randUnit(r) { const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z); return new THREE.Vector3(Math.cos(a) * s, z, Math.sin(a) * s); }

// --------------------------------------------------------- HQ tree species
// 0 pine, 1 spruce, 2 cactus, 3 poplar, 4 oak, 5 birch
function broadleaf(spec, seed) {
  const r = rng(seed);
  const B = new GeoBuilder(2);
  const { h, r0, r1, cy, rx, ry, cards, cw, q, col, nBr } = spec;
  B.addGeo(0, trunkGeo(h, r0, r1, 8, 0.25, seed), [1, 1, 1], [2, 0.22]);
  const centre = new THREE.Vector3(0, cy, 0);
  for (let k = 0; k < nBr; k++) {
    const a = (k / nBr) * Math.PI * 2 + r() * 0.6;
    const y0 = h * (0.55 + 0.35 * r());
    const tip = new THREE.Vector3(Math.cos(a) * rx * 0.75, cy + (r() - 0.3) * ry * 0.8, Math.sin(a) * rx * 0.75);
    B.addGeo(0, branchGeo(new THREE.Vector3(0, y0, 0), tip, r1 * 0.9, r1 * 0.25), [1, 1, 1], [1, 0.3]);
  }
  for (let k = 0; k < cards; k++) {
    const dir = randUnit(r); dir.y = dir.y * 0.85 + 0.1;
    const rad = 0.35 + 0.65 * Math.cbrt(r());
    const o = new THREE.Vector3(dir.x * rx * rad, cy + dir.y * ry * rad, dir.z * rx * rad);
    const nh = new THREE.Vector3(o.x / rx, (o.y - cy) / ry + 0.25, o.z / rx).normalize();
    // clump cards: random orientation, centred on the sample point
    const d = randUnit(r); d.y = Math.abs(d.y) * 0.5 + 0.2; d.normalize();
    const w = new THREE.Vector3().crossVectors(d, randUnit(r)).normalize();
    const L = cw * (0.85 + 0.35 * r());
    const inner = 0.62 + 0.38 * rad;
    const tint = 0.88 + 0.24 * r();
    o.addScaledVector(d, -L * 0.5);
    B.card(1, o, d, w, L, L, q, nh, [col[0] * inner * tint, col[1] * inner * tint, col[2] * inner * tint], 0.04);
  }
  const [bark, leaves] = B.buildParts();
  return { bark, leaves };
}

function conifer(spec, seed) {
  const r = rng(seed);
  const B = new GeoBuilder(2);
  const { h, r0, whorls, y0, per, len0, len1, droop, col } = spec;
  B.addGeo(0, trunkGeo(h, r0, 0.03, 7, 0.08, seed), [1, 1, 1], [2, 0.18]);
  for (let wi = 0; wi < whorls; wi++) {
    const t = wi / (whorls - 1);
    const y = y0 + (h - 0.6 - y0) * t;
    const L = len0 + (len1 - len0) * Math.pow(t, 0.9);
    const n = Math.max(4, Math.round(per * (1 - t * 0.4)));
    const a0 = r() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * Math.PI * 2 + (r() - 0.5) * 0.4;
      const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const d = out.clone().multiplyScalar(Math.cos(droop)).add(new THREE.Vector3(0, -Math.sin(droop) + (r() - 0.5) * 0.25, 0)).normalize();
      const w = new THREE.Vector3().crossVectors(d, UP).normalize();
      // tilt the card a little so it is not perfectly vertical / horizontal
      w.applyAxisAngle(d, (r() - 0.5) * 0.9 + 0.5);
      const nh = out.clone().add(new THREE.Vector3(0, 0.45, 0)).normalize();
      const shadeK = 0.65 + 0.35 * t + 0.1 * r();
      B.card(1, new THREE.Vector3(out.x * 0.08, y, out.z * 0.08), d, w, L, L * 0.7, 1, nh, [col[0] * shadeK, col[1] * shadeK, col[2] * shadeK], 0.22);
    }
  }
  // top tuft
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const d = new THREE.Vector3(Math.cos(a) * 0.25, 1, Math.sin(a) * 0.25).normalize();
    const w = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    B.card(1, new THREE.Vector3(0, h - 1.2, 0), d, w, 1.6, 0.8, 1, d, col, 0.05);
  }
  const [bark, leaves] = B.buildParts();
  return { bark, leaves };
}

function cactusGeo(seg = 10) {
  const parts = [];
  const c0 = [0.11, 0.22, 0.09], c1 = [0.24, 0.38, 0.16];
  const ribbed = (r, h, rs) => {
    const g = new THREE.CylinderGeometry(r, r * 1.08, h, rs, Math.max(2, Math.round(h * 2)));
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x);
      const k = 1 + 0.09 * Math.cos(a * (rs / 2));
      p.setXYZ(i, x * k, p.getY(i), z * k);
    }
    g.computeVertexNormals();
    return g;
  };
  const main = ribbed(0.34, 5, seg * 2); main.translate(0, 2.5, 0);
  parts.push(shade(prep(main), c0, c1, 0, 5));
  const capT = new THREE.SphereGeometry(0.36, seg, 5, 0, Math.PI * 2, 0, Math.PI / 2); capT.translate(0, 5, 0);
  parts.push(shade(prep(capT), c1, c1, 0, 1));
  for (const [side, y0, h] of [[1, 1.8, 1.8], [-1, 2.6, 1.4]]) {
    const arm = new THREE.CylinderGeometry(0.22, 0.24, 0.9, seg); arm.rotateZ(Math.PI / 2); arm.translate(side * 0.7, y0, 0);
    parts.push(shade(prep(arm), c0, c1, 0, 5));
    const up = ribbed(0.23, h, seg + 4); up.translate(side * 1.1, y0 + h / 2, 0);
    parts.push(shade(prep(up), c0, c1, 0, 5));
    const cap = new THREE.SphereGeometry(0.23, seg, 4, 0, Math.PI * 2, 0, Math.PI / 2); cap.translate(side * 1.1, y0 + h, 0);
    parts.push(shade(prep(cap), c1, c1, 0, 1));
  }
  return mergeGeometries(parts);
}

export const SPECIES = [
  { id: 'pine', bark: 'bark', obstacle: 0.35 },
  { id: 'spruce', bark: 'bark', obstacle: 0.4 },
  { id: 'cactus', bark: null, obstacle: 0.45 },
  { id: 'poplar', bark: 'bark', obstacle: 0.3 },
  { id: 'oak', bark: 'bark', obstacle: 0.45 },
  { id: 'birch', bark: 'birch', obstacle: 0.28 },
];

export function makeTreeGeometries() {
  const hq = [
    conifer({ h: 13, r0: 0.3, whorls: 9, y0: 3.2, per: 7, len0: 3.4, len1: 1.0, droop: 0.32, col: [0.62, 0.75, 0.6] }, 11),
    conifer({ h: 11.5, r0: 0.28, whorls: 13, y0: 0.7, per: 8, len0: 3.0, len1: 0.8, droop: 0.42, col: [0.42, 0.56, 0.48] }, 23),
    { solid: cactusGeo(12) },
    broadleaf({ h: 3.0, r0: 0.25, r1: 0.14, cy: 6.4, rx: 1.3, ry: 4.4, cards: 70, cw: 1.7, q: 3, col: [0.7, 0.85, 0.5], nBr: 3 }, 37),
    broadleaf({ h: 3.6, r0: 0.42, r1: 0.22, cy: 6.0, rx: 3.2, ry: 2.6, cards: 95, cw: 2.4, q: 0, col: [0.85, 0.95, 0.62], nBr: 6 }, 41),
    broadleaf({ h: 6.5, r0: 0.19, r1: 0.09, cy: 7.6, rx: 1.9, ry: 3.0, cards: 62, cw: 1.7, q: 3, col: [0.95, 1.0, 0.6], nBr: 4 }, 53),
  ];
  return { hq, lq: makeTreeLQ() };
}

// vertex-coloured silhouettes matching the HQ species (distant tiles / Low)
function makeTreeLQ() {
  const out = [];
  const conLQ = (h, tiers, rBase, c0, c1, seed) => {
    const parts = [];
    const trunk = new THREE.CylinderGeometry(0.1, 0.26, h * 0.4, 5, 1, true); trunk.translate(0, h * 0.2, 0);
    parts.push(shade(prep(trunk), [0.16, 0.1, 0.06], [0.3, 0.2, 0.12], 0, 3));
    for (let i = 0; i < tiers; i++) {
      const t = i / tiers;
      const r = rBase * (1 - t * 0.8), y = h * (0.22 + 0.68 * t), hh = h * 0.34;
      const c = new THREE.ConeGeometry(r, hh, 8, 1, false); c.translate(0, y + hh / 2, 0);
      parts.push(shade(jitter(prep(c), 0.3, seed + i), c0, c1, y, y + hh));
    }
    return mergeGeometries(parts);
  };
  const blobLQ = (trunkH, cy, rx, ry, n, c0, c1, trunkC, seed) => {
    const r = rng(seed);
    const parts = [];
    const trunk = new THREE.CylinderGeometry(0.14, 0.3, trunkH, 5, 1, true); trunk.translate(0, trunkH / 2, 0);
    parts.push(shade(prep(trunk), trunkC[0], trunkC[1], 0, trunkH));
    for (let i = 0; i < n; i++) {
      const s = new THREE.IcosahedronGeometry(1, 1);
      const sx = rx * (0.55 + 0.25 * r()), sy = ry * (0.45 + 0.25 * r());
      s.scale(sx, sy, sx);
      s.translate((r() - 0.5) * rx * 0.9, cy + (r() - 0.5) * ry * 0.8, (r() - 0.5) * rx * 0.9);
      parts.push(shade(jitter(prep(s), 0.35, seed + i), c0, c1, cy - ry, cy + ry));
    }
    return mergeGeometries(parts);
  };
  out.push(conLQ(13, 5, 3.2, [0.03, 0.1, 0.05], [0.11, 0.24, 0.1], 11));
  out.push(conLQ(11.5, 6, 3.0, [0.02, 0.08, 0.05], [0.07, 0.18, 0.09], 21));
  out.push(cactusGeo(7));
  out.push(blobLQ(3, 6.4, 1.3, 4.4, 4, [0.05, 0.13, 0.03], [0.2, 0.32, 0.08], [[0.18, 0.12, 0.08], [0.3, 0.22, 0.15]], 31));
  out.push(blobLQ(3.6, 6.2, 3.2, 2.6, 5, [0.06, 0.15, 0.04], [0.22, 0.34, 0.09], [[0.18, 0.12, 0.08], [0.3, 0.22, 0.15]], 41));
  out.push(blobLQ(6.5, 7.6, 1.9, 3.0, 4, [0.1, 0.2, 0.05], [0.3, 0.42, 0.12], [[0.75, 0.73, 0.7], [0.85, 0.84, 0.8]], 51));
  return out;
}

// understorey: bushes (small-leaf clusters) and fern clumps (HQ only)
export function makeUnderstorey() {
  const bush = (() => {
    const r = rng(77); const B = new GeoBuilder(1);
    for (let k = 0; k < 16; k++) {
      const dir = randUnit(r); dir.y = Math.abs(dir.y) * 0.7 + 0.1; dir.normalize();
      const o = new THREE.Vector3(dir.x * 0.5, 0.35 + dir.y * 0.5, dir.z * 0.5);
      const d = dir.clone().add(new THREE.Vector3(0, 0.4, 0)).normalize();
      const w = new THREE.Vector3().crossVectors(d, randUnit(r)).normalize();
      const k2 = 0.75 + 0.35 * r();
      B.card(0, o.addScaledVector(d, -0.35), d, w, 1.05, 0.9, k < 8 ? 3 : 0, dir, [0.62 * k2, 0.78 * k2, 0.45 * k2], 0.1);
    }
    return B.build();
  })();
  const fern = (() => {
    const r = rng(91); const B = new GeoBuilder(1);
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + r() * 0.3;
      const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const d = out.clone().multiplyScalar(0.62).add(new THREE.Vector3(0, 0.78, 0)).normalize();
      const w = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).applyAxisAngle(d, 0.25);
      const k2 = 0.8 + 0.3 * r();
      B.card(0, new THREE.Vector3(0, 0.02, 0), d, w, 1.15 + 0.3 * r(), 0.75, 2, new THREE.Vector3(out.x * 0.4, 1, out.z * 0.4).normalize(), [0.7 * k2, 0.85 * k2, 0.55 * k2], 0.55);
    }
    return B.build();
  })();
  return { bush, fern };
}

export function makeRockGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.attributes.position;
  const r = rng(77);
  const bumps = Array.from({ length: 9 }, () => [randUnit(r), 0.15 + r() * 0.25]);
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
    let k = 1;
    for (const [d, a] of bumps) k += a * Math.max(0, v.dot(d) - 0.55) * 2.2;
    // flattened facets
    k *= 1 - 0.12 * Math.abs(Math.sin(v.x * 3.1 + v.z * 2.3));
    v.multiplyScalar(k);
    if (v.y < -0.2) v.y = -0.2 + (v.y + 0.2) * 0.3;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  g.scale(1.3, 0.8, 1.0);
  return shade(prep(g), [0.3, 0.29, 0.28], [0.5, 0.48, 0.45], -0.5, 0.9);
}
export function makePebbleGeometry() {
  const g = jitter(prep(new THREE.IcosahedronGeometry(0.1, 0)), 0.04, 5);
  g.scale(1.3, 0.6, 1);
  return shade(g, [0.32, 0.3, 0.28], [0.55, 0.52, 0.48], -0.06, 0.06);
}

// ---------------------------------------------------------------- materials
export function makePropMaterials() {
  const wind = (amp) => `
    #ifdef USE_INSTANCING
      float sway = max(position.y - 1.0, 0.0);
      vec3 ip = instanceMatrix[3].xyz;
      float ph = uTime * (1.1 + uWind * 1.6) + ip.x * 0.21 + ip.z * 0.17;
      float gust = 0.6 + 0.4 * sin(uTime * 0.37 + ip.x * 0.01);
      float A = ${amp} * (0.25 + uWind * 1.5) * gust;
      transformed.x += sin(ph) * A * sway + sin(ph * 3.1 + position.x * 2.0) * A * 0.35 * min(sway, 1.0);
      transformed.z += cos(ph * 0.8) * A * 0.7 * sway;
    #endif
  `;
  const windPars = 'uniform float uWind;';
  const snowTop = `
    float snowK = uSnowCover * smoothstep(0.15, 0.7, normalize(vWNormal).y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.96), snowK * 0.85);
  `;
  // LQ foliage (vertex colours)
  const foliage = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }), {
    vertexPars: windPars, vertexMain: wind('0.03'), worldVarying: true, tex: true,
    colorFrag: `diffuseColor.rgb *= 0.85 + 0.3 * vnoise(vWPos.xz * 0.7 + vWPos.y);` + snowTop,
  }, 'foliage');
  // HQ leaves: alpha-tested atlas cards with translucency toward the sun
  const leafFrag = `
    vec4 lc = texture2D(tLeaves, vLUv);
    float mipK = clamp(length(fwidth(vLUv)) * 900.0, 1.0, 2.6);
    if (lc.a * mipK < 0.5) discard;
    diffuseColor.rgb = lc.rgb * lc.rgb * vColor.rgb * 2.2;
  ` + snowTop;
  const leaves = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, side: THREE.DoubleSide }), {
    vertexPars: windPars + ' varying vec2 vLUv;', vertexMain: 'vLUv = uv;' + wind('0.045'), worldVarying: true, tex: true,
    fragPars: 'varying vec2 vLUv;',
    colorFrag: leafFrag,
    emissiveFrag: `
      // cheap translucency: light shining through leaves seen against the sun
      float trans = pow(max(dot(normalize(-vViewPosition), uSunDirV), 0.0), 3.0) * (1.0 - uNight);
      totalEmissiveRadiance += diffuseColor.rgb * uSunColor * trans * 0.6;
    `,
  }, 'leaves');
  const leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  leafDepth.onBeforeCompile = (sh) => {
    sh.uniforms.tLeaves = U.tLeaves;
    leafDepth.userData.shader = sh;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLUv;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLUv = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLUv; uniform sampler2D tLeaves;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (texture2D(tLeaves, vLUv).a < 0.5) discard;');
  };
  const barkOf = (tname) => patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }), {
    vertexPars: windPars + ' varying vec2 vBUv;', vertexMain: 'vBUv = uv;' + wind('0.012'), worldVarying: true, tex: true,
    fragPars: 'varying vec2 vBUv;',
    colorFrag: `vec4 bk = texD(${tname}, vBUv); diffuseColor.rgb = bk.rgb * vColor.rgb * 1.15; float barkH = bk.a;` + snowTop,
    roughFrag: `roughnessFactor = mix(0.8, 0.97, texture2D(${tname}N, vBUv).a);`,
    normalFrag: `normal = nmap(normal, vViewPosition, vBUv, unpackN(texture2D(${tname}N, vBUv), 1.0));`,
  }, 'bark-' + tname);
  const bark = barkOf('tBark'), birch = barkOf('tBirch');
  const rock = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), {
    worldVarying: true, tex: true,
    colorFrag: `
      vec3 wn = normalize(vWNormal);
      vec4 rk = triplanar(tRock, vWPos, wn, 0.35);
      diffuseColor.rgb = rk.rgb * vColor.rgb * 2.2 * (0.8 + 0.4 * fbm3(vWPos.xz * 0.3));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.6, 0.75, 0.45) * 1.2, smoothstep(0.55, 0.9, wn.y) * 0.35);
      float rkH = rk.a;
    ` + snowTop,
    normalFrag: `if (uDetail > 0.7) normal = perturbN(-vViewPosition, normal, rkH, 0.4);`,
    fragPars: BUMP_GLSL,
  }, 'rock');
  const metal = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.35, metalness: 0.85 }), {}, 'metal');
  const plain = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), {}, 'plain');
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true });
  const lampGlow = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0 }), {
    emissiveFrag: `totalEmissiveRadiance = vColor.rgb * (0.2 + 7.0 * uNight);`,
  }, 'lamp');
  // retro-reflective material (delineator bands, sign borders): glows when lit by headlights at night
  const retro = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 1 }), {
    fragPars: 'uniform float uHeadlights;',
    emissiveFrag: `float dRet = length(vViewPosition); totalEmissiveRadiance = vColor.rgb * uHeadlights * uNight * 2.4 * smoothstep(160.0, 20.0, dRet);`,
  }, 'retro');
  return { foliage, leaves, leafDepth, bark, birch, rock, metal, plain, glow, lampGlow, retro };
}

// ---------------------------------------------------- roadside furniture
export function makePoleGeometry() {
  const parts = [];
  const pole = new THREE.CylinderGeometry(0.11, 0.15, 9, 6); pole.translate(0, 4.5, 0);
  parts.push(shade(prep(pole), [0.2, 0.15, 0.1], [0.36, 0.28, 0.2], 0, 9));
  const bar = new THREE.BoxGeometry(1.8, 0.12, 0.12); bar.translate(0, 8.4, 0);
  parts.push(shade(prep(bar), [0.3, 0.24, 0.17], [0.3, 0.24, 0.17], 0, 1));
  for (const x of [-0.75, 0, 0.75]) {
    const ins = new THREE.CylinderGeometry(0.05, 0.06, 0.18, 5); ins.translate(x, 8.55, 0);
    parts.push(shade(prep(ins), [0.6, 0.62, 0.66], [0.8, 0.82, 0.86], 0, 1));
  }
  return mergeGeometries(parts);
}

// white post (plain part) + reflective band (retro part)
export function makeDelineatorGeometry() {
  const post = new THREE.CylinderGeometry(0.06, 0.07, 1.0, 6); post.translate(0, 0.5, 0);
  const cap = new THREE.SphereGeometry(0.06, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2); cap.translate(0, 1.0, 0);
  const band = new THREE.BoxGeometry(0.09, 0.16, 0.135); band.translate(0, 0.8, 0);
  return {
    plain: mergeGeometries([shade(prep(post), [0.75, 0.75, 0.72], [0.95, 0.95, 0.93], 0, 1), shade(prep(cap), [0.95, 0.95, 0.93], [0.95, 0.95, 0.93], 0, 1)]),
    retro: shade(prep(band), [1.0, 0.55, 0.08], [1.0, 0.55, 0.08], 0, 1),
  };
}

export function makeStreetLightGeometry() {
  const parts = [];
  const pole = new THREE.CylinderGeometry(0.07, 0.12, 7.5, 8); pole.translate(0, 3.75, 0);
  parts.push(shade(prep(pole), [0.18, 0.19, 0.21], [0.35, 0.36, 0.38], 0, 7.5));
  const arm = new THREE.CylinderGeometry(0.04, 0.05, 1.9, 6); arm.rotateX(Math.PI / 2 - 0.15); arm.translate(0, 7.55, 0.9);
  parts.push(shade(prep(arm), [0.3, 0.3, 0.32], [0.3, 0.3, 0.32], 0, 1));
  const head = new THREE.CylinderGeometry(0.12, 0.28, 0.18, 10); head.translate(0, 7.62, 1.85);
  parts.push(shade(prep(head), [0.22, 0.22, 0.24], [0.28, 0.28, 0.3], 0, 1));
  return mergeGeometries(parts);
}
export function makeLampHeadGeometry() {
  const lens = new THREE.CylinderGeometry(0.24, 0.24, 0.03, 10); lens.translate(0, 7.52, 1.85);
  return shade(prep(lens), [1.0, 0.8, 0.5], [1.0, 0.8, 0.5], 0, 1);
}
// sign post (two legs) for a sign face of width w, bottom at y0
export function makeSignPostGeometry(w, y0, h) {
  const parts = [];
  const legs = w > 1.4 ? [-w * 0.35, w * 0.35] : [0];
  for (const x of legs) {
    const p = new THREE.CylinderGeometry(0.045, 0.05, y0 + h * 0.6, 6); p.translate(x, (y0 + h * 0.6) / 2, -0.06);
    parts.push(shade(prep(p), [0.45, 0.46, 0.48], [0.62, 0.63, 0.66], 0, 3));
  }
  const back = new THREE.BoxGeometry(w + 0.06, h + 0.06, 0.03); back.translate(0, y0 + h / 2, -0.03);
  parts.push(shade(prep(back), [0.55, 0.56, 0.58], [0.55, 0.56, 0.58], 0, 1));
  return mergeGeometries(parts);
}
// wooden fence segment (meadows) along local +Z, length L
export function makeFenceGeometry(L) {
  const parts = [];
  const n = Math.max(2, Math.round(L / 2.4));
  for (let i = 0; i <= n; i++) {
    const p = new THREE.BoxGeometry(0.1, 1.1, 0.1); p.translate(0, 0.55, -L / 2 + (L * i) / n);
    parts.push(shade(prep(p), [0.22, 0.16, 0.1], [0.36, 0.27, 0.18], 0, 1.1));
  }
  for (const y of [0.45, 0.9]) {
    const r = new THREE.BoxGeometry(0.05, 0.09, L); r.translate(0.06, y, 0);
    parts.push(shade(prep(r), [0.34, 0.25, 0.16], [0.4, 0.3, 0.2], 0, 1));
  }
  return mergeGeometries(parts);
}
// small village house: walls + pitched roof (+ chimney), footprint w x d
export function makeHouseGeometry(w, d, h, wallC, roofC) {
  const parts = [];
  const walls = new THREE.BoxGeometry(w, h, d); walls.translate(0, h / 2, 0);
  parts.push(shade(prep(walls), wallC.map((c) => c * 0.8), wallC, 0, h));
  // gable roof from a triangular prism
  const shape = new THREE.Shape(); shape.moveTo(-w / 2 - 0.35, 0); shape.lineTo(0, h * 0.55); shape.lineTo(w / 2 + 0.35, 0); shape.closePath();
  const gable = new THREE.ExtrudeGeometry(shape, { depth: d + 0.5, bevelEnabled: false }); gable.translate(0, h, -d / 2 - 0.25);
  parts.push(shade(prep(gable), roofC.map((c) => c * 0.7), roofC, h, h + h * 0.55));
  // windows + door (dark), slightly proud of the wall
  for (const sx of [-1, 1]) {
    const win = new THREE.BoxGeometry(0.7, 0.8, 0.04); win.translate(sx * w * 0.25, h * 0.55, d / 2 + 0.02);
    parts.push(shade(prep(win), [0.06, 0.08, 0.1], [0.12, 0.16, 0.2], 0, h));
  }
  const door = new THREE.BoxGeometry(0.8, 1.7, 0.04); door.translate(0, 0.85, -d / 2 - 0.02);
  parts.push(shade(prep(door), [0.2, 0.12, 0.07], [0.28, 0.17, 0.1], 0, 2));
  const ch = new THREE.BoxGeometry(0.4, 1.2, 0.4); ch.translate(w * 0.25, h + h * 0.4, d * 0.2);
  parts.push(shade(prep(ch), [0.4, 0.3, 0.26], [0.5, 0.38, 0.32], 0, 1));
  return mergeGeometries(parts);
}
