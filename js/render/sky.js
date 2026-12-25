// Sky dome (time-of-day, sun, moon, stars, clouds), lights, environment map,
// distant mountain ring and sea plane.
import * as THREE from '../../vendor/three.module.min.js';
import { U, NOISE_GLSL, FOG_PARS } from './shaders.js';
import { clamp, lerp, smoothstep } from '../util.js';

const v3 = (a) => new THREE.Color(a[0], a[1], a[2]);
const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export const TOD_PRESETS = { dawn: 6.75, day: 13.0, sunset: 17.35, night: 23.0 };

// Atmosphere parameters as a function of the hour of day
export function atmosAt(hour) {
  const t = ((hour - 6) / 12) * Math.PI;
  const elev = Math.sin(t) * 1.08; // radians-ish
  const az = t + 0.6;
  const e = elev * 57.3; // degrees
  const day = smoothstep(-4, 18, e);
  const golden = smoothstep(-6, 2, e) * (1 - smoothstep(4, 22, e));
  const night = 1 - smoothstep(-10, 0, e);
  const sunDir = new THREE.Vector3(Math.cos(az) * Math.cos(Math.max(elev, -0.3)), Math.sin(elev), Math.sin(az) * Math.cos(Math.max(elev, -0.3))).normalize();
  let zenith = mixc([0.01, 0.014, 0.035], [0.13, 0.3, 0.68], day);
  zenith = mixc(zenith, [0.2, 0.22, 0.42], golden * 0.5);
  let horizon = mixc([0.03, 0.04, 0.075], [0.62, 0.74, 0.88], day);
  horizon = mixc(horizon, [1.0, 0.5, 0.26], golden * 0.85);
  let sunCol = mixc([1.0, 0.45, 0.2], [1.0, 0.95, 0.88], smoothstep(2, 30, e));
  const sunI = 3.4 * smoothstep(-3, 10, e);
  // moonlight when the sun is down
  const moonI = 0.22 * night;
  const fog = mixc(mixc([0.035, 0.045, 0.08], [0.66, 0.74, 0.84], day), [0.92, 0.58, 0.38], golden * 0.7);
  return {
    hour, elev, sunDir, zenith, horizon, sunCol, sunI, moonI, night, golden, day, fog,
    hemiSky: mixc([0.05, 0.07, 0.14], [0.55, 0.68, 0.9], day),
    hemiGround: mixc([0.02, 0.02, 0.03], [0.32, 0.28, 0.22], day),
    hemiI: lerp(0.35, 1.25, day),
    exposure: lerp(1.6, 1.0, day),
    stars: night,
  };
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }
`;
const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith, uHorizon, uSunCol, uSunDir2, uFogC; uniform float uNightS, uStars, uTimeS, uCloud, uGolden;
varying vec3 vDir;
${NOISE_GLSL}
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.42));
  // ground side of the dome
  col = mix(col, uFogC * 0.8, smoothstep(0.0, -0.08, h));
  float s = max(dot(d, uSunDir2), 0.0);
  // sun disk + mie glow
  col += uSunCol * (pow(s, 900.0) * 40.0 + pow(s, 24.0) * 0.35 + pow(s, 4.0) * 0.12 * uGolden) * (1.0 - uNightS * 0.95);
  // moon (opposite the sun)
  vec3 moonDir = normalize(vec3(-uSunDir2.x, abs(uSunDir2.y) * 0.8 + 0.25, -uSunDir2.z));
  float md = max(dot(d, moonDir), 0.0);
  col += vec3(0.85, 0.9, 1.0) * (smoothstep(0.9996, 0.9998, md) * 3.0 + pow(md, 60.0) * 0.08) * uNightS;
  // stars (point-like, on a 3D cell grid)
  if (uStars > 0.01 && h > 0.0) {
    vec3 sp = d * 260.0;
    vec3 cell = floor(sp);
    vec3 fr = fract(sp) - 0.5;
    float st = dhash12(cell.xy + cell.z * 17.13);
    float dd = length(fr);
    float star = step(0.993, st) * smoothstep(0.16, 0.02, dd) * (0.5 + 0.5 * fract(st * 913.7));
    float tw = 0.7 + 0.3 * sin(uTimeS * 2.5 + st * 60.0);
    col += vec3(0.9, 0.95, 1.0) * star * tw * uStars * smoothstep(0.02, 0.3, h) * 2.2;
  }
  // clouds (planar projection)
  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.12) * 1.6 + vec2(uTimeS * 0.004, uTimeS * 0.0015);
    float n = fbm5(uv * 1.3);
    float c = smoothstep(0.52 - uCloud * 0.25, 0.85, n) * smoothstep(0.0, 0.18, h);
    float lit = 0.6 + 0.4 * smoothstep(0.3, 0.9, fbm3(uv * 2.6 + 3.0));
    vec3 cc = mix(uHorizon * 1.05, vec3(1.0), 0.55 * (1.0 - uNightS)) * lit + uSunCol * pow(s, 6.0) * 0.6 * (1.0 - uNightS);
    cc = mix(cc, uHorizon * 0.3, uNightS * 0.85);
    col = mix(col, cc, c * 0.85);
  }
  // horizon haze matches the fog colour
  col = mix(col, uFogC, (1.0 - smoothstep(0.0, 0.16, abs(h))) * 0.75);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const RING_VERT = /* glsl */ `
