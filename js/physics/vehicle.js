// 6-DOF rigid-body car with 4 raycast wheels, spring/damper suspension,
// anti-roll bars, Pacejka "Magic Formula" tyres with combined slip,
// load sensitivity, engine/clutch/gearbox/differential and driver aids.
// Body frame: +X = left, +Y = up, +Z = forward. Pure JS (no three.js).
import { buildParams } from './params.js';
import { clamp, lerp, smoothstep } from '../util.js';

const G = 9.81;
const RHO = 1.225;

// ---- small vector helpers (arrays) ----
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b, o = [0, 0, 0]) => {
  const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
  o[0] = x; o[1] = y; o[2] = z; return o;
};
const len = (a) => Math.hypot(a[0], a[1], a[2]);

// Magic formula (normalised, peak ~1)
function mf(x, B, C, E) {
  const bx = B * x;
  return Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}
function peakOf(B, C, E) {
  let best = 0, bx = 0;
  for (let x = 0.001; x < 1; x += 0.0005) { const v = mf(x, B, C, E); if (v > best) { best = v; bx = x; } }
  return { x: bx, v: best };
}

export const WHEEL_NAMES = ['FL', 'FR', 'RL', 'RR'];

export class Vehicle {
  constructor(world, tune) {
    this.world = world;
    this.setTune(tune);
    this.reset(0, 0, 0, 0);
  }

  setTune(tune) {
    this.tune = tune;
    this.p = buildParams(tune);
    const t = this.p.tire;
    this.pkY = peakOf(t.By, t.Cy, t.Ey);
    this.pkX = peakOf(t.Bx, t.Cx, t.Ex);
    // per-axle grip modifiers from pressure / camber
    this.axleMuY = [0, 0]; this.axleMuX = [0, 0]; this.axleB = [0, 0];
    for (let a = 0; a < 2; a++) {
      const pr = t.pressure[a], cb = Math.abs(t.camber[a]);
      const pMu = clamp(1 - 0.16 * (pr - 2.15) * (pr - 2.15), 0.85, 1.0);
      const cMuY = 1 + 0.022 * Math.min(cb, 3.2) - 0.045 * Math.max(0, cb - 3.2);
      const cMuX = 1 - 0.012 * cb;
      const grip = a === 0 ? t.gripFront : t.gripRear;
      this.axleMuY[a] = t.mu * grip * pMu * cMuY;
      this.axleMuX[a] = t.mu * grip * pMu * cMuX;
      this.axleB[a] = 1 + 0.14 * (pr - 2.15);
    }
    const inv = this.p.inertia.map((v) => 1 / (v * 1.0));
    this.invIb = inv;
    const dt = this.p.drivetrain;
    this.driven = dt === 'AWD' ? [1, 1, 1, 1] : dt === 'FWD' ? [1, 1, 0, 0] : [0, 0, 1, 1];
    this.nDriven = this.driven.reduce((a, b) => a + b, 0);
  }

  // Place the car at (x,y,z) heading h (world: forward = (cos h, 0, sin h))
  reset(x, y, z, h, speed = 0) {
    const p = this.p;
    this.pos = [x, y + p.restLength + p.wheelRadius - 0.04 - p.mounts[0][1], z];
    // yaw psi such that body +Z maps to (cos h, 0, sin h)
    const psi = Math.PI / 2 - h;
    this.q = [Math.cos(psi / 2), 0, Math.sin(psi / 2), 0]; // w,x,y,z
    this.vel = [Math.cos(h) * speed, 0, Math.sin(h) * speed];
    this.angVel = [0, 0, 0];
    this.wheels = [0, 1, 2, 3].map((i) => ({
      i,
      front: i < 2,
      left: i % 2 === 0,
      omega: speed / p.wheelRadius,
      angle: 0, // rotation for rendering
      steer: 0,
      comp: 0.08,
      compPrev: 0.08,
      contact: false,
      Fz: 0, Fx: 0, Fy: 0,
      kappa: 0, alpha: 0,
      slip: 0, // combined slip measure for audio/smoke
      surf: 0,
      hint: -1,
      abs: 1,
      cp: [0, 0, 0], // contact point
      n: [0, 1, 0],
      onRoad: true,
      lateral: 0,
    }));
    this.rpm = p.idleRpm;
    this.omegaE = (p.idleRpm * Math.PI) / 30;
    this.gear = 1;
    this.clutchLocked = false;
    this.shiftTimer = 0;
    this.shiftTarget = 1;
    this.boost = 0;
    // nitro (v5): bar 0..1, ~4 s of burn, recharges in ~14 s; empties into a lockout until 25 %
    this.nitro = 1; this.nitroOn = false; this.nitroK = 0; this.nitroLock = false;
    this.limiterCut = 0;
    this.tcs = 1;
    this.reverseHold = 0;
    this.blowoff = 0;
    this.impact = 0; // last collision impulse (m/s)
    this.impactAccum = 0;
    this.steerAngle = 0;
    this.throttleOut = 0;
    this.lastGood = null;
    this.odometer = this.odometer || 0;
    this.fuel = this.fuel ?? 0.82;
    this.engineTemp = this.engineTemp ?? 0.35;
    this.airborne = 0;
    this.saveGood();
    this._R = new Float64Array(9);
    this.updateRot();
  }

  saveGood() {
    this.lastGood = { pos: this.pos.slice(), q: this.q.slice(), vel: this.vel.slice() };
  }

