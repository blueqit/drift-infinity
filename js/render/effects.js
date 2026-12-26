// Tyre smoke (instanced soft billboards) and skid marks (ring-buffer decals).
import * as THREE from '../../vendor/three.module.min.js';
import { U, FOG_PARS, NOISE_GLSL } from './shaders.js';

export class Smoke {
  constructor(scene, max = 300) {
    this.max = max;
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('uv', base.attributes.uv);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aData = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); // size, alpha, rot, seed
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iData', this.aData); g.setAttribute('iCol', this.aCol);
    g.instanceCount = 0;
    this.uniforms = { ...U, uLight: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.5, 0.5, 0.5) } };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 iPos; attribute vec4 iData; attribute vec3 iCol;
        varying vec2 vUv; varying float vA; varying float vSeed; varying vec3 vViewPosition; varying vec3 vCol;
        void main(){
          vUv = uv; vA = iData.y; vSeed = iData.w; vCol = iCol;
          vec4 mv = viewMatrix * vec4(iPos, 1.0);
          float c = cos(iData.z), s = sin(iData.z);
          vec2 q = mat2(c, -s, s, c) * position.xy * iData.x;
          mv.xy += q;
          vViewPosition = mv.xyz;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uLight, uAmb; uniform float uTime;
        varying vec2 vUv; varying float vA; varying float vSeed; varying vec3 vCol;
        ${NOISE_GLSL}
        ${FOG_PARS}
        varying vec3 vViewPosition;
        void main(){
          vec2 p = vUv - 0.5;
          float r = length(p) * 2.0;
          float n = fbm3(vUv * 3.0 + vSeed * 17.0 + uTime * 0.15);
          float a = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.6) * vA;
          if (a < 0.004) discard;
          vec3 col = vCol * (uAmb + uLight * (0.55 + 0.45 * (1.0 - vUv.y)));
          col = atmosphere(col, vViewPosition);
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
    this.p = [];
    this.enabled = true;
  }
  setMax(n) { this.limit = Math.min(n, this.max); }
  emit(x, y, z, vx, vy, vz, size, alpha, col) {
    if (!this.enabled) return;
    if (this.p.length >= (this.limit || this.max)) this.p.shift();
    this.p.push({ x, y, z, vx, vy, vz, age: 0, life: 2.2 + Math.random() * 1.6, size, alpha, rot: Math.random() * 6.28, seed: Math.random(), col });
  }
  update(dt, light, amb) {
    this.uniforms.uLight.value.copy(light);
    this.uniforms.uAmb.value.copy(amb);
    const ps = this.p;
    let n = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      const drag = Math.exp(-1.6 * dt);
      p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag + 0.55 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const t = p.age / p.life;
      ps[n++] = p;
    }
    ps.length = n;
    const pa = this.aPos.array, da = this.aData.array, ca = this.aCol.array;
    for (let i = 0; i < n; i++) {
      const p = ps[i];
      const t = p.age / p.life;
      pa[i * 3] = p.x; pa[i * 3 + 1] = p.y; pa[i * 3 + 2] = p.z;
      da[i * 4] = p.size * (0.6 + 3.2 * Math.sqrt(t));
      da[i * 4 + 1] = p.alpha * Math.min(1, p.age * 8) * Math.pow(1 - t, 1.6);
      da[i * 4 + 2] = p.rot + t * 0.8;
      da[i * 4 + 3] = p.seed;
      ca[i * 3] = p.col[0]; ca[i * 3 + 1] = p.col[1]; ca[i * 3 + 2] = p.col[2];
    }
    this.mesh.geometry.instanceCount = n;
    this.aPos.needsUpdate = true; this.aData.needsUpdate = true; this.aCol.needsUpdate = true;
  }
  clear() { this.p.length = 0; this.mesh.geometry.instanceCount = 0; }
}

