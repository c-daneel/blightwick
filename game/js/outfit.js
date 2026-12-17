// Clothes built onto each body: skirts and hems lofted around the hips and thighs, padded or mail
// shells offset from the torso, belts, collars, hood capelets, boot shafts, pauldrons and knee cops.
// Every piece is fitted to the body it is worn on by sampling that body's own cross-sections.
import { BI, REG, CAPE, setOutfitBuilder } from './rig.js';
import { ITEMS } from './items.js';

const DET = { cloth: 1, quilt: 2, mail: 3, leather: 4, plate: 5, brass: 6, rope: 7, rivets: 8 };
const TORSO = new Set([BI.hips, BI.spine, BI.chest]);
const LEGS = new Set([BI.hips, BI.lTh, BI.rTh, BI.lSh, BI.rSh]);
// the seat: skin round the top of the thighs that a coat covers
const TORSO_W = new Set([BI.hips, BI.spine, BI.chest, BI.lTh, BI.rTh]);
const hash = (x) => { const s = Math.sin(x * 127.1) * 43758.5453; return s - Math.floor(s); };

class Piece {
  constructor() { this.p = []; this.u = []; this.ao = []; this.reg = []; this.det = []; this.si = []; this.sw = []; this.i = []; this.hide = new Set(); this.col = []; this.colFn = null; this.n = []; }
  // nrm: the vertex's own normal (a shell keeps its body's, so it shades smooth); left out, it comes from the faces round it
  v(p, uv, ao, reg, det, bones, nrm = null) {
    // quilting is stitched at half the scale of the other procedural surfaces
    const k = this.p.length / 3, us = det === DET.quilt ? 2 : 1; this.p.push(p[0], p[1], p[2]); this.u.push(uv[0] * us, uv[1] * us); this.ao.push(ao); this.reg.push(reg); this.det.push(det); this.col.push(this.colFn ? this.colFn(p[1]) : 0);
    this.n.push(nrm ? nrm[0] : NaN, nrm ? nrm[1] : 0, nrm ? nrm[2] : 0);
    const b = bones.slice(0, 4); while (b.length < 4) b.push([0, 0]);
    const tot = b.reduce((s, x) => s + x[1], 0) || 1;
    for (const [bi, w] of b) { this.si.push(bi); this.sw.push(w / tot); }
    return k;
  }
  out() {
    const n = this.p.length / 3, pos = new Float32Array(this.p), nrm = new Float32Array(n * 3), idx = new Uint32Array(this.i);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) { nrm[k] += nx; nrm[k + 1] += ny; nrm[k + 2] += nz; }
    }
    for (let i = 0; i < n; i++) {
      if (!Number.isNaN(this.n[i * 3])) { nrm[i * 3] = this.n[i * 3]; nrm[i * 3 + 1] = this.n[i * 3 + 1]; nrm[i * 3 + 2] = this.n[i * 3 + 2]; }
      const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1; nrm[i * 3] /= l; nrm[i * 3 + 1] /= l; nrm[i * 3 + 2] /= l;
    }
    return { n, pos, nrm, uv: new Float32Array(this.u), ao: new Float32Array(this.ao), reg: new Float32Array(this.reg), det: new Float32Array(this.det), col: new Float32Array(this.col), si: new Uint16Array(this.si), sw: new Float32Array(this.sw), index: idx };
  }
}

// ---------------- cut from the body's own skin ----------------
// A corner of a body triangle: where it is, its normal, its shade and its skin weights, and the values g of the fields that say
// where a garment reaches (each >= 0 on the garment). Triangles are clipped where a field crosses 0, so a garment's edge runs
// smooth across the triangles instead of stepping round them, and every point keeps the weights of the skin under it.
function corner(body, v, g) {
  const P = body.pos, N = body.nrm, S = body.si, W = body.sw, w8 = W instanceof Uint8Array ? 1 / 255 : 1, w = [];
  for (let q = 0; q < 4; q++) if (W[v * 4 + q] > 0) w.push([S[v * 4 + q], W[v * 4 + q] * w8]);
  return { p: [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], n: [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]], ao: body.ao[v] / 255, w, b0: S[v * 4], g };
}
function mixCorner(a, b, s) {
  const L = (x, y) => x + (y - x) * s, p = [0, 1, 2].map((k) => L(a.p[k], b.p[k])), n = [0, 1, 2].map((k) => L(a.n[k], b.n[k])), nl = Math.hypot(...n) || 1;
  const m = new Map(); for (const [bi, w] of a.w) m.set(bi, (m.get(bi) || 0) + w * (1 - s)); for (const [bi, w] of b.w) m.set(bi, (m.get(bi) || 0) + w * s);
  const w = [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
  return { p, n: n.map((x) => x / nl), ao: L(a.ao, b.ao), w, b0: s < 0.5 ? a.b0 : b.b0, g: a.g.map((x, k) => L(x, b.g[k])) };
}
// the part of a polygon where field k >= 0
function clipPoly(cs, k) {
  const out = [];
  for (let i = 0; i < cs.length; i++) {
    const a = cs[i], b = cs[(i + 1) % cs.length], ga = a.g[k], gb = b.g[k];
    if (ga >= 0) out.push(a);
    if ((ga >= 0) !== (gb >= 0)) out.push(mixCorner(a, b, ga / (ga - gb)));
  }
  return out;
}
// where field k crosses 0 in a polygon: the two ends of that stretch of the garment's edge
function edgeOf(cs, k) {
  const e = [];
  for (let i = 0; i < cs.length; i++) { const a = cs[i], b = cs[(i + 1) % cs.length], ga = a.g[k], gb = b.g[k]; if ((ga >= 0) !== (gb >= 0)) e.push(mixCorner(a, b, ga / (ga - gb))); }
  return e.length === 2 ? e : null;
}
// a polygon of corners, pushed out t along their normals (t: a number, or a function of the corner), as a fan of triangles
function emitPoly(pc, cs, t, reg, det) {
  if (cs.length < 3) return;
  const info = cs.map((c) => { const x = c.p[0], z = c.p[2], arm = c.b0 === BI.lUA || c.b0 === BI.rUA || c.b0 === BI.lFA || c.b0 === BI.rFA; const k = arm ? 0.05 : 0.16; return [arm ? Math.atan2(z, Math.abs(x) - 0.23) * k : Math.atan2(x, z) * k, k]; });
  const us = info.map((q) => q[0]), wrap = Math.max(...us) - Math.min(...us) > 0.25;
  const ids = cs.map((c, j) => {
    let u = us[j]; if (wrap && u < 0) u += Math.PI * 2 * info[j][1];
    const o = typeof t === 'function' ? t(c) : t;
    return pc.v([c.p[0] + c.n[0] * o, c.p[1] + c.n[1] * o, c.p[2] + c.n[2] * o], [u, c.p[1]], c.ao, reg, det, c.w, c.n);
  });
  for (let j = 1; j < ids.length - 1; j++) pc.i.push(ids[0], ids[j], ids[j + 1]);
}
// a strip standing on a garment's edge from a..b: from t0 out to t1 off the skin (a collar's rolled rim)
function emitRim(pc, a, b, t0, t1, reg, det) {
  const at = (c, t) => [c.p[0] + c.n[0] * t, c.p[1] + c.n[1] * t, c.p[2] + c.n[2] * t], u = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]);
  const i0 = pc.v(at(a, t0), [0, 0], a.ao * 0.8, reg, det, a.w), i1 = pc.v(at(b, t0), [u, 0], b.ao * 0.8, reg, det, b.w);
  const i2 = pc.v(at(b, t1), [u, t1 - t0], b.ao, reg, det, b.w), i3 = pc.v(at(a, t1), [0, t1 - t0], a.ao, reg, det, a.w);
  pc.i.push(i0, i1, i2, i0, i2, i3);
}

// body extents near a height, over vertices led by the given bones
function section(body, yc, bones, side = 0, dy = 0.016) {
  const P = body.pos, S = body.si; let rx = 0, zf = -1, zb = 1, cx = 0, n = 0;
  for (let i = 0; i < body.n; i++) {
    const y = P[i * 3 + 1]; if (Math.abs(y - yc) > dy || !bones.has(S[i * 4])) continue;
    const x = P[i * 3]; if (side && x * side <= 0) continue;
    rx = Math.max(rx, Math.abs(side ? x - side * Math.abs(cx || 0) : x)); zf = Math.max(zf, P[i * 3 + 2]); zb = Math.min(zb, P[i * 3 + 2]); n++;
  }
  return n ? { rx, zf, zb: -zb } : null;
}
// weights(x, y, z) for cloth over the skin: those of the skin led by the given bones nearest it, blended over a few centimetres
// round the nearest point (so neighbouring points of the cloth do not tear apart where the skin's bones change), and the cloth
// moves as that skin does
function skinNear(body, bones, r = 0.05) {
  const P = body.pos, S = body.si, W = body.sw, w8 = W instanceof Uint8Array ? 1 / 255 : 1, vs = [];
  for (let v = 0; v < body.n; v++) if (bones.has(S[v * 4])) vs.push(v);
  return (x, y, z) => {
    let bd = 1e9; const d2 = new Float32Array(vs.length);
    vs.forEach((v, k) => { const d = (P[v * 3] - x) ** 2 + (P[v * 3 + 1] - y) ** 2 + (P[v * 3 + 2] - z) ** 2; d2[k] = d; if (d < bd) bd = d; });
    const lim = (Math.sqrt(bd) + r) ** 2, m = new Map();
    vs.forEach((v, k) => {
      if (d2[k] > lim) return;
      const f = Math.exp(-(d2[k] - bd) / (r * r * 0.25));
      for (let q = 0; q < 4; q++) if (W[v * 4 + q] > 0) m.set(S[v * 4 + q], (m.get(S[v * 4 + q]) || 0) + W[v * 4 + q] * w8 * f);
    });
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  };
}
// the outline that cloth stretched round the body takes at height yc: the convex hull of the body's points there
// (mirrored, so both sides match), as a radius at each of seg+1 angles (0 = straight ahead) about (0, cz)
function hullRing(body, yc, bones, seg, cz = null, dy = 0.022) {
  const P = body.pos, S = body.si, pts = [];
  for (let i = 0; i < body.n; i++) {
    const y = P[i * 3 + 1]; if (Math.abs(y - yc) > dy || !bones.has(S[i * 4])) continue;
    const x = Math.abs(P[i * 3]), z = P[i * 3 + 2]; pts.push([x, z], [-x, z]);
  }
  if (pts.length < 12) return null;
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const H = lo.slice(0, -1).concat(up.slice(0, -1));
  if (cz === null) { let a = 1, b = -1; for (const p of H) { a = Math.min(a, p[1]); b = Math.max(b, p[1]); } cz = (a + b) / 2; }
  const rad = new Float32Array(seg + 1);
  for (let i = 0; i <= seg; i++) {
    const th = i / seg * Math.PI * 2, dx = Math.sin(th), dz = Math.cos(th); let best = 0;
    for (let k = 0; k < H.length; k++) {
      const A = H[k], B = H[(k + 1) % H.length], ex = B[0] - A[0], ez = B[1] - A[1], den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const ax = A[0], az = A[1] - cz, t = (ax * ez - az * ex) / den, u = (ax * dz - az * dx) / den;
      if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.max(best, t);
    }
    rad[i] = best;
  }
  return { cz, rad };
}
// a tube through rings {y, cx, rx, zf, zb}; weights(x, y, z) -> [[bone, w], ...]
function loft(pc, rings, seg, reg, det, weights, aoFn, jag = 0) {
  const base = pc.p.length / 3, rm = rings.reduce((s, r) => s + (r.rad ? r.rad[0] : (r.rx + r.zf + r.zb) / 3), 0) / rings.length;
  rings.forEach((r, j) => {
    for (let i = 0; i <= seg; i++) {
      const th = i / seg * Math.PI * 2, s = Math.sin(th), c = Math.cos(th);
      let y = r.y; if (jag && j === rings.length - 1) y += (hash(i * 1.37 + 3) - 0.5) * jag + (i % 2 ? jag * 0.3 : 0);
      const x = r.rad ? r.rad[i] * s : (r.cx || 0) + r.rx * s, z = r.rad ? r.cz + r.rad[i] * c : c * (c > 0 ? r.zf : r.zb);
      pc.v([x, y, z], [th * rm, y], aoFn(y, j), reg, det, weights(x, y, z));
    }
  });
  const W = seg + 1;
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < seg; i++) {
    const a = base + j * W + i, b = a + 1, c = a + W, d = c + 1;
    pc.i.push(a, c, b, b, c, d);
  }
}

