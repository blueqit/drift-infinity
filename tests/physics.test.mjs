// Headless physics tests for the vehicle model (node tests/physics.test.mjs)
import { Vehicle, FlatWorld } from '../js/physics/vehicle.js';
import { DEFAULT_TUNE } from '../js/physics/params.js';
import { gripFor, SURF } from '../js/world/world.js';

const DT = 1 / 240;
const results = {};
let failures = 0;
function check(name, cond, detail) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
  if (!cond) failures++;
}
function mk(tune = {}) {
  const v = new Vehicle(new FlatWorld(1), { ...DEFAULT_TUNE, ...tune });
  v.reset(0, 0, 0, 0);
  return v;
}
const OPTS = { auto: true, abs: true, tcs: false, esc: false };
function run(v, seconds, inputFn, opts = OPTS, each) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    const t = i * DT;
    v.step(DT, inputFn(t, v), opts);
    if (each && each(t, v) === false) return t;
  }
  return seconds;
}
const kmh = (v) => v.forwardSpeed * 3.6;
const finite = (v) => [...v.pos, ...v.vel, ...v.angVel, ...v.q].every(Number.isFinite);

// 1. settle at rest
{
  const v = mk();
  run(v, 4, () => ({ throttle: 0, brake: 0, steer: 0 }));
  const drift = Math.hypot(v.pos[0], v.pos[2]);
  const y = v.pos[1];
  check('rest/settle', finite(v) && drift < 0.05 && Math.abs(v.vel[1]) < 0.01, `ride height ${y.toFixed(3)} m, horizontal creep ${drift.toFixed(4)} m, loads ${v.wheels.map((w) => w.Fz.toFixed(0)).join('/')} N`);
  results.restLoads = v.wheels.map((w) => Math.round(w.Fz));
}

// 2. 0-100 km/h (with and without traction control)
for (const tcs of [false, true]) {
  const v = mk();
  run(v, 1, () => ({ throttle: 0 }));
  let t100 = null, t60 = null;
  run(v, 15, () => ({ throttle: 1 }), { ...OPTS, tcs }, (t, c) => {
    if (t60 === null && kmh(c) >= 60) t60 = t;
    if (kmh(c) >= 100) { t100 = t; return false; }
  });
  results['0-100' + (tcs ? '_tcs' : '')] = t100;
  check(`0-100 km/h (TCS ${tcs ? 'on' : 'off'})`, t100 !== null && t100 > 3.5 && t100 < 7.5, `${t100?.toFixed(2)} s (0-60: ${t60?.toFixed(2)} s), gear ${v.gear}, rpm ${v.rpm.toFixed(0)}`);
}

// 3. top speed
{
  const v = mk();
  let vmax = 0, gearAtMax = 0, rpmAtMax = 0;
  run(v, 120, () => ({ throttle: 1 }), { ...OPTS, tcs: true }, (t, c) => { if (kmh(c) > vmax) { vmax = kmh(c); gearAtMax = c.gear; rpmAtMax = c.rpm; } });
  results.topSpeed = vmax;
  check('top speed', vmax > 230 && vmax < 320 && finite(v), `${vmax.toFixed(1)} km/h in gear ${gearAtMax} @ ${rpmAtMax.toFixed(0)} rpm; drift from line ${Math.abs(v.pos[2]).toFixed(2)} m`);
}

// 4. braking 100-0 (ABS on / off)
for (const abs of [true, false]) {
  const v = mk();
  run(v, 20, () => ({ throttle: 1 }), { ...OPTS, tcs: true }, (t, c) => kmh(c) < 101);
  // coast to exactly ~100
  const x0 = v.pos[0], z0 = v.pos[2];
  const v0 = kmh(v);
  let stopT = null;
  run(v, 10, () => ({ throttle: 0, brake: 1 }), { ...OPTS, abs, auto: false }, (t, c) => { if (c.speed < 0.3) { stopT = t; return false; } });
  const dist = Math.hypot(v.pos[0] - x0, v.pos[2] - z0) * (100 / v0) ** 2;
  results['brake100' + (abs ? '' : '_noabs')] = dist;
  check(`braking 100-0 (ABS ${abs ? 'on' : 'off'})`, dist > 28 && dist < 52 && finite(v), `${dist.toFixed(1)} m in ${stopT?.toFixed(2)} s (from ${v0.toFixed(1)} km/h, normalised), yaw drift ${(Math.abs(v.heading) * 57.3).toFixed(1)}°`);
}

