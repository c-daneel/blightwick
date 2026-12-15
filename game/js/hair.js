// Volumetric 3D procedural hair built on the MakeHuman skull, conformed per-body & per-outfit so it
// never clips through necks, shoulders, chests, cloaks, or plate armor, and driven by ultra-low-cost
// head-local spring-pendulum physics in the character vertex shader (0 extra draw calls, 0 extra bones).
import { THREE, G, clamp } from './core.js';
import { BI, REG } from './rig.js';
import { WX } from './atmos.js';

const CACHE = new Map();
let SKULL = null;
const PI = Math.PI, TAU = PI * 2;

// Style-specific spring tuning (stiffness, damping, max sway m, wind flutter, turn whip, vertical bounce)
export const HAIR_PHYS = {
  crop:         { k: 110, c: 15,  amp: 0.012, wind: 0.14, turn: 0.12, bounce: 0.15 },
  pixie:        { k: 102, c: 14,  amp: 0.020, wind: 0.24, turn: 0.20, bounce: 0.22 },
  short:        { k: 96,  c: 13,  amp: 0.024, wind: 0.28, turn: 0.22, bounce: 0.25 },
  undercut:     { k: 90,  c: 12,  amp: 0.032, wind: 0.36, turn: 0.30, bounce: 0.32 },
  tonsure:      { k: 98,  c: 13,  amp: 0.022, wind: 0.25, turn: 0.20, bounce: 0.22 },
  slickback:    { k: 84,  c: 11,  amp: 0.044, wind: 0.42, turn: 0.38, bounce: 0.38 },
  pageboy:      { k: 74,  c: 10,  amp: 0.062, wind: 0.52, turn: 0.62, bounce: 0.58 },
  shaggy:       { k: 66,  c: 8.8, amp: 0.082, wind: 0.68, turn: 0.72, bounce: 0.70 },
  topknot:      { k: 74,  c: 9.8, amp: 0.058, wind: 0.52, turn: 0.48, bounce: 0.52 },
  bun:          { k: 78,  c: 10,  amp: 0.055, wind: 0.55, turn: 0.42, bounce: 0.45 },
  twinbuns:     { k: 76,  c: 9.8, amp: 0.056, wind: 0.54, turn: 0.45, bounce: 0.48 },
  crownedbraid: { k: 82,  c: 10.5, amp: 0.048, wind: 0.46, turn: 0.38, bounce: 0.42 },
  bob:          { k: 68,  c: 9.2, amp: 0.075, wind: 0.62, turn: 0.72, bounce: 0.68 },
  curly:        { k: 60,  c: 7.4, amp: 0.095, wind: 0.75, turn: 0.78, bounce: 0.92 },
  wild:         { k: 56,  c: 7.8, amp: 0.115, wind: 0.95, turn: 0.85, bounce: 0.82 },
  dreadlocks:   { k: 52,  c: 7.2, amp: 0.118, wind: 0.58, turn: 0.98, bounce: 0.86 },
  vikingbraid:  { k: 50,  c: 6.8, amp: 0.130, wind: 0.44, turn: 1.06, bounce: 0.84 },
  braid:        { k: 46,  c: 6.4, amp: 0.145, wind: 0.42, turn: 1.15, bounce: 0.88 },
  twinbraids:   { k: 48,  c: 6.6, amp: 0.132, wind: 0.44, turn: 1.02, bounce: 0.86 },
  sidebraid:    { k: 48,  c: 6.6, amp: 0.135, wind: 0.46, turn: 1.04, bounce: 0.86 },
  ponytail:     { k: 44,  c: 5.8, amp: 0.165, wind: 0.88, turn: 1.25, bounce: 1.15 },
  highponytail: { k: 42,  c: 5.5, amp: 0.175, wind: 0.95, turn: 1.32, bounce: 1.22 },
  halfup:       { k: 43,  c: 6.4, amp: 0.150, wind: 1.05, turn: 1.02, bounce: 0.90 },
  long:         { k: 42,  c: 6.8, amp: 0.145, wind: 1.05, turn: 0.95, bounce: 0.85 },
  flowing:      { k: 38,  c: 6.2, amp: 0.175, wind: 1.25, turn: 1.08, bounce: 0.92 },
};

// Build an accurate spherical radius table of the canonical male cranium from CH.m.body.pos
// (using braincase vertices only so the protruding nose does not skew skull center cz).
function skullFrom(bodyPos, bodySi, bodySw) {
  if (SKULL) return SKULL;
  const w8 = bodySw instanceof Uint8Array ? 1 / 255 : 1;
  const n = bodyPos.length / 3;
  let yMax = -9, zMin = 9, zMaxBrain = -9;
  for (let v = 0; v < n; v++) {
    let hw = 0;
    for (let k = 0; k < 4; k++) if (bodySi[v * 4 + k] === BI.head) hw += bodySw[v * 4 + k] * w8;
    if (hw < 0.5) continue;
    const x = bodyPos[v * 3], y = bodyPos[v * 3 + 1], z = bodyPos[v * 3 + 2];
    if (y > yMax) yMax = y;
    // Sample cranium at forehead/occiput height (above brow ridge, excluding nose)
    if (y > 1.775 && y < 1.845 && Math.abs(x) < 0.06) {
      if (z < zMin) zMin = z;
      if (z > zMaxBrain) zMaxBrain = z;
    }
  }
  const cx = 0, cy = yMax - 0.094, cz = (zMin + zMaxBrain) * 0.5;
  const NA = 32, NE = 16, grid = new Float32Array(NA * NE);
  for (let v = 0; v < n; v++) {
    let hw = 0;
    for (let k = 0; k < 4; k++) if (bodySi[v * 4 + k] === BI.head) hw += bodySw[v * 4 + k] * w8;
    if (hw < 0.4) continue;
    const dx = bodyPos[v * 3] - cx, dy = bodyPos[v * 3 + 1] - cy, dz = bodyPos[v * 3 + 2] - cz;
    const r = Math.hypot(dx, dy, dz);
    if (r < 0.04 || r > 0.142) continue;
    // Exclude ears and protruding nose tip from skull cap radius table
    if (Math.abs(dx) > 0.082 && dy < 0.015 && dy > -0.058 && dz < 0.02 && dz > -0.04) continue;
    if (dz > 0.098 && Math.abs(dx) < 0.028 && dy < 0.015) continue;
    const az = (Math.atan2(dx, dz) + TAU) % TAU;
    const el = Math.asin(clamp(dy / r, -1, 1));
    if (el < -0.78) continue;
    const ia = Math.min(NA - 1, Math.floor((az / TAU) * NA));
    const ie = Math.min(NE - 1, Math.max(0, Math.floor(((el + 0.78) / (PI / 2 + 0.78)) * NE)));
    const idx = ie * NA + ia;
    if (r > grid[idx]) grid[idx] = r;
  }
  // Fill empty cells from neighbors, then gently smooth for clean bilateral symmetry
  for (let pass = 0; pass < 4; pass++) {
    for (let ie = 0; ie < NE; ie++) for (let ia = 0; ia < NA; ia++) {
      const idx = ie * NA + ia;
      if (grid[idx] > 0) continue;
      let s = 0, c = 0;
      for (const [da, de] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const je = ie + de; if (je < 0 || je >= NE) continue;
        const ja = (ia + da + NA) % NA, v = grid[je * NA + ja];
        if (v > 0) { s += v; c++; }
      }
      grid[idx] = c ? s / c : 0.09;
    }
  }
  // One subtle smoothing pass keeping max skull coverage intact (never shrinks below real mesh)
  const sm = new Float32Array(grid);
  for (let ie = 1; ie < NE - 1; ie++) for (let ia = 0; ia < NA; ia++) {
    const l = grid[ie * NA + (ia + NA - 1) % NA], r = grid[ie * NA + (ia + 1) % NA];
    const u = grid[(ie + 1) * NA + ia], d = grid[(ie - 1) * NA + ia], c = grid[ie * NA + ia];
    sm[ie * NA + ia] = Math.max(c, c * 0.55 + (l + r + u + d) * 0.1125);
  }
  const radAt = (az, el) => {
    const a = (((az % TAU) + TAU) % TAU) / TAU * NA;
    const e = clamp((el + 0.78) / (PI / 2 + 0.78) * (NE - 1), 0, NE - 1.001);
    const a0 = Math.floor(a) % NA, a1 = (a0 + 1) % NA, fa = a - Math.floor(a);
    const e0 = Math.floor(e), e1 = Math.min(NE - 1, e0 + 1), fe = e - e0;
    const r00 = sm[e0 * NA + a0], r10 = sm[e0 * NA + a1], r01 = sm[e1 * NA + a0], r11 = sm[e1 * NA + a1];
    return (r00 * (1 - fa) + r10 * fa) * (1 - fe) + (r01 * (1 - fa) + r11 * fa) * fe;
  };
  const pt = (az, el, off = 0) => {
    const r = radAt(az, el) + off, ce = Math.cos(el);
    return [cx + Math.sin(az) * ce * r, cy + Math.sin(el) * r, cz + Math.cos(az) * ce * r];
  };
  SKULL = { cx, cy, cz, yMax, radAt, pt };
  return SKULL;
}

export const h1 = (x) => { const s = Math.sin(x * 127.1 + 31.7) * 43758.5453; return s - Math.floor(s); };
export const sm01 = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Hairline elevation (radians from skull center) as a function of azimuth (0 = forehead, PI = nape)
function hairlineEl(az, style = 'normal') {
  const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
  const front = style === 'low' ? 0.36 : style === 'receded' ? 0.56 : 0.45;
  if (a < 0.72) {
    const t = a / 0.72;
    return front + 0.075 * Math.sin(t * PI);
  }
  if (a < 1.38) {
    const t = (a - 0.72) / (1.38 - 0.72);
    return front * (1 - t) + 0.03 * t;
  }
  if (a < 1.88) {
    const t = (a - 1.38) / (1.88 - 1.38);
    return 0.03 + 0.08 * Math.sin(t * PI) - 0.16 * t;
  }
  const t = (a - 1.88) / (PI - 1.88);
  return -0.13 - 0.36 * (t * t * (3 - 2 * t));
}

// Compute backBias (-1 = back hair, 0 = side, +1 = front) from rest position
function biasAt(p, sk) {
  const dz = p[2] - sk.cz, dx = p[0] - sk.cx;
  const r = Math.hypot(dx, dz) || 1;
  return clamp(dz / r, -1, 1);
}

export class HairBuilder {
  constructor(sk) {
    this.sk = sk;
    this.p = []; this.u = []; this.ao = []; this.reg = []; this.det = [];
    this.si = []; this.sw = []; this.hp = []; this.i = [];
    this.seed = 0;
  }
  // Add vertex: flex (0..1 physics responsiveness), phase (per-strand wind phase), bias (-1 back .. +1 front)
  v(pt, uv, ao, o = {}) {
    const k = this.p.length / 3;
    this.p.push(pt[0], pt[1], pt[2]);
    this.u.push(uv[0], uv[1]);
    this.ao.push(ao);
    this.reg.push(o.reg ?? REG.hair);
    this.det.push(o.det ?? 10);
    const cb = clamp(o.cb || 0, 0, 0.58);
    this.si.push(BI.head, BI.chest, 0, 0);
    const w0 = Math.round((1 - cb) * 255), w1 = 255 - w0;
    this.sw.push(w0, w1, 0, 0);
    const flex = clamp(o.flex || 0, 0, 1);
    const ph = o.ph ?? 0;
    const bias = o.bias ?? biasAt(pt, this.sk);
    this.hp.push(flex, ph, bias, flex > 1e-3 ? 1.0 : 0.0);
    return k;
  }

