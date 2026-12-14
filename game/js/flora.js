// Procedural trees and shrubbery matching the vertex layout and art direction of models/trees.bin.
// Each species produces up to two indexed BufferGeometries: 'solid' (MATS.TS) and 'cards' (MATS.AF),
// with attributes: position (f32x3), normal (f32x3), uv (f32x2), color (f32x4 sRGB, a=1), aT (f32x1).
import { THREE, rng, clamp, lerp } from './core.js';
import { ATL } from './gfx.js';

const TILE = Object.fromEntries(ATL.map((k, i) => [k, i]));
const tileOf = (k) => (TILE[k] ?? 0);

// ---------------- vector & math helpers ----------------
const v3 = (x, y, z) => [x, y, z];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const randN = (r) => (r() + r() + r() - 1.5) * 1.15;

// ---------------- geometry accumulator ----------------
class Part {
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
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.i), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// ---------------- unit icosphere cache (outward CCW winding) ----------------
const ICO_CACHE = [];
function icosphere(sub) {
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

// Low-poly 8-tri octahedron for tiny blossom/berry/heather clusters
const OCT_V = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const OCT_F = [[2, 4, 0], [2, 0, 5], [2, 5, 1], [2, 1, 4], [3, 0, 4], [3, 5, 0], [3, 1, 5], [3, 4, 1]];

function addOcta(part, center, rx, ry, rz, tile, col) {
  const tl = tileOf(tile), base = part.nv;
  for (const v of OCT_V) part.vert([center[0] + v[0] * rx, center[1] + v[1] * ry, center[2] + v[2] * rz], v, [0.5, 0.5], col, tl);
  for (const [a, b, c] of OCT_F) part.tri(base + a, base + b, base + c);
}

// ---------------- organic smooth tube (trunks, limbs, roots, stems, logs) ----------------
// Uses parallel-transport frames with U x V = T so quad (a0,i0)->(a1,i0)->(a1,i1)->(a0,i1) has outward CCW normals.
// Optional fluteFn(a, tFrac) modulates radius around circumference (e.g. root buttress flutes near trunk base).
function addTube(part, pts, radii, segs, tile, colFn, uvScale = 1.2, capTop = true, capBot = false, fluteFn = null) {
  const nRings = pts.length;
  if (nRings < 2) return;
  const tl = tileOf(tile);
  const tangents = [], Us = [], Vs = [], arcLen = [0];
  for (let i = 0; i < nRings; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(nRings - 1, i + 1)];
    tangents.push(norm(sub(b, a)));
    if (i > 0) arcLen.push(arcLen[i - 1] + len(sub(pts[i], pts[i - 1])));
  }
  // initial frame
  const t0 = tangents[0];
  const ref = Math.abs(t0[1]) < 0.92 ? [0, 1, 0] : [1, 0, 0];
  let U = norm(cross(ref, t0));
  let V = norm(cross(t0, U));
  Us.push(U); Vs.push(V);
  for (let i = 1; i < nRings; i++) {
    const ti = tangents[i];
    // project previous U onto plane orthogonal to ti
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

// Smooth quadratic/cubic Bezier polyline sampler for graceful organic branches
function sampleCurve(ctrl, steps) {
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

function addCurvedBranch(part, ctrl, r0, r1, steps, segs, tile, colFn, uvScale = 1.1, capTop = true) {
  const pts = sampleCurve(ctrl, steps);
  const rads = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    rads.push(lerp(r0, r1, Math.pow(f, 0.85)));
  }
  addTube(part, pts, rads, segs, tile, colFn, uvScale, capTop, false);
  return pts;
}

// Root buttress fluting helper: flares and flutes naturally near ground level (f < 0.28)
function rootFlute(nRoots, phase, strength = 0.24) {
  return (a, f) => {
    const k = clamp((0.28 - f) / 0.28, 0, 1);
    return 1 + k * k * strength * Math.pow(0.5 + 0.5 * Math.cos(a * nRoots + phase), 1.6);
  };
}

// ---------------- lumpy displaced crown lobe (softened outward normals + box UVs) ----------------
function wobbleWaves(seed, count = 6, freq = 3.0) {
  const r = rng(seed), waves = [];
  for (let i = 0; i < count; i++) {
    const d = norm([randN(r), randN(r), randN(r)]);
    waves.push([d[0], d[1], d[2], freq * (0.7 + r() * 0.9), r() * 6.283]);
  }
  return waves;
}

function addLobe(part, center, rx, ry, rz, subdiv, seed, amp, tile, colFn, uvScale = 1.4, crownCenter = center, bottomFlat = 0.72) {
  const { V, F } = icosphere(subdiv);
  const waves = wobbleWaves(seed, 7, 3.2);
  const P = V.map((v) => {
    let w = 0;
    for (const [dx, dy, dz, f, ph] of waves) w += Math.sin((v[0] * dx + v[1] * dy + v[2] * dz) * f + ph);
    const k = 1 + (w / waves.length) * amp;
    // Softly flatten underside of foliage puffs so crowns read as natural layered boughs rather than balls
    const yScale = v[1] < 0 ? ry * bottomFlat : ry;
    return [center[0] + v[0] * rx * k, center[1] + v[1] * yScale * k, center[2] + v[2] * rz * k];
  });
  // smooth vertex normals blended strongly toward crown center + gentle sky lift so overlapping lobes shade as one unified canopy
  const N = P.map(() => [0, 0, 0]);
  for (const [a, b, c] of F) {
    const fn = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    for (const k of [a, b, c]) { N[k][0] += fn[0]; N[k][1] += fn[1]; N[k][2] += fn[2]; }
  }
  const Ns = P.map((p, i) => {
    const sn = norm(N[i]);
    const rad = norm(sub(p, crownCenter));
    return norm([sn[0] * 0.30 + rad[0] * 0.70, sn[1] * 0.30 + rad[1] * 0.70 + 0.22, sn[2] * 0.30 + rad[2] * 0.70]);
  });
  // unweld with per-face box projection UVs (zero UV pinching on foliage domes)
  const tl = tileOf(tile);
  for (const [a, b, c] of F) {
    const fn = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    const ax = Math.abs(fn[0]), ay = Math.abs(fn[1]), az = Math.abs(fn[2]);
    const axis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    const triIdx = [];
    for (const k of [a, b, c]) {
      const p = P[k];
      const uv = axis === 0 ? [p[2] / uvScale, p[1] / uvScale]
        : axis === 1 ? [p[0] / uvScale, p[2] / uvScale]
        : [p[0] / uvScale, p[1] / uvScale];
      const col = typeof colFn === 'function' ? colFn(p, Ns[k]) : colFn;
      triIdx.push(part.vert(p, Ns[k], uv, col, tl));
    }
    part.tri(triIdx[0], triIdx[1], triIdx[2]);
  }
  return { P, N: Ns, F };
}

// Lightweight 32-tri rounded shrub clump (4 lat x 8 lon) for economical bushy silhouettes
function addClump(part, center, rx, ry, rz, seed, amp, tile, colFn, uvScale = 1.0, crownCenter = center) {
  const waves = wobbleWaves(seed, 5, 2.8);
  const rings = 4, segs = 8;
  const P = [], F = [];
  const disp = (x, y, z) => {
    let w = 0;
    for (const [dx, dy, dz, f, ph] of waves) w += Math.sin((x * dx + y * dy + z * dz) * f + ph);
    const k = 1 + (w / waves.length) * amp;
    return [center[0] + x * rx * k, center[1] + y * ry * k, center[2] + z * rz * k];
  };
  P.push(disp(0, 1, 0)); // 0: top pole
  for (let j = 1; j < rings; j++) {
    const phi = (j / rings) * Math.PI, sp = Math.sin(phi), cp = Math.cos(phi);
    for (let s = 0; s < segs; s++) {
      const th = (s / segs) * Math.PI * 2;
      P.push(disp(sp * Math.cos(th), cp, sp * Math.sin(th)));
    }
  }
  const bot = P.length;
  P.push(disp(0, -1, 0));
  // outward CCW faces (verified: as th increases, x=cos, z=sin moves CW from +Y, so top cap uses (0, s+1, s))
  for (let s = 0; s < segs; s++) F.push([0, 1 + (s + 1) % segs, 1 + s]);
  for (let j = 0; j < rings - 2; j++) {
    const r0 = 1 + j * segs, r1 = r0 + segs;
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs;
      F.push([r0 + s, r0 + s2, r1 + s2], [r0 + s, r1 + s2, r1 + s]);
    }
  }
  const last = 1 + (rings - 2) * segs;
  for (let s = 0; s < segs; s++) F.push([bot, last + s, last + (s + 1) % segs]);

  const N = P.map(() => [0, 0, 0]);
  for (const [a, b, c] of F) {
    const fn = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    for (const k of [a, b, c]) { N[k][0] += fn[0]; N[k][1] += fn[1]; N[k][2] += fn[2]; }
  }
  const Ns = P.map((p, i) => {
    const sn = norm(N[i]), rad = norm(sub(p, crownCenter));
    return norm([sn[0] * 0.45 + rad[0] * 0.55, sn[1] * 0.45 + rad[1] * 0.55, sn[2] * 0.45 + rad[2] * 0.55]);
  });
  const tl = tileOf(tile);
  for (const [a, b, c] of F) {
    const fn = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    const ax = Math.abs(fn[0]), ay = Math.abs(fn[1]), az = Math.abs(fn[2]);
    const axis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    const triIdx = [];
    for (const k of [a, b, c]) {
      const p = P[k];
      const uv = axis === 0 ? [p[2] / uvScale, p[1] / uvScale]
        : axis === 1 ? [p[0] / uvScale, p[2] / uvScale]
        : [p[0] / uvScale, p[1] / uvScale];
      const col = typeof colFn === 'function' ? colFn(p, Ns[k]) : colFn;
      triIdx.push(part.vert(p, Ns[k], uv, col, tl));
    }
    part.tri(triIdx[0], triIdx[1], triIdx[2]);
  }
  return { P, N: Ns, F };
}

// ---------------- alpha-cut foliage cards ----------------
function addCard(part, c, w, h, right, up, nrm, tile, col, uv = [0, 0, 1, 1]) {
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

// Scatter alpha-cut cards over an array of crown surface meshes { P, N, F }
function scatterCards(part, surfs, count, size, tile, colFn, seed, out = 0.08, tilt = 0.55, aspect = 1.0, crownCenter = null) {
  const r = rng(seed);
  const tris = [];
  let totalArea = 0;
  for (const s of surfs) {
    for (const [a, b, c] of s.F) {
      const area = len(cross(sub(s.P[b], s.P[a]), sub(s.P[c], s.P[a]))) * 0.5;
      totalArea += area;
      tris.push([s, a, b, c, totalArea]);
    }
  }
  if (!tris.length || totalArea <= 0) return;
  for (let i = 0; i < count; i++) {
    const pick = r() * totalArea;
    let lo = 0, hi = tris.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (tris[m][4] < pick) lo = m + 1; else hi = m; }
    const [s, ia, ib, ic] = tris[lo];
    let u = r(), v = r();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = 1 - u - v;
    const pa = s.P[ia], pb = s.P[ib], pc = s.P[ic];
    const na = s.N[ia], nb = s.N[ib], nc = s.N[ic];
    const p = [pa[0] * w + pb[0] * u + pc[0] * v, pa[1] * w + pb[1] * u + pc[1] * v, pa[2] * w + pb[2] * u + pc[2] * v];
    let nrm = norm([na[0] * w + nb[0] * u + nc[0] * v, na[1] * w + nb[1] * u + nc[1] * v, na[2] * w + nb[2] * u + nc[2] * v]);
    const cn = norm([nrm[0] + randN(r) * tilt, nrm[1] + randN(r) * tilt, nrm[2] + randN(r) * tilt]);
    const ref = Math.abs(cn[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let e1 = norm(cross(cn, ref));
    let e2 = cross(cn, e1);
    const th = r() * 6.283, ct = Math.cos(th), st = Math.sin(th);
    const right = [e1[0] * ct + e2[0] * st, e1[1] * ct + e2[1] * st, e1[2] * ct + e2[2] * st];
    const up = [-e1[0] * st + e2[0] * ct, -e1[1] * st + e2[1] * ct, -e1[2] * st + e2[2] * ct];
    const sz = size * (0.72 + r() * 0.56);
    const c = add(p, mul(nrm, out * (0.65 + r() * 0.7)));
    if (crownCenter) {
      const rn = norm(sub(c, crownCenter));
      nrm = norm([rn[0] * 0.72 + nrm[0] * 0.28, rn[1] * 0.72 + nrm[1] * 0.28 + 0.28, rn[2] * 0.72 + nrm[2] * 0.28]);
    }
    const col = typeof colFn === 'function' ? colFn(c, nrm, r) : colFn;
    addCard(part, c, sz, sz * aspect, right, up, nrm, tile, col);
  }
}

// Vertical + radial crown AO color helper (deep interior shadow, luminous sunlit exterior)
const vShade = (base, y, ylo, yhi, lo = 0.52, hi = 1.06, jitter = 1.0) => {
  const h = clamp((y - ylo) / Math.max(yhi - ylo, 1e-3), 0, 1);
  const k = lerp(lo, hi, Math.pow(h, 0.8)) * jitter;
  return [base[0] * k, base[1] * k, base[2] * k, 1];
};

const crownShade = (base, p, crownC, ylo, yhi, maxR, lo = 0.48, hi = 1.12, jitter = 1.0) => {
  const h = clamp((p[1] - ylo) / Math.max(yhi - ylo, 1e-3), 0, 1);
  const rad = clamp(len(sub(p, crownC)) / Math.max(maxR, 0.5), 0, 1);
  const k = lerp(lo, hi, clamp(Math.pow(h, 0.78) * 0.68 + rad * 0.36, 0, 1)) * jitter;
  // Subtle warm-sunlit top / cool-shadow shift for rich painterly foliage volume
  const warm = lerp(0.95, 1.05, h);
  const cool = lerp(1.06, 0.96, h);
  return [base[0] * k * warm, base[1] * k, base[2] * k * cool, 1];
};

// ---------------- 1. SILVER BIRCH (furrowed dark base, papery silver-white lenticel bark, airy feathery spring crown) ----------------
function buildBirch(seed, tall = 1.0) {
  const r = rng(seed), solid = new Part(), cards = new Part();
  const H = (10.0 + r() * 1.3) * tall;
  const leanX = (r() - 0.5) * 0.72, leanZ = (r() - 0.5) * 0.72;
  const smooth01 = (x) => { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); };
  const bands = [];
  for (let y = 1.05; y < H * 0.86; y += 0.34 + r() * 0.46) {
    bands.push([y, 0.045 + r() * 0.065, r() * 6.283, 1 + Math.floor(r() * 2)]);
  }
  const birchCol = (p, _t, a) => {
    const baseBlend = clamp((p[1] - 0.55) / 1.15, 0, 1);
    let tone = lerp(0.46, 0.96, Math.pow(baseBlend, 0.72));
    for (const [by, bh, bph, freq] of bands) {
      const dy = Math.abs(p[1] - by);
      if (dy < bh) {
        const wave = 0.5 + 0.5 * Math.sin(a * freq + bph);
        if (wave > 0.38) {
          const cut = smooth01(1 - dy / bh) * smooth01((wave - 0.38) / 0.62);
          tone *= lerp(1.0, 0.24, cut);
        }
      }
    }
    const gr = 0.96 + 0.04 * Math.sin(p[1] * 13 + a * 3);
    return [tone * 1.16 * gr, tone * 1.28 * gr, tone * 1.54 * gr, 1];
  };

  // Dark fissured basal bark collar & clutching roots
  const baseBark = (p) => { const k = lerp(0.32, 0.50, clamp((p[1] + 0.3) / 1.1, 0, 1)); return [k * 0.92, k * 0.88, k * 0.82, 1]; };
  addTube(solid, [[0, -0.45, 0], [leanX * 0.04, 0.22, leanZ * 0.04], [leanX * 0.08, 0.78, leanZ * 0.08], [leanX * 0.12, 1.18, leanZ * 0.12]],
    [0.34, 0.27, 0.23, 0.205], 7, 'bark', baseBark, 0.95, false, false, rootFlute(4, r() * 6.28, 0.28));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 6.283 + r() * 0.65;
    addCurvedBranch(solid, [
      [Math.cos(a) * 0.16, 0.28, Math.sin(a) * 0.16],
      [Math.cos(a) * 0.44, 0.04, Math.sin(a) * 0.44],
      [Math.cos(a) * 0.68, -0.32, Math.sin(a) * 0.68],
    ], 0.11, 0.042, 2, 4, 'bark', baseBark, 0.9, false);
  }

  // Tall graceful curving silver trunk tapering cleanly into upper crown
  const tPts = [], tRads = [];
  const steps = 18;
  for (let i = 0; i <= steps; i++) {
    const f = i / steps, y = lerp(0.95, H * 0.80, f);
    const sway = Math.sin(f * Math.PI * 1.35) * 0.24;
    tPts.push([leanX * (0.10 + f * 0.90) + sway * 0.65, y, leanZ * (0.10 + f * 0.90) + Math.cos(f * 3.0) * 0.14 * f]);
    tRads.push(lerp(0.21, 0.045, Math.pow(f, 0.88)));
  }
  addTube(solid, tPts, tRads, 7, 'linen', birchCol, 1.0, true);

  // Unified airy oval-tapered spring birch crown (matching orig_oak0's sunlit outer-card lighting!)
  const crownC = [leanX * 0.88, H * 0.65, leanZ * 0.88];
  const ylo = H * 0.36, yhi = H + 0.35;
  const surfs = [];
  const colMass = (p) => crownShade([0.78, 0.92, 0.46], p, crownC, ylo, yhi, 3.2, 0.54, 1.06);
  const top = tPts[steps];
  surfs.push(addLobe(solid, [leanX * 0.86, H * 0.63, leanZ * 0.86], 1.65, 2.05, 1.60, 2, seed + 45, 0.26, 'canopy', colMass, 1.3, crownC, 0.78));
  for (let i = 0; i < 5; i++) {
    const ringIdx = Math.floor(steps * lerp(0.42, 0.76, i / 4));
    const base = tPts[ringIdx];
    const localR = tRads[ringIdx];
    const a = i * 2.39996 + r() * 0.45;
    const tierF = i / 4;
    const sp = lerp(1.48, 0.88, tierF) + r() * 0.25;
    const dy = lerp(1.90, 1.35, tierF) + r() * 0.40;
    const p1 = [base[0] + Math.cos(a) * sp * 0.34, base[1] + dy * 0.56, base[2] + Math.sin(a) * sp * 0.34];
    const p2 = [base[0] + Math.cos(a) * sp, base[1] + dy, base[2] + Math.sin(a) * sp];
    addCurvedBranch(solid, [base, p1, p2], localR * 0.72, 0.025, 4, 5, 'linen', birchCol, 0.9, true);
    const rx = lerp(1.18, 0.90, tierF) + r() * 0.18;
    const ry = lerp(1.10, 1.15, tierF) + r() * 0.16;
    surfs.push(addLobe(solid, add(p2, [0, 0.12, 0]), rx, ry, rx * (0.88 + r() * 0.2), 2, seed + 10 + i * 3, 0.28, 'canopy', colMass, 1.3, crownC, 0.74));
  }
  // Smoothly merged upper birch crest (overlaps deeply into central core — no snowman tip!)
  surfs.push(addLobe(solid, [top[0], H * 0.80, top[2]], 1.28, 1.35, 1.24, 2, seed + 50, 0.26, 'canopy', colMass, 1.3, crownC, 0.82));
  // Sunlit outer birch leaf cards (1.08x brighter than solid, out=0.14 like orig_oak0!)
  scatterCards(cards, surfs, 78, 1.16, 'leaves', (p, _n, rr) => {
    const tint = rr() < 0.28 ? [0.92, 1.04, 0.50] : [0.84, 0.98, 0.50];
    return crownShade(tint, p, crownC, ylo, yhi, 3.2, 0.62, 1.12, 0.92 + rr() * 0.16);
  }, seed + 70, 0.14, 0.46, 1.0, crownC);
  return { solid: solid.toGeometry(), cards: cards.toGeometry() };
}

// ---------------- 2. WEEPING WILLOW (broad mossy trunk, sweeping continuous weeping umbrella + sculpted cascading 3D foliage tresses!) ----------------
function buildWillow(seed, spread = 1.0) {
  const r = rng(seed), solid = new Part(), cards = new Part();
  const H = 8.0 + r() * 0.8;
  const leanA = r() * 6.283, lean = 0.55 + r() * 0.30;
  const lx = Math.cos(leanA) * lean, lz = Math.sin(leanA) * lean;
  const woodCol = (p) => {
    const k = lerp(0.48, 0.78, clamp((p[1] + 0.3) / 3.4, 0, 1));
    const moss = clamp((1.1 - p[1]) / 1.4, 0, 1) * 0.14;
    return [k * (0.92 - moss * 0.5), k * (0.88 + moss * 0.4), k * (0.76 - moss * 0.4), 1];
  };
  const tPts = sampleCurve([
    [0, -0.45, 0],
    [lx * 0.28, 1.25, lz * 0.28],
    [lx * 0.72, 2.55, lz * 0.72],
    [lx, 3.65, lz],
  ], 7);
  const tRads = tPts.map((_, i) => {
    const f = i / 7;
    return lerp(0.54, 0.32, f) + (f < 0.2 ? (0.2 - f) * 0.72 : 0);
  });
  addTube(solid, tPts, tRads, 7, 'bark', woodCol, 1.35, true, false, rootFlute(5, r() * 6.28, 0.28));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 6.283 + (r() - 0.5) * 0.4;
    addCurvedBranch(solid, [
      [Math.cos(a) * 0.28, 0.52, Math.sin(a) * 0.28],
      [Math.cos(a) * 0.68, 0.16, Math.sin(a) * 0.68],
      [Math.cos(a) * 1.12, -0.38, Math.sin(a) * 1.12],
    ], 0.22, 0.065, 3, 5, 'bark', woodCol, 1.1, false);
  }

  const crownTop = [lx, 3.55, lz];
  const crownC = [lx, 5.25, lz];
  const ylo = 1.0, yhi = H + 0.3;
  // Soft painterly willow sage-green (matches orig_oak0 saturation, slightly lighter sunlit willow tone)
  const willowMass = (p) => crownShade([0.74, 0.90, 0.52], p, crownC, ylo, yhi, 4.3 * spread, 0.50, 1.08);
  const surfs = [];
  const nLimbs = 6;
  // Broad unified overarching weeping dome (ONE sweeping umbrella silhouette, NOT a snowman bun!)
  surfs.push(addLobe(solid, [lx, 5.65, lz], 2.75 * spread, 1.55, 2.75 * spread, 2, seed + 30, 0.22, 'canopy', willowMass, 1.4, crownC, 0.85));
  for (let i = 0; i < nLimbs; i++) {
    const a = (i / nLimbs) * 6.283 + (r() - 0.5) * 0.24;
    const L = (2.25 + r() * 0.48) * spread;
    const base = tPts[i % 2 === 0 ? 6 : 7];
    const p1 = [base[0] + Math.cos(a) * L * 0.36, base[1] + 1.45 + r() * 0.25, base[2] + Math.sin(a) * L * 0.36];
    const p2 = [base[0] + Math.cos(a) * L * 0.88, base[1] + 1.65 + r() * 0.25, base[2] + Math.sin(a) * L * 0.88];
    const p3 = [base[0] + Math.cos(a) * (L + 0.45 * spread), base[1] + 0.90 + r() * 0.20, base[2] + Math.sin(a) * (L + 0.45 * spread)];
    addCurvedBranch(solid, [base, p1, p2, p3], 0.22, 0.045, 5, 5, 'bark', woodCol, 1.1, true);
    // Seamlessly merged arched bough-shoulder forming the wide weeping canopy rim
    const sh = [base[0] + Math.cos(a) * L * 0.78, base[1] + 1.65 + r() * 0.18, base[2] + Math.sin(a) * L * 0.78];
    surfs.push(addLobe(solid, sh, 1.55 * spread, 1.05, 1.55 * spread, 2, seed + 10 + i * 2, 0.24, 'canopy', willowMass, 1.4, crownC, 1.05));
  }

  // Iconic sculpted cascading 3D weeping willow waterfall veil draping continuously from the arched dome rim!
  const addTress = (ang, radStart, yStart, dropLen, rTop, inner) => {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const swayA = ang + (r() - 0.5) * 0.45;
    const outBell = (inner ? 0.14 : 0.34 + r() * 0.24) * spread;
    const ctrl = [
      [lx + ca * (radStart * 0.78), yStart + 0.45, lz + sa * (radStart * 0.78)],
      [lx + ca * (radStart + outBell * 0.70), yStart - dropLen * 0.16, lz + sa * (radStart + outBell * 0.70)],
      [lx + ca * (radStart + outBell * 0.98), yStart - dropLen * 0.58, lz + sa * (radStart + outBell * 0.98)],
      [lx + ca * (radStart + outBell * 0.85) + Math.cos(swayA) * 0.14, Math.max(0.85, yStart - dropLen), lz + sa * (radStart + outBell * 0.85) + Math.sin(swayA) * 0.14],
    ];
    const pts = sampleCurve(ctrl, 7);
    const rads = pts.map((_, k) => {
      const f = k / 7;
      // Full plush weeping curtains that merge smoothly at the shoulder and taper softly into delicate hanging tips
      return lerp(rTop, 0.06, Math.pow(f, 0.85)) * (0.94 + 0.10 * Math.sin(f * Math.PI));
    });
    const ph = r() * 6.28;
    const tressCol = (p, f) => {
      const shadeMul = inner ? 0.62 : 1.0;
      const tipLift = lerp(0.92, 1.06, f);
      return crownShade([0.74 * shadeMul * tipLift, 0.90 * shadeMul * tipLift, 0.52 * shadeMul * tipLift], p, crownC, ylo, yhi, 4.4 * spread, 0.52, 1.06);
    };
    addTube(solid, pts, rads, 6, 'canopy', tressCol, 1.25, false, false, (a, f) => 1 + 0.16 * Math.sin(a * 3 + f * 4 + ph));
  };
  // 24 closely-layered outer weeping waterfall tresses forming a lush, continuous scalloped weeping veil (no dangling bead cards!)
  const nOuter = 24;
  for (let i = 0; i < nOuter; i++) {
    const ang = (i / nOuter) * 6.283 + (r() - 0.5) * 0.12;
    const rad = (2.25 + r() * 0.62) * spread;
    const yStart = 5.05 + r() * 0.65;
    const wave = 0.5 + 0.5 * Math.sin(ang * 3 + seed);
    const drop = 2.45 + wave * 1.15 + r() * 0.85;
    addTress(ang, rad, yStart, drop, 0.56 + r() * 0.14, false);
  }
  // 10 shadowed inner weeping tresses adding lush depth around the mossy trunk
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * 6.283 + 0.2 + (r() - 0.5) * 0.22;
    const rad = (1.50 + r() * 0.45) * spread;
    addTress(ang, rad, 4.85 + r() * 0.50, 2.25 + r() * 0.90, 0.44 + r() * 0.10, true);
  }

  // Soft painterly 'leaves' cards feathering the upper umbrella dome shoulders seamlessly (no harsh bright lime patches!)
  scatterCards(cards, surfs, 64, 1.12, 'leaves', (p, _n, rr) => crownShade([0.76, 0.92, 0.52], p, crownC, ylo, yhi, 4.3 * spread, 0.56, 1.06, 0.92 + rr() * 0.16), seed + 45, 0.10, 0.36, 1.0, crownC);
  return { solid: solid.toGeometry(), cards: cards.toGeometry() };
}