// 5. steady-state cornering: fixed steering, speed sweep; lateral accel from
// the rate of change of the velocity direction (path curvature), stable states only
{
  let maxLatG = 0, report = '';
  for (const target of [40, 60, 80, 100, 120]) {
    const v = mk({});
    run(v, 20, (t, c) => ({ throttle: kmh(c) < target ? 1 : 0 }), { ...OPTS, tcs: true }, (t, c) => kmh(c) < target);
    const vt = target / 3.6, Rt = vt * vt / (0.9 * 9.81), steer = Math.min(1, (2.6 / Rt) * 1.1 / (42 * Math.PI / 180));
    let prevH = null, latSum = 0, n = 0, betaMax = 0;
    run(v, 8, (t, c) => {
      const e = target - kmh(c);
      return { throttle: Math.max(0, Math.min(1, e * 0.2 + 0.3)), brake: 0, steer };
    }, { ...OPTS, tcs: true }, (t, c) => {
      const h = Math.atan2(c.vel[2], c.vel[0]);
      if (t > 5 && prevH !== null) {
        let dh = h - prevH; if (dh > Math.PI) dh -= 2 * Math.PI; if (dh < -Math.PI) dh += 2 * Math.PI;
        latSum += Math.abs(dh / DT * c.speed); n++;
        betaMax = Math.max(betaMax, Math.abs(c.slipAngle) * 57.3);
      }
      prevH = h;
    });
    const latG = latSum / n / 9.81;
    const roll = Math.asin(v.axis(0)[1]) * 57.3;
    if (betaMax < 8) maxLatG = Math.max(maxLatG, latG);
    report += ` | ${target}km/h steer ${(steer * 42).toFixed(1)}°: ${latG.toFixed(2)}g beta ${betaMax.toFixed(1)}° roll ${roll.toFixed(1)}°`;
    if (!finite(v)) maxLatG = -1;
  }
  results.maxLatG = maxLatG;
  check('steady-state cornering', maxLatG > 0.7 && maxLatG < 1.35, `max stable ${maxLatG.toFixed(2)} g${report}`);
}

// 6. handbrake drift initiation, countersteer hold, then recovery
{
  const v = mk({});
  run(v, 12, (t, c) => ({ throttle: kmh(c) < 70 ? 1 : 0.3 }), { ...OPTS, tcs: true }, (t, c) => kmh(c) < 70);
  // drop to 2nd (manual), as a driver would before a drift
  v.requestShift(2, v.forwardSpeed); run(v, 0.3, () => ({ throttle: 0.4 }), { ...OPTS, auto: false });
  let maxBeta = 0, phase = '', recovered = null, driftTime = 0;
  const T = 9;
  run(v, T, (t, c) => {
    const beta = c.slipAngle; // + = sliding left (nose pointing right of travel)
    if (t < 0.5) return { throttle: 0.3, steer: 0.8, handbrake: t < 0.45 ? 1 : 0 };
    if (t < 4.0) {
      // drift hold: align the front wheels with the direction of travel,
      // let it rotate up to ~32° then catch it
      const target = 32 / 57.3;
      const steer = Math.max(-1, Math.min(1, -beta / 0.733 + (target - beta) * 1.2 + c.angVel[1] * 0.08));
      const thr = Math.max(0.35, Math.min(1, 0.8 + (target - beta) * 3));
      return { throttle: thr, steer };
    }
    // recovery: ease off, steer straight with slip-angle correction
    const steer = Math.max(-1, Math.min(1, -beta * 1.2 + c.angVel[1] * 0.25));
    return { throttle: 0.15, steer };
  }, { ...OPTS, tcs: false, abs: false, auto: false }, (t, c) => {
    const b = Math.abs(c.slipAngle) * 57.3;
    if (t > 0.3 && t < 4) { maxBeta = Math.max(maxBeta, b); if (b > 15) driftTime += DT; }
    if (t > 4 && recovered === null && b < 4 && Math.abs(c.angVel[1]) < 0.15) recovered = t - 4;
  });
  results.driftMaxBeta = maxBeta; results.driftTime = driftTime; results.driftRecovery = recovered;
  check('handbrake drift + recovery', maxBeta > 20 && driftTime > 1.0 && recovered !== null && v.upright > 0.9 && finite(v) && v.speed > 5,
    `peak slip angle ${maxBeta.toFixed(1)}°, >15° for ${driftTime.toFixed(2)} s, recovered in ${recovered?.toFixed(2)} s, exit speed ${kmh(v).toFixed(0)} km/h`);
}

// 7. stability: random abusive inputs for 60 s, no NaN, no explosion
{
  const v = mk({});
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let cur = { throttle: 1, brake: 0, steer: 0, handbrake: 0 };
  let maxW = 0, maxV = 0;
  run(v, 60, (t, c) => {
    if (Math.floor(t * 4) !== Math.floor((t - DT) * 4)) cur = { throttle: rnd() > 0.3 ? 1 : 0, brake: rnd() > 0.85 ? 1 : 0, steer: rnd() * 2 - 1, handbrake: rnd() > 0.85 ? 1 : 0, shiftUp: false };
    return cur;
  }, { ...OPTS, tcs: false, abs: false }, (t, c) => { maxW = Math.max(maxW, Math.hypot(...c.angVel)); maxV = Math.max(maxV, c.speed); });
  check('stability under random input (60 s)', finite(v) && !v.nanRecoveries && maxW < 12 && maxV < 100, `max |ω| ${maxW.toFixed(2)} rad/s, max v ${(maxV * 3.6).toFixed(0)} km/h, NaN recoveries ${v.nanRecoveries || 0}`);
}

