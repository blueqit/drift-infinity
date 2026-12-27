// Per-vehicle physics sanity (node tests/vehicles.test.mjs): every vehicle
// settles at its designed ride height, reaches 100 km/h, has a plausible top
// speed, stops, survives 40 s of random abuse, turns the right way, and the
// rally car / 4x4 really are better off asphalt than the supercar.
import { Vehicle, FlatWorld } from '../js/physics/vehicle.js';
import { defaultTune, VEHICLE_IDS, VEHICLE_BASE } from '../js/physics/params.js';
import { gripFor, SURF } from '../js/world/world.js';

const DT = 1 / 120; // the lowest physics rate a preset uses
let failures = 0;
const results = {};
function check(name, cond, detail) { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!cond) failures++; }
const OPTS = { auto: true, abs: true, tcs: true, esc: false };
function mk(id, surf = SURF.ASPHALT) { const v = new Vehicle(new FlatWorld(1, surf), defaultTune(id)); v.reset(0, 0, 0, 0); return v; }
function run(v, seconds, inputFn, opts = OPTS, each) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) { const t = i * DT; v.step(DT, inputFn(t, v), opts); if (each && each(t, v) === false) return t; }
  return seconds;
}
const kmh = (v) => v.forwardSpeed * 3.6;
const finite = (v) => [...v.pos, ...v.vel, ...v.angVel, ...v.q].every(Number.isFinite);

// expected ranges: [0-100 s min, max], [top km/h min, max], braking 100-0 m max
const EXPECT = {
  supercar: { t100: [3.0, 7.5], top: [230, 320], brake: 52 },
  truck: { t100: [12, 45], top: [95, 135], brake: 75 },
  rally: { t100: [3.5, 8.5], top: [180, 240], brake: 55 },
  muscle: { t100: [4.0, 8.5], top: [220, 300], brake: 55 },
  suv: { t100: [5.0, 11], top: [180, 245], brake: 58 },
};
function dirtBrake(id) {
  const v = new Vehicle(new FlatWorld(1, SURF.DIRT), defaultTune(id)); v.reset(0, 0, 0, 0);
  v.world.surfGrip = gripFor(0, 0);
  run(v, 25, () => ({ throttle: 1 }), OPTS, (t, c) => kmh(c) < 81);
  const x0 = v.pos[0], z0 = v.pos[2], v0 = kmh(v);
  run(v, 12, () => ({ brake: 1 }), { ...OPTS, auto: false }, (t, c) => c.speed > 0.3);
  return Math.hypot(v.pos[0] - x0, v.pos[2] - z0) * (80 / v0) ** 2;
}

