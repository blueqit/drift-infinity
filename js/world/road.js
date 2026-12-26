// Endless procedural road. Generated sequentially from a seed in 2 m samples:
// curvature plan (clothoid ramps, arcs, hairpins, straights) -> XZ -> heights
// (smoothed terrain, grade-limited) -> banking -> guardrail flags.
// Pure JS (no three.js).
import { rng, clamp, lerp, smoothstep, wrapAngle } from '../util.js';
import { BIOMES } from './terrain.js';

export const DS = 2; // metres per sample
export const HALF_W = 5.6; // asphalt half width
export const SHOULDER = 1.6; // gravel shoulder width
export const VERGE = 2.2; // sloped verge beyond shoulder (part of road mesh)
export const EDGE = HALF_W + SHOULDER; // outer edge of drivable flat surface
export const RAIL_OFF = EDGE + 0.55; // guardrail lateral offset
export const WALL_OFF = EDGE + 1.0; // invisible road-edge wall (delineator line) where there is no guardrail
const HCELL = 48;
const SMOOTH1 = 40, SMOOTH2 = 12, FLAG_LAG = 10;

export class Road {
  constructor(seed, terrain) {
    this.seed = seed >>> 0;
    this.terrain = terrain;
    this.rand = rng(seed ^ 0x9e3779b9);
    this.x = []; this.z = []; this.h = []; this.k = [];
    this.raw = []; this.yc = []; this.y = []; this.bank = []; this.grade = [];
    this.railL = []; this.railR = []; this.railRawL = []; this.railRawR = [];
    this.biome = [];
    this.desertW = []; this.dirt = []; this.lakeW = [];
    this.nClamp = 0; this.nFinal = 0; this.nReady = 0;
    this.b = 0; // global index of the first stored sample (older ones are trimmed)
    this.hash = new Map();
    this.segQueue = [];
    this.curK = 0;
    this.baseHeading = this.rand() * Math.PI * 2;
    this.pairPending = null;
    this.w = new Float64Array(BIOMES.length);
    // start: a straight run-up
    this.x.push(0); this.z.push(0); this.h.push(this.baseHeading); this.k.push(0);
    this._pushRaw(0);
    this._hashInsert(0);
    this.segQueue.push({ n: 200, k0: 0, k1: 0 }); // 400 m of straight
  }

  get length() { return this.nReady; }

  targetHeading(i) {
    // Slowly meandering global direction keeps the road progressing away
    // from where it has been (prevents self-intersection).
    const s = i * DS;
    const n = this.terrain.n3.noise(s / 4200 + 11.1, 3.7);
    return this.baseHeading + 0.6 * n;
  }

