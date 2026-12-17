// Hidden wilderness treasure stashes (subtle tied burlap/leather pouches) and readable town clue notes
// pointing to nearby castles, mini-bosses (watchtower undercrofts, cave grottos, ancient ents), and stashes.
// Registers itself in G.mods alongside monsters.js.
import { THREE, G, WATER, rng, clamp, msg } from './core.js';
import { scene, MATS, Builder } from './gfx.js';
import { W, terrainH, groundH, isWater, roadDist, treesNear, explore } from './world.js';
import { REGION, exactWaterDist, forestAt, seedOf, hs } from './terra.js';
import { regionPlan, caveEntrances } from './gen.js';
import { ITEMS, rollItem, addTo } from './items.js';
import { P } from './player.js';
import { slain, markSlain } from './monsters_lib.js';

const STASH_COUNT = 18;
const CAVE_NAMES = ['Gloomhollow Cave', 'Mossfang Cavern', 'Barrow Grotto', 'Dampstone Den', 'Bramble Hollow', 'Sootmouth Cave', 'Gravelmaw Cavern', 'Coldvein Grotto'];
const STASH_CLUES = {
  ruin: (n) => `tucked beneath fallen masonry at ${n}`,
  stones: (n) => `wedged behind a mossy monolith at ${n}`,
  graves: (n) => `hidden behind a tilted headstone at ${n}`,
  camp: (n) => `stuffed into the brush just outside ${n}`,
  tree: () => 'tucked snug against the roots of an old tree in the woods',
  bank: () => "hidden in the reeds along the water's edge",
};

const state = {
  seed: -1,
  stashes: [],
};

// ---------------- 3D tied burlap/leather stash pouch ----------------
const pouchGeos = [];
const POUCH_PALETTES = [
  { cloth: [0.56, 0.48, 0.34, 1], shade: [0.43, 0.36, 0.25, 1], rope: [0.68, 0.58, 0.38, 1], patch: [0.36, 0.26, 0.16, 1] }, // weathered burlap
  { cloth: [0.40, 0.29, 0.19, 1], shade: [0.30, 0.21, 0.14, 1], rope: [0.66, 0.55, 0.36, 1], patch: [0.52, 0.42, 0.28, 1] }, // oiled leather/canvas
  { cloth: [0.46, 0.45, 0.33, 1], shade: [0.34, 0.35, 0.24, 1], rope: [0.64, 0.54, 0.35, 1], patch: [0.34, 0.28, 0.18, 1] }, // moss-stained sackcloth
];

