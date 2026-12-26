// GPU grass: a camera-following field of instanced blade clumps. Heights and a
// grass mask (no grass on roads, rock, sand, snow or under water) come from a
// small top-down render of the terrain + road meshes into a packed RGBA8
// target, so blades sit exactly on the carved ground. Blades sway with the
// wind, bend away from the car and are fogged like everything else.
import * as THREE from '../../vendor/three.module.min.js';
import { U, NOISE_GLSL, FOG_PARS } from './shaders.js';

const HEIGHT_RANGE = 256; // metres represented around the map centre height

const MAP_VERT = /* glsl */ `
attribute vec3 aMisc;
varying vec3 vC; varying vec3 vM; varying float vY; varying float vNy;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vY = w.y; vC = color; vM = aMisc; vNy = normalize(mat3(modelMatrix) * normal).y;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const MAP_FRAG = /* glsl */ `
uniform float uY0, uWaterLevel;
varying vec3 vC; varying vec3 vM; varying float vY; varying float vNy;
void main(){
  float h = clamp((vY - uY0) / ${HEIGHT_RANGE.toFixed(1)} + 0.5, 0.0, 1.0);
  float hi = floor(h * 255.0) / 255.0;
  float lo = (h - hi) * 255.0;
  float green = clamp((vC.g - max(vC.r * 0.92, vC.b * 1.4)) * 9.0, 0.0, 1.0);
  float mask = green * (1.0 - vM.z) * (1.0 - vM.y) * smoothstep(0.62, 0.8, vNy) * step(uWaterLevel + 0.35, vY);
  gl_FragColor = vec4(hi, lo, mask, 1.0);
}`;

const GRASS_VERT = /* glsl */ `
uniform sampler2D tMap; uniform vec3 uMapC; uniform float uExtent, uCell, uG, uRadius, uTime, uWind, uSnowCover;
uniform vec3 uCam; uniform vec3 uCarPos; uniform vec2 uCamDir;
attribute vec3 iData; // cell i, cell j, random
varying vec3 vCol; varying float vT; varying vec3 vViewPosition; varying vec3 vN; varying float vFade;
${NOISE_GLSL}
void main(){
  vec2 ij = iData.xy;
  vec2 camCell = floor(uCam.xz / uCell);
  vec2 wc = camCell - floor(uG * 0.5) + mod(ij - camCell, uG);
  float r1 = dhash12(wc * 1.31), r2 = dhash12(wc * 2.71 + 5.0), r3 = dhash12(wc * 0.77 + 9.0);
  vec2 xz = (wc + vec2(r1, r2)) * uCell;
  vec2 uv = (xz - uMapC.xz) / uExtent + 0.5; uv.y = 1.0 - uv.y;
  vec4 m = texture2D(tMap, uv);
  float h = (m.r + m.g / 255.0 - 0.5) * ${HEIGHT_RANGE.toFixed(1)} + uMapC.y;
  float dist = length(xz - uCam.xz);
  float patchN = vnoise(xz * 0.07);
  float mask = m.b * smoothstep(0.15, 0.45, patchN + m.b * 0.4);
  float fade = smoothstep(uRadius, uRadius * 0.45, dist) * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float s = mask * fade * (0.55 + 0.75 * r3) * (1.0 - uSnowCover * 0.6);
  // clumps well behind the camera collapse to nothing (no raster / fragment cost)
  vec2 toC = xz - uCam.xz;
  if (dist > 4.0 && dot(toC, uCamDir) < -0.45 * dist) s = 0.0;
  vT = position.y;
  // blade shape: position.x in [-1,1] across, position.y 0..1 up, z = blade index (rotation)
  float ang = r1 * 6.2832 + position.z * 1.2566;
  vec2 dir = vec2(cos(ang), sin(ang));
  float bh = fract(r2 * 7.3 + position.z * 0.37);
  float height = (0.22 + 0.42 * r2) * (0.65 + 0.5 * bh) * s;
  float width = 0.075 * (1.0 - position.y * 0.9) * s;
  vec2 boff = (vec2(fract(r1 * 13.1 + position.z * 0.71), fract(r3 * 17.3 + position.z * 0.53)) - 0.5) * 0.25;
  xz += boff;
  vec3 p = vec3(xz.x, h, xz.y);
  // wind + car push
  float ph = uTime * (1.2 + uWind * 2.0) + xz.x * 0.35 + xz.y * 0.27;
  vec2 bend = vec2(sin(ph), cos(ph * 0.8)) * (0.06 + 0.35 * uWind) + vec2(0.12, 0.05) * uWind * (0.6 + 0.4 * sin(uTime * 0.5 + xz.x * 0.02));
  vec2 away = xz - uCarPos.xz; float dc = length(away);
  bend += normalize(away + 1e-4) * smoothstep(2.4, 0.8, dc) * 0.7 * step(abs(h - uCarPos.y), 2.0);
  bend += (vec2(r2, r3) - 0.5) * 0.35; // natural lean
  float y = position.y * height;
  float k = position.y * position.y;
  p.x += -dir.y * position.x * width + bend.x * k * height;
  p.z += dir.x * position.x * width + bend.y * k * height;
  p.y += y * (1.0 - 0.25 * k * length(bend));
  vN = normalize(vec3(-dir.y, 0.6, dir.x) + vec3(bend.x, 0.0, bend.y) * 0.5);
  vec3 base = mix(vec3(0.75, 0.95, 0.55), vec3(1.15, 1.05, 0.6), smoothstep(0.55, 0.8, vnoise(xz * 0.015 + 3.0)));
  vCol = base * (0.75 + 0.5 * r3);
  vFade = fade;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vViewPosition = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const GRASS_FRAG = /* glsl */ `
uniform vec3 uGrassC, uSunC, uSunW, uHemiC; uniform float uSnowCover, uWet;
varying vec3 vCol; varying float vT; varying vec3 vN; varying float vFade;
${NOISE_GLSL}
${FOG_PARS}
varying vec3 vViewPosition;
void main(){
  vec3 alb = uGrassC * vCol * (0.7 + 0.55 * vT) * 1.6;
  alb = mix(alb, vec3(0.85, 0.88, 0.92), uSnowCover * smoothstep(0.5, 1.0, vT) * 0.8);
  vec3 n = normalize(vN);
  float lam = abs(dot(n, uSunW)) * 0.6 + 0.4 * max(uSunW.y, 0.0);
  float ao = 0.62 + 0.38 * vT;
  vec3 col = alb * (uSunC * lam + uHemiC) * ao;
  // translucency against the sun
  vec3 vd = normalize(-vViewPosition);
  col += alb * uSunC * pow(max(dot(vd, uSunDirV), 0.0), 4.0) * 0.6 * vT;
  col *= 1.0 - uWet * 0.2;
  col = atmosphere(col, vViewPosition);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Grass {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.mesh = null;
    this.count = 0;
    this.radius = 45;
    this.mapSize = 192;
    this.center = new THREE.Vector3(1e9, 0, 1e9);
    this.mapCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
    this.mapCam.layers.set(2);
    this.mapMat = new THREE.ShaderMaterial({ vertexShader: MAP_VERT, fragmentShader: MAP_FRAG, vertexColors: true, uniforms: { uY0: { value: 0 }, uWaterLevel: U.uWaterLevel }, side: THREE.DoubleSide });
    this.mapMat.defaultAttributeValues = { color: [0, 0, 0], aMisc: [0, 0, 1], uv: [0, 0], uv1: [0, 0] };
    this.rt = null;
    this.uniforms = {
      ...U,
      tMap: { value: null }, uMapC: { value: new THREE.Vector3() }, uExtent: { value: 90 }, uCell: { value: 0.5 }, uG: { value: 100 },
      uRadius: { value: 45 }, uCam: { value: new THREE.Vector3() }, uCarPos: { value: new THREE.Vector3() }, uCamDir: { value: new THREE.Vector2(0, 1) },
      uGrassC: { value: new THREE.Color(0.2, 0.3, 0.1) }, uSunC: { value: new THREE.Color() }, uSunW: { value: new THREE.Vector3() }, uHemiC: { value: new THREE.Color() },
    };
  }

  // density: clumps per side of the grid (0 disables)
  setQuality(G, radius) {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; }
    this.count = G * G;
    if (!G) return;
    this.radius = radius;
    const E = radius * 2;
    this.uniforms.uExtent.value = E;
    this.uniforms.uCell.value = E / G;
    this.uniforms.uG.value = G;
    this.uniforms.uRadius.value = radius;
    if (!this.rt) {
      this.rt = new THREE.WebGLRenderTarget(this.mapSize, this.mapSize, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
      this.uniforms.tMap.value = this.rt.texture;
    }
    // clump: 5 blades x 3 segments (5 triangles per blade; v2 used 7)
    const P = [], I = [];
    for (let b = 0; b < 5; b++) {
      const base = P.length / 3;
      for (let s = 0; s <= 3; s++) {
        const y = s / 3;
        if (s < 3) { P.push(-1, y, b, 1, y, b); } else P.push(0, 1, b);
      }
      for (let s = 0; s < 2; s++) { const a = base + s * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      I.push(base + 4, base + 5, base + 6);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    const data = new Float32Array(G * G * 3);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const k = (j * G + i) * 3; data[k] = i; data[k + 1] = j; data[k + 2] = Math.random(); }
    g.setAttribute('iData', new THREE.InstancedBufferAttribute(data, 3));
    g.instanceCount = G * G;
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: GRASS_VERT, fragmentShader: GRASS_FRAG, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.scene.add(this.mesh);
    this.center.set(1e9, 0, 1e9);
  }

  // re-render the height/mask map when the camera moved far enough
  updateMap(camPos, force = false) {
    if (!this.mesh) return;
    const E = this.uniforms.uExtent.value;
    const texel = E / this.mapSize;
    if (!force && Math.hypot(camPos.x - this.center.x, camPos.z - this.center.z) < E * 0.18) return;
    const cx = Math.round(camPos.x / texel) * texel, cz = Math.round(camPos.z / texel) * texel;
    this.center.set(cx, camPos.y, cz);
    const c = this.mapCam;
    c.left = -E / 2; c.right = E / 2; c.top = E / 2; c.bottom = -E / 2;
    c.position.set(cx, camPos.y + 600, cz);
    c.up.set(0, 0, -1);
    c.lookAt(cx, camPos.y - 100, cz);
    c.near = 1; c.far = 1400;
    c.updateProjectionMatrix(); c.updateMatrixWorld();
    // the camera looks down with up = -Z: screen x = +X world, screen y = -Z world
    // -> map uv: u = (x - cx)/E + 0.5, v = 0.5 - (z - cz)/E. Shader samples (z) uv with v flipped below.
    this.mapMat.uniforms.uY0.value = camPos.y;
    const r = this.renderer;
    const prevT = r.getRenderTarget(), prevO = this.scene.overrideMaterial, bg = this.scene.background;
    const sh = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    this.scene.overrideMaterial = this.mapMat;
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 1);
    r.clear();
    r.render(this.scene, c);
    r.setRenderTarget(prevT);
    this.scene.overrideMaterial = prevO;
    r.shadowMap.autoUpdate = sh;
    this.uniforms.uMapC.value.set(cx, camPos.y, cz);
    this.mapUp = true;
  }

  update(camPos, carPos, sky, grassC, cam) {
    if (!this.mesh) return;
    this.mesh.visible = true;
    const u = this.uniforms;
    if (cam) { const e = cam.matrixWorld.elements; const dx = -e[8], dz = -e[10], l = Math.hypot(dx, dz); if (l > 1e-3) u.uCamDir.value.set(dx / l, dz / l); }
    u.uCam.value.copy(camPos);
    u.uCarPos.value.copy(carPos);
    u.uGrassC.value.copy(grassC);
    u.uSunC.value.copy(sky.sun.color).multiplyScalar(sky.sun.intensity * 0.36);
    u.uSunW.value.copy(sky.lightDir || sky.sun.position).normalize();
    u.uHemiC.value.copy(sky.hemi.color).multiplyScalar(sky.hemi.intensity * 0.55);
  }
}
