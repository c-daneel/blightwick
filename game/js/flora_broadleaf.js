// Style B (Tiered Boughs) + Style D (Painterly Soft-Normal) 3D broadleaf tree builders for Blightwick.
// Pure 3D solid geometry on MATS.TS atlas tiles — zero flat alpha cutout cards (cards: null).
import { rng, clamp, lerp } from './core.js';
import {
  Part, addTube, sampleCurve, addCurvedBranch, rootFlute, addRoots,
  addTierPad, addSoftPuff, addOcta, addGem, palette3,
  add, sub, mul, len, norm, lerp3,
} from './flora_lib.js';

// Elongate a canopy pad gently along its bough azimuth so bough shelves sweep organically outward
function orientRadii(rBase, stretch, angle) {
  const c2 = Math.cos(angle) * Math.cos(angle);
  return [rBase * lerp(1 / stretch, stretch, c2), rBase * lerp(1 / stretch, stretch, 1 - c2)];
}

// Style B + D 3-stop painterly canopy shading with subtle per-pad hue shift & flat-underside depth
function makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, shift = [1, 1, 1], padJit = 1.0) {
  const cB = [colBot[0] * shift[0], colBot[1] * shift[1], colBot[2] * shift[2]];
  const cM = [colMid[0] * shift[0], colMid[1] * shift[1], colMid[2] * shift[2]];
  const cT = [colTop[0] * shift[0], colTop[1] * shift[1], colTop[2] * shift[2]];
  return (p, n) => {
    const nLift = n ? 0.93 + 0.09 * clamp(n[1], -0.85, 0.9) : 1.0;
    return palette3(p, crownC, ylo, yhi, maxR, cB, cM, cT, padJit * nLift);
  };
}

