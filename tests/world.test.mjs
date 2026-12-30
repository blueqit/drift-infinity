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
// ---- v2: biome coverage, desert dirt tracks, weather states ----
import { WeatherSystem, WEATHER_STATES } from '../js/world/weather.js';
import { BIOMES } from '../js/world/terrain.js';
{
  let fails = 0;
  const allBiomes = new Set(), allWeather = new Set();
  for (const seed of [1, 42, 1337, 99991, 7, 2024]) {
    const w = new World(seed); w.ensureRoad(60000); const r = w.road;
    const seen = new Set(); let dirtKm = 0, runs = 0, prev = -1, runLen = 0, maxRun = 0;
    for (let i = 0; i < r.nReady; i++) {
      seen.add(r.biome[i]); allBiomes.add(r.biome[i]);
      if (r.dirt[i] > 0.5) dirtKm += DS / 1000;
      if (!Number.isFinite(r.dirt[i])) fails++;
      if (r.biome[i] !== prev) { runs++; maxRun = Math.max(maxRun, runLen); runLen = 0; prev = r.biome[i]; } else runLen++;
    }
    // weather along the drive (car at ~25 m/s)
    const ws = new WeatherSystem(seed); const wts = new Float64Array(BIOMES.length);
    const states = new Set(); let nan = 0, maxWet = 0, maxSnow = 0, bolts = 0;
    for (let t = 0; t < 2400; t += 0.5) {
      const i = Math.min(r.nReady - 1, Math.floor((t * 25) / DS));
      w.terrain.biomeWeights(r.x[i], r.z[i], wts);
      ws.update(0.5, wts); states.add(ws.state); allWeather.add(ws.state);
      if (!Number.isFinite(ws.wet + ws.snowCover + ws.fogAmt + ws.rainAmt)) nan++;
      maxWet = Math.max(maxWet, ws.wet); maxSnow = Math.max(maxSnow, ws.snowCover); bolts += ws.events.length; ws.events.length = 0;
    }
    w.setWeather(ws.roadWet, ws.roadSnow);
    if (nan || w.surfGrip.some((g) => !(g > 0.2 && g <= 1))) fails++;
    console.log(`seed ${seed}: biomes ${[...seen].map((b) => BIOMES[b].id).join(',')} changes ${runs} longest ${(maxRun * DS / 1000).toFixed(1)} km, dirt ${dirtKm.toFixed(1)} km | weather ${[...states].join(',')} maxWet ${maxWet.toFixed(2)} maxSnow ${maxSnow.toFixed(2)} lightning ${bolts} NaN ${nan}`);
  }
  const okB = allBiomes.size === 1 && allBiomes.has(0), // v6.2: forest only
    okW = WEATHER_STATES.every((s) => allWeather.has(s));
  console.log(`forest only: ${okB ? 'PASS' : 'FAIL'} (${[...allBiomes].length} biome); all weather appears: ${okW ? 'PASS' : 'FAIL'} (${[...allWeather].join(',')})`);
  // forced weather
  const f = new WeatherSystem(3); f.setForced('snow'); const wt = new Float64Array(BIOMES.length); wt[1] = 1;
  for (let k = 0; k < 400; k++) f.update(0.5, wt);
  const okF = f.state === 'snow' && f.snowCover > 0.5;
  console.log(`forced snow accumulates: ${okF ? 'PASS' : 'FAIL'} (${f.snowCover.toFixed(2)})`);
  console.log(okB && okW && okF && !fails ? 'WORLD V2 PASS' : 'WORLD V2 FAIL');
  if (!(okB && okW && okF && !fails)) process.exitCode = 1;
}
