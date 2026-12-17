import { THREE, G, clamp, lerp, smooth, rotY, WORLD } from './core.js';

// Rendering is three.js's own: Lambert lighting, directional sun shadows (PCF soft), hemisphere sky light,
// a small pool of point lights, linear fog, ACES tone mapping and the canvas's own anti-aliasing.
// Materials only swap in how their colour is fetched (texture array layers, painted ground, character tints).
export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.15, 1600);
export let renderer;
export const TEX = {};
export const MATS = {};
// material layers (tex/mat_c.jpg + mat_a.png, 8 x 5 grid of square tiles)
export const ATL = ['grass', 'dirt', 'cobble', 'stone', 'plaster', 'timber', 'planks', 'thatch', 'tiles', 'bark', 'hay', 'rock', 'white', 'leaves', 'pine', 'cloth',
  'blades', 'brick', 'slate', 'mud', 'metal', 'mossstone', 'litter', 'gravel', 'sand', 'flowers', 'fern', 'bushleaf', 'shingles', 'darkwood', 'linen', 'reeds',
  'canopy', 'needles', 'spare1', 'spare2', 'spare3', 'spare4', 'spare5', 'spare6'];
const FOL = new Set(['leaves', 'pine', 'cloth', 'blades', 'flowers', 'fern', 'bushleaf', 'reeds']);
export const MATMAP = {};
ATL.forEach((k, i) => (MATMAP[k] = { m: FOL.has(k) ? 'AF' : 'A', t: i }));
MATMAP.cloth = { m: 'AC', t: 15 }; MATMAP.road = { m: 'AO', t: 19 }; MATMAP.floor = { m: 'AO', t: 2 }; MATMAP.emis = { m: 'A', t: 12, emis: true }; MATMAP.ground2 = { m: 'A', t: 0 };
export const LAYER = (k) => ATL.indexOf(k);

// ---------- shared state: lighting values computed from the time of day, plus a few shared textures ----------
const v4 = () => new THREE.Vector4(0, -999, 0, 0.001);
export const U = {
  uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.2).normalize() },
  uSunCol: { value: new THREE.Color(1, 0.95, 0.85) },
  uSky: { value: new THREE.Color(0.45, 0.5, 0.55) },
  uGround: { value: new THREE.Color(0.3, 0.27, 0.22) },
  uPL: { value: [v4(), v4(), v4(), v4()] },
  uPLc: { value: [new THREE.Color(0, 0, 0), new THREE.Color(0, 0, 0), new THREE.Color(0, 0, 0), new THREE.Color(0, 0, 0)] },
  uFog: { value: new THREE.Vector2(60, 700) },
  uFogCol: { value: new THREE.Color(0.6, 0.62, 0.6) },
  uSunFog: { value: new THREE.Color(0.9, 0.8, 0.6) },
  uTime: { value: 0 },
  uNPL: { value: 0 },
  uShadowOn: { value: 0 },
  uHMap: { value: null },
  uHInfo: { value: new THREE.Vector4(0, 1, 0, 0) },
  uDirect: { value: 0 },
  uWind: { value: new THREE.Vector2(0.8, 0.3) },
  uViewPos: { value: new THREE.Vector3() },
  tMat: { value: null },
  tNoise: { value: null },
  tHair: { value: null },
  // atmosphere (atmos.js drives these): x on, y daylight, z cloud-shadow strength, w lightning flash
  uAtm: { value: new THREE.Vector4(0, 1, 0, 0) },
  // height fog: x mist floor (world height), y density there, z falloff per metre, w mist whiteness
  uFogH: { value: new THREE.Vector4(0, 0, 0.1, 0) },
  uAtmSun: { value: new THREE.Vector3(0.3, 0.8, 0.2).normalize() }, uAtmSunCol: { value: new THREE.Color(1, 0.8, 0.6) },
  // cloud layer: xy drift (noise units), z coverage 0..1, w metres to noise units
  uCloudL: { value: new THREE.Vector4(0, 0, 0.35, 1 / 1400) },
  // old switches kept so settings code keeps working; they do nothing now
  uSnap: { value: new THREE.Vector2(320, 240) }, uJit: { value: 0 }, uAffine: { value: 0 },
};

// ---------- shader patching helpers ----------
const CH = THREE.ShaderChunk;
// ---------- atmosphere: every fogged material shares one fog: distance haze tinted toward the sun, mist that pools low and
// thins with height, and the shadows of drifting clouds. Materials without the uniforms fall back to plain distance fog.
export const ATM_PARS = /* glsl */`
uniform vec4 uAtm; uniform vec4 uFogH; uniform vec3 uAtmSun; uniform vec3 uAtmSunCol; uniform vec4 uCloudL; uniform sampler2D tAtmN;
float atmCloud(vec2 p) {
  vec2 q = p * uCloudL.w + uCloudL.xy;
  // a gentle warp breaks up the grid of the value noise, so clouds billow instead of looking blocky
  vec2 w = vec2(texture2D(tAtmN, q * 0.7 + 0.13).g, texture2D(tAtmN, q * 0.7 + 0.61).r) - 0.5;
  q += w * 0.35;
  float n = texture2D(tAtmN, q).r * 0.55 + texture2D(tAtmN, q * 2.13 + 0.31).g * 0.28 + texture2D(tAtmN, q * 4.7 + 0.7).b * 0.17;
  // the octaves average out, so rescale to unit spread; coverage then sets how much of the sky lies above the threshold
  float z = (n - 0.5) * 13.0, thr = 1.3 - uCloudL.z * 3.0;
  return smoothstep(thr - 0.5, thr + 1.8, z);
}
vec3 atmApply(vec3 col, vec3 wp, vec3 fogC, float fNear, float fFar) {
  vec3 r = wp - cameraPosition; float dist = length(r);
  if (uAtm.x < 0.5) return mix(col, fogC, smoothstep(fNear, fFar, dist));
  // cloud shadow: where the sun's ray to this point passes through the cloud layer
  vec2 cp = wp.xz + uAtmSun.xz / max(uAtmSun.y, 0.2) * (700.0 - wp.y);
  if (uAtm.z > 0.005) col *= 1.0 - uAtm.z * atmCloud(cp);
  vec3 rd = r / max(dist, 1e-3);
  float base = smoothstep(fNear, fFar, dist);
  // exponential height fog integrated along the view ray: thick in the hollows, thin on the hilltops
  float k = uFogH.z, ry = rd.y * k * dist;
  float hf = uFogH.y * exp(-k * (cameraPosition.y - uFogH.x)) * (abs(ry) > 1e-3 ? (1.0 - exp(-ry)) / (rd.y * k) : dist);
  hf = clamp(hf, 0.0, 8.0);
  float f = 1.0 - (1.0 - base) * exp(-hf);
  float sunA = pow(max(dot(rd, uAtmSun), 0.0), 6.0) * uAtm.y;
  vec3 fc = mix(fogC, uAtmSunCol, sunA * 0.55);
  fc = mix(fc, max(fc, vec3(dot(fc, vec3(0.333)))) * 1.06, uFogH.w * (1.0 - base));
  return mix(col, fc, f);
}`;
CH.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth; varying vec3 vAtmW;\n#endif';
CH.fog_vertex = '#ifdef USE_FOG\n vFogDepth = - mvPosition.z; vAtmW = cameraPosition + transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif';
CH.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor; varying float vFogDepth; varying vec3 vAtmW;\n #ifdef FOG_EXP2\n uniform float fogDensity;\n #else\n uniform float fogNear; uniform float fogFar;\n #endif\n' + ATM_PARS + '\n#endif';
CH.fog_fragment = '#ifdef USE_FOG\n #ifdef FOG_EXP2\n float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );\n gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );\n #else\n gl_FragColor.rgb = atmApply(gl_FragColor.rgb, vAtmW, fogColor, fogNear, fogFar);\n #endif\n#endif';
export const ATMU = () => ({ uAtm: U.uAtm, uFogH: U.uFogH, uAtmSun: U.uAtmSun, uAtmSunCol: U.uAtmSunCol, uCloudL: U.uCloudL, tAtmN: U.tNoise });
function after(src, inc, code) { const k = `#include <${inc}>`; if (!src.includes(k)) throw new Error('missing chunk ' + inc); return src.replace(k, k + '\n' + code); }
function before(src, inc, code) { const k = `#include <${inc}>`; if (!src.includes(k)) throw new Error('missing chunk ' + inc); return src.replace(k, code + '\n' + k); }
function swap(src, inc, code) { const k = `#include <${inc}>`; if (!src.includes(k)) throw new Error('missing chunk ' + inc); return src.replace(k, code); }
// the sun's direct light is scaled by sunV (shade under roofs, indoors); torches are not
const LIGHTS_BEGIN = CH.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= sunV;');
if (LIGHTS_BEGIN === CH.lights_fragment_begin) console.warn('sun shading hook not found');

// sway grows with height above the ground: for a placed plant that is its own height, for world geometry
// (crops, hedges) it is measured from the terrain under it, so nothing tall sways from far below
const WIND = /* glsl */`
  if (uWave > 0.0) {
    #if defined(USE_INSTANCING) || defined(USE_BATCHING)
      #ifdef USE_INSTANCING
        vec3 wbase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      #else
        vec3 wbase = (modelMatrix * batchingMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      #endif
      vec3 wq = wbase + transformed;
      float hgt = max(transformed.y - 0.15, 0.0);
      // a placed plant sways as one piece (its phase from its base), and the taller it is the stiffer: a tree's trunk bends
      // less per metre than a bush, and only a little leaf flutter rides on it, so crowns don't wobble like jelly
      vec3 wp = wbase; float bendK = 1.0 / (1.0 + hgt * 0.12), flutK = bendK * bendK;
    #else
      vec3 wq = (modelMatrix * vec4(transformed, 1.0)).xyz;
      float hgt = clamp(wq.y - texture2D(uHMap, (wq.xz - uHInfo.xx) / uHInfo.y).r - 0.15, 0.0, 2.5);
      vec3 wp = wq; float bendK = 1.0, flutK = 1.0;
    #endif
    float ph = uTime * 1.6 + wp.x * 0.35 + wp.z * 0.27;
    vec2 sw = uWind * (sin(ph) * 0.7 + sin(ph * 2.3 + 1.7) * 0.3) * bendK + vec2(sin(uTime * 4.1 + wq.x * 3.1 + wq.y * 2.0), cos(uTime * 3.7 + wq.z * 2.9)) * 0.25 * flutK;
    transformed.xz += sw * uWave * hgt;
  }`;
// distance ranges for batched plants: uLod = (fade-in start, fade-in end, fade-out start, fade-out end) in metres.
// Inside a fade the instance dissolves with a screen-space dither, so a near model and its far stand-in cross over
// pixel by pixel instead of swapping at a line.
const LODV = /* glsl */`
  #if defined(LOD) && defined(USE_INSTANCING)
    vec3 lodP = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float lodD = distance(lodP.xz, uViewPos.xz);
    vLodF = smoothstep(uLod.x, uLod.y, lodD) * (1.0 - smoothstep(uLod.z, uLod.w, lodD));
    if (vLodF <= LOD_MIN) transformed *= 0.0;
  #endif`;