  // Sculpted scalp undercap covering cranium cleanly above hairlineEl
  scalp(o = {}) {
    const sk = this.sk, NA = o.na || 22, NR = o.nr || 6;
    const off = o.off ?? 0.006, elMax = o.elMax ?? (PI / 2 - 0.04);
    const partAz = o.part ?? null; // optional subtle center/side part groove
    const rows = [];
    for (let j = 0; j < NR; j++) {
      const fv = j / (NR - 1), row = [];
      for (let i = 0; i <= NA; i++) {
        const az = (i / NA) * TAU;
        const el0 = o.elMin ? o.elMin(az) : hairlineEl(az, o.line);
        const el = el0 + (elMax - el0) * fv;
        // Convex dome all the way to the crown pole (never collapses to 0 at fv=1!) and strictly outside both male & female skulls
        const domeK = Math.sin(fv * PI * 0.58);
        let lift = off * (0.72 + 0.48 * domeK) + (o.vol || 0) * (0.25 * fv + 0.75 * domeK);
        let ao = 0.58 + 0.28 * fv;
        if (partAz !== null && fv > 0.35) {
          const da = Math.abs(Math.atan2(Math.sin(az - partAz), Math.cos(az - partAz)));
          const partG = Math.exp(-((da / 0.15) ** 2)) * sm01(0.35, 0.75, fv);
          lift -= partG * 0.0018;
          ao -= partG * 0.11;
        }
        if (fv > 0.15) lift = Math.max(0.0088, lift);
        const p = sk.pt(az, el, lift);
        row.push(this.v(p, [(i / NA) * 6, 1 - fv], ao));
      }
      rows.push(row);
    }
    for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NA; i++) {
      const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1];
      this.i.push(a, b, c, b, d, c);
    }
    if (!o.openTop) {
      const topLift = Math.max(0.0095, off * 1.18 + (o.vol || 0) * 0.96);
      const top = this.v(sk.pt(0, PI / 2, topLift), [0.5, 0.05], 0.86);
      const last = rows[NR - 1];
      for (let i = 0; i < NA; i++) this.i.push(last[i], last[i + 1], top);
    }
  }

  // Continuous volumetric inner hair silhouette shell (eliminates see-through gaps on medium/long styles)
  shell(o = {}) {
    const sk = this.sk;
    const az0 = o.az0 ?? 0.42, az1 = o.az1 ?? (TAU - 0.42);
    const NA = o.na || 22, NR = o.nr || 8;
    const elTop = o.elTop ?? 0.76;
    const off0 = o.off0 ?? 0.0085, flare = o.flare ?? 0.012, tuck = o.tuck ?? 0;
    const flexMax = o.flexMax ?? 0.85, chest = !!o.chest;
    const rows = [];
    for (let j = 0; j < NR; j++) {
      const t = j / (NR - 1), row = [];
      for (let i = 0; i <= NA; i++) {
        const u = i / NA, az = az0 + u * (az1 - az0);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const yEnd = typeof o.yEnd === 'function' ? o.yEnd(a, az) : (o.yEnd ?? 1.54);
        const tEq = 0.36;
        let p;
        if (t <= tEq) {
          const k = t / tEq;
          const el = elTop * (1 - k);
          p = sk.pt(az, el, off0 + 0.004 * k);
        } else {
          const v = (t - tEq) / (1 - tEq);
          const y = sk.cy + (yEnd - sk.cy) * Math.pow(v, 1.04);
          const rEq = sk.radAt(az, 0) + off0 + 0.004;
          const backK = sm01(1.3, 2.4, a);
          const r = rEq + flare * (0.35 + 0.65 * backK) * v * v - tuck * Math.pow(v, 2.1);
          const backPush = y < 1.62 ? (1.62 - y) * (0.28 * backK + 0.08 * (1 - backK)) : 0;
          const sx = Math.sin(az), cz = Math.cos(az);
          p = [sk.cx + sx * r, y, sk.cz + cz * r - backPush];
        }
        const flex = t > tEq ? Math.pow((t - tEq) / (1 - tEq), 1.45) * flexMax : 0;
        const cb = chest ? clamp((1.62 - p[1]) / 0.24, 0, 0.5) : 0;
        const ao = 0.44 + 0.24 * Math.sin(t * PI * 0.72) + (j === NR - 1 ? -0.06 : 0);
        row.push(this.v(p, [u * 7.5, t], ao, { flex, ph: u * 4.2, cb }));
      }
      rows.push(row);
    }
    // Outer face
    for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NA; i++) {
      const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1];
      this.i.push(a, c, b, b, c, d);
    }
  }

  // Volumetric 4-sided sculpted hair lock (front ridge, left, right, tucked back keel -> solid from all angles!)
  lock(pts, widths, o = {}) {
    const sk = this.sk, N = pts.length; if (N < 2) return;
    const uOff = (this.seed++ * 1.37) % 7.0;
    const ph = o.ph ?? (this.seed * 1.73) % TAU;
    const cam = o.cam ?? 0.0095, backK = o.back ?? 0.52;
    const ao0 = o.ao0 ?? 0.54, ao1 = o.ao1 ?? 0.96, chest = !!o.chest;
    const flex0 = o.flex0 ?? 0, flex1 = o.flex1 ?? 0, flexPow = o.flexPow ?? 1.5;
    const solid = o.solid !== false; // 4-sided volumetric by default
    const rows = [];
    for (let j = 0; j < N; j++) {
      const t = j / (N - 1), p = pts[j];
      const prev = pts[Math.max(0, j - 1)], next = pts[Math.min(N - 1, j + 1)];
      let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      let ox = p[0] - sk.cx, oy = Math.max(-0.02, p[1] - sk.cy) * 0.42, oz = p[2] - sk.cz;
      if (o.out) { ox = o.out[0]; oy = o.out[1]; oz = o.out[2]; }
      const dot = ox * tx + oy * ty + oz * tz;
      ox -= tx * dot; oy -= ty * dot; oz -= tz * dot;
      let ol = Math.hypot(ox, oy, oz);
      if (ol < 1e-4) { ox = 0; oy = 0; oz = -1; ol = 1; }
      ox /= ol; oy /= ol; oz /= ol;
      let sx = ty * oz - tz * oy, sy = tz * ox - tx * oz, sz = tx * oy - ty * ox;
      const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
      const w = widths[j];
      const cb = chest ? clamp((1.62 - p[1]) / 0.24, 0, 0.54) : 0;
      const ao = ao0 + (ao1 - ao0) * Math.sin(Math.min(1, t * 1.15) * PI * 0.65);
      const flex = flex0 + (flex1 - flex0) * Math.pow(t, flexPow);
      const vo = { cb, flex, ph, bias: o.bias };
      if (j === N - 1 && w < 0.003) {
        rows.push([this.v(p, [uOff + 0.5, 1.0], ao * 0.94, vo)]);
      } else {
        const c = cam * (1 - 0.62 * t);
        const L = [p[0] - sx * w, p[1] - sy * w, p[2] - sz * w];
        const M = [p[0] + ox * c, p[1] + oy * c, p[2] + oz * c];
        const R = [p[0] + sx * w, p[1] + sy * w, p[2] + sz * w];
        if (solid) {
          const bk = c * backK;
          const B = [p[0] - ox * bk, p[1] - oy * bk, p[2] - oz * bk];
          rows.push([
            this.v(L, [uOff + 0.06, t], ao * 0.84, vo),
            this.v(M, [uOff + 0.50, t], ao, vo),
            this.v(R, [uOff + 0.94, t], ao * 0.84, vo),
            this.v(B, [uOff + 0.50, t], ao * 0.62, vo),
          ]);
        } else {
          rows.push([
            this.v(L, [uOff + 0.06, t], ao * 0.85, vo),
            this.v(M, [uOff + 0.50, t], ao, vo),
            this.v(R, [uOff + 0.94, t], ao * 0.85, vo),
          ]);
        }
      }
    }
    for (let j = 0; j < N - 1; j++) {
      const a = rows[j], b = rows[j + 1];
      if (b.length === 1) {
        if (a.length === 4) {
          this.i.push(a[0], b[0], a[1], a[1], b[0], a[2], a[2], b[0], a[3], a[3], b[0], a[0]);
        } else {
          this.i.push(a[0], b[0], a[1], a[1], b[0], a[2]);
        }
      } else if (a.length === 4) {
        for (let k = 0; k < 4; k++) {
          const k2 = (k + 1) & 3;
          this.i.push(a[k], b[k], a[k2], a[k2], b[k], b[k2]);
        }
      } else {
        this.i.push(a[0], b[0], a[1], a[1], b[0], b[1], a[1], b[1], a[2], a[2], b[1], b[2]);
      }
    }
  }

  // Closed elliptical 3D tube along centerline `pts` (parallel-transported frame to prevent twist kinks)
  tube(pts, rxArr, rzArr, o = {}) {
    const N = pts.length, sides = o.sides || 6;
    if (N < 2) return;
    const uOff = (this.seed++ * 1.19) % 7.0;
    const ph = o.ph ?? (this.seed * 1.41) % TAU;
    const uScale = o.uScale ?? 1.5, vScale = o.vScale ?? 1.0;
    const ao0 = o.ao0 ?? 0.60, ao1 = o.ao1 ?? 0.96, chest = !!o.chest;
    const flex0 = o.flex0 ?? 0, flex1 = o.flex1 ?? 0, flexPow = o.flexPow ?? 1.4;
    const reg = o.reg ?? REG.hair, det = o.det ?? 10;
    const rings = [];
    // Initial reference normal
    let nx = 0, ny = 0, nz = -1;
    if (o.refN) { nx = o.refN[0]; ny = o.refN[1]; nz = o.refN[2]; }
    for (let j = 0; j < N; j++) {
      const t = j / (N - 1), p = pts[j];
      const prev = pts[Math.max(0, j - 1)], next = pts[Math.min(N - 1, j + 1)];
      let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      // Gram-Schmidt keep normal perpendicular to tangent (parallel transport)
      let dot = nx * tx + ny * ty + nz * tz;
      nx -= tx * dot; ny -= ty * dot; nz -= tz * dot;
      let nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-4) {
        const alt = Math.abs(ty) < 0.8 ? [0, 1, 0] : [1, 0, 0];
        nx = alt[0] - tx * (alt[0] * tx + alt[1] * ty + alt[2] * tz);
        ny = alt[1] - ty * (alt[0] * tx + alt[1] * ty + alt[2] * tz);
        nz = alt[2] - tz * (alt[0] * tx + alt[1] * ty + alt[2] * tz);
        nl = Math.hypot(nx, ny, nz) || 1;
      }
      nx /= nl; ny /= nl; nz /= nl;
      // Binormal = tangent x normal
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      const rx = typeof rxArr === 'number' ? rxArr : rxArr[j];
      const rz = rzArr == null ? rx : (typeof rzArr === 'number' ? rzArr : rzArr[j]);
      const cb = chest ? clamp((1.62 - p[1]) / 0.24, 0, 0.54) : 0;
      const flex = typeof o.flexFn === 'function' ? o.flexFn(t, j) : (flex0 + (flex1 - flex0) * Math.pow(t, flexPow));
      const baseAo = ao0 + (ao1 - ao0) * Math.sin(Math.min(1, t * 1.1) * PI * 0.7);
      const ring = [];
      for (let s = 0; s <= sides; s++) {
        const a = (s / sides) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const vx = p[0] + bx * (ca * rx) + nx * (sa * rz);
        const vy = p[1] + by * (ca * rx) + ny * (sa * rz);
        const vz = p[2] + bz * (ca * rx) + nz * (sa * rz);
        // Subtle crevice darkening on the underside facing the skull/back
        const ao = baseAo * (0.82 + 0.18 * (0.5 + 0.5 * sa));
        ring.push(this.v([vx, vy, vz], [uOff + (s / sides) * uScale, t * vScale], ao, { reg, det, cb, flex, ph, bias: o.bias }));
      }
      rings.push(ring);
    }
    for (let j = 0; j < N - 1; j++) {
      const a = rings[j], b = rings[j + 1];
      for (let s = 0; s < sides; s++) {
        this.i.push(a[s], b[s], a[s + 1], a[s + 1], b[s], b[s + 1]);
      }
    }
    if (o.capStart) {
      const c0 = this.v(pts[0], [uOff + 0.5, 0], ao0 * 0.85, { reg, det, flex: flex0, ph, bias: o.bias });
      for (let s = 0; s < sides; s++) this.i.push(c0, rings[0][s], rings[0][s + 1]);
    }
    if (o.capEnd) {
      const c1 = this.v(pts[N - 1], [uOff + 0.5, vScale], ao1 * 0.9, { reg, det, flex: flex1, ph, bias: o.bias });
      for (let s = 0; s < sides; s++) this.i.push(c1, rings[N - 1][s + 1], rings[N - 1][s]);
    }
  }

  // Solid 3D ellipsoid mass (for bun core / nape gather pedestal so zero hollow gaps ever appear)
  ellipsoid(c, rx, ry, rz, o = {}) {
    const NU = o.nu || 12, NV = o.nv || 8;
    const reg = o.reg ?? REG.hair, det = o.det ?? 10;
    const ao0 = o.ao0 ?? 0.56, ao1 = o.ao1 ?? 0.84;
    const flex = o.flex ?? 0, ph = o.ph ?? 0;
    const rows = [];
    for (let j = 0; j <= NV; j++) {
      const v = j / NV, phi = (v - 0.5) * PI, cp = Math.cos(phi), sp = Math.sin(phi);
      const row = [];
      for (let i = 0; i <= NU; i++) {
        const u = i / NU, th = u * TAU;
        const px = c[0] + Math.sin(th) * cp * rx;
        const py = c[1] + sp * ry;
        const pz = c[2] + Math.cos(th) * cp * rz;
        // Brighter toward the back/top (-Z/+Y), darker tucked against skull (+Z)
        const ao = ao0 + (ao1 - ao0) * clamp(0.55 - Math.cos(th) * cp * 0.45, 0, 1);
        row.push(this.v([px, py, pz], [u * 3.0, v * 2.0], ao, { reg, det, flex, ph, bias: o.bias }));
      }
      rows.push(row);
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const a = rows[j][i], b = rows[j][i + 1], d = rows[j + 1][i], e = rows[j + 1][i + 1];
      this.i.push(a, b, d, b, e, d);
    }
  }

  // Sculpted 3D wrapped leather/cord hair-tie band around an axis
  tieBand(center, axis, rx, rz, halfLen, o = {}) {
    const axL = Math.hypot(axis[0], axis[1], axis[2]) || 1;
    const ax = [axis[0] / axL, axis[1] / axL, axis[2] / axL];
    const pts = [], rxs = [], rzs = [];
    for (let s = 0; s <= 4; s++) {
      const t = s / 4, k = (t - 0.5) * 2;
      const bulge = 1 + 0.18 * (1 - k * k);
      pts.push([center[0] + ax[0] * halfLen * k, center[1] + ax[1] * halfLen * k, center[2] + ax[2] * halfLen * k]);
      rxs.push(rx * bulge);
      rzs.push(rz * bulge);
    }
    this.tube(pts, rxs, rzs, {
      sides: 8, reg: o.reg ?? REG.leather, det: o.det ?? 4,
      uScale: 0.4, vScale: 0.15, ao0: 0.72, ao1: 0.92,
      flex0: o.flex ?? 0, flex1: o.flex ?? 0, ph: o.ph ?? 0, bias: o.bias ?? -1, chest: !!o.chest,
    });
  }

  out() {
    const n = this.p.length / 3, pos = new Float32Array(this.p), idx = new Uint32Array(this.i);
    const nrm = computeNormals(pos, idx);
    return {
      n, pos, nrm,
      uv: new Float32Array(this.u),
      ao: new Float32Array(this.ao),
      reg: new Float32Array(this.reg),
      det: new Float32Array(this.det),
      si: new Uint16Array(this.si),
      sw: new Uint8Array(this.sw),
      hp: new Float32Array(this.hp),
      index: idx,
    };
  }
}

export function computeNormals(pos, idx) {
  const n = pos.length / 3, nrm = new Float32Array(n * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { nrm[k] += nx; nrm[k + 1] += ny; nrm[k + 2] += nz; }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1;
    nrm[i * 3] /= l; nrm[i * 3 + 1] /= l; nrm[i * 3 + 2] /= l;
  }
  return nrm;
}

// Drape a thick 4-sided lock from crown (az, el0) over skull equator down to yEnd
function drapeLock(hb, sk, az, el0, yEnd, o = {}) {
  const segs = o.segs || 8, off0 = o.off0 ?? 0.0085, w0 = o.w0 ?? 0.022;
  const wave = o.wave || 0, wFreq = o.wFreq || 3.2, wPh = o.wPh || 0;
  const sweepAz = o.sweepAz || 0, flare = o.flare || 0.014, tuck = o.tuck || 0;
  const pts = [], ws = [];
  const frontK = Math.max(0, Math.cos(az));
  const tEq = clamp(el0 / (el0 + 1.45), 0.26, 0.46);
  const yEq = sk.cy;
  for (let s = 0; s <= segs; s++) {
    const t = s / segs, a = az + sweepAz * t * t;
    let p;
    if (t <= tEq) {
      const u = t / tEq;
      const el = el0 * (1 - u);
      const rootTaper = 0.55 + 0.45 * sm01(0, 0.28, u);
      p = sk.pt(a, el, off0 * rootTaper + 0.005 * u);
    } else {
      const v = (t - tEq) / (1 - tEq);
      const y = yEq + (yEnd - yEq) * Math.pow(v, 1.05);
      const rEq = sk.radAt(a, 0) + off0 + 0.005;
      const aAbs = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
      const backK = sm01(1.3, 2.3, aAbs);
      const r = rEq * (1 - 0.03 * frontK * v) + flare * (0.45 + 0.55 * backK) * v * v - tuck * Math.pow(v, 2.15);
      // Generous natural drape curve backward over upper back/shoulders
      const backPush = y < 1.62 ? (1.62 - y) * (0.28 * backK + 0.06 * (1 - backK)) : 0;
      const wv = wave * Math.sin(v * PI * wFreq + wPh) * Math.min(1, v * 2.0);
      const sx = Math.sin(a), cz = Math.cos(a);
      p = [
        sk.cx + sx * (r + wv * 0.45) + cz * wv * 0.85,
        y,
        sk.cz + cz * (r + wv * 0.45) - sx * wv * 0.85 - backPush,
      ];
      // Keep face-framing strands gently clear of cheeks & jaw
      if (p[2] > sk.cz + 0.066 && Math.abs(p[0]) < 0.072 && p[1] > 1.64) {
        p[0] += Math.sign(p[0] || sx || 1) * 0.018;
      }
    }
    pts.push(p);
    const rootW = s === 0 ? 0.48 : 1.0;
    ws.push(s === segs ? 0.001 : w0 * rootW * (0.82 + 0.24 * Math.sin(t * PI)) * (1 - 0.52 * t * t));
  }
  hb.lock(pts, ws, {
    cam: o.cam ?? 0.0095, back: o.back ?? 0.5,
    ao0: o.ao0 ?? 0.60, ao1: o.ao1 ?? 1.0,
    chest: o.chest, flex0: 0, flex1: o.flex1 ?? 0.8, flexPow: o.flexPow ?? 1.8, ph: o.ph,
  });
}

// Short lock hugging the scalp from (az0, el0) to (az1, el1)
function scalpLock(hb, sk, az0, el0, az1, el1, o = {}) {
  const segs = o.segs || 4, off = o.off ?? 0.011, lift = o.lift ?? 0.006, w0 = o.w0 ?? 0.018;
  const pts = [], ws = [];
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const az = az0 + (az1 - az0) * t;
    const el = el0 + (el1 - el0) * t;
    pts.push(sk.pt(az, el, off + lift * Math.sin(t * PI)));
    ws.push(s === segs ? 0.001 : w0 * (0.82 + 0.28 * Math.sin(t * PI)) * (1 - 0.5 * t * t));
  }
  hb.lock(pts, ws, {
    cam: o.cam ?? 0.007, back: 0.4, ao0: o.ao0 ?? 0.56, ao1: o.ao1 ?? 0.95,
    flex0: 0, flex1: o.flex1 ?? 0.14, flexPow: 1.8, solid: o.solid ?? false,
  });
}

// Smooth sculpted crown locks radiating directly across the top pole (el = 1.54 -> elEnd) so no style ever shows a circular bald crater at the crown
function crownLocks(hb, sk, o = {}) {
  const count = o.count ?? 16, off = o.off ?? 0.013, lift = o.lift ?? 0.0045, w0 = o.w0 ?? 0.022;
  const elEnd = o.elEnd ?? 0.86, part = o.part ?? null, cam = o.cam ?? 0.007;
  for (let i = 0; i < count; i++) {
    const az = (i / count) * TAU + (h1(i + 97) - 0.5) * 0.08;
    const sweep = part !== null ? (Math.sin(az - part) >= 0 ? 1 : -1) * 0.14 : (o.whirl ?? 0.12);
    const pts = [], ws = [];
    for (let s = 0; s <= 5; s++) {
      const t = s / 5;
      const el = 1.545 - (1.545 - elEnd) * t;
      const a = az + sweep * t * t;
      const hOff = off + lift * Math.sin(t * PI);
      pts.push(sk.pt(a, el, hOff));
      ws.push(s === 0 ? w0 * 0.55 : s === 5 ? 0.002 : w0 * (0.88 + 0.22 * Math.sin(t * PI)) * (1 - 0.45 * t * t));
    }
    hb.lock(pts, ws, { cam, back: 0.45, ao0: 0.78, ao1: 0.96, flex0: 0, flex1: 0.06, solid: true });
  }
}

