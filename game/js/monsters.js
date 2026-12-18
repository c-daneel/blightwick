// Monsters with their own skeletons: spiders, the tree-ent, the dragon. Registers itself in G.mods.
// Built in Blender from SDF sculpts (assets/monsters_build.py -> chars/monsters.json + .bin); everything else lives in monsters_*.js.
import { G, syncBossBars } from './core.js';
import { W, explore, CAVES as LIVE_CAVES } from './world.js';
import { P } from './player.js';
import { REGION, hs } from './terra.js';
import { mineEntrances } from './gen.js';
import { loadAssets, updateFx, updateWebbed, clearWeb, clearFx, flat, slain } from './monsters_lib.js';
import { planSpiders, dressSpiders, populateSpiders, clearSpiders, updateSpiders, spiderTargets, spiderState } from './monsters_spider.js';
import { planEnts, populateEnts, clearEnts, updateEnts, entTargets, entState } from './monsters_ent.js';
import { planDragon, dressDragon, populateDragon, clearDragon, updateDragon, dragonTargets, dragonState } from './monsters_dragon.js';

const MINE_NAMES = ['Irondeep Mine', 'Blackvein Delve', 'Gloomshaft', 'Sootspire Workings', 'Crowpick Mine', 'Deepshale Drift', 'Ashpick Delve', 'Grimvein Shaft'];
function collectMinesAround(ox, oz) {
  const ri0 = Math.floor(ox / REGION), rj0 = Math.floor(oz / REGION);
  const seen = new Set(), out = [];
  const addMine = (m, name) => {
    const id = m.id || '0';
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, x: m.x, z: m.z, name, d: Math.hypot(m.x - ox, m.z - oz) });
  };
  for (const s of W.plan?.sites || []) if (s.kind === 'mine') addMine(s, s.name || 'Deep Delve');
  for (let ring = 0; ring <= 8; ring++) {
    for (let j = rj0 - ring; j <= rj0 + ring; j++) for (let i = ri0 - ring; i <= ri0 + ring; i++) {
      if (Math.max(Math.abs(i - ri0), Math.abs(j - rj0)) !== ring) continue;
      for (const m of mineEntrances(i, j)) {
        const name = MINE_NAMES[Math.floor(hs(i * 3 + Math.round(m.x * 0.01), j * 3 + Math.round(m.z * 0.01), 217) * MINE_NAMES.length) % MINE_NAMES.length];
        addMine(m, name);
      }
    }
    if (out.length && ring >= 2) break;
  }
  out.sort((a, b) => a.d - b.d);
  return out;
}
function upsertLair(kind, entry) {
  if (!G.monsterLairs) G.monsterLairs = [];
  const ex = entry.id
    ? G.monsterLairs.find((l) => l.kind === kind && (l.id === entry.id || !l.id))
    : G.monsterLairs.find((l) => l.kind === kind);
  if (ex) Object.assign(ex, entry);
  else G.monsterLairs.push({ kind, ...entry });
}
function syncMineLairs() {
  const ox = W.home?.[0] ?? P.pos?.x ?? 0, oz = W.home?.[1] ?? P.pos?.z ?? 0;
  const mines = collectMinesAround(ox, oz);
  if (!mines.length) return null;
  let primary = null;
  const anyCleared = slain('mine_boss_cleared');
  for (const m of mines) {
    if (slain('ossuary:' + m.id)) {
      upsertLair('mine', { id: m.id, name: m.name, x: m.x, z: m.z, seen: true, slain: true });
      explore(m.x, m.z, 130);
      if (!primary) primary = { ...m, slain: true };
    }
  }
  if (G.mineMapRead || (anyCleared && !primary)) {
    const m0 = mines[0];
    const mSlain = G.mineMapRead ? !!slain('ossuary:' + m0.id) : !!(slain('ossuary:' + m0.id) || anyCleared);
    upsertLair('mine', { id: m0.id, name: m0.name, x: m0.x, z: m0.z, seen: true, slain: mSlain });
    explore(m0.x, m0.z, 130);
    primary = { ...m0, slain: mSlain };
  }
  return primary;
}

