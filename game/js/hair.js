// Layered Medieval Shells volumetric 3D procedural hair built on the MakeHuman skull,
// conformed per-body & per-outfit so it never clips through necks, shoulders, chests, cloaks, or armor,
// and driven by ultra-low-cost head-local spring-pendulum physics (0 extra draw calls, 0 extra bones).
import { THREE, G, clamp } from './core.js';
import { BI, REG } from './rig.js';
import { WX } from './atmos.js';

const CACHE = new Map();
let SKULL = null;
const PI = Math.PI, TAU = PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const slerpDir = (a, b, t) => norm3([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
const mkRng = (seed) => {
  let s = (seed | 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return ((s >>> 0) / 4294967296); };
};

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

// Accurate spherical radius table of the canonical male cranium from CH.m.body.pos
// with smooth top-pole averaging and singularity-free 3D unit-direction query `ptDir`.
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
    if (y > 1.775 && y < 1.845 && Math.abs(x) < 0.06) {
      if (z < zMin) zMin = z;
      if (z > zMaxBrain) zMaxBrain = z;
    }
  }
  const cx = 0, cy = yMax - 0.094, cz = (zMin + zMaxBrain) * 0.5;
  const NA = 36, NE = 18, grid = new Float32Array(NA * NE);
  for (let v = 0; v < n; v++) {
    let hw = 0;
    for (let k = 0; k < 4; k++) if (bodySi[v * 4 + k] === BI.head) hw += bodySw[v * 4 + k] * w8;
    if (hw < 0.35) continue;
    const dx = bodyPos[v * 3] - cx, dy = bodyPos[v * 3 + 1] - cy, dz = bodyPos[v * 3 + 2] - cz;
    const r = Math.hypot(dx, dy, dz);
    if (r < 0.04 || r > 0.145) continue;
    if (Math.abs(dx) > 0.082 && dy < 0.015 && dy > -0.058 && dz < 0.02 && dz > -0.04) continue;
    if (dz > 0.098 && Math.abs(dx) < 0.028 && dy < 0.015) continue;
    const az = (Math.atan2(dx, dz) + TAU) % TAU;
    const el = Math.asin(clamp(dy / r, -1, 1));
    if (el < -0.78) continue;
    const ia = Math.min(NA - 1, Math.floor((az / TAU) * NA));
    const ie = Math.min(NE - 1, Math.max(0, Math.floor(((el + 0.78) / (PI / 2 + 0.78)) * NE)));
    if (r > grid[ie * NA + ia]) grid[ie * NA + ia] = r;
  }
  for (let pass = 0; pass < 4; pass++) {
    for (let ie = 0; ie < NE; ie++) for (let ia = 0; ia < NA; ia++) {
      const idx = ie * NA + ia;
      if (grid[idx] > 0) continue;
      let s = 0, c = 0;
      for (const [da, de] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const je = ie + de; if (je < 0 || je >= NE) continue;
        const v = grid[je * NA + (ia + da + NA) % NA];
        if (v > 0) { s += v; c++; }
      }
      grid[idx] = c ? s / c : 0.092;
    }
  }
  const sm = new Float32Array(grid);
  for (let ie = 1; ie < NE - 1; ie++) for (let ia = 0; ia < NA; ia++) {
    const l = grid[ie * NA + (ia + NA - 1) % NA], r = grid[ie * NA + (ia + 1) % NA];
    const u = grid[(ie + 1) * NA + ia], d = grid[(ie - 1) * NA + ia], c = grid[ie * NA + ia];
    sm[ie * NA + ia] = Math.max(c, c * 0.55 + (l + r + u + d) * 0.1125);
  }
  let topSum = 0;
  for (let ia = 0; ia < NA; ia++) topSum += sm[(NE - 1) * NA + ia];
  const topAvg = topSum / NA;
  for (let ia = 0; ia < NA; ia++) sm[(NE - 1) * NA + ia] = topAvg;

  const radAt = (az, el) => {
    const a = (((az % TAU) + TAU) % TAU) / TAU * NA;
    const e = clamp((el + 0.78) / (PI / 2 + 0.78) * (NE - 1), 0, NE - 1.001);
    const a0 = Math.floor(a) % NA, a1 = (a0 + 1) % NA, fa = a - Math.floor(a);
    const e0 = Math.floor(e), e1 = Math.min(NE - 1, e0 + 1), fe = e - e0;
    return (sm[e0 * NA + a0] * (1 - fa) + sm[e0 * NA + a1] * fa) * (1 - fe)
         + (sm[e1 * NA + a0] * (1 - fa) + sm[e1 * NA + a1] * fa) * fe;
  };
  const pt = (az, el, off = 0) => {
    const r = radAt(az, el) + off, ce = Math.cos(el);
    return [cx + Math.sin(az) * ce * r, cy + Math.sin(el) * r, cz + Math.cos(az) * ce * r];
  };
  const dirOf = (az, el) => [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
  const ptDir = (d, off = 0) => {
    const u = norm3(d);
    const az = Math.atan2(u[0], u[2]);
    const el = Math.asin(clamp(u[1], -1, 1));
    const r = radAt(az, el) + off;
    return [cx + u[0] * r, cy + u[1] * r, cz + u[2] * r];
  };
  SKULL = { cx, cy, cz, yMax, radAt, pt, dirOf, ptDir };
  return SKULL;
}

export const h1 = (x) => { const s = Math.sin(x * 127.1 + 31.7) * 43758.5453; return s - Math.floor(s); };
export const sm01 = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Hairline elevation (radians from skull center) as a function of azimuth (0 = forehead, PI = nape)
function hairlineEl(az, style = 'normal') {
  const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
  const front = style === 'low' ? 0.36 : style === 'receded' ? 0.54 : style === 'tight' ? 0.42 : 0.40;
  if (a < 0.65) return front + 0.04 * Math.sin((a / 0.65) * PI);
  if (a < 1.24) return lerp(front, -0.16, (a - 0.65) / 0.59);
  if (a < 1.72) return lerp(-0.16, -0.02, Math.sin(((a - 1.24) / 0.48) * PI)) - 0.14 * ((a - 1.24) / 0.48);
  return lerp(-0.26, -0.56, sm01(1.72, PI, a));
}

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

  // Verify outward triangle winding for index range [iStart .. end] using a sample triangle and outward direction
  ensureOutward(iStart, sampleTriOffset, outDir) {
    const k = iStart + sampleTriOffset * 3;
    if (k + 2 >= this.i.length) return;
    const a = this.i[k] * 3, b = this.i[k + 1] * 3, c = this.i[k + 2] * 3;
    const e1 = [this.p[b] - this.p[a], this.p[b + 1] - this.p[a + 1], this.p[b + 2] - this.p[a + 2]];
    const e2 = [this.p[c] - this.p[a], this.p[c + 1] - this.p[a + 1], this.p[c + 2] - this.p[a + 2]];
    if (dot3(cross3(e1, e2), outDir) < 0) {
      for (let t = iStart; t < this.i.length; t += 3) {
        const tmp = this.i[t + 1]; this.i[t + 1] = this.i[t + 2]; this.i[t + 2] = tmp;
      }
    }
  }

  // -------------------------------------------------------------------
  // 1) WATERTIGHT CROWN-WHORL SHELL (Short, Crop, Pixie, Slickback, Ponytail, Bun, Braid, Tonsure)
  //    Flows cleanly 360° from a true 3D crown whorl point W -> ZERO bald spots from overhead!
  //    Pass det: 10 (solid inner shell) or det: 11 (outer ragged carved-tooth medieval shell).
  // -------------------------------------------------------------------
  whorlShell(cfg = {}) {
    const sk = this.sk;
    const iStart = this.i.length;
    const NA = cfg.na || 44, NR = cfg.nr || 11;
    const det = cfg.det ?? 10;
    const whorlDir = norm3(cfg.whorlDir || [-0.22, 0.86, -0.46]);
    let b1 = sub3([0, 0, 1], mul3(whorlDir, dot3([0, 0, 1], whorlDir)));
    if (Math.hypot(b1[0], b1[1], b1[2]) < 1e-4) b1 = [0, 1, 0];
    b1 = norm3(b1);
    const b2 = norm3(cross3(whorlDir, b1));

    const lineFn = cfg.lineFn || ((az) => hairlineEl(az));
    const liftFn = cfg.liftFn || (() => 0.0065);
    const aoFn = cfg.aoFn || ((az, el, fv) => lerp(0.66, 0.96, fv));
    const dropFn = cfg.dropFn || (() => 0);
    const uTile = cfg.uTile ?? 5.5;
    const sweepTwist = cfg.sweepTwist ?? 0.0;
    const flexTip = cfg.flexTip ?? 0.0;
    const chest = !!cfg.chest;
    const openTop = !!cfg.openTop;
    const phiMin = cfg.phiMin ?? 0.0;

    const rays = [];
    for (let i = 0; i <= NA; i++) {
      const theta = (i / NA) * TAU;
      const tang = add3(mul3(b1, Math.cos(theta)), mul3(b2, Math.sin(theta)));
      let lo = Math.max(0.22, phiMin + 0.06), hi = PI * 0.90;
      for (let it = 0; it < 14; it++) {
        const mid = (lo + hi) * 0.5;
        const d = add3(mul3(whorlDir, Math.cos(mid)), mul3(tang, Math.sin(mid)));
        const az = Math.atan2(d[0], d[2]), el = Math.asin(clamp(d[1], -1, 1));
        if (el > lineFn(az)) lo = mid; else hi = mid;
      }
      rays.push({ theta, tang, phiMax: (lo + hi) * 0.5 });
    }

    let apexIdx = -1;
    if (!openTop) {
      const wAz = Math.atan2(whorlDir[0], whorlDir[2]), wEl = Math.asin(clamp(whorlDir[1], -1, 1));
      const apexP = sk.ptDir(whorlDir, liftFn(wAz, wEl, 0, 0));
      apexIdx = this.v(apexP, [0.5, 0.02], aoFn(wAz, wEl, 0, 0), { det });
    }

    const rows = [];
    const j0 = openTop ? 0 : 1;
    for (let j = j0; j < NR; j++) {
      const fv = j / (NR - 1);
      const row = [];
      for (let i = 0; i <= NA; i++) {
        const ray = rays[i];
        const phi = openTop ? lerp(phiMin, ray.phiMax, fv) : ray.phiMax * Math.pow(fv, 0.96);
        const tw = sweepTwist * Math.sin(fv * PI * 0.85);
        const tDir = add3(mul3(b1, Math.cos(ray.theta + tw)), mul3(b2, Math.sin(ray.theta + tw)));
        const d = norm3(add3(mul3(whorlDir, Math.cos(phi)), mul3(tDir, Math.sin(phi))));
        const az = Math.atan2(d[0], d[2]), el = Math.asin(clamp(d[1], -1, 1));
        const p = sk.ptDir(d, Math.max(0.0032, liftFn(az, el, fv, ray.theta)));
        const dr = dropFn(az, el, fv, ray.theta);
        if (dr > 0) {
          p[1] -= dr;
          const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
          const bk = sm01(1.2, 2.2, a);
          if (p[1] < sk.cy - 0.08) p[2] -= (sk.cy - 0.08 - p[1]) * (0.22 * bk + 0.04 * (1 - bk));
        }
        const ao = aoFn(az, el, fv, ray.theta);
        const flex = flexTip * Math.pow(fv, 2.0);
        const cb = chest ? clamp((1.62 - p[1]) / 0.24, 0, 0.50) : 0;
        row.push(this.v(p, [(i / NA) * uTile, fv], ao, { det, flex, ph: ray.theta, cb, bias: cfg.bias }));
      }
      rows.push(row);
    }

    if (!openTop) {
      const r0 = rows[0];
      for (let i = 0; i < NA; i++) this.i.push(apexIdx, r0[i], r0[i + 1]);
    }
    for (let j = 0; j < rows.length - 1; j++) {
      const a = rows[j], b = rows[j + 1];
      for (let i = 0; i < NA; i++) this.i.push(a[i], b[i], a[i + 1], a[i + 1], b[i], b[i + 1]);
    }

    // Guarantee outward CCW winding (for openTop, check against radial outward of row 0 vertex 0)
    if (!openTop) {
      this.ensureOutward(iStart, 0, whorlDir);
    } else {
      const vi = rows[0][0] * 3;
      const outV = norm3([this.p[vi] - sk.cx, this.p[vi + 1] - sk.cy, this.p[vi + 2] - sk.cz]);
      this.ensureOutward(iStart, 0, outV);
    }
  }

  // -------------------------------------------------------------------
  // 2) WATERTIGHT PARTED FLOW SHELL (Shaggy, Pageboy, Bob, Curly, Wild, Long, Flowing, Half-Up, Parted Updos)
  //    Left & Right sculpted domes meet tightly edge-to-edge along a true 3D crown part spine -> ZERO bald strip!
  //    Pass det: 10 (solid inner shell) or det: 11 (ragged jagged-tooth outer medieval shell).
  // -------------------------------------------------------------------
  partedShell(cfg = {}) {
    const sk = this.sk;
    const NU = cfg.nu || 28, NV = cfg.nv || 13;
    const det = cfg.det ?? 10;
    const partX = cfg.partX ?? -0.14;
    const uTile = cfg.uTile ?? 5.5;
    const ridgeAmp = cfg.ridgeAmp ?? 0.007;
    const ridgeN = cfg.ridgeN ?? 10;
    const rootLift = cfg.rootLift ?? 0.011;
    const baseOff = cfg.baseOff ?? 0.0055;
    const dropFn = cfg.dropFn || (() => 0.14);
    const waveAmp = cfg.waveAmp ?? 0.012;
    const waveFreq = cfg.waveFreq ?? 1.8;
    const tipCurl = cfg.tipCurl ?? 0.008;
    const flexTip = cfg.flexTip ?? 0.65;
    const backClear = cfg.backClear ?? 0.024;
    const shoulderPush = cfg.shoulderPush ?? 0.012;
    const openFront = cfg.openFront ?? 0.68;
    const elEndFn = cfg.elEndFn || ((u) => lerp(0.06, -0.02, u));
    const kCrown = cfg.kCrown ?? 0.42;
    const isUnder = !!cfg.isUnder;
    const chest = !!cfg.chest;
    const sides = cfg.sides || [-1, 1];
    const spineStart = cfg.spineStart ?? 0.56;
    const spineEnd = cfg.spineEnd ?? (PI - 0.34);

    for (const s of sides) {
      const iStart = this.i.length;
      const idxGrid = [];
      let midP = null;

      for (let iu = 0; iu <= NU; iu++) {
        const u = iu / NU;
        const angSpine = lerp(spineStart, spineEnd, u);
        const px = partX * Math.sin(clamp((1 - u) * 1.15, 0, 1) * PI * 0.5);
        const dStart = norm3([px, Math.sin(angSpine), Math.cos(angSpine)]);
        const azEnd = s * lerp(openFront, PI, Math.pow(u, 0.92));
        const elEnd = elEndFn(u, s);
        const dEnd = sk.dirOf(azEnd, elEnd);

        const ridgePhase = u * PI * ridgeN + (s > 0 ? 0.6 : 0.0);
        const ridgeWave = Math.sin(ridgePhase) * 0.65 + Math.sin(ridgePhase * 2.1 + 1.1) * 0.35;
        const hemTooth = 0.86 + 0.14 * Math.sin(u * PI * (ridgeN * 0.9) + s) + 0.08 * Math.cos(u * PI * (ridgeN * 1.8));
        const drop = Math.max(0, dropFn(u, s) * hemTooth);
        const backK = sm01(0.35, 0.85, u);
        const pMid = sk.ptDir(dEnd, baseOff + rootLift * 0.62 + ridgeAmp * 0.45 * ridgeWave);

        const row = [];
        for (let iv = 0; iv <= NV; iv++) {
          const fv = iv / NV;
          let p;
          if (drop <= 0.004) {
            const d = slerpDir(dStart, dEnd, Math.pow(fv, 0.94));
            const partArch = Math.sin(Math.pow(fv, 0.55) * PI * 0.85);
            const rMod = ridgeAmp * (0.25 + 0.75 * sm01(0.08, 0.45, fv)) * ridgeWave;
            p = sk.ptDir(d, Math.max(0.0032, baseOff + rootLift * partArch + rMod));
          } else if (fv <= kCrown) {
            const t = fv / kCrown;
            const d = slerpDir(dStart, dEnd, Math.pow(t, 0.94));
            const partArch = Math.sin(Math.pow(t, 0.55) * PI * 0.85);
            const rMod = ridgeAmp * (0.25 + 0.75 * sm01(0.08, 0.45, t)) * ridgeWave;
            p = sk.ptDir(d, Math.max(0.0032, baseOff + rootLift * partArch + rMod));
          } else {
            const t = (fv - kCrown) / (1 - kCrown);
            const y = pMid[1] - drop * Math.pow(t, 1.03);
            const az = azEnd + s * (1 - backK) * 0.14 * t;
            const sx = Math.sin(az), cz = Math.cos(az);
            const wv = Math.sin(t * PI * waveFreq + u * 5.2 + s) * waveAmp * Math.pow(t, 0.75);
            const rMod = ridgeAmp * (0.65 + 0.35 * (1 - t)) * ridgeWave;
            const pushBack = y < sk.cy - 0.10
              ? (sk.cy - 0.10 - y) * (0.25 * backK + 0.06 * (1 - backK)) + backClear * t
              : backClear * t * 0.35;
            const outR = (0.008 + 0.006 * backK) * Math.sin(t * PI * 0.82)
              + shoulderPush * sm01(0.32, 0.92, t) + tipCurl * t * t + rMod;
            p = [
              pMid[0] + sx * outR + cz * wv,
              y,
              pMid[2] + cz * outR - pushBack - sx * wv * 0.42,
            ];
            if (p[2] > sk.cz + 0.066 && Math.abs(p[0]) < 0.072 && p[1] > 1.64) {
              p[0] += Math.sign(p[0] || sx || s) * 0.015;
            }
          }
          if (iu === Math.floor(NU * 0.5) && iv === Math.floor(NV * 0.35)) midP = p;
          const partAO = sm01(0.0, 0.14, fv);
          const grooveAO = 0.82 + 0.24 * ridgeWave;
          const ao = clamp((isUnder ? 0.56 : 0.78) * (0.56 + 0.44 * partAO) * grooveAO * lerp(0.86, 1.08, fv), 0.28, 1.08);
          const flex = flexTip * Math.pow(Math.max(0, (fv - 0.30) / 0.70), 1.5);
          const cb = chest ? clamp((1.62 - p[1]) / 0.24, 0, 0.52) : 0;
          row.push(this.v(p, [(iu / NU) * uTile, fv], ao, { det, flex, ph: u * 4.5 + s, cb }));
        }
        idxGrid.push(row);
      }

      for (let iu = 0; iu < NU; iu++) for (let iv = 0; iv < NV; iv++) {
        const a = idxGrid[iu][iv], b = idxGrid[iu + 1][iv], c = idxGrid[iu][iv + 1], d = idxGrid[iu + 1][iv + 1];
        if (s > 0) this.i.push(a, c, b, b, c, d);
        else this.i.push(a, b, c, b, d, c);
      }

      const midTri = (Math.floor(NU * 0.5) * NV + Math.floor(NV * 0.35)) * 2;
      if (midP) this.ensureOutward(iStart, midTri, norm3(sub3(midP, [sk.cx, sk.cy, sk.cz])));
    }
  }

  // -------------------------------------------------------------------
  // 3) CHISELED MEDIEVAL LOCK (Look D 5-point beveled diamond-crest prism + dark keel)
  //    VERIFIED OUTWARD CCW WINDING (S = T x O => S x T = +O => triangles (a[k], a[k+1], b[k]))!
  // -------------------------------------------------------------------
  chiseledLock(pts, widths, o = {}) {
    const sk = this.sk, N = pts.length; if (N < 2) return;
    const cam = o.cam ?? 0.011, back = o.back ?? 0.38;
    const uTile = o.uTile ?? 0.58, uOff = (this.seed++ * 0.37) % 3.0;
    const ph = o.ph ?? (this.seed * 1.71) % TAU;
    const flex0 = o.flex0 ?? 0, flex1 = o.flex1 ?? 0.45, flexPow = o.flexPow ?? 1.45;
    const ao0 = o.ao0 ?? 0.60, ao1 = o.ao1 ?? 1.06;
    const closed = o.closed !== false;
    const chest = !!o.chest;
    const det = o.det ?? 10;
    const twist = o.twist ?? 0;
    const rows = [];

    for (let j = 0; j < N; j++) {
      const t = j / (N - 1), p = pts[j];
      const prev = pts[Math.max(0, j - 1)], next = pts[Math.min(N - 1, j + 1)];
      const T = norm3(sub3(next, prev));

      let O = o.out ? [...o.out] : [p[0] - sk.cx, (p[1] - sk.cy) * 0.72, p[2] - sk.cz];
      O = sub3(O, mul3(T, dot3(O, T)));
      if (Math.hypot(O[0], O[1], O[2]) < 1e-4) O = [0, 1, 0];
      O = norm3(O);
      let S = norm3(cross3(T, O));

      if (twist) {
        const a = twist * t, ca = Math.cos(a), sa = Math.sin(a);
        const S2 = add3(mul3(S, ca), mul3(O, sa));
        const O2 = sub3(mul3(O, ca), mul3(S, sa));
        S = S2; O = O2;
      }

      const w = widths[j];
      const c = cam * (0.44 + 0.56 * Math.sin(clamp(t * 0.88 + 0.14, 0, 1) * PI * 0.85)) * (1 - 0.48 * t * t);
      const ao = lerp(ao0, ao1, Math.pow(t, 0.50));
      const flex = lerp(flex0, flex1, Math.pow(t, flexPow));
      const cb = chest ? clamp((1.62 - p[1]) / 0.24, 0, 0.54) : 0;
      const vo = { det, cb, flex, ph, bias: o.bias };

      if (j === N - 1 && w < 0.0028) {
        rows.push([this.v(p, [uOff + uTile * 0.5, 1.0], ao * 0.94, vo)]);
      } else {
        const profile = [
          [-1.00, 0.00, 0.00, 0.46],
          [-0.42, 0.58, 0.25, 0.82],
          [ 0.00, 1.12, 0.50, 1.08],
          [ 0.42, 0.58, 0.75, 0.82],
          [ 1.00, 0.00, 1.00, 0.46],
        ];
        const row = [];
        for (const [sw, cw, uf, aof] of profile) {
          const vp = add3(p, add3(mul3(S, sw * w), mul3(O, cw * c)));
          row.push(this.v(vp, [uOff + uf * uTile, t], ao * aof, vo));
        }
        if (closed) {
          const bp = sub3(p, mul3(O, c * back));
          row.push(this.v(bp, [uOff + uTile * 0.5, t], ao * 0.42, vo));
        }
        rows.push(row);
      }
    }
    for (let j = 0; j < N - 1; j++) {
      const a = rows[j], b = rows[j + 1];
      if (b.length === 1) {
        const m = a.length;
        for (let k = 0; k < m - 1; k++) this.i.push(a[k], a[k + 1], b[0]);
        if (closed && m === 6) this.i.push(a[5], a[0], b[0]);
      } else {
        const m = a.length;
        for (let k = 0; k < m - 1; k++) this.i.push(a[k], a[k + 1], b[k], a[k + 1], b[k + 1], b[k]);
        if (closed && m === 6) this.i.push(a[5], a[0], b[5], a[0], b[0], b[5]);
      }
    }
  }

  // Legacy 4-sided volumetric lock kept intact for beard.js compatibility (outward CCW verified)
  lock(pts, widths, o = {}) {
    const sk = this.sk, N = pts.length; if (N < 2) return;
    const uOff = (this.seed++ * 1.37) % 7.0;
    const ph = o.ph ?? (this.seed * 1.73) % TAU;
    const cam = o.cam ?? 0.0095, backK = o.back ?? 0.52;
    const ao0 = o.ao0 ?? 0.54, ao1 = o.ao1 ?? 0.96, chest = !!o.chest;
    const flex0 = o.flex0 ?? 0, flex1 = o.flex1 ?? 0, flexPow = o.flexPow ?? 1.5;
    const solid = o.solid !== false;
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
        if (a.length === 4) this.i.push(a[0], a[1], b[0], a[1], a[2], b[0], a[2], a[3], b[0], a[3], a[0], b[0]);
        else this.i.push(a[0], a[1], b[0], a[1], a[2], b[0]);
      } else if (a.length === 4) {
        for (let k = 0; k < 4; k++) {
          const k2 = (k + 1) & 3;
          this.i.push(a[k], a[k2], b[k], a[k2], b[k2], b[k]);
        }
      } else {
        this.i.push(a[0], a[1], b[0], a[1], b[1], b[0], a[1], a[2], b[1], a[2], b[2], b[1]);
      }
    }
  }

  // Closed elliptical 3D tube along centerline `pts` (parallel-transported frame for braids, coils, curls & locs)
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
    let nx = 0, ny = 0, nz = -1;
    if (o.refN) { nx = o.refN[0]; ny = o.refN[1]; nz = o.refN[2]; }
    for (let j = 0; j < N; j++) {
      const t = j / (N - 1), p = pts[j];
      const prev = pts[Math.max(0, j - 1)], next = pts[Math.min(N - 1, j + 1)];
      let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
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

// Singularity-free 3D geodesic-to-gravity curve tracer for chiseled bangs, wisps & accent clumps
function traceGeodesicHair(sk, cfg) {
  const {
    dStart, dEnd, drop = 0, off0 = 0.008, loft = 0.011,
    outSweep = 0.010, waveAmp = 0, waveFreq = 1.8, wavePhase = 0,
    steps = 9, backClear = 0.022, shoulderPush = 0.0, tipCurl = 0.0, kCrown = 0.40,
  } = cfg;
  const pts = [];
  const uStart = norm3(dStart), uEnd = norm3(dEnd);

  if (drop <= 0.005) {
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const d = slerpDir(uStart, uEnd, t);
      const lift = off0 + loft * Math.sin(t * PI * 0.84) + (cfg.tipLift || 0) * t * t;
      pts.push(sk.ptDir(d, lift));
    }
    return pts;
  }

  const pMid = sk.ptDir(uEnd, off0 + loft * 0.62);
  const azEnd = Math.atan2(uEnd[0], uEnd[2]);
  const aMid = Math.abs(Math.atan2(Math.sin(azEnd), Math.cos(azEnd)));
  const isBack = sm01(1.25, 2.25, aMid);

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    if (t <= kCrown) {
      const u = t / kCrown;
      const d = slerpDir(uStart, uEnd, Math.pow(u, 0.94));
      const lift = off0 + loft * Math.sin(Math.pow(u, 0.62) * PI * 0.84);
      pts.push(sk.ptDir(d, lift));
    } else {
      const u = (t - kCrown) / (1 - kCrown);
      const y = pMid[1] - drop * Math.pow(u, 1.04);
      const az = azEnd + (cfg.hangAz || 0) * u;
      const sx = Math.sin(az), cz = Math.cos(az);
      const wv = Math.sin(u * PI * waveFreq + wavePhase) * waveAmp * Math.pow(u, 0.78);
      const pushBack = y < sk.cy - 0.10
        ? (sk.cy - 0.10 - y) * (0.24 * isBack + 0.05 * (1 - isBack)) + backClear * u
        : backClear * u * 0.35;
      const outR = outSweep * Math.sin(u * PI * 0.80) + shoulderPush * sm01(0.35, 0.92, u) + tipCurl * u * u;
      const px = pMid[0] + sx * outR + cz * wv;
      const pz = pMid[2] + cz * outR - pushBack - sx * wv * 0.45;
      pts.push([px, y, pz]);
    }
  }
  return pts;
}