// ---------------- 3. AUTUMN BEECH / SCARLET MAPLE (stately fluted trunk, smooth forks, unified sculptural cathedral crown) ----------------
function buildAutumn(seed, palette = 0) {
  const r = rng(seed), solid = new Part(), cards = new Part();
  const H = 9.4 + r() * 1.1;
  const woodCol = (p) => {
    const k = lerp(0.62, 0.90, clamp((p[1] + 0.3) / 2.8, 0, 1));
    return [k * 0.94, k * 0.87, k * 0.78, 1];
  };
  const leanX = (r() - 0.5) * 0.38, leanZ = (r() - 0.5) * 0.38;
  const tPts = sampleCurve([
    [0, -0.45, 0],
    [leanX * 0.30 + (r() - 0.5) * 0.12, 1.25, leanZ * 0.30 + (r() - 0.5) * 0.12],
    [leanX * 0.68, 2.65, leanZ * 0.68],
    [leanX, 4.05, leanZ],
  ], 8);
  const tRads = tPts.map((_, i) => {
    const f = i / 8;
    return lerp(0.49, 0.19, Math.pow(f, 0.88)) + (f < 0.2 ? (0.2 - f) * 0.65 : 0);
  });
  addTube(solid, tPts, tRads, 7, 'bark', woodCol, 1.35, true, false, rootFlute(4, r() * 6.28, 0.26));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 6.283 + (r() - 0.5) * 0.45;
    addCurvedBranch(solid, [
      [Math.cos(a) * 0.24, 0.44, Math.sin(a) * 0.24],
      [Math.cos(a) * 0.60, 0.10, Math.sin(a) * 0.60],
      [Math.cos(a) * 0.94, -0.34, Math.sin(a) * 0.94],
    ], 0.19, 0.06, 3, 5, 'bark', woodCol, 1.1, false);
  }
  // palette 0: Golden Beech Amber | palette 1: Scarlet-Russet Maple | palette 2: Variegated Copper, Honey-Gold & Turning Olive
  const palettes = [
    [[1.64, 1.04, 0.40], [1.58, 0.86, 0.34], [1.48, 0.72, 0.32]],
    [[1.78, 0.58, 0.36], [1.70, 0.72, 0.34], [1.54, 0.46, 0.38]],
    [[1.62, 1.02, 0.40], [1.70, 0.74, 0.34], [1.18, 0.96, 0.48]],
  ];
  const tones = palettes[palette % palettes.length];
  const crownC = [leanX, H * 0.62, leanZ], ylo = 3.0, yhi = H + 0.35;
  const surfs = [];
  // Large unified central cathedral heart overlapping all boughs tightly (zero snowman-ball separation!)
  surfs.push(addLobe(solid, [leanX, H * 0.64, leanZ], 2.35, 1.95, 2.28, 2, seed + 48, 0.26, 'canopy', (p) => crownShade(tones[0], p, crownC, ylo, yhi, 4.0, 0.52, 1.06), 1.4, crownC, 0.74));
  const nLimbs = 5;
  for (let i = 0; i < nLimbs; i++) {
    const ringIdx = i < 2 ? 5 : i < 4 ? 6 : 7;
    const base = tPts[ringIdx];
    const rStart = tRads[ringIdx] * 0.78;
    const a = (i / nLimbs) * 6.283 + (r() - 0.5) * 0.32;
    const L = 1.75 + r() * 0.48, dy = 1.85 + r() * 0.55;
    const p1 = [base[0] + Math.cos(a) * L * 0.34, base[1] + dy * 0.58, base[2] + Math.sin(a) * L * 0.34];
    const p2 = [base[0] + Math.cos(a) * L, base[1] + dy, base[2] + Math.sin(a) * L];
    addCurvedBranch(solid, [base, p1, p2], rStart, 0.055, 4, 5, 'bark', woodCol, 1.1, true);
    const tc = tones[i % tones.length];
    surfs.push(addLobe(solid, add(p2, [0, 0.28, 0]), 1.58 + r() * 0.25, 1.28 + r() * 0.18, 1.58 + r() * 0.25, 2, seed + 10 + i * 3, 0.28, 'canopy', (p) => crownShade(tc, p, crownC, ylo, yhi, 4.0, 0.52, 1.06), 1.4, crownC, 0.70));
  }
  // Broad smoothly-tucked upper crest (sits nested INSIDE the upper canopy, never perched on top like a snowball!)
  surfs.push(addLobe(solid, [leanX + (r() - 0.5) * 0.55, H * 0.75, leanZ + (r() - 0.5) * 0.55], 1.88, 1.38, 1.82, 2, seed + 56, 0.28, 'canopy', (p) => crownShade(tones[1], p, crownC, ylo, yhi, 4.0, 0.56, 1.10), 1.4, crownC, 0.80));
  // Sunlit outer autumn leaf cards smoothly feathering the crown rim without protruding edge-on squares
  scatterCards(cards, surfs, 94, 1.14, 'leaves', (p, _n, rr) => {
    const tc = tones[Math.floor(rr() * tones.length)];
    return crownShade([tc[0] * 0.98, tc[1] * 0.98, tc[2] * 0.98], p, crownC, ylo, yhi, 4.0, 0.58, 1.08, 0.92 + rr() * 0.16);
  }, seed + 70, 0.10, 0.36, 1.0, crownC);
  return { solid: solid.toGeometry(), cards: cards.toGeometry() };
}

