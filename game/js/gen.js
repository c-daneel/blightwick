// Procedural world, region by region. Each 1 km region plans its settlements on the flattest fitting ground (kinds and
// numbers by its country: farmland, deep forest, moor, mountains, marsh, lakeland), then roads are found across the
// finished terrain, joining its places and the neighbouring regions at crossings both sides agree on. Each place is
// assembled from the building pieces in world.js when the player comes within sight of it.
import { THREE, G, WATER, rng, clamp, lerp, rotY, pick, vnoise } from './core.js';
import { addLight, MATS } from './gfx.js';
import {
  W, B, R, setCY, terrainH, rawH, roadDist, indexRoads, segDist, frame, lbox, addCol, addFloor, occMark, occAt, clearMark, nearBuilding, ownScene,
  addContainer, groundLoot, groundItem, pChest, pCrate, pBarrel, pTable, house, brazier, addFire, smithy, well, cookingPot, cart, hayPile, logs,
  barn, field, windmill, graveyard, watchtower, tent, campfire, shrine, church, countryHouse, bridge, extraTree, extraBush, DARK, waterPatch, paintRect, paintGround,
  addTerrainHole, removeTerrainHole, CAVES as LIVE_CAVES, terrainEvents, surfaceH, addShortcutPair,
} from './world.js';
import { Cave } from './caves.js';
import { MineDungeon } from './mines.js';
import { spawnCaveOreVeins } from './mining.js';
import { buildCastleDungeon } from './dungeon.js';
import { building, footprint, styleAt, planKinds, waterside, STYLES as ASTYLES } from './archi.js';
// the building style of a place: its land's (set by the planner), else guessed from the ground around it
const styleOf = (s) => (s.style && ASTYLES[s.style] ? s.style : styleAt(s.x, s.z));
import { REGION, T, natural, baseH, forestAt, biomeAt, biomeName, exactWaterDist, waterNear, regionWater, seedOf, hs } from './terra.js';

// ======================= names =======================
const PRE = ['Ash', 'Black', 'Bram', 'Brack', 'Cold', 'Crow', 'Dun', 'Elm', 'Fen', 'Grey', 'Har', 'Hollow', 'Iron', 'Kings', 'Lang', 'Mar', 'Mor', 'Nether', 'Oak', 'Pen', 'Raven', 'Red', 'Rook', 'Salt', 'Stone', 'Thorn', 'Tarn', 'Wold', 'Wyn', 'Ald', 'Bel', 'Gal', 'Hart', 'Sil', 'Wether', 'Wych', 'Yarrow', 'Bell', 'Coll', 'Dray', 'Sorrow', 'Glum', 'Mire', 'Blight', 'Gall', 'Hag', 'Lich', 'Mould', 'Sallow', 'Thistle', 'Wolf'];
const SUF = ['ford', 'wick', 'ton', 'by', 'ham', 'stead', 'bury', 'well', 'mere', 'cross', 'field', 'gate', 'holm', 'ley', 'thorpe', 'worth', 'combe', 'dale', 'moor', 'brook', 'hythe', 'den', 'fold', 'ridge', 'wold', 'fell', 'stow', 'hurst'];
const SURN = ['Holloway', 'Ashby', 'Crane', 'Fletcher', 'Marsh', 'Thatcher', 'Brewer', 'Cole', 'Hale', 'Rook', 'Webb', 'Barrow', 'Pike', 'Tanner', 'Wren', 'Godwin', 'Mallet', 'Sparrow', 'Croft', 'Dunn', 'Fenwick', 'Haddock', 'Otley', 'Rudd'];
const SAINTS = ['Aldhelm', 'Wendreda', 'Cuthbert', 'Hilda', 'Osric', 'Edith', 'Botolph', 'Frideswide', 'Guthlac', 'Withburga', 'Alban', 'Eanswythe', 'Bertram', 'Mildred'];
const INNS = ['The Hanged Lamb', 'The Drowned Rat', 'The Crooked Crown', 'The Last Candle', 'The Grey Mare', 'The Gallows Rest', 'The Three Bells', 'The Weeping Goose', 'The Gilded Boar'];
const HERALD = [[[0.62, 0.12, 0.1], [0.9, 0.75, 0.3]], [[0.16, 0.24, 0.5], [0.88, 0.86, 0.8]], [[0.18, 0.36, 0.2], [0.9, 0.78, 0.35]], [[0.35, 0.12, 0.35], [0.85, 0.82, 0.75]], [[0.1, 0.1, 0.12], [0.78, 0.16, 0.12]]];
const WARDENS = ['Ser Aldric, the Rotted Warden', 'Ser Hollis, the Mouldering Knight', 'Dame Ysolde, the Hollow Castellan', 'Ser Garran, the Gaunt Marshal', 'Lord Wulfric, the Pale Steward', 'Ser Brannoc, the Grave-Warden', 'Dame Elswyth, the Rusted Sentinel', 'Ser Odo, the Weeping Constable'];
export const MINE_NAMES = ['Irondeep Mine', 'Blackvein Delve', 'Gloomshaft', 'Sootspire Workings', 'Crowpick Mine', 'Deepshale Drift', 'Ashpick Delve', 'Grimvein Shaft'];
const mkNamer = (seed, init = []) => ({ r: rng(seed), used: new Set(init) });
function pname(nm) { for (let k = 0; k < 90; k++) { const n = pick(nm.r, PRE) + pick(nm.r, SUF); if (!nm.used.has(n)) { nm.used.add(n); return n; } } return 'Nowhere'; }
function take(nm, arr) { for (let k = 0; k < 40; k++) { const n = pick(nm.r, arr); if (!nm.used.has(n)) { nm.used.add(n); return n; } } return pick(nm.r, arr); }

// Shared shoreline-marching finder so every watermill (standalone or village) sits flush on an actual riverbank
// with its entire wheel (lx=+4.82, lz=-2..+2) and outer pier (lx=+5.50) genuinely immersed in open river water.
function findRiverWatermillSpot(rv, idx, side) {
  const pts = rv.pts, a = pts[idx], b = pts[idx + 1] || pts[idx - 1];
  if (!a || !b) return null;
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  if (len < 6) return null;
  const tx = dx / len, tz = dz / len, mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
  if (terrainH(mx, mz) > WATER - 0.35) return null;
  const nx = -tz * side, nz = tx * side;
  const maxD = (rv.w || 12) * 0.5 + 14;
  let dShore = -1, prevH = terrainH(mx, mz);
  for (let d = 0.5; d <= maxD; d += 0.5) {
    const h = terrainH(mx + nx * d, mz + nz * d);
    if (h >= WATER) {
      const t = (WATER - prevH) / Math.max(1e-4, h - prevH);
      dShore = d - 0.5 + clamp(t, 0, 1) * 0.5;
      break;
    }
    prevH = h;
  }
  if (dShore < 2.2) return null;
  const dCenter = dShore + 3.45;
  const x = mx + nx * dCenter, z = mz + nz * dCenter;
  const ry = Math.atan2(nz, -nx), cR = Math.cos(ry), sR = Math.sin(ry);
  const toW = (lx, lz) => [x + lx * cR + lz * sR, z - lx * sR + lz * cR];
  // 1) Entire spinning wheel and outer bearing pier must sit in open river water
  for (const [lx, lz] of [[4.82, -2.0], [4.82, 0], [4.82, 2.0], [5.50, 0]]) {
    const [wx, wz] = toW(lx, lz);
    if (terrainH(wx, wz) > WATER - 0.25) return null;
  }
  // 2) River-facing wheelhouse wall sits flush at the water's edge
  { const [wx, wz] = toW(4.1, 0); if (terrainH(wx, wz) > WATER + 0.35) return null; }
  // 3) Landward doorway and front approach sit on dry, walkable ground
  for (const [lx, lz] of [[-1.1, 4.6], [-1.1, 6.0]]) {
    const [dx2, dz2] = toW(lx, lz), dh = terrainH(dx2, dz2);
    if (dh < WATER + 0.30 || dh > WATER + 2.35) return null;
  }
  // 4) Landward corners are dry and gentle (no tall cliff plinth)
  for (const [lx, lz] of [[-4.1, -3.7], [-4.1, 3.7]]) {
    const [cx2, cz2] = toW(lx, lz), ch = terrainH(cx2, cz2);
    if (ch < WATER + 0.20 || ch > WATER + 2.40) return null;
  }
  for (const [lx, lz] of [[4.1, -3.7], [4.1, 3.7]]) {
    const [cx2, cz2] = toW(lx, lz);
    if (terrainH(cx2, cz2) > WATER + 2.45) return null;
  }
  return { x, z, ry, spinDir: side, toW };
}

// ======================= regions =======================
const RECS = new Map();
export function regionRec(ri, rj) {
  const key = ri + ',' + rj; let r = RECS.get(key);
  if (!r) { r = { ri, rj, key, x0: ri * REGION, z0: rj * REGION, plan: null, roads: null, sites: [], plateaus: [], roadList: [], biome: null }; RECS.set(key, r); }
  return r;
}
// run a stage to the end now (something needs it this instant), or step it from a job
function drain(rec, k, make) { if (rec[k] === true) return; if (!rec[k]) rec[k] = make(); const g = rec[k]; while (!g.next().done); rec[k] = true; }
export function* stage(rec, k, make) { if (rec[k] === true) return; if (!rec[k]) rec[k] = make(); yield* rec[k]; rec[k] = true; }
// a region's settlements and their levelled ground (planned on demand: heights need the plateaus)
export function regionPlan(ri, rj) { const r = regionRec(ri, rj); if (r.plan !== true) drain(r, 'plan', () => planRegion(r)); return r; }
export const ensurePlan = (rec) => stage(rec, 'plan', () => planRegion(rec));
export const ensureRoads = (rec) => stage(rec, 'roads', () => planRegionRoads(rec));

// heights of the unbuilt land over a rectangle (or the disc inside it), on a 7 x 7 grid
function sampleH(x, z, rx, rz, round = false) {
  const out = [];
  for (let i = -3; i <= 3; i++) for (let k = -3; k <= 3; k++) { if (round && i * i + k * k > 10) continue; out.push(baseH(x + rx * i / 3, z + rz * k / 3)); }
  return out;
}
// how many of each kind of place a region gets, by its country (a chance, or a [min, max] count)
const KINDS = {
  meadow: { city: 0.2, castle: 0.3, town: 0.45, abbey: 0.3, village: [2, 4], farm: [5, 9], graves: 0.6, watch: [0, 1], lodge: [0, 1], hunters: [0, 1], ruin: [1, 2], stones: 0.4 },
  forest: { city: 0.04, castle: 0.25, town: 0.15, abbey: 0.25, village: [1, 3], farm: [1, 3], graves: 0.4, watch: [0, 1], lodge: [2, 3], hunters: [1, 3], ruin: [1, 3], stones: 0.4 },
  moor: { city: 0.04, castle: 0.45, town: 0.2, abbey: 0.2, village: [1, 3], farm: [2, 4], graves: 0.6, watch: [1, 2], lodge: [0, 1], hunters: [0, 2], ruin: [2, 3], stones: 0.7 },
  mountain: { city: 0, castle: 0.35, town: 0.04, abbey: 0.15, village: [0, 2], farm: [0, 1], graves: 0.3, watch: [1, 2], lodge: [1, 2], hunters: [1, 2], ruin: [1, 3], stones: 0.4 },
  marsh: { city: 0, castle: 0.1, town: 0.05, abbey: 0.3, village: [1, 2], farm: [0, 2], graves: 0.6, watch: [0, 1], lodge: [0, 1], hunters: [1, 2], ruin: [1, 3], stones: 0.3 },
  lake: { city: 0.12, castle: 0.25, town: 0.35, abbey: 0.3, village: [2, 4], farm: [3, 6], graves: 0.5, watch: [0, 1], lodge: [0, 2], hunters: [0, 1], ruin: [1, 2], stones: 0.3 },
};
const RR0 = { village: 44, farm: 28, watch: 18, lodge: 14, hunters: 16, ruin: 12, stones: 13, graves: 22 };
function* planRegion(rec) {
  const { ri, rj, x0, z0 } = rec, r = rng(seedOf(ri, rj, 3)), nm = mkNamer(seedOf(ri, rj, 4));
  waterNear(ri, rj);
  const cx = x0 + REGION / 2, cz = z0 + REGION / 2, country = biomeName(cx, cz), K = KINDS[country];
  rec.biome = country;
  const sites = [], M = 40;
  const fits = (x, z, rad, reach, gap) => x - reach > x0 + M && x + reach < x0 + REGION - M && z - reach > z0 + M && z + reach < z0 + REGION - M
    && sites.every((s) => Math.hypot(s.x - x, s.z - z) > s.r + rad + gap) && exactWaterDist(x, z) > rad + 10;
  // of the spots that fit, a place goes on the flattest: less ground to cut away or build up
  const rough = (x, z, rad) => { const hs2 = sampleH(x, z, rad * 0.7, rad * 0.7, true); const m = hs2.reduce((a, b) => a + b, 0) / hs2.length; return Math.sqrt(hs2.reduce((a, b) => a + (b - m) * (b - m), 0) / hs2.length); };
  let n = 0;
  const place = function* (kind, rad, reach, gap, test, tries = 400) {
    for (let relax = 0; relax < 3; relax++) {
      let best = null, bs = 1e9, found = 0;
      for (let k = 0; k < tries && found < 12; k++) {
        const x = x0 + r() * REGION, z = z0 + r() * REGION;
        if (fits(x, z, rad * (1 - relax * 0.12), reach * (1 - relax * 0.12), gap * (1 - relax * 0.3)) && (!test || relax === 2 || test(x, z))) { found++; const sc = rough(x, z, rad); if (sc < bs) { bs = sc; best = [x, z]; } }
        if ((++n & 63) === 0) yield;
      }
      if (best) { const s = { kind, x: best[0], z: best[1], r: rad, reach, id: rec.key + ':' + kind + sites.length }; sites.push(s); return s; }
    }
    return null;
  };
  const count = (v) => (Array.isArray(v) ? v[0] + Math.floor(r() * (v[1] - v[0] + 1)) : r() < v ? 1 : 0);
  let s;
  if (count(K.city)) { const S = 86 + Math.round(r() * 8); s = yield* place('city', S * 1.42 + 8, (S + 16) * 1.42 + 40, 60); if (s) Object.assign(s, { S, name: pname(nm), main: true, colors: pick(r, HERALD), big: true }); }
  if (count(K.castle)) { s = yield* place('castle', 72, 136, 80, (x, z) => natural(x, z) > 8); if (s) { s.name = (r() < 0.6 ? 'Castle ' : 'Fort ') + pname(nm); s.main = true; s.boss = WARDENS[Math.floor(hs(ri, rj, 91) * WARDENS.length)]; s.big = true; } }
  if (count(K.town)) { const TS = 50 + Math.round(r() * 8); s = yield* place('town', TS * 1.42 + 8, (TS + 16) * 1.42 + 40, 80); if (s) Object.assign(s, { S: TS, name: pname(nm), main: true, colors: pick(r, HERALD), big: true }); }
  if (count(K.abbey)) { s = yield* place('abbey', 40, 72, 70); if (s) { s.name = 'St. ' + take(nm, SAINTS) + "'s Abbey"; s.main = true; } }
  for (let i = count(K.village); i > 0; i--) { s = yield* place('village', 46, 80, 70); if (s) { s.name = pname(nm); s.main = true; } }
  if (count(K.graves)) { s = yield* place('graves', 30, 52, 50); if (s) { s.name = take(nm, SAINTS) + "'s Graves"; s.main = true; } }
  for (let i = count(K.watch); i > 0; i--) { s = yield* place('watch', 24, 42, 60, (x, z) => natural(x, z) > 10); if (s) { s.name = pick(r, ['Grey', 'Hollow', 'North', 'Wolf', 'Crow', 'Ash', 'Iron', 'Storm', 'High']) + 'watch'; s.main = true; } }
  for (let i = count(K.farm); i > 0; i--) { s = yield* place('farm', 34, 52, 40); if (s) s.name = take(nm, SURN) + ' Farm'; }
  for (let i = count(K.lodge); i > 0; i--) { s = yield* place('lodge', 16, 34, 40, (x, z) => forestAt(x, z) > 0.56); if (s) s.name = "Woodcutter's Lodge"; }
  for (let i = count(K.hunters); i > 0; i--) { s = yield* place('hunters', 18, 36, 40, (x, z) => forestAt(x, z) > 0.52); if (s) s.name = "Hunters' Camp"; }
  for (let i = count(K.ruin); i > 0; i--) { s = yield* place('ruin', 18, 32, 40, (x, z) => natural(x, z) > 13); if (s) s.name = 'Ruins of ' + pname(nm); }
  if (count(K.stones)) { s = yield* place('stones', 16, 32, 50); if (s) s.name = r() < 0.5 ? 'The Nine Maidens' : 'The Old Stones'; }
  // building styles by country (archi.js reads s.style; the stock builders ignore it)
  for (const q of sites) q.style = ['city', 'town', 'castle'].includes(q.kind) ? 'town' : country === 'meadow' ? (r() < 0.3 ? 'poor' : 'village') : country === 'moor' ? 'poor' : country;
  // ---- flat ground for each place: the middle height of the land it stands on, valleys and all
  const level = (x, z, rx, rz, round) => { const h2 = sampleH(x, z, rx, rz, round).sort((a, b) => a - b); return h2[h2.length >> 1]; };
  const pl = rec.plateaus;
  for (const q of sites) {
    const rr0 = RR0[q.kind] || 14;
    const h = q.kind === 'castle' ? clamp(level(q.x, q.z, 54, 56), 2.6, 320) + 16 : q.kind === 'abbey' ? clamp(level(q.x, q.z, 28, 28), 2.6, 320)
      : q.kind === 'graves' ? clamp(level(q.x, q.z, 22, 18), 2.6, 320) : clamp(level(q.x, q.z, rr0, rr0, true), 2.6, 320);
    if (q.kind === 'city' || q.kind === 'town') {
      q.h = clamp(level(q.x, q.z, q.S + 10, q.S + 10), 3, 320); pl.push({ x: q.x, z: q.z, hx: q.S + 16, hz: q.S + 16, h: q.h, blend: 36 });
      q.block = [q.x - q.S - 6, q.z - q.S - 6, q.x + q.S + 6, q.z + q.S + 6];
      q.ports = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([dx, dz]) => ({ g: [q.x + dx * q.S, q.z + dz * q.S], p: [q.x + dx * (q.S + 12), q.z + dz * (q.S + 12)] }));
    } else if (q.kind === 'castle') {
      // the castle stands on a tall raised mound of its own (with deep dry earth beneath for its 3-level undercroft dungeon)
      q.h = h; pl.push({ x: q.x, z: q.z, hx: 56, hz: 58, h, blend: 52 });
      q.block = [q.x - 53, q.z - 57, q.x + 53, q.z + 52]; q.ports = [{ g: [q.x, q.z + 46], p: [q.x, q.z + 60] }];
    } else if (q.kind === 'abbey') {
      q.h = h; pl.push({ x: q.x, z: q.z, hx: 30, hz: 30, h, blend: 26 });
      q.block = [q.x - 26, q.z - 26, q.x + 26, q.z + 23]; q.ports = [{ g: [q.x, q.z + 24], p: [q.x, q.z + 33] }];
    } else if (q.kind === 'graves') {
      q.h = h; pl.push({ x: q.x, z: q.z, hx: 24, hz: 20, h, blend: 16 }); q.ports = [{ g: [q.x, q.z + 16], p: [q.x, q.z + 24] }];
    } else {
      q.h = h; pl.push({ x: q.x, z: q.z, r: rr0, h, blend: q.kind === 'village' ? 30 : 18 });
      q.ports = [{ p: q.kind === 'village' ? [q.x, q.z] : [q.x, q.z + rr0 * 0.95] }];
    }
    q.state = 'none'; q.region = rec;
  }
  rec.sites = sites;
  for (const q of sites) W.plan.sites.push(q);
}

// ======================= roads =======================
// Where a road crosses a region edge: decided by the edge alone (the best of a few hashed spots on dry, gentle ground),
// so the regions on both sides meet at the same point.
const CROSS = new Map();
function roadCrossing(kind, i, j) {
  const key = kind + i + ',' + j; if (CROSS.has(key)) return CROSS.get(key);
  let best = null;
  const salt = kind === 'v' ? 31 : 37;
  if (hs(i, j, salt) < 0.82) {
    let bc = 1e9;
    for (let k = 0; k < 7; k++) {
      const t = 0.14 + (k + hs(i, j, salt + 1 + k)) / 7 * 0.72;
      const x = kind === 'v' ? i * REGION : (i + t) * REGION, z = kind === 'v' ? (j + t) * REGION : j * REGION;
      const h = baseH(x, z), sl = Math.abs(baseH(x + 8, z) - baseH(x - 8, z)) + Math.abs(baseH(x, z + 8) - baseH(x, z - 8));
      const wd = exactWaterDist(x, z), b = biomeAt(x, z, {});
      const c = sl * 3 + (wd < 18 ? 200 : 0) + (h < 1.5 ? 50 : 0) + b.mtn * 30 + h * 0.05;
      if (c < bc) { bc = c; best = [x, z]; }
    }
    if (bc > 120) best = null;
  }
  CROSS.set(key, best); return best;
}
function* planRegionRoads(rec) {
  yield* ensurePlan(rec);
  const { ri, rj, x0, z0 } = rec, RC = 8, RN = REGION / RC, N2 = RN * RN;
  // the land's final heights over the region, a few rows at a time
  const HN = RN + 1, hg = new Float32Array(HN * HN);
  for (let j = 0; j <= RN; j++) { for (let i = 0; i <= RN; i++) hg[j * HN + i] = rawH(x0 + i * RC, z0 + j * RC); if ((j & 7) === 7) yield; }
  const cost = new Float32Array(N2), ctr = (i) => i * RC + RC / 2;
  for (let j = 0; j < RN; j++) for (let i = 0; i < RN; i++) {
    const a = hg[j * HN + i], b = hg[j * HN + i + 1], c = hg[(j + 1) * HN + i], d = hg[(j + 1) * HN + i + 1], h = (a + b + c + d) / 4;
    const sx = (b + d - a - c) / (2 * RC), sz = (c + d - a - b) / (2 * RC), sl = sx * sx + sz * sz;
    cost[j * RN + i] = 1 + sl * 45 + (h < WATER + 0.6 ? 30 : 0);
  }
  for (const s of rec.sites) if (s.block) {
    const [bx0, bz0, bx1, bz1] = s.block;
    for (let j = Math.max(0, Math.floor((bz0 - z0) / RC)); j <= Math.min(RN - 1, Math.floor((bz1 - z0) / RC)); j++)
      for (let i = Math.max(0, Math.floor((bx0 - x0) / RC)); i <= Math.min(RN - 1, Math.floor((bx1 - x0) / RC)); i++) cost[j * RN + i] = Infinity;
  }
  yield;
  const gS = new Float32Array(N2), from = new Int32Array(N2), st = new Uint16Array(N2), done = new Uint16Array(N2); let stp = 0;
  const heap = [], hf = [];
  const hpush = (n, f) => { heap.push(n); hf.push(f); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= hf[i]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; [hf[p], hf[i]] = [hf[i], hf[p]]; i = p; } };
  const hpop = () => {
    const top = heap[0], ln = heap.pop(), lf = hf.pop();
    if (heap.length) { heap[0] = ln; hf[0] = lf; let i = 0; for (;;) { const l = 2 * i + 1, q = l + 1; let m = i; if (l < heap.length && hf[l] < hf[m]) m = l; if (q < heap.length && hf[q] < hf[m]) m = q; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; [hf[m], hf[i]] = [hf[i], hf[m]]; i = m; } }
    return top;
  };
  const cell = (x, z) => clamp(Math.floor((z - z0) / RC), 0, RN - 1) * RN + clamp(Math.floor((x - x0) / RC), 0, RN - 1);
  function astar(a, b) {
    stp++; heap.length = 0; hf.length = 0;
    const s = cell(a[0], a[1]), t = cell(b[0], b[1]), ti = t % RN, tj = (t / RN) | 0;
    gS[s] = 0; st[s] = stp; from[s] = -1; hpush(s, 0);
    while (heap.length) {
      const c = hpop(); if (c === t) break; if (done[c] === stp) continue; done[c] = stp;
      const ci = c % RN, cj = (c / RN) | 0, cc = cost[c] === Infinity ? 1 : cost[c];
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue; const ni = ci + di, nj = cj + dj; if (ni < 0 || nj < 0 || ni >= RN || nj >= RN) continue;
        const n = nj * RN + ni; let cn = cost[n]; if (cn === Infinity) { if (n !== t) continue; cn = 1; }
        const ng = gS[c] + (cc + cn) * 0.5 * (di && dj ? 1.4142 : 1);
        if (st[n] !== stp || ng < gS[n]) { st[n] = stp; gS[n] = ng; from[n] = c; hpush(n, ng + Math.hypot(ni - ti, nj - tj) * 0.7); }
      }
    }
    if (st[t] !== stp) return null;
    const path = []; for (let c = t; c !== -1; c = from[c]) path.push(c); path.reverse();
    for (const c of path) if (cost[c] !== Infinity) cost[c] = Math.max(0.35, cost[c] * 0.4);
    return path.map((c) => [x0 + ctr(c % RN), z0 + ctr((c / RN) | 0)]);
  }
  const roads = [];
  const portToward = (A, x, z) => { let best = A.ports[0], bd = 1e9; for (const p of A.ports) { const d = Math.hypot(p.p[0] - x, p.p[1] - z); if (d < bd) { bd = d; best = p; } } return best; };
  function lay(pa, pb) {
    const path = astar(pa.p, pb.p); if (!path || path.length < 2) return null;
    const pts = smoothPath(path); pts[0] = pa.p.slice(); pts[pts.length - 1] = pb.p.slice();
    if (pa.g) pts.unshift(pa.g.slice()); if (pb.g) pts.push(pb.g.slice());
    pa.used = pb.used = true; roads.push(pts); return pts;
  }
  const link = (A, B2) => lay(portToward(A, B2.x, B2.z), portToward(B2, A.x, A.z));
  // crossings into the neighbouring regions are nodes too
  const ends = [['v', ri, rj], ['v', ri + 1, rj], ['h', ri, rj], ['h', ri, rj + 1]].map(([k, i, j]) => roadCrossing(k, i, j)).filter(Boolean).map((p) => ({ x: p[0], z: p[1], ports: [{ p }], main: true, edge: true }));
  // a tree joining every major place and crossing, shortest links first, plus a few loops
  const mains = rec.sites.filter((s) => s.main).concat(ends), edges = [];
  if (mains.length) {
    const inT = [mains[0]], rest = mains.slice(1);
    while (rest.length) {
      let best = null;
      for (const a of inT) for (const b of rest) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (!best || d < best.d) best = { a, b, d }; }
      edges.push(best); inT.push(best.b); rest.splice(rest.indexOf(best.b), 1);
    }
    const r = rng(seedOf(ri, rj, 77)); let extra = 0;
    for (const a of mains) for (const b of mains) if (a !== b && extra < 3 && r() < 0.15 && !edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < 430) { edges.push({ a, b, d }); extra++; } }
  }
  edges.sort((p, q) => p.d - q.d);
  for (const e of edges) { link(e.a, e.b); yield; }
  // every city gate leads somewhere
  for (const s of rec.sites) if (s.kind === 'city' || s.kind === 'town') for (const p of s.ports) if (!p.used) {
    const dx = p.p[0] - s.x, dz = p.p[1] - s.z; let best = null, bd = 1e9;
    for (const o of rec.sites.concat(ends)) { if (o === s) continue; const ox = o.x - s.x, oz = o.z - s.z, d = Math.hypot(ox, oz); if ((ox * dx + oz * dz) / (d * Math.hypot(dx, dz)) > 0.55 && d < bd) { bd = d; best = o; } }
    if (best) { lay(p, portToward(best, p.p[0], p.p[1])); yield; }
  }
  // small places hang off the nearest road
  for (const s of rec.sites) if (!s.main && s.kind !== 'stones' && s.kind !== 'ruin') {
    let best = null, bd = 1e9;
    for (const rd of roads) for (let i = 1; i < rd.length - 1; i++) { const d = Math.hypot(rd[i][0] - s.x, rd[i][1] - s.z); if (d < bd) { bd = d; best = rd[i]; } }
    if (best && bd < 300 && bd > 20) { lay(s.ports[0], { p: best.slice() }); yield; }
  }
  rec.roadList = roads;
  // bridges wherever a road meets water (built like small places, when the player comes near)
  const br = [];
  for (const rd of roads) {
    const d = densify(rd, 1.5); let run = -1;
    for (let i = 0; i < d.length; i++) {
      const wet = terrainH(d[i][0], d[i][1]) < WATER + 0.35;
      if (wet && run < 0) run = i;
      if ((!wet || i === d.length - 1) && run >= 0) {
        const a = d[Math.max(0, run - 2)], b = d[Math.min(d.length - 1, i + 1)]; run = -1;
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 4 || br.some((q) => Math.hypot(q.x - mx, q.z - mz) < 12)) continue;
        br.push({ kind: 'bridge', x: mx, z: mz, a, b, r: Math.hypot(b[0] - a[0], b[1] - a[1]) / 2 + 3, id: rec.key + ':bridge' + br.length, state: 'none', region: rec });
      }
    }
  }
  // wayside shrines along the roads, away from the places
  const r = rng(seedOf(ri, rj, 991)), sh = [];
  for (let k = 0; k < 80 && sh.length < 3 && roads.length; k++) {
    const rd = roads[Math.floor(r() * roads.length)]; if (!rd || rd.length < 4) continue;
    const i = 1 + Math.floor(r() * (rd.length - 2)), p = rd[i], q = rd[i + 1] || rd[i - 1], a = Math.atan2(q[1] - p[1], q[0] - p[0]) + Math.PI / 2;
    const x = p[0] + Math.cos(a) * 4.3, z = p[1] + Math.sin(a) * 4.3;
    if (x < x0 + 10 || x > x0 + REGION - 10 || z < z0 + 10 || z > z0 + REGION - 10) continue;
    if (rec.sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 25) || br.some((b) => Math.hypot(b.x - x, b.z - z) < b.r + 10) || terrainH(x, z) < 1) continue;
    sh.push({ kind: 'shrine', x, z, r: 3, id: rec.key + ':shrine' + sh.length, state: 'none', region: rec });
  }
  for (const q of br.concat(sh)) { rec.sites.push(q); W.plan.sites.push(q); }
  // standalone riverside watermills along river banks, away from bridges, roads, and settlements
  const WM_NAMES = ['Alder Mill', 'Reedbrook Mill', 'Stoneweir Mill', 'Willowford Mill', 'Rushing Mill', 'Crowbrook Mill', 'Old Weir Mill', 'Millhaven'];
  const rw = regionWater(ri, rj), wm = [], rWm = rng(seedOf(ri, rj, 1423));
  const riverList = rw.rivers.filter((rv) => !rv.creek && rv.pts.length >= 6);
  const candRivs = riverList.length ? riverList : rw.rivers.filter((rv) => rv.w >= 7.6 && rv.pts.length >= 6);
  for (const rv of candRivs) {
    if (wm.length >= 2) break;
    const pts = rv.pts;
    for (let tries = 0; tries < 36 && wm.length < 2; tries++) {
      const idx = 2 + Math.floor(rWm() * Math.max(1, pts.length - 4));
      const side = rWm() < 0.5 ? 1 : -1;
      const hit = findRiverWatermillSpot(rv, idx, side);
      if (!hit) continue;
      const { x, z, ry } = hit;
      if (x < x0 + 28 || x > x0 + REGION - 28 || z < z0 + 28 || z > z0 + REGION - 28) continue;
      if (rec.sites.some((s) => Math.hypot(s.x - x, s.z - z) < (s.r || 20) + 38)) continue;
      if (wm.some((m) => Math.hypot(m.x - x, m.z - z) < 150)) continue;
      if (rw.lakes.some((lk) => Math.hypot(lk.x - x, lk.z - z) < (lk.r || 20) + 24)) continue;
      if (roads.some((rd) => rd.some((p) => Math.hypot(p[0] - x, p[1] - z) < 18))) continue;
      const mName = WM_NAMES[Math.floor(hs(ri * 7 + Math.round(x * 0.02), rj * 7 + Math.round(z * 0.02), 313) * WM_NAMES.length) % WM_NAMES.length];
      wm.push({ kind: 'watermill', name: mName, x, z, ry, spinDir: side, r: 16, id: rec.key + ':wmill' + wm.length, state: 'none', region: rec });
    }
  }
  for (const q of wm) { rec.sites.push(q); W.plan.sites.push(q); }
  // the roads join the world: indexed for everything that keeps off them, painted into the ground maps
  for (const rd of roads) W.roads.push(rd);
  indexRoads(roads, rec);
  roadsMade?.(x0, z0, x0 + REGION, z0 + REGION);
  // cave mouths in the region's steep ground become places, built and freed like any other
  for (const c of caveEntrances(ri, rj)) { const q = { kind: 'cave', x: c.x, z: c.z, r: 48, id: c.id, cave: c, state: 'none', region: rec, name: 'A cave' }; rec.sites.push(q); W.plan.sites.push(q); }
  // sprawling mountain mineshafts -> Foreman Hoist Hall -> Deep Caverns -> Ossuary Sanctum
  for (const c of mineEntrances(ri, rj)) {
    const name = MINE_NAMES[Math.floor(hs(ri * 3 + Math.round(c.x * 0.01), rj * 3 + Math.round(c.z * 0.01), 217) * MINE_NAMES.length) % MINE_NAMES.length];
    const q = { kind: 'mine', name, x: c.x, z: c.z, r: 95, main: true, mine: c, id: c.id, state: 'none', region: rec };
    rec.sites.push(q); W.plan.sites.push(q);
  }
}
let roadsMade = null;
export const onRoads = (f) => { roadsMade = f; };
function densify(rd, step) {
  const out = [];
  for (let i = 0; i < rd.length - 1; i++) { const a = rd[i], b = rd[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let k = 0; k < n; k++) out.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]); }
  out.push(rd[rd.length - 1]); return out;
}
function rdp(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const a = pts[0], b = pts[pts.length - 1]; let idx = -1, md = 0;
  for (let i = 1; i < pts.length - 1; i++) { const d = segDist(pts[i][0], pts[i][1], a, b); if (d > md) { md = d; idx = i; } }
  if (md <= eps) return [a, b];
  const l = rdp(pts.slice(0, idx + 1), eps), r = rdp(pts.slice(idx), eps);
  return l.slice(0, -1).concat(r);
}
function smoothPath(path) {
  let p = rdp(path, 5);
  // break long straights so the smoothing keeps their line
  const q0 = [p[0]]; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 40)); for (let k = 1; k <= n; k++) q0.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]); }
  p = q0;
  for (let it = 0; it < 3; it++) {
    const q = [p[0]];
    for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
    q.push(p[p.length - 1]); p = q;
  }
  return p;
}
export { densify };