function mkLockW(pts, baseW, tip = 0.0014, jit = 1.0) {
  const N = pts.length;
  return pts.map((_, j) => {
    const t = j / (N - 1);
    const bell = 0.76 + 0.38 * Math.sin(t * PI * 0.84);
    return j === N - 1 ? tip : Math.max(0.0030, baseW * jit * bell * (1 - 0.56 * t * t));
  });
}

// Helper: soft tucked cheekbone wisps used across tied/braided/updo styles
function addTempleWisps(hb, sk, opts = {}) {
  const drop = opts.drop ?? 0.052, w = opts.w ?? 0.009, flex1 = opts.flex1 ?? 0.42;
  for (const s of [-1, 1]) {
    const pts = traceGeodesicHair(sk, {
      dStart: sk.dirOf(s * 0.80, 0.38), dEnd: sk.dirOf(s * 1.04, -0.14), drop,
      off0: 0.006, loft: 0.0045, outSweep: 0.004, hangAz: s * 0.08, waveAmp: 0.005, steps: 8,
    });
    hb.chiseledLock(pts, mkLockW(pts, w, 0.0012), { cam: 0.0048, flex1, ao0: 0.68, ao1: 1.04 });
  }
}

// Helper: seamless 360° combed-back medieval shell converging cleanly on a back tie point
function addGatheredCrown(hb, sk, tieDir, o = {}) {
  hb.whorlShell({
    whorlDir: tieDir, na: 46, nr: 12, uTile: 5.5, det: 10,
    lineFn: (az) => hairlineEl(az, 'tight'),
    liftFn: (az, el, fv, th) => 0.0065 + (1 - fv) * 0.0055 + Math.sin(th * 14) * (o.ridge ?? 0.0036) * Math.sin(fv * PI),
    aoFn: (az, el, fv, th) => clamp(0.74 + 0.22 * Math.sin(th * 14), 0.44, 1.04),
  });
}

