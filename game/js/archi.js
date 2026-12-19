// Buildings with regional character: the kinds of building a settlement is made of, and the styles they are built in.
//
// API
//   building(kind, x, z, ry, y, opts) -> { kind, style, F, x, z, w, d, ry, gy, fy, top, enter }
//     kind   one of KINDS: cottage, hovel, longhouse, tavern, forge, towerhouse, guildhall, granary, millhouse,
//            chapel, woodchapel, timbered, stilthouse, boathouse, bakery, apothecary, warehouse, rowhouse,
//            courtyardhouse, alms, clocktower, scriptorium, bathhouse
//     x, z   centre; ry facing (the door is on the local +z side); y ground level, or null to sit on the terrain
//     opts   { style, w, d, floors, enter, roof, shape, loot, r }
//            style: forest (logs, thatch/shingle) | mountain (rubble stone, slate) | marsh (stilts, reed thatch)
//                   | town (plaster and timber, tiles, jetties) | village (wattle and daub, thatch) | poor (patched boards)
//            roof: thatch | tiles | slate | shingles; shape: gable | hip | halfhip; r: a random source (default world R)
//   footprint(kind, style, r) -> [w, d]          the size building() would pick, so room can be found first
//   styleAt(x, z, hint) -> style                 a style from the land (height, woods, water); hint 'town' inside walls
//   planKinds(set, style, n, r) -> [kind, ...]   a mix of n buildings: set = village | town | farm | hamlet
//   lootFor(kind, r) -> loot table name
//   waterDist(x, z) -> metres to a river bank or lake shore
//   waterside(cx, cz, spotFn, rad) -> [x, z, angleToWater] | null   a free spot by the water (spotFn: the planner's finder)
//   KINDS, STYLES, SETS                          the tables, for anything that wants to choose for itself
//   BUILT                                        every building made (kind, style, F, fy, path = a way in, in local points)
// Everything goes into world.js's static Builder (merged, so no new draw calls; only a mill's turning wheel is a mesh
// of its own) with colliders, walkable floors, loot containers, chimney smoke, map marks and occupancy, like world.js houses.
// From world.js it needs: W (chimneys, indoor, buildingsDrawn, bells, wood, dyn), B, R, T.lakes, frame, lbox, addCol,
// addFloor, occMark, terrainH, forestAt, riverDist, addContainer, groundLoot, pChest/pCrate/pBarrel/pTable/pBed, furnish,
// addFire and DARK; a chunked world can hand building() any frame-local ground via the y argument.
import { THREE, clamp, rotY, pick, WATER } from './core.js';
import { addLight, Builder } from './gfx.js';
import {
  W, B, R, OWN, frame, lbox, addCol, addFloor, occMark, terrainH, forestAt, exactWaterDist, addContainer, groundLoot,
  pChest, pCrate, pBarrel, pTable, pBed, furnish, addFire, DARK, ownScene, onSiteUnload,
} from './world.js';

// (world.js and gen.js import this module in a cycle: nothing from world.js may be touched before a building is made)
const DAUB = [[1, 0.97, 0.9], [0.95, 0.86, 0.72], [0.92, 0.92, 0.9], [0.98, 0.88, 0.84], [0.86, 0.8, 0.7], [0.9, 0.84, 0.76]];

// ---------------- styles ----------------
// wall: what the ground storey is built of; up: upper storeys; roofs and shapes are picked from the lists
export const STYLES = {
  village: { wall: 'plaster', up: 'plaster', timber: 0.8, roofs: ['thatch', 'thatch', 'shingles', 'tiles'], shapes: ['gable', 'gable', 'halfhip', 'hip'], pitch: 0.95, plinth: 'stone', chimney: 0.6, porch: 0.25, lean: 0.3, fence: 'wattle', plaster: DAUB },
  forest: { wall: 'logs', up: 'planks', timber: 0, roofs: ['thatch', 'shingles', 'shingles'], shapes: ['gable', 'halfhip', 'gable'], pitch: 1.15, plinth: 'rock', chimney: 0.7, porch: 0.45, lean: 0.45, fence: 'rail' },
  mountain: { wall: 'rubble', up: 'planks', timber: 0, roofs: ['slate', 'slate', 'shingles'], shapes: ['gable', 'hip', 'gable'], pitch: 0.62, plinth: 'rock', chimney: 0.95, porch: 0.2, lean: 0.35, fence: 'drystone' },
  marsh: { wall: 'planks', up: 'planks', timber: 0, roofs: ['thatch'], shapes: ['hip', 'halfhip', 'gable'], pitch: 1.05, plinth: 'none', chimney: 0.25, porch: 0.9, lean: 0.4, fence: 'rail', stilts: true },
  town: {
    wall: 'plaster', up: 'plaster', timber: 0.95, roofs: ['tiles', 'tiles', 'slate', 'shingles'], shapes: ['gable', 'gable', 'halfhip', 'hip'], pitch: 1.0, plinth: 'stone', chimney: 0.8, porch: 0.1, lean: 0.1, fence: 'stone', jetty: true, dormer: 0.55,
    plaster: [
      [0.98, 0.95, 0.86], [0.92, 0.78, 0.52], [0.86, 0.64, 0.54], [0.78, 0.84, 0.75],
      [0.9, 0.76, 0.76], [0.92, 0.84, 0.7], [0.95, 0.86, 0.72], [0.86, 0.9, 0.93],
    ],
  },
  poor: { wall: 'boards', up: 'boards', timber: 0, roofs: ['thatch', 'thatch', 'shingles'], shapes: ['gable', 'gable', 'hip'], pitch: 0.85, plinth: 'sill', chimney: 0.1, porch: 0.1, lean: 0.6, fence: 'broken', patched: true },
};
// each kind: size range [w0, w1, d0, d1], whether it can be entered, and what it is furnished as
export const KINDS = {
  cottage: { size: [6, 8, 5, 6.5], enter: 1 },
  hovel: { size: [4.5, 5.5, 4, 4.8], enter: 1 },
  longhouse: { size: [12, 15, 6, 7], enter: 1 },
  tavern: { size: [12, 13, 9, 10], enter: 1 },
  forge: { size: [10, 11, 7, 8], enter: 1 },
  towerhouse: { size: [6.5, 7.5, 6.5, 7.5], enter: 1 },
  guildhall: { size: [13, 15, 9, 10], enter: 1 },
  granary: { size: [6, 7, 4.5, 5], enter: 1 },
  millhouse: { size: [8, 9, 7, 7.5], enter: 1 },
  watermill: { size: [8.0, 8.6, 7.2, 7.8], enter: 1 },
  chapel: { size: [6.5, 7.2, 10.5, 11.5], enter: 1 },
  woodchapel: { size: [6, 6.8, 10, 11], enter: 1 },
  timbered: { size: [6, 8, 7, 9], enter: 0.6 },
  stilthouse: { size: [6, 7.5, 7.2, 8.2], enter: 1 },   // depth includes the deck
  boathouse: { size: [5, 6, 8, 9.5], enter: 1 },
  bakery: { size: [8.5, 9.5, 7, 8], enter: 1 },
  apothecary: { size: [7, 8, 8.5, 9.5], enter: 1 },
  warehouse: { size: [11, 12.5, 8, 9], enter: 1 },
  rowhouse: { size: [5.5, 6.8, 8, 9.5], enter: 0.75 },
  courtyardhouse: { size: [9.5, 11, 9, 10.5], enter: 1 },
  alms: { size: [10, 11.5, 6, 7], enter: 1 },
  clocktower: { size: [5.6, 6.2, 5.6, 6.2], enter: 1 },
  scriptorium: { size: [9.5, 11, 8, 9], enter: 1 },
  bathhouse: { size: [9, 10.5, 8, 9], enter: 1 },
};
// what a settlement is made of: weighted kinds, the first few placed once each where they fit
export const SETS = {
  village: { once: ['tavern', 'forge', 'bakery', 'apothecary', 'granary', 'longhouse'], mix: [['cottage', 5.5], ['hovel', 1.8], ['longhouse', 1.2], ['timbered', 1.0], ['alms', 0.7], ['courtyardhouse', 0.5]] },
};
// how a style changes the mix: marsh villages stand on stilts by the water, mountain ones build towers
const STYLE_MIX = {
  marsh: { cottage: 'stilthouse', hovel: 'stilthouse', timbered: 'stilthouse', rowhouse: 'stilthouse', courtyardhouse: 'stilthouse' },
  mountain: { timbered: 'towerhouse', rowhouse: 'towerhouse' },
  poor: { timbered: 'cottage', rowhouse: 'hovel', courtyardhouse: 'cottage' },
};
const LOOT = {
  cottage: ['house', 'house', 'clothes', 'food'], hovel: ['house', 'food'], longhouse: ['farm', 'house'], tavern: ['tavern'], forge: ['smith'],
  towerhouse: ['military', 'house'], guildhall: ['market'], granary: ['farm', 'food'], millhouse: ['farm', 'food'], watermill: ['farm', 'food'], chapel: ['church'],
  woodchapel: ['church'], timbered: ['house', 'clothes', 'market'], stilthouse: ['house', 'hunt', 'food'], boathouse: ['wood', 'hunt'],
  bakery: ['food', 'house'], apothecary: ['shrine', 'food', 'house'], warehouse: ['market', 'food', 'wood'], rowhouse: ['house', 'clothes', 'food'],
  courtyardhouse: ['house', 'clothes', 'market'], alms: ['house', 'clothes'], clocktower: ['military', 'house', 'market'],
  scriptorium: ['church', 'shrine', 'house'], bathhouse: ['clothes', 'house', 'food'],
};
export const lootFor = (kind, r = R) => pick(r, LOOT[kind] || ['house']);

export function footprint(kind, style, r = R) {
  const s = (KINDS[kind] || KINDS.cottage).size;
  return [Math.round((s[0] + r() * (s[1] - s[0])) * 2) / 2, Math.round((s[2] + r() * (s[3] - s[2])) * 2) / 2];
}
// how far to open water: delegates to terra.js exactWaterDist (handles streamed regions' rivers & lakes)
export function waterDist(x, z) { return exactWaterDist(x, z); }
export function styleAt(x, z, hint) {
  if (hint === 'town') return 'town';
  if (waterDist(x, z) < 72) return 'marsh';
  let lo = 1e9, hi = -1e9; for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, t = terrainH(x + Math.cos(a) * 70, z + Math.sin(a) * 70); lo = Math.min(lo, t); hi = Math.max(hi, t); }
  const h = terrainH(x, z); if (h > 21 || hi - lo > 20 || (h > 17 && hi - lo > 16)) return 'mountain';
  if (forestAt(x, z) > 0.6) return 'forest';
  // the rest: mostly wattle and daub, some log-built, some poor, some stone; the land decides, so it is stable
  const k = Math.abs(Math.sin(x * 0.013 + z * 0.017) * 43758.5) % 1;
  return k < 0.5 ? 'village' : k < 0.7 ? 'forest' : k < 0.85 ? 'poor' : 'mountain';
}
export function planKinds(set, style, n, r = R) {
  const S = SETS[set] || SETS.village, out = [], swap = STYLE_MIX[style] || {};
  for (const k of S.once) if (out.length < n && (k !== 'tavern' || n >= 7) && (k !== 'forge' || n >= 5) && r() < 0.75) out.push(swap[k] || k);
  let tot = 0; for (const [, w] of S.mix) tot += w;
  while (out.length < n) { let q = r() * tot, k = S.mix[0][0]; for (const [kk, w] of S.mix) { q -= w; if (q <= 0) { k = kk; break; } } out.push(swap[k] || k); }
  return out;
}

// a place right at the water's edge for a marsh boathouse, and the way to the water: [x, z, angle]
export function waterside(cx, cz, spotFn, rad = 60) {
  if (waterDist(cx, cz) > rad + 20) return null;
  for (let k = 0; k < 28; k++) {
    const p = spotFn(cx, cz, 14, rad, 5.5); if (!p) return null;
    const dd = waterDist(p[0], p[1]); if (dd < 1.0 || dd > 6.5) continue;
    let a = 0, bd = 1e9; for (let i = 0; i < 16; i++) { const t = i / 16 * Math.PI * 2, q = waterDist(p[0] + Math.sin(t) * 7, p[1] + Math.cos(t) * 7); if (q < bd) { bd = q; a = t; } }
    // verify the waterside slip actually reaches open water
    if (terrainH(p[0] + Math.sin(a) * 4.5, p[1] + Math.cos(a) * 4.5) > WATER - 0.1) continue;
    return [p[0], p[1], a];
  }
  return null;
}

// ---------------- small geometry helpers (all in a building's frame F: x across, z toward the door, y absolute) ----------------
const P3 = (F, lx, y, lz) => { const [x, z] = F.P(lx, lz); return [x, y, z]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// a flat convex polygon facing roughly along the local direction hint, its texture laid along its own plane
function face(F, mat, pts, col, hint, uvs = 2.5) {
  const Wp = pts.map(([x, y, z]) => P3(F, x, y, z)), [hx, hz] = rotY(hint[0], hint[2], F.c, F.s), hw = [hx, hint[1], hz];
  let n = unit(cross(sub(Wp[1], Wp[0]), sub(Wp[2], Wp[0])));
  if (dot(n, hw) < 0) { Wp.reverse(); n = n.map((v) => -v); }
  const e1 = unit(sub(Wp[1], Wp[0])), e2 = cross(n, e1), uv = (p) => [dot(sub(p, Wp[0]), e1) / uvs, dot(sub(p, Wp[0]), e2) / uvs];
  for (let i = 1; i < Wp.length - 1; i++) B.tri(mat, Wp[0], Wp[i], Wp[i + 1], uv(Wp[0]), uv(Wp[i]), uv(Wp[i + 1]), col, n);
}
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k, c[3] ?? 1];
const jit = (r, c, a = 0.1) => [c[0] * (1 - a / 2 + r() * a), c[1] * (1 - a / 2 + r() * a), c[2] * (1 - a / 2 + r() * a), c[3] ?? 1];
// a cylinder between two local points (logs, posts, poles)
function rodL(F, mat, a, b, r, col, sides = 6) {
  const A = P3(F, ...a), Bp = P3(F, ...b), d = new THREE.Vector3(Bp[0] - A[0], Bp[1] - A[1], Bp[2] - A[2]), L = d.length();
  const m = new THREE.Matrix4().compose(new THREE.Vector3((A[0] + Bp[0]) / 2, (A[1] + Bp[1]) / 2, (A[2] + Bp[2]) / 2), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1));
  B.geo(mat, new THREE.CylinderGeometry(r, r, L, sides), m, col);
}
const ROOFC = { thatch: [0.9, 0.85, 0.8, 1], tiles: [0.95, 0.88, 0.86, 1], slate: [0.88, 0.9, 0.94, 1], shingles: [0.92, 0.88, 0.84, 1], reeds: [0.85, 0.8, 0.62, 1] };
const MAPC = { thatch: '#8b7448', slate: '#4f555c', shingles: '#6a5a48', tiles: '#7a3d2a' };
const STONE = [0.8, 0.78, 0.74, 1];

// ---------------- roofs ----------------
// over a w x d rectangle centred at local (cx, cz), base y, rise h; ridge along x when w >= d. shape gable | hip | halfhip
function roof(F, mat, gmat, cx, cz, y, w, d, h, shape, o = {}) {
  const col = o.col || ROOFC[mat] || [1, 1, 1, 1], gcol = o.gcol || [1, 1, 1, 1], e = o.e ?? 0.5;
  if (d > w + 0.01) { const G = frame(...F.P(cx, cz), F.ry + Math.PI / 2); return roof(G, mat, gmat, 0, 0, y, d, w, h, shape, o); }
  const hd = d / 2, yE = -e * h / hd, dk = shade(col, 0.5);
  const L = (p) => [cx + p[0], y + p[1], cz + p[2]];
  const sheet = (pts, hint) => { face(F, mat, pts.map(L), col, hint); face(F, mat, pts.map(L), dk, [-hint[0], -hint[1], -hint[2]]); };
  if (shape === 'hip') {
    const rl = Math.max(0.02, w / 2 - hd), A = [-w / 2 - e, yE, hd + e], Bq = [w / 2 + e, yE, hd + e], C = [w / 2 + e, yE, -hd - e], D = [-w / 2 - e, yE, -hd - e], R1 = [-rl, h, 0], R2 = [rl, h, 0];
    sheet([A, Bq, R2, R1], [0, 1, 1]); sheet([C, D, R1, R2], [0, 1, -1]); sheet([Bq, C, R2], [1, 1, 0]); sheet([D, A, R1], [-1, 1, 0]);
  } else if (shape === 'halfhip') {
    const h1 = h * 0.58, zc = hd * (1 - h1 / h), c = (h - h1) * hd / h, ro = 0.25;
    for (const s of [1, -1]) {
      const A = [-w / 2 - ro, yE, s * (hd + e)], Bq = [w / 2 + ro, yE, s * (hd + e)], G1 = [-w / 2 - ro, h1, s * zc], G2 = [w / 2 + ro, h1, s * zc];
      sheet([A, Bq, G2, G1], [0, 1, s]); sheet([G1, G2, [w / 2 - c, h, 0], [-(w / 2 - c), h, 0]], [0, 1, s]);
    }
    for (const s of [1, -1]) {
      sheet([[s * (w / 2 + ro), h1, zc], [s * (w / 2 + ro), h1, -zc], [s * (w / 2 - c), h, 0]], [s, 1, 0]);
      face(F, gmat, [[s * w / 2, 0, hd], [s * w / 2, 0, -hd], [s * w / 2, h1, -zc], [s * w / 2, h1, zc]].map(L), gcol, [s, 0, 0]);
    }
  } else {
    const [rx, rz] = F.P(cx, cz); B.roof(mat, gmat, rx, y, rz, w, d, h, F.ry, { oh: e, col, gcol });
  }
  // a ridge cap: rolled thatch, or a row of ridge tiles
  const rl = shape === 'hip' ? Math.max(0.1, w - d) : shape === 'halfhip' ? w - 2 * (h * 0.42) * hd / h : w + 2 * e * 0.4;
  if (rl > 0.3) lbox(F, mat === 'thatch' ? 'thatch' : mat === 'slate' ? 'slate' : 'tiles', cx, y + h + 0.02, cz, rl, mat === 'thatch' ? 0.22 : 0.12, mat === 'thatch' ? 0.42 : 0.24, { col: shade(col, mat === 'thatch' ? 0.85 : 0.75) });
}
// a single slope (lean-tos, porches): from high edge at lz = z0 (height y0) down to lz = z1 (height y1), across x0..x1
function slope(F, mat, x0, x1, z0, y0, z1, y1, col) {
  const c = col || ROOFC[mat] || [1, 1, 1, 1], p = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1]];
  face(F, mat, p, c, [0, 1, Math.sign(z1 - z0)]); face(F, mat, p, shade(c, 0.5), [0, -1, -Math.sign(z1 - z0)]);
}

