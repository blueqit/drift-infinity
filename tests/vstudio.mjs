// Vehicle studio: renders one vehicle from six angles into one image.
// usage: node tests/vstudio.mjs <id> <out.png> [lod]
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const id = process.argv[2] || 'supercar', out = process.argv[3] || `/workspace/work/shots_v3/dev/studio_${id}.png`, lod = +(process.argv[4] || 0), cockpit = process.argv[5] === 'cockpit';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text().slice(0, 300)); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await p.goto('http://localhost:8080/drift-infinity/tests/blank.html');
const info = await p.evaluate(async ({ id, lod, cockpit }) => {
  const THREE = await import('../vendor/three.module.min.js');
  const { VehicleModel } = await import('../js/render/vehicles.js');
  const { U } = await import('../js/render/shaders.js');
  const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 800; cv.id = 'c'; document.body.appendChild(cv);
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
  r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true;
  r.setScissorTest(true);
  const sc = new THREE.Scene();
  sc.background = new THREE.Color(0x8fa6c4);
  U.uFogDensity.value = 0.0;
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}', fragmentShader: 'varying vec3 vD; void main(){ float h = vD.y; vec3 c = mix(vec3(0.25,0.23,0.2), mix(vec3(0.85,0.9,1.0), vec3(0.3,0.5,0.9), clamp(h,0.0,1.0)), smoothstep(-0.05,0.05,h)); c += vec3(6.0) * smoothstep(0.97, 0.99, dot(vD, normalize(vec3(0.5,0.6,0.3)))); gl_FragColor = vec4(c,1.0);}' })));
  const pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(env, 0.02).texture;
  const sun = new THREE.DirectionalLight(0xfff4e8, 3); sun.position.set(5, 8, 4); sun.castShadow = true; sun.shadow.camera.left = -5; sun.shadow.camera.right = 5; sun.shadow.camera.top = 5; sun.shadow.camera.bottom = -5; sc.add(sun);
  sc.add(new THREE.HemisphereLight(0xbfd8ff, 0x50463c, 0.9));
  const car = new VehicleModel(id, undefined, { lod });
  const G = car.groundY;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.9 })); ground.rotation.x = -Math.PI / 2; ground.position.y = G; ground.receiveShadow = true; sc.add(ground);
  sc.add(car.root);
  const L = car.layout;
  car.update({ pos: [0, 0, 0], quat: [1, 0, 0, 0], wheels: [L.yF, L.yF, L.yR, L.yR].map((y) => ({ y, steer: 0.2, angle: 0 })), steer: 0, brake: 1, reverse: false, lights: 1, indL: true, indR: false, night: 0 }, 0.016);
  if (cockpit) {
    const { Cockpit } = await import('../js/render/cockpit.js');
    const ck = new Cockpit(r, car); car.body.add(ck.root); ck.root.visible = true; car.setInteriorMode(true);
    ck.redraw('en', 'kmh');
    ck.update({ dt: 0.5, speed: 20, rpm: car.p.redline * 0.6, gear: 3, steer: 0.1, fuel: 0.7, temp: 0.5, odo: 48200, trip: 1200, lights: 1, wiperMode: 'off', clock: '12:00', outT: 18, heading: 'N', area: 'Forest', weather: 'Clear' }, 0);
    ck.updateWipers(0.016, 'slow', 0.5, 1);
    ck.drawDisplay({ speed: 20, rpm: 3000, gear: 3, fuel: 0.7, odo: 48200, trip: 1200, clock: '12:00', outT: 18, heading: 'N' }, 72);
    for (let k = 0; k < 40; k++) ck.update({ dt: 0.05, speed: 20, rpm: car.p.redline * 0.6, gear: 3, steer: 0.1 }, 0);
    for (let x = -6; x <= 6; x++) { const pole = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3, 0.3), new THREE.MeshStandardMaterial({ color: 0xcc4444 })); pole.position.set(x * 3, G + 1.5, 25); sc.add(pole); }
    const cam = new THREE.PerspectiveCamera(70, 1.5, 0.04, 200);
    r.setViewport(0, 0, 1200, 800); r.setScissor(0, 0, 1200, 800);
    const e = ck.eye.clone(); cam.position.copy(e); cam.lookAt(e.x, e.y - 0.08, e.z + 2); r.render(sc, cam);
    r.setViewport(800, 0, 400, 300); r.setScissor(800, 0, 400, 300);
    const cam2 = new THREE.PerspectiveCamera(60, 400 / 300, 0.04, 200); cam2.position.set(-e.x * 0.9, e.y + 0.05, e.z - 0.1); cam2.lookAt(e.x * 0.6, e.y - 0.25, e.z + 0.7); r.render(sc, cam2);
    return { calls: r.info.render.calls };
  }
  const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  const sz = car.p.size; const d = Math.max(sz.len, 3) * 1.75; const cy = G + sz.height * 0.45;
  const views = [[0.8, 0.12, d], [2.4, 0.1, d], [-1.57, 0.03, d * 1.05], [3.14, 0.12, d * 0.85], [0, 0.12, d * 0.85], [0.5, 0.9, d * 0.95]];
  views.forEach(([yaw, pitch, dd], i) => {
    const x = (i % 3) * 400, y = Math.floor(i / 3) * 400;
    r.setViewport(x, 800 - y - 400, 400, 400); r.setScissor(x, 800 - y - 400, 400, 400);
    cam.position.set(Math.sin(yaw) * Math.cos(pitch) * dd, cy + Math.sin(pitch) * dd, Math.cos(yaw) * Math.cos(pitch) * dd);
    cam.lookAt(0, cy, 0);
    r.info.reset(); r.info.autoReset = false;
    r.render(sc, cam);
  });
  let meshes = 0; car.root.traverse((o) => { if (o.isMesh) meshes++; });
  return { calls: r.info.render.calls / 6, tris: r.info.render.triangles / 6, meshes, programs: r.info.programs.length };
}, { id, lod, cockpit });
await p.locator('#c').screenshot({ path: out });
console.log(JSON.stringify(info));
console.log(errs.join('\n') || 'ok');
await b.close();