// Smooth gathered crown ribbons sweeping cleanly into a tie knot right on the skull surface
function gatheredCrown(hb, sk, knotEl, knot, count = 18) {
  for (let i = 0; i < count; i++) {
    const az = 0.18 + (i / (count - 1)) * (TAU - 0.36);
    const el0 = hairlineEl(az) + 0.04;
    const pts = [], ws = [];
    for (let s = 0; s <= 6; s++) {
      const t = s / 6;
      const a = az + (PI - az) * Math.pow(t, 1.12);
      const el = el0 + (knotEl - el0) * t + 0.34 * Math.sin(t * PI);
      if (s === 6) {
        pts.push([knot[0], knot[1], knot[2]]);
      } else {
        const sp = sk.pt(a, Math.min(1.53, el), 0.0115 + 0.0045 * Math.sin(t * PI));
        // Blend smoothly toward knot on the final approach so ribbons fuse seamlessly into the gather
        const b = t > 0.75 ? sm01(0.75, 1.0, t) * 0.55 : 0;
        pts.push([sp[0] + (knot[0] - sp[0]) * b, sp[1] + (knot[1] - sp[1]) * b, sp[2] + (knot[2] - sp[2]) * b]);
      }
      ws.push(0.022 * (1 - 0.34 * t));
    }
    hb.lock(pts, ws, { cam: 0.007, back: 0.45, ao0: 0.64, ao1: 0.92, flex0: 0, flex1: 0 });
  }
}

