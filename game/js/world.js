import { THREE, G, WATER, rng, vnoise, hash2, clamp, lerp, smooth, rotY, pick, fetchBin } from './core.js';
import { Builder, MATS, MATMAP, scene, addLight, psx, camera } from './gfx.js';
import { T, REGION, seedTerra, natural, forestAt, baseH, cutWater, riverDist, riverFlow, segDist, exactWaterDist, biomeAt, biomeName, seedOf, waterAround } from './terra.js';
import { regionPlan } from './gen.js';
import { initTerrain, updateTerrain } from './terrain.js';
import { startStream, streamUpdate } from './stream.js';
import { buildExtraFlora, floraFarGeos } from './flora.js';
export { T, REGION, natural, forestAt, baseH, riverDist, riverFlow, segDist, exactWaterDist, biomeAt, biomeName };

// ======================= ownership =======================
// The world is built and taken down piece by piece (a settlement, a 64 m chunk of woodland). Whatever a piece
// registers in the lists below is tagged with it while it is being built, so unloading removes exactly its things.
export let OWN = null;
class Owned extends Array {
  push(...a) { if (OWN) for (const o of a) if (o !== null && (typeof o === 'object' || typeof o === 'function')) o.own = OWN; return super.push(...a); }
}
const O = () => new Owned();
// Everything the rest of the game needs to know about the world lives here.
export const W = {
  cols: O(), floors: O(), indoor: O(), containers: O(), ground: O(), inter: O(), spawns: O(), places: O(),
  roads: O(), playerSpawns: [], dyn: O(), fields: O(), buildingsDrawn: O(), braziers: O(),
  walls: O(), chimneys: O(), crows: O(), bells: O(), animalSpawns: O(), trees: {}, bridges: O(), extraTrees: O(), extraBushes: O(), cityRects: O(), streets: O(), fires: O(), wood: O(), paint: O(), seed: 0,
  castles: O(), castle: null, bailey: null, bossAt: [0, 0], fogGate: null,
  NAVR: 0.5, plan: { seed: 0, sites: [] }, streamed: true,
  loot: {}, lootAt: {}, taken: new Set(), takenAt: {},   // opened containers' contents and picked-up placed loot, by id, with their chunk (kept across unloads and saves)
};
const OWNED = ['cols', 'floors', 'indoor', 'containers', 'ground', 'inter', 'spawns', 'places', 'dyn', 'fields', 'buildingsDrawn', 'braziers', 'walls', 'chimneys', 'crows', 'bells', 'animalSpawns', 'bridges', 'extraTrees', 'extraBushes', 'cityRects', 'streets', 'fires', 'wood', 'paint', 'castles'];
G.lights = Owned.from(G.lights);
function prune(a, own, gone) { let k = 0; for (let i = 0; i < a.length; i++) { const e = a[i]; if (e.own !== own) a[k++] = e; else if (gone) gone(e); } a.length = k; }
// take away everything a piece of the world registered
export function dropOwner(own) {
  if (!own) return;
  if (own.disposables) {
    const fns = own.disposables; own.disposables = null;
    for (const fn of fns) try { fn(); } catch (e) { console.error('dropOwner: dispose', e); }
  }
  noteTaken(own);
  unmarkOcc(own);
  for (const k of OWNED) {
    const a = W[k]; if (!a.length) continue;
    if (k === 'cols') prune(a, own, (o) => unindex(colGrid, o));
    else if (k === 'floors') prune(a, own, (o) => unindex(floorGrid, o));
    else if (k === 'indoor') prune(a, own, (o) => unindex(indoorGrid, o));
    else if (k === 'containers') prune(a, own, (c) => { if (c.items) { W.loot[c.id] = c.items; W.lootAt[c.id] = ckeyXZ(c.x, c.z); } });
    else if (k === 'ground') prune(a, own, (g) => { if (g.mesh) { scene.remove(g.mesh); g.mesh = null; } });
    else prune(a, own);
  }
  prune(G.lights, own);
  if (HOLES.size) {
    const gone = new Set();
    for (const L of HOLES.values()) for (const h of L) if (h.own === own) gone.add(h);
    for (const h of gone) removeTerrainHole(h);
  }
}
// placed loot that has been picked up since the piece was built
export function noteTaken(own) { const L = own.groundIds; if (!L) return; const here = new Set(); for (const g of W.ground) if (g.gid) here.add(g.gid); for (const id of L) if (!here.has(id)) { W.taken.add(id); W.takenAt[id] = own.groundAt?.[id] ?? 0; } }

// the builder, random stream and ground level of the piece being built (swapped by the streamer around each step)
export let B = new Builder(96);
export const STATIC = new THREE.Group();
let cid = 0;
export let R = rng(1337);
export function reseed(s) { R = rng(s); }
export let CY = 6;
export const setCY = (v) => (CY = v);
export let STYLE = null;   // building style of the place being built: 'town', 'forest', 'mountain', 'marsh', 'lake', 'poor'
export let OWNG = null;    // the group the piece's own meshes go into
const DEF = { B: new Builder(96), R: rng(1), CY: 6, own: null, style: null, group: STATIC };
export function useCtx(c) { c = c || DEF; B = c.B; R = c.R; CY = c.CY; OWN = c.own; STYLE = c.style; OWNG = c.group; }
export function keepCtx(c) { c.R = R; c.CY = CY; }
export function ownAdd(m) { (OWNG || STATIC).add(m); return m; }
export function onSiteUnload(fn) {
  if (OWN && typeof fn === 'function') (OWN.disposables || (OWN.disposables = [])).push(fn);
}
// moving things (windmill sails, the fog at a castle gate) live in the scene but go when their place unloads
export function ownScene(m, disposeFn = null) {
  scene.add(m);
  if (OWN) {
    (OWN.sceneObjs || (OWN.sceneObjs = [])).push(m);
    if (disposeFn) {
      if (m && m.userData) m.userData._customDispose = true;
      onSiteUnload(disposeFn);
    }
  }
  return m;
}

// ======================= terrain heights =======================
// Heights come from the pure land (terra.js) levelled by each region's settlements, sampled on a 4 m grid and
// cached per 64 m chunk; between samples the ground is the same two triangles the terrain mesh draws.
export const CHUNK = 64;
const HC = 4, HN = CHUNK / HC, HR = HN + 1;
export const ckey = (i, j) => i * 2097152 + j;
export const ckeyXZ = (x, z) => ckey(Math.floor(x / CHUNK), Math.floor(z / CHUNK));
// places are levelled into that land: inside each one the ground is flat at its height, easing back to the wild over its margin.
// The most important places are levelled last, so their ground wins where margins overlap; only the water channels themselves cut through
export function rawH(x, z) {
  let h = baseH(x, z);
  const pl = regionPlan(Math.floor(x / REGION), Math.floor(z / REGION)).plateaus;
  for (let i = pl.length - 1; i >= 0; i--) {
    const f = pl[i];
    const d = f.hx ? Math.max(Math.abs(x - f.x) - f.hx, Math.abs(z - f.z) - f.hz, 0) : Math.max(0, Math.hypot(x - f.x, z - f.z) - f.r);
    if (d < f.blend) h = lerp(f.h, h, smooth(0, f.blend, d));
  }
  return cutWater(x, z, h);
}
const HCACHE = new Map();
export function chunkHeights(ci, cj) {
  const k = ckey(ci, cj); let a = HCACHE.get(k);
  if (a) return a;
  a = new Float32Array(HR * HR); const x0 = ci * CHUNK, z0 = cj * CHUNK;
  for (let j = 0; j < HR; j++) for (let i = 0; i < HR; i++) a[j * HR + i] = rawH(x0 + i * HC, z0 + j * HC);
  HCACHE.set(k, a); return a;
}
export const hasHeights = (ci, cj) => HCACHE.has(ckey(ci, cj));
// forget cached heights far from a point (they come back on demand)
export function trimHeights(x, z, keep) {
  if (HCACHE.size < keep) return;
  const ci = Math.floor(x / CHUNK), cj = Math.floor(z / CHUNK);
  for (const k of HCACHE.keys()) { const i = Math.round(k / 2097152), j = k - i * 2097152; if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) > 14) HCACHE.delete(k); if (HCACHE.size < keep * 0.7) break; }
  lastK = NaN;
}
let lastK = NaN, lastA = null, flatTerrainY = null;
export function setFlatTerrain(y) { flatTerrainY = y; }
export function terrainH(x, z) {
  if (flatTerrainY !== null) return flatTerrainY;
  const fx = x / HC, fz = z / HC; let i = Math.floor(fx), j = Math.floor(fz);
  const ci = Math.floor(i / HN), cj = Math.floor(j / HN), k = ckey(ci, cj);
  let a = lastA; if (k !== lastK) { a = chunkHeights(ci, cj); lastK = k; lastA = a; }
  const u = fx - i, v = fz - j; i -= ci * HN; j -= cj * HN;
  const h00 = a[j * HR + i], h10 = a[j * HR + i + 1], h01 = a[(j + 1) * HR + i], h11 = a[(j + 1) * HR + i + 1];
  const s = u > v ? h00 + (h10 - h00) * u + (h11 - h10) * v : h00 + (h11 - h01) * u + (h01 - h00) * v;
  if (HOLES.size) { const hl = HOLES.get(k); if (hl) for (const h of hl) if (inHole(h, x, z, s)) return h.floor ? h.floor(x, z) : -50; }
  return s;
}
// the land's surface as drawn, holes ignored
export function surfaceH(x, z) {
  if (flatTerrainY !== null) return flatTerrainY;
  const fx = x / HC, fz = z / HC; let i = Math.floor(fx), j = Math.floor(fz);
  const ci = Math.floor(i / HN), cj = Math.floor(j / HN), a = chunkHeights(ci, cj);
  const u = fx - i, v = fz - j; i -= ci * HN; j -= cj * HN;
  const h00 = a[j * HR + i], h10 = a[j * HR + i + 1], h01 = a[(j + 1) * HR + i], h11 = a[(j + 1) * HR + i + 1];
  return u > v ? h00 + (h10 - h00) * u + (h11 - h10) * v : h00 + (h11 - h01) * u + (h01 - h00) * v;
}
export const isWater = (x, z) => terrainH(x, z) < WATER - 0.05;

// ---- holes in the ground (cave mouths): the terrain mesh leaves them open and terrainH reports the hole's floor ----
// hole: { x, z, r } (a disc), { poly: [[x, z], ...] }, or { bbox: [x0, z0, x1, z1], test(x, z, y) } where y is the land's
// surface there (a fine edge, e.g. where a cave's hollow breaks the surface; the terrain mesh is cut finer round it);
// optional floor(x, z) -> height inside (default far below)
const HOLES = new Map();
function inHole(h, x, z, y) {
  const b = h.box;
  if (b && (x < b[0] || x > b[2] || z < b[1] || z > b[3])) return false;
  if (h.test) return h.test(x, z, y ?? surfaceH(x, z));
  if (h.poly) { let ins = false; const p = h.poly; for (let a = 0, b = p.length - 1; a < p.length; b = a++) if ((p[a][1] > z) !== (p[b][1] > z) && x < (p[b][0] - p[a][0]) * (z - p[a][1]) / (p[b][1] - p[a][1]) + p[a][0]) ins = !ins; return ins; }
  return Math.hypot(x - h.x, z - h.z) < h.r;
}
const holeBox = (h) => { if (h.bbox) return h.bbox; if (!h.poly) return [h.x - h.r, h.z - h.r, h.x + h.r, h.z + h.r]; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of h.poly) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); } return [x0, z0, x1, z1]; };
export const terrainEvents = { changed: null };   // set by terrain.js: (x0, z0, x1, z1) -> redraw the tiles there
export function addTerrainHole(h) {
  if (OWN && !h.own) h.own = OWN;
  const [x0, z0, x1, z1] = holeBox(h); h.box = [x0, z0, x1, z1];
  for (let j = Math.floor(z0 / CHUNK); j <= Math.floor(z1 / CHUNK); j++) for (let i = Math.floor(x0 / CHUNK); i <= Math.floor(x1 / CHUNK); i++) { const k = ckey(i, j); (HOLES.get(k) || HOLES.set(k, []).get(k)).push(h); }
  terrainEvents.changed?.(x0, z0, x1, z1); return h;
}
export function removeTerrainHole(h) {
  let found = false;
  for (const [k, L] of HOLES) { const n = L.indexOf(h); if (n >= 0) { L.splice(n, 1); found = true; } if (!L.length) HOLES.delete(k); }
  if (found && h.box) terrainEvents.changed?.(...h.box);
}
// is this spot open (for the terrain mesh)?
export function holeAt(x, z, y) { const L = HOLES.get(ckeyXZ(x, z)); if (L) for (const h of L) if (inHole(h, x, z, y)) return h; return null; }
// the holes whose bounds touch a rectangle
export function holesIn(x0, z0, x1, z1) { const out = new Set(); for (let j = Math.floor(z0 / CHUNK); j <= Math.floor(z1 / CHUNK); j++) for (let i = Math.floor(x0 / CHUNK); i <= Math.floor(x1 / CHUNK); i++) { const L = HOLES.get(ckey(i, j)); if (L) for (const h of L) { const b = h.box; if (b[0] < x1 && b[2] > x0 && b[1] < z1 && b[3] > z0) out.add(h); } } return [...out]; }
export const anyHoles = () => HOLES.size > 0;

// ======================= spatial grids for colliders, floors and rooms =======================
const CG = 8;
const colGrid = new Map(), floorGrid = new Map(), indoorGrid = new Map();
const gk = (i, j) => i * 2097152 + j;
function insert(grid, o) {
  const i0 = Math.floor((o.x - o.ex) / CG), i1 = Math.floor((o.x + o.ex) / CG), j0 = Math.floor((o.z - o.ez) / CG), j1 = Math.floor((o.z + o.ez) / CG);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = gk(i, j); let L = grid.get(k); if (!L) grid.set(k, (L = [])); L.push(o); }
}
function unindex(grid, o) {
  const i0 = Math.floor((o.x - o.ex) / CG), i1 = Math.floor((o.x + o.ex) / CG), j0 = Math.floor((o.z - o.ez) / CG), j1 = Math.floor((o.z + o.ez) / CG);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = gk(i, j), L = grid.get(k); if (!L) continue; const n = L.indexOf(o); if (n >= 0) L.splice(n, 1); if (!L.length) grid.delete(k); }
}
// rooms register themselves for isIndoor as they are pushed
W.indoor.push = function (...a) { const n = Owned.prototype.push.apply(this, a); for (const o of a) { if (o.ex === undefined) { o.ex = Math.abs(o.hx * o.c) + Math.abs(o.hz * o.s); o.ez = Math.abs(o.hx * o.s) + Math.abs(o.hz * o.c); } insert(indoorGrid, o); } return n; };
export function addCol(x, z, hx, hz, ry, y0, y1, tag) {
  const c = Math.cos(ry), s = Math.sin(ry);
  const o = { x, z, hx, hz, c, s, y0, y1, ex: Math.abs(hx * c) + Math.abs(hz * s), ez: Math.abs(hx * s) + Math.abs(hz * c), stamp: 0, on: true, tag };
  W.cols.push(o); insert(colGrid, o); return o;
}
// a collider that belongs to nobody being built (monsters' lairs, the player's own things): stays until removed
export function removeCol(o) { if (!o) return; const n = W.cols.indexOf(o); if (n >= 0) W.cols.splice(n, 1); unindex(colGrid, o); }
export function addFloor(x, z, hx, hz, ry, y, upper = false) {
  const c = Math.cos(ry), s = Math.sin(ry);
  const o = { x, z, hx, hz, c, s, y, upper, ex: Math.abs(hx * c) + Math.abs(hz * s), ez: Math.abs(hx * s) + Math.abs(hz * c) };
  W.floors.push(o); insert(floorGrid, o); return o;
}
export function removeFloor(f) { if (!f) return; const n = W.floors.indexOf(f); if (n >= 0) W.floors.splice(n, 1); unindex(floorGrid, f); }
export function removeIndoor(r) { if (!r) return; const n = W.indoor.indexOf(r); if (n >= 0) W.indoor.splice(n, 1); unindex(indoorGrid, r); }
let stamp = 1;
const qOut = [];
export function queryCols(x0, z0, x1, z1) {
  stamp++; qOut.length = 0;
  const i0 = Math.floor(x0 / CG), i1 = Math.floor(x1 / CG), j0 = Math.floor(z0 / CG), j1 = Math.floor(z1 / CG);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const L = colGrid.get(gk(i, j)); if (!L) continue;
    for (const o of L) if (o.stamp !== stamp && o.on) { o.stamp = stamp; qOut.push(o); }
  }
  return qOut;
}
function inRect(o, x, z, pad = 0) { const dx = x - o.x, dz = z - o.z; const lx = dx * o.c - dz * o.s, lz = dx * o.s + dz * o.c; return Math.abs(lx) <= o.hx + pad && Math.abs(lz) <= o.hz + pad; }
export function floorAt(x, z, y) {
  const L = floorGrid.get(gk(Math.floor(x / CG), Math.floor(z / CG))); if (!L) return -1e9;
  let best = -1e9;
  if (y === undefined) {
    for (const f of L) if (!f.upper && inRect(f, x, z) && f.y > best) best = f.y;
  } else {
    const lim = y + 0.55;
    for (const f of L) if (f.y <= lim && inRect(f, x, z) && f.y > best) best = f.y;
  }
  return best;
}
// caves (caves.js) register here. Underground, a cave answers for the ground and the walls; on the surface nothing changes.
export const CAVES = [];
export function caveFloorAt(x, z, y) {
  for (const c of CAVES) {
    const b = c.bounds;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    const f = c.floorAt(x, z, y);
    if (f !== null) return f;
  }
  return null;
}
export function caveSdfAt(x, y, z) {
  let best = 4;
  for (const c of CAVES) {
    const b = c.bounds;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || y < b.y0 - 2 || y > b.y1 + 2) continue;
    const d = c.sdf(x, y, z);
    if (d < best) best = d;
  }
  return best;
}
// is a body with feet at y inside a cave here? (under the land, or in a cave mouth's hole)
export function inCaveAt(x, z, y) {
  if (y === undefined || !CAVES.length) return false;
  let t, hole, sh;
  for (const c of CAVES) {
    const b = c.bounds;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || y < b.y0 - 2.5 || y > b.y1 + 2.5) continue;
    if (t === undefined) { t = terrainH(x, z); hole = holeAt(x, z); sh = surfaceH(x, z); }
    const d = c.sdf(x, y + 0.9, z);
    const underSurf = y < sh - 0.15;
    if (t <= y + 1.2 && !hole && !(underSurf && d < 0.25)) continue;
    // Deep under hillside rock or beneath shallow cave roof, tolerate slight grazing against rough walls/props so jumping or wall-brushing never flickers inCave false
    if (d < (t > y + 2.4 ? 0.35 : underSurf ? 0.25 : 0)) return true;
  }
  return false;
}
// the ground under a point: pass the feet's height (y) where a body may be underground, so a cave's floor is found
export function groundH(x, z, y) {
  const t = terrainH(x, z);
  const fl = floorAt(x, z, y);
  if (y !== undefined && CAVES.length && (t > y + 1.2 || holeAt(x, z) || (y < surfaceH(x, z) - 0.15 && caveSdfAt(x, y + 0.9, z) < 0.25))) {
    const f = caveFloorAt(x, z, y);
    if (f !== null) return Math.max(f, fl);
  }
  return Math.max(t, fl);
}
// how far along a segment (0..1) before it runs into cave rock or uncut hillside roof (pad = rock clearance buffer, 0.05 for projectiles, ~0.30 for camera)
export function caveRay(ax, ay, az, bx, by, bz, pad = 0.05) {
  if (!CAVES.length) return 1;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-4) return 1;
  const minX = Math.min(ax, bx), maxX = Math.max(ax, bx);
  const minY = Math.min(ay, by), maxY = Math.max(ay, by);
  const minZ = Math.min(az, bz), maxZ = Math.max(az, bz);
  let nearCave = false;
  for (const c of CAVES) {
    const B = c.bounds;
    if (maxX >= B.x0 - 2 && minX <= B.x1 + 2 && maxZ >= B.z0 - 2 && minZ <= B.z1 + 2 && maxY >= B.y0 - 4 && minY <= B.y1 + 4) { nearCave = true; break; }
  }
  const s0 = ay - surfaceH(ax, az);
  if (!nearCave && s0 >= 0.2 && by >= surfaceH(bx, bz) + 0.2) return 1;
  const steps = clamp(Math.ceil(dist / 0.16), 12, 56);
  const thresh = -pad;
  const roofPad = Math.max(0.08, pad * 0.72);
  let hit = 1;
  // Prevent rays from piercing solid uncut hillside terrain (roof from below or slope from above) while allowing clean passage through cut cave mouths
  let underRoof = s0 < 0, prevT = 0, prevS = s0;
  let skinEscape = !underRoof && s0 < roofPad;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const px = ax + dx * t, py = ay + dy * t, pz = az + dz * t;
    const sh = surfaceH(px, pz), s = py - sh, inH = !!holeAt(px, pz, sh);
    if (underRoof) {
      if (s > -roofPad) {
        if (!inH) {
          let lo = prevT, hi = t;
          for (let k = 0; k < 5; k++) {
            const m = (lo + hi) * 0.5;
            const mx = ax + dx * m, my = ay + dy * m, mz = az + dz * m, msh = surfaceH(mx, mz);
            if (my - msh > -roofPad && !holeAt(mx, mz, msh)) hi = m; else lo = m;
          }
          hit = Math.min(hit, lo);
          break;
        } else if (s > 0.08) {
          underRoof = false;
          skinEscape = false;
        }
      }
    } else {
      if (skinEscape) {
        if (s >= roofPad) { skinEscape = false; prevS = s; prevT = t; continue; }
        if (s > prevS && s >= 0) { prevS = s; prevT = t; continue; }
        skinEscape = false;
      }
      if (s < roofPad && !inH) {
        let lo = prevT, hi = t;
        for (let k = 0; k < 5; k++) {
          const m = (lo + hi) * 0.5;
          const mx = ax + dx * m, my = ay + dy * m, mz = az + dz * m, msh = surfaceH(mx, mz);
          if (my - msh < roofPad && !holeAt(mx, mz, msh)) hi = m; else lo = m;
        }
        hit = Math.min(hit, lo);
        break;
      } else if (s < -0.08 && inH) {
        underRoof = true;
      }
    }
    prevS = s;
    prevT = t;
  }
  for (const c of CAVES) {
    const B = c.bounds;
    if (Math.max(ax, bx) < B.x0 || Math.min(ax, bx) > B.x1 || Math.max(az, bz) < B.z0 || Math.min(az, bz) > B.z1) continue;
    if (Math.max(ay, by) < B.y0 - 2 || Math.min(ay, by) > B.y1 + 2) continue;
    let prevD = c.sdf(ax, ay, az);
    if (prevD > 0.65 && surfaceH(ax, az) > ay - 0.08) continue;
    let prevT = 0;
    // If origin starts in the wall/ceiling padding zone (e.g. player leaning near a pillar or arch), let rays moving OUT into open air escape instead of slamming to t = 0
    let escaping = prevD > thresh;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (t >= hit) break;
      const px = ax + dx * t, py = ay + dy * t, pz = az + dz * t;
      const d = c.sdf(px, py, pz);
      const underLand = surfaceH(px, pz) > py - 0.08;
      if (escaping) {
        if (d <= thresh) { escaping = false; prevD = d; prevT = t; continue; }
        if (i <= 4 && d < -0.06 && d <= prevD + 0.005) { prevD = d; prevT = t; continue; }
        if (!underLand) { prevD = d; prevT = t; continue; }
        hit = Math.min(hit, prevT);
        break;
      }
      if (d > thresh) {
        // Ignore phantom positive SDF outside a cave mouth where rock mesh is clipped above the hillside surface
        if (!underLand) { prevD = d; prevT = t; continue; }
        // Binary-refine the crossing for millimeter-smooth camera motion with no stair-stepping
        let lo = prevT, hi = t;
        for (let k = 0; k < 5; k++) {
          const m = (lo + hi) * 0.5;
          if (c.sdf(ax + dx * m, ay + dy * m, az + dz * m) > thresh) hi = m; else lo = m;
        }
        hit = Math.min(hit, lo);
        break;
      }
      prevD = d; prevT = t;
    }
  }
  return hit;
}
// what the feet can rest on: ground, floors, and the tops of props/stairs at or below the feet
export function supportAt(x, z, y) {
  let h = groundH(x, z, y);
  const L = queryCols(x - 0.3, z - 0.3, x + 0.3, z + 0.3);
  for (const o of L) { if (o.y1 > y + 0.45 || o.y1 <= h || o.tag === 'gate') continue; if (inRect(o, x, z, 0.12)) h = o.y1; }
  return h;
}
// lowest solid ceiling overhead (stops a jump from poking through an upper floor or roof lid)
export function ceilingAt(x, z, y, h = 1.75) {
  let best = 1e9;
  const L = queryCols(x - 0.32, z - 0.32, x + 0.32, z + 0.32);
  for (const o of L) {
    if (o.tag === 'gate' || o.tag === 'stair') continue;
    // ignore thin vertical walls beside the body; only overhead lids, slabs, lintels & soffits act as ceilings
    if (o.tag === 'wall' && (o.hx < 0.36 || o.hz < 0.36)) continue;
    if (o.y0 <= y + 0.35 || o.y0 >= best) continue;
    if (o.y0 < y + h + 0.8 && inRect(o, x, z, 0.08)) best = o.y0;
  }
  if (CAVES.length) {
    let sh, inC;
    const maxY = Math.min(best, y + h + 0.8);
    for (const c of CAVES) {
      const b = c.bounds;
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || y < b.y0 - 2.5 || y > b.y1 + 2.5) continue;
      if (sh === undefined) { sh = surfaceH(x, z); inC = inCaveAt(x, z, y); }
      if (!inC && y >= sh - 0.15) continue;
      let startY = y + 0.9;
      if (c.sdf(x, startY, z) > -0.08) {
        if (c.sdf(x, y + 0.45, z) > -0.08) continue;
        startY = y + 0.45;
      }
      if (maxY <= startY) continue;
      let prevY = startY;
      for (let py = startY + 0.18; ; py += 0.18) {
        const yProbe = Math.min(py, maxY);
        if (yProbe >= best) break;
        if (c.sdf(x, yProbe, z) > -0.08) {
          let lo = prevY, hi = yProbe;
          for (let k = 0; k < 4; k++) {
            const m = (lo + hi) * 0.5;
            if (c.sdf(x, m, z) > -0.08) hi = m; else lo = m;
          }
          if (lo <= sh + 0.05) best = Math.min(best, lo);
          break;
        }
        prevY = yProbe;
        if (yProbe >= maxY) break;
      }
    }
  }
  return best;
}
export function isIndoor(x, z, y) { const L = indoorGrid.get(gk(Math.floor(x / CG), Math.floor(z / CG))); if (L) for (const r of L) if (Math.abs(x - r.x) < r.ex + 0.1 && Math.abs(z - r.z) < r.ez + 0.1 && inRect(r, x, z, -0.1) && y < r.y1) return true; return false; }
// true if (x, z) falls inside or within `pad` metres of any built building footprint (exact oriented box check)
export function nearBuilding(x, z, pad = 2.0) {
  for (const b of W.buildingsDrawn) {
    const hw = (b.w || 6) / 2 + pad, hd = (b.d || 6) / 2 + pad, rad = Math.hypot(hw, hd);
    const dx = x - b.x, dz = z - b.z;
    if (Math.abs(dx) > rad || Math.abs(dz) > rad) continue;
    const c = Math.cos(b.ry || 0), s = Math.sin(b.ry || 0);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (Math.abs(lx) < hw && Math.abs(lz) < hd) return true;
  }
  for (const r of W.indoor) {
    if (Math.abs(x - r.x) > r.ex + pad || Math.abs(z - r.z) > r.ez + pad) continue;
    if (inRect(r, x, z, pad)) return true;
  }
  return false;
}

