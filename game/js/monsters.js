// Monsters with their own skeletons: spiders, the tree-ent, the dragon. Registers itself in G.mods.
// Built in Blender from SDF sculpts (assets/monsters_build.py -> chars/monsters.json + .bin); everything else lives in monsters_*.js.
import { G } from './core.js';
import { W, explore } from './world.js';
import { P } from './player.js';
import { REGION, hs } from './terra.js';
import { mineEntrances } from './gen.js';
import { loadAssets, updateFx, updateWebbed, flat, slain } from './monsters_lib.js';
import { planSpiders, dressSpiders, populateSpiders, clearSpiders, updateSpiders, spiderTargets, spiderState } from './monsters_spider.js';
import { planEnts, populateEnts, clearEnts, updateEnts, entTargets, entState } from './monsters_ent.js';
import { planDragon, dressDragon, populateDragon, clearDragon, updateDragon, dragonTargets, dragonState } from './monsters_dragon.js';

const MINE_NAMES = ['Irondeep Mine', 'Blackvein Delve', 'Gloomshaft', 'Sootspire Workings', 'Crowpick Mine', 'Deepshale Drift', 'Ashpick Delve', 'Grimvein Shaft'];
function findNearestMine(ox, oz) {
  const ri0 = Math.floor(ox / REGION), rj0 = Math.floor(oz / REGION);
  let best = null, bd = 1e9;
  const check = (m, name) => {
    const id = m.id || '0';
    if (slain('ossuary:' + id)) return;
    const d = Math.hypot(m.x - ox, m.z - oz);
    if (d < bd) { bd = d; best = { id, x: m.x, z: m.z, name }; }
  };
  for (const s of W.plan?.sites || []) if (s.kind === 'mine') check(s, s.name || 'Deep Delve');
  for (let ring = 0; ring <= 8; ring++) {
    for (let j = rj0 - ring; j <= rj0 + ring; j++) for (let i = ri0 - ring; i <= ri0 + ring; i++) {
      if (Math.max(Math.abs(i - ri0), Math.abs(j - rj0)) !== ring) continue;
      for (const m of mineEntrances(i, j)) {
        const name = MINE_NAMES[Math.floor(hs(i * 3 + Math.round(m.x * 0.01), j * 3 + Math.round(m.z * 0.01), 217) * MINE_NAMES.length) % MINE_NAMES.length];
        check(m, name);
      }
    }
    if (best && ring >= 2) break;
  }
  return best;
}
function ensureMineLairMarker() {
  if (!G.mineMapRead || slain('mine_boss_cleared')) return null;
  const ox = W.home?.[0] ?? P.pos?.x ?? 0, oz = W.home?.[1] ?? P.pos?.z ?? 0;
  const m = findNearestMine(ox, oz);
  if (!m) return null;
  if (!G.monsterLairs) G.monsterLairs = [];
  const ex = G.monsterLairs.find((l) => l.kind === 'mine');
  if (ex) { ex.id = m.id; ex.x = m.x; ex.z = m.z; ex.name = m.name; ex.seen = true; }
  else G.monsterLairs.push({ kind: 'mine', id: m.id, name: m.name, x: m.x, z: m.z, seen: true });
  explore(m.x, m.z, 130);
  return m;
}

