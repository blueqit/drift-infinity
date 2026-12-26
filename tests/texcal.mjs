// Prints the linear (c*c decoded) mean colour + mean/std height of every procedural texture (calibration for shipped photo textures)
import { chromium } from '/tmp/tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 640, height: 480 } })).newPage();
await p.goto('http://localhost:8080/drift-infinity/tests/blank.html');
const res = await p.evaluate(async () => {
  const THREE = await import('../vendor/three.module.min.js');
  const { TextureFactory } = await import('../js/render/textures.js');
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64; document.body.appendChild(cv);
  const r = new THREE.WebGLRenderer({ canvas: cv });
  const f = new TextureFactory(r);
  const tex = await f.build(256, null, { photo: 0 });
  const rt = new THREE.WebGLRenderTarget(128, 128, { type: THREE.FloatType });
  const sc = new THREE.Scene(); const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, vertexShader: 'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ vec4 c = texture2D(t, vUv); gl_FragColor = vec4(c.rgb*c.rgb, c.a); }' }));
  sc.add(m); const out = {};
  for (const n of Object.keys(tex)) { if (n.endsWith('N')) continue;
    m.material.uniforms.t.value = tex[n]; r.setRenderTarget(rt); r.render(sc, cam); r.setRenderTarget(null);
    const px = new Float32Array(128 * 128 * 4); r.readRenderTargetPixels(rt, 0, 0, 128, 128, px);
    const s = [0, 0, 0, 0], s2 = [0,0,0,0]; for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 4; c++) { s[c] += px[i + c]; s2[c] += px[i+c]*px[i+c]; }
    const N = 128 * 128; out[n] = { mean: s.map(v => +(v / N).toFixed(4)), std: s2.map((v, c) => +Math.sqrt(v / N - (s[c] / N) ** 2).toFixed(4)) };
  }
  return out;
});
console.log(JSON.stringify(res));
await b.close();
