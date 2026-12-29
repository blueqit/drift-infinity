// Shared GLSL snippets + helpers to patch three.js standard materials with
// our atmospheric fog / scattering and procedural detail.
import * as THREE from '../../vendor/three.module.min.js';

// Global uniforms shared by every patched material (same objects -> updated once)
export const U = {
  uTime: { value: 0 },
  uFogColor: { value: new THREE.Color(0.7, 0.75, 0.8) },
  uFogDensity: { value: 0.0011 },
  uSunDirV: { value: new THREE.Vector3(0, 1, 0) }, // view space
  uUpV: { value: new THREE.Vector3(0, 1, 0) }, // view space
  uSunColor: { value: new THREE.Color(1, 0.9, 0.8) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, // world space
  uNight: { value: 0 },
  uWet: { value: 0 },
  uCamPos: { value: new THREE.Vector3() },
  uMist: { value: 0.3 },
  uDetail: { value: 1 },
  uBiomeGrass: { value: new THREE.Color(0.16, 0.26, 0.09) },
  // v2: weather + procedural texture set (filled by setTextures)
  uSnowCover: { value: 0 },
  uRain: { value: 0 },
  uWind: { value: 0.2 },
  uLightning: { value: 0 },
  uWaterLevel: { value: 0 },
  uHeadlights: { value: 0 },
  uOneWay: { value: 0 }, // v6: one-way road markings (denser lane dashes + lane arrows)
  // v5: planar reflection of the player car on the wet road (High+)
  tCarRefl: { value: null }, uCarRefl: { value: 0 }, uResInv: { value: new THREE.Vector2(1, 1) },
  tAsphalt: { value: null }, tAsphaltN: { value: null }, tDirt: { value: null }, tDirtN: { value: null },
  tGravel: { value: null }, tGravelN: { value: null }, tGrass: { value: null }, tForest: { value: null },
  tRock: { value: null }, tRockN: { value: null }, tSand: { value: null }, tSnow: { value: null },
  tBark: { value: null }, tBarkN: { value: null }, tBirch: { value: null }, tBirchN: { value: null }, tLeaves: { value: null },
};

// Shader quality tier (v5): 0 = Battery, 1 = Low, 2 = Medium+. Injected as
// DI_Q into every patched shader and part of the program cache key, so the
// cheap paths (fewer texture taps, fewer noise octaves) compile separately.
export const QUALITY = { tier: 2 };
export function setShaderTier(t) { QUALITY.tier = Math.max(0, Math.min(2, t | 0)); }

export function setTextures(tex) {
  const map = { asphalt: 'tAsphalt', asphaltN: 'tAsphaltN', dirt: 'tDirt', dirtN: 'tDirtN', gravel: 'tGravel', gravelN: 'tGravelN', grass: 'tGrass', forest: 'tForest', rock: 'tRock', rockN: 'tRockN', sand: 'tSand', snow: 'tSnow', bark: 'tBark', barkN: 'tBarkN', birch: 'tBirch', birchN: 'tBirchN', leaves: 'tLeaves' };
  for (const [k, u] of Object.entries(map)) if (tex[k]) U[u].value = tex[k];
}

// Texture helpers: gamma-2 decode, two-scale rotated sampling that hides
// tiling, triplanar sampling and normal mapping without tangents.
export const TEX_GLSL = /* glsl */ `
uniform sampler2D tAsphalt, tAsphaltN, tDirt, tDirtN, tGravel, tGravelN, tGrass, tForest, tRock, tRockN, tSand, tSnow, tBark, tBarkN, tBirch, tBirchN, tLeaves;
uniform float uSnowCover, uRain, uWind, uLightning, uWaterLevel;
vec4 texD(sampler2D t, vec2 uv){ vec4 c = texture2D(t, uv); return vec4(c.rgb * c.rgb, c.a); }
// two scales, the second rotated by ~37 deg, blended by low-frequency noise
#if DI_Q < 2
// cheap path: one tap, tiling broken by a single low-frequency value noise
vec4 texAR(sampler2D t, vec2 p, float s1, float s2, float k){
  vec4 c = texD(t, p * s1);
  c.rgb *= 0.9 + 0.2 * vnoise(p * k * 3.1 + 5.0);
  return c;
}
vec4 triplanar(sampler2D t, vec3 p, vec3 n, float s){
  vec3 a = abs(n);
  vec2 uv = a.y > max(a.x, a.z) ? p.xz : (a.x > a.z ? p.zy : p.xy);
  return texD(t, uv * s);
}
#else
vec4 texAR(sampler2D t, vec2 p, float s1, float s2, float k){
  vec4 a = texD(t, p * s1);
  const mat2 R = mat2(0.7986, -0.6018, 0.6018, 0.7986);
  vec4 b = texD(t, R * p * s2 + 0.37);
  float m = smoothstep(0.3, 0.7, vnoise(p * k));
  vec4 c = mix(a, b, m * 0.65);
  c.rgb *= 0.88 + 0.24 * vnoise(p * k * 3.1 + 5.0);
  return c;
}
vec4 triplanar(sampler2D t, vec3 p, vec3 n, float s){
  vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z);
  return texD(t, p.zy * s) * w.x + texD(t, p.xz * s) * w.y + texD(t, p.xy * s) * w.z;
}
#endif
mat3 cotFrame(vec3 N, vec3 p, vec2 uv){
  vec3 dp1 = dFdx(p), dp2 = dFdy(p); vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N), dp1perp = cross(N, dp1);
  vec3 T = dp2perp * du1.x + dp1perp * du2.x; vec3 B = dp2perp * du1.y + dp1perp * du2.y;
  float inv = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-12);
  return mat3(T * inv, B * inv, N);
}
vec3 nmap(vec3 N, vec3 viewPos, vec2 uv, vec3 tn){ return normalize(cotFrame(N, -viewPos, uv) * tn); }
vec3 unpackN(vec4 c, float strength){ vec3 n = c.xyz * 2.0 - 1.0; n.xy *= strength; return normalize(n); }
`;

export const NOISE_GLSL = /* glsl */ `
#ifndef DI_Q
#define DI_Q 2
#endif
float dhash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(dhash12(i), dhash12(i+vec2(1,0)), u.x), mix(dhash12(i+vec2(0,1)), dhash12(i+vec2(1,1)), u.x), u.y); }
#if DI_Q == 0
float fbm3(vec2 p){ return vnoise(p); }
float fbm5(vec2 p){ return vnoise(p) * 0.67 + vnoise(p * 2.03) * 0.33; }
#elif DI_Q == 1
float fbm3(vec2 p){ return (vnoise(p) * 0.5 + vnoise(p * 2.03) * 0.25) / 0.75; }
float fbm5(vec2 p){ return fbm3(p); }
#else
float fbm3(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<3;i++){ s+=a*vnoise(p); p*=2.03; a*=0.5;} return s/0.875; }
float fbm5(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*vnoise(p); p*=2.03; a*=0.5;} return s/0.97; }
#endif
`;

export const FOG_PARS = /* glsl */ `
uniform vec3 uFogColor; uniform float uFogDensity; uniform vec3 uSunDirV; uniform vec3 uUpV; uniform vec3 uSunColor; uniform float uNight; uniform vec3 uCamPos; uniform float uMist;
vec3 atmosphereK(vec3 col, vec3 viewPos, float k);
vec3 atmosphere(vec3 col, vec3 viewPos){ return atmosphereK(col, viewPos, 1.0); }
vec3 atmosphereK(vec3 col, vec3 viewPos, float k){
  float d = length(viewPos) * k;
  vec3 vd = viewPos / max(d, 1e-4);
  float h = dot(viewPos, uUpV); // relative height of fragment vs camera
  float dens = uFogDensity * exp(-clamp(h, -60.0, 400.0) * 0.0035);
  float f = 1.0 - exp(-pow(d * dens, 1.35));
  // v5: mist band around the mountain flanks (absolute height 30-150 m), distant only, every preset
  float wy = uCamPos.y + h;
  f += (1.0 - f) * uMist * exp(-pow((wy - 75.0) / 48.0, 2.0)) * smoothstep(180.0, 900.0, d);
  float sun = pow(max(dot(vd, uSunDirV), 0.0), 7.0);
  vec3 fc = uFogColor + uSunColor * sun * 0.45 * (1.0 - uNight);
  return mix(col, fc, clamp(f, 0.0, 1.0));
}
`;

// Patch a three.js Mesh*Material to use our fog. extra: {uniforms, vertexPars,
// vertexMain (after begin_vertex), worldVarying, fragPars, colorFrag, roughFrag, normalFrag, emissiveFrag}
const SIG = new Map();
function codeSig(extra) {
  const parts = [];
  for (const k of Object.keys(extra).sort()) parts.push(k + ':' + (k === 'uniforms' ? Object.keys(extra[k]).sort().join(',') : k === 'vertexReplace' ? JSON.stringify(extra[k]) : String(extra[k])));
  const str = parts.join('|');
  if (!SIG.has(str)) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } SIG.set(str, (h >>> 0).toString(36)); }
  return SIG.get(str);
}
export function patchMaterial(mat, extra = {}, key = 'std') {
  mat.fog = false;
  if (!mat.name) mat.name = key;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U, extra.uniforms || {});
    let vs = shader.vertexShader, fs = shader.fragmentShader;
    const dq = `#define DI_Q ${QUALITY.tier}\n`;
    vs = dq + vs; fs = dq + fs;
    const wv = extra.worldVarying;
    vs = vs.replace('#include <common>', `#include <common>\n${wv ? 'varying vec3 vWPos; varying vec3 vWNormal;' : ''}\nuniform float uTime;\n${extra.vertexPars || ''}`);
    if (extra.vertexReplace) for (const [a, b] of extra.vertexReplace) vs = vs.replace(a, b);
    if (extra.vertexMain) vs = vs.replace('#include <begin_vertex>', `#include <begin_vertex>\n${extra.vertexMain}`);
    if (wv) {
      vs = vs.replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 wp4 = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp4 = instanceMatrix * wp4;
          #endif
          wp4 = modelMatrix * wp4;
          vWPos = wp4.xyz;
          vec3 on = objectNormal;
          #ifdef USE_INSTANCING
            on = mat3(instanceMatrix) * on;
          #endif
          vWNormal = normalize(mat3(modelMatrix) * on);
        }`);
    }
    fs = fs.replace('#include <common>', `#include <common>\n${wv ? 'varying vec3 vWPos; varying vec3 vWNormal;' : ''}\nuniform float uTime; uniform float uWet; uniform float uDetail; uniform vec3 uBiomeGrass;\n${NOISE_GLSL}\n${FOG_PARS}\n${extra.tex ? TEX_GLSL : ''}\n${extra.fragPars || ''}`);
    if (extra.colorFrag) fs = fs.replace('#include <color_fragment>', `#include <color_fragment>\n${extra.colorFrag}`);
    if (extra.roughFrag) fs = fs.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${extra.roughFrag}`);
    if (extra.metalFrag) fs = fs.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${extra.metalFrag}`);
    if (extra.normalFrag) fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${extra.normalFrag}`);
    if (extra.emissiveFrag) fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${extra.emissiveFrag}`);
    fs = fs.replace('#include <fog_fragment>', `gl_FragColor.rgb = atmosphere(gl_FragColor.rgb, -vViewPosition);`);
    shader.vertexShader = vs;
    shader.fragmentShader = fs;
    mat.userData.shader = shader;
  };
  // programs are shared by every material whose injected code is identical
  // (the v2 key was the material's name, so equal shaders compiled again)
  const sig = codeSig(extra);
  mat.customProgramCacheKey = () => 'di-' + sig + '-q' + QUALITY.tier;
  return mat;
}

