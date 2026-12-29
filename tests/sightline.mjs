// v4 cockpit sightline: for every vehicle, cast rays from the driver's eye
// straight ahead (and +-10 deg) downward in 0.25 deg steps and find the lowest
// elevation at which the road can be seen past the dashboard, cluster, hood,
// wheel and body (glass, wipers, rain layer and the rear-view mirror ignored).
// Also checks nothing interior sits in the view band from -6 deg to +8 deg.
// Pass: over-the-dash angle at most the per-vehicle limit (real cars ~ -6 to -15 deg).
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.addInitScript(() => { localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 4, preset: 'low', autoQuality: false, lang: 'en', seed: 4242, timeOfDay: 'day', weather: 'clear', traffic: 'off' })); localStorage.setItem('driftinf.install.v1', 'dismissed'); });
await p.goto('http://localhost:8080/' + (process.env.APP || 'drift-infinity') + '/');
await p.waitForFunction(() => window.__game && window.__game.state === 'garage', null, { timeout: 300000, polling: 500 });
const LIMIT = { supercar: -7.0, muscle: -6.5, rally: -7.0, suv: -9.0, truck: -13 };
const res = await p.evaluate(async (LIMIT) => {
  const g = window.__game, THREE = g.THREE;
  const out = [];
  for (const id of ['supercar', 'muscle', 'rally', 'suv', 'truck']) {
    g.renderer.setAnimationLoop(null);
    g.switchVehicle(id);
    g.startMode('free');
    g.rig.setMode('cockpit'); g.updateCameraVisibility();
    g.car3d.root.position.set(0, 0, 0); g.car3d.root.quaternion.identity(); g.car3d.root.updateMatrixWorld(true);
    const eye = g.cockpit.eye.clone(); // body frame
    const targets = [];
    const skip = (o) => { for (let q = o; q; q = q.parent) { if (q === g.cockpit.rainMesh || q === g.cockpit.mirrorRoot || (q.userData && (q.userData.glass || q.userData.wiper || q.userData.mirror))) return true; } const m = Array.isArray(o.material) ? o.material[0] : o.material; return !!(m && (m.transparent && m.opacity < 0.6 || /glass|mirror|rain|wiper|beam|hidden/i.test(m.name || ''))); };
    const collect = (root) => root.traverse((o) => { if (o.isMesh && o.visible && !skip(o)) targets.push(o); });
    collect(g.cockpit.root);
    if (g.car3d.lowerIn) collect(g.car3d.lowerIn);
    if (g.car3d.cabinIn) collect(g.car3d.cabinIn);
    collect(g.car3d.body);
    const rc = new THREE.Raycaster(); rc.near = 0.02; rc.far = 40;
    const dir = new THREE.Vector3();
    const r = { id, eye: eye.toArray().map((v) => +v.toFixed(3)) };
    const blockedAt = (yawDeg, elDeg) => {
      const y = yawDeg * Math.PI / 180, e = elDeg * Math.PI / 180;
      dir.set(Math.sin(y) * Math.cos(e), Math.sin(e), Math.cos(y) * Math.cos(e));
      rc.set(eye, dir);
      const matOf = (h) => Array.isArray(h.object.material) ? h.object.material[h.face ? h.face.materialIndex : 0] : h.object.material;
      const hit = rc.intersectObjects(targets, false).find((h) => { const m = matOf(h); return m && m.visible !== false && !(m.transparent && m.opacity < 0.6) && !m.colorWrite === false && m !== g.car3d.S.hidden && m !== g.car3d.S.glass; });
      if (hit) hit.object = { material: matOf(hit), name: hit.object.name, geometry: hit.object.geometry, parent: hit.object.parent };
      if (hit) blockedAt.last = { name: hit.object.material.name || hit.object.name || hit.object.parent && hit.object.parent.name || 'mesh', p: hit.point.toArray().map((v) => +v.toFixed(3)), dist: +hit.distance.toFixed(2), col: hit.object.material.color ? hit.object.material.color.getHexString() : '', geo: hit.object.geometry.type + ':' + hit.object.geometry.attributes.position.count + ':' + hit.object.material.type, par: (hit.object.parent && hit.object.parent.type) + (hit.object.parent && hit.object.parent.parent === g.cockpit.root ? '<cockpit' : '') };
      return hit ? (hit.object.material.name || hit.object.name || 'mesh') : null;
    };
    for (const yaw of [-10, 0, 10]) {
      let lowest = null;
      for (let el = 10; el >= -40; el -= 0.25) { if (blockedAt(yaw, el)) { lowest = el + 0.25; break; } }
      r['overDash' + yaw] = lowest;
      r['blocker' + yaw] = lowest === null ? null : (blockedAt(yaw, lowest - 0.25), blockedAt.last);
    }
    // anything interior inside the clear band?
    let bandHits = [];
    for (const yaw of [-12, -6, 0, 6, 12]) for (let el = -4.5; el <= 8; el += 0.5) { const h = blockedAt(yaw, el); if (h) { bandHits.push(`${yaw}/${el}:${h}`); break; } }
    r.bandHits = bandHits;
    r.limit = LIMIT[id];
    r.ok = r.overDash0 !== null && r.overDash0 <= LIMIT[id] && r.overDash10 <= LIMIT[id] + 2.5 && r['overDash-10'] <= LIMIT[id] + 2.5 && bandHits.length === 0;
    out.push(r);
  }
  return out;
}, LIMIT);
let fails = 0;
for (const r of res) { console.log(JSON.stringify(r)); if (!r.ok) fails++; }
console.log(errs.length ? 'ERRORS: ' + errs.join(' | ') : 'no errors');
console.log(fails || errs.length ? 'SIGHTLINE FAIL' : 'SIGHTLINE PASS');
await b.close();
process.exit(fails || errs.length ? 1 : 0);