// ======================= cave entrances (for caves.js) =======================
// Steep ground in hills and mountains, facing downhill, away from places, roads and water; a few per region at most.
const CAVES = new Map();
export function caveEntrances(ri, rj) {
  const key = ri + ',' + rj; if (CAVES.has(key)) return CAVES.get(key);
  const rec = regionPlan(ri, rj), r = rng(seedOf(ri, rj, 55)), out = [], x0 = ri * REGION, z0 = rj * REGION;
  const b = biomeAt(x0 + REGION / 2, z0 + REGION / 2, {}), want = Math.round((b.mtn * 4 + b.hill * 2.2 + 0.5) * (0.6 + r()));
  for (let k = 0; k < 300 && out.length < want; k++) {
    const x = x0 + 40 + r() * (REGION - 80), z = z0 + 40 + r() * (REGION - 80);
    const h = baseH(x, z), gx = (baseH(x + 3, z) - baseH(x - 3, z)) / 6, gz = (baseH(x, z + 3) - baseH(x, z - 3)) / 6, sl = Math.hypot(gx, gz);
    if (sl < 0.45 || h < 4 || exactWaterDist(x, z) < 30) continue;
    if (rec.sites.some((s) => Math.hypot(s.x - x, s.z - z) < (s.reach || s.r) + 30) || out.some((c) => Math.hypot(c.x - x, c.z - z) < 150)) continue;
    // stand at the foot of the slope: step downhill until the ground flattens a little
    let fx = x, fz = z; for (let s = 0; s < 6; s++) { const ex = (baseH(fx + 3, fz) - baseH(fx - 3, fz)) / 6, ez = (baseH(fx, fz + 3) - baseH(fx, fz - 3)) / 6; if (Math.hypot(ex, ez) < 0.35) break; fx -= ex / Math.hypot(ex, ez) * 2; fz -= ez / Math.hypot(ex, ez) * 2; }
    out.push({ id: key + ':cave' + out.length, x, z, y: h, foot: [fx, fz], ry: Math.atan2(-gx, -gz), slope: sl, region: key });
  }
  CAVES.set(key, out); return out;
}
// ======================= caves (caves.js) =======================
// The network is grown from the mouth into the hill; the terrain gets a hole at the mouth whose floor is the cave's; the
// cave registers with world.js so bodies underground stand on its floor and are kept off its walls. Rubble frames the
// mouth, loot waits in the caverns, and the dead lurk in the dark. Everything is undone when the place unloads.
// boulders for cave mouths: a few lumpy, faceted shapes reused at any size and turn
let BOULDERS = null;
function boulder(x, y, z, sx, sy, sz, ry, solid) {
  if (!BOULDERS) {
    BOULDERS = [];
    for (let v = 0; v < 4; v++) {
      const g = new THREE.IcosahedronGeometry(1, 1), pa = g.attributes.position;
      for (let i = 0; i < pa.count; i++) { const a = pa.getX(i), b = pa.getY(i), c = pa.getZ(i), k = 0.76 + 0.4 * vnoise(a * 1.6 + v * 7.3, c * 1.6 + b * 1.4 - v * 3.1); pa.setXYZ(i, a * k, b * k, c * k); }
      g.userData.flat = true; BOULDERS.push(g);
    }
  }
  const M = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((R() - 0.5) * 0.5, ry, (R() - 0.5) * 0.5)), new THREE.Vector3(sx, sy, sz));
  const t = 0.66 + R() * 0.14; B.geo('rock', BOULDERS[Math.floor(R() * 4)], M, [t * 0.97, t * 0.96, t, 1]);
  if (solid) addCol(x, z, sx * 0.75, sz * 0.75, ry, y - sy, y + sy * 0.85);
}
// Where the mouth really goes: entrances are chosen on the natural land, but settlements level the ground round them, so
// on the land as built, look round the chosen spot for steep ground with a hill behind it (or give the cave up).
export function caveSpot(c) {
  if (c._spot !== undefined) return c._spot;
  const x0 = c.x0 ?? (c.x0 = c.x), z0 = c.z0 ?? (c.z0 = c.z), others = W.plan.sites.filter((q) => q.kind !== 'cave' && Math.hypot(q.x - x0, q.z - z0) < 300);
  let best = null, bs = -1e9;
  for (let k = 0; k < 80; k++) {
    const a = k * 2.39996, rr = k ? 4 + Math.sqrt(k) * 4.6 : 0, x = x0 + Math.cos(a) * rr, z = z0 + Math.sin(a) * rr, h = rawH(x, z);
    const gx = (rawH(x + 2.5, z) - rawH(x - 2.5, z)) / 5, gz = (rawH(x, z + 2.5) - rawH(x, z - 2.5)) / 5, sl = Math.hypot(gx, gz);
    if (sl < 0.42 || h < WATER + 2) continue;
    const ux = gx / sl, uz = gz / sl, rise = rawH(x + ux * 10, z + uz * 10) - h, below = h - rawH(x - ux * 6, z - uz * 6);
    if (rise < 3.6 || below < 1.2 || roadDist(x, z) < 10 || occAt(x, z) || occAt(x + ux * 8, z + uz * 8)) continue;
    if (others.some((q) => Math.hypot(q.x - x, q.z - z) < (q.reach || q.r) + 25)) continue;
    const sc = Math.min(sl, 1.1) * 2 + Math.min(rise, 9) * 0.15 - rr * 0.012;
    if (sc > bs) { bs = sc; best = { x, z, y: h, ry: Math.atan2(-gx, -gz) }; }
  }
  return best;
}
function* caveSite(s) {
  const c = s.cave;
  c.x0 = c.x0 ?? c.x; c.z0 = c.z0 ?? c.z;
  const spot = c._spot !== undefined ? c._spot : (c._spot = caveSpot(c));
  if (!spot) return;
  Object.assign(c, spot);
  s.x = spot.x; s.z = spot.z;
  const caveLen = 30 + Math.floor(R() * 20);
  const cave = new Cave(siteSeed(s), c.x, c.z, c.ry + Math.PI, (x, z) => rawH(x, z), { lazy: true, surfaceAt: surfaceH, length: caveLen });
  let hole = null;
  s.onUnload = () => {
    if (hole) removeTerrainHole(hole);
    const i = LIVE_CAVES.indexOf(cave); if (i >= 0) LIVE_CAVES.splice(i, 1);
    if (cave.bounds) { const b = cave.bounds; terrainEvents.changed?.(b.x0 - 4, b.z0 - 4, b.x1 + 4, b.z1 + 4); }
    cave.dispose();
  };
  yield;
  yield* cave.build();
  ownScene(cave.mesh); if (cave.deco) ownScene(cave.deco);
  spawnCaveOreVeins(cave, R, siteSeed(s), false);
  LIVE_CAVES.push(cave);
  { const b = cave.bounds; terrainEvents.changed?.(b.x0 - 4, b.z0 - 4, b.x1 + 4, b.z1 + 4); }   // tile skirts over the cave are taken up
  // the ground opens exactly where the cave's hollow breaks the surface (the terrain mesh is cut finely round it)
  const m = cave.mouth, ax = m.b[0] - m.a[0], az = m.b[2] - m.a[2], al = Math.hypot(ax, az), dx = ax / al, dz = az / al, px = -dz, pz = dx;
  const ex = [m.a[0], m.a[2], m.a[0] + ax * 1.8, m.a[2] + az * 1.8], pad = m.r + 5;
  hole = addTerrainHole({ bbox: [Math.min(ex[0], ex[2]) - pad, Math.min(ex[1], ex[3]) - pad, Math.max(ex[0], ex[2]) + pad, Math.max(ex[1], ex[3]) + pad],
    val: (x, z, y) => cave.sdf(x, y, z) - 0.04, test: (x, z, y) => cave.sdf(x, y, z) < 0.04,
    floor: (x, z) => { const y = surfaceH(x, z); return cave.floorAt(x, z, y) ?? cave.floorAt(x, z, y - 1.4) ?? cave.floorAt(x, z, y - 2.6) ?? y; } });
  // an outcrop frames the mouth: an arch of boulders where the land closes over the passage, more along the cut's lips,
  // and scree on the slope above, so the cut ground never shows a raw edge
  const r0 = m.r - 0.3, cy = (t) => m.a[1] + (m.b[1] - m.a[1]) * t, roof = (t) => cy(t) + r0 / 1.15;
  let ps = 1.6; for (let t = 0; t <= 1.6; t += 0.04) if (surfaceH(m.a[0] + ax * t, m.a[2] + az * t) > roof(t) - 0.3) { ps = t; break; }
  const Px = m.a[0] + ax * ps, Pz = m.a[2] + az * ps;
  for (let k = 0; k < 7; k++) {
    const th = (k / 6 - 0.5) * Math.PI * 1.15, sc = 1.0 + R() * 0.8, sx = sc * (1.1 + R() * 0.3), sy = sc * (0.75 + R() * 0.25), sz = sc * (0.9 + R() * 0.3);
    const sn = Math.sin(th), side = Math.abs(th) > 0.55, inn = 0.3 + R() * 0.7;
    const x = Px + px * sn * (r0 + 0.25 + sx * 0.7) + dx * inn, z = Pz + pz * sn * (r0 + 0.25 + sx * 0.7) + dz * inn, g = surfaceH(x, z);
    let y = cy(ps) + Math.cos(th) * (r0 / 1.15 + 0.25 + sy * 0.65);
    y = side ? clamp(y, g - sy * 0.5, g + sy * 0.25) : Math.max(y, roof(ps) + sy * 0.7, g - sy * 0.3);
    boulder(x, y, z, sx, sy, sz, Math.atan2(dx, dz) + (R() - 0.5) * 0.5, side);
  }
  for (let t = 0.04; t < ps - 0.06; t += 0.13 + R() * 0.05) {
    const x0 = m.a[0] + ax * t, z0 = m.a[2] + az * t, ys = surfaceH(x0, z0), q = (ys - cy(t)) * 1.15;
    if (ys < cy(t) - r0 * 0.55 + 0.2 || Math.abs(q) > r0) continue;   // no cut here yet
    const w = Math.sqrt(r0 * r0 - q * q);
    for (const sd of [-1, 1]) {
      if (R() < 0.25) continue;
      const sc = 0.6 + R() * 0.7, sx = sc * (1 + R() * 0.4), sy = sc * (0.6 + R() * 0.3), sz = sc * (0.9 + R() * 0.3), off = w + 0.15 + Math.max(sx, sz) * 0.65;
      const x = x0 + px * sd * off, z = z0 + pz * sd * off, gy = surfaceH(x, z);
      if (cave.sdf(x, gy + 0.5, z) < 0.15) continue;
      boulder(x, gy - sy * 0.35, z, sx, sy, sz, R() * 6.28, sc > 0.8);
    }
  }
  for (let k = 0; k < 6; k++) {
    const fw = 1.5 + R() * 6, ac = (R() - 0.5) * (5 + fw), sc = 0.35 + R() * 0.5, x = Px + dx * fw + px * ac, z = Pz + dz * fw + pz * ac;
    if (cave.sdf(x, rawH(x, z), z) < 0.5) continue;
    boulder(x, rawH(x, z) - sc * 0.25, z, sc * 1.2, sc * 0.7, sc, R() * 6.28, false);
  }
  const om = m.r + 3.5, ox0 = Math.min(ex[0], ex[2], Px) - om, oz0 = Math.min(ex[1], ex[3], Pz) - om, ox1 = Math.max(ex[0], ex[2], Px) + om, oz1 = Math.max(ex[1], ex[3], Pz) + om;
  occMark(ox0, oz0, ox1, oz1);   // no grass or trees in the mouth
  // soft crystal / grotto ambient lights from the cave itself
  for (const l of cave.lights) addLight(l.x, l.y, l.z, l.color, l.range, l.int, false);
  // helper to snap props safely to open cavern floor away from rock walls/pillars
  const openSpot = (px, pz, refY, clr = 0.65) => {
    const fy = cave.floorAt(px, pz, refY + 0.9);
    if (fy === null || cave.sdf(px, fy + 0.85, pz) > -clr) return null;
    return fy;
  };
  // abandoned mine-support timber arches along the entrance tunnel
  const archCol = [0.46, 0.36, 0.25, 0.22];
  for (let ci = 1; ci < Math.min(7, cave.caps.length); ci += 2) {
    const cap = cave.caps[ci];
    const mx = (cap.a[0] + cap.b[0]) * 0.5, mz = (cap.a[2] + cap.b[2]) * 0.5, fy = (cap.fa + cap.fb) * 0.5;
    const vx = cap.b[0] - cap.a[0], vz = cap.b[2] - cap.a[2], vl = Math.hypot(vx, vz) || 1;
    const ry = Math.atan2(vx, vz), px2 = -vz / vl, pz2 = vx / vl;
    const halfW = clamp(cap.r * 0.80, 1.45, 2.05), archH = clamp(cap.r * 1.35, 2.5, 3.3);
    const fL = cave.floorAt(mx - px2 * halfW, mz - pz2 * halfW, fy + 0.8) ?? fy;
    const fR = cave.floorAt(mx + px2 * halfW, mz + pz2 * halfW, fy + 0.8) ?? fy;
    const topY = Math.max(fL, fR) + archH;
    B.box('timber', mx - px2 * halfW, (fL + topY) * 0.5, mz - pz2 * halfW, 0.2, topY - fL + 0.2, 0.2, ry, { col: archCol });
    B.box('timber', mx + px2 * halfW, (fR + topY) * 0.5, mz + pz2 * halfW, 0.2, topY - fR + 0.2, 0.2, ry, { col: archCol });
    B.box('timber', mx, topY, mz, halfW * 2 + 0.45, 0.22, 0.24, ry, { col: archCol });
    addCol(mx - px2 * halfW, mz - pz2 * halfW, 0.12, 0.12, ry, fL, topY);
    addCol(mx + px2 * halfW, mz + pz2 * halfW, 0.12, 0.12, ry, fR, topY);
  }
  // what waits inside each chamber: explorer camp, loot stashes, ancient braziers, deep boss grotto altar & guardians
  let campPlaced = false, deepShortcutBot = null;
  for (const sp of cave.spots) {
    const F = frame(sp.x, sp.z, R() * 6.28);
    if (sp.kind === 'end') {
      // Grand Deep Grotto: ornate stone altar/pedestal flanked by 2 flickering braziers, crypt chest, armory rack & deep guardians
      const ay = openSpot(sp.x, sp.z, sp.y, 0.9) ?? sp.y;
      lbox(F, 'stone', 0, ay + 0.22, 0, 3.2, 0.44, 2.2, { col: [0.58, 0.56, 0.54, 0.18] }, true);
      lbox(F, 'stone', 0, ay + 0.82, 0, 2.2, 0.8, 1.2, { col: [0.68, 0.65, 0.62, 0.18] }, true);
      lbox(F, 'white', 0, ay + 1.24, 0, 2.3, 0.05, 1.28, { col: [0.48, 0.12, 0.12, 0.2] });
      for (const sx of [-2.3, 2.3]) {
        const [bx, bz] = F.P(sx, 0.8), by = openSpot(bx, bz, ay, 0.5);
        if (by !== null) brazier(bx, bz, by);
      }
      const [cx2, cz2] = F.P(0, -1.9), cy2 = openSpot(cx2, cz2, ay, 0.5);
      if (cy2 !== null) pChest(F, 0, -1.9, cy2, 0, 'crypt');
      const [rx2, rz2] = F.P(2.4, -1.6), ry2 = openSpot(rx2, rz2, ay, 0.5);
      if (ry2 !== null) {
        lbox(F, 'timber', 2.4, ry2 + 1.0, -1.6, 0.22, 2.0, 1.7, { rot: -0.35, col: [0.52, 0.42, 0.32, 0.2] }, true);
        addContainer(F, 2.1, ry2 + 1.0, -1.6, 'rack', 'armory');
      }
      // Guaranteed clean spot in the Deep Grotto for the cave's return rope-hoist shortcut (searches ring around altar so pillars/pools never suppress it)
      const tryBot = (lx, lz, clr = 0.55) => {
        const [bx, bz] = F.P(lx, lz), by = openSpot(bx, bz, ay, clr);
        if (by === null) return null;
        const ry = Math.atan2(sp.x - bx, sp.z - bz);
        const lnx = bx + Math.sin(ry) * 1.45, lnz = bz + Math.cos(ry) * 1.45;
        const lny = openSpot(lnx, lnz, by, 0.4);
        return { x: bx, y: by, z: bz, ry, landX: lny !== null ? lnx : sp.x, landY: lny ?? ay, landZ: lny !== null ? lnz : sp.z, landYaw: ry, destName: 'Deep Cave Grotto' };
      };
      deepShortcutBot = tryBot(-2.8, -1.8, 0.55);
      if (!deepShortcutBot) {
        outerSc: for (const rr of [3.5, 4.6, 5.6, 2.9]) {
          for (let k = 0; k < 12; k++) {
            const a = -2.1 + (k / 12) * Math.PI * 2;
            const lx = Math.cos(a) * rr, lz = Math.sin(a) * rr;
            // Stay clear of altar props (-2.3..2.4, -1.9..0.8)
            if (Math.abs(lx) < 2.2 && lz > -2.1 && lz < 1.3) continue;
            const cand = tryBot(lx, lz, 0.5);
            if (cand) { deepShortcutBot = cand; break outerSc; }
          }
        }
      }
      if (!deepShortcutBot) {
        const [bx, bz] = F.P(-2.8, -1.8), by = cave.floorAt(bx, bz, ay + 0.9) ?? ay;
        const ry = Math.atan2(sp.x - bx, sp.z - bz);
        deepShortcutBot = { x: bx, y: by, z: bz, ry, landX: bx + Math.sin(ry) * 1.35, landY: ay, landZ: bz + Math.cos(ry) * 1.35, landYaw: ry, destName: 'Deep Cave Grotto' };
      }
      groundLoot(sp.x, ay + 1.28, sp.z, 'armory', 1);
      // grand deep grotto demi-boss (Grotto Stone-Troll or Barrow Sovereign) + 1 deep cave escort
      const bAng = R() * Math.PI * 2, bR = 3.2;
      const bpx = sp.x + Math.cos(bAng) * bR, bpz = sp.z + Math.sin(bAng) * bR, bpy = openSpot(bpx, bpz, ay, 0.75) ?? ay;
      W.spawns.push({ x: bpx, z: bpz, y: bpy, zone: 'cave_boss', caveId: s.id, bossId: 'mb:cave:' + s.id, next: 0, indoor: true, boss: true });
      const eAng = bAng + Math.PI * 0.85, eR = 4.6;
      const ex = sp.x + Math.cos(eAng) * eR, ez = sp.z + Math.sin(eAng) * eR, ey = openSpot(ex, ez, ay, 0.55) ?? ay;
      W.spawns.push({ x: ex, z: ez, y: ey, zone: 'cave_deep', next: 0, indoor: true });
    } else if (sp.kind === 'mid' && !campPlaced) {
      // discarded miner's camp near the first chamber
      campPlaced = true;
      const cy = openSpot(sp.x, sp.z, sp.y, 0.7) ?? sp.y;
      for (let i = 0; i < 6; i++) {
        const a2 = i / 6 * 6.28;
        B.box('rock', sp.x + Math.cos(a2) * 0.65, cy + 0.1, sp.z + Math.sin(a2) * 0.65, 0.3, 0.22, 0.26, a2, { col: [0.5, 0.48, 0.46, 0.25] });
      }
      B.box('emis', sp.x, cy + 0.12, sp.z, 0.58, 0.18, 0.58, 0.4, { col: [1, 0.48, 0.12, 1] });
      W.braziers.push(addLight(sp.x, cy + 1.1, sp.z, 0xff8232, 11, 1.25));
      addFire(sp.x, cy, sp.z, 'camp');
      const [kx, kz] = F.P(-1.7, 0.8), ky = openSpot(kx, kz, cy, 0.5);
      if (ky !== null) pCrate(F, -1.7, 0.8, ky, 'military', true);
      const [bx2, bz2] = F.P(1.6, -1.1), by2 = openSpot(bx2, bz2, cy, 0.5);
      if (by2 !== null) pBarrel(F, 1.6, -1.1, by2, 'house', true);
      groundLoot(sp.x + 1.1, cy + 0.05, sp.z + 1.2, 'military', 0.8);
      W.spawns.push({ x: sp.x + 2.2, z: sp.z - 2.0, y: cy, zone: 'cave', next: 0, indoor: true });
    } else {
      // 'loot' and 'lair' chambers: supply crates/barrels, treasure chest, occasional ancient brazier, bones & enemies
      const cy = openSpot(sp.x, sp.z, sp.y, 0.6) ?? sp.y;
      if (sp.kind === 'loot') {
        pChest(F, 0, 0, cy, 0, R() < 0.5 ? 'crypt' : 'military');
        const [kx, kz] = F.P(-1.4, 0.9), ky = openSpot(kx, kz, cy, 0.45);
        if (ky !== null) pCrate(F, -1.4, 0.9, ky, R() < 0.5 ? 'military' : 'house', true);
        const [bx2, bz2] = F.P(1.4, -0.8), by2 = openSpot(bx2, bz2, cy, 0.45);
        if (by2 !== null) pBarrel(F, 1.4, -0.8, by2, 'house', true);
        groundLoot(sp.x + (R() - 0.5) * 2.2, cy + 0.05, sp.z + (R() - 0.5) * 2.2, 'military', 0.65);
      } else {
        const [kx, kz] = F.P(-1.5, -1.2), ky = openSpot(kx, kz, cy, 0.45);
        if (ky !== null) pCrate(F, -1.5, -1.2, ky, 'military', R() < 0.7);
        groundLoot(sp.x + (R() - 0.5) * 2.4, cy + 0.05, sp.z + (R() - 0.5) * 2.4, sp.deep ? 'crypt' : 'military', 0.55);
      }
      if (R() < 0.45) {
        const [bx, bz] = F.P(2.1, 1.5), by = openSpot(bx, bz, cy, 0.5);
        if (by !== null) brazier(bx, bz, by);
      }
      const zone = (sp.deep || sp.kind === 'lair') ? 'cave_deep' : 'cave';
      const cnt = sp.kind === 'lair' ? 2 : (R() < 0.65 ? 2 : 1);
      for (let k = 0; k < cnt; k++) {
        const gx = sp.x + (R() - 0.5) * 4.2, gz = sp.z + (R() - 0.5) * 4.2, gy = openSpot(gx, gz, cy, 0.5) ?? cy;
        W.spawns.push({ x: gx, z: gz, y: gy, zone, next: 0, indoor: true });
      }
    }
  }
  // Guaranteed Rope-Hoist Shortcut at the end of EVERY cave (Deep Cave Grotto <-> Cave Entrance)
  if (deepShortcutBot) {
    const cap1 = cave.caps[Math.min(1, cave.caps.length - 1)];
    const tmx = (cap1.a[0] + cap1.b[0]) * 0.5, tmz = (cap1.a[2] + cap1.b[2]) * 0.5, tmy = (cap1.fa + cap1.fb) * 0.5;
    const tvx = cap1.b[0] - cap1.a[0], tvz = cap1.b[2] - cap1.a[2], tvl = Math.hypot(tvx, tvz) || 1;
    const tpx = -tvz / tvl, tpz = tvx / tvl;
    const offS = Math.min(1.45, cap1.r * 0.46);
    let topX = tmx + tpx * offS, topZ = tmz + tpz * offS, topY = openSpot(topX, topZ, tmy, 0.45);
    if (topY === null) { topX = tmx - tpx * offS; topZ = tmz - tpz * offS; topY = openSpot(topX, topZ, tmy, 0.45); }
    if (topY === null) { topX = tmx; topZ = tmz; topY = openSpot(tmx, tmz, tmy, 0.3) ?? (cave.floorAt(tmx, tmz, tmy + 0.9) ?? tmy); }
    const topRy = Math.atan2(tmx - topX, tmz - topZ);
    const landY = openSpot(tmx, tmz, tmy, 0.4) ?? topY;
    const outYaw = Math.atan2(-tvx, -tvz); // face outward toward cave mouth daylight on arrival
    const caveKey = (s.id ?? ('cave_' + Math.round(c.x) + '_' + Math.round(c.z))) + ':rope_shortcut';
    addShortcutPair({
      id: caveKey,
      style: 'rope',
      name: 'Cave Rope-Hoist',
      lockedLabel: 'Rope-Hoist (drop rope from deep grotto)',
      unlockLabel: 'Drop rope hoist — unlock shortcut to Cave Entrance',
      toBotLabel: 'Descend Rope-Hoist to Deep Grotto',
      toTopLabel: 'Climb Rope-Hoist to Cave Entrance',
      top: { x: topX, y: topY, z: topZ, ry: topRy, landX: tmx, landY, landZ: tmz, landYaw: outYaw, destName: 'Cave Entrance' },
      bot: deepShortcutBot,
    });
  }
  for (const m of cave.mushrooms) groundItem(m.x, m.y, m.z, 'glowcap');
  W.places.push({ name: 'Cave', x: c.x, z: c.z, small: true });
  yield;
}

// ======================= mountain mineshafts (mines.js) =======================
const MINES = new Map();
export function mineEntrances(ri, rj) {
  const key = ri + ',' + rj; if (MINES.has(key)) return MINES.get(key);
  const rec = regionPlan(ri, rj), r = rng(seedOf(ri, rj, 211)), out = [], x0 = ri * REGION, z0 = rj * REGION;
  // Probe region mountain coverage so mountain ranges get 1 mine (or 2 on heavy alpine ranges)
  let maxMtn = 0; const mb = {};
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    biomeAt(x0 + (0.12 + i * 0.25) * REGION, z0 + (0.12 + j * 0.25) * REGION, mb);
    if (mb.mtn > maxMtn) maxMtn = mb.mtn;
  }
  const want = maxMtn >= 0.45 ? 2 : maxMtn >= 0.20 ? 1 : 0;
  if (!want) { MINES.set(key, out); return out; }
  const caves = caveEntrances(ri, rj);
  // Search mountain foothills / lower mountainside first (walkable approach, high mountain massif rising behind it!)
  const pickTier = (minH, maxH, minSl, maxSl, maxDrop14, minRise40, tries) => {
    const cands = [];
    for (let k = 0; k < tries; k++) {
      const x = x0 + 70 + r() * (REGION - 140), z = z0 + 70 + r() * (REGION - 140);
      biomeAt(x, z, mb);
      const h = baseH(x, z);
      if (h < minH || h > maxH || exactWaterDist(x, z) < 32) continue;
      const gx = (baseH(x + 3, z) - baseH(x - 3, z)) / 6, gz = (baseH(x, z + 3) - baseH(x, z - 3)) / 6, sl = Math.hypot(gx, gz);
      if (sl < minSl || sl > maxSl) continue;
      const ux = gx / sl, uz = gz / sl; // uphill into the mountain
      const rise16 = baseH(x + ux * 16, z + uz * 16) - h;
      const rise40 = baseH(x + ux * 40, z + uz * 40) - h;
      const rise80 = baseH(x + ux * 80, z + uz * 80) - h;
      if (rise16 < 5.0 || rise40 < minRise40 || rise80 < minRise40 + 4.0) continue;
      // Ensure the mountain massif behind is genuinely mountainous (even if the adit itself is at the lower foothill edge)
      biomeAt(x + ux * 60, z + uz * 60, mb);
      if (mb.mtn < 0.20) continue;
      // Ensure downhill approach in front of the entrance is gentle & walkable (no cliff drop-off!)
      const drop8 = h - baseH(x - ux * 8, z - uz * 8);
      const drop14 = h - baseH(x - ux * 14, z - uz * 14);
      if (drop8 < 1.0 || drop8 > maxDrop14 * 0.62 || drop14 > maxDrop14) continue;
      if (rec.sites.some((s) => s.kind !== 'mine' && Math.hypot(s.x - x, s.z - z) < (s.reach || s.r) + 42)) continue;
      if (caves.some((c) => Math.hypot(c.x - x, c.z - z) < 90)) continue;
      // Score strongly prefers lower foothills (20..40m), moderate mouth cut slope (~0.48), gentle approach & tall mountain cover behind
      const hIdeal = Math.abs(h - 28);
      const slIdeal = Math.abs(sl - 0.48);
      const sc = Math.min(rise80, 90) * 0.12 + Math.min(rise40, 45) * 0.14 - hIdeal * 0.22 - slIdeal * 6.0 - drop14 * 0.35;
      cands.push({ x, z, y: h, ry: Math.atan2(-gx, -gz), slope: sl, sc });
    }
    cands.sort((a, b) => b.sc - a.sc);
    for (const c of cands) {
      if (out.length >= want) break;
      if (out.some((m) => Math.hypot(m.x - c.x, m.z - c.z) < 340)) continue;
      out.push({ id: key + ':mine' + out.length, seed: seedOf(ri, rj, 211 + out.length * 37), x: c.x, z: c.z, y: c.y, ry: c.ry, slope: c.slope, region: key });
    }
  };
  pickTier(14, 52, 0.32, 0.72, 8.8, 12.0, 900);
  if (out.length < want) pickTier(12, 74, 0.30, 0.82, 10.8, 9.0, 700);
  MINES.set(key, out); return out;
}

export function mineSpot(c) {
  if (c._spot !== undefined) return c._spot;
  const x0 = c.x0 ?? (c.x0 = c.x), z0 = c.z0 ?? (c.z0 = c.z);
  const others = W.plan.sites.filter((q) => q.kind !== 'mine' && q.kind !== 'cave' && Math.hypot(q.x - x0, q.z - z0) < 340);
  const search = (maxSl, maxH, minRise40, maxBelow14) => {
    let best = null, bs = -1e9;
    for (let k = 0; k < 120; k++) {
      const a = k * 2.39996, rr = k ? 4 + Math.sqrt(k) * 5.0 : 0, x = x0 + Math.cos(a) * rr, z = z0 + Math.sin(a) * rr, h = rawH(x, z);
      const gx = (rawH(x + 2.5, z) - rawH(x - 2.5, z)) / 5, gz = (rawH(x, z + 2.5) - rawH(x, z - 2.5)) / 5, sl = Math.hypot(gx, gz);
      if (sl < 0.30 || sl > maxSl || h < 11 || h > maxH) continue;
      const ux = gx / sl, uz = gz / sl;
      const rise14 = rawH(x + ux * 14, z + uz * 14) - h, rise40 = rawH(x + ux * 40, z + uz * 40) - h;
      const below6 = h - rawH(x - ux * 6, z - uz * 6), below14 = h - rawH(x - ux * 14, z - uz * 14);
      if (rise14 < 4.2 || rise40 < minRise40 || below6 < 0.8 || below6 > maxBelow14 * 0.52 || below14 > maxBelow14) continue;
      if (roadDist(x, z) < 12 || occAt(x, z) || occAt(x + ux * 10, z + uz * 10)) continue;
      if (others.some((q) => Math.hypot(q.x - x, q.z - z) < (q.reach || q.r) + 32)) continue;
      const sc = Math.min(rise40, 45) * 0.14 - Math.abs(sl - 0.48) * 5.0 - Math.max(0, h - 46) * 0.18 - below14 * 0.25 - rr * 0.015;
      if (sc > bs) { bs = sc; best = { x, z, y: h, ry: Math.atan2(-gx, -gz) }; }
    }
    return best;
  };
  return search(0.80, 76, 10.5, 9.8) || search(0.92, 88, 7.5, 12.0);
}

// Wooden iron-banded ore minecart (overflowing with dark rock & amber ore glints)
function minecart(x, y, z, ry, full = true, shade = 0.25) {
  const F = frame(x, z, ry);
  const wood = [0.62, 0.46, 0.32, shade], iron = [0.22, 0.23, 0.26, shade];
  // chassis & 4 flanged iron wheels
  lbox(F, 'timber', 0, y + 0.26, 0, 1.02, 0.12, 1.55, { col: wood });
  for (const sx of [-0.46, 0.46]) for (const sz of [-0.52, 0.52]) {
    lbox(F, 'metal', sx, y + 0.16, sz, 0.12, 0.32, 0.32, { col: iron });
  }
  // timber tub walls & iron straps (front/back planks butted cleanly inside left/right planks)
  lbox(F, 'planks', 0, y + 0.68, -0.74, 0.95, 0.72, 0.09, { col: wood });
  lbox(F, 'planks', 0, y + 0.68, 0.74, 0.95, 0.72, 0.09, { col: wood });
  lbox(F, 'planks', -0.52, y + 0.68, 0, 0.09, 0.72, 1.57, { col: wood });
  lbox(F, 'planks', 0.52, y + 0.68, 0, 0.09, 0.72, 1.57, { col: wood });
  for (const bandY of [0.46, 0.88]) {
    lbox(F, 'metal', 0, y + bandY, 0, 1.14, 0.06, 1.60, { col: iron });
  }
  if (full) {
    lbox(F, 'rock', 0, y + 0.92, 0, 0.86, 0.38, 1.28, { col: [0.34, 0.33, 0.35, shade] });
    lbox(F, 'rock', -0.15, y + 1.12, 0.14, 0.55, 0.26, 0.75, { rot: 0.35, col: [0.28, 0.28, 0.30, shade] });
    lbox(F, 'white', 0.16, y + 1.18, -0.18, 0.20, 0.16, 0.20, { rot: 0.5, col: [1.0, 0.76, 0.28, 2] });
    lbox(F, 'white', -0.22, y + 1.14, 0.26, 0.16, 0.14, 0.16, { rot: 1.1, col: [0.94, 0.50, 0.24, 2] });
  }
  addCol(x, z, 0.58, 0.82, ry, y, y + 1.15);
}

// Eerie violet-lit stone brazier for the Ossuary Sanctum
function violetBrazier(x, z, y) {
  B.cyl('stone', x, y, z, 0.38, 0.35, 6, { top: true, col: [0.44, 0.40, 0.52, 0.25] });
  B.cyl('stone', x, y + 0.35, z, 0.20, 0.95, 6, { col: [0.40, 0.36, 0.48, 0.25], r2: 0.28 });
  B.cyl('metal', x, y + 1.25, z, 0.34, 0.34, 6, { col: [0.20, 0.18, 0.26, 0.3], r2: 0.54 });
  B.box('emis', x, y + 1.66, z, 0.52, 0.34, 0.52, 0.785, { col: [0.68, 0.32, 1.0, 2] });
  addCol(x, z, 0.42, 0.42, 0, y, y + 1.75);
  W.braziers.push(addLight(x, y + 2.15, z, 0x9955ff, 13, 1.3));
}

