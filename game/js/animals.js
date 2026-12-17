// Animals: farmyard beasts in their pens; deer, boar, foxes and badgers in the woods; wolves that hunt in packs; and the
// big game: bears in the deep forest, mountain lions that stalk from the heights, and the great elk that guards its meadow.
import { THREE, G, clamp, lerp, smooth, wrapA, dampA, damp, msg, rng, WORLD, fetchBin } from './core.js';
import { Builder, psx, TEX, scene, camera } from './gfx.js';
import { W, groundH, terrainH, moveCircle, rayCast, losClear, sameRealm, forestAt, roadDist, occAt } from './world.js';
import { pushShadow } from './rig.js';
import { sfx } from './audio.js';
import { ITEMS, mkItem, addTo } from './items.js';
import { hurtPlayer, bonuses } from './player.js';

// body: [width, height, length] at height h; leg: [length, thickness]; neck: [length, tilt (rad from vertical), width]; head: [w, h, l]
// variants: weighted coats and builds (col/dark/light/mane/spot colours, mesh, scale, name, meat, antler)
const SPEC = {
  deer: { name: 'Deer', h: 0.98, body: [0.36, 0.44, 1.1], leg: [0.82, 0.07], neck: [0.5, 0.45, 0.15], head: [0.15, 0.17, 0.34], tail: 0.12, col: [0.55, 0.36, 0.22], dark: [0.22, 0.16, 0.11], light: [0.88, 0.8, 0.66], ears: true, antlers: true, rump: true, hp: 38, walk: 1.2, run: 8.6, flee: 22, meat: 3, num: 1.7,
    variants: [{ w: 4, name: 'Stag', antler: true }, { w: 4, mesh: 'deer_doe', scale: 0.9, name: 'Hind' }, { w: 1, mesh: 'deer_doe', scale: 0.62, col: [0.62, 0.43, 0.27], name: 'Fawn', meat: 1 }, { w: 2, antler: true, col: [0.46, 0.38, 0.3], name: 'Stag' }] },
  boar: { name: 'Boar', h: 0.58, body: [0.5, 0.58, 1.05], leg: [0.4, 0.1], neck: [0.2, 1.25, 0.34], head: [0.28, 0.3, 0.5], tail: 0.14, col: [0.27, 0.2, 0.15], dark: [0.12, 0.09, 0.07], light: [0.42, 0.34, 0.26], ears: true, tusks: true, bristle: true, hp: 80, walk: 1.0, run: 7.4, flee: 0, meat: 4, aggro: 9, dmg: 18, charge: true, num: 1.2,
    variants: [{ w: 3 }, { w: 2, col: [0.4, 0.37, 0.33], dark: [0.18, 0.16, 0.14], light: [0.58, 0.55, 0.5] }] },
  wolf: { name: 'Wolf', h: 0.6, body: [0.3, 0.38, 1.0], leg: [0.56, 0.07], neck: [0.3, 0.8, 0.2], head: [0.2, 0.2, 0.36], tail: 0.48, col: [0.5, 0.48, 0.44], dark: [0.24, 0.22, 0.2], light: [0.84, 0.81, 0.76], ears: true, snout: true, jaw: true, ruff: true, saddle: true, paws: true, hp: 48, walk: 1.4, run: 8.2, flee: 0, meat: 1, hunt: 30, dmg: 12, num: 1.2,
    variants: [{ w: 5 }, { w: 2, col: [0.13, 0.12, 0.12], dark: [0.06, 0.06, 0.06], light: [0.32, 0.31, 0.3] }, { w: 1, col: [0.88, 0.87, 0.84], dark: [0.66, 0.64, 0.6], light: [0.95, 0.95, 0.93] }, { w: 2, col: [0.52, 0.42, 0.32], dark: [0.25, 0.2, 0.16], light: [0.82, 0.76, 0.66] }] },
  rabbit: { name: 'Hare', h: 0.22, body: [0.17, 0.2, 0.34], leg: [0.14, 0.05], neck: [0.08, 0.6, 0.1], head: [0.11, 0.12, 0.15], tail: 0.05, col: [0.58, 0.46, 0.32], dark: [0.12, 0.1, 0.08], light: [0.92, 0.9, 0.86], longEars: true, hp: 8, walk: 1.0, run: 7.5, flee: 11, meat: 1, hop: true, num: 0.6,
    variants: [{ w: 3 }, { w: 1, col: [0.5, 0.45, 0.4] }] },
  chicken: { name: 'Hen', h: 0.3, body: [0.22, 0.24, 0.3], leg: [0.22, 0.035], legs2: true, neck: [0.14, 0.2, 0.08], head: [0.08, 0.1, 0.1], tail: 0.08, col: [0.92, 0.9, 0.84], dark: [0.85, 0.6, 0.2], light: [0.8, 0.1, 0.08], comb: true, wings: true, hp: 6, walk: 0.7, run: 4.2, flee: 5, meat: 1, num: 0.7,
    variants: [{ w: 3 }, { w: 3, col: [0.6, 0.36, 0.18] }, { w: 1, col: [0.14, 0.13, 0.15] }, { w: 1, col: [0.7, 0.62, 0.5] }] },
  pig: { name: 'Pig', h: 0.5, body: [0.46, 0.48, 0.92], leg: [0.32, 0.1], neck: [0.16, 1.3, 0.3], head: [0.3, 0.3, 0.3], tail: 0.08, col: [0.88, 0.64, 0.6], dark: [0.7, 0.45, 0.42], light: [0.95, 0.72, 0.68], ears: true, pigSnout: true, spots: true, hp: 40, walk: 0.8, run: 4.6, flee: 6, meat: 3, num: 1.1,
    variants: [{ w: 4, spot: 'col' }, { w: 2, spot: [0.18, 0.15, 0.14] }, { w: 2, scale: 0.55, spot: 'col', name: 'Piglet', meat: 1 }, { w: 1, col: [0.55, 0.36, 0.26], spot: 'col', dark: [0.4, 0.26, 0.2] }] },
  sheep: { name: 'Sheep', h: 0.62, body: [0.5, 0.5, 0.86], leg: [0.42, 0.07], neck: [0.2, 0.9, 0.2], head: [0.16, 0.2, 0.28], tail: 0.08, col: [0.92, 0.9, 0.84], dark: [0.16, 0.14, 0.13], light: [0.95, 0.93, 0.88], ears: true, wool: true, hp: 28, walk: 0.8, run: 5.2, flee: 7, meat: 2, darkHead: true, num: 1.2,
    variants: [{ w: 6 }, { w: 1, col: [0.2, 0.19, 0.18], light: [0.25, 0.24, 0.22] }, { w: 2, col: [0.6, 0.5, 0.38], light: [0.66, 0.56, 0.44] }] },
  cow: { name: 'Cow', h: 1.05, body: [0.6, 0.72, 1.5], leg: [0.72, 0.13], neck: [0.3, 1.0, 0.3], head: [0.3, 0.36, 0.48], tail: 0.6, col: [0.9, 0.88, 0.84], dark: [0.15, 0.13, 0.12], light: [0.85, 0.6, 0.55], ears: true, horns: true, spots: true, udder: true, hp: 85, walk: 0.7, run: 4.4, flee: 5, meat: 5, num: 1.8,
    variants: [{ w: 3, spot: [0.12, 0.11, 0.1] }, { w: 3, col: [0.5, 0.29, 0.17], spot: [0.92, 0.9, 0.86] }, { w: 2, col: [0.72, 0.6, 0.44], spot: 'col' }, { w: 1, col: [0.14, 0.12, 0.11], spot: 'col', dark: [0.08, 0.07, 0.07] }] },
  horse: { name: 'Horse', h: 1.25, body: [0.48, 0.62, 1.45], leg: [1.0, 0.11], neck: [0.75, 0.55, 0.24], head: [0.22, 0.26, 0.58], tail: 0.7, col: [0.45, 0.28, 0.16], dark: [0.12, 0.1, 0.09], light: [0.9, 0.85, 0.78], ears: true, mane: true, hp: 75, walk: 1.1, run: 9, flee: 8, meat: 5, num: 2.2,
    variants: [{ w: 3, name: 'Bay', mane: [0.08, 0.07, 0.06] }, { w: 2, col: [0.55, 0.3, 0.15], mane: [0.42, 0.22, 0.11] }, { w: 1, col: [0.1, 0.09, 0.08], mane: [0.05, 0.05, 0.05] }, { w: 2, col: [0.72, 0.71, 0.68], mane: [0.86, 0.85, 0.82], dark: [0.3, 0.3, 0.3] }, { w: 1, col: [0.82, 0.65, 0.38], mane: [0.95, 0.92, 0.82] }] },
  bear: { name: 'Bear', h: 0.88, body: [0.76, 0.84, 1.7], leg: [0.7, 0.21], neck: [0.36, 1.1, 0.46], head: [0.36, 0.34, 0.44], tail: 0.08, col: [0.36, 0.24, 0.15], dark: [0.16, 0.11, 0.07], light: [0.5, 0.38, 0.26], ears: true, roundEars: true, jaw: true, paws: true, hump: true, hp: 210, walk: 1.2, run: 7.2, flee: 0, meat: 8, aggro: 10, dmg: 34, rear: true, demi: true, num: 2.2,
    variants: [{ w: 3, name: 'Brown Bear' }, { w: 2, col: [0.46, 0.35, 0.24], light: [0.66, 0.56, 0.42], name: 'Grizzly' }, { w: 2, scale: 1.3, col: [0.1, 0.09, 0.08], dark: [0.05, 0.05, 0.05], light: [0.5, 0.42, 0.32], name: 'Black Bear' }] },
  lion: { name: 'Mountain Lion', h: 0.61, body: [0.33, 0.34, 1.06], leg: [0.58, 0.08], neck: [0.19, 1.24, 0.19], head: [0.23, 0.2, 0.25], tail: 0.78, col: [0.72, 0.55, 0.36], dark: [0.22, 0.16, 0.12], light: [0.93, 0.88, 0.8], ears: true, roundEars: true, jaw: true, paws: true, cat: true, hp: 95, walk: 1.2, run: 10.5, flee: 0, meat: 3, stalk: 38, dmg: 24, num: 1.35,
    variants: [{ w: 3 }, { w: 1, col: [0.6, 0.5, 0.4] }] },
  elk: { name: 'Great Elk', h: 1.5, body: [0.62, 0.85, 1.95], leg: [1.24, 0.12], neck: [0.8, 0.6, 0.32], head: [0.24, 0.28, 0.62], tail: 0.12, col: [0.56, 0.42, 0.27], dark: [0.24, 0.16, 0.1], light: [0.86, 0.77, 0.58], ears: true, palmate: true, rump: true, neckDark: true, hp: 180, walk: 1.3, run: 8.5, flee: 0, meat: 9, terr: 15, charge: true, dmg: 30, demi: true, num: 3.2,
    variants: [{ w: 1 }] },
  fox: { name: 'Fox', h: 0.27, body: [0.17, 0.2, 0.56], leg: [0.26, 0.04], neck: [0.15, 0.8, 0.1], head: [0.12, 0.12, 0.2], tail: 0.42, col: [0.78, 0.4, 0.15], dark: [0.1, 0.08, 0.07], light: [0.95, 0.93, 0.9], ears: true, snout: true, jaw: true, paws: true, socks: true, bushy: true, hp: 14, walk: 1.3, run: 9, flee: 15, meat: 1, num: 0.6,
    variants: [{ w: 4 }, { w: 1, col: [0.5, 0.48, 0.45], light: [0.92, 0.9, 0.88] }] },
  goat: { name: 'Goat', h: 0.55, body: [0.3, 0.38, 0.74], leg: [0.44, 0.06], neck: [0.26, 0.55, 0.14], head: [0.14, 0.17, 0.26], tail: 0.1, col: [0.88, 0.86, 0.8], dark: [0.2, 0.17, 0.14], light: [0.94, 0.92, 0.88], ears: true, goatHorns: true, beard: true, hp: 32, walk: 0.9, run: 6.5, flee: 9, meat: 2, num: 1.1,
    variants: [{ w: 3 }, { w: 2, col: [0.48, 0.34, 0.22], light: [0.6, 0.48, 0.36] }, { w: 1, col: [0.16, 0.14, 0.13], light: [0.85, 0.83, 0.78] }] },
  badger: { name: 'Badger', h: 0.2, body: [0.28, 0.24, 0.62], leg: [0.17, 0.07], neck: [0.1, 1.25, 0.18], head: [0.15, 0.14, 0.22], tail: 0.1, col: [0.52, 0.5, 0.47], dark: [0.07, 0.07, 0.07], light: [0.95, 0.95, 0.93], ears: true, roundEars: true, jaw: true, paws: true, stripes: true, hp: 28, walk: 0.8, run: 4.8, flee: 0, meat: 1, aggro: 3.5, dmg: 8, num: 0.6,
    variants: [{ w: 1 }] },
};
// meshes come from chars/animals.bin (sculpted in Blender by assets/animals_build.py): bones, parents and rest positions travel
// with each mesh (quadrupeds have knees, hocks and a jaw); an individual's coat is a colour buffer per variant over shared geometry
// gait timing: when each foot (lf, rf, lb, rb) starts its stance within the stride, the share of the stride on the ground,
// stride frequency as a multiple of sqrt(g / leg length) at a comfortable pace, the longest sweep under the body, and foot lift
const GAITS = {
  walk: { off: [0.25, 0.75, 0, 0.5], duty: 0.66, f: 0.3, reach: 0.62, lift: 0.1 },
  trot: { off: [0, 0.5, 0.5, 0], duty: 0.45, f: 0.42, reach: 0.85, lift: 0.18 },
  gallop: { off: [0.52, 0.62, 0, 0.1], duty: 0.36, f: 0.6, reach: 1.0, lift: 0.28 },
  rotary: { off: [0.58, 0.48, 0, 0.1], duty: 0.34, f: 0.62, reach: 1.05, lift: 0.3 },
};
const OLDB = ['root', 'body', 'neck', 'head', 'tail', 'lf', 'rf', 'lb', 'rb'];
const OLDPAR = { body: 'root', neck: 'body', head: 'neck', tail: 'body', lf: 'body', rf: 'body', lb: 'body', rb: 'body' };
function bonePos(S) {
  const [bw, bh, bl] = S.body, h = S.h, top = h + bh * 0.25, front = bl / 2 - 0.04;
  const [nl, nt] = S.neck, hx = bw / 2 - S.leg[1] / 2 - 0.02;
  const legY = h - bh * 0.3;
  return {
    root: [0, 0, 0], body: [0, h, 0], neck: [0, top, front], head: [0, top + Math.cos(nt) * nl, front + Math.sin(nt) * nl], tail: [0, h + bh * 0.25, -bl / 2],
    lf: [hx, legY, S.legs2 ? 0.02 : bl / 2 - 0.12], rf: [-hx, legY, S.legs2 ? 0.02 : bl / 2 - 0.12], lb: [hx, legY, S.legs2 ? -0.02 : -bl / 2 + 0.12], rb: [-hx, legY, S.legs2 ? -0.02 : -bl / 2 + 0.12],
  };
}
// voices: kinds audio.js may not know yet borrow a neighbour's (the lead can list real ones in sfx.animalKinds)
const SND = { bear: 'boar', lion: 'boar', elk: 'deer', fox: null, goat: 'sheep', badger: 'pig' };
function cry(pos, kind) {
  if ((sfx.animalKinds || []).includes(kind) || !(kind in SND)) sfx.animal(pos, kind);
  else if (SND[kind]) sfx.animal(pos, SND[kind]);
}
// active mostly at night: the chance a daytime spawn is skipped
const NIGHT = { wolf: 0.85, badger: 0.8, fox: 0.5, lion: 0.35 };

