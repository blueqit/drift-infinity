// Base terrain height field (before the road is carved in) and biome field.
// Pure JS: shared by the renderer, physics and Node tests.
import { Simplex, hash2i, clamp, smoothstep, lerp } from '../util.js';

export const BIOMES = [
  {
    id: 'forest', name: { en: 'Pine Forest', fa: 'جنگل کاج' },
    grass: [0.16, 0.26, 0.09], rock: [0.32, 0.30, 0.27], snow: 0,
    trees: 1.0, treeTypes: [0, 1], rocks: 0.25, curves: 'flowing', grade: 0.09,
    fog: [0.62, 0.70, 0.76],
  },
  {
    id: 'mountain', name: { en: 'Mountain Pass', fa: 'گردنه کوهستانی' },
    grass: [0.24, 0.29, 0.14], rock: [0.40, 0.38, 0.36], snow: 1,
    trees: 0.35, treeTypes: [0], rocks: 1.0, curves: 'technical', grade: 0.11,
    fog: [0.66, 0.72, 0.80],
  },
  {
    id: 'desert', name: { en: 'Red Desert', fa: 'کویر سرخ' },
    grass: [0.62, 0.42, 0.26], rock: [0.55, 0.32, 0.20], snow: 0,
    trees: 0.12, treeTypes: [2], rocks: 0.7, curves: 'fast', grade: 0.06,
    fog: [0.86, 0.74, 0.62],
  },
  {
    id: 'coast', name: { en: 'Coastline', fa: 'ساحل' },
    grass: [0.30, 0.36, 0.16], rock: [0.66, 0.60, 0.48], snow: 0,
    trees: 0.35, treeTypes: [3], rocks: 0.3, curves: 'sweeping', grade: 0.07,
    fog: [0.68, 0.78, 0.86],
  },
  {
    id: 'city', name: { en: 'Neon District', fa: 'منطقه نئون' },
    grass: [0.20, 0.22, 0.18], rock: [0.30, 0.30, 0.31], snow: 0,
    trees: 0.15, treeTypes: [1], rocks: 0.0, curves: 'grid', grade: 0.05,
    fog: [0.55, 0.58, 0.66],
  },
];
export const SEA_LEVEL = 0;

const CELL = 2100; // biome cell size (m)

export class TerrainBase {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.n1 = new Simplex(seed ^ 0x1234);
    this.n2 = new Simplex(seed ^ 0xbeef);
    this.n3 = new Simplex(seed ^ 0x51ed);
    this._w = new Float64Array(BIOMES.length);
  }

  // Biome weights at (x,z) -> fills this._w, returns dominant index
  biomeWeights(x, z, out = this._w) {
    out.fill(0);
    // domain warp so borders are organic
    // origin sits in the middle of cell (0,0), which is always forest
    const wx = x + CELL / 2 + 380 * this.n3.noise(x / 1500, z / 1500);
    const wz = z + CELL / 2 + 380 * this.n3.noise(z / 1500 + 7.3, x / 1500 - 2.1);
    const cx = Math.floor(wx / CELL), cz = Math.floor(wz / CELL);
    let dmin = 1e18;
    const ds = [], bs = [];
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const gx = cx + i, gz = cz + j;
        const home = gx === 0 && gz === 0;
        const sx = (gx + (home ? 0.5 : 0.15 + 0.7 * hash2i(gx, gz, this.seed))) * CELL;
        const sz = (gz + (home ? 0.5 : 0.15 + 0.7 * hash2i(gx, gz, this.seed + 17))) * CELL;
        const d = Math.hypot(wx - sx, wz - sz);
        // Spawn area (origin cell) is always forest for a gentle start.
        let b;
        if (gx === 0 && gz === 0) b = 0;
        else b = Math.floor(hash2i(gx, gz, this.seed + 91) * BIOMES.length) % BIOMES.length;
        ds.push(d); bs.push(b);
        if (d < dmin) dmin = d;
      }
    }
    let sum = 0;
    for (let k = 0; k < ds.length; k++) {
      const w = Math.exp(-(ds[k] - dmin) / 110);
      if (w > 0.004) { out[bs[k]] += w; sum += w; }
    }
    let best = 0;
    for (let b = 0; b < out.length; b++) { out[b] /= sum; if (out[b] > out[best]) best = b; }
    return best;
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
      case 3: // coast: dips below sea level
        return 3 + 26 * n1.fbm(x / 650, z / 650, 4) + 3 * n2.noise(x / 80, z / 80);
      case 4: // city: flat plateau
        return 12 + 3 * n1.noise(x / 700, z / 700);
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
