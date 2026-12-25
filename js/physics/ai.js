// Autopilot: pure-pursuit steering + curvature-based speed planning, with an
// optional drift state machine (handbrake entry, slip-angle hold, recovery).
// Used for the menu attract mode and headless tests.
import { clamp, wrapAngle } from '../util.js';
import { DS } from '../world/road.js';

export class AutoPilot {
  constructor(world, opts = {}) {
    this.world = world;
    this.lane = opts.lane ?? 0;
    this.aggr = opts.aggr ?? 0.8; // fraction of grip used
    this.drift = opts.drift ?? false;
    this.maxSpeed = opts.maxSpeed ?? 45;
    this.fr = {};
    this.phase = 'grip';
    this.timer = 0;
    this.cool = 0;
    this.stuck = 0;
  }

  // curvature ahead (signed) averaged over a window
  curvAhead(f, d0, d1) {
    const road = this.world.road;
    let s = 0, n = 0;
    for (let d = d0; d <= d1; d += 4) { s += road.frameAt(f + d / DS, this.fr).k; n++; }
    return s / n;
  }

  control(car, dt) {
    const road = this.world.road;
    const pos = car.pos;
    const f = car.wheels[0].hint >= 0 ? car.wheels[0].hint : road.nearest(pos[0], pos[2], -1, {}).f;
    const v = Math.max(car.speed, 0.1);
    const h = car.heading;
    const beta = car.slipAngle; // + = travelling left of the nose (car rotated right)
    const look = 6 + v * 0.45;
    const tf = road.frameAt(f + look / DS, this.fr);
    // aim slightly to the inside of the bend when drifting
    const tx = tf.x + tf.rx * this.lane, tz = tf.z + tf.rz * this.lane;
    const tAng = Math.atan2(tz - pos[2], tx - pos[0]);
    const ang = wrapAngle(tAng - h);
    const Ld = Math.hypot(tx - pos[0], tz - pos[2]);
    const kappa = (2 * Math.sin(ang)) / Math.max(Ld, 1);
    let steer = Math.atan(kappa * 2.6) / car.p.steerLock - beta * 0.4;
    // speed plan
    let vt = 1e9;
    for (let d = 5; d < 25 + (v * v) / 14; d += 6) {
      const k = Math.abs(road.frameAt(f + d / DS, this.fr).k);
      const allowed = Math.sqrt((9.81 * this.aggr) / Math.max(k, 1e-4));
      vt = Math.min(vt, Math.sqrt(allowed * allowed + 2 * 6.5 * Math.max(0, d - 8)));
    }
    vt = Math.min(vt, this.maxSpeed);
    // drift mode: arrive at a tight bend at a speed where a handbrake entry works
    if (this.drift && this.phase === 'grip') {
      let kMax = 0;
      for (let d = 10; d < 25 + (v * v) / 16; d += 6) kMax = Math.max(kMax, Math.abs(road.frameAt(f + d / DS, this.fr).k));
      if (kMax > 1 / 130) vt = Math.min(vt, 22);
    }
    const e = vt - v;
    let throttle = clamp(e * 0.35 + 0.25, 0, 1);
    let brake = clamp(-e * 0.18, 0, 1);
    if (brake > 0.05) throttle = 0;
    let handbrake = 0;
    // grip driving: catch slides by aligning the wheels with travel and lifting
    if (Math.abs(beta) > 0.08) {
      steer -= (beta / car.p.steerLock) * 0.45;
      throttle *= clamp(1 - (Math.abs(beta) - 0.08) * 4, 0.1, 1);
    }

    if (this.drift) {
      this.cool -= dt;
      const kA = this.curvAhead(f, 6, 30);
      const dir = Math.sign(kA); // + = right-hand bend
      if (this.phase === 'grip') {
        if (Math.abs(kA) > 1 / 130 && v > 11 && v < 27 && this.cool <= 0 && Math.abs(beta) < 0.1) { this.phase = 'entry'; this.timer = 0; this.dir = dir; }
      }
      if (this.phase === 'entry') {
        this.timer += dt;
        handbrake = this.timer < 0.22 ? 1 : 0;
        steer = this.dir * 0.75; throttle = 0.45; brake = 0;
        if (this.timer > 0.35 || Math.abs(beta) > 0.3) { this.phase = 'hold'; this.timer = 0; }
      } else if (this.phase === 'hold') {
        this.timer += dt;
        // velocity direction vs. path direction
        const velAng = Math.atan2(car.vel[2], car.vel[0]);
        const ev = wrapAngle(tAng - velAng); // + = need to turn velocity right
        const target = this.dir * clamp(0.38 + ev * this.dir * 0.6, 0.18, 0.6);
        steer = clamp(-beta / car.p.steerLock + (target - beta) * 1.1 + car.angVel[1] * 0.06, -1, 1);
        throttle = clamp(0.72 + (target - beta) * this.dir * 2.6, 0.3, 1);
        brake = 0;
        const kNow = this.curvAhead(f, 0, 16);
        if (Math.abs(beta) > 0.95 || this.timer > 4.5 || (!this.forceHold && (Math.abs(kNow) < 1 / 160 || Math.sign(kNow) !== this.dir)) || v < 7) { this.phase = 'exit'; this.timer = 0; }
      } else if (this.phase === 'exit') {
        this.timer += dt;
        steer = clamp(-beta * 1.3 / car.p.steerLock + steer * 0.4, -1, 1);
        throttle = Math.min(throttle, 0.3);
        if ((Math.abs(beta) < 0.08 && Math.abs(car.angVel[1]) < 0.3) || this.timer > 2.5) { this.phase = 'grip'; this.cool = 1.2; }
      }
    }
    // facing the wrong way / stuck -> request a reset (the game handles it)
    const fwdRoad = wrapAngle(tf.h - h);
    this.stuck = (Math.abs(fwdRoad) > 1.6 || v < 1.5) ? this.stuck + dt : 0;
    this.wantReset = this.stuck > 2.5;
    if (this.wantReset) this.phase = 'grip';
    return { throttle, brake, steer: clamp(steer, -1, 1), handbrake, clutch: 0 };
  }
}