// ---------------- walls ----------------
// one storey of four walls round a w x d room, base y0, height H. The front (+z) has a door gap at dx when door is set.
// Solid walls get colliders; inside faces are shaded like the houses in world.js.
function walls(F, o) {
  const { w, d, y0, H, t = 0.3, mat, col, solid = true, door, dx = 0, dw = 1.6, dh = 2.3, front = true, backDoor = null, sideDoor = null, zOff = 0, topPad = 0.55, sideTopPad = null, skipTop = false } = o;
  const inn = [col[0] * 0.78, col[1] * 0.78, col[2] * 0.78, 0.14], wy = y0 + H / 2, sk = skipTop ? 't' : '';
  // full-height exterior wall colliders bridge floor/ceiling seams and overlap corners solidly so jumping near corners or ceilings can never slip out
  const wbox = (lx, lz, sx, sz, fc, colSx = sx, colSz = sz, tPad = topPad, colLz = lz) => {
    lbox(F, mat, lx, wy, lz, sx, H, sz, { fcol: fc, col, skip: sk });
    if (solid) { const [wx, wz] = F.P(lx, colLz); addCol(wx, wz, colSx / 2, colSz / 2, F.ry, y0 - 0.2, y0 + H + tPad, 'wall'); }
  };
  if (backDoor) {
    const bdx = backDoor.x ?? 0, bdw = backDoor.dw ?? 1.5, bdh = backDoor.dh ?? 2.2;
    const bz = zOff - d / 2 + t / 2;
    const L1 = bdx - bdw / 2 + w / 2, L2 = w / 2 - bdx - bdw / 2;
    if (L1 > 0.05) wbox(-w / 2 + L1 / 2, bz, L1, t, { f: inn });
    if (L2 > 0.05) wbox(w / 2 - L2 / 2, bz, L2, t, { f: inn });
    if (H > bdh + 0.05) {
      lbox(F, mat, bdx, y0 + bdh + (H - bdh) / 2, bz, bdw, H - bdh, t, { fcol: { f: inn, b: inn }, col, skip: sk });
      if (solid) { const [wx, wz] = F.P(bdx, bz); addCol(wx, wz, bdw / 2, t / 2, F.ry, y0 + bdh, y0 + H + topPad, 'ceil'); }
    }
  } else {
    wbox(0, zOff - d / 2 + t / 2, w, t, { f: inn });
  }
  const sideWall = (sx) => {
    const lx = sx * (w / 2 - t / 2), fc = sx < 0 ? { r: inn } : { l: inn };
    const sPad = sideTopPad?.[sx > 0 ? 'r' : 'l'] ?? topPad;
    if (sideDoor && ((sideDoor.side === 'r' && sx > 0) || (sideDoor.side === 'l' && sx < 0))) {
      const sz = sideDoor.z, sdw = sideDoor.dw ?? 1.25, sdh = sideDoor.dh ?? 2.15;
      const zMin = zOff - d / 2 + t, zMax = zOff + d / 2 - t;
      const a0 = zMin, a1 = sz - sdw / 2, b0 = sz + sdw / 2, b1 = zMax;
      // extend jamb colliders only outward toward the corners (never into the doorway opening!)
      if (a1 - a0 > 0.05) wbox(lx, (a0 + a1) / 2, t, a1 - a0, fc, t, a1 - a0 + t, sPad, (a0 - t + a1) / 2);
      if (b1 - b0 > 0.05) wbox(lx, (b0 + b1) / 2, t, b1 - b0, fc, t, b1 - b0 + t, sPad, (b0 + b1 + t) / 2);
      if (H > sdh + 0.05) {
        lbox(F, mat, lx, y0 + sdh + (H - sdh) / 2, sz, t, H - sdh, sdw, { fcol: { ...fc, b: inn }, col, skip: sk });
        if (solid) { const [wx, wz] = F.P(lx, sz); addCol(wx, wz, t / 2, sdw / 2, F.ry, y0 + sdh, y0 + H + sPad, 'ceil'); }
      }
      // flush walkable threshold bridging the interior upper floor to the exterior stair landing
      if (solid) { const [tx, tz] = F.P(lx + sx * 0.05, sz); addFloor(tx, tz, t + 0.16, sdw / 2, F.ry, y0, true); }
      return;
    }
    wbox(lx, zOff, t, d - 2 * t, fc, t, d, sPad);
  };
  sideWall(-1); sideWall(1);
  if (!front) return;
  const fPad = o.frontTopPad ?? topPad;
  if (!door) { wbox(0, zOff + d / 2 - t / 2, w, t, { k: inn }, w, t, fPad); return; }
  const L1 = dx - dw / 2 + w / 2, L2 = w / 2 - dx - dw / 2;
  if (L1 > 0.05) wbox(-w / 2 + L1 / 2, zOff + d / 2 - t / 2, L1, t, { k: inn }, L1, t, fPad);
  if (L2 > 0.05) wbox(w / 2 - L2 / 2, zOff + d / 2 - t / 2, L2, t, { k: inn }, L2, t, fPad);
  if (H > dh + 0.05) {
    lbox(F, mat, dx, y0 + dh + (H - dh) / 2, zOff + d / 2 - t / 2, dw, H - dh, t, { fcol: { k: inn, b: inn }, col, skip: sk });
    if (solid) { const [wx, wz] = F.P(dx, zOff + d / 2 - t / 2); addCol(wx, wz, dw / 2, t / 2, F.ry, y0 + dh, y0 + H + fPad, 'ceil'); }
  }
}
// stacked logs over a wall line (the box wall behind them carries the collider), notched past the corners
function logWall(F, r, x0, z0, x1, z1, y0, H, gap) {
  const n = Math.max(4, Math.round(H / 0.27)), step = H / n, rad = Math.min(0.15, step * 0.54);
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const dir = Math.sign(alongX ? x1 - x0 : z1 - z0) || 1;
  for (let i = 0; i < n; i++) {
    const y = y0 + (i + 0.5) * step, ext = 0.16, col = jit(r, [0.95, 0.85, 0.7, 1], 0.14);
    const seg = (a, b) => (alongX ? rodL(F, 'bark', [a, y, z0], [b, y, z0], rad, col) : rodL(F, 'bark', [x0, y, a], [x0, y, b], rad, col));
    const a = (alongX ? x0 : z0) - ext * dir, b = (alongX ? x1 : z1) + ext * dir;
    if (gap && y - rad < gap[2]) { if (gap[0] > a + 0.05) seg(a, gap[0]); if (b > gap[1] + 0.05) seg(gap[1], b); } else seg(a, b);
  }
}
// a window: dark pane, frame, sill and shutters, on face f (f: front, k: back, l/r: the sides) at p along it, height y
function windowOn(F, r, f, w, d, p, y, o = {}) {
  const ww = o.ww ?? 0.8, wh = o.wh ?? 0.9, off = o.off ?? 0.055, sh = o.shut ?? true, shc = o.shc || jit(r, [0.55, 0.42, 0.3, 1], 0.2);
  const at = (u, n) => (f === 'f' ? [u, d / 2 + n] : f === 'k' ? [-u, -d / 2 - n] : f === 'r' ? [w / 2 + n, -u] : [-w / 2 - n, u]);
  const box = (u, yy, n, su, sy, sn, mat, col) => { const [lx, lz] = at(u, n); const side = f === 'l' || f === 'r'; lbox(F, mat, lx, yy, lz, side ? sn : su, sy, side ? su : sn, { col }); };
  box(p, y, off, ww, wh, off > 0.1 ? 0.06 : 0.03, 'white', DARK);
  box(p, y + wh / 2 + 0.05, off + 0.02, ww + 0.2, 0.1, 0.1, 'timber', [0.32, 0.24, 0.17, 1]);
  box(p, y - wh / 2 - 0.04, off + 0.04, ww + 0.25, 0.08, 0.16, o.sill || 'stone', [0.78, 0.76, 0.72, 1]);
  box(p, y, off + 0.035, 0.05, wh, 0.03, 'timber', [0.32, 0.24, 0.17, 1]);
  if (sh && r() < 0.85) for (const s of [-1, 1]) { if (o.broken && r() < 0.4) continue; box(p + s * (ww / 2 + 0.2), y + (o.broken && r() < 0.5 ? -0.08 : 0), off + 0.055, 0.38, wh + 0.05, 0.04, 'planks', shc); }
}
// half-timbering over the outside of one storey (posts, rails, braces), skipping the door
function framing(F, w, d, y0, H, zf, dx, dw, door, col = [1, 1, 1, 1], sideDoor = null, zOff = 0, eaveDrop = 0.08) {
  // tuck top plates & posts under the eaves on all four faces so sloping roof overhangs never clip through them
  const bt = 0.16, hFront = Math.max(0.6, H - Math.max(0.08, eaveDrop)), hSide = Math.max(0.6, H - eaveDrop), n = Math.max(2, Math.round(w / 1.8));
  for (let i = 0; i <= n; i++) { const lx = -w / 2 + 0.08 + (w - 0.16) * i / n; if (door && Math.abs(lx - dx) < dw / 2 + 0.1) continue; lbox(F, 'timber', lx, y0 + hFront / 2, zf + 0.04, bt, hFront, 0.08, { col, skip: 'kbt' }); }
  lbox(F, 'timber', 0, y0 + hFront - bt / 2, zf + 0.032, w + 0.02, bt, 0.064, { col, skip: 'kb' });
  const hSegs = door ? [[-w / 2 - 0.01, dx - dw / 2 - 0.06], [dx + dw / 2 + 0.06, w / 2 + 0.01]] : [[-w / 2 - 0.01, w / 2 + 0.01]];
  for (const [a, b] of hSegs) if (b - a > 0.2) lbox(F, 'timber', (a + b) / 2, y0 + 0.08, zf + 0.032, b - a, bt, 0.064, { col, skip: 'kt' });
  // the mid-rail stops either side of the door
  if (H > 2.2) {
    for (const [a, b] of hSegs) if (b - a > 0.2) lbox(F, 'timber', (a + b) / 2, y0 + H * 0.52, zf + 0.024, b - a, 0.12, 0.048, { col, skip: 'k' });
  }
  // braces in the end bays, and down the sides
  for (const s of [-1, 1]) {
    if (door && Math.abs(s * (w / 2 - 0.6) - dx) < dw / 2 + 0.9) continue;
    const xa = s * (w / 2 - 0.1), xb = s * (w / 2 - 0.1 - Math.min(1.5, w / n)), [nx, nz] = rotY(0, 1, F.c, F.s);
    B.quad('timber', P3(F, xa, y0 + 0.15, zf + 0.042), P3(F, xa - s * 0.16, y0 + 0.15, zf + 0.042), P3(F, xb - s * 0.16, y0 + hFront - 0.15, zf + 0.042), P3(F, xb, y0 + hFront - 0.15, zf + 0.042), [0, 0], [0.2, 1], [nx, 0, nz], col);
  }
  for (const s of [-1, 1]) {
    const m = Math.max(1, Math.round(d / 2)), xx = s * (w / 2 + 0.04), xh = s * (w / 2 + 0.032);
    const hasSD = sideDoor && ((sideDoor.side === 'r' && s > 0) || (sideDoor.side === 'l' && s < 0));
    const sdw = hasSD ? (sideDoor.dw ?? 1.25) : 0, sz = hasSD ? sideDoor.z : 0;
    for (let i = 0; i <= m; i++) {
      const lz = zOff - d / 2 + 0.08 + (d - 0.16) * i / m;
      if (hasSD && Math.abs(lz - sz) < sdw / 2 + 0.1) continue;
      lbox(F, 'timber', xx, y0 + hSide / 2, lz, 0.08, hSide, bt, { col, skip: 'tb' + (s > 0 ? 'l' : 'r') });
    }
    lbox(F, 'timber', xh, y0 + hSide - bt / 2, zOff, 0.064, bt, d - 0.01, { col, skip: 'b' + (s > 0 ? 'l' : 'r') });
    const sSegs = hasSD ? [[zOff - d / 2, sz - sdw / 2 - 0.04], [sz + sdw / 2 + 0.04, zOff + d / 2]] : [[zOff - d / 2, zOff + d / 2]];
    for (const [a, b] of sSegs) { const a2 = a + 0.005, b2 = b - 0.005; if (b2 - a2 > 0.2) lbox(F, 'timber', xh, y0 + 0.08, (a2 + b2) / 2, 0.064, bt, b2 - a2, { col, skip: 't' + (s > 0 ? 'l' : 'r') }); }
  }
}
// corner quoins on a stone or plastered storey
function quoins(F, r, w, d, y0, H, col, eaveDrop = 0.08) {
  const yMax = y0 + H - (0.18 + eaveDrop);
  for (let y = y0 + 0.2, i = 0; y < yMax; y += 0.42, i++) for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const a = i % 2 ? 0.5 : 0.32, b = i % 2 ? 0.32 : 0.5, qc = jit(r, col, 0.08);
    lbox(F, 'stone', sx * (w / 2 + 0.07 - a / 2), y, sz * (d / 2 + 0.03), a, 0.36, 0.08, { col: qc });
    lbox(F, 'stone', sx * (w / 2 + 0.03), y, sz * (d / 2 + 0.03 - b / 2), 0.08, 0.36, b - 0.08, { col: qc });
  }
}
// rough boards nailed over a wall face: the patched look of the poor (kept clear of doorways)
function patches(F, r, w, d, y0, H, n, door = null) {
  for (let i = 0; i < n; i++) {
    const f = pick(r, ['f', 'k', 'l', 'r']), len = 0.6 + r() * 1.1, y = y0 + 0.4 + r() * (H - 0.8), u = (r() - 0.5) * ((f === 'f' || f === 'k' ? w : d) - len - 0.4);
    if (door && f === 'f' && y - 0.15 < y0 + door[2] + 0.1 && Math.abs(u - door[0]) < door[1] / 2 + len / 2 + 0.15) continue;
    const col = pick(r, [[0.7, 0.55, 0.42, 1], [0.55, 0.45, 0.36, 1], [0.8, 0.68, 0.52, 1]]);
    const [lx, lz] = f === 'f' ? [u, d / 2 + 0.03] : f === 'k' ? [u, -d / 2 - 0.03] : f === 'r' ? [w / 2 + 0.03, u] : [-w / 2 - 0.03, u];
    const side = f === 'l' || f === 'r'; lbox(F, 'planks', lx, y, lz, side ? 0.04 : len, 0.22, side ? len : 0.04, { col });
  }
}
function chimney(F, lx, lz, yBase, yTop, mat = 'stone', col = [0.7, 0.66, 0.62, 1]) {
  const h = yTop - yBase; lbox(F, mat, lx, yBase + h / 2, lz, 0.8, h, 0.8, { col }, true);
  lbox(F, mat, lx, yTop + 0.05, lz, 0.95, 0.12, 0.95, { col: shade(col, 0.9) });
  const [x, z] = F.P(lx, lz); W.chimneys.push([x, yTop + 0.2, z]);
}
function door(F, lx, y, lz, dw, dh, col) {   // an open door leaf just inside the gap
  B.detail = true; lbox(F, 'planks', lx - dw / 2 + 0.05, y + dh / 2, lz - 0.7, 0.07, dh - 0.05, Math.min(1.45, dw - 0.1), { col: col || [0.7, 0.55, 0.42, 0.2] }); B.detail = false;
}
// the indoors: a walkable floor, the region that counts as inside, and a lid so nobody climbs into the roof
function interior(F, w, d, fy, H, floorMat = 'planks', o = {}) {
  lbox(F, floorMat, 0, fy - 0.02, 0, w - 0.6, 0.04, d - 0.6, { skip: 'b', col: floorMat === 'planks' ? [0.75, 0.7, 0.62, 0.1] : [0.7, 0.7, 0.68, 0.1] });
  if (o.lid ?? true) lbox(F, 'stone', 0, fy + H + 1, 0, w, 2, d, { skip: 'tbfklr' }, true, 'ceil');
  addFloor(F.x, F.z, w / 2 - 0.05, d / 2 - 0.05, F.ry, fy);
  const ir = { x: F.x, z: F.z, hx: w / 2, hz: d / 2, c: Math.cos(F.ry), s: Math.sin(F.ry), y1: fy + (o.indoorH ?? H) };
  ir.ex = Math.abs(ir.hx * ir.c) + Math.abs(ir.hz * ir.s); ir.ez = Math.abs(ir.hx * ir.s) + Math.abs(ir.hz * ir.c); W.indoor.push(ir);
}
// interior wooden stairs widened flush to the side wall (side = -1 left, +1 right), climbing along dirZ (+1/-1) from y0 to top.
// Returns the stairwell opening [hx0, hx1, hz0, hz1] in local F coordinates.
function innerStairs(F, w, d, zOff, y0, top, side, dirZ) {
  const t = 0.3, sw = clamp(w * 0.22, 0.95, 1.3);
  const wallX = side * (w / 2 - t), sx = wallX - side * sw / 2;
  const maxRun = Math.max(2.1, d - 2.3), runLen = Math.min(maxRun, Math.max(2.6, (top - y0) * 1.32));
  const zStart = zOff - dirZ * (runLen / 2), zEnd = zOff + dirZ * (runLen / 2);
  const n = Math.max(10, Math.ceil((top - y0) / 0.19)), sh = (top - y0) / n, stepD = runLen / n;
  for (let i = 0; i < n; i++) {
    const sy = y0 + sh * (i + 1), sz = zStart + dirZ * (i + 0.5) * stepD;
    // low treads sit on the floor (you can step off sideways); higher treads are thick planks with open headroom under them
    const th = i < 2 ? sy - y0 : 0.25;
    lbox(F, 'planks', sx - side * 0.005, sy - th / 2, sz, sw - 0.01, th, stepD, { col: [0.72, 0.58, 0.44, 0.16], skip: i < 2 ? 'b' : '' }, true, 'stair');
    const [wx, wz] = F.P(sx - side * 0.005, sz);
    addFloor(wx, wz, (sw - 0.01) / 2, stepD / 2 + 0.04, F.ry, sy, true);
  }
  // room-side handrail starting past the lowest treads so you can step off cleanly
  const railX = sx - side * (sw / 2 - 0.04), zRail0 = zStart + dirZ * (stepD * 2.5), yRail0 = y0 + sh * 2.5;
  B.detail = true;
  lbox(F, 'timber', railX, yRail0 + 0.45, zRail0, 0.07, 0.9, 0.07, { col: [0.62, 0.5, 0.38, 0.18] });
  lbox(F, 'timber', railX, top + 0.45, zEnd, 0.07, 0.9, 0.07, { col: [0.62, 0.5, 0.38, 0.18] });
  rodL(F, 'timber', [railX, yRail0 + 0.88, zRail0], [railX, top + 0.88, zEnd], 0.035, [0.62, 0.5, 0.38, 0.18]);
  B.detail = false;
  const x0 = Math.min(wallX, sx - side * (sw / 2 + 0.06)), x1 = Math.max(wallX, sx - side * (sw / 2 + 0.06));
  const hz0 = Math.min(zStart - dirZ * 0.25, zEnd), hz1 = Math.max(zStart - dirZ * 0.25, zEnd);
  return { hole: [x0, x1, hz0, hz1], railX, zEnd, dirZ, side };
}
// walkable upper plank floor split cleanly around the stairwell opening, with lighter underside ceiling and stairwell guard rail
function upperFloor(F, w, d, zOff, fy, st, floorMat = 'planks') {
  const t = 0.28, xMin = -w / 2 + t, xMax = w / 2 - t, zMin = zOff - d / 2 + t, zMax = zOff + d / 2 - t;
  const [hx0, hx1, hz0, hz1] = st.hole;
  const cx0 = hx0 - xMin < 0.12 ? xMin : Math.min(xMax, hx0);
  const cx1 = xMax - hx1 < 0.12 ? xMax : Math.max(xMin, hx1);
  const cz0 = clamp(hz0, zMin, zMax), cz1 = clamp(hz1, zMin, zMax);
  const ceilCol = [0.7, 0.62, 0.52, 0.16], topCol = [0.76, 0.68, 0.56, 0.14];
  const plates = [
    [xMin, cx0, zMin, zMax], [cx1, xMax, zMin, zMax],
    [cx0, cx1, zMin, cz0],
    [cx0, cx1, cz1, zMax],
  ];
  for (const [a0, a1, b0, b1] of plates) {
    if (a1 - a0 < 0.12 || b1 - b0 < 0.12) continue;
    const cx = (a0 + a1) / 2, cz = (b0 + b1) / 2, sw = a1 - a0, sd = b1 - b0;
    lbox(F, floorMat, cx, fy - 0.08, cz, sw, 0.16, sd, { col: topCol, fcol: { b: ceilCol } }, true);
    const [wx, wz] = F.P(cx, cz); addFloor(wx, wz, sw / 2, sd / 2, F.ry, fy, true);
  }
  // stairwell guard rail along the open room-side edge (never blocking the stair exit at zEnd)
  B.detail = true;
  const zNear = st.dirZ > 0 ? hz0 : hz1, zMid = (zNear + st.zEnd) / 2, rLen = Math.abs(st.zEnd - zNear);
  if (rLen > 0.3) {
    lbox(F, 'timber', st.railX, fy + 0.45, zNear, 0.07, 0.9, 0.07, { col: [0.62, 0.5, 0.38, 0.18] });
    lbox(F, 'timber', st.railX, fy + 0.88, zMid, 0.06, 0.07, rLen, { col: [0.62, 0.5, 0.38, 0.18] });
  }
  B.detail = false;
}
// modest upstairs furnishing (bedrooms, storage lofts, guild chambers) kept well clear of the stairwell
function furnishUpstairs(F, r, w, d, zOff, fy, hole, kind, loot) {
  const [hx0, hx1, hz0, hz1] = hole;
  const clear = (lx, lz, pad = 0.85) => lx < hx0 - pad || lx > hx1 + pad || lz < hz0 - pad || lz > hz1 + pad;
  const ix = w / 2 - 0.55, iz0 = zOff - d / 2 + 0.65, iz1 = zOff + d / 2 - 0.65;
  B.detail = true;
  if (kind === 'tavern') {
    for (const [bx, bz] of [[-ix + 0.5, iz0 + 0.6], [ix - 0.5, iz0 + 0.6], [-ix + 0.5, iz1 - 0.6]]) {
      if (clear(bx, bz, 1.0)) pBed(F, bx, bz, fy, 0);
    }
    if (clear(0, iz0 + 0.2, 0.7)) pChest(F, 0, iz0 + 0.2, fy, 0, 'house');
    if (clear(0, zOff, 1.1)) pTable(F, 0, zOff, fy, 0, 'tavern');
  } else if (kind === 'barracks') {
    if (clear(-ix + 0.5, iz0 + 0.6, 0.9)) pBed(F, -ix + 0.5, iz0 + 0.6, fy, 0);
    if (clear(ix - 0.5, iz0 + 0.2, 0.7) && r() < 0.6) pChest(F, ix - 0.5, iz0 + 0.2, fy, 0, loot || 'military');
    if (clear(ix - 0.4, iz1 - 0.5, 0.7)) pCrate(F, ix - 0.4, iz1 - 0.5, fy, loot || 'military', r() < 0.45);
  } else if (kind === 'mill') {
    if (clear(-ix + 0.6, iz0 + 0.4, 0.7)) pCrate(F, -ix + 0.6, iz0 + 0.4, fy, 'farm', r() < 0.5);
    if (clear(ix - 0.6, iz0 + 0.4, 0.7)) pBarrel(F, ix - 0.6, iz0 + 0.4, fy, 'food', r() < 0.45);
    if (clear(0, iz1 - 0.4, 0.7) && r() < 0.55) addContainer(F, 0, fy + 0.4, iz1 - 0.4, 'sack', 'food');
  } else if (kind === 'guild') {
    if (clear(0, zOff, 1.2)) pTable(F, 0, zOff, fy, 0, 'market');
    if (clear(ix - 0.6, iz0 + 0.3, 0.8)) pChest(F, ix - 0.6, iz0 + 0.3, fy, 0, 'market');
    if (clear(-ix + 0.6, iz1 - 0.4, 0.8)) pCrate(F, -ix + 0.6, iz1 - 0.4, fy, 'market', true);
  } else if (kind === 'study') {
    if (clear(0, zOff, 1.1)) {
      pTable(F, 0, zOff, fy, 0, loot || 'shrine');
      lbox(F, 'white', 0.35, fy + 0.88, zOff - 0.12, 0.05, 0.18, 0.05, { col: [0.95, 0.92, 0.8, 0.28] });
      lbox(F, 'emis', 0.35, fy + 1.0, zOff - 0.12, 0.04, 0.06, 0.04, { col: [1, 0.78, 0.35, 1] });
    }
    const sx = clear(-ix + 0.8, iz0 + 0.2, 0.9) ? -ix + 0.8 : clear(ix - 0.8, iz0 + 0.2, 0.9) ? ix - 0.8 : null;
    if (sx !== null) {
      lbox(F, 'darkwood', sx, fy + 1.0, iz0 - 0.1, 1.5, 2.0, 0.36, { col: [0.7, 0.56, 0.42, 0.2] }, true);
      const bcols = [[0.62, 0.18, 0.16, 0.24], [0.22, 0.38, 0.24, 0.24], [0.2, 0.26, 0.48, 0.24], [0.72, 0.54, 0.24, 0.24], [0.82, 0.76, 0.62, 0.24]];
      for (const hy of [0.55, 1.05, 1.55]) for (let i = 0; i < 6; i++) lbox(F, 'white', sx - 0.55 + i * 0.22, fy + hy, iz0 + 0.05, 0.14, 0.3, 0.24, { col: bcols[(i + Math.round(hy * 3)) % bcols.length] });
      addContainer(F, sx, fy + 0.9, iz0 + 0.35, 'shelf', loot || 'church');
    }
    if (clear(ix - 0.55, iz1 - 0.45, 0.8)) pChest(F, ix - 0.55, iz1 - 0.45, fy, 0, loot || 'shrine');
    else if (clear(-ix + 0.55, iz1 - 0.45, 0.8)) pChest(F, -ix + 0.55, iz1 - 0.45, fy, 0, loot || 'shrine');
  } else if (kind === 'bakery') {
    const bedAt = clear(-ix + 0.5, iz0 + 0.6, 0.9) ? [-ix + 0.5, iz0 + 0.6] : clear(ix - 0.5, iz0 + 0.6, 0.9) ? [ix - 0.5, iz0 + 0.6] : null;
    if (bedAt) pBed(F, bedAt[0], bedAt[1], fy, 0);
    if (clear(0, iz0 + 0.2, 0.75)) pChest(F, 0, iz0 + 0.2, fy, 0, 'house');
    if (clear(-ix + 0.5, iz1 - 0.5, 0.75)) pBarrel(F, -ix + 0.5, iz1 - 0.5, fy, 'food', true);
    if (clear(0.4, iz1 - 0.5, 0.75)) { lbox(F, 'white', 0.4, fy + 0.36, iz1 - 0.5, 0.65, 0.72, 0.5, { col: [0.84, 0.8, 0.72, 0.2] }); addContainer(F, 0.4, fy + 0.4, iz1 - 0.5, 'sack', 'food'); }
  } else if (kind === 'alms') {
    for (const [bx, bz] of [[-ix + 0.55, iz0 + 0.65], [0, iz0 + 0.65], [ix - 0.55, iz0 + 0.65]]) {
      if (clear(bx, bz, 0.95)) pBed(F, bx, bz, fy, 0);
    }
    if (clear(-ix + 0.65, iz1 - 0.45, 0.75)) pChest(F, -ix + 0.65, iz1 - 0.45, fy, 0, 'clothes');
    if (clear(0, iz1 - 0.45, 0.75) && r() < 0.7) pChest(F, 0, iz1 - 0.45, fy, 0, 'house');
  } else {
    // cottage / timbered house upstairs: a bed and light storage (less loot than ground floor)
    const bedAt = clear(-ix + 0.5, iz0 + 0.6, 0.9) ? [-ix + 0.5, iz0 + 0.6] : clear(ix - 0.5, iz0 + 0.6, 0.9) ? [ix - 0.5, iz0 + 0.6] : null;
    if (bedAt) pBed(F, bedAt[0], bedAt[1], fy, 0);
    if (r() < 0.45 && clear(0, iz0 + 0.2, 0.7)) pChest(F, 0, iz0 + 0.2, fy, 0, loot || 'house');
    else if (r() < 0.5 && clear(ix - 0.45, iz1 - 0.45, 0.7)) pCrate(F, ix - 0.45, iz1 - 0.45, fy, loot || 'house', r() < 0.5);
  }
  B.detail = false;
}
// stairs up the outside of a wall: solid steps you can climb, from (lx, lz) going along dir (+1/-1 local x) to height top
function stairs(F, lx, lz, y0, top, dir, width = 0.9, maxL = null) {
  const n = Math.max(4, Math.ceil((top - y0) / 0.19));
  const run = maxL ? Math.min(0.32, Math.max(0.18, (maxL - 0.6) / n)) : 0.32;
  const sh = (top - y0) / n;
  for (let i = 0; i < n; i++) {
    const sx = lx + dir * (i + 0.5) * run, sy = y0 + sh * (i + 1);
    const [wx, wz] = F.P(sx, lz);
    const foot = Math.min(y0, terrainH(wx, wz)) - 0.45, h = Math.max(0.22, sy - foot);
    lbox(F, 'planks', sx, foot + h / 2, lz, run, h, width, { col: [0.7, 0.56, 0.42, 1] }, true, 'stair');
    addFloor(wx, wz, run / 2 + 0.04, width / 2, F.ry, sy, true);
  }
  const ex = lx + dir * n * run; lbox(F, 'planks', ex + dir * 0.6, top - 0.06, lz, 1.2, 0.12, width + 0.2, { col: [0.7, 0.56, 0.42, 1] }, true, 'stair');
  { const [wx, wz] = F.P(ex + dir * 0.6, lz); addFloor(wx, wz, 0.64, (width + 0.2) / 2, F.ry, top, true); }
  for (const s of [0, 1]) {
    const px = lx + dir * (s ? n * run + 1.1 : 0.1), pz = lz + width / 2 + 0.06;
    const pBot = Math.min(y0, terrainH(...F.P(px, pz))) - 0.45, pTop = top + 1.0, pH = pTop - pBot;
    lbox(F, 'timber', px, pBot + pH / 2, pz, 0.1, pH, 0.1);
  }
  rodL(F, 'timber', [lx, y0 + 1.0, lz + width / 2 + 0.06], [ex + dir * 1.1, top + 0.95, lz + width / 2 + 0.06], 0.04, [1, 1, 1, 1]);
  return ex + dir * 0.6;
}