export function makePouchGeo(variant = 0) {
  const idx = ((variant % POUCH_PALETTES.length) + POUCH_PALETTES.length) % POUCH_PALETTES.length;
  if (pouchGeos[idx]) return pouchGeos[idx];
  const pal = POUCH_PALETTES[idx];
  const b = new Builder(1e6);
  // plump, slightly sagged sack body (~0.34m wide, 0.22m tall) resting cleanly on the ground
  const body = new THREE.IcosahedronGeometry(0.165, 2);
  const pa = body.attributes.position;
  for (let i = 0; i < pa.count; i++) {
    let x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
    // flatten base slightly and bulge lower belly like a heavy tied bag
    const ny = y / 0.165;
    const bulge = ny < 0 ? 1.08 + 0.08 * (1 + ny) : 1.0 - 0.34 * ny * ny;
    const crease = 1 + 0.055 * Math.sin(Math.atan2(z, x) * 5 + ny * 2.1);
    x *= bulge * crease * 1.06;
    z *= bulge * crease * 0.96;
    y = ny < -0.55 ? -0.105 + (ny + 0.55) * 0.03 : y * 0.78;
    pa.setXYZ(i, x, y, z);
  }
  body.computeVertexNormals();
  b.geo('white', body, new THREE.Matrix4().setPosition(0, 0.115, 0), pal.cloth);
  // subtle sewn leather patch on the lower flank
  const patchM = new THREE.Matrix4().makeRotationY(0.45).multiply(new THREE.Matrix4().makeRotationZ(-0.22)).setPosition(0.135, 0.095, 0.065);
  b.geo('white', new THREE.BoxGeometry(0.02, 0.075, 0.085), patchM, pal.patch);
  // pinched sack neck
  b.geo('white', new THREE.CylinderGeometry(0.044, 0.068, 0.06, 9), new THREE.Matrix4().setPosition(0, 0.215, 0), pal.shade);
  // hemp twine knot ring cinching the neck + two short loose twine tails
  const tie = new THREE.TorusGeometry(0.052, 0.011, 6, 12);
  tie.rotateX(Math.PI / 2);
  b.geo('white', tie, new THREE.Matrix4().setPosition(0, 0.218, 0), pal.rope);
  b.geo('white', new THREE.SphereGeometry(0.016, 6, 5), new THREE.Matrix4().setPosition(0.052, 0.218, 0.012), pal.rope);
  for (const [rz, rx, dx, dz] of [[0.42, 0.18, 0.068, 0.022], [0.22, -0.35, 0.062, -0.008]]) {
    const tm = new THREE.Matrix4().makeRotationZ(rz).multiply(new THREE.Matrix4().makeRotationX(rx)).setPosition(dx, 0.185, dz);
    b.geo('white', new THREE.CylinderGeometry(0.005, 0.006, 0.075, 5), tm, pal.rope);
  }
  // gathered, ruffled cloth ears fanning above the tie
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const tilt = 0.28 + (i % 2) * 0.12;
    const pm = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeRotationZ(tilt)).setPosition(Math.cos(a) * 0.024, 0.262, Math.sin(a) * 0.024);
    b.geo('white', new THREE.ConeGeometry(0.036, 0.085, 5), pm, i % 2 ? pal.cloth : pal.shade);
  }
  // tiny dulled brass clasp glint tucked near the knot (subtle cue up close)
  b.geo('metal', new THREE.OctahedronGeometry(0.012, 0), new THREE.Matrix4().setPosition(0.058, 0.218, 0.016), [0.82, 0.66, 0.26, 1]);
  const geo = b.one('white');
  pouchGeos[idx] = geo;
  return geo;
}

function makeStashLoot(seed) {
  const r = rng(seed ^ 0x51a54c);
  const cont = { w: 6, h: 6, items: [] };
  const count = 2 + Math.floor(r() * 3); // 2 to 4 well-kept items
  for (let i = 0; i < count; i++) {
    const it = rollItem('treasure', r);
    if (!addTo(cont, it)) {
      cont.h += 2;
      addTo(cont, it);
    }
  }
  return cont;
}

// ---------------- deterministic stash placement ----------------
function collectNearbySites(ox, oz, ringMax = 1) {
  const ri0 = Math.floor(ox / REGION), rj0 = Math.floor(oz / REGION);
  const seen = new Set(), out = [];
  for (const s of W.plan?.sites || []) {
    if (!seen.has(s.id)) { seen.add(s.id); out.push(s); }
  }
  for (let j = rj0 - ringMax; j <= rj0 + ringMax; j++) {
    for (let i = ri0 - ringMax; i <= ri0 + ringMax; i++) {
      const rec = regionPlan(i, j);
      for (const s of rec.sites || []) {
        if (!seen.has(s.id)) { seen.add(s.id); out.push(s); }
      }
    }
  }
  return out;
}

