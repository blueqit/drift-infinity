// Camera rig: cockpit, chase, hood and orbit/photo modes.
import * as THREE from '../vendor/three.module.min.js';
import { clamp, lerp, wrapAngle } from './util.js';

export const CAM_MODES = ['cockpit', 'chase', 'hood', 'orbit'];

export class CameraRig {
  constructor(camera, world, dom) {
    this.cam = camera;
    this.world = world;
    this.mode = 'chase';
    this.yaw = 0; this.yawVel = 0;
    this.pos = new THREE.Vector3();
    this.posVel = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.orbit = { yaw: 0.6, pitch: 0.18, dist: 7, auto: true, idle: 0 };
    this.headQ = new THREE.Quaternion();
    this.head = new THREE.Vector3();
    this.g = { x: 0, z: 0 };
    this.fov = 65;
    this.shake = 0;
    this.init = false;
    this._gq = {};
    // orbit interaction
    let drag = null;
    dom.addEventListener('pointerdown', (e) => { if (this.mode === 'orbit') { drag = { x: e.clientX, y: e.clientY }; this.orbit.auto = false; this.orbit.idle = 0; } });
    window.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this.orbit.yaw -= (e.clientX - drag.x) * 0.006;
      this.orbit.pitch = clamp(this.orbit.pitch + (e.clientY - drag.y) * 0.004, -0.05, 1.3);
      drag = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointerup', () => { drag = null; });
    // v4 free look: in the driving views, dragging a finger / the mouse on the
    // open screen (not on a button: those sit above the canvas and keep their
    // own pointers) orbits / turns the head freely through 360 deg; on release
    // the view glides back to the default. One pointer owns the look at a time,
    // so steering + pedals + a look drag work together (multi-touch safe).
    this.free = { yaw: 0, pitch: 0, held: false, id: null, x: 0, y: 0, moved: 0 };
    const F = this.free;
    dom.addEventListener('pointerdown', (e) => {
      if (this.mode === 'orbit' || F.id !== null || !this.lookEnabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      F.id = e.pointerId; F.held = true; F.x = e.clientX; F.y = e.clientY; F.moved = 0;
      try { dom.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ }
    });
    dom.addEventListener('pointermove', (e) => {
      if (e.pointerId !== F.id) return;
      const dx = e.clientX - F.x, dy = e.clientY - F.y;
      F.x = e.clientX; F.y = e.clientY; F.moved += Math.abs(dx) + Math.abs(dy);
      const k = 5.2 / Math.max(320, Math.min(innerWidth, 1400)); // a full-width drag ~ 300 deg
      F.yaw = wrapAngle(F.yaw - dx * k);
      F.pitch = clamp(F.pitch + dy * k * 0.7, -0.55, 0.75);
    });
    const end = (e) => { if (e.pointerId !== F.id) return; F.id = null; F.held = false; try { dom.releasePointerCapture(e.pointerId); } catch (er) { /* ignore */ } };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
    dom.addEventListener('lostpointercapture', end);
    this.lookEnabled = true;
    dom.addEventListener('wheel', (e) => { if (this.mode === 'orbit') this.orbit.dist = clamp(this.orbit.dist * (1 + Math.sign(e.deltaY) * 0.08), 3.5, 25); }, { passive: true });
  }

  setMode(m) { this.mode = m; this.init = false; }
  // is the view currently turned away from its default by the free look?
  get looking() { return this.free.held || Math.abs(this.free.yaw) > 0.01 || Math.abs(this.free.pitch) > 0.01; }
  // per-vehicle viewpoints: eye (cockpit), hood camera and the body size for the chase camera
  setVehicle({ eye, hood, size, look = 0 }) {
    this.eye = eye.clone();
    this.lookDown = look; // extra cockpit pitch (tall cabs: the cluster sits low under the eye)
    this.hoodPos = new THREE.Vector3(...(hood || [0, 0.36, 0.95]));
    const k = Math.max(1, size.len / 4.5);
    this.chaseK = { dist: 5.9 * (0.85 + 0.15 * k) + Math.max(0, size.len - 4.5) * 0.8, h: 1.85 + Math.max(0, size.height - 1.15) * 0.85, look: 0.75 + Math.max(0, size.height - 1.15) * 0.5, orbit: Math.max(0, size.height - 1.15) * 0.5 };
    this.init = false;
  }
  next() { const i = CAM_MODES.indexOf(this.mode); this.setMode(CAM_MODES[(i + 1) % CAM_MODES.length]); return this.mode; }

  // carObj: THREE.Object3D (interpolated pose), car: physics vehicle
  update(dt, carObj, car, opts = {}) {
    const cam = this.cam;
    const p = carObj.position;
    const q = carObj.quaternion;
    const T = this._t || (this._t = { fwd: new THREE.Vector3(), up: new THREE.Vector3(), vel: new THREE.Vector3(), acc: new THREE.Vector3(), left: new THREE.Vector3(), shake: new THREE.Vector3(), des: new THREE.Vector3(), q1: new THREE.Quaternion(), q2: new THREE.Quaternion(), lv: new THREE.Quaternion(), e: new THREE.Euler(), Y: new THREE.Vector3(0, 1, 0), X: new THREE.Vector3(1, 0, 0), prev: null });
    const fwd = T.fwd.set(0, 0, 1).applyQuaternion(q);
    const up = T.up.set(0, 1, 0).applyQuaternion(q);
    const v = car.speed;
    const vel = T.vel.set(car.vel[0], car.vel[1], car.vel[2]);
    const lookBack = opts.lookBack;
    let targetFov = 62;
    // g-forces in body frame (for head motion)
    const acc = this.prevVel ? T.acc.copy(vel).sub(this.prevVel).divideScalar(Math.max(dt, 1e-3)) : T.acc.set(0, 0, 0);
    this.prevVel = (this.prevVel || new THREE.Vector3()).copy(vel);
    const left = T.left.set(1, 0, 0).applyQuaternion(q);
    const gx = clamp(acc.dot(left) / 9.81, -2, 2), gz = clamp(acc.dot(fwd) / 9.81, -2, 2);
    const kG = 1 - Math.exp(-dt * 6);
    this.g.x += (gx - this.g.x) * kG; this.g.z += (gz - this.g.z) * kG;
    if (car.impact > 1.5) this.shake = Math.min(1, this.shake + car.impact * 0.08);
    this.shake *= Math.exp(-dt * 6);
    // v6 camera shake: smooth band-limited noise (no per-frame white jitter): an impact
    // kick that decays, plus a fine road rumble growing with speed (rougher off asphalt)
    // paused: the noise clock stops too, so a still scene really is still (and sleeps)
    this.shT = (this.shT || 0) + (opts.still ? 0 : dt);
    const tt = this.shT;
    const nz = (a, b, c) => Math.sin(tt * a + b) * 0.55 + Math.sin(tt * b * 1.7 + c) * 0.3 + Math.sin(tt * c * 2.9 + a) * 0.15;
    const rough = car.wheels.reduce((m, w) => Math.max(m, w.surf > 0 ? 1 : 0), 0);
    const rumble = clamp(v / 45, 0, 1) * (0.0016 + 0.004 * rough) + Math.min(0.004, this.shake * 0.0);
    const kick = this.shake * 0.06;
    const shakeV = T.shake.set(nz(31, 7, 13) * (kick + rumble), nz(37, 3, 19) * (kick + rumble * 1.4), nz(29, 11, 5) * kick * 0.6);

    // free look glides back to the default view once released
    const F = this.free;
    if (!F.held) {
      const kr = 1 - Math.exp(-dt * 3.2);
      F.yaw = wrapAngle(F.yaw); F.yaw -= F.yaw * kr; F.pitch -= F.pitch * kr;
      if (Math.abs(F.yaw) < 1e-4) F.yaw = 0; if (Math.abs(F.pitch) < 1e-4) F.pitch = 0;
    }
    if (this.mode === 'orbit') { F.yaw = 0; F.pitch = 0; }
    if (this.mode === 'chase') {
      const heading = Math.atan2(fwd.x, fwd.z);
      const velH = Math.atan2(vel.x, vel.z);
      const follow = clamp((v - 3) / 8, 0, 1) * (fwd.dot(vel) > 0 ? 1 : 0);
      // look between heading and travel direction during drifts
      let target = heading + wrapAngle(velH - heading) * 0.6 * follow;
      if (lookBack) target += Math.PI;
      if (!this.init) { this.yaw = target; this.yawVel = 0; }
      const e = wrapAngle(target - this.yaw);
      this.yawVel += (e * 40 - this.yawVel * 11) * dt;
      this.yaw += this.yawVel * dt;
      const K = this.chaseK || { dist: 5.9, h: 1.85, look: 0.75 };
      const dist = K.dist + clamp(v / 60, 0, 1) * 1.2;
      const height = K.h + clamp(v / 60, 0, 1) * 0.15;
      // free look orbits the camera around the car (yaw) and up / down (pitch)
      const cyaw = this.yaw + F.yaw, cp = Math.max(-0.12, F.pitch);
      const hd = dist * Math.cos(cp), vh = height + dist * Math.sin(cp) * 0.9;
      const desired = T.des.set(p.x - Math.sin(cyaw) * hd, p.y + vh, p.z - Math.cos(cyaw) * hd);
      if (!this.init) { this.pos.copy(desired); this.init = true; }
      // spring follow (vertical softer)
      const k = 1 - Math.exp(-dt * 9);
      this.pos.x += (desired.x - this.pos.x) * k;
      this.pos.z += (desired.z - this.pos.z) * k;
      this.pos.y += (desired.y - this.pos.y) * (1 - Math.exp(-dt * 5));
      // keep above ground
      const g = this.world.ground(this.pos.x, this.pos.z, car.wheels[0].hint, this._gq);
      this.pos.y = Math.max(this.pos.y, g.h + 0.7);
      cam.position.copy(this.pos).add(shakeV);
      const la = 2.5 * (1 - Math.min(1, Math.abs(F.yaw) / 1.2));
      this.look.set(p.x + Math.sin(cyaw) * la, p.y + K.look, p.z + Math.cos(cyaw) * la);
      cam.up.set(0, 1, 0);
      cam.lookAt(this.look);
      targetFov = 60 + clamp(v / 70, 0, 1) * 16;
    } else if (this.mode === 'cockpit' || this.mode === 'hood') {
      const local = (this._loc || (this._loc = new THREE.Vector3())).copy(this.mode === 'cockpit' ? this.eye : this.hoodPos);
      if (this.mode === 'cockpit') {
        // head pushed by g-forces
        local.x += clamp(-this.g.x * 0.035, -0.06, 0.06);
        local.z += clamp(-this.g.z * 0.03, -0.05, 0.05);
        local.y += clamp(-Math.abs(this.g.z) * 0.006, -0.02, 0);
      }
      cam.position.copy(local).applyQuaternion(q).add(p).add(shakeV.multiplyScalar(0.5));
      // look into the slide / turn
      const beta = car.slipAngle;
      let lookYaw = this.mode === 'cockpit' ? clamp(beta * 0.45 - car.steerAngle * 0.35, -0.7, 0.7) : clamp(beta * 0.3, -0.4, 0.4);
      if (lookBack) lookYaw = Math.PI;
      this.lookYaw = lerp(this.lookYaw || 0, lookYaw, 1 - Math.exp(-dt * (lookBack ? 14 : 4)));
      const tq = T.q1.copy(q).multiply(T.q2.setFromAxisAngle(T.Y, this.lookYaw + F.yaw));
      // stabilise the head a little (humans level their eyes)
      const level = T.lv.setFromEuler(T.e.set(0, Math.atan2(fwd.x, fwd.z) + this.lookYaw + F.yaw, 0, 'YXZ'));
      tq.slerp(level, this.mode === 'cockpit' ? 0.35 : 0.15);
      // camera looks down -Z; our car faces +Z -> rotate by PI
      tq.multiply(T.q2.setFromAxisAngle(T.Y, Math.PI));
      // v6: on wide phone screens look a little further down so the instrument
      // cluster sits above the touch controls instead of under them
      const wideK = clamp(((cam.aspect || 1.78) - 1.78) * 0.18, 0, 0.08);
      tq.multiply(T.q2.setFromAxisAngle(T.X, (this.mode === 'cockpit' ? -0.06 - wideK - (this.lookDown || 0) : -0.03) - F.pitch * 0.8));
      if (!this.init) { this.headQ.copy(tq); this.init = true; }
      this.headQ.slerp(tq, 1 - Math.exp(-dt * (F.held ? 30 : 25)));
      cam.quaternion.copy(this.headQ);
      // v6: from the seat keep a natural ~100 deg horizontal view on any screen shape
      // (a fixed vertical FOV showed half a screen of dashboard on wide phones)
      const asp = cam.aspect || 1.78, hf = this.mode === 'cockpit' ? 100 : 98;
      const vf = 2 * Math.atan(Math.tan(hf * Math.PI / 360) / asp) * 180 / Math.PI;
      targetFov = this.mode === 'cockpit' ? clamp(vf, 54, 72) + clamp(v / 80, 0, 1) * 5 : clamp(vf + 2, 54, 68) + clamp(v / 70, 0, 1) * 10;
    } else {
      // orbit / photo
      const o = this.orbit;
      o.idle += dt;
      if (o.idle > 4 && !o.noAuto) o.auto = true;
      if (o.auto) o.yaw += dt * 0.18;
      const c = new THREE.Vector3(p.x, p.y + 0.5 + (this.chaseK ? this.chaseK.orbit : 0), p.z);
      const target = new THREE.Vector3(
        c.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist,
        c.y + Math.sin(o.pitch) * o.dist,
        c.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
      const g = this.world.ground(target.x, target.z, car.wheels[0].hint, this._gq);
      target.y = Math.max(target.y, g.h + 0.5);
      if (!this.init) { this.pos.copy(target); this.init = true; }
      this.pos.lerp(target, 1 - Math.exp(-dt * 8));
      cam.position.copy(this.pos);
      cam.up.set(0, 1, 0);
      cam.lookAt(c);
      targetFov = 50;
    }
    this.fov = lerp(this.fov, targetFov, 1 - Math.exp(-dt * 3));
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    const near = this.mode === 'cockpit' ? 0.04 : this.mode === 'hood' ? 0.1 : 0.15;
    if (cam.near !== near) { cam.near = near; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }
}
