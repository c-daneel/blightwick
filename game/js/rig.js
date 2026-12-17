import { THREE, G, clamp, lerp, smooth, damp, fetchBin } from './core.js';
import { Builder, psx, TEX, scene, camera, U, charMaterial, NECK } from './gfx.js';
import { hairPart, conformHairToBody, hairSetup } from './hair.js';
import { beardPart, recomputePartNormals } from './beard.js';

const D = Math.PI / 180;
export const BONES = [
  ['root', -1, [0, 0, 0]], ['hips', 0, [0, 0.95, 0]], ['spine', 1, [0, 0.1, 0]], ['chest', 2, [0, 0.25, 0]], ['head', 3, [0, 0.3, 0]],
  ['lUA', 3, [0.21, 0.22, 0]], ['lFA', 5, [0, -0.29, 0]], ['lHand', 6, [0, -0.26, 0]],
  ['rUA', 3, [-0.21, 0.22, 0]], ['rFA', 8, [0, -0.29, 0]], ['rHand', 9, [0, -0.26, 0]],
  ['lTh', 1, [0.1, -0.04, 0]], ['lSh', 11, [0, -0.43, 0]], ['rTh', 1, [-0.1, -0.04, 0]], ['rSh', 13, [0, -0.43, 0]],
  ['lFoot', 12, [0, -0.395, 0]], ['rFoot', 14, [0, -0.395, 0]],   // ankles (added after the rest: older bone lists stop at the shins)
];
const SHIN_BONES = 15;
export const BI = {}; BONES.forEach((b, i) => (BI[b[0]] = i));

// ---------------- bodies: proportions, hair and beards from a look ----------------
// look: { sex: 'm'|'f', build: 'slim'|'average'|'stout', hair: style, beard: style }
export const HAIRS = [
  'short', 'crop', 'pixie', 'undercut', 'slickback', 'pageboy', 'shaggy', 'bob', 'curly', 'wild',
  'long', 'flowing', 'halfup', 'ponytail', 'highponytail', 'topknot', 'bun', 'twinbuns',
  'braid', 'twinbraids', 'sidebraid', 'crownedbraid', 'vikingbraid', 'dreadlocks', 'tonsure', 'bald',
];
export const BEARDS = [
  'none', 'stubble', 'moustache', 'vandyke', 'goatee', 'muttonchops', 'short', 'full', 'forked', 'braided', 'long',
];
// Natural Realistic male body proportions (Style A) + Compact Grounded vertical torso (Option D: -5.5 cm torso, 1.816 m stature)
const MALE_SHAPE = {
  sh: 0.194, shDrop: -0.022, trapLift: 0.018, neckW: 1.07,
  chestW: 1.24, ribW: 1.15, waistW: 1.04, hipW: 1.00,
  chestD: 1.09, waistD: 1.00, hipD: 1.00, pecFwd: 0.012, backPush: 0.008,
  deltX: 0.96, deltZ: 0.90, armX: 1.06, armZ: 1.08, foreScale: 1.04,
  thx: 0.100, thighScale: 1.08, calfScale: 1.08,
};
// Canonical base mesh landmarks in chars.bin: [sole, ankle, knee, hipJoint, shoulder, headBase, headTop]
const M_LAND = [0, 0.085, 0.48, 0.91, 1.52, 1.615, 1.861];
// Compact Grounded male proportions: -5.5 cm torso shortened downward, 1.816 m stature, 0.955x arm length
const MALE_LAND = [0, 0.085, 0.488, 0.920, 1.475, 1.570, 1.816];
const MALE_ARM_SCALE = 0.955;
export function rigSpec(look = {}) {
  const f = look.sex === 'f', bk = look.build === 'slim' ? 0.92 : look.build === 'stout' ? 1.13 : 1;
  const sh = f ? 0.19 : MALE_SHAPE.sh, shY = f ? 0.22 : 0.22 + MALE_SHAPE.shDrop, thx = f ? 0.105 : MALE_SHAPE.thx;
  const D = {
    chestW: (f ? 0.35 : 0.4) * bk, chestD: (f ? 0.2 : 0.22) * (bk > 1 ? 1.08 : bk), waistW: (f ? 0.27 : 0.32) * bk, waistD: 0.19 * (bk > 1 ? 1.15 : bk),
    hipW: (f ? 0.37 : 0.34) * (bk > 1 ? 1.06 : bk < 1 ? 0.95 : 1), arm: (f ? 0.095 : 0.11) * (bk > 1 ? 1.1 : bk < 1 ? 0.92 : 1), thigh: (f ? 0.16 : 0.155) * (bk > 1 ? 1.08 : bk < 1 ? 0.93 : 1), sh, thx,
  };
  const bones = BONES.map(([n, p, pos]) => [n, p, pos.slice()]);
  const setB = (n, pos) => { bones[BI[n]][2] = pos; };
  setB('lUA', [sh, shY, 0]); setB('rUA', [-sh, shY, 0]); setB('lTh', [thx, -0.04, 0]); setB('rTh', [-thx, -0.04, 0]);
  const a = D.arm, t = D.thigh, hw = f ? 0.18 : 0.19, hd = f ? 0.2 : 0.21;
  D.hw = hw; D.hd = hd;
  const parts = [
    ['hips', 'legs', 0, 0.95, 0, D.hipW, 0.18, 0.2], ['spine', 'body', 0, 1.14, 0, D.waistW, 0.22, D.waistD], ['chest', 'body', 0, 1.4, 0, D.chestW, 0.3, D.chestD],
    ['head', 'skin', 0, 1.62, 0, f ? 0.08 : 0.09, 0.08, f ? 0.08 : 0.09], ['head', 'skin', 0, 1.74, 0.01, hw, f ? 0.21 : 0.22, hd],
    ['head', 'skin', 0, 1.73, 0.12, 0.04, 0.05, 0.04],
    ['head', 'eye', 0.047, 1.765, 0.117, 0.04, 0.025, 0.01], ['head', 'eye', -0.047, 1.765, 0.117, 0.04, 0.025, 0.01],
    ['head', 'brow', 0.048, 1.792, 0.117, 0.05, f ? 0.01 : 0.016, 0.012], ['head', 'brow', -0.048, 1.792, 0.117, 0.05, f ? 0.01 : 0.016, 0.012],
    ['head', 'mouth', 0, 1.683, 0.117, f ? 0.05 : 0.06, f ? 0.018 : 0.012, 0.01],
    ['lUA', 'arms', sh + 0.02, 1.38, 0, a, 0.29, a], ['lFA', 'fore', sh + 0.02, 1.1, 0, a * 0.86, 0.27, a * 0.86], ['lHand', 'skin', sh + 0.02, 0.92, 0.01, 0.08, 0.1, 0.085],
    ['rUA', 'arms', -sh - 0.02, 1.38, 0, a, 0.29, a], ['rFA', 'fore', -sh - 0.02, 1.1, 0, a * 0.86, 0.27, a * 0.86], ['rHand', 'skin', -sh - 0.02, 0.92, 0.01, 0.08, 0.1, 0.085],
    ['lTh', 'legs', thx, 0.69, 0, t, 0.44, t * 1.06], ['lSh', 'legs2', thx, 0.27, 0, t * 0.8, 0.42, t * 0.87], ['lSh', 'feet', thx, 0.045, 0.045, 0.125, 0.09, 0.25],
    ['rTh', 'legs', -thx, 0.69, 0, t, 0.44, t * 1.06], ['rSh', 'legs2', -thx, 0.27, 0, t * 0.8, 0.42, t * 0.87], ['rSh', 'feet', -thx, 0.045, 0.045, 0.125, 0.09, 0.25],
  ];
  if (f) parts.push(['chest', 'body', 0, 1.36, D.chestD / 2 + 0.025, D.chestW * 0.72, 0.12, 0.05]);
  if (bk > 1) parts.push(['spine', 'body', 0, 1.12, D.waistD / 2 + 0.03, D.waistW * 0.82, 0.17, 0.06]);
  // hair (all of it stays inside the space a hat covers)
  const H = (x, y, z, sx, sy, sz) => parts.push(['head', 'hair', x, y, z, sx, sy, sz]);
  switch (look.hair || (f ? 'long' : 'short')) {
    case 'short': H(0, 1.84, -0.015, hw + 0.015, 0.06, hd + 0.005); H(0, 1.76, -0.09, hw + 0.015, 0.16, 0.05); break;
    case 'crop': H(0, 1.845, -0.008, hw + 0.006, 0.03, hd); H(0, 1.79, -0.098, hw + 0.006, 0.1, 0.03); break;
    case 'long': H(0, 1.845, -0.012, hw + 0.016, 0.06, hd + 0.008); H(0, 1.68, -0.1, hw + 0.02, 0.36, 0.06); for (const s of [-1, 1]) H(s * (hw / 2 + 0.006), 1.72, -0.01, 0.022, 0.22, hd * 0.75); break;
    case 'braid': H(0, 1.84, -0.015, hw + 0.012, 0.06, hd + 0.005); H(0, 1.76, -0.095, hw + 0.012, 0.16, 0.05); H(0, 1.58, -0.13, 0.06, 0.28, 0.06); H(0, 1.43, -0.13, 0.04, 0.06, 0.04); break;
    case 'bun': H(0, 1.842, -0.012, hw + 0.012, 0.055, hd + 0.006); H(0, 1.77, -0.095, hw + 0.012, 0.14, 0.04); H(0, 1.8, -0.135, 0.09, 0.08, 0.06); break;
    case 'wild': H(0, 1.85, -0.012, hw + 0.03, 0.075, hd + 0.02); H(0, 1.74, -0.1, hw + 0.04, 0.22, 0.06); for (const s of [-1, 1]) H(s * (hw / 2 + 0.012), 1.76, -0.02, 0.03, 0.14, hd * 0.6); break;
    case 'bald': default: break;
  }
  const Bd = (x, y, z, sx, sy, sz) => parts.push(['head', 'beard', x, y, z, sx, sy, sz]);
  switch (f ? 'none' : look.beard || 'none') {
    case 'stubble': Bd(0, 1.665, 0.072, hw + 0.004, 0.085, 0.09); break;
    case 'moustache': Bd(0, 1.703, 0.119, 0.1, 0.024, 0.02); break;
    case 'short': Bd(0, 1.66, 0.072, hw + 0.006, 0.1, 0.092); Bd(0, 1.62, 0.095, 0.1, 0.05, 0.05); Bd(0, 1.703, 0.119, 0.1, 0.024, 0.02); break;
    case 'full': Bd(0, 1.65, 0.07, hw + 0.01, 0.13, 0.1); Bd(0, 1.59, 0.09, 0.14, 0.08, 0.07); Bd(0, 1.703, 0.12, 0.11, 0.026, 0.022); break;
  }
  // Compact Grounded male skeleton landmarks (-5.5 cm torso, 1.816 m stature, 0.955x arms)
  if (!f && !look.kind) {
    const toY = (y) => plerp1(y, M_LAND, MALE_LAND);
    const hipsY = toY(0.95), spineY = toY(1.05), chestY = toY(1.30), headY = toY(1.60);
    const ySh1 = toY(1.52) + MALE_SHAPE.shDrop;
    const thY = toY(0.91), shY = toY(0.48), ftY = toY(0.085);
    setB('hips', [0, hipsY, 0]); setB('spine', [0, spineY - hipsY, 0]);
    setB('chest', [0, chestY - spineY, 0]); setB('head', [0, headY - chestY, 0]);
    for (const s of ['l', 'r']) {
      const sg = s === 'l' ? 1 : -1;
      setB(s + 'UA', [sg * sh, ySh1 - chestY, 0]);
      setB(s + 'FA', [0, -0.29 * MALE_ARM_SCALE, 0]);
      setB(s + 'Hand', [0, -0.26 * MALE_ARM_SCALE, 0]);
      setB(s + 'Th', [sg * thx, thY - hipsY, 0]);
      setB(s + 'Sh', [0, shY - thY, 0]);
      setB(s + 'Foot', [0, ftY - shY, 0]);
    }
  }
  // women keep MakeHuman's own proportions (chars.json jointsF): their skeleton is built from those joints
  const jf = f && !look.kind && CH && CH.jf;
  if (jf) {
    const rel = (a, b) => [jf[a][0] - jf[b][0], jf[a][1] - jf[b][1], jf[a][2] - jf[b][2]];
    setB('hips', [0, jf.hips[1], 0]); setB('spine', rel('spine', 'hips')); setB('chest', rel('chest', 'spine')); setB('head', rel('head', 'chest'));
    for (const s of ['l', 'r']) { setB(s + 'UA', rel(s + 'UA', 'chest')); setB(s + 'FA', rel(s + 'FA', s + 'UA')); setB(s + 'Hand', rel(s + 'Hand', s + 'FA')); setB(s + 'Th', rel(s + 'Th', 'hips')); setB(s + 'Sh', rel(s + 'Sh', s + 'Th')); setB(s + 'Foot', rel('lAnkle', 'lSh')); }
  }
  return { bones, parts, D, f };
}
// regions a paint call may leave out fall back to one it gave
const REGION_FALLBACK = { brow: 'hair', beard: 'hair', mouth: 'skin' };

// ---------------- poses: flat Float32Arrays, [bone*3 + axis] plus hipY, hipZ ----------------
export const NB = BONES.length, PL = NB * 3 + 2, HY = NB * 3, HZ = NB * 3 + 1;
export const newPose = () => new Float32Array(PL);
const IX = {}; BONES.forEach((b, i) => (IX[b[0]] = i * 3));
const set = (P, b, x, y, z) => { const i = IX[b]; P[i] = x; P[i + 1] = y; P[i + 2] = z; };
// a partial pose (authoring format in degrees) becomes values + a mask of the channels it sets
export function deg(o) {
  const v = new Float32Array(PL), m = new Uint8Array(PL);
  for (const k in o) {
    if (k === 'hipY') { v[HY] = o[k]; m[HY] = 1; continue; }
    if (k === 'hipZ') { v[HZ] = o[k]; m[HZ] = 1; continue; }
    const i = IX[k]; for (let c = 0; c < 3; c++) { v[i + c] = o[k][c] * D; m[i + c] = 1; }
  }
  return { v, m };
}
const rad = (o) => { const q = {}; for (const k in o) q[k] = typeof o[k] === 'number' ? o[k] : o[k].map((x) => x / D); return deg(q); };
// out = base with the partial's channels moved toward the partial by w
export function layer(out, base, p, w) {
  const v = p.v, m = p.m;
  for (let i = 0; i < PL; i++) out[i] = m[i] ? base[i] + (v[i] - base[i]) * w : base[i];
  return out;
}
// keyframed clip sampled over a base pose; 'base' keys mean "the base pose"
export function kf(keys, t, base, out) {
  let i = 0; while (i < keys.length - 1 && t > keys[i + 1][0]) i++;
  const A = keys[i], Bk = keys[Math.min(i + 1, keys.length - 1)];
  const u = Bk[0] === A[0] ? 1 : clamp((t - A[0]) / (Bk[0] - A[0]), 0, 1), s = u * u * (3 - 2 * u);
  const a = A[1] === 'base' ? null : A[1], b = Bk[1] === 'base' ? null : Bk[1];
  for (let k = 0; k < PL; k++) {
    const va = a && a.m[k] ? a.v[k] : base[k], vb = b && b.m[k] ? b.v[k] : base[k];
    out[k] = va + (vb - va) * s;
  }
  return out;
}

// ---------------- shared blob shadows: one instanced draw for every character ----------------
let shadowIM = null, shadowN = 0;
const MAXSH = 96, shM = new THREE.Matrix4(), shQ = new THREE.Quaternion(), shS = new THREE.Vector3(), shP = new THREE.Vector3();
function shadows() {
  if (shadowIM) return shadowIM;
  const sg = new THREE.PlaneGeometry(1, 1); sg.rotateX(-Math.PI / 2); sg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16).fill(1), 4));
  shadowIM = new THREE.InstancedMesh(sg, psx(TEX.shadow, { transparent: true, depthWrite: false, polyOff: true }), MAXSH);
  shadowIM.count = 0; shadowIM.renderOrder = 1; shadowIM.frustumCulled = false; scene.add(shadowIM);
  return shadowIM;
}
export function pushShadow(x, y, z, s) { if (!shadowIM || shadowN >= MAXSH) return; shP.set(x, y, z); shS.set(s, 1, s); shM.compose(shP, shQ, shS); shadowIM.setMatrixAt(shadowN++, shM); }
export function flushShadows() { if (!shadowIM) return; shadowIM.count = shadowN; shadowIM.instanceMatrix.needsUpdate = true; shadowN = 0; }

