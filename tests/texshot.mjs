// Renders every procedural texture into a contact sheet PNG (visual check).
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const out = process.argv[2] || '/tmp/shots/textures.png';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text().slice(0, 400)); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await p.goto('http://localhost:8080/drift-infinity/tests/blank.html?s=' + (process.argv[3] || 256));
const t0 = Date.now();
await p.evaluate(async () => {
  const THREE = await import('../vendor/three.module.min.js');
  const { TextureFactory } = await import('../js/render/textures.js');
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64; document.body.appendChild(cv);
  const r = new THREE.WebGLRenderer({ canvas: cv });
  const f = new TextureFactory(r);
  const tex = await f.build(+(new URLSearchParams(location.search).get("s") || 256));
  const names = Object.keys(tex);
  const out = document.createElement('canvas'); out.width = 256 * 6; out.height = 256 * Math.ceil(names.length / 6) + 0; out.id = 'sheet';
  document.body.appendChild(out); const ctx = out.getContext('2d');
  // read back by rendering each texture to a 256 quad
  const rt = new THREE.WebGLRenderTarget(256, 256);
  const sc = new THREE.Scene(); const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { t: { value: null }, mode: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'uniform sampler2D t; uniform float mode; varying vec2 vUv; void main(){ vec4 c = texture2D(t, vUv * 2.0); gl_FragColor = mode > 0.5 ? vec4(c.rgb, 1.0) : vec4(mix(vec3(0.2,0.5,0.9), c.rgb, c.a > 0.0 && c.a < 1.01 ? (mode < -0.5 ? c.a : 1.0) : 1.0), 1.0); }' }));
  sc.add(m);
  names.forEach((n, i) => {
    m.material.uniforms.t.value = tex[n]; m.material.uniforms.mode.value = n.endsWith('N') ? 1 : n === 'leaves' ? -1 : 0;
    r.setRenderTarget(rt); r.render(sc, cam); r.setRenderTarget(null);
    const px = new Uint8Array(256 * 256 * 4); r.readRenderTargetPixels(rt, 0, 0, 256, 256, px);
    const id = ctx.createImageData(256, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const s = ((255 - y) * 256 + x) * 4, d = (y * 256 + x) * 4; for (let c = 0; c < 3; c++) id.data[d + c] = n.endsWith('N') ? px[s + c] : Math.min(255, px[s + c] * px[s + c] / 255 * 1.0); id.data[d + 3] = 255; }
    ctx.putImageData(id, (i % 6) * 256, Math.floor(i / 6) * 256);
    ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif'; ctx.fillText(n, (i % 6) * 256 + 4, Math.floor(i / 6) * 256 + 16);
  });
});
console.log('built in', Date.now() - t0, 'ms');
await p.locator('#sheet').screenshot({ path: out });
console.log(errs.join('\n') || 'no errors');
await b.close();