const lerp3 = (a, b, t, dy = 0) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t) + dy, lerp(a[2], b[2], t)];

// ---------------- 4. TALL CYPRESS / ANCIENT YEW (lush continuous fluted Tuscan flame spire + upright conifer sprig cards!) ----------------
function buildCypress(seed, height = 11.4) {
  const r = rng(seed), solid = new Part(), cards = new Part();
  const H = height + (r() - 0.5) * 1.0;
  const leanX = (r() - 0.5) * 0.22, leanZ = (r() - 0.5) * 0.22;
  const woodCol = (p) => { const k = lerp(0.50, 0.78, clamp((p[1] + 0.3) / 2.4, 0, 1)); return [k * 0.90, k * 0.80, k * 0.70, 1]; };
  addTube(solid, [
    [0, -0.45, 0],
    [leanX * 0.08, 0.85, leanZ * 0.08],
    [leanX * 0.18, 2.35, leanZ * 0.18],
    [leanX * 0.28, 3.4, leanZ * 0.28],
  ], [0.29, 0.22, 0.16, 0.11], 7, 'bark', woodCol, 1.1, true, false, rootFlute(4, r() * 6.28, 0.22));

  const yStart = 1.55, yEnd = H - 0.15;
  const ph1 = r() * 6.283, ph2 = r() * 6.283;
  // Natural deep evergreen conifer green on 'needles' (matches orig_pine0, zero cyan!)
  const cypCol = (p, tFrac, a) => {
    const shade = lerp(0.56, 1.06, Math.pow(clamp(tFrac, 0, 1), 0.72));
    const ribAO = 0.90 + 0.10 * Math.cos(a * 5 + tFrac * 3.8 + ph1);
    return [0.84 * shade * ribAO, 0.98 * shade * ribAO, 0.76 * shade * ribAO, 1];
  };
  const rings = 18;
  const pts = [], rads = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = lerp(yStart, yEnd, t);
    // Classic full Tuscan cypress flame: softly rounded bottom skirt -> lush mid-column -> graceful rounded-point spire (never needle-thin!)
    const baseTuck = Math.pow(Math.sin(clamp(t / 0.22, 0, 1) * Math.PI * 0.5), 0.55);
    const upperTaper = Math.pow(clamp(1 - Math.max(0, t - 0.22) / 0.78, 0, 1), 0.82);
    const rad = t === 0 ? 0.24 : t === 1 ? 0.05 : Math.max(0.08, 1.14 * baseTuck * upperTaper);
    const sway = Math.sin(t * Math.PI * 1.15 + ph2) * 0.06 * Math.sin(t * Math.PI);
    pts.push([leanX * (0.14 + t * 0.86) + sway, y, leanZ * (0.14 + t * 0.86) + sway * 0.7]);
    rads.push(rad);
  }
  const flute = (a, t) => {
    const env = Math.sin(clamp(t, 0.02, 0.98) * Math.PI);
    return 1 + env * (0.12 * Math.cos(a * 5 + t * 3.8 + ph1) + 0.06 * Math.sin(a * 3 - t * 5.2 + ph2));
  };
  addTube(solid, pts, rads, 12, 'needles', cypCol, 1.35, false, true, flute);

  // 4 slender tightly-hugged ascending bough-plumes giving organic cypress clefts
  for (let b = 0; b < 4; b++) {
    const t0 = lerp(0.10, 0.44, b / 3), t1 = Math.min(0.86, t0 + 0.34);
    const ang = b * 1.72 + ph1;
    const bPts = [], bRads = [];
    for (let j = 0; j <= 6; j++) {
      const f = j / 6, tt = lerp(t0, t1, f);
      const idx = Math.min(rings - 1, Math.floor(tt * rings));
      const pBase = pts[idx], rBase = rads[idx];
      const off = rBase * 0.44 * Math.sin(f * Math.PI);
      bPts.push([pBase[0] + Math.cos(ang) * off, lerp(yStart, yEnd, tt), pBase[2] + Math.sin(ang) * off]);
      bRads.push(Math.max(0.04, rBase * 0.46 * Math.sin(clamp(f, 0.06, 0.96) * Math.PI)));
    }
    addTube(solid, bPts, bRads, 7, 'needles', cypCol, 1.25, false, true);
  }

  // Upward-hugging conifer sprig cards ('pine' tile), starting cleanly at t=0.22 so ZERO flaps dangle below the skirt!
  const nWhorls = 8;
  for (let w = 0; w < nWhorls; w++) {
    const t = lerp(0.22, 0.88, w / (nWhorls - 1));
    const idx = Math.min(rings - 1, Math.floor(t * rings));
    const pC = pts[idx], rC = rads[idx];
    const nC = t > 0.72 ? 3 : 4;
    for (let k = 0; k < nC; k++) {
      const a = (k / nC) * 6.283 + w * 0.95 + (r() - 0.5) * 0.25;
      const ca = Math.cos(a), sa = Math.sin(a);
      const pos = [pC[0] + ca * (rC * 0.94), pC[1], pC[2] + sa * (rC * 0.94)];
      const right = [-sa, (r() - 0.5) * 0.10, ca];
      const up = norm([-ca * 0.18, 0.98, -sa * 0.18]);
      const nrm = norm([ca * 0.85, 0.45, sa * 0.85]);
      const cw = clamp(rC * 0.68, 0.34, 0.66) * (0.9 + r() * 0.2);
      const ch = clamp(1.20 + (1 - t) * 0.52, 1.05, 1.65) * (0.9 + r() * 0.2);
      const shade = lerp(0.64, 1.06, Math.pow(t, 0.75)) * (0.92 + r() * 0.16);
      addCard(cards, pos, cw, ch, norm(right), up, nrm, 'pine', [0.80 * shade, 0.94 * shade, 0.74 * shade, 1]);
    }
  }
  const apex = pts[rings];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + r() * 0.3;
    addCard(cards, [apex[0], apex[1] - 0.18, apex[2]], 0.42, 1.15, [Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [0, 0.95, 0.3], 'pine', [0.84, 0.98, 0.78, 1]);
  }
  return { solid: solid.toGeometry(), cards: cards.toGeometry() };
}

