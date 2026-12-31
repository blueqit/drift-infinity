// Shared building blocks for the procedural vehicles: materials (shared
// between every car, only paint + lamps are per car), the superellipse body
// loft, surface probes that seat parts exactly on the body, wheels, and the
// bake step that merges a car's many small parts into one mesh per material
// (the v2 car alone cost ~200 draw calls; a baked car costs ~25).
// Body frame: +Z forward, +X left, origin at the centre of gravity.
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial } from './shaders.js';
import { lerp, smoothstep } from '../util.js';

export { lerp, smoothstep };
export const gauss = (x, c, w) => Math.exp(-Math.pow((x - c) / w, 2));

// ---------------------------------------------------------------- textures
function canvasTex(w, h, draw, opts = {}) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (opts.repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  return t;
}
function tyreTexture(label) {
  return canvasTex(1024, 128, (c) => {
    c.fillStyle = '#1a1a1b'; c.fillRect(0, 0, 1024, 128);
    c.fillStyle = '#121213'; c.fillRect(0, 40, 1024, 48);
    c.fillStyle = '#0a0a0a';
    for (let x = 0; x < 1024; x += 16) { c.fillRect(x, 44, 3, 40); c.fillRect(x + 8, 40, 2, 8); }
    c.fillRect(0, 56, 1024, 3); c.fillRect(0, 70, 1024, 3);
    c.fillStyle = '#4a4a4c'; c.font = '700 13px sans-serif';
    for (let k = 0; k < 4; k++) { c.fillText(label, k * 256 + 30, 20); c.fillText('INFINITY DRIFT', k * 256 + 50, 118); }
  }, { repeat: true });
}
function discTexture() {
  return canvasTex(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 30, 128, 128, 128);
    g.addColorStop(0, '#3a3a3c'); g.addColorStop(0.45, '#8d8e90'); g.addColorStop(1, '#6d6e70');
    c.fillStyle = g; c.fillRect(0, 0, 256, 256);
    c.strokeStyle = 'rgba(40,40,40,0.35)';
    for (let r = 60; r < 128; r += 3) { c.beginPath(); c.arc(128, 128, r, 0, Math.PI * 2); c.stroke(); }
    c.fillStyle = '#1d1d1f';
    for (let ring = 0; ring < 3; ring++) for (let k = 0; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2 + ring * 0.12, r = 78 + ring * 14;
      c.beginPath(); c.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 3.2, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = '#2b2b2d'; c.beginPath(); c.arc(128, 128, 50, 0, Math.PI * 2); c.fill();
  });
}
// bilingual plate: Iranian-style blue strip on the left
function plateTexture() {
  return canvasTex(512, 112, (c) => {
    c.fillStyle = '#f4f4ef'; c.fillRect(0, 0, 512, 112);
    c.fillStyle = '#1946c8'; c.fillRect(0, 0, 70, 112);
    c.fillStyle = '#fff'; c.font = '700 22px sans-serif'; c.textAlign = 'center'; c.fillText('I.R.', 35, 96);
    c.fillStyle = '#d0101a'; c.fillRect(14, 14, 42, 9); c.fillStyle = '#fff'; c.fillRect(14, 23, 42, 9); c.fillStyle = '#18a050'; c.fillRect(14, 32, 42, 9);
    c.fillStyle = '#111'; c.font = '800 64px Vazirmatn, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    let fs = 64; c.font = `800 ${fs}px Vazirmatn, sans-serif`;
    while (c.measureText('INFINITY DRIFT').width > 420 && fs > 30) { fs -= 2; c.font = `800 ${fs}px Vazirmatn, sans-serif`; }
    c.fillText('INFINITY DRIFT', 290, 60);
    c.strokeStyle = '#111'; c.lineWidth = 4; c.strokeRect(2, 2, 508, 108);
  });
}
function meshTexture() {
  // honeycomb grille mesh (alpha in luminance -> used as roughness/colour mask)
  return canvasTex(128, 128, (c) => {
    c.fillStyle = '#0b0b0c'; c.fillRect(0, 0, 128, 128);
    c.strokeStyle = '#3a3c40'; c.lineWidth = 3;
    for (let y = -16; y < 144; y += 16) for (let x = -16; x < 144; x += 18) {
      const ox = (Math.floor(y / 16) & 1) * 9;
      c.beginPath();
      for (let k = 0; k <= 6; k++) { const a = k * Math.PI / 3 + Math.PI / 6; const px = x + ox + Math.cos(a) * 7, py = y + Math.sin(a) * 7; k ? c.lineTo(px, py) : c.moveTo(px, py); }
      c.stroke();
    }
  }, { repeat: true });
}

// 2x2 twill carbon weave in object space (p: position, n: object normal);
// fades to its mean where a cell is smaller than a pixel
export const CARBON_GLSL = /* glsl */ `
vec3 carbonCol(vec3 p, vec3 n){
  vec3 an = abs(n);
  vec2 q = an.y > 0.6 ? p.xz : (an.x > an.z ? p.zy : p.xy);
  q *= 95.0;
  vec2 c = floor(q), f = fract(q);
  float tw = mod(c.x + c.y, 4.0) < 2.0 ? 1.0 : 0.0;
  float a = tw > 0.5 ? f.y : f.x;
  float bundle = 0.5 + 0.5 * sin(a * 3.14159);
  float fw = max(fwidth(q.x), fwidth(q.y));
  float v = mix(mix(0.5, 1.0, tw) * (0.55 + 0.45 * bundle), 0.74, smoothstep(0.35, 1.0, fw));
  return vec3(0.03, 0.032, 0.036) * v * 1.6;
}
`;

