// Streaming the endless world: deciding what to plan, build, draw and forget around the player, and doing it a few
// milliseconds a frame. Work is a queue of generator jobs run nearest first, one at a time; a job that needs something
// not made yet (a region's roads, a settlement next to a chunk of woodland) makes it first, inline.
import { THREE, G, rng } from './core.js';
import { scene, camera, Builder, MATS } from './gfx.js';
import {
  W, STATIC, useCtx, keepCtx, dropOwner, CHUNK, ckey, groundH, terrainH, trimHeights, buildChunkNav, dropChunkNav, refreshNav, hasNav, navBlocked,
  vegChunk, setChunkNear, dropChunkVeg, explore, mapWork, mapPending,
} from './world.js';
import { REGION, T, waterAround } from './terra.js';
import { regionRec, regionPlan, ensurePlan, ensureRoads, buildSite, siteSeed, densify, onRoads } from './gen.js';
import { terrainWork, terrainReady, markMade, flushTerrainHM } from './terrain.js';

// how far things reach (metres from the player)
const R_PLAN = 2000, R_ROADS = 1150, R_SITE = 860, R_SITE_OUT = 1060, R_VEG = 620, R_VEG_OUT = 720, R_NEAR = 280, R_NEAR_OUT = 330, R_NAV = 160, R_NAV_OUT = 220;
// how far a place's own things spread (fields, windmills, tents) beyond its centre
const INFL = { village: 112, farm: 86, city: 0, town: 0, castle: 92, abbey: 45, graves: 42, watch: 36, lodge: 30, hunters: 30, ruin: 26, stones: 20, shrine: 6, watermill: 24, mine: 100 };
const infl = (s) => (s.S ? s.S * 1.42 + 14 : INFL[s.kind] ?? s.r + 6);

// a builder that ignores the detail split (for places too small to be worth more than a mesh or two)
class FlatBuilder extends Builder { g(mat, x, z) { const d = this.detail; this.detail = false; const g = super.g(mat, x, z); this.detail = d; return g; } }
// ---------------- the job queue ----------------
const JOBS = new Map(); let cur = null;
export const STEPMAX = {};
function want(key, pri, run) { const j = JOBS.get(key); if (j) j.pri = Math.min(j.pri, pri); else JOBS.set(key, { key, pri, run }); }
function nextJob() { let best = null; for (const j of JOBS.values()) if (!best || j.pri < best.pri) best = j; if (best) { JOBS.delete(best.key); best.gen = best.run(); } return best; }
export function runJobs(ms) {
  const t0 = performance.now(); let steps = 0;
  while (performance.now() - t0 < ms) {
    if (!cur) { cur = nextJob(); if (!cur) return steps; }
    let done = true; const ts = performance.now();
    try { done = cur.gen.next().done; } catch (e) { console.error('stream job', cur.key, e); done = true; }
    useCtx(null); steps++;
    // the longest single step of each kind of job (a step that runs long is a hitch)
    const dt = performance.now() - ts, kind = cur.key[0]; if (dt > (STEPMAX[kind]?.[0] || 0)) STEPMAX[kind] = [+dt.toFixed(1), cur.key];
    if (done) cur = null;
  }
  return steps;
}
export const jobStats = () => ({ queued: JOBS.size, cur: cur?.key || null });

