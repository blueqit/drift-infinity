// v4: road-edge limits. Every vehicle, driven flat out while steering hard
// toward one edge (and the other, and zig-zagging), must never leave the road:
// no body corner may pass the guardrail / invisible wall line, the car stays
// upright-ish and keeps moving along the road. Also on a trimmed long road.
import { World, WALL_OFF, RAIL_OFF } from '../js/world/world.js';
import { Vehicle } from '../js/physics/vehicle.js';
import { defaultTune, VEHICLE_IDS } from '../js/physics/params.js';
import { DS } from '../js/world/road.js';

const DT = 1 / 240;
let fails = 0;
const res = [];
function run(id, seed, pattern, startF = 300, T = 25) {
  const world = new World(seed);
  world.ensureRoad(startF * DS + 4000);
  const car = new Vehicle(world, defaultTune(id));
  const fr = world.road.frameAt(startF, {});
  car.reset(fr.x, fr.y, fr.z, fr.h, 25);
  let maxOver = 0, maxWheelLat = 0, contacts = 0, railHits = 0, wallHits = 0;
  const g = {};
  for (let i = 0; i < T / DT; i++) {
    const t = i * DT;
    const steer = pattern === 'left' ? -1 : pattern === 'right' ? 1 : Math.sign(Math.sin(t * 0.9));
    car.step(DT, { throttle: 1, brake: 0, steer, handbrake: t % 6 < 0.4 ? 1 : 0, clutch: 0 }, { auto: true, abs: true, tcs: false, esc: false, autoClutch: true });
    if (i % 240 === 0) world.ensureRoad(car.wheels[0].hint * DS + 3000);
    for (const c of car.contacts || []) { contacts++; if (c.kind === 'rail') railHits++; else wallHits++; }
    // body corners vs the limit line on their side
    const pts = car.p.bodyPoints || Vehicle.BODY_POINTS;
    for (let k = 0; k < 4; k++) {
      const r = car.toWorld(pts[k], [0, 0, 0]);
      const x = r[0] + car.pos[0], z = r[2] + car.pos[2];
      world.ground(x, z, car.wheels[k].hint, g);
      const side = Math.sign(g.lateral) || 1;
      const lim = world.railAt(g.f, side) ? RAIL_OFF : WALL_OFF;
      maxOver = Math.max(maxOver, Math.abs(g.lateral) - lim);
    }
    for (const w of car.wheels) maxWheelLat = Math.max(maxWheelLat, Math.abs(w.lateral));
  }
  const dist = (car.wheels[0].hint - startF) * DS;
  const ok = maxOver < 0.45 && maxWheelLat < WALL_OFF + 0.6 && Number.isFinite(car.pos[0]) && contacts > 0;
  if (!ok) fails++;
  const r = { id, seed, pattern, maxOverLimitM: +maxOver.toFixed(3), maxWheelLatM: +maxWheelLat.toFixed(2), distM: Math.round(dist), railHits, wallHits, ok };
  res.push(r);
  console.log(JSON.stringify(r));
}
for (const id of VEHICLE_IDS) for (const pat of ['left', 'right', 'zigzag']) run(id, 4242, pat);
for (const seed of [1, 777, 12345]) run('supercar', seed, 'zigzag', 500, 30);
// far down a long (trimmed) road: rail flags + walls must still work
{
  const world = new World(99);
  const N = 30000;
  for (let f = 0; f < N; f += 50) { world.ensureRoad(f * DS + 3500); const r = world.road; if (f - 6000 - r.b > 4000) r.trim(f - 6000); }
  const car = new Vehicle(world, defaultTune('muscle'));
  const fr = world.road.frameAt(N - 400, {});
  car.reset(fr.x, fr.y, fr.z, fr.h, 30);
  let maxLat = 0;
  for (let i = 0; i < 20 / DT; i++) { car.step(DT, { throttle: 1, steer: Math.sign(Math.sin(i * DT * 0.8)), brake: 0, handbrake: 0 }, { auto: true, abs: true }); for (const w of car.wheels) maxLat = Math.max(maxLat, Math.abs(w.lateral)); if (i % 240 === 0) world.ensureRoad(car.wheels[0].hint * DS + 3000); }
  const ok = maxLat < WALL_OFF + 0.6 && world.road.b > 0;
  if (!ok) fails++;
  console.log(JSON.stringify({ longRoadTrimmedBase: world.road.b, maxWheelLatM: +maxLat.toFixed(2), ok }));
}
console.log(fails ? `BARRIER FAIL (${fails})` : 'BARRIER PASS');
process.exit(fails ? 1 : 0);