function* mineSite(s) {
  const c = s.mine;
  c.x0 = c.x0 ?? c.x; c.z0 = c.z0 ?? c.z;
  const spot = c._spot !== undefined ? c._spot : (c._spot = mineSpot(c));
  if (!spot) return;
  Object.assign(c, spot);
  s.x = spot.x; s.z = spot.z;
  const facing = c.ry + Math.PI;
  const mine = new MineDungeon(c.seed ?? siteSeed(s), c.x, c.z, facing, (x, z) => rawH(x, z), { id: s.id, lazy: true, surfaceAt: surfaceH });
  let hole = null;
  s.onUnload = () => {
    if (hole) removeTerrainHole(hole);
    const i = LIVE_CAVES.indexOf(mine); if (i >= 0) LIVE_CAVES.splice(i, 1);
    if (mine.bounds) { const b = mine.bounds; terrainEvents.changed?.(b.x0 - 4, b.z0 - 4, b.x1 + 4, b.z1 + 4); }
    G.clearMineCreatures?.(mine);
    mine.dispose();
  };
  yield;
  yield* mine.build();
  ownScene(mine.mesh); if (mine.deco) ownScene(mine.deco);
  spawnCaveOreVeins(mine, R, c.seed ?? siteSeed(s), true);
  LIVE_CAVES.push(mine);
  { const b = mine.bounds; terrainEvents.changed?.(b.x0 - 4, b.z0 - 4, b.x1 + 4, b.z1 + 4); }

  // Cut fine hillside hole where the mine adit breaks the mountain surface
  const m = mine.mouth, ax = m.b[0] - m.a[0], az = m.b[2] - m.a[2], al = Math.hypot(ax, az) || 1;
  const dx = ax / al, dz = az / al, px = -dz, pz = dx;
  const ex = [m.a[0], m.a[2], m.a[0] + ax * 1.8, m.a[2] + az * 1.8], pad = m.r + 5;
  hole = addTerrainHole({
    bbox: [Math.min(ex[0], ex[2]) - pad, Math.min(ex[1], ex[3]) - pad, Math.max(ex[0], ex[2]) + pad, Math.max(ex[1], ex[3]) + pad],
    val: (x, z, y) => mine.sdf(x, y, z) - 0.04,
    test: (x, z, y) => mine.sdf(x, y, z) < 0.04,
    floor: (x, z) => {
      const y = surfaceH(x, z);
      return mine.floorAt(x, z, y) ?? mine.floorAt(x, z, y - 1.4) ?? mine.floorAt(x, z, y - 2.6) ?? y;
    },
  });

  // Soft ambient cavern & Sanctum crystal lights from MineDungeon
  for (const l of mine.lights) addLight(l.x, l.y, l.z, l.color, l.range, l.int, false);

  const openSpot = (ox, oz, refY, clr = 0.65) => {
    const fy = mine.floorAt(ox, oz, refY + 0.9);
    if (fy === null || mine.sdf(ox, fy + Math.max(0.95, clr + 0.3), oz) > -clr) return null;
    return fy;
  };

  // ---------------- 2. Exterior Mountain Mine Portal ----------------
  const r0 = m.r - 0.35, cy = (t) => m.a[1] + (m.b[1] - m.a[1]) * t, roof = (t) => cy(t) + r0 / 1.04;
  let ps = 1.4;
  for (let t = 0; t <= 1.6; t += 0.04) if (surfaceH(m.a[0] + ax * t, m.a[2] + az * t) > roof(t) - 0.3) { ps = t; break; }
  const Px = m.a[0] + ax * ps, Pz = m.a[2] + az * ps;

  // Boulder scree framing the mountain cut cleanly (same rock-edge dress as caves)
  for (let k = 0; k < 7; k++) {
    const th = (k / 6 - 0.5) * Math.PI * 1.15, sc = 1.0 + R() * 0.85;
    const sx = sc * (1.1 + R() * 0.3), sy = sc * (0.75 + R() * 0.25), sz = sc * (0.9 + R() * 0.3);
    const sn = Math.sin(th), side = Math.abs(th) > 0.55, inn = 0.3 + R() * 0.7;
    const bx = Px + px * sn * (r0 + 0.4 + sx * 0.7) + dx * inn, bz = Pz + pz * sn * (r0 + 0.4 + sx * 0.7) + dz * inn, g = surfaceH(bx, bz);
    let by = cy(ps) + Math.cos(th) * (r0 / 1.04 + 0.35 + sy * 0.65);
    by = side ? clamp(by, g - sy * 0.5, g + sy * 0.25) : Math.max(by, roof(ps) + sy * 0.75, g - sy * 0.3);
    boulder(bx, by, bz, sx, sy, sz, Math.atan2(dx, dz) + (R() - 0.5) * 0.5, side);
  }
  for (let k = 0; k < 8; k++) {
    const fw = 1.5 + R() * 7.5, ac = (R() - 0.5) * (6 + fw), sc = 0.4 + R() * 0.6;
    const bx = Px + dx * fw + px * ac, bz = Pz + dz * fw + pz * ac;
    if (mine.sdf(bx, rawH(bx, bz), bz) < 0.6) continue;
    boulder(bx, rawH(bx, bz) - sc * 0.25, bz, sc * 1.2, sc * 0.75, sc, R() * 6.28, false);
  }

  // Heavy timber gantry portal right at the mouth threshold (+Z in frame points OUT of the mine)
  const portalX = Px - dx * 1.1, portalZ = Pz - dz * 1.1;
  const portalY = (mine.floorAt(portalX, portalZ, surfaceH(portalX, portalZ) + 0.4) ?? mine.floorAt(portalX, portalZ, surfaceH(portalX, portalZ) - 1.2) ?? (c.y - 0.15)) + 0.08;
  const outRy = Math.atan2(-dx, -dz);
  const PF = frame(portalX, portalZ, outRy);
  const oakCol = [0.54, 0.40, 0.27, 1], plankCol = [0.64, 0.48, 0.34, 1], railCol = [0.28, 0.30, 0.34, 1];
  // Solid timber wing-cribbing walls tucking cleanly into the hillside rock on both sides of the mouth (seals any terrain cut seam!)
  for (const sx of [-2.42, 2.42]) {
    lbox(PF, 'timber', sx, portalY + 1.85, -1.2, 0.46, 4.1, 2.8, { col: [0.46, 0.35, 0.24, 0.7] }, true);
  }
  // Overhead timber brow beam tucking back into the hillside above the mouth arch
  lbox(PF, 'timber', 0, portalY + 3.92, -1.05, 5.4, 0.48, 2.5, { col: [0.46, 0.35, 0.24, 0.7] });
  // Two thick oak gantry posts + heavy lintel beam + angled rain canopy roof + knee braces
  for (const sx of [-2.45, 2.45]) {
    const [gx, gz] = PF.P(sx, 0), gy = Math.min(portalY, surfaceH(gx, gz)) - 0.6;
    const postH = (portalY + 4.1) - gy;
    lbox(PF, 'timber', sx, gy + postH * 0.5, 0, 0.42, postH, 0.42, { col: oakCol }, true);
    // front canopy prop post
    const [fx2, fz2] = PF.P(sx, 2.1), fy2 = Math.min(portalY, surfaceH(fx2, fz2)) - 0.6;
    const fH = (portalY + 3.55) - fy2;
    lbox(PF, 'timber', sx, fy2 + fH * 0.5, 2.1, 0.28, fH, 0.28, { col: oakCol }, true);
    // pitched side canopy runner aligned smoothly under the stepped roof planks
    const [rx2, rz2] = PF.P(sx, 1.05);
    const rm = new THREE.Matrix4().compose(
      new THREE.Vector3(rx2, portalY + 3.84, rz2),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.atan2(0.20, 0.82), outRy, 0, 'YXZ')),
      new THREE.Vector3(1, 1, 1)
    );
    B.geo('timber', new THREE.BoxGeometry(0.22, 0.24, 2.24), rm, oakCol);
  }
  lbox(PF, 'timber', 0, portalY + 4.15, 0, 5.7, 0.44, 0.48, { col: oakCol });
  lbox(PF, 'timber', 0, portalY + 3.60, 2.1, 5.4, 0.30, 0.32, { col: oakCol });
  // Angled rain canopy planks stepping gently downward toward the front
  for (let k = 0; k < 4; k++) {
    const lz = -0.25 + k * 0.82, py = portalY + 4.35 - k * 0.20;
    lbox(PF, 'planks', 0, py, lz, 5.9, 0.14, 0.92, { col: plankCol });
  }
  // Wooden mine signpost beside portal
  lbox(PF, 'timber', -3.35, portalY + 1.35, 1.7, 0.16, 2.7, 0.16, { col: oakCol }, true);
  lbox(PF, 'planks', -3.35, portalY + 2.35, 1.7, 1.35, 0.62, 0.10, { rot: 0.22, col: plankCol });
  lbox(PF, 'metal', -3.35, portalY + 2.38, 1.77, 0.62, 0.12, 0.04, { rot: 0.22, col: railCol });

  // Raised timber ore-loading deck extending from -1.4m inside the mouth out to +6.2m (seamless bridge into rock floor + room for twin shortcut hoists)
  const deckStart = -1.4, deckEnd = 6.2, deckLen = deckEnd - deckStart, deckW = 5.8, deckZ = (deckStart + deckEnd) * 0.5;
  lbox(PF, 'planks', 0, portalY - 0.08, deckZ, deckW, 0.18, deckLen, { col: plankCol });
  const [dcx, dcz] = PF.P(0, deckZ);
  addFloor(dcx, dcz, deckW * 0.5, deckLen * 0.5, outRy, portalY + 0.01);
  // Stilt posts anchoring loading deck down into mountain slope
  for (const sx of [-2.6, 0, 2.6]) for (const sz of [1.2, 3.8, 6.0]) {
    const [stx, stz] = PF.P(sx, sz), sg = surfaceH(stx, stz) - 0.8;
    const sh = (portalY - 0.1) - sg;
    if (sh > 0.2) lbox(PF, 'timber', sx, sg + sh * 0.5, sz, 0.26, sh, 0.26, { col: oakCol });
  }
  // Walkable timber access stairs descending from the front center of the loading deck straight down onto the mountainside!
  const stairW = 2.4, stepRun = 0.52, stepRise = 0.28;
  let stairEndZ = deckEnd;
  for (let si = 0; si < 24; si++) {
    const sz = deckEnd + 0.26 + si * stepRun;
    const sy = portalY - (si + 1) * stepRise;
    const [stx, stz] = PF.P(0, sz);
    const sg = surfaceH(stx, stz);
    if (sy < sg - 0.18) break;
    stairEndZ = sz + 0.35;
    lbox(PF, 'planks', 0, sy - 0.06, sz, stairW, 0.14, stepRun + 0.08, { col: plankCol });
    addFloor(stx, stz, stairW * 0.5, stepRun * 0.55, outRy, sy + 0.01);
    // Support posts under stair stringers every 3 steps
    if (si % 3 === 2 || sy - sg < 0.65) {
      for (const sx of [-stairW * 0.44, stairW * 0.44]) {
        const [px3, pz3] = PF.P(sx, sz), pg = surfaceH(px3, pz3) - 0.6;
        const ph = (sy - 0.1) - pg;
        if (ph > 0.15) lbox(PF, 'timber', sx, pg + ph * 0.5, sz, 0.18, ph, 0.18, { col: oakCol });
      }
    }
  }
  if (stairEndZ > deckEnd + 0.4) {
    // Flanking timber stair railings
    const sLen = stairEndZ - deckEnd, sDrop = (sLen / stepRun) * stepRise;
    const sMidZ = (deckEnd + stairEndZ) * 0.5, sMidY = portalY - sDrop * 0.5 + 0.92;
    const railAng = Math.atan2(sDrop, sLen);
    for (const sx of [-stairW * 0.48, stairW * 0.48]) {
      const [rx3, rz3] = PF.P(sx, sMidZ);
      const rm2 = new THREE.Matrix4().compose(
        new THREE.Vector3(rx3, sMidY, rz3),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(railAng, outRy, 0, 'YXZ')),
        new THREE.Vector3(1, 1, 1)
      );
      B.geo('timber', new THREE.BoxGeometry(0.11, 0.11, Math.hypot(sLen, sDrop) + 0.2), rm2, oakCol);
      lbox(PF, 'timber', sx, portalY + 0.45, deckEnd, 0.13, 1.0, 0.13, { col: oakCol }, true);
      lbox(PF, 'timber', sx, portalY - sDrop + 0.45, stairEndZ - 0.15, 0.13, 1.0, 0.13, { col: oakCol }, true);
    }
  }
  // Iron minecart tracks (non-solid) + timber crossties extending out onto loading deck (clear center path to stairs!)
  for (const sx of [-0.52, 0.52]) lbox(PF, 'metal', sx, portalY + 0.04, 2.2, 0.08, 0.05, 7.2, { col: railCol });
  for (let lz = -1.2; lz <= 5.6; lz += 1.0) lbox(PF, 'timber', 0, portalY + 0.02, lz, 1.5, 0.05, 0.15, { col: oakCol });
  // Parked ore minecart tucked cleanly on the right side of the deck (keeping central walk-in lane completely clear!)
  const [mcx, mcz] = PF.P(1.95, 3.35);
  minecart(mcx, portalY + 0.06, mcz, outRy + 0.18, true, 1);
  const [lpx, lpz] = PF.P(3.2, 1.9);
  lantern(lpx, lpz, Math.max(portalY, surfaceH(lpx, lpz) - 0.1), outRy - 1.2, true);
  pCrate(PF, -2.15, 2.4, portalY + 0.01, 'mine', true);
  pBarrel(PF, -2.15, 3.25, portalY + 0.01, 'mine', true);
  const [wpx, wpz] = PF.P(2.2, 1.55);
  woodpile(wpx, wpz, portalY + 0.01, outRy + 0.4);
  const [pkx, pkz] = PF.P(1.4, 1.5);
  groundItem(pkx, portalY + 0.05, pkz, 'pickaxe');
  const [shx, shz] = PF.P(-1.55, 1.7);
  groundItem(shx, portalY + 0.05, shz, 'shovel');

  const [sex, sez] = PF.P(0, stairEndZ + 1.5);
  const om = m.r + 7.5;
  occMark(
    Math.min(ex[0], ex[2], dcx, sex) - om, Math.min(ex[1], ex[3], dcz, sez) - om,
    Math.max(ex[0], ex[2], dcx, sex) + om, Math.max(ex[1], ex[3], dcz, sez) + om
  );
  yield;

  // ---------------- 3. Interior Mineshaft Dressing (mine.mineDrifts & mine.mineSpots) ----------------
  const archCol = [0.46, 0.36, 0.25, 0.22], tieCol = [0.42, 0.33, 0.24, 0.20], inRailCol = [0.30, 0.32, 0.36, 0.25];
  let sconceAcc = 8, cartsPlaced = 0;
  for (let di = 0; di < mine.mineDrifts.length; di++) {
    const dr = mine.mineDrifts[di];
    const vx = dr.b[0] - dr.a[0], vz = dr.b[2] - dr.a[2], segLen = Math.hypot(vx, vz) || 1;
    const ry = Math.atan2(vx, vz), px2 = -vz / segLen, pz2 = vx / segLen;
    const mx = (dr.a[0] + dr.b[0]) * 0.5, mz = (dr.a[2] + dr.b[2]) * 0.5, fy = (dr.fa + dr.fb) * 0.5;

    // Timber support frame roughly every ~6m along worked drifts (tucked tight against walls so 3.5m+ center stays open!)
    const nFrames = segLen > 7.2 ? 2 : 1;
    for (let fi = 0; fi < nFrames; fi++) {
      const t = nFrames === 1 ? 0.5 : (fi === 0 ? 0.28 : 0.78);
      const fx3 = lerp(dr.a[0], dr.b[0], t), fz3 = lerp(dr.a[2], dr.b[2], t), fBase = lerp(dr.fa, dr.fb, t);
      const halfW = dr.main ? Math.max(1.92, dr.r * 0.82) : Math.max(1.78, dr.r * 0.84);
      const archH = clamp(dr.r * 1.40, 2.7, 3.6);
      const lx = fx3 - px2 * halfW, lz = fz3 - pz2 * halfW, rx3 = fx3 + px2 * halfW, rz3 = fz3 + pz2 * halfW;
      const fL = mine.floorAt(lx, lz, fBase + 0.8) ?? fBase;
      const fR = mine.floorAt(rx3, rz3, fBase + 0.8) ?? fBase;
      const topY = Math.max(fL, fR) + archH, beamBot = topY - 0.12;
      B.box('timber', lx, (fL - 0.25 + beamBot) * 0.5, lz, 0.22, beamBot - (fL - 0.25), 0.22, ry, { col: archCol });
      B.box('timber', rx3, (fR - 0.25 + beamBot) * 0.5, rz3, 0.22, beamBot - (fR - 0.25), 0.22, ry, { col: archCol });
      B.box('timber', fx3, topY, fz3, halfW * 2 + 0.45, 0.24, 0.26, ry, { col: archCol });
      addCol(lx, lz, 0.12, 0.12, ry, fL, topY);
      addCol(rx3, rz3, 0.12, 0.12, ry, fR, topY);

      // Warm lantern sconce on main haulage frames roughly every ~18 m
      if (dr.main && fi === 0) {
        sconceAcc += segLen;
        if (sconceAcc >= 18) {
          sconceAcc = 0;
          const side = (di & 1) ? 1 : -1;
          const sx3 = fx3 + px2 * side * (halfW - 0.26), sz3 = fz3 + pz2 * side * (halfW - 0.26), sy3 = Math.max(fL, fR) + 2.2;
          const bx3 = fx3 + px2 * side * (halfW - 0.18), bz3 = fz3 + pz2 * side * (halfW - 0.18);
          B.box('metal', bx3, sy3 + 0.22, bz3, 0.22, 0.06, 0.06, ry, { col: inRailCol });
          B.box('metal', sx3, sy3 + 0.14, sz3, 0.10, 0.22, 0.10, ry, { col: inRailCol });
          B.box('emis', sx3, sy3, sz3, 0.18, 0.24, 0.18, ry + 0.785, { col: [1, 0.70, 0.28, 2] });
          addLight(sx3, sy3, sz3, 0xffa64d, 11, 0.95, true);
        }
      }
    }

    // Iron minecart rails (flush, non-solid) + timber crossties along main haulage drifts
    if (dr.main) {
      const midF = mine.floorAt(mx, mz, fy + 0.8) ?? fy;
      const DF = frame(mx, mz, ry);
      const pitch = Math.atan2(dr.fb - dr.fa, segLen);
      // 2 iron rails (slightly stepped per sub-segment to hug gentle slopes cleanly)
      const subN = Math.max(2, Math.ceil(segLen / 2.2));
      for (let si = 0; si < subN; si++) {
        const t = (si + 0.5) / subN;
        const sx4 = lerp(dr.a[0], dr.b[0], t), sz4 = lerp(dr.a[2], dr.b[2], t), sf = mine.floorAt(sx4, sz4, lerp(dr.fa, dr.fb, t) + 0.7) ?? lerp(dr.fa, dr.fb, t);
        const SF = frame(sx4, sz4, ry);
        lbox(SF, 'metal', -0.52, sf + 0.04, 0, 0.07, 0.05, segLen / subN, { col: inRailCol });
        lbox(SF, 'metal', 0.52, sf + 0.04, 0, 0.07, 0.05, segLen / subN, { col: inRailCol });
      }
      for (let dist = 0.5; dist < segLen; dist += 1.25) {
        const t = dist / segLen;
        const tx = lerp(dr.a[0], dr.b[0], t), tz = lerp(dr.a[2], dr.b[2], t), tf = mine.floorAt(tx, tz, lerp(dr.fa, dr.fb, t) + 0.7) ?? lerp(dr.fa, dr.fb, t);
        B.box('timber', tx, tf + 0.02, tz, 1.46, 0.045, 0.14, ry, { col: tieCol });
      }
      // 2-3 parked wooden ore minecarts tucked onto wide sides, clear of central passage
      if (cartsPlaced < 3 && di > 1 && di % 4 === 2 && Math.abs(pitch) < 0.25) {
        const side = cartsPlaced % 2 === 0 ? 1 : -1;
        const [cx3, cz3] = DF.P(side * 1.45, 0);
        const cy3 = openSpot(cx3, cz3, midF, 0.65);
        if (cy3 !== null) { minecart(cx3, cy3, cz3, ry, true, 0.25); cartsPlaced++; }
      }
    }
  }

  // Mine shaft & side-drift work spots: 'mine' chests, crates, barrels, pickaxes/shovels & 'mine_shaft' undead miners
  for (const sp of mine.mineSpots) {
    const cy = openSpot(sp.x, sp.z, sp.y, 0.5) ?? sp.y;
    const F = frame(sp.x, sp.z, R() * 6.28);
    if (sp.kind === 'side') {
      pChest(F, 0, -1.2, cy, 0, 'mineshaft');
      const [kx, kz] = F.P(-1.5, 0.6), ky = openSpot(kx, kz, cy, 0.45);
      if (ky !== null) pCrate(F, -1.5, 0.6, ky, 'mine', true);
      const [bx2, bz2] = F.P(1.5, 0.4), by2 = openSpot(bx2, bz2, cy, 0.45);
      if (by2 !== null) pBarrel(F, 1.5, 0.4, by2, 'mine', true);
      groundItem(sp.x + 0.9, cy + 0.05, sp.z - 0.8, R() < 0.6 ? 'pickaxe' : 'shovel');
      groundLoot(sp.x - 0.7, cy + 0.05, sp.z + 0.9, 'mineshaft', 0.8);
      for (let k = 0; k < 2; k++) {
        const gx = sp.x + (R() - 0.5) * 3.2, gz = sp.z + (R() - 0.5) * 3.2, gy = openSpot(gx, gz, cy, 0.5) ?? cy;
        W.spawns.push({ x: gx, z: gz, y: gy, zone: 'mine_shaft', next: 0, indoor: true });
      }
    } else {
      // Keep main haulage shaft walkway clear of mid-tunnel crates; drop loose tools beside the track instead
      if (R() < 0.65) groundItem(sp.x + 0.9, cy + 0.05, sp.z, R() < 0.5 ? 'pickaxe' : 'shovel');
      const gx = sp.x + (R() - 0.5) * 2.2, gz = sp.z + (R() - 0.5) * 2.2, gy = openSpot(gx, gz, cy, 0.5) ?? cy;
      W.spawns.push({ x: gx, z: gz, y: gy, zone: 'mine_shaft', next: 0, indoor: true });
    }
  }
  yield;

  // ---------------- 4. Stage 2 — Foreman's Hoist Hall (Mid-Boss Arena) ----------------
  if (mine.foremanSpot) {
    const fs = mine.foremanSpot;
    const fy = openSpot(fs.x, fs.z, fs.y, 0.85) ?? fs.y;
    const FF = frame(fs.x, fs.z, mine.foremanYaw);
    const edgeD = Math.min(7.8, fs.r * 0.66);
    // Place the hoist frame on the side of the hall away from the breached cavern exit so the exit stays 100% unobstructed
    const [ppx, ppz] = FF.P(edgeD, 0), [pmx, pmz] = FF.P(-edgeD, 0);
    const exX = fs.x + Math.sin(mine.foremanExitYaw ?? mine.foremanYaw) * edgeD;
    const exZ = fs.z + Math.cos(mine.foremanExitYaw ?? mine.foremanYaw) * edgeD;
    const hs = Math.hypot(ppx - exX, ppz - exZ) >= Math.hypot(pmx - exX, pmz - exZ) ? 1 : -1;
    // Timber hoist frame & pulley scaffolding tucked on one side edge (leaving central arena wide open!)
    const [hx, hz] = FF.P(hs * edgeD, 0);
    const hy = openSpot(hx, hz, fy, 0.7) ?? fy;
    const HF = frame(hx, hz, mine.foremanYaw + hs * Math.PI * 0.5);
    const hoistCol = [0.46, 0.35, 0.24, 0.25];
    for (const sx of [-2.1, 2.1]) for (const sz of [-1.3, 1.3]) {
      lbox(HF, 'timber', sx, hy + 2.8, sz, 0.32, 5.6, 0.32, { col: hoistCol }, true);
    }
    // Raised hoist platform + overhead gantry crossbeams + pulley drum & iron crank
    lbox(HF, 'planks', 0, hy + 1.4, 0, 4.5, 0.16, 2.8, { col: [0.58, 0.44, 0.32, 0.25] }, true);
    addFloor(hx, hz, 2.2, 1.4, mine.foremanYaw + hs * Math.PI * 0.5, hy + 1.48, true);
    lbox(HF, 'timber', 0, hy + 5.55, -1.3, 4.7, 0.32, 0.28, { col: hoistCol });
    lbox(HF, 'timber', 0, hy + 5.55, 1.3, 4.7, 0.32, 0.28, { col: hoistCol });
    lbox(HF, 'timber', 0, hy + 5.35, 0, 0.36, 0.36, 3.0, { col: hoistCol });
    // Pulley drum & continuous hanging hoist cable from drum down to platform
    const [pdx, pdz] = HF.P(0, 0);
    B.cyl('timber', pdx, hy + 4.45, pdz, 0.42, 0.9, 8, { top: true, col: [0.50, 0.38, 0.26, 0.25] });
    B.box('metal', pdx, hy + 2.97, pdz, 0.08, 3.0, 0.08, 0, { col: inRailCol });
    // Parked ore cart, supply chest ('mine'), military weapon rack & pickaxe beside the hoist
    const [fcx, fcz] = FF.P(-hs * (edgeD - 0.6), -2.2), fcy = openSpot(fcx, fcz, fy, 0.65);
    if (fcy !== null) minecart(fcx, fcy, fcz, mine.foremanYaw + 0.35, true, 0.25);
    const [chx, chz] = FF.P(hs * (edgeD - 1.2), -3.4), chy = openSpot(chx, chz, fy, 0.55);
    if (chy !== null) pChest(FF, hs * (edgeD - 1.2), -3.4, chy, -1.4 * hs, 'mineshaft');
    const [wrx, wrz] = FF.P(hs * (edgeD - 1.0), 3.3), wry = openSpot(wrx, wrz, fy, 0.55);
    if (wry !== null) {
      lbox(FF, 'timber', hs * (edgeD - 1.0), wry + 1.0, 3.3, 0.22, 2.0, 1.7, { rot: -0.25 * hs, col: hoistCol }, true);
      addContainer(FF, hs * (edgeD - 1.3), wry + 1.0, 3.3, 'rack', 'mineshaft');
    }
    groundItem(fs.x + (hx - fs.x) * 0.6, fy + 0.05, fs.z + (hz - fs.z) * 0.6, 'pickaxe');
    // 3 flickering braziers dramatically lighting the Foreman's arena
    for (let k = 0; k < 3; k++) {
      const ba = mine.foremanYaw + 0.7 + k * ((Math.PI * 2) / 3);
      const br = Math.min(6.4, fs.r * 0.54);
      const bx = fs.x + Math.cos(ba) * br, bz = fs.z + Math.sin(ba) * br, by = openSpot(bx, bz, fy, 0.55);
      if (by !== null) brazier(bx, bz, by);
    }
    // Flanking soul-violet braziers framing the breached cavern exit behind the Foreman so the deeper route is immediately unmistakable!
    if (mine.foremanExitYaw !== undefined) {
      const ey = mine.foremanExitYaw, edx = Math.sin(ey), edz = Math.cos(ey), epx = -edz, epz = edx;
      const exD = Math.min(fs.r * 0.72, 8.8);
      for (const sd of [-1, 1]) {
        const bx = fs.x + edx * exD + epx * sd * 2.05, bz = fs.z + edz * exD + epz * sd * 2.05;
        const by = openSpot(bx, bz, fy, 0.45);
        if (by !== null) violetBrazier(bx, bz, by);
      }
    }
    // Mid-boss spawn: The Pit Foreman
    W.spawns.push({ x: fs.x, z: fs.z, y: fy, zone: 'mine_foreman', mineId: s.id, bossId: 'mb:foreman:' + s.id, next: 0, indoor: true, boss: true });
    // Shortcut 1: Mine Loading Deck (Left Hoist) <-> Foreman's Hoist Hall (unlocked by releasing the hoist winch!)
    const [topHx, topHz] = PF.P(-2.2, 5.0), [topLx, topLz] = PF.P(-0.7, 4.6);
    const [botHx, botHz] = FF.P(hs * (edgeD - 2.35), 0), botHy = openSpot(botHx, botHz, fy, 0.55) ?? fy;
    const [botLx, botLz] = FF.P(hs * (edgeD - 3.9), 0), botLy = openSpot(botLx, botLz, fy, 0.55) ?? fy;
    addShortcutPair({
      id: (s.id ?? ('mine_' + Math.round(c.x) + '_' + Math.round(c.z))) + ':hoist_foreman',
      style: 'hoist',
      name: "Foreman's Hoist",
      lockedLabel: "Foreman's Hoist (locked from below)",
      unlockLabel: 'Release hoist brake — unlock shortcut to Mine Entrance',
      toBotLabel: "Ride Hoist to Foreman's Hall",
      toTopLabel: 'Ride Hoist to Mine Entrance',
      top: { x: topHx, y: portalY + 0.02, z: topHz, ry: outRy + Math.PI * 0.5, landX: topLx, landY: portalY + 0.02, landZ: topLz, landYaw: outRy + Math.PI, destName: s.name + ' Entrance' },
      bot: { x: botHx, y: botHy, z: botHz, ry: mine.foremanYaw - hs * Math.PI * 0.5, landX: botLx, landY: botLy, landZ: botLz, landYaw: mine.foremanYaw - hs * Math.PI * 0.5, destName: "Foreman's Hoist Hall" },
    });
  }

  // ---------------- 5. Stage 3 — Massive Deep Cavern Dressing (mine.caveSpots) ----------------
  let campsPlaced = 0;
  for (const sp of mine.caveSpots) {
    const cy = openSpot(sp.x, sp.z, sp.y, 0.6) ?? sp.y;
    const F = frame(sp.x, sp.z, R() * 6.28);
    if (campsPlaced < 2 && sp.kind === 'loot') {
      // Collapsed deep explorer camp with campfire, crates, barrels & loot chest
      campsPlaced++;
      for (let i = 0; i < 6; i++) {
        const a2 = (i / 6) * 6.28;
        B.box('rock', sp.x + Math.cos(a2) * 0.68, cy + 0.10, sp.z + Math.sin(a2) * 0.68, 0.30, 0.22, 0.26, a2, { col: [0.46, 0.48, 0.50, 0.25] });
      }
      B.box('emis', sp.x, cy + 0.12, sp.z, 0.58, 0.18, 0.58, 0.4, { col: [1, 0.48, 0.12, 2] });
      W.braziers.push(addLight(sp.x, cy + 1.15, sp.z, 0xff8232, 12, 1.2));
      addFire(sp.x, cy, sp.z, 'camp');
      const [c2x, c2z] = F.P(0, -1.9), c2y = openSpot(c2x, c2z, cy, 0.5);
      if (c2y !== null) pChest(F, 0, -1.9, c2y, 0, 'deepcave');
      const [kx, kz] = F.P(-1.8, 1.1), ky = openSpot(kx, kz, cy, 0.45);
      if (ky !== null) pCrate(F, -1.8, 1.1, ky, 'mineshaft', true);
      const [bx2, bz2] = F.P(1.7, 0.9), by2 = openSpot(bx2, bz2, cy, 0.45);
      if (by2 !== null) pBarrel(F, 1.7, 0.9, by2, 'mine', true);
      groundLoot(sp.x + 1.2, cy + 0.05, sp.z - 1.1, 'deepcave', 0.85);
    } else if (sp.kind === 'loot') {
      const tbl = R() < 0.6 ? 'deepcave' : 'mineshaft';
      pChest(F, 0, 0, cy, 0, tbl);
      const [kx, kz] = F.P(-1.5, 0.9), ky = openSpot(kx, kz, cy, 0.45);
      if (ky !== null) pCrate(F, -1.5, 0.9, ky, 'mineshaft', true);
      const [bx2, bz2] = F.P(1.5, -0.9), by2 = openSpot(bx2, bz2, cy, 0.45);
      if (by2 !== null) pBarrel(F, 1.5, -0.9, by2, 'mine', true);
      groundLoot(sp.x + (R() - 0.5) * 2.4, cy + 0.05, sp.z + (R() - 0.5) * 2.4, tbl, 0.7);
      if (R() < 0.5) {
        const [bx, bz] = F.P(2.4, 1.6), by = openSpot(bx, bz, cy, 0.5);
        if (by !== null) brazier(bx, bz, by);
      }
    } else {
      const [kx, kz] = F.P(-1.6, -1.3), ky = openSpot(kx, kz, cy, 0.45);
      if (ky !== null) pCrate(F, -1.6, -1.3, ky, 'mineshaft', R() < 0.75);
      groundLoot(sp.x + (R() - 0.5) * 2.6, cy + 0.05, sp.z + (R() - 0.5) * 2.6, 'deepcave', 0.6);
    }
    const cnt = sp.kind === 'lair' ? 3 : 2;
    for (let k = 0; k < cnt; k++) {
      const gx = sp.x + (R() - 0.5) * 5.2, gz = sp.z + (R() - 0.5) * 5.2, gy = openSpot(gx, gz, cy, 0.5) ?? cy;
      W.spawns.push({ x: gx, z: gz, y: gy, zone: 'mine_deep', next: 0, indoor: true });
    }
  }
  for (const m2 of mine.mushrooms) groundItem(m2.x, m2.y, m2.z, 'glowcap');
  yield;

  // ---------------- 6. Stage 4 — The Ossuary Sanctum (Progression Boss #2 Arena) ----------------
  if (mine.bossSpot) {
    const bs = mine.bossSpot;
    const by0 = openSpot(bs.x, bs.z, bs.y, 1.0) ?? bs.y;
    const BF = frame(bs.x, bs.z, mine.bossYaw);
    // Flanking violet braziers at the outer threshold of the Ossuary Entry Gallery so the boss passage stands out clearly!
    if (mine.bossEntry) {
      const ea = mine.bossEntry.a, eb = mine.bossEntry.b;
      const evx = eb[0] - ea[0], evz = eb[2] - ea[2], evl = Math.hypot(evx, evz) || 1;
      const epx = -evz / evl, epz = evx / evl;
      for (const sd of [-1, 1]) {
        const bx = ea[0] + epx * sd * 1.95, bz = ea[2] + epz * sd * 1.95;
        const by = openSpot(bx, bz, ea[1], 0.45);
        if (by !== null) violetBrazier(bx, bz, by);
      }
    }
    // Ring of 4 eerie violet-lit stone braziers keeping the central 10 m radius completely open!
    const brazR = Math.max(10.4, Math.min(11.6, bs.r * 0.72));
    for (let k = 0; k < 4; k++) {
      const a = mine.bossYaw + k * (Math.PI * 0.5) + 0.35;
      const bx = bs.x + Math.cos(a) * brazR, bz = bs.z + Math.sin(a) * brazR;
      const by = openSpot(bx, bz, by0, 0.55) ?? by0;
      violetBrazier(bx, bz, by);
    }
    // Ancient carved bone-and-stone Ossuary Reliquary Altar at the back edge (dist ~11.2 m, outside central 10 m)
    const altD = Math.max(10.8, Math.min(12.2, bs.r * 0.76));
    const [ax2, az2] = BF.P(0, altD);
    const ay = openSpot(ax2, az2, by0, 0.6) ?? by0;
    const AF = frame(ax2, az2, mine.bossYaw + Math.PI);
    const darkStone = [0.36, 0.32, 0.44, 0.25], boneCol = [0.88, 0.84, 0.76, 0.28], runnerCol = [0.46, 0.16, 0.56, 0.3];
    lbox(AF, 'stone', 0, ay + 0.22, 0, 4.4, 0.44, 2.5, { col: darkStone }, true);
    lbox(AF, 'stone', 0, ay + 0.82, 0, 3.0, 0.80, 1.4, { col: [0.46, 0.42, 0.54, 0.25] }, true);
    lbox(AF, 'white', 0, ay + 1.25, 0, 3.1, 0.06, 1.46, { col: runnerCol });
    // Carved bone trim & flanking skull obelisks on the reliquary altar
    lbox(AF, 'white', 0, ay + 0.84, 0.72, 2.6, 0.14, 0.08, { col: boneCol });
    for (const sx of [-1.8, 1.8]) {
      lbox(AF, 'stone', sx, ay + 1.25, -0.4, 0.42, 2.5, 0.42, { col: darkStone }, true);
      lbox(AF, 'white', sx, ay + 2.62, -0.4, 0.30, 0.28, 0.30, { col: boneCol });
    }
    // Reliquary treasure: 'crypt' chest + 'armory' chest + rare ground loot
    const [c1x, c1z] = AF.P(-1.6, 1.5), c1y = openSpot(c1x, c1z, ay, 0.45);
    if (c1y !== null) pChest(AF, -1.6, 1.5, c1y, 0.2, 'crypt');
    const [c2x, c2z] = AF.P(1.6, 1.5), c2y = openSpot(c2x, c2z, ay, 0.45);
    if (c2y !== null) pChest(AF, 1.6, 1.5, c2y, -0.2, 'armory');
    groundLoot(ax2, ay + 1.32, az2, 'armory', 1);
    const [glx, glz] = AF.P(0.7, 0.0);
    groundLoot(glx, ay + 1.32, glz, 'crypt', 1);
    // Shortcut 2: Mine Loading Deck (Right Lift) <-> The Ossuary Sanctum (unlocked from deep inside the Sanctum!)
    let sbx = bs.x, sbz = bs.z, sby = by0, slx = bs.x, slz = bs.z, sly = by0, sbRy = mine.bossYaw;
    for (const angOff of [-2.35, 2.35, -1.75, 1.75, Math.PI]) {
      const a = mine.bossYaw + angOff, rr = Math.min(bs.r * 0.66, 9.6);
      const tx = bs.x + Math.sin(a) * rr, tz = bs.z + Math.cos(a) * rr, ty = openSpot(tx, tz, by0, 0.6);
      const lx = bs.x + Math.sin(a) * (rr - 1.85), lz = bs.z + Math.cos(a) * (rr - 1.85), ly = openSpot(lx, lz, by0, 0.55);
      if (ty !== null && ly !== null) { sbx = tx; sbz = tz; sby = ty; slx = lx; slz = lz; sly = ly; sbRy = Math.atan2(bs.x - tx, bs.z - tz); break; }
    }
    const [topOx, topOz] = PF.P(2.2, 5.0), [topOLx, topOLz] = PF.P(0.7, 4.6);
    addShortcutPair({
      id: (s.id ?? ('mine_' + Math.round(c.x) + '_' + Math.round(c.z))) + ':hoist_ossuary',
      style: 'lift',
      name: 'Sanctum Deep Lift',
      lockedLabel: 'Sanctum Deep Lift (locked from deep caverns)',
      unlockLabel: 'Pull winch — unlock Sanctum Shortcut to Mine Entrance',
      toBotLabel: 'Ride Lift to Ossuary Sanctum',
      toTopLabel: 'Ride Lift to Mine Entrance',
      top: { x: topOx, y: portalY + 0.02, z: topOz, ry: outRy - Math.PI * 0.5, landX: topOLx, landY: portalY + 0.02, landZ: topOLz, landYaw: outRy + Math.PI, destName: s.name + ' Entrance' },
      bot: { x: sbx, y: sby, z: sbz, ry: sbRy, landX: slx, landY: sly, landZ: slz, landYaw: sbRy, destName: 'The Ossuary Sanctum' },
    });
  }

  // ---------------- 7. Spawn Custom Mine Creatures & Ossuary Sovereign Boss ----------------
  mine.ready = true;
  G.spawnMineCreatures?.(mine, s);
  W.places.push({ name: s.name, x: c.x, z: c.z });
  yield;
}
// ======================= small pieces that bring a place to life =======================
const P3 = (F, lx, y, lz) => { const [x, z] = F.P(lx, lz); return [x, y, z]; };
const AWN = [[0.72, 0.22, 0.18], [0.22, 0.36, 0.62], [0.82, 0.68, 0.3], [0.3, 0.52, 0.3], [0.55, 0.3, 0.5], [0.85, 0.82, 0.74]];
const GOODS = { bread: [[0.72, 0.5, 0.26], [0.8, 0.6, 0.32]], meat: [[0.6, 0.18, 0.16], [0.75, 0.35, 0.3]], fruit: [[0.7, 0.12, 0.1], [0.3, 0.55, 0.2], [0.85, 0.65, 0.2]], cloth: [[0.3, 0.4, 0.7], [0.7, 0.25, 0.2], [0.85, 0.8, 0.65]], pot: [[0.6, 0.42, 0.3], [0.5, 0.5, 0.55]], fish: [[0.55, 0.6, 0.62], [0.45, 0.5, 0.55]], candle: [[0.95, 0.9, 0.7], [0.85, 0.75, 0.5]] };
const SHOPS = { bread: 'food', meat: 'food', fruit: 'food', fish: 'food', cloth: 'clothes', boot: 'clothes', candle: 'church', pot: 'market', ale: 'tavern', herb: 'church', smith: 'smith' };
export function lantern(x, z, y, ry = 0, light = false) {
  const c = Math.cos(ry), s = Math.sin(ry), [ax, az] = rotY(1, 0, c, s);
  B.box('timber', x, y + 1.6, z, 0.14, 3.2, 0.14, ry);
  B.box('timber', x + ax * 0.35, y + 3.12, z + az * 0.35, 0.7, 0.08, 0.08, ry);
  B.box('white', x + ax * 0.62, y + 2.83, z + az * 0.62, 0.26, 0.36, 0.26, ry, { col: [0.13, 0.12, 0.11, 1] });
  B.box('emis', x + ax * 0.62, y + 2.83, z + az * 0.62, 0.2, 0.27, 0.2, ry + 0.785, { col: [1, 0.72, 0.32, 1] });
  addCol(x, z, 0.1, 0.1, 0, y, y + 3.2);
  if (light) addLight(x + ax * 0.62, y + 2.6, z + az * 0.62, 0xffb060, 9, 0.75);
}
export function banner(x, y, z, ry, cols, h = 2.6, w = 1.1) {
  const F = frame(x, z, ry), c0 = [...cols[0], 1], c1 = [...cols[1], 1];
  lbox(F, 'timber', 0, y + 0.06, 0.12, w + 0.3, 0.08, 0.08);
  B.quad('cloth', P3(F, -w / 2, y - h, 0.1), P3(F, w / 2, y - h, 0.1), P3(F, w / 2, y, 0.1), P3(F, -w / 2, y, 0.1), [0, 0], [1, 2], null, c0);
  B.tri('cloth', P3(F, -w / 2, y - h, 0.1), P3(F, 0, y - h - 0.5, 0.1), P3(F, w / 2, y - h, 0.1), [0, 0], [0.5, 0.3], [1, 0], c0);
  B.quad('white', P3(F, -w * 0.13, y - h + 0.1, 0.13), P3(F, w * 0.13, y - h + 0.1, 0.13), P3(F, w * 0.13, y - 0.1, 0.13), P3(F, -w * 0.13, y - 0.1, 0.13), [0, 0], [1, 1], null, c1);
  B.quad('white', P3(F, -w * 0.4, y - h * 0.38, 0.135), P3(F, w * 0.4, y - h * 0.38, 0.135), P3(F, w * 0.4, y - h * 0.26, 0.135), P3(F, -w * 0.4, y - h * 0.26, 0.135), [0, 0], [1, 1], null, c1);
}
function bannerPole(x, z, y, ry, cols) {
  B.box('timber', x, y + 3, z, 0.16, 6, 0.16, 0); addCol(x, z, 0.1, 0.1, 0, y, y + 6);
  const [ox, oz] = rotY(0, 0.1, Math.cos(ry), Math.sin(ry)); banner(x + ox, y + 5.8, z + oz, ry, cols, 3, 1.1);
  B.cone('white', x, y + 6, z, 0.12, 0.3, 4, { col: [0.75, 0.62, 0.3, 1] });
}
function sign(F, lx, y, lz, kind) {
  lbox(F, 'timber', lx, y, lz + 0.55, 0.08, 0.08, 1.1, { col: [0.5, 0.45, 0.4, 1] });
  lbox(F, 'timber', lx, y - 0.3, lz + 0.1, 0.08, 0.6, 0.08);
  lbox(F, 'planks', lx, y - 0.45, lz + 0.78, 0.06, 0.62, 0.78, { col: [0.75, 0.6, 0.45, 1] });
  const EM = { bread: [0.78, 0.52, 0.22], ale: [0.85, 0.68, 0.2], meat: [0.7, 0.18, 0.16], cloth: [0.28, 0.38, 0.72], boot: [0.35, 0.24, 0.16], candle: [0.95, 0.9, 0.72], pot: [0.5, 0.52, 0.58], fruit: [0.75, 0.15, 0.12], fish: [0.55, 0.62, 0.66], herb: [0.3, 0.6, 0.3], smith: [0.25, 0.25, 0.28] };
  const c = [...(EM[kind] || [0.6, 0.5, 0.3]), 1];
  lbox(F, 'white', lx, y - 0.43, lz + 0.78, 0.09, 0.3, 0.4, { col: c });
  if (kind === 'ale' || kind === 'pot') lbox(F, 'white', lx, y - 0.43, lz + 1.02, 0.09, 0.18, 0.08, { col: c });
  if (kind === 'boot' || kind === 'smith') lbox(F, 'white', lx, y - 0.56, lz + 0.92, 0.10, 0.1, 0.3, { col: c });
}
function awning(F, lx, lz, y, w, depth, col) {
  const n = Math.max(3, Math.round(w / 0.55));
  for (let i = 0; i < n; i++) {
    const x0 = lx - w / 2 + w * i / n, x1 = lx - w / 2 + w * (i + 1) / n, c = i % 2 ? [0.9, 0.87, 0.8, 1] : [...col, 1];
    B.quad('cloth', P3(F, x0, y - 0.65, lz + depth), P3(F, x1, y - 0.65, lz + depth), P3(F, x1, y, lz), P3(F, x0, y, lz), [0, 0], [0.5, 1], null, c);
    B.quad('cloth', P3(F, x0, y - 0.95, lz + depth), P3(F, x1, y - 0.95, lz + depth), P3(F, x1, y - 0.65, lz + depth), P3(F, x0, y - 0.65, lz + depth), [0, 0], [0.5, 0.3], null, c);
  }
}
// ---- market wares: small rounded props instead of coloured cubes
const GW = {};
const gwGeo = (k) => GW[k] || (GW[k] = ({
  ball: () => new THREE.IcosahedronGeometry(1, 1),
  berry: () => new THREE.SphereGeometry(1, 6, 5),
  lump: () => new THREE.SphereGeometry(1, 8, 6),
  cyl: () => new THREE.CylinderGeometry(1, 1, 1, 10),
  jug: () => new THREE.LatheGeometry([[0, 0], [0.62, 0], [0.9, 0.18], [1, 0.42], [0.82, 0.7], [0.42, 0.84], [0.4, 1], [0.5, 1.05], [0.36, 1.06]].map(([a, b]) => new THREE.Vector2(a, b)), 9),
  bowl: () => new THREE.LatheGeometry([[0, 0], [0.7, 0], [0.95, 0.25], [1, 0.5], [0.92, 0.52], [0.84, 0.2], [0, 0.18]].map(([a, b]) => new THREE.Vector2(a, b)), 10),
  fish: () => { const g = new THREE.SphereGeometry(1, 8, 5); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, p.getY(i) * (1 - Math.max(0, x) * 0.55)); p.setZ(i, p.getZ(i) * 0.32 * (1 - Math.max(0, x) * 0.6)); } g.computeVertexNormals(); return g; },
  cone: () => new THREE.ConeGeometry(1, 1, 7),
})[k]());
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
function ware(F, mat, k, lx, y, lz, sx, sy, sz, col, rx = 0, ry = 0, rz = 0) {
  const [wx, wz] = F.P(lx, lz); _e.set(rx, F.ry + ry, rz, 'YXZ'); _q.setFromEuler(_e);
  _m4.compose(_v.set(wx, y, wz), _q, _s.set(sx, sy, sz)); B.geo(mat, gwGeo(k), _m4, [...col, 1]);
}
const jit = (c, a = 0.12) => c.map((v) => v * (1 - a / 2 + R() * a));
function basket(F, lx, y, lz, w, d) {
  lbox(F, 'hay', lx, y + 0.07, lz, w, 0.14, d, { col: [0.75, 0.55, 0.35, 1] });
}
function goods(F, lx, lz, y, kind, w = 1.6) {
  const cols = GOODS[kind] || GOODS.fruit;
  lbox(F, 'planks', lx, y + 0.42, lz, w, 0.84, 0.7, { col: [0.65, 0.5, 0.38, 1], skip: 'b' }, true);
  const top = y + 0.84;
  for (let i = 0; i < 3; i++) {
    const bx = lx - w / 2 + w * (i + 0.5) / 3, bw = w / 3 - 0.1, c = pick(R, cols);
    if (kind === 'fruit') {
      basket(F, bx, top, lz, bw, 0.55);
      const r = R() < 0.4 ? 0.1 : 0.055, nx = Math.max(2, Math.floor(bw / (r * 2.1))), nz = Math.floor(0.5 / (r * 2.1));
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) for (let l = 0; l < (r > 0.08 ? 1 : 2); l++) {
        if (l && (a === 0 || b === 0 || a === nx - 1 || b === nz - 1)) continue;
        ware(F, r > 0.08 ? 'bushleaf' : 'white', r > 0.08 ? 'ball' : 'berry', bx - bw / 2 + r * 1.05 + a * r * 2.1 + l * r, top + 0.14 + r * (0.85 + l * 1.5), lz - 0.25 + r * 1.05 + b * r * 2.1 + l * r, r, r * 0.92, r, r > 0.08 ? [0.55, 0.85, 0.4] : jit(c), R() * 3, R() * 3);
      }
    } else if (kind === 'bread') {
      lbox(F, 'planks', bx, top + 0.03, lz, bw, 0.06, 0.55, { col: [0.85, 0.7, 0.55, 1] });
      for (let n = 0; n < 5; n++) { const round = R() < 0.5; ware(F, 'white', 'lump', bx + (R() - 0.5) * (bw - 0.25), top + 0.1 + (n > 2 ? 0.08 : 0), lz + (R() - 0.5) * 0.3, round ? 0.11 : 0.17, 0.075, round ? 0.11 : 0.08, jit(c), 0, R() * 3); }
    } else if (kind === 'meat') {
      lbox(F, 'planks', bx, top + 0.03, lz, bw, 0.06, 0.55, { col: [0.7, 0.55, 0.42, 1] });
      for (let n = 0; n < 3; n++) ware(F, 'white', 'lump', bx + (n - 1) * bw * 0.3, top + 0.1, lz + (R() - 0.5) * 0.2, 0.12, 0.07, 0.17, jit(c), 0, R() * 3);
      ware(F, 'white', 'lump', bx, top + 1.15, lz - 0.15, 0.11, 0.2, 0.11, [0.62, 0.3, 0.22], 0.2, 0, 0.1);
      lbox(F, 'timber', bx, top + 1.42, lz - 0.15, 0.02, 0.18, 0.02, { col: [0.5, 0.45, 0.4, 1] });
    } else if (kind === 'fish') {
      lbox(F, 'white', bx, top + 0.03, lz, bw, 0.06, 0.55, { col: [0.7, 0.72, 0.72, 1] });
      for (let n = 0; n < 5; n++) ware(F, 'metal', 'fish', bx + (R() - 0.5) * (bw - 0.2), top + 0.09 + n * 0.012, lz + (n - 2) * 0.1, 0.17, 0.06, 0.17, jit(c, 0.2), 0, (R() - 0.5) * 0.6);
    } else if (kind === 'cloth') {
      for (let n = 0; n < 3; n++) ware(F, 'cloth', 'cyl', bx + (n - 1) * bw * 0.32, top + 0.08, lz, 0.075, 0.5, 0.075, jit(pick(R, cols)), Math.PI / 2, 0, 0);
      lbox(F, 'cloth', bx, top + 0.21, lz, bw * 0.8, 0.07, 0.42, { col: [...jit(c), 1] });
      lbox(F, 'cloth', bx, top + 0.28, lz, bw * 0.7, 0.07, 0.38, { col: [...jit(pick(R, cols)), 1], rot: 0.08 });
    } else if (kind === 'pot') {
      for (let n = 0; n < 3; n++) { const s = 0.09 + R() * 0.05; ware(F, R() < 0.3 ? 'metal' : 'white', R() < 0.6 ? 'jug' : 'bowl', bx + (n - 1) * bw * 0.32, top, lz + (R() - 0.5) * 0.2, s, R() < 0.5 ? s * 2.4 : s * 1.5, s, jit(c)); }
    } else if (kind === 'candle') {
      lbox(F, 'planks', bx, top + 0.03, lz, bw, 0.06, 0.5, { col: [0.75, 0.6, 0.45, 1] });
      for (let n = 0; n < 6; n++) { const h = 0.12 + R() * 0.2; ware(F, 'white', 'cyl', bx + ((n % 3) - 1) * bw * 0.28, top + 0.06 + h / 2, lz + ((n / 3 | 0) - 0.5) * 0.2, 0.03, h, 0.03, jit(c)); }
    } else {
      for (let k = 0; k < 4; k++) lbox(F, 'white', bx + (k % 2 - 0.5) * 0.18, top + 0.18 + (k > 1 ? 0.08 : 0), lz + ((k >> 1) - 0.5) * 0.2, 0.15, 0.12, 0.15, { col: [...c, 1], rot: k * 0.4 });
    }
  }
}
function laundry(ax, az, bx, bz, y) {
  const len = Math.hypot(bx - ax, bz - az), ang = Math.atan2(-(bz - az), bx - ax);
  B.box('timber', (ax + bx) / 2, y, (az + bz) / 2, len, 0.035, 0.035, ang, { col: [0.45, 0.4, 0.35, 1] });
  const n = Math.floor(len / 1.1), F = frame((ax + bx) / 2, (az + bz) / 2, ang);
  for (let i = 1; i < n; i++) if (R() < 0.7) {
    const lx = -len / 2 + len * i / n, w = 0.45 + R() * 0.5, h = 0.45 + R() * 0.7, c = [...pick(R, AWN), 1];
    B.quad('cloth', P3(F, lx - w / 2, y - h, 0), P3(F, lx + w / 2, y - h, 0), P3(F, lx + w / 2, y, 0), P3(F, lx - w / 2, y, 0), [0, 0], [0.5, 0.6], null, c);
  }
}
function mstall(x, z, ry, y, loot, col, kind) {
  const F = frame(x, z, ry);
  for (const [a, b] of [[-1.4, -0.9], [1.4, -0.9], [-1.4, 0.9], [1.4, 0.9]]) lbox(F, 'timber', a, y + 1.2, b, 0.12, 2.4, 0.12, {}, true);
  for (let i = 0; i < 6; i++) { const x0 = -1.6 + i * 3.2 / 6, x1 = x0 + 3.2 / 6, c = i % 2 ? [0.9, 0.87, 0.8, 1] : [...col, 1]; B.quad('cloth', P3(F, x0, y + 2.25, 1.25), P3(F, x1, y + 2.25, 1.25), P3(F, x1, y + 2.6, -1.25), P3(F, x0, y + 2.6, -1.25), [0, 0], [0.5, 1], null, c); }
  B.detail = true; goods(F, 0, 0.35, y, kind, 2.6); if (R() < 0.5) pCrate(F, 1.0, -0.7, y, loot); B.detail = false;
  const [gx, gz] = F.P((R() - 0.5) * 1.6, 0.35); groundLoot(gx, y + 1.0, gz, loot, 0.7);
  occMark(x - 2, z - 2, x + 2, z + 2);
}
function bench(x, z, y, ry) { const F = frame(x, z, ry); lbox(F, 'planks', 0, y + 0.45, 0, 1.8, 0.08, 0.4, { col: [0.8, 0.65, 0.5, 1] }); for (const s of [-0.75, 0.75]) lbox(F, 'timber', s, y + 0.22, 0, 0.1, 0.44, 0.35); addCol(x, z, 0.9, 0.2, ry, y, y + 0.5); }
function trough(x, z, y, ry) { const F = frame(x, z, ry); lbox(F, 'planks', 0, y + 0.3, 0, 2, 0.6, 0.6, { col: [0.7, 0.55, 0.42, 1] }, true); lbox(F, 'white', 0, y + 0.42, 0, 1.8, 0.04, 0.45, { col: [0.05, 0.07, 0.07, 1] }); waterPatch(x, y + 0.53, z, new THREE.PlaneGeometry(1.8, 0.45), ry); W.inter.push({ x, y: y + 0.6, z, r: 1.6, kind: 'well', label: 'Drink from the trough' }); }
function woodpile(x, z, y, ry) { const F = frame(x, z, ry); for (let i = 0; i < 3; i++) for (let k = 0; k < 4 - i; k++) { const [wx, wz] = F.P(-0.6 + k * 0.4 + i * 0.2, 0); const m = new THREE.Matrix4().makeRotationY(ry).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)); m.setPosition(wx, y + 0.2 + i * 0.34, wz); B.geo('bark', new THREE.CylinderGeometry(0.18, 0.18, 1.2, 6), m); } addCol(x, z, 0.9, 0.6, ry, y, y + 1); W.wood.push({ x, z, y: y + 0.6 }); }
function beehive(x, z, y) { B.box('planks', x, y + 0.3, z, 0.7, 0.6, 0.7, 0, { col: [0.7, 0.55, 0.42, 1] }); B.cone('hay', x, y + 0.6, z, 0.42, 0.8, 7, { col: [1, 0.9, 0.7, 1] }); addCol(x, z, 0.35, 0.35, 0, y, y + 1.3); }
function pillory(x, z, y, ry) { const F = frame(x, z, ry); lbox(F, 'stone', 0, y + 0.3, 0, 2.2, 0.6, 2.2, { col: [0.75, 0.73, 0.7, 1] }, true); lbox(F, 'timber', 0, y + 1.4, 0, 0.25, 1.6, 0.25, {}, true); lbox(F, 'planks', 0, y + 1.9, 0, 1.5, 0.3, 0.14, { col: [0.6, 0.45, 0.35, 1] }); }
function gibbet(x, z, y) { B.box('timber', x, y + 2.5, z, 0.3, 5, 0.3); B.box('timber', x + 0.9, y + 4.9, z, 2, 0.25, 0.25); B.box('metal', x + 1.6, y + 4.54, z, 0.06, 0.48, 0.06, 0, { col: [0.22, 0.22, 0.24, 1] }); B.box('white', x + 1.6, y + 3.6, z, 0.6, 1.4, 0.6, 0, { col: [0.15, 0.14, 0.14, 1] }); addCol(x, z, 0.3, 0.3, 0, y, y + 5); W.crows.push([x, y + 8, z]); }
function noticeBoard(x, z, y, ry) { const F = frame(x, z, ry); for (const s of [-0.8, 0.8]) lbox(F, 'timber', s, y + 1.1, 0, 0.14, 2.2, 0.14); lbox(F, 'planks', 0, y + 1.5, 0, 1.8, 1, 0.08, { col: [0.65, 0.5, 0.38, 1] }, true); B.roof('planks', 'planks', ...F.P(0, 0).slice(0, 1), y + 2.2, F.P(0, 0)[1], 2.1, 0.5, 0.3, ry, { oh: 0.1 }); for (let i = 0; i < 5; i++) lbox(F, 'white', -0.6 + R() * 1.2, y + 1.25 + R() * 0.5, 0.046 + i * 0.004, 0.3, 0.4, 0.004, { col: [0.9, 0.86, 0.76, 1] }); }
function fountain(x, z, y) {
  B.cyl('stone', x, y, z, 3.2, 0.8, 12, { col: [0.82, 0.8, 0.76, 1] });
  B.cyl('white', x, y + 0.45, z, 2.95, 0.2, 12, { col: [0.06, 0.09, 0.09, 1], top: true }); waterPatch(x, y + 0.72, z, new THREE.CircleGeometry(2.96, 24));
  B.cyl('stone', x, y, z, 0.55, 2.6, 8, { col: [0.8, 0.78, 0.74, 1] });
  B.cyl('stone', x, y + 2.3, z, 0.45, 0.35, 8, { r2: 1.3, col: [0.8, 0.78, 0.74, 1] });
  B.box('stone', x, y + 3.2, z, 0.55, 1.2, 0.4, 0.3, { col: [0.85, 0.83, 0.8, 1] }); B.box('stone', x, y + 4.0, z, 0.3, 0.35, 0.3, 0.3);
  addCol(x, z, 3.05, 3.05, 0, y, y + 0.8); addCol(x, z, 3.05, 3.05, Math.PI / 4, y, y + 0.8);
  W.inter.push({ x, y: y + 0.9, z, r: 4, kind: 'well', label: 'Drink from the fountain' });
  occMark(x - 4, z - 4, x + 4, z + 4);
}
function maypole(x, z, y) {
  B.cyl('timber', x, y, z, 0.16, 8, 6, { r2: 0.1 }); addCol(x, z, 0.15, 0.15, 0, y, y + 8);
  B.cyl('leaves', x, y + 7.2, z, 0.5, 0.4, 8, { col: [0.6, 0.8, 0.5, 1] });
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28, c = [...AWN[i % AWN.length], 1]; B.quad('cloth', [x, y + 7.6, z], [x + Math.cos(a) * 0.1, y + 7.6, z + Math.sin(a) * 0.1], [x + Math.cos(a) * 3.2, y + 0.4, z + Math.sin(a) * 3.2], [x + Math.cos(a) * 3.1, y + 0.4, z + Math.sin(a) * 3.1], [0, 0], [0.1, 1], null, c); }
}
function garden(x, z, y, ry, w = 4, d = 3) {
  const F = frame(x, z, ry); B.detail = true;
  lbox(F, 'dirt', 0, y + 0.05, 0, w, 0.1, d, { col: [0.7, 0.6, 0.5, 1] });
  for (let i = 0; i < Math.floor(w / 0.6); i++) for (let k = 0; k < Math.floor(d / 0.7); k++) lbox(F, 'leaves', -w / 2 + 0.3 + i * 0.6, y + 0.22, -d / 2 + 0.35 + k * 0.7, 0.34, 0.26, 0.34, { col: [0.55 + R() * 0.2, 0.85, 0.45, 1], rot: R() });
  B.detail = false; occMark(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
}
function coop(x, z, y, ry) {
  const F = frame(x, z, ry); lbox(F, 'planks', 0, y + 0.7, 0, 1.6, 1.0, 1.2, { col: [0.72, 0.56, 0.42, 1] }, true);
  const [rx, rz] = F.P(0, 0); B.roof('thatch', 'planks', rx, y + 1.2, rz, 1.8, 1.4, 0.6, ry, { oh: 0.15 });
  for (const s of [-0.7, 0.7]) for (const t of [-0.5, 0.5]) lbox(F, 'timber', s, y + 0.1, t, 0.1, 0.2, 0.1);
  W.animalSpawns.push({ x, z, kind: 'chicken', n: 3 });
}
function pen(x, z, y, rad, kind, n) {
  const sides = 10;
  for (let i = 0; i < sides; i++) {
    const a0 = i / sides * Math.PI * 2, a1 = (i + 1) / sides * Math.PI * 2;
    const ax = x + Math.cos(a0) * rad, az = z + Math.sin(a0) * rad, ya = terrainH(ax, az);
    B.box('timber', ax, ya + 0.55, az, 0.14, 1.1, 0.14, 0);
    if (i === 0) { addCol(ax, az, 0.09, 0.09, 0, ya, ya + 1.1); continue; }
    const bx = x + Math.cos(a1) * rad, bz = z + Math.sin(a1) * rad;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, ym = terrainH(mx, mz), len = Math.hypot(bx - ax, bz - az), ang = Math.atan2(-(bz - az), bx - ax);
    B.box('timber', mx, ym + 0.8, mz, len, 0.09, 0.06, ang); B.box('timber', mx, ym + 0.45, mz, len, 0.09, 0.06, ang);
    addCol(mx, mz, len / 2, 0.08, ang, ym, ym + 1.1);
  }
  occMark(x - rad, z - rad, x + rad, z + rad);
  W.animalSpawns.push({ x, z, kind, n, pen: rad - 0.8 });
}
function cabbageField(x, z, w, d, ry) { field(x, z, w, d, ry, R() < 0.55 ? 'wheat' : 'veg'); }
function standingStone(x, z, y, s = 1) { const h = (2.4 + R() * 1.6) * s; B.box('rock', x, y + h / 2 - 0.3, z, 1.1 * s, h, 0.75 * s, R() * 6, { col: [0.75, 0.75, 0.72, 1], uvs: 2 }); addCol(x, z, 0.55 * s, 0.55 * s, 0, y, y + h); }

// free ground near a place: dry, off the roads, clear of anything already built
function freeAt(x, z, rad) {
  if (terrainH(x, z) < 0.9 || roadDist(x, z) < rad * 0.8 + 2.4) return false;
  const h0 = terrainH(x, z);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
    const px = x + dx * rad, pz = z + dz * rad;
    if (occAt(px, pz) || roadDist(px, pz) < 2.6 || Math.abs(terrainH(px, pz) - h0) > 2.2 || terrainH(px, pz) < 0.6) return false;
  }
  return !occAt(x, z);
}
function spot(cx, cz, r0, r1, rad, tries = 70) { for (let k = 0; k < tries; k++) { const a = R() * 6.28, rr = r0 + R() * (r1 - r0), x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr; if (freeAt(x, z, rad)) return [x, z]; } return null; }
function roadPtsNear(x, z, rad) { const out = []; for (const rd of W.roads) for (const p of densify(rd, 3)) if (Math.hypot(p[0] - x, p[1] - z) < rad) out.push(p); return out; }
function facing(x, z, pts, fx, fz) { let best = null, bd = 22; for (const p of pts) { const d = Math.hypot(p[0] - x, p[1] - z); if (d < bd) { bd = d; best = p; } } return best ? Math.atan2(best[0] - x, best[1] - z) : Math.atan2(fx - x, fz - z); }
const yAt = (x, z) => terrainH(x, z);