// ---------------- 5. ORCHARD HAWTHORN / APPLE (lush rounded crown, sunlit feathery rim, abundant blossom rosettes OR crisp apples!) ----------------
function buildOrchard(seed, fruiting = false) {
  const r = rng(seed), solid = new Part(), cards = new Part();
  const woodCol = (p) => { const k = lerp(0.60, 0.88, clamp((p[1] + 0.3) / 2.0, 0, 1)); return [k * 0.95, k * 0.84, k * 0.72, 1]; };
  const tPts = sampleCurve([[0, -0.4, 0], [0.10, 0.75, -0.07], [-0.05, 1.55, 0.06], [0.02, 2.35, 0]], 6);
  const tRads = tPts.map((_, i) => lerp(0.34, 0.17, i / 6) + (i === 0 ? 0.06 : 0));
  addTube(solid, tPts, tRads, 7, 'bark', woodCol, 1.1, true, false, rootFlute(4, r() * 6.28, 0.22));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 6.283 + r() * 0.55;
    addCurvedBranch(solid, [
      [Math.cos(a) * 0.16, 0.30, Math.sin(a) * 0.16],
      [Math.cos(a) * 0.42, 0.06, Math.sin(a) * 0.42],
      [Math.cos(a) * 0.64, -0.28, Math.sin(a) * 0.64],
    ], 0.12, 0.045, 2, 4, 'bark', woodCol, 1.0, false);
  }
  const crownC = [0.02, 3.80, 0], ylo = 2.0, yhi = 5.9;
  const surfs = [];
  const baseGreen = fruiting ? [0.70, 0.88, 0.56] : [0.74, 0.92, 0.60];
  const leafMass = (p) => crownShade(baseGreen, p, crownC, ylo, yhi, 2.7, 0.54, 1.06);
  // Central lush rounded orchard dome
  surfs.push(addLobe(solid, [0.02, 4.05, -0.02], 1.68, 1.32, 1.65, 2, seed + 30, 0.24, 'canopy', leafMass, 1.2, crownC, 0.74));
  for (let i = 0; i < 5; i++) {
    const base = tPts[i < 2 ? 4 : 5];
    const a = (i / 5) * 6.283 + (r() - 0.5) * 0.32;
    const L = 1.22 + r() * 0.32, dy = 1.10 + r() * 0.35;
    const p1 = [base[0] + Math.cos(a) * L * 0.42, base[1] + dy * 0.62, base[2] + Math.sin(a) * L * 0.42];
    const p2 = [base[0] + Math.cos(a) * L, base[1] + dy, base[2] + Math.sin(a) * L];
    addCurvedBranch(solid, [base, p1, p2], 0.135, 0.04, 3, 5, 'bark', woodCol, 1.0, true);
    surfs.push(addLobe(solid, add(p2, [0, 0.20, 0]), 1.12 + r() * 0.18, 0.96 + r() * 0.14, 1.12 + r() * 0.18, 2, seed + 10 + i * 3, 0.24, 'canopy', leafMass, 1.2, crownC, 0.72));
  }
  surfs.push(addLobe(solid, [-0.28, 4.48, 0.24], 1.12, 0.88, 1.10, 2, seed + 36, 0.24, 'canopy', leafMass, 1.2, crownC, 0.76));

  // Sunlit outer verdant leaf cards (1.08x brighter than solid, out=0.12 like orig_oak0 -> zero dark bruises!)
  scatterCards(cards, surfs, 56, 0.98, 'leaves', (p, _n, rr) => crownShade([baseGreen[0] * 1.08, baseGreen[1] * 1.08, baseGreen[2] * 1.08], p, crownC, ylo, yhi, 2.7, 0.60, 1.10, 0.92 + rr() * 0.16), seed + 50, 0.12, 0.44, 1.0, crownC);
  // Collect outer-facing crown surface points so blossoms & apples sit clearly visible around all 360 degrees
  const outerPts = [];
  for (const s of surfs) {
    for (let vi = 0; vi < s.P.length; vi++) {
      const p = s.P[vi], n = s.N[vi];
      const rad = len(sub(p, crownC));
      if (rad > 1.38 && p[1] > 2.45) outerPts.push([p, n]);
    }
  }
  if (!fruiting) {
    // 115 charming clustered blush-pink & cream solid blossom rosettes clearly visible across the spring orchard crown!
    const count = Math.min(115, outerPts.length);
    for (let i = 0; i < count; i++) {
      const [p0, nrm] = outerPts[Math.floor(r() * outerPts.length)];
      if (nrm[1] < -0.22) continue;
      const p = add(p0, mul(nrm, 0.11));
      const isPink = r() < 0.58;
      const col = isPink
        ? [0.96, 0.68 + r() * 0.08, 0.78 + r() * 0.08, 1]
        : [0.98, 0.94 + r() * 0.04, 0.86 + r() * 0.06, 1];
      const sz = 0.082 + r() * 0.028;
      addOcta(solid, p, sz, sz * 0.86, sz, 'white', col);
      for (let f = 0; f < 2; f++) {
        const off = [(r() - 0.5) * 0.18, (r() - 0.5) * 0.14, (r() - 0.5) * 0.18];
        addOcta(solid, add(p, off), sz * 0.84, sz * 0.76, sz * 0.84, 'white', col);
      }
    }
  } else {
    // 56 crisp crimson & golden-russet orchard apples nestled visibly all around the outer crown!
    const count = Math.min(56, outerPts.length);
    for (let i = 0; i < count; i++) {
      const [p0, nrm] = outerPts[Math.floor(r() * outerPts.length)];
      if (p0[1] < 2.45 || p0[1] > 5.05) continue;
      const p = add(p0, mul(nrm, 0.12));
      const col = r() < 0.75 ? [0.88, 0.14, 0.11, 1] : [0.94, 0.74, 0.16, 1];
      const sz = 0.112 + r() * 0.02;
      addOcta(solid, p, sz, sz * 0.92, sz, 'white', col);
    }
  }
  return { solid: solid.toGeometry(), cards: cards.toGeometry() };
}

