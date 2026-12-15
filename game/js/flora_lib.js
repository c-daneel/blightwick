// Shared Style B (Tiered Boughs) + Style D (Painterly Soft-Normal) 3D foliage geometry library for Blightwick.
// Produces pure 3D solid BufferGeometries for MATS.TS (zero flat cutout cards for rebuilt species),
// matching the exact attribute layout: position(f32x3), normal(f32x3), uv(f32x2), color(f32x4), aT(f32x1).
import { THREE, rng, clamp, lerp } from './core.js';
import { ATL } from './gfx.js';

export const TILE = Object.fromEntries(ATL.map((k, i) => [k, i]));
export const tileOf = (k) => (TILE[k] ?? 0);

// Current geometry detail level: 0 = full hero mesh (100% unsimplified), 1 = sculpted 3D mid-LOD & shadow proxy
let FLORA_LOD = 0;
export function setFloraLod(lod) { FLORA_LOD = lod | 0; }
export function getFloraLod() { return FLORA_LOD; }

// ---------------- vector & math helpers ----------------
export const v3 = (x, y, z) => [x, y, z];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const randN = (r) => (r() + r() + r() - 1.5) * 1.15;
export const lerp3 = (a, b, t, dy = 0) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t) + dy, lerp(a[2], b[2], t)];