// ---------------------------------------------------------------- materials
let SHARED = null;
export function sharedMaterials() {
  if (SHARED) return SHARED;
  const P = (m, key) => patchMaterial(m, {}, key);
  const grille = meshTexture(); grille.repeat.set(6, 2);
  SHARED = {
    trim: P(new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.55, metalness: 0.2 }), 'trim'),
    plastic: P(new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.82, metalness: 0.0 }), 'plastic'),
    gloss: P(new THREE.MeshPhysicalMaterial({ color: 0x050506, roughness: 0.18, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 }), 'gloss'),
    carbon: patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.06 }), {
      vertexPars: 'varying vec3 vObj; varying vec3 vObjN;', vertexMain: 'vObj = position; vObjN = normal;',
      fragPars: 'varying vec3 vObj; varying vec3 vObjN;' + CARBON_GLSL,
      colorFrag: 'diffuseColor.rgb = carbonCol(vObj, vObjN);',
    }, 'carbonw'),
    steelRim: P(new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.5, metalness: 0.55 }), 'steelRim'),
    glass: P(new THREE.MeshPhysicalMaterial({ color: 0x05080d, roughness: 0.03, metalness: 0.15, transparent: true, opacity: 0.9, envMapIntensity: 2.2, clearcoat: 1, clearcoatRoughness: 0.0 }), 'glass'),
    rubber: P(new THREE.MeshStandardMaterial({ color: 0xffffff, map: tyreTexture('DRIFT SPORT · 245/40 R19'), roughness: 0.9 }), 'rubber'),
    rubberHD: P(new THREE.MeshStandardMaterial({ color: 0xffffff, map: tyreTexture('HEAVY HAUL · 315/80 R22.5'), roughness: 0.92 }), 'rubberHD'),
    rim: P(new THREE.MeshPhysicalMaterial({ color: 0x8e949c, roughness: 0.22, metalness: 0.95, clearcoat: 0.6 }), 'rim'),
    rimDark: P(new THREE.MeshPhysicalMaterial({ color: 0x23262b, roughness: 0.3, metalness: 0.8, clearcoat: 0.6 }), 'rimDark'),
    rimGold: P(new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.3, metalness: 0.9 }), 'rimGold'),
    rimWhite: P(new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.35, metalness: 0.2 }), 'rimWhite'),
    rimLip: P(new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.12, metalness: 1.0 }), 'rimLip'),
    rimInner: P(new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.5, metalness: 0.8, side: THREE.DoubleSide }), 'rimInner'),
    steel: P(new THREE.MeshStandardMaterial({ color: 0x9aa1a9, roughness: 0.45, metalness: 0.75 }), 'steelx'),
    cap: new THREE.MeshStandardMaterial({ color: 0x1a4dff, roughness: 0.3, metalness: 0.6 }),
    disc: P(new THREE.MeshStandardMaterial({ color: 0xffffff, map: discTexture(), roughness: 0.42, metalness: 0.85 }), 'disc'),
    caliper: P(new THREE.MeshPhysicalMaterial({ color: 0x1f6bff, roughness: 0.3, metalness: 0.2, clearcoat: 1 }), 'caliper'),
    caliperRed: P(new THREE.MeshPhysicalMaterial({ color: 0xd8202a, roughness: 0.3, metalness: 0.2, clearcoat: 1 }), 'caliperRed'),
    chrome: P(new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.1, metalness: 1.0 }), 'chrome'),
    // side-mirror glass: dark, low reflection (a bright env reflection read as a
    // glowing blob from the driver's seat at night)
    mirrorGlass: P(new THREE.MeshStandardMaterial({ color: 0x7a838e, roughness: 0.06, metalness: 1.0, envMapIntensity: 0.85 }), 'mirrorG'),
    lens: P(new THREE.MeshPhysicalMaterial({ color: 0x0a0c10, roughness: 0.03, metalness: 0.2, transparent: true, opacity: 0.55, clearcoat: 1, clearcoatRoughness: 0.0, envMapIntensity: 1.6 }), 'lens'),
    housing: P(new THREE.MeshStandardMaterial({ color: 0x8d96a3, roughness: 0.22, metalness: 1.0 }), 'housing'),
    tailLens: P(new THREE.MeshPhysicalMaterial({ color: 0x3a0306, roughness: 0.08, metalness: 0.1, clearcoat: 1, transparent: true, opacity: 0.8 }), 'tailLens'),
    plate: new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.45 }),
    grille: P(new THREE.MeshStandardMaterial({ color: 0xffffff, map: grille, roughness: 0.6, metalness: 0.4 }), 'grille'),
    exhaust: P(new THREE.MeshStandardMaterial({ color: 0x1b1612, roughness: 0.8, metalness: 0.3 }), 'exhaustIn'),
    mud: P(new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.95 }), 'mudflap'),
    amberLens: new THREE.MeshStandardMaterial({ color: 0x3a2204, roughness: 0.2, emissive: new THREE.Color(1, 0.45, 0.02), emissiveIntensity: 0.6 }),
    blackout: new THREE.MeshBasicMaterial({ color: 0x000000 }),
    hidden: new THREE.MeshBasicMaterial({ visible: false }),
    // inside face of the shell, seen from the cockpit (roof lining, pillars, door tops)
    shellIn: P(new THREE.MeshStandardMaterial({ color: 0x1d1e21, roughness: 0.95, side: THREE.BackSide }), 'shellIn'),
    beam: new THREE.ShaderMaterial({
      uniforms: { uI: { value: 0 }, uColor: { value: new THREE.Color(1.0, 0.95, 0.85) } },
      vertexShader: 'varying float vT; varying vec3 vN; varying vec3 vV; void main(){ vT = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float uI; uniform vec3 uColor; varying float vT; varying vec3 vN; varying vec3 vV; void main(){ float edge = pow(abs(dot(vN, vV)), 1.5); float a = uI * (1.0 - vT) * (1.0 - vT) * edge * 0.12; gl_FragColor = vec4(uColor * a, 1.0); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }),
  };
  SHARED.beam.uniforms.uI.value = 0;
  return SHARED;
}