const LODP = '#ifdef LOD\nuniform vec4 uLod; uniform vec3 uViewPos; varying float vLodF;\n#endif\n';
const LODF = /* glsl */`
  #ifdef LOD
    float lodN = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (uLod.x > 0.0) lodN = 1.0 - lodN;
    if (vLodF < 0.999 && lodN >= vLodF) discard;
  #endif`;
const GRASS_PARS = /* glsl */`
#ifdef GRASS
attribute vec2 aOff; uniform sampler2D uGMask; uniform vec4 uGInfo; uniform vec2 uGRing; uniform float uGMode;
float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
#endif`;
// grass: each instance is a cell of a grid that travels with the camera; the mask says what grows there
const GRASS_BEGIN = /* glsl */`
  vec2 cellO = (floor(cameraPosition.xz / uGInfo.x) + aOff) * uGInfo.x;
  float r1 = gh(cellO), r2 = gh(cellO + 3.7), r3 = gh(cellO + 9.1), r4 = gh(cellO + 1.3);
  vec2 gxz = cellO + vec2(r1, r2) * uGInfo.x;
  vec4 gm = texture2D(uGMask, (gxz - uGInfo.zz) / uGInfo.w);
  float gdist = length(gxz - cameraPosition.xz);
  float gfade = smoothstep(uGInfo.y, uGInfo.y * 0.75, gdist);
  if (uGRing.x > 0.0) gfade *= smoothstep(uGRing.x * 0.85, uGRing.x * 1.15, gdist);
  float gtile = 16.0, gs = (0.65 + 0.7 * r2) * max(uGRing.y, 1.0), keep = step(r3, gm.r);
  if (r4 < gm.g) { gtile = 26.0; gs *= 1.4; keep = 1.0; }
  else if (r4 < gm.g + gm.b) { gtile = 31.0; gs *= 1.6; keep = 1.0; }
  else if (keep > 0.5 && r4 > 1.0 - gm.a * 0.35) { gtile = 25.0; gs *= 0.9; }
  // blades draw the plain grass; the card field draws only the ferns, reeds and flowers
  if (uGMode < 0.5) { if (gtile != 16.0) keep = 0.0; } else { if (gtile == 16.0) keep = 0.0; }
  gs *= keep * gfade;
  float ga = r1 * 6.2831, gc = cos(ga), gsn = sin(ga);
  vec3 transformed = vec3(gc * position.x + gsn * position.z, position.y, -gsn * position.x + gc * position.z) * gs;
  float gy = texture2D(uHMap, (gxz - uHInfo.xx) / uHInfo.y).r;
  vec3 gLocal = transformed;
  transformed += vec3(gxz.x, gy - 0.04, gxz.y);`;

// ---------- world materials: Lambert with the colour taken from a texture-array layer or a plain texture ----------
// Vertex colour (sRGB) tints the texture; its alpha is sun visibility (below 1 = shaded) or > 1.5 for things that glow.
const FOLIAGE = [];
function psxCompile(sh) {
  const u = this.uniforms;
  for (const k in u) sh.uniforms[k] = u[k];
  Object.assign(sh.uniforms, ATMU());
  let v = sh.vertexShader, f = sh.fragmentShader;
  v = /* glsl */`
attribute vec4 color;
uniform vec2 uUvOff; uniform float uWave; uniform float uTime; uniform vec2 uWind; uniform sampler2D uHMap; uniform vec4 uHInfo;
varying vec4 vCol; varying vec2 vAUv; varying vec3 vWPos; varying vec3 vWN;
#if defined(ATLAS) || defined(GRASS)
flat varying float vTile;
#endif
#ifdef ATLAS
attribute float aT;
#endif
${GRASS_PARS}
` + LODP + v;
  v = after(v, 'uv_vertex', `vAUv = uv + uUvOff; vCol = vec4(pow(max(color.rgb, 0.0), vec3(2.2)), color.a);
  #ifdef ATLAS
    vTile = aT;
  #endif`);
  if (this.defines.GRASS !== undefined) {
    v = swap(v, 'beginnormal_vertex', 'vec3 objectNormal = normalize(mix(normal, vec3(0.0, 1.0, 0.0), 0.65));');
    v = swap(v, 'begin_vertex', GRASS_BEGIN + /* glsl */`
  vTile = uGMode < 0.5 ? aT : gtile;
  if (uGMode < 0.5) vCol.rgb *= mix(vec3(0.82, 0.86, 0.8), vec3(1.1, 1.06, 0.92), r3) * mix(0.9, 1.08, r4);
  float ghgt = max(gLocal.y - 0.05, 0.0), gph = uTime * 1.6 + gxz.x * 0.35 + gxz.y * 0.27;
  vec2 gsw = uWind * (sin(gph) * 0.7 + sin(gph * 2.3 + 1.7) * 0.3) + vec2(sin(uTime * 4.1 + gxz.x * 3.1), cos(uTime * 3.7 + gxz.y * 2.9)) * 0.25;
  transformed.xz += gsw * uWave * ghgt;`);
  } else {
    v = after(v, 'begin_vertex', WIND + LODV.replace('LOD_MIN', '0.0'));
  }
  v = after(v, 'defaultnormal_vertex', 'vWN = normalize(mat3(modelMatrix) * objectNormal);');
  v = after(v, 'project_vertex', `
  #if defined(USE_INSTANCING)
    vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  #elif defined(USE_BATCHING)
    vWPos = (modelMatrix * batchingMatrix * vec4(transformed, 1.0)).xyz;
  #else
    vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #endif`);
  f = /* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray tMat; uniform sampler2D tMap;
uniform float uAlpha; uniform float uSunMul; uniform float uEmis; uniform float uTransl; uniform float uContact; uniform vec3 uSunCol;
uniform sampler2D uHMap; uniform vec4 uHInfo;
varying vec4 vCol; varying vec2 vAUv; varying vec3 vWPos; varying vec3 vWN;
#if defined(ATLAS) || defined(GRASS)
flat varying float vTile;
#endif
#ifdef LOD
uniform vec4 uLod; varying float vLodF;
#endif
float contactAO(vec3 wp, vec3 n) {
  if (uHInfo.z < 0.5 || uContact <= 0.0) return 1.0;
  float h = texture2D(uHMap, (wp.xz - uHInfo.xx) / uHInfo.y).r;
  float k = smoothstep(-0.1, 1.4, wp.y - h);
  return mix(mix(0.45, 1.0, k), 1.0, smoothstep(0.72, 0.96, n.y));
}
` + f;
  f = swap(f, 'map_fragment', LODF + /* glsl */`
  #if defined(ATLAS) || defined(GRASS)
    vec4 tx = texture(tMat, vec3(vAUv, floor(vTile + 0.5)));
    #ifdef USE_ALPHATEST
      vec2 tsz = vec2(textureSize(tMat, 0).xy);
      vec2 tdx = dFdx(vAUv * tsz), tdy = dFdy(vAUv * tsz);
      tx.a *= 1.0 + max(0.5 * log2(max(dot(tdx, tdx), dot(tdy, tdy))), 0.0) * 0.28;
    #endif
  #else
    vec4 tx = texture2D(tMap, vAUv);
  #endif
  diffuseColor *= vec4(tx.rgb * vCol.rgb, tx.a * uAlpha);`);
  if (this.alphaTest > 0 || this.defines.GRASS !== undefined) f = after(f, 'normal_fragment_begin', 'normal *= faceDirection;');   // foliage keeps its outward normals on both faces
  f = after(f, 'emissivemap_fragment', 'float glowV = step(1.5, vCol.a); totalEmissiveRadiance += diffuseColor.rgb * (uEmis * 1.6 + glowV * 2.4);');
  f = swap(f, 'lights_fragment_begin', 'float sunV = min(vCol.a, 1.0) * uSunMul; float cao = contactAO(vWPos, normalize(vWN));\n' + LIGHTS_BEGIN);
  f = after(f, 'lights_fragment_end', /* glsl */`
  reflectedLight.indirectDiffuse *= (0.3 + 0.7 * sunV) * cao;
  #ifdef CAVE
  reflectedLight.indirectDiffuse *= mix(0.1, 1.0, sunV);   // underground the sky's light reaches only near the mouth
  #endif
  reflectedLight.directDiffuse *= mix(1.0, cao, 0.4);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * uTransl * 0.3 * sunV;
  if (glowV > 0.5) { reflectedLight.directDiffuse = vec3(0.0); reflectedLight.indirectDiffuse = vec3(0.0); }`);
  sh.vertexShader = v; sh.fragmentShader = f;
}
// depth twin for shadow casting: same layer alpha cut-out (only when alphaTest > 0) and the same wind
function depthCompile(sh) {
  const u = this.uniforms, hasAlpha = this.alphaTest > 0;
  for (const k in u) sh.uniforms[k] = u[k];
  let v = sh.vertexShader, f = sh.fragmentShader;
  v = LODP + `uniform float uWave; uniform float uTime; uniform vec2 uWind; uniform sampler2D uHMap; uniform vec4 uHInfo;
${hasAlpha ? `uniform vec2 uUvOff; varying vec2 vAUv;
#ifdef ATLAS
attribute float aT; flat varying float vTile;
#endif` : ''}
` + v;
  if (hasAlpha) v = after(v, 'uv_vertex', 'vAUv = uv + uUvOff;\n#ifdef ATLAS\n vTile = aT;\n#endif');
  v = after(v, 'begin_vertex', WIND + LODV.replace('LOD_MIN', '0.5'));
  if (hasAlpha) {
    f = `precision highp sampler2DArray; uniform sampler2DArray tMat; uniform sampler2D tMap; varying vec2 vAUv;
#ifdef LOD
varying float vLodF;
#endif
#ifdef ATLAS
flat varying float vTile;
#endif
` + f;
    f = swap(f, 'map_fragment', `
  #ifdef ATLAS
    diffuseColor.a = texture(tMat, vec3(vAUv, floor(vTile + 0.5))).a;
  #else
    diffuseColor.a = texture2D(tMap, vAUv).a;
  #endif`);
  }
  sh.vertexShader = v; sh.fragmentShader = f;
}
// geometry made outside the Builder may lack the colour channel; give it white
function ensureColor(_r, _s, _c, geometry) {
  if (geometry.attributes.color || !geometry.attributes.position) return;
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 4).fill(1), 4));
}
export function psx(map, o = {}) {
  const m = new THREE.MeshLambertMaterial({
    transparent: !!o.transparent, side: o.side ?? THREE.FrontSide, depthWrite: o.depthWrite ?? true,
  });
  m.uniforms = {
    tMap: { value: map || TEX.white }, uAlpha: { value: o.alpha ?? 1 }, uSunMul: { value: 1 }, uUvOff: { value: new THREE.Vector2() },
    uEmis: { value: o.emis ?? 0 }, uWave: { value: o.wave ?? 0 }, uTransl: { value: o.transl ?? 0 }, uContact: { value: o.contact ?? 0 },
    uA2C: { value: 0 }, uNorm: { value: 0 }, uAlphaTest: { value: o.alphaTest ?? 0 },
    tMat: U.tMat, uTime: U.uTime, uWind: U.uWind, uSunCol: U.uSunCol, uHMap: U.uHMap, uHInfo: U.uHInfo,
    ...(o.uniforms || {}),
  };
  m.defines = { ...(o.atlas ? { ATLAS: '' } : {}), ...(o.defines || {}) };
  if (o.alphaTest) m.alphaTest = o.alphaTest;
  if (o.polyOff) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; }
  m.onBeforeCompile = psxCompile;
  m.customProgramCacheKey = () => 'psx';
  m.onBeforeRender = ensureColor;
  m.userData.cast = !o.transparent && !o.noCast;
  m.userData.psx = true;
  if (o.alphaTest || o.wave) {   // a shadow twin with the same cut-out (if alpha-tested) and the same sway
    const d = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      side: o.alphaTest ? THREE.DoubleSide : (o.side ?? THREE.FrontSide),
    });
    d.uniforms = { tMat: U.tMat, tMap: m.uniforms.tMap, uUvOff: m.uniforms.uUvOff, uWave: m.uniforms.uWave, uTime: U.uTime, uWind: U.uWind, uViewPos: U.uViewPos, uHMap: U.uHMap, uHInfo: U.uHInfo, uLod: m.uniforms.uLod || { value: new THREE.Vector4(-1, 0, 1e6, 2e6) } };
    d.defines = { ...(o.atlas ? { ATLAS: '' } : {}), ...(m.defines.LOD !== undefined ? { LOD: '' } : {}) };
    if (o.alphaTest) d.alphaTest = 0.5;
    d.onBeforeCompile = depthCompile;
    d.customProgramCacheKey = () => (o.alphaTest ? 'psxdepth_a' : 'psxdepth_o');
    m.userData.depth = d;
    if (o.alphaTest) FOLIAGE.push(m);
  }
  return m;
}