// ---------------- porches, lean-tos, fences, signs ----------------
function porch(F, r, w, d, fy, dx, S, rm) {
  const pw = Math.min(w - 0.6, 3.2), pd = 1.8, z0 = d / 2, y1 = fy + 2.38;
  const gMin = Math.min(fy - 0.3, ...[-1, 0, 1].map((s) => terrainH(...F.P(dx + s * (pw / 2 - 0.1), z0 + pd - 0.12))));
  const baseY = gMin - 0.9, skirtH = (fy - 0.16) - baseY;
  // solid foundation skirt under porch deck + posts standing cleanly on the deck under the top beam
  if (skirtH > 0.05) lbox(F, S.plinth === 'rock' || S.plinth === 'sill' ? 'rock' : 'stone', dx, baseY + skirtH / 2, z0 + pd / 2, pw - 0.08, skirtH, pd - 0.08, { col: S.plinth === 'sill' ? [0.58, 0.54, 0.48, 1] : [0.74, 0.72, 0.68, 1], uvs: 2 }, true);
  for (const s of [-1, 1]) {
    const px = dx + s * (pw / 2 - 0.1), pz = z0 + pd - 0.12, pBot = fy, pH = (y1 - 0.12) - pBot;
    lbox(F, 'timber', px, pBot + pH / 2, pz, 0.16, pH, 0.16, { col: [0.9, 0.85, 0.8, 1] }, true);
  }
  lbox(F, 'timber', dx, y1 - 0.05, z0 + pd - 0.12, pw, 0.14, 0.14, { col: [0.9, 0.85, 0.8, 1] });
  slope(F, rm === 'slate' ? 'slate' : rm === 'tiles' ? 'tiles' : rm === 'thatch' ? 'thatch' : 'shingles', dx - pw / 2 - 0.2, dx + pw / 2 + 0.2, z0, y1 + 0.42, z0 + pd + 0.2, y1 - 0.06);
  lbox(F, 'planks', dx, fy - 0.08, z0 + pd / 2, pw, 0.16, pd, { col: [0.7, 0.58, 0.45, 1] });
  const [px, pz] = F.P(dx, z0 + pd / 2); addFloor(px, pz, pw / 2, pd / 2, F.ry, fy);
  const fT = terrainH(...F.P(dx, z0 + pd + 0.25));
  if (fy - fT > 0.38) steps(F, dx, z0 + pd, fT, fy, Math.min(1.6, pw - 0.4));
  if (r() < 0.6) { B.detail = true; lbox(F, 'planks', dx + pw / 2 - 0.45, fy + 0.45, z0 + 0.9, 0.4, 0.08, 1.3, { col: [0.75, 0.6, 0.45, 1] }); B.detail = false; }   // a bench by the door
}
function leanTo(F, r, w, d, gy, side, H, S) {
  const lw = 2.2, ld = Math.min(d - 0.4, 4), x0 = side * w / 2, x1 = side * (w / 2 + lw), yH = gy + H * 0.85, yL = gy + 1.9;
  for (const z of [-ld / 2 + 0.1, ld / 2 - 0.1]) {
    const px = x1 - side * 0.1, pBot = Math.min(gy, terrainH(...F.P(px, z))) - 0.6, pH = yL - pBot;
    lbox(F, 'timber', px, pBot + pH / 2, z, 0.15, pH, 0.15, {}, true);
  }
  const G = frame(...F.P(0, 0), F.ry + side * Math.PI / 2);   // the slope runs away from the wall on the same side as the posts
  slope(G, S.roofs[0] === 'slate' ? 'slate' : 'shingles', -ld / 2 - 0.2, ld / 2 + 0.2, w / 2, yH, w / 2 + lw + 0.25, yL - 0.1);
  // under it: firewood, a barrel, a cart wheel (seated on local terrain)
  const [cx, cz] = F.P(x0 + side * 0.7, -ld / 2 + 1.2), wy = terrainH(cx, cz);
  B.detail = true;
  for (let i = 0; i < 2; i++) for (let k = 0; k < 5 - i * 2; k++) { const zz = -ld / 2 + 0.5 + k * 0.36 + i * 0.36; rodL(F, 'bark', [x0 + side * 0.15, wy + 0.18 + i * 0.32, zz], [x0 + side * 1.2, wy + 0.18 + i * 0.32, zz], 0.16, jit(r, [0.95, 0.85, 0.7, 1])); }
  B.detail = false;
  addCol(cx, cz, 0.6, 1.0, F.ry, wy, wy + 0.8);
  if (r() < 0.6) { const by = terrainH(...F.P(x0 + side * 1.6, ld / 2 - 0.6)); pBarrel(F, x0 + side * 1.6, ld / 2 - 0.6, by, 'house', r() < 0.5); }
  W.wood.push({ x: cx, z: cz, y: wy + 0.6 });
}
// a yard fence round the front: rails, wattle, dry stone, a low town wall or a broken run of palings
function fence(F, r, w, d, gy, kind, dx) {
  const fw = w + 3, z0 = d / 2 - 0.5, z1 = d / 2 + 3.2, gapW = 1.6;
  const runs = [[-fw / 2, z0, -fw / 2, z1], [fw / 2, z0, fw / 2, z1], [-fw / 2, z1, dx - gapW / 2, z1], [dx + gapW / 2, z1, fw / 2, z1]];
  for (let ri = 0; ri < runs.length; ri++) {
    const [ax, az, bx, bz] = runs[ri];
    const len = Math.hypot(bx - ax, bz - az); if (len < 0.4) continue;
    const ang = Math.atan2(-(bz - az), bx - ax), mx = (ax + bx) / 2, mz = (az + bz) / 2, [wx, wz] = F.P(mx, mz), ty = terrainH(wx, wz);
    if (kind === 'drystone' || kind === 'stone') {
      const side = ri < 2, wH = kind === 'stone' ? 1.1 : 0.9;
      if (side) {
        const wLen = Math.max(0.2, (z1 - 0.25) - z0), wZ = (z0 + z1 - 0.25) / 2;
        lbox(F, kind === 'stone' ? 'stone' : 'rock', ax, ty + 0.45, wZ, 0.5, wH, wLen, { col: kind === 'stone' ? STONE : [0.72, 0.7, 0.66, 1], uvs: 2 }, true);
        if (kind === 'stone') {
          const cLen = Math.max(0.2, (z1 - 0.3) - (z0 - 0.05)), cZ = (z0 - 0.05 + z1 - 0.3) / 2;
          lbox(F, 'stone', ax, ty + 1.06, cZ, 0.6, 0.12, cLen, { col: shade(STONE, 0.9) });
        }
      } else {
        const xA = ri === 2 ? ax - 0.25 : ax, xB = ri === 3 ? bx + 0.25 : bx;
        lbox(F, kind === 'stone' ? 'stone' : 'rock', (xA + xB) / 2, ty + 0.45, z1, xB - xA, wH, 0.5, { col: kind === 'stone' ? STONE : [0.72, 0.7, 0.66, 1], uvs: 2 }, true);
        if (kind === 'stone') {
          const cA = ri === 2 ? ax - 0.3 : ax - 0.05, cB = ri === 3 ? bx + 0.3 : bx + 0.05;
          lbox(F, 'stone', (cA + cB) / 2, ty + 1.06, z1, cB - cA, 0.12, 0.6, { col: shade(STONE, 0.9) });
        }
      }
      continue;
    }
    const n = Math.max(1, Math.round(len / 2)), posts = [];
    for (let i = 0; i <= n; i++) {
      if ((ri === 2 && i === 0) || (ri === 3 && i === n)) continue;
      const px = ax + (bx - ax) * i / n, pz = az + (bz - az) * i / n, [qx, qz] = F.P(px, pz), py = terrainH(qx, qz);
      if (kind === 'broken' && r() < 0.25) continue;
      lbox(F, 'timber', px, py + 0.55, pz, 0.13, 1.1, 0.13, { rot: (kind === 'broken' ? (r() - 0.5) * 0.4 : 0) }); posts.push([qx, qz, py]);
    }
    let rails = 0;
    const rLen = Math.max(0.2, len - 0.13);
    if (kind === 'rail' || kind === 'broken') for (const hy of [0.4, 0.82]) { if (kind === 'broken' && r() < 0.3) continue; lbox(F, 'timber', mx, ty + hy, mz, rLen, 0.08, 0.06, { rot: ang + (kind === 'broken' ? (r() - 0.5) * 0.1 : 0) }); rails++; }
    if (kind === 'wattle') lbox(F, 'hay', mx, ty + 0.5, mz, rLen, 0.85, 0.09, { rot: ang, col: [0.62, 0.5, 0.34, 1], uvs: 1 });
    // a broken run still fences while a rail of it stands; with both rails gone only its posts are in the way
    if (kind !== 'broken' || rails) { const [cx2, cz2] = F.P(mx, mz); addCol(cx2, cz2, len / 2, 0.08, F.ry + ang, ty, ty + 1); }
    else for (const [qx, qz, py] of posts) addCol(qx, qz, 0.08, 0.08, 0, py, py + 1.1);
  }
}
// a sign on a bracket by the door: painted boards and craft emblems for inns, smiths, bakers, apothecaries, libraries, warehouses and bathhouses
function hangSign(F, lx, y, lz, kind) {
  B.detail = 'M';
  lbox(F, 'timber', lx, y, lz + 0.45, 0.08, 0.08, 0.9); lbox(F, 'timber', lx, y - 0.3, lz + 0.2, 0.06, 0.6, 0.06, { rot: 0.6 });
  for (const s of [0.15, 0.7]) lbox(F, 'white', lx, y - 0.15, lz + s, 0.02, 0.3, 0.02, { col: [0.2, 0.2, 0.2, 1] });
  const col = kind === 'ale' ? [0.55, 0.2, 0.15, 1]
    : kind === 'smith' ? [0.25, 0.25, 0.28, 1]
    : kind === 'bread' ? [0.2, 0.19, 0.2, 1]
    : kind === 'herb' ? [0.16, 0.24, 0.18, 1]
    : kind === 'book' ? [0.2, 0.23, 0.34, 1]
    : kind === 'barrel' ? [0.32, 0.23, 0.17, 1]
    : kind === 'bath' ? [0.22, 0.3, 0.36, 1]
    : [0.6, 0.48, 0.25, 1];
  lbox(F, 'planks', lx, y - 0.62, lz + 0.42, 0.06, 0.6, 0.72, { col });
  for (const sgn of [-1, 1]) {
    const l0 = lx + sgn * 0.038, l1 = lx + sgn * 0.046, l2 = lx + sgn * 0.054;
    if (kind === 'ale') {
      lbox(F, 'white', l0, y - 0.62, lz + 0.42, 0.016, 0.32, 0.2, { col: [0.85, 0.7, 0.3, 1] });
      lbox(F, 'white', l1, y - 0.5, lz + 0.42, 0.016, 0.08, 0.26, { col: [0.95, 0.93, 0.85, 1] });
    } else if (kind === 'smith') {
      lbox(F, 'white', l0, y - 0.6, lz + 0.32, 0.016, 0.28, 0.06, { col: [0.7, 0.7, 0.74, 1], rot: -0.35 });
      lbox(F, 'white', l1, y - 0.6, lz + 0.52, 0.016, 0.28, 0.06, { col: [0.7, 0.7, 0.74, 1], rot: 0.35 });
    } else if (kind === 'bread') {
      lbox(F, 'white', l0, y - 0.66, lz + 0.42, 0.016, 0.2, 0.42, { col: [0.88, 0.66, 0.28, 1] });
      lbox(F, 'white', l1, y - 0.55, lz + 0.42, 0.016, 0.09, 0.3, { col: [0.95, 0.76, 0.36, 1] });
      for (const s of [-1, 1]) lbox(F, 'white', l2, y - 0.48, lz + 0.42 + s * 0.1, 0.016, 0.13, 0.05, { col: [0.96, 0.82, 0.42, 1], rot: s * 0.4 });
    } else if (kind === 'herb') {
      lbox(F, 'white', l0, y - 0.73, lz + 0.42, 0.016, 0.15, 0.28, { col: [0.72, 0.7, 0.62, 1] });
      lbox(F, 'white', l1, y - 0.6, lz + 0.49, 0.016, 0.2, 0.05, { col: [0.8, 0.76, 0.66, 1] });
      lbox(F, 'white', l1, y - 0.54, lz + 0.4, 0.016, 0.24, 0.05, { col: [0.3, 0.66, 0.28, 1] });
      for (const s of [-1, 1]) lbox(F, 'white', l2, y - 0.53, lz + 0.4 + s * 0.1, 0.016, 0.12, 0.13, { col: [0.38, 0.76, 0.32, 1] });
    } else if (kind === 'book') {
      for (const s of [-1, 1]) lbox(F, 'white', l0, y - 0.62, lz + 0.42 + s * 0.12, 0.016, 0.34, 0.2, { col: [0.95, 0.91, 0.78, 1] });
      lbox(F, 'white', l1, y - 0.62, lz + 0.42, 0.016, 0.36, 0.04, { col: [0.42, 0.24, 0.14, 1] });
      lbox(F, 'white', l2, y - 0.78, lz + 0.44, 0.016, 0.12, 0.03, { col: [0.78, 0.18, 0.16, 1] });
    } else if (kind === 'barrel') {
      lbox(F, 'white', l0, y - 0.62, lz + 0.42, 0.016, 0.42, 0.21, { col: [0.66, 0.46, 0.28, 1] });
      lbox(F, 'white', l1, y - 0.62, lz + 0.42, 0.016, 0.34, 0.28, { col: [0.74, 0.54, 0.34, 1] });
      for (const hy of [-0.1, 0.1]) lbox(F, 'white', l2, y - 0.62 + hy, lz + 0.42, 0.016, 0.045, 0.3, { col: [0.18, 0.18, 0.2, 1] });
    } else if (kind === 'bath') {
      lbox(F, 'white', l0, y - 0.73, lz + 0.42, 0.016, 0.15, 0.36, { col: [0.85, 0.52, 0.26, 1] });
      lbox(F, 'white', l1, y - 0.65, lz + 0.42, 0.016, 0.04, 0.32, { col: [0.55, 0.78, 0.86, 1] });
      for (const dz of [-0.1, 0, 0.1]) lbox(F, 'white', l0, y - 0.52 + (dz === 0 ? 0.04 : 0), lz + 0.42 + dz, 0.016, 0.18, 0.04, { col: [0.88, 0.92, 0.95, 1] });
    } else {
      lbox(F, 'hay', l0, y - 0.62, lz + 0.42, 0.016, 0.4, 0.22, { col: [1, 0.9, 0.6, 1] });
    }
  }
  B.detail = false;
}
const FLOWER_COLS = [[0.85, 0.22, 0.24, 1], [0.95, 0.8, 0.25, 1], [0.62, 0.36, 0.78, 1], [0.95, 0.94, 0.88, 1], [0.94, 0.5, 0.62, 1]];
function flowerBox(F, r, lx, y, lz, ww = 0.85) {
  lbox(F, 'planks', lx, y, lz, ww + 0.12, 0.18, 0.26, { col: [0.55, 0.4, 0.3, 1] });
  const fc = pick(r, FLOWER_COLS), n = Math.max(3, Math.round(ww / 0.22));
  for (let i = 0; i < n; i++) {
    const px = lx - ww * 0.36 + (n > 1 ? ww * 0.72 * i / (n - 1) : 0);
    const yo = i % 2 ? 0.012 : 0, zo = i % 2 ? 0.015 : -0.015;
    lbox(F, 'leaves', px, y + 0.14 + yo, lz + zo, 0.19, 0.15, 0.19, { col: [0.48, 0.76, 0.4, 1] });
    lbox(F, 'flowers', px, y + 0.23 + yo, lz + 0.03 + zo, 0.12, 0.1, 0.12, { col: fc });
  }
}
function lantern(F, lx, y, lz, lit) {
  B.detail = 'M'; lbox(F, 'timber', lx, y + 0.2, lz + 0.2, 0.06, 0.06, 0.4); lbox(F, 'white', lx, y, lz + 0.38, 0.2, 0.3, 0.2, { col: DARK }); lbox(F, 'emis', lx, y, lz + 0.38, 0.14, 0.22, 0.14, { col: [1, 0.72, 0.32, 1] }); B.detail = false;
  if (lit) { const [x, z] = F.P(lx, lz + 0.5); addLight(x, y, z, 0xffa050, 7, 0.7); }
}

// ---------------- the common body: storeys, roof, windows, chimney ----------------
// o: { w, d, gy, fy, H1, floors, H2, enter, door: [dx, dw, dh], loot, kind (furnishing), jetty, noFurnish, roofH, shape, rm }
function body(F, r, S, o) {
  const { w, d, gy, fy } = o, floors = o.floors ?? 1, H1 = o.H1 ?? 3.0, H2 = o.H2 ?? 2.6, J = o.jetty ? 0.45 : 0, upN = floors - 1;
  const [dx, dw, dh] = o.door || [0, 1.5, 2.25], enter = !!o.enter;
  const wall = o.wall || S.wall, up = o.up || S.up, rm = o.rm || pick(r, S.roofs), shape = o.shape || pick(r, S.shapes);
  const pc = pick(r, S.plaster || DAUB), pcol = [...pc, 1];
  const look = (m) => m === 'plaster' ? ['plaster', pcol] : m === 'rubble' ? [r() < 0.4 ? 'mossstone' : 'stone', [0.78, 0.76, 0.72, 1]] : m === 'logs' ? ['planks', [0.55, 0.42, 0.32, 1]] : m === 'boards' ? ['planks', jit(r, [0.62, 0.55, 0.48, 1])] : m === 'stone' ? ['stone', STONE] : ['planks', jit(r, [0.75, 0.62, 0.5, 1])];
  const [wm, wc] = look(wall), [um, uc] = look(up);
  // solid footing buried deep below the lowest corner of the footprint (never skipped except for stilt/staddle buildings!)
  if (!o.stilts && !o.noPlinth) {
    const pTop = fy - 0.01, pBot = Math.min(gy - 2.3, (o.lo ?? gy) - 1.2), pH = pTop - pBot;
    const pMat = S.plinth === 'rock' || S.plinth === 'sill' || S.plinth === 'none' ? 'rock' : 'stone';
    const pCol = S.plinth === 'sill' || S.plinth === 'none' ? [0.56, 0.52, 0.46, 1] : [0.75, 0.74, 0.7, 1];
    lbox(F, pMat, 0, pBot + pH / 2, 0, w + 0.24, pH, d + 0.24, { col: pCol, uvs: 2 }, true);   // solid plinth prevents walking under raised floors on riverbanks/slopes
  }
  const canUp = enter && upN > 0 && w >= 5.2 && d >= 4.6;
  const sideTopPad0 = canUp && o.sideDoor ? { [o.sideDoor.side]: 0.02 } : null;
  // precompute roof geometry & eave clearance so wall cladding and eaves fit cleanly on every style & aspect ratio
  const wTop = upN ? w + 0.1 : w, dTop = d + J * upN, zTop = J * upN / 2, pitch = S.pitch * (o.pitch ?? 1);
  const ri = o.roofIn || 0;
  const roofSpan = Math.min(wTop - 2 * ri, dTop - 2 * ri);
  const roofH = o.roofH ?? Math.min(roofSpan * 0.5 * pitch, 4.6);
  const eaveSlope = roofH / Math.max(0.5, roofSpan * 0.5);
  const topEaveDrop = ri ? 0 : Math.min(0.32, Math.max(0.10, eaveSlope * 0.095 + 0.04));
  // ground storey
  if (enter) {
    walls(F, { w, d, y0: fy, H: H1, mat: wm, col: wc, door: true, dx, dw, dh, frontTopPad: canUp && J ? 0.12 : 0.55, sideTopPad: sideTopPad0, skipTop: true });
    interior(F, w, d, fy, H1, wall === 'rubble' || wall === 'stone' ? 'cobble' : 'planks', { lid: !canUp, indoorH: canUp ? H1 + upN * H2 : H1 });
    if (!upN) lbox(F, 'planks', 0, fy + H1 - 0.06, 0, w - 0.56, 0.08, d - 0.56, { fcol: { b: [0.68, 0.6, 0.5, 0.15] }, col: [0.6, 0.5, 0.4, 1] });
    door(F, dx, fy, d / 2 - 0.3, dw, dh);
    if (!o.stilts && !o.noDoorstep) {
      const dt0 = terrainH(...F.P(dx, d / 2 + 0.42)), dt1 = terrainH(...F.P(dx, d / 2 + 0.85)), dt = Math.min(dt0, dt1);
      const stTop = fy - 0.01, stBot = Math.min(gy - 0.45, dt - 0.8), stH = stTop - stBot;
      // Solid stone doorstep flush against plinth (+z = d/2+0.12..d/2+0.72) + walkable floor bridging doorway threshold
      lbox(F, 'stone', dx, stBot + stH / 2, d / 2 + 0.42, dw + 0.4, stH, 0.60, { col: [0.7, 0.7, 0.68, 1], skip: 'k' }, true, 'stair');
      { const [tx, tz] = F.P(dx, d / 2 + 0.32); addFloor(tx, tz, (dw + 0.4) / 2, 0.44, F.ry, stTop); }
      if (fy - dt > 0.30) steps(F, dx, d / 2 + 0.72, dt, stTop, dw + 0.2);
    }
  } else {
    lbox(F, wm, 0, fy + H1 / 2, 0, w, H1, d, { col: wc, skip: 'bt' });
    // framed, timber-barred closed door clearly visible on every wall style (including log cabins)
    const dz0 = d / 2 + (wall === 'logs' ? 0.08 : 0.04);
    lbox(F, 'planks', dx, fy + dh / 2, dz0, dw - 0.18, dh - 0.06, 0.08, { col: [0.54, 0.40, 0.28, 1] });
    for (const s of [-1, 1]) lbox(F, 'timber', dx + s * (dw / 2 - 0.05), fy + dh / 2, dz0 + 0.03, 0.12, dh + 0.04, 0.12, { col: [0.42, 0.32, 0.22, 1] });
    lbox(F, 'timber', dx, fy + dh + 0.04, dz0 + 0.03, dw + 0.16, 0.12, 0.14, { col: [0.42, 0.32, 0.22, 1] });
    for (const hy of [0.45, dh - 0.45]) lbox(F, 'timber', dx, fy + hy, dz0 + 0.05, dw - 0.24, 0.10, 0.05, { col: [0.36, 0.27, 0.19, 1] });
    lbox(F, 'metal', dx + dw * 0.28, fy + dh * 0.48, dz0 + 0.06, 0.08, 0.16, 0.06, { col: [0.22, 0.22, 0.24, 1] });
    addCol(F.x, F.z, w / 2, d / 2, F.ry, gy - 2, fy + H1 + upN * H2 + 0.5);
  }
  const gEave = upN ? 0 : topEaveDrop;
  B.detail = 'M';
  if (wall === 'logs') {
    const gap = [dx - dw / 2, dx + dw / 2, fy + dh];
    logWall(F, r, -w / 2, d / 2, w / 2, d / 2, fy, H1, gap);
    logWall(F, r, -w / 2, -d / 2, w / 2, -d / 2, fy, H1);
    logWall(F, r, -w / 2, -d / 2, -w / 2, d / 2, fy, H1);
    logWall(F, r, w / 2, -d / 2, w / 2, d / 2, fy, H1);
  }
  if (wall === 'plaster' && r() < S.timber) framing(F, w, d, fy, H1, d / 2, dx, dw, true, [1, 1, 1, 1], null, 0, gEave);
  if (wall === 'rubble' || wall === 'stone') quoins(F, r, w, d, fy, H1, [0.86, 0.84, 0.8, 1], gEave);
  if (S.patched) patches(F, r, w, d, fy, H1, 4 + Math.floor(r() * 4), [dx, dw, dh]);
  if (wall === 'planks' && !S.patched) {
    const bH = Math.max(0.6, H1 - gEave);
    for (let x = -w / 2 + 0.6; x < w / 2 - 0.3; x += 1.2) for (const s of [1, -1]) if (!(s > 0 && Math.abs(x - dx) < dw / 2 + 0.1)) lbox(F, 'timber', x, fy + bH / 2, s * (d / 2 + 0.03), 0.1, bH, 0.05, { col: [0.8, 0.75, 0.7, 1] });
  }
  B.detail = false;
  // upper storeys, each jettied out over the street (hollow & walkable when canUp is true)
  let top = fy + H1, groundStair = null;
  const stairSide0 = o.stairSide ?? (dx > 0.3 ? -1 : 1);
  for (let k = 1; k <= upN; k++) {
    const y0 = fy + H1 + (k - 1) * H2, yPrev = k === 1 ? fy : y0 - H2, dk = d + J * k, zk = J * k / 2, zPrev = J * (k - 1) / 2, dPrev = d + J * (k - 1);
    if (canUp) {
      const side = k % 2 === 1 ? stairSide0 : -stairSide0, dirZ = k % 2 === 1 ? -1 : 1;
      const st = innerStairs(F, w, dPrev, zPrev, yPrev, y0, side, dirZ);
      if (k === 1) groundStair = st;
      upperFloor(F, w + 0.1, dk, zk, y0, st, 'planks');
      const sd = k === 1 && o.sideDoor ? o.sideDoor : null;
      walls(F, { w: w + 0.1, d: dk, zOff: zk, y0, H: H2, mat: um, col: uc, solid: true, sideDoor: sd, frontTopPad: k < upN && J ? 0.12 : 0.55, skipTop: true });
      if (J) lbox(F, um, 0, y0 - 0.11, zPrev + dPrev / 2 + J / 2, w + 0.06, 0.06, J, { col: shade(uc, 0.75), skip: 't' });
      furnishUpstairs(F, r, w, dk, zk, y0, st.hole, o.upKind || o.kind || 'house', o.loot || 'house');
      if (k === upN) {
        lbox(F, 'planks', 0, y0 + H2 - 0.06, zk, w - 0.46, 0.08, dk - 0.56, { fcol: { b: [0.7, 0.62, 0.52, 0.16] }, col: [0.6, 0.5, 0.4, 1] });
        lbox(F, 'stone', 0, y0 + H2 + 1, zk, w + 0.1, 2, dk, { skip: 'tbfklr' }, true, 'ceil');
      }
    } else {
      lbox(F, um, 0, y0 + H2 / 2, zk, w + 0.1, H2, dk, { col: uc, skip: 't', fcol: k === 1 ? { b: shade(uc, 0.7) } : undefined });
    }
    if (J) { B.detail = 'M'; for (let x = -w / 2 + 0.3; x <= w / 2 - 0.2; x += 0.7) lbox(F, 'timber', x, y0 - 0.15, zk + dk / 2 - J / 2, 0.14, 0.12, J + 0.12, { col: [0.8, 0.75, 0.7, 1], skip: 't' }); lbox(F, 'timber', 0, y0 + 0.05, zk + dk / 2 + 0.045, w + 0.14, 0.16, 0.1); B.detail = false; }
    if (up === 'plaster' && r() < S.timber + 0.1) { B.detail = 'M'; framing(F, w + 0.1, dk, y0, H2, zk + dk / 2, 0, 0, false, [1, 1, 1, 1], k === 1 ? o.sideDoor : null, zk, k === upN ? topEaveDrop : 0); B.detail = false; }
    top = y0 + H2;
  }
  // the roof (lift over single-storey log walls with a matching eaves wall-plate band so logs & notched corners never clip sloping eaves)
  const gm = upN ? um : wm === 'planks' && wall === 'logs' ? 'planks' : wm, gc = upN ? uc : wc;
  if (!upN && !ri && wall === 'logs') {
    const roofLift = Math.ceil((eaveSlope * 0.175 + 0.04) * 50) / 50;
    lbox(F, gm, 0, top + roofLift / 2, zTop, wTop, roofLift, dTop, { col: gc, skip: 'tb' });
    top += roofLift;
  }
  roof(F, rm, gm, 0, zTop, top, wTop - 2 * ri, dTop - 2 * ri, roofH, shape, { gcol: gc, e: ri ? 0.1 : rm === 'thatch' ? 0.6 : 0.45 });
  if (ri) {   // a parapet with merlons round the roof, on a corbelled band
    B.detail = 'M'; lbox(F, um, 0, top + 0.1, zTop, wTop + 0.3, 0.2, dTop + 0.3, { col: shade(uc, 0.9) });
    for (const [lx, lz, len, ax] of [[0, zTop + dTop / 2, wTop + 0.3, 1], [0, zTop - dTop / 2, wTop + 0.3, 1], [wTop / 2, zTop, dTop - 0.3, 0], [-wTop / 2, zTop, dTop - 0.3, 0]]) {
      lbox(F, um, lx, top + 0.45, lz, ax ? len : 0.3, 0.5, ax ? 0.3 : len, { col: uc });
      for (let t = -len / 2 + 0.35; t <= len / 2 - 0.35; t += 0.9) lbox(F, um, ax ? lx + t : lx, top + 0.95, ax ? lz : lz + t, ax ? 0.5 : 0.3, 0.5, ax ? 0.3 : 0.5, { col: uc });
    }
    B.detail = false;
  }
  // windows: either side of the door, on the sides, and across every upper storey
  const winY = fy + Math.min(1.5, H1 * 0.5), small = wall === 'rubble' || o.small, ww = small ? 0.55 : 0.8, wh = small ? 0.7 : 0.9, sill = wall === 'logs' || S.patched ? 'planks' : 'stone', winOff = wall === 'logs' ? 0.155 : 0.055;
  B.detail = 'M';
  for (const s of [-1, 1]) { if (o.skipFrontWinSide === s) continue; const p = s * (w / 2 - 1.2); if (Math.abs(p - dx) > dw / 2 + 0.95 && w > 4.8) windowOn(F, r, 'f', w, d, p, winY, { ww, wh, sill, off: winOff, broken: S.patched }); }
  if (o.skipSideWin !== 'l' && o.skipSideWin !== 'both' && r() < 0.8) windowOn(F, r, 'l', w, d, 0, winY, { ww, wh, sill, off: winOff, broken: S.patched });
  if (o.skipSideWin !== 'r' && o.skipSideWin !== 'both' && r() < 0.8) windowOn(F, r, 'r', w, d, 0, winY, { ww, wh, sill, off: winOff, broken: S.patched });
  if (r() < 0.5) windowOn(F, r, 'k', w, d, (r() - 0.5) * (w - 3), winY, { ww, wh, sill, off: winOff, broken: S.patched });
  for (let k = 1; k <= upN; k++) {
    const wy = fy + H1 + (k - 1) * H2 + 1.3, dk = d + J * k, zf = J * k / 2 + dk / 2;
    for (const p of w > 7.5 ? [-w / 3, 0, w / 3] : [-w / 4, w / 4]) {
      if (o.skipUpCenterWin && p === 0) continue;
      if (o.skipFrontWinSide && Math.sign(p) === o.skipFrontWinSide) continue;
      windowOn(F, r, 'f', w, 2 * zf, p, wy, { ww: 0.7, wh: 0.85, sill: 'planks', shut: r() < 0.5 });
    }
  }
  // dormers on the front slope (only when the roof slope actually faces front, i.e. wTop >= dTop!)
  if (S.dormer && r() < S.dormer && shape !== 'hip' && wTop >= dTop - 0.01 && w > 5.5 && roofH > 2.2) for (const p of w > 7.5 ? [-w / 4, w / 4] : [0]) dormer(F, r, p, zTop, top, dTop, roofH, rm, gc, um);
  B.detail = false;
  // smoke: a stone stack on one side (kept clear of climbable upper rooms & stairwells), or a hole in the thatch
  if (o.chimney ?? r() < S.chimney) {
    const cx = (canUp ? -stairSide0 : (r() < 0.5 ? -1 : 1)) * (w / 2 - 0.7), cz = -d / 4;
    const yBase = canUp ? top - 0.15 : fy + H1 - 0.5;
    chimney(F, cx, cz, yBase, top + roofH * (1 - Math.abs(cz - zTop) / (dTop / 2)) + 0.9, wall === 'logs' ? 'rock' : 'stone');
  }
  else if (o.smokeHole ?? rm === 'thatch') { const [x, z] = F.P(0, zTop); W.chimneys.push([x, top + roofH + 0.2, z]); }
  if (enter && !o.noFurnish) furnish(F, w, d, fy, dx, o.kind || 'house', o.loot || 'house', groundStair);
  return { top, roofH, rm, shape, dTop, zTop, H1, H2, upN, wc, uc, wm, um, dx };
}
// a dormer: a little gabled window standing out of the front slope
function dormer(F, r, lx, zTop, top, dTop, roofH, rm, gc, um) {
  const hd = dTop / 2, zf = zTop + hd * 0.55, yb = top + roofH * (1 - (zf - zTop) / hd), dwid = 1.3, dh = 1.1, dd = hd * 0.5;
  lbox(F, um === 'plaster' ? 'plaster' : 'planks', lx, yb + dh / 2 - 0.15, zf - dd / 2, dwid, dh + 0.3, dd, { col: gc, skip: 't' });
  lbox(F, 'timber', lx, yb + dh / 2, zf + 0.02, 0.7, 0.75, 0.04, { col: [0.32, 0.24, 0.17, 1], skip: 'k' });
  lbox(F, 'white', lx, yb + dh / 2, zf + 0.055, 0.55, 0.6, 0.03, { col: DARK, skip: 'k' });
  lbox(F, 'timber', lx, yb + dh / 2, zf + 0.08, 0.045, 0.6, 0.02, { col: [0.32, 0.24, 0.17, 1], skip: 'k' });
  const G = frame(...F.P(lx, zf - dd / 2), F.ry + Math.PI / 2); roof(G, rm, um === 'plaster' ? 'plaster' : 'planks', 0, 0, yb + dh, dd + 0.3, dwid, 0.6, 'gable', { gcol: gc, e: 0.15 });
}