// ---------------- regions and places ----------------
function regionsTouching(x0, z0, x1, z1) { const out = []; for (let j = Math.floor(z0 / REGION); j <= Math.floor(z1 / REGION); j++) for (let i = Math.floor(x0 / REGION); i <= Math.floor(x1 / REGION); i++) out.push(regionRec(i, j)); return out; }
function* sitesTouching(x0, z0, x1, z1) {
  const out = [];
  for (const rec of regionsTouching(x0 - 120, z0 - 120, x1 + 120, z1 + 120)) {
    yield* ensureRoads(rec);
    for (const s of rec.sites) { const r = infl(s); if (s.x + r > x0 && s.x - r < x1 && s.z + r > z0 && s.z - r < z1) out.push(s); }
  }
  return out;
}
const BUILT = new Set();
function* siteJob(s) {
  if (s.state === 'built' || s.state === 'building' || s.state === 'failed') return;
  // the roads must be there first: houses face them, fields keep off them
  for (const rec of regionsTouching(s.x - s.r - 100, s.z - s.r - 100, s.x + s.r + 100, s.z + s.r + 100)) yield* ensureRoads(rec);
  if (s.state !== 'none') return;
  s.state = 'building';
  let ok = false;
  try { yield* makeSite(s); ok = true; } finally {
    if (!ok) {
      console.warn('stream: place left half-built', s.id);
      unloadSite(s);
      s.state = 'failed';
    }
  }
}
function* makeSite(s) {
  const group = new THREE.Group(); group.matrixAutoUpdate = false; group.userData.site = s.kind; s.group = group;
  const ctx = { B: new Builder(s.big ? 128 : 1e6), R: rng(siteSeed(s)), CY: 6, own: s, style: s.style || null, group };
  // small places keep their trim with the rest: one or two meshes instead of half a dozen
  if (['shrine', 'bridge', 'stones', 'ruin', 'lodge', 'hunters', 'watch'].includes(s.kind)) ctx.B = new FlatBuilder(1e6);
  s.nc = 0; s.ng = 0; s.groundIds = []; s.sceneObjs = []; s.disposables = [];
  const it = buildSite(s);
  for (;;) { useCtx(ctx); let r; try { r = it.next(); } finally { keepCtx(ctx); useCtx(null); } if (r.done) break; yield; }
  let n = 0; s.meshes = [];
  for (const g of ctx.B.groups.values()) {
    if (!g.i.length) continue;
    const mesh = new THREE.Mesh(Builder.toGeometry(g), MATS[g.m]); mesh.matrixAutoUpdate = false; mesh.userData.detail = g.detail;
    group.add(mesh); s.meshes.push(mesh);
    if ((++n & 7) === 0) yield;
  }
  group.updateMatrixWorld(true); group.matrixWorldAutoUpdate = false; STATIC.add(group); s.group = group;
  if (s.kind !== 'mine' && s.kind !== 'cave') for (const g of W.ground) if (g.own === s) { const gh = groundH(g.x, g.z, g.y); if (Math.abs(gh - g.y) < 2.2) g.y = Math.max(g.y, gh); }
  const mine = (a) => a.filter((e) => e.own === s);
  s.mapData = { buildings: mine(W.buildingsDrawn), walls: mine(W.walls), fields: mine(W.fields), cityRects: mine(W.cityRects), places: mine(W.places), streets: W.streets ? mine(W.streets) : [] };
  for (const c of W.castles) if (c.own === s && G.deadCastles?.has(c.id)) { c.fogGate.mesh.visible = false; c.fogGate.col.on = false; }
  s.state = 'built'; s.everBuilt = true; BUILT.add(s);
  const r = infl(s); markMade(s.x - r - 8, s.z - r - 8, s.x + r + 8, s.z + r + 8);
  refreshNav(s.x - r, s.z - r, s.x + r, s.z + r);
  s.lod = -1;
}
function unloadSite(s) {
  // a place may leave things of its own to undo (a cave's hole in the terrain, its collision): s.onUnload(s)
  try { s.onUnload?.(s); } catch (e) { console.error('stream: unload', s.id, e); } s.onUnload = null;
  for (const fn of s.disposables || []) try { fn(); } catch (e) { console.error('stream: dispose', s.id, e); }
  s.disposables = null;
  dropOwner(s);
  for (const m of s.sceneObjs || []) {
    if (!m) continue;
    const managed = !m.parent || m.userData?._customDispose;
    scene.remove(m);
    if (!managed) m.traverse((o) => { if (o.isMesh && o.geometry && !o.geometry.userData?.shared) o.geometry.dispose(); });
  }
  if (s.group) { STATIC.remove(s.group); s.group.traverse((m) => { if (m.isMesh && m.geometry && !m.geometry.userData?.shared) m.geometry.dispose(); }); }
  s.group = null; s.meshes = null; s.sceneObjs = null; s.state = 'none'; BUILT.delete(s);
  const r = infl(s);
  refreshNav(s.x - r, s.z - r, s.x + r, s.z + r);
}
// far places drop their small details: furniture first, then trim, then cut-out cloth and leaves
function siteLod(s, d) {
  const L = (s.kind === 'mine' ? d < 360 : s.kind === 'castle' ? d < 260 : d < 120) ? 0 : d < 260 ? 1 : d < 420 ? 2 : 3; if (L === s.lod) return; s.lod = L;
  for (const m of s.meshes) { const det = m.userData.detail; m.visible = det === true ? L < 1 : det === 'M' ? L < 2 : (m.material === MATS.AF || m.material === MATS.AC) ? L < 3 : true; }
}

