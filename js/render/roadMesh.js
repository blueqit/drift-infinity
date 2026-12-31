// Road surface chunks (textured asphalt / desert dirt with wetness, puddles,
// snow and tyre tracks), guardrails, bilingual road signs, delineators, lamp
// posts, fences, village houses and edge pebbles, streamed around the car.
import * as THREE from '../../vendor/three.module.min.js';
import { patchMaterial, BUMP_GLSL, mergeGeometries, prep } from './shaders.js';
import { Road, DS, HALF_W, SHOULDER, EDGE, VERGE, RAIL_OFF, WALL_OFF } from '../world/road.js';
import { BIOMES } from '../world/terrain.js';
import { hash2i, rng, clamp, lerp } from '../util.js';
import { makePoleGeometry, makeDelineatorGeometry, makeStreetLightGeometry, makeLampHeadGeometry, makeSignPostGeometry, makeFenceGeometry, makeHouseGeometry, makePebbleGeometry } from './props.js';

export const CHUNK = 100; // samples per chunk (200 m)
const CARVE = EDGE + VERGE;
const LATS = [-CARVE, -EDGE - 0.8, -EDGE, -HALF_W - 0.02, -HALF_W * 0.5, 0, HALF_W * 0.5, HALF_W + 0.02, EDGE, EDGE + 0.8, CARVE];
export const SPEED_LIMIT = [80, 60, 110, 90, 90];
const faDigits = (s) => String(s).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const FONT = 'Vazirmatn, system-ui, sans-serif';

function appendXf(list, geo, m) { const g = geo.clone(); g.applyMatrix4(m); list.push(g); }