// Bump-from-height helper (screen-space derivatives), used by road/terrain/paint
export const BUMP_GLSL = /* glsl */ `
vec3 perturbN(vec3 surf_pos, vec3 surf_norm, float hgt, float scale){
  vec3 vSigmaX = dFdx(surf_pos); vec3 vSigmaY = dFdy(surf_pos);
  vec3 vN = surf_norm;
  vec3 R1 = cross(vSigmaY, vN); vec3 R2 = cross(vN, vSigmaX);
  float fDet = dot(vSigmaX, R1);
  vec2 dHdxy = vec2(dFdx(hgt), dFdy(hgt)) * scale;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
`;

// Merge simple non-indexed/indexed geometries with the same attributes
export function mergeGeometries(geoms) {
  const attrs = {};
  const names = Object.keys(geoms[0].attributes);
  let vcount = 0, icount = 0;
  for (const g of geoms) { vcount += g.attributes.position.count; icount += g.index ? g.index.count : g.attributes.position.count; }
  for (const n of names) attrs[n] = new Float32Array(vcount * geoms[0].attributes[n].itemSize);
  const index = new Uint32Array(icount);
  let vo = 0, io = 0;
  for (const g of geoms) {
    for (const n of names) {
      const a = g.attributes[n];
      if (!a) continue;
      attrs[n].set(a.array.subarray ? a.array.subarray(0, a.count * a.itemSize) : a.array, vo * a.itemSize);
    }
    if (g.index) { for (let i = 0; i < g.index.count; i++) index[io++] = g.index.array[i] + vo; }
    else { for (let i = 0; i < g.attributes.position.count; i++) index[io++] = i + vo; }
    vo += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  for (const n of names) out.setAttribute(n, new THREE.BufferAttribute(attrs[n], geoms[0].attributes[n].itemSize));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

// Give a geometry a constant vertex color
export function colorize(geo, r, g, b) {
  const n = geo.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = g; c[i * 3 + 2] = b; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}

// Strip to position/normal/color (+uv) for merging
export function prep(geo, color, keepUv = false) {
  let g = geo.index ? geo : geo;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', g.attributes.position.clone());
  if (!g.attributes.normal) g.computeVertexNormals();
  out.setAttribute('normal', g.attributes.normal.clone());
  if (keepUv && g.attributes.uv) out.setAttribute('uv', g.attributes.uv.clone());
  if (g.index) out.setIndex(g.index.clone());
  if (color) colorize(out, color[0], color[1], color[2]);
  return out;
}