// ---------- terrain: grass everywhere, other grounds painted over it from two splat maps ----------
// tSplatA (natural, 2 m texels): r dirt, g rock, b forest litter, a sand
// tSplatB (made ground, 0.5 m texels): r road, g cobbles, b field soil, a flagstones
export function terrainMaterial() {
  const m = new THREE.MeshLambertMaterial();
  m.uniforms = { tMat: U.tMat, tNoise: U.tNoise, tSplatA: { value: TEX.white }, tSplatB: { value: TEX.white }, uWorld: { value: WORLD } };
  m.onBeforeCompile = function (sh) {
    for (const k in this.uniforms) sh.uniforms[k] = this.uniforms[k];
    Object.assign(sh.uniforms, ATMU());
    let v = sh.vertexShader, f = sh.fragmentShader;
    v = 'attribute vec3 aTint; varying vec3 vTint; varying vec3 vWPos;\n' + v;
    v = after(v, 'project_vertex', 'vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vTint = aTint;');
    f = /* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray tMat; uniform sampler2D tNoise; uniform sampler2D tSplatA; uniform sampler2D tSplatB; uniform float uWorld;
varying vec3 vTint; varying vec3 vWPos;
` + f;
    f = swap(f, 'map_fragment', /* glsl */`
  vec2 uv = vWPos.xz / 3.5;
  float macro = texture2D(tNoise, vWPos.xz / 61.0).r, macro2 = texture2D(tNoise, vWPos.xz / 17.0 + 0.37).g, micro = texture2D(tNoise, vWPos.xz / 3.1).b;
  // two scales of grass so it doesn't tile
  vec4 col = mix(texture(tMat, vec3(uv, 0.0)), texture(tMat, vec3(uv * 0.37 + 0.21, 0.0)), smoothstep(0.35, 0.65, macro) * 0.6);
  float hg = dot(col.rgb, vec3(0.33)) + 0.1;
  vec2 suv = (vWPos.xz + uWorld) / (2.0 * uWorld);
  vec4 sa = texture2D(tSplatA, suv), sb = texture2D(tSplatB, suv);
  // each layer is height-blended over what is below it, so edges follow stones and clods rather than a blur
  #define LAYER(w, idx, s, sharp) if (w > 0.01) { vec4 a = texture(tMat, vec3(uv * s, idx)); float ha = dot(a.rgb, vec3(0.33)) + w * 1.25 - 0.45 + (macro2 - 0.5) * 0.35 + (micro - 0.5) * 0.2; float k = smoothstep(-sharp, sharp, ha - hg) * smoothstep(0.0, 0.18, w); col = mix(col, a, k); hg = mix(hg, ha, k); }
  LAYER(sa.r, 1.0, 1.4, 0.06)
  LAYER(sa.b, 22.0, 1.9, 0.06)
  LAYER(sa.a, 24.0, 1.0, 0.06)
  LAYER(sa.g, 11.0, 0.45, 0.06)
  LAYER(sb.b, 1.0, 1.4, 0.05)
  LAYER(sb.r, 19.0, 1.7, 0.04)
  LAYER(sb.g, 2.0, 2.06, 0.03)
  LAYER(sb.a, 3.0, 1.2, 0.03)
  diffuseColor.rgb *= col.rgb * pow(max(vTint, 0.0), vec3(2.2)) * (0.88 + 0.24 * macro);`);
    sh.vertexShader = v; sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'terrain';
  m.userData.cast = false;
  return m;
}

// ---------- water: sky reflection, ripples, sun glint (its own small shader; fog and tone mapping as three does them) ----------
const WATER_VS = /* glsl */`varying vec3 vWP; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const WATER_FS = /* glsl */`
uniform sampler2D tNoise; uniform vec3 uZen; uniform vec3 uHor; uniform float uTime; uniform sampler2D tFlow; uniform float uWorld;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec2 uFog; uniform vec3 uFogCol;
uniform vec4 uPL[4]; uniform vec3 uPLc[4]; uniform int uNPL;
varying vec3 vWP;
${ATM_PARS}
float hgt(vec2 p) { return texture2D(tNoise, p / 9.0 + vec2(uTime * 0.012, uTime * 0.007)).r * 0.6 + texture2D(tNoise, p / 4.3 - vec2(uTime * 0.017, -uTime * 0.011)).g * 0.4; }
// ripples carried along the river's current: two copies drift with the flow, each faded out as it resets
float hgtF(vec2 p, vec2 fl) {
  float c0 = fract(uTime * 0.2), c1 = fract(uTime * 0.2 + 0.5), w = abs(c0 * 2.0 - 1.0);
  return mix(hgt(p - fl * c0 * 5.0), hgt(p - fl * c1 * 5.0 + 3.7), w);
}
void main(){
  vec2 p = vWP.xz; float e = 0.08;
  vec2 fl = (texture2D(tFlow, (p + uWorld) / (2.0 * uWorld)).rg - 0.5) * 4.0;
  float h0 = hgtF(p, fl), hx = hgtF(p + vec2(e, 0.0), fl), hz = hgtF(p + vec2(0.0, e), fl);
  vec3 N = normalize(vec3(-(hx - h0) / e * 0.09, 1.0, -(hz - h0) / e * 0.09));
  vec3 V = normalize(cameraPosition - vWP);
  float fr = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uHor, uZen, pow(clamp(R.y, 0.0, 1.0), 0.5));
  vec3 deep = pow(vec3(0.1, 0.17, 0.16), vec3(2.2)) * (uSky * 0.8 + uSunCol * max(uSunDir.y, 0.0) * 0.35);
  vec3 c = mix(deep, sky, fr);
  c += uSunCol * pow(max(dot(R, uSunDir), 0.0), 220.0) * 6.0;
  for (int i = 0; i < 4; i++) { if (i >= uNPL) break; vec3 d = uPL[i].xyz - vWP; float dl = length(d); float a = clamp(1.0 - dl / (uPL[i].w * 1.6), 0.0, 1.0); c += uPLc[i] * a * a * (0.15 + pow(max(dot(R, d / dl), 0.0), 40.0) * 2.0); }
  float d = length(vWP - cameraPosition);
  c = atmApply(c, vWP, uFogCol, uFog.x, uFog.y);
  gl_FragColor = vec4(c, mix(0.78, 0.97, fr));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ---------- characters: painted body atlas + per-figure colours for each painted region ----------