let AN = null;
export async function loadAnimals() {
  const [j, bin] = await Promise.all([fetch('chars/animals.json?v=4').then((r) => r.json()), fetchBin('chars/animals.bin?v=4')]);
  const T = { float32: Float32Array, uint8: Uint8Array, uint16: Uint16Array, int16: Int16Array, uint32: Uint32Array, int32: Int32Array, int8: Int8Array };
  AN = { zones: j.zones, m: {} };
  for (const [k, e] of Object.entries(j.meshes)) {
    try {
      const o = { count: e.count };
      for (const f in e) {
        const v = e[f];
        if (Array.isArray(v) && v.length === 3 && typeof v[2] === 'string' && T[v[2]]) o[f] = new T[v[2]](bin, v[0], v[1]);
        else if (f !== 'count') o[f] = v;   // bones, parents and bone positions
      }
      if (o.pos && o.index && o.zone) AN.m[k] = o;
    } catch (err) { console.warn('animals: skipped mesh', k, err); }
  }
  G.animalMeshes = AN;   // birds.js reads its meshes from here too
}

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const DORSAL = new Set(['deer', 'boar', 'wolf', 'rabbit', 'lion', 'elk', 'fox', 'bear', 'goat', 'horse']);
function palette(kind, S, V) {
  const main = V.col || S.col, dark = V.dark || S.dark, light = V.light || S.light;
  const P = { main, dark, light, eye: [0.03, 0.025, 0.02], bone: [0.84, 0.78, 0.68], beak: [0.9, 0.62, 0.15], comb: [0.78, 0.1, 0.08], hoof: [0.13, 0.11, 0.09], nose: [0.07, 0.06, 0.06], pink: [0.86, 0.6, 0.58] };
  P.mane = V.mane || dark; P.spot = V.spot === 'col' ? main : V.spot || dark; P.inner = mix(main, [0.82, 0.62, 0.56], 0.55);
  if (kind === 'chicken') { P.comb = S.light; P.beak = S.dark; P.light = mix(main, [1, 1, 1], 0.25); P.dark = mix(main, [0.1, 0.08, 0.06], 0.5); }
  if (kind === 'pig') { P.nose = P.pink = mix(main, [0.9, 0.55, 0.55], 0.45); P.inner = mix(main, [0.95, 0.6, 0.6], 0.5); P.hoof = [0.3, 0.26, 0.22]; }
  if (kind === 'deer' || kind === 'elk') P.bone = [0.7, 0.62, 0.5];
  if (kind === 'horse') { P.nose = mix(main, [0.08, 0.07, 0.07], 0.7); P.hoof = [0.22, 0.2, 0.17]; P.dark = V.dark || mix(P.mane, main, 0.3); }
  if (kind === 'cow') { P.nose = main[0] > 0.6 ? [0.62, 0.45, 0.42] : [0.12, 0.1, 0.1]; P.pink = [0.88, 0.64, 0.6]; P.bone = [0.86, 0.82, 0.72]; }
  if (kind === 'sheep') { P.hoof = [0.1, 0.09, 0.08]; P.dark = V.col && V.col[0] < 0.3 ? [0.09, 0.08, 0.08] : dark; }
  if (kind === 'goat') { P.dark = mix(main, [0.25, 0.22, 0.2], 0.45); P.bone = [0.45, 0.4, 0.34]; P.inner = mix(main, [0.8, 0.6, 0.55], 0.4); }
  if (kind === 'wolf' || kind === 'fox' || kind === 'lion' || kind === 'badger') P.inner = mix(light, dark, 0.25);
  if (kind === 'bear') { P.bone = [0.3, 0.27, 0.24]; P.nose = [0.05, 0.05, 0.05]; P.light = V.light || mix(main, [0.62, 0.5, 0.38], 0.45); }
  if (kind === 'lion') P.nose = [0.38, 0.21, 0.20];
  if (kind === 'badger') { P.main = mix(main, [0.6, 0.58, 0.55], 0.1); }
  return P;
}
function colours(m, kind, S, P) {
  const n = m.count, col = new Float32Array(n * 4), Z = AN.zones, dors = DORSAL.has(kind), bh = S.body[1], top = S.h + bh * 0.12;
  for (let i = 0; i < n; i++) {
    const z = Z[m.zone[i]]; let c = P[z] || P.main;
    const x = m.pos[i * 3], y = m.pos[i * 3 + 1], w = m.pos[i * 3 + 2];
    if (dors && z === 'main') { const d = sstep(top, top + bh * 0.4, y) * (1 - sstep(0, S.body[0] * 0.45, Math.abs(x))); if (d > 0) c = mix(c, P.dark, d * 0.38); }
    const a = 0.42 + 0.58 * (m.ao[i] / 255);
    const v = 0.92 + 0.06 * Math.sin(x * 41 + y * 37 + w * 29) + 0.05 * Math.sin(x * 97 - w * 83 + y * 61) + (z === 'main' || z === 'mane' ? 0.04 * Math.sin(y * 150 + x * 20) : 0);
    col[i * 4] = c[0] * a * v; col[i * 4 + 1] = c[1] * a * v; col[i * 4 + 2] = c[2] * a * v; col[i * 4 + 3] = 1;
  }
  return col;
}
const BASE = {}, GEO = {};
function baseGeo(name) {
  if (name in BASE) return BASE[name];
  const m = AN?.m[name]; if (!m || !m.bones || !m.bp || !m.parent) return (BASE[name] = null);
  try {
    const n = m.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { let t = 0; for (let k = 0; k < 4; k++) { si[i * 4 + k] = m.si[i * 4 + k]; t += (sw[i * 4 + k] = m.sw[i * 4 + k]); } for (let k = 0; k < 4; k++) sw[i * 4 + k] = t ? sw[i * 4 + k] / t : k === 0 ? 1 : 0; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.pos), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(m.index), 1)); g.computeVertexNormals(); g.computeBoundingSphere();
    return (BASE[name] = { g, m, bones: m.bones, parent: m.parent, bp: m.bp });
  } catch (e) { console.warn('animals: bad mesh', name, e); return (BASE[name] = null); }
}
export function animalGeo(kind, vi = 0) {
  const key = kind + ':' + vi; if (GEO[key]) return GEO[key];
  const S = SPEC[kind], V = S.variants?.[vi] || {}, b = baseGeo(V.mesh || kind) || baseGeo(kind);
  if (!b) return (GEO[key] = boxGeo(kind));
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) g.setAttribute(k, b.g.getAttribute(k));
  g.setIndex(b.g.index); g.boundingSphere = b.g.boundingSphere;
  g.setAttribute('color', new THREE.BufferAttribute(colours(b.m, kind, S, palette(kind, S, V)), 4));
  return (GEO[key] = { geo: g, bones: b.bones, parent: b.parent, bp: b.bp });
}
// the old box beasts, used only if a sculpted mesh is missing
function boxGeo(kind) {
  const S = SPEC[kind], bp = bonePos(S), b = new Builder(1e6); b.at = [0, 0];
  const [bw, bh, bl] = S.body, c = [...S.col, 1], dk = [...S.dark, 1], lt = [...S.light, 1];
  const BI = (n) => OLDB.indexOf(n);
  const box = (bone, x, y, z, sx, sy, sz, col, rx = 0, ry = 0) => {
    b.bone = BI(bone);
    if (!rx) { b.box('white', x, y, z, sx, sy, sz, ry, { col, seg: 9, uvs: 9 }); return; }
    const m = new THREE.Matrix4().makeRotationY(ry).multiply(new THREE.Matrix4().makeRotationX(rx)); m.setPosition(x, y, z);
    b.geo('white', new THREE.BoxGeometry(sx, sy, sz), m, col);
  };
  box('body', 0, S.h, 0, bw, bh, bl, c);
  box('body', 0, S.h - bh * 0.42, 0, bw * 0.8, bh * 0.2, bl * 0.75, [lerp(c[0], lt[0], 0.4), lerp(c[1], lt[1], 0.4), lerp(c[2], lt[2], 0.4), 1]);
  const [nl, nt, nw] = S.neck, nb = bp.neck;
  box('neck', 0, nb[1] + Math.cos(nt) * nl / 2, nb[2] + Math.sin(nt) * nl / 2, nw, nl + nw * 0.6, nw, c, nt);
  const hp = bp.head, [hw, hh, hl] = S.head;
  box('head', 0, hp[1], hp[2] + hl * 0.35, hw, hh, hl, S.darkHead ? dk : c);
  const tp = bp.tail; box('tail', 0, tp[1], tp[2] - S.tail / 2, Math.min(0.1, S.tail), S.tail, Math.min(0.1, S.tail), c);
  for (const n of ['lf', 'rf', 'lb', 'rb']) {
    if (S.legs2 && (n === 'lf' || n === 'rf')) continue;
    const p = bp[n], L = p[1], t = S.leg[1];
    box(n, p[0], L / 2, p[2], t, L, t * 1.1, c); box(n, p[0], 0.04, p[2] + 0.02, t * 1.15, 0.08, t * 1.4, dk);
  }
  return { geo: b.one('white', true), bones: OLDB, parent: OLDPAR, bp };
}
let MAT = null;
class Beast {
  constructor(kind, vi) {
    const { geo, bones: BN, parent, bp } = animalGeo(kind, vi);
    if (!MAT) MAT = psx(TEX.white);
    const mesh = new THREE.SkinnedMesh(geo, MAT);
    const abs = { root: [0, 0, 0], ...bp };
    const bones = BN.map((n) => { const bn = new THREE.Bone(); bn.name = n; return bn; });
    BN.forEach((n, i) => { const pn = parent[n]; const a = abs[n] || [0, 0, 0], pa = pn ? abs[pn] : [0, 0, 0]; bones[i].position.set(a[0] - pa[0], a[1] - pa[1], a[2] - pa[2]); if (pn) bones[BN.indexOf(pn)].add(bones[i]); });
    mesh.add(bones[0]); mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones));
    mesh.frustumCulled = false; mesh.castShadow = true;
    this.mesh = mesh; this.B = {}; bones.forEach((bn) => (this.B[bn.name] = bn)); this.rest = {}; bones.forEach((bn) => (this.rest[bn.name] = bn.position.clone()));
    this.bp = abs; this.root = new THREE.Group(); this.root.add(mesh); scene.add(this.root); this.scale = 1;
  }
  dispose() { scene.remove(this.root); }
}