// v6: clone a patched material (its userData holds the compiled shader, which
// Material.copy would JSON-serialise, textures included) keeping the patch
export function cloneMat(m) {
  const ud = m.userData; m.userData = {};
  const c = m.clone();
  m.userData = ud;
  c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey;
  return c;
}
// per-car materials: paint (with panel gaps + livery) and lamps
export function carMaterials(paintHex, gaps = {}) {
  const G = { door0: 0.58, door1: -0.82, hood: 0.7, hoodW: 0.62, boot: -1.62, side: 0.55, livery: 0, ...gaps };
  const uni = {
    uDoorF: { value: G.door0 }, uDoorR: { value: G.door1 }, uHoodZ: { value: G.hood }, uHoodW: { value: G.hoodW }, uBootZ: { value: G.boot },
    uSideX: { value: G.side }, uLivery: { value: G.livery }, uLivC: { value: new THREE.Color(G.liveryColor || 0x1f5fff) }, uLivC2: { value: new THREE.Color(G.liveryColor2 || 0xff7a1a) },
    uBelt: { value: G.belt ?? 0.24 }, uDoorY0: { value: G.doorY0 ?? -0.3 },
    uCarbon: { value: 0 }, uRoofY: { value: 9 }, // v4 garage: 1 = carbon bonnet, 2 = + roof
    // v6 engine view: body-space box (z0, z1, half width, y min) cut out of the paint (mode 1) or kept alone (mode -1, the opened bonnet panel)
    uCut: { value: new THREE.Vector4(0, 0, 0, 9) }, uCutMode: { value: 0 },
  };
  const paint = patchMaterial(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paintHex), metalness: G.metal ?? 0.6, roughness: G.rough ?? 0.32, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 1.2,
  }), {
    uniforms: uni,
    vertexPars: 'varying vec3 vObj; varying vec3 vObjN;',
    vertexMain: 'vObj = position; vObjN = normal;',
    fragPars: 'varying vec3 vObj; varying vec3 vObjN; uniform float uDoorF, uDoorR, uHoodZ, uHoodW, uBootZ, uSideX, uLivery, uBelt, uDoorY0, uCarbon, uRoofY, uCutMode; uniform vec3 uLivC, uLivC2; uniform vec4 uCut;' + CARBON_GLSL,
    colorFrag: `
      if (uCutMode != 0.0) {
        float inCut = step(uCut.x, vObj.z) * step(vObj.z, uCut.y) * step(abs(vObj.x), uCut.z) * step(uCut.w, vObj.y);
        if ((uCutMode > 0.0 && inCut > 0.5) || (uCutMode < 0.0 && inCut < 0.5)) discard;
      }
      // panel gaps (doors, bonnet, boot/engine cover) as fine dark grooves
      float gapK = 0.0;
      float ax = abs(vObj.x);
      if (ax > uSideX) {
        float zf = abs(vObj.z - (uDoorF - (vObj.y + 0.1) * 0.25));
        float zr = abs(vObj.z - (uDoorR + (vObj.y - 0.1) * 0.35));
        float inDoor = step(uDoorY0, vObj.y) * step(vObj.y, uBelt);
        gapK = max(smoothstep(0.004, 0.0015, zf), smoothstep(0.004, 0.0015, zr)) * inDoor;
      }
      if (vObj.y > uBelt - 0.12 && ax < uHoodW + 0.2) {
        float bon = abs(vObj.z - uHoodZ);
        float bonSide = mix(1.0, abs(ax - uHoodW), step(uHoodZ, vObj.z));
        gapK = max(gapK, max(smoothstep(0.004, 0.0015, bon) * step(ax, uHoodW), smoothstep(0.004, 0.0015, bonSide)));
        float boot = abs(vObj.z - uBootZ) * step(ax, uHoodW);
        gapK = max(gapK, smoothstep(0.004, 0.0015, boot) * step(vObj.y, uBelt + 0.1));
      }
      // liveries: 1 = rally (side band + roof number panel), 2 = twin racing stripes
      if (uLivery > 0.5 && uLivery < 1.5) {
        float band = smoothstep(0.012, 0.0, abs(vObj.y - (uDoorY0 + 0.16) + vObj.z * 0.05) - 0.05) * step(uSideX, ax);
        float band2 = smoothstep(0.012, 0.0, abs(vObj.y - (uDoorY0 + 0.27) + vObj.z * 0.05) - 0.018) * step(uSideX, ax);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLivC, band);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLivC2, band2);
      } else if (uLivery > 1.5 && uLivery < 2.5) {
        float st = smoothstep(0.006, 0.0, abs(ax - 0.17) - 0.085) * step(uBelt - 0.15, vObj.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLivC, st);
      } else if (uLivery > 2.5 && uLivery < 3.5) {
        // two-tone: contrasting lower body below a fine pin line along the side
        float cut = uDoorY0 + 0.12 + vObj.z * 0.012;
        float low = smoothstep(cut + 0.003, cut - 0.003, vObj.y);
        float pin = smoothstep(0.006, 0.0, abs(vObj.y - cut - 0.022) - 0.003) * step(uSideX - 0.08, ax);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLivC, low);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLivC2, pin);
      } else if (uLivery > 3.5) {
        // side stripe: a swept "hockey stick" from the front wheel back along the door
        float y0 = uDoorY0 + 0.2 - (vObj.z - uDoorF) * 0.07;
        float body = smoothstep(0.008, 0.0, abs(vObj.y - y0) - 0.035) * step(vObj.z, uDoorF + 0.55) * step(uDoorR - 0.25, vObj.z);
        float hook = smoothstep(0.008, 0.0, abs(vObj.z - (uDoorR - 0.25 + (vObj.y - y0) * 0.6)) - 0.035) * step(y0 - 0.02, vObj.y) * step(vObj.y, uBelt - 0.01);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLivC, max(body, hook) * step(uSideX, ax));
      }
      // carbon bonnet / roof panels (garage option)
      float tCarbon = 0.0;
      if (uCarbon > 0.5) {
        tCarbon = step(uHoodZ, vObj.z) * step(ax, uHoodW + 0.01) * step(uBelt - 0.1, vObj.y);
        if (uCarbon > 1.5) tCarbon = max(tCarbon, step(uRoofY, vObj.y));
        if (tCarbon > 0.5) diffuseColor.rgb = carbonCol(vObj, vObjN);
      }
      diffuseColor.rgb *= 1.0 - 0.85 * gapK;
    `,
    roughFrag: 'roughnessFactor = mix(roughnessFactor, 0.34, tCarbon);',
    metalFrag: 'metalnessFactor = mix(metalnessFactor, 0.35, tCarbon);',
    normalFrag: `
      {
        vec3 fc = floor(vObj * 700.0);
        vec3 fl = vec3(dhash12(fc.xy + fc.z), dhash12(fc.yz + 3.1), dhash12(fc.zx + 7.7)) - 0.5;
        normal = normalize(normal + fl * 0.06 * (1.0 - smoothstep(1.0, 5.0, length(vViewPosition))));
      }
    `,
  }, 'paint');
  const em = (c, i = 0) => new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.25, emissive: new THREE.Color(c), emissiveIntensity: i });
  return {
    paint, paintU: uni,
    head: em(new THREE.Color(0.85, 0.92, 1.0), 0.6),
    drl: em(new THREE.Color(0.8, 0.9, 1.0), 2.5),
    tail: em(new THREE.Color(1.0, 0.02, 0.01), 0.6),
    indL: em(new THREE.Color(1.0, 0.45, 0.02), 0),
    indR: em(new THREE.Color(1.0, 0.45, 0.02), 0),
    reverse: em(new THREE.Color(1, 1, 1), 0),
    marker: em(new THREE.Color(1.0, 0.5, 0.05), 0.4),
  };
}

