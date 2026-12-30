// Sky: physically based (Preetham) daylight scattering, sun disc, moon with
// phase, stars + milky way, animated clouds (layered on Low/Medium, a cheap
// ray-marched slab on High/Ultra), lightning flashes, lights, environment map,
// distant mountain ring and the reflective, animated lake water.
import * as THREE from '../../vendor/three.module.min.js';
import { U, NOISE_GLSL, FOG_PARS } from './shaders.js';
import { clamp, lerp, smoothstep } from '../util.js';

const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export const TOD_PRESETS = { dawn: 6.75, day: 13.0, sunset: 17.55, night: 23.0 }; // v5 sunset: sun ~6 deg (long, warm, soft shadows)

function sunDirAt(hour) {
  const t = ((hour - 6) / 12) * Math.PI;
  const elev = Math.sin(t) * 1.08;
  const az = t + 0.6;
  return { elev, dir: new THREE.Vector3(Math.cos(az) * Math.cos(Math.max(elev, -0.3)), Math.sin(elev), Math.sin(az) * Math.cos(Math.max(elev, -0.3))).normalize() };
}

// Atmosphere parameters (lighting / fog) as a function of the hour of day
export function atmosAt(hour) {
  const { elev, dir: sunDir } = sunDirAt(hour);
  const e = elev * 57.3;
  const day = smoothstep(-4, 18, e);
  const golden = smoothstep(-16, 3, e) * (1 - smoothstep(4, 22, e)); // v4: glow fades over ~70 game min after sunset (was -6..2: mean frame luminance fell 0.1 per 6 game min)
  const night = 1 - smoothstep(-15, 2, e); // v4: wider (was -10..0) so dusk darkens gradually
  let zenith = mixc([0.01, 0.014, 0.035], [0.13, 0.3, 0.68], day);
  zenith = mixc(zenith, [0.2, 0.22, 0.42], golden * 0.5);
  let horizon = mixc([0.03, 0.04, 0.075], [0.62, 0.74, 0.88], day);
  horizon = mixc(horizon, [1.0, 0.5, 0.26], golden * 0.85);
  const sunCol = mixc([1.0, 0.45, 0.2], [1.0, 0.95, 0.88], smoothstep(2, 30, e));
  const sunI = 2.8 * smoothstep(-5, 12, e); // 3.4 blew bright sand/grass out to white through ACES
  const fog = mixc(mixc([0.035, 0.045, 0.08], [0.6, 0.71, 0.86], day), [0.92, 0.58, 0.38], golden * 0.7);
  return {
    hour, elev, sunDir, zenith, horizon, sunCol, sunI, night, golden, day, fog,
    hemiSky: mixc([0.05, 0.07, 0.14], [0.55, 0.68, 0.9], day),
    hemiGround: mixc([0.02, 0.02, 0.03], [0.32, 0.28, 0.22], day),
    hemiI: lerp(0.35, 1.25, day),
    exposure: lerp(1.6, 1.0, day),
    stars: 1 - smoothstep(-15, -3, e), // stars appear gradually after sunset (nautical -> astronomical twilight)
  };
}

