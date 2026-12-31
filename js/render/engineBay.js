// v6 garage: the engine bay. Built only in the garage when the Engine / Turbo
// category is opened: the bonnet (or the supercar's rear engine cover) is cut
// out of the paint shader with a body-space box, the same shell drawn again
// keeps only that box as the opened panel on a hinge, and a procedural engine
// (block, cam covers, plenum + runners, intake, turbo + intercooler pipes,
// radiator, reservoirs, battery, strut brace, hoses) sits in a dark tub.
// Everything follows the chosen parts (engine, intake, turbo).
import * as THREE from '../../vendor/three.module.min.js';
import { rbox, cylX, cylZ, bake, adder, cloneMat } from './vehicleCore.js';

// bay boxes per vehicle (body space): z0..z1 along the car, hw half width,
// yCut: lowest painted height removed, depth: tub depth, hinge: 'rear' (bonnet
// hinged at the windscreen) or 'front' (mid-engine cover hinged at the cabin)
export const BAY = {
  supercar: { z0: -1.9, z1: -1.27, hw: 0.5, yCut: 0.06, depth: 0.34, hinge: 'front', open: 1.0, shell: 'cabin' },
  rally: { z0: 0.95, z1: 1.86, hw: 0.57, yCut: 0.16, depth: 0.46, hinge: 'rear', open: 1.05, shell: 'lower' },
  muscle: { z0: 0.67, z1: 2.12, hw: 0.61, yCut: 0.1, depth: 0.44, hinge: 'rear', open: 0.95, shell: 'lower' },
  suv: { z0: 0.99, z1: 2.12, hw: 0.69, yCut: 0.22, depth: 0.5, hinge: 'rear', open: 1.0, shell: 'lower' },
  sedan: { z0: 0.84, z1: 2.2, hw: 0.6, yCut: 0.12, depth: 0.45, hinge: 'rear', open: 1.0, shell: 'lower' },
  hatch: { z0: 1.02, z1: 1.95, hw: 0.58, yCut: 0.16, depth: 0.44, hinge: 'rear', open: 1.0, shell: 'lower' },
  pickup: { z0: 1.26, z1: 2.42, hw: 0.74, yCut: 0.3, depth: 0.55, hinge: 'rear', open: 1.0, shell: 'lower' },
  gt: { z0: 0.5, z1: 2.15, hw: 0.6, yCut: 0.02, depth: 0.4, hinge: 'rear', open: 1.0, shell: 'lower' },
  coupe: { z0: 0.74, z1: 1.9, hw: 0.56, yCut: 0.06, depth: 0.4, hinge: 'rear', open: 1.0, shell: 'lower' },
  truck: null,
};

let MATS = null;
function mats() {
  if (MATS) return MATS;
  const std = (o) => new THREE.MeshStandardMaterial(o);
  MATS = {
    tub: std({ color: 0x0c0d0f, roughness: 0.9, metalness: 0.1, side: THREE.DoubleSide }),
    alu: std({ color: 0x9aa0a8, roughness: 0.38, metalness: 0.9 }),
    castAlu: std({ color: 0x6d7178, roughness: 0.6, metalness: 0.7 }),
    black: std({ color: 0x121315, roughness: 0.65, metalness: 0.15 }),
    rubber: std({ color: 0x0b0b0c, roughness: 0.85 }),
    chrome: std({ color: 0xe2e4e8, roughness: 0.12, metalness: 1 }),
    red: std({ color: 0xb3121f, roughness: 0.55, metalness: 0.3 }),
    blue: std({ color: 0x1f4fd6, roughness: 0.45, metalness: 0.4 }),
    carbon: std({ color: 0x18191c, roughness: 0.3, metalness: 0.5 }),
    titanium: std({ color: 0x8a7a9e, roughness: 0.28, metalness: 0.95 }),
    turbo: std({ color: 0x8c8478, roughness: 0.55, metalness: 0.8 }),
    hot: std({ color: 0x4a3a2c, roughness: 0.7, metalness: 0.7 }),
    yellow: std({ color: 0xf2c200, roughness: 0.4 }),
    white: std({ color: 0xd9dcd5, roughness: 0.35, transparent: true, opacity: 0.85 }),
    filter: std({ color: 0xc81c1c, roughness: 0.9 }),
    core: std({ color: 0x2a2c2f, roughness: 0.75, metalness: 0.6 }),
  };
  return MATS;
}

// a hose / pipe through points (body-local)
function pipe(pts, r, seg = 24) {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(c, seg, r, 10, false);
}

