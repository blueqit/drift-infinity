// Weather system (pure JS): picks weather states from biome-dependent odds at
// random, non-repeating intervals and blends every visual/physical parameter
// smoothly. Also tracks road wetness and snow cover, which lag the weather
// (roads stay wet after rain, snow builds up slowly) and fires lightning.
import { rng, clamp, lerp, smoothstep } from '../util.js';

// time constants (s) of the weather parameters
const TAU = { cloud: 24, rain: 12, snow: 16, fog: 30, storm: 14, wind: 9 };
// exponential approach with a small linear floor so a blend always completes
function moveToward(v, t, dt, tau) {
  const d = t - v;
  const step = d * (1 - Math.exp(-dt / tau));
  const floor = Math.sign(d) * Math.min(Math.abs(d), dt * 0.004);
  return v + (Math.abs(step) > Math.abs(floor) ? step : floor);
}
import { BIOMES } from './terrain.js';

export const WEATHER_STATES = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'];

const TARGETS = {
  clear: { cloud: 0.12, rain: 0, snow: 0, fog: 0.0, storm: 0, wind: 0.2 },
  cloudy: { cloud: 0.72, rain: 0, snow: 0, fog: 0.12, storm: 0, wind: 0.38 },
  rain: { cloud: 0.9, rain: 0.6, snow: 0, fog: 0.28, storm: 0, wind: 0.45 },
  storm: { cloud: 1.0, rain: 1.0, snow: 0, fog: 0.4, storm: 1, wind: 0.95 },
  fog: { cloud: 0.55, rain: 0, snow: 0, fog: 1.0, storm: 0, wind: 0.08 },
  snow: { cloud: 0.86, rain: 0, snow: 0.85, fog: 0.4, storm: 0, wind: 0.42 },
};

export class WeatherSystem {
  constructor(seed = 1) {
    this.rand = rng((seed ^ 0x5eed1234) >>> 0);
    this.forced = 'auto';
    this.state = 'clear';
    this.timer = 25 + this.rand() * 40; // first change comes fairly soon
    this.p = { ...TARGETS.clear };
    this.target = { ...TARGETS.clear };
    this.wet = 0; this.snowCover = 0;
    this.dust = 0;
    // derived values (set by update); defined up front so nothing reads undefined before the first update
    this.rainAmt = 0; this.snowAmt = 0; this.fogAmt = 0;
    this.lightning = 0; // flash intensity (decays)
    this.boltT = 8;
    this.events = [];
    this.history = [];
    this.time = 0;
  }

  setForced(mode) {
    this.forced = mode || 'auto';
    if (this.forced !== 'auto') this.setState(this.forced);
  }

  setState(s, instant = false) {
    this.state = s;
    this.target = { ...TARGETS[s] };
    this.history.push(s);
    if (this.history.length > 64) this.history.shift();
    if (instant) {
      Object.assign(this.p, this.target);
      this.wet = s === 'rain' || s === 'storm' ? 0.9 : 0;
      this.snowCover = s === 'snow' ? 0.85 : 0;
    }
  }

  // odds for the next state from the biome mix around the car
  pick(weights) {
    const odds = {};
    for (const k of WEATHER_STATES) odds[k] = 0;
    for (let b = 0; b < BIOMES.length; b++) {
      const w = weights[b];
      if (!(w > 0)) continue;
      for (const k of WEATHER_STATES) odds[k] += w * (BIOMES[b].weather[k] || 0);
    }
    odds[this.state] *= 0.25; // prefer a change
    let tot = 0; for (const k of WEATHER_STATES) tot += odds[k];
    let r = this.rand() * tot;
    for (const k of WEATHER_STATES) { r -= odds[k]; if (r <= 0) return k; }
    return 'clear';
  }

  // weights: biome weights at the car; dt seconds
  update(dt, weights) {
    this.time += dt;
    const desert = weights[2] || 0, mountain = weights[1] || 0;
    if (this.forced === 'auto') {
      this.timer -= dt;
      // snow in the desert / storms in mild biomes end sooner
      if ((this.state === 'snow' && desert > 0.5) || (this.state === 'rain' && desert > 0.7)) this.timer = Math.min(this.timer, 6);
      if (this.timer <= 0) {
        this.setState(this.pick(weights));
        this.timer = 70 + this.rand() * 150;
      }
    }
    // blend parameters, each at its own natural pace (v4): clouds build and
    // clear over ~25 s, fog thickens slowly, wind reacts quickest. Rain / snow
    // only fall once the sky has clouded over, so a change reads as clouds
    // building -> drizzle -> rain, and on clearing the rain stops first.
    const tg = this.target;
    for (const key of Object.keys(tg)) {
      const tau = TAU[key] || 15;
      this.p[key] = moveToward(this.p[key], tg[key], dt, tau);
    }
    const overcast = smoothstep(0.45, 0.85, this.p.cloud);
    // desert: precipitation becomes dust haze, mountains add snow when cold
    const precipScale = this.forced === 'auto' ? 1 - 0.85 * desert : 1;
    this.rainAmt = clamp(this.p.rain * precipScale * overcast, 0, 1);
    this.snowAmt = clamp(this.p.snow * precipScale * overcast, 0, 1);
    const k = 1 - Math.exp(-dt / 15);
    this.dust = lerp(this.dust, clamp(desert * (this.p.fog * 0.8 + this.p.wind * 0.5), 0, 1), k);
    this.fogAmt = clamp(this.p.fog * (1 - desert * 0.6) + this.dust * 0.5, 0, 1);
    // road wetness / snow cover lag behind
    const dry = 0.006 + 0.02 * desert + (this.state === 'clear' ? 0.006 : 0);
    this.wet = clamp(this.wet + (this.rainAmt * 0.06 - dry * (1 - this.rainAmt)) * dt + this.snowAmt * 0.004 * dt, 0, 1);
    const melt = 0.004 + this.rainAmt * 0.03 + desert * 0.04 + (1 - mountain) * 0.002;
    this.snowCover = clamp(this.snowCover + (this.snowAmt * 0.03 - melt * (1 - this.snowAmt)) * dt, 0, 1);
    // lightning
    this.lightning *= Math.exp(-dt * 7);
    if (this.p.storm > 0.5 && this.rainAmt > 0.4) {
      this.boltT -= dt;
      if (this.boltT <= 0) {
        this.boltT = 3.5 + this.rand() * 11;
        const dist = 300 + this.rand() * 2700;
        const az = this.rand() * Math.PI * 2;
        this.lightning = clamp(1.6 - dist / 3000, 0.35, 1.4);
        this.events.push({ type: 'lightning', dist, az, seed: this.rand() });
      }
    }
    return this;
  }

  // tyre-relevant state
  get roadWet() { return clamp(this.wet * (1 - this.snowCover * 0.7), 0, 1); }
  get roadSnow() { return clamp(this.snowCover * 0.9, 0, 1); }
  // outside temperature (deg C) from the biome mix, weather and time
  temperature(weights, hour) {
    let t = 0;
    for (let b = 0; b < BIOMES.length; b++) t += (weights[b] || 0) * BIOMES[b].temp;
    t += -4 * this.snowAmt - 3 * this.rainAmt - 2 * this.p.cloud;
    t += 5 * Math.sin(((hour - 9) / 24) * Math.PI * 2);
    if (this.snowAmt > 0.3) t = Math.min(t, -1);
    return t;
  }
}