// ---------------- behaviour ----------------
export class Animal {
  constructor(kind, x, z, spawn, forceVariant) {
    const S = SPEC[kind]; this.kind = kind; this.S = S; this.spawn = spawn;
    const vs = S.variants || [{ w: 1 }]; let r = Math.random() * vs.reduce((t, v) => t + (v.w || 1), 0), vi = 0;
    for (; vi < vs.length - 1; vi++) { r -= vs[vi].w || 1; if (r < 0) break; }
    if (forceVariant != null && vs[forceVariant]) vi = forceVariant;
    const V = (this.V = vs[vi]); this.name = V.name || S.name; this.demi = !!S.demi;
    this.rig = new Beast(kind, vi); const sc = (V.scale || 1) * (S.demi ? 0.95 + Math.random() * 0.12 : 0.9 + Math.random() * 0.2); this.rig.root.scale.setScalar(sc); this.rig.scale = sc;
    this.pos = new THREE.Vector3(x, 0, z); this.y = groundH(x, z); this.yaw = Math.random() * 6.28; this.vel = { x: 0, z: 0 };
    this.hp = this.maxHp = S.hp * sc; this.rad = Math.max(0.2, S.body[0] * 0.6 + S.body[2] * 0.2) * sc;
    this.home = { x, z, r: spawn?.pen || (spawn?.wild ? 26 : 10) };
    this.state = 'idle'; this.stT = 0; this.dur = 1 + Math.random() * 3; this.target = null; this.phase = Math.random() * 6; this.dead = false; this.alert = false;
    this.type = kind; this.numY = S.num * sc; this.lockY = S.h * sc + 0.2; this.cd = 0; this.senseT = Math.random() * 0.3; this.soundT = 4 + Math.random() * 12; this.aggro = false; this.hitT = 0;
    this.poise = 0; this.jump = 0; this.calmT = 0; this.reared = false; this.pose = 0; this.jawO = 0;
  }
  takeHit(dmg, poise, from, o = {}) {
    if (this.dead) return;
    this.hp -= dmg; G.spawnDmg && G.spawnDmg(this, dmg, { crit: o.head || o.back || o.crit, label: o.head ? 'Headshot' : o.back ? 'Sneak' : o.crit ? 'Crit' : '' });
    G.blood && G.blood(this.pos.x, this.y + this.S.h * this.rig.scale, this.pos.z, o.heavy ? 6 : 3);
    sfx.flesh(o.heavy); cry(this.pos, this.kind);
    if (this.hp <= 0) { this.die(from); return; }
    this.alert = true;
    if (this.demi) { this.poise += poise || dmg; if (this.poise > 55 || o.heavy && this.poise > 30) { this.poise = 0; this.hitT = 0.7; if (this.state === 'charge' || this.state === 'attack') { this.state = 'recover'; this.stT = 0; } } }
    else {
      this.hitT = 0.25;
      const dx = this.pos.x - from.x, dz = this.pos.z - from.z, d = Math.hypot(dx, dz) || 1;
      this.vel.x += dx / d * 2; this.vel.z += dz / d * 2;
    }
    if (this.S.dmg) {
      if (this.kind === 'lion' && this.hp < this.maxHp * 0.3) { this.retreat(from); return; }
      const st = this.S.charge && this.kind === 'elk' ? 'threat' : 'chase';
      if (!this.aggro || this.state === 'stalk' || this.state === 'threat' || this.state === 'idle' || this.state === 'graze' || this.state === 'walk') { this.state = st; this.stT = 0.9; }
      this.aggro = true;
      for (const a of G.animals) if (a !== this && a.kind === this.kind && !a.dead && !a.aggro && Math.hypot(a.pos.x - this.pos.x, a.pos.z - this.pos.z) < 25) { a.aggro = true; a.state = 'chase'; a.stT = 0; }
    } else this.flee(from, 6 + Math.random() * 3);
  }
  die(from) {
    this.dead = true; this.state = 'dead'; this.stT = 0; this.vel.x = this.vel.z = 0; this.jump = 0; this.active = false;
    if (G.bossBar === this) G.bossBar = null;
    const cont = { w: 5, h: 4, items: [] };
    let meat = Math.max(1, Math.round((this.V.meat || this.S.meat) * this.rig.scale));
    while (meat > 0) { const q = Math.min(3, meat); addTo(cont, mkItem('rawmeat', { q })); meat -= q; }
    if (this.kind === 'chicken') addTo(cont, mkItem('feather', { q: 4 + Math.floor(Math.random() * 4) }));
    if (this.kind === 'deer' && this.V.antler && Math.random() < 0.85) addTo(cont, mkItem('antler'));
    if (this.kind === 'elk') { addTo(cont, mkItem('antler')); addTo(cont, mkItem('antler')); }
    if (ITEMS.pelt && PELT[this.kind]) addTo(cont, mkItem('pelt', { q: PELT[this.kind] }));
    G.corpses.push({ x: this.pos.x, y: this.y, z: this.pos.z, cont, name: this.name.toLowerCase() + ' carcass', rig: this.rig, t: G.t, an: this });
    const i = G.animals.indexOf(this); if (i >= 0) G.animals.splice(i, 1);
    if (this.spawn) { this.spawn.next = G.t + (this.demi ? 900 : 240); this.spawn.out = Math.max(0, (this.spawn.out || 1) - 1); }
    if (G.player?.lock === this) G.player.lock = null;
  }
  flee(from, t) { if (this.S.dmg) return; const dx = this.pos.x - from.x, dz = this.pos.z - from.z, d = Math.hypot(dx, dz) || 1; this.state = 'flee'; this.stT = 0; this.dur = t; this.fleeDir = { x: dx / d, z: dz / d }; this.alert = true; }
  retreat(from) { const dx = this.pos.x - from.x, dz = this.pos.z - from.z, d = Math.hypot(dx, dz) || 1; this.aggro = false; this.state = 'flee'; this.stT = 0; this.dur = 7; this.fleeDir = { x: dx / d, z: dz / d }; this.calmT = G.t + 40; }
  pick() {
    const a = Math.random() * 6.28, r = Math.random() * this.home.r;
    this.target = { x: this.home.x + Math.cos(a) * r, z: this.home.z + Math.sin(a) * r };
  }
  startCharge() { this.state = 'charge'; this.stT = 0; this.atkHit = false; this.chYaw = this.yaw; cry(this.pos, this.kind); }
  update(dt) {
    const P = G.player, S = this.S, K = this.kind; this.stT += dt; this.cd -= dt; this.hitT -= dt;
    const dxp = P.pos.x - this.pos.x, dzp = P.pos.z - this.pos.z, dp = Math.hypot(dxp, dzp), toP = Math.atan2(dxp, dzp);
    // senses
    const realmOk = sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 9);
    this.senseT -= dt;
    if (this.senseT <= 0 && !P.dead) {
      this.senseT = 0.25;
      const calm = G.t < this.calmT, sm = 1 + bonuses().stealthMul;
      if (S.flee && this.state !== 'flee') {
        const r = S.flee * (P.crouch ? 0.5 : P.sprinting ? 1.4 : 1) * sm;
        if (realmOk && dp < r) this.flee(P.pos, 4 + Math.random() * 3);
        else for (const n of G.noise) if (Math.hypot(n.x - this.pos.x, n.z - this.pos.z) < n.r * 0.8 && sameRealm(this.pos.x, this.y, this.pos.z, n.x, n.y ?? P.y, n.z, 7)) { this.flee(n, 3 + Math.random() * 2); break; }
      }
      if (S.hunt && !this.aggro && realmOk && dp < S.hunt * sm && losClear(this.pos.x, this.y + 0.8, this.pos.z, P.pos.x, P.y + 1.2, P.pos.z)) { this.aggro = true; cry(this.pos, 'wolf'); for (const a of G.animals) if (a.kind === K && Math.hypot(a.pos.x - this.pos.x, a.pos.z - this.pos.z) < 30 && sameRealm(a.pos.x, a.y, a.pos.z, this.pos.x, this.y, this.pos.z, 8)) a.aggro = true; }
      if (S.aggro && !this.aggro && !calm && realmOk && dp < S.aggro * (P.crouch ? 0.6 : 1) * sm && losClear(this.pos.x, this.y + 0.9, this.pos.z, P.pos.x, P.y + 1.2, P.pos.z)) {
        this.aggro = true; cry(this.pos, K);
        if (S.rear && !this.reared) { this.reared = true; this.state = 'rear'; this.stT = 0; }
      }
      if (S.terr && !this.aggro && !calm && realmOk && dp < S.terr * (P.crouch ? 0.6 : 1) * sm && this.state !== 'threat' && this.state !== 'charge' && this.state !== 'recover' && losClear(this.pos.x, this.y + 1.1, this.pos.z, P.pos.x, P.y + 1.2, P.pos.z)) { this.state = 'threat'; this.stT = 0; this.alert = true; cry(this.pos, K); }
      if (S.stalk && !this.aggro && !calm && realmOk && this.state !== 'stalk' && this.state !== 'pounce' && dp < S.stalk * sm && losClear(this.pos.x, this.y + 0.5, this.pos.z, P.pos.x, P.y + 1.2, P.pos.z)) { this.state = 'stalk'; this.stT = 0; }
      if (this.aggro && (dp > (K === 'badger' ? 16 : 45) || !realmOk || P.dead)) { this.aggro = false; this.state = 'idle'; this.stT = 0; this.calmT = G.t + 8; }
    }
    // the big ones get the boss bar while they are fighting you
    if (this.demi) {
      const engaged = !P.dead && realmOk && dp < 40 && (this.aggro || this.state === 'threat' || this.state === 'charge' || this.state === 'rear');
      this.active = engaged;
      if (engaged && (!G.bossBar || G.bossBar === this || G.bossBar.dead || !G.bossBar.active)) G.bossBar = this;
      else if (!engaged && G.bossBar === this) G.bossBar = null;
    }
    let spd = 0, face = null, turn = 0;
    switch (this.state) {
      case 'idle': case 'graze':
        if (this.aggro) { this.state = 'chase'; this.stT = 0; break; }
        if (this.stT > this.dur) { this.state = 'walk'; this.stT = 0; this.pick(); this.dur = 3 + Math.random() * 5; }
        break;
      case 'walk': {
        if (this.aggro) { this.state = 'chase'; this.stT = 0; break; }
        const dx = this.target.x - this.pos.x, dz = this.target.z - this.pos.z, d = Math.hypot(dx, dz);
        if (d < 0.6 || this.stT > this.dur) { this.state = Math.random() < 0.6 ? 'graze' : 'idle'; this.stT = 0; this.dur = 2 + Math.random() * 6; break; }
        face = Math.atan2(dx, dz); spd = S.walk; break;
      }
      case 'flee': {
        if (this.stT > this.dur) { this.state = 'idle'; this.stT = 0; this.dur = 1 + Math.random() * 2; this.alert = false; break; }
        let fx = this.fleeDir.x, fz = this.fleeDir.z;
        if (this.home.r < 12) { const hx = this.home.x - this.pos.x, hz = this.home.z - this.pos.z, hd = Math.hypot(hx, hz); if (hd > this.home.r * 0.8) { fx += hx / hd * 1.5; fz += hz / hd * 1.5; } }
        face = Math.atan2(fx, fz); spd = S.run; break;
      }
      case 'rear':   // the bear stands tall and roars before it comes
        face = toP; if (this.stT > 0.5 && !this.roared) { this.roared = true; cry(this.pos, K); }
        if (this.stT > 1.7) { this.state = 'chase'; this.stT = 0; this.roared = false; }
        break;
      case 'threat': {   // the elk lowers its antlers, stamps and bellows; come closer and it charges
        face = toP;
        if (this.aggro && this.stT > 1.0) { this.startCharge(); break; }
        if (this.stT > 2.0) {
          if (dp < S.terr * 0.85) { this.aggro = true; this.startCharge(); }
          else if (dp > S.terr * 1.5) { this.state = 'idle'; this.stT = 0; this.alert = false; }
          else { this.stT = 1.0; cry(this.pos, K); }
        }
        break;
      }
      case 'stalk': {   // the lion creeps in low, then springs
        face = toP; spd = S.walk * (dp > 15 ? 1.5 : 0.8);
        if (dp < 9 && this.cd <= 0) { this.state = 'pounce'; this.stT = 0; this.atkHit = false; this.chYaw = toP; }
        else if (dp > S.stalk * 1.3) { this.state = 'idle'; this.stT = 0; }
        break;
      }
      case 'pounce': {
        if (this.stT < 0.35) { if (this.stT < 0.14) this.chYaw = toP; face = this.chYaw; turn = 8; this.pounceSpd = null; break; }
        const t = (this.stT - 0.35) / 0.55; if (this.pounceSpd == null) this.pounceSpd = Math.max(S.run * 1.2, Math.min(dp, 12) / 0.55);
        spd = t < 1 ? this.pounceSpd : S.walk; face = this.chYaw; turn = 2;
        this.jump = t < 1 ? Math.sin(t * Math.PI) * 1.1 : 0;
        if (!this.atkHit && t > 0.3 && dp < this.rad + 1.1 && Math.abs(P.y - this.y) < 2) {
          this.atkHit = true; const res = hurtPlayer(S.dmg * 1.3, this.pos, { heavy: true, bleed: 0.6 }); cry(this.pos, K);
          if (res === 'block') { this.vel.x = -Math.sin(this.yaw) * 5; this.vel.z = -Math.cos(this.yaw) * 5; }
        }
        if (t > 1.2) { this.jump = 0; this.aggro = true; this.state = 'chase'; this.stT = 0; this.cd = 0.8; }
        break;
      }
      case 'chase': {
        if (!this.aggro) { this.state = 'idle'; this.stT = 0; break; }
        face = toP; spd = dp > this.rad + 1.6 ? S.run : dp > this.rad + 0.7 ? S.walk : 0;
        if (K === 'badger' && Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z) > 14) { this.aggro = false; this.state = 'walk'; this.stT = 0; this.target = { x: this.home.x, z: this.home.z }; this.calmT = G.t + 10; break; }
        if (S.charge && this.cd <= 0 && dp > 3.5 && dp < (K === 'elk' ? 22 : 14) && Math.random() < dt * 2) { this.startCharge(); break; }
        if (K === 'lion' && dp > 7 && dp < 11 && this.cd <= 0 && Math.random() < dt) { this.state = 'pounce'; this.stT = 0; this.atkHit = false; this.chYaw = toP; break; }
        if (dp < 1.2 + this.rad && this.cd <= 0 && Math.abs(P.y - this.y) < 1.4) { this.state = 'attack'; this.stT = 0; this.atkHit = false; this.heavy = K === 'bear' && Math.random() < 0.35; this.atkYaw = toP; }
        break;
      }
      case 'charge': {   // boar and elk: head down, straight at you, and through
        if (this.stT < 0.4) { if (this.stT < 0.16) this.chYaw = toP; face = this.chYaw; turn = 8; break; }
        this.chYaw = dampA(this.chYaw, toP, 0.15, dt);
        face = this.chYaw; spd = S.run * 1.15; turn = 14;
        const fx = Math.sin(this.chYaw), fz = Math.cos(this.chYaw), ahead = dxp * fx + dzp * fz, side = Math.abs(dxp * fz - dzp * fx);
        if (!this.atkHit && ahead > -0.4 && ahead < this.rad + 1.3 && side < this.rad + 0.8 && Math.abs(P.y - this.y) < 1.8) {
          this.atkHit = true; hurtPlayer(S.dmg * 1.15, this.pos, { heavy: true, bleed: K === 'boar' ? 0.45 : 0.3 }); cry(this.pos, K);
        }
        if (this.stT > 2.6 || ahead < -3 || this.bumped) { this.state = 'recover'; this.stT = 0; this.cd = K === 'elk' ? 2.2 : 1.6; }
        break;
      }
      case 'recover': spd = S.walk * 0.5; if (this.stT > 1.0) { this.state = this.aggro ? (K === 'elk' && dp > 5 ? 'threat' : 'chase') : 'idle'; this.stT = K === 'elk' ? 1.2 : 0; } break;
      case 'attack': {
        const dur = this.heavy ? 1.3 : 0.75, hitAt = this.heavy ? 0.85 : 0.32;
        if (this.stT < hitAt * 0.35) { face = this.atkYaw ?? toP; turn = 8; }
        spd = dp < this.rad + 0.6 ? -S.walk * 0.6 : 0;   // never stand inside the player
        if (!this.atkHit && this.stT > hitAt) {
          this.atkHit = true;
          const ang = Math.abs(wrapA(toP - this.yaw));
          if (dp < 1.6 + this.rad && ang < (this.heavy ? 1.15 : 0.95) && Math.abs(P.y - this.y) < 1.8) { const res = hurtPlayer(S.dmg * (this.heavy ? 1.45 : 1) * (0.9 + Math.random() * 0.2), this.pos, { heavy: this.heavy || K === 'bear', bleed: K === 'wolf' || K === 'lion' ? 0.35 : 0.2 }); if (res === 'block' && (K === 'wolf' || K === 'lion')) { this.vel.x -= Math.sin(this.yaw) * 4; this.vel.z -= Math.cos(this.yaw) * 4; } }
          cry(this.pos, K);
        }
        if (this.stT > dur) { this.state = 'chase'; this.stT = 0; this.cd = K === 'wolf' || K === 'lion' ? 0.9 + Math.random() * 0.8 : K === 'bear' ? 1.0 + Math.random() * 0.6 : 1.6; if ((K === 'wolf' || K === 'lion') && Math.random() < 0.4) { this.state = 'circle'; this.dur = 1 + Math.random(); } }
        break;
      }
      case 'circle': {
        const side = this.rig.scale > 1 ? 1 : -1;
        face = toP + side * 1.3; spd = S.walk * 2.2;
        if (this.stT > this.dur) { this.state = 'chase'; this.stT = 0; }
        break;
      }
      case 'dead': break;
    }
    if (this.hitT > 0) spd *= 0.2;
    if (face !== null) this.yaw = dampA(this.yaw, face, turn || (this.state === 'flee' || this.state === 'chase' || this.state === 'threat' ? 7 : 3.5), dt);
    const tvx = Math.sin(this.yaw) * spd, tvz = Math.cos(this.yaw) * spd;
    const acc = this.state === 'charge' || this.state === 'pounce' ? 10 : 6;
    this.vel.x = damp(this.vel.x, tvx, acc, dt); this.vel.z = damp(this.vel.z, tvz, acc, dt);
    const ox = this.pos.x, oz = this.pos.z;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    this.bumped = moveCircle(this.pos, this.rad, this.y, S.h * this.rig.scale + 0.3);
    if (this.bumped && this.state === 'walk') this.pick();
    if (this.home.r < 12 && this.spawn?.pen) { const hx = this.pos.x - this.home.x, hz = this.pos.z - this.home.z, hd = Math.hypot(hx, hz); if (hd > this.home.r) { this.pos.x = this.home.x + hx / hd * this.home.r; this.pos.z = this.home.z + hz / hd * this.home.r; } }
    const g = groundH(this.pos.x, this.pos.z);
    if (terrainH(this.pos.x, this.pos.z) < -0.4 && g === terrainH(this.pos.x, this.pos.z) || g - this.y > 1.0) { this.pos.x = ox; this.pos.z = oz; this.bumped = true; if (this.state === 'flee') this.fleeDir = { x: -this.fleeDir.z, z: this.fleeDir.x }; else if (this.state === 'walk') this.pick(); }
    if (!P.dead && !this.dead) { const ex = this.pos.x - P.pos.x, ez = this.pos.z - P.pos.z, ed = Math.hypot(ex, ez), m = this.rad + 0.35; if (ed < m && ed > 1e-4 && Math.abs(P.y - this.y) < 1.5) { this.pos.x = P.pos.x + ex / ed * m; this.pos.z = P.pos.z + ez / ed * m; } }   // bodies don't overlap
    this.y = damp(this.y, groundH(this.pos.x, this.pos.z), 12, dt);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    // voice
    this.soundT -= dt; if (this.soundT <= 0) { this.soundT = (S.demi ? 10 : 6) + Math.random() * 16; if (dp < 40) cry(this.pos, K === 'wolf' && !this.aggro && G.light?.night > 0.5 ? 'wolf' : K === 'wolf' ? 'boar' : K); }
  }
  // Four-legged gaits with planted feet. Each foot follows a step cycle in the animal's own frame: on the ground it slides back
  // exactly as fast as the body moves forward (so it stays put on the ground), then lifts and swings forward on an arc. A two-bone
  // solve places each leg's joint: front knees (the carpus) point forward and fold the lower leg back; hind hocks point backward.
  // Gaits by speed: a four-beat walk, a diagonal trot, then a gallop (transverse for hoofed beasts, rotary for dogs and cats).
  stride(dt, v) {
    const r = this.rig, B = r.B, S = this.S, bp = r.bp, L = bp.lf[1], q = v / S.walk;
    const ROTARY = { wolf: 1, fox: 1, lion: 1, bear: 1, deer: 1, badger: 1 };
    const gait = q < 1.3 ? GAITS.walk : q < 1.85 && S.trot !== false ? GAITS.trot : ROTARY[this.kind] ? GAITS.rotary : GAITS.gallop;
    if (!this.legOff) { this.legOff = gait.off.slice(); this.duty = gait.duty; this.cyc = Math.random(); }
    // gait changes ease the feet into the new rhythm rather than snapping
    for (let i = 0; i < 4; i++) { let d = gait.off[i] - this.legOff[i]; d -= Math.round(d); this.legOff[i] += d * Math.min(1, dt * 5); }
    this.duty = damp(this.duty, gait.duty, 5, dt);
    const go = smooth(0.04, 0.35, v), duty = this.duty;
    const sweep = Math.min(v * duty / (gait.f * Math.sqrt(9.8 / L)), gait.reach * L), f = sweep > 1e-3 ? v * duty / sweep : gait.f * Math.sqrt(9.8 / L);
    this.cyc = (this.cyc + f * dt * go) % 1;
    // the body rides lowest while its weight is on the legs, and rocks fore and aft in the gallop
    const c = this.cyc * 2 * Math.PI, gal = gait === GAITS.walk ? 0 : gait === GAITS.trot ? 0.35 : 1;
    const bob = go * (-(0.5 + 0.5 * Math.cos(2 * c)) * 0.012 * L * (1 - gal) - (0.5 + 0.5 * Math.cos(c)) * 0.05 * L * gal);
    const pitch = go * gal * Math.sin(c + 0.6) * (ROTARY[this.kind] ? 0.1 : 0.06) * (gait === GAITS.trot ? 0.3 : 1);
    // legs are nearly straight when standing, so a foot reaching fore or aft only touches down if the body sinks a little
    const reachDrop = go * (L - Math.sqrt(Math.max(0, L * L - 0.25 * sweep * sweep))) * 0.8;
    const crouch = (this.pose || 0) * 0.3 * S.h;
    B.body.position.y = r.rest.body.y + bob - crouch - reachDrop; B.body.rotation.x = pitch;
    const by = B.body.position.y, cp = Math.cos(pitch), spn = Math.sin(pitch);
    ['lf', 'rf', 'lb', 'rb'].forEach((n, i) => {
      const up = B[n], lo = B[n + '2']; if (!up || !lo) return;
      const front = n[1] === 'f', hip = bp[n], jt = bp[n + '2'], ft = [jt[0], 0, jt[2] + (front ? 0.01 : 0.03) * L];
      const u = ((this.cyc + this.legOff[i]) % 1 + 1) % 1;
      let fz, fy;
      if (u < duty) { fz = sweep * (0.5 - u / duty); fy = 0; }
      else { const s = (u - duty) / (1 - duty), e = s * s * (3 - 2 * s); fz = sweep * (e - 0.5); fy = gait.lift * L * go * Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.15)), 0.8) * (front ? 1 : 0.85); }
      // foot target in the body's frame (the body has moved and pitched; the feet stay on the ground)
      const wy = ft[1] + fy - by, wz = ft[2] + fz - bp.body[2];
      const ty = wy * cp + wz * spn, tz = -wy * spn + wz * cp;
      const hy = hip[1] - bp.body[1], hz = hip[2] - bp.body[2];
      const L1 = Math.hypot(jt[1] - hip[1], jt[2] - hip[2]), L2 = jt[1];
      let dy = ty - hy, dz = tz - hz, d = Math.hypot(dy, dz);
      const dc = clamp(d, Math.abs(L1 - L2) + 1e-3, (L1 + L2) * 0.995);
      const ang = (y, z) => Math.atan2(-z, -y), td = ang(dy, dz);
      const a1 = Math.acos(clamp((L1 * L1 + dc * dc - L2 * L2) / (2 * L1 * dc), -1, 1));
      const t1 = front ? td - a1 : td + a1;
      const jy = hy - Math.cos(t1) * L1, jz = hz - Math.sin(t1) * L1;
      const t2 = ang(ty - jy, tz - jz), r1 = ang(jt[1] - hip[1], jt[2] - hip[2]), r2 = ang(ft[1] - jt[1], ft[2] - jt[2]);
      up.rotation.x = t1 - r1; lo.rotation.x = (t2 - t1) - (r2 - r1);
    });
    this.ikLegs = true;
  }
  animate(dt, vis) {
    const r = this.rig, S = this.S, B = r.B, K = this.kind, st = this.state;
    r.root.visible = vis; if (!vis) return;
    const sp = this.speed || 0, run = sp > S.walk * 1.6;
    this.phase += dt * (run ? 9 + sp * 0.6 : 2.2 + sp * 4.5) / Math.max(0.5, S.leg[0] * 1.4) / Math.max(0.8, r.scale);
    const ph = this.phase, A = clamp(sp / S.walk, 0, 1) * (run ? 0.75 : 0.45);
    // legs: an upper swing and a knee/hock that folds while the foot travels forward
    const leg = (n, p, k) => { const b = B[n]; if (!b) return; b.rotation.x = Math.sin(p) * A; const lo = B[n + '2']; if (lo) lo.rotation.x = Math.max(0, -Math.cos(p)) * A * k; };
    const crouch = st === 'stalk' || st === 'pounce' && this.stT < 0.35 ? 1 : 0;
    this.pose = damp(this.pose, crouch, 6, dt);
    B.root.rotation.x = 0; B.root.position.set(0, this.jump || 0, 0); B.body.rotation.x = 0; B.body.position.y = r.rest.body.y;
    if (S.hop) {
      const hop = run || sp > 0.3 ? Math.abs(Math.sin(ph)) : 0;
      B.lf.rotation.x = B.rf.rotation.x = -hop * 0.8; B.lb.rotation.x = B.rb.rotation.x = hop * 0.9;
      if (B.lb2) B.lb2.rotation.x = B.rb2.rotation.x = -hop * 0.5;
      B.body.position.y = r.rest.body.y + hop * (run ? 0.18 : 0.06);
    } else if (!S.legs2 && B.lf2 && B.lb2) {
      this.stride(dt, sp / Math.max(0.3, r.scale));
    } else {   // walk
      leg('lf', ph, 1.3); leg('rb', ph, 1.0); leg('rf', ph + Math.PI, 1.3); leg('lb', ph + Math.PI, 1.0);
      B.body.position.y = r.rest.body.y + Math.abs(Math.sin(ph)) * 0.02 * A;
    }
    if (this.pose > 0.01 && !this.ikLegs) {   // crouched low, belly to the grass
      const c = this.pose * 0.75;
      for (const n of ['lf', 'rf', 'lb', 'rb']) { if (!B[n]) continue; B[n].rotation.x += n[1] === 'f' ? -c : c * 0.8; if (B[n + '2']) B[n + '2'].rotation.x += n[1] === 'f' ? c * 1.9 : -c * 1.6; }
      B.body.position.y -= S.h * 0.3 * this.pose;
    }
    // the bear rears up on its hind legs to roar, and to bring its weight down in a maul
    let rear = 0;
    if (st === 'rear') rear = Math.sin(clamp(this.stT / 1.7, 0, 1) * Math.PI);
    else if (st === 'attack' && this.heavy) rear = this.stT < 0.75 ? Math.sin(clamp(this.stT / 0.75, 0, 1) * Math.PI / 2) : Math.max(0, 1 - (this.stT - 0.75) / 0.2);
    this.rearA = damp(this.rearA || 0, rear, 10, dt);
    if (this.rearA > 0.01) {
      const th = -this.rearA * 1.05, zb = (r.bp.lb || [0, 0, -0.5])[2];
      B.root.rotation.x = th; B.root.position.set(0, zb * Math.sin(th) + (this.jump || 0), zb - zb * Math.cos(th));   // hind feet stay planted
      if (B.lb) { B.lb.rotation.x = -th; B.rb.rotation.x = -th; }
      if (B.lf) { B.lf.rotation.x = -0.6 * this.rearA + Math.sin(G.t * 7) * 0.25 * this.rearA; B.rf.rotation.x = -0.6 * this.rearA - Math.sin(G.t * 7) * 0.25 * this.rearA; if (B.lf2) { B.lf2.rotation.x = 0.8 * this.rearA; B.rf2.rotation.x = 0.8 * this.rearA; } }
    }
    // head: grazing, alert, threatening, biting
    let nx = 0, hx = 0;
    if (st === 'graze') { nx = S.legs2 ? 0.9 * (Math.sin(G.t * 6 + this.phase) > 0.3 ? 1 : 0.2) : 1.05 - 0.15 * Math.sin(G.t * 0.8 + ph); hx = 0.3; }
    else if (st === 'attack') nx = this.stT < 0.3 ? -0.3 : 0.5;
    else if (st === 'threat') { nx = 0.55 + Math.sin(G.t * 3) * 0.08; hx = 0.35; }
    else if (st === 'charge') { nx = 0.6; hx = 0.4; }
    else if (st === 'stalk' || st === 'pounce') { nx = 0.25; hx = -0.2; }
    else if (st === 'rear') nx = -0.5;
    else if (st === 'chase') nx = 0.35;
    else if (this.alert) nx = -0.25;
    B.neck.rotation.x = damp(B.neck.rotation.x, nx, 6, dt);
    B.head.rotation.x = damp(B.head.rotation.x, hx, 6, dt);
    if (B.jaw) { const open = st === 'rear' && this.stT > 0.4 ? 0.55 : st === 'attack' ? (this.stT < (this.heavy ? 0.85 : 0.32) ? 0.45 : 0.05) : st === 'pounce' ? 0.5 : st === 'threat' && this.stT % 2 < 0.6 ? 0.3 : st === 'chase' && S.dmg ? 0.12 : 0; this.jawO = damp(this.jawO, open, 14, dt); B.jaw.rotation.x = this.jawO; }
    const tailUp = st === 'stalk' ? -0.2 + Math.sin(G.t * 9) * 0.25 : st === 'flee' && (K === 'deer' || K === 'rabbit' || K === 'goat') ? 0.9 : K === 'lion' || K === 'horse' || K === 'cow' ? 0.05 : 0.3;
    B.tail.rotation.x = tailUp + Math.sin(G.t * (K === 'wolf' ? 3 : 5) + ph) * 0.2; B.tail.rotation.y = Math.sin(G.t * 2.3 + ph) * 0.3;
    if (this.dead) {
      const k = clamp(this.stT / 0.6, 0, 1);
      B.root.rotation.set(0, 0, k * Math.PI / 2 * 0.95); B.root.position.set(0, k * S.body[0] * 0.15, 0); B.body.position.y = r.rest.body.y; B.body.rotation.x = 0;
      for (const n of ['lf', 'lb']) if (B[n]) B[n].rotation.x = 0.2; for (const n of ['rf', 'rb']) if (B[n]) B[n].rotation.x = -0.15;
      for (const n of ['lf2', 'rf2', 'lb2', 'rb2']) if (B[n]) B[n].rotation.x = 0.3;
      B.neck.rotation.x = 0.4; if (B.jaw) B.jaw.rotation.x = 0.2;
    }
    r.root.position.set(this.pos.x, this.y, this.pos.z); r.root.rotation.y = this.yaw;
    if (!this.dead) pushShadow(this.pos.x, this.y + 0.03, this.pos.z, Math.max(S.body[0], S.body[2] * 0.6) * 1.6 * r.scale);
  }
}
const PELT = { bear: 2, wolf: 1, lion: 1, fox: 1, elk: 2, deer: 1, goat: 1, badger: 1, boar: 1, sheep: 1, cow: 1 };

