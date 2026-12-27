// Keyboard (rebindable), Gamepad API and touch input merged into one control state.
import { clamp } from './util.js';

export class Input {
  constructor(settings) {
    this.settings = settings;
    this.keys = new Set();
    this.edges = new Set();
    this.kb = { throttle: 0, brake: 0, steer: 0 };
    this.touch = { active: false, steer: 0, throttle: 0, brake: 0, handbrake: 0, tilt: 0, horn: 0, nitro: 0 };
    this.touchEdges = new Set();
    this.padIndex = -1;
    this.padPrev = [];
    this.lastDevice = 'keyboard';
    this.listening = null; // key rebinding callback
    this.enabled = true;
    window.addEventListener('keydown', (e) => {
      if (this.listening) { e.preventDefault(); const cb = this.listening; this.listening = null; cb(e.code); return; }
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (!this.keys.has(e.code)) this.edges.add(e.code);
      this.keys.add(e.code);
      this.lastDevice = 'keyboard';
      this.touch.used = false;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    window.addEventListener('blur', () => { this.keys.clear(); });
    window.addEventListener('gamepadconnected', (e) => { this.padIndex = e.gamepad.index; this.lastDevice = 'gamepad'; });
    window.addEventListener('gamepaddisconnected', () => { this.padIndex = -1; });
    this.tiltZero = null;
    this.onOrientation = (e) => {
      // landscape: use beta (or gamma) depending on orientation
      const angle = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
      let v = Math.abs(angle) === 90 ? e.beta : e.gamma;
      if (angle === -90 || angle === 270) v = -v;
      if (v == null) return;
      this.touch.tilt = clamp(v / 30, -1, 1);
    };
  }

  async enableTilt() {
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') return false;
      }
      window.addEventListener('deviceorientation', this.onOrientation);
      return true;
    } catch (e) { return false; }
  }
  disableTilt() { window.removeEventListener('deviceorientation', this.onOrientation); }

  bound(action) { return this.settings.keys[action] || []; }
  down(action) { return this.bound(action).some((k) => this.keys.has(k)); }
  pressed(action) { return this.bound(action).some((k) => this.edges.has(k)); }

  pad() {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    if (this.padIndex >= 0 && pads[this.padIndex]) return pads[this.padIndex];
    for (const p of pads) if (p) { this.padIndex = p.index; return p; }
    return null;
  }