// ---------------- geometry accumulator ----------------
export class Part {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.t = []; this.i = []; this.nv = 0; }
  vert(p, n, uv, col, tile) {
    const k = this.nv++;
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.u.push(uv[0], uv[1]);
    this.c.push(col[0], col[1], col[2], col[3] ?? 1);
    this.t.push(tile);
    return k;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  toGeometry() {
    if (!this.nv || !this.i.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.u), 2));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.c), 4));
    g.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(this.t), 1));
    g.setIndex(new THREE.BufferAttribute(this.nv > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// ---------------- unit icosphere cache (outward CCW winding) ----------------
const ICO_CACHE = [];
export function icosphere(sub) {
  if (ICO_CACHE[sub]) return ICO_CACHE[sub];
  const t = (1 + Math.sqrt(5)) / 2;
  const V = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map(norm);
  let F = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  for (let s = 0; s < sub; s++) {
    const cache = new Map(), F2 = [];
    const mid = (a, b) => {
      const k = a < b ? a * 65536 + b : b * 65536 + a;
      let m = cache.get(k);
      if (m === undefined) { m = V.length; V.push(norm(add(V[a], V[b]))); cache.set(k, m); }
      return m;
    };
    for (const [a, b, c] of F) {
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      F2.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    F = F2;
  }
  return (ICO_CACHE[sub] = { V, F });
}

// Low-poly 8-tri octahedron for crisp 3D berries, blossoms, apples & buds
const OCT_V = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const OCT_F = [[2, 4, 0], [2, 0, 5], [2, 5, 1], [2, 1, 4], [3, 0, 4], [3, 5, 0], [3, 1, 5], [3, 4, 1]];

export function addOcta(part, center, rx, ry, rz, tile, col) {
  if (FLORA_LOD > 0) return;
  const tl = tileOf(tile), base = part.nv;
  for (const v of OCT_V) part.vert([center[0] + v[0] * rx, center[1] + v[1] * ry, center[2] + v[2] * rz], v, [0.5, 0.5], col, tl);
  for (const [a, b, c] of OCT_F) part.tri(base + a, base + b, base + c);
}

// Tilted 3D bud / heather flower-spike / berry / blossom pip with smooth shared vertices (6v / 8t)
export function addGem(part, center, rx, ry, rz, tile, col, yaw = 0, tilt = 0) {
  if (FLORA_LOD > 0) return;
  const tl = tileOf(tile);
  const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
  const rot = (x, y, z) => {
    // tilt around X, then rotate around Y
    const y1 = y * ct - z * st, z1 = y * st + z * ct;
    return [x * cy + z1 * sy, y1, -x * sy + z1 * cy];
  };
  const base = part.nv;
  for (const [vx, vy, vz] of OCT_V) {
    const o = rot(vx * rx, vy * ry, vz * rz);
    const n = norm(rot(vx, vy, vz));
    part.vert([center[0] + o[0], center[1] + o[1], center[2] + o[2]], n, [0.5, 0.5], col, tl);
  }
  for (const [a, b, c] of OCT_F) part.tri(base + a, base + b, base + c);
}

// Sculpted 3D bracket / shelf mushroom protruding horizontally from damp fallen logs
export function addShelfMushroom(part, center, angle, rx, ry, rz, topCol, botCol) {
  if (FLORA_LOD > 0) return;
  const tl = tileOf('white');
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const toW = (lx, ly, lz) => [center[0] + lx * ca - lz * sa, center[1] + ly, center[2] + lx * sa + lz * ca];
  const segs = 5;
  // Semi-circular ruffled fan shelf jutting along local +X
  const topCtr = toW(rx * 0.25, ry * 0.85, 0);
  const botCtr = toW(rx * 0.22, -ry * 0.65, 0);
  const rim = [];
  for (let s = 0; s <= segs; s++) {
    const th = lerp(-Math.PI * 0.52, Math.PI * 0.52, s / segs);
    const ruffle = 1 + 0.14 * Math.sin(s * 2.4);
    const lx = Math.cos(th) * rx * ruffle;
    const lz = Math.sin(th) * rz * ruffle;
    const ly = 0.08 * ry * Math.cos(s * 2.1);
    rim.push(toW(lx, ly, lz));
  }
  const backPt = toW(-rx * 0.22, 0, 0);
  // Shared-vertex top dome & pale underside gills (14v / 14t instead of 54v / 18t)
  const topN = [0, 1, 0], botN = [0, -1, 0];
  const tCtrI = part.vert(topCtr, topN, [0.5, 0.5], topCol, tl);
  const tBackI = part.vert(backPt, topN, [0.5, 0.5], topCol, tl);
  const tRim = rim.map((p) => part.vert(p, norm([p[0] - topCtr[0], ry * 2.2, p[2] - topCtr[2]]), [0.5, 0.5], topCol, tl));
  for (let s = 0; s < segs; s++) part.tri(tCtrI, tRim[s + 1], tRim[s]);
  part.tri(tCtrI, tRim[0], tBackI);
  part.tri(tCtrI, tBackI, tRim[segs]);

  const bCtrI = part.vert(botCtr, botN, [0.5, 0.5], botCol, tl);
  const bBackI = part.vert(backPt, botN, [0.5, 0.5], botCol, tl);
  const bRim = rim.map((p) => part.vert(p, norm([p[0] - botCtr[0], -ry * 2.2, p[2] - botCtr[2]]), [0.5, 0.5], botCol, tl));
  for (let s = 0; s < segs; s++) part.tri(bCtrI, bRim[s], bRim[s + 1]);
  part.tri(bCtrI, bBackI, bRim[0]);
  part.tri(bCtrI, bRim[segs], bBackI);
}

// ---------------- organic wood tube (trunks, limbs, roots, stems, logs) ----------------
export function addTube(part, pts, radii, segs, tile, colFn, uvScale = 1.2, capTop = true, capBot = false, fluteFn = null) {
  if (FLORA_LOD > 0) {
    segs = radii[0] > 0.24 ? Math.min(segs, 4) : 3;
    if (pts.length > 3) {
      const maxMid = radii[0] > 0.24 ? 2 : 1;
      const keep = [0];
      for (let m = 1; m <= maxMid; m++) {
        const idx = Math.round((m / (maxMid + 1)) * (pts.length - 1));
        if (idx > keep[keep.length - 1] && idx < pts.length - 1) keep.push(idx);
      }
      keep.push(pts.length - 1);
      pts = keep.map((idx) => pts[idx]);
      radii = keep.map((idx) => radii[idx]);
    }
    if (radii[radii.length - 1] < 0.08) capTop = false;
  } else {
    segs = Math.min(segs, 6);
    if (pts.length > 9) {
      const keep = [0];
      const maxMid = 7;
      for (let m = 1; m <= maxMid; m++) {
        const idx = Math.round((m / (maxMid + 1)) * (pts.length - 1));
        if (idx > keep[keep.length - 1] && idx < pts.length - 1) keep.push(idx);
      }
      keep.push(pts.length - 1);
      pts = keep.map((idx) => pts[idx]);
      radii = keep.map((idx) => radii[idx]);
    }
    if (radii[radii.length - 1] < 0.045) capTop = false;
  }
  const nRings = pts.length;
  if (nRings < 2) return;
  const tl = tileOf(tile);
  const tangents = [], Us = [], Vs = [], arcLen = [0];
  for (let i = 0; i < nRings; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(nRings - 1, i + 1)];
    tangents.push(norm(sub(b, a)));
    if (i > 0) arcLen.push(arcLen[i - 1] + len(sub(pts[i], pts[i - 1])));
  }
  const t0 = tangents[0];
  const ref = Math.abs(t0[1]) < 0.92 ? [0, 1, 0] : [1, 0, 0];
  let U = norm(cross(ref, t0));
  let V = norm(cross(t0, U));
  Us.push(U); Vs.push(V);
  for (let i = 1; i < nRings; i++) {
    const ti = tangents[i];
    const proj = sub(U, mul(ti, dot(U, ti)));
    U = len(proj) > 1e-4 ? norm(proj) : norm(cross(Math.abs(ti[1]) < 0.92 ? [0, 1, 0] : [1, 0, 0], ti));
    V = norm(cross(ti, U));
    Us.push(U); Vs.push(V);
  }
  const ringIdx = [];
  for (let i = 0; i < nRings; i++) {
    const c = pts[i], rBase = radii[i], uVec = Us[i], vVec = Vs[i], tVec = tangents[i];
    const dr = (radii[Math.min(nRings - 1, i + 1)] - radii[Math.max(0, i - 1)]) /
      Math.max(arcLen[Math.min(nRings - 1, i + 1)] - arcLen[Math.max(0, i - 1)], 1e-3);
    const tFrac = i / (nRings - 1);
    const row = [];
    const circum = Math.max(2 * Math.PI * rBase, 0.25);
    const uReps = Math.max(1, Math.round(circum / uvScale));
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const r = fluteFn ? rBase * fluteFn(a, tFrac) : rBase;
      const radial = [uVec[0] * ca + vVec[0] * sa, uVec[1] * ca + vVec[1] * sa, uVec[2] * ca + vVec[2] * sa];
      const p = [c[0] + radial[0] * r, c[1] + radial[1] * r, c[2] + radial[2] * r];
      const nrm = norm(sub(radial, mul(tVec, dr)));
      const uv = [(s / segs) * uReps, arcLen[i] / uvScale];
      const col = typeof colFn === 'function' ? colFn(p, tFrac, a, i) : colFn;
      row.push(part.vert(p, nrm, uv, col, tl));
    }
    ringIdx.push(row);
  }
  for (let i = 0; i < nRings - 1; i++) {
    for (let s = 0; s < segs; s++) {
      part.quad(ringIdx[i][s], ringIdx[i][s + 1], ringIdx[i + 1][s + 1], ringIdx[i + 1][s]);
    }
  }
  if (capTop && radii[nRings - 1] > 0.005) {
    const i = nRings - 1, c = pts[i], nrm = tangents[i];
    const col = typeof colFn === 'function' ? colFn(c, 1, 0, i) : colFn;
    const ctr = part.vert(c, nrm, [0.5, 0.5], col, tl);
    const cap = [];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const r = fluteFn ? radii[i] * fluteFn(a, 1) : radii[i];
      const p = [c[0] + (Us[i][0] * ca + Vs[i][0] * sa) * r, c[1] + (Us[i][1] * ca + Vs[i][1] * sa) * r, c[2] + (Us[i][2] * ca + Vs[i][2] * sa) * r];
      cap.push(part.vert(p, nrm, [0.5 + ca * 0.4, 0.5 + sa * 0.4], col, tl));
    }
    for (let s = 0; s < segs; s++) part.tri(ctr, cap[s], cap[(s + 1) % segs]);
  }
  if (capBot && radii[0] > 0.005) {
    const c = pts[0], nrm = mul(tangents[0], -1);
    const col = typeof colFn === 'function' ? colFn(c, 0, 0, 0) : colFn;
    const ctr = part.vert(c, nrm, [0.5, 0.5], col, tl);
    const cap = [];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const r = fluteFn ? radii[0] * fluteFn(a, 0) : radii[0];
      const p = [c[0] + (Us[0][0] * ca + Vs[0][0] * sa) * r, c[1] + (Us[0][1] * ca + Vs[0][1] * sa) * r, c[2] + (Us[0][2] * ca + Vs[0][2] * sa) * r];
      cap.push(part.vert(p, nrm, [0.5 + ca * 0.4, 0.5 + sa * 0.4], col, tl));
    }
    for (let s = 0; s < segs; s++) part.tri(ctr, cap[(s + 1) % segs], cap[s]);
  }
}