// ---------------- 6. GNARLED MOOR / SWAMP TREE (sinuous twisted bog-oak deadwood + wispy hanging moss curtains) ----------------
function buildGnarled(seed, mossy = true) {
  const r = rng(seed), solid = new Part(), cards = new Part();
  const darkCol = (p) => {
    const k = lerp(0.36, 0.60, clamp((p[1] + 0.35) / 5.5, 0, 1));
    return [k * 1.00, k * 0.93, k * 0.86, 1];
  };
  // Smoothly twisting leaning bog-oak trunk (cubic spline instead of harsh zig-zag segments)
  const tPts = sampleCurve([
    [0, -0.45, 0],
    [0.36, 1.4, -0.28],
    [-0.28, 3.1, 0.34],
    [0.24, 5.1, -0.18],
  ], 10);
  const tRads = tPts.map((_, i) => {
    const f = i / 10;
    return lerp(0.48, 0.15, Math.pow(f, 0.85)) + (f < 0.18 ? (0.18 - f) * 0.75 : 0);
  });
  addTube(solid, tPts, tRads, 7, 'bark', darkCol, 1.15, true, false, rootFlute(5, r() * 6.28, 0.32));
  // Arching clutching exposed swamp roots
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 6.283 + (r() - 0.5) * 0.45;
    addCurvedBranch(solid, [
      [Math.cos(a) * 0.22, 0.62, Math.sin(a) * 0.22],
      [Math.cos(a) * 0.74, 0.32, Math.sin(a) * 0.74],
      [Math.cos(a) * 1.28, -0.38, Math.sin(a) * 1.28],
    ], 0.19, 0.048, 4, 5, 'bark', darkCol, 1.0, false);
  }
  const mossAnchors = [];
  // 6 crooked, smoothly curving reaching limbs with forked skeletal claw-twigs
  for (let i = 0; i < 6; i++) {
    const base = tPts[i < 2 ? 5 : i < 4 ? 7 : 9];
    const a = (i / 6) * 6.283 + (r() - 0.5) * 0.42;
    const L = 2.1 + r() * 1.35, up = 1.1 + r() * 1.65;
    const p1 = [base[0] + Math.cos(a) * L * 0.42, base[1] + up * 0.52, base[2] + Math.sin(a) * L * 0.42];
    const p2 = [base[0] + Math.cos(a + 0.28) * L * 0.82, base[1] + up * 0.86, base[2] + Math.sin(a + 0.28) * L * 0.82];
    const p3 = [base[0] + Math.cos(a - 0.10) * L * 1.12, base[1] + up * 1.18, base[2] + Math.sin(a - 0.10) * L * 1.12];
    const bPts = addCurvedBranch(solid, [base, p1, p2, p3], 0.145, 0.022, 5, 5, 'bark', darkCol, 1.0, true);
    mossAnchors.push([bPts[2], a], [bPts[3], a + 0.3], [bPts[4], a - 0.2]);
    // Forked claw twigs
    for (let j = 0; j < 2; j++) {
      const origin = bPts[j === 0 ? 2 : 3];
      const fa = a + (j === 0 ? 0.68 : -0.62) + (r() - 0.5) * 0.3;
      const fl = 0.9 + r() * 0.7;
      const q1 = [origin[0] + Math.cos(fa) * fl * 0.52, origin[1] + 0.52 + r() * 0.45, origin[2] + Math.sin(fa) * fl * 0.52];
      const q2 = [origin[0] + Math.cos(fa + 0.2) * fl, origin[1] + 1.02 + r() * 0.55, origin[2] + Math.sin(fa + 0.2) * fl];
      addCurvedBranch(solid, [origin, q1, q2], 0.072, 0.015, 3, 4, 'bark', darkCol, 0.9, true);
      mossAnchors.push([q1, fa]);
    }
  }
  // Clinging bog-moss cushions along weathered limbs + sparse windswept canopy tufts (NO hanging green pickles!)
  if (mossy) {
    const bogMoss = (p) => vShade([0.50, 0.62, 0.36], p[1], 1.0, 6.8, 0.62, 1.06);
    // Clinging moss pillow pads hugging the tops of primary gnarled limbs
    for (let i = 0; i < mossAnchors.length; i += 3) {
      const [p] = mossAnchors[i];
      addClump(solid, [p[0], p[1] + 0.07, p[2]], 0.28 + r() * 0.12, 0.13 + r() * 0.05, 0.26 + r() * 0.10, seed + 50 + i, 0.22, 'canopy', bogMoss, 0.8, p);
    }
    // 3 sparse asymmetric windswept bog-oak foliage bough-tufts clinging to select upper branch ends
    const tuftSurfs = [];
    for (let i = 2; i < mossAnchors.length; i += 5) {
      const [p] = mossAnchors[i];
      if (p[1] < 4.2) continue;
      tuftSurfs.push(addLobe(solid, [p[0], p[1] + 0.12, p[2]], 0.72 + r() * 0.24, 0.44 + r() * 0.14, 0.68 + r() * 0.22, 1, seed + 90 + i, 0.28, 'canopy', bogMoss, 1.1, p, 0.68));
    }
    if (tuftSurfs.length) {
      scatterCards(cards, tuftSurfs, 18, 0.74, 'leaves', (p, _n, rr) => vShade([0.56, 0.68, 0.40], p[1], 3.5, 7.2, 0.68, 1.08, 0.90 + rr() * 0.20), seed + 120, 0.09, 0.48, 1.0);
    }
  } else {
    // Stark twisted moorland deadwood with just 3 tiny clinging lichen/leaf sprigs on high twigs
    for (let i = 0; i < mossAnchors.length; i += 5) {
      const [p, a] = mossAnchors[i];
      if (p[1] < 4.5) continue;
      const right = [-Math.sin(a), 0, Math.cos(a)];
      addCard(cards, add(p, [0, 0.08, 0]), 0.62, 0.60, right, [0, 1, 0], norm([Math.cos(a), 0.7, Math.sin(a)]), 'leaves', [0.58, 0.66, 0.42, 1]);
    }
  }
  return { solid: solid.toGeometry(), cards: cards.toGeometry() };
}