// push a circle out of every collider it overlaps (feet at y, height h; optional ref = pre-step position to stop thin walls flipping a squeezed body outside)
export function moveCircle(p, r, y, h = 1.75, ref = null) {
  const list = queryCols(p.x - r - 1, p.z - r - 1, p.x + r + 1, p.z + r + 1);
  let hit = false;
  const rx0 = ref ? ref.x : p.x, rz0 = ref ? ref.z : p.z;
  const isWall = (o) => o.tag === 'wall' || (o.tag !== 'ceil' && o.y1 - o.y0 >= 2.0 && ((o.hx < 0.36 && o.hz >= 0.5) || (o.hz < 0.36 && o.hx >= 0.5)));
  const resolve = (o) => {
    // roof lids and ceiling caps only block vertically via ceilingAt — never teleport a jumping body horizontally out of the room
    if (o.tag === 'ceil') return;
    const stepLim = o.tag === 'stair' ? 0.44 : 0.4;
    if (o.y1 <= y + stepLim || o.y0 >= y + h - 0.02) return;
    const dx = p.x - o.x, dz = p.z - o.z;
    let lx = dx * o.c - dz * o.s, lz = dx * o.s + dz * o.c;
    const qx = clamp(lx, -o.hx, o.hx), qz = clamp(lz, -o.hz, o.hz);
    let ex = lx - qx, ez = lz - qz; const d2 = ex * ex + ez * ez;
    if (d2 >= r * r) return;
    const rdx = rx0 - o.x, rdz = rz0 - o.z;
    const rlx = rdx * o.c - rdz * o.s, rlz = rdx * o.s + rdz * o.c;
    // overhead slabs (upper floors, overhangs, chimneys starting above feet): if already underneath, never eject horizontally out through exterior walls
    if (o.y0 > y + 0.3 && !isWall(o) && Math.abs(rlx) < o.hx + 0.02 && Math.abs(rlz) < o.hz + 0.02) return;
    hit = true;
    // for thin structural walls, keep a body strictly on the side it approached from so interior props or corners can never squeeze it outside
    const thinWall = isWall(o) && ((o.hx < 0.36 && o.hz >= 0.5) || (o.hz < 0.36 && o.hx >= 0.5));
    if (thinWall && ref) {
      if (o.hx < 0.36 && o.hz >= 0.5 && Math.abs(rlz) <= o.hz + r * 0.85 && Math.abs(rlx) > 0.01) {
        const s = Math.sign(rlx);
        if (lx * s < o.hx + r) { lx = s * (o.hx + r); p.x = o.x + lx * o.c + lz * o.s; p.z = o.z - lx * o.s + lz * o.c; return; }
      }
      if (o.hz < 0.36 && o.hx >= 0.5 && Math.abs(rlx) <= o.hx + r * 0.85 && Math.abs(rlz) > 0.01) {
        const s = Math.sign(rlz);
        if (lz * s < o.hz + r) { lz = s * (o.hz + r); p.x = o.x + lx * o.c + lz * o.s; p.z = o.z - lx * o.s + lz * o.c; return; }
      }
    }
    if (d2 > 1e-9) { const d = Math.sqrt(d2); lx = qx + ex / d * r; lz = qz + ez / d * r; }
    else { const px = o.hx - Math.abs(lx), pz = o.hz - Math.abs(lz); if (px < pz) lx = Math.sign(lx || 1) * (o.hx + r); else lz = Math.sign(lz || 1) * (o.hz + r); }
    p.x = o.x + lx * o.c + lz * o.s; p.z = o.z - lx * o.s + lz * o.c;
  };
  // resolve props first and structural walls last on each pass, plus a final wall-only clamp so walls always win over interior furniture
  for (let pass = 0; pass < 2; pass++) {
    for (const o of list) if (!isWall(o)) resolve(o);
    for (const o of list) if (isWall(o)) resolve(o);
  }
  for (const o of list) if (isWall(o)) resolve(o);
  if (CAVES.length) for (const c of CAVES) { const b = c.bounds; if (p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1 && c.push(p, y, r)) hit = true; }   // cave walls
  return hit;
}
// 3D segment vs colliders (camera, line of sight). returns hit fraction 0..1
export function rayCast(ox, oy, oz, ex, ey, ez, skipThin = false) {
  const list = queryCols(Math.min(ox, ex) - 0.5, Math.min(oz, ez) - 0.5, Math.max(ox, ex) + 0.5, Math.max(oz, ez) + 0.5);
  let best = 1;
  const dx = ex - ox, dy = ey - oy, dz = ez - oz;
  for (const o of list) {
    if (o.tag === 'gate') continue;
    // Camera rays skip slim non-wall posts (cave/mine timber arches, fences, signposts) so sweeping past a post doesn't slam the camera in
    if (skipThin && o.tag !== 'wall' && o.hx < 0.28 && o.hz < 0.28) continue;
    const rx = ox - o.x, rz = oz - o.z;
    const lox = rx * o.c - rz * o.s, loz = rx * o.s + rz * o.c;
    const ldx = dx * o.c - dz * o.s, ldz = dx * o.s + dz * o.c;
    let t0 = 0, t1 = best;
    const slab = (oP, dP, mn, mx) => {
      if (Math.abs(dP) < 1e-9) return oP >= mn && oP <= mx;
      let a = (mn - oP) / dP, b = (mx - oP) / dP; if (a > b) { const t = a; a = b; b = t; }
      if (a > t0) t0 = a; if (b < t1) t1 = b; return t0 <= t1;
    };
    if (slab(lox, ldx, -o.hx, o.hx) && slab(loz, ldz, -o.hz, o.hz) && slab(oy, dy, o.y0, o.y1) && t0 < best) best = t0;
  }
  return best;
}
// True 3D line-of-sight: checks colliders (buildings/walls/dungeon slabs), cave/mine rock + uncut hillside roofs, and open hills
export function losClear(ax, ay, az, bx, by, bz) {
  if (rayCast(ax, ay, az, bx, by, bz) < 0.999) return false;
  if (CAVES.length && caveRay(ax, ay, az, bx, by, bz, 0.04) < 0.999) return false;
  const dist = Math.hypot(bx - ax, bz - az);
  if (dist > 3.5) {
    const sa = ay - terrainH(ax, az), sb = by - terrainH(bx, bz);
    if (sa > -0.1 && sb > -0.1) {
      const steps = clamp(Math.ceil(dist / 2.2), 3, 18);
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const px = ax + (bx - ax) * t, py = ay + (by - ay) * t, pz = az + (bz - az) * t;
        if (py < terrainH(px, pz) - 0.15 && !holeAt(px, pz)) return false;
      }
    }
  }
  return true;
}
function slabBetween(ax, ay, az, bx, by, bz) {
  const loY = Math.min(ay, by), hiY = Math.max(ay, by);
  if (hiY - loY < 2.2) return false;
  const checkAt = (x, z) => {
    const L = queryCols(x - 0.4, z - 0.4, x + 0.4, z + 0.4);
    for (const o of L) {
      if (o.tag === 'gate' || o.tag === 'stair') continue;
      if (o.hx < 0.7 || o.hz < 0.7 || o.y1 - o.y0 > 2.2) continue;
      if (o.y0 > loY + 0.4 && o.y1 <= hiY + 0.35 && inRect(o, x, z, 0.1)) return true;
    }
    return false;
  };
  return checkAt(ax, az) || checkAt(bx, bz);
}
// True if two foot positions occupy the same reachable space (not separated by a cave roof, underground layer, or solid floor slab)
export function sameRealm(ax, ay, az, bx, by, bz, maxDy = 8) {
  const dy = Math.abs(ay - by);
  if (dy > maxDy) return false;
  const aCave = inCaveAt(ax, az, ay), bCave = inCaveAt(bx, bz, by);
  if (aCave !== bCave) {
    // Allow genuine line-of-sight engagement right across an open cave mouth, never through solid hillside roofs
    if (dy > 4.5 || Math.hypot(ax - bx, az - bz) > 22) return false;
    return losClear(ax, ay + 1.2, az, bx, by + 1.2, bz);
  }
  if (dy > 2.2) {
    if (aCave && CAVES.length && caveRay(ax, ay + 1.1, az, bx, by + 1.1, bz, 0.04) < 0.96) return false;
    const aUnder = ay < terrainH(ax, az) - 1.5 && !holeAt(ax, az);
    const bUnder = by < terrainH(bx, bz) - 1.5 && !holeAt(bx, bz);
    if (aUnder !== bUnder) return false;
    if (slabBetween(ax, ay, az, bx, by, bz)) return false;
  }
  return true;
}

// ======================= navigation grid (0.5 m, per chunk) =======================
// Each chunk near the player rasterises its colliders and deep water; anywhere not built yet counts as blocked.
const NR = 0.5, NC = CHUNK / NR;
const NAV = new Map();
let navK = NaN, navA = null;
export function navCell(i, j) {
  const ci = Math.floor(i / NC), cj = Math.floor(j / NC), k = ckey(ci, cj);
  if (k !== navK) { navK = k; navA = NAV.get(k) || null; }
  return navA ? navA[(j - cj * NC) * NC + (i - ci * NC)] : 1;
}
export function navBlocked(x, z) { return navCell(Math.floor(x / NR), Math.floor(z / NR)) === 1; }
export const hasNav = (ci, cj) => NAV.has(ckey(ci, cj));
function navFill(nav, x0, z0, a0, b0, a1, b1) {
  const pad = 0.3;
  for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) nav[j * NC + i] = 0;
  for (const o of queryCols(x0 + a0 * NR - 1, z0 + b0 * NR - 1, x0 + (a1 + 1) * NR + 1, z0 + (b1 + 1) * NR + 1).slice()) {
    if (o.tag === 'gate' || o.tag === 'stair' || o.tag === 'ceil') continue;
    const gh = groundH(o.x, o.z);
    if (o.y1 <= gh + 0.42 || (o.y0 > gh + 1.6 && o.y0 > terrainH(o.x, o.z) + 1.6)) continue;
    const i0 = Math.max(a0, Math.floor((o.x - o.ex - pad - x0) / NR)), i1 = Math.min(a1, Math.floor((o.x + o.ex + pad - x0) / NR));
    const j0 = Math.max(b0, Math.floor((o.z - o.ez - pad - z0) / NR)), j1 = Math.min(b1, Math.floor((o.z + o.ez + pad - z0) / NR));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!nav[j * NC + i] && inRect(o, x0 + i * NR + NR / 2, z0 + j * NR + NR / 2, pad)) nav[j * NC + i] = 1;
  }
  // deep water, wherever the ground of this chunk dips below it
  const H = chunkHeights(Math.floor(x0 / CHUNK), Math.floor(z0 / CHUNK)); let lo = 1e9; for (let i = 0; i < H.length; i++) lo = Math.min(lo, H[i]);
  if (lo < WATER - 0.5) for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) if (!nav[j * NC + i] && groundH(x0 + i * NR + NR / 2, z0 + j * NR + NR / 2) < WATER - 0.9) nav[j * NC + i] = 1;
}
export function buildChunkNav(ci, cj) {
  const nav = new Uint8Array(NC * NC);
  navFill(nav, ci * CHUNK, cj * CHUNK, 0, 0, NC - 1, NC - 1);
  NAV.set(ckey(ci, cj), nav); navK = NaN;
}
export function dropChunkNav(ci, cj) { NAV.delete(ckey(ci, cj)); navK = NaN; }
// re-raster the navigation grid in a small area (after a tree falls, a door opens...)
export function refreshNav(x0, z0, x1, z1) {
  for (let cj = Math.floor(z0 / CHUNK); cj <= Math.floor(z1 / CHUNK); cj++) for (let ci = Math.floor(x0 / CHUNK); ci <= Math.floor(x1 / CHUNK); ci++) {
    const nav = NAV.get(ckey(ci, cj)); if (!nav) continue;
    const bx = ci * CHUNK, bz = cj * CHUNK;
    navFill(nav, bx, bz, clamp(Math.floor((x0 - bx) / NR), 0, NC - 1), clamp(Math.floor((z0 - bz) / NR), 0, NC - 1), clamp(Math.floor((x1 - bx) / NR), 0, NC - 1), clamp(Math.floor((z1 - bz) / NR), 0, NC - 1));
  }
}

// ======================= occupancy for scattering (4 m) and cleared ground (8 m), per chunk =======================
// Marks made by settlements as they are built; vegetation keeps off them. They are small and kept for good.
const OCC = 4, ON = CHUNK / OCC, CLR = 8, CN = CHUNK / CLR;
const OCCM = new Map(), CLRM = new Map();
const cellArr = (M, ci, cj, n, Arr = Uint8Array) => { const k = ckey(ci, cj); let a = M.get(k); if (!a) M.set(k, (a = new Arr(n * n))); return a; };
export function occMark(x0, z0, x1, z1) {
  const i0 = Math.floor(x0 / OCC), i1 = Math.floor(x1 / OCC);
  const j0 = Math.floor(z0 / OCC), j1 = Math.floor(z1 / OCC);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const ci = Math.floor(i / ON), cj = Math.floor(j / ON);
    const a = cellArr(OCCM, ci, cj, ON, Uint16Array), idx = (j - cj * ON) * ON + (i - ci * ON);
    if (a[idx] < 65535) a[idx]++;
  }
  if (OWN) (OWN.occMarks || (OWN.occMarks = [])).push([i0, j0, i1, j1]);
  if (gMask) {
    const d = gMask.image.data, pad = GMC, n = CHUNK / GMC, m = GMN * GMC / CHUNK;
    const gx0 = Math.floor((x0 - pad) / GMC), gx1 = Math.ceil((x1 + pad) / GMC);
    const gz0 = Math.floor((z0 - pad) / GMC), gz1 = Math.ceil((z1 + pad) / GMC);
    let touched = false;
    for (let cj = Math.floor(gz0 / n); cj <= Math.floor(gz1 / n); cj++) {
      const tj = ((cj % m) + m) % m;
      for (let ci = Math.floor(gx0 / n); ci <= Math.floor(gx1 / n); ci++) {
        const tile = tj * m + (((ci % m) + m) % m);
        if (gOwn.get(tile) !== ckey(ci, cj)) continue;
        const cz0 = Math.max(gz0, cj * n), cz1 = Math.min(gz1, (cj + 1) * n - 1);
        const cx0 = Math.max(gx0, ci * n), cx1 = Math.min(gx1, (ci + 1) * n - 1);
        for (let gz = cz0; gz <= cz1; gz++) {
          const rz = ((gz % GMN) + GMN) % GMN;
          for (let gx = cx0; gx <= cx1; gx++) {
            const k = (rz * GMN + (((gx % GMN) + GMN) % GMN)) * 4;
            d[k] = d[k + 1] = d[k + 2] = d[k + 3] = 0;
          }
        }
        gStale.add(tile);
        touched = true;
      }
    }
    if (touched) gDirty = true;
  }
}
function unmarkOcc(own) {
  const marks = own.occMarks;
  if (!marks || !marks.length) return;
  own.occMarks = null;
  const m = GMN * GMC / CHUNK;
  for (const [i0, j0, i1, j1] of marks) {
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const ci = Math.floor(i / ON), cj = Math.floor(j / ON);
      const a = OCCM.get(ckey(ci, cj));
      if (!a) continue;
      const idx = (j - cj * ON) * ON + (i - ci * ON);
      if (a[idx] > 0) a[idx]--;
    }
    if (gMask) {
      for (let cj = Math.floor((j0 * OCC - GMC) / CHUNK); cj <= Math.floor(((j1 + 1) * OCC + GMC) / CHUNK); cj++) {
        const tj = ((cj % m) + m) % m;
        for (let ci = Math.floor((i0 * OCC - GMC) / CHUNK); ci <= Math.floor(((i1 + 1) * OCC + GMC) / CHUNK); ci++) {
          const tile = tj * m + (((ci % m) + m) % m);
          if (gOwn.get(tile) === ckey(ci, cj)) gStale.add(tile);
        }
      }
    }
  }
}
export function clearMark(x, z, r) {
  for (let j = Math.floor((z - r) / CLR); j <= Math.floor((z + r) / CLR); j++) for (let i = Math.floor((x - r) / CLR); i <= Math.floor((x + r) / CLR); i++) {
    if (Math.hypot(i * CLR + CLR / 2 - x, j * CLR + CLR / 2 - z) >= r) continue;
    const ci = Math.floor(i / CN), cj = Math.floor(j / CN); cellArr(CLRM, ci, cj, CN)[(j - cj * CN) * CN + (i - ci * CN)] = 1;
  }
}
const clearAt = (x, z) => { const i = Math.floor(x / CLR), j = Math.floor(z / CLR), ci = Math.floor(i / CN), cj = Math.floor(j / CN), a = CLRM.get(ckey(ci, cj)); return a ? a[(j - cj * CN) * CN + (i - ci * CN)] : 0; };
export const occAt = (x, z) => { const i = Math.floor(x / OCC), j = Math.floor(z / OCC), ci = Math.floor(i / ON), cj = Math.floor(j / ON), a = OCCM.get(ckey(ci, cj)); return a ? a[(j - cj * ON) * ON + (i - ci * ON)] : 0; };

// ======================= roads (indexed in 32 m cells as regions plan them) =======================
const RG = 32;
const roadGrid = new Map();
export function indexRoads(list, own) {
  for (const rd of list) for (let i = 0; i < rd.length - 1; i++) {
    const a = rd[i], b = rd[i + 1], pad = 12;
    const i0 = Math.floor((Math.min(a[0], b[0]) - pad) / RG), i1 = Math.floor((Math.max(a[0], b[0]) + pad) / RG);
    const j0 = Math.floor((Math.min(a[1], b[1]) - pad) / RG), j1 = Math.floor((Math.max(a[1], b[1]) + pad) / RG);
    for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) { const key = gk(k, j); let L = roadGrid.get(key); if (!L) roadGrid.set(key, (L = [])); L.push([a, b, own]); }
  }
}
export function unindexRoads(own) { for (const [k, L] of roadGrid) { const M = L.filter((s) => s[2] !== own); if (M.length) roadGrid.set(k, M); else roadGrid.delete(k); } }
// distance to the nearest road (capped at about 12 m beyond which roads are not indexed)
export function roadDist(x, z) {
  const L = roadGrid.get(gk(Math.floor(x / RG), Math.floor(z / RG)));
  let d = 1e9; if (L) for (const s of L) d = Math.min(d, segDist(x, z, s[0], s[1])); return d;
}

// ======================= helpers for building in a local frame =======================
export function frame(x, z, ry) { const c = Math.cos(ry), s = Math.sin(ry); return { x, z, ry, c, s, P: (lx, lz) => { const [wx, wz] = rotY(lx, lz, c, s); return [x + wx, z + wz]; } }; }
export function lbox(F, mat, lx, y, lz, sx, sy, sz, o = {}, solid = false, tag) {
  const [wx, wz] = F.P(lx, lz); const ry = F.ry + (o.rot || 0);
  B.box(mat, wx, y, wz, sx, sy, sz, ry, o);
  if (solid) return addCol(wx, wz, sx / 2, sz / 2, ry, y - sy / 2, y + sy / 2, tag);
}
export const PLASTER = [[1, 0.97, 0.9], [0.95, 0.86, 0.72], [0.92, 0.92, 0.9], [0.98, 0.88, 0.84], [0.86, 0.8, 0.7], [0.9, 0.84, 0.76]];
export const DARK = [0.08, 0.07, 0.06, 1];

export function addContainer(F, lx, y, lz, kind, table, extra = {}) {
  const [x, z] = F.P(lx, lz);
  const K = CONT[kind];
  // ids follow the order a place is built in, so a rebuilt place finds what was taken from it before
  const id = OWN ? OWN.id + ':c' + (OWN.nc = (OWN.nc || 0) + 1) : 'c' + (cid++);
  const c = { id, x, y, z, kind, name: K.name, w: K.w, h: K.h, table, items: W.loot[id] || null, seed: Math.floor(R() * 1e9), ...extra };
  W.containers.push(c);
  W.inter.push({ x, y: y + 0.4, z, r: 1.7, kind: 'container', ref: c, label: 'Search ' + K.name });
  return c;
}

// ======================= Souls-style one-way-unlockable dungeon / mine / cave shortcuts =======================
// Builds a paired lift / mine hoist / rope-hoist station at both `top` (near entrance) and `bot` (deep inside).
// Locked from the entrance until released from deep within; once unlocked, persists in G.unlockedDoors and allows
// two-way traversal between entrance and deep area.
export function buildShortcutMesh(style, unlocked, lit = unlocked) {
  const grp = new THREE.Group();
  const frameB = new Builder(), lockB = new Builder(), openB = new Builder();
  const IRON = [0.28, 0.30, 0.34, 0.35], IRON2 = [0.38, 0.40, 0.44, 0.4], WOOD = [0.46, 0.34, 0.22, 0.4], ROPE = [0.64, 0.54, 0.36, 0.45], BRASS = [0.76, 0.60, 0.24, 0.5];
  if (style === 'lift') {
    frameB.box('stone', 0, -0.06, 0, 2.2, 0.68, 1.5, 0, { col: [0.46, 0.44, 0.42, 0.3] });
    for (const sx of [-0.95, 0.95]) {
      frameB.box('metal', sx, 1.65, -0.52, 0.14, 3.0, 0.14, 0, { col: IRON });
      frameB.box('metal', sx, 1.65, 0.52, 0.14, 3.0, 0.14, 0, { col: IRON });
      frameB.box('metal', sx, 1.65, 0, 0.08, 2.78, 0.90, 0, { col: IRON });
    }
    frameB.box('metal', 0, 3.12, 0, 2.15, 0.20, 1.25, 0, { col: IRON2 });
    frameB.cyl('metal', 0, 2.86, 0, 0.34, 0.22, 10, { top: true, col: IRON2 });
    frameB.box('stone', 1.25, 0.55, 0.35, 0.36, 1.1, 0.36, 0, { col: [0.52, 0.50, 0.48, 0.3] });
    for (let i = -3; i <= 3; i++) lockB.box('metal', i * 0.24, 1.65, 0.52, 0.06, 2.8, 0.06, 0, { col: IRON2 });
    for (const hy of [0.8, 1.65, 2.5]) lockB.box('metal', 0, hy, 0.52, 1.85, 0.08, 0.08, 0, { col: IRON2 });
    lockB.box('metal', 1.25, 1.38, 0.35, 0.06, 0.65, 0.06, 0, { col: BRASS });
    openB.box('metal', 0, 0.30, 0, 1.72, 0.08, 1.12, 0, { col: IRON2 });
    for (const sx of [-0.42, 0.42]) openB.box('metal', sx, 1.68, -0.1, 0.07, 2.75, 0.07, 0, { col: IRON2 });
    openB.box('metal', 1.25, 1.15, 0.62, 0.06, 0.06, 0.62, 0, { col: BRASS });
  } else if (style === 'hoist') {
    frameB.box('planks', 0, -0.10, 0, 2.1, 0.60, 1.4, 0, { col: WOOD });
    for (const sx of [-0.92, 0.92]) frameB.box('timber', sx, 1.55, 0, 0.20, 3.0, 0.20, 0, { col: WOOD });
    frameB.box('timber', 0, 3.02, 0, 2.25, 0.22, 0.26, 0, { col: WOOD });
    frameB.cyl('timber', 0, 2.48, 0, 0.22, 1.7, 8, { top: true, col: [0.54, 0.40, 0.26, 0.4] });
    frameB.box('metal', 1.08, 1.45, 0.22, 0.14, 0.72, 0.14, 0, { col: IRON2 });
    lockB.box('timber', 0, 1.35, 0.28, 1.95, 0.18, 0.14, 0, { col: WOOD });
    lockB.box('metal', 0, 1.35, 0.36, 0.36, 0.28, 0.10, 0, { col: IRON2 });
    openB.box('metal', 0, 1.85, 0, 0.06, 2.1, 0.06, 0, { col: IRON2 });
    openB.box('planks', 0, 0.45, 0, 1.25, 0.56, 0.92, 0, { col: WOOD });
    for (const sx of [-0.58, 0.58]) openB.box('metal', sx, 0.88, 0, 0.05, 0.42, 0.86, 0, { col: IRON2 });
  } else {
    frameB.box('stone', 0, -0.10, 0, 1.7, 0.60, 1.2, 0, { col: [0.46, 0.44, 0.42, 0.3] });
    for (const sx of [-0.72, 0.72]) frameB.box('timber', sx, 1.45, 0, 0.18, 2.8, 0.18, 0, { col: WOOD });
    frameB.box('timber', 0, 2.82, 0, 1.85, 0.20, 0.22, 0, { col: WOOD });
    frameB.box('metal', 0, 2.66, 0.14, 0.26, 0.18, 0.18, 0, { col: IRON2 });
    lockB.box('timber', 0, 1.25, 0.16, 1.5, 0.14, 0.12, 0, { col: WOOD });
    lockB.box('timber', 0, 1.85, 0.16, 1.5, 0.14, 0.12, 0, { col: WOOD });
    openB.cyl('white', 0, 0.20, 0.14, 0.045, 2.46, 6, { col: ROPE });
    for (let k = 0; k < 5; k++) openB.box('white', 0, 0.55 + k * 0.42, 0.14, 0.11, 0.09, 0.11, k * 0.6, { col: ROPE });
    openB.cyl('white', 0.38, 0.24, 0.22, 0.24, 0.14, 8, { top: true, col: ROPE });
  }
  const addBuilt = (B0) => {
    const sub = new THREE.Group();
    B0.build(sub);
    grp.add(sub);
    return sub;
  };
  addBuilt(frameB);
  const lockGrp = addBuilt(lockB);
  const openGrp = addBuilt(openB);
  const lampY = style === 'rope' ? 2.52 : 2.74;
  const lampMat = new THREE.MeshBasicMaterial({ color: lit ? 0xffb44a : 0x2e2620 });
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.22), lampMat);
  lamp.position.set(style === 'rope' ? -0.58 : -0.78, lampY, 0.32);
  grp.add(lamp);
  lockGrp.visible = !unlocked;
  openGrp.visible = unlocked;
  return { grp, lockGrp, openGrp, lampMat, lampY };
}

export function addShortcutPair(opt) {
  const { id, style = 'lift', top, bot, name = 'Shortcut' } = opt;
  const unlocked0 = !!(G.unlockedDoors && G.unlockedDoors.has(id));
  const cleanups = [];
  const mkNode = (pt, isUnlockSide, dstPt, label, lockedLabel, unlockLabel) => {
    // Deep/unlock side keeps its warm lantern lit even before unlocking so players spot the escape hoist in dark caverns
    const lit0 = unlocked0 || isUnlockSide;
    const built = buildShortcutMesh(style, unlocked0, lit0);
    built.grp.position.set(pt.x, pt.y, pt.z);
    built.grp.rotation.y = pt.ry || 0;
    ownScene(built.grp);
    const lx = pt.x + Math.sin(pt.ry || 0) * 0.65, lz = pt.z + Math.cos(pt.ry || 0) * 0.65;
    const light = addLight(lx, pt.y + built.lampY - 0.1, lz, 0xffa842, 11, 1.05, true);
    light.on = lit0;
    W.braziers.push(light);
    const cx = pt.x - Math.sin(pt.ry || 0) * 0.35, cz = pt.z - Math.cos(pt.ry || 0) * 0.35;
    const col = addCol(cx, cz, 0.95, 0.35, pt.ry || 0, pt.y, pt.y + 2.8);
    const node = {
      x: pt.x + Math.sin(pt.ry || 0) * 0.55,
      y: pt.y + 1.1,
      z: pt.z + Math.cos(pt.ry || 0) * 0.55,
      r: 2.35,
      kind: 'shortcut',
      id,
      name,
      style,
      isUnlockSide,
      unlocked: unlocked0,
      label,
      lockedLabel,
      unlockLabel,
      dst: {
        x: dstPt.landX ?? (dstPt.x + Math.sin(dstPt.ry || 0) * 1.55),
        y: dstPt.landY ?? dstPt.y,
        z: dstPt.landZ ?? (dstPt.z + Math.cos(dstPt.ry || 0) * 1.55),
        yaw: dstPt.landYaw ?? (dstPt.ry || 0),
        destName: dstPt.destName || name,
      },
      _sync: (on) => {
        node.unlocked = on;
        built.lockGrp.visible = !on;
        built.openGrp.visible = on;
        const lit = on || isUnlockSide;
        built.lampMat.color.setHex(lit ? 0xffb44a : 0x2e2620);
        light.on = lit;
      },
    };
    W.inter.push(node);
    cleanups.push(() => {
      scene.remove(built.grp);
      built.grp.traverse((o) => { if (o.geometry) o.geometry.dispose?.(); });
      built.lampMat.dispose?.();
      removeCol(col);
      const li = G.lights.indexOf(light); if (li >= 0) G.lights.splice(li, 1);
      const bi = W.braziers.indexOf(light); if (bi >= 0) W.braziers.splice(bi, 1);
      const ii = W.inter.indexOf(node); if (ii >= 0) W.inter.splice(ii, 1);
    });
    return node;
  };
  const topNode = mkNode(
    top, false, bot,
    opt.toBotLabel || ('Take ' + name),
    opt.lockedLabel || (name + ' (locked from below)'),
    opt.unlockLabel || ('Unlock ' + name),
  );
  const botNode = mkNode(
    bot, true, top,
    opt.toTopLabel || ('Return to entrance (' + name + ')'),
    opt.lockedLabel || (name + ' (locked)'),
    opt.unlockLabel || ('Release winch — unlock ' + name),
  );
  const doUnlock = () => {
    topNode._sync(true);
    botNode._sync(true);
    G.unlockedDoors = G.unlockedDoors || new Set();
    G.unlockedDoors.add(id);
    G.onDoorUnlocked?.(id);
  };
  topNode.unlock = doUnlock;
  botNode.unlock = doUnlock;
  let disposed = false;
  const dispose = () => { if (disposed) return; disposed = true; for (const fn of cleanups) fn(); };
  onSiteUnload(dispose);
  return { topNode, botNode, dispose };
}
const CONT = {
  chest: { name: 'Chest', w: 6, h: 4 }, crate: { name: 'Crate', w: 5, h: 4 }, barrel: { name: 'Barrel', w: 4, h: 3 },
  wardrobe: { name: 'Wardrobe', w: 5, h: 5 }, sack: { name: 'Sack', w: 3, h: 3 }, shelf: { name: 'Shelf', w: 6, h: 2 },
  rack: { name: 'Weapon Rack', w: 6, h: 3 }, coffin: { name: 'Sarcophagus', w: 6, h: 3 }, box: { name: 'Offering Box', w: 3, h: 2 },
};
export function groundLoot(x, y, z, table, chance = 1) {
  if (R() >= chance) return;
  const ry = R() * 6.28, seed = Math.floor(R() * 1e9), gid = OWN ? OWN.id + ':g' + (OWN.ng = (OWN.ng || 0) + 1) : null;
  if (gid && W.taken.has(gid)) return;
  W.ground.push({ x, y, z, ry, table, seed, item: null, mesh: null, gid }); if (gid) { (OWN.groundIds || (OWN.groundIds = [])).push(gid); (OWN.groundAt || (OWN.groundAt = {}))[gid] = ckeyXZ(x, z); }
}
export function groundItem(x, y, z, type, opts) {
  const ry = R() * 6.28, gid = OWN ? OWN.id + ':g' + (OWN.ng = (OWN.ng || 0) + 1) : null;
  if (gid && W.taken.has(gid)) return;
  W.ground.push({ x, y, z, ry, type, opts, item: null, mesh: null, gid }); if (gid) { (OWN.groundIds || (OWN.groundIds = [])).push(gid); (OWN.groundAt || (OWN.groundAt = {}))[gid] = ckeyXZ(x, z); }
}