export function planStashes(force = false) {
  const seed = W.seed ?? 1;
  if (!force && state.seed === seed && state.stashes.length) return state.stashes;
  clearVisuals();
  state.seed = seed;
  state.stashes = [];
  const ox = W.home?.[0] ?? 0, oz = W.home?.[1] ?? 0;
  const r = rng(seedOf(Math.floor(ox / REGION), Math.floor(oz / REGION), 409) ^ Math.imul(seed, 2654435761));
  const sites = collectNearbySites(ox, oz, 1);
  const majorSites = sites.filter((s) => ['city', 'town', 'castle', 'abbey', 'village'].includes(s.kind));
  const stashes = [];

  const validSpot = (x, z, minWater = 2.4, minRoad = 7.5) => {
    if (isWater(x, z)) return false;
    const h = terrainH(x, z);
    if (!Number.isFinite(h) || h < WATER + 0.25) return false;
    if (exactWaterDist(x, z) < minWater) return false;
    if (roadDist(x, z) < minRoad) return false;
    if (majorSites.some((s) => Math.hypot(s.x - x, s.z - z) < (s.S || s.r || 45) + 14)) return false;
    if (stashes.some((q) => Math.hypot(q.x - x, q.z - z) < 55)) return false;
    return true;
  };

  const pushStash = (x, z, spotKind, siteName = '') => {
    const idx = stashes.length;
    const clueFn = STASH_CLUES[spotKind] || STASH_CLUES.tree;
    const ry = r() * Math.PI * 2;
    stashes.push({
      id: `stash_${seed}_${idx}`,
      idx,
      seed: (seed ^ Math.imul(idx + 17, 1597334677)) >>> 0,
      x,
      z,
      y: terrainH(x, z),
      ry,
      variant: idx % POUCH_PALETTES.length,
      spotKind,
      siteName,
      clue: clueFn(siteName),
      snapped: spotKind !== 'tree',
      cont: null,
      mesh: null,
      corpse: null,
    });
  };

  // 1) Up to 7 stashes tucked inside ruins, standing stones, graveyards, and forest camps
  const scenic = sites
    .filter((s) => ['ruin', 'stones', 'graves', 'lodge', 'hunters'].includes(s.kind) && Math.hypot(s.x - ox, s.z - oz) < 620)
    .sort((a, b) => Math.hypot(a.x - ox, a.z - oz) - Math.hypot(b.x - ox, b.z - oz));
  for (const s of scenic) {
    if (stashes.length >= 7) break;
    const kind = (s.kind === 'lodge' || s.kind === 'hunters') ? 'camp' : s.kind;
    for (let t = 0; t < 18; t++) {
      const a = r() * Math.PI * 2;
      const rad = kind === 'ruin' ? 4.5 + r() * 7.5 : kind === 'camp' ? 9 + r() * 8 : 5 + r() * 8.5;
      const x = s.x + Math.cos(a) * rad, z = s.z + Math.sin(a) * rad;
      if (validSpot(x, z, 2.5, 6.5)) { pushStash(x, z, kind, s.name || 'the old stones'); break; }
    }
  }

  // 2) Up to 4 stashes along quiet creek/river/lake banks
  for (let tries = 0; tries < 260 && stashes.length < 11; tries++) {
    const a = r() * Math.PI * 2, dist = 75 + r() * 440;
    const x = ox + Math.cos(a) * dist, z = oz + Math.sin(a) * dist;
    const wd = exactWaterDist(x, z);
    if (wd >= 2.6 && wd <= 9.5 && validSpot(x, z, 2.5, 9)) {
      pushStash(x, z, 'bank');
    }
  }

  // 3) Remaining stashes tucked beneath woodland tree roots (snapped to real tree trunks on approach)
  for (let tries = 0; tries < 360 && stashes.length < STASH_COUNT; tries++) {
    const a = r() * Math.PI * 2, dist = 65 + r() * 480;
    const x = ox + Math.cos(a) * dist, z = oz + Math.sin(a) * dist;
    const wantForest = tries < 240 ? 0.44 : 0.25;
    if (forestAt(x, z) >= wantForest && validSpot(x, z, 6.0, 9.5)) {
      pushStash(x, z, 'tree');
    }
  }

  // Fallback for open meadow/moor seeds so we always have plenty of stashes
  for (let tries = 0; tries < 200 && stashes.length < STASH_COUNT; tries++) {
    const a = r() * Math.PI * 2, dist = 65 + r() * 460;
    const x = ox + Math.cos(a) * dist, z = oz + Math.sin(a) * dist;
    if (validSpot(x, z, 3.0, 9.5)) pushStash(x, z, 'tree');
  }

  state.stashes = stashes;
  return stashes;
}

function disposeStashVisual(st) {
  if (st.mesh) {
    scene.remove(st.mesh);
    st.mesh = null;
  }
  st.corpse = null;
}