// ---------------- 1. OAK (oak0 stately village, oak1 ancient crooked spreading, oak2 tall noble forest) ----------------
export function buildOak(seed, variant = 0) {
  const v = ((variant | 0) % 3 + 3) % 3;
  const r = rng(seed);
  const solid = new Part();

  // Variant architectural presets targeting ~8.8m (v0), ~8.5m (v1 wide ancient), ~10.1m (v2 tall noble)
  const spec = v === 1
    ? {
      H: 8.58 + (r() - 0.5) * 0.24,
      forkY: 3.35, r0: 0.56, rTop: 0.25, leanAmt: 0.52, rootReach: 1.38, rootR: 0.25,
      nLow: 3, nMid: 3, lowReach: [3.05, 3.65], midReach: [2.25, 2.85],
      lowY: [3.65, 4.35], midY: [5.15, 5.85], padScale: 1.06, crownRx: 1.85,
    }
    : v === 2
      ? {
        H: 10.08 + (r() - 0.5) * 0.28,
        forkY: 4.55, r0: 0.48, rTop: 0.21, leanAmt: 0.34, rootReach: 1.18, rootR: 0.21,
        nLow: 2, nMid: 3, lowReach: [2.35, 2.80], midReach: [1.85, 2.35],
        lowY: [4.95, 5.55], midY: [6.45, 7.25], padScale: 0.96, crownRx: 1.65,
      }
      : {
        H: 8.82 + (r() - 0.5) * 0.28,
        forkY: 3.85, r0: 0.51, rTop: 0.23, leanAmt: 0.38, rootReach: 1.24, rootR: 0.23,
        nLow: 3, nMid: 3, lowReach: [2.45, 2.95], midReach: [1.90, 2.40],
        lowY: [4.25, 4.90], midY: [5.60, 6.25], padScale: 1.00, crownRx: 1.75,
      };

  const leanA = r() * 6.283;
  const lx = Math.cos(leanA) * spec.leanAmt;
  const lz = Math.sin(leanA) * spec.leanAmt;
  const kinkX = (r() - 0.5) * (v === 1 ? 0.38 : 0.22);
  const kinkZ = (r() - 0.5) * (v === 1 ? 0.38 : 0.22);

  const barkCol = (p) => {
    const k = lerp(0.46, 0.78, clamp((p[1] + 0.45) / 4.2, 0, 1));
    const moss = clamp((0.85 - p[1]) / 1.2, 0, 1) * 0.13;
    return [k * (0.94 - moss * 0.45), k * (0.85 + moss * 0.32), k * (0.74 - moss * 0.35), 1];
  };

  // Gnarled, root-fluted oak trunk anchored below ground (y = -0.45)
  const tPts = sampleCurve([
    [0, -0.45, 0],
    [lx * 0.22 + kinkX, spec.forkY * 0.32, lz * 0.22 + kinkZ],
    [lx * 0.72 - kinkX * 0.45, spec.forkY * 0.68, lz * 0.72 - kinkZ * 0.45],
    [lx, spec.forkY, lz],
  ], 8);
  const tRads = tPts.map((_, i) => {
    const f = i / 8;
    const flare = f < 0.22 ? (0.22 - f) * 0.68 : 0;
    return lerp(spec.r0, spec.rTop, Math.pow(f, 0.85)) + flare;
  });
  addTube(solid, tPts, tRads, 7, 'bark', barkCol, 1.35, true, false, rootFlute(5, r() * 6.28, 0.28));
  addRoots(solid, 5, spec.rootR, 0.055, spec.rootReach, 0.64, -0.45, 'bark', barkCol, seed + 17);

  // Oak green vertex palette multiplying Blightwick's rich dark-green 'canopy' atlas tile
  const colBot = [0.46, 0.56, 0.34];
  const colMid = [0.82, 0.98, 0.58];
  const colTop = [1.08, 1.24, 0.72];
  const crownC = [lx, spec.H * 0.62, lz];
  const ylo = spec.lowY[0] - 0.85;
  const yhi = spec.H + 0.15;
  const maxR = v === 1 ? 4.9 : 4.2;

  const baseYaw = r() * 6.283;
  let padSeed = seed + 41;

  // Lower dramatic outstretched boughs with crooked elbows & visible negative space under pads
  for (let i = 0; i < spec.nLow; i++) {
    const a = baseYaw + (i / spec.nLow) * 6.283 + (r() - 0.5) * 0.42;
    const ca = Math.cos(a), sa = Math.sin(a);
    const ringIdx = v === 2 ? (i === 0 ? 5 : 6) : (i === 0 ? 5 : 6);
    const base = tPts[ringIdx];
    const rStart = tRads[ringIdx] * (v === 1 ? 0.76 : 0.70);
    const L = lerp(spec.lowReach[0], spec.lowReach[1], r());
    const endY = lerp(spec.lowY[0], spec.lowY[1], r());
    const bend = (i % 2 === 0 ? 1 : -1) * (0.28 + r() * 0.22);
    const px = -sa, pz = ca;
    const dipY = v === 1 ? -0.18 : 0.12;
    const p1 = [base[0] + ca * L * 0.38 + px * bend * 0.4, lerp(base[1], endY, 0.48) + dipY, base[2] + sa * L * 0.38 + pz * bend * 0.4];
    const p2 = [base[0] + ca * L * 0.76 + px * bend, lerp(base[1], endY, 0.72) + dipY * 0.5, base[2] + sa * L * 0.76 + pz * bend];
    const p3 = [base[0] + ca * L + px * bend * 0.45, endY, base[2] + sa * L + pz * bend * 0.45];
    const bPts = addCurvedBranch(solid, [base, p1, p2, p3], rStart, 0.055, 4, 5, 'bark', barkCol, 1.15, true);

    // Primary flat-bottomed Style B bough pad anchored cleanly onto the limb's outer tip
    const rPad = (1.42 + r() * 0.24) * spec.padScale;
    const ryPad = (0.76 + r() * 0.14) * spec.padScale;
    const [rx, rz] = orientRadii(rPad, 1.15, a);
    const padC = [p3[0] + ca * 0.22, p3[1] + ryPad * 0.26, p3[2] + sa * 0.22];
    const padCol = makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1, 1, 1], 0.95 + r() * 0.10);
    addTierPad(solid, padC, rx, ryPad, rz, {
      subdiv: i < 2 ? 2 : 1,
      seed: padSeed++,
      amp: 0.24,
      bottomFlat: v === 1 ? 0.42 : 0.45,
      facetWeight: 0.48,
      uvScale: 2.38,
      crownCenter: crownC,
      colFn: padCol,
    });

    // Visible forked secondary limb shooting sideways/upward to carry an asymmetric satellite bough pad
    const forkSign = i % 2 === 0 ? 1 : -1;
    const fa = a + forkSign * (0.58 + r() * 0.28);
    const fca = Math.cos(fa), fsa = Math.sin(fa);
    const fOrig = bPts[2];
    const fL = (1.15 + r() * 0.45) * (v === 1 ? 1.12 : 0.96);
    const fUp = 0.65 + r() * 0.45;
    const fp1 = [fOrig[0] + fca * fL * 0.52, fOrig[1] + fUp * 0.58, fOrig[2] + fsa * fL * 0.52];
    const fp2 = [fOrig[0] + fca * fL, fOrig[1] + fUp, fOrig[2] + fsa * fL];
    addCurvedBranch(solid, [fOrig, fp1, fp2], rStart * 0.48, 0.036, 3, 4, 'bark', barkCol, 1.0, true);

    const sr = (1.02 + r() * 0.20) * spec.padScale;
    const sry = (0.60 + r() * 0.12) * spec.padScale;
    const [srx, srz] = orientRadii(sr, 1.12, fa);
    addTierPad(solid, [fp2[0] + fca * 0.14, fp2[1] + sry * 0.24, fp2[2] + fsa * 0.14], srx, sry, srz, {
      subdiv: 1,
      seed: padSeed++,
      amp: 0.24,
      bottomFlat: 0.46,
      facetWeight: 0.46,
      uvScale: 2.35,
      crownCenter: crownC,
      colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1, 1, 1], 0.96 + r() * 0.08),
    });
  }

  // Mid-upper sweeping limbs rising from upper trunk fork with airy separation above the lower boughs
  for (let i = 0; i < spec.nMid; i++) {
    const a = baseYaw + (i + 0.52) / spec.nMid * 6.283 + (r() - 0.5) * 0.36;
    const ca = Math.cos(a), sa = Math.sin(a);
    const ringIdx = i === 0 ? 7 : 8;
    const base = tPts[ringIdx];
    const rStart = tRads[ringIdx] * 0.72;
    const L = lerp(spec.midReach[0], spec.midReach[1], r());
    const endY = lerp(spec.midY[0], spec.midY[1], r());
    const p1 = [base[0] + ca * L * 0.34, lerp(base[1], endY, 0.56), base[2] + sa * L * 0.34];
    const p2 = [base[0] + ca * L * 0.76, lerp(base[1], endY, 0.88), base[2] + sa * L * 0.76];
    const p3 = [base[0] + ca * L, endY, base[2] + sa * L];
    const mPts = addCurvedBranch(solid, [base, p1, p2, p3], rStart, 0.045, 4, 5, 'bark', barkCol, 1.1, true);

    // Subtle upper twig fork supporting the upper dome edge
    if (i < 2 || v === 1) {
      const fa = a + (i % 2 === 0 ? -0.48 : 0.52);
      const fOrig = mPts[2];
      const fL = 0.85 + r() * 0.35;
      const fp2 = [fOrig[0] + Math.cos(fa) * fL, fOrig[1] + 0.95 + r() * 0.35, fOrig[2] + Math.sin(fa) * fL];
      addCurvedBranch(solid, [fOrig, lerp3(fOrig, fp2, 0.5, 0.14), fp2], rStart * 0.44, 0.032, 3, 4, 'bark', barkCol, 1.0, true);
    }

    const rPad = (1.36 + r() * 0.22) * spec.padScale;
    const ryPad = (0.78 + r() * 0.14) * spec.padScale;
    const [rx, rz] = orientRadii(rPad, 1.13, a);
    addTierPad(solid, [p3[0] + ca * 0.18, p3[1] + ryPad * 0.26, p3[2] + sa * 0.18], rx, ryPad, rz, {
      subdiv: (v === 2 && i === 0) ? 2 : 1,
      seed: padSeed++,
      amp: 0.23,
      bottomFlat: 0.48,
      facetWeight: 0.44,
      uvScale: 2.42,
      crownCenter: crownC,
      colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1, 1, 1], 0.96 + r() * 0.09),
    });
  }

  // Central crooked upper leader branch carrying the high painterly soft-normal crown domes
  const topOrigin = tPts[8];
  const crownDirA = baseYaw + 0.8 + r() * 1.4;
  const cdx = Math.cos(crownDirA), cdz = Math.sin(crownDirA);
  const leaderTop = [topOrigin[0] + cdx * 0.45, spec.H - 1.55, topOrigin[2] + cdz * 0.45];
  addCurvedBranch(solid, [
    topOrigin,
    [topOrigin[0] - cdx * 0.18, lerp(topOrigin[1], leaderTop[1], 0.48), topOrigin[2] - cdz * 0.18],
    leaderTop,
  ], spec.rTop * 0.68, 0.052, 3, 5, 'bark', barkCol, 1.1, true);

  // Style D painterly soft-normal upper crown & heart puffs (asymmetric silhouette, never a snowman!)
  const heartY = spec.H - (v === 1 ? 2.25 : 2.45);
  addSoftPuff(solid, [lx - cdx * 0.25, heartY, lz - cdz * 0.25], spec.crownRx * 1.05, 1.18, spec.crownRx * 0.98, {
    subdiv: 2,
    seed: padSeed++,
    amp: 0.20,
    bottomFlat: 0.62,
    facetWeight: 0.14,
    uvScale: 2.52,
    crownCenter: crownC,
    colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1, 1, 1], 0.98),
  });

  // Primary asymmetric crest dome reaching spec.H
  const crestRy = v === 1 ? 1.06 : 1.18;
  addSoftPuff(solid, [leaderTop[0] + cdx * 0.22, spec.H - crestRy * 1.02, leaderTop[2] + cdz * 0.22],
    spec.crownRx * 0.88, crestRy, spec.crownRx * 0.82, {
      subdiv: 2,
      seed: padSeed++,
      amp: 0.21,
      bottomFlat: 0.68,
      facetWeight: 0.10,
      uvScale: 2.55,
      crownCenter: crownC,
      colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1.02, 1.03, 1.0], 1.02),
    });

  // Counter-balanced secondary upper shoulder puff breaking symmetry
  const shA = crownDirA + 2.35 + (r() - 0.5) * 0.45;
  addSoftPuff(solid, [lx + Math.cos(shA) * 1.15, spec.H - 1.72, lz + Math.sin(shA) * 1.15],
    spec.crownRx * 0.78, 0.96, spec.crownRx * 0.72, {
      subdiv: 1,
      seed: padSeed++,
      amp: 0.22,
      bottomFlat: 0.64,
      facetWeight: 0.14,
      uvScale: 2.48,
      crownCenter: crownC,
      colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1, 1, 1], 1.0),
    });

  if (v !== 1) {
    // Extra airy side-upper accent puff on v0 and v2
    const acA = crownDirA - 1.95 + (r() - 0.5) * 0.4;
    addSoftPuff(solid, [lx + Math.cos(acA) * 1.25, spec.H - 2.15, lz + Math.sin(acA) * 1.25],
      spec.crownRx * 0.68, 0.84, spec.crownRx * 0.64, {
        subdiv: 1,
        seed: padSeed++,
        amp: 0.22,
        bottomFlat: 0.66,
        facetWeight: 0.16,
        uvScale: 2.45,
        crownCenter: crownC,
        colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1, 1, 1], 0.97),
      });
  }

  return { solid: solid.toGeometry(), cards: null };
}

