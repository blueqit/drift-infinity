// Streaming terrain tiles (LOD rings, skirts), vegetation and rocks.
// Tiles are generated incrementally (generators) under a per-frame time budget.
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial, BUMP_GLSL, U } from './shaders.js';
import { BIOMES } from '../world/terrain.js';
import { EDGE, VERGE, HALF_W } from '../world/road.js';
import { Road } from '../world/road.js';
import { hash2i, rng, clamp, lerp, smoothstep } from '../util.js';
import { makeTreeGeometries, makeRockGeometry, makeUnderstorey, SPECIES } from './props.js';

export const TILE = 160;
const CARVE = EDGE + VERGE;

export class TerrainManager {
  constructor(scene, world, mats, shared = {}) {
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
    this.treeGeos = shared.treeGeos || makeTreeGeometries();
    this.under = shared.under || makeUnderstorey();
    this.rockGeo = shared.rockGeo || makeRockGeometry();
    this.treeHQ = 280; this.understorey = true;
    this.lqDist = 0; this.macroDist = 520;
    this.rdCache = new Map();
    this.impostors = null; // set by the game (TreeImpostors)
    this.indexCache = new Map();
    this.material = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), {
      worldVarying: true, tex: true,
      vertexPars: 'attribute vec3 aRock; attribute vec3 aMisc; attribute vec3 aMisc2; varying vec3 vRock; varying vec3 vMisc; varying vec3 vMisc2;',
      vertexMain: 'vRock = aRock; vMisc = aMisc; vMisc2 = aMisc2;',
      fragPars: 'varying vec3 vRock; varying vec3 vMisc; varying vec3 vMisc2;\n' + BUMP_GLSL,
      colorFrag: /* glsl */ `
        vec2 wp = vWPos.xz;
        vec3 wn = normalize(vWNormal);
        float slope = 1.0 - clamp(wn.y, 0.0, 1.0);
        float n1 = fbm3(wp * 0.045);
        float n2 = vnoise(wp * 0.6);
        float fwT = fwidth(wp.x);
        // ---- layers ----
        vec4 gr = texAR(tGrass, wp, 0.3, 0.071, 0.013);
        gr.rgb *= vColor.rgb / vec3(0.19, 0.29, 0.075);
        #if DI_Q >= 2
        gr.rgb = mix(gr.rgb, gr.rgb * vec3(1.25, 1.1, 0.72), smoothstep(0.6, 0.85, fbm3(wp * 0.012 + 7.0)) * 0.3); // dry patches
        #else
        gr.rgb = mix(gr.rgb, gr.rgb * vec3(1.25, 1.1, 0.72), smoothstep(0.6, 0.85, vnoise(wp * 0.012 + 7.0)) * 0.3); // v5.1 phones: one noise octave
        #endif
        #if DI_Q >= 2
        vec4 ff = gr;
        if (vMisc2.x > 0.002) ff = texAR(tForest, wp, 0.32, 0.09, 0.02);
        #else
        vec4 ff = vec4(gr.rgb * vec3(0.78, 0.86, 0.72) * (0.85 + 0.3 * n2), gr.a);
        #endif
        float forestK = vMisc2.x * smoothstep(0.35, 0.7, n1 + 0.1) * 0.75;
        ff.rgb *= vec3(0.75, 0.82, 0.7);
        float desertK = smoothstep(0.35, 0.7, vMisc.y);
        float yl = vWPos.y - uWaterLevel;
        float beach = (1.0 - smoothstep(0.5, 2.6, yl + n2 * 0.8)) * clamp(vMisc2.y * 1.6 + desertK, 0.0, 1.0);
        // v5.1: sample each layer only where it shows (sand: desert/beach, rock: slopes
        // + road gravel, forest floor, snow); the terrain shader was ~60 % of a Low
        // phone frame. Weights are ~0 where a branch is skipped, so no seams
        vec4 sa = vec4(0.72, 0.6, 0.42, 0.5);
        if (desertK + beach > 0.002) sa = texAR(tSand, wp, 0.18, 0.05, 0.01);
        sa.rgb *= (vColor.rgb / vec3(0.72, 0.6, 0.42) * 0.55 + 0.45) * vec3(0.9, 0.76, 0.6); // warm, lower albedo: bright sand otherwise clips to white
        vec4 base = mix(gr, ff, forestK);
        base = mix(base, sa, desertK);
        float rockW = smoothstep(0.28, 0.44, slope + (n1 - 0.5) * 0.18 + (1.0 - desertK) * 0.02);
        vec4 rk = vec4(0.43, 0.42, 0.4, 0.5);
        if (rockW + vMisc.z > 0.002) rk = triplanar(tRock, vWPos, wn, 0.11);
        rk.rgb *= vRock / vec3(0.43, 0.42, 0.4);
        vec4 col = mix(base, rk, rockW);
        // beaches + lake shore
        #if DI_Q >= 2
        vec4 sand2 = sa;
        if (beach > 0.002) sand2 = texAR(tSand, wp, 0.25, 0.06, 0.02);
        #else
        vec4 sand2 = sa;
        #endif
        col = mix(col, sand2, beach * (1.0 - rockW * 0.6));
        // gravel close to the road
        #if DI_Q >= 2
        vec4 gv = rk;
        if (vMisc.z > 0.002) gv = texAR(tGravel, wp, 0.55, 0.2, 0.05);
        #else
        vec4 gv = vec4(rk.rgb * (0.8 + 0.4 * n2), rk.a);
        #endif
        col = mix(col, gv * vec4(0.9, 0.88, 0.85, 1.0), vMisc.z * (0.55 + 0.45 * n2));
        // underwater: darker, green-blue with depth
        float under = smoothstep(0.05, -2.5, yl);
        col.rgb = mix(col.rgb, col.rgb * vec3(0.35, 0.48, 0.45), under);
        col.rgb *= mix(1.0, 0.62, smoothstep(0.35, -0.05, yl) * (1.0 - under)); // wet band at the waterline
        // meadow flowers (close range only)
        #if DI_Q > 0
        if (fwT < 0.08) {
          vec2 fc = floor(wp * 3.0);
          float fh = dhash12(fc);
          float fl = step(0.985 - 0.03 * vMisc2.z, fh) * smoothstep(0.32, 0.12, length(fract(wp * 3.0) - 0.5)) * (1.0 - rockW) * (1.0 - desertK) * (1.0 - forestK * 0.7);
          vec3 fcol = fh > 0.997 ? vec3(0.9, 0.85, 0.2) : fh > 0.993 ? vec3(0.85, 0.15, 0.12) : fh > 0.99 ? vec3(0.55, 0.35, 0.85) : vec3(0.92);
          col.rgb = mix(col.rgb, fcol, fl * vMisc2.z * (1.0 - smoothstep(0.03, 0.08, fwT)));
        }
        #endif
        // snow: mountain caps + accumulated weather snow on flat ground
        #if DI_Q >= 2
        vec4 sn = vec4(0.8, 0.84, 0.9, 0.5);
        if (vMisc.x + uSnowCover > 0.001) sn = texAR(tSnow, wp, 0.2, 0.06, 0.02);
        #else
        vec4 sn = vec4(vec3(0.8, 0.84, 0.9) * (0.92 + 0.08 * n2), 0.5);
        #endif
        float cap = 0.0;
        if (vMisc.x > 0.001) cap = vMisc.x * smoothstep(95.0, 140.0, vWPos.y + (n1 - 0.5) * 50.0) * (1.0 - smoothstep(0.3, 0.55, slope + (fbm3(wp * 0.02 + 3.0) - 0.5) * 0.35)); // rock shows through on steeper, streaky ground
        float weatherSnow = uSnowCover * smoothstep(0.55, 0.25, slope + (n2 - 0.5) * 0.25) * (1.0 - under);
        float tSnow = clamp(max(cap, weatherSnow * (0.75 + 0.25 * n1)), 0.0, 1.0);
        sn.rgb *= 0.86 + 0.14 * n1; // large-scale shading so snowfields are not flat white
        col = mix(col, sn, tSnow);
        // rain-darkened ground
        col.rgb *= 1.0 - uWet * 0.28 * (1.0 - tSnow) * (1.0 - desertK * 0.5);
        // shore foam
        #if DI_Q > 0
        float foamLine = 1.0 - smoothstep(0.0, 0.18, abs(yl - 0.06 - 0.06 * sin(uTime * 1.3 + wp.x * 0.25 + wp.y * 0.18)));
        col.rgb = mix(col.rgb, vec3(0.85, 0.9, 0.92), foamLine * 0.7 * smoothstep(0.3, 0.7, vnoise(wp * 1.5 + uTime * 0.2)) * (1.0 - tSnow));
        #endif
        diffuseColor.rgb = col.rgb;
        float tH = col.a; float tRockW = rockW;
      `,
      roughFrag: `roughnessFactor = mix(0.96, 0.82, tRockW); roughnessFactor = mix(roughnessFactor, 0.5, tSnow); roughnessFactor = mix(roughnessFactor, 0.55, uWet * (1.0 - tSnow));`,
      normalFrag: `
        if (uDetail > 0.7) {
          float bfw = fwidth(vWPos.x);
          float bh = tH * (1.0 - smoothstep(0.15, 1.2, bfw)) * uDetail;
          normal = perturbN(-vViewPosition, normal, bh, 0.35 + 0.4 * tRockW * (1.0 - tSnow));
        }
        #if DI_Q > 0
        // v5: rock cracks from the rock normal map (one tap, dominant-axis projection)
        if (tRockW * (1.0 - tSnow) > 0.08) {
          vec3 an = abs(wn);
          vec2 ruv = (an.x > an.z ? vWPos.zy : vWPos.xy) * 0.11;
          if (an.y > max(an.x, an.z)) ruv = vWPos.xz * 0.11;
          vec3 rn = unpackN(texture2D(tRockN, ruv), 1.6);
          float rk2 = tRockW * (1.0 - tSnow) * (1.0 - smoothstep(0.2, 1.5, fwidth(vWPos.x)));
          normal = normalize(mix(normal, nmap(normal, vViewPosition, ruv, rn), rk2));
        }
        #endif
      `,
    }, 'terrain');
    this.material.userData.terrain = true;
  }

  setQuality(q) {
    this.treeHQ = q.treeHQ ?? 280;
    this.lqDist = q.lqDist ?? 0;
    this.macroDist = q.macroDist ?? 520;
    this.understorey = q.understorey ?? true;
    this.drawDist = q.drawDist;
    this.treeDist = q.treeDist;
    this.treeDensity = q.treeDensity;
    this.shadows = q.shadows;
  }

  // mesh resolution by distance; lighter on low-detail presets (phones)
  lodFor(d) {
    const lite = (U.uDetail.value ?? 1) < 0.8;
    if (d < (lite ? 180 : 280)) return lite ? 48 : 64;
    if (d < 600) return lite ? 24 : 32;
    return lite ? 12 : 16;
  }

  // Distance from a tile (square x0,z0,size) to the nearest road sample, capped
  // at 400 m. The car can never leave the road (road-edge walls), so terrain far
  // from the road is only scenery: it gets coarser meshes and impostor trees.
  roadDist(x0, z0, size) {
    const road = this.world.road, key = x0 + ',' + z0 + ',' + size;
    const c = this.rdCache.get(key);
    if (c && (c.d < 400 || c.n === road.nReady)) return c.d;
    const R = 400;
    const cand = road.samplesNear(x0 + size / 2, z0 + size / 2, size * 0.71 + R, this._rdTmp || (this._rdTmp = []));
    let best = R;
    for (let k = 0; k < cand.length; k += 3) {
      const i = cand[k];
      if (i >= road.nReady || i < road.b) continue;
      const x = road.x[i - road.b], z = road.z[i - road.b];
      const dx = Math.max(x0 - x, 0, x - (x0 + size)), dz = Math.max(z0 - z, 0, z - (z0 + size));
      const d = Math.hypot(dx, dz);
      if (d < best) best = d;
    }
    cand.length = 0;
    this.rdCache.set(key, { d: best, n: road.nReady, x0, z0, s: size });
    return best;
  }

  // vegetation band for a tile at camera distance d: hq (textured trees),
  // lq (low-poly trees, Low preset only), imp (impostor quads) or none
  bandFor(d) {
    if (d >= this.treeDist) return 'none';
    if (d < this.treeHQ) return 'hq';
    if (d < this.lqDist) return 'lq';
    return 'imp';
  }

  // Build or refresh the tile set around (cx, cz). Tiles nearer than macroDist
  // are 160 m; beyond it 2x2 tiles merge into one 320 m macro tile (one draw
  // call, one impostor batch). Work is time-sliced (budgetMs per call) and
  // ordered nearest-first with tiles ahead of the car (dirX, dirZ) preferred.
  // Returns true when everything wanted is built.
  update(cx, cz, budgetMs, force = false, dirX = 0, dirZ = 0) {
    const D = this.drawDist;
    const near = Math.min(this.macroDist, D * 0.7);
    const M = TILE * 2;
    const R = Math.ceil(D / M) + 1;
    const mx0 = Math.floor(cx / M), mz0 = Math.floor(cz / M);
    const want = this._want || (this._want = new Map());
    want.clear();
    const add = (tx, tz, size, d) => {
      const x0 = tx * TILE, z0 = tz * TILE;
      const rd = this.roadDist(x0, z0, size);
      let lod = this.lodFor(d) * (size / TILE);
      if (rd > 220) lod = Math.max(8, lod / 4); else if (rd > 70) lod = Math.max(8, lod / 2);
      lod = Math.min(lod, 64);
      const k = (size > TILE ? 'M' : '') + tx + ',' + tz;
      // prefer tiles ahead of the car
      const mx = x0 + size / 2 - cx, mz = z0 + size / 2 - cz, ml = Math.hypot(mx, mz) || 1;
      const ahead = (mx * dirX + mz * dirZ) / ml;
      want.set(k, { k, tx, tz, size, lod, d, rd, band: this.bandFor(d), pr: d * (1 - 0.35 * ahead) });
    };
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const mx = mx0 + i, mz = mz0 + j;
      const dM = Math.max(0, Math.hypot((mx + 0.5) * M - cx, (mz + 0.5) * M - cz) - M * 0.71);
      if (dM > D) continue;
      if (dM > near) { add(mx * 2, mz * 2, M, dM); continue; }
      for (let q = 0; q < 4; q++) {
        const tx = mx * 2 + (q & 1), tz = mz * 2 + (q >> 1);
        const d = Math.max(0, Math.hypot((tx + 0.5) * TILE - cx, (tz + 0.5) * TILE - cz) - TILE * 0.71);
        if (d > D) continue;
        add(tx, tz, TILE, d);
      }
    }
    // drop tiles no longer wanted (a macro tile stays until its children are
    // built and vice versa, so no holes open while streaming)
    for (const [k, t] of this.tiles) {
      if (want.has(k)) continue;
      if (!this.coveredByBuilt(t, want)) continue;
      this.disposeTile(t); this.tiles.delete(k);
    }
    if (this.rdCache.size > 4000) { for (const k of this.rdCache.keys()) { this.rdCache.delete(k); if (this.rdCache.size < 2000) break; } }
    // queue builds: new tiles / LOD changes (full) or a new vegetation band (veg only)
    const todo = [];
    for (const w of want.values()) {
      const t = this.tiles.get(w.k);
      if (!t || t.lod !== w.lod || t.dirty) { w.job = 'full'; todo.push(w); } else if (t.band !== w.band) { w.job = 'veg'; todo.push(w); }
    }
    todo.sort((a, b) => a.pr - b.pr);
    this.queue = todo;
    const t0 = performance.now();
    while (performance.now() - t0 < budgetMs || force) {
      if (!this.active) {
        const w = this.queue.shift();
        if (!w) break;
        const old = this.tiles.get(w.k);
        this.active = { w, gen: w.job === 'veg' && old ? this.rebuildVeg(old, w) : this.buildTile(w) };
      }
      const res = this.active.gen.next();
      if (res.done) {
        const w = this.active.w;
        const old = this.tiles.get(w.k);
        if (res.value && res.value !== old) { if (old) this.disposeTile(old); this.tiles.set(w.k, res.value); }
        this.active = null;
      }
    }
    return !this.active && this.queue.length === 0;
  }

  // is the area of tile t (no longer wanted) fully covered by built wanted tiles?
  coveredByBuilt(t, want) {
    if (t.size > TILE) {
      // macro -> its four children (or the macro is simply out of range)
      let need = 0, have = 0;
      for (let q = 0; q < 4; q++) { const k = (t.tx + (q & 1)) + ',' + (t.tz + (q >> 1)); if (want.has(k)) { need++; if (this.tiles.has(k)) have++; } }
      return have === need;
    }
    const mk = 'M' + (t.tx - (((t.tx % 2) + 2) % 2)) + ',' + (t.tz - (((t.tz % 2) + 2) % 2));
    if (want.has(mk)) return this.tiles.has(mk);
    return true;
  }

  markDirtyNear(x0, z0, x1, z1) {
    for (const t of this.tiles.values()) {
      const bx = t.tx * TILE, bz = t.tz * TILE, S = t.size || TILE;
      if (bx + S + 160 < x0 || bx - 160 > x1 || bz + S + 160 < z0 || bz - 160 > z1) continue;
      t.dirty = true;
    }
    // road distances near the new road are stale
    for (const [k, c] of this.rdCache) if (c.d < 400 && c.x0 !== undefined && !(c.x0 + c.s + 420 < x0 || c.x0 - 420 > x1 || c.z0 + c.s + 420 < z0 || c.z0 - 420 > z1)) this.rdCache.delete(k);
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
    const SZ = w.size || TILE;
    const res = w.lod, n = res + 1, step = SZ / res;
    const x0 = w.tx * TILE, z0 = w.tz * TILE;
    // gather road samples near this tile (none needed when the road is far away)
    const margin = 150;
    const cand = w.rd > 145 ? [] : road.samplesNear(x0 + SZ / 2, z0 + SZ / 2, SZ * 0.71 + margin, []).filter((i) => i < road.nReady - 1 && i >= road.b);
    cand.sort((a, b) => a - b);
    // grid with 1-cell border for normals
    const gn = n + 2;
    const H = new Float32Array(gn * gn);
    const RD = new Float32Array(gn * gn); // distance to road
    const BW = new Uint8Array(gn * gn); // dominant biome
    const COL = new Float32Array(n * n * 3), ROCK = new Float32Array(n * n * 3), MISC = new Float32Array(n * n * 3), MISC2 = new Float32Array(n * n * 3);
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
            const dx = road.x[(k) - road.b] - x, dz = road.z[(k) - road.b] - z;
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
          MISC2[vi * 3] = wts[0]; MISC2[vi * 3 + 1] = wts[3]; MISC2[vi * 3 + 2] = wts[4];
        }
      }
      if ((j & 3) === 3) yield;
    }
    // vertices (+skirt ring)
    const { index, ring } = this.getIndex(res);
    const vcount = n * n + ring.length;
    const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3);
    const col = new Float32Array(vcount * 3), rock = new Float32Array(vcount * 3), misc = new Float32Array(vcount * 3), misc2 = new Float32Array(vcount * 3);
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
    col.set(COL); rock.set(ROCK); misc.set(MISC); misc2.set(MISC2);
    const skirt = res >= 64 ? 3 : res >= 32 ? 8 : 16;
    ring.forEach((v, k) => {
      const o = n * n + k;
      pos[o * 3] = pos[v * 3]; pos[o * 3 + 1] = pos[v * 3 + 1] - skirt; pos[o * 3 + 2] = pos[v * 3 + 2];
      for (let c = 0; c < 3; c++) { nor[o * 3 + c] = nor[v * 3 + c]; col[o * 3 + c] = col[v * 3 + c]; rock[o * 3 + c] = rock[v * 3 + c]; misc[o * 3 + c] = misc[v * 3 + c]; misc2[o * 3 + c] = misc2[v * 3 + c]; }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aRock', new THREE.BufferAttribute(rock, 3));
    geo.setAttribute('aMisc', new THREE.BufferAttribute(misc, 3));
    geo.setAttribute('aMisc2', new THREE.BufferAttribute(misc2, 3));
    geo.setIndex(new THREE.BufferAttribute(vcount < 65535 ? Uint16Array.from(index.array) : index.array.slice(), 1));
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(0, minY - skirt, 0), new THREE.Vector3(SZ, maxY, SZ));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(SZ / 2, (minY + maxY) / 2, SZ / 2), Math.hypot(SZ / 2, SZ / 2, (maxY - minY) / 2 + skirt));
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.position.set(x0, 0, z0);
    mesh.receiveShadow = this.shadows;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.scene.add(mesh);
    const tile = { tx: w.tx, tz: w.tz, size: SZ, lod: res, mesh, objs: [], band: 'none', key: 'tile' + w.k, grid: { H, RD, BW, gn, step, x0, z0 } };
    mesh.layers.enable(2); // terrain layer (grass height map)
    // only far macro tiles render on their own; near tiles are seen in the shadow
    // pass only when the shadow box reaches them (no shadow casting off-road)
    yield;
    // vegetation
    if (w.band !== 'none') { yield* this.scatter(tile, w.band); }
    tile.band = w.band;
    return tile;
  }

  // vegetation only (band changed): the terrain mesh stays
  *rebuildVeg(tile, w) {
    for (const o of tile.objs) { this.scene.remove(o); o.dispose && o.dispose(); if (o.userData.ownGeo) o.geometry.dispose(); }
    tile.objs = [];
    yield;
    if (w.band !== 'none') yield* this.scatter(tile, w.band);
    tile.band = w.band;
    return tile;
  }

  // Vegetation for a tile. band: hq (bark + leaf-card trees, understorey, rocks
  // with shadows), lq (low-poly trees, Low preset near band) or imp (one
  // impostor batch for every species + big rocks only). No collision: the car
  // can never reach anything beyond the road-edge walls.
  *scatter(tile, band) {
    const { H, RD, BW, gn, step, x0, z0 } = tile.grid;
    const SZ = tile.size || TILE;
    const hq = band === 'hq', imp = band === 'imp';
    const world = this.world;
    const seed = world.seed;
    // per-160 m cell streams so a macro tile places the same trees its children did
    const per = SPECIES.map(() => []);
    const rocks = [], bushes = [], ferns = [], imps = [];
    const tm = world.terrain;
    const cell = 7.0 / Math.sqrt(this.treeDensity);
    const cells = Math.floor(TILE / cell);
    const sample = (arr, lx, lz) => {
      const fx = lx / step + 1, fz = lz / step + 1;
      const i = Math.min(Math.floor(fx), gn - 2), j = Math.min(Math.floor(fz), gn - 2);
      const tx = fx - i, tz = fz - j;
      const a = arr[j * gn + i], b = arr[j * gn + i + 1], c = arr[(j + 1) * gn + i], d = arr[(j + 1) * gn + i + 1];
      return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
    };
    const subs = SZ / TILE;
    for (let sj = 0; sj < subs; sj++) for (let si = 0; si < subs; si++) {
      const r = rng(hash2i(tile.tx + si, tile.tz + sj, seed) * 4294967296);
      const ox = si * TILE, oz = sj * TILE;
      for (let cj = 0; cj < cells; cj++) for (let ci = 0; ci < cells; ci++) {
        const lx = ox + (ci + r()) * cell, lz = oz + (cj + r()) * cell;
        const gx = x0 + lx, gz = z0 + lz;
        const gi = (Math.min(Math.round(lz / step), gn - 3) + 1) * gn + Math.min(Math.round(lx / step), gn - 3) + 1;
        const b = BW[gi];
        const B = BIOMES[b];
        const rd = sample(RD, lx, lz);
        const h = sample(H, lx, lz);
        const hx = sample(H, Math.min(lx + step, SZ), lz), hz = sample(H, lx, Math.min(lz + step, SZ));
        const slope = Math.hypot(hx - h, hz - h) / step;
        const patch = tm.n2.noise(gx / 140, gz / 140) * 0.5 + 0.5;
        const rr = r(), rr2 = r(), rr3 = r();
        if (rd < CARVE + 2.5 || h < 0.4) continue;
        // rocks (far tiles keep only the big ones)
        if (rr2 < B.rocks * 0.07 * this.treeDensity) {
          const s = 0.45 + Math.pow(r(), 2) * (b === 1 ? 3.4 : 1.6);
          const ry = r() * 6.28;
          if (!imp || s > 1.3) rocks.push([gx, h - s * 0.22, gz, s, ry]);
          continue;
        }
        // understorey (HQ tiles only)
        if (hq && this.understorey && rd > CARVE + 3 && slope < 0.8) {
          if (rr3 < B.bushes * 0.35) bushes.push([gx + (r() - 0.5) * 3, h - 0.1, gz + (r() - 0.5) * 3, 0.7 + r() * 0.9, r() * 6.28]);
          if (rr3 > 1 - B.ferns * 0.45) for (let k = 0; k < 3; k++) ferns.push([gx + (r() - 0.5) * 5, h - 0.05, gz + (r() - 0.5) * 5, 0.6 + r() * 0.7, r() * 6.28]);
        }
        if (slope > 0.75 || h < 1.2) continue;
        const dens = B.trees * (0.25 + 1.2 * smoothstep(0.35, 0.75, patch));
        if (rr > dens * 0.55) continue;
        if (rd < CARVE + 6 && r() < 0.7) continue;
        const types = B.treeTypes;
        let type = types[Math.floor(r() * types.length)];
        if (b === 1 && h > 95) type = 1; // spruce at the tree line
        const s = 0.7 + r() * 0.65;
        const yaw = r() * 6.28;
        if (imp) {
          const k = imps.length;
          const v = 0.8 + 0.4 * ((k * 0.377) % 1);
          let c = [v, v * (0.95 + 0.1 * ((k * 0.13) % 1)), v * 0.9];
          if (SPECIES[type].bark && (b === 0 || b === 3) && ((k * 0.731) % 1) < 0.16 && type !== 0 && type !== 1) c = [1.35, 0.85, 0.32];
          // the HQ trees are squashed per instance; average it
          imps.push([gx, h - 0.15, gz, s, yaw, b, type, c[0], c[1], c[2]]);
        } else per[type].push([gx, h - 0.15, gz, s, yaw, b]);
      }
      yield;
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    const M = this.mats;
    const shadowsHere = this.shadows && hq;
    const inst = (geo, mat, list, opt = {}) => {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((t, k) => {
        p.set(t[0] - x0, t[1], t[2] - z0); q.setFromAxisAngle(up, t[4]);
        const sy = opt.squash ? t[3] * (0.85 + 0.3 * ((k * 0.618) % 1)) : t[3];
        sc.set(t[3], sy, t[3]);
        m4.compose(p, q, sc); im.setMatrixAt(k, m4);
        if (opt.tint) { opt.tint(col, t, k); im.setColorAt(k, col); }
      });
      im.position.set(x0, 0, z0);
      im.castShadow = shadowsHere && !opt.noShadow; im.receiveShadow = !!opt.receive && this.shadows;
      if (opt.depth) im.customDepthMaterial = opt.depth;
      im.userData.noShadow = !!opt.noShadow || !hq;
      im.computeBoundingSphere();
      this.scene.add(im); tile.objs.push(im);
      return im;
    };
    const leafTint = (c, t, k) => {
      const v = 0.82 + 0.36 * ((k * 0.377) % 1);
      c.setRGB(v, v * (0.95 + 0.1 * ((k * 0.13) % 1)), v * 0.9);
      // a few autumn-coloured broadleaves in the forest and by the lakes
      if ((t[5] === 0 || t[5] === 3) && ((k * 0.731) % 1) < 0.16) c.setRGB(1.35, 0.85, 0.32);
    };
    if (imp && imps.length && this.impostors) {
      const im = this.impostors.makeInstances(imps, x0, z0);
      im.userData.ownGeo = true;
      this.scene.add(im); tile.objs.push(im);
    }
    per.forEach((list, type) => {
      if (!list.length) return;
      if (hq && this.treeGeos.hq[type].leaves) {
        const g = this.treeGeos.hq[type];
        inst(g.bark, SPECIES[type].bark === 'birch' ? M.birch : M.bark, list, { squash: true, tint: (c) => c.setRGB(1, 1, 1) });
        inst(g.leaves, M.leaves, list, { squash: true, tint: leafTint, depth: M.leafDepth });
      } else {
        inst(hq ? this.treeGeos.hq[type].solid || this.treeGeos.lq[type] : this.treeGeos.lq[type], M.foliage, list, { squash: true, tint: (c, t, k) => { const v = 0.8 + 0.4 * ((k * 0.377) % 1); c.setRGB(v, v * (0.95 + 0.1 * ((k * 0.13) % 1)), v * 0.9); } });
      }
    });
    if (bushes.length) inst(this.under.bush, M.leaves, bushes, { tint: leafTint, depth: M.leafDepth });
    if (ferns.length) inst(this.under.fern, M.leaves, ferns, { tint: (c, t, k) => c.setRGB(0.85 + 0.3 * ((k * 0.41) % 1), 1, 0.85), noShadow: true });
    if (rocks.length) {
      const im = new THREE.InstancedMesh(this.rockGeo, M.rock, rocks.length);
      const e = new THREE.Euler();
      rocks.forEach((t, k) => {
        p.set(t[0] - x0, t[1], t[2] - z0); q.setFromEuler(e.set(t[4] * 0.3, t[4], t[4] * 0.2)); sc.set(t[3], t[3] * 0.8, t[3]);
        m4.compose(p, q, sc); im.setMatrixAt(k, m4);
      });
      im.position.set(x0, 0, z0);
      im.castShadow = shadowsHere; im.receiveShadow = this.shadows && hq;
      im.userData.noShadow = !hq;
      im.computeBoundingSphere();
      this.scene.add(im); tile.objs.push(im);
    }
  }

  disposeTile(t) {
    this.scene.remove(t.mesh);
    t.mesh.geometry.dispose();
    for (const o of t.objs) { this.scene.remove(o); o.dispose && o.dispose(); if (o.userData.ownGeo) o.geometry.dispose(); }
    t.objs.length = 0; t.grid = null;
  }

  setShadows(on) {
    this.shadows = on;
    for (const t of this.tiles.values()) {
      t.mesh.receiveShadow = on;
      for (const o of t.objs) { o.castShadow = on && !o.userData.noShadow; o.receiveShadow = on && !o.userData.noShadow && !o.userData.ownGeo; }
    }
  }

  stats() {
    let tris = 0; for (const t of this.tiles.values()) tris += t.mesh.geometry.index.count / 3;
    return { tiles: this.tiles.size, queue: this.queue.length, tris };
  }
}
