// Style B (Tiered Boughs) + Style D (Painterly Soft-Normal) 3D conifer, willow & gnarled tree builders.
// Pure 3D solid geometry for MATS.TS (ZERO flat cutout cards — every builder returns { solid, cards: null }).
import { rng, clamp, lerp } from './core.js';
import {
  Part, tileOf, addTube, sampleCurve, addCurvedBranch, rootFlute, addRoots,
  addTierPad, addSoftPuff, addConiferTier, getFloraLod, icosphere,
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

const WIL_BOT = [0.35, 0.49, 0.27];
const WIL_MID = [0.73, 0.93, 0.47];
const WIL_TOP = [1.08, 1.28, 0.65];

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
  const lod = getFloraLod();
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
    const rStub = 0.068 + r() * 0.018;
    if (lod === 0) addCurvedBranch(solid, [p0, p1, p2], rStub, 0.022, 3, 4, 'bark', deadBarkCol, 0.9, true);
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
  const yTopTier = H - 1.50;
  const nTiers = v === 2 ? 7 : 6;

  for (let ti = 0; ti < nTiers; ti++) {
    const tf = ti / (nTiers - 1);
    // Concave height progression packs upper tiers closer as boughs narrow — guarantees full vertical overlap all the way to the peak!
    const yTierBase = lerp(yStart, yTopTier, Math.pow(tf, 0.86));
    const nextY = ti < nTiers - 1 ? lerp(yStart, yTopTier, Math.pow((ti + 1) / (nTiers - 1), 0.86)) : H - 1.05;
    const localStep = Math.max(0.65, nextY - yTierBase);
    // Broad sweeping base boughs curving gracefully into a majestic evergreen pyramid
    const envR = maxCrownR * lerp(1.0, 0.32, Math.pow(tf, 0.86));
    const nBoughs = ti === 0 ? 4 : 3;
    const tierPhase = basePhase + ti * GOLDEN;

    for (let bi = 0; bi < nBoughs; bi++) {
      // Gentle individual height stagger breaks up flat rings while preserving dense vertical overlap!
      const yStagger = (bi / nBoughs - 0.5) * localStep * 0.24 + (r() - 0.5) * 0.12;
      const yB = clamp(yTierBase + yStagger, yStart - 0.10, yTopTier + 0.15);
      const sp = sampleSpineY(tPts, tRads, Math.min(yB, trunkTopY));
      const a = tierPhase + (bi / nBoughs) * 6.283 + (r() - 0.5) * 0.22;
      const ca = Math.cos(a), sa = Math.sin(a);

      const reach = envR * (0.93 + r() * 0.14);
      // Wide overlapping fan proportions: inner edge crosses past trunk centerline, siblings overlap 1.55x laterally!
      const padDist = reach * 0.38;
      const padRx = reach * 0.68;
      const padRz = reach * lerp(0.64, 0.72, tf) * (0.94 + r() * 0.12);
      const padRy = lerp(1.02, 0.78, tf) * (0.94 + r() * 0.12);
      const droopAngle = lerp(0.20, 0.10, tf) + (r() - 0.5) * 0.04;
      const dropY = Math.sin(droopAngle) * reach * 0.36;

      // Real curved wooden bough limbs peeking out cleanly beneath the lowest 2 sweeping evergreen skirts
      if (ti < 2 && lod === 0) {
        const b0 = [sp.p[0] + ca * (sp.r * 0.50), yB - 0.14, sp.p[2] + sa * (sp.r * 0.50)];
        const b1 = [sp.p[0] + ca * (reach * 0.48), yB - dropY * 0.58 - 0.18, sp.p[2] + sa * (reach * 0.48)];
        const b2 = [sp.p[0] + ca * (reach * 0.82), yB - dropY - 0.14, sp.p[2] + sa * (reach * 0.82)];
        addCurvedBranch(solid, [b0, b1, b2], ti === 0 ? 0.095 : 0.072, 0.028, 2, 4, 'bark', barkCol, 1.0, false);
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
        facetWeight: 0.24,
        sphereBlend: 0.68,
        skyLift: 0.16,
        yaw: a,
        pitch: droopAngle,
        droopTip: lerp(0.16, 0.08, tf),
        colFn: makePineCol(reach * 1.05, 0.94 + r() * 0.12),
      });
    }
  }

  // Seamless sculpted evergreen summit spire nested deeply inside the upper tiers (spans [H-2.20, H] — zero exposed neck!)
  const topSp = sampleSpineY(tPts, tRads, trunkTopY);
  const sumPhase = basePhase + nTiers * GOLDEN;
  addConiferTier(solid, [topSp.p[0], H - 1.52, topSp.p[2]], 1.08, 2.48, 5, {
    seed: padSeed++,
    tile: 'needles',
    uvScale: 2.0,
    crownCenter: [topSp.p[0], H - 2.30, topSp.p[2]],
    phase: sumPhase + GOLDEN,
    droop: 0.08,
    scallop: 0.15,
    facetWeight: 0.28,
    colFn: makePineCol(1.02, 1.03),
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

  // Continuous lush painterly core column of 5 vertically-ovoid overlapping flame plumes (eliminates "stacked mini-pine skirt" gaps!)
  const coreTs = [0.09, 0.26, 0.44, 0.62, 0.80];
  for (let i = 0; i < coreTs.length; i++) {
    const t = coreTs[i];
    const cBase = spineAt(t);
    const outerR = flameOuterR(t);
    const ang = ph1 + i * GOLDEN;
    const off = outerR * 0.10;
    const pC = [cBase[0] + Math.cos(ang) * off, cBase[1], cBase[2] + Math.sin(ang) * off];
    const pr = outerR * 0.84;
    const py = lerp(1.75, 1.40, t);
    addSoftPuff(solid, pC, pr, py, pr * (0.94 + r() * 0.10), {
      subdiv: 1,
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

  // 7 tall, softly-scalloped upward-sweeping feathery cypress whorls hugging the flame core for classic Tuscan texture
  const nWhorls = 7;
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

// ---------------- 3. RIVERSIDE WEEPING WILLOWS (willow0..willow3) ----------------
// 4 distinct brim-free weeping willow archetypes (100% pure 3D MATS.TS, zero flat cards, smooth LOD1 proxies):
//   variant 0 (willow0): Flowing Arches — 20 continuous crest-to-ground flowing strands over 6 shaded inner fountain arches
//   variant 1 (willow1): Drooping Cloud-Fountain — Style B+D Oak sibling with crooked limbs & cascading teardrop foliage clouds
//   variant 2 (willow2): Twin-Arch River Veil — ancient split twin-arch leaning trunk with seamless wind-combed riverside cascades
//   variant 3 (willow3): Fine-Fringe Fountain — lofty rounded storybook dome flowing into 6 scalloped arched bays & upper capelets

function makeWillowWoodCol(mossBoost = 0.20) {
  return (p) => {
    const f = clamp((p[1] + 0.45) / 4.4, 0, 1);
    const k = lerp(0.42, 0.76, f);
    const moss = clamp((1.55 - p[1]) / 1.85, 0, 1) * mossBoost;
    return [k * (0.92 - moss * 0.55), k * (0.88 + moss * 0.58), k * (0.74 - moss * 0.40), 1];
  };
}

// Seamless continuous fountain drape: traces ONE smooth parabolic arc from crown apex (rStart, yApex)
// over the rounded shoulder into a gravity-straight hanging curtain with fine organic willow-tendril tips.
// Offsets front & back sheets along exact analytic 2D curve normal (-dy, +dr) so back sheet never crosses front.
function addFountainDrape(part, cx, cz, cfg) {
  const lod = getFloraLod();
  const {
    ang, span = 0.95, rStart = 0.35, rOut = 3.10, yApex = 7.30, yHem = 1.50,
    thick = 0.24, toothDepth = 0.48, ribDepth = 0.14, dropPow = 1.55,
    inwardTail = 0.12, edgeLift = 0.85, windX = 0, windZ = 0,
    crownCenter, colFn, uvScale = 2.05, seed = 1,
  } = cfg;
  const cols = lod > 0 ? Math.max(4, Math.round((cfg.cols ?? 8) * 0.5)) : (cfg.cols ?? 8);
  const rows = lod > 0 ? Math.max(3, Math.round((cfg.rows ?? 5) * 0.6)) : (cfg.rows ?? 5);

  const r = rng(seed);
  const colDrop = [];
  for (let i = 0; i <= cols; i++) {
    const u = i / cols;
    const sideArch = Math.pow(Math.abs(u * 2 - 1), 1.65) * edgeLift;
    const isLock = (i % 2 === 1);
    const wave = Math.sin(u * Math.PI * 2.4 + seed * 0.9) * 0.24;
    colDrop.push(sideArch + wave + (isLock ? -toothDepth * (0.55 + r() * 0.65) : toothDepth * (0.15 + r() * 0.32)));
  }

  const evalCurve = (f, yHemCol) => {
    const archPhase = Math.min(1, f * 1.38);
    const rad = rStart + (rOut - rStart) * Math.pow(Math.sin(archPhase * Math.PI * 0.5), 0.88)
      - inwardTail * Math.pow(Math.max(0, (f - 0.58) / 0.42), 1.4);
    const y = yApex - (yApex - yHemCol) * Math.pow(f, dropPow);
    return [rad, y];
  };

  const evalPt = (j, i, side) => {
    const f = j / rows;
    const u = i / cols;
    const topPinch = lerp(0.55, 1.0, Math.pow(Math.sin(Math.min(1, f * 1.8) * Math.PI * 0.5), 0.6));
    const botTaper = 1.0 - 0.16 * Math.pow(f, 1.7);
    const a = ang + (u - 0.5) * span * topPinch * botTaper;
    const ca = Math.cos(a), sa = Math.sin(a);

    const yHemCol = yHem + colDrop[i];
    const [rad0, y0] = evalCurve(f, yHemCol);

    const eps = 0.015;
    const [rA, yA] = evalCurve(Math.max(0, f - eps), yHemCol);
    const [rB, yB] = evalCurve(Math.min(1, f + eps), yHemCol);
    const dr = rB - rA, dy = yB - yA;
    const nLen = Math.hypot(dr, dy) || 1;
    const nr = -dy / nLen;
    const ny = dr / nLen;

    const rib = ((i % 2 === 1) ? 1.0 : -0.55) * ribDepth * Math.sin(f * Math.PI * 0.92) * Math.sin(u * Math.PI);
    const edgeMask = Math.pow(Math.sin(u * Math.PI), 0.55) * Math.sin(f * Math.PI);
    const halfT = thick * 0.5 * edgeMask;

    const wK = Math.pow(Math.max(0, (f - 0.25) / 0.75), 1.5);
    const radFinal = rad0 + (rib + side * halfT) * nr;
    const yFinal = y0 + (rib * 0.25 + side * halfT) * ny;
    return [cx + ca * radFinal + windX * wK, yFinal, cz + sa * radFinal + windZ * wK];
  };

  const P = [], F = [], fAlong = [], isBack = [], uNorm = [], vArc = [];
  const stride = cols + 1;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const pt = evalPt(j, i, +1);
      P.push(pt);
      fAlong.push(j / rows); isBack.push(false); uNorm.push(i / cols);
      if (j === 0) {
        vArc.push(0);
      } else {
        const prev = P[(j - 1) * stride + i];
        vArc.push(vArc[(j - 1) * stride + i] + Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]));
      }
    }
  }
  const backStart = P.length;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const pt = evalPt(j, i, -1);
      P.push(pt);
      fAlong.push(j / rows); isBack.push(true); uNorm.push(i / cols);
      if (j === 0) {
        vArc.push(0);
      } else {
        const prev = P[backStart + (j - 1) * stride + i];
        vArc.push(vArc[backStart + (j - 1) * stride + i] + Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]));
      }
    }
  }

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * stride + i, b = a + 1, c = a + stride, d = c + 1;
      F.push([a, b, d], [a, d, c]);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = backStart + j * stride + i, b = a + 1, c = a + stride, d = c + 1;
      F.push([a, d, b], [a, c, d]);
    }
  }

  const N = P.map(() => [0, 0, 0]);
  for (const [a, b, c] of F) {
    const fn = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    for (const k of [a, b, c]) { N[k][0] += fn[0]; N[k][1] += fn[1]; N[k][2] += fn[2]; }
  }
  const tl = tileOf('canopy');
  const base = part.nv;
  for (let k = 0; k < P.length; k++) {
    const p = P[k];
    const sn = norm(N[k]);
    const rad = norm(sub(p, crownCenter));
    const nS = isBack[k]
      ? norm([sn[0] * 0.45 + rad[0] * 0.35, sn[1] * 0.32 + 0.14, sn[2] * 0.45 + rad[2] * 0.35])
      : norm([sn[0] * 0.50 + rad[0] * 0.50, sn[1] * 0.50 + rad[1] * 0.50 + 0.16, sn[2] * 0.50 + rad[2] * 0.50]);
    const uCoord = (uNorm[k] * span * rOut * 0.85) / uvScale + (seed % 7) * 0.13;
    const vCoord = -vArc[k] / uvScale;
    part.vert(p, nS, [uCoord, vCoord], colFn(p, nS, fAlong[k], isBack[k]), tl);
  }
  for (const [a, b, c] of F) part.tri(base + a, base + b, base + c);
}