// ================ 7 NEW SHRUBBERY & UNDERGROWTH VARIETIES ================

// 1. GORSE: Prickly golden-flowering moorland shrub (~1.15m tall)
function buildGorse(seed) {
  const r = rng(seed), solid = new Part(), cards = new Part();
  const surfs = [];
  const olive = (p) => vShade([0.62, 0.72, 0.42], p[1], -0.05, 1.25, 0.55, 1.08);
  const clumps = [[0, 0.48, 0, 0.62, 0.52, 0.58], [0.42, 0.36, 0.24, 0.46, 0.42, 0.44], [-0.38, 0.34, -0.22, 0.48, 0.40, 0.46]];
  clumps.forEach(([x, y, z, rx, ry, rz], i) => {
    surfs.push(addClump(solid, [x, y, z], rx, ry, rz, seed + i * 7, 0.22, 'canopy', olive, 0.9, [0, 0.35, 0]));
  });
  // Bright golden-yellow gorse blossom pips studded over the crown
  for (let i = 0; i < 12; i++) {
    const s = surfs[i % surfs.length], vi = Math.floor(r() * s.P.length);
    const p = add(s.P[vi], mul(s.N[vi], 0.05));
    if (p[1] < 0.22) continue;
    const sz = 0.07 + r() * 0.04;
    addOcta(solid, p, sz, sz * 0.85, sz, 'white', [0.98, 0.80 + r() * 0.1, 0.12, 1]);
  }
  scatterCards(cards, surfs, 10, 0.58, 'flowers', (p, _n, rr) => vShade([1.32, 1.12, 0.24], p[1], 0, 1.2, 0.75, 1.12, 0.92 + rr() * 0.16), seed + 30, 0.05, 0.6);
  scatterCards(cards, surfs, 8, 0.62, 'bushleaf', (p, _n, rr) => vShade([0.74, 0.84, 0.46], p[1], 0, 1.2, 0.62, 1.08, 0.92 + rr() * 0.16), seed + 40, 0.04, 0.55);
  return { solid: solid.toGeometry(), cards: cards.toGeometry() };
}

// 2. HEATHER: Low spreading purple-lilac moorland cushion (~0.55m tall, ~1.45m wide)
function buildHeather(seed) {
  const r = rng(seed), solid = new Part(), cards = new Part();
  const surfs = [];
  const baseCol = (p) => vShade([0.62, 0.66, 0.52], p[1], -0.05, 0.6, 0.6, 1.05);
  const mounds = [[0, 0.20, 0, 0.56, 0.24, 0.52], [0.42, 0.16, 0.22, 0.42, 0.20, 0.38], [-0.38, 0.15, -0.25, 0.44, 0.19, 0.40]];
  mounds.forEach(([x, y, z, rx, ry, rz], i) => {
    surfs.push(addClump(solid, [x, y, z], rx, ry, rz, seed + i * 9, 0.16, 'canopy', baseCol, 0.85, [0, 0.1, 0]));
  });
  const purples = [[1.12, 0.62, 1.28], [0.96, 0.50, 1.18], [1.20, 0.76, 1.32]];
  // Tiny purple heather bloom pips so the cushion reads unmistakably violet-lilac from a distance
  for (let i = 0; i < 10; i++) {
    const s = surfs[i % surfs.length], vi = Math.floor(r() * s.P.length);
    const p = add(s.P[vi], mul(s.N[vi], 0.04));
    if (p[1] < 0.12) continue;
    const sz = 0.06 + r() * 0.035;
    addOcta(solid, p, sz * 0.75, sz * 1.25, sz * 0.75, 'white', [0.68 + r() * 0.14, 0.36 + r() * 0.14, 0.74 + r() * 0.14, 1]);
  }
  scatterCards(cards, surfs, 16, 0.48, 'flowers', (p, _n, rr) => vShade(purples[Math.floor(rr() * purples.length)], p[1], 0, 0.6, 0.76, 1.12, 0.92 + rr() * 0.16), seed + 35, 0.05, 0.48);
  scatterCards(cards, surfs, 6, 0.50, 'bushleaf', (p, _n, rr) => vShade([0.78, 0.66, 0.84], p[1], 0, 0.6, 0.68, 1.05, 0.92 + rr() * 0.16), seed + 45, 0.03, 0.5);
  return { solid: solid.toGeometry(), cards: cards.toGeometry() };
}