// ---------------- character assets (built in Blender: chars/chars.json + chars.bin + body.png) ----------------
let CH = null;
// typed views into a packed blob; a broken entry is skipped rather than failing the boot
const TYPED = { float32: Float32Array, uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array, int8: Int8Array, int16: Int16Array };
function unpack(e, bin) {
  const o = { count: e.count };
  for (const k in e) {
    if (k === 'count') continue;
    const [off, n, dt] = e[k], A = TYPED[dt];
    if (!A || off + n * A.BYTES_PER_ELEMENT > bin.byteLength || off % A.BYTES_PER_ELEMENT) throw new Error('bad field ' + k);
    o[k] = new A(bin, off, n);
  }
  return o;
}
export async function loadChars() {
  const [j, bin, oldTex] = await Promise.all([
    fetch('chars/chars.json').then((r) => r.json()),
    fetchBin('chars/chars.bin'),
    loadTex('chars/body_old.png'),
    loadFoes().catch((err) => console.warn('foes: not loaded', err.message)),
  ]);
  CH = { m: {}, reg: j.regions, tex: { old: oldTex }, jf: j.jointsF || null };
  for (const [name, e] of Object.entries(j.meshes)) { try { CH.m[name] = unpack(e, bin); } catch (err) { console.warn('chars: skipped', name, err.message); } }
}
// a painted body atlas (data, not colour: R detail, G region, B gloss)
function loadTex(src) {
  return new Promise((res) => { const im = new Image(); im.onload = () => { const t = new THREE.Texture(im); t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; res(t); }; im.onerror = () => res(null); im.src = src; });
}
// ---------------- other kinds of body: goblins, skeletons, dwarves, imps, demons, ogres (chars/foes.*) ----------------
const FOES = { m: {}, bones: {}, tex: {}, info: {} };
async function loadFoes() {
  let j, bin;
  const binP = fetchBin('chars/foes.bin');
  try { j = await fetch('chars/foes.json').then((r) => r.json()); } catch (e) { binP.catch(() => {}); return; }
  const texP = Promise.all(Object.keys(j.meshes || {}).map(async (k) => { FOES.tex[k] = await loadTex('chars/foe_' + k + '.png'); }));
  try { bin = await binP; } catch (e) { return; }
  for (const [name, e] of Object.entries(j.meshes || {})) {
    try { const m = unpack(e, bin), b = j.bones?.[name]; if (!b || (b.length !== BONES.length && b.length !== SHIN_BONES)) throw new Error('no bones'); FOES.m[name] = m; FOES.bones[name] = withAnkles(b); FOES.info[name] = j.info?.[name] || {}; }
    catch (err) { console.warn('foes: skipped', name, err.message); }
  }
  await texP;
}
// a bone list that stops at the shins gets ankles, as high over the sole as a man's are for his knee's height
function withAnkles(b) {
  if (b.length === BONES.length) return b;
  const y = (n) => b.find((x) => x[0] === n)[2][1], knee = y('hips') + y('lTh') + y('lSh');
  return [...b, ['lFoot', BI.lSh, [0, -knee * (1 - ANKLE / 0.48), 0]], ['rFoot', BI.rSh, [0, -knee * (1 - ANKLE / 0.48), 0]]];
}
export const FOE_KINDS = () => Object.keys(FOES.bones);
export const REG = { skin: 0, hair: 1, body: 2, arms: 3, fore: 4, legs: 5, legs2: 6, feet: 7, leather: 8, metal: 9, brass: 10, lips: 11, stubble: 12, brow: 13, iris: 14, eyewhite: 15, hood: 16, cuff: 17, trim: 18, rope: 19, cloak: 20, cloak2: 21, cloak3: 22 };
// normals averaged over every copy of a vertex (uv seams split them), so seams don't show in the shading
function smoothNormals(pos, index, src) {
  let ns = 0; for (let i = 0; i < src.length; i++) ns = Math.max(ns, src[i] + 1);
  const acc = new Float32Array(ns * 3), out = new Float32Array(pos.length);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [index[t], index[t + 1], index[t + 2]]) { const k = src[v] * 3; acc[k] += nx; acc[k + 1] += ny; acc[k + 2] += nz; }
  }
  for (let i = 0; i < src.length; i++) { const k = src[i] * 3, l = Math.hypot(acc[k], acc[k + 1], acc[k + 2]) || 1; out[i * 3] = acc[k] / l; out[i * 3 + 1] = acc[k + 1] / l; out[i * 3 + 2] = acc[k + 2] / l; }
  return out;
}
// the body for a look: shape keys mixed on the CPU (sex, build)
// ---------------- human vertical landmark maps: carry clothes, hair and hats from canonical chars.bin onto male & female frames ----------------
function plerp1(y, s, d) {
  if (y <= s[0]) return d[0] + (y - s[0]) * (d[1] - d[0]) / (s[1] - s[0]);
  for (let i = 1; i < s.length; i++) if (y <= s[i]) return d[i - 1] + (y - s[i - 1]) * (d[i] - d[i - 1]) / (s[i] - s[i - 1]);
  const n = s.length - 1; return d[n] + (y - s[n]) * (d[n] - d[n - 1]) / (s[n] - s[n - 1]);
}
function femaleMap() {
  const j = CH && CH.jf; if (!j) return null;
  const F = [0, j.lAnkle[1], j.lSh[1], j.lTh[1], j.lUA[1], j.head[1], j.headTop[1]];
  return { toF: (y) => plerp1(y, M_LAND, F), toM: (y) => plerp1(y, F, M_LAND), isMale: false };
}
function maleMap() {
  const shDrop = MALE_SHAPE.shDrop, ySh0 = 1.52 + shDrop, ySh1 = plerp1(1.52, M_LAND, MALE_LAND) + shDrop;
  const toF = (y) => plerp1(y, M_LAND, MALE_LAND), toM = (y) => plerp1(y, MALE_LAND, M_LAND);
  const mapPart = (pos, si, sw) => {
    const o = new Float32Array(pos), n = o.length / 3, w8 = sw instanceof Uint8Array ? 1 / 255 : 1;
    for (let v = 0; v < n; v++) {
      let wArm = 0;
      for (let k = 0; k < 4; k++) {
        const b = si[v * 4 + k];
        if (b === BI.lUA || b === BI.lFA || b === BI.lHand || b === BI.rUA || b === BI.rFA || b === BI.rHand) wArm += sw[v * 4 + k] * w8;
      }
      const y = o[v * 3 + 1], yB = toF(y), yA = ySh1 + (y - ySh0) * MALE_ARM_SCALE;
      o[v * 3 + 1] = yB + (yA - yB) * clamp(wArm, 0, 1);
    }
    return o;
  };
  return { toF, toM, mapPart, isMale: true };
}
function applyMaleTorso(b, pos, nrm) {
  const sn0 = smoothNormals(pos, b.index, b.src);
  pos.set(maleMap().mapPart(pos, b.si, b.sw));
  const sn1 = smoothNormals(pos, b.index, b.src);
  for (let v = 0; v < b.count; v++) {
    const i = v * 3;
    let nx = nrm[i] + (sn1[i] - sn0[i]), ny = nrm[i + 1] + (sn1[i + 1] - sn0[i + 1]), nz = nrm[i + 2] + (sn1[i + 2] - sn0[i + 2]);
    const l = Math.hypot(nx, ny, nz) || 1;
    nrm[i] = nx / l; nrm[i + 1] = ny / l; nrm[i + 2] = nz / l;
  }
}
function mapY(pos, fn) { const o = new Float32Array(pos); for (let i = 1; i < o.length; i += 3) o[i] = fn(o[i]); return o; }
// box of the head above the jaw, for fitting hair and hats from one head to another
function headBox(pos, y0) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] > y0 && Math.abs(pos[i]) < 0.16) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); }
  return { lo, hi };
}
// the crown of a head (its head-bone vertices above the brow), in the head bone's frame: top, centre and size
function crownOf(b, J) {
  const P = b.pos, S = b.si, W = b.sw, w8 = W instanceof Uint8Array ? 1 / 255 : 1, n = P.length / 3, on = new Uint8Array(n);
  let top = -1e9;
  for (let v = 0; v < n; v++) { let w = 0; for (let k = 0; k < 4; k++) if (S[v * 4 + k] === BI.head) w += W[v * 4 + k] * w8; if (w > 0.5) { on[v] = 1; top = Math.max(top, P[v * 3 + 1]); } }
  const y0 = J[1] + 0.68 * (top - J[1]), lo = [1e9, 1e9], hi = [-1e9, -1e9];
  for (let v = 0; v < n; v++) if (on[v] && P[v * 3 + 1] > y0) { lo[0] = Math.min(lo[0], P[v * 3]); hi[0] = Math.max(hi[0], P[v * 3]); lo[1] = Math.min(lo[1], P[v * 3 + 2]); hi[1] = Math.max(hi[1], P[v * 3 + 2]); }
  return { top: top - J[1], x: (lo[0] + hi[0]) / 2 - J[0], z: (lo[1] + hi[1]) / 2 - J[2], w: hi[0] - lo[0], d: hi[1] - lo[1] };
}
// worn helmets are modelled on the male head: how one sits on this head (scaled about the crown's top, in the head's frame)
function headFit(b, J) {
  if (!CH.crown) CH.crown = crownOf(CH.m.body, [0, 1.6, 0]);
  const R = CH.crown, c = crownOf(b, J); if (!(c.w > 0 && c.d > 0)) return { s: 1, pos: new THREE.Vector3() };
  const s = (c.w / R.w + c.d / R.d) / 2;
  return { s, pos: new THREE.Vector3(c.x - R.x * s, c.top - R.top * s, c.z - R.z * s) };
}
function refitHead(part, from, to) {
  const o = new Float32Array(part.pos);
  for (let i = 0; i < o.length; i += 3) for (let k = 0; k < 3; k++) {
    const c0 = (from.lo[k] + from.hi[k]) / 2, c1 = (to.lo[k] + to.hi[k]) / 2, s = (to.hi[k] - to.lo[k]) / Math.max(1e-4, from.hi[k] - from.lo[k]);
    o[i + k] = c1 + (o[i + k] - c0) * s;
  }
  return { ...part, pos: o };
}
// ---------------- the neckline of a top ----------------
// A smooth field over the human body's vertices: > 0 above the neckline (the bare neck and head), < 0 below it, where a shirt
// covers; about 0.1 per centimetre near the line. Every sex and build is one mesh with shape keys, so it is worked on the base
// body's rest positions and carried to all of them by vertex: the line sits at the same place on every body. It is round, close
// about the base of the neck, a little lower in front: a funnel round the neck (an elliptic cone opening upward), so that it
// crosses the skin squarely everywhere, the chest and back as much as the tops of the shoulders (gfx.js NECK; the character
// shader works the same field per pixel to paint the line). lift raises the line (a collar's top edge).
export function neckField(lift = 0) {
  const C = CH.neckF || (CH.neckF = {}); if (C[lift]) return C[lift];
  const P = CH.m.body.pos, n = P.length / 3, F = new Float32Array(n), N = NECK;
  for (let v = 0; v < n; v++) {
    const x = P[v * 3], py = P[v * 3 + 1], y = py - lift, dz = P[v * 3 + 2] - N.zc;
    const chin = dz > 0 ? Math.max(0, py - (N.y0 + 0.015)) : 0;
    F[v] = 1 - Math.hypot(x / N.ax, dz / (dz > 0 ? N.az : N.zb)) + (y - N.y0) / N.h + chin * (10 + chin * 600);
  }
  return (C[lift] = F);
}
// ---------------- face sliders: smooth landmark-anchored vertex deformation ----------------
// Values live in look.face (each -1..1, default 0). Falloffs are measured in canonical male b.pos space
// so every sex, build and age shares exact anatomical alignment; crown (> 1.805) stays untouched for hats.
function faceMarks(b) {
  if (CH.faceMarks) return CH.faceMarks;
  const P = b.pos, S = b.si, W = b.sw, w8 = W instanceof Uint8Array ? 1 / 255 : 1, n = b.count;
  let noseY = 1.709, noseZ = 0.147, chinY = 1.654, chinZ = 0.130, headTop = 1.86;
  let bestNose = -9, bestChin = -9;
  for (let v = 0; v < n; v++) {
    let hw = 0; for (let k = 0; k < 4; k++) if (S[v * 4 + k] === BI.head) hw += W[v * 4 + k] * w8;
    if (hw < 0.5) continue;
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (y > headTop) headTop = y;
    if (Math.abs(x) < 0.015 && y > 1.70 && y < 1.77 && z > bestNose) { bestNose = z; noseY = y; noseZ = z; }
    // Front-most point of the chin pad (below the lower lip, excluding the under-chin/throat)
    if (Math.abs(x) < 0.018 && y > 1.636 && y < 1.658 && z > bestChin) { bestChin = z; chinY = y; chinZ = z; }
  }
  const mouthY = chinY + (noseY - chinY) * 0.45;
  const mouthZ = noseZ - 0.013;
  return (CH.faceMarks = { noseY, noseZ, chinY, chinZ, mouthY, mouthZ, headTop });
}
function faceDelta(x, y, z, M, F) {
  const G = (dx, dy, dz, rx, ry, rz) => Math.exp(-((dx / rx) ** 2 + (dy / ry) ** 2 + (dz / rz) ** 2));
  const ax = Math.abs(x), sx = Math.sign(x);
  let ox = 0, oy = 0, oz = 0;
  // jaw width
  if (F.jawW) { const w = G(ax - 0.062, y - (M.chinY + 0.012), z - 0.042, 0.042, 0.036, 0.055); ox += sx * F.jawW * 0.014 * w; oz += F.jawW * 0.004 * w; }
  // chin length & prominence
  if (F.chinL || F.chinZ) {
    const w = G(x, y - M.chinY, z - M.chinZ, 0.038, 0.026, 0.04);
    oy -= (F.chinL || 0) * 0.014 * w;
    oz += (F.chinZ || 0) * 0.016 * w;
  }
  // nose length (bridge + tip downward/forward) & nose width
  if (F.noseL || F.noseW) {
    const wTip = G(x, y - M.noseY, z - M.noseZ, 0.024, 0.026, 0.032);
    const wBr = G(x, y - (M.noseY + 0.016), z - (M.noseZ - 0.006), 0.022, 0.024, 0.028);
    oy -= (F.noseL || 0) * 0.01 * wTip;
    oz += (F.noseL || 0) * 0.012 * (wTip * 0.85 + wBr * 0.45);
    ox += sx * (F.noseW || 0) * 0.009 * wTip;
  }
  // brow height
  if (F.browH) {
    const w = G(ax - 0.034, y - (M.noseY + 0.048), z - (M.noseZ - 0.012), 0.042, 0.022, 0.036);
    oy += F.browH * 0.01 * w;
    oz -= F.browH * 0.004 * w;
  }
  // eye size & spacing
  if (F.eyeS || F.eyeX) {
    const ey = M.noseY + 0.028, ez = M.noseZ - 0.016, ex = 0.034;
    const w = G(ax - ex, y - ey, z - ez, 0.024, 0.018, 0.028);
    if (F.eyeS) { ox += (ax - ex) * sx * F.eyeS * 0.16 * w; oy += (y - ey) * F.eyeS * 0.24 * w; }
    if (F.eyeX) ox += sx * F.eyeX * 0.0075 * w;
  }
  // cheek fullness
  if (F.cheek) {
    const w = G(ax - 0.056, y - (M.noseY - 0.006), z - (M.noseZ - 0.035), 0.036, 0.032, 0.044);
    ox += sx * F.cheek * 0.012 * w;
    oz += F.cheek * 0.009 * w;
  }
  // mouth width & lip fullness (anchored to the actual lip parting seam M.mouthY / M.mouthZ)
  if (F.mouthW || F.lipF) {
    const my = M.mouthY, mz = M.mouthZ;
    if (F.mouthW) {
      const wW = G(x, y - my, z - mz, 0.033, 0.013, 0.024);
      const dx = x * F.mouthW * 0.38 * wW;
      ox += dx;
      oz -= Math.abs(dx) * (F.mouthW > 0 ? 0.18 : -0.05);
    }
    if (F.lipF) {
      const wL = G(x, y - my, z - mz, 0.021, 0.0105, 0.018);
      oz += F.lipF * 0.0055 * wL;
      oy += (y - my) * F.lipF * 0.44 * wL;
    }
  }
  return [ox, oy, oz];
}
function hasFace(F) { if (!F) return false; for (const k in F) if (Math.abs(F[k] || 0) > 1e-3) return true; return false; }
function applyFace(b, pos, nrm, F) {
  if (!hasFace(F)) return;
  const M = faceMarks(b), P = b.pos, S = b.si, W = b.sw, w8 = W instanceof Uint8Array ? 1 / 255 : 1, n = b.count;
  const sn0 = smoothNormals(pos, b.index, b.src);
  const wts = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    let hw = 0; for (let k = 0; k < 4; k++) if (S[v * 4 + k] === BI.head) hw += W[v * 4 + k] * w8;
    const py = P[v * 3 + 1];
    if (hw < 0.25 || py < 1.605 || py > 1.815) continue;
    const gate = smooth(0.25, 0.8, hw) * (1 - smooth(1.79, 1.815, py));
    if (gate < 1e-4) continue;
    const [ox, oy, oz] = faceDelta(P[v * 3], py, P[v * 3 + 2], M, F);
    const mag = Math.hypot(ox, oy, oz);
    if (mag < 1e-6) continue;
    pos[v * 3] += ox * gate; pos[v * 3 + 1] += oy * gate; pos[v * 3 + 2] += oz * gate;
    wts[v] = gate;
  }
  const sn1 = smoothNormals(pos, b.index, b.src);
  for (let v = 0; v < n; v++) {
    const g = wts[v]; if (!g) continue;
    const i = v * 3;
    let nx = nrm[i] + (sn1[i] - sn0[i]) * g, ny = nrm[i + 1] + (sn1[i + 1] - sn0[i + 1]) * g, nz = nrm[i + 2] + (sn1[i + 2] - sn0[i + 2]) * g;
    const l = Math.hypot(nx, ny, nz) || 1;
    nrm[i] = nx / l; nrm[i + 1] = ny / l; nrm[i + 2] = nz / l;
  }
}
function warpBeard(part, F) {
  if (!part || !hasFace(F)) return part;
  const M = faceMarks(CH.m.body), o = new Float32Array(part.pos);
  const lowF = { jawW: F.jawW || 0, chinL: F.chinL || 0, chinZ: F.chinZ || 0, mouthW: F.mouthW || 0, lipF: F.lipF || 0, cheek: (F.cheek || 0) * 0.5 };
  for (let i = 0; i < o.length; i += 3) {
    const [ox, oy, oz] = faceDelta(o[i], o[i + 1], o[i + 2], M, lowF);
    o[i] += ox; o[i + 1] += oy; o[i + 2] += oz;
  }
  return recomputePartNormals({ ...part, pos: o });
}
function applyMaleShape(b, pos, nrm) {
  const cfg = MALE_SHAPE, n = b.count, S = b.si, W = b.sw, w8 = W instanceof Uint8Array ? 1 / 255 : 1;
  const sn0 = smoothNormals(pos, b.index, b.src);
  const G1 = (d, r) => Math.exp(-((d / r) ** 2));
  for (let v = 0; v < n; v++) {
    let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const ax = Math.abs(x);
    let wCore = 0, wHead = 0, wArmL = 0, wArmR = 0, wLegL = 0, wLegR = 0, wHand = 0;
    for (let k = 0; k < 4; k++) {
      const bi = S[v * 4 + k], w = W[v * 4 + k] * w8;
      if (w <= 0) continue;
      if (bi === BI.root || bi === BI.hips || bi === BI.spine || bi === BI.chest) wCore += w;
      else if (bi === BI.head) wHead += w;
      else if (bi === BI.lUA || bi === BI.lFA || bi === BI.lHand) { wArmL += w; if (bi === BI.lHand) wHand += w; }
      else if (bi === BI.rUA || bi === BI.rFA || bi === BI.rHand) { wArmR += w; if (bi === BI.rHand) wHand += w; }
      else if (bi === BI.lTh || bi === BI.lSh) wLegL += w;
      else if (bi === BI.rTh || bi === BI.rSh) wLegR += w;
    }
    const wArm = wArmL + wArmR, wLeg = wLegL + wLegR;
    const belowHead = 1 - smooth(1.59, 1.635, y);

    // 1. Torso ribcage, chest/lats, waist & hips (smoothly closes armpit gap while keeping head untouched)
    const torsoMask = (wCore + wLeg * 0.25) * belowHead * (1 - wArm * 0.55);
    if (torsoMask > 1e-4 && y > 0.78 && y < 1.62) {
      const gChest = G1(y - 1.38, 0.125), gRib = G1(y - 1.22, 0.105), gWaist = G1(y - 1.07, 0.095), gHip = G1(y - 0.91, 0.11);
      const scaleX = 1 + (cfg.chestW - 1) * gChest + (cfg.ribW - 1) * gRib + (cfg.waistW - 1) * gWaist + (cfg.hipW - 1) * gHip;
      const scaleZ = 1 + (cfg.chestD - 1) * gChest + (cfg.waistD - 1) * gWaist + (cfg.hipD - 1) * gHip;
      x += x * (scaleX - 1) * torsoMask;
      z += (z - 0.01) * (scaleZ - 1) * torsoMask;
      if (cfg.pecFwd && z > 0.015) {
        const pecW = G1(y - 1.37, 0.078) * smooth(0.015, 0.085, z) * (1 - smooth(0.115, 0.19, ax));
        z += cfg.pecFwd * pecW * torsoMask;
      }
      if (cfg.backPush && z < -0.01) {
        const bkW = G1(y - 1.39, 0.095) * smooth(-0.01, -0.075, z) * (1 - smooth(0.12, 0.20, ax));
        z -= cfg.backPush * bkW * torsoMask;
      }
    }
    // 2. Neck collar & natural diagonal trapezius slope (eliminates flat horizontal coat-hanger shoulder shelf)
    if (y > 1.46 && y < 1.635) {
      const nkW = G1(y - 1.585, 0.042) * (1 - smooth(0.055, 0.105, ax)) * (1 - wArm);
      if (nkW > 1e-4) {
        x += x * (cfg.neckW - 1) * nkW;
        z += (z + 0.01) * (cfg.neckW - 1) * 0.75 * nkW;
      }
      const trapX = smooth(0.045, 0.085, ax) * (1 - smooth(0.115, 0.185, ax));
      y += cfg.trapLift * trapX * G1(y - 1.545, 0.050) * (1 - wHead * 0.5);
      y += cfg.shDrop * smooth(0.125, 0.195, ax) * G1(y - 1.525, 0.065) * (1 - wArm);
    }
    // 3. Arms: track ±cfg.sh / shDrop with lUA/rUA bones & natural deltoid/bicep/forearm girth (hands untouched)
    if (wArm > 1e-4) {
      const armSide = wArmL >= wArmR ? 1 : -1;
      const dxArm = x - armSide * 0.21;
      const notHand = smooth(0.985, 1.045, y) * (1 - wHand);
      const gDelt = G1(y - 1.465, 0.070), gBicep = G1(y - 1.32, 0.100), gFore = G1(y - 1.12, 0.095);
      const sAx = 1 + ((cfg.deltX - 1) * gDelt + (cfg.armX - 1) * gBicep + (cfg.foreScale - 1) * gFore) * notHand;
      const sAz = 1 + ((cfg.deltZ - 1) * gDelt + (cfg.armZ - 1) * gBicep + (cfg.foreScale - 1) * gFore) * notHand;
      x += (armSide * cfg.sh + dxArm * sAx - x) * wArm;
      y += cfg.shDrop * wArm;
      z += (z * sAz - z) * wArm;
    }
    // 4. Legs: balanced thighs & calves (ankles & feet untouched)
    if (wLeg > 1e-4) {
      const legSide = wLegL >= wLegR ? 1 : -1;
      const dxL = x - legSide * 0.10;
      const notFoot = smooth(0.085, 0.165, y);
      const sLeg = 1 + ((cfg.thighScale - 1) * G1(y - 0.72, 0.19) + ((cfg.thighScale + cfg.calfScale) * 0.5 - 1) * 0.55 * G1(y - 0.49, 0.065) + (cfg.calfScale - 1) * G1(y - 0.34, 0.13)) * notFoot;
      x += (legSide * cfg.thx + dxL * sLeg - x) * wLeg;
      z += (z * sLeg - z) * wLeg;
    }
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
  }
  const sn1 = smoothNormals(pos, b.index, b.src);
  for (let v = 0; v < n; v++) {
    const i = v * 3;
    let nx = nrm[i] + (sn1[i] - sn0[i]), ny = nrm[i + 1] + (sn1[i + 1] - sn0[i + 1]), nz = nrm[i + 2] + (sn1[i + 2] - sn0[i + 2]);
    const l = Math.hypot(nx, ny, nz) || 1;
    nrm[i] = nx / l; nrm[i + 1] = ny / l; nrm[i + 2] = nz / l;
  }
}
export function bodyFor(look) {
  if (look.kind && FOES.m[look.kind]) {
    const b = FOES.m[look.kind];
    return { n: b.count, pos: b.pos, nrm: b.nrm || smoothNormals(b.pos, b.index, b.src), uv: b.uv, ao: b.ao, si: b.si, sw: b.sw, index: b.index };
  }
  const b = CH.m.body, n = b.count, f = look.sex === 'f' ? 1 : 0, sl = look.build === 'slim' ? 1 : 0, st = look.build === 'stout' ? 1 : 0, od = look.age === 'old' && b.dOld ? 1 : 0;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) pos[i] = b.pos[i] + f * b.dF[i] + sl * b.dSlim[i] + st * b.dStout[i] + (od ? b.dOld[i] : 0);
  let nrm;
  if (b.nrm) {   // normals baked from the full-resolution shapes, mixed like the positions
    nrm = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i += 3) {
      let x = b.nrm[i] + f * b.nF[i] + sl * b.nSlim[i] + st * b.nStout[i] + (od ? b.nOld[i] : 0);
      let y = b.nrm[i + 1] + f * b.nF[i + 1] + sl * b.nSlim[i + 1] + st * b.nStout[i + 1] + (od ? b.nOld[i + 1] : 0);
      let z = b.nrm[i + 2] + f * b.nF[i + 2] + sl * b.nSlim[i + 2] + st * b.nStout[i + 2] + (od ? b.nOld[i + 2] : 0);
      const l = Math.hypot(x, y, z) || 1; nrm[i] = x / l; nrm[i + 1] = y / l; nrm[i + 2] = z / l;
    }
  } else nrm = smoothNormals(pos, b.index, b.src);
  if (!f) applyMaleShape(b, pos, nrm);
  if (look.face) applyFace(b, pos, nrm, look.face);
  let canonPos = null;
  if (!f) {
    canonPos = new Float32Array(pos);
    applyMaleTorso(b, pos, nrm);
  }
  return { n, pos, nrm, uv: b.uv, ao: b.ao, si: b.si, sw: b.sw, index: b.index, neck: neckField(0), neckF: neckField, neckP: b.pos, canonPos };
}
const BODY_PART = (b) => ({ ...b, reg: null, det: null });
function partFor(name) {
  const m = CH.m[name]; if (!m) return null;
  const si = new Uint8Array(m.count * 4), sw = new Uint8Array(m.count * 4);
  for (let i = 0; i < m.count; i++) { si[i * 4] = BI.head; sw[i * 4] = 255; }
  return { n: m.count, pos: m.pos, nrm: smoothNormals(m.pos, m.index, m.src), uv: m.uv, ao: m.ao, si, sw, index: m.index, src: m.src };
}
// cloth head gear sculpted around the head (coif, hood, leather cap): tinted by the item, detailed in the shader
export const HAT_PART = { coif: ['coif', 1], hood: ['hood', 1], leathercap: ['cap', 4], straw: ['straw', 7], beret: ['beret', 1], wimple: ['wimple', 1] };
function hatPart([name, det]) {
  const p = partFor('hat_' + name); if (!p) return null;
  const uv = new Float32Array(p.n * 2);
  for (let i = 0; i < p.n; i++) { uv[i * 2] = Math.atan2(p.pos[i * 3], p.pos[i * 3 + 2]) * 0.11; uv[i * 2 + 1] = p.pos[i * 3 + 1]; }
  return { ...p, uv, reg: new Float32Array(p.n).fill(REG.hood), det: new Float32Array(p.n).fill(det), name };
}
// fit shoulder-draping cloth headgear (hood, coif, wimple) cleanly onto any sex/build/cloak/armor:
// pulls hovering capelet fabric onto the real shoulders & chest, keeps it outside shirts/cloaks/plate, and
// blends skinning from BI.head on the head to body chest/shoulder weights on the capelet so it never hovers or spins rigidly
const HAT_BODY_PAD = {
  ragtunic: 0.008, shirt: 0.007, tunic: 0.010, dress: 0.009, robe: 0.011,
  jerkin: 0.011, chainshirt: 0.012, mail: 0.013, gambeson: 0.017,
  brigandine: 0.020, lightplate: 0.021, heavyplate: 0.026,
};
function fitClothHat(part, body, mHead, fHead, fm, outfitEq) {
  if (!part) return null;
  let minY = 9;
  for (let v = 0; v < part.n; v++) if (part.pos[v * 3 + 1] < minY) minY = part.pos[v * 3 + 1];
  // pure head-only hats (cap, straw, beret) keep simple head-box fit
  if (minY >= 1.64) return fm ? refitHead(part, mHead, fHead) : part;

  const n = part.n, pos = new Float32Array(part.pos);
  const si = new Uint8Array(part.si), sw = new Uint8Array(part.sw);
  // 1) Refit crown to female head while carrying the shoulder capelet down to true female shoulder heights via fm.toF
  if (fm && mHead && fHead) {
    const c0 = [0, 1, 2].map((k) => (mHead.lo[k] + mHead.hi[k]) * 0.5);
    const c1 = [0, 1, 2].map((k) => (fHead.lo[k] + fHead.hi[k]) * 0.5);
    const s = [0, 1, 2].map((k) => (fHead.hi[k] - fHead.lo[k]) / Math.max(1e-4, mHead.hi[k] - mHead.lo[k]));
    for (let v = 0; v < n; v++) {
      const i = v * 3, px = pos[i], py = pos[i + 1], pz = pos[i + 2];
      const hx = c1[0] + (px - c0[0]) * s[0], hy = c1[1] + (py - c0[1]) * s[1], hz = c1[2] + (pz - c0[2]) * s[2];
      const isTail = part.name === 'hood' && pz < -0.135 && Math.abs(px) < 0.05 && py > 1.595;
      if (py >= 1.655 || isTail) { pos[i] = hx; pos[i + 1] = hy; pos[i + 2] = hz; }
      else {
        const k = smooth(1.655, 1.585, py);
        const fy = fm.toF(py);
        pos[i] = hx + (px * (fm.isMale ? 1.0 : 0.90) - hx) * k;
        pos[i + 1] = hy + (fy - hy) * k;
        pos[i + 2] = hz + (pz - hz) * (k * 0.45);
      }
    }
  }

  // 2) Collect torso/neck/shoulder surface points from this body (excluding forearms, hands, lower legs)
  const yLo = fm ? fm.toF(1.38) : 1.38, yHi = fm ? fm.toF(1.67) : 1.67;
  const yNeck = fm ? fm.toF(1.648) : 1.648, yTailMin = fm ? fm.toF(1.592) : 1.592;
  const BP = body.pos, BN = body.nrm, BS = body.si, BW = body.sw, w8 = BW instanceof Uint8Array ? 1 : 255;
  const TORSO_B = new Set([BI.chest, BI.spine, BI.lUA, BI.rUA, BI.head]);
  const surf = [];
  for (let v = 0; v < body.n; v++) {
    const by = BP[v * 3 + 1];
    if (by < yLo || by > yHi) continue;
    const b0 = BS[v * 4];
    if (!TORSO_B.has(b0)) continue;
    if (Math.abs(BP[v * 3]) > 0.24) continue;
    surf.push(v);
  }

  // Match garment + hoodCapelet / cloak shoulder mantle thickness from outfit.js so hood rests flush with zero hovering or neck seam gap
  const bt = outfitEq?.body?.t || '';
  const ck = outfitEq?.cloak?.t || (outfitEq?.back?.t === 'cloak' ? 'woolcloak' : '');
  const isHood = part.name === 'hood';
  const hoodPad = isHood ? 0.008 : 0;
  const baseOff = (HAT_BODY_PAD[bt] || 0.007) + hoodPad + (ck ? (ck === 'furcloak' ? 0.014 : 0.010) : 0);
  // For 'hood', the smooth shoulder capelet is built skin-conforming in outfit.js (or covered by cloakMantle),
  // so pull the lower neck cuff cleanly onto the neck core and drop flared shoulder-skirt triangles below the neck base!
  const yHoodTop = fm ? fm.toF(1.662) : 1.662;
  const yHoodCut = fm ? fm.toF(1.576) : 1.576;
  const isTailV = (px, py, pz) => isHood && pz < -0.118 && Math.abs(px) < 0.062 && py > (fm ? fm.toF(1.55) : 1.55);

  for (let v = 0; v < n; v++) {
    const i = v * 3, px = pos[i], py = pos[i + 1], pz = pos[i + 2];
    const yStart = isHood ? yHoodTop : yNeck;
    if (py >= yStart) continue;
    // Preserve the hood's pointed rear liripipe tail untouched
    if (isTailV(px, py, pz)) continue;

    // 0 at jaw/neck crease -> 1 across neck base & shoulders (fast clean taper on hood eliminates side flare tabs!)
    const capeK = smooth(yStart, yStart - (isHood ? 0.036 : 0.058), py);
    // For 'hood', restrict target body search to the true neck core (|x| <= 0.082) so no flared side lips jut out!
    const xLim = isHood ? 0.082 : 0.24;
    let bestV = -1, bestD = 1e9;
    for (let s = 0; s < surf.length; s++) {
      const bv = surf[s];
      if (Math.abs(BP[bv * 3]) > xLim) continue;
      if (isHood && BP[bv * 3 + 1] < yHoodCut - 0.015) continue;
      const dx = BP[bv * 3] - px, dy = (BP[bv * 3 + 1] - py) * 1.15, dz = BP[bv * 3 + 2] - pz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) { bestD = d; bestV = bv; }
    }
    if (bestV < 0) continue;

    const qx = BP[bestV * 3], qy = BP[bestV * 3 + 1], qz = BP[bestV * 3 + 2];
    let nx = BN[bestV * 3], ny = BN[bestV * 3 + 1], nz = BN[bestV * 3 + 2];
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;

    // Extra shoulder-pauldron clearance only for coif/wimple (hood's neck cuff stays strictly inboard on the neck!)
    let pad = baseOff;
    if (!isHood) {
      if (bt === 'brigandine' || bt === 'lightplate' || bt === 'chitinplate') pad += 0.022 * smooth(0.11, 0.175, Math.abs(qx));
      else if (bt === 'heavyplate' || bt === 'deepplate') pad += 0.032 * smooth(0.10, 0.175, Math.abs(qx));
    }
    // Flush seam right into the top of hoodCapelet / cloakMantle (and flush shoulder drape for coif/wimple)
    const targetOff = isHood ? (pad - 0.002 * capeK) : (pad + 0.002 * (1 - capeK));

    const tx = qx + nx * targetOff, ty = qy + ny * targetOff, tz = qz + nz * targetOff;
    const pull = capeK * 0.99;
    let fx = px + (tx - px) * pull, fy = py + (ty - py) * pull, fz = pz + (tz - pz) * pull;
    // Guarantee strict clearance outside body + garment surface along body normal
    const curOff = (fx - qx) * nx + (fy - qy) * ny + (fz - qz) * nz;
    if (curOff < targetOff - 0.001) {
      const push = (targetOff - 0.001) - curOff;
      fx += nx * push; fy += ny * push; fz += nz * push;
    }
    pos[i] = fx; pos[i + 1] = fy; pos[i + 2] = fz;

    // 3) Blend skinning from BI.head (neck) to nearest torso/shoulder bone weights (chest/lUA/rUA) on the capelet
    if (capeK > 0.02) {
      const b0 = BS[bestV * 4], b1 = BS[bestV * 4 + 1];
      let w0 = Math.round(BW[bestV * 4] * w8), w1 = Math.round(BW[bestV * 4 + 1] * w8);
      // Keep capelet anchored to chest/shoulders (never let head bone re-dominate below the neck)
      const bodyB0 = b0 === BI.head ? BI.chest : b0;
      const bodyB1 = b1 === BI.head ? BI.chest : b1;
      const totB = w0 + w1 || 255;
      const headW = Math.round((1 - capeK) * 255);
      const rem = 255 - headW;
      const bw0 = Math.round(rem * (w0 / totB)), bw1 = rem - bw0;
      if (headW <= 2) {
        si[v * 4] = bodyB0; sw[v * 4] = bw0 + headW;
        si[v * 4 + 1] = bodyB1; sw[v * 4 + 1] = bw1;
        si[v * 4 + 2] = 0; sw[v * 4 + 2] = 0;
      } else if (bw1 <= 2 || bodyB1 === bodyB0) {
        si[v * 4] = BI.head; sw[v * 4] = headW;
        si[v * 4 + 1] = bodyB0; sw[v * 4 + 1] = rem;
        si[v * 4 + 2] = 0; sw[v * 4 + 2] = 0;
      } else {
        si[v * 4] = BI.head; sw[v * 4] = headW;
        si[v * 4 + 1] = bodyB0; sw[v * 4 + 1] = bw0;
        si[v * 4 + 2] = bodyB1; sw[v * 4 + 2] = bw1;
      }
    }
  }
  // Drop flared lower shoulder-skirt triangles on 'hood' (keeping crown, face cowl, clean neck cuff, and liripipe tail!)
  let index = part.index;
  if (isHood) {
    const keep = [];
    for (let k = 0; k < index.length; k += 3) {
      const a = index[k], b = index[k + 1], c = index[k + 2];
      const drop = (v) => {
        const ox = part.pos[v * 3], oy = part.pos[v * 3 + 1], oz = part.pos[v * 3 + 2];
        const fy0 = fm ? fm.toF(oy) : oy;
        if (isTailV(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]) || (oz < -0.118 && Math.abs(ox) < 0.062 && oy > 1.55)) return false;
        return fy0 < yHoodCut || (fy0 < yHoodTop - 0.012 && Math.abs(ox) > 0.095);
      };
      if (drop(a) || drop(b) || drop(c)) continue;
      keep.push(a, b, c);
    }
    index = new Uint16Array(keep);
  }
  return { ...part, pos, index, nrm: part.src ? smoothNormals(pos, index, part.src) : part.nrm, si, sw };
}
// merge parts into one skinned geometry; reg/det < 0 means "painted on the body atlas"
// drop the skin that clothing now covers (parts[0] is the body)
function hideUnder(parts, ps) {
  if (!ps.hide || !ps.hide.size) return;
  const I = parts[0].index, keep = new (I.constructor)(I.length); let n = 0;
  for (let t = 0; t < I.length / 3; t++) if (!ps.hide.has(t)) { keep[n++] = I[t * 3]; keep[n++] = I[t * 3 + 1]; keep[n++] = I[t * 3 + 2]; }
  parts[0] = { ...parts[0], index: keep.subarray(0, n) };
}
// ---------------- closed hands ----------------
// The hands are modelled open and have no finger bones. A fist round a haft is baked per vertex as an offset from the open
// hand (aFist: offset and side, aFistN: normal offset), which the character shader blends in per hand (uFist: left, right).
// Worked in each hand's own rest frame (the bone's: wrist at 0, fingers down -y, thumb forward +z) with u toward the palm,
// in units of a standard 0.203 m hand: the fingers curl from their knuckles round a haft along z lying in front of the
// palm at the base of the fingers, their fan closes up, and the thumb swings in round the far side of the haft.
// yk: the knuckle line; ua: the haft's axis; um, uf: the fingers' middle and palm face, which wrap at rf round the haft
const FIST = { yk: -0.098, ua: 0.034, um: -0.008, uf: 0, rf: 0.025, curl: 0.1, fan: 0.3, tb: [0.012, -0.04, 0.045], tt: [0.05, -0.112, 0.085], td: [0.068, -0.05, -0.015] };
const HAND_LEN = 0.203;
const smooth01 = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// where a closed hand holds a haft, in the hand bone's frame (the haft runs along its z), for a hand of scale hs
export const gripPoint = (side, hs = 1) => new THREE.Vector3((side === 'l' ? -1 : 1) * FIST.ua * hs, FIST.yk * hs, 0);
function fistFor(b, rest) {
  const n = b.n, P = b.pos, N = b.nrm, S = b.si, W = b.sw, w8 = W instanceof Uint8Array ? 1 / 255 : 1;
  const side = new Int8Array(n);   // 1 left, -1 right
  const hs = { l: 0, r: 0 }, cnt = { l: 0, r: 0 };
  for (let v = 0; v < n; v++) {
    let wl = 0, wr = 0;
    for (let k = 0; k < 4; k++) { const bi = S[v * 4 + k], w = W[v * 4 + k] * w8; if (bi === BI.lHand) wl += w; else if (bi === BI.rHand) wr += w; }
    if (wl < 0.01 && wr < 0.01) continue;
    const s = wr >= wl ? 'r' : 'l'; side[v] = s === 'l' ? 1 : -1; cnt[s]++;
    hs[s] = Math.max(hs[s], rest[s + 'Hand'][1] - P[v * 3 + 1]);
  }
  for (const s of ['l', 'r']) hs[s] = hs[s] > 0 ? hs[s] / HAND_LEN : 1;
  // the haft's place in each closed hand; a hand of another shape (a skeleton's bones) holds it just off its palm
  const grip = { l: gripPoint('l', hs.l), r: gripPoint('r', hs.r) };
  for (const s of ['l', 'r']) {
    if (cnt[s] >= 200 || !cnt[s]) continue;
    const sg = s === 'r' ? 1 : -1, J = rest[s + 'Hand']; let um = -1;
    for (let v = 0; v < n; v++) if (side[v] === (s === 'l' ? 1 : -1)) um = Math.max(um, (P[v * 3] - J[0]) * sg);
    grip[s].set(sg * (um + 0.02), -0.5 * hs[s] * HAND_LEN, 0);
  }
  const fist = new Float32Array(n * 4), fistN = new Float32Array(n * 3);
  const F = FIST, tb = F.tb, D = F.ua - F.uf - F.rf, R0 = F.ua - F.um - D;
  let dx = F.tt[0] - tb[0], dy = F.tt[1] - tb[1], dz = F.tt[2] - tb[2]; const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
  // the thumb turns from where it points open (d) to over the top of the haft (td): about axis A by angle ang
  const d0 = new THREE.Vector3(dx, dy, dz), A = new THREE.Vector3(...F.td).normalize(), ang = d0.angleTo(A); A.crossVectors(d0, A).normalize();
  const vT = new THREE.Vector3(), nT = new THREE.Vector3();
  for (let v = 0; v < n; v++) {
    if (!side[v]) continue;
    const s = side[v] > 0 ? 'l' : 'r', sg = s === 'r' ? 1 : -1, J = rest[s + 'Hand'], k = hs[s];
    fist[v * 4 + 3] = side[v];
    // a hand of another shape (a skeleton's bones) keeps its own
    if (cnt[s] < 200) continue;
    const u = (P[v * 3] - J[0]) * sg / k, y = (P[v * 3 + 1] - J[1]) / k, z = (P[v * 3 + 2] - J[2]) / k;
    let nu = N[v * 3] * sg, ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    let u2 = u, y2 = y, z2 = z;
    // the thumb: along the line from its root to its tip, and out of the fingers
    const ru = u - tb[0], ry = y - tb[1], rz = z - tb[2], t = ru * dx + ry * dy + rz * dz;
    const perp = Math.hypot(ru - t * dx, ry - t * dy, rz - t * dz);
    const thumb = t > -0.01 && perp < 0.03 && (u > 0.012 || z > 0.05 || y > -0.1);
    if (thumb) {
      const a = ang * smooth01(-0.005, 0.03, t);
      vT.set(ru, ry, rz).applyAxisAngle(A, a); u2 = tb[0] + vT.x; y2 = tb[1] + vT.y; z2 = tb[2] + vT.z;
      nT.set(nu, ny, nz).applyAxisAngle(A, a); nu = nT.x; ny = nT.y; nz = nT.z;
    } else if (y < F.yk) {
      // a finger: drawn in to the haft and rolled round it from the knuckles, a little tighter toward the tip
      const sd = F.yk - y, ph = sd / R0 * (1 + F.curl * sd / 0.1), r = F.ua - u - D * smooth01(0, 0.02, sd), c = Math.cos(ph), sn = Math.sin(ph);
      u2 = F.ua - r * c; y2 = F.yk - r * sn; z2 = z * (1 - F.fan * smooth01(0, 0.05, sd));
      const nu2 = nu * c - ny * sn; ny = nu * sn + ny * c; nu = nu2;
    }
    fist[v * 4] = (u2 - u) * sg * k; fist[v * 4 + 1] = (y2 - y) * k; fist[v * 4 + 2] = (z2 - z) * k;
    fistN[v * 3] = nu * sg - N[v * 3]; fistN[v * 3 + 1] = ny - N[v * 3 + 1]; fistN[v * 3 + 2] = nz - N[v * 3 + 2];
  }
  return { fist, fistN, hs, grip };
}