for (const id of VEHICLE_IDS) {
  const E = EXPECT[id], B = VEHICLE_BASE[id];
  const r = results[id] = {};
  // settle: the body rests where the model draws it (ground at size.ground below the CG)
  {
    const v = mk(id);
    run(v, 5, () => ({}));
    const groundGap = v.pos[1] - 0; // flat world ground y = 0
    const loads = v.wheels.map((w) => w.Fz);
    const sum = loads.reduce((a, b) => a + b, 0);
    r.rideHeight = +groundGap.toFixed(3);
    check(`${id} rest/settle`, finite(v) && Math.abs(groundGap + B.size.ground) < 0.05 && Math.abs(sum / (B.mass * 9.81) - 1) < 0.03 && Math.hypot(v.pos[0], v.pos[2]) < 0.05,
      `CG ${groundGap.toFixed(3)} m above ground (model ${(-B.size.ground).toFixed(2)}), loads ${loads.map((x) => x.toFixed(0)).join('/')} N`);
  }
  // 0-100
  {
    const v = mk(id);
    run(v, 1, () => ({}));
    let t100 = null;
    run(v, 60, () => ({ throttle: 1 }), OPTS, (t, c) => { if (kmh(c) >= 100) { t100 = t; return false; } });
    r.t100 = t100 && +t100.toFixed(2);
    check(`${id} 0-100 km/h`, t100 !== null && t100 >= E.t100[0] && t100 <= E.t100[1] && finite(v), `${t100?.toFixed(2)} s (gear ${v.gear}, ${v.rpm.toFixed(0)} rpm)`);
  }
  // top speed
  {
    const v = mk(id);
    let vmax = 0, g = 0, rpm = 0;
    run(v, 150, () => ({ throttle: 1 }), OPTS, (t, c) => { if (kmh(c) > vmax) { vmax = kmh(c); g = c.gear; rpm = c.rpm; } });
    r.top = Math.round(vmax);
    check(`${id} top speed`, vmax >= E.top[0] && vmax <= E.top[1] && finite(v), `${vmax.toFixed(1)} km/h in gear ${g} @ ${rpm.toFixed(0)} rpm (limiter ${B.limiter})`);
  }
  // braking 100-0
  {
    const v = mk(id);
    run(v, 60, () => ({ throttle: 1 }), OPTS, (t, c) => kmh(c) < 101);
    const x0 = v.pos[0], z0 = v.pos[2], v0 = kmh(v);
    run(v, 15, () => ({ brake: 1 }), { ...OPTS, auto: false }, (t, c) => c.speed > 0.3);
    const d = Math.hypot(v.pos[0] - x0, v.pos[2] - z0) * (100 / v0) ** 2;
    r.brake100 = +d.toFixed(1);
    check(`${id} braking 100-0`, d > 25 && d < E.brake && finite(v) && Math.abs(v.heading) < 0.1, `${d.toFixed(1)} m`);
  }
  // steering direction
  for (const [name, steer, sign] of [['left', -1, 1], ['right', 1, -1]]) {
    const v = mk(id);
    run(v, 30, () => ({ throttle: 1 }), OPTS, (t, c) => kmh(c) < 40);
    const h0 = v.heading;
    run(v, 1.5, () => ({ throttle: 0.3, steer: steer * 0.5 }));
    let dh = v.heading - h0; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    check(`${id} steer ${name}`, Math.sign(-dh) === sign && finite(v), `heading change ${(dh * 57.3).toFixed(1)}°`);
  }
  // random abuse
  {
    const v = mk(id);
    let seed = 11;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    let cur = {}; let maxW = 0;
    run(v, 40, (t) => { if (Math.floor(t * 4) !== Math.floor((t - DT) * 4)) cur = { throttle: rnd() > 0.3 ? 1 : 0, brake: rnd() > 0.85 ? 1 : 0, steer: rnd() * 2 - 1, handbrake: rnd() > 0.85 ? 1 : 0 }; return cur; },
      { ...OPTS, tcs: false, abs: false }, (t, c) => { maxW = Math.max(maxW, Math.hypot(...c.angVel)); });
    check(`${id} stability (random input 40 s)`, finite(v) && !v.nanRecoveries && maxW < 12 && v.upright > 0.5, `max |ω| ${maxW.toFixed(2)} rad/s, upright ${v.upright.toFixed(2)}`);
  }
  r.dirtBrake80 = +dirtBrake(id).toFixed(1);
}
check('rally stops shorter on dirt than the supercar', results.rally.dirtBrake80 < results.supercar.dirtBrake80 * 0.9, `rally ${results.rally.dirtBrake80} m vs supercar ${results.supercar.dirtBrake80} m (80-0 on dirt)`);
check('truck is the slowest and heaviest', results.truck.top < Math.min(...VEHICLE_IDS.filter((i) => i !== 'truck').map((i) => results[i].top)) && results.truck.t100 > results.suv.t100, `truck ${results.truck.top} km/h, 0-100 ${results.truck.t100} s`);
// v5 nitro: more acceleration while held, ~4 s of burn, lockout when empty, recharges
for (const id of VEHICLE_IDS) {
  const a = mk(id), b = mk(id);
  for (const v of [a, b]) run(v, 30, () => ({ throttle: 1 }), OPTS, (t, c) => kmh(c) < 100);
  const s0a = kmh(a), s0b = kmh(b);
  run(a, 3, () => ({ throttle: 1 })); run(b, 3, () => ({ throttle: 1, nitro: 1 }));
  check(`${id} nitro boosts acceleration`, kmh(b) - s0b > (kmh(a) - s0a) * 1.06 && b.nitro < 0.3 && b.nitro > 0.15, `100 km/h +3 s: +${(kmh(a) - s0a).toFixed(1)} vs nitro +${(kmh(b) - s0b).toFixed(1)} km/h, bar ${b.nitro.toFixed(2)}`);
  run(b, 1.5, () => ({ throttle: 1, nitro: 1 }));
  const locked = b.nitroLock && !b.nitroOn && b.nitro < 0.2;
  run(b, 3, () => ({ throttle: 1, nitro: 1 }));
  const stillLocked = !b.nitroOn;
  run(b, 6, () => ({ throttle: 0.3 }));
  check(`${id} nitro empties, locks out, recharges`, locked && stillLocked && !b.nitroLock && b.nitro > 0.6 && finite(b), `lock ${locked}, held-while-recharging off ${stillLocked}, bar after 6 s ${b.nitro.toFixed(2)}`);
}
console.log('VEHICLES ' + JSON.stringify(results));
if (failures) { console.log(`${failures} FAILED`); process.exit(1); } else console.log('ALL VEHICLES PASS');