// ---------------------------------------------------------------- signs
// static sign atlas: 4 x 2 slots of 512 px
function drawSignAtlas() {
  const S = 512;
  const cv = document.createElement('canvas'); cv.width = S * 4; cv.height = S * 2;
  const c = cv.getContext('2d');
  c.fillStyle = '#7f8388'; c.fillRect(0, 0, cv.width, cv.height);
  const slot = (k) => [(k % 4) * S, Math.floor(k / 4) * S];
  // 0/1: curve warning (yellow diamond) with a bilingual plate
  for (const k of [0, 1]) {
    const [x, y] = slot(k);
    c.save(); c.translate(x + S / 2, y + 190);
    c.rotate(Math.PI / 4);
    c.fillStyle = '#111'; c.fillRect(-128, -128, 256, 256);
    c.fillStyle = '#f6c400'; c.fillRect(-118, -118, 236, 236);
    c.restore();
    c.save(); c.translate(x + S / 2, y + 195);
    c.strokeStyle = '#111'; c.lineWidth = 26; c.lineCap = 'round';
    const dir = k === 0 ? -1 : 1;
    c.beginPath(); c.moveTo(-dir * 10, 90); c.lineTo(-dir * 10, 10); c.quadraticCurveTo(-dir * 10, -50, dir * 45, -60); c.stroke();
    c.fillStyle = '#111'; c.beginPath(); c.moveTo(dir * 95, -62); c.lineTo(dir * 40, -105); c.lineTo(dir * 40, -18); c.closePath(); c.fill();
    c.restore();
    c.fillStyle = '#f6c400'; c.fillRect(x + 56, y + 382, S - 112, 112);
    c.strokeStyle = '#111'; c.lineWidth = 8; c.strokeRect(x + 60, y + 386, S - 120, 104);
    c.fillStyle = '#111'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `800 46px ${FONT}`; c.fillText('پیچ تند', x + S / 2, y + 418);
    c.font = `800 30px ${FONT}`; c.fillText('SHARP BEND', x + S / 2, y + 466);
  }
  // 2/3: chevron boards
  for (const k of [2, 3]) {
    const [x, y] = slot(k);
    c.fillStyle = '#111'; c.fillRect(x + 56, y + 16, S - 112, S - 32);
    c.fillStyle = '#f6c400';
    const dir = k === 2 ? -1 : 1;
    for (const off of [-110, 30]) {
      c.beginPath();
      const cx = x + S / 2 + dir * (off + 40);
      c.moveTo(cx - dir * 90, y + 60); c.lineTo(cx + dir * 40, y + S / 2); c.lineTo(cx - dir * 90, y + S - 60);
      c.lineTo(cx - dir * 30, y + S - 60); c.lineTo(cx + dir * 100, y + S / 2); c.lineTo(cx - dir * 30, y + 60); c.closePath(); c.fill();
    }
  }
  // 4..7: speed limits (Persian digits large, Latin small)
  [60, 80, 90, 110].forEach((v, i) => {
    const [x, y] = slot(4 + i);
    c.fillStyle = '#fff'; c.beginPath(); c.arc(x + S / 2, y + S / 2, 240, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#d0101a'; c.lineWidth = 52; c.beginPath(); c.arc(x + S / 2, y + S / 2, 206, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#111'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `900 ${v >= 100 ? 150 : 175}px ${FONT}`; c.fillText(faDigits(v), x + S / 2, y + S / 2 - 30);
    c.font = `800 64px ${FONT}`; c.fillText(String(v), x + S / 2, y + S / 2 + 105);
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

function drawDistanceSign(lines) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
  const c = cv.getContext('2d');
  c.fillStyle = '#0b6b3a'; c.fillRect(0, 0, 1024, 512);
  c.strokeStyle = '#f2f2f2'; c.lineWidth = 14; c.strokeRect(18, 18, 988, 476);
  c.fillStyle = '#fff'; c.textBaseline = 'middle';
  lines.forEach((L, i) => {
    const y = 120 + i * 150;
    // Persian on the right (RTL), English on the left, distance in the middle
    c.textAlign = 'right'; c.font = `800 78px ${FONT}`; c.fillText(L.fa, 980, y - 22);
    c.textAlign = 'left'; c.font = `700 52px ${FONT}`; c.fillText(L.en, 48, y + 42);
    if (L.km != null) {
      c.textAlign = 'left'; c.font = `800 78px ${FONT}`; c.fillText(faDigits(L.km), 48, y - 22);
      c.textAlign = 'right'; c.font = `700 52px ${FONT}`; c.fillText(`${L.km} km`, 980, y + 42);
    }
    if (i < lines.length - 1) { c.fillStyle = 'rgba(255,255,255,0.5)'; c.fillRect(40, y + 88, 944, 4); c.fillStyle = '#fff'; }
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

function signMaterial(map) {
  return patchMaterial(new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0.05, emissive: 0xffffff, emissiveIntensity: 1 }), {
    fragPars: 'uniform float uHeadlights;',
    emissiveFrag: `float dS = length(vViewPosition); totalEmissiveRadiance = diffuseColor.rgb * (uHeadlights * uNight * 1.6 * smoothstep(170.0, 15.0, dS) + 0.04);`,
  }, 'sign');
}

export class RoadManager {
  constructor(scene, world, mats) {
    this.scene = scene; this.world = world; this.mats = mats;
    this.chunks = new Map();
    this.queue = []; this.active = null;
    this.drawDist = 900;
    this.shadows = true;
    this.detail = true;
    this.pole = makePoleGeometry();
    this.delin = makeDelineatorGeometry();
    this.street = makeStreetLightGeometry();
    this.lampHead = makeLampHeadGeometry();
    this.pebble = makePebbleGeometry();
    this.fence = makeFenceGeometry(24);
    this.houses = [
      makeHouseGeometry(6, 5, 3.2, [0.86, 0.8, 0.68], [0.55, 0.2, 0.12]),
      makeHouseGeometry(7.5, 6, 3.6, [0.92, 0.9, 0.86], [0.32, 0.34, 0.38]),
      makeHouseGeometry(5, 4.5, 2.9, [0.7, 0.55, 0.42], [0.25, 0.42, 0.3]),
    ];
    this.signAtlas = drawSignAtlas();
    this.signMat = signMaterial(this.signAtlas);
    this.postGeo = { warn: makeSignPostGeometry(1.0, 1.2, 1.0), chev: makeSignPostGeometry(0.75, 0.6, 0.9), limit: makeSignPostGeometry(0.9, 1.4, 0.9), dist: makeSignPostGeometry(3.2, 1.8, 1.6) };
    const H = HALF_W.toFixed(2), E = EDGE.toFixed(2), SH = (HALF_W + SHOULDER).toFixed(2);
    this.material = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 }), {
      tex: true,
      vertexPars: 'attribute vec2 aRd; attribute vec2 aKerb; attribute float aDirt; varying vec2 vRd; varying vec2 vKerb; varying float vDirt;',
      vertexMain: 'vRd = aRd; vKerb = aKerb; vDirt = aDirt;',
      fragPars: 'varying vec2 vRd; varying vec2 vKerb; varying float vDirt; uniform sampler2D tCarRefl; uniform float uCarRefl; uniform vec2 uResInv; uniform float uOneWay;\n' + BUMP_GLSL,
      colorFrag: /* glsl */ `
        float u = vRd.x, s = vRd.y, au = abs(u);
        vec2 p = vec2(u, s);
        float fw = max(fwidth(p.x), fwidth(p.y));
        float aaHi = 1.0 - smoothstep(0.02, 0.08, fw);
        float aaMid = 1.0 - smoothstep(0.1, 0.5, fw);
        float n = fbm3(p * vec2(0.35, 0.18));
        float dirtK = smoothstep(0.35, 0.65, vDirt);
        // ---- asphalt ----
        vec4 asp = texAR(tAsphalt, p, 0.34, 0.19, 0.04);
        vec3 asph = asp.rgb * 1.15 * (0.92 + 0.16 * n);
        float patchM = smoothstep(0.6, 0.63, fbm3(p * vec2(0.09, 0.025) + 3.0));
        asph = mix(asph, asph * 0.72 + 0.004, patchM);
        float crackN = abs(fbm3(p * vec2(0.6, 0.15) + 9.0) - 0.5);
        float crack = smoothstep(0.025, 0.0, crackN) * smoothstep(0.55, 0.75, vnoise(p * 0.2));
        asph *= 1.0 - 0.45 * crack * aaMid;
        float wear = smoothstep(0.7, 0.0, abs(au - 1.85)) + 0.6 * smoothstep(0.7, 0.0, abs(au - 3.75));
        asph *= 1.0 - 0.12 * wear;
        #if DI_Q > 0
        // v5: aggregate grain - light and dark stones in the binder (fades out before it aliases)
        float agg = dhash12(floor(p * 38.0));
        float aggK = (1.0 - smoothstep(0.003, 0.012, fw)) * (1.0 - 0.6 * wear) * (1.0 - 0.85 * uWet) * (1.0 - 0.8 * uNight); // v5.1: subtle, gone when wet (no shimmer)
        asph *= 1.0 + (step(0.95, agg) * 0.06 - step(agg, 0.05) * 0.045) * aggK;
        #endif
        // v5.1: water fills the grain -> wet asphalt reads darker and evener (the photo
        // grain's light/dark speckle read as glitter on a wet road); local mean from a far mip
        if (uWet > 0.01) { vec3 aMean = texture2D(tAsphalt, p * 0.34, 7.0).rgb; aMean *= aMean * 1.15 * (0.92 + 0.16 * n); asph = mix(asph, aMean, 0.55 * uWet); }
        asph += vec3(0.012) * smoothstep(0.9, 0.0, abs(au - 2.8)) * (1.0 - wear);
        float dash = uOneWay > 0.5 ? step(fract(s / 9.0), 0.34) : step(fract(s / 12.0), 0.5);
        float centre = (1.0 - smoothstep(0.07, 0.1, au)) * dash;
        if (uOneWay > 0.5) {
          // white lane arrows every 60 m, both lanes pointing along the road
          float ax = au - ${H} * 0.5, al = mod(s, 60.0) - 30.0;
          float shaft = step(abs(ax), 0.12) * step(-2.6, al) * step(al, 0.4);
          float head = step(0.4, al) * step(al, 2.2) * step(abs(ax), (2.2 - al) * 0.42);
          centre = max(centre, max(shaft, head));
        }
        float edgeL = 1.0 - smoothstep(0.07, 0.1, abs(au - (${H} - 0.35)));
        float paintA = max(centre, edgeL) * (0.65 + 0.35 * mix(1.0, smoothstep(0.2, 0.6, vnoise(p * vec2(6.0, 0.8))), aaHi)) * (1.0 - dirtK);
        vec3 col = mix(asph, vec3(0.8, 0.8, 0.76), paintA);
        // ---- desert dirt track ----
        vec4 dt = vec4(0.5, 0.42, 0.33, 0.5); // v6.2: forest only, dirt track never shows -> skip the fetch
        if (dirtK > 0.001) dt = texAR(tDirt, p, 0.22, 0.07, 0.02);
        float ruts = smoothstep(0.55, 0.0, abs(au - 1.6)) + smoothstep(0.55, 0.0, abs(au - 3.4));
        vec3 dirtC = dt.rgb * vec3(0.92, 0.8, 0.66) * (0.95 + 0.15 * n) * (1.0 - 0.18 * ruts);
        dirtC *= 0.94 + 0.06 * sin(s * 3.1 + n * 4.0) * (1.0 - ruts); // washboard
        vec4 gvE = texAR(tGravel, p, 0.6, 0.23, 0.05);
        #if DI_Q > 0
        dirtC *= 1.0 + (step(0.92, dhash12(floor(p * 22.0) + 3.0)) * 0.12 - 0.03) * (1.0 - smoothstep(0.006, 0.04, fw)); // pebbles
        #endif
        dirtC = mix(dirtC, gvE.rgb * vec3(1.05, 0.95, 0.8), smoothstep(3.9, 5.4, au + n) * 0.8);
        col = mix(col, dirtC, dirtK);
        float hgt = mix(asp.a, dt.a - ruts * 0.2, dirtK);
        // ---- shoulder / kerbs / verge ----
        float shoulder = smoothstep(${H}, ${H} + 0.12, au);
        #if DI_Q >= 2
        vec4 gv = texAR(tGravel, p, 0.55, 0.19, 0.05);
        #else
        vec4 gv = gvE;
        #endif
        vec3 grav = gv.rgb * 1.05 * (0.85 + 0.3 * n);
        grav *= mix(vec3(1.0), vec3(1.1, 0.96, 0.78), dirtK); // v5.1: desert verge gravel read cold blue-grey against the sand -> warm it
        float kerbSide = u < 0.0 ? vKerb.x : vKerb.y;
        float kerbBand = step(${H}, au) * (1.0 - step(${H} + 0.95, au)) * step(0.5, kerbSide) * (1.0 - dirtK);
        vec3 kerbC = mix(vec3(0.75, 0.06, 0.04), vec3(0.85, 0.85, 0.82), step(0.5, fract(s / 2.4)));
        grav = mix(grav, kerbC, kerbBand);
        col = mix(col, mix(grav, dirtC * 0.95, dirtK * 0.6), shoulder);
        hgt = mix(hgt, mix(gv.a, 0.6, kerbBand), shoulder);
        float verge = smoothstep(${E}, ${E} + 0.6, au);
        #if DI_Q > 0
        vec4 grs = texAR(tGrass, p, 0.3, 0.07, 0.02);
        #else
        vec4 grs = vec4(vec3(0.19, 0.29, 0.075) * (0.75 + 0.5 * n), 0.5);
        #endif
        vec3 vergeC = mix(grav * 0.9, grs.rgb * uBiomeGrass / vec3(0.19, 0.29, 0.075), smoothstep(0.35, 0.75, vnoise(p * 1.7) * (1.0 - dirtK)));
        col = mix(col, vergeC, verge);
        col *= 1.0 - 0.14 * smoothstep(${E} - 0.7, ${E}, au) * (1.0 - smoothstep(${E}, ${E} + 0.5, au)); // v5: corner AO where the shoulder meets the verge / wall line
        // ---- wet: darker + puddles in dips ----
        // v5: puddles collect in the worn wheel tracks and along the edges; damp halo around each
        float pudN = fbm3(p * vec2(0.22, 0.13) + 1.7) + 0.07 * wear + 0.05 * smoothstep(${H} - 1.4, ${H} - 0.2, au) - 0.04 * dirtK;
        float puddle = smoothstep(0.55, 0.6, pudN) * (1.0 - shoulder) * smoothstep(0.35, 0.8, uWet);
        float damp = smoothstep(0.46, 0.56, pudN) * (1.0 - shoulder) * uWet;
        float wet = uWet * (1.0 - verge * 0.4);
        col *= mix(1.0, mix(0.55, 0.45, dirtK), wet);
        col *= 1.0 - 0.18 * puddle;
        // ---- snow with cleared tyre tracks ----
        float tracks = smoothstep(0.45, 0.15, abs(au - 1.95)) + smoothstep(0.45, 0.15, abs(au - 3.65));
        float snowK = uSnowCover * clamp(1.0 - tracks * 0.85 + (n - 0.5) * 0.6 + shoulder * 0.8, 0.0, 1.0);
        snowK = smoothstep(0.15, 0.6, snowK) * uSnowCover;
        #if DI_Q >= 2
        vec4 sn = texAR(tSnow, p, 0.25, 0.07, 0.02);
        #else
        vec4 sn = vec4(vec3(0.8, 0.84, 0.9) * (0.92 + 0.08 * n), 0.5);
        #endif
        col = mix(col, sn.rgb, snowK);
        col = mix(col, col * vec3(0.82, 0.84, 0.88) + 0.02, uSnowCover * tracks * (1.0 - shoulder) * 0.6); // slush
        diffuseColor.rgb = col;
        float rWet = wet * (1.0 - snowK); float rPud = puddle * (1.0 - snowK); float rDamp = damp * (1.0 - snowK); float rGvA = gv.a; float rPaint = paintA * (1.0 - shoulder); float rKerb = kerbBand; float rSnow = snowK; float rDirt = dirtK; float rH = hgt; float rShoulder = shoulder; float rFw = fw;
      `,
      roughFrag: `
        roughnessFactor = mix(0.82, 0.6, rPaint);
        roughnessFactor = mix(roughnessFactor, 0.92, rDirt);
        #if DI_Q >= 2
        roughnessFactor = mix(roughnessFactor, mix(0.7, 0.98, texture2D(tGravelN, p * 0.55).a), rShoulder * (1.0 - rDirt) * (1.0 - rKerb));
        #else
        roughnessFactor = mix(roughnessFactor, mix(0.7, 0.98, rGvA), rShoulder * (1.0 - rDirt) * (1.0 - rKerb));
        #endif
        roughnessFactor = mix(roughnessFactor, 0.6, rKerb);
        roughnessFactor = mix(roughnessFactor, mix(0.22, 0.5, rDirt), rWet);
        roughnessFactor = mix(roughnessFactor, 0.12, rDamp * (1.0 - rDirt * 0.5));
        roughnessFactor = mix(roughnessFactor, 0.03, rPud);
        roughnessFactor = mix(roughnessFactor, 0.55, rSnow);
        // v5.1 specular anti-aliasing: a texel-sized wet highlight can't be resolved by a pixel far away -> widen the lobe with distance
        roughnessFactor = max(roughnessFactor, clamp(rFw * 9.0, 0.0, 0.32) * (1.0 - 0.7 * rPud));
      `,
      emissiveFrag: `
        #if DI_Q >= 2
        if (uCarRefl > 0.5) {
          // smeared along the screen vertical like a real wet-road reflection (sharper in puddles)
          vec2 ruv = gl_FragCoord.xy * uResInv;
          float sm = mix(0.018, 0.006, rPud);
          vec4 cr = texture2D(tCarRefl, ruv) * 0.4 + texture2D(tCarRefl, ruv + vec2(0.0, sm)) * 0.35 + texture2D(tCarRefl, ruv + vec2(0.0, sm * 2.2)) * 0.25;
          float kr = (rWet * 0.12 + rDamp * 0.28 + rPud * 0.75) * (1.0 - rSnow) * (1.0 - rShoulder * 0.7);
          totalEmissiveRadiance += cr.rgb * cr.a * kr;
        }
        #endif
      `,
      normalFrag: `
        if (uDetail > 0.7) {
          vec3 na = unpackN(texture2D(tAsphaltN, p * 0.34), 1.0);
          vec3 nd = na;
          if (rDirt > 0.001) nd = unpackN(texture2D(tDirtN, p * 0.22), 1.2);
          vec3 ng = unpackN(texture2D(tGravelN, p * 0.55), 1.2);
          vec3 tn = normalize(mix(mix(na, nd, rDirt), ng, rShoulder * (1.0 - rDirt * 0.5)));
          tn = normalize(mix(tn, vec3(0.0, 0.0, 1.0), clamp(rPud + rWet * 0.75 + rDamp * 0.4 + rSnow * 0.7 + (1.0 - aaMid) * 0.7 + uNight * 0.8 * (1.0 - rDirt * 0.5), 0.0, 1.0))); // v5.1: water fills the texture -> no sparkles; at night the grazing headlight turned the grain normals into black/white speckle
          normal = nmap(normal, vViewPosition, p, tn);
        }
      `,
    }, 'road');
    // additive light pools under street lights (night)
    this.poolMat = new THREE.ShaderMaterial({
      uniforms: { uNight: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uNight; varying vec2 vUv; void main(){ float d = length(vUv - 0.5) * 2.0; float a = pow(max(1.0 - d, 0.0), 2.2) * uNight * 0.55; gl_FragColor = vec4(vec3(1.0, 0.72, 0.42) * a, 1.0); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
  }

  setQuality(q) { this.drawDist = q.drawDist; this.shadows = q.shadows; this.detail = q.understorey ?? true; }

  update(cx, cz, carF, budgetMs, force = false) {
    const road = this.world.road;
    const nChunks = Math.floor((road.nReady - 1) / CHUNK);
    const want = new Map();
    const D = this.drawDist * 0.85;
    const near = road.samplesNear(cx, cz, D, []);
    const seen = new Set();
    for (const i of near) {
      const c = Math.floor(i / CHUNK);
      if (c >= nChunks || seen.has(c) || c * CHUNK < road.b + 40) continue; // never rebuild trimmed road
      seen.add(c);
      const mid = Math.min(c * CHUNK + CHUNK / 2, road.nReady - 1);
      const d = Math.hypot(road.x[(mid) - road.b] - cx, road.z[(mid) - road.b] - cz);
      want.set(c, d);
    }
    const cc = Math.floor(carF / CHUNK);
    for (let c = Math.max(Math.ceil((road.b + 40) / CHUNK), cc - 1); c <= Math.min(nChunks - 1, cc + 2); c++) if (!want.has(c)) want.set(c, 0);
    for (const [c, ch] of this.chunks) if (!want.has(c)) { this.disposeChunk(ch); this.chunks.delete(c); }
    const todo = [];
    for (const [c, d] of want) if (!this.chunks.has(c) && (!this.active || this.active.c !== c)) todo.push({ c, d });
    todo.sort((a, b) => a.d - b.d);
    this.queue = todo;
    const t0 = performance.now();
    while (performance.now() - t0 < budgetMs || force) {
      if (!this.active) {
        const w = this.queue.shift();
        if (!w) break;
        this.active = { c: w.c, gen: this.buildChunk(w.c) };
      }
      const r = this.active.gen.next();
      if (r.done) { this.chunks.set(this.active.c, r.value); this.active = null; }
    }
    return !this.active && this.queue.length === 0;
  }

  // place name for a biome run starting at sample i (deterministic)
  placeName(b, i) {
    const P = BIOMES[b].places;
    return P[Math.floor(hash2i(Math.floor(i / 400), b, this.world.seed) * P.length) % P.length];
  }
  // next biome change ahead of sample i (within the generated road)
  nextChange(i) {
    const road = this.world.road;
    const b0 = road.biome[(i) - road.b];
    for (let j = i + 1; j < road.nReady - 30; j++) if (road.biome[(j) - road.b] !== b0 && road.biome[(j + 25) - road.b] === road.biome[(j) - road.b]) return j;
    return -1;
  }
  tight(i) {
    const road = this.world.road;
    let kk = 0; for (let j = -5; j <= 5; j++) kk += road.k[(clamp(i + j, 0, road.nReady - 1)) - road.b];
    return kk / 11;
  }

  *buildChunk(c) {
    const world = this.world, road = world.road;
    const i0 = c * CHUNK, i1 = Math.min(i0 + CHUNK, road.nReady - 1);
    const ox = road.x[(i0) - road.b], oz = road.z[(i0) - road.b];
    const group = { c, objs: [], key: 'road' + c, disposables: [] };
    const rows = i1 - i0 + 1;
    const cols = LATS.length + 2; // + skirts
    const pos = new Float32Array(rows * cols * 3), nor = new Float32Array(rows * cols * 3);
    const rd = new Float32Array(rows * cols * 2), kerb = new Float32Array(rows * cols * 2), dirt = new Float32Array(rows * cols);
    const fr = {};
    for (let r = 0; r < rows; r++) {
      const i = i0 + r;
      road.frameAt(i, fr);
      let kk = 0; for (let j = -6; j <= 6; j++) kk += road.k[(clamp(i + j, 0, road.nReady - 1)) - road.b]; kk /= 13;
      const tight = Math.abs(kk) > 1 / 70;
      const kL = tight && kk < 0 ? 1 : 0, kR = tight && kk > 0 ? 1 : 0;
      for (let k = 0; k < cols; k++) {
        const li = k === 0 ? 0 : k === cols - 1 ? LATS.length - 1 : k - 1;
        const l = LATS[li];
        const skirt = k === 0 || k === cols - 1;
        const y = fr.y + Road.profile(l, fr.bank) - (skirt ? 1.4 : 0);
        const vi = r * cols + k;
        pos[vi * 3] = fr.x + fr.rx * l - ox;
        pos[vi * 3 + 1] = y;
        pos[vi * 3 + 2] = fr.z + fr.rz * l - oz;
        const e = 0.3;
        const dyl = (Road.profile(l + e, fr.bank) - Road.profile(l - e, fr.bank)) / (2 * e);
        let nx = dyl * fr.fz - fr.rz * fr.grade, ny = fr.rz * fr.fx - fr.rx * fr.fz, nz = fr.rx * fr.grade - dyl * fr.fx;
        if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const L = Math.hypot(nx, ny, nz);
        nor[vi * 3] = nx / L; nor[vi * 3 + 1] = ny / L; nor[vi * 3 + 2] = nz / L;
        rd[vi * 2] = l; rd[vi * 2 + 1] = (i * DS) % 3072;
        kerb[vi * 2] = kL; kerb[vi * 2 + 1] = kR;
        dirt[vi] = fr.dirt;
      }
    }
    for (let r = 1; r < rows; r++) for (let k = 0; k < cols; k++) {
      const vi = r * cols + k, pv = (r - 1) * cols + k;
      if (rd[vi * 2 + 1] < rd[pv * 2 + 1] - 100) rd[vi * 2 + 1] += 3072;
    }
    const idx = [];
    for (let r = 0; r < rows - 1; r++) for (let k = 0; k < cols - 1; k++) {
      const a = r * cols + k, b = a + 1, cI = a + cols, d = cI + 1;
      idx.push(a, b, cI, b, d, cI);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('aRd', new THREE.BufferAttribute(rd, 2));
    geo.setAttribute('aKerb', new THREE.BufferAttribute(kerb, 2));
    geo.setAttribute('aDirt', new THREE.BufferAttribute(dirt, 1));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.position.set(ox, 0, oz);
    mesh.receiveShadow = this.shadows;
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.layers.enable(2); // grass height map sees the road (mask 0)
    this.scene.add(mesh); group.objs.push(mesh);
    yield;

    // ---- guardrails ----
    const railParts = [];
    for (const side of [-1, 1]) {
      const flags = side < 0 ? road.railL : road.railR;
      let start = -1;
      for (let i = i0; i <= i1 + 1; i++) {
        const on = i <= i1 && flags[(i) - road.b];
        if (on && start < 0) start = i;
        if ((!on || i === i1) && start >= 0) {
          const end = on ? i : i - 1;
          if (end > start) railParts.push(this.railGeometry(start, end, side, ox, oz));
          start = -1;
        }
      }
    }
    if (railParts.length) {
      const g = mergeGeometries(railParts);
      const m = new THREE.Mesh(g, this.mats.metal);
      m.position.set(ox, 0, oz); m.castShadow = this.shadows; m.receiveShadow = this.shadows;
      m.matrixAutoUpdate = false; m.updateMatrix();
      this.scene.add(m); group.objs.push(m);
    }
    yield;

    // ---- roadside furniture ----
    const r = rng(hash2i(c, 7, world.seed) * 4294967296);
    const parts = [], retro = [], lamps = [], pools = [], buildings = [], signs = [], posts = [];
    const distSigns = [];
    const obstacles = [];
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    const place = (list, geo, i, lat, yaw = 0, s = 1, dy = 0) => {
      road.frameAt(i, fr);
      const x = fr.x + fr.rx * lat, z = fr.z + fr.rz * lat;
      const y = fr.y + Road.profile(clamp(lat, -CARVE, CARVE), fr.bank) - (Math.abs(lat) > CARVE ? 0.3 : 0) + dy;
      p.set(x - ox, y, z - oz);
      q.setFromAxisAngle(up, Math.atan2(fr.fx, fr.fz) + yaw);
      sc.set(s, s, s);
      mtx.compose(p, q, sc);
      appendXf(list, geo, mtx);
      return { x, z, y };
    };
    // a sign face: plane w x h at height y0 using atlas slot k (or its own texture)
    const face = (list, i, lat, w, h, y0, k, flip = false) => {
      const pl = new THREE.PlaneGeometry(w, h);
      const uv = pl.attributes.uv;
      if (k >= 0) {
        const u0 = (k % 4) / 4, v0 = 1 - (Math.floor(k / 4) + 1) / 2;
        for (let t = 0; t < uv.count; t++) uv.setXY(t, u0 + uv.getX(t) / 4, v0 + uv.getY(t) / 2);
      }
      pl.translate(0, y0 + h / 2, 0.005);
      const g = prep(pl, null, true);
      // signs face oncoming traffic: rotate PI so the face points toward -forward
      place(list, g, i, lat, Math.PI + (flip ? Math.PI : 0));
    };
    const signLat = EDGE + 1.0;
    for (let i = i0; i < i1; i++) {
      const b = road.biome[(i) - road.b];
      const s = i * DS;
      const track = road.dirt[(i) - road.b] > 0.5;
      // delineator posts every ~26 m where there is no rail (not on desert tracks)
      // (they mark the invisible road-edge wall; desert tracks get plain marker posts)
      if (i % 13 === 0) {
        for (const side of [-1, 1]) {
          const rail = side < 0 ? road.railL[(i) - road.b] : road.railR[(i) - road.b];
          if (!rail) { place(parts, this.delin.plain, i, side * (WALL_OFF + 0.12)); if (!track) place(retro, this.delin.retro, i, side * (WALL_OFF + 0.12), side > 0 ? 0 : Math.PI); }
        }
      }
      // curve warning ~140 m before a tight bend
      const kA = this.tight(i + 70), kB = this.tight(i + 69);
      if (Math.abs(kA) > 1 / 85 && Math.abs(kB) <= 1 / 85) {
        const left = kA < 0;
        place(posts, this.postGeo.warn, i, signLat, Math.PI);
        face(signs, i, signLat, 1.05, 1.05, 1.15, left ? 0 : 1);
        obstacles.push({ x: fr.x + fr.rx * signLat, z: fr.z + fr.rz * signLat, r: 0.12 });
      }
      // chevrons on the outside of tight bends
      const kk = this.tight(i);
      if (Math.abs(kk) > 1 / 60 && i % 8 === 0) {
        const side = kk > 0 ? -1 : 1; // outside of the bend
        const lat = side * (RAIL_OFF + 0.5);
        place(posts, this.postGeo.chev, i, lat, Math.PI);
        face(signs, i, lat, 0.75, 0.9, 0.6, kk > 0 ? 3 : 2);
      }
      // speed limit when entering a new area
      if (i > 20 && road.biome[(i) - road.b] !== road.biome[(i - 1) - road.b] && road.biome[(i + 25) - road.b] === road.biome[(i) - road.b]) {
        const lim = SPEED_LIMIT[b];
        place(posts, this.postGeo.limit, i + 8, signLat, Math.PI);
        face(signs, i + 8, signLat, 0.9, 0.9, 1.4, 4 + [60, 80, 90, 110].indexOf(lim));
      }
      // distance sign every 1.5 km: next area + km marker
      if (i % 750 === 375 && !distSigns.length) {
        const j = this.nextChange(i);
        const lines = [];
        if (j > 0) {
          const nb = road.biome[(j) - road.b];
          const [en, fa] = this.placeName(nb, j);
          lines.push({ fa, en, km: Math.max(1, Math.round((j - i) * DS / 1000)) });
        }
        const [en2, fa2] = this.placeName(b, i);
        lines.push({ fa: fa2, en: en2, km: null });
        lines.push({ fa: 'دریفت بی‌نهایت · کیلومتر ' + faDigits(Math.round(s / 1000)), en: `Infinity Drift · km ${Math.round(s / 1000)}`, km: null });
        distSigns.push({ i, lines });
      }
      // meadows / lakes: lamp posts, fences, village houses
      if (b === 4 || (b === 3 && road.lakeW[(i) - road.b] > 0.6)) {
        if (i % 22 === 0) {
          const side = (Math.floor(i / 22) & 1) ? 1 : -1;
          const lat = side * (EDGE + 1.1);
          const yaw = side > 0 ? -Math.PI / 2 : Math.PI / 2;
          const o = place(parts, this.street, i, lat, yaw);
          place(lamps, this.lampHead, i, lat, yaw);
          obstacles.push({ x: o.x, z: o.z, r: 0.2 });
          road.frameAt(i, fr);
          pools.push([fr.x + fr.rx * (side * (EDGE + 1.1 - 1.85)) - ox, o.y + 0.06, fr.z + fr.rz * (side * (EDGE + 1.1 - 1.85)) - oz, Math.atan2(fr.fx, fr.fz)]);
        }
      }
      if (b === 4) {
        if (i % 12 === 0 && hash2i(Math.floor(i / 60), 3, world.seed) < 0.55) {
          for (const side of [-1, 1]) if (!(side < 0 ? road.railL[(i) - road.b] : road.railR[(i) - road.b])) place(parts, this.fence, i + 6, side * (EDGE + 4.5));
        }
        if (i % 15 === 0 && hash2i(Math.floor(i / 120), 9, world.seed) < 0.5 && r() < 0.6) {
          const side = r() < 0.5 ? -1 : 1;
          const k = Math.floor(r() * this.houses.length);
          const lat = side * (EDGE + 16 + r() * 14);
          road.frameAt(i, fr);
          const x = fr.x + fr.rx * lat, z = fr.z + fr.rz * lat;
          let ok = true;
          for (const [a, bb] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
            const nr = road.nearest(x + fr.fx * a * 5 + fr.rx * bb * 5, z + fr.fz * a * 5 + fr.rz * bb * 5, -1, {});
            if (nr.dist < CARVE + 7) { ok = false; break; }
          }
          if (ok) {
            const gh = world.heightAt(x, z);
            const g = this.houses[k].clone();
            p.set(x - ox, gh - 0.2, z - oz); q.setFromAxisAngle(up, Math.atan2(fr.fx, fr.fz) + (side > 0 ? Math.PI / 2 : -Math.PI / 2) + (r() - 0.5) * 0.4); sc.set(1, 1, 1);
            mtx.compose(p, q, sc); g.applyMatrix4(mtx);
            buildings.push(g);
            obstacles.push({ x, z, r: 4.2 });
          }
        }
      } else if (i % 25 === 0 && b !== 3 && !track) {
        const o = place(parts, this.pole, i, EDGE + 4.2, Math.PI / 2);
        obstacles.push({ x: o.x, z: o.z, r: 0.25 });
      }
      if ((s | 0) % 400 === 0) yield;
    }
    const addMesh = (geos, mat, shadow, opts = {}) => {
      if (!geos.length) return null;
      const m = new THREE.Mesh(mergeGeometries(geos), mat);
      m.position.set(ox, 0, oz); m.castShadow = shadow && this.shadows; m.receiveShadow = this.shadows;
      m.matrixAutoUpdate = false; m.updateMatrix();
      if (opts.order) m.renderOrder = opts.order;
      this.scene.add(m); group.objs.push(m);
      return m;
    };
    // every plain-material item of the chunk (delineators, posts, houses,
    // fences, sign posts) goes into ONE mesh: one draw call per chunk
    const plainAll = parts.concat(posts);
    addMesh(retro, this.mats.retro, false);
    addMesh(lamps, this.mats.lampGlow, false);
    if (signs.length) addMesh(signs, this.signMat, true);
    for (const ds of distSigns) {
      const tex = drawDistanceSign(ds.lines);
      const mat = signMaterial(tex);
      group.disposables.push(tex, mat);
      place(plainAll, this.postGeo.dist, ds.i, signLat + 1.2, Math.PI);
      const fg = [];
      face(fg, ds.i, signLat + 1.2, 3.2, 1.6, 1.8, -1);
      addMesh(fg, mat, true);
      road.frameAt(ds.i, fr);
      obstacles.push({ x: fr.x + fr.rx * (signLat + 1.2 - 1.1), z: fr.z + fr.rz * (signLat + 1.2 - 1.1), r: 0.12 }, { x: fr.x + fr.rx * (signLat + 1.2 + 1.1), z: fr.z + fr.rz * (signLat + 1.2 + 1.1), r: 0.12 });
    }
    if (pools.length) {
      const pg = [];
      for (const [x, y, z, yaw] of pools) {
        const pl = new THREE.PlaneGeometry(14, 14); pl.rotateX(-Math.PI / 2); pl.rotateY(yaw); pl.translate(x, y, z);
        pg.push(prep(pl, null, true));
      }
      const m = new THREE.Mesh(mergeGeometries(pg), this.poolMat);
      m.position.set(ox, 0, oz); m.matrixAutoUpdate = false; m.updateMatrix(); m.renderOrder = 2;
      this.scene.add(m); group.objs.push(m);
    }
    for (const b of buildings) plainAll.push(b);
    addMesh(plainAll, this.mats.plain, true);
    // loose pebbles / gravel on the road edges (detail presets)
    if (this.detail) {
      const n = 160;
      const im = new THREE.InstancedMesh(this.pebble, this.mats.rock, n);
      const e = new THREE.Euler();
      for (let k = 0; k < n; k++) {
        const i = i0 + r() * (i1 - i0 - 1);
        road.frameAt(i, fr);
        const side = r() < 0.5 ? -1 : 1;
        const lat = side * (HALF_W + 0.1 + Math.pow(r(), 0.7) * (SHOULDER + 1.4)) * (fr.dirt > 0.5 ? 0.9 : 1);
        const x = fr.x + fr.rx * lat, z = fr.z + fr.rz * lat;
        const y = fr.y + Road.profile(lat, fr.bank) + 0.01;
        const s = 0.6 + r() * 1.6;
        p.set(x - ox, y, z - oz); e.set(r() * 0.4, r() * 6.28, r() * 0.4); q.setFromEuler(e); sc.set(s, s, s);
        mtx.compose(p, q, sc); im.setMatrixAt(k, mtx);
      }
      im.position.set(ox, 0, oz); im.receiveShadow = this.shadows; im.computeBoundingSphere();
      this.scene.add(im); group.objs.push(im);
    }
    if (obstacles.length) {
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (const o of obstacles) { x0 = Math.min(x0, o.x - o.r); z0 = Math.min(z0, o.z - o.r); x1 = Math.max(x1, o.x + o.r); z1 = Math.max(z1, o.z + o.r); }
      obstacles.bounds = [x0, z0, x1, z1];
      world.setObstacles(group.key, obstacles);
    }
    return group;
  }

  // W-beam guardrail with posts along samples [a, b] on one side
  railGeometry(a, b, side, ox, oz) {
    const road = this.world.road;
    const fr = {};
    // beam cross-section (lateral offset outward, height above base)
    const prof = [[0.0, 0.48], [0.05, 0.53], [0.02, 0.6], [0.06, 0.67], [0.0, 0.76], [-0.03, 0.74], [-0.03, 0.5]];
    const n = b - a + 1, m = prof.length;
    const pos = new Float32Array(n * m * 3);
    const col = new Float32Array(n * m * 3);
    for (let r = 0; r < n; r++) {
      road.frameAt(a + r, fr);
      const base = fr.y + Road.profile(side * RAIL_OFF, fr.bank);
      for (let k = 0; k < m; k++) {
        const lat = side * (RAIL_OFF + prof[k][0]);
        const vi = r * m + k;
        pos[vi * 3] = fr.x + fr.rx * lat - ox; pos[vi * 3 + 1] = base + prof[k][1]; pos[vi * 3 + 2] = fr.z + fr.rz * lat - oz;
        col[vi * 3] = col[vi * 3 + 1] = col[vi * 3 + 2] = 1;
      }
    }
    const idx = [];
    for (let r = 0; r < n - 1; r++) for (let k = 0; k < m - 1; k++) {
      const p0 = r * m + k, p1 = p0 + 1, p2 = p0 + m, p3 = p2 + 1;
      if (side > 0) idx.push(p0, p2, p1, p1, p2, p3); else idx.push(p0, p1, p2, p1, p3, p2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const parts = [g];
    // posts every 2 samples
    for (let i = a; i <= b; i += 2) {
      road.frameAt(i, fr);
      const lat = side * (RAIL_OFF + 0.12);
      const base = fr.y + Road.profile(side * RAIL_OFF, fr.bank);
      const post = new THREE.BoxGeometry(0.1, 1.1, 0.16);
      post.rotateY(Math.atan2(fr.fx, fr.fz));
      post.translate(fr.x + fr.rx * lat - ox, base + 0.2, fr.z + fr.rz * lat - oz);
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', post.attributes.position);
      pg.setAttribute('normal', post.attributes.normal);
      pg.setIndex(post.index);
      parts.push(pg);
    }
    const out = mergeGeometries(parts.map((p) => { const q = new THREE.BufferGeometry(); q.setAttribute('position', p.attributes.position); q.setAttribute('normal', p.attributes.normal); q.setIndex(p.index); return q; }));
    return out;
  }

  disposeChunk(ch) {
    for (const o of ch.objs) { this.scene.remove(o); o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); }
    for (const d of ch.disposables || []) d.dispose();
    this.world.removeObstacles(ch.key);
  }

  stats() { return { chunks: this.chunks.size, queue: this.queue.length }; }
}