export function sampleCurve(ctrl, steps) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    if (ctrl.length === 3) {
      const [a, b, c] = ctrl;
      out.push([
        u * u * a[0] + 2 * u * t * b[0] + t * t * c[0],
        u * u * a[1] + 2 * u * t * b[1] + t * t * c[1],
        u * u * a[2] + 2 * u * t * b[2] + t * t * c[2],
      ]);
    } else {
      const [a, b, c, d] = ctrl;
      out.push([
        u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
        u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
        u * u * u * a[2] + 3 * u * u * t * b[2] + 3 * u * t * t * c[2] + t * t * t * d[2],
      ]);
    }
  }
  return out;
}

export function addCurvedBranch(part, ctrl, r0, r1, steps, segs, tile, colFn, uvScale = 1.1, capTop = true) {
  const pts = sampleCurve(ctrl, steps);
  const rads = [];
  for (let i = 0; i <= steps; i++) rads.push(lerp(r0, r1, Math.pow(i / steps, 0.85)));
  addTube(part, pts, rads, segs, tile, colFn, uvScale, capTop, false);
  return pts;
}

export function rootFlute(nRoots, phase, strength = 0.24) {
  return (a, f) => {
    const k = clamp((0.28 - f) / 0.28, 0, 1);
    return 1 + k * k * strength * Math.pow(0.5 + 0.5 * Math.cos(a * nRoots + phase), 1.6);
  };
}