function skirt(pc, body, top, hem, o = {}) {
  // cut close to the body: tight at the waist, hanging straight from the hips, flaring towards the hem
  const off = (o.off ?? 0.02) * 0.6, flare = o.flare ?? 0.03, rings = [], SEG = 28, BONES = new Set([...LEGS, ...TORSO]);
  const n = Math.max(4, Math.round((top - hem) / 0.05));
  const c0 = hullRing(body, 0.93, BONES, SEG); const cz = c0 ? c0.cz : 0;
  let last = null;
  for (let k = 0; k <= n; k++) {
    const y = top - (top - hem) * k / n, h = hullRing(body, y, BONES, SEG, cz) || last; if (!h) continue;
    const t = k / n, f = off + flare * t * t, rad = new Float32Array(SEG + 1);
    for (let i = 0; i <= SEG; i++) rad[i] = h.rad[i] + f;
    // below the seat cloth falls; it does not follow the legs back in
    if (last && y < 1.0) for (let i = 0; i <= SEG; i++) rad[i] = Math.max(rad[i], last.rad[i] * 0.99 + (f - last.f));
    const r = { y, cz, rad, f }; rings.push(r); last = r;
  }
  const longSkirt = hem < 0.45;
  const weights = (x, y) => {
    const t = Math.min(1, Math.max(0, (0.95 - y) / 0.25));
    const wSpan = longSkirt ? 0.095 : 0.14;
    const w = Math.min(1, Math.max(0, x / wSpan * 0.5 + 0.5));
    const shMax = longSkirt ? 0.86 : 0.5;
    const sh = Math.min(shMax, Math.max(0, (0.52 - y) / 0.32) * shMax);
    if (longSkirt && sh > 0.01) {
      // below y=0.70 hip weight is 0, so all 4 skin slots smoothly blend both thighs and both shins (symmetric left & right!)
      return [[BI.lTh, w * (1 - sh)], [BI.rTh, (1 - w) * (1 - sh)], [BI.lSh, w * sh], [BI.rSh, (1 - w) * sh]];
    }
    return [[BI.hips, 1 - t], [BI.lTh, t * w * (1 - sh)], [BI.rTh, t * (1 - w) * (1 - sh)], [x > 0 ? BI.lSh : BI.rSh, t * sh]];
  };
  // the legs push the cloth aside (vertex shader capsules); full strength below the hip joints
  pc.colFn = (y) => Math.min(1, Math.max(0, (top + 0.01 - y) / 0.12));
  loft(pc, rings, 28, o.reg ?? REG.body, o.det ?? DET.cloth, weights, (y, j) => (j === 0 ? 0.7 : 0.85 + 0.15 * Math.min(1, j / 2)), o.jag || 0);
  pc.colFn = null;
  // hose painted on the hips and thighs under it takes its colour, so a thigh pushed through its top in a crouch reads as the skirt
  pc.hoseTop = Math.min(pc.hoseTop ?? 9, top - 0.08);
  // skin under the skirt is hidden so legs swinging inside cannot push through the cloth (keep tight 4 cm margin on ankle-length robes)
  const P = body.pos, S = body.si, I = body.index, lo = hem + (longSkirt ? 0.04 : 0.14), hi = top - 0.08;
  const under = (v) => { const y = P[v * 3 + 1]; return (LEGS.has(S[v * 4]) || TORSO.has(S[v * 4])) && y > lo && y < hi; };
  for (let k = 0; k < I.length; k += 3) if (under(I[k]) && under(I[k + 1]) && under(I[k + 2])) pc.hide.add(k / 3);
}
function band(pc, body, y0, y1, off, bone, bones, reg, det, aoTop = 0.9) {
  const h = hullRing(body, (y0 + y1) / 2, bones, 24, null, Math.max(0.03, (y1 - y0) / 2)); if (!h) return null;
  const rad = h.rad.map((v) => v + off), r = (y) => ({ y, cz: h.cz, rad });
  loft(pc, [r(y1), r(y0)], 24, reg, det, () => [[bone, 1]], (y, j) => (j ? aoTop : 1));
  return { zf: h.cz + h.rad[0], rx: h.rad[6] };
}
function box(pc, c, h, bone, reg, det) {
  const v = []; for (const dx of [-1, 1]) for (const dy of [-1, 1]) for (const dz of [-1, 1]) v.push(pc.v([c[0] + dx * h[0], c[1] + dy * h[1], c[2] + dz * h[2]], [dx * h[0] + dz * h[2], dy * h[1]], 1, reg, det, [[bone, 1]]));
  const q = (a, b, c2, d) => pc.i.push(v[a], v[b], v[c2], v[a], v[c2], v[d]);
  q(0, 1, 3, 2); q(4, 6, 7, 5); q(0, 4, 5, 1); q(2, 3, 7, 6); q(0, 2, 6, 4); q(1, 5, 7, 3);
}
// part of an ellipsoid (lat 0 = top); used for pauldrons and knee cops
function dome(pc, c, r, bone, reg, det, latMax = 1.75, face = null) {
  const base = pc.p.length / 3, nl = 6, ns = 14;
  for (let j = 0; j <= nl; j++) for (let i = 0; i <= ns; i++) {
    const la = j / nl * latMax, lo = i / ns * Math.PI * 2;
    let d = [Math.sin(la) * Math.sin(lo), Math.cos(la), Math.sin(la) * Math.cos(lo)];
    if (face === 'z') d = [d[0], d[2] * 0.9, d[1]];
    pc.v([c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2]], [lo * 0.06, la * 0.06], 0.75 + 0.25 * Math.cos(la * 0.5), reg, det, [[bone, 1]]);
  }
  for (let j = 0; j < nl; j++) for (let i = 0; i < ns; i++) { const a = base + j * (ns + 1) + i, b = a + 1, cc = a + ns + 1, d = cc + 1; pc.i.push(a, cc, b, b, cc, d); }
}
// the body's own skin, pushed out a little: padded, mail or leather layers that fit exactly. It covers the skin led by its bones
// (their share of each vertex's weights over half), from ylo up to yhi or, with neck on a human body, up to the neckline that the
// painted shirt keeps (rig.js neckField); its edges are cut smooth through the triangles. Skin wholly under it is dropped.
function shell(pc, body, bones, ylo, yhi, t, reg, det, neck = false) {
  const P = body.pos, S = body.si, W = body.sw, I = body.index, w8 = W instanceof Uint8Array ? 1 / 255 : 1, nk = neck && body.neck;
  const G = new Array(body.n);
  const g = (v) => {
    if (G[v]) return G[v];
    let w = 0; for (let q = 0; q < 4; q++) if (bones.has(S[v * 4 + q])) w += W[v * 4 + q] * w8;
    const y = P[v * 3 + 1], f = [w - 0.5, (y - ylo) / 0.05, (yhi - y) / 0.05]; if (nk) f.push(-nk[v]);
    return (G[v] = f);
  };
  for (let k = 0; k < I.length; k += 3) {
    const tri = [I[k], I[k + 1], I[k + 2]], gs = tri.map(g);
    const nf = gs[0].length;
    let out = false; for (let f = 0; f < nf; f++) if (gs[0][f] < 0 && gs[1][f] < 0 && gs[2][f] < 0) out = true;
    if (out) continue;   // wholly off the garment
    let cs = tri.map((v, j) => corner(body, v, gs[j]));
    if (gs.every((f) => f.every((x) => x >= 0))) pc.hide.add(k / 3);   // under the garment: the skin cannot show through it
    const full = cs;
    for (let f = 0; f < nf && cs.length >= 3; f++) cs = clipPoly(cs, f);
    emitPoly(pc, cs, t, reg, det);
    // its cut edges are closed down to the skin, so no gap under them shows
    if (cs.length >= 3 && gs.some((q) => q.some((x) => x < 0))) for (let f = 0; f < nf; f++) {
      let q = full; for (let o = 0; o < nf && q.length >= 3; o++) if (o !== f) q = clipPoly(q, o);
      const e = q.length >= 3 && edgeOf(q, f); if (e) emitRim(pc, e[0], e[1], 0.002, t, reg, det);
    }
  }
}
// a collar standing round the neck from the neckline: the skin between the neckline and the same line h higher, pushed out from
// t0 at its foot (flush with the garment under it) to t1 at its top, with a rim down to the skin along its top edge.
// Human bodies only (rig.js neckField).
function neckBand(pc, body, h, t0, t1, reg, det) {
  // lower in front, under the chin, so a head bowed in a swing does not sink into it
  const nk = body.neck, I = body.index, B = body.neckP, up = new Float32Array(body.n), hi = body.neckF(h), lo = body.neckF(h / 2);
  for (let v = 0; v < body.n; v++) { const x = B[v * 3], dz = B[v * 3 + 2] + 0.01, f = Math.max(0, dz / (Math.hypot(x, dz) || 1)) ** 2 * 0.6; up[v] = hi[v] + (lo[v] - hi[v]) * f; }
  // the underside of the chin juts out past the neckline's funnel and would read as neck: skin that follows the head
  // or sits at chin height in front is never collar
  const H = BI.head, si = body.si, sw = body.sw, w8 = sw instanceof Uint8Array ? 1 / 255 : 1;
  if (si && sw) for (let v = 0; v < body.n; v++) {
    let hw = 0; for (let k = 0; k < 4; k++) if (si[v * 4 + k] === H) hw += sw[v * 4 + k] * w8;
    if (hw > 0.35 || (B[v * 3 + 1] > 1.622 && B[v * 3 + 2] > 0.045)) up[v] = Math.max(up[v], 0.5);
  }
  const off = (c) => t0 + (t1 - t0) * Math.min(1, Math.max(0, c.g[0] / Math.max(1e-6, c.g[0] + c.g[1])));
  for (let k = 0; k < I.length; k += 3) {
    const tri = [I[k], I[k + 1], I[k + 2]];
    if (tri.every((v) => nk[v] < 0) || tri.every((v) => up[v] >= 0)) continue;
    const cs = tri.map((v) => corner(body, v, [nk[v], -up[v]]));
    emitPoly(pc, clipPoly(clipPoly(cs, 0), 1), off, reg, det);
    const top = edgeOf(clipPoly(cs, 0), 1); if (top) emitRim(pc, top[0], top[1], 0.002, t1, reg, det);
  }
}

