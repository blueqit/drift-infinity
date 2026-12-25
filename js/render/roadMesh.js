// Road surface chunks (procedural asphalt shader), guardrails, roadside
// furniture and city buildings, streamed around the car.
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial, BUMP_GLSL, mergeGeometries, prep } from './shaders.js';
import { Road, DS, HALF_W, SHOULDER, EDGE, VERGE, RAIL_OFF } from '../world/road.js';
import { hash2i, rng, clamp, lerp } from '../util.js';
import { makePoleGeometry, makeDelineatorGeometry, makeStreetLightGeometry, makeLampHeadGeometry } from './props.js';

export const CHUNK = 100; // samples per chunk (200 m)
const CARVE = EDGE + VERGE;
const LATS = [-CARVE, -EDGE, -HALF_W - 0.02, -HALF_W * 0.5, 0, HALF_W * 0.5, HALF_W + 0.02, EDGE, CARVE];

function appendXf(list, geo, m) { const g = geo.clone(); g.applyMatrix4(m); list.push(g); }

export class RoadManager {
  constructor(scene, world, mats) {
    this.scene = scene; this.world = world; this.mats = mats;
    this.chunks = new Map();
    this.queue = []; this.active = null;
    this.drawDist = 900;
    this.shadows = true;
    this.pole = makePoleGeometry();
    this.delin = makeDelineatorGeometry();
    this.street = makeStreetLightGeometry();
    this.lampHead = makeLampHeadGeometry();
    const H = HALF_W.toFixed(2), E = EDGE.toFixed(2);
    this.material = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 }), {
      vertexPars: 'attribute vec2 aRd; attribute vec2 aKerb; varying vec2 vRd; varying vec2 vKerb;',
      vertexMain: 'vRd = aRd; vKerb = aKerb;',
      fragPars: 'varying vec2 vRd; varying vec2 vKerb;\n' + BUMP_GLSL,
      colorFrag: /* glsl */ `
        float u = vRd.x, s = vRd.y, au = abs(u);
        vec2 p = vec2(u, s);
        float n = fbm3(p * vec2(0.35, 0.18));
        float fw = max(fwidth(p.x), fwidth(p.y));
        float aaHi = 1.0 - smoothstep(0.02, 0.08, fw);
        float aaMid = 1.0 - smoothstep(0.1, 0.5, fw);
        float sp = mix(0.5, vnoise(p * 13.0), aaHi);
        float sp2 = dhash12(floor(p * 55.0)) * aaHi;
        vec3 asph = vec3(0.075, 0.077, 0.082) * (0.86 + 0.24 * mix(0.5, n, aaMid)) * (0.93 + 0.12 * sp) + step(0.98, sp2) * 0.035;
        float patchM = smoothstep(0.6, 0.63, fbm3(p * vec2(0.09, 0.025) + 3.0));
        asph = mix(asph, asph * 0.78 + 0.006, patchM);
        float crack = smoothstep(0.03, 0.0, abs(fbm3(p * vec2(0.6, 0.15) + 9.0) - 0.5)) * smoothstep(0.55, 0.75, vnoise(p * 0.2));
        asph *= 1.0 - 0.18 * crack * aaMid;
        float wear = smoothstep(0.9, 0.0, abs(au - 1.85)) + 0.6 * smoothstep(0.9, 0.0, abs(au - 3.75));
        asph *= 1.0 - 0.14 * wear;
        asph += vec3(0.015) * smoothstep(0.9, 0.0, abs(au - 2.8)) * (1.0 - wear); // oily lane centre
        float dash = step(fract(s / 12.0), 0.5);
        float centre = (1.0 - smoothstep(0.07, 0.1, au)) * dash;
        float edgeL = 1.0 - smoothstep(0.07, 0.1, abs(au - (${H} - 0.35)));
        float paintA = max(centre, edgeL) * (0.6 + 0.4 * mix(1.0, smoothstep(0.2, 0.6, vnoise(p * vec2(6.0, 0.8))), aaHi));
        vec3 col = mix(asph, vec3(0.78, 0.78, 0.74), paintA);
        float shoulder = smoothstep(${H}, ${H} + 0.12, au);
        vec3 grav = vec3(0.33, 0.3, 0.26) * (0.65 + 0.55 * vnoise(p * 9.0)) * (0.85 + 0.3 * n);
        // racing kerbs on the inside of tight corners
        float kerbSide = u < 0.0 ? vKerb.x : vKerb.y;
        float kerbBand = step(${H}, au) * (1.0 - step(${H} + 0.95, au)) * step(0.5, kerbSide);
        vec3 kerbC = mix(vec3(0.75, 0.06, 0.04), vec3(0.85, 0.85, 0.82), step(0.5, fract(s / 2.4)));
        grav = mix(grav, kerbC, kerbBand);
        col = mix(col, grav, shoulder);
        float verge = smoothstep(${E}, ${E} + 0.6, au);
        vec3 vergeC = mix(vec3(0.24, 0.2, 0.15), uBiomeGrass * 1.05, smoothstep(0.3, 0.7, vnoise(p * 1.7))) * (0.8 + 0.4 * sp);
        col = mix(col, vergeC, verge);
        // wetness: darker, with puddles
        float puddle = smoothstep(0.55, 0.62, fbm3(p * 0.22 + 1.7)) * (1.0 - shoulder);
        float wet = uWet * (1.0 - verge * 0.5);
        col *= mix(1.0, 0.5, wet);
        diffuseColor.rgb = col;
        float rWet = wet; float rPud = puddle * uWet; float rPaint = paintA * (1.0 - shoulder); float rKerb = kerbBand;
      `,
      roughFrag: `
        roughnessFactor = mix(0.86, 0.62, rPaint);
        roughnessFactor = mix(roughnessFactor, 0.6, rKerb);
        roughnessFactor = mix(roughnessFactor, 0.28, rWet);
        roughnessFactor = mix(roughnessFactor, 0.04, rPud);
      `,
      normalFrag: `
        if (uDetail > 0.7) {
        float bh = (vnoise(vec2(vRd.x, vRd.y) * 13.0) * 0.5 * aaHi + fbm3(vec2(vRd.x, vRd.y) * 0.8) * 0.2 * aaMid) * (1.0 - rPud) * uDetail;
        normal = perturbN(-vViewPosition, normal, bh, 0.12);
        }
      `,
    }, 'road');
    this.buildingMat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.1 }), {
      worldVarying: true,
      colorFrag: /* glsl */ `
        vec3 wn = normalize(vWNormal);
        float side = 1.0 - step(0.6, abs(wn.y));
        vec2 t = normalize(vec2(-wn.z, wn.x) + 1e-5);
        float uu = dot(vWPos.xz, t) / 2.3;
        float vv = (vWPos.y + 0.7) / 3.2;
        vec2 cell = floor(vec2(uu, vv));
        vec2 f = fract(vec2(uu, vv));
        float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.3, f.y) * step(f.y, 0.82) * side * step(1.0, vv);
        float band = step(0.9, f.y) * side * 0.35;
        float lr = dhash12(cell + floor(vWPos.xz / 40.0)); float lit = step(0.62, lr) * (0.35 + 0.65 * fract(lr * 37.0));
        diffuseColor.rgb = mix(diffuseColor.rgb * (0.85 + 0.3 * vnoise(vWPos.xz * 0.3 + vWPos.y)) * (1.0 - band), vec3(0.05, 0.07, 0.09), win);
        float bWin = win; float bLit = lit * win; float bHue = dhash12(cell * 1.7);
      `,
      roughFrag: `roughnessFactor = mix(roughnessFactor, 0.08, bWin);`,
      metalFrag: `metalnessFactor = mix(metalnessFactor, 0.6, bWin);`,
      emissiveFrag: `totalEmissiveRadiance += bLit * mix(mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.85, 0.6), step(0.4, bHue)), vec3(0.55, 0.75, 1.0), step(0.78, bHue)) * (0.03 + 1.3 * uNight);`,
    }, 'building');
    // additive light pools under street lights (night)
    this.poolMat = new THREE.ShaderMaterial({
      uniforms: { uNight: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uNight; varying vec2 vUv; void main(){ float d = length(vUv - 0.5) * 2.0; float a = pow(max(1.0 - d, 0.0), 2.2) * uNight * 0.55; gl_FragColor = vec4(vec3(1.0, 0.72, 0.42) * a, 1.0); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
  }

  setQuality(q) { this.drawDist = q.drawDist; this.shadows = q.shadows; }

  update(cx, cz, carF, budgetMs, force = false) {
    const road = this.world.road;
    const nChunks = Math.floor((road.nReady - 1) / CHUNK);
    const want = new Map();
    const D = this.drawDist * 0.85;
    // candidate chunks: those whose samples lie within D of the car
    const near = road.samplesNear(cx, cz, D, []);
    const seen = new Set();
    for (const i of near) {
      const c = Math.floor(i / CHUNK);
      if (c >= nChunks || seen.has(c)) continue;
      seen.add(c);
      const mid = Math.min(c * CHUNK + CHUNK / 2, road.nReady - 1);
      const d = Math.hypot(road.x[mid] - cx, road.z[mid] - cz);
      want.set(c, d);
    }
    // always include chunks just ahead/behind the car
    const cc = Math.floor(carF / CHUNK);
    for (let c = Math.max(0, cc - 1); c <= Math.min(nChunks - 1, cc + 2); c++) if (!want.has(c)) want.set(c, 0);
    for (const [c, ch] of this.chunks) if (!want.has(c)) { this.disposeChunk(ch); this.chunks.delete(c); }
    const todo = [];
    for (const [c, d] of want) if (!this.chunks.has(c) && (!this.active || this.active.c !== c)) todo.push({ c, d });
    todo.sort((a, b) => a.d - b.d);
    this.queue = todo;
    const t0 = performance.now();
    while (performance.now() - t0 < budgetMs || force) {
      if (!this.active) {
        const w = this.queue.shift();
        if (!w) break;
        this.active = { c: w.c, gen: this.buildChunk(w.c) };
      }
      const r = this.active.gen.next();
      if (r.done) { this.chunks.set(this.active.c, r.value); this.active = null; }
    }
    return !this.active && this.queue.length === 0;
  }

  *buildChunk(c) {
    const world = this.world, road = world.road;
    const i0 = c * CHUNK, i1 = Math.min(i0 + CHUNK, road.nReady - 1);
    const ox = road.x[i0], oz = road.z[i0];
    const group = { c, objs: [], key: 'road' + c };
    const rows = i1 - i0 + 1;
    const cols = LATS.length + 2; // + skirts
    const pos = new Float32Array(rows * cols * 3), nor = new Float32Array(rows * cols * 3);
    const rd = new Float32Array(rows * cols * 2), kerb = new Float32Array(rows * cols * 2);
    const fr = {};
    for (let r = 0; r < rows; r++) {
      const i = i0 + r;
      road.frameAt(i, fr);
      // curvature for kerbs (inside of tight corners)
      let kk = 0; for (let j = -6; j <= 6; j++) kk += road.k[clamp(i + j, 0, road.nReady - 1)]; kk /= 13;
      const tight = Math.abs(kk) > 1 / 70;
      const kL = tight && kk < 0 ? 1 : 0, kR = tight && kk > 0 ? 1 : 0;
      for (let k = 0; k < cols; k++) {
        const li = k === 0 ? 0 : k === cols - 1 ? LATS.length - 1 : k - 1;
        const l = LATS[li];
        const skirt = k === 0 || k === cols - 1;
        const y = fr.y + Road.profile(l, fr.bank) - (skirt ? 1.4 : 0);
        const vi = r * cols + k;
        pos[vi * 3] = fr.x + fr.rx * l - ox;
        pos[vi * 3 + 1] = y;
        pos[vi * 3 + 2] = fr.z + fr.rz * l - oz;
        // analytic normal
        const e = 0.3;
        const dyl = (Road.profile(l + e, fr.bank) - Road.profile(l - e, fr.bank)) / (2 * e);
        let nx = dyl * fr.fz - fr.rz * fr.grade, ny = fr.rz * fr.fx - fr.rx * fr.fz, nz = fr.rx * fr.grade - dyl * fr.fx;
        if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const L = Math.hypot(nx, ny, nz);
        nor[vi * 3] = nx / L; nor[vi * 3 + 1] = ny / L; nor[vi * 3 + 2] = nz / L;
        rd[vi * 2] = l; rd[vi * 2 + 1] = (i * DS) % 3072;
        kerb[vi * 2] = kL; kerb[vi * 2 + 1] = kR;
      }
    }
    // fix v wrap inside a chunk (avoid a smeared seam row)
    for (let r = 1; r < rows; r++) for (let k = 0; k < cols; k++) {
      const vi = r * cols + k, pv = (r - 1) * cols + k;
      if (rd[vi * 2 + 1] < rd[pv * 2 + 1] - 100) rd[vi * 2 + 1] += 3072;
    }
    const idx = [];
    for (let r = 0; r < rows - 1; r++) for (let k = 0; k < cols - 1; k++) {
      const a = r * cols + k, b = a + 1, cI = a + cols, d = cI + 1;
      idx.push(a, b, cI, b, d, cI);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('aRd', new THREE.BufferAttribute(rd, 2));
    geo.setAttribute('aKerb', new THREE.BufferAttribute(kerb, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.position.set(ox, 0, oz);
    mesh.receiveShadow = this.shadows;
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    this.scene.add(mesh); group.objs.push(mesh);
    yield;

    // ---- guardrails ----
    const railParts = [];
    for (const side of [-1, 1]) {
      const flags = side < 0 ? road.railL : road.railR;
      let start = -1;
      for (let i = i0; i <= i1 + 1; i++) {
        const on = i <= i1 && flags[i];
        if (on && start < 0) start = i;
        if ((!on || i === i1) && start >= 0) {
          const end = on ? i : i - 1;
          if (end > start) railParts.push(this.railGeometry(start, end, side, ox, oz));
          start = -1;
        }
      }
    }
    if (railParts.length) {
      const g = mergeGeometries(railParts);
      const m = new THREE.Mesh(g, this.mats.metal);
      m.position.set(ox, 0, oz); m.castShadow = this.shadows; m.receiveShadow = this.shadows;
      m.matrixAutoUpdate = false; m.updateMatrix();
      this.scene.add(m); group.objs.push(m);
    }
    yield;

    // ---- roadside furniture ----
    const r = rng(hash2i(c, 7, world.seed) * 4294967296);
    const parts = [], lamps = [], pools = [], buildings = [];
    const obstacles = [];
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    const place = (list, geo, i, lat, yaw = 0, s = 1) => {
      road.frameAt(i, fr);
      const x = fr.x + fr.rx * lat, z = fr.z + fr.rz * lat;
      const y = fr.y + Road.profile(clamp(lat, -CARVE, CARVE), fr.bank) - (Math.abs(lat) > CARVE ? 0.3 : 0);
      p.set(x - ox, y, z - oz);
      q.setFromAxisAngle(up, Math.atan2(fr.fx, fr.fz) + yaw);
      sc.set(s, s, s);
      mtx.compose(p, q, sc);
      appendXf(list, geo, mtx);
      return { x, z, y };
    };
    for (let i = i0; i < i1; i++) {
      const b = road.biome[i];
      const s = i * DS;
      // delineator posts every ~26 m where there is no rail
      if (i % 13 === 0) {
        for (const side of [-1, 1]) {
          const rail = side < 0 ? road.railL[i] : road.railR[i];
          if (!rail && b !== 4) place(parts, this.delin, i, side * (EDGE + 0.35));
        }
      }
      if (b === 4) {
        // street lights (city)
        if (i % 18 === 0) {
          const side = (Math.floor(i / 18) & 1) ? 1 : -1;
          const lat = side * (EDGE + 1.0);
          const yaw = side > 0 ? -Math.PI / 2 : Math.PI / 2;
          const o = place(parts, this.street, i, lat, yaw);
          place(lamps, this.lampHead, i, lat, yaw);
          obstacles.push({ x: o.x, z: o.z, r: 0.25 });
          road.frameAt(i, fr);
          pools.push([fr.x + fr.rx * (side * (EDGE + 1.0 - 2.1)) - ox, o.y + 0.06, fr.z + fr.rz * (side * (EDGE + 1.0 - 2.1)) - oz, Math.atan2(fr.fx, fr.fz)]);
        }
        // buildings
        if (i % 12 === 0 && r() < 0.85) {
          for (const side of [-1, 1]) {
            if (r() < 0.25) continue;
            const depth = 10 + r() * 14, width = 10 + r() * 16, height = 9 + Math.pow(r(), 1.6) * 55;
            const lat = side * (EDGE + 9 + r() * 10 + depth / 2);
            road.frameAt(i, fr);
            const x = fr.x + fr.rx * lat, z = fr.z + fr.rz * lat;
            // reject if any corner is close to the road (other segments)
            let ok = true;
            for (const [a, bb] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
              const cx2 = x + fr.fx * a * width / 2 + fr.rx * bb * depth / 2, cz2 = z + fr.fz * a * width / 2 + fr.rz * bb * depth / 2;
              const nr = road.nearest(cx2, cz2, -1, {});
              if (nr.dist < CARVE + 5) { ok = false; break; }
            }
            if (!ok) continue;
            const gh = world.heightAt(x, z);
            const box = new THREE.BoxGeometry(width, height, depth);
            box.translate(0, height / 2 - 2, 0);
            const g = prep(box);
            const tone = 0.25 + r() * 0.45;
            const hue = r();
            const colr = hue < 0.33 ? [tone, tone * 0.97, tone * 0.92] : hue < 0.66 ? [tone * 0.85, tone * 0.9, tone] : [tone * 1.05, tone * 0.9, tone * 0.78];
            const cc = new Float32Array(g.attributes.position.count * 3);
            for (let v = 0; v < g.attributes.position.count; v++) { cc[v * 3] = colr[0]; cc[v * 3 + 1] = colr[1]; cc[v * 3 + 2] = colr[2]; }
            g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
            p.set(x - ox, gh, z - oz); q.setFromAxisAngle(up, Math.atan2(fr.fx, fr.fz)); sc.set(1, 1, 1);
            mtx.compose(p, q, sc); g.applyMatrix4(mtx);
            buildings.push(g);
            // footprint as circles
            const rad = depth / 2;
            const nc = Math.max(1, Math.ceil(width / depth));
            for (let k = 0; k < nc; k++) {
              const t = nc === 1 ? 0 : (k / (nc - 1) - 0.5) * (width - depth);
              obstacles.push({ x: x + fr.fx * t, z: z + fr.fz * t, r: rad * 1.05 });
            }
          }
        }
      } else if (i % 25 === 0 && b !== 3) {
        // telephone / power poles on one side
        const o = place(parts, this.pole, i, EDGE + 4.2, Math.PI / 2);
        obstacles.push({ x: o.x, z: o.z, r: 0.25 });
      }
      if ((s | 0) % 400 === 0) yield;
    }
    if (parts.length) {
      const g = mergeGeometries(parts);
      const m = new THREE.Mesh(g, this.mats.plain);
      m.position.set(ox, 0, oz); m.castShadow = this.shadows; m.receiveShadow = this.shadows;
      m.matrixAutoUpdate = false; m.updateMatrix();
      this.scene.add(m); group.objs.push(m);
    }
    if (lamps.length) {
      const m = new THREE.Mesh(mergeGeometries(lamps), this.mats.lampGlow);
      m.position.set(ox, 0, oz); m.matrixAutoUpdate = false; m.updateMatrix();
      this.scene.add(m); group.objs.push(m);
    }
    if (pools.length) {
      const pg = [];
      for (const [x, y, z, yaw] of pools) {
        const pl = new THREE.PlaneGeometry(14, 14); pl.rotateX(-Math.PI / 2); pl.rotateY(yaw); pl.translate(x, y, z);
        pg.push(prep(pl, null, true));
      }
      const m = new THREE.Mesh(mergeGeometries(pg), this.poolMat);
      m.position.set(ox, 0, oz); m.matrixAutoUpdate = false; m.updateMatrix(); m.renderOrder = 2;
      this.scene.add(m); group.objs.push(m);
    }
    if (buildings.length) {
      const m = new THREE.Mesh(mergeGeometries(buildings), this.buildingMat);
      m.position.set(ox, 0, oz); m.castShadow = this.shadows; m.receiveShadow = this.shadows;
      m.matrixAutoUpdate = false; m.updateMatrix();
      this.scene.add(m); group.objs.push(m);
    }
    if (obstacles.length) {
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (const o of obstacles) { x0 = Math.min(x0, o.x - o.r); z0 = Math.min(z0, o.z - o.r); x1 = Math.max(x1, o.x + o.r); z1 = Math.max(z1, o.z + o.r); }
      obstacles.bounds = [x0, z0, x1, z1];
      world.setObstacles(group.key, obstacles);
    }
    return group;
  }

  // W-beam guardrail with posts along samples [a, b] on one side
  railGeometry(a, b, side, ox, oz) {
    const road = this.world.road;
    const fr = {};
    // beam cross-section (lateral offset outward, height above base)
    const prof = [[0.0, 0.48], [0.05, 0.53], [0.02, 0.6], [0.06, 0.67], [0.0, 0.76], [-0.03, 0.74], [-0.03, 0.5]];
    const n = b - a + 1, m = prof.length;
    const pos = new Float32Array(n * m * 3);
    const col = new Float32Array(n * m * 3);
    for (let r = 0; r < n; r++) {
      road.frameAt(a + r, fr);
      const base = fr.y + Road.profile(side * RAIL_OFF, fr.bank);
      for (let k = 0; k < m; k++) {
        const lat = side * (RAIL_OFF + prof[k][0]);
        const vi = r * m + k;
        pos[vi * 3] = fr.x + fr.rx * lat - ox; pos[vi * 3 + 1] = base + prof[k][1]; pos[vi * 3 + 2] = fr.z + fr.rz * lat - oz;
        col[vi * 3] = col[vi * 3 + 1] = col[vi * 3 + 2] = 1;
      }
    }
    const idx = [];
    for (let r = 0; r < n - 1; r++) for (let k = 0; k < m - 1; k++) {
      const p0 = r * m + k, p1 = p0 + 1, p2 = p0 + m, p3 = p2 + 1;
      if (side > 0) idx.push(p0, p2, p1, p1, p2, p3); else idx.push(p0, p1, p2, p1, p3, p2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const parts = [g];
    // posts every 2 samples
    for (let i = a; i <= b; i += 2) {
      road.frameAt(i, fr);
      const lat = side * (RAIL_OFF + 0.12);
      const base = fr.y + Road.profile(side * RAIL_OFF, fr.bank);
      const post = new THREE.BoxGeometry(0.1, 1.1, 0.16);
      post.rotateY(Math.atan2(fr.fx, fr.fz));
      post.translate(fr.x + fr.rx * lat - ox, base + 0.2, fr.z + fr.rz * lat - oz);
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', post.attributes.position);
      pg.setAttribute('normal', post.attributes.normal);
      pg.setIndex(post.index);
      parts.push(pg);
    }
    const out = mergeGeometries(parts.map((p) => { const q = new THREE.BufferGeometry(); q.setAttribute('position', p.attributes.position); q.setAttribute('normal', p.attributes.normal); q.setIndex(p.index); return q; }));
    return out;
  }

  disposeChunk(ch) {
    for (const o of ch.objs) { this.scene.remove(o); o.geometry.dispose(); }
    this.world.removeObstacles(ch.key);
  }

  stats() { return { chunks: this.chunks.size, queue: this.queue.length }; }
}