// furniture pieces (local frame F, floor at fy)
export function pChest(F, lx, lz, fy, rot, table) {
  lbox(F, 'planks', lx, fy + 0.3, lz, 0.95, 0.6, 0.6, { rot, col: [0.85, 0.7, 0.55, 0.3] }, true);
  lbox(F, 'white', lx, fy + 0.62, lz, 0.98, 0.06, 0.62, { rot, col: [0.25, 0.25, 0.27, 0.3] });
  addContainer(F, lx, fy + 0.3, lz, 'chest', table);
}
export function pCrate(F, lx, lz, fy, table, cont = true) {
  lbox(F, 'planks', lx, fy + 0.36, lz, 0.75, 0.72, 0.75, { rot: R() * 0.5, col: [0.95, 0.85, 0.7, 0.3] }, true);
  if (cont) addContainer(F, lx, fy + 0.4, lz, 'crate', table);
}
export function pBarrel(F, lx, lz, fy, table, cont = true) {
  const [x, z] = F.P(lx, lz);
  B.cyl('planks', x, fy, z, 0.36, 0.95, 7, { col: [0.8, 0.62, 0.45, 0.3], top: true });
  B.cyl('white', x, fy + 0.2, z, 0.375, 0.06, 7, { col: [0.2, 0.2, 0.22, 0.3] });
  B.cyl('white', x, fy + 0.72, z, 0.375, 0.06, 7, { col: [0.2, 0.2, 0.22, 0.3] });
  addCol(x, z, 0.36, 0.36, 0, fy, fy + 0.95);
  if (cont) addContainer(F, lx, fy + 0.5, lz, 'barrel', table);
}
export function pTable(F, lx, lz, fy, rot = 0, loot) {
  lbox(F, 'planks', lx, fy + 0.76, lz, 1.5, 0.08, 0.85, { rot, col: [0.9, 0.75, 0.6, 0.3] }, false);
  for (const [a, b] of [[-0.65, -0.35], [0.65, -0.35], [0.65, 0.35], [-0.65, 0.35]]) {
    const [ax, az] = rotY(a, b, Math.cos(rot), Math.sin(rot)); lbox(F, 'timber', lx + ax, fy + 0.37, lz + az, 0.08, 0.74, 0.08, { col: [1, 1, 1, 0.3] });
  }
  const [x, z] = F.P(lx, lz); addCol(x, z, 0.75, 0.45, F.ry + rot, fy, fy + 0.8);
  if (loot) groundLoot(x + (R() - 0.5) * 0.6, fy + 0.8, z + (R() - 0.5) * 0.3, loot, 0.6);
}
export function pBed(F, lx, lz, fy, rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const [bx, bz] = rotY(0, 0.15, c, s), [px, pz] = rotY(0, -0.75, c, s);
  lbox(F, 'planks', lx, fy + 0.22, lz, 1.0, 0.44, 2.0, { rot, col: [0.8, 0.65, 0.5, 0.3] }, true);
  lbox(F, 'white', lx + bx, fy + 0.47, lz + bz, 0.92, 0.08, 1.6, { rot, col: [0.55 + R() * 0.2, 0.3, 0.22, 0.3] });
  lbox(F, 'white', lx + px, fy + 0.5, lz + pz, 0.7, 0.12, 0.35, { rot, col: [0.85, 0.8, 0.7, 0.3] });
}
export function pFireplace(F, lx, lz, fy, rot, lit) {
  lbox(F, 'stone', lx, fy + 0.8, lz, 1.6, 1.6, 0.7, { rot, col: [0.8, 0.8, 0.8, 0.3] }, true);
  lbox(F, 'white', lx + 0.37 * Math.sin(rot), fy + 0.45, lz + 0.37 * Math.cos(rot), 0.9, 0.7, 0.04, { rot, col: [0.04, 0.03, 0.03, 0.2] });
  if (lit) {
    const [x, z] = F.P(lx + 0.5 * Math.sin(rot), lz + 0.5 * Math.cos(rot));
    B.box('emis', x, fy + 0.2, z, 0.6, 0.15, 0.3, F.ry + rot, { col: [1, 0.45, 0.1, 1] });
    addLight(x, fy + 0.8, z, 0xff8a3a, 7, 1.1); addFire(x, fy, z, 'hearth');
  }
}

// ======================= houses =======================
// o: {x, z, w, d, ry, floors (1-3), enter, roof, wall, wall2 (upper storeys), timber, kind, loot, gable ('side'|'front'), flowers, lantern}
// a timber surround, a stone sill and a cross mullion; side = 0 for a window on the +z face, +-1 for the x faces
const FR = [0.32, 0.24, 0.17, 1];
function winFrame(F, p, y, at, side) {
  const P = (u, n) => (side ? [at + side * n, u] : [u, at + n]);
  const bx = (u, yy, n, su, sy, sn, mat, col) => { const [lx, lz] = P(u, n); lbox(F, mat, lx, yy, lz, side ? sn : su, sy, side ? su : sn, { col }); };
  bx(p, y + 0.49, 0.02, 0.95, 0.12, 0.08, 'timber', FR);
  bx(p, y - 0.48, 0.05, 1.0, 0.09, 0.16, 'stone', [0.78, 0.76, 0.72, 1]);
  for (const s of [-1, 1]) bx(p + s * 0.42, y - 0.0025, 0.02, 0.1, 0.865, 0.08, 'timber', FR);
  bx(p, y, 0.015, 0.05, 0.85, 0.05, 'timber', FR); bx(p, y + 0.06, 0.027, 0.74, 0.05, 0.05, 'timber', FR);
}
export function house(o) {
  if (STYLE && o.style === undefined) o.style = STYLE;
  const { x, z, w, d, ry } = o; const F = frame(x, z, ry);
  const floors = o.floors ?? 1, H1 = o.H1 ?? 3.2, H2 = 2.6, t = 0.35, J = 0.5;
  let gy = -1e9, lo = 1e9;
  for (const [a, b] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [0, 0], [0, d / 2], [0, -d / 2], [-w / 2, 0], [w / 2, 0]]) {
    const [px, pz] = F.P(a, b), th = terrainH(px, pz); gy = Math.max(gy, th); lo = Math.min(lo, th);
  }
  const fy = gy + 0.3, wm = o.wall || 'plaster', wm2 = o.wall2 || wm;
  const pc = o.pc || pick(R, PLASTER); const ext = wm === 'plaster' ? [...pc, 1] : [0.95, 0.93, 0.9, 1];
  const ext2 = wm2 === wm ? ext : wm2 === 'plaster' ? [...pick(R, PLASTER), 1] : [0.95, 0.93, 0.9, 1];
  const inn = [ext[0] * 0.75, ext[1] * 0.75, ext[2] * 0.75, 0.1];
  const rm = o.roof || (() => { const q = R(); return q < 0.42 ? 'thatch' : q < 0.72 ? 'tiles' : q < 0.88 ? 'shingles' : 'slate'; })();
  const pTop = fy - 0.01, pBot = Math.min(gy - 2.3, lo - 1.2), pH = pTop - pBot;
  lbox(F, 'stone', 0, pBot + pH / 2, 0, w + 0.2, pH, d + 0.2, { col: [0.75, 0.75, 0.72, 1] });   // closed on top, 1 cm under the floor, buried below lowest slope corner
  const enter = !!o.enter;
  const dx = o.doorX ?? (enter ? clamp((R() - 0.5) * (w - 3.4), -(w / 2 - 1.6), w / 2 - 1.6) : 0), dw = o.dw ?? 1.6, dh = o.dh ?? 2.3;
  const wy = fy + H1 / 2, upN = floors - 1;
  const top = fy + H1 + (upN ? upN * H2 : 0.2), dTop = d + J * upN, zTop = J * upN / 2;
  const front = o.gable === 'front';
  const roofH = front ? Math.min(w * 0.62, 4.8) : Math.min(dTop * 0.45, 4.2);
  const upper = (k, fc) => lbox(F, wm2, 0, fy + H1 + (k - 0.5) * H2, J * k / 2, w + 0.1, H2, d + J * k, { fcol: fc, col: ext2 });
  if (enter) {
    lbox(F, 'planks', 0, fy - 0.02, 0, w - 2 * t, 0.04, d - 2 * t, { skip: 'b', col: [0.75, 0.7, 0.62, 0.1] });
    const hw = (lx, lz, sx, sz, fc, colSz = sz) => {
      lbox(F, wm, lx, wy, lz, sx, H1, sz, { fcol: fc, col: ext });
      const [wx, wz] = F.P(lx, lz); addCol(wx, wz, sx / 2, colSz / 2, ry, fy - 0.2, fy + H1 + 0.55, 'wall');
    };
    hw(0, -d / 2 + t / 2, w, t, { f: inn });
    hw(-w / 2 + t / 2, 0, t, d - 2 * t, { r: inn }, d);
    hw(w / 2 - t / 2, 0, t, d - 2 * t, { l: inn }, d);
    const L1 = dx - dw / 2 + w / 2, L2 = w / 2 - dx - dw / 2;
    if (L1 > 0.05) hw(-w / 2 + L1 / 2, d / 2 - t / 2, L1, t, { k: inn });
    if (L2 > 0.05) hw(w / 2 - L2 / 2, d / 2 - t / 2, L2, t, { k: inn });
    lbox(F, wm, dx, fy + dh + (H1 - dh) / 2, d / 2 - t / 2, dw, H1 - dh, t, { fcol: { k: inn, b: inn }, col: ext });
    if (H1 > dh + 0.05) { const [wx, wz] = F.P(dx, d / 2 - t / 2); addCol(wx, wz, dw / 2, t / 2, ry, fy + dh, fy + H1 + 0.55, 'ceil'); }
    B.detail = true; lbox(F, 'planks', dx - dw / 2 + 0.05, fy + dh / 2, d / 2 - t - 0.7, 0.07, dh - 0.05, 1.45, { col: [0.7, 0.55, 0.42, 0.2] }); B.detail = false;
    if (upN) { upper(1, { b: inn }); for (let k = 2; k <= upN; k++) upper(k); }
    else lbox(F, 'planks', 0, fy + H1 + 0.1, 0, w, 0.2, d, { fcol: { b: [0.5, 0.42, 0.35, 0.1] }, col: [0.6, 0.5, 0.4, 1] });
    lbox(F, 'stone', 0, fy + H1 + 1, 0, w, 2, d, { skip: 'tbfklr' }, true, 'ceil');
    addFloor(x, z, w / 2 - 0.05, d / 2 - 0.05, ry, fy);
    const ir = { x, z, hx: w / 2, hz: d / 2, c: Math.cos(ry), s: Math.sin(ry), y1: fy + H1 }; ir.ex = Math.abs(ir.hx * ir.c) + Math.abs(ir.hz * ir.s); ir.ez = Math.abs(ir.hx * ir.s) + Math.abs(ir.hz * ir.c);
    W.indoor.push(ir);
    const dt = terrainH(...F.P(dx, d / 2 + 0.35)), stTop = fy - 0.02, stBot = Math.min(gy - 0.45, dt - 0.8), stH = stTop - stBot;
    lbox(F, 'stone', dx, stBot + stH / 2, d / 2 + 0.35, dw + 0.4, stH, 0.7, { col: [0.7, 0.7, 0.68, 1] });
    furnish(F, w, d, fy, dx, o.kind || 'house', o.loot || 'house');
  } else {
    lbox(F, wm, 0, wy, 0, w, H1, d, { col: ext, skip: 'b' });
    if (upN) for (let k = 1; k <= upN; k++) upper(k);
    else lbox(F, 'planks', 0, fy + H1 + 0.1, 0, w, 0.2, d, { col: [0.6, 0.5, 0.4, 1], skip: 't' });
    lbox(F, 'planks', dx, fy + 1.1, d / 2 + 0.04, 1.3, 2.2, 0.08, { col: [0.56, 0.42, 0.30, 1] });
    for (const s of [-1, 1]) lbox(F, 'timber', dx + s * 0.68, fy + 1.1, d / 2 + 0.06, 0.12, 2.24, 0.12, { col: [0.42, 0.32, 0.22, 1] });
    lbox(F, 'timber', dx, fy + 2.24, d / 2 + 0.06, 1.52, 0.12, 0.14, { col: [0.42, 0.32, 0.22, 1] });
    addCol(x, z, w / 2, d / 2, ry, gy - 2, top + roofH);
  }
  // roof (match upper-storey width w + 0.1 when upN > 0 so side eaves never clip upper walls)
  const wTop = upN ? w + 0.1 : w;
  const [rx, rz] = F.P(0, zTop), rcol = rm === 'thatch' ? [0.9, 0.85, 0.8, 1] : rm === 'slate' ? [0.9, 0.92, 0.95, 1] : [0.95, 0.9, 0.9, 1];
  if (front) B.roof(rm, wm2, rx, top, rz, dTop, wTop, roofH, ry + Math.PI / 2, { oh: 0.5, col: rcol, gcol: ext2 });
  else B.roof(rm, wm2, rx, top, rz, wTop, dTop, roofH, ry, { oh: 0.55, col: rcol, gcol: ext2 });
  // half timbering
  B.detail = 'M';
  if (o.timber ?? R() < 0.75) {
    const st = [];
    if (wm === 'plaster') st.push([fy, H1, d, 0]);
    if (wm2 === 'plaster') for (let k = 1; k <= upN; k++) st.push([fy + H1 + (k - 1) * H2, H2, d + J * k, J * k / 2]);
    if (st.length) beams(F, w, st, fy, enter ? dx : 0, dw);
  }
  // windows, shutters, flower boxes
  const winY = fy + 1.5, wins = [], DK = [0.08, 0.07, 0.06, 1], SH = [0.6, 0.45, 0.32, 1];
  for (const sx of [-1, 1]) { const wx = sx * (w / 2 - 1.3); if (Math.abs(wx - dx) > dw / 2 + 0.9 && w > 4.5) wins.push(['f', wx]); }
  wins.push(['l', 0], ['r', 0]);
  for (const [face, p] of wins) {
    if (face === 'f') {
      lbox(F, 'white', p, winY, d / 2 + 0.03, 0.75, 0.85, 0.06, { col: DK }); winFrame(F, p, winY, d / 2 + 0.06, 0); lbox(F, 'planks', p - 0.62, winY, d / 2 + 0.09, 0.38, 0.92, 0.05, { col: SH }); lbox(F, 'planks', p + 0.62, winY, d / 2 + 0.09, 0.38, 0.92, 0.05, { col: SH });
      if (R() < (o.flowers ?? 0.15)) { lbox(F, 'planks', p, winY - 0.56, d / 2 + 0.17, 0.92, 0.18, 0.28, { col: [0.55, 0.4, 0.3, 1] }); const fc = pick(R, FLOWERS); for (let i = 0; i < 4; i++) { lbox(F, 'leaves', p - 0.3 + i * 0.2, winY - 0.4, d / 2 + 0.17, 0.2, 0.16, 0.2, { col: [0.55, 0.8, 0.45, 1] }); lbox(F, 'white', p - 0.3 + i * 0.2, winY - 0.3, d / 2 + 0.2, 0.11, 0.1, 0.11, { col: fc }); } }
    } else { const sx = face === 'l' ? -1 : 1; lbox(F, 'white', sx * (w / 2 + 0.03), winY, p, 0.06, 0.85, 0.75, { col: DK }); winFrame(F, p, winY, sx * (w / 2 + 0.06), sx); }
  }
  for (let k = 1; k <= upN; k++) {
    const zf = d / 2 + J * k + 0.03, wyk = fy + H1 + (k - 1) * H2 + 1.3;
    for (const p of w > 7.5 ? [-w / 3, 0, w / 3] : [-w / 4, w / 4]) { lbox(F, 'white', p, wyk, zf, 0.7, 0.8, 0.06, { col: DK }); if (R() < (o.flowers ?? 0.15) * 0.6) { lbox(F, 'planks', p, wyk - 0.52, zf + 0.12, 0.85, 0.16, 0.26, { col: [0.55, 0.4, 0.3, 1] }); lbox(F, 'white', p, wyk - 0.38, zf + 0.14, 0.7, 0.12, 0.18, { col: pick(R, FLOWERS) }); } }
  }
  if (o.lantern) { lbox(F, 'timber', dx + dw / 2 + 0.35, fy + 2.5, d / 2 + 0.2, 0.06, 0.06, 0.4); lbox(F, 'white', dx + dw / 2 + 0.35, fy + 2.28, d / 2 + 0.38, 0.2, 0.3, 0.2, { col: DK }); lbox(F, 'emis', dx + dw / 2 + 0.35, fy + 2.28, d / 2 + 0.38, 0.14, 0.22, 0.14, { col: [1, 0.72, 0.32, 1] }); }
  // chimney (and its smoke)
  if (o.chimney ?? R() < 0.6) {
    const cxl = (R() < 0.5 ? -1 : 1) * (w / 2 - 0.8), ch = roofH * 1.3 + 0.8, cy = top + roofH * 0.6;
    lbox(F, 'stone', cxl, cy, -d / 4, 0.8, ch, 0.8, { col: [0.7, 0.66, 0.62, 1] });
    const [cwx, cwz] = F.P(cxl, -d / 4); W.chimneys.push([cwx, cy + ch / 2 + 0.1, cwz]);
  }
  B.detail = false;
  const ex = Math.abs(w / 2 * F.c) + Math.abs(d / 2 * F.s) + 1, ez = Math.abs(w / 2 * F.s) + Math.abs(d / 2 * F.c) + 1;
  occMark(x - ex, z - ez, x + ex, z + ez);
  W.buildingsDrawn.push({ x, z, w, d, ry, c: rm === 'thatch' ? '#8b7448' : rm === 'slate' ? '#4f555c' : rm === 'shingles' ? '#6a5a48' : '#7a3d2a' });
  return { F, fy, gy, top, roofH, dx, dw, w, d, H1, enter };
}
const FLOWERS = [[0.85, 0.2, 0.22, 1], [0.95, 0.8, 0.25, 1], [0.6, 0.35, 0.75, 1], [0.95, 0.95, 0.9, 1], [0.95, 0.5, 0.6, 1]];
function beams(F, w, storeys, fy, dx, dw) {
  const col = [1, 1, 1, 1], bt = 0.16, pr = 0.04;
  for (let si = 0; si < storeys.length; si++) {
    const [y0, hh0, dd, zo] = storeys[si];
    const isTop = si === storeys.length - 1, hh = isTop ? Math.max(0.6, hh0 - 0.14) : hh0;
    const wCur = y0 === fy ? w : w + 0.1;
    const zf = zo + dd / 2 + pr, zr = zo + dd / 2 + 0.034, n = Math.max(2, Math.round(wCur / 2.1));
    for (let i = 0; i <= n; i++) {
      const lx = -wCur / 2 + 0.08 + (wCur - 0.16) * i / n;
      if (y0 === fy && Math.abs(lx - dx) < dw / 2 + 0.12) continue;
      lbox(F, 'timber', lx, y0 + hh / 2, zf, bt, hh, 0.08, { col, skip: 'kbt' });
    }
    lbox(F, 'timber', 0, y0 + hh - 0.08, zr, wCur + 0.02, bt, 0.068, { col, skip: 'kb' });
    const bSegs = y0 === fy ? [[-wCur / 2 - 0.01, dx - dw / 2 - 0.06], [dx + dw / 2 + 0.06, wCur / 2 + 0.01]] : [[-wCur / 2 - 0.01, wCur / 2 + 0.01]];
    for (const [a, b] of bSegs) if (b - a > 0.2) lbox(F, 'timber', (a + b) / 2, y0 + 0.08, zr, b - a, bt, 0.068, { col, skip: 'kt' });
    for (const sx of [-1, 1]) {
      const m = Math.max(1, Math.round(dd / 2.2)), xx = sx * (wCur / 2 + pr), xr = sx * (wCur / 2 + 0.034);
      for (let i = 0; i <= m; i++) lbox(F, 'timber', xx, y0 + hh / 2, zo - dd / 2 + 0.08 + (dd - 0.16) * i / m, 0.08, hh, bt, { col, skip: 'tb' });
      lbox(F, 'timber', xr, y0 + hh - 0.08, zo, 0.068, bt, dd - 0.012, { col, skip: 'b' });
      // diagonal brace
      const xb = sx * (wCur / 2 + pr + 0.03), za = zo - dd / 2 + 0.3, zb = zo - 0.15, [nx, nz] = rotY(sx, 0, F.c, F.s);
      const P3 = (lz, y) => { const [X, Z] = F.P(xb, lz); return [X, y, Z]; };
      B.quad('timber', P3(za, y0 + 0.15), P3(za + 0.22, y0 + 0.15), P3(zb + 0.22, y0 + hh - 0.16), P3(zb, y0 + hh - 0.16), [0, 0], [0.2, 1], [nx, 0, nz], col);
    }
  }
}
export function furnish(F, w, d, fy, dx, kind, loot, stair = null) {
  B.detail = true; try { furnishInner(F, w, d, fy, dx, kind, loot, stair); } finally { B.detail = false; }
}
function furnishInner(F, w, d, fy, dx, kind, loot, stair = null) {
  const ix = w / 2 - 0.35, iz = d / 2 - 0.35;
  // keep all ground-floor furniture (especially fireplaces) well clear of the stairwell and its entry landing
  let stairClear = () => true;
  if (stair && stair.hole) {
    const [hx0, hx1, hz0, hz1] = stair.hole;
    const ez0 = stair.dirZ > 0 ? hz0 - 0.85 : hz0 - 0.25;
    const ez1 = stair.dirZ < 0 ? hz1 + 0.85 : hz1 + 0.25;
    stairClear = (sx, sz, hw = 0.55, hd = 0.55) => (
      sx + hw < hx0 - 0.25 || sx - hw > hx1 + 0.25 || sz + hd < ez0 || sz - hd > ez1
    );
  }
  const fpDims = { bed: [0.55, 1.05], wardrobe: [0.6, 0.35], chest: [0.5, 0.35], barrel: [0.4, 0.4], crate: [0.45, 0.45], fire: [0.55, 0.85], shelf: [0.35, 0.85] };
  const spots = [
    [-ix + 0.55, -iz + 1.05, 'bed'], [ix - 0.55, -iz + 0.4, 'wardrobe'], [0, -iz + 0.35, 'chest'],
    [-ix + 0.45, iz - 0.5, 'barrel'], [ix - 0.45, iz - 0.5, 'crate'], [-ix + 0.4, 0, 'fire', Math.PI / 2], [ix - 0.45, 0.2, 'shelf'],
  ].map((sp) => {
    // if stairs occupy the left wall, relocate the fireplace to the opposite right wall (or back wall)
    if (sp[2] === 'fire' && !stairClear(sp[0], sp[1], 0.55, 0.85)) {
      if (stairClear(ix - 0.4, 0, 0.55, 0.85)) return [ix - 0.4, 0, 'fire', -Math.PI / 2];
      if (stairClear(0, -iz + 0.4, 0.85, 0.55)) return [0, -iz + 0.4, 'fire', 0];
    }
    return sp;
  }).filter(([sx, sz, what, rot]) => {
    if (sz > 0 && Math.abs(sx - dx) < 1.3) return false;
    const [hw, hd] = what === 'fire' && rot === 0 ? [0.85, 0.55] : (fpDims[what] || [0.5, 0.5]);
    return stairClear(sx, sz, hw, hd);
  });
  const big = w * d > 70;
  if (kind === 'tavern') {
    if (stairClear(ix - 1.6, -0.5, 0.4, d * 0.24)) lbox(F, 'planks', ix - 1.6, fy + 0.55, -0.5, 0.6, 1.1, d * 0.45, { col: [0.75, 0.55, 0.4, 0.2] }, true);
    for (let i = 0; i < 4; i++) if (stairClear(ix - 0.45, -iz + 0.5 + i * 0.8, 0.4, 0.4)) pBarrel(F, ix - 0.45, -iz + 0.5 + i * 0.8, fy, 'tavern', i % 2 === 0);
    if (stairClear(-1.5, -1.8, 0.9, 0.55)) pTable(F, -1.5, -1.8, fy, 0, 'tavern');
    if (stairClear(-1.5, 1.4, 0.9, 0.55)) pTable(F, -1.5, 1.4, fy, 0, 'tavern');
    if (stairClear(1.4, 2.2, 0.55, 0.9)) pTable(F, 1.4, 2.2, fy, Math.PI / 2, 'tavern');
    if (stairClear(-ix + 0.4, -0.5, 0.55, 0.85)) {
      pFireplace(F, -ix + 0.4, -0.5, fy, Math.PI / 2, true);
      if (stairClear(0.5, -iz + 0.35, 0.5, 0.35)) pChest(F, 0.5, -iz + 0.35, fy, 0, 'tavern');
    } else {
      // stairs are on the left wall: move tavern hearth cleanly to the back wall
      if (stairClear(0, -iz + 0.4, 0.85, 0.55)) pFireplace(F, 0, -iz + 0.4, fy, 0, true);
      if (stairClear(1.4, -iz + 0.35, 0.5, 0.35)) pChest(F, 1.4, -iz + 0.35, fy, 0, 'tavern');
    }
    return;
  }
  if (kind === 'barracks') {
    for (let i = 0; i < 3; i++) if (stairClear(-ix + 0.55, -iz + 1.1 + i * 2.2, 0.55, 1.05)) pBed(F, -ix + 0.55, -iz + 1.1 + i * 2.2, fy, 0);
    if (stairClear(0.3, -iz + 0.35, 0.5, 0.35)) pChest(F, 0.3, -iz + 0.35, fy, 0, 'military');
    if (stairClear(1.6, -iz + 0.35, 0.5, 0.35)) pChest(F, 1.6, -iz + 0.35, fy, 0, 'military');
    if (stairClear(ix - 0.25, -1, 0.35, 1.25)) {
      lbox(F, 'timber', ix - 0.25, fy + 1.0, -1, 0.2, 2, 2.4, { col: [0.6, 0.5, 0.4, 0.2] }, true);
      addContainer(F, ix - 0.6, fy + 1, -1, 'rack', 'military');
    }
    if (stairClear(1, 1.5, 0.9, 0.55)) pTable(F, 1, 1.5, fy, 0, 'military');
    return;
  }
  if (kind === 'hall') {
    for (const lz of [-1.6, 1.6]) { lbox(F, 'planks', 0, fy + 0.76, lz, w * 0.55, 0.08, 1.0, { col: [0.85, 0.7, 0.55, 0.3] }); for (const s of [-1, 1]) lbox(F, 'planks', s * w * 0.2, fy + 0.37, lz, 0.1, 0.74, 0.8, { col: [0.7, 0.55, 0.4, 0.3] }); const [tx, tz] = F.P(0, lz); addCol(tx, tz, w * 0.275, 0.5, F.ry, fy, fy + 0.8); groundLoot(tx + (R() - 0.5) * 3, fy + 0.8, tz, loot, 0.7); }
    if (stairClear(-ix + 0.6, -iz + 0.4, 0.5, 0.35)) pChest(F, -ix + 0.6, -iz + 0.4, fy, 0, loot);
    if (stairClear(ix - 0.6, -iz + 0.4, 0.5, 0.35)) pChest(F, ix - 0.6, -iz + 0.4, fy, 0, 'armory');
    if (stairClear(0, -iz + 0.4, 0.85, 0.55)) pFireplace(F, 0, -iz + 0.4, fy, 0, true);
    if (stairClear(ix - 0.25, 1, 0.35, 1.25)) { lbox(F, 'planks', ix - 0.25, fy + 1.2, 1, 0.35, 0.06, 2.4, { col: [0.75, 0.6, 0.45, 0.2] }); addContainer(F, ix - 0.5, fy + 1, 1, 'shelf', loot); }
    return;
  }
  if (kind === 'granary') {
    for (let i = 0; i < 6; i++) if (stairClear(-ix + 0.6 + i * 1.1, -iz + 0.5, 0.45, 0.45)) pCrate(F, -ix + 0.6 + i * 1.1, -iz + 0.5, fy, 'farm', i % 2 === 0);
    for (let i = 0; i < 5; i++) if (stairClear(-ix + 0.8 + i * 1.4, iz - 1.2, 0.4, 0.35)) { const [sx2, sz2] = F.P(-ix + 0.8 + i * 1.4, iz - 1.2); B.box('white', sx2, fy + 0.4, sz2, 0.7, 0.8, 0.55, R(), { col: [0.72, 0.64, 0.5, 0.2] }); }
    if (stairClear(ix - 1.2, iz - 1.2, 0.45, 0.45)) addContainer(F, ix - 1.2, fy + 0.4, iz - 1.2, 'sack', 'food');
    if (stairClear(ix - 0.6, -iz + 0.6, 0.4, 0.4)) pBarrel(F, ix - 0.6, -iz + 0.6, fy, 'food');
    return;
  }
  for (const [sx, sz, what, rot] of spots) {
    const roll = R();
    if (what === 'bed' && roll < 0.8) pBed(F, sx, sz, fy, 0);
    else if (what === 'chest' && roll < 0.55) pChest(F, sx, sz, fy, 0, loot);
    else if (what === 'wardrobe' && roll < 0.5) { lbox(F, 'planks', sx, fy + 0.95, sz, 1.1, 1.9, 0.6, { col: [0.7, 0.55, 0.42, 0.2] }, true); addContainer(F, sx, fy + 0.9, sz + 0.2, 'wardrobe', loot === 'house' ? 'clothes' : loot); }
    else if (what === 'barrel' && roll < 0.6) pBarrel(F, sx, sz, fy, loot);
    else if (what === 'crate' && roll < 0.6) pCrate(F, sx, sz, fy, loot);
    else if (what === 'fire' && roll < 0.55 && big) pFireplace(F, sx, sz, fy, rot ?? Math.PI / 2, R() < 0.3);
    else if (what === 'shelf' && roll < 0.4) { lbox(F, 'planks', sx + 0.1, fy + 1.2, sz, 0.35, 0.06, 1.6, { col: [0.75, 0.6, 0.45, 0.2] }); lbox(F, 'planks', sx + 0.1, fy + 0.6, sz, 0.35, 0.06, 1.6, { col: [0.75, 0.6, 0.45, 0.2] }); addContainer(F, sx - 0.2, fy + 0.9, sz, 'shelf', loot); }
  }
  if (w > 6.4 && d > 6.4 && R() < 0.75 && stairClear(0.6, -0.4, 0.95, 0.65)) pTable(F, 0.6, -0.4, fy, 0, loot);
  groundLoot(...worldPt(F, (R() - 0.5) * (w - 2), (R() - 0.7) * (d - 2), fy), loot, 0.45);
}
export function worldPt(F, lx, lz, y) { const [x, z] = F.P(lx, lz); return [x, y, z]; }