// a partial skirt: an arc of cloth (front panel, back panel, cape) hung between two heights.
// th0..th1 are angles about the body axis (0 = straight ahead); weights follow chest, spine, hips and thighs by height
const ALLB = new Set([BI.hips, BI.spine, BI.chest, BI.lTh, BI.rTh]);
function drape(pc, body, top, hem, th0, th1, o = {}) {
  const off = o.off ?? 0.03, flare = o.flare ?? 0.04, n = Math.max(4, Math.round((top - hem) / 0.06)), rings = [];
  let last = null;
  for (let k = 0; k <= n; k++) {
    const y = top - (top - hem) * k / n, t = k / n;
    const s = section(body, y, y > 1.0 ? TORSO : LEGS, 0, 0.02) || last; if (!s) continue;
    const f = off + flare * t * t + (o.bulge || 0) * Math.sin(Math.PI * t);
    const r = { y, rx: s.rx + f, zf: s.zf + f, zb: s.zb + f };
    if (last && y < 1.0) { r.rx = Math.max(r.rx, last.rx * 0.98); r.zf = Math.max(r.zf, last.zf * 0.97); r.zb = Math.max(r.zb, last.zb * 0.97); }
    rings.push(r); last = r;
  }
  const legsFollow = o.legs ?? 1;
  const weights = (x, y) => {
    if (y > 1.32) return [[BI.chest, 1]];
    if (y > 1.06) { const k = (y - 1.06) / 0.26; return [[BI.chest, k], [BI.spine, 1 - k]]; }
    if (y > 0.98) return [[BI.spine, (y - 0.98) / 0.08], [BI.hips, 1 - (y - 0.98) / 0.08]];
    const t = Math.min(1, Math.max(0, (0.98 - y) / 0.3)) * legsFollow, w = Math.min(1, Math.max(0, x / 0.14 * 0.5 + 0.5));
    return [[BI.hips, 1 - t], [BI.lTh, t * w], [BI.rTh, t * (1 - w)]];
  };
  const seg = o.seg || 14, base = pc.p.length / 3, jag = o.jag || 0;
  pc.colFn = (y) => Math.min(1, Math.max(0, (1.0 - y) / 0.12));
  rings.forEach((r, j) => {
    for (let i = 0; i <= seg; i++) {
      const th = th0 + (th1 - th0) * i / seg, sn = Math.sin(th), c = Math.cos(th);
      let y = r.y; if (jag && j === rings.length - 1) y += (hash(i * 1.37 + 3 + th0) - 0.5) * jag;
      const x = r.rx * sn, z = c * (c > 0 ? r.zf : r.zb);
      pc.v([x, y, z], [th * 0.2, y], j === 0 ? 0.75 : 0.92, o.reg ?? REG.body, o.det ?? DET.cloth, weights(x, y));
    }
  });
  pc.colFn = null;
  const W = seg + 1;
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < seg; i++) { const a = base + j * W + i, b = a + 1, c = a + W, d = c + 1; pc.i.push(a, c, b, b, c, d); }
}
// ---------------- cloaks ----------------
// A cloak (eq.cloak) is a cape: a wide panel of cloth, as wide as the shoulders all the way down and a little wider at the hem,
// hung from the tops of the shoulders and the back of the neck, under a slim collar (a band, wolf fur, a thrown-back hood or a
// gold border) and a clasp at the throat. The panel is two layers (the lining darker) with closed edges. It is skinned to a grid of
// cape bones (rig.js CAPE) whose top row rides the chest and whose lower rows cape.js moves as cloth every frame, so it flows,
// and it stays one piece of the outfit: no extra draw call. It is cut over whatever else is worn (a top's padding and collar, a
// hood's cape, a tabard, a skirt's flare) and under any bag, which sits on it (cloakStandoff).
// hem: its height behind; flare: how much wider than the shoulders it is at the hem; collar: band | fur | cowl | trim;
// clasp: iron | brass; det: the cloth's surface; trim: a border in the second colour
export const CLOAKS = {
  woolcloak: { hem: 0.42, flare: 0.14, collar: 'band', clasp: 'iron' },
  wrapcloak: { hem: 0.34, flare: 0.24, wMul: 1.16, collar: 'wrap', clasp: 'iron', wrap: true },
  oilcloak: { hem: 0.4, flare: 0.08, collar: 'band', clasp: 'iron', det: DET.leather },
  hoodedcloak: { hem: 0.25, flare: 0.2, collar: 'cowl', clasp: 'iron' },
  furcloak: { hem: 0.33, flare: 0.16, collar: 'fur', clasp: 'brass' },
  noblecloak: { hem: 0.2, flare: 0.22, collar: 'trim', clasp: 'brass', trim: true },
  silkcloak: { hem: 0.22, flare: 0.24, collar: 'trim', clasp: 'iron', trim: true },
};
// the dead used to wear eq.back = { t: 'cloak' }; the ragged cloak is gone (an old one is worn as a travelling cloak)
const cloakOf = (eq) => { const t = eq.cloak?.t || (eq.back?.t === 'cloak' ? 'woolcloak' : null); return t && !CLOAKS[t] ? 'woolcloak' : t; };
const ckLerp = (tab, y) => { if (y >= tab[0][0]) return tab[0][1]; for (let k = 1; k < tab.length; k++) if (y >= tab[k][0]) { const [y0, a] = tab[k - 1], [y1, b] = tab[k]; return b + (a - b) * (y - y1) / (y0 - y1); } return tab[tab.length - 1][1]; };
const ckStep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// the skirts of tops as skirt() cuts them: [hem, flare, offset]
const CK_SKIRT = { ragtunic: [0.78, 0.02, 0.012], tunic: [0.72, 0.03, 0.012], robe: [0.14, 0.115, 0.02], gambeson: [0.6, 0.03, 0.017], jerkin: [0.82, 0.03, 0.013], mail: [0.62, 0.03, 0.014], brigandine: [0.66, 0.03, 0.018], chainshirt: [0.74, 0.03, 0.013], lightplate: [0.72, 0.03, 0.018], heavyplate: [0.64, 0.035, 0.022], chitinplate: [0.68, 0.032, 0.018], deepplate: [0.62, 0.036, 0.023] };
// how far a cloak stands off the skin at height y, over what is worn under it (before its own flare)
function cloakPad(eq, y) {
  const bt = eq.body?.t, ov = eq.over?.t;
  let p = y > 1.57 ? 0.013 : y > 1.5 ? 0.03 - (y - 1.5) / 0.07 * 0.017 : 0.03;
  // a top's shell fades out cleanly at the neck so the collar stays snug around the throat
  const neckFade = ckStep(1.615, 1.545, y);
  if (y > 0.98) p += ({ gambeson: 0.016, mail: 0.012, chainshirt: 0.011, jerkin: 0.01, brigandine: 0.018, lightplate: 0.018, heavyplate: 0.023, chitinplate: 0.019, deepplate: 0.024, robe: 0.004 }[bt] || 0) * neckFade;
  if (y > 1.52 && y < 1.6) p += ({ gambeson: 0.006, mail: 0.005, chainshirt: 0.005, jerkin: 0.004, brigandine: 0.004, lightplate: 0.005, heavyplate: 0.007, chitinplate: 0.006, deepplate: 0.008, robe: 0.004 }[bt] || 0);
  // a skirt below the belt
  const sk = CK_SKIRT[bt]; if (sk && y < 1.04) { const t = Math.min(1, (1.03 - y) / (1.03 - sk[0])); p += sk[2] + sk[1] * t * t + 0.008; }
  // a hood's cape over the shoulders (only built when no cloak is worn; with a cloak, cloakMantle covers the shoulders cleanly!)
  if (eq.head?.t === 'hood' && !cloakOf(eq)) p += ckLerp([[1.62, 0.004], [1.535, 0.011], [1.41, 0.012], [1.34, 0]], y);
  if (ov === 'tabard' || ov === 'surcoat') { const hem = ov === 'surcoat' ? 0.42 : 0.6, t = Math.min(1, Math.max(0, (1.5 - y) / (1.5 - hem))); p += 0.028 + 0.045 * t * t; }
  return p;
}
// outer-shoulder armor clearance (brigandine / plate pauldrons / surcoat shoulders): applies ONLY on the sides (sin^2.5), never at the throat or front chest
function pauldronPad(eq, y, th) {
  const bt = eq.body?.t, ov = eq.over?.t;
  const side = Math.pow(Math.abs(Math.sin(th)), 2.5);
  let p = 0;
  if (bt === 'brigandine' || bt === 'lightplate' || bt === 'chitinplate') p += ckLerp([[1.575, 0], [1.535, 0.034], [1.475, 0.044], [1.4, 0.022], [1.35, 0]], y) * side;
  if (bt === 'heavyplate' || bt === 'deepplate') p += ckLerp([[1.585, 0], [1.54, 0.044], [1.475, 0.056], [1.39, 0.028], [1.34, 0]], y) * side;
  if (ov === 'surcoat') p += ckLerp([[1.56, 0], [1.5, 0.02], [1.44, 0]], y) * side;
  return p;
}
// how far a worn cloak stands off the back at the shoulder blades (a bag sits on it): 0 with none
export function cloakStandoff(eq) { return cloakOf(eq) ? cloakPad(eq, 1.36) + 2 * CAPE_T + 0.004 : 0; }
// how far the clothes under it stand off the back there (a bag's straps lie on them)
export function garmentPad(eq) { return Math.max(0, cloakPad({ ...eq, cloak: null, back: null }, 1.45) - 0.03); }
export const CAPE_T = 0.007;   // half the cape's thickness
// skin-conforming cloak shoulder mantle: cut directly from the body's own triangles (like shell/neckBand) so it shares
// the exact bone weights of the shirt underneath and NEVER clips through shoulders or raised arms on any body build/sex
function cloakMantle(pc, body, C, eq) {
  const P = body.pos, B = body.neckP || P, S = body.si, W = body.sw, I = body.index;
  const w8 = W instanceof Uint8Array ? 1 / 255 : 1, nk = body.neck;
  const MANT = new Set([BI.chest, BI.spine, BI.lUA, BI.rUA]);
  const bt = eq.body?.t;
  const hasCollar = ['gambeson', 'mail', 'chainshirt', 'jerkin', 'robe', 'lightplate', 'heavyplate', 'chitinplate', 'deepplate'].includes(bt);
  const hasPauldron = ['brigandine', 'lightplate', 'heavyplate', 'chitinplate', 'deepplate'].includes(bt);
  const heavyPauldron = bt === 'heavyplate' || bt === 'deepplate';
  const shirtT = { gambeson: 0.015, mail: 0.011, chainshirt: 0.01, jerkin: 0.01, brigandine: 0.018, lightplate: 0.018, heavyplate: 0.022, chitinplate: 0.018, deepplate: 0.023, robe: 0.005, tunic: 0.004, ragtunic: 0.004 }[bt] || 0.004;
  // top neckline boundary (same chin-safe funnel as neckBand, 2.2 cm up the neck)
  let up = null;
  if (nk && body.neckF) {
    const hCol = C.collar === 'band' || C.collar === 'trim' || C.collar === 'wrap' ? 0.026 : 0.018;
    const hi = body.neckF(hCol), lo = body.neckF(hCol * 0.45);
    up = new Float32Array(body.n);
    for (let v = 0; v < body.n; v++) {
      const bx = B[v * 3], dz = B[v * 3 + 2] + 0.01, f = Math.max(0, dz / (Math.hypot(bx, dz) || 1)) ** 2 * 0.6;
      up[v] = hi[v] + (lo[v] - hi[v]) * f;
      let hw = 0; for (let q = 0; q < 4; q++) if (S[v * 4 + q] === BI.head) hw += W[v * 4 + q] * w8;
      if (hw > 0.35 || (B[v * 3 + 1] > 1.622 && B[v * 3 + 2] > 0.045)) up[v] = Math.max(up[v], 0.5);
    }
  }
  const G = new Array(body.n);
  const g = (v) => {
    if (G[v]) return G[v];
    let wm = 0; for (let q = 0; q < 4; q++) if (MANT.has(S[v * 4 + q])) wm += W[v * 4 + q] * w8;
    const bx = B[v * 3], by = B[v * 3 + 1], bz = B[v * 3 + 2];
    const dz = bz + 0.01, rr = Math.hypot(bx, dz) || 1;
    const frontK = Math.max(0, dz / rr), sideK = Math.abs(bx) / rr;
    // back drops down into the cape, outer shoulders drape neatly over the caps, front sweeps up to the throat clasp
    const yBase = 1.43 + 0.045 * sideK * sideK;
    const yFront = C.wrap ? 1.46 : 1.565;
    const yCut = yBase + (yFront - yBase) * Math.pow(frontK, 1.35);
    const fTop = up ? -up[v] : (1.61 - by) / 0.05;
    const fBot = (by - yCut) / 0.04;
    // Over armored pauldrons, tailor the mantle cleanly inboard as a gorget-collar so the steel pauldrons sit proud with zero clipping
    const armLim = hasPauldron ? (heavyPauldron ? 0.128 : 0.144) - 0.014 * frontK : 0.224;
    const fArm = (armLim - Math.abs(bx)) / 0.04;
    return (G[v] = [wm - 0.35, fTop, fBot, fArm]);
  };
  const det = C.det ?? DET.cloth;
  const regMain = REG.cloak, regRim = C.trim || C.collar === 'trim' ? REG.cloak2 : REG.cloak;
  // per-corner offset strictly outside the worn shirt and its collar
  const offAt = (c) => {
    const py = c.p[1];
    let o = shirtT + 0.013;
    if (hasCollar && py > 1.55) o += 0.008 * smoothstep(1.54, 1.59, py);
    if (eq.head?.t === 'hood') o += 0.008 * smoothstep(1.61, 1.50, py);
    return o;
  };
  for (let k = 0; k < I.length; k += 3) {
    const tri = [I[k], I[k + 1], I[k + 2]], gs = tri.map(g);
    let out = false; for (let f = 0; f < 4; f++) if (gs[0][f] < 0 && gs[1][f] < 0 && gs[2][f] < 0) out = true;
    if (out) continue;
    let cs = tri.map((v, j) => corner(body, v, gs[j]));
    const full = cs;
    for (let f = 0; f < 4 && cs.length >= 3; f++) cs = clipPoly(cs, f);
    emitPoly(pc, cs, offAt, regMain, det);
    if (cs.length >= 3 && gs.some((q) => q.some((x) => x < 0))) for (let f = 0; f < 4; f++) {
      let q = full; for (let o = 0; o < 4 && q.length >= 3; o++) if (o !== f) q = clipPoly(q, o);
      const e = q.length >= 3 && edgeOf(q, f);
      if (e) emitRim(pc, e[0], e[1], shirtT + 0.002, offAt(e[0]), f === 1 || f === 2 ? regRim : regMain, det);
    }
  }
  // locate exact throat clasp point on this body (works cleanly on both male and female proportions)
  let cy = 1.585, czClasp = -9, bestD = 1e9;
  for (let v = 0; v < body.n; v++) {
    const bx = B[v * 3], by = B[v * 3 + 1], bz = B[v * 3 + 2];
    if (bz <= 0 || Math.abs(bx) > 0.03) continue;
    const d = nk ? Math.abs(nk[v]) + Math.abs(bx) * 2 : Math.abs(by - 1.585) + Math.abs(bx) * 2;
    if (d < bestD) { bestD = d; cy = P[v * 3 + 1]; czClasp = P[v * 3 + 2]; }
  }
  return { y: cy, z: czClasp > -8 ? czClasp + shirtT + 0.015 : 0.095 };
}
function cloakGarment(pc, body, t, eq, rig) {
  const C = CLOAKS[t]; if (!C) return;
  const D = Math.PI / 180, SEG = 96;
  const NECK = new Set([BI.chest, BI.head]), MANT = new Set([BI.chest, BI.spine, BI.lUA, BI.rUA]);
  const cz = hullRing(body, 1.2, TORSO, SEG)?.cz ?? 0;
  // rings round the neck and over the shoulders, stood off what is worn there: fur, cowl and wrap flaps lie on them
  const R = [];
  for (const y of [1.605, 1.575, 1.545, 1.51, 1.47, 1.43]) {
    const h = hullRing(body, y, y > 1.59 ? NECK : MANT, SEG, cz, y > 1.59 ? 0.012 : 0.022) || R[R.length - 1]; if (!h) continue;
    const off = cloakPad(eq, y), rad = new Float32Array(SEG + 1);
    for (let i = 0; i <= SEG; i++) { const th = (i / SEG) * Math.PI * 2; rad[i] = (h.rad || h)[i] + off + pauldronPad(eq, y, th); }
    R.push({ y, rad });
  }
  if (!R.length) return;
  const radAt = (r, th) => { const f = th / (Math.PI * 2) * SEG, i = Math.max(0, Math.min(SEG - 1, Math.floor(f))), k = f - i; return r.rad[i] * (1 - k) + r.rad[i + 1] * k; };
  // the cape itself (a body made without cape bones gets only the mantle/collar)
  if (rig && rig.capeBase != null) capePanel(pc, body, rig, C, eq);
  // skin-conforming shoulder mantle + throat collar (exact body weights -> zero shirt/arm clipping!)
  const clasp = cloakMantle(pc, body, C, eq);
  // fur collar, thrown-back hood cowl, and wrapcloak front flaps
  const weights = skinNear(body, new Set([BI.chest, BI.spine, BI.lUA, BI.rUA]), 0.1);
  const top = R[0];
  const back = (th) => ckStep(70 * D, 150 * D, Math.abs(th - Math.PI) < Math.PI ? Math.PI - Math.abs(th - Math.PI) : 0);
  if (C.collar === 'fur') {
    // a roll of fur round the neck and over the tops of the shoulders, ragged at its foot
    const rows = [[1.622, 0.008, 0], [1.608, 0.024, 0.16], [1.586, 0.032, 0.38], [1.56, 0.028, 0.58], [1.535, 0.014, 0.75]].map(([y, o, k], j) => {
      const r = R.reduce((p, q) => (Math.abs(q.y - y) < Math.abs(p.y - y) ? q : p)), row = [], A = (30 + 26 * k) * D;
      for (let i = 0; i <= 28; i++) {
        const th = A + (Math.PI * 2 - 2 * A) * i / 28, rr = Math.max(radAt(top, th) * (1 - k) + radAt(r, th) * k, radAt(r, th) * 0.96) + o * (0.55 + 0.45 * back(th)) + CAPE_T * 1.5 * back(th);
        row.push([Math.sin(th) * rr, y + (j === 4 ? (hash(i * 2.3) - 0.5) * 0.022 : 0), cz + Math.cos(th) * rr, th]);
      }
      return row;
    });
    clothGrid(pc, rows, () => REG.cloak2, DET.rope, weights, (j) => (j === 0 ? 0.7 : 0.95), cz, 4, 0.05);
  } else if (C.collar === 'cowl' && eq.head?.t !== 'hood') {
    // thrown-back medieval hood: built strictly OUTSIDE the cape's exact outer surface so the cape NEVER slices through it!
    const chestW = () => [[BI.chest, 1]];
    const BP = body.pos, BS = body.si, bn = body.n;
    const ARM = new Set([BI.lUA, BI.rUA, BI.lFA, BI.rFA, BI.lHand, BI.rHand]);
    const backZ = (y) => {
      let zMin = 0;
      for (let v = 0; v < bn; v++) {
        if (ARM.has(BS[v * 4])) continue;
        if (Math.abs(BP[v * 3]) < 0.12 && Math.abs(BP[v * 3 + 1] - y) < 0.035) zMin = Math.min(zMin, BP[v * 3 + 2]);
      }
      return (zMin < -0.01 ? zMin : -0.095) - cloakPad(eq, y) - CAPE_T * 2;
    };
    // Exact outer surface Z of the cape panel at (x, y) from pc.cape.rest (bilinear across columns & rows)
    const capeOuterZ = (x, y) => {
      const cr = pc.cape?.rest;
      if (!cr) return backZ(y);
      const { NC, NR } = CAPE;
      const rowZ = (j) => {
        const ax = Math.abs(x);
        const wRow = Math.max(0.05, Math.abs(cr[(j * NC + NC - 1) * 3]));
        const u = Math.min(1, ax / wRow) * (NC - 1) * 0.5; // symmetric from center col
        const mid = (NC - 1) >> 1;
        const c0 = Math.min(NC - 2, mid + Math.floor(u)), f = u - Math.floor(u);
        const z0 = cr[(j * NC + c0) * 3 + 2], z1 = cr[(j * NC + c0 + 1) * 3 + 2];
        return z0 + (z1 - z0) * f - CAPE_T;
      };
      const mid = (NC - 1) >> 1;
      for (let j = 0; j < NR - 1; j++) {
        const yA = cr[(j * NC + mid) * 3 + 1], yB = cr[((j + 1) * NC + mid) * 3 + 1];
        if (y <= yA && y >= yB) {
          const t = (yA - y) / ((yA - yB) || 1);
          return rowZ(j) + (rowZ(j + 1) - rowZ(j)) * t;
        }
      }
      return y > cr[mid * 3 + 1] ? rowZ(0) : rowZ(NR - 1);
    };
    // Softly pleated, wide-collared medieval hood draped cleanly ON TOP OF the upper cape (y = 1.604..1.418)
    // [y, halfWidth, bulgeOut, centerYDip, ao, tuckIntoCape]
    const spec = [
      [1.604, 0.098, 0.004,  0.000, 0.68, false], // wide neck-seam collar base
      [1.588, 0.112, 0.016, -0.008, 0.58, false], // shadowed inner folded lip
      [1.564, 0.118, 0.032, -0.014, 0.90, false], // plush upper rim
      [1.520, 0.110, 0.036, -0.016, 0.94, false], // full hood drape
      [1.470, 0.084, 0.024, -0.012, 0.88, false], // tapered lower fold
      [1.432, 0.046, 0.011, -0.006, 0.78, false], // softly tapered hood tip
      [1.418, 0.030, 0.000,  0.000, 0.64, true],  // tucked underside meeting cape surface cleanly
    ];
    const NI = 14;
    const rows = spec.map(([y0, hw, bulge, yDip, _ao, tuck]) => {
      const row = [];
      for (let i = 0; i <= NI; i++) {
        const u = i / NI, e = u * 2 - 1, c = 1 - e * e;
        const x = e * hw;
        const y = y0 + yDip * c;
        // Anchor strictly outside BOTH the body back and the cape's exact outer surface at (x, y)
        const zSurf = Math.min(backZ(y), capeOuterZ(x, y));
        const fold = tuck ? 0 : 0.003 * Math.cos(e * Math.PI * 2.0) * c;
        const clear = tuck ? 0.002 : -0.008;
        const z = zSurf + clear - bulge * (0.30 + 0.70 * Math.sin(u * Math.PI)) - fold;
        row.push([x, y, z, Math.PI + e * 0.48]);
      }
      return row;
    });
    clothGrid(pc, rows, (j) => (j === 1 ? REG.cloak2 : REG.cloak), C.det ?? DET.cloth, chestW, (j) => spec[j][4], cz);
  }
  // Travelling Wrap: wide open front flaps draping from the shoulder mantle down the sides of the chest and hips
  if (C.wrap) {
    const fW = skinNear(body, new Set([BI.chest, BI.spine, BI.hips, BI.lUA, BI.rUA, BI.lTh, BI.rTh]), 0.12);
    const ys = [1.53, 1.44, 1.32, 1.18, 1.02, 0.86, 0.72];
    const FR = ys.map((y) => {
      const h = hullRing(body, y, y > 1.36 ? MANT : y > 1.0 ? TORSO : LEGS, SEG, cz, 0.02);
      const off = cloakPad(eq, y) + 0.018;
      const rad = new Float32Array(SEG + 1);
      for (let i = 0; i <= SEG; i++) rad[i] = (h ? h.rad[i] : 0.18) + off;
      return { y, rad };
    });
    for (const side of [1, -1]) {
      const grid = FR.map((r, j) => {
        const t = j / (FR.length - 1), open = (18 + 14 * t) * D, edge = (96 + 10 * t) * D, row = [];
        for (let i = 0; i <= 10; i++) {
          const u = i / 10, ang = open + (edge - open) * u;
          const th = side > 0 ? ang : Math.PI * 2 - ang;
          const rr = radAt(r, th) + 0.015 * t + 0.008 * Math.sin(u * Math.PI);
          row.push([Math.sin(th) * rr, r.y, cz + Math.cos(th) * rr, th]);
        }
        return side > 0 ? row : row.reverse();
      });
      clothGrid(pc, grid, (j, i) => (j === grid.length - 2 ? REG.cloak2 : REG.cloak), C.det ?? DET.cloth, fW, (j) => (j === 0 ? 0.85 : 0.94), cz);
    }
  }
  // the clasp at the throat
  const [rg, dt] = C.clasp === 'brass' ? [REG.brass, DET.brass] : [REG.metal, DET.plate];
  for (const s of [-1, 1]) dome(pc, [s * 0.026, clasp.y, clasp.z - 0.004], [0.017, 0.017, 0.008], BI.chest, rg, dt, 1.6, 'z');
  box(pc, [0, clasp.y, clasp.z + 0.004], [0.026, 0.004, 0.003], BI.chest, rg, dt);
}
// The cape's panel. Its rest shape is a grid of CAPE.NR rows by 3 columns of points (the cape bones): the top row on the tops of
// the shoulders and the back of the neck, the next behind the shoulder blades as wide as the shoulders, the rest evenly down to
// the hem, behind everything they hang past (shoulder blades, seat, calves) and over what is worn, widening by C.flare. The cloth
// is a finer grid through them (Catmull-Rom down, a parabola across), each vertex skinned to the four bones round it.
function capePanel(pc, body, rig, C, eq) {
  const { NC, NR } = CAPE, P = body.pos, S = body.si, n = body.n, base = rig.capeBase, hem = C.hem;
  const ARM = new Set([BI.lUA, BI.rUA, BI.lFA, BI.rFA, BI.lHand, BI.rHand, BI.head]);
  // the back's profile, per 2 cm of height: the rearmost skin within the cape's width; the shoulders' top a hand out from the neck;
  // the back of the neck; how wide the shoulders are
  const prof = new Float32Array(100);
  let yt = 0, zt = 0, W = 0.22, zn = 0;
  for (let v = 0; v < n; v++) {
    const b = S[v * 4], x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], ax = Math.abs(x);
    if (ax < 0.2 && !ARM.has(b)) { const k = Math.floor(y / 0.02); if (k >= 0 && k < 100) prof[k] = Math.min(prof[k], z); }
    if ((b === BI.chest || b === BI.lUA || b === BI.rUA) && Math.abs(ax - 0.15) < 0.025 && z > -0.09 && z < 0.07 && y > yt) { yt = y; zt = z; }
    if ((b === BI.lUA || b === BI.rUA) && y > 1.36 && y < 1.5) W = Math.max(W, ax + 0.012);
  }
  for (let v = 0; v < n; v++) { const b = S[v * 4]; if (Math.abs(P[v * 3]) < 0.04 && Math.abs(P[v * 3 + 1] - yt) < 0.02 && (b === BI.head || !ARM.has(b))) zn = Math.min(zn, P[v * 3 + 2]); }
  const k1 = Math.floor((yt - 0.07) / 0.02);
  const backAt = (y) => { let z = 0; for (let k = Math.max(0, Math.floor(y / 0.02)); k <= k1; k++) z = Math.min(z, prof[k]); return z; };
  const pad = (y) => cloakPad(eq, y);
  const wMul = C.wMul || 1, W0 = (W + (eq.body?.t === 'brigandine' ? 0.024 : 0)) * wMul;
  const y0 = yt + pad(yt) * 0.72, y1 = y0 - 0.13, ys = [y0, y1];
  for (let j = 2; j < NR; j++) ys.push(y1 + (hem - y1) * (j - 1) / (NR - 2));
  const rest = new Float32Array(NR * NC * 3), set = (j, i, x, y, z) => { const k = (j * NC + i) * 3; rest[k] = x; rest[k + 1] = y; rest[k + 2] = z; };
  // the top row lies snugly under the shoulder mantle behind the neck, sloping smoothly into the cape without boxy shoulder tabs
  const wTop = Math.min(W0 * (C.wrap ? 0.94 : 0.82), C.wrap ? W + 0.04 : W * 0.85);
  for (let i = 0; i < NC; i++) {
    const e = (2 * i) / (NC - 1) - 1, e2 = e * e;
    const yTop = y0 + 0.008 * (1 - e2) - 0.034 * e2;
    const zTop = (zn - pad(y0) * 0.82 - CAPE_T) * (1 - e2) + (zt + (C.wrap ? 0.01 : -0.008)) * e2;
    set(0, i, e * wTop, yTop, zTop);
  }
  const wrapZ = C.wrap ? 0.048 : 0.024;
  for (let j = 1; j < NR; j++) {
    const y = ys[j], t = (y1 - y) / (y1 - hem), w = W0 * (1 + C.flare * t * t), z = backAt(y) - pad(y) - CAPE_T;
    for (let i = 0; i < NC; i++) { const e = (2 * i) / (NC - 1) - 1; set(j, i, e * w, y, z + wrapZ * e * e); }
  }
  // the cloth through them: Catmull-Rom down each column, then across
  const rp = (j, i) => { const k = (Math.max(0, Math.min(NR - 1, j)) * NC + Math.max(0, Math.min(NC - 1, i))) * 3; return [rest[k], rest[k + 1], rest[k + 2]]; };
  const cat = (p0, p1, p2, p3, s) => [0, 1, 2].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * s + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * s * s + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * s * s * s));
  const down = (i, v) => { const f = v * (NR - 1), j = Math.min(NR - 2, Math.floor(f)); return cat(rp(j - 1, i), rp(j, i), rp(j + 1, i), rp(j + 2, i), f - j); };
  const at = (u, v) => { const f = u * (NC - 1), i = Math.min(NC - 2, Math.floor(f)); return cat(down(Math.max(0, i - 1), v), down(i, v), down(i + 1, v), down(Math.min(NC - 1, i + 2), v), f - i); };
  const U = (NC - 1) * 3 + 1, V = (NR - 1) * 3 + 1, G = [];
  for (let jv = 0; jv < V; jv++) { const row = []; for (let iu = 0; iu < U; iu++) row.push(at(iu / (U - 1), jv / (V - 1))); G.push(row); }
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const nz = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // its outside faces away from the body (-z at rest)
  const NRM = G.map((row, jv) => row.map((p, iu) => { let q = nz(cr(sub(row[Math.min(U - 1, iu + 1)], row[Math.max(0, iu - 1)]), sub(G[Math.min(V - 1, jv + 1)][iu], G[Math.max(0, jv - 1)][iu]))); if (q[2] > 0) q = q.map((x) => -x); return q; }));
  const wts = (iu, jv) => {
    const cu = iu / (U - 1) * (NC - 1), i0 = Math.min(NC - 2, Math.floor(cu)), fu = cu - i0, cv = jv / (V - 1) * (NR - 1), j0 = Math.min(NR - 2, Math.floor(cv)), fv = cv - j0, bi = (j, i) => base + j * NC + i;
    return [[bi(j0, i0), (1 - fu) * (1 - fv)], [bi(j0, i0 + 1), fu * (1 - fv)], [bi(j0 + 1, i0), (1 - fu) * fv], [bi(j0 + 1, i0 + 1), fu * fv]].filter((q) => q[1] > 1e-4);
  };
  const det = C.det ?? DET.cloth, ids = new Map(), L = Math.hypot(...sub(G[V - 1][(U - 1) >> 1], G[0][(U - 1) >> 1]));
  // a point of the outside (side 1) or the lining (side -1), in a region
  const V3 = (jv, iu, side, rg) => {
    const key = jv * 256 + iu + ':' + side + ':' + rg; if (ids.has(key)) return ids.get(key);
    const p = G[jv][iu], q = NRM[jv][iu], o = CAPE_T * side, nn = side > 0 ? q : q.map((x) => -x);
    const id = pc.v([p[0] + q[0] * o, p[1] + q[1] * o, p[2] + q[2] * o], [iu / (U - 1) * 0.6, jv / (V - 1) * L], side > 0 ? (jv === 0 ? 0.8 : 0.95) : 0.55, rg, det, wts(iu, jv), nn);
    ids.set(key, id); return id;
  };
  const tri = (a, b, c, want) => { const pa = pc.p.slice(a * 3, a * 3 + 3), pb = pc.p.slice(b * 3, b * 3 + 3), pcc = pc.p.slice(c * 3, c * 3 + 3); if (dot(cr(sub(pb, pa), sub(pcc, pa)), want) >= 0) pc.i.push(a, b, c); else pc.i.push(a, c, b); };
  const trim = (jv, iu) => C.trim && (iu === 0 || iu === U - 2 || jv >= V - 2);
  for (let jv = 0; jv < V - 1; jv++) for (let iu = 0; iu < U - 1; iu++) for (const side of [1, -1]) {
    const rg = trim(jv, iu) ? REG.cloak2 : side > 0 ? REG.cloak : REG.cloak3, want = NRM[jv][iu].map((x) => x * side);
    const a = V3(jv, iu, side, rg), b = V3(jv, iu + 1, side, rg), c = V3(jv + 1, iu, side, rg), d = V3(jv + 1, iu + 1, side, rg);
    tri(a, c, b, want); tri(b, c, d, want);
  }
  // the edges closed between the two layers: down each side, along the hem and along the top
  // (a strip of its own, facing out from the edge)
  const R3 = (jv, iu, side, rg, o) => { const p = G[jv][iu], q = NRM[jv][iu], t = CAPE_T * side; return pc.v([p[0] + q[0] * t, p[1] + q[1] * t, p[2] + q[2] * t], [iu / (U - 1) * 0.6 + side * 0.01, jv / (V - 1) * L], 0.75, rg, det, wts(iu, jv), o); };
  const rim = (pts, out, rg) => { for (let k = 0; k < pts.length - 1; k++) { const [j0, i0] = pts[k], [j1, i1] = pts[k + 1], o0 = out(j0, i0), o1 = out(j1, i1); const a = R3(j0, i0, 1, rg, o0), b = R3(j1, i1, 1, rg, o1), c = R3(j0, i0, -1, rg, o0), d = R3(j1, i1, -1, rg, o1); tri(a, b, c, o0); tri(b, d, c, o0); } };
  const edgeRg = C.trim ? REG.cloak2 : REG.cloak;
  const side = (iu, s) => rim(G.map((_, jv) => [jv, iu]), (jv) => nz(sub(G[jv][iu], G[jv][iu - s])), edgeRg);
  side(0, -1); side(U - 1, 1);
  rim(G[0].map((_, iu) => [V - 1, iu]), (jv, iu) => nz(sub(G[V - 1][iu], G[V - 2][iu])), edgeRg);
  rim(G[0].map((_, iu) => [0, iu]), (jv, iu) => nz(sub(G[0][iu], G[1][iu])), REG.cloak);
  pc.cape = { rest, NR, NC };
}
// a sheet of cloth from a grid of points [x, y, z, angle] (rows top down, columns round the body): shared vertices within each
// region (reg(j, i) for the quad below and after a point), normals from the grid, facing out from the body's axis at cz.
// us: stretches the cloth's u (round) coordinate, vs its v, for surfaces whose pattern runs one way (fur)
function clothGrid(pc, grid, reg, det, weights, ao, cz, us = 1, vs = 1) {
  const J = grid.length, I = grid[0].length, ids = new Map(), sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const nrm = (j, i) => {
    const r = grid[j], e = sub(r[Math.min(I - 1, i + 1)], r[Math.max(0, i - 1)]), f = sub(grid[Math.min(J - 1, j + 1)][i], grid[Math.max(0, j - 1)][i]);
    let n = [f[1] * e[2] - f[2] * e[1], f[2] * e[0] - f[0] * e[2], f[0] * e[1] - f[1] * e[0]]; const p = r[i];
    if (n[0] * p[0] + n[2] * (p[2] - cz) < 0) n = n.map((x) => -x);
    const l = Math.hypot(...n) || 1; return n.map((x) => x / l);
  };
  let u = new Float32Array(I);
  const V = (j, i, rg) => {
    const k = j * I + i + ':' + rg; if (ids.has(k)) return ids.get(k);
    const p = grid[j][i], id = pc.v([p[0], p[1], p[2]], [p[3] * 0.18 * us, p[1] * vs], ao(j), rg, det, weights(p[0], p[1], p[2]), nrm(j, i));
    ids.set(k, id); return id;
  };
  // cloth below the belt is pushed out of the legs (vertex shader capsules)
  pc.colFn = (y) => Math.min(1, Math.max(0, (1.0 - y) / 0.12));
  for (let j = 0; j < J - 1; j++) for (let i = 0; i < I - 1; i++) {
    const rg = reg(j, i), a = V(j, i, rg), b = V(j, i + 1, rg), c = V(j + 1, i, rg), d = V(j + 1, i + 1, rg);
    pc.i.push(a, c, b, b, c, d);
  }
  pc.colFn = null;
}
// over-garments only the dead wear (no inventory item): eq.over = apron | tabard | surcoat (a cloak is eq.cloak, cloakGarment)
function overGarment(pc, body, t, sh) {
  const D = Math.PI / 180;
  if (t === 'apron') { drape(pc, body, 1.36, 0.5, -62 * D, 62 * D, { reg: REG.rope, off: 0.045, flare: 0.04, jag: 0.03 }); return; }
  if (t === 'tabard' || t === 'surcoat') {
    const hem = t === 'surcoat' ? 0.42 : 0.6, o = { reg: REG.hood, off: 0.042, flare: 0.05, jag: 0.025 };
    drape(pc, body, 1.5, hem, -48 * D, 48 * D, o); drape(pc, body, 1.5, hem, 132 * D, 228 * D, o);
    if (t === 'surcoat') for (const s of [1, -1]) dome(pc, [s * (sh - 0.02), 1.5, 0], [0.07, 0.03, 0.09], BI.chest, REG.hood, DET.cloth, 1.3);
    return;
  }
  // (eq.back = cloak, as the dead once wore it, is built by cloakGarment)
}