// ======================= walled city / town =======================
export function cityWalls(cx, cz, S, Hh, y, cols, big) {
  const col = [0.85, 0.83, 0.8, 1], Tw = 3, g = 4.2, tw = big ? 3.5 : 2.8;
  const seg = (x0, z0, x1, z1) => {
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, sx = Math.abs(x1 - x0) || Tw, sz = Math.abs(z1 - z0) || Tw;
    B.box('stone', mx, y + Hh / 2 - 1, mz, sx, Hh + 2, sz, 0, { col, uvs: 3, skip: 'b' }); addCol(mx, mz, sx / 2, sz / 2, 0, y - 3, y + Hh);
    const len = Math.max(sx, sz), alongX = sx > sz; B.detail = 'M';
    for (let t = -len / 2 + 1; t < len / 2 - 0.5; t += 2.2) for (const side of [-1, 1]) B.box('stone', alongX ? mx + t : mx + side * (Tw / 2 - 0.3), y + Hh + 0.55, alongX ? mz + side * (Tw / 2 - 0.3) : mz + t, alongX ? 1.1 : 0.6, 1.1, alongX ? 0.6 : 1.1, 0, { col, skip: 'b' });
    B.detail = false;
  };
  const gEnd = g + 0.35, cEnd = S - 1.5;
  seg(cx - cEnd, cz - S, cx - gEnd, cz - S); seg(cx + gEnd, cz - S, cx + cEnd, cz - S);
  seg(cx - cEnd, cz + S, cx - gEnd, cz + S); seg(cx + gEnd, cz + S, cx + cEnd, cz + S);
  seg(cx - S, cz - cEnd, cx - S, cz - gEnd); seg(cx - S, cz + gEnd, cx - S, cz + cEnd);
  seg(cx + S, cz - cEnd, cx + S, cz - gEnd); seg(cx + S, cz + gEnd, cx + S, cz + cEnd);
  const tr = big ? 6 : 4.6, th = Hh + 6;
  for (const [tx, tz] of [[-S, -S], [S, -S], [-S, S], [S, S], [-S, 0.5 * S], [S, -0.5 * S], [0.5 * S, -S], [-0.5 * S, S]]) {
    const r2 = Math.abs(tx) === Math.abs(tz) ? tr : tr * 0.75;
    const topY = y + th - (r2 < tr ? 2 : 0);
    B.cyl('stone', cx + tx, y - 2, cz + tz, r2, topY - (y - 2), 10, { col, uvs: 3 }); B.cone('tiles', cx + tx, topY - 0.30, cz + tz, r2 + 1, r2 * 1.1 + 0.30, 10, { col: [0.85, 0.8, 0.8, 1] });
    addCol(cx + tx, cz + tz, r2 * 0.87, r2 * 0.87, 0, y - 3, y + th); addCol(cx + tx, cz + tz, r2 * 0.87, r2 * 0.87, Math.PI / 4, y - 3, y + th);
  }
  const gate = (gx, gz, alongX, ry) => {
    for (const s of [-1, 1]) {
      const tx = alongX ? gx + s * (g + tw) : gx, tz = alongX ? gz : gz + s * (g + tw);
      B.box('stone', tx, y + Hh / 2 + 0.5, tz, tw * 2, Hh + 5, tw * 2, 0, { col, uvs: 3, skip: 'b' });
      B.roof('tiles', 'stone', tx, y + Hh + 3, tz, tw * 2 + 0.4, tw * 2 + 0.4, 3, alongX ? 0 : Math.PI / 2, { oh: 0.3, col: [0.85, 0.8, 0.8, 1], gcol: col });
      addCol(tx, tz, tw, tw, 0, y - 3, y + Hh + 3);
      const [ox, oz] = rotY(0, tw + 0.02, Math.cos(ry), Math.sin(ry)); banner(tx + ox, y + Hh - 0.4, tz + oz, ry, cols, 3.4, 1.3);
      const [ix, iz] = rotY(0, -tw - 0.02, Math.cos(ry), Math.sin(ry)); banner(tx + ix, y + Hh - 0.6, tz + iz, ry + Math.PI, cols, 2.8, 1.1);
    }
    B.box('stone', gx, y + Hh - 1, gz, alongX ? g * 2 + 0.4 : 5, 4, alongX ? 5 : g * 2 + 0.4, 0, { col, skip: alongX ? 'lr' : 'fk' });
    addCol(gx, gz, alongX ? g : 2.5, alongX ? 2.5 : g, 0, y + Hh - 3, y + Hh + 1);
    for (let i = -3; i <= 3; i++) B.box('white', alongX ? gx + i * 1.1 : gx, y + Hh - 1.6, alongX ? gz : gz + i * 1.1, alongX ? 0.1 : 0.12, 1.4, alongX ? 0.12 : 0.1, 0, { col: [0.12, 0.12, 0.13, 1] });
    // wrought-iron wall-mounted gatehouse lanterns bolted directly to the inner stone archway piers (both big cities & towns)
    const [ix, iz] = rotY(0, -tw * 0.55, Math.cos(ry), Math.sin(ry));
    const Gf = frame(gx + ix, gz + iz, ry), iron = [0.15, 0.15, 0.17, 1], ly = y + 3.2;
    for (const k of [-1, 1]) {
      // iron wall mounting plate flush against the stone pier at local x = k * g
      lbox(Gf, 'white', k * (g - 0.03), ly + 0.08, 0, 0.06, 0.68, 0.22, { col: iron });
      // horizontal iron bracket arm + angled lower brace bolted into the wall
      lbox(Gf, 'white', k * (g - 0.24), ly + 0.34, 0, 0.44, 0.07, 0.08, { col: iron });
      lbox(Gf, 'white', k * (g - 0.16), ly + 0.16, 0, 0.28, 0.06, 0.07, { col: iron });
      // hanging iron lantern housing (cap, base, 4 corner struts) enclosing the glowing core
      const lx = k * (g - 0.42);
      lbox(Gf, 'white', lx, ly + 0.26, 0, 0.05, 0.12, 0.05, { col: iron });
      lbox(Gf, 'white', lx, ly + 0.19, 0, 0.32, 0.07, 0.32, { col: iron });
      lbox(Gf, 'white', lx, ly - 0.18, 0, 0.28, 0.07, 0.28, { col: iron });
      for (const sx of [-0.11, 0.11]) for (const sz of [-0.11, 0.11]) lbox(Gf, 'white', lx + sx, ly, sz, 0.035, 0.34, 0.035, { col: iron });
      lbox(Gf, 'emis', lx, ly, 0, 0.2, 0.3, 0.2, { col: [1, 0.65, 0.24, 1] });
      const [bx, bz] = Gf.P(lx, 0);
      addLight(bx, ly, bz, 0xff9040, 8, 0.9);
    }
    { const fx = gx + rotY(0, 4, Math.cos(ry), Math.sin(ry))[0], fz = gz + rotY(0, 4, Math.cos(ry), Math.sin(ry))[1], hx = (alongX ? 8.4 : 9) / 2, hz = (alongX ? 9 : 8.4) / 2; paintRect('cobble', fx - hx, fz - hz, fx + hx, fz + hz); }
    const [gx2, gz2] = rotY(0, 6, Math.cos(ry), Math.sin(ry));
    W.spawns.push({ x: gx + gx2, z: gz + gz2, zone: 'guard', next: 0 });
  };
  gate(cx, cz + S, true, 0); gate(cx, cz - S, true, Math.PI); gate(cx + S, cz, false, Math.PI / 2); gate(cx - S, cz, false, -Math.PI / 2);
  W.walls.push({ x0: cx - S, z0: cz - S, x1: cx + S, z1: cz + S });
}
function cityHouse(o, big, onMain) {
  const fl = big ? (R() < 0.32 ? 3 : R() < 0.78 ? 2 : 1) : (R() < 0.5 ? 2 : 1);
  const stone = R() < 0.18;
  Object.assign(o, { floors: fl, enter: R() < 0.55, loot: R() < 0.12 ? 'clothes' : 'house', roof: (() => { const q = R(); return big ? (q < 0.52 ? 'tiles' : q < 0.72 ? 'slate' : q < 0.86 ? 'shingles' : 'thatch') : (q < 0.4 ? 'tiles' : q < 0.55 ? 'shingles' : q < 0.62 ? 'slate' : 'thatch'); })(), gable: R() < 0.42 ? 'front' : 'side', wall: stone ? 'stone' : 'plaster', wall2: stone && fl > 1 ? 'plaster' : undefined, flowers: 0.35, lantern: R() < 0.15 });
  let shop = null;
  if (onMain && R() < 0.4) { shop = pick(R, Object.keys(SHOPS)); o.loot = SHOPS[shop]; o.enter = true; }
  // archi.js: blend narrow urban rowhouses, jettied timbered houses, and stone towerhouses with shop-fronted town houses
  let ak = null;
  if (!shop) {
    if (o.w <= 6.2 && R() < 0.72) ak = 'rowhouse';
    else {
      const q = R();
      if (q < 0.34) ak = 'rowhouse';
      else if (q < 0.64) ak = 'timbered';
      else if (q < 0.74) ak = 'towerhouse';
    }
  }
  const opts = ak === 'rowhouse'
    ? { style: 'town', w: Math.min(o.w, 6.2), d: o.d, floors: big ? (R() < 0.45 ? 3 : 2) : 2, enter: o.enter, loot: o.loot }
    : { style: 'town', w: o.w, d: o.d, loot: o.loot };
  const h = ak ? building(ak, o.x, o.z, o.ry, null, opts) : house(o);
  if (shop) shopFront(h, shop);
  return h;
}
function shopFront(h, kind) {
  const { F, fy, dx, dw, w, d, H1 } = h, side = dx > 0 ? -1 : 1;
  B.detail = 'M';
  sign(F, dx + side * (dw / 2 + 0.55), fy + H1 - 0.15, d / 2, kind);
  if (R() < 0.6) awning(F, dx + side * (w / 4 + 0.4), d / 2, fy + 2.6, Math.min(w / 2 - 0.2, 3), 1.2, pick(R, AWN));
  B.detail = false;
  if (R() < 0.55 && GOODS[kind]) { B.detail = true; goods(F, dx + side * (w / 4 + 0.4), d / 2 + 0.55, fy - 0.05, kind, Math.min(w / 2 - 0.6, 2)); B.detail = false; }
}
function townHall(x, z, y, cols) {
  const h = house({ x, z, w: 16, d: 12, ry: 0, floors: 3, H1: 4, enter: true, kind: 'hall', loot: 'market', wall: 'stone', wall2: 'plaster', roof: 'tiles', doorX: 0, dw: 2.2, timber: true, flowers: 0.6, gable: 'side' });
  const { F, fy, top } = h;
  lbox(F, 'stone', -5.5, (top + fy) / 2 + 4, -8.0, 4, top - fy + 8, 4, { col: [0.78, 0.76, 0.72, 1], uvs: 3 }, true);
  const [tx, tz] = F.P(-5.5, -8.0); B.cone('tiles', tx, top + 7.35, tz, 3.3, 5.15, 4, { col: [0.6, 0.35, 0.3, 1], rot: F.ry });
  lbox(F, 'white', -5.5, top + 5.4, -5.97, 1.6, 1.6, 0.06, { col: [0.9, 0.86, 0.74, 1] });
  lbox(F, 'white', -5.5, top + 5.7, -5.93, 0.08, 0.6, 0.02, { col: DARK });
  lbox(F, 'white', -5.3, top + 5.4, -5.91, 0.45, 0.08, 0.02, { col: DARK });
  B.detail = 'M'; for (const s of [-4.5, 4.5]) banner(...F.P(s, 6.53).slice(0, 1), fy + 4 + 2.4, F.P(s, 6.53)[1], 0, cols, 3, 1.2); B.detail = false;
  for (let i = 0; i < 3; i++) {
    const sTop = fy - 0.01 - i * 0.10, sBot = y - 0.15, sH = Math.max(0.18, sTop - sBot), sz = 6.35 + i * 0.45, sw = 4 + i * 0.6;
    lbox(F, 'stone', 0, sBot + sH / 2, sz, sw, sH, 0.5, { col: [0.75, 0.74, 0.7, 1] });
    const [stx, stz] = F.P(0, sz);
    addCol(stx, stz, sw / 2, 0.25, F.ry, sBot, sTop, 'stair');
    addFloor(stx, stz, sw / 2, 0.28, F.ry, sTop, false);
  }
  W.bells.push([tx, tz]);
  W.buildingsDrawn.push({ x: tx, z: tz, w: 4, d: 4, ry: 0, c: '#5d5a56' });
}
function marketHall(x, z, y) {
  const F = frame(x, z, 0), w = 18, d = 10, H = 3.6;
  for (let i = 0; i <= 6; i++) for (const s of [-1, 1]) lbox(F, 'timber', -w / 2 + i * w / 6, y + H / 2, s * d / 2, 0.35, H, 0.35, {}, true);
  lbox(F, 'timber', 0, y + H, d / 2, w + 0.4, 0.3, 0.3); lbox(F, 'timber', 0, y + H, -d / 2, w + 0.4, 0.3, 0.3);
  B.roof('tiles', 'plaster', x, y + H + 0.15, z, w, d, 3.2, 0, { oh: 0.8, col: [0.95, 0.88, 0.86, 1], gcol: [0.95, 0.92, 0.85, 1] });
  lbox(F, 'stone', 0, y + H + 0.15 + 3.2, 0, 1.2, 1.2, 1.2, { col: [0.8, 0.78, 0.74, 1] }); // lantern turret
  B.detail = true;
  for (const [lx, lz, k] of [[-5.5, -2, 'fruit'], [0, -2, 'bread'], [5.5, -2, 'fish'], [-3, 2.4, 'cloth'], [3, 2.4, 'pot']]) goods(F, lx, lz, y, k, 2.4);
  for (let i = 0; i < 4; i++) pCrate(F, -7.5 + i * 5, 4.2, y, R() < 0.5 ? 'food' : 'market', R() < 0.6);
  pBarrel(F, 8, -4, y, 'food'); pBarrel(F, -8, -4, y, 'tavern', false);
  B.detail = false;
  for (let i = 0; i < 3; i++) groundLoot(x + (R() - 0.5) * 12, y + 0.92, z + (R() - 0.5) * 4, R() < 0.5 ? 'food' : 'market', 0.7);
  addLight(x, y + H - 0.5, z, 0xffb060, 9, 0.6);
  occMark(x - w / 2 - 1, z - d / 2 - 1, x + w / 2 + 1, z + d / 2 + 1);
  W.buildingsDrawn.push({ x, z, w, d, ry: 0, c: '#7a3d2a' });
  for (let i = 0; i < 3; i++) W.spawns.push({ x: x + (R() - 0.5) * 14, z: z + (R() - 0.5) * 6, zone: 'city', next: 0 });
}
function stables(x, z, y, ry) {
  const F = frame(x, z, ry), w = 14, d = 7, H = 3;
  lbox(F, 'planks', 0, y + H / 2, -d / 2, w + 0.25, H, 0.25, { col: [0.72, 0.55, 0.42, 1] }, true, 'wall');
  for (const s of [-1, 1]) lbox(F, 'planks', s * w / 2, y + H / 2, -0.0125, 0.25, H, d - 0.275, { col: [0.72, 0.55, 0.42, 1] }, true, 'wall');
  for (let i = 1; i < 4; i++) lbox(F, 'planks', -w / 2 + i * w / 4, y + 0.7, -0.8875, 0.15, 1.4, d - 2.025, { col: [0.65, 0.5, 0.38, 1] }, true);
  for (let i = 0; i <= 4; i++) lbox(F, 'timber', -w / 2 + i * w / 4, y + H / 2, d / 2, 0.3, H, 0.3, {}, true);
  const [rx, rz] = F.P(0, 0); B.roof('thatch', 'planks', rx, y + H, rz, w, d, 2.2, ry, { oh: 0.6 });
  B.detail = true; for (let i = 0; i < 4; i++) { const lx = -w / 2 + (i + 0.5) * w / 4; lbox(F, 'hay', lx, y + 0.25, -2.4, 1.6, 0.5, 1.2, { col: [1, 1, 1, 0.3] }, true); } B.detail = false;
  trough(...F.P(0, d / 2 + 1.4), y, ry);
  hayPile(...F.P(w / 2 + 2.2, 1), y);
  pCrate(F, -w / 2 + 1, -d / 2 + 0.8, y, 'farm');
  W.animalSpawns.push({ x, z, kind: 'horse', n: 2 + Math.floor(R() * 2), pen: 3 });
  occMark(x - 9, z - 6, x + 9, z + 6); W.buildingsDrawn.push({ x, z, w, d, ry, c: '#8b7448' });
}
function paintPath(k, ax, az, bx, bz, w = 2.0) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  if (len < 0.5) return;
  const nx = -dz / len * w / 2, nz = dx / len * w / 2;
  paintGround(k, [[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]]);
}
function bollard(x, z, y) {
  B.cyl('stone', x, y, z, 0.22, 0.82, 7, { col: [0.76, 0.74, 0.7, 1], r2: 0.18 });
  B.cyl('stone', x, y + 0.82, z, 0.25, 0.14, 7, { top: true, col: [0.82, 0.8, 0.76, 1] });
  addCol(x, z, 0.23, 0.23, 0, y, y + 0.96);
}
function marketCross(x, z, y) {
  const col = [0.82, 0.8, 0.76, 1];
  B.cyl('stone', x, y, z, 1.45, 0.24, 8, { top: true, col });
  B.cyl('stone', x, y + 0.24, z, 1.05, 0.24, 8, { top: true, col });
  B.cyl('stone', x, y + 0.48, z, 0.68, 0.36, 8, { top: true, col });
  B.cyl('stone', x, y + 0.84, z, 0.24, 3.4, 8, { r2: 0.16, col });
  B.box('stone', x, y + 3.65, z, 1.25, 0.22, 0.22, 0, { col });
  B.box('stone', x, y + 4.35, z, 0.24, 0.55, 0.24, 0, { col });
  addCol(x, z, 0.62, 0.62, 0, y, y + 4.6);
  occMark(x - 1.6, z - 1.6, x + 1.6, z + 1.6);
}
function plazaPlanter(x, z, y, treeKind) {
  const col = [0.78, 0.76, 0.72, 1];
  B.detail = 'M';
  for (const [ox, oz, sx, sz] of [[0, -1.08, 2.4, 0.24], [0, 1.08, 2.4, 0.24], [-1.08, 0, 0.24, 1.92], [1.08, 0, 0.24, 1.92]]) {
    B.box('stone', x + ox, y + 0.2, z + oz, sx, 0.4, sz, 0, { col });
  }
  B.box('dirt', x, y + 0.16, z, 1.92, 0.28, 1.92, 0, { col: [0.68, 0.58, 0.48, 1] });
  B.detail = false;
  extraTree(treeKind, x, z, 0.74 + R() * 0.14);
  extraBush('hedgerow', x - 0.85, z - 0.85, 0.62, R() * 3);
  extraBush('hedgerow', x + 0.85, z + 0.85, 0.62, R() * 3);
  occMark(x - 1.4, z - 1.4, x + 1.4, z + 1.4);
}
function dressAlley(cx, cz, ax0, az0, ax1, az1, y, big, mat, lit, inWall = null) {
  const alongZ = (az1 - az0) > (ax1 - ax0);
  const len = alongZ ? (az1 - az0) : (ax1 - ax0);
  const aw = alongZ ? (ax1 - ax0) : (az1 - az0);
  const mx = cx + (ax0 + ax1) / 2, mz = cz + (az0 + az1) / 2;
  const F = frame(mx, mz, alongZ ? 0 : Math.PI / 2);
  const hw = aw / 2;
  const scol = [0.78, 0.76, 0.72, 1];
  // overhead stone or timber archways at both entrances (posts tucked tight at edges so >= 2.4m center stays open)
  for (const endZ of [-len / 2 + 0.75, len / 2 - 0.75]) {
    if (mat === 'cobble') {
      for (const s of [-1, 1]) {
        lbox(F, 'stone', s * (hw - 0.1), y + 1.92, endZ, 0.24, 3.84, 0.36, { col: scol });
        const [px, pz] = F.P(s * (hw - 0.05), endZ); addCol(px, pz, 0.1, 0.16, F.ry, y, y + 3.84);
        lbox(F, 'stone', s * (hw - 0.26), y + 3.6, endZ, 0.26, 0.28, 0.38, { col: scol });
      }
      lbox(F, 'stone', 0, y + 3.92, endZ, aw + 0.24, 0.36, 0.42, { col: scol });
      lbox(F, 'stone', 0, y + 3.98, endZ, 0.4, 0.5, 0.48, { col: [0.85, 0.83, 0.78, 1] });
    } else {
      for (const s of [-1, 1]) {
        lbox(F, 'timber', s * (hw - 0.09), y + 1.88, endZ, 0.18, 3.76, 0.18);
        const [px, pz] = F.P(s * (hw - 0.05), endZ); addCol(px, pz, 0.09, 0.09, F.ry, y, y + 3.76);
        lbox(F, 'timber', s * (hw - 0.28), y + 3.45, endZ, 0.36, 0.14, 0.14);
      }
      lbox(F, 'timber', 0, y + 3.76, endZ, aw + 0.32, 0.22, 0.22);
    }
  }
  // overhead flying timber cross-beams & tattered pennants along the passage
  B.detail = 'M';
  for (let lz = -len / 2 + 7; lz < len / 2 - 4.5; lz += 8.5) {
    lbox(F, 'timber', 0, y + 3.95, lz, aw + 0.36, 0.18, 0.18);
    for (const s of [-1, 1]) lbox(F, 'timber', s * (hw - 0.07), y + 2.0, lz, 0.14, 4.0, 0.14);
    if (R() < 0.42) {
      const pc = [...pick(R, AWN), 1], pw = 0.55 + R() * 0.25, ph = 0.7 + R() * 0.35;
      B.tri('cloth', P3(F, -pw / 2, y + 3.86, lz), P3(F, pw / 2, y + 3.86, lz), P3(F, (R() - 0.5) * 0.15, y + 3.86 - ph, lz), [0, 0], [1, 0], [0.5, 1], pc);
    }
  }
  // high hanging laundry lines: ONLY string where BOTH sides actually anchor into flanking building walls!
  if (inWall) {
    for (let lz = -len / 2 + 3.5; lz < len / 2 - 3.5; lz += 6.5) {
      if (R() < 0.65) {
        const la = F.P(-hw - 0.85, lz), lb = F.P(hw + 0.85, lz);
        if (inWall(la[0], la[1]) && inWall(lb[0], lb[1])) laundry(...F.P(-hw - 0.5, lz), ...F.P(hw + 0.5, lz), y + 4.35 + R() * 0.55);
      }
    }
  }
  // optional alley lantern: mounts to a flanking building wall if present, otherwise stands on a grounded timber post
  if (lit) {
    const side = R() < 0.5 ? -1 : 1, lz = (R() - 0.5) * Math.min(len * 0.45, 7);
    const wp = F.P(side * (hw + 0.6), lz), hasWall = inWall && inWall(wp[0], wp[1]);
    if (!hasWall) lbox(F, 'timber', side * (hw - 0.08), y + 1.65, lz, 0.14, 3.3, 0.14);
    lbox(F, 'timber', side * (hw - 0.22), y + 3.22, lz, 0.48, 0.08, 0.08);
    lbox(F, 'white', side * (hw - 0.4), y + 2.96, lz, 0.24, 0.34, 0.24, { col: [0.14, 0.13, 0.12, 1] });
    lbox(F, 'emis', side * (hw - 0.4), y + 2.96, lz, 0.19, 0.25, 0.19, { col: [1, 0.72, 0.32, 1], rot: 0.785 });
    const [lxw, lzw] = F.P(side * (hw - 0.4), lz);
    addLight(lxw, y + 2.88, lzw, 0xffa855, 8.5, 0.7);
  }
  B.detail = false;
  // tucked-away single-side clutter (>= 2.0m walkable width guaranteed!) + hidden loot + lurking spawn
  B.detail = true;
  const spots = len > 20 ? [-len * 0.24, len * 0.22] : [0];
  for (const lz of spots) {
    if (R() < 0.75) {
      const side = R() < 0.5 ? -1 : 1, lx = side * (hw - 0.35);
      if (R() < 0.55) pCrate(F, lx, lz, y, R() < 0.45 ? 'market' : 'house', R() < 0.65);
      else pBarrel(F, lx, lz, y, R() < 0.45 ? 'tavern' : 'house', R() < 0.55);
    }
  }
  B.detail = false;
  if (R() < 0.5) {
    const [gx, gz] = F.P((R() < 0.5 ? -1 : 1) * (hw - 0.45), (R() - 0.5) * Math.max(2, len - 7));
    groundLoot(gx, y, gz, R() < 0.45 ? 'market' : 'house', 0.45);
  }
  if (R() < (big ? 0.6 : 0.45)) W.spawns.push({ x: mx, z: mz, zone: 'city', next: 0 });
}
function manor(x, z, y, cols) {
  const h = house({ x, z, w: 14, d: 10, ry: 0, floors: 3, enter: true, kind: 'house', loot: 'clothes', wall: 'stone', wall2: 'plaster', roof: 'tiles', doorX: 0, dw: 2, flowers: 0.9, gable: 'side', lantern: true });
  const { F, fy } = h;
  // walled garden in front (aligned flush with w=14 manor at ±7.0; front walls butted cleanly inside side walls)
  const gd = 7, z0 = 5.2, zEnd = z0 + gd;
  for (const [ax, az, bx, bz] of [[-6.75, 5.0, -6.75, zEnd + 0.25], [6.75, 5.0, 6.75, zEnd + 0.25], [-6.5, zEnd, -1.4, zEnd], [1.4, zEnd, 6.5, zEnd]]) {
    const len = Math.hypot(bx - ax, bz - az), ry = Math.atan2(-(bz - az), bx - ax); lbox(F, 'stone', (ax + bx) / 2, y + 0.7, (az + bz) / 2, len, 1.4, 0.5, { rot: ry, col: [0.8, 0.78, 0.74, 1] }, true);
  }
  for (const s of [-1, 1]) {
    garden(...F.P(s * 3.8, z0 + 3.2), y, 0, 3.4, 2.6);
    extraBush('hedgerow', ...F.P(s * 6.3, z0 + 1.5), 0.75, Math.PI / 2);
    extraBush('hedgerow', ...F.P(s * 3.6, z0 + 6.1), 0.75, 0);
    extraTree(s < 0 ? 'orchard' : 'autumn', ...F.P(s * 6.1, z0 + 5.2), 0.62);
  }
  paintRect('flag', x - 1.4, z + 5.0, x + 1.4, z + z0 + gd + 0.8);
  B.detail = 'M'; banner(...F.P(0, 6.03).slice(0, 1), fy + 3.2 + 2.6 * 2 - 0.1, F.P(0, 6.03)[1], 0, cols, 2.6, 1.2); B.detail = false;
  pChest(F, 4, -3.6, fy, 0, 'armory');
}
function granary(x, z, y) {
  house({ x, z, w: 16, d: 8, ry: 0, floors: 1, H1: 4.2, enter: true, kind: 'granary', loot: 'farm', wall: 'stone', roof: 'tiles', doorX: 0, dw: 2.6, timber: false });
  B.detail = true; for (let i = 0; i < 4; i++) { const sx = x - 6 + i * 4; B.box('white', sx, y + 0.65, z + 5.3, 0.7, 0.75, 0.5, R(), { col: [0.7, 0.62, 0.48, 1] }); } B.detail = false;
  cart(x + 6, z + 7, 0.3, y);
}
function* walled(s, nm = mkNamer(siteSeed(s) ^ 0x5bd1e995, [s.name])) {
  const cx = s.x, cz = s.z, S = s.S, big = S >= 75, y = s.h; setCY(y);
  const R1 = Math.round(S * 0.52), P = big ? 21 : 14, Hh = big ? 9 : 7.5, cols = s.colors;
  const W0 = S - 5.2, W1 = S - 1.6;
  const res = [], lmRes = [], placed = [], homes = [];
  const rect = (x0, z0, x1, z1) => res.push([cx + x0, cz + z0, cx + x1, cz + z1]);
  const lmRect = (x0, z0, x1, z1) => { const r = [cx + x0, cz + z0, cx + x1, cz + z1]; res.push(r); lmRes.push(r); };
  const ov = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const addStreet = (k, x0, z0, x1, z1) => {
    paintRect(k, cx + x0, cz + z0, cx + x1, cz + z1);
    W.streets?.push({ x0: cx + x0, z0: cz + z0, x1: cx + x1, z1: cz + z1, k });
  };
  W.cityRects.push({ x0: cx - S, z0: cz - S, x1: cx + S, z1: cz + S, x: cx, z: cz, S });
  cityWalls(cx, cz, S, Hh, y, cols, big);
  // reserve curtain wall towers and gatehouses
  {
    const tr = big ? 6 : 4.6;
    for (const [tx, tz] of [[-S, -S], [S, -S], [-S, S], [S, S], [-S, 0.5 * S], [S, -0.5 * S], [0.5 * S, -S], [-0.5 * S, S]]) {
      const r2 = Math.abs(tx) === Math.abs(tz) ? tr : tr * 0.75;
      lmRect(tx - r2 - 0.6, tz - r2 - 0.6, tx + r2 + 0.6, tz + r2 + 0.6);
    }
    const tw = big ? 3.5 : 2.8;
    for (const [gx, gz, ax] of [[0, S, 1], [0, -S, 1], [S, 0, 0], [-S, 0, 0]]) {
      lmRect(ax ? gx - 4.2 - tw * 2 - 0.6 : gx - tw - 0.6, ax ? gz - tw - 0.6 : gz - 4.2 - tw * 2 - 0.6, ax ? gx + 4.2 + tw * 2 + 0.6 : gx + tw + 0.6, ax ? gz + tw + 0.6 : gz + 4.2 + tw * 2 + 0.6);
    }
  }
  // primary & secondary streets + outer wall patrol lane (jogging neatly around corner/mid towers and gatehouses)
  const streets = [
    [-5, -S + 1.5, 5, S - 1.5], [-S + 1.5, -5, S - 1.5, 5],
    [-R1 - 3, -W0, -R1 + 3, W0], [R1 - 3, -W0, R1 + 3, W0],
    [-W0, -R1 - 3, W0, -R1 + 3], [-W0, R1 - 3, W0, R1 + 3],
  ];
  for (const q of streets) rect(...q);
  rect(-P, -P, P, P);
  // outer wall patrol lane (3.6m wide: S-5.2 to S-1.6) + inward bypass jogs at towers/gates so players can sprint 360 deg around the inner wall
  const patrolSegs = [
    [-W0, -W1, W0, -W0], [-W0, W0, W0, W1],
    [-W1, -W0, -W0, W0], [W0, -W0, W1, W0],
  ];
  for (const q of patrolSegs) rect(...q);
  // bypass jogs around corner towers, mid-wall towers, and gatehouses
  const cj = big ? 8.2 : 6.8, mj = big ? 7.4 : 6.2, gj = big ? 6.6 : 5.8;
  const jogs = [
    [-S + 1.6, -S + 1.6, -S + cj, -S + cj], [S - cj, -S + 1.6, S - 1.6, -S + cj],
    [-S + 1.6, S - cj, -S + cj, S - 1.6], [S - cj, S - cj, S - 1.6, S - 1.6],
    [-S + 1.6, 0.5 * S - 5.2, -S + mj, 0.5 * S + 5.2], [S - mj, -0.5 * S - 5.2, S - 1.6, -0.5 * S + 5.2],
    [0.5 * S - 5.2, -S + 1.6, 0.5 * S + 5.2, -S + mj], [-0.5 * S - 5.2, S - mj, -0.5 * S + 5.2, S - 1.6],
    [-12, -S + 1.6, 12, -S + gj], [-12, S - gj, 12, S - 1.6],
    [-S + 1.6, -12, -S + gj, 12], [S - gj, -12, S - 1.6, 12],
  ];
  for (const q of jogs) rect(...q);
  yield;

  // ---- landmarks by distinct district (every footprint reserved in lmRes before alleys & houses)
  const forecourts = [];
  if (big) {
    const Imid = Math.round((P + R1 - 3) / 2), Omid = Math.round((R1 + 3 + W0) / 2);
    // NE Sacred & Scholarly Quarter: Grand Cathedral + Scriptorium
    const chX = Imid, chZ = -20.5;
    church(cx + chX, cz + chZ, { y, w: 12, d: 26 });
    lmRect(chX - 7, chZ - 20.5, chX + 7, chZ + 13.5);
    forecourts.push(['flag', chX - 6.5, chZ + 12.5, chX + 6.5, -5]);
    extraTree('cypress', cx + chX - 5.2, cz - 6.4, 0.92);
    extraTree('cypress', cx + chX + 5.2, cz - 6.4, 0.92);
    W.places.push({ name: 'Church of St. ' + take(nm, SAINTS), x: cx + chX, z: cz + chZ - 16, small: true });

    const scX = 13, scZ = -31;
    building('scriptorium', cx + scX, cz + scZ, -Math.PI / 2, y, { style: 'town' });
    lmRect(scX - 5.2, scZ - 6.2, scX + 5.2, scZ + 6.2);
    forecourts.push(['flag', 5, scZ - 3.2, scX - 4.2, scZ + 3.2]);
    W.places.push({ name: 'The Scriptorium', x: cx + scX, z: cz + scZ, small: true });

    // NW Civic & Noble Quarter: Town Hall + Civic Clock Tower + Noble Manor + Granary
    const thX = -Imid, thZ = -30;
    townHall(cx + thX, cz + thZ, y, cols);
    lmRect(thX - 9, thZ - 11, thX + 9, thZ + 8);
    forecourts.push(['flag', thX - 7.5, thZ + 6.5, thX + 7.5, -P]);

    const ctX = -11.5, ctZ = -26.5;
    building('clocktower', cx + ctX, cz + ctZ, 0, y, { style: 'town' });
    lmRect(ctX - 4.0, ctZ - 4.0, ctX + 4.0, ctZ + 4.0);
    forecourts.push(['flag', ctX - 3.8, ctZ + 2.8, ctX + 3.8, -P]);

    const mnX = -24, mnZ = -Omid;
    manor(cx + mnX, cz + mnZ, y, cols);
    lmRect(mnX - 8.5, mnZ - 6, mnX + 8.5, mnZ + 13);
    forecourts.push(['flag', mnX - 2.2, mnZ + 12, mnX + 2.2, -(R1 + 3)]);

    const grX = -Omid, grZ = -16;
    granary(cx + grX, cz + grZ, y);
    lmRect(grX - 9, grZ - 5, grX + 9, grZ + 9);
    forecourts.push(['dirt', grX - 8.5, grZ + 3.5, grX + 8.5, -5]);

    // SW Tavern, Bath & Residential Quarter: Grand Tavern + Bathhouse + Stables + Almshouse
    const innX = -Imid, innZ = 29;
    building('tavern', cx + innX, cz + innZ, Math.PI, y, { style: 'town', loot: 'tavern' });
    lmRect(innX - 8.5, innZ - 7, innX + 8.5, innZ + 7);
    forecourts.push(['cobble', innX - 7.5, P, innX + 7.5, innZ - 4.5]);
    W.places.push({ name: take(nm, INNS), x: cx + innX, z: cz + innZ + 6, small: true });

    const bhX = -31, bhZ = 13;
    building('bathhouse', cx + bhX, cz + bhZ, Math.PI, y, { style: 'town' });
    lmRect(bhX - 6.0, bhZ - 5.2, bhX + 6.0, bhZ + 5.2);
    forecourts.push(['cobble', bhX - 5.8, 5, bhX + 5.8, bhZ - 3.8]);

    const sbX = -Omid - 1, sbZ = 16;
    stables(cx + sbX, cz + sbZ, y, 0);
    lmRect(sbX - 8, sbZ - 5, sbX + 10.5, sbZ + 6.5);
    forecourts.push(['dirt', sbX - 8, sbZ + 3, sbX + 9, sbZ + 11.5]);

    const alX = -24, alZ = Math.round(W0 - 10);
    building('alms', cx + alX, cz + alZ, Math.PI, y, { style: 'town' });
    lmRect(alX - 6.5, alZ - 4.5, alX + 6.5, alZ + 4.5);
    forecourts.push(['dirt', alX - 6.5, alZ - 7.5, alX + 6.5, alZ - 3.5]);

    // SE Trade, Craft & Guard Quarter: Market Hall + Bakery + Apothecary + Guildhall + Smithy/Forge + Warehouse + Barracks
    const mhX = Imid - 0.5, mhZ = 29;
    marketHall(cx + mhX, cz + mhZ, y);
    lmRect(mhX - 10, mhZ - 6, mhX + 10, mhZ + 6);
    forecourts.push(['cobble', mhX - 9.5, mhZ - 7, mhX + 9.5, mhZ + 7]);

    const bkX = Imid - 0.5, bkZ = 13;
    building('bakery', cx + bkX, cz + bkZ, Math.PI, y, { style: 'town' });
    lmRect(bkX - 6.0, bkZ - 5.0, bkX + 6.0, bkZ + 5.0);
    forecourts.push(['cobble', bkX - 5.8, 5, bkX + 5.8, bkZ - 3.5]);

    const apX = 12, apZ = 30;
    building('apothecary', cx + apX, cz + apZ, -Math.PI / 2, y, { style: 'town' });
    lmRect(apX - 5.0, apZ - 4.8, apX + 5.0, apZ + 4.8);
    forecourts.push(['cobble', 5, apZ - 4.4, apX - 3.8, apZ + 4.4]);

    const ghX = Omid, ghZ = 14;
    building('guildhall', cx + ghX, cz + ghZ, Math.PI, y, { style: 'town', loot: 'market' });
    lmRect(ghX - 8, ghZ - 6, ghX + 8, ghZ + 6);
    forecourts.push(['flag', ghX - 7.5, 5, ghX + 7.5, ghZ - 4.2]);
    W.places.push({ name: 'Merchant Guildhall', x: cx + ghX, z: cz + ghZ, small: true });

    const smX = Omid, smZ = 32;
    if (R() < 0.5) smithy(cx + smX, cz + smZ); else building('forge', cx + smX, cz + smZ, 0, y, { style: 'town' });
    lmRect(smX - 6.5, smZ - 5.5, smX + 6.5, smZ + 5.5);
    forecourts.push(['dirt', smX - 6.5, smZ - 5.5, smX + 6.5, R1 - 3]);

    const whX = Omid - 2, whZ = Omid - 2;
    building('warehouse', cx + whX, cz + whZ, Math.PI, y, { style: 'town' });
    lmRect(whX - 7.0, whZ - 5.5, whX + 7.0, whZ + 5.5);
    forecourts.push(['cobble', whX - 7.5, R1 + 3, whX + 7.5, whZ - 4.0]);
    cart(cx + whX + 7.2, cz + whZ - 7.5, 0.35, y);
    lmRect(whX + 5.2, whZ - 9.5, whX + 9.2, whZ - 5.5);

    const brX = 17, brZ = Omid;
    house({ x: cx + brX, z: cz + brZ, w: 14, d: 9, ry: -Math.PI / 2, enter: true, kind: 'barracks', loot: 'military', wall: 'stone', roof: 'tiles', doorX: 0, timber: false });
    lmRect(brX - 5.5, brZ - 8, brX + 5.5, brZ + 8);
    forecourts.push(['cobble', 5, brZ - 7.5, brX - 4.2, brZ + 7.5]);
    for (let i = 0; i < 4; i++) W.spawns.push({ x: cx + brX - 7 + (R() - 0.5) * 3, z: cz + brZ + (R() - 0.5) * 12, zone: 'guard', next: 0 });
    { const F = frame(cx + brX, cz + brZ, -Math.PI / 2); bannerPole(...F.P(-3.5, 6.2), y, -Math.PI / 2, cols); bannerPole(...F.P(3.5, 6.2), y, -Math.PI / 2, cols); }
  } else {
    const Tmid = Math.round((R1 + 3 + W0) / 2), Tinn = (P + R1 - 3) / 2;
    // NE: Church + Stables
    const chX = Tmid, chZ = -12;
    church(cx + chX, cz + chZ, { y, w: 8, d: 11.5, H: 7, tw: 4, th: 15 });
    lmRect(chX - 4.5, chZ - 10, chX + 4.5, chZ + 6);
    forecourts.push(['flag', chX - 4.5, chZ + 5.5, chX + 4.5, -5]);
    extraTree('cypress', cx + chX - 3.6, cz - 6.0, 0.82);
    extraTree('cypress', cx + chX + 3.6, cz - 6.0, 0.82);
    W.places.push({ name: 'Church of St. ' + take(nm, SAINTS), x: cx + chX, z: cz + chZ - 11, small: true });

    const sbX = 13, sbZ = -Tmid;
    stables(cx + sbX, cz + sbZ, y, 0);
    lmRect(sbX - 7.5, sbZ - 4.2, sbX + 9.5, sbZ + 5.8);
    forecourts.push(['dirt', sbX - 7, sbZ + 3, sbX + 8.5, -(R1 + 3)]);

    // NW: Civic Clock Tower + Apothecary + Smithy/Forge
    const ctX = -Tinn, ctZ = -Tinn;
    building('clocktower', cx + ctX, cz + ctZ, 0, y, { style: 'town' });
    lmRect(ctX - 3.8, ctZ - 3.8, ctX + 3.8, ctZ + 3.8);
    forecourts.push(['flag', ctX - 3.6, ctZ + 2.5, ctX + 3.6, -P]);

    const apX = -14, apZ = -Tmid;
    building('apothecary', cx + apX, cz + apZ, 0, y, { style: 'town' });
    lmRect(apX - 4.8, apZ - 5.0, apX + 4.8, apZ + 5.0);
    forecourts.push(['cobble', apX - 4.5, apZ + 3.8, apX + 4.5, -(R1 + 3)]);

    const smX = -Tmid, smZ = -14;
    if (R() < 0.5) smithy(cx + smX, cz + smZ); else building('forge', cx + smX, cz + smZ, Math.PI / 2, y, { style: 'town' });
    lmRect(smX - 6.0, smZ - 5.0, smX + 6.0, smZ + 5.0);
    forecourts.push(['dirt', smX - 5.8, smZ - 5.0, -(R1 + 3), smZ + 5.0]);

    // SW: Grand Tavern
    const innX = -14, innZ = Tmid;
    building('tavern', cx + innX, cz + innZ, Math.PI, y, { style: 'town', loot: 'tavern' });
    lmRect(innX - 7.0, innZ - 5.5, innX + 7.0, innZ + 5.5);
    forecourts.push(['cobble', innX - 6.5, R1 + 3, innX + 6.5, innZ - 4.0]);
    W.places.push({ name: take(nm, INNS), x: cx + innX, z: cz + innZ + 6, small: true });

    // SE: Bakery + Guardhouse + Warehouse
    const bkX = Tmid, bkZ = 13;
    building('bakery', cx + bkX, cz + bkZ, Math.PI, y, { style: 'town' });
    lmRect(bkX - 5.8, bkZ - 4.8, bkX + 5.8, bkZ + 4.8);
    forecourts.push(['cobble', bkX - 5.5, 5, bkX + 5.5, bkZ - 3.5]);

    const ghX = 14, ghZ = Tmid;
    house({ x: cx + ghX, z: cz + ghZ, w: 10, d: 7, ry: Math.PI, enter: true, kind: 'barracks', loot: 'military', wall: 'stone', roof: 'tiles', doorX: 0, timber: false });
    lmRect(ghX - 5.5, ghZ - 4.2, ghX + 5.5, ghZ + 4.2);
    forecourts.push(['cobble', ghX - 5.2, R1 + 3, ghX + 5.2, ghZ - 3.2]);
    for (let i = 0; i < 3; i++) W.spawns.push({ x: cx + ghX + (R() - 0.5) * 8, z: cz + ghZ - 5.5, zone: 'guard', next: 0 });

    const whX = Tmid - 0.5, whZ = Tmid - 0.5;
    building('warehouse', cx + whX, cz + whZ, Math.PI, y, { style: 'town' });
    lmRect(whX - 6.8, whZ - 5.3, whX + 6.8, whZ + 5.3);
    forecourts.push(['cobble', whX - 6.5, R1 + 3, whX + 6.5, whZ - 4.0]);
  }
  yield;

  // ---- defined narrow walkable alleyways (2.8m wide, reserved in res before houses/clutter!)
  const ah = 1.4;
  const alleyCands = big ? (() => {
    const Omid = Math.round((R1 + 3 + W0) / 2);
    return [
      // inner cobble alleys linking plaza / main avenues to ring streets (6)
      [22.4 - ah, -(R1 - 3), 22.4 + ah, -5, 'cobble'],         // NE between plaza/scriptorium & cathedral
      [-19.2 - ah, -(R1 - 3), -19.2 + ah, -P, 'cobble'],       // NW between town hall & clocktower
      [-(R1 - 3), -13 - ah, -P, -13 + ah, 'cobble'],           // NW inner west block
      [-14 - ah, P, -14 + ah, R1 - 3, 'cobble'],               // SW inner tavern quarter
      [P, 20.5 - ah, R1 - 3, 20.5 + ah, 'cobble'],             // SE between bakery & market hall
      [19.25 - ah, P, 19.25 + ah, R1 - 3, 'cobble'],           // SE between apothecary & market hall
      // outer alleys linking ring streets to outer wall patrol lane (6 across all 4 quarters)
      [24 - ah, -W0, 24 + ah, -(R1 + 3), 'cobble'],            // NE outer north
      [R1 + 3, -24 - ah, W0, -24 + ah, 'dirt'],                // NE outer east
      [-Omid - ah, -W0, -Omid + ah, -(R1 + 3), 'dirt'],        // NW outer corner
      [-W0, -31 - ah, -(R1 + 3), -31 + ah, 'dirt'],            // NW outer west (north of granary)
      [-W0, 33 - ah, -(R1 + 3), 33 + ah, 'dirt'],              // SW outer west (south of stables)
      [32 - ah, R1 + 3, 32 + ah, W0, 'cobble'],                // SE outer south (east of barracks)
    ];
  })() : (() => {
    const Tmid = Math.round((R1 + 3 + W0) / 2);
    return [
      [5, -18.5 - ah, R1 - 3, -18.5 + ah, 'cobble'],           // NE inner
      [-18.5 - ah, 5, -18.5 + ah, R1 - 3, 'cobble'],           // SW inner
      [18.5 - ah, 5, 18.5 + ah, R1 - 3, 'cobble'],             // SE inner
      [-Tmid - ah, -W0, -Tmid + ah, -(R1 + 3), 'dirt'],        // NW outer corner
      [R1 + 3, -Tmid - ah, W0, -Tmid + ah, 'dirt'],            // NE outer corner
      [-W0, 14 - ah, -(R1 + 3), 14 + ah, 'dirt'],              // SW outer west
    ];
  })();
  const alleys = [];
  const plazaBox = [cx - P, cz - P, cx + P, cz + P];
  for (const cand of alleyCands) {
    const [ax0, az0, ax1, az1] = cand;
    const raw = [cx + ax0, cz + az0, cx + ax1, cz + az1];
    const pad = [raw[0] - 0.5, raw[1] - 0.5, raw[2] + 0.5, raw[3] + 0.5];
    if (ov(raw, plazaBox) || lmRes.some((q) => ov(pad, q))) continue;
    if (alleys.some((a) => ov(raw, [cx + a[0], cz + a[1], cx + a[2], cz + a[3]]))) continue;
    alleys.push(cand);
    rect(ax0, az0, ax1, az1);
  }

  // ---- paint structured ground hierarchy & record W.streets for the parchment map
  // 1) outer wall patrol lane (dirt + cobble bypass pads) & outer dirt alleys
  for (const [x0, z0, x1, z1] of patrolSegs) addStreet('dirt', x0, z0, x1, z1);
  for (const [x0, z0, x1, z1] of jogs) addStreet('dirt', x0, z0, x1, z1);
  for (const [ax0, az0, ax1, az1, mat] of alleys) if (mat === 'dirt') addStreet('dirt', ax0, az0, ax1, az1);
  // 2) secondary ring streets & inner cobble alleys
  for (let si = 2; si < streets.length; si++) addStreet('cobble', ...streets[si]);
  for (const [ax0, az0, ax1, az1, mat] of alleys) if (mat === 'cobble') addStreet('cobble', ax0, az0, ax1, az1);
  // 3) main grand boulevards: 10m cobble sidewalks + inner 6.4m flagstone central roadway
  addStreet('cobble', -5, -S + 1.5, 5, S - 1.5);
  addStreet('cobble', -S + 1.5, -5, S - 1.5, 5);
  addStreet('flag', -3.2, -S + 1.5, 3.2, S - 1.5);
  addStreet('flag', -S + 1.5, -3.2, S - 1.5, 3.2);
  // 4) flagstone crosswalk pads where ring streets meet main boulevards & ring corner squares
  for (const sgn of [-1, 1]) {
    addStreet('flag', -5.4, sgn * R1 - 1.2, 5.4, sgn * R1 + 1.2);
    addStreet('flag', sgn * R1 - 1.2, -5.4, sgn * R1 + 1.2, 5.4);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) addStreet('flag', sx * R1 - 2.6, sz * R1 - 2.6, sx * R1 + 2.6, sz * R1 + 2.6);
  // 5) central market square: cobble perimeter border + grand flagstone interior
  addStreet('cobble', -P, -P, P, P);
  addStreet('flag', -(P - 1.5), -(P - 1.5), P - 1.5, P - 1.5);
  // 6) landmark forecourts
  for (const [k, x0, z0, x1, z1] of forecourts) addStreet(k, x0, z0, x1, z1);

  // ---- low raised stone curb edging along grand boulevards (0.12m high, non-blocking) + plaza gateway bollards
  {
    const curbCol = [0.76, 0.74, 0.7, 1];
    const curbSegments = (alongZ) => {
      const breaks = [[-P - 0.2, P + 0.2], [-R1 - 3.2, -R1 + 3.2], [R1 - 3.2, R1 + 3.2]];
      for (const [ax0, az0, ax1, az1] of alleys) {
        if (alongZ && ax0 <= 5.2 && ax1 >= -5.2) breaks.push([az0 - 0.3, az1 + 0.3]);
        if (!alongZ && az0 <= 5.2 && az1 >= -5.2) breaks.push([ax0 - 0.3, ax1 + 0.3]);
      }
      for (const side of [-1, 1]) {
        let cur = -(W0 - 0.5);
        const end = W0 - 0.5;
        const sorted = breaks.slice().sort((a, b) => a[0] - b[0]);
        for (const [b0, b1] of sorted) {
          if (b0 > cur + 1.2) {
            const len = Math.min(b0, end) - cur, mid = (cur + Math.min(b0, end)) / 2;
            if (alongZ) B.box('stone', cx + side * 3.28, y + 0.06, cz + mid, 0.22, 0.12, len, 0, { col: curbCol, skip: 'b' });
            else B.box('stone', cx + mid, y + 0.06, cz + side * 3.28, len, 0.12, 0.22, 0, { col: curbCol, skip: 'b' });
          }
          if (b1 > cur) cur = b1;
        }
        if (end > cur + 1.2) {
          const len = end - cur, mid = (cur + end) / 2;
          if (alongZ) B.box('stone', cx + side * 3.28, y + 0.06, cz + mid, 0.22, 0.12, len, 0, { col: curbCol, skip: 'b' });
          else B.box('stone', cx + mid, y + 0.06, cz + side * 3.28, len, 0.12, 0.22, 0, { col: curbCol, skip: 'b' });
        }
      }
    };
    B.detail = 'M';
    curbSegments(true);
    curbSegments(false);
    B.detail = false;
    for (const sgn of [-1, 1]) for (const side of [-1, 1]) {
      bollard(cx + side * 4.35, cz + sgn * (P + 0.5), y);
      bollard(cx + sgn * (P + 0.5), cz + side * 4.35, y);
    }
  }

  // ---- the central market square
  if (big) {
    fountain(cx, cz, y);
    marketCross(cx - 7.0, cz - 7.0, y);
    if (R() < 0.42) cookingPot(cx + 6.8, cz + 6.8, y);
  } else {
    well(cx, cz, y);
    marketCross(cx - 4.4, cz - 4.4, y);
    if (R() < 0.42) cookingPot(cx + 4.4, cz + 4.4, y);
  }
  // decorative inlaid cobblestone ring & cardinal cross pattern around central fountain/well (non-blocking)
  {
    const ir = big ? 5.2 : 3.2, span = P - 2.6, inlayCol = [0.7, 0.68, 0.64, 1];
    B.detail = 'M';
    const ringSegL = Math.min(1.3, 2 * (ir - 0.275) * Math.tan(Math.PI / 16) - 0.04);
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2;
      B.box('cobble', cx + Math.cos(a) * ir, y + 0.025, cz + Math.sin(a) * ir, 0.55, 0.05, ringSegL, -a, { col: inlayCol, skip: 'b' });
    }
    for (const sgn of [-1, 1]) {
      const rl = span - ir - 0.5, rm = ir + 0.5 + rl / 2;
      if (rl > 1) {
        B.box('cobble', cx + sgn * rm, y + 0.022, cz, rl, 0.044, 1.1, 0, { col: inlayCol, skip: 'b' });
        B.box('cobble', cx, y + 0.022, cz + sgn * rm, 1.1, 0.044, rl, 0, { col: inlayCol, skip: 'b' });
      }
    }
    B.detail = false;
  }
  const nst = big ? 8 : 5, sr = big ? 13.2 : 8.6;
  for (let i = 0; i < nst; i++) { const a = (i + 0.5) / nst * 6.28 + 0.22, x = cx + Math.cos(a) * sr, z = cz + Math.sin(a) * sr; mstall(x, z, Math.atan2(cx - x, cz - z), y, R() < 0.5 ? 'market' : 'food', pick(R, AWN), pick(R, Object.keys(GOODS))); }
  if (big) gibbet(cx + P - 5.2, cz - P + 5.2, y);
  else plazaPlanter(cx + P - 3.2, cz - P + 3.2, y, 'cypress');
  pillory(cx - P + 5.2, cz + P - 5.2, y, 0.4);
  noticeBoard(cx + P - 2.2, cz + P - 6.2, y, -Math.PI / 2);
  for (const [k, a] of [[1, 0], [-1, Math.PI]]) {
    bench(cx + k * (P - 2.2), cz + k * 2.2, y, a + Math.PI / 2);
    extraBush('hedgerow', cx + k * (P - 2.0), cz + k * 4.4, 0.72, 0);
  }
  lantern(cx + P - 1.2, cz - P + 1.2, y, Math.PI * 0.75, true); lantern(cx - P + 1.2, cz + P - 1.2, y, -Math.PI / 4, true);
  for (const s2 of [-1, 1]) bannerPole(cx + s2 * 7, cz - P + 1.5, y, 0, cols);
  plazaPlanter(cx - P + 3.2, cz - P + 3.2, y, pick(R, ['birch', 'autumn', 'orchard']));
  plazaPlanter(cx + P - 3.2, cz + P - 3.2, y, pick(R, ['autumn', 'orchard', 'birch', 'cypress']));
  for (let i = 0; i < (big ? 7 : 4); i++) W.spawns.push({ x: cx + (R() - 0.5) * P * 1.6, z: cz + (R() - 0.5) * P * 1.6, zone: 'city', next: 0 });
  W.crows.push([cx, y + 18, cz]);

  // ---- street lamps along the main grand boulevards
  for (const sgn of [-1, 1]) for (let t = P + 8, k = 0; t < S - 8; t += 22, k++) {
    const side = k % 2 ? 1 : -1;
    lantern(cx + side * 4.4, cz + sgn * t, y, side > 0 ? Math.PI : 0, k % 3 === 0);
    lantern(cx + sgn * t, cz + side * 4.4, y, side > 0 ? Math.PI / 2 : -Math.PI / 2, k % 3 === 1);
  }

  // ---- houses along every street (blending rowhouse, timbered, courtyardhouse, alms, towerhouse & shop-fronted houses)
  const tryHouse = (x, z, w, d, ry) => {
    const vert = Math.abs(Math.sin(ry)) > 0.5, hx = (vert ? d : w) / 2, hz = (vert ? w : d) / 2;
    const r = [x - hx - 0.2, z - hz - 0.2, x + hx + 0.2, z + hz + 0.2];
    if (r[0] < cx - W0 || r[2] > cx + W0 || r[1] < cz - W0 || r[3] > cz + W0) return false;
    for (const q of res) if (ov(r, q)) return false;
    for (const q of placed) if (ov(r, q)) return false;
    placed.push(r); homes.push(r); return true;
  };
  for (let si = 0; si < streets.length; si++) {
    const s0 = streets[si], q = [cx + s0[0], cz + s0[1], cx + s0[2], cz + s0[3]], onMain = si < 2, alongZ = (q[3] - q[1]) > (q[2] - q[0]);
    for (const side of [-1, 1]) {
      let t = (alongZ ? q[1] : q[0]) + 1; const end = alongZ ? q[3] : q[2];
      while (t < end - 4) {
        let special = null, w, d;
        if (!onMain && R() < 0.14) { special = 'courtyardhouse'; w = 11.5; d = 11; }
        else if (!onMain && big && R() < 0.08) { special = 'alms'; w = 12; d = 7.5; }
        else { w = R() < 0.36 ? 5 + Math.floor(R() * 2) : 6 + Math.floor(R() * 4); d = 7 + Math.floor(R() * 3); }
        const edge = alongZ ? (side < 0 ? q[0] : q[2]) : (side < 0 ? q[1] : q[3]);
        const across = edge + side * (d / 2 + 0.4);
        let x, z, ry;
        if (alongZ) { x = across; z = t + w / 2; ry = side < 0 ? Math.PI / 2 : -Math.PI / 2; } else { z = across; x = t + w / 2; ry = side < 0 ? 0 : Math.PI; }
        if (tryHouse(x, z, w, d, ry)) {
          const h = special
            ? building(special, x, z, ry, y, { style: 'town', loot: special === 'courtyardhouse' ? 'clothes' : 'house' })
            : cityHouse({ x, z, w, d, ry }, big, onMain);
          yield;
          const [fx, fz] = rotY(0, d / 2 + 2.5, Math.cos(ry), Math.sin(ry));
          if (R() < 0.55) W.spawns.push({ x: x + fx, z: z + fz, zone: 'city', next: 0 });
          if (h.enter && R() < 0.25) W.spawns.push({ x, z, zone: 'city', next: 0, indoor: true });
          t += w + (R() < 0.3 ? 1 + R() * 2 : 0.05);
        } else if (special) {
          // retry narrower plot if courtyardhouse/alms didn't fit
          const sw = 5.5 + Math.floor(R() * 2), sd = 7 + Math.floor(R() * 2);
          const sacross = edge + side * (sd / 2 + 0.4);
          const sx = alongZ ? sacross : t + sw / 2, sz = alongZ ? t + sw / 2 : sacross;
          if (tryHouse(sx, sz, sw, sd, ry)) {
            cityHouse({ x: sx, z: sz, w: sw, d: sd, ry }, big, onMain); yield;
            t += sw + 0.5;
          } else t += 2;
        } else t += 2;
      }
    }
  }
  // ---- modest dwellings facing the inner wall patrol lane in big cities (leaving green pockets between ring & walls)
  if (big) {
    const laneSides = [
      { alongZ: false, edge: cz - W0, side: 1, ry: Math.PI },
      { alongZ: false, edge: cz + W0, side: -1, ry: 0 },
      { alongZ: true, edge: cx - W0, side: 1, ry: -Math.PI / 2 },
      { alongZ: true, edge: cx + W0, side: -1, ry: Math.PI / 2 },
    ];
    for (const ls of laneSides) {
      let t = (ls.alongZ ? cz : cx) - W0 + 6;
      const end = (ls.alongZ ? cz : cx) + W0 - 6;
      while (t < end - 6) {
        if (R() > 0.62) { t += 7; continue; }
        const w = 5.5 + Math.floor(R() * 3), d = 7 + Math.floor(R() * 2);
        const across = ls.edge + ls.side * (d / 2 + 0.5);
        const x = ls.alongZ ? across : t + w / 2, z = ls.alongZ ? t + w / 2 : across;
        if (tryHouse(x, z, w, d, ls.ry)) {
          cityHouse({ x, z, w, d, ry: ls.ry }, big, false); yield;
          t += w + 2.5 + R() * 4;
        } else t += 3.5;
      }
    }
  }

  const inHouse = (x, z) => homes.some((r) => x > r[0] && x < r[2] && z > r[1] && z < r[3]);
  // ---- dress every alleyway (archways, flying beams, laundry, lanterns, tucked clutter, hidden loot & spawns)
  for (let ai = 0; ai < alleys.length; ai++) {
    const [ax0, az0, ax1, az1, mat] = alleys[ai];
    dressAlley(cx, cz, ax0, az0, ax1, az1, y, big, mat, ai % 3 === 0, inHouse);
    if (ai % 4 === 3) yield;
  }

  // ---- washing strung across the secondary ring streets
  for (let si = 2; si < streets.length; si++) {
    const q = streets[si], alongZ = (q[3] - q[1]) > (q[2] - q[0]);
    for (let t = (alongZ ? q[1] : q[0]) + 6; t < (alongZ ? q[3] : q[2]) - 6; t += 9) {
      if (R() > 0.35) continue;
      const a = alongZ ? [cx + q[0] - 0.9, cz + t] : [cx + t, cz + q[1] - 0.9], b = alongZ ? [cx + q[2] + 0.9, cz + t] : [cx + t, cz + q[3] + 0.9];
      if (inHouse(...a) && inHouse(...b)) { B.detail = 'M'; laundry(a[0], a[1], b[0], b[1], y + 4.3 + R() * 0.8); B.detail = false; }
    }
  }

  // ---- leafy backyards & gardens (natural earthy/grassy courtyard pockets!)
  const yardTrees = ['oak', 'birch', 'autumn', 'orchard', 'cypress'];
  const yardBushes = ['hedgerow', 'gorse', 'ferncluster'];
  let prevYard = null;
  for (let i = 0; i < (big ? 155 : 70); i++) {
    if (i % 14 === 13) yield;
    const x = cx + (R() - 0.5) * (W0 * 2 - 4), z = cz + (R() - 0.5) * (W0 * 2 - 4), r = [x - 1.6, z - 1.6, x + 1.6, z + 1.6];
    if (res.some((q) => ov(r, q)) || placed.some((q) => ov(r, q))) continue;
    const k = R(), F = frame(x, z, R() * 6);
    B.detail = true;
    if (k < 0.13) pCrate(F, 0, 0, y, 'house', R() < 0.5);
    else if (k < 0.24) pBarrel(F, 0, 0, y, 'house', R() < 0.4);
    else if (k < 0.31) cart(x, z, R() * 6, y);
    else if (k < 0.39) woodpile(x, z, y, R() * 3);
    else if (k < 0.44) hayPile(x, z, y);
    else if (k < 0.56) {
      B.detail = false;
      garden(x, z, y, R() < 0.5 ? 0 : Math.PI / 2, 2.8, 2.2);
      if (prevYard && Math.hypot(x - prevYard[0], z - prevYard[1]) < 15) paintPath('dirt', x, z, prevYard[0], prevYard[1], 1.5);
      prevYard = [x, z];
    }
    else if (k < 0.62) { B.detail = false; coop(x, z, y, R() * 6); }
    else if (k < 0.66) beehive(x, z, y);
    else if (k < 0.76) { B.detail = false; extraTree(pick(R, yardTrees), x, z, 0.65 + R() * 0.28); }
    else if (k < 0.85) { B.detail = false; extraBush(pick(R, yardBushes), x, z, 0.72 + R() * 0.32, R() * 6); }
    else if (k < 0.91) {
      bench(x, z, y, R() * 6);
      if (prevYard && Math.hypot(x - prevYard[0], z - prevYard[1]) < 14) paintPath('dirt', x, z, prevYard[0], prevYard[1], 1.4);
      prevYard = [x, z];
    }
    else if (k < 0.95) trough(x, z, y, R() * 6);
    else groundLoot(x, y, z, 'house', 1);
    B.detail = false;
    placed.push(r);
  }

  occMark(cx - S - 6, cz - S - 6, cx + S + 6, cz + S + 6); clearMark(cx, cz, S * 1.42 + 8);
  W.places.push({ name: s.name, x: cx, z: cz, big: big, mid: !big, r: S });
}