// ---------------------------------------------------------------- loft
export function splitGroups(g, fn, count, vx) {
  const idx = g.index.array, p = g.attributes.position.array, n = g.attributes.normal.array;
  const buckets = Array.from({ length: count }, () => []);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    const cx = (p[a * 3] + p[b * 3] + p[c * 3]) / 3, cy = (p[a * 3 + 1] + p[b * 3 + 1] + p[c * 3 + 1]) / 3, cz = (p[a * 3 + 2] + p[b * 3 + 2] + p[c * 3 + 2]) / 3;
    const nx = (n[a * 3] + n[b * 3] + n[c * 3]) / 3, ny = (n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1]) / 3, nz = (n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2]) / 3;
    const xf = vx ? Math.max(Math.abs(vx[a]), Math.abs(vx[b]), Math.abs(vx[c])) : 0;
    const v0 = vx ? Math.min(vx[a], vx[b], vx[c]) : 0;
    buckets[fn(cx, cy, cz, nx, ny, nz, xf, v0, xf)].push(a, b, c);
  }
  const all = [];
  g.clearGroups();
  let start = 0;
  buckets.forEach((bk, i) => { for (const v of bk) all.push(v); g.addGroup(start, bk.length, i); start += bk.length; });
  g.setIndex(all);
  return g;
}
function gridGeometry(pos, rows, cols, wrap) {
  const idx = [];
  for (let s = 0; s < rows - 1; s++) for (let k = 0; k < (wrap ? cols : cols - 1); k++) {
    const a = s * cols + k, b = s * cols + ((k + 1) % cols), c = a + cols, d = b + cols;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

// Lower body: a loft of superellipse sections along z.
// S: { Z0, Z1, hw(z), yTop(z), yBot(z), nBot, nTop, tumble, crease, wheels:[{z,y,r}], deform(x,y,z,xf,yf) -> [x,y], trimRule, NZ }
export function loftLower(S) {
  const NZ = S.NZ || 150, NH = S.NH || 26;
  const half = [];
  for (let k = 0; k <= NH; k++) {
    const a = -Math.PI / 2 + (k / NH) * Math.PI;
    const n = a < 0 ? S.nBot : S.nTop;
    const ca = Math.cos(a), sa = Math.sin(a);
    let x = Math.pow(Math.abs(ca), 2 / n);
    const y = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / n);
    if (a > 0) x *= 1 - (S.tumble ?? 0.1) * sa * sa;
    x += (S.crease ?? 0.014) * Math.exp(-Math.pow((a - (S.creaseA ?? 0.42)) / 0.07, 2));
    half.push([x, y]);
  }
  const ring = [];
  for (let k = 0; k < half.length; k++) ring.push(half[k]);
  for (let k = half.length - 2; k >= 1; k--) ring.push([-half[k][0], half[k][1]]);
  const R = ring.length;
  const pos = [];
  const { Z0, Z1 } = S;
  const capF = S.capF ?? 0.13, capR = S.capR ?? 0.16;
  for (let s = 0; s <= NZ; s++) {
    const u = s / NZ;
    const z = lerp(Z0, Z1, 0.5 - 0.5 * Math.cos(u * Math.PI) * 0.985 + (u - 0.5) * 0.015);
    const hw = S.hw(z), yb = S.yBot(z), yt = S.yTop(z);
    const endF = z > Z1 - capF ? Math.sqrt(Math.max(0, 1 - Math.pow((z - (Z1 - capF)) / capF, 2))) : z < Z0 + capR ? Math.sqrt(Math.max(0, 1 - Math.pow((Z0 + capR - z) / capR, 2))) : 1;
    const shrink = lerp(S.endShrink ?? 0.72, 1, Math.pow(endF, 0.5));
    const yc = (yb + yt) / 2, hh = (yt - yb) / 2;
    for (let k = 0; k < R; k++) {
      const [xf, yf] = ring[k];
      let x = xf * hw * shrink;
      let y = yc + yf * hh * lerp(S.endSquash ?? 0.75, 1, endF);
      if (S.deform) { const d = S.deform(x, y, z, xf, yf, endF); x = d[0]; y = d[1]; }
      if (Math.abs(xf) > 0.55) {
        for (const wh of S.wheels) {
          const dz = z - wh.z, dy = y - wh.y, ar = wh.r;
          if (dz * dz + dy * dy < ar * ar || (Math.abs(dz) < ar && dy < 0)) {
            y = wh.y + Math.sqrt(Math.max(0, ar * ar - dz * dz));
            x *= 0.985;
          }
        }
      }
      pos.push(x, y, z);
    }
  }
  const g = gridGeometry(pos, NZ + 1, R, true);
  const idx = Array.from(g.index.array);
  const P = Array.from(g.attributes.position.array);
  const c0 = P.length / 3; P.push(0, (S.yBot(Z0) + S.yTop(Z0)) / 2, Z0 - 0.004);
  const c1 = P.length / 3; P.push(0, (S.yBot(Z1) + S.yTop(Z1)) / 2, Z1 + 0.004);
  for (let k = 0; k < R; k++) { idx.push(c0, (k + 1) % R, k); idx.push(c1, NZ * R + k, NZ * R + ((k + 1) % R)); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return splitGroups(geo, (cx, cy, cz, nx, ny, nz) => {
    if (S.hideTop && S.hideTop(cx, cy, cz, nx, ny, nz)) return 2; // under the greenhouse
    if (cy < S.sill) return 1;
    if (Math.abs(cx) > 0.45) for (const wh of S.wheels) if (Math.hypot(cz - wh.z, cy - wh.y) < wh.r + 0.012 && ny < 0.25) return 1;
    if (S.trimRule && S.trimRule(cx, cy, cz, nx, ny, nz)) return 1;
    return 0;
  }, 3);
}

// Greenhouse: loft from the belt line up to the roof between zr and zf.
// C: { zf, zr, roofY(z), base(z), wBase(z), wRoof(z), glass(cx,cy,cz,nx,ny,nz,xf) -> bool, NZ, pow }
export function loftCabin(C) {
  const NZ = C.NZ || 140, NS = C.NS || 24;
  const sec = [];
  for (let k = 0; k <= NS; k++) {
    const t = k / NS, a = t * Math.PI / 2;
    sec.push([Math.pow(Math.cos(a), C.sx ?? 0.55), Math.pow(Math.sin(a), C.sy ?? 0.75)]);
  }
  const ring = [];
  for (const p of sec) ring.push(p);
  for (let k = sec.length - 2; k >= 0; k--) ring.push([-sec[k][0], sec[k][1]]);
  const R = ring.length;
  const ringT = [];
  for (let k = 0; k <= NS; k++) ringT.push(k / NS);
  for (let k = NS - 1; k >= 0; k--) ringT.push(k / NS);
  const pos = [], VT = [];
  for (let s = 0; s <= NZ; s++) {
    const z = lerp(C.zr, C.zf, s / NZ);
    const base = C.base(z);
    const top = Math.max(C.roofY(z), base + 0.01);
    const wB = C.wBase(z), wR = C.wRoof(z);
    for (let k = 0; k < R; k++) {
      const [xf, yf] = ring[k];
      pos.push(xf * lerp(wB, wR, Math.pow(yf, C.pow ?? 1.5)), lerp(base, top, yf), z); VT.push(ringT[k]);
    }
  }
  const g = gridGeometry(pos, NZ + 1, R, false);
  g.computeVertexNormals();
  // glass is classified in loft parameters (ring position t, section z), so
  // every window edge runs along mesh lines: straight, no stair-steps
  // v6.3: window edges across the loft (screen top, rear glass, side ends) are
  // snapped to a section line: an edge between two sections splits each quad
  // into one glass and one body triangle, a saw-tooth edge seen from the seat
  const dz = (C.zf - C.zr) / NZ, snap = (z) => C.zr + Math.round((z - C.zr) / dz) * dz;
  const Gs = { ...C.g, wsZ: snap(C.g.wsZ), rearZ: snap(C.g.rearZ), rearBot: snap(C.g.rearBot), sideZ: C.g.sideZ.map(snap) };
  const glass = (cz, t0, t1) => {
    const half = Gs.band / 2;
    const roofSide = t0 >= Gs.tCorner + half; // on the roof / screen face
    const wallSide = t1 <= Gs.tCorner - half && t0 >= Gs.sideT0; // on the side wall
    if (wallSide) {
      if (cz < Gs.sideZ[0] || cz > Gs.sideZ[1]) return false;
      for (const [pz, pw] of Gs.pillars || []) if (Math.abs(cz - pz) < pw) return false;
      return true;
    }
    if (!roofSide) return false;
    if (cz > Gs.wsZ) return cz < C.zf - 0.03; // windscreen
    if (cz < Gs.rearZ) return cz > Gs.rearBot; // rear window
    return false;
  };
  return splitGroups(g, (cx, cy, cz, nx, ny, nz, xf, t0, t1) => (glass(cz, t0, t1) ? 1 : 0), 2, VT);
}

// ---------------------------------------------------------------- surface probes
export class Probe {
  constructor(meshes) { this.meshes = meshes; this.rc = new THREE.Raycaster(); this.o = new THREE.Vector3(); this.d = new THREE.Vector3(); }
  cast(ox, oy, oz, dx, dy, dz) {
    this.rc.set(this.o.set(ox, oy, oz), this.d.set(dx, dy, dz).normalize());
    const hit = this.rc.intersectObjects(this.meshes, false)[0];
    if (!hit) return null;
    return { p: hit.point.clone(), n: hit.face.normal.clone().normalize() };
  }
  top(x, z, fb = 0) { return this.cast(x, 5, z, 0, -1, 0) || { p: new THREE.Vector3(x, fb, z), n: new THREE.Vector3(0, 1, 0) }; }
  side(s, y, z, fb = 0.9) { return this.cast(s * 5, y, z, -s, 0, 0) || { p: new THREE.Vector3(s * fb, y, z), n: new THREE.Vector3(s, 0, 0) }; }
  front(x, y, fb = 2) { return this.cast(x, y, 9, 0, 0, -1) || { p: new THREE.Vector3(x, y, fb), n: new THREE.Vector3(0, 0, 1) }; }
  back(x, y, fb = -2) { return this.cast(x, y, -9, 0, 0, 1) || { p: new THREE.Vector3(x, y, fb), n: new THREE.Vector3(0, 0, -1) }; }
}
// a group seated on a surface hit, local +Y along the surface normal, then turned
export function seat(parent, hit, off = 0, up = new THREE.Vector3(0, 1, 0)) {
  const g = new THREE.Group();
  g.position.copy(hit.p).addScaledVector(hit.n, off);
  g.quaternion.setFromUnitVectors(up, hit.n);
  parent.add(g);
  return g;
}

// ---------------------------------------------------------------- mesh helpers
export function adder(root) {
  return (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, parent = root, shadow = false) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = shadow;
    parent.add(m); return m;
  };
}
// rounded box (bevelled extrusion) centred on the origin
export function rbox(w, h, d, r = 0.02, seg = 2) {
  r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3);
  const s = new THREE.Shape();
  const x0 = -w / 2 + r, x1 = w / 2 - r, y0 = -h / 2 + r, y1 = h / 2 - r;
  s.moveTo(x0, -h / 2); s.lineTo(x1, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, y0); s.lineTo(w / 2, y1); s.quadraticCurveTo(w / 2, h / 2, x1, h / 2);
  s.lineTo(x0, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, y1); s.lineTo(-w / 2, y0); s.quadraticCurveTo(-w / 2, -h / 2, x0, -h / 2);
  const bv = Math.min(r, d / 2 - 1e-3);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-3, d - bv * 2), bevelEnabled: bv > 0.001, bevelThickness: bv, bevelSize: bv * 0.6, bevelSegments: seg, curveSegments: seg + 1 });
  g.translate(0, 0, -(d - bv * 2) / 2);
  return g;
}
export function capsuleX(r, len, rs = 4, cs = 8) { const g = new THREE.CapsuleGeometry(r, len, rs, cs); g.rotateZ(Math.PI / 2); return g; }
export function cylX(r0, r1, h, seg = 16, open = false) { const g = new THREE.CylinderGeometry(r0, r1, h, seg, 1, open); g.rotateZ(Math.PI / 2); return g; }
export function cylZ(r0, r1, h, seg = 16, open = false) { const g = new THREE.CylinderGeometry(r0, r1, h, seg, 1, open); g.rotateX(Math.PI / 2); return g; }

