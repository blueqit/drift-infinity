// World: road + terrain combined. Answers ground queries for physics and
// final terrain heights (road carved in) for the mesh builder. Pure JS.
import { TerrainBase, BIOMES } from './terrain.js';
import { Road, DS, HALF_W, SHOULDER, EDGE, VERGE, RAIL_OFF, WALL_OFF } from './road.js';
import { clamp, lerp, smoothstep } from '../util.js';

export const SURF = { ASPHALT: 0, GRAVEL: 1, GRASS: 2, SAND: 3, ROCK: 4, DIRT: 5 };
export const SURF_NAMES = ['asphalt', 'gravel', 'grass', 'sand', 'rock', 'dirt'];
// Friction coefficients per surface: dry, fully wet, fully snow-covered.
export const SURF_GRIP = [1.0, 0.72, 0.6, 0.55, 0.7, 0.76];
export const SURF_GRIP_WET = [0.74, 0.64, 0.44, 0.6, 0.52, 0.56];
export const SURF_GRIP_SNOW = [0.4, 0.42, 0.36, 0.4, 0.36, 0.42];
export const SURF_ROLL = [0.012, 0.03, 0.05, 0.07, 0.03, 0.022];

// grip table for a weather state: wet (0..1 water film), snow (0..1 cover)
export function gripFor(wet, snow) {
  const out = [];
  for (let i = 0; i < SURF_GRIP.length; i++) {
    const g = SURF_GRIP[i] + (SURF_GRIP_WET[i] - SURF_GRIP[i]) * clamp(wet, 0, 1);
    out.push(g + (SURF_GRIP_SNOW[i] - g) * clamp(snow, 0, 1));
  }
  return out;
}

const CARVE = EDGE + VERGE; // terrain sits under the road inside this

export class World {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.terrain = new TerrainBase(this.seed);
    this.road = new Road(this.seed, this.terrain);
    this._fr = {};
    this._nr = {};
    this._nx = {};
    this._nz = {};
    this._w = new Float64Array(BIOMES.length);
    this.obstacles = new Map(); // key -> array of {x,z,r}
    this.surfGrip = SURF_GRIP.slice();
    this.surfRoll = SURF_ROLL.slice();
    this.wet = 0; this.snow = 0;
    this.railOffset = RAIL_OFF;
    this.wallOffset = WALL_OFF; // invisible road-edge wall (delineator line) where there is no guardrail
  }

  // weather -> tyre grip / rolling resistance on every surface
  setWeather(wet, snow) {
    this.wet = wet; this.snow = snow;
    this.surfGrip = gripFor(wet, snow);
    this.surfRoll = SURF_ROLL.map((r) => r + 0.02 * clamp(snow, 0, 1));
  }

  ensureRoad(sAhead, maxSteps) {
    return this.road.ensure(Math.ceil(sAhead / DS), maxSteps);
  }

  // Terrain height with road carving. `near` (optional) gives nearest-road
  // info {f, lateral, dist}; otherwise computed.
  heightAt(x, z, near) {
    const road = this.road;
    const base = this.terrain.height(x, z, this._w);
    if (!near) near = road.nearest(x, z, -1, this._nr);
    const d = near.dist;
    if (d > 140 || road.nReady < 2) return base;
    const fr = road.frameAt(near.f, this._fr);
    const l = clamp(near.lateral, -CARVE, CARVE);
    const edgeY = fr.y + Road.profile(l, fr.bank);
    if (d <= CARVE) return edgeY - 0.55;
    const F = clamp(Math.abs(base - edgeY) * 1.35, 10, 75);
    const t = smoothstep(CARVE, CARVE + F, d);
    return lerp(edgeY - 0.55, base, t);
  }

  // Surface query for a wheel. hint: fractional road index (or -1).
  // Returns {h, nx, ny, nz, surf, f, lateral, onRoad}
  ground(x, z, hint, o = {}) {
    const road = this.road;
    const nr = road.nearest(x, z, hint, this._nr);
    o.f = nr.f; o.lateral = nr.lateral; o.dist = nr.dist;
    const al = Math.abs(nr.lateral);
    if (al <= CARVE && nr.dist <= CARVE + 0.01) {
      const fr = road.frameAt(nr.f, this._fr);
      o.h = fr.y + Road.profile(nr.lateral, fr.bank);
      // normal: along-road slope (grade) + cross slope
      const eps = 0.25;
      const dyl = (Road.profile(nr.lateral + eps, fr.bank) - Road.profile(nr.lateral - eps, fr.bank)) / (2 * eps);
      // tangent t = f + grade*up ; side s = r + dyl*up ; n = s x t (pointing up)
      const tx = fr.fx, ty = fr.grade, tz = fr.fz;
      const sx = fr.rx, sy = dyl, sz = fr.rz;
      let nx = sy * tz - sz * ty, ny = sz * tx - sx * tz, nz = sx * ty - sy * tx;
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const L = Math.hypot(nx, ny, nz);
      o.nx = nx / L; o.ny = ny / L; o.nz = nz / L;
      o.surf = al <= HALF_W + 0.1 ? (fr.dirt > 0.5 ? SURF.DIRT : SURF.ASPHALT) : SURF.GRAVEL;
      o.onRoad = al <= HALF_W + 0.1;
      o.y0 = fr.y;
      return o;
    }
    const e = 0.6;
    const h = this.heightAt(x, z, nr);
    const f0 = nr.f;
    const hx = this.heightAt(x + e, z, road.nearest(x + e, z, f0, this._nx));
    const hz = this.heightAt(x, z + e, road.nearest(x, z + e, f0, this._nz));
    let nx = -(hx - h) / e, ny = 1, nz = -(hz - h) / e;
    const L = Math.hypot(nx, ny, nz);
    o.h = h; o.nx = nx / L; o.ny = ny / L; o.nz = nz / L;
    // biome-dependent offroad surface
    this.terrain.biomeWeights(x, z, this._w);
    const steep = ny / L < 0.8;
    o.surf = steep ? SURF.ROCK : this._w[2] > 0.5 || (this._w[3] > 0.4 && h < 1.6) ? SURF.SAND : al < EDGE + VERGE + 1.5 ? SURF.GRAVEL : SURF.GRASS;
    o.onRoad = false;
    return o;
  }

  // guardrail at road index i on side (-1 left, +1 right)?
  railAt(f, side) {
    const i = Math.round(f);
    if (i < 0 || i >= this.road.nReady) return false;
    return side < 0 ? !!this.road.railL[(i) - this.road.b] : !!this.road.railR[(i) - this.road.b];
  }

  // Obstacles (trees, poles, rocks, buildings) registered by the prop builder
  setObstacles(key, list) { if (list && list.length) this.obstacles.set(key, list); }
  removeObstacles(key) { this.obstacles.delete(key); }
  obstaclesNear(x, z, r, out = []) {
    for (const list of this.obstacles.values()) {
      const b = list.bounds;
      if (b && (x < b[0] - r || x > b[2] + r || z < b[1] - r || z > b[3] + r)) continue;
      for (const ob of list) {
        const dx = ob.x - x, dz = ob.z - z;
        const rr = r + ob.r;
        if (dx * dx + dz * dz < rr * rr) out.push(ob);
      }
    }
    return out;
  }

  biomeAtRoad(f) {
    const i = clamp(Math.round(f), 0, this.road.nReady - 1);
    return this.road.biome[(i) - this.road.b] | 0;
  }
}

export { DS, HALF_W, SHOULDER, EDGE, VERGE, RAIL_OFF, WALL_OFF };