const SKY_VERT = /* glsl */ `
uniform vec3 uSunDir2; uniform float uRayleigh, uTurbidity, uMieCoef;
varying vec3 vDir; varying vec3 vBetaR; varying vec3 vBetaM; varying float vSunE; varying float vSunfade;
const vec3 totalRayleigh = vec3(5.804542996261093E-6, 1.3562911419845635E-5, 3.0265902468824876E-5);
const vec3 MieConst = vec3(1.8399918514433978E14, 2.7798023919660528E14, 4.0790479543861094E14);
// v4: softplus instead of max(0, x) so the scattered light fades out over ~8 deg
// below the horizon (the hard cutoff at -2.3 deg dropped the sky and the env map
// in a few game minutes at sunset/sunrise)
float sunIntensity(float c){ c = clamp(c, -1.0, 1.0); float x = 1.6110731556870734 - acos(c); x = 0.1 * log(1.0 + exp(clamp(x / 0.1, -30.0, 30.0))); return 1000.0 * (1.0 - exp(-x / 1.5)); }
void main(){
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww;
  vSunE = sunIntensity(uSunDir2.y);
  vSunfade = 1.0 - clamp(1.0 - exp(uSunDir2.y * 0.9), 0.0, 1.0);
  float rc = uRayleigh - (1.0 - vSunfade);
  vBetaR = totalRayleigh * rc;
  float c = (0.2 * uTurbidity) * 10E-18;
  vBetaM = 0.434 * c * MieConst * uMieCoef;
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uSunDir2, uMoonDir, uFogC, uSunCol, uAmbC; uniform float uNightS, uStars, uTimeS, uCloud, uCloudQ, uStorm, uFlash, uMoonPhase, uFogAmt, uGain, uWindT;
varying vec3 vDir; varying vec3 vBetaR; varying vec3 vBetaM; varying float vSunE; varying float vSunfade;
${NOISE_GLSL}
const float PI = 3.141592653589793;
float rayleighPhase(float c){ return 0.05968310365946075 * (1.0 + c * c); }
float hgPhase(float c, float g){ float g2 = g * g; return 0.07957747154594767 * (1.0 - g2) / pow(1.0 - 2.0 * g * c + g2, 1.5); }
vec3 preetham(vec3 d){
  float za = acos(max(0.0, d.y));
  float inv = 1.0 / (cos(za) + 0.15 * pow(93.885 - za * 180.0 / PI, -1.253));
  vec3 Fex = exp(-(vBetaR * 8.4E3 * inv + vBetaM * 1.25E3 * inv));
  float ct = dot(d, uSunDir2);
  vec3 bR = vBetaR * rayleighPhase(ct * 0.5 + 0.5);
  vec3 bM = vBetaM * hgPhase(ct, 0.75);
  vec3 Lin = pow(vSunE * ((bR + bM) / (vBetaR + vBetaM)) * (1.0 - Fex), vec3(1.5));
  Lin *= mix(vec3(1.0), pow(vSunE * ((bR + bM) / (vBetaR + vBetaM)) * Fex, vec3(0.5)), clamp(pow(1.0 - uSunDir2.y, 5.0), 0.0, 1.0));
  vec3 L0 = vec3(0.1) * Fex;
  vec3 c = (Lin + L0) * 0.04 + vec3(0.0, 0.0003, 0.00075);
  return pow(c, vec3(1.0 / (1.2 + 1.2 * vSunfade)));
}
// cloud density on the slab at plane coordinates p (km-ish), height fraction hf
float cloudD(vec2 p, float hf){
  vec2 w = vec2(uWindT * 0.03, uWindT * 0.01);
  p *= 3.2;
  float base = fbm5(p + w);
  float det = fbm3(p * 3.7 - w * 1.6);
  float cov = mix(0.66, 0.36, uCloud);
  float shape = base * 0.85 + det * 0.22 - hf * hf * 0.25;
  return smoothstep(cov, cov + 0.2, shape);
}
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 dd = vec3(d.x, max(d.y, 0.002), d.z);
  vec3 col = preetham(normalize(dd)) * uGain;
  // clear daytime grade: Preetham alone reads pale/white through ACES at the
  // low elevations a driving camera sees, so pull it toward a real blue
  // gradient while the sun is up (sunrise/sunset keep their own colours).
  float dayK = smoothstep(0.0, 0.3, uSunDir2.y);
  float hh = clamp(h, 0.0, 1.0);
  vec3 blueSky = mix(vec3(0.3, 0.52, 0.95), vec3(0.05, 0.17, 0.58), pow(hh, 0.6));
  col = mix(col, blueSky * uGain, 0.8 * dayK);
  // night sky: deep blue gradient, milky way, stars
  vec3 night = mix(vec3(0.004, 0.007, 0.018), vec3(0.012, 0.018, 0.04), 1.0 - clamp(h, 0.0, 1.0));
  if (uStars > 0.001 && h > 0.0) {
    vec3 sp = d * 260.0; vec3 cell = floor(sp); vec3 fr = fract(sp) - 0.5;
    float st = dhash12(cell.xy + cell.z * 17.13);
    float star = step(0.992, st) * smoothstep(0.16, 0.02, length(fr)) * (0.4 + 0.6 * fract(st * 913.7));
    float tw = 0.7 + 0.3 * sin(uTimeS * 2.5 + st * 60.0);
    vec3 tint = mix(vec3(1.0, 0.85, 0.7), vec3(0.75, 0.85, 1.0), fract(st * 51.3));
    night += tint * star * tw * 2.4 * smoothstep(0.02, 0.3, h) * uStars; // v4: fades with twilight + cloud (no pop)
    // milky way band
    vec3 mwN = normalize(vec3(0.3, 0.55, 0.78));
    float band = exp(-pow(dot(d, mwN) / 0.16, 2.0));
    float mw = band * (0.5 + 0.8 * fbm5(vec2(atan(d.z, d.x) * 3.0, d.y * 6.0))) ;
    night += vec3(0.05, 0.055, 0.08) * mw * smoothstep(0.0, 0.25, h) * uStars;
  }
  col = mix(col, night * (1.0 - uCloud * 0.8) + col * 0.2, uNightS);
  // moon disc with phase (lit hemisphere toward the sun direction)
  float md = dot(d, uMoonDir);
  if (md > 0.99955 && uMoonDir.y > -0.05) {
    vec3 mx = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0))); vec3 my = cross(mx, uMoonDir);
    vec2 q = vec2(dot(d - uMoonDir, mx), dot(d - uMoonDir, my)) / 0.03;
    float r2 = dot(q, q);
    if (r2 < 1.0) {
      vec3 n = vec3(q, sqrt(1.0 - r2));
      float ph = uMoonPhase * 2.0 * PI;
      vec3 L = vec3(sin(ph), 0.0, -cos(ph));
      float lit = smoothstep(-0.05, 0.12, dot(n, L));
      float crater = 0.75 + 0.25 * fbm3(q * 3.0 + 4.0) - 0.15 * smoothstep(0.55, 0.6, vnoise(q * 5.0));
      vec3 mc = vec3(0.95, 0.93, 0.86) * crater * (lit * 2.2 + 0.03);
      // by day only the lit part shows (pale, over the blue); the dark limb stays sky-coloured
      vec3 dayMoon = col + vec3(0.32, 0.33, 0.36) * crater;
      float ma = smoothstep(1.0, 0.92, r2) * (1.0 - uCloud * 0.85) * mix(lit, 1.0, uNightS);
      col = mix(col, mix(dayMoon, mc, uNightS), ma);
    }
  }
  col += vec3(0.6, 0.65, 0.8) * pow(max(md, 0.0), 300.0) * 0.12 * uNightS * (1.0 - uCloud * 0.6);
  // overcast: the whole dome greys out
  vec3 grey = mix(uAmbC * 1.1, vec3(dot(col, vec3(0.3, 0.5, 0.2))), 0.3) * (1.0 - 0.55 * uStorm);
  col = mix(col, grey, smoothstep(0.55, 1.0, uCloud) * 0.85);
  // clouds
  if (h > 0.0 && uCloud > 0.03) {
    float s = max(dot(d, uSunDir2), 0.0);
    vec3 sunC = uSunCol * (1.0 - uNightS * 0.97);
    float dens = 0.0, light = 0.0;
    if (uCloudQ > 1.5) {
      // cheap ray-march through a slab (5 steps + 1 light tap each)
      float T = 1.0; vec3 acc = vec3(0.0);
      for (int i = 0; i < 5; i++) {
        float hf = (float(i) + 0.5) / 5.0;
        float t = (1.0 + hf * 0.6) / (h + 0.08);
        vec2 p = d.xz * t * 0.55;
        float c = cloudD(p, hf);
        if (c > 0.01) {
          float cl = cloudD(p + uSunDir2.xz * 0.12, hf + 0.1);
          float beer = exp(-cl * 2.2) * (0.6 + 0.4 * hf);
          vec3 lc = sunC * (beer * (0.7 + 2.2 * hgPhase(dot(d, uSunDir2), 0.55))) * 0.55 + uAmbC * (0.5 + 0.5 * hf);
          float a = c * 0.38;
          acc += T * a * lc;
          T *= 1.0 - a;
        }
      }
      dens = 1.0 - T;
      vec3 cc = acc / max(dens, 1e-3);
      cc *= 1.0 - 0.65 * uStorm;
      cc += vec3(0.75, 0.8, 1.0) * uFlash * 2.0;
      col = mix(col, cc, dens * smoothstep(0.0, 0.12, h));
    } else {
      vec2 p = d.xz / (h + 0.1) * 0.55;
      float c = cloudD(p, 0.3);
      float cl = cloudD(p + uSunDir2.xz * 0.1, 0.45);
      float lit = exp(-cl * 1.8);
      vec3 cc = sunC * lit * (0.5 + 1.4 * pow(s, 6.0)) * 0.6 + uAmbC * 0.85;
      cc *= 1.0 - 0.65 * uStorm;
      cc += vec3(0.75, 0.8, 1.0) * uFlash * 2.0;
      col = mix(col, cc, c * 0.9 * smoothstep(0.0, 0.12, h));
    }
  }
  col += vec3(0.6, 0.65, 0.9) * uFlash * 0.35 * (0.4 + 0.6 * smoothstep(0.0, 0.5, h));
  // horizon haze matches the fog colour; below the horizon = fog
  float haze = (1.0 - smoothstep(0.0, 0.1 + 0.46 * uFogAmt + 0.08 * uCloud, abs(h))) * (0.7 + 0.3 * uFogAmt);
  col = mix(col, uFogC, clamp(haze + uFogAmt * 0.55, 0.0, 1.0));
  col = mix(col, uFogC * 0.85, smoothstep(0.0, -0.06, h));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const RING_VERT = /* glsl */ `
