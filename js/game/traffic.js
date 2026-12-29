// Light ambient traffic: a handful of AI vehicles (the same five models, in a
// cheap level of detail) driving along the road in both directions. They
// follow the road centreline in their lane, slow for bends and for the player,
// spawn out of sight ahead and despawn far behind. A collision pushes the
// player with a plain impulse (no crash damage) and stops the AI car briefly.
import * as THREE from '../../vendor/three.module.min.js';
import { VehicleModel } from '../render/vehicles.js';
import { Road, DS, HALF_W } from '../world/road.js';
import { clamp, lerp } from '../util.js';

const IDS = ['supercar', 'truck', 'rally', 'muscle', 'suv'];
const PAINTS = ['#c8d2e0', '#1d2733', '#8a1c1c', '#e8e8e2', '#2f4a3a', '#3a5f9e', '#bfa66a', '#5a5f66', '#f2f4f7', '#1846d6'];
const LANE = HALF_W * 0.5;
export const TRAFFIC_LEVELS = { off: 0, low: 3, normal: 8 };

let seed = 1234567;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

export class Traffic {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.cars = [];
    this.pool = [];
    this.max = 0;
    this.fr = {};
    this.e = new THREE.Euler(0, 0, 0, 'YXZ');
    this.spawnT = 0;
    this.hits = 0;
  }

  setLevel(level) {
    this.max = TRAFFIC_LEVELS[level] ?? 0;
    while (this.cars.filter((c) => c.active).length > this.max) { const c = this.cars.find((x) => x.active); this.release(c); }
  }

  model(id) {
    let m = this.pool.find((p) => !p.used && p.id === id);
    if (!m) {
      if (this.pool.length >= 10) m = this.pool.find((p) => !p.used);
      if (!m || m.id !== id) {
        if (m) { this.scene.remove(m.model.root); m.model.dispose(); this.pool.splice(this.pool.indexOf(m), 1); }
        m = { id, model: new VehicleModel(id, PAINTS[0], { lod: 1 }), used: false };
        m.model.root.visible = false;
        this.scene.add(m.model.root);
        this.pool.push(m);
      }
    }
    m.used = true;
    return m;
  }
  clearAll() { for (const c of this.cars) if (c.active) this.release(c); this.spawnT = 0; }
  release(c) {
    c.active = false;
    if (c.slot) { c.slot.used = false; c.slot.model.root.visible = false; c.slot = null; }
  }

  spawn(playerF, ahead) {
    const road = this.world.road;
    if (this.cars.filter((c) => c.active).length >= this.max) return;
    const dir = this.oneWay ? 1 : rnd() < 0.5 ? 1 : -1;
    const laneSide = this.oneWay ? (rnd() < 0.5 ? 1 : -1) : dir;
    const f = playerF + (ahead ? (dir > 0 ? 180 + rnd() * 220 : 260 + rnd() * 200) : -(80 + rnd() * 40)) ; // samples (2 m)
    if (f < road.b + 5 || f > road.nReady - 20) return;
    // keep a gap to cars in the same lane
    for (const c of this.cars) if (c.active && c.dir === dir && Math.sign(c.lane) === laneSide && Math.abs(c.f - f) < 30) return;
    const id = rnd() < 0.18 ? 'truck' : IDS[Math.floor(rnd() * IDS.length)];
    const slot = this.model(id);
    slot.model.setPaint(id === 'rally' ? '#f2f4f7' : PAINTS[Math.floor(rnd() * PAINTS.length)]);
    let c = this.cars.find((x) => !x.active);
    if (!c) { c = {}; this.cars.push(c); }
    Object.assign(c, {
      active: true, slot, id, dir, f, lane: laneSide > 0 ? LANE : -LANE,
      vmax: id === 'truck' ? 17 + rnd() * 4 : 18 + rnd() * 9, v: 0, stopT: 0, angle: 0,
      halfL: slot.model.p.size.len / 2, halfW: slot.model.p.size.width / 2, ground: slot.model.p.size.ground,
    });
    c.v = c.vmax * 0.8;
    slot.model.root.visible = true;
  }

  showAll(v) { for (const p of this.pool) p.model.root.visible = v || (p.used); }

  update(dt, player, camera, night, live, lightsMode) {
    if (!this.max && !this.cars.some((c) => c.active)) return;
    const road = this.world.road;
    const pf = player.wheels[0].hint;
    if (live) {
      this.spawnT -= dt;
      const n = this.cars.filter((c) => c.active).length;
      if (n < this.max && this.spawnT <= 0) { this.spawn(pf, true); this.spawnT = 1.5 + rnd() * 2; }
    }
    const fr = this.fr;
    const pp = player.pos;
    const pFwd = player.forwardSpeed;
    for (const c of this.cars) {
      if (!c.active) continue;
      // despawn: far behind or far ahead, or the road under it was trimmed
      const rel = (c.f - pf) * DS;
      if (rel < -320 || rel > 1300 || c.f < road.b + 2 || c.f > road.nReady - 3) { this.release(c); continue; }
      if (live) {
        // target speed: bends, then the player in its lane ahead
        road.frameAt(c.f + c.dir * 12, fr);
        let vt = Math.min(c.vmax, Math.sqrt(3.2 / Math.max(Math.abs(fr.k), 1e-4)));
        const lat = player.wheels[0].lateral;
        const sameLane = Math.abs(lat - c.lane) < 2.6;
        const gap = c.dir > 0 ? rel : -rel; // + = player ahead of this car
        if (sameLane && gap > 0 && gap < 45) vt = Math.min(vt, Math.max(0, (c.dir > 0 ? pFwd : -pFwd)) * 0.9 + Math.max(0, gap - 12) * 0.4);
        if (c.stopT > 0) { c.stopT -= dt; vt = 0; }
        c.v += clamp(vt - c.v, -7 * dt, 2.5 * dt);
        c.v = Math.max(0, c.v);
        c.f += c.dir * c.v * dt / DS;
        c.angle += c.v * dt / c.slot.model.p.wheelRadius;
      }
      // pose on the road surface
      road.frameAt(c.f, fr);
      const m = c.slot.model;
      const y = fr.y + Road.profile(c.lane, fr.bank) - c.ground - 0.02;
      const x = fr.x + fr.rx * c.lane, z = fr.z + fr.rz * c.lane;
      m.root.position.set(x, y, z);
      const yaw = Math.atan2(fr.fx, fr.fz) + (c.dir < 0 ? Math.PI : 0);
      this.e.set(-Math.atan(fr.grade || 0) * c.dir, yaw, (c.dir > 0 ? 1 : -1) * (fr.bank || 0) * 0.5, 'YXZ');
      m.root.quaternion.setFromEuler(this.e);
      const far = Math.abs(rel) > 450;
      m.root.visible = !far;
      if (far) continue;
      for (let i = 0; i < 4; i++) m.wheels[i].userData.spin.rotation.x = i % 2 === 0 ? c.angle : -c.angle;
      m.syncWheels();
      const lit = night > 0.3 || lightsMode > 0 && night > 0.15;
      const M = m.mats;
      M.tail.emissiveIntensity = c.v < c.lastV - 0.02 || c.stopT > 0 ? 8 : lit ? 2.2 : 0.6;
      M.head.emissiveIntensity = lit ? 9 : 0.8;
      M.marker.emissiveIntensity = lit ? 2.5 : 0.3;
      c.lastV = c.v;
      // collision with the player: box (traffic car) vs the player's footprint
      if (live) this.collide(c, player, x, z, yaw);
    }
  }

  collide(c, player, x, z, yaw) {
    const pp = player.pos;
    const dx = pp[0] - x, dz = pp[2] - z;
    if (dx * dx + dz * dz > 100) return;
    const s = Math.sin(yaw), co = Math.cos(yaw);
    // into the traffic car frame (+z forward, +x left)
    const lz = dx * s + dz * co, lx = dx * co - dz * s;
    const ps = player.p.size;
    const ex = c.halfW + ps.width * 0.45, ez = c.halfL + ps.len * 0.45;
    const ox = ex - Math.abs(lx), oz = ez - Math.abs(lz);
    if (ox <= 0 || oz <= 0) return;
    // separating normal along the smaller overlap (world space, pointing to the player)
    let nx, nz, pen;
    if (ox < oz) { const sg = Math.sign(lx) || 1; nx = co * sg; nz = -s * sg; pen = ox; } else { const sg = Math.sign(lz) || 1; nx = s * sg; nz = co * sg; pen = oz; }
    const n = [nx, 0, nz];
    const r = [-nx * ps.width * 0.4, 0, -nz * ps.width * 0.4];
    // the traffic car is heavy compared to the player and moves at c.v: relative velocity
    const vrel = (player.vel[0] - Math.sin(yaw) * c.v * c.dir) * nx + (player.vel[2] - Math.cos(yaw) * c.v * c.dir) * nz;
    if (vrel < 0) {
      const imp = player.applyImpulse(r, n, 0.25, 0.3);
      player.impact = Math.max(player.impact || 0, imp, -vrel * 0.6);
      c.stopT = 2.5; c.v *= 0.3;
      this.hits++;
    }
    const k = Math.min(pen, 0.5);
    player.pos[0] += nx * k; player.pos[2] += nz * k;
  }

  dispose() {
    for (const p of this.pool) { this.scene.remove(p.model.root); p.model.dispose(); }
    this.pool.length = 0; this.cars.length = 0;
  }
}