export class SkidMarks {
  constructor(scene, max = 3000, color = [0.012, 0.012, 0.012], opacity = 0.85) {
    this.max = max;
    const pos = new Float32Array(max * 4 * 3);
    const alpha = new Float32Array(max * 4);
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) {
      const v = i * 4;
      idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6);
    }
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.alpha = new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('aAlpha', this.alpha);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...U, uSkidC: { value: new THREE.Color(...color) }, uSkidO: { value: opacity } },
      vertexShader: `attribute float aAlpha; varying float vA; varying vec3 vViewPosition; void main(){ vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); vViewPosition = mv.xyz; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uSkidC; uniform float uSkidO; varying float vA; ${FOG_PARS} varying vec3 vViewPosition;
        void main(){ vec3 c = atmosphere(uSkidC, vViewPosition); gl_FragColor = vec4(c, vA * uSkidO);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.head = 0;
    this.count = 0;
    this.last = [null, null, null, null];
  }
  // add a mark segment for wheel i from its last point to (x,y,z); lateral (lx,lz) unit
  add(i, x, y, z, lx, lz, w, a) {
    const L = this.last[i];
    if (!L || a <= 0) { this.last[i] = a > 0 ? { x, y, z, lx, lz, a } : null; return; }
    const dx = x - L.x, dz = z - L.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < 0.09) return; // segment length >= 0.3 m
    if (d2 > 25) { this.last[i] = { x, y, z, lx, lz, a }; return; }
    const k = this.head;
    const p = this.pos.array, al = this.alpha.array;
    const hw = w / 2;
    const set = (v, X, Y, Z, A) => { p[v * 3] = X; p[v * 3 + 1] = Y; p[v * 3 + 2] = Z; al[v] = A; };
    set(k * 4, L.x - L.lx * hw, L.y, L.z - L.lz * hw, L.a);
    set(k * 4 + 1, L.x + L.lx * hw, L.y, L.z + L.lz * hw, L.a);
    set(k * 4 + 2, x - lx * hw, y, z - lz * hw, a);
    set(k * 4 + 3, x + lx * hw, y, z + lz * hw, a);
    this.pos.addUpdateRange(k * 12, 12); this.alpha.addUpdateRange(k * 4, 4);
    this.pos.needsUpdate = true; this.alpha.needsUpdate = true;
    this.head = (this.head + 1) % this.max;
    this.count = Math.min(this.count + 1, this.max);
    this.mesh.geometry.setDrawRange(0, this.count * 6);
    this.last[i] = { x, y, z, lx, lz, a };
  }
  break(i) { this.last[i] = null; }
  clear() {
    this.alpha.array.fill(0); this.alpha.needsUpdate = true; this.count = 0; this.head = 0; this.last = [null, null, null, null];
    this.mesh.geometry.setDrawRange(0, 0);
  }
}

// v4: hot sparks (pooled, one instanced draw call): velocity-stretched glowing
// streaks with gravity and a bounce on the ground, cooling from white-yellow
// to deep orange. Emitted where the body scrapes guardrails / metal.
export class Sparks {
  constructor(scene, max = 320) {
    this.max = max;
    const base = new THREE.PlaneGeometry(1, 1); base.translate(0, 0.5, 0);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aVel = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aHeat = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iVel', this.aVel); g.setAttribute('iHeat', this.aHeat);
    g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec3 iPos; attribute vec3 iVel; attribute float iHeat;
        varying float vHeat; varying float vX;
        void main(){
          vHeat = iHeat; vX = position.x * 2.0;
          vec4 a = viewMatrix * vec4(iPos, 1.0);
          vec4 b = viewMatrix * vec4(iPos - iVel * (0.03 + 0.035 * iHeat), 1.0); // v4: longer streaks read at chase distance
          vec2 d = b.xy - a.xy; float L = length(d);
          vec2 dir = L > 1e-5 ? d / L : vec2(0.0, 1.0);
          vec2 perp = vec2(-dir.y, dir.x);
          vec4 mv = mix(a, b, position.y);
          float w = 0.026 + 0.03 * iHeat;
          mv.xy += perp * position.x * w * (1.0 + max(-mv.z, 0.0) * 0.004);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vHeat; varying float vX;
        void main(){
          float k = 1.0 - vX * vX;
          vec3 hot = vec3(1.0, 0.86, 0.55), warm = vec3(1.0, 0.42, 0.08), cool = vec3(0.7, 0.12, 0.02);
          vec3 c = vHeat > 0.5 ? mix(warm, hot, (vHeat - 0.5) * 2.0) : mix(cool, warm, vHeat * 2.0);
          gl_FragColor = vec4(c * (2.0 + 9.0 * vHeat * vHeat) * k, 1.0);
          #include <colorspace_fragment>
        }`,
      // DoubleSide: the streak quad is built along (perp, dir) in view space, which mirrors
      // the plane's winding, so with FrontSide every spark was back-face culled (v4 fix)
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    scene.add(this.mesh);
    this.p = [];
    this.limit = max;
    this.enabled = true;
    this.emitted = 0;
  }
  setMax(n) { this.limit = Math.max(0, Math.min(n, this.max)); }
  // floorY: ground height under the emission point (sparks bounce there)
  emit(x, y, z, vx, vy, vz, floorY) {
    if (!this.enabled || this.limit <= 0) return;
    if (this.p.length >= this.limit) this.p.shift();
    this.p.push({ x, y, z, vx, vy, vz, floorY, age: 0, life: 0.25 + Math.random() * 0.45 });
    this.emitted++;
  }
  update(dt) {
    const ps = this.p;
    let n = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      const drag = Math.exp(-0.9 * dt);
      p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag - 9.81 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < p.floorY && p.vy < 0) { p.y = p.floorY; p.vy *= -0.32; p.vx *= 0.7; p.vz *= 0.7; }
      ps[n++] = p;
    }
    ps.length = n;
    const pa = this.aPos.array, va = this.aVel.array, ha = this.aHeat.array;
    for (let i = 0; i < n; i++) {
      const p = ps[i];
      pa[i * 3] = p.x; pa[i * 3 + 1] = p.y; pa[i * 3 + 2] = p.z;
      va[i * 3] = p.vx; va[i * 3 + 1] = p.vy; va[i * 3 + 2] = p.vz;
      ha[i] = Math.pow(1 - p.age / p.life, 1.3);
    }
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    this.aPos.needsUpdate = true; this.aVel.needsUpdate = true; this.aHeat.needsUpdate = true;
  }
  get count() { return this.p.length; }
  clear() { this.p.length = 0; this.mesh.geometry.instanceCount = 0; }
}
