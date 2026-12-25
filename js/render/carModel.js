// Procedural sports-coupe model: lofted body + greenhouse, wheel arches,
// lights, aero parts and detailed wheels. Body frame: +Z forward, +X left.
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial } from './shaders.js';
import { clamp, lerp, smoothstep } from '../util.js';

const WHEEL_Z = [1.27, -1.33];
const WHEEL_X = 0.78;
const ARCH_R = 0.37;

function hwLower(z) {
  // plan-view half width with flared fenders
  let w = 0.86;
  w += 0.065 * Math.exp(-Math.pow((z - WHEEL_Z[0]) / 0.42, 2));
  w += 0.085 * Math.exp(-Math.pow((z - WHEEL_Z[1]) / 0.45, 2));
  if (z > 1.75) w *= 1 - 0.28 * Math.pow((z - 1.75) / 0.5, 2);
  if (z < -1.85) w *= 1 - 0.18 * Math.pow((-1.85 - z) / 0.4, 2);
  return w;
}
function yTop(z) {
  if (z > 1.9) return lerp(0.13, 0.03, smoothstep(1.9, 2.24, z));
  if (z > 0.6) return lerp(0.235, 0.13, smoothstep(0.6, 1.9, z));
  if (z > -1.35) return 0.24;
  return lerp(0.25, 0.2, smoothstep(-1.35, -2.25, z)) + 0.02 * Math.exp(-Math.pow((z + 2.0) / 0.12, 2));
}
function yBot(z) {
  let y = -0.36;
  if (z > 1.85) y = lerp(-0.36, -0.31, smoothstep(1.85, 2.22, z));
  if (z < -1.8) y = lerp(-0.36, -0.27, smoothstep(-1.8, -2.24, z));
  return y;
}
// lower body cross-section (normalised, half)
const SEC = [[0, 0], [0.45, 0], [0.6, 0], [0.75, 0.0], [0.88, 0.02], [0.96, 0.09], [0.995, 0.22], [1.0, 0.38], [0.995, 0.55], [0.975, 0.72], [0.935, 0.86], [0.86, 0.95], [0.7, 0.995], [0.45, 1.0], [0.2, 1.0], [0, 1.0]];

function loftLower() {
  const Z0 = -2.25, Z1 = 2.24, NZ = 110;
  const ring = [];
  for (let k = 0; k < SEC.length; k++) ring.push([SEC[k][0], SEC[k][1]]);
  for (let k = SEC.length - 2; k >= 1; k--) ring.push([-SEC[k][0], SEC[k][1]]);
  const R = ring.length;
  const pos = [], trim = [];
  for (let s = 0; s <= NZ; s++) {
    const t = s / NZ;
    let z = lerp(Z0, Z1, t);
    let hw = hwLower(z), yb = yBot(z), yt = yTop(z);
    // round the ends
    const endF = z > 2.1 ? Math.sqrt(Math.max(0.0, 1 - Math.pow((z - 2.1) / 0.16, 2))) : z < -2.12 ? Math.sqrt(Math.max(0.0, 1 - Math.pow((-2.12 - z) / 0.15, 2))) : 1;
    const shrink = lerp(0.82, 1, endF);
    for (let k = 0; k < R; k++) {
      const [xf, yf] = ring[k];
      let x = xf * hw * shrink;
      const yc = (yb + yt) / 2, hh = (yt - yb) / 2;
      let y = yc + (yf * 2 - 1) * hh * lerp(0.85, 1, endF);
      // wheel arches: lift outer vertices onto the arch circle
      if (Math.abs(xf) > 0.58) {
        for (const wz of WHEEL_Z) {
          const dz = z - wz, dy = y + 0.165;
          if (dz * dz + dy * dy < ARCH_R * ARCH_R || (Math.abs(dz) < ARCH_R && dy < 0)) {
            y = -0.165 + Math.sqrt(Math.max(0, ARCH_R * ARCH_R - dz * dz));
          }
        }
      }
      pos.push(x, y, z);
      z = lerp(Z0, Z1, t);
    }
  }
  const idx = [];
  for (let s = 0; s < NZ; s++) for (let k = 0; k < R; k++) {
    const a = s * R + k, b = s * R + ((k + 1) % R), c = a + R, d = b + R;
    idx.push(a, b, c, b, d, c);
  }
  // end caps
  const capC0 = pos.length / 3; pos.push(0, (yBot(Z0) + yTop(Z0)) / 2, Z0 - 0.002);
  const capC1 = pos.length / 3; pos.push(0, (yBot(Z1) + yTop(Z1)) / 2, Z1 + 0.002);
  for (let k = 0; k < R; k++) {
    idx.push(capC0, (k + 1) % R, k);
    idx.push(capC1, NZ * R + k, NZ * R + ((k + 1) % R));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // material groups: paint vs lower trim (by face centre height)
  return splitGroups(g, (cx, cy, cz, nx, ny, nz) => {
    if (ny > 0.55 && Math.abs(cx) < 0.7 && cz < 0.58 && cz > -1.3) return 2; // under the greenhouse (open cabin)
    if (cy < -0.29) return 1;
    // wheel-arch liners are dark
    if (Math.abs(cx) > 0.45) for (const wz of WHEEL_Z) if (Math.hypot(cz - wz, cy + 0.165) < ARCH_R + 0.012 && ny < 0.2) return 1;
    if (cz < -2.15 && cy < -0.2) return 1;
    return 0;
  }, 3);
}

function splitGroups(g, fn, count) {
  const idx = g.index.array, p = g.attributes.position.array, n = g.attributes.normal.array;
  const buckets = Array.from({ length: count }, () => []);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    const cx = (p[a * 3] + p[b * 3] + p[c * 3]) / 3, cy = (p[a * 3 + 1] + p[b * 3 + 1] + p[c * 3 + 1]) / 3, cz = (p[a * 3 + 2] + p[b * 3 + 2] + p[c * 3 + 2]) / 3;
    const nx = (n[a * 3] + n[b * 3] + n[c * 3]) / 3, ny = (n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1]) / 3, nz = (n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2]) / 3;
    buckets[fn(cx, cy, cz, nx, ny, nz)].push(a, b, c);
  }
  const all = [];
  g.clearGroups();
  let start = 0;
  buckets.forEach((bk, i) => { all.push(...bk); g.addGroup(start, bk.length, i); start += bk.length; });
  g.setIndex(all);
  return g;
}

