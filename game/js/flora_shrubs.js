// Style B (Tiered Boughs) + Style D (Painterly Soft-Normal) 3D shrub, heather, and mosslog builders for Blightwick.
// Pure 3D solid geometry using MATS.TS atlas tiles ('bark', 'canopy', 'white') with ZERO flat alpha cutout cards.
import { rng, clamp, lerp, invRotY } from './core.js';
import {
  Part, addTube, sampleCurve, addCurvedBranch, rootFlute,
  addTierPad, addSoftPuff, addGem, addShelfMushroom, getFloraLod,
  palette3, add, mul, tangentBasis,
} from './flora_lib.js';

// ---------------- shared palettes & helpers ----------------
const PAL = {
  woodland: {
    bot: [0.46, 0.58, 0.34],
    mid: [0.82, 0.98, 0.56],
    top: [1.08, 1.24, 0.72],
  },
  berry: {
    bot: [0.40, 0.54, 0.34],
    mid: [0.74, 0.92, 0.56],
    top: [0.98, 1.16, 0.70],
  },
  gorse: {
    bot: [0.44, 0.52, 0.28],
    mid: [0.74, 0.86, 0.46],
    top: [0.98, 1.08, 0.58],
  },
  heather: {
    bot: [0.42, 0.48, 0.38],
    mid: [0.74, 0.80, 0.64],
    top: [1.04, 1.02, 0.96],
  },
  heatherBloom: {
    // Calibrated for Blightwick's dark-green 'canopy' atlas tile (~[0.28, 0.40, 0.14]) so textured foliage renders rich dusty moorland plum-lilac!
    bot: [0.88, 0.38, 1.38],
    mid: [1.50, 0.60, 2.25],
    top: [1.92, 0.84, 2.72],
  },
  hedgerow: {
    bot: [0.42, 0.54, 0.30],
    mid: [0.76, 0.94, 0.50],
    top: [1.04, 1.18, 0.62],
  },
  moss: {
    bot: [0.46, 0.62, 0.30],
    mid: [0.82, 1.06, 0.48],
    top: [1.12, 1.32, 0.62],
  },
};

function makeBarkCol(ylo, yhi, lo = 0.42, hi = 0.66, tint = [0.94, 0.82, 0.68]) {
  return (p) => {
    const k = lerp(lo, hi, clamp((p[1] - ylo) / Math.max(yhi - ylo, 1e-3), 0, 1));
    return [k * tint[0], k * tint[1], k * tint[2], 1];
  };
}

function makeFoliageCol(pal, crownC, ylo, yhi, maxR, jitter = 1.0) {
  return (p) => palette3(p, crownC, ylo, yhi, maxR, pal.bot, pal.mid, pal.top, jitter);
}

// Crooked dark woody shrub stems anchored down to y = -0.10 so dark bark peeks subtly beneath overhanging pillows
function addWoodyStems(solid, r, cfg) {
  const {
    count, yaw0, reach, hTop, r0, r1, barkCol,
    spreadBase = 0.08, fork = false, xStretch = 1.0, zStretch = 1.0,
    steps = 3, segs = 4, archDip = 0.0,
  } = cfg;
  for (let i = 0; i < count; i++) {
    const a = yaw0 + (i / count) * Math.PI * 2 + (r() - 0.5) * 0.46;
    const ca = Math.cos(a), sa = Math.sin(a);
    const L = reach * (0.82 + r() * 0.32);
    const H = hTop * (0.82 + r() * 0.30);
    const bend = (r() - 0.5) * 0.24;
    const bx = ca * spreadBase * xStretch, bz = sa * spreadBase * zStretch;
    const tx = ca * L * xStretch, tz = sa * L * zStretch;
    const mx = lerp(bx, tx, 0.48) - sa * bend;
    const mz = lerp(bz, tz, 0.48) + ca * bend;
    const my = H * (0.46 + r() * 0.14) - archDip;
    const pts = addCurvedBranch(
      solid,
      [[bx, -0.10, bz], [mx, my, mz], [tx, H, tz]],
      r0 * (0.9 + r() * 0.2),
      r1 * (0.88 + r() * 0.24),
      steps, segs, 'bark', barkCol, 0.85, true,
    );
    if (fork && pts.length >= 3) {
      const origin = pts[Math.max(1, pts.length - 2)];
      const fa = a + (i % 2 === 0 ? 0.68 : -0.68) + (r() - 0.5) * 0.30;
      const fl = L * (0.42 + r() * 0.18);
      const q1 = [origin[0] + Math.cos(fa) * fl * 0.55 * xStretch, origin[1] + H * 0.20, origin[2] + Math.sin(fa) * fl * 0.55 * zStretch];
      const q2 = [origin[0] + Math.cos(fa) * fl * xStretch, origin[1] + H * 0.34, origin[2] + Math.sin(fa) * fl * zStretch];
      addCurvedBranch(solid, [origin, q1, q2], r0 * 0.56, r1 * 0.78, 2, 4, 'bark', barkCol, 0.8, true);
    }
  }
}

// Helper to add a sculpted Style B (addTierPad) or Style D (addSoftPuff) cushion and record its bounds for surface decoration
function placeCushion(solid, pads, spec) {
  const { kind = 'pad', c, rx, ry, rz, subdiv = 2, seed, amp, bottomFlat, uvScale, facetWeight, sphereBlend, skyLift, crownCenter, colFn } = spec;
  const opts = { subdiv, seed, tile: 'canopy', colFn, crownCenter };
  if (amp !== undefined) opts.amp = amp;
  if (bottomFlat !== undefined) opts.bottomFlat = bottomFlat;
  if (uvScale !== undefined) opts.uvScale = uvScale;
  if (facetWeight !== undefined) opts.facetWeight = facetWeight;
  if (sphereBlend !== undefined) opts.sphereBlend = sphereBlend;
  if (skyLift !== undefined) opts.skyLift = skyLift;
  const surf = kind === 'puff'
    ? addSoftPuff(solid, c, rx, ry, rz, opts)
    : addTierPad(solid, c, rx, ry, rz, opts);
  if (pads) {
    const bf = bottomFlat ?? (kind === 'puff' ? 0.68 : 0.44);
    pads.push({ surf, c, rx, ry, rz, bottomFlat: bf });
  }
  return surf;
}