// ======================= hilltop castle (multi-level fortress, enterable keep & 3-level undercroft) =======================
function* castle(s) {
  const cx = s.x, cz = s.z, y = s.h; setCY(y);
  const col = [0.78, 0.76, 0.73, 1], colD = [0.64, 0.62, 0.59, 1];
  const innStone = [0.50, 0.48, 0.46, 0.16], innFloor = [0.56, 0.54, 0.50, 0.18], innWood = [0.52, 0.39, 0.28, 0.20];
  const cols = [[0.56, 0.11, 0.10], [0.90, 0.76, 0.30]];

  // Helper: split [a0, a1] x [b0, b1] around an optional cutout [hx0, hx1, hz0, hz1]
  const splitHole = (x0, x1, z0, z1, hole) => {
    if (!hole) return [[x0, x1, z0, z1]];
    const [hx0, hx1, hz0, hz1] = hole;
    const cx0 = clamp(hx0, x0, x1), cx1 = clamp(hx1, x0, x1), cz0 = clamp(hz0, z0, z1), cz1 = clamp(hz1, z0, z1);
    if (cx1 <= cx0 + 0.05 || cz1 <= cz0 + 0.05) return [[x0, x1, z0, z1]];
    const out = [];
    if (cx0 > x0 + 0.05) out.push([x0, cx0, z0, z1]);
    if (cx1 < x1 - 0.05) out.push([cx1, x1, z0, z1]);
    if (cz0 > z0 + 0.05) out.push([cx0, cx1, z0, cz0]);
    if (cz1 < z1 - 0.05) out.push([cx0, cx1, cz1, z1]);
    return out;
  };

  // Helper: walkable rampart curtain wall with outer crenellated merlons & inner curb parapet (supports inner gaps for stairs!)
  const rampartWall = (ax, az, bx, bz, T3, H, outDir, innerGaps = []) => {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const alongX = Math.abs(bx - ax) >= Math.abs(bz - az);
    const sx = alongX ? Math.abs(bx - ax) : T3, sz = alongX ? T3 : Math.abs(bz - az);
    const len = Math.max(sx, sz);
    B.box('mossstone', mx, y + H / 2 - 1.5, mz, sx, H + 3, sz, 0, { col, uvs: 3 });
    addCol(mx, mz, sx / 2, sz / 2, 0, y - 3, y + H);
    addFloor(mx, mz, sx / 2 + 0.12, sz / 2 + 0.12, 0, y + H, true);

    // Outer solid breastwork sill (0.58 m) + crenellated merlons (1.35 m tall) with collider along the outer edge
    const oOff = outDir * (T3 / 2 - 0.34);
    const ox = alongX ? mx : mx + oOff, oz = alongX ? mz + oOff : mz;
    B.box('mossstone', ox, y + H + 0.29, oz, alongX ? len : 0.68, 0.58, alongX ? 0.68 : len, 0, { col, skip: 'b', uvs: 2.5 });
    addCol(ox, oz, (alongX ? len : 0.68) / 2, (alongX ? 0.68 : len) / 2, 0, y + H, y + H + 1.32);
    B.detail = 'M';
    for (let t = -len / 2 + 1.0; t < len / 2 - 0.5; t += 2.3) {
      const px = alongX ? mx + t : ox, pz = alongX ? oz : mz + t;
      B.box('mossstone', px, y + H + 0.96, pz, alongX ? 1.25 : 0.68, 0.78, alongX ? 0.68 : 1.25, 0, { col, skip: 'b' });
    }
    B.detail = false;

    // Inner stone curb parapet (0.95 m tall), skipping any open stair-landing gaps
    const iOff = -outDir * (T3 / 2 - 0.24);
    const start = alongX ? Math.min(ax, bx) : Math.min(az, bz);
    const end = alongX ? Math.max(ax, bx) : Math.max(az, bz);
    const cuts = [[start, end]];
    for (const [g0, g1] of innerGaps) {
      for (let k = cuts.length - 1; k >= 0; k--) {
        const [a, b] = cuts[k];
        if (g1 <= a || g0 >= b) continue;
        cuts.splice(k, 1);
        if (g0 > a + 0.2) cuts.push([a, g0]);
        if (g1 < b - 0.2) cuts.push([g1, b]);
      }
    }
    for (const [a, b] of cuts) {
      const sl = b - a, sm = (a + b) / 2;
      const ix = alongX ? sm : mx + iOff, iz = alongX ? mz + iOff : sm;
      B.box('stone', ix, y + H + 0.475, iz, alongX ? sl : 0.46, 0.95, alongX ? 0.46 : sl, 0, { col: colD, skip: 'b', uvs: 2 });
      addCol(ix, iz, (alongX ? sl : 0.46) / 2, (alongX ? 0.46 : sl) / 2, 0, y + H, y + H + 0.96);
    }
  };

  // Helper: solid projecting flanking/corner drum tower
  const solidTower = (tx, tz, r, H) => {
    B.cyl('mossstone', tx, y - 3, tz, r, H + 3, 12, { col, uvs: 3 });
    B.cone('slate', tx, y + H - 0.35, tz, r + 0.95, r * 1.4 + 0.35, 12, { col: [0.52, 0.48, 0.50, 1] });
    addCol(tx, tz, r * 0.72, r * 0.72, 0, y - 3, y + H);
    addCol(tx, tz, r * 0.72, r * 0.72, Math.PI / 4, y - 3, y + H);
  };

  // Helper: hollow climbable multi-level corner tower (ground -> mid -> rampart y+10 -> upper -> crenellated lookout roof y+16.5!)
  const climbableTower = (tx, tz, isEast) => {
    const r = 6.2, wt = 0.9, H = 16.5, N = 12;
    const fy0 = y + 0.2, fy1 = y + 5.1, fy2 = y + 10.0, fy3 = y + 13.25, fy4 = y + H;
    const segLen = 2 * r * Math.tan(Math.PI / N) + 0.16;
    const groundDoor = isEast ? 8 : 10;        // faces inward (NW for SE tower, NE for SW tower) into the Outer Ward!
    const rampDoors = isEast ? [9, 6] : [9, 0]; // -Z onto E/W wall, -X/+X onto South wall!

    const ri = r - wt / 2, ro = r + wt / 2, cosH = Math.cos(Math.PI / N);
    const ringSeg = (i, y0, y1, rIn, rOut, { top = true, bot = false, cOut = col, cIn = innStone, uvs = 3 } = {}) => {
      const a = (i / N) * Math.PI * 2, a0 = ((i - 0.5) / N) * Math.PI * 2, a1 = ((i + 0.5) / N) * Math.PI * 2;
      const riM = rIn / cosH, roM = rOut / cosH;
      const il = [tx + Math.cos(a0) * riM, tz + Math.sin(a0) * riM], ir = [tx + Math.cos(a1) * riM, tz + Math.sin(a1) * riM];
      const ol = [tx + Math.cos(a0) * roM, tz + Math.sin(a0) * roM], or = [tx + Math.cos(a1) * roM, tz + Math.sin(a1) * roM];
      const nx = Math.cos(a), nz = Math.sin(a), h = y1 - y0;
      const ow = Math.hypot(or[0] - ol[0], or[1] - ol[1]), iw = Math.hypot(ir[0] - il[0], ir[1] - il[1]);
      const nv = Math.max(1, Math.round(h / 3));
      B.quad('mossstone', [ol[0], y0, ol[1]], [or[0], y0, or[1]], [or[0], y1, or[1]], [ol[0], y1, ol[1]], [0, 0], [ow / uvs, h / uvs], [nx, 0, nz], cOut, 1, nv);
      B.quad('mossstone', [ir[0], y0, ir[1]], [il[0], y0, il[1]], [il[0], y1, il[1]], [ir[0], y1, ir[1]], [0, 0], [iw / uvs, h / uvs], [-nx, 0, -nz], cIn, 1, nv);
      if (top) B.quad('mossstone', [ol[0], y1, ol[1]], [or[0], y1, or[1]], [ir[0], y1, ir[1]], [il[0], y1, il[1]], [0, 0], [ow / uvs, (rOut - rIn) / uvs], [0, 1, 0], cOut, 1, 1);
      if (bot) B.quad('mossstone', [il[0], y0, il[1]], [ir[0], y0, ir[1]], [or[0], y0, or[1]], [ol[0], y0, ol[1]], [0, 0], [ow / uvs, (rOut - rIn) / uvs], [0, -1, 0], cIn, 1, 1);
    };
    const ringJamb = (jIdx, y0, y1, rIn, rOut, dir) => {
      const aj = ((jIdx - 0.5) / N) * Math.PI * 2, riM = rIn / cosH, roM = rOut / cosH;
      const pi = [tx + Math.cos(aj) * riM, tz + Math.sin(aj) * riM], po = [tx + Math.cos(aj) * roM, tz + Math.sin(aj) * roM];
      const n = [-Math.sin(aj) * dir, 0, Math.cos(aj) * dir], h = y1 - y0;
      B.quad('mossstone', [pi[0], y0, pi[1]], [po[0], y0, po[1]], [po[0], y1, po[1]], [pi[0], y1, pi[1]], [0, 0], [(rOut - rIn) / 3, h / 3], n, col, 1, Math.max(1, Math.round(h / 3)));
    };

    // 12-sided mitered perimeter walls with ground courtyard arch & twin y+10 rampart walk-out archways (zero corner overlap!)
    const wallTop = fy4 - 0.02;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const px = tx + Math.cos(a) * r, pz = tz + Math.sin(a) * r, ry = -a + Math.PI / 2;
      if (i === groundDoor) {
        // Arched ground entrance (y..fy0+3.5 open, solid wall above fy0+3.5..wallTop)
        const dh = 3.5;
        ringSeg(i, fy0 + dh, wallTop, ri, ro, { bot: true });
        ringJamb(i, y - 3, fy0 + dh, ri, ro, 1);
        ringJamb(i + 1, y - 3, fy0 + dh, ri, ro, -1);
        addCol(px, pz, segLen / 2, wt / 2, ry, fy0 + dh, fy4);
        // Stone threshold step into the courtyard
        const sx = tx + Math.cos(a) * (r + 0.65), sz = tz + Math.sin(a) * (r + 0.65);
        B.box('stone', sx, y + 0.08, sz, segLen * 0.85, 0.24, 0.85, ry, { col: colD });
      } else if (rampDoors.includes(i)) {
        // Solid lower wall (y-3..fy2-0.02), open rampart archway (fy2..fy2+3.4), solid upper wall (fy2+3.4..wallTop)
        ringSeg(i, y - 3, fy2 - 0.02, ri, ro);
        addCol(px, pz, segLen / 2, wt / 2, ry, y - 3, fy2);
        const topBot = fy2 + 3.4;
        ringSeg(i, topBot, wallTop, ri, ro, { bot: true });
        ringJamb(i, fy2 - 0.02, topBot, ri, ro, 1);
        ringJamb(i + 1, fy2 - 0.02, topBot, ri, ro, -1);
        addCol(px, pz, segLen / 2, wt / 2, ry, topBot, fy4);
      } else {
        ringSeg(i, y - 3, wallTop, ri, ro);
        addCol(px, pz, segLen / 2, wt / 2, ry, y - 3, fy4);
      }
      // Crenellated mitered breastwork + merlons around the y+16.5 lookout roof!
      ringSeg(i, wallTop, fy4 + 0.60, r - 0.36, r + 0.36, { cIn: col, uvs: 2 });
      B.box('mossstone', px, fy4 + 0.97, pz, segLen * 0.56, 0.74, 0.72, ry, { col, skip: 'b' });
      addCol(px, pz, segLen / 2, 0.38, ry, fy4, fy4 + 1.32);
    }

    // Ground floor stone disc (inscribed octagon-cross floor matching towerDeck so nothing overhangs circular walls)
    const deckRects = [
      [tx - 4.35, tx + 4.35, tz - 4.35, tz + 4.35],
      [tx - 2.55, tx + 2.55, tz - 5.78, tz - 4.35],
      [tx - 2.55, tx + 2.55, tz + 4.35, tz + 5.78],
      [tx - 5.78, tx - 4.35, tz - 2.55, tz + 2.55],
      [tx + 4.35, tx + 5.78, tz - 2.55, tz + 2.55],
    ];
    B.cyl('stone', tx, fy0 - 0.25, tz, r - 0.35, 0.25, N, { top: true, col: innFloor });
    for (const [rx0, rx1, rz0, rz1] of deckRects) {
      addFloor((rx0 + rx1) / 2, (rz0 + rz1) / 2, (rx1 - rx0) / 2 + 0.06, (rz1 - rz0) / 2 + 0.06, 0, fy0, false);
    }

    // Interior decks (octagon-cross clipped cleanly inside the circular stone wall so zero corners ever poke out!)
    const towerDeck = (fy, cutout, isRoof = false) => {
      const colTop = isRoof ? col : innFloor;
      for (const [rx0, rx1, rz0, rz1] of deckRects) {
        for (const [a0, a1, b0, b1] of splitHole(rx0, rx1, rz0, rz1, cutout)) {
          const sw = a1 - a0, sd = b1 - b0;
          if (sw < 0.1 || sd < 0.1) continue;
          const mx = (a0 + a1) / 2, mz = (b0 + b1) / 2;
          B.box('stone', mx, fy - 0.16, mz, sw, 0.32, sd, 0, { col: colTop, fcol: { b: innStone }, uvs: 2.5 });
          addCol(mx, mz, sw / 2, sd / 2, 0, fy - 0.32, fy);
          addFloor(mx, mz, sw / 2 + 0.08, sd / 2 + 0.08, 0, fy, true);
        }
      }
    };
    const towerFlight = (sx, zFrom, zTo, yFrom, yTo, w, steps) => {
      const dz = zTo - zFrom, run = Math.abs(dz) / steps, dir = Math.sign(dz), stepH = (yTo - yFrom) / steps;
      for (let i = 0; i < steps; i++) {
        const sy = yFrom + stepH * (i + 1), sz = zFrom + dir * (i + 0.5) * run, th = i < 2 ? sy - yFrom : 0.26;
        B.box('stone', sx, sy - th / 2, sz, w, th, run + 0.06, 0, { col: innFloor, uvs: 2 });
        addCol(sx, sz, w / 2, (run + 0.06) / 2, 0, sy - th, sy, 'stair');
      }
    };

    const hatchCurb = (fy, x0, x1, z0, z1, exitNorth) => {
      const xm = (x0 + x1) / 2, cw = (x1 - x0) + 0.38;
      const zEnd = exitNorth ? z1 + 0.08 : z0 - 0.08;
      const s0 = exitNorth ? z0 : z0 + 0.03, s1 = exitNorth ? z1 - 0.03 : z1;
      const sLen = s1 - s0, sMid = (s0 + s1) / 2;
      B.box('stone', x0 - 0.08, fy + 0.45, sMid, 0.22, 0.9, sLen, 0, { col: colD }); addCol(x0 - 0.08, sMid, 0.14, sLen / 2, 0, fy, fy + 0.92);
      B.box('stone', x1 + 0.08, fy + 0.45, sMid, 0.22, 0.9, sLen, 0, { col: colD }); addCol(x1 + 0.08, sMid, 0.14, sLen / 2, 0, fy, fy + 0.92);
      B.box('stone', xm, fy + 0.45, zEnd, cw, 0.9, 0.22, 0, { col: colD }); addCol(xm, zEnd, cw / 2, 0.14, 0, fy, fy + 0.92);
    };

    // Level 1 Mid-Landing (fy1) + Flight 1 (fy0 -> fy1 along +X climbing +Z; exits South)
    towerDeck(fy1, [tx + 0.9, tx + 2.8, tz - 2.4, tz + 2.4]);
    towerFlight(tx + 1.85, tz - 2.35, tz + 2.4, fy0, fy1, 1.82, 20);
    hatchCurb(fy1, tx + 0.9, tx + 2.8, tz - 2.4, tz + 2.4, false);
    // Level 2 Rampart Floor (fy2 = y + 10.0) + Flight 2 (fy1 -> fy2 along -X climbing -Z; exits North)
    towerDeck(fy2, [tx - 2.8, tx - 0.9, tz - 2.4, tz + 2.4]);
    towerFlight(tx - 1.85, tz + 2.35, tz - 2.4, fy1, fy2, 1.82, 20);
    hatchCurb(fy2, tx - 2.8, tx - 0.9, tz - 2.4, tz + 2.4, true);
    // Level 3 Upper Landing (fy3) + Flight 3 (fy2 -> fy3 along +X climbing +Z; exits South)
    towerDeck(fy3, [tx + 0.9, tx + 2.8, tz - 2.2, tz + 2.2]);
    towerFlight(tx + 1.85, tz - 2.15, tz + 2.2, fy2, fy3, 1.82, 14);
    hatchCurb(fy3, tx + 0.9, tx + 2.8, tz - 2.2, tz + 2.2, false);
    // Level 4 Crenellated Lookout Roof (fy4 = y + 16.5) + Flight 4 (fy3 -> fy4 along -X climbing -Z; exits North)
    towerDeck(fy4, [tx - 2.8, tx - 0.9, tz - 2.2, tz + 2.2], true);
    towerFlight(tx - 1.85, tz + 2.15, tz - 2.2, fy3, fy4, 1.82, 14);
    hatchCurb(fy4, tx - 2.8, tx - 0.9, tz - 2.2, tz + 2.2, true);

    // Seamless threshold walkways bridging the y+10 rampart doorways to the curtain walls!
    addFloor(tx, tz - r + 0.1, 2.0, 1.4, 0, fy2, true);
    addFloor(tx + (isEast ? -r + 0.1 : r - 0.1), tz, 1.4, 2.0, 0, fy2, true);

    // Interior sconces, supplies & rooftop lookout brazier + armory chest + guard spawn
    const TF = frame(tx, tz, 0);
    B.detail = true;
    pCrate(TF, -1.6, 0.2, fy0, 'military', true);
    pBarrel(TF, -2.2, -1.2, fy0, 'food', true);
    pChest(TF, 2.0, 0.2, fy4, isEast ? Math.PI / 2 : -Math.PI / 2, 'armory');
    pCrate(TF, 2.2, -2.0, fy4, 'military', true);
    B.detail = false;
    addLight(tx, fy0 + 2.8, tz, 0xff9d44, 11, 1.0, true);
    addLight(tx, fy2 + 2.7, tz, 0xff9d44, 11, 1.0, true);
    brazier(tx + 0.6, tz - 1.8, fy4);
    bannerPole(tx + (isEast ? 3.0 : -3.0), tz + 3.0, fy4, 0, cols);
    W.spawns.push({ x: tx + 1.4, z: tz + 1.2, y: fy4, zone: 'guard', next: 0 });
    W.indoor.push({ x: tx, z: tz, hx: 5.4, hz: 5.4, c: 1, s: 0, y1: fy4 - 0.15 });
  };

  // ==================== 1. OUTER CURTAIN WALLS & WALKABLE RAMPARTS (X = 46, Z0 = -50, Z1 = 46, H = 10) ====================
  const X = 46, Z0 = -50, Z1 = 46, H = 10, T3 = 4.0, g = 4.0;
  // North curtain wall (full span, inner parapet open at NW/NE corners for continuous 360-degree battlement circuit!)
  rampartWall(cx - X - 2, cz + Z0, cx + X + 2, cz + Z0, T3, H, -1, [[cx - X - 2.5, cx - X + 1.53], [cx + X - 1.53, cx + X + 2.5]]);
  // West & East curtain walls (butted cleanly inside North wall at cz+Z0+2 and meeting SE/SW hollow corner towers at cz+40.2!)
  rampartWall(cx - X, cz + Z0 + 2, cx - X, cz + Z1 - 5.8, T3, H, -1, [[cz + 29.4, cz + 33.6]]);
  rampartWall(cx + X, cz + Z0 + 2, cx + X, cz + Z1 - 5.8, T3, H, 1, [[cz + 29.4, cz + 33.6]]);
  // South curtain walls (between SE/SW hollow towers and outer faces of twin South Gatehouse piers at cx ± 10.8)
  rampartWall(cx - X + 5.8, cz + Z1, cx - g - 6.8, cz + Z1, T3, H, 1);
  rampartWall(cx + g + 6.8, cz + Z1, cx + X - 5.8, cz + Z1, T3, H, 1);

  // 2 Wide Stone Wall Staircases inside the Outer Ward ascending from courtyard (y) onto West & East ramparts (y + 10)!
  for (const sSide of [-1, 1]) {
    const sx = cx + sSide * (X - T3 / 2 - 1.45); // hugs inner curtain wall face
    const zBot = cz + 14.0, zTop = cz + 30.0, sw = 2.6, steps = 40;
    const run = (zTop - zBot) / steps, stepH = H / steps;
    for (let i = 0; i < steps; i++) {
      const sy = y + stepH * (i + 1), sz = zBot + (i + 0.5) * run, th = i < 2 ? sy - y : 0.28;
      B.box('stone', sx, sy - th / 2, sz, sw, th, run + 0.06, 0, { col: colD, uvs: 2 });
      addCol(sx, sz, sw / 2, (run + 0.06) / 2, 0, sy - th, sy, 'stair');
    }
    // Solid masonry ramp support pillars underneath the wall stairs
    for (let k = 0; k < 4; k++) {
      const pz = zBot + 3.2 + k * 3.8, ph = ((pz - zBot) / (zTop - zBot)) * H - 0.35;
      if (ph > 0.6) {
        B.box('mossstone', sx, y + ph / 2, pz, sw - 0.1, ph, 1.3, 0, { col, uvs: 2.5 });
        addCol(sx, pz, (sw - 0.1) / 2, 0.65, 0, y, y + ph);
      }
    }
    // Top landing platform at y + 10 flush against curtain wall inner face (zero overlap!)
    const landW = 2.9;
    B.box('mossstone', sx, y + H / 2 - 0.5, cz + 31.6, landW, H + 1, 3.4, 0, { col, uvs: 3 });
    addCol(sx, cz + 31.6, landW / 2, 1.7, 0, y - 1, y + H);
    addFloor(sx, cz + 31.6, landW / 2 + 0.35, 1.85, 0, y + H, true);
    // Landing outer safety parapet on the South & courtyard-facing edges (butted cleanly at corner!)
    const bOutX = sx - sSide * (landW / 2 - 0.14);
    B.box('stone', bOutX, y + H + 0.48, cz + 31.46, 0.28, 0.96, 3.12, 0, { col: colD });
    addCol(bOutX, cz + 31.46, 0.15, 1.56, 0, y + H, y + H + 0.98);
    B.box('stone', sx, y + H + 0.48, cz + 33.16, landW, 0.96, 0.28, 0, { col: colD });
    addCol(sx, cz + 33.16, landW / 2, 0.15, 0, y + H, y + H + 0.98);
  }

  // Flush outer corner breastwork parapet blocks closing NW & NE rampart corners cleanly (zero gap, zero overlap!)
  for (const sgn of [-1, 1]) {
    const bx = cx + sgn * (X + T3 / 2 - 0.34), bz = cz + Z0 + 0.34;
    B.box('mossstone', bx, y + H + 0.29, bz, 0.68, 0.58, T3 - 0.68, 0, { col, skip: 'b', uvs: 2.5 });
    B.box('mossstone', bx, y + H + 0.96, bz + 0.3, 0.68, 0.78, 1.25, 0, { col, skip: 'b' });
    addCol(bx, bz, 0.34, (T3 - 0.68) / 2, 0, y + H, y + H + 1.32);
  }
  // Projecting NW & NE grand corner bastions + 2 mid-flank towers (outboard of 47.32 breastwork so full 2.85 m battlements run clear 360 deg!)
  solidTower(cx - X - 5.8, cz + Z0 - 5.8, 6.2, 17);
  solidTower(cx + X + 5.8, cz + Z0 - 5.8, 6.2, 17);
  solidTower(cx - X - 6.25, cz - 4, 4.8, 15);
  solidTower(cx + X + 6.25, cz - 4, 4.8, 15);

  // Hollow climbable SW & SE corner towers (walkable from courtyard -> y+10 battlements -> y+16.5 crenellated lookout!)
  climbableTower(cx - X, cz + Z1, false);
  climbableTower(cx + X, cz + Z1, true);

  // Twin-towered South Gatehouse (with walkable y+10 rampart bridge straight across!)
  for (const sx of [-1, 1]) {
    const tx = cx + sx * (g + 3.4);
    // Lower solid gatehouse tower piers (y-3 .. y+10)
    B.box('mossstone', tx, y + 3.5, cz + Z1, 6.8, 13, 8.4, 0, { col, uvs: 3 });
    addCol(tx, cz + Z1, 3.4, 4.2, 0, y - 3, y + H);
    addFloor(tx, cz + Z1, 3.6, 2.2, 0, y + H, true);
    // Front & back tower walls framing the y+10 rampart tunnel (leaves z in [Z1-1.9, Z1+1.9] open to walk through!)
    for (const sz of [-1, 1]) {
      B.box('mossstone', tx, y + H + 3.25, cz + Z1 + sz * 3.05, 6.8, 6.5, 2.3, 0, { col, uvs: 3 });
      addCol(tx, cz + Z1 + sz * 3.05, 3.4, 1.15, 0, y + H, y + 16.5);
    }
    // Upper tower storey above the rampart tunnel (y+13.4 .. y+16.5) + slate gable roof
    B.box('mossstone', tx, y + 14.95, cz + Z1, 6.8, 3.1, 3.8, 0, { col, uvs: 3 });
    addCol(tx, cz + Z1, 3.4, 1.9, 0, y + 13.4, y + 16.5);
    B.roof('slate', 'mossstone', tx, y + 16.5, cz + Z1, 7.2, 8.8, 3.2, Math.PI / 2, { oh: 0.35, col: [0.52, 0.48, 0.50, 1], gcol: col });
    banner(tx, y + 14.2, cz + Z1 + 4.24, 0, cols, 4.6, 1.65);
  }
  // Gatehouse bridge deck cleanly between piers (±4.0, zero overlap!) + crenellations
  B.box('mossstone', cx, y + 8.8, cz + Z1, g * 2, 2.4, 7.6, 0, { col, uvs: 2.5, skip: 'lr' });
  addCol(cx, cz + Z1, g, 3.8, 0, y + 7.6, y + H);
  addFloor(cx, cz + Z1, g + 0.4, 3.6, 0, y + H, true);
  for (const sz of [-1, 1]) {
    B.box('mossstone', cx, y + H + 0.55, cz + Z1 + sz * 3.45, g * 2, 1.1, 0.65, 0, { col, skip: 'lr' });
    addCol(cx, cz + Z1 + sz * 3.45, g, 0.35, 0, y + H, y + H + 1.25);
  }
  // Portcullis iron spikes & flanking gatehouse approach braziers
  for (let i = -3; i <= 3; i++) B.box('metal', cx + i * 1.1, y + 6.9, cz + Z1 + 1.6, 0.12, 1.8, 0.12, 0, { col: [0.16, 0.16, 0.18, 1] });
  for (const k of [-1, 1]) { brazier(cx + k * 5.2, cz + Z1 + 5.6, y); }

  // Rampart braziers, banners & battlement watchmen
  for (const [bx, bz] of [[-X, Z0], [X, Z0], [-X, 0], [X, 0], [0, Z0], [0, Z1]]) {
    brazier(cx + bx, cz + bz, y + H);
  }
  for (const [rx, rz] of [[-X, -22], [X, -22], [0, Z0], [-22, Z1], [22, Z1]]) {
    W.spawns.push({ x: cx + rx, z: cz + rz, y: y + H, zone: 'guard', next: 0 });
  }
  yield;

  // ==================== 2. INNER BAILEY (bx0=-34, bx1=34, bz0=-40, bz1=8, Hb=8.5, walkable ramparts!) ====================
  const bx0 = -34, bx1 = 34, bz0 = -40, bz1 = 8, Hb = 8.5, Tb = 2.8;
  rampartWall(cx + bx0 - 1.4, cz + bz0, cx + bx1 + 1.4, cz + bz0, Tb, Hb, -1, [[cx + bx0 - 2, cx + bx0 + 0.93], [cx + bx1 - 0.93, cx + bx1 + 2]]);
  rampartWall(cx + bx0, cz + bz0 + 1.4, cx + bx0, cz + bz1 - 1.4, Tb, Hb, -1);
  rampartWall(cx + bx1, cz + bz0 + 1.4, cx + bx1, cz + bz1 - 1.4, Tb, Hb, 1, [[cz - 17.6, cz - 14.8]]);
  rampartWall(cx + bx0 - 1.4, cz + bz1, cx - 5.8, cz + bz1, Tb, Hb, 1, [[cx + bx0 - 2, cx + bx0 + 0.93]]);
  rampartWall(cx + 5.8, cz + bz1, cx + bx1 + 1.4, cz + bz1, Tb, Hb, 1, [[cx + bx1 - 0.93, cx + bx1 + 2]]);
  // Flush outer corner breastwork parapet blocks closing all 4 Inner Bailey corners (zero gap, zero overlap!)
  for (const [cxOff, czOff, zDir] of [[bx0 - 1.06, bz0 + 0.34, -1], [bx1 + 1.06, bz0 + 0.34, -1], [bx0 - 1.06, bz1 - 0.34, 1], [bx1 + 1.06, bz1 - 0.34, 1]]) {
    B.box('mossstone', cx + cxOff, y + Hb + 0.29, cz + czOff, 0.68, 0.58, Tb - 0.68, 0, { col, skip: 'b', uvs: 2.5 });
    B.box('mossstone', cx + cxOff, y + Hb + 0.96, cz + czOff - zDir * 0.1, 0.68, 0.78, 1.25, 0, { col, skip: 'b' });
    addCol(cx + cxOff, cz + czOff, 0.34, (Tb - 0.68) / 2, 0, y + Hb, y + Hb + 1.32);
  }
  // Inner gatehouse archway lintel, walkable pier bays, and projecting South banner piers (keeps y+8.5 rampart circuit 100% open!)
  B.box('mossstone', cx, y + 6.8, cz + bz1, 6.4, 3.4, Tb, 0, { col, skip: 'lr' });
  addCol(cx, cz + bz1, 3.2, Tb / 2, 0, y + 5.1, y + Hb);
  addFloor(cx, cz + bz1, 3.4, Tb / 2, 0, y + Hb, true);
  // Outer breastwork & merlons over the inner gatehouse lintel + continuous inner curb across gatehouse
  B.box('mossstone', cx, y + Hb + 0.29, cz + bz1 + 1.06, 6.4, 0.58, 0.68, 0, { col, skip: 'blr', uvs: 2.5 });
  addCol(cx, cz + bz1 + 1.06, 3.2, 0.34, 0, y + Hb, y + Hb + 1.32);
  for (const mx2 of [-2.0, 0, 2.0]) B.box('mossstone', cx + mx2, y + Hb + 0.96, cz + bz1 + 1.06, 1.25, 0.78, 0.68, 0, { col, skip: 'b' });
  B.box('stone', cx, y + Hb + 0.475, cz + bz1 - 1.16, 11.6, 0.95, 0.46, 0, { col: colD, skip: 'blr', uvs: 2 });
  addCol(cx, cz + bz1 - 1.16, 5.8, 0.23, 0, y + Hb, y + Hb + 0.96);
  for (const sx of [-1, 1]) {
    // Walkable lower pier base behind the projecting banner pier (Z in [bz1-1.4, bz1+0.72], walkable at y+Hb!)
    B.box('mossstone', cx + sx * 4.5, y + Hb / 2 - 1.5, cz + bz1 - 0.34, 2.6, Hb + 3, Tb - 0.68, 0, { col, uvs: 3 });
    addCol(cx + sx * 4.5, cz + bz1 - 0.34, 1.3, (Tb - 0.68) / 2, 0, y - 3, y + Hb);
    addFloor(cx + sx * 4.5, cz + bz1 - 0.34, 1.45, (Tb - 0.68) / 2 + 0.12, 0, y + Hb, true);
    // Tall projecting outer banner pier outside the walkway (Z in [bz1+0.72, bz1+2.32], Y in [y-1, y+10.5])
    B.box('mossstone', cx + sx * 4.5, y + 4.75, cz + bz1 + 1.52, 2.6, 11.5, 1.6, 0, { col, uvs: 3 });
    addCol(cx + sx * 4.5, cz + bz1 + 1.52, 1.3, 0.8, 0, y - 1, y + 10.5);
    banner(cx + sx * 4.5, y + 9.2, cz + bz1 + 2.35, 0, cols, 3.4, 1.25);
  }
  // Stone stair inside Inner Bailey ascending along East inner wall up to y + 8.5 rampart
  {
    const sx = cx + bx1 - Tb / 2 - 1.35, zBot = cz - 2.0, zTop = cz - 15.6, steps = 34, run = (zBot - zTop) / steps, stepH = Hb / steps;
    for (let i = 0; i < steps; i++) {
      const sy = y + stepH * (i + 1), sz = zBot - (i + 0.5) * run, th = i < 2 ? sy - y : 0.26;
      B.box('stone', sx, sy - th / 2, sz, 2.3, th, run + 0.06, 0, { col: colD, uvs: 2 });
      addCol(sx, sz, 1.15, (run + 0.06) / 2, 0, sy - th, sy, 'stair');
    }
    const lx2 = cx + bx1 - Tb / 2 - 1.25;
    B.box('mossstone', lx2, y + Hb / 2, cz - 16.4, 2.5, Hb, 2.2, 0, { col });
    addCol(lx2, cz - 16.4, 1.25, 1.1, 0, y, y + Hb);
    addFloor(lx2, cz - 16.4, 1.6, 1.25, 0, y + Hb, true);
  }
  for (const [bx, bz] of [[-14, -14], [14, -14], [-14, 0], [14, 0]]) brazier(cx + bx, cz + bz, y);
  yield;

  // ==================== 3. GRAND ENTERABLE 3-LEVEL CASTLE KEEP (26 x 18 m, Great Hall + Upper Gallery + Battlement Roof) ====================
  const kx = cx, kz = cz - 26, kw = 26, kd = 18, kwt = 0.85;
  const fy0 = y + 0.3, H1 = 5.3, fy1 = fy0 + H1, H2 = 5.4, fy2 = fy1 + H2;
  const KF = frame(kx, kz, 0);
  const kHw = kw / 2, kHd = kd / 2;
  // Exact descending crypt stairwell cutout matching buildCastleDungeon: [cx+7.2..10.0] x [cz-30.8..-24.0]
  const cryptHole = [cx + 7.2, cx + 10.0, cz - 30.8, cz - 24.0];
  const upHole1 = [kx - 11.7, kx - 9.1, kz - 4.6, kz + 4.8];
  const upHole2 = [kx + 9.2, kx + 11.6, kz - 4.6, kz + 4.8];

  // Keep Ground Floor slab (fy0 = y + 0.3, upper = false, split cleanly around cryptHole!)
  for (const [a0, a1, b0, b1] of splitHole(kx - kHw + 0.4, kx + kHw - 0.4, kz - kHd + 0.4, kz + kHd - 0.4, cryptHole)) {
    const sw = a1 - a0, sd = b1 - b0; if (sw < 0.1 || sd < 0.1) continue;
    const mx = (a0 + a1) / 2, mz = (b0 + b1) / 2;
    B.box('stone', mx, fy0 - 0.15, mz, sw, 0.30, sd, 0, { col: innFloor, uvs: 3 });
    addCol(mx, mz, sw / 2, sd / 2, 0, fy0 - 0.30, fy0);
    addFloor(mx, mz, sw / 2 + 0.06, sd / 2 + 0.06, 0, fy0, false);
  }
  // Keep Upper Gallery Floor slab (fy1 = y + 5.6, solid ceiling over Great Hall, split around upHole1)
  for (const [a0, a1, b0, b1] of splitHole(kx - kHw + 0.4, kx + kHw - 0.4, kz - kHd + 0.4, kz + kHd - 0.4, upHole1)) {
    const sw = a1 - a0, sd = b1 - b0; if (sw < 0.1 || sd < 0.1) continue;
    const mx = (a0 + a1) / 2, mz = (b0 + b1) / 2;
    B.box('stone', mx, fy1 - 0.18, mz, sw, 0.36, sd, 0, { col: innFloor, fcol: { b: innStone }, uvs: 3 });
    addCol(mx, mz, sw / 2, sd / 2, 0, fy1 - 0.36, fy1);
    addFloor(mx, mz, sw / 2 + 0.06, sd / 2 + 0.06, 0, fy1, true);
  }
  // Keep Battlement Roof deck (fy2 = y + 11.0, solid roof over Upper Gallery, split around upHole2)
  for (const [a0, a1, b0, b1] of splitHole(kx - kHw + 0.4, kx + kHw - 0.4, kz - kHd + 0.4, kz + kHd - 0.4, upHole2)) {
    const sw = a1 - a0, sd = b1 - b0; if (sw < 0.1 || sd < 0.1) continue;
    const mx = (a0 + a1) / 2, mz = (b0 + b1) / 2;
    B.box('stone', mx, fy2 - 0.18, mz, sw, 0.36, sd, 0, { col, fcol: { b: innStone }, uvs: 3 });
    addCol(mx, mz, sw / 2, sd / 2, 0, fy2 - 0.36, fy2);
    addFloor(mx, mz, sw / 2 + 0.06, sd / 2 + 0.06, 0, fy2, true);
  }

  // Keep Perimeter Stone Walls (fy0 .. fy2) with Grand Arched South Entrance (dw = 3.4, dh = 3.8)
  const keepH = fy2 - fy0;
  // North, West, East full walls (W/E butted cleanly inside N/S walls)
  B.box('mossstone', kx, fy0 + keepH / 2, kz - kHd + kwt / 2, kw, keepH, kwt, 0, { col, fcol: { f: innStone }, uvs: 3 });
  addCol(kx, kz - kHd + kwt / 2, kHw, kwt / 2, 0, fy0 - 0.4, fy2);
  B.box('mossstone', kx - kHw + kwt / 2, fy0 + keepH / 2, kz, kwt, keepH, kd - kwt * 2, 0, { col, fcol: { r: innStone }, uvs: 3 });
  addCol(kx - kHw + kwt / 2, kz, kwt / 2, kHd, 0, fy0 - 0.4, fy2);
  B.box('mossstone', kx + kHw - kwt / 2, fy0 + keepH / 2, kz, kwt, keepH, kd - kwt * 2, 0, { col, fcol: { l: innStone }, uvs: 3 });
  addCol(kx + kHw - kwt / 2, kz, kwt / 2, kHd, 0, fy0 - 0.4, fy2);
  // South wall split around grand entrance doorway (dw = 3.4, dh = 3.8)
  const dwK = 3.4, dhK = 3.8, sideK = (kw - dwK) / 2;
  for (const sx of [-1, 1]) {
    B.box('mossstone', kx + sx * (dwK / 2 + sideK / 2), fy0 + keepH / 2, kz + kHd - kwt / 2, sideK, keepH, kwt, 0, { col, fcol: { k: innStone }, uvs: 3 });
    addCol(kx + sx * (dwK / 2 + sideK / 2), kz + kHd - kwt / 2, sideK / 2, kwt / 2, 0, fy0 - 0.4, fy2);
  }
  B.box('mossstone', kx, fy0 + dhK + (keepH - dhK) / 2, kz + kHd - kwt / 2, dwK, keepH - dhK, kwt, 0, { col, fcol: { k: innStone, b: innStone }, uvs: 3, skip: 'lr' });
  addCol(kx, kz + kHd - kwt / 2, dwK / 2, kwt / 2, 0, fy0 + dhK, fy2);
  // Stone entrance threshold step & flanking grand exterior banners + braziers
  B.box('stone', kx, y + 0.14, kz + kHd + 0.55, dwK + 1.4, 0.30, 1.15, 0, { col: colD });
  addFloor(kx, kz + kHd + 0.55, (dwK + 1.4) / 2, 0.65, 0, y + 0.28, false);
  banner(kx - 4.2, fy2 - 0.8, kz + kHd + 0.08, 0, cols, 5.2, 1.7);
  banner(kx + 4.2, fy2 - 0.8, kz + kHd + 0.08, 0, cols, 5.2, 1.7);
  brazier(kx - 3.0, kz + kHd + 1.6, y);
  brazier(kx + 3.0, kz + kHd + 1.6, y);
  // Exterior Gothic slit window trims on South & side facades
  for (const sx of [-1, 1]) {
    for (const wy of [fy0 + 2.6, fy1 + 2.6]) {
      B.box('white', kx + sx * 8.2, wy, kz + kHd + 0.04, 0.9, 1.8, 0.06, 0, { col: DARK });
    }
  }

  // Keep 4 Corner Turrets (r = 2.6, H = 20) + Crenellated Keep Battlement Roof Parapet!
  for (const [tx, tz] of [[-kHw, -kHd], [kHw, -kHd], [-kHw, kHd], [kHw, kHd]]) {
    B.cyl('mossstone', kx + tx, y - 1, kz + tz, 2.6, 20, 10, { col, uvs: 3 });
    B.cone('slate', kx + tx, y + 18.75, kz + tz, 3.25, 5.05, 10, { col: [0.48, 0.44, 0.46, 1] });
    addCol(kx + tx, kz + tz, 2.25, 2.25, 0, y - 1, y + 19);
  }
  // Crenellated parapet around Keep Battlement Roof (fy2)
  for (const sz of [-1, 1]) {
    const pz = kz + sz * (kHd - 0.35);
    B.box('mossstone', kx, fy2 + 0.30, pz, kw, 0.60, 0.70, 0, { col, skip: 'b' });
    addCol(kx, pz, kHw, 0.36, 0, fy2, fy2 + 1.32);
    for (let t = -kHw + 2.2; t <= kHw - 2.2; t += 2.2) B.box('mossstone', kx + t, fy2 + 0.98, pz, 1.15, 0.76, 0.70, 0, { col, skip: 'b' });
  }
  for (const sx of [-1, 1]) {
    const px = kx + sx * (kHw - 0.35);
    B.box('mossstone', px, fy2 + 0.30, kz, 0.70, 0.60, kd - 1.4, 0, { col, skip: 'b' });
    addCol(px, kz, 0.36, kHd, 0, fy2, fy2 + 1.32);
    for (let t = -kHd + 2.2; t <= kHd - 2.2; t += 2.2) B.box('mossstone', px, fy2 + 0.98, kz + t, 0.70, 0.76, 1.15, 0, { col, skip: 'b' });
  }

  // ---- Keep Great Hall Interior (fy0 = y + 0.3) ----
  // 4 stone colonnade pillars
  for (const [px, pz] of [[-4.8, -3.5], [4.2, -3.5], [-4.8, 3.5], [4.2, 3.5]]) {
    lbox(KF, 'stone', px, fy0 + H1 / 2, pz, 0.85, H1, 0.85, { col: innStone }, true);
  }
  // Crimson runner carpet from grand South entrance up to raised Throne Dais
  lbox(KF, 'cloth', -0.2, fy0 + 0.03, 1.4, 2.8, 0.04, 10.6, { col: [0.54, 0.10, 0.10, 0.24] });
  lbox(KF, 'stone', -0.2, fy0 + 0.22, -6.4, 5.4, 0.44, 3.2, { col: innFloor }, true);
  addFloor(kx - 0.2, kz - 6.4, 2.75, 1.65, 0, fy0 + 0.44, true);
  lbox(KF, 'darkwood', -0.2, fy0 + 1.45, -7.2, 1.35, 2.1, 0.9, { col: [0.32, 0.20, 0.14, 0.24] }, true);
  lbox(KF, 'white', -0.2, fy0 + 2.0, -6.72, 0.9, 1.1, 0.08, { col: [0.84, 0.68, 0.26, 0.28] });
  // Great Hall roaring hearth on the North-West wall
  lbox(KF, 'stone', -6.8, fy0 + 1.35, -7.95, 3.2, 2.7, 1.1, { col: innStone }, true);
  B.box('emis', kx - 6.8, fy0 + 0.32, kz - 7.55, 1.5, 0.24, 0.55, 0, { col: [1, 0.46, 0.12, 2] });
  W.braziers.push(addLight(kx - 6.8, fy0 + 1.5, kz - 6.8, 0xff8c38, 15, 1.35, true));
  addFire(kx - 6.8, fy0 + 0.25, kz - 7.4, 'hearth');
  // Great Hall banquet table, armory racks & chests
  B.detail = true;
  pTable(KF, -4.4, 0.2, fy0, Math.PI / 2, 'tavern');
  pChest(KF, -6.8, 5.8, fy0, 0, 'armory');
  lbox(KF, 'timber', 3.4, fy0 + 1.05, -7.8, 2.6, 2.1, 0.28, { col: innWood }, true);
  addContainer(KF, 3.4, fy0 + 1.0, -7.4, 'rack', 'armory');
  pCrate(KF, 4.6, 6.2, fy0, 'military', true);
  pBarrel(KF, -7.8, -5.2, fy0, 'tavern', true);
  B.detail = false;

  // Crypt Descent Stairwell Framing on East flank of Great Hall (opening [cx+7.2..10.0] x [cz-30.8..-24.0])
  // Stone safety balustrade around West, North & East sides (butted cleanly at NW/NE corners & stopped flush at South portal pillars!)
  B.box('stone', cx + 7.08, fy0 + 0.46, cz - 27.435, 0.24, 0.92, 6.73, 0, { col: innFloor });
  addCol(cx + 7.08, cz - 27.435, 0.14, 3.37, 0, fy0, fy0 + 0.95);
  B.box('stone', cx + 10.12, fy0 + 0.46, cz - 27.435, 0.24, 0.92, 6.73, 0, { col: innFloor });
  addCol(cx + 10.12, cz - 27.435, 0.14, 3.37, 0, fy0, fy0 + 0.95);
  B.box('stone', cx + 8.6, fy0 + 0.46, cz - 30.92, 3.28, 0.92, 0.24, 0, { col: innFloor });
  addCol(cx + 8.6, cz - 30.92, 1.64, 0.14, 0, fy0, fy0 + 0.95);
  // Twin stone portal pillars & glowing embers marking the Crypt Undercroft Stairwell
  for (const sx of [-1, 1]) {
    const px = cx + 8.6 + sx * 1.65, pz = cz - 23.85;
    B.box('stone', px, fy0 + 1.65, pz, 0.44, 3.3, 0.44, 0, { col: innFloor });
    addCol(px, pz, 0.22, 0.22, 0, fy0, fy0 + 3.3);
    B.box('emis', px, fy0 + 3.42, pz, 0.34, 0.26, 0.34, 0, { col: [1.0, 0.56, 0.16, 2] });
    addFire(px, fy0 + 3.25, pz, 'brazier');
  }
  W.braziers.push(addLight(cx + 8.6, fy0 + 3.5, cz - 23.6, 0xff943c, 13, 1.25, true));

  // Keep Stairs GOING UP (West wall, fy0 -> fy1, 22 steps ascending North!)
  {
    const sx = kx - 10.4, zBot = kz + 4.7, zTop = kz - 4.5, steps = 22, run = (zBot - zTop) / steps, stepH = H1 / steps;
    for (let i = 0; i < steps; i++) {
      const sy = fy0 + stepH * (i + 1), sz = zBot - (i + 0.5) * run, th = i < 2 ? sy - fy0 : 0.26;
      B.box('stone', sx, sy - th / 2, sz, 2.35, th, run + 0.06, 0, { col: innFloor, uvs: 2 });
      addCol(sx, sz, 1.18, (run + 0.06) / 2, 0, sy - th, sy, 'stair');
    }
    // Balustrade on fy1 along East & South edges of upHole1 (SE corner butted cleanly; North top landing stays open!)
    B.box('stone', kx - 9.0, fy1 + 0.45, kz + 0.06, 0.22, 0.90, 9.42, 0, { col: innFloor }); addCol(kx - 9.0, kz + 0.06, 0.14, 4.71, 0, fy1, fy1 + 0.92);
    B.box('stone', kx - 10.345, fy1 + 0.45, kz + 4.88, 2.91, 0.90, 0.22, 0, { col: innFloor }); addCol(kx - 10.345, kz + 4.88, 1.46, 0.14, 0, fy1, fy1 + 0.92);
  }

  // ---- Keep Second Storey — Upper Royal Gallery (fy1 = y + 5.6) ----
  B.detail = true;
  // Royal canopy bed in North-West alcove
  lbox(KF, 'darkwood', -4.2, fy1 + 0.35, -5.8, 2.4, 0.7, 2.8, { col: [0.36, 0.22, 0.15, 0.24] }, true);
  lbox(KF, 'cloth', -4.2, fy1 + 0.75, -5.8, 2.2, 0.14, 2.5, { col: [0.58, 0.12, 0.12, 0.24] });
  // Strategy map table + 2 armory chests + barrels + roaring brazier
  pTable(KF, 0.5, -1.2, fy1, 0, 'armory');
  groundLoot(kx + 0.5, fy1 + 0.85, kz - 1.2, 'armory', 0.9);
  pChest(KF, 3.6, -6.6, fy1, 0, 'armory');
  pChest(KF, -0.8, -6.8, fy1, 0.1, 'armory');
  pCrate(KF, 5.2, 5.6, fy1, 'military', true);
  pBarrel(KF, -4.4, 6.2, fy1, 'tavern', true);
  B.detail = false;
  W.braziers.push(addLight(kx + 0.5, fy1 + 3.2, kz - 1.2, 0xffa048, 15, 1.25, true));
  brazier(kx + 3.6, kz + 1.8, fy1);
  W.spawns.push({ x: kx - 1.5, z: kz + 2.4, y: fy1, zone: 'guard', next: 0, indoor: true });
  W.spawns.push({ x: kx + 4.2, z: kz - 2.6, y: fy1, zone: 'guard', next: 0, indoor: true });

  // Keep Stairs GOING UP TO ROOF (East wall, fy1 -> fy2, 22 steps ascending South!)
  {
    const sx = kx + 10.4, zBot = kz - 4.5, zTop = kz + 4.7, steps = 22, run = (zTop - zBot) / steps, stepH = H2 / steps;
    for (let i = 0; i < steps; i++) {
      const sy = fy1 + stepH * (i + 1), sz = zBot + (i + 0.5) * run, th = i < 2 ? sy - fy1 : 0.26;
      B.box('stone', sx, sy - th / 2, sz, 2.25, th, run + 0.06, 0, { col: innFloor, uvs: 2 });
      addCol(sx, sz, 1.13, (run + 0.06) / 2, 0, sy - th, sy, 'stair');
    }
    // Roof hatch safety balustrade around West & North edges of upHole2 (NW corner butted cleanly; South exit onto roof stays open!)
    B.box('stone', kx + 9.1, fy2 + 0.45, kz + 0.135, 0.24, 0.90, 9.43, 0, { col: colD }); addCol(kx + 9.1, kz + 0.135, 0.14, 4.72, 0, fy2, fy2 + 0.92);
    B.box('stone', kx + 10.39, fy2 + 0.45, kz - 4.7, 2.82, 0.90, 0.24, 0, { col: colD }); addCol(kx + 10.39, kz - 4.7, 1.41, 0.14, 0, fy2, fy2 + 0.92);
  }

  // ---- Keep Battlement Roof Overlook (fy2 = y + 11.0) ----
  brazier(kx - 7.5, kz + 4.5, fy2);
  brazier(kx - 7.5, kz - 4.5, fy2);
  bannerPole(kx, kz - 6.2, fy2, 0, cols);
  B.detail = true;
  pChest(KF, -4.2, -5.8, fy2, 0, 'armory');
  pCrate(KF, -2.5, -6.2, fy2, 'military', true);
  B.detail = false;
  W.spawns.push({ x: kx - 2.0, z: kz + 1.5, y: fy2, zone: 'guard', next: 0 });
  W.indoor.push({ x: kx, z: kz, hx: kHw - 0.35, hz: kHd - 0.35, c: 1, s: 0, y1: fy2 - 0.1 });
  yield;

  // ==================== 4. SPRAWLING 3-LEVEL CASTLE UNDERCROFT DUNGEON + THE KING'S CHAMBER ====================
  buildCastleDungeon(cx, cz, y, siteSeed(s), s.id);
  yield;

  // ==================== 5. ENRICHED OUTER WARD (Barracks, Stables, Blacksmith Forge, Training Yard, Well) ====================
  // Guard barracks lean-to (West outer ward; front & rear timber posts supporting roof flush with zero gap!)
  {
    const F = frame(cx - 33, cz + 22, Math.PI / 2);
    for (const a of [-7.5, 0, 7.5]) for (const b of [-1.9, 2.6]) lbox(F, 'timber', a, y + 1.65, b, 0.32, 3.3, 0.32, {}, true);
    lbox(F, 'planks', 0, y + 3.39, 0.5, 16, 0.18, 5.4, { col: [0.68, 0.54, 0.42, 1] });
    pCrate(F, -5.5, -0.8, y, 'armory'); pCrate(F, -4.1, -1.1, y, 'military');
    pChest(F, 2.5, -1.2, y, 0, 'armory'); pChest(F, 5.8, -1.2, y, 0, 'military');
    lbox(F, 'timber', -1, y + 1, -1.5, 2.6, 2, 0.22, {}, true); addContainer(F, -1, y + 1, -1.1, 'rack', 'armory');
  }
  // Grand stables (East outer ward)
  stables(cx + 31, cz + 22, y, -Math.PI / 2);
  // Blacksmith forge lean-to (South-West outer ward)
  {
    const FF = frame(cx - 21, cz + 35, 0);
    for (const [a, b] of [[-4.2, -2.6], [4.2, -2.6], [-4.2, 2.6], [4.2, 2.6]]) lbox(FF, 'timber', a, y + 1.65, b, 0.28, 3.3, 0.28, {}, true);
    B.roof('slate', 'planks', cx - 21, y + 3.3, cz + 35, 9.2, 5.8, 1.8, 0, { oh: 0.45, col: [0.48, 0.46, 0.48, 1] });
    lbox(FF, 'stone', -2.2, y + 0.65, -1.5, 2.2, 1.3, 1.5, { col: colD }, true);
    B.box('emis', cx - 23.2, y + 1.32, cz + 33.6, 1.3, 0.14, 0.85, 0, { col: [1, 0.38, 0.08, 2] });
    W.braziers.push(addLight(cx - 23.2, y + 2.0, cz + 33.8, 0xff7a2a, 11, 1.2, true));
    addFire(cx - 23.2, y + 1.28, cz + 33.8, 'forge');
    lbox(FF, 'metal', 0.4, y + 0.42, -0.3, 0.55, 0.84, 0.42, { col: [0.24, 0.24, 0.26, 1] }, true);
    lbox(FF, 'metal', 0.4, y + 0.90, -0.3, 1.05, 0.18, 0.36, { col: [0.20, 0.20, 0.24, 1] });
    { const [ax, az] = FF.P(0.4, -0.3); W.inter.push({ x: ax, y: y + 0.9, z: az, r: 2.35, kind: 'anvil', label: 'Forge weapon at anvil' }); }
    lbox(FF, 'timber', 3.4, y + 1.0, -0.4, 0.22, 2.0, 2.6, { col: [0.64, 0.52, 0.42, 1] }, true);
    addContainer(FF, 3.0, y + 1.0, -0.4, 'rack', 'smith');
    pCrate(FF, 2.6, -1.8, y, 'smith'); pBarrel(FF, -3.4, 1.8, y, 'smith', false);
    W.spawns.push({ x: cx - 20.5, z: cz + 37.2, y, zone: 'blacksmith', next: 0, guaranteed: true });
  }
  // Training yard: straw combat dummies & concentric archery target butts
  for (const [dx, dz] of [[-16, 18], [-11, 22], [-16, 26]]) {
    B.box('timber', cx + dx, y + 1, cz + dz, 0.2, 2, 0.2, 0);
    B.box('hay', cx + dx, y + 1.4, cz + dz, 0.6, 0.8, 0.4, 0);
    B.box('timber', cx + dx, y + 1.6, cz + dz, 1.2, 0.12, 0.12, 0);
    addCol(cx + dx, cz + dz, 0.3, 0.3, 0, y, y + 2);
  }
  for (const tz of [17, 21, 25]) {
    const ax = cx - 22.5, az = cz + tz;
    B.box('timber', ax - 0.35, y + 0.75, az, 0.14, 1.5, 0.14, 0);
    const m = new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(ax, y + 1.15, az);
    B.geo('hay', new THREE.CylinderGeometry(0.62, 0.62, 0.22, 10), m, [0.88, 0.80, 0.55, 1]);
    const m2 = new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(ax + 0.12, y + 1.15, az);
    B.geo('white', new THREE.CylinderGeometry(0.42, 0.42, 0.04, 10), m2, [0.78, 0.16, 0.14, 1]);
    const m3 = new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(ax + 0.15, y + 1.15, az);
    B.geo('white', new THREE.CylinderGeometry(0.18, 0.18, 0.04, 10), m3, [0.95, 0.82, 0.26, 1]);
    addCol(ax, az, 0.35, 0.62, 0, y, y + 1.75);
  }
  well(cx + 14, cz + 20, y);
  cart(cx + 18, cz + 34, 0.35, y);
  cart(cx - 10, cz + 36, -0.5, y);
  for (const [bx, bz] of [[-10, 38], [10, 38], [-22, 13], [22, 13]]) brazier(cx + bx, cz + bz, y);
  bannerPole(cx - 6.5, cz + 14, y, 0, cols);
  bannerPole(cx + 6.5, cz + 14, y, 0, cols);
  for (let i = 0; i < 10; i++) W.spawns.push({ x: cx + (R() - 0.5) * 68, z: cz + 13 + R() * 26, zone: 'guard', next: 0 });
  // Flagstone paving across the entire expanded castle courtyard
  paintRect('flag', cx - 44, cz - 48, cx + 44, cz + 44);

  // Every castle has its own warden behind its own white fog gate; the nearest built one is the active lair (stream.js)
  const bailey = { x0: cx + bx0 + 1.4, x1: cx + bx1 - 1.4, z0: cz + bz0 + 1.4, z1: cz + bz1 - 1.4, gateZ: cz + bz1, gx: cx };
  const fog = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 5.6, 3, 3), MATS.fog);
  fog.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16 * 4).fill(1), 4));
  fog.position.set(cx, y + 2.8, cz + bz1); ownScene(fog, () => fog.geometry.dispose());
  const fogGate = { mesh: fog, col: addCol(cx, cz + bz1, 3.2, 0.4, 0, y - 1, y + 6, 'gate'), x: cx, z: cz + bz1 + 0.6, open: true };
  W.castles.push({ id: s.id, name: s.name, boss: s.boss, x: cx, z: cz, bailey, bossAt: [cx, cz - 10], fogGate });
  W.inter.push({ x: cx, y: y + 1.2, z: cz + bz1 + 1.3, r: 2.2, kind: 'fog', label: 'Traverse the white fog', castle: s.id });
  occMark(cx - 58, cz - 62, cx + 58, cz + 52); clearMark(cx, cz, 74);
  W.walls.push({ x0: cx - X, z0: cz + Z0, x1: cx + X, z1: cz + Z1 });
  W.buildingsDrawn.push({ x: kx, z: kz, w: kw, d: kd, ry: 0, c: '#55524e' });
  W.places.push({ name: s.name, x: cx, z: cz - 60 }); W.crows.push([kx, y + 32, kz]);
}

