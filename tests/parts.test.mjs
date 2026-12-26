// Garage parts change the physics the way they should (node tests/parts.test.mjs):
// engines/turbos change power and acceleration, aero adds downforce + drag,
// wide body widens the track, tyres add grip, carbon saves weight, every
// combination stays stable (no NaN, settles, drives straight).
import { Vehicle, FlatWorld } from '../js/physics/vehicle.js';
import { defaultTune, buildParams, VEHICLE_IDS } from '../js/physics/params.js';
import { slotsFor, optionsFor, perfSummary, partsOf } from '../js/game/parts.js';

const DT = 1 / 120;
let failures = 0;
const check = (name, cond, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!cond) failures++; };
const OPTS = { auto: true, abs: true, tcs: true, esc: false };
const tuneWith = (id, parts) => ({ ...defaultTune(id), parts });
const P = (id, parts) => buildParams(tuneWith(id, parts));
const kmh = (v) => v.forwardSpeed * 3.6;
function run(v, s, inp, each) { const n = Math.round(s / DT); for (let i = 0; i < n; i++) { v.step(DT, inp(i * DT, v), OPTS); if (each && each(i * DT, v) === false) return i * DT; } return s; }
function t100(id, parts) {
  const v = new Vehicle(new FlatWorld(1), tuneWith(id, parts)); v.reset(0, 0, 0, 0);
  run(v, 1, () => ({}));
  let t = null; run(v, 60, () => ({ throttle: 1 }), (tt, c) => { if (kmh(c) >= 100) { t = tt; return false; } });
  return t;
}
// 100 -> 180 km/h: power-limited (a launch is traction-limited)
function t100to180(id, parts) {
  const v = new Vehicle(new FlatWorld(1), tuneWith(id, parts)); v.reset(0, 0, 0, 0);
  let a = null, b = null; run(v, 90, () => ({ throttle: 1 }), (tt, c) => { if (a === null && kmh(c) >= 100) a = tt; if (kmh(c) >= 180) { b = tt; return false; } });
  return b - a;
}
function vmaxIn(id, parts, secs) {
  const v = new Vehicle(new FlatWorld(1), tuneWith(id, parts)); v.reset(0, 0, 0, 0);
  run(v, secs, () => ({ throttle: 1 })); return kmh(v);
}
// steady-state cornering: max lateral g on a constant steer at speed
function latG(id, parts) {
  const v = new Vehicle(new FlatWorld(1), tuneWith(id, parts)); v.reset(0, 0, 0, 0);
  let best = 0;
  run(v, 14, (t, c) => ({ throttle: kmh(c) < 70 ? 0.8 : 0.35, steer: t > 6 ? 0.35 : 0 }), (t, c) => { if (t > 9) { const sp = Math.hypot(c.vel[0], c.vel[2]); const yaw = Math.abs(c.angVel[1]); best = Math.max(best, (sp * yaw) / 9.81); } });
  return best;
}