// ======================= church (any size, any facing) =======================
export function church(cx, cz, o = {}) {
  const ry = o.ry ?? 0, w = o.w ?? 12, d = o.d ?? 26, H1 = o.H ?? 9, t = 0.8, gy = o.y ?? CY, fy = gy + 0.3, F = frame(cx, cz, ry);
  const ext = [0.9, 0.88, 0.84, 1], inn = [0.6, 0.58, 0.55, 0.08];
  lbox(F, 'stone', 0, gy - 0.855, 0, w + 0.6, 2.29, d + 0.6, { col: ext });
  lbox(F, 'cobble', 0, fy - 0.02, 0, w - 2 * t, 0.04, d - 2 * t, { skip: 'b', col: [0.75, 0.75, 0.75, 0.08] });
  lbox(F, 'stone', 0, fy + H1 / 2, -d / 2 + t / 2, w, H1, t, { fcol: { f: inn }, col: ext, uvs: 3 }, true, 'wall');
  lbox(F, 'stone', -w / 2 + t / 2, fy + H1 / 2, 0, t, H1, d - 2 * t, { fcol: { r: inn }, col: ext, uvs: 3 }, true, 'wall');
  lbox(F, 'stone', w / 2 - t / 2, fy + H1 / 2, 0, t, H1, d - 2 * t, { fcol: { l: inn }, col: ext, uvs: 3 }, true, 'wall');
  const dw = Math.min(2.4, w * 0.28), dh = Math.min(3.4, H1 - 1.5), L = (w - dw) / 2;
  lbox(F, 'stone', -w / 2 + L / 2, fy + H1 / 2, d / 2 - t / 2, L, H1, t, { fcol: { k: inn }, col: ext, uvs: 3 }, true, 'wall');
  lbox(F, 'stone', w / 2 - L / 2, fy + H1 / 2, d / 2 - t / 2, L, H1, t, { fcol: { k: inn }, col: ext, uvs: 3 }, true, 'wall');
  lbox(F, 'stone', 0, fy + dh + (H1 - dh) / 2, d / 2 - t / 2, dw, H1 - dh, t, { fcol: { k: inn, b: inn }, col: ext });
  lbox(F, 'planks', 0, fy + H1 + 0.15, 0, w, 0.3, d, { fcol: { b: [0.4, 0.33, 0.28, 0.05] }, col: [0.5, 0.4, 0.3, 1] });
  lbox(F, 'stone', 0, fy + H1 + 1, 0, w, 2, d, { skip: 'tbfklr' }, true, 'ceil');
  const [rx, rz] = F.P(0, 0); B.roof('tiles', 'stone', rx, fy + H1 + 0.3, rz, d, w, Math.min(5.5, w * 0.46), ry + Math.PI / 2, { oh: 0.6, col: [0.8, 0.78, 0.78, 1], gcol: ext });
  for (let lz = -d / 2 + 4; lz < d / 2 - 2.5; lz += 6) for (const sx of [-1, 1]) lbox(F, 'white', sx * (w / 2 + 0.03), fy + H1 * 0.5, lz, 0.06, H1 * 0.4, 1.1, { col: [0.12, 0.14, 0.2, 1] });
  lbox(F, 'white', 0, fy + H1 * 0.73, d / 2 + 0.03, 1.6, 1.6, 0.06, { col: [0.25, 0.12, 0.1, 1] });
  const tw = o.tw ?? 7, th = o.th ?? 20, tz = -d / 2 - tw / 2;
  lbox(F, 'stone', 0, fy + th / 2, tz, tw, th, tw, { col: ext, uvs: 3 }, true);
  for (const sg of [-1, 1]) { lbox(F, 'white', sg * (tw / 2 + 0.03), fy + th - 3.5, tz, 0.06, 2.6, 1.6, { col: DARK }); lbox(F, 'white', 0, fy + th - 3.5, tz + sg * (tw / 2 + 0.03), 1.6, 2.6, 0.06, { col: DARK }); }
  const [bx, bz] = F.P(0, tz); B.cone('tiles', bx, fy + th - 0.25, bz, tw * 0.78, tw * 1.15 + 0.25, 4, { col: [0.75, 0.72, 0.72, 1], rot: ry });
  B.detail = true;
  const pw = w * 0.3, px = w * 0.217;
  for (let lz = -d / 2 + 6.5; lz < d / 2 - 3; lz += 2.2) for (const sx of [-1, 1]) {
    lbox(F, 'planks', sx * px, fy + 0.25, lz, pw, 0.5, 0.5, { col: [0.6, 0.45, 0.35, 0.08] }, true);
    lbox(F, 'planks', sx * px, fy + 0.725, lz + 0.21, pw, 0.45, 0.08, { col: [0.55, 0.42, 0.32, 0.08] });
  }
  lbox(F, 'stone', 0, fy + 0.55, -d / 2 + 2.6, Math.min(3.2, w * 0.3), 1.1, 1.3, { col: [0.85, 0.82, 0.78, 0.1] }, true);
  lbox(F, 'white', 0, fy + 1.12, -d / 2 + 2.6, Math.min(3.3, w * 0.31), 0.04, 1.35, { col: [0.6, 0.12, 0.1, 0.1] });
  for (const sx of [-1.2, 1.2]) { const [x, z] = F.P(sx * Math.min(1, w / 12), -d / 2 + 2.6); B.box('emis', x, fy + 1.35, z, 0.08, 0.35, 0.08, 0, { col: [1, 0.95, 0.8, 1] }); }
  { const [x, z] = F.P(0, -d / 2 + 2.6); addLight(x, fy + 2, z, 0xffc070, 9, 0.9); }
  pChest(F, -w * 0.35, -d / 2 + 1.4, fy, 0, 'church');
  addContainer(F, w * 0.35, fy + 0.4, -d / 2 + 2.0, 'coffin', 'grave');
  lbox(F, 'stone', w * 0.35, fy + 0.4, -d / 2 + 2.0, 1.0, 0.8, 2.1, { col: [0.8, 0.78, 0.74, 0.1] }, true);
  groundLoot(...worldPt(F, 0, -d / 2 + 2.6, fy + 1.15), 'church', 1);
  B.detail = false;
  addFloor(cx, cz, w / 2 - 0.1, d / 2 - 0.1, ry, fy);
  const ir = { x: cx, z: cz, hx: w / 2, hz: d / 2, c: F.c, s: F.s, y1: fy + H1 }; ir.ex = Math.abs(ir.hx * ir.c) + Math.abs(ir.hz * ir.s); ir.ez = Math.abs(ir.hx * ir.s) + Math.abs(ir.hz * ir.c); W.indoor.push(ir);
  for (let i = 0; i < 5; i++) { const [sx, sz] = F.P((R() - 0.5) * w * 0.5, (R() - 0.5) * d * 0.7); W.spawns.push({ x: sx, z: sz, zone: 'church', next: 0 }); }
  const ex = Math.abs(w / 2 * F.c) + Math.abs((d / 2 + tw) * F.s) + 1, ez = Math.abs(w / 2 * F.s) + Math.abs((d / 2 + tw) * F.c) + 1;
  occMark(cx - ex, cz - ez, cx + ex, cz + ez);
  W.buildingsDrawn.push({ x: cx, z: cz, w, d, ry, c: '#6d6a66' }, { x: bx, z: bz, w: tw, d: tw, ry, c: '#5d5a56' });
  W.bells.push([bx, bz]); W.crows.push([bx, fy + th + 8, bz]);
  return F;
}
export function brazier(x, z, y) {
  B.cyl('white', x, y, z, 0.12, 1.1, 5, { col: [0.15, 0.14, 0.14, 1] });
  B.cyl('white', x, y + 1.1, z, 0.25, 0.35, 6, { col: [0.2, 0.18, 0.17, 1], r2: 0.45, bot: true });
  B.box('emis', x, y + 1.5, z, 0.5, 0.3, 0.5, 0, { col: [1, 0.5, 0.12, 1] });
  addCol(x, z, 0.35, 0.35, 0, y, y + 1.6);
  W.braziers.push(addLight(x, y + 2, z, 0xff8a35, 11, 1.2)); addFire(x, y + 1.1, z, 'brazier');
}
export function addFire(x, y, z, kind, o = {}) { const f = { x, y, z, kind, lit: true, ...o }; W.fires.push(f); return f; }
export function extraTree(kind, x, z, s = 1) { W.extraTrees.push([kind, x, z, s]); }
export function extraBush(kind, x, z, s = 1, ry = 0) { W.extraBushes.push([kind, x, z, s, ry]); }

export function smithy(cx, cz) {
  const F = frame(cx, cz, 0), fy = CY;
  for (const [a, b] of [[-5, -4], [5, -4], [-5, 4], [5, 4]]) lbox(F, 'timber', a, fy + 1.7, b, 0.35, 3.4, 0.35, {}, true);
  B.roof('thatch', 'planks', cx, fy + 3.4, cz, 11, 9, 2.6, 0, { oh: 0.6 });
  lbox(F, 'stone', -3, fy + 0.6, -2.8, 2.6, 1.2, 1.8, { col: [0.7, 0.68, 0.66, 1] }, true);
  lbox(F, 'stone', -3, fy + 2.4, -3.3, 1.4, 2.6, 0.9, { col: [0.6, 0.58, 0.56, 1] });
  B.box('emis', cx - 3, fy + 1.22, cz - 2.7, 1.6, 0.1, 1.0, 0, { col: [1, 0.38, 0.08, 1] });
  addLight(cx - 3, fy + 1.8, cz - 2.4, 0xff7a2a, 10, 1.3); addFire(cx - 3, fy + 1.2, cz - 2.4, 'forge');
  lbox(F, 'white', 0.5, fy + 0.4, -0.5, 0.5, 0.8, 0.4, { col: [0.25, 0.22, 0.2, 1] }, true);
  lbox(F, 'white', 0.5, fy + 0.88, -0.5, 1.0, 0.18, 0.35, { col: [0.2, 0.2, 0.22, 1] });
  W.inter.push({ x: cx + 0.5, y: fy + 0.9, z: cz - 0.5, r: 2.35, kind: 'anvil', label: 'Forge weapon at anvil' });
  lbox(F, 'timber', 4.3, fy + 1, 0, 0.2, 2, 3, { col: [0.7, 0.6, 0.5, 1] }, true); addContainer(F, 3.9, fy + 1, 0, 'rack', 'smith');
  pCrate(F, 3.6, -3.2, fy, 'smith'); pBarrel(F, -4.3, 3.2, fy, 'smith', false);
  groundLoot(cx + 0.5, fy + 0.98, cz - 0.5, 'smith', 1);
  occMark(cx - 6, cz - 5, cx + 6, cz + 5);
  W.spawns.push({ x: cx + 0.5, z: cz + 1.8, y: fy, zone: 'blacksmith', next: 0, guaranteed: true });
  W.buildingsDrawn.push({ x: cx, z: cz, w: 11, d: 9, ry: 0, c: '#8b7448' });
}

// small still-water surface (fountains, troughs) using the lake shader
export function waterPatch(x, y, z, geo, ry = 0) {
  geo.rotateX(-Math.PI / 2); if (ry) geo.rotateY(ry);
  const m = new THREE.Mesh(geo, MATS.water); m.position.set(x, y, z); m.renderOrder = 2; m.updateMatrix(); m.matrixAutoUpdate = false; ownAdd(m); return m;
}
export function well(x, z, y) {
  B.cyl('stone', x, y, z, 1.2, 0.9, 10, { col: [0.8, 0.78, 0.74, 1] });
  B.cyl('white', x, y + 0.6, z, 1.0, 0.31, 10, { col: [0.05, 0.06, 0.07, 1], top: true });
  for (const s of [-1, 1]) B.box('timber', x + s * 1.05, y + 1.3, z, 0.15, 2.6, 0.15);
  B.roof('thatch', 'planks', x, y + 2.5, z, 2.8, 2, 0.8, 0, { oh: 0.2 });
  addCol(x, z, 1.15, 1.15, 0, y, y + 1);
  W.inter.push({ x, y: y + 0.9, z, r: 2.2, kind: 'well', label: 'Drink from the well' });
  occMark(x - 2, z - 2, x + 2, z + 2);
}
export function cookingPot(x, z, y) {
  const IRON = [0.16, 0.16, 0.18, 1], RIM = [0.24, 0.24, 0.27, 1], STEW = [0.54, 0.28, 0.12, 1], WOOD = [0.46, 0.32, 0.2, 1];
  // ring of dark hearth stones enclosing warm banked coals
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.15;
    B.box('rock', x + Math.cos(a) * 0.66, y + 0.12, z + Math.sin(a) * 0.66, 0.30, 0.24, 0.26, a, { col: [0.68, 0.66, 0.63, 1] });
  }
  B.cyl('white', x, y + 0.02, z, 0.56, 0.08, 8, { col: [0.14, 0.11, 0.1, 1], top: true });
  B.box('emis', x, y + 0.14, z, 0.54, 0.14, 0.54, 0.45, { col: [1.0, 0.42, 0.1, 1] });
  B.box('emis', x + 0.06, y + 0.24, z - 0.04, 0.22, 0.18, 0.22, 1.1, { col: [1.0, 0.66, 0.18, 1] });
  // three-legged forged iron tripod meeting at an apex ring above the cauldron
  const apexY = y + 1.66;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.35;
    const bx = x + Math.cos(a) * 0.78, bz = z + Math.sin(a) * 0.78;
    const dx = x - bx, dy = apexY - y, dz = z - bz, L = Math.hypot(dx, dy, dz);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz / L));
    const m = new THREE.Matrix4().compose(new THREE.Vector3((bx + x) / 2, (y + apexY) / 2, (bz + z) / 2), q, new THREE.Vector3(1, 1, 1));
    B.geo('white', new THREE.CylinderGeometry(0.032, 0.044, L, 6), m, IRON);
  }
  // apex collar & hanging iron chain down to the cauldron bail
  B.geo('white', new THREE.TorusGeometry(0.065, 0.018, 6, 10), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, apexY - 0.03, z), RIM);
  B.cyl('white', x, y + 0.96, z, 0.016, apexY - (y + 0.96), 5, { col: RIM });
  // heavy cast-iron cauldron belly, flared collar rim, twin handles, simmering stew & wooden ladle
  B.geo('white', new THREE.SphereGeometry(0.39, 12, 8), new THREE.Matrix4().makeScale(1.0, 0.82, 1.0).setPosition(x, y + 0.72, z), IRON);
  B.cyl('white', x, y + 0.86, z, 0.37, 0.15, 12, { col: IRON, r2: 0.41 });
  const rimT = new THREE.TorusGeometry(0.405, 0.028, 6, 14); rimT.rotateX(Math.PI / 2);
  B.geo('white', rimT, new THREE.Matrix4().setPosition(x, y + 1.01, z), RIM);
  for (const s of [-1, 1]) {
    B.geo('white', new THREE.TorusGeometry(0.065, 0.015, 5, 8), new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x + s * 0.42, y + 0.92, z), RIM);
  }
  B.cyl('white', x, y + 0.93, z, 0.36, 0.04, 12, { col: STEW, top: true });
  // wooden stirring ladle resting diagonally across the rim
  const lm = new THREE.Matrix4().makeRotationY(0.6).multiply(new THREE.Matrix4().makeRotationZ(-0.52)).setPosition(x + 0.18, y + 1.12, z + 0.12);
  B.geo('planks', new THREE.CylinderGeometry(0.018, 0.022, 0.62, 6), lm, WOOD);
  addCol(x, z, 0.62, 0.62, 0, y, y + 1.45);
  W.braziers.push(addLight(x, y + 1.15, z, 0xff8a32, 9.5, 1.15));
  addFire(x, y + 0.35, z, 'pot');
  W.inter.push({ x, y: y + 0.85, z, r: 2.5, kind: 'pot', label: 'Cook raw meat in the pot' });
  occMark(x - 1.6, z - 1.6, x + 1.6, z + 1.6);
}
export function cart(x, z, ry, y) {
  const F = frame(x, z, ry);
  lbox(F, 'planks', 0, y + 0.8, 0, 1.4, 0.12, 2.4, { col: [0.75, 0.6, 0.45, 1] }, true);
  for (const s of [-1, 1]) lbox(F, 'planks', s * 0.7, y + 1.08, 0, 0.08, 0.44, 2.4, { col: [0.7, 0.55, 0.4, 1] });
  for (const s of [-1, 1]) { const [wx, wz] = F.P(s * 0.8, 0.3); const m = new THREE.Matrix4().makeRotationY(ry).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)); m.setPosition(wx, y + 0.5, wz); B.geo('planks', new THREE.CylinderGeometry(0.5, 0.5, 0.1, 8), m, [0.6, 0.48, 0.36, 1]); }
  lbox(F, 'timber', 0, y + 0.7, 1.9, 0.1, 0.1, 1.6, { rot: 0 });
}
export function hayPile(x, z, y) { B.cone('hay', x, y, z, 1.6 + R() * 0.6, 2.2 + R(), 7); addCol(x, z, 1.2, 1.2, 0, y, y + 2); occMark(x - 2, z - 2, x + 2, z + 2); }
export function logs(x, z, ry, y) { const F = frame(x, z, ry); for (let i = 0; i < 6; i++) { const lx = -0.6 + (i % 3) * 0.6, ly = y + 0.25 + Math.floor(i / 3) * 0.45; const [wx, wz] = F.P(lx, 0); const m = new THREE.Matrix4().makeRotationY(ry).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)); m.setPosition(wx, ly, wz); B.geo('bark', new THREE.CylinderGeometry(0.25, 0.25, 2.2, 6), m); } const [cx, cz] = F.P(0, 0); addCol(cx, cz, 1, 1.1, ry, y, y + 1); }

