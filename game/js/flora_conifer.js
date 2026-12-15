// Style B (Tiered Boughs) + Style D (Painterly Soft-Normal) 3D conifer, willow & gnarled tree builders.
// Pure 3D solid geometry for MATS.TS (ZERO flat cutout cards — every builder returns { solid, cards: null }).
import { rng, clamp, lerp } from './core.js';
import {
  Part, tileOf, addTube, sampleCurve, addCurvedBranch, rootFlute, addRoots,
  addTierPad, addSoftPuff, addConiferTier,
  palette3, add, sub, norm, cross, lerp3,
} from './flora_lib.js';

const GOLDEN = 2.39996323;

// Palette stops calibrated for Blightwick's deep evergreen 'needles' (~[0.16,0.26,0.17]) & 'canopy' (~[0.28,0.40,0.14]) tiles
const PINE_BOT = [0.64, 0.80, 0.62];
const PINE_MID = [1.10, 1.36, 0.98];
const PINE_TOP = [1.48, 1.72, 1.18];

const CYP_BOT = [0.54, 0.66, 0.54];
const CYP_MID = [0.92, 1.14, 0.86];
const CYP_TOP = [1.24, 1.44, 1.06];

const WIL_BOT = [0.46, 0.58, 0.34];
const WIL_MID = [0.80, 0.98, 0.56];
const WIL_TOP = [1.06, 1.24, 0.70];

const BOG_BOT = [0.38, 0.46, 0.28];
const BOG_MID = [0.62, 0.76, 0.44];
const BOG_TOP = [0.84, 0.98, 0.56];

// Linear interpolation along a monotonically ascending polyline (trunk spine) by height y
function sampleSpineY(pts, rads, y) {
  const n = pts.length;
  if (y <= pts[0][1]) return { p: pts[0], r: rads[0] };
  if (y >= pts[n - 1][1]) return { p: pts[n - 1], r: rads[n - 1] };
  for (let i = 0; i < n - 1; i++) {
    const y0 = pts[i][1], y1 = pts[i + 1][1];
    if (y >= y0 && y <= y1) {
      const f = (y - y0) / Math.max(y1 - y0, 1e-4);
      return { p: lerp3(pts[i], pts[i + 1], f), r: lerp(rads[i], rads[i + 1], f) };
    }
  }
  return { p: pts[n - 1], r: rads[n - 1] };
}