// Lambert lighting; the colour comes from the body texture's region index and the figure's tints
// a top's neckline round the base body's neck (rig.js neckField works the same field per vertex, for cutting clothes)
export const NECK = { y0: 1.6, zc: -0.01, ax: 0.095, az: 0.1, zb: 0.075, h: 0.1 };
const glf = (x) => x.toFixed(4);
const CHAR_FS_PARS = /* glsl */`
uniform sampler2D tBody; uniform sampler2D tNoise; uniform sampler2D tHair; uniform vec3 uTint[23]; uniform float uSunMul; uniform float uBlood; uniform float uSeed; uniform vec3 uRim;
varying vec2 vCUv; varying float vAO; flat varying float vReg; flat varying float vDet;
// hose painted up past the top of a skirt or coat shows that garment's colour instead
vec3 regTint(ivec2 p) { int id = int(texelFetch(tBody, clamp(p, ivec2(0), ivec2(1023)), 0).g * 15.9375); if ((id == 5 || id == 6) && vRestY > uHoseTop) id = 2; return uTint[id]; }
vec3 tintAt(vec2 uv) {
  vec2 px = uv * 1024.0 - 0.5; ivec2 i = ivec2(floor(px)); vec2 f = fract(px);
  return mix(mix(regTint(i), regTint(i + ivec2(1, 0)), f.x), mix(regTint(i + ivec2(0, 1)), regTint(i + ivec2(1, 1)), f.x), f.y);
}
// the neckline of a top: the atlas's own skin / shirt / sleeve edge round the neck and shoulders is ragged, so there the line
// is drawn from a field instead: skin above it, the shirt (or its sleeve) below, cov of the way. The field (rig.js neckField) is
// worked here per pixel from the point's place on the base body (vNeckP, w 2 on a body), so the line runs smooth through the
// triangles; it is about 0.1 per centimetre, > 0 above the line
varying vec4 vNeckP; float vNeck;
float neckField(vec3 p) {
  float dz = p.z - ${glf(NECK.zc)};
  float chin = dz > 0.0 ? max(0.0, p.y - ${glf(NECK.y0 + 0.015)}) : 0.0;
  return 1.0 - length(vec2(p.x / ${glf(NECK.ax)}, dz / (dz > 0.0 ? ${glf(NECK.az)} : ${glf(NECK.zb)}))) + (p.y - ${glf(NECK.y0)}) / ${glf(NECK.h)} + chin * (10.0 + chin * 600.0);
}
vec3 regTintN(ivec2 p, float cov) {
  int id = int(texelFetch(tBody, clamp(p, ivec2(0), ivec2(1023)), 0).g * 15.9375);
  if ((id == 5 || id == 6) && vRestY > uHoseTop) id = 2;
  // bare skin (and the stubble painted down a man's throat) under the line is shirt; shirt or sleeve over it is skin
  if (id == 0 || id == 2 || id == 3 || id == 12) {
    // stubble painted down the throat fades out above the line instead of ending in the atlas's ragged edge
    vec3 bare = id == 12 ? mix(uTint[0], uTint[12], smoothstep(0.3, 1.1, vNeck)) : uTint[0];
    return mix(bare, uTint[id == 3 ? 3 : 2], cov);
  }
  return uTint[id];
}
float neckCov() { float fw = max(fwidth(vNeck), 1e-4); return 1.0 - smoothstep(-fw, fw, vNeck); }
vec3 neckTint(vec2 uv, float cov) {
  vec2 px = uv * 1024.0 - 0.5; ivec2 i = ivec2(floor(px)); vec2 f = fract(px);
  vec3 t = mix(mix(regTintN(i, cov), regTintN(i + ivec2(1, 0), cov), f.x), mix(regTintN(i + ivec2(0, 1), cov), regTintN(i + ivec2(1, 1), cov), f.x), f.y);
  // a darker hem just inside the edge, where the shirt is not the colour of the skin
  float hem = smoothstep(-0.1, -0.07, vNeck) * cov * clamp(length(uTint[2] - uTint[0]) * 5.0, 0.0, 1.0);
  return t * (1.0 - 0.22 * hem);
}
// procedural surface for clothing pieces (uv in metres): x detail, y gloss, z brass mix
vec3 detailF(float d, vec2 uv) {
  float n = texture2D(tNoise, uv * 1.7).r - 0.5, n2 = texture2D(tNoise, uv * 6.0).g - 0.5;
  float weave = 0.035 * sin(uv.x * 900.0) * sin(uv.y * 900.0);
  if (d < 1.5) return vec3(0.5 + weave + n * 0.14 + n2 * 0.05, 0.04, 0.0);
  if (d < 2.5) { float l = min(abs(fract((uv.x + uv.y) * 11.0) - 0.5), abs(fract((uv.x - uv.y) * 11.0) - 0.5)); return vec3(0.4 + 0.12 * smoothstep(0.0, 0.16, l) + weave + n * 0.08, 0.04, 0.0); }
  if (d < 3.5) { vec2 q = uv * vec2(150.0, 190.0); q.x += mod(floor(q.y), 2.0) * 0.5; vec2 f = fract(q) - 0.5; float r = length(f * vec2(1.0, 1.15)); float ring = 1.0 - smoothstep(0.08, 0.2, abs(r - 0.3)); return vec3(0.34 + 0.22 * ring + n * 0.08, 0.35 + 0.35 * ring, 0.0); }
  if (d < 4.5) return vec3(0.48 + n * 0.16 + n2 * 0.08, 0.28, 0.0);
  if (d < 5.5) return vec3(0.56 + n * 0.06 + n2 * 0.04, 0.75, 0.0);
  if (d < 6.5) return vec3(0.56 + n2 * 0.08, 0.7, 0.0);
  if (d < 7.5) return vec3(0.44 + 0.14 * sin(uv.x * 120.0 + uv.y * 380.0) + n * 0.06, 0.05, 0.0);
  if (d > 9.5) {
    // Layered Medieval Shells: bold hand-painted matte oil-brush grooves & dry-brush streaks (tHair.r)
    // and carved ragged medieval lock-tooth alpha cutout in tHair.b for outer shell layers (d > 10.5)
    vec3 ht = texture2D(tHair, uv).rgb;
    float texMul = clamp(0.32 + ht.r * 1.18, 0.22, 1.55);
    float rootK = mix(0.48, 1.0, smoothstep(0.0, 0.34, uv.y));
    float tipK = mix(1.0, 1.10, smoothstep(0.58, 1.0, uv.y));
    return vec3(0.45 * texMul * rootK * tipK, 0.10, ht.b);
  }
  if (d > 8.5) return vec3(0.27 + n * 0.1 + n2 * 0.05, 0.2, 0.0);   // a shoe's sole: leather, darker
  vec2 q = fract(uv * vec2(14.0, 11.0)) - 0.5; float rv = 1.0 - smoothstep(0.1, 0.16, length(q));
  return vec3(0.46 + n * 0.12 + rv * 0.25, mix(0.25, 0.7, rv), rv);
}`;
const CHAR_LEGS = /* glsl */`
uniform vec3 uLegP[6]; uniform vec4 uLegR;
#ifdef USE_SKINNING
vec3 jointAt(float b, vec3 rest) { return (bindMatrixInverse * getBoneMatrix(b) * bindMatrix * vec4(rest, 1.0)).xyz; }
// out of a tapered capsule, eased: deep points land on its skin, points just outside move a little, far points not at all
vec3 capOut(vec3 P, vec3 A, vec3 B, float ra, float rb) {
  vec3 ab = B - A; float t = clamp(dot(P - A, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  vec3 C = A + ab * t, d = P - C; float dist = length(d), r = mix(ra, rb, t), x = dist - r, k = uLegR.w;
  if (x >= k || dist < 1e-4) return P;
  float nd = r + k * exp((x - k) / k);
  return C + d * (nd / dist);
}
vec3 legPush(vec3 P) {
  for (int s = 0; s < 2; s++) {
    float th = s == 0 ? 11.0 : 13.0, sh = th + 1.0;
    vec3 H = jointAt(th, uLegP[s * 3]), K = jointAt(sh, uLegP[s * 3 + 1]), F = jointAt(sh, uLegP[s * 3 + 2]);
    P = capOut(P, H, K, uLegR.x, uLegR.y);
    P = capOut(P, K, F, uLegR.y, uLegR.z);
  }
  return P;
}
#else
vec3 legPush(vec3 P) { return P; }
#endif
`;
export function charMaterial() {
  if (!U.tHair.value) { TEX.hairMed = hairMedTex(); U.tHair.value = TEX.hairMed; }
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  m.uniforms = {
    tBody: { value: TEX.body || TEX.white }, tNoise: U.tNoise, tHair: U.tHair, uTint: { value: Array.from({ length: 23 }, () => new THREE.Color(1, 0, 1)) },
    uSunMul: { value: 1 }, uBlood: { value: 0 }, uSeed: { value: 0 }, uRim: U.uSky,
    // leg capsules (rest-pose hip, knee, ankle per side; radii thigh, knee, ankle, softness), set by the rig
    uHoseTop: { value: 99 },
    uLegP: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, -9, 0)) }, uLegR: { value: new THREE.Vector4(0, 0, 0, 0.03) },
    // how far each hand (left, right) is closed into the fist baked in aFist (rig.js)
    uFist: { value: new THREE.Vector2(0, 0) },
    // ultra-low-cost spring-pendulum hair physics (hair.js): sway (x,y,z,flutter) + local wind (x,y,z,phase)
    uHairSway: { value: new THREE.Vector4(0, 0, 0, 0) },
    uHairWind: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  m.onBeforeCompile = function (sh) {
    for (const k in this.uniforms) sh.uniforms[k] = this.uniforms[k];
    Object.assign(sh.uniforms, ATMU());
    let v = sh.vertexShader, f = sh.fragmentShader;
    v = 'attribute float aAO; attribute float aReg; attribute float aDet; attribute float aCol; attribute vec4 aFist; attribute vec3 aFistN; attribute vec4 aNeckP; uniform vec2 uFist; uniform vec4 uHairSway; uniform vec4 uHairWind; varying vec4 vNeckP; varying vec2 vCUv; varying float vAO; flat varying float vReg; flat varying float vDet; varying float vRestY;\n' + v;
    v = after(v, 'skinning_pars_vertex', CHAR_LEGS);
    // closed hands: the fist's offsets blended in before skinning
    v = after(v, 'beginnormal_vertex', 'float fistK = aFist.w > 0.5 ? uFist.x : aFist.w < -0.5 ? uFist.y : 0.0; objectNormal = normalize(objectNormal + aFistN * fistK);');
    v = after(v, 'begin_vertex', /* glsl */`
      transformed += aFist.xyz * fistK;
      if (aNeckP.w > 0.5 && aNeckP.w < 1.5) {
        float hFlex = aNeckP.x;
        float hPh = aNeckP.y;
        float hBias = aNeckP.z;
        float hWave = sin(uHairWind.w + hPh - hFlex * 3.1) * 0.65 + sin(uHairWind.w * 1.73 + hPh * 2.1) * 0.35;
        vec3 hDisp = uHairSway.xyz + uHairWind.xyz * (0.45 + 0.55 * hWave) + vec3(hWave * uHairSway.w * 0.017, 0.0, -abs(hWave) * uHairSway.w * 0.011);
        // keep back hair / braids / ponytails from ever swinging forward through the neck or torso
        if (hBias < -0.25) hDisp.z = min(hDisp.z, 0.006);
        // keep front-hanging long beards & shoulder braids from ever swinging backward into the chest/neck
        if (hBias > 0.65) hDisp.z = max(hDisp.z, -0.004);
        // keep side locks gliding outward & back around the shoulders instead of cutting inward
        float hSideIn = (1.0 - abs(hBias)) * max(0.0, -sign(position.x) * hDisp.x);
        hDisp.x += sign(position.x) * hSideIn * 0.72;
        hDisp.z -= hSideIn * 0.48;
        vec3 hd = hDisp * hFlex;
        // pendulum arc lift: swinging outward arcs slightly upward instead of stretching downward
        hd.y += min(0.055, (hd.x * hd.x + hd.z * hd.z) * 1.65);
        transformed += hd;
      }`);
    // cloth over the legs is pushed out of the thighs and shins, so a striding knee lifts the skirt instead of poking through it
    v = after(v, 'skinning_vertex', 'if (aCol > 0.0) transformed = mix(transformed, legPush(transformed), aCol);');
    v = after(v, 'uv_vertex', 'vCUv = uv; vAO = aAO; vReg = aReg; vDet = aDet; vRestY = position.y; vNeckP = aNeckP;');
    f = 'uniform float uHoseTop; varying float vRestY;\n' + CHAR_FS_PARS + '\n' + f;
    f = swap(f, 'map_fragment', /* glsl */`
  vec3 tint; float R, gloss;
  vNeck = vNeckP.w > 1.5 ? neckField(vNeckP.xyz) : -99.0;
  float nCov = neckCov();
  if (vReg < -0.5) {
    vec4 t = texture2D(tBody, vCUv); R = t.r; gloss = t.b;
    if (vNeck > -50.0) {
      // the shirt's weave and sheen below the line, the skin's above it (and not the seam the atlas paints along its own edge)
      tint = neckTint(vCUv, nCov);
      int id = int(texelFetch(tBody, clamp(ivec2(vCUv * 1024.0), ivec2(0), ivec2(1023)), 0).g * 15.9375);
      if (id == 0 || id == 2 || id == 3 || id == 12) { R = mix(0.498, mix(R, max(R, 0.47), smoothstep(-2.2, -1.6, vNeck)), nCov); gloss = mix(0.176, 0.04, nCov); }
    } else tint = tintAt(vCUv);
  }
  else {
    vec3 dd = detailF(vDet, vCUv); R = dd.x; gloss = dd.y;
    if (vDet > 10.5 && dd.z < 0.45) discard;
    tint = vDet > 9.5 ? uTint[int(vReg + 0.5)] : mix(uTint[int(vReg + 0.5)], uTint[10], dd.z);
  }
  vec3 albedo = tint * R * 2.0;
  if (uBlood > 0.0) {
    float bn = texture2D(tNoise, vCUv * 2.3 + uSeed).r * 0.7 + texture2D(tNoise, vCUv * 9.0 - uSeed).g * 0.3;
    float b = smoothstep(0.6, 0.7, bn) * uBlood;
    albedo = mix(albedo, vec3(0.07, 0.006, 0.005), b * 0.85);
  }
  diffuseColor.rgb = albedo * (vDet > 9.5 ? mix(0.38, 1.08, vAO) : mix(0.7, 1.0, vAO));`);
    f = swap(f, 'lights_fragment_begin', 'float sunV = uSunMul;\n' + LIGHTS_BEGIN);
    f = after(f, 'lights_fragment_end', /* glsl */`
  reflectedLight.indirectDiffuse *= vAO * (0.3 + 0.7 * uSunMul);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0) * 0.55 * uSunMul;
  if (vDet > 9.5) {
    // Soft matte-velvet medieval finish (subtle broad sheen + warm rim, zero plastic gloss or corduroy noise)
    vec3 vDir = normalize(vViewPosition);
    float velvet = pow(1.0 - saturate(dot(normal, vDir)), 2.7);
    float broad = pow(saturate(1.0 - abs(dot(normal, normalize(vDir + vec3(0.0, 0.48, 0.28))) - 0.52) * 1.55), 2.4);
    reflectedLight.directDiffuse += (diffuseColor.rgb * 0.65 + vec3(0.024, 0.019, 0.015)) * (0.14 * broad + 0.16 * velvet) * vAO * (0.4 + 0.6 * uSunMul);
  }`);
    sh.vertexShader = v; sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'char';
  m.userData.cast = true;
  return m;
}