// Helper: seamless braided chignon bun anchored solidly to a knot direction
function addBraidedBun(hb, sk, knot, bDir, ux, vx, scale = 1.0) {
  const ped = add3(knot, mul3(bDir, 0.004 * scale));
  hb.ellipsoid(ped, 0.032 * scale, 0.030 * scale, 0.023 * scale, { nu: 10, nv: 6, ao0: 0.48, ao1: 0.72, bias: -1 });
  const tiePos = add3(knot, mul3(bDir, 0.010 * scale));
  hb.tieBand(tiePos, bDir, 0.031 * scale, 0.029 * scale, 0.007 * scale, { bias: -1 });
  const bc = add3(knot, mul3(bDir, 0.025 * scale));
  hb.ellipsoid(bc, 0.042 * scale, 0.039 * scale, 0.030 * scale, { nu: 12, nv: 7, ao0: 0.52, ao1: 0.80, bias: -1 });
  for (let strand = 0; strand < 2; strand++) {
    const pts = [], rxs = [], rzs = [];
    const segs = 26, turns = 1.65, ph0 = strand * PI;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, th = t * turns * TAU + ph0;
      const rad = (0.042 * (1 - 0.78 * Math.pow(t, 1.35)) + 0.005 * Math.sin(t * PI * 4)) * scale;
      const out = (-0.003 + 0.027 * Math.pow(t, 0.82) + 0.003 * Math.cos(t * PI * 6 + ph0)) * scale;
      const lx = Math.cos(th) * rad, ly = Math.sin(th) * rad * 0.94;
      pts.push(add3(bc, add3(mul3(ux, lx), add3(mul3(vx, ly), mul3(bDir, out)))));
      const r = (0.0148 - 0.0032 * t) * (0.9 + 0.14 * Math.sin(t * PI * 8)) * scale;
      rxs.push(r); rzs.push(r * 0.88);
    }
    hb.tube(pts, rxs, rzs, { sides: 6, uScale: 1.5, vScale: 3.2, ao0: 0.62, ao1: 0.98, flex0: 0, flex1: 0.03, bias: -1, capStart: true, capEnd: true });
  }
}

// Helper: plump 3-strand Lissajous plait + core + bottom tie + chiseled tassel
function addLissajousBraid(hb, spineFn, o = {}) {
  const weaves = o.weaves ?? 4.5, steps = o.steps ?? 34;
  const rBase = o.rBase ?? 0.0138, ampX = o.ampX ?? 0.0185, ampZ = o.ampZ ?? 0.0115;
  const flexMax = o.flexMax ?? 0.90, ph = o.ph ?? 0.5, bias = o.bias ?? -1;
  const tasselLen = o.tasselLen ?? 0.068, tasselN = o.tasselN ?? 6;
  const cPts = [], cRx = [], cRz = [];
  for (let s = 0; s <= 12; s++) {
    const t = s / 12; cPts.push(spineFn(t));
    const r = rBase * 0.98 * (1 - 0.46 * t); cRx.push(r * 1.12); cRz.push(r * 0.88);
  }
  hb.tube(cPts, cRx, cRz, { sides: 6, uScale: 1.4, vScale: 2.4, ao0: 0.42, ao1: 0.64, flex0: 0, flex1: flexMax * 0.95, flexPow: 1.38, ph, bias, chest: true });
  for (let strand = 0; strand < 3; strand++) {
    const phS = (strand / 3) * TAU + (o.phShift || 0);
    const pts = [], rxs = [], rzs = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps, sp = spineFn(t);
      const env = sm01(0, 0.08, t) * (1 - 0.45 * t);
      const ang = t * weaves * TAU + phS;
      pts.push([sp[0] + Math.sin(ang) * ampX * env, sp[1], sp[2] + Math.cos(ang * 2) * ampZ * env]);
      const rad = (rBase - rBase * 0.36 * t) * (0.86 + 0.14 * sm01(0, 0.08, t));
      rxs.push(rad * 1.08); rzs.push(rad * 0.90);
    }
    hb.tube(pts, rxs, rzs, { sides: 5, uScale: 1.4, vScale: 4.4, ao0: 0.62, ao1: 0.98, flex0: 0, flex1: flexMax, flexPow: 1.38, ph, bias, chest: true, capEnd: true });
  }
  const endP = spineFn(1.0);
  const endDir = o.endDir || [0, -1, bias < 0 ? -0.08 : 0.06];
  hb.tieBand(endP, endDir, rBase * 0.96, rBase * 0.88, 0.0065, { flex: flexMax, ph, bias, chest: true });
  for (let i = 0; i < tasselN; i++) {
    const a = (i / tasselN) * TAU, pts = [];
    const len = tasselLen * (0.86 + h1(i * 11 + ph * 17) * 0.28);
    for (let s = 0; s <= 5; s++) {
      const t = s / 5, fl = 0.004 + 0.013 * Math.sin(t * PI * 0.72);
      pts.push([endP[0] + Math.cos(a) * fl, endP[1] - 0.002 - len * t, endP[2] + Math.sin(a) * fl * 0.85 + (bias < 0 ? -0.006 * t : 0)]);
    }
    hb.chiseledLock(pts, mkLockW(pts, rBase * 0.85, 0.0012), {
      out: [Math.cos(a) * 0.62, 0, (bias < 0 ? -0.78 : 0.55) + Math.sin(a) * 0.28],
      cam: 0.0062, chest: true, flex0: flexMax, flex1: Math.min(1, flexMax + 0.10), flexPow: 1.0, ph: ph + i * 0.28, bias, ao0: 0.64, ao1: 1.02,
    });
  }
}