// cam cover with fins (length along z)
function camCover(len, w, h, mat, add, x, y, z, rz) {
  add(rbox(w, h, len, 0.02), mat, x, y, z, 0, 0, rz);
  for (let k = -3; k <= 3; k++) add(new THREE.BoxGeometry(w * 0.7, 0.008, 0.012), mat, x, y + h / 2, z + k * len * 0.11, 0, 0, rz);
}

// engine layout: kind, cylinders, cover colour
function engineKind(id, eng) {
  const T = {
    supercar: { stock: ['v', 10, 'red'], v8: ['v', 8, 'red'], v12: ['v', 12, 'carbon'], flat6: ['flat', 6, 'alu'] },
    rally: { stock: ['i', 4, 'black'], i5: ['i', 5, 'red'], v6: ['v', 6, 'black'] },
    muscle: { stock: ['v', 8, 'blue'], bigv8: ['v', 8, 'chrome'], i6: ['i', 6, 'black'] },
    suv: { stock: ['v', 6, 'black'], v8: ['v', 8, 'black'], diesel: ['i', 6, 'alu'] },
    sedan: { stock: ['i', 6, 'black'], v8: ['v', 8, 'carbon'], i4: ['i', 4, 'black'] },
    hatch: { stock: ['i', 4, 'black'], i5: ['i', 5, 'red'], i3: ['i', 3, 'black'] },
    pickup: { stock: ['v', 8, 'black'], v6t: ['v', 6, 'black'], diesel: ['i', 6, 'alu'] },
    gt: { stock: ['v', 12, 'red'], v8: ['v', 8, 'carbon'], v6t: ['v', 6, 'black'] },
    coupe: { stock: ['i', 6, 'red'], i4: ['i', 4, 'black'], v8: ['v', 8, 'alu'], rotary: ['i', 2, 'alu'] },
  };
  return (T[id] && T[id][eng]) || ['i', 4, 'black'];
}

export class EngineBay {
  // model: VehicleModel (body, shell, mats, p, parts, id)
  constructor(model) {
    this.model = model;
    const B = BAY[model.id];
    this.ok = !!(B && model.shell);
    this.t = 0; this.target = 0;
    if (!this.ok) return;
    this.B = B;
    const M = mats();
    const body = model.body;
    // ---- opened panel: the shell again with a paint material that keeps only the box
    const pm = model.mats.paint;
    const hoodMat = cloneMat(pm);
    hoodMat.side = THREE.DoubleSide;
    const u = model.mats.paintU, uh = {};
    for (const [k, v] of Object.entries(u)) uh[k] = k === 'uCutMode' ? { value: -1 } : v;
    // patched materials read their own uniforms object: rebuild the patch with the shared values + mode -1
    hoodMat.onBeforeCompile = (shader, r) => { pm.onBeforeCompile(shader, r); Object.assign(shader.uniforms, uh); };
    this.hoodMat = hoodMat;
    const shellMesh = B.shell === 'cabin' ? model.shell.cabin : model.shell.lower;
    const hid = model.S.hidden;
    const matsArr = B.shell === 'cabin' ? [hoodMat, hid] : [hoodMat, hid, hid];
    this.panel = new THREE.Mesh(shellMesh.geometry, matsArr);
    this.panel.castShadow = true;
    this.pivot = new THREE.Group();
    const hz = B.hinge === 'rear' ? B.z0 : B.z1;
    const hy = this.topY(shellMesh, 0, hz + (B.hinge === 'rear' ? 0.04 : -0.04));
    this.pivot.position.set(0, hy, hz);
    this.panel.position.set(0, -hy, -hz);
    this.pivot.add(this.panel);
    this.root = new THREE.Group();
    this.root.add(this.pivot);
    // ---- tub
    const yTop = B.yCut, yBot = B.yCut - B.depth;
    const L = B.z1 - B.z0, zc = (B.z0 + B.z1) / 2;
    const g = new THREE.Group();
    const add = adder(g);
    {
      const tub = new THREE.BoxGeometry(B.hw * 2 - 0.01, B.depth, L - 0.01);
      // open top: drop the +y faces
      const idx = tub.index.array, keep = [];
      for (let i = 0; i < idx.length; i += 6) { const f = i / 6; if (f !== 2) for (let k = 0; k < 6; k++) keep.push(idx[i + k]); }
      tub.setIndex(keep);
      add(tub, M.tub, 0, (yTop + yBot) / 2 + 0.002, zc);
    }
    this.buildEngine(add, M, B, model, yBot, zc, L);
    this.bakedMeshes = bake(g);
    this.root.add(g);
    this.inner = g;
    body.add(this.root);
    this.root.visible = false;
    this.cutBox = new THREE.Vector4(B.z0, B.z1, B.hw, B.yCut);
  }