// ---------- textures ----------
function hashT(x, y, s) { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2246822519)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function tn(x, y, cells, size, seed = 1) {
  const fx = x / size * cells, fy = y / size * cells;
  const xi = Math.floor(fx), yi = Math.floor(fy), xf = fx - xi, yf = fy - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (a) => ((a % cells) + cells) % cells;
  const a = hashT(m(xi), m(yi), seed), b = hashT(m(xi + 1), m(yi), seed), c = hashT(m(xi), m(yi + 1), seed), d = hashT(m(xi + 1), m(yi + 1), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function paint(size, f) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const ctx = cv.getContext('2d'); const img = ctx.createImageData(size, size);
  const n = (x, y, cells, seed) => tn(x, y, cells, size, seed);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = f(x, y, n); const i = (y * size + x) * 4;
    img.data[i] = clamp(c[0], 0, 255); img.data[i + 1] = clamp(c[1], 0, 255); img.data[i + 2] = clamp(c[2], 0, 255); img.data[i + 3] = c[3] ?? 255;
  }
  ctx.putImageData(img, 0, 0);
  return toTex(cv);
}
export function toTex(cv) {
  const t = new THREE.CanvasTexture(cv);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function loadImage(src) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('could not load ' + src)); im.src = src; }); }
// the 8 x 4 grid image becomes a 32-layer array texture (rows flipped so the image top is v = 1)
function toLayers(im, srgb) {
  const cols = 8, T = Math.round(im.width / cols), rows = Math.round(im.height / T), cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
  let src;
  if (im.data) src = im.data;
  else { const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); src = g.getImageData(0, 0, im.width, im.height).data; }
  const out = new Uint8Array(T * T * 4 * cols * rows);
  for (let l = 0; l < cols * rows; l++) {
    const x0 = (l % cols) * T, y0 = Math.floor(l / cols) * T;
    for (let y = 0; y < T; y++) { const sy = y0 + (T - 1 - y); out.set(src.subarray((sy * im.width + x0) * 4, (sy * im.width + x0 + T) * 4), (l * T * T + y * T) * 4); }
  }
  const t = new THREE.DataArrayTexture(out, T, T, cols * rows);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}
function noiseTex() {
  const S = 256, d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let a = 0, b = 0, amp = 1, tot = 0;
    for (let o = 0; o < 5; o++) { const c = 4 << o; a += tn(x, y, c, S, 11 + o) * amp; b += tn(x, y, c, S, 37 + o) * amp; tot += amp; amp *= 0.5; }
    const i = (y * S + x) * 4; d[i] = a / tot * 255; d[i + 1] = b / tot * 255; d[i + 2] = tn(x, y, 32, S, 71) * 255; d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
// colour comes as a JPEG and cut-out alpha as a small grey PNG; they are joined here
function joinAlpha(c, a) {
  const cv = document.createElement('canvas'); cv.width = c.width; cv.height = c.height;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(a, 0, 0); const ad = g.getImageData(0, 0, cv.width, cv.height).data;
  g.drawImage(c, 0, 0); const data = g.getImageData(0, 0, cv.width, cv.height).data;
  // joined in memory, never through a canvas: a canvas would premultiply and lose the colour under clear pixels
  for (let i = 3; i < ad.length; i += 4) data[i] = ad[i - 3];
  return { width: cv.width, height: cv.height, data };
}
export async function loadAssets() {
  const [c, a, bd] = await Promise.all([loadImage('tex/mat_c.jpg'), loadImage('tex/mat_a.png'), loadImage('chars/body.png')]);
  TEX.mat = toLayers(joinAlpha(c, a), true);
  TEX.body = new THREE.Texture(bd); TEX.body.colorSpace = THREE.NoColorSpace; TEX.body.minFilter = THREE.LinearMipmapLinearFilter; TEX.body.magFilter = THREE.LinearFilter; TEX.body.anisotropy = 4; TEX.body.needsUpdate = true;
  U.tMat.value = TEX.mat;
}

// Procedural 512x512 Layered Medieval Shells hair map:
// R = bold hand-painted matte oil-brush grooves & dry-brush crests, G = midtone, B = carved ragged lock-tooth alpha cutout
function hairMedTex() {
  const S = 512;
  const colCv = document.createElement('canvas'); colCv.width = colCv.height = S;
  const alpCv = document.createElement('canvas'); alpCv.width = alpCv.height = S;
  const mc = colCv.getContext('2d', { willReadFrequently: true });
  const ma = alpCv.getContext('2d', { willReadFrequently: true });
  let seed = 99173;
  const rD = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 0) / 4294967296); };

  const mG = mc.createLinearGradient(0, 0, 0, S);
  mG.addColorStop(0.0, 'rgb(74,120,70)');
  mG.addColorStop(0.35, 'rgb(144,128,118)');
  mG.addColorStop(0.75, 'rgb(174,136,145)');
  mG.addColorStop(1.0, 'rgb(108,118,120)');
  mc.fillStyle = mG; mc.fillRect(0, 0, S, S);

  // Ragged carved lock-tooth alpha mask: top 66% 100% solid, bottom 34% staggered jagged medieval lock teeth
  ma.fillStyle = '#000'; ma.fillRect(0, 0, S, S);
  ma.fillStyle = '#fff'; ma.fillRect(0, 0, S, S * 0.66);
  for (let i = 0; i < 14; i++) {
    const x0 = (i / 14) * S, x1 = ((i + 1) / 14) * S, xm = (x0 + x1) * 0.5 + (rD() - 0.5) * 12;
    const tipY = S * (0.76 + (i % 3 === 0 ? 0.22 : i % 2 === 0 ? 0.14 : 0.08) + (rD() - 0.5) * 0.06);
    ma.fillStyle = '#fff';
    ma.beginPath(); ma.moveTo(x0 - 2, S * 0.62); ma.lineTo(x1 + 2, S * 0.62); ma.lineTo(xm, tipY); ma.closePath(); ma.fill();
  }
  // Bold carved dark ink grooves + warm dry-brush oil highlights
  for (let i = 0; i < 12; i++) {
    const x = (i + 0.5) / 12 * S + (rD() - 0.5) * 10, sw = (rD() - 0.5) * 20;
    mc.strokeStyle = 'rgba(18,75,40,0.82)'; mc.lineWidth = 12 + rD() * 10;
    mc.beginPath(); mc.moveTo(x, 0); mc.bezierCurveTo(x + sw, S * 0.34, x - sw * 0.45, S * 0.68, x + sw * 0.25, S); mc.stroke();
    mc.strokeStyle = 'rgba(252,186,204,0.66)'; mc.lineWidth = 8 + rD() * 7;
    mc.beginPath(); mc.moveTo(x + 13, 0); mc.bezierCurveTo(x + 13 + sw, S * 0.34, x + 13 - sw * 0.45, S * 0.68, x + 13 + sw * 0.25, S); mc.stroke();
  }
  for (let i = 0; i < 72; i++) {
    const x = rD() * S, y0 = rD() * S * 0.60, h = 90 + rD() * 230;
    mc.strokeStyle = rD() > 0.44 ? `rgba(255,192,195,${0.22 + rD() * 0.24})` : `rgba(24,78,52,${0.28 + rD() * 0.28})`;
    mc.lineWidth = 3.2 + rD() * 5.0; mc.lineCap = 'round';
    mc.beginPath(); mc.moveTo(x, y0); mc.quadraticCurveTo(x + (rD() - 0.5) * 16, y0 + h * 0.5, x + (rD() - 0.5) * 12, y0 + h); mc.stroke();
  }

  // Pack R = oil-brush luminance, G = midtone, B = cutout mask into a single opaque RGBA texture (zero premultiply bleed!)
  const cd = mc.getImageData(0, 0, S, S), ad = ma.getImageData(0, 0, S, S).data;
  for (let i = 0; i < cd.data.length; i += 4) { cd.data[i + 2] = ad[i]; cd.data[i + 3] = 255; }
  mc.putImageData(cd, 0, 0);
  const t = new THREE.CanvasTexture(colCv);
  t.flipY = false; // y=0 (root) -> v=0, y=S (carved jagged tips) -> v=1
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}

export function makeTextures() {
  const w = document.createElement('canvas'); w.width = w.height = 2;
  const wc = w.getContext('2d'); wc.fillStyle = '#fff'; wc.fillRect(0, 0, 2, 2); TEX.white = toTex(w);
  TEX.noise = noiseTex(); U.tNoise.value = TEX.noise;
  TEX.hairMed = hairMedTex(); U.tHair.value = TEX.hairMed;
  TEX.fog = paint(64, (x, y, n) => { const a = n(x, y * 0.6, 4, 34) * 0.6 + n(x, y, 16, 35) * 0.4; return [225, 228, 222, clamp((a - 0.32) * 300, 0, 175)]; });
  TEX.shadow = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); const gr = g.createRadialGradient(16, 16, 2, 16, 16, 15); gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; })();
  TEX.glow = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); const gr = g.createRadialGradient(16, 16, 1, 16, 16, 15); gr.addColorStop(0, 'rgba(255,230,160,1)'); gr.addColorStop(0.35, 'rgba(255,140,40,0.8)'); gr.addColorStop(1, 'rgba(255,80,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; })();
  TEX.water = TEX.white; TEX.atlas = TEX.mat;
  MATS.A = psx(null, { atlas: true, contact: 1 });
  MATS.AO = psx(null, { atlas: true, polyOff: true });
  MATS.AF = psx(null, { atlas: true, alphaTest: 0.45, side: THREE.DoubleSide, wave: 0.025, transl: 0.45, contact: 1 });
  MATS.TS = psx(null, { atlas: true, wave: 0.025, transl: 0.25, contact: 1 });   // modelled trees: wood and leaf mass
  MATS.AC = psx(null, { atlas: true, alphaTest: 0.45, side: THREE.DoubleSide, contact: 1 });   // cloth: cut out, still
  MATS.white = MATS.A;
  MATS.flat2 = psx(null, { atlas: true, side: THREE.DoubleSide, contact: 1 });
  MATS.road = MATS.AO;
  MATS.T = terrainMaterial();
  const wu = { tNoise: U.tNoise, tFlow: { value: TEX.white }, uWorld: { value: WORLD }, uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uTime: U.uTime, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uSky: U.uSky, uFog: U.uFog, uFogCol: U.uFogCol, uPL: U.uPL, uPLc: U.uPLc, uNPL: U.uNPL };
  Object.assign(wu, ATMU());
  MATS.water = new THREE.ShaderMaterial({ uniforms: wu, vertexShader: WATER_VS, fragmentShader: WATER_FS, transparent: true });
  MATS.water.uniforms.uUvOff = { value: new THREE.Vector2() }; MATS.water.userData.cast = false;
  MATS.fog = psx(TEX.fog, { transparent: true, side: THREE.DoubleSide, depthWrite: false, emis: 0.75, alpha: 0.85 });
  MATS.emis = psx(null, { atlas: true, emis: 1.0 });
}