// ======================= countryside =======================
export function countryHouse(x, z, ry, loot, o = {}) { return house({ x, z, w: o.w ?? 7 + Math.floor(R() * 2), d: o.d ?? 6 + Math.floor(R() * 2), ry, floors: 1, enter: o.enter ?? true, roof: o.roof ?? 'thatch', loot, kind: 'house', ...o }); }
export function barn(x, z, ry) {
  const F = frame(x, z, ry), w = 16, d = 10, Hh = 5.5, t = 0.3;
  let gy = -1e9, lo = 1e9;
  for (const [a, b] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [0, 0]]) { const [px, pz] = F.P(a, b), th = terrainH(px, pz); gy = Math.max(gy, th); lo = Math.min(lo, th); }
  const fy = gy + 0.1, col = [0.75, 0.55, 0.42, 1], inn = [0.5, 0.38, 0.3, 0.12];
  const pTop = fy - 0.01, pBot = Math.min(gy - 2.3, lo - 1.2), pH = pTop - pBot;
  lbox(F, 'stone', 0, pBot + pH / 2, 0, w + 0.2, pH, d + 0.2, { col: [0.7, 0.7, 0.68, 1] });
  lbox(F, 'hay', 0, fy - 0.02, 0, w - 0.6, 0.04, d - 0.6, { skip: 'b', col: [0.55, 0.5, 0.45, 0.1] });
  lbox(F, 'planks', 0, fy + Hh / 2, -d / 2 + t / 2, w, Hh, t, { col, fcol: { f: inn }, rot: 0 }, true, 'wall');
  for (const s of [-1, 1]) lbox(F, 'planks', s * (w / 2 - t / 2), fy + Hh / 2, 0, t, Hh, d - 2 * t, { col, fcol: { [s < 0 ? 'r' : 'l']: inn } }, true, 'wall');
  const dw = 4, L = (w - dw) / 2;
  for (const s of [-1, 1]) lbox(F, 'planks', s * (w / 2 - L / 2), fy + Hh / 2, d / 2 - t / 2, L, Hh, t, { col, fcol: { k: inn } }, true, 'wall');
  lbox(F, 'planks', 0, fy + 4.2 + (Hh - 4.2) / 2, d / 2 - t / 2, dw, Hh - 4.2, t, { col, fcol: { k: inn, b: inn } });
  lbox(F, 'planks', 0, fy + Hh + 0.1, 0, w, 0.2, d, { col: [0.5, 0.4, 0.3, 1], fcol: { b: [0.35, 0.28, 0.22, 0.08] } });
  lbox(F, 'stone', 0, fy + Hh + 1, 0, w, 2, d, { skip: 'tbfklr' }, true, 'ceil');
  B.roof('thatch', 'planks', x, fy + Hh + 0.2, z, w, d, 4, ry, { oh: 0.6, gcol: col });
  B.detail = true;
  for (let i = 0; i < 3; i++) { lbox(F, 'hay', -5 + i * 1.3, fy + 0.45, -3.6, 1.2, 0.9, 1.6, { col: [1, 1, 1, 0.2] }, true); }
  lbox(F, 'hay', -4.4, fy + 1.35, -3.6, 1.2, 0.9, 1.6, { col: [1, 1, 1, 0.2] });
  pCrate(F, 6, -3.8, fy, 'farm'); pCrate(F, 6.6, -2.6, fy, 'farm', false); pBarrel(F, 6.8, 3.6, fy, 'farm');
  addContainer(F, 4.8, fy + 0.4, -3.8, 'sack', 'farm'); lbox(F, 'white', 4.8, fy + 0.35, -3.8, 0.7, 0.7, 0.5, { col: [0.7, 0.62, 0.48, 0.2] });
  cart(...F.P(0, -1), ry + 0.3, fy);
  groundLoot(...worldPt(F, 2, 1, fy), 'farm', 0.8);
  B.detail = false;
  addFloor(x, z, w / 2 - 0.05, d / 2 - 0.05, ry, fy);
  const ir = { x, z, hx: w / 2, hz: d / 2, c: Math.cos(ry), s: Math.sin(ry), y1: fy + Hh }; ir.ex = Math.abs(ir.hx * ir.c) + Math.abs(ir.hz * ir.s); ir.ez = Math.abs(ir.hx * ir.s) + Math.abs(ir.hz * ir.c); W.indoor.push(ir);
  occMark(x - 10, z - 10, x + 10, z + 10);
  W.buildingsDrawn.push({ x, z, w, d, ry, c: '#7a5a3a' });
}
export function field(x, z, w, d, ry, crop) {
  const F = frame(x, z, ry);
  for (let i = -w / 2 + 0.8; i < w / 2; i += 1.6) {
    const n = Math.max(2, Math.round(d / 4));
    for (let k = 0; k < n; k++) {
      const lz0 = -d / 2 + d * k / n, lz1 = -d / 2 + d * (k + 1) / n;
      const [ax, az] = F.P(i, lz0), [bx, bz] = F.P(i, lz1);
      const ya = terrainH(ax, az), yb = terrainH(bx, bz);
      const [ox, oz] = rotY(0.35, 0, F.c, F.s);
      const c = crop === 'wheat' ? [1.5, 1.22, 0.55, 1] : [0.85, 1.05, 0.75, 1];
      B.quad(crop === 'wheat' ? 'reeds' : 'bushleaf', [ax - ox, ya + 0.05, az - oz], [bx - ox, yb + 0.05, bz - oz], [bx, yb + (crop === 'wheat' ? 1.0 : 0.55), bz], [ax, ya + (crop === 'wheat' ? 1.0 : 0.55), az], [0, 0], [d / n / 2, 1], null, c);
      B.quad(crop === 'wheat' ? 'reeds' : 'bushleaf', [bx + ox, yb + 0.05, bz + oz], [ax + ox, ya + 0.05, az + oz], [ax, ya + (crop === 'wheat' ? 1.0 : 0.55), az], [bx, yb + (crop === 'wheat' ? 1.0 : 0.55), bz], [0, 0], [d / n / 2, 1], null, c);
    }
  }
  // fence
  const fenceSide = (a, b, c2, d2) => {
    const len = Math.hypot(c2 - a, d2 - b), n = Math.ceil(len / 2.4);
    for (let i = 0; i <= n; i++) { const px = lerp(a, c2, i / n), pz = lerp(b, d2, i / n); B.box('timber', px, terrainH(px, pz) + 0.55, pz, 0.15, 1.1, 0.15, 0); }
    for (let i = 0; i < n; i++) { const px = lerp(a, c2, (i + 0.5) / n), pz = lerp(b, d2, (i + 0.5) / n), y = terrainH(px, pz); const ang = Math.atan2(-(d2 - b), c2 - a); B.box('timber', px, y + 0.75, pz, len / n + 0.1, 0.1, 0.06, ang); B.box('timber', px, y + 0.4, pz, len / n + 0.1, 0.1, 0.06, ang); addCol(px, pz, len / n / 2, 0.08, ang, y, y + 1.1); }
  };
  const c = [F.P(-w / 2 - 0.5, -d / 2 - 0.5), F.P(w / 2 + 0.5, -d / 2 - 0.5), F.P(w / 2 + 0.5, d / 2 + 0.5), F.P(-w / 2 - 0.5, d / 2 + 0.5)];
  fenceSide(c[0][0], c[0][1], c[1][0], c[1][1]); fenceSide(c[1][0], c[1][1], c[2][0], c[2][1]); fenceSide(c[3][0], c[3][1], c[0][0], c[0][1]);
  const gp = F.P(0, d / 2 + 0.5); fenceSide(c[2][0], c[2][1], lerp(c[2][0], gp[0], 0.7), lerp(c[2][1], gp[1], 0.7)); fenceSide(lerp(c[3][0], gp[0], 0.7), lerp(c[3][1], gp[1], 0.7), c[3][0], c[3][1]);
  const ex = Math.abs(w / 2 * F.c) + Math.abs(d / 2 * F.s) + 2, ez = Math.abs(w / 2 * F.s) + Math.abs(d / 2 * F.c) + 2;
  occMark(x - ex, z - ez, x + ex, z + ez);
  W.fields.push({ x, z, w, d, ry });
}
export function windmill(x, z) {
  W.crows.push([x, terrainH(x, z) + 16, z]);
  let gy = terrainH(x, z), lo = gy;
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, th = terrainH(x + Math.sin(a) * 3.5, z + Math.cos(a) * 3.5); if (th > gy) gy = th; if (th < lo) lo = th; }
  const fy0 = gy + 0.3, pBot = Math.min(gy - 1.3, lo - 1.0);
  const F = frame(x, z, 0);
  const N = 10, wt = 0.42, ext = [0.85, 0.83, 0.78, 1], inn = [0.68, 0.66, 0.62, 0.16];
  // solid stone plinth under the ground floor so sloped ground never gaps beneath it
  B.cyl('stone', x, pBot, z, 3.62, fy0 - pBot - 0.02, N, { top: true, col: [0.76, 0.74, 0.7, 1], r2: 3.58 });
  // three tapered hollow wall tiers (ground, meal floor, gear loft); doorway on the -Z side (opposite the blades)
  const H0 = 3.1, H1 = 3.0, H2 = 3.1, fy1 = fy0 + H0, fy2 = fy1 + H1, topY = fy2 + H2;
  const tiers = [
    { y0: fy0, h: H0, r: 3.35, door: 5, win: [] },
    { y0: fy1, h: H1, r: 3.05, door: -1, win: [2, 8] },
    { y0: fy2, h: H2, r: 2.75, door: -1, win: [2, 5, 8] },
  ];
  const miterSeg = (a, r, yA, yB, xOut0, xOut1, xIn0, xIn1, opts = {}) => {
    const c = Math.cos(a), s = Math.sin(a), rOut = r + wt / 2, rIn = r - wt / 2, uvs = 2;
    const P = (lx, ly, lz) => [x + lx * c + lz * s, ly, z - lx * s + lz * c];
    const Nv = (lx, ly, lz) => [lx * c + lz * s, ly, -lx * s + lz * c];
    const hh = yB - yA, wO = xOut1 - xOut0, wI = xIn1 - xIn0;
    B.quad('stone', P(xOut0, yA, rOut), P(xOut1, yA, rOut), P(xOut1, yB, rOut), P(xOut0, yB, rOut), [0, 0], [wO / uvs, hh / uvs], Nv(0, 0, 1), ext);
    B.quad('stone', P(xIn1, yA, rIn), P(xIn0, yA, rIn), P(xIn0, yB, rIn), P(xIn1, yB, rIn), [0, 0], [wI / uvs, hh / uvs], Nv(0, 0, -1), inn);
    if (!opts.noTop) B.quad('stone', P(xIn0, yB, rIn), P(xOut0, yB, rOut), P(xOut1, yB, rOut), P(xIn1, yB, rIn), [0, 0], [wt / uvs, wO / uvs], [0, 1, 0], ext);
    if (!opts.noBot) B.quad('stone', P(xOut0, yA, rOut), P(xIn0, yA, rIn), P(xIn1, yA, rIn), P(xOut1, yA, rOut), [0, 0], [wt / uvs, wO / uvs], [0, -1, 0], opts.botCol || ext);
    if (opts.capL) B.quad('stone', P(xOut0, yA, rOut), P(xIn0, yA, rIn), P(xIn0, yB, rIn), P(xOut0, yB, rOut), [0, 0], [wt / uvs, hh / uvs], Nv(-1, 0, 0), ext);
    if (opts.capR) B.quad('stone', P(xIn1, yA, rIn), P(xOut1, yA, rOut), P(xOut1, yB, rOut), P(xIn1, yB, rIn), [0, 0], [wt / uvs, hh / uvs], Nv(1, 0, 0), ext);
  };
  const tanH = Math.tan(Math.PI / N);
  for (const tr of tiers) {
    const segLen = 2 * tr.r * tanH + 0.16;
    const hOut = (tr.r + wt / 2) * tanH, hIn = (tr.r - wt / 2) * tanH;
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2;
      const sx = Math.sin(a), cz = Math.cos(a), px = x + sx * tr.r, pz = z + cz * tr.r, ry = a;
      if (i === tr.door) {
        // open doorway (-Z side, a = PI): lintel above dh = 2.35 and mitered jamb posts
        const dh = 2.35, dw = 1.45, sideW = Math.max(0.18, (segLen - dw) / 2);
        miterSeg(a, tr.r, tr.y0, tr.y0 + dh, -hOut, -dw / 2, -hIn, -dw / 2, { noTop: true, capR: true });
        miterSeg(a, tr.r, tr.y0, tr.y0 + dh, dw / 2, hOut, dw / 2, hIn, { noTop: true, capL: true });
        miterSeg(a, tr.r, tr.y0 + dh, tr.y0 + tr.h, -hOut, hOut, -hIn, hIn, { botCol: inn });
        for (const s of [-1, 1]) {
          const jx = px + Math.cos(a) * s * (dw / 2 + sideW / 2), jz = pz - Math.sin(a) * s * (dw / 2 + sideW / 2);
          addCol(jx, jz, sideW / 2, wt / 2, ry, tr.y0 - 0.15, tr.y0 + tr.h + 0.2, 'wall');
        }
        B.box('timber', px, tr.y0 + dh + 0.06, pz, dw + 0.2, 0.14, wt + 0.08, ry, { col: [0.65, 0.52, 0.38, 1] });
        // open plank door leaf tucked inside
        B.detail = true;
        B.box('planks', x + dw / 2 - 0.08, tr.y0 + dh / 2, z - tr.r + 0.72, 0.08, dh - 0.08, 1.15, 0, { col: [0.65, 0.5, 0.38, 0.2] });
        B.detail = false;
        // threshold step outside the -Z entrance (buried into local terrain, 1 cm below plinth top to avoid z-fighting)
        const dt = terrainH(x, z - tr.r - 0.42), stBot = Math.min(gy - 0.5, dt - 0.7), stH = (fy0 - 0.03) - stBot;
        B.box('stone', x, stBot + stH / 2, z - tr.r - 0.42, dw + 0.5, stH, 0.75, 0, { col: [0.72, 0.7, 0.66, 1] });
      } else if (tr.win.includes(i)) {
        // mitered wall with a window slit in the middle
        const sill = 1.0, wh = 1.0, ww = 0.72;
        miterSeg(a, tr.r, tr.y0, tr.y0 + sill, -hOut, hOut, -hIn, hIn);
        miterSeg(a, tr.r, tr.y0 + sill + wh, tr.y0 + tr.h, -hOut, hOut, -hIn, hIn, { botCol: inn });
        miterSeg(a, tr.r, tr.y0 + sill, tr.y0 + sill + wh, -hOut, -ww / 2, -hIn, -ww / 2, { noTop: true, noBot: true, capR: true });
        miterSeg(a, tr.r, tr.y0 + sill, tr.y0 + sill + wh, ww / 2, hOut, ww / 2, hIn, { noTop: true, noBot: true, capL: true });
        // sit timber sill cleanly proud above the lower stone wall (no coplanar top face -> zero z-fighting!)
        B.box('timber', px, tr.y0 + sill + 0.02, pz, ww + 0.24, 0.08, wt + 0.1, ry, { col: [0.55, 0.42, 0.3, 1] });
        addCol(px, pz, segLen / 2, wt / 2, ry, tr.y0 - 0.15, tr.y0 + tr.h + 0.2, 'wall');
      } else {
        miterSeg(a, tr.r, tr.y0, tr.y0 + tr.h, -hOut, hOut, -hIn, hIn);
        addCol(px, pz, segLen / 2, wt / 2, ry, tr.y0 - 0.15, tr.y0 + tr.h + 0.2, 'wall');
      }
    }
  }
  // roof cap dropped 0.25 m over the stone rim with a flush downward soffit (no eave gap)
  const capY = topY - 0.25;
  B.cone('thatch', x, capY, z, 3.55, 3.45, N, { botCol: [0.64, 0.58, 0.48, 0.55] });
  addCol(x, z, 3.4, 3.4, 0, capY, capY + 2.0, 'ceil');
  // timber windshaft housing projecting from the cap toward +Z so the hub never floats
  const hubY = topY - 0.85;
  B.box('timber', x, hubY + 0.1, z + 2.65, 0.9, 1.1, 1.2, 0, { col: [0.62, 0.5, 0.38, 1] });
  const shaftM = new THREE.Matrix4().makeRotationX(Math.PI / 2); shaftM.setPosition(x, hubY, z + 2.55);
  B.geo('timber', new THREE.CylinderGeometry(0.22, 0.26, 2.2, 8), shaftM, [0.58, 0.46, 0.34, 1]);
  // rotating blades mounted directly on the windshaft, pitched linen sails with wooden lattice cross-bars
  const blades = new THREE.Group(); const bb = new Builder(1e6);
  bb.box('timber', 0, 0, 0, 0.52, 0.52, 0.36, 0, { col: [0.52, 0.4, 0.28, 1] });
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    const rz = new THREE.Matrix4().makeRotationZ(a);
    const p = new THREE.Vector3(0, 3.05, 0).applyMatrix4(rz);
    const sm = new THREE.Matrix4().makeRotationZ(a).setPosition(p);
    bb.geo('planks', new THREE.BoxGeometry(0.24, 5.7, 0.12), sm, [0.68, 0.56, 0.44, 1]);
    // wooden sail frame rungs + pitched linen sail (14 deg pitch around the radial spar, offset in +z to avoid z-fighting)
    const q = new THREE.Vector3(0.56, 3.25, 0.082).applyMatrix4(rz);
    const gm = new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeRotationY(0.24));
    gm.setPosition(q);
    bb.geo('cloth', new THREE.PlaneGeometry(0.98, 4.5), gm, [0.92, 0.88, 0.78, 1]);
    for (let k = 0; k < 5; k++) {
      const rp = new THREE.Vector3(0.56, 1.2 + k * 1.0, 0.04).applyMatrix4(rz);
      const rm2 = new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeRotationY(0.24));
      rm2.setPosition(rp);
      bb.geo('timber', new THREE.BoxGeometry(1.04, 0.07, 0.05), rm2, [0.62, 0.5, 0.38, 1]);
    }
  }
  bb.build(blades); blades.position.set(x, hubY, z + 3.55); ownScene(blades);
  W.dyn.push((dt) => { blades.rotation.z -= dt * 0.35; });
  // ---- multi-level interior: 3 walkable levels, central drive shaft, gentle curved perimeter stairs and mill machinery ----
  const topCol = [0.74, 0.64, 0.52, 0.14], ceilCol = [0.72, 0.64, 0.54, 0.16], D = Math.PI / 180;
  // ground floor (level 0)
  B.cyl('cobble', x, fy0 - 0.04, z, 3.25, 0.04, N, { top: true, col: [0.74, 0.72, 0.68, 0.12] });
  addFloor(x, z, 3.1, 3.1, 0, fy0);
  // central oak drive shaft + upper crown gear
  B.cyl('timber', x, fy0, z, 0.22, topY - fy0 - 0.3, 8, { col: [0.58, 0.45, 0.32, 0.2] });
  addCol(x, z, 0.26, 0.26, 0, fy0, topY - 0.3);
  B.cyl('timber', x, hubY - 0.18, z, 0.92, 0.24, 10, { top: true, bot: true, col: [0.64, 0.5, 0.36, 0.2] });
  // circular pie-wedge floor deck with an open stairwell sector [openDeg0..openDeg1] (angle 0 = +Z, 90 = +X, 180 = -Z)
  const millDeck = (fy, rOut, openDeg0, openDeg1) => {
    const S = 18, stepD = 360 / S, rIn = 0.18, thick = 0.14;
    const inOpen = (deg) => {
      const a = ((deg % 360) + 360) % 360, lo0 = ((openDeg0 % 360) + 360) % 360, hi0 = ((openDeg1 % 360) + 360) % 360;
      return lo0 < hi0 ? (a > lo0 + 0.5 && a < hi0 - 0.5) : (a > lo0 + 0.5 || a < hi0 - 0.5);
    };
    const pt = (r, a, yy) => [x + Math.sin(a) * r, yy, z + Math.cos(a) * r];
    for (let k = 0; k < S; k++) {
      const d0 = k * stepD, d1 = (k + 1) * stepD, dm = d0 + stepD / 2;
      if (inOpen(dm)) continue;
      const a0 = d0 * D, a1 = d1 * D, am = dm * D;
      // CCW winding: top faces +Y, bottom faces -Y
      B.quad('planks', pt(rIn, a0, fy), pt(rOut, a0, fy), pt(rOut, a1, fy), pt(rIn, a1, fy), [0, 0], [2, 1], [0, 1, 0], topCol);
      B.quad('planks', pt(rIn, a0, fy - thick), pt(rIn, a1, fy - thick), pt(rOut, a1, fy - thick), pt(rOut, a0, fy - thick), [0, 0], [1, 2], [0, -1, 0], ceilCol);
      // fascia caps along stairwell openings (facing into the open stairwell)
      if (inOpen(dm - stepD)) B.quad('timber', pt(rIn, a0, fy - thick), pt(rOut, a0, fy - thick), pt(rOut, a0, fy), pt(rIn, a0, fy), [0, 0], [2, 0.2], null, [0.58, 0.46, 0.34, 0.18]);
      if (inOpen(dm + stepD)) B.quad('timber', pt(rOut, a1, fy - thick), pt(rIn, a1, fy - thick), pt(rIn, a1, fy), pt(rOut, a1, fy), [0, 0], [2, 0.2], null, [0.58, 0.46, 0.34, 0.18]);
      const rm = (rIn + rOut) / 2, wSec = 2 * rOut * Math.tan(stepD * D / 2), cx = x + Math.sin(am) * rm, cz = z + Math.cos(am) * rm;
      addFloor(cx, cz, wSec / 2 + 0.18, (rOut - rIn) / 2 + 0.08, am, fy, true);
      addCol(cx, cz, wSec / 2, (rOut - rIn) / 2, am, fy - thick, fy, 'ceil');
    }
  };
  // gentle curved perimeter staircase: 16 steps (rise <= 0.194 m -> 2*sh < 0.40 m, run >= 0.26 m -> zero moveCircle blocking!)
  const curvedStairs = (y0, H, rMid, wRad, degStart, degEnd) => {
    const n = 16, sh = H / n, aStart = degStart * D, aEnd = degEnd * D, stepA = (aEnd - aStart) / n;
    const arcRun = Math.abs(stepA) * rMid, treadDepth = arcRun + 0.14;
    for (let i = 0; i < n; i++) {
      const am = aStart + (i + 0.5) * stepA, sy = y0 + sh * (i + 1), th = i === 0 ? sy - y0 : 0.22;
      const visSy = i === n - 1 ? sy - 0.012 : sy;
      const sx = x + Math.sin(am) * rMid, sz = z + Math.cos(am) * rMid;
      // ry = am aligns local X tangent to the circle and local Z radially outward
      B.box('planks', sx, visSy - th / 2, sz, treadDepth, th, wRad, am, { col: [0.7, 0.58, 0.44, 0.18], skip: i === 0 ? 'b' : '' });
      addCol(sx, sz, treadDepth / 2, wRad / 2, am, sy - th, sy, 'stair');
    }
    // inner balustrade posts at the start and top of the flight (purely visual, kept clear of walking path)
    const rPost = rMid - wRad / 2 + 0.05;
    for (const [ang, py] of [[aStart + stepA * 2.5, y0 + sh * 2.5], [aEnd, y0 + H]]) {
      B.box('timber', x + Math.sin(ang) * rPost, py + 0.45, z + Math.cos(ang) * rPost, 0.09, 0.9, 0.09, ang, { col: [0.6, 0.48, 0.35, 0.2] });
    }
  };
  // level 1 (meal floor): stairwell open along +X arc (0 deg .. 140 deg); stairs 0 -> 1 sweep 150 deg -> 0 deg (flush to landing!)
  millDeck(fy1, 2.95, 0, 140);
  curvedStairs(fy0, H0, 1.92, 1.24, 150, 0);
  // level 2 (top gear loft): stairwell open along -X arc (180 deg .. 320 deg); stairs 1 -> 2 sweep 340 deg -> 180 deg (flush to landing!)
  millDeck(fy2, 2.66, 180, 320);
  curvedStairs(fy1, H1, 1.72, 1.16, 340, 180);
  // interior furnishing & lights on all 3 levels (kept well clear of both stair entries & landings!)
  B.detail = true;
  // ground floor: millstones, hopper, barrel, crate on the open -X half
  B.cyl('stone', x - 1.35, fy0, z + 0.45, 0.72, 0.36, 12, { top: true, col: [0.82, 0.8, 0.75, 0.18] });
  B.cyl('stone', x - 1.35, fy0 + 0.36, z + 0.45, 0.68, 0.24, 12, { top: true, col: [0.74, 0.72, 0.68, 0.18] });
  addCol(x - 1.35, z + 0.45, 0.72, 0.72, 0, fy0, fy0 + 0.62);
  lbox(F, 'planks', -1.35, fy0 + 1.05, 0.45, 0.65, 0.55, 0.65, { col: [0.65, 0.52, 0.38, 0.18] });
  pBarrel(F, -1.75, -1.10, fy0, 'food', true);
  pCrate(F, -0.85, 1.85, fy0, 'farm', true);
  // meal floor (level 1): crate & flour sack tucked neatly on the open -Z side (far clear of both stairwells!)
  pCrate(F, -0.95, -1.85, fy1, 'food', true);
  lbox(F, 'white', 0.35, fy1 + 0.38, -1.95, 0.68, 0.76, 0.52, { col: [0.82, 0.76, 0.64, 0.18] });
  addContainer(F, 0.35, fy1 + 0.42, -1.95, 'sack', 'farm');
  // top gear loft (level 2): rewarding chest on the open +X half
  pChest(F, 1.45, 0.25, fy2, -Math.PI / 2, 'farm');
  B.detail = false;
  addLight(x - 0.4, fy0 + 2.5, z + 0.2, 0xffa858, 7.5, 0.55);
  addLight(x, fy1 + 2.4, z - 0.8, 0xffa858, 7.0, 0.48);
  addLight(x + 0.4, fy2 + 2.3, z - 0.2, 0xffa858, 7.5, 0.55);
  // indoor zone covering all 3 levels
  W.indoor.push({ x, z, hx: 3.35, hz: 3.35, c: 1, s: 0, y1: capY, ex: 3.35, ez: 3.35 });
  // exterior flour sack beside the entrance
  addContainer(F, 1.6, gy + 0.45, -3.7, 'sack', 'farm'); B.box('white', x + 1.6, gy + 0.42, z - 3.7, 0.7, 0.7, 0.5, 0, { col: [0.7, 0.62, 0.48, 1] });
  occMark(x - 6, z - 6, x + 6, z + 6);
  W.buildingsDrawn.push({ x, z, w: 6, d: 6, ry: 0, c: '#6d6a66', round: true });
}
export function graveyard(cx, cz, name = 'Graves') {
  const y = terrainH(cx, cz), wdt = 40, dep = 32;
  const F = frame(cx, cz, 0);
  const wallSeg = (ax, az, bx, bz) => { const mx = (ax + bx) / 2, mz = (az + bz) / 2, len = Math.hypot(bx - ax, bz - az), ang = Math.atan2(-(bz - az), bx - ax); B.box('stone', mx, y + 0.4, mz, len, 1.4, 0.6, ang, { col: [0.7, 0.7, 0.66, 1] }); addCol(mx, mz, len / 2, 0.3, ang, y - 1, y + 1.1); };   // (footed 0.3 m into the ground)
  wallSeg(cx - wdt / 2 - 0.3, cz - dep / 2, cx + wdt / 2 + 0.3, cz - dep / 2); wallSeg(cx - wdt / 2, cz - dep / 2 + 0.3, cx - wdt / 2, cz + dep / 2 - 0.3); wallSeg(cx + wdt / 2, cz - dep / 2 + 0.3, cx + wdt / 2, cz + dep / 2 - 0.3);
  wallSeg(cx - wdt / 2 - 0.3, cz + dep / 2, cx - 3, cz + dep / 2); wallSeg(cx + 3, cz + dep / 2, cx + wdt / 2 + 0.3, cz + dep / 2);
  for (let i = 0; i < 60; i++) {
    const gx = cx - wdt / 2 + 3 + (i % 10) * 3.6 + (R() - 0.5), gz = cz - dep / 2 + 10 + Math.floor(i / 10) * 3.4 + (R() - 0.5);
    if (Math.abs(gx - cx) < 3) continue;
    const gy = terrainH(gx, gz), tilt = (R() - 0.5) * 0.3;
    // headstones and crosses are solid (thin, but the player's moves are stepped finely enough not to pass through)
    if (R() < 0.6) { const hh = 0.9 + R() * 0.3; B.box('stone', gx, gy + 0.45, gz, 0.6, hh, 0.15, tilt, { col: [0.65, 0.65, 0.62, 1] }); addCol(gx, gz, 0.3, 0.08, tilt, gy, gy + 0.45 + hh / 2); }
    else { B.box('stone', gx, gy + 0.6, gz, 0.15, 1.2, 0.15, tilt); B.box('stone', gx, gy + 0.85, gz, 0.6, 0.15, 0.12, tilt); addCol(gx, gz, 0.3, 0.08, tilt, gy, gy + 1.2); }
    B.box('dirt', gx, gy + 0.05, gz + 1, 0.8, 0.12, 1.6, tilt, { col: [0.8, 0.75, 0.7, 1] });
  }
  // ruined chapel (no roof, broken walls): the walls rise from footings 0.3 m down in the ground, so no edge of them stands clear of it
  const chF = frame(cx, cz - 9, 0), cw = 10, cd = 12, fy = y, FOOT = 0.3;
  const ruin = (lx, lz, sx, sz, hh) => lbox(chF, 'stone', lx, fy + (hh - FOOT) / 2, lz, sx, hh + FOOT, sz, { col: [0.7, 0.7, 0.66, 1] }, true);
  ruin(0, -cd / 2, cw + 0.7, 0.7, 5); ruin(-cw / 2, -0.825, 0.7, 9.65, 4.2); ruin(cw / 2, -2.825, 0.7, 5.65, 3.2); ruin(cw / 2, 4, 0.7, 3, 1.5); ruin(-3, cd / 2, 3.4, 0.7, 3.6); ruin(3.6, cd / 2, 2.6, 0.7, 2.2);
  lbox(chF, 'stone', 0, fy + 0.4, -cd / 2 + 1.4, 2.4, 1.2, 1, { col: [0.8, 0.78, 0.74, 1] }, true);
  addContainer(chF, 0, fy + 0.5, -cd / 2 + 2.2, 'box', 'grave');
  // mausoleum
  const mF = frame(cx + 13, cz - 10, 0);
  lbox(mF, 'stone', 0, y + 1.65, -1, 5, 3.9, 4, { col: [0.75, 0.74, 0.7, 1] }, true);
  B.roof('stone', 'stone', cx + 13, y + 3.6, cz - 11, 5.4, 4.4, 1.2, 0, { oh: 0.2, col: [0.65, 0.64, 0.6, 1] });
  for (const s of [-1.8, 1.8]) lbox(mF, 'stone', s, y + 1.45, 1.4, 0.4, 3.5, 0.4, {}, true);
  lbox(mF, 'stone', 0, y + 0.35, 1.8, 2.2, 1.1, 1.0, { col: [0.7, 0.68, 0.64, 1] }, true);
  addContainer(mF, 0, y + 0.6, 2.4, 'coffin', 'crypt');
  // dead trees (kept clear of the ruined church and mausoleum)
  for (let i = 0; i < 4; i++) {
    for (let t = 0; t < 16; t++) {
      const tx = cx - 16 + R() * 32, tz = cz - 12 + R() * 24;
      if (!nearBuilding(tx, tz, 2.4)) { extraTree('dead', tx, tz); break; }
    }
  }
  for (let i = 0; i < 10; i++) W.spawns.push({ x: cx + (R() - 0.5) * wdt * 0.8, z: cz + (R() - 0.5) * dep * 0.8, zone: 'grave', next: 0 });
  occMark(cx - wdt / 2 - 3, cz - dep / 2 - 3, cx + wdt / 2 + 3, cz + dep / 2 + 3);
  W.places.push({ name, x: cx, z: cz - 22 });
  W.buildingsDrawn.push({ x: cx, z: cz - 9, w: cw, d: cd, ry: 0, c: '#5d5a56' }, { x: cx + 13, z: cz - 11, w: 5, d: 4, ry: 0, c: '#5d5a56' });
}
export function watchtower(x, z, name = 'Greywatch') {
  const y0 = terrainH(x, z), y = y0 - 0.3, r = 4.6, Hh = 15;
  const hasBase = y > WATER + 4.4;
  const H_BASE = clamp(y - (WATER + 1.0), 3.9, 4.8);
  const by = y - H_BASE;
  const surfY = hasBase ? y0 + 0.02 : y + 0.25;
  const fy = hasBase ? surfY + 0.03 : y + 0.25;
  const n = 12, F = frame(x, z, 0);
  if (hasBase) {
    // Spacious 16 x 16 m subterranean crypt arena hidden beneath the watchtower's 18 m hilltop plateau
    const rHole = 8.0;
    addTerrainHole({
      bbox: [x - rHole - 1, z - rHole - 1, x + rHole + 1, z + rHole + 1],
      val: (px, pz) => Math.max(x - rHole - px, px - (x + rHole), z - rHole - pz, pz - (z + rHole)),
      test: (px, pz) => px > x - rHole && px < x + rHole && pz > z - rHole && pz < z + rHole,
      floor: () => by,
    });
  }
  const wallBase = hasBase ? surfY : y;
  const wt = 1, rIn = r - wt / 2, rOut = r + wt / 2, cosH = Math.cos(Math.PI / n), RIn = rIn / cosH, ROut = rOut / cosH;
  const wtCol = [0.8, 0.78, 0.74, 1], wtInn = [0.5, 0.5, 0.48, 0.1];
  const topOf = (idx) => idx === 3 ? wallBase : y + (idx > 6 && idx < 10 ? Hh * 0.6 : Hh);
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) / n * Math.PI * 2;
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, len = 2 * Math.PI * r / n + 0.15, ry = -a + Math.PI / 2;
    if (i === 3) continue;
    const topY = topOf(i), wh = topY - wallBase, uvs = 3, seg = 3;
    const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    const o0 = [x + c0 * ROut, z + s0 * ROut], o1 = [x + c1 * ROut, z + s1 * ROut];
    const n0 = [x + c0 * RIn, z + s0 * RIn], n1 = [x + c1 * RIn, z + s1 * RIn];
    const wO = Math.hypot(o1[0] - o0[0], o1[1] - o0[1]), wI = Math.hypot(n1[0] - n0[0], n1[1] - n0[1]);
    const nv = Math.max(1, Math.round(wh / seg));
    B.quad('stone', [o0[0], wallBase, o0[1]], [o1[0], wallBase, o1[1]], [o1[0], topY, o1[1]], [o0[0], topY, o0[1]], [0, 0], [wO / uvs, wh / uvs], [Math.cos(a), 0, Math.sin(a)], wtCol, 1, nv);
    B.quad('stone', [n1[0], wallBase, n1[1]], [n0[0], wallBase, n0[1]], [n0[0], topY, n0[1]], [n1[0], topY, n1[1]], [0, 0], [wI / uvs, wh / uvs], [-Math.cos(a), 0, -Math.sin(a)], wtInn, 1, nv);
    B.quad('stone', [n0[0], topY, n0[1]], [o0[0], topY, o0[1]], [o1[0], topY, o1[1]], [n1[0], topY, n1[1]], [0, 0], [wt / uvs, wO / uvs], [0, 1, 0], wtCol);
    if (!hasBase) B.quad('stone', [o0[0], wallBase, o0[1]], [n0[0], wallBase, n0[1]], [n1[0], wallBase, n1[1]], [o1[0], wallBase, o1[1]], [0, 0], [wt / uvs, wO / uvs], [0, -1, 0], wtCol);
    const prevTop = topOf((i + n - 1) % n), nextTop = topOf((i + 1) % n);
    if (prevTop < topY) {
      const ch = topY - prevTop;
      B.quad('stone', [o0[0], prevTop, o0[1]], [n0[0], prevTop, n0[1]], [n0[0], topY, n0[1]], [o0[0], topY, o0[1]], [0, 0], [wt / uvs, ch / uvs], [s0, 0, -c0], wtCol, 1, Math.max(1, Math.round(ch / seg)));
    }
    if (nextTop < topY) {
      const ch = topY - nextTop;
      B.quad('stone', [n1[0], nextTop, n1[1]], [o1[0], nextTop, o1[1]], [o1[0], topY, o1[1]], [n1[0], topY, n1[1]], [0, 0], [wt / uvs, ch / uvs], [-s1, 0, c1], wtCol, 1, Math.max(1, Math.round(ch / seg)));
    }
    addCol(px, pz, len / 2, 0.5, ry, wallBase, topY, 'wall');
  }
  if (hasBase) {
    // Stairwell opening on the tower's east side [1.45, 3.05] x [-2.45, 2.05] (strictly inside tower, clear of doorway i === 3)
    const hx0 = 1.45, hx1 = 3.05, hz0 = -2.45, hz1 = 2.05;
    const SLAB_T = 0.36, ceilY = surfY - SLAB_T, roomH = ceilY - by;
    const C_CAP_TOP = [0.74, 0.72, 0.68, 1.0], C_CEIL = [0.36, 0.35, 0.33, 0.14];
    // 1. Sunlit flagstone courtyard deck covering the entire 16 x 16 m hole + 4.5 m overlap margin ([-12.5, +12.5])
    //    so zero 4 m terrain seams show; split cleanly around the tower stairwell opening.
    const capR = 12.5;
    const capPlates = [
      [-capR, hx0, -capR, capR],
      [hx1, capR, -capR, capR],
      [hx0, hx1, -capR, hz0],
      [hx0, hx1, hz1, capR],
    ];
    for (const [a0, a1, b0, b1] of capPlates) {
      const cx = (a0 + a1) / 2, cz = (b0 + b1) / 2, sw = a1 - a0, sd = b1 - b0;
      lbox(F, 'stone', cx, surfY - SLAB_T / 2, cz, sw, SLAB_T, sd, { col: C_CAP_TOP, fcol: { t: C_CAP_TOP, b: C_CEIL }, uvs: 3 }, true);
      const [wx, wz] = F.P(cx, cz);
      addFloor(wx, wz, sw / 2 + 0.05, sd / 2 + 0.05, 0, surfY, false);
    }
    paintRect('cobble', x - capR - 0.3, z - capR - 0.3, x + capR + 0.3, z + capR + 0.3);

    // Tower interior timber planks sitting flush atop the stone deck (split around the stairwell)
    const plates = [
      [-4.25, -3.40, -2.35, 2.35], [-3.40, -2.20, -3.50, 3.50], [-2.20, hx0, -4.25, 4.25],
      [hx0, hx1, -3.85, hz0], [hx0, hx1, hz1, 3.85], [hx1, 3.65, -2.95, 2.95], [3.65, 4.25, -2.15, 2.15],
    ];
    for (const [a0, a1, b0, b1] of plates) {
      const cx = (a0 + a1) / 2, cz = (b0 + b1) / 2, sw = a1 - a0, sd = b1 - b0;
      lbox(F, 'planks', cx, fy - 0.03, cz, sw, 0.06, sd, { col: [0.6, 0.5, 0.42, 0.15] });
      const [wx, wz] = F.P(cx, cz); addFloor(wx, wz, sw / 2, sd / 2, 0, fy, true);
    }

    // Stone safety balustrade along west & north edges of the stairwell (south entry at z = +2.05 stays open)
    const stLen = hz1 - hz0;
    lbox(F, 'stone', hx0 - 0.08, fy + 0.42, (hz0 + hz1 + 0.06) / 2, 0.16, 0.84, stLen + 0.06, { col: [0.68, 0.66, 0.62, 0.25] }, true);
    lbox(F, 'stone', hx0 - 0.08, fy + 0.88, (hz0 + 0.03 + hz1 + 0.09) / 2, 0.22, 0.08, stLen + 0.06, { col: [0.74, 0.72, 0.68, 0.28] });
    lbox(F, 'stone', (hx0 - 0.16 + hx1 + 0.08) / 2, fy + 0.42, hz0 - 0.08, (hx1 - hx0) + 0.24, 0.84, 0.16, { col: [0.68, 0.66, 0.62, 0.25] }, true);
    lbox(F, 'stone', (hx0 - 0.19 + hx1 + 0.11) / 2, fy + 0.88, hz0 - 0.08, (hx1 - hx0) + 0.30, 0.08, 0.22, { col: [0.74, 0.72, 0.68, 0.28] });

    // 20 wide descending stone steps from z = +1.95 (fy) down to z = -2.40 (by)
    const nSt = 20, stepH = (fy - by) / nSt, zTop = 1.95, zBot = -2.40, run = (zTop - zBot) / nSt;
    const stX = (hx0 + hx1) / 2, stW = (hx1 - hx0) - 0.06;
    for (let i = 0; i < nSt; i++) {
      const sy = by + stepH * (i + 1), sz = zBot + (i + 0.5) * run, th = i < 2 ? sy - by : 0.26;
      lbox(F, 'stone', stX, sy - th / 2, sz, stW, th, run, { col: [0.6, 0.58, 0.54, 0.16] }, true, 'stair');
    }
    // Solid stone plinth beneath the upper half of the staircase so fighters cannot get wedged under the steps
    const underH = Math.max(1.2, (fy - by) * 0.48);
    lbox(F, 'mossstone', stX, by + underH / 2, 0.85, stW - 0.02, underH, 2.3, { col: [0.44, 0.43, 0.41, 0.15], uvs: 3 }, true);

    // 2. Spacious 15.6 x 15.6 m underground crypt arena floor & perimeter walls
    const W_HALF = 7.8, W_THICK = 0.6, C_WALL = [0.48, 0.46, 0.44, 0.15];
    lbox(F, 'stone', 0, by - 0.16, 0, W_HALF * 2, 0.32, W_HALF * 2, { col: [0.46, 0.45, 0.43, 0.16], uvs: 3, skip: 'b' });
    addFloor(x, z, W_HALF + 0.4, W_HALF + 0.4, 0, by, false);
    const perimH = roomH;
    for (const [wx, wz, sx, sz] of [
      [0, -(W_HALF + W_THICK / 2), (W_HALF + W_THICK) * 2, W_THICK],
      [0, +(W_HALF + W_THICK / 2), (W_HALF + W_THICK) * 2, W_THICK],
      [-(W_HALF + W_THICK / 2), 0, W_THICK, W_HALF * 2],
      [+(W_HALF + W_THICK / 2), 0, W_THICK, W_HALF * 2],
    ]) {
      lbox(F, 'mossstone', wx, by + perimH / 2, wz, sx, perimH, sz, { col: C_WALL, uvs: 3, skip: 'tb' });
      addCol(x + wx, z + wz, sx / 2, sz / 2, 0, by - 0.5, surfY + 0.1);
    }

    // 4 vaulted stone corner pillars (tucked out at +/-5.3 m so the 10 x 11 m center fight arena stays wide open)
    const pOff = 5.3, C_PIL = [0.54, 0.52, 0.49, 0.16], beamCol = [0.38, 0.3, 0.22, 0.15];
    for (const sx of [-pOff, pOff]) for (const sz of [-pOff, pOff]) {
      lbox(F, 'stone', sx, by + 0.22, sz, 1.08, 0.44, 1.08, { col: C_PIL });
      lbox(F, 'mossstone', sx, by + roomH / 2, sz, 0.82, roomH - 0.88, 0.82, { col: C_PIL, uvs: 2.5 });
      addCol(x + sx, z + sz, 0.41, 0.41, 0, by, ceilY);
      lbox(F, 'stone', sx, ceilY - 0.22, sz, 1.12, 0.44, 1.12, { col: C_PIL });
    }
    // Vault ceiling ribs spanning between the 4 pillars and perimeter walls (staggered in Y to avoid intersection & ceiling z-fighting)
    for (const s of [-pOff, pOff]) {
      lbox(F, 'stone', s, ceilY - 0.19, 0, 0.42, 0.36, W_HALF * 2, { col: [0.44, 0.42, 0.4, 0.14], uvs: 3 });
      lbox(F, 'stone', 0, ceilY - 0.185, s, W_HALF * 2, 0.33, 0.42, { col: [0.44, 0.42, 0.4, 0.14], uvs: 3 });
    }
    lbox(F, 'timber', hx0 - 0.08, by + roomH / 2, hz0 - 0.08, 0.24, roomH, 0.24, { col: beamCol }, true);

    // 3. Crypt dressing tucked cleanly around the perimeter: west prison cells, 4 corner braziers, north trophy alcove
    B.detail = true;
    const barCol = [0.24, 0.24, 0.27, 0.16], cellX = -6.0, cellH = roomH;
    // Two recessed prison cells along the far west wall (x in [-7.8, -6.0], z in [-4.0, +4.0])
    for (const dz of [-4.0, 0.0, 4.0]) {
      lbox(F, 'stone', -6.88, by + cellH / 2, dz, 1.84, cellH, 0.26, { col: [0.48, 0.46, 0.44, 0.14] }, true);
    }
    // South cell bars (closed: z in [0.15, 3.85]) + north cell partial bars (z in [-3.85, -1.45]) with ajar open gate
    for (let k = 0; k < 11; k++) {
      lbox(F, 'metal', cellX, by + cellH / 2, 0.28 + k * 0.34, 0.06, cellH, 0.06, { col: barCol });
    }
    lbox(F, 'metal', cellX, by + 1.0, 2.0, 0.08, 0.06, 3.8, { col: barCol });
    lbox(F, 'metal', cellX, by + 2.4, 2.0, 0.08, 0.06, 3.8, { col: barCol });
    addCol(x + cellX, z + 2.0, 0.08, 1.9, 0, by, by + cellH);
    for (let k = 0; k < 7; k++) {
      lbox(F, 'metal', cellX, by + cellH / 2, -3.72 + k * 0.35, 0.06, cellH, 0.06, { col: barCol });
    }
    lbox(F, 'metal', cellX, by + 1.0, -2.68, 0.08, 0.06, 2.4, { col: barCol });
    lbox(F, 'metal', cellX, by + 2.4, -2.68, 0.08, 0.06, 2.4, { col: barCol });
    addCol(x + cellX, z - 2.68, 0.08, 1.2, 0, by, by + cellH);
    // Ajar iron gate swung outward from (-6.0, -1.45) so players can enter the north cell
    for (let k = 1; k <= 3; k++) {
      lbox(F, 'metal', cellX + k * 0.24, by + 1.25, -1.45 + k * 0.22, 0.05, 2.5, 0.05, { col: barCol });
    }
    lbox(F, 'metal', cellX + 0.44, by + 0.9, -1.04, 0.06, 0.05, 1.05, { rot: 0.76, col: barCol });
    lbox(F, 'metal', cellX + 0.44, by + 2.05, -1.04, 0.06, 0.05, 1.05, { rot: 0.76, col: barCol });
    // Cell stone benches & scattered prisoner bones
    lbox(F, 'stone', -7.35, by + 0.26, -2.1, 0.76, 0.52, 2.2, { col: [0.52, 0.5, 0.47, 0.15] }, true);
    lbox(F, 'stone', -7.35, by + 0.26, 2.0, 0.76, 0.52, 2.2, { col: [0.52, 0.5, 0.47, 0.15] }, true);
    lbox(F, 'white', -6.65, by + 0.04, -2.6, 0.55, 0.06, 0.08, { rot: 0.4, col: [0.8, 0.76, 0.68, 0.18] });
    lbox(F, 'white', -6.48, by + 0.06, -2.45, 0.17, 0.14, 0.16, { rot: 1.1, col: [0.8, 0.76, 0.68, 0.18] });
    lbox(F, 'white', -6.75, by + 0.04, 1.5, 0.52, 0.05, 0.07, { rot: -0.6, col: [0.78, 0.74, 0.66, 0.18] });

    // 4 corner flickering braziers framing the arena (2 warm point lights + 4 fire bowls)
    const brPos = [[-4.1, -4.1, true], [4.1, 4.1, true], [4.1, -4.1, false], [-4.1, 4.1, false]];
    for (const [bx, bz, hasLight] of brPos) {
      const brX = x + bx, brZ = z + bz;
      B.cyl('metal', brX, by, brZ, 0.12, 1.0, 6, { col: [0.22, 0.2, 0.2, 0.18] });
      B.cyl('metal', brX, by + 1.0, brZ, 0.24, 0.34, 6, { col: [0.26, 0.23, 0.22, 0.18], r2: 0.42, bot: true });
      B.box('emis', brX, by + 1.38, brZ, 0.46, 0.26, 0.46, 0, { col: [1, 0.52, 0.14, 1] });
      addCol(brX, brZ, 0.34, 0.34, 0, by, by + 1.5);
      if (hasLight) W.braziers.push(addLight(brX, by + 2.35, brZ, 0xff9b45, 15, 1.38));
      addFire(brX, by + 1.05, brZ, 'brazier');
    }

    // North crypt trophy alcove: low stone dais, dungeon chest, armory weapon rack, crates/barrels & floor loot
    lbox(F, 'stone', -0.4, by + 0.14, -7.0, 5.2, 0.28, 1.6, { col: [0.54, 0.52, 0.49, 0.16] }, true);
    pChest(F, -0.4, -7.0, by + 0.28, 0, 'crypt');
    lbox(F, 'timber', -2.0, by + 1.28, -7.35, 1.85, 2.0, 0.24, { col: [0.55, 0.44, 0.34, 0.18] }, true);
    addContainer(F, -2.0, by + 1.28, -7.0, 'rack', 'armory');
    pCrate(F, 2.7, -7.0, by, 'military', true);
    pBarrel(F, 3.7, -6.9, by, 'food', true);
    pCrate(F, -4.2, 7.0, by, 'military', true);
    pBarrel(F, -3.1, 7.1, by, 'house', true);
    groundLoot(x - 1.1, by + 0.32, z - 6.7, 'armory', 0.9);
    B.detail = false;

    // Underground indoor lighting/weather volume covering the entire 16 x 16 m basement (stops at surfY + 0.1)
    W.indoor.push({ x, z, hx: W_HALF + 0.4, hz: W_HALF + 0.4, c: 1, s: 0, y1: surfY + 0.1, ex: W_HALF + 0.5, ez: W_HALF + 0.5 });

    // Basement demi-boss spawn (The Hollow Castellan or The Iron Jailer) centered in the open arena
    W.spawns.push({ x: x - 2.0, z: z - 1.4, y: by, zone: 'basement_boss', next: 0, indoor: true, boss: true });

    // Ground floor furnishings inside the tower (clear of stairwell)
    pCrate(F, -2.0, -2.0, fy, 'military');
    pChest(F, 0.3, -2.8, fy, 0.2, 'military');
    pBarrel(F, -2.6, 1.0, fy, 'military', false);
    groundLoot(x - 0.5, fy + 0.05, z + 0.6, 'military', 1);
  } else {
    B.cyl('planks', x, y + 0.1, z, r - 0.4, 0.15, 10, { top: true, col: [0.6, 0.5, 0.42, 0.15] });
    addFloor(x, z, r - 0.6, r - 0.6, 0, fy);
    pCrate(F, -2, -2, fy, 'military'); pChest(F, 1.8, -2.2, fy, 0.4, 'military'); pBarrel(F, -2.6, 1.0, fy, 'military', false);
    groundLoot(x + 0.5, fy + 0.05, z + 0.5, 'military', 1);
  }
  W.indoor.push({ x, z, hx: r - 0.5, hz: r - 0.5, c: 1, s: 0, y1: y + Hh, ex: r, ez: r });
  // soldiers' camp (positioned cleanly outside the stone watchtower courtyard apron)
  const campOff = hasBase ? 2.5 : 0;
  for (const [tx, tz, ry] of [[x + 12 + campOff, z + 8 + campOff * 0.4, 0.4], [x + 6 + campOff, z + 14 + campOff * 0.5, -0.8]]) tent(tx, tz, ry, 'military');
  campfire(x + 12 + campOff, z + 15 + campOff * 0.4);
  for (let i = 0; i < 6; i++) W.spawns.push({ x: x + (R() - 0.3) * 20, z: z + (R() - 0.2) * 20, zone: 'guard', next: 0 });
  occMark(x - (hasBase ? 13 : 8), z - (hasBase ? 13 : 8), x + 18 + campOff, z + 20 + campOff);
  W.places.push({ name, x, z: z - 12 });
  W.buildingsDrawn.push({ x, z, w: 9, d: 9, ry: 0, c: '#5d5a56', round: true });
}
export function tent(x, z, ry, loot) {
  const y = terrainH(x, z), F = frame(x, z, ry);
  // on a slope the tent stands on its highest corner and its cloth runs down into the ground on the low side
  const hs = [[-1.75, -1.55], [1.75, -1.55], [1.75, 1.55], [-1.75, 1.55]].map(([a, b]) => { const [px, pz] = F.P(a, b); return terrainH(px, pz); });
  const top = Math.max(...hs), low = Math.min(...hs) - 0.25, col = [0.75, 0.68, 0.55, 1], gcol = [0.6, 0.55, 0.45, 1];
  B.roof('cloth', 'cloth', x, top, z, 3.4, 3, 2.1, ry, { oh: 0.05, col, gcol });
  if (top - low > 0.3) {
    const eave = top - 0.05 * 2.1 / 1.5, C = [[-1.75, 1.55], [1.75, 1.55], [1.75, -1.55], [-1.75, -1.55]].map(([a, b]) => F.P(a, b));
    for (let i = 0; i < 4; i++) {
      const a = C[i], b = C[(i + 1) % 4], ya = i % 2 ? top : eave;
      B.quad('cloth', [a[0], low, a[1]], [b[0], low, b[1]], [b[0], ya, b[1]], [a[0], ya, a[1]], [0, 0], [1.2, 0.4], null, i % 2 ? gcol : col);
    }
  }
  addCol(x, z, 1.7, 1.5, ry, low, top + 2);
  pCrate(F, 0, 2.2, y, loot);
  occMark(x - 3, z - 3, x + 3, z + 3);
}
export function campfire(x, z) {
  const y = terrainH(x, z);
  for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28; B.box('rock', x + Math.cos(a) * 0.8, y + 0.12, z + Math.sin(a) * 0.8, 0.35, 0.25, 0.3, a); }
  B.box('emis', x, y + 0.15, z, 0.7, 0.2, 0.7, 0.4, { col: [1, 0.45, 0.1, 1] });
  W.braziers.push(addLight(x, y + 1, z, 0xff7a30, 10, 1.3)); addFire(x, y, z, 'camp');
}
export function shrine(x, z) {
  const y = terrainH(x, z);
  B.box('stone', x, y + 0.4, z, 1.2, 0.8, 1.2, 0); B.box('timber', x, y + 1.9, z, 0.2, 2.6, 0.2, 0); B.box('timber', x, y + 2.6, z, 1.2, 0.18, 0.18, 0);
  B.roof('planks', 'planks', x, y + 3.2, z, 0.6, 0.7, 0.4, 0, { oh: 0.1 });
  addCol(x, z, 0.6, 0.6, 0, y, y + 1);
  addContainer(frame(x, z, 0), 0, y + 0.85, 0.8, 'box', 'shrine');
}
export function chapel(x, z, ry) {
  const r = house({ x, z, w: 7, d: 11, ry, enter: true, wall: 'stone', roof: 'tiles', H1: 4.2, kind: 'house', loot: 'church', doorX: 0 });
  const [bx, bz] = r.F.P(0, -5.5); B.box('stone', bx, r.fy + 6, bz, 2.4, 3, 2.4, ry); B.cone('tiles', bx, r.fy + 7.38, bz, 2, 3.12, 4, { rot: ry });
}