// Pick well-spaced, genuinely exposed outer surface anchors across overlapping cushions (zero buried/hidden clusters)
function sampleExposedAnchors(pads, count, r, { minY = 0.25, minNy = 0.0, initDist = 0.28, buryThresh = 0.76 } = {}) {
  if (getFloraLod() > 0 || !pads) return [];
  const candidates = [];
  for (let pi = 0; pi < pads.length; pi++) {
    const { surf } = pads[pi];
    for (let vi = 0; vi < surf.P.length; vi++) {
      const p = surf.P[vi], n = surf.N[vi];
      if (p[1] < minY || n[1] < minNy) continue;
      let buried = false;
      for (let oi = 0; oi < pads.length; oi++) {
        if (oi === pi) continue;
        const o = pads[oi];
        const dx = p[0] - o.c[0], dy = p[1] - o.c[1], dz = p[2] - o.c[2];
        const ryEff = dy < 0 ? o.ry * o.bottomFlat : o.ry;
        const e2 = (dx * dx) / (o.rx * o.rx) + (dy * dy) / (ryEff * ryEff) + (dz * dz) / (o.rz * o.rz);
        if (e2 < buryThresh) { buried = true; break; }
      }
      if (!buried) candidates.push({ p, n });
    }
  }
  // Deterministic Fisher-Yates shuffle
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const tmp = candidates[i]; candidates[i] = candidates[j]; candidates[j] = tmp;
  }
  const chosen = [];
  let minD = initDist;
  for (let pass = 0; pass < 8 && chosen.length < count; pass++) {
    const minD2 = minD * minD;
    for (const cand of candidates) {
      if (chosen.length >= count) break;
      let ok = true;
      for (const ex of chosen) {
        const dx = cand.p[0] - ex.p[0], dy = cand.p[1] - ex.p[1], dz = cand.p[2] - ex.p[2];
        if (dx * dx + dy * dy + dz * dz < minD2) { ok = false; break; }
      }
      if (ok) chosen.push(cand);
    }
    minD *= 0.80;
  }
  return chosen;
}

// ================ 1. BUSH (variant 0: low spreading shrub ~0.95m H x 1.55m W; variant 1: fuller multi-tier ~1.12m H x 1.80m W) ================
export function buildBush(seed, variant = 0) {
  const r = rng(seed), solid = new Part();
  const yaw0 = r() * Math.PI * 2, cy0 = Math.cos(yaw0), sy0 = Math.sin(yaw0);
  const barkCol = makeBarkCol(-0.10, 0.70, 0.40, 0.64, [0.92, 0.80, 0.66]);

  if (variant === 0) {
    // Low lush spreading woodland shrub: 4 crooked stems + 5 overlapping Style B+D scalloped pads
    const crownC = [0, 0.18, 0];
    addWoodyStems(solid, r, {
      count: 4, yaw0, reach: 0.42, hTop: 0.44, r0: 0.044, r1: 0.016,
      barkCol, spreadBase: 0.07, fork: false, steps: 3, segs: 4,
    });
    const specs = [
      { kind: 'pad', x: 0.37, y: 0.33, z: 0.22, rx: 0.45, ry: 0.29, rz: 0.41, subdiv: 2, bf: 0.46, uvs: 1.60, jit: 1.02 },
      { kind: 'pad', x: -0.38, y: 0.35, z: -0.18, rx: 0.45, ry: 0.30, rz: 0.43, subdiv: 2, bf: 0.46, uvs: 1.60, jit: 0.97 },
      { kind: 'pad', x: 0.06, y: 0.29, z: -0.36, rx: 0.42, ry: 0.26, rz: 0.39, subdiv: 1, bf: 0.48, uvs: 1.55, jit: 0.95 },
      { kind: 'puff', x: -0.24, y: 0.44, z: 0.30, rx: 0.39, ry: 0.29, rz: 0.38, subdiv: 2, bf: 0.56, uvs: 1.72, jit: 1.01 },
      { kind: 'pad', x: 0.02, y: 0.57, z: 0.01, rx: 0.48, ry: 0.38, rz: 0.45, subdiv: 2, bf: 0.50, uvs: 1.65, fw: 0.34, jit: 1.04 },
    ];
    specs.forEach((s, i) => {
      const [rxp, rzp] = invRotY(s.x, s.z, cy0, sy0);
      const jx = (r() - 0.5) * 0.04, jy = (r() - 0.5) * 0.03, jz = (r() - 0.5) * 0.04;
      placeCushion(solid, null, {
        kind: s.kind,
        c: [rxp + jx, s.y + jy, rzp + jz],
        rx: s.rx * (0.96 + r() * 0.08),
        ry: s.ry * (0.96 + r() * 0.08),
        rz: s.rz * (0.96 + r() * 0.08),
        subdiv: s.subdiv,
        seed: seed + 17 + i * 19,
        amp: 0.21,
        bottomFlat: s.bf,
        uvScale: s.uvs,
        facetWeight: s.fw,
        crownCenter: crownC,
        colFn: makeFoliageCol(PAL.woodland, crownC, 0.08, 0.90, 0.76, s.jit),
      });
    });
  } else {
    // Variant 1: Fuller slightly taller multi-tier woodland bush (H ~ 1.12m, W ~ 1.80m): 5 forked stems + 6 layered pillows
    const crownC = [0, 0.22, 0];
    addWoodyStems(solid, r, {
      count: 5, yaw0, reach: 0.48, hTop: 0.52, r0: 0.048, r1: 0.017,
      barkCol, spreadBase: 0.09, fork: true, steps: 3, segs: 4,
    });
    const specs = [
      { kind: 'pad', x: 0.43, y: 0.35, z: 0.26, rx: 0.47, ry: 0.31, rz: 0.45, subdiv: 2, bf: 0.46, uvs: 1.62, jit: 1.01 },
      { kind: 'pad', x: -0.44, y: 0.37, z: 0.19, rx: 0.47, ry: 0.32, rz: 0.44, subdiv: 2, bf: 0.46, uvs: 1.62, jit: 0.98 },
      { kind: 'pad', x: 0.14, y: 0.34, z: -0.45, rx: 0.45, ry: 0.30, rz: 0.44, subdiv: 2, bf: 0.47, uvs: 1.60, jit: 0.95 },
      { kind: 'pad', x: -0.27, y: 0.40, z: -0.36, rx: 0.42, ry: 0.29, rz: 0.40, subdiv: 1, bf: 0.48, uvs: 1.65, jit: 0.97 },
      { kind: 'puff', x: 0.20, y: 0.59, z: -0.14, rx: 0.43, ry: 0.35, rz: 0.41, subdiv: 1, bf: 0.54, uvs: 1.78, jit: 1.02 },
      { kind: 'puff', x: -0.04, y: 0.72, z: 0.08, rx: 0.50, ry: 0.41, rz: 0.48, subdiv: 2, bf: 0.50, uvs: 1.75, fw: 0.26, jit: 1.05 },
    ];
    specs.forEach((s, i) => {
      const [rxp, rzp] = invRotY(s.x, s.z, cy0, sy0);
      const jx = (r() - 0.5) * 0.04, jy = (r() - 0.5) * 0.03, jz = (r() - 0.5) * 0.04;
      placeCushion(solid, null, {
        kind: s.kind,
        c: [rxp + jx, s.y + jy, rzp + jz],
        rx: s.rx * (0.96 + r() * 0.08),
        ry: s.ry * (0.96 + r() * 0.08),
        rz: s.rz * (0.96 + r() * 0.08),
        subdiv: s.subdiv,
        seed: seed + 23 + i * 17,
        amp: 0.21,
        bottomFlat: s.bf,
        uvScale: s.uvs,
        facetWeight: s.fw,
        crownCenter: crownC,
        colFn: makeFoliageCol(PAL.woodland, crownC, 0.09, 1.06, 0.88, s.jit),
      });
    });
  }
  return { solid: solid.toGeometry(), cards: null };
}