export function addRoots(part, count, r0, r1, reach, startY, endY, tile, colFn, seed) {
  if (FLORA_LOD > 0) return;
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * 6.283 + (r() - 0.5) * 0.42;
    const rr = reach * (0.88 + r() * 0.24);
    addCurvedBranch(part, [
      [Math.cos(a) * r0 * 1.1, startY, Math.sin(a) * r0 * 1.1],
      [Math.cos(a) * rr * 0.58, startY * 0.26, Math.sin(a) * rr * 0.58],
      [Math.cos(a) * rr, endY, Math.sin(a) * rr],
    ], r0, r1, 2, 4, tile, colFn, 1.0, false);
  }
}

// ---------------- Style B + D Painterly 3-Stop Foliage Shading ----------------
// Blends deep cool canopy shadow (colBot) -> rich midtone (colMid) -> warm sunlit crown (colTop),
// modulated by radial distance from crownCenter so interior undersides feel deeply grounded.
export function palette3(p, crownC, ylo, yhi, maxR, colBot, colMid, colTop, jitter = 1.0) {
  const h = clamp((p[1] - ylo) / Math.max(yhi - ylo, 1e-3), 0, 1);
  const dist = clamp(len(sub(p, crownC)) / Math.max(maxR, 0.4), 0, 1);
  const ao = clamp(0.52 + 0.56 * dist, 0.48, 1.08);
  let r, g, b;
  if (h < 0.5) {
    const t = h * 2;
    r = lerp(colBot[0], colMid[0], t);
    g = lerp(colBot[1], colMid[1], t);
    b = lerp(colBot[2], colMid[2], t);
  } else {
    const t = (h - 0.5) * 2;
    r = lerp(colMid[0], colTop[0], t);
    g = lerp(colMid[1], colTop[1], t);
    b = lerp(colMid[2], colTop[2], t);
  }
  const k = ao * jitter;
  return [r * k, g * k, b * k, 1];
}