uniform float uBaseH, uInner; varying vec3 vViewPosition; varying float vH; varying vec3 vN; varying float vR;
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
  float h = uBaseH + ramp * (mtn(p) * 620.0 - 120.0);
  float e = 30.0 / 2600.0;
  float hx = uBaseH + ramp * (mtn(p + vec2(e, 0.0)) * 620.0 - 120.0);
  float hz = uBaseH + ramp * (mtn(p + vec2(0.0, e)) * 620.0 - 120.0);
  vN = normalize(vec3(h - hx, 30.0, h - hz));
  wp.y = h; vH = h; vR = r;
  vec4 mv = viewMatrix * wp;
  vViewPosition = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;
const RING_FRAG = /* glsl */ `
uniform vec3 uSunW, uSunC, uHemi, uRockC, uGrassC; uniform float uSnow;
varying float vH; varying vec3 vN; varying float vR;
${FOG_PARS}
varying vec3 vViewPosition;
void main(){
  float lam = max(dot(vN, uSunW), 0.0);
  vec3 base = mix(uGrassC, uRockC, smoothstep(40.0, 200.0, vH));
  base = mix(base, vec3(0.82, 0.85, 0.9), smoothstep(360.0, 460.0, vH + vN.y * 50.0) * uSnow * smoothstep(0.55, 0.8, vN.y));
  vec3 col = base * (uSunC * lam * 0.9 + uHemi * 0.45);
  col = atmosphereK(col, vViewPosition, 0.38);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SEA_FRAG = /* glsl */ `