// ================ 2. BERRY: Lush rounded-tiered wild berry bush (H ~ 1.15m, W ~ 1.90m, 18 ruby-red 3D berry clusters) ================
export function buildBerry(seed) {
  const lod = getFloraLod();
  const r = rng(seed), solid = new Part(), pads = lod === 0 ? [] : null;
  const yaw0 = r() * Math.PI * 2, cy0 = Math.cos(yaw0), sy0 = Math.sin(yaw0);
  const crownC = [0, 0.24, 0];
  const barkCol = makeBarkCol(-0.10, 0.65, 0.36, 0.58, [0.88, 0.76, 0.64]);

  // 5 crooked dark woody stems underneath
  addWoodyStems(solid, r, {
    count: 5, yaw0, reach: 0.52, hTop: 0.52, r0: 0.048, r1: 0.018,
    barkCol, spreadBase: 0.10, fork: false, steps: 3, segs: 4,
  });

  // 6 overlapping Style B+D dark-forest scalloped pillows
  const specs = [
    { kind: 'pad', x: 0.46, y: 0.37, z: 0.22, rx: 0.48, ry: 0.32, rz: 0.45, subdiv: 2, bf: 0.46, uvs: 1.65, jit: 1.01 },
    { kind: 'pad', x: -0.45, y: 0.38, z: 0.20, rx: 0.48, ry: 0.33, rz: 0.45, subdiv: 2, bf: 0.46, uvs: 1.65, jit: 0.98 },
    { kind: 'pad', x: 0.22, y: 0.35, z: -0.44, rx: 0.46, ry: 0.31, rz: 0.44, subdiv: 1, bf: 0.48, uvs: 1.62, jit: 0.96 },
    { kind: 'pad', x: -0.28, y: 0.39, z: -0.38, rx: 0.45, ry: 0.32, rz: 0.43, subdiv: 1, bf: 0.48, uvs: 1.62, jit: 0.97 },
    { kind: 'puff', x: -0.18, y: 0.61, z: 0.18, rx: 0.45, ry: 0.35, rz: 0.43, subdiv: 1, bf: 0.54, uvs: 1.80, jit: 1.02 },
    { kind: 'puff', x: 0.06, y: 0.72, z: -0.04, rx: 0.52, ry: 0.41, rz: 0.50, subdiv: 2, bf: 0.50, uvs: 1.75, fw: 0.26, jit: 1.05 },
  ];
  specs.forEach((s, i) => {
    const [rxp, rzp] = invRotY(s.x, s.z, cy0, sy0);
    const jx = (r() - 0.5) * 0.04, jy = (r() - 0.5) * 0.03, jz = (r() - 0.5) * 0.04;
    placeCushion(solid, pads, {
      kind: s.kind,
      c: [rxp + jx, s.y + jy, rzp + jz],
      rx: s.rx * (0.97 + r() * 0.06),
      ry: s.ry * (0.97 + r() * 0.06),
      rz: s.rz * (0.97 + r() * 0.06),
      subdiv: s.subdiv,
      seed: seed + 31 + i * 19,
      amp: 0.20,
      bottomFlat: s.bf,
      uvScale: s.uvs,
      facetWeight: s.fw,
      crownCenter: crownC,
      colFn: makeFoliageCol(PAL.berry, crownC, 0.10, 1.08, 0.92, s.jit),
    });
  });

  if (lod > 0) return { solid: solid.toGeometry(), cards: null };

  // 18 crisp clusters of 2-3 bright ruby-red 3D berries studded visibly around outer upper surface (y > 0.32)
  const anchors = sampleExposedAnchors(pads, 18, r, { minY: 0.34, minNy: -0.05, initDist: 0.34, buryThresh: 0.78 });
  const berryCols = [
    [0.88, 0.11, 0.14, 1],
    [0.76, 0.08, 0.12, 1],
    [0.92, 0.14, 0.15, 1],
  ];
  anchors.forEach(({ p, n }, ci) => {
    const [t1, t2] = tangentBasis(n);
    const nBerries = (ci % 3 === 0) ? 3 : 2; // 6 triplets + 12 pairs = 42 crisp 3D berries
    const basePos = add(p, mul(n, 0.028));
    const phase = r() * Math.PI * 2;
    for (let b = 0; b < nBerries; b++) {
      const a = phase + (b / nBerries) * Math.PI * 2 + (r() - 0.5) * 0.35;
      const spread = nBerries === 3 ? 0.046 : 0.036;
      const off = add(mul(t1, Math.cos(a) * spread), mul(t2, Math.sin(a) * spread));
      const bp = add(basePos, add(off, mul(n, (r() - 0.3) * 0.014)));
      const rad = 0.043 + r() * 0.012;
      const col = berryCols[(ci + b) % berryCols.length];
      addGem(solid, bp, rad, rad * 0.95, rad, 'white', col, r() * Math.PI * 2, (r() - 0.5) * 0.5);
    }
  });

  return { solid: solid.toGeometry(), cards: null };
}