// ---------------- chunks ----------------
const CHS = new Map();
function chunkRec(ci, cj) { const k = ckey(ci, cj); let c = CHS.get(k); if (!c) { c = { key: k, ci, cj, id: 'k' + ci + '_' + cj, veg: 0, near: false, drawn: false }; CHS.set(k, c); } return c; }
function* vegJob(ch) {
  if (ch.veg) return;
  const x0 = ch.ci * CHUNK, z0 = ch.cj * CHUNK;
  // the scatter keeps off roads and everything the settlements around it built
  const L = yield* sitesTouching(x0 - 8, z0 - 8, x0 + CHUNK + 8, z0 + CHUNK + 8);
  for (const s of L) if (s.state === 'none') yield* siteJob(s);
  if (ch.veg) return;
  ch.veg = 1;
  try {
    yield* vegChunk(ch);
    const [px, pz] = focus(); setChunkNear(ch, Math.hypot(x0 + 32 - px, z0 + 32 - pz) < R_NEAR);
    ch.veg = 2;
  } finally {
    if (ch.veg === 1) { dropChunkVeg(ch); ch.veg = 0; }
  }
}
function unloadChunk(ch) {
  if (ch.veg === 2) dropChunkVeg(ch);
  if (ch.nav) { dropChunkNav(ch.ci, ch.cj); ch.nav = false; }
  ch.veg = 0; CHS.delete(ch.key);
}
function navJob(ch) {
  buildChunkNav(ch.ci, ch.cj); ch.nav = true;
  // spawn points that turned out to be inside something never wake
  const x0 = ch.ci * CHUNK, z0 = ch.cj * CHUNK;
  for (const s of W.spawns) if (!s.indoor && !s.boss && s.y === undefined && s.x >= x0 && s.x < x0 + CHUNK && s.z >= z0 && s.z < z0 + CHUNK && navBlocked(s.x, s.z)) s.next = 1e12;
}

