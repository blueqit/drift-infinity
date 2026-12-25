// "Kaveh GT" procedural sports coupe. The body is a smooth loft of
// superellipse cross-sections (rounded shoulders, tumblehome, flared
// fenders) plus a fastback greenhouse; glass, lights and trim are separate
// meshes so they get their own materials. Body frame: +Z forward, +X left,
// origin at the centre of gravity (ground at y = -0.5).
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial } from './shaders.js';
import { clamp, lerp, smoothstep } from '../util.js';

const WHEEL_Z = [1.27, -1.33];
const WHEEL_X = 0.79;
const WHEEL_Y = -0.165;
const ARCH_R = 0.385;
const Z0 = -2.24, Z1 = 2.25;

// ---- body profiles --------------------------------------------------------
function hwLower(z) {
  let w = 0.84;
  w += 0.085 * Math.exp(-Math.pow((z - WHEEL_Z[0]) / 0.5, 2));
  w += 0.11 * Math.exp(-Math.pow((z - WHEEL_Z[1]) / 0.55, 2));
  w -= 0.02 * Math.exp(-Math.pow((z + 0.1) / 0.5, 2)); // waist between the fenders
  if (z > 1.75) w *= 1 - 0.2 * Math.pow((z - 1.75) / 0.5, 2);
  if (z < -1.85) w *= 1 - 0.2 * Math.pow((-1.85 - z) / 0.39, 2);
  return w;
}
function yTop(z) {
  // hood rises from the nose to the cowl, flat-ish deck, small ducktail
  if (z > 0.62) {
    // long, low bonnet that falls away to a sharp nose (sleeker front)
    const t = (z - 0.62) / (Z1 - 0.62);
    return lerp(0.235, -0.045, Math.pow(t, 1.65));
  }
  if (z > -1.4) return 0.235 + 0.02 * Math.exp(-Math.pow((z + 1.33) / 0.4, 2));
  const t = smoothstep(-1.4, Z0, z);
  return lerp(0.25, 0.17, t * t) + 0.045 * Math.exp(-Math.pow((z + 2.02) / 0.11, 2));
}
function yBot(z) {
  let y = -0.37;
  if (z > 1.8) y = lerp(-0.37, -0.3, smoothstep(1.8, Z1, z));
  if (z < -1.75) y = lerp(-0.37, -0.25, smoothstep(-1.75, Z0, z));
  return y;
}

function splitGroups(g, fn, count, vx) {
  const idx = g.index.array, p = g.attributes.position.array, n = g.attributes.normal.array;
  const buckets = Array.from({ length: count }, () => []);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    const cx = (p[a * 3] + p[b * 3] + p[c * 3]) / 3, cy = (p[a * 3 + 1] + p[b * 3 + 1] + p[c * 3 + 1]) / 3, cz = (p[a * 3 + 2] + p[b * 3 + 2] + p[c * 3 + 2]) / 3;
    const nx = (n[a * 3] + n[b * 3] + n[c * 3]) / 3, ny = (n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1]) / 3, nz = (n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2]) / 3;
    const xf = vx ? Math.max(Math.abs(vx[a]), Math.abs(vx[b]), Math.abs(vx[c])) : 0;
    buckets[fn(cx, cy, cz, nx, ny, nz, xf)].push(a, b, c);
  }
  const all = [];
  g.clearGroups();
  let start = 0;
  buckets.forEach((bk, i) => { all.push(...bk); g.addGroup(start, bk.length, i); start += bk.length; });
  g.setIndex(all);
  return g;
}