// ================ 3. GORSE: Prickly golden-flowering moorland shrub (H ~ 1.12m, W ~ 1.65m, 38 paired golden blossom clusters) ================
export function buildGorse(seed) {
  const lod = getFloraLod();
  const r = rng(seed), solid = new Part(), pads = lod === 0 ? [] : null;
  const yaw0 = r() * Math.PI * 2, cy0 = Math.cos(yaw0), sy0 = Math.sin(yaw0);
  const crownC = [0, 0.22, 0];
  const barkCol = makeBarkCol(-0.10, 0.62, 0.34, 0.56, [0.84, 0.76, 0.62]);

  // 5 gnarled dark woody moorland stems
  addWoodyStems(solid, r, {
    count: 5, yaw0, reach: 0.48, hTop: 0.50, r0: 0.044, r1: 0.015,
    barkCol, spreadBase: 0.09, fork: false, steps: 3, segs: 4,
  });

  // 5 layered Style B+D olive-green sculpted cushions (crisp prickly moorland character)
  const specs = [
    { kind: 'pad', x: 0.41, y: 0.36, z: 0.23, rx: 0.44, ry: 0.30, rz: 0.42, subdiv: 2, bf: 0.46, uvs: 1.58, fw: 0.52, jit: 1.01 },
    { kind: 'pad', x: -0.42, y: 0.37, z: -0.19, rx: 0.45, ry: 0.31, rz: 0.42, subdiv: 1, bf: 0.46, uvs: 1.58, fw: 0.52, jit: 0.97 },
    { kind: 'pad', x: 0.06, y: 0.34, z: -0.38, rx: 0.42, ry: 0.29, rz: 0.40, subdiv: 1, bf: 0.48, uvs: 1.55, fw: 0.50, jit: 0.95 },
    { kind: 'puff', x: -0.24, y: 0.52, z: 0.28, rx: 0.41, ry: 0.31, rz: 0.39, subdiv: 1, bf: 0.52, uvs: 1.72, fw: 0.38, jit: 1.02 },
    { kind: 'pad', x: 0.03, y: 0.65, z: -0.02, rx: 0.48, ry: 0.38, rz: 0.46, subdiv: 2, bf: 0.48, uvs: 1.65, fw: 0.48, jit: 1.05 },
  ];
  specs.forEach((s, i) => {
    const [rxp, rzp] = invRotY(s.x, s.z, cy0, sy0);
    const jx = (r() - 0.5) * 0.04, jy = (r() - 0.5) * 0.03, jz = (r() - 0.5) * 0.04;
    placeCushion(solid, pads, {
      kind: s.kind,
      c: [rxp + jx, s.y + jy, rzp + jz],
      rx: s.rx * (0.96 + r() * 0.08),
      ry: s.ry * (0.96 + r() * 0.08),
      rz: s.rz * (0.96 + r() * 0.08),
      subdiv: s.subdiv,
      seed: seed + 41 + i * 17,
      amp: 0.24,
      bottomFlat: s.bf,
      uvScale: s.uvs,
      facetWeight: s.fw,
      crownCenter: crownC,
      colFn: makeFoliageCol(PAL.gorse, crownC, 0.10, 1.05, 0.82, s.jit),
    });
  });

  if (lod > 0) return { solid: solid.toGeometry(), cards: null };

  // 26 sculpted 3D golden-yellow gorse blossom clusters (paired 2-bud little clusters) around upper sunlit surfaces
  const anchors = sampleExposedAnchors(pads, 26, r, { minY: 0.34, minNy: 0.10, initDist: 0.28, buryThresh: 0.76 });
  anchors.forEach(({ p, n }) => {
    const [t1, t2] = tangentBasis(n);
    const basePos = add(p, mul(n, 0.026));
    const pairA = r() * Math.PI * 2;
    const outYaw = Math.atan2(n[0], n[2]);
    const outTilt = clamp(Math.acos(clamp(n[1], -1, 1)) * 0.65, 0.12, 0.65);
    for (let b = 0; b < 2; b++) {
      const sign = b === 0 ? 1 : -1;
      const off = add(mul(t1, Math.cos(pairA) * 0.028 * sign), mul(t2, Math.sin(pairA) * 0.028 * sign));
      const bp = add(basePos, add(off, mul(n, b === 0 ? 0.006 : -0.004)));
      const sc = b === 0 ? 1.08 : 0.90;
      const rx = (0.036 + r() * 0.010) * sc;
      const ry = (0.048 + r() * 0.016) * sc;
      const rz = (0.034 + r() * 0.009) * sc;
      const col = [0.98, 0.78 + r() * 0.10, 0.12 + r() * 0.06, 1];
      addGem(solid, bp, rx, ry, rz, 'white', col, outYaw + (r() - 0.5) * 0.8, outTilt + (r() - 0.5) * 0.25);
    }
  });

  return { solid: solid.toGeometry(), cards: null };
}