export function mergeParts(parts) {
  let nv = 0, ni = 0; for (const p of parts) { nv += p.n; ni += p.index.length; }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), ao = new Float32Array(nv), reg = new Float32Array(nv), det = new Float32Array(nv), col = new Float32Array(nv);
  const neck = new Float32Array(nv * 4);   // where a body's vertex is on the base body, w 2 (the neckline shader); w 0: none
  const si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const fist = new Float32Array(nv * 4), fistN = new Float32Array(nv * 3);
  let o = 0, oi = 0;
  for (const p of parts) {
    pos.set(p.pos, o * 3); nrm.set(p.nrm, o * 3); uv.set(p.uv, o * 2);
    if (p.fist) { fist.set(p.fist, o * 4); fistN.set(p.fistN, o * 3); }
    if (p.neckP) for (let i = 0; i < p.n; i++) { neck[(o + i) * 4] = p.neckP[i * 3]; neck[(o + i) * 4 + 1] = p.neckP[i * 3 + 1]; neck[(o + i) * 4 + 2] = p.neckP[i * 3 + 2]; neck[(o + i) * 4 + 3] = 2; }
    else if (p.hp) neck.set(p.hp, o * 4);
    for (let i = 0; i < p.n; i++) {
      ao[o + i] = p.ao instanceof Uint8Array ? p.ao[i] / 255 : p.ao[i];
      reg[o + i] = p.reg ? p.reg[i] : -1; det[o + i] = p.det ? p.det[i] : 0; col[o + i] = p.col ? p.col[i] : 0;
      for (let k = 0; k < 4; k++) { si[(o + i) * 4 + k] = p.si[i * 4 + k]; sw[(o + i) * 4 + k] = p.sw instanceof Uint8Array ? p.sw[i * 4 + k] / 255 : p.sw[i * 4 + k]; }
    }
    for (let t = 0; t < p.index.length; t++) idx[oi + t] = p.index[t] + o;
    o += p.n; oi += p.index.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aAO', new THREE.BufferAttribute(ao, 1)); g.setAttribute('aReg', new THREE.BufferAttribute(reg, 1)); g.setAttribute('aDet', new THREE.BufferAttribute(det, 1)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 1));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setAttribute('aFist', new THREE.BufferAttribute(fist, 4)); g.setAttribute('aFistN', new THREE.BufferAttribute(fistN, 3)); g.setAttribute('aNeckP', new THREE.BufferAttribute(neck, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.2);
  return g;
}