function buildStyle(style, sk, hat = null) {
  const hb = new HairBuilder(sk);

  switch (style) {
    // 1) CROPPED — tight, sculpted soldier's crop (also used cleanly under coifs/helmets)
    case 'crop': {
      hb.scalp({ na: 20, nr: 5, off: 0.0075, vol: 0.0045 });
      crownLocks(hb, sk, { count: 14, off: 0.0105, lift: 0.003, w0: 0.018, elEnd: 0.88, cam: 0.005 });
      for (let i = 0; i < 18; i++) {
        const az = (i / 18) * TAU + (h1(i) - 0.5) * 0.12;
        const el0 = 0.74 + h1(i + 19) * 0.42;
        const el1 = Math.max(hairlineEl(az) - 0.03, el0 - 0.42);
        scalpLock(hb, sk, az, el0, az + 0.1 * (Math.cos(az) > 0 ? 1 : 0.25), el1, { segs: 3, off: 0.0085, lift: 0.0045, w0: 0.017, cam: 0.005, flex1: 0.05 });
      }
      for (let i = 0; i < 9; i++) {
        const az = -0.68 + (i / 8) * 1.36;
        scalpLock(hb, sk, az, 0.92, az + 0.16, hairlineEl(az) - 0.05, { segs: 3, off: 0.0095, lift: 0.0045, w0: 0.015, cam: 0.0045, flex1: 0.06 });
      }
      break;
    }

    // 2) SHORT LAYERED — side-parted textured medieval cut with clean ear arches & tapered nape
    case 'short': {
      const part = -0.34;
      hb.scalp({ na: 22, nr: 6, off: 0.0085, vol: 0.0075, part });
      crownLocks(hb, sk, { count: 16, off: 0.0135, lift: 0.004, w0: 0.021, elEnd: 0.86, part, cam: 0.0068 });
      for (let i = 0; i < 24; i++) {
        const az = (i / 24) * TAU + (h1(i * 3) - 0.5) * 0.1;
        const side = Math.sin(az - part) >= 0 ? 1 : -1;
        const el0 = 0.9 + h1(i + 7) * 0.4;
        const el1 = hairlineEl(az) - 0.1 - h1(i + 23) * 0.07;
        scalpLock(hb, sk, az, el0, az + side * 0.16, el1, { segs: 4, off: 0.012, lift: 0.0085, w0: 0.02, cam: 0.0075, flex1: 0.18, solid: true });
      }
      // Sculpted brow sweep
      for (let i = 0; i < 10; i++) {
        const az = -0.66 + (i / 9) * 1.32;
        const sweep = az > part ? 0.24 : -0.18;
        scalpLock(hb, sk, az, 0.88 + h1(i + 41) * 0.18, az + sweep, 0.30 + h1(i + 53) * 0.09, { segs: 4, off: 0.0135, lift: 0.0085, w0: 0.017, cam: 0.0068, flex1: 0.22, solid: true });
      }
      // Clean tapered nape locks (neat tailored back neckline)
      for (let i = 0; i < 9; i++) {
        const az = PI - 0.88 + (i / 8) * 1.76;
        drapeLock(hb, sk, az, 0.16, 1.662 - h1(i + 71) * 0.012, { segs: 4, off0: 0.0095, w0: 0.018, flare: 0.004, cam: 0.0062, flex1: 0.16 });
      }
      break;
    }

    // 3) TONSURE — plush monastic ring of layered hair around a shaved crown
    case 'tonsure': {
      hb.scalp({ na: 22, nr: 4, off: 0.0065, vol: 0.004, elMax: 0.56, openTop: true });
      for (let i = 0; i < 26; i++) {
        const az = (i / 26) * TAU;
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const el0 = a < 0.7 ? 0.53 : 0.48;
        const el1 = hairlineEl(az) - 0.14 - h1(i + 11) * 0.06;
        scalpLock(hb, sk, az, el0, az + (h1(i + 3) - 0.5) * 0.1, el1, { segs: 4, off: 0.0115, lift: 0.0065, w0: 0.018, cam: 0.0068, flex1: 0.18, solid: true });
      }
      break;
    }

    // 4) SIDE-PARTED BOB — tailored medieval pageboy with solid inner silhouette & curved-under ends
    case 'bob': {
      const part = -0.26;
      hb.scalp({ na: 22, nr: 6, off: 0.0085, vol: 0.009, part });
      crownLocks(hb, sk, { count: 16, off: 0.014, lift: 0.005, w0: 0.023, elEnd: 0.84, part, cam: 0.0075 });
      hb.shell({ az0: 0.44, az1: TAU - 0.44, elTop: 0.78, off0: 0.009, flare: 0.015, tuck: 0.016, yEnd: (a) => 1.625 - 0.02 * (a / PI), flexMax: 0.48 });
      // Overlapping thick 4-sided curtain locks with neat inward under-curl
      for (let i = 0; i < 20; i++) {
        const u = i / 19, az = 0.42 + u * (TAU - 0.84);
        const side = Math.sin(az - part) >= 0 ? 1 : -1;
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const yEnd = 1.615 - 0.022 * (a / PI) + (h1(i + 9) - 0.5) * 0.014;
        drapeLock(hb, sk, az, 0.96 + (i % 2) * 0.18, yEnd, {
          segs: 6, off0: 0.012 + (i % 2) * 0.004, w0: 0.023,
          sweepAz: side * 0.11, flare: 0.019, tuck: 0.018,
          wave: 0.004, wFreq: 1.5, wPh: i * 0.9, cam: 0.009, flex1: 0.52,
        });
      }
      // Smooth side-swept brow bangs
      for (let i = 0; i < 7; i++) {
        const az = part + 0.06 + i * 0.13;
        scalpLock(hb, sk, part + 0.02, 1.06, az + 0.18, 0.27 + i * 0.018, { segs: 4, off: 0.014, lift: 0.009, w0: 0.018, cam: 0.0075, flex1: 0.26, solid: true });
      }
      break;
    }

    // 5) CURLY / WAVY — voluminous curly under-mass + true 3D helical corkscrew ringlets
    case 'curly': {
      hb.scalp({ na: 22, nr: 6, off: 0.0105, vol: 0.014 });
      crownLocks(hb, sk, { count: 18, off: 0.018, lift: 0.0075, w0: 0.023, elEnd: 0.80, whirl: 0.24, cam: 0.0095 });
      hb.shell({ az0: 0.38, az1: TAU - 0.38, elTop: 0.84, off0: 0.012, flare: 0.026, tuck: 0.008, yEnd: (a) => 1.615 - 0.045 * (a / PI), flexMax: 0.58 });
      // 22 true 3D corkscrew ringlet tubes around sides, temples & back
      for (let i = 0; i < 22; i++) {
        const az = 0.36 + (i / 21) * (TAU - 0.72);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const backK = sm01(1.3, 2.3, a);
        const yEnd = 1.60 - 0.055 * backK + (h1(i + 5) - 0.5) * 0.028;
        const el0 = 0.78 + (i % 2) * 0.28 + h1(i + 15) * 0.14;
        const off = 0.015 + (i % 2) * 0.006;
        const segs = 11, turns = 2.6 + h1(i + 23) * 1.1;
        const coilR = 0.011 + (i % 2) * 0.0035, ph = i * 2.17;
        const pts = [], rxs = [], rzs = [];
        const tEq = 0.32, yEq = sk.cy;
        for (let s = 0; s <= segs; s++) {
          const t = s / segs;
          let bx, by, bz;
          if (t <= tEq) {
            const p = sk.pt(az, el0 * (1 - t / tEq), off + 0.004 * (t / tEq));
            bx = p[0]; by = p[1]; bz = p[2];
          } else {
            const v = (t - tEq) / (1 - tEq);
            const r = sk.radAt(az, 0) + off + 0.005 + 0.024 * (0.45 + 0.55 * backK) * v * v;
            const bp = (yEq + (yEnd - yEq) * v) < 1.62 ? (1.62 - (yEq + (yEnd - yEq) * v)) * (0.26 * backK + 0.06 * (1 - backK)) : 0;
            bx = sk.cx + Math.sin(az) * r;
            by = yEq + (yEnd - yEq) * v;
            bz = sk.cz + Math.cos(az) * r - bp;
          }
          // Helical curl offset in plane perpendicular to strand
          const amp = coilR * sm01(0.12, 0.42, t) * (1 - 0.28 * t);
          const ang = t * turns * TAU + ph;
          const sx = Math.cos(az), sz = -Math.sin(az); // tangent around skull
          const ox = Math.sin(az), oz = Math.cos(az);  // radial out
          pts.push([
            bx + sx * Math.cos(ang) * amp + ox * Math.sin(ang) * amp * 0.85,
            by,
            bz + sz * Math.cos(ang) * amp + oz * Math.sin(ang) * amp * 0.85,
          ]);
          const rad = 0.0115 * (0.75 + 0.35 * Math.sin(t * PI)) * (1 - 0.52 * t * t);
          rxs.push(s === segs ? 0.003 : rad);
          rzs.push(s === segs ? 0.003 : rad * 0.88);
        }
        hb.tube(pts, rxs, rzs, {
          sides: 5, uScale: 1.4, vScale: 2.2, ao0: 0.56 + (i % 2) * 0.1, ao1: 0.98,
          flex0: 0, flex1: 0.65, flexPow: 1.6, ph, chest: backK > 0.4, capEnd: true,
        });
      }
      // Bouncy forehead curls
      for (let i = 0; i < 7; i++) {
        const az = -0.48 + (i / 6) * 0.96;
        scalpLock(hb, sk, az, 1.06, az + (h1(i) - 0.5) * 0.26, 0.28 + h1(i + 3) * 0.08, { segs: 4, off: 0.017, lift: 0.012, w0: 0.017, cam: 0.009, flex1: 0.32, solid: true });
      }
      break;
    }

    // 6) WILD / UNKEMPT — rugged tousled layers with solid under-mass & ragged bangs
    case 'wild': {
      hb.scalp({ na: 22, nr: 6, off: 0.009, vol: 0.012 });
      crownLocks(hb, sk, { count: 18, off: 0.016, lift: 0.0065, w0: 0.022, elEnd: 0.82, whirl: -0.2, cam: 0.0085 });
      hb.shell({ az0: 0.34, az1: TAU - 0.34, elTop: 0.8, off0: 0.010, flare: 0.022, yEnd: (a) => 1.62 - 0.08 * (a / PI), flexMax: 0.65, chest: true });
      for (let i = 0; i < 24; i++) {
        const az = 0.30 + (i / 23) * (TAU - 0.60);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const yEnd = 1.61 - 0.10 * (a / PI) + (h1(i * 5) - 0.5) * 0.055;
        drapeLock(hb, sk, az, 0.8 + h1(i + 13) * 0.38, yEnd, {
          segs: 7, off0: 0.013 + (i % 2) * 0.004, w0: 0.021,
          sweepAz: (h1(i + 2) - 0.5) * 0.26, flare: 0.026 + h1(i + 17) * 0.018,
          wave: 0.012, wFreq: 2.7, wPh: i * 1.9, cam: 0.0095, chest: a > 1.35, flex1: 0.74,
        });
      }
      for (let i = 0; i < 12; i++) {
        const az = -0.82 + (i / 11) * 1.64;
        scalpLock(hb, sk, az, 1.15, az + (h1(i + 41) - 0.5) * 0.34, 0.18 + h1(i + 61) * 0.18, { segs: 4, off: 0.0155, lift: 0.012, w0: 0.016, cam: 0.008, flex1: 0.32, solid: true });
      }
      break;
    }

    // 7) LONG LOOSE — parted crown + solid inner drape shell + 2 lush layers of sculpted waves
    case 'long': {
      const part = -0.08;
      hb.scalp({ na: 22, nr: 6, off: 0.0085, vol: 0.009, part });
      crownLocks(hb, sk, { count: 18, off: 0.0145, lift: 0.0055, w0: 0.023, elEnd: 0.84, part, cam: 0.008 });
      hb.shell({
        az0: 0.44, az1: TAU - 0.44, elTop: 0.82, off0: 0.009, flare: 0.016,
        yEnd: (a) => 1.565 - 0.135 * sm01(0.7, PI, a), flexMax: 0.86, chest: true,
      });
      // Inner hero layer
      for (let i = 0; i < 20; i++) {
        const az = 0.42 + (i / 19) * (TAU - 0.84);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const backK = sm01(0.7, PI, a);
        const yEnd = 1.56 - 0.14 * backK + (h1(i + 4) - 0.5) * 0.026;
        const side = az < PI ? 1 : -1;
        drapeLock(hb, sk, az, 0.92, yEnd, {
          segs: 8, off0: 0.0115, w0: 0.024,
          sweepAz: side * (a < 1.3 ? 0.18 : 0.04), flare: 0.018,
          wave: 0.0085, wFreq: 2.5, wPh: i * 1.1, cam: 0.0095, chest: true, flex1: 0.88,
        });
      }
      // Outer parted flowing locks
      for (let i = 0; i < 16; i++) {
        const az = 0.52 + (i / 15) * (TAU - 1.04);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const backK = sm01(0.65, PI, a);
        const yEnd = 1.54 - 0.15 * backK + (h1(i + 31) - 0.5) * 0.03;
        const side = az < PI ? 1 : -1;
        drapeLock(hb, sk, az, 1.18, yEnd, {
          segs: 8, off0: 0.017, w0: 0.021,
          sweepAz: side * (a < 1.4 ? 0.22 : 0.05), flare: 0.025,
          wave: 0.011, wFreq: 3.0, wPh: i * 1.9 + 0.7, cam: 0.0095, ao0: 0.62, chest: true, flex1: 0.96,
        });
      }
      break;
    }

    // 8) FLOWING — extra-long regal cascades past the shoulder blades with face-framing curtains
    case 'flowing': {
      const part = 0.0;
      hb.scalp({ na: 22, nr: 6, off: 0.009, vol: 0.010, part });
      crownLocks(hb, sk, { count: 18, off: 0.0155, lift: 0.006, w0: 0.024, elEnd: 0.84, part, cam: 0.0085 });
      hb.shell({
        az0: 0.42, az1: TAU - 0.42, elTop: 0.84, off0: 0.010, flare: 0.022,
        yEnd: (a) => 1.53 - 0.20 * sm01(0.6, PI, a), flexMax: 0.94, chest: true,
      });
      for (let i = 0; i < 20; i++) {
        const az = 0.40 + (i / 19) * (TAU - 0.80);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const backK = sm01(0.6, PI, a);
        const yEnd = 1.525 - 0.205 * backK + (h1(i + 8) - 0.5) * 0.028;
        const side = az < PI ? 1 : -1;
        drapeLock(hb, sk, az, 0.95, yEnd, {
          segs: 9, off0: 0.012, w0: 0.025,
          sweepAz: side * (a < 1.5 ? 0.24 : 0.06), flare: 0.024,
          wave: 0.011, wFreq: 3.1, wPh: i * 1.2, cam: 0.0095, chest: true, flex1: 0.94,
        });
      }
      for (let i = 0; i < 16; i++) {
        const az = 0.50 + (i / 15) * (TAU - 1.00);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const backK = sm01(0.6, PI, a);
        const yEnd = 1.495 - 0.215 * backK + (h1(i + 47) - 0.5) * 0.032;
        const side = az < PI ? 1 : -1;
        drapeLock(hb, sk, az, 1.22, yEnd, {
          segs: 9, off0: 0.018, w0: 0.021,
          sweepAz: side * (a < 1.5 ? 0.28 : 0.07), flare: 0.031,
          wave: 0.014, wFreq: 3.5, wPh: i * 2.1, cam: 0.010, ao0: 0.64, chest: true, flex1: 1.0,
        });
      }
      break;
    }

    // 9) BOUND UP / BUN — seamlessly connected volumetric braided chignon anchored flush to the skull
    case 'bun': {
      hb.scalp({ na: 22, nr: 6, off: 0.0065, vol: 0.005 });
      const bEl = hat ? -0.16 : 0.16;
      // Anchor knot flush on the skull surface so the bun sits solidly ON the head with zero air gap
      const knot = sk.pt(PI, bEl, 0.008);
      gatheredCrown(hb, sk, bEl, knot, 18);
      // Outward normal direction of the bun from skull center
      const bDir = [0, Math.sin(bEl), -Math.cos(bEl)];
      // Solid connecting pedestal embedded slightly into the skull + wrapped leather hair tie
      const ped = [knot[0] + bDir[0] * 0.004, knot[1] + bDir[1] * 0.004, knot[2] + bDir[2] * 0.004];
      hb.ellipsoid(ped, 0.034, 0.032, 0.024, { nu: 12, nv: 6, ao0: 0.50, ao1: 0.72, bias: -1 });
      const tiePos = [knot[0] + bDir[0] * 0.010, knot[1] + bDir[1] * 0.010, knot[2] + bDir[2] * 0.010];
      hb.tieBand(tiePos, bDir, 0.034, 0.032, 0.007, { bias: -1 });
      // Solid plump inner chignon core tucked right against the tie (zero see-through hollow!)
      const bc = [knot[0] + bDir[0] * 0.026, knot[1] + bDir[1] * 0.026, knot[2] + bDir[2] * 0.026];
      hb.ellipsoid(bc, 0.044, 0.041, 0.032, { nu: 14, nv: 8, ao0: 0.54, ao1: 0.80, bias: -1 });
      // Two thick interlocking 6-sided helical rope coils spiraling tightly around the chignon core
      // Local bun tangent frame: U = right (+X), V = up-tangent, W = bDir (outward)
      const vy = Math.cos(bEl), vz = Math.sin(bEl);
      for (let strand = 0; strand < 2; strand++) {
        const pts = [], rxs = [], rzs = [];
        const segs = 28, turns = 1.65, ph0 = strand * PI;
        for (let s = 0; s <= segs; s++) {
          const t = s / segs;
          const th = t * turns * TAU + ph0;
          // Spiral cleanly from tucked base around perimeter up to the apex
          const rad = 0.044 * (1 - 0.78 * Math.pow(t, 1.35)) + 0.005 * Math.sin(t * PI * 4);
          const out = -0.004 + 0.029 * Math.pow(t, 0.82) + 0.003 * Math.cos(t * PI * 6 + ph0);
          const lx = Math.cos(th) * rad;
          const ly = Math.sin(th) * rad * 0.93;
          pts.push([
            bc[0] + lx,
            bc[1] + ly * vy + out * bDir[1],
            bc[2] + ly * vz + out * bDir[2],
          ]);
          const r = (0.0155 - 0.0035 * t) * (0.9 + 0.14 * Math.sin(t * PI * 8));
          rxs.push(r); rzs.push(r * 0.88);
        }
        hb.tube(pts, rxs, rzs, {
          sides: 6, uScale: 1.6, vScale: 3.4, ao0: 0.64, ao1: 0.98,
          flex0: 0, flex1: 0.03, bias: -1, capStart: true, capEnd: true,
        });
      }
      // Soft loose face-framing temple wisps (responsive to wind & turning!)
      for (const side of [-1, 1]) {
        drapeLock(hb, sk, side * 0.92, 0.42, 1.66, {
          segs: 6, off0: 0.010, w0: 0.011, wave: 0.006, wFreq: 2.2, wPh: side * 1.1,
          flare: 0.009, cam: 0.0048, flex1: 0.58,
        });
      }
      break;
    }

    // 10) PONYTAIL — seamless gathered root + leather tie + solid inner core + lush layered cascade
    case 'ponytail': {
      hb.scalp({ na: 22, nr: 6, off: 0.0065, vol: 0.005 });
      const pEl = hat ? -0.10 : 0.08;
      const knot = sk.pt(PI, pEl, 0.008);
      gatheredCrown(hb, sk, pEl, knot, 18);
      // Solid root gather embedded directly into skull + wrapped leather tie band
      const tDir = [0, Math.sin(pEl) - 0.18, -Math.cos(pEl)];
      const tL = Math.hypot(...tDir); tDir[0] /= tL; tDir[1] /= tL; tDir[2] /= tL;
      const tiePos = [knot[0] + tDir[0] * 0.012, knot[1] + tDir[1] * 0.012, knot[2] + tDir[2] * 0.012];
      hb.ellipsoid([knot[0] + tDir[0] * 0.006, knot[1] + tDir[1] * 0.006, knot[2] + tDir[2] * 0.006], 0.028, 0.028, 0.024, { nu: 10, nv: 6, ao0: 0.52, ao1: 0.74, bias: -1 });
      hb.tieBand(tiePos, tDir, 0.025, 0.025, 0.009, { bias: -1 });
      // Central spline of the ponytail arching smoothly out from inside the tie and hanging clear of the back
      const tailLen = 0.34;
      const spinePt = (t) => {
        const arch = Math.sin(Math.min(1, t * 2.1) * PI * 0.5);
        return [
          tiePos[0],
          tiePos[1] + 0.016 * Math.sin(t * PI) * (1 - t) - tailLen * Math.pow(t, 1.14),
          tiePos[2] - 0.044 * arch - 0.042 * t,
        ];
      };
      // Solid tapered inner tail core (starts inside the tie band so zero gap is ever visible!)
      const corePts = [], coreRx = [], coreRz = [];
      for (let s = 0; s <= 10; s++) {
        const t = s / 10;
        corePts.push(spinePt(t));
        const r = 0.021 * (0.85 + 0.52 * Math.sin(t * PI * 0.72)) * (1 - 0.72 * t * t);
        coreRx.push(s === 10 ? 0.004 : r);
        coreRz.push(s === 10 ? 0.004 : r * 0.9);
      }
      hb.tube(corePts, coreRx, coreRz, {
        sides: 6, uScale: 2.0, vScale: 2.0, ao0: 0.48, ao1: 0.76,
        flex0: 0, flex1: 0.92, flexPow: 1.4, ph: 0.3, bias: -1, chest: true, capEnd: true,
      });
      // 14 thick volumetric cascading outer locks fanning out directly from inside the tie band
      for (let i = 0; i < 14; i++) {
        const ang = (i / 14) * TAU, layer = i % 2;
        const rx0 = Math.cos(ang) * (0.013 + layer * 0.008);
        const rz0 = Math.sin(ang) * (0.011 + layer * 0.007);
        const lenScale = 0.92 + h1(i + 17) * 0.18;
        const pts = [], ws = [];
        for (let s = 0; s <= 9; s++) {
          const t = s / 9;
          const sp = spinePt(Math.min(1, t * lenScale));
          const spread = 0.55 + 1.28 * Math.sin(t * PI * 0.74) * (1 - 0.32 * t);
          const wave = Math.sin(t * PI * 2.5 + i * 0.9) * 0.0075 * t;
          pts.push([
            sp[0] + rx0 * spread + wave,
            sp[1] + (s === 0 ? 0.002 : 0),
            sp[2] + rz0 * spread,
          ]);
          ws.push(s === 9 ? 0.001 : (0.0185 + layer * 0.003) * (0.68 + 0.46 * Math.sin(t * PI)) * (1 - 0.48 * t * t));
        }
        hb.lock(pts, ws, {
          out: [Math.cos(ang) * 0.55, 0.1, -0.82 + Math.sin(ang) * 0.25],
          cam: 0.009, back: 0.5, ao0: 0.58 + layer * 0.12, ao1: 0.98,
          chest: true, flex0: 0, flex1: 1.0, flexPow: 1.35, ph: 0.3 + i * 0.35, bias: -1,
        });
      }
      // Soft face-framing temple wisps + smooth swept forehead hairline blend
      for (let i = 0; i < 7; i++) {
        const az = -0.58 + (i / 6) * 1.16;
        scalpLock(hb, sk, az, hairlineEl(az) + 0.04, az * 1.12, 1.10, { segs: 4, off: 0.0105, lift: 0.0045, w0: 0.017, cam: 0.0055, flex1: 0.04, solid: true });
      }
      for (const side of [-1, 1]) {
        drapeLock(hb, sk, side * 0.9, 0.42, 1.66, {
          segs: 5, off0: 0.01, w0: 0.011, wave: 0.005, wFreq: 2.2, wPh: side,
          flare: 0.008, cam: 0.0048, flex1: 0.55,
        });
      }
      break;
    }

    // 11) BRAID — seamlessly connected plump 3D 3-strand Lissajous plait + ties + layered tassel
    case 'braid': {
      hb.scalp({ na: 22, nr: 6, off: 0.0065, vol: 0.005 });
      const bEl = -0.10;
      const knot = sk.pt(PI, bEl, 0.008);
      gatheredCrown(hb, sk, bEl, knot, 18);
      // Solid gathered root mass embedded flush into the nape so braid grows straight out of the hair mass
      const rootPos = [knot[0], knot[1] - 0.006, knot[2] - 0.006];
      hb.ellipsoid(rootPos, 0.032, 0.028, 0.026, { nu: 12, nv: 6, ao0: 0.52, ao1: 0.78, bias: -1 });
      hb.tieBand([knot[0], knot[1] - 0.014, knot[2] - 0.014], [0, -0.82, -0.57], 0.026, 0.023, 0.007, { bias: -1 });

      // Smooth spine curving cleanly down from nape root clear of upper back & clothes
      const plaitLen = 0.34;
      const braidSpine = (t) => {
        const y = rootPos[1] - 0.012 - plaitLen * t;
        // Curves gracefully backward over the trapezius/upper back (z ≈ -0.145 at mid-back)
        const z = rootPos[2] - 0.012 - 0.048 * Math.sin(Math.min(1, t * 1.45) * PI * 0.5) - 0.026 * t;
        return [rootPos[0], y, z];
      };

      // Subtle dark inner core down the upper plait so zero gaps can ever show between the 3 woven tubes
      const cPts = [], cRx = [], cRz = [];
      for (let s = 0; s <= 12; s++) {
        const t = s / 12;
        cPts.push(braidSpine(t));
        const r = 0.014 * (1 - 0.48 * t);
        cRx.push(r * 1.15); cRz.push(r * 0.85);
      }
      hb.tube(cPts, cRx, cRz, {
        sides: 6, uScale: 1.5, vScale: 2.5, ao0: 0.42, ao1: 0.62,
        flex0: 0, flex1: 0.88, flexPow: 1.35, ph: 0.5, bias: -1, chest: true,
      });

      // TRUE 3D 3-STRAND BRAID: 3 thick 6-sided helical Lissajous tubes intertwining cleanly!
      // x_k(t) = A(t) * sin(w*t + k*2pi/3), z_k(t) = B(t) * cos(2*w*t + k*4pi/3)
      const weaves = 4.6; // full weave cycles down the plait (~9.2 visible chevrons)
      const steps = 36;
      for (let strand = 0; strand < 3; strand++) {
        const phS = (strand / 3) * TAU;
        const pts = [], rxs = [], rzs = [];
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const sp = braidSpine(t);
          // Smoothly emerge from the central gather at t=0..0.08, then taper cleanly toward the bottom tie
          const env = sm01(0.0, 0.08, t) * (1 - 0.46 * t);
          const ampX = 0.019 * env;
          const ampZ = 0.0115 * env;
          const ang = t * weaves * TAU + phS;
          pts.push([
            sp[0] + Math.sin(ang) * ampX,
            sp[1],
            sp[2] + Math.cos(ang * 2) * ampZ,
          ]);
          const rad = (0.0138 - 0.0052 * t) * (0.86 + 0.14 * sm01(0.0, 0.08, t));
          rxs.push(rad * 1.08);
          rzs.push(rad * 0.92);
        }
        hb.tube(pts, rxs, rzs, {
          sides: 6, uScale: 1.4, vScale: 4.5, ao0: 0.64, ao1: 0.98,
          flex0: 0, flex1: 0.92, flexPow: 1.35, ph: 0.5, bias: -1, chest: true, capEnd: true,
        });
      }

      // Bottom leather tie band + plump 6-lock layered 3D tassel
      const endP = braidSpine(1.0);
      hb.tieBand(endP, [0, -1, -0.08], 0.0135, 0.0125, 0.007, { flex: 0.92, ph: 0.5, bias: -1, chest: true });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU, pts = [], ws = [];
        const len = 0.072 + h1(i + 13) * 0.022;
        for (let s = 0; s <= 5; s++) {
          const t = s / 5;
          const flare = 0.005 + 0.014 * Math.sin(t * PI * 0.72);
          pts.push([
            endP[0] + Math.cos(a) * flare,
            endP[1] - 0.003 - len * t,
            endP[2] + Math.sin(a) * flare * 0.85 - 0.006 * t,
          ]);
          ws.push(s === 5 ? 0.001 : 0.0115 * (0.72 + 0.35 * Math.sin(t * PI)) * (1 - 0.55 * t * t));
        }
        hb.lock(pts, ws, {
          out: [Math.cos(a) * 0.65, 0, -0.8 + Math.sin(a) * 0.3],
          cam: 0.0055, back: 0.5, ao0: 0.66, ao1: 0.98,
          chest: true, flex0: 0.92, flex1: 1.0, flexPow: 1.0, ph: 0.5 + i * 0.25, bias: -1,
        });
      }
      // Subtle temple wisps
      for (const side of [-1, 1]) {
        drapeLock(hb, sk, side * 0.92, 0.40, 1.675, {
          segs: 4, off0: 0.01, w0: 0.010, wave: 0.004, wFreq: 2.0, wPh: side,
          flare: 0.007, cam: 0.0045, flex1: 0.42,
        });
      }
      break;
    }

    // 12) HALF-UP — long medieval waves with upper temple & crown hair swept cleanly back into a leather-bound half-ponytail
    case 'halfup': {
      hb.scalp({ na: 22, nr: 6, off: 0.008, vol: 0.008 });
      crownLocks(hb, sk, { count: 16, off: 0.0135, lift: 0.0045, w0: 0.022, elEnd: 0.82, whirl: 0.08, cam: 0.007 });
      hb.shell({
        az0: 0.50, az1: TAU - 0.50, elTop: 0.72, off0: 0.009, flare: 0.017,
        yEnd: (a) => 1.56 - 0.16 * sm01(0.75, PI, a), flexMax: 0.86, chest: true,
      });
      // Lower loose flowing locks cascading over the back & shoulders
      for (let i = 0; i < 20; i++) {
        const az = 0.48 + (i / 19) * (TAU - 0.96);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const backK = sm01(0.72, PI, a);
        const yEnd = 1.555 - 0.165 * backK + (h1(i + 11) - 0.5) * 0.024;
        const side = az < PI ? 1 : -1;
        drapeLock(hb, sk, az, 0.68, yEnd, {
          segs: 8, off0: 0.012, w0: 0.023, sweepAz: side * (a < 1.3 ? 0.16 : 0.04),
          flare: 0.020, wave: 0.009, wFreq: 2.6, wPh: i * 1.15, cam: 0.009, chest: true, flex1: 0.88,
        });
      }
      // Pulled-back upper temple sweeps gathering into a leather tie at the back crown
      const kEl = hat ? -0.06 : 0.22;
      const knot = sk.pt(PI, kEl, 0.016);
      for (const side of [-1, 1]) {
        for (let k = 0; k < 5; k++) {
          const f = k / 4;
          const az0 = side * (0.48 + f * 0.68);
          const el0 = hairlineEl(az0) + 0.10 + f * 0.18;
          const pts = [], ws = [];
          for (let s = 0; s <= 6; s++) {
            const t = s / 6;
            const az = az0 + (side * PI - az0) * Math.pow(t, 1.05);
            const el = el0 + (kEl - el0) * t + 0.16 * Math.sin(t * PI);
            const sp = sk.pt(az, el, 0.0145 + 0.004 * Math.sin(t * PI));
            const b = sm01(0.72, 1.0, t) * 0.72;
            pts.push([sp[0] + (knot[0] - sp[0]) * b, sp[1] + (knot[1] - sp[1]) * b, sp[2] + (knot[2] - sp[2]) * b]);
            ws.push(0.018 * (1 - 0.35 * t));
          }
          hb.lock(pts, ws, { cam: 0.007, back: 0.45, ao0: 0.66, ao1: 0.96, flex0: 0, flex1: 0 });
        }
      }
      const tDir = [0, Math.sin(kEl) - 0.18, -Math.cos(kEl)];
      const tL = Math.hypot(...tDir); tDir[0] /= tL; tDir[1] /= tL; tDir[2] /= tL;
      const tieP = [knot[0] + tDir[0] * 0.008, knot[1] + tDir[1] * 0.008, knot[2] + tDir[2] * 0.008];
      hb.ellipsoid(knot, 0.024, 0.022, 0.020, { nu: 10, nv: 6, ao0: 0.54, ao1: 0.78, bias: -1 });
      hb.tieBand(tieP, tDir, 0.022, 0.020, 0.008, { bias: -1 });
      // Upper arching half-tail flowing smoothly right over the loose back waves (zero air gap!)
      for (let i = 0; i < 9; i++) {
        const ang = (i / 9) * TAU;
        const rx0 = Math.cos(ang) * 0.015, rz0 = Math.sin(ang) * 0.010;
        const pts = [], ws = [];
        const len = 0.27 + h1(i + 29) * 0.05;
        for (let s = 0; s <= 8; s++) {
          const t = s / 8;
          const arch = Math.sin(Math.min(1, t * 2.0) * PI * 0.5);
          const spread = 0.55 + 1.35 * Math.sin(t * PI * 0.75);
          pts.push([
            tieP[0] + rx0 * spread + Math.sin(t * PI * 2.4 + i) * 0.007 * t,
            tieP[1] + 0.008 * Math.sin(t * PI) * (1 - t) - len * Math.pow(t, 1.12),
            tieP[2] - 0.018 * arch - 0.044 * t + rz0 * spread * 0.6,
          ]);
          ws.push(s === 8 ? 0.001 : 0.0175 * (0.7 + 0.4 * Math.sin(t * PI)) * (1 - 0.45 * t * t));
        }
        hb.lock(pts, ws, { out: [Math.cos(ang) * 0.5, 0.1, -0.85], cam: 0.008, back: 0.5, ao0: 0.64, ao1: 0.98, chest: true, flex0: 0, flex1: 0.96, flexPow: 1.4, ph: 0.4 + i * 0.4, bias: -1 });
      }
      // Soft face-framing temple wisps
      for (const side of [-1, 1]) {
        drapeLock(hb, sk, side * 0.78, 0.46, 1.63, { segs: 6, off0: 0.011, w0: 0.012, wave: 0.007, wFreq: 2.2, wPh: side * 1.3, flare: 0.009, cam: 0.0055, flex1: 0.62 });
      }
      break;
    }

    // 13) TWIN BRAIDS — center-parted crown with TWO lush 3-strand Lissajous braids draping cleanly over both shoulders!
    case 'twinbraids': {
      hb.scalp({ na: 22, nr: 6, off: 0.0075, vol: 0.007, part: 0 });
      crownLocks(hb, sk, { count: 16, off: 0.013, lift: 0.0045, w0: 0.022, elEnd: 0.82, part: 0, cam: 0.007 });
      for (const side of [-1, 1]) {
        const kAz = side * 2.15, kEl = -0.14;
        const knot = sk.pt(kAz, kEl, 0.010);
        // Sweeping crown & back locks feeding cleanly into each side nape gather
        for (let i = 0; i < 9; i++) {
          const f = i / 8;
          const az0 = side * (0.28 + f * (PI - 0.30));
          const el0 = hairlineEl(az0) + 0.06;
          const pts = [], ws = [];
          for (let s = 0; s <= 6; s++) {
            const t = s / 6;
            const az = az0 + (kAz - az0) * Math.pow(t, 1.1);
            const el = el0 + (kEl - el0) * t + 0.28 * Math.sin(t * PI);
            const sp = sk.pt(az, Math.min(1.50, el), 0.012 + 0.004 * Math.sin(t * PI));
            const b = sm01(0.74, 1.0, t) * 0.68;
            pts.push([sp[0] + (knot[0] - sp[0]) * b, sp[1] + (knot[1] - sp[1]) * b, sp[2] + (knot[2] - sp[2]) * b]);
            ws.push(0.021 * (1 - 0.34 * t));
          }
          hb.lock(pts, ws, { cam: 0.007, back: 0.45, ao0: 0.64, ao1: 0.94, flex0: 0, flex1: 0 });
        }
        const rootP = [knot[0] + side * 0.006, knot[1] - 0.010, knot[2] + 0.004];
        hb.ellipsoid(rootP, 0.025, 0.024, 0.022, { nu: 10, nv: 6, ao0: 0.52, ao1: 0.78, bias: 0.5 });
        hb.tieBand([rootP[0] + side * 0.004, rootP[1] - 0.010, rootP[2] + 0.006], [side * 0.22, -0.94, 0.24], 0.021, 0.019, 0.006, { bias: 0.5 });
        // Spine gliding smoothly over the trapezius & resting neatly inward across the front collarbone (zero floating gap!)
        const pLen = 0.33;
        const bSpine = (t) => [
          rootP[0] + side * (0.032 * Math.sin(Math.min(1, t * 1.9) * PI * 0.5) - 0.028 * Math.pow(t, 1.3)),
          rootP[1] - 0.010 - pLen * t,
          rootP[2] + 0.008 + 0.096 * Math.pow(Math.sin(Math.min(1, t * 1.35) * PI * 0.5), 1.35) + 0.012 * t,
        ];
        // Inner core + 3 interlocking 3D strands
        const cPts = [], cRx = [], cRz = [];
        for (let s = 0; s <= 10; s++) {
          const t = s / 10; cPts.push(bSpine(t));
          const r = 0.0115 * (1 - 0.45 * t); cRx.push(r * 1.1); cRz.push(r * 0.9);
        }
        hb.tube(cPts, cRx, cRz, { sides: 5, uScale: 1.4, vScale: 2.2, ao0: 0.44, ao1: 0.64, flex0: 0, flex1: 0.72, flexPow: 1.4, ph: side * 1.2, bias: 0.85, chest: true });
        const weaves = 4.2, steps = 30;
        for (let strand = 0; strand < 3; strand++) {
          const phS = (strand / 3) * TAU + (side > 0 ? 0 : 1.1);
          const pts = [], rxs = [], rzs = [];
          for (let s = 0; s <= steps; s++) {
            const t = s / steps, sp = bSpine(t);
            const env = sm01(0, 0.09, t) * (1 - 0.44 * t);
            const ang = t * weaves * TAU + phS;
            pts.push([sp[0] + Math.sin(ang) * 0.0155 * env, sp[1], sp[2] + Math.cos(ang * 2) * 0.010 * env]);
            const rad = (0.0115 - 0.0042 * t) * (0.86 + 0.14 * sm01(0, 0.08, t));
            rxs.push(rad * 1.06); rzs.push(rad * 0.92);
          }
          hb.tube(pts, rxs, rzs, { sides: 5, uScale: 1.3, vScale: 4.0, ao0: 0.64, ao1: 0.98, flex0: 0, flex1: 0.76, flexPow: 1.4, ph: side * 1.2, bias: 0.85, chest: true, capEnd: true });
        }
        const endP = bSpine(1.0);
        hb.tieBand(endP, [0, -1, 0.06], 0.0115, 0.0105, 0.006, { flex: 0.76, ph: side * 1.2, bias: 0.85, chest: true });
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU, pts = [], ws = [];
          const tLen = 0.056 + h1(i * 13 + side * 7) * 0.018;
          for (let s = 0; s <= 4; s++) {
            const t = s / 4, fl = 0.004 + 0.011 * Math.sin(t * PI * 0.72);
            pts.push([endP[0] + Math.cos(a) * fl, endP[1] - 0.002 - tLen * t, endP[2] + Math.sin(a) * fl * 0.85]);
            ws.push(s === 4 ? 0.001 : 0.0095 * (0.72 + 0.34 * Math.sin(t * PI)) * (1 - 0.52 * t * t));
          }
          hb.lock(pts, ws, { out: [Math.cos(a) * 0.6, 0, Math.max(0.3, Math.sin(a) * 0.6)], cam: 0.0048, back: 0.5, ao0: 0.66, ao1: 0.98, chest: true, flex0: 0.76, flex1: 0.86, ph: side * 1.2 + i * 0.3, bias: 0.85 });
        }
        // Soft face-framing wisps
        drapeLock(hb, sk, side * 0.74, 0.44, 1.66, { segs: 5, off0: 0.010, w0: 0.011, wave: 0.005, wFreq: 2.2, wPh: side, flare: 0.008, cam: 0.0048, flex1: 0.52 });
      }
      break;
    }

    // 14) HIGH PONYTAIL — sleek swept-up crown into a tall arching dynamic ponytail at the upper back crown
    case 'highponytail': {
      hb.scalp({ na: 22, nr: 6, off: 0.007, vol: 0.006 });
      const pEl = hat ? 0.02 : 0.62;
      const knot = sk.pt(PI, pEl, 0.009);
      gatheredCrown(hb, sk, pEl, knot, 20);
      const tDir = [0, Math.sin(pEl) + 0.22, -Math.cos(pEl)];
      const tL = Math.hypot(...tDir); tDir[0] /= tL; tDir[1] /= tL; tDir[2] /= tL;
      const tiePos = [knot[0] + tDir[0] * 0.013, knot[1] + tDir[1] * 0.013, knot[2] + tDir[2] * 0.013];
      hb.ellipsoid([knot[0] + tDir[0] * 0.007, knot[1] + tDir[1] * 0.007, knot[2] + tDir[2] * 0.007], 0.029, 0.029, 0.025, { nu: 10, nv: 6, ao0: 0.52, ao1: 0.76, bias: -1 });
      hb.tieBand(tiePos, tDir, 0.026, 0.026, 0.009, { bias: -1 });
      const tailLen = 0.40;
      const spinePt = (t) => {
        const upArc = Math.sin(Math.min(1, t * 2.8) * PI * 0.75) * 0.056 * (1 - t);
        const outArc = Math.sin(Math.min(1, t * 1.9) * PI * 0.5) * 0.072;
        return [tiePos[0], tiePos[1] + upArc - tailLen * Math.pow(t, 1.24), tiePos[2] - outArc - 0.036 * t];
      };
      const corePts = [], coreRx = [], coreRz = [];
      for (let s = 0; s <= 11; s++) {
        const t = s / 11; corePts.push(spinePt(t));
        const r = 0.022 * (0.85 + 0.56 * Math.sin(t * PI * 0.7)) * (1 - 0.74 * t * t);
        coreRx.push(s === 11 ? 0.004 : r); coreRz.push(s === 11 ? 0.004 : r * 0.9);
      }
      hb.tube(corePts, coreRx, coreRz, { sides: 6, uScale: 2.0, vScale: 2.2, ao0: 0.50, ao1: 0.78, flex0: 0, flex1: 0.95, flexPow: 1.3, ph: 0.6, bias: -1, chest: true, capEnd: true });
      for (let i = 0; i < 14; i++) {
        const ang = (i / 14) * TAU, layer = i % 2;
        const rx0 = Math.cos(ang) * (0.015 + layer * 0.009);
        const rz0 = Math.sin(ang) * (0.012 + layer * 0.008);
        const lenScale = 0.90 + h1(i + 37) * 0.20;
        const pts = [], ws = [];
        for (let s = 0; s <= 10; s++) {
          const t = s / 10, sp = spinePt(Math.min(1, t * lenScale));
          const spread = 0.55 + 1.38 * Math.sin(t * PI * 0.72) * (1 - 0.30 * t);
          const wave = Math.sin(t * PI * 2.8 + i * 0.95) * 0.0085 * t;
          pts.push([sp[0] + rx0 * spread + wave, sp[1] + (s === 0 ? 0.003 : 0), sp[2] + rz0 * spread]);
          ws.push(s === 10 ? 0.001 : (0.019 + layer * 0.003) * (0.70 + 0.45 * Math.sin(t * PI)) * (1 - 0.48 * t * t));
        }
        hb.lock(pts, ws, { out: [Math.cos(ang) * 0.55, 0.14, -0.82 + Math.sin(ang) * 0.22], cam: 0.009, back: 0.5, ao0: 0.60 + layer * 0.12, ao1: 0.98, chest: true, flex0: 0, flex1: 1.0, flexPow: 1.3, ph: 0.6 + i * 0.35, bias: -1 });
      }
      for (const side of [-1, 1]) {
        drapeLock(hb, sk, side * 0.84, 0.46, 1.655, { segs: 5, off0: 0.010, w0: 0.011, wave: 0.006, wFreq: 2.2, wPh: side * 1.4, flare: 0.008, cam: 0.0048, flex1: 0.58 });
      }
      break;
    }

    // 15) TOPKNOT — cropped warrior sides & nape with crown swept high into a coiled leather-bound topknot!
    case 'topknot': {
      // Tightly buzzed lower skull sides & nape
      hb.scalp({ na: 22, nr: 5, off: 0.0048, vol: 0.0035 });
      const kEl = hat ? 0.16 : 1.08;
      const knot = sk.pt(PI, kEl, 0.010);
      // Upper crown locks pulled briskly up into the warrior topknot
      for (let i = 0; i < 16; i++) {
        const az = (i / 16) * TAU;
        const el0 = Math.max(0.36, hairlineEl(az) + 0.24);
        const pts = [], ws = [];
        for (let s = 0; s <= 5; s++) {
          const t = s / 5;
          const a = az + (PI - az) * Math.pow(t, 1.25);
          const el = el0 + (kEl - el0) * t + 0.24 * Math.sin(t * PI);
          const sp = sk.pt(a, Math.min(1.54, el), 0.0105 + 0.004 * Math.sin(t * PI));
          const b = sm01(0.70, 1.0, t) * 0.72;
          pts.push([sp[0] + (knot[0] - sp[0]) * b, sp[1] + (knot[1] - sp[1]) * b, sp[2] + (knot[2] - sp[2]) * b]);
          ws.push(0.019 * (1 - 0.38 * t));
        }
        hb.lock(pts, ws, { cam: 0.0068, back: 0.45, ao0: 0.64, ao1: 0.94, flex0: 0, flex1: 0 });
      }
      const kDir = [0, Math.sin(kEl), -Math.cos(kEl)];
      hb.ellipsoid([knot[0] + kDir[0] * 0.006, knot[1] + kDir[1] * 0.006, knot[2] + kDir[2] * 0.006], 0.028, 0.026, 0.026, { nu: 10, nv: 6, ao0: 0.54, ao1: 0.78, bias: -1 });
      const tieP = [knot[0] + kDir[0] * 0.014, knot[1] + kDir[1] * 0.014, knot[2] + kDir[2] * 0.014];
      hb.tieBand(tieP, kDir, 0.024, 0.024, 0.011, { bias: -1 });
      // Sculpted coiled warrior knot loop + short dynamic tail plume
      const knotC = [tieP[0] + kDir[0] * 0.022, tieP[1] + kDir[1] * 0.022, tieP[2] + kDir[2] * 0.022];
      hb.ellipsoid(knotC, 0.032, 0.028, 0.030, { nu: 12, nv: 7, ao0: 0.58, ao1: 0.86, bias: -1 });
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * TAU;
        const pts = [], ws = [];
        const len = 0.135 + h1(i + 41) * 0.035;
        for (let s = 0; s <= 6; s++) {
          const t = s / 6;
          const arch = Math.sin(Math.min(1, t * 2.2) * PI * 0.65);
          const spr = 0.010 + 0.018 * Math.sin(t * PI * 0.75);
          pts.push([
            tieP[0] + Math.cos(ang) * spr,
            tieP[1] + 0.038 * arch - len * t * t,
            tieP[2] - 0.048 * Math.sin(t * PI * 0.6) - 0.055 * t + Math.sin(ang) * spr * 0.65,
          ]);
          ws.push(s === 6 ? 0.001 : 0.0155 * (0.7 + 0.4 * Math.sin(t * PI)) * (1 - 0.48 * t * t));
        }
        hb.lock(pts, ws, { out: [Math.cos(ang) * 0.5, 0.35, -0.78], cam: 0.0075, back: 0.5, ao0: 0.64, ao1: 0.98, flex0: 0, flex1: 0.72, flexPow: 1.4, ph: i * 0.5, bias: -1 });
      }
      break;
    }

    // 16) WARRIOR BRAID (VIKING) — closely-cropped sides with a bold central mohawk-ridge 3-strand braid + twin temple accent plaits!
    case 'vikingbraid': {
      // Short buzzed undercap on temples & lower sides
      hb.scalp({ na: 22, nr: 5, off: 0.0046, vol: 0.003 });
      // Central raised braided spine running from front hairline over the crown apex all the way down the back!
      const spinePt = (t) => {
        if (t <= 0.52) {
          const u = t / 0.52;
          // Sweep from front brow (az=0, el=0.62) over top (el=PI/2) to nape (az=PI, el=-0.12)
          const th = 0.62 + u * (PI - 0.62 + 0.12);
          const az = th <= PI * 0.5 ? 0 : PI;
          const el = th <= PI * 0.5 ? th : PI - th;
          return sk.pt(az, el, 0.017 + 0.005 * Math.sin(u * PI));
        }
        const v = (t - 0.52) / 0.48;
        const nape = sk.pt(PI, -0.12, 0.017);
        return [nape[0], nape[1] - 0.30 * v, nape[2] - 0.042 * Math.sin(Math.min(1, v * 1.6) * PI * 0.5) - 0.026 * v];
      };
      // Dark inner core along the mohawk-braid ridge
      const cPts = [], cRx = [], cRz = [];
      for (let s = 0; s <= 18; s++) {
        const t = s / 18; cPts.push(spinePt(t));
        const r = 0.016 * (0.72 + 0.34 * Math.sin(t * PI * 0.7)) * (1 - 0.42 * Math.max(0, t - 0.5));
        cRx.push(r * 1.25); cRz.push(r * 0.85);
      }
      hb.tube(cPts, cRx, cRz, { sides: 6, uScale: 1.5, vScale: 3.5, ao0: 0.44, ao1: 0.66, flexFn: (t) => (t > 0.52 ? Math.pow((t - 0.52) / 0.48, 1.4) * 0.84 : 0), ph: 0.4, bias: -1, chest: true });
      // 3 thick interwoven Lissajous tubes forming the full head-to-back warrior plait
      const weaves = 7.4, steps = 54;
      for (let strand = 0; strand < 3; strand++) {
        const phS = (strand / 3) * TAU;
        const pts = [], rxs = [], rzs = [];
        for (let s = 0; s <= steps; s++) {
          const t = s / steps, sp = spinePt(t);
          const env = sm01(0, 0.08, t) * (1 - 0.42 * Math.max(0, t - 0.52) / 0.48);
          const ang = t * weaves * TAU + phS;
          // Outward vector flips smoothly from +Y on top of crown to -Z down the back
          const backF = sm01(0.32, 0.58, t);
          const ny = 1 - backF, nz = -backF;
          const nl = Math.hypot(ny, nz) || 1;
          const bAmp = 0.0115 * env * Math.cos(ang * 2);
          pts.push([sp[0] + Math.sin(ang) * 0.022 * env, sp[1] + (ny / nl) * bAmp, sp[2] + (nz / nl) * bAmp]);
          const rad = (0.0145 - 0.0048 * Math.max(0, t - 0.52) / 0.48) * (0.8 + 0.2 * sm01(0, 0.08, t));
          rxs.push(rad * 1.12); rzs.push(rad * 0.88);
        }
        hb.tube(pts, rxs, rzs, { sides: 5, uScale: 1.4, vScale: 6.0, ao0: 0.66, ao1: 0.98, flexFn: (t) => (t > 0.52 ? Math.pow((t - 0.52) / 0.48, 1.4) * 0.88 : 0), ph: 0.4, bias: -1, chest: true, capStart: true, capEnd: true });
      }
      // Brass & leather cuffs along the hanging tail + tassel
      const napeP = spinePt(0.54), midP = spinePt(0.76), endP = spinePt(1.0);
      hb.tieBand(napeP, [0, -0.88, -0.45], 0.024, 0.021, 0.006, { reg: REG.leather, det: 4, bias: -1 });
      hb.tieBand(midP, [0, -0.98, -0.18], 0.018, 0.016, 0.005, { reg: REG.brass, det: 2, flex: 0.42, ph: 0.4, bias: -1, chest: true });
      hb.tieBand(endP, [0, -1, -0.06], 0.013, 0.012, 0.006, { reg: REG.brass, det: 2, flex: 0.88, ph: 0.4, bias: -1, chest: true });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU, pts = [], ws = [];
        const tLen = 0.064 + h1(i + 51) * 0.02;
        for (let s = 0; s <= 4; s++) {
          const t = s / 4, fl = 0.004 + 0.012 * Math.sin(t * PI * 0.72);
          pts.push([endP[0] + Math.cos(a) * fl, endP[1] - 0.002 - tLen * t, endP[2] + Math.sin(a) * fl * 0.85]);
          ws.push(s === 4 ? 0.001 : 0.0105 * (0.75 + 0.3 * Math.sin(t * PI)) * (1 - 0.5 * t * t));
        }
        hb.lock(pts, ws, { out: [Math.cos(a) * 0.6, 0, -0.8 + Math.sin(a) * 0.3], cam: 0.005, back: 0.5, ao0: 0.66, ao1: 0.98, chest: true, flex0: 0.88, flex1: 0.98, ph: 0.4 + i * 0.3, bias: -1 });
      }
      // Twin slender braided side-temple accent cornrows feeding back into the nape tie
      for (const side of [-1, 1]) {
        const tPts = [], tR = [];
        for (let s = 0; s <= 12; s++) {
          const t = s / 12;
          const az = side * (0.62 + t * (PI - 0.78));
          const el = 0.54 - 0.64 * t + 0.14 * Math.sin(t * PI);
          const sp = sk.pt(az, el, 0.011 + 0.003 * Math.sin(t * PI * 8));
          tPts.push(sp);
          tR.push(0.0075 * (0.82 + 0.24 * Math.sin(t * PI * 10)));
        }
        hb.tube(tPts, tR, tR, { sides: 5, uScale: 1.2, vScale: 3.0, ao0: 0.62, ao1: 0.92, capStart: true, capEnd: true });
      }
      break;
    }

    // 17) CROWN BRAID — regal woven medieval 3-strand halo braid perched gracefully high on the crown with soft bangs & temple curls!
    case 'crownedbraid': {
      hb.scalp({ na: 22, nr: 6, off: 0.008, vol: 0.0085, part: 0 });
      crownLocks(hb, sk, { count: 16, off: 0.0135, lift: 0.0045, w0: 0.022, elEnd: 0.72, part: 0, cam: 0.0068 });
      // Smooth gathered hair sweeping gracefully up from nape & temples into the elevated halo crown
      for (let i = 0; i < 20; i++) {
        const az = 0.42 + (i / 19) * (TAU - 0.84);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const elHalo = 0.74 - 0.46 * sm01(0.25, PI, a);
        scalpLock(hb, sk, az, hairlineEl(az) + 0.02, az + (az < PI ? 0.12 : -0.12), elHalo + 0.03, { segs: 4, off: 0.0105, lift: 0.0045, w0: 0.020, cam: 0.006, flex1: 0.05, solid: true });
      }
      // Soft parted forehead waves peeking cleanly below the elevated diadem braid
      for (const side of [-1, 1]) {
        for (let i = 0; i < 5; i++) {
          const az0 = side * (0.04 + i * 0.14);
          scalpLock(hb, sk, az0, 0.74, az0 + side * 0.20, 0.30 + i * 0.025, { segs: 4, off: 0.0115, lift: 0.0045, w0: 0.018, cam: 0.0055, flex1: 0.12, solid: true });
        }
      }
      // Snug, sculpted 3-strand woven halo diadem resting high across the crown (el ~ 0.74 front -> 0.28 nape)
      const haloPt = (t) => {
        const az = t * TAU;
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const el = 0.74 - 0.46 * sm01(0.25, PI, a);
        return sk.pt(az, el, 0.013);
      };
      const weaves = 9.0, steps = 60;
      for (let strand = 0; strand < 3; strand++) {
        const phS = (strand / 3) * TAU;
        const pts = [], rxs = [], rzs = [];
        for (let s = 0; s <= steps; s++) {
          const t = s / steps, az = t * TAU, sp = haloPt(t);
          const ang = t * weaves * TAU + phS;
          const outAmp = 0.0060 * Math.cos(ang * 2);
          const upAmp = 0.0105 * Math.sin(ang);
          pts.push([sp[0] + Math.sin(az) * outAmp, sp[1] + upAmp, sp[2] + Math.cos(az) * outAmp]);
          rxs.push(0.0095); rzs.push(0.0080);
        }
        hb.tube(pts, rxs, rzs, { sides: 5, uScale: 1.3, vScale: 7.5, ao0: 0.66, ao1: 0.98 });
      }
      // Delicate temple wisps tucked closely beside the ears (never floating away from cheeks)
      for (const side of [-1, 1]) {
        for (let k = 0; k < 2; k++) {
          const az0 = side * (1.04 + k * 0.18);
          const p0 = sk.pt(az0, 0.42, 0.010), p1 = sk.pt(az0 + side * 0.06, 0.06, 0.008);
          const p2 = [p1[0] + side * 0.002, p1[1] - 0.032 - k * 0.012, p1[2] + 0.008];
          const p3 = [p2[0] - side * 0.003, p2[1] - 0.026 - k * 0.010, p2[2] + 0.005];
          hb.lock([p0, p1, p2, p3], [0.009, 0.011, 0.008, 0.001], {
            cam: 0.0042, back: 0.45, ao0: 0.64, ao1: 0.96, flex0: 0.05, flex1: 0.36, flexPow: 1.6,
          });
        }
      }
      break;
    }

    // 18) SIDE BRAID — deep side-parted lush locks swept asymmetrically into a single thick front-shoulder plait!
    case 'sidebraid': {
      const part = -0.44;
      hb.scalp({ na: 22, nr: 6, off: 0.0085, vol: 0.0085, part });
      crownLocks(hb, sk, { count: 16, off: 0.014, lift: 0.005, w0: 0.023, elEnd: 0.82, part, cam: 0.0075 });
      const kAz = 1.95, kEl = -0.14; // gathers cleanly behind left ear
      const knot = sk.pt(kAz, kEl, 0.011);
      // Sweeping asymmetric crown & back locks pulling over to the left shoulder gather
      for (let i = 0; i < 18; i++) {
        const az0 = -0.42 + (i / 17) * (TAU - 0.55);
        const el0 = hairlineEl(az0) + 0.05;
        // Shortest angular sweep around the back of the head toward kAz = 1.95
        let dAz = kAz - az0;
        if (az0 < part) dAz = kAz - (az0 + TAU);
        const pts = [], ws = [];
        for (let s = 0; s <= 6; s++) {
          const t = s / 6;
          const az = az0 + dAz * Math.pow(t, 1.08);
          const el = el0 + (kEl - el0) * t + 0.24 * Math.sin(t * PI);
          const sp = sk.pt(az, Math.min(1.52, el), 0.0125 + 0.004 * Math.sin(t * PI));
          const b = sm01(0.75, 1.0, t) * 0.72;
          pts.push([sp[0] + (knot[0] - sp[0]) * b, sp[1] + (knot[1] - sp[1]) * b, sp[2] + (knot[2] - sp[2]) * b]);
          ws.push(0.022 * (1 - 0.34 * t));
        }
        hb.lock(pts, ws, { cam: 0.0072, back: 0.45, ao0: 0.64, ao1: 0.94, flex0: 0, flex1: 0 });
      }
      // Graceful side-swept forehead bang sweeping across from the deep part
      for (let i = 0; i < 6; i++) {
        const az = part + 0.06 + i * 0.14;
        scalpLock(hb, sk, part + 0.04, 1.04, az + 0.24, 0.25 + i * 0.02, { segs: 4, off: 0.0145, lift: 0.009, w0: 0.017, cam: 0.007, flex1: 0.28, solid: true });
      }
      const rootP = [knot[0] + 0.006, knot[1] - 0.010, knot[2] + 0.006];
      hb.ellipsoid(rootP, 0.029, 0.027, 0.025, { nu: 10, nv: 6, ao0: 0.54, ao1: 0.80, bias: 0.85 });
      hb.tieBand([rootP[0] + 0.004, rootP[1] - 0.010, rootP[2] + 0.008], [0.18, -0.94, 0.28], 0.024, 0.021, 0.007, { bias: 0.85 });
      // Thick plush 3-strand Lissajous braid gliding smoothly inward across the left collarbone!
      const pLen = 0.35;
      const bSpine = (t) => [
        rootP[0] + 0.022 * Math.sin(Math.min(1, t * 1.9) * PI * 0.5) - 0.044 * Math.pow(t, 1.25),
        rootP[1] - 0.010 - pLen * t,
        rootP[2] + 0.010 + 0.100 * Math.pow(Math.sin(Math.min(1, t * 1.35) * PI * 0.5), 1.35) + 0.014 * t,
      ];
      const cPts = [], cRx = [], cRz = [];
      for (let s = 0; s <= 12; s++) {
        const t = s / 12; cPts.push(bSpine(t));
        const r = 0.014 * (1 - 0.46 * t); cRx.push(r * 1.12); cRz.push(r * 0.88);
      }
      hb.tube(cPts, cRx, cRz, { sides: 6, uScale: 1.5, vScale: 2.4, ao0: 0.44, ao1: 0.64, flex0: 0, flex1: 0.78, flexPow: 1.4, ph: 0.7, bias: 0.88, chest: true });
      const weaves = 4.5, steps = 34;
      for (let strand = 0; strand < 3; strand++) {
        const phS = (strand / 3) * TAU;
        const pts = [], rxs = [], rzs = [];
        for (let s = 0; s <= steps; s++) {
          const t = s / steps, sp = bSpine(t);
          const env = sm01(0, 0.08, t) * (1 - 0.44 * t);
          const ang = t * weaves * TAU + phS;
          pts.push([sp[0] + Math.sin(ang) * 0.0185 * env, sp[1], sp[2] + Math.cos(ang * 2) * 0.0115 * env]);
          const rad = (0.0135 - 0.005 * t) * (0.86 + 0.14 * sm01(0, 0.08, t));
          rxs.push(rad * 1.08); rzs.push(rad * 0.90);
        }
        hb.tube(pts, rxs, rzs, { sides: 5, uScale: 1.4, vScale: 4.4, ao0: 0.64, ao1: 0.98, flex0: 0, flex1: 0.82, flexPow: 1.4, ph: 0.7, bias: 0.88, chest: true, capEnd: true });
      }
      const endP = bSpine(1.0);
      hb.tieBand(endP, [0, -1, 0.06], 0.013, 0.012, 0.007, { flex: 0.82, ph: 0.7, bias: 0.88, chest: true });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU, pts = [], ws = [];
        const tLen = 0.068 + h1(i + 67) * 0.02;
        for (let s = 0; s <= 5; s++) {
          const t = s / 5, fl = 0.004 + 0.013 * Math.sin(t * PI * 0.72);
          pts.push([endP[0] + Math.cos(a) * fl, endP[1] - 0.002 - tLen * t, endP[2] + Math.sin(a) * fl * 0.85]);
          ws.push(s === 5 ? 0.001 : 0.011 * (0.72 + 0.35 * Math.sin(t * PI)) * (1 - 0.54 * t * t));
        }
        hb.lock(pts, ws, { out: [Math.cos(a) * 0.6, 0, Math.max(0.3, Math.sin(a) * 0.6)], cam: 0.0052, back: 0.5, ao0: 0.66, ao1: 0.98, chest: true, flex0: 0.82, flex1: 0.92, ph: 0.7 + i * 0.3, bias: 0.88 });
      }
      break;
    }

    // 19) SWEPT BACK (SLICKBACK) — noble knightly / aristocratic medium-length waves combed cleanly off the forehead
    case 'slickback': {
      hb.scalp({ na: 22, nr: 6, off: 0.009, vol: 0.010 });
      // Sculpted heroic front-to-back pompadour sweep off the forehead right over the crown to the nape!
      for (let i = 0; i < 14; i++) {
        const f = i / 13 - 0.5; // -0.5 .. +0.5 across forehead
        const az0 = f * 1.48;
        const az1 = Math.sign(az0 || 1) * (PI - Math.abs(f) * 0.95);
        const pts = [], ws = [];
        for (let s = 0; s <= 8; s++) {
          const t = s / 8;
          // Arc over the top of the head cleanly from front hairline back to upper nape
          const th = 0.44 + t * (PI - 0.44 + 0.16);
          const lat = f * 0.78 * (1 + 0.18 * Math.sin(t * PI));
          const elBase = th <= PI * 0.5 ? th : PI - th;
          const azBase = th <= PI * 0.5 ? 0 : PI;
          const az = Math.atan2(Math.sin(lat), Math.cos(lat) * (azBase === 0 ? 1 : -1) * Math.cos(elBase));
          const el = Math.asin(clamp(Math.sin(elBase) * Math.cos(lat), -0.95, 0.99));
          const lift = 0.0135 + 0.0115 * Math.sin(Math.min(1, t * 1.45) * PI) * (1 - Math.abs(f) * 0.5);
          pts.push(sk.pt(az, el, lift));
          ws.push(s === 8 ? 0.002 : 0.022 * (0.78 + 0.32 * Math.sin(t * PI)) * (1 - 0.35 * t * t));
        }
        hb.lock(pts, ws, { cam: 0.008, back: 0.45, ao0: 0.66, ao1: 0.98, flex0: 0, flex1: 0.24, flexPow: 2.0 });
      }
      // Swept-back side temple waves tucking neatly around ears and flowing into layered collar-length nape
      hb.shell({ az0: 1.15, az1: TAU - 1.15, elTop: 0.62, off0: 0.009, flare: 0.014, yEnd: (a) => 1.62 - 0.025 * sm01(1.3, PI, a), flexMax: 0.42 });
      for (const side of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const f = i / 5;
          const az0 = side * (0.72 + f * 0.52);
          const el0 = hairlineEl(az0) + 0.06 + f * 0.12;
          scalpLock(hb, sk, az0, el0, side * (2.25 + f * 0.45), -0.14 - f * 0.14, { segs: 5, off: 0.0125, lift: 0.007, w0: 0.020, cam: 0.0075, flex1: 0.26, solid: true });
        }
      }
      for (let i = 0; i < 14; i++) {
        const az = 1.45 + (i / 13) * (TAU - 2.90);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const yEnd = 1.61 - 0.032 * sm01(1.5, PI, a) + (h1(i + 31) - 0.5) * 0.016;
        drapeLock(hb, sk, az, 0.32 + (i % 2) * 0.18, yEnd, { segs: 6, off0: 0.012, w0: 0.021, flare: 0.015, wave: 0.006, wFreq: 2.0, wPh: i, cam: 0.0085, flex1: 0.46 });
      }
      break;
    }

    // 20) SHAGGY — medieval rogue / wanderer layered medium shag with parted curtains & tousled collar-length tips
    case 'shaggy': {
      const part = 0.06;
      hb.scalp({ na: 22, nr: 6, off: 0.0095, vol: 0.012, part });
      crownLocks(hb, sk, { count: 18, off: 0.016, lift: 0.0065, w0: 0.023, elEnd: 0.80, part, cam: 0.0085 });
      hb.shell({ az0: 0.42, az1: TAU - 0.42, elTop: 0.78, off0: 0.010, flare: 0.020, yEnd: (a) => 1.625 - 0.045 * sm01(0.8, PI, a), flexMax: 0.58 });
      // Two staggered tousled layers for rugged feathered texture
      for (let i = 0; i < 22; i++) {
        const az = 0.38 + (i / 21) * (TAU - 0.76);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const yEnd = 1.615 - 0.048 * sm01(0.8, PI, a) + (h1(i * 7 + 3) - 0.5) * 0.036;
        drapeLock(hb, sk, az, 0.84 + (i % 2) * 0.24, yEnd, {
          segs: 6, off0: 0.013 + (i % 2) * 0.004, w0: 0.021,
          sweepAz: (h1(i + 11) - 0.5) * 0.20, flare: 0.022 + (i % 2) * 0.010,
          wave: 0.009, wFreq: 2.4, wPh: i * 1.4, cam: 0.009, flex1: 0.62,
        });
      }
      // Parted brow-skimming curtain bangs curving naturally outward on both sides
      for (const side of [-1, 1]) {
        for (let i = 0; i < 5; i++) {
          const az0 = part + side * (0.04 + i * 0.12);
          scalpLock(hb, sk, az0, 1.04, az0 + side * 0.24, 0.20 + i * 0.025, { segs: 4, off: 0.0155, lift: 0.010, w0: 0.017, cam: 0.008, flex1: 0.30, solid: true });
        }
      }
      break;
    }

    // 21) UNDERCUT — tightly cropped sides & nape contrasted with thick, side-swept longer top locks!
    case 'undercut': {
      const part = -0.56;
      hb.scalp({ na: 22, nr: 5, off: 0.0052, vol: 0.004 });
      // Tight buzzed lower temple & nape taper
      for (let i = 0; i < 16; i++) {
        const az = (i / 16) * TAU;
        scalpLock(hb, sk, az, 0.28, az, hairlineEl(az) - 0.02, { segs: 3, off: 0.006, lift: 0.0025, w0: 0.016, cam: 0.0035, flex1: 0.02 });
      }
      // Full, dramatic side-swept top mass cascading from the left part across the crown to the right temple!
      crownLocks(hb, sk, { count: 14, off: 0.015, lift: 0.0085, w0: 0.023, elEnd: 0.68, part, cam: 0.0085 });
      for (let i = 0; i < 16; i++) {
        const f = i / 15;
        const az0 = part + 0.04 + f * 0.18;
        const el0 = 0.66 + (1 - Math.abs(f - 0.5) * 2) * 0.72;
        // Sweep generously across the crown over to the opposite side (az ~ +0.35 .. +1.65)
        const az1 = 0.22 + f * 1.62;
        const el1 = 0.24 + (1 - Math.sin(f * PI)) * 0.18;
        const pts = [], ws = [];
        for (let s = 0; s <= 6; s++) {
          const t = s / 6;
          const az = az0 + (az1 - az0) * t;
          const el = el0 + (el1 - el0) * t + 0.22 * Math.sin(t * PI);
          const lift = 0.015 + 0.014 * Math.sin(t * PI);
          pts.push(sk.pt(az, Math.min(1.54, el), lift));
          ws.push(s === 6 ? 0.001 : 0.022 * (0.76 + 0.36 * Math.sin(t * PI)) * (1 - 0.45 * t * t));
        }
        hb.lock(pts, ws, { cam: 0.009, back: 0.5, ao0: 0.64 + (i % 2) * 0.08, ao1: 0.98, flex0: 0, flex1: 0.34, flexPow: 1.7 });
      }
      break;
    }

    // 22) PIXIE — refined feathered short crop with soft side-swept brow fringe & sculpted tucked nape
    case 'pixie': {
      const part = -0.38;
      hb.scalp({ na: 22, nr: 6, off: 0.0075, vol: 0.007, part });
      crownLocks(hb, sk, { count: 16, off: 0.0125, lift: 0.0045, w0: 0.021, elEnd: 0.84, part, cam: 0.0068 });
      for (let i = 0; i < 22; i++) {
        const az = (i / 22) * TAU + (h1(i * 5) - 0.5) * 0.08;
        const side = Math.sin(az - part) >= 0 ? 1 : -1;
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const el0 = 0.84 + h1(i + 13) * 0.36;
        const el1 = hairlineEl(az) - (a > 1.8 ? 0.06 : 0.14);
        scalpLock(hb, sk, az, el0, az + side * 0.18, el1, { segs: 4, off: 0.011, lift: 0.0065, w0: 0.0185, cam: 0.0065, flex1: 0.16, solid: true });
      }
      // Delicate feathered side-swept pixie bangs across forehead
      for (let i = 0; i < 8; i++) {
        const az = part + 0.05 + i * 0.135;
        scalpLock(hb, sk, part + 0.02, 1.02, az + 0.22, 0.26 + i * 0.016, { segs: 4, off: 0.0135, lift: 0.008, w0: 0.016, cam: 0.0065, flex1: 0.22, solid: true });
      }
      // Soft dainty temple wisps tucked lightly in front of ears
      for (const side of [-1, 1]) {
        scalpLock(hb, sk, side * 1.08, 0.34, side * 0.96, -0.18, { segs: 4, off: 0.010, lift: 0.004, w0: 0.012, cam: 0.0045, flex1: 0.22, solid: true });
      }
      break;
    }

    // 23) TWIN BUNS — center-parted sleek crown gathered into two symmetrical coiled braided chignons!
    case 'twinbuns': {
      hb.scalp({ na: 22, nr: 6, off: 0.007, vol: 0.0055, part: 0 });
      const bEl = hat ? -0.06 : 0.42;
      for (const side of [-1, 1]) {
        const bAz = side * (PI - 0.64);
        const knot = sk.pt(bAz, bEl, 0.008);
        // Sweeping crown hair into each bun
        for (let i = 0; i < 10; i++) {
          const f = i / 9;
          const az0 = side * (0.14 + f * (PI - 0.18));
          const el0 = hairlineEl(az0) + 0.04;
          const pts = [], ws = [];
          for (let s = 0; s <= 6; s++) {
            const t = s / 6;
            const az = az0 + (bAz - az0) * Math.pow(t, 1.1);
            const el = el0 + (bEl - el0) * t + 0.26 * Math.sin(t * PI);
            const sp = sk.pt(az, Math.min(1.52, el), 0.0115 + 0.004 * Math.sin(t * PI));
            const b = sm01(0.75, 1.0, t) * 0.65;
            pts.push([sp[0] + (knot[0] - sp[0]) * b, sp[1] + (knot[1] - sp[1]) * b, sp[2] + (knot[2] - sp[2]) * b]);
            ws.push(0.020 * (1 - 0.34 * t));
          }
          hb.lock(pts, ws, { cam: 0.0068, back: 0.45, ao0: 0.64, ao1: 0.92, flex0: 0, flex1: 0 });
        }
        // Outward bun axis from skull center
        const ce = Math.cos(bEl), se = Math.sin(bEl);
        const bDir = [Math.sin(bAz) * ce, se, Math.cos(bAz) * ce];
        // Orthonormal basis (U, V) perpendicular to bDir for circular coil wraps
        const ux = Math.cos(bAz), uy = 0, uz = -Math.sin(bAz);
        const vx = -Math.sin(bAz) * se, vy = ce, vz = -Math.cos(bAz) * se;
        const ped = [knot[0] + bDir[0] * 0.004, knot[1] + bDir[1] * 0.004, knot[2] + bDir[2] * 0.004];
        hb.ellipsoid(ped, 0.028, 0.028, 0.024, { nu: 10, nv: 6, ao0: 0.50, ao1: 0.72, bias: -1 });
        const tieP = [knot[0] + bDir[0] * 0.010, knot[1] + bDir[1] * 0.010, knot[2] + bDir[2] * 0.010];
        hb.tieBand(tieP, bDir, 0.027, 0.027, 0.006, { bias: -1 });
        const bc = [knot[0] + bDir[0] * 0.024, knot[1] + bDir[1] * 0.024, knot[2] + bDir[2] * 0.024];
        hb.ellipsoid(bc, 0.036, 0.035, 0.030, { nu: 12, nv: 7, ao0: 0.54, ao1: 0.80, bias: -1 });
        for (let strand = 0; strand < 2; strand++) {
          const pts = [], rxs = [], rzs = [];
          const segs = 24, turns = 1.6, ph0 = strand * PI;
          for (let s = 0; s <= segs; s++) {
            const t = s / segs, th = t * turns * TAU + ph0;
            const rad = 0.036 * (1 - 0.78 * Math.pow(t, 1.35)) + 0.004 * Math.sin(t * PI * 4);
            const out = -0.003 + 0.024 * Math.pow(t, 0.82);
            const lx = Math.cos(th) * rad, ly = Math.sin(th) * rad;
            pts.push([
              bc[0] + ux * lx + vx * ly + bDir[0] * out,
              bc[1] + uy * lx + vy * ly + bDir[1] * out,
              bc[2] + uz * lx + vz * ly + bDir[2] * out,
            ]);
            const r = (0.0135 - 0.003 * t) * (0.9 + 0.14 * Math.sin(t * PI * 8));
            rxs.push(r); rzs.push(r * 0.88);
          }
          hb.tube(pts, rxs, rzs, { sides: 5, uScale: 1.5, vScale: 3.0, ao0: 0.64, ao1: 0.98, flex0: 0, flex1: 0.03, bias: -1, capStart: true, capEnd: true });
        }
        // Soft face-framing tendrils
        drapeLock(hb, sk, side * 0.86, 0.42, 1.655, { segs: 5, off0: 0.010, w0: 0.011, wave: 0.006, wFreq: 2.2, wPh: side * 1.2, flare: 0.008, cam: 0.0048, flex1: 0.55 });
      }
      break;
    }

    // 24) LOCS (DREADLOCKS) — lush, full shoulder-length 3D twisted rope locs with brass & leather accent beads!
    case 'dreadlocks': {
      hb.scalp({ na: 22, nr: 6, off: 0.0095, vol: 0.012 });
      crownLocks(hb, sk, { count: 16, off: 0.0155, lift: 0.006, w0: 0.019, elEnd: 0.86, whirl: 0.15, cam: 0.0085 });
      // Subtle dark inner volume shell behind the locs so back view is lush and dense with zero bald gaps!
      hb.shell({
        az0: 0.55, az1: TAU - 0.55, elTop: 0.72, off0: 0.008, flare: 0.014,
        yEnd: (a) => 1.56 - 0.08 * sm01(1.0, PI, a), flexMax: 0.74, chest: true,
      });
      // 30 volumetric 3D twisted locs densely layered around sides, temples & back
      const rings = [
        { n: 18, el0: 0.88, off: 0.013, yBase: 1.545, az0: 0.44 },
        { n: 12, el0: 1.22, off: 0.0195, yBase: 1.515, az0: 0.52 },
      ];
      let locIdx = 0;
      for (const rg of rings) {
        for (let i = 0; i < rg.n; i++, locIdx++) {
          const az = rg.az0 + (i / (rg.n - 1)) * (TAU - rg.az0 * 2) + (h1(locIdx * 7) - 0.5) * 0.06;
          const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
          const backK = sm01(1.1, 2.3, a);
          const yEnd = rg.yBase - 0.085 * backK + (h1(locIdx + 17) - 0.5) * 0.034;
          const segs = 12, tEq = 0.34, yEq = sk.cy;
          const pts = [], rxs = [], rzs = [];
          const ph = locIdx * 1.93;
          for (let s = 0; s <= segs; s++) {
            const t = s / segs;
            let p;
            if (t <= tEq) {
              p = sk.pt(az, rg.el0 * (1 - t / tEq), rg.off + 0.004 * (t / tEq));
            } else {
              const v = (t - tEq) / (1 - tEq);
              const y = yEq + (yEnd - yEq) * Math.pow(v, 1.03);
              const r = sk.radAt(az, 0) + rg.off + 0.005 + (0.016 + 0.012 * backK) * v * v;
              const bp = y < 1.62 ? (1.62 - y) * (0.28 * backK + 0.06 * (1 - backK)) : 0;
              const bend = 0.0075 * Math.sin(v * PI * 2.2 + ph) * v;
              const sx = Math.sin(az), cz = Math.cos(az);
              p = [sk.cx + sx * r + cz * bend, y, sk.cz + cz * r - sx * bend - bp];
              if (p[2] > sk.cz + 0.066 && Math.abs(p[0]) < 0.072 && p[1] > 1.64) p[0] += Math.sign(p[0] || sx || 1) * 0.016;
            }
            pts.push(p);
            const rBase = 0.0112 * (0.86 + 0.16 * Math.sin(t * PI * 9 + ph)) * (1 - 0.24 * t * t);
            rxs.push(s === segs ? 0.0058 : rBase);
            rzs.push(s === segs ? 0.0058 : rBase * 0.94);
          }
          hb.tube(pts, rxs, rzs, {
            sides: 5, uScale: 1.6, vScale: 4.0, ao0: 0.56 + (locIdx % 2) * 0.10, ao1: 0.96,
            flex0: 0, flex1: 0.80, flexPow: 1.5, ph, chest: true, capEnd: true,
          });
          // Decorative brass/leather loc cuffs on 4 front-framing locs
          if (rg === rings[1] && (i === 0 || i === 1 || i === rg.n - 2 || i === rg.n - 1)) {
            const bi = 9;
            const bp = pts[bi], bPrev = pts[bi - 1], bNext = pts[bi + 1];
            const ax = [bNext[0] - bPrev[0], bNext[1] - bPrev[1], bNext[2] - bPrev[2]];
            hb.tieBand(bp, ax, 0.0132, 0.0128, 0.0055, { reg: i % 2 === 0 ? REG.brass : REG.leather, det: i % 2 === 0 ? 2 : 4, flex: Math.pow(bi / segs, 1.5) * 0.80, ph, chest: true });
          }
        }
      }
      break;
    }

    // 25) KNIGHT'S PAGE (PAGEBOY) — classic historical medieval thick straight bangs & rounded curved-under collar cut
    case 'pageboy': {
      hb.scalp({ na: 22, nr: 6, off: 0.009, vol: 0.010 });
      crownLocks(hb, sk, { count: 16, off: 0.0145, lift: 0.0055, w0: 0.023, elEnd: 0.82, whirl: 0.06, cam: 0.0078 });
      hb.shell({ az0: 0.52, az1: TAU - 0.52, elTop: 0.80, off0: 0.010, flare: 0.018, tuck: 0.022, yEnd: (a) => 1.645 - 0.018 * (a / PI), flexMax: 0.42 });
      // Thick straight rounded medieval pageboy perimeter locks
      for (let i = 0; i < 22; i++) {
        const az = 0.50 + (i / 21) * (TAU - 1.00);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const yEnd = 1.640 - 0.020 * (a / PI) + (h1(i + 19) - 0.5) * 0.008;
        drapeLock(hb, sk, az, 0.94 + (i % 2) * 0.16, yEnd, {
          segs: 6, off0: 0.0125 + (i % 2) * 0.0035, w0: 0.024, flare: 0.021, tuck: 0.024,
          wave: 0.002, wFreq: 1.2, wPh: i, cam: 0.009, flex1: 0.44,
        });
      }
      // Classic straight thick brow-skimming medieval fringe across the forehead
      for (let i = 0; i < 11; i++) {
        const az = -0.62 + (i / 10) * 1.24;
        scalpLock(hb, sk, az * 0.82, 1.08, az, 0.28 + Math.abs(az) * 0.04, { segs: 4, off: 0.0155, lift: 0.0095, w0: 0.018, cam: 0.0078, flex1: 0.18, solid: true });
      }
      break;
    }

    default:
      return null;
  }

  const part = hb.out();
  // Under open-back hats (kettlehat, straw, beret, leathercap, kingcrown), tuck upper crown vertices snugly
  if (hat && part && hat !== 'kingcrown') {
    const yBrim = sk.cy + (hat === 'leathercap' ? 0.004 : hat === 'kettlehat' ? 0.014 : 0.018);
    const P = part.pos, n = P.length / 3;
    for (let v = 0; v < n; v++) {
      const py = P[v * 3 + 1];
      if (py <= yBrim - 0.032) continue;
      const t = clamp((py - (yBrim - 0.032)) / 0.048, 0, 1);
      const blend = t * t * (3 - 2 * t);
      const dx = P[v * 3] - sk.cx, dy = py - sk.cy, dz = P[v * 3 + 2] - sk.cz;
      const r = Math.hypot(dx, dy, dz);
      if (r < 1e-4) continue;
      const az = Math.atan2(dx, dz), el = Math.asin(clamp(dy / r, -1, 1));
      const rCap = sk.radAt(az, el) + 0.002;
      if (r > rCap) {
        const s = (r * (1 - blend) + rCap * blend) / r;
        P[v * 3] = sk.cx + dx * s;
        P[v * 3 + 1] = sk.cy + dy * s;
        P[v * 3 + 2] = sk.cz + dz * s;
      }
    }
    part.nrm = computeNormals(part.pos, part.index);
  }
  part.style = style;
  return part;
}