// ---------------- Style B + D Sculpted Foliage Primitives (ZERO flat cards!) ----------------
function wobbleWaves(seed, count = 6, freq = 3.0) {
  const r = rng(seed), waves = [];
  for (let i = 0; i < count; i++) {
    const d = norm([randN(r), randN(r), randN(r)]);
    waves.push([d[0], d[1], d[2], freq * (0.7 + r() * 0.9), r() * 6.283]);
  }
  return waves;
}

// Core sculpted foliage mass used for BOTH Style B (flat-bottomed tiered bough pads with crisp-soft facet character)
// and Style D (painterly spherical-normal soft foliage puffs).
function buildSculptedFoliage(part, center, rx, ry, rz, o = {}) {
  const lod = FLORA_LOD;
  const subdiv = lod > 0 ? 0 : Math.min(o.subdiv ?? 1, 1);
  const seed = o.seed ?? 1;
  const amp = o.amp ?? 0.22;
  const tile = o.tile ?? 'canopy';
  const uvScale = o.uvScale ?? 2.3;
  const crownCenter = o.crownCenter ?? center;
  const bottomFlat = o.bottomFlat ?? 0.52;
  const facetWeight = o.facetWeight ?? 0.0;   // 0 = smooth Style D, 0.55 = crisp-soft Style B
  const sphereBlend = o.sphereBlend ?? 0.72;  // spherical normal blend toward crownCenter
  const skyLift = o.skyLift ?? 0.16;
  const yaw = o.yaw ?? 0;                     // optional horizontal orientation around Y (+localX -> [cos,0,sin])
  const pitch = o.pitch ?? 0;                 // optional downward tilt along +localX (positive pitches tip down)
  const droopTip = o.droopTip ?? 0;           // optional organic conifer-bough taper & downward arch toward +localX tip
  const colFn = o.colFn;

  const { V, F } = icosphere(subdiv);
  const waves = wobbleWaves(seed, 6, 3.1);
  const cy = yaw ? Math.cos(yaw) : 1, sy = yaw ? Math.sin(yaw) : 0;
  const cp = pitch ? Math.cos(pitch) : 1, sp = pitch ? Math.sin(pitch) : 0;
  const P = V.map((v) => {
    let w = 0;
    for (const [dx, dy, dz, f, ph] of waves) w += Math.sin((v[0] * dx + v[1] * dy + v[2] * dz) * f + ph);
    const k = 1 + (w / waves.length) * amp;
    const yScale = v[1] < 0 ? ry * bottomFlat : ry;
    let lx = v[0] * rx * k;
    let ly = v[1] * yScale * k;
    let lz = v[2] * rz * k;
    if (droopTip) {
      const u = clamp(v[0] * 0.5 + 0.5, 0, 1);
      lz *= lerp(1.08, 0.70, u);
      ly = ly * lerp(1.06, 0.74, u) - droopTip * u * u * rx;
    }
    if (pitch) {
      const lx2 = lx * cp + ly * sp;
      const ly2 = -lx * sp + ly * cp;
      lx = lx2; ly = ly2;
    }
    if (yaw) {
      return [center[0] + lx * cy - lz * sy, center[1] + ly, center[2] + lx * sy + lz * cy];
    }
    return [center[0] + lx, center[1] + ly, center[2] + lz];
  });

  // Smooth vertex normals blended toward radial crown center (Style D painterly volume)
  const N = P.map(() => [0, 0, 0]);
  for (const [a, b, c] of F) {
    const fn = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    for (const k of [a, b, c]) { N[k][0] += fn[0]; N[k][1] += fn[1]; N[k][2] += fn[2]; }
  }
  const Ns = P.map((p, i) => {
    const sn = norm(N[i]);
    const rad = norm(sub(p, crownCenter));
    const sb = sphereBlend, ub = 1 - sb;
    return norm([sn[0] * ub + rad[0] * sb, sn[1] * ub + rad[1] * sb + skyLift, sn[2] * ub + rad[2] * sb]);
  });

  const tl = tileOf(tile);
  if (lod > 0 || facetWeight <= 0.26) {
    // Share smooth-normal vertices per triplanar UV axis (identical silhouette, lighting & UV scale at ~3x fewer verts!)
    const vMap = new Int32Array(P.length * 3).fill(-1);
    for (const [a, b, c] of F) {
      const fnRaw = cross(sub(P[b], P[a]), sub(P[c], P[a]));
      const ax = Math.abs(fnRaw[0]), ay = Math.abs(fnRaw[1]), az = Math.abs(fnRaw[2]);
      const axis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
      const triIdx = [];
      for (const k of [a, b, c]) {
        const slot = k * 3 + axis;
        let vi = vMap[slot];
        if (vi < 0) {
          const p = P[k];
          const nSmooth = Ns[k];
          const uv = axis === 0 ? [p[2] / uvScale, p[1] / uvScale]
            : axis === 1 ? [p[0] / uvScale, p[2] / uvScale]
            : [p[0] / uvScale, p[1] / uvScale];
          const col = typeof colFn === 'function' ? colFn(p, nSmooth) : colFn;
          vi = part.vert(p, nSmooth, uv, col, tl);
          vMap[slot] = vi;
        }
        triIdx.push(vi);
      }
      part.tri(triIdx[0], triIdx[1], triIdx[2]);
    }
    return { P, N: Ns, F };
  }
  for (const [a, b, c] of F) {
    const fnRaw = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    const fn = norm(fnRaw);
    const ax = Math.abs(fnRaw[0]), ay = Math.abs(fnRaw[1]), az = Math.abs(fnRaw[2]);
    const axis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    const triIdx = [];
    for (const k of [a, b, c]) {
      const p = P[k];
      const nSmooth = Ns[k];
      const nFinal = facetWeight > 0.01
        ? norm([lerp(nSmooth[0], fn[0], facetWeight), lerp(nSmooth[1], fn[1], facetWeight), lerp(nSmooth[2], fn[2], facetWeight)])
        : nSmooth;
      const uv = axis === 0 ? [p[2] / uvScale, p[1] / uvScale]
        : axis === 1 ? [p[0] / uvScale, p[2] / uvScale]
        : [p[0] / uvScale, p[1] / uvScale];
      const col = typeof colFn === 'function' ? colFn(p, nFinal) : colFn;
      triIdx.push(part.vert(p, nFinal, uv, col, tl));
    }
    part.tri(triIdx[0], triIdx[1], triIdx[2]);
  }
  return { P, N: Ns, F };
}