// ======================= villages, farms and the wild =======================
function* village(s) {
  const cx = s.x, cz = s.z, pts = roadPtsNear(cx, cz, 90);
  let gx = cx, gz = cz;
  for (let k = 0; k < 40 && (roadDist(gx, gz) < 7 || occAt(gx, gz)); k++) { const a = R() * 6.28; gx = cx + Math.cos(a) * (5 + k * 0.6); gz = cz + Math.sin(a) * (5 + k * 0.6); }
  const gyy = yAt(gx, gz);
  paintRect('dirt', gx - 4.5, gz - 4.5, gx + 4.5, gz + 4.5);
  if (R() < 0.55) well(gx, gz, gyy); else { maypole(gx, gz, gyy); well(...(spot(gx, gz, 6, 12, 2) || [gx + 6, gz]), gyy); }
  if (R() < 0.35) { const cpPot = spot(gx, gz, 4.2, 9.5, 1.8); if (cpPot) cookingPot(cpPot[0], cpPot[1], yAt(...cpPot)); }
  for (let i = 0; i < 2; i++) { const p = spot(gx, gz, 4, 9, 1.2); if (p) bench(p[0], p[1], yAt(...p), Math.atan2(gx - p[0], gz - p[1]) + Math.PI / 2); }
  occMark(gx - 3, gz - 3, gx + 3, gz + 3);
  // chapel and its little graveyard
  const cp = spot(cx, cz, 16, 36, 11);
  if (cp) {
    const ry = facing(cp[0], cp[1], pts, gx, gz);
    const F = frame(cp[0], cp[1], ry), y0 = yAt(...cp);
    building(styleOf(s) === 'forest' ? 'woodchapel' : 'chapel', ...F.P(0, 3), ry, null, { style: styleOf(s), w: 7, d: 11 });   // archi.js (it hangs its own bell)
    paintPath('dirt', gx, gz, ...F.P(0, 8.5), 2.1);
    for (const sx of [-4.2, 4.2]) extraTree('cypress', ...F.P(sx, -11.4), 0.9 + R() * 0.15);
    for (let i = 0; i < 10; i++) { const lx = -3.5 + (i % 5) * 1.75, lz = -5.5 - Math.floor(i / 5) * 2.6, [gx2, gz2] = F.P(lx, lz), gy2 = yAt(gx2, gz2); lbox(F, 'stone', lx, gy2 + 0.4, lz, 0.55, 0.8 + R() * 0.3, 0.14, { col: [0.65, 0.65, 0.62, 1], rot: (R() - 0.5) * 0.25 }, true); }
    for (const [ax, az, bx2, bz2] of [[-5, -3, -5, -10.3], [5, -3, 5, -10.3], [-5.2, -10.5, 5.2, -10.5]]) {
      const mx = (ax + bx2) / 2, mz = (az + bz2) / 2, len = Math.hypot(bx2 - ax, bz2 - az), r2 = Math.atan2(-(bz2 - az), bx2 - ax);
      const yA = yAt(...F.P(ax, az)), yB = yAt(...F.P(bx2, bz2)), yM = yAt(...F.P(mx, mz));
      const wBot = Math.min(yA, yB, yM) - 1.0, wTop = Math.max(yA, yB, yM) + 0.85, wH = wTop - wBot;
      lbox(F, 'stone', mx, wBot + wH / 2, mz, len, wH, 0.4, { rot: r2, col: [0.7, 0.7, 0.66, 1] }, true);
    }
    occMark(cp[0] - 9, cp[1] - 9, cp[0] + 9, cp[1] + 9);
    for (let i = 0; i < 3; i++) W.spawns.push({ x: cp[0] + (R() - 0.5) * 8, z: cp[1] + (R() - 0.5) * 8, zone: 'grave', next: 0 });
    W.crows.push([cp[0], y0 + 14, cp[1]]);
  }
  // archi.js: the village's own mix of kinds (inn, smithy, longhouse, cottages...) in the style of its land
  const n = 8 + Math.floor(R() * 5), style = styleOf(s), kinds = planKinds('village', style, n);
  for (let i = 0; i < n; i++) {
    const [w, d] = footprint(kinds[i], style), p = spot(cx, cz, 12, 40, Math.hypot(w, d) / 2 + 1.2);
    if (!p) continue;
    const ry = facing(p[0], p[1], pts, gx, gz);
    building(kinds[i], p[0], p[1], ry, null, { style: kinds[i] === 'cottage' && R() < 0.2 ? 'poor' : style, w, d }); yield;
    const [fx, fz] = rotY(0, d / 2 + 2.5, Math.cos(ry), Math.sin(ry));
    if (Math.hypot(p[0] + fx - gx, p[1] + fz - gz) < 28) paintPath('dirt', gx, gz, p[0] + fx, p[1] + fz, 1.8);
    W.spawns.push({ x: p[0] + fx, z: p[1] + fz, zone: 'village', next: 0 });
    if (R() < 0.35) { const q = spot(p[0], p[1], d / 2 + 3, d / 2 + 6, 1.5); if (q) { const k = R(); const yy = yAt(...q); if (k < 0.3) woodpile(q[0], q[1], yy, R() * 3); else if (k < 0.55) { garden(q[0], q[1], yy, ry, 3.5, 2.6); } else if (k < 0.75) coop(q[0], q[1], yy, R() * 6); else beehive(q[0], q[1], yy); } }
  }
  if (style === 'marsh') {
    const q = waterside(cx, cz, spot);
    if (q) building('boathouse', q[0], q[1], q[2], null, { style });
  } else {
    // Only place a village watermill if a real river bank passes nearby and the wheel genuinely dips into river water
    const riV = Math.floor(cx / REGION), rjV = Math.floor(cz / REGION);
    let placedMill = false;
    for (let dri = -1; dri <= 1 && !placedMill; dri++) for (let drj = -1; drj <= 1 && !placedMill; drj++) {
      const rwV = regionWater(riV + dri, rjV + drj);
      for (const rv of rwV.rivers) {
        if (placedMill || rv.creek || rv.pts.length < 4) continue;
        for (let idx = 1; idx < rv.pts.length - 2 && !placedMill; idx++) {
          const a = rv.pts[idx], b = rv.pts[idx + 1];
          const dVill = Math.hypot((a[0] + b[0]) * 0.5 - cx, (a[1] + b[1]) * 0.5 - cz);
          if (dVill > 78 || dVill < 18) continue;
          for (const side of [1, -1]) {
            const hit = findRiverWatermillSpot(rv, idx, side);
            if (!hit) continue;
            if (roadDist(hit.x, hit.z) < 14) continue;
            let clear = true;
            for (const [lx, lz] of [[0, 0], [-4.2, -3.8], [-4.2, 3.8], [4.2, -3.8], [4.2, 3.8], [-1.1, 5.2]]) {
              const [px2, pz2] = hit.toW(lx, lz);
              if (occAt(px2, pz2)) { clear = false; break; }
            }
            if (!clear) continue;
            building('watermill', hit.x, hit.z, hit.ry, null, { style, spinDir: hit.spinDir, w: 8.2, d: 7.4 });
            const [yx, yz] = hit.toW(-1.1, 5.4);
            paintRect('dirt', yx - 2.6, yz - 2.4, yx + 2.6, yz + 2.4);
            placedMill = true;
            break;
          }
        }
      }
    }
  }
  if (R() < 0.6) { const p = spot(cx, cz, 20, 44, 11); if (p) barn(p[0], p[1], facing(p[0], p[1], pts, gx, gz)); }
  // plant village-green trees AFTER houses & barn so their trunks and canopies stay strictly clear of buildings
  for (const [r0, r1, sc, kinds2] of [[6, 15, 1.1, ['oak', 'birch', 'autumn', 'orchard']], [7, 17, 0.85, ['birch', 'autumn', 'orchard', 'oak']]]) {
    const tp = spot(gx, gz, r0, r1, 3.2);
    if (tp && !nearBuilding(tp[0], tp[1], 2.5)) { extraTree(pick(R, kinds2), tp[0], tp[1], sc); occMark(tp[0] - 2.5, tp[1] - 2.5, tp[0] + 2.5, tp[1] + 2.5); }
  }
  for (let i = 0; i < 2; i++) { const p = spot(cx, cz, 26, 46, 6); if (p) pen(p[0], p[1], yAt(...p), 4.5 + R() * 1.5, pick(R, ['pig', 'sheep', 'sheep', 'cow']), 2 + Math.floor(R() * 3)); }
  for (let i = 0; i < 4; i++) { const p = spot(cx, cz, 18, 46, 2.2); if (!p) continue; const k = R(), yy = yAt(...p); if (k < 0.3) hayPile(p[0], p[1], yy); else if (k < 0.5) cart(p[0], p[1], R() * 6, yy); else if (k < 0.7) logs(p[0], p[1], R() * 3, yy); else trough(p[0], p[1], yy, R() * 6); }
  // fields ring the village
  const nf = 3 + Math.floor(R() * 3);
  for (let i = 0; i < nf; i++) {
    const fw = 18 + Math.floor(R() * 12), fd = 14 + Math.floor(R() * 10), p = spot(cx, cz, 52, 88, Math.max(fw, fd) / 2 + 2, 50);
    if (p) cabbageField(p[0], p[1], fw, fd, Math.atan2(cx - p[0], cz - p[1]));
    yield;
  }
  if (R() < 0.45) { const p = spot(cx, cz, 55, 90, 7); if (p) windmill(p[0], p[1]); }
  { const sp = pts.filter((q) => { const d = Math.hypot(q[0] - cx, q[1] - cz); return d > 42 && d < 56; }); if (sp.length) { const q = pick(R, sp), a = Math.atan2(q[1] - cz, q[0] - cx) + 1.5708; const x = q[0] + Math.cos(a) * 4.2, z = q[1] + Math.sin(a) * 4.2; if (!occAt(x, z)) shrine(x, z); } }
  W.animalSpawns.push({ x: gx, z: gz, kind: 'chicken', n: 4 });
  clearMark(cx, cz, 56); W.crows.push([cx, yAt(cx, cz) + 20, cz]);
  W.places.push({ name: s.name, x: cx, z: cz - 52 });
}
function* farm(s) {
  const cx = s.x, cz = s.z, pts = roadPtsNear(cx, cz, 70);
  const hp = spot(cx, cz, 0, 10, 6) || spot(cx, cz, 4, 18, 5.5); if (!hp) return;
  const ry = facing(hp[0], hp[1], pts, cx, cz + 10);
  // archi.js: a cottage or a longhouse in the land's style, sometimes a granary on staddle stones
  const fst = styleOf(s); building(R() < 0.4 ? 'longhouse' : 'cottage', hp[0], hp[1], ry, null, { style: fst, w: 8 + Math.floor(R() * 2), d: 6 + Math.floor(R() * 2), loot: 'farm' }); yield;
  paintRect('dirt', hp[0] - 5.5, hp[1] - 5.5, hp[0] + 5.5, hp[1] + 5.5);
  if (R() < 0.5) { const p = spot(cx, cz, 10, 24, 4.5); if (p) building('granary', p[0], p[1], facing(p[0], p[1], pts, cx, cz), null, { style: fst }); }
  W.spawns.push({ x: hp[0] + 4, z: hp[1] + 4, zone: 'farm', next: 0 });
  if (R() < 0.7) { const p = spot(cx, cz, 12, 26, 10.5); if (p) barn(p[0], p[1], facing(p[0], p[1], pts, cx, cz)); }
  yield;
  { const p = spot(cx, cz, 6, 16, 1.8); if (p) well(p[0], p[1], yAt(...p)); }
  for (let i = 0; i < 3; i++) { const p = spot(cx, cz, 8, 24, 2.2); if (!p) continue; const yy = yAt(...p), k = R(); if (k < 0.35) hayPile(p[0], p[1], yy); else if (k < 0.55) cart(p[0], p[1], R() * 6, yy); else if (k < 0.8) woodpile(p[0], p[1], yy, R() * 3); else coop(p[0], p[1], yy, R() * 6); }
  { const p = spot(cx, cz, 14, 28, 6); if (p) pen(p[0], p[1], yAt(...p), 4 + R() * 2, pick(R, ['pig', 'sheep', 'cow', 'pig']), 2 + Math.floor(R() * 2)); }
  for (let i = 0, nf = 2 + Math.floor(R() * 2); i < nf; i++) { const fw = 18 + Math.floor(R() * 12), fd = 14 + Math.floor(R() * 10), p = spot(cx, cz, 30, 62, Math.max(fw, fd) / 2 + 2, 40); if (p) cabbageField(p[0], p[1], fw, fd, Math.atan2(cx - p[0], cz - p[1])); yield; }
  if (R() < 0.3) { const p = spot(cx, cz, 30, 60, 7); if (p) windmill(p[0], p[1]); }
  if (R() < 0.35) { const p = spot(cx, cz, 26, 44, 8); if (p) for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) { const x = p[0] + (i - 1) * 5, z = p[1] + (k - 1) * 5; if (!occAt(x, z) && roadDist(x, z) > 3) { extraTree('orchard', x, z, 0.72 + R() * 0.22); occMark(x - 1, z - 1, x + 1, z + 1); } } }
  for (let i = 0; i < 2; i++) W.spawns.push({ x: cx + (R() - 0.5) * 40, z: cz + (R() - 0.5) * 40, zone: 'farm', next: 0 });
  W.animalSpawns.push({ x: cx, z: cz, kind: 'chicken', n: 3 });
  clearMark(cx, cz, 34); W.places.push({ name: s.name, x: cx, z: cz - 30, small: true });
}
function* abbey(s) {
  const cx = s.x, cz = s.z, y = s.h; setCY(y);
  const wl = (ax, az, bx, bz) => { const mx = (ax + bx) / 2, mz = (az + bz) / 2, len = Math.hypot(bx - ax, bz - az), ang = Math.atan2(-(bz - az), bx - ax); B.box('stone', mx, y + 1, mz, len, 2.6, 0.6, ang, { col: [0.78, 0.76, 0.72, 1] }); addCol(mx, mz, len / 2, 0.3, ang, y - 1, y + 2.3); };
  const Q = 24;
  wl(cx - Q - 0.3, cz - Q, cx + Q + 0.3, cz - Q);
  wl(cx - Q, cz - Q + 0.3, cx - Q, cz + Q - 0.3);
  wl(cx + Q, cz - Q + 0.3, cx + Q, cz + Q - 0.3);
  wl(cx - Q - 0.3, cz + Q, cx - 3.65, cz + Q);
  wl(cx + 3.65, cz + Q, cx + Q + 0.3, cz + Q);
  for (const sx of [-1, 1]) { B.box('stone', cx + sx * 3.2, y + 1.6, cz + Q, 0.9, 3.2, 0.9, 0, { col: [0.75, 0.73, 0.7, 1] }); addCol(cx + sx * 3.2, cz + Q, 0.45, 0.45, 0, y, y + 3.2); }
  church(cx - 7, cz - 1, { y, w: 11, d: 22, H: 8.5, th: 18 }); yield;
  W.places.push({ name: s.name, x: cx, z: cz - Q - 6 });
  // cloister (deduplicated columns reaching roof bottom, flush butted roofs & outer walls with zero corner gaps or Z-fighting)
  const kx = cx + 11, kz = cz - 7, q = 6.5;
  for (let i = -2; i <= 2; i++) {
    const cPts = Math.abs(i) < 2
      ? [[i * q / 2, -q], [i * q / 2, q], [-q, i * q / 2], [q, i * q / 2]]
      : [[i * q / 2, -q], [i * q / 2, q]];
    for (const [px, pz] of cPts) {
      B.box('stone', kx + px, y + 1.525, kz + pz, 0.4, 3.05, 0.4, 0, { col: [0.85, 0.83, 0.8, 1] });
      addCol(kx + px, kz + pz, 0.2, 0.2, 0, y, y + 3.05);
    }
  }
  for (const [rx, rz, rw, ww, r2] of [
    [0, -q - 1.3, (q + 2.8) * 2, (q + 2.7) * 2, 0],
    [0, q + 1.3, (q + 2.8) * 2, (q + 2.7) * 2, Math.PI],
    [-q - 1.3, 0, (q - 0.2) * 2, (q + 2.4) * 2, Math.PI / 2],
    [q + 1.3, 0, (q - 0.2) * 2, (q + 2.4) * 2, -Math.PI / 2],
  ]) {
    const F = frame(kx + rx, kz + rz, r2);
    lbox(F, 'planks', 0, y + 3.1, 0, rw, 0.12, 3.0, { col: [0.6, 0.48, 0.38, 1] });
    lbox(F, 'stone', 0, y + 1.52, -1.25, ww, 3.04, 0.3, { col: [0.82, 0.8, 0.76, 1] }, true);
  }
  garden(kx - 2, kz, y, 0, 3, 3); well(kx + 2.5, kz + 2, y);
  house({ x: cx + 12, z: cz + 12.5, w: 12, d: 7, ry: 0, floors: 2, enter: true, kind: 'barracks', loot: 'church', wall: 'stone', roof: 'tiles', timber: false, doorX: -2 });
  for (let i = 0; i < 18; i++) { const gx = cx - 21 + (i % 6) * 2.4, gz = cz + 14 + Math.floor(i / 6) * 2.8, tilt = (R() - 0.5) * 0.3; if (R() < 0.6) { B.box('stone', gx, y + 0.45, gz, 0.55, 0.9, 0.14, tilt, { col: [0.65, 0.65, 0.62, 1] }); addCol(gx, gz, 0.28, 0.08, tilt, y, y + 0.9); } else { B.box('stone', gx, y + 0.6, gz, 0.14, 1.2, 0.14, tilt); B.box('stone', gx, y + 0.85, gz, 0.55, 0.14, 0.11, tilt); addCol(gx, gz, 0.28, 0.08, tilt, y, y + 1.2); } }
  garden(cx + 9, cz + 20.5, y, 0, 8, 3.2);
  for (let i = 0; i < 3; i++) beehive(cx + 16 + i * 1.6, cz + 20.5, y);
  for (let i = 0; i < 7; i++) W.spawns.push({ x: cx + (R() - 0.5) * 40, z: cz + (R() - 0.5) * 40, zone: 'church', next: 0 });
  W.crows.push([cx - 7, y + 24, cz - 1]);
  occMark(cx - Q - 2, cz - Q - 2, cx + Q + 2, cz + Q + 2); clearMark(cx, cz, 40);
  W.walls.push({ x0: cx - Q, z0: cz - Q, x1: cx + Q, z1: cz + Q, low: true });
}
function lodge(s) {
  const cx = s.x, cz = s.z, p = spot(cx, cz, 0, 8, 4.5) || [cx, cz];
  countryHouse(p[0], p[1], R() * 6, 'wood', { w: 6, d: 5 });
  for (let i = 0; i < 4; i++) { const q = spot(cx, cz, 6, 14, 1.6); if (!q) continue; if (i < 2) logs(q[0], q[1], R() * 3, yAt(...q)); else woodpile(q[0], q[1], yAt(...q), R() * 3); }
  const q = spot(cx, cz, 5, 10, 1); if (q) { const yy = yAt(...q); B.cyl('bark', q[0], yy, q[1], 0.45, 0.6, 7, { top: true, col: [0.9, 0.8, 0.7, 1] }); addCol(q[0], q[1], 0.4, 0.4, 0, yy, yy + 0.6); }
  for (let i = 0; i < 2; i++) W.spawns.push({ x: cx + (R() - 0.5) * 20, z: cz + (R() - 0.5) * 20, zone: 'wild', next: 0 });
  W.animalSpawns.push({ x: cx + 30, z: cz, kind: 'deer', n: 3 });
  clearMark(cx, cz, 16); W.places.push({ name: s.name, x: cx, z: cz - 16, small: true });
}
function hunters(s) {
  const cx = s.x, cz = s.z;
  for (let i = 0; i < 3; i++) { const p = spot(cx, cz, 4, 11, 2.6); if (p) tent(p[0], p[1], Math.atan2(cx - p[0], cz - p[1]), 'hunt'); }
  campfire(cx, cz);
  for (let i = 0; i < 2; i++) {
    const p = spot(cx, cz, 5, 12, 1.6); if (!p) continue; const yy = yAt(...p), F = frame(p[0], p[1], R() * 6);
    for (const sx of [-1, 1]) lbox(F, 'timber', sx * 1, yy + 0.9, 0, 0.1, 1.8, 0.1); lbox(F, 'timber', 0, yy + 1.75, 0, 2.2, 0.08, 0.08);
    B.quad('cloth', P3(F, -0.8, yy + 0.7, 0), P3(F, 0.8, yy + 0.7, 0), P3(F, 0.8, yy + 1.7, 0), P3(F, -0.8, yy + 1.7, 0), [0, 0], [1, 1], null, [0.55, 0.4, 0.28, 1]);
    addCol(p[0], p[1], 1.1, 0.15, F.ry, yy, yy + 1.8);
  }
  for (let i = 0; i < 3; i++) W.spawns.push({ x: cx + (R() - 0.5) * 22, z: cz + (R() - 0.5) * 22, zone: 'wild', next: 0 });
  W.animalSpawns.push({ x: cx - 35, z: cz + 20, kind: 'boar', n: 2 }, { x: cx + 30, z: cz - 30, kind: 'deer', n: 3 });
  clearMark(cx, cz, 16); W.places.push({ name: s.name, x: cx, z: cz - 18, small: true });
}
function ruin(s) {
  const cx = s.x, cz = s.z, y = yAt(cx, cz), r = 5 + R() * 2, n = 14, col = [0.72, 0.72, 0.68, 1];
  for (let i = 0; i < n; i++) {
    if (R() < 0.22) continue;
    const a = (i + 0.5) / n * 6.28, hh = 1 + R() * (i % 4 === 0 ? 9 : 5), px = cx + Math.cos(a) * r, pz = cz + Math.sin(a) * r, py = yAt(px, pz), len = 6.28 * r / n + 0.15;
    B.box('mossstone', px, py + hh / 2 - 0.3, pz, len, hh, 1.1, -a + Math.PI / 2, { col, uvs: 3 }); addCol(px, pz, len / 2, 0.55, -a + Math.PI / 2, py - 1, py + hh - 0.3);   // (top where the stone is: a low stub can be stood on)
  }
  // tumbled blocks: solid, and low enough to climb onto (a jump, or a step for the smallest)
  for (let i = 0; i < 16; i++) { const a = R() * 6.28, d = r + 1 + R() * 7, s2 = 0.4 + R() * 0.8, bx = cx + Math.cos(a) * d, bz = cz + Math.sin(a) * d, by = yAt(bx, bz), rot = R() * 6; B.box('mossstone', bx, by + s2 * 0.3, bz, s2 * 1.4, s2, s2, rot, { col }); addCol(bx, bz, s2 * 0.7, s2 * 0.5, rot, by - s2 * 0.2, by + s2 * 0.8); }
  const F = frame(cx, cz, R() * 6); pChest(F, 0, -1, y, 0, R() < 0.5 ? 'crypt' : 'military'); groundLoot(cx + 1, y, cz + 1, 'grave', 0.8);
  for (let i = 0; i < 2; i++) { const a = R() * 6.28; extraTree('dead', cx + Math.cos(a) * (r + 6), cz + Math.sin(a) * (r + 6), 1); }
  for (let i = 0; i < 3; i++) W.spawns.push({ x: cx + (R() - 0.5) * 16, z: cz + (R() - 0.5) * 16, zone: 'grave', next: 0 });
  occMark(cx - r - 2, cz - r - 2, cx + r + 2, cz + r + 2); clearMark(cx, cz, r + 6); W.crows.push([cx, y + 16, cz]);
  W.places.push({ name: s.name, x: cx, z: cz - 16, small: true }); W.buildingsDrawn.push({ x: cx, z: cz, w: r * 2, d: r * 2, ry: 0, c: '#6d6a66', round: true });
}
function stones(s) {
  const cx = s.x, cz = s.z, y = yAt(cx, cz), n = 9 + Math.floor(R() * 3), rr = 7 + R() * 1.5;
  for (let i = 0; i < n; i++) { const a = i / n * 6.28 + R() * 0.1, sx = cx + Math.cos(a) * rr, sz = cz + Math.sin(a) * rr; standingStone(sx, sz, yAt(sx, sz), 0.9 + R() * 0.3); }
  const ang = R();
  B.box('rock', cx, y + 0.4, cz, 2.4, 0.8, 1.4, ang, { col: [0.7, 0.7, 0.68, 1] }); addCol(cx, cz, 1.2, 0.7, ang, y, y + 0.8);
  addContainer(frame(cx, cz, 0), 0, y + 0.85, 0, 'box', 'shrine');
  occMark(cx - rr - 2, cz - rr - 2, cx + rr + 2, cz + rr + 2); clearMark(cx, cz, rr + 5);
  W.places.push({ name: s.name, x: cx, z: cz - 14, small: true });
}