// ---------------- 2. SILVER BIRCH (papery silver lenticel bark, dark basal collar, optional twin stem, airy tiered clouds) ----------------
export function buildBirch(seed, tall = 1.0) {
  const r = rng(seed);
  const solid = new Part();
  const H = (9.9 + r() * 1.2) * tall;
  const isTwin = (((seed | 0) % 3) + 3) % 3 === 1;
  const leanX = (r() - 0.5) * 0.72;
  const leanZ = (r() - 0.5) * 0.72;

  // Crisp dark charcoal horizontal lenticel bands over papery silver-white birch bark ('linen' tile)
  const smooth01 = (x) => { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); };
  const bands = [];
  for (let y = 1.05; y < H * 0.88; y += 0.36 + r() * 0.42) {
    bands.push([y, 0.095 + r() * 0.085, r() * 6.283, 1 + Math.floor(r() * 2)]);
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

  // Dark fissured basal bark collar (y: -0.45..1.15) & clutching roots down to y = -0.45
  const baseBark = (p) => {
    const k = lerp(0.30, 0.50, clamp((p[1] + 0.45) / 1.5, 0, 1));
    return [k * 0.92, k * 0.88, k * 0.82, 1];
  };
  addTube(solid, [
    [0, -0.45, 0],
    [leanX * 0.04, 0.22, leanZ * 0.04],
    [leanX * 0.08, 0.74, leanZ * 0.08],
    [leanX * 0.12, 1.15, leanZ * 0.12],
  ], [isTwin ? 0.37 : 0.33, 0.27, 0.225, 0.20], 7, 'bark', baseBark, 0.95, false, false, rootFlute(4, r() * 6.28, 0.28));
  addRoots(solid, 4, 0.13, 0.04, 0.76, 0.36, -0.45, 'bark', baseBark, seed + 13);

  // Main gracefully curving slender silver trunk extending right into the heart of the summit cloud (zero floating gap!)
  const tPts = [], tRads = [];
  const steps = 22;
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const y = lerp(0.92, H - 0.90, f);
    const sway = Math.sin(f * Math.PI * 1.35) * 0.24;
    tPts.push([
      leanX * (0.10 + f * 0.90) + sway * 0.65,
      y,
      leanZ * (0.10 + f * 0.90) + Math.cos(f * 3.0) * 0.14 * f,
    ]);
    tRads.push(lerp(0.205, 0.036, Math.pow(f, 0.88)));
  }
  addTube(solid, tPts, tRads, 7, 'linen', birchCol, 1.0, true);

  // Spring sage-gold birch foliage palette
  const colBot = [0.52, 0.62, 0.32];
  const colMid = [0.88, 1.04, 0.52];
  const colTop = [1.14, 1.28, 0.66];
  const crownC = [leanX * 0.82, H * 0.66, leanZ * 0.82];
  const ylo = H * 0.34;
  const yhi = H + 0.15;
  const maxR = 3.6;

  let padSeed = seed + 31;
  const baseYaw = r() * 6.283;

  // Charming twin-stemmed silver birch when seed % 3 === 1
  if (isTwin) {
    const twinA = baseYaw + 0.9 + r() * 0.9;
    const tca = Math.cos(twinA), tsa = Math.sin(twinA);
    const twinH = H * (0.71 + r() * 0.06);
    const twinOut = 0.88 + r() * 0.26;
    // Small dark basal spur joining cleanly into the dark collar
    addCurvedBranch(solid, [
      [tca * 0.10, 0.32, tsa * 0.10],
      [tca * 0.28, 0.72, tsa * 0.28],
      [tca * 0.42, 1.08, tsa * 0.42],
    ], 0.145, 0.128, 3, 6, 'bark', baseBark, 0.95, false);

    const cPts = [], cRads = [];
    const cSteps = 15;
    for (let i = 0; i <= cSteps; i++) {
      const f = i / cSteps;
      const y = lerp(0.92, twinH * 0.88, f);
      const bow = Math.sin(f * Math.PI * 0.82) * 0.22;
      cPts.push([
        tca * (0.36 + f * twinOut + bow) + leanX * 0.22 * f,
        y,
        tsa * (0.36 + f * twinOut + bow) + leanZ * 0.22 * f,
      ]);
      cRads.push(lerp(0.132, 0.028, Math.pow(f, 0.86)));
    }
    addTube(solid, cPts, cRads, 6, 'linen', birchCol, 1.0, true);

    // 2 delicate ascending branches & airy birch pads on the companion stem
    for (let j = 0; j < 2; j++) {
      const idx = j === 0 ? 9 : 14;
      const orig = cPts[idx];
      const ba = twinA + (j === 0 ? 0.55 : -0.35) + (r() - 0.5) * 0.35;
      const sp = j === 0 ? 1.05 : 0.72;
      const dy = j === 0 ? 1.15 : 1.05;
      const bp1 = [orig[0] + Math.cos(ba) * sp * 0.45, orig[1] + dy * 0.62, orig[2] + Math.sin(ba) * sp * 0.45];
      const bp2 = [orig[0] + Math.cos(ba) * sp, orig[1] + dy, orig[2] + Math.sin(ba) * sp];
      addCurvedBranch(solid, [orig, bp1, bp2], cRads[idx] * 0.72, 0.022, 3, 4, 'linen', birchCol, 0.9, true);

      const pr = j === 0 ? 1.08 : 0.94;
      const pry = j === 0 ? 0.62 : 0.68;
      const [rx, rz] = orientRadii(pr, 1.14, ba);
      addTierPad(solid, [bp2[0] + Math.cos(ba) * 0.12, bp2[1] + pry * 0.22, bp2[2] + Math.sin(ba) * 0.12], rx, pry, rz, {
        subdiv: 1,
        seed: padSeed++,
        amp: 0.25,
        bottomFlat: 0.48,
        facetWeight: 0.42,
        uvScale: 2.38,
        crownCenter: crownC,
        colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1, 1, 1], 0.95 + r() * 0.10),
      });
    }
  }

  // Airy ascending slender silver branches in staggered tiers with clear sky gaps between foliage clouds
  const nLimbs = isTwin ? 5 : 6;
  for (let i = 0; i < nLimbs; i++) {
    const tierF = i / (nLimbs - 1);
    const ringIdx = Math.floor(steps * lerp(0.36, 0.80, tierF));
    const base = tPts[ringIdx];
    const localR = tRads[ringIdx];
    const a = baseYaw + i * 2.39996 + (r() - 0.5) * 0.36;
    const ca = Math.cos(a), sa = Math.sin(a);
    const sp = lerp(1.58, 0.90, tierF) + r() * 0.24;
    const dy = lerp(1.65, 1.25, tierF) + r() * 0.28;
    const p1 = [base[0] + ca * sp * 0.36, base[1] + dy * 0.58, base[2] + sa * sp * 0.36];
    const p2 = [base[0] + ca * sp * 0.78, base[1] + dy * 0.94, base[2] + sa * sp * 0.78];
    const p3 = [base[0] + ca * sp, base[1] + dy, base[2] + sa * sp];
    const bPts = addCurvedBranch(solid, [base, p1, p2, p3], Math.max(0.036, localR * 0.74), 0.022, 4, 4, 'linen', birchCol, 0.95, true);

    // Occasional delicate twig fork showing off bright silver limbs inside the airy canopy
    if (i < 3) {
      const fa = a + (i % 2 === 0 ? 0.62 : -0.58);
      const fOrig = bPts[2];
      const fL = 0.65 + r() * 0.25;
      const fp2 = [fOrig[0] + Math.cos(fa) * fL, fOrig[1] + 0.52 + r() * 0.22, fOrig[2] + Math.sin(fa) * fL];
      addCurvedBranch(solid, [fOrig, lerp3(fOrig, fp2, 0.5, 0.12), fp2], Math.max(0.026, localR * 0.42), 0.018, 2, 4, 'linen', birchCol, 0.9, true);
    }

    const rPad = lerp(1.36, 1.04, tierF) + r() * 0.18;
    const ryPad = lerp(0.76, 0.66, tierF) + r() * 0.10;
    const [rx, rz] = orientRadii(rPad, 1.15, a);
    const padCol = makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1, 1, 1], 0.95 + r() * 0.10);
    addTierPad(solid, [p3[0] + ca * 0.14, p3[1] + ryPad * 0.22, p3[2] + sa * 0.14], rx, ryPad, rz, {
      subdiv: (i === 0 || i === 2) ? 2 : 1,
      seed: padSeed++,
      amp: 0.24,
      bottomFlat: 0.50,
      facetWeight: 0.42,
      uvScale: 2.40,
      crownCenter: crownC,
      colFn: padCol,
    });
  }

  // Feathery painterly Style B+D upper birch crown clouds with guaranteed vertical overlap around the silver leader tip!
  const top = tPts[steps];
  const crownA = baseYaw + 1.3 + r() * 1.4;
  addSoftPuff(solid, [top[0] - leanX * 0.06, H - 2.38, top[2] - leanZ * 0.06], 1.48, 1.02, 1.42, {
    subdiv: 2,
    seed: padSeed++,
    amp: 0.22,
    bottomFlat: 0.56,
    facetWeight: 0.22,
    uvScale: 2.48,
    crownCenter: crownC,
    colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1, 1, 1], 0.99),
  });
  addTierPad(solid, [top[0] + Math.cos(crownA) * 0.56, H - 1.72, top[2] + Math.sin(crownA) * 0.56], 1.28, 0.86, 1.22, {
    subdiv: 1,
    seed: padSeed++,
    amp: 0.23,
    bottomFlat: 0.54,
    facetWeight: 0.30,
    uvScale: 2.44,
    crownCenter: crownC,
    colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1.01, 1.02, 1.0], 1.01),
  });
  addSoftPuff(solid, [top[0] - Math.cos(crownA) * 0.20, H - 1.02, top[2] - Math.sin(crownA) * 0.20], 1.24, 0.96, 1.18, {
    subdiv: 2,
    seed: padSeed++,
    amp: 0.22,
    bottomFlat: 0.58,
    facetWeight: 0.18,
    uvScale: 2.50,
    crownCenter: crownC,
    colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1.02, 1.03, 1.0], 1.03),
  });

  return { solid: solid.toGeometry(), cards: null };
}