function clearVisuals() {
  for (const st of state.stashes) {
    if (st.corpse) {
      const idx = G.corpses.indexOf(st.corpse);
      if (idx >= 0) G.corpses.splice(idx, 1);
    }
    disposeStashVisual(st);
  }
}

function snapStashToTree(st) {
  if (st.snapped || st.spotKind !== 'tree') return;
  const trees = treesNear(st.x, st.z, 18);
  if (!trees.length) return;
  trees.sort((a, b) => Math.hypot(a.x - st.x, a.z - st.z) - Math.hypot(b.x - st.x, b.z - st.z));
  const t = trees[0];
  const r = rng(st.seed ^ 0x71ee);
  for (let k = 0; k < 8; k++) {
    const ang = r() * Math.PI * 2;
    const off = 0.58 * (t.s || 1) + 0.36;
    const nx = t.x + Math.cos(ang) * off, nz = t.z + Math.sin(ang) * off;
    if (!isWater(nx, nz) && roadDist(nx, nz) > 5) {
      st.x = nx; st.z = nz;
      st.y = groundH(nx, nz);
      st.snapped = true;
      // keep any map pin synced with the snapped tree root
      for (const pin of G.notePins || []) {
        if (pin.stashId === st.id) { pin.x = nx; pin.z = nz; }
      }
      return;
    }
  }
  st.snapped = true;
}

function ensureStashActive(st) {
  if (!G.lootedStashes) G.lootedStashes = new Set();
  if (G.lootedStashes.has(st.id)) return;
  snapStashToTree(st);
  const y = groundH(st.x, st.z);
  st.y = Number.isFinite(y) ? y : terrainH(st.x, st.z);
  if (!st.cont) st.cont = makeStashLoot(st.seed);
  if (!st.mesh) {
    const mat = MATS.white || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    const mesh = new THREE.Mesh(makePouchGeo(st.variant), mat);
    mesh.position.set(st.x, st.y - 0.015, st.z);
    mesh.rotation.y = st.ry;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    st.mesh = mesh;
  } else {
    st.mesh.position.set(st.x, st.y - 0.015, st.z);
  }
  if (!st.corpse || !G.corpses.includes(st.corpse)) {
    const c = {
      x: st.x,
      y: st.y,
      z: st.z,
      cont: st.cont,
      name: 'Hidden Stash',
      stashId: st.id,
      t: 1e12,
      rig: { dispose() { disposeStashVisual(st); } },
    };
    st.corpse = c;
    G.corpses.push(c);
  } else {
    st.corpse.x = st.x; st.corpse.y = st.y; st.corpse.z = st.z;
  }
}

function markStashLooted(st) {
  if (!G.lootedStashes) G.lootedStashes = new Set();
  G.lootedStashes.add(st.id);
  if (st.corpse) {
    const i = G.corpses.indexOf(st.corpse);
    if (i >= 0) G.corpses.splice(i, 1);
  }
  disposeStashVisual(st);
  if (Array.isArray(G.notePins)) {
    const before = G.notePins.length;
    G.notePins = G.notePins.filter((p) => p.stashId !== st.id);
    if (G.notePins.length !== before) G.syncCompass?.();
  }
  msg('Hidden stash emptied!', '#d8c47a');
  G.saveGame?.();
}

// ---------------- town note clue resolution ----------------
function addOrFindNotePin(pin) {
  if (!Array.isArray(G.notePins)) G.notePins = [];
  const ex = G.notePins.find((p) => p.id === pin.id);
  if (ex) {
    ex.x = pin.x; ex.z = pin.z; ex.name = pin.name;
    if (pin.slain !== undefined) ex.slain = !!pin.slain;
    return ex;
  }
  G.notePins.push(pin);
  return pin;
}

function isPinSlain(p) {
  if (!p) return false;
  if (p.kind === 'castle') return !!(G.deadCastles?.has(p.siteId) || slain(p.id));
  if (p.kind === 'miniboss') {
    if (slain(p.id)) return true;
    if (p.sub === 'ent') {
      const idx = String(p.id || '').split(':')[2];
      if (idx != null && slain('ent' + idx)) return true;
    }
  }
  return false;
}