function gridGeometry(pos, rows, cols, wrap) {
  const idx = [];
  for (let s = 0; s < rows - 1; s++) for (let k = 0; k < (wrap ? cols : cols - 1); k++) {
    const a = s * cols + k, b = s * cols + ((k + 1) % cols), c = a + cols, d = b + cols;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

function loftLower() {
  const NZ = 150, NH = 26; // samples per half section
  const half = [];
  for (let k = 0; k <= NH; k++) {
    const a = -Math.PI / 2 + (k / NH) * Math.PI; // bottom -> top
    const n = a < 0 ? 3.6 : 2.5;
    const ca = Math.cos(a), sa = Math.sin(a);
    let x = Math.pow(Math.abs(ca), 2 / n);
    const y = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / n);
    if (a > 0) x *= 1 - 0.1 * sa * sa; // tumblehome
    x += 0.014 * Math.exp(-Math.pow((a - 0.42) / 0.07, 2)); // shoulder character line
    half.push([x, y]);
  }
  const ring = [];
  for (let k = 0; k < half.length; k++) ring.push(half[k]);
  for (let k = half.length - 2; k >= 1; k--) ring.push([-half[k][0], half[k][1]]);
  const R = ring.length;
  const pos = [];
  for (let s = 0; s <= NZ; s++) {
    // denser sampling near the ends
    const u = s / NZ;
    const z = lerp(Z0, Z1, 0.5 - 0.5 * Math.cos(u * Math.PI) * 0.985 + (u - 0.5) * 0.015);
    const hw = hwLower(z), yb = yBot(z), yt = yTop(z);
    const endF = z > 2.12 ? Math.sqrt(Math.max(0.0, 1 - Math.pow((z - 2.12) / 0.13, 2))) : z < -2.08 ? Math.sqrt(Math.max(0.0, 1 - Math.pow((-2.08 - z) / 0.16, 2))) : 1;
    const shrink = lerp(0.72, 1, Math.pow(endF, 0.5));
    const fz = Math.exp(-Math.pow((z - 1.2) / 0.6, 2)), rz = Math.exp(-Math.pow((z + 1.35) / 0.55, 2));
    const yc = (yb + yt) / 2, hh = (yt - yb) / 2;
    for (let k = 0; k < R; k++) {
      const [xf, yf] = ring[k];
      let x = xf * hw * shrink;
      let y = yc + yf * hh * lerp(0.75, 1, endF);
      if (yf > 0) {
        // muscular fender peaks either side of a lower bonnet / deck centre
        const ax = Math.abs(x);
        const peak = Math.exp(-Math.pow((ax - 0.64) / 0.13, 2));
        y += yf * yf * (0.045 * fz + 0.035 * rz) * peak * endF;
        y -= Math.pow(yf, 4) * 0.018 * fz * Math.exp(-Math.pow(ax / 0.32, 2));
      }
      if (Math.abs(xf) > 0.55) {
        for (const wz of WHEEL_Z) {
          const dz = z - wz, dy = y - WHEEL_Y;
          if (dz * dz + dy * dy < ARCH_R * ARCH_R || (Math.abs(dz) < ARCH_R && dy < 0)) {
            y = WHEEL_Y + Math.sqrt(Math.max(0, ARCH_R * ARCH_R - dz * dz));
            x *= 0.985;
          }
        }
      }
      pos.push(x, y, z);
    }
  }
  const g = gridGeometry(pos, NZ + 1, R, true);
  // end caps
  const p = g.attributes.position.array;
  const idx = Array.from(g.index.array);
  const P = Array.from(p);
  const c0 = P.length / 3; P.push(0, (yBot(Z0) + yTop(Z0)) / 2, Z0 - 0.004);
  const c1 = P.length / 3; P.push(0, (yBot(Z1) + yTop(Z1)) / 2, Z1 + 0.004);
  for (let k = 0; k < R; k++) { idx.push(c0, (k + 1) % R, k); idx.push(c1, NZ * R + k, NZ * R + ((k + 1) % R)); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return splitGroups(geo, (cx, cy, cz, nx, ny, nz) => {
    if (ny > 0.55 && Math.abs(cx) < 0.7 && cz < 0.6 && cz > -1.55) return 2; // under the greenhouse
    if (cy < -0.3) return 1; // sills / underside
    if (Math.abs(cx) > 0.45) for (const wz of WHEEL_Z) if (Math.hypot(cz - wz, cy - WHEEL_Y) < ARCH_R + 0.012 && ny < 0.25) return 1;
    if (cz < -2.12 && cy < -0.16) return 1; // diffuser
    if (cz > 2.12 && cy < -0.2) return 1; // splitter
    return 0;
  }, 3);
}

export function roofY(z) {
  const zf = 0.66;
  if (z > -0.05) return lerp(0.79, 0.225, Math.pow(smoothstep(-0.05, zf, z), 0.95)); // windscreen rake
  if (z > -0.6) return 0.79 + 0.006 * Math.sin(((z + 0.6) / 0.55) * Math.PI);
  return lerp(0.79, 0.255, Math.pow(smoothstep(-0.6, -1.92, z), 1.25)); // fastback
}
function loftCabin() {
  const zf = 0.66, zr = -1.92, NZ = 160;
  const sec = [];
  const NS = 18;
  for (let k = 0; k <= NS; k++) {
    const t = k / NS; // 0 = base, 1 = roof centre
    const a = t * Math.PI / 2;
    const x = Math.pow(Math.cos(a), 0.55);
    const y = Math.pow(Math.sin(a), 0.75);
    sec.push([x, y]);
  }
  const ring = [];
  for (const p of sec) ring.push(p);
  for (let k = sec.length - 2; k >= 0; k--) ring.push([-sec[k][0], sec[k][1]]);
  const R = ring.length;
  const pos = [], VX = [];
  for (let s = 0; s <= NZ; s++) {
    const z = lerp(zr, zf, s / NZ);
    const base = yTop(z) - 0.025;
    const top = Math.max(roofY(z), base + 0.01);
    const endT = Math.min(smoothstep(zr, zr + 0.7, z), 1 - smoothstep(zf - 0.4, zf, z));
    const wBase = lerp(0.72, 0.8, endT) * Math.min(1, hwLower(z) / 0.86), wRoof = lerp(0.5, 0.6, endT);
    for (let k = 0; k < R; k++) {
      const [xf, yf] = ring[k];
      const y = lerp(base, top, yf);
      const w = lerp(wBase, wRoof, Math.pow(yf, 1.5));
      pos.push(xf * w, y, z); VX.push(xf);
    }
  }
  const g = gridGeometry(pos, NZ + 1, R, false);
  g.computeVertexNormals();
  return splitGroups(g, (cx, cy, cz, nx, ny, nz, xf) => {
    const ry = roofY(cz);
    const belt = yTop(cz) + 0.06;
    if (Math.abs(nx) > 0.5) return cy > belt && cy < ry - 0.07 && cz < 0.4 && cz > -1.2 + (cy - belt) * 0.9 ? 1 : 0; // side glass (DLO)
    if (nz > 0.3) return xf < 0.8 && cy < 0.765 ? 1 : 0; // windscreen (A-pillars stay painted)
    if (nz < -0.2) return xf < 0.72 && cy < 0.72 && cy > 0.33 ? 1 : 0; // rear window
    return 0;
  }, 2, VX);
}

// ---- wheels -----------------------------------------------------------------
function discTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(128, 128, 30, 128, 128, 128);
  g.addColorStop(0, '#3a3a3c'); g.addColorStop(0.45, '#8d8e90'); g.addColorStop(1, '#6d6e70');
  c.fillStyle = g; c.fillRect(0, 0, 256, 256);
  c.strokeStyle = 'rgba(40,40,40,0.35)';
  for (let r = 60; r < 128; r += 3) { c.beginPath(); c.arc(128, 128, r, 0, Math.PI * 2); c.stroke(); }
  c.fillStyle = '#1d1d1f';
  for (let ring = 0; ring < 3; ring++) for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2 + ring * 0.12, r = 78 + ring * 14;
    c.beginPath(); c.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 3.2, 0, Math.PI * 2); c.fill();
  }
  c.fillStyle = '#2b2b2d'; c.beginPath(); c.arc(128, 128, 50, 0, Math.PI * 2); c.fill();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function tyreTexture() {
  // sidewall lettering + tread blocks (unwrapped: u around, v across the tyre)
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = '#1a1a1b'; c.fillRect(0, 0, 1024, 128);
  // tread band in the middle
  c.fillStyle = '#121213'; c.fillRect(0, 40, 1024, 48);
  c.fillStyle = '#0a0a0a';
  for (let x = 0; x < 1024; x += 16) { c.fillRect(x, 44, 3, 40); c.fillRect(x + 8, 40, 2, 8); }
  c.fillRect(0, 56, 1024, 3); c.fillRect(0, 70, 1024, 3);
  // sidewall text on both edges
  c.fillStyle = '#4a4a4c'; c.font = '700 13px sans-serif';
  for (let k = 0; k < 4; k++) { c.fillText('KAVEH SPORT · 245/40 R19', k * 256 + 30, 20); c.fillText('DRIFT ∞', k * 256 + 70, 118); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = THREE.RepeatWrapping;
  return t;
}

function spokeGeometry() {
  // tapered, slightly concave double spoke (local: radial along +Y, axle along +X)
  const shape = new THREE.Shape();
  shape.moveTo(-0.016, 0.06); shape.lineTo(-0.024, 0.205); shape.lineTo(-0.008, 0.222); shape.lineTo(0.008, 0.222); shape.lineTo(0.024, 0.205); shape.lineTo(0.016, 0.06); shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.024, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 2 });
  g.rotateY(Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const r = p.getY(i);
    p.setX(i, p.getX(i) - 0.035 * Math.sin(((r - 0.06) / 0.16) * Math.PI) * 0.6); // concave dish
  }
  g.computeVertexNormals();
  return g;
}