// ---------------- 1. SCOTS / NORDIC MOUNTAIN PINE (pine0, pine1, pine2) ----------------
// Pure volumetric Style B+D evergreen pines: real curved russet limbs carrying directional, drooping, flat-bottomed
// sculpted needle pillows around a continuous lush conifer core (ZERO thin pagoda cones, ZERO bare-pole gaps, ZERO flat cards!).
// Variant 0: Classic Lush Nordic Spruce-Pine (~11.8m)
// Variant 1: Sculptural Windswept Scots Pine with gnarled open boughs & sweeping flat-bottomed evergreen cloud plates (~10.9m)
// Variant 2: Stately Ancient Alpine Timber Pine (~13.2m)
export function buildPine(seed, variant = 0) {
  const r = rng(seed);
  const solid = new Part();
  const v = ((variant | 0) % 3 + 3) % 3;

  const H = v === 0 ? 11.65 + r() * 0.45
    : v === 1 ? 10.65 + r() * 0.45
    : 13.05 + r() * 0.50;
  const bareH = v === 0 ? 2.35 + r() * 0.25
    : v === 1 ? 3.55 + r() * 0.35
    : 3.05 + r() * 0.30;
  const r0 = v === 2 ? 0.42 : v === 1 ? 0.38 : 0.39;

  const leanA = r() * 6.283;
  const leanMag = v === 1 ? 0.82 + r() * 0.26 : 0.22 + r() * 0.14;
  const lx = Math.cos(leanA) * leanMag;
  const lz = Math.sin(leanA) * leanMag;
  const wx = Math.cos(leanA), wz = Math.sin(leanA);
  const px = -wz, pz = wx;
  const midBow = (r() - 0.5) * (v === 1 ? 0.48 : 0.22);

  // Warm reddish-brown Scots/Nordic pine bark (weathered umber at root flare, russet-terracotta higher up)
  const barkCol = (p) => {
    const f = clamp((p[1] + 0.45) / (H * 0.78), 0, 1);
    const k = lerp(0.48, 0.88, Math.pow(f, 0.66));
    return [k * lerp(0.96, 1.15, f), k * lerp(0.74, 0.78, f), k * lerp(0.58, 0.55, f), 1];
  };
  const deadBarkCol = (p) => {
    const c = barkCol(p);
    return [c[0] * 0.78, c[1] * 0.78, c[2] * 0.80, 1];
  };

  // Gently curving fluted trunk extending cleanly down to y = -0.45 (kept buried inside dense upper conifer crown!)
  const trunkTopY = v === 1 ? H - 2.05 : H - 2.45;
  const tPts = sampleCurve([
    [0, -0.45, 0],
    [lx * 0.24 + px * midBow * 0.62, trunkTopY * 0.32, lz * 0.24 + pz * midBow * 0.62],
    [lx * 0.66 - px * midBow * 0.36, trunkTopY * 0.68, lz * 0.66 - pz * midBow * 0.36],
    [lx, trunkTopY, lz],
  ], 12);
  const tRads = tPts.map((_, i) => {
    const f = i / 12;
    const flare = f < 0.17 ? Math.pow((0.17 - f) / 0.17, 1.4) * 0.15 : 0;
    return lerp(r0, v === 1 ? 0.10 : 0.055, Math.pow(f, 0.85)) + flare;
  });
  addTube(solid, tPts, tRads, 7, 'bark', barkCol, 1.25, true, false, rootFlute(4, r() * 6.283, 0.28));

  // 4 strong clutching mountain roots anchoring down to y = -0.45
  addRoots(solid, 4, r0 * 0.44, 0.055, r0 * 2.55, 0.44, -0.45, 'bark', barkCol, seed + 17);

  // 2-3 weathered lower branch stubs along the exposed russet trunk
  const nStubs = v === 1 ? 3 : 2;
  const stubPhase = r() * 6.283;
  for (let i = 0; i < nStubs; i++) {
    const yStub = lerp(1.35, bareH - 0.35, (i + 0.35) / nStubs) + (r() - 0.5) * 0.18;
    const sp = sampleSpineY(tPts, tRads, yStub);
    const a = stubPhase + i * GOLDEN + (r() - 0.5) * 0.45;
    const ca = Math.cos(a), sa = Math.sin(a);
    const stubLen = (v === 1 ? 0.72 : 0.48) + r() * 0.34;
    const dip = -0.05 - r() * 0.15;
    const p0 = [sp.p[0] + ca * (sp.r * 0.62), yStub, sp.p[2] + sa * (sp.r * 0.62)];
    const p1 = [sp.p[0] + ca * (stubLen * 0.56), yStub + dip * 0.45 + 0.05, sp.p[2] + sa * (stubLen * 0.56)];
    const p2 = [sp.p[0] + ca * stubLen, yStub + dip, sp.p[2] + sa * stubLen];
    addCurvedBranch(solid, [p0, p1, p2], 0.068 + r() * 0.018, 0.022, 3, 4, 'bark', deadBarkCol, 0.9, true);
  }

  const ylo = bareH - 0.25;
  const yhi = H + 0.25;
  const basePhase = r() * 6.283;
  let padSeed = seed + 37;

  // Painterly Style B+D evergreen shading: sunlit sage-pine tops, rich spruce midtones, readable cool-shadow undersides
  const makePineCol = (localR, jitter = 1.0) => (p, n) => {
    const sp = sampleSpineY(tPts, tRads, clamp(p[1], bareH, trunkTopY));
    const core = [sp.p[0], clamp(p[1] - 0.32, bareH, trunkTopY), sp.p[2]];
    const sky = lerp(0.84, 1.06, clamp(n[1] * 0.5 + 0.5, 0, 1));
    return palette3(p, core, ylo, yhi, Math.max(localR * 0.95, 0.65), PINE_BOT, PINE_MID, PINE_TOP, sky * jitter);
  };

  if (v === 1) {
    // ===== VARIANT 1: WINDSWEPT MOUNTAIN SCOTS PINE =====
    // Exposed gnarled reddish trunk -> 5 sweeping crooked limbs carrying lush flat-bottomed Style B+D evergreen needle plates
    // + broad asymmetrical wind-sculpted pine crown (matches oak's painterly craft with iconic Scots Pine silhouette!)
    const crownC = [lx * 0.92, H * 0.68, lz * 0.92];
    const maxR = 3.85;
    const scotsCol = (jitter = 1.0) => (p, n) => {
      const sky = lerp(0.84, 1.06, clamp(n[1] * 0.5 + 0.5, 0, 1));
      return palette3(p, crownC, ylo, yhi, maxR, PINE_BOT, PINE_MID, PINE_TOP, sky * jitter);
    };

    const boughSpecs = [
      { yFrac: 0.41, reach: 2.48, rise: 0.68, padRx: 1.54, padRy: 0.72, padRz: 1.26, sub: true },
      { yFrac: 0.51, reach: 2.32, rise: 0.82, padRx: 1.48, padRy: 0.70, padRz: 1.22, sub: true },
      { yFrac: 0.61, reach: 2.12, rise: 0.94, padRx: 1.38, padRy: 0.68, padRz: 1.16, sub: true },
      { yFrac: 0.71, reach: 1.84, rise: 1.04, padRx: 1.28, padRy: 0.66, padRz: 1.08, sub: false },
      { yFrac: 0.79, reach: 1.54, rise: 0.98, padRx: 1.18, padRy: 0.62, padRz: 1.02, sub: false },
    ];
    for (let i = 0; i < boughSpecs.length; i++) {
      const bs = boughSpecs[i];
      const yBase = H * bs.yFrac + (r() - 0.5) * 0.22;
      const sp = sampleSpineY(tPts, tRads, Math.min(yBase, trunkTopY));
      const a = basePhase + i * GOLDEN + (r() - 0.5) * 0.28;
      const ca = Math.cos(a), sa = Math.sin(a);
      const L = bs.reach * (0.92 + r() * 0.16);
      const p0 = [sp.p[0], sp.p[1], sp.p[2]];
      const p1 = [p0[0] + ca * L * 0.45 + wx * 0.14, p0[1] + bs.rise * 0.44, p0[2] + sa * L * 0.45 + wz * 0.14];
      const p2 = [p0[0] + ca * L * 0.86 + wx * 0.26, p0[1] + bs.rise * 0.86, p0[2] + sa * L * 0.86 + wz * 0.26];
      const p3 = [p0[0] + ca * L + wx * 0.32, p0[1] + bs.rise, p0[2] + sa * L + wz * 0.32];
      const bPts = addCurvedBranch(solid, [p0, p1, p2, p3], Math.max(0.10, sp.r * 0.78), 0.040, 4, 5, 'bark', barkCol, 1.05, true);

      // Primary lush flat-bottomed Style B+D evergreen needle bough plate perched organically along the crooked limb
      const padC = [p3[0] + ca * 0.08, p3[1] + bs.padRy * 0.24, p3[2] + sa * 0.08];
      addTierPad(solid, padC, bs.padRx, bs.padRy, bs.padRz, {
        subdiv: i < 2 ? 2 : 1,
        seed: padSeed++,
        amp: 0.24,
        tile: 'needles',
        uvScale: 2.25,
        crownCenter: crownC,
        bottomFlat: 0.42,
        facetWeight: 0.40,
        sphereBlend: 0.66,
        skyLift: 0.16,
        yaw: a,
        pitch: 0.09,
        droopTip: 0.10,
        colFn: scotsCol(0.95 + r() * 0.10),
      });

      // Secondary forked satellite needle pillow on lower 3 limbs for lush sweeping pine bough silhouettes
      if (bs.sub) {
        const fa = a + (i % 2 === 0 ? 0.62 : -0.58);
        const fca = Math.cos(fa), fsa = Math.sin(fa);
        const fOrig = bPts[2];
        const fL = 1.02 + r() * 0.30;
        const fp2 = [fOrig[0] + fca * fL, fOrig[1] + 0.42 + r() * 0.18, fOrig[2] + fsa * fL];
        addCurvedBranch(solid, [fOrig, lerp3(fOrig, fp2, 0.5, 0.10), fp2], 0.075, 0.028, 3, 4, 'bark', barkCol, 0.95, true);
        addTierPad(solid, [fp2[0] + fca * 0.08, fp2[1] + 0.20, fp2[2] + fsa * 0.08], bs.padRx * 0.78, bs.padRy * 0.80, bs.padRz * 0.78, {
          subdiv: 1,
          seed: padSeed++,
          amp: 0.23,
          tile: 'needles',
          uvScale: 2.15,
          crownCenter: crownC,
          bottomFlat: 0.44,
          facetWeight: 0.38,
          sphereBlend: 0.68,
          skyLift: 0.16,
          yaw: fa,
          pitch: 0.07,
          droopTip: 0.08,
          colFn: scotsCol(0.96 + r() * 0.08),
        });
      }
    }

    // Broad wind-sculpted Scots Pine upper crown cloud bridging cleanly to H (no detached cap!)
    const topP = tPts[tPts.length - 1];
    addSoftPuff(solid, [topP[0] + wx * 0.12, H - 1.98, topP[2] + wz * 0.12], 1.72, 1.04, 1.56, {
      subdiv: 2,
      seed: padSeed++,
      amp: 0.22,
      tile: 'needles',
      uvScale: 2.30,
      crownCenter: crownC,
      bottomFlat: 0.46,
      facetWeight: 0.24,
      sphereBlend: 0.74,
      skyLift: 0.18,
      colFn: scotsCol(1.00),
    });
    addTierPad(solid, [topP[0] + wx * 0.46, H - 1.18, topP[2] + wz * 0.46], 1.52, 0.94, 1.38, {
      subdiv: 2,
      seed: padSeed++,
      amp: 0.22,
      tile: 'needles',
      uvScale: 2.28,
      crownCenter: crownC,
      bottomFlat: 0.48,
      facetWeight: 0.26,
      sphereBlend: 0.72,
      skyLift: 0.20,
      yaw: leanA,
      pitch: 0.06,
      droopTip: 0.08,
      colFn: scotsCol(1.04),
    });
    addSoftPuff(solid, [topP[0] - wx * 0.56, H - 1.56, topP[2] - wz * 0.56], 1.24, 0.80, 1.16, {
      subdiv: 1,
      seed: padSeed++,
      amp: 0.22,
      tile: 'needles',
      uvScale: 2.25,
      crownCenter: crownC,
      bottomFlat: 0.46,
      facetWeight: 0.28,
      sphereBlend: 0.72,
      skyLift: 0.18,
      colFn: scotsCol(0.98),
    });

    return { solid: solid.toGeometry(), cards: null };
  }

  // ===== VARIANTS 0 & 2: BROAD VOLUMETRIC STYLE B+D NORDIC SPRUCE-PINE & ANCIENT TIMBER PINE =====
  // Wide, plush, mutually-overlapping fan-shaped Style B+D evergreen bough tiers packed progressively tighter toward
  // the summit so ZERO bare-pole neck peeks through at the top, blending seamlessly into a sculpted alpine spire crown!
  const maxCrownR = v === 2 ? 3.25 + r() * 0.18 : 2.95 + r() * 0.18;
  const yStart = bareH + 0.30;
  const yTopTier = H - 1.78;
  const nTiers = v === 2 ? 8 : 7;

  for (let ti = 0; ti < nTiers; ti++) {
    const tf = ti / (nTiers - 1);
    // Concave height progression packs upper tiers closer as boughs narrow — guarantees full vertical overlap all the way to the peak!
    const yTierBase = lerp(yStart, yTopTier, Math.pow(tf, 0.86));
    const nextY = ti < nTiers - 1 ? lerp(yStart, yTopTier, Math.pow((ti + 1) / (nTiers - 1), 0.86)) : H - 1.25;
    const localStep = Math.max(0.65, nextY - yTierBase);
    // Broad sweeping base boughs curving gracefully into a majestic evergreen pyramid
    const envR = maxCrownR * lerp(1.0, 0.34, Math.pow(tf, 0.88));
    const nBoughs = ti < 2 ? 5 : ti < nTiers - 2 ? 4 : 3;
    const tierPhase = basePhase + ti * GOLDEN;

    for (let bi = 0; bi < nBoughs; bi++) {
      // Gentle individual height stagger breaks up flat rings while preserving dense vertical overlap!
      const yStagger = (bi / nBoughs - 0.5) * localStep * 0.28 + (r() - 0.5) * 0.12;
      const yB = clamp(yTierBase + yStagger, yStart - 0.10, yTopTier + 0.15);
      const sp = sampleSpineY(tPts, tRads, Math.min(yB, trunkTopY));
      const a = tierPhase + (bi / nBoughs) * 6.283 + (r() - 0.5) * 0.24;
      const ca = Math.cos(a), sa = Math.sin(a);

      const reach = envR * (0.92 + r() * 0.16);
      // Wide overlapping fan proportions: inner edge crosses past trunk centerline, siblings overlap 1.55x laterally!
      const padDist = reach * 0.40;
      const padRx = reach * 0.64;
      const padRz = reach * lerp(0.46, 0.58, tf) * (0.94 + r() * 0.12);
      const padRy = lerp(0.88, 0.66, tf) * (0.94 + r() * 0.12);
      const droopAngle = lerp(0.20, 0.10, tf) + (r() - 0.5) * 0.04;
      const dropY = Math.sin(droopAngle) * reach * 0.36;

      // Real curved wooden bough limbs peeking out cleanly beneath the lowest 2 sweeping evergreen skirts
      if (ti < 2) {
        const b0 = [sp.p[0] + ca * (sp.r * 0.50), yB - 0.14, sp.p[2] + sa * (sp.r * 0.50)];
        const b1 = [sp.p[0] + ca * (reach * 0.48), yB - dropY * 0.58 - 0.18, sp.p[2] + sa * (reach * 0.48)];
        const b2 = [sp.p[0] + ca * (reach * 0.82), yB - dropY - 0.14, sp.p[2] + sa * (reach * 0.82)];
        addCurvedBranch(solid, [b0, b1, b2], ti === 0 ? 0.095 : 0.072, 0.028, 3, 4, 'bark', barkCol, 1.0, true);
      }

      const padC = [sp.p[0] + ca * padDist, yB - dropY * 0.26 + 0.14, sp.p[2] + sa * padDist];
      addTierPad(solid, padC, padRx, padRy, padRz, {
        subdiv: 1,
        seed: padSeed++,
        amp: 0.22,
        tile: 'needles',
        uvScale: 2.30,
        crownCenter: [sp.p[0], yB - 0.48, sp.p[2]],
        bottomFlat: lerp(0.40, 0.54, tf),
        facetWeight: 0.36,
        sphereBlend: 0.68,
        skyLift: 0.16,
        yaw: a,
        pitch: droopAngle,
        droopTip: lerp(0.16, 0.08, tf),
        colFn: makePineCol(reach * 1.05, 0.94 + r() * 0.12),
      });
    }
  }

  // Upper transition collar (3 tight overlapping bough fans nestled directly beneath the summit)
  const topSp = sampleSpineY(tPts, tRads, trunkTopY);
  const sumPhase = basePhase + nTiers * GOLDEN;
  for (let s = 0; s < 3; s++) {
    const a = sumPhase + (s / 3) * 6.283 + (r() - 0.5) * 0.24;
    const ca = Math.cos(a), sa = Math.sin(a);
    const yS = H - 1.48 + (s - 1) * 0.12;
    addTierPad(solid, [topSp.p[0] + ca * 0.34, yS, topSp.p[2] + sa * 0.34], 0.72, 0.58, 0.64, {
      subdiv: 1,
      seed: padSeed++,
      amp: 0.20,
      tile: 'needles',
      uvScale: 2.05,
      crownCenter: [topSp.p[0], H - 2.15, topSp.p[2]],
      bottomFlat: 0.54,
      facetWeight: 0.32,
      sphereBlend: 0.72,
      skyLift: 0.18,
      yaw: a,
      pitch: 0.08,
      droopTip: 0.08,
      colFn: makePineCol(1.02, 0.98 + r() * 0.06),
    });
  }

  // Seamless sculpted evergreen summit spire nested deeply inside the upper tiers (spans [H-2.08, H] — zero exposed neck!)
  addConiferTier(solid, [topSp.p[0], H - 1.42, topSp.p[2]], 0.98, 2.30, 5, {
    seed: padSeed++,
    tile: 'needles',
    uvScale: 2.0,
    crownCenter: [topSp.p[0], H - 2.20, topSp.p[2]],
    phase: sumPhase + GOLDEN,
    droop: 0.08,
    scallop: 0.15,
    facetWeight: 0.28,
    colFn: makePineCol(0.96, 1.03),
  });

  return { solid: solid.toGeometry(), cards: null };
}