// ================ 4. HEATHER: Low spreading moorland heather hummock (H ~ 0.52m, W ~ 1.50m, soft plush lavender/plum floral cushions) ================
export function buildHeather(seed) {
  const lod = getFloraLod();
  const r = rng(seed), solid = new Part(), pads = lod === 0 ? [] : null;
  const yaw0 = r() * Math.PI * 2, cy0 = Math.cos(yaw0), sy0 = Math.sin(yaw0);
  const crownC = [0, -0.06, 0];
  const barkCol = makeBarkCol(-0.10, 0.28, 0.34, 0.54, [0.82, 0.70, 0.64]);

  // 5 low gnarled dark heather-wood stems peeking subtly around the ground edge
  addWoodyStems(solid, r, {
    count: 5, yaw0, reach: 0.56, hTop: 0.14, r0: 0.028, r1: 0.011,
    barkCol, spreadBase: 0.10, fork: false, steps: 3, segs: 4, archDip: 0.03,
  });

  // 5 overlapping low flat-bottomed Style B+D dusty sage-heather foliage pillows forming the grounded moorland cushion
  const specs = [
    { kind: 'pad', x: 0.00, y: 0.16, z: 0.00, rx: 0.47, ry: 0.19, rz: 0.45, subdiv: 2, bf: 0.44, uvs: 1.55, jit: 1.02 },
    { kind: 'pad', x: 0.38, y: 0.13, z: 0.17, rx: 0.39, ry: 0.16, rz: 0.37, subdiv: 2, bf: 0.44, uvs: 1.55, jit: 0.99 },
    { kind: 'pad', x: -0.37, y: 0.14, z: -0.18, rx: 0.40, ry: 0.17, rz: 0.37, subdiv: 2, bf: 0.44, uvs: 1.55, jit: 0.96 },
    { kind: 'puff', x: -0.17, y: 0.13, z: 0.38, rx: 0.36, ry: 0.15, rz: 0.35, subdiv: 1, bf: 0.44, uvs: 1.65, jit: 0.98 },
    { kind: 'puff', x: 0.19, y: 0.12, z: -0.37, rx: 0.36, ry: 0.15, rz: 0.35, subdiv: 1, bf: 0.44, uvs: 1.65, jit: 0.95 },
  ];
  specs.forEach((s, i) => {
    const [rxp, rzp] = invRotY(s.x, s.z, cy0, sy0);
    const jx = (r() - 0.5) * 0.03, jy = (r() - 0.5) * 0.015, jz = (r() - 0.5) * 0.03;
    placeCushion(solid, pads, {
      kind: s.kind,
      c: [rxp + jx, s.y + jy, rzp + jz],
      rx: s.rx * (0.96 + r() * 0.08),
      ry: s.ry * (0.96 + r() * 0.08),
      rz: s.rz * (0.96 + r() * 0.08),
      subdiv: s.subdiv,
      seed: seed + 53 + i * 19,
      amp: 0.18,
      bottomFlat: s.bf,
      uvScale: s.uvs,
      crownCenter: crownC,
      colFn: makeFoliageCol(PAL.heather, crownC, 0.04, 0.40, 0.66, s.jit),
    });
  });

  // 5 textured Style B+D moorland heather-plum foliage crown pillows ('canopy' tile so it shares crisp painted leaf detail — zero smooth frosting!)
  const bloomPads = lod === 0 ? [] : null;
  const bloomSpecs = [
    { x: 0.02, y: 0.27, z: -0.02, rx: 0.28, ry: 0.14, rz: 0.26, tint: [1.02, 0.98, 1.04], jit: 1.03 },
    { x: 0.30, y: 0.22, z: 0.14, rx: 0.22, ry: 0.12, rz: 0.21, tint: [0.96, 0.94, 1.06], jit: 1.00 },
    { x: -0.31, y: 0.23, z: -0.14, rx: 0.23, ry: 0.12, rz: 0.21, tint: [1.06, 0.90, 0.96], jit: 1.01 },
    { x: -0.16, y: 0.20, z: 0.31, rx: 0.21, ry: 0.11, rz: 0.20, tint: [0.94, 0.96, 1.06], jit: 0.98 },
    { x: 0.18, y: 0.20, z: -0.31, rx: 0.20, ry: 0.11, rz: 0.19, tint: [1.05, 0.92, 0.98], jit: 0.97 },
  ];
  bloomSpecs.forEach((b, i) => {
    const [rxp, rzp] = invRotY(b.x, b.z, cy0, sy0);
    const bc = [rxp + (r() - 0.5) * 0.03, b.y + (r() - 0.5) * 0.015, rzp + (r() - 0.5) * 0.03];
    const rx = b.rx * (0.94 + r() * 0.12);
    const ry = b.ry * (0.94 + r() * 0.12);
    const rz = b.rz * (0.94 + r() * 0.12);
    const surf = addTierPad(solid, bc, rx, ry, rz, {
      subdiv: i === 0 ? 1 : 0,
      seed: seed + 141 + i * 23,
      amp: 0.22,
      tile: 'canopy',
      uvScale: 1.55,
      crownCenter: [bc[0] * 0.45, 0.04, bc[2] * 0.45],
      bottomFlat: 0.44,
      facetWeight: 0.24,
      sphereBlend: 0.68,
      skyLift: 0.16,
      colFn: (p, n) => {
        const under = lerp(0.84, 1.04, clamp(n[1] * 0.5 + 0.5, 0, 1));
        const base = palette3(p, crownC, 0.10, 0.42, 0.64, PAL.heatherBloom.bot, PAL.heatherBloom.mid, PAL.heatherBloom.top, b.jit * under);
        return [base[0] * b.tint[0], base[1] * b.tint[1], base[2] * b.tint[2], 1];
      },
    });
    if (bloomPads) bloomPads.push({ surf, c: bc, rx, ry, rz, bottomFlat: 0.44 });
  });

  if (lod > 0) return { solid: solid.toGeometry(), cards: null };

  // 16 crisp low-poly paired moorland heather blossom clusters (rich heather-violet, dusty plum & muted lilac!)
  const anchors = sampleExposedAnchors([...bloomPads, ...pads], 16, r, { minY: 0.19, minNy: 0.18, initDist: 0.24, buryThresh: 0.78 });
  anchors.forEach(({ p, n }) => {
    const [t1, t2] = tangentBasis(n);
    const basePos = add(p, mul(n, 0.018));
    const pairA = r() * Math.PI * 2;
    const outYaw = Math.atan2(n[0], n[2]);
    const outTilt = clamp(Math.acos(clamp(n[1], -1, 1)) * 0.55, 0.10, 0.55);
    const mode = r();
    const col = mode < 0.38
      ? [0.64 + r() * 0.08, 0.28 + r() * 0.07, 0.74 + r() * 0.08, 1]   // deep heather-violet
      : mode < 0.72
      ? [0.76 + r() * 0.07, 0.42 + r() * 0.08, 0.80 + r() * 0.07, 1]   // muted moorland lilac
      : [0.72 + r() * 0.08, 0.32 + r() * 0.07, 0.60 + r() * 0.07, 1];  // warm heather-plum
    for (let b = 0; b < 2; b++) {
      const sign = b === 0 ? 1 : -1;
      const off = add(mul(t1, Math.cos(pairA) * 0.027 * sign), mul(t2, Math.sin(pairA) * 0.027 * sign));
      const bp = add(basePos, add(off, mul(n, b === 0 ? 0.005 : -0.004)));
      const sc = b === 0 ? 1.12 : 0.92;
      const sz = (0.032 + r() * 0.009) * sc;
      addGem(solid, bp, sz * 1.0, sz * 1.05, sz * 0.96, 'white', col, outYaw + (r() - 0.5) * 0.8, outTilt + (r() - 0.5) * 0.25);
    }
  });

  return { solid: solid.toGeometry(), cards: null };
}

