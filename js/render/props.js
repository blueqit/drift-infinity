// Procedural low-poly prop geometries (vertex coloured) and shared materials.
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial, mergeGeometries, prep } from './shaders.js';
import { rng } from '../util.js';

function jitter(geo, amt, seed) {
  const r = rng(seed);
  const p = geo.attributes.position;
  // jitter shared positions consistently (by rounded key)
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
  // vertical gradient colour (darker at the bottom = fake AO)
  const p = geo.attributes.position;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, Math.max(0, (p.getY(i) - yMin) / (yMax - yMin)));
    for (let k = 0; k < 3; k++) c[i * 3 + k] = c0[k] + (c1[k] - c0[k]) * t;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}

export function makeTreeGeometries() {
  const out = [];
  // 0: pine / fir
  {
    const parts = [];
    const trunk = new THREE.CylinderGeometry(0.16, 0.28, 3.2, 6, 1, true); trunk.translate(0, 1.6, 0);
    parts.push(shade(prep(trunk), [0.16, 0.1, 0.06], [0.3, 0.2, 0.12], 0, 3));
    const tiers = [[2.6, 1.0, 3.6], [2.1, 2.7, 3.2], [1.55, 4.3, 2.8], [1.0, 5.8, 2.3], [0.55, 7.1, 1.6]];
    tiers.forEach(([r, y, h], i) => {
      const c = new THREE.ConeGeometry(r, h, 9, 1, false); c.translate(0, y + h / 2, 0);
      const g = jitter(prep(c), 0.35, 11 + i);
      parts.push(shade(g, [0.04, 0.12, 0.06], [0.12, 0.26, 0.11], y, y + h));
    });
    out.push(mergeGeometries(parts));
  }
  // 1: broadleaf
  {
    const parts = [];
    const trunk = new THREE.CylinderGeometry(0.18, 0.32, 3.4, 6, 1, true); trunk.translate(0, 1.7, 0);
    parts.push(shade(prep(trunk), [0.18, 0.12, 0.08], [0.32, 0.24, 0.16], 0, 3.4));
    const blobs = [[0, 4.6, 0, 2.3], [1.1, 4.0, 0.4, 1.6], [-1.0, 4.2, -0.5, 1.7], [0.2, 5.6, -0.3, 1.6], [-0.3, 4.1, 1.1, 1.5]];
    blobs.forEach(([x, y, z, r], i) => {
      const s = new THREE.IcosahedronGeometry(r, 1); s.translate(x, y, z);
      const g = jitter(prep(s), 0.5, 31 + i);
      parts.push(shade(g, [0.08, 0.17, 0.05], [0.24, 0.36, 0.1], y - r, y + r));
    });
    out.push(mergeGeometries(parts));
  }
  // 2: cactus (saguaro)
  {
    const parts = [];
    const col0 = [0.12, 0.25, 0.1], col1 = [0.24, 0.4, 0.17];
    const main = new THREE.CylinderGeometry(0.32, 0.36, 5, 8); main.translate(0, 2.5, 0);
    parts.push(shade(prep(main), col0, col1, 0, 5));
    const capT = new THREE.SphereGeometry(0.32, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2); capT.translate(0, 5, 0);
    parts.push(shade(prep(capT), col1, col1, 0, 1));
    for (const [side, y0, h] of [[1, 1.8, 1.8], [-1, 2.6, 1.4]]) {
      const arm = new THREE.CylinderGeometry(0.22, 0.24, 0.9, 7); arm.rotateZ(Math.PI / 2); arm.translate(side * 0.7, y0, 0);
      parts.push(shade(prep(arm), col0, col1, 0, 5));
      const up = new THREE.CylinderGeometry(0.22, 0.24, h, 7); up.translate(side * 1.1, y0 + h / 2, 0);
      parts.push(shade(prep(up), col0, col1, 0, 5));
      const cap = new THREE.SphereGeometry(0.22, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2); cap.translate(side * 1.1, y0 + h, 0);
      parts.push(shade(prep(cap), col1, col1, 0, 1));
    }
    out.push(mergeGeometries(parts));
  }
  // 3: palm
  {
    const parts = [];
    const segs = 7;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs;
      const c = new THREE.CylinderGeometry(0.2 - 0.06 * t1, 0.24 - 0.06 * t0, 7.5 / segs, 7, 1, true);
      const bend = (t) => 1.4 * t * t;
      c.translate(0, 7.5 / segs / 2, 0);
      c.rotateZ(-0.25 * t0);
      c.translate(bend(t0), t0 * 7.5, 0);
      parts.push(shade(prep(c), [0.32, 0.25, 0.17], [0.45, 0.37, 0.25], 0, 8));
    }
    const top = [1.4, 7.4, 0];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2;
      const leaf = new THREE.PlaneGeometry(3.6, 0.9, 6, 1);
      const p = leaf.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) + 1.8;
        const w = p.getY(i) * Math.sin((x / 3.6) * Math.PI) * 0.9;
        p.setXYZ(i, x, -0.12 * x * x, w);
      }
      leaf.rotateY(a); leaf.translate(top[0], top[1], top[2]);
      const g = prep(leaf);
      parts.push(shade(g, [0.1, 0.24, 0.07], [0.2, 0.38, 0.1], 5, 8));
    }
    out.push(mergeGeometries(parts));
  }
  return out;
}