// ---------------- 2. TALL MEDIEVAL CYPRESS (cypress0, cypress1) ----------------
// Iconic Tuscan flame silhouette sculpted from closely-stacked upward-sweeping foliage whorls + tucked vertical plumes (ZERO flat cards!)
export function buildCypress(seed, height = 11.4) {
  const r = rng(seed);
  const solid = new Part();

  const H = height + (r() - 0.5) * 0.85;
  const leanX = (r() - 0.5) * 0.16;
  const leanZ = (r() - 0.5) * 0.16;
  const ph1 = r() * 6.283;
  const ph2 = r() * 6.283;
  const maxBodyR = height < 11.6 ? 1.46 : 1.56;

  // Dark fluted cypress bark visible up to y ~ 1.55m
  const barkCol = (p) => {
    const k = lerp(0.44, 0.72, clamp((p[1] + 0.45) / 2.6, 0, 1));
    return [k * 0.90, k * 0.80, k * 0.70, 1];
  };
  const trunkPts = [
    [0, -0.45, 0],
    [leanX * 0.08, 0.55, leanZ * 0.08],
    [leanX * 0.16, 1.55, leanZ * 0.16],
    [leanX * 0.28, 2.90, leanZ * 0.28],
    [leanX * 0.40, 4.20, leanZ * 0.40],
  ];
  addTube(solid, trunkPts, [0.30, 0.24, 0.19, 0.14, 0.09], 7, 'bark', barkCol, 1.05, true, false, rootFlute(4, r() * 6.283, 0.24));

  // 4 compact roots extending down to y = -0.45
  addRoots(solid, 4, 0.12, 0.038, 0.70, 0.34, -0.45, 'bark', barkCol, seed + 13);

  const yStart = 1.55;
  const crownH = H - yStart;

  // Noble, gracefully straight Tuscan spine with subtle single-arch wind lean (no corkscrew wobble!)
  const spineAt = (t) => {
    const tt = clamp(t, 0, 1);
    const arch = Math.sin(tt * Math.PI) * 0.045;
    return [
      leanX * (0.14 + tt * 0.86) + Math.cos(ph1) * arch,
      lerp(yStart, H, tt),
      leanZ * (0.14 + tt * 0.86) + Math.sin(ph1) * arch,
    ];
  };

  // Classic full Tuscan cypress flame envelope:
  // Rounded base skirt -> swells cleanly to proud maxBodyR (~1.46-1.56m) around 24% height -> smooth full flame column
  const flameOuterR = (t) => {
    const tt = clamp(t, 0, 1);
    if (tt < 0.24) {
      const u = tt / 0.24;
      return lerp(0.88, maxBodyR, Math.sin(u * Math.PI * 0.5));
    }
    const u = (tt - 0.24) / 0.76;
    return Math.max(0.28, maxBodyR * Math.pow(1 - u, 0.56));
  };

  const ylo = yStart - 0.15;
  const yhi = H + 0.15;
  const makeCypCol = (localR) => (p, n) => {
    const t = clamp((p[1] - yStart) / crownH, 0, 1);
    const sp = spineAt(clamp(t, 0.05, 0.84));
    const core = [sp[0], clamp(p[1] - 0.22, yStart + 0.5, H - 1.95), sp[2]];
    const under = lerp(0.84, 1.02, clamp(n[1] * 0.5 + 0.5, 0, 1));
    return palette3(p, core, ylo, yhi, Math.max(localR * 0.96, 0.56), CYP_BOT, CYP_MID, CYP_TOP, under);
  };

  // Continuous lush painterly core column of 6 vertically-ovoid overlapping flame plumes (eliminates "stacked mini-pine skirt" gaps!)
  const coreTs = [0.08, 0.22, 0.37, 0.52, 0.67, 0.81];
  for (let i = 0; i < coreTs.length; i++) {
    const t = coreTs[i];
    const cBase = spineAt(t);
    const outerR = flameOuterR(t);
    const ang = ph1 + i * GOLDEN;
    const off = outerR * 0.10;
    const pC = [cBase[0] + Math.cos(ang) * off, cBase[1], cBase[2] + Math.sin(ang) * off];
    const pr = outerR * 0.82;
    const py = lerp(1.58, 1.28, t);
    addSoftPuff(solid, pC, pr, py, pr * (0.94 + r() * 0.10), {
      subdiv: i < 3 ? 2 : 1,
      seed: seed + 29 + i * 19,
      amp: 0.17,
      tile: 'needles',
      uvScale: 2.05,
      crownCenter: [cBase[0], cBase[1] - 0.18, cBase[2]],
      bottomFlat: i === 0 ? 0.54 : 0.68,
      facetWeight: 0.20,
      sphereBlend: 0.78,
      skyLift: 0.15,
      colFn: makeCypCol(outerR),
    });
  }

  // 8 tall, softly-scalloped upward-sweeping feathery cypress whorls hugging the flame core for classic Tuscan texture
  const nWhorls = 8;
  const basePhase = r() * 6.283;
  for (let i = 0; i < nWhorls; i++) {
    const wf = i / (nWhorls - 1);
    const t = lerp(0.11, 0.86, wf);
    const cBase = spineAt(t);
    const outerR = flameOuterR(t);
    const tierR = (outerR / 1.11) * (0.98 + 0.03 * Math.sin(i * 1.7 + ph1));
    const tierH = lerp(2.40, 1.92, wf) * (0.97 + r() * 0.06);
    const lobes = i < 5 ? 6 : 5;
    const phase = basePhase + i * GOLDEN + (r() - 0.5) * 0.10;
    const offA = ph2 + i * GOLDEN;
    const offMag = 0.025 + 0.020 * (1 - wf);
    const center = [cBase[0] + Math.cos(offA) * offMag, cBase[1], cBase[2] + Math.sin(offA) * offMag];

    addConiferTier(solid, center, tierR, tierH, lobes, {
      seed: seed + 141 + i * 17,
      tile: 'needles',
      uvScale: 2.1,
      crownCenter: [cBase[0], cBase[1] - 0.25, cBase[2]],
      phase,
      droop: lerp(0.03, 0.01, wf),
      scallop: lerp(0.14, 0.11, wf),
      facetWeight: 0.26,
      colFn: makeCypCol(outerR),
    });
  }

  // Clean proud sculpted flame summit tapering smoothly to H
  const topC = spineAt(0.91);
  addConiferTier(solid, [topC[0], H - 1.18, topC[2]], 0.54, 1.92, 5, {
    seed: seed + 251,
    tile: 'needles',
    uvScale: 1.9,
    crownCenter: [topC[0], H - 2.05, topC[2]],
    phase: basePhase + nWhorls * GOLDEN,
    droop: 0.02,
    scallop: 0.12,
    facetWeight: 0.26,
    colFn: makeCypCol(0.68),
  });

  return { solid: solid.toGeometry(), cards: null };
}