function syncSlainBossPins() {
  if (!Array.isArray(G.notePins)) G.notePins = [];
  if (!G.lootedStashes) G.lootedStashes = new Set();
  let changed = false;
  // 1) Remove ONLY emptied treasure stashes; keep ALL boss/mini-boss pins and sync their slain state
  const before = G.notePins.length;
  G.notePins = G.notePins.filter((p) => !p.stashId || !G.lootedStashes.has(p.stashId));
  if (G.notePins.length !== before) changed = true;
  for (const p of G.notePins) {
    if (p.kind === 'treasure') continue;
    const dead = isPinSlain(p);
    if (!!p.slain !== dead) { p.slain = dead; changed = true; }
  }
  // 2) Ensure any already-slain castle or mini-boss landmark stays visible on the map (including saves from before this fix)
  const have = new Set(G.notePins.map((p) => p.id));
  const addSlain = (pin) => {
    if (have.has(pin.id)) return;
    have.add(pin.id);
    G.notePins.push({ ...pin, slain: true });
    explore(pin.x, pin.z, 95);
    changed = true;
  };
  const origins = [];
  if (W.home) origins.push([W.home[0], W.home[1]]);
  if (P.pos && (!W.home || Math.hypot(P.pos.x - W.home[0], P.pos.z - W.home[1]) > 180)) origins.push([P.pos.x, P.pos.z]);
  const visitedRegions = new Set();
  const checkSite = (s) => {
    if (s.kind === 'castle') {
      const id = 'castle:' + s.id;
      if (G.deadCastles?.has(s.id) || slain(id)) addSlain({ id, kind: 'castle', siteId: s.id, name: s.name || 'Castle Keep', x: s.x, z: s.z });
    } else if (s.kind === 'watch') {
      const id = 'mb:watch:' + s.id;
      if (slain(id)) addSlain({ id, kind: 'miniboss', sub: 'watchtower', name: (s.name || 'Watchtower') + ' Undercroft', x: s.x, z: s.z });
    }
  };
  for (const s of W.plan?.sites || []) checkSite(s);
  for (const [ox, oz] of origins) {
    const ri0 = Math.floor(ox / REGION), rj0 = Math.floor(oz / REGION);
    for (let j = rj0 - 3; j <= rj0 + 3; j++) {
      for (let i = ri0 - 3; i <= ri0 + 3; i++) {
        const rk = i + ',' + j;
        if (visitedRegions.has(rk)) continue;
        visitedRegions.add(rk);
        for (const s of regionPlan(i, j).sites || []) checkSite(s);
        if (Math.max(Math.abs(i - ri0), Math.abs(j - rj0)) <= 2) {
          for (const c of caveEntrances(i, j)) {
            const id = 'mb:cave:' + c.id;
            if (slain(id)) {
              const cname = CAVE_NAMES[Math.floor(hs(i * 5 + Math.round(c.x * 0.03), j * 5 + Math.round(c.z * 0.03), 131) * CAVE_NAMES.length) % CAVE_NAMES.length];
              addSlain({ id, kind: 'miniboss', sub: 'cave', name: cname, x: c.x, z: c.z });
            }
          }
        }
      }
    }
  }
  for (let i = 0; i < (G.monsters?.ents?.spots?.length || 0); i++) {
    const sp = G.monsters.ents.spots[i];
    if (sp && (slain('ent' + i) || slain('mb:ent:' + i))) {
      addSlain({ id: 'mb:ent:' + i, kind: 'miniboss', sub: 'ent', name: 'Ancient Tree-Ent Grove', x: sp.x, z: sp.z });
    }
  }
  return changed;
}