// Greenhouse / cabin
function loftCabin() {
  const zf = 0.66, zr = -1.62, NZ = 150;
  // section: half profile from base (yf=0) to roof centre (yf=1)
  const sec = [[1, 0], [0.995, 0.08], [0.99, 0.15], [0.98, 0.25], [0.97, 0.35], [0.955, 0.45], [0.94, 0.55], [0.92, 0.64], [0.9, 0.72], [0.87, 0.8], [0.84, 0.86], [0.79, 0.91], [0.72, 0.95], [0.62, 0.98], [0.5, 0.995], [0.25, 1], [0, 1]];
  const ring = [];
  for (const p of sec) ring.push(p);
  for (let k = sec.length - 2; k >= 0; k--) ring.push([-sec[k][0], sec[k][1]]);
  const R = ring.length;
  const roofY = (z) => {
    if (z > 0.02) return lerp(0.77, 0.235, smoothstep(0.02, zf, z) ** 0.9);
    if (z > -0.55) return 0.775 + 0.005 * Math.sin(((z + 0.55) / 0.57) * Math.PI);
    return lerp(0.775, 0.26, Math.pow(smoothstep(-0.55, zr, z), 1.1));
  };
  const pos = [];
  for (let s = 0; s <= NZ; s++) {
    const z = lerp(zr, zf, s / NZ);
    const base = yTop(z) - 0.02;
    const top = Math.max(roofY(z), base + 0.01);
    const endT = Math.min(smoothstep(zr, zr + 0.5, z), 1 - smoothstep(zf - 0.35, zf, z));
    const wBase = lerp(0.74, 0.8, endT), wRoof = lerp(0.6, 0.64, endT);
    for (let k = 0; k < R; k++) {
      const [xf, yf] = ring[k];
      const y = lerp(base, top, yf);
      const w = lerp(wBase, wRoof, yf);
      pos.push(xf * w, y, z);
    }
  }
  const idx = [];
  for (let s = 0; s < NZ; s++) for (let k = 0; k < R - 1; k++) {
    const a = s * R + k, b = a + 1, c = a + R, d = b + R;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // groups: 0 paint (roof / pillars), 1 glass
  return splitGroups(g, (cx, cy, cz, nx, ny, nz) => {
    const roofYc = roofY(cz);
    if (Math.abs(nx) > 0.55) {
      // side windows
      const belt = yTop(cz) + 0.05;
      return cy > belt && cy < roofYc - 0.06 && cz < 0.3 && cz > -1.15 ? 1 : 0;
    }
    if (nz > 0.35) return Math.abs(cx) < 0.56 && cy < 0.74 ? 1 : 0; // windshield
    if (nz < -0.3) return Math.abs(cx) < 0.5 && cy < 0.7 && cy > 0.3 ? 1 : 0; // rear window
    return 0;
  }, 2);
}

function makeWheel(mats, rear) {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  g.add(spin);
  const w = rear ? 0.27 : 0.25, R = 0.335, rimR = 0.235;
  // tyre (lathe around X axis): profile in (radius, x)
  const prof = [];
  const N = 14;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI;
    const x = -Math.cos(a) * w / 2;
    const r = rimR + 0.015 + (R - rimR - 0.015) * Math.pow(Math.sin(a), 0.35);
    prof.push(new THREE.Vector2(r, x));
  }
  const tyre = new THREE.LatheGeometry(prof, 40);
  tyre.rotateZ(Math.PI / 2);
  const tm = new THREE.Mesh(tyre, mats.rubber);
  tm.castShadow = true;
  spin.add(tm);
  // rim barrel
  const barrel = new THREE.CylinderGeometry(rimR, rimR, w * 0.9, 32, 1, true);
  barrel.rotateZ(Math.PI / 2);
  spin.add(new THREE.Mesh(barrel, mats.rimInner));
  // face: dish + spokes
  const face = new THREE.Group();
  const dish = new THREE.RingGeometry(rimR * 0.82, rimR * 1.02, 40, 1);
  dish.rotateY(Math.PI / 2);
  face.add(new THREE.Mesh(dish, mats.rim));
  const hub = new THREE.CylinderGeometry(0.065, 0.075, 0.05, 16);
  hub.rotateZ(Math.PI / 2);
  face.add(new THREE.Mesh(hub, mats.rim));
  for (let k = 0; k < 10; k++) {
    const sp = new THREE.BoxGeometry(0.02, 0.165, 0.032);
    sp.translate(0, 0.115, 0);
    sp.rotateX((k / 10) * Math.PI * 2 + (k & 1 ? 0.13 : -0.13) * 0);
    const m = new THREE.Mesh(sp, mats.rim);
    m.rotation.x = ((Math.floor(k / 2) * 2) / 10) * Math.PI * 2 + (k & 1 ? 0.16 : -0.16);
    face.add(m);
  }
  face.position.x = w * 0.36;
  spin.add(face);
  // brake disc (spins) + caliper (doesn't)
  const disc = new THREE.CylinderGeometry(0.17, 0.17, 0.028, 28);
  disc.rotateZ(Math.PI / 2);
  const dm = new THREE.Mesh(disc, mats.disc);
  dm.position.x = 0.02;
  spin.add(dm);
  const cal = new THREE.BoxGeometry(0.06, 0.12, 0.09);
  const cm = new THREE.Mesh(cal, mats.caliper);
  cm.position.set(0.05, 0.12, rear ? 0.09 : -0.09);
  g.add(cm);
  g.userData.spin = spin;
  g.userData.face = face;
  return g;
}

