// Car model studio render from several angles into one image (visual check)
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const out = process.argv[2] || '/tmp/shots/carview.png';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text().slice(0, 300)); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await p.goto('http://localhost:8080/drift-infinity/tests/blank.html');
await p.evaluate(async (opts) => {
  const THREE = await import('../vendor/three.module.min.js');
  const { CarModel } = await import('../js/render/carModel.js');
  const { Cockpit } = await import('../js/render/cockpit.js');
  const { U } = await import('../js/render/shaders.js');
  const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 800; cv.id = 'c'; document.body.appendChild(cv);
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
  r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true;
  r.setScissorTest(true);
  const sc = new THREE.Scene();
  sc.background = new THREE.Color(0x8fa6c4);
  U.uFogDensity.value = 0.0;
  const env = new THREE.Scene();
  const eg = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}', fragmentShader: 'varying vec3 vD; void main(){ float h = vD.y; vec3 c = mix(vec3(0.25,0.23,0.2), mix(vec3(0.85,0.9,1.0), vec3(0.3,0.5,0.9), clamp(h,0.0,1.0)), smoothstep(-0.05,0.05,h)); c += vec3(6.0) * smoothstep(0.97, 0.99, dot(vD, normalize(vec3(0.5,0.6,0.3)))); gl_FragColor = vec4(c,1.0);}' }));
  env.add(eg);
  const pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(env, 0.02).texture;
  const sun = new THREE.DirectionalLight(0xfff4e8, 3); sun.position.set(5, 8, 4); sun.castShadow = true; sc.add(sun);
  sc.add(new THREE.HemisphereLight(0xbfd8ff, 0x50463c, 0.9));
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.9 })); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.5; ground.receiveShadow = true; sc.add(ground);
  const car = new CarModel(opts.paint || '#1846d6'); sc.add(car.root);
  if (opts.cockpit) { const ck = new Cockpit(r); car.body.add(ck.root); }
  car.update({ pos: [0, 0, 0], quat: [1, 0, 0, 0], wheels: [0, 1, 2, 3].map(() => ({ y: -0.165, steer: 0, angle: 0 })), steer: 0, brake: 1, reverse: false, lights: 1, indL: true, indR: false, night: 0 }, 0.016);
  const cam = new THREE.PerspectiveCamera(32, 1.5, 0.1, 100);
  const views = [[0.8, 0.12, 8], [2.4, 0.1, 8], [-1.57, 0.05, 8.5], [3.14, 0.15, 7.5], [0, 0.15, 7.5], [0.5, 0.9, 7]];
  views.forEach(([yaw, pitch, d], i) => {
    const x = (i % 3) * 400, y = Math.floor(i / 3) * 400;
    r.setViewport(x, 800 - y - 400, 400, 400); r.setScissor(x, 800 - y - 400, 400, 400);
    cam.aspect = 1; cam.updateProjectionMatrix();
    cam.position.set(Math.sin(yaw) * Math.cos(pitch) * d, 0.1 + Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d);
    cam.lookAt(0, 0.05, 0);
    r.render(sc, cam);
  });
}, { cockpit: process.argv[3] === 'cockpit', paint: process.argv[4] });
await p.locator('#c').screenshot({ path: out });
console.log(errs.join('\n') || 'ok');
await b.close();