// ---------------- population ----------------
G.animals = [];
const MAXA = 30;
let spawnT = 0;
const frustum = new THREE.Frustum(), projM = new THREE.Matrix4(), sph = new THREE.Sphere();
export function updateAnimals(dt) {
  const P = G.player; if (!P) return;
  spawnT -= dt;
  if (spawnT <= 0 && G.mode === 'play') { spawnT = 1.5; populate(false); }
  frustum.setFromProjectionMatrix(projM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (let i = G.animals.length - 1; i >= 0; i--) {
    const a = G.animals[i];
    const d = Math.hypot(a.pos.x - P.pos.x, a.pos.z - P.pos.z);
    if (d > 150 && !a.aggro) { if (G.bossBar === a) G.bossBar = null; a.rig.dispose(); if (a.spawn) a.spawn.next = G.t + 30; a.spawn && (a.spawn.out = Math.max(0, (a.spawn.out || 1) - 1)); G.animals.splice(i, 1); continue; }
    if (d < 120 || a.aggro) a.update(dt);
    const big = Math.max(1, a.S.h * 1.6) * a.rig.scale;
    sph.center.set(a.pos.x, a.y + 0.6 * big, a.pos.z); sph.radius = 1.6 * big;
    a.animate(dt, d < (a.demi ? 140 : 110) && frustum.intersectsSphere(sph));
  }
  // carcasses still lie where they fell
  for (const c of G.corpses) if (c.an) { const a = c.an; a.stT += dt; if (a.stT < 1.2) a.animate(dt, true); }
}
// the bigger and rarer beasts keep to their own country: bears in deep forest, lions and goats on the heights,
// the great elk on meadows at the forest's edge, foxes along the margins, badgers in the woods
function extraSpawns() {
  const L = W.animalSpawns; if (!L || W.streamed || L.some((s) => s.extra)) return;   // a streamed world scatters its beasts per chunk
  try {
    const r = rng(((W.seed || 7) ^ 0xbea575) >>> 0), sites = W.plan?.sites || [], E = WORLD - 50;
    const far = (x, z, m) => !sites.some((s) => Math.hypot(s.x - x, s.z - z) < (s.r || 40) + m);
    const hs = []; for (let i = 0; i < 500; i++) hs.push(terrainH((r() - 0.5) * 2 * E, (r() - 0.5) * 2 * E)); hs.sort((a, b) => a - b);
    const high = hs[Math.floor(hs.length * 0.78)];
    const want = { bear: 7, lion: 6, goat: 6, elk: 5, fox: 9, badger: 7 }, got = [];
    for (let k = 0; k < 9000; k++) {
      const x = (r() - 0.5) * 2 * E, z = (r() - 0.5) * 2 * E, th = terrainH(x, z);
      if (th < 1.2 || occAt(x, z)) continue;
      const f = forestAt(x, z), rd = roadDist(x, z);
      const ok = (kind) => want[kind] > 0 && !got.some((g) => g.kind === kind && Math.hypot(g.x - x, g.z - z) < (kind === 'fox' || kind === 'badger' ? 60 : 110));
      let kind = null;
      if (f > 0.66 && rd > 30 && far(x, z, 60) && ok('bear')) kind = 'bear';
      else if (th > high && rd > 18 && far(x, z, 50) && ok('lion')) kind = 'lion';
      else if (th > high && f < 0.55 && far(x, z, 30) && ok('goat')) kind = 'goat';
      else if (f > 0.47 && f < 0.6 && rd > 25 && far(x, z, 50) && ok('elk')) kind = 'elk';
      else if (f > 0.42 && f < 0.62 && rd > 8 && far(x, z, 20) && ok('fox')) kind = 'fox';
      else if (f > 0.56 && rd > 10 && far(x, z, 25) && ok('badger')) kind = 'badger';
      if (!kind) continue;
      want[kind]--; got.push({ x, z, kind });
      L.push({ x, z, kind, n: kind === 'goat' ? 3 : 1, wild: true, extra: true });
    }
  } catch (e) { console.warn('animals: extra spawns', e); }
}
export function populate(initial) {
  const P = G.player; let alive = G.animals.length;
  extraSpawns();
  if (alive >= MAXA) return;
  const cand = [], night = G.light?.night ?? 0;
  for (const s of W.animalSpawns) {
    if ((s.next || 0) > G.t || (s.out || 0) > 0) continue;
    const d = Math.hypot(s.x - P.pos.x, s.z - P.pos.z);
    if (d < (s.wild ? (initial ? 25 : 55) : initial ? 0 : 32) || d > (SPEC[s.kind]?.demi ? 130 : 115)) continue;
    if (NIGHT[s.kind] && night < 0.4 && Math.random() < NIGHT[s.kind]) { s.next = G.t + 90; continue; }
    if (!SPEC[s.kind]) continue;
    cand.push(s);
  }
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  for (const s of cand) {
    if (alive >= MAXA) break;
    s.next = G.t + 60; s.out = 0;
    const n = Math.min(s.n, MAXA - alive);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.28, r = Math.random() * (s.pen ? s.pen * 0.7 : 6), x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
      if (terrainH(x, z) < 0.3) continue;
      const an = new Animal(s.kind, x, z, s); an.home = { x: s.x, z: s.z, r: s.pen || (s.wild ? (SPEC[s.kind].demi ? 40 : 26) : 9) };
      G.animals.push(an); alive++; s.out = (s.out || 0) + 1;
    }
  }
}
export function clearAnimals() { for (const a of G.animals) { if (G.bossBar === a) G.bossBar = null; a.rig.dispose(); } G.animals.length = 0; for (const s of W.animalSpawns) { s.next = 0; s.out = 0; } }
export { SPEC as ANIMAL_SPEC, Beast };
// something with a weapon hits: zombies, the warden and beasts all take hits the same way
G.targets = () => { const L = G.zombies.concat(G.animals); if (G.boss && G.boss.alive) L.push(G.boss); for (const m of G.mods) if (m.targets) for (const t of m.targets()) L.push(t); return L; };