// ---------------- building ----------------
export function building(kind, x, z, ry, y, opts = {}) {
  const r = opts.r || R, K = KINDS[kind] || KINDS.cottage;
  let style = opts.style || 'village'; if (!STYLES[style]) style = 'village';
  const S = STYLES[style], F = frame(x, z, ry);
  const [fw, fd] = opts.w != null && opts.d != null ? [opts.w, opts.d] : footprint(kind, style, r);
  const w = opts.w ?? fw, d = opts.d ?? fd;
  let gy = y, lo = 1e9;
  for (const [a, b] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [0, 0], [0, d / 2], [0, -d / 2], [-w / 2, 0], [w / 2, 0]]) {
    const [px, pz] = F.P(a, b), th = terrainH(px, pz);
    lo = Math.min(lo, th);
    if (y == null) gy = gy == null ? th : Math.max(gy, th);
  }
  if (gy == null) gy = lo;
  const fy = gy + 0.3, loot = opts.loot || lootFor(kind, r), enter = opts.enter != null ? !!opts.enter : r() < K.enter;
  const h = { kind, style, F, x, z, w, d, ry, gy, lo, fy, enter, loot };
  const fn = BUILD[kind] || BUILD.cottage;
  const res = fn(F, r, S, h, opts) || {};
  Object.assign(h, res);
  if (h.enter && h.dx != null) h.path = h.path || [[h.dx, h.d / 2 + 1.2], [h.dx, 0]];   // a way in from outside (local points)
  if (OWN) {
    h.own = OWN;
    onSiteUnload(() => { const i = BUILT.indexOf(h); if (i >= 0) BUILT.splice(i, 1); });
  }
  BUILT.push(h);
  // the map and the planner's occupancy grid
  const mw = h.mw ?? w, md = h.md ?? d;
  const ex = Math.abs((mw / 2 + 1) * F.c) + Math.abs((h.dz ?? md / 2 + 1) * F.s) + 1, ez = Math.abs((mw / 2 + 1) * F.s) + Math.abs((h.dz ?? md / 2 + 1) * F.c) + 1;
  occMark(x - ex, z - ez, x + ex, z + ez);
  W.buildingsDrawn.push({ x, z, w: mw, d: md, ry, c: MAPC[h.rm] || '#6a5a48', kind, style });
  return h;
}

// every building made, for tools and tests (kind, style, frame, door...)
export const BUILT = [];

const BUILD = {
  cottage(F, r, S, h, o) {
    const floors = o.floors ?? (S === STYLES.town ? (r() < 0.5 ? 2 : 1) : r() < 0.18 ? 2 : 1), dx = h.enter ? clamp((r() - 0.5) * (h.w - 3.4), -(h.w / 2 - 1.6), h.w / 2 - 1.6) : 0;
    const hasPorch = r() < S.porch && h.enter && floors === 1;
    const b = body(F, r, S, { ...h, floors, door: [dx, 1.5, 2.25], kind: 'house', jetty: S.jetty && floors > 1, rm: o.roof, shape: o.shape, noDoorstep: hasPorch });
    if (hasPorch) porch(F, r, h.w, h.d, h.fy, dx, S, b.rm);
    if (r() < S.lean) leanTo(F, r, h.w, h.d, h.gy, r() < 0.5 ? -1 : 1, b.H1, S);
    if (S.fence && r() < 0.45 && S !== STYLES.town) fence(F, r, h.w, h.d, h.gy, S.fence, dx);
    // subtle cottage variation: front flower boxes under ground windows and occasional twin cross-gable bay
    if (r() < 0.45 && h.w > 4.8) {
      const winY = h.fy + Math.min(1.5, b.H1 * 0.5);
      B.detail = 'M';
      for (const s of [-1, 1]) { const p = s * (h.w / 2 - 1.2); if (Math.abs(p - dx) > 1.7) flowerBox(F, r, p, winY - 0.54, h.d / 2 + (S.wall === 'logs' ? 0.26 : 0.17), 0.8); }
      B.detail = false;
    }
    if (floors === 1 && !hasPorch && b.shape === 'gable' && h.w >= h.d - 0.01 && h.w >= 6.5 && b.roofH > 1.8 && r() < 0.35) {
      const gx = dx > 0 ? -h.w * 0.25 : h.w * 0.25, gw = 2.2, gd = h.d * 0.48;
      B.detail = 'M';
      lbox(F, b.wm, gx, b.top + 0.32, h.d / 2 - gd / 2, gw, 1.16, gd, { col: b.wc, skip: 't' });
      const G = frame(...F.P(gx, h.d / 2 - gd / 2), F.ry + Math.PI / 2);
      roof(G, b.rm, b.wm, 0, 0, b.top + 0.9, gd + 0.3, gw, 1.05, 'gable', { gcol: b.wc, e: 0.2 });
      windowOn(F, r, 'f', gw, h.d, gx, b.top + 0.48, { ww: 0.55, wh: 0.65, sill: 'planks', shut: false });
      B.detail = false;
    }
    return b;
  },
  hovel(F, r, S, h, o) {
    const P = S.stilts ? S : STYLES.poor, dx = (r() - 0.5) * 0.8;
    const b = body(F, r, { ...P, roofs: S === STYLES.mountain ? ['shingles'] : P.roofs }, { ...h, H1: 2.5, door: [dx, 1.3, 2.05], kind: 'house', chimney: false, pitch: 1.05, rm: o.roof });
    if (r() < 0.7) leanTo(F, r, h.w, h.d, h.gy, r() < 0.5 ? -1 : 1, 2.5, P);
    if (r() < 0.4) fence(F, r, h.w, h.d, h.gy, 'broken', dx);
    return b;
  },
  // a long low hall under one great roof: people at the hearth end, beasts at the other
  longhouse(F, r, S, h, o) {
    const dx = -h.w / 2 + 2.6, shape = o.shape || (r() < 0.6 ? 'hip' : 'halfhip');
    const b = body(F, r, S, { ...h, H1: 2.6, door: [dx, 1.5, 2.2], noFurnish: true, chimney: false, smokeHole: true, skipSideWin: 'r', pitch: 1.3, shape, rm: o.roof || (S.roofs.includes('thatch') ? 'thatch' : S.roofs[0]) });
    const { F: _, w, d, fy } = h;
    if (h.enter) {
      B.detail = true;
      // the hearth down the middle, benches either side, a partition and stalls for the animals
      const hx = -w / 2 + w * 0.32; for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, [px, pz] = F.P(hx + Math.cos(a) * 0.7, Math.sin(a) * 0.5); B.box('rock', px, fy + 0.1, pz, 0.3, 0.2, 0.28, a + F.ry, { col: [0.7, 0.7, 0.68, 1] }); }
      const [fx, fz] = F.P(hx, 0); B.box('emis', fx, fy + 0.08, fz, 0.8, 0.1, 0.5, F.ry, { col: [1, 0.42, 0.1, 1] }); addLight(fx, fy + 0.9, fz, 0xff8a3a, 7, 1.0); addFire(fx, fy, fz, 'hearth');
      lbox(F, 'planks', hx, fy + 0.4, -(d / 2 - 0.9), 3.4, 0.1, 0.5, { col: [0.75, 0.6, 0.45, 0.3] }, true);
      const px = w * 0.14, fb0 = dx + 1.1, fb1 = Math.min(px - 0.4, fb0 + 2.0);   // the front bench keeps clear of the door
      if (fb1 - fb0 > 0.9) lbox(F, 'planks', (fb0 + fb1) / 2, fy + 0.4, d / 2 - 0.9, fb1 - fb0, 0.1, 0.5, { col: [0.75, 0.6, 0.45, 0.3] }, true); lbox(F, 'planks', px, fy + 0.75, -d / 4, 0.12, 1.5, d / 2 - 0.3, { col: [0.65, 0.5, 0.38, 0.3] }, true); lbox(F, 'planks', px, fy + 0.75, d / 2 - 0.9, 0.12, 1.5, 1.0, { col: [0.65, 0.5, 0.38, 0.3] }, true);
      for (let i = 1; i < 3; i++) lbox(F, 'planks', px + i * (w / 2 - px) / 3, fy + 0.6, -d / 2 + 1.2, 0.1, 1.2, 1.9, { col: [0.65, 0.5, 0.38, 0.3] }, true);
      for (let i = 0; i < 3; i++) lbox(F, 'hay', px + 0.9 + i * 1.3, fy + 0.2, -d / 2 + 0.9, 1.1, 0.4, 1.0, { col: [1, 1, 1, 0.3] }, true);
      B.detail = false;
      pBed(F, -w / 2 + 0.8, -d / 2 + 1.2, fy, 0); pChest(F, -w / 2 + 2.2, -d / 2 + 0.5, fy, 0, h.loot); pBarrel(F, -w / 2 + 0.6, d / 2 - 0.6, fy, 'food');
      addContainer(F, w / 2 - 1.0, fy + 0.4, -d / 2 + 0.8, 'sack', 'farm'); lbox(F, 'white', w / 2 - 1.0, fy + 0.35, -d / 2 + 0.8, 0.7, 0.7, 0.5, { col: [0.7, 0.62, 0.48, 0.2] });
      { const [gx, gz] = F.P(hx + 1.6, 0.4); groundLoot(gx, fy, gz, h.loot, 0.6); }
    }
    // the byre door at the far end (clear of log walls)
    B.detail = 'M'; lbox(F, 'planks', w / 2 + (S.wall === 'logs' ? 0.15 : 0.04), fy + 1.0, 0, 0.06, 2.0, 1.8, { col: [0.55, 0.42, 0.3, 1] }); B.detail = false;
    if (r() < 0.6) fence(F, r, w, d, h.gy, S.fence === 'stone' ? 'drystone' : S.fence, dx);
    return b;
  },
};
// a rowing boat, keel along local z
function boat(F, lx, y, lz, len = 3.6, rot = 0) {
  const G = frame(...F.P(lx, lz), F.ry + rot), c = [0.62, 0.48, 0.36, 1];
  lbox(G, 'planks', 0, y + 0.08, 0, 0.7, 0.1, len - 0.6, { col: c });
  for (const s of [-1, 1]) { lbox(G, 'planks', s * 0.42, y + 0.3, -0.15, 0.06, 0.42, len - 1.0, { col: c, rot: 0 }); lbox(G, 'planks', s * 0.24, y + 0.3, len / 2 - 0.42, 0.06, 0.42, 0.62, { col: c, rot: s * 0.55 }); }
  lbox(G, 'planks', 0, y + 0.3, -len / 2 + 0.38, 0.78, 0.42, 0.06, { col: c });
  for (const z of [-0.5, 0.5]) lbox(G, 'planks', 0, y + 0.38, z, 0.78, 0.05, 0.3, { col: shade(c, 0.9) });
  const [x, z] = G.P(0, 0); addCol(x, z, 0.45, len / 2, G.ry, y, y + 0.5);
}
function staddle(F, lx, lz, gy, top) {
  const [x, z] = F.P(lx, lz), bot = Math.min(gy, terrainH(x, z)) - 0.5, h = top - bot;
  B.cyl('stone', x, bot, z, 0.16, h - 0.05, 6, { col: [0.75, 0.74, 0.7, 1], r2: 0.11 }); B.cyl('stone', x, top - 0.16, z, 0.34, 0.12, 8, { col: [0.78, 0.77, 0.72, 1], top: true, bot: true });
  addCol(x, z, 0.2, 0.2, 0, bot, top);
}
// solid low-riser stone steps descending from a raised floor/doorstep edge (local lz, top fy) out along +z down to real terrain
function steps(F, lx, lz, gy, fy, wd = 1.4) {
  const stepD = 0.36;
  let gBot = gy;
  const est = clamp(Math.ceil((fy - gy) / 0.18), 1, 14);
  for (let k = 0; k <= est + 2; k++) {
    const t = terrainH(...F.P(lx, lz + (k + 0.5) * stepD));
    if (fy - t > 3.2) break;
    gBot = Math.min(gBot, t);
  }
  const rise = fy - gBot;
  if (rise <= 0.18) return;
  const n = clamp(Math.ceil(rise / 0.185), 1, 16), sh = rise / n;
  for (let i = 0; i < n; i++) {
    const sz = lz + (i + 0.5) * stepD, sTop = fy - sh * (i + 1);
    const locT = terrainH(...F.P(lx, sz));
    if (sTop < locT - 0.04) break;
    const lowT = Math.min(gBot, locT, terrainH(...F.P(lx - wd / 2, sz)), terrainH(...F.P(lx + wd / 2, sz)));
    const sBot = lowT - 0.65, sH = Math.max(0.22, sTop - sBot);
    lbox(F, 'stone', lx, sBot + sH / 2, sz, wd, sH, stepD, { col: [0.72, 0.71, 0.68, 1] }, true, 'stair');
    const [wx, wz] = F.P(lx, sz);
    addFloor(wx, wz, wd / 2, stepD / 2 + 0.04, F.ry, sTop);
  }
}
// pews and an altar: a chapel inside
function chapelInside(F, w, d, fy, loot) {
  B.detail = true;
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { const z = d / 2 - 2.4 - i * 1.3; lbox(F, 'planks', s * (w / 4 + 0.1), fy + 0.42, z, w / 2 - 1.4, 0.08, 0.4, { col: [0.7, 0.55, 0.42, 0.3] }, true); lbox(F, 'planks', s * (w / 4 + 0.1), fy + 0.75, z - 0.2, w / 2 - 1.4, 0.5, 0.06, { col: [0.62, 0.48, 0.36, 0.3] }); }
  lbox(F, 'stone', 0, fy + 0.5, -d / 2 + 1.1, 1.8, 1.0, 0.8, { col: [0.85, 0.83, 0.78, 0.3] }, true); lbox(F, 'white', 0, fy + 1.02, -d / 2 + 1.1, 1.9, 0.04, 0.9, { col: [0.9, 0.88, 0.82, 0.3] });
  for (const s of [-0.6, 0.6]) { lbox(F, 'white', s, fy + 1.15, -d / 2 + 1.0, 0.06, 0.22, 0.06, { col: [0.95, 0.92, 0.8, 1] }); lbox(F, 'emis', s, fy + 1.3, -d / 2 + 1.0, 0.04, 0.07, 0.04, { col: [1, 0.8, 0.4, 1] }); }
  lbox(F, 'white', 0, fy + 2.4, -d / 2 + 0.33, 0.12, 1.4, 0.06, { col: [0.45, 0.35, 0.22, 1] }); lbox(F, 'white', 0, fy + 2.7, -d / 2 + 0.34, 0.8, 0.12, 0.05, { col: [0.45, 0.35, 0.22, 1] });
  B.detail = false;
  const [lx, lz] = F.P(0, -d / 2 + 1.6); addLight(lx, fy + 1.6, lz, 0xffc070, 5, 0.6);
  addContainer(F, w / 2 - 0.7, fy + 0.4, -d / 2 + 1.0, 'box', 'shrine'); lbox(F, 'planks', w / 2 - 0.7, fy + 0.3, -d / 2 + 1.0, 0.5, 0.6, 0.4, { col: [0.55, 0.42, 0.3, 1] }, true);
  pChest(F, -w / 2 + 0.8, -d / 2 + 1.0, fy, Math.PI / 2, loot);
}
// a turning wheel: its own small mesh, spun every frame (one draw call, like the windmill's sails)
function waterWheel(F, lx, y, lz, rad, spinDir = 1) {
  const bb = new Builder(1e6), c = [0.54, 0.42, 0.30, 1], wet = [0.38, 0.30, 0.22, 1], ir = [0.24, 0.24, 0.26, 1], n = 14;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, a2 = (i + 1) / n * Math.PI * 2, am = (a + a2) * 0.5;
    const x0 = Math.cos(a) * rad, y0 = Math.sin(a) * rad, x1 = Math.cos(a2) * rad, y1 = Math.sin(a2) * rad, L = Math.hypot(x1 - x0, y1 - y0);
    for (const s of [-0.36, 0.36]) {
      // tangent chord along Y: makeRotationX(-am) maps +Y to (0, cos(am), -sin(am)) — exact tangent to (0, sin(am), cos(am))!
      const m = new THREE.Matrix4().makeRotationX(-am); m.setPosition(s, (y0 + y1) / 2, (x0 + x1) / 2);
      bb.geo('planks', new THREE.BoxGeometry(i % 2 ? 0.094 : 0.09, L + 0.05, 0.16), m, c);
      // inner concentric ring at 0.72*rad for medieval spoked bracing
      const mIn = new THREE.Matrix4().makeRotationX(-am); mIn.setPosition(s, (y0 + y1) * 0.36, (x0 + x1) * 0.36);
      bb.geo('timber', new THREE.BoxGeometry(i % 2 ? 0.064 : 0.06, L * 0.74, 0.09), mIn, shade(c, 0.88));
    }
    // broad wet-oak paddle buckets radiating cleanly outward (local Z maps to (0, sin(a), cos(a)) under makeRotationX(-a))
    const m = new THREE.Matrix4().makeRotationX(-a); m.setPosition(0, Math.sin(a) * rad * 0.94, Math.cos(a) * rad * 0.94);
    bb.geo('planks', new THREE.BoxGeometry(0.76, 0.07, 0.46), m, wet);
    if (i % 2 === 0) for (const s of [-0.35, 0.35]) {
      // radial spoke along Y starting outside the hub so spokes never overlap at the axle
      const spR0 = 0.16, spL = Math.max(0.2, rad - spR0 - 0.06), spMid = spR0 + spL * 0.5;
      const m2 = new THREE.Matrix4().makeRotationX(Math.PI / 2 - a); m2.setPosition(s, Math.sin(a) * spMid, Math.cos(a) * spMid);
      bb.geo('timber', new THREE.BoxGeometry(0.075, spL, 0.10), m2, c);
    }
  }
  // iron-banded oak axle hub
  bb.box('timber', 0, 0, 0, 1.15, 0.26, 0.26, 0, { col: shade(c, 0.85) });
  for (const s of [-0.42, 0.42]) bb.box('metal', s, 0, 0, 0.08, 0.30, 0.30, 0, { col: ir });
  const g = new THREE.Group(); bb.build(g); const [x, z] = F.P(lx, lz); g.position.set(x, y, z); g.rotation.y = F.ry;
  ownScene(g, () => g.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); }));
  const spin = new THREE.Group(); g.children.slice().forEach((m) => { g.remove(m); spin.add(m); }); g.add(spin);
  W.dyn.push((dt) => { spin.rotation.x -= dt * 0.52 * spinDir; });
}