let ready = false, planned = -1, populated = -1;
function plan() {
  // lairs depend only on the world seed: plan them once for each world
  // (a lair whose colliders went missing is dressed again where it is: planning it afresh from the streamed land would
  // move it out from under its sleeping dragon)
  if (planned === W.seed) {
    if (dragonState.cols.length && !W.cols.includes(dragonState.cols[0])) dressDragon();
    if (!G.monsterLairs) G.monsterLairs = [];
    G.monsterLairs = G.monsterLairs.filter((l) => !(l.kind === 'dragon' && slain('dragon')) && !(l.kind === 'spider' && slain('broodmother')) && !(l.kind === 'mine' && (slain('mine_boss_cleared') || (l.id && slain('ossuary:' + l.id)))));
    const seen = !!G.bossMapRead;
    if (dragonState.lair && !slain('dragon') && !G.monsterLairs.some((l) => l.kind === 'dragon')) {
      G.monsterLairs.push({ kind: 'dragon', name: 'Vaskhar, the Twin-Headed Wyrm', x: dragonState.lair.x, z: dragonState.lair.z, seen });
    }
    if (spiderState.lair && !slain('broodmother') && !G.monsterLairs.some((l) => l.kind === 'spider')) {
      G.monsterLairs.push({ kind: 'spider', name: 'The silk wood', x: spiderState.lair.x, z: spiderState.lair.z, seen });
    }
    if (G.bossMapRead) for (const l of G.monsterLairs) if (l.kind === 'dragon' || l.kind === 'spider') l.seen = true;
    if (G.mineMapRead) ensureMineLairMarker();
    return;
  }
  planSpiders(); dressSpiders();
  const avoid = [...spiderState.nests, ...(spiderState.lair ? [spiderState.lair] : [])];
  planEnts(avoid);
  planDragon([...avoid, ...entState.spots]); dressDragon();
  planned = W.seed;
  const seen = !!G.bossMapRead;
  G.monsterLairs = [];
  if (dragonState.lair && !slain('dragon')) G.monsterLairs.push({ kind: 'dragon', name: 'Vaskhar, the Twin-Headed Wyrm', x: dragonState.lair.x, z: dragonState.lair.z, seen });
  if (spiderState.lair && !slain('broodmother')) G.monsterLairs.push({ kind: 'spider', name: 'The silk wood', x: spiderState.lair.x, z: spiderState.lair.z, seen });
  if (G.mineMapRead) ensureMineLairMarker();
}
let waitT = 0;
const nearHome = () => { const h = W.home || [0, 0]; return Math.hypot(P.pos.x - h[0], P.pos.z - h[1]) < 350 && (W.streamStats?.().veg || 0) > 200; };
const safe = (name, fn) => { try { fn(); } catch (e) { console.error('monsters', name, e); } };

export function revealDragonLair() {
  G.bossMapRead = true;
  safe('plan', plan);
  let hasDragon = false, hasSpider = false;
  if (G.monsterLairs) {
    G.monsterLairs = G.monsterLairs.filter((l) => !(l.kind === 'dragon' && slain('dragon')) && !(l.kind === 'spider' && slain('broodmother')));
    for (const l of G.monsterLairs) {
      if (l.kind === 'dragon') {
        l.seen = true;
        l.name = 'Vaskhar, the Twin-Headed Wyrm';
        explore(l.x, l.z, 130);
        hasDragon = true;
      } else if (l.kind === 'spider') {
        l.seen = true;
        explore(l.x, l.z, 110);
        hasSpider = true;
      }
    }
  }
  if (ready && populated !== W.seed && G.mode === 'play') mod.populate();
  G.syncCompass?.();
  return { dragon: hasDragon, spider: hasSpider, dragonSlain: slain('dragon'), spiderSlain: slain('broodmother') };
}
export function revealMineDungeon() {
  G.mineMapRead = true;
  const m = ensureMineLairMarker();
  G.syncCompass?.();
  return m;
}
G.revealDragonLair = revealDragonLair;
G.revealMineDungeon = revealMineDungeon;

const mod = {
  name: 'monsters',
  load: async () => {
    try { await loadAssets(); ready = true; } catch (e) { console.error('monsters: assets failed to load, monsters disabled', e); ready = false; }
  },
  update: (dt) => {
    if (ready && populated !== W.seed && G.mode === 'play' && (planned === W.seed || nearHome() || G.bossMapRead || G.mineMapRead) && (waitT -= dt) < 0) { waitT = 2; mod.populate(); }
    if (!ready || planned < 0) return;
    safe('spiders', () => updateSpiders(dt));
    safe('ents', () => updateEnts(dt));
    safe('dragon', () => updateDragon(dt));
    safe('fx', () => { updateFx(dt); updateWebbed(dt); });
    const B = G.bossBar; if (B && B.monster && (B.dead || !B.active)) G.bossBar = null;
    if (G.monsterLairs) {
      let found = false;
      for (const l of G.monsterLairs) if (!l.seen && flat(P.pos.x, P.pos.z, l.x, l.z) < 60) { l.seen = true; found = true; }
      if (found) G.syncCompass?.();
    }
  },
  populate: () => {
    if (!ready) return;
    // the lairs are planned round the start once the woods there are grown (or immediately if a boss/mine map was already read)
    if (planned !== W.seed && !nearHome() && !G.bossMapRead && !G.mineMapRead) return;
    safe('plan', plan);
    safe('spiders', populateSpiders); safe('ents', populateEnts); safe('dragon', populateDragon);
    populated = W.seed;
    if (G.bossMapRead || G.mineMapRead) G.syncCompass?.();
  },
  clear: () => {
    if (!ready) return;
    populated = -1;
    safe('spiders', clearSpiders); safe('ents', clearEnts); safe('dragon', clearDragon);
    if (G.bossBar?.monster) G.bossBar = null;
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