  // Returns the merged control state for this frame.
  poll(dt, speed) {
    const c = this.settings.controls;
    const out = { throttle: 0, brake: 0, steer: 0, handbrake: 0, clutch: 0, shiftUp: false, shiftDown: false, camera: false, reset: false, pause: false, lookBack: false, lights: false, indLeft: false, indRight: false, hazard: false, wipers: false, horn: false, photo: false, map: false, analogSteer: false, nitro: 0 };
    if (!this.enabled) { this.edges.clear(); this.touchEdges.clear(); return out; }
    // ---- keyboard (digital -> smoothed analog) ----
    const kbT = this.down('throttle') ? 1 : 0, kbB = this.down('brake') ? 1 : 0;
    this.kb.throttle += clamp(kbT - this.kb.throttle, -dt * 10, dt * 7);
    this.kb.brake += clamp(kbB - this.kb.brake, -dt * 10, dt * 8);
    const dir = (this.down('right') ? 1 : 0) - (this.down('left') ? 1 : 0);
    // speed-sensitive steering rate; faster return to centre
    const rate = (dir === 0 ? 5.5 : Math.sign(dir) !== Math.sign(this.kb.steer) && this.kb.steer !== 0 ? 6.5 : 3.2) * c.steerSpeed;
    this.kb.steer += clamp(dir - this.kb.steer, -dt * rate, dt * rate);
    out.throttle = this.kb.throttle; out.brake = this.kb.brake; out.steer = this.kb.steer;
    out.handbrake = this.down('handbrake') ? 1 : 0;
    out.clutch = this.down('clutch') ? 1 : 0;
    out.lookBack = this.down('lookBack');
    out.shiftUp = this.pressed('shiftUp'); out.shiftDown = this.pressed('shiftDown');
    out.camera = this.pressed('camera'); out.reset = this.pressed('reset'); out.pause = this.pressed('pause'); out.lights = this.pressed('lights');
    for (const k of ['indLeft', 'indRight', 'hazard', 'wipers', 'photo', 'map']) out[k] = this.pressed(k);
    out.horn = this.down('horn');
    out.nitro = this.down('nitro') ? 1 : 0;

    // ---- gamepad ----
    const gp = this.pad();
    if (gp) {
      const b = (i) => (gp.buttons[i] ? gp.buttons[i].value : 0);
      const pressed = (i) => gp.buttons[i] && gp.buttons[i].pressed && !this.padPrev[i];
      let sx = gp.axes[0] || 0;
      const dz = c.deadzone;
      sx = Math.abs(sx) < dz ? 0 : Math.sign(sx) * (Math.abs(sx) - dz) / (1 - dz);
      sx = Math.sign(sx) * Math.pow(Math.abs(sx), c.linearity);
      const rt = b(7), lt = b(6);
      const any = Math.abs(sx) > 0 || rt > 0.02 || lt > 0.02 || gp.buttons.some((x) => x.pressed);
      if (any) this.lastDevice = 'gamepad';
      if (this.lastDevice === 'gamepad') {
        out.steer = clamp(sx * c.steerSensitivity, -1, 1);
        out.analogSteer = true;
        out.throttle = Math.max(out.throttle, rt);
        out.brake = Math.max(out.brake, lt);
      }
      if (b(0) > 0.5) out.handbrake = 1;
      if (b(1) > 0.5) out.clutch = 1;
      out.shiftUp = out.shiftUp || pressed(5);
      out.shiftDown = out.shiftDown || pressed(4);
      out.camera = out.camera || pressed(3);
      out.reset = out.reset || pressed(2);
      out.pause = out.pause || pressed(9);
      out.lookBack = out.lookBack || b(10) > 0.5;
      out.horn = out.horn || b(11) > 0.5;
      if (b(8) > 0.5) out.nitro = 1; // View / Select = nitro (hold)
      out.lights = out.lights || pressed(12);
      out.indLeft = out.indLeft || pressed(14);
      out.indRight = out.indRight || pressed(15);
      out.wipers = out.wipers || pressed(13);
      this.padPrev = gp.buttons.map((x) => x.pressed);
      if (c.vibration && gp.vibrationActuator && this.rumble > 0.05) {
        try { gp.vibrationActuator.playEffect('dual-rumble', { duration: 60, strongMagnitude: Math.min(1, this.rumble), weakMagnitude: Math.min(1, this.rumble * 0.6) }); } catch (e) { /* ignore */ }
        this.rumble = 0;
      }
    }

    // ---- touch ----
    const T = this.touch;
    if (T.active) {
      let st = c.touchMode === 'tilt' ? T.tilt : T.steer;
      const dz = c.deadzone * 0.5;
      st = Math.abs(st) < dz ? 0 : Math.sign(st) * (Math.abs(st) - dz) / (1 - dz);
      st = Math.sign(st) * Math.pow(Math.abs(st), c.linearity);
      if (c.touchMode === 'buttons') st = T.steer;
      if (T.used) {
        out.steer = clamp(st * c.steerSensitivity, -1, 1);
        out.analogSteer = c.touchMode !== 'buttons';
        out.throttle = Math.max(out.throttle, T.throttle);
        out.brake = Math.max(out.brake, T.brake);
        out.handbrake = Math.max(out.handbrake, T.handbrake);
      }
      for (const e of this.touchEdges) out[e] = true;
      if (T.horn) out.horn = true;
      if (T.nitro) out.nitro = 1;
    }
    this.edges.clear();
    this.touchEdges.clear();
    return out;
  }
}