// Crest-to-ground continuous flowing willow strand (zero overhanging rim)
function addFountainStrand(part, cx, cz, cfg) {
  const lod = getFloraLod();
  const {
    ang, rStart = 0.55, rOut = 3.05, yApex = 7.15, yEnd = 1.20,
    halfW = 0.28, halfD = 0.14, dropPow = 1.65,
    windX = 0, windZ = 0, crownCenter, colFn, uvScale = 2.0, seed = 1,
  } = cfg;
  const steps = lod > 0 ? 3 : (cfg.steps ?? 6);

  const ca = Math.cos(ang), sa = Math.sin(ang);
  const T = [-sa, 0, ca];
  const spine = [];
  for (let j = 0; j <= steps; j++) {
    const f = j / steps;
    const archPhase = Math.min(1, f * 1.48);
    const rad = rStart + (rOut - rStart) * Math.pow(Math.sin(archPhase * Math.PI * 0.5), 0.78)
      - 0.10 * Math.pow(Math.max(0, (f - 0.55) / 0.45), 1.4);
    const y = yApex - (yApex - yEnd) * Math.pow(f, dropPow);
    const wK = Math.pow(Math.max(0, (f - 0.22) / 0.78), 1.5);
    spine.push([cx + ca * rad + windX * wK, y, cz + sa * rad + windZ * wK]);
  }

  const dirs = [], nouts = [];
  for (let j = 0; j <= steps; j++) {
    const prev = spine[Math.max(0, j - 1)];
    const next = spine[Math.min(steps, j + 1)];
    const d = norm(sub(next, prev));
    dirs.push(d);
    const no = cross(T, d);
    const l = Math.hypot(no[0], no[1], no[2]);
    nouts.push(l > 1e-4 ? [no[0] / l, no[1] / l, no[2] / l] : [ca, 0, sa]);
  }

  const spineS = [0];
  for (let j = 1; j <= steps; j++) {
    const a = spine[j - 1], b = spine[j];
    spineS.push(spineS[j - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }

  const segs = 4;
  const P = [], F = [], fAlong = [], isBack = [], sAlong = [];
  const d0 = dirs[0];
  P.push([spine[0][0] - d0[0] * 0.08, spine[0][1] - d0[1] * 0.08, spine[0][2] - d0[2] * 0.08]);
  fAlong.push(0); isBack.push(false); sAlong.push(-0.08);

  for (let j = 0; j < steps; j++) {
    const f = j / steps;
    const c = spine[j];
    const no = nouts[j];
    const topRamp = f < 0.22 ? lerp(0.58, 1.0, Math.sin((f / 0.22) * Math.PI * 0.5)) : 1.0;
    const swell = 1.0 + 0.14 * Math.sin(f * Math.PI);
    const tail = f > 0.60 ? lerp(1.0, 0.24, Math.pow((f - 0.60) / 0.40, 1.2)) : 1.0;
    const w = Math.max(0.03, halfW * topRamp * swell * tail);
    const d = Math.max(0.025, halfD * swell * tail);
    const offs = [[w, 0, false], [0, d * 1.12, false], [-w, 0, false], [0, -d * 0.85, true]];
    for (const [to, ro, bk] of offs) {
      P.push([c[0] + T[0] * to + no[0] * ro, c[1] + T[1] * to + no[1] * ro, c[2] + T[2] * to + no[2] * ro]);
      fAlong.push(f); isBack.push(bk); sAlong.push(spineS[j]);
    }
  }
  const botIdx = P.length;
  P.push([spine[steps][0], spine[steps][1], spine[steps][2]]);
  fAlong.push(1); isBack.push(false); sAlong.push(spineS[steps]);

  for (let s = 0; s < segs; s++) F.push([0, 1 + s, 1 + (s + 1) % segs]);
  for (let j = 0; j < steps - 1; j++) {
    const r0 = 1 + j * segs, r1 = r0 + segs;
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs;
      F.push([r0 + s, r1 + s, r1 + s2], [r0 + s, r1 + s2, r0 + s2]);
    }
  }
  const last = 1 + (steps - 1) * segs;
  for (let s = 0; s < segs; s++) F.push([botIdx, last + (s + 1) % segs, last + s]);

  const N = P.map(() => [0, 0, 0]);
  for (const [a, b, c] of F) {
    const fn = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    for (const k of [a, b, c]) { N[k][0] += fn[0]; N[k][1] += fn[1]; N[k][2] += fn[2]; }
  }
  const tl = tileOf('canopy');
  const base = part.nv;
  for (let k = 0; k < P.length; k++) {
    const p = P[k];
    const sn = norm(N[k]);
    const rad = norm(sub(p, crownCenter));
    const nS = norm([sn[0] * 0.45 + rad[0] * 0.55, sn[1] * 0.45 + rad[1] * 0.55 + 0.16, sn[2] * 0.45 + rad[2] * 0.55]);
    const uCoord = (p[0] * T[0] + p[2] * T[2]) / uvScale + (seed % 5) * 0.17;
    const vCoord = -sAlong[k] / uvScale;
    part.vert(p, nS, [uCoord, vCoord], colFn(p, nS, fAlong[k], isBack[k]), tl);
  }
  for (const [a, b, c] of F) part.tri(base + a, base + b, base + c);
}

// Sculpted drooping teardrop foliage cloud (rounded top smoothly tapering into a fluted weeping cluster — zero flat bottom!)
function addDroopCloud(part, center, rx, ryTop, ryBot, rz, cfg) {
  const lod = getFloraLod();
  const {
    seed = 1, amp = 0.18, ribAmp = 0.12, botPinch = 0.56,
    leanX = 0, leanZ = 0, crownCenter, colFn, uvScale = 2.05,
  } = cfg;
  const subdiv = lod > 0 ? 0 : (cfg.subdiv ?? 1);
  const r = rng(seed);
  const ico = icosphere(subdiv);
  const ph1 = r() * 6.28, ph2 = r() * 6.28;
  const P = ico.V.map((v) => {
    const ang = Math.atan2(v[2], v[0]);
    const bump = 1 + amp * (0.55 * Math.sin(v[0] * 3.1 + v[2] * 2.7 + ph1) + 0.45 * Math.cos(v[1] * 3.5 + ph2));
    const isBot = v[1] < 0;
    const botK = isBot ? -v[1] : 0;
    const pinch = isBot ? lerp(1.0, botPinch, Math.pow(botK, 1.15)) : 1.0;
    const rib = isBot ? (1 + ribAmp * Math.sin(ang * 5 + ph1) * Math.sin(botK * Math.PI)) : 1.0;
    const yScaled = isBot ? v[1] * ryBot : v[1] * ryTop;
    return [
      center[0] + v[0] * rx * bump * pinch * rib + leanX * botK * botK,
      center[1] + yScaled * bump,
      center[2] + v[2] * rz * bump * pinch * rib + leanZ * botK * botK,
    ];
  });

  const N = P.map(() => [0, 0, 0]);
  for (const [a, b, c] of ico.F) {
    const fn = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    for (const k of [a, b, c]) { N[k][0] += fn[0]; N[k][1] += fn[1]; N[k][2] += fn[2]; }
  }
  const Ns = P.map((p, k) => {
    const sn = norm(N[k]);
    const rad = norm(sub(p, crownCenter));
    return norm([sn[0] * 0.35 + rad[0] * 0.65, sn[1] * 0.35 + rad[1] * 0.65 + 0.16, sn[2] * 0.35 + rad[2] * 0.65]);
  });
  // Dominant-axis triplanar UVs with axis-keyed vertex sharing (zero atan2 wrap seam or pole pinching!)
  const tl = tileOf('canopy');
  const vMap = new Int32Array(P.length * 3).fill(-1);
  const uvOff = (seed % 7) * 0.17;
  for (const [a, b, c] of ico.F) {
    const fnRaw = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    const ax = Math.abs(fnRaw[0]), ay = Math.abs(fnRaw[1]), az = Math.abs(fnRaw[2]);
    const axis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    const triIdx = [];
    for (const k of [a, b, c]) {
      const slot = k * 3 + axis;
      let vi = vMap[slot];
      if (vi < 0) {
        const p = P[k];
        const nS = Ns[k];
        const uv = axis === 0 ? [p[2] / uvScale + uvOff, p[1] / uvScale]
          : axis === 1 ? [p[0] / uvScale + uvOff, p[2] / uvScale + uvOff]
          : [p[0] / uvScale + uvOff, p[1] / uvScale];
        vi = part.vert(p, nS, uv, colFn(p, nS), tl);
        vMap[slot] = vi;
      }
      triIdx.push(vi);
    }
    part.tri(triIdx[0], triIdx[1], triIdx[2]);
  }
}

// Variant 0: Flowing Arches (20 crest-to-ground strands over 6 shaded inner fountain arches)
function buildWillowArches(seed) {
  const r = rng(seed);
  const lod = getFloraLod();
  const solid = new Part();
  const leanA = 0.55;
  const lx = Math.cos(leanA) * 0.48, lz = Math.sin(leanA) * 0.48;
  const woodCol = makeWillowWoodCol(0.20);

  const tPts = sampleCurve([[0, -0.45, 0], [lx * 0.3, 1.08, lz * 0.3], [lx * 0.72, 2.25, lz * 0.72], [lx, 3.25, lz]], 7);
  const tRads = tPts.map((_, i) => lerp(0.55, 0.31, i / 7) + (i / 7 < 0.25 ? (0.25 - i / 7) * 0.78 : 0));
  addTube(solid, tPts, tRads, 7, 'bark', woodCol, 1.3, true, false, rootFlute(5, 0.8, 0.30));
  if (lod === 0) addRoots(solid, 5, 0.24, 0.062, 1.32, 0.55, -0.45, 'bark', woodCol, seed + 11);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35 + (r() - 0.5) * 0.14;
    const ca = Math.cos(a), sa = Math.sin(a);
    const base = tPts[i % 2 === 0 ? 5 : 7];
    const L = 2.05 + r() * 0.25;
    addCurvedBranch(solid, [
      base,
      [base[0] + ca * L * 0.45, base[1] + 1.48, base[2] + sa * L * 0.45],
      [base[0] + ca * L, base[1] + 2.20 + r() * 0.18, base[2] + sa * L],
    ], 0.21, 0.052, 4, 5, 'bark', woodCol, 1.15, true);
  }

  const crownC = [lx, 5.2, lz];
  const crownCol = (p, n) => palette3(p, crownC, 1.0, 8.2, 4.5, WIL_BOT, WIL_MID, WIL_TOP, lerp(0.84, 1.06, clamp(n[1] * 0.5 + 0.5, 0, 1)));
  const strandCol = (inner) => (p, n, f, back) => {
    const shade = back ? 0.66 : (inner ? 0.64 : 1.0);
    const tipLift = inner ? 0.90 : lerp(0.96, 1.16, f);
    const pEval = [p[0], lerp(p[1], p[1] + 2.4, f * 0.72), p[2]];
    return palette3(pEval, crownC, 1.0, 8.2, 4.5, WIL_BOT, WIL_MID, WIL_TOP, shade * tipLift);
  };

  addDroopCloud(solid, [lx, 6.62, lz], 1.72, 1.02, 1.55, 1.68, {
    subdiv: 1, seed: seed + 29, amp: 0.16, ribAmp: 0.10, botPinch: 0.62, crownCenter: crownC, colFn: crownCol,
  });

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.25;
    const isFront = Math.abs(Math.atan2(Math.sin(a - 1.50), Math.cos(a - 1.50))) < 0.55;
    addFountainDrape(solid, lx, lz, {
      ang: a, span: 1.02, rStart: 0.28, rOut: 2.55 + (i % 2) * 0.20,
      yApex: 7.35, yHem: isFront ? 3.55 : 2.15 + (i % 2) * 0.45,
      cols: 6, rows: 4, thick: 0.22, toothDepth: 0.42, ribDepth: 0.12, dropPow: 1.60, edgeLift: 0.75,
      crownCenter: crownC, colFn: strandCol(true), seed: seed + 120 + i * 17,
    });
  }

  const nStrands = lod > 0 ? 10 : 20;
  for (let i = 0; i < nStrands; i++) {
    const a = (i / nStrands) * Math.PI * 2 + (r() - 0.5) * 0.08;
    const wA = Math.abs(Math.atan2(Math.sin(a - 1.50), Math.cos(a - 1.50)));
    const wB = Math.abs(Math.atan2(Math.sin(a - 4.62), Math.cos(a - 4.62)));
    const isArch = wA < 0.36 || wB < 0.36;
    const rOut = 2.85 + (i % 3) * 0.24 + r() * 0.22;
    const yApex = 7.45 - (i % 3) * 0.22 + (r() - 0.5) * 0.20;
    const yEnd = isArch ? 2.85 + r() * 0.55 : 0.70 + r() * 1.15;
    addFountainStrand(solid, lx, lz, {
      ang: a, rStart: 0.45 + (i % 2) * 0.35, rOut, yApex, yEnd,
      halfW: (lod > 0 ? 0.46 : 0.30) + r() * 0.08, halfD: 0.15 + r() * 0.03, steps: 6, dropPow: 1.68,
      windX: 0.16, windZ: 0.04, crownCenter: crownC, colFn: strandCol(false), seed: seed + 300 + i * 19,
    });
  }

  return { solid: solid.toGeometry(), cards: null };
}