// ---------------- footwear ----------------
// Shoes and boots built over each foot from that foot's own skin. The upper is a closed shell of rings across the foot from heel
// to toe, flat under it and rounded over it, closed over the toes in a round box; under it run a pale welt and a darker sole a touch
// wider than the upper (cut away under the arch behind a heel, on boots); round the leg a shaft rises from inside the upper to the
// opening, finished with a pale rim or a turned-down cuff. It is all skinned to the shin, which rig.js footSkin carries onto the
// foot below the ankle as it does the skin, and the skin under it is dropped, so no toes, heel or hose show through.
// top: the opening's height in front and behind; pad: the room the upper leaves round the foot; toe: how far the toe box runs on
// past the toes; sole: its thickness; heel: how far the sole is cut away under the arch; rim: the pale band round the opening, out
// standing off the shaft; strap: a pale strap over the instep
const SHOE = {
  turnshoes: { top: [0.13, 0.12], pad: 0.008, toe: 0.015, sole: 0.014, heel: 0, rim: 0.013, out: 0.003, strap: true },
  boots: { top: [0.305, 0.285], pad: 0.009, toe: 0.017, sole: 0.019, heel: 0.011, rim: 0.04, out: 0.005 },
  ridingboots: { top: [0.465, 0.43], pad: 0.009, toe: 0.018, sole: 0.019, heel: 0.012, rim: 0.05, out: 0.004 },
  sabatons: { top: [0.32, 0.295], pad: 0.011, toe: 0.022, sole: 0.019, heel: 0.012, rim: 0.035, out: 0.006, det: DET.plate },
  chitinboots: { top: [0.34, 0.31], pad: 0.01, toe: 0.02, sole: 0.018, heel: 0.011, rim: 0.038, out: 0.005, det: DET.leather },
  deepboots: { top: [0.33, 0.305], pad: 0.012, toe: 0.024, sole: 0.02, heel: 0.012, rim: 0.038, out: 0.007, det: DET.plate },
};
const DET_SOLE = 9;   // gfx.js detailF: leather, darker
const SHOE_SEG = 14;
const se = (t, n) => Math.sign(t) * Math.pow(Math.abs(t), 2 / n);
// a tube through rings of points ([x, y, z] each, every ring as long, all going round the same way), closed round; an end may be
// closed by a fan to a point (close[e]: false, or how far past its ring's middle that point stands). Normals come from the grid
// itself (smooth across the seam), facing away from the rings' middles; each face is wound to match them. wts(p): skin weights;
// ao(j): the shade of ring j.
function tube(pc, rings, reg, det, wts, ao, close = [false, false]) {
  const R = rings.length, M = rings[0].length;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const nz = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const C = rings.map((r) => [0, 1, 2].map((k) => r.reduce((s, p) => s + p[k], 0) / M));
  const N = rings.map((r, j) => r.map((p, i) => nz(cr(sub(r[(i + 1) % M], r[(i + M - 1) % M]), sub(rings[Math.min(R - 1, j + 1)][i], rings[Math.max(0, j - 1)][i])))));
  let sg = 0; rings.forEach((r, j) => r.forEach((p, i) => { sg += dot(N[j][i], sub(p, C[j])); }));
  sg = sg < 0 ? -1 : 1;
  const ids = [], pos = [], nrm = [];
  let v = 0;
  for (let j = 0; j < R; j++) {
    if (j) v += Math.hypot(...sub(C[j], C[j - 1]));
    let u = 0; const row = [];
    for (let i = 0; i <= M; i++) {
      const p = rings[j][i % M], n = N[j][i % M].map((x) => x * sg); if (i) u += Math.hypot(...sub(p, rings[j][i - 1]));
      row.push(pc.v(p, [u, v], ao(j), reg, det, wts(p), n)); pos[row[i]] = p; nrm[row[i]] = n;
    }
    ids.push(row);
  }
  const tri = (a, b, c) => { const g = cr(sub(pos[b], pos[a]), sub(pos[c], pos[a])); if (dot(g, nrm[a]) + dot(g, nrm[b]) + dot(g, nrm[c]) >= 0) pc.i.push(a, b, c); else pc.i.push(a, c, b); };
  for (let j = 0; j < R - 1; j++) for (let i = 0; i < M; i++) { const a = ids[j][i], b = ids[j][i + 1], c = ids[j + 1][i], d = ids[j + 1][i + 1]; tri(a, b, c); tri(b, d, c); }
  for (const e of [0, 1]) {
    if (close[e] === false) continue;
    const j = e ? R - 1 : 0, n = nz(sub(C[j], C[e ? R - 2 : 1])), c = C[j].map((x, k) => x + n[k] * (+close[e] || 0)), m = pc.v(c, [0, v * e], ao(j), reg, det, wts(c), n);
    pos[m] = c; nrm[m] = n;
    for (let i = 0; i < M; i++) tri(m, ids[j][i], ids[j][i + 1]);
  }
}
// the outline round one leg at height yc (the convex hull of where its skin, led by bone, crosses that height): its middle, and its
// radius about that at each of seg angles from straight behind, round through the outside of the left leg
function legHull(body, yc, bone, seg) {
  const P = body.pos, S = body.si, I = body.index, pts = [];
  for (let k = 0; k < I.length; k += 3) for (let e = 0; e < 3; e++) {
    const a = I[k + e], b = I[k + (e + 1) % 3]; if (S[a * 4] !== bone && S[b * 4] !== bone) continue;
    const ya = P[a * 3 + 1] - yc, yb = P[b * 3 + 1] - yc; if ((ya < 0) === (yb < 0)) continue;
    const t = ya / (ya - yb); pts.push([P[a * 3] + (P[b * 3] - P[a * 3]) * t, P[a * 3 + 2] + (P[b * 3 + 2] - P[a * 3 + 2]) * t]);
  }
  if (pts.length < 8) return null;
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const H = lo.slice(0, -1).concat(up.slice(0, -1));
  let x0 = 9, x1 = -9, z0 = 9, z1 = -9; for (const [x, z] of H) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, rad = new Float32Array(seg);
  for (let i = 0; i < seg; i++) {
    const th = Math.PI + i / seg * Math.PI * 2, dx = Math.sin(th), dz = Math.cos(th); let best = 0;
    for (let k = 0; k < H.length; k++) {
      const A = H[k], B = H[(k + 1) % H.length], ex = B[0] - A[0], ez = B[1] - A[1], den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const ax = A[0] - cx, az = A[1] - cz, t = (ax * ez - az * ex) / den, u = (ax * dz - az * dx) / den;
      if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.max(best, t);
    }
    rad[i] = best;
  }
  return { cx, cz, rad };
}
function footwear(pc, body, o) {
  for (const [bone, thigh, side] of [[BI.lSh, BI.lTh, 1], [BI.rSh, BI.rTh, -1]]) shoe(pc, body, o, bone, thigh, side);
}
function shoe(pc, body, o, bone, thigh, side) {
  const P = body.pos, S = body.si, I = body.index, CAP = 0.072, M = SHOE_SEG, vs = [];
  let y0 = 9, z0 = 9, z1 = -9;
  for (let v = 0; v < body.n; v++) {
    const y = P[v * 3 + 1]; if (S[v * 4] !== bone || P[v * 3] * side <= 0 || y > CAP) continue;
    vs.push(v); y0 = Math.min(y0, y); z0 = Math.min(z0, P[v * 3 + 2]); z1 = Math.max(z1, P[v * 3 + 2]);
  }
  if (vs.length < 30) return;
  const len = z1 - z0, W = [[bone, 1]], foot = () => W, pad = o.pad, yb = y0;
  // across the foot at z: its middle, half-width and height
  const slice = (z) => {
    let xl = 9, xr = -9, yt = -9;
    for (const v of vs) { if (Math.abs(P[v * 3 + 2] - z) > 0.013) continue; const x = P[v * 3]; xl = Math.min(xl, x); xr = Math.max(xr, x); yt = Math.max(yt, P[v * 3 + 1]); }
    return xl < xr ? { cx: (xl + xr) / 2, a: (xr - xl) / 2, top: yt } : null;
  };
  // stations heel to toe, closer over the toes and at the heel's breast, where the sole steps up under the arch
  const HB = 0.3, us = [0, 0.09, 0.19, 0.28, 0.4, 0.52, 0.63, 0.73, 0.81, 0.88, 0.93, 0.97, 1];
  if (o.heel) us.push(HB, HB + 0.02);
  us.sort((a, b) => a - b);
  const st = [];
  for (const u of us) { const q = slice(z0 + len * u); if (q) st.push({ u, z: z0 + len * u, ...q }); }
  if (st.length < 6) return;
  // smoothed along the foot so the toes and knuckles do not show, never much inside the skin
  const sm = st.map((q, i) => {
    const a = st[Math.max(0, i - 1)], b = st[Math.min(st.length - 1, i + 1)];
    return { ...q, a: Math.max(q.a - 0.002, (a.a + 2 * q.a + b.a) / 4), top: Math.max(Math.min(q.top, CAP) - 0.002, (Math.min(a.top, CAP) + 2 * Math.min(q.top, CAP) + Math.min(b.top, CAP)) / 4) };
  });
  // the rings of the upper, then the round ends: the toe box narrowing and lowering onto the sole, the heel narrowing upright
  // (the toe box a little lower than the toes' knuckles)
  const up = sm.map((q) => ({ z: q.z, u: q.u, cx: q.cx, a: q.a + pad, h: Math.max(0.03, (q.top + pad * 0.8 - yb) * (1 - 0.1 * smoothstep(0.7, 1, q.u))) }));
  const t0 = up[0], t1 = up[up.length - 1];
  for (const [t, fw, fh] of [[0.45, 0.88, 0.99], [0.8, 0.58, 0.95]]) up.unshift({ z: t0.z - pad * t, u: -t * pad / len, cx: t0.cx, a: t0.a * fw, h: t0.h * fh });
  for (const [t, fw, fh] of [[0.3, 0.95, 0.92], [0.6, 0.8, 0.76], [0.82, 0.57, 0.54]]) up.push({ z: t1.z + o.toe * t, u: 1 + t * o.toe / len, cx: t1.cx, a: t1.a * fw, h: t1.h * fh });
  // a cross-section: upright sides from the sole to its widest, k of the way up, and a rounded roof over that
  const ring = (q, a, ylo, yhi, nt, nb, k = 0.5, m = M) => {
    const yk = ylo + (yhi - ylo) * k, r = [];
    for (let i = 0; i < m; i++) { const th = Math.PI + i / m * Math.PI * 2, s = Math.sin(th), c = Math.cos(th); r.push(c > 0 ? [q.cx + a * se(s, nt), yk + (yhi - yk) * se(c, nt), q.z] : [q.cx + a * se(s, nb), yk + (yk - ylo) * se(c, nb), q.z]); }
    return r;
  };
  const sd = o.det ?? DET.leather;
  tube(pc, up.map((q) => ring(q, q.a, yb, yb + q.h, 2.1, 5, 0.3)), REG.feet, sd, foot, () => 0.95, [pad * 0.2, o.toe * 0.18]);
  // the welt, and under it the sole (cut away under the arch behind the heel); round ends a little past the upper's
  const ends = (rs) => { const f = rs[0], l = rs[rs.length - 1]; return [{ ...f, z: f.z - 0.004, a: f.a * 0.5 }, ...rs, { ...l, z: l.z + 0.004, a: l.a * 0.5 }]; };
  const wide = ends(up.map((q) => ({ ...q, a: q.a + 0.004 })));
  const arch = (u) => (u <= HB ? 0 : o.heel * Math.min(1, (u - HB) / 0.02) * (1 - smoothstep(0.47, 0.63, u)));
  tube(pc, wide.map((q) => ring(q, q.a - 0.001, yb - 0.001, yb + 0.006, 8, 8, 0.5, 12)), REG.cuff, DET.rope, foot, () => 0.9, [0.002, 0.002]);
  const soles = wide.map((q) => ring(q, q.a, yb - o.sole + arch(q.u), yb - 0.0005, 8, 8, 0.5, 12));
  tube(pc, soles, REG.feet, DET_SOLE, foot, () => 0.8, [0.002, 0.002]);
  if (side > 0) { pc.sole = pc.sole || []; for (const r of soles) for (const p of r) pc.sole.push(p[0], p[1], p[2]); }
  // a strap over the instep, buckled on the outside
  if (o.strap) {
    const k = up.findIndex((q) => q.u >= 0.45), q = up[k];
    if (q) {
      const bs = [-0.008, 0, 0.008].map((dz) => ring({ ...q, z: q.z + dz }, q.a + 0.0035, yb + 0.002, yb + q.h + 0.0035, 2.1, 5, 0.3));
      tube(pc, bs, REG.cuff, DET.leather, foot, () => 1, [false, false]);
      box(pc, [q.cx + side * (q.a + 0.005), yb + q.h * 0.62, q.z], [0.003, 0.007, 0.006], bone, REG.brass, DET.brass);
    }
  }
  // the shaft: round the leg, from inside the upper up to the opening (higher in front), fitted to the leg's own outline
  const [tf, tb] = o.top, tm = (tf + tb) / 2, slant = (i) => (1 + Math.cos(Math.PI + i / M * Math.PI * 2)) / 2;
  const hulls = new Map(), hull = (y) => { const k = Math.round(Math.max(y, 0.09) * 200); if (!hulls.has(k)) hulls.set(k, legHull(body, k / 200, bone, M)); return hulls.get(k); };
  // the opening fits round the widest of the leg over the rim's height
  const tops = [tb - o.rim - 0.01, (tb - o.rim + tm) / 2, tm, tf + 0.005].map(hull).filter((q) => q);
  if (tops.length < 2) return;
  const top = { cx: tops.reduce((a, q) => a + q.cx, 0) / tops.length, cz: tops.reduce((a, q) => a + q.cz, 0) / tops.length, rad: new Float32Array(M) };
  for (let i = 0; i < M; i++) { const th = Math.PI + i / M * Math.PI * 2; top.rad[i] = Math.max(...tops.map((q) => q.rad[i] + (q.cx - top.cx) * Math.sin(th) + (q.cz - top.cz) * Math.cos(th))); }
  const hs = [];
  for (let y = tb - o.rim - 0.01; y > 0.13; y -= 0.04) hs.push(y);
  for (const y of [0.12, 0.09, yb + 0.05, yb + 0.028]) if (y < tb - o.rim - 0.005) hs.push(y);
  const legW = skinNear(body, new Set([bone, thigh]), 0.04);
  const shaft = (q, y, off) => { const r = []; for (let i = 0; i < M; i++) { const th = Math.PI + i / M * Math.PI * 2, rr = q.rad[i] + off(y); r.push([q.cx + rr * Math.sin(th), typeof y === 'function' ? y(i) : y, q.cz + rr * Math.cos(th)]); } return r; };
  const tapered = (y) => pad * (y < 0.09 ? 0.4 + 0.6 * smoothstep(yb + 0.028, 0.09, y) : 1);
  const rings = [shaft(top, (i) => tb + (tf - tb) * slant(i) - o.rim + 0.004, () => pad)];
  for (const y of hs) { const q = hull(y); if (q) rings.push(shaft(q, y, tapered)); }
  tube(pc, rings, REG.feet, sd, (p) => legW(p[0], p[1], p[2]), () => 0.95, [false, false]);
  // the rim (on boots a cuff turned down over the shaft): from the leg, over the top and down outside, tucked back in at its foot
  const at = (dy) => (i) => tb + (tf - tb) * slant(i) + dy;
  tube(pc, [shaft(top, at(0.001), () => 0.003), shaft(top, at(0.004), () => pad + o.out * 0.6), shaft(top, at(-0.004), () => pad + o.out),
    shaft(top, at(-o.rim), () => pad + o.out), shaft(top, at(-o.rim - 0.004), () => pad - 0.002)], sd === DET.plate ? REG.metal : REG.cuff, sd, (p) => legW(p[0], p[1], p[2]), (j) => (j === 0 ? 0.7 : 1));
  // the skin under it all is dropped
  const hideTop = tb - 0.02, under = (v) => P[v * 3] * side > 0 && P[v * 3 + 1] < hideTop && (S[v * 4] === bone || S[v * 4] === thigh);
  for (let k = 0; k < I.length; k += 3) if (under(I[k]) && under(I[k + 1]) && under(I[k + 2])) pc.hide.add(k / 3);
}
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// skin-conforming hood shoulder capelet: cut directly from the body's own triangles (using canonical B = neckP
// and body.neckF so it hugs both male and female shoulders/neck seamlessly with exact body weights and zero floating!)
function hoodCapelet(pc, body, eq) {
  const B = body.neckP || body.pos, S = body.si, W = body.sw, I = body.index;
  const w8 = W instanceof Uint8Array ? 1 / 255 : 1, nk = body.neck;
  const MANT = new Set([BI.chest, BI.spine, BI.lUA, BI.rUA, BI.head]);
  const bt = eq.body?.t;
  const hasCollar = ['gambeson', 'mail', 'chainshirt', 'jerkin', 'robe', 'lightplate', 'heavyplate', 'chitinplate', 'deepplate'].includes(bt);
  const hasPauldron = ['brigandine', 'lightplate', 'heavyplate', 'chitinplate', 'deepplate'].includes(bt);
  const heavyPauldron = bt === 'heavyplate' || bt === 'deepplate';
  const shirtT = { gambeson: 0.015, mail: 0.011, chainshirt: 0.01, jerkin: 0.01, brigandine: 0.018, lightplate: 0.018, heavyplate: 0.022, chitinplate: 0.018, deepplate: 0.023, robe: 0.005, tunic: 0.004, ragtunic: 0.004 }[bt] || 0.004;
  // top neckline climbs snugly into the hood's lower neck collar so there is zero dark gap around the throat or nape
  let up = null;
  if (nk && body.neckF) {
    const hi = body.neckF(0.048), lo = body.neckF(0.032);
    up = new Float32Array(body.n);
    for (let v = 0; v < body.n; v++) {
      const bx = B[v * 3], dz = B[v * 3 + 2] + 0.01, f = Math.max(0, dz / (Math.hypot(bx, dz) || 1)) ** 2 * 0.7;
      up[v] = hi[v] + (lo[v] - hi[v]) * f;
      if (B[v * 3 + 1] > 1.626 && B[v * 3 + 2] > 0.035) up[v] = Math.max(up[v], 0.5);
    }
  }
  const G = new Array(body.n);
  const g = (v) => {
    if (G[v]) return G[v];
    let wm = 0; for (let q = 0; q < 4; q++) if (MANT.has(S[v * 4 + q])) wm += W[v * 4 + q] * w8;
    const bx = B[v * 3], by = B[v * 3 + 1], bz = B[v * 3 + 2];
    const dz = bz + 0.01, rr = Math.hypot(bx, dz) || 1;
    const frontK = Math.max(0, dz / rr), sideK = Math.abs(bx) / rr;
    // drapes snugly across the upper back and chest, curving gracefully over the shoulder caps without flaring into a cone
    const yBase = 1.405 + 0.055 * sideK * sideK;
    const yFront = 1.435 - 0.02 * Math.pow(frontK, 2);
    const yCut = yBase + (yFront - yBase) * Math.pow(frontK, 1.3);
    const fTop = up ? -up[v] : (1.62 - by) / 0.05;
    const fBot = (by - yCut) / 0.04;
    const armLim = hasPauldron ? (heavyPauldron ? 0.130 : 0.145) - 0.012 * frontK : 0.214;
    const fArm = (armLim - Math.abs(bx)) / 0.04;
    return (G[v] = [wm - 0.35, fTop, fBot, fArm]);
  };
  const offAt = (c) => {
    const py = c.p[1];
    let o = shirtT + 0.011;
    if (hasCollar && py > 1.54) o += 0.005 * smoothstep(1.53, 1.59, py);
    return o;
  };
  for (let k = 0; k < I.length; k += 3) {
    const tri = [I[k], I[k + 1], I[k + 2]], gs = tri.map(g);
    let out = false; for (let f = 0; f < 4; f++) if (gs[0][f] < 0 && gs[1][f] < 0 && gs[2][f] < 0) out = true;
    if (out) continue;
    let cs = tri.map((v, j) => corner(body, v, gs[j]));
    const full = cs;
    for (let f = 0; f < 4 && cs.length >= 3; f++) cs = clipPoly(cs, f);
    emitPoly(pc, cs, offAt, REG.hood, DET.cloth);
    if (cs.length >= 3 && gs.some((q) => q.some((x) => x < 0))) for (let f = 0; f < 4; f++) {
      let q = full; for (let o = 0; o < 4 && q.length >= 3; o++) if (o !== f) q = clipPoly(q, o);
      const e = q.length >= 3 && edgeOf(q, f);
      if (e) emitRim(pc, e[0], e[1], shirtT + 0.002, offAt(e[0]), REG.hood, DET.cloth);
    }
  }
}