// =====================================================================
// ALL 25 HAIRSTYLES — LAYERED MEDIEVAL SHELLS ARCHITECTURE
// =====================================================================
function buildStyle(style, sk, hat = null) {
  const hb = new HairBuilder(sk);
  const r = mkRng(style.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7));

  switch (style) {
    // 1) CROP — tight soldier's crop (also worn under coifs, hoods & open helms)
    case 'crop': {
      const W = norm3([-0.16, 0.88, -0.44]);
      const cropLine = (az) => hairlineEl(az, 'tight') + 0.02;
      hb.whorlShell({
        whorlDir: W, na: 42, nr: 10, uTile: 5.5, sweepTwist: 0.10, det: 10, lineFn: cropLine,
        liftFn: (az, el, fv, th) => 0.0046 + Math.pow(Math.max(0, Math.sin(el)), 1.6) * 0.0045 + Math.sin(th * 14) * 0.0018 * fv,
        aoFn: (az, el, fv, th) => clamp(0.64 + 0.18 * Math.sin(th * 14), 0.42, 0.96),
      });
      hb.whorlShell({
        whorlDir: W, na: 40, nr: 9, uTile: 5.2, sweepTwist: 0.16, det: 11,
        lineFn: (az) => cropLine(az) + 0.10,
        liftFn: (az, el, fv, th) => 0.0068 + Math.pow(Math.max(0, Math.sin(el)), 1.5) * 0.0055 + Math.sin(th * 12 + fv * 2.0) * 0.0026 * fv,
        aoFn: (az, el, fv, th) => clamp(0.76 + 0.22 * Math.sin(th * 12 + fv * 2.0), 0.44, 1.04),
        flexTip: 0.05,
      });
      for (let i = 0; i < 7; i++) {
        const f = i / 6;
        const d0 = slerpDir(W, sk.dirOf(-0.48, 0.72), lerp(0.45, 0.92, f));
        const d1 = sk.dirOf(lerp(-0.44, 0.56, f), 0.36 + (r() - 0.5) * 0.04);
        const pts = traceGeodesicHair(sk, { dStart: d0, dEnd: d1, off0: 0.0075, loft: 0.0055, steps: 6 });
        hb.chiseledLock(pts, mkLockW(pts, 0.014, 0.0014), { cam: 0.006, flex1: 0.06, ao0: 0.64, ao1: 0.98 });
      }
      break;
    }

    // 2) SHORT — tapered side-swept textured medieval cut (verified Look D hero cut!)
    case 'short': {
      const W = norm3([-0.24, 0.86, -0.45]);
      const shortLine = (az) => {
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        if (a < 0.65) return 0.36 + 0.05 * Math.sin((a / 0.65) * PI);
        if (a < 1.24) return lerp(0.36, -0.18, (a - 0.65) / 0.59);
        if (a < 1.72) return lerp(-0.18, -0.02, Math.sin(((a - 1.24) / 0.48) * PI)) - 0.14 * ((a - 1.24) / 0.48);
        return lerp(-0.28, -0.58, sm01(1.72, PI, a));
      };
      hb.whorlShell({
        whorlDir: W, na: 46, nr: 11, uTile: 5.5, sweepTwist: 0.18, det: 10, lineFn: shortLine,
        liftFn: (az, el, fv, th) => 0.006 + Math.pow(Math.max(0, Math.sin(el)), 1.45) * 0.010 + Math.sin(th * 12) * 0.0028 * fv,
        aoFn: (az, el, fv, th) => clamp(0.62 + 0.20 * Math.sin(th * 12), 0.38, 0.92),
      });
      hb.whorlShell({
        whorlDir: W, na: 46, nr: 11, uTile: 5.0, sweepTwist: 0.28, det: 11,
        lineFn: (az) => shortLine(az) + 0.08,
        liftFn: (az, el, fv, th) => 0.009 + Math.pow(Math.max(0, Math.sin(el)), 1.35) * (0.014 + 0.006 * Math.max(0, Math.cos(az - 0.2))) + Math.sin(th * 11 + fv * 2.5) * 0.0048 * fv,
        aoFn: (az, el, fv, th) => clamp(0.78 + 0.24 * Math.sin(th * 11 + fv * 2.5), 0.42, 1.10),
        flexTip: 0.14,
      });
      for (let i = 0; i < 9; i++) {
        const f = i / 8;
        const d0 = slerpDir(W, sk.dirOf(-0.58, 0.68), lerp(0.30, 0.92, f));
        const d1 = sk.dirOf(lerp(-0.22, 0.78, f), lerp(0.24, 0.38, f) + (r() - 0.5) * 0.05);
        const pts = traceGeodesicHair(sk, { dStart: d0, dEnd: d1, off0: 0.0125, loft: 0.0115, steps: 8 });
        hb.chiseledLock(pts, mkLockW(pts, 0.016, 0.0014, 0.86 + r() * 0.28), { cam: 0.011, flex1: 0.16, ao0: 0.62, ao1: 1.06 });
      }
      break;
    }

    // 3) PIXIE — refined feathered short crop with soft side-swept fringe & tucked ear wisps
    case 'pixie': {
      const W = norm3([-0.32, 0.84, -0.43]);
      const pixieLine = (az) => {
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        if (a < 0.66) return 0.34 + 0.04 * Math.sin((a / 0.66) * PI);
        if (a < 1.28) return lerp(0.34, -0.22, (a - 0.66) / 0.62);
        if (a < 1.74) return lerp(-0.22, -0.06, Math.sin(((a - 1.28) / 0.46) * PI)) - 0.12 * ((a - 1.28) / 0.46);
        return lerp(-0.28, -0.58, sm01(1.74, PI, a));
      };
      hb.whorlShell({
        whorlDir: W, na: 46, nr: 11, uTile: 5.5, sweepTwist: 0.24, det: 10, lineFn: pixieLine,
        liftFn: (az, el, fv, th) => 0.0055 + Math.pow(Math.max(0, Math.sin(el)), 1.5) * 0.009 + Math.sin(th * 14) * 0.0024 * fv,
        aoFn: (az, el, fv, th) => clamp(0.64 + 0.18 * Math.sin(th * 14), 0.40, 0.94),
      });
      hb.whorlShell({
        whorlDir: W, na: 46, nr: 11, uTile: 5.2, sweepTwist: 0.36, det: 11,
        lineFn: (az) => pixieLine(az) + 0.06,
        liftFn: (az, el, fv, th) => 0.0085 + Math.pow(Math.max(0, Math.sin(el)), 1.4) * (0.012 + 0.005 * Math.max(0, Math.cos(az - 0.35))) + Math.sin(th * 13 + fv * 2.2) * 0.0040 * fv,
        aoFn: (az, el, fv, th) => clamp(0.78 + 0.22 * Math.sin(th * 13 + fv * 2.2), 0.44, 1.08),
        flexTip: 0.18,
      });
      // Delicate long sweeping side-fringe curving across brow toward right temple
      for (let i = 0; i < 9; i++) {
        const f = i / 8;
        const d0 = slerpDir(W, sk.dirOf(-0.62, 0.66), lerp(0.35, 0.94, f));
        const d1 = sk.dirOf(lerp(-0.26, 0.88, f), lerp(0.22, 0.30, f) + (r() - 0.5) * 0.03);
        const pts = traceGeodesicHair(sk, { dStart: d0, dEnd: d1, off0: 0.011, loft: 0.010, steps: 8 });
        hb.chiseledLock(pts, mkLockW(pts, 0.0145, 0.0012, 0.90 + r() * 0.20), { cam: 0.009, flex1: 0.22, ao0: 0.66, ao1: 1.06 });
      }
      addTempleWisps(hb, sk, { drop: 0.032, w: 0.0095, flex1: 0.22 });
      break;
    }

    // 4) UNDERCUT — tightly buzzed sides & nape contrasted with sleek asymmetric side-swept top shells!
    case 'undercut': {
      const W = norm3([-0.38, 0.84, -0.38]);
      // Close-cropped buzzed lower sides & nape
      hb.whorlShell({
        whorlDir: W, na: 42, nr: 10, uTile: 6.5, det: 10, lineFn: (az) => hairlineEl(az, 'tight'),
        liftFn: (az, el) => 0.0042 + Math.pow(Math.max(0, Math.sin(el)), 2.2) * 0.003,
        aoFn: (az, el, fv) => lerp(0.50, 0.72, fv),
      });
      // Sleek asymmetric swept-over top shell (starts at left part, tapers cleanly onto right crown & temple — zero hovering shelf!)
      hb.partedShell({
        partX: -0.44, sides: [1], nu: 26, nv: 11, uTile: 5.0, det: 10,
        ridgeAmp: 0.0042, ridgeN: 10, rootLift: 0.0115, baseOff: 0.0062, openFront: 0.56,
        elEndFn: (u) => lerp(0.24, 0.38, u), dropFn: () => 0.0, isUnder: true,
      });
      hb.partedShell({
        partX: -0.44, sides: [1], nu: 26, nv: 11, uTile: 4.8, det: 11,
        ridgeAmp: 0.0062, ridgeN: 9, rootLift: 0.015, baseOff: 0.0082, openFront: 0.52,
        elEndFn: (u) => lerp(0.18, 0.34, u), dropFn: () => 0.0,
        flexTip: 0.22,
      });
      for (let i = 0; i < 10; i++) {
        const f = i / 9;
        const ang = lerp(0.62, PI - 0.52, f);
        const d0 = norm3([-0.44 * Math.sin(clamp((1 - f) * 1.1, 0, 1) * PI * 0.5), Math.sin(ang), Math.cos(ang)]);
        const d1 = sk.dirOf(lerp(0.26, 1.48, f), lerp(0.24, 0.36, f) + (r() - 0.5) * 0.04);
        const pts = traceGeodesicHair(sk, { dStart: d0, dEnd: d1, off0: 0.009, loft: 0.0095, steps: 8 });
        hb.chiseledLock(pts, mkLockW(pts, 0.0165, 0.0014, 0.88 + r() * 0.24), { cam: 0.0095, flex1: 0.24, ao0: 0.64, ao1: 1.06 });
      }
      break;
    }

    // 5) SLICKBACK — noble knightly medium waves combed cleanly off the forehead to collar length
    case 'slickback': {
      const W = norm3([0, 0.36, -0.93]);
      const slickLine = (az) => hairlineEl(az, 'tight');
      hb.whorlShell({
        whorlDir: W, na: 46, nr: 12, uTile: 5.5, det: 10, lineFn: slickLine,
        liftFn: (az, el, fv, th) => {
          const frontPomp = Math.pow(Math.max(0, Math.cos(az)), 1.4) * Math.sin(fv * PI * 0.9);
          return 0.0068 + frontPomp * 0.012 + Math.sin(th * 14) * 0.0036 * Math.sin(fv * PI);
        },
        aoFn: (az, el, fv, th) => clamp(0.66 + 0.22 * Math.sin(th * 14), 0.40, 1.00),
      });
      // Seamless swept-back collar-length inner + ragged outer medieval shells draping smoothly down the nape!
      hb.partedShell({
        partX: 0.0, nu: 26, nv: 12, uTile: 5.2, det: 10,
        ridgeAmp: 0.0055, ridgeN: 11, rootLift: 0.010, baseOff: 0.006,
        spineStart: 0.72, spineEnd: PI - 0.32, openFront: 1.04,
        dropFn: (u) => lerp(0.055, 0.118, u), waveAmp: 0.008, tipCurl: 0.006, isUnder: true, flexTip: 0.36,
      });
      hb.partedShell({
        partX: 0.0, nu: 26, nv: 12, uTile: 5.0, det: 11,
        ridgeAmp: 0.0088, ridgeN: 10, rootLift: 0.0135, baseOff: 0.0085,
        spineStart: 0.76, spineEnd: PI - 0.32, openFront: 1.08,
        dropFn: (u) => lerp(0.048, 0.104, u), waveAmp: 0.010, tipCurl: 0.010, flexTip: 0.42,
      });
      // Heroic front-to-back pompadour wave ridges blending smoothly INTO the swept back crown (no sticking-out ducktail!)
      for (let i = 0; i < 11; i++) {
        const f = i / 10 - 0.5;
        const d0 = sk.dirOf(f * 1.32, 0.44 + (0.25 - f * f) * 0.14);
        const d1 = sk.dirOf(Math.sign(f || 1) * (PI - Math.abs(f) * 0.85), -0.06);
        const pts = traceGeodesicHair(sk, { dStart: d0, dEnd: d1, drop: 0.024, off0: 0.0085, loft: 0.0125 * (1 - Math.abs(f) * 0.55), outSweep: 0.006, tipCurl: 0.004, waveAmp: 0.004, steps: 9 });
        hb.chiseledLock(pts, mkLockW(pts, 0.018, 0.0014, 0.90 + r() * 0.20), { cam: 0.0095, flex1: 0.24, ao0: 0.66, ao1: 1.06 });
      }
      break;
    }

    // 6) TONSURE — plush monastic ring of layered medieval hair around a cleanly shaved bare crown
    case 'tonsure': {
      const W = norm3([0, 0.99, -0.10]);
      hb.whorlShell({
        whorlDir: W, na: 46, nr: 9, uTile: 5.5, det: 10, openTop: true, phiMin: 0.78,
        lineFn: (az) => hairlineEl(az, 'low') - 0.12,
        liftFn: (az, el, fv, th) => 0.0062 + Math.sin(fv * PI * 0.76) * 0.0085 + Math.sin(th * 16) * 0.0032 * fv,
        aoFn: (az, el, fv, th) => clamp(0.62 + 0.22 * Math.sin(th * 16), 0.38, 0.98),
      });
      hb.whorlShell({
        whorlDir: W, na: 46, nr: 9, uTile: 5.2, det: 11, openTop: true, phiMin: 0.82,
        lineFn: (az) => hairlineEl(az, 'low') - 0.16,
        liftFn: (az, el, fv, th) => 0.0090 + Math.sin(fv * PI * 0.76) * 0.0110 + Math.sin(th * 15 + fv * 1.8) * 0.0048 * fv,
        aoFn: (az, el, fv, th) => clamp(0.76 + 0.24 * Math.sin(th * 15 + fv * 1.8), 0.42, 1.08),
        flexTip: 0.20,
      });
      break;
    }

    // 7) SHAGGY — layered wanderer / swordsman cut (exact verified Look D!)
    case 'shaggy': {
      const partX = -0.16;
      const shaggyDrop = (u) => lerp(0.085, 0.165, Math.sin(clamp(u, 0, 1) * PI * 0.72));
      hb.partedShell({
        partX, nu: 28, nv: 12, uTile: 5.5, det: 10, ridgeAmp: 0.006, ridgeN: 10, rootLift: 0.009, baseOff: 0.0055,
        dropFn: (u) => shaggyDrop(u) * 1.04, waveAmp: 0.011, waveFreq: 1.6, tipCurl: 0.012, openFront: 0.70, isUnder: true, flexTip: 0.52,
      });
      hb.partedShell({
        partX, nu: 28, nv: 12, uTile: 5.0, det: 11, ridgeAmp: 0.0105, ridgeN: 9, rootLift: 0.015, baseOff: 0.0085,
        dropFn: (u) => shaggyDrop(u) * 0.88, waveAmp: 0.015, waveFreq: 1.8, tipCurl: 0.020, openFront: 0.68, flexTip: 0.62,
      });
      for (const s of [-1, 1]) {
        for (let k = 0; k < 5; k++) {
          const f = k / 4;
          const d0 = norm3([partX, lerp(0.72, 0.98, f), lerp(0.68, 0.05, f)]);
          const d1 = sk.dirOf(s * lerp(0.68, 1.55, f), lerp(0.14, 0.04, f));
          const pts = traceGeodesicHair(sk, { dStart: d0, dEnd: d1, drop: lerp(0.05, 0.12, f), off0: 0.012, loft: 0.015, tipCurl: 0.018, waveAmp: 0.012, wavePhase: k * 1.9, steps: 9 });
          hb.chiseledLock(pts, mkLockW(pts, 0.016, 0.0014, 0.85 + r() * 0.30), { cam: 0.012, flex1: 0.55, ao0: 0.62, ao1: 1.08 });
        }
      }
      break;
    }

    // 8) PAGEBOY — historical medieval Knight's Page: rounded tucked-under collar cut + thick straight bangs
    case 'pageboy': {
      const pageDrop = (u) => lerp(0.092, 0.122, sm01(0.2, 1.0, u));
      hb.partedShell({
        partX: 0.0, nu: 28, nv: 12, uTile: 5.5, det: 10, ridgeAmp: 0.0045, ridgeN: 12, rootLift: 0.011, baseOff: 0.006,
        dropFn: pageDrop, waveAmp: 0.003, tipCurl: -0.024, openFront: 0.58, isUnder: true, flexTip: 0.38,
      });
      hb.partedShell({
        partX: 0.0, nu: 28, nv: 12, uTile: 5.2, det: 11, ridgeAmp: 0.0075, ridgeN: 11, rootLift: 0.015, baseOff: 0.009,
        dropFn: (u) => pageDrop(u) * 0.92, waveAmp: 0.004, tipCurl: -0.020, openFront: 0.56, flexTip: 0.44,
      });
      // Classic thick straight brow-skimming medieval fringe connecting seamlessly into the rounded pageboy sides
      for (let i = 0; i < 12; i++) {
        const f = i / 11, az = lerp(-0.68, 0.68, f);
        const d0 = sk.dirOf(az * 0.70, 1.12);
        const d1 = sk.dirOf(az, 0.22 + Math.abs(az) * 0.04);
        const pts = traceGeodesicHair(sk, { dStart: d0, dEnd: d1, off0: 0.010, loft: 0.010, steps: 7 });
        hb.chiseledLock(pts, mkLockW(pts, 0.0175, 0.0022, 0.94 + r() * 0.14), { cam: 0.0095, flex1: 0.18, ao0: 0.64, ao1: 1.04 });
      }
      break;
    }

    // 9) BOB — tailored side-parted chin-length medieval bob with smooth inward cheek curl & swept bangs
    case 'bob': {
      const partX = -0.26;
      const bobDrop = (u) => lerp(0.112, 0.142, sm01(0.2, 1.0, u));
      hb.partedShell({
        partX, nu: 28, nv: 12, uTile: 5.5, det: 10, ridgeAmp: 0.005, ridgeN: 11, rootLift: 0.010, baseOff: 0.006,
        dropFn: bobDrop, waveAmp: 0.005, tipCurl: -0.020, openFront: 0.66, isUnder: true, flexTip: 0.44,
      });
      hb.partedShell({
        partX, nu: 28, nv: 12, uTile: 5.0, det: 11, ridgeAmp: 0.0085, ridgeN: 10, rootLift: 0.0145, baseOff: 0.009,
        dropFn: (u) => bobDrop(u) * 0.90, waveAmp: 0.007, tipCurl: -0.016, openFront: 0.64, flexTip: 0.50,
      });
      // Graceful side-swept forehead bangs flowing from the deep part across the brow
      for (let i = 0; i < 8; i++) {
        const f = i / 7;
        const d0 = norm3([partX, lerp(0.72, 0.96, f), lerp(0.66, 0.22, f)]);
        const d1 = sk.dirOf(lerp(-0.18, 0.78, f), lerp(0.24, 0.30, f));
        const pts = traceGeodesicHair(sk, { dStart: d0, dEnd: d1, off0: 0.012, loft: 0.011, steps: 7 });
        hb.chiseledLock(pts, mkLockW(pts, 0.016, 0.0014), { cam: 0.0095, flex1: 0.26, ao0: 0.66, ao1: 1.06 });
      }
      break;
    }

    // 10) CURLY — voluminous medieval curly shells + 20 true 3D helical corkscrew ringlet tubes & bouncy brow curls!
    case 'curly': {
      const curlDrop = (u) => lerp(0.115, 0.185, sm01(0.15, 1.0, u));
      hb.partedShell({
        partX: -0.08, nu: 28, nv: 12, uTile: 6.0, det: 10, ridgeAmp: 0.0085, ridgeN: 12, rootLift: 0.015, baseOff: 0.0085,
        dropFn: curlDrop, waveAmp: 0.018, waveFreq: 2.8, tipCurl: 0.016, openFront: 0.68, isUnder: true, flexTip: 0.55,
      });
      hb.partedShell({
        partX: -0.08, nu: 28, nv: 12, uTile: 5.5, det: 11, ridgeAmp: 0.013, ridgeN: 11, rootLift: 0.020, baseOff: 0.0115,
        dropFn: (u) => curlDrop(u) * 0.88, waveAmp: 0.022, waveFreq: 3.0, tipCurl: 0.022, openFront: 0.66, flexTip: 0.62,
      });
      // 20 true 3D helical corkscrew ringlet tubes wrapping around the lush curly silhouette
      for (let i = 0; i < 20; i++) {
        const az = 0.56 + (i / 19) * (TAU - 1.12);
        const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const backK = sm01(1.3, 2.3, a);
        const yEnd = 1.60 - 0.060 * backK + (h1(i + 5) - 0.5) * 0.028;
        const el0 = 0.82 + (i % 2) * 0.28 + h1(i + 15) * 0.12;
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
            const rC = sk.radAt(az, 0) + off + 0.005 + 0.024 * (0.45 + 0.55 * backK) * v * v;
            const bp = (yEq + (yEnd - yEq) * v) < 1.62 ? (1.62 - (yEq + (yEnd - yEq) * v)) * (0.26 * backK + 0.06 * (1 - backK)) : 0;
            bx = sk.cx + Math.sin(az) * rC; by = yEq + (yEnd - yEq) * v; bz = sk.cz + Math.cos(az) * rC - bp;
          }
          const amp = coilR * sm01(0.12, 0.42, t) * (1 - 0.28 * t);
          const ang = t * turns * TAU + ph;
          const sx = Math.cos(az), sz = -Math.sin(az), ox = Math.sin(az), oz = Math.cos(az);
          pts.push([bx + sx * Math.cos(ang) * amp + ox * Math.sin(ang) * amp * 0.85, by, bz + sz * Math.cos(ang) * amp + oz * Math.sin(ang) * amp * 0.85]);
          const rad = 0.0112 * (0.75 + 0.35 * Math.sin(t * PI)) * (1 - 0.52 * t * t);
          rxs.push(s === segs ? 0.003 : rad); rzs.push(s === segs ? 0.003 : rad * 0.88);
        }
        hb.tube(pts, rxs, rzs, { sides: 5, uScale: 1.4, vScale: 2.2, ao0: 0.54 + (i % 2) * 0.1, ao1: 0.98, flex0: 0, flex1: 0.65, flexPow: 1.6, ph, chest: backK > 0.4, capEnd: true });
      }
      // Bouncy curled brow locks
      for (let i = 0; i < 7; i++) {
        const az = lerp(-0.52, 0.52, i / 6);
        const pts = traceGeodesicHair(sk, { dStart: sk.dirOf(az * 0.8, 1.05), dEnd: sk.dirOf(az + (r() - 0.5) * 0.20, 0.28 + r() * 0.08), off0: 0.014, loft: 0.014, steps: 7 });
        hb.chiseledLock(pts, mkLockW(pts, 0.016, 0.0014), { cam: 0.011, flex1: 0.32, ao0: 0.64, ao1: 1.06 });
      }
      break;
    }

    // 11) WILD — rugged unkempt barbarian/ranger mane: deep choppy medieval shells + wild windswept clumps
    case 'wild': {
      const wildDrop = (u) => lerp(0.115, 0.245, Math.sin(clamp(u, 0, 1) * PI * 0.68));
      hb.partedShell({
        partX: 0.04, nu: 30, nv: 13, uTile: 5.5, det: 10, ridgeAmp: 0.0085, ridgeN: 10, rootLift: 0.013, baseOff: 0.007,
        dropFn: (u) => wildDrop(u) * 1.04, waveAmp: 0.018, waveFreq: 2.2, tipCurl: 0.022, openFront: 0.66, isUnder: true, chest: true, flexTip: 0.68,
      });
      hb.partedShell({
        partX: 0.04, nu: 30, nv: 13, uTile: 4.8, det: 11, ridgeAmp: 0.014, ridgeN: 9, rootLift: 0.019, baseOff: 0.010,
        dropFn: (u) => wildDrop(u) * 0.86, waveAmp: 0.024, waveFreq: 2.5, tipCurl: 0.032, openFront: 0.62, chest: true, flexTip: 0.78,
      });
      for (const s of [-1, 1]) {
        for (let k = 0; k < 7; k++) {
          const f = k / 6;
          const ang = lerp(0.58, PI - 0.45, f);
          const d0 = norm3([0.04, Math.sin(ang), Math.cos(ang)]);
          const d1 = sk.dirOf(s * lerp(0.58, 2.25, f) + (r() - 0.5) * 0.16, lerp(0.18, 0.04, f));
          const pts = traceGeodesicHair(sk, {
            dStart: d0, dEnd: d1, drop: lerp(0.06, 0.19, f) + (r() - 0.5) * 0.04,
            off0: 0.013, loft: 0.018, outSweep: 0.018, tipCurl: 0.028, waveAmp: 0.018, waveFreq: 2.3, wavePhase: k * 2.1 + s, steps: 10,
          });
          hb.chiseledLock(pts, mkLockW(pts, 0.017, 0.0012, 0.82 + r() * 0.36), { cam: 0.013, chest: f > 0.4, flex1: 0.76, ao0: 0.60, ao1: 1.08 });
        }
      }
      break;
    }

    // 12) LONG — lush seamless crown-parted V-tapered flowing waves (exact verified Look D!)
    case 'long': {
      const partX = -0.02;
      const longDrop = (u) => lerp(0.17, 0.36, Math.sin(clamp(u, 0, 1) * PI * 0.62));
      hb.partedShell({
        partX, nu: 30, nv: 14, uTile: 6.0, det: 10, ridgeAmp: 0.0065, ridgeN: 11, rootLift: 0.0095, baseOff: 0.0055,
        dropFn: (u) => longDrop(u) * 1.02, waveAmp: 0.015, waveFreq: 2.0, backClear: 0.032, shoulderPush: 0.016, openFront: 0.74, isUnder: true, chest: true, flexTip: 0.82,
      });
      hb.partedShell({
        partX, nu: 30, nv: 14, uTile: 5.2, det: 11, ridgeAmp: 0.011, ridgeN: 10, rootLift: 0.0155, baseOff: 0.0085,
        dropFn: (u) => longDrop(u) * 0.88, waveAmp: 0.019, waveFreq: 2.2, tipCurl: 0.014, backClear: 0.038, shoulderPush: 0.020, openFront: 0.72, chest: true, flexTip: 0.90,
      });
      for (const s of [-1, 1]) {
        for (let k = 0; k < 5; k++) {
          const f = k / 4;
          const ang = lerp(0.62, 1.85, f);
          const d0 = norm3([partX, Math.sin(ang), Math.cos(ang)]);
          const pts = traceGeodesicHair(sk, {
            dStart: d0, dEnd: sk.dirOf(s * lerp(0.74, 1.75, f), 0.06), drop: lerp(0.14, 0.26, f),
            off0: 0.012, loft: 0.0155, backClear: 0.022, shoulderPush: 0.016, waveAmp: 0.016, waveFreq: 2.1, wavePhase: k * 1.7 + s, steps: 11,
          });
          hb.chiseledLock(pts, mkLockW(pts, 0.017, 0.0014, 0.85 + r() * 0.30), { cam: 0.012, chest: true, flex1: 0.82, ao0: 0.62, ao1: 1.08 });
        }
      }
      break;
    }

    // 13) FLOWING — extra-long regal cascades past the shoulder blades with dramatic layered S-waves
    case 'flowing': {
      const partX = 0.0;
      const flowDrop = (u) => lerp(0.21, 0.44, Math.sin(clamp(u, 0, 1) * PI * 0.60));
      hb.partedShell({
        partX, nu: 32, nv: 16, uTile: 6.2, det: 10, ridgeAmp: 0.007, ridgeN: 12, rootLift: 0.0105, baseOff: 0.006,
        dropFn: (u) => flowDrop(u) * 1.02, waveAmp: 0.018, waveFreq: 2.4, backClear: 0.038, shoulderPush: 0.020, openFront: 0.74, isUnder: true, chest: true, flexTip: 0.90,
      });
      hb.partedShell({
        partX, nu: 32, nv: 16, uTile: 5.4, det: 11, ridgeAmp: 0.012, ridgeN: 10, rootLift: 0.0165, baseOff: 0.009,
        dropFn: (u) => flowDrop(u) * 0.86, waveAmp: 0.022, waveFreq: 2.6, tipCurl: 0.016, backClear: 0.044, shoulderPush: 0.024, openFront: 0.72, chest: true, flexTip: 0.98,
      });
      for (const s of [-1, 1]) {
        for (let k = 0; k < 6; k++) {
          const f = k / 5;
          const ang = lerp(0.60, 2.05, f);
          const d0 = norm3([partX, Math.sin(ang), Math.cos(ang)]);
          const pts = traceGeodesicHair(sk, {
            dStart: d0, dEnd: sk.dirOf(s * lerp(0.74, 2.15, f), 0.06), drop: lerp(0.17, 0.35, f),
            off0: 0.0125, loft: 0.016, backClear: 0.028, shoulderPush: 0.020, waveAmp: 0.019, waveFreq: 2.4, wavePhase: k * 1.6 + s, steps: 12,
          });
          hb.chiseledLock(pts, mkLockW(pts, 0.018, 0.0014, 0.86 + r() * 0.28), { cam: 0.0125, chest: true, flex1: 0.94, ao0: 0.62, ao1: 1.08 });
        }
      }
      break;
    }

    // 14) HALF-UP — long medieval flowing shells with upper temple sweeps bound in a back leather half-tail!
    case 'halfup': {
      const huDrop = (u) => lerp(0.16, 0.35, Math.sin(clamp(u, 0, 1) * PI * 0.62));
      hb.partedShell({
        partX: 0.0, nu: 30, nv: 14, uTile: 5.8, det: 10, ridgeAmp: 0.0065, ridgeN: 11, rootLift: 0.009, baseOff: 0.0055,
        dropFn: (u) => huDrop(u) * 1.02, waveAmp: 0.015, waveFreq: 2.0, backClear: 0.034, shoulderPush: 0.016, openFront: 0.78, isUnder: true, chest: true, flexTip: 0.82,
      });
      hb.partedShell({
        partX: 0.0, nu: 30, nv: 14, uTile: 5.2, det: 11, ridgeAmp: 0.010, ridgeN: 10, rootLift: 0.014, baseOff: 0.0085,
        dropFn: (u) => huDrop(u) * 0.86, waveAmp: 0.018, waveFreq: 2.2, tipCurl: 0.012, backClear: 0.040, shoulderPush: 0.018, openFront: 0.78, chest: true, flexTip: 0.88,
      });
      const kEl = hat ? -0.06 : 0.22;
      const knot = sk.pt(PI, kEl, 0.018);
      const tDir = norm3([0, Math.sin(kEl) - 0.18, -Math.cos(kEl)]);
      // Swept-back upper temple locks converging smoothly into the half-up leather tie
      for (const s of [-1, 1]) {
        for (let k = 0; k < 5; k++) {
          const f = k / 4;
          const d0 = sk.dirOf(s * lerp(0.56, 1.24, f), lerp(0.46, 0.24, f));
          const dTie = sk.dirOf(PI, kEl);
          const pts = [];
          for (let j = 0; j <= 7; j++) {
            const t = j / 7;
            const d = slerpDir(d0, dTie, t);
            const p = sk.ptDir(d, 0.014 + 0.005 * Math.sin(t * PI));
            pts.push(j === 7 ? [lerp(p[0], knot[0], 0.82), lerp(p[1], knot[1], 0.82), lerp(p[2], knot[2], 0.82)] : p);
          }
          hb.chiseledLock(pts, mkLockW(pts, 0.016, 0.006), { cam: 0.0085, flex1: 0.02, ao0: 0.64, ao1: 0.98 });
        }
      }
      const tieP = add3(knot, mul3(tDir, 0.008));
      hb.ellipsoid(knot, 0.024, 0.022, 0.020, { nu: 10, nv: 6, ao0: 0.52, ao1: 0.76, bias: -1 });
      hb.tieBand(tieP, tDir, 0.022, 0.020, 0.008, { bias: -1 });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU, drop = 0.27 + (r() - 0.5) * 0.045;
        const pts = [];
        for (let s = 0; s <= 10; s++) {
          const t = s / 10;
          const archZ = -0.024 * Math.sin(Math.min(1, t * 1.8) * PI * 0.5) - 0.044 * t;
          const archY = 0.010 * Math.sin(Math.min(1, t * 2.2) * PI) - drop * Math.pow(t, 1.22);
          const sw = 0.012 + 0.032 * Math.sin(t * PI * 0.85) * (1 - 0.36 * t * t);
          pts.push([tieP[0] + Math.cos(a) * sw + Math.sin(t * PI * 2.0 + a) * 0.010 * t, tieP[1] + archY, tieP[2] + archZ + Math.sin(a) * sw * 0.55]);
        }
        hb.chiseledLock(pts, mkLockW(pts, 0.019, 0.0014, 0.88 + r() * 0.24), {
          cam: 0.011, chest: true, flex0: 0.04, flex1: 0.94, ao0: 0.64, ao1: 1.08, bias: -1, out: [Math.cos(a) * 0.65, 0.14, -0.75],
        });
      }
      addTempleWisps(hb, sk, { drop: 0.075, w: 0.0105, flex1: 0.56 });
      break;
    }

    // 15) PONYTAIL — seamless radial medieval shell -> leather tie -> chiseled wavy cascading tail (verified Look D!)
    case 'ponytail': {
      const pEl = hat ? -0.10 : 0.14;
      const tieDir = sk.dirOf(PI, pEl);
      const tie = sk.ptDir(tieDir, 0.016);
      addGatheredCrown(hb, sk, tieDir);
      addTempleWisps(hb, sk, { drop: 0.052, w: 0.009, flex1: 0.38 });
      hb.tieBand(tie, [0, Math.sin(pEl) - 0.34, -Math.cos(pEl)], 0.024, 0.024, 0.011, { bias: -1 });
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU, outer = i % 2 === 0;
        const drop = (outer ? 0.30 : 0.35) + (r() - 0.5) * 0.06;
        const pts = [];
        for (let s = 0; s <= 12; s++) {
          const t = s / 12;
          const archZ = -0.048 * Math.sin(Math.min(1, t * 1.40) * PI * 0.5) - 0.024 * t * t;
          const archY = 0.019 * Math.sin(Math.min(1, t * 2.15) * PI) - drop * Math.pow(t, 1.30);
          const swell = (outer ? 0.014 : 0.006) + (outer ? 0.042 : 0.020) * Math.sin(t * PI * 0.88) * (1 - 0.36 * t * t);
          pts.push([tie[0] + Math.cos(a) * swell + Math.sin(t * PI * 2.0 + a) * 0.013 * t, tie[1] + archY + Math.sin(a) * 0.010 * (1 - t), tie[2] + archZ + Math.sin(a) * swell * 0.58]);
        }
        hb.chiseledLock(pts, mkLockW(pts, 0.022, 0.0014, 0.85 + r() * 0.30), {
          cam: 0.0135, chest: true, flex0: 0.04, flex1: 0.96, ao0: outer ? 0.66 : 0.40, ao1: 1.08, bias: -1, out: [Math.cos(a) * 0.72, 0.16, -0.68 + Math.sin(a) * 0.30],
        });
      }
      break;
    }

    // 16) HIGH PONYTAIL — sleek 360° high-gathered medieval crown + tall arching dynamic cascading plume!
    case 'highponytail': {
      const pEl = hat ? 0.02 : 0.58;
      const tieDir = sk.dirOf(PI, pEl);
      const tie = sk.ptDir(tieDir, 0.017);
      addGatheredCrown(hb, sk, tieDir, { ridge: 0.0038 });
      addTempleWisps(hb, sk, { drop: 0.056, w: 0.0095, flex1: 0.48 });
      const tDir = norm3([0, Math.sin(pEl) + 0.18, -Math.cos(pEl)]);
      hb.ellipsoid(tie, 0.027, 0.026, 0.024, { nu: 10, nv: 6, ao0: 0.50, ao1: 0.76, bias: -1 });
      const tiePos = add3(tie, mul3(tDir, 0.011));
      hb.tieBand(tiePos, tDir, 0.025, 0.025, 0.010, { bias: -1 });
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU, outer = i % 2 === 0;
        const drop = (outer ? 0.37 : 0.42) + (r() - 0.5) * 0.06;
        const pts = [];
        for (let s = 0; s <= 12; s++) {
          const t = s / 12;
          const upArc = Math.sin(Math.min(1, t * 2.6) * PI * 0.78) * 0.058 * (1 - t);
          const outArc = Math.sin(Math.min(1, t * 1.85) * PI * 0.5) * 0.072;
          const swell = (outer ? 0.015 : 0.006) + (outer ? 0.044 : 0.022) * Math.sin(t * PI * 0.86) * (1 - 0.34 * t * t);
          pts.push([
            tiePos[0] + Math.cos(a) * swell + Math.sin(t * PI * 2.3 + a) * 0.013 * t,
            tiePos[1] + upArc - drop * Math.pow(t, 1.24) + Math.sin(a) * 0.010 * (1 - t),
            tiePos[2] - outArc - 0.036 * t + Math.sin(a) * swell * 0.58,
          ]);
        }
        hb.chiseledLock(pts, mkLockW(pts, 0.022, 0.0014, 0.86 + r() * 0.28), {
          cam: 0.013, chest: true, flex0: 0.04, flex1: 1.0, flexPow: 1.32, ao0: outer ? 0.66 : 0.42, ao1: 1.08, bias: -1, out: [Math.cos(a) * 0.68, 0.18, -0.70 + Math.sin(a) * 0.25],
        });
      }
      break;
    }

    // 17) TOPKNOT — closely-cropped warrior sides & nape + high gathered leather-bound coiled topknot + plume!
    case 'topknot': {
      const kEl = hat ? 0.16 : 1.04;
      const kDir = sk.dirOf(PI, kEl);
      // Tightly buzzed warrior lower sides & nape + gathered top ridges pulling up into topknot
      hb.whorlShell({
        whorlDir: kDir, na: 44, nr: 11, uTile: 5.5, det: 10, lineFn: (az) => hairlineEl(az, 'tight'),
        liftFn: (az, el, fv, th) => {
          const upper = sm01(0.32, 0.82, el);
          return 0.0044 + upper * (0.0065 + Math.sin(th * 14) * 0.0032);
        },
        aoFn: (az, el, fv, th) => clamp(0.56 + 0.24 * sm01(0.3, 0.8, el) * (0.5 + 0.5 * Math.sin(th * 14)), 0.40, 1.02),
      });
      const knot = sk.ptDir(kDir, 0.012);
      hb.ellipsoid(add3(knot, mul3(kDir, 0.005)), 0.028, 0.026, 0.026, { nu: 10, nv: 6, ao0: 0.52, ao1: 0.78, bias: -1 });
      const tieP = add3(knot, mul3(kDir, 0.014));
      hb.tieBand(tieP, kDir, 0.024, 0.024, 0.011, { bias: -1 });
      hb.ellipsoid(add3(tieP, mul3(kDir, 0.022)), 0.032, 0.028, 0.030, { nu: 12, nv: 7, ao0: 0.56, ao1: 0.86, bias: -1 });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU, len = 0.14 + (r() - 0.5) * 0.038;
        const pts = [];
        for (let s = 0; s <= 7; s++) {
          const t = s / 7;
          const arch = Math.sin(Math.min(1, t * 2.2) * PI * 0.65);
          const spr = 0.010 + 0.020 * Math.sin(t * PI * 0.76);
          pts.push([tieP[0] + Math.cos(a) * spr, tieP[1] + 0.040 * arch - len * t * t, tieP[2] - 0.050 * Math.sin(t * PI * 0.6) - 0.056 * t + Math.sin(a) * spr * 0.65]);
        }
        hb.chiseledLock(pts, mkLockW(pts, 0.0165, 0.0014, 0.88 + r() * 0.26), { cam: 0.010, flex0: 0, flex1: 0.72, ao0: 0.64, ao1: 1.06, bias: -1, out: [Math.cos(a) * 0.55, 0.32, -0.76] });
      }
      break;
    }

    // 18) BUN (BOUND UP) — seamless 360° combed crown shell -> leather tie -> plump sculpted braided chignon!
    case 'bun': {
      const bEl = hat ? -0.14 : 0.16;
      const bDir = sk.dirOf(PI, bEl);
      addGatheredCrown(hb, sk, bDir);
      const knot = sk.ptDir(bDir, 0.010);
      addBraidedBun(hb, sk, knot, bDir, [1, 0, 0], [0, Math.cos(bEl), Math.sin(bEl)], 1.0);
      addTempleWisps(hb, sk, { drop: 0.056, w: 0.0095, flex1: 0.50 });
      break;
    }

    // 19) TWIN BUNS — seamless center-parted medieval crown -> twin symmetrical coiled braided chignons!
    case 'twinbuns': {
      hb.partedShell({
        partX: 0.0, nu: 28, nv: 11, uTile: 5.5, det: 10, ridgeAmp: 0.0038, ridgeN: 12, rootLift: 0.006, baseOff: 0.0055,
        openFront: 0.62, elEndFn: (u) => lerp(0.18, -0.52, u), dropFn: () => 0.0,
      });
      const bEl = hat ? -0.06 : 0.42;
      for (const side of [-1, 1]) {
        const bAz = side * (PI - 0.64);
        const bDir = sk.dirOf(bAz, bEl);
        const knot = sk.ptDir(bDir, 0.010);
        const ux = [Math.cos(bAz), 0, -Math.sin(bAz)];
        const vx = [-Math.sin(bAz) * Math.sin(bEl), Math.cos(bEl), -Math.cos(bAz) * Math.sin(bEl)];
        addBraidedBun(hb, sk, knot, bDir, ux, vx, 0.84);
      }
      addTempleWisps(hb, sk, { drop: 0.056, w: 0.0095, flex1: 0.50 });
      break;
    }

    // 20) BRAID — seamless 360° combed crown shell gathered at nape -> thick 3-strand Lissajous plait + tassel!
    case 'braid': {
      const bEl = -0.10;
      const bDir = sk.dirOf(PI, bEl);
      addGatheredCrown(hb, sk, bDir);
      const knot = sk.ptDir(bDir, 0.010);
      const rootPos = [knot[0], knot[1] - 0.006, knot[2] - 0.006];
      hb.ellipsoid(rootPos, 0.032, 0.028, 0.026, { nu: 10, nv: 6, ao0: 0.50, ao1: 0.76, bias: -1 });
      hb.tieBand([knot[0], knot[1] - 0.014, knot[2] - 0.014], [0, -0.82, -0.57], 0.026, 0.023, 0.007, { bias: -1 });
      const plaitLen = 0.34;
      const spineFn = (t) => [
        rootPos[0],
        rootPos[1] - 0.012 - plaitLen * t,
        rootPos[2] - 0.012 - 0.048 * Math.sin(Math.min(1, t * 1.45) * PI * 0.5) - 0.026 * t,
      ];
      addLissajousBraid(hb, spineFn, { weaves: 4.6, steps: 36, rBase: 0.0138, ampX: 0.019, ampZ: 0.0115, flexMax: 0.92, ph: 0.5, bias: -1, tasselLen: 0.072, tasselN: 6 });
      addTempleWisps(hb, sk, { drop: 0.046, w: 0.009, flex1: 0.40 });
      break;
    }

    // 21) TWIN BRAIDS — seamless center-parted crown shell -> two lush front-shoulder 3-strand braids!
    case 'twinbraids': {
      hb.partedShell({
        partX: 0.0, nu: 28, nv: 11, uTile: 5.5, det: 10, ridgeAmp: 0.0042, ridgeN: 12, rootLift: 0.007, baseOff: 0.0058,
        openFront: 0.62, elEndFn: (u) => lerp(0.14, -0.52, u), dropFn: () => 0.0,
      });
      for (const side of [-1, 1]) {
        const kAz = side * 2.15, kEl = -0.14;
        const knot = sk.pt(kAz, kEl, 0.010);
        const rootP = [knot[0] + side * 0.006, knot[1] - 0.010, knot[2] + 0.004];
        hb.ellipsoid(rootP, 0.025, 0.024, 0.022, { nu: 10, nv: 6, ao0: 0.50, ao1: 0.76, bias: 0.5 });
        hb.tieBand([rootP[0] + side * 0.004, rootP[1] - 0.010, rootP[2] + 0.006], [side * 0.22, -0.94, 0.24], 0.021, 0.019, 0.006, { bias: 0.5 });
        const pLen = 0.33;
        const bSpine = (t) => [
          rootP[0] + side * (0.032 * Math.sin(Math.min(1, t * 1.9) * PI * 0.5) - 0.028 * Math.pow(t, 1.3)),
          rootP[1] - 0.010 - pLen * t,
          rootP[2] + 0.008 + 0.096 * Math.pow(Math.sin(Math.min(1, t * 1.35) * PI * 0.5), 1.35) + 0.012 * t,
        ];
        addLissajousBraid(hb, bSpine, {
          weaves: 4.2, steps: 30, rBase: 0.0115, ampX: 0.0155, ampZ: 0.010,
          flexMax: 0.76, ph: side * 1.2, phShift: side > 0 ? 0 : 1.1, bias: 0.85, tasselLen: 0.056, tasselN: 5,
        });
      }
      addTempleWisps(hb, sk, { drop: 0.050, w: 0.009, flex1: 0.45 });
      break;
    }

    // 22) SIDE BRAID — deep side-parted seamless crown swept asymmetrically into a thick left-shoulder braid!
    case 'sidebraid': {
      const partX = -0.32;
      hb.partedShell({
        partX, nu: 28, nv: 11, uTile: 5.5, det: 10, ridgeAmp: 0.0045, ridgeN: 12, rootLift: 0.0085, baseOff: 0.006,
        openFront: 0.62, elEndFn: (u) => lerp(0.14, -0.52, u), dropFn: () => 0.0,
      });
      // Graceful chiseled side-swept forehead bangs curving sleekly along the brow
      for (let i = 0; i < 7; i++) {
        const f = i / 6;
        const d0 = norm3([partX, lerp(0.70, 0.94, f), lerp(0.68, 0.24, f)]);
        const d1 = sk.dirOf(lerp(-0.14, 0.80, f), lerp(0.28, 0.34, f));
        const pts = traceGeodesicHair(sk, { dStart: d0, dEnd: d1, off0: 0.0085, loft: 0.0065, steps: 7 });
        hb.chiseledLock(pts, mkLockW(pts, 0.015, 0.0014), { cam: 0.0075, flex1: 0.20, ao0: 0.66, ao1: 1.04 });
      }
      const knot = sk.pt(1.95, -0.14, 0.011);
      const rootP = [knot[0] + 0.006, knot[1] - 0.010, knot[2] + 0.006];
      hb.ellipsoid(rootP, 0.029, 0.027, 0.025, { nu: 10, nv: 6, ao0: 0.52, ao1: 0.78, bias: 0.85 });
      hb.tieBand([rootP[0] + 0.004, rootP[1] - 0.010, rootP[2] + 0.008], [0.18, -0.94, 0.28], 0.024, 0.021, 0.007, { bias: 0.85 });
      const pLen = 0.35;
      const bSpine = (t) => [
        rootP[0] + 0.022 * Math.sin(Math.min(1, t * 1.9) * PI * 0.5) - 0.044 * Math.pow(t, 1.25),
        rootP[1] - 0.010 - pLen * t,
        rootP[2] + 0.010 + 0.100 * Math.pow(Math.sin(Math.min(1, t * 1.35) * PI * 0.5), 1.35) + 0.014 * t,
      ];
      addLissajousBraid(hb, bSpine, { weaves: 4.5, steps: 34, rBase: 0.0135, ampX: 0.0185, ampZ: 0.0115, flexMax: 0.82, ph: 0.7, bias: 0.88, tasselLen: 0.066, tasselN: 6 });
      break;
    }

    // 23) CROWN BRAID — seamless parted crown shell + regal 3-strand woven halo diadem braid + soft brow waves!
    case 'crownedbraid': {
      hb.partedShell({
        partX: 0.0, nu: 28, nv: 11, uTile: 5.5, det: 10, ridgeAmp: 0.0045, ridgeN: 12, rootLift: 0.008, baseOff: 0.006,
        openFront: 0.60, elEndFn: (u) => lerp(0.16, -0.52, u), dropFn: () => 0.0,
      });
      // Soft tucked parted brow waves peeking gracefully below the woven halo braid
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const f = i / 3;
          const d0 = norm3([0, lerp(0.72, 0.90, f), lerp(0.68, 0.36, f)]);
          const d1 = sk.dirOf(s * lerp(0.32, 0.82, f), lerp(0.32, 0.38, f));
          const pts = traceGeodesicHair(sk, { dStart: d0, dEnd: d1, off0: 0.0075, loft: 0.0045, steps: 6 });
          hb.chiseledLock(pts, mkLockW(pts, 0.014, 0.0014), { cam: 0.006, flex1: 0.08, ao0: 0.64, ao1: 1.02 });
        }
      }
      // Snug sculpted 3-strand woven halo diadem perched high across the crown
      const haloPt = (t) => {
        const az = t * TAU, a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
        const el = 0.74 - 0.46 * sm01(0.25, PI, a);
        return sk.pt(az, el, 0.014);
      };
      const weaves = 9.0, steps = 60;
      for (let strand = 0; strand < 3; strand++) {
        const phS = (strand / 3) * TAU;
        const pts = [], rxs = [], rzs = [];
        for (let s = 0; s <= steps; s++) {
          const t = s / steps, az = t * TAU, sp = haloPt(t), ang = t * weaves * TAU + phS;
          const outAmp = 0.0062 * Math.cos(ang * 2), upAmp = 0.0105 * Math.sin(ang);
          pts.push([sp[0] + Math.sin(az) * outAmp, sp[1] + upAmp, sp[2] + Math.cos(az) * outAmp]);
          rxs.push(0.0098); rzs.push(0.0082);
        }
        hb.tube(pts, rxs, rzs, { sides: 5, uScale: 1.3, vScale: 7.5, ao0: 0.64, ao1: 0.98 });
      }
      addTempleWisps(hb, sk, { drop: 0.044, w: 0.0085, flex1: 0.34 });
      break;
    }

    // 24) WARRIOR BRAID (VIKING) — tightly buzzed sides + central raised mohawk 3-strand braid + brass cuffs + temple braids!
    case 'vikingbraid': {
      const W = norm3([0, 0.96, -0.26]);
      hb.whorlShell({
        whorlDir: W, na: 42, nr: 10, uTile: 6.5, det: 10, lineFn: (az) => hairlineEl(az, 'tight'),
        liftFn: () => 0.0044, aoFn: (az, el, fv) => lerp(0.50, 0.74, fv),
      });
      const spinePt = (t) => {
        if (t <= 0.52) {
          const u = t / 0.52, th = 0.62 + u * (PI - 0.62 + 0.12);
          const az = th <= PI * 0.5 ? 0 : PI, el = th <= PI * 0.5 ? th : PI - th;
          return sk.pt(az, el, 0.017 + 0.005 * Math.sin(u * PI));
        }
        const v = (t - 0.52) / 0.48, nape = sk.pt(PI, -0.12, 0.017);
        return [nape[0], nape[1] - 0.30 * v, nape[2] - 0.042 * Math.sin(Math.min(1, v * 1.6) * PI * 0.5) - 0.026 * v];
      };
      const cPts = [], cRx = [], cRz = [];
      for (let s = 0; s <= 18; s++) {
        const t = s / 18; cPts.push(spinePt(t));
        const rC = 0.016 * (0.72 + 0.34 * Math.sin(t * PI * 0.7)) * (1 - 0.42 * Math.max(0, t - 0.5));
        cRx.push(rC * 1.25); cRz.push(rC * 0.85);
      }
      hb.tube(cPts, cRx, cRz, { sides: 6, uScale: 1.5, vScale: 3.5, ao0: 0.44, ao1: 0.66, flexFn: (t) => (t > 0.52 ? Math.pow((t - 0.52) / 0.48, 1.4) * 0.84 : 0), ph: 0.4, bias: -1, chest: true });
      const weaves = 7.4, steps = 54;
      for (let strand = 0; strand < 3; strand++) {
        const phS = (strand / 3) * TAU, pts = [], rxs = [], rzs = [];
        for (let s = 0; s <= steps; s++) {
          const t = s / steps, sp = spinePt(t);
          const env = sm01(0, 0.08, t) * (1 - 0.42 * Math.max(0, t - 0.52) / 0.48);
          const ang = t * weaves * TAU + phS, backF = sm01(0.32, 0.58, t);
          const ny = 1 - backF, nz = -backF, nl = Math.hypot(ny, nz) || 1;
          const bAmp = 0.0115 * env * Math.cos(ang * 2);
          pts.push([sp[0] + Math.sin(ang) * 0.022 * env, sp[1] + (ny / nl) * bAmp, sp[2] + (nz / nl) * bAmp]);
          const rad = (0.0145 - 0.0048 * Math.max(0, t - 0.52) / 0.48) * (0.8 + 0.2 * sm01(0, 0.08, t));
          rxs.push(rad * 1.12); rzs.push(rad * 0.88);
        }
        hb.tube(pts, rxs, rzs, { sides: 5, uScale: 1.4, vScale: 6.0, ao0: 0.64, ao1: 0.98, flexFn: (t) => (t > 0.52 ? Math.pow((t - 0.52) / 0.48, 1.4) * 0.88 : 0), ph: 0.4, bias: -1, chest: true, capStart: true, capEnd: true });
      }
      const napeP = spinePt(0.54), midP = spinePt(0.76), endP = spinePt(1.0);
      hb.tieBand(napeP, [0, -0.88, -0.45], 0.024, 0.021, 0.006, { reg: REG.leather, det: 4, bias: -1 });
      hb.tieBand(midP, [0, -0.98, -0.18], 0.018, 0.016, 0.005, { reg: REG.brass, det: 2, flex: 0.42, ph: 0.4, bias: -1, chest: true });
      hb.tieBand(endP, [0, -1, -0.06], 0.013, 0.012, 0.006, { reg: REG.brass, det: 2, flex: 0.88, ph: 0.4, bias: -1, chest: true });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU, pts = [], tLen = 0.064 + h1(i + 51) * 0.02;
        for (let s = 0; s <= 4; s++) {
          const t = s / 4, fl = 0.004 + 0.012 * Math.sin(t * PI * 0.72);
          pts.push([endP[0] + Math.cos(a) * fl, endP[1] - 0.002 - tLen * t, endP[2] + Math.sin(a) * fl * 0.85]);
        }
        hb.chiseledLock(pts, mkLockW(pts, 0.011, 0.0012), { out: [Math.cos(a) * 0.6, 0, -0.8 + Math.sin(a) * 0.3], cam: 0.0055, chest: true, flex0: 0.88, flex1: 0.98, flexPow: 1.0, ph: 0.4 + i * 0.3, bias: -1, ao0: 0.64, ao1: 1.02 });
      }
      for (const side of [-1, 1]) {
        const tPts = [], tR = [];
        for (let s = 0; s <= 12; s++) {
          const t = s / 12, az = side * (0.62 + t * (PI - 0.78)), el = 0.54 - 0.64 * t + 0.14 * Math.sin(t * PI);
          tPts.push(sk.pt(az, el, 0.011 + 0.003 * Math.sin(t * PI * 8)));
          tR.push(0.0075 * (0.82 + 0.24 * Math.sin(t * PI * 10)));
        }
        hb.tube(tPts, tR, tR, { sides: 5, uScale: 1.2, vScale: 3.0, ao0: 0.62, ao1: 0.92, capStart: true, capEnd: true });
      }
      break;
    }

    // 25) LOCS (DREADLOCKS) — seamless parted crown shell + shadowed inner drape + 30 volumetric 3D twisted rope locs!
    case 'dreadlocks': {
      hb.partedShell({
        partX: 0.0, nu: 26, nv: 12, uTile: 6.0, det: 10, ridgeAmp: 0.0055, ridgeN: 12, rootLift: 0.009, baseOff: 0.006,
        dropFn: (u) => lerp(0.14, 0.25, sm01(0.2, 1.0, u)), waveAmp: 0.008, backClear: 0.028, openFront: 0.74, isUnder: true, chest: true, flexTip: 0.72,
      });
      const rings = [
        { n: 18, el0: 0.96, off: 0.013, yBase: 1.545, az0: 0.56 },
        { n: 14, el0: 1.38, off: 0.0185, yBase: 1.515, az0: 0.54 },
      ];
      let locIdx = 0;
      for (const rg of rings) {
        for (let i = 0; i < rg.n; i++, locIdx++) {
          const az = rg.az0 + (i / (rg.n - 1)) * (TAU - rg.az0 * 2) + (h1(locIdx * 7) - 0.5) * 0.06;
          const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az)));
          const backK = sm01(1.1, 2.3, a);
          const yEnd = rg.yBase - 0.085 * backK + (h1(locIdx + 17) - 0.5) * 0.034;
          const segs = 12, tEq = 0.34, yEq = sk.cy;
          const pts = [], rxs = [], rzs = [], ph = locIdx * 1.93;
          for (let s = 0; s <= segs; s++) {
            const t = s / segs;
            let p;
            if (t <= tEq) {
              p = sk.pt(az, rg.el0 * (1 - t / tEq), rg.off + 0.004 * (t / tEq));
            } else {
              const v = (t - tEq) / (1 - tEq);
              const y = yEq + (yEnd - yEq) * Math.pow(v, 1.03);
              const rL = sk.radAt(az, 0) + rg.off + 0.005 + (0.016 + 0.012 * backK) * v * v;
              const bp = y < 1.62 ? (1.62 - y) * (0.28 * backK + 0.06 * (1 - backK)) : 0;
              const bend = 0.0075 * Math.sin(v * PI * 2.2 + ph) * v;
              const sx = Math.sin(az), cz = Math.cos(az);
              p = [sk.cx + sx * rL + cz * bend, y, sk.cz + cz * rL - sx * bend - bp];
              if (p[2] > sk.cz + 0.066 && Math.abs(p[0]) < 0.072 && p[1] > 1.64) p[0] += Math.sign(p[0] || sx || 1) * 0.016;
            }
            pts.push(p);
            const rBase = 0.0112 * (0.86 + 0.16 * Math.sin(t * PI * 9 + ph)) * (1 - 0.24 * t * t);
            rxs.push(s === segs ? 0.0058 : rBase); rzs.push(s === segs ? 0.0058 : rBase * 0.94);
          }
          hb.tube(pts, rxs, rzs, { sides: 5, uScale: 1.6, vScale: 4.0, ao0: 0.56 + (locIdx % 2) * 0.10, ao1: 0.96, flex0: 0, flex1: 0.80, flexPow: 1.5, ph, chest: true, capEnd: true });
          if (rg === rings[1] && (i === 0 || i === 1 || i === rg.n - 2 || i === rg.n - 1)) {
            const bi = 9, bp = pts[bi], bPrev = pts[bi - 1], bNext = pts[bi + 1];
            hb.tieBand(bp, [bNext[0] - bPrev[0], bNext[1] - bPrev[1], bNext[2] - bPrev[2]], 0.0132, 0.0128, 0.0055, { reg: i % 2 === 0 ? REG.brass : REG.leather, det: i % 2 === 0 ? 2 : 4, flex: Math.pow(bi / segs, 1.5) * 0.80, ph, chest: true });
          }
        }
      }
      break;
    }

    default:
      return null;
  }

  const part = hb.out();
  // Under open-back hats (kettlehat, straw, beret, leathercap), tuck upper crown vertices snugly
  // keeping det=11 outer shell slightly outside det=10 inner shell so nested shells never z-fight!
  if (hat && part && hat !== 'kingcrown') {
    const yBrim = sk.cy + (hat === 'leathercap' ? 0.004 : hat === 'kettlehat' ? 0.014 : 0.018);
    const P = part.pos, D = part.det, n = P.length / 3;
    for (let v = 0; v < n; v++) {
      const py = P[v * 3 + 1];
      if (py <= yBrim - 0.032) continue;
      const t = clamp((py - (yBrim - 0.032)) / 0.048, 0, 1);
      const blend = t * t * (3 - 2 * t);
      const dx = P[v * 3] - sk.cx, dy = py - sk.cy, dz = P[v * 3 + 2] - sk.cz;
      const rV = Math.hypot(dx, dy, dz);
      if (rV < 1e-4) continue;
      const az = Math.atan2(dx, dz), el = Math.asin(clamp(dy / rV, -1, 1));
      const rCap = sk.radAt(az, el) + (D[v] > 10.5 ? 0.0032 : 0.0018);
      if (rV > rCap) {
        const s = (rV * (1 - blend) + rCap * blend) / rV;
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
const GARMENT_PAD = {
  ragtunic: 0.010, shirt: 0.009, tunic: 0.012, dress: 0.011, robe: 0.014,
  jerkin: 0.014, chainshirt: 0.015, mail: 0.016, gambeson: 0.019,
  brigandine: 0.022, lightplate: 0.024, heavyplate: 0.030,
};

export function conformHairToBody(part, body, outfitEq, mHead, fHead) {
  if (!part || !body) return part;
  const pos = new Float32Array(part.pos);
  const n = part.n;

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

  const yOff = mHead && fHead ? ((fHead.lo[1] + fHead.hi[1]) - (mHead.lo[1] + mHead.hi[1])) * 0.5 : 0;
  let minY = 9;
  for (let v = 0; v < n; v++) if (pos[v * 3 + 1] < minY) minY = pos[v * 3 + 1];
  if (minY - yOff > 1.66) return { ...part, pos, nrm: computeNormals(pos, part.index) };

  const Y0 = 1.12, Y1 = 1.70, NY = 29, dy = (Y1 - Y0) / NY;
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

  const bt = outfitEq?.body?.t || '';
  const ck = outfitEq?.cloak?.t || (outfitEq?.back?.t === 'cloak' ? 'woolcloak' : '');
  const baseGarment = GARMENT_PAD[bt] || 0;
  const cloakAdd = ck ? (ck === 'furcloak' || ck === 'hoodedcloak' ? 0.022 : 0.015) : 0;
  const hp = part.hp, D = part.det;

  let moved = false;
  for (let v = 0; v < n; v++) {
    const i = v * 3;
    let px = pos[i], py = pos[i + 1], pz = pos[i + 2];
    const pyRef = py - yOff;
    if (pyRef >= 1.665 || py < Y0 || Math.abs(px) >= XMAX) continue;
    const iy = clamp(Math.floor((py - Y0) / dy), 0, NY - 1);
    const ix = clamp(Math.floor((px + XMAX) / dx), 0, NX - 1);
    const zb = zB2[iy * NX + ix], zf = zF2[iy * NX + ix];
    if (zb > zf) continue;

    // Keep det=11 outer shell slightly further out than det=10 inner shell even when pushed clear of armor!
    const layerOff = D && D[v] > 10.5 ? 0.004 : 0.0;
    let pad = 0.015 + layerOff + baseGarment * sm01(1.65, 1.56, pyRef) + cloakAdd * sm01(1.64, 1.54, pyRef);
    if (bt === 'brigandine' || bt === 'lightplate') {
      pad += 0.028 * sm01(0.11, 0.18, Math.abs(px)) * sm01(1.59, 1.50, pyRef) * sm01(1.38, 1.46, pyRef);
    } else if (bt === 'heavyplate') {
      pad += 0.042 * sm01(0.10, 0.18, Math.abs(px)) * sm01(1.60, 1.50, pyRef) * sm01(1.36, 1.46, pyRef);
    }

    const limBack = zb - pad;
    const limFront = zf + pad;
    if (pz > limBack && pz < limFront) {
      const zMid = (zb + zf) * 0.5;
      const bias = hp ? hp[v * 4 + 2] : 0;
      const goFront = bias > 0.35 && pz > zMid;
      pos[i + 2] = goFront ? limFront : limBack;
      moved = true;
    }
  }

  if (moved) {
    for (let v = 0; v < n; v++) {
      const i = v * 3, py = pos[i + 1], pyRef = py - yOff, px = pos[i];
      if (pyRef < 1.605 || pyRef >= 1.665 || Math.abs(px) >= XMAX) continue;
      const iyLo = clamp(Math.floor((1.59 + yOff - Y0) / dy), 0, NY - 1);
      const ix = clamp(Math.floor((px + XMAX) / dx), 0, NX - 1);
      const zb = zB2[iyLo * NX + ix], zf = zF2[iyLo * NX + ix];
      if (zb > zf) continue;
      const layerOff = D && D[v] > 10.5 ? 0.004 : 0.0;
      const pad = 0.014 + layerOff + baseGarment + cloakAdd;
      const bias = hp ? hp[v * 4 + 2] : 0;
      if (bias <= 0.35 && pos[i + 2] > zb - pad && pos[i + 2] < zf + pad) {
        const t = sm01(1.665, 1.605, pyRef);
        pos[i + 2] = pos[i + 2] + ((zb - pad) - pos[i + 2]) * t;
      }
    }
  }

  return { ...part, pos, nrm: moved || fHead ? computeNormals(pos, part.index) : part.nrm };
}

// ---------------- Ultra-Low-Cost Spring-Pendulum Hair Physics ----------------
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
  if (!rig.cape) head.updateWorldMatrix(true, false);
  const e = head.matrixWorld.elements;
  const sc = rig.scale || 1, invS = 1 / sc;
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
  const dfx = (fx - H.fx) * invDt, dfy = (fy - H.fy) * invDt, dfz = (fz - H.fz) * invDt;
  H.px = hx; H.py = hy; H.pz = hz;
  H.fx = fx; H.fy = fy; H.fz = fz;
  H.lastT = G.t;

  const lvx = wvx * rx + wvy * ry + wvz * rz;
  const lvy = wvx * ux + wvy * uy + wvz * uz;
  const lvz = wvx * fx + wvy * fy + wvz * fz;
  const turnX = dfx * rx + dfy * ry + dfz * rz;

  const t = G.t;
  const gust = WX.wind * (0.72 + 0.28 * Math.sin(t * 0.9 + H.seed) + 0.16 * Math.sin(t * 2.7 + H.seed * 2.3));
  const wwX = 0.92 * gust, wwZ = 0.38 * gust;
  const windLX = wwX * rx + wwZ * rz;
  const windLY = wwX * ux + wwZ * uz;
  const windLZ = wwX * fx + wwZ * fz;

  const gx = -ry, gy = -uy + 1.0, gz = -fy;
  const cfg = H.cfg;
  const water = !!o.water;
  const k = cfg.k * (water ? 0.45 : 1.0);
  const damp = cfg.c * (water ? 1.85 : 1.0);

  let tx = (-lvx * 0.019 - turnX * 0.024 * cfg.turn + gx * 0.055 + windLX * 0.026 * cfg.wind);
  let ty = (-lvy * 0.016 * cfg.bounce + gy * 0.045 + (water ? 0.042 : 0));
  let tz = (-lvz * 0.023 + gz * 0.055 + windLZ * 0.026 * cfg.wind);

  const lim = cfg.amp;
  const tm = Math.hypot(tx, ty, tz);
  if (tm > lim) { const s = lim / tm; tx *= s; ty *= s; tz *= s; }

  const steps = dt > 0.02 ? 2 : 1, h = dt / steps;
  for (let s = 0; s < steps; s++) {
    H.vx += ((tx - H.sx) * k - H.vx * damp) * h;
    H.vy += ((ty - H.sy) * k - H.vy * damp) * h;
    H.vz += ((tz - H.sz) * k - H.vz * damp) * h;
    H.sx += H.vx * h;
    H.sy += H.vy * h;
    H.sz += H.vz * h;
  }
  const sm = Math.hypot(H.sx, H.sy, H.sz);
  const maxS = lim * 1.25;
  if (sm > maxS) { const s = maxS / sm; H.sx *= s; H.sy *= s; H.sz *= s; H.vx *= 0.6; H.vy *= 0.6; H.vz *= 0.6; }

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