  topY(mesh, x, z) {
    const rc = new THREE.Raycaster(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0), 0, 10);
    mesh.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.model.body.matrixWorld).invert();
    // ray in body space -> world
    rc.ray.applyMatrix4(this.model.body.matrixWorld);
    const hit = rc.intersectObject(mesh, false)[0];
    if (!hit) return this.B.yCut + 0.1;
    return hit.point.applyMatrix4(inv).y;
  }

  buildEngine(add, M, B, model, yBot, zc, L) {
    const id = model.id, P = model.parts;
    const [kind, cyl, cover] = engineKind(id, P.engine);
    const coverMat = M[cover] || M.black;
    const W = B.hw * 2;
    const front = B.hinge === 'rear'; // front-engined: radiator ahead
    const eL = Math.min(L * (front ? 0.55 : 0.8), 0.28 + cyl * 0.045);
    const ez = front ? zc - L * 0.08 : zc; // engine centre z
    const eY = yBot + 0.17;
    const blockW = kind === 'v' ? 0.42 : kind === 'flat' ? 0.56 : 0.28;
    const bw = Math.min(blockW, W * 0.62);
    // block + sump + bell housing
    add(rbox(bw, 0.24, eL, 0.03), M.castAlu, 0, eY, ez);
    add(rbox(bw * 0.8, 0.08, eL * 0.9, 0.02), M.black, 0, eY - 0.15, ez);
    add(cylZ(bw * 0.42, bw * 0.48, 0.12, 20), M.castAlu, 0, eY - 0.02, ez - eL / 2 - (front ? 0.06 : -0.06) * (front ? 1 : -1));
    // pulleys + belt at the front of the engine
    const zFront = front ? ez + eL / 2 + 0.02 : ez - eL / 2 - 0.02;
    for (const [x, y, r] of [[0, eY - 0.05, 0.075], [bw * 0.3, eY + 0.08, 0.045], [-bw * 0.32, eY + 0.06, 0.05]]) add(cylZ(r, r, 0.03, 18), M.alu, x, y, zFront);
    add(new THREE.TorusGeometry(0.11, 0.008, 4, 24), M.rubber, 0, eY + 0.02, zFront + (front ? 0.01 : -0.01));
    // cam covers / heads
    const hy = eY + 0.17;
    if (kind === 'v') {
      for (const s of [1, -1]) camCover(eL * 0.95, 0.13, 0.07, coverMat, add, s * bw * 0.36, hy, ez, s * -0.5);
      // plenum + runners
      add(rbox(bw * 0.42, 0.1, eL * 0.75, 0.04), id === 'muscle' && P.engine === 'bigv8' ? M.chrome : M.alu, 0, hy + 0.07, ez);
      for (let k = 0; k < cyl / 2; k++) for (const s of [1, -1]) add(cylX(0.018, 0.018, bw * 0.3, 8), M.alu, s * bw * 0.16, hy + 0.04, ez - eL * 0.38 + k * (eL * 0.76) / Math.max(1, cyl / 2 - 1), 0, 0, s * 0.5);
      if (id === 'muscle' && P.engine === 'bigv8') {
        // supercharger-style blower + twin scoop on the big block
        add(rbox(0.2, 0.12, 0.34, 0.04), M.chrome, 0, hy + 0.17, ez);
        add(rbox(0.22, 0.06, 0.16, 0.02), M.black, 0, hy + 0.26, ez + 0.03);
      }
    } else if (kind === 'flat') {
      for (const s of [1, -1]) camCover(eL * 0.9, 0.11, 0.08, coverMat, add, s * bw * 0.52, eY + 0.02, ez, s * 1.57);
      add(rbox(0.22, 0.09, eL * 0.6, 0.03), M.black, 0, eY + 0.17, ez);
    } else {
      camCover(eL * 0.96, bw * 0.85, 0.07, coverMat, add, 0, hy, ez, 0);
      for (let k = 0; k < cyl; k++) add(rbox(0.035, 0.03, 0.03, 0.006), M.black, 0, hy + 0.05, ez - eL * 0.42 + k * (eL * 0.84) / Math.max(1, cyl - 1)); // coil packs
      add(rbox(0.12, 0.12, eL * 0.8, 0.03), M.alu, -bw * 0.62, hy - 0.04, ez); // side plenum
    }
    // oil filler cap
    add(cylX(0.022, 0.022, 0.02, 12), M.yellow, kind === 'v' ? bw * 0.36 : 0.06, hy + 0.06, ez + eL * 0.25, 0, 0, Math.PI / 2);
    // ---- intake
    const side = 1; // intake on the left side of the bay
    const ix = side * (W / 2 - 0.15), iz = front ? B.z1 - 0.28 : B.z0 + 0.22;
    if (P.intake === 'pods') {
      for (const k of [-0.09, 0.09]) {
        const cone = new THREE.CylinderGeometry(0.06, 0.075, 0.16, 16); cone.rotateX(Math.PI / 2);
        add(cone, M.filter, ix + k * 0.3, eY + 0.12, iz + k, 0, 0, 0);
        add(cylZ(0.04, 0.04, 0.04, 12), M.chrome, ix + k * 0.3, eY + 0.12, iz + k - (front ? 0.1 : -0.1));
      }
      add(pipe([[ix, eY + 0.12, iz - (front ? 0.1 : -0.1)], [ix * 0.5, hy + 0.04, ez + (front ? eL * 0.2 : -eL * 0.2)], [0, hy + 0.08, ez]], 0.04), M.alu);
    } else if (P.intake === 'cold') {
      add(rbox(0.26, 0.14, 0.3, 0.03), M.carbon, ix, eY + 0.1, iz);
      add(pipe([[ix, eY + 0.12, iz - (front ? 0.15 : -0.15)], [ix * 0.6, hy + 0.06, ez + (front ? eL * 0.25 : -eL * 0.25)], [0, hy + 0.08, ez]], 0.045), M.carbon);
    } else {
      add(rbox(0.3, 0.16, 0.32, 0.04), M.black, ix, eY + 0.1, iz);
      add(pipe([[ix, eY + 0.14, iz - (front ? 0.16 : -0.16)], [ix * 0.5, hy + 0.05, ez + (front ? eL * 0.2 : -eL * 0.2)], [0, hy + 0.08, ez]], 0.042), M.rubber);
    }
    // ---- turbo (+ intercooler pipes) on the right side
    if (model.p.turbo) {
      const big = model.p.turboLevel === 2;
      const r = big ? 0.085 : 0.065;
      const tx = -side * (bw / 2 + 0.1), ty = eY + 0.05, tz = ez + (front ? eL * 0.15 : -eL * 0.15);
      add(new THREE.TorusGeometry(r, r * 0.55, 10, 20), M.turbo, tx, ty, tz, 0, Math.PI / 2, 0); // exhaust snail
      add(cylX(r * 0.9, r * 0.9, 0.08, 18), M.alu, tx - 0.06, ty, tz); // compressor housing
      add(cylX(r * 0.45, r * 0.45, 0.06, 14), M.alu, tx - 0.11, ty, tz); // inlet
      add(pipe([[tx, ty - r, tz], [tx + 0.05, eY - 0.06, tz - 0.05], [bw * -0.2, eY - 0.08, ez]], 0.03), M.hot); // downpipe / manifold
      const icZ = front ? B.z1 - 0.1 : B.z0 + 0.08;
      add(pipe([[tx - 0.1, ty + 0.06, tz], [tx - 0.05, ty + 0.15, (tz + icZ) / 2], [-W * 0.32, eY + 0.02, icZ]], 0.032), M.alu);
      add(pipe([[W * 0.32, eY + 0.02, icZ], [W * 0.2, hy + 0.04, (ez + icZ) / 2], [0.04, hy + 0.06, ez + (front ? eL * 0.3 : -eL * 0.3)]], 0.034), M.alu);
      add(cylX(0.022, 0.026, 0.05, 10), M.blue, tx - 0.04, ty + 0.12, (tz + icZ) / 2, 0, 0, Math.PI / 2); // blow-off valve
      if (big) add(rbox(0.07, 0.05, 0.06, 0.01), M.blue, -side * (bw / 2 + 0.02), hy + 0.02, tz - 0.06); // boost controller
    }
    // ---- exhaust manifold headers (titanium option shows them blued)
    const hdr = P.exhaust === 'titanium' ? M.titanium : M.hot;
    for (let k = 0; k < Math.min(4, Math.ceil(cyl / 2)); k++) {
      const z = ez - eL * 0.3 + k * eL * 0.2;
      add(pipe([[bw * 0.5, hy - 0.06, z], [bw * 0.5 + 0.06, hy - 0.12, z], [bw * 0.5 + 0.05, eY - 0.12, z - 0.04]], 0.016, 10), hdr);
    }
    // ---- radiator, fan, reservoirs, battery, strut towers + brace
    if (front) {
      add(rbox(W * 0.82, B.depth * 0.7, 0.05, 0.01), M.core, 0, yBot + B.depth * 0.42, B.z1 - 0.07);
      add(cylZ(0.15, 0.15, 0.03, 24), M.black, 0.16, yBot + B.depth * 0.42, B.z1 - 0.12);
      add(cylZ(0.15, 0.15, 0.03, 24), M.black, -0.16, yBot + B.depth * 0.42, B.z1 - 0.12);
    }
    add(rbox(0.16, 0.16, 0.12, 0.012), M.black, -side * (W / 2 - 0.12), yBot + 0.2, front ? B.z0 + 0.16 : B.z1 - 0.12); // battery
    for (const [x, m] of [[0.04, M.red], [-0.04, M.black]]) add(cylX(0.014, 0.014, 0.02, 8), m, -side * (W / 2 - 0.12) + x, yBot + 0.29, front ? B.z0 + 0.16 : B.z1 - 0.12, 0, 0, Math.PI / 2);
    add(rbox(0.1, 0.12, 0.1, 0.03), M.white, side * (W / 2 - 0.1), yBot + B.depth * 0.6, front ? B.z0 + 0.15 : B.z1 - 0.15); // coolant
    add(cylX(0.026, 0.026, 0.02, 12), M.black, side * (W / 2 - 0.1), yBot + B.depth * 0.6 + 0.07, front ? B.z0 + 0.15 : B.z1 - 0.15, 0, 0, Math.PI / 2);
    add(cylX(0.03, 0.03, 0.08, 12), M.white, -side * (W / 2 - 0.3), yBot + B.depth * 0.72, front ? B.z0 + 0.1 : B.z1 - 0.1, 0, 0, Math.PI / 2); // brake fluid
    add(cylX(0.034, 0.034, 0.014, 12), M.yellow, -side * (W / 2 - 0.3), yBot + B.depth * 0.72 + 0.045, front ? B.z0 + 0.1 : B.z1 - 0.1, 0, 0, Math.PI / 2);
    const tz = front ? B.z0 + L * 0.38 : zc;
    for (const s of [1, -1]) add(cylX(0.07, 0.08, 0.14, 16), M.black, s * (W / 2 - 0.08), B.yCut - 0.08, tz, 0, 0, Math.PI / 2);
    add(cylX(0.016, 0.016, W - 0.18, 10), M.red, 0, B.yCut - 0.012, tz);
    // a few black hoses for life
    add(pipe([[bw * 0.3, hy - 0.02, ez + eL * 0.4], [W * 0.25, yBot + 0.25, (ez + (front ? B.z1 : B.z0)) / 2], [W * 0.3, yBot + B.depth * 0.5, front ? B.z1 - 0.1 : B.z0 + 0.1]], 0.022), M.rubber);
    add(pipe([[-bw * 0.3, hy - 0.05, ez - eL * 0.2], [-W * 0.2, yBot + 0.15, ez], [-W * 0.3, yBot + B.depth * 0.45, front ? B.z1 - 0.1 : B.z0 + 0.1]], 0.02), M.rubber);
  }

  // open amount 0..1 (eased toward target each frame)
  setOpen(on) { this.target = on ? 1 : 0; if (on && this.ok) this.show(true); }
  show(v) {
    if (!this.ok) return;
    this.root.visible = v;
    const u = this.model.mats.paintU;
    u.uCutMode.value = v ? 1 : 0;
    u.uCut.value.copy(this.cutBox);
  }
  update(dt) {
    if (!this.ok) return false;
    const prev = this.t;
    this.t += (this.target - this.t) * (1 - Math.exp(-dt * 6));
    if (Math.abs(this.target - this.t) < 0.01) this.t = this.target;
    const e = this.t * this.t * (3 - 2 * this.t);
    this.pivot.rotation.x = (this.B.hinge === 'rear' ? -1 : 1) * this.B.open * e;
    if (this.t === 0 && this.target === 0 && this.root.visible) this.show(false);
    return this.t !== prev;
  }
  dispose() {
    if (!this.ok) return;
    this.model.body.remove(this.root);
    this.inner.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this.hoodMat.dispose();
    this.show(false);
  }
}