uniform float uBaseH, uInner; varying vec3 vViewPosition; varying float vH; varying vec3 vN; varying float vR; varying vec2 vWP;
${NOISE_GLSL}
float mtn(vec2 p){
  float s = 0.0, a = 1.0, f = 1.0;
  for (int i = 0; i < 5; i++) { float n = 1.0 - abs(vnoise(p * f) * 2.0 - 1.0); s += n * n * a; a *= 0.5; f *= 2.1; }
  return s;
}
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float r = length(wp.xz - modelMatrix[3].xz);
  float ramp = smoothstep(uInner, uInner + 1800.0, r);
  vec2 p = wp.xz / 2600.0;
  float h = uBaseH + ramp * (mtn(p) * 300.0 - 70.0);
  float e = 30.0 / 2600.0;
  float hx = uBaseH + ramp * (mtn(p + vec2(e, 0.0)) * 300.0 - 70.0);
  float hz = uBaseH + ramp * (mtn(p + vec2(0.0, e)) * 300.0 - 70.0);
  vN = normalize(vec3(h - hx, 30.0, h - hz));
  wp.y = h; vH = h; vR = r; vWP = wp.xz;
  vec4 mv = viewMatrix * wp;
  vViewPosition = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
// Distant ranges: forested foothills, rock with strata, snow caps, lit by the
// sun with real slope shading, then a capped, slightly blue aerial perspective
// so they read as mountains rather than flat grey cut-outs.
const RING_FRAG = /* glsl */ `
uniform vec3 uSunW, uSunC, uHemi, uRockC, uGrassC; uniform float uSnow, uSnowCoverR;
varying float vH; varying vec3 vN; varying float vR; varying vec2 vWP;
${NOISE_GLSL}
${FOG_PARS}
varying vec3 vViewPosition;
void main(){
  vec3 n = normalize(vN);
  float lam = max(dot(n, uSunW), 0.0);
  float slope = 1.0 - n.y;
  float nz = vnoise(vWP / 140.0) * 0.6 + vnoise(vWP / 37.0) * 0.4;
  vec3 forest = uGrassC * (0.55 + 0.35 * nz);
  vec3 rock = uRockC * (0.6 + 0.6 * nz) * (0.82 + 0.3 * sin(vH * 0.06 + nz * 4.0)) * (0.85 + 0.3 * vnoise(vWP / 11.0));
  float rk = smoothstep(300.0, 460.0, vH + slope * 200.0 + nz * 80.0); // v6.2: wooded hills, rock only on steep crests
  vec3 base = mix(forest, rock, rk);
  float sn = max(smoothstep(520.0, 620.0, vH + n.y * 40.0 + nz * 60.0) * uSnow, uSnowCoverR * smoothstep(50.0, 150.0, vH)) * smoothstep(0.45, 0.75, n.y);
  base = mix(base, vec3(0.86, 0.89, 0.95), sn);
  float ao = 0.75 + 0.25 * smoothstep(-40.0, 300.0, vH);
  vec3 col = base * (uSunC * lam * 1.25 + uHemi * (0.3 + 0.35 * n.y) * ao);
  // aerial perspective: denser low down, capped in clear air, bluish by day
  float d = length(vViewPosition);
  float hrel = dot(vViewPosition, uUpV);
  float dens = uFogDensity * 0.42 * exp(-clamp(hrel, -60.0, 600.0) * 0.003);
  float f = 1.0 - exp(-pow(d * dens, 1.2));
  f = min(f, mix(0.5, 1.0, smoothstep(0.0028, 0.007, uFogDensity)));
  vec3 vd = vViewPosition / max(d, 1e-3);
  float sunF = pow(max(dot(vd, uSunDirV), 0.0), 6.0);
  vec3 haze = mix(uFogColor, uFogColor * vec3(0.82, 0.93, 1.12), 0.7 * (1.0 - uNight)) + uSunColor * sunF * 0.35 * (1.0 - uNight);
  col = mix(col, haze, clamp(f, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// lake water: wave normals, rain ripples, planar reflection (or sky fallback)
const WATER_FRAG = /* glsl */ `
uniform vec3 uZen, uHor, uSunW, uSunC; uniform float uTimeS, uReflect, uRainW, uNightW; uniform sampler2D tReflect; uniform mat4 uTexMat;
varying vec3 vW;
${NOISE_GLSL}
${FOG_PARS}
varying vec3 vViewPosition;
float wav(vec2 p){ return fbm3(p * 0.09 + vec2(uTimeS * 0.03, uTimeS * 0.02)) + 0.45 * vnoise(p * 0.55 - uTimeS * 0.25) + 0.18 * vnoise(p * 1.7 + vec2(uTimeS * 0.5, -uTimeS * 0.4)); }
vec2 ripple(vec2 p){
  vec2 acc = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (1.3 + float(k) * 0.7) + float(k) * 7.0;
    vec2 i = floor(q), f = fract(q) - 0.5;
    float h = dhash12(i + float(k) * 13.0);
    float t = fract(uTimeS * 0.9 + h);
    vec2 o = vec2(dhash12(i + 3.1), dhash12(i + 5.7)) - 0.5;
    float r = length(f - o * 0.6);
    float ring = sin((r - t * 0.45) * 60.0) * smoothstep(0.45 * t + 0.05, 0.45 * t - 0.03, r) * (1.0 - t) * step(0.5, h);
    acc += normalize(f - o * 0.6 + 1e-4) * ring;
  }
  return acc;
}
void main(){
  vec2 p = vW.xz;
  float e = 0.5;
  float h0 = wav(p), hx = wav(p + vec2(e, 0.0)), hz = wav(p + vec2(0.0, e));
  vec3 n = normalize(vec3(h0 - hx, e * 3.0, h0 - hz));
  n.xz += ripple(p) * 0.25 * uRainW;
  n = normalize(n);
  vec3 v = normalize(cameraPosition - vW);
  float fr = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 r = reflect(-v, n);
  vec3 sky = mix(uHor, uZen, pow(clamp(r.y, 0.0, 1.0), 0.5));
  if (uReflect > 0.5) {
    vec4 tc = uTexMat * vec4(vW, 1.0);
    vec2 uv = tc.xy / tc.w + n.xz * 0.035;
    sky = texture2D(tReflect, uv).rgb;
  }
  vec3 deep = vec3(0.012, 0.05, 0.06) * (0.25 + uSunC.g * 0.3) + vec3(0.0, 0.01, 0.015) * (1.0 - uNightW);
  float spec = pow(max(dot(r, uSunW), 0.0), 600.0) * 9.0 + pow(max(dot(r, uSunW), 0.0), 60.0) * 0.25;
  // lake water absorbs red: a cool tint keeps far water from reading as sand
  sky *= mix(vec3(1.0), vec3(0.72, 0.9, 1.04), 0.6 * (1.0 - uNightW));
  vec3 col = mix(deep, sky, fr) + uSunC * spec;
  col = atmosphere(col, vViewPosition);
  float alpha = mix(0.72, 0.97, fr);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.skyU = {
      uSunDir2: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
      uFogC: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() }, uAmbC: { value: new THREE.Color() },
      uNightS: { value: 0 }, uStars: { value: 0 }, uTimeS: { value: 0 }, uWindT: { value: 0 }, uCloud: { value: 0.3 }, uCloudQ: { value: 1 },
      uStorm: { value: 0 }, uFlash: { value: 0 }, uMoonPhase: { value: 0.5 }, uFogAmt: { value: 0 }, uGain: { value: 1.0 },
      uRayleigh: { value: 2.2 }, uTurbidity: { value: 6 }, uMieCoef: { value: 0.005 },
    };
    const skyMat = new THREE.ShaderMaterial({ uniforms: this.skyU, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), skyMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    const sc = this.sun.shadow.camera;
    sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 400;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xaaccff, 0x443322, 1);
    scene.add(this.hemi);

    this.ringU = {
      ...U,
      uBaseH: { value: 20 }, uInner: { value: 800 },
      uSunW: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Color() }, uHemi: { value: new THREE.Color() },
      uRockC: { value: new THREE.Color(0.32, 0.31, 0.32) }, uGrassC: { value: new THREE.Color(0.18, 0.24, 0.14) }, uSnow: { value: 0 }, uSnowCoverR: { value: 0 },
    };
    const ringGeo = new THREE.RingGeometry(700, 9000, 320, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const pa = ringGeo.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), z = pa.getZ(i);
      const r = Math.hypot(x, z);
      const t = (r - 700) / 8300;
      const r2 = 700 + 8300 * t * t;
      pa.setXYZ(i, (x / r) * r2, 0, (z / r) * r2);
    }
    this.ring = new THREE.Mesh(ringGeo, new THREE.ShaderMaterial({ uniforms: this.ringU, vertexShader: RING_VERT, fragmentShader: RING_FRAG }));
    this.ring.frustumCulled = false;
    this.ring.renderOrder = -5;
    scene.add(this.ring);

    // lake water (follows the camera at the water level)
    this.waterU = {
      ...U, uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunW: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Color() },
      uTimeS: { value: 0 }, uReflect: { value: 0 }, uRainW: { value: 0 }, uNightW: { value: 0 }, tReflect: { value: null }, uTexMat: { value: new THREE.Matrix4() },
    };
    const waterMat = new THREE.ShaderMaterial({
      uniforms: this.waterU,
      vertexShader: `varying vec3 vW; varying vec3 vViewPosition; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vViewPosition = mv.xyz; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: WATER_FRAG, transparent: true, depthWrite: true,
    });
    const wg = new THREE.PlaneGeometry(24000, 24000, 1, 1);
    wg.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(wg, waterMat);
    this.water.position.y = 0;
    this.water.frustumCulled = false;
    this.water.renderOrder = 1;
    scene.add(this.water);
    this.sea = this.water; // v1 name
    this.reflect = { enabled: false, rt: null, cam: new THREE.PerspectiveCamera(), scale: 0.5, plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0) };

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envU = { ...this.skyU, uCloudQ: { value: 1 } };
    this.envDome = new THREE.Mesh(this.dome.geometry, new THREE.ShaderMaterial({ uniforms: this.envU, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false }));
    this.envScene.add(this.envDome);
    this.envRT = null;
    this.envKey = '';
    this.envT = 0;
    this.atmos = atmosAt(13);
    this.fogBase = 0.0011;
    this.cloudQ = 1;
    this.moonPhase = 0.42;
  }

  setDrawDistance(d) {
    this.ringU.uInner.value = d * 0.92;
    this.fogBase = 1.25 / Math.max(400, d);
    const s = (d * 0.86) / 700;
    this.ring.scale.set(s, 1, s);
  }
  setQuality(cloudQ, reflections, scale = 0.5) {
    this.cloudQ = cloudQ;
    this.skyU.uCloudQ.value = cloudQ;
    this.reflect.enabled = reflections;
    this.reflect.scale = scale;
    if (!reflections && this.reflect.rt) { this.reflect.rt.dispose(); this.reflect.rt = null; }
  }

  // w = weather system (or null). focus = car position.
  update(hour, camera, focus, biomeFog, lakeW, baseH, dt, w) {
    const a = atmosAt(hour);
    const cloud = w ? w.p.cloud : 0.3, storm = w ? w.p.storm : 0, fogAmt = w ? w.fogAmt : 0, dust = w ? w.dust : 0, flash = w ? w.lightning : 0;
    // overcast dims the sun, brightens diffuse light
    const sunDim = 1 - 0.78 * smoothstep(0.35, 1.0, cloud) - 0.15 * storm;
    a.sunI *= sunDim;
    a.hemiI = a.hemiI * (1 + 0.25 * cloud) * (1 - 0.35 * storm) + flash * 1.8;
    a.exposure *= 1 + 0.25 * smoothstep(0.5, 1, cloud) * a.day;
    this.atmos = a;
    const su = this.skyU;
    const bf = biomeFog || [0.7, 0.75, 0.8];
    const tint = [bf[0] / 0.7, bf[1] / 0.75, bf[2] / 0.82];
    let fog = [a.fog[0] * lerp(1, tint[0], a.day * 0.6), a.fog[1] * lerp(1, tint[1], a.day * 0.6), a.fog[2] * lerp(1, tint[2], a.day * 0.6)];
    // weather: grey overcast fog, warm dust haze in the desert
    const greyL = (fog[0] + fog[1] + fog[2]) / 3;
    fog = mixc(fog, [greyL * 0.95, greyL, greyL * 1.04], smoothstep(0.4, 1, cloud) * 0.7);
    fog = mixc(fog, [0.78 * (0.2 + a.day * 0.8), 0.62 * (0.2 + a.day * 0.8), 0.45 * (0.2 + a.day * 0.8)], dust * 0.8);
    fog = fog.map((c) => c * (1 - 0.4 * storm) + flash * 0.3);
    su.uSunDir2.value.copy(a.sunDir);
    // moon: same arc as the sun, shifted by the phase
    const md = sunDirAt(hour - this.moonPhase * 24 + 12).dir;
    su.uMoonDir.value.copy(md);
    su.uMoonPhase.value = this.moonPhase;
    su.uSunCol.value.setRGB(...a.sunCol).multiplyScalar(Math.max(sunDim, 0.25));
    su.uAmbC.value.setRGB(...mixc(a.hemiSky, [0.5, 0.52, 0.55], 0.5)).multiplyScalar(lerp(0.2, 0.9, a.day) * (1 - 0.5 * storm));
    su.uFogC.value.setRGB(...fog);
    su.uNightS.value = a.night;
    su.uStars.value = a.stars * (1 - cloud * 0.9);
    su.uTimeS.value += dt;
    su.uWindT.value += dt * (0.4 + (w ? w.p.wind : 0.2) * 2.2);
    su.uCloud.value = cloud;
    su.uStorm.value = storm;
    su.uFlash.value = flash;
    su.uFogAmt.value = fogAmt;
    this.dome.position.copy(camera.position);

    U.uFogColor.value.setRGB(...fog);
    U.uMist.value = clamp(0.2 + 0.28 * a.golden + 0.12 * (1 - a.day) + 0.3 * fogAmt - 0.15 * dust, 0, 0.75); // v5 mountain mist band
    U.uFogDensity.value = this.fogBase * lerp(1.25, 1.0, a.day) * (1 + fogAmt * 7 + storm * 1.2 + (w ? w.rainAmt : 0) * 1.5 + (w ? w.snowAmt : 0) * 2.5);
    U.uSunColor.value.setRGB(...a.sunCol).multiplyScalar(sunDim);
    U.uSunDir.value.copy(a.sunDir);
    U.uNight.value = a.night;
    U.uLightning.value = flash;
    const m = camera.matrixWorldInverse;
    U.uSunDirV.value.copy(a.sunDir).transformDirection(m);
    U.uUpV.value.set(0, 1, 0).transformDirection(m);
    U.uCamPos.value.copy(camera.position);

    // lights: sun by day, moonlight (scaled by phase) by night
    const moonLit = 0.5 - 0.5 * Math.cos(this.moonPhase * Math.PI * 2);
    const moonI = (0.08 + 0.2 * moonLit) * a.night * (1 - cloud * 0.7);
    // v4: the one directional light blends continuously from the sun to the
    // moon (direction, colour, intensity) through twilight, when both are
    // faint, so shadows and shading never jump. Below the horizon the moon's
    // light comes from a high sky direction that also blends in smoothly.
    const T = this._lt || (this._lt = { md: new THREE.Vector3(), fake: new THREE.Vector3(), dir: new THREE.Vector3(), c0: new THREE.Color(), c1: new THREE.Color() });
    T.fake.set(-a.sunDir.x, Math.abs(a.sunDir.y) * 0.8 + 0.25, -a.sunDir.z).normalize();
    const slerpTo = (out, a0, b0, t) => {
      const d = clamp(a0.dot(b0), -1, 1), ang = Math.acos(d);
      if (ang < 1e-4) return out.copy(b0);
      const s0 = Math.sin((1 - t) * ang) / Math.sin(ang), s1 = Math.sin(t * ang) / Math.sin(ang);
      return out.copy(a0).multiplyScalar(s0).addScaledVector(b0, s1).normalize();
    };
    slerpTo(T.md, T.fake, md, smoothstep(-0.1, 0.4, md.y)); // moonrise/moonset: great-circle blend over ~1.7 game hours
    // direction + colour weight follows the sun's elevation over ~75 game
    // minutes (not the intensity ratio, which flips within a few minutes at
    // sunrise/sunset), along a great-circle path through a raised midpoint so
    // nearly opposite sun/moon directions never pass through zero.
    const ws = smoothstep(-0.25, 0.08, a.elev);
    if (!T.sd) { T.sd = new THREE.Vector3(); T.mid = new THREE.Vector3(); T.up = new THREE.Vector3(0, 1, 0); }
    T.sd.copy(a.sunDir); if (T.sd.y < 0.06) { T.sd.y = 0.06; T.sd.normalize(); } // never light from below the ground
    const opp = Math.max(0, -T.md.dot(T.sd));
    T.mid.copy(T.md).add(T.sd).addScaledVector(T.up, 0.25 + 2 * opp).normalize();
    const lightDir = ws < 0.5 ? slerpTo(T.dir, T.md, T.mid, ws * 2) : slerpTo(T.dir, T.mid, T.sd, ws * 2 - 1);
    this.lightDir = lightDir;
    this.sun.color.copy(T.c0.setRGB(0.55, 0.65, 1.0).lerp(T.c1.setRGB(...a.sunCol), ws));
    this.sun.intensity = a.sunI + moonI + flash * 2.5;
    this.sun.shadow.radius = 1.6 + 2.4 * a.golden; // v5: softer PCF penumbra when the sun is low
    // overcast skies soften shadows (less direct light, more diffuse)
    this.sun.shadow.intensity = clamp(1 - 0.55 * smoothstep(0.45, 1.0, cloud) - 0.3 * fogAmt, 0.25, 1);
    this.sun.position.copy(focus).addScaledVector(lightDir, 150);
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();
    this.hemi.color.setRGB(...a.hemiSky);
    this.hemi.groundColor.setRGB(...a.hemiGround);
    this.hemi.intensity = a.hemiI;

    this.ring.position.set(camera.position.x, 0, camera.position.z);
    const ru = this.ringU;
    ru.uBaseH.value = baseH;
    ru.uSunW.value.copy(lightDir);
    ru.uSunC.value.copy(this.sun.color).multiplyScalar(this.sun.intensity * 0.35);
    ru.uHemi.value.setRGB(...a.hemiSky).multiplyScalar(a.hemiI * 0.5);
    ru.uSnowCoverR.value = w ? w.snowCover : 0;

    this.water.position.x = camera.position.x; this.water.position.z = camera.position.z;
    this.water.visible = lakeW > 0.02 || baseH < 10;
    const wv = this.waterU;
    wv.uZen.value.setRGB(...a.zenith).lerp(new THREE.Color(...fog), cloud * 0.7);
    wv.uHor.value.setRGB(...fog);
    wv.uSunW.value.copy(lightDir); wv.uSunC.value.copy(this.sun.color).multiplyScalar(this.sun.intensity * 0.5 * (1 - cloud * 0.8));
    wv.uTimeS.value = su.uTimeS.value;
    wv.uRainW.value = w ? w.rainAmt : 0;
    wv.uNightW.value = a.night;

    // environment map refresh when light or weather changed noticeably
    this.envT -= dt;
    // small steps (every 5 game minutes / weather twentieths) keep reflections
    // and ambient changing gradually instead of in visible jumps
    const key = [Math.round(hour * 12), Math.round(cloud * 20), Math.round(storm * 10), Math.round(fogAmt * 12), bf.join()].join('|');
    // continuous sky brightness; between refreshes the env map is scaled by
    // (now / at refresh) so image-based light changes smoothly instead of in
    // a step every refresh (v4)
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const skyL = (lum(a.zenith) * 0.45 + lum(a.horizon) * 0.4 + lum(fog) * 0.15) * (1 - 0.35 * storm) + 1e-4;
    this.skyL = skyL;
    if (key !== this.envKey && this.envT <= 0) { this.envKey = key; this.envT = 1.0; this.refreshEnv(); this.envL = skyL; }
    this.scene.environmentIntensity = clamp(skyL / (this.envL || skyL), 0.05, 20);
  }

  refreshEnv() {
    const old = this.envRT;
    for (const k of Object.keys(this.skyU)) if (k !== 'uCloudQ') this.envU[k] = this.skyU[k];
    this.envDome.material.uniforms = this.envU;
    this.envDome.position.set(0, 0, 0);
    this.envRT = this.pmrem.fromScene(this.envScene, 0.03, 0.1, 2000, { size: this.envSize || 128 });
    this.scene.environment = this.envRT.texture;
    if (old) old.dispose();
  }

  // planar reflection for the water (High / Ultra). hide: objects to skip.
  renderReflection(renderer, scene, camera, hide) {
    const R = this.reflect;
    this.waterU.uReflect.value = 0;
    if (!R.enabled || !this.water.visible) return;
    const level = U.uWaterLevel.value;
    if (camera.position.y < level + 0.2) return;
    const T = this._rT || (this._rT = { s: new THREE.Vector2(), n: new THREE.Vector3(0, 1, 0), pp: new THREE.Vector3(), cp: new THREE.Vector3(), v: new THREE.Vector3(), rot: new THREE.Matrix4(), look: new THREE.Vector3(), tg: new THREE.Vector3(), vis: [] });
    const size = renderer.getDrawingBufferSize(T.s);
    // v5.1: sized from CSS pixels (<= 1.25 px each), not the drawing buffer: at 2-3x DPR a full-scale
    // water reflection would cost more than the frame it is in, and it is a soft image anyway
    const kd = R.scale * Math.min(1, 1.25 / Math.max(1e-3, renderer.getPixelRatio()));
    const w = Math.max(64, Math.floor(size.x * kd)), h = Math.max(64, Math.floor(size.y * kd));
    if (!R.rt || R.rt.width !== w || R.rt.height !== h) {
      if (R.rt) R.rt.dispose();
      R.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    }
    const cam = R.cam;
    const n = T.n;
    const planePos = T.pp.set(camera.position.x, level, camera.position.z);
    const camPos = camera.getWorldPosition(T.cp);
    const view = T.v.subVectors(planePos, camPos).reflect(n).negate().add(planePos);
    const rot = T.rot.extractRotation(camera.matrixWorld);
    const look = T.look.set(0, 0, -1).applyMatrix4(rot).add(camPos);
    const target = T.tg.subVectors(planePos, look).reflect(n).negate().add(planePos);
    cam.position.copy(view);
    cam.up.set(0, 1, 0).applyMatrix4(rot).reflect(n);
    cam.lookAt(target);
    cam.near = camera.near; cam.far = camera.far;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    cam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    const tm = this.waterU.uTexMat.value;
    tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    tm.multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    R.plane.set(n, -level + 0.05);
    const vis = T.vis; vis.length = 0;
    for (const o of hide) { vis.push(o.visible); o.visible = false; }
    this.water.visible = false;
    const prevClip = renderer.clippingPlanes, prevT = renderer.getRenderTarget(), sh = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.clippingPlanes = R.planes || (R.planes = [R.plane]);
    renderer.setRenderTarget(R.rt);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevT);
    renderer.clippingPlanes = prevClip;
    renderer.shadowMap.autoUpdate = sh;
    this.water.visible = true;
    hide.forEach((o, i) => { o.visible = vis[i]; });
    this.waterU.tReflect.value = R.rt.texture;
    this.waterU.uReflect.value = 1;
  }
}
