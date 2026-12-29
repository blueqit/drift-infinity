// Which objects cost the most: triangles and draw calls per object kind
// (frustum-culled from the game camera). usage: node tests/breakdown.mjs [preset] [cam]
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const preset = process.argv[2] || 'medium', cam = process.argv[3] || 'chase';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage();
await p.addInitScript((preset) => { localStorage.setItem('driftinf.settings.v1', JSON.stringify({ v: 4, preset, autoQuality: false, lang: 'en', seed: 4242, timeOfDay: 'day', weather: 'clear', traffic: 'normal' })); localStorage.setItem('driftinf.install.v1', 'dismissed'); }, preset);
await p.goto('http://localhost:8080/' + (process.env.APP || 'drift-infinity') + '/');
await p.waitForFunction(() => window.__game && window.__game.state === 'garage' && window.__game.frameCount > 2, null, { timeout: 150000, polling: 500 });
const r = await p.evaluate(async (cam) => {
  const g = window.__game;
  g.startMode('free'); g.debugTeleport(0, 300, 0); g.rig.setMode(cam); g.updateCameraVisibility();
  await new Promise((r) => setTimeout(r, 3000));
    for (let k = 0; k < 3; k++) g.frame();
  const THREE = g.THREE;
  g.camera.updateMatrixWorld(); const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(g.camera.projectionMatrix, g.camera.matrixWorldInverse));
  const agg = {};
  g.scene.traverseVisible((o) => {
    if (!o.isMesh && !o.isPoints && !o.isLine) return;
    const bs = o.boundingSphere || o.geometry.boundingSphere; if (o.frustumCulled && bs) { const s = bs.clone().applyMatrix4(o.matrixWorld); if (!fr.intersectsSphere(s)) return; }
    const geo = o.geometry; const n = geo.index ? geo.index.count : geo.attributes.position.count;
    const inst = o.isInstancedMesh ? o.count : (geo.instanceCount ?? 1);
    const m0 = Array.isArray(o.material) ? o.material[0] : o.material; let key = o.name || (m0 && (m0.name || (m0.isShaderMaterial ? 'shader:' + m0.fragmentShader.replace(/\s+/g, ' ').slice(0, 40) : m0.type))) || o.type;
    let p = o.parent, path = ''; for (let k = 0; k < 3 && p; k++) { if (p.name) { path = p.name; break; } p = p.parent; }
    key = (path ? path + '/' : '') + key + (o.isInstancedMesh ? '[inst]' : '');
    const mats = Array.isArray(o.material) ? o.material.length : 1;
    const a = agg[key] || (agg[key] = { calls: 0, tris: 0 });
    a.calls += mats; a.tris += Math.round(n / 3 * inst);
  });
  let ni = 0, nt = 0; g.scene.traverse((o) => { if (o.isInstancedMesh) ni++; }); agg['#cam ' + g.camera.position.toArray().map(Math.round) + ' instancedMeshes ' + ni + ' tiles ' + g.terrain.tiles.size + ' pos ' + g.vehicle.pos.map(Math.round)] = { tris: 0, calls: 0 };
  return Object.entries(agg).sort((a, b) => b[1].tris - a[1].tris).slice(0, 40);
}, cam);
for (const [k, v] of r) console.log(String(v.tris).padStart(9), String(v.calls).padStart(5), k);
await b.close();