// Variant 1: Drooping Cloud-Fountain (Style B+D Oak sibling — exposed limbs & cascading teardrop clouds)
function buildWillowCloudFountain(seed) {
  const lod = getFloraLod();
  const solid = new Part();
  const leanA = -0.45;
  const lx = Math.cos(leanA) * 0.52, lz = Math.sin(leanA) * 0.52;
  const woodCol = makeWillowWoodCol(0.18);

  const tPts = sampleCurve([[0, -0.45, 0], [lx * 0.26, 1.15, lz * 0.26], [lx * 0.66, 2.40, lz * 0.66], [lx, 3.65, lz]], 7);
  const tRads = tPts.map((_, i) => lerp(0.55, 0.28, i / 7) + (i / 7 < 0.24 ? (0.24 - i / 7) * 0.78 : 0));
  addTube(solid, tPts, tRads, 7, 'bark', woodCol, 1.28, true, false, rootFlute(5, 1.4, 0.32));
  if (lod === 0) addRoots(solid, 5, 0.24, 0.065, 1.34, 0.56, -0.45, 'bark', woodCol, seed + 23);

  const crownC = [lx, 5.2, lz];
  const cloudCol = (shade = 1.0) => (p, n) => palette3(p, crownC, 1.0, 8.4, 4.8, WIL_BOT, WIL_MID, WIL_TOP, shade * lerp(0.84, 1.08, clamp(n[1] * 0.5 + 0.5, 0, 1)));

  const boughs = [
    { a: 4.95, yIdx: 7, L: 1.25, h: 2.35, r0: 1.95, topH: 1.20, botH: 1.65, drops: 1, dropLen: 1.2 },
    { a: 0.08, yIdx: 5, L: 2.95, h: 1.75, r0: 1.58, topH: 1.02, botH: 1.48, drops: 3, dropLen: 2.75 },
    { a: 1.32, yIdx: 6, L: 2.65, h: 2.05, r0: 1.52, topH: 0.98, botH: 1.42, drops: 2, dropLen: 2.15 },
    { a: 2.55, yIdx: 6, L: 3.05, h: 1.85, r0: 1.62, topH: 1.05, botH: 1.52, drops: 3, dropLen: 2.85 },
    { a: 3.72, yIdx: 5, L: 2.60, h: 1.60, r0: 1.48, topH: 0.96, botH: 1.38, drops: 2, dropLen: 2.25 },
    { a: 5.38, yIdx: 7, L: 2.45, h: 2.05, r0: 1.50, topH: 0.98, botH: 1.42, drops: 2, dropLen: 2.10 },
  ];

  for (let i = 0; i < boughs.length; i++) {
    const sp = boughs[i];
    const ca = Math.cos(sp.a), sa = Math.sin(sp.a);
    const T = [-sa, 0, ca];
    const base = tPts[sp.yIdx];
    const p1 = [base[0] + ca * sp.L * 0.42, base[1] + sp.h * 0.78, base[2] + sa * sp.L * 0.42];
    const p2 = [base[0] + ca * sp.L * 0.86, base[1] + sp.h * 1.02, base[2] + sa * sp.L * 0.86];
    const p3 = [base[0] + ca * sp.L, base[1] + sp.h * 0.82, base[2] + sa * sp.L];
    addCurvedBranch(solid, [base, p1, p2, p3], i === 0 ? 0.22 : 0.19, 0.050, 4, 5, 'bark', woodCol, 1.15, true);

    const pc = [lerp(p2[0], p3[0], 0.22), p2[1] + 0.15, lerp(p2[2], p3[2], 0.22)];
    addDroopCloud(solid, pc, sp.r0, sp.topH, sp.botH, sp.r0 * 0.94, {
      subdiv: 1, seed: seed + 100 + i * 23, amp: 0.18, ribAmp: 0.14, botPinch: 0.56,
      crownCenter: crownC, colFn: cloudCol(1.0),
    });

    if (i > 0) {
      const offsets = sp.drops === 3
        ? [{ dt: 0.0, dr: 0.58, dy: -1.15, s: 0.68, stretch: 1.55 },
           { dt: -0.68, dr: 0.42, dy: -0.95, s: 0.58, stretch: 1.48 },
           { dt: 0.68, dr: 0.42, dy: -1.05, s: 0.56, stretch: 1.52 }]
        : [{ dt: -0.45, dr: 0.50, dy: -1.00, s: 0.64, stretch: 1.52 },
           { dt: 0.48, dr: 0.46, dy: -1.10, s: 0.60, stretch: 1.50 }];

      for (let k = 0; k < offsets.length; k++) {
        if (lod > 0 && k > 1) continue;
        const o = offsets[k];
        const cx1 = pc[0] + ca * (sp.r0 * o.dr) + T[0] * (sp.r0 * o.dt);
        const cz1 = pc[2] + sa * (sp.r0 * o.dr) + T[2] * (sp.r0 * o.dt);
        const cy1 = pc[1] + o.dy;
        addDroopCloud(solid, [cx1, cy1, cz1], sp.r0 * o.s * 0.72, 0.75, sp.r0 * o.s * o.stretch, sp.r0 * o.s * 0.68, {
          subdiv: 1, seed: seed + 280 + i * 31 + k * 13, amp: 0.18, ribAmp: 0.16, botPinch: 0.36,
          crownCenter: crownC, colFn: cloudCol(k === 0 ? 1.04 : 0.94),
        });
      }
      const cx2 = pc[0] + ca * (sp.r0 * 0.64);
      const cz2 = pc[2] + sa * (sp.r0 * 0.64);
      const cy2 = pc[1] - sp.dropLen * (sp.drops === 3 ? 0.84 : 0.72);
      addDroopCloud(solid, [cx2, cy2, cz2], sp.drops === 3 ? 0.54 : 0.46, 0.68, sp.drops === 3 ? 1.75 : 1.45, sp.drops === 3 ? 0.52 : 0.44, {
        subdiv: 1, seed: seed + 520 + i * 19, amp: 0.18, ribAmp: 0.18, botPinch: 0.22,
        crownCenter: crownC, colFn: cloudCol(1.06),
      });
    }
  }

  return { solid: solid.toGeometry(), cards: null };
}