// Sculpted 3D fluted cascading weeping willow curtain swag (broad tangentially, softly scalloped undulating hem — zero skinny carrot tubes!)
function addWillowCurtain(part, originXZ, ang, cfg) {
  const {
    radTop, radOut, yTop, yEnd, halfW, halfD,
    flutes = 3, phase = 0, steps = 6, segs = 12,
    crownCenter, colFn, uvScale = 2.25, facetWeight = 0.22,
  } = cfg;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const R = [ca, 0, sa];     // outward radial unit vector
  const T = [-sa, 0, ca];    // tangential horizontal unit vector (T x R = +Y)
  const drop = Math.max(0.6, yTop - yEnd);

  const spine = sampleCurve([
    [originXZ[0] + ca * radTop, yTop + 0.34, originXZ[1] + sa * radTop],
    [originXZ[0] + ca * (radOut + 0.16), yTop - drop * 0.18, originXZ[1] + sa * (radOut + 0.16)],
    [originXZ[0] + ca * (radOut + 0.24), yTop - drop * 0.58, originXZ[1] + sa * (radOut + 0.24)],
    [originXZ[0] + ca * (radOut + 0.12), yEnd, originXZ[1] + sa * (radOut + 0.12)],
  ], steps);

  const P = [], F = [];
  // Top cap center tucked snugly into the umbrella dome
  const topIdx = 0;
  P.push([spine[0][0], spine[0][1] + 0.12, spine[0][2]]);

  for (let j = 0; j <= steps; j++) {
    const f = j / steps;
    const c = spine[j];
    // Broad cascading silhouette that swells gently over the shoulder and rounds smoothly at the hem
    const wEnv = f < 0.78
      ? lerp(0.86, 1.06, Math.sin((f / 0.78) * Math.PI * 0.65))
      : lerp(1.00, 0.58, (f - 0.78) / 0.22);
    const dEnv = f < 0.75
      ? lerp(0.95, 0.78, f / 0.75)
      : lerp(0.78, 0.34, (f - 0.75) / 0.25);
    const wCur = halfW * wEnv;
    const dCur = halfD * dEnv;

    for (let s = 0; s < segs; s++) {
      const phi = (s / segs) * Math.PI * 2;
      const cp = Math.cos(phi), sp = Math.sin(phi);
      // Soft vertical weeping bough flutes along curtain width + gentle undulating scalloped bottom hem
      const flute = 1 + 0.17 * Math.cos(flutes * phi + phase) * (0.35 + 0.65 * Math.sin(f * Math.PI));
      const swayT = Math.sin(f * Math.PI * 1.1 + phase) * 0.08 * halfW;
      const hemWave = f > 0.35
        ? Math.pow((f - 0.35) / 0.65, 1.4) * (0.24 * Math.cos(flutes * phi + phase) + 0.10 * Math.sin(2 * phi + phase * 0.7))
        : 0;
      // Slightly curve tangential arc gently around the tree crown
      const arcBend = -(cp * cp) * (wCur * wCur) / Math.max(radOut * 2.4, 2.0);
      const tOff = cp * wCur * (0.94 + 0.06 * flute) + swayT;
      const rOff = sp * dCur * flute + arcBend;
      P.push([
        c[0] + T[0] * tOff + R[0] * rOff,
        c[1] + hemWave,
        c[2] + T[2] * tOff + R[2] * rOff,
      ]);
    }
  }

  const botIdx = P.length;
  P.push([spine[steps][0], spine[steps][1] - 0.10, spine[steps][2]]);

  // Outward CCW faces (verified via T x R = +Y and (-Y) x dPhi = outward)
  for (let s = 0; s < segs; s++) F.push([topIdx, 1 + s, 1 + (s + 1) % segs]);
  for (let j = 0; j < steps; j++) {
    const r0 = 1 + j * segs, r1 = r0 + segs;
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs;
      F.push([r0 + s, r1 + s, r1 + s2], [r0 + s, r1 + s2, r0 + s2]);
    }
  }
  const last = 1 + steps * segs;
  for (let s = 0; s < segs; s++) F.push([botIdx, last + (s + 1) % segs, last + s]);

  const N = P.map(() => [0, 0, 0]);
  for (const [a, b, c] of F) {
    const fn = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    for (const k of [a, b, c]) { N[k][0] += fn[0]; N[k][1] += fn[1]; N[k][2] += fn[2]; }
  }
  const Ns = P.map((p, i) => {
    const sn = norm(N[i]);
    const rad = norm(sub(p, crownCenter));
    return norm([sn[0] * 0.36 + rad[0] * 0.64, sn[1] * 0.36 + rad[1] * 0.64 + 0.14, sn[2] * 0.36 + rad[2] * 0.64]);
  });

  const tl = tileOf('canopy');
  for (const [a, b, c] of F) {
    const fnRaw = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    const fn = norm(fnRaw);
    const triIdx = [];
    for (const k of [a, b, c]) {
      const p = P[k];
      const nFinal = norm([lerp(Ns[k][0], fn[0], facetWeight), lerp(Ns[k][1], fn[1], facetWeight), lerp(Ns[k][2], fn[2], facetWeight)]);
      const uCoord = (p[0] * T[0] + p[2] * T[2]) / uvScale;
      const vCoord = p[1] / uvScale;
      const fHeight = clamp((yTop - p[1]) / drop, 0, 1);
      const col = colFn(p, nFinal, fHeight);
      triIdx.push(part.vert(p, nFinal, [uCoord, vCoord], col, tl));
    }
    part.tri(triIdx[0], triIdx[1], triIdx[2]);
  }
}