export function createCarMaterials(paintHex) {
  const paint = patchMaterial(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paintHex), metalness: 0.55, roughness: 0.34, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.2,
  }), {
    vertexPars: 'varying vec3 vObj;',
    vertexMain: 'vObj = position;',
    fragPars: 'varying vec3 vObj;',
    normalFrag: `
      {
        vec3 fc = floor(vObj * 700.0);
        vec3 fl = vec3(dhash12(fc.xy + fc.z), dhash12(fc.yz + 3.1), dhash12(fc.zx + 7.7)) - 0.5;
        normal = normalize(normal + fl * 0.1 * (1.0 - smoothstep(1.0, 5.0, length(vViewPosition))));
      }
    `,
  }, 'paint');
  return {
    paint,
    trim: patchMaterial(new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.55, metalness: 0.2 }), {}, 'trim'),
    glass: patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0x05070a, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.9, envMapIntensity: 1.8, clearcoat: 1, clearcoatRoughness: 0.02 }), {}, 'glass'),
    rubber: patchMaterial(new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.88 }), {}, 'rubber'),
    rim: patchMaterial(new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.28, metalness: 0.92 }), {}, 'rim'),
    rimInner: patchMaterial(new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.5, metalness: 0.8, side: THREE.DoubleSide }), {}, 'rimInner'),
    disc: patchMaterial(new THREE.MeshStandardMaterial({ color: 0x6b6b6b, roughness: 0.45, metalness: 0.85 }), {}, 'disc'),
    caliper: patchMaterial(new THREE.MeshStandardMaterial({ color: 0xd4a017, roughness: 0.4, metalness: 0.3 }), {}, 'caliper'),
    chrome: patchMaterial(new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.12, metalness: 1.0 }), {}, 'chrome'),
    head: new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.1, metalness: 0.4, emissive: new THREE.Color(0.85, 0.92, 1.0), emissiveIntensity: 0.6 }),
    lens: patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0x07090c, roughness: 0.05, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 }), {}, 'lens'),
    tail: new THREE.MeshStandardMaterial({ color: 0x220000, roughness: 0.2, emissive: new THREE.Color(1.0, 0.02, 0.01), emissiveIntensity: 0.6 }),
    reverse: new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.2, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0 }),
    plate: new THREE.MeshStandardMaterial({ color: 0xe8e8e0, roughness: 0.5 }),
  };
}