function findCastleTarget(ox, oz, markedIds) {
  const ri0 = Math.floor(ox / REGION), rj0 = Math.floor(oz / REGION);
  let bestUnmarked = null, dUnmarked = 1e9;
  let bestAny = null, dAny = 1e9;
  const check = (s) => {
    const id = 'castle:' + s.id;
    const d = Math.hypot(s.x - ox, s.z - oz);
    const dead = G.deadCastles?.has(s.id) || slain(id);
    if (dead) return;
    const cand = { id, kind: 'castle', name: s.name || 'Castle Keep', x: s.x, z: s.z, siteId: s.id };
    if (!markedIds.has(id) && d < dUnmarked) { dUnmarked = d; bestUnmarked = cand; }
    if (d < dAny) { dAny = d; bestAny = cand; }
  };
  for (const s of W.plan?.sites || []) if (s.kind === 'castle') check(s);
  for (let ring = 0; ring <= 4; ring++) {
    for (let j = rj0 - ring; j <= rj0 + ring; j++) {
      for (let i = ri0 - ring; i <= ri0 + ring; i++) {
        if (Math.max(Math.abs(i - ri0), Math.abs(j - rj0)) !== ring) continue;
        for (const s of regionPlan(i, j).sites || []) if (s.kind === 'castle') check(s);
      }
    }
    if (bestUnmarked && ring >= 1) break;
  }
  return bestUnmarked || bestAny;
}

function findMinibossTarget(ox, oz, markedIds) {
  const ri0 = Math.floor(ox / REGION), rj0 = Math.floor(oz / REGION);
  const cands = [];
  const seen = new Set();
  const push = (id, name, x, z, sub) => {
    if (seen.has(id)) return;
    seen.add(id);
    if (slain(id) || (sub === 'ent' && slain('ent' + id.split(':')[2]))) return;
    cands.push({ id, kind: 'miniboss', name, x, z, sub, d: Math.hypot(x - ox, z - oz) });
  };
  for (const s of W.plan?.sites || []) {
    if (s.kind === 'watch') push('mb:watch:' + s.id, (s.name || 'Watchtower') + ' Undercroft', s.x, s.z, 'watchtower');
  }
  for (let ring = 0; ring <= 2; ring++) {
    for (let j = rj0 - ring; j <= rj0 + ring; j++) {
      for (let i = ri0 - ring; i <= ri0 + ring; i++) {
        if (Math.max(Math.abs(i - ri0), Math.abs(j - rj0)) !== ring) continue;
        const rec = regionPlan(i, j);
        for (const s of rec.sites || []) {
          if (s.kind === 'watch') push('mb:watch:' + s.id, (s.name || 'Watchtower') + ' Undercroft', s.x, s.z, 'watchtower');
        }
        for (const c of caveEntrances(i, j)) {
          const cname = CAVE_NAMES[Math.floor(hs(i * 5 + Math.round(c.x * 0.03), j * 5 + Math.round(c.z * 0.03), 131) * CAVE_NAMES.length) % CAVE_NAMES.length];
          push('mb:cave:' + c.id, cname, c.x, c.z, 'cave');
        }
      }
    }
  }
  for (let i = 0; i < (G.monsters?.ents?.spots?.length || 0); i++) {
    const sp = G.monsters.ents.spots[i];
    if (sp) push('mb:ent:' + i, 'Ancient Tree-Ent Grove', sp.x, sp.z, 'ent');
  }
  cands.sort((a, b) => a.d - b.d);
  const unmarked = cands.find((c) => !markedIds.has(c.id));
  const pick = unmarked || cands[0];
  return pick ? { id: pick.id, kind: 'miniboss', name: pick.name, x: pick.x, z: pick.z, sub: pick.sub } : null;
}

function findTreasureTarget(ox, oz, markedIds) {
  planStashes();
  if (!G.lootedStashes) G.lootedStashes = new Set();
  const avail = state.stashes
    .filter((st) => !G.lootedStashes.has(st.id))
    .map((st) => ({ st, d: Math.hypot(st.x - ox, st.z - oz) }))
    .sort((a, b) => a.d - b.d);
  const unmarked = avail.find(({ st }) => !markedIds.has('stash:' + st.id));
  const chosen = (unmarked || avail[0])?.st;
  if (!chosen) return null;
  return {
    id: 'stash:' + chosen.id,
    kind: 'treasure',
    name: 'Hidden Stash',
    x: chosen.x,
    z: chosen.z,
    stashId: chosen.id,
    clue: chosen.clue,
  };
}