let ready = false, planned = -1, populated = -1;
function plan() {
  // lairs depend only on the world seed: plan them once for each world
  // (a lair whose colliders went missing is dressed again where it is: planning it afresh from the streamed land would
  // move it out from under its sleeping dragon)
  if (planned === W.seed) {
    if (dragonState.cols.length && !W.cols.includes(dragonState.cols[0])) dressDragon();
    if (spiderState.lair && (!spiderState.cave || !LIVE_CAVES.includes(spiderState.cave) || (spiderState.cols.length && !W.cols.includes(spiderState.cols[0])))) dressSpiders();
    if (!G.monsterLairs) G.monsterLairs = [];
    const seen = !!G.bossMapRead;
    const dSlain = slain('dragon'), sSlain = slain('broodmother');
    if (dragonState.lair) {
      const ex = G.monsterLairs.find((l) => l.kind === 'dragon');
      upsertLair('dragon', { name: 'Vaskhar, the Twin-Headed Wyrm', x: dragonState.lair.x, z: dragonState.lair.z, seen: !!(ex?.seen || seen || dSlain), slain: dSlain });
    }
    if (spiderState.lair) {
      const ex = G.monsterLairs.find((l) => l.kind === 'spider');
      upsertLair('spider', { name: 'The silk wood', x: spiderState.lair.x, z: spiderState.lair.z, seen: !!(ex?.seen || seen || sSlain), slain: sSlain });
    }
    syncMineLairs();
    return;
  }
  planSpiders(); dressSpiders();
  const avoid = [...spiderState.nests, ...(spiderState.lair ? [spiderState.lair] : [])];
  planEnts(avoid);
  planDragon([...avoid, ...entState.spots]); dressDragon();
  planned = W.seed;
  const seen = !!G.bossMapRead;
  const dSlain = slain('dragon'), sSlain = slain('broodmother');
  G.monsterLairs = [];
  if (dragonState.lair) upsertLair('dragon', { name: 'Vaskhar, the Twin-Headed Wyrm', x: dragonState.lair.x, z: dragonState.lair.z, seen: seen || dSlain, slain: dSlain });
  if (spiderState.lair) upsertLair('spider', { name: 'The silk wood', x: spiderState.lair.x, z: spiderState.lair.z, seen: seen || sSlain, slain: sSlain });
  syncMineLairs();
}
let waitT = 0;
const nearHome = () => { const h = W.home || [0, 0]; return Math.hypot(P.pos.x - h[0], P.pos.z - h[1]) < 350 && (W.streamStats?.().veg || 0) > 200; };
const safe = (name, fn) => { try { fn(); } catch (e) { console.error('monsters', name, e); } };

const hasBossMarker = () => G.bossMapRead || G.mineMapRead || slain('dragon') || slain('broodmother') || slain('ent0') || slain('ent1') || slain('mine_boss_cleared');

export function revealDragonLair() {
  if (!ready) return null;
  G.bossMapRead = true;
  safe('plan', plan);
  let hasDragon = false, hasSpider = false;
  if (G.monsterLairs) {
    for (const l of G.monsterLairs) {
      if (l.kind === 'dragon') {
        l.seen = true;
        l.slain = slain('dragon');
        l.name = 'Vaskhar, the Twin-Headed Wyrm';
        explore(l.x, l.z, 130);
        hasDragon = true;
      } else if (l.kind === 'spider') {
        l.seen = true;
        l.slain = slain('broodmother');
        explore(l.x, l.z, 110);
        hasSpider = true;
      }
    }
  }
  if (ready && populated !== W.seed && G.mode === 'play') {
    mod.populate();
    if (populated === W.seed) G.restoreMonsterLoot?.();
  }
  G.syncCompass?.();
  return { dragon: hasDragon, spider: hasSpider, dragonSlain: slain('dragon'), spiderSlain: slain('broodmother') };
}
export function revealMineDungeon() {
  G.mineMapRead = true;
  const m = syncMineLairs();
  G.syncCompass?.();
  return m;
}
G.revealDragonLair = revealDragonLair;
G.revealMineDungeon = revealMineDungeon;
G.syncMineLairs = syncMineLairs;

const mod = {
  name: 'monsters',
  load: async () => {
    try { await loadAssets(); ready = true; } catch (e) { console.error('monsters: assets failed to load, monsters disabled', e); ready = false; }
  },
  update: (dt) => {
    if (ready && populated !== W.seed && G.mode === 'play') {
      const anyBossMarker = hasBossMarker();
      if ((planned === W.seed || nearHome() || anyBossMarker) && (waitT -= dt) < 0) {
        waitT = 2;
        mod.populate();
        if (populated === W.seed) G.restoreMonsterLoot?.();
      }
    }
    if (!ready || planned < 0) return;
    safe('spiders', () => updateSpiders(dt));
    safe('ents', () => updateEnts(dt));
    safe('dragon', () => updateDragon(dt));
    safe('fx', () => { updateFx(dt); updateWebbed(dt); });
    syncBossBars();
    if (G.monsterLairs) {
      let found = false;
      for (const l of G.monsterLairs) if (!l.seen && flat(P.pos.x, P.pos.z, l.x, l.z) < 60) { l.seen = true; found = true; }
      if (found) G.syncCompass?.();
    }
  },
  populate: () => {
    if (!ready) return;
    // the lairs are planned round the start once the woods there are grown (or immediately if any boss map/kill exists)
    const anyBossMarker = hasBossMarker();
    if (planned !== W.seed && !nearHome() && !anyBossMarker) return;
    safe('plan', plan);
    if (planned !== W.seed) return;
    safe('spiders', populateSpiders); safe('ents', populateEnts); safe('dragon', populateDragon);
    populated = W.seed;
    if (anyBossMarker) G.syncCompass?.();
  },
  clear: () => {
    if (!ready) return;
    populated = -1;
    safe('spiders', clearSpiders); safe('ents', clearEnts); safe('dragon', clearDragon);
    clearWeb(); clearFx(); syncBossBars();
    if (G.monsterLairs) for (const l of G.monsterLairs) l.seen = false;
  },
  targets: () => {
    if (!ready) return [];
    const out = []; spiderTargets(out); entTargets(out); dragonTargets(out); return out;
  },
};
G.mods.push(mod);
export default mod;
// debugging handle for tests
G.monsters = { spiders: spiderState, ents: entState, dragon: dragonState };