// ================ 5. HEDGEROW: Compact village/roadside medieval hedgerow shrub (H ~ 1.25m, W ~ 1.95m along X) ================
export function buildHedgerow(seed) {
  const r = rng(seed), solid = new Part();
  const barkCol = makeBarkCol(-0.10, 0.72, 0.36, 0.58, [0.88, 0.76, 0.64]);

  // 5 dark woody base stems spaced along the elongated hedge line
  for (let i = 0; i < 5; i++) {
    const bx = lerp(-0.46, 0.46, i / 4) + (r() - 0.5) * 0.08;
    const bz = (i % 2 === 0 ? 1 : -1) * (0.06 + r() * 0.08);
    const sx = bx + (r() - 0.5) * 0.24;
    const sz = bz + (i % 2 === 0 ? 1 : -1) * (0.20 + r() * 0.14);
    const H = 0.52 + r() * 0.16;
    const mx = lerp(bx, sx, 0.52) + (r() - 0.5) * 0.10;
    const mz = lerp(bz, sz, 0.50) + (r() - 0.5) * 0.08;
    addCurvedBranch(
      solid,
      [[bx, -0.10, bz], [mx, H * 0.48, mz], [sx, H, sz]],
      0.048 + r() * 0.010,
      0.017 + r() * 0.005,
      3, 4, 'bark', barkCol, 0.85, true,
    );
  }

  // 6 dense interlocking flat-bottomed Style B+D scalloped foliage pads (elongated along X, deep underside shadows, sunlit olive tops)
  const specs = [
    { kind: 'pad', x: -0.54, y: 0.44, z: 0.06, rx: 0.46, ry: 0.36, rz: 0.48, subdiv: 2, bf: 0.45, uvs: 1.65, jit: 0.98 },
    { kind: 'pad', x: 0.01, y: 0.42, z: -0.07, rx: 0.55, ry: 0.36, rz: 0.52, subdiv: 2, bf: 0.45, uvs: 1.65, jit: 0.96 },
    { kind: 'pad', x: 0.55, y: 0.44, z: 0.05, rx: 0.45, ry: 0.35, rz: 0.47, subdiv: 2, bf: 0.45, uvs: 1.65, jit: 1.00 },
    { kind: 'pad', x: -0.38, y: 0.78, z: -0.04, rx: 0.44, ry: 0.36, rz: 0.43, subdiv: 1, bf: 0.45, uvs: 1.72, jit: 1.01 },
    { kind: 'pad', x: 0.40, y: 0.76, z: 0.04, rx: 0.43, ry: 0.35, rz: 0.42, subdiv: 1, bf: 0.45, uvs: 1.72, jit: 1.02 },
    { kind: 'pad', x: 0.00, y: 0.87, z: 0.02, rx: 0.51, ry: 0.39, rz: 0.46, subdiv: 2, bf: 0.45, uvs: 1.70, fw: 0.42, jit: 1.05 },
  ];
  specs.forEach((s, i) => {
    const cx = s.x + (r() - 0.5) * 0.04;
    const cy = s.y + (r() - 0.5) * 0.025;
    const cz = s.z + (r() - 0.5) * 0.04;
    const localCrown = [cx * 0.45, 0.24, 0];
    placeCushion(solid, null, {
      kind: s.kind,
      c: [cx, cy, cz],
      rx: s.rx * (0.97 + r() * 0.06),
      ry: s.ry * (0.97 + r() * 0.06),
      rz: s.rz * (0.97 + r() * 0.06),
      subdiv: s.subdiv,
      seed: seed + 67 + i * 23,
      amp: 0.19,
      bottomFlat: s.bf,
      uvScale: s.uvs,
      facetWeight: s.fw,
      crownCenter: localCrown,
      colFn: makeFoliageCol(PAL.hedgerow, localCrown, 0.12, 1.18, 0.88, s.jit),
    });
  });

  return { solid: solid.toGeometry(), cards: null };
}