export function outfitPieces(rig, eq, cols = {}) {
  const body = rig.body, sp = rig.spec.bones, sh = Math.abs(sp[BI.lUA][2][0]), thx = Math.abs(sp[BI.lTh][2][0]);
  // outfitPieces runs in canonical M_LAND heights before rig.js maps to male/female landmarks, so shDy is purely MALE_SHAPE.shDrop
  const shDy = (rig.look?.sex === 'f' || rig.look?.kind) ? 0 : -0.022;
  const pc = new Piece();
  const belt = (rope) => {
    const s = band(pc, body, 0.985, 1.04, 0.024, BI.hips, TORSO_W, rope ? REG.rope : REG.leather, rope ? DET.rope : DET.leather, 0.8);
    if (s && !rope) box(pc, [0, 1.012, s.zf + 0.027], [0.024, 0.02, 0.006], BI.hips, REG.brass, DET.brass);
  };
  // a top's body: on a human body up to the neckline the painted shirt keeps; on other bodies up to a height
  const top = (bones, yhi, t, det) => shell(pc, body, bones, 0.99, body.neck ? 9 : yhi, t, REG.body, det, true);
  // a collar: on a human body standing round the neck from that neckline, t0 being how far the garment under it stands off the skin
  const collar = (det, h, t0 = 0.004) => {
    if (eq.head?.t === 'hood') return;   // the hood's cape is over the neck
    if (body.neck) neckBand(pc, body, h, t0, t0 + 0.009, REG.body, det);
    else band(pc, body, 1.525, 1.525 + h, 0.016, BI.chest, new Set([BI.chest, BI.head]), REG.body, det, 1);
  };
  const bt = eq.body?.t;
  switch (bt) {
    case 'ragtunic': skirt(pc, body, 1.03, 0.78, { jag: 0.07, flare: 0.02 }); belt(true); break;
    case 'tunic': skirt(pc, body, 1.03, 0.72); belt(false); break;
    case 'robe': skirt(pc, body, 1.03, 0.14, { off: 0.034, flare: 0.115 }); belt(true); collar(DET.cloth, 0.025); break;
    case 'gambeson': top(new Set([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lFA, BI.rFA, BI.lTh, BI.rTh]), 1.6, 0.013, DET.quilt); skirt(pc, body, 1.03, 0.6, { det: DET.quilt, off: 0.028 }); collar(DET.quilt, 0.035, 0.013); belt(false); break;
    case 'jerkin': top(TORSO_W, 1.52, 0.008, DET.leather); skirt(pc, body, 1.03, 0.82, { det: DET.leather, off: 0.022 }); collar(DET.leather, 0.025, 0.008); belt(false); break;
    case 'mail': top(new Set([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lTh, BI.rTh]), 1.6, 0.009, DET.mail); skirt(pc, body, 1.03, 0.62, { det: DET.mail, off: 0.024 }); collar(DET.mail, 0.035, 0.009); belt(false); break;
    case 'chainshirt': top(new Set([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lTh, BI.rTh]), 1.6, 0.0085, DET.mail); skirt(pc, body, 1.03, 0.74, { det: DET.mail, off: 0.022 }); collar(DET.mail, 0.03, 0.0085); belt(false); break;
    case 'brigandine':
      top(TORSO_W, 1.52, 0.016, DET.rivets); skirt(pc, body, 1.03, 0.66, { det: DET.rivets, off: 0.03 }); belt(false);
      for (const s of [1, -1]) dome(pc, [s * (sh + 0.024), 1.49 + shDy, -0.004], [0.082, 0.07, 0.088], s > 0 ? BI.lUA : BI.rUA, REG.metal, DET.plate, 1.45);
      break;
    case 'lightplate':
      top(new Set([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lTh, BI.rTh]), 1.58, 0.014, DET.plate);
      skirt(pc, body, 1.03, 0.72, { det: DET.mail, off: 0.026 });
      collar(DET.plate, 0.028, 0.014);
      belt(false);
      for (const s of [1, -1]) dome(pc, [s * (sh + 0.022), 1.49 + shDy, -0.004], [0.08, 0.068, 0.084], s > 0 ? BI.lUA : BI.rUA, REG.body, DET.plate, 1.45);
      break;
    case 'heavyplate':
    case 'deepplate':
      top(new Set([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lFA, BI.rFA, BI.lTh, BI.rTh]), 1.6, 0.018, DET.plate);
      skirt(pc, body, 1.03, 0.64, { det: DET.plate, off: 0.032, flare: 0.035 });
      collar(DET.plate, 0.038, 0.018);
      belt(false);
      for (const s of [1, -1]) {
        const bUA = s > 0 ? BI.lUA : BI.rUA;
        dome(pc, [s * (sh + 0.028), 1.495 + shDy, -0.004], [0.095, 0.082, 0.098], bUA, REG.body, DET.plate, 1.5);
        dome(pc, [s * (sh + 0.040), 1.445 + shDy, -0.004], [0.072, 0.056, 0.078], bUA, REG.metal, DET.plate, 1.4);
      }
      break;
    case 'chitinplate':
      top(new Set([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lTh, BI.rTh]), 1.58, 0.015, DET.rivets);
      skirt(pc, body, 1.03, 0.68, { det: DET.leather, off: 0.028, flare: 0.032 });
      collar(DET.rivets, 0.032, 0.015);
      belt(false);
      for (const s of [1, -1]) dome(pc, [s * (sh + 0.024), 1.495 + shDy, -0.004], [0.086, 0.074, 0.09], s > 0 ? BI.lUA : BI.rUA, REG.body, DET.rivets, 1.48);
      break;
  }
  const lt = eq.legs?.t;
  if (lt === 'mailchausses') {
    shell(pc, body, new Set([BI.lTh, BI.rTh, BI.lSh, BI.rSh]), Math.max(0.11, (SHOE[eq.feet?.t]?.top[1] ?? 0) - 0.03), 0.9, 0.008, REG.legs, DET.mail);   // (ending inside a boot)
    for (const s of [1, -1]) dome(pc, [s * thx, 0.485, 0.045], [0.05, 0.055, 0.032], s > 0 ? BI.lSh : BI.rSh, REG.metal, DET.plate, 1.5, 'z');
  }
  if (lt === 'lightgreaves' || lt === 'chitingreaves') {
    const detL = lt === 'chitingreaves' ? DET.rivets : DET.plate;
    shell(pc, body, new Set([BI.lTh, BI.rTh, BI.lSh, BI.rSh]), Math.max(0.11, (SHOE[eq.feet?.t]?.top[1] ?? 0) - 0.03), lt === 'chitingreaves' ? 0.9 : 0.56, 0.01, REG.legs, detL);
    for (const s of [1, -1]) dome(pc, [s * thx, 0.485, 0.046], [0.054, 0.06, 0.035], s > 0 ? BI.lSh : BI.rSh, REG.legs, detL, 1.5, 'z');
  }
  if (lt === 'heavygreaves' || lt === 'deepgreaves') {
    shell(pc, body, new Set([BI.lTh, BI.rTh, BI.lSh, BI.rSh]), Math.max(0.11, (SHOE[eq.feet?.t]?.top[1] ?? 0) - 0.03), 0.92, 0.012, REG.legs, DET.plate);
    for (const s of [1, -1]) dome(pc, [s * thx, 0.485, 0.052], [0.06, 0.066, 0.04], s > 0 ? BI.lSh : BI.rSh, REG.metal, DET.plate, 1.55, 'z');
  }
  if (lt === 'chausses') for (const s of [1, -1]) dome(pc, [s * thx, 0.485, 0.04], [0.045, 0.05, 0.026], s > 0 ? BI.lSh : BI.rSh, REG.leather, DET.leather, 1.4, 'z');
  if (SHOE[eq.feet?.t]) footwear(pc, body, SHOE[eq.feet.t]);
  if (eq.over?.t) overGarment(pc, body, eq.over.t, sh);
  if (eq.back?.t) overGarment(pc, body, eq.back.t, sh);
  if (eq.head?.t === 'hood' && !cloakOf(eq)) hoodCapelet(pc, body, eq);
  // a cloak over it all (under any bag)
  if (cloakOf(eq)) cloakGarment(pc, body, cloakOf(eq), eq, rig);
  const out = pc.p.length ? [pc.out()] : [];
  out.hide = pc.hide; out.hoseTop = pc.hoseTop ?? null;   // body triangles now under clothing
  out.sole = pc.sole ? new Float32Array(pc.sole) : null;   // the left shoe's underside, for standing it on the ground (rig.js legDims)
  out.cape = pc.cape || null;   // the cape's rest grid, for its bones (cape.js)
  return out;
}
setOutfitBuilder(outfitPieces);

// legacy names (nothing builds boxes any more)
export function outfitBoxes() {}
export function outfitParts() { return []; }