function makeWheel(mats, rear, tex) {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  g.add(spin);
  const w = rear ? 0.275 : 0.255, R = 0.335, rimR = 0.24;
  const prof = [];
  const N = 20;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI;
    const x = -Math.cos(a) * w / 2;
    const bulge = Math.pow(Math.sin(a), 0.32);
    const r = rimR + 0.012 + (R - rimR - 0.012) * bulge - 0.004 * Math.pow(Math.sin(a * 2), 2);
    prof.push(new THREE.Vector2(r, x));
  }
  const tyre = new THREE.LatheGeometry(prof, 56);
  tyre.rotateZ(Math.PI / 2);
  // lathe uv: u around, v along the profile (side->tread->side)
  const tm = new THREE.Mesh(tyre, mats.rubber);
  tm.castShadow = true;
  spin.add(tm);
  const barrel = new THREE.CylinderGeometry(rimR, rimR, w * 0.92, 40, 1, true);
  barrel.rotateZ(Math.PI / 2);
  spin.add(new THREE.Mesh(barrel, mats.rimInner));
  const face = new THREE.Group();
  // rim lip
  const lip = new THREE.TorusGeometry(rimR - 0.004, 0.011, 8, 48);
  lip.rotateY(Math.PI / 2);
  face.add(new THREE.Mesh(lip, mats.rimLip));
  const dish = new THREE.RingGeometry(rimR * 0.9, rimR * 1.0, 48, 1);
  dish.rotateY(Math.PI / 2);
  face.add(new THREE.Mesh(dish, mats.rim));
  const sp = spokeGeometry();
  for (let k = 0; k < 10; k++) {
    const m = new THREE.Mesh(sp, mats.rim);
    m.rotation.x = Math.floor(k / 2) * (Math.PI * 2 / 5) + (k & 1 ? 0.15 : -0.15);
    m.castShadow = false;
    face.add(m);
  }
  const hub = new THREE.CylinderGeometry(0.06, 0.07, 0.05, 24); hub.rotateZ(Math.PI / 2);
  face.add(new THREE.Mesh(hub, mats.rim));
  const cap = new THREE.CylinderGeometry(0.034, 0.034, 0.054, 20); cap.rotateZ(Math.PI / 2);
  face.add(new THREE.Mesh(cap, mats.capMat));
  for (let k = 0; k < 5; k++) {
    const nut = new THREE.CylinderGeometry(0.009, 0.009, 0.06, 6); nut.rotateZ(Math.PI / 2);
    const m = new THREE.Mesh(nut, mats.chrome);
    const a = (k / 5) * Math.PI * 2;
    m.position.set(0, Math.cos(a) * 0.047, Math.sin(a) * 0.047);
    face.add(m);
  }
  face.position.x = w * 0.3;
  spin.add(face);
  // brake disc (spins) + caliper (stays put)
  const disc = new THREE.CylinderGeometry(0.175, 0.175, 0.028, 40);
  disc.rotateZ(Math.PI / 2);
  const dm = new THREE.Mesh(disc, mats.disc);
  dm.position.x = 0.0;
  spin.add(dm);
  const cal = new THREE.CapsuleGeometry(0.035, 0.11, 4, 10);
  const cm = new THREE.Mesh(cal, mats.caliper);
  cm.position.set(0.035, 0.135, rear ? 0.07 : -0.07);
  cm.rotation.x = rear ? 0.5 : -0.5;
  g.add(cm);
  g.userData.spin = spin;
  return g;
}