// ---------------- 3. RIVERSIDE WEEPING WILLOW (willow0, willow1) ----------------
// Thick leaning mossy trunk -> 6 overarching limbs -> unified sweeping Style B+D weeping umbrella dome + broad fluted cascading curtains (ZERO flat cards!)
export function buildWillow(seed, spread = 1.0) {
  const r = rng(seed);
  const solid = new Part();

  const H = 8.0 + r() * 0.7;
  const leanA = r() * 6.283;
  const lean = (0.48 + r() * 0.30) * (spread > 1.08 ? 1.15 : 1.0);
  const lx = Math.cos(leanA) * lean;
  const lz = Math.sin(leanA) * lean;
  const splitY = 3.25 + r() * 0.35;

  // Damp mossy-bark riverside willow trunk shading
  const woodCol = (p) => {
    const f = clamp((p[1] + 0.45) / 3.9, 0, 1);
    const k = lerp(0.46, 0.78, f);
    const moss = clamp((1.35 - p[1]) / 1.65, 0, 1) * 0.16;
    return [k * (0.92 - moss * 0.5), k * (0.88 + moss * 0.5), k * (0.75 - moss * 0.4), 1];
  };

  // Thick gnarled leaning trunk extending down to y = -0.45
  const tPts = sampleCurve([
    [0, -0.45, 0],
    [lx * 0.28, splitY * 0.34, lz * 0.28],
    [lx * 0.70, splitY * 0.70, lz * 0.70],
    [lx, splitY, lz],
  ], 7);
  const tRads = tPts.map((_, i) => {
    const f = i / 7;
    const flare = f < 0.22 ? (0.22 - f) * 0.76 : 0;
    return lerp(0.54, 0.33, f) + flare;
  });
  addTube(solid, tPts, tRads, 7, 'bark', woodCol, 1.30, true, false, rootFlute(5, r() * 6.283, 0.30));

  // 5 clutching exposed riverside roots extending down to y = -0.45
  addRoots(solid, 5, 0.23, 0.062, 1.24, 0.54, -0.45, 'bark', woodCol, seed + 19);

  // 6 wide gracefully overarching limbs clearly visible through the parted weeping curtains
  const nLimbs = 6;
  const limbShoulders = [];
  const limbPhase = r() * 6.283;
  for (let i = 0; i < nLimbs; i++) {
    const a = limbPhase + (i / nLimbs) * 6.283 + (r() - 0.5) * 0.20;
    const ca = Math.cos(a), sa = Math.sin(a);
    const base = tPts[i % 2 === 0 ? 5 : 7];
    const L = (2.25 + r() * 0.34) * spread;
    const archH = 1.62 + r() * 0.24;
    const p1 = [base[0] + ca * (L * 0.36), base[1] + archH * 0.78, base[2] + sa * (L * 0.36)];
    const p2 = [base[0] + ca * (L * 0.84), base[1] + archH * 1.04, base[2] + sa * (L * 0.84)];
    const p3 = [base[0] + ca * (L + 0.36 * spread), base[1] + archH * 0.56, base[2] + sa * (L + 0.36 * spread)];
    addCurvedBranch(solid, [base, p1, p2, p3], 0.22, 0.048, 5, 5, 'bark', woodCol, 1.15, true);
    limbShoulders.push({ a, p: p2, tip: p3, L });

    if (i % 2 === 0) {
      const sa2 = a + (r() < 0.5 ? 0.36 : -0.36);
      const sL = 1.12 * spread;
      addCurvedBranch(solid, [
        p1,
        [p1[0] + Math.cos(sa2) * sL * 0.5, p1[1] + 0.76, p1[2] + Math.sin(sa2) * sL * 0.5],
        [p1[0] + Math.cos(sa2) * sL, p1[1] + 1.28, p1[2] + Math.sin(sa2) * sL],
      ], 0.115, 0.036, 3, 4, 'bark', woodCol, 1.05, true);
    }
  }

  // Anchor umbrella vault directly to the arched limb shoulders so the dome flows seamlessly into the curtains (no mushroom neck!)
  const avgShY = limbShoulders.reduce((s, sh) => s + sh.p[1], 0) / limbShoulders.length;
  const topY = avgShY + 2.05;
  const crownC = [lx, avgShY + 0.15, lz];
  const ylo = 1.05;
  const yhi = topY + 0.25;
  const maxCrownR = 3.95 * spread;

  const crownCol = (p, n) => {
    const under = lerp(0.84, 1.02, clamp(n[1] * 0.5 + 0.5, 0, 1));
    return palette3(p, crownC, ylo, yhi, maxCrownR, WIL_BOT, WIL_MID, WIL_TOP, under);
  };

  // Broad primary overarching umbrella vault resting directly onto the arched shoulders
  addSoftPuff(solid, [lx, avgShY + 0.42, lz], 2.72 * spread, 1.48, 2.62 * spread, {
    subdiv: 2,
    seed: seed + 41,
    amp: 0.20,
    tile: 'canopy',
    uvScale: 2.45,
    crownCenter: crownC,
    bottomFlat: 0.44,
    facetWeight: 0.18,
    sphereBlend: 0.76,
    skyLift: 0.18,
    colFn: crownCol,
  });

  // 2 wide, low asymmetrical upper crest billows seamlessly lifting the broad umbrella crown
  for (let i = 0; i < 2; i++) {
    const a = leanA + i * Math.PI + (r() - 0.5) * 0.75;
    const dist = (0.76 + r() * 0.28) * spread;
    addSoftPuff(solid, [lx + Math.cos(a) * dist, avgShY + 0.86 + (r() - 0.5) * 0.10, lz + Math.sin(a) * dist], 1.98 * spread, 1.02, 1.88 * spread, {
      subdiv: 2,
      seed: seed + 131 + i * 19,
      amp: 0.20,
      tile: 'canopy',
      uvScale: 2.42,
      crownCenter: crownC,
      bottomFlat: 0.46,
      facetWeight: 0.20,
      sphereBlend: 0.74,
      skyLift: 0.18,
      colFn: crownCol,
    });
  }

  // 6 overlapping broad scalloped shoulder cushions merging seamlessly with the umbrella dome & curtain shoulders
  for (let i = 0; i < nLimbs; i++) {
    const sh = limbShoulders[i];
    const padC = [sh.p[0] + Math.cos(sh.a) * 0.10 * spread, sh.p[1] + 0.22 + (r() - 0.5) * 0.10, sh.p[2] + Math.sin(sh.a) * 0.10 * spread];
    const rx = (1.66 + r() * 0.18) * spread;
    const ry = 0.90 + r() * 0.12;
    const rz = (1.58 + r() * 0.18) * spread;
    addTierPad(solid, padC, rx, ry, rz, {
      subdiv: 2,
      seed: seed + 73 + i * 17,
      amp: 0.22,
      tile: 'canopy',
      uvScale: 2.38,
      crownCenter: crownC,
      bottomFlat: 0.42,
      facetWeight: 0.30,
      sphereBlend: 0.70,
      skyLift: 0.14,
      colFn: crownCol,
    });
  }

  // Broad, lush, fluted cascading weeping curtains spilling directly out of the umbrella shoulders!
  // Leaves 2 graceful parted archways (shorter hems on limbs 1 & 4) so the mossy leaning trunk & wide limbs read clearly.
  const curtainCol = (inner) => (p, n, f) => {
    const shadeMul = inner ? 0.68 : 1.0;
    const under = lerp(0.86, 1.02, clamp(n[1] * 0.5 + 0.5, 0, 1));
    const tipLift = inner ? lerp(0.92, 0.96, f) : lerp(0.98, 1.12, f);
    const pEval = inner ? p : [p[0], lerp(p[1], p[1] + 1.55, f * 0.62), p[2]];
    return palette3(pEval, crownC, ylo, yhi, maxCrownR, WIL_BOT, WIL_MID, WIL_TOP, shadeMul * under * tipLift);
  };

  for (let i = 0; i < nLimbs; i++) {
    const sh = limbShoulders[i];
    const isWindow = (i === 1 || i === 4);
    const radTop = (1.62 + r() * 0.20) * spread;
    const radOut = (2.52 + r() * 0.30) * spread;
    const yTop = sh.p[1] + 0.68 + (r() - 0.5) * 0.14;
    const yEnd = isWindow
      ? 2.80 + r() * 0.42   // parted archway revealing mossy trunk & crooked limbs!
      : 1.25 + r() * 0.62;  // long graceful cascading curtain veil
    const halfW = (isWindow ? 0.66 : 0.88 + r() * 0.16) * spread;
    const halfD = (0.38 + r() * 0.08) * spread;

    addWillowCurtain(solid, [lx, lz], sh.a + (r() - 0.5) * 0.08, {
      radTop,
      radOut,
      yTop,
      yEnd,
      halfW,
      halfD,
      flutes: isWindow ? 2 : 3,
      phase: r() * 6.283 + i * 1.1,
      steps: 6,
      segs: 12,
      crownCenter: crownC,
      colFn: curtainCol(false),
      uvScale: 2.25,
      facetWeight: 0.22,
    });

    // Secondary staggered overlapping waterfall swag beside the 4 full curtains for lush botanical layering
    if (!isWindow) {
      const side = (i % 2 === 0 ? 1 : -1) * (0.34 + r() * 0.08);
      addWillowCurtain(solid, [lx, lz], sh.a + side, {
        radTop: (1.52 + r() * 0.20) * spread,
        radOut: (2.30 + r() * 0.26) * spread,
        yTop: sh.p[1] + 0.50 + (r() - 0.5) * 0.14,
        yEnd: 1.65 + r() * 0.62,
        halfW: (0.60 + r() * 0.12) * spread,
        halfD: (0.32 + r() * 0.06) * spread,
        flutes: 2,
        phase: r() * 6.283 + i * 2.3,
        steps: 5,
        segs: 10,
        crownCenter: crownC,
        colFn: curtainCol(false),
        uvScale: 2.25,
        facetWeight: 0.22,
      });
    }
  }

  // 3 deep-shadowed inner hanging swags tucked behind the outer curtains for lush interior volume without blocking the trunk
  for (let i = 0; i < 3; i++) {
    const sh = limbShoulders[(i * 2) % nLimbs];
    addWillowCurtain(solid, [lx, lz], sh.a + 0.16 + (r() - 0.5) * 0.16, {
      radTop: 1.25 * spread,
      radOut: (1.68 + r() * 0.22) * spread,
      yTop: 5.15 + r() * 0.30,
      yEnd: 1.95 + r() * 0.60,
      halfW: (0.56 + r() * 0.10) * spread,
      halfD: 0.28 * spread,
      flutes: 2,
      phase: r() * 6.283 + i * 1.9,
      steps: 5,
      segs: 10,
      crownCenter: crownC,
      colFn: curtainCol(true),
      uvScale: 2.2,
      facetWeight: 0.20,
    });
  }

  return { solid: solid.toGeometry(), cards: null };
}