// Variant 2: Twin-Arch River Veil (gnarled low-split twin trunk leaning out over water with wind-combed cascades)
function buildWillowTwinArch(seed) {
  const lod = getFloraLod();
  const solid = new Part();
  const woodCol = makeWillowWoodCol(0.24);

  const basePts = sampleCurve([[0, -0.45, 0], [0.10, 0.45, 0.05], [0.18, 1.38, 0.08]], 4);
  addTube(solid, basePts, [0.78, 0.66, 0.56, 0.50, 0.46], 7, 'bark', woodCol, 1.3, true, false, rootFlute(6, 0.4, 0.34));
  if (lod === 0) addRoots(solid, 6, 0.27, 0.068, 1.54, 0.68, -0.45, 'bark', woodCol, seed + 5);

  const tr1 = sampleCurve([
    [0.14, 1.15, 0.06],
    [-0.50, 2.65, 0.30],
    [-1.10, 4.30, 0.48],
    [-0.95, 5.75, 0.36],
  ], 6);
  addTube(solid, tr1, tr1.map((_, i) => lerp(0.37, 0.17, i / 6)), 6, 'bark', woodCol, 1.25, true, true);

  const tr2 = sampleCurve([
    [0.22, 1.15, 0.08],
    [1.22, 2.26, -0.22],
    [2.28, 3.45, -0.44],
    [2.75, 4.35, -0.46],
  ], 6);
  addTube(solid, tr2, tr2.map((_, i) => lerp(0.35, 0.15, i / 6)), 6, 'bark', woodCol, 1.25, true, true);

  const addBough = (orig, a, L, h, rad0) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    addCurvedBranch(solid, [
      orig,
      [orig[0] + ca * L * 0.46, orig[1] + h * 0.78, orig[2] + sa * L * 0.46],
      [orig[0] + ca * L, orig[1] + h, orig[2] + sa * L],
    ], rad0, 0.052, 4, 5, 'bark', woodCol, 1.15, true);
  };
  addBough(tr1[4], 2.35, 1.55, 1.38, 0.17);
  addBough(tr1[5], 3.45, 1.55, 1.25, 0.16);
  addBough(tr1[6], 0.85, 1.45, 1.12, 0.15);
  addBough(tr2[4], -0.35, 1.55, 1.15, 0.16);
  addBough(tr2[5], 0.70, 1.45, 1.05, 0.15);
  addBough(tr2[6], -1.40, 1.42, 1.00, 0.14);

  const crownC = [0.65, 5.2, -0.05];
  const coreCol = (p, n) => palette3(p, crownC, 0.9, 8.6, 5.4, WIL_BOT, WIL_MID, WIL_TOP, lerp(0.84, 1.06, clamp(n[1] * 0.5 + 0.5, 0, 1)));
  const drapeCol = (inner) => (p, n, f, back) => {
    const shade = back ? 0.68 : (inner ? 0.76 : 1.0);
    const pEval = [p[0], lerp(p[1], p[1] + 2.5, f * 0.74), p[2]];
    return palette3(pEval, crownC, 0.9, 8.6, 5.4, WIL_BOT, WIL_MID, WIL_TOP, shade * lerp(0.95, 1.18, f));
  };

  addDroopCloud(solid, [-1.00, 6.45, 0.36], 1.75, 1.15, 1.30, 1.65, {
    subdiv: 1, seed: seed + 41, amp: 0.16, ribAmp: 0.10, botPinch: 0.62, crownCenter: crownC, colFn: coreCol,
  });
  addDroopCloud(solid, [2.50, 4.95, -0.44], 1.60, 1.02, 1.18, 1.52, {
    subdiv: 1, seed: seed + 59, amp: 0.16, ribAmp: 0.10, botPinch: 0.62, crownCenter: crownC, colFn: coreCol,
  });

  const windX = 0.55, windZ = 0.14;
  const archDrapes = [
    { cx: -1.00, cz: 0.36, a: 2.35, span: 1.18, rOut: 2.55, yApex: 7.70, yHem: 1.65 },
    { cx: -1.00, cz: 0.36, a: 3.45, span: 1.22, rOut: 2.65, yApex: 7.65, yHem: 1.45 },
    { cx: -1.00, cz: 0.36, a: 4.55, span: 1.15, rOut: 2.48, yApex: 7.60, yHem: 2.15 },
    { cx: -1.00, cz: 0.36, a: 5.75, span: 1.15, rOut: 2.40, yApex: 7.55, yHem: 3.15 },
    { cx: -1.00, cz: 0.36, a: 1.20, span: 0.95, rOut: 2.35, yApex: 7.60, yHem: 3.55 },
    { cx: 2.50,  cz: -0.44, a: -0.15, span: 1.25, rOut: 2.52, yApex: 6.10, yHem: 0.80 },
    { cx: 2.50,  cz: -0.44, a: 0.92,  span: 1.12, rOut: 2.38, yApex: 6.05, yHem: 1.25 },
    { cx: 2.50,  cz: -0.44, a: -1.25, span: 1.18, rOut: 2.42, yApex: 6.02, yHem: 1.15 },
    { cx: 2.50,  cz: -0.44, a: -2.35, span: 1.10, rOut: 2.28, yApex: 5.98, yHem: 2.25 },
  ];
  for (let i = 0; i < archDrapes.length; i++) {
    const d = archDrapes[i];
    addFountainDrape(solid, d.cx, d.cz, {
      ang: d.a, span: d.span, rStart: 0.22, rOut: d.rOut,
      yApex: d.yApex, yHem: d.yHem,
      cols: 6, rows: 5, thick: 0.22, toothDepth: 0.50, ribDepth: 0.14, dropPow: 1.62, edgeLift: 0.78,
      windX: windX * 0.85, windZ: windZ * 0.85,
      crownCenter: crownC, colFn: drapeCol(false), seed: seed + 300 + i * 19,
    });
  }

  if (lod === 0) {
    const whips = [
      [-1.00, 0.36, 2.85, 2.75, 7.55, 1.05],
      [-1.00, 0.36, 3.85, 2.70, 7.50, 1.35],
      [-1.00, 0.36, 1.95, 2.60, 7.55, 1.85],
      [2.50, -0.44, 0.25, 2.68, 5.95, 0.55],
      [2.50, -0.44, 1.25, 2.52, 5.95, 1.05],
      [2.50, -0.44, -0.75, 2.60, 5.95, 0.75],
      [2.50, -0.44, -1.75, 2.50, 5.90, 1.45],
      [-1.00, 0.36, 4.95, 2.55, 7.45, 2.05],
    ];
    for (let i = 0; i < whips.length; i++) {
      const [cx, cz, a, rOut, yApex, yEnd] = whips[i];
      addFountainStrand(solid, cx, cz, {
        ang: a, rStart: 0.45, rOut, yApex, yEnd,
        halfW: 0.24, halfD: 0.12, steps: 5, dropPow: 1.65,
        windX: windX * 1.25, windZ: windZ * 1.25,
        crownCenter: crownC, colFn: drapeCol(false), seed: seed + 600 + i * 23,
      });
    }
  }

  return { solid: solid.toGeometry(), cards: null };
}