// Style B: Layered flat-bottomed scalloped canopy bough pad (crisp-soft painterly shading + wide dramatic silhouette)
export function addTierPad(part, center, rx, ry, rz, opts = {}) {
  return buildSculptedFoliage(part, center, rx, ry, rz, {
    subdiv: 2,
    amp: 0.24,
    bottomFlat: 0.44,
    facetWeight: 0.48,
    sphereBlend: 0.62,
    skyLift: 0.14,
    uvScale: 2.35,
    ...opts,
  });
}

// Style D: Painterly soft-normal spherical-blended foliage puff (lush, smooth organic crown volume)
export function addSoftPuff(part, center, rx, ry, rz, opts = {}) {
  return buildSculptedFoliage(part, center, rx, ry, rz, {
    subdiv: 2,
    amp: 0.20,
    bottomFlat: 0.68,
    facetWeight: 0.08,
    sphereBlend: 0.78,
    skyLift: 0.18,
    uvScale: 2.45,
    ...opts,
  });
}

// Style B + D Conifer Bough Tier: sculpted radiating star-lobed scalloped bough whorl for Pines & Cypresses!
// Real 3D low-poly bough fingers drooping naturally at the outer edge with flat/tucked undersides (zero smooth cones or flat cards).
export function addConiferTier(part, center, radius, height, lobes, opts = {}) {
  const lod = FLORA_LOD;
  const seed = opts.seed ?? 1;
  const tile = opts.tile ?? 'needles';
  const uvScale = opts.uvScale ?? 2.2;
  const crownCenter = opts.crownCenter ?? center;
  const phase = opts.phase ?? 0;
  const droop = opts.droop ?? 0.22;
  const scallop = opts.scallop ?? 0.26;
  const facetWeight = opts.facetWeight ?? 0.45;
  const colFn = opts.colFn;

  const r = rng(seed);
  const effLobes = lod > 0 ? Math.max(4, Math.min(lobes, 4)) : Math.min(lobes, 5);
  const perLobe = 2;
  const segs = effLobes * perLobe;
  const ringSpec = lod > 0
    ? [
      { rf: 0.72, yf: 0.16, sc: 0.72 },
      { rf: 1.00, yf: -droop, sc: 1.00 },
    ]
    : [
      { rf: 0.56, yf: 0.24, sc: 0.62 },
      { rf: 1.00, yf: -droop, sc: 1.00 },
      { rf: 0.48, yf: -0.22 - droop * 0.35, sc: 0.45 },
    ];
  const rings = ringSpec.length;
  const P = [], F = [];

  // Ring 0: top apex
  P.push([center[0], center[1] + height * 0.62, center[2]]);
  const lobeJit = [];
  for (let l = 0; l < effLobes; l++) lobeJit.push(0.88 + r() * 0.24);

  for (let j = 0; j < rings; j++) {
    const sp = ringSpec[j];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2 + phase;
      const lobePos = (s % perLobe) / perLobe; // 0 = outer bough tip, rest = scalloped cleft
      const lobeIdx = Math.floor(s / perLobe) % effLobes;
      const tipWave = Math.cos(lobePos * Math.PI * 2); // +1 at bough tip, negative in cleft
      const radMul = (1 + tipWave * scallop * sp.sc) * lerp(1.0, lobeJit[lobeIdx], sp.sc * 0.75);
      const yDip = (tipWave > 0 ? -0.06 * tipWave * height : 0.04 * height) * sp.sc;
      const rr = radius * sp.rf * radMul;
      P.push([center[0] + Math.cos(a) * rr, center[1] + height * sp.yf + yDip, center[2] + Math.sin(a) * rr]);
    }
  }
  const bot = P.length;
  P.push([center[0], center[1] - height * 0.26, center[2]]);

  // Outward CCW faces (x=cos, z=sin goes CW from +Y, so top cap uses (0, s+1, s))
  for (let s = 0; s < segs; s++) F.push([0, 1 + (s + 1) % segs, 1 + s]);
  for (let j = 0; j < rings - 1; j++) {
    const r0 = 1 + j * segs, r1 = r0 + segs;
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs;
      F.push([r0 + s, r0 + s2, r1 + s2], [r0 + s, r1 + s2, r1 + s]);
    }
  }
  const last = 1 + (rings - 1) * segs;
  for (let s = 0; s < segs; s++) F.push([bot, last + s, last + (s + 1) % segs]);

  const N = P.map(() => [0, 0, 0]);
  for (const [a, b, c] of F) {
    const fn = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    for (const k of [a, b, c]) { N[k][0] += fn[0]; N[k][1] += fn[1]; N[k][2] += fn[2]; }
  }
  const Ns = P.map((p, i) => {
    const sn = norm(N[i]);
    const rad = norm(sub(p, crownCenter));
    return norm([sn[0] * 0.38 + rad[0] * 0.62, sn[1] * 0.38 + rad[1] * 0.62 + 0.14, sn[2] * 0.38 + rad[2] * 0.62]);
  });

  const tl = tileOf(tile);
  if (lod > 0 || facetWeight <= 0.30) {
    const vMap = new Int32Array(P.length * 3).fill(-1);
    for (const [a, b, c] of F) {
      const fnRaw = cross(sub(P[b], P[a]), sub(P[c], P[a]));
      const ax = Math.abs(fnRaw[0]), ay = Math.abs(fnRaw[1]), az = Math.abs(fnRaw[2]);
      const axis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
      const triIdx = [];
      for (const k of [a, b, c]) {
        const slot = k * 3 + axis;
        let vi = vMap[slot];
        if (vi < 0) {
          const p = P[k];
          const nSmooth = Ns[k];
          const uv = axis === 0 ? [p[2] / uvScale, p[1] / uvScale]
            : axis === 1 ? [p[0] / uvScale, p[2] / uvScale]
            : [p[0] / uvScale, p[1] / uvScale];
          const col = typeof colFn === 'function' ? colFn(p, nSmooth) : colFn;
          vi = part.vert(p, nSmooth, uv, col, tl);
          vMap[slot] = vi;
        }
        triIdx.push(vi);
      }
      part.tri(triIdx[0], triIdx[1], triIdx[2]);
    }
    return { P, N: Ns, F };
  }
  for (const [a, b, c] of F) {
    const fnRaw = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    const fn = norm(fnRaw);
    const ax = Math.abs(fnRaw[0]), ay = Math.abs(fnRaw[1]), az = Math.abs(fnRaw[2]);
    const axis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    const triIdx = [];
    for (const k of [a, b, c]) {
      const p = P[k];
      const nFinal = norm([lerp(Ns[k][0], fn[0], facetWeight), lerp(Ns[k][1], fn[1], facetWeight), lerp(Ns[k][2], fn[2], facetWeight)]);
      const uv = axis === 0 ? [p[2] / uvScale, p[1] / uvScale]
        : axis === 1 ? [p[0] / uvScale, p[2] / uvScale]
        : [p[0] / uvScale, p[1] / uvScale];
      const col = typeof colFn === 'function' ? colFn(p, nFinal) : colFn;
      triIdx.push(part.vert(p, nFinal, uv, col, tl));
    }
    part.tri(triIdx[0], triIdx[1], triIdx[2]);
  }
  return { P, N: Ns, F };
}