uniform vec3 uZen, uHor, uSunW, uSunC; uniform float uTimeS;
varying vec3 vW;
${NOISE_GLSL}
${FOG_PARS}
varying vec3 vViewPosition;
void main(){
  vec2 p = vW.xz;
  float e = 0.6;
  float h0 = fbm3(p * 0.08 + uTimeS * 0.05) + 0.5 * vnoise(p * 0.5 - uTimeS * 0.3);
  float hx = fbm3((p + vec2(e, 0.0)) * 0.08 + uTimeS * 0.05) + 0.5 * vnoise((p + vec2(e, 0.0)) * 0.5 - uTimeS * 0.3);
  float hz = fbm3((p + vec2(0.0, e)) * 0.08 + uTimeS * 0.05) + 0.5 * vnoise((p + vec2(0.0, e)) * 0.5 - uTimeS * 0.3);
  vec3 n = normalize(vec3(h0 - hx, e * 2.5, h0 - hz));
  vec3 v = normalize(cameraPosition - vW);
  float fr = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 r = reflect(-v, n);
  vec3 sky = mix(uHor, uZen, pow(clamp(r.y, 0.0, 1.0), 0.5));
  vec3 deep = vec3(0.01, 0.06, 0.09) * (0.3 + uSunC.g * 0.25);
  float spec = pow(max(dot(r, uSunW), 0.0), 400.0) * 8.0;
  vec3 col = mix(deep, sky, fr) + uSunC * spec;
  col = atmosphere(col, vViewPosition);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class Sky {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.skyU = {
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
      uSunCol: { value: new THREE.Color() }, uSunDir2: { value: new THREE.Vector3(0, 1, 0) },
      uFogC: { value: new THREE.Color() }, uNightS: { value: 0 }, uStars: { value: 0 },
      uTimeS: { value: 0 }, uCloud: { value: 0.5 }, uGolden: { value: 0 },
    };
    const skyMat = new THREE.ShaderMaterial({ uniforms: this.skyU, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), skyMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);

    // lights
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    const sc = this.sun.shadow.camera;
    sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 400;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xaaccff, 0x443322, 1);
    scene.add(this.hemi);

    // distant mountains ring
    this.ringU = {
      ...U,
      uBaseH: { value: 20 }, uInner: { value: 800 },
      uSunW: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Color() }, uHemi: { value: new THREE.Color() },
      uRockC: { value: new THREE.Color(0.32, 0.31, 0.32) }, uGrassC: { value: new THREE.Color(0.18, 0.24, 0.14) }, uSnow: { value: 1 },
    };
    const ringGeo = new THREE.RingGeometry(700, 9000, 320, 48);
    ringGeo.rotateX(-Math.PI / 2);
    // push rings outward non-linearly for more detail near
    const pa = ringGeo.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), z = pa.getZ(i);
      const r = Math.hypot(x, z);
      const t = (r - 700) / 8300;
      const r2 = 700 + 8300 * t * t;
      pa.setXYZ(i, (x / r) * r2, 0, (z / r) * r2);
    }
    this.ringGeo = ringGeo;
    this.ring = new THREE.Mesh(ringGeo, new THREE.ShaderMaterial({ uniforms: this.ringU, vertexShader: RING_VERT, fragmentShader: RING_FRAG }));
    this.ring.frustumCulled = false;
    this.ring.renderOrder = -5;
    scene.add(this.ring);

    // sea
    this.seaU = { ...U, uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunW: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Color() }, uTimeS: { value: 0 } };
    const seaMat = new THREE.ShaderMaterial({
      uniforms: this.seaU,
      vertexShader: `varying vec3 vW; varying vec3 vViewPosition; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vViewPosition = mv.xyz; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: SEA_FRAG,
    });
    const seaGeo = new THREE.PlaneGeometry(24000, 24000, 1, 1);
    seaGeo.rotateX(-Math.PI / 2);
    this.sea = new THREE.Mesh(seaGeo, seaMat);
    this.sea.position.y = -0.3;
    this.sea.frustumCulled = false;
    scene.add(this.sea);

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(this.dome.geometry, skyMat);
    this.envScene.add(this.envDome);
    this.envRT = null;
    this.lastEnvHour = -99;
    this.atmos = atmosAt(13);
    this.biomeFog = [0.7, 0.75, 0.8];
    this.fogBase = 0.0011;
  }

  setDrawDistance(d) {
    this.ringU.uInner.value = d * 0.92;
    this.fogBase = 1.25 / Math.max(400, d);
    const s = (d * 0.86) / 700;
    this.ring.scale.set(s, 1, s);
    // keep the outer radius fixed (scale shrinks inner and outer); fine for our ranges
  }

  update(hour, camera, focus, biomeFog, coastW, baseH, dt) {
    const a = atmosAt(hour);
    this.atmos = a;
    const su = this.skyU;
    // biome tint of the fog / horizon
    const bf = biomeFog || [0.7, 0.75, 0.8];
    const tint = [bf[0] / 0.7, bf[1] / 0.75, bf[2] / 0.82];
    const fog = [a.fog[0] * lerp(1, tint[0], a.day * 0.6), a.fog[1] * lerp(1, tint[1], a.day * 0.6), a.fog[2] * lerp(1, tint[2], a.day * 0.6)];
    su.uZenith.value.setRGB(...a.zenith);
    su.uHorizon.value.setRGB(...a.horizon);
    su.uSunCol.value.setRGB(...a.sunCol);
    su.uSunDir2.value.copy(a.sunDir);
    su.uFogC.value.setRGB(...fog);
    su.uNightS.value = a.night;
    su.uStars.value = a.stars;
    su.uGolden.value = a.golden;
    su.uTimeS.value += dt;
    this.dome.position.copy(camera.position);

    U.uFogColor.value.setRGB(...fog);
    U.uFogDensity.value = this.fogBase * lerp(1.25, 1.0, a.day);
    U.uSunColor.value.setRGB(...a.sunCol);
    U.uSunDir.value.copy(a.sunDir);
    U.uNight.value = a.night;
    // view-space vectors
    const m = camera.matrixWorldInverse;
    U.uSunDirV.value.copy(a.sunDir).transformDirection(m);
    U.uUpV.value.set(0, 1, 0).transformDirection(m);
    U.uCamPos.value.copy(camera.position);

    // lights: sun by day, cool moonlight by night
    const lightDir = a.sunI > 0.05 ? a.sunDir : new THREE.Vector3(-a.sunDir.x, Math.abs(a.sunDir.y) * 0.8 + 0.25, -a.sunDir.z).normalize();
    this.lightDir = lightDir;
    this.sun.color.setRGB(...(a.sunI > 0.05 ? a.sunCol : [0.55, 0.65, 1.0]));
    this.sun.intensity = Math.max(a.sunI, a.moonI);
    this.sun.position.copy(focus).addScaledVector(lightDir, 150);
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();
    this.hemi.color.setRGB(...a.hemiSky);
    this.hemi.groundColor.setRGB(...a.hemiGround);
    this.hemi.intensity = a.hemiI;

    // ring + sea
    this.ring.position.set(camera.position.x, 0, camera.position.z);
    const ru = this.ringU;
    ru.uBaseH.value = baseH;
    ru.uSunW.value.copy(lightDir);
    ru.uSunC.value.copy(this.sun.color).multiplyScalar(this.sun.intensity * 0.35);
    ru.uHemi.value.setRGB(...a.hemiSky).multiplyScalar(a.hemiI * 0.5);
    this.sea.position.x = camera.position.x; this.sea.position.z = camera.position.z;
    this.sea.visible = coastW > 0.02 || baseH < 10;
    const sv = this.seaU;
    sv.uZen.value.setRGB(...a.zenith); sv.uHor.value.setRGB(...a.horizon);
    sv.uSunW.value.copy(lightDir); sv.uSunC.value.copy(this.sun.color).multiplyScalar(this.sun.intensity * 0.5);
    sv.uTimeS.value = su.uTimeS.value;

    // environment map refresh when the light changed noticeably
    if (Math.abs(hour - this.lastEnvHour) > 0.25 || this._biomeKey !== bf.join()) {
      this.lastEnvHour = hour;
      this._biomeKey = bf.join();
      this.refreshEnv();
    }
  }

  refreshEnv() {
    const old = this.envRT;
    this.envDome.position.set(0, 0, 0);
    this.envRT = this.pmrem.fromScene(this.envScene, 0.03, 0.1, 2000);
    this.scene.environment = this.envRT.texture;
    if (old) old.dispose();
  }
}