export function resolveNote(it) {
  const def = it ? ITEMS[it.t] : null;
  const noteKind = def?.noteKind;
  if (!noteKind) return null;
  if (!Array.isArray(G.notePins)) G.notePins = [];
  if (!G.lootedStashes) G.lootedStashes = new Set();

  // If this specific note item was already read, re-focus its bound target rather than revealing new ones
  if (it.notePin) {
    if (it.notePin.stashId && G.lootedStashes.has(it.notePin.stashId)) {
      return { pin: it.notePin, alreadyLooted: true };
    }
    const dead = isPinSlain(it.notePin);
    const pin = addOrFindNotePin({ ...it.notePin, slain: dead });
    explore(pin.x, pin.z, 95);
    G.syncCompass?.();
    return { pin, repeat: true, alreadySlain: dead };
  }

  const ox = P.pos?.x ?? W.home?.[0] ?? 0, oz = P.pos?.z ?? W.home?.[1] ?? 0;
  const markedIds = new Set(G.notePins.map((p) => p.id));
  let pin = null;
  if (noteKind === 'castle') pin = findCastleTarget(ox, oz, markedIds);
  else if (noteKind === 'miniboss') pin = findMinibossTarget(ox, oz, markedIds);
  else if (noteKind === 'treasure') pin = findTreasureTarget(ox, oz, markedIds);
  if (!pin) return null;

  it.notePin = pin;
  addOrFindNotePin(pin);
  explore(pin.x, pin.z, 95);
  G.syncCompass?.();
  return { pin, repeat: false };
}

G.readNote = (it) => {
  const res = resolveNote(it);
  if (!res) {
    msg('The ink is too smudged to make out any landmarks.', '#c8b89a');
    return;
  }
  const { pin, alreadyLooted, alreadySlain } = res;
  if (alreadyLooted) {
    msg('You have already cleared the hidden stash marked by this note.', '#c8b89a');
    return;
  }
  if (alreadySlain) {
    msg(`The foe at ${pin.name} lies slain — its location remains marked on your map.`, '#c8b89a');
    G.saveGame?.();
    G.openMap?.();
    return;
  }
  if (pin.kind === 'castle') {
    msg(`Scout's Dispatch: ${pin.name} marked on your map and compass!`, '#e8a254');
  } else if (pin.kind === 'miniboss') {
    const desc = pin.sub === 'watchtower' ? 'A warded tower undercroft' : pin.sub === 'cave' ? 'A dangerous cave grotto' : 'A towering forest terror';
    msg(`Bounty Rumour: ${desc} — ${pin.name} marked on your map!`, '#f0b85a');
  } else {
    msg(`Smuggler's Note: A stash ${pin.clue} — marked on your map!`, '#7ad68c');
  }
  G.saveGame?.();
  G.openMap?.();
};