// 3. BRAMBLE: Tangled thorny woodland thicket (~1.2m tall, ~1.8m wide)
function buildBramble(seed) {
  const r = rng(seed), solid = new Part(), cards = new Part();
  const caneCol = (p) => { const k = lerp(0.45, 0.62, clamp(p[1] / 1.1, 0, 1)); return [k * 1.05, k * 0.82, k * 0.70, 1]; };
  const anchors = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 6.283 + (r() - 0.5) * 0.45;
    const L = 0.82 + r() * 0.32, h = 0.78 + r() * 0.38;
    const cx = Math.cos(a), cz = Math.sin(a), sx = -cz, sz = cx;
    const bend = (r() - 0.5) * 0.35;
    const pts = [
      [cx * 0.1, -0.05, cz * 0.1],
      [cx * L * 0.32 + sx * bend * 0.5, h * 0.82, cz * L * 0.32 + sz * bend * 0.5],
      [cx * L * 0.68 + sx * bend, h, cz * L * 0.68 + sz * bend],
      [cx * L * 0.96 + sx * bend * 0.7, h * 0.52, cz * L * 0.96 + sz * bend * 0.7],
      [cx * L * 1.08 + sx * bend * 0.4, 0.05, cz * L * 1.08 + sz * bend * 0.4],
    ];
    addTube(solid, pts, [0.045, 0.038, 0.032, 0.025, 0.016], 4, 'bark', caneCol, 0.6, true);
    anchors.push([pts[1], a], [pts[2], a], [pts[3], a]);
    if (i < 4) {
      // Blackberry clusters along the upper arch
      const bp = add(pts[2], [0, 0.05, 0]);
      addOcta(solid, bp, 0.045, 0.055, 0.045, 'white', [0.16, 0.10, 0.22, 1]);
      addOcta(solid, add(pts[1], [sx * 0.08, 0.04, sz * 0.08]), 0.04, 0.048, 0.04, 'white', [0.18, 0.11, 0.24, 1]);
    }
  }
  // Draped deep-green and russet thorny foliage cards along the arching canes
  for (let i = 0; i < anchors.length; i++) {
    const [p, a] = anchors[i];
    const russet = r() < 0.35;
    const base = russet ? [0.98, 0.62, 0.40] : [0.64, 0.78, 0.52];
    const th = a + (r() - 0.5) * 1.4;
    const right = [Math.cos(th), (r() - 0.5) * 0.3, Math.sin(th)];
    const nrm = norm([Math.cos(a) * 0.5, 0.85, Math.sin(a) * 0.5]);
    const up = norm(cross(nrm, right));
    addCard(cards, p, 0.68 + r() * 0.26, 0.62 + r() * 0.24, norm(right), up, nrm, 'bushleaf', vShade(base, p[1], 0, 1.15, 0.62, 1.08, 0.92 + r() * 0.16));
  }
  return { solid: solid.toGeometry(), cards: cards.toGeometry() };
}

// 4. FERNCLUSTER: Lush 3D woodland fern rosette (~0.9m tall, ~1.55m wide, curved 2-segment arching fronds)
function buildFernCluster(seed) {
  const r = rng(seed), cards = new Part();
  const tl = tileOf('fern');
  const addFrond = (a, L, hPeak, dropTip, w, tint) => {
    const cx = Math.cos(a), cz = Math.sin(a), rx = -cz, rz = cx;
    const p0 = [cx * 0.06, 0.02, cz * 0.06];
    const p1 = [cx * L * 0.52, hPeak, cz * L * 0.52];
    const p2 = [cx * L, hPeak - dropTip, cz * L];
    const n0 = norm([cx * 0.2, 0.98, cz * 0.2]);
    const n1 = norm([cx * 0.35, 0.93, cz * 0.35]);
    const n2 = norm([cx * 0.55, 0.83, cz * 0.55]);
    const c0 = [tint[0] * 0.68, tint[1] * 0.72, tint[2] * 0.62, 1];
    const c1 = [tint[0] * 0.96, tint[1] * 1.0, tint[2] * 0.92, 1];
    const c2 = [tint[0] * 1.04, tint[1] * 1.08, tint[2] * 0.96, 1];
    const hw0 = w * 0.38, hw1 = w * 0.52, hw2 = w * 0.30;
    const v0 = cards.vert([p0[0] - rx * hw0, p0[1], p0[2] - rz * hw0], n0, [0, 0], c0, tl);
    const v1 = cards.vert([p0[0] + rx * hw0, p0[1], p0[2] + rz * hw0], n0, [1, 0], c0, tl);
    const v2 = cards.vert([p1[0] + rx * hw1, p1[1], p1[2] + rz * hw1], n1, [1, 0.55], c1, tl);
    const v3 = cards.vert([p1[0] - rx * hw1, p1[1], p1[2] - rz * hw1], n1, [0, 0.55], c1, tl);
    const v4 = cards.vert([p2[0] + rx * hw2, p2[1], p2[2] + rz * hw2], n2, [1, 1], c2, tl);
    const v5 = cards.vert([p2[0] - rx * hw2, p2[1], p2[2] - rz * hw2], n2, [0, 1], c2, tl);
    cards.quad(v0, v1, v2, v3);
    cards.quad(v3, v2, v4, v5);
  };
  // 8 outer gracefully arching fronds
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 6.283 + (r() - 0.5) * 0.35;
    addFrond(a, 0.72 + r() * 0.25, 0.42 + r() * 0.22, 0.16 + r() * 0.14, 0.44 + r() * 0.14, [0.80 + r() * 0.12, 0.96 + r() * 0.08, 0.64 + r() * 0.1]);
  }
  // 4 inner taller upright young fronds
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 6.283 + 0.4 + (r() - 0.5) * 0.35;
    addFrond(a, 0.46 + r() * 0.16, 0.66 + r() * 0.22, 0.06 + r() * 0.08, 0.36 + r() * 0.1, [0.88, 1.05, 0.70]);
  }
  return { cards: cards.toGeometry() };
}

// 5. CATTAIL: Waterside/marsh cattail stalks & tall reed clump (~1.55m tall)
function buildCattail(seed) {
  const r = rng(seed), solid = new Part(), cards = new Part();
  const stalkCol = [0.56, 0.64, 0.36, 1];
  const headCol = [0.42, 0.26, 0.16, 1];
  // 6 cattail stalks with distinct dark-brown cylindrical seed heads
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.283 + r() * 0.5;
    const rr = 0.08 + r() * 0.26;
    const bx = Math.cos(a) * rr, bz = Math.sin(a) * rr;
    const lean = 0.08 + r() * 0.16, H = 1.15 + r() * 0.42;
    const tx = bx + Math.cos(a) * lean, tz = bz + Math.sin(a) * lean;
    addTube(solid, [[bx, -0.05, bz], [tx, H, tz]], [0.018, 0.012], 4, 'bark', stalkCol, 0.6, true);
    // Plump velvety cattail head sitting near top of stalk
    const h0 = H - 0.34, h1 = H - 0.09;
    const mx0 = lerp(bx, tx, h0 / H), mz0 = lerp(bz, tz, h0 / H);
    const mx1 = lerp(bx, tx, h1 / H), mz1 = lerp(bz, tz, h1 / H);
    addTube(solid, [[mx0, h0, mz0], [mx1, h1, mz1]], [0.042, 0.040], 5, 'darkwood', headCol, 0.5, true, true);
  }
  // 10 tall slender green-gold reed blade cards fanning around the clump
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * 6.283 + r() * 0.4;
    const rr = 0.08 + r() * 0.24, H = 1.05 + r() * 0.55;
    const lean = 0.14 + r() * 0.18;
    const c = [Math.cos(a) * (rr + lean * 0.5), H * 0.48, Math.sin(a) * (rr + lean * 0.5)];
    const twist = a + Math.PI * 0.5 + (r() - 0.5) * 0.7;
    const right = [Math.cos(twist), 0, Math.sin(twist)];
    const up = norm([Math.cos(a) * lean, H, Math.sin(a) * lean]);
    const nrm = norm([Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6]);
    addCard(cards, c, 0.46 + r() * 0.22, H, right, up, nrm, 'reeds', [0.84 + r() * 0.12, 0.94 + r() * 0.08, 0.58 + r() * 0.1, 1]);
  }
  return { solid: solid.toGeometry(), cards: cards.toGeometry() };
}