function watermillSite(s) {
  const cx = s.x, cz = s.z, ry = s.ry || 0;
  const F = frame(cx, cz, ry);
  const b = building('watermill', cx, cz, ry, null, { style: styleOf(s), spinDir: s.spinDir || 1, w: 8.2, d: 7.4 });
  const [yx, yz] = F.P(-1.1, 5.4);
  paintRect('dirt', yx - 3.0, yz - 2.6, yx + 3.0, yz + 2.6);
  const [px, pz] = F.P(-6.2, 2.2), py = yAt(px, pz);
  if (py > WATER + 0.35 && roadDist(px, pz) > 4) cart(px, pz, ry + 0.35, py);
  const [wx, wz] = F.P(-5.6, -2.4), wy = yAt(wx, wz);
  if (wy > WATER + 0.35 && roadDist(wx, wz) > 4) logs(wx, wz, ry + 1.4, wy);
  const [sx1, sz1] = F.P(-2.8, 6.2), [sx2, sz2] = F.P(-5.2, 0.8);
  W.spawns.push({ x: sx1, z: sz1, zone: 'village', next: 0 });
  W.spawns.push({ x: sx2, z: sz2, zone: 'village', next: 0 });
  W.places.push({ name: s.name || 'Watermill', x: cx, z: cz, r: 22 });
  clearMark(cx, cz, 22);
  return b;
}