// ---------------- 4. GNARLED MOORLAND / BOG CRONE TREE (gnarled0, gnarled1) ----------------
// Crooked leaning twisting trunk + 5 arching swamp roots + 6 claw-like limbs with forked bare twigs
// mossy = true: rich Style B+D sculpted dark-mossy canopy pads across 4-5 boughs + clinging trunk/crook moss cushions
// mossy = false: stark ancient thorn/hag tree with 3 sparse flat-bottomed dark-olive lichen/foliage tufts (ZERO flat cards!)
export function buildGnarled(seed, mossy = true) {
  const r = rng(seed);
  const solid = new Part();

  const leanA = r() * 6.283;
  const lx = Math.cos(leanA), lz = Math.sin(leanA);
  const px = -lz, pz = lx;
  const targetH = 6.25 + r() * 0.90;
  const trunkH = targetH * (0.64 + r() * 0.06);

  // Dark weathered moorland bog-oak bark
  const barkCol = (p) => {
    const f = clamp((p[1] + 0.45) / 5.8, 0, 1);
    const k = lerp(0.34, 0.60, f);
    const dampMoss = mossy ? clamp((1.45 - p[1]) / 1.8, 0, 1) * 0.13 : 0;
    return [k * (0.98 - dampMoss * 0.4), k * (0.92 + dampMoss * 0.5), k * (0.85 - dampMoss * 0.3), 1];
  };

  // Dramatic twisting cubic-spline crone trunk extending down to y = -0.45
  const tPts = sampleCurve([
    [0, -0.45, 0],
    [lx * 0.54 + px * 0.28, trunkH * 0.30, lz * 0.54 + pz * 0.28],
    [lx * 0.12 - px * 0.46, trunkH * 0.66, lz * 0.12 - pz * 0.46],
    [lx * 0.66 + px * 0.16, trunkH, lz * 0.66 + pz * 0.16],
  ], 10);
  const tRads = tPts.map((_, i) => {
    const f = i / 10;
    const flare = f < 0.20 ? Math.pow((0.20 - f) / 0.20, 1.3) * 0.18 : 0;
    const gnarl = 0.025 * Math.sin(f * Math.PI * 3.0 + seed);
    return lerp(0.49, 0.15, Math.pow(f, 0.84)) + flare + gnarl;
  });
  addTube(solid, tPts, tRads, 7, 'bark', barkCol, 1.15, true, false, rootFlute(5, r() * 6.283, 0.34));

  // 5 arching clutching exposed swamp roots plunging cleanly down to y = -0.45
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 6.283 + (r() - 0.5) * 0.44;
    const ca = Math.cos(a), sa = Math.sin(a);
    const reach = 1.25 + r() * 0.28;
    const kneeH = 0.40 + r() * 0.16;
    addCurvedBranch(solid, [
      [ca * 0.22, 0.68, sa * 0.22],
      [ca * (reach * 0.48), kneeH, sa * (reach * 0.48)],
      [ca * (reach * 0.82), 0.06, sa * (reach * 0.82)],
      [ca * reach, -0.45, sa * reach],
    ], 0.20, 0.046, 4, 5, 'bark', barkCol, 1.0, false);
  }

  // 6 sinuous claw-like gnarled limbs using golden-angle phyllotaxis so low/mid/high arms radiate cleanly in 360°!
  const limbs = [];
  const limbAnchors = [5, 6, 7, 8, 9, 10];
  const limbBasePhase = leanA + 0.45;
  for (let i = 0; i < 6; i++) {
    const base = tPts[limbAnchors[i]];
    const rStart = Math.max(0.11, tRads[limbAnchors[i]] * 0.72);
    const a = limbBasePhase + i * GOLDEN + (r() - 0.5) * 0.34;
    const twist = (i % 2 === 0 ? 1 : -1) * (0.28 + r() * 0.16);
    const L = 1.95 + r() * 1.10;
    const maxRise = Math.max(0.85, (targetH - 0.55) - base[1]);
    const up = Math.min(maxRise, 1.15 + r() * 1.15);

    const p1 = [base[0] + Math.cos(a) * L * 0.42, base[1] + up * 0.54, base[2] + Math.sin(a) * L * 0.42];
    const p2 = [base[0] + Math.cos(a + twist) * L * 0.80, base[1] + up * 0.86, base[2] + Math.sin(a + twist) * L * 0.80];
    const p3 = [base[0] + Math.cos(a + twist * 0.35) * L * 1.10, base[1] + up * 1.08, base[2] + Math.sin(a + twist * 0.35) * L * 1.10];
    const bPts = addCurvedBranch(solid, [base, p1, p2, p3], rStart, 0.024, 5, 5, 'bark', barkCol, 1.0, true);
    limbs.push({ base, bPts, a, L });

    // 2 forked skeletal claw twigs per limb
    for (let j = 0; j < 2; j++) {
      const origin = bPts[j === 0 ? 2 : 3];
      const fa = a + (j === 0 ? 0.66 : -0.60) + (r() - 0.5) * 0.28;
      const fl = 0.82 + r() * 0.58;
      const dy1 = Math.min(0.45 + r() * 0.32, Math.max(0.18, (targetH - 0.22) - origin[1]) * 0.55);
      const dy2 = Math.min(0.85 + r() * 0.45, Math.max(0.28, targetH - origin[1]));
      const q1 = [origin[0] + Math.cos(fa) * fl * 0.52, origin[1] + dy1, origin[2] + Math.sin(fa) * fl * 0.52];
      const q2 = [origin[0] + Math.cos(fa + 0.22) * fl, origin[1] + dy2, origin[2] + Math.sin(fa + 0.22) * fl];
      addCurvedBranch(solid, [origin, q1, q2], 0.068, 0.015, 3, 4, 'bark', barkCol, 0.9, true);
    }

    // Extra jagged bare thorn-spur on the stark haunted hag variant (!mossy)
    if (!mossy) {
      const origin = bPts[4];
      const sa = a - twist * 1.2 + (r() - 0.5) * 0.4;
      const sl = 0.58 + r() * 0.38;
      const s1 = [origin[0] + Math.cos(sa) * sl * 0.5, origin[1] + 0.16, origin[2] + Math.sin(sa) * sl * 0.5];
      const s2 = [origin[0] + Math.cos(sa) * sl, Math.min(targetH, origin[1] + 0.48), origin[2] + Math.sin(sa) * sl];
      addCurvedBranch(solid, [origin, s1, s2], 0.036, 0.012, 2, 4, 'bark', barkCol, 0.85, true);
    }
  }

  const crownC = [lx * 0.45, targetH * 0.64, lz * 0.45];
  const ylo = 1.60;
  const yhi = targetH + 0.15;
  const bogCol = (p, n, mulScale = 1.0) => {
    const under = lerp(0.84, 1.02, clamp(n[1] * 0.5 + 0.5, 0, 1));
    return palette3(p, crownC, ylo, yhi, 3.65, BOG_BOT, BOG_MID, BOG_TOP, under * mulScale);
  };

  if (mossy) {
    // Rich clustered multi-lobe Style B+D dark-mossy bog canopy across 5 living boughs
    // (leaving 1 crooked limb bare deadwood for eerie moorland asymmetry — zero isolated pancakes!)
    const padLimbs = [0, 1, 2, 4, 5];
    for (let k = 0; k < padLimbs.length; k++) {
      const lm = limbs[padLimbs[k]];
      const anchor = lm.bPts[3];
      const tip = lm.bPts[4];
      const ca = Math.cos(lm.a), sa = Math.sin(lm.a);
      const sideA = lm.a + (k % 2 === 0 ? 1.15 : -1.15);

      // Primary sculpted irregular mossy bough crown hugging the branch crook
      const rx = (k < 3 ? 1.04 : 0.86) + r() * 0.18;
      const ry = (k < 3 ? 0.62 : 0.52) + r() * 0.12;
      const rz = rx * (0.86 + r() * 0.20);
      addTierPad(solid, [anchor[0] + lx * 0.14, anchor[1] + 0.18, anchor[2] + lz * 0.14], rx, ry, rz, {
        subdiv: k < 3 ? 2 : 1,
        seed: seed + 91 + k * 23,
        amp: 0.26,
        tile: 'canopy',
        uvScale: 2.15,
        crownCenter: crownC,
        bottomFlat: 0.46,
        facetWeight: 0.42,
        sphereBlend: 0.66,
        skyLift: 0.14,
        colFn: (p, n) => bogCol(p, n, 1.0),
      });

      // Secondary overlapping mossy daughter puff nestled along the outer crooked twig & windward shoulder
      const sRx = rx * (0.64 + r() * 0.10);
      const sRy = ry * (0.72 + r() * 0.10);
      addSoftPuff(solid, [
        lerp(anchor[0], tip[0], 0.65) + Math.cos(sideA) * 0.34,
        lerp(anchor[1], tip[1], 0.55) + 0.06,
        lerp(anchor[2], tip[2], 0.65) + Math.sin(sideA) * 0.34,
      ], sRx, sRy, sRx * 0.90, {
        subdiv: 1,
        seed: seed + 141 + k * 19,
        amp: 0.24,
        tile: 'canopy',
        uvScale: 2.05,
        crownCenter: crownC,
        bottomFlat: 0.50,
        facetWeight: 0.24,
        sphereBlend: 0.72,
        skyLift: 0.14,
        colFn: (p, n) => bogCol(p, n, 0.96),
      });

      // Third tucked asymmetrical upper moss cluster on the 3 largest boughs to break up any disc silhouette
      if (k < 3) {
        addSoftPuff(solid, [
          anchor[0] - ca * 0.30 + lx * 0.18,
          anchor[1] + ry * 0.52,
          anchor[2] - sa * 0.30 + lz * 0.18,
        ], rx * 0.62, ry * 0.64, rx * 0.58, {
          subdiv: 1,
          seed: seed + 181 + k * 29,
          amp: 0.24,
          tile: 'canopy',
          uvScale: 2.1,
          crownCenter: crownC,
          bottomFlat: 0.52,
          facetWeight: 0.22,
          sphereBlend: 0.74,
          skyLift: 0.16,
          colFn: (p, n) => bogCol(p, n, 1.04),
        });
      }
    }

    // 5 tight clinging sculpted moss cushions hugging the gnarled trunk bends & limb crooks
    const crookAnchors = [
      add(tPts[3], [px * 0.14, 0.06, pz * 0.14]),
      add(tPts[6], [0, 0.10, 0]),
      add(tPts[8], [0, 0.12, 0]),
      add(limbs[0].bPts[1], [0, 0.08, 0]),
      add(limbs[2].bPts[1], [0, 0.08, 0]),
    ];
    for (let i = 0; i < crookAnchors.length; i++) {
      const c = crookAnchors[i];
      const rx = 0.32 + r() * 0.12;
      const ry = 0.18 + r() * 0.06;
      const rz = 0.28 + r() * 0.10;
      addSoftPuff(solid, c, rx, ry, rz, {
        subdiv: 1,
        seed: seed + 211 + i * 17,
        amp: 0.24,
        tile: 'canopy',
        uvScale: 1.8,
        crownCenter: add(c, [0, -0.16, 0]),
        bottomFlat: 0.52,
        facetWeight: 0.24,
        sphereBlend: 0.68,
        skyLift: 0.14,
        colFn: (p, n) => bogCol(p, n, 0.94),
      });
    }
  } else {
    // Stark ancient windswept thorn/hag tree: 4 huddled, wind-torn multi-lobe lichen/bog-foliage tufts gripping the branch forks tightly (zero flat pancakes!)
    const sorted = limbs
      .map((lm, idx) => ({ lm, idx, y: lm.bPts[3][1] }))
      .sort((a, b) => b.y - a.y);
    const chosen = [sorted[0], sorted[1], sorted[3], sorted[4]];
    for (let k = 0; k < chosen.length; k++) {
      const lm = chosen[k].lm;
      const forkP = lm.bPts[2];
      const outerP = lm.bPts[3];
      const ca = Math.cos(lm.a), sa = Math.sin(lm.a);
      const perpX = -sa, perpZ = ca;
      const windPush = 0.22;

      // Core irregular huddled tuft gripping right around the branch fork
      const rx = 0.48 + r() * 0.12;
      const ry = 0.32 + r() * 0.08;
      const rz = rx * (0.86 + r() * 0.20);
      addSoftPuff(solid, [
        lerp(forkP[0], outerP[0], 0.42) + lx * windPush,
        lerp(forkP[1], outerP[1], 0.42) + 0.06,
        lerp(forkP[2], outerP[2], 0.42) + lz * windPush,
      ], rx, ry, rz, {
        subdiv: 1,
        seed: seed + 151 + k * 29,
        amp: 0.28,
        tile: 'canopy',
        uvScale: 1.95,
        crownCenter: crownC,
        bottomFlat: 0.50,
        facetWeight: 0.36,
        sphereBlend: 0.64,
        skyLift: 0.12,
        colFn: (p, n) => bogCol(p, n, 0.92),
      });

      // 2 smaller asymmetrical wind-torn daughter nodules clustered tightly beside the fork
      for (let d = 0; d < 2; d++) {
        const sgn = d === 0 ? 1 : -1;
        const along = d === 0 ? 0.78 : 0.18;
        const sr = (d === 0 ? 0.36 : 0.30) + r() * 0.08;
        const sry = sr * (0.68 + r() * 0.12);
        addTierPad(solid, [
          lerp(forkP[0], outerP[0], along) + perpX * sgn * 0.24 + lx * (windPush * 1.15),
          lerp(forkP[1], outerP[1], along) + (d === 0 ? 0.10 : -0.04),
          lerp(forkP[2], outerP[2], along) + perpZ * sgn * 0.24 + lz * (windPush * 1.15),
        ], sr, sry, sr * 0.92, {
          subdiv: 1,
          seed: seed + 223 + k * 31 + d * 13,
          amp: 0.28,
          tile: 'canopy',
          uvScale: 1.9,
          crownCenter: crownC,
          bottomFlat: 0.48,
          facetWeight: 0.40,
          sphereBlend: 0.62,
          skyLift: 0.12,
          colFn: (p, n) => bogCol(p, n, d === 0 ? 0.96 : 0.86),
        });
      }
    }

    // 3 small dark clinging bark-moss patches along the twisted crone trunk
    for (let i = 0; i < 3; i++) {
      const tp = tPts[2 + i * 3];
      addSoftPuff(solid, [tp[0] + px * (i % 2 === 0 ? 0.12 : -0.10), tp[1] + 0.05, tp[2] + pz * (i % 2 === 0 ? 0.12 : -0.10)], 0.24 + r() * 0.08, 0.14 + r() * 0.05, 0.22 + r() * 0.07, {
        subdiv: 1,
        seed: seed + 311 + i * 17,
        amp: 0.24,
        tile: 'canopy',
        uvScale: 1.75,
        crownCenter: add(tp, [0, -0.14, 0]),
        bottomFlat: 0.54,
        facetWeight: 0.28,
        sphereBlend: 0.66,
        skyLift: 0.12,
        colFn: (p, n) => bogCol(p, n, 0.84),
      });
    }
  }

  return { solid: solid.toGeometry(), cards: null };
}