// ---------------- 3. AUTUMN BEECH / MAPLE (autumn0 golden amber, autumn1 scarlet-russet, autumn2 copper-ochre & turning olive) ----------------
export function buildAutumn(seed, palette = 0) {
  const pal = ((palette | 0) % 3 + 3) % 3;
  const r = rng(seed);
  const solid = new Part();

  // Height 8.8..10.2m with subtle species character per autumn palette
  const H = pal === 1 ? (9.05 + r() * 0.65) : pal === 2 ? (9.55 + r() * 0.55) : (9.20 + r() * 0.70);
  const forkY = H * (pal === 1 ? 0.39 : 0.43);
  const leanX = (r() - 0.5) * 0.44;
  const leanZ = (r() - 0.5) * 0.44;

  // Smooth dark grey-brown fluted beech/maple bark
  const barkCol = (p) => {
    const k = lerp(0.50, 0.84, clamp((p[1] + 0.45) / 3.8, 0, 1));
    return [k * 0.89, k * 0.84, k * 0.79, 1];
  };

  const tPts = sampleCurve([
    [0, -0.45, 0],
    [leanX * 0.28 + (r() - 0.5) * 0.14, forkY * 0.33, leanZ * 0.28 + (r() - 0.5) * 0.14],
    [leanX * 0.68, forkY * 0.68, leanZ * 0.68],
    [leanX, forkY, leanZ],
  ], 8);
  const tRads = tPts.map((_, i) => {
    const f = i / 8;
    const flare = f < 0.20 ? (0.20 - f) * 0.66 : 0;
    return lerp(0.47, 0.19, Math.pow(f, 0.88)) + flare;
  });
  addTube(solid, tPts, tRads, 7, 'bark', barkCol, 1.35, true, false, rootFlute(4, r() * 6.28, 0.26));
  addRoots(solid, 4, 0.20, 0.055, 1.06, 0.52, -0.45, 'bark', barkCol, seed + 19);

  // High-warmth 3-stop autumn palettes compensating for Blightwick's dark-green 'canopy' atlas tile
  const PALETTES = [
    // 0: Golden Amber Beech
    {
      bot: [0.86, 0.48, 0.22], mid: [1.56, 0.96, 0.36], top: [1.88, 1.26, 0.48],
      shifts: [[1.04, 1.07, 0.98], [1.02, 0.95, 0.94], [1.06, 1.13, 1.04], [0.96, 0.92, 0.92]],
    },
    // 1: Scarlet-Russet Maple
    {
      bot: [0.88, 0.28, 0.22], mid: [1.72, 0.56, 0.34], top: [2.02, 0.84, 0.42],
      shifts: [[1.05, 0.92, 0.96], [1.04, 1.15, 0.96], [0.95, 0.84, 1.02], [1.06, 1.04, 0.98]],
    },
    // 2: Copper-Ochre & Turning Olive
    {
      bot: [0.74, 0.48, 0.26], mid: [1.48, 0.86, 0.38], top: [1.82, 1.14, 0.48],
      shifts: [[1.06, 0.94, 0.94], [1.04, 1.09, 0.98], [0.80, 1.12, 1.08], [0.98, 1.02, 0.96]],
    },
  ];
  const P = PALETTES[pal];
  const crownC = [leanX, H * 0.62, leanZ];
  const ylo = forkY - 0.45;
  const yhi = H + 0.15;
  const maxR = 4.3;

  const baseYaw = r() * 6.283;
  const nLimbs = pal === 1 ? 5 : 6;
  let padSeed = seed + 37;

  // 5-6 graceful upward-and-outward sweeping boughs with visible dark wood V-forks & layered glowing pillows
  for (let i = 0; i < nLimbs; i++) {
    const isLow = i < 3;
    const ringIdx = i < 2 ? 5 : i < 4 ? 6 : 7;
    const base = tPts[ringIdx];
    const rStart = tRads[ringIdx] * 0.76;
    const a = baseYaw + (i / nLimbs) * 6.283 + (r() - 0.5) * 0.34;
    const ca = Math.cos(a), sa = Math.sin(a);
    const L = (isLow ? 2.15 : 1.72) + r() * 0.48;
    const dy = (isLow ? 1.55 : 2.15) + r() * 0.48;
    const bend = (i % 2 === 0 ? 1 : -1) * (0.20 + r() * 0.16);
    const px = -sa, pz = ca;

    const p1 = [base[0] + ca * L * 0.36 + px * bend * 0.4, base[1] + dy * 0.54, base[2] + sa * L * 0.36 + pz * bend * 0.4];
    const p2 = [base[0] + ca * L * 0.76 + px * bend, base[1] + dy * 0.86, base[2] + sa * L * 0.76 + pz * bend];
    const p3 = [base[0] + ca * L + px * bend * 0.4, base[1] + dy, base[2] + sa * L + pz * bend * 0.4];
    const bPts = addCurvedBranch(solid, [base, p1, p2, p3], rStart, 0.048, 4, 5, 'bark', barkCol, 1.15, true);

    // Primary glowing autumn bough pad
    const rPad = (isLow ? 1.46 : 1.32) + r() * 0.22;
    const ryPad = (isLow ? 0.76 : 0.80) + r() * 0.14;
    const [rx, rz] = orientRadii(rPad, 1.15, a);
    const shift = P.shifts[i % P.shifts.length];
    addTierPad(solid, [p3[0] + ca * 0.18, p3[1] + ryPad * 0.26, p3[2] + sa * 0.18], rx, ryPad, rz, {
      subdiv: i < 2 ? 2 : 1,
      seed: padSeed++,
      amp: 0.24,
      bottomFlat: isLow ? 0.44 : 0.48,
      facetWeight: 0.46,
      uvScale: 2.40,
      crownCenter: crownC,
      colFn: makeFoliageCol(crownC, ylo, yhi, maxR, P.bot, P.mid, P.top, shift, 0.95 + r() * 0.10),
    });

    // Visible forked secondary limb; lower boughs also carry outer-tier satellite autumn pillows
    const fa = a + (i % 2 === 0 ? 0.56 : -0.54) + (r() - 0.5) * 0.22;
    const fOrig = bPts[2];
    const fL = 0.92 + r() * 0.38;
    const fUp = 0.72 + r() * 0.42;
    const fp2 = [fOrig[0] + Math.cos(fa) * fL, fOrig[1] + fUp, fOrig[2] + Math.sin(fa) * fL];
    addCurvedBranch(solid, [fOrig, lerp3(fOrig, fp2, 0.52, 0.14), fp2], rStart * 0.48, 0.032, 3, 4, 'bark', barkCol, 1.0, true);

    if (i === 0 || (pal === 1 && i === 2)) {
      const sr = 1.08 + r() * 0.18;
      const sry = 0.64 + r() * 0.12;
      const [srx, srz] = orientRadii(sr, 1.12, fa);
      const sShift = P.shifts[(i + 2) % P.shifts.length];
      addTierPad(solid, [fp2[0] + Math.cos(fa) * 0.12, fp2[1] + sry * 0.24, fp2[2] + Math.sin(fa) * 0.12], srx, sry, srz, {
        subdiv: 1,
        seed: padSeed++,
        amp: 0.24,
        bottomFlat: 0.46,
        facetWeight: 0.45,
        uvScale: 2.38,
        crownCenter: crownC,
        colFn: makeFoliageCol(crownC, ylo, yhi, maxR, P.bot, P.mid, P.top, sShift, 0.96 + r() * 0.08),
      });
    }
  }

  // Graceful central ascending leader & rich glowing Style B+D upper cathedral domes (oak-matched overlap — zero gap!)
  const topOrigin = tPts[8];
  const crownA = baseYaw + 1.1 + r() * 1.6;
  const cdx = Math.cos(crownA), cdz = Math.sin(crownA);
  const leaderTop = [topOrigin[0] + cdx * 0.30, H - 1.60, topOrigin[2] + cdz * 0.30];
  addCurvedBranch(solid, [
    topOrigin,
    [topOrigin[0] - cdx * 0.12, lerp(topOrigin[1], leaderTop[1], 0.5), topOrigin[2] - cdz * 0.12],
    leaderTop,
  ], tRads[8] * 0.72, 0.048, 3, 5, 'bark', barkCol, 1.1, true);

  // Nested warm crown heart cloud linking sweeping boughs and upper crest seamlessly (spans [H-3.18, H-1.27])
  addSoftPuff(solid, [leanX - cdx * 0.18, H - 2.45, leanZ - cdz * 0.18], 1.88, 1.18, 1.80, {
    subdiv: 2,
    seed: padSeed++,
    amp: 0.21,
    bottomFlat: 0.62,
    facetWeight: 0.18,
    uvScale: 2.48,
    crownCenter: crownC,
    colFn: makeFoliageCol(crownC, ylo, yhi, maxR, P.bot, P.mid, P.top, P.shifts[0], 0.98),
  });

  // Broad glowing summit canopy dome overlapping heart by 0.64m (spans [H-1.91, H-0.04])
  addSoftPuff(solid, [leaderTop[0] + cdx * 0.14, H - 1.18, leaderTop[2] + cdz * 0.14], 1.66, 1.14, 1.58, {
    subdiv: 2,
    seed: padSeed++,
    amp: 0.22,
    bottomFlat: 0.64,
    facetWeight: 0.14,
    uvScale: 2.52,
    crownCenter: crownC,
    colFn: makeFoliageCol(crownC, ylo, yhi, maxR, P.bot, P.mid, P.top, P.shifts[1], 1.02),
  });

  // Asymmetric upper shoulder pillow locking the heart, crest & upper boughs into one continuous glowing crown
  const shA = crownA + 2.4 + (r() - 0.5) * 0.45;
  addTierPad(solid, [leanX + Math.cos(shA) * 1.02, H - 1.88, leanZ + Math.sin(shA) * 1.02], 1.48, 0.94, 1.40, {
    subdiv: 1,
    seed: padSeed++,
    amp: 0.22,
    bottomFlat: 0.56,
    facetWeight: 0.24,
    uvScale: 2.46,
    crownCenter: crownC,
    colFn: makeFoliageCol(crownC, ylo, yhi, maxR, P.bot, P.mid, P.top, P.shifts[2], 1.0),
  });

  return { solid: solid.toGeometry(), cards: null };
}