// ================ 6. MOSSLOG: Handcrafted fallen mossy oak log (L ~ 2.25m along X, H ~ 0.55m, moss pillows, 6 shelf mushrooms, 3 tufts, 4 toadstools) ================
export function buildMossLog(seed) {
  const r = rng(seed), solid = new Part();

  // Weathered damp fallen-oak bark shading (darker near damp soil, warmer sunlit top)
  const logCol = (p) => {
    const h = clamp((p[1] + 0.04) / 0.46, 0, 1);
    const k = lerp(0.46, 0.78, Math.pow(h, 0.85));
    const mossHint = h > 0.65 ? (h - 0.65) * 0.12 : 0;
    return [k * (0.94 - mossHint * 0.4), k * (0.86 + mossHint * 0.5), k * (0.74 - mossHint * 0.5), 1];
  };

  // Gently curving fallen oak trunk along X with root-fluted -X butt and weathered beveled +X tip
  const bodyPts = sampleCurve([
    [-1.00, 0.20, 0.06],
    [-0.32, 0.22, -0.06],
    [0.34, 0.19, -0.04],
    [0.99, 0.16, 0.06],
  ], 7);
  // Add short beveled weathered end ring at +X
  const endPt = [1.07, 0.13, 0.07];
  const logPts = [...bodyPts, endPt];
  const logRads = logPts.map((_, i) => {
    if (i === logPts.length - 1) return 0.132; // weathered beveled end
    const f = i / (bodyPts.length - 1);
    return lerp(0.25, 0.182, Math.pow(f, 0.85)) * (0.97 + 0.04 * Math.sin(f * Math.PI * 2.5));
  });
  addTube(solid, logPts, logRads, 7, 'bark', logCol, 0.95, true, true, rootFlute(5, r() * 6.28, 0.25));

  // Helper to sample position & radius along the main trunk body (t in 0..1)
  const sampleLog = (t) => {
    const fi = clamp(t, 0, 1) * (bodyPts.length - 1);
    const i0 = Math.floor(fi), i1 = Math.min(bodyPts.length - 1, i0 + 1), fr = fi - i0;
    const p = [
      lerp(bodyPts[i0][0], bodyPts[i1][0], fr),
      lerp(bodyPts[i0][1], bodyPts[i1][1], fr),
      lerp(bodyPts[i0][2], bodyPts[i1][2], fr),
    ];
    return { p, rad: lerp(logRads[i0], logRads[i1], fr) };
  };

  // 2 short broken root stubs on the splintered -X butt end
  const butt = bodyPts[0];
  addCurvedBranch(solid, [
    [butt[0] + 0.08, butt[1] - 0.02, butt[2] + 0.08],
    [butt[0] - 0.04, 0.06, butt[2] + 0.22],
    [butt[0] - 0.11, -0.07, butt[2] + 0.29],
  ], 0.095, 0.036, 3, 4, 'bark', logCol, 0.8, true);
  addCurvedBranch(solid, [
    [butt[0] + 0.06, butt[1] + 0.05, butt[2] - 0.06],
    [butt[0] - 0.04, butt[1] + 0.14, butt[2] - 0.17],
    [butt[0] - 0.10, butt[1] + 0.21, butt[2] - 0.25],
  ], 0.082, 0.030, 3, 4, 'bark', logCol, 0.8, true);

  // 2 crooked broken side branch stubs
  const brA = sampleLog(0.36);
  addCurvedBranch(solid, [
    [brA.p[0], brA.p[1] + 0.06, brA.p[2] - 0.06],
    [brA.p[0] + 0.06, brA.p[1] + 0.21, brA.p[2] - 0.22],
    [brA.p[0] + 0.13, brA.p[1] + 0.32, brA.p[2] - 0.33],
  ], 0.082, 0.032, 3, 4, 'bark', logCol, 0.8, true);
  const brB = sampleLog(0.70);
  addCurvedBranch(solid, [
    [brB.p[0], brB.p[1] + 0.04, brB.p[2] + 0.05],
    [brB.p[0] + 0.10, brB.p[1] + 0.15, brB.p[2] + 0.20],
    [brB.p[0] + 0.17, brB.p[1] + 0.20, brB.p[2] + 0.30],
  ], 0.068, 0.026, 3, 4, 'bark', logCol, 0.8, true);

  // 4 organically draped velvety emerald-moss blanket pillows hugging top and slopes of the log
  const mossSpecs = [
    { kind: 'pad', t: 0.19, dz: -0.03, dy: 0.16, rx: 0.35, ry: 0.16, rz: 0.25, subdiv: 2, bf: 0.48, uvs: 1.55, jit: 1.00 },
    { kind: 'puff', t: 0.44, dz: 0.02, dy: 0.17, rx: 0.42, ry: 0.17, rz: 0.26, subdiv: 2, bf: 0.54, uvs: 1.65, jit: 1.04 },
    { kind: 'pad', t: 0.67, dz: 0.05, dy: 0.15, rx: 0.33, ry: 0.14, rz: 0.22, subdiv: 1, bf: 0.46, uvs: 1.55, jit: 0.98 },
    { kind: 'puff', t: 0.85, dz: -0.02, dy: 0.13, rx: 0.24, ry: 0.11, rz: 0.19, subdiv: 1, bf: 0.52, uvs: 1.60, jit: 1.02 },
  ];
  mossSpecs.forEach((m, i) => {
    const { p } = sampleLog(m.t);
    const c = [p[0], p[1] + m.dy, p[2] + m.dz];
    const localCrown = [c[0], c[1] - 0.18, c[2]];
    placeCushion(solid, null, {
      kind: m.kind,
      c,
      rx: m.rx * (0.96 + r() * 0.08),
      ry: m.ry * (0.96 + r() * 0.08),
      rz: m.rz * (0.96 + r() * 0.08),
      subdiv: m.subdiv,
      seed: seed + 83 + i * 19,
      amp: 0.20,
      bottomFlat: m.bf,
      uvScale: m.uvs,
      crownCenter: localCrown,
      colFn: makeFoliageCol(PAL.moss, localCrown, 0.16, 0.53, 0.42, m.jit),
    });
  });

  // 6 sculpted 3D fan-shaped bracket-mushroom shelves layered in 2 clusters along damp shady bark sides
  const shelfSpecs = [
    // Cluster 1 (+Z side near t ~ 0.28..0.38)
    { t: 0.30, side: 1, dy: 0.02, rx: 0.135, ry: 0.036, rz: 0.125, aOff: -0.14 },
    { t: 0.35, side: 1, dy: 0.075, rx: 0.105, ry: 0.030, rz: 0.100, aOff: 0.18 },
    { t: 0.26, side: 1, dy: -0.025, rx: 0.082, ry: 0.024, rz: 0.078, aOff: -0.26 },
    // Cluster 2 (-Z side near t ~ 0.60..0.72)
    { t: 0.64, side: -1, dy: 0.02, rx: 0.130, ry: 0.034, rz: 0.120, aOff: 0.12 },
    { t: 0.69, side: -1, dy: 0.068, rx: 0.100, ry: 0.028, rz: 0.095, aOff: -0.18 },
    { t: 0.59, side: -1, dy: -0.028, rx: 0.078, ry: 0.023, rz: 0.075, aOff: 0.24 },
  ];
  shelfSpecs.forEach((sh) => {
    const { p, rad } = sampleLog(sh.t);
    const sc = 0.94 + r() * 0.12;
    const ctr = [p[0], p[1] + sh.dy, p[2] + sh.side * (rad * 0.86)];
    const topTint = 0.94 + r() * 0.12;
    const topCol = [0.78 * topTint, 0.64 * topTint, 0.44 * topTint, 1];
    const botCol = [0.94, 0.89, 0.76, 1];
    addShelfMushroom(solid, ctr, sh.side * Math.PI * 0.5 + sh.aOff, sh.rx * sc, sh.ry * sc, sh.rz * sc, topCol, botCol);
  });

  // 3 small sculpted 3D mossy woodland cushion tufts nestled cleanly on the damp ground beside the log
  const tuftSpecs = [
    { x: -0.56, z: 0.34, rx: 0.23, ry: 0.12, rz: 0.20 },
    { x: 0.08, z: -0.34, rx: 0.22, ry: 0.12, rz: 0.19 },
    { x: 0.54, z: 0.31, rx: 0.20, ry: 0.11, rz: 0.18 },
  ];
  tuftSpecs.forEach((tf, i) => {
    const c = [tf.x + (r() - 0.5) * 0.05, 0.06, tf.z + (r() - 0.5) * 0.04];
    const localCrown = [c[0], -0.08, c[2]];
    addTierPad(solid, c, tf.rx, tf.ry, tf.rz, {
      subdiv: 0,
      seed: seed + 121 + i * 13,
      amp: 0.20,
      bottomFlat: 0.46,
      uvScale: 1.5,
      crownCenter: localCrown,
      colFn: makeFoliageCol(PAL.moss, localCrown, 0.0, 0.20, 0.40, 0.96 + r() * 0.08),
    });
  });

  // 4 tiny 3D forest toadstools (slender pale stems + little russet/cream rounded caps) nestled beside the log
  if (getFloraLod() === 0) {
  const toadSpecs = [
    { x: -0.32, z: 0.36, h: 0.145, rCap: 0.072, lean: [0.025, 0.032], russet: true },
    { x: -0.22, z: 0.42, h: 0.105, rCap: 0.052, lean: [0.018, 0.022], russet: false },
    { x: 0.34, z: -0.34, h: 0.135, rCap: 0.066, lean: [-0.020, -0.028], russet: true },
    { x: 0.44, z: -0.29, h: 0.095, rCap: 0.048, lean: [0.016, -0.020], russet: false },
  ];
  toadSpecs.forEach((ts, i) => {
    const bx = ts.x + (r() - 0.5) * 0.03;
    const bz = ts.z + (r() - 0.5) * 0.03;
    const topPos = [bx + ts.lean[0], ts.h, bz + ts.lean[1]];
    const midPos = [bx + ts.lean[0] * 0.45, ts.h * 0.52, bz + ts.lean[1] * 0.45];
    const stemPts = sampleCurve([[bx, -0.04, bz], midPos, topPos], 2);
    const stemCol = (p) => {
      const k = lerp(0.76, 0.98, clamp((p[1] + 0.02) / Math.max(ts.h, 0.05), 0, 1));
      return [0.92 * k, 0.87 * k, 0.76 * k, 1];
    };
    addTube(solid, stemPts, [0.017, 0.014, 0.012], 4, 'white', stemCol, 0.5, false, false);

    const capCtr = [topPos[0], topPos[1] + ts.rCap * 0.10, topPos[2]];
    const capTop = ts.russet ? [0.78, 0.35, 0.18, 1] : [0.88, 0.76, 0.55, 1];
    const capRim = ts.russet ? [0.64, 0.25, 0.13, 1] : [0.76, 0.64, 0.45, 1];
    const gillCol = [0.93, 0.88, 0.76, 1];
    const capCol = (p, n) => {
      if (n[1] < -0.18) return gillCol;
      const t = clamp((p[1] - (capCtr[1] - ts.rCap * 0.15)) / Math.max(ts.rCap * 0.85, 1e-3), 0, 1);
      return [lerp(capRim[0], capTop[0], t), lerp(capRim[1], capTop[1], t), lerp(capRim[2], capTop[2], t), 1];
    };
    addSoftPuff(solid, capCtr, ts.rCap, ts.rCap * 0.68, ts.rCap, {
      subdiv: 0,
      seed: seed + 157 + i * 11,
      amp: 0.09,
      bottomFlat: 0.26,
      facetWeight: 0.14,
      sphereBlend: 0.68,
      skyLift: 0.10,
      tile: 'white',
      uvScale: 0.5,
      crownCenter: [capCtr[0], capCtr[1] - ts.rCap * 0.25, capCtr[2]],
      colFn: capCol,
    });
  });
  }

  return { solid: solid.toGeometry(), cards: null };
}