// Style B + D Sculpted Weeping Foliage Curtain / Drape (smoothly tapered scalloped 3D tress for Willows)
export function addWeepingDrape(part, ctrl, rTop, rBot, opts = {}) {
  const steps = opts.steps ?? 6;
  const segs = opts.segs ?? 6;
  const tile = opts.tile ?? 'canopy';
  const uvScale = opts.uvScale ?? 2.1;
  const phase = opts.phase ?? 0;
  const colFn = opts.colFn;
  const pts = sampleCurve(ctrl, steps);
  const rads = pts.map((_, k) => {
    const f = k / steps;
    return lerp(rTop, rBot, Math.pow(f, 0.82)) * (0.90 + 0.16 * Math.sin(f * Math.PI));
  });
  addTube(part, pts, rads, segs, tile, colFn, uvScale, true, false, (a, f) => 1 + 0.18 * Math.sin(a * 3 + f * 3.5 + phase));
}

// ---------------- Legacy helpers kept strictly for untouched bramble, ferncluster & cattail ----------------
export function addClump(part, center, rx, ry, rz, seed, amp, tile, colFn, uvScale = 1.0, crownCenter = center) {
  return addSoftPuff(part, center, rx, ry, rz, { subdiv: 1, seed, amp, tile, colFn, uvScale, crownCenter, bottomFlat: 0.72 });
}

