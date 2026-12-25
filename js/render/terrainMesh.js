// Streaming terrain tiles (LOD rings, skirts), vegetation and rocks.
// Tiles are generated incrementally (generators) under a per-frame time budget.
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial, BUMP_GLSL } from './shaders.js';
import { BIOMES } from '../world/terrain.js';
import { EDGE, VERGE, HALF_W } from '../world/road.js';
import { Road } from '../world/road.js';
import { hash2i, rng, clamp, lerp, smoothstep } from '../util.js';
import { makeTreeGeometries, makeRockGeometry } from './props.js';

export const TILE = 160;
const CARVE = EDGE + VERGE;

export class TerrainManager {
  constructor(scene, world, mats) {
    this.scene = scene;
    this.world = world;
    this.tiles = new Map();
    this.queue = [];
    this.active = null;
    this.drawDist = 900;
    this.treeDist = 420;
    this.treeDensity = 1;
    this.shadows = true;
    this.mats = mats;
    this.treeGeos = makeTreeGeometries();
    this.rockGeo = makeRockGeometry();
    this.indexCache = new Map();
    this.material = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), {
      worldVarying: true,
      vertexPars: 'attribute vec3 aRock; attribute vec3 aMisc; varying vec3 vRock; varying vec3 vMisc;',
      vertexMain: 'vRock = aRock; vMisc = aMisc;',
      fragPars: 'varying vec3 vRock; varying vec3 vMisc;\n' + BUMP_GLSL,
      colorFrag: /* glsl */ `
        vec2 wp = vWPos.xz;
        float n1 = fbm3(wp * 0.045);
        float n2 = vnoise(wp * 0.6);
        float tfw = fwidth(wp.x);
        float n3 = mix(0.5, vnoise(wp * 3.1), 1.0 - smoothstep(0.05, 0.25, tfw));
        float slope = 1.0 - clamp(vWNormal.y, 0.0, 1.0);
        vec3 grass = vColor.rgb * (0.72 + 0.55 * n1) * (0.9 + 0.2 * n2) * (0.93 + 0.14 * n3);
        // dry / lush patches
        grass = mix(grass, grass * vec3(1.35, 1.15, 0.7), smoothstep(0.55, 0.8, fbm3(wp * 0.012 + 7.0)) * 0.6);
        float rockW = smoothstep(0.30, 0.46, slope + (n1 - 0.5) * 0.18);
        vec3 rock = vRock * (0.62 + 0.7 * fbm3(wp * 0.25 + vWPos.y * 0.15)) * (0.9 + 0.2 * n3);
        vec3 col = mix(grass, rock, rockW);
        // sand: desert/coast weight and beaches near the sea
        float beach = (1.0 - smoothstep(0.8, 3.2, vWPos.y + n2 * 0.8)) ;
        vec3 sand = vec3(0.76, 0.66, 0.48) * (0.85 + 0.25 * n2);
        col = mix(col, sand, clamp(beach, 0.0, 1.0) * (1.0 - rockW * 0.7));
        col = mix(col, col * vec3(0.55, 0.5, 0.45), smoothstep(0.4, -0.6, vWPos.y)); // wet below sea level
        // snow (mountains)
        float snow = vMisc.x * smoothstep(92.0, 125.0, vWPos.y + (n1 - 0.5) * 40.0) * (1.0 - smoothstep(0.45, 0.7, slope));
        col = mix(col, vec3(0.88, 0.9, 0.95), snow);
        // dirt / gravel close to the road
        col = mix(col, vec3(0.33, 0.29, 0.24) * (0.8 + 0.4 * n3), vMisc.z * (0.6 + 0.4 * n2));
        diffuseColor.rgb = col;
        float tSnow = snow;
      `,
      roughFrag: `roughnessFactor = mix(0.97, 0.55, tSnow);`,
      normalFrag: `
        if (uDetail > 0.7) {
        float bfw = fwidth(vWPos.x);
        float bh = (fbm3(vWPos.xz * 0.9) * 0.6 * (1.0 - smoothstep(0.3, 1.0, bfw)) + vnoise(vWPos.xz * 4.0) * 0.25 * (1.0 - smoothstep(0.05, 0.2, bfw))) * uDetail;
        normal = perturbN(-vViewPosition, normal, bh, 0.6);
        }
      `,
    }, 'terrain');
    this.material.userData.terrain = true;
  }

  setQuality(q) {
    this.drawDist = q.drawDist;
    this.treeDist = q.treeDist;
    this.treeDensity = q.treeDensity;
    this.shadows = q.shadows;
  }

  lodFor(d) {
    if (d < 280) return 64;
    if (d < 600) return 32;
    return 16;
  }

  // Build or refresh the tile set around (cx, cz). Returns true if all done.
  update(cx, cz, budgetMs, force = false) {
    const D = this.drawDist;
    const r = Math.ceil(D / TILE) + 1;
    const tx0 = Math.floor(cx / TILE), tz0 = Math.floor(cz / TILE);
    const want = new Map();
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const tx = tx0 + i, tz = tz0 + j;
      const mx = (tx + 0.5) * TILE, mz = (tz + 0.5) * TILE;
      const d = Math.max(0, Math.hypot(mx - cx, mz - cz) - TILE * 0.7);
      if (d > D) continue;
      want.set(tx + ',' + tz, { tx, tz, lod: this.lodFor(d), d, trees: d < this.treeDist });
    }
    // drop far tiles
    for (const [k, t] of this.tiles) {
      if (!want.has(k)) { this.disposeTile(t); this.tiles.delete(k); }
    }
    // queue builds / LOD changes, nearest first
    const todo = [];
    for (const [k, w] of want) {
      const t = this.tiles.get(k);
      if (!t || t.lod !== w.lod || t.dirty || (w.trees && !t.trees)) todo.push(w);
    }
    todo.sort((a, b) => a.d - b.d);
    this.queue = todo;
    // work under budget
    const t0 = performance.now();
    while (performance.now() - t0 < budgetMs || force) {
      if (!this.active) {
        const w = this.queue.shift();
        if (!w) break;
        this.active = { w, gen: this.buildTile(w) };
      }
      const res = this.active.gen.next();
      if (res.done) {
        const w = this.active.w;
        const k = w.tx + ',' + w.tz;
        const old = this.tiles.get(k);
        if (old) this.disposeTile(old);
        if (res.value) this.tiles.set(k, res.value);
        this.active = null;
      }
    }
    return !this.active && this.queue.length === 0;
  }

  markDirtyNear(x0, z0, x1, z1) {
    for (const t of this.tiles.values()) {
      const bx = t.tx * TILE, bz = t.tz * TILE;
      if (bx + TILE + 160 < x0 || bx - 160 > x1 || bz + TILE + 160 < z0 || bz - 160 > z1) continue;
      t.dirty = true;
    }
  }

  getIndex(res) {
    if (this.indexCache.has(res)) return this.indexCache.get(res);
    const n = res + 1;
    const idx = [];
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      // alternate diagonal for nicer shading
      if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
    }
    // skirts: 4 edges, each a strip to an extra ring of vertices
    const base = n * n;
    const edges = [];
    for (let i = 0; i < res; i++) edges.push([i, i + 1]); // top row j=0
    for (let j = 0; j < res; j++) edges.push([j * n + res, (j + 1) * n + res]);
    for (let i = res; i > 0; i--) edges.push([res * n + i, res * n + i - 1]);
    for (let j = res; j > 0; j--) edges.push([j * n, (j - 1) * n]);
    const ring = [];
    for (let i = 0; i <= res; i++) ring.push(i);
    for (let j = 1; j <= res; j++) ring.push(j * n + res);
    for (let i = res - 1; i >= 0; i--) ring.push(res * n + i);
    for (let j = res - 1; j >= 1; j--) ring.push(j * n);
    const ringIndex = new Map(ring.map((v, k) => [v, base + k]));
    for (const [a, b] of edges) {
      const sa = ringIndex.get(a), sb = ringIndex.get(b);
      idx.push(a, sa, b, b, sa, sb);
      idx.push(a, b, sa, b, sb, sa); // both windings so skirts show from either side
    }
    const out = { index: new THREE.BufferAttribute(new Uint32Array(idx), 1), ring };
    this.indexCache.set(res, out);
    return out;
  }

  *buildTile(w) {
    const world = this.world, road = world.road, terrain = world.terrain;
    const res = w.lod, n = res + 1, step = TILE / res;
    const x0 = w.tx * TILE, z0 = w.tz * TILE;
    // gather road samples near this tile
    const margin = 150;
    const cand = road.samplesNear(x0 + TILE / 2, z0 + TILE / 2, TILE * 0.71 + margin, []).filter((i) => i < road.nReady - 1);
    cand.sort((a, b) => a - b);
    // grid with 1-cell border for normals
    const gn = n + 2;
    const H = new Float32Array(gn * gn);
    const RD = new Float32Array(gn * gn); // distance to road
    const BW = new Uint8Array(gn * gn); // dominant biome
    const COL = new Float32Array(n * n * 3), ROCK = new Float32Array(n * n * 3), MISC = new Float32Array(n * n * 3);
    const wts = new Float64Array(BIOMES.length);
    const fr = {};
    yield;
    for (let j = 0; j < gn; j++) {
      for (let i = 0; i < gn; i++) {
        const x = x0 + (i - 1) * step, z = z0 + (j - 1) * step;
        let base = terrain.height(x, z, wts);
        let best = 0; for (let b = 1; b < wts.length; b++) if (wts[b] > wts[best]) best = b;
        // nearest road point among candidates
        let dist = 1e9, f = -1, lat = 0;
        if (cand.length) {
          let bi = -1, bd = 1e18;
          for (let c = 0; c < cand.length; c += 2) {
            const k = cand[c];
            const dx = road.x[k] - x, dz = road.z[k] - z;
            const d2 = dx * dx + dz * dz;
            if (d2 < bd) { bd = d2; bi = k; }
          }
          if (bi >= 0) {
            const nr = road.nearest(x, z, bi, fr);
            dist = nr.dist; f = nr.f; lat = nr.lateral;
          }
        }
        let h = base;
        if (dist < 140) {
          const rf = road.frameAt(f, {});
          const l = clamp(lat, -CARVE, CARVE);
          const edgeY = rf.y + Road.profile(l, rf.bank);
          if (dist <= CARVE) h = edgeY - 0.55;
          else {
            const F = clamp(Math.abs(base - edgeY) * 1.35, 10, 75);
            h = lerp(edgeY - 0.55, base, smoothstep(CARVE, CARVE + F, dist));
          }
        }
        const gi = j * gn + i;
        H[gi] = h; RD[gi] = dist; BW[gi] = best;
        if (i >= 1 && i <= n && j >= 1 && j <= n) {
          const vi = (j - 1) * n + (i - 1);
          let g0 = 0, g1 = 0, g2 = 0, r0 = 0, r1 = 0, r2 = 0;
          for (let b = 0; b < wts.length; b++) {
            const wb = wts[b]; if (wb <= 0) continue;
            const B = BIOMES[b];
            g0 += B.grass[0] * wb; g1 += B.grass[1] * wb; g2 += B.grass[2] * wb;
            r0 += B.rock[0] * wb; r1 += B.rock[1] * wb; r2 += B.rock[2] * wb;
          }
          COL[vi * 3] = g0; COL[vi * 3 + 1] = g1; COL[vi * 3 + 2] = g2;
          ROCK[vi * 3] = r0; ROCK[vi * 3 + 1] = r1; ROCK[vi * 3 + 2] = r2;
          MISC[vi * 3] = wts[1];
          MISC[vi * 3 + 1] = wts[2];
          MISC[vi * 3 + 2] = 1 - smoothstep(CARVE - 0.5, CARVE + 5, dist);
        }
      }
      if ((j & 3) === 3) yield;
    }
    // vertices (+skirt ring)
    const { index, ring } = this.getIndex(res);
    const vcount = n * n + ring.length;
    const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3);
    const col = new Float32Array(vcount * 3), rock = new Float32Array(vcount * 3), misc = new Float32Array(vcount * 3);
    let minY = 1e9, maxY = -1e9;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const vi = j * n + i, gi = (j + 1) * gn + (i + 1);
      const h = H[gi];
      pos[vi * 3] = i * step; pos[vi * 3 + 1] = h; pos[vi * 3 + 2] = j * step;
      const hl = H[gi - 1], hr = H[gi + 1], hd = H[gi - gn], hu = H[gi + gn];
      let nx = hl - hr, ny = 2 * step, nz = hd - hu;
      const L = Math.hypot(nx, ny, nz);
      nor[vi * 3] = nx / L; nor[vi * 3 + 1] = ny / L; nor[vi * 3 + 2] = nz / L;
      if (h < minY) minY = h; if (h > maxY) maxY = h;
    }
    col.set(COL); rock.set(ROCK); misc.set(MISC);
    const skirt = res >= 64 ? 3 : res >= 32 ? 8 : 16;
    ring.forEach((v, k) => {
      const o = n * n + k;
      pos[o * 3] = pos[v * 3]; pos[o * 3 + 1] = pos[v * 3 + 1] - skirt; pos[o * 3 + 2] = pos[v * 3 + 2];
      for (let c = 0; c < 3; c++) { nor[o * 3 + c] = nor[v * 3 + c]; col[o * 3 + c] = col[v * 3 + c]; rock[o * 3 + c] = rock[v * 3 + c]; misc[o * 3 + c] = misc[v * 3 + c]; }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aRock', new THREE.BufferAttribute(rock, 3));
    geo.setAttribute('aMisc', new THREE.BufferAttribute(misc, 3));
    geo.setIndex(new THREE.BufferAttribute(vcount < 65535 ? Uint16Array.from(index.array) : index.array.slice(), 1));
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(0, minY - skirt, 0), new THREE.Vector3(TILE, maxY, TILE));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(TILE / 2, (minY + maxY) / 2, TILE / 2), Math.hypot(TILE / 2, TILE / 2, (maxY - minY) / 2 + skirt));
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.position.set(x0, 0, z0);
    mesh.receiveShadow = this.shadows;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.scene.add(mesh);
    const tile = { tx: w.tx, tz: w.tz, lod: res, mesh, objs: [], trees: false, key: 'tile' + w.tx + ',' + w.tz };
    yield;
    // vegetation
    if (w.trees) {
      this.scatter(tile, H, RD, BW, gn, step, x0, z0);
      tile.trees = true;
    }
    return tile;
  }

  scatter(tile, H, RD, BW, gn, step, x0, z0) {
    const world = this.world;
    const seed = world.seed;
    const r = rng(hash2i(tile.tx, tile.tz, seed) * 4294967296);
    const cell = 7.5 / Math.sqrt(this.treeDensity);
    const cells = Math.floor(TILE / cell);
    const per = [[], [], [], []];
    const rocks = [];
    const obstacles = [];
    const tm = world.terrain;
    const sample = (arr, lx, lz) => {
      const fx = lx / step + 1, fz = lz / step + 1;
      const i = Math.floor(fx), j = Math.floor(fz);
      const tx = fx - i, tz = fz - j;
      const a = arr[j * gn + i], b = arr[j * gn + i + 1], c = arr[(j + 1) * gn + i], d = arr[(j + 1) * gn + i + 1];
      return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
    };
    for (let cj = 0; cj < cells; cj++) for (let ci = 0; ci < cells; ci++) {
      const lx = (ci + r()) * cell, lz = (cj + r()) * cell;
      const gx = x0 + lx, gz = z0 + lz;
      const gi = (Math.round(lz / step) + 1) * gn + Math.round(lx / step) + 1;
      const b = BW[gi];
      const B = BIOMES[b];
      const rd = sample(RD, lx, lz);
      const h = sample(H, lx, lz);
      const hx = sample(H, Math.min(lx + step, TILE), lz), hz = sample(H, lx, Math.min(lz + step, TILE));
      const slope = Math.hypot(hx - h, hz - h) / step;
      const patch = tm.n2.noise(gx / 140, gz / 140) * 0.5 + 0.5;
      const rr = r(), rr2 = r();
      if (rd < CARVE + 3.5) continue;
      // rocks
      if (rr2 < B.rocks * 0.06 * this.treeDensity && h > 0.5) {
        const s = 0.5 + r() * (b === 1 ? 2.6 : 1.4);
        rocks.push([gx, h - s * 0.25, gz, s, r() * 6.28]);
        if (rd < 30 && s > 0.8) obstacles.push({ x: gx, z: gz, r: s * 0.95 });
        continue;
      }
      if (slope > 0.75 || h < 1.2) continue;
      const dens = B.trees * (0.25 + 1.2 * smoothstep(0.35, 0.75, patch));
      if (rr > dens * 0.55) continue;
      if (rd < CARVE + 6 && r() < 0.7) continue;
      const types = B.treeTypes;
      let type = types[Math.floor(r() * types.length)];
      if (b === 3 && h > 14) type = 0; // pines on coastal hills
      const s = 0.75 + r() * 0.7;
      per[type].push([gx, h - 0.15, gz, s, r() * 6.28]);
      if (rd < 40) obstacles.push({ x: gx, z: gz, r: type === 2 ? 0.45 : 0.42 * s + 0.12 });
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    per.forEach((list, type) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(this.treeGeos[type], this.mats.foliage, list.length);
      list.forEach((t, k) => {
        p.set(t[0] - x0, t[1], t[2] - z0); q.setFromAxisAngle(up, t[4]); sc.set(t[3], t[3] * (0.85 + 0.3 * ((k * 0.618) % 1)), t[3]);
        m4.compose(p, q, sc); im.setMatrixAt(k, m4);
        const v = 0.8 + 0.4 * ((k * 0.377) % 1);
        col.setRGB(v, v * (0.95 + 0.1 * ((k * 0.13) % 1)), v * 0.9); im.setColorAt(k, col);
      });
      im.position.set(x0, 0, z0);
      im.castShadow = this.shadows; im.receiveShadow = false;
      im.computeBoundingSphere();
      this.scene.add(im); tile.objs.push(im);
    });
    if (rocks.length) {
      const im = new THREE.InstancedMesh(this.rockGeo, this.mats.rock, rocks.length);
      rocks.forEach((t, k) => {
        p.set(t[0] - x0, t[1], t[2] - z0); q.setFromEuler(new THREE.Euler(t[4] * 0.3, t[4], t[4] * 0.2)); sc.set(t[3], t[3] * 0.8, t[3]);
        m4.compose(p, q, sc); im.setMatrixAt(k, m4);
      });
      im.position.set(x0, 0, z0);
      im.castShadow = this.shadows; im.receiveShadow = true;
      im.computeBoundingSphere();
      this.scene.add(im); tile.objs.push(im);
    }
    if (obstacles.length) {
      obstacles.bounds = [x0 - 3, z0 - 3, x0 + TILE + 3, z0 + TILE + 3];
      world.setObstacles(tile.key, obstacles);
    }
  }

  disposeTile(t) {
    this.scene.remove(t.mesh);
    t.mesh.geometry.dispose();
    for (const o of t.objs) { this.scene.remove(o); o.dispose && o.dispose(); }
    this.world.removeObstacles(t.key);
  }

  setShadows(on) {
    this.shadows = on;
    for (const t of this.tiles.values()) {
      t.mesh.receiveShadow = on;
      for (const o of t.objs) o.castShadow = on;
    }
  }

  stats() {
    let tris = 0; for (const t of this.tiles.values()) tris += t.mesh.geometry.index.count / 3;
    return { tiles: this.tiles.size, queue: this.queue.length, tris };
  }
}