G.clearBossMarker = (info = {}) => {
  let changed = false;
  // 1) Unified lair boss handling (dragon, spider, mine, etc.): NEVER delete from the map — always keep marked as slain/cleared
  if (info.kind) {
    if (Array.isArray(G.monsterLairs)) {
      for (const l of G.monsterLairs) {
        if (l.kind !== info.kind) continue;
        if (info.mineId && l.id && l.id !== info.mineId) continue;
        if (!l.slain || !l.seen) { l.slain = true; l.seen = true; changed = true; }
      }
    }
    if (info.kind === 'mine') {
      G.syncMineLairs?.();
      changed = true;
    }
  }
  // 2) Record persistent slain IDs for watchtower/cave/castle/ent mini-bosses & bosses so future unread notes skip them
  if (info.pinId) markSlain(info.pinId);
  if (info.castleId) markSlain('castle:' + info.castleId);
  if (info.caveId) markSlain('mb:cave:' + info.caveId);
  if (info.zone === 'basement_boss' && Number.isFinite(info.x) && Number.isFinite(info.z)) {
    for (const s of collectNearbySites(info.x, info.z, 1)) {
      if (s.kind === 'watch' && Math.hypot(s.x - info.x, s.z - info.z) < 65) markSlain('mb:watch:' + s.id);
    }
  }
  if (info.type === 'marshal' && Number.isFinite(info.x) && Number.isFinite(info.z)) {
    for (const s of collectNearbySites(info.x, info.z, 1)) {
      if (s.kind === 'castle' && Math.hypot(s.x - info.x, s.z - info.z) < 120) markSlain('castle:' + s.id);
    }
  }
  // 3) Unified castle & mini-boss pin handling: mark matching pins slain (NEVER delete them from the map!)
  if (Array.isArray(G.notePins) && G.notePins.length) {
    for (const p of G.notePins) {
      if (p.kind === 'treasure') continue;
      let match = isPinSlain(p);
      if (!match && info.pinId && p.id === info.pinId) match = true;
      if (!match && info.castleId && p.kind === 'castle' && (p.siteId === info.castleId || p.id === 'castle:' + info.castleId)) match = true;
      if (!match && info.caveId && p.id === 'mb:cave:' + info.caveId) match = true;
      if (!match && Number.isFinite(info.x) && Number.isFinite(info.z)) {
        const d = Math.hypot(p.x - info.x, p.z - info.z);
        if (info.zone === 'basement_boss' && p.sub === 'watchtower' && d < 65) { markSlain(p.id); match = true; }
        else if (info.zone === 'cave_boss' && p.sub === 'cave' && d < 220) { markSlain(p.id); match = true; }
        else if (info.type === 'marshal' && p.kind === 'castle' && d < 110) { markSlain(p.id); match = true; }
        else if (p.kind === 'miniboss' && d < 45) { markSlain(p.id); match = true; }
      }
      if (match && !p.slain) { p.slain = true; changed = true; }
    }
  }
  // 4) Backfill the cleared landmark pin even if the player slew the boss without having read a note first
  if (syncSlainBossPins()) changed = true;
  if (changed) {
    G.syncCompass?.();
    G.saveGame?.();
  }
};

// ---------------- G.mods lifecycle ----------------
let checkT = 0;
const mod = {
  name: 'treasures',
  load: async () => {},
  populate: () => {
    planStashes();
    if (!G.lootedStashes) G.lootedStashes = new Set();
    // remove emptied treasure stashes and sync all slain boss/mini-boss landmarks onto the map
    if (syncSlainBossPins()) G.syncCompass?.();
    const px = P.pos?.x ?? 0, pz = P.pos?.z ?? 0;
    for (const st of state.stashes) {
      if (G.lootedStashes.has(st.id)) continue;
      if (Math.hypot(st.x - px, st.z - pz) < 85) ensureStashActive(st);
    }
  },
  update: (dt) => {
    if (G.mode !== 'play') return;
    checkT -= dt;
    if (checkT > 0) return;
    checkT = 0.45;
    if (state.seed !== W.seed || !state.stashes.length) planStashes();
    if (!G.lootedStashes) G.lootedStashes = new Set();
    const px = P.pos.x, pz = P.pos.z;
    for (const st of state.stashes) {
      if (G.lootedStashes.has(st.id)) {
        if (st.mesh || st.corpse) {
          if (st.corpse) {
            const i = G.corpses.indexOf(st.corpse);
            if (i >= 0) G.corpses.splice(i, 1);
          }
          disposeStashVisual(st);
        }
        continue;
      }
      if (st.cont && st.cont.items.length === 0) {
        markStashLooted(st);
        continue;
      }
      const dist = Math.hypot(st.x - px, st.z - pz);
      if (dist < 80) {
        ensureStashActive(st);
      } else if (dist > 115 && st.mesh) {
        if (st.corpse) {
          const i = G.corpses.indexOf(st.corpse);
          if (i >= 0) G.corpses.splice(i, 1);
        }
        disposeStashVisual(st);
      }
    }
  },
  clear: () => {
    clearVisuals();
  },
};

G.mods.push(mod);
G.treasures = state;
export default mod;