// merge every static mesh under `group` into one mesh per material (in group
// space). Meshes flagged userData.keep and subgroups flagged userData.dynamic
// stay as they are; multi-material meshes are kept.
export function bake(group, { shadowMats = [] } = {}) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  const victims = [];
  const visit = (o) => {
    for (const c of o.children.slice()) {
      if (c.userData.dynamic || c.isLight) continue;
      if (c.isMesh && !c.userData.keep && !Array.isArray(c.material) && !c.isInstancedMesh) {
        const m = new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld);
        let g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
        g.applyMatrix4(m);
        const flip = m.determinant() < 0;
        const key = c.material.uuid;
        if (!buckets.has(key)) buckets.set(key, { mat: c.material, geos: [], shadow: false, order: c.renderOrder });
        const b = buckets.get(key);
        b.geos.push({ g, flip });
        b.shadow = b.shadow || c.castShadow;
        victims.push(c);
      }
      if (!c.isMesh || c.userData.keep) visit(c);
    }
  };
  visit(group);
  for (const v of victims) v.parent.remove(v);
  const out = [];
  for (const b of buckets.values()) {
    let n = 0;
    for (const { g } of b.geos) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    let o = 0;
    for (const { g, flip } of b.geos) {
      const P = g.attributes.position, N = g.attributes.normal, T = g.attributes.uv;
      if (!N) g.computeVertexNormals();
      const NN = g.attributes.normal;
      for (let i = 0; i < P.count; i++) {
        // mirrored transforms flip the winding: swap the 2nd and 3rd vertex of each triangle
        const j = flip ? (i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i) : i;
        pos[(o + i) * 3] = P.getX(j); pos[(o + i) * 3 + 1] = P.getY(j); pos[(o + i) * 3 + 2] = P.getZ(j);
        nor[(o + i) * 3] = NN.getX(j); nor[(o + i) * 3 + 1] = NN.getY(j); nor[(o + i) * 3 + 2] = NN.getZ(j);
        if (T) { uv[(o + i) * 2] = T.getX(j); uv[(o + i) * 2 + 1] = T.getY(j); }
      }
      o += P.count;
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, b.mat);
    mesh.castShadow = b.shadow || shadowMats.includes(b.mat);
    mesh.renderOrder = b.order || 0;
    group.add(mesh);
    out.push(mesh);
  }
  return out;
}

