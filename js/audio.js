// Synthesised audio (Web Audio API): layered engine, turbo + blow-off,
// tyre squeal, gravel, wind, impacts, gear shifts, UI clicks.
import { clamp, lerp } from './util.js';

export class AudioSys {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.vol = { master: 0.8, engine: 0.85, sfx: 0.8 };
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
  }

  setVolumes(v) {
    this.vol = { ...v };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : v.master, t, 0.05);
    this.engineBus.gain.setTargetAtTime(v.engine, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(v.sfx, t, 0.05);
  }
  setMuted(m) { this.muted = m; this.setVolumes(this.vol); }

  // per-frame update from the vehicle state
  update(car, dt, interior, active) {
    if (!this.ready || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const k = 0.035;
    const rpm = car.rpm, thr = car.throttleOut;
    const load = clamp(thr * 0.85 + 0.15, 0, 1);
    const f0 = Math.max(18, (rpm / 60) * 3); // inline-6 firing frequency
    const on = active ? 1 : 0;
    this.eOsc1.frequency.setTargetAtTime(f0, t, 0.012);
    this.eOsc2.frequency.setTargetAtTime(f0 * 0.5, t, 0.012);
    this.eOsc3.frequency.setTargetAtTime(f0 * 2.01, t, 0.012);
    this.eLFO.frequency.setTargetAtTime(f0 * 0.5, t, 0.012);
    this.eNoiseF.frequency.setTargetAtTime(f0 * 3.2, t, 0.02);
    this.eNoiseG.gain.setTargetAtTime(0.05 + 0.32 * load * clamp(rpm / 7000, 0, 1), t, k);
    this.eG3.gain.setTargetAtTime(0.02 + 0.1 * load, t, k);
    this.eLFOG.gain.setTargetAtTime(0.12 + 0.2 * (1 - load), t, k);
    const cutoff = 500 + rpm * 0.35 + load * 3800;
    this.eLP.frequency.setTargetAtTime(interior ? cutoff * 0.6 : cutoff, t, k);
    const vol = (0.22 + 0.3 * load + 0.12 * clamp(rpm / 8000, 0, 1)) * on;
    this.eOut.gain.setTargetAtTime(vol, t, k);
    // off-throttle pops at high rpm
    if (active && thr < 0.05 && rpm > 4500 && (car.lastThrottle || 0) > 0.6) this.popT = 0.5;
    if (this.popT > 0) {
      this.popT -= dt;
      if (Math.random() < dt * 22) this.burst(0.06 + Math.random() * 0.05, 300 + Math.random() * 500, 0.25 + Math.random() * 0.25, this.engineBus);
    }
    car.lastThrottle = thr;
    // turbo
    const boost = car.boost || 0;
    this.tOsc.frequency.setTargetAtTime(1800 + boost * 4200 + rpm * 0.2, t, 0.05);
    this.tG.gain.setTargetAtTime(boost * boost * 0.035 * on, t, 0.05);
    this.tNF.frequency.setTargetAtTime(2200 + boost * 2500, t, 0.05);
    this.tNG.gain.setTargetAtTime(boost * 0.05 * on, t, 0.05);
    if (car.blowoff > 0.5 && performance.now() - this.lastBlow > 700 && active) { this.lastBlow = performance.now(); this.blowoff(car.blowoff); }
    // tyres
    let slip = 0, gravel = 0, onCount = 0;
    for (const w of car.wheels) {
      if (!w.contact) continue;
      onCount++;
      const s = clamp((w.slip - 0.9) / 2.2, 0, 1);
      if (w.surf === 0) slip = Math.max(slip, s); else gravel += 0.25;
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