let outfitFn = null;
export function setOutfitBuilder(fn) { outfitFn = fn; }
// a cape hangs on a grid of extra bones (NR rows by NC columns, row 0 on the shoulders), made for bodies that may wear one; cape.js
// sets them up for each outfit (capeHook) and moves them as cloth
export const CAPE = { NC: 5, NR: 8 };
let capeHook = null;
export function setCapeHook(fn) { capeHook = fn; }

// sRGB 0..1 -> linear (values above 1 stay bright, for glowing eyes)
export const srgbLin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

export class Rig {
  // outfit: { eq, cols } for clothes built onto the body (the dead keep theirs; the player re-dresses)
  // opt.cape: give it cape bones even if this outfit has no cloak (the player, who may put one on)
  constructor(scale = 1, look = null, outfit = null, opt = {}) {
    const L0 = look || {}, foe = L0.kind && FOES.bones[L0.kind];
    const spec = foe ? { bones: FOES.bones[L0.kind].map(([n, p, pos]) => [n, p, pos.slice()]), parts: [], D: {}, f: false } : rigSpec(L0);
    this.spec = spec; this.look = L0; this.kind = foe ? L0.kind : 'human';
    this.hipH = spec.bones[BI.hips][2][1];
    this.body = bodyFor(this.look);
    this.mat = charMaterial();
    if (foe && FOES.tex[L0.kind]) this.mat.uniforms.tBody.value = FOES.tex[L0.kind];
    else if (L0.age === 'old' && CH.tex.old) this.mat.uniforms.tBody.value = CH.tex.old;
    const bones = spec.bones.map(([n, , p]) => { const bn = new THREE.Bone(); bn.name = n; bn.position.set(...p); return bn; });
    spec.bones.forEach(([, par], i) => { if (par >= 0) bones[par].add(bones[i]); });
    const ck = outfit?.eq?.cloak || outfit?.eq?.back?.t === 'cloak';
    if (!foe && (opt.cape || ck)) { this.capeBase = bones.length; for (let k = 0; k < CAPE.NC * CAPE.NR; k++) { const bn = new THREE.Bone(); bn.name = 'cape' + k; bn.matrixAutoUpdate = false; bones.push(bn); } }
    this.rest = {}; spec.bones.forEach(([n, par, p]) => { const pp = par >= 0 ? this.rest[spec.bones[par][0]] : [0, 0, 0]; this.rest[n] = [pp[0] + p[0], pp[1] + p[1], pp[2] + p[2]]; });
    // the fists this body's hands close into, and where each holds a haft (hand frame)
    this.hand = fistFor(this.body, this.rest); this.grip = this.hand.grip; this.grips = {};
    this.headFit = headFit(this.body, this.rest.head);
    this.armOut = 0; if (!foe) this.legCapsules();
    const geo = this.assemble(outfit);
    this.leg = this.legDims();
    const mesh = new THREE.SkinnedMesh(geo, this.mat);
    mesh.add(bones[0]); if (this.capeBase != null) for (let k = this.capeBase; k < bones.length; k++) mesh.add(bones[k]);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    this.mesh = mesh; this.bones = bones; this.B = {}; bones.forEach((bn) => (this.B[bn.name] = bn));
    this.root = new THREE.Group(); this.root.add(mesh); this.root.scale.setScalar(scale); this.scale = scale;
    this.held = { main: null, off: null, head: null, back: null, cape: null }; this.extras = [];
    this.base = newPose(); this.out = newPose();
    this.tints = {};
    shadows();
    scene.add(this.root);
    if (capeHook) capeHook(this);
  }
  assemble(outfit) {
    const L = this.look, f = L.sex === 'f';
    const parts = [{ ...BODY_PART(this.body), fist: this.hand.fist, fistN: this.hand.fistN }];
    this.mat.uniforms.uHoseTop.value = 99; this.shoe = null; this.capeRest = null;
    const bm = !L.kind ? (f ? femaleMap() : maleMap()) : null;
    let fitHead = (p) => p, fh = null;
    if (bm) {
      if (!CH.mHead) CH.mHead = headBox(CH.m.body.pos, 1.66);
      if (bm.isMale) {
        const dy = bm.toF(1.75) - 1.75;
        fh = { lo: [CH.mHead.lo[0], CH.mHead.lo[1] + dy, CH.mHead.lo[2]], hi: [CH.mHead.hi[0], CH.mHead.hi[1] + dy, CH.mHead.hi[2]] };
      } else {
        fh = headBox(this.body.pos, bm.toF(1.66));
      }
      fitHead = (p) => (p ? refitHead(p, CH.mHead, fh) : p);
    }
    if (L.kind && FOES.m[L.kind]) { hairSetup(this, null); if (outfit && outfitFn) { const ps = outfitFn(this, outfit.eq || {}, outfit.cols || {}); for (const p of ps) parts.push(p); hideUnder(parts, ps); this.shoe = ps.sole || null; } return this.footSkin(mergeParts(parts)); }
    const head = outfit?.eq?.head?.t;
    let hair = L.hair || (f ? 'long' : 'short');
    // enclosing headgear hides or flattens hair; open-back hats/helmets keep full hair with only the crown tucked
    const HIDE_HAIR = { wimple: 'bald', greathelm: 'bald', coif: 'crop', hood: 'crop', mailcoif: 'crop', barbute: 'crop', sallet: 'crop', bascinet: 'bald', marshalhelm: 'bald', chitinhelm: 'crop', deephelm: 'bald' };
    if (head && hair !== 'bald' && HIDE_HAIR[head]) hair = HIDE_HAIR[head];
    const hatFit = head && !HIDE_HAIR[head] ? head : null;
    if (hair !== 'bald') {
      const rawH = hairPart(hair, CH.m.body, hatFit);
      const h = rawH ? conformHairToBody(rawH, this.body, outfit?.eq, bm ? CH.mHead : null, fh) : fitHead(partFor('hair_' + hair));
      if (h) parts.push(h);
    }
    hairSetup(this, hair !== 'bald' ? hair : null);
    if (HAT_PART[head]) { const h = fitClothHat(hatPart(HAT_PART[head]), this.body, bm ? CH.mHead : null, fh, bm, outfit?.eq); if (h) parts.push(h); }
    const bd = f ? 'none' : L.beard || 'none';
    const HIDE_BEARD = { wimple: 1, greathelm: 1, bascinet: 1, marshalhelm: 1, deephelm: 1 };
    if (bd !== 'none' && bd !== 'stubble' && !HIDE_BEARD[head]) {
      const rawB = beardPart(bd, CH.m.body) || partFor('beard_' + bd);
      const b = fitHead(warpBeard(rawB, L.face));
      if (b) parts.push(b);
    }
    if (outfit && outfitFn) {
      // clothes are cut on the canonical male frame: show them this body in those heights, then carry them back onto it
      const real = this.body; if (bm) this.body = { ...real, pos: real.canonPos || mapY(real.pos, bm.toM) };
      let ps; try { ps = outfitFn(this, outfit.eq || {}, outfit.cols || {}); } finally { this.body = real; }
      for (const p of ps) parts.push(bm ? { ...p, pos: bm.mapPart ? bm.mapPart(p.pos, p.si, p.sw) : mapY(p.pos, bm.toF) } : p);
      hideUnder(parts, ps);
      this.mat.uniforms.uHoseTop.value = ps.hoseTop == null ? 99 : bm ? bm.toF(ps.hoseTop) : ps.hoseTop;
      this.shoe = ps.sole ? (bm ? mapY(ps.sole, bm.toF) : ps.sole) : null;
      this.capeRest = ps.cape ? { ...ps.cape, rest: bm ? mapY(ps.cape.rest, bm.toF) : ps.cape.rest } : null;
    }
    this.armOut = this.armClearance(parts);
    return this.footSkin(mergeParts(parts));
  }
  // how far (radians) the hanging arms must swing out so the forearms and hands clear the hips and whatever hangs on them
  armClearance(parts) {
    const sh = this.rest.lUA, base = 0.07, W = new Float32Array(120);   // half-width of trunk, legs and clothes per 2 cm of height
    const ARM = new Set([BI.lUA, BI.rUA, BI.lFA, BI.rFA, BI.lHand, BI.rHand, BI.head]);
    parts.forEach((p, j) => {
      const P = p.pos, S = p.si, n = P.length / 3, pad = j === 0 ? 0.026 : 0.036;
      for (let v = 0; v < n; v++) {
        if (ARM.has(S[v * 4]) || S[v * 4] >= NB) continue;   // (a cape is not in the way: the arms push it aside)
        const k = Math.floor(P[v * 3 + 1] / 0.02); if (k >= 0 && k < 120) W[k] = Math.max(W[k], Math.abs(P[v * 3]) + pad);
      }
    });
    const P = this.body.pos, S = this.body.si, arm = [];
    for (let v = 0; v < P.length / 3; v++) { const b = S[v * 4]; if ((b === BI.lFA || b === BI.lHand) && P[v * 3] > 0) arm.push(v); }
    for (let th = base; th < base + 0.32; th += 0.01) {
      const c = Math.cos(th), s = Math.sin(th); let ok = true;
      for (const v of arm) {
        const dx = P[v * 3] - sh[0], dy = P[v * 3 + 1] - sh[1], x = sh[0] + dx * c - dy * s, y = sh[1] + dx * s + dy * c, k = Math.floor(y / 0.02);
        if (k >= 0 && k < 120 && x < W[k]) { ok = false; break; }
      }
      if (ok) return th - base;
    }
    return 0.32;
  }
  // capsules round each thigh and shin, sized from this body, that clothes hanging over the legs are pushed out of
  legCapsules() {
    const P = this.body.pos, S = this.body.si, U = this.mat.uniforms.uLegP.value, R = this.rest;
    const sides = [['lTh', 'lSh'], ['rTh', 'rSh']], rad = [[], [], []];
    sides.forEach(([th, sh], k) => {
      const A = R[th], K = R[sh], An = [K[0], K[1] - (A[1] - K[1]) * 0.93, K[2]];
      U[k * 3].set(...A); U[k * 3 + 1].set(...K); U[k * 3 + 2].set(...An);
      const seg = (a, b, x, y, z) => { const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
        const t = clamp(((x - a[0]) * ab[0] + (y - a[1]) * ab[1] + (z - a[2]) * ab[2]) / L2, 0, 1);
        return [t, Math.hypot(x - a[0] - ab[0] * t, y - a[1] - ab[1] * t, z - a[2] - ab[2] * t)]; };
      for (let v = 0; v < P.length / 3; v++) {
        const b = S[v * 4], x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
        if (b === BI[th]) { const [t, d] = seg(A, K, x, y, z); if (t > 0.3 && t < 0.6) rad[0].push(d); else if (t > 0.85) rad[1].push(d); }
        else if (b === BI[sh]) { const [t, d] = seg(K, An, x, y, z); if (t < 0.62) rad[1].push(d); else if (t < 0.97) rad[2].push(d); }
      }
    });
    const q = (a, f, d) => { if (!a.length) return d; a.sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * f))]; };
    // a little over the flesh (including full calf bulge): hose, mail, greaves and boot cuffs sit inside the cloth push
    this.mat.uniforms.uLegR.value.set(q(rad[0], 0.94, 0.088) + 0.028, q(rad[1], 0.94, 0.068) + 0.036, q(rad[2], 0.94, 0.05) + 0.034, 0.024);
  }
  // the feet follow their ankles: whatever is skinned to a shin below the ankle moves to the foot, eased across the joint
  footSkin(g) {
    const si = g.attributes.skinIndex.array, sw = g.attributes.skinWeight.array, pos = g.attributes.position.array, an = this.rest.lFoot[1];
    for (let v = 0; v < pos.length / 3; v++) {
      const f = 1 - smooth(an - 0.025, an + 0.035, pos[v * 3 + 1]); if (f <= 0) continue;
      for (let k = 0; k < 4; k++) {
        const b = si[v * 4 + k], ft = b === BI.lSh ? BI.lFoot : b === BI.rSh ? BI.rFoot : -1;
        if (ft < 0 || sw[v * 4 + k] <= 0) continue;
        if (f > 0.999) { si[v * 4 + k] = ft; continue; }
        let j = 0; while (j < 4 && sw[v * 4 + j] > 0) j++;
        if (j < 4) { si[v * 4 + j] = ft; sw[v * 4 + j] = sw[v * 4 + k] * f; sw[v * 4 + k] *= 1 - f; } else if (f > 0.5) si[v * 4 + k] = ft;
      }
    }
    return g;
  }
  // this body's legs, for standing its feet on the ground (the measurements LEG0 lists): the sole is the underside of the vertices
  // skinned to the left shin below the ankle, seen from the side (its lower hull, heel to toe), set level with the ground at rest.
  // Shod, it is the shoe's sole (outfit.js) as it is, under the ankle: the body stands up to lift higher (apply) so that sole is
  // on the ground, and the ankle is that much higher over it.
  legDims() {
    const R = this.rest, b = this.body, knee = R.lSh[1], hipJ = R.lTh[1], an = R.lFoot[1], k = knee / 0.48;
    const P = b.pos, S = b.si, n = P.length / 3, low = new Map(), F = []; let y0 = 1e9, x0 = 1e9, x1 = -1e9;
    for (let v = 0; v < n; v++) if (S[v * 4] === BI.lSh && P[v * 3 + 1] < an) F.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
    const sh = this.shoe; if (sh) for (let i = 0; i < sh.length; i++) F.push(sh[i]);
    for (let i = 0; i < F.length; i += 3) {
      const y = F[i + 1], c = Math.round((F[i + 2] - R.lSh[2]) / 0.01);
      y0 = Math.min(y0, y); if (!(low.get(c) <= y)) low.set(c, y);
    }
    for (let i = 0; i < F.length; i += 3) if (F[i + 1] < y0 + 0.012) { const x = F[i] - R.lSh[0]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
    const lift = sh ? Math.max(0, -y0) : 0, base = sh ? an : y0 + an;
    const pts = [...low.entries()].sort((p, q) => p[0] - q[0]).map(([c, y]) => [c * 0.01, y - base]), hull = [];
    for (const p of pts) { while (hull.length > 1) { const [a, o] = [hull[hull.length - 2], hull[hull.length - 1]]; if ((o[0] - a[0]) * (p[1] - a[1]) - (o[1] - a[1]) * (p[0] - a[0]) <= 0) hull.pop(); else break; } hull.push(p); }
    const ok = hull.length > 1 && hull[hull.length - 1][0] - hull[0][0] > 0.05;
    const sole = ok ? new Float32Array(hull.flat()) : LEG0.sole.map((v) => v * k);
    return { hh: this.hipH, hj: hipJ - this.hipH, hx: R.lTh[0], th: hipJ - knee, sh: knee - an, an: an + lift, sole, lift,
      fx: ok ? (x0 + x1) / 2 : LEG0.fx * k, fw: ok ? Math.max(0.02 * k, (x1 - x0) / 2) : LEG0.fw * k };
  }
  setOutfit(outfit) { const g = this.assemble(outfit); this.leg = this.legDims(); this.mesh.geometry.dispose(); this.mesh.geometry = g; if (capeHook) capeHook(this); }
  setExtras() {}
  // colours for each painted region (sRGB triples); unspecified regions fall back sensibly
  paint(cols) {
    const L = this.look, f = L.sex === 'f', T = this.mat.uniforms.uTint.value;
    const skin = cols.skin || [0.88, 0.7, 0.57], hair = cols.hair || [0.2, 0.15, 0.1], body = cols.body || skin;
    const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
    const mixc = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    const feet = cols.feet || skin;
    const v = {
      skin, hair, body, arms: cols.arms || body, fore: cols.fore || skin, legs: cols.legs || body, legs2: cols.legs2 || cols.legs || body, feet,
      leather: cols.leather || [0.3, 0.2, 0.12], metal: cols.metal || [0.62, 0.63, 0.67], brass: cols.brass || [0.7, 0.56, 0.28],
      lips: cols.mouth || [skin[0] * 0.9 + 0.04, skin[1] * 0.74, skin[2] * 0.72],
      stubble: f ? skin : (L.beard === 'stubble'
        ? (cols.beard || mixc(skin, hair, 0.42))
        : (L.beard && L.beard !== 'none' && L.beard !== 'moustache' && L.beard !== 'goatee' && L.beard !== 'vandyke' && L.beard !== 'muttonchops'
          ? mixc(skin, hair, 0.24) : mixc(skin, hair, 0.06))),
      brow: cols.brow || mul(hair, 0.85), iris: cols.eye || [0.16, 0.11, 0.07], eyewhite: cols.eyewhite || [0.86, 0.83, 0.78],
      hood: cols.hood || body, cuff: cols.cuff || mixc(feet, [0.8, 0.64, 0.44], 0.62), trim: cols.trim || mul(body, 0.8), rope: cols.rope || [0.62, 0.55, 0.4],
    };
    // a cloak's cloth and its collar, fur or border
    v.cloak = cols.cloak || v.trim; v.cloak2 = cols.cloak2 || mul(v.cloak, 0.7); v.cloak3 = cols.cloak3 || mul(v.cloak, 0.52);
    // colour management is off (core.js), so tints are linearised here: the shader works in linear light
    for (const k in REG) { const c = v[k] || [1, 0, 1]; T[REG[k]].setRGB(srgbLin(c[0]), srgbLin(c[1]), srgbLin(c[2])); }
    this.tints = v;
  }
  attach(slot, obj, bone) {
    if (this.held[slot]) this.held[slot].parent?.remove(this.held[slot]);
    this.held[slot] = obj;
    if (obj && slot === 'head' && this.headFit) { obj.position.add(this.headFit.pos); obj.scale.multiplyScalar(this.headFit.s); }
    if (obj) this.B[bone].add(obj);
    // a hand that holds something (or grips a shield strapped to its forearm) closes on it
    this.grips[slot] = !obj ? null : bone === 'rHand' ? 'r' : bone === 'lHand' || bone === 'lFA' ? 'l' : null;
    const g = Object.values(this.grips);
    this.setFist('l', g.includes('l') ? 1 : 0); this.setFist('r', g.includes('r') ? 1 : 0);
  }
  // close a hand ('l' or 'r') by k: 0 open, 1 a fist round a haft
  setFist(side, k) { this.mat.uniforms.uFist.value[side === 'l' ? 'x' : 'y'] = k; }
  fistOf(side) { return this.mat.uniforms.uFist.value[side === 'l' ? 'x' : 'y']; }
  // seat a thing held along its +z in a hand, the hand closing hold metres up it from the thing's origin
  seat(m, side, hold = 0) { m.position.copy(this.grip[side]); m.position.z -= hold; return m; }
  apply(P) {
    const bs = this.bones;
    for (let i = 1; i < NB; i++) bs[i].rotation.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    // arms hanging at the sides swing out just enough to clear the hips (and a skirt), whatever the build
    if (this.armOut) for (const [i, s] of [[IX.lUA / 3, 1], [IX.rUA / 3, -1]]) { const k = clamp(1 - Math.abs(P[i * 3]) / 0.9, 0, 1); bs[i].rotation.z += s * this.armOut * k; }
    // shod, the body stands on its soles while it is upright (not lying dead or tumbling through a roll), and the legs are solved
    // from where the hips then are
    const up = this.leg.lift && this.leg.lift * smooth(0.5, 0.85, Math.cos(P[IX.hips]) * Math.cos(P[IX.hips + 2])); this.leg.hh = this.hipH + up;
    bs[1].position.set(0, this.hipH + P[HY] + up, P[HZ]);
  }
  place(x, y, z, yaw, groundY, shadow = true) {
    this.root.position.set(x, y, z); this.root.rotation.y = yaw;
    // inside the sun's shadow box real shadows take over from the blob
    if (shadow && U.uShadowOn.value && Math.hypot(x - camera.position.x, z - camera.position.z) < 44) shadow = false;
    if (shadow && shadowN < MAXSH) { const s = 0.95 * this.scale; shP.set(x, (groundY ?? y) + 0.03, z); shS.set(s, 1, s); shM.compose(shP, shQ, shS); shadowIM.setMatrixAt(shadowN++, shM); }
  }
  dispose() { scene.remove(this.root); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

// ---------------- legs and feet ----------------
// A leg in its own plane (z forward, y up, rig units, from the body's ground): the hip joint sits hh + P[HY] + hj up and hx to the
// side, P[HZ] forward; thigh angle from straight down a = -P[Th], knee bend k = P[Sh]; the ankle is th sin a + sh sin(a - k) forward
// of the hip joint and th cos a + sh cos(a - k) below it, an over the sole. A foot pitches with its shin, by P[Th] + P[Sh], and then
// by its own ankle, P[Foot] (toes down when positive), and rolls by P[Foot + 2]; its sole is a side profile from heel to toe (points
// [z, y] from the ankle, the lowest an below it), fw wide either side of fx.
const THIGH = 0.43, SHIN = 0.395, HIP_J = -0.04, ANKLE = 0.085, HIP_H = 0.95;
export const LEG0 = { hh: HIP_H, hj: HIP_J, hx: 0.1, th: THIGH, sh: SHIN, an: ANKLE, sole: new Float32Array([-0.06, -ANKLE, 0.197, -ANKLE]), fx: 0.007, fw: 0.037 };
const DORSI = 0.6, PLANTAR = 0.9, ROLL = 0.35;   // how far an ankle bends: toes up, toes down, and over to the side
const LEGS = [['l', 1], ['r', -1]];
// two-bone IK: the ankle to (dz forward, dy up) from the hip joint, the knee bending forward
function solveLeg(P, side, dz, dy, L) {
  const th = L.th, sh = L.sh, Dd = Math.min(Math.hypot(dz, dy), th + sh - 0.002);
  const kneeInt = Math.acos(clamp((th * th + sh * sh - Dd * Dd) / (2 * th * sh), -1, 1));
  const a = Math.atan2(dz, -dy), b = Math.acos(clamp((th * th + Dd * Dd - sh * sh) / (2 * th * Dd), -1, 1));
  P[IX[side + 'Th']] = -(a + b); P[IX[side + 'Sh']] = Math.PI - kneeInt;
}
// how high the ankle stands over the lowest point of the sole with the foot pitched by th (the sole: [z forward, y up] pairs from the ankle)
function soleH(L, th) {
  const c = Math.cos(th), s = Math.sin(th), S = L.sole; let m = -1e9;
  for (let i = 0; i < S.length; i += 2) m = Math.max(m, S[i] * s - S[i + 1] * c);
  return m;
}
// the ankle by forward kinematics: [z forward of the body, y over its ground] (a shared array: read it at once)
const AK = [0, 0];
function ankleOf(P, side, L, dropY = P[HY], fwdZ = P[HZ]) {
  const a = -P[IX[side + 'Th']], k = P[IX[side + 'Sh']];
  AK[0] = fwdZ + L.th * Math.sin(a) + L.sh * Math.sin(a - k); AK[1] = L.hh + dropY + L.hj - L.th * Math.cos(a) - L.sh * Math.cos(a - k);
  return AK;
}
// a leg set down flat: the ankle to z (forward of the hip joint) at lift over flat ground, the foot laid flat as far as the ankle
// bends, the toes taking the weight past that
function flatLeg(P, side, z, hip, lift, L) {
  const iT = IX[side + 'Th'], iS = IX[side + 'Sh'];
  let y = L.an + lift;
  for (let it = 0; it < 3; it++) {
    solveLeg(P, side, z, y - hip, L);
    const sh = P[iT] + P[iS], ft = clamp(-sh, -DORSI, PLANTAR); P[IX[side + 'Foot']] = ft;
    const need = soleH(L, sh + ft) + lift; if (need <= y + 1e-4) break; y = need;
  }
}

// Feet on the land. Poses are drawn for flat ground at the body's height (y); on real ground the land is sampled under each foot's
// heel and toes, and its slope found along and across the foot. The pelvis sinks by the lower planted foot's drop (smoothed, at most
// 0.35 m) so that foot still reaches; a foot whose sole would go into the land is first turned at the ankle toward the slope, as little
// as keeps it out, then, if that is not enough, lifted onto it by re-solving the leg. A foot swinging clear stays as animated, except
// that near the land it rolls to the slope across, and coming down onto a slope it turns by the slope along it before it gets there.
// What all that changes in the legs is eased from frame to frame: a change of pace sharper than a leg could make in one frame (a foot
// let go at toe-off as the shin whips back, a straight knee re-solved for a few millimetres of lift, the land under a foot changing at
// an edge) is spread over the next few frames instead of landing in one, though never so far that the sole sinks more than FSINK into
// the land: there the leg catches up with where it was going just as far as takes it out.
// ground(x, z, y): what a foot there stands on (y, the body's feet, finds caves and props). on: whether the body stands on the ground
// (not rolling, in the air, swimming or dead); the fitting fades in and out with it. air: the body is in the air (or has just come down
// from it): the feet are not fitted, but still kept out of the land, so a landing never sinks them.
const FS = new Float32Array(20), FA = new Float32Array(4), FD = new Float32Array(4), FE = new Float32Array(4);
const CHL = [IX.lTh, IX.lSh, IX.lFoot, IX.lFoot + 2], CHR = [IX.rTh, IX.rSh, IX.rFoot, IX.rFoot + 2];
// the land under a point of a foot (lx to the side, lz forward, in the pelvis's frame), in rig units over the body's ground
let GX = 0, GY = 0, GZ = 0, GS = 1, GCY = 1, GSY = 0, GCH = 1, GSH = 0, GHZ = 0, GF = null;
function landAt(lx, lz) {
  const bx = GCH * lx + GSH * lz, bz = -GSH * lx + GCH * lz + GHZ;
  return clamp((GF(GX + (GCY * bx + GSY * bz) * GS, GZ + (-GSY * bx + GCY * bz) * GS, GY) - GY) / GS, -1, 0.5);
}
// the sole's clearance over land rising by `along` per unit forward (ga under the ankle), the ankle at height h and the foot
// pitched by t: its lowest point over the land, less what an unmet roll sinks an edge
function clearOf(L, h, t, ga, along, edge) {
  const c = Math.cos(t), s = Math.sin(t), S = L.sole; let m = 1e9;
  for (let i = 0; i < S.length; i += 2) { const z = S[i], y = S[i + 1]; m = Math.min(m, h + y * c - z * s - ga - along * (y * s + z * c)); }
  return m - edge;
}
// keep a foot's sole `need` over the land (a negative need lets it sink that far), from the leg as it is posed now: turn the foot toward
// the slope only as far as that takes, then, if laid flat is not enough, lift the ankle by re-solving the leg, the ankle bending the foot
// as far as it can. The land and the hip joint are the foot's FS numbers (o). Returns how far the ankle was lifted.
function fitFoot(P, side, L, o, edge, need) {
  const iT = IX[side + 'Th'], iS = IX[side + 'Sh'], iF = IX[side + 'Foot'], hp = P[IX.hips], hip = FS[o + 2], along = FS[o + 4];
  const a = -P[iT], kn = P[iS], az = L.th * Math.sin(a) + L.sh * Math.sin(a - kn), ay = hip - L.th * Math.cos(a) - L.sh * Math.cos(a - kn);
  const ga = FS[o + 3] + along * (az - FS[o]), tg = -Math.atan(along), t0 = P[iT] + P[iS] + P[iF] + hp, ge = ga + need;
  if (clearOf(L, ay, t0, ge, along, edge) >= 0) return 0;
  let t = t0, h = ay, lift = 0;
  if (clearOf(L, h, tg, ge, along, edge) < 0) t = tg;
  else { let lo = 0, hi = 1; for (let it = 0; it < 8; it++) { const m = (lo + hi) / 2; if (clearOf(L, h, t0 + (tg - t0) * m, ge, along, edge) < 0) lo = m; else hi = m; } t = t0 + (tg - t0) * hi; }
  for (let it = 0; it < 3; it++) {
    const c = clearOf(L, h, t, ge, along, edge);
    if (c < -1e-4) { h -= c; solveLeg(P, side, az, h - hip, L); lift = h - ay; }
    // the ankle bends the foot to that pitch from wherever the shin now leans, as far as it can
    const sh = P[iT] + P[iS] + hp, ft = clamp(t - sh, -DORSI, PLANTAR);
    P[iF] = ft; t = sh + ft;
    if (clearOf(L, h, t, ge, along, edge) >= -1e-4) break;
  }
  return lift;
}
// how far the sole of a foot posed as P is over the land (less `need`), the land and hip joint being the foot's FS numbers (o) and the
// foot rolled from the slope across (sl) by the leg's lean
function soleClear(P, side, L, o, sl, lean, need) {
  const iT = IX[side + 'Th'], iS = IX[side + 'Sh'], iF = IX[side + 'Foot'], hip = FS[o + 2], along = FS[o + 4];
  const a = -P[iT], kn = P[iS], az = L.th * Math.sin(a) + L.sh * Math.sin(a - kn), ay = hip - L.th * Math.cos(a) - L.sh * Math.cos(a - kn);
  return clearOf(L, ay, P[iT] + P[iS] + P[iF] + P[IX.hips], FS[o + 3] + along * (az - FS[o]) + need, along, L.fw * Math.abs(Math.tan(sl - lean - P[iF + 2])));
}
// Easing what the feet change (per foot: thigh, knee, ankle pitch and roll, as offsets from the pose as animated). Each frame the change
// is followed exactly, except that its pace may turn by at most FJERK (rad/s^2) from one frame to the next: the rest goes into an offset
// that dies away, critically damped at FEASE (1/s), over the next few frames. The offset only ever holds a change back, never carries it
// past where it was going or away from it (so a foot set down stops on the land instead of bouncing off it).
const FJERK = 190, FEASE = 32, FSINK = 0.005, FNEAR = 0.08, FMEET = 0.25;
function easeFoot(ik, i, want, dt, rdt) {
  let o = ik.o[i], ov = ik.ov[i];
  if (o !== 0 || ov !== 0) { const e = Math.exp(-FEASE * dt), b = ov + FEASE * o; o = (o + b * dt) * e; ov = (ov - FEASE * b * dt) * e; }
  const d = ik.d[i], lim = FJERK * dt * dt;
  let y = want + o; const j = y - (d + (d - ik.d1[i]) * rdt);
  if (j > lim) { o -= j - lim; y -= j - lim; } else if (j < -lim) { o -= j + lim; y -= j + lim; }
  // it may lag behind where it is going, but not pass it, nor turn away from it
  const lo = Math.min(d, want), hi = Math.max(d, want);
  if (y < lo || y > hi) { y = y < lo ? lo : hi; o = y - want; ov = 0; }
  ik.o[i] = o; ik.ov[i] = ov;
  return y;
}
export function plantFeet(rig, P, x, y, z, yaw, ground, on, dt, air = false) {
  const L = rig.leg; if (!L) return;
  const ik = rig.ik || (rig.ik = { w: 0, gw: 0, drop: 0, lift: [0, 0], t: -1, dt: 0, n: 0, d: new Float32Array(8), d1: new Float32Array(8), o: new Float32Array(8), ov: new Float32Array(8), ca: new Float32Array(2), meet: new Float32Array(2) });
  // w: how far the feet are fitted to the land; gw: how far they are kept out of it (in the air too, so a landing never sinks them)
  ik.w = damp(ik.w, on ? 1 : 0, on ? 25 : 20, dt); ik.gw = damp(ik.gw, on || air ? 1 : 0, on || air ? 25 : 20, dt);
  if (!on && !air && ik.w < 0.01 && ik.gw < 0.01) { ik.w = ik.gw = 0; ik.drop = 0; ik.lift[0] = ik.lift[1] = 0; ik.n = 0; return; }
  // the easing carries on only from the frame just before (not across frames this body went unposed)
  if (!(dt > 0 && dt < 0.1 && Math.abs(G.t - dt - ik.t) < dt * 0.25 + 1e-6)) ik.n = 0;
  const n = ik.n, rdt = n ? dt / ik.dt : 1; ik.t = G.t; ik.dt = dt; ik.n = Math.min(n + 1, 9);
  const s = rig.scale, roll = P[IX.hips + 2];
  GX = x; GY = y; GZ = z; GS = s; GCY = Math.cos(yaw); GSY = Math.sin(yaw); GCH = Math.cos(P[IX.hips + 1]); GSH = Math.sin(P[IX.hips + 1]); GHZ = P[HZ]; GF = ground;
  let target = 0, planted = 0;
  for (let k = 0; k < 2; k++) {
    const side = k ? 'r' : 'l', sg = k ? -1 : 1, iT = IX[side + 'Th'], iS = IX[side + 'Sh'], iF = IX[side + 'Foot'], o = k * 10;
    const a = -P[iT], kn = P[iS], th0 = P[iT] + P[iS] + P[iF] + P[IX.hips], c0 = Math.cos(th0), s0 = Math.sin(th0);
    const hip = L.hh + P[HY] + L.hj + sg * L.hx * Math.sin(roll);
    const az = L.th * Math.sin(a) + L.sh * Math.sin(a - kn), ay = hip - L.th * Math.cos(a) - L.sh * Math.cos(a - kn);
    const ax = sg * (L.hx + L.fx) + (hip - ay) * Math.sin(P[iT + 2] + roll);
    // heel, and the toes either side: the land's height under the ankle and its slope along and across the foot
    const S = L.sole, e = S.length - 2, zh = az + S[1] * s0 + S[0] * c0, zt = az + S[e + 1] * s0 + S[e] * c0;
    const gh = landAt(ax, zh), gi = landAt(ax - sg * L.fw, zt), go = landAt(ax + sg * L.fw, zt);
    const along = ((gi + go) / 2 - gh) / Math.max(0.05, zt - zh), across = sg * (go - gi) / (2 * L.fw), ga = gh + along * (az - zh);
    // planted: the animated sole is (nearly) down on flat ground; a foot over a drop of more than half a metre hangs
    const pl = 1 - smooth(0.02, 0.12, ay - soleH(L, th0));
    if (ga > -0.5) target = Math.min(target, ga * pl);
    planted += pl;
    FS[o] = az; FS[o + 2] = hip; FS[o + 3] = ga; FS[o + 4] = along; FS[o + 5] = across;
    FS[o + 8] = clearOf(L, ay, th0, ga, along, 0);   // the animated sole's clearance over the land
  }
  // the pelvis follows the planted feet only (held through a running stride's flight; let go in the air)
  if (air) ik.drop = damp(ik.drop, 0, 20, dt);
  else if (planted > 0.05) ik.drop = damp(ik.drop, Math.max(target, -0.35 / s), 10 * Math.min(1, planted), dt);
  const drop = ik.drop * ik.w, w = ik.w; P[HY] += drop;
  for (let k = 0; k < 2; k++) {
    const side = k ? 'r' : 'l', iT = IX[side + 'Th'], iS = IX[side + 'Sh'], iF = IX[side + 'Foot'], o = k * 10, CH = k ? CHR : CHL;
    FS[o + 2] += drop;
    const cA = FS[o + 8] + drop, near = 1 - smooth(0, FNEAR, cA);
    for (let c = 0; c < 4; c++) FA[c] = P[CH[c]];
    // rolled to the slope across (as the foot comes down to it), less the leg's own lean, as far as the ankle turns; an edge it
    // cannot meet is kept out of the land
    const sl = Math.atan(FS[o + 5]), lean = P[iT + 2] + P[IX.hips + 2], fr = clamp(sl * near - lean, -ROLL, ROLL);
    P[iF + 2] = fr;
    // a foot coming down turns by the slope along it over its last FMEET before it meets the land (its pose is drawn for flat ground,
    // and on a hillside the land would otherwise slap it round in a frame); it lets go of that as it lifts away again
    const fall = n ? cA - ik.ca[k] : 0; ik.ca[k] = cA;
    ik.meet[k] = Math.max(fall < 0 || cA <= 0 ? 1 - smooth(0, FMEET, cA) : 0, n ? ik.meet[k] - 8 * dt : 0);
    const sh0 = FA[0] + FA[1] + P[IX.hips], pre = clamp(sh0 + FA[2] - Math.atan(FS[o + 4]) * ik.meet[k] * (on || air ? 1 : 0), sh0 - DORSI, sh0 + PLANTAR) - sh0;
    P[iF] = pre;
    const lift = fitFoot(P, side, L, o, L.fw * Math.abs(Math.tan(sl - lean - fr)), 0);
    // what that changes, faded with the footing (the turn toward the slope held in the air), and eased...
    for (let c = 0; c < 4; c++) {
      const want = (P[CH[c]] - FA[c]) * w + (c === 2 && air ? (pre - FA[2]) * (1 - w) : 0);
      FD[c] = want; P[CH[c]] = FA[c] + (n < 2 ? want : easeFoot(ik, k * 4 + c, want, dt, rdt));
    }
    // ...but the sole kept out of the land: where easing has left it sunk more than FSINK, the leg catches up with where it was going
    // just as far as takes it out (and is fitted from there if even that is not enough, as in the air); this fades in and out with gw
    if (ik.gw > 0.001 && soleClear(P, side, L, o, sl, lean, -FSINK) < 0) {
      for (let c = 0; c < 4; c++) FE[c] = P[CH[c]];
      const at = (m) => { for (let c = 0; c < 4; c++) P[CH[c]] = FE[c] + (FA[c] + FD[c] - FE[c]) * m; return soleClear(P, side, L, o, sl, lean, -FSINK); };
      if (at(1) < 0) fitFoot(P, side, L, o, L.fw * Math.abs(Math.tan(sl - lean - P[iF + 2])), -FSINK);
      else { let lo = 0, hi = 1; for (let it = 0; it < 7; it++) { const m = (lo + hi) / 2; if (at(m) < 0) lo = m; else hi = m; } at(hi); }
      if (ik.gw < 1) for (let c = 0; c < 4; c++) P[CH[c]] = FE[c] + (P[CH[c]] - FE[c]) * ik.gw;
    }
    for (let c = 0; c < 4; c++) {
      const i = k * 4 + c, v = P[CH[c]] - FA[c];
      ik.o[i] = v - FD[c]; if (n < 2) ik.ov[i] = 0;
      ik.d1[i] = n ? ik.d[i] : v; ik.d[i] = v;
    }
    ik.lift[k] = lift;
  }
}

// ---------------- locomotion (writes every channel of P) ----------------
// Gait curves per leg over one stride (u = 0 at that foot's heel strike), from walking and running studies:
// hip flexion (forward +) and knee flexion in degrees. Looped and interpolated with Catmull-Rom.
const GAIT = {
  walk: { hip: [[0, 26], [0.1, 22], [0.3, 6], [0.5, -10], [0.6, -8], [0.72, 8], [0.86, 26], [1, 26]],
    knee: [[0, 4], [0.12, 17], [0.26, 7], [0.42, 5], [0.55, 22], [0.66, 52], [0.74, 60], [0.86, 30], [0.95, 6], [1, 4]] },
  run: { hip: [[0, 30], [0.18, 6], [0.36, -16], [0.5, -4], [0.68, 36], [0.84, 44], [1, 30]],
    knee: [[0, 22], [0.12, 40], [0.34, 16], [0.5, 70], [0.66, 108], [0.8, 70], [0.93, 26], [1, 22]] },
};
function loopCR(keys, u) {
  u = u - Math.floor(u);
  let i = 0; while (i < keys.length - 2 && keys[i + 1][0] <= u) i++;
  const k0 = keys[i], k1 = keys[i + 1], t = (u - k0[0]) / Math.max(1e-6, k1[0] - k0[0]);
  const pv = i > 0 ? keys[i - 1][1] : keys[keys.length - 2][1], nx = i + 2 < keys.length ? keys[i + 2][1] : keys[1][1];
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * k0[1]) + (-pv + k1[1]) * t + (2 * pv - 5 * k0[1] + 4 * k1[1] - nx) * t2 + (-pv + 3 * k0[1] - 3 * k1[1] + nx) * t3);
}
const R_ = Math.PI / 180;
// stride length grows with speed; the phase advances by pi per step
export const strideLen = (v) => 0.5 + 0.22 * v;
export const stepRate = (v) => (v < 0.15 ? 0 : Math.PI * v / strideLen(v));
// swimming: natural freestyle crawl when moving (streamlined pitch, torso roll, high-elbow recovery, flutter kick) and sculling when treading
function swimPose(o, P) {
  const t = G.t, a = o.phase, mv = clamp((o.speed || 0) * 3.2, 0, 1), tr = 1 - mv, spk = clamp(+o.sprint || 0, 0, 1);
  P.fill(0);
  const roll = Math.sin(a);
  set(P, 'hips', 0.10 * tr + (1.12 + 0.12 * spk) * mv, -roll * 0.14 * mv, roll * (0.24 + 0.08 * spk) * mv);
  set(P, 'spine', -0.14 * mv + 0.08 * tr, 0, 0);
  set(P, 'chest', -0.12 * mv, roll * 0.24 * mv, roll * 0.16 * mv);
  set(P, 'head', -(0.88 + 0.12 * spk) * mv - 0.05 * tr, -roll * 0.16 * mv, -roll * 0.18 * mv);
  for (const [side, off, sg] of [['l', 0, 1], ['r', Math.PI, -1]]) {
    const ph = a + off, sw = Math.sin(ph), cw = Math.cos(ph), rec = Math.max(0, cw);
    // freestyle arm stroke: overhead reach into deep underwater pull, high-elbow over-water recovery
    const crawlX = -1.55 - 1.35 * sw, crawlY = -sg * 0.35 * rec, crawlZ = sg * (0.18 + 0.62 * rec);
    const crawlElb = 0.22 + 0.95 * rec + 0.45 * Math.max(0, -sw);
    // figure-8 sculling sweep when treading water
    const tp = t * 2.4 + off;
    const treadX = -0.62 + Math.sin(tp) * 0.22, treadY = sg * Math.sin(tp) * 0.25, treadZ = sg * (0.58 + Math.cos(tp) * 0.30);
    const treadElb = 0.85 + Math.sin(tp + 0.8) * 0.25;
    set(P, side + 'UA', crawlX * mv + treadX * tr, crawlY * mv + treadY * tr, crawlZ * mv + treadZ * tr);
    set(P, side + 'FA', -(crawlElb * mv + treadElb * tr), 0, 0);
    set(P, side + 'Hand', (0.15 + 0.22 * Math.max(0, -sw)) * mv + 0.2 * tr, 0, 0);
    // hip-driven flutter kick with pointed toes when moving, gentle eggbeater/cycle when treading
    const kick = Math.sin(a * 3.0 + off), cyc = Math.sin(t * 2.6 + off);
    const thX = (-0.06 + kick * (0.24 + 0.08 * spk)) * mv + (-0.52 + cyc * 0.32) * tr;
    const shX = (0.18 + Math.max(0, -kick) * 0.42) * mv + (0.85 + Math.cos(t * 2.6 + off) * 0.38) * tr;
    set(P, side + 'Th', thX, 0, sg * (0.04 * mv + 0.08 * tr));
    set(P, side + 'Sh', shX, 0, 0);
    set(P, side + 'Foot', (0.52 + kick * 0.12) * mv + (0.22 + cyc * 0.18) * tr, 0, 0);
  }
  P[HY] = Math.sin(t * 2.4) * 0.03 * tr + Math.cos(a * 2) * 0.025 * mv;
  P[HZ] = 0;
  return P;
}
export function locomotion(o, P) {
  if (o.swim) return swimPose(o, P);
  const p = o.phase, sp = o.speed, t = G.t, seed = o.seed || 0;
  const v = o.v ?? sp * 4.6, move = clamp(sp * 3, 0, 1);
  // o.runK (optional): the walk-to-run blend, for a body that eases it in time (it would otherwise sweep through in a couple of frames
  // as the speed comes up or dies away, morphing the stride in a jerk)
  const runK = (o.runK ?? smooth(0.42, 0.72, sp)) * move, walkK = move * (1 - runK);
  // stride-matched amplitude: walking curves are drawn for ~0.8 m steps, running for ~1.5 m
  // sprint: how far into a sprint (0..1; true counts as 1)
  const spk = clamp(+o.sprint || 0, 0, 1), L = strideLen(v), aw = clamp(L / 0.82, 0.25, 1.25), ar = clamp(L / 1.5, 0.55, 1.2) * (1 + 0.12 * spk);
  P.fill(0);
  const uL = (p - Math.PI / 2) / (2 * Math.PI), uR = uL + 0.5;
  const leg = (u) => [
    (loopCR(GAIT.walk.hip, u) * walkK * aw + loopCR(GAIT.run.hip, u) * runK * ar) * R_,
    (loopCR(GAIT.walk.knee, u) * walkK * Math.min(1, aw * 1.1) + loopCR(GAIT.run.knee, u) * runK) * R_,
  ];
  const [hL, kL] = leg(uL), [hR, kR] = leg(uR);
  // pelvis: twists with the forward leg, drops on the swing side, bobs twice a stride
  const c2 = Math.cos(2 * Math.PI * uL), s2 = Math.sin(2 * Math.PI * uL);
  const yaw = c2 * (0.09 * walkK + 0.07 * runK) * Math.min(1, aw);
  const roll = s2 * (0.05 * walkK + 0.035 * runK);
  const bob = -(0.5 + 0.5 * Math.cos(4 * Math.PI * uL)) * 0.028 * walkK * aw - (0.5 + 0.5 * Math.cos(4 * Math.PI * (uL - 0.12))) * 0.06 * runK;
  // idle: slow weight shift between the feet, breathing, a relaxed stance
  const idle = 1 - move, ws = Math.sin(t * 0.55 + seed * 1.7) * 0.6 + Math.sin(t * 0.23 + seed) * 0.4;
  const breath = Math.sin(t * 1.55 + seed * 2.3);
  const iroll = ws * 0.045 * idle;
  set(P, 'hips', 0, yaw, roll + iroll);
  const lean = 0.03 + 0.06 * walkK + 0.2 * runK + 0.1 * spk;
  set(P, 'spine', lean + Math.cos(4 * Math.PI * uL) * 0.015 * move + breath * 0.008 * idle, -yaw * 0.6, -(roll + iroll) * 0.6);
  set(P, 'chest', breath * 0.022 * idle + 0.02 * runK, -yaw * 0.9, -(roll + iroll) * 0.35);
  // the head keeps the eyes level and forward; when idle it looks about a little
  const look = idle * (Math.sin(t * 0.31 + seed * 3.1) * 0.22 + Math.sin(t * 0.83 + seed) * 0.06);
  set(P, 'head', -lean * 0.55 + breath * 0.01 * idle + Math.sin(t * 0.41 + seed) * 0.03 * idle, yaw * 0.5 + look, (roll + iroll) * 0.4);
  // legs (thigh flexion is negative x here, knee flexion positive)
  const sk = idle * 0.07;
  // feet land close to the line the body travels on (step width ~0.13 x leg length; nearly on one line when running), so the
  // thighs angle in from the hip joints instead of hanging straight down at hip width
  const addL = 0.015 * idle - (0.052 * walkK + 0.075 * runK);
  set(P, 'lTh', -hL - sk * (1 - ws) * 0.5, 0, addL - roll - iroll); set(P, 'rTh', -hR - sk * (1 + ws) * 0.5, 0, -addL - roll - iroll);
  set(P, 'lSh', kL + sk * (1 - ws), 0, 0); set(P, 'rSh', kR + sk * (1 + ws), 0, 0);
  // arms swing against the legs, a beat late; elbows bend as an arm comes forward, and stay bent when running
  // arms hang and swing like loose pendulums driven by the trunk: a little behind the legs' rhythm, swinging a touch further back
  // than forward, the hand drifting in towards the body on the forward swing; the elbow, and then the wrist, trail the shoulder
  const lag = 0.07, armA = (0.27 * walkK * Math.min(1.25, aw) + 0.5 * runK * ar);
  const arm = (u, side) => {
    const ph = 2 * Math.PI * (u - 0.5 - lag), sw = Math.cos(ph), fwd = Math.max(0, sw), back = Math.max(0, -sw);
    const late = Math.cos(ph - 0.45), lfwd = Math.max(0, late), vel = -Math.sin(ph - 0.7);
    const sh = -sw * armA - (0.06 * walkK + 0.1 * runK) + 0.03 * idle + breath * 0.01 * idle;
    const ab = 0.07 + 0.05 * runK - fwd * (0.07 * walkK + 0.16 * runK) + back * 0.025 * walkK + breath * 0.008 * idle;
    const tw = -(fwd * (0.1 * walkK + 0.25 * runK) + 0.05 * move);
    const elb = 0.16 * idle + walkK * (0.24 + lfwd * 0.42 * Math.min(1.2, aw)) + runK * (1.3 + lfwd * 0.32 - Math.max(0, -late) * 0.25);
    set(P, side + 'UA', sh, side === 'l' ? tw : -tw, side === 'l' ? ab : -ab);
    set(P, side + 'FA', -elb, 0, 0);
    set(P, side + 'Hand', 0.12 * idle + move * (0.12 + vel * (0.07 * walkK + 0.1 * runK)), 0, (side === 'l' ? -1 : 1) * 0.08 * move);
    return fwd;
  };
  const fwdL = arm(uL, 'l'), fwdR = arm(uR, 'r');
  P[HY] = bob - 0.012 * idle * Math.abs(ws) - 0.02 * runK;
  P[HZ] = 0.04 * runK;
  // holding a weapon or guarding while still: a ready stance, knees soft, lead foot forward
  // (it fades with a crouch or a jump instead of switching off while either lingers, so the legs never snap into it)
  const rw = idle * (1 - clamp(o.crouch || 0, 0, 1)) * (1 - clamp(o.air || 0, 0, 1));
  if ((o.armed || o.block) && rw > 0.001) {
    const k0 = [P[IX.lTh], P[IX.lSh], P[IX.rTh], P[IX.rSh]];
    P[HY] = lerp(P[HY], -0.045, rw); legIK(P, 'l', 0.15, undefined, undefined, undefined, o.leg); legIK(P, 'r', -0.12, undefined, undefined, undefined, o.leg);
    P[IX.lTh] = lerp(k0[0], P[IX.lTh], rw); P[IX.lSh] = lerp(k0[1], P[IX.lSh], rw); P[IX.rTh] = lerp(k0[2], P[IX.rTh], rw); P[IX.rSh] = lerp(k0[3], P[IX.rSh], rw);
  }
  // values the overrides below were written against
  const s = Math.sin(p), c = Math.cos(p), run = clamp(sp, 0, 1.6), A = lerp(0.42, 0.75, clamp(sp - 0.5, 0, 1)) * clamp(sp * 2, 0, 1), aa = A * (0.8 + 0.5 * spk);
  // a weapon in the right hand (not a bow, which the left carries): low and still at the side when standing or walking, the blade
  // forward and down; raised at a run, elbow bent and the blade upright, leant out from the shoulder, so it neither bobs nor meets the legs.
  // A long one-hander (spear, pitchfork) slants up and forward instead. The weapon arm keeps only a little of the swing.
  if (o.armed && o.carry !== 'bow') {
    const C = o.carry === 'long' ? CARRY.long : CARRY.one, k = runK;
    for (const b of ['rUA', 'rFA', 'rHand']) { const i = IX[b]; for (let c = 0; c < 3; c++) P[i + c] = lerp(C.idle.v[i + c], C.run.v[i + c], k); }
    P[IX.rUA] += -s * aa * (0.14 - 0.08 * runK) - 0.04 * walkK; P[IX.rFA] -= Math.max(0, -s) * aa * 0.12 * walkK;
    P[IX.rUA] += breath * 0.01 * idle;
  }
  // a shield rides the left forearm in front of the hip, its swing damped; a torch is held up and a little forward, clear of the face
  if (o.shield) { set(P, 'lUA', -0.16 + s * aa * 0.14 - 0.08 * runK, 0, 0.16); set(P, 'lFA', -1.12 - 0.15 * runK, 0.3, 0); set(P, 'lHand', 0.05, 0, 0); }
  if (o.torch) { set(P, 'lUA', -0.5 + s * aa * 0.1, 0, 0.3); set(P, 'lFA', -1.05 - 0.1 * runK, 0, 0); set(P, 'lHand', 0.1, 0, 0); }
  if (o.block) { set(P, 'lUA', -1.15, 0, -0.25); set(P, 'lFA', -0.95, 0.55, 0); set(P, 'lHand', 0, 0, 0); P[IX.chest + 1] += 0.15; if (!o.shield) { set(P, 'rUA', -1.0, 0.3, -0.15); set(P, 'rFA', -1.2, 0, 0); set(P, 'rHand', 0.6, 0.9, 0); } }
  if (o.crouch > 0) {
    // a sneak: hips down and back, the trunk leant out over the feet, knees forward, each leg solved so its foot sets down flat on
    // the ground (heel up only where the ankle can bend no further). The walk's own ankle blends into the crouch's by o.crouch, so a
    // part crouch (goblins, imps) keeps its feet on the ground too.
    const k = o.crouch, Lg = o.leg || LEG0, q = (Lg.th + Lg.sh) / (THIGH + SHIN), mv = clamp(sp * 4, 0, 1), cw = o.crouchW ?? 1;
    const hy0 = P[HY], hz0 = P[HZ];
    P[HY] = lerp(hy0, -0.28 * q, k); P[HZ] = lerp(hz0, -0.1 * q, k); P[IX.spine] += 0.42 * k;
    const hip = Lg.hh + P[HY] + Lg.hj;
    for (const [side, sg] of LEGS) {
      const iT = IX[side + 'Th'], iF = IX[side + 'Foot'], [wz, wy] = ankleOf(P, side, Lg, hy0, hz0);
      // a short stagger when still, short steps when moving; a foot coming forward is lifted clear
      const cz = (0.08 + sg * 0.04 * (1 - mv) + sg * s * A * 0.4) * q, lift = Math.max(0, sg * c) * 0.07 * q * mv;
      const iS = IX[side + 'Sh'], z = lerp(wz, cz, k) - P[HZ], f0 = P[iF], t0 = P[iT], k0 = P[iS];
      flatLeg(P, side, z, hip, lerp(wy - Lg.an, lift, k), Lg);
      // o.crouchW (0..1, default 1): how far the solved legs replace the walk's; flatLeg re-bends a leg whose foot cannot lie flat
      // even at a sliver of crouch, so a body easing in and out of one fades the solved legs in with it instead of jumping to them
      if (cw < 1) { P[iT] = lerp(t0, P[iT], cw); P[iS] = lerp(k0, P[iS], cw); }
      P[iF] = lerp(f0, P[iF], k); P[iT + 2] = lerp(P[iT + 2], sg * 0.05, k);
    }
  }
  if (o.air > 0) { // airborne: the lead knee drawn up on the way up, both legs letting down to meet the ground on the way down, arms out
    // up runs smoothly from 1 (rising) to 0 (falling fast), so the legs move through the top of the jump instead of snapping there
    // (every channel eased by k, so nothing is left to snap back when k reaches 0 after landing)
    const k = o.air, up = smooth(-4, 2.5, o.vy ?? 0), ease = (b, x, y, z) => { const i = IX[b]; set(P, b, lerp(P[i], x, k), lerp(P[i + 1], y, k), lerp(P[i + 2], z, k)); };
    ease('lTh', lerp(-0.5, -0.9, up), 0, 0.06); ease('rTh', lerp(-0.32, -0.25, up), 0, -0.06);
    ease('lSh', lerp(0.95, 1.3, up), 0, 0); ease('rSh', lerp(0.55, 0.7, up), 0, 0);
    if (!o.armed) ease('rUA', -0.5, 0, -0.6);
    if (!o.shield && !o.torch) ease('lUA', -0.5, 0, 0.6);
    // coming down, the feet level out to meet the ground flat (instead of being slapped flat on it in a frame)
    for (const sd of ['l', 'r']) { const i = IX[sd + 'Foot']; P[i] = lerp(P[i], clamp(-(P[IX[sd + 'Th']] + P[IX[sd + 'Sh']]), -DORSI, PLANTAR) * (1 - up), k); }
    P[IX.spine] = lerp(P[IX.spine], 0.15, k); P[HY] = lerp(P[HY], -0.05, k);
  }
  if (o.zombie) {
    const lim = o.limp || 0;
    P[IX.spine] += 0.22; set(P, 'head', 0.25 + Math.sin(t * 0.9 + p) * 0.1, Math.sin(t * 0.7) * 0.2, 0.3 * (o.tilt || 1) + Math.sin(t * 1.3) * 0.1);
    if (run > 1.05) { set(P, 'lUA', -1.35 + s * 0.35, 0, 0.2); set(P, 'rUA', -1.3 - s * 0.35, 0, -0.2); set(P, 'lFA', -0.35, 0, 0); set(P, 'rFA', -0.4, 0, 0); P[IX.spine] += 0.18; }
    else { set(P, 'lUA', -1.15 + Math.sin(t * 1.6) * 0.12, 0, 0.12); set(P, 'rUA', -0.9 + Math.sin(t * 1.4 + 1) * 0.15, 0, -0.18); set(P, 'lFA', -0.2, 0, 0); set(P, 'rFA', -0.35, 0, 0); }
    P[IX.rSh] *= 1 - lim; P[IX.rTh] *= 1 - lim * 0.5;
    set(P, 'lHand', 0.3, 0, 0); set(P, 'rHand', 0.3, 0, 0);
  }
  return P;
}
// strafing while locked on: twist the hips toward travel
export function strafe(P, tw) { P[IX.hips + 1] = tw * 0.7; P[IX.spine + 1] = -tw * 0.5; P[IX.chest + 1] = -tw * 0.2; }