Object.assign(BUILD, {
  tavern(F, r, S, h, o) {
    const { w, d, fy, gy } = h;
    h.enter = true;
    // stairs up the side to an open lodgers' door on the 2nd floor
    const G = frame(...F.P(w / 2 + 0.6, d / 2 - 0.3), F.ry + Math.PI / 2);
    const stairY0 = Math.min(gy, terrainH(...F.P(w / 2 + 0.6, d / 2 - 0.3)));
    const L = stairs(G, 0, 0, stairY0, fy + 3.2, 1, 0.9, d - 1.65);
    const sideDoorZ = d / 2 - 0.3 - L;
    const b = body(F, r, S, { ...h, enter: true, floors: 2, H1: 3.2, door: [0, 2, 2.4], kind: 'tavern', loot: 'tavern', jetty: !!S.jetty, chimney: true, skipSideWin: 'r', rm: o.roof, shape: o.shape || (r() < 0.5 ? 'gable' : 'halfhip'), stairSide: -1, sideDoor: { side: 'r', z: sideDoorZ, dw: 1.25, dh: 2.1 } });
    hangSign(F, 1.6, fy + 3.05, d / 2 + (S.jetty ? 0.45 : 0), 'ale'); lantern(F, -1.5, fy + 2.4, d / 2, true);
    B.detail = true;
    for (const s of [-1, 1]) { const bx = s * (w / 2 - 1.6), by = terrainH(...F.P(bx, d / 2 + 1.0)); lbox(F, 'planks', bx, by + 0.45, d / 2 + 1.0, 2.0, 0.08, 0.42, { col: [0.75, 0.6, 0.45, 1] }); for (const e of [-0.8, 0.8]) lbox(F, 'timber', bx + e, by + 0.11, d / 2 + 1.0, 0.1, 0.6, 0.35); const [cx, cz] = F.P(bx, d / 2 + 1.0); addCol(cx, cz, 1.0, 0.2, F.ry, by, by + 0.5); }
    pBarrel(F, w / 2 - 0.5, d / 2 + 0.6, terrainH(...F.P(w / 2 - 0.5, d / 2 + 0.6)), 'tavern', false); pBarrel(F, -w / 2 + 0.5, d / 2 + 0.6, terrainH(...F.P(-w / 2 + 0.5, d / 2 + 0.6)), 'tavern', r() < 0.5);
    // open door leaf inside the upper lodgers' entry
    lbox(F, 'planks', w / 2 - 0.65, fy + 3.2 + 1.05, sideDoorZ - 0.6, 1.1, 2.0, 0.07, { col: [0.55, 0.4, 0.3, 0.2] });
    B.detail = false;
    { const [lx, lz] = F.P(0, 0); addLight(lx, fy + 3.2 + 2.1, lz, 0xffa858, 8.5, 0.5); }
    return { ...b, mw: w + 1.4 };
  },
  // a house on one side, an open smithy under the roof on the other
  forge(F, r, S, h, o) {
    const { w, d, gy } = h, hw = Math.round(w * 0.55 * 2) / 2, sw = w - hw, G = frame(...F.P(-sw / 2, 0), F.ry), fy = gy + 0.3;
    const b = body(G, r, S, { ...h, w: hw, door: [0, 1.5, 2.25], kind: 'house', loot: 'smith', floors: 1, chimney: false, rm: o.roof, shape: 'gable' });
    // the smithy: posts, a lean roof tucked cleanly under the house eaves, a cobbled floor
    const sx0 = w / 2 - sw, sx1 = w / 2, yT = b.top - 0.14, yL = fy + 2.45;
    for (const [lx, lz] of [[sx1 - 0.15, d / 2 - 0.15], [sx1 - 0.15, -d / 2 + 0.15], [sx1 - 0.15, 0]]) lbox(F, 'timber', lx, (fy + yL) / 2, lz, 0.22, yL - fy, 0.22, {}, true);
    const Gs = frame(...F.P(0, 0), F.ry + Math.PI / 2); slope(Gs, b.rm === 'thatch' ? 'shingles' : b.rm, -d / 2 - 0.4, d / 2 + 0.4, sx0 - 0.1, yT, sx1 + 0.45, yL - 0.15);
    lbox(F, 'cobble', (sx0 + sx1) / 2, fy - 0.02, 0, sw - 0.1, 0.04, d - 0.2, { skip: 'b', col: [0.7, 0.7, 0.68, 1] });
    { const pTop = fy - 0.01, pBot = Math.min(gy - 2.3, (h.lo ?? gy) - 1.2), pH = pTop - pBot; lbox(F, 'stone', (sx0 + sx1) / 2 + 0.12, pBot + pH / 2, 0, sw, pH, d + 0.24, { col: [0.75, 0.74, 0.7, 1] }, true); }
    const [fx, fz] = F.P((sx0 + sx1) / 2, 0); addFloor(fx, fz, sw / 2, d / 2, F.ry, fy);
    // the hearth with its hood and stack, bellows, anvil, quench tub, grindstone, a rack of finished work
    const hx = sx0 + 0.9, hz = -d / 2 + 1.1;
    lbox(F, 'stone', hx, fy + 0.45, hz, 1.6, 0.9, 1.4, { col: [0.62, 0.6, 0.58, 1] }, true);
    lbox(F, 'emis', hx, fy + 0.92, hz, 0.9, 0.06, 0.7, { col: [1, 0.36, 0.08, 1] });
    lbox(F, 'stone', hx, fy + 2.0, hz - 0.18, 1.3, 1.2, 1.0, { col: [0.55, 0.53, 0.5, 1] });
    chimney(F, hx, hz - 0.3, fy + 2.6, yT + 1.6);
    { const [lx2, lz2] = F.P(hx, hz + 0.3); addLight(lx2, fy + 1.4, lz2, 0xff7a2a, 9, 1.3); addFire(lx2, fy + 0.9, lz2, 'forge'); }
    B.detail = true;
    lbox(F, 'white', hx + 1.05, fy + 0.6, hz, 0.5, 0.4, 0.8, { col: [0.32, 0.2, 0.12, 1] });
    const ax = sx0 + 1.2, az = 0.6; B.cyl('bark', ...P3(F, ax, fy, az), 0.32, 0.55, 7, { top: true, col: [0.9, 0.8, 0.7, 1] });
    lbox(F, 'white', ax, fy + 0.68, az, 0.62, 0.18, 0.26, { col: [0.22, 0.22, 0.24, 1] }); lbox(F, 'white', ax + 0.39, fy + 0.72, az, 0.16, 0.1, 0.14, { col: [0.22, 0.22, 0.24, 1] });
    { const [cx, cz] = F.P(ax, az); addCol(cx, cz, 0.35, 0.3, F.ry, fy, fy + 0.8); W.inter.push({ x: cx, y: fy + 0.8, z: cz, r: 2.35, kind: 'anvil', label: 'Forge weapon at anvil' }); }
    {
      const tx = sx1 - 0.7, tz = d / 2 - 1.0, tw = 0.8, td = 1.2, th = 0.6, wt = 0.07, tc = [0.6, 0.48, 0.36, 1];
      lbox(F, 'planks', tx, fy + 0.05, tz, tw - wt * 2, 0.1, td - wt * 2, { col: tc });
      for (const s of [-1, 1]) lbox(F, 'planks', tx, fy + th / 2, tz + s * (td / 2 - wt / 2), tw, th, wt, { col: tc });
      for (const s of [-1, 1]) lbox(F, 'planks', tx + s * (tw / 2 - wt / 2), fy + th / 2, tz, wt, th, td - wt * 2, { col: tc });
      lbox(F, 'white', tx, fy + th - 0.07, tz, tw - wt * 2, 0.04, td - wt * 2, { col: [0.06, 0.08, 0.09, 1] });
      const [cx, cz] = F.P(tx, tz); addCol(cx, cz, tw / 2, td / 2, F.ry, fy, fy + th);
    }
    { const [gx, gz] = F.P(sx1 - 0.6, 0.0), m = new THREE.Matrix4().makeRotationY(F.ry).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)); m.setPosition(gx, fy + 0.6, gz); B.geo('stone', new THREE.CylinderGeometry(0.4, 0.4, 0.12, 10), m, [0.8, 0.78, 0.72, 1]); lbox(F, 'timber', sx1 - 0.6, fy + 0.3, 0, 0.5, 0.6, 0.08); }
    B.detail = false;
    lbox(F, 'timber', sx1 - 0.25, fy + 1.0, -1.2, 0.2, 2.0, 1.8, { col: [0.6, 0.5, 0.4, 1] }, true); addContainer(F, sx1 - 0.6, fy + 1.0, -1.2, 'rack', 'smith');
    pCrate(F, sx0 + 0.6, d / 2 - 0.6, fy, 'smith'); groundLoot(...P3(F, ax + 0.2, fy, az + 0.5), 'smith', 0.7);
    hangSign(F, sx0 + 0.4, fy + 2.3, d / 2 - 0.1, 'smith');
    { const [bx, bz] = F.P((sx0 + sx1) * 0.5, d / 2 + 1.15); W.spawns.push({ x: bx, z: bz, y: terrainH(bx, bz), zone: 'blacksmith', next: 0, guaranteed: true }); }
    return { ...b, dx: -sw / 2 };
  },
  towerhouse(F, r, S, h, o) {
    const stone = S === STYLES.forest || S === STYLES.marsh ? 'stone' : 'rubble';
    return body(F, r, { ...S, timber: 0, dormer: 0 }, { ...h, enter: true, floors: o.floors ?? (3 + (r() < 0.4 ? 1 : 0)), H1: 3.0, H2: 2.8, wall: stone, up: stone, small: true, door: [0, 1.3, 2.2], kind: 'barracks', loot: h.loot, shape: 'hip', pitch: 1.1, roofIn: 0.35, rm: o.roof || (S.roofs.includes('slate') ? 'slate' : 'tiles'), chimney: true });
  },
  // an open market arcade on stone pillars, a timbered hall over it, dormers and a bell turret on the roof
  guildhall(F, r, S, h, o) {
    const { w, d, gy } = h, fy = gy + 0.3, H1 = 3.3, H2 = 2.8, upN = 2, T = STYLES.town, rm = o.roof || 'tiles';
    { const pTop = fy - 0.01, pBot = Math.min(gy - 2.3, (h.lo ?? gy) - 1.2), pH = pTop - pBot; lbox(F, 'stone', 0, pBot + pH / 2, 0, w + 0.3, pH, d + 0.3, { col: [0.75, 0.74, 0.7, 1] }, true); }
    lbox(F, 'cobble', 0, fy - 0.02, 0, w, 0.04, d, { skip: 'b', col: [0.72, 0.72, 0.7, 1] }); addFloor(F.x, F.z, w / 2, d / 2, F.ry, fy);
    const nx = Math.max(3, Math.round(w / 3)), nz = Math.max(2, Math.round(d / 3));
    const pH1 = H1 - 0.44, pH2 = H1 - 0.16;
    for (let i = 0; i <= nx; i++) for (const s of [-1, 1]) lbox(F, 'stone', -w / 2 + 0.25 + (w - 0.5) * i / nx, fy + pH1 / 2, s * (d / 2 - 0.25), 0.45, pH1, 0.45, { col: STONE }, true);
    for (let i = 1; i < nz; i++) for (const s of [-1, 1]) lbox(F, 'stone', s * (w / 2 - 0.25), fy + pH2 / 2, -d / 2 + 0.25 + (d - 0.5) * i / nz, 0.45, pH2, 0.45, { col: STONE }, true);
    for (const s of [-1, 1]) lbox(F, 'timber', 0, fy + H1 - 0.3, s * (d / 2 - 0.25), w, 0.28, 0.5, { col: [0.8, 0.75, 0.7, 1] });
    const pc = [...pick(r, T.plaster), 1];
    let top = fy + H1;
    for (let k = 1; k <= upN; k++) {
      const yPrev = k === 1 ? fy : top - H2, dk = d + 0.45 * k, zk = 0.45 * k / 2, dPrev = d + 0.45 * (k - 1), zPrev = 0.45 * (k - 1) / 2;
      const st = innerStairs(F, w, dPrev, zPrev, yPrev, top, k % 2 === 1 ? -1 : 1, k % 2 === 1 ? -1 : 1);
      upperFloor(F, w + 0.1, dk, zk, top, st, 'planks');
      walls(F, { w: w + 0.1, d: dk, zOff: zk, y0: top, H: H2, mat: 'plaster', col: pc, solid: true, skipTop: true });
      lbox(F, 'plaster', 0, top - 0.035, zPrev + dPrev / 2 + 0.225, w + 0.06, 0.06, 0.45, { col: [0.55, 0.46, 0.38, 1] });
      furnishUpstairs(F, r, w, dk, zk, top, st.hole, 'guild', 'market');
      B.detail = 'M'; framing(F, w + 0.1, dk, top, H2, zk + dk / 2, 0, 0, false, [1, 1, 1, 1], null, zk, k === upN ? 0.14 : 0);
      for (let x = -w / 2 + 0.3; x <= w / 2 - 0.2; x += 0.7) lbox(F, 'timber', x, top - 0.06, zk + dk / 2 - 0.22, 0.14, 0.14, 0.57, { col: [0.8, 0.75, 0.7, 1] });
      for (const p of [-w / 3, 0, w / 3]) windowOn(F, r, 'f', w, 2 * (zk + dk / 2), p, top + 1.35, { ww: 0.9, wh: 1.0, sill: 'planks', shut: false });
      B.detail = false; top += H2;
    }
    lbox(F, 'planks', 0, top - 0.06, 0.45, w - 0.46, 0.08, d + 0.9 - 0.56, { fcol: { b: [0.7, 0.62, 0.52, 0.16] }, col: [0.6, 0.5, 0.4, 1] });
    lbox(F, 'stone', 0, top + 1, 0.45, w + 0.1, 2, d + 0.9, { skip: 'tbfklr' }, true, 'ceil');
    { const ir = { x: F.x, z: F.z, hx: w / 2, hz: (d + 0.9) / 2, c: Math.cos(F.ry), s: Math.sin(F.ry), y1: top }; ir.ex = Math.abs(ir.hx * ir.c) + Math.abs(ir.hz * ir.s); ir.ez = Math.abs(ir.hx * ir.s) + Math.abs(ir.hz * ir.c); W.indoor.push(ir); }
    const dTop = d + 0.9, roofH = Math.min(dTop * 0.5 * 1.05, 4.6);
    roof(F, rm, 'plaster', 0, 0.45, top, w + 0.1, dTop, roofH, 'gable', { gcol: pc });
    B.detail = 'M'; for (const p of [-w / 3, 0, w / 3]) dormer(F, r, p, 0.45, top, dTop, roofH, rm, pc, 'plaster');
    // the bell turret
    const tb = top + roofH - 0.6; lbox(F, 'planks', 0, tb + 0.9, 0.45, 1.2, 1.8, 1.2, { col: [0.6, 0.48, 0.36, 1] }); lbox(F, 'white', 0, tb + 1.1, 0.45, 1.24, 0.6, 0.5, { col: DARK }); lbox(F, 'white', 0, tb + 1.1, 0.45, 0.5, 0.6, 1.24, { col: DARK });
    { const [tx, tz] = F.P(0, 0.45); B.cone(rm, tx, tb + 1.7, tz, 1.05, 2.3, 4, { col: ROOFC[rm], rot: F.ry }); W.bells.push([tx, tz]); }
    B.detail = false;
    // market tables under the arcade (kept clear of the left-side stairs)
    pTable(F, 0.3, 0, fy, 0, 'market'); pTable(F, w / 4 + 0.6, 0, fy, 0, 'market'); pChest(F, 0.6, -d / 2 + 1.1, fy, 0, 'market');
    B.detail = true; for (let i = 0; i < 3; i++) pCrate(F, 0.4 + i * 0.9, -d / 2 + 1.0, fy, 'market', i === 0); B.detail = false;
    const [lx, lz] = F.P(0, 0); addLight(lx, fy + H1 - 0.5, lz, 0xffb060, 8, 0.5); addLight(lx, fy + H1 + H2 - 0.5, lz, 0xffb060, 9, 0.55);
    return { top, roofH, rm, enter: true };
  },
  granary(F, r, S, h, o) {
    const { w, d, gy } = h, fy = gy + 1.0;
    for (const lx of [-w / 2 + 0.4, 0, w / 2 - 0.4]) for (const lz of [-d / 2 + 0.4, d / 2 - 0.4]) staddle(F, lx, lz, gy, fy - 0.12);
    const wall = S.wall === 'rubble' || S.wall === 'plaster' ? 'planks' : S.wall;
    const b = body(F, r, { ...S, timber: 0, dormer: 0 }, { ...h, fy, enter: true, H1: 2.4, wall, up: wall, door: [0, 1.2, 1.9], noFurnish: true, noPlinth: true, noDoorstep: true, chimney: false, smokeHole: false, rm: o.roof, shape: o.shape || pick(r, ['gable', 'hip']) });
    lbox(F, 'planks', 0, fy - 0.1, 0, w + 0.1, 0.16, d + 0.1, { col: [0.6, 0.5, 0.4, 1] });
    { const [tx, tz] = F.P(0, d / 2); addFloor(tx, tz, 0.65, 0.2, F.ry, fy); }
    steps(F, 0, d / 2 + 0.05, Math.min(gy, terrainH(...F.P(0, d / 2 + 0.5))), fy, 1.3);
    B.detail = true; for (let i = 0; i < 4; i++) { const [sx, sz] = F.P(-w / 2 + 0.9 + i * 1.2, -d / 2 + 0.8); B.box('white', sx, fy + 0.4, sz, 0.7, 0.8, 0.55, r(), { col: [0.72, 0.64, 0.5, 0.2] }); } B.detail = false;
    addContainer(F, w / 2 - 0.8, fy + 0.4, -d / 2 + 0.8, 'sack', h.loot); pCrate(F, -w / 2 + 0.7, d / 2 - 0.9, fy, 'food'); pBarrel(F, w / 2 - 0.6, d / 2 - 0.9, fy, 'food', r() < 0.5);
    return b;
  },
  millhouse(F, r, S, h, o) {
    const { w, d, gy, fy } = h, wall = S.wall === 'plaster' ? 'rubble' : S.wall;
    const b = body(F, r, { ...S, timber: 0.4 }, { ...h, enter: true, floors: o.floors ?? (r() < 0.5 ? 2 : 1), wall, door: [-w / 2 + 1.6, 1.5, 2.25], noFurnish: true, upKind: 'mill', stairSide: -1, chimney: false, smokeHole: false, rm: o.roof, shape: 'gable' });
    // an overshot wheel on the end wall, fed by a trough on trestles from behind
    const rad = 2.1, wx = w / 2 + 0.5, wy = gy + rad + 0.1;
    waterWheel(F, wx, wy, 0, rad);
    lbox(F, 'timber', w / 2 + 0.25, wy, 0, 0.5, 0.25, 0.25);
    lbox(F, 'stone', wx, gy + 0.2, 0, 1.2, 0.8, rad * 2 + 0.8, { col: [0.7, 0.7, 0.66, 1] }, true); lbox(F, 'white', wx, gy + 0.62, 0, 0.9, 0.04, rad * 2 + 0.5, { col: [0.08, 0.11, 0.12, 1], skip: 'b' });
    {
      const ty = wy + rad + 0.15, tz = -rad - 1.8, tLen = 3.8, tw = 0.6, th = 0.3, bt = 0.07, tc = [0.6, 0.48, 0.36, 1];
      lbox(F, 'planks', wx, ty + bt / 2, tz, tw, bt, tLen, { col: tc });
      for (const s of [-1, 1]) lbox(F, 'planks', wx + s * (tw / 2 - bt / 2), ty + bt + (th - bt) / 2, tz, bt, th - bt, tLen, { col: tc });
      lbox(F, 'white', wx, ty + bt + 0.06, tz, tw - bt * 2, 0.08, tLen - 0.04, { col: [0.18, 0.26, 0.3, 1] });
    }
    for (const z of [-rad - 0.4, -rad - 3.4]) for (const s of [-0.25, 0.25]) lbox(F, 'timber', wx + s, (gy + wy + rad + 0.15) / 2, z, 0.14, wy + rad + 0.15 - gy, 0.14, {}, true);
    // millstones, the hopper and sacks inside
    if (b && h.enter) {
      B.detail = true; const [mx, mz] = F.P(w / 4, -0.6);
      B.cyl('stone', mx, fy, mz, 0.75, 0.35, 12, { top: true, col: [0.82, 0.8, 0.75, 1] }); B.cyl('stone', mx, fy + 0.36, mz, 0.72, 0.25, 12, { top: true, col: [0.75, 0.73, 0.68, 1] });
      lbox(F, 'planks', w / 4, fy + 1.1, -0.6, 0.7, 0.6, 0.7, { col: [0.65, 0.5, 0.38, 1] });
      addCol(mx, mz, 0.75, 0.75, 0, fy, fy + 0.6);
      for (let i = 0; i < 3; i++) { const [sx, sz] = F.P(-w / 2 + 0.8 + i * 0.8, -d / 2 + 0.7); B.box('white', sx, fy + 0.4, sz, 0.65, 0.8, 0.5, r(), { col: [0.85, 0.82, 0.74, 0.2] }); }
      B.detail = false;
      addContainer(F, -w / 2 + 1.6, fy + 0.4, -d / 2 + 0.7, 'sack', 'food'); pCrate(F, w / 2 - 0.8, d / 2 - 0.8, fy, 'farm'); pBarrel(F, -w / 2 + 0.6, 0.6, fy, 'food');
    }
    return { ...b, mw: w + 2 };
  },
  // standalone riverside watermill: stone lower wheelhouse + timber-framed upper loft, giant undershot wheel dipping straight into the river!
  watermill(F, r, S, h, o) {
    const { w, d, gy, fy } = h, spinDir = o.spinDir || 1;
    const upMat = S.up === 'stone' || S.up === 'rubble' ? 'planks' : 'plaster';
    const b = body(F, r, { ...S, timber: Math.max(0.65, S.timber || 0), plinth: 'stone' }, {
      ...h, enter: true, floors: 2, H1: 3.0, H2: 2.55, wall: 'rubble', up: upMat, jetty: true,
      door: [-1.1, 1.5, 2.25], noFurnish: true, upKind: 'mill', stairSide: -1, skipSideWin: 'r',
      chimney: true, smokeHole: false, rm: o.roof || pick(r, ['shingles', 'tiles', 'thatch']), shape: 'gable',
    });
    // Undershot river waterwheel on the +X (river-facing) wall, lower paddles dipping ~48 cm into WATER = 0
    const rad = 2.25, wx = w / 2 + 0.72, wy = clamp(WATER + rad - 0.48, fy - 0.35, fy + 0.95);
    waterWheel(F, wx, wy, 0, rad, spinDir);
    // Heavy oak axle spanning from the stone wheelhouse wall into an outer stone bearing pier rooted deep in the riverbed
    lbox(F, 'timber', w / 2 + 0.42, wy, 0, 1.15, 0.24, 0.24, { col: [0.46, 0.35, 0.25, 1] });
    const pierX = wx + 0.68, pierBot = WATER - 3.2, pierTop = wy + 0.36;
    lbox(F, 'stone', pierX, (pierBot + pierTop) / 2, 0, 0.62, pierTop - pierBot, 1.18, { col: [0.64, 0.63, 0.60, 1] }, true);
    lbox(F, 'timber', pierX, wy + 0.16, 0, 0.68, 0.22, 0.56, { col: [0.44, 0.34, 0.24, 1] });
    // Timber splash-hood & sluice-gate frame along the upstream river channel
    lbox(F, 'planks', w / 2 + 0.32, wy + rad + 0.25, 0, 0.95, 0.12, rad * 1.35, { col: [0.54, 0.42, 0.30, 1] });
    const slZ = -spinDir * (rad + 0.55);
    for (const sx of [w / 2 + 0.18, pierX]) {
      const sBot = WATER - 2.6, sTop = wy + 1.55;
      lbox(F, 'timber', sx, (sBot + sTop) / 2, slZ, 0.16, sTop - sBot, 0.16, { col: [0.46, 0.36, 0.26, 1] }, true);
    }
    lbox(F, 'timber', (w / 2 + 0.18 + pierX) / 2, wy + 1.48, slZ, pierX - w / 2, 0.16, 0.18, { col: [0.46, 0.36, 0.26, 1] });
    lbox(F, 'planks', (w / 2 + 0.18 + pierX) / 2, WATER + 0.28, slZ, pierX - w / 2 - 0.18, 0.85, 0.10, { col: [0.42, 0.32, 0.22, 1] });
    // Warm wall lantern by the dry riverbank doorway
    const [lxL, lzL] = F.P(-1.1 + 1.1, d / 2 + 0.22);
    lbox(F, 'timber', -1.1 + 1.1, fy + 2.25, d / 2 + 0.16, 0.08, 0.08, 0.32, { col: [0.38, 0.28, 0.20, 1] });
    lbox(F, 'emis', -1.1 + 1.1, fy + 2.08, d / 2 + 0.28, 0.16, 0.22, 0.16, { col: [1.0, 0.72, 0.30, 1.4] });
    addLight(lxL, fy + 2.1, lzL, 0xffaa48, 8.5, 0.7);
    // Enterable mill ground floor: twin heavy millstones, vertical timber drive shaft & gear, hopper, flour sacks & loot!
    if (b && h.enter) {
      B.detail = true;
      const [mx, mz] = F.P(w / 4 - 0.15, -0.3);
      B.cyl('stone', mx, fy, mz, 0.84, 0.38, 12, { top: true, col: [0.80, 0.78, 0.73, 1] });
      B.cyl('stone', mx, fy + 0.39, mz, 0.78, 0.28, 12, { top: true, col: [0.72, 0.70, 0.65, 1] });
      B.cyl('timber', mx, fy + 0.66, mz, 0.14, 2.35, 8, { col: [0.54, 0.42, 0.30, 1] });
      B.cyl('timber', mx, fy + 2.45, mz, 0.56, 0.18, 10, { top: true, bot: true, col: [0.48, 0.36, 0.26, 1] });
      lbox(F, 'planks', w / 4 - 0.15, fy + 1.18, -0.3, 0.76, 0.62, 0.76, { col: [0.64, 0.50, 0.36, 1] });
      addCol(mx, mz, 0.85, 0.85, 0, fy, fy + 1.5);
      for (let i = 0; i < 4; i++) {
        const [sx, sz] = F.P(-w / 2 + 0.75 + i * 0.78, -d / 2 + 0.72);
        B.box('white', sx, fy + 0.42, sz, 0.62, 0.82, 0.48, r() * 0.6, { col: [0.84, 0.80, 0.70, 0.22] });
      }
      B.detail = false;
      addContainer(F, -w / 2 + 1.5, fy + 0.4, -d / 2 + 0.75, 'sack', 'food');
      pCrate(F, w / 2 - 0.85, d / 2 - 0.85, fy, 'farm');
      pBarrel(F, w / 2 - 0.85, -d / 2 + 0.85, fy, 'food', true);
    }
    return { ...b, mw: w + 3.2 };
  },
  chapel(F, r, S, h, o) {
    const { w, d, fy } = h, rm = o.roof || (S.roofs.includes('slate') ? 'slate' : S.roofs.includes('thatch') && r() < 0.4 ? 'thatch' : 'tiles');
    const b = body(F, r, { ...S, timber: 0, dormer: 0, porch: 0, patched: false }, { ...h, enter: true, H1: 4.2, wall: 'stone', door: [0, 1.6, 2.6], noFurnish: true, chimney: false, smokeHole: false, shape: 'gable', rm, pitch: 1.25, small: true });
    // a bell-cote on the front gable, buttresses, a cross
    const gyTop = fy + 4.2 + b.roofH;
    B.detail = 'M';
    lbox(F, 'stone', 0, gyTop + 0.55, d / 2 - 0.2, 1.1, 1.5, 0.5, { col: STONE }); lbox(F, 'white', 0, gyTop + 0.65, d / 2 - 0.2, 0.55, 0.75, 0.52, { col: DARK });
    { const [bx, bz] = F.P(0, d / 2 - 0.2); B.cone('stone', bx, gyTop + 1.22, bz, 0.9, 0.78, 4, { col: STONE, rot: F.ry }); B.cone('white', bx, gyTop + 0.45, bz, 0.22, 0.32, 7, { col: [0.35, 0.3, 0.22, 1] }); W.bells.push([bx, bz]); }
    for (const s of [-1, 1]) for (const z of [-d / 4, d / 4 - 0.6]) lbox(F, 'stone', s * (w / 2 + 0.25), fy + 1.4, z, 0.5, 2.8, 0.7, { col: STONE }, true);   // buttresses are solid
    for (const s of [-1, 1]) for (const z of [-d / 2 + 2.2, 0, d / 2 - 2.6]) windowOn(F, r, s < 0 ? 'l' : 'r', w, d, s < 0 ? z : -z, fy + 2.3, { ww: 0.45, wh: 1.5, shut: false });
    lbox(F, 'white', 0, fy + 3.6, d / 2 + 0.04, 0.8, 0.8, 0.04, { col: DARK });
    B.detail = false;
    if (h.enter) chapelInside(F, w, d, fy, 'church');
    return b;
  },
  // a timber church of the woods: dark boards, a steep shingled roof over a skirt roof, a slender spire
  woodchapel(F, r, S, h, o) {
    const { w, d, fy, gy } = h, H1 = 3.6;
    const b = body(F, r, { ...STYLES.forest, plinth: 'stone' }, { ...h, enter: true, H1, wall: 'planks', door: [0, 1.5, 2.4], noFurnish: true, chimney: false, smokeHole: false, shape: 'gable', rm: 'shingles', pitch: 1.6, small: true });
    B.detail = 'M';
    for (const s of [-1, 1]) { const G = frame(...F.P(0, 0), F.ry - s * Math.PI / 2); slope(G, 'shingles', -d / 2 - 0.3, d / 2 + 0.3, w / 2, fy + H1 * 0.62, w / 2 + 1.0, fy + H1 * 0.62 - 0.7); }
    for (const s of [-1, 1]) for (const z of [-d / 2 + 2, d / 2 - 2.5]) windowOn(F, r, s < 0 ? 'l' : 'r', w, d, s < 0 ? z : -z, fy + 2.6, { ww: 0.35, wh: 0.9, shut: false, sill: 'planks' });
    const st = fy + H1 + b.roofH, [sx, sz] = F.P(0, d / 2 - 1.2);
    lbox(F, 'planks', 0, st + 0.6, d / 2 - 1.2, 1.1, 1.8, 1.1, { col: [0.5, 0.38, 0.28, 1] }); lbox(F, 'white', 0, st + 0.9, d / 2 - 1.2, 1.14, 0.5, 0.4, { col: DARK });
    B.cone('shingles', sx, st + 1.4, sz, 0.95, 3.3, 4, { col: ROOFC.shingles, rot: F.ry }); W.bells.push([sx, sz]);
    B.detail = false;
    if (h.enter) chapelInside(F, w, d, fy, 'church');
    return b;
  },
  timbered(F, r, S, h, o) {
    const T = STYLES.town, floors = o.floors ?? (r() < 0.35 ? 3 : 2), dx = h.enter ? clamp((r() - 0.5) * (h.w - 3.4), -(h.w / 2 - 1.6), h.w / 2 - 1.6) : 0;
    return body(F, r, { ...T, roofs: S.roofs.includes('thatch') && S !== T ? ['thatch', 'tiles'] : T.roofs }, { ...h, floors, jetty: true, door: [dx, 1.5, 2.25], kind: 'house', rm: o.roof, shape: o.shape, wall: r() < 0.25 ? 'stone' : 'plaster' });
  },
  // marsh folk build up on piles, with a deck at the front and steps down to the mud
  stilthouse(F, r, S, h, o) {
    const dk = 2.2, { w } = h, d = h.d - dk, Mh = STYLES.marsh; h.d = d;
    let lo = 1e9, hi = -1e9; for (const [a, b] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2 + dk], [-w / 2, d / 2 + dk], [0, 0]]) { const [px, pz] = F.P(a, b), t = terrainH(px, pz); lo = Math.min(lo, t); hi = Math.max(hi, t); }
    const fy = Math.max(hi + 1.3, WATER + 1.4), gy = lo;
    for (const lx of [-w / 2 + 0.2, 0, w / 2 - 0.2]) for (const lz of [-d / 2 + 0.2, d / 2 - 0.2, d / 2 + dk - 0.15]) { const [px, pz] = F.P(lx, lz), t = terrainH(px, pz), sTop = fy - 0.18; lbox(F, 'timber', lx, (t - 0.6 + sTop) / 2, lz, 0.2, sTop - t + 0.6, 0.2, { col: [0.75, 0.7, 0.65, 1] }, true); }
    for (const s of [-1, 1]) { const [ax, az] = [s * (w / 2 - 0.2), -d / 2 + 0.2], ta = terrainH(...F.P(ax, az)); rodL(F, 'timber', [ax, ta + 0.2, az], [ax, fy - 0.3, d / 2 - 0.2], 0.06, [0.8, 0.75, 0.7, 1]); }
    lbox(F, 'planks', 0, fy - 0.12, -0.05, w + 0.2, 0.2, d + 0.1, { col: [0.6, 0.5, 0.4, 1] });
    const b = body(F, r, { ...Mh, roofs: S.roofs.includes('thatch') ? ['thatch'] : S.roofs }, { ...h, gy, fy, stilts: true, enter: true, H1: 2.7, door: [0, 1.4, 2.15], kind: 'house', loot: h.loot, rm: o.roof, shape: o.shape, chimney: false });
    // the deck, its rail (open straight in front of the door for the stairs!) and the steps down
    const railZ = d / 2 + dk - 0.04, sx = 0, stairW = 1.36, gapHalf = stairW * 0.5 + 0.08;
    lbox(F, 'planks', 0, fy - 0.1, d / 2 + dk / 2, w + 0.2, 0.16, dk, { col: [0.65, 0.54, 0.42, 1] });
    // Overlap interior floor (-0.25m inward) and top stair tread (+0.08m outward) so there is zero fall-through seam at the doorway
    { const [px, pz] = F.P(0, d / 2 + dk / 2 - 0.08); addFloor(px, pz, w / 2 + 0.1, dk / 2 + 0.18, F.ry, fy); }
    B.detail = 'M';
    // Side deck railings (-X and +X), butted cleanly against the front corner posts
    const srLen = (railZ - 0.045) - d / 2, srZ = d / 2 + srLen / 2;
    for (const s of [-1, 1]) {
      lbox(F, 'timber', s * (w / 2 + 0.05), fy + 0.52, srZ, 0.08, 0.08, srLen, {}, false);
      lbox(F, 'timber', s * (w / 2 + 0.05), fy + 0.26, srZ, 0.06, 0.06, srLen, {}, false);
      const [cx, cz] = F.P(s * (w / 2 + 0.05), d / 2 + dk / 2);
      addCol(cx, cz, 0.06, dk / 2, F.ry, fy, fy + 0.9);
      for (const z of [d / 2 + 0.6, railZ]) lbox(F, 'timber', s * (w / 2 + 0.05), fy + 0.3, z, 0.09, 0.62, 0.09);
    }
    // Front deck railings flanking the central stair opening [-gapHalf, +gapHalf], butted cleanly between posts
    for (const s of [-1, 1]) {
      const xIn = s * gapHalf, xOut = s * (w / 2 + 0.05), segLen = Math.abs(xOut - xIn), segMid = (xIn + xOut) * 0.5;
      if (segLen > 0.2) {
        const rx0 = xIn + s * 0.045, rx1 = xOut - s * 0.045, rLen = Math.abs(rx1 - rx0), rMid = (rx0 + rx1) * 0.5;
        if (rLen > 0.05) {
          lbox(F, 'timber', rMid, fy + 0.52, railZ, rLen, 0.08, 0.08);
          lbox(F, 'timber', rMid, fy + 0.26, railZ, rLen, 0.06, 0.06);
        }
        lbox(F, 'timber', xIn, fy + 0.31, railZ, 0.09, 0.64, 0.09);
        const [rx2, rz2] = F.P(segMid, railZ);
        addCol(rx2, rz2, segLen * 0.5, 0.06, F.ry, fy, fy + 0.9);
      }
    }
    // nets drying on poles neatly centered on the right front railing section
    if (r() < 0.8) {
      const nx = (gapHalf + w / 2) * 0.5, nh = Math.min(0.85, (w / 2 - gapHalf) * 0.42);
      for (const s of [-nh, nh]) lbox(F, 'timber', nx + s, fy + 0.9, railZ - 0.06, 0.07, 1.8, 0.07);
      B.quad('cloth', P3(F, nx - nh, fy + 0.5, railZ - 0.04), P3(F, nx + nh, fy + 0.5, railZ - 0.04), P3(F, nx + nh, fy + 1.7, railZ - 0.04), P3(F, nx - nh, fy + 1.7, railZ - 0.04), [0, 0], [2, 1.5], null, [0.55, 0.5, 0.4, 1]);
    }
    B.detail = false;
    const ns = stepsDown(F, sx, d / 2 + dk, fy, gy, stairW);
    if (r() < 0.6) { const bz = d / 2 + dk + 2.6, [bx2, bz2] = F.P(w / 4 + 0.3, bz); boat(F, w / 4 + 0.3, terrainH(bx2, bz2) - 0.05, bz, 3.4, 1.2 + r()); }
    return { ...b, gy, fy, d: d + dk, dz: d / 2 + dk + 2, md: d + dk, path: [[sx, d / 2 + dk + ns * 0.32 + 0.6], [sx, d / 2 + dk - 0.5], [0, d / 2 + 0.8], [0, -0.5]] };
  },
  boathouse(F, r, S, h, o) {
    const { w, d } = h;
    let lo = 1e9, hi = -1e9; for (const [a, b] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) { const [px, pz] = F.P(a, b), t = terrainH(px, pz); lo = Math.min(lo, t); hi = Math.max(hi, t); }
    const fy = Math.max(hi + 0.25, WATER + 0.6), H = 3.0, rm = o.roof || pick(r, S.roofs), wc = jit(r, [0.6, 0.5, 0.4, 1]);
    for (const lx of [-w / 2 + 0.15, w / 2 - 0.15]) for (let lz = -d / 2 + 0.15; lz <= d / 2; lz += (d - 0.3) / 3) { const [px, pz] = F.P(lx, lz), t = terrainH(px, pz), sTop = fy - 0.16; lbox(F, 'timber', lx, (t - 0.6 + sTop) / 2, lz, 0.22, sTop - t + 0.6, 0.22, { col: [0.7, 0.66, 0.6, 1] }, true); }
    walls(F, { w, d, y0: fy, H, t: 0.2, mat: 'planks', col: wc, front: false, backDoor: { x: 0, dw: 1.45, dh: 2.2 }, skipTop: true });
    // walkways down both sides of the slip (butted cleanly against the rear walkway), the slip itself, a boat in it
    for (const s of [-1, 1]) { lbox(F, 'planks', s * (w / 2 - 0.75), fy - 0.08, 0.6, 1.1, 0.16, d - 1.4, { col: [0.65, 0.54, 0.42, 1] }); const [px, pz] = F.P(s * (w / 2 - 0.75), 0.6); addFloor(px, pz, 0.55, (d - 1.4) / 2, F.ry, fy); }
    lbox(F, 'planks', 0, fy - 0.08, -d / 2 + 0.7, w - 0.4, 0.16, 1.2, { col: [0.65, 0.54, 0.42, 1] }); { const [px, pz] = F.P(0, -d / 2 + 0.7); addFloor(px, pz, w / 2 - 0.2, 0.6, F.ry, fy); }
    // open door leaf inside the landward (-z) entrance, plus solid doorstep & landward steps down onto dry ground
    B.detail = true;
    lbox(F, 'planks', -0.68, fy + 1.08, -d / 2 + 0.74, 0.07, 2.15, 1.05, { col: [0.62, 0.48, 0.36, 0.2] });
    B.detail = false;
    const Fb = frame(F.x, F.z, F.ry + Math.PI);
    const bdt0 = terrainH(...Fb.P(0, d / 2 + 0.35)), bdt1 = terrainH(...Fb.P(0, d / 2 + 0.85)), bdt = Math.min(bdt0, bdt1);
    const dsTop = fy - 0.01, dsBot = Math.min(bdt, dsTop - 0.4) - 0.6, dsH = dsTop - dsBot;
    lbox(Fb, 'planks', 0, dsBot + dsH / 2, d / 2 + 0.35, 1.8, dsH, 0.70, { col: [0.65, 0.54, 0.42, 1] }, true, 'stair');
    { const [tx, tz] = Fb.P(0, d / 2 + 0.3); addFloor(tx, tz, 0.9, 0.5, Fb.ry, dsTop); }
    const ns = dsTop - bdt > 0.22 ? stepsDown(Fb, 0, d / 2 + 0.7, dsTop, bdt, 1.45) : 0;
    const slipY = Math.max(lo + 0.05, Math.min(WATER - 0.05, fy - 0.6));
    lbox(F, 'white', 0, slipY, 0.6, w - 2.5, 0.04, d - 1.6, { col: slipY < WATER ? [0.1, 0.15, 0.17, 1] : [0.3, 0.24, 0.18, 1] });
    boat(F, 0, slipY + 0.02, 0.8, Math.min(3.8, d - 2.4));
    roof(F, rm, 'planks', 0, 0, fy + H, w, d, Math.min(w * 0.5, 2.8), 'gable', { gcol: wc, e: 0.4 });
    lbox(F, 'stone', 0, fy + H + 1, 0, w, 2, d, { skip: 'tbfklr' }, true, 'ceil');
    B.detail = 'M';
    B.quad('cloth', P3(F, -w / 2 + 0.25, fy + 0.8, -d / 4), P3(F, -w / 2 + 0.25, fy + 0.8, d / 4), P3(F, -w / 2 + 0.25, fy + 2.4, d / 4), P3(F, -w / 2 + 0.25, fy + 2.4, -d / 4), [0, 0], [2, 1.5], [1, 0, 0], [0.55, 0.5, 0.4, 1]);
    for (let i = 0; i < 3; i++) lbox(F, 'timber', w / 2 - 0.3, fy + 1.4, -d / 4 + i * 0.6, 0.06, 2.2, 0.06, { rot: 0.1 });
    B.detail = false;
    addContainer(F, w / 2 - 0.7, fy + 0.4, -d / 2 + 0.7, 'crate', h.loot); lbox(F, 'planks', w / 2 - 0.7, fy + 0.36, -d / 2 + 0.7, 0.75, 0.72, 0.75, { col: [0.95, 0.85, 0.7, 1] }, true);
    pBarrel(F, -w / 2 + 0.7, -d / 2 + 0.7, fy, 'food', r() < 0.5);
    const ir = { x: F.x, z: F.z, hx: w / 2, hz: d / 2, c: Math.cos(F.ry), s: Math.sin(F.ry), y1: fy + H }; ir.ex = Math.abs(ir.hx * ir.c) + Math.abs(ir.hz * ir.s); ir.ez = Math.abs(ir.hx * ir.s) + Math.abs(ir.hz * ir.c); W.indoor.push(ir);
    return { gy: lo, fy, top: fy + H, roofH: 2.8, rm, dz: d / 2 + 1.8, path: [[0, -d / 2 - 1.2 - ns * 0.34], [0, -d / 2 - 0.35], [0, -d / 2 + 0.7]] };
  },
  // bakehouse with a domed exterior bread oven on the -x side, warm street bread stall, and baker's quarters above
  bakery(F, r, S, h, o) {
    const { w, d, gy, fy } = h, floors = o.floors ?? (r() < 0.55 ? 2 : 1), dx = -0.7;
    const BS = { ...S, timber: Math.max(S.timber, 0.75), dormer: 0 };
    const b = body(F, r, BS, { ...h, enter: true, floors, H1: 3.05, H2: 2.6, wall: S === STYLES.forest ? 'planks' : 'plaster', up: 'plaster', jetty: !!S.jetty && floors > 1, door: [dx, 1.5, 2.25], noFurnish: true, upKind: 'bakery', loot: 'food', stairSide: 1, chimney: false, smokeHole: false, skipSideWin: 'l', rm: o.roof, shape: o.shape || 'gable' });
    // exterior domed brick/stone bread oven on the -x side
    const ox = -w / 2 - 0.85, oz = -0.35, baseTop = fy + 0.85, oBot = Math.min(gy - 1.0, (h.lo ?? gy) - 1.2, terrainH(...F.P(ox, oz)) - 0.8), baseH = baseTop - oBot;
    lbox(F, 'stone', ox, oBot + baseH / 2, oz, 1.75, baseH, 2.1, { col: [0.74, 0.72, 0.68, 1], uvs: 2 }, true);
    const [ovx, ovz] = F.P(ox, oz), brickC = [0.82, 0.58, 0.46, 1];
    B.cyl('brick', ovx, baseTop, ovz, 0.84, 0.58, 10, { col: brickC, r2: 0.76 });
    B.cyl('brick', ovx, baseTop + 0.56, ovz, 0.76, 0.42, 10, { col: shade(brickC, 0.94), r2: 0.5 });
    B.cyl('brick', ovx, baseTop + 0.96, ovz, 0.5, 0.24, 10, { col: shade(brickC, 0.88), r2: 0.16, top: true });
    addCol(ovx, ovz, 0.88, 0.95, F.ry, baseTop, baseTop + 1.25);
    // vaulted flue rising into tall chimney
    lbox(F, 'brick', -w / 2 - 0.47, baseTop + 0.95, oz, 0.88, 0.85, 0.9, { col: shade(brickC, 0.9) });
    chimney(F, -w / 2 - 0.42, oz, baseTop + 1.3, b.top + b.roofH * 0.65 + 1.25, 'stone', [0.74, 0.7, 0.66, 1]);
    // glowing oven mouth facing +z
    B.detail = 'M';
    lbox(F, 'brick', ox, baseTop + 0.36, oz + 0.82, 0.82, 0.62, 0.24, { col: shade(brickC, 0.82) });
    lbox(F, 'white', ox, baseTop + 0.28, oz + 0.88, 0.52, 0.42, 0.14, { col: DARK });
    lbox(F, 'emis', ox, baseTop + 0.12, oz + 0.9, 0.44, 0.12, 0.22, { col: [1, 0.44, 0.1, 1] });
    { const [ex, ez] = F.P(ox, oz + 1.05); addLight(ex, baseTop + 0.45, ez, 0xff8230, 8, 1.1); addFire(ex, baseTop + 0.1, ez, 'hearth'); }
    // firewood stack tucked behind the oven (seated on local terrain)
    const fz = oz - 1.55, [wx, wz] = F.P(ox, fz), wy = terrainH(wx, wz);
    for (let i = 0; i < 2; i++) for (let k = 0; k < 4 - i; k++) {
      const zz = fz - 0.55 + k * 0.34 + i * 0.17;
      rodL(F, 'bark', [ox - 0.5, wy + 0.17 + i * 0.3, zz], [ox + 0.55, wy + 0.17 + i * 0.3, zz], 0.15, jit(r, [0.92, 0.82, 0.68, 1]));
    }
    addCol(wx, wz, 0.55, 0.75, F.ry, wy, wy + 0.75); W.wood.push({ x: wx, z: wz, y: wy + 0.55 });
    // front timber bread counter beside the door (well clear of dx = -0.7, dw = 1.5; grounded to local terrain)
    const cx = Math.min(w / 2 - 1.15, 2.05), cz = d / 2 + 0.48, cy0 = terrainH(...F.P(cx, cz));
    lbox(F, 'planks', cx, cy0 + 0.33, cz, 1.65, 1.22, 0.68, { col: [0.72, 0.56, 0.4, 1] }, true);
    lbox(F, 'planks', cx, cy0 + 0.96, cz, 1.75, 0.08, 0.78, { col: [0.82, 0.68, 0.5, 1] });
    for (const s of [-0.75, 0.75]) lbox(F, 'timber', cx + s, cy0 + 1.55, cz + 0.3, 0.09, 1.1, 0.09);
    slope(F, b.rm === 'slate' ? 'slate' : 'shingles', cx - 0.98, cx + 0.98, d / 2, Math.max(gy, cy0) + 2.38, cz + 0.55, cy0 + 1.98);
    for (const lx of [-0.46, 0, 0.46]) lbox(F, 'white', cx + lx, cy0 + 1.08, cz, 0.32, 0.16, 0.22, { col: [0.86, 0.62, 0.28, 1] });
    B.detail = false;
    groundLoot(...P3(F, cx, cy0 + 1.02, cz + 0.05), 'food', 0.7);
    hangSign(F, dx + 1.35, fy + 2.95, d / 2 + (S.jetty && floors > 1 ? 0.45 : 0), 'bread');
    lantern(F, dx - 1.15, fy + 2.35, d / 2, true);
    if (h.enter) {
      B.detail = true;
      // interior hearth mouth backing onto the exterior oven
      lbox(F, 'stone', -w / 2 + 0.52, fy + 0.85, oz, 0.62, 1.7, 1.65, { col: [0.72, 0.7, 0.66, 0.22] }, true);
      lbox(F, 'emis', -w / 2 + 0.82, fy + 0.62, oz, 0.14, 0.28, 0.62, { col: [1, 0.44, 0.12, 1] });
      { const [lx, lz] = F.P(-w / 2 + 1.2, oz); addLight(lx, fy + 1.3, lz, 0xff9242, 7.5, 0.85); }
      // kneading worktable with flour & fresh loaves (clear of door and right stairs)
      pTable(F, 0.55, -0.7, fy, 0, 'food');
      lbox(F, 'white', 0.35, fy + 0.84, -0.7, 0.55, 0.04, 0.42, { col: [0.94, 0.92, 0.86, 0.26] });
      lbox(F, 'white', 0.92, fy + 0.86, -0.68, 0.3, 0.14, 0.2, { col: [0.86, 0.62, 0.28, 0.26] });
      pBarrel(F, -w / 2 + 0.85, -d / 2 + 0.8, fy, 'food', true);
      pBarrel(F, -w / 2 + 0.85, d / 2 - 0.95, fy, 'food', false);
      pCrate(F, 1.65, -d / 2 + 0.85, fy, 'food', true);
      pChest(F, 0.15, -d / 2 + 0.72, fy, 0, 'house');
      lbox(F, 'white', -1.15, fy + 0.36, -d / 2 + 0.82, 0.68, 0.72, 0.52, { col: [0.86, 0.82, 0.74, 0.2] });
      addContainer(F, -1.15, fy + 0.4, -d / 2 + 0.82, 'sack', 'food');
      B.detail = false;
    }
    return { ...b, mw: w + 1.8, dx };
  },
  // narrow jettied 2-storey half-timbered herbalist shop with steep front gable, hanging herbs and glowing phial counter
  apothecary(F, r, S, h, o) {
    let mutated = false;
    if (h.d <= h.w && o.d == null) { h.d = h.w + 0.5; mutated = true; }
    const { w, d, fy } = h, floors = o.floors ?? 2;
    const AS = { ...STYLES.town, roofs: S.roofs.includes('thatch') && S !== STYLES.town ? ['shingles', 'tiles'] : STYLES.town.roofs, timber: 1, jetty: true, dormer: 0 };
    const b = body(F, r, AS, { ...h, enter: true, floors, H1: 3.0, H2: 2.65, jetty: true, door: [0, 1.45, 2.25], noFurnish: true, upKind: 'study', loot: 'shrine', stairSide: 1, chimney: true, pitch: 1.2, shape: 'gable', rm: o.roof });
    B.detail = 'M';
    // window herb & flower boxes on ground and upper front windows
    const winY = fy + Math.min(1.5, b.H1 * 0.5);
    for (const s of [-1, 1]) { const p = s * (w / 2 - 1.2); if (Math.abs(p) > 1.68 && w > 4.8) flowerBox(F, r, p, winY - 0.54, d / 2 + 0.17, 0.82); }
    if (floors > 1) for (const p of w > 7.5 ? [-w / 3, 0, w / 3] : [-w / 4, w / 4]) flowerBox(F, r, p, fy + b.H1 + 1.3 - 0.5, d / 2 + 0.45 + 0.16, 0.74);
    // dried herb bundles hanging under the front jetty eaves
    const hCols = [[0.34, 0.58, 0.28, 1], [0.56, 0.44, 0.64, 1], [0.46, 0.56, 0.34, 1], [0.68, 0.54, 0.3, 1]];
    for (let i = 0; i < 4; i++) {
      const hx = [-w / 2 + 0.75, -1.15, 1.15, w / 2 - 0.75][i], hy = fy + b.H1 - 0.28;
      lbox(F, 'white', hx, hy + 0.12, d / 2 + 0.24, 0.03, 0.22, 0.03, { col: [0.5, 0.44, 0.34, 1] });
      lbox(F, 'leaves', hx, hy - 0.06, d / 2 + 0.24, 0.2, 0.28, 0.18, { col: hCols[i] });
    }
    B.detail = false;
    hangSign(F, 1.35, fy + 2.95, d / 2 + (floors > 1 ? 0.45 : 0), 'herb');
    lantern(F, -1.35, fy + 2.35, d / 2, true);
    if (h.enter) {
      B.detail = true;
      // apothecary counter with glowing & tinted glass phials
      const cx = -w / 2 + 1.35, cz = 0.25;
      lbox(F, 'darkwood', cx, fy + 0.48, cz, 0.62, 0.96, 2.55, { col: [0.72, 0.58, 0.44, 0.22] }, true);
      lbox(F, 'planks', cx, fy + 0.98, cz, 0.68, 0.06, 2.62, { col: [0.8, 0.66, 0.5, 0.24] });
      const phials = [[0.25, 0.95, 0.45, 1], [1.0, 0.68, 0.18, 1], [0.3, 0.6, 1.0, 1], [0.95, 0.24, 0.3, 1], [0.75, 0.35, 0.95, 1]];
      for (let i = 0; i < phials.length; i++) {
        const pz = cz - 0.9 + i * 0.42;
        lbox(F, 'emis', cx + (i % 2 ? 0.1 : -0.08), fy + 1.12, pz, 0.09, 0.2, 0.09, { col: phials[i] });
        lbox(F, 'planks', cx + (i % 2 ? 0.1 : -0.08), fy + 1.24, pz, 0.06, 0.05, 0.06, { col: [0.6, 0.46, 0.32, 0.28] });
      }
      // mortar & pestle on counter
      lbox(F, 'stone', cx + 0.12, fy + 1.08, cz + 1.05, 0.2, 0.14, 0.2, { col: [0.78, 0.76, 0.7, 0.26] });
      // herb racks along back wall (clear of right-wall stairs)
      for (const rx of [-w / 2 + 1.35, -0.1]) {
        lbox(F, 'darkwood', rx, fy + 1.05, -d / 2 + 0.52, 1.55, 2.1, 0.36, { col: [0.68, 0.54, 0.4, 0.2] }, true);
        for (const hy of [0.6, 1.15, 1.65]) {
          for (let j = 0; j < 4; j++) lbox(F, j % 2 ? 'leaves' : 'white', rx - 0.52 + j * 0.34, fy + hy, -d / 2 + 0.62, 0.2, 0.22, 0.18, { col: j % 2 ? [0.36, 0.64, 0.3, 0.26] : [0.74, 0.68, 0.56, 0.24] });
        }
      }
      addContainer(F, -w / 2 + 1.35, fy + 1.0, -d / 2 + 0.85, 'shelf', 'shrine');
      addContainer(F, -0.1, fy + 1.0, -d / 2 + 0.85, 'shelf', 'food');
      pBarrel(F, -w / 2 + 0.78, d / 2 - 0.95, fy, 'food', true);
      pCrate(F, -w / 2 + 0.82, -d / 2 + 1.4, fy, 'shrine', true);
      B.detail = false;
      groundLoot(...P3(F, cx + 0.45, fy, cz), 'shrine', 0.7);
      const [lx, lz] = F.P(-0.4, 0); addLight(lx, fy + 2.25, lz, 0xffc068, 7.5, 0.8);
      if (floors > 1) addLight(lx, fy + b.H1 + 2.0, lz, 0xffb860, 7, 0.55);
    }
    return mutated ? { ...b, md: d } : b;
  },
  // 2-storey stone-base & dark-timber warehouse with projecting front hoist gable, pulley beam, loading shutters and cargo awning
  warehouse(F, r, S, h, o) {
    const { w, d, gy, fy } = h, floors = o.floors ?? 2, H1 = 3.3, H2 = 2.8;
    const WS = { ...S, timber: 0, dormer: 0, jetty: false };
    const b = body(F, r, WS, { ...h, enter: true, floors, H1, H2, wall: 'stone', up: 'planks', jetty: false, door: [0, 2.1, 2.35], noFurnish: true, upKind: 'mill', loot: 'market', stairSide: -1, chimney: false, smokeHole: false, shape: 'gable', pitch: 0.95, rm: o.roof || (S.roofs.includes('slate') ? 'slate' : 'tiles'), skipUpCenterWin: true });
    // front hoist gable (lucarne) + projecting 1.5m heavy timber hoist beam (structural silhouette stays outside detail LOD)
    const ly = b.top;
    lbox(F, 'planks', 0, ly + 0.675, d / 2 - 0.85, 2.7, 1.35, 2.0, { col: b.uc, skip: 't' });
    { const G = frame(...F.P(0, d / 2 - 0.75), F.ry + Math.PI / 2); roof(G, b.rm, 'planks', 0, 0, ly + 1.35, 2.5, 2.7, 1.35, 'gable', { gcol: b.uc, e: 0.24 }); }
    lbox(F, 'timber', 0, ly + 2.15, d / 2 + 0.72, 0.26, 0.26, 2.35, { col: [0.44, 0.34, 0.24, 1] });
    rodL(F, 'timber', [0, ly + 1.42, d / 2 + 0.08], [0, ly + 2.1, d / 2 + 1.25], 0.085, [0.46, 0.35, 0.24, 1]);
    B.detail = 'M';
    // upper loading shutter doors on the front wall
    const uy = fy + H1 + 1.15;
    if (floors > 1) {
      lbox(F, 'white', 0, uy, d / 2 + 0.04, 1.55, 2.0, 0.08, { col: DARK });
      lbox(F, 'timber', 0, uy + 1.05, d / 2 + 0.07, 1.85, 0.14, 0.12, { col: [0.35, 0.26, 0.18, 1] });
      for (const s of [-1, 1]) {
        lbox(F, 'planks', s * 0.96, uy, d / 2 + 0.22, 0.74, 1.96, 0.07, { col: [0.55, 0.42, 0.3, 1], rot: -s * 0.42 });
      }
    }
    // iron pulley wheel & hanging rope (ends well above the 2.35m front doorway)
    const pulZ = d / 2 + 1.62, pulY = ly + 1.82;
    lbox(F, 'metal', 0, pulY + 0.14, pulZ, 0.14, 0.28, 0.08, { col: [0.22, 0.22, 0.25, 1] });
    { const [px, pz] = F.P(0, pulZ), m = new THREE.Matrix4().makeRotationY(F.ry).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)); m.setPosition(px, pulY, pz); B.geo('metal', new THREE.CylinderGeometry(0.24, 0.24, 0.09, 10), m, [0.24, 0.24, 0.27, 1]); }
    rodL(F, 'hay', [0, pulY - 0.08, pulZ], [0, fy + 3.45, pulZ], 0.032, [0.76, 0.66, 0.46, 1]);
    lbox(F, 'metal', 0, fy + 3.35, pulZ, 0.16, 0.22, 0.08, { col: [0.24, 0.24, 0.28, 1] });
    B.detail = false;
    // small lean-to cargo awning beside the front doorway (clear of [-1.05, 1.05]; grounded to local terrain)
    const ax0 = 1.8, ax1 = w / 2 - 0.35, ad = 1.55;
    for (const px of [ax0 + 0.1, ax1 - 0.1]) {
      const pBot = Math.min(gy, terrainH(...F.P(px, d / 2 + ad - 0.1))) - 0.5, pTop = fy + 2.15, pH = pTop - pBot;
      lbox(F, 'timber', px, pBot + pH / 2, d / 2 + ad - 0.1, 0.15, pH, 0.15, {}, true);
    }
    slope(F, b.rm === 'slate' ? 'slate' : 'shingles', ax0 - 0.15, ax1 + 0.2, d / 2, fy + 2.8, d / 2 + ad + 0.25, fy + 2.1);
    B.detail = true;
    pCrate(F, ax0 + 0.6, d / 2 + 0.72, terrainH(...F.P(ax0 + 0.6, d / 2 + 0.72)), 'market', true);
    pBarrel(F, ax1 - 0.65, d / 2 + 0.68, terrainH(...F.P(ax1 - 0.65, d / 2 + 0.68)), 'food', true);
    { const sy = terrainH(...F.P((ax0 + ax1) / 2, d / 2 + 0.65)); lbox(F, 'white', (ax0 + ax1) / 2, sy + 0.36, d / 2 + 0.65, 0.7, 0.72, 0.52, { col: [0.78, 0.72, 0.58, 1] }, true); addContainer(F, (ax0 + ax1) / 2, sy + 0.42, d / 2 + 0.65, 'sack', 'food'); }
    B.detail = false;
    hangSign(F, -1.75, fy + 2.95, d / 2, 'barrel');
    lantern(F, 1.55, fy + 2.5, d / 2, true);
    if (h.enter) {
      B.detail = true;
      // cavernous cargo floor: clear central aisle [-1.1, 1.1] and left-wall stairs (x < -w/2 + 1.65)
      for (let i = 0; i < 3; i++) pCrate(F, w / 2 - 0.95, -d / 2 + 0.95 + i * 1.15, fy, 'market', i !== 1);
      lbox(F, 'planks', w / 2 - 0.95, fy + 1.08, -d / 2 + 0.95, 0.68, 0.66, 0.68, { rot: 0.25, col: [0.9, 0.8, 0.66, 0.26] });
      pBarrel(F, w / 2 - 0.85, d / 2 - 1.1, fy, 'food', true);
      pBarrel(F, w / 2 - 1.75, d / 2 - 1.1, fy, 'wood', false);
      pChest(F, w / 2 - 2.3, -d / 2 + 0.85, fy, 0, 'market');
      pCrate(F, 0.0, -d / 2 + 0.9, fy, 'wood', true);
      for (let i = 0; i < 2; i++) {
        const sx = -1.6 - i * 0.85;
        lbox(F, 'white', sx, fy + 0.38, -d / 2 + 0.85, 0.7, 0.76, 0.52, { col: [0.8, 0.74, 0.6, 0.2] });
      }
      addContainer(F, -1.6, fy + 0.42, -d / 2 + 0.85, 'sack', 'food');
      B.detail = false;
      const [lx, lz] = F.P(0, 0);
      addLight(lx, fy + H1 - 0.65, lz, 0xffb05c, 9, 0.65);
      if (floors > 1) addLight(lx, fy + H1 + H2 - 0.65, lz, 0xffa858, 8.5, 0.55);
    }
    return { ...b, dz: d / 2 + 2.0 };
  },
  // tall narrow 2-3 storey urban townhouse with front-facing gable, jettied upper storeys and angled timber corbel brackets
  rowhouse(F, r, S, h, o) {
    const { w, d, fy } = h, floors = o.floors ?? (r() < 0.55 ? 3 : 2);
    const T = STYLES.town;
    const RS = { ...T, roofs: S.roofs.includes('thatch') && S !== T ? ['tiles', 'shingles'] : T.roofs, dormer: 0 };
    const dx = h.enter ? (r() < 0.5 ? -1 : 1) * Math.min(1.1, Math.max(0.45, w / 2 - 1.55)) : 0;
    const b = body(F, r, RS, { ...h, floors, H1: 3.0, H2: 2.65, jetty: true, door: [dx, 1.45, 2.25], kind: 'house', loot: h.loot, chimney: true, shape: 'gable', pitch: 1.15, rm: o.roof, wall: r() < 0.3 ? 'stone' : 'plaster' });
    B.detail = 'M';
    // angled timber corbel brackets under each jettied front overhang
    for (let k = 1; k <= b.upN; k++) {
      const y0 = fy + b.H1 + (k - 1) * b.H2, zPrevF = d / 2 + 0.45 * (k - 1), zCurF = d / 2 + 0.45 * k;
      const nb = Math.max(3, Math.round(w / 1.5));
      for (let i = 0; i <= nb; i++) {
        const bx = -w / 2 + 0.25 + (w - 0.5) * i / nb;
        rodL(F, 'timber', [bx, y0 - 0.5, zPrevF + 0.04], [bx, y0 - 0.04, zCurF - 0.04], 0.065, [0.46, 0.35, 0.24, 1]);
      }
    }
    // high front gable attic window (when gable faces the street)
    if (b.dTop > w + 0.01) {
      const zfTop = b.zTop + b.dTop / 2;
      windowOn(F, r, 'f', w, 2 * zfTop, 0, b.top + b.roofH * 0.42, { ww: 0.62, wh: 0.78, sill: 'planks', shut: true });
      if (r() < 0.45 && b.roofH > 2.0) {
        const s = r() < 0.5 ? 1 : -1, G = frame(...F.P(0, b.zTop), F.ry + s * Math.PI / 2);
        dormer(G, r, 0, 0, b.top, w, b.roofH, b.rm, b.uc, b.um);
      }
    } else if (r() < 0.45 && b.roofH > 2.0) {
      dormer(F, r, 0, b.zTop, b.top, b.dTop, b.roofH, b.rm, b.uc, b.um);
    }
    B.detail = false;
    if (r() < 0.55) lantern(F, dx + (dx > 0 ? -1.05 : 1.05), fy + 2.35, d / 2, r() < 0.7);
    return b;
  },
  // L-shaped winged merchant residence with a recessed cobble courtyard, low stone wall and open timber gateway arch
  courtyardhouse(F, r, S, h, o) {
    const { w, d, gy, fy } = h, side = r() < 0.5 ? -1 : 1;
    const mainD = Math.round(d * 0.6 * 2) / 2, mainZ = -d / 2 + mainD / 2, zCourt = -d / 2 + mainD;
    const wingW = Math.round(w * 0.42 * 2) / 2, wingD = d - mainD, wingX = side * (w / 2 - wingW / 2), wingZ = d / 2 - wingD / 2;
    const courtW = w - wingW, courtX = -side * (wingW / 2), courtZ = wingZ, mainDx = courtX;
    // main 2-storey block in back (W.indoor covers the entire main hall)
    const M = frame(...F.P(0, mainZ), F.ry);
    const b = body(M, r, { ...S, dormer: 0 }, { ...h, w, d: mainD, enter: true, floors: o.floors ?? 2, H1: 3.1, H2: 2.6, door: [mainDx, 1.55, 2.25], jetty: !!S.jetty, kind: 'house', loot: h.loot, stairSide: side, rm: o.roof, shape: 'gable', skipFrontWinSide: side });
    // projecting 1-or-2-storey side wing with its own pitched roof (always grounded with deep plinth)
    const wingFloors = r() < 0.45 ? 2 : 1, wingH = wingFloors === 2 ? 3.1 + 2.4 : 3.1;
    {
      const pTop = fy - 0.014, pBot = Math.min(gy - 2.3, (h.lo ?? gy) - 1.2), pH = pTop - pBot;
      const pMat = S.plinth === 'rock' || S.plinth === 'sill' || S.plinth === 'none' ? 'rock' : 'stone';
      const pCol = S.plinth === 'sill' || S.plinth === 'none' ? [0.56, 0.52, 0.46, 1] : [0.75, 0.74, 0.7, 1];
      lbox(F, pMat, wingX, pBot + pH / 2, wingZ + 0.115, wingW + 0.22, pH, wingD - 0.01, { col: pCol, uvs: 2, skip: 'b' }, true);
    }
    lbox(F, b.wm, wingX, fy + wingH / 2, wingZ, wingW, wingH, wingD, { col: b.wc, skip: 'bt' }, true);
    const WF = frame(...F.P(wingX, wingZ), F.ry);
    B.detail = 'M';
    if (b.wm === 'plaster') {
      framing(WF, wingW, wingD, fy, 3.1, wingD / 2, 0, 0, false, [1, 1, 1, 1], null, 0, wingFloors === 1 ? 0.16 : 0);
      if (wingFloors === 2) framing(WF, wingW, wingD, fy + 3.1, 2.4, wingD / 2, 0, 0, false, [1, 1, 1, 1], null, 0, 0.16);
    } else if (b.wm === 'stone' || b.wm === 'mossstone') {
      quoins(WF, r, wingW, wingD, fy, wingH, [0.86, 0.84, 0.8, 1], 0.16);
    }
    windowOn(WF, r, 'f', wingW, wingD, 0, fy + 1.55, { ww: 0.8, wh: 0.9, sill: 'stone' });
    windowOn(WF, r, side > 0 ? 'l' : 'r', wingW, wingD, 0, fy + 1.55, { ww: 0.75, wh: 0.88, sill: 'stone' });
    if (wingFloors === 2) {
      windowOn(WF, r, 'f', wingW, wingD, 0, fy + 4.3, { ww: 0.72, wh: 0.85, sill: 'planks' });
      windowOn(WF, r, side > 0 ? 'l' : 'r', wingW, wingD, 0, fy + 4.3, { ww: 0.7, wh: 0.82, sill: 'planks' });
    }
    B.detail = false;
    { const WG = frame(...F.P(wingX, wingZ - 0.35), F.ry + Math.PI / 2); roof(WG, b.rm, b.wm, 0, 0, fy + wingH, wingD + 0.7, wingW, Math.min(wingW * 0.52, 2.35), 'gable', { gcol: b.wc, e: 0.38 }); }
    // recessed cobbled front entry courtyard with solid retaining footing on sloped terrain
    const cBot = Math.min(gy - 1.0, (h.lo ?? gy) - 1.0), cH = (gy + 0.1) - cBot;
    lbox(F, 'stone', courtX, cBot + (cH - 0.06) / 2, courtZ, courtW, cH - 0.06, wingD, { col: [0.74, 0.72, 0.68, 1], uvs: 2 }, true);
    lbox(F, 'cobble', courtX, gy + 0.04, courtZ, courtW - 0.08, 0.12, wingD - 0.08, { skip: 'b', col: [0.74, 0.73, 0.7, 1] });
    { const [px, pz] = F.P(courtX, courtZ); addFloor(px, pz, courtW / 2 - 0.08, wingD / 2 - 0.08, F.ry, gy + 0.1); }
    // low stone garden wall sitting on top of retaining slab (zero outer Z-fighting), front runs butted cleanly against side wall
    const wallX = -side * (w / 2 - 0.22), wallZ = d / 2 - 0.22, wallH = 1.05, wBot = gy + 0.04, wTot = (gy + wallH) - wBot;
    lbox(F, 'stone', wallX, wBot + wTot / 2, courtZ, 0.44, wTot, wingD, { col: STONE, uvs: 2 }, true);
    lbox(F, 'stone', wallX, gy + wallH + 0.05, courtZ, 0.52, 0.1, wingD + 0.08, { col: shade(STONE, 0.9) });
    const cMin = Math.min(-side * w / 2, side * (w / 2 - wingW)), cMax = Math.max(-side * w / 2, side * (w / 2 - wingW));
    const fcMin = side > 0 ? cMin + 0.44 : cMin, fcMax = side > 0 ? cMax : cMax - 0.44;
    const gA = mainDx - 1.0, gB = mainDx + 1.0;
    for (const [x0, x1, cp0, cp1] of [
      [fcMin, gA, side > 0 ? cMin + 0.48 : cMin, gA + 0.03],
      [gB, fcMax, gB - 0.03, side > 0 ? cMax : cMax - 0.48],
    ]) {
      if (x1 - x0 < 0.25) continue;
      lbox(F, 'stone', (x0 + x1) / 2, wBot + wTot / 2, wallZ, x1 - x0, wTot, 0.44, { col: STONE, uvs: 2 }, true);
      if (cp1 - cp0 > 0.15) lbox(F, 'stone', (cp0 + cp1) / 2, gy + wallH + 0.05, wallZ, cp1 - cp0, 0.1, 0.52, { col: shade(STONE, 0.9) });
    }
    const gwT = terrainH(...F.P(mainDx, wallZ + 0.4));
    if (gy + 0.1 - gwT > 0.35) steps(F, mainDx, wallZ + 0.22, gwT, gy + 0.1, 1.9);
    // open timber gateway arch
    for (const s of [-1, 1]) lbox(F, 'timber', mainDx + s * 1.08, gy + 1.215, wallZ, 0.2, 2.43, 0.2, { col: [0.75, 0.65, 0.55, 1] }, true);
    lbox(F, 'timber', mainDx, gy + 2.54, wallZ, 2.5, 0.22, 0.24, { col: [0.7, 0.6, 0.5, 1] });
    roof(F, b.rm, 'planks', mainDx, wallZ, gy + 2.65, 2.65, 0.95, 0.68, 'gable', { gcol: [0.6, 0.48, 0.36, 1], e: 0.18 });
    lantern(F, mainDx + side * 1.05, gy + 2.25, wallZ + 0.14, true);
    // courtyard bench, planter box and barrel (kept well clear of center walkway at mainDx)
    B.detail = true;
    const benchX = side * (w / 2 - wingW) - side * 0.42;
    lbox(F, 'stone', benchX, gy + 0.44, courtZ, 0.46, 0.1, 1.65, { col: [0.82, 0.8, 0.76, 1] }, true);
    for (const dz of [-0.62, 0.62]) lbox(F, 'stone', benchX, gy + 0.22, courtZ + dz, 0.36, 0.42, 0.16, { col: STONE });
    const planX = -side * (w / 2 - 0.78);
    lbox(F, 'stone', planX, gy + 0.26, courtZ + 0.25, 0.66, 0.5, 1.35, { col: [0.76, 0.74, 0.7, 1] }, true);
    const fc = pick(r, FLOWER_COLS);
    for (let i = 0; i < 4; i++) {
      const pz = courtZ - 0.2 + i * 0.3;
      lbox(F, 'leaves', planX, gy + 0.62, pz, 0.42, 0.24, 0.28, { col: [0.46, 0.74, 0.38, 1] });
      lbox(F, 'flowers', planX, gy + 0.76, pz, 0.2, 0.14, 0.18, { col: fc });
    }
    pBarrel(F, benchX, zCourt + 0.55, gy + 0.1, 'house', r() < 0.5);
    B.detail = false;
    return { ...b, dx: mainDx, path: [[mainDx, d / 2 + 1.2], [mainDx, zCourt + 0.8], [mainDx, mainZ]] };
  },
  // long low-eaved communal almshouse with weathered timber/daub walls, twin dormers, warm central hearth and neat rows of beds
  alms(F, r, S, h, o) {
    const { w, d, gy, fy } = h, floors = o.floors ?? (r() < 0.55 ? 2 : 1), H1 = 2.75, H2 = 2.45;
    const AS = { ...S, dormer: 0, timber: Math.max(S.timber, 0.75), patched: S === STYLES.poor || r() < 0.35 };
    const b = body(F, r, AS, { ...h, enter: true, floors, H1, H2, door: [0, 1.5, 2.2], noFurnish: true, upKind: 'alms', loot: 'clothes', stairSide: 1, chimney: false, smokeHole: false, pitch: 1.25, shape: o.shape || (r() < 0.65 ? 'gable' : 'halfhip'), rm: o.roof });
    B.detail = 'M';
    // twin roof dormers on the front slope
    if (b.shape !== 'hip' && w >= b.dTop - 0.01) for (const p of [-w * 0.26, w * 0.26]) dormer(F, r, p, b.zTop, b.top, b.dTop, b.roofH, b.rm, b.uc, b.um);
    B.detail = false;
    chimney(F, 0, -d / 2 + 0.75, floors > 1 ? b.top - 0.15 : fy + H1 - 0.4, b.top + b.roofH * 0.72 + 1.1, 'stone');
    // front bench and rainwater barrel under the eaves (grounded to local terrain)
    B.detail = true;
    const bx = -w / 2 + 1.85, by0 = terrainH(...F.P(bx, d / 2 + 0.68));
    lbox(F, 'planks', bx, by0 + 0.44, d / 2 + 0.68, 1.85, 0.08, 0.42, { col: [0.72, 0.58, 0.42, 1] }, true);
    for (const e of [-0.75, 0.75]) lbox(F, 'timber', bx + e, by0 + 0.1, d / 2 + 0.68, 0.1, 0.6, 0.35);
    const [rx, rz] = F.P(w / 2 - 0.68, d / 2 + 0.58), ry0 = terrainH(rx, rz);
    pBarrel(F, w / 2 - 0.68, d / 2 + 0.58, ry0, 'food', false);
    B.cyl('white', rx, ry0 + 0.96, rz, 0.31, 0.02, 7, { col: [0.16, 0.24, 0.28, 1], top: true });
    B.detail = false;
    if (r() < 0.65) lantern(F, 1.15, fy + 2.25, d / 2, true);
    if (h.enter) {
      B.detail = true;
      // warm central communal hearth
      lbox(F, 'stone', 0, fy + 0.85, -d / 2 + 0.68, 1.75, 1.7, 0.72, { col: [0.76, 0.74, 0.7, 0.22] }, true);
      lbox(F, 'white', 0, fy + 0.48, -d / 2 + 1.05, 0.95, 0.72, 0.04, { col: [0.05, 0.04, 0.04, 0.2] });
      { const [fx, fz] = F.P(0, -d / 2 + 1.15); B.box('emis', fx, fy + 0.18, fz, 0.68, 0.14, 0.34, F.ry, { col: [1, 0.45, 0.1, 1] }); addLight(fx, fy + 1.1, fz, 0xff8a3a, 7.8, 0.95); addFire(fx, fy, fz, 'hearth'); }
      // neat rows of beds & chests clear of doorway and right-wall stairs (when 2 floors)
      pBed(F, -w / 2 + 1.0, -d / 2 + 1.35, fy, 0);
      pBed(F, -w / 2 + 2.55, -d / 2 + 1.35, fy, 0);
      pChest(F, -w / 2 + 1.1, d / 2 - 0.85, fy, 0, 'clothes');
      pChest(F, -w / 2 + 2.55, d / 2 - 0.85, fy, 0, 'house');
      if (floors === 1) {
        pBed(F, w / 2 - 1.0, -d / 2 + 1.35, fy, 0);
        pBed(F, w / 2 - 2.55, -d / 2 + 1.35, fy, 0);
        pChest(F, w / 2 - 1.25, d / 2 - 0.85, fy, 0, 'clothes');
      } else {
        pBed(F, w / 2 - 2.65, -d / 2 + 1.35, fy, 0);
        pChest(F, 1.85, d / 2 - 0.85, fy, 0, 'clothes');
      }
      B.detail = false;
    }
    return b;
  },
  // dramatic 3-storey civic bell/clock tower with 4-sided clock faces, louvered timber belfry, slate spire and climbable interior
  clocktower(F, r, S, h, o) {
    const { w, d, gy, fy } = h, H1 = 3.3, H2 = 3.0, H3 = 3.0, t = 0.42;
    const y1 = fy + H1, y2 = y1 + H2, yTop = y2 + H3;
    // stone footing & shaft walls across 3 climbable storeys
    { const pTop = fy - 0.01, pBot = Math.min(gy - 2.3, (h.lo ?? gy) - 1.2), pH = pTop - pBot; lbox(F, 'stone', 0, pBot + pH / 2, 0, w + 0.36, pH, d + 0.36, { col: [0.74, 0.72, 0.68, 1], uvs: 2 }, true); }
    walls(F, { w, d, y0: fy, H: H1, t, mat: 'stone', col: STONE, door: true, dx: 0, dw: 1.5, dh: 2.3, skipTop: true });
    interior(F, w, d, fy, H1, 'cobble', { lid: false, indoorH: H1 + H2 + H3 });
    door(F, 0, fy, d / 2 - t, 1.5, 2.3);
    {
      const dt0 = terrainH(...F.P(0, d / 2 + 0.42)), dt1 = terrainH(...F.P(0, d / 2 + 0.85)), dt = Math.min(dt0, dt1);
      const stTop = fy - 0.01, stBot = Math.min(gy - 0.45, dt - 0.8), stH = stTop - stBot;
      lbox(F, 'stone', 0, stBot + stH / 2, d / 2 + 0.45, 2.0, stH, 0.54, { col: [0.72, 0.71, 0.68, 1], skip: 'k' }, true, 'stair');
      const [tx, tz] = F.P(0, d / 2 + 0.32);
      addFloor(tx, tz, 1.0, 0.44, F.ry, stTop);
      if (fy - dt > 0.30) steps(F, 0, d / 2 + 0.72, dt, stTop, 1.8);
    }
    // floor 2 + climbable stairs
    const st1 = innerStairs(F, w - 0.24, d - 0.24, 0, fy, y1, -1, -1);
    upperFloor(F, w - 0.24, d - 0.24, 0, y1, st1, 'planks');
    walls(F, { w, d, y0: y1, H: H2, t, mat: 'stone', col: STONE, solid: true, skipTop: true });
    // floor 3 (watch / clockwork deck) + climbable stairs
    const st2 = innerStairs(F, w - 0.24, d - 0.24, 0, y1, y2, 1, 1);
    upperFloor(F, w - 0.24, d - 0.24, 0, y2, st2, 'planks');
    walls(F, { w, d, y0: y2, H: H3, t, mat: 'stone', col: STONE, solid: true, skipTop: true });
    lbox(F, 'planks', 0, yTop - 0.06, 0, w - 0.56, 0.08, d - 0.56, { fcol: { b: [0.7, 0.62, 0.52, 0.16] }, col: [0.6, 0.5, 0.4, 1] });
    lbox(F, 'stone', 0, yTop + 1, 0, w, 2, d, { skip: 'tbfklr' }, true, 'ceil');
    // corner quoins, exterior cornice string-courses (zero interior protrusion, zero corner overlap), and slit windows
    B.detail = 'M';
    quoins(F, r, w, d, fy, H1 + H2 + H3, [0.88, 0.86, 0.82, 1]);
    for (const sy of [y1, y2, yTop]) {
      const sc = shade(STONE, 0.92);
      for (const sz of [-1, 1]) lbox(F, 'stone', 0, sy, sz * (d / 2 + 0.055), w + 0.26, 0.18, 0.15, { col: sc });
      for (const sx of [-1, 1]) lbox(F, 'stone', sx * (w / 2 + 0.055), sy, 0, 0.15, 0.18, d - 0.04, { col: sc });
    }
    for (const f of ['l', 'r', 'k']) windowOn(F, r, f, w, d, 0, fy + 1.85, { ww: 0.34, wh: 1.05, shut: false });
    for (const f of ['f', 'k', 'l', 'r']) windowOn(F, r, f, w, d, 0, y1 + 1.5, { ww: 0.36, wh: 1.2, shut: false });
    // 4-sided circular/octagonal clock faces high on the stone shaft
    const yClk = y2 + 1.65;
    for (let fi = 0; fi < 4; fi++) {
      const G = frame(...F.P(0, 0), F.ry + fi * Math.PI / 2), hd = fi % 2 ? w / 2 : d / 2;
      const [rx, rz] = G.P(0, hd + 0.05), mRim = new THREE.Matrix4().makeRotationY(G.ry).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      mRim.setPosition(rx, yClk, rz);
      B.geo('metal', new THREE.CylinderGeometry(1.06, 1.06, 0.1, 12), mRim, [0.18, 0.19, 0.22, 1]);
      const [dx2, dz2] = G.P(0, hd + 0.09), mDial = new THREE.Matrix4().makeRotationY(G.ry).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      mDial.setPosition(dx2, yClk, dz2);
      B.geo('white', new THREE.CylinderGeometry(0.92, 0.92, 0.06, 12), mDial, [0.95, 0.92, 0.82, 1]);
      // cardinal hour marks & staggered dark clock hands with center pin (zero coplanar overlap)
      for (const [tx, ty] of [[0, 0.76], [0, -0.76], [0.76, 0], [-0.76, 0]]) lbox(G, 'metal', tx, yClk + ty, hd + 0.13, 0.08, 0.08, 0.02, { col: [0.22, 0.2, 0.18, 1] });
      rodL(G, 'metal', [0, yClk, hd + 0.16], [-0.42, yClk + 0.34, hd + 0.16], 0.025, [0.14, 0.14, 0.16, 1]);
      rodL(G, 'metal', [0, yClk, hd + 0.21], [0, yClk + 0.72, hd + 0.21], 0.022, [0.14, 0.14, 0.16, 1]);
      lbox(G, 'metal', 0, yClk, hd + 0.18, 0.1, 0.1, 0.12, { col: [0.14, 0.14, 0.16, 1] });
    }
    // overhanging timber belfry stage & pyramidal slate spire (structural silhouette stays outside detail LOD)
    B.detail = false;
    const yB = yTop + 0.1, bH = 2.35, bw = w + 0.56, bd = d + 0.56;
    lbox(F, 'timber', 0, yB + 0.12, 0, bw, 0.22, bd, { col: [0.55, 0.44, 0.32, 1] });
    const bpBot = yB + 0.23, bpTop = yB + bH - 0.24, bpH = bpTop - bpBot;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      lbox(F, 'timber', sx * (bw / 2 - 0.16), bpBot + bpH / 2, sz * (bd / 2 - 0.16), 0.26, bpH, 0.26, { col: [0.5, 0.38, 0.28, 1] });
    }
    lbox(F, 'planks', 0, yB + 0.49, 0, bw - 0.08, 0.52, bd - 0.08, { col: [0.52, 0.4, 0.3, 1] });
    lbox(F, 'timber', 0, yB + bH - 0.12, 0, bw + 0.12, 0.24, bd + 0.12, { col: [0.46, 0.35, 0.25, 1] });
    // steep pyramidal slate spire aligned to F.ry
    const ySp = yB + bH, spH = 5.2, hw = bw / 2 + 0.35, hd2 = bd / 2 + 0.35, spCol = ROOFC.slate, spDk = shade(spCol, 0.5);
    const spFaces = [
      [[-hw, ySp - 0.15, hd2], [hw, ySp - 0.15, hd2], [0, ySp + spH, 0], [0, 0.4, 1]],
      [[hw, ySp - 0.15, -hd2], [-hw, ySp - 0.15, -hd2], [0, ySp + spH, 0], [0, 0.4, -1]],
      [[hw, ySp - 0.15, hd2], [hw, ySp - 0.15, -hd2], [0, ySp + spH, 0], [1, 0.4, 0]],
      [[-hw, ySp - 0.15, -hd2], [-hw, ySp - 0.15, hd2], [0, ySp + spH, 0], [-1, 0.4, 0]],
    ];
    for (const [a, bp, c, hint] of spFaces) { face(F, 'slate', [a, bp, c], spCol, hint); face(F, 'slate', [a, bp, c], spDk, [-hint[0], -hint[1], -hint[2]]); }
    // louvered openings, hanging bronze bell & iron finial
    B.detail = 'M';
    for (let fi = 0; fi < 4; fi++) {
      const G = frame(...F.P(0, 0), F.ry + fi * Math.PI / 2), span = (fi % 2 ? bd : bw) - 0.9, off = (fi % 2 ? bw : bd) / 2 - 0.06;
      lbox(G, 'white', 0, yB + 1.45, off, span, 1.32, 0.06, { col: DARK });
      for (let k = 0; k < 4; k++) lbox(G, 'planks', 0, yB + 0.96 + k * 0.3, off + 0.05, span + 0.04, 0.07, 0.12, { col: [0.56, 0.44, 0.32, 1] });
    }
    lbox(F, 'timber', 0, yB + 1.85, 0, bw - 0.6, 0.2, 0.2, { col: [0.45, 0.35, 0.25, 1] });
    B.cone('metal', F.x, yB + 0.88, F.z, 0.56, 0.88, 10, { col: [0.68, 0.54, 0.28, 1] });
    W.bells.push([F.x, F.z]);
    lbox(F, 'metal', 0, ySp + spH + 0.65, 0, 0.08, 1.35, 0.08, { col: [0.22, 0.22, 0.25, 1] });
    lbox(F, 'metal', 0, ySp + spH + 0.95, 0, 0.58, 0.07, 0.07, { col: [0.22, 0.22, 0.25, 1] });
    B.detail = false;
    // interior furnishing & warm watch-tower lanterns
    lantern(F, 1.15, fy + 2.4, d / 2, true);
    B.detail = true;
    pCrate(F, w / 2 - 1.0, -d / 2 + 0.95, fy, 'military', true);
    pBarrel(F, w / 2 - 1.0, d / 2 - 1.05, fy, 'house', false);
    pBarrel(F, -w / 2 + 1.0, d / 2 - 1.05, y1, 'military', true);
    pChest(F, -w / 2 + 1.15, -d / 2 + 1.0, y2, 0, h.loot);
    pCrate(F, -w / 2 + 1.05, d / 2 - 1.0, y2, 'market', true);
    lbox(F, 'metal', -w / 2 + 1.05, y2 + 0.92, d / 2 - 1.0, 0.22, 0.34, 0.22, { col: DARK });
    lbox(F, 'emis', -w / 2 + 1.05, y2 + 0.92, d / 2 - 1.0, 0.14, 0.22, 0.14, { col: [1, 0.74, 0.32, 1] });
    B.detail = false;
    { const [lx, lz] = F.P(0, 0); addLight(lx, fy + 2.4, lz, 0xffa855, 7, 0.55); addLight(lx, y1 + 2.2, lz, 0xffa855, 6.5, 0.45); addLight(lx, y2 + 2.1, lz, 0xffb258, 7.5, 0.7); }
    return { top: yTop, roofH: bH + spH, rm: 'slate', dx: 0 };
  },
  // dressed-stone & slate-roofed scholarly hall / library with side buttresses, gothic windows, bookshelves and candlelit lecterns
  scriptorium(F, r, S, h, o) {
    const { w, d, gy, fy } = h, floors = o.floors ?? 2, H1 = 3.5, H2 = 2.8;
    const SS = { ...S, timber: 0, dormer: 0, jetty: false };
    const b = body(F, r, SS, { ...h, enter: true, floors, H1, H2, wall: 'stone', up: 'stone', jetty: false, door: [0, 1.65, 2.45], noFurnish: true, noDoorstep: true, upKind: 'study', loot: 'church', stairSide: -1, chimney: true, shape: 'gable', pitch: 1.15, rm: o.roof || 'slate', small: true, skipSideWin: 'both' });
    // exterior stone side buttresses & tall narrow gothic windows
    const bH = floors > 1 ? H1 + H2 * 0.72 : H1 * 0.85;
    for (const s of [-1, 1]) for (const z of [-d / 2 + 1.5, 0, d / 2 - 1.5]) {
      lbox(F, 'stone', s * (w / 2 + 0.26), fy + bH * 0.32, z, 0.54, bH * 0.64, 0.66, { col: STONE }, true);
      lbox(F, 'stone', s * (w / 2 + 0.18), fy + bH * 0.81, z, 0.38, bH * 0.34, 0.56, { col: shade(STONE, 0.94) });
    }
    B.detail = 'M';
    for (const s of [-1, 1]) for (const z of [-d * 0.26, d * 0.26]) {
      windowOn(F, r, s < 0 ? 'l' : 'r', w, d, s < 0 ? z : -z, fy + 1.95, { ww: 0.48, wh: 1.6, shut: false, sill: 'stone' });
      if (floors > 1) windowOn(F, r, s < 0 ? 'l' : 'r', w, d, s < 0 ? z : -z, fy + H1 + 1.45, { ww: 0.46, wh: 1.35, shut: false, sill: 'stone' });
    }
    B.detail = false;
    // stepped stone entrance porch (starts at z = d/2 + 0.01 so back face never Z-fights front plinth/wall)
    const pw = 2.9, pd = 1.6, spBot = Math.min(gy - 1.0, (h.lo ?? gy) - 1.0), spH = fy - spBot;
    lbox(F, 'stone', 0, spBot + spH / 2, d / 2 + pd / 2 + 0.005, pw, spH, pd - 0.01, { col: [0.74, 0.72, 0.68, 1] }, true, 'stair');
    { const [px, pz] = F.P(0, d / 2 + pd / 2); addFloor(px, pz, pw / 2, pd / 2, F.ry, fy); }
    steps(F, 0, d / 2 + pd, Math.min(gy, terrainH(...F.P(0, d / 2 + pd + 0.3))), fy, 1.9);
    for (const s of [-1, 1]) lbox(F, 'stone', s * 1.25, fy + 1.32, d / 2 + pd - 0.22, 0.42, 2.64, 0.42, { col: STONE }, true);
    lbox(F, 'stone', 0, fy + 2.78, d / 2 + pd - 0.22, pw + 0.12, 0.28, 0.48, { col: shade(STONE, 0.92) });
    { const G = frame(...F.P(0, d / 2 + pd / 2), F.ry + Math.PI / 2); roof(G, b.rm, 'stone', 0, 0, fy + 2.92, pd + 0.42, pw + 0.2, 0.95, 'gable', { gcol: STONE, e: 0.2 }); }
    hangSign(F, 1.75, fy + 3.0, d / 2, 'book');
    lantern(F, -1.65, fy + 2.55, d / 2, true);
    if (h.enter) {
      B.detail = true;
      // tall oak bookshelves packed with colored book spines
      const bcols = [[0.64, 0.18, 0.16, 0.24], [0.2, 0.4, 0.24, 0.24], [0.18, 0.26, 0.5, 0.24], [0.74, 0.54, 0.22, 0.24], [0.84, 0.78, 0.64, 0.24], [0.46, 0.28, 0.2, 0.24]];
      const shelfUnit = (lx, lz, rot, len) => {
        const G = frame(...F.P(lx, lz), F.ry + rot);
        lbox(G, 'darkwood', 0, fy + 1.2, 0, len, 2.4, 0.38, { col: [0.66, 0.52, 0.38, 0.2] }, true);
        const nb = Math.max(5, Math.round(len / 0.24));
        for (const hy of [0.48, 0.96, 1.44, 1.92]) {
          for (let i = 0; i < nb; i++) {
            const bx = -len / 2 + 0.16 + (len - 0.32) * i / (nb - 1);
            lbox(G, 'white', bx, fy + hy, 0.12, 0.14, 0.3 + ((i + Math.round(hy * 5)) % 3) * 0.04, 0.24, { col: bcols[(i + Math.round(hy * 4)) % bcols.length] });
          }
        }
      };
      shelfUnit(w / 2 - 0.56, -1.55, -Math.PI / 2, 2.1);
      shelfUnit(w / 2 - 0.56, 1.35, -Math.PI / 2, 2.1);
      shelfUnit(0.4, -d / 2 + 0.56, 0, 2.2);
      shelfUnit(2.85, -d / 2 + 0.56, 0, 1.9);
      addContainer(F, w / 2 - 0.9, fy + 1.0, -1.55, 'shelf', 'church');
      addContainer(F, 0.4, fy + 1.0, -d / 2 + 0.9, 'shelf', 'shrine');
      // scholar's reading lecterns / desks with open manuscripts and glowing candles
      for (const [dx2, dz2] of [[1.55, -0.35], [-0.15, -1.45]]) {
        lbox(F, 'darkwood', dx2, fy + 0.46, dz2, 1.35, 0.92, 0.72, { col: [0.7, 0.56, 0.42, 0.22] }, true);
        lbox(F, 'planks', dx2, fy + 0.96, dz2, 1.44, 0.08, 0.8, { col: [0.78, 0.64, 0.48, 0.24] });
        lbox(F, 'white', dx2 - 0.18, fy + 1.02, dz2, 0.44, 0.04, 0.32, { col: [0.94, 0.9, 0.78, 0.28] });
        lbox(F, 'white', dx2 + 0.44, fy + 1.1, dz2 - 0.16, 0.06, 0.2, 0.06, { col: [0.95, 0.92, 0.82, 0.28] });
        lbox(F, 'emis', dx2 + 0.44, fy + 1.24, dz2 - 0.16, 0.045, 0.07, 0.045, { col: [1, 0.8, 0.36, 1] });
      }
      pChest(F, w / 2 - 1.15, d / 2 - 1.1, fy, 0, 'church');
      B.detail = false;
      groundLoot(...P3(F, 1.55, fy + 1.02, -0.35), 'church', 0.75);
      const [lx, lz] = F.P(0.8, -0.8); addLight(lx, fy + 2.1, lz, 0xffc068, 8.5, 0.8);
      if (floors > 1) { const [ux, uz] = F.P(0, 0); addLight(ux, fy + H1 + 2.0, uz, 0xffbc68, 8, 0.6); }
    }
    return { ...b, dz: d / 2 + 2.2 };
  },
  // public bathhouse with stone lower walls, timbered upper gables, twin boiler chimneys, steam lantern turret and indoor plunge pool
  bathhouse(F, r, S, h, o) {
    const { w, d, gy, fy } = h, H1 = 3.6;
    const BS = { ...S, timber: 0, dormer: 0, jetty: false };
    const b = body(F, r, BS, { ...h, enter: true, floors: 1, H1, wall: 'stone', up: 'plaster', door: [0, 1.6, 2.3], noFurnish: true, chimney: false, smokeHole: false, shape: 'gable', pitch: 1.05, rm: o.roof || (S.roofs.includes('tiles') ? 'tiles' : 'shingles') });
    // timbered upper gable trusses over the stone walls
    B.detail = 'M';
    for (const s of [-1, 1]) {
      const gx = s * (w / 2 + 0.04);
      lbox(F, 'timber', gx, b.top + 0.08, 0, 0.12, 0.18, d - 0.14, { col: [0.48, 0.36, 0.26, 1] });
      lbox(F, 'timber', gx, b.top + b.roofH * 0.5, 0, 0.1, b.roofH, 0.16, { col: [0.48, 0.36, 0.26, 1] });
      for (const sz of [-1, 1]) rodL(F, 'timber', [gx, b.top + 0.14, sz * d * 0.32], [gx, b.top + b.roofH * 0.65, 0], 0.06, [0.48, 0.36, 0.26, 1]);
    }
    // raised louvered roof-ridge steam lantern turret
    const turY = b.top + b.roofH - 0.35, turL = 3.4, turW = 1.6, turH = 1.12;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) lbox(F, 'timber', sx * (turL / 2 - 0.1), turY + turH / 2, sz * (turW / 2 - 0.1), 0.16, turH, 0.16, { col: [0.48, 0.36, 0.26, 1] });
    for (const sz of [-1, 1]) {
      lbox(F, 'white', 0, turY + turH * 0.55, sz * (turW / 2 - 0.05), turL - 0.3, turH * 0.72, 0.05, { col: DARK });
      for (let k = 0; k < 3; k++) lbox(F, 'planks', 0, turY + 0.3 + k * 0.26, sz * (turW / 2 + 0.02), turL - 0.2, 0.07, 0.1, { col: [0.58, 0.46, 0.34, 1] });
    }
    roof(F, b.rm, 'planks', 0, 0, turY + turH, turL + 0.2, turW + 0.2, 0.75, 'gable', { gcol: [0.56, 0.44, 0.32, 1], e: 0.22 });
    { const [sx, sz] = F.P(0, 0); W.chimneys.push([sx, turY + turH * 0.7, sz]); }
    B.detail = false;
    // twin smoking boiler chimneys
    for (const s of [-1, 1]) chimney(F, s * (w / 2 - 1.0), -d / 2 + 0.9, fy + H1 - 0.4, b.top + b.roofH * 0.68 + 1.35, 'brick', [0.76, 0.56, 0.46, 1]);
    // exterior firewood stack & water barrels (grounded to local terrain)
    B.detail = true;
    const fx = -w / 2 - 0.58, fz = -0.5, [wx, wz] = F.P(fx, fz), wy0 = terrainH(wx, wz);
    for (let i = 0; i < 2; i++) for (let k = 0; k < 5 - i; k++) {
      const zz = fz - 0.75 + k * 0.35 + i * 0.17;
      rodL(F, 'bark', [fx - 0.45, wy0 + 0.17 + i * 0.3, zz], [fx + 0.45, wy0 + 0.17 + i * 0.3, zz], 0.15, jit(r, [0.92, 0.82, 0.68, 1]));
    }
    addCol(wx, wz, 0.5, 0.9, F.ry, wy0, wy0 + 0.75); W.wood.push({ x: wx, z: wz, y: wy0 + 0.55 });
    for (const s of [-1, 1]) {
      const [bx, bz] = F.P(s * (w / 2 - 0.85), d / 2 + 0.58), by0 = terrainH(bx, bz);
      pBarrel(F, s * (w / 2 - 0.85), d / 2 + 0.58, by0, 'food', false);
      B.cyl('white', bx, by0 + 0.96, bz, 0.31, 0.02, 7, { col: [0.18, 0.3, 0.34, 1], top: true });
    }
    B.detail = false;
    hangSign(F, 1.55, fy + 2.95, d / 2, 'bath');
    lantern(F, -1.5, fy + 2.4, d / 2, true);
    if (h.enter) {
      B.detail = true;
      // recessed stone-rimmed steaming plunge pool (low non-blocking rim)
      const pz = -0.3, pw = 3.4, pd = 2.6, rim = 0.24;
      lbox(F, 'stone', 0, fy + 0.02, pz, pw - 0.2, 0.04, pd - 0.2, { col: [0.36, 0.42, 0.44, 0.16], skip: 'b' });
      lbox(F, 'white', 0, fy + 0.21, pz, pw - rim * 2 + 0.04, 0.04, pd - rim * 2 + 0.04, { col: [0.22, 0.58, 0.64, 0.28] });
      for (const sz of [-1, 1]) lbox(F, 'stone', 0, fy + 0.14, pz + sz * (pd / 2 - rim / 2), pw, 0.28, rim, { col: [0.78, 0.76, 0.72, 0.22], skip: 'b' });
      for (const sx of [-1, 1]) lbox(F, 'stone', sx * (pw / 2 - rim / 2), fy + 0.14, pz, rim, 0.28, pd - rim * 2, { col: [0.78, 0.76, 0.72, 0.22], skip: 'b' });
      // copper water spout at back edge of basin
      lbox(F, 'metal', 0, fy + 0.55, pz - pd / 2 + 0.06, 0.16, 0.56, 0.18, { col: [0.82, 0.5, 0.26, 0.26] });
      lbox(F, 'metal', 0, fy + 0.72, pz - pd / 2 + 0.26, 0.12, 0.1, 0.34, { col: [0.82, 0.5, 0.26, 0.26] });
      // wooden benches along left & right walls
      for (const s of [-1, 1]) {
        const bx = s * (w / 2 - 0.72);
        lbox(F, 'planks', bx, fy + 0.44, pz, 0.46, 0.08, 3.6, { col: [0.76, 0.62, 0.46, 0.24] }, true);
        for (const dz of [-1.4, 0, 1.4]) lbox(F, 'timber', bx, fy + 0.2, pz + dz, 0.36, 0.4, 0.12, { col: [0.62, 0.5, 0.38, 0.22] });
      }
      // glowing boiler hearth & copper cauldron against back wall
      const hz = -d / 2 + 0.85;
      lbox(F, 'stone', 0, fy + 0.62, hz, 1.85, 1.24, 1.0, { col: [0.68, 0.66, 0.62, 0.22] }, true);
      lbox(F, 'emis', 0, fy + 0.36, hz + 0.52, 0.85, 0.42, 0.08, { col: [1, 0.42, 0.1, 1] });
      { const [cx, cz] = F.P(0, hz); B.cyl('metal', cx, fy + 1.24, cz, 0.58, 0.52, 10, { col: [0.82, 0.48, 0.24, 0.28], top: true, r2: 0.48 }); }
      { const [fx2, fz2] = F.P(0, hz + 0.65); addLight(fx2, fy + 1.15, fz2, 0xff9248, 9, 1.15); addFire(fx2, fy + 0.2, fz2, 'hearth'); }
      { const [px, pz2] = F.P(0, pz); addLight(px, fy + 2.4, pz2, 0xffbe78, 7.5, 0.65); }
      // linen shelves & clothes chest
      const shx = -w / 2 + 0.55, shz = d / 2 - 1.55;
      lbox(F, 'planks', shx, fy + 0.95, shz, 0.38, 1.85, 1.45, { col: [0.7, 0.56, 0.42, 0.2] }, true);
      for (const hy of [0.55, 1.05, 1.52]) for (const dz of [-0.36, 0.28]) lbox(F, 'linen', shx + 0.06, fy + hy, shz + dz, 0.28, 0.2, 0.44, { col: [0.94, 0.91, 0.84, 0.26] });
      addContainer(F, shx + 0.38, fy + 0.95, shz, 'shelf', 'clothes');
      pChest(F, w / 2 - 0.95, d / 2 - 1.2, fy, 0, 'clothes');
      pBarrel(F, -w / 2 + 0.85, -d / 2 + 1.0, fy, 'food', false);
      B.detail = false;
    }
    return { ...b, mw: w + 1.2 };
  },
});
// solid steps from a raised floor's edge (local lz, the +z side) down to the ground
function stepsDown(F, lx, lz, fy, gy, wd = 1.1) {
  const stepD = 0.34, est = Math.max(2, Math.ceil((fy - gy) / 0.19));
  let gBot = gy;
  for (let k = 0; k <= est + 1; k++) {
    const [px, pz] = F.P(lx, lz + stepD * 0.5 + k * stepD);
    gBot = Math.min(gBot, terrainH(px, pz));
  }
  const n = Math.max(1, Math.ceil((fy - gBot) / 0.19)), sh = (fy - gBot) / n;
  for (let i = 1; i <= n; i++) {
    const top = fy - sh * i;
    const sz = lz + stepD * 0.5 + (i - 1) * stepD;
    const [px, pz] = F.P(lx, sz), t = terrainH(px, pz);
    if (top < t - 0.05) return i - 1;
    const bot = Math.min(t, gBot) - 0.45, h = Math.max(0.22, top - bot);
    lbox(F, 'planks', lx, bot + h * 0.5, sz, wd, h, stepD, { col: [0.65, 0.54, 0.42, 1] }, true, 'stair');
    addFloor(px, pz, wd / 2, stepD / 2 + 0.04, F.ry, top);
  }
  return n;
}
