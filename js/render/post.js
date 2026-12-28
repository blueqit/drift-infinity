// Lightweight HDR post pipeline: MSAA HDR scene target -> (SSAO) -> bloom mip
// chain -> composite (ACES filmic, exposure, vignette, speed blur, grain).
import * as THREE from '../../vendor/three.module.min.js';

const FS_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function fsMat(frag, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra });
}

const DOWN = `uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold; uniform float uFirst; varying vec2 vUv;
vec3 tap(vec2 o){ return texture2D(tSrc, vUv + o * uTexel).rgb; }
void main(){
  vec3 c = tap(vec2(0.0)) * 0.25;
  c += (tap(vec2(-1.0,-1.0)) + tap(vec2(1.0,-1.0)) + tap(vec2(-1.0,1.0)) + tap(vec2(1.0,1.0))) * 0.125;
  c += (tap(vec2(-2.0,0.0)) + tap(vec2(2.0,0.0)) + tap(vec2(0.0,-2.0)) + tap(vec2(0.0,2.0))) * 0.0625;
  if (uFirst > 0.5) {
    float l = max(max(c.r, c.g), c.b);
    float k = max(l - uThreshold, 0.0) / max(l, 1e-4);
    c *= k;
    c = min(c, vec3(60.0));
  }
  gl_FragColor = vec4(c, 1.0);
}`;
const UP = `uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uRadius; varying vec2 vUv;
void main(){
  vec2 d = uTexel * uRadius;
  vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
  c += (texture2D(tSrc, vUv + vec2(-d.x, 0.0)).rgb + texture2D(tSrc, vUv + vec2(d.x, 0.0)).rgb + texture2D(tSrc, vUv + vec2(0.0, -d.y)).rgb + texture2D(tSrc, vUv + vec2(0.0, d.y)).rgb) * 2.0;
  c += texture2D(tSrc, vUv + vec2(-d.x, -d.y)).rgb + texture2D(tSrc, vUv + vec2(d.x, -d.y)).rgb + texture2D(tSrc, vUv + vec2(-d.x, d.y)).rgb + texture2D(tSrc, vUv + d).rgb;
  gl_FragColor = vec4(c / 16.0, 1.0);
}`;
const SSAO = `uniform sampler2D tDepth; uniform mat4 uProjInv; uniform mat4 uProj; uniform vec2 uTexel; uniform float uNear, uFar; varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 viewPos(vec2 uv){ float d = texture2D(tDepth, uv).r; vec4 c = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); vec4 v = uProjInv * c; return v.xyz / v.w; }
void main(){
  vec3 P = viewPos(vUv);
  if (-P.z > 250.0) { gl_FragColor = vec4(1.0); return; }
  vec3 N = normalize(cross(dFdx(P), dFdy(P)));
  float ao = 0.0; float rad = 0.6;
  float rnd = hash(vUv * 1000.0) * 6.2831;
  for (int i = 0; i < 10; i++) {
    float fi = float(i);
    float a = rnd + fi * 2.399;
    float r = rad * (0.2 + 0.8 * fract(fi * 0.618 + 0.3));
    vec3 dir = normalize(vec3(cos(a), sin(a), 0.6 + 0.4 * fract(fi * 0.37)));
    // orient around normal
    vec3 t = normalize(cross(N, vec3(0.0, 1.0, 0.01)));
    vec3 b = cross(N, t);
    vec3 S = P + (t * dir.x + b * dir.y + N * dir.z) * r;
    vec4 sp = uProj * vec4(S, 1.0); vec2 suv = sp.xy / sp.w * 0.5 + 0.5;
    float sz = viewPos(suv).z;
    float range = smoothstep(0.0, 1.0, rad / abs(P.z - sz));
    ao += (sz >= S.z + 0.03 ? 1.0 : 0.0) * range;
  }
  ao = 1.0 - ao / 10.0;
  gl_FragColor = vec4(vec3(ao), 1.0);
}`;
const BLUR = `uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main(){ float s = 0.0; for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) s += texture2D(tSrc, vUv + vec2(float(x), float(y)) * uTexel).r; gl_FragColor = vec4(vec3(s / 25.0), 1.0); }`;
const COMPOSITE = `uniform sampler2D tScene, tBloom, tAO, tRays; uniform float uBloom, uExposure, uVignette, uSpeed, uTime, uAO, uGrain, uSat, uLines, uRays, uSharp; uniform vec2 uSunUV, uTexel; uniform vec3 uRayCol;
varying vec2 vUv;
vec3 aces(vec3 x){ // fitted ACES (Narkowicz/Hill)
  const mat3 i = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 o = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  vec3 v = i * x; vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return clamp(o * (a / b), 0.0, 1.0);
}
vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
void main(){
  vec2 uv = vUv;
  vec3 c = texture2D(tScene, uv).rgb;
  // v5.1 contrast-adaptive sharpening (CAS-style, 4 taps) when the scene was
  // rendered below the screen resolution: restores edge contrast lost to the
  // upscale without ringing (the negative lobe shrinks where contrast is high)
  if (uSharp > 0.01) {
    vec3 cn = texture2D(tScene, uv + vec2(0.0, uTexel.y)).rgb, cs = texture2D(tScene, uv - vec2(0.0, uTexel.y)).rgb;
    vec3 ce = texture2D(tScene, uv + vec2(uTexel.x, 0.0)).rgb, cw = texture2D(tScene, uv - vec2(uTexel.x, 0.0)).rgb;
    vec3 q = c / (1.0 + c); cn /= 1.0 + cn; cs /= 1.0 + cs; ce /= 1.0 + ce; cw /= 1.0 + cw;
    vec3 mn = min(q, min(min(cn, cs), min(ce, cw))), mx = max(q, max(max(cn, cs), max(ce, cw)));
    vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
    vec3 wt = -amp * mix(0.08, 0.2, uSharp);
    vec3 r = clamp((q + (cn + cs + ce + cw) * wt) / (1.0 + 4.0 * wt), 0.0, 0.995);
    c = r / (1.0 - r);
  }
  // speed blur toward the edges (radial)
  if (uSpeed > 0.01) {
    vec2 d = (uv - 0.5);
    float k = uSpeed * smoothstep(0.15, 0.7, length(d));
    vec3 acc = c; float w = 1.0;
    for (int i = 1; i <= 6; i++) { float t = float(i) / 6.0; acc += texture2D(tScene, uv - d * k * 0.05 * t).rgb; w += 1.0; }
    c = acc / w;
  }
  if (uAO > 0.5) c *= mix(1.0, texture2D(tAO, uv).r, 0.85);
  // speed lines streaming out of the centre (chase camera, high speed)
  if (uLines > 0.01) {
    vec2 dl = uv - 0.5; dl.x *= 1.6;
    float ang = atan(dl.y, dl.x) * 19.0;
    float id = floor(ang);
    float hs = fract(sin(id * 91.7 + 3.1) * 43758.5);
    float r = length(dl);
    float mv = fract(r * 1.6 - uTime * (2.0 + hs * 2.5) * 6.0 + hs);
    float streak = step(0.62, hs) * smoothstep(0.28, 0.6, r) * smoothstep(0.0, 0.15, mv) * smoothstep(0.55, 0.15, mv);
    float thin = 1.0 - smoothstep(0.0, 0.12, abs(fract(ang) - 0.5));
    c += vec3(0.9, 0.95, 1.0) * streak * thin * uLines * 0.35 * dot(c, vec3(0.3)) + streak * thin * uLines * 0.04;
  }
  c += texture2D(tBloom, uv).rgb * uBloom;
  // v5 sun rays (High+): radial march toward the sun over a small blurred bright-pass mip
  if (uRays > 0.01) {
    vec2 dv = (uSunUV - uv) / 12.0; vec2 sp = uv; float dec = 1.0, acc = 0.0;
    float jit = fract(sin(dot(uv * 431.0, vec2(12.9898, 78.233))) * 43758.5453);
    sp += dv * jit;
    for (int i = 0; i < 12; i++) { sp += dv; acc += dot(texture2D(tRays, sp).rgb, vec3(0.33)) * dec; dec *= 0.9; }
    c += uRayCol * acc * uRays * 0.06 * smoothstep(1.3, 0.2, length((uSunUV - uv) * vec2(1.6, 1.0)));
  }
  c *= uExposure;
  c = aces(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  vec2 vd = uv - 0.5;
  c *= 1.0 - uVignette * dot(vd, vd) * 1.6;
  c = toSRGB(c);
  c += (h(uv * 1000.0) - 0.5) * uGrain;
  gl_FragColor = vec4(c, 1.0);
}`;

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = true;
    this.bloom = true;
    this.ssao = false;
    this.samples = 4;
    this.levels = 5;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.fsScene = new THREE.Scene();
    this.fsScene.add(this.quad);
    this.fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.downMat = fsMat(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.2 }, uFirst: { value: 0 } });
    this.upMat = fsMat(UP, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.ssaoMat = fsMat(SSAO, { tDepth: { value: null }, uProjInv: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uTexel: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, uFar: { value: 1000 } });
    this.blurMat = fsMat(BLUR, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.compMat = fsMat(COMPOSITE, {
      tScene: { value: null }, tBloom: { value: null }, tAO: { value: null }, uBloom: { value: 0.08 }, uExposure: { value: 1 },
      uVignette: { value: 0.35 }, uSpeed: { value: 0 }, uTime: { value: 0 }, uAO: { value: 0 }, uGrain: { value: 0.012 }, uSat: { value: 1.06 }, uLines: { value: 0 }, tRays: { value: null }, uRays: { value: 0 }, uSunUV: { value: new THREE.Vector2(0.5, 0.5) }, uRayCol: { value: new THREE.Color(1, 0.8, 0.6) }, uSharp: { value: 0 }, uTexel: { value: new THREE.Vector2() },
    });
    this.w = 0; this.h = 0;
    this.targets = null;
    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); this.black.needsUpdate = true;
    this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); this.white.needsUpdate = true;
  }

  configure({ enabled, bloom, ssao, samples }) {
    const changed = enabled !== this.enabled || ssao !== this.ssao || samples !== this.samples;
    this.enabled = enabled; this.bloom = bloom; this.ssao = ssao; this.samples = samples;
    if (changed) this.disposeTargets();
    this.renderer.toneMapping = enabled ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  }

  disposeTargets() {
    if (!this.targets) return;
    this.targets.scene.dispose();
    if (this.targets.depth) this.targets.depth.dispose();
    for (const t of this.targets.mips) t.dispose();
    if (this.targets.ao) { this.targets.ao.dispose(); this.targets.ao2.dispose(); }
    this.targets = null;
  }

  ensure(w, h) {
    if (this.targets && this.w === w && this.h === h) return;
    this.disposeTargets();
    this.w = w; this.h = h;
    const opts = { type: THREE.HalfFloatType, samples: this.samples, depthBuffer: true };
    const scene = new THREE.WebGLRenderTarget(w, h, opts);
    let depth = null;
    if (this.ssao) {
      depth = new THREE.DepthTexture(w, h);
      depth.type = THREE.UnsignedIntType;
      scene.depthTexture = depth;
    }
    const mips = [];
    let mw = w, mh = h;
    for (let i = 0; i < this.levels; i++) {
      mw = Math.max(1, mw >> 1); mh = Math.max(1, mh >> 1);
      mips.push(new THREE.WebGLRenderTarget(mw, mh, { type: THREE.HalfFloatType, depthBuffer: false }));
    }
    let ao = null, ao2 = null;
    if (this.ssao) {
      ao = new THREE.WebGLRenderTarget(w >> 1, h >> 1, { depthBuffer: false });
      ao2 = new THREE.WebGLRenderTarget(w >> 1, h >> 1, { depthBuffer: false });
    }
    this.targets = { scene, depth, mips, ao, ao2 };
  }

  pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.fsScene, this.fsCam);
  }

  render(scene, camera, p) {
    const r = this.renderer;
    if (!this.enabled) {
      r.toneMappingExposure = p.exposure;
      r.setRenderTarget(null);
      r.render(scene, camera);
      return;
    }
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    this.ensure(size.x, size.y);
    const T = this.targets;
    r.setRenderTarget(T.scene);
    r.render(scene, camera);
    // SSAO
    if (this.ssao && T.depth) {
      const m = this.ssaoMat.uniforms;
      m.tDepth.value = T.depth;
      m.uProj.value.copy(camera.projectionMatrix);
      m.uProjInv.value.copy(camera.projectionMatrixInverse);
      this.pass(this.ssaoMat, T.ao);
      this.blurMat.uniforms.tSrc.value = T.ao.texture;
      this.blurMat.uniforms.uTexel.value.set(1 / T.ao.width, 1 / T.ao.height);
      this.pass(this.blurMat, T.ao2);
    }
    // bloom
    if (this.bloom) {
      let src = T.scene.texture, sw = size.x, sh = size.y;
      for (let i = 0; i < T.mips.length; i++) {
        const d = this.downMat.uniforms;
        d.tSrc.value = src; d.uTexel.value.set(1 / sw, 1 / sh); d.uFirst.value = i === 0 ? 1 : 0;
        this.pass(this.downMat, T.mips[i]);
        src = T.mips[i].texture; sw = T.mips[i].width; sh = T.mips[i].height;
      }
      r.autoClear = false;
      for (let i = T.mips.length - 1; i > 0; i--) {
        const u = this.upMat.uniforms;
        u.tSrc.value = T.mips[i].texture; u.uTexel.value.set(1 / T.mips[i].width, 1 / T.mips[i].height);
        this.pass(this.upMat, T.mips[i - 1]);
      }
      r.autoClear = true;
    }
    const c = this.compMat.uniforms;
    c.tScene.value = T.scene.texture;
    c.tBloom.value = this.bloom ? T.mips[0].texture : this.black;
    c.tAO.value = this.ssao && T.ao2 ? T.ao2.texture : this.white;
    c.uAO.value = this.ssao ? 1 : 0;
    c.uBloom.value = this.bloom ? p.bloom : 0;
    c.uExposure.value = p.exposure;
    c.uSpeed.value = p.speedBlur || 0;
    c.uLines.value = p.speedLines || 0;
    c.uRays.value = this.bloom && p.rays ? p.rays : 0;
    c.tRays.value = this.bloom ? T.mips[Math.min(2, T.mips.length - 1)].texture : this.black;
    if (p.sunUV) c.uSunUV.value.copy(p.sunUV);
    if (p.rayCol) c.uRayCol.value.copy(p.rayCol);
    c.uVignette.value = p.vignette ?? 0.35;
    c.uSharp.value = p.sharpen || 0; c.uTexel.value.set(1 / size.x, 1 / size.y);
    c.uGrain.value = 0.006; // v5.1: lighter film grain (read as noise / softness at high res)
    c.uTime.value = (c.uTime.value + 0.017) % 100;
    this.pass(this.compMat, null);
  }
}