// ======================= bridges (any angle; sloped deck & rails with grounded pilings) =======================
function slopedBeam(F, mat, x0, y0, x1, y1, lz, thickY, wz, o = {}) {
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1;
  const hw = wz / 2, col = o.col || [1, 1, 1, 1], uvs = o.uvs || 2;
  const P = (lx, ly, z) => { const [wx, wz2] = F.P(lx, z); return [wx, ly, wz2]; };
  const N = (nx, ny, nz) => { const [wx, wz2] = rotY(nx, nz, F.c, F.s); return [wx, ny, wz2]; };
  const nTop = N(-dy / L, dx / L, 0), nBot = N(dy / L, -dx / L, 0);
  const nPos = N(0, 0, 1), nNeg = N(0, 0, -1);
  const b0 = y0 - thickY, b1 = y1 - thickY;
  // top & bottom faces
  B.quad(mat, P(x0, y0, lz - hw), P(x1, y1, lz - hw), P(x1, y1, lz + hw), P(x0, y0, lz + hw), [0, 0], [L / uvs, wz / uvs], nTop, col);
  B.quad(mat, P(x0, b0, lz + hw), P(x1, b1, lz + hw), P(x1, b1, lz - hw), P(x0, b0, lz - hw), [0, 0], [L / uvs, wz / uvs], nBot, col);
  // side faces (+z and -z)
  B.quad(mat, P(x0, b0, lz + hw), P(x1, b1, lz + hw), P(x1, y1, lz + hw), P(x0, y0, lz + hw), [0, 0], [L / uvs, thickY / uvs], nPos, col);
  B.quad(mat, P(x1, b1, lz - hw), P(x0, b0, lz - hw), P(x0, y0, lz - hw), P(x1, y1, lz - hw), [0, 0], [L / uvs, thickY / uvs], nNeg, col);
  if (o.cap0) B.quad(mat, P(x0, b0, lz - hw), P(x0, b0, lz + hw), P(x0, y0, lz + hw), P(x0, y0, lz - hw), [0, 0], [wz / uvs, thickY / uvs], N(-1, 0, 0), col);
  if (o.cap1) B.quad(mat, P(x1, b1, lz + hw), P(x1, b1, lz - hw), P(x1, y1, lz - hw), P(x1, y1, lz + hw), [0, 0], [wz / uvs, thickY / uvs], N(1, 0, 0), col);
}

export function bridge(ax, az, bx, bz) {
  const len = Math.hypot(bx - ax, bz - az), ry = Math.atan2(-(bz - az), bx - ax), cx = (ax + bx) / 2, cz = (az + bz) / 2, F = frame(cx, cz, ry), hw = 2.7;
  const ya = Math.max(terrainH(ax, az), 0.3) + 0.18, yb = Math.max(terrainH(bx, bz), 0.3) + 0.18;
  const arch = Math.min(1.2, len * 0.04);
  const n = Math.max(4, Math.ceil(Math.max(len / 2, (Math.abs(yb - ya) + arch * 2) / 0.35))), seg = len / n;
  const yAt = (t) => lerp(ya, yb, t) + Math.sin(Math.PI * t) * arch;
  const railZ = hw - 0.1, pileZ = hw - 0.32;
  const deckCol = [0.75, 0.6, 0.45, 1];

  // Continuous sloped deck, longitudinal stringers, handrails, and floors/colliders per span segment
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    const x0 = -len / 2 + len * t0, x1 = -len / 2 + len * t1, xm = (x0 + x1) / 2;
    const y0 = yAt(t0), y1 = yAt(t1), ym = (y0 + y1) / 2;
    const cap0 = i === 0, cap1 = i === n - 1;
    slopedBeam(F, 'planks', x0, y0, x1, y1, 0, 0.28, hw * 2, { col: deckCol, uvs: 1.5, cap0, cap1 });
    const [fx, fz] = F.P(xm, 0);
    addFloor(fx, fz, seg / 2 + 0.05, hw, ry, ym);
    const inset = Math.min(0.4, 0.02 / seg);
    const bx0 = cap0 ? x0 + 0.02 : x0, bx1 = cap1 ? x1 - 0.02 : x1;
    const by0 = cap0 ? lerp(y0, y1, inset) : y0, by1 = cap1 ? lerp(y0, y1, 1 - inset) : y1;
    for (const sg of [-1, 1]) {
      // Underside longitudinal stringer beams tying the pilings together (shortened 2 cm at bridge ends so end caps don't Z-fight deck)
      slopedBeam(F, 'timber', bx0, by0 - 0.22, bx1, by1 - 0.22, sg * pileZ, 0.26, 0.24, { uvs: 2, cap0, cap1 });
      // Continuous sloped top rail and mid rail (shortened 2 cm inside end posts)
      slopedBeam(F, 'timber', bx0, by0 + 0.88, bx1, by1 + 0.88, sg * railZ, 0.11, 0.13, { uvs: 2, cap0, cap1 });
      slopedBeam(F, 'timber', bx0, by0 + 0.46, bx1, by1 + 0.46, sg * railZ, 0.08, 0.09, { uvs: 2, cap0, cap1 });
      const [cx2, cz2] = F.P(xm, sg * (hw - 0.05));
      addCol(cx2, cz2, seg / 2 + 0.05, 0.1, ry, ym - 0.2, ym + 1.05);
    }
  }

  // Railing posts at regular intervals (0..pn inclusive, firmly seated into deck) & symmetrically spaced grounded pilings
  const pn = Math.max(2, Math.ceil(len / 2));
  const nb = pn <= 4 ? 1 : Math.floor((pn - 1) / 2.5);
  const bents = new Set();
  for (let k = 1; k <= nb; k++) bents.add(Math.round(k * pn / (nb + 1)));
  for (let i = 0; i <= pn; i++) {
    const t = i / pn, lx = -len / 2 + len * t, yj = yAt(t), isEnd = i === 0 || i === pn;
    const pw = isEnd ? 0.22 : 0.16;
    const postTop = yj + (isEnd ? 1.0 : 0.92), postBot = yj - 0.34;
    for (const sg of [-1, 1]) {
      lbox(F, 'timber', lx, (postTop + postBot) / 2, sg * railZ, pw, postTop - postBot, pw);
    }
    if (isEnd) {
      // Solid stone bank abutment anchored deep into the terrain on both banks
      const [ax2, az2] = F.P(lx, 0);
      const abBot = Math.min(terrainH(ax2, az2), yj - 1.2) - 1.5, abTop = yj - 0.14;
      lbox(F, 'stone', lx + (i === 0 ? -0.25 : 0.25), (abTop + abBot) / 2, 0, 0.95, abTop - abBot, hw * 2 + 0.24, { uvs: 2 });
    } else if (bents.has(i)) {
      // Transverse timber cap beam directly under deck & stringers
      lbox(F, 'timber', lx, yj - 0.38, 0, 0.36, 0.24, hw * 2 - 0.12);
      // Support pilings extending continuously from deep in the riverbed straight up into the deck/cap beam
      for (const sg of [-1, 1]) {
        const [px, pz] = F.P(lx, sg * pileZ);
        const bedY = Math.min(terrainH(px, pz), yj - 1.5) - 1.6, topY = yj - 0.14;
        lbox(F, 'timber', lx, (bedY + topY) / 2, sg * pileZ, 0.34, topY - bedY, 0.34);
      }
    }
  }

  const ex = len / 2 + 3; occMark(cx - ex, cz - ex, cx + ex, cz + ex);
  W.bridges.push({ x: cx, z: cz, ax, az, bx, bz, len });
}

// made grounds painted at 0.5 m: r roads, g cobbles, b field soil, a flagstones
export function paintGround(k, pts) { W.paint.push({ k, pts }); }
export function paintRect(k, x0, z0, x1, z1) { paintGround(k, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]); }

