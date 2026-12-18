// Procedural trees and shrubbery for Blightwick.
// Rebuilt species (oak, birch, autumn, orchard, pine, cypress, willow, gnarled, bush, berry, gorse, heather, hedgerow, mosslog)
// use pure 3D Style B (Tiered Boughs) + Style D (Painterly Soft-Normal) solid geometry on MATS.TS with zero flat cutout cards.
// Untouched species preserved verbatim: dead (from models/trees.bin), bramble, ferncluster, cattail, and wildflowers (world.js).
import { rng, clamp, lerp } from './core.js';
import { Part, tileOf, add, cross, norm, addTube, addOcta, addCard, vShade, setFloraLod, getFloraLod } from './flora_lib.js';
import { buildOak, buildBirch, buildAutumn, buildOrchard } from './flora_broadleaf.js';
import { buildPine, buildCypress, buildWillow, buildGnarled } from './flora_conifer.js';
import { buildBush, buildBerry, buildGorse, buildHeather, buildHedgerow, buildMossLog } from './flora_shrubs.js';

// ---------------- UNTOUCHED SHRUBBERY (preserved verbatim: bramble, ferncluster, cattail) ----------------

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
      const bp = add(pts[2], [0, 0.05, 0]);
      addOcta(solid, bp, 0.045, 0.055, 0.045, 'white', [0.16, 0.10, 0.22, 1]);
      addOcta(solid, add(pts[1], [sx * 0.08, 0.04, sz * 0.08]), 0.04, 0.048, 0.04, 'white', [0.18, 0.11, 0.24, 1]);
    }
  }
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
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 6.283 + (r() - 0.5) * 0.35;
    addFrond(a, 0.72 + r() * 0.25, 0.42 + r() * 0.22, 0.16 + r() * 0.14, 0.44 + r() * 0.14, [0.80 + r() * 0.12, 0.96 + r() * 0.08, 0.64 + r() * 0.1]);
  }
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
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.283 + r() * 0.5;
    const rr = 0.08 + r() * 0.26;
    const bx = Math.cos(a) * rr, bz = Math.sin(a) * rr;
    const lean = 0.08 + r() * 0.16, H = 1.15 + r() * 0.42;
    const tx = bx + Math.cos(a) * lean, tz = bz + Math.sin(a) * lean;
    addTube(solid, [[bx, -0.05, bz], [tx, H, tz]], [0.018, 0.012], 4, 'bark', stalkCol, 0.6, true);
    const h0 = H - 0.34, h1 = H - 0.09;
    const mx0 = lerp(bx, tx, h0 / H), mz0 = lerp(bz, tz, h0 / H);
    const mx1 = lerp(bx, tx, h1 / H), mz1 = lerp(bz, tz, h1 / H);
    addTube(solid, [[mx0, h0, mz0], [mx1, h1, mz1]], [0.042, 0.040], 5, 'darkwood', headCol, 0.5, true, true);
  }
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

// ================ EXPORT: ALL FLORA (Style B+D overrides oak/pine/bush/berry + all extra flora; keeps dead0 from trees.bin!) ================
// Builds unsimplified hero LOD0 (solid) alongside a matching true-3D solid mid-LOD & shadow proxy (mid) for every rebuilt species.
function withLod(buildFn) {
  const prev = getFloraLod();
  try {
    setFloraLod(0);
    const hi = buildFn();
    setFloraLod(1);
    const lo = buildFn();
    return { ...hi, mid: lo.solid };
  } finally {
    setFloraLod(prev);
  }
}

export function buildExtraFlora() {
  const geo = {
    // Broadleaf trees (Style B + D)
    oak0: withLod(() => buildOak(41, 0)),
    oak1: withLod(() => buildOak(59, 1)),
    oak2: withLod(() => buildOak(73, 2)),
    birch0: withLod(() => buildBirch(101, 0.96)),
    birch1: withLod(() => buildBirch(109, 1.08)),
    birch2: withLod(() => buildBirch(127, 1.02)),
    autumn0: withLod(() => buildAutumn(307, 0)),
    autumn1: withLod(() => buildAutumn(319, 1)),
    autumn2: withLod(() => buildAutumn(331, 2)),
    orchard0: withLod(() => buildOrchard(503, false)),
    orchard1: withLod(() => buildOrchard(521, true)),
    // Conifers & specialty trees (Style B + D)
    pine0: withLod(() => buildPine(151, 0)),
    pine1: withLod(() => buildPine(167, 1)),
    pine2: withLod(() => buildPine(181, 2)),
    cypress0: withLod(() => buildCypress(401, 11.2)),
    cypress1: withLod(() => buildCypress(419, 12.8)),
    willow0: withLod(() => buildWillow(203, 0)),
    willow1: withLod(() => buildWillow(217, 1)),
    willow2: withLod(() => buildWillow(309, 2)),
    willow3: withLod(() => buildWillow(411, 3)),
    gnarled0: withLod(() => buildGnarled(607, true)),
    gnarled1: withLod(() => buildGnarled(629, false)),
    // Shrubs, heather & mosslog (Style B + D)
    bush0: withLod(() => buildBush(653, 0)),
    bush1: withLod(() => buildBush(677, 1)),
    berry0: withLod(() => buildBerry(691)),
    gorse0: withLod(() => buildGorse(701)),
    heather0: withLod(() => buildHeather(719)),
    hedgerow0: withLod(() => buildHedgerow(787)),
    mosslog0: withLod(() => buildMossLog(809)),
    // Untouched undergrowth
    bramble0: buildBramble(733),
    ferncluster0: buildFernCluster(751),
    cattail0: buildCattail(769),
  };
  const kinds = {
    oak: ['oak0', 'oak1', 'oak2'],
    pine: ['pine0', 'pine1', 'pine2'],
    birch: ['birch0', 'birch1', 'birch2'],
    willow: ['willow0', 'willow1', 'willow2', 'willow3'],
    autumn: ['autumn0', 'autumn1', 'autumn2'],
    cypress: ['cypress0', 'cypress1'],
    orchard: ['orchard0', 'orchard1'],
    gnarled: ['gnarled0', 'gnarled1'],
    bush: ['bush0', 'bush1'],
    berry: ['berry0'],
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

// ================ EXPORT: MATCHING FAR CROSSED-CARD IMPOSTORS (>280m horizon stand-ins) ================
function farCard(part, tile, cy, w, h, nCross, col, nUp = 1.2, base = false) {
  const tl = tileOf(tile);
  const y0 = base ? cy : cy - h * 0.5, y1 = base ? cy + h : cy + h * 0.5;
  const nc = [0, (y0 + y1) * 0.45, 0];
  for (let k = 0; k < nCross; k++) {
    const a = (k / nCross) * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
    const pts = [
      [-w * 0.5 * ca, y0, w * 0.5 * sa, 0, 0],
      [w * 0.5 * ca, y0, -w * 0.5 * sa, 1, 0],
      [w * 0.5 * ca, y1, -w * 0.5 * sa, 1, 1],
      [-w * 0.5 * ca, y1, w * 0.5 * sa, 0, 1],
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
    gnarledFar: mk((p) => {
      farCard(p, 'bark', 0, 0.52, 4.4, 2, [0.52, 0.49, 0.44, 1], 0, true);
      farCard(p, 'leaves', 4.7, 5.2, 3.4, 3, [0.50, 0.62, 0.36, 1], 1.2);
      farCard(p, 'leaves', 5.9, 3.4, 2.2, 3, [0.56, 0.68, 0.40, 1], 1.4);
    }),
  };
}