// ---------------- 4. ORCHARD APPLE (orchard0 spring blossom rosettes, orchard1 crisp 3D crimson & golden-russet apples) ----------------
export function buildOrchard(seed, fruiting = false) {
  const r = rng(seed);
  const solid = new Part();
  const H = 5.15 + r() * 0.36;

  // Low twisted dark-brown orchard bark trunk (r0 ~ 0.34, forking around y = 1.8m)
  const barkCol = (p) => {
    const k = lerp(0.50, 0.80, clamp((p[1] + 0.45) / 2.2, 0, 1));
    return [k * 0.94, k * 0.82, k * 0.70, 1];
  };
  const twistX = (r() - 0.5) * 0.24;
  const twistZ = (r() - 0.5) * 0.24;
  const tPts = sampleCurve([
    [0, -0.45, 0],
    [0.14 + twistX * 0.4, 0.62, -0.09 + twistZ * 0.4],
    [-0.08 + twistX, 1.38, 0.09 + twistZ],
    [0.03 + twistX * 0.6, 2.02, -0.02 + twistZ * 0.6],
  ], 6);
  const tRads = tPts.map((_, i) => {
    const f = i / 6;
    return lerp(0.34, 0.16, Math.pow(f, 0.85)) + (f < 0.22 ? (0.22 - f) * 0.34 : 0);
  });
  addTube(solid, tPts, tRads, 7, 'bark', barkCol, 1.1, true, false, rootFlute(4, r() * 6.28, 0.24));
  addRoots(solid, 4, 0.135, 0.042, 0.74, 0.36, -0.45, 'bark', barkCol, seed + 11);

  // Orchard lush green palette
  const colBot = [0.48, 0.60, 0.36];
  const colMid = [0.82, 1.00, 0.60];
  const colTop = [1.06, 1.24, 0.74];
  const crownC = [0.02 + twistX * 0.5, 3.45, twistZ * 0.5];
  const ylo = 2.05;
  const yhi = H + 0.12;
  const maxR = 2.35;

  const surfs = [];
  const baseYaw = r() * 6.283;
  let padSeed = seed + 29;

  // 5 cozy gnarled spreading orchard boughs forking near y = 1.65..2.0m with tiered leafy pads
  const nBoughs = 5;
  for (let i = 0; i < nBoughs; i++) {
    const ringIdx = i < 2 ? 4 : i < 4 ? 5 : 6;
    const base = tPts[ringIdx];
    const a = baseYaw + (i / nBoughs) * 6.283 + (r() - 0.5) * 0.34;
    const ca = Math.cos(a), sa = Math.sin(a);
    const L = 0.90 + r() * 0.18;
    const dy = (i < 2 ? 0.96 : 1.22) + r() * 0.22;
    const p1 = [base[0] + ca * L * 0.44, base[1] + dy * 0.56, base[2] + sa * L * 0.44];
    const p2 = [base[0] + ca * L, base[1] + dy, base[2] + sa * L];
    const bPts = addCurvedBranch(solid, [base, p1, p2], tRads[ringIdx] * 0.72, 0.036, 3, 5, 'bark', barkCol, 1.0, true);

    // Forked secondary orchard twig visible below the layered bough pads
    if (i < 4) {
      const fa = a + (i % 2 === 0 ? 0.62 : -0.58);
      const fOrig = bPts[1];
      const fL = 0.56 + r() * 0.20;
      const fp2 = [fOrig[0] + Math.cos(fa) * fL, fOrig[1] + 0.46 + r() * 0.18, fOrig[2] + Math.sin(fa) * fL];
      addCurvedBranch(solid, [fOrig, lerp3(fOrig, fp2, 0.5, 0.10), fp2], 0.068, 0.024, 2, 4, 'bark', barkCol, 0.9, true);
    }

    const rPad = 0.88 + r() * 0.12;
    const ryPad = 0.60 + r() * 0.10;
    const [rx, rz] = orientRadii(rPad, 1.12, a);
    surfs.push(addTierPad(solid, [p2[0] + ca * 0.10, p2[1] + ryPad * 0.24, p2[2] + sa * 0.10], rx, ryPad, rz, {
      subdiv: i < 2 ? 2 : 1,
      seed: padSeed++,
      amp: 0.22,
      bottomFlat: 0.46,
      facetWeight: 0.44,
      uvScale: 2.35,
      crownCenter: crownC,
      colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1, 1, 1], 0.96 + r() * 0.08),
    }));
  }

  // Lush painterly upper orchard crown puffs (compact cozy rounded silhouette, width ~4.4m, height ~5.2-5.5m)
  surfs.push(addSoftPuff(solid, [crownC[0] + (r() - 0.5) * 0.18, H - 1.24, crownC[2] + (r() - 0.5) * 0.18], 1.32, 1.02, 1.28, {
    subdiv: 2,
    seed: padSeed++,
    amp: 0.20,
    bottomFlat: 0.66,
    facetWeight: 0.12,
    uvScale: 2.48,
    crownCenter: crownC,
    colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1.01, 1.02, 1.0], 1.01),
  }));
  const crestA = baseYaw + 1.7 + r() * 1.4;
  surfs.push(addSoftPuff(solid, [crownC[0] + Math.cos(crestA) * 0.56, H - 0.88, crownC[2] + Math.sin(crestA) * 0.56], 0.98, 0.82, 0.96, {
    subdiv: 1,
    seed: padSeed++,
    amp: 0.20,
    bottomFlat: 0.64,
    facetWeight: 0.14,
    uvScale: 2.46,
    crownCenter: crownC,
    colFn: makeFoliageCol(crownC, ylo, yhi, maxR, colBot, colMid, colTop, [1.02, 1.03, 1.0], 1.02),
  }));

  // Collect outer-facing crown surface vertices { P, N } for crisp 3D blossoms or plump apples
  const outerPts = [];
  for (const s of surfs) {
    for (let vi = 0; vi < s.P.length; vi++) {
      const p = s.P[vi], n = s.N[vi];
      const rad = len(sub(p, crownC));
      if (rad > 1.25 && p[1] > 2.25) outerPts.push({ P: p, N: n });
    }
  }
  // Fisher-Yates shuffle for uniform 360-degree scatter without clumping
  for (let i = outerPts.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const tmp = outerPts[i]; outerPts[i] = outerPts[j]; outerPts[j] = tmp;
  }

  if (!fruiting) {
    // ~62 crisp 3D low-poly blush-pink & cream blossom cluster buds grouped in 2-3 bud rosettes!
    const picked = [];
    const targetRosettes = 26;
    const tryPick = (minDist) => {
      const minD2 = minDist * minDist;
      for (const pt of outerPts) {
        if (picked.length >= targetRosettes) break;
        if (pt.N[1] < -0.24) continue;
        let ok = true;
        for (const q of picked) {
          const d = sub(pt.P, q.P);
          if (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] < minD2) { ok = false; break; }
        }
        if (ok) picked.push(pt);
      }
    };
    tryPick(0.44);
    if (picked.length < targetRosettes) tryPick(0.26);

    let budsPlaced = 0;
    for (let i = 0; i < picked.length && budsPlaced < 62; i++) {
      const { P: p0, N: nrm } = picked[i];
      const center = add(p0, mul(nrm, 0.046));
      const isPink = r() < 0.60;
      const baseCol = isPink
        ? [0.98, 0.66 + r() * 0.10, 0.78 + r() * 0.08, 1]
        : [1.00, 0.95 + r() * 0.04, 0.87 + r() * 0.06, 1];
      const sz = 0.078 + r() * 0.024;
      // Tangent basis around surface normal so rosette buds sit cleanly flush on the crown surface
      const ref = Math.abs(nrm[1]) < 0.88 ? [0, 1, 0] : [1, 0, 0];
      const t1 = norm([nrm[1] * ref[2] - nrm[2] * ref[1], nrm[2] * ref[0] - nrm[0] * ref[2], nrm[0] * ref[1] - nrm[1] * ref[0]]);
      const t2 = norm([nrm[1] * t1[2] - nrm[2] * t1[1], nrm[2] * t1[0] - nrm[0] * t1[2], nrm[0] * t1[1] - nrm[1] * t1[0]]);
      const nBuds = (i % 2 === 0 && budsPlaced + 3 <= 62) ? 3 : 2;
      const rot0 = r() * 6.283;
      for (let b = 0; b < nBuds; b++) {
        const ang = rot0 + (b / nBuds) * 6.283 + (r() - 0.5) * 0.4;
        const offR = b === 0 ? 0.02 : (0.095 + r() * 0.035);
        const pos = [
          center[0] + (t1[0] * Math.cos(ang) + t2[0] * Math.sin(ang)) * offR,
          center[1] + (t1[1] * Math.cos(ang) + t2[1] * Math.sin(ang)) * offR,
          center[2] + (t1[2] * Math.cos(ang) + t2[2] * Math.sin(ang)) * offR,
        ];
        const bSz = sz * (b === 0 ? 1.06 : 0.84 + r() * 0.14);
        const bCol = b === 1 && isPink ? [0.99, 0.90, 0.92, 1] : baseCol;
        addGem(solid, pos, bSz, bSz * 0.78, bSz * 0.92, 'white', bCol, r() * 6.283, (r() - 0.5) * 0.9);
        budsPlaced++;
      }
    }
  } else {
    // ~52 crisp plump 3D crimson & golden-russet apples nestled along the outer crown & bough undersides
    const picked = [];
    const targetApples = 52;
    const tryPick = (minDist) => {
      const minD2 = minDist * minDist;
      for (const pt of outerPts) {
        if (picked.length >= targetApples) break;
        if (pt.P[1] < 2.25 || pt.P[1] > H - 0.55) continue;
        let ok = true;
        for (const q of picked) {
          const d = sub(pt.P, q.P);
          if (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] < minD2) { ok = false; break; }
        }
        if (ok) picked.push(pt);
      }
    };
    tryPick(0.34);
    if (picked.length < targetApples) tryPick(0.20);

    for (let i = 0; i < picked.length; i++) {
      const { P: p0, N: nrm } = picked[i];
      const hang = nrm[1] < 0.15 ? -0.018 : -0.008;
      const pos = [p0[0] + nrm[0] * 0.032, p0[1] + nrm[1] * 0.032 + hang, p0[2] + nrm[2] * 0.032];
      const isCrimson = r() < 0.72;
      const col = isCrimson
        ? [0.88 + r() * 0.08, 0.13 + r() * 0.06, 0.11 + r() * 0.04, 1]
        : [0.95, 0.72 + r() * 0.08, 0.17 + r() * 0.06, 1];
      const sz = 0.095 + r() * 0.015;
      if (i % 3 === 0) {
        addGem(solid, pos, sz, sz * 0.90, sz, 'white', col, r() * 6.283, (r() - 0.5) * 0.35);
      } else {
        addOcta(solid, pos, sz, sz * 0.90, sz, 'white', col);
      }
    }
  }

  return { solid: solid.toGeometry(), cards: null };
}
