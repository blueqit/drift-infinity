import { World } from '../js/world/world.js';
import { DS } from '../js/world/road.js';
for (const seed of [1, 42, 1337, 99991, 7, 2024, 555, 31337]) {
  const w = new World(seed);
  let t = performance.now();
  w.ensureRoad(30000);
  const dt = performance.now() - t;
  const r = w.road; const n = r.nReady;
  let nan = 0, minSep = 1e9, maxGrade = 0, biomes = new Set(), hair = 0, minY = 1e9, maxY = -1e9;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(r.x[i] + r.z[i] + r.y[i] + r.bank[i])) nan++;
    biomes.add(r.biome[i]);
    maxGrade = Math.max(maxGrade, Math.abs(r.grade[i]));
    if (Math.abs(r.k[i]) > 1 / 26) hair++;
    minY = Math.min(minY, r.y[i]); maxY = Math.max(maxY, r.y[i]);
    if (i % 5 === 0) {
      for (const j of r.samplesNear(r.x[i], r.z[i], 60)) {
        if (j < n) { const d = Math.hypot(r.x[i]-r.x[j], r.z[i]-r.z[j]); if ((i-j)*DS > 2.5*d+40 && d < minSep) { minSep = d; } }
      }
    }
  }
  // terrain/ground query timing
  t = performance.now(); let g = {}; let hsum = 0;
  for (let k = 0; k < 20000; k++) { const i = (k * 7) % n; const o = w.ground(r.x[i] + 3, r.z[i] - 2, i, g); hsum += o.h; }
  const gq = (performance.now() - t) / 20000 * 1000;
  t = performance.now();
  for (let k = 0; k < 20000; k++) { hsum += w.heightAt(r.x[k*3%n] + 40, r.z[k*3%n] + 20); }
  const hq = (performance.now() - t) / 20000 * 1000;
  console.log(`seed ${seed}: ${(n*DS/1000).toFixed(1)} km in ${dt.toFixed(0)} ms, NaN ${nan}, min sep(old road) ${minSep.toFixed(1)} m, max grade ${(maxGrade*100).toFixed(1)}%, biomes ${[...biomes]}, tight samples ${hair}, y ${minY.toFixed(1)}..${maxY.toFixed(1)}, ground ${gq.toFixed(2)}us, height(global) ${hq.toFixed(2)}us`, Number.isFinite(hsum));
}
{ const w = new World(1); w.ensureRoad(30000); const r = w.road; const km=[0,0,0,0,0]; let hp=0, prev=false;
  for (let i=0;i<r.nReady;i++){ km[r.biome[i]]+=0.002; const t=Math.abs(r.k[i])>1/26; if(t&&!prev)hp++; prev=t; }
  console.log('km per biome', km.map(v=>v.toFixed(1)).join(' '), 'hairpins', hp); }