  _hashKey(cx, cz) { return cx * 1000003 + cz; }
  _hashInsert(i) {
    const key = this._hashKey(Math.floor(this.x[(i) - this.b] / HCELL), Math.floor(this.z[(i) - this.b] / HCELL));
    let a = this.hash.get(key);
    if (!a) { a = []; this.hash.set(key, a); }
    a.push(i);
  }
  // indices of samples within r of (x,z) (approx via cells)
  samplesNear(x, z, r, out = []) {
    const c0x = Math.floor((x - r) / HCELL), c1x = Math.floor((x + r) / HCELL);
    const c0z = Math.floor((z - r) / HCELL), c1z = Math.floor((z + r) / HCELL);
    for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
      const a = this.hash.get(this._hashKey(cx, cz));
      if (a) for (let k = 0; k < a.length; k++) out.push(a[k]);
    }
    return out;
  }

  _pushRaw(i) {
    const hb = this.terrain.height(this.x[(i) - this.b], this.z[(i) - this.b], this.w);
    let best = 0;
    for (let b = 1; b < this.w.length; b++) if (this.w[b] > this.w[best]) best = b;
    this.biome[(i) - this.b] = best;
    this.desertW[(i) - this.b] = this.w[2];
    this.lakeW[(i) - this.b] = this.w[3];
    this.raw[(i) - this.b] = Math.max(hb, 3.0);
  }

  // ---------- curvature planning ----------
  _plan() {
    const r = this.rand;
    const i = this.x.length + this.b - 1;
    const b = BIOMES[this.biome[(i) - this.b]] || BIOMES[0];
    const style = b.curves;
    const e = wrapAngle(this.h[(i) - this.b] - this.targetHeading(i));
    const pick = (a, c) => a + (c - a) * r();
    const segs = [];
    // straight between corners
    let straight;
    switch (style) {
      case 'fast': straight = pick(80, 380); break;
      case 'grid': straight = pick(60, 220); break;
      case 'technical': straight = pick(10, 60); break;
      case 'sweeping': straight = pick(30, 160); break;
      default: straight = pick(15, 110);
    }
    if (r() < 0.35) straight *= 0.3;
    segs.push({ len: straight, k0: 0, k1: 0 });

    // corner
    let R, A, hair = false;
    switch (style) {
      case 'technical':
        if (r() < 0.3 && Math.abs(wrapAngle(this.h[(i) - this.b] - this.baseHeading)) < 0.9) { hair = true; R = pick(17, 24); A = pick(2.9, 3.2); }
        else { R = pick(22, 75); A = pick(0.6, 2.2); }
        break;
      case 'fast': R = pick(140, 480); A = pick(0.25, 1.0); break;
      case 'grid': R = r() < 0.7 ? pick(24, 38) : pick(60, 120); A = r() < 0.7 ? pick(1.45, 1.65) : pick(0.4, 0.9); break;
      case 'sweeping': R = pick(60, 280); A = pick(0.5, 1.9); break;
      default: R = pick(35, 190); A = pick(0.4, 1.9);
    }
    let dir;
    if (Math.abs(e) > 0.55) dir = -Math.sign(e);
    else dir = r() < 0.5 ? -1 : 1;
    // don't overshoot the heading corridor
    // hard corridor relative to the base heading: monotonic progress
    const eb = wrapAngle(this.h[(i) - this.b] - this.baseHeading);
    if (!hair) {
      if (Math.abs(eb + dir * A) > 1.3) {
        if (Math.abs(eb - dir * A) <= 1.3) dir = -dir;
        else { dir = -Math.sign(eb) || 1; }
        A = Math.min(A, Math.max(0.15, 1.3 - dir * eb));
      }
    }
    const corner = (dirc, Rc, Ac, ramp) => {
      const k = dirc / Rc;
      let L = Rc * Ac; // arc length if no ramps
      const Lr = Math.min(ramp, L * 0.45);
      // ramps each contribute k*Lr/2 heading; keep total angle = Ac
      const Larc = Math.max(0, (Ac - k * dirc * Lr) / (1 / Rc));
      return [
        { len: Lr, k0: 0, k1: k },
        { len: Larc, k0: k, k1: k },
        { len: Lr, k0: k, k1: 0 },
      ];
    };
    if (hair) {
      const d1 = dir;
      segs.push(...corner(d1, R, A, 10));
      segs.push({ len: pick(35, 80), k0: 0, k1: 0 });
      segs.push(...corner(-d1, R * pick(0.9, 1.15), A, 10));
    } else {
      segs.push(...corner(dir, R, A, clamp(R * 0.55, 12, 70)));
      // occasional S-bend
      if (r() < 0.3 && style !== 'fast') {
        segs.push({ len: pick(0, 25), k0: 0, k1: 0 });
        const R2 = R * pick(0.7, 1.3);
        const ebAfter = eb + dir * A;
        const A2 = Math.min(A * pick(0.6, 1.1), 1.6, Math.max(0.1, 1.3 + dir * ebAfter));
        segs.push(...corner(-dir, R2, A2, clamp(R2 * 0.55, 12, 70)));
      }
    }
    return segs;
  }

  // simulate a plan, return min clearance to other parts of the road
  // (samples whose arc-length separation is much larger than their distance)
  _clearance(segs) {
    const i = this.x.length + this.b - 1;
    let x = this.x[(i) - this.b], z = this.z[(i) - this.b], h = this.h[(i) - this.b];
    let minD = 1e9, p = i;
    const near = [];
    for (const sg of segs) {
      const n = Math.max(1, Math.round(sg.len / DS));
      for (let j = 0; j < n; j++) {
        const k = lerp(sg.k0, sg.k1, (j + 0.5) / n);
        h += k * DS;
        x += Math.cos(h) * DS; z += Math.sin(h) * DS;
        p++;
        if ((j & 1) !== 0) continue;
        near.length = 0;
        this.samplesNear(x, z, 80, near);
        for (const idx of near) {
          const d = Math.hypot(this.x[(idx) - this.b] - x, this.z[(idx) - this.b] - z);
          if ((p - idx) * DS > 2.5 * d + 40 && d < minD) minD = d;
        }
      }
    }
    return minD;
  }

  _queuePlan() {
    let best = null, bestD = -1;
    for (let attempt = 0; attempt < 8; attempt++) {
      const segs = this._plan();
      const d = this._clearance(segs);
      if (d > 60) { best = segs; bestD = d; break; }
      if (d > bestD) { bestD = d; best = segs; }
    }
    if (bestD < 45) {
      // escape: try gentle arcs back toward the base heading, keep the best
      const i = this.x.length + this.b - 1;
      const e = wrapAngle(this.h[(i) - this.b] - this.baseHeading);
      for (const A of [Math.abs(e), 0.5, 1.0, 0.2]) {
        for (const dir of [-Math.sign(e) || 1, Math.sign(e) || -1]) {
          const R = 90 + 100 * this.rand();
          const segs = [{ len: 30, k0: 0, k1: dir / R }, { len: Math.max(2, R * A - 30), k0: dir / R, k1: dir / R }, { len: 30, k0: dir / R, k1: 0 }, { len: 60, k0: 0, k1: 0 }];
          const d = this._clearance(segs);
          if (d > bestD) { bestD = d; best = segs; }
        }
      }
    }
    for (const sg of best) {
      const n = Math.max(1, Math.round(sg.len / DS));
      this.segQueue.push({ n, k0: sg.k0, k1: sg.k1 });
    }
  }

  _stepXZ() {
    if (!this.segQueue.length) this._queuePlan();
    const sg = this.segQueue[0];
    sg.i = (sg.i || 0);
    const k = lerp(sg.k0, sg.k1, (sg.i + 0.5) / sg.n);
    sg.i++;
    if (sg.i >= sg.n) this.segQueue.shift();
    const i = this.x.length + this.b - 1;
    const hMid = this.h[(i) - this.b] + k * DS * 0.5;
    const h = this.h[(i) - this.b] + k * DS;
    this.x.push(this.x[(i) - this.b] + Math.cos(hMid) * DS);
    this.z.push(this.z[(i) - this.b] + Math.sin(hMid) * DS);
    this.h.push(h);
    this.k.push(k);
    this._pushRaw(i + 1);
    this._hashInsert(i + 1);
  }

  _finalizeStages() {
    const nXZ = this.x.length + this.b;
    // stage C: smoothed raw + grade clamp (sequential)
    while (this.nClamp < nXZ - SMOOTH1) {
      const i = this.nClamp;
      let s = 0, ws = 0;
      for (let j = -SMOOTH1; j <= SMOOTH1; j++) {
        const idx = i + j;
        if (idx < 0) continue;
        const w = 1 - Math.abs(j) / (SMOOTH1 + 1);
        s += this.raw[(idx) - this.b] * w; ws += w;
      }
      let v = s / ws;
      if (i > 0) {
        const g = (BIOMES[this.biome[(i) - this.b]] || BIOMES[0]).grade * DS;
        v = clamp(v, this.yc[(i - 1) - this.b] - g, this.yc[(i - 1) - this.b] + g);
      }
      this.yc[(i) - this.b] = v;
      this.nClamp++;
    }
    // stage D: smooth again, banking, raw rail flags
    while (this.nFinal < this.nClamp - SMOOTH2) {
      const i = this.nFinal;
      let s = 0, ws = 0, ks = 0, kw = 0;
      for (let j = -SMOOTH2; j <= SMOOTH2; j++) {
        const idx = i + j;
        if (idx < 0) continue;
        const w = 1 - Math.abs(j) / (SMOOTH2 + 1);
        s += this.yc[(idx) - this.b] * w; ws += w;
        ks += this.k[(idx) - this.b] * w; kw += w;
      }
      const y = Math.max(s / ws, 2.6);
      this.y[(i) - this.b] = y;
      // road surface: dirt / gravel track through the desert (smoothed)
      let dw = 0, dn = 0;
      for (let j = -SMOOTH2; j <= SMOOTH2; j += 3) { const idx = i + j; if (idx < 0) continue; dw += this.desertW[(idx) - this.b]; dn++; }
      this.dirt[(i) - this.b] = smoothstep(0.38, 0.62, dw / dn);
      const kk = ks / kw;
      this.bank[(i) - this.b] = clamp(kk * 9, -0.085, 0.085);
      this.grade[(i) - this.b] = i > 0 ? (y - this.y[(i - 1) - this.b]) / DS : 0;
      // guardrail need: outside of tight curves, or a drop beside the road
      const c = Math.cos(this.h[(i) - this.b]), sn = Math.sin(this.h[(i) - this.b]);
      const rx = -sn, rz = c;
      const probe = EDGE + 9;
      const hl = this.terrain.height(this.x[(i) - this.b] - rx * probe, this.z[(i) - this.b] - rz * probe);
      const hr = this.terrain.height(this.x[(i) - this.b] + rx * probe, this.z[(i) - this.b] + rz * probe);
      const tight = Math.abs(kk) > 1 / 95;
      const track = this.dirt[(i) - this.b] > 0.5; // desert tracks have no rails
      this.railRawL[(i) - this.b] = !track && ((tight && kk > 0) || y - hl > 2.2 || (y < 4 && hl < 0)) ? 1 : 0;
      this.railRawR[(i) - this.b] = !track && ((tight && kk < 0) || y - hr > 2.2 || (y < 4 && hr < 0)) ? 1 : 0;
      this.nFinal++;
    }
    // stage E: clean up rail flags (fill gaps, drop short runs)
    while (this.nReady < this.nFinal - FLAG_LAG) {
      const i = this.nReady;
      for (const side of ['L', 'R']) {
        const raw = side === 'L' ? this.railRawL : this.railRawR;
        let cnt = 0, tot = 0;
        for (let j = -FLAG_LAG; j <= FLAG_LAG; j++) {
          const idx = i + j;
          if (idx < 0) continue;
          cnt += raw[(idx) - this.b] || 0; tot++;
        }
        const v = cnt / tot > 0.35 ? 1 : 0;
        (side === 'L' ? this.railL : this.railR)[(i) - this.b] = i < 12 ? 0 : v;
      }
      this.nReady++;
    }
  }

  // Drop samples before global index `keepFrom` (far behind the car) so very long
  // drives stay bounded in memory. Indices stay global; arrays store [b, ...).
  trim(keepFrom) {
    const nb = Math.floor(Math.min(keepFrom, this.nReady - 1 - 2 * (SMOOTH1 + SMOOTH2 + FLAG_LAG)));
    if (nb <= this.b) return 0;
    const d = nb - this.b;
    for (const k of ['x', 'z', 'h', 'k', 'raw', 'yc', 'y', 'bank', 'grade', 'railL', 'railR', 'railRawL', 'railRawR', 'biome', 'desertW', 'dirt', 'lakeW']) this[k] = this[k].slice(d);
    this.b = nb;
    for (const [key, a] of this.hash) {
      let w = 0;
      for (let r = 0; r < a.length; r++) if (a[r] >= nb) a[w++] = a[r];
      if (w === 0) this.hash.delete(key); else a.length = w;
    }
    return d;
  }

  // Generate until at least `n` samples are ready (bounded work per call).
  ensure(n, maxSteps = 1e9) {
    let steps = 0;
    while (this.nReady < n && steps < maxSteps) {
      this._stepXZ();
      this._finalizeStages();
      steps++;
    }
    return this.nReady >= n;
  }

  // ---------- queries ----------
  // Fill `o` with the road frame at fractional sample index f.
  frameAt(f, o = {}) {
    const n = this.nReady;
    f = clamp(f, this.b, n - 1.001);
    const i = Math.floor(f), t = f - i;
    const j = Math.min(i + 1, n - 1);
    o.x = lerp(this.x[(i) - this.b], this.x[(j) - this.b], t);
    o.z = lerp(this.z[(i) - this.b], this.z[(j) - this.b], t);
    o.y = lerp(this.y[(i) - this.b], this.y[(j) - this.b], t);
    o.h = this.h[(i) - this.b] + wrapAngle(this.h[(j) - this.b] - this.h[(i) - this.b]) * t;
    o.bank = lerp(this.bank[(i) - this.b], this.bank[(j) - this.b], t);
    o.grade = lerp(this.grade[(i) - this.b], this.grade[(j) - this.b], t);
    o.k = lerp(this.k[(i) - this.b], this.k[(j) - this.b], t);
    o.fx = Math.cos(o.h); o.fz = Math.sin(o.h);
    o.rx = -o.fz; o.rz = o.fx;
    o.s = f * DS;
    o.f = f;
    o.dirt = lerp(this.dirt[(i) - this.b] || 0, this.dirt[(j) - this.b] || 0, t);
    return o;
  }

  // Cross-section height offset relative to centreline height at lateral l.
  static profile(l, bank) {
    const al = Math.abs(l);
    let y = -l * Math.tan(bank);
    if (al > HALF_W) {
      // slight shoulder drop
      y -= Math.min(al - HALF_W, SHOULDER) * 0.03;
    }
    if (al > EDGE) {
      // verge slopes down
      const lb = Math.sign(l) * EDGE;
      y = -lb * Math.tan(bank) - SHOULDER * 0.03 - Math.min(al - EDGE, VERGE) * 0.16;
    }
    return y;
  }

  // Nearest point on the road polyline using a hint index (local search),
  // with a global hash fallback. Returns object with f, lateral, dist etc.
  nearest(x, z, hint = -1, o = {}) {
    const n = this.nReady;
    if (n < 2) { o.f = 0; o.lateral = 0; o.dist = 1e9; return o; }
    let i;
    if (hint >= this.b && hint < n) {
      i = Math.floor(hint);
      // walk downhill on distance
      let d = this._d2(i, x, z);
      for (let it = 0; it < 600; it++) {
        const dn = i + 1 < n ? this._d2(i + 1, x, z) : 1e18;
        const dp = i > this.b ? this._d2(i - 1, x, z) : 1e18;
        if (dn < d && dn <= dp) { i++; d = dn; } else if (dp < d) { i--; d = dp; } else break;
      }
      if (d > 60 * 60) i = -1;
    } else i = -1;
    if (i < 0) {
      const cand = this.samplesNear(x, z, 120, []);
      let best = -1, bd = 1e18;
      for (const c of cand) {
        if (c >= n) continue;
        const d = this._d2(c, x, z);
        if (d < bd) { bd = d; best = c; }
      }
      if (best < 0) {
        // very far: brute force over everything (rare)
        for (let c = this.b; c < n; c += 4) { const d = this._d2(c, x, z); if (d < bd) { bd = d; best = c; } }
      }
      i = best;
    }
    // project onto adjacent segments
    let bestF = i, bestD = 1e18, bestLat = 0;
    for (let s = Math.max(this.b, i - 1); s <= Math.min(n - 2, i); s++) {
      const ax = this.x[(s) - this.b], az = this.z[(s) - this.b];
      const bx = this.x[(s + 1) - this.b], bz = this.z[(s + 1) - this.b];
      const dx = bx - ax, dz = bz - az;
      const L2 = dx * dx + dz * dz;
      let t = ((x - ax) * dx + (z - az) * dz) / L2;
      t = clamp(t, 0, 1);
      const px = ax + dx * t, pz = az + dz * t;
      const d = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d < bestD) {
        bestD = d; bestF = s + t;
        const L = Math.sqrt(L2);
        bestLat = ((x - ax) * -dz + (z - az) * dx) / L; // + = right
      }
    }
    o.f = bestF;
    o.lateral = bestLat;
    o.dist = Math.sqrt(bestD);
    return o;
  }
  _d2(i, x, z) { const dx = this.x[(i) - this.b] - x, dz = this.z[(i) - this.b] - z; return dx * dx + dz * dz; }
}
