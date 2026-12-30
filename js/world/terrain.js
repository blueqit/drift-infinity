// Base terrain height field (before the road is carved in) and biome field.
// Pure JS: shared by the renderer, physics and Node tests.
import { Simplex, hash2i, clamp, smoothstep, lerp } from '../util.js';

export const BIOMES = [
  {
    id: 'forest', name: { en: 'Dense Forest', fa: 'جنگل انبوه' },
    grass: [0.13, 0.22, 0.07], rock: [0.32, 0.30, 0.27], snow: 0,
    trees: 1.15, treeTypes: [0, 1, 4, 5], rocks: 0.3, bushes: 1.0, ferns: 1.0, grassAmt: 0.8, curves: 'flowing', grade: 0.09,
    fog: [0.58, 0.66, 0.70],
    weather: { clear: 2, cloudy: 3, rain: 3, storm: 1, fog: 3, snow: 0.4 }, temp: 14,
    places: [['Abr Forest', 'جنگل ابر'], ['Sisangan', 'سی‌سنگان'], ['Golestan Woods', 'جنگل گلستان'], ['Nahar Khoran', 'ناهارخوران']],
  },
  {
    id: 'mountain', name: { en: 'Mountain Pass', fa: 'گردنهٔ کوهستانی' },
    grass: [0.22, 0.27, 0.13], rock: [0.40, 0.38, 0.36], snow: 1,
    trees: 0.4, treeTypes: [1, 0], rocks: 1.0, bushes: 0.35, ferns: 0.1, grassAmt: 0.55, curves: 'technical', grade: 0.11,
    fog: [0.66, 0.72, 0.80],
    weather: { clear: 2, cloudy: 3, rain: 2, storm: 1.2, fog: 1.5, snow: 4 }, temp: 2,
    places: [['Damavand', 'دماوند'], ['Dizin', 'دیزین'], ['Alamut', 'الموت'], ['Kandovan Pass', 'گردنهٔ کندوان']],
  },
  {
    id: 'desert', name: { en: 'Desert Track', fa: 'جادهٔ کویری' },
    grass: [0.66, 0.47, 0.29], rock: [0.58, 0.36, 0.22], snow: 0,
    trees: 0.14, treeTypes: [2], rocks: 0.75, bushes: 0.25, ferns: 0, grassAmt: 0.0, curves: 'fast', grade: 0.06,
    fog: [0.86, 0.74, 0.60],
    weather: { clear: 6, cloudy: 1, rain: 0.2, storm: 0.15, fog: 1.2, snow: 0 }, temp: 31,
    places: [['Mesr', 'مصر'], ['Varzaneh', 'ورزنه'], ['Shahdad', 'شهداد'], ['Maranjab', 'مرنجاب']],
  },
  {
    id: 'lake', name: { en: 'Lakeside', fa: 'کنار دریاچه' },
    grass: [0.20, 0.30, 0.11], rock: [0.52, 0.48, 0.42], snow: 0,
    trees: 0.5, treeTypes: [4, 3, 5, 1], rocks: 0.35, bushes: 0.7, ferns: 0.4, grassAmt: 0.9, curves: 'sweeping', grade: 0.06,
    fog: [0.66, 0.76, 0.84],
    weather: { clear: 3, cloudy: 3, rain: 2, storm: 0.8, fog: 2.5, snow: 0.5 }, temp: 17,
    places: [['Lake Valasht', 'دریاچهٔ ولشت'], ['Lake Gahar', 'دریاچهٔ گهر'], ['Even Lake', 'دریاچهٔ اوان'], ['Zarivar', 'زریوار']],
  },
  {
    id: 'meadow', name: { en: 'Meadows', fa: 'چمنزار' },
    grass: [0.24, 0.36, 0.11], rock: [0.36, 0.34, 0.30], snow: 0,
    trees: 0.3, treeTypes: [5, 4, 3], rocks: 0.15, bushes: 0.6, ferns: 0.15, grassAmt: 1.0, curves: 'sweeping', grade: 0.07,
    fog: [0.66, 0.74, 0.82],
    weather: { clear: 4, cloudy: 3, rain: 2, storm: 0.7, fog: 1, snow: 0.6 }, temp: 19,
    places: [['Filband', 'فیلبند'], ['Masuleh', 'ماسوله'], ['Abyaneh', 'ابیانه'], ['Lahijan', 'لاهیجان']],
  },
];
export const WATER_LEVEL = 0;
export const SEA_LEVEL = 0;

export const FOREST_ONLY = true;
const CELL = 1750; // biome cell size (m)