// ---------------------------------------------------------------- wheels
function spokeGeometry(R, style) {
  const s = new THREE.Shape();
  if (style === 'muscle') {
    // slotted classic: wide flat spoke
    s.moveTo(-0.03, R * 0.25); s.lineTo(-0.034, R * 0.9); s.lineTo(0.034, R * 0.9); s.lineTo(0.03, R * 0.25); s.closePath();
  } else if (style === 'rally') {
    s.moveTo(-0.022, R * 0.25); s.lineTo(-0.026, R * 0.92); s.lineTo(0.026, R * 0.92); s.lineTo(0.022, R * 0.25); s.closePath();
  } else if (style === 'five') {
    // broad tapered 5-spoke
    s.moveTo(-0.03, R * 0.25); s.lineTo(-0.05, R * 0.9); s.lineTo(0.05, R * 0.9); s.lineTo(0.03, R * 0.25); s.closePath();
  } else if (style === 'mesh') {
    s.moveTo(-0.007, R * 0.27); s.lineTo(-0.009, R * 0.93); s.lineTo(0.009, R * 0.93); s.lineTo(0.007, R * 0.27); s.closePath();
  } else if (style === 'dish') {
    s.moveTo(-0.014, R * 0.25); s.lineTo(-0.02, R * 0.72); s.lineTo(0.02, R * 0.72); s.lineTo(0.014, R * 0.25); s.closePath();
  } else if (style === 'suv') {
    s.moveTo(-0.03, R * 0.27); s.lineTo(-0.038, R * 0.92); s.lineTo(0.038, R * 0.92); s.lineTo(0.03, R * 0.27); s.closePath();
  } else {
    s.moveTo(-0.016, R * 0.25); s.lineTo(-0.024, R * 0.86); s.lineTo(-0.008, R * 0.93); s.lineTo(0.008, R * 0.93); s.lineTo(0.024, R * 0.86); s.lineTo(0.016, R * 0.25); s.closePath();
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.024, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 1 });
  g.rotateY(Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const r = p.getY(i); p.setX(i, p.getX(i) - 0.03 * Math.sin(((r - R * 0.25) / (R * 0.68)) * Math.PI) * 0.6); }
  g.computeVertexNormals();
  return g;
}

// v6: a brake caliper hugging the disc rim: an annular sector extruded across the
// disc (bevelled), with a bridge, two bleed nipples and pad backing plates
const CALIPER_CACHE = new Map();
function caliperMesh(dR, bk, mat, rear) {
  const key = dR.toFixed(3) + ':' + bk;
  let geo = CALIPER_CACHE.get(key);
  if (!geo) {
    const span = 0.62 + 0.18 * bk, r0 = dR - 0.035 - 0.008 * bk, r1 = dR + 0.022 + 0.004 * bk;
    const sh = new THREE.Shape();
    const N = 12;
    for (let i = 0; i <= N; i++) { const a = -span / 2 + span * i / N; const x = Math.cos(a) * r1, y = Math.sin(a) * r1; i ? sh.lineTo(x, y) : sh.moveTo(x, y); }
    for (let i = N; i >= 0; i--) { const a = -span / 2 + span * i / N; sh.lineTo(Math.cos(a) * r0, Math.sin(a) * r0); }
    const th = 0.05 + 0.012 * bk;
    const g = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.007, bevelSegments: 2, curveSegments: 2 });
    g.translate(0, 0, -th / 2); // centred across the disc
    g.rotateY(Math.PI / 2); // extrusion (z) -> wheel axis (x); sector plane y-z
    g.rotateX(Math.PI / 2); // sector centre (+x before) points up (+y)
    g.computeVertexNormals();
    geo = g; CALIPER_CACHE.set(key, g);
  }
  const m = new THREE.Mesh(geo, mat);
  m.userData.sharedGeo = true;
  m.position.x = 0.03;
  m.rotation.x = rear ? 0.6 : -0.6; // front wheels: caliper behind the axle top, rear: ahead
  return m;
}