// ---------- Builder: accumulates primitives into merged geometry per (material, tile) ----------
export class Builder {
  constructor(tile = 96) { this.tile = tile; this.groups = new Map(); this.bone = 0; this.at = null; this.force = null; this.detail = false; }
  g(mat, x, z) {
    const M = MATMAP[mat] || { m: mat, t: 0 };
    const m = this.force || M.m;
    const tx = this.at ? this.at[0] : x, tz = this.at ? this.at[1] : z;
    const key = m + (this.detail === 'M' ? 'M' : this.detail ? 'D' : '') + '|' + Math.floor(tx / this.tile) + ',' + Math.floor(tz / this.tile);
    let g = this.groups.get(key);
    if (!g) { g = { m, detail: this.detail, p: [], n: [], u: [], c: [], t: [], b: [], i: [] }; this.groups.set(key, g); }
    return g;
  }
  vert(g, p, n, uv, col, tile) {
    const k = g.p.length / 3;
    g.p.push(p[0], p[1], p[2]); g.n.push(n[0], n[1], n[2]); g.u.push(uv[0], uv[1]); g.c.push(col[0], col[1], col[2], col[3] ?? 1); g.t.push(tile); g.b.push(this.bone);
    return k;
  }
  colFor(mat, col) { return MATMAP[mat]?.emis ? [col[0], col[1], col[2], 2] : col; }
  tri(mat, a, b, c, ua, ub, uc, col, n) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(fn[0], fn[1], fn[2]) || 1; fn = [fn[0] / l, fn[1] / l, fn[2] / l];
    if (n && fn[0] * n[0] + fn[1] * n[1] + fn[2] * n[2] < 0) { [b, c] = [c, b]; [ub, uc] = [uc, ub]; fn = [-fn[0], -fn[1], -fn[2]]; }
    const nn = n || fn, cc = this.colFor(mat, col), tl = MATMAP[mat]?.t ?? 0;
    const g = this.g(mat, (a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3);
    g.i.push(this.vert(g, a, nn, ua, cc, tl), this.vert(g, b, nn, ub, cc, tl), this.vert(g, c, nn, uc, cc, tl));
  }
  // quad a-b-c-d (a->b = u, a->d = v), subdivided nu x nv, indexed (shared vertices)
  quad(mat, a, b, c, d, uv0, uv1, n, col, nu = 1, nv = 1) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(fn[0], fn[1], fn[2]) || 1; fn = [fn[0] / l, fn[1] / l, fn[2] / l];
    const flip = n && fn[0] * n[0] + fn[1] * n[1] + fn[2] * n[2] < 0;
    const nn = n || fn, cc = this.colFor(mat, col), tl = MATMAP[mat]?.t ?? 0;
    const g = this.g(mat, (a[0] + c[0]) / 2, (a[2] + c[2]) / 2);
    const base = g.p.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const s = i / nu, t = j / nv;
      const x0 = lerp(a[0], b[0], s), y0 = lerp(a[1], b[1], s), z0 = lerp(a[2], b[2], s), x1 = lerp(d[0], c[0], s), y1 = lerp(d[1], c[1], s), z1 = lerp(d[2], c[2], s);
      this.vert(g, [lerp(x0, x1, t), lerp(y0, y1, t), lerp(z0, z1, t)], nn, [lerp(uv0[0], uv1[0], s), lerp(uv0[1], uv1[1], t)], cc, tl);
    }
    const W = nu + 1;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const v00 = base + j * W + i, v10 = v00 + 1, v01 = v00 + W, v11 = v01 + 1;
      if (flip) g.i.push(v00, v11, v10, v00, v01, v11); else g.i.push(v00, v10, v11, v00, v11, v01);
    }
  }
  box(mat, cx, cy, cz, sx, sy, sz, ry = 0, o = {}) {
    const c = Math.cos(ry), s = Math.sin(ry), hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const col = o.col || [1, 1, 1, 1], uvs = o.uvs || 2, seg = o.seg || 3, skip = o.skip || '';
    const W = (lx, ly, lz) => { const [wx, wz] = rotY(lx, lz, c, s); return [cx + wx, cy + ly, cz + wz]; };
    const N = (lx, ly, lz) => { const [wx, wz] = rotY(lx, lz, c, s); return [wx, ly, wz]; };
    const off = o.uvOff ?? ((cx * 0.37 + cz * 0.61) % 1);
    const fc = o.fcol || {};
    const F = (name, m, A, B, C, D, n, du, dv) => {
      if (skip.includes(name)) return;
      const nu = Math.max(1, Math.round(du / seg)), nv = Math.max(1, Math.round(dv / seg));
      this.quad(m, W(...A), W(...B), W(...C), W(...D), [off, 0], [off + du / uvs, dv / uvs], N(...n), fc[name] || col, nu, nv);
    };
    const mt = o.matTop || mat, ms = o.matSide || mat;
    F('t', mt, [-hx, hy, -hz], [hx, hy, -hz], [hx, hy, hz], [-hx, hy, hz], [0, 1, 0], sx, sz);
    F('b', mat, [-hx, -hy, hz], [hx, -hy, hz], [hx, -hy, -hz], [-hx, -hy, -hz], [0, -1, 0], sx, sz);
    F('f', ms, [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], [0, 0, 1], sx, sy);
    F('k', ms, [hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz], [0, 0, -1], sx, sy);
    F('r', ms, [hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [1, 0, 0], sz, sy);
    F('l', ms, [-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-1, 0, 0], sz, sy);
  }
  // gable roof, ridge along local x. base at y, footprint w x d, height h
  roof(mat, gmat, cx, y, cz, w, d, h, ry = 0, o = {}) {
    const c = Math.cos(ry), s = Math.sin(ry), oh = o.oh ?? 0.5, hw = w / 2, hd = d / 2;
    const W = (lx, ly, lz) => { const [wx, wz] = rotY(lx, lz, c, s); return [cx + wx, y + ly, cz + wz]; };
    const N = (lx, ly, lz) => { const [wx, wz] = rotY(lx, lz, c, s); const l = Math.hypot(wx, ly, wz); return [wx / l, ly / l, wz / l]; };
    const col = o.col || [1, 1, 1, 1], uvs = o.uvs || 2.5;
    const slope = Math.hypot(hd + oh, h + oh * h / hd);
    const yE = -oh * h / hd;
    const nu = Math.max(1, Math.round((w + 2 * oh) / 3)), nv = Math.max(1, Math.round(slope / 3));
    this.quad(mat, W(-hw - oh, yE, hd + oh), W(hw + oh, yE, hd + oh), W(hw + oh, h, 0), W(-hw - oh, h, 0), [0, 0], [(w + 2 * oh) / uvs, slope / uvs], N(0, hd, h), col, nu, nv);
    this.quad(mat, W(hw + oh, yE, -hd - oh), W(-hw - oh, yE, -hd - oh), W(-hw - oh, h, 0), W(hw + oh, h, 0), [0, 0], [(w + 2 * oh) / uvs, slope / uvs], N(0, hd, -h), col, nu, nv);
    const mm = this.force || MATMAP[mat]?.m || mat;
    const isDS = mm === 'AC' || mm === 'AF' || mm === 'flat2';
    if (!isDS) {
      const dk = [col[0] * 0.55, col[1] * 0.55, col[2] * 0.55, 0.3];
      this.quad(mat, W(-hw - oh, yE, hd + oh), W(hw + oh, yE, hd + oh), W(hw + oh, h, 0), W(-hw - oh, h, 0), [0, 0], [(w + 2 * oh) / uvs, slope / uvs], N(0, -hd, -h), dk, nu, 1);
      this.quad(mat, W(hw + oh, yE, -hd - oh), W(-hw - oh, yE, -hd - oh), W(-hw - oh, h, 0), W(hw + oh, h, 0), [0, 0], [(w + 2 * oh) / uvs, slope / uvs], N(0, -hd, h), dk, nu, 1);
    }
    const gc = o.gcol || [1, 1, 1, 1];
    for (const sx of [-1, 1]) this.tri(gmat, W(sx * hw, 0, -hd), W(sx * hw, 0, hd), W(sx * hw, h, 0), [0, 0], [d / 2, 0], [d / 4, h / 2], gc, N(sx, 0, 0));
  }
  cyl(mat, cx, cy, cz, r, h, sides = 8, o = {}) {
    const col = o.col || [1, 1, 1, 1], uvs = o.uvs || 2, r2 = o.r2 ?? r;
    const circ = 2 * Math.PI * r;
    for (let i = 0; i < sides; i++) {
      const a0 = i / sides * Math.PI * 2, a1 = (i + 1) / sides * Math.PI * 2;
      const p0 = [cx + Math.cos(a0) * r, cy, cz + Math.sin(a0) * r], p1 = [cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r];
      const p2 = [cx + Math.cos(a1) * r2, cy + h, cz + Math.sin(a1) * r2], p3 = [cx + Math.cos(a0) * r2, cy + h, cz + Math.sin(a0) * r2];
      const am = (a0 + a1) / 2; const n = [Math.cos(am), (r - r2) / h, Math.sin(am)];
      this.quad(mat, p0, p1, p2, p3, [i / sides * circ / uvs, 0], [(i + 1) / sides * circ / uvs, h / uvs], n, col, 1, Math.max(1, Math.round(h / (o.seg || 4))));
      if (o.top && r2 > 0) this.tri(o.topMat || mat, [cx, cy + h, cz], p3, p2, [0.5, 0.5], [0.5 + Math.cos(a0) * 0.5, 0.5 + Math.sin(a0) * 0.5], [0.5 + Math.cos(a1) * 0.5, 0.5 + Math.sin(a1) * 0.5], col, [0, 1, 0]);
    }
  }
  cone(mat, cx, cy, cz, r, h, sides = 8, o = {}) { this.cyl(mat, cx, cy, cz, r, h, sides, { ...o, r2: 0.0001 }); }
  geo(mat, geometry, matrix, col = [1, 1, 1, 1]) {
    const gg = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    gg.applyMatrix4(matrix); if (!gg.attributes.normal || geometry.userData.flat) gg.computeVertexNormals();
    const P = gg.attributes.position.array, Nn = gg.attributes.normal.array, Uv = gg.attributes.uv ? gg.attributes.uv.array : null;
    const g = this.g(mat, matrix.elements[12], matrix.elements[14]);
    const cc = this.colFor(mat, col), tl = MATMAP[mat]?.t ?? 0;
    for (let i = 0; i < P.length / 3; i++) g.i.push(this.vert(g, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], [Nn[i * 3], Nn[i * 3 + 1], Nn[i * 3 + 2]], Uv ? [Uv[i * 2], Uv[i * 2 + 1]] : [0, 0], cc, tl));
  }
  static toGeometry(g, withBones) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.u, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 4));
    geo.setAttribute('aT', new THREE.Float32BufferAttribute(g.t, 1));
    const nv = g.p.length / 3;
    geo.setIndex(new THREE.BufferAttribute(nv > 65535 ? new Uint32Array(g.i) : new Uint16Array(g.i), 1));
    if (withBones) {
      const si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4);
      for (let i = 0; i < nv; i++) { si[i * 4] = g.b[i]; sw[i * 4] = 1; }
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    }
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    return geo;
  }
  build(parent, mats = MATS) {
    const out = [];
    for (const g of this.groups.values()) {
      if (!g.i.length) continue;
      const mesh = new THREE.Mesh(Builder.toGeometry(g), mats[g.m]);
      mesh.matrixAutoUpdate = false; mesh.updateMatrix(); mesh.userData.detail = g.detail;
      parent.add(mesh); out.push(mesh);
    }
    return out;
  }
  // one merged geometry of everything in this builder (props, items, characters)
  one(_mat, withBones = false) {
    const all = { p: [], n: [], u: [], c: [], t: [], b: [], i: [] };
    for (const g of this.groups.values()) {
      const base = all.p.length / 3;
      for (const k of ['p', 'n', 'u', 'c', 't', 'b']) for (const v of g[k]) all[k].push(v);
      for (const v of g.i) all.i.push(v + base);
    }
    return Builder.toGeometry(all, withBones);
  }
}

