// Synthesised audio (Web Audio API): layered engine, turbo + blow-off,
// tyre squeal, gravel, wind, impacts, gear shifts, UI clicks, plus v2:
// biome nature ambience (birds, wind in trees, insects at night, desert
// wind, lake water), rain / thunder / snow wind, horn, indicator relay
// clicks and wiper strokes. Everything is generated, nothing is downloaded.
import { clamp, lerp } from './util.js';

export class AudioSys {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.vol = { master: 0.8, engine: 0.85, sfx: 0.8, ambience: 0.7 };
    this.muted = false;
  }

  // must be called from a user gesture (iOS unlock)
  unlock() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;
    // iOS: play a silent buffer inside the gesture
    const b = ctx.createBuffer(1, 1, 22050);
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(0);
    this.build();
    this.ready = true;
    if (this.inGarage) this.garage(true);
    this.setVolumes(this.vol);
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend(); else this.ctx.resume();
    });
  }

  noiseBuffer(seconds = 2, brown = false) {
    const ctx = this.ctx;
    const n = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return buf;
  }
  loopNoise(buf) {
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s;
  }

  build() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.engineBus = ctx.createGain(); this.engineBus.connect(this.master);
    this.sfxBus = ctx.createGain(); this.sfxBus.connect(this.master);
    this.white = this.noiseBuffer(2);
    this.brown = this.noiseBuffer(3, true);

    // --- engine ---
    const real = new Float32Array(24), imag = new Float32Array(24);
    const amps = [0, 1, 0.75, 0.5, 0.62, 0.3, 0.42, 0.2, 0.26, 0.12, 0.16, 0.08, 0.1, 0.05, 0.06, 0.04, 0.05, 0.03, 0.03, 0.02, 0.02, 0.015, 0.01, 0.01];
    for (let i = 1; i < 24; i++) { imag[i] = amps[i] * (i % 2 ? 1 : -0.8); real[i] = amps[i] * 0.3 * Math.sin(i * 1.7); }
    const wave = ctx.createPeriodicWave(real, imag);
    this.eOsc1 = ctx.createOscillator(); this.eOsc1.setPeriodicWave(wave);
    this.eOsc2 = ctx.createOscillator(); this.eOsc2.type = 'sawtooth';
    this.eOsc3 = ctx.createOscillator(); this.eOsc3.type = 'square';
    this.eG1 = ctx.createGain(); this.eG2 = ctx.createGain(); this.eG3 = ctx.createGain();
    this.eG1.gain.value = 0.5; this.eG2.gain.value = 0.25; this.eG3.gain.value = 0.05;
    this.eOsc1.connect(this.eG1); this.eOsc2.connect(this.eG2); this.eOsc3.connect(this.eG3);
    // combustion noise (band-passed, tracks rpm)
    this.eNoise = this.loopNoise(this.white);
    this.eNoiseF = ctx.createBiquadFilter(); this.eNoiseF.type = 'bandpass'; this.eNoiseF.Q.value = 1.4;
    this.eNoiseG = ctx.createGain(); this.eNoiseG.gain.value = 0.0;
    this.eNoise.connect(this.eNoiseF); this.eNoiseF.connect(this.eNoiseG);
    // amplitude modulation (firing pulses / roughness)
    this.eLFO = ctx.createOscillator(); this.eLFO.type = 'sine';
    this.eLFOG = ctx.createGain(); this.eLFOG.gain.value = 0.25;
    this.eAM = ctx.createGain(); this.eAM.gain.value = 0.75;
    this.eLFO.connect(this.eLFOG); this.eLFOG.connect(this.eAM.gain);
    const pre = ctx.createGain();
    this.eG1.connect(pre); this.eG2.connect(pre); this.eG3.connect(pre); this.eNoiseG.connect(pre);
    pre.connect(this.eAM);
    this.eShaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 2.2) / Math.tanh(2.2); }
    this.eShaper.curve = curve; this.eShaper.oversample = '2x';
    this.eLP = ctx.createBiquadFilter(); this.eLP.type = 'lowpass'; this.eLP.Q.value = 0.8;
    this.ePeak = ctx.createBiquadFilter(); this.ePeak.type = 'peaking'; this.ePeak.frequency.value = 180; this.ePeak.gain.value = 5; this.ePeak.Q.value = 1;
    this.eOut = ctx.createGain(); this.eOut.gain.value = 0;
    this.eAM.connect(this.eShaper); this.eShaper.connect(this.ePeak); this.ePeak.connect(this.eLP); this.eLP.connect(this.eOut); this.eOut.connect(this.engineBus);
    for (const o of [this.eOsc1, this.eOsc2, this.eOsc3, this.eLFO]) o.start();

    // --- turbo whistle + whoosh ---
    this.tOsc = ctx.createOscillator(); this.tOsc.type = 'sine';
    this.tG = ctx.createGain(); this.tG.gain.value = 0;
    this.tOsc.connect(this.tG); this.tG.connect(this.engineBus); this.tOsc.start();
    this.tN = this.loopNoise(this.white);
    this.tNF = ctx.createBiquadFilter(); this.tNF.type = 'bandpass'; this.tNF.Q.value = 3;
    this.tNG = ctx.createGain(); this.tNG.gain.value = 0;
    this.tN.connect(this.tNF); this.tNF.connect(this.tNG); this.tNG.connect(this.engineBus);

    // --- tyre squeal ---
    this.sN = this.loopNoise(this.white);
    this.sF = ctx.createBiquadFilter(); this.sF.type = 'bandpass'; this.sF.Q.value = 9; this.sF.frequency.value = 1100;
    this.sF2 = ctx.createBiquadFilter(); this.sF2.type = 'bandpass'; this.sF2.Q.value = 14; this.sF2.frequency.value = 1900;
    this.sOsc = ctx.createOscillator(); this.sOsc.type = 'triangle'; this.sOsc.frequency.value = 950;
    this.sVib = ctx.createOscillator(); this.sVib.frequency.value = 13; this.sVibG = ctx.createGain(); this.sVibG.gain.value = 35;
    this.sVib.connect(this.sVibG); this.sVibG.connect(this.sOsc.frequency);
    this.sOscG = ctx.createGain(); this.sOscG.gain.value = 0.12;
    this.sG = ctx.createGain(); this.sG.gain.value = 0;
    this.sN.connect(this.sF); this.sN.connect(this.sF2); this.sF.connect(this.sG); this.sF2.connect(this.sG);
    this.sOsc.connect(this.sOscG); this.sOscG.connect(this.sG);
    this.sG.connect(this.sfxBus); this.sOsc.start(); this.sVib.start();

    // --- gravel / offroad rumble ---
    this.gN = this.loopNoise(this.brown);
    this.gF = ctx.createBiquadFilter(); this.gF.type = 'lowpass'; this.gF.frequency.value = 600;
    this.gG = ctx.createGain(); this.gG.gain.value = 0;
    this.gN.connect(this.gF); this.gF.connect(this.gG); this.gG.connect(this.sfxBus);
    // gravel crackle (high band)
    this.gcN = this.loopNoise(this.white);
    this.gcF = ctx.createBiquadFilter(); this.gcF.type = 'highpass'; this.gcF.frequency.value = 2500;
    this.gcG = ctx.createGain(); this.gcG.gain.value = 0;
    this.gcN.connect(this.gcF); this.gcF.connect(this.gcG); this.gcG.connect(this.sfxBus);

    // --- road + wind ---
    this.rN = this.loopNoise(this.brown);
    this.rF = ctx.createBiquadFilter(); this.rF.type = 'lowpass'; this.rF.frequency.value = 160;
    this.rG = ctx.createGain(); this.rG.gain.value = 0;
    this.rN.connect(this.rF); this.rF.connect(this.rG); this.rG.connect(this.sfxBus);
    this.wN = this.loopNoise(this.white);
    this.wF = ctx.createBiquadFilter(); this.wF.type = 'bandpass'; this.wF.Q.value = 0.6; this.wF.frequency.value = 700;
    this.wG = ctx.createGain(); this.wG.gain.value = 0;
    this.wN.connect(this.wF); this.wF.connect(this.wG); this.wG.connect(this.sfxBus);
    this.lastShift = 0;
    this.lastBlow = 0;
    this.popT = 0;
    this.buildAmbience();
  }

  // ---------------------------------------------------------------- ambience
  buildAmbience() {
    const ctx = this.ctx;
    this.ambBus = ctx.createGain(); this.ambBus.gain.value = this.vol.ambience ?? 0.7;
    this.ambLP = ctx.createBiquadFilter(); this.ambLP.type = 'lowpass'; this.ambLP.frequency.value = 18000;
    this.ambBus.connect(this.ambLP); this.ambLP.connect(this.master);
    const noiseChain = (buf, type, f, q, gain = 0) => {
      const src = this.loopNoise(buf);
      const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
      const g = ctx.createGain(); g.gain.value = gain;
      src.connect(flt); flt.connect(g); g.connect(this.ambBus);
      return { src, flt, g };
    };
    const lfo = (freq, depth, target) => {
      const o = ctx.createOscillator(); o.frequency.value = freq;
      const g = ctx.createGain(); g.gain.value = depth;
      o.connect(g); g.connect(target); o.start(); return { o, g };
    };
    // wind through trees (gusting)
    this.aTrees = noiseChain(this.brown, 'bandpass', 650, 0.7);
    this.aTreesMod = ctx.createGain(); this.aTreesMod.gain.value = 0.6;
    this.aTrees.g.disconnect(); this.aTrees.g.connect(this.aTreesMod); this.aTreesMod.connect(this.ambBus);
    lfo(0.13, 0.35, this.aTreesMod.gain); lfo(0.37, 0.15, this.aTreesMod.gain);
    lfo(0.09, 220, this.aTrees.flt.frequency);
    // desert / snow whistle wind
    this.aWhistle = noiseChain(this.white, 'bandpass', 900, 9);
    lfo(0.11, 260, this.aWhistle.flt.frequency); lfo(0.23, 120, this.aWhistle.flt.frequency);
    // low mountain rumble
    this.aRumble = noiseChain(this.brown, 'lowpass', 260, 0.5);
    // lake water lapping (amplitude modulated low noise)
    this.aLake = noiseChain(this.brown, 'lowpass', 520, 0.8);
    this.aLakeMod = ctx.createGain(); this.aLakeMod.gain.value = 0.5;
    this.aLake.g.disconnect(); this.aLake.g.connect(this.aLakeMod); this.aLakeMod.connect(this.ambBus);
    lfo(0.42, 0.45, this.aLakeMod.gain); lfo(0.71, 0.2, this.aLakeMod.gain);
    // rain: hiss + body
    this.aRain = noiseChain(this.white, 'bandpass', 3200, 0.45);
    this.aRainLow = noiseChain(this.brown, 'lowpass', 900, 0.6);
    // crickets: 4.4 kHz carrier gated by a fast square and a slow chirp LFO
    const cr = ctx.createOscillator(); cr.frequency.value = 4400; cr.type = 'sine';
    const g1 = ctx.createGain(); g1.gain.value = 0;
    const g2 = ctx.createGain(); g2.gain.value = 0;
    const gate = ctx.createOscillator(); gate.type = 'square'; gate.frequency.value = 29;
    const gateG = ctx.createGain(); gateG.gain.value = 0.5; gate.connect(gateG); gateG.connect(g1.gain);
    const chirp = ctx.createOscillator(); chirp.type = 'square'; chirp.frequency.value = 1.7;
    const chirpG = ctx.createGain(); chirpG.gain.value = 0.5; chirp.connect(chirpG); chirpG.connect(g2.gain);
    this.aCricket = ctx.createGain(); this.aCricket.gain.value = 0;
    cr.connect(g1); g1.connect(g2); g2.connect(this.aCricket); this.aCricket.connect(this.ambBus);
    const cr2 = ctx.createOscillator(); cr2.frequency.value = 4950; const g3 = ctx.createGain(); g3.gain.value = 0.35; cr2.connect(g3); g3.connect(g1);
    for (const o of [cr, cr2, gate, chirp]) o.start();
    // horn: two detuned square voices through a resonant band
    this.hornG = ctx.createGain(); this.hornG.gain.value = 0;
    const hb = ctx.createBiquadFilter(); hb.type = 'bandpass'; hb.frequency.value = 900; hb.Q.value = 1.2;
    const hs = ctx.createWaveShaper(); const curve = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 127.5 - 1; curve[i] = Math.tanh(x * 3); } hs.curve = curve;
    for (const f of [415, 520]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(hb); o.start(); }
    hb.connect(hs); hs.connect(this.hornG); this.hornG.connect(this.sfxBus);
    this.birdT = 1.5; this.dropT = 0;
    this.env = { forest: 0, mountain: 0, desert: 0, lake: 0, meadow: 0, day: 1, night: 0, rain: 0, snow: 0, wind: 0.2, water: 0, interior: false };
  }

  // env: biome weights + weather + time of day
  updateAmbience(env, dt) {
    if (!this.ready || !this.aTrees) return;
    const t = this.ctx.currentTime, k = 0.6;
    const e = env;
    const veg = e.forest + e.meadow * 0.6 + e.lake * 0.5;
    const quietRain = 1 - Math.min(1, e.rain * 0.9);
    this.aTrees.g.gain.setTargetAtTime((0.05 + 0.22 * e.wind) * (e.forest + e.lake * 0.5 + e.meadow * 0.4) * (e.interior ? 0.5 : 1), t, k);
    this.aWhistle.g.gain.setTargetAtTime((e.desert * (0.03 + 0.1 * e.wind) + e.snow * 0.09 + e.mountain * e.wind * 0.04) * (e.interior ? 0.6 : 1), t, k);
    this.aRumble.g.gain.setTargetAtTime((e.mountain * 0.12 + e.desert * 0.05) * (0.4 + e.wind) * (e.interior ? 0.6 : 1), t, k);
    this.aLake.g.gain.setTargetAtTime(e.water * 0.35 * (e.interior ? 0.45 : 1), t, k);
    this.aRain.g.gain.setTargetAtTime(e.rain * (e.interior ? 0.22 : 0.16), t, 0.4);
    this.aRain.flt.frequency.setTargetAtTime(e.interior ? 1800 : 3200, t, 0.3);
    this.aRainLow.g.gain.setTargetAtTime(e.rain * (e.interior ? 0.3 : 0.12), t, 0.4);
    this.aCricket.gain.setTargetAtTime(0.018 * e.night * veg * quietRain * (1 - e.snow) * (e.interior ? 0.5 : 1), t, 1.0);
    this.ambLP.frequency.setTargetAtTime(e.interior ? 5200 : 18000, t, 0.2);
    // birds by day
    this.birdT -= dt;
    if (this.birdT <= 0) {
      this.birdT = 0.8 + Math.random() * 4.5 / Math.max(0.2, veg);
      const lvl = e.day * veg * quietRain * (1 - e.snow * 0.8);
      if (lvl > 0.08) this.bird(lvl * (e.interior ? 0.4 : 1));
    }
    // heavy rain: individual drops on the roof (cockpit)
    if (e.interior && e.rain > 0.1) {
      this.dropT -= dt;
      if (this.dropT <= 0) { this.dropT = 0.02 + Math.random() * 0.12 / e.rain; this.burst(0.012, 2500 + Math.random() * 3000, 0.05 * e.rain, this.ambBus, 3); }
    }
  }

  bird(level) {
    const ctx = this.ctx, t0 = ctx.currentTime + 0.02;
    const notes = 2 + Math.floor(Math.random() * 5);
    const base = 2200 + Math.random() * 2200;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const out = ctx.createGain(); out.gain.value = 0.05 * level;
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; out.connect(pan); pan.connect(this.ambBus); } else out.connect(this.ambBus);
    const kind = Math.random();
    for (let i = 0; i < notes; i++) {
      const st = t0 + i * (0.09 + Math.random() * 0.08);
      const o = ctx.createOscillator(); o.type = 'sine';
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, st);
      const f0 = base * (0.9 + Math.random() * 0.25);
      if (kind < 0.5) { o.frequency.setValueAtTime(f0, st); o.frequency.exponentialRampToValueAtTime(f0 * 1.6, st + 0.06); }
      else { o.frequency.setValueAtTime(f0 * 1.4, st); o.frequency.exponentialRampToValueAtTime(f0 * 0.8, st + 0.08); }
      g.gain.exponentialRampToValueAtTime(1, st + 0.012); g.gain.exponentialRampToValueAtTime(0.001, st + 0.085);
      // warble
      const fm = ctx.createOscillator(); fm.frequency.value = 40 + Math.random() * 40; const fmg = ctx.createGain(); fmg.gain.value = f0 * 0.05; fm.connect(fmg); fmg.connect(o.frequency);
      o.connect(g); g.connect(out); o.start(st); o.stop(st + 0.1); fm.start(st); fm.stop(st + 0.1);
    }
  }

  horn(on) {
    if (!this.ready || !this.hornG) return;
    const t = this.ctx.currentTime;
    this.hornG.gain.setTargetAtTime(on ? 0.22 : 0, t, on ? 0.012 : 0.03);
  }
  // indicator relay: tick when the lamp lights, softer tock when it goes off
  relay(on, interior) {
    if (!this.ready) return;
    const g = interior ? 1 : 0.35;
    this.burst(0.018, on ? 2600 : 1500, (on ? 0.16 : 0.1) * g, this.sfxBus, 4);
    this.thump(0.03 * g, on ? 380 : 260);
  }
  wiper(interior, speed = 1) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.white;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.4;
    f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(1700, t + 0.25 / speed); f.frequency.linearRampToValueAtTime(800, t + 0.5 / speed);
    const g = ctx.createGain(); const L = (interior ? 0.07 : 0.025);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(L, t + 0.08); g.gain.linearRampToValueAtTime(L * 0.7, t + 0.4 / speed); g.gain.linearRampToValueAtTime(0.0001, t + 0.55 / speed);
    s.connect(f); f.connect(g); g.connect(this.sfxBus); s.start(t, Math.random()); s.stop(t + 0.6 / speed);
    this.thump(interior ? 0.05 : 0.015, 120);
  }
  thunder(dist) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const delay = Math.min(8, dist / 343);
    const t = ctx.currentTime + delay;
    const lvl = Math.max(0.15, 1 - dist / 3200);
    const s = ctx.createBufferSource(); s.buffer = this.brown;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(dist < 800 ? 1600 : 500, t); f.frequency.exponentialRampToValueAtTime(140, t + 3.5);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9 * lvl, t + (dist < 800 ? 0.05 : 0.35));
    g.gain.exponentialRampToValueAtTime(0.35 * lvl, t + 1.2); g.gain.exponentialRampToValueAtTime(0.5 * lvl, t + 1.8); g.gain.exponentialRampToValueAtTime(0.001, t + 5);
    s.connect(f); f.connect(g); g.connect(this.ambBus); s.start(t, Math.random()); s.stop(t + 5.2);
    if (dist < 900) this.thump(0.8 * lvl, 45);
  }

  setVolumes(v) {
    this.vol = { ...v };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : v.master, t, 0.05);
    this.engineBus.gain.setTargetAtTime(v.engine, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(v.sfx, t, 0.05);
    if (this.ambBus) this.ambBus.gain.setTargetAtTime(this.inGarage ? 0 : (v.ambience ?? 0.7), t, 0.05);
    if (this.roomG) this.roomG.gain.setTargetAtTime(this.inGarage ? (v.ambience ?? 0.7) : 0, t, 0.3);
  }
  // v6 garage ambience: the outdoor ambience fades out, a quiet room tone
  // (ventilation hiss, mains hum of the LED panels, a far-off compressor) fades in
  garage(on) {
    this.inGarage = !!on;
    if (!this.ctx) return;
    if (!this.roomG) {
      const ctx = this.ctx;
      this.roomG = ctx.createGain(); this.roomG.gain.value = 0; this.roomG.connect(this.master);
      const hiss = this.loopNoise(this.noiseBuffer(3, true));
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
      const hg = ctx.createGain(); hg.gain.value = 0.09;
      hiss.connect(lp); lp.connect(hg); hg.connect(this.roomG);
      for (const [f, gv] of [[100, 0.006], [200, 0.003], [300, 0.0015]]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
        const g = ctx.createGain(); g.gain.value = gv; o.connect(g); g.connect(this.roomG); o.start();
      }
      // slow compressor pulse far away
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
      const lg = ctx.createGain(); lg.gain.value = 0.02;
      const cmp = ctx.createOscillator(); cmp.type = 'sawtooth'; cmp.frequency.value = 48;
      const cf = ctx.createBiquadFilter(); cf.type = 'lowpass'; cf.frequency.value = 160;
      const cg = ctx.createGain(); cg.gain.value = 0.015;
      lfo.connect(lg); lg.connect(cg.gain); cmp.connect(cf); cf.connect(cg); cg.connect(this.roomG);
      lfo.start(); cmp.start();
    }
    this.setVolumes(this.vol);
  }
  // engine character per vehicle: cylinders (pitch), low-pass (darkness), idle burble, pops
  // eng: optional engine part profile {cyl, lp, burble, pops} (v4 garage engines)
  setProfile(id, eng) {
    if (eng && eng.cyl) { this.profile = { cyl: eng.cyl, lp: eng.lp ?? 1, burble: eng.burble ?? 1, pops: eng.pops }; return; }
    this.profile = {
      supercar: { cyl: 10, lp: 1.1, burble: 0.8 },
      truck: { cyl: 6, lp: 0.45, burble: 1.6, pops: false },
      rally: { cyl: 4, lp: 1.0, burble: 0.9 },
      muscle: { cyl: 8, lp: 0.7, burble: 2.0 },
      suv: { cyl: 6, lp: 0.8, burble: 1.0, pops: false },
      coupe: { cyl: 6, lp: 1.0, burble: 1.0 },
      sedan: { cyl: 6, lp: 0.95, burble: 1.0 },
      hatch: { cyl: 4, lp: 1.05, burble: 1.0 },
      pickup: { cyl: 8, lp: 0.7, burble: 1.9 },
      gt: { cyl: 12, lp: 1.2, burble: 0.7 },
    }[id] || { cyl: 6, lp: 1, burble: 1 };
  }
  // truck air brakes releasing (a short filtered hiss)
  airBrake() { if (this.ready) this.burst(0.45, 2600, 0.22, this.sfxBus, 0.7); }
  setMuted(m) { this.muted = m; this.setVolumes(this.vol); }

  // per-frame update from the vehicle state
  update(car, dt, interior, active) {
    if (!this.ready || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const k = 0.035;
    const rpm = car.rpm, thr = car.throttleOut;
    const load = clamp(thr * 0.85 + 0.15, 0, 1);
    const prof = this.profile || { cyl: 6, lp: 1, burble: 1 };
    const f0 = Math.max(14, (rpm / 60) * prof.cyl / 2); // firing frequency for this engine
    const on = active ? 1 : 0;
    this.eOsc1.frequency.setTargetAtTime(f0, t, 0.012);
    this.eOsc2.frequency.setTargetAtTime(f0 * 0.5, t, 0.012);
    this.eOsc3.frequency.setTargetAtTime(f0 * 2.01, t, 0.012);
    this.eLFO.frequency.setTargetAtTime(f0 * 0.5, t, 0.012);
    this.eNoiseF.frequency.setTargetAtTime(f0 * 3.2, t, 0.02);
    this.eNoiseG.gain.setTargetAtTime(0.05 + 0.32 * load * clamp(rpm / (0.9 * (car.p.redline || 7800)), 0, 1), t, k);
    this.eG3.gain.setTargetAtTime(0.02 + 0.1 * load, t, k);
    this.eLFOG.gain.setTargetAtTime((0.12 + 0.2 * (1 - load)) * prof.burble, t, k);
    const cutoff = (500 + rpm * 0.35 * (8000 / (car.p.limiter || 8000)) + load * 3800) * prof.lp;
    this.eLP.frequency.setTargetAtTime(interior ? cutoff * 0.6 : cutoff, t, k);
    const vol = (0.22 + 0.3 * load + 0.12 * clamp(rpm / (car.p.limiter || 8000), 0, 1)) * on;
    this.eOut.gain.setTargetAtTime(vol, t, k);
    // off-throttle pops at high rpm
    if (active && prof.pops !== false && thr < 0.05 && rpm > 0.58 * (car.p.redline || 7800) && (car.lastThrottle || 0) > 0.6) this.popT = 0.5;
    if (this.popT > 0) {
      this.popT -= dt;
      if (Math.random() < dt * 22) this.burst(0.06 + Math.random() * 0.05, 300 + Math.random() * 500, 0.25 + Math.random() * 0.25, this.engineBus);
    }
    car.lastThrottle = thr;
    // turbo
    const boost = car.boost || 0;
    const tl = car.p.turboLevel || 1; // big turbo: lower, louder whistle
    this.tOsc.frequency.setTargetAtTime((1800 + boost * 4200 + rpm * 0.2) * (tl > 1 ? 0.8 : 1), t, 0.05);
    this.tG.gain.setTargetAtTime(boost * boost * 0.035 * (tl > 1 ? 1.7 : 1) * on, t, 0.05);
    this.tNF.frequency.setTargetAtTime(2200 + boost * 2500, t, 0.05);
    this.tNG.gain.setTargetAtTime(boost * 0.05 * on, t, 0.05);
    if (car.blowoff > 0.5 && performance.now() - this.lastBlow > 700 && active) { this.lastBlow = performance.now(); this.blowoff(car.blowoff * (tl > 1 ? 1.4 : 1)); }
    // tyres
    let slip = 0, gravel = 0, onCount = 0;
    for (const w of car.wheels) {
      if (!w.contact) continue;
      onCount++;
      const s = clamp((w.slip - 0.9) / 2.2, 0, 1);
      if (w.surf === 0) slip = Math.max(slip, s * (1 - (this.snowRoad || 0) * 0.8)); else gravel += 0.25;
    }
    const v = car.speed;
    const sq = slip * clamp(v / 8, 0, 1) * on;
    this.sG.gain.setTargetAtTime(sq * 0.32, t, 0.04);
    this.sF.frequency.setTargetAtTime(900 + slip * 500, t, 0.05);
    this.sOsc.frequency.setTargetAtTime(880 + slip * 260, t, 0.05);
    this.gG.gain.setTargetAtTime(gravel * clamp(v / 15, 0, 1) * 0.5 * on, t, 0.05);
    this.gcG.gain.setTargetAtTime(gravel * clamp(v / 20, 0, 1) * 0.06 * on, t, 0.05);
    this.rG.gain.setTargetAtTime(clamp(v / 40, 0, 1) * 0.35 * on * (onCount ? 1 : 0.2), t, 0.08);
    const wind = clamp(v / 70, 0, 1);
    this.wG.gain.setTargetAtTime(wind * wind * (interior ? 0.12 : 0.28) * on, t, 0.1);
    this.wF.frequency.setTargetAtTime(400 + v * 18, t, 0.1);
    // gear shift
    if ((car.shifted || 0) !== this._shifts) {
      if (this._shifts !== undefined && active) this.click(0.12, 2600, this.sfxBus), this.thump(0.18, 90);
      this._shifts = car.shifted || 0;
    }
  }

  burst(dur, freq, gain, bus = this.sfxBus, q = 1.5) {
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.white;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus);
    s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  thump(gain, freq = 70) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(freq * 1.8, t); o.frequency.exponentialRampToValueAtTime(freq * 0.5, t + 0.25);
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + 0.32);
  }
  impact(strength) {
    if (!this.ready) return;
    const s = clamp(strength / 6, 0.05, 1);
    this.thump(0.9 * s, 60);
    this.burst(0.25 * s + 0.05, 500, 0.8 * s);
    this.burst(0.15, 2400, 0.25 * s, this.sfxBus, 0.8);
  }
  // v4: continuous scrape: metal grind on guardrails (bright, ringing) or a
  // duller rub along the invisible road edge. level 0..1, called every frame.
  scrape(level, metal) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (!this.scr) {
      const src = this.loopNoise(this.white);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3.5; bp.frequency.value = 2600;
      const ring = ctx.createBiquadFilter(); ring.type = 'peaking'; ring.frequency.value = 4300; ring.Q.value = 9; ring.gain.value = 10;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(bp); bp.connect(ring); ring.connect(g); g.connect(this.sfxBus);
      this.scr = { bp, ring, g };
    }
    const S = this.scr, l = clamp(level, 0, 1);
    S.g.gain.setTargetAtTime(l * (metal ? 0.55 : 0.28), t, l > S.g.gain.value ? 0.02 : 0.08);
    S.bp.frequency.setTargetAtTime(metal ? 2200 + 2200 * l : 700 + 500 * l, t, 0.05);
    S.ring.gain.setTargetAtTime(metal ? 12 : 0, t, 0.05);
  }
  // a metallic clang for hard guardrail hits (on top of impact())
  clang(strength) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime, s = clamp(strength / 6, 0.1, 1);
    for (const [f, d] of [[523, 0.5], [1187, 0.35], [2290, 0.25]]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f * (0.97 + Math.random() * 0.06);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.18 * s, t); g.gain.exponentialRampToValueAtTime(0.0008, t + d);
      o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + d + 0.02);
    }
    this.burst(0.08, 5200, 0.3 * s, this.sfxBus, 1.2);
  }
  click(gain = 0.15, freq = 3000, bus) {
    if (!this.ready) return;
    this.burst(0.03, freq, gain, bus || this.sfxBus, 2);
  }
  blowoff(amount) {
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.white;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2.2;
    f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(700, t + 0.45);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35 * amount, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    s.connect(f); f.connect(g); g.connect(this.engineBus);
    s.start(t); s.stop(t + 0.55);
  }
  ui() { this.click(0.08, 4200); }
}