// ---------------- where the work centres ----------------
let FOCUS = null;
const READY_SITE_R = 190, READY_UG_R = 85, READY_VEG_K = 2, READY_TERRAIN_R = 320;
const siteNeededForLoad = (s, x, z) => {
  if (!s.kind || s.region?.plan !== true) return false;
  const lim = s.kind === 'mine' ? 360 : s.kind === 'cave' ? READY_UG_R : READY_SITE_R;
  return Math.hypot(s.x - x, s.z - z) - s.r < lim;
};
function focus() {
  if (FOCUS) return FOCUS;
  const P = G.player;
  if (G.mode === 'play' && P) return [P.pos.x, P.pos.z];
  return [camera.position.x, camera.position.z];
}
const rd2 = (x0, z0, s, x, z) => Math.hypot(Math.max(x0 - x, 0, x - x0 - s), Math.max(z0 - z, 0, z - z0 - s));
let tickT = 0, trimT = 0, lastRI = null;
function tick() {
  const [px, pz] = focus(), cam = camera.position, loading = !!FOCUS;
  JOBS.clear();
  // During initial loadAround(), restrict queued work strictly to what readyAt() needs so we never block the
  // loading screen building 600m-away castles/mines/cities or hundreds of outer chunks; those stream in smoothly right after.
  const rSiteScan = loading ? Math.max(READY_SITE_R + 180, 480) : R_SITE + 200;
  const rPlan = loading ? Math.max(460, rSiteScan) : R_PLAN;
  const rRoads = loading ? 360 : R_ROADS;
  // regions: plan their places, then their roads
  for (let j = Math.floor((pz - rPlan) / REGION); j <= Math.floor((pz + rPlan) / REGION); j++) for (let i = Math.floor((px - rPlan) / REGION); i <= Math.floor((px + rPlan) / REGION); i++) {
    const d = rd2(i * REGION, j * REGION, REGION, px, pz); if (d > rPlan) continue;
    const rec = regionRec(i, j);
    if (rec.plan !== true) want('P' + rec.key, loading ? d - 900 : d + 400, () => ensurePlan(rec));
    else if (d < rRoads && rec.roads !== true) want('R' + rec.key, loading ? d - 700 : d + 150, () => ensureRoads(rec));
    if (rec.plan !== true || d > rSiteScan) continue;
    for (const s of rec.sites) {
      const ds = Math.hypot(s.x - px, s.z - pz) - s.r;
      if (s.state !== 'none') continue;
      if (loading) {
        if (siteNeededForLoad(s, px, pz)) want('S' + s.id, ds - 500, () => siteJob(s));
      } else if (ds < R_SITE) {
        want('S' + s.id, ds, () => siteJob(s));
      }
    }
  }
  for (const s of [...BUILT]) {
    const ds = Math.hypot(s.x - px, s.z - pz) - s.r;
    if (ds > R_SITE_OUT && !(W.castle?.id === s.id && G.player?.inBoss)) unloadSite(s); else siteLod(s, Math.hypot(s.x - cam.x, s.z - cam.z) - s.r);
  }
  // chunks of woodland and nav
  const ci0 = Math.floor(px / CHUNK), cj0 = Math.floor(pz / CHUNK);
  const n = loading ? READY_VEG_K : (Math.ceil(R_VEG / CHUNK) + 1);
  for (let j = cj0 - n; j <= cj0 + n; j++) for (let i = ci0 - n; i <= ci0 + n; i++) {
    const d = Math.hypot((i + 0.5) * CHUNK - px, (j + 0.5) * CHUNK - pz);
    if (!loading && d > R_VEG) continue;
    const ch = chunkRec(i, j);
    if (!ch.veg) want('V' + ch.key, loading ? d : d * 1.2 + 20, () => vegJob(ch));
  }
  for (const ch of [...CHS.values()]) {
    const d = Math.hypot((ch.ci + 0.5) * CHUNK - px, (ch.cj + 0.5) * CHUNK - pz);
    if (d > R_VEG_OUT) { if (ch.veg !== 1) unloadChunk(ch); continue; }
    if (ch.veg === 2) {
      const dc = Math.hypot((ch.ci + 0.5) * CHUNK - (loading ? px : cam.x), (ch.cj + 0.5) * CHUNK - (loading ? pz : cam.z));
      if (!ch.near && dc < R_NEAR) setChunkNear(ch, true); else if (ch.near && dc > R_NEAR_OUT) setChunkNear(ch, false);
      const wantNav = loading ? (Math.abs(ch.ci - ci0) <= 1 && Math.abs(ch.cj - cj0) <= 1) : (d < R_NAV);
      if (!ch.nav && wantNav && neighboursReady(ch)) want('N' + ch.key, d - 1000, function* () { navJob(ch); });
      else if (ch.nav && d > R_NAV_OUT) { dropChunkNav(ch.ci, ch.cj); ch.nav = false; }
    }
  }
  // terrain tiles: during loadAround(), centre on FOCUS (px, pz) — NEVER the orbiting menu camera — and run after nearby sites so paintMade executes once per tile
  const tx = loading ? px : cam.x, tz = loading ? pz : cam.z;
  for (const j of terrainWork(tx, tz, loading ? READY_TERRAIN_R : Infinity)) want(j.key, loading ? j.pri + 300 : j.pri, j.run);
  // the active castle: the nearest built one (its warden is the boss)
  if (!G.player?.inBoss) {
    let best = null, bd = 320; for (const c of W.castles) { const d = Math.hypot(c.x - px, c.z - pz); if (d < bd) { bd = d; best = c; } }
    if (best !== W.castle) { W.castle = best; W.bailey = best?.bailey || null; W.bossAt = best?.bossAt || [0, 0]; W.fogGate = best?.fogGate || null; G.onCastle?.(best); }
  }
  // water near the player (birds, sounds), the map
  const ri = Math.floor(px / REGION) + ',' + Math.floor(pz / REGION);
  if (ri !== lastRI) { lastRI = ri; waterAround(px, pz, T); }
  if (G.mode === 'play') explore(px, pz);
  if (!loading && mapPending.length) want('M', 900, mapWork);
}
function neighboursReady(ch) { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const c = CHS.get(ckey(ch.ci + i, ch.cj + j)); if (!c || c.veg !== 2) return false; } return true; }
export function streamUpdate(dt) {
  if (FOCUS) return;   // loadAround() drives streaming exclusively while active
  tickT -= dt; if (tickT <= 0) { tickT = 0.25; tick(); }
  runJobs(G.streamBudget || (G.mode === 'play' ? 4 : 8));   // tests on slow software rendering raise the budget
  trimT -= dt; if (trimT <= 0) { trimT = 5; const [px, pz] = focus(); trimHeights(px, pz, 7000); }
}