// ======================= vegetation =======================
// Plants are scattered per 64 m chunk with the chunk's own random stream. Chunks near the camera draw the modelled
// trees and bushes (two batched meshes, instances added and removed as chunks come and go), rocks and flowers; chunks
// further out draw each tree as a few crossed cards. Every tree keeps an id (chunk and number) so it can be felled for good.
let TREES = null;
const TREE_Y = 1.35, TREE_XZ = 1.08;
const TREE_KINDS = ['oak', 'pine', 'dead', 'birch', 'willow', 'autumn', 'cypress', 'orchard', 'gnarled'];
const FAR_POOL = { oak: 'oakFar', pine: 'pineFar', dead: 'deadFar', birch: 'birchFar', willow: 'willowFar', autumn: 'autumnFar', cypress: 'cypressFar', orchard: 'orchardFar', gnarled: 'deadFar' };
const FAR_POOLS = ['oakFar', 'pineFar', 'deadFar', 'birchFar', 'willowFar', 'autumnFar', 'cypressFar', 'orchardFar'];
const NO_SHADOW_KINDS = new Set(['bush', 'berry', 'gorse', 'heather', 'bramble', 'ferncluster', 'cattail', 'hedgerow', 'mosslog']);
const GROUND_FLORA_KINDS = new Set(['heather', 'mosslog', 'bramble', 'ferncluster', 'cattail']);
const stumpScale = (kind) => (kind === 'birch' || kind === 'cypress' || kind === 'orchard') ? 0.72 : kind === 'pine' ? 0.8 : 1;
let TREES_PROM = null;
export function loadTrees() {
  if (TREES) return Promise.resolve(TREES);
  if (TREES_PROM) return TREES_PROM;
  TREES_PROM = (async () => {
    try {
      const [j, bin] = await Promise.all([fetch('models/trees.json').then((r) => r.json()), fetchBin('models/trees.bin')]);
      TREES = { kinds: j.kinds, geo: {} };
      for (const [name, e] of Object.entries(j.variants)) {
        const parts = {};
        for (const pn of ['solid', 'cards']) {
          const p = e[pn]; if (!p) continue;
          const f = (k) => new Float32Array(bin, p[k][0] * 1, p[k][1]);
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(f('pos'), 3)); g.setAttribute('normal', new THREE.BufferAttribute(f('nrm'), 3));
          g.setAttribute('uv', new THREE.BufferAttribute(f('uv'), 2)); g.setAttribute('color', new THREE.BufferAttribute(f('col'), 4));
          g.setAttribute('aT', new THREE.BufferAttribute(f('t'), 1)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, p.idx[0], p.idx[1]), 1));
          // trees stand a third taller than modelled (a touch wider to keep them from looking stretched); bushes as they are
          if (/^(oak|pine|dead)/.test(name)) g.scale(TREE_XZ, TREE_Y, TREE_XZ);
          g.computeBoundingSphere(); g.computeBoundingBox(); parts[pn] = g;
        }
        TREES.geo[name] = parts;
      }
    } catch (err) { console.warn('trees: using cards only', err.message); TREES = { kinds: {}, geo: {} }; }
    const ex = buildExtraFlora();
    Object.assign(TREES.kinds, ex.kinds);
    Object.assign(TREES.geo, ex.geo);
    return TREES;
  })();
  return TREES_PROM;
}
// a kind with modelled variants gets one picked by position, so a place always grows the same tree
const variantOf = (kind, x, z) => { const v = TREES?.kinds?.[kind]; return v ? v[Math.floor(hash2(Math.round(x * 3), Math.round(z * 3)) * v.length) % v.length] : kind; };
// a camera-facing-ish leaf card whose normals point out of the crown, so a canopy shades like one soft mass
function card(b, mat, c, w, h, yaw, pitch, roll, nc, col, nUp = 0, base = false) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const rot = (x, y) => { const x1 = x * cr - y * sr, y1 = x * sr + y * cr; const y2 = y1 * cp, z2 = y1 * sp; return [x1 * cy + z2 * sy, y2, -x1 * sy + z2 * cy]; };
  const g = b.g(mat, c[0], c[2]), tl = MATMAP[mat].t, out = [];
  const y0 = base ? 0 : -h / 2, y1 = base ? h : h / 2;
  for (const [x, y, u, v] of [[-w / 2, y0, 0, 0], [w / 2, y0, 1, 0], [w / 2, y1, 1, 1], [-w / 2, y1, 0, 1]]) {
    const o = rot(x, y), p = [c[0] + o[0], c[1] + o[1], c[2] + o[2]];
    let n = [p[0] - nc[0], p[1] - nc[1] + nUp, p[2] - nc[2]]; const l = Math.hypot(...n) || 1; n = [n[0] / l, n[1] / l, n[2] / l];
    const cc = typeof col === 'function' ? col(p) : col;
    out.push(b.vert(g, p, n, [u, v], cc, tl));
  }
  g.i.push(out[0], out[1], out[2], out[0], out[2], out[3]);
}
// small things and the far stand-ins: rocks, flower clumps, and card trees sized to the modelled ones
export function plantGeos() {
  const geos = {};
  const mk = (force, fn, seed = 1) => { const b = new Builder(1e6); b.force = force; const r = rng(seed); fn(b, r); return b.one(); };
  geos.rock = mk('A', (b) => {
    const g = new THREE.IcosahedronGeometry(1, 1); const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) { const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i); const k = 0.82 + 0.3 * vnoise(x * 1.7 + 3, z * 1.7 + y * 1.3); pa.setXYZ(i, x * k, y * k, z * k); }
    g.computeVertexNormals();
    b.geo('rock', g, new THREE.Matrix4().makeScale(1.3, 0.7, 1).setPosition(0, 0.25, 0), [0.9, 0.9, 0.88, 1]);
  }, 51);
  geos.flowers = mk('AF', (b) => { for (let i = 0; i < 3; i++) card(b, 'flowers', [0, 0, 0], 0.7, 0.55, i / 3 * Math.PI, 0, 0, [0, -3, 0], [1, 1, 1, 1], 0, true); });
  const size = (v, d) => { const g = TREES?.geo?.[v]?.solid; if (!g) return d; const bb = g.boundingBox; return [Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z), bb.max.y]; };
  const [ow, oh] = size('oak0', [6, 8]), [pw, ph] = size('pine0', [5, 9]), [dw, dh] = size('dead0', [4, 6]);
  // far oak: a trunk and a crown of three crossed leaf cards
  geos.oakFar = mk('AF', (b) => {
    for (let k = 0; k < 2; k++) card(b, 'bark', [0, 0, 0], 0.5, oh * 0.45, k * Math.PI / 2, 0, 0, [0, oh * 0.2, 0], [0.75, 0.7, 0.65, 1], 0, true);
    for (let k = 0; k < 3; k++) card(b, 'leaves', [0, oh * 0.62, 0], ow * 0.95, oh * 0.72, k / 3 * Math.PI, 0, 0, [0, oh * 0.5, 0], [0.62, 0.74, 0.52, 1], 1.5);
  });
  geos.pineFar = mk('AF', (b) => { for (let k = 0; k < 3; k++) card(b, 'pine', [0, -0.2, 0], pw * 0.85, ph * 1.02, k / 3 * Math.PI, 0, 0, [0, ph * 0.4, 0], [0.92, 1.02, 0.96, 1], 1.0, true); });
  geos.deadFar = mk('AF', (b) => { for (let k = 0; k < 2; k++) card(b, 'bark', [0, 0, 0], dw * 0.12, dh * 0.95, k * Math.PI / 2, 0, 0, [0, dh * 0.4, 0], [0.7, 0.68, 0.66, 1], 0, true); });
  geos.stump = mk('A', (b) => { b.cyl('bark', 0, -0.2, 0, 0.34, 0.6, 7, { col: [0.9, 0.85, 0.8, 1] }); b.cyl('planks', 0, 0.38, 0, 0.32, 0.03, 7, { top: true, col: [1, 0.9, 0.7, 1] }); });
  Object.assign(geos, floraFarGeos());
  return geos;
}
// one instanced mesh holding many chunks' worth of one plant, each chunk a contiguous run (closed up when a chunk leaves)
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const mtx = (x, y, z, ry, sc) => { _q.setFromAxisAngle(_up, ry); _s.set(sc, sc, sc); _p.set(x, y, z); return _m.compose(_p, _q, _s); };
const ZM = new THREE.Matrix4().makeScale(0, 0, 0);
class Pool {
  constructor(geo, mat, cap, cast = false) {
    this.im = new THREE.InstancedMesh(geo, mat, cap); this.im.count = 0; this.im.frustumCulled = false; this.cap = cap; this.r = new Map(); this.dirty = false;
    this.im.userData.noCast = !cast; this.im.matrixAutoUpdate = false; scene.add(this.im);
  }
  add(owner, list) {
    if (!list.length) return;
    const s = this.im.count, n = Math.min(list.length, this.cap - s); if (n <= 0) return;
    for (let i = 0; i < n; i++) { const it = list[i]; this.im.setMatrixAt(s + i, mtx(it[0], it[1], it[2], it[3], it[4])); }
    this.im.count += n; this.r.set(owner, [s, n]); this.dirty = true;
  }
  remove(owner) {
    const e = this.r.get(owner); if (!e) return; const [s, n] = e, a = this.im.instanceMatrix.array;
    a.copyWithin(s * 16, (s + n) * 16, this.im.count * 16); this.im.count -= n;
    for (const v of this.r.values()) if (v[0] > s) v[0] -= n;
    this.r.delete(owner); this.dirty = true;
  }
  hide(owner, i) { const e = this.r.get(owner); if (e && i < e[1]) { this.im.setMatrixAt(e[0] + i, ZM); this.dirty = true; } }
  flush() { if (!this.dirty) return; this.dirty = false; const a = this.im.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(16, this.im.count * 16)); a.needsUpdate = true; this.im.visible = this.im.count > 0; }
}
let GEOS = null, POOLS = null;
function initPlants() {
  GEOS = plantGeos();
  POOLS = { rock: new Pool(GEOS.rock, MATS.A, 8000, true), flowers: new Pool(GEOS.flowers, MATS.AF, 8000), stump: new Pool(GEOS.stump, MATS.A, 2000, true),
    oakFar: new Pool(GEOS.oakFar, MATS.AF, 40000), pineFar: new Pool(GEOS.pineFar, MATS.AF, 40000), deadFar: new Pool(GEOS.deadFar, MATS.AF, 12000),
    birchFar: new Pool(GEOS.birchFar, MATS.AF, 18000), willowFar: new Pool(GEOS.willowFar, MATS.AF, 24000), autumnFar: new Pool(GEOS.autumnFar, MATS.AF, 18000),
    cypressFar: new Pool(GEOS.cypressFar, MATS.AF, 12000), orchardFar: new Pool(GEOS.orchardFar, MATS.AF, 6000) };
  NEAR = Object.keys(TREES?.geo || {}).length ? { parts: new Map(), cells: new Set(), dirty: true, hv1: 0, hv2: 0, nVis: -1, hs1: 0, hs2: 0, nShd: -1 } : null;
}
// ---- modelled plants near the camera (3D LOD0 hero + 3D LOD1 mid/shadow proxy + distance-culled undergrowth) ----
// Each model variant has a hero instanced mesh (LOD0), an optional sculpted 3D mid-distance mesh (LOD1), and a shadow
// mesh on layer 1 (using LOD1 silhouette geometry when available). Plants live in 16 m cells; each frame visible cells
// scatter into per-part buckets with hysteresis and only upload GPU buffers when a part's cell set actually changes.
let NEAR = null;
const NCELL = 16;
// Squared distance hysteresis rings (metres^2): [upgradeToLod0, downgradeToLod1, unCullFromFar, cullToFar]
const TREE_LOD_IN2 = 62 * 62, TREE_LOD_OUT2 = 72 * 72;
const BUSH_LOD_IN2 = 38 * 38, BUSH_LOD_OUT2 = 46 * 46, BUSH_MAX_IN2 = 142 * 142, BUSH_MAX_OUT2 = 154 * 154;
const GND_LOD_IN2 = 30 * 30, GND_LOD_OUT2 = 38 * 38, GND_MAX_IN2 = 92 * 92, GND_MAX_OUT2 = 104 * 104;
function nearPart(key) {
  let P = NEAR.parts.get(key); if (P) return P;
  const [v, part] = key.split('|'), entry = TREES.geo[v], geo = entry[part];
  const kind = v.replace(/\d+$/, '');
  const castShadow = !NO_SHADOW_KINDS.has(kind);
  const tierKind = castShadow ? 0 : (GROUND_FLORA_KINDS.has(kind) ? 2 : 1);
  const midGeo = (part === 'solid' && entry.mid) || null;
  const shadowGeo = midGeo || geo;
  P = {
    key, geo, midGeo, shadowGeo,
    mat: part === 'solid' ? MATS.TS : MATS.AF,
    main: null, mid: null, shadow: null,
    top: geo.boundingBox.max.y, castShadow, tierKind,
    _b0: [], _b1: [], _bs: [], _n0: 0, _n1: 0, _ns: 0,
    _th0: 0, _th1: 0, _ths: 0,
    _h0: 0, _h1: 0, _hs: 0, _c0: -1, _c1: -1, _cs: -1,
  };
  NEAR.parts.set(key, P); return P;
}
function nearMesh(P, cap, mode) {
  const geo = mode === 'mid' ? P.midGeo : mode === 'shadow' ? P.shadowGeo : P.geo;
  const im = new THREE.InstancedMesh(geo, P.mat, cap); im.count = 0; im.frustumCulled = false; im.matrixAutoUpdate = false;
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.userData.nearTree = true;
  if (mode === 'shadow') {
    im.layers.set(1); im.castShadow = true; im.receiveShadow = false; im.userData.noReceive = true;
    if (P.mat.userData?.depth) im.customDepthMaterial = P.mat.userData.depth;
  } else {
    im.userData.noCast = true; im.castShadow = false; im.receiveShadow = true;
  }
  scene.add(im); return im;
}
function nearCell(ch, x, z) {
  const i = clamp(Math.floor((x - ch.ci * CHUNK) / NCELL), 0, CHUNK / NCELL - 1), j = clamp(Math.floor((z - ch.cj * CHUNK) / NCELL), 0, CHUNK / NCELL - 1), k = j * (CHUNK / NCELL) + i;
  const cells = ch.cells || (ch.cells = []);
  let c = cells[k];
  if (!c) {
    const x0 = ch.ci * CHUNK + i * NCELL, z0 = ch.cj * CHUNK + j * NCELL;
    c = cells[k] = { id: ch.key * 16 + k, x0, z0, x1: x0 + NCELL, z1: z0 + NCELL, y0: 1e9, y1: -1e9, runs: new Map(), list: null, _lt: 1, _lb: 1, _lg: 1 };
  }
  return c;
}
function nearAdd(ch, v, x, y, z, ry, sc, who) {
  const c = nearCell(ch, x, z);
  for (const part of ['solid', 'cards']) {
    if (!TREES.geo[v]?.[part]) continue;
    const key = v + '|' + part, P = nearPart(key);
    let r = c.runs.get(key); if (!r) c.runs.set(key, r = []);
    if (who) (who.slots || (who.slots = [])).push([c, key, r.length / 16]);
    mtx(x, y, z, ry, sc).toArray(r, r.length);
    c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y + P.top * sc);
  }
}
const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _bx = new THREE.Box3(), _cf = new THREE.Vector3();
const _vis = [], _shd = [];
function stepTier3(cur, d2, lodIn2, lodOut2, maxIn2, maxOut2) {
  if (d2 > maxOut2) return 2;
  if (d2 < lodIn2) return 0;
  if (cur === 0) return d2 > lodOut2 ? 1 : 0;
  if (cur === 2) return d2 < maxIn2 ? 1 : 2;
  return 1;
}
function nearUpload(P, mode, runs, floatsLen, hash, force) {
  const n = floatsLen >> 4;
  const hKey = mode === 'mid' ? '_h1' : mode === 'shadow' ? '_hs' : '_h0';
  const cKey = mode === 'mid' ? '_c1' : mode === 'shadow' ? '_cs' : '_c0';
  if (!force && P[hKey] === hash && P[cKey] === n) return;
  P[hKey] = hash; P[cKey] = n;
  let im = P[mode];
  if (n === 0) { if (im) { im.count = 0; im.visible = false; } return; }
  if (n > (im ? im.instanceMatrix.count : 0)) {
    if (im) { scene.remove(im); im.dispose(); }
    im = nearMesh(P, Math.max(64, 1 << Math.ceil(Math.log2(n * 1.25))), mode);
    P[mode] = im;
  }
  const a = im.instanceMatrix.array; let o = 0;
  for (let i = 0; i < runs.length; i++) { const r = runs[i]; a.set(r, o); o += r.length; }
  im.count = n; im.visible = true;
  im.instanceMatrix.clearUpdateRanges(); im.instanceMatrix.addUpdateRange(0, Math.max(16, floatsLen)); im.instanceMatrix.needsUpdate = true;
}
// pick the cells for the view (split into hero LOD0 + sculpted 3D LOD1) and for the sun's shadow box
export function cullNear(cam, shadowR = 52) {
  if (!NEAR || !NEAR.cells.size) {
    if (NEAR && NEAR.dirty) {
      NEAR.dirty = false; NEAR.nVis = -1; NEAR.nShd = -1;
      for (const P of NEAR.parts.values()) {
        if (P.main) { P.main.count = 0; P.main.visible = false; }
        if (P.mid) { P.mid.count = 0; P.mid.visible = false; }
        if (P.shadow) { P.shadow.count = 0; P.shadow.visible = false; }
        P._c0 = 0; P._c1 = 0; P._cs = 0;
      }
    }
    return;
  }
  cam.updateMatrixWorld(); _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
  cam.getWorldDirection(_cf); _cf.y = 0; if (_cf.lengthSq() < 1e-6) _cf.set(0, 0, -1); _cf.normalize();
  const cx = cam.position.x, cz = cam.position.z;
  const sx = cx + _cf.x * shadowR * 0.5, sz = cz + _cf.z * shadowR * 0.5, sr2 = (shadowR * 1.42 + 10) ** 2;
  _vis.length = 0; _shd.length = 0;
  let hv1 = 2166136261, hv2 = 16777619, hs1 = 2166136261, hs2 = 16777619;
  for (const c of NEAR.cells) {
    const cdx = Math.max(c.x0 - cx, 0, cx - c.x1), cdz = Math.max(c.z0 - cz, 0, cz - c.z1);
    const d2 = cdx * cdx + cdz * cdz;
    // Update per-cell hysteresis tiers (0 = hero LOD0, 1 = 3D mid LOD1, 2 = distance-culled undergrowth)
    if (c._lt === 0) { if (d2 > TREE_LOD_OUT2) c._lt = 1; } else if (d2 < TREE_LOD_IN2) c._lt = 0;
    c._lb = stepTier3(c._lb, d2, BUSH_LOD_IN2, BUSH_LOD_OUT2, BUSH_MAX_IN2, BUSH_MAX_OUT2);
    c._lg = stepTier3(c._lg, d2, GND_LOD_IN2, GND_LOD_OUT2, GND_MAX_IN2, GND_MAX_OUT2);
    _bx.min.set(c.x0 - 7, c.y0 - 1, c.z0 - 7); _bx.max.set(c.x1 + 7, c.y1 + 1, c.z1 + 7);
    if (_fr.intersectsBox(_bx)) {
      _vis.push(c);
      const token = Math.imul((c.id | 0) ^ ((c._lt) | (c._lb << 2) | (c._lg << 4)), 0x9e3779b1);
      hv1 = Math.imul(hv1 ^ token, 16777619) | 0;
      hv2 = (Math.imul(hv2, 31) + (c.id | 0) + ((c._lt + c._lb * 3 + c._lg * 9) << 16)) | 0;
    }
    const sdx = Math.max(c.x0 - sx, 0, sx - c.x1), sdz = Math.max(c.z0 - sz, 0, sz - c.z1);
    if (sdx * sdx + sdz * sdz < sr2) {
      _shd.push(c);
      const id = c.id | 0;
      hs1 = Math.imul(hs1 ^ id, 16777619) | 0;
      hs2 = (Math.imul(hs2, 31) + id) | 0;
    }
  }
  const redo = NEAR.dirty;
  const doV = redo || hv1 !== NEAR.hv1 || hv2 !== NEAR.hv2 || _vis.length !== NEAR.nVis;
  const doS = redo || hs1 !== NEAR.hs1 || hs2 !== NEAR.hs2 || _shd.length !== NEAR.nShd;
  NEAR.dirty = false; NEAR.hv1 = hv1; NEAR.hv2 = hv2; NEAR.nVis = _vis.length; NEAR.hs1 = hs1; NEAR.hs2 = hs2; NEAR.nShd = _shd.length;
  if (doV) {
    for (const P of NEAR.parts.values()) { P._b0.length = 0; P._b1.length = 0; P._n0 = 0; P._n1 = 0; P._th0 = 2166136261; P._th1 = 2166136261; }
    for (let i = 0; i < _vis.length; i++) {
      const c = _vis[i], list = c.list, cid = c.id | 0;
      if (!list) continue;
      for (let j = 0; j < list.length; j++) {
        const P = list[j][0], r = list[j][1];
        const tier = P.tierKind === 0 ? c._lt : P.tierKind === 1 ? c._lb : c._lg;
        if (tier === 2) continue;
        if (tier === 1 && P.midGeo) { P._b1.push(r); P._n1 += r.length; P._th1 = Math.imul(P._th1 ^ cid, 16777619) | 0; }
        else { P._b0.push(r); P._n0 += r.length; P._th0 = Math.imul(P._th0 ^ cid, 16777619) | 0; }
      }
    }
    for (const P of NEAR.parts.values()) {
      nearUpload(P, 'main', P._b0, P._n0, P._th0, redo);
      if (P.midGeo) nearUpload(P, 'mid', P._b1, P._n1, P._th1, redo);
    }
  }
  if (doS) {
    for (const P of NEAR.parts.values()) if (P.castShadow) { P._bs.length = 0; P._ns = 0; P._ths = 2166136261; }
    for (let i = 0; i < _shd.length; i++) {
      const c = _shd[i], list = c.list, cid = c.id | 0;
      if (!list) continue;
      for (let j = 0; j < list.length; j++) {
        const P = list[j][0];
        if (!P.castShadow) continue;
        const r = list[j][1];
        P._bs.push(r); P._ns += r.length; P._ths = Math.imul(P._ths ^ cid, 16777619) | 0;
      }
    }
    for (const P of NEAR.parts.values()) if (P.castShadow) nearUpload(P, 'shadow', P._bs, P._ns, P._ths, redo);
  }
}
// every tree is remembered so it can be felled (and found by whatever needs trees: spiders' webs, ents' groves)
const TG = 16, treeGrid = new Map();
const tgk = (x, z) => gk(Math.floor(x / TG), Math.floor(z / TG));
export function treesNear(x, z, r) {
  const out = [];
  for (let j = Math.floor((z - r) / TG); j <= Math.floor((z + r) / TG); j++) for (let i = Math.floor((x - r) / TG); i <= Math.floor((x + r) / TG); i++) { const L = treeGrid.get(gk(i, j)); if (L) for (const t of L) if (t.alive && Math.hypot(t.x - x, t.z - z) < r) out.push(t); }
  return out;
}
W.felled = new Set();
W.minedVeins = new Set();
export function fellTree(t) {
  if (!t.alive) return; t.alive = false; t.col.on = false; W.felled.add(t.id);
  if (t.slots) { for (const [c, key, i] of t.slots) { const r = c.runs.get(key); if (r) r.fill(0, i * 16, i * 16 + 16); } t.slots = null; if (NEAR) NEAR.dirty = true; }
  if (t.fi >= 0) POOLS[FAR_POOL[t.kind] || (t.kind + 'Far')]?.hide(t.ch, t.fi);
  refreshNav(t.x - 1.5, t.z - 1.5, t.x + 1.5, t.z + 1.5);
}
// a stump where a tree was felled (drawn while its chunk is near)
export function stumpTree(t) { const ch = t.ch; if (!ch) return; ch.stumps = (ch.stumps || []).filter((s) => s !== t); ch.stumps.push(t); if (ch.near) { POOLS.stump.remove(ch); POOLS.stump.add(ch, ch.stumps.map((q) => [q.x, q.y, q.z, 0, q.s * stumpScale(q.kind)])); } }

// ---- scattering a chunk ----
const VG = 12, VS = CHUNK / VG, BIOV = {};
const slopeAt = (x, z) => Math.hypot(terrainH(x + 2, z) - terrainH(x - 2, z), terrainH(x, z + 2) - terrainH(x, z - 2)) / 4;
export function* vegChunk(ch) {
  const x0 = ch.ci * CHUNK, z0 = ch.cj * CHUNK, r = rng(seedOf(ch.ci, ch.cj, 7)), b = BIOV;
  const trees = [], bushes = [], rocks = [], flowers = [];
  const spawnNear = (x, z) => W.playerSpawns.some(([sx, sz]) => Math.abs(x - sx) < 14 && Math.abs(z - sz) < 14);
  const blocked = (x, z, m = 5, minH = 1.4) => occAt(x, z) || roadDist(x, z) < m || terrainH(x, z) < minH || spawnNear(x, z) || nearBuilding(x, z, m >= 5 ? 3.0 : 1.0);
  for (let gj = 0; gj < VG; gj++) {
    for (let gi = 0; gi < VG; gi++) {
      const px = x0 + (gi + 0.5) * VS + (r() - 0.5) * 4.5, pz = z0 + (gj + 0.5) * VS + (r() - 0.5) * 4.5;
      const h = terrainH(px, pz); biomeAt(px, pz, b);
      const forest = forestAt(px, pz, h, b), roll = r(), clear = clearAt(px, pz);
      const line = 150 + vnoise(px / 90 + 3, pz / 90 - 5) * 40 - 30, mtn = b.mtn > 0.3 || h > 70, moor = b.hill > 0.6 && b.wood < 0.5;
      const wd = (b.wet > 0.35 || h < 7.5) ? exactWaterDist(px, pz) : 99;
      const rd = wd < 18 ? riverDist(px, pz) : null;
      const riverEdge = rd ? (rd.d - rd.w * 0.5) : 99;
      const onRiverBank = riverEdge > 1.6 && riverEdge < 13.5 && wd > 1.5 && h >= 0.42 && h < 6.0;
      const nearWater = wd > 1.4 && wd < 16.5 && h >= 0.55 && h < 6.2;
      const waterBoost = onRiverBank ? 0.27 : (nearWater ? 0.12 : 0);
      const treeP = forest > 0.56 ? Math.min(0.76, 0.55 + (forest > 0.66 ? 0.12 : 0) + (onRiverBank ? 0.14 : 0)) : 0.018 * (moor ? 0.4 : 1) + b.marsh * 0.03 + waterBoost;
      if (!clear && h < line && roll < treeP) {
        const minTreeH = onRiverBank ? 0.42 : (nearWater ? 0.65 : 1.4);
        const maxSlope = onRiverBank ? 0.85 : 1.1;
        if (blocked(px, pz, 5, minTreeH) || slopeAt(px, pz) > maxSlope) continue;
        const k = r();
        let kind;
        if (onRiverBank) kind = (h < 1.35 || k < 0.78) ? 'willow' : k < 0.92 ? 'birch' : 'oak';
        else if (b.marsh > 0.4) kind = k < 0.34 ? 'willow' : k < 0.55 ? 'gnarled' : k < 0.74 ? 'dead' : k < 0.89 ? 'oak' : 'pine';
        else if (nearWater) kind = (h < 1.35 || k < 0.62) ? 'willow' : k < 0.82 ? 'birch' : 'oak';
        else if (mtn) kind = k < 0.64 ? 'pine' : k < 0.82 ? 'cypress' : (k < 0.92 && h < 105) ? 'birch' : 'dead';
        else if (forest > 0.65) kind = k < 0.27 ? 'oak' : k < 0.55 ? 'pine' : k < 0.73 ? 'autumn' : k < 0.87 ? 'birch' : k < 0.93 ? 'cypress' : k < 0.965 ? 'gnarled' : 'dead';
        else if (moor) kind = k < 0.32 ? 'pine' : k < 0.56 ? 'gnarled' : k < 0.74 ? 'birch' : k < 0.88 ? 'dead' : 'oak';
        else kind = k < 0.30 ? 'oak' : k < 0.52 ? 'birch' : k < 0.70 ? 'autumn' : (k < 0.82 && h < 35 && b.marsh < 0.25) ? 'orchard' : k < 0.93 ? 'pine' : 'cypress';
        trees.push([kind, px, h, pz, r() * 6.28, (0.84 + r() * 0.42) * (mtn ? 0.92 : 1) * (b.marsh > 0.4 ? 0.88 : 1)]);
      } else if (!clear && wd > 0.15 && wd < 6.5 && h > 0.35 && h < 3.6 && roll < 0.38) {
        if (occAt(px, pz) || roadDist(px, pz) < 3 || spawnNear(px, pz)) continue;
        bushes.push(['cattail', px, h, pz, r() * 6.28, 0.85 + r() * 0.45]);
      } else if (!clear && ((forest > 0.46 && roll < 0.68) || (moor && roll > 0.56 && roll < 0.72) || (b.marsh > 0.35 && roll > 0.56 && roll < 0.72) || (forest <= 0.46 && roll > 0.56 && roll < 0.64))) {
        if (blocked(px, pz, 3) || h > line + 10) continue;
        const k = r();
        let bk;
        if (nearWater || b.marsh > 0.35) bk = (k < 0.26 && h < 4.5) ? 'cattail' : k < 0.56 ? 'ferncluster' : k < 0.80 ? 'bramble' : 'bush';
        else if (moor || b.hill > 0.55) bk = k < 0.30 ? 'gorse' : k < 0.62 ? 'heather' : k < 0.76 ? 'bramble' : k < 0.90 ? 'bush' : 'berry';
        else if (forest > 0.52) bk = k < 0.28 ? 'ferncluster' : k < 0.48 ? 'bramble' : k < 0.68 ? 'bush' : k < 0.78 ? 'berry' : (k < 0.85 && slopeAt(px, pz) < 0.35) ? 'mosslog' : 'hedgerow';
        else bk = k < 0.26 ? 'bush' : k < 0.38 ? 'berry' : k < 0.60 ? 'hedgerow' : k < 0.80 ? 'gorse' : 'heather';
        if (bk === 'berry') bushes.push(['berry', px, h, pz, r() * 6.28, 1, true]);
        else bushes.push([bk, px, h, pz, r() * 6.28, bk === 'mosslog' ? 0.85 + r() * 0.35 : 0.8 + r() * 0.45]);
      } else if (roll > (mtn ? 0.93 : moor ? 0.96 : 0.985)) {
        if (blocked(px, pz, 3)) continue;
        const s = (0.6 + r() * 1.4) * (mtn ? 1.4 : 1); rocks.push([px, h - 0.2, pz, r() * 6, s]);
      } else if (forest < 0.46 && roll < 0.09 && h < 90 && b.marsh < 0.4 && !blocked(px, pz, 3)) flowers.push([px, h, pz, r() * 6, 0.8 + r() * 0.6]);
    }
    if (gj & 1) yield;
  }
  // trees and shrubs the settlements planted (orchards, a tree on the green, manor hedgerows), never inside or clipping buildings
  for (const [kind, x, z, s] of W.extraTrees) if (x >= x0 && x < x0 + CHUNK && z >= z0 && z < z0 + CHUNK) {
    const pad = kind === 'cypress' ? 0.2 : 1.7 + 0.55 * (s || 1);
    if (!nearBuilding(x, z, pad)) trees.push([kind, x, terrainH(x, z), z, hash2(Math.round(x * 7), Math.round(z * 7)) * 6.28, s]);
  }
  for (const [kind, x, z, s, ry] of W.extraBushes) if (x >= x0 && x < x0 + CHUNK && z >= z0 && z < z0 + CHUNK) {
    if (!nearBuilding(x, z, 0.35)) bushes.push([kind, x, terrainH(x, z), z, ry || hash2(Math.round(x * 7), Math.round(z * 7)) * 6.28, s || 1, kind === 'berry']);
  }
  // register the trees: colliders, the felling grid, ids
  OWN = ch;
  try {
    ch.trees = trees.map(([kind, x, y, z, ry, s], n) => {
      const colR = ((kind === 'birch' || kind === 'cypress' || kind === 'orchard') ? 0.28 : 0.36) * s;
      const hp = (kind === 'dead' || kind === 'gnarled') ? 3 : (kind === 'birch' || kind === 'orchard' || kind === 'pine') ? 4 : 5;
      const t = { id: ch.key + ':' + n, kind, x, y, z, s, ry, alive: true, hp, ch, fi: -1, bid: null, col: addCol(x, z, colR, colR, 0, y - 1, y + 5 * s) };
      const v = variantOf(kind, x, z), G2 = TREES?.geo?.[v]; t.v = v;
      t.e = { ims: G2 ? [G2.solid && { geometry: G2.solid, material: MATS.TS }, G2.cards && { geometry: G2.cards, material: MATS.AF }].filter(Boolean) : [{ geometry: GEOS[FAR_POOL[kind] || 'oakFar'], material: MATS.AF }] };
      W.trees[t.id] = t; const k = tgk(x, z); (treeGrid.get(k) || treeGrid.set(k, []).get(k)).push(t);
      return t;
    });
    // rocks are solid (each entry is x, y, z, turn, size; the model is 1.3 x 0.7 x 1 times its size, lifted 0.25)
    for (const [x, y, z, ry, s] of rocks) if (s > 0.45) addCol(x, z, 1.15 * s, 0.88 * s, ry, y - 1, y + 0.85 * s);
    for (const it of bushes) if (it[6]) W.inter.push({ x: it[1], y: it[2] + 0.6, z: it[3], r: 1.8, kind: 'berry', label: 'Pick berries', ready: true, regrow: 0 });
    wildSpawns(ch, r);
  } finally { OWN = null; }
  ch.bushes = bushes; ch.rocks = rocks; ch.flowers = flowers;
  for (const t of ch.trees) if (W.felled.has(t.id)) { t.alive = false; t.col.on = false; (ch.stumps || (ch.stumps = [])).push(t); }
  yield;
  for (let r = 0; r < 8; r++) { grassChunk(ch, r * 4, r * 4 + 4); yield; }
  flowChunk(ch);
}
// the restless dead wander the wilds; each country has its own beasts
function wildSpawns(ch, r) {
  const x0 = ch.ci * CHUNK, z0 = ch.cj * CHUNK, b = BIOV;
  if (r() < 0.43) {
    const x = x0 + r() * CHUNK, z = z0 + r() * CHUNK;
    if (terrainH(x, z) >= 1 && !W.cityRects.some((c) => x > c.x0 - 8 && x < c.x1 + 8 && z > c.z0 - 8 && z < c.z1 + 8) && !W.castles.some((c) => Math.hypot(c.x - x, c.z - z) < 60)) W.spawns.push({ x, z, zone: 'wild', next: 0 });
  }
  const roll = r(), x = x0 + r() * CHUNK, z = z0 + r() * CHUNK, h = terrainH(x, z);
  if (roll > 0.43 || h < 1 || occAt(x, z) || roadDist(x, z) < 6 || W.plan.sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 20)) return;
  biomeAt(x, z, b); const f = forestAt(x, z, h, b), k = r();
  let kind;
  if (b.mtn > 0.4 || h > 80) kind = k < 0.45 ? 'goat' : k < 0.62 ? 'lion' : k < 0.82 ? 'wolf' : 'deer';
  else if (b.marsh > 0.4) kind = k < 0.4 ? 'boar' : k < 0.6 ? 'badger' : k < 0.8 ? 'deer' : 'fox';
  else if (f > 0.66 && b.wood > 0.6 && k < 0.12) kind = 'bear';
  else if (f > 0.62) kind = k < 0.22 ? 'wolf' : k < 0.5 ? 'boar' : k < 0.58 ? 'badger' : 'deer';
  else if (f > 0.47) kind = k < 0.5 ? 'deer' : k < 0.7 ? 'boar' : k < 0.82 ? 'elk' : 'fox';
  else if (b.hill > 0.6) kind = k < 0.35 ? 'deer' : k < 0.55 ? 'fox' : k < 0.7 ? 'goat' : 'rabbit';
  else kind = k < 0.55 ? 'rabbit' : k < 0.85 ? 'deer' : 'fox';
  const extra = ['bear', 'lion', 'goat', 'elk', 'fox', 'badger'].includes(kind);
  W.animalSpawns.push({ x, z, kind, n: kind === 'wolf' ? 3 : kind === 'goat' ? 3 : kind === 'rabbit' ? 2 : kind === 'deer' ? 3 : extra ? 1 : 2, wild: true, extra });
}
// a chunk near the camera draws its modelled plants; further out its trees are cards
export function setChunkNear(ch, near) {
  if (ch.near === near && ch.drawn) return;
  if (ch.drawn) undrawChunk(ch);
  ch.near = near; ch.drawn = true;
  const alive = ch.trees.filter((t) => t.alive);
  if (near) {
    if (NEAR) {
      const fallback = [];
      for (const t of ch.trees) {
        t.slots = null;
        if (!t.alive) continue;
        if (TREES.geo[t.v]) nearAdd(ch, t.v, t.x, t.y, t.z, t.ry, t.s, t);
        else fallback.push(t);
      }
      if (fallback.length) {
        for (const pk of FAR_POOLS) {
          const L = fallback.filter((t) => (FAR_POOL[t.kind] || 'oakFar') === pk);
          if (!L.length) continue;
          L.forEach((t, i) => { t.fi = i; });
          POOLS[pk].add(ch, L.map((t) => [t.x, t.y, t.z, t.ry, t.s]));
        }
      }
      for (const it of ch.bushes) { const v = variantOf(it[0], it[1], it[3]); if (TREES.geo[v]) nearAdd(ch, v, it[1], it[2], it[3], it[4], it[5]); }
      for (const c of ch.cells || []) if (c) {
        NEAR.cells.add(c);
        const list = [];
        for (const [k, r] of c.runs) { const arr = Float32Array.from(r); c.runs.set(k, arr); list.push([NEAR.parts.get(k), arr]); }
        c.list = list;
      }
      NEAR.dirty = true;
    } else {
      for (const pk of FAR_POOLS) { const L = alive.filter((t) => (FAR_POOL[t.kind] || 'oakFar') === pk); if (!L.length) continue; L.forEach((t, i) => { t.fi = i; }); POOLS[pk].add(ch, L.map((t) => [t.x, t.y, t.z, t.ry, t.s])); }
    }
    POOLS.rock.add(ch, ch.rocks); POOLS.flowers.add(ch, ch.flowers);
    if (ch.stumps?.length) POOLS.stump.add(ch, ch.stumps.map((q) => [q.x, q.y, q.z, 0, q.s * stumpScale(q.kind)]));
  } else {
    for (const pk of FAR_POOLS) { const L = alive.filter((t) => (FAR_POOL[t.kind] || 'oakFar') === pk); if (!L.length) continue; L.forEach((t, i) => { t.fi = i; }); POOLS[pk].add(ch, L.map((t) => [t.x, t.y, t.z, t.ry, t.s])); }
  }
}
function undrawChunk(ch) {
  if (NEAR && ch.cells) { for (const c of ch.cells) if (c) NEAR.cells.delete(c); ch.cells = null; NEAR.dirty = true; }
  for (const t of ch.trees) t.slots = null;
  for (const t of ch.trees) t.fi = -1;
  for (const k in POOLS) POOLS[k].remove(ch);
  ch.drawn = false;
}
export function dropChunkVeg(ch) {
  if (ch.drawn) undrawChunk(ch);
  for (const t of ch.trees || []) { delete W.trees[t.id]; const L = treeGrid.get(tgk(t.x, t.z)); if (L) { const n = L.indexOf(t); if (n >= 0) L.splice(n, 1); if (!L.length) treeGrid.delete(tgk(t.x, t.z)); } }
  dropOwner(ch);
  ch.trees = null; ch.bushes = ch.rocks = ch.flowers = null; ch.stumps = null;
}
export function flushPlants() { if (POOLS) for (const k in POOLS) POOLS[k].flush(); }
export const plantStats = () => {
  let lod0 = 0, lod1 = 0, shadow = 0;
  if (NEAR) for (const P of NEAR.parts.values()) { lod0 += P.main ? P.main.count : 0; lod1 += P.mid ? P.mid.count : 0; shadow += P.shadow ? P.shadow.count : 0; }
  return { near: lod0 + lod1, lod0, lod1, shadow, far: POOLS ? FAR_POOLS.reduce((n, pk) => n + (POOLS[pk]?.im.count || 0), 0) : 0, rocks: POOLS?.rock.im.count };
};