// W: { R (tyre radius), w (width), rimR, style, rimMat, caliperMat, dual (truck rear), lod, brake }
export function makeWheel(W, rear) {
  const S = sharedMaterials();
  const lod = W.lod || 0;
  const g = new THREE.Group();
  const spin = new THREE.Group();
  spin.userData.dynamic = true;
  g.add(spin);
  const { R, w, rimR } = W;
  const tyreSeg = lod ? 24 : 48;
  const prof = [];
  const N = lod ? 8 : 16;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI;
    const x = -Math.cos(a) * w / 2;
    const bulge = Math.pow(Math.sin(a), 0.32);
    prof.push(new THREE.Vector2(rimR + 0.012 + (R - rimR - 0.012) * bulge - 0.004 * Math.pow(Math.sin(a * 2), 2), x));
  }
  const tyreG = new THREE.LatheGeometry(prof, tyreSeg); tyreG.rotateZ(Math.PI / 2);
  const add = adder(spin);
  const tyreMat = W.truckTyre || W.style === 'truck' ? S.rubberHD : S.rubber;
  const duals = W.dual ? [-w * 0.55, w * 0.55] : [0];
  for (const dx of duals) { const t = add(tyreG, tyreMat, dx); t.castShadow = true; }
  const rimMat = W.rimMat || S.rim;
  if (!lod) add(cylX(rimR, rimR, w * 0.92 * duals.length, 28, true), S.rimInner);
  const face = new THREE.Group(); spin.add(face);
  const fadd = adder(face);
  const ringSeg = lod ? 20 : 40;
  if (W.style === 'steel') {
    // painted steel wheel: dished plate with round vent holes and a small chrome cap
    const dish = new THREE.CylinderGeometry(rimR * 0.97, rimR * 0.97, 0.018, ringSeg); dish.rotateZ(Math.PI / 2);
    fadd(dish, rimMat);
    fadd(new THREE.TorusGeometry(rimR - 0.008, 0.01, 6, ringSeg).rotateY(Math.PI / 2), rimMat, 0.01);
    fadd(new THREE.TorusGeometry(rimR * 0.55, 0.012, 6, ringSeg).rotateY(Math.PI / 2), rimMat, 0.012);
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; fadd(new THREE.CircleGeometry(0.028, 12).rotateY(Math.PI / 2), S.trim, 0.011, Math.cos(a) * rimR * 0.74, Math.sin(a) * rimR * 0.74); }
    fadd(cylX(0.05, 0.06, 0.04, 18), S.chrome, 0.02);
  } else if (W.style === 'truck') {
    // steel disc wheel: dished plate, hand holes, chrome hub with studs
    const dish = new THREE.CylinderGeometry(rimR * 0.98, rimR * 0.98, 0.02, ringSeg); dish.rotateZ(Math.PI / 2);
    fadd(dish, rimMat);
    fadd(new THREE.TorusGeometry(rimR - 0.01, 0.012, 6, ringSeg).rotateY(Math.PI / 2), S.rimLip, 0.012);
    if (!lod) for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; fadd(new THREE.CircleGeometry(0.035, 10).rotateY(Math.PI / 2), S.trim, 0.012, Math.cos(a) * rimR * 0.62, Math.sin(a) * rimR * 0.62); }
    fadd(cylX(0.11, 0.13, 0.08, 20), S.chrome, 0.03);
    if (!lod) for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; fadd(cylX(0.012, 0.012, 0.05, 6), S.chrome, 0.07, Math.cos(a) * 0.15, Math.sin(a) * 0.15); }
  } else {
    fadd(new THREE.TorusGeometry(rimR - 0.004, 0.011, 6, ringSeg).rotateY(Math.PI / 2), S.rimLip);
    fadd(new THREE.RingGeometry(rimR * 0.88, rimR, ringSeg, 1).rotateY(Math.PI / 2), rimMat);
    const n = W.style === 'rally' ? 6 : W.style === 'suv' ? 6 : W.style === 'muscle' ? 5 : W.style === 'five' ? 5 : W.style === 'mesh' ? 20 : W.style === 'dish' ? 8 : 10;
    const sp = spokeGeometry(rimR, W.style);
    for (let k = 0; k < n; k++) {
      const m = fadd(sp, rimMat);
      m.rotation.x = W.style === 'super' || W.style === 'split' || !W.style ? Math.floor(k / 2) * (Math.PI * 2 / 5) + (k & 1 ? 0.15 : -0.15) : k * Math.PI * 2 / n;
      if (W.style === 'dish') m.position.x = -0.05; // spokes set deep behind a wide polished lip
    }
    if (W.style === 'dish') fadd(new THREE.RingGeometry(rimR * 0.72, rimR * 0.99, ringSeg, 1).rotateY(Math.PI / 2), S.rimLip, -0.03);
    fadd(cylX(0.06, 0.07, 0.05, 20), rimMat);
    fadd(cylX(0.034, 0.034, 0.054, 16), W.capMat || S.cap);
    if (!lod) for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; fadd(cylX(0.009, 0.009, 0.06, 6), S.chrome, 0, Math.cos(a) * 0.047, Math.sin(a) * 0.047); }
  }
  face.position.x = W.dual ? w * 0.85 : w * 0.3;
  if (!lod && W.style !== 'truck' && !W.truckTyre) {
    // v6 brakes: disc size + caliper by kit (0 stock, 1 sport, 2 big brake kit)
    const bk = W.brake || 0;
    const dR = Math.min(rimR - 0.03, R * (0.52 + 0.05 * bk));
    add(cylX(dR, dR, 0.028 + 0.004 * bk, 36), S.disc);
    add(cylX(dR * 0.45, dR * 0.5, 0.05, 20), S.steel, -0.012); // hat
    g.add(caliperMesh(dR, bk, W.caliperMat || S.caliper, rear));
  }
  bake(spin);
  g.userData.spin = spin;
  return g;
}