// ---------------- action clips ----------------
// Each clip: dur (seconds at speed 1), keys, active window [a,b], move (root motion meters forward over clip)
// how a weapon is carried in the right hand (locomotion blends idle to run): a sword, axe or mace hangs at the side with the
// blade forward and down; a spear's haft slants up and forward from the fist at its butt
const CARRY = {
  one: { idle: deg({ rUA: [-10, 0, -6], rFA: [-20, 0, 0], rHand: [60, 0, 0] }), run: deg({ rUA: [-5, 0, -18], rFA: [-70, 0, 0], rHand: [-35, -35, 0] }) },
  long: { idle: deg({ rUA: [8, 12, -16], rFA: [-52, 0, 0], rHand: [18, -6, 0] }), run: deg({ rUA: [12, 8, -18], rFA: [-72, 0, 0], rHand: [26, -6, 0] }) },
};
// the one-handed carry at rest (locomotion already gives it; kept for callers that layer it)
const R_READY = CARRY.one.idle;
export const CLIPS = {
  slash1: {
    roll: 8, dur: 0.78, act: [0.38, 0.55], move: 0.55, keys: [
      [0, 'base'],
      [0.3, deg({ chest: [0, -45, 0], spine: [8, -12, 0], rUA: [-60, -20, -80], rFA: [-60, 0, 0], rHand: [10, 0, 0], lUA: [-25, 0, 20], hipY: -0.06 })],
      [0.47, deg({ chest: [5, 38, 0], spine: [14, 12, 0], rUA: [-80, 55, -30], rFA: [-12, 0, 0], rHand: [65, 0, 0], lUA: [10, 0, 25], hipY: -0.1, hipZ: 0.1 })],
      [0.66, deg({ chest: [8, 52, 0], spine: [12, 14, 0], rUA: [-45, 85, 5], rFA: [-22, 0, 0], rHand: [70, 0, 0], hipY: -0.08, hipZ: 0.08 })],
      [1, 'base']],
  },
  slash2: {
    roll: -144, dur: 0.78, act: [0.38, 0.55], move: 0.5, keys: [
      [0, 'base'],
      [0.28, deg({ chest: [0, 50, 0], spine: [8, 12, 0], rUA: [-70, 90, 10], rFA: [-80, 0, 0], rHand: [20, 0, 0], hipY: -0.06 })],
      [0.47, deg({ chest: [5, 0, 0], spine: [12, -6, 0], rUA: [-80, -10, -30], rFA: [-15, 0, 0], rHand: [60, 0, 0], hipY: -0.1, hipZ: 0.1 })],
      [0.66, deg({ chest: [6, -40, 0], spine: [10, -14, 0], rUA: [-50, -30, -70], rFA: [-25, 0, 0], rHand: [65, 0, 0], hipY: -0.08, hipZ: 0.08 })],
      [1, 'base']],
  },
  thrust: {
    roll: -72, dur: 0.72, act: [0.4, 0.56], move: 0.7, keys: [
      [0, 'base'],
      [0.32, deg({ chest: [-4, -30, 0], spine: [0, -10, 0], rUA: [24, 14, -20], rFA: [-88, 0, 0], rHand: [44, -6, 0], lUA: [-36, 0, 16], lFA: [-50, 0, 0], hipY: -0.06 })],
      [0.48, deg({ chest: [10, 20, 0], spine: [16, 8, 0], rUA: [-64, 4, -14], rFA: [-24, 0, 0], rHand: [36, -4, 0], lUA: [12, 0, 20], hipY: -0.14, hipZ: 0.18 })],
      [0.66, deg({ chest: [8, 14, 0], spine: [12, 6, 0], rUA: [-48, 8, -16], rFA: [-38, 0, 0], rHand: [32, -5, 0], hipY: -0.1, hipZ: 0.12 })],
      [1, 'base']],
  },
  heavy: {
    roll: -72, dur: 1.25, act: [0.5, 0.62], move: 0.9, keys: [
      [0, 'base'],
      [0.42, deg({ chest: [-18, -12, 0], spine: [-10, 0, 0], rUA: [-170, 10, -12], rFA: [-70, 0, 0], rHand: [88, 0, 0], lUA: [-60, 0, 25], lFA: [-40, 0, 0], hipY: -0.04 })],
      [0.56, deg({ chest: [28, 6, 0], spine: [18, 0, 0], rUA: [-75, 10, -8], rFA: [-5, 0, 0], rHand: [30, 0, 0], lUA: [-10, 0, 25], hipY: -0.2, hipZ: 0.22 })],
      [0.74, deg({ chest: [30, 6, 0], spine: [20, 0, 0], rUA: [-45, 10, -8], rFA: [-8, 0, 0], rHand: [30, 0, 0], hipY: -0.22, hipZ: 0.2 })],
      [1, 'base']],
  },
  heavyThrust: {
    roll: -74, dur: 1.15, act: [0.5, 0.64], move: 1.6, keys: [
      [0, 'base'],
      [0.42, deg({ chest: [-6, -38, 0], spine: [0, -14, 0], rUA: [30, 16, -22], rFA: [-96, 0, 0], rHand: [48, -6, 0], hipY: -0.18, lTh: [-30, 0, 0], lSh: [40, 0, 0], rTh: [20, 0, 0] })],
      [0.58, deg({ chest: [14, 22, 0], spine: [22, 10, 0], rUA: [-68, 4, -14], rFA: [-20, 0, 0], rHand: [36, -4, 0], hipY: -0.22, hipZ: 0.3, lTh: [-45, 0, 0], lSh: [40, 0, 0], rTh: [30, 0, 0] })],
      [0.78, deg({ chest: [10, 20, 0], spine: [18, 10, 0], rUA: [-78, -15, -6], rFA: [-10, 0, 0], rHand: [70, 0, 0], hipY: -0.15, hipZ: 0.2 })],
      [1, 'base']],
  },
  punchR: {
    dur: 0.55, act: [0.32, 0.48], move: 0.35, keys: [
      [0, 'base'], [0.25, deg({ chest: [0, -30, 0], rUA: [15, 0, -20], rFA: [-120, 0, 0], lUA: [-50, 0, 15], lFA: [-110, 0, 0] })],
      [0.42, deg({ chest: [6, 25, 0], spine: [10, 10, 0], rUA: [-85, 15, -5], rFA: [-8, 0, 0], lUA: [-40, 0, 15], lFA: [-110, 0, 0], hipZ: 0.1 })], [1, 'base']],
  },
  punchL: {
    dur: 0.55, act: [0.32, 0.48], move: 0.35, keys: [
      [0, 'base'], [0.25, deg({ chest: [0, 30, 0], lUA: [15, 0, 20], lFA: [-120, 0, 0], rUA: [-50, 0, -15], rFA: [-110, 0, 0] })],
      [0.42, deg({ chest: [6, -25, 0], spine: [10, -10, 0], lUA: [-85, -15, 5], lFA: [-8, 0, 0], rUA: [-40, 0, -15], rFA: [-110, 0, 0], hipZ: 0.1 })], [1, 'base']],
  },
  use: { dur: 1.6, keys: [[0, 'base'], [0.25, deg({ lUA: [-60, 0, 10], lFA: [-125, -30, 0], head: [10, 0, 0] })], [0.75, deg({ lUA: [-62, 0, 10], lFA: [-130, -30, 0], head: [20, 0, 0] })], [1, 'base']] },
  bandage: { dur: 2.6, keys: [[0, 'base'], [0.2, deg({ spine: [25, 0, 0], head: [30, 0, 0], lUA: [-40, 0, -10], lFA: [-70, 0, 0], rUA: [-50, 0, 10], rFA: [-60, 0, 0] })], [0.5, deg({ spine: [28, 0, 0], head: [30, 0, 0], lUA: [-45, 0, -15], lFA: [-60, 0, 0], rUA: [-40, 0, 20], rFA: [-80, 0, 0] })], [0.8, deg({ spine: [25, 0, 0], head: [30, 0, 0], lUA: [-40, 0, -10], lFA: [-70, 0, 0], rUA: [-50, 0, 10], rFA: [-60, 0, 0] })], [1, 'base']] },
  pickup: { dur: 0.7, keys: [[0, 'base'], [0.45, deg({ spine: [50, 0, 0], chest: [15, 0, 0], hipY: -0.25, lTh: [-60, 0, 0], lSh: [80, 0, 0], rTh: [-30, 0, 0], rSh: [70, 0, 0], rUA: [-55, 0, -5], rFA: [-10, 0, 0] })], [1, 'base']] },
  // zombies
  zSwipe: {
    dur: 1.35, act: [0.5, 0.6], move: 0.8, keys: [
      [0, 'base'],
      [0.42, deg({ chest: [-15, -15, 0], spine: [-6, 0, 0], lUA: [-155, 0, 20], lFA: [-40, 0, 0], rUA: [-150, 0, -25], rFA: [-45, 0, 0], head: [-10, 0, 10] })],
      [0.55, deg({ chest: [30, 18, 0], spine: [22, 0, 0], lUA: [-40, 0, 25], lFA: [-10, 0, 0], rUA: [-35, 0, -25], rFA: [-10, 0, 0], hipZ: 0.25, hipY: -0.12 })],
      [0.75, deg({ chest: [32, 18, 0], spine: [25, 0, 0], lUA: [-20, 0, 25], lFA: [-10, 0, 0], rUA: [-20, 0, -25], rFA: [-10, 0, 0], hipZ: 0.2, hipY: -0.12 })],
      [1, 'base']],
  },
  zLunge: {
    dur: 1.5, act: [0.45, 0.62], move: 2.6, keys: [
      [0, 'base'],
      [0.36, deg({ spine: [35, 0, 0], chest: [10, 0, 0], hipY: -0.3, lTh: [-60, 0, 0], lSh: [90, 0, 0], rTh: [-30, 0, 0], rSh: [80, 0, 0], lUA: [-60, 0, 30], rUA: [-60, 0, -30] })],
      [0.5, deg({ spine: [40, 0, 0], chest: [5, 0, 0], hipY: -0.05, hipZ: 0.3, lTh: [-50, 0, 0], rTh: [30, 0, 0], rSh: [20, 0, 0], lUA: [-95, 0, 12], rUA: [-95, 0, -12], lFA: [-5, 0, 0], rFA: [-5, 0, 0] })],
      [0.75, deg({ spine: [45, 0, 0], hipY: -0.25, lTh: [-40, 0, 0], lSh: [60, 0, 0], rTh: [-20, 0, 0], rSh: [60, 0, 0], lUA: [-80, 0, 12], rUA: [-80, 0, -12] })],
      [1, 'base']],
  },
  // boss
  bSweep: {
    roll: 44, dur: 1.9, act: [0.52, 0.64], move: 1.0, keys: [
      [0, 'base'], [0.44, deg({ chest: [0, -70, 0], spine: [8, -20, 0], rUA: [-40, -40, -80], rFA: [-30, 0, 0], rHand: [60, 0, 0], lUA: [-30, 0, 20], hipY: -0.1 })],
      [0.6, deg({ chest: [5, 60, 0], spine: [12, 20, 0], rUA: [-80, 80, -20], rFA: [-8, 0, 0], rHand: [80, 0, 0], hipY: -0.15, hipZ: 0.1 })],
      [0.78, deg({ chest: [5, 70, 0], spine: [12, 20, 0], rUA: [-60, 95, 0], rFA: [-15, 0, 0], rHand: [80, 0, 0], hipY: -0.12 })], [1, 'base']],
  },
  bSlam: {
    roll: -78, dur: 2.1, act: [0.55, 0.64], move: 0.8, keys: [
      [0, 'base'], [0.46, deg({ chest: [-22, -8, 0], spine: [-12, 0, 0], rUA: [-175, 5, -10], rFA: [-70, 0, 0], rHand: [88, 0, 0], lUA: [-170, 0, 10], lFA: [-60, 0, 0], hipY: -0.02 })],
      [0.58, deg({ chest: [35, 4, 0], spine: [22, 0, 0], rUA: [-70, 5, -8], rFA: [-3, 0, 0], rHand: [26, 0, 0], lUA: [-50, 0, 8], lFA: [-10, 0, 0], hipY: -0.3, hipZ: 0.25 })],
      [0.82, deg({ chest: [38, 4, 0], spine: [24, 0, 0], rUA: [-64, 5, -8], rFA: [-5, 0, 0], rHand: [16, 0, 0], lUA: [-40, 0, 8], hipY: -0.32, hipZ: 0.22 })], [1, 'base']],
  },
  // goblins, skeletons, dwarves, imps, demons, ogres (zombies.js)
  fShoot: {
    dur: 1.5, act: [0.76, 0.8], move: 0, shot: 'arrow', keys: [
      [0, 'base'],
      [0.24, deg({ spine: [0, -12, 0], chest: [0, -22, 0], head: [0, 32, 0], lUA: [-90, 0, 32], lFA: [0, 0, 0], lHand: [0, 0, -8], rUA: [-86, 0, 16], rFA: [-14, 0, 0], rHand: [0, 0, 0] })],
      [0.6, deg({ spine: [0, -12, 0], chest: [0, -22, 0], head: [0, 32, 0], lUA: [-90, 0, 32], lFA: [0, 0, 0], lHand: [0, 0, -8], rUA: [0, 102, 90], rFA: [-140, 0, 0], rHand: [0, 0, 0] })],
      [0.76, deg({ spine: [0, -12, 0], chest: [0, -22, 0], head: [0, 32, 0], lUA: [-90, 0, 32], lFA: [0, 0, 0], lHand: [0, 0, -8], rUA: [0, 106, 92], rFA: [-142, 0, 0], rHand: [0, 0, 0] })],
      [0.84, deg({ spine: [0, -12, 0], chest: [0, -22, 0], head: [0, 32, 0], lUA: [-88, 0, 32], lFA: [0, 0, 0], lHand: [0, 0, -8], rUA: [-20, 80, 70], rFA: [-60, 0, 0], rHand: [0, 0, 0] })],
      [1, 'base']],
  },
  fThrow: {
    dur: 1.0, act: [0.5, 0.54], move: 0.2, shot: 'fire', keys: [
      [0, 'base'],
      [0.4, deg({ chest: [-12, -32, 0], spine: [-6, -10, 0], rUA: [-165, 0, -25], rFA: [-85, 0, 0], rHand: [-30, 0, 0], lUA: [-45, 0, 25], lFA: [-30, 0, 0], hipY: -0.04 })],
      [0.56, deg({ chest: [18, 26, 0], spine: [12, 10, 0], rUA: [-62, 0, -10], rFA: [-8, 0, 0], rHand: [30, 0, 0], lUA: [-10, 0, 25], hipY: -0.1, hipZ: 0.12 })],
      [1, 'base']],
  },
  fBreath: {
    dur: 2.1, act: [0.3, 0.82], move: 0, breath: true, keys: [
      [0, 'base'],
      [0.24, deg({ chest: [-26, 0, 0], spine: [-10, 0, 0], head: [-30, 0, 0], lUA: [-35, 0, 45], rUA: [-35, 0, -45], lFA: [-40, 0, 0], rFA: [-40, 0, 0] })],
      [0.34, deg({ chest: [22, 0, 0], spine: [14, 0, 0], head: [18, 0, 0], lUA: [-20, 0, 40], rUA: [-20, 0, -40], lFA: [-50, 0, 0], rFA: [-50, 0, 0], hipZ: 0.08, hipY: -0.06 })],
      [0.82, deg({ chest: [24, 0, 0], spine: [16, 0, 0], head: [22, 0, 0], lUA: [-20, 0, 40], rUA: [-20, 0, -40], lFA: [-50, 0, 0], rFA: [-50, 0, 0], hipZ: 0.08, hipY: -0.06 })],
      [1, 'base']],
  },
  fRoar: {
    dur: 1.8, act: [2, 2], move: 0, keys: [
      [0, 'base'],
      [0.25, deg({ chest: [-22, 0, 0], spine: [-8, 0, 0], head: [-38, 0, 0], lUA: [-55, 0, 75], rUA: [-55, 0, -75], lFA: [-70, 0, 0], rFA: [-70, 0, 0], hipY: -0.06 })],
      [0.75, deg({ chest: [-24, 0, 0], spine: [-8, 0, 0], head: [-42, 0, 0], lUA: [-60, 0, 80], rUA: [-60, 0, -80], lFA: [-75, 0, 0], rFA: [-75, 0, 0], hipY: -0.08 })],
      [1, 'base']],
  },
  fClaw: {
    dur: 0.72, act: [0.36, 0.5], move: 0.9, keys: [
      [0, 'base'],
      [0.3, deg({ chest: [-12, 0, 0], lUA: [-145, 0, 30], rUA: [-145, 0, -30], lFA: [-60, 0, 0], rFA: [-60, 0, 0], head: [-10, 0, 0], hipY: -0.08 })],
      [0.46, deg({ chest: [26, 0, 0], spine: [16, 0, 0], lUA: [-50, 0, 14], rUA: [-50, 0, -14], lFA: [-10, 0, 0], rFA: [-10, 0, 0], hipZ: 0.25, hipY: -0.14 })],
      [1, 'base']],
  },
};
// Feet stay planted. A key that lowers or pushes the hips without saying what the legs do gets a stance
// solved by two-bone IK (lead foot forward, rear foot back), so attacks sink into the knees, not the ground.
// footZ: the ankle's place forward of the body (rig units); footY: its height (default: the ankle's own, a foot flat on the ground);
// L: the legs (a rig's .leg; default the man's)
export function legIK(P, side, footZ, dropY = P[HY], fwdZ = P[HZ], footY, L = LEG0) {
  solveLeg(P, side, footZ - fwdZ, (footY ?? L.an) - (L.hh + dropY + L.hj), L);
}
const CALM = new Set(['use', 'bandage', 'pickup']);
for (const [name, clip] of Object.entries(CLIPS)) {
  const [lead, rear] = CALM.has(name) ? [0.06, -0.04] : [0.24, -0.2];
  for (const [, key] of clip.keys) {
    if (key === 'base' || !(key.m[HY] || key.m[HZ])) continue;
    if (['lTh', 'rTh', 'lSh', 'rSh'].some((b) => key.m[IX[b]])) continue;
    const tmp = new Float32Array(PL); tmp[HY] = key.m[HY] ? key.v[HY] : 0; tmp[HZ] = key.m[HZ] ? key.v[HZ] : 0;
    legIK(tmp, 'l', lead); legIK(tmp, 'r', rear);
    for (const b of ['lTh', 'rTh', 'lSh', 'rSh']) { const i = IX[b]; key.v[i] = tmp[i]; key.m[i] = 1; }
  }
}
// Blade roll about the grip: weapons rest with the edge (or axe bit) facing forward,
// and the wrist turns during a swing so the edge leads the cut.
export const REST_ROLL = -Math.PI / 2;
export function clipRoll(clip, t) {
  const keys = clip.keys;
  if (clip.roll == null && !keys.some((k) => k[2] != null)) return REST_ROLL;
  const defR = clip.roll != null ? clip.roll * D : REST_ROLL;
  let i = 0; while (i < keys.length - 1 && t > keys[i + 1][0]) i++;
  const A = keys[i], Bk = keys[Math.min(i + 1, keys.length - 1)];
  const u = Bk[0] === A[0] ? 1 : clamp((t - A[0]) / (Bk[0] - A[0]), 0, 1), s = u * u * (3 - 2 * u);
  const ra = A[2] != null ? A[2] * D : A[1] === 'base' ? REST_ROLL : defR;
  const rb = Bk[2] != null ? Bk[2] * D : Bk[1] === 'base' ? REST_ROLL : defR;
  return ra + (rb - ra) * s;
}
// reactions (procedural, allocation-free)
const ROLL_P = deg({ spine: [40, 0, 0], chest: [30, 0, 0], head: [35, 0, 0], lTh: [-100, 0, 0], rTh: [-90, 0, 0], lSh: [130, 0, 0], rSh: [125, 0, 0], lUA: [-60, 0, 20], rUA: [-60, 0, -20], lFA: [-80, 0, 0], rFA: [-80, 0, 0], hipY: -0.42 });
const BSTEP_P = deg({ spine: [-12, 0, 0], chest: [-8, 0, 0], lTh: [20, 0, 0], rTh: [-25, 0, 0], rSh: [20, 0, 0], hipY: -0.1 });
const GB_P = deg({ spine: [-25, 0, 0], chest: [-15, 0, 0], lUA: [-120, 0, 60], rUA: [-110, 0, -60], lFA: [-30, 0, 0], rFA: [-30, 0, 0], head: [-20, 0, 0], hipY: -0.1 });
const DEATH_B = deg({ spine: [10, 0, 0], head: [20, 30, 0], lUA: [-40, 0, 70], rUA: [-60, 0, -60], lFA: [-20, 0, 0], rFA: [-30, 0, 0], lTh: [-20, 0, 8], rTh: [-8, 0, -8], lSh: [25, 0, 0], rSh: [10, 0, 0] });
const DEATH_F = deg({ spine: [10, 0, 0], head: [-20, 30, 0], lUA: [-40, 0, 70], rUA: [-60, 0, -60], lFA: [-20, 0, 0], rFA: [-30, 0, 0], lTh: [-20, 0, 8], rTh: [-8, 0, -8], lSh: [25, 0, 0], rSh: [10, 0, 0] });
const JUMP_P = deg({ spine: [25, 0, 0], chest: [10, 0, 0], lTh: [-50, 0, 0], rTh: [-35, 0, 0], lSh: [80, 0, 0], rSh: [75, 0, 0], lUA: [-30, 0, 30], rUA: [-30, 0, -30], hipY: -0.28 });
const LAND_P = deg({ spine: [30, 0, 0], chest: [8, 0, 0], lTh: [-65, 0, 4], rTh: [-55, 0, -4], lSh: [95, 0, 0], rSh: [90, 0, 0], lUA: [-20, 0, 35], rUA: [-20, 0, -35], hipY: -0.32 });
export const KNEEL = rad({ spine: [0.5, 0, 0], head: [0.6, 0, 0], hipY: -0.45, lTh: [-1.5, 0, 0], lSh: [1.6, 0, 0], rTh: [0.2, 0, 0], rSh: [1.9, 0, 0], rUA: [-0.4, 0, 0], rFA: [-0.6, 0, 0], rHand: [1.2, 0, 0] });
export function rollPose(t, base, out) {
  layer(out, base, ROLL_P, smooth(0, 0.18, t) * (1 - smooth(0.72, 1, t)));
  out[IX.hips] += smooth(0.08, 0.8, t) * Math.PI * 2;
  return out;
}
export function backstepPose(t, base, out) { return layer(out, base, BSTEP_P, Math.sin(Math.PI * clamp(t, 0, 1))); }
export function guardBreakPose(t, base, out) { return layer(out, base, GB_P, Math.sin(Math.PI * clamp(t, 0, 1))); }
// crouch before take-off (t: 0..1 over the wind-up) and the landing dip (t: 0..1)
export function jumpPose(t, base, out) { return layer(out, base, JUMP_P, Math.sin(Math.PI * clamp(t, 0, 1))); }
export function landPose(t, base, out) { return layer(out, base, LAND_P, 1 - smooth(0, 1, t)); }
export function hitPose(t, base, heavy, out) {
  out.set(base);
  const k = Math.sin(Math.PI * clamp(t, 0, 1)) * (heavy ? 1.6 : 1) * D;
  set(out, 'spine', -22 * k, 0, 0); set(out, 'chest', -14 * k, 8 * k, 0); set(out, 'head', -25 * k, 0, 10 * k);
  set(out, 'lUA', -30 * k, 0, 40 * k); set(out, 'rUA', -30 * k, 0, -40 * k); out[HY] = -0.06 * k / D;
  return out;
}
export function deathPose(t, base, fwd, out) {
  const k = smooth(0, 1, t), s = fwd ? 1 : -1;
  layer(out, base, fwd ? DEATH_F : DEATH_B, k);
  set(out, 'hips', s * 88 * D * smooth(0.05, 0.85, t), 0, 0);
  out[HY] = -0.8 * smooth(0.1, 0.9, t); out[HZ] = s * 0.1 * k;
  return out;
}
export const READY = R_READY;