// ---------- terrain heights for contact shading ----------
export function setHeightmap(H, n, cell, off) {
  const d = new Uint16Array(H.length); for (let i = 0; i < H.length; i++) d[i] = THREE.DataUtils.toHalfFloat(H[i]);
  const t = new THREE.DataTexture(d, n, n, THREE.RedFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
  // texel i is centred on x = i * cell - off
  U.uHMap.value = t;
  U.uHInfo.value.set(-off - cell * 0.5, n * cell, 1, 0);
}


// ---------- renderer, sun, sky light, torches, fog, sky dome ----------
let sky, overlay, vign;
export let sun, hemi;
const PL = [];
const DYN = { scale: 1, ema: 16.7, t: 0, last: 0, max: 1 };
export function initRenderer(canvas) {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: G.settings.aa !== 0, powerPreference: 'high-performance', stencil: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;
  scene.fog = new THREE.Fog(0x9aa0a0, 60, 700);

  sun = new THREE.DirectionalLight(0xffffff, Math.PI);
  sun.castShadow = true;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 420;
  sun.shadow.camera.layers.enable(1);   // layer 1: things drawn only into the shadow (world.js near plants)
  scene.add(sun); scene.add(sun.target);
  hemi = new THREE.HemisphereLight(0x8899aa, 0x443322, Math.PI);
  scene.add(hemi);
  // a fixed pool of torch lights so the shaders never need rebuilding as lights come and go
  for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xff9040, 0, 8, 1); l.castShadow = false; scene.add(l); PL.push(l); }

  const skyMat = new THREE.ShaderMaterial({
    uniforms: { uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Color() }, uNight: { value: 0 }, uTime: U.uTime, tNoise: U.tNoise, uCloud: { value: new THREE.Color() }, uCloudDark: { value: new THREE.Color() }, uMist: { value: 0 }, uCelInv: { value: new THREE.Matrix3() } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */`
      uniform vec3 uZen, uHor, uSun, uSunC, uCloud, uCloudDark; uniform float uNight, uTime, uMist; uniform sampler2D tNoise; uniform float uCQ; uniform mat3 uCelInv; varying vec3 vD;
      ${ATM_PARS}
      void main(){
        vec3 d = normalize(vD); float y = d.y;
        vec3 c = mix(uHor, uZen, pow(clamp(y, 0.0, 1.0), 0.45));
        if (y < 0.0) c = uHor * 0.9;
        float s = max(dot(d, uSun), 0.0);
        c += uSunC * (pow(s, 6.0) * 0.25 + pow(s, 64.0) * 0.6);
        c += uSunC * smoothstep(0.9993, 0.9997, dot(d, uSun)) * 40.0;
        float m = dot(d, -uSun); c += vec3(0.75, 0.8, 0.9) * smoothstep(0.9988, 0.9993, m) * uNight * 3.0;
        // Subtle real J2000 Milky Way band (aligned to Sagittarius Galactic Center & Cygnus plane; individual stars render in stars.js)
        if (y > 0.01 && uNight > 0.35) {
          vec3 eq = normalize(uCelInv * d);
          // J2000 North Galactic Pole, Galactic Center (Sagittarius), and l=90° (Cygnus)
          const vec3 GNP = vec3(-0.867666, -0.198076, 0.455984);
          const vec3 GC  = vec3(-0.054876, -0.873437, -0.483835);
          const vec3 GE  = vec3( 0.494109, -0.444830,  0.746982);
          float sinB = dot(eq, GNP);
          float gx = dot(eq, GC), gy = dot(eq, GE);
          float glon = atan(gy, gx) * 0.15915494; // -0.5..0.5 cycles around galactic plane
          float band = exp(-sinB * sinB * 38.0) * 0.72 + exp(-sinB * sinB * 9.0) * 0.28;
          // Brighter toward Galactic Center (Sagittarius/Scorpius) & Cygnus star clouds, softer toward Auriga/Orion anticenter
          float core = 0.42 + 0.58 * smoothstep(-0.6, 0.85, gx) + 0.22 * smoothstep(0.2, 0.9, gy);
          vec2 mwUv = vec2(glon * 2.4, sinB * 3.2);
          float n1 = texture2D(tNoise, mwUv + vec2(0.17, 0.41)).r;
          float n2 = texture2D(tNoise, mwUv * 2.7 - vec2(0.31, 0.19)).g;
          float rift = smoothstep(0.38, 0.72, texture2D(tNoise, vec2(glon * 3.1, sinB * 5.0) + 0.23).b) * exp(-sinB * sinB * 180.0);
          float mw = band * core * (0.55 + 0.75 * n1 * (0.65 + 0.55 * n2)) * (1.0 - rift * 0.65);
          float air = 1.0 / (max(y, 0.0) + 0.025 * exp(-11.0 * max(y, 0.0)));
          float mwVis = smoothstep(0.35, 0.98, uNight) * exp(-0.18 * (air - 1.0)) * smoothstep(0.01, 0.16, y) * (1.0 - uMist * 0.65) * (1.0 - pow(max(m, 0.0), 4.0) * 0.65);
          vec3 mwCol = mix(vec3(0.58, 0.66, 0.84), vec3(0.86, 0.80, 0.70), smoothstep(0.1, 0.9, gx) * 0.45);
          c += mwCol * mw * mwVis * 0.042;
        }
        if (y > 0.0) {
          // high, thin cirrus streaks above everything
          vec2 hp = cameraPosition.xz + d.xz * (2600.0 / max(y, 0.04));
          float ci = texture2D(tNoise, hp * vec2(0.00012, 0.0005) + uTime * 0.0004).g * texture2D(tNoise, hp * 0.0004 + 0.5).r;
          c = mix(c, uCloud, smoothstep(0.25, 0.6, ci) * 0.35 * smoothstep(0.0, 0.2, y) * (1.0 - uMist * 0.5));
          // the main cloud deck at ~700 m, the same field whose shadows cross the land
          float t = (700.0 - cameraPosition.y) / max(y, 0.025);
          vec2 p = cameraPosition.xz + d.xz * t;
          float den = atmCloud(p);
          // light through the cloud: thick cloud toward the sun darkens the near side; thin edges glow
          float toward = uCQ > 0.5 ? atmCloud(p + uSun.xz / max(uSun.y, 0.15) * 220.0) : den;
          // edges that thin toward the sun catch its light; thick cores and the far sides stay grey
          float lit = clamp(0.62 + (den - toward) * 2.2 - den * 0.25, 0.1, 1.0);
          vec3 cc = mix(uCloudDark, uCloud, lit);
          cc += uSunC * pow(s, 10.0) * (1.0 - den) * 0.9;            // silver lining near the sun
          cc = mix(cc, uHor, smoothstep(3500.0, 14000.0, t));        // far clouds fade into the haze
          float a = den * smoothstep(0.0, 0.08, y) * (1.0 - uMist * 0.35);
          c = mix(c, cc, clamp(a * 1.05, 0.0, 1.0));
        }
        c += vec3(0.75, 0.8, 1.0) * uAtm.w * (0.5 + 0.5 * y);       // lightning lights the whole sky
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
  });
  Object.assign(skyMat.uniforms, ATMU(), { uCQ: { value: 1 } });
  MATS.skyU = skyMat.uniforms;
  sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 16), skyMat);
  sky.renderOrder = -10; sky.frustumCulled = false; sky.userData.noCast = true;
  scene.add(sky);
  scene.background = new THREE.Color(0, 0, 0);

  // screen effects (hurt, low health, fades) are plain overlays: no extra render passes
  overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center, rgba(120,0,0,0) 35%, rgba(150,0,0,0.85) 100%);';
  vign = document.createElement('div');
  vign.style.cssText = 'position:fixed;inset:0;pointer-events:none;background:radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.32) 100%);';
  canvas.after(overlay); canvas.after(vign);
  resize();
}

export function resize() {
  const w = innerWidth, h = innerHeight, s = G.settings;
  camera.aspect = w / h; camera.updateProjectionMatrix();
  // the resolution setting is what you get; automatic lowering only when switched on in settings
  DYN.max = Math.min(devicePixelRatio || 1, 2) * (typeof s.scale === 'number' ? s.scale : 1);
  DYN.auto = s.dyn === 1 && !navigator.webdriver;
  if (DYN.scale > DYN.max || !DYN.auto) DYN.scale = DYN.max;
  renderer.setPixelRatio(DYN.scale);
  renderer.setSize(w, h, false);
  const sz = s.shadows === 0 ? 0 : s.shadows === 2 ? 4096 : 2048;
  sun.castShadow = sz > 0;
  if (sz && sun.shadow.mapSize.x !== sz) { sun.shadow.mapSize.set(sz, sz); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  U.uShadowOn.value = sz ? 1 : 0;
  for (const m of FOLIAGE) m.alphaToCoverage = s.aa !== 0;
}
export const renderScale = () => DYN.scale / Math.min(devicePixelRatio || 1, 2);   // share of native pixels

// gameplay sets these; they drive the overlays and exposure
const POST = { uRed: { value: 0 }, uFade: { value: 0 }, uDesat: { value: 0 }, uBloom: { value: 0 }, uExpo: { value: 1 } };
export const postU = () => POST;
let lastDesat = -1, lastRed = -1;
function applyPost() {
  const r = Math.round(POST.uRed.value * 100) / 100, d = Math.round(POST.uDesat.value * 20) / 20;
  if (r !== lastRed) { overlay.style.opacity = String(Math.min(1, r * 2.2)); lastRed = r; }
  const f = POST.uFade.value;
  if (d !== lastDesat || f > 0) { renderer.domElement.style.filter = d > 0 || f > 0 ? `grayscale(${d}) brightness(${1 - f})` : ''; lastDesat = d; }
  renderer.toneMappingExposure = POST.uExpo.value;
}

// sun shadow box that follows the camera, snapped to its texels so edges don't crawl
const _c = new THREE.Vector3(), _f = new THREE.Vector3(), _l = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();
export const SHADOW_R = 52;
function placeSun() {
  const R = SHADOW_R, cam = sun.shadow.camera;
  camera.getWorldDirection(_f); _f.y = 0; if (_f.lengthSq() < 1e-6) _f.set(0, 0, -1); _f.normalize();
  _c.copy(camera.position).addScaledVector(_f, R * 0.5); _c.y = camera.position.y - 2;
  _l.copy(U.uSunDir.value);
  cam.left = -R; cam.right = R; cam.top = R; cam.bottom = -R; cam.updateProjectionMatrix();
  // snap the centre to whole texels in the light's frame
  const tx = (2 * R) / sun.shadow.mapSize.x;
  _u.set(0, 1, 0); if (Math.abs(_l.y) > 0.98) _u.set(0, 0, 1);
  _r.crossVectors(_u, _l).normalize(); _u.crossVectors(_l, _r).normalize();
  const px = _c.dot(_r), py = _c.dot(_u);
  _c.addScaledVector(_r, Math.round(px / tx) * tx - px).addScaledVector(_u, Math.round(py / tx) * tx - py);
  sun.target.position.copy(_c); sun.position.copy(_c).addScaledVector(_l, 200);
  sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
}

// cast/receive flags and shadow twins follow each mesh's material; new objects are picked up a few times a second
let flagT = 0;
export function refreshShadowFlags() {
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (!m || Array.isArray(m)) return;
    const cast = !o.userData.noCast && m.userData?.cast !== false && !m.transparent && m.userData?.cast !== undefined;
    o.castShadow = cast;
    o.receiveShadow = !m.transparent || !!m.userData?.psx;
    if (m.userData?.depth && o.customDepthMaterial !== m.userData.depth) o.customDepthMaterial = m.userData.depth;
    if (m.userData?.psx && !o.geometry.attributes.color && o.geometry.attributes.position) ensureColor(null, null, null, o.geometry);
  });
}

// resolution follows the frame time: drop it when frames run long, raise it back when there is headroom
function dynamicRes(now) {
  if (!DYN.last) { DYN.last = now; return; }
  const ms = Math.min(100, now - DYN.last); DYN.last = now;
  if (G.mode !== 'play' || G.paused) return;
  DYN.ema += (ms - DYN.ema) * 0.05; DYN.t += ms;
  if (!DYN.auto || DYN.t < 1500) return;
  DYN.t = 0;
  let s = DYN.scale;
  if (DYN.ema > 19.5) s = Math.max(DYN.max * 0.65, s - 0.1);
  else if (DYN.ema < 14.5) s = Math.min(DYN.max, s + 0.05);
  if (Math.abs(s - DYN.scale) > 0.001) { DYN.scale = s; renderer.setPixelRatio(s); renderer.setSize(innerWidth, innerHeight, false); }
}
export const frameStats = () => DYN;

// GPU time per frame (EXT_disjoint_timer_query_webgl2, where the browser offers it), read back a few frames late
const GT = { ext: undefined, q: [], ms: 0 };
export const gpuMs = () => (GT.ext ? GT.ms : -1);
function gpuTimer(begin) {
  const gl = renderer.getContext();
  if (GT.ext === undefined) { try { GT.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') || null; } catch (e) { GT.ext = null; } }
  const X = GT.ext; if (!X) return;
  if (begin) {
    while (GT.q.length && gl.getQueryParameter(GT.q[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = GT.q.shift(); if (!gl.getParameter(X.GPU_DISJOINT_EXT)) GT.ms += (gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 - GT.ms) * 0.1; gl.deleteQuery(q);
    }
    if (GT.q.length > 5) { GT.on = false; return; }
    const q = gl.createQuery(); gl.beginQuery(X.TIME_ELAPSED_EXT, q); GT.q.push(q); GT.on = true;
  } else if (GT.on) { gl.endQuery(X.TIME_ELAPSED_EXT); GT.on = false; }
}
export function render() {
  const now = performance.now();
  dynamicRes(now);
  if ((flagT -= 1) <= 0) { flagT = 20; refreshShadowFlags(); }
  sky.position.copy(camera.position); U.uViewPos.value.copy(camera.position);
  placeSun();
  applyPost();
  renderer.info.reset();
  renderer.setRenderTarget(null);
  gpuTimer(true); renderer.render(scene, camera); gpuTimer(false);
}

// ---------- sky + lighting from time of day ----------
const C = (r, g, b) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
const PAL = {
  dayZen: C(58, 104, 172), dayHor: C(168, 190, 210), duskZen: C(48, 52, 92), duskHor: C(232, 140, 82),
  nightZen: C(5, 8, 18), nightHor: C(18, 24, 38),
};
const tc = new THREE.Color(), tc2 = new THREE.Color(), tc3 = new THREE.Color();
const lin = (r, g, b) => tc3.setRGB(r, g, b, THREE.SRGBColorSpace);
export function updateSky(hours, mist) {
  const th = (hours - 6) / 12 * Math.PI;
  const sd = new THREE.Vector3(Math.cos(th), Math.sin(th), 0.35).normalize();
  const day = smooth(-0.12, 0.3, sd.y), dusk = Math.max(0, 1 - Math.abs(sd.y) / 0.28) * (1 - smooth(0.25, 0.4, sd.y));
  const night = 1 - smooth(-0.22, 0.02, sd.y);
  const su = sky.material.uniforms;
  su.uSun.value.copy(sd); su.uNight.value = night; su.uMist.value = mist;
  tc.copy(PAL.nightZen).lerp(PAL.dayZen, day).lerp(PAL.duskZen, dusk * 0.6); su.uZen.value.copy(tc).multiplyScalar(1.15);
  tc2.copy(PAL.nightHor).lerp(PAL.dayHor, day).lerp(PAL.duskHor, dusk * 0.75);
  tc2.lerp(lin(0.62, 0.64, 0.64).multiplyScalar(0.2 + 0.8 * (1 - night)), mist * 0.55);
  su.uHor.value.copy(tc2).multiplyScalar(1.1);
  su.uSunC.value.copy(lin(1, 0.85 - dusk * 0.3, 0.62 - dusk * 0.35)).multiplyScalar(day > 0.01 ? 1.6 : 0);
  su.uCloud.value.copy(lin(1, 0.97 - dusk * 0.2, 0.93 - dusk * 0.35)).multiplyScalar(0.25 + 1.2 * day).lerp(tc2, 0.25);
  su.uCloudDark.value.copy(tc2).multiplyScalar(0.62).lerp(tc, 0.2);
  U.uFogCol.value.copy(tc2);
  U.uSunFog.value.copy(tc2).lerp(su.uSunC.value, 0.35 * day);
  if (MATS.water) { MATS.water.uniforms.uZen.value.copy(su.uZen.value); MATS.water.uniforms.uHor.value.copy(su.uHor.value); }
  // light source: sun by day, moon by night
  if (sd.y > -0.05) { U.uSunDir.value.copy(sd); U.uSunDir.value.y = Math.max(U.uSunDir.value.y, 0.12); U.uSunDir.value.normalize(); }
  else { U.uSunDir.value.copy(sd).negate(); U.uSunDir.value.y = Math.max(U.uSunDir.value.y, 0.3); U.uSunDir.value.normalize(); }
  const sunI = day * (2.25 - mist * 0.8);
  U.uSunCol.value.copy(lin(1.0, 0.9 - dusk * 0.32, 0.76 - dusk * 0.42)).multiplyScalar(sunI).add(tc.copy(lin(0.3, 0.38, 0.6)).multiplyScalar(night * 0.32));
  U.uSky.value.copy(lin(0.62, 0.7, 0.82)).multiplyScalar(0.07 + 0.82 * day).lerp(lin(0.8, 0.55, 0.45).multiplyScalar(0.6), dusk * 0.3);
  U.uSky.value.r = Math.max(U.uSky.value.r, 0.018); U.uSky.value.g = Math.max(U.uSky.value.g, 0.024); U.uSky.value.b = Math.max(U.uSky.value.b, 0.05);
  U.uGround.value.copy(lin(0.42, 0.38, 0.3)).multiplyScalar(0.04 + 0.5 * day);
  sun.color.copy(U.uSunCol.value); sun.intensity = Math.PI;
  hemi.color.copy(U.uSky.value); hemi.groundColor.copy(U.uGround.value); hemi.intensity = Math.PI;
  // fog is atmosphere only: the world is drawn to the horizon; night darkness limits sight instead
  const vis = Math.max(day, dusk * 0.75);
  const near = lerp(40, 90, vis) * (1 - mist * 0.5), far = lerp(420, 900, vis) * (1 - mist * 0.45);
  U.uFog.value.set(near, far);
  scene.fog.color.copy(tc2); scene.fog.near = near; scene.fog.far = far;
  POST.uExpo.value = lerp(1.6, 0.88, day);
  return { day, night, dusk };
}

// pick the four point lights that matter most to the camera this frame (no allocation)
const best = [null, null, null, null], bestD = [0, 0, 0, 0];
export function updateLights() {
  let n = 0;
  const cp = camera.position, lim = 60;
  for (const l of G.lights) {
    if (!l.on) continue;
    const dx = l.pos.x - cp.x, dy = l.pos.y - cp.y, dz = l.pos.z - cp.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - l.range;
    if (d > lim) continue;
    let k = n < 4 ? n++ : 4;
    if (k === 4) { if (d >= bestD[3]) continue; k = 3; }
    while (k > 0 && bestD[k - 1] > d) { best[k] = best[k - 1]; bestD[k] = bestD[k - 1]; k--; }
    best[k] = l; bestD[k] = d;
  }
  U.uNPL.value = n;
  for (let i = 0; i < 4; i++) {
    const e = i < n ? best[i] : null, p = PL[i];
    if (e) {
      const l = e; const f = l.flicker ? 0.82 + 0.18 * Math.sin(G.t * 13 + l.pos.x) * Math.sin(G.t * 7.3 + l.pos.z) : 1;
      U.uPL.value[i].set(l.pos.x, l.pos.y, l.pos.z, l.range * (0.95 + 0.05 * f));
      U.uPLc.value[i].copy(l.lin).multiplyScalar(l.int * f * 2.2);
      p.position.copy(l.pos); p.distance = l.range * (0.95 + 0.05 * f); p.color.copy(l.lin); p.intensity = l.int * f * 2.2 * Math.PI;
    } else { U.uPL.value[i].set(0, -999, 0, 0.001); U.uPLc.value[i].setRGB(0, 0, 0); p.intensity = 0; }
  }
}
export function addLight(x, y, z, color, range, int = 1, flicker = true) {
  const c = new THREE.Color(color);
  const l = { pos: new THREE.Vector3(x, y, z), color: c, lin: c.clone(), range, int, flicker, on: true };
  G.lights.push(l); return l;
}