// --- catalogue sanity
for (const id of VEHICLE_IDS) {
  const slots = slotsFor(id);
  check(`${id}: has parts`, slots.length >= (id === 'truck' ? 5 : 12), slots.join(','));
  const pp = partsOf({ vehicle: id, parts: { engine: 'bogus', spoiler: optionsFor('spoiler', id)[1] } });
  check(`${id}: unknown option falls back to stock`, pp.engine === 'stock' && pp.spoiler === optionsFor('spoiler', id)[1]);
}
// stock parts == stock physics (no drift from v3)
{
  const a = P('supercar', {}), b = buildParams(defaultTune('supercar'));
  check('stock parts leave params unchanged', a.mass === 1340 && a.clA === b.clA && a.track === 1.56 && a.redline === 7800, `mass ${a.mass} clA ${a.clA}`);
}
// --- engines
{
  const s = perfSummary(P('supercar', {})), v12 = perfSummary(P('supercar', { engine: 'v12' })), f6 = perfSummary(P('supercar', { engine: 'flat6' }));
  check('V12 makes more power than stock', v12.hp > s.hp * 1.05, `${s.hp.toFixed(0)} -> ${v12.hp.toFixed(0)} hp`);
  check('Flat-6 is lighter and revs higher', f6.mass < s.mass && P('supercar', { engine: 'flat6' }).redline > 7800, `${f6.mass} kg`);
  const m = perfSummary(P('muscle', {})), bv8 = perfSummary(P('muscle', { engine: 'bigv8' }));
  check('big-block V8 adds torque', bv8.torque > m.torque * 1.1, `${m.torque.toFixed(0)} -> ${bv8.torque.toFixed(0)} Nm`);
  const d = P('suv', { engine: 'diesel' });
  check('SUV diesel: more low-end torque, lower redline', d.torqueCurve[1][1] > P('suv', {}).torqueCurve[1][1] && d.redline < 5000, `redline ${d.redline}`);
}
// --- turbo: NA muscle + turbo is quicker; turbo car without turbo is slower
{
  const a = t100to180('muscle', {}), b = t100to180('muscle', { turbo: 'turbo' }), c = t100to180('muscle', { turbo: 'big' });
  check('muscle + turbo accelerates harder', b < a * 0.93 && c < b, `100-180 ${a.toFixed(2)} / turbo ${b.toFixed(2)} / big ${c.toFixed(2)} s`);
  const s = t100('rally', {}), n = t100('rally', { turbo: 'none' });
  check('rally without turbo is slower', n > s + 0.15, `${s.toFixed(2)} -> ${n.toFixed(2)} s`);
  const v = new Vehicle(new FlatWorld(1), tuneWith('muscle', { turbo: 'big' })); v.reset(0, 0, 0, 0);
  let boost = 0; run(v, 8, () => ({ throttle: 1 }), (t, c) => { boost = Math.max(boost, c.boost); });
  check('turbo spools (boost > 0.8) on an NA car once fitted', boost > 0.8, `boost ${boost.toFixed(2)}`);
  const sv = perfSummary(P('supercar', { turbo: 'big' })), ss = perfSummary(P('supercar', {}));
  check('big turbo: more peak power', sv.hp > ss.hp * 1.12, `${ss.hp.toFixed(0)} -> ${sv.hp.toFixed(0)} hp`);
}
// --- aero
{
  const s = P('supercar', {}), gt = P('supercar', { spoiler: 'gt' }), none = P('supercar', { spoiler: 'none' }), race = P('supercar', { front: 'race', rear: 'diffuser' });
  check('GT wing: more downforce, more drag, rear-biased', gt.clA > s.clA + 0.2 && gt.cdA > s.cdA && gt.aeroFrontShare < s.aeroFrontShare);
  check('no spoiler: less downforce', none.clA < s.clA);
  check('splitter + diffuser: more downforce', race.clA > s.clA + 0.1);
  const topS = vmaxIn('supercar', {}, 40), topGT = vmaxIn('supercar', { spoiler: 'gt' }, 40);
  check('GT wing drag lowers top speed', topGT < topS - 2, `${topS.toFixed(0)} -> ${topGT.toFixed(0)} km/h`);
}
// --- body / wheels
{
  const w = P('rally', { body: 'wide' }), s = P('rally', {});
  check('wide body widens the track', Math.abs(w.track - s.track - 0.06) < 1e-9 && w.mounts[0][0] === w.track / 2);
  const gS = latG('supercar', {}), gX = latG('supercar', { tyre: 'extra', body: 'wide' });
  check('extra-wide tyres + wide body corner harder', gX > gS * 1.02, `${gS.toFixed(3)} -> ${gX.toFixed(3)} g`);
  check('bigger rims: heavier wheels', P('muscle', { rimSize: 'p2' }).wheelInertia > P('muscle', {}).wheelInertia);
  check('carbon saves weight', P('supercar', { carbon: 'full' }).mass < P('supercar', {}).mass - 20);
}
// --- every option of every slot is stable on its own
for (const id of VEHICLE_IDS) {
  let bad = [];
  for (const slot of slotsFor(id)) for (const opt of optionsFor(slot, id)) {
    const v = new Vehicle(new FlatWorld(1), tuneWith(id, { [slot]: opt })); v.reset(0, 0, 0, 0);
    run(v, 3, (t) => ({ throttle: t > 0.5 ? 1 : 0, steer: Math.sin(t * 2) * 0.4 }));
    if (![...v.pos, ...v.vel, ...v.q].every(Number.isFinite) || v.axis(1)[1] < 0.5) bad.push(slot + '=' + opt);
  }
  check(`${id}: every part option drives stably`, bad.length === 0, bad.join(' '));
}
console.log(failures ? `PARTS: ${failures} FAILED` : 'ALL PARTS PASS');
process.exit(failures ? 1 : 0);