export function addCard(part, c, w, h, right, up, nrm, tile, col, uv = [0, 0, 1, 1]) {
  const tl = tileOf(tile), hw = w * 0.5, hh = h * 0.5;
  const p0 = [c[0] - right[0] * hw - up[0] * hh, c[1] - right[1] * hw - up[1] * hh, c[2] - right[2] * hw - up[2] * hh];
  const p1 = [c[0] + right[0] * hw - up[0] * hh, c[1] + right[1] * hw - up[1] * hh, c[2] + right[2] * hw - up[2] * hh];
  const p2 = [c[0] + right[0] * hw + up[0] * hh, c[1] + right[1] * hw + up[1] * hh, c[2] + right[2] * hw + up[2] * hh];
  const p3 = [c[0] - right[0] * hw + up[0] * hh, c[1] - right[1] * hw + up[1] * hh, c[2] - right[2] * hw + up[2] * hh];
  const a = part.vert(p0, nrm, [uv[0], uv[1]], col, tl);
  const b = part.vert(p1, nrm, [uv[2], uv[1]], col, tl);
  const d = part.vert(p2, nrm, [uv[2], uv[3]], col, tl);
  const e = part.vert(p3, nrm, [uv[0], uv[3]], col, tl);
  part.quad(a, b, d, e);
}

export const vShade = (base, y, ylo, yhi, lo = 0.52, hi = 1.06, jitter = 1.0) => {
  const h = clamp((y - ylo) / Math.max(yhi - ylo, 1e-3), 0, 1);
  const k = lerp(lo, hi, Math.pow(h, 0.8)) * jitter;
  return [base[0] * k, base[1] * k, base[2] * k, 1];
};