// ======================= build one place =======================
// The streamer runs this step by step with the place's own builder, random stream and owner in force (stream.js),
// so a place comes out the same every time it is built, whatever was built before it.
const strHash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
export const siteSeed = (s) => (strHash(s.id) ^ Math.imul(T.seed, 2654435761)) >>> 0;
export function* buildSite(s) {
  switch (s.kind) {
    case 'city': case 'town': yield* walled(s, mkNamer(siteSeed(s) ^ 0x5bd1e995, [s.name])); break;
    case 'castle': yield* castle(s); break;
    case 'abbey': yield* abbey(s); break;
    case 'village': yield* village(s); break;
    case 'graves': setCY(s.h); graveyard(s.x, s.z, s.name); W.crows.push([s.x, s.h + 14, s.z]); clearMark(s.x, s.z, 34); break;
    case 'watch': watchtower(s.x, s.z, s.name); clearMark(s.x, s.z, 24); break;
    case 'farm': yield* farm(s); break;
    case 'lodge': lodge(s); break;
    case 'hunters': hunters(s); break;
    case 'ruin': ruin(s); break;
    case 'stones': stones(s); break;
    case 'bridge': bridge(s.a[0], s.a[1], s.b[0], s.b[1]); break;
    case 'shrine': if (!occAt(s.x, s.z)) shrine(s.x, s.z); break;
    case 'watermill': watermillSite(s); break;
    case 'cave': yield* caveSite(s); break;
    case 'mine': yield* mineSite(s); break;
  }
}
export { townHall, marketHall, stables, manor, granary, mstall, fountain, maypole, marketCross, pillory, gibbet, noticeBoard, coop, trough, bench, woodpile, beehive, standingStone, bannerPole, minecart };