// 8. drivetrain/diff variants quick launch
for (const [dtn, diff] of [['AWD', 'LSD'], ['FWD', 'OPEN'], ['RWD', 'LOCKED'], ['RWD', 'OPEN']]) {
  const v = mk({ drivetrain: dtn, diff });
  let t100 = null;
  run(v, 15, () => ({ throttle: 1 }), { ...OPTS, tcs: true }, (t, c) => { if (kmh(c) >= 100) { t100 = t; return false; } });
  check(`launch ${dtn}/${diff}`, t100 !== null && t100 < 9 && finite(v), `0-100 ${t100?.toFixed(2)} s`);
}

// 9. surface types: braking distance 80-0 (ABS) on dry asphalt, wet asphalt,
// desert dirt, gravel and snow must be ordered and plausible
{
  const cases = [['dry asphalt', SURF.ASPHALT, 0, 0, 14, 30], ['wet asphalt', SURF.ASPHALT, 1, 0, 18, 42], ['dirt', SURF.DIRT, 0, 0, 17, 40], ['gravel', SURF.GRAVEL, 0, 0, 18, 44], ['snow', SURF.ASPHALT, 0, 1, 30, 80]];
  const d = {};
  for (const [name, surf, wet, snow, lo, hi] of cases) {
    const w = new FlatWorld(1, surf);
    const g = gripFor(wet, snow); w.surfGrip = g;
    const v = new Vehicle(w, { ...DEFAULT_TUNE }); v.reset(0, 0, 0, 0);
    run(v, 25, () => ({ throttle: 1 }), { ...OPTS, tcs: true }, (t, c) => kmh(c) < 81);
    const x0 = v.pos[0], z0 = v.pos[2], v0 = kmh(v);
    run(v, 15, () => ({ throttle: 0, brake: 1 }), { ...OPTS, abs: true, auto: false }, (t, c) => c.speed > 0.3);
    const dist = Math.hypot(v.pos[0] - x0, v.pos[2] - z0) * (80 / v0) ** 2;
    d[name] = dist;
    check(`surface braking 80-0 on ${name}`, dist > lo && dist < hi && finite(v), `${dist.toFixed(1)} m (grip ${g[surf].toFixed(2)})`);
  }
  results.surfaceBraking = Object.fromEntries(Object.entries(d).map(([k, x]) => [k, +x.toFixed(1)]));
  check('surface ordering dry < wet, dirt, gravel < snow', d['dry asphalt'] < d['wet asphalt'] && d['dry asphalt'] < d['dirt'] && d['dirt'] < d['snow'] && d['gravel'] < d['snow'] && d['wet asphalt'] < d['snow'], JSON.stringify(results.surfaceBraking));
}

// 10. steering direction: steer -1 (LEFT input) must yaw the car to the left
// (+Y yaw rate in the body frame where +X is left) and move it to its left
{
  for (const [name, steer, sign] of [['left', -1, 1], ['right', 1, -1]]) {
    const v = mk();
    run(v, 6, (t, c) => ({ throttle: kmh(c) < 40 ? 1 : 0 }), { ...OPTS, tcs: true });
    const h0 = v.heading;
    const left0 = v.axis(0).slice(), p0 = v.pos.slice();
    let yawSum = 0;
    run(v, 1.0, () => ({ throttle: 0.3, steer: steer * 0.5 }), OPTS, (t, c) => { yawSum += c.angVel[1] * DT; });
    const lateral = (v.pos[0] - p0[0]) * left0[0] + (v.pos[2] - p0[2]) * left0[2]; // + = moved to the car's left
    let dh = v.heading - h0; if (dh > Math.PI) dh -= 2 * Math.PI; if (dh < -Math.PI) dh += 2 * Math.PI;
    check(`steer ${name} turns ${name}`, Math.sign(yawSum) === sign && Math.sign(lateral) === sign, `yaw ${(yawSum * 57.3).toFixed(1)}°, lateral ${lateral.toFixed(2)} m (+ = left), world heading change ${(dh * 57.3).toFixed(1)}°`);
  }
}

// performance
{
  const v = mk();
  const t0 = performance.now();
  run(v, 30, (t) => ({ throttle: 1, steer: Math.sin(t) * 0.3 }));
  const ms = performance.now() - t0;
  console.log(`perf: 30 s sim (${30 / DT} steps) in ${ms.toFixed(0)} ms -> ${(ms / (30 / DT) * 1000).toFixed(1)} us/step`);
}
console.log('RESULTS', JSON.stringify(results));
if (failures) { console.log(`${failures} FAILED`); process.exit(1); } else console.log('ALL PASS');
