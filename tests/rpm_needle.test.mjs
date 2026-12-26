// Tachometer needle robustness (node tests/rpm_needle.test.mjs).
// Drives every vehicle through the cases that broke the v2 needle - full
// throttle into the rev limiter, up/down shifts, reverse, neutral revving,
// a stall attempt, NaN / Infinity rpm and long frame spikes - and feeds the
// engine rpm to the same NeedleDamper + needleAngle the cockpit uses.
// The needle must stay finite, inside the dial sweep, never jump across the
// dial in one frame, and track the engine when frames are regular.
import { Vehicle, FlatWorld } from '../js/physics/vehicle.js';
import { defaultTune, VEHICLE_IDS, buildParams } from '../js/physics/params.js';
import { NeedleDamper, needleAngle, tachRange, DIAL_START, DIAL_SWEEP } from '../js/render/gauge.js';

let failures = 0;
function check(name, cond, detail) { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!cond) failures++; }
const A_MAX = DIAL_START - Math.PI / 2, A_MIN = DIAL_START - DIAL_SWEEP - Math.PI / 2;

// 1. the v2 integrator really was unstable at low frame rates (documents the bug)
{
  const n = { x: 0, v: 0 };
  const dt = 0.05, w = 26;
  let maxX = 0;
  for (let i = 0; i < 40; i++) { const a = w * w * (3000 - n.x) - 2 * w * n.v * 0.85; n.v += a * dt; n.x += n.v * dt; maxX = Math.max(maxX, Math.abs(n.x)); }
  check('v2 needle spring diverges at 20 fps (root cause)', maxX > 9000, `|x| reached ${maxX.toExponential(2)} rpm for a 3000 rpm target`);
}

// 2. the damper itself: any dt, any input
{
  const d = new NeedleDamper(0, 9000, 24);
  let ok = true, worst = 0;
  const inputs = [3000, 9500, -50, NaN, Infinity, -Infinity, 8000, 0, 1e9, 4000];
  const dts = [1 / 120, 1 / 60, 1 / 30, 0.05, 0.1, 0.25, 0.5, 2, 0, -1, NaN];
  for (const x of inputs) for (const dt of dts) {
    const v = d.update(x, dt);
    const a = needleAngle(v, 9000);
    if (!Number.isFinite(v) || v < 0 || v > 9000 || !(a <= A_MAX + 1e-9 && a >= A_MIN - 1e-9)) ok = false;
    worst = Math.max(worst, v);
  }
  check('damper stays finite and in range for hostile input/dt', ok, `max value ${worst.toFixed(0)}`);
  const e = new NeedleDamper(0, 9000, 24); e.reset(1000);
  let over = 0;
  for (let i = 0; i < 300; i++) over = Math.max(over, e.update(6000, 1 / 60));
  check('damper does not overshoot a step (critically damped)', over <= 6000 + 1e-6 && Math.abs(e.x - 6000) < 5, `peak ${over.toFixed(1)}, final ${e.x.toFixed(1)}`);
}

// 3. every vehicle through the abuse script
const DT = 1 / 240;
for (const id of VEHICLE_IDS) {
  const p = buildParams(defaultTune(id));
  const tr = tachRange(p);
  const v = new Vehicle(new FlatWorld(1), defaultTune(id));
  v.reset(0, 0, 0, 0);
  const needle = new NeedleDamper(0, tr.max, 24);
  let t = 0, frameAcc = 0, frame = 0, prevA = needleAngle(0, tr.max);
  let bad = 0, maxJump = 0, maxLag = 0, nanSeen = 0, limiterHits = 0, rpmMax = 0, rpmMin = 1e9;
  const phases = [
    // [seconds, input, opts, label]
    [6, { throttle: 1 }, { auto: false, abs: true, tcs: false }, 'limiter in 1st'],
    [0.01, { shiftUp: true }, { auto: false }, 'shift up'],
    [4, { throttle: 1 }, { auto: false }, '2nd to limiter'],
    [0.01, { shiftDown: true }, { auto: false }, 'downshift at high rpm'],
    [3, { throttle: 0.3 }, { auto: false }, 'part throttle'],
    [4, { brake: 1 }, { auto: false, abs: true }, 'brake in gear (stall attempt)'],
    [0.01, { shiftDown: true }, { auto: false }, 'to neutral'],
    [0.01, { shiftDown: true }, { auto: false }, 'to reverse'],
    [3, { throttle: 1 }, { auto: false }, 'reverse full throttle'],
    [2, { brake: 1 }, { auto: false }, 'stop'],
    [0.01, { shiftUp: true }, { auto: false }, 'reverse -> neutral'],
    [3, { throttle: 1 }, { auto: false }, 'neutral rev to limiter'],
    [8, { throttle: 1 }, { auto: true, tcs: true }, 'auto box run'],
    [3, { throttle: 0, brake: 0.6 }, { auto: true }, 'auto box coast down'],
  ];
  for (const [secs, inp, opts, label] of phases) {
    const n = Math.max(1, Math.round(secs / DT));
    for (let i = 0; i < n; i++) {
      v.step(DT, { ...inp, shiftUp: i === 0 && inp.shiftUp, shiftDown: i === 0 && inp.shiftDown }, { autoClutch: true, ...opts });
      t += DT; frameAcc += DT;
      rpmMax = Math.max(rpmMax, v.rpm); rpmMin = Math.min(rpmMin, v.rpm);
      if (v.limiterCut > 0) limiterHits++;
      // irregular frames: mostly 60 fps, sometimes long spikes (iPhone hitches)
      const frameDt = (frame % 97 === 13) ? 0.4 : (frame % 31 === 7) ? 0.12 : 1 / 60;
      if (frameAcc >= frameDt) {
        frameAcc = 0; frame++;
        let rpm = v.rpm;
        if (frame % 211 === 5) { rpm = NaN; nanSeen++; }
        if (frame % 389 === 9) rpm = Infinity;
        const val = needle.update(rpm, frameDt);
        const a = needleAngle(val, tr.max);
        if (!Number.isFinite(a) || a > A_MAX + 1e-9 || a < A_MIN - 1e-9) bad++;
        const jump = Math.abs(a - prevA);
        // a jump bigger than the whole sweep would be a wrap-around
        if (jump > DIAL_SWEEP * 0.999) bad++;
        if (frameDt < 0.02) maxJump = Math.max(maxJump, jump);
        prevA = a;
        if (frameDt < 0.02 && Number.isFinite(rpm) && frame % 7 === 0) maxLag = Math.max(maxLag, Math.abs(val - Math.min(rpm, tr.max)) / tr.max);
      }
    }
  }
  check(`${id} needle valid through limiter/shifts/reverse/neutral/stall/NaN`, bad === 0 && Number.isFinite(needle.x),
    `dial 0-${tr.max} rpm (red ${tr.red}), engine ${rpmMin.toFixed(0)}-${rpmMax.toFixed(0)} rpm, limiter cut ${limiterHits} steps, NaN frames ${nanSeen}, bad frames ${bad}`);
  check(`${id} needle tracks the engine`, maxLag < 0.35 && maxJump < 0.6 && rpmMax <= p.limiter + 700, `max lag ${(maxLag * 100).toFixed(1)} % of dial, max 60-fps step ${(maxJump * 57.3).toFixed(1)}°`);
}

if (failures) { console.log(`${failures} FAILED`); process.exit(1); } else console.log('RPM NEEDLE ALL PASS');