// ---------------- the start: a road by a village, and loading round a point ----------------
function findStart() {
  for (let ring = 0; ring < 8; ring++) for (let j = -ring; j <= ring; j++) for (let i = -ring; i <= ring; i++) {
    if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
    const rec = regionPlan(i, j), vill = rec.sites.filter((s) => s.kind === 'village');
    if (!vill.length) continue;
    const g = ensureRoads(rec); while (!g.next().done);
    const walled = rec.sites.filter((s) => s.kind === 'city' || s.kind === 'town' || s.kind === 'castle');
    for (const v of vill) {
      const pts = [];
      for (const rd of rec.roadList) for (const p of densify(rd, 6)) {
        const d = Math.hypot(p[0] - v.x, p[1] - v.z);
        if (d < 55 || d > 240 || terrainH(p[0], p[1]) < 0.8) continue;
        if (walled.some((s) => Math.hypot(s.x - p[0], s.z - p[1]) < (s.S ? s.S * 1.42 + 50 : 110))) continue;
        if (rec.sites.some((s) => s.kind === 'village' && Math.hypot(s.x - p[0], s.z - p[1]) < 45)) continue;
        if (rec.sites.some((s) => s.kind === 'bridge' && Math.hypot(s.x - p[0], s.z - p[1]) < s.r + 6)) continue;
        pts.push([p[0], p[1], d]);
      }
      pts.sort((a, b) => a[2] - b[2]);
      const sp = []; for (const p of pts) if (sp.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > 45)) { sp.push([p[0], p[1]]); if (sp.length >= 6) break; }
      if (sp.length) return { spawns: sp, home: [v.x, v.z], village: v };
    }
  }
  const rec = regionPlan(0, 0); return { spawns: [[rec.x0 + REGION / 2, rec.z0 + REGION / 2]], home: [rec.x0 + REGION / 2, rec.z0 + REGION / 2] };
}
function readyAt(x, z) {
  for (const s of W.plan.sites) if (s.state !== 'built' && s.state !== 'failed' && siteNeededForLoad(s, x, z)) return false;
  const ci0 = Math.floor(x / CHUNK), cj0 = Math.floor(z / CHUNK);
  for (let j = -READY_VEG_K; j <= READY_VEG_K; j++) for (let i = -READY_VEG_K; i <= READY_VEG_K; i++) {
    const c = CHS.get(ckey(ci0 + i, cj0 + j));
    if (!c || c.veg !== 2) return false;
    if (Math.abs(i) <= 1 && Math.abs(j) <= 1 && !c.nav) return false;
  }
  return terrainReady(x, z, READY_TERRAIN_R);
}
// Fast yield that is not throttled to 1000 ms in background tabs (unlike setTimeout(0)).
const fastYield = (() => {
  if (typeof MessageChannel === 'undefined') return () => new Promise((r) => setTimeout(r, 0));
  const mc = new MessageChannel();
  let cb = null;
  mc.port1.onmessage = () => { const f = cb; cb = null; if (f) f(); };
  return () => new Promise((r) => { cb = r; mc.port2.postMessage(null); });
})();
// stream round a point until there is ground to stand on and a place to see (loading screen, respawns far away)
export async function loadAround(x, z, progress, minMs = 0) {
  FOCUS = [x, z]; camera.position.set(x, groundH(x, z) + 30, z);
  const t0 = performance.now();
  let lastPaint = t0;
  for (let k = 0; ; k++) {
    if (!cur || JOBS.size === 0 || (k & 1) === 0) tick();
    runJobs(100);
    if (readyAt(x, z) && performance.now() - t0 > minMs) break;
    const now = performance.now();
    if (progress && k % 3 === 0) progress(['Raising the towns', 'Planting the woods', 'Laying the stones', 'Mapping the paths of the dead'][Math.floor(k / 9) % 4]);
    // Paint loading text cleanly every ~160ms, otherwise use zero-throttle MessageChannel yield
    if (now - lastPaint > 160) { lastPaint = now; await new Promise((r) => setTimeout(r, 0)); }
    else await fastYield();
    if (performance.now() - t0 > 600000) { console.warn('stream: gave up waiting'); break; }
  }
  flushTerrainHM(x, z);
  FOCUS = null;
  tickT = 0;
}
export async function startStream(progress, at) {
  W.respawnNear = respawnNear; W.streamStats = streamStats;
  onRoads((x0, z0, x1, z1) => markMade(x0 - 16, z0 - 16, x1 + 16, z1 + 16));
  progress('Choosing where you wake');
  const st = findStart();
  W.playerSpawns = st.spawns; W.home = st.home;
  const p = at || W.playerSpawns[0];
  G.menuFocus = [p[0], groundH(p[0], p[1]), p[1]];
  await loadAround(p[0], p[1], progress);
  // the wake-up spots step off anything that sits on them (spiralling within dry nav-built ground)
  W.playerSpawns = W.playerSpawns.map(([x, z]) => {
    const safe = (px, pz) => hasNav(Math.floor(px / CHUNK), Math.floor(pz / CHUNK)) && terrainH(px, pz) >= 0.8 && !navBlocked(px, pz);
    if (!hasNav(Math.floor(x / CHUNK), Math.floor(z / CHUNK)) || safe(x, z)) return [x, z];
    for (let rad = 1.5; rad <= 24; rad += 1.5) {
      const steps = Math.max(8, Math.round(rad * 4));
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * Math.PI * 2;
        const nx = x + Math.cos(a) * rad, nz = z + Math.sin(a) * rad;
        if (safe(nx, nz)) return [nx, nz];
      }
    }
    return [x, z];
  });
}
// somewhere on a road not far from a point (where the dead wake after dying far from the start)
export function respawnNear(x, z) {
  const avoid = W.plan.sites.filter((s) => s.kind === 'city' || s.kind === 'town' || s.kind === 'castle' || s.kind === 'village' || s.kind === 'bridge' || s.kind === 'watch'), c = [];
  for (const rd of W.roads) for (let i = 0; i < rd.length; i += 3) {
    const p = rd[i], d = Math.hypot(p[0] - x, p[1] - z);
    if (d < 150 || d > 380 || terrainH(p[0], p[1]) < 0.8) continue;
    if (hasNav(Math.floor(p[0] / CHUNK), Math.floor(p[1] / CHUNK)) && navBlocked(p[0], p[1])) continue;
    if (avoid.some((s) => {
      const lim = (s.kind === 'city' || s.kind === 'town' || s.kind === 'castle')
        ? (s.S ? s.S * 1.42 + 50 : 110)
        : s.kind === 'village' ? 45
        : s.kind === 'bridge' ? s.r + 6
        : Math.max((s.r || 18) + 12, 36);
      return Math.hypot(s.x - p[0], s.z - p[1]) < lim;
    })) continue;
    c.push([p[0], p[1]]);
  }
  return c.length ? c[Math.floor(Math.random() * c.length)] : W.playerSpawns[0];
}
// for tests and tools
export const streamStats = () => ({ chunks: CHS.size, built: BUILT.size, jobs: JOBS.size, cur: cur?.key || null, near: [...CHS.values()].filter((c) => c.near).length, veg: [...CHS.values()].filter((c) => c.veg === 2).length, nav: [...CHS.values()].filter((c) => c.nav).length, stepMax: STEPMAX });
