// Long-drive memory bound: generates 200 km of road, trimming behind a moving
// "car" the way main.js does, and checks the stored sample count stays bounded,
// queries still work, and the trimmed road is identical to an untrimmed one.
import { World } from '../js/world/world.js';
import { DS } from '../js/world/road.js';
const seed = +(process.argv[2] || 777);
const A = new World(seed), B = new World(seed);
const KM = 200, N = KM * 1000 / DS;
let maxStored = 0, bad = 0;
for (let f = 0; f < N; f += 50) {
  A.ensureRoad(f * DS + 3500);
  const r = A.road;
  if (f - 6000 - r.b > 4000) r.trim(f - 6000);
  maxStored = Math.max(maxStored, r.x.length);
  if (f % 5000 === 0 && f > 0) {
    const fr = r.frameAt(f + 0.5, {});
    const nr = r.nearest(fr.x + fr.rx * 3, fr.z + fr.rz * 3, f, {});
    const nr2 = r.nearest(fr.x + fr.rx * 3, fr.z + fr.rz * 3, -1, {});
    if (![fr.x, fr.y, fr.z, fr.h].every(Number.isFinite) || Math.abs(nr.f - (f + 0.5)) > 0.6 || Math.abs(nr2.f - (f + 0.5)) > 0.6 || Math.abs(nr.lateral) > 3.2 || A.biomeAtRoad(f) !== A.biomeAtRoad(f)) bad++;
  }
}
let hashMax = 0; for (const a of A.road.hash.values()) for (const i of a) hashMax = Math.max(hashMax, A.road.b - i);
B.ensureRoad(A.road.nReady * DS);
let diff = 0, railDiff = 0;
for (let i = A.road.b; i < A.road.nReady; i++) if ((A.railAt(i, -1) !== B.railAt(i, -1)) || (A.railAt(i, 1) !== B.railAt(i, 1))) railDiff++;
for (let i = A.road.b; i < A.road.nReady; i += 97) { const a = A.road.frameAt(i, {}), b = B.road.frameAt(i, {}); diff = Math.max(diff, Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z)); }
const ok = maxStored < 20000 && bad === 0 && diff < 1e-6 && railDiff === 0 && hashMax <= 0;
console.log(JSON.stringify({ km: KM, nReady: A.road.nReady, base: A.road.b, maxStored, untrimmedWouldBe: A.road.nReady, badQueries: bad, maxDiffVsUntrimmed: diff, railFlagDiffs: railDiff, hashCells: A.road.hash.size, heapMB: Math.round(process.memoryUsage().heapUsed / 1e6) }));
console.log(ok ? 'LONGROAD PASS' : 'LONGROAD FAIL');
process.exit(ok ? 0 : 1);
