// Weather visuals: camera-local GPU rain streaks and snow flakes (positions
// wrap inside a box around the camera, so cost is constant), plus lightning
// bolts (jagged camera-facing ribbons) for storms.
import * as THREE from '../../vendor/three.module.min.js';

const PRECIP_VERT = /* glsl */ `
uniform vec3 uCam; uniform vec3 uBox; uniform float uTime, uSpeed, uSnow, uAmount; uniform vec3 uWindV; uniform vec3 uCarVel;
attribute vec4 iData; // xyz random offset 0..1, w random
varying vec2 vUv; varying float vA; varying float vDist;
void main(){
  vUv = position.xy * 0.5 + 0.5;
  float r = iData.w;
  if (r > uAmount) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
  float sp = uSpeed * (0.8 + 0.4 * r);
  vec3 vel = vec3(uWindV.x, -sp, uWindV.z);
  vec3 p = iData.xyz * uBox + vel * uTime;
  // snow sways
  p.x += uSnow * sin(uTime * 1.3 + r * 40.0) * 0.6;
  p.z += uSnow * cos(uTime * 1.1 + r * 33.0) * 0.6;
  p = mod(p - uCam + uBox * 0.5, uBox) + uCam - uBox * 0.5;
  // apparent velocity seen from the moving car -> streak direction
  vec3 rel = vel - uCarVel * 0.9;
  vec4 a = viewMatrix * vec4(p, 1.0);
  vec4 b = viewMatrix * vec4(p - rel * mix(0.016, 0.0, uSnow), 1.0);
  vDist = -a.z;
  vec2 d2 = b.xy - a.xy; float L = length(d2);
  vec2 dir = L > 1e-4 ? d2 / L : vec2(0.0, -1.0);
  vec2 perp = vec2(-dir.y, dir.x);
  float w = mix(0.008, 0.035 + 0.03 * r, uSnow);
  vec4 mv = mix(a, b, position.y * 0.5 + 0.5);
  if (uSnow > 0.5) { mv = a; mv.xy += position.xy * w; }
  else mv.xy += perp * position.x * w;
  vA = smoothstep(0.6, 2.0, vDist) * (1.0 - smoothstep(uBox.x * 0.35, uBox.x * 0.5, vDist));
  gl_Position = projectionMatrix * mv;
}`;
const PRECIP_FRAG = /* glsl */ `
uniform vec3 uLight; uniform float uSnow, uOpacity;
varying vec2 vUv; varying float vA; varying float vDist;
void main(){
  float a;
  if (uSnow > 0.5) { float d = length(vUv - 0.5) * 2.0; a = smoothstep(1.0, 0.3, d); }
  else { a = smoothstep(0.0, 0.5, vUv.y) * (1.0 - abs(vUv.x - 0.5) * 2.0); }
  a *= vA * uOpacity;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uLight, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

class Precip {
  constructor(scene, max, snow) {
    this.max = max;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    const d = new Float32Array(max * 4);
    for (let i = 0; i < max * 4; i++) d[i] = Math.random();
    g.setAttribute('iData', new THREE.InstancedBufferAttribute(d, 4));
    g.instanceCount = max;
    this.u = {
      uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(34, 24, 34) }, uTime: { value: 0 },
      uSpeed: { value: snow ? 1.3 : 11 }, uSnow: { value: snow ? 1 : 0 }, uAmount: { value: 0 }, uWindV: { value: new THREE.Vector3() },
      uCarVel: { value: new THREE.Vector3() }, uLight: { value: new THREE.Color(1, 1, 1) }, uOpacity: { value: snow ? 0.9 : 0.35 },
    };
    this.mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: PRECIP_VERT, fragmentShader: PRECIP_FRAG, transparent: true, depthWrite: false });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.layers.set(0);
    scene.add(this.mesh);
    if (snow) this.u.uBox.value.set(30, 18, 30);
  }
  setMax(n) { this.mesh.geometry.instanceCount = Math.min(this.max, Math.max(0, n | 0)); }
}

export class WeatherFx {
  constructor(scene) {
    this.scene = scene;
    this.rain = new Precip(scene, 12000, false);
    this.snow = new Precip(scene, 9000, true);
    this.bolts = [];
    this.boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 3.6, 5.0), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: true });
    this.quality = 1;
  }
  setQuality(particles) {
    // particles setting (0..400) -> precipitation density
    this.quality = particles / 260;
    this.rain.setMax(2500 + 9500 * Math.min(1, this.quality));
    this.snow.setMax(2000 + 7000 * Math.min(1, this.quality));
  }
  update(dt, cam, carVel, w, sky) {
    const t = (this.t = (this.t || 0) + dt);
    const wind = w.p.wind;
    const light = new THREE.Color().copy(sky.hemi.color).multiplyScalar(0.35 + sky.hemi.intensity * 0.45).add(new THREE.Color(0.25, 0.25, 0.28).multiplyScalar(1 - sky.atmos.night));
    light.addScalar(w.lightning * 1.5);
    for (const [P, amt] of [[this.rain, w.rainAmt], [this.snow, w.snowAmt]]) {
      const u = P.u;
      P.mesh.visible = amt > 0.01;
      if (!P.mesh.visible) continue;
      u.uCam.value.copy(cam.position);
      u.uTime.value = t;
      u.uAmount.value = Math.min(1, amt * 1.1);
      u.uWindV.value.set(wind * 6, 0, wind * 3.5);
      u.uCarVel.value.set(carVel[0], carVel[1], carVel[2]);
      u.uLight.value.copy(light).multiplyScalar(P === this.snow ? 1.15 : 0.75);
    }
    // lightning
    for (const e of w.events) if (e.type === 'lightning') this.spawnBolt(cam, e);
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.t += dt;
      const flick = b.t < 0.08 ? 1 : b.t < 0.14 ? 0.2 : b.t < 0.24 ? 0.9 : Math.max(0, 1 - (b.t - 0.24) * 5);
      b.mesh.material.opacity = flick;
      if (b.t > 0.5) { this.scene.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose(); this.bolts.splice(i, 1); }
    }
  }
  spawnBolt(cam, e) {
    if (e.dist > 2500) return;
    const base = new THREE.Vector3(cam.position.x + Math.cos(e.az) * e.dist, cam.position.y - 40, cam.position.z + Math.sin(e.az) * e.dist);
    const top = base.clone().add(new THREE.Vector3(0, 520, 0));
    const pts = [];
    let seed = e.seed * 1000;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed % 1000) / 1000; };
    const N = 22;
    const segs = [];
    let prev = top.clone();
    for (let i = 1; i <= N; i++) {
      const t = i / N;
      const p = top.clone().lerp(base, t).add(new THREE.Vector3((rnd() - 0.5) * 60, 0, (rnd() - 0.5) * 60));
      segs.push([prev, p, 1]);
      if (rnd() < 0.18 && i < N - 4) {
        // side branch
        let q = p.clone();
        for (let k = 0; k < 5; k++) { const n = q.clone().add(new THREE.Vector3((rnd() - 0.5) * 70, -30 - rnd() * 30, (rnd() - 0.5) * 70)); segs.push([q, n, 0.5]); q = n; }
      }
      prev = p;
    }
    const camP = cam.position;
    const P = [], I = [];
    for (const [a, b, wdt] of segs) {
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const toCam = camP.clone().sub(mid).normalize();
      const dir = b.clone().sub(a).normalize();
      const side = new THREE.Vector3().crossVectors(dir, toCam).normalize().multiplyScalar(2.2 * wdt);
      const k = P.length / 3;
      P.push(a.x - side.x, a.y - side.y, a.z - side.z, a.x + side.x, a.y + side.y, a.z + side.z, b.x - side.x, b.y - side.y, b.z - side.z, b.x + side.x, b.y + side.y, b.z + side.z);
      I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    const mesh = new THREE.Mesh(g, this.boltMat.clone());
    mesh.frustumCulled = false; mesh.renderOrder = 9;
    this.scene.add(mesh);
    this.bolts.push({ mesh, t: 0 });
  }
}