export function hairPart(style, baseBody, hat = null) {
  if (!style || style === 'bald') return null;
  const key = hat ? style + ':' + hat : style;
  if (CACHE.has(key)) return CACHE.get(key);
  if (!baseBody) return null;
  const sk = skullFrom(baseBody.pos, baseBody.si, baseBody.sw);
  const part = buildStyle(style, sk, hat);
  if (part) CACHE.set(key, part);
  return part;
}

// ---------------- Body & Outfit Clearance Solver ----------------
// Fits cached canonical-male hair cleanly onto any sex/build/outfit body without distorting long hair
// or allowing any lock/braid/ponytail to clip into the neck, shoulders, trapezius, chest, back, or armor.
const GARMENT_PAD = {
  ragtunic: 0.010, shirt: 0.009, tunic: 0.012, dress: 0.011, robe: 0.014,
  jerkin: 0.014, chainshirt: 0.015, mail: 0.016, gambeson: 0.019,
  brigandine: 0.022, lightplate: 0.024, heavyplate: 0.030,
};

export function conformHairToBody(part, body, outfitEq, mHead, fHead) {
  if (!part || !body) return part;
  const pos = new Float32Array(part.pos);
  const n = part.n;

  // 1) Refit from canonical male head to female head (if fHead provided):
  //    Crown vertices use exact head-box fit; hanging vertices below the jaw blend smoothly
  //    to uniform head scale anchored at the jaw so long hair never stretches or tilts into the torso!
  if (mHead && fHead) {
    const c0 = [0, 1, 2].map((k) => (mHead.lo[k] + mHead.hi[k]) * 0.5);
    const c1 = [0, 1, 2].map((k) => (fHead.lo[k] + fHead.hi[k]) * 0.5);
    const s = [0, 1, 2].map((k) => (fHead.hi[k] - fHead.lo[k]) / Math.max(1e-4, mHead.hi[k] - mHead.lo[k]));
    const sUni = (s[0] + s[1] + s[2]) / 3;
    const jawY0 = mHead.lo[1], jawY1 = fHead.lo[1];
    for (let v = 0; v < n; v++) {
      const i = v * 3, px = pos[i], py = pos[i + 1], pz = pos[i + 2];
      const hx = c1[0] + (px - c0[0]) * s[0];
      const hy = c1[1] + (py - c0[1]) * s[1];
      const hz = c1[2] + (pz - c0[2]) * s[2];
      if (py >= jawY0) {
        pos[i] = hx; pos[i + 1] = hy; pos[i + 2] = hz;
      } else {
        // Uniform scale below jaw, anchored seamlessly at jaw plane
        const blend = sm01(jawY0, jawY0 - 0.06, py);
        const ux = c1[0] + (px - c0[0]) * sUni;
        const uy = jawY1 + (py - jawY0) * sUni;
        const uz = c1[2] + (pz - c0[2]) * sUni;
        pos[i] = hx + (ux - hx) * blend;
        pos[i + 1] = hy + (uy - hy) * blend;
        pos[i + 2] = hz + (uz - hz) * blend;
      }
    }
  }

  // Quick bail if no hair vertex reaches neck/shoulder height
  let minY = 9;
  for (let v = 0; v < n; v++) if (pos[v * 3 + 1] < minY) minY = pos[v * 3 + 1];
  if (minY > 1.66) return { ...part, pos, nrm: computeNormals(pos, part.index) };

  // 2) Build exact fast (NY x NX) front/back Z-depth slab [zBack, zFront] of this body's neck, shoulders & torso.
  //    Using an (X, Y) slab rather than a cylinder matches the wide shoulder/trapezius/bust shape with zero leaks.
  const Y0 = 1.18, Y1 = 1.70, NY = 28, dy = (Y1 - Y0) / NY;
  const XMAX = 0.28, NX = 28, dx = (XMAX * 2) / NX;
  const zBack = new Float32Array(NY * NX).fill(9);
  const zFront = new Float32Array(NY * NX).fill(-9);
  const BP = body.pos, bn = body.n;
  for (let v = 0; v < bn; v++) {
    const py = BP[v * 3 + 1];
    if (py < Y0 || py >= Y1) continue;
    const px = BP[v * 3];
    if (Math.abs(px) >= XMAX) continue;
    const pz = BP[v * 3 + 2];
    const iy = Math.min(NY - 1, Math.floor((py - Y0) / dy));
    const ix = Math.min(NX - 1, Math.max(0, Math.floor((px + XMAX) / dx)));
    const idx = iy * NX + ix;
    if (pz < zBack[idx]) zBack[idx] = pz;
    if (pz > zFront[idx]) zFront[idx] = pz;
  }
  // Dilate by 1 cell in X and Y (conservative envelope so curved shoulder edges never poke through between bins)
  const zB2 = new Float32Array(zBack), zF2 = new Float32Array(zFront);
  for (let iy = 0; iy < NY; iy++) for (let ix = 0; ix < NX; ix++) {
    let mn = zBack[iy * NX + ix], mx = zFront[iy * NX + ix];
    for (let dj = -1; dj <= 1; dj++) {
      const jy = iy + dj; if (jy < 0 || jy >= NY) continue;
      for (let di = -1; di <= 1; di++) {
        const jx = ix + di; if (jx < 0 || jx >= NX) continue;
        const k = jy * NX + jx;
        if (zBack[k] < mn) mn = zBack[k];
        if (zFront[k] > mx) mx = zFront[k];
      }
    }
    zB2[iy * NX + ix] = mn;
    zF2[iy * NX + ix] = mx;
  }

  // Garment & armor clearance padding matching outfit.js
  const bt = outfitEq?.body?.t || '';
  const ck = outfitEq?.cloak?.t || (outfitEq?.back?.t === 'cloak' ? 'woolcloak' : '');
  const baseGarment = GARMENT_PAD[bt] || 0;
  const cloakAdd = ck ? (ck === 'furcloak' || ck === 'hoodedcloak' ? 0.022 : 0.015) : 0;
  const hp = part.hp;

  // 3) Push every vertex below jaw cleanly outside the [zBack - pad, zFront + pad] body+garment envelope
  let moved = false;
  for (let v = 0; v < n; v++) {
    const i = v * 3;
    let px = pos[i], py = pos[i + 1], pz = pos[i + 2];
    if (py >= 1.665 || py < Y0 || Math.abs(px) >= XMAX) continue;
    const iy = clamp(Math.floor((py - Y0) / dy), 0, NY - 1);
    const ix = clamp(Math.floor((px + XMAX) / dx), 0, NX - 1);
    const zb = zB2[iy * NX + ix], zf = zF2[iy * NX + ix];
    if (zb > zf) continue; // open air (beside neck)

    // Smooth garment & shoulder-pauldron padding
    let pad = 0.015 + baseGarment * sm01(1.65, 1.56, py) + cloakAdd * sm01(1.64, 1.54, py);
    if (bt === 'brigandine' || bt === 'lightplate') {
      pad += 0.028 * sm01(0.11, 0.18, Math.abs(px)) * sm01(1.59, 1.50, py) * sm01(1.38, 1.46, py);
    } else if (bt === 'heavyplate') {
      pad += 0.042 * sm01(0.10, 0.18, Math.abs(px)) * sm01(1.60, 1.50, py) * sm01(1.36, 1.46, py);
    }

    const limBack = zb - pad;
    const limFront = zf + pad;
    if (pz > limBack && pz < limFront) {
      const zMid = (zb + zf) * 0.5;
      const bias = hp ? hp[v * 4 + 2] : 0;
      // Front face-framing wisps drape cleanly OVER the collarbone/chest; side & back hair drapes cleanly BEHIND the shoulders
      const goFront = bias > 0.35 && pz > zMid;
      if (goFront) {
        pos[i + 2] = limFront;
      } else {
        pos[i + 2] = limBack;
      }
      moved = true;
    }
  }

  // Softly blend transition vertices just above the shoulder (1.605..1.665) so locks curve gracefully rather than kinking
  if (moved) {
    for (let v = 0; v < n; v++) {
      const i = v * 3, py = pos[i + 1], px = pos[i];
      if (py < 1.605 || py >= 1.665 || Math.abs(px) >= XMAX) continue;
      // Sample shoulder back limit just below (at y = 1.59) to gently pre-curve locks approaching the shoulder
      const iyLo = clamp(Math.floor((1.59 - Y0) / dy), 0, NY - 1);
      const ix = clamp(Math.floor((px + XMAX) / dx), 0, NX - 1);
      const zb = zB2[iyLo * NX + ix], zf = zF2[iyLo * NX + ix];
      if (zb > zf) continue;
      const pad = 0.014 + baseGarment + cloakAdd;
      const bias = hp ? hp[v * 4 + 2] : 0;
      if (bias <= 0.35 && pos[i + 2] > zb - pad && pos[i + 2] < zf + pad) {
        const t = sm01(1.665, 1.605, py);
        pos[i + 2] = pos[i + 2] + ((zb - pad) - pos[i + 2]) * t;
      }
    }
  }

  return { ...part, pos, nrm: moved || fHead ? computeNormals(pos, part.index) : part.nrm };
}