// Variant 3: Fine-Fringe Fountain (tall graceful storybook weeping dome with open trunk bays & layered capelets)
function buildWillowFineFountain(seed) {
  const lod = getFloraLod();
  const solid = new Part();
  const leanA = 0.42;
  const lx = Math.cos(leanA) * 0.44, lz = Math.sin(leanA) * 0.44;
  const woodCol = makeWillowWoodCol(0.20);

  const tPts = sampleCurve([[0, -0.45, 0], [lx * 0.24, 1.22, lz * 0.24], [lx * 0.68, 2.50, lz * 0.68], [lx, 3.70, lz]], 7);
  const tRads = tPts.map((_, i) => lerp(0.56, 0.30, i / 7) + (i / 7 < 0.24 ? (0.24 - i / 7) * 0.80 : 0));
  addTube(solid, tPts, tRads, 7, 'bark', woodCol, 1.3, true, false, rootFlute(5, 1.1, 0.32));
  if (lod === 0) addRoots(solid, 5, 0.25, 0.064, 1.38, 0.58, -0.45, 'bark', woodCol, seed + 17);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.50;
    const ca = Math.cos(a), sa = Math.sin(a);
    const base = tPts[i % 2 === 0 ? 5 : 7];
    const L = 2.45;
    addCurvedBranch(solid, [
      base,
      [base[0] + ca * L * 0.46, base[1] + 1.55, base[2] + sa * L * 0.46],
      [base[0] + ca * L, base[1] + 2.25, base[2] + sa * L],
    ], 0.21, 0.055, 4, 5, 'bark', woodCol, 1.15, true);
  }

  const crownC = [lx, 5.2, lz];
  const crownCol = (p, n) => palette3(p, crownC, 1.0, 8.4, 5.0, WIL_BOT, WIL_MID, WIL_TOP, lerp(0.84, 1.07, clamp(n[1] * 0.5 + 0.5, 0, 1)));
  const curtainCol = (tier) => (p, n, f, back) => {
    const shade = back ? 0.68 : (tier === 0 ? 0.96 : 1.06);
    const tipLift = back ? 0.92 : lerp(0.95, 1.17, f);
    const pEval = [p[0], lerp(p[1], p[1] + 2.5, f * 0.72), p[2]];
    return palette3(pEval, crownC, 1.0, 8.4, 5.0, WIL_BOT, WIL_MID, WIL_TOP, shade * tipLift);
  };

  addDroopCloud(solid, [lx, 7.05, lz], 2.08, 1.28, 1.35, 2.02, {
    subdiv: 1, seed: seed + 41, amp: 0.16, ribAmp: 0.08, botPinch: 0.65, crownCenter: crownC, colFn: crownCol,
  });

  const bays = [
    { a: 0.15, span: 1.08, rOut: 3.45, yApex: 7.82, yHem: 1.05 },
    { a: 1.48, span: 0.82, rOut: 3.18, yApex: 7.78, yHem: 3.45 },
    { a: 2.68, span: 1.12, rOut: 3.50, yApex: 7.82, yHem: 0.95 },
    { a: 3.80, span: 1.05, rOut: 3.38, yApex: 7.78, yHem: 1.30 },
    { a: 4.78, span: 0.80, rOut: 3.15, yApex: 7.75, yHem: 3.25 },
    { a: 5.52, span: 0.98, rOut: 3.32, yApex: 7.80, yHem: 1.40 },
  ];
  for (let i = 0; i < bays.length; i++) {
    const b = bays[i];
    addFountainDrape(solid, lx, lz, {
      ang: b.a, span: b.span, rStart: 0.24, rOut: b.rOut,
      yApex: b.yApex, yHem: b.yHem,
      cols: 8, rows: 5, thick: 0.24, toothDepth: 0.44, ribDepth: 0.16, dropPow: 1.44, edgeLift: 0.92,
      crownCenter: crownC, colFn: curtainCol(0), seed: seed + 310 + i * 19,
    });
  }

  if (lod === 0) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.65;
      addFountainDrape(solid, lx, lz, {
        ang: a, span: 1.02, rStart: 0.24, rOut: 3.22,
        yApex: 7.82, yHem: 3.45 + (i % 2) * 0.45,
        cols: 6, rows: 4, thick: 0.20, toothDepth: 0.36, ribDepth: 0.13, dropPow: 1.48, edgeLift: 0.72,
        crownCenter: crownC, colFn: curtainCol(1), seed: seed + 510 + i * 23,
      });
    }
  }

  return { solid: solid.toGeometry(), cards: null };
}