export class CarModel {
  constructor(paintHex = '#c1121f') {
    this.mats = createCarMaterials(paintHex);
    const m = this.mats;
    this.root = new THREE.Group();
    this.body = new THREE.Group(); // tilts with the chassis
    this.root.add(this.body);
    const lower = new THREE.Mesh(loftLower(), [m.paint, m.trim, new THREE.MeshBasicMaterial({ visible: false })]);
    lower.castShadow = true; lower.receiveShadow = true;
    this.body.add(lower);
    const cabin = new THREE.Mesh(loftCabin(), [m.paint, m.glass]);
    cabin.castShadow = true;
    this.body.add(cabin);
    this.shell = [lower, cabin];
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.02, 1.9), m.trim);
    floor.position.set(0, -0.22, -0.35);
    this.body.add(floor);
    // details
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, shadow = false) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = shadow;
      this.body.add(mesh); return mesh;
    };
    // headlights: smoked lens + LED strip (lights up at night)
    this.headL = [];
    for (const s of [1, -1]) {
      const lens = new THREE.CapsuleGeometry(0.05, 0.26, 4, 12); lens.rotateZ(Math.PI / 2); lens.scale(1, 0.8, 0.55);
      add(lens, m.lens, s * 0.56, 0.075, 2.115, 0.1, s * 0.5, s * -0.1);
      const strip = new THREE.BoxGeometry(0.26, 0.014, 0.02);
      this.headL.push(add(strip, m.head, s * 0.56, 0.05, 2.14, 0.1, s * 0.5, s * -0.1));
      const proj = new THREE.CylinderGeometry(0.025, 0.025, 0.02, 14); proj.rotateX(Math.PI / 2);
      this.headL.push(add(proj, m.head, s * 0.5, 0.085, 2.148, 0, s * 0.5, 0));
      this.headL.push(add(proj, m.head, s * 0.63, 0.08, 2.1, 0, s * 0.5, 0));
    }
    // tail light bar + clusters
    const tb = new THREE.BoxGeometry(1.3, 0.04, 0.03);
    add(new THREE.BoxGeometry(1.36, 0.07, 0.03), m.lens, 0, 0.14, -2.258);
    this.tailBar = add(tb, m.tail, 0, 0.14, -2.27);
    this.tails = [this.tailBar];
    this.revL = [];
    for (const s of [1, -1]) {
      const tg = new THREE.BoxGeometry(0.34, 0.085, 0.05);
      add(tg, m.lens, s * 0.56, 0.12, -2.24, 0, s * -0.3, 0);
      this.tails.push(add(new THREE.BoxGeometry(0.3, 0.03, 0.05), m.tail, s * 0.56, 0.12, -2.248, 0, s * -0.3, 0));
      this.revL.push(add(new THREE.BoxGeometry(0.09, 0.035, 0.03), m.reverse, s * 0.3, -0.14, -2.262));
    }
    // grille
    const grille = new THREE.CapsuleGeometry(0.06, 0.5, 4, 10); grille.rotateZ(Math.PI / 2); grille.scale(1, 0.9, 0.5);
    add(grille, m.trim, 0, -0.12, 2.238);
    const intake = new THREE.CapsuleGeometry(0.045, 1.0, 4, 10); intake.rotateZ(Math.PI / 2); intake.scale(1, 0.8, 0.5);
    add(intake, m.trim, 0, -0.255, 2.205);
    // splitter + diffuser
    add(new THREE.BoxGeometry(1.2, 0.02, 0.12), m.trim, 0, -0.325, 2.12);
    add(new THREE.BoxGeometry(1.3, 0.05, 0.25), m.trim, 0, -0.29, -2.12, -0.25, 0, 0);
    // exhausts
    for (const s of [1, -1]) {
      const ex = new THREE.CylinderGeometry(0.045, 0.045, 0.14, 14, 1, true); ex.rotateX(Math.PI / 2);
      add(ex, m.chrome, s * 0.42, -0.27, -2.2);
    }
    // rear wing
    const wing = new THREE.BoxGeometry(1.5, 0.025, 0.26);
    add(wing, m.paint, 0, 0.44, -2.02, 0.08, 0, 0, true);
    for (const s of [1, -1]) {
      add(new THREE.BoxGeometry(0.02, 0.2, 0.18), m.trim, s * 0.74, 0.44, -2.02);
      add(new THREE.BoxGeometry(0.03, 0.2, 0.06), m.trim, s * 0.45, 0.33, -2.0);
    }
    // mirrors
    for (const s of [1, -1]) {
      const mg = new THREE.CapsuleGeometry(0.04, 0.09, 4, 8); mg.rotateZ(Math.PI / 2); mg.scale(1, 1, 1.2);
      add(mg, m.paint, s * 0.94, 0.33, 0.47, 0, 0, 0, true);
      const glassM = add(new THREE.PlaneGeometry(0.11, 0.055), m.chrome, s * 0.94, 0.33, 0.42, 0, Math.PI, 0);
      add(new THREE.BoxGeometry(0.08, 0.018, 0.035), m.trim, s * 0.87, 0.3, 0.47);
    }
    // plates
    add(new THREE.BoxGeometry(0.46, 0.1, 0.01), m.plate, 0, 0.0, -2.262);
    add(new THREE.BoxGeometry(0.46, 0.1, 0.01), m.plate, 0, -0.24, 2.205);
    // side skirts
    for (const s of [1, -1]) add(new THREE.BoxGeometry(0.04, 0.06, 1.7), m.trim, s * 0.875, -0.33, -0.03);

    // wheels
    this.wheels = [];
    const pos = [[WHEEL_X, WHEEL_Z[0]], [-WHEEL_X, WHEEL_Z[0]], [WHEEL_X, WHEEL_Z[1]], [-WHEEL_X, WHEEL_Z[1]]];
    pos.forEach(([x, z], i) => {
      const w = makeWheel(m, i >= 2);
      if (x < 0) w.rotation.y = Math.PI; // face outward
      w.position.set(x, -0.165, z);
      w.userData.baseX = x;
      this.root.add(w);
      this.wheels.push(w);
    });
    // headlight beams (spot lights), created on demand
    this.beams = null;
  }

  setPaint(hex) { this.mats.paint.color.set(hex); }

  enableBeams(scene, on, shadow) {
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
    if (this.beams) for (const b of this.beams) b.visible = on;
  }

  // Update transforms from the physics state (interpolated values provided)
  update(state, dt) {
    const { pos, quat, wheels, steer, brake, reverse, lights, night } = state;
    this.root.position.set(pos[0], pos[1], pos[2]);
    this.root.quaternion.set(quat[1], quat[2], quat[3], quat[0]);
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i], ws = wheels[i];
      w.position.y = ws.y;
      const left = i % 2 === 0;
      // steer: + right = rotate about +Y negative
      const st = i < 2 ? -ws.steer : 0;
      w.rotation.y = (left ? 0 : Math.PI) + st;
      // spin about local X (left wheels have the X axis pointing out)
      const ang = left ? ws.angle : -ws.angle;
      w.userData.spin.rotation.x = ang;
    }
    const bi = brake > 0.05 ? 7 : lights ? 2.2 : 1.2;
    this.mats.tail.emissiveIntensity = bi;
    this.mats.head.emissiveIntensity = lights ? 7 : 1.4;
    this.mats.reverse.emissiveIntensity = reverse ? 4 : 0;
  }

  setInteriorMode(inside) {
    // from the cockpit the glass group is hidden (back faces culled anyway)
    this.shell[1].material[1].visible = !inside;
  }
}
