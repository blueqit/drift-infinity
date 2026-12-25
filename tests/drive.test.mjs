// Headless integration: autopilot drives the procedural world (no rendering)
import { World } from '../js/world/world.js';
import { Vehicle } from '../js/physics/vehicle.js';
import { DEFAULT_TUNE } from '../js/physics/params.js';
import { AutoPilot } from '../js/physics/ai.js';
import { DS } from '../js/world/road.js';
import { DriftScore } from '../js/game/scoring.js';
const score = new DriftScore();
const seed = +(process.argv[2] || 12345), T = +(process.argv[3] || 120), drift = process.argv[4] === 'drift';
const world = new World(seed);
world.ensureRoad(3000);
const car = new Vehicle(world, DEFAULT_TUNE);
const f0 = 200; const fr = world.road.frameAt(f0, {});
car.reset(fr.x, fr.y, fr.z, fr.h);
const ai = new AutoPilot(world, { aggr: drift ? 0.82 : 0.85, drift, maxSpeed: drift ? 38 : 50 });
const DT = 1 / 240;
let resets = 0, maxLat = 0, offTime = 0, maxSpeed = 0, sumSpeed = 0, n = 0, maxBeta = 0, impacts = 0;
const t0 = performance.now();
for (let i = 0; i < T / DT; i++) {
  const inp = ai.control(car, DT);
  car.step(DT, inp, { auto: true, abs: true, tcs: !drift, esc: !drift });
  if (ai.wantReset) { resets++; const rf = world.road.frameAt(car.wheels[0].hint, {}); car.reset(rf.x, rf.y, rf.z, rf.h); ai.stuck = 0; }
  if (i % 240 === 0) world.ensureRoad(world.road.nReady * DS + 0, 0) , world.ensureRoad(car.wheels[0].hint * DS + 3000);
  score.update(DT, car, car.wheels.filter((w) => w.contact && Math.abs(w.lateral) < 7.7).length / 4);
  const lat = Math.abs(car.wheels[0].lateral);
  maxLat = Math.max(maxLat, lat);
  if (lat > 8) offTime += DT;
  maxSpeed = Math.max(maxSpeed, car.speed); sumSpeed += car.speed; n++;
  maxBeta = Math.max(maxBeta, Math.abs(car.slipAngle));
  if (car.impact > 1) impacts++;
  if (i % (240 * 15) === 0) console.log(`t=${(i * DT).toFixed(0)}s s=${(car.wheels[0].hint * DS).toFixed(0)}m v=${(car.speed * 3.6).toFixed(0)}km/h gear=${car.gear} rpm=${car.rpm.toFixed(0)} lat=${car.wheels[0].lateral.toFixed(2)} up=${car.upright.toFixed(2)} biome=${world.biomeAtRoad(car.wheels[0].hint)}`);
}
const ms = performance.now() - t0;
const dist = (car.wheels[0].hint - f0) * DS;
console.log(JSON.stringify({ seed, simSeconds: T, distanceM: Math.round(dist), avgKmh: +(sumSpeed / n * 3.6).toFixed(1), maxKmh: +(maxSpeed * 3.6).toFixed(1), maxLateralM: +maxLat.toFixed(2), secondsOffRoad: +offTime.toFixed(2), maxSlipDeg: +(maxBeta * 57.3).toFixed(1), impactSteps: impacts, resets, driftScore: score.total, maxCombo: score.maxCombo, nan: car.nanRecoveries || 0, upright: +car.upright.toFixed(3), cpuMs: Math.round(ms) }));