// 6. HEDGEROW: Sculpted lush emerald boxwood/garden shrub (~1.2m tall, ~1.55m wide)
function buildHedgerow(seed) {
  const r = rng(seed), solid = new Part(), cards = new Part();
  const surfs = [];
  const emerald = (p) => vShade([0.56, 0.88, 0.54], p[1], -0.05, 1.3, 0.52, 1.08);
  const clumps = [[0, 0.56, 0, 0.64, 0.62, 0.62], [0.44, 0.46, 0.12, 0.48, 0.50, 0.48], [-0.42, 0.48, -0.14, 0.50, 0.52, 0.48]];
  clumps.forEach(([x, y, z, rx, ry, rz], i) => {
    surfs.push(addClump(solid, [x, y, z], rx, ry, rz, seed + i * 11, 0.11, 'canopy', emerald, 0.95, [0, 0.45, 0]));
  });
  scatterCards(cards, surfs, 20, 0.56, 'bushleaf', (p, _n, rr) => vShade([0.62, 0.94, 0.58], p[1], 0, 1.25, 0.6, 1.08, 0.92 + rr() * 0.16), seed + 30, 0.04, 0.45);
  return { solid: solid.toGeometry(), cards: cards.toGeometry() };
}

// 7. MOSSLOG: Moss-draped fallen forest log with bracket-mushroom shelves (~2.2m long, ~0.48m high)
function buildMossLog(seed) {
  const r = rng(seed), solid = new Part(), cards = new Part();
  const logCol = (p) => { const k = lerp(0.55, 0.78, clamp((p[1] + 0.05) / 0.45, 0, 1)); return [k * 0.96, k * 0.88, k * 0.78, 1]; };
  const logPts = [[-1.08, 0.15, 0.06], [-0.36, 0.18, -0.04], [0.38, 0.17, -0.03], [1.08, 0.13, 0.08]];
  addTube(solid, logPts, [0.24, 0.22, 0.20, 0.17], 7, 'bark', logCol, 0.95, true, true);
  // Broken stub branch jutting off the side
  addTube(solid, [[-0.25, 0.24, -0.04], [-0.12, 0.44, -0.34]], [0.09, 0.055], 5, 'bark', logCol, 0.8, true);
  // Lumpy green moss blanket pillows draped along the top of the log
  const mossCol = (p) => vShade([0.62, 0.88, 0.48], p[1], 0.1, 0.52, 0.68, 1.08);
  addClump(solid, [-0.45, 0.34, -0.02], 0.44, 0.14, 0.22, seed + 5, 0.18, 'canopy', mossCol, 0.7, [-0.45, 0.18, -0.02]);
  addClump(solid, [0.35, 0.32, 0.0], 0.48, 0.13, 0.21, seed + 12, 0.18, 'canopy', mossCol, 0.7, [0.35, 0.18, 0.0]);
  // 4 pale cream bracket-mushroom shelves jutting horizontally from the damp bark
  for (let i = 0; i < 4; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const x = lerp(-0.68, 0.68, i / 3) + (r() - 0.5) * 0.12;
    const y = 0.18 + r() * 0.14;
    const z = side * 0.22;
    const sz = 0.085 + r() * 0.04;
    addOcta(solid, [x, y, z], sz * 1.15, sz * 0.28, sz * 0.95, 'white', [0.92, 0.87, 0.72, 1]);
  }
  // 4 small fern/bushleaf tufts sprouting beside the log
  for (let i = 0; i < 4; i++) {
    const x = lerp(-0.85, 0.85, i / 3), side = i % 2 === 0 ? -1 : 1;
    const z = side * (0.28 + r() * 0.12);
    const a = (r() - 0.5) * 1.2;
    addCard(cards, [x, 0.24, z], 0.52, 0.48, [Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [0, 0.85, side * 0.5], i % 2 === 0 ? 'fern' : 'bushleaf', [0.76, 0.92, 0.60, 1]);
  }
  return { solid: solid.toGeometry(), cards: cards.toGeometry() };
}

// ================ EXPORT: ALL EXTRA FLORA (keeps original Blender oak0..2 & pine0..2 from models/trees.bin!) ================
export function buildExtraFlora() {
  const geo = {
    birch0: buildBirch(101, 0.96),
    birch1: buildBirch(109, 1.08),
    birch2: buildBirch(127, 1.02),
    willow0: buildWillow(203, 0.96),
    willow1: buildWillow(217, 1.08),
    autumn0: buildAutumn(307, 0),
    autumn1: buildAutumn(319, 1),
    autumn2: buildAutumn(331, 2),
    cypress0: buildCypress(401, 11.2),
    cypress1: buildCypress(419, 12.8),
    orchard0: buildOrchard(503, false),
    orchard1: buildOrchard(521, true),
    gnarled0: buildGnarled(607, true),
    gnarled1: buildGnarled(629, false),
    gorse0: buildGorse(701),
    heather0: buildHeather(719),
    bramble0: buildBramble(733),
    ferncluster0: buildFernCluster(751),
    cattail0: buildCattail(769),
    hedgerow0: buildHedgerow(787),
    mosslog0: buildMossLog(809),
  };
  const kinds = {
    birch: ['birch0', 'birch1', 'birch2'],
    willow: ['willow0', 'willow1'],
    autumn: ['autumn0', 'autumn1', 'autumn2'],
    cypress: ['cypress0', 'cypress1'],
    orchard: ['orchard0', 'orchard1'],
    gnarled: ['gnarled0', 'gnarled1'],
    gorse: ['gorse0'],
    heather: ['heather0'],
    bramble: ['bramble0'],
    ferncluster: ['ferncluster0'],
    cattail: ['cattail0'],
    hedgerow: ['hedgerow0'],
    mosslog: ['mosslog0'],
  };
  return { geo, kinds };
}

// ================ EXPORT: MATCHING FAR CROSSED-CARD IMPOSTORS ================
function farCard(part, tile, cy, w, h, nCross, col, nUp = 1.2, base = false, flipV = false) {
  const tl = tileOf(tile);
  const y0 = base ? cy : cy - h * 0.5, y1 = base ? cy + h : cy + h * 0.5;
  const nc = [0, (y0 + y1) * 0.45, 0];
  const vBot = flipV ? 0.98 : 0, vTop = flipV ? 0.16 : 1;
  for (let k = 0; k < nCross; k++) {
    const a = (k / nCross) * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
    const pts = [
      [-w * 0.5 * ca, y0, w * 0.5 * sa, 0, vBot],
      [w * 0.5 * ca, y0, -w * 0.5 * sa, 1, vBot],
      [w * 0.5 * ca, y1, -w * 0.5 * sa, 1, vTop],
      [-w * 0.5 * ca, y1, w * 0.5 * sa, 0, vTop],
    ];
    const idx = pts.map(([x, y, z, u, v]) => {
      const n = norm([x - nc[0], y - nc[1] + nUp, z - nc[2]]);
      return part.vert([x, y, z], n, [u, v], col, tl);
    });
    part.quad(idx[0], idx[1], idx[2], idx[3]);
  }
}

export function floraFarGeos() {
  const mk = (fn) => { const p = new Part(); fn(p); return p.toGeometry(); };
  return {
    birchFar: mk((p) => {
      farCard(p, 'linen', 0, 0.28, 6.2, 2, [1.08, 1.18, 1.42, 1], 0, true);
      farCard(p, 'leaves', 6.4, 4.6, 4.4, 3, [0.72, 0.88, 0.42, 1], 1.5);
      farCard(p, 'leaves', 9.0, 3.2, 3.4, 3, [0.78, 0.92, 0.46, 1], 1.5);
    }),
    willowFar: mk((p) => {
      farCard(p, 'bark', 0, 0.58, 3.8, 2, [0.60, 0.55, 0.48, 1], 0, true);
      farCard(p, 'leaves', 4.6, 7.2, 5.4, 3, [0.66, 0.84, 0.42, 1], 1.2);
      farCard(p, 'leaves', 6.6, 6.8, 3.8, 3, [0.70, 0.88, 0.45, 1], 1.5);
    }),
    autumnFar: mk((p) => {
      farCard(p, 'bark', 0, 0.52, 4.6, 2, [0.72, 0.64, 0.56, 1], 0, true);
      farCard(p, 'leaves', 6.4, 6.8, 5.4, 3, [1.34, 0.72, 0.32, 1], 1.5);
      farCard(p, 'leaves', 8.5, 4.6, 3.6, 3, [1.40, 0.82, 0.34, 1], 1.5);
    }),
    cypressFar: mk((p) => {
      farCard(p, 'bark', 0, 0.28, 2.2, 2, [0.58, 0.52, 0.46, 1], 0, true);
      farCard(p, 'pine', 1.5, 2.35, 10.4, 3, [0.78, 0.92, 0.72, 1], 1.2, true);
    }),
    orchardFar: mk((p) => {
      farCard(p, 'bark', 0, 0.34, 2.5, 2, [0.72, 0.64, 0.56, 1], 0, true);
      farCard(p, 'leaves', 4.0, 4.5, 3.6, 3, [0.64, 0.82, 0.52, 1], 1.2);
    }),
  };
}