// ---------------- Ultra-Low-Cost Spring-Pendulum Hair Physics ----------------
// ~30 flops per animated character per frame; 0 extra bones; 0 extra draw calls; 0 allocations.
export function hairSetup(rig, style) {
  const cfg = style && HAIR_PHYS[style] ? HAIR_PHYS[style] : null;
  if (!cfg) {
    rig.hairPhys = null;
    if (rig.mat?.uniforms?.uHairSway) {
      rig.mat.uniforms.uHairSway.value.set(0, 0, 0, 0);
      rig.mat.uniforms.uHairWind.value.set(0, 0, 0, 0);
    }
    return;
  }
  const old = rig.hairPhys;
  rig.hairPhys = {
    cfg,
    sx: old ? old.sx * 0.5 : 0, sy: old ? old.sy * 0.5 : 0, sz: old ? old.sz * 0.5 : 0,
    vx: 0, vy: 0, vz: 0,
    px: 0, py: 0, pz: 0,
    fx: 0, fy: 0, fz: 1,
    init: false, lastT: -9, asleep: false,
    seed: old ? old.seed : Math.random() * 40,
  };
}

export function hairStep(rig, dt, o = {}) {
  const H = rig.hairPhys;
  if (!H || H.asleep) return;
  const uSway = rig.mat?.uniforms?.uHairSway?.value;
  const uWind = rig.mat?.uniforms?.uHairWind?.value;
  if (!uSway || !uWind) return;

  if (o.far) {
    if (Math.abs(H.sx) + Math.abs(H.sy) + Math.abs(H.sz) > 1e-4) {
      H.sx *= 0.85; H.sy *= 0.85; H.sz *= 0.85;
      uSway.set(H.sx, H.sy, H.sz, 0);
    }
    H.init = false;
    return;
  }

  const head = rig.bones[BI.head];
  if (!head) return;
  // Refresh only the 5-bone chain up to head (root->hips->spine->chest->head) when no cape refreshed the rig
  if (!rig.cape) head.updateWorldMatrix(true, false);
  const e = head.matrixWorld.elements;
  const sc = rig.scale || 1, invS = 1 / sc;
  // Head world position & orthonormal local axes (Right=X, Up=Y, Forward=Z)
  const hx = e[12], hy = e[13], hz = e[14];
  const rx = e[0] * invS, ry = e[1] * invS, rz = e[2] * invS;
  const ux = e[4] * invS, uy = e[5] * invS, uz = e[6] * invS;
  const fx = e[8] * invS, fy = e[9] * invS, fz = e[10] * invS;

  const jump = Math.hypot(hx - H.px, hy - H.py, hz - H.pz);
  if (!H.init || dt <= 0 || dt > 0.25 || G.t - H.lastT > 0.5 || jump > 1.6) {
    H.px = hx; H.py = hy; H.pz = hz;
    H.fx = fx; H.fy = fy; H.fz = fz;
    H.sx = H.sy = H.sz = H.vx = H.vy = H.vz = 0;
    H.init = true; H.lastT = G.t;
    uSway.set(0, 0, 0, 0); uWind.set(0, 0, 0, G.t * 3.8 + H.seed);
    return;
  }

  const invDt = 1 / Math.max(dt, 0.004);
  const wvx = (hx - H.px) * invDt, wvy = (hy - H.py) * invDt, wvz = (hz - H.pz) * invDt;
  // Head turning/spinning velocity (delta forward direction)
  const dfx = (fx - H.fx) * invDt, dfy = (fy - H.fy) * invDt, dfz = (fz - H.fz) * invDt;
  H.px = hx; H.py = hy; H.pz = hz;
  H.fx = fx; H.fy = fy; H.fz = fz;
  H.lastT = G.t;

  // Project linear motion into head-local space (hair lags opposite motion)
  const lvx = wvx * rx + wvy * ry + wvz * rz;
  const lvy = wvx * ux + wvy * uy + wvz * uz;
  const lvz = wvx * fx + wvy * fy + wvz * fz;
  // Turn whip along head Right axis (spinning right whips hair left, and vice versa)
  const turnX = dfx * rx + dfy * ry + dfz * rz;

  // World wind projected into head-local space
  const t = G.t;
  const gust = WX.wind * (0.72 + 0.28 * Math.sin(t * 0.9 + H.seed) + 0.16 * Math.sin(t * 2.7 + H.seed * 2.3));
  const wwX = 0.92 * gust, wwZ = 0.38 * gust;
  const windLX = wwX * rx + wwZ * rz;
  const windLY = wwX * ux + wwZ * uz;
  const windLZ = wwX * fx + wwZ * fz;

  // Gravity lean: world down (0,-1,0) expressed in head-local frame minus rest (0,-1,0)
  // so leaning forward/backward/sideways lets hanging hair follow real gravity naturally
  const gx = -ry, gy = -uy + 1.0, gz = -fy;

  const cfg = H.cfg;
  const water = !!o.water;
  const k = cfg.k * (water ? 0.45 : 1.0);
  const damp = cfg.c * (water ? 1.85 : 1.0);

  // Target equilibrium offset in head-local meters
  let tx = (-lvx * 0.019 - turnX * 0.024 * cfg.turn + gx * 0.055 + windLX * 0.026 * cfg.wind);
  let ty = (-lvy * 0.016 * cfg.bounce + gy * 0.045 + (water ? 0.042 : 0));
  let tz = (-lvz * 0.023 + gz * 0.055 + windLZ * 0.026 * cfg.wind);

  // Soft clamp target magnitude so fast sprints/rolls never overstretch
  const lim = cfg.amp;
  const tm = Math.hypot(tx, ty, tz);
  if (tm > lim) { const s = lim / tm; tx *= s; ty *= s; tz *= s; }

  // 1-2 stable semi-implicit spring substeps
  const steps = dt > 0.02 ? 2 : 1, h = dt / steps;
  for (let s = 0; s < steps; s++) {
    H.vx += ((tx - H.sx) * k - H.vx * damp) * h;
    H.vy += ((ty - H.sy) * k - H.vy * damp) * h;
    H.vz += ((tz - H.sz) * k - H.vz * damp) * h;
    H.sx += H.vx * h;
    H.sy += H.vy * h;
    H.sz += H.vz * h;
  }
  // Safety clamp on spring state
  const sm = Math.hypot(H.sx, H.sy, H.sz);
  const maxS = lim * 1.25;
  if (sm > maxS) { const s = maxS / sm; H.sx *= s; H.sy *= s; H.sz *= s; H.vx *= 0.6; H.vy *= 0.6; H.vz *= 0.6; }

  // Flutter amplitude driven by wind + airspeed
  const airSpd = Math.hypot(lvx, lvy, lvz);
  const flut = clamp((gust * 0.75 + airSpd * 0.16) * cfg.wind, 0, 1.6);
  const wScale = 0.016 * cfg.wind * (water ? 0.3 : 1);
  uSway.set(H.sx, H.sy, H.sz, flut);
  uWind.set(windLX * wScale, windLY * wScale, windLZ * wScale, t * 4.2 + H.seed);
}

export function hairSettle(rig) {
  const H = rig.hairPhys;
  if (!H || H.asleep) return;
  H.sx = H.sy = H.sz = H.vx = H.vy = H.vz = 0;
  H.asleep = true;
  if (rig.mat?.uniforms?.uHairSway) {
    rig.mat.uniforms.uHairSway.value.set(0, 0, 0, 0);
    rig.mat.uniforms.uHairWind.value.set(0, 0, 0, 0);
  }
}

export function hairWake(rig) {
  if (rig.hairPhys) { rig.hairPhys.asleep = false; rig.hairPhys.init = false; }
}
