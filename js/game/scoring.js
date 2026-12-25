// Drift scoring (angle x speed, combo multiplier, linked transitions).
// Emits events for UI popups.
import { clamp } from '../util.js';

export class DriftScore {
  constructor() { this.reset(); }
  reset() {
    this.total = 0; this.current = 0; this.mult = 1; this.active = false;
    this.endTimer = 0; this.driftTime = 0; this.side = 0; this.angle = 0; this.events = [];
    this.bestSingle = 0; this.maxCombo = 1;
  }
  update(dt, car, onRoadFrac) {
    const beta = car.slipAngle * 57.2958;
    const ab = Math.abs(beta);
    const v = car.speed;
    const grounded = car.wheels.some((w) => w.contact);
    this.angle = ab;
    const drifting = ab > 12 && ab < 115 && v > 8 && grounded && car.forwardSpeed > 2;
    if (car.impact > 2.8 && this.active) {
      this.events.push({ type: 'crash', points: Math.round(this.current) });
      this.active = false; this.current = 0; this.mult = 1; this.driftTime = 0;
      return;
    }
    if (drifting) {
      if (onRoadFrac < 0.25) {
        if (this.active && this.current > 50) this.events.push({ type: 'offroad', points: Math.round(this.current) });
        this.active = false; this.current = 0; this.mult = 1; this.driftTime = 0;
        return;
      }
      const s = Math.sign(beta);
      if (!this.active) { this.active = true; this.current = 0; this.driftTime = 0; this.side = s; this.mult = Math.max(1, this.mult); }
      else if (s !== this.side && this.driftTime > 0.6) {
        this.side = s;
        this.mult = Math.min(8, this.mult + 1);
        this.events.push({ type: 'link', mult: this.mult });
      }
      this.endTimer = 0;
      this.driftTime += dt;
      const rate = (Math.min(ab, 70) - 8) * Math.min(v, 45) * 0.55;
      this.current += rate * dt;
      // sustained drift grows the multiplier
      const target = 1 + Math.floor(this.driftTime / 2.5) * 0.5;
      if (target > this.mult && this.mult < 8) { this.mult = Math.min(8, target); this.events.push({ type: 'mult', mult: this.mult }); }
      this.maxCombo = Math.max(this.maxCombo, this.mult);
    } else if (this.active) {
      this.endTimer += dt;
      if (this.endTimer > 1.1) {
        const pts = Math.round(this.current * this.mult);
        this.total += pts;
        this.bestSingle = Math.max(this.bestSingle, pts);
        this.events.push({ type: 'bank', points: pts, mult: this.mult, time: this.driftTime });
        this.active = false; this.current = 0; this.driftTime = 0;
        this.mult = 1;
      }
    }
  }
  live() { return Math.round(this.current * this.mult); }
}