  updateRot() {
    const [w, x, y, z] = this.q;
    const R = this._R || (this._R = new Float64Array(9));
    R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - z * w); R[2] = 2 * (x * z + y * w);
    R[3] = 2 * (x * y + z * w); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - x * w);
    R[6] = 2 * (x * z - y * w); R[7] = 2 * (y * z + x * w); R[8] = 1 - 2 * (x * x + y * y);
    return R;
  }
  // body -> world
  toWorld(v, o = [0, 0, 0]) {
    const R = this._R;
    const x = R[0] * v[0] + R[1] * v[1] + R[2] * v[2];
    const y = R[3] * v[0] + R[4] * v[1] + R[5] * v[2];
    const z = R[6] * v[0] + R[7] * v[1] + R[8] * v[2];
    o[0] = x; o[1] = y; o[2] = z; return o;
  }
  toBody(v, o = [0, 0, 0]) {
    const R = this._R;
    const x = R[0] * v[0] + R[3] * v[1] + R[6] * v[2];
    const y = R[1] * v[0] + R[4] * v[1] + R[7] * v[2];
    const z = R[2] * v[0] + R[5] * v[1] + R[8] * v[2];
    o[0] = x; o[1] = y; o[2] = z; return o;
  }
  axis(i, o = [0, 0, 0]) { const R = this._R; o[0] = R[i]; o[1] = R[3 + i]; o[2] = R[6 + i]; return o; }

  get speed() { return len(this.vel); }
  get forwardSpeed() { const f = this.axis(2); return dot(this.vel, f); }
  // body slip angle (rad): + when sliding to the left (velocity left of nose)
  get slipAngle() {
    const vb = this.toBody(this.vel);
    const sp = Math.hypot(vb[0], vb[2]);
    if (sp < 1.5) return 0;
    return Math.atan2(vb[0], Math.abs(vb[2]) + 1e-6) * (vb[2] < 0 ? -1 : 1);
  }
  get heading() { const f = this.axis(2); return Math.atan2(f[2], f[0]); }

  torqueAt(rpm) {
    const c = this.p.torqueCurve;
    if (rpm <= c[0][0]) return c[0][1];
    for (let i = 1; i < c.length; i++) {
      if (rpm <= c[i][0]) {
        const t = (rpm - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
        return lerp(c[i - 1][1], c[i][1], t);
      }
    }
    return c[c.length - 1][1];
  }
  // surface grip for this vehicle: rally / 4x4 tyres bite better off asphalt and on snow
  surfMul(surfGrip, surf) {
    const p = this.p;
    let g = surfGrip[surf] ?? 1;
    if (surf > 0) g *= p.gripLoose;
    const sn = this.world.snow || 0;
    if (sn > 0) g *= 1 + (p.gripSnow - 1) * Math.min(1, sn);
    return g;
  }
  gearRatio(g = this.gear) {
    const p = this.p;
    if (g === 0) return 0;
    if (g < 0) return -p.reverseRatio * p.finalDrive;
    return p.gears[g - 1] * p.finalDrive;
  }

  // Tyre force from slips. Returns [Fx, Fy] for normal load Fz on axle a.
  tireForce(kappa, alpha, Fz, a, surfGrip, out) {
    const t = this.p.tire;
    const Fzc = Math.min(Fz, t.Fz0 * 3.2);
    const ls = clamp(1 - t.loadSens * (Fzc / t.Fz0 - 1), 0.7, 1.15);
    const muY = this.axleMuY[a] * ls * surfGrip;
    const muX = this.axleMuX[a] * ls * surfGrip;
    const Bm = this.axleB[a];
    const kp = this.pkX.x / Bm, ap = this.pkY.x / Bm;
    const sx = kappa / kp, sy = Math.tan(clamp(alpha, -1.5, 1.5)) / Math.tan(ap);
    const rho = Math.hypot(sx, sy);
    if (rho < 1e-9) { out[0] = 0; out[1] = 0; return out; }
    const fx = mf(rho * kp, t.Bx * Bm, t.Cx, t.Ex) / this.pkX.v;
    const fy = mf(Math.atan(rho * Math.tan(ap)), t.By * Bm, t.Cy, t.Ey) / this.pkY.v;
    out[0] = (sx / rho) * fx * muX * Fzc;
    out[1] = -(sy / rho) * fy * muY * Fzc;
    return out;
  }

  // ---------------------------------------------------------------
  // input: {throttle 0..1, brake 0..1, steer -1..1 (+ right), handbrake 0..1,
  //         clutch 0..1, shiftUp, shiftDown (edge bools)}
  // opts: {auto: bool, abs, tcs, esc, autoClutch}
  step(dt, input, opts) {
    const p = this.p;
    const W = this.world;
    const R = this.updateRot();
    const ex = this.axis(0), ey = this.axis(1), ez = this.axis(2);
    const pos = this.pos, vel = this.vel, w = this.angVel;
    const F = [0, 0, 0], T = [0, 0, 0];
    const tmp = [0, 0, 0], tmp2 = [0, 0, 0], r = [0, 0, 0];

    // ---- driver inputs, gearbox logic ----
    let throttle = clamp(input.throttle || 0, 0, 1);
    let brake = clamp(input.brake || 0, 0, 1);
    const handbrake = clamp(input.handbrake || 0, 0, 1);
    const fwdSpeed = dot(vel, ez);
    const auto = opts.auto !== false;
    if (auto) {
      // arcade auto-reverse: hold brake at standstill
      if (this.gear >= 0) {
        if (Math.abs(fwdSpeed) < 0.8 && brake > 0.5 && throttle < 0.1) this.reverseHold += dt; else this.reverseHold = 0;
        if (this.reverseHold > 0.35) { this.gear = -1; this.reverseHold = 0; }
      } else {
        if (Math.abs(fwdSpeed) < 0.8 && throttle > 0.5 && brake < 0.1) this.reverseHold += dt; else this.reverseHold = 0;
        if (this.reverseHold > 0.2) { this.gear = 1; this.reverseHold = 0; }
      }
      if (this.gear < 0) { const t0 = throttle; throttle = brake; brake = t0; }
      if (this.gear === 0) this.gear = 1;
    }
    if (input.shiftUp) this.requestShift(this.gear + 1, fwdSpeed);
    if (input.shiftDown) this.requestShift(this.gear - 1, fwdSpeed);

    // ---- steering (+ = right) ----
    const steerIn = clamp(input.steer || 0, -1, 1);
    this.steerAngle = steerIn * p.steerLock;
    const d = this.steerAngle;
    // Ackermann: inner wheel turns more
    const dL = d * (1 + (d < 0 ? p.ackermann : -p.ackermann));
    const dR = d * (1 + (d > 0 ? p.ackermann : -p.ackermann));

    // ---- suspension + contact ----
    const wh = this.wheels;
    const g = this._g || (this._g = {});
    for (let i = 0; i < 4; i++) {
      const wl = wh[i];
      wl.steer = wl.front ? (wl.left ? dL : dR) : 0;
      const m = this.toWorld(p.mounts[i], tmp);
      m[0] += pos[0]; m[1] += pos[1]; m[2] += pos[2];
      W.ground(m[0], m[2], wl.hint, g);
      wl.hint = g.f;
      wl.surf = g.surf;
      wl.onRoad = g.onRoad;
      wl.lateral = g.lateral;
      wl.n[0] = g.nx; wl.n[1] = g.ny; wl.n[2] = g.nz;
      const n = wl.n;
      const ndu = dot(n, ey);
      wl.compPrev = wl.comp;
      if (ndu < 0.25) { wl.contact = false; wl.comp = 0; continue; }
      // distance along -ey from mount to ground plane
      const dist = (n[1] * (m[1] - g.h)) / ndu;
      const susp = dist - p.wheelRadius;
      let comp = p.restLength - susp;
      wl.cp[0] = m[0] - ey[0] * dist; wl.cp[1] = m[1] - ey[1] * dist; wl.cp[2] = m[2] - ey[2] * dist;
      if (comp <= 0) { wl.contact = false; wl.comp = 0; continue; }
      wl.contact = true;
      wl.comp = comp;
    }
    // spring/damper/anti-roll -> normal loads
    let contacts = 0;
    for (let i = 0; i < 4; i++) {
      const wl = wh[i];
      if (!wl.contact) { wl.Fz = 0; continue; }
      contacts++;
      const c = wl.comp;
      const cv = clamp((wl.comp - wl.compPrev) / dt, -4, 4);
      let Fs = p.springK[i] * Math.min(c, p.maxTravel);
      if (c > p.maxTravel) Fs += p.bumpStop * (c - p.maxTravel) + 9000 * (p.mass / 1340) * Math.max(0, cv); // bump stop
      Fs += cv > 0 ? p.damperBump * cv : p.damperRebound * cv;
      wl.Fz = Fs;
    }
    for (let a = 0; a < 2; a++) {
      const L = wh[a * 2], Rw = wh[a * 2 + 1];
      const dc = (L.contact ? L.comp : 0) - (Rw.contact ? Rw.comp : 0);
      const far = p.arb[a] * dc;
      if (L.contact) L.Fz += far;
      if (Rw.contact) Rw.Fz -= far;
    }
    for (let i = 0; i < 4; i++) wh[i].Fz = clamp(wh[i].Fz, 0, p.FzMax);
    this.airborne = contacts === 0 ? this.airborne + dt : 0;

    // ---- engine / clutch ----
    const ratio = this.gearRatio();
    const shifting = this.shiftTimer > 0;
    if (shifting) {
      this.shiftTimer -= dt;
      if (this.shiftTimer <= 0) { this.gear = this.shiftTarget; this.clutchLocked = false; this.shiftEndTime = this.simTime || 0; }
    }
    const rpm = (this.omegaE * 30) / Math.PI;
    // turbo spool
    const lag = p.turboLag || 1; // a bigger turbo spools later and slower
    const spoolT = this.p.turbo ? clamp((rpm - 0.28 * lag * p.redline) / (0.36 * lag * p.redline), 0, 1) * throttle : 0;
    const prevBoost = this.boost;
    this.boost += (spoolT - this.boost) * dt * (spoolT > this.boost ? 2.2 / lag : 6);
    if (prevBoost > 0.55 && throttle < 0.15 && this.blowoff <= 0) this.blowoff = prevBoost;
    else this.blowoff = Math.max(0, this.blowoff - dt * 3);
    // TCS
    let thr = throttle;
    if (shifting && this.shiftTarget > this.gear) thr = 0; // power cut on upshift
    if (rpm > p.limiter) this.limiterCut = 0.06;
    if (this.limiterCut > 0) { this.limiterCut -= dt; thr = 0; }
    if (opts.tcs || opts.esc) thr *= this.tcs;
    const tg = p.turboGain ?? 0.26;
    const boostMul = this.p.turbo ? (1 - tg + tg * this.boost) * (1 + (p.turboAdd || 0) * this.boost) : 1;
    let Te = thr * this.torqueAt(rpm) * boostMul * p.power - (1 - thr) * (p.engineBrake * rpm * 0.5 + 18);
    // idle controller
    if (rpm < p.idleRpm) Te += (p.idleRpm - rpm) * 0.6;
    if (rpm < 400) Te = Math.max(Te, 40);
    // nitro: extra torque while held with the throttle open in a forward gear
    const nWant = !!input.nitro && throttle > 0.3 && this.gear > 0 && !this.nitroLock && this.nitro > 0;
    this.nitroOn = nWant;
    if (nWant) { this.nitro = Math.max(0, this.nitro - dt / 4); if (this.nitro <= 0) this.nitroLock = true; }
    else { this.nitro = Math.min(1, this.nitro + dt / 14); if (this.nitroLock && this.nitro >= 0.25) this.nitroLock = false; }
    this.nitroK += ((nWant ? 1 : 0) - this.nitroK) * Math.min(1, dt * (nWant ? 9 : 5));
    // fades in with road speed so a standing launch is not just a TCS-strangled wheelspin
    // and backs off while the driven tyres are already spinning (traction-limited: it would only add wheelspin)
    if (Te > 0 && this.nitroK > 0.001) {
      let ds = 0; for (let i = 0; i < 4; i++) if (this.driven[i]) ds += this.wheels[i].slip || 0;
      ds /= this.nDriven;
      Te *= 1 + 0.55 * this.nitroK * smoothstep(3, 16, Math.abs(fwdSpeed)) * (1 - smoothstep(0.3, 0.9, ds));
    }
    this.throttleOut = thr;

    // clutch engagement
    let clutch = 1;
    const wcRpm = Math.abs(this._wcPrev || 0) * 30 / Math.PI;
    if (opts.autoClutch !== false) clutch = smoothstep(p.idleRpm * 1.11, p.idleRpm + p.redline * (0.14 + 0.064 * thr), Math.max(rpm, wcRpm * 1.1));
    if (this.clutchLocked && rpm > p.idleRpm * 1.17) clutch = 1;
    if (input.clutch) clutch = Math.min(clutch, 1 - input.clutch);
    if (handbrake > 0.3 && opts.autoClutch !== false) clutch = 0; // clutch-in on handbrake
    if (shifting || this.gear === 0) clutch = 0;

    // driveshaft speed from driven wheels
    let wds = 0;
    for (let i = 0; i < 4; i++) if (this.driven[i]) wds += wh[i].omega;
    wds /= this.nDriven;
    const wc = wds * ratio; // engine-side clutch speed
    this._wcPrev = wc;
    let Tdrive = 0; // torque at the axle(s)
    let engineLockedInertia = 0;
    if (clutch <= 0.001 || ratio === 0) {
      this.clutchLocked = false;
    } else {
      let cap = clutch * p.clutchMaxTorque;
      // smooth re-engagement right after a gear change (no clutch dump)
      const since = (this.simTime || 0) - (this.shiftEndTime ?? -9);
      if (since < 0.45 && !input.clutch) cap = Math.min(cap, Math.abs(Te) + 120 + since * 900);
      if (this.clutchLocked && Math.abs(Te) > cap) this.clutchLocked = false;
      if (this.clutchLocked) {
        Tdrive = Te * ratio * p.driveEff;
        engineLockedInertia = p.engineInertia * ratio * ratio;
      } else {
        const dW = this.omegaE - wc;
        const slipSign = Math.sign(dW);
        const Tc = Math.abs(dW) < 2 ? clamp(Te, -cap, cap) : cap * slipSign;
        this._preSlip = slipSign;
        Tdrive = Tc * ratio * p.driveEff;
        this._Tclutch = Tc;
      }
    }
    if (!this.clutchLocked) {
      const Tc = clutch > 0.001 && ratio !== 0 ? this._Tclutch || 0 : 0;
      this.omegaE += ((Te - Tc) / p.engineInertia) * dt;
      this.omegaE = clamp(this.omegaE, 30, (p.limiter + 600) * Math.PI / 30);
    }

    // ---- tyres: slips & forces (pass 1), wheel spin (implicit) ----
    const surfGrip = W.surfGrip || [1, 0.72, 0.6, 0.55, 0.7, 0.76];
    const surfRoll = W.surfRoll || [0.012, 0.03, 0.05, 0.07, 0.03, 0.022];
    const fwd = [0, 0, 0], lat = [0, 0, 0], vc = [0, 0, 0], f2 = [0, 0];
    const Ieff = [0, 0, 0, 0], omegaNew = [0, 0, 0, 0];
    const vxs = [0, 0, 0, 0], vys = [0, 0, 0, 0], fw = [], lw = [];
    const rw = p.wheelRadius;
    for (let i = 0; i < 4; i++) {
      const wl = wh[i];
      let I = p.wheelInertia + (this.driven[i] ? engineLockedInertia / this.nDriven : 0);
      if (!wl.contact) {
        Ieff[i] = I; vxs[i] = 0; vys[i] = 0; fw[i] = null;
        wl.Fx = 0; wl.Fy = 0; wl.kappa = 0; wl.alpha = 0; wl.slip = 0;
        continue;
      }
      // wheel heading on ground plane
      const cs = Math.cos(wl.steer), sn = Math.sin(wl.steer);
      // steer + = right; right = -ex
      const n = wl.n;
      let fx = cs * ez[0] - sn * ex[0], fy = cs * ez[1] - sn * ex[1], fz = cs * ez[2] - sn * ex[2];
      const dn = fx * n[0] + fy * n[1] + fz * n[2];
      fx -= n[0] * dn; fy -= n[1] * dn; fz -= n[2] * dn;
      const fl = Math.hypot(fx, fy, fz) || 1;
      const F1 = [fx / fl, fy / fl, fz / fl];
      const L1 = cross(n, F1, [0, 0, 0]); // left
      fw[i] = F1; lw[i] = L1;
      r[0] = wl.cp[0] - pos[0]; r[1] = wl.cp[1] - pos[1]; r[2] = wl.cp[2] - pos[2];
      cross(w, r, vc); vc[0] += vel[0]; vc[1] += vel[1]; vc[2] += vel[2];
      const vx = dot(vc, F1), vy = dot(vc, L1);
      vxs[i] = vx; vys[i] = vy;
      const denom = Math.max(Math.abs(vx), 2.0);
      const kappa = (wl.omega * rw - vx) / denom;
      const alpha = Math.atan2(vy, Math.max(Math.abs(vx), 2.5));
      const a = wl.front ? 0 : 1;
      const sg = this.surfMul(surfGrip, wl.surf);
      this.tireForce(kappa, alpha, wl.Fz, a, sg, f2);
      const Fx0 = f2[0];
      // slope dFx/domega
      this.tireForce(kappa + 0.01, alpha, wl.Fz, a, sg, f2);
      const S = Math.max(0, (f2[0] - Fx0) / 0.01) * (rw / denom);
      Ieff[i] = I + dt * rw * S;
      wl.Fx = Fx0;
    }
    // drive torque distribution
    const Tw = [0, 0, 0, 0];
    if (this.p.drivetrain === 'AWD') {
      const tf = Tdrive * p.awdFront, tr = Tdrive - tf;
      Tw[0] = Tw[1] = tf / 2; Tw[2] = Tw[3] = tr / 2;
    } else {
      for (let i = 0; i < 4; i++) if (this.driven[i]) Tw[i] = Tdrive / 2;
    }
    for (let i = 0; i < 4; i++) {
      const wl = wh[i];
      const tireT = wl.contact ? -rw * wl.Fx : 0;
      omegaNew[i] = wl.omega + (dt * (Tw[i] + tireT)) / Ieff[i];
    }
    // differential(s): equalise within a locking-torque capacity
    const diffCap = (Taxle) => {
      if (p.diff === 'LOCKED') return 1e9;
      if (p.diff === 'OPEN') return 12;
      return 90 + p.lsdLock * 1.6 * Math.abs(Taxle) + 400 * p.lsdLock * (handbrake > 0 ? 0 : 1);
    };
    const equalise = (a, b, cap) => {
      const delta = omegaNew[a] - omegaNew[b];
      let Teq = delta / (dt * (1 / Ieff[a] + 1 / Ieff[b]));
      Teq = clamp(Teq, -cap, cap);
      omegaNew[a] -= (Teq * dt) / Ieff[a];
      omegaNew[b] += (Teq * dt) / Ieff[b];
    };
    if (this.driven[0]) equalise(0, 1, diffCap(Tw[0] * 2));
    if (this.driven[2]) equalise(2, 3, diffCap(Tw[2] * 2));
    if (p.drivetrain === 'AWD') {
      // centre viscous coupling between axle averages
      const fA = (omegaNew[0] + omegaNew[1]) / 2, rA = (omegaNew[2] + omegaNew[3]) / 2;
      const If = Ieff[0] + Ieff[1], Ir = Ieff[2] + Ieff[3];
      let Teq = (fA - rA) / (dt * (1 / If + 1 / Ir));
      Teq = clamp(Teq, -350, 350);
      omegaNew[0] -= (Teq * dt) / If; omegaNew[1] -= (Teq * dt) / If;
      omegaNew[2] += (Teq * dt) / Ir; omegaNew[3] += (Teq * dt) / Ir;
    }
    // ESC: brake the outer front wheel and cut power when oversteering
    const escBrake = [0, 0, 0, 0];
    if (opts.esc) {
      const vfw = dot(vel, ez);
      const yaw = dot(w, ey); // + = turning left
      const ref = vfw > 3 ? (vfw * Math.tan(-this.steerAngle)) / p.wheelbase : 0;
      const beta = this.slipAngle;
      const over = Math.abs(beta) > 0.07 || (Math.abs(yaw) > Math.abs(ref) + 0.12 && Math.sign(yaw) === Math.sign(ref || yaw));
      if (over && vfw > 5) {
        const ex2 = Math.min(1, Math.abs(beta) * 4 + Math.max(0, Math.abs(yaw) - Math.abs(ref)) * 1.5);
        // turning left (yaw>0) -> outside is right front (1)
        escBrake[yaw > 0 ? 1 : 0] = 1600 * ex2;
        this.tcs = Math.min(this.tcs, 1 - 0.7 * ex2);
        this.escActive = 1;
      } else this.escActive = 0;
    }
    // brakes + rolling resistance (cannot reverse rotation)
    const bt = brake * p.brakeTorque;
    for (let i = 0; i < 4; i++) {
      const wl = wh[i];
      let Tb = bt * (wl.front ? p.brakeBias : 1 - p.brakeBias) / 2;
      if (opts.abs && brake > 0) {
        if (wl.kappa < -0.13 && Math.abs(vxs[i]) > 2.5) wl.abs = Math.max(0.15, wl.abs - dt * 30);
        else wl.abs = Math.min(1, wl.abs + dt * 10);
        Tb *= wl.abs;
      } else wl.abs = 1;
      if (!wl.front) Tb += handbrake * p.handbrakeTorque;
      Tb += escBrake[i];
      if (wl.contact) Tb += (surfRoll[wl.surf] ?? 0.015) * wl.Fz * rw;
      Tb += 2; // bearing friction
      const dOm = (Tb * dt) / Ieff[i];
      if (Math.abs(omegaNew[i]) <= dOm) omegaNew[i] = 0;
      else omegaNew[i] -= Math.sign(omegaNew[i]) * dOm;
      omegaNew[i] = clamp(omegaNew[i], -400, 400);
    }

    // engine follows the driveline when the clutch is locked
    let wdsN = 0;
    for (let i = 0; i < 4; i++) if (this.driven[i]) wdsN += omegaNew[i];
    wdsN /= this.nDriven;
    const wcN = wdsN * ratio;
    if (this.clutchLocked) {
      this.omegaE = wcN;
    } else if (clutch > 0.001 && ratio !== 0) {
      const s1 = Math.sign(this.omegaE - wcN);
      if (s1 !== this._preSlip || Math.abs(this.omegaE - wcN) < 2) {
        // speeds crossed: synchronise; lock if the clutch can hold the torque
        if (s1 !== this._preSlip && s1 !== 0) this.omegaE = Math.max(wcN, 20);
        if (Math.abs(Te) <= clutch * p.clutchMaxTorque && wcN > 20) { this.clutchLocked = true; this.omegaE = wcN; }
      }
    }
    if (this.omegaE < 0) this.omegaE = Math.abs(this.omegaE);
    this.rpm = (this.omegaE * 30) / Math.PI;
    if (this.rpm < p.idleRpm * 0.39 && this.clutchLocked) this.clutchLocked = false;

    // TCS / ESC bookkeeping
    let maxDrivenSlip = 0;
    for (let i = 0; i < 4; i++) if (this.driven[i]) maxDrivenSlip = Math.max(maxDrivenSlip, wh[i].kappa);
    if (opts.tcs && maxDrivenSlip > 0.14 && this.speed > 1) this.tcs = Math.max(0.15, this.tcs - dt * 8);
    else this.tcs = Math.min(1, this.tcs + dt * 2.5);

    // ---- tyre forces with updated spin (pass 2), apply to body ----
    for (let i = 0; i < 4; i++) {
      const wl = wh[i];
      wl.omega = omegaNew[i];
      wl.angle += wl.omega * dt;
      if (wl.angle > 1e4 || wl.angle < -1e4) wl.angle %= Math.PI * 2;
      if (!wl.contact || !fw[i]) continue;
      const vx = vxs[i], vy = vys[i];
      const denom = Math.max(Math.abs(vx), 2.0);
      const kappa = (wl.omega * rw - vx) / denom;
      const alpha = Math.atan2(vy, Math.max(Math.abs(vx), 2.5));
      const a = wl.front ? 0 : 1;
      this.tireForce(kappa, alpha, wl.Fz, a, this.surfMul(surfGrip, wl.surf), f2);
      // low speed: kill creeping when braked/handbraked & nearly stopped
      wl.Fx = f2[0]; wl.Fy = f2[1];
      wl.kappa = kappa; wl.alpha = alpha;
      wl.slip = Math.hypot(clamp(kappa / 0.12, -4, 4), alpha / 0.14) * smoothstep(1, 6, Math.hypot(vx, vy) + Math.abs(wl.omega * rw - vx));
      const F1 = fw[i], L1 = lw[i];
      const fxw = F1[0] * wl.Fx + L1[0] * wl.Fy + ey[0] * wl.Fz;
      const fyw = F1[1] * wl.Fx + L1[1] * wl.Fy + ey[1] * wl.Fz;
      const fzw = F1[2] * wl.Fx + L1[2] * wl.Fy + ey[2] * wl.Fz;
      F[0] += fxw; F[1] += fyw; F[2] += fzw;
      // apply slightly above contact (roll-centre approximation)
      r[0] = wl.cp[0] + ey[0] * 0.14 - pos[0];
      r[1] = wl.cp[1] + ey[1] * 0.14 - pos[1];
      r[2] = wl.cp[2] + ey[2] * 0.14 - pos[2];
      tmp2[0] = fxw; tmp2[1] = fyw; tmp2[2] = fzw;
      cross(r, tmp2, tmp);
      T[0] += tmp[0]; T[1] += tmp[1]; T[2] += tmp[2];
    }

    // ---- aero + gravity ----
    const sp = len(vel);
    const drag = 0.5 * RHO * p.cdA * sp;
    F[0] -= drag * vel[0]; F[1] -= drag * vel[1]; F[2] -= drag * vel[2];
    const vf = dot(vel, ez);
    const down = 0.5 * RHO * p.clA * vf * vf;
    if (down > 0) {
      for (const [share, zOff] of [[p.aeroFrontShare, p.mounts[0][2]], [1 - p.aeroFrontShare, p.mounts[2][2]]]) {
        const fdx = -ey[0] * down * share, fdy = -ey[1] * down * share, fdz = -ey[2] * down * share;
        F[0] += fdx; F[1] += fdy; F[2] += fdz;
        r[0] = ez[0] * zOff; r[1] = ez[1] * zOff; r[2] = ez[2] * zOff;
        tmp2[0] = fdx; tmp2[1] = fdy; tmp2[2] = fdz;
        cross(r, tmp2, tmp); T[0] += tmp[0]; T[1] += tmp[1]; T[2] += tmp[2];
      }
    }
    F[1] -= p.mass * G;

    // ---- integrate (semi-implicit Euler) ----
    const im = 1 / p.mass;
    vel[0] += F[0] * im * dt; vel[1] += F[1] * im * dt; vel[2] += F[2] * im * dt;
    // angular, in body frame
    const Tb = this.toBody(T, [0, 0, 0]);
    const wb = this.toBody(w, [0, 0, 0]);
    const I = p.inertia;
    const Iw = [I[0] * wb[0], I[1] * wb[1], I[2] * wb[2]];
    const gyro = cross(wb, Iw, [0, 0, 0]);
    wb[0] += ((Tb[0] - gyro[0]) / I[0]) * dt;
    wb[1] += ((Tb[1] - gyro[1]) / I[1]) * dt;
    wb[2] += ((Tb[2] - gyro[2]) / I[2]) * dt;
    // light angular damping (air / chassis)
    const ad = Math.exp(-0.35 * dt);
    wb[0] *= ad; wb[1] *= ad; wb[2] *= ad;
    this.toWorld(wb, w);

    // collisions (rails, obstacles, body vs ground) as impulses
    this.collide(dt);

    pos[0] += vel[0] * dt; pos[1] += vel[1] * dt; pos[2] += vel[2] * dt;
    // quaternion integrate
    const q = this.q;
    const qw = q[0], qx = q[1], qy = q[2], qz = q[3];
    const hx = w[0] * dt * 0.5, hy = w[1] * dt * 0.5, hz = w[2] * dt * 0.5;
    q[0] = qw - hx * qx - hy * qy - hz * qz;
    q[1] = qx + hx * qw + hy * qz - hz * qy;
    q[2] = qy + hy * qw + hz * qx - hx * qz;
    q[3] = qz + hz * qw + hx * qy - hy * qx;
    const ql = Math.hypot(q[0], q[1], q[2], q[3]);
    q[0] /= ql; q[1] /= ql; q[2] /= ql; q[3] /= ql;

    // ---- auto gearbox ----
    if (auto && !shifting && this.gear > 0) this.autoShift(throttle, brake, fwdSpeed);

    // ---- sanity ----
    this.sanity();
    this.odometer += Math.abs(fwdSpeed) * dt;
    this.simTime = (this.simTime || 0) + dt;
    this.fuel = Math.max(0.05, this.fuel - thr * dt * 0.000012 - dt * 0.000001);
    this.engineTemp += ((0.45 + 0.25 * thr * (this.rpm / p.limiter)) - this.engineTemp) * dt * 0.01;
  }

  requestShift(target, fwdSpeed) {
    if (this.shiftTimer > 0) return;
    target = clamp(target, -1, 6);
    if (target === this.gear) return;
    if (target < 0 && fwdSpeed > 2) return; // no reverse while rolling forward
    if (this.gear < 0 && target > 0 && fwdSpeed < -2) return;
    // over-rev protection: refuse a downshift that would spin the engine past the limiter
    if (target > 0 && this.gear > 0 && target < this.gear) {
      const om = (fwdSpeed || 0) / this.p.wheelRadius; // road speed (ignores wheelspin)
      if (Math.abs(om * this.gearRatio(target)) * 30 / Math.PI > this.p.limiter + 500) return;
    }
    this.shiftTarget = target;
    this.shiftTimer = target > this.gear && this.gear > 0 ? 0.11 : 0.16;
    if (target === 0 || this.gear === 0) this.shiftTimer = 0.05;
    this.clutchLocked = false;
    this.shifted = (this.shifted || 0) + 1;
  }

  autoShift(throttle, brake, fwdSpeed) {
    const p = this.p;
    // rpm from wheel speed (not slipping wheels) for a stable decision
    let free = 0, n = 0;
    for (let i = 0; i < 4; i++) if (!this.driven[i] || p.drivetrain === 'AWD') { free += this.wheels[i].omega; n++; }
    const wheelOm = n ? free / n : 0;
    const rpmAt = (g) => Math.abs(wheelOm * this.gearRatio(g)) * 30 / Math.PI;
    const RL = p.redline;
    const up = lerp(0.667 * RL, 0.955 * RL, smoothstep(0.2, 0.9, throttle));
    this.sinceShift = (this.sinceShift || 0);
    const ground = rpmAt(this.gear);
    if (this.gear < 6 && fwdSpeed > 3 && (ground > up || (this.rpm > p.limiter - 80 && ground > up * 0.78))) {
      this.requestShift(this.gear + 1, fwdSpeed);
      this.lastUpshift = this.simTime || 0;
    } else if (this.gear > 1) {
      const since = (this.simTime || 0) - (this.lastUpshift || -9);
      const down = brake > 0.2 ? 0.5 * RL : lerp(0.295 * RL, 0.55 * RL, throttle);
      if ((since > 1.5 || brake > 0.2) && ground < down && rpmAt(this.gear - 1) < 0.885 * RL) this.requestShift(this.gear - 1, fwdSpeed);
    }
  }

  // Impulse-based contact for guardrails, obstacles and the body vs ground.
  collide(dt) {
    const W = this.world;
    const p = this.p;
    const pos = this.pos, vel = this.vel, w = this.angVel;
    const pts = p.bodyPoints || Vehicle.BODY_POINTS;
    const wp = [0, 0, 0], r = [0, 0, 0], n = [0, 0, 0];
    let maxImp = 0;
    this.contacts = this.contacts || [];
    this.contacts.length = 0;
    this._cg = this._cg || {};
    this._near = this._near || [];
    const g = this._cg;
    const ey = this.axis(1);
    const tilted = ey[1] < 0.75;
    for (let k = 0; k < pts.length; k++) {
      if (k >= 4 && !tilted && k < 8) continue; // roof points only matter when tipping
      const bp = pts[k];
      this.toWorld(bp, r);
      wp[0] = r[0] + pos[0]; wp[1] = r[1] + pos[1]; wp[2] = r[2] + pos[2];
      // --- ground penetration ---
      W.ground(wp[0], wp[2], this.wheels[k & 3].hint, g);
      const pen = g.h - wp[1];
      if (pen > 0) {
        n[0] = g.nx; n[1] = g.ny; n[2] = g.nz;
        if (this.contacts.length < 8 && (k < 4 || k >= 8)) {
          const vp = cross(w, r, this._vp || (this._vp = [0, 0, 0]));
          const sl = Math.hypot(vp[0] + vel[0], vp[2] + vel[2]);
          if (sl > 5) this.contacts.push({ x: wp[0], y: g.h + 0.02, z: wp[2], nx: g.nx, nz: g.nz, slide: sl, imp: 0, kind: 'ground' });
        }
        const imp = this.applyImpulse(r, n, 0.05, 0.5);
        pos[1] += Math.min(pen, 0.05) * 0.5;
        maxImp = Math.max(maxImp, imp);
      }
      if (k >= 4 && k < 8) continue;
      // --- road-edge limits: guardrails where the road has them, an invisible
      // wall (marked by delineator posts) everywhere else: the car stays on the road ---
      const lat = g.lateral;
      const side = Math.sign(lat) || 1;
      const RAIL = W.railOffset || 7.75;
      const rail = W.railAt ? W.railAt(g.f, side) : false;
      const lim = rail ? RAIL - 0.08 : (W.wallOffset || 0);
      if (lim > 0 && Math.abs(lat) > lim && W.road && g.dist < lim + 40) {
        const fr = W.road.frameAt(g.f, this._fr || (this._fr = {}));
        if (!rail || wp[1] < fr.y + 1.2) {
          n[0] = -side * fr.rx; n[1] = 0; n[2] = -side * fr.rz;
          const pen2 = Math.abs(lat) - lim;
          // sliding speed along the barrier at this point (sparks / scrape sound)
          const vp = cross(w, r, this._vp || (this._vp = [0, 0, 0]));
          const vx = vp[0] + vel[0], vy = vp[1] + vel[1], vz = vp[2] + vel[2];
          const vn = vx * n[0] + vz * n[2];
          const slide = Math.hypot(vx - vn * n[0], vy, vz - vn * n[2]);
          const imp = this.applyImpulse(r, n, rail ? 0.25 : 0.2, rail ? 0.35 : 0.22);
          const push = Math.min(pen2, 0.5) * 0.6;
          pos[0] += n[0] * push; pos[2] += n[2] * push;
          maxImp = Math.max(maxImp, imp);
          if (this.contacts.length < 8) this.contacts.push({ x: wp[0] + n[0] * 0.02, y: wp[1], z: wp[2] + n[2] * 0.02, nx: n[0], nz: n[2], slide, imp, kind: rail ? 'rail' : 'wall' });
        }
      }
    }
    // --- obstacles (trees, poles, buildings as circles) ---
    if (W.obstaclesNear) {
      const near = W.obstaclesNear(pos[0], pos[2], 3.2, (this._near.length = 0, this._near));
      for (const ob of near) {
        for (let k = 0; k < 4; k++) {
          const bp = pts[k + 8];
          this.toWorld(bp, r);
          const px = r[0] + pos[0], pz = r[2] + pos[2];
          const dx = px - ob.x, dz = pz - ob.z;
          const dd = Math.hypot(dx, dz);
          if (dd < ob.r && dd > 1e-6) {
            n[0] = dx / dd; n[1] = 0; n[2] = dz / dd;
            const imp = this.applyImpulse(r, n, 0.2, 0.4);
            pos[0] += n[0] * (ob.r - dd) * 0.7; pos[2] += n[2] * (ob.r - dd) * 0.7;
            maxImp = Math.max(maxImp, imp);
          }
        }
      }
    }
    this.impact = maxImp;
    if (maxImp > 0) this.impactAccum += maxImp;
  }

  // r: lever arm (world, from CG). n: contact normal. returns delta-v.
  applyImpulse(r, n, e, mu) {
    const vel = this.vel, w = this.angVel, p = this.p;
    const vp = cross(w, r, [0, 0, 0]);
    vp[0] += vel[0]; vp[1] += vel[1]; vp[2] += vel[2];
    const vn = dot(vp, n);
    if (vn >= 0) return 0;
    const im = 1 / p.mass;
    const k = (dir) => {
      const rn = cross(r, dir, [0, 0, 0]);
      const rb = this.toBody(rn);
      rb[0] /= p.inertia[0]; rb[1] /= p.inertia[1]; rb[2] /= p.inertia[2];
      const iw = this.toWorld(rb);
      const c = cross(iw, r, [0, 0, 0]);
      return im + dot(dir, c);
    };
    const j = (-(1 + e) * vn) / k(n);
    this._impulse(r, [n[0] * j, n[1] * j, n[2] * j]);
    // friction
    const vt = [vp[0] - vn * n[0], vp[1] - vn * n[1], vp[2] - vn * n[2]];
    const vtl = len(vt);
    if (vtl > 1e-4) {
      const t = [-vt[0] / vtl, -vt[1] / vtl, -vt[2] / vtl];
      const jt = Math.min(mu * j, vtl / k(t));
      this._impulse(r, [t[0] * jt, t[1] * jt, t[2] * jt]);
    }
    return j * im;
  }
  _impulse(r, J) {
    const p = this.p;
    const im = 1 / p.mass;
    this.vel[0] += J[0] * im; this.vel[1] += J[1] * im; this.vel[2] += J[2] * im;
    const tq = cross(r, J, [0, 0, 0]);
    const tb = this.toBody(tq);
    tb[0] /= p.inertia[0]; tb[1] /= p.inertia[1]; tb[2] /= p.inertia[2];
    const dw = this.toWorld(tb);
    this.angVel[0] += dw[0]; this.angVel[1] += dw[1]; this.angVel[2] += dw[2];
  }

  sanity() {
    const ok = (a) => a.every((v) => Number.isFinite(v));
    let bad = !ok(this.pos) || !ok(this.vel) || !ok(this.angVel) || !ok(this.q) || !Number.isFinite(this.omegaE);
    for (const wl of this.wheels) if (!Number.isFinite(wl.omega)) bad = true;
    if (bad) {
      const lg = this.lastGood;
      this.pos = lg.pos.slice(); this.q = lg.q.slice(); this.vel = [0, 0, 0]; this.angVel = [0, 0, 0];
      for (const wl of this.wheels) { wl.omega = 0; wl.comp = wl.compPrev = 0.08; }
      this.omegaE = (this.p.idleRpm * Math.PI) / 30;
      this.nanRecoveries = (this.nanRecoveries || 0) + 1;
      return;
    }
    // clamp extremes
    const sp = len(this.vel);
    if (sp > 125) { const s = 125 / sp; this.vel[0] *= s; this.vel[1] *= s; this.vel[2] *= s; }
    const wa = len(this.angVel);
    if (wa > 12) { const s = 12 / wa; this.angVel[0] *= s; this.angVel[1] *= s; this.angVel[2] *= s; }
    this._goodCounter = (this._goodCounter || 0) + 1;
    if (this._goodCounter % 60 === 0) this.saveGood();
  }

  get upright() { return this.axis(1)[1]; }
}

// Body collision points (body frame): 4 low corners, 4 roof corners, 4 mid-height corners
Vehicle.BODY_POINTS = [
  [0.86, -0.33, 2.1], [-0.86, -0.33, 2.1], [0.86, -0.33, -2.15], [-0.86, -0.33, -2.15],
  [0.62, 0.76, 0.3], [-0.62, 0.76, 0.3], [0.62, 0.76, -0.75], [-0.62, 0.76, -0.75],
  [0.92, -0.05, 2.15], [-0.92, -0.05, 2.15], [0.92, -0.05, -2.2], [-0.92, -0.05, -2.2],
];

// Flat test world (for unit tests)
export class FlatWorld {
  // mu scales asphalt grip; surf picks the surface type under every wheel
  constructor(mu = 1, surf = 0) { this.surf = surf; this.surfGrip = [mu, 0.72, 0.6, 0.55, 0.7, 0.76]; this.surfRoll = [0.012, 0.03, 0.05, 0.07, 0.03, 0.022]; }
  ground(x, z, hint, o) { o.h = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.surf = this.surf; o.f = 0; o.lateral = 0; o.onRoad = true; return o; }
}