// v4: draw the four wheels with one instanced mesh per material (a draw call
// per material instead of one per material per wheel). The wheel groups stay
// as detached transform holders (position / steer / spin), synced each frame.
export function batchWheels(root, wheels) {
  const meshesOf = (w) => { const out = []; w.traverse((o) => { if (o.isMesh) out.push(o); }); return out; };
  const geoSig = (g) => { const a = g.attributes.position.array; let h = a.length; for (let i = 0; i < Math.min(a.length, 600); i += 7) h += a[i] * (i + 1); return h.toFixed(4); };
  const sig = (w) => meshesOf(w).map((o) => o.material.uuid + ':' + geoSig(o.geometry)).join('|');
  const groups = sig(wheels[0]) === sig(wheels[2]) ? [[0, 1, 2, 3]] : [[0, 1], [2, 3]];
  const batches = [];
  const inv = new THREE.Matrix4(), sInv = new THREE.Matrix4();
  for (const idx of groups) {
    const lists = idx.map((i) => { wheels[i].updateMatrixWorld(true); return meshesOf(wheels[i]); });
    lists[0].forEach((o, j) => {
      const im = new THREE.InstancedMesh(o.geometry, o.material, idx.length);
      im.castShadow = o.castShadow; im.receiveShadow = o.receiveShadow;
      im.frustumCulled = false; // instances move every frame; the car is small
      im.renderOrder = o.renderOrder;
      im.userData.wheelBatch = true;
      // per-instance mesh transform relative to its wheel (or to its spinning hub)
      const rels = [], spins = [];
      idx.forEach((wi, k) => {
        const w = wheels[wi], om = lists[k][j], spin = w.userData.spin;
        let onSpin = false; for (let q = om.parent; q && q !== w; q = q.parent) if (q === spin) onSpin = true;
        inv.copy(w.matrixWorld).invert();
        const rel = new THREE.Matrix4().multiplyMatrices(inv, om.matrixWorld);
        if (onSpin) rel.premultiply(sInv.copy(spin.matrix).invert());
        rels.push(rel); spins.push(onSpin);
      });
      root.add(im);
      batches.push({ im, idx, spins, rels });
    });
  }
  for (const w of wheels) if (w.parent) w.parent.remove(w);
  const m = new THREE.Matrix4();
  return {
    meshes: batches.map((b) => b.im),
    update() {
      for (const w of wheels) { w.updateMatrix(); w.userData.spin.updateMatrix(); }
      for (const b of batches) {
        for (let k = 0; k < b.idx.length; k++) {
          const w = wheels[b.idx[k]];
          m.copy(w.matrix);
          if (b.spins[k]) m.multiply(w.userData.spin.matrix);
          m.multiply(b.rels[k]);
          b.im.setMatrixAt(k, m);
        }
        b.im.instanceMatrix.needsUpdate = true;
      }
    },
  };
}

// soft contact shadow (grounds the car even without shadow maps)
let BLOB_TEX = null;
export function contactShadow(w, l) {
  if (!BLOB_TEX) {
    // v5 contact AO: soft rounded body footprint + darker pads under the four tyres
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128;
    const c = cv.getContext('2d');
    c.fillStyle = '#000'; c.fillRect(0, 0, 64, 128);
    c.filter = 'blur(7px)';
    c.fillStyle = '#9a9a9a';
    c.beginPath(); if (c.roundRect) c.roundRect(10, 12, 44, 104, 16); else c.rect(10, 12, 44, 104); c.fill();
    c.filter = 'blur(4px)';
    c.fillStyle = '#ffffff';
    for (const x of [12, 52]) for (const y of [26, 102]) { c.beginPath(); c.ellipse(x, y, 7, 12, 0, 0, Math.PI * 2); c.fill(); }
    c.filter = 'none';
    BLOB_TEX = new THREE.CanvasTexture(cv);
  }
  const mat = new THREE.MeshBasicMaterial({ alphaMap: BLOB_TEX, color: 0x000000, transparent: true, opacity: 0.68, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
  m.rotation.x = -Math.PI / 2; m.renderOrder = 1;
  return m;
}

// v5 cockpit view of the lower body. outer: positions copied, and every
// vertex ahead of the windscreen foot (z0) is pressed down to the bonnet's
// centre-line height of its own section (blended in over 0.2 m), so fender
// peaks never rise over the dashboard; normals recomputed. inner: the same
// positions, but only the triangles behind the windscreen foot (the inside
// faces ahead of it are never seen from the seat and z-fought the bonnet).
export function cockpitLower(geo, z0) {
  const src = geo.attributes.position.array;
  const P = new Float32Array(src);
  const n = P.length / 3;
  // bucket vertices into sections by z (loft sections share an exact z)
  const top = new Map();
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    const k = Math.round(z * 2000);
    const e = top.get(k) || { hw: 0, yc: -9 };
    e.hw = Math.max(e.hw, Math.abs(x));
    top.set(k, e);
  }
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    const e = top.get(Math.round(z * 2000));
    if (Math.abs(x) < e.hw * 0.22) e.yc = Math.max(e.yc, y);
  }
  for (let i = 0; i < n; i++) {
    const z = P[i * 3 + 2];
    const w = Math.min(1, Math.max(0, (z - (z0 - 0.2)) / 0.2));
    if (w <= 0) continue;
    const e = top.get(Math.round(z * 2000));
    if (!(e.yc > -9)) continue;
    const y = P[i * 3 + 1];
    // v6: a clean, symmetric crowned bonnet seen from the seat (fender peaks and
    // any lump above it pressed onto a gentle crown around the centre line)
    const xr = Math.abs(P[i * 3]) / Math.max(0.2, e.hw);
    const crown = e.yc - 0.05 * xr * xr;
    if (y > crown) P[i * 3 + 1] = y + (crown - y) * w;
  }
  const outer = new THREE.BufferGeometry();
  outer.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  outer.setIndex(geo.index.clone());
  for (const gr of geo.groups) outer.addGroup(gr.start, gr.count, gr.materialIndex);
  outer.computeVertexNormals();
  const inner = new THREE.BufferGeometry();
  inner.setAttribute('position', outer.attributes.position);
  inner.setAttribute('normal', outer.attributes.normal);
  const idx = geo.index.array, keep = [];
  const lim = z0 - 0.05;
  for (const gr of geo.groups) {
    const start = keep.length;
    for (let t = gr.start; t < gr.start + gr.count; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      if ((P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3 < lim) keep.push(a, b, c);
    }
    inner.addGroup(start, keep.length - start, gr.materialIndex);
  }
  inner.setIndex(keep);
  outer.userData.sharedGeo = false;
  return { outer, inner };
}