export function makeRockGeometry() {
  const g = jitter(prep(new THREE.IcosahedronGeometry(1, 1)), 0.55, 77);
  g.scale(1.3, 0.75, 1.0);
  return shade(g, [0.28, 0.27, 0.26], [0.48, 0.46, 0.43], -0.8, 0.8);
}

// shared materials
export function makePropMaterials() {
  const wind = `
    #ifdef USE_INSTANCING
      float sway = max(position.y - 1.2, 0.0);
      vec3 ip = instanceMatrix[3].xyz;
      float ph = uTime * 1.6 + ip.x * 0.21 + ip.z * 0.17;
      transformed.x += sin(ph) * 0.035 * sway;
      transformed.z += cos(ph * 0.8) * 0.025 * sway;
    #endif
  `;
  const foliage = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }), {
    vertexMain: wind,
    worldVarying: true,
    colorFrag: `diffuseColor.rgb *= 0.85 + 0.3 * vnoise(vWPos.xz * 0.7 + vWPos.y);`,
  }, 'foliage');
  const rock = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), {
    worldVarying: true,
    colorFrag: `diffuseColor.rgb *= 0.75 + 0.5 * fbm3(vWPos.xz * 1.3 + vWPos.y * 0.7);`,
  }, 'rock');
  const metal = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.35, metalness: 0.85 }), {}, 'metal');
  const plain = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), {}, 'plain');
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true });
  const lampGlow = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0 }), {
    emissiveFrag: `totalEmissiveRadiance = vColor.rgb * (0.2 + 7.0 * uNight);`,
  }, 'lamp');
  return { foliage, rock, metal, plain, glow, lampGlow };
}

// Simple geometry builders for roadside furniture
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

export function makeDelineatorGeometry() {
  const parts = [];
  const post = new THREE.BoxGeometry(0.12, 1.0, 0.12); post.translate(0, 0.5, 0);
  parts.push(shade(prep(post), [0.75, 0.75, 0.72], [0.92, 0.92, 0.9], 0, 1));
  const band = new THREE.BoxGeometry(0.125, 0.22, 0.125); band.translate(0, 0.78, 0);
  parts.push(shade(prep(band), [0.03, 0.03, 0.03], [0.03, 0.03, 0.03], 0, 1));
  return mergeGeometries(parts);
}

export function makeStreetLightGeometry() {
  const parts = [];
  const pole = new THREE.CylinderGeometry(0.09, 0.14, 8.5, 8); pole.translate(0, 4.25, 0);
  parts.push(shade(prep(pole), [0.18, 0.19, 0.21], [0.35, 0.36, 0.38], 0, 8.5));
  const arm = new THREE.BoxGeometry(0.1, 0.1, 2.2); arm.translate(0, 8.4, 1.05);
  parts.push(shade(prep(arm), [0.3, 0.3, 0.32], [0.3, 0.3, 0.32], 0, 1));
  const head = new THREE.BoxGeometry(0.4, 0.14, 0.8); head.translate(0, 8.3, 2.1);
  parts.push(shade(prep(head), [0.25, 0.25, 0.27], [0.25, 0.25, 0.27], 0, 1));
  return mergeGeometries(parts);
}
export function makeLampHeadGeometry() {
  const lens = new THREE.BoxGeometry(0.34, 0.04, 0.7); lens.translate(0, 8.21, 2.1);
  return shade(prep(lens), [1.0, 0.78, 0.45], [1.0, 0.78, 0.45], 0, 1);
}
