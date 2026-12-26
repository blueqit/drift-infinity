// Tree impostors (v4). Every tree species is rendered once at load time, from
// two sides, into a small texture atlas (albedo + alpha, mip-mapped). Trees
// beyond the near band are then drawn as camera-facing quads (2 triangles
// each) in ONE instanced draw call per terrain tile for all species, instead
// of hundreds of triangles per tree in one call per species. Lighting uses a
// rounded fake normal so the crowns still shade with the sun, plus snow cover,
// wind sway, fog and the same tints as the real trees.
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial, U } from './shaders.js';
import { SPECIES } from './props.js';

export const IMP_COLS = 6; // one column per species, row 0 = front view, row 1 = side view

export class TreeImpostors {
  // treeGeos: makeTreeGeometries() result, mats: makePropMaterials() result
  constructor(renderer, treeGeos, mats, cell = 256) {
    this.renderer = renderer;
    this.cell = cell;
    this.frames = []; // per species {fw, fh}
    this.rt = null;
    this.build(treeGeos, mats);
    this.geometry = this.makeQuad();
    this.material = this.makeMaterial();
  }

  build(treeGeos, mats) {
    const r = this.renderer, cw = this.cell, ch = cw * 2;
    // rows are separated by a transparent gap (and one above the top row) so
    // the small mip levels never bleed one view's trunk into the other's crown
    const gap = ch / 4;
    const W = cw * IMP_COLS, H = ch * 2 + gap * 2;
    this.layout = { ch, gap, H };
    const rt = new THREE.WebGLRenderTarget(W, H, {
      depthBuffer: true, generateMipmaps: true, samples: 0,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
    });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    rt.texture.anisotropy = 4;
    const scene = new THREE.Scene();
    // ambient of PI gives albedo out of the lambert BRDF (no sun, no env map)
    scene.add(new THREE.AmbientLight(0xffffff, Math.PI));
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    // the patched materials read global uniforms: neutralise fog, snow and sun glow
    const save = { fog: U.uFogDensity.value, snow: U.uSnowCover.value, sun: U.uSunColor.value.clone(), night: U.uNight.value, wind: U.uWind.value };
    U.uFogDensity.value = 0; U.uSnowCover.value = 0; U.uSunColor.value.setRGB(0, 0, 0); U.uNight.value = 0;
    const prevT = r.getRenderTarget(), tm = r.toneMapping, cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha();
    const prevVP = new THREE.Vector4(); r.getViewport(prevVP);
    const sciss = r.getScissorTest();
    r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(rt);
    // background = typical foliage colour with zero alpha so mip levels fade to
    // green instead of black halos
    r.setClearColor(new THREE.Color(0.06, 0.1, 0.05), 0);
    r.setScissorTest(false);
    r.clear(true, true, true);
    r.setScissorTest(true);
    for (let s = 0; s < SPECIES.length && s < IMP_COLS; s++) {
      const g = treeGeos.hq[s];
      const meshes = [];
      if (g.leaves) {
        meshes.push(new THREE.Mesh(g.bark, SPECIES[s].bark === 'birch' ? mats.birch : mats.bark));
        meshes.push(new THREE.Mesh(g.leaves, mats.leaves));
      } else meshes.push(new THREE.Mesh(g.solid || treeGeos.lq[s], mats.foliage));
      const box = new THREE.Box3();
      for (const m of meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); }
      const ext = Math.max(Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.z), Math.abs(box.max.z)) * 2 * 1.04;
      const hgt = box.max.y * 1.02;
      const fw = Math.max(ext, hgt / 2) * 1.1, fh = fw * 2; // margin keeps the crown off the cell sides
      this.frames[s] = { fw, fh };
      for (const m of meshes) scene.add(m);
      for (let view = 0; view < 2; view++) {
        cam.left = -fw / 2; cam.right = fw / 2; cam.bottom = 0; cam.top = fh;
        const a = view * Math.PI / 2;
        cam.position.set(Math.sin(a) * 60, 0, Math.cos(a) * 60);
        cam.lookAt(0, 0, 0);
        cam.updateProjectionMatrix(); cam.updateMatrixWorld();
        // GL viewport origin is bottom-left: row 0 (front) at the bottom
        r.setViewport(s * cw, view * (ch + gap), cw, ch);
        r.setScissor(s * cw, view * (ch + gap), cw, ch);
        r.render(scene, cam);
      }
      for (const m of meshes) scene.remove(m);
    }
    r.setScissorTest(sciss);
    r.setRenderTarget(prevT);
    r.setViewport(prevVP);
    r.toneMapping = tm;
    r.setClearColor(cc, ca);
    U.uFogDensity.value = save.fog; U.uSnowCover.value = save.snow; U.uSunColor.value.copy(save.sun); U.uNight.value = save.night;
    this.rt = rt;
  }

  // unit quad: x in [-0.5, 0.5], y in [0, 1]
  makeQuad() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  }

  makeMaterial() {
    const tImp = { value: this.rt.texture };
    const billboard = /* glsl */ `
      vec3 impC = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
      vec3 impD = impC - cameraPosition; impD.y = 0.0;
      impD /= max(length(impD), 1e-3);
      vec3 impR = vec3(-impD.z, 0.0, impD.x);
    `;
    const mat = patchMaterial(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide }), {
      uniforms: { tImp },
      worldVarying: true, tex: true,
      vertexPars: 'attribute vec2 aImp; varying vec2 vImpUv; varying float vImpY; uniform float uWind;',
      vertexReplace: [['#include <beginnormal_vertex>', `
        #ifdef USE_INSTANCING
        ${billboard}
        // rounded crown: normal leans out to the side of the quad and upward
        vec3 objectNormal = normalize(-impD * 0.75 + impR * position.x * 1.6 + vec3(0.0, 0.45, 0.0));
        #else
        vec3 objectNormal = vec3(normal);
        #endif
        #ifdef USE_TANGENT
        vec3 objectTangent = vec3(tangent.xyz);
        #endif
      `]],
      vertexMain: `
        #ifdef USE_INSTANCING
        transformed = impR * position.x + vec3(0.0, position.y, 0.0);
        // gentle sway of the crown with the wind
        float ph = uTime * (1.1 + uWind * 1.6) + impC.x * 0.21 + impC.z * 0.17;
        transformed += impR * sin(ph) * 0.012 * (0.25 + uWind * 1.5) * position.y * position.y;
        float cellU = aImp.y > 0.5 ? 1.0 - uv.x : uv.x;
        float row = mod(aImp.x, 2.0);
        float col = floor(aImp.x / 2.0);
        vImpUv = vec2((col + cellU) / ${IMP_COLS}.0, (row * ${(this.layout.ch + this.layout.gap).toFixed(1)} + uv.y * ${this.layout.ch.toFixed(1)}) / ${this.layout.H.toFixed(1)});
        vImpY = position.y;
        #endif
      `,
      fragPars: 'uniform sampler2D tImp; varying vec2 vImpUv; varying float vImpY;',
      colorFrag: /* glsl */ `
        vec4 ic = texture2D(tImp, vImpUv);
        // keep thin crowns solid in the smaller mip levels
        float mipK = clamp(length(fwidth(vImpUv)) * 700.0, 1.0, 2.4);
        if (ic.a * mipK < 0.5) discard;
        diffuseColor.rgb = ic.rgb * vColor.rgb;
        float snowK = uSnowCover * smoothstep(0.25, 0.9, vImpY) * (0.55 + 0.45 * vnoise(gl_FragCoord.xy * 0.35));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.96), snowK * 0.7);
      `,
      emissiveFrag: `
        float trans = pow(max(dot(normalize(-vViewPosition), uSunDirV), 0.0), 3.0) * (1.0 - uNight);
        totalEmissiveRadiance += diffuseColor.rgb * uSunColor * trans * 0.35;
      `,
    }, 'impostor');
    mat.userData.impostor = true;
    return mat;
  }

  // list: [x, y, z, scale, yaw, biome, species, tint r, g, b] relative to (x0, z0)
  makeInstances(list, x0, z0) {
    const n = list.length;
    const im = new THREE.InstancedMesh(this.geometry.clone(), this.material, n);
    const aImp = new Float32Array(n * 2);
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), col = new THREE.Color();
    for (let k = 0; k < n; k++) {
      const t = list[k];
      const fr = this.frames[t[6]];
      const s = t[3];
      p.set(t[0] - x0, t[1], t[2] - z0);
      sc.set(fr.fw * s, fr.fh * s, fr.fw * s);
      m4.compose(p, q, sc);
      im.setMatrixAt(k, m4);
      col.setRGB(t[7], t[8], t[9]);
      im.setColorAt(k, col);
      const h = (t[4] * 0.159) % 1;
      aImp[k * 2] = t[6] * 2 + (h < 0.5 ? 0 : 1);
      aImp[k * 2 + 1] = ((t[4] * 7.31) % 1) < 0.5 ? 0 : 1;
    }
    im.geometry.setAttribute('aImp', new THREE.InstancedBufferAttribute(aImp, 2));
    im.position.set(x0, 0, z0);
    im.castShadow = false; im.receiveShadow = false;
    im.userData.noShadow = true;
    im.computeBoundingSphere();
    return im;
  }

  dispose() { if (this.rt) this.rt.dispose(); this.geometry.dispose(); this.material.dispose(); }
}