// ======================= grass: a field of tufts that follows the camera =======================
// What grows where comes from a mask that scrolls with the camera (a 512 m window, 2 m texels, wrapping),
// written a chunk at a time as chunks are scattered.
const GMN = 256, GMC = 2;
let gMask = null, gDirty = false;
// The mask is a window that wraps every 512 m, so a chunk 512 m off writes over the same texels. Each 64 m tile of the
// mask remembers which chunk last wrote it; near the camera, a tile written by some other chunk is written again.
const gOwn = new Map(), gStale = new Set();
function grassKeep() {
  if (!gMask) return;
  const cx = camera.position.x, cz = camera.position.z, R = 170, n = GMN * GMC / CHUNK;
  for (let cj = Math.floor((cz - R) / CHUNK); cj <= Math.floor((cz + R) / CHUNK); cj++) for (let ci = Math.floor((cx - R) / CHUNK); ci <= Math.floor((cx + R) / CHUNK); ci++) {
    const tile = (((cj % n) + n) % n) * n + (((ci % n) + n) % n), key = ckey(ci, cj);
    if (gOwn.get(tile) === key && !gStale.has(tile)) continue;
    grassChunk({ ci, cj }, 0, CHUNK / GMC); return;   // one a frame
  }
}
function grassChunk(ch, j0, j1) {
  const x0 = ch.ci * CHUNK, z0 = ch.cj * CHUNK, d = gMask.image.data, n = CHUNK / GMC, b = BIOV;
  // walled towns are paved inside their walls whether or not they are built right now (the plan knows where they are)
  const towns = W.plan.sites.filter((q) => q.S && q.x + q.S + 2 > x0 && q.x - q.S - 2 < x0 + CHUNK && q.z + q.S + 2 > z0 && q.z - q.S - 2 < z0 + CHUNK).map((q) => ({ x0: q.x - q.S, z0: q.z - q.S, x1: q.x + q.S, z1: q.z + q.S }));
  const rects = towns.concat(W.cityRects);
  for (let j = j0; j < j1; j++) for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * GMC, z = z0 + (j + 0.5) * GMC, h = terrainH(x, z);
    const k = ((((ch.cj * n + j) % GMN) + GMN) % GMN * GMN + (((ch.ci * n + i) % GMN) + GMN) % GMN) * 4;
    d[k] = d[k + 1] = d[k + 2] = d[k + 3] = 0;
    if (h < WATER + 0.15 || occAt(x, z) || holeAt(x, z) || rects.some((r) => x > r.x0 - 2 && x < r.x1 + 2 && z > r.z0 - 2 && z < r.z1 + 2)) continue;
    biomeAt(x, z, b);
    const f = forestAt(x, z, h, b), rd = roadDist(x, z), hx = terrainH(x + 2, z) - h, hz = terrainH(x, z + 2) - h, slope = Math.hypot(hx, hz) / 2;
    const v = vnoise(x / 13, z / 13), v2 = vnoise(x / 41 + 7, z / 41 - 3);
    let g = smooth(2.6, 5.0, rd) * (1 - smooth(0.45, 0.75, slope)) * (1 - smooth(0.7, 0.85, v2) * 0.8);
    g *= f > 0.56 ? 0.25 + 0.25 * v : 0.55 + 0.45 * v;
    g *= 1 - smooth(70, 150, h) * 0.75;
    const fern = smooth(0.55, 0.72, f) * smooth(2.5, 4.5, rd) * 0.22 * (1 - smooth(0.4, 0.7, slope)) * (1 - smooth(90, 130, h));
    const reed = Math.max(smooth(WATER + 1.6, WATER + 0.5, h) * 0.5, b.marsh * smooth(0.3, 0.7, v2) * 0.45);
    const flw = f < 0.44 && h < 100 ? smooth(0.55, 0.8, vnoise(x / 19 + 3, z / 19 + 11)) * (1 - b.marsh) : 0;
    d[k] = g * 255; d[k + 1] = fern * 255; d[k + 2] = reed * 255; d[k + 3] = flw * 255;
  }
  if (j1 >= n) { const m = GMN * GMC / CHUNK, tile = ((((ch.cj % m) + m) % m) * m) + (((ch.ci % m) + m) % m); gOwn.set(tile, ckey(ch.ci, ch.cj)); gStale.delete(tile); }
  gDirty = true;
}
function grassField() {
  gMask = new THREE.DataTexture(new Uint8Array(GMN * GMN * 4), GMN, GMN); gMask.magFilter = gMask.minFilter = THREE.LinearFilter; gMask.wrapS = gMask.wrapT = THREE.RepeatWrapping; gMask.needsUpdate = true;
  const mask = gMask, cell0 = 0;
  // a tuft of real blades: each a curved, tapering strip (two segments and a tip), dark at the root, light at the tip.
  // Out past the near ring a tuft is fewer, wider blades of one triangle each: a few pixels tall there, they look the same.
  const bladeGeo = (n, wMul, simple) => {
    const gr = rng(77), P = [], N = [], C = [], Uv = [], Tt = [], I = [];
    for (let b = 0; b < n; b++) {
      const rr = Math.sqrt(gr()) * 0.5, ra = gr() * 6.283, ox = Math.cos(ra) * rr, oz = Math.sin(ra) * rr, h = (0.24 + gr() * 0.32) * (1 - rr * 0.5), w = (0.028 + gr() * 0.02) * wMul;
      const a = gr() * Math.PI * 2, lean = 0.25 + gr() * 0.4, dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx;
      const shade = 0.85 + gr() * 0.3, k0 = P.length / 3;
      const ring = simple ? [[0, 1, 0.0], [1, 0, 1.0]] : [[0, 1, 0.0], [0.5, 0.72, 0.42], [1, 0, 1.0]];   // height fraction, width fraction, colour ramp
      for (const [t, wf, cr] of ring) {
        const bend = lean * h * t * t, y = h * t, cx = ox + dx * bend, cz = oz + dz * bend;
        const col = [0.2 + 0.4 * cr, 0.34 + 0.4 * cr, 0.1 + 0.18 * cr].map((v) => v * shade);
        const nx = dx * 0.35, ny = 1, nz = dz * 0.35, nl = Math.hypot(nx, ny, nz);
        const sides = wf > 0 ? [-1, 1] : [0];
        for (const sd of sides) { P.push(cx + sx * w * wf * sd, y, cz + sz * w * wf * sd); N.push(nx / nl, ny / nl, nz / nl); C.push(...col, 1); Uv.push(0.5, t); Tt.push(12); }
      }
      if (simple) I.push(k0, k0 + 1, k0 + 2); else I.push(k0, k0 + 1, k0 + 3, k0, k0 + 3, k0 + 2, k0 + 2, k0 + 3, k0 + 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 4)); g.setAttribute('uv', new THREE.Float32BufferAttribute(Uv, 2)); g.setAttribute('aT', new THREE.Float32BufferAttribute(Tt, 1));
    g.setIndex(I); return g;
  };
  // ferns, reeds and wild flowers stay painted cut-out cards
  const cardGeo = (() => {
    const base = new Builder(1e6); base.force = 'AF'; const gr = rng(78);
    for (let i = 0; i < 4; i++) {
      const ox = (gr() - 0.5) * 0.6, oz = (gr() - 0.5) * 0.6, w = 0.5 + gr() * 0.3, h = 0.4 + gr() * 0.25;
      card(base, 'blades', [ox, 0, oz], w, h, gr() * Math.PI, 0, 0, [ox, -6, oz], [1, 1, 1, 1], 0, true);
    }
    return base.one();
  })();
  // a field that travels with the camera: cells from radius `inner` out to `maxR`, nearest first, so drawing fewer of
  // them (grassRange) draws a smaller disc
  const field = (geo, mode, cell, maxR, inner = 0, ring = 0) => {
    const K = Math.ceil(maxR / cell) + 1, k0 = Math.max(0, inner / cell - 1), ig = new THREE.InstancedBufferGeometry();
    for (const k of ['position', 'normal', 'uv', 'color', 'aT']) ig.setAttribute(k, geo.attributes[k]);
    ig.setIndex(geo.index);
    const L = [];
    for (let j = -K; j <= K; j++) for (let i = -K; i <= K; i++) { const r = Math.hypot(i, j); if (r <= K && r >= k0) L.push([r, i, j]); }
    L.sort((a, b) => a[0] - b[0]);
    const off = new Float32Array(L.length * 2); L.forEach((e, n) => { off[n * 2] = e[1]; off[n * 2 + 1] = e[2]; });
    ig.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 2)); ig.instanceCount = L.length;
    const o = mode ? { alphaTest: 0.45, transl: 0.5 } : { transl: 0.35 };
    const mat = psx(null, { atlas: true, side: THREE.DoubleSide, wave: 0.16, ...o, defines: { GRASS: '' },
      uniforms: { uGMask: { value: mask }, uGInfo: { value: new THREE.Vector4(cell, maxR, cell0, GMN * GMC) }, uGRing: { value: new THREE.Vector2(ring, 1) }, uGMode: { value: mode } } });
    mat.userData.cast = false;
    const m = new THREE.Mesh(ig, mat); m.frustumCulled = false; m.userData.noCast = true; m.renderOrder = 1; m.userData.radii = L.map((e) => (e[0] + 1) * cell);
    scene.add(m); return m;
  };
  // full tufts out to the near ring, then the light tufts beyond it, the two crossfading across the ring
  W.grass = field(bladeGeo(20, 1, false), 0, 0.9, GRING * 1.15);
  W.grassFar = field(bladeGeo(8, 1.7, true), 0, 0.9, 150, GRING * 0.85, GRING);
  W.grassCards = field(cardGeo, 1, 0.9, 150);
  grassRange(G.settings?.grass ?? 1);
}
const GRING = 40;   // where full tufts give way to light ones (m)
export function grassRange(level) {
  // settings: 0 off, 1 normal, 2 high
  const R = level === 2 ? 150 : 110;
  for (const m of [W.grass, W.grassFar, W.grassCards]) {
    if (!m) continue; m.visible = level > 0;
    if (m === W.grass) continue;
    m.material.uniforms.uGInfo.value.y = R;
    const rad = m.userData.radii; let n = rad.length; while (n > 0 && rad[n - 1] > R + 1) n--; m.geometry.instanceCount = n;
  }
}

// ======================= water =======================
// One sheet at water level that follows the camera; the land covers it except where rivers and lakes are cut.
// The current is a texture that scrolls with the camera too (2 km window, 4 m texels), written per chunk.
const FLN = 512, FLC = 4;
let flowTex = null, fDirty = false;
function flowChunk(ch) {
  const x0 = ch.ci * CHUNK, z0 = ch.cj * CHUNK, d = flowTex.image.data, n = CHUNK / FLC;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const f = riverFlow(x0 + (i + 0.5) * FLC, z0 + (j + 0.5) * FLC);
    const u = (((ch.ci * n + i + FLN / 2) % FLN) + FLN) % FLN, v = (((ch.cj * n + j + FLN / 2) % FLN) + FLN) % FLN, k = (v * FLN + u) * 4;
    d[k] = clamp(128 + (f ? f.x : 0) * 64, 0, 255); d[k + 1] = clamp(128 + (f ? f.z : 0) * 64, 0, 255); d[k + 3] = 255;
  }
  fDirty = true;
}
function waterMesh() {
  flowTex = new THREE.DataTexture(new Uint8Array(FLN * FLN * 4).fill(128), FLN, FLN); flowTex.magFilter = flowTex.minFilter = THREE.LinearFilter; flowTex.wrapS = flowTex.wrapT = THREE.RepeatWrapping; flowTex.needsUpdate = true;
  MATS.water.uniforms.tFlow.value = flowTex; MATS.water.uniforms.uWorld.value = FLN * FLC / 2;
  const geo = new THREE.PlaneGeometry(4096, 4096, 16, 16); geo.rotateX(-Math.PI / 2);
  const n = geo.attributes.position.count; geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 4));
  const m = new THREE.Mesh(geo, MATS.water); m.position.y = WATER; m.renderOrder = 2; m.frustumCulled = false; scene.add(m); W.water = m;
  W.dyn.push((dt) => { MATS.water.uniforms.uUvOff.value.y += dt * 0.05; MATS.fog.uniforms.uUvOff.value.x += dt * 0.08; MATS.fog.uniforms.uUvOff.value.y -= dt * 0.03; });
}
let texT = 0;
function updateTextures(dt) {
  texT -= dt; if (texT > 0) return; texT = 0.3;
  if (gDirty) { gDirty = false; gMask.needsUpdate = true; }
  if (fDirty) { fDirty = false; flowTex.needsUpdate = true; }
  flushPlants();
}

// ======================= map =======================
// The map shows only ground you have seen: chunks you passed near are drawn from the land itself (relief, woods,
// water, rock and snow), with roads, walls and buildings over them, and the names of the places you found.
W.explored = new Set();
export function explore(x, z, r = 110) {
  for (let j = Math.floor((z - r) / CHUNK); j <= Math.floor((z + r) / CHUNK); j++) for (let i = Math.floor((x - r) / CHUNK); i <= Math.floor((x + r) / CHUNK); i++)
    if (Math.hypot((i + 0.5) * CHUNK - x, (j + 0.5) * CHUNK - z) < r + 32) { const k = ckey(i, j); if (!W.explored.has(k)) { W.explored.add(k); if (!MAPT.has(k)) mapPending.push(k); } }
}
export const explored = (x, z) => W.explored.has(ckeyXZ(x, z));
const MAPT = new Map(), MPX = 32, MAPB = {};
function mapTile(ci, cj) {
  const k = ckey(ci, cj); let t = MAPT.get(k); if (t) return t;
  t = new ImageData(MPX, MPX); const x0 = ci * CHUNK, z0 = cj * CHUNK, cell = CHUNK / MPX, d = t.data;
  for (let py = 0; py < MPX; py++) for (let px = 0; px < MPX; px++) {
    const x = x0 + (px + 0.5) * cell, z = z0 + (py + 0.5) * cell, h = terrainH(x, z);
    let c;
    if (h < 0) c = [112, 136, 140];
    else {
      biomeAt(x, z, MAPB); const tt = clamp(h / 60, 0, 1);
      c = [214 - tt * 46, 196 - tt * 50, 150 - tt * 36];
      if (forestAt(x, z, h, MAPB) > 0.56 && h < 140) c = [c[0] - 36, c[1] - 22, c[2] - 34];
      if (MAPB.marsh > 0.5) c = [c[0] - 18, c[1] - 8, c[2] - 30];
      if (h > 70) { const k2 = smooth(70, 150, h); c = [lerp(c[0], 170, k2), lerp(c[1], 166, k2), lerp(c[2], 158, k2)]; }
      if (h > 160) c = [236, 234, 228];
    }
    const shade = clamp((terrainH(x + 3, z + 3) - h) * 5, -40, 60), nz = hash2(Math.floor(x), Math.floor(z)) * 8;
    const i = (py * MPX + px) * 4; d[i] = c[0] - shade - nz; d[i + 1] = c[1] - shade - nz; d[i + 2] = c[2] - shade - nz; d[i + 3] = 255;
  }
  MAPT.set(k, t); return t;
}
// map tiles for newly explored chunks are drawn in the background (stream.js), so opening the map does not stall
export const mapPending = [];
export function* mapWork() { let n = 0; while (mapPending.length && n < 6) { const k = mapPending.pop(); const i = Math.round(k / 2097152), j = k - i * 2097152; mapTile(i, j); n++; if (n % 2 === 0) yield; } }
export function renderMap(cx, cz) {
  // the land is drawn at 2 m a pixel into its own canvas, faded out at the edge of what you have seen, then scaled onto the parchment
  const MS = 768, S = 0.75, SPAN = MS / S, LP = SPAN / 2, x0 = cx - SPAN / 2, z0 = cz - SPAN / 2, X = (x) => (x - x0) * S, Z = (z) => (z - z0) * S;
  const cv = W.mapImg || (W.mapImg = document.createElement('canvas')); cv.width = cv.height = MS; const g = cv.getContext('2d');
  const land = W.mapLand || (W.mapLand = document.createElement('canvas')), mask = W.mapMask || (W.mapMask = document.createElement('canvas'));
  land.width = land.height = mask.width = mask.height = LP;
  const lg = land.getContext('2d'), mg = mask.getContext('2d'), LX = (x) => (x - x0) / 2, LZ = (z) => (z - z0) / 2, LS = 0.5;
  const ci0 = Math.floor(x0 / CHUNK), ci1 = Math.floor((x0 + SPAN) / CHUNK), cj0 = Math.floor(z0 / CHUNK), cj1 = Math.floor((z0 + SPAN) / CHUNK);
  mg.filter = 'blur(4px)'; mg.fillStyle = '#fff';
  for (let j = cj0; j <= cj1; j++) for (let i = ci0; i <= ci1; i++) if (W.explored.has(ckey(i, j))) { lg.putImageData(mapTile(i, j), Math.round(LX(i * CHUNK)), Math.round(LZ(j * CHUNK))); mg.fillRect(LX(i * CHUNK) - 0.5, LZ(j * CHUNK) - 0.5, MPX + 1, MPX + 1); }
  // roads, walls and buildings over the land, at the land's scale
  const sites = W.plan.sites.filter((s) => Math.abs(s.x - cx) < SPAN && Math.abs(s.z - cz) < SPAN);
  for (const s of sites) for (const rc of s.mapData?.cityRects || []) { lg.fillStyle = '#b9ab8a'; lg.fillRect(LX(rc.x0), LZ(rc.z0), (rc.x1 - rc.x0) * LS, (rc.z1 - rc.z0) * LS); }
  const stCol = { flag: '#d6ccb4', cobble: '#c5b89a', dirt: '#a89372' };
  for (const s of sites) for (const st of s.mapData?.streets || []) { lg.fillStyle = stCol[st.k] || '#c5b89a'; lg.fillRect(LX(st.x0), LZ(st.z0), (st.x1 - st.x0) * LS, (st.z1 - st.z0) * LS); }
  lg.strokeStyle = '#8a6a44'; lg.lineWidth = 1.6;
  for (const r of W.roads) { if (r.length < 2) continue; const a = r[0], b = r[r.length - 1]; if (Math.min(Math.abs(a[0] - cx), Math.abs(b[0] - cx)) > SPAN && Math.min(Math.abs(a[1] - cz), Math.abs(b[1] - cz)) > SPAN) continue; lg.beginPath(); r.forEach((p, i) => (i ? lg.lineTo(LX(p[0]), LZ(p[1])) : lg.moveTo(LX(p[0]), LZ(p[1])))); lg.stroke(); }
  for (const b of sites) if (b.kind === 'bridge') { lg.strokeStyle = '#5a4630'; lg.lineWidth = 2.6; lg.beginPath(); lg.moveTo(LX(b.a[0]), LZ(b.a[1])); lg.lineTo(LX(b.b[0]), LZ(b.b[1])); lg.stroke(); }
  for (const s of sites) {
    const md = s.mapData; if (!md) continue;
    for (const wl of md.walls) { lg.strokeStyle = '#3d342a'; lg.lineWidth = wl.low ? 1 : 2; lg.strokeRect(LX(wl.x0), LZ(wl.z0), (wl.x1 - wl.x0) * LS, (wl.z1 - wl.z0) * LS); }
    for (const b of md.buildings) { lg.save(); lg.translate(LX(b.x), LZ(b.z)); lg.rotate(-b.ry); lg.fillStyle = b.c; if (b.round) { lg.beginPath(); lg.arc(0, 0, Math.max(1, b.w / 2 * LS), 0, 7); lg.fill(); } else lg.fillRect(-b.w / 2 * LS, -b.d / 2 * LS, Math.max(1, b.w * LS), Math.max(1, b.d * LS)); lg.restore(); }
    for (const f of md.fields) { lg.save(); lg.translate(LX(f.x), LZ(f.z)); lg.rotate(-f.ry); lg.strokeStyle = '#9a8a4a'; lg.lineWidth = 0.8; for (let i = -f.w / 2; i < f.w / 2; i += 4) { lg.beginPath(); lg.moveTo(i * LS, -f.d / 2 * LS); lg.lineTo(i * LS, f.d / 2 * LS); lg.stroke(); } lg.restore(); }
  }
  lg.globalCompositeOperation = 'destination-in'; lg.drawImage(mask, 0, 0); lg.globalCompositeOperation = 'source-over';
  // unseen country is bare, darker parchment
  g.fillStyle = '#c4b38c'; g.fillRect(0, 0, MS, MS);
  g.imageSmoothingEnabled = true; g.drawImage(land, 0, 0, MS, MS);
  // names of what you have found
  g.textAlign = 'center';
  const label = (name, x, y, font, col) => { g.font = font; g.save(); g.strokeStyle = 'rgba(230,214,176,0.55)'; g.lineWidth = 3; g.strokeText(name, x, y); g.restore(); g.fillStyle = col; g.fillText(name, x, y); };
  for (const s of sites) {
    if (!s.name || s.kind === 'bridge' || s.kind === 'shrine' || !explored(s.x, s.z)) continue;
    const big = s.kind === 'city', mid = s.kind === 'town' || s.kind === 'castle', small = ['farm', 'lodge', 'hunters', 'ruin', 'stones'].includes(s.kind);
    const ly = (big || mid) ? Z(s.z - (s.S || 50)) - 8 : Z(s.z) - 14;
    label(s.name, X(s.x), ly, big ? '600 22px Cinzel' : mid ? '600 17px Cinzel' : small ? 'italic 11px "IM Fell English"' : '600 13px Cinzel', '#2b2118');
    for (const p of s.mapData?.places || []) if (p.small && p.name !== s.name && explored(p.x, p.z)) label(p.name, X(p.x), Z(p.z), 'italic 11px "IM Fell English"', '#2b2118');
  }
  const wa = waterAround(cx, cz);
  for (const l of wa.lakes) if (l.name && explored(l.x, l.z)) label(l.name, X(l.x), Z(l.z), 'italic 14px "IM Fell English"', '#3c5a5e');
  const named = new Set();
  for (const rv of wa.rivers) { if (!rv.name || named.has(rv.name)) continue; const m = rv.pts[Math.floor(rv.pts.length * 0.4)], q = rv.pts[Math.floor(rv.pts.length * 0.4) + 1]; if (!q || !explored(m[0], m[1])) continue; named.add(rv.name); label(rv.name, X(m[0] + (q[1] - m[1]) * 1.4), Z(m[1] - (q[0] - m[0]) * 1.4), rv.creek ? 'italic 11px "IM Fell English"' : 'italic 14px "IM Fell English"', '#3c5a5e'); }
  g.font = '600 15px Cinzel'; g.fillStyle = '#2b2118'; g.fillText('N', MS - 24, 30); g.beginPath(); g.moveTo(MS - 24, 36); g.lineTo(MS - 30, 56); g.lineTo(MS - 18, 56); g.fill();
  const gr = g.createRadialGradient(MS / 2, MS / 2, MS * 0.39, MS / 2, MS / 2, MS * 0.73); gr.addColorStop(0, 'rgba(60,40,20,0)'); gr.addColorStop(1, 'rgba(60,40,20,0.55)'); g.fillStyle = gr; g.fillRect(0, 0, MS, MS);
  W.mapS = S; W.mapX0 = x0; W.mapZ0 = z0;
  return cv;
}
W.renderMap = renderMap;

export function resetWorldSession() {
  W.loot = {}; W.lootAt = {};
  W.taken.clear(); W.takenAt = {};
  W.felled.clear();
  W.minedVeins?.clear();
  W.explored.clear();
  mapPending.length = 0;
  let k = 0;
  for (let i = 0; i < W.ground.length; i++) {
    const g = W.ground[i];
    if (!g.own) { if (g.mesh) { scene.remove(g.mesh); g.mesh = null; } }
    else W.ground[k++] = g;
  }
  W.ground.length = k;
  for (const c of W.containers) c.items = null;
  for (const node of W.inter) {
    if (node.kind === 'shortcut') { node.unlocked = false; node._sync?.(false); }
    if (node.kind === 'ore' && node.vein) {
      node.vein.mined = false; node.vein.hp = node.vein.maxHp || 3;
      if (node.vein.intactMesh) node.vein.intactMesh.visible = true;
      if (node.vein.minedMesh) node.vein.minedMesh.visible = false;
    }
  }
  const touched = new Set();
  for (const id in W.trees) {
    const t = W.trees[id];
    if (t.alive) continue;
    t.alive = true;
    if (t.col) t.col.on = true;
    t.hp = (t.kind === 'dead' || t.kind === 'gnarled') ? 3 : (t.kind === 'birch' || t.kind === 'orchard' || t.kind === 'pine') ? 4 : 5;
    if (t.ch) touched.add(t.ch);
    refreshNav(t.x - 1.5, t.z - 1.5, t.x + 1.5, t.z + 1.5);
  }
  for (const ch of touched) {
    ch.stumps = null;
    if (ch.drawn) {
      const wasNear = ch.near;
      undrawChunk(ch);
      setChunkNear(ch, wasNear);
    }
  }
}

// ======================= start and every frame =======================
export async function initWorld(progress, seed, at) {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  W.seed = seed >>> 0; W.plan.seed = W.seed; seedTerra(W.seed); reseed((seed ^ 0x2545f491) >>> 0);
  progress('Surveying the land'); await tick();
  await loadTrees(); initPlants(); grassField(); waterMesh(); initTerrain();
  scene.add(STATIC);
  await startStream(progress, at);
}
export function updateWorld(dt) {
  streamUpdate(dt);
  for (const f of W.dyn) f(dt);
  for (const b of W.inter) if (b.kind === 'berry' && !b.ready && G.t > b.regrow) b.ready = true;
  grassKeep(); updateTextures(dt); updateTerrain(dt);
  if (W.water) { W.water.position.x = Math.round(camera.position.x / 64) * 64; W.water.position.z = Math.round(camera.position.z / 64) * 64; }
}