export function buildWillow(seed, variant = 0) {
  const v = ((variant | 0) % 4 + 4) % 4;
  if (v === 1) return buildWillowCloudFountain(seed);
  if (v === 2) return buildWillowTwinArch(seed);
  if (v === 3) return buildWillowFineFountain(seed);
  return buildWillowArches(seed);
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
  const lod = getFloraLod();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 6.283 + (r() - 0.5) * 0.44;
    const ca = Math.cos(a), sa = Math.sin(a);
    const reach = 1.25 + r() * 0.28;
    const kneeH = 0.40 + r() * 0.16;
    if (lod === 0) {
      addCurvedBranch(solid, [
        [ca * 0.22, 0.68, sa * 0.22],
        [ca * (reach * 0.48), kneeH, sa * (reach * 0.48)],
        [ca * (reach * 0.82), 0.06, sa * (reach * 0.82)],
        [ca * reach, -0.45, sa * reach],
      ], 0.20, 0.046, 3, 4, 'bark', barkCol, 1.0, false);
    }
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
      if (lod === 0 || (!mossy && j === 0)) addCurvedBranch(solid, [origin, q1, q2], 0.068, 0.015, 2, 4, 'bark', barkCol, 0.9, false);
    }

    // Extra jagged bare thorn-spur on the stark haunted hag variant (!mossy)
    if (!mossy) {
      const origin = bPts[4];
      const sa = a - twist * 1.2 + (r() - 0.5) * 0.4;
      const sl = 0.58 + r() * 0.38;
      const s1 = [origin[0] + Math.cos(sa) * sl * 0.5, origin[1] + 0.16, origin[2] + Math.sin(sa) * sl * 0.5];
      const s2 = [origin[0] + Math.cos(sa) * sl, Math.min(targetH, origin[1] + 0.48), origin[2] + Math.sin(sa) * sl];
      if (lod === 0) addCurvedBranch(solid, [origin, s1, s2], 0.036, 0.012, 2, 4, 'bark', barkCol, 0.85, false);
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
    if (lod === 0) {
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
          subdiv: 0,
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
      if (lod === 0) for (let d = 0; d < 2; d++) {
        const sgn = d === 0 ? 1 : -1;
        const along = d === 0 ? 0.78 : 0.18;
        const sr = (d === 0 ? 0.36 : 0.30) + r() * 0.08;
        const sry = sr * (0.68 + r() * 0.12);
        addTierPad(solid, [
          lerp(forkP[0], outerP[0], along) + perpX * sgn * 0.24 + lx * (windPush * 1.15),
          lerp(forkP[1], outerP[1], along) + (d === 0 ? 0.10 : -0.04),
          lerp(forkP[2], outerP[2], along) + perpZ * sgn * 0.24 + lz * (windPush * 1.15),
        ], sr, sry, sr * 0.92, {
          subdiv: 0,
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
    if (lod === 0) for (let i = 0; i < 3; i++) {
      const tp = tPts[2 + i * 3];
      addSoftPuff(solid, [tp[0] + px * (i % 2 === 0 ? 0.12 : -0.10), tp[1] + 0.05, tp[2] + pz * (i % 2 === 0 ? 0.12 : -0.10)], 0.24 + r() * 0.08, 0.14 + r() * 0.05, 0.22 + r() * 0.07, {
        subdiv: 0,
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
