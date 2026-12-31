// Procedural texture factory. Every material texture of the game (asphalt,
// dirt, gravel, grass, forest floor, rock, sand, snow, bark, leaf atlas) is
// generated on the GPU at load time into seamless, mip-mapped, anisotropic
// render targets. Nothing is downloaded. Albedo is stored gamma-2 encoded
// (decode with c*c) and a height map lives in the alpha channel; selected
// textures also get a tangent-space normal map derived from the height.
import * as THREE from '../../vendor/three.module.min.js';

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// periodic (tileable) noise helpers: every lattice is wrapped by period P
const LIB = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uSeed; uniform float uBirch;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21) + uSeed * 0.013); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h22(vec2 p){ float a = h21(p); return vec2(a, h21(p + a * 17.0)); }
float pnoise(vec2 p, float P){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  float a = h21(mod(i, P)), b = h21(mod(i + vec2(1, 0), P)), c = h21(mod(i + vec2(0, 1), P)), d = h21(mod(i + vec2(1, 1), P));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float pnoise(vec2 p, vec2 P){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  float a = h21(mod(i, P)), b = h21(mod(i + vec2(1, 0), P)), c = h21(mod(i + vec2(0, 1), P)), d = h21(mod(i + vec2(1, 1), P));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float pfbm(vec2 uv, float P, int oct){ float s = 0.0, a = 0.5, n = 0.0; for (int i = 0; i < 8; i++) { if (i >= oct) break; s += a * pnoise(uv * P, P); n += a; P *= 2.0; uv = uv; a *= 0.5; } return s / n; }
// worley: x = F1, y = F2, z = cell id hash
vec3 pworley(vec2 uv, float P){
  vec2 p = uv * P; vec2 i = floor(p), f = fract(p);
  float f1 = 9.0, f2 = 9.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 c = mod(i + g, P);
    vec2 o = h22(c);
    float d = length(g + o - f);
    if (d < f1) { f2 = f1; f1 = d; id = h21(c + 7.7); } else if (d < f2) f2 = d;
  }
  return vec3(f1, f2, id);
}
vec4 enc(vec3 albedo, float h){ return vec4(sqrt(clamp(albedo, 0.0, 1.0)), clamp(h, 0.0, 1.0)); }
`;

const GEN = {
  asphalt: /* glsl */ `void main(){
    vec2 uv = vUv;
    // weathered asphalt: dark binder with fine, low-contrast aggregate (reads
    // as a smooth road surface at driving distance, not as loose gravel)
    float big = pfbm(uv, 4.0, 4);
    vec3 st = pworley(uv, 72.0);
    float stone = smoothstep(0.36, 0.24, st.x);
    vec3 st2 = pworley(uv + 0.37, 140.0);
    float stone2 = smoothstep(0.32, 0.2, st2.x);
    float grain = pnoise(uv * 512.0, 512.0);
    vec3 binder = vec3(0.085, 0.086, 0.09) * (0.88 + 0.24 * big);
    vec3 sc = mix(vec3(0.115, 0.115, 0.118), vec3(0.15, 0.14, 0.13), st.z) * (0.88 + 0.24 * h21(vec2(st.z * 91.0, 3.0)));
    vec3 sc2 = mix(vec3(0.1), vec3(0.13, 0.125, 0.12), st2.z);
    vec3 col = binder * (0.92 + 0.16 * grain);
    col = mix(col, sc2, stone2 * 0.6);
    col = mix(col, sc, stone * 0.7);
    // rare bright quartz specks
    col += step(0.992, h21(floor(uv * 300.0))) * 0.06;
    float h = 0.35 + 0.35 * stone * (1.0 - st.x) + 0.2 * stone2 + 0.1 * grain;
    gl_FragColor = enc(col, h);
  }`,
  dirt: /* glsl */ `void main(){
    vec2 uv = vUv;
    float n = pfbm(uv, 6.0, 5);
    float n2 = pfbm(uv + 0.3, 24.0, 4);
    vec3 cr = pworley(uv, 7.0);
    float crack = smoothstep(0.05, 0.0, cr.y - cr.x) * smoothstep(0.35, 0.65, pfbm(uv + 0.6, 3.0, 3));
    vec3 pb = pworley(uv, 34.0);
    float peb = smoothstep(0.28, 0.16, pb.x) * step(0.55, pb.z);
    vec3 col = mix(vec3(0.42, 0.3, 0.2), vec3(0.58, 0.45, 0.31), n) * (0.85 + 0.3 * n2);
    col = mix(col, vec3(0.5, 0.46, 0.4) * (0.7 + 0.6 * pb.z), peb);
    col *= 1.0 - 0.45 * crack;
    float h = 0.45 + 0.25 * n2 + 0.3 * peb * (1.0 - pb.x * 3.0) - 0.3 * crack;
    gl_FragColor = enc(col, h);
  }`,
  gravel: /* glsl */ `void main(){
    vec2 uv = vUv;
    vec3 a = pworley(uv, 40.0);
    vec3 b = pworley(uv + 0.5, 72.0);
    float s1 = smoothstep(0.5, 0.2, a.x), s2 = smoothstep(0.45, 0.2, b.x);
    vec3 c1 = mix(vec3(0.36, 0.34, 0.31), vec3(0.6, 0.56, 0.5), a.z) * (0.8 + 0.3 * h21(vec2(a.z, 1.0)));
    vec3 c2 = mix(vec3(0.3, 0.28, 0.26), vec3(0.52, 0.5, 0.46), b.z);
    vec3 col = vec3(0.18, 0.16, 0.14) * (0.8 + 0.4 * pnoise(uv * 256.0, 256.0));
    col = mix(col, c2, s2);
    col = mix(col, c1, s1);
    float h = 0.2 + 0.45 * s1 * (1.0 - a.x) + 0.3 * s2 * (1.0 - b.x);
    gl_FragColor = enc(col, h);
  }`,
  grass: /* glsl */ `void main(){
    vec2 uv = vUv;
    float n = pfbm(uv, 4.0, 4);
    vec3 col = vec3(0.0); float h = 0.0;
    // layered blade strokes in random directions (per worley cell)
    for (int l = 0; l < 3; l++) {
      float P = 22.0 + float(l) * 17.0;
      vec3 w = pworley(uv + float(l) * 0.21, P);
      float ang = w.z * 6.283;
      vec2 d = vec2(cos(ang), sin(ang));
      vec2 q = uv * P * 9.0;
      float stroke = pnoise(vec2(dot(q, d) * 0.12, dot(q, vec2(-d.y, d.x)) * 2.2), 1e4);
      float blade = smoothstep(0.55, 0.85, stroke);
      vec3 bc = mix(vec3(0.16, 0.3, 0.06), vec3(0.36, 0.46, 0.12), h21(vec2(w.z, float(l))));
      col = mix(col, bc, blade * 0.8);
      h = max(h, blade * (0.5 + 0.5 * float(l) / 2.0));
    }
    vec3 base = mix(vec3(0.14, 0.24, 0.06), vec3(0.24, 0.32, 0.09), n);
    col = mix(base, col, smoothstep(0.0, 0.3, length(col)));
    float soil = smoothstep(0.62, 0.72, pfbm(uv + 0.7, 6.0, 4));
    col = mix(col, vec3(0.26, 0.2, 0.13), soil * 0.7);
    gl_FragColor = enc(col, h * (1.0 - soil * 0.6));
  }`,
  forest: /* glsl */ `void main(){
    vec2 uv = vUv;
    float n = pfbm(uv, 5.0, 5);
    vec3 col = mix(vec3(0.16, 0.11, 0.07), vec3(0.24, 0.17, 0.1), n);
    float h = 0.3 * n;
    // needles
    for (int k = 0; k < 2; k++) {
      vec3 w = pworley(uv + float(k) * 0.4, 48.0);
      float a = w.z * 6.283; vec2 d = vec2(cos(a), sin(a));
      vec2 q = (uv * 48.0 - floor(uv * 48.0) - 0.5);
      float line = smoothstep(0.05, 0.0, abs(dot(q, vec2(-d.y, d.x)))) * step(abs(dot(q, d)), 0.4) * step(0.5, w.z);
      col = mix(col, vec3(0.42, 0.28, 0.14), line * 0.8); h = max(h, line * 0.5);
    }
    // fallen leaves: pointed ellipses with a midrib, autumn colours
    for (int k = 0; k < 3; k++) {
      float P = 14.0 + float(k) * 6.0;
      vec2 p = (uv + vec2(float(k) * 0.31, float(k) * 0.17)) * P;
      vec2 i = floor(p), f = fract(p) - 0.5;
      float id = h21(mod(i, P) + float(k) * 3.1);
      if (id > 0.25) {
        float a = id * 31.4; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
        vec2 q = R * (f - (h22(mod(i, P)) - 0.5) * 0.3);
        float len = 0.3 + 0.12 * id;
        float wdt = len * 0.45 * (1.0 - pow(abs(q.x) / len, 2.0));
        float leaf = step(abs(q.y), wdt) * step(abs(q.x), len);
        float rib = smoothstep(0.012, 0.0, abs(q.y)) * leaf;
        vec3 lc = id < 0.45 ? vec3(0.62, 0.25, 0.06) : id < 0.65 ? vec3(0.7, 0.48, 0.1) : id < 0.85 ? vec3(0.42, 0.2, 0.08) : vec3(0.5, 0.12, 0.05);
        lc *= 0.8 + 0.3 * pnoise(q * 40.0 + id * 9.0, 1e4);
        col = mix(col, lc * (1.0 - rib * 0.35), leaf);
        h = mix(h, 0.6 + 0.2 * float(k), leaf);
      }
    }
    float moss = smoothstep(0.6, 0.7, pfbm(uv + 0.9, 5.0, 4));
    col = mix(col, vec3(0.16, 0.24, 0.07), moss * 0.6);
    gl_FragColor = enc(col, h);
  }`,
  rock: /* glsl */ `void main(){
    vec2 uv = vUv;
    float warp = pfbm(uv, 3.0, 4);
    float strata = sin((uv.y + warp * 0.35) * 6.283 * 9.0) * 0.5 + 0.5;
    float n = pfbm(uv, 8.0, 6);
    vec3 cr = pworley(uv + vec2(warp * 0.08), 5.0);
    float crack = smoothstep(0.03, 0.0, cr.y - cr.x) * smoothstep(0.4, 0.6, pfbm(uv + 0.2, 4.0, 3));
    float n2 = pfbm(uv + 0.4, 32.0, 3);
    vec3 col = mix(vec3(0.3, 0.29, 0.28), vec3(0.56, 0.54, 0.5), n) * (0.82 + 0.25 * strata) * (0.85 + 0.3 * n2);
    col *= 1.0 - 0.5 * crack;
    float lich = smoothstep(0.66, 0.74, pfbm(uv + 0.5, 12.0, 4));
    col = mix(col, vec3(0.52, 0.55, 0.32), lich * 0.5);
    float h = 0.25 + 0.5 * n + 0.15 * strata - 0.35 * crack;
    gl_FragColor = enc(col, h);
  }`,
  sand: /* glsl */ `void main(){
    vec2 uv = vUv;
    float w = pfbm(uv, 4.0, 4);
    float rip = sin((uv.x * 26.0 + uv.y * 7.0 + w * 3.0) * 6.283) * 0.5 + 0.5;
    float grain = pnoise(uv * 600.0, 600.0);
    vec3 col = mix(vec3(0.66, 0.53, 0.37), vec3(0.8, 0.68, 0.5), w) * (0.9 + 0.12 * rip) * (0.9 + 0.2 * grain);
    gl_FragColor = enc(col, 0.35 + 0.35 * rip + 0.15 * grain);
  }`,
  snow: /* glsl */ `void main(){
    vec2 uv = vUv;
    float n = pfbm(uv, 5.0, 5);
    float g = pnoise(uv * 400.0, 400.0);
    vec3 col = mix(vec3(0.78, 0.82, 0.9), vec3(0.95, 0.96, 0.99), n) * (0.97 + 0.05 * g);
    gl_FragColor = enc(col, 0.4 + 0.5 * n + 0.1 * g);
  }`,
  bark: /* glsl */ `void main(){
    vec2 uv = vUv;
    float w = pfbm(uv, 4.0, 4);
    float fib = pnoise(vec2(uv.x * 40.0 + w * 4.0, uv.y * 4.0), vec2(40.0, 4.0));
    float fur = smoothstep(0.35, 0.6, pnoise(vec2(uv.x * 14.0 + w * 2.0, uv.y * 2.0), vec2(14.0, 2.0)));
    vec3 col = mix(vec3(0.12, 0.08, 0.05), vec3(0.32, 0.24, 0.17), fur) * (0.8 + 0.4 * fib);
    if (uBirch > 0.5) {
      float lent = step(0.8, pnoise(vec2(uv.x * 14.0, uv.y * 80.0), vec2(14.0, 80.0)));
      float scar = smoothstep(0.8, 0.88, pnoise(vec2(uv.x * 6.0, uv.y * 9.0), vec2(6.0, 9.0)));
      col = vec3(0.86, 0.84, 0.8) * (0.85 + 0.2 * w);
      col = mix(col, vec3(0.08), max(lent * 0.85, scar * 0.9));
      fur = 1.0 - max(lent, scar) * 0.8;
    }
    gl_FragColor = enc(col, 0.3 + 0.6 * fur * (0.7 + 0.3 * fib));
  }`,
  // RGBA with real alpha: 4 quadrants (broadleaf cluster, conifer sprig, fern, bush/birch leaves)
  leaves: /* glsl */ `
  float leafShape(vec2 q, float len, float wid){ float t = clamp(q.x / len, 0.0, 1.0); float w = wid * sin(t * 3.14159) * (1.0 - 0.25 * t); return step(abs(q.y), w) * step(0.0, q.x) * step(q.x, len); }
  void main(){
    vec2 Q = floor(vUv * 2.0); vec2 uv = fract(vUv * 2.0);
    float quad = Q.x + Q.y * 2.0;
    vec3 col = vec3(0.0); float a = 0.0; float shade = 0.0;
    vec2 p = uv - vec2(0.5, 0.0);
    if (quad < 0.5 || quad > 2.5) {
      // broadleaf clump: overlapping leaves filling a soft round cluster
      bool small = quad > 2.5;
      vec2 c0 = uv - vec2(0.5, 0.5);
      float twig = smoothstep(0.012, 0.004, abs(c0.x + 0.05 * sin(c0.y * 9.0))) * step(uv.y, 0.55);
      if (twig > 0.0) { col = vec3(0.22, 0.15, 0.08); a = twig; }
      for (int k = 0; k < 56; k++) {
        float fk = float(k);
        float r1 = h21(vec2(fk, 1.0 + quad)), r2 = h21(vec2(fk, 2.0 + quad)), r3 = h21(vec2(fk, 3.0 + quad));
        // base points inside a disc, leaves point outward
        float ang0 = r1 * 6.2832, rad0 = sqrt(r2) * 0.32;
        vec2 base = vec2(0.5, 0.5) + vec2(cos(ang0), sin(ang0)) * rad0;
        float ang = ang0 + (r3 - 0.5) * 1.6;
        vec2 d = vec2(cos(ang), sin(ang));
        vec2 q = uv - base; q = vec2(dot(q, d), dot(q, vec2(-d.y, d.x)));
        float len = (small ? 0.12 : 0.17) * (0.75 + 0.5 * h21(vec2(fk, 7.0 + quad)));
        float L = leafShape(q, len, len * (small ? 0.42 : 0.36));
        if (L > 0.5) {
          float vein = smoothstep(0.006, 0.0, abs(q.y));
          vec3 c = mix(vec3(0.08, 0.19, 0.04), vec3(0.26, 0.4, 0.09), h21(vec2(fk, 9.0 + quad)));
          float depth = fk / 56.0; // later leaves are on top and lighter
          c *= (0.62 + 0.5 * depth) * (0.85 + 0.3 * (1.0 - abs(q.y) / (len * 0.4)));
          col = c * (1.0 - vein * 0.22); a = 1.0; shade = depth;
        }
      }
    } else if (quad < 1.5) {
      // conifer sprig: twig with needles along it and side shoots
      for (int s = 0; s < 5; s++) {
        float fs = float(s);
        vec2 o = s == 0 ? vec2(0.5, 0.0) : vec2(0.5, 0.15 + 0.17 * fs);
        float ang = s == 0 ? 1.5708 : 1.5708 + (mod(fs, 2.0) < 0.5 ? 0.9 : -0.9);
        float len = s == 0 ? 0.98 : 0.42 - 0.05 * fs;
        vec2 d = vec2(cos(ang), sin(ang));
        vec2 q = uv - o; float t = dot(q, d); float n = dot(q, vec2(-d.y, d.x));
        if (t > 0.0 && t < len) {
          float tw = smoothstep(0.009, 0.003, abs(n));
          if (tw > 0.0 && a < 0.5) { col = vec3(0.25, 0.17, 0.1); a = tw; }
          float nl = 0.09 * (1.0 - 0.55 * t / len);
          float ph = (t - abs(n) * 0.7) * 38.0 + fs * 0.3;
          float needle = step(abs(fract(ph) - 0.5), 0.26) * step(abs(n), nl) * step(0.004, abs(n));
          if (needle > 0.5) { col = mix(vec3(0.04, 0.14, 0.07), vec3(0.14, 0.3, 0.13), h21(floor(vec2(ph, fs + sign(n))))) * (0.75 + 0.45 * (1.0 - abs(n) / nl)); a = 1.0; shade = abs(n) / nl; }
        }
      }
    } else {
      // fern frond: curved rachis with tapered pinnae
      float bend = 0.18 * uv.y * uv.y;
      float x = uv.x - 0.5 - bend;
      float rach = smoothstep(0.01, 0.003, abs(x)) * step(uv.y, 0.97);
      if (rach > 0.0) { col = vec3(0.18, 0.3, 0.08); a = rach; }
      float wdt = 0.36 * sin(uv.y * 3.14159) * (1.0 - 0.3 * uv.y);
      float rep = fract(uv.y * 26.0);
      float pin = abs(x) < wdt ? 1.0 : 0.0;
      float lobe = step(abs(rep - 0.5 - x * 0.9 * sign(x) * 0.4), 0.32 * (1.0 - abs(x) / max(wdt, 1e-3)));
      if (pin * lobe > 0.5) { col = mix(vec3(0.1, 0.26, 0.05), vec3(0.22, 0.42, 0.1), uv.y) * (0.85 + 0.3 * h21(floor(vec2(uv.y * 26.0, sign(x))))); a = 1.0; shade = abs(x) / max(wdt, 1e-3); }
    }
    gl_FragColor = vec4(sqrt(clamp(col, 0.0, 1.0)), a);
  }`,
};

// normal map from the height in the alpha channel of a generated texture
const NORMAL = /* glsl */ `
precision highp float;
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uStrength;
float H(vec2 o){ return texture2D(tSrc, fract(vUv + o * uTexel)).a; }
void main(){
  float l = H(vec2(-1, 0)), r = H(vec2(1, 0)), d = H(vec2(0, -1)), u = H(vec2(0, 1));
  float l2 = H(vec2(-1, -1)), r2 = H(vec2(1, 1)), d2 = H(vec2(1, -1)), u2 = H(vec2(-1, 1));
  float dx = (r - l) * 2.0 + (r2 - l2) + (d2 - u2);
  float dy = (u - d) * 2.0 + (r2 - l2) - (d2 - u2);
  vec3 n = normalize(vec3(-dx * uStrength, -dy * uStrength, 1.0));
  gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
}`;

// shipped photo-texture sets -> packed formats (see build())
const BLIT_A = `precision highp float; varying vec2 vUv; uniform sampler2D tA, tD;
void main(){ gl_FragColor = vec4(texture2D(tA, vUv).rgb, texture2D(tD, vUv).b); }`;
const BLIT_N = `precision highp float; varying vec2 vUv; uniform sampler2D tD, tR;
void main(){ vec2 xy = texture2D(tD, vUv).rg * 2.0 - 1.0; vec3 n = vec3(xy, sqrt(max(0.0, 1.0 - dot(xy, xy))));
  gl_FragColor = vec4(normalize(n) * 0.5 + 0.5, texture2D(tR, vUv).r); }`;

export class TextureFactory {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4);
    this.tex = {};
    this.photo = {};
  }

  target(size) {
    const rt = new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: false, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    });
    rt.texture.anisotropy = this.aniso;
    rt.texture.colorSpace = THREE.NoColorSpace;
    return rt;
  }

  run(frag, size, uniforms = {}) {
    const rt = this.target(size);
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms: { uSeed: { value: 3.7 }, uBirch: { value: 0 }, ...uniforms }, depthTest: false, depthWrite: false });
    this.quad.material = mat;
    const r = this.renderer;
    const prev = r.getRenderTarget();
    const tm = r.toneMapping; r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(rt);
    r.render(this.scene, this.cam);
    r.setRenderTarget(prev);
    r.toneMapping = tm;
    mat.dispose();
    return rt;
  }

  // generate everything; onProgress(0..1) is awaited between textures.
  // opts.photo (256 | 512 | 0): load the shipped MapSynth texture sets
  // (tex/<size>/<slot>_{a,d}.webp + _r.jpg) into the same packed format as the
  // procedural ones (rgb = gamma-2 albedo, a = height; normal rgb + roughness
  // in alpha), so shaders do not change and no extra samplers are used. A slot
  // whose files fail to load keeps its procedural texture.
  async build(size, onProgress, opts = {}) {
    const S = size, photo = opts.photo ?? 512;
    // v6.2: forest only -> desert sand / dirt-track sets are never seen: not downloaded, tiny stand-ins
    const PHOTO = photo ? ['grass', 'forest', 'gravel', 'rock', 'bark'] : [];
    const photos = photo ? this.fetchPhotos(PHOTO, photo) : null;
    const list = [
      ['asphalt', S, 6], ['dirt', 8, 4], ['gravel', S >> 1, 5], ['grass', S, 0], ['forest', S, 0], ['rock', S, 4],
      ['sand', 8, 0], ['snow', S >> 1, 0], ['bark', S >> 1, 3], ['birch', S >> 1, 2], ['leaves', S, -1],
    ];
    let k = 0;
    const loaded = photos ? await photos : {};
    for (const [name, sz, normal] of list) {
      if (loaded[name]) {
        const L = loaded[name];
        this.tex[name] = this.run(BLIT_A, L.size, { tA: { value: L.a }, tD: { value: L.d } }).texture;
        if (normal > 0) this.tex[name + 'N'] = this.run(BLIT_N, L.size, { tD: { value: L.d }, tR: { value: L.r } }).texture;
        L.a.dispose(); L.d.dispose(); L.r.dispose();
        this.photo[name] = L.size;
      } else {
        const rt = this.run(LIB + GEN[name === 'birch' ? 'bark' : name], sz, { uBirch: { value: name === 'birch' ? 1 : 0 } });
        this.tex[name] = rt.texture;
        if (normal > 0) {
          const nrt = this.run(NORMAL, sz, { tSrc: { value: rt.texture }, uTexel: { value: new THREE.Vector2(1 / sz, 1 / sz) }, uStrength: { value: normal } });
          this.tex[name + 'N'] = nrt.texture;
        }
        if (name === 'leaves') { rt.texture.wrapS = rt.texture.wrapT = THREE.ClampToEdgeWrapping; }
      }
      k++;
      if (onProgress) await onProgress(k / list.length);
    }
    return this.tex;
  }

  // loads every set in parallel; resolves to {slot: {a, d, r, size}} for the sets that loaded
  async fetchPhotos(slots, size) {
    this.photo = {};
    const base = new URL('../../tex/' + size + '/', import.meta.url).href;
    const img = (u) => new Promise((res, rej) => {
      const im = new Image(); im.decoding = 'async';
      im.onload = () => res(im); im.onerror = () => rej(new Error('texture ' + u));
      im.src = u;
    });
    const tx = (im) => { const t = new THREE.Texture(im); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    const out = {};
    await Promise.all(slots.map(async (s) => {
      try {
        const [a, d, r] = await Promise.all([img(base + s + '_a.webp'), img(base + s + '_d.webp'), img(base + s + '_r.jpg')]);
        out[s] = { a: tx(a), d: tx(d), r: tx(r), size: a.naturalWidth };
      } catch (e) { /* keep procedural */ }
    }));
    return out;
  }
}
