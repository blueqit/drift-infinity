// Analog gauge needle maths, shared by every cockpit and unit-tested
// (tests/rpm_needle.test.mjs). The v2 needle used an explicit spring that
// went unstable when a frame took longer than ~1/20 s (w*dt > 1: the needle
// overshot further each frame, swung across the whole dial and pinned or
// wrapped), and a NaN rpm poisoned it forever. This damper is the exact
// solution of a critically damped spring, so it is stable for any dt, it
// ignores non-finite input and it never leaves its [min, max] range.

export const DIAL_START = (225 * Math.PI) / 180; // angle of the zero mark (canvas: CCW from +x)
export const DIAL_SWEEP = (270 * Math.PI) / 180; // clockwise sweep to the max mark

export class NeedleDamper {
  constructor(min = 0, max = 1, omega = 20) {
    this.min = min; this.max = max; this.omega = omega;
    this.x = min; this.v = 0; this.target = min;
  }
  setRange(min, max) { this.min = min; this.max = max; this.x = clampN(this.x, min, max); this.target = clampN(this.target, min, max); }
  reset(value = this.min) { this.x = clampN(Number.isFinite(value) ? value : this.min, this.min, this.max); this.v = 0; this.target = this.x; }
  update(target, dt) {
    if (Number.isFinite(target)) this.target = clampN(target, this.min, this.max);
    if (!(dt > 0) || !Number.isFinite(dt)) dt = 0;
    dt = Math.min(dt, 0.5);
    if (!Number.isFinite(this.x) || !Number.isFinite(this.v)) { this.x = this.target; this.v = 0; }
    const w = this.omega, e = this.x - this.target;
    const ex = Math.exp(-w * dt), k = (this.v + w * e) * dt;
    let x = this.target + (e + k) * ex;
    let v = (this.v - w * k) * ex;
    // the needle stops against its pins instead of passing them
    if (x <= this.min) { x = this.min; if (v < 0) v = 0; }
    if (x >= this.max) { x = this.max; if (v > 0) v = 0; }
    this.x = x; this.v = v;
    return x;
  }
}

function clampN(v, a, b) { return v < a ? a : v > b ? b : v; }

// Needle mesh rotation (about the dial normal) for a value; the needle shape
// points along +Y, so 0 = straight up. Always inside [start-sweep, start] - PI/2.
export function needleAngle(value, max, start = DIAL_START, sweep = DIAL_SWEEP) {
  let f = max > 0 && Number.isFinite(value) ? value / max : 0;
  f = clampN(f, 0, 1);
  return start - f * sweep - Math.PI / 2;
}

// Tachometer dial range for an engine: whole thousands above the limiter.
export function tachRange(p) {
  const top = Math.ceil(((p.limiter || 8000) + 400) / 1000) * 1000;
  return { max: top, red: p.redline || top * 0.85, step: top > 5000 ? 1000 : 500, minor: top > 5000 ? 250 : 100 };
}