export function createCarMaterials(paintHex) {
  const paint = patchMaterial(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paintHex), metalness: 0.6, roughness: 0.32, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 1.25,
  }), {
    vertexPars: 'varying vec3 vObj;',
    vertexMain: 'vObj = position;',
    fragPars: 'varying vec3 vObj;',
    colorFrag: `
      // panel gaps (doors, bonnet, boot) as fine dark grooves
      float gapK = 0.0;
      float ax = abs(vObj.x);
      if (ax > 0.55) {
        float zf = abs(vObj.z - (0.58 - (vObj.y + 0.1) * 0.25)); // door front cut
        float zr = abs(vObj.z - (-0.82 + (vObj.y - 0.1) * 0.35)); // door rear cut
        float inDoor = step(-0.3, vObj.y) * step(vObj.y, 0.24);
        gapK = max(smoothstep(0.004, 0.0015, zf), smoothstep(0.004, 0.0015, zr)) * inDoor;
      }
      if (vObj.y > 0.12 && ax < 0.82) {
        float bon = abs(vObj.z - 0.7) * step(vObj.z, 2.25);
        float bonSide = abs(ax - 0.62) * step(0.7, vObj.z);
        gapK = max(gapK, max(smoothstep(0.004, 0.0015, bon) * step(ax, 0.62), smoothstep(0.004, 0.0015, bonSide)));
        float boot = abs(vObj.z + 1.62) * step(ax, 0.6);
        gapK = max(gapK, smoothstep(0.004, 0.0015, boot) * step(vObj.y, 0.32));
      }
      diffuseColor.rgb *= 1.0 - 0.85 * gapK;
      float pGap = gapK;
    `,
    normalFrag: `
      {
        vec3 fc = floor(vObj * 700.0);
        vec3 fl = vec3(dhash12(fc.xy + fc.z), dhash12(fc.yz + 3.1), dhash12(fc.zx + 7.7)) - 0.5;
        normal = normalize(normal + fl * 0.08 * (1.0 - smoothstep(1.0, 5.0, length(vViewPosition))));
      }
    `,
  }, 'paint');
  const em = (c, i = 0) => new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.25, emissive: new THREE.Color(c), emissiveIntensity: i });
  return {
    paint,
    trim: patchMaterial(new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.55, metalness: 0.2 }), {}, 'trim'),
    gloss: patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0x050506, roughness: 0.18, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 }), {}, 'gloss'),
    glass: patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0x05080d, roughness: 0.03, metalness: 0.15, transparent: true, opacity: 0.9, envMapIntensity: 2.2, clearcoat: 1, clearcoatRoughness: 0.0, depthWrite: true }), {}, 'glass'),
    rubber: patchMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, map: tyreTexture(), roughness: 0.9 }), {}, 'rubber'),
    rim: patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0x8e949c, roughness: 0.22, metalness: 0.95, clearcoat: 0.6 }), {}, 'rim'),
    rimLip: patchMaterial(new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.12, metalness: 1.0 }), {}, 'rimLip'),
    rimInner: patchMaterial(new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.5, metalness: 0.8, side: THREE.DoubleSide }), {}, 'rimInner'),
    capMat: new THREE.MeshStandardMaterial({ color: 0x1a4dff, roughness: 0.3, metalness: 0.6 }),
    disc: patchMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, map: discTexture(), roughness: 0.42, metalness: 0.85 }), {}, 'disc'),
    caliper: patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0x1f6bff, roughness: 0.3, metalness: 0.2, clearcoat: 1 }), {}, 'caliper'),
    chrome: patchMaterial(new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.1, metalness: 1.0 }), {}, 'chrome'),
    mirrorGlass: new THREE.MeshStandardMaterial({ color: 0x5d6b7c, roughness: 0.06, metalness: 0.85, envMapIntensity: 1.2 }),
    head: em(new THREE.Color(0.85, 0.92, 1.0), 0.6),
    drl: em(new THREE.Color(0.8, 0.9, 1.0), 2.5),
    lens: patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0x0a0c10, roughness: 0.03, metalness: 0.2, transparent: true, opacity: 0.55, clearcoat: 1, clearcoatRoughness: 0.0, envMapIntensity: 2.0 }), {}, 'lens'),
    housing: patchMaterial(new THREE.MeshStandardMaterial({ color: 0x8d96a3, roughness: 0.22, metalness: 1.0 }), {}, 'housing'),
    tail: em(new THREE.Color(1.0, 0.02, 0.01), 0.6),
    tailLens: patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0x3a0306, roughness: 0.08, metalness: 0.1, clearcoat: 1, transparent: true, opacity: 0.8 }), {}, 'tailLens'),
    indF: em(new THREE.Color(1.0, 0.45, 0.02), 0),
    indR: em(new THREE.Color(1.0, 0.45, 0.02), 0),
    reverse: em(new THREE.Color(1, 1, 1), 0),
    plate: new THREE.MeshStandardMaterial({ color: 0xe8e8e0, roughness: 0.5 }),
    beam: new THREE.ShaderMaterial({
      uniforms: { uI: { value: 0 }, uColor: { value: new THREE.Color(1.0, 0.95, 0.85) } },
      vertexShader: `varying float vT; varying vec3 vN; varying vec3 vV; void main(){ vT = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uI; uniform vec3 uColor; varying float vT; varying vec3 vN; varying vec3 vV;
        void main(){ float edge = pow(abs(dot(vN, vV)), 1.5); float a = uI * (1.0 - vT) * (1.0 - vT) * edge * 0.12; gl_FragColor = vec4(uColor * a, 1.0); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }),
  };
}

// plate texture (bilingual: Iranian-style blue strip on the left)
function plateTexture() {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 112;
  const c = cv.getContext('2d');
  c.fillStyle = '#f4f4ef'; c.fillRect(0, 0, 512, 112);
  c.fillStyle = '#1946c8'; c.fillRect(0, 0, 70, 112);
  c.fillStyle = '#fff'; c.font = '700 22px sans-serif'; c.textAlign = 'center'; c.fillText('I.R.', 35, 96);
  c.fillStyle = '#d0101a'; c.fillRect(14, 14, 42, 9); c.fillStyle = '#fff'; c.fillRect(14, 23, 42, 9); c.fillStyle = '#18a050'; c.fillRect(14, 32, 42, 9);
  c.fillStyle = '#111'; c.font = '800 64px Vazirmatn, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('DRIFT ∞', 290, 60);
  c.strokeStyle = '#111'; c.lineWidth = 4; c.strokeRect(2, 2, 508, 108);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class CarModel {
  constructor(paintHex = '#1f4fd1') {
    this.mats = createCarMaterials(paintHex);
    const m = this.mats;
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    const lower = new THREE.Mesh(loftLower(), [m.paint, m.trim, new THREE.MeshBasicMaterial({ visible: false })]);
    lower.castShadow = true; lower.receiveShadow = true;
    this.body.add(lower);
    const cabin = new THREE.Mesh(loftCabin(), [m.paint, m.glass]);
    cabin.castShadow = true;
    this.body.add(cabin);
    this.shell = [lower, cabin];
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.02, 2.1), m.trim);
    floor.position.set(0, -0.24, -0.4);
    this.body.add(floor);
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, shadow = false, parent = this.body) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = shadow;
      parent.add(mesh); return mesh;
    };
    // ---- headlights: slim flush clusters (projectors, LED DRL, amber indicator)
    // Seated on the real body surface (ray cast onto the loft) and aligned to
    // its normal, so they sit flush instead of perching on the wings.
    this.root.updateMatrixWorld(true);
    const rc = new THREE.Raycaster();
    const surf = (x, z) => {
      rc.set(new THREE.Vector3(x, 2, z), new THREE.Vector3(0, -1, 0));
      const hit = rc.intersectObject(lower, false)[0];
      if (!hit) return { y: yTop(z), n: new THREE.Vector3(0, 1, 0) };
      return { y: hit.point.y, n: hit.face.normal.clone().normalize() };
    };
    this.headL = []; this.indFront = [];
    for (const s of [1, -1]) {
      const z = 1.96;
      const cl = new THREE.Group();
      const sf = surf(s * 0.58, z);
      cl.position.set(s * 0.58, sf.y - 0.012, z);
      cl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sf.n);
      cl.rotateY(s * 0.38);
      this.body.add(cl);
      // slim, swept-back smoked cluster (dark housing reads sleeker than chrome pods)
      const hous = new THREE.SphereGeometry(1, 28, 10); hous.scale(0.23, 0.026, 0.1);
      add(hous, m.gloss, 0, 0, 0, 0, 0, 0, false, cl);
      const lens = new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2); lens.scale(0.234, 0.028, 0.104);
      add(lens, m.lens, 0, 0.002, 0, 0, 0, 0, false, cl);
      for (const px of [-0.075, 0.03]) {
        const pr = new THREE.CylinderGeometry(0.022, 0.024, 0.02, 20);
        this.headL.push(add(pr, m.head, px * s, 0.012, 0.02, 0.5, 0, 0, false, cl));
        add(new THREE.TorusGeometry(0.025, 0.004, 6, 20).rotateX(Math.PI / 2 - 0.5), m.chrome, px * s, 0.016, 0.02, 0, 0, 0, false, cl);
      }
      const drl = new THREE.CapsuleGeometry(0.0045, 0.3, 4, 8); drl.rotateZ(Math.PI / 2);
      add(drl, m.drl, 0.0, 0.01, 0.085, 0, 0, 0, false, cl);
      const ind = new THREE.BoxGeometry(0.07, 0.008, 0.03);
      this.indFront.push(add(ind, m.indF, s * 0.145, 0.01, 0.04, 0, 0, 0, false, cl));
    }
    // front: grille, intakes, splitter, badge
    const intake = new THREE.CapsuleGeometry(0.05, 0.7, 4, 12); intake.rotateZ(Math.PI / 2); intake.scale(1, 0.55, 0.4);
    add(intake, m.gloss, 0, -0.215, 2.2, 0.2);
    for (let k = -3; k <= 3; k++) add(new THREE.BoxGeometry(0.006, 0.045, 0.02), m.chrome, k * 0.1, -0.215, 2.215, 0.2);
    for (const s of [1, -1]) {
      const si = new THREE.CapsuleGeometry(0.045, 0.14, 4, 10); si.rotateZ(Math.PI / 2 - s * 0.35); si.scale(1, 1, 0.5);
      add(si, m.trim, s * 0.66, -0.2, 2.0, 0, s * 0.6, 0);
    }
    add(new THREE.BoxGeometry(1.14, 0.014, 0.1), m.trim, 0, -0.315, 2.12);
    const badge = new THREE.CylinderGeometry(0.035, 0.035, 0.01, 24); badge.rotateX(Math.PI / 2);
    add(badge, m.capMat, 0, -0.02, 2.215, 0.6);
    // ---- rear: LED bar, clusters with indicators + reverse, diffuser, quad exhausts, lip spoiler
    this.tails = []; this.revL = []; this.indRear = [];
    const bar = new THREE.CapsuleGeometry(0.01, 1.22, 4, 8); bar.rotateZ(Math.PI / 2);
    this.tails.push(add(bar, m.tail, 0, 0.145, -2.215));
    add(new THREE.BoxGeometry(1.34, 0.05, 0.02), m.tailLens, 0, 0.145, -2.222);
    for (const s of [1, -1]) {
      const cl = new THREE.Group(); cl.position.set(s * 0.6, 0.13, -2.17); cl.rotation.set(-0.2, s * -0.45, 0); this.body.add(cl);
      const hous = new THREE.SphereGeometry(1, 24, 10); hous.scale(0.17, 0.045, 0.07);
      add(hous, m.housing, 0, 0, 0, 0, 0, 0, false, cl);
      const t1 = new THREE.CapsuleGeometry(0.012, 0.24, 4, 8); t1.rotateZ(Math.PI / 2);
      this.tails.push(add(t1, m.tail, 0, 0.012, -0.05, 0, 0, 0, false, cl));
      this.indRear.push(add(new THREE.BoxGeometry(0.09, 0.014, 0.02), m.indR, s * 0.06, -0.018, -0.05, 0, 0, 0, false, cl));
      const lensG = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2); lensG.rotateX(-Math.PI / 2); lensG.scale(0.172, 0.047, 0.06);
      add(lensG, m.tailLens, 0, 0, -0.005, 0, 0, 0, false, cl);
      this.revL.push(add(new THREE.BoxGeometry(0.08, 0.03, 0.02), m.reverse, s * 0.32, -0.17, -2.2));
      for (const ex of [0.38, 0.48]) {
        const pipe = new THREE.CylinderGeometry(0.038, 0.04, 0.12, 18, 1, true); pipe.rotateX(Math.PI / 2);
        add(pipe, m.chrome, s * ex, -0.285, -2.17);
        const inner = new THREE.CircleGeometry(0.034, 16); inner.rotateY(Math.PI);
        add(inner, m.trim, s * ex, -0.285, -2.15);
      }
    }
    // third brake light
    this.tails.push(add(new THREE.BoxGeometry(0.3, 0.012, 0.02), m.tail, 0, 0.74, -0.86, 0.9));
    for (let k = -3; k <= 3; k++) add(new THREE.BoxGeometry(0.01, 0.05, 0.22), m.trim, k * 0.15, -0.265, -2.1, -0.3);
    const lipS = new THREE.CapsuleGeometry(0.018, 1.25, 4, 8); lipS.rotateZ(Math.PI / 2); lipS.scale(1, 0.6, 2.4);
    add(lipS, m.paint, 0, 0.255, -2.06, -0.25, 0, 0, true);
    // ---- mirrors with indicator repeaters, door handles, skirts, plates
    for (const s of [1, -1]) {
      const stalk = new THREE.BoxGeometry(0.1, 0.02, 0.05);
      add(stalk, m.trim, s * 0.85, 0.3, 0.46);
      const mg = new THREE.SphereGeometry(1, 20, 12); mg.scale(0.085, 0.05, 0.07);
      add(mg, m.paint, s * 0.95, 0.33, 0.44, 0, 0, 0, true);
      // oval glass on the back face of the housing (a flat rectangle poked through the shell)
      const glassG = new THREE.CircleGeometry(1, 24); glassG.scale(0.074, 0.04, 1);
      add(glassG, m.mirrorGlass, s * 0.95, 0.33, 0.368, 0, Math.PI, 0);
      this.indFront.push(add(new THREE.BoxGeometry(0.06, 0.008, 0.01), m.indF, s * 0.96, 0.3, 0.485, 0, s * 0.3, 0));
      add(new THREE.CapsuleGeometry(0.008, 0.1, 4, 6).rotateZ(Math.PI / 2), m.chrome, s * hwLower(-0.25) * 0.985, 0.16, -0.25, 0, 0, 0);
      add(new THREE.BoxGeometry(0.035, 0.05, 1.75), m.gloss, s * 0.885, -0.34, -0.03);
    }
    const plateMat = new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.45 });
    add(new THREE.PlaneGeometry(0.52, 0.114), plateMat, 0, -0.05, -2.23, 0, Math.PI, 0);
    add(new THREE.PlaneGeometry(0.52, 0.114), plateMat, 0, -0.17, 2.205, -0.12, 0, 0);
    // ---- wheels
    this.wheels = [];
    const pos = [[WHEEL_X, WHEEL_Z[0]], [-WHEEL_X, WHEEL_Z[0]], [WHEEL_X, WHEEL_Z[1]], [-WHEEL_X, WHEEL_Z[1]]];
    pos.forEach(([x, z], i) => {
      const w = makeWheel(m, i >= 2);
      if (x < 0) w.rotation.y = Math.PI;
      w.position.set(x, WHEEL_Y, z);
      w.userData.baseX = x;
      this.root.add(w);
      this.wheels.push(w);
    });
    // ---- soft contact shadow (always on: grounds the car even without shadow maps)
    {
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128;
      const c = cv.getContext('2d');
      c.fillStyle = '#000'; c.fillRect(0, 0, 64, 128);
      c.setTransform(1, 0, 0, 2, 0, 0); // ellipse: fades to 0 at every edge of the quad
      const g = c.createRadialGradient(32, 32, 2, 32, 32, 32);
      g.addColorStop(0, '#fff'); g.addColorStop(0.5, '#c8c8c8'); g.addColorStop(1, '#000');
      c.fillStyle = g; c.fillRect(0, 0, 64, 64); // luminance = alpha
      const tex = new THREE.CanvasTexture(cv);
      const mat = new THREE.MeshBasicMaterial({ alphaMap: tex, color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false });
      this.blob = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 5.2), mat);
      this.blob.rotation.x = -Math.PI / 2;
      this.blob.renderOrder = 1;
      this.root.add(this.blob);
    }
    // ---- visible light beams (fog / rain / night), spot lights created on demand
    this.beamMeshes = [];
    for (const s of [1, -1]) {
      const cone = new THREE.ConeGeometry(4.5, 26, 24, 1, true);
      cone.translate(0, -13, 0); cone.rotateX(-Math.PI / 2 - 0.04);
      const bm = new THREE.Mesh(cone, m.beam);
      bm.position.set(s * 0.58, 0.08, 2.1);
      bm.renderOrder = 6; bm.visible = false; bm.frustumCulled = false;
      this.body.add(bm); this.beamMeshes.push(bm);
    }
    this.beams = null;
    this.blink = 0;
  }

  setPaint(hex) { this.mats.paint.color.set(hex); }

  // mode 0 off, 1 low, 2 high
  enableBeams(scene, mode, shadow) {
    const on = mode > 0;
    if (on && !this.beams) {
      this.beams = [];
      for (const s of [1, -1]) {
        const l = new THREE.SpotLight(0xfff2dd, 320, 110, 0.45, 0.55, 1.3);
        l.position.set(s * 0.58, 0.08, 2.1);
        l.target.position.set(s * 0.3, -0.9, 14);
        this.body.add(l); this.body.add(l.target);
        this.beams.push(l);
      }
    }
    if (this.beams) {
      for (const b of this.beams) {
        b.visible = on;
        if (mode === 2) { b.intensity = 700; b.distance = 220; b.angle = 0.36; b.target.position.y = -0.25; b.target.position.z = 30; }
        else { b.intensity = 320; b.distance = 110; b.angle = 0.45; b.target.position.y = -0.9; b.target.position.z = 14; }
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
      const st = i < 2 ? -ws.steer : 0;
      w.rotation.y = (left ? 0 : Math.PI) + st;
      w.userData.spin.rotation.x = left ? ws.angle : -ws.angle;
    }
    if (this.blob) { this.blob.position.y = wy / 4 - 0.335 + 0.025; this.blob.material.opacity = state.blobOpacity ?? 0.5; }
    const M = this.mats;
    M.tail.emissiveIntensity = brake > 0.05 ? 9 : lights ? 2.4 : 0.9;
    M.head.emissiveIntensity = lights === 2 ? 14 : lights ? 8 : 0.8;
    M.drl.emissiveIntensity = 3.5;
    M.reverse.emissiveIntensity = reverse ? 5 : 0;
    M.indF.emissiveIntensity = state.indL || state.indR ? 0 : 0; // set per mesh below
    for (const [list, mat0] of [[this.indFront, M.indF], [this.indRear, M.indR]]) {
      list.forEach((mesh, k) => {
        const leftSide = mesh.position.x > 0 || (mesh.parent !== this.body && mesh.parent.position.x > 0);
        const on = leftSide ? state.indL : state.indR;
        if (!mesh.userData.ownMat) { mesh.material = mat0.clone(); mesh.userData.ownMat = true; }
        mesh.material.emissiveIntensity = on ? 7 : 0;
      });
    }
    // beam cones: visible mostly at night / in haze
    const bi = lights ? (lights === 2 ? 1.3 : 0.9) * clamp((night || 0) * 0.8 + (state.haze || 0) * 1.2, 0, 1.4) : 0;
    for (const b of this.beamMeshes) { b.visible = bi > 0.02; b.scale.set(1, 1, lights === 2 ? 1.6 : 1); }
    M.beam.uniforms.uI.value = bi;
  }

  setInteriorMode(inside) {
    this.shell[1].material[1].visible = !inside;
    for (const b of this.beamMeshes) b.material.uniforms.uI.value *= inside ? 0.6 : 1;
  }
}