export class TerrainBase {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.n1 = new Simplex(seed ^ 0x1234);
    this.n2 = new Simplex(seed ^ 0xbeef);
    this.n3 = new Simplex(seed ^ 0x51ed);
    this._w = new Float64Array(BIOMES.length);
    this._ds = new Float64Array(9); this._bs = new Int32Array(9);
    this._cellCache = new Map();
  }

  // Biome weights at (x,z) -> fills this._w, returns dominant index
  biomeWeights(x, z, out = this._w) {
    out.fill(0);
    // v6.2: one world, one endless forest road (owner's choice). The other biome
    // tables stay so old saves/tests read, but the map never leaves the forest.
    if (FOREST_ONLY) { out[0] = 1; return 0; }
    // domain warp so borders are organic
    // origin sits in the middle of cell (0,0), which is always forest
    const wx = x + CELL / 2 + 380 * this.n3.noise(x / 1500, z / 1500);
    const wz = z + CELL / 2 + 380 * this.n3.noise(z / 1500 + 7.3, x / 1500 - 2.1);
    const cx = Math.floor(wx / CELL), cz = Math.floor(wz / CELL);
    let dmin = 1e18;
    const ds = this._ds, bs = this._bs;
    let nk = 0;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const gx = cx + i, gz = cz + j;
        const home = gx === 0 && gz === 0;
        const sx = (gx + (home ? 0.5 : 0.15 + 0.7 * hash2i(gx, gz, this.seed))) * CELL;
        const sz = (gz + (home ? 0.5 : 0.15 + 0.7 * hash2i(gx, gz, this.seed + 17))) * CELL;
        const ex = wx - sx, ez = wz - sz;
        const d = Math.sqrt(ex * ex + ez * ez);
        // Spawn area (origin cell) is always forest for a gentle start.
        const b = this.cellBiome(gx, gz);
        ds[nk] = d; bs[nk] = b; nk++;
        if (d < dmin) dmin = d;
      }
    }
    let sum = 0;
    for (let k = 0; k < nk; k++) {
      const w = Math.exp(-(ds[k] - dmin) / 110);
      if (w > 0.004) { out[bs[k]] += w; sum += w; }
    }
    let best = 0;
    for (let b = 0; b < out.length; b++) { out[b] /= sum; if (out[b] > out[best]) best = b; }
    return best;
  }

  // Biome of a Voronoi cell. Neighbouring cells (left / below) never share a
  // biome, so the road keeps changing scenery at irregular intervals.
  _rawBiome(x, y) { return x === 0 && y === 0 ? 0 : Math.floor(hash2i(x, y, this.seed + 91) * BIOMES.length) % BIOMES.length; }
  cellBiome(gx, gz) {
    if (gx === 0 && gz === 0) return 0;
    // memoised per cell (small integer key, no allocation on hit)
    const key = (gx + 32768) * 65536 + (gz + 32768);
    const c = this._cellCache.get(key);
    if (c !== undefined) return c;
    let b = this._rawBiome(gx, gz);
    const l = this._rawBiome(gx - 1, gz), d = this._rawBiome(gx, gz - 1);
    for (let k = 0; k < BIOMES.length && (b === l || b === d); k++) b = (b + 1 + Math.floor(hash2i(gx, gz, this.seed + 7 + k) * 2)) % BIOMES.length;
    if (this._cellCache.size > 4096) this._cellCache.clear();
    this._cellCache.set(key, b);
    return b;
  }

  // per-biome raw height
  biomeHeight(b, x, z) {
    const n1 = this.n1, n2 = this.n2;
    switch (b) {
      case 0: // forest hills
        return 28 + 34 * n1.fbm(x / 420, z / 420, 4) + 6 * n2.noise(x / 90, z / 90);
      case 1: { // mountains
        const r = n1.ridged(x / 760, z / 760, 5);
        return 40 + 190 * r * r + 22 * n2.fbm(x / 200, z / 200, 3);
      }
      case 2: { // desert dunes + mesas
        const dune = Math.abs(n2.noise(x / 160, z / 230));
        const mesa = smoothstep(0.35, 0.45, n1.noise(x / 900, z / 900)) * 45;
        return 18 + 9 * dune + 7 * n1.fbm(x / 500, z / 500, 3) + mesa;
      }
      case 3: { // lakes: wide basins below the water level, gentle shores
        const basin = smoothstep(-0.15, 0.35, n2.fbm(x / 900 + 3.3, z / 900 - 1.7, 3));
        return 9 + 14 * n1.fbm(x / 650, z / 650, 4) + 2 * n2.noise(x / 80, z / 80) - 26 * basin;
      }
      case 4: // meadows: soft rolling hills
        return 16 + 14 * n1.fbm(x / 520, z / 520, 4) + 2.5 * n2.noise(x / 120, z / 120);
      default:
        return 20;
    }
  }

  // Natural terrain height (no road) + biome weights in out
  height(x, z, out = this._w) {
    this.biomeWeights(x, z, out);
    let h = 0;
    for (let b = 0; b < out.length; b++) if (out[b] > 0.003) h += out[b] * this.biomeHeight(b, x, z);
    return h;
  }
}

export function biomeColor(weights, key) {
  const c = [0, 0, 0];
  for (let b = 0; b < BIOMES.length; b++) {
    const w = weights[b];
    if (w <= 0) continue;
    const v = BIOMES[b][key];
    c[0] += v[0] * w; c[1] += v[1] * w; c[2] += v[2] * w;
  }
  return c;
}

export { clamp, lerp };
