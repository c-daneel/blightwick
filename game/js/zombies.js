import { THREE, G, clamp, lerp, wrapA, dampA, damp, rng, msg, emitNoise, claimBossBar, releaseBossBar } from './core.js';
import { W, CAVES, groundH, terrainH, supportAt, moveCircle, rayCast, caveRay, losClear, sameRealm, inCaveAt, navCell, isIndoor, navBlocked, natural, forestAt, isWater, REGION } from './world.js';
import { regionRec } from './gen.js';
import { Rig, HAT_PART, stepRate, locomotion, CLIPS, kf, hitPose, deathPose, layer, KNEEL, BEARDS, REST_ROLL, clipRoll, FOE_KINDS, plantFeet } from './rig.js';
import { camera, U, scene, TEX, MATS, Builder, addLight } from './gfx.js';
const setV = (v, x, z) => { v.x = x; v.z = z; return v; };
const _mref = { x: 0, z: 0 }, _pref = { x: 0, z: 0 };
const frustum = new THREE.Frustum(), projM = new THREE.Matrix4(), sph = new THREE.Sphere(new THREE.Vector3(), 2.4);
import { ITEMS, mkItem, itemMesh, rollItem, addTo } from './items.js';
import { capeStep, capeSettle } from './cape.js';
import { hairStep, hairSettle } from './hair.js';
import { heldMesh, seatHeld, seatShield, heldTick, styleClip, READY2, BOW_REST } from './arms.js';
import { P, hurtPlayer, bonuses } from './player.js';
import { bowMesh, solveDir, GRAV } from './ranged.js';
import { sfx } from './audio.js';
import { slain, markSlain } from './monsters_lib.js';

// ---------------- flow field toward the player: breadth-first search on the 0.5 m nav grid ----------------
// No heap, no allocation: a visit stamp replaces clearing, and it is rebuilt only when the player has moved
// a metre or 0.6 s have passed, and only while something is actually chasing.
const FW = 132, FL = FW * FW;
const fdist = new Uint16Array(FL), fstamp = new Uint32Array(FL), fq = new Int32Array(FL);
let fx0 = 0, fz0 = 0, fT = -9, fpx = 1e9, fpz = 1e9, stampId = 1;
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
function buildFlow() {
  if (Math.hypot(P.pos.x - fpx, P.pos.z - fpz) < 1 && G.t - fT < 0.6) return;
  let chasing = !!(G.boss && !G.boss.dead && G.boss.alert);
  if (!chasing) for (const z of G.zombies) if (z.alert && !z.dead) { chasing = true; break; }
  if (!chasing) return;
  const r = W.NAVR;
  const pi = Math.floor(P.pos.x / r), pj = Math.floor(P.pos.z / r);
  fpx = P.pos.x; fpz = P.pos.z; fT = G.t; stampId++;
  fx0 = pi - FW / 2; fz0 = pj - FW / 2;
  const si = FW / 2 + (FW / 2) * FW; fstamp[si] = stampId; fdist[si] = 0;
  let head = 0, tail = 0; fq[tail++] = si;
  while (head < tail) {
    const c = fq[head++], cx = c % FW, cz = (c / FW) | 0, d1 = fdist[c] + 1;
    const gx = fx0 + cx, gz = fz0 + cz;
    for (let k = 0; k < 8; k++) {
      const ox = NB[k][0], oz = NB[k][1], nx = cx + ox, nz = cz + oz;
      if (nx < 0 || nz < 0 || nx >= FW || nz >= FW) continue;
      const n = nz * FW + nx; if (fstamp[n] === stampId) continue;
      const gi = gx + ox, gj = gz + oz; if (navCell(gi, gj)) continue;
      if (ox && oz && (navCell(gi, gz) || navCell(gx, gj))) continue;
      fstamp[n] = stampId; fdist[n] = d1; fq[tail++] = n;
    }
  }
}
const fOut = { x: 0, z: 0 };
// best neighbour toward the player; ties broken by the straight-line heading so paths do not zig-zag
function flowDir(x, z) {
  const r = W.NAVR; const ci = Math.floor(x / r) - fx0, cj = Math.floor(z / r) - fz0;
  if (ci < 1 || cj < 1 || ci >= FW - 1 || cj >= FW - 1) return null;
  const c = cj * FW + ci, here = fstamp[c] === stampId ? fdist[c] : 65535;
  const hx = P.pos.x - x, hz = P.pos.z - z, hl = Math.hypot(hx, hz) || 1;
  let best = here, score = -1e9, bx = 0, bz = 0;
  for (let k = 0; k < 8; k++) {
    const ox = NB[k][0], oz = NB[k][1], n = (cj + oz) * FW + ci + ox;
    if (fstamp[n] !== stampId) continue;
    const d = fdist[n]; if (d > best || (here < 65535 && d >= here)) continue;
    const l = ox && oz ? 1.4142 : 1, sc = (ox * hx + oz * hz) / (hl * l);
    if (d < best || sc > score) { best = d; score = sc; bx = ox; bz = oz; }
  }
  if (!bx && !bz) return null;
  const l = Math.hypot(bx, bz); fOut.x = bx / l; fOut.z = bz / l; return fOut;
}

// ---------------- zombie types ----------------
export const TYPES = {
  peasant: { hp: 55, poise: 16, dmg: 13, walk: 0.8, run: 4.25, loot: 'zombie', bleed: 0.34, infect: 0.07, armor: 0 },
  guard: { hp: 110, poise: 34, dmg: 18, walk: 0.75, run: 3.75, loot: 'zguard', bleed: 0.3, infect: 0.06, armor: 0.22 },
  monk: { hp: 70, poise: 20, dmg: 14, walk: 0.7, run: 4.0, loot: 'zmonk', bleed: 0.3, infect: 0.12, armor: 0.05 },
  boss: { hp: 910, poise: 130, dmg: 34, walk: 1.4, run: 4.9, loot: 'boss', armor: 0.15 },
  // the living things that came out of the hills and barrows with the plague (bodies: chars/foes.*)
  goblin: { kind: 'goblin', name: 'Goblin', hp: 38, poise: 10, dmg: 9, walk: 1.2, run: 5.4, armor: 0, bleed: 0.25, infect: 0, sc: [0.62, 0.74], rad: 0.27, ai: 'pack', reach: 1.55, arms: ['dagger', 'knife', 'club', 'hatchet', 'spear'], atk: ['slash1', 'slash2', 'thrust'],
    loot: [['knife', 3], ['dagger', 2], ['throwknife', 2], ['rag', 5], ['mushroom', 4], ['berries', 3], ['apple', 2], ['arrowhead', 2], ['feather', 2], ['bandage', 1], ['rawmeat', 2]], drops: [0.5, 2], corpse: 'Dead goblin' },
  skeleton: { kind: 'skeleton', name: 'Barrow-dead', hp: 62, poise: 22, dmg: 15, walk: 0.85, run: 3.5, armor: 0.12, bleed: 0, infect: 0, sc: [0.94, 1.04], rad: 0.33, ai: 'warrior', reach: 1.9, arms: ['sword', 'falchion', 'mace', 'spear', 'longsword'], atk: ['slash1', 'slash2', 'heavy'], shield: 0.5,
    bones: true, loot: [['rag', 4], ['dagger', 2], ['sword', 1], ['falchion', 1], ['kettlehat', 1], ['coif', 2], ['arrow', 2], ['herbs', 1]], drops: [0.45, 2], corpse: 'Heap of bones' },
  archer: { kind: 'skeleton', name: 'Barrow-archer', hp: 44, poise: 14, dmg: 13, walk: 0.85, run: 3.4, armor: 0.08, bleed: 0, infect: 0, sc: [0.94, 1.02], rad: 0.33, ai: 'archer', reach: 1.6, bow: 'shortbow', atk: ['punchR'],
    bones: true, loot: [['arrow', 6], ['shafts', 2], ['arrowhead', 2], ['rag', 3], ['shortbow', 1], ['feather', 2]], drops: [0.6, 2], corpse: 'Heap of bones' },
  dwarf: { kind: 'dwarf', name: 'Deep-dwarf', hp: 125, poise: 42, dmg: 21, walk: 0.9, run: 3.9, armor: 0.3, bleed: 0.3, infect: 0, sc: [0.78, 0.86], rad: 0.36, ai: 'brute', reach: 1.75, arms: ['woodaxe', 'hatchet', 'hammer', 'mace'], atk: ['heavy', 'slash1', 'slash2', 'heavy'],
    loot: [['hatchet', 2], ['woodaxe', 1], ['hammer', 1], ['whetstone', 3], ['ale', 4], ['bread', 3], ['cheese', 3], ['leathercap', 1], ['boots', 1], ['mail', 0.5], ['torch', 2], ['candlelantern', 1], ['oillantern', 0.6], ['oil', 1.5]], drops: [0.7, 3], corpse: 'Fallen dwarf' },
  imp: { kind: 'imp', name: 'Imp', hp: 26, poise: 6, dmg: 8, walk: 1.5, run: 6.4, armor: 0, bleed: 0.2, infect: 0, sc: [0.52, 0.62], rad: 0.24, ai: 'darter', reach: 1.35, atk: ['fClaw'], fire: 10,
    loot: [['herbs', 3], ['mushroom', 3], ['wine', 1], ['poultice', 1]], drops: [0.3, 1], corpse: 'Dead imp' },
  demon: { kind: 'demon', name: 'Abyssal Fiend', hp: 530, poise: 100, dmg: 30, walk: 1.2, run: 4.4, armor: 0.2, bleed: 0.5, infect: 0, sc: [1.45, 1.5], rad: 0.72, ai: 'demon', reach: 3.1, atk: ['bSweep', 'bSlam', 'fClaw'], fire: 18, elite: true,
    loot: [['longsword', 2], ['falchion', 2], ['mail', 2], ['brigandine', 1], ['wine', 3], ['poultice', 3], ['herbs', 3]], drops: [1, 4], corpse: 'Carcass of the Fiend' },
  ogre: { kind: 'ogre', name: 'Hill Ogre', hp: 450, poise: 90, dmg: 33, walk: 1.0, run: 3.9, armor: 0.12, bleed: 0.4, infect: 0, sc: [1.48, 1.56], rad: 0.74, ai: 'ogre', reach: 3.3, club: true, atk: ['bSweep', 'bSlam'], elite: true,
    loot: [['pork', 3], ['rawmeat', 4], ['firewood', 2], ['boots', 1], ['gambeson', 1], ['antler', 2], ['ale', 2], ['mace', 1]], drops: [1, 4], corpse: 'Dead ogre' },
  troll: { kind: 'ogre', name: 'Bridge Troll', hp: 390, poise: 85, dmg: 30, walk: 1.0, run: 4.1, armor: 0.08, bleed: 0.4, infect: 0, sc: [1.42, 1.5], rad: 0.72, ai: 'ogre', reach: 3.0, club: true, regen: 7, atk: ['bSweep', 'bSlam', 'zLunge'], elite: true,
    loot: [['fish', 4], ['rawmeat', 3], ['boots', 1], ['throwknife', 2], ['map', 1], ['wine', 1], ['falchion', 1]], drops: [1, 4], corpse: 'Dead troll' },
  // mid-to-late-tier enemies: rare topside, guarding watchtower basements and deep caves
  dreadknight: { name: 'Dread Knight', hp: 260, poise: 68, dmg: 28, walk: 1.15, run: 4.3, armor: 0.42, bleed: 0.4, infect: 0, sc: [1.08, 1.16], rad: 0.44, reach: 2.35, ai: 'knight', strong: true, heavyArms: true, shield: 0.7, blockCh: 0.72,
    arms: ['executioner', 'zweihander', 'greathammer', 'beccorbin', 'steelhalberd', 'bastardsword', 'knightblade'],
    loot: [['knightblade', 2], ['bastardsword', 2], ['executioner', 1.5], ['greathammer', 1.5], ['steelhalberd', 1.5], ['brigandine', 1.5], ['mail', 2], ['ring_iron', 1.5], ['ring_strength', 1.5], ['neck_bastion', 1], ['herbs', 3], ['bandage', 3], ['whetstone', 2]], drops: [0.95, 3], corpse: 'Fallen dread knight' },
  cryptreaver: { kind: 'skeleton', name: 'Crypt Reaver', hp: 165, poise: 46, dmg: 24, walk: 1.0, run: 4.2, armor: 0.28, bleed: 0.35, infect: 0, sc: [1.08, 1.16], rad: 0.40, reach: 2.4, ai: 'reaver', bones: true, strong: true, shield: true, blockCh: 0.68,
    arms: ['beccorbin', 'steelhalberd', 'glaive', 'poleaxe', 'greatflail', 'bastardsword', 'flail'],
    loot: [['beccorbin', 2], ['steelhalberd', 2], ['greatflail', 2], ['bastardsword', 2], ['ring_shadow', 1.5], ['ring_leech', 1], ['neck_phantom', 1], ['herbs', 3], ['oillantern', 1.5], ['arrow', 2]], drops: [0.85, 3], corpse: 'Shattered reaver' },
  berserker: { kind: 'dwarf', name: 'Ironclad Berserker', hp: 230, poise: 78, dmg: 29, walk: 1.05, run: 4.5, armor: 0.36, bleed: 0.45, infect: 0, sc: [0.88, 0.96], rad: 0.42, reach: 2.2, ai: 'berserker', strong: true,
    arms: ['beardedaxe', 'daneaxe', 'greathammer', 'poleaxe'],
    loot: [['beardedaxe', 2], ['greathammer', 2], ['daneaxe', 2], ['hammer', 1.5], ['mail', 1.5], ['ring_strength', 1.5], ['ring_vitality', 1.5], ['neck_oak', 1], ['ale', 3], ['whetstone', 2.5], ['oil', 2], ['oillantern', 1.2]], drops: [0.9, 3], corpse: 'Fallen berserker' },
  ashfiend: { kind: 'demon', name: 'Ash Stalker', hp: 245, poise: 58, dmg: 25, walk: 1.35, run: 5.2, armor: 0.18, bleed: 0.4, infect: 0, fire: 14, sc: [1.05, 1.14], rad: 0.50, reach: 2.35, ai: 'stalker', strong: true,
    loot: [['ring_ember', 1.5], ['ring_leech', 1], ['neck_lantern', 1], ['neck_vamp', 1], ['executioner', 1.2], ['greatflail', 1.2], ['wine', 3], ['poultice', 2.5], ['herbs', 3], ['oil', 2.5]], drops: [0.9, 3], corpse: 'Charred stalker' },
  plagueknight: { name: 'Blight Executioner', hp: 215, poise: 58, dmg: 27, walk: 0.95, run: 4.1, armor: 0.26, bleed: 0.5, infect: 0.16, sc: [1.12, 1.20], rad: 0.44, reach: 2.5, ai: 'knight', strong: true, heavyArms: true,
    arms: ['executioner', 'greatflail', 'beardedaxe', 'warscythe'],
    loot: [['executioner', 2], ['greatflail', 2], ['beardedaxe', 2], ['ring_ward', 1.5], ['neck_cross', 1.2], ['neck_vamp', 1], ['poultice', 3], ['herbs', 3], ['bandage', 2.5], ['candlelantern', 1.5]], drops: [0.9, 3], corpse: 'Fallen executioner' },
  // subterranean & watchtower-basement demi-bosses (elite boss bar, roar, music & guaranteed trophy drops)
  castellan: { name: 'The Hollow Castellan', hp: 410, poise: 86, dmg: 30, walk: 1.15, run: 4.3, armor: 0.38, bleed: 0.45, infect: 0, sc: [1.22, 1.28], rad: 0.48, reach: 2.6, ai: 'demi_knight', elite: true, heavyArms: true,
    arms: ['executioner', 'steelhalberd'],
    trophy: { weapon: ['executioner', 'steelhalberd', 'bastardsword', 'beccorbin'], jewel: ['ring_strength', 'ring_haste', 'ring_keen', 'neck_bastion', 'neck_wolf'] },
    loot: [['brigandine', 2], ['mail', 2], ['herbs', 3], ['bandage', 3], ['wine', 2], ['whetstone', 2]], drops: [1, 3], corpse: 'Remains of the Castellan' },
  jailer: { name: 'The Iron Jailer', hp: 430, poise: 92, dmg: 31, walk: 1.05, run: 4.15, armor: 0.34, bleed: 0.55, infect: 0.08, sc: [1.24, 1.30], rad: 0.50, reach: 2.55, ai: 'demi_knight', elite: true, heavyArms: true,
    arms: ['greatflail', 'greathammer'],
    trophy: { weapon: ['greatflail', 'greathammer', 'beardedaxe', 'knightblade'], jewel: ['ring_leech', 'ring_iron', 'ring_ward', 'neck_vamp', 'neck_oak'] },
    loot: [['herbs', 3], ['bandage', 3], ['poultice', 2], ['ale', 2], ['oillantern', 1.5], ['oil', 2]], drops: [1, 3], corpse: 'Remains of the Iron Jailer' },
  cavetroll: { kind: 'ogre', name: 'Grotto Stone-Troll', hp: 660, poise: 95, dmg: 64, walk: 1.0, run: 4.15, armor: 0.20, bleed: 0.45, infect: 0, sc: [1.73, 1.83], rad: 0.90, reach: 3.85, ai: 'ogre', club: true, regen: 8, atk: ['bSweep', 'bSlam', 'zLunge'], elite: true,
    trophy: { weapon: ['trollclub', 'greathammer'], jewel: ['ring_vitality', 'ring_stamina', 'ring_pack', 'neck_oak', 'neck_fortune'] },
    loot: [['glowcap', 4], ['rawmeat', 3], ['oillantern', 2], ['oil', 2], ['herbs', 3], ['ale', 2]], drops: [1, 3], corpse: 'Slain stone-troll' },
  barrowlord: { kind: 'skeleton', name: 'The Barrow Sovereign', hp: 380, poise: 78, dmg: 29, walk: 1.05, run: 4.3, armor: 0.30, bleed: 0.4, infect: 0, bones: true, fire: 15, sc: [1.26, 1.34], rad: 0.48, reach: 2.75, ai: 'sovereign', elite: true,
    arms: ['executioner', 'beccorbin', 'beardedaxe'],
    trophy: { weapon: ['executioner', 'beccorbin', 'beardedaxe', 'arbalest', 'recurvebow'], jewel: ['neck_phantom', 'neck_lantern', 'ring_shadow', 'ring_ember', 'ring_keen'] },
    loot: [['herbs', 3], ['wine', 2.5], ['poultice', 2], ['oillantern', 1.5], ['bolt', 2], ['arrow', 2]], drops: [1, 3], corpse: 'Shattered Sovereign' },
  // abandoned mine shaft & deep-pit enemies + Pinnacle Endgame Dungeon Mid-Boss (The Pit Foreman, post-Dragon / post-Silk Wood)
  miner: { name: 'Undead Miner', hp: 340, poise: 68, dmg: 34, walk: 1.0, run: 4.35, armor: 0.30, bleed: 0.42, infect: 0.12, sc: [1.0, 1.1], rad: 0.40, reach: 2.1, ai: 'brute', strong: true, heavyArms: true, atk: ['heavy', 'slash1', 'slash2'],
    arms: ['pickaxe', 'shovel', 'gloomflail', 'greathammer'],
    loot: [['pickaxe', 2], ['gloomflail', 1.4], ['deepshalepike', 1.2], ['deepgreaves', 1.2], ['deepboots', 1.3], ['deephelm', 1.0], ['oil', 3], ['oillantern', 1.5], ['whetstone', 2.5], ['poultice', 2.5], ['herbs', 3], ['bandage', 3], ['ring_deepiron', 0.8]], drops: [0.85, 3], corpse: 'Fallen miner' },
  skelminer: { kind: 'skeleton', name: 'Skeleton Miner', hp: 380, poise: 74, dmg: 36, walk: 1.0, run: 4.35, armor: 0.36, bleed: 0.40, infect: 0, sc: [1.0, 1.1], rad: 0.38, reach: 2.2, ai: 'warrior', bones: true, strong: true, shield: 0.35, blockCh: 0.6, atk: ['slash1', 'slash2', 'heavy'],
    arms: ['pickaxe', 'deepshalepike', 'gloomflail', 'blackveinaxe'],
    loot: [['deepshalepike', 1.6], ['gloomflail', 1.5], ['blackveinaxe', 1.0], ['deepplate', 1.0], ['deephelm', 1.2], ['veinshield', 1.0], ['oil', 3], ['oillantern', 1.8], ['whetstone', 2.5], ['poultice', 2.5], ['herbs', 3], ['ring_deepiron', 0.9], ['neck_gloomstone', 0.75]], drops: [0.85, 3], corpse: 'Shattered miner' },
  foreman: { name: 'The Pit Foreman', hp: 2800, poise: 230, dmg: 52, walk: 1.32, run: 4.85, armor: 0.42, bleed: 0.5, infect: 0.10, fire: 32, sc: [1.38, 1.44], rad: 0.66, reach: 3.2, ai: 'foreman', elite: true, heavyArms: true,
    arms: ['foremanpick'],
    trophy: { weapon: ['foremanpick'], jewel: ['ring_deepiron', 'neck_gloomstone'] },
    loot: [['deepplate', 2.5], ['deephelm', 2.2], ['deepgreaves', 2.2], ['deepboots', 2.0], ['veinshield', 1.8], ['blackveinaxe', 1.6], ['oillantern', 3], ['oil', 4], ['poultice', 4], ['herbs', 5], ['bandage', 5], ['whetstone', 3]], drops: [1, 4], corpse: 'Remains of the Pit Foreman' },
  // Silk Wood territory enemies (post-Dragon / pre-Mineshafts — patrol dilapidated shacks, ruins & spider hollow approach)
  silkhusk: { name: 'Web-Bound Husk', hp: 270, poise: 54, dmg: 31, walk: 1.05, run: 4.35, armor: 0.22, bleed: 0.38, infect: 0.16, sc: [1.0, 1.1], rad: 0.39, reach: 2.15, ai: 'brute', strong: true, heavyArms: true, atk: ['slash1', 'slash2', 'heavy'],
    arms: ['weaverglaive', 'woodaxe', 'boarspear', 'beardedaxe'],
    loot: [['weaverglaive', 1.6], ['chitinhelm', 1.4], ['chitingreaves', 1.5], ['chitinboots', 1.5], ['silkbow', 0.9], ['poultice', 3], ['herbs', 3], ['bandage', 3], ['oil', 2.5], ['arrow', 2.5], ['ring_widow', 0.75]], drops: [0.85, 3], corpse: 'Web-bound remains' },
  silkknight: { name: 'Silk-Bound Warden', hp: 365, poise: 76, dmg: 36, walk: 1.05, run: 4.45, armor: 0.34, bleed: 0.42, infect: 0.12, sc: [1.06, 1.16], rad: 0.43, reach: 2.35, ai: 'warrior', strong: true, heavyArms: true, shield: 0.45, blockCh: 0.58, atk: ['slash1', 'slash2', 'heavy'],
    arms: ['weaverglaive', 'chitinmaul', 'bastardsword', 'knightblade'],
    loot: [['chitinplate', 1.7], ['chitinhelm', 1.6], ['chitingreaves', 1.6], ['chitinboots', 1.5], ['chitinshield', 1.5], ['weaverglaive', 1.5], ['chitinmaul', 1.5], ['silkbow', 1.0], ['poultice', 3], ['herbs', 3], ['bandage', 3], ['whetstone', 2.5], ['ring_widow', 0.9], ['neck_gossamer', 0.85]], drops: [0.92, 3], corpse: 'Silk-draped knight' },
  // Town & city forge guardian: slightly tougher than kettle-hat guards, wielding a Blacksmith's Hammer
  blacksmith: { name: 'Fallen Blacksmith', hp: 145, poise: 44, dmg: 22, walk: 0.85, run: 3.85, armor: 0.25, bleed: 0.22, infect: 0.06, sc: [1.06, 1.12], rad: 0.40, reach: 1.95, ai: 'brute', heavyArms: true,
    arms: ['smithhammer'], atk: ['slash1', 'slash2', 'heavy'],
    loot: [['whetstone', 4], ['oil', 2.5], ['ale', 3], ['firewood', 2], ['bandage', 2.5], ['jerkin', 1.5], ['boots', 1.5], ['torch', 2], ['hatchet', 1]], drops: [0.85, 2], corpse: 'Fallen blacksmith' },
  // Progression Boss #3: The Lord Marshal (Castle Dungeon Level 3) — Artorias-style greatsword duelist
  marshal: { name: 'The Lord Marshal', hp: 1850, poise: 185, dmg: 44, walk: 1.95, run: 4.35, armor: 0.44, bleed: 0.35, infect: 0, fire: 28, sc: [1.34, 1.40], rad: 0.62, reach: 3.35, ai: 'marshal', elite: true, heavyArms: true, shield: 0, blockCh: 0,
    arms: ['marshalblade'],
    trophy: { weapon: ['sovereignsword'], jewel: ['ring_strength', 'ring_haste', 'ring_keen', 'neck_bastion', 'neck_vamp'] },
    loot: [['heavyplate', 2], ['heavygreaves', 2], ['sabatons', 2], ['sallet', 2], ['bascinet', 2], ['herbs', 4], ['bandage', 4], ['wine', 3], ['whetstone', 3]], drops: [1, 4], corpse: 'Remains of the Lord Marshal' },
};
// the newer arms in the hands of the living foes (two-handers get both hands and their own movesets)
TYPES.goblin.arms.push('cleaver', 'messer', 'quarterstaff');
TYPES.skeleton.arms.push('halberd', 'glaive', 'morningstar', 'flail', 'estoc', 'poleaxe', 'messer', 'zweihander');
TYPES.dwarf.arms.push('daneaxe', 'warpick', 'poleaxe', 'morningstar');
const RAGS = [[0.45, 0.4, 0.33], [0.36, 0.32, 0.28], [0.5, 0.42, 0.3], [0.3, 0.33, 0.28], [0.42, 0.25, 0.2], [0.55, 0.52, 0.45]];
const LINEN = [[0.78, 0.74, 0.62], [0.72, 0.7, 0.62], [0.82, 0.78, 0.68]];
const DYES = [[0.48, 0.09, 0.08], [0.13, 0.17, 0.42], [0.15, 0.32, 0.16], [0.36, 0.13, 0.36], [0.58, 0.44, 0.13], [0.1, 0.1, 0.12]];
const HERALD = [[[0.6, 0.1, 0.08], [0.85, 0.7, 0.2]], [[0.12, 0.2, 0.5], [0.85, 0.82, 0.75]], [[0.85, 0.82, 0.75], [0.6, 0.1, 0.08]], [[0.15, 0.35, 0.15], [0.85, 0.7, 0.2]], [[0.1, 0.1, 0.12], [0.8, 0.78, 0.72]]];
const ROT = [[0.52, 0.58, 0.48], [0.6, 0.6, 0.5], [0.5, 0.55, 0.58], [0.58, 0.5, 0.5], [0.46, 0.52, 0.42], [0.55, 0.53, 0.47]];
const GREY = [[0.62, 0.6, 0.58], [0.75, 0.74, 0.72], [0.52, 0.5, 0.48]];
const HAIRZ = [[0.15, 0.12, 0.1], [0.4, 0.25, 0.14], [0.3, 0.2, 0.12], [0.5, 0.28, 0.14], [0.62, 0.5, 0.3], [0.08, 0.07, 0.06]];
const FHAIR = ['long', 'braid', 'bun', 'ponytail', 'bob', 'flowing', 'curly'], MHAIR = ['short', 'crop', 'wild', 'curly', 'short', 'crop', 'bald'];
// who they were: weighted classes per zombie type
export const ZCLASS = { peasant: [['farmer', 3], ['goodwife', 2.6], ['townsman', 3], ['elder', 1.3], ['noble', 0.8]], monk: [['monk', 3], ['priest', 1.2]], guard: [['soldier', 1]] };
const wpick = (L, r) => { let t = 0; for (const [, w] of L) t += w; let k = r() * t; for (const [v, w] of L) { k -= w; if (k <= 0) return v; } return L[0][0]; };
const pickr = (A, r) => A[Math.floor(r() * A.length) % A.length];
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
export const NAMES = { farmer: 'Dead farmer', goodwife: 'Dead goodwife', townsman: 'Corpse', elder: 'Dead elder', noble: 'Fallen noble', monk: 'Fallen brother', priest: 'Fallen priest', soldier: 'Fallen watchman' };
// a body, a haircut and the clothes they died in
export function zombieDress(type, r, forceCls = null) {
  if (type === 'boss') return { cls: 'boss', look: { sex: 'm', build: 'stout', hair: 'crop', beard: 'none' }, wear: { body: { t: 'brigandine' }, legs: { t: 'mailchausses' }, feet: { t: 'boots' }, head: { t: 'greathelm' } }, c: { body: [0.4, 0.1, 0.08] }, sc: 1.38 };
  if (type === 'dreadknight') {
    const T = TYPES.dreadknight, pl = [0.24, 0.25, 0.29];
    const helms = ['greathelm', 'bascinet', 'sallet', 'barbute'].filter((k) => ITEMS[k]);
    const bodies = ['brigandine', 'lightplate', 'heavyplate'].filter((k) => ITEMS[k]);
    const helm = helms.length ? pickr(helms, r) : 'greathelm';
    const body = bodies.length ? pickr(bodies, r) : 'brigandine';
    const legs = body === 'heavyplate' && ITEMS.heavygreaves ? 'heavygreaves' : body === 'lightplate' && ITEMS.lightgreaves ? 'lightgreaves' : 'mailchausses';
    const feet = (body === 'heavyplate' || body === 'lightplate') && ITEMS.sabatons ? 'sabatons' : 'boots';
    return {
      cls: 'dreadknight', look: { sex: 'm', build: 'stout', hair: 'crop', beard: 'none' },
      wear: { body: { t: body }, legs: { t: legs }, feet: { t: feet }, over: { t: 'tabard' }, cloak: { t: 'oilcloak' }, head: { t: helm } },
      c: { skin: [0.36, 0.38, 0.34], hair: [0.08, 0.08, 0.09], body: [0.2, 0.11, 0.11], arms: pl, fore: pl, legs: pl, legs2: pl, feet: [0.14, 0.11, 0.1], metal: pl, brass: [0.55, 0.44, 0.24], hood: [0.36, 0.07, 0.08], trim: [0.48, 0.38, 0.22], cloak: [0.13, 0.11, 0.12], cloak2: [0.24, 0.08, 0.08], eye: [1, 0.82, 0.35], eyewhite: [0.55, 0.45, 0.25] },
      sc: lerp(T.sc[0], T.sc[1], r()),
    };
  }
  if (type === 'plagueknight') {
    const T = TYPES.plagueknight, robe = pickr([[0.13, 0.16, 0.12], [0.16, 0.15, 0.12], [0.11, 0.14, 0.13]], r);
    return {
      cls: 'plagueknight', look: { sex: 'm', build: 'stout', hair: 'bald', beard: 'none' },
      wear: { body: { t: r() < 0.55 ? 'robe' : 'gambeson' }, legs: { t: 'chausses' }, feet: { t: 'boots' }, cloak: { t: 'hoodedcloak' }, head: { t: 'hood' } },
      c: { skin: [0.36, 0.44, 0.33], hair: [0.1, 0.1, 0.09], body: robe, arms: robe, fore: [0.17, 0.16, 0.13], legs: [0.13, 0.14, 0.11], legs2: [0.13, 0.14, 0.11], feet: [0.13, 0.11, 0.09], hood: [0.12, 0.15, 0.11], trim: [0.24, 0.3, 0.18], rope: [0.4, 0.35, 0.24], cloak: [0.11, 0.14, 0.1], cloak2: [0.19, 0.24, 0.14], eye: [0.55, 0.9, 0.38], eyewhite: [0.45, 0.72, 0.32] },
      sc: lerp(T.sc[0], T.sc[1], r()),
    };
  }
  if (type === 'castellan') {
    const T = TYPES.castellan, pl = [0.22, 0.21, 0.24];
    return {
      cls: 'castellan', look: { sex: 'm', build: 'stout', hair: 'crop', beard: 'none' },
      wear: { body: { t: 'brigandine' }, legs: { t: 'mailchausses' }, feet: { t: 'boots' }, over: { t: 'tabard' }, cloak: { t: 'oilcloak' }, head: { t: 'greathelm' } },
      c: { skin: [0.34, 0.35, 0.33], hair: [0.08, 0.08, 0.08], body: [0.26, 0.09, 0.08], arms: pl, fore: pl, legs: pl, legs2: pl, feet: [0.14, 0.11, 0.1], hood: [0.48, 0.1, 0.09], trim: [0.76, 0.6, 0.24], cloak: [0.15, 0.09, 0.1], cloak2: [0.42, 0.12, 0.1], eye: [1, 0.88, 0.38], eyewhite: [0.68, 0.56, 0.26] },
      sc: lerp(T.sc[0], T.sc[1], r()),
    };
  }
  if (type === 'jailer') {
    const T = TYPES.jailer, pl = [0.18, 0.18, 0.2];
    return {
      cls: 'jailer', look: { sex: 'm', build: 'stout', hair: 'bald', beard: 'none' },
      wear: { body: { t: 'brigandine' }, legs: { t: 'mailchausses' }, feet: { t: 'boots' }, cloak: { t: 'hoodedcloak' }, head: { t: 'hood' } },
      c: { skin: [0.34, 0.32, 0.32], hair: [0.08, 0.08, 0.08], body: [0.18, 0.14, 0.14], arms: pl, fore: pl, legs: pl, legs2: pl, feet: [0.12, 0.1, 0.09], hood: [0.16, 0.08, 0.08], trim: [0.42, 0.18, 0.14], rope: [0.32, 0.26, 0.2], cloak: [0.13, 0.09, 0.09], cloak2: [0.28, 0.08, 0.08], eye: [1.0, 0.3, 0.22], eyewhite: [0.75, 0.22, 0.18] },
      sc: lerp(T.sc[0], T.sc[1], r()),
    };
  }
  if (type === 'miner') {
    const T = TYPES.miner;
    const top = pickr([[0.22, 0.21, 0.19], [0.26, 0.23, 0.2], [0.19, 0.2, 0.18]], r);
    const sk = pickr([[0.42, 0.43, 0.4], [0.38, 0.4, 0.37], [0.45, 0.44, 0.41]], r);
    const legs = pickr([[0.2, 0.18, 0.16], [0.24, 0.2, 0.16]], r);
    return {
      cls: 'miner', look: { sex: 'm', build: r() < 0.55 ? 'stout' : 'average', hair: pickr(MHAIR, r), beard: pickr(['short', 'full', 'stubble', 'none'], r) },
      wear: { body: { t: r() < 0.55 ? 'gambeson' : 'tunic' }, over: { t: 'apron' }, legs: { t: 'chausses' }, feet: { t: 'boots' }, head: { t: 'leathercap' } },
      c: { skin: sk, hair: pickr([[0.12, 0.11, 0.1], [0.22, 0.18, 0.15], [0.3, 0.28, 0.26]], r), body: top, arms: top, fore: sk, legs, legs2: legs, feet: [0.15, 0.12, 0.1], hood: [0.2, 0.16, 0.12], rope: [0.18, 0.14, 0.1], leather: [0.18, 0.14, 0.1], mouth: [0.26, 0.12, 0.1], eye: [0.82, 0.74, 0.52], eyewhite: [0.64, 0.58, 0.4] },
      sc: lerp(T.sc[0], T.sc[1], r()),
    };
  }
  if (type === 'foreman') {
    const T = TYPES.foreman, ir = [0.2, 0.2, 0.22];
    return {
      cls: 'foreman', look: { sex: 'm', build: 'stout', hair: 'crop', beard: 'full' },
      wear: { body: { t: 'brigandine' }, legs: { t: 'mailchausses' }, feet: { t: 'boots' }, over: { t: 'apron' }, head: { t: 'kettlehat' } },
      c: { skin: [0.28, 0.27, 0.26], hair: [0.1, 0.09, 0.09], body: [0.15, 0.14, 0.14], arms: ir, fore: ir, legs: ir, legs2: ir, feet: [0.12, 0.1, 0.09], metal: [0.28, 0.27, 0.28], leather: [0.16, 0.12, 0.09], rope: [0.16, 0.12, 0.09], brass: [0.76, 0.5, 0.2], eye: [1.0, 0.55, 0.16], eyewhite: [0.82, 0.4, 0.12] },
      sc: lerp(T.sc[0], T.sc[1], r()),
    };
  }
  if (type === 'silkhusk') {
    const T = TYPES.silkhusk, top = pickr([[0.22, 0.24, 0.19], [0.26, 0.23, 0.19], [0.20, 0.22, 0.20]], r), silk = [0.76, 0.75, 0.69];
    return {
      cls: 'silkhusk', look: { sex: r() < 0.35 ? 'f' : 'm', build: 'average', hair: pickr(MHAIR, r), beard: pickr(['short', 'stubble', 'none'], r) },
      wear: { body: { t: r() < 0.55 ? 'jerkin' : 'gambeson' }, legs: { t: 'chausses' }, feet: { t: 'boots' }, cloak: { t: 'silkcloak' }, head: { t: 'hood' } },
      c: { skin: [0.58, 0.62, 0.54], hair: [0.24, 0.22, 0.19], body: top, arms: top, fore: [0.46, 0.48, 0.42], legs: [0.22, 0.20, 0.17], legs2: [0.22, 0.20, 0.17], feet: [0.16, 0.14, 0.12], hood: silk, cloak: silk, cloak2: [0.30, 0.28, 0.24], eye: [0.64, 0.96, 0.34], eyewhite: [0.48, 0.74, 0.28] },
      sc: lerp(T.sc[0], T.sc[1], r()),
    };
  }
  if (type === 'silkknight') {
    const T = TYPES.silkknight, ch = [0.24, 0.21, 0.18], silk = [0.78, 0.76, 0.70];
    return {
      cls: 'silkknight', look: { sex: 'm', build: 'stout', hair: 'crop', beard: 'none' },
      wear: { body: { t: ITEMS.chitinplate ? 'chitinplate' : 'brigandine' }, legs: { t: ITEMS.chitingreaves ? 'chitingreaves' : 'mailchausses' }, feet: { t: ITEMS.chitinboots ? 'chitinboots' : 'boots' }, cloak: { t: 'silkcloak' }, head: { t: ITEMS.chitinhelm ? 'chitinhelm' : 'barbute' } },
      c: { skin: [0.48, 0.52, 0.44], hair: [0.10, 0.10, 0.10], body: ch, arms: ch, fore: ch, legs: ch, legs2: ch, feet: [0.18, 0.16, 0.14], metal: [0.36, 0.32, 0.26], cloak: silk, cloak2: ch, eye: [0.64, 0.96, 0.34], eyewhite: [0.52, 0.80, 0.28] },
      sc: lerp(T.sc[0], T.sc[1], r()),
    };
  }
  if (type === 'blacksmith') {
    const T = TYPES.blacksmith, top = pickr([[0.22, 0.18, 0.15], [0.28, 0.22, 0.17], [0.19, 0.17, 0.16]], r);
    const sk = pickr([[0.40, 0.38, 0.35], [0.36, 0.35, 0.33], [0.44, 0.40, 0.36]], r);
    const apron = [0.16, 0.11, 0.08];
    return {
      cls: 'blacksmith', look: { sex: 'm', build: 'stout', hair: r() < 0.4 ? 'bald' : 'crop', beard: pickr(['full', 'short'], r) },
      wear: { body: { t: r() < 0.5 ? 'jerkin' : 'tunic' }, over: { t: 'apron' }, legs: { t: 'chausses' }, feet: { t: 'boots' } },
      c: { skin: sk, hair: pickr([[0.10, 0.09, 0.09], [0.20, 0.16, 0.13], [0.28, 0.26, 0.24]], r), body: top, arms: top, fore: sk, legs: [0.18, 0.16, 0.14], legs2: [0.18, 0.16, 0.14], feet: [0.13, 0.10, 0.08], hood: apron, leather: apron, rope: [0.24, 0.18, 0.13], mouth: [0.26, 0.12, 0.10], eye: [0.95, 0.62, 0.24], eyewhite: [0.68, 0.45, 0.22] },
      sc: lerp(T.sc[0], T.sc[1], r()),
    };
  }
  if (type === 'marshal') {
    const T = TYPES.marshal, pl = [0.16, 0.16, 0.19], gold = [0.88, 0.72, 0.28];
    return {
      cls: 'marshal', look: { sex: 'm', build: 'stout', hair: 'crop', beard: 'none' },
      wear: { body: { t: ITEMS.heavyplate ? 'heavyplate' : 'brigandine' }, legs: { t: ITEMS.heavygreaves ? 'heavygreaves' : 'mailchausses' }, feet: { t: ITEMS.sabatons ? 'sabatons' : 'boots' }, over: { t: 'tabard' }, cloak: { t: 'oilcloak' }, head: { t: ITEMS.marshalhelm ? 'marshalhelm' : 'greathelm' } },
      c: { skin: [0.3, 0.31, 0.3], hair: [0.08, 0.08, 0.08], body: pl, arms: pl, fore: pl, legs: pl, legs2: pl, feet: [0.14, 0.14, 0.16], metal: pl, brass: gold, hood: [0.5, 0.08, 0.08], trim: gold, cloak: [0.26, 0.05, 0.06], cloak2: [0.58, 0.12, 0.09], leather: [0.14, 0.1, 0.09], eye: [1, 0.85, 0.34], eyewhite: [0.95, 0.78, 0.3] },
      sc: lerp(T.sc[0], T.sc[1], r()),
    };
  }
  const cls = forceCls || wpick(ZCLASS[type] || ZCLASS.peasant, r);
  const build = pickr(['slim', 'average', 'average', 'stout'], r), sk = pickr(ROT, r).map((v) => v + (r() - 0.5) * 0.05);
  let f = false, look, wear = {}, c = {}, hc = pickr(HAIRZ, r);
  const beard = () => pickr(BEARDS, r);
  switch (cls) {
    case 'farmer': {
      f = r() < 0.2; const tun = pickr(RAGS, r);
      look = { sex: f ? 'f' : 'm', build, hair: f ? pickr(FHAIR, r) : pickr(MHAIR, r), beard: beard() };
      wear = { body: { t: r() < 0.5 ? 'ragtunic' : 'tunic' }, head: r() < 0.45 ? { t: 'straw' } : null, over: r() < 0.18 ? { t: 'apron' } : null, feet: r() < 0.35 ? { t: 'boots' } : null };
      c = { body: tun, arms: r() < 0.6 ? tun : sk, legs: pickr(RAGS, r), rope: pickr(LINEN, r), hood: [0.78, 0.66, 0.38] };
      break;
    }
    case 'goodwife': {
      f = true; const dress = r() < 0.5 ? pickr(RAGS, r) : shade(pickr(DYES, r), 0.75 + r() * 0.2);
      look = { sex: 'f', build, hair: pickr(FHAIR, r), beard: 'none' };
      wear = { body: { t: r() < 0.6 ? 'robe' : 'tunic' }, over: r() < 0.45 ? { t: 'apron' } : null, head: r() < 0.4 ? { t: 'wimple' } : null, feet: r() < 0.3 ? { t: 'boots' } : null };
      c = { body: dress, arms: dress, fore: r() < 0.5 ? dress : sk, legs: dress, rope: pickr(LINEN, r), hood: pickr(LINEN, r) };
      break;
    }
    case 'elder': {
      f = r() < 0.4; hc = pickr(GREY, r); const tun = pickr(RAGS, r);
      look = { sex: f ? 'f' : 'm', build: r() < 0.5 ? 'slim' : build, age: 'old', hair: f ? pickr(['long', 'bun', 'braid'], r) : pickr(['short', 'wild', 'bald', 'tonsure', 'crop'], r), beard: pickr(['full', 'forked', 'short', 'moustache', 'stubble'], r) };
      wear = { body: { t: r() < 0.45 ? 'robe' : 'tunic' }, cloak: r() < 0.35 ? { t: r() < 0.6 ? 'woolcloak' : 'hoodedcloak' } : null, head: f && r() < 0.45 ? { t: 'wimple' } : null };
      c = { body: tun, arms: tun, fore: sk, legs: pickr(RAGS, r), trim: shade(pickr(RAGS, r), 0.7), hood: pickr(LINEN, r) };
      break;
    }
    case 'noble': {
      f = r() < 0.35; const rich = pickr(DYES, r), rich2 = pickr(DYES, r);
      look = { sex: f ? 'f' : 'm', build: r() < 0.4 ? 'stout' : build, hair: f ? pickr(['flowing', 'braid', 'bun', 'long'], r) : pickr(['bob', 'short', 'curly', 'flowing'], r), beard: pickr(['none', 'goatee', 'short', 'moustache', 'forked'], r) };
      wear = { body: { t: f ? 'robe' : 'tunic' }, over: !f && r() < 0.6 ? { t: 'surcoat' } : null, cloak: r() < 0.5 ? { t: pickr(['noblecloak', 'noblecloak', 'furcloak', 'woolcloak'], r) } : null, head: f ? (r() < 0.5 ? { t: 'wimple' } : null) : (r() < 0.5 ? { t: 'beret' } : null), feet: { t: r() < 0.5 ? 'ridingboots' : 'boots' } };
      c = { body: rich, arms: rich, fore: rich, legs: rich2, legs2: rich2, hood: f ? pickr(LINEN, r) : rich2, trim: shade(pickr(DYES, r), 0.8), brass: [0.85, 0.68, 0.3] };
      if (wear.head?.t === 'beret') c.hood = shade(pickr(DYES, r), 0.7);
      break;
    }
    case 'monk': {
      const robe = pickr([[0.28, 0.22, 0.17], [0.34, 0.33, 0.31], [0.12, 0.11, 0.1], [0.78, 0.76, 0.7]], r);
      look = { sex: 'm', build, hair: r() < 0.72 ? 'tonsure' : 'bald', beard: pickr(['none', 'none', 'stubble', 'full'], r) };
      wear = { body: { t: 'robe' }, cloak: r() < 0.25 ? { t: 'hoodedcloak' } : null, head: r() < 0.2 ? { t: 'hood' } : null };
      c = { body: robe, arms: robe, fore: robe, legs: robe, legs2: robe, trim: [0.12, 0.11, 0.1], hood: robe, rope: [0.75, 0.7, 0.58] };
      break;
    }
    case 'priest': {
      const robe = r() < 0.5 ? [0.1, 0.09, 0.09] : [0.8, 0.78, 0.72];
      look = { sex: 'm', build, age: r() < 0.4 ? 'old' : undefined, hair: pickr(['tonsure', 'short', 'bald', 'crop'], r), beard: pickr(['none', 'short', 'full'], r) };
      if (look.age) hc = pickr(GREY, r);
      wear = { body: { t: 'robe' }, over: { t: 'tabard' } };
      c = { body: robe, arms: robe, fore: robe, legs: robe, legs2: robe, hood: pickr([[0.38, 0.12, 0.42], [0.82, 0.8, 0.74], [0.5, 0.08, 0.08]], r), rope: [0.8, 0.72, 0.4] };
      break;
    }
    case 'soldier': {
      const [a, b] = pickr(HERALD, r);
      look = { sex: 'm', build: r() < 0.5 ? 'stout' : 'average', hair: pickr(MHAIR, r), beard: beard() };
      wear = { body: { t: 'gambeson' }, over: r() < 0.65 ? { t: 'tabard' } : null, cloak: r() < 0.15 ? { t: r() < 0.6 ? 'woolcloak' : 'oilcloak' } : null, legs: r() < 0.4 ? { t: 'chausses' } : null, feet: r() < 0.7 ? { t: 'boots' } : null, head: { t: 'kettlehat' } };
      c = { body: [0.58, 0.52, 0.38], arms: [0.58, 0.52, 0.38], legs: [0.35, 0.3, 0.26], legs2: [0.35, 0.3, 0.26], feet: [0.25, 0.18, 0.12], hood: a, trim: b };
      break;
    }
    default: {
      f = r() < 0.38; const rag = pickr(RAGS, r);
      look = { sex: f ? 'f' : 'm', build, hair: f ? pickr(FHAIR, r) : pickr(['short', 'crop', 'wild', 'curly', 'bald', 'tonsure', 'bob', 'flowing', 'ponytail'], r), beard: beard() };
      wear = { body: r() < 0.55 ? { t: r() < 0.5 ? 'ragtunic' : 'tunic' } : null, feet: r() < 0.25 ? { t: 'boots' } : null, over: r() < 0.1 ? { t: 'apron' } : null };
      c = { body: rag, arms: r() < 0.5 ? rag : sk, legs: pickr(RAGS, r), rope: pickr(LINEN, r) };
    }
  }
  if (look.age === undefined) delete look.age;
  for (const k in wear) if (!wear[k]) delete wear[k];
  c = { skin: sk, hair: hc, fore: sk, feet: sk, mouth: [0.3, 0.12, 0.1], eye: [0.78, 0.76, 0.6], eyewhite: [0.72, 0.68, 0.48], ...c };
  if (!c.legs2) c.legs2 = r() < 0.3 ? [0.32, 0.08, 0.06] : c.legs;
  // dark leathers, which stand out from the dirt (the welt and cuff are paler: rig.js paint)
  if (wear.feet) c.feet = pickr([[0.28, 0.18, 0.11], [0.22, 0.14, 0.09], [0.3, 0.16, 0.09], [0.13, 0.11, 0.1]], r);
  // a cloak in its own colours, a little faded (what drops from the body is that cloak)
  if (wear.cloak) { const d = ITEMS[wear.cloak.t], k = 0.82 + r() * 0.18; c.cloak = shade(d.col, k); c.cloak2 = shade(d.col2, k); }
  const sc = (0.93 + r() * 0.14) * (look.sex === 'f' ? 0.96 : 1) * (look.age === 'old' ? 0.97 : 1);
  return { cls, look, wear, c, sc };
}
// foes: their colours, variants and kit
export const FCOL = {
  goblin: (r) => { const sk = pickr([[0.42, 0.52, 0.26], [0.5, 0.56, 0.3], [0.36, 0.46, 0.3], [0.55, 0.5, 0.3], [0.45, 0.42, 0.28]], r); return { skin: sk, fore: sk, legs: pickr([[0.35, 0.27, 0.18], [0.28, 0.24, 0.2], [0.42, 0.32, 0.2]], r), leather: [0.22, 0.15, 0.09], eyewhite: pickr([[0.95, 0.8, 0.2], [0.95, 0.5, 0.12], [0.85, 0.9, 0.3]], r), mouth: [0.28, 0.16, 0.14] }; },
  skeleton: (r) => { const b = pickr([[0.82, 0.78, 0.66], [0.78, 0.71, 0.55], [0.74, 0.73, 0.68], [0.68, 0.62, 0.5]], r); return { skin: b, fore: b, feet: b, eyewhite: shade(b, 0.85) }; },
  dwarf: (r) => { const hair = pickr([[0.55, 0.25, 0.1], [0.3, 0.2, 0.12], [0.12, 0.1, 0.09], [0.62, 0.6, 0.56], [0.7, 0.5, 0.25]], r), tun = pickr([[0.35, 0.3, 0.45], [0.4, 0.15, 0.12], [0.2, 0.32, 0.22], [0.45, 0.38, 0.25]], r), tr = pickr([[0.38, 0.3, 0.2], [0.3, 0.28, 0.26]], r);
    return { skin: pickr([[0.85, 0.62, 0.5], [0.78, 0.55, 0.42], [0.7, 0.5, 0.38]], r), hair, brow: shade(hair, 0.9), body: tun, arms: tun, fore: tun, legs: tr, legs2: tr, feet: [0.3, 0.2, 0.12], leather: [0.3, 0.2, 0.12], eye: pickr([[0.3, 0.5, 0.6], [0.35, 0.22, 0.1], [0.4, 0.45, 0.3]], r), metal: [0.6, 0.6, 0.62], brass: [0.75, 0.6, 0.28] }; },
  imp: (r) => { const sk = pickr([[0.6, 0.2, 0.15], [0.42, 0.13, 0.2], [0.5, 0.48, 0.46], [0.55, 0.3, 0.12]], r); return { skin: sk, fore: sk, leather: [0.12, 0.08, 0.07], arms: shade(sk, 0.55), feet: [0.12, 0.08, 0.07], eyewhite: [1.6, 1.0, 0.2], mouth: [0.25, 0.06, 0.05] }; },
  demon: (r) => { const sk = pickr([[0.45, 0.12, 0.1], [0.22, 0.13, 0.13], [0.35, 0.1, 0.18]], r); return { skin: sk, fore: sk, leather: [0.1, 0.08, 0.07], arms: shade(sk, 0.5), legs: [0.14, 0.1, 0.08], legs2: [0.2, 0.09, 0.07], feet: [0.08, 0.07, 0.06], eyewhite: [2.4, 1.2, 0.25], brass: [0.85, 0.8, 0.68], mouth: [0.2, 0.05, 0.04] }; },
  ogre: (r) => ({ skin: pickr([[0.45, 0.47, 0.31], [0.5, 0.41, 0.29], [0.42, 0.44, 0.35]], r), legs: [0.38, 0.3, 0.2], leather: [0.25, 0.17, 0.1], brass: [0.85, 0.82, 0.7], eyewhite: [0.85, 0.8, 0.6], eye: [0.4, 0.25, 0.1], mouth: [0.35, 0.25, 0.22] }),
  troll: (r) => ({ skin: pickr([[0.42, 0.5, 0.46], [0.4, 0.48, 0.34], [0.5, 0.5, 0.52]], r), legs: [0.25, 0.28, 0.2], leather: [0.2, 0.2, 0.14], brass: [0.8, 0.78, 0.66], eyewhite: [0.95, 0.85, 0.3], eye: [0.75, 0.5, 0.1], mouth: [0.25, 0.2, 0.2] }),
  cryptreaver: (r) => { const b = pickr([[0.32, 0.3, 0.35], [0.27, 0.26, 0.31], [0.36, 0.31, 0.36]], r); return { skin: b, fore: b, feet: b, eyewhite: [0.7, 0.42, 1.0] }; },
  berserker: (r) => {
    const hair = pickr([[0.65, 0.22, 0.08], [0.16, 0.14, 0.15], [0.58, 0.56, 0.54]], r);
    const tun = pickr([[0.22, 0.18, 0.2], [0.34, 0.11, 0.09], [0.18, 0.19, 0.22]], r);
    return { skin: pickr([[0.76, 0.54, 0.44], [0.68, 0.48, 0.38]], r), hair, brow: shade(hair, 0.9), body: tun, arms: [0.28, 0.29, 0.32], fore: [0.24, 0.25, 0.28], legs: [0.22, 0.22, 0.24], legs2: [0.22, 0.22, 0.24], feet: [0.18, 0.14, 0.12], leather: [0.2, 0.14, 0.1], eye: [1.0, 0.58, 0.18], eyewhite: [1.0, 0.65, 0.2], metal: [0.32, 0.33, 0.37], brass: [0.78, 0.52, 0.2] };
  },
  ashfiend: (r) => {
    const sk = pickr([[0.13, 0.11, 0.12], [0.16, 0.12, 0.11], [0.11, 0.1, 0.12]], r);
    return { skin: sk, fore: [0.32, 0.11, 0.05], leather: [0.08, 0.07, 0.07], arms: [0.22, 0.09, 0.06], legs: [0.1, 0.08, 0.08], legs2: [0.28, 0.09, 0.04], feet: [0.07, 0.06, 0.06], eyewhite: [2.5, 0.85, 0.18], brass: [0.95, 0.45, 0.12], mouth: [0.45, 0.12, 0.04] };
  },
  cavetroll: (r) => ({ skin: pickr([[0.48, 0.52, 0.56], [0.42, 0.46, 0.52], [0.52, 0.54, 0.55]], r), legs: [0.22, 0.24, 0.27], leather: [0.18, 0.18, 0.2], brass: [0.75, 0.82, 0.85], eyewhite: [0.45, 0.95, 1.15], eye: [0.35, 0.88, 1.0], mouth: [0.22, 0.2, 0.24] }),
  barrowlord: (r) => { const b = pickr([[0.22, 0.21, 0.27], [0.26, 0.24, 0.31]], r); return { skin: b, fore: b, feet: b, eyewhite: [0.62, 0.45, 1.2] }; },
  skelminer: (r) => { const b = pickr([[0.56, 0.52, 0.45], [0.5, 0.46, 0.41], [0.6, 0.55, 0.47]], r); return { skin: b, fore: b, feet: b, eyewhite: [1.0, 0.72, 0.28] }; },
};
let zid = 0;
const IXS = 6, IXC = 9, IXH = 12; // pose channels (spine, chest, head) in rig.js order
const GLOW_MATS = new Map();
const glowMat = (c) => {
  let m = GLOW_MATS.get(c);
  if (!m) {
    m = new THREE.SpriteMaterial({ map: TEX.glow, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    GLOW_MATS.set(c, m);
  }
  return m;
};
const fxGlowMat = (c) => new THREE.SpriteMaterial({ map: TEX.glow, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
function spawnBossId(s) {
  if (!s || (!s.boss && !s.bossId)) return null;
  if (s.bossId) return s.bossId;
  if (s.caveId) return 'mb:cave:' + s.caveId;
  if (s.zone === 'basement_boss') return 'mb:watch:' + Math.round(s.x) + ',' + Math.round(s.z);
  if (s.zone === 'mine_foreman') return 'mb:foreman:' + Math.round(s.x) + ',' + Math.round(s.z);
  if (s.zone === 'castle_marshal') return 'mb:marshal:' + Math.round(s.x) + ',' + Math.round(s.z);
  return 'mb:' + (s.zone || 'boss') + ':' + Math.round(s.x) + ',' + Math.round(s.z);
}
export class Zombie {
  constructor(type, x, z, spawn) {
    const T = TYPES[type]; this.type = type; this.T = T; this.id = zid++;
    const r = rng(spawn?.seed !== undefined ? spawn.seed : Math.floor(Math.random() * 1e9)); this.r = r;
    // a spawn underground (a cave) gives its own height, so the body starts on the cave's floor, not the land above
    this.pos = new THREE.Vector3(x, 0, z); this.y = spawn?.y !== undefined ? groundH(x, z, spawn.y) : groundH(x, z); this.yaw = r() * 6.28; this.vel = { x: 0, z: 0 };
    this.hp = this.maxHp = T.hp; this.poiseAcc = 0; this.poiseT = 0; this.rad = type === 'boss' ? 0.75 : T.rad || 0.36;
    this.state = 'idle'; this.stT = 0; this.alert = false; this.aware = 0; this.think = r() * 0.3; this.cd = 0;
    this.spawn = spawn; this.home = { x, z }; this.goal = null; this.lastSeen = null; this.lostT = 0;
    this.phase = r() * 6; this.limp = r() < 0.4 ? 0.5 + r() * 0.5 : 0; this.tilt = r() < 0.5 ? -1 : 1;
    this.groanT = 3 + r() * 12; this.dead = false; this.indoor = false; this.tv = { x: 0, z: 0 }; this.lo = {}; this.lodAcc = 0;
    this.foe = !!(T.kind || T.heavyArms);
    if (T.kind) {
      // a goblin, skeleton, dwarf, imp, demon or ogre: its own body and skeleton, the same animations
      const kind = FOE_KINDS().includes(T.kind) ? T.kind : null;
      this.kind = kind || 'human'; this.cls = type; this.name = T.name;
      const sc = lerp(T.sc[0], T.sc[1], r());
      this.rig = new Rig(kind ? sc : sc * (T.sc[0] < 0.8 ? 1.1 : 1), kind ? { kind } : { sex: 'm', build: 'stout', hair: 'wild', beard: 'full' });
      this.limp = 0; this.flank = (r() < 0.5 ? -1 : 1) * (0.7 + r() * 0.9); this.dart = r() * 6;
      if (T.elite) { this.limp = 0; this.rad = T.rad; }
      if (type === 'cavetroll') this.lockY = 2.0;
      if (T.regen) this.regenT = 0;
    } else {
      const D = zombieDress(type, r, spawn?.cls || null); this.cls = D.cls; this.dress = D;
      if (D.cls === 'elder') { this.slow = 0.78; this.hp = this.maxHp = Math.round(T.hp * 0.8); }
      this.rig = new Rig(D.sc, D.look, { eq: D.wear });
      if (T.heavyArms) {
        this.kind = 'human'; this.cls = type; this.name = T.name;
        this.limp = 0; this.flank = (r() < 0.5 ? -1 : 1) * (0.7 + r() * 0.9); this.dart = r() * 6;
      }
    }
    this.paint();
  }
  equipArms(r) {
    const T = this.T;
    if (T.arms) {
      const avail = T.arms.filter((k) => ITEMS[k]);
      const t = avail.length ? pickr(avail, r) : null;
      if (t) {
        const d = ITEMS[t]; this.rig.attach('main', seatHeld(heldMesh(t), t, this.rig), 'rHand'); this.weapon = t; this.wstyle = d.style; this.two = !!d.two;
        // a polearm reaches further than the claws it replaced
        if (d.reach > T.reach + 0.6) this.T = { ...T, reach: Math.min(T.reach + 0.9, d.reach * 0.85) };
      }
    }
    if (T.club) {
      const wt = (this.type === 'troll' || this.type === 'cavetroll') && ITEMS.trollclub ? 'trollclub' : 'club';
      const m = itemMesh(wt); m.scale.setScalar(wt === 'trollclub' ? (this.type === 'cavetroll' ? 1.18 : 1.15) : 1.45); this.rig.seat(m, 'r'); m.rotation.z = REST_ROLL; this.rig.attach('main', m, 'rHand'); this.weapon = wt;
    }
    if (T.bow) { const m = bowMesh(T.bow); this.rig.seat(m, 'l'); this.rig.attach('main', m, 'lHand'); this.bowM = m; this.weapon = T.bow; }
    const shCh = T.shield === true ? 1 : T.shield;
    if (shCh && !this.two && r() < shCh) {
      const st = this.type === 'dreadknight' || this.type === 'cryptreaver' ? (r() < 0.5 ? 'roundshield' : 'heater') : (r() < 0.5 ? 'buckler' : 'roundshield');
      this.rig.attach('off', seatShield(this.rig, itemMesh(st), st), 'lHand'); this.shield = true;
    }
  }
  paint() {
    const r = this.r, T = this.T, U2 = this.rig.mat.uniforms;
    if (T.kind) {
      const c = (FCOL[this.type] || FCOL[T.kind])(r); this.cols = c;
      U2.uBlood.value = T.bones ? 0 : T.elite ? 0.15 : T.strong ? 0.2 : r() * 0.35; U2.uSeed.value = r() * 10;
      this.rig.paint(c);
      this.equipArms(r);
      let hasGreathelm = false;
      if (this.type === 'barrowlord') {
        hasGreathelm = true;
        this.rig.attach('head', itemMesh('greathelm'), 'head');
      } else if (this.type === 'cryptreaver') {
        hasGreathelm = r() < 0.6;
        this.rig.attach('head', itemMesh(hasGreathelm ? 'greathelm' : 'kettlehat'), 'head');
      } else if (this.type === 'skelminer') {
        if (r() < 0.65) this.rig.attach('head', itemMesh('kettlehat'), 'head');
      } else if (T.bones && r() < 0.3) this.rig.attach('head', itemMesh('kettlehat'), 'head');
      // embers where the eyes were; fire behind a demon's
      const eye = this.type === 'barrowlord' ? 0x8a70ff : this.type === 'cryptreaver' ? 0xa466ff : this.type === 'skelminer' ? 0xffb84a : this.type === 'cavetroll' ? 0x66e8ff : T.bones ? 0x77c8ff : this.type === 'ashfiend' ? 0xff5518 : this.type === 'demon' ? 0xff7a20 : this.type === 'imp' ? 0xffa030 : this.type === 'berserker' ? 0xff9430 : 0;
      if (eye && TEX.glow) {
        const hb = this.rig.rest.head;
        const isDem = this.type === 'demon' || this.type === 'ashfiend';
        const isOg = this.type === 'cavetroll';
        const dy = this.type === 'berserker' ? 0.11 : isOg ? 0.14 : (T.bones ? 1.738 : isDem ? 1.81 : 1.47) - hb[1];
        const hz = (this.type === 'cryptreaver' || this.type === 'barrowlord') && hasGreathelm ? 0.13 : isOg ? 0.12 : T.bones ? 0.07 : isDem ? 0.1 : this.type === 'berserker' ? 0.095 : 0.1;
        const hx = T.bones ? 0.031 : isOg ? 0.044 : isDem ? 0.04 : this.type === 'berserker' ? 0.036 : 0.038;
        const sc = this.type === 'barrowlord' ? 0.105 : this.type === 'cryptreaver' || isOg ? 0.095 : T.bones || isDem ? 0.085 : 0.078;
        for (const s of [1, -1]) { const sp = new THREE.Sprite(glowMat(eye)); sp.scale.setScalar(sc); sp.position.set(s * hx, dy, hz); this.rig.B.head.add(sp); }
      }
      if (this.type === 'demon') this.light = addLight(this.pos.x, this.y + 2, this.pos.z, 0xff6a20, 7, 0.9, true);
      if (this.type === 'ashfiend') this.light = addLight(this.pos.x, this.y + 1.5, this.pos.z, 0xff5518, 5.5, 0.65, true);
      if (this.type === 'barrowlord') this.light = addLight(this.pos.x, this.y + 1.8, this.pos.z, 0x8a70ff, 6.5, 0.75, true);
      return;
    }
    const D = this.dress, c = { ...D.c };
    U2.uBlood.value = this.type === 'boss' ? 0.25 : T.heavyArms ? 0.28 : 0.4 + r() * 0.6; U2.uSeed.value = r() * 10;
    if (this.type === 'guard' || D.cls === 'soldier') { const h = itemMesh('kettlehat'); this.rig.attach('head', h, 'head'); }
    if (this.type === 'boss') {
      const pl = [0.36, 0.37, 0.4], tab = [0.4, 0.1, 0.08];
      Object.assign(c, { skin: [0.4, 0.42, 0.36], hair: [0.1, 0.1, 0.1], eye: [1, 0.85, 0.3], eyewhite: [0.5, 0.45, 0.3], body: tab, arms: pl, fore: pl, legs: pl, legs2: pl, feet: [0.2, 0.2, 0.22] });
      const h = itemMesh('greathelm'); this.rig.attach('head', h, 'head');
      const sw = seatHeld(itemMesh('wardblade'), 'wardblade', this.rig); this.rig.attach('main', sw, 'rHand');
    }
    if (T.heavyArms) {
      const ht = D.wear?.head?.t;
      if (ht && !HAT_PART[ht] && ITEMS[ht]) this.rig.attach('head', itemMesh(ht), 'head');
      this.equipArms(r);
      const eye = this.type === 'marshal' ? 0xffd858 : this.type === 'foreman' ? 0xff8828 : this.type === 'blacksmith' ? 0xff9438 : this.type === 'castellan' ? 0xffd455 : this.type === 'jailer' ? 0xff4433 : this.type === 'dreadknight' ? 0xffc860 : this.type === 'plagueknight' ? 0x88e060 : 0;
      if (eye && TEX.glow) {
        const hz = (this.type === 'marshal' || this.type === 'dreadknight' || this.type === 'castellan') ? 0.135 : 0.08;
        const sc = this.type === 'marshal' ? 0.102 : this.type === 'foreman' ? 0.098 : (this.type === 'castellan' || this.type === 'jailer') ? 0.088 : 0.075;
        for (const s of [1, -1]) { const sp = new THREE.Sprite(glowMat(eye)); sp.scale.setScalar(sc); sp.position.set(s * 0.032, 0.135, hz); this.rig.B.head.add(sp); }
      }
      if (this.type === 'foreman') this.light = addLight(this.pos.x, this.y + 1.6 * this.rig.scale, this.pos.z, 0xff9638, 7.5, 0.95, true);
      if (this.type === 'marshal') {
        this.light = addLight(this.pos.x, this.y + 1.6 * this.rig.scale, this.pos.z, 0xffb848, 8.0, 0.9, true);
        if (TEX.glow && this.rig.held.main) {
          const bg = new THREE.Sprite(glowMat(0xffd250));
          bg.scale.setScalar(0.32); bg.position.set(0, 0, 1.32);
          this.rig.held.main.add(bg);
          this.bladeGlow = bg;
        }
      }
    }
    this.cols = c; this.rig.paint(c);
  }
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.active = false;
    releaseBossBar(this);
    if (this.light) { const i = G.lights.indexOf(this.light); if (i >= 0) G.lights.splice(i, 1); this.light = null; }
    this.rig.dispose();
  }
  // ---------- damage ----------
  takeHit(dmg, poise, from, o = {}) {
    if (this.dead) return;
    const T = this.T, big = this.type === 'boss' || T.elite;
    dmg *= 1 - T.armor * (1 - (o.ap || 0));
    if (T.bones) { if (o.ranged) dmg *= 0.55; if (o.heavy) dmg *= 1.25; }
    // a raised shield turns what comes from the front
    const bc = T.blockCh ?? 0.65;
    if (this.shield && !o.over && this.state !== 'attack' && this.state !== 'stagger' && this.state !== 'hit' && Math.abs(wrapA(Math.atan2(from.x - this.pos.x, from.z - this.pos.z) - this.yaw)) < 1.0 && Math.random() < (o.heavy ? bc * 0.55 : bc)) {
      dmg *= 0.2; poise *= 0.6; sfx.clang(); this.blockT = 0.5;
    }
    if (T.regen) this.regenT = 0;
    this.hp -= dmg; G.spawnDmg && G.spawnDmg(this, dmg, { crit: o.back || o.head || o.crit, label: o.back ? 'Backstab' : o.head ? 'Headshot' : o.crit ? 'Crit' : '' });
    if (!T.bones) G.blood && G.blood(this.pos.x, this.y + 1.2 * this.rig.scale, this.pos.z, o.heavy ? 8 : 4); else sfx.thud(1);
    sfx.flesh(o.heavy);
    if (this.hp <= 0) { this.die(from); return; }
    if (!this.alert) this.becomeAlert(true, true);
    this.poiseAcc += poise; this.poiseT = 3;
    if (this.poiseAcc >= T.poise) { this.poiseAcc = 0; this.state = 'stagger'; this.stT = 0; this.stDur = big ? 1.6 : 1.1; this.knock(from, (o.heavy ? 1.2 : 0.7) / (big ? 2.5 : 1)); }
    else if (this.state !== 'stagger' && (this.state !== 'attack' || (this.type === 'peasant' && this.stT / this.atkDur < 0.45) || this.type === 'goblin' || this.type === 'imp')) { if (!big) { this.state = 'hit'; this.stT = 0; this.stDur = 0.38; this.knock(from, 0.35); } }
  }
  knock(from, amt) { const dx = this.pos.x - from.x, dz = this.pos.z - from.z, l = Math.hypot(dx, dz) || 1; this.vel.x += dx / l * amt * 5; this.vel.z += dz / l * amt * 5; }
  die(from) {
    this.dead = true; this.state = 'dead'; this.stT = 0; this.fwd = Math.random() < 0.4;
    if (P.lock === this) P.lock = null;
    sfx.zdie(this.pos);
    const bossId = spawnBossId(this.spawn);
    if (bossId) { markSlain(bossId); this.spawn.next = 1e12; }
    else if (this.spawn) this.spawn.next = G.t + (this.spawn.boss ? 1e12 : 300 + Math.random() * 200);
    if (this.type === 'boss') { this.alive = false; this.active = false; releaseBossBar(this); G.onBossDead && G.onBossDead(this); return; }
    const T = this.T, r = rng(this.id * 7919 + 13), luck = bonuses().lootLuck; const cont = { w: 5, h: T.elite ? 5 : 4, items: [] };
    if (this.foe) {
      releaseBossBar(this);
      if (T.elite) { this.active = false; sfx.victory && sfx.victory(); msg(T.name + ' is slain', '#e0c070'); G.showVictory?.(T.name, 900); G.clearBossMarker?.({ x: this.pos.x, z: this.pos.z, zone: this.spawn?.zone, type: this.type, caveId: this.spawn?.caveId }); }
      if (this.type === 'imp') burst(this.pos.x, this.y + 0.6 * this.rig.scale, this.pos.z, 1.1, 0xff8030);
      if (this.type === 'troll' && ITEMS.trollclub) { const tc = mkItem('trollclub', { cond: 55 + Math.floor(Math.random() * 35) }); if (!addTo(cont, tc)) cont.items.push(tc); }
      if (this.type === 'blacksmith' && ITEMS.smithhammer) { const sh = mkItem('smithhammer', { cond: 65 + Math.floor(r() * 30) }); if (!addTo(cont, sh)) cont.items.push(sh); }
      if (this.type === 'marshal') {
        if (ITEMS.sovereignsword) { const sw = mkItem('sovereignsword', { cond: 90 + Math.floor(r() * 11) }); if (!addTo(cont, sw)) cont.items.push(sw); }
        if (ITEMS.marshalhelm) { const mh = mkItem('marshalhelm', { cond: 90 + Math.floor(r() * 11) }); if (!addTo(cont, mh)) cont.items.push(mh); }
        if (ITEMS.kingkey) { const kk = mkItem('kingkey', { cond: 100 }); if (!addTo(cont, kk)) cont.items.push(kk); }
      }
      if (T.trophy) {
        if (this.type !== 'marshal') {
          const wList = (T.trophy.weapon || []).filter((k) => ITEMS[k]);
          if (wList.length) { const tw = mkItem(pickr(wList, r), { cond: 62 + Math.floor(r() * 34) }); if (!addTo(cont, tw)) cont.items.push(tw); }
        }
        const jList = (T.trophy.jewel || []).filter((k) => ITEMS[k]);
        if (jList.length) { const tj = mkItem(pickr(jList, r), { cond: 100 }); if (!addTo(cont, tj)) cont.items.push(tj); }
      }
      const [ch, mx] = T.drops || [0.5, 2], n = r() < Math.min(1, ch + luck * 0.35) ? 1 + Math.floor(r() * mx) : 0;
      for (let i = 0; i < n; i++) { const it = foeLoot(T.loot, r); if (it) addTo(cont, it); }
      if (T.arms && this.weapon && !T.trophy && this.type !== 'blacksmith' && r() < (T.strong ? 0.45 : 0.35)) addTo(cont, mkItem(this.weapon, { cond: 18 + r() * 52 }));   // sometimes what it fought with
      if (this.den) this.den.lost++;
    } else {
      // sometimes the cloak they died in can be taken off them
      const ck = this.dress?.wear?.cloak?.t; if (ck && ITEMS[ck] && r() < 0.4) addTo(cont, mkItem(ck, { cond: 15 + r() * 55 }));
      const n = r() < Math.max(0.1, 0.45 - luck * 0.3) ? 0 : 1 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) addTo(cont, rollItem(T.loot, r));
    }
    const name = this.foe ? T.corpse : NAMES[this.cls] || (this.type === 'guard' ? 'Fallen watchman' : this.type === 'monk' ? 'Fallen brother' : 'Corpse');
    G.corpses.push({ x: this.pos.x, y: this.y, z: this.pos.z, cont, name, rig: this.rig, t: G.t, zo: this });
  }
  becomeAlert(silent, forced = false) {
    if (this.alert) return;
    const isBoss = !!(this.T.elite || this.spawn?.boss || this.type === 'foreman' || this.type === 'marshal');
    if (!forced && isBoss && !sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 9)) return;
    this.alert = true; this.aware = 1; this.lastSeen = { x: P.pos.x, z: P.pos.z }; this.lostT = 0;
    if (this.state === 'idle' || this.state === 'wander' || this.state === 'investigate') { this.state = 'chase'; this.stT = 0; }
    if (!silent) sfx.zalert(this.pos);
    if (this.foe && this.T.elite && !this.active) {
      this.active = true;
      const prio = (this.type === 'marshal' || this.type === 'foreman') ? 3 : 2;
      claimBossBar(this, { music: true, prio });
      sfx.bossRoar && sfx.bossRoar(); msg(this.T.name, '#c9b27a');
      this.state = 'chase'; this.startAttack('fRoar'); this.nextCd = 0.4;
    }
    for (const o of G.zombies) {
      if (o === this || o.alert || o.dead) continue;
      if (Math.hypot(o.pos.x - this.pos.x, o.pos.z - this.pos.z) >= 14) continue;
      const oBoss = !!(o.T?.elite || o.spawn?.boss || o.type === 'foreman' || o.type === 'marshal');
      if (!sameRealm(o.pos.x, o.y, o.pos.z, this.pos.x, this.y, this.pos.z, oBoss ? 3.5 : 6.5)) continue;
      o.goal = { x: P.pos.x, z: P.pos.z }; if (o.state === 'idle' || o.state === 'wander') { o.state = 'investigate'; o.stT = 0; }
    }
  }
  // ---------- perception ----------
  sense() {
    this.indoor = isIndoor(this.pos.x, this.pos.z, this.y + 1);
    if (P.dead || G.mode !== 'play') { if (this.alert) { this.alert = false; this.state = 'wander'; if (this.active && this.foe) this.disengage(); } return; }
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz);
    const isBoss = !!(this.T.elite || this.spawn?.boss || this.type === 'foreman' || this.type === 'marshal');
    const realmOk = sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, isBoss ? 7.5 : 10);
    if (this.alert) {
      const see = realmOk && d < 40 && losClear(this.pos.x, this.y + 1.5, this.pos.z, P.pos.x, P.y + 1.3, P.pos.z);
      this.sees = see;
      if (see) { this.lastSeen = { x: P.pos.x, z: P.pos.z }; this.lostT = 0; } else this.lostT += 0.25;
      if (this.lostT > 9 || d > 70 || (!realmOk && this.lostT > 3)) { this.alert = false; this.aware = 0; this.goal = this.lastSeen; this.state = 'investigate'; this.stT = 0; if (this.active && this.foe) this.disengage(); }
      return;
    }
    const night = G.light.night, dayF = 1 - night;
    let range = (this.foe && (this.T.bones || this.T.strong || this.T.elite || this.type === 'miner' || this.type === 'goblin' || this.type === 'imp' || this.type === 'demon') ? 22 : lerp(10, 26, dayF)) * (this.T.elite ? 1.2 : 1) * (P.crouchK > 0.5 ? 0.5 : 1) * (P.indoor ? 0.8 : 1);
    if (P.torchLit) range = Math.max(range, (P.eq.off && ITEMS[P.eq.off.t]?.draw) || 24);
    if (P.sprinting) range *= 1.15;
    range *= 1 + bonuses().stealthMul;
    let spotted = false;
    if (realmOk && d < range) {
      const fa = Math.abs(wrapA(Math.atan2(dx, dz) - this.yaw));
      const inCone = fa < 1.15 || d < 2.4;
      if (inCone && losClear(this.pos.x, this.y + 1.5, this.pos.z, P.pos.x, P.y + 1.3, P.pos.z)) {
        spotted = true;
        this.aware += (1.4 - d / range) * 0.6 * (P.crouchK > 0.5 ? 0.6 : 1);
        if (this.aware >= 1) { this.becomeAlert(); return; }
        if (this.aware > 0.35 && this.state !== 'investigate') { this.goal = { x: P.pos.x, z: P.pos.z }; this.state = 'investigate'; this.stT = 0; }
      }
    }
    if (!spotted) this.aware = Math.max(0, this.aware - 0.05);
    for (const n of G.noise) {
      const ny = n.y ?? P.y;
      if (!sameRealm(this.pos.x, this.y, this.pos.z, n.x, ny, n.z, isBoss ? 3.2 : 5.5)) continue;
      const nd = Math.hypot(n.x - this.pos.x, n.z - this.pos.z);
      if (nd < n.r * (this.indoor !== P.indoor ? 0.6 : 1)) {
        const clear = !isBoss || losClear(this.pos.x, this.y + 1.5, this.pos.z, n.x, ny + 1.1, n.z);
        if (nd < n.r * 0.35 && n.src !== 'z' && clear) { this.becomeAlert(); return; }
        if (clear) { this.goal = { x: n.x + (Math.random() - 0.5) * 3, z: n.z + (Math.random() - 0.5) * 3 }; if (this.state !== 'investigate') { this.state = 'investigate'; this.stT = 0; } }
      }
    }
  }
  // ---------- update ----------
  update(dt) {
    if (!this.dead && !this.alert && this.type !== 'boss' && Math.abs(this.pos.x - P.pos.x) + Math.abs(this.pos.z - P.pos.z) > 55) {
      this.lodAcc += dt; if (this.lodAcc < 0.2) return; dt = this.lodAcc;
    }
    this.lodAcc = 0;
    this.stT += dt;
    if (this.dead) { this.animate(dt); return; }
    if (this.poiseT > 0) { this.poiseT -= dt; if (this.poiseT <= 0) this.poiseAcc = 0; }
    this.think -= dt; if (this.think <= 0) { this.think = 0.25; this.sense(); }
    this.groanT -= dt; if (this.groanT <= 0) { this.groanT = 5 + Math.random() * 14; if (this.foe && sfx.foe) sfx.foe(this.pos, this.cls, this.alert); else sfx.groan(this.pos, this.alert); }
    if (this.cd > 0) this.cd -= dt;
    if (this.foe) {
      if (this.fireCd > 0) this.fireCd -= dt;
      if (this.blockT > 0) this.blockT -= dt;
      if (this.T.regen && this.hp < this.maxHp) { this.regenT += dt; if (this.regenT > 3) this.hp = Math.min(this.maxHp, this.hp + this.T.regen * dt); }
    }
    const T = this.T; let tv = null, spd = 0, face = null;
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz);
    switch (this.state) {
      case 'idle':
        if (this.stT > 2 + Math.random() * 6) { this.state = 'wander'; this.stT = 0; const a = Math.random() * 6.28, rr = this.spawn?.boss ? 0.8 + Math.random() * 1.8 : 2 + Math.random() * 7; this.goal = { x: this.home.x + Math.cos(a) * rr, z: this.home.z + Math.sin(a) * rr }; }
        break;
      case 'wander': case 'investigate': {
        const g = this.goal; if (!g) { this.state = 'idle'; this.stT = 0; break; }
        const gx = g.x - this.pos.x, gz = g.z - this.pos.z, gd = Math.hypot(gx, gz);
        spd = (this.state === 'wander' ? T.walk : T.walk * 1.9) * (this.slow || 1);
        tv = setV(this.tv, gx / (gd || 1), gz / (gd || 1));
        if (gd < 1 || this.stT > 14) { if (this.state === 'investigate' && !this.spawn?.boss && !this.spawn?.guaranteed && !this.den && !this.T.elite) this.home = { x: this.pos.x, z: this.pos.z }; this.state = 'idle'; this.stT = 0; this.goal = null; }
        break;
      }
      case 'chase': {
        if (!this.alert) { this.state = 'investigate'; this.stT = 0; break; }
        spd = T.run * (this.type === 'boss' && this.hp < this.maxHp / 2 ? 1.15 : 1) * (this.slow || 1);
        const dirRange = T.ai === 'archer' ? 28 : 22, invD = 1 / (d || 1);
        if (this.sees && d < dirRange && (this.losT > G.t || (this.direct = rayCast(this.pos.x, this.y + 0.6, this.pos.z, P.pos.x, P.y + 0.6, P.pos.z) > 0.99, this.losT = G.t + 0.2, this.direct)) && this.direct) tv = setV(this.tv, dx * invD, dz * invD);
        else { const f = flowDir(this.pos.x, this.pos.z); tv = f ? setV(this.tv, f.x, f.z) : null; if (!tv && this.lastSeen) { const lx = this.lastSeen.x - this.pos.x, lz = this.lastSeen.z - this.pos.z, ll = Math.hypot(lx, lz) || 1; tv = setV(this.tv, lx / ll, lz / ll); } }
        if (this.type === 'boss') { this.bossThink(dt, d, dx, dz); break; }
        if (this.foe) { const o = this.foeThink(dt, d, dx, dz, tv); tv = o.tv; spd = o.spd; if (o.face != null) face = o.face; break; }
        if (d < 1.75 && this.cd <= 0 && !P.dead) this.startAttack('zSwipe');
        else if (d > 2.6 && d < 4.2 && this.cd <= 0 && !P.dead && this.sees && Math.random() < dt * 0.6) this.startAttack('zLunge');
        if (d < 1.2) spd = 0;
        break;
      }
      case 'attack': {
        const t = this.stT / this.atkDur, clip = CLIPS[this.atk];
        const lockT = clip.lockT ?? (clip.shot ? clip.act[0] * 0.45 : clip.act[0] * 0.35);
        if (clip.shot) {
          if (t < lockT) { this.atkYaw = Math.atan2(dx, dz); this.atkTgt = { x: P.pos.x, y: P.y, z: P.pos.z }; face = this.atkYaw; }
          else face = this.atkYaw;
        } else if (clip.breath) {
          if (t < clip.act[0] * 0.4) face = this.atkYaw;
          else if (t >= clip.act[0] && t <= clip.act[1]) face = Math.atan2(dx, dz);
        } else if (this.type === 'marshal') {
          if (t < lockT) {
            this.atkYaw = Math.atan2(dx, dz);
            this.atkTgt = { x: P.pos.x, y: P.y, z: P.pos.z };
            this.atkDist = clamp(d - 1.15, 1.8, clip.move || 3.5);
          }
          face = this.atkYaw;
        } else {
          if (t < lockT) face = this.atkYaw;
        }
        // Telegraph spark & audio cue shortly before Marshal's strike or knife throw goes active
        if (this.type === 'marshal' && !this.atkCue && this.atk !== 'fRoar' && t >= (this.atk === 'mKnife' ? 0.36 : clip.act[0] * 0.68)) {
          this.atkCue = true;
          if (this.atk === 'mKnife') {
            const hp = new THREE.Vector3();
            (this.rig.B.lHand || this.rig.B.head).getWorldPosition(hp);
            burst(hp.x, hp.y + 0.06, hp.z, 0.68, 0xfff2c2);
            sfx.twang ? sfx.twang() : (sfx.whoosh ? sfx.whoosh(1.25) : sfx.swing(1.1));
          } else {
            const [bx, bz] = [this.pos.x + Math.sin(this.yaw) * 1.1, this.pos.z + Math.cos(this.yaw) * 1.1];
            burst(bx, this.y + 1.9 * this.rig.scale, bz, 0.72, 0xffd858);
            sfx.whoosh ? sfx.whoosh(0.85) : sfx.swing(0.75);
          }
        }
        // Phase 2 Oathbreaker empower burst at peak of fRoar (gives ~1.55 s to strike & roll out!)
        if (this.type === 'marshal' && this.atk === 'fRoar' && this.p2Roar && !this.roarBoom && t >= 0.72) {
          this.roarBoom = true;
          G.shock && G.shock(this.pos.x, this.y, this.pos.z);
          sfx.slam(); G.camShake?.(0.38);
          burst(this.pos.x, this.y + 1.3 * this.rig.scale, this.pos.z, 2.0, 0xffc844);
          if (d < 3.2 && Math.abs(P.y - this.y) < 2.2) hurtPlayer(T.dmg * 0.75, this.pos, { heavy: true, bleed: 0 });
        }
        let mv = 0;
        if (clip.jump) {
          const [j0, j1] = clip.jump;
          if (t >= j0 && t <= j1) mv = (this.atkDist || clip.move) / Math.max(0.15, (j1 - j0) * this.atkDur);
        } else if (clip.lunge) {
          const [l0, l1] = clip.lunge;
          if (t >= l0 && t <= l1) {
            const u = (t - l0) / (l1 - l0);
            mv = (clip.move / Math.max(0.12, (l1 - l0) * this.atkDur)) * Math.sin(Math.PI * u) * 1.55;
          }
        } else {
          mv = clip.move / this.atkDur * Math.max(0, Math.sin(Math.PI * clamp((t - clip.act[0] + 0.15) / 0.35, 0, 1))) * 1.6;
        }
        tv = setV(this.tv, Math.sin(this.yaw), Math.cos(this.yaw)); spd = mv;
        if (clip.breath) { if (t >= clip.act[0] && t <= clip.act[1]) this.breathe(dt, d, dx, dz); }
        else if (t >= clip.act[0] && t <= clip.act[1] && !this.atkHit) { if (clip.shot) this.fire(clip.shot, d); else this.checkHit(d, dx, dz); }
        if (this.stT >= this.atkDur) {
          this.state = 'chase'; this.stT = 0;
          const mP2 = this.type === 'marshal' && this.hp < this.maxHp * 0.55;
          this.cd = this.nextCd ?? (this.type === 'marshal' ? (mP2 ? 0.85 + Math.random() * 0.40 : 1.05 + Math.random() * 0.45)
            : this.type === 'boss' ? 0.5 + Math.random() * 0.9
            : this.T.elite ? 0.4 + Math.random() * 0.8
            : this.T.strong ? 0.3 + Math.random() * 0.65
            : this.foe ? 0.35 + Math.random() * 0.9 : 0.6 + Math.random() * 1.2);
          this.nextCd = null;
          if (this.after) { const fn = this.after; this.after = null; if (!P.dead) fn(); }
        }
        break;
      }
      case 'hit': case 'stagger':
        if (this.stT >= this.stDur) { this.state = this.alert ? 'chase' : 'idle'; this.stT = 0; }
        break;
    }
    // steering
    const k = this.state === 'attack' ? 10 : 6;
    if (tv) {
      if (this.state !== 'attack') { // separation
        for (const o of G.zombies) { if (o === this || o.dead || Math.abs(this.y - o.y) > 1.7) continue; const sx = this.pos.x - o.pos.x, sz = this.pos.z - o.pos.z, s2 = sx * sx + sz * sz; if (s2 < 0.64 && s2 > 1e-4) { const s = Math.sqrt(s2); tv.x += sx / s * 0.6; tv.z += sz / s * 0.6; } }
      }
      this.vel.x = damp(this.vel.x, tv.x * spd, k, dt); this.vel.z = damp(this.vel.z, tv.z * spd, k, dt);
      if (face === null && spd > 0.1 && this.state !== 'attack') face = Math.atan2(this.vel.x, this.vel.z);
    } else { this.vel.x = damp(this.vel.x, 0, 8, dt); this.vel.z = damp(this.vel.z, 0, 8, dt); }
    if (this.state === 'chase' && d < 3.5) face = Math.atan2(dx, dz);
    if (face !== null) {
      const aClip = this.state === 'attack' ? CLIPS[this.atk] : null;
      const turn = this.state === 'attack' ? (aClip?.breath && this.stT / this.atkDur >= aClip.act[0] ? 1.1 : this.type === 'boss' ? 5.5 : 7.5) : 7;
      this.yaw = dampA(this.yaw, face, turn, dt);
    }
    const ox = this.pos.x, oz = this.pos.z;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    moveCircle(this.pos, this.rad, this.y, 1.7 * this.rig.scale, setV(_mref, ox, oz));
    if (this.light) {
      if (this.type === 'foreman') this.light.pos.set(this.pos.x + Math.sin(this.yaw + 0.55) * 0.42, this.y + 1.48 * this.rig.scale + Math.sin(G.t * 4.2 + this.id) * 0.06, this.pos.z + Math.cos(this.yaw + 0.55) * 0.42);
      else this.light.pos.set(this.pos.x, this.y + 1.6 * this.rig.scale, this.pos.z);
    }
    // keep the player and the dead apart (only on the same floor)
    if (!P.dead && Math.abs(this.y - P.y) < 1.7) { const px = this.pos.x - P.pos.x, pz = this.pos.z - P.pos.z, pd = Math.hypot(px, pz), mn = this.rad + 0.34; if (pd < mn && pd > 1e-4 && P.state !== 'roll') { const push = (mn - pd) * 0.5, zx0 = this.pos.x, zz0 = this.pos.z, px0 = P.pos.x, pz0 = P.pos.z; this.pos.x += px / pd * push; this.pos.z += pz / pd * push; P.pos.x -= px / pd * push; P.pos.z -= pz / pd * push; moveCircle(this.pos, this.rad, this.y, 1.7 * this.rig.scale, setV(_mref, zx0, zz0)); moveCircle(P.pos, 0.36, P.y, 1.75, setV(_pref, px0, pz0)); } }   // a crowd cannot shove anyone through a fence
    if (this.type === 'boss' && W.bailey) { const b = W.bailey; this.pos.x = clamp(this.pos.x, b.x0 + 1, b.x1 - 1); this.pos.z = clamp(this.pos.z, b.z0 + 1, b.z1 - 1.5); }
    const gy = supportAt(this.pos.x, this.pos.z, this.y); this.y = damp(this.y, gy, 15, dt);
    this.animate(dt);
  }
  startAttack(name) {
    this.atkGen = name; if (this.wstyle) name = styleClip(this.wstyle, name);
    this.state = 'attack'; this.atk = name; this.stT = 0; this.atkHit = false; this.atkCue = false; this.roarBoom = false;
    this.atkYaw = Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
    this.atkTgt = { x: P.pos.x, y: P.y, z: P.pos.z };
    this.atkDist = clamp(Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) - 1.15, 1.8, CLIPS[name].move || 3.5);
    const T = this.T, sp = this.type === 'boss' && this.hp < this.maxHp / 2 ? 1.2 : this.type === 'marshal' ? (this.hp < this.maxHp * 0.55 ? 1.06 : 0.94) : this.type === 'foreman' ? (this.hp < this.maxHp / 2 ? 1.16 : 0.96) : this.type === 'guard' ? 1.05 : T.elite ? (this.hp < this.maxHp / 2 ? 1.12 : 0.95) : this.type === 'cryptreaver' ? 1.12 : this.type === 'berserker' ? (this.enraged ? 1.18 : 1.0) : this.type === 'ashfiend' ? 1.15 : this.type === 'goblin' || this.type === 'imp' ? 1.2 : this.type === 'dwarf' ? 0.95 : 1;
    this.atkDur = CLIPS[name].dur / sp; this.after = null; this.nextCd = null;
    if (name === 'fRoar') { this.atkHit = true; return; }
    if (this.foe && !T.elite && ['slash1', 'slash2', 'heavy', 'thrust', 'heavyThrust', 'whirlGreat', 'whirlFlail'].includes(this.atkGen)) sfx.swing(0.8); else sfx.zattack(this.pos, this.type === 'boss' || T.elite || T.strong);
  }
  checkHit(d, dx, dz) {
    const clip = this.atkGen || this.atk, cDef = CLIPS[this.atk], T = this.T; const boss = this.type === 'boss', big = boss || T.elite, slammer = big || T.strong;
    // Dedicated tight, fair, hitless-dodgeable hitboxes for The Lord Marshal's greatsword moveset
    if (this.type === 'marshal') {
      const ang = Math.abs(wrapA(Math.atan2(dx, dz) - this.yaw));
      const dyOk = Math.abs(P.y - this.y) < 2.2;
      if (cDef?.slam) {
        this.atkHit = true;
        const reachFwd = clip === 'mOverhead' ? 2.15 : 1.55;
        const ix = this.pos.x + Math.sin(this.yaw) * reachFwd, iz = this.pos.z + Math.cos(this.yaw) * reachFwd;
        G.shock && G.shock(ix, this.y, iz); sfx.slam();
        G.camShake && G.camShake(clip === 'mLeap' ? 0.36 : 0.30);
        burst(ix, this.y + 0.35, iz, 1.35, 0xffc848);
        const directHit = dyOk && d < 3.65 && ang < (clip === 'mOverhead' ? 0.62 : 0.78);
        const splashHit = dyOk && Math.hypot(P.pos.x - ix, P.pos.z - iz) < (cDef.slamR || 2.4);
        if (directHit || splashHit) {
          const mul = clip === 'mLeap' ? 1.38 : clip === 'mOverhead' ? 1.32 : 1.28;
          hurtPlayer(T.dmg * (directHit ? mul : mul * 0.72), { x: ix, z: iz }, { heavy: true, bleed: directHit ? T.bleed : 0 });
        }
        return;
      }
      const R = clip === 'mThrust' ? 3.9 : clip === 'mSpin' ? 3.45 : 3.58;
      const arc = clip === 'mSpin' ? Math.PI : clip === 'mThrust' ? 0.45 : 1.48;
      if (!dyOk || d >= R || ang >= arc) return;
      this.atkHit = true;
      const mul = clip === 'mThrust' ? 1.25 : clip === 'mSpin' ? 1.05 : 1.0;
      hurtPlayer(T.dmg * mul * (0.94 + Math.random() * 0.12), this.pos, { heavy: clip === 'mThrust' || clip === 'mSpin', bleed: T.bleed });
      return;
    }
    const isWhirl = clip === 'whirlGreat' || clip === 'whirlFlail';
    const R = this.foe ? (T.reach || 1.7) * (clip === 'zLunge' ? 1.15 : clip === 'bSweep' || isWhirl ? 1.2 : 1) : boss ? (clip === 'bSweep' ? 4.0 : 3.6) : clip === 'zLunge' ? 1.9 : 1.75;
    const arc = isWhirl ? 2.4 : clip === 'bSweep' ? 2.0 : clip === 'bSlam' ? 0.7 : clip === 'thrust' ? 0.55 : clip === 'heavy' || clip === 'heavyThrust' ? 0.8 : 1.05;
    const ang = Math.abs(wrapA(Math.atan2(dx, dz) - this.yaw));
    let hit = d < R && ang < arc && Math.abs(P.y - this.y) < 1.8 * Math.max(1, this.rig.scale);
    if (slammer && clip === 'bSlam') {
      const k = boss ? 2.8 : 1.9 * this.rig.scale, ix = this.pos.x + Math.sin(this.yaw) * k, iz = this.pos.z + Math.cos(this.yaw) * k;
      G.shock && G.shock(ix, this.y, iz); sfx.slam(); G.camShake?.(boss ? 0.35 : 0.25);
      if (!hit && Math.abs(P.y - this.y) < 2.2 && Math.hypot(P.pos.x - ix, P.pos.z - iz) < (this.type === 'foreman' ? 3.4 : big ? 3.2 : 2.6)) { this.atkHit = true; hurtPlayer(boss ? 18 : T.dmg * 0.55, { x: ix, z: iz }, { heavy: true, bleed: 0 }); return; }
    }
    if (!hit) { if (slammer && clip === 'bSlam') this.atkHit = true; return; }
    this.atkHit = true;
    const mul = { zLunge: 1.2, heavy: 1.55, heavyThrust: 1.6, thrust: 1.1, bSlam: 1.45, bSweep: 1.05, whirlGreat: 1.15, whirlFlail: 1.15, fClaw: 0.9, punchR: 0.6 }[clip] ?? 1;
    const dmg = boss ? (clip === 'bSlam' ? 48 : clip === 'bSweep' ? 34 : 30) : T.dmg * (this.foe ? mul : clip === 'zLunge' ? 1.2 : 1) * (0.9 + Math.random() * 0.2);
    const over = !!ITEMS[this.weapon]?.over;
    const res = hurtPlayer(dmg, this.pos, { heavy: big || isWhirl || clip === 'zLunge' || clip === 'heavy' || clip === 'heavyThrust' || clip === 'bSlam', bleed: boss ? 0.5 : T.bleed, infect: T.infect, over });
    if (res === 'block' && !big && this.type !== 'guard' && this.type !== 'dwarf' && T.ai !== 'knight' && T.ai !== 'berserker') { this.state = 'hit'; this.stT = 0; this.stDur = 0.55; }
  }
  // ---------- the living foes ----------
  disengage() { this.active = false; releaseBossBar(this); }
  foeThink(dt, d, dx, dz, path) {
    const T = this.T, o = this.fo || (this.fo = { tv: null, spd: 0, face: null }), invD = 1 / (d || 1);
    o.tv = path; o.spd = T.run; o.face = null;
    const away = (k, side = 0) => { const s = this.flank * side; o.tv = setV(this.tv, -dx * invD + -dz * invD * s, -dz * invD + dx * invD * s); const l = Math.hypot(o.tv.x, o.tv.z) || 1; o.tv.x /= l; o.tv.z /= l; o.spd = k; o.face = Math.atan2(dx, dz); };
    const can = this.cd <= 0 && !P.dead;
    switch (T.ai) {
      case 'pack': { // goblins: come at the flanks, stab, skip back out; run when badly hurt
        if (this.hp < this.maxHp * 0.3 && !this.fled) { this.fled = true; this.fleeT = 3 + Math.random() * 2; }
        if (this.fleeT > 0) { this.fleeT -= dt; away(T.run); o.face = null; return o; }
        if (this.backT > 0) { this.backT -= dt; away(T.run * 0.75, 0.8); return o; }
        if (d < 7 && this.sees) {
          const cur = Math.atan2(this.pos.x - P.pos.x, this.pos.z - P.pos.z), want = P.yaw + Math.PI + this.flank;
          const ang = cur + clamp(wrapA(want - cur), -0.9, 0.9), ring = d > 3 ? d - 1.2 : T.reach * 0.85;
          const tx = P.pos.x + Math.sin(ang) * ring - this.pos.x, tz = P.pos.z + Math.cos(ang) * ring - this.pos.z, tl = Math.hypot(tx, tz) || 1;
          o.tv = setV(this.tv, tx / tl, tz / tl); o.spd = tl < 0.3 ? 0 : T.run * 0.9;
        }
        if (d < T.reach + 0.15 && can) { this.startAttack(pickr(T.atk, Math.random)); this.after = () => { this.backT = 0.5 + Math.random() * 0.6; this.flank = -this.flank * (0.8 + Math.random() * 0.4); }; }
        return o;
      }
      case 'warrior': { // the barrow-dead: shield up, close in, two-cut combinations
        if (d < 1.4) o.spd = 0;
        if (d < T.reach + 0.1 && can) { const a = Math.random() < 0.22 ? 'heavy' : 'slash1'; this.startAttack(a); if (a === 'slash1' && Math.random() < 0.55) this.after = () => { this.cd = 0; this.startAttack('slash2'); this.after = null; }; }
        else if (d > 3 && d < 5 && can && this.sees && Math.random() < dt * 0.5) this.startAttack('heavyThrust');
        return o;
      }
      case 'archer': { // keep a bowshot off, give ground, loose when there is a clear line
        if (d < 2 && can) { this.startAttack('punchR'); return o; }
        if (d < 6) away(T.walk * 2.2, 0.5);
        else if (d < 18 && this.sees) { o.tv = setV(this.tv, -dz * invD * this.flank, dx * invD * this.flank); o.spd = T.walk * 0.7; o.face = Math.atan2(dx, dz); if (Math.random() < dt * 0.3) this.flank = -this.flank; }
        if (d >= 3.5 && d < 28 && this.sees && can && this.direct !== false) { this.startAttack('fShoot'); this.nextCd = 1.4 + Math.random() * 1.6; }
        return o;
      }
      case 'brute': { // dwarves: a steady advance, axe overhead, a shoulder charge at a gap
        if (d < 1.2) o.spd = 0;
        if (d < T.reach + 0.1 && can) this.startAttack(pickr(T.atk, Math.random));
        else if (d > 3.2 && d < 6 && can && this.sees && Math.random() < dt * 0.6) this.startAttack('zLunge');
        return o;
      }
      case 'darter': { // imps: weave in, claw, spring away; spit fire from range
        if (this.backT > 0) { this.backT -= dt; away(T.run, 1.2); return o; }
        const w = Math.sin(G.t * 3.1 + this.dart) * 0.9;
        o.tv = setV(this.tv, dx * invD - dz * invD * w, dz * invD + dx * invD * w); const l = Math.hypot(o.tv.x, o.tv.z) || 1; o.tv.x /= l; o.tv.z /= l;
        if (d > 5 && d < 16 && this.sees && !(this.fireCd > 0) && can) { this.startAttack('fThrow'); this.fireCd = 3.5 + Math.random() * 3; return o; }
        if (d < T.reach + 0.2 && can) { this.startAttack('fClaw'); this.after = () => { this.backT = 0.8 + Math.random() * 0.7; this.dart = Math.random() * 6; }; }
        return o;
      }
      case 'demon': { // slow and certain: claws and slams close by, fire at middle range, a volley from afar
        const p2 = this.hp < this.maxHp / 2;
        o.spd = d > 10 ? T.run : T.walk * (p2 ? 2.2 : 1.7);
        if (d < 2.2) o.spd = 0;
        if (!can) return o;
        if (d < T.reach) { const k = Math.random(); this.startAttack(k < 0.4 ? 'bSweep' : k < 0.75 ? 'bSlam' : 'fClaw'); if (p2 && Math.random() < 0.4) this.after = () => { this.cd = 0; this.startAttack('bSweep'); this.after = null; }; }
        else if (d < 8 && this.sees && !(this.fireCd > 0)) { this.startAttack('fBreath'); this.fireCd = p2 ? 5 : 8; }
        else if (d > 9 && d < 30 && this.sees && !(this.fireCd > 0)) { this.startAttack('fThrow'); this.volley = p2 ? 5 : 3; this.fireCd = p2 ? 4 : 6; }
        return o;
      }
      case 'ogre': { // ogres and trolls: a great club swung wide, brought down hard; a stamp at anyone behind
        if (d < 2.0) o.spd = 0;
        if (!can) return o;
        const behind = Math.abs(wrapA(Math.atan2(dx, dz) - this.yaw)) > 2.2;
        if (d < 3.4 && behind) { this.startAttack('bSlam'); this.atkDur *= 0.85; }
        else if (d < T.reach) this.startAttack(pickr(T.atk, Math.random));
        else if (d > 6 && d < 10 && this.sees && Math.random() < dt * 0.35) { this.startAttack('zLunge'); }
        return o;
      }
      case 'knight': { // dread knights & blight executioners: disciplined 2-hit combos into delayed heavy finishers, anti-flank spins, lunges
        if (d < 1.5) o.spd = 0;
        if (!can) return o;
        const spin = (this.wstyle === 'great' || this.wstyle === 'greataxe' || this.wstyle === 'greatclub') ? 'whirlGreat' : this.wstyle === 'flail' ? 'whirlFlail' : 'bSweep';
        const flank = Math.abs(wrapA(Math.atan2(dx, dz) - this.yaw)) > 1.35;
        if (d < T.reach + 0.45 && flank) { this.startAttack(spin); return o; }
        if (d < T.reach + 0.15) {
          const k = Math.random();
          if (k < (this.type === 'plagueknight' ? 0.3 : 0.2)) { this.startAttack(spin); }
          else if (k < 0.4) { this.startAttack('heavy'); }
          else {
            this.startAttack('slash1');
            if (Math.random() < 0.72) this.after = () => {
              if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.5) return;
              this.cd = 0; this.startAttack('slash2');
              if (Math.random() < 0.55) this.after = () => {
                if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.7) return;
                this.cd = 0; this.startAttack('heavy'); this.atkDur *= 1.12; this.after = null;
              };
            };
          }
        } else if (d >= 3.5 && d <= 6.2 && this.sees && Math.random() < dt * 1.4) { this.startAttack('heavyThrust'); }
        return o;
      }
      case 'reaver': { // crypt reaver: swift barrow-lord duelist with 2-hit combos, heavy punishers, and long lunging thrusts
        if (d < 1.5) o.spd = 0;
        if (!can) return o;
        if (d < T.reach + 0.15) {
          const k = Math.random();
          if (k < 0.25) { this.startAttack(this.wstyle === 'flail' && Math.random() < 0.45 ? 'whirlFlail' : 'heavy'); }
          else {
            this.startAttack('slash1');
            if (Math.random() < 0.75) this.after = () => {
              if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.4) return;
              this.cd = 0; this.startAttack('slash2');
              if (Math.random() < 0.45) this.after = () => {
                if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.6) return;
                this.cd = 0; this.startAttack('heavy'); this.after = null;
              };
            };
          }
        } else if (d >= 3.5 && d <= 6.5 && this.sees && Math.random() < dt * 1.6) { this.startAttack('heavyThrust'); }
        return o;
      }
      case 'berserker': { // ironclad berserker: heavy cleaves & shoulder charges; bloodrage below 55% HP unlocks whirl + shockwave slam
        if (!this.enraged && this.hp < this.maxHp * 0.55) {
          this.enraged = true;
          this.startAttack('fRoar'); this.nextCd = 0.25;
          sfx.foe && sfx.foe(this.pos, 'berserker', true);
          G.camShake?.(0.18);
          return o;
        }
        if (this.enraged) o.spd = T.run * 1.12;
        if (d < 1.35) o.spd = 0;
        if (!can) return o;
        if (d < T.reach + 0.15) {
          const k = Math.random();
          if (this.enraged) {
            if (k < 0.35) {
              this.startAttack((this.wstyle === 'great' || this.wstyle === 'greataxe' || this.wstyle === 'greatclub') ? 'whirlGreat' : 'bSweep');
              if (Math.random() < 0.55) this.after = () => {
                if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.8) return;
                this.cd = 0; this.startAttack('bSlam'); this.after = null;
              };
            } else if (k < 0.65) { this.startAttack('bSlam'); }
            else {
              this.startAttack('heavy');
              if (Math.random() < 0.5) this.after = () => {
                if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.6) return;
                this.cd = 0; this.startAttack((this.wstyle === 'great' || this.wstyle === 'greataxe' || this.wstyle === 'greatclub') ? 'whirlGreat' : 'bSweep'); this.after = null;
              };
            }
          } else {
            if (k < 0.45) this.startAttack('heavy');
            else if (k < 0.8) this.startAttack('bSweep');
            else {
              this.startAttack('slash1');
              this.after = () => {
                if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.4) return;
                this.cd = 0; this.startAttack('heavy'); this.after = null;
              };
            }
          }
        } else if (d > 3.0 && d < 6.8 && this.sees && Math.random() < dt * (this.enraged ? 1.8 : 1.1)) { this.startAttack('zLunge'); }
        return o;
      }
      case 'demi_knight': { // watchtower basement demi-bosses (Castellan & Iron Jailer): heavy combos, anti-flank spins, shockwave slams & p2 chains
        const p2 = this.hp < this.maxHp * 0.5;
        if (p2) o.spd = T.run * 1.1;
        if (d < 1.65) o.spd = 0;
        if (!can) return o;
        const spin = (this.wstyle === 'great' || this.wstyle === 'greataxe' || this.wstyle === 'greatclub') ? 'whirlGreat' : this.wstyle === 'flail' ? 'whirlFlail' : 'bSweep';
        const flank = Math.abs(wrapA(Math.atan2(dx, dz) - this.yaw)) > 1.4;
        if (d < T.reach + 0.55 && flank) { this.startAttack(spin); return o; }
        if (d < T.reach + 0.2) {
          const k = Math.random();
          if (k < (p2 ? 0.34 : 0.24)) {
            this.startAttack('bSlam');
            if (p2 && Math.random() < 0.45) this.after = () => {
              if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.8) return;
              this.cd = 0; this.startAttack(spin); this.after = null;
            };
          } else if (k < (p2 ? 0.62 : 0.46)) {
            this.startAttack(spin);
          } else {
            this.startAttack('slash1');
            if (Math.random() < 0.78) this.after = () => {
              if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.6) return;
              this.cd = 0; this.startAttack('slash2');
              if (Math.random() < (p2 ? 0.7 : 0.5)) this.after = () => {
                if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.8) return;
                this.cd = 0; this.startAttack(p2 ? 'bSlam' : 'heavy'); this.after = null;
              };
            };
          }
        } else if (d >= 3.2 && d <= 6.8 && this.sees && Math.random() < dt * (p2 ? 1.8 : 1.2)) {
          this.startAttack(this.type === 'jailer' ? 'zLunge' : 'heavyThrust');
        }
        return o;
      }
      case 'sovereign': { // cave-end Barrow Sovereign demi-boss: sweeping 2H cleaves, shockwave slams, lunges & mid-range soul-fire volleys
        const p2 = this.hp < this.maxHp * 0.5;
        if (p2) o.spd = T.run * 1.1;
        if (d < 1.75) o.spd = 0;
        if (!can) return o;
        const spin = (this.wstyle === 'great' || this.wstyle === 'greataxe' || this.wstyle === 'greatclub') ? 'whirlGreat' : 'bSweep';
        if (d < T.reach + 0.25) {
          const k = Math.random();
          if (k < (p2 ? 0.35 : 0.26)) this.startAttack('bSlam');
          else if (k < (p2 ? 0.68 : 0.54)) {
            this.startAttack(spin);
            if (p2 && Math.random() < 0.45) this.after = () => {
              if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.8) return;
              this.cd = 0; this.startAttack('bSlam'); this.after = null;
            };
          } else {
            this.startAttack('slash1');
            this.after = () => {
              if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.6) return;
              this.cd = 0; this.startAttack('heavy'); this.after = null;
            };
          }
        } else if (d >= 4.0 && d <= 7.2 && this.sees && Math.random() < dt * 1.4) {
          this.startAttack('heavyThrust');
        } else if (d > 7.0 && d < 22 && this.sees && !(this.fireCd > 0)) {
          this.startAttack('fThrow'); this.volley = p2 ? 4 : 2; this.fireCd = p2 ? 4.2 : 6.0;
        }
        return o;
      }
      case 'stalker': { // ash stalker: rapid flanking predator with claw combos, leaping pounces, fire breath, and twin ember volleys
        if (d < 9 && d > 2.4 && this.sees) {
          const w = (this.flank * 0.55) + Math.sin(G.t * 2.8 + this.dart) * 0.45;
          o.tv = setV(this.tv, dx * invD - dz * invD * w, dz * invD + dx * invD * w); const l = Math.hypot(o.tv.x, o.tv.z) || 1; o.tv.x /= l; o.tv.z /= l;
        }
        if (d < 1.45) o.spd = 0;
        if (!can) return o;
        if (d < T.reach + 0.15) {
          this.startAttack('fClaw');
          if (Math.random() < 0.72) this.after = () => {
            if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.5) return;
            this.cd = 0; this.startAttack('fClaw'); this.after = () => { this.flank = -this.flank; };
          };
          else this.after = () => { this.flank = -this.flank; };
        } else if (d >= 3.0 && d < 6.5 && this.sees && !(this.fireCd > 0) && Math.random() < dt * 2.5) {
          this.startAttack('fBreath'); this.atkDur *= 0.8; this.fireCd = 5.5 + Math.random() * 2.5;
        } else if (d >= 4.0 && d <= 8.2 && this.sees && Math.random() < dt * 1.5) {
          this.startAttack('zLunge');
        } else if (d >= 7.0 && d <= 20.0 && this.sees && !(this.fireCd > 0)) {
          this.startAttack('fThrow'); this.volley = 2; this.fireCd = 4.5 + Math.random() * 2.5;
        }
        return o;
      }
      case 'foreman': { // The Pit Foreman (Post-Dragon Mine Mid-Boss): heavy pick-cleaves, 3.4m shockwaves, bull-rushes; <55% HP roars, speeds up 1.2x, chains whirlGreat -> bSlam, and hurls 4-spread flaming oil-lamp bombs
        const p2 = this.hp < this.maxHp * 0.55;
        if (p2 && !this.p2Roar) {
          this.p2Roar = true;
          this.startAttack('fRoar'); this.nextCd = 0.3;
          sfx.bossRoar && sfx.bossRoar();
          sfx.foe && sfx.foe(this.pos, 'foreman', true);
          G.camShake?.(0.3);
          return o;
        }
        if (p2) o.spd = T.run * 1.2;
        if (d < 2.0) o.spd = 0;
        if (!can) return o;
        const behind = Math.abs(wrapA(Math.atan2(dx, dz) - this.yaw)) > 1.5;
        if (d < T.reach + 0.5 && behind) {
          this.startAttack(p2 ? 'whirlGreat' : 'bSweep');
          if (p2 && Math.random() < 0.65) this.after = () => {
            if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 2.0) return;
            this.cd = 0; this.startAttack('bSlam'); this.after = null;
          };
          return o;
        }
        if (d < T.reach + 0.25) {
          const k = Math.random();
          if (p2 && k < 0.36) {
            this.startAttack('whirlGreat');
            if (Math.random() < 0.72) this.after = () => {
              if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 2.0) return;
              this.cd = 0; this.startAttack('bSlam'); this.after = null;
            };
          } else if (k < (p2 ? 0.64 : 0.36)) {
            this.startAttack('bSlam');
          } else if (k < (p2 ? 0.82 : 0.68)) {
            this.startAttack('bSweep');
          } else {
            this.startAttack('slash1');
            this.after = () => {
              if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 1.8) return;
              this.cd = 0; this.startAttack('heavy'); this.after = null;
            };
          }
        } else if (d >= 4.5 && d <= 9.5 && this.sees && Math.random() < dt * (p2 ? 1.8 : 1.25)) {
          this.startAttack('zLunge');
        } else if (p2 && d >= 6.5 && d <= 22.0 && this.sees && !(this.fireCd > 0)) {
          this.startAttack('fThrow'); this.volley = 4; this.fireCd = 3.8 + Math.random() * 1.8;
        }
        return o;
      }
      case 'marshal': { // The Lord Marshal (Progression Boss #3): Artorias-inspired greatsword duelist with slow, heavily telegraphed sweeping combos, sliding lunge thrusts, telegraphed throwing knives, sky-vault plunges, and fair punish windows
        const p2 = this.hp < this.maxHp * 0.55;
        if (p2 && !this.p2Roar) {
          this.p2Roar = true;
          this.startAttack('fRoar'); this.atkDur = 2.2; this.nextCd = 0.65;
          sfx.bossRoar && sfx.bossRoar();
          sfx.foe && sfx.foe(this.pos, 'marshal', true);
          G.camShake?.(0.28);
          burst(this.pos.x, this.y + 1.4 * this.rig.scale, this.pos.z, 1.5, 0xffd858);
          return o;
        }
        // Menacing Artorias-style sideways stalking & spacing during recovery cooldowns (gives honest punish windows!)
        if (!can) {
          if (Math.random() < dt * 0.45) this.flank = -this.flank;
          const dir = Math.sign(this.flank || 1);
          const nx = dx * invD, nz = dz * invD;
          if (d < 6.8 && this.sees) {
            const radPush = d < 3.4 ? -0.35 : d > 5.0 ? 0.35 : 0;
            const sx = -nz * dir + nx * radPush, sz = nx * dir + nz * radPush, sl = Math.hypot(sx, sz) || 1;
            o.tv = setV(this.tv, sx / sl, sz / sl);
            o.spd = T.walk * (p2 ? 1.08 : 0.96);
            o.face = Math.atan2(dx, dz);
          } else {
            o.spd = T.run * (p2 ? 1.02 : 0.92);
          }
          return o;
        }
        if (d < 2.3) o.spd = 0;
        else if (d < 4.5) o.spd = T.walk * 1.15;
        else o.spd = T.run * (p2 ? 1.04 : 0.95);

        const flank = Math.abs(wrapA(Math.atan2(dx, dz) - this.yaw)) > 1.5;
        // Close-range anti-flank (slow 0.77 s crouched windup before a single readable 360° sweep)
        if (d < T.reach + 0.35 && flank && Math.random() < 0.65) {
          this.startAttack('mSpin');
          return o;
        }
        // Close-range duel mixups (all telegraphed >= 0.65 s with clear punish recoveries!)
        if (d < T.reach + 0.55) {
          const k = Math.random();
          if (k < 0.46) {
            // Iconic Greatsword Combo: Wide Right Cleave -> Reverse Backhand Cleave -> Delayed Overhead Execution
            this.startAttack('mSweep1');
            this.after = () => {
              if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 2.2) return;
              this.cd = 0; this.startAttack('mSweep2');
              if (Math.random() < (p2 ? 0.68 : 0.42)) {
                this.after = () => {
                  if (P.dead || Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) > T.reach + 2.4) return;
                  this.cd = 0; this.startAttack('mOverhead'); this.after = null;
                };
              }
            };
          } else if (k < 0.76) {
            // Standalone Delayed High-Overhead Execution Slam
            this.startAttack('mOverhead');
          } else {
            // Weighty 360° Backhand Tempest Sweep
            this.startAttack('mSpin');
          }
          return o;
        }
        // Mid-range (3.9 m - 9.8 m): Artorias Sliding Lunge Thrust or heavily telegraphed Throwing Knife(s)!
        if (d >= 3.9 && d <= 9.8 && this.sees && Math.random() < dt * (p2 ? 1.5 : 1.2)) {
          if (d <= 8.2 && Math.random() < 0.50) {
            this.startAttack('mThrust');
          } else {
            this.startAttack('mKnife');
          }
          return o;
        }
        // Far-range (9.8 m - 16.5 m): Telegraphed Throwing Knife volley, Soaring Sky-Vault Plunge Strike, or (P2) Golden Blade-Wave Slash!
        if (d > 9.8 && d <= 16.5 && this.sees && Math.random() < dt * (p2 ? 1.35 : 1.1)) {
          if (p2 && !(this.fireCd > 0) && Math.random() < 0.38) {
            this.startAttack('mWave');
            this.fireCd = 5.0 + Math.random() * 2.2;
          } else if (Math.random() < 0.48) {
            this.startAttack('mKnife');
          } else {
            this.startAttack('mLeap');
          }
        }
        return o;
      }
    }
    if (d < (T.reach || 1.7) && can) this.startAttack(pickr(T.atk || ['zSwipe'], Math.random));
    return o;
  }
  // arrows and fire
  fire(kind, d) {
    this.atkHit = true;
    const T = this.T, from = new THREE.Vector3(), tg = this.atkTgt || { x: P.pos.x, y: P.y, z: P.pos.z };
    if (kind === 'arrow') {
      (this.rig.B.lHand || this.rig.B.head).getWorldPosition(from); from.y += 0.05;
      const to = new THREE.Vector3(tg.x, tg.y + 1.25, tg.z);
      const dir = solveDir(from, to, 34); dir.x += (Math.random() - 0.5) * 0.04; dir.y += (Math.random() - 0.5) * 0.03; dir.normalize();
      shoot('arrow', from, dir, 34, T.dmg * (0.9 + Math.random() * 0.25), this); sfx.twang();
    } else if (kind === 'knife') {
      // Telegraphed throwing dagger(s) released from left hand toward locked target (1 knife in Phase 1, 3-knife fan spread in Phase 2!)
      (this.rig.B.lHand || this.rig.B.head).getWorldPosition(from);
      const to = new THREE.Vector3(tg.x, tg.y + 1.15, tg.z);
      const kdx = to.x - from.x, kdz = to.z - from.z, kdh = Math.hypot(kdx, kdz), kt = kdh / 23;
      const baseDir = new THREE.Vector3(kdx, to.y - from.y + 0.5 * (GRAV * 0.45) * kt * kt, kdz).normalize();
      const p2 = this.hp < this.maxHp * 0.55;
      const angles = p2 ? [-0.14, 0, 0.14] : [0];
      for (const a of angles) {
        const c = Math.cos(a), s = Math.sin(a);
        const dir = new THREE.Vector3(baseDir.x * c - baseDir.z * s, baseDir.y, baseDir.x * s + baseDir.z * c).normalize();
        shoot('knife', from, dir, 23, T.dmg * 0.58, this);
      }
      sfx.whoosh ? sfx.whoosh(1.45) : sfx.swing(1.25);
    } else if (kind === 'wave') {
      const fx = Math.sin(this.atkYaw ?? this.yaw), fz = Math.cos(this.atkYaw ?? this.yaw);
      from.set(this.pos.x + fx * 1.5, this.y + 1.15, this.pos.z + fz * 1.5);
      const dir = new THREE.Vector3(fx, 0, fz).normalize();
      shoot('wave', from, dir, 16.5, T.dmg * 0.92, this);
      sfx.swing ? sfx.swing(0.55) : sfx.ignite();
      burst(from.x, from.y, from.z, 1.0, 0xffd858);
    } else {
      (this.rig.B.rHand || this.rig.B.head).getWorldPosition(from);
      const n = this.volley || 1; this.volley = 0;
      const fx = Math.sin(this.atkYaw ?? this.yaw), fz = Math.cos(this.atkYaw ?? this.yaw), px = -fz, pz = fx;
      for (let i = 0; i < n; i++) {
        const spread = (i - (n - 1) / 2) * 1.6;
        const to = new THREE.Vector3(tg.x + px * spread, tg.y + 1.0, tg.z + pz * spread);
        const dir = to.sub(from).normalize();
        shoot('fire', from, dir, 15 + i * 0.6, T.fire || 10, this);
      }
      sfx.ignite();
    }
  }
  breathe(dt, d, dx, dz) {
    const head = this.rig.B.head, mouth = new THREE.Vector3(0, 0.08, 0.14); head.localToWorld(mouth);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.breathFx = (this.breathFx || 0) + dt;
    while (this.breathFx > 0.035) { this.breathFx -= 0.035; flame(mouth, fx, fz, this.rig.scale); }
    if (Math.random() < dt * 3) sfx.ignite();
    this.breathAcc = (this.breathAcc || 0) + dt;
    if (this.breathAcc < 0.25) return; this.breathAcc = 0;
    const ang = Math.abs(wrapA(Math.atan2(dx, dz) - this.yaw));
    if (d < 7.5 && ang < 0.42 && Math.abs(P.y - this.y) < 3 && losClear(mouth.x, mouth.y, mouth.z, P.pos.x, P.y + 1, P.pos.z)) hurtPlayer(this.T.fire * 0.32, this.pos, { heavy: false, bleed: 0, fire: true });
  }
  bossThink(dt, d, dx, dz) {
    if (!this.active || P.dead) return;
    if (this.cd > 0) return;
    const p2 = this.hp < this.maxHp / 2;
    if (d < 3.3) { this.startAttack(Math.random() < (p2 ? 0.45 : 0.35) ? 'bSlam' : 'bSweep'); if (p2 && Math.random() < 0.5) this.after = () => { this.cd = 0; this.startAttack('bSweep'); this.after = null; }; }
    else if (d > 7 && Math.random() < dt * 1.2) { this.startAttack('bSlam'); this.atkDur *= 0.9; }
  }
  // small touches over the walk: a goblin's head on a swivel, a demon's wings half open, an ogre's lumbering sway
  foePose(dt, P0) {
    const t = G.t + this.id;
    if (this.type === 'goblin' || this.type === 'imp') { P0[IXH + 1] += Math.sin(t * 2.3) * 0.3; P0[IXC] += 0.12; }
    if (this.type === 'ogre' || this.type === 'troll' || this.type === 'cavetroll') { P0[IXS + 2] += Math.sin(this.phase) * 0.06; P0[IXS] += 0.12; }
    if (this.type === 'demon' || this.type === 'ashfiend') { P0[IXS] += this.type === 'ashfiend' ? 0.14 : 0.06; P0[IXH + 1] += Math.sin(t * (this.type === 'ashfiend' ? 1.8 : 0.8)) * 0.2; }
  }
  foeDeath(dt) {
    const U2 = this.rig.mat.uniforms;
    if (this.type === 'imp' || this.type === 'demon' || this.type === 'ashfiend' || this.type === 'barrowlord' || this.type === 'foreman' || this.type === 'marshal') {
      const dur = this.type === 'imp' ? 2.2 : 4, k = clamp(this.stT / dur, 0, 1), noBurn = this.type === 'barrowlord' || this.type === 'foreman' || this.type === 'marshal';
      if (!noBurn) U2.uSunMul.value = (this.indoor ? 0.12 : 1) * (1 - k * (this.type === 'imp' ? 0.45 : 0.72));
      if (this.light) { this.light.int = (this.type === 'foreman' ? 0.95 : this.type === 'demon' ? 0.9 : this.type === 'marshal' ? 0.85 : 0.7) * (1 - k); if (k >= 1) { const i = G.lights.indexOf(this.light); if (i >= 0) G.lights.splice(i, 1); this.light = null; } }
      if (!noBurn && Math.random() < dt * (this.type === 'imp' ? 7 : 14) * (1 - k)) flame(new THREE.Vector3(this.pos.x + (Math.random() - 0.5) * (this.type === 'imp' ? 0.6 : 1.2), this.y + 0.25, this.pos.z + (Math.random() - 0.5) * (this.type === 'imp' ? 0.6 : 1.2)), 0, 0, this.type === 'imp' ? 0.45 : 0.8, true);
    }
    if (!this.eyesOut && this.stT > 0.6 && this.rig.B.head.children.some((c) => c.isSprite)) { this.eyesOut = true; this.rig.B.head.children.filter((c) => c.isSprite).forEach((c) => c.parent.remove(c)); }
  }
  animate(dt) {
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.phase += dt * (hs < 0.15 ? 0 : stepRate(hs / this.rig.scale) * 0.9);
    // skip posing what the camera cannot see: outside the view or past the fog
    const fd = Math.hypot(this.pos.x - camera.position.x, this.pos.z - camera.position.z);
    sph.center.set(this.pos.x, this.y + 1, this.pos.z); sph.radius = 2.4 * this.rig.scale;
    const near = fd < Math.min(U.uFog.value.y + 4, 170), vis = near && frustum.intersectsSphere(sph);
    this.rig.root.visible = near;
    let drawYaw = this.yaw, jumpY = 0;
    const aClip = this.state === 'attack' ? CLIPS[this.atk] : null;
    if (aClip) {
      const wt = clamp(this.stT / this.atkDur, 0, 1);
      const spWin = aClip.spin || ((this.atk === 'whirlGreat' || this.atk === 'whirlFlail') ? [0.22, 0.76] : null);
      if (spWin && wt >= spWin[0] && wt <= spWin[1]) {
        const u = clamp((wt - spWin[0]) / (spWin[1] - spWin[0]), 0, 1);
        const ease = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        drawYaw = wrapA(this.yaw + Math.PI * 2 * ease);
      }
      if (aClip.jump && wt >= aClip.jump[0] && wt <= aClip.jump[1]) {
        const u = clamp((wt - aClip.jump[0]) / (aClip.jump[1] - aClip.jump[0]), 0, 1);
        jumpY = 4 * u * (1 - u) * aClip.jump[2];
      }
    }
    this.rig.place(this.pos.x, this.y + jumpY, this.pos.z, drawYaw, this.y, vis && fd < 40);
    // Telegraph blade glow & Phase 2 Oathbreaker embers on The Lord Marshal's greatsword
    if (this.bladeGlow) {
      if (this.dead) { this.bladeGlow.visible = false; }
      else {
        const p2 = !!this.p2Roar;
        let sc = p2 ? 0.56 + Math.sin(G.t * 8) * 0.08 : 0.26;
        if (aClip && this.atk !== 'fRoar' && this.atk !== 'mKnife') {
          const wt = clamp(this.stT / this.atkDur, 0, 1);
          if (wt < aClip.act[0]) sc = lerp(p2 ? 0.62 : 0.36, 1.18, clamp(wt / aClip.act[0], 0, 1));
          else if (wt <= aClip.act[1]) sc = 1.25;
          else sc = lerp(0.95, p2 ? 0.56 : 0.26, clamp((wt - aClip.act[1]) / (1 - aClip.act[1]), 0, 1));
        } else if (this.state === 'attack' && this.atk === 'fRoar') {
          sc = 0.8 + Math.sin(G.t * 18) * 0.28;
        }
        this.bladeGlow.visible = true;
        this.bladeGlow.scale.setScalar(sc);
        if (p2 && vis && Math.random() < dt * 7) {
          const wp = new THREE.Vector3(); this.bladeGlow.getWorldPosition(wp);
          flame(wp, 0, 0, 0.42, true);
        }
      }
    }
    if (this.dead && this.foe) this.foeDeath(dt);
    // a cape on a body that has come to rest falls still where it lies
    if (this.dead && this.posed && this.rig.cape && !this.rig.cape.asleep) capeSettle(this.rig, this.y);
    if (this.dead && this.posed && this.rig.hairPhys && !this.rig.hairPhys.asleep) hairSettle(this.rig);
    if (!vis || (this.dead && this.posed)) return;
    const sp = hs / (3.2 * (this.foe ? Math.max(0.7, this.rig.scale) : 1)) * (this.state === 'chase' ? 1.35 : 1), lo = this.lo, base = this.rig.base, out = this.rig.out;
    lo.phase = this.phase; lo.v = hs / this.rig.scale; lo.seed = this.seed ?? (this.seed = Math.random() * 10); lo.leg = this.rig.leg;
    if (this.type === 'boss') { lo.speed = Math.min(sp, 1.2); lo.armed = true; }
    else if (this.foe) {
      const T = this.T; lo.speed = Math.min(T.elite ? 1.2 : 1.6, sp); lo.armed = !!(T.arms || T.club); lo.carry = this.bowM ? 'bow' : this.weapon && !this.two && ITEMS[this.weapon]?.reach >= 2.5 ? 'long' : null; lo.shield = !!this.shield; lo.block = this.blockT > 0;
      lo.crouch = this.type === 'goblin' ? 0.32 : this.type === 'imp' ? 0.28 : this.type === 'ashfiend' ? 0.14 : this.type === 'ogre' || this.type === 'troll' || this.type === 'cavetroll' ? 0.12 : 0;
      lo.sprint = (this.type === 'imp' || this.type === 'ashfiend') && hs > 4;
    }
    else { lo.speed = Math.min(1.5, sp); lo.zombie = true; lo.limp = this.limp; lo.tilt = this.tilt; }
    locomotion(lo, base);
    if (this.foe) this.foePose(dt, base);
    if (this.two && !this.dead && READY2[this.wstyle]) layer(base, base, READY2[this.wstyle], 0.85);
    if (this.bowM && this.state !== 'attack' && !this.dead) layer(base, base, BOW_REST, 1);
    let pose = base;
    switch (this.state) {
      case 'attack': pose = kf(CLIPS[this.atk].keys, clamp(this.stT / this.atkDur, 0, 1), base, out); if (this.rig.held.main && !this.bowM) this.rig.held.main.rotation.z = clipRoll(CLIPS[this.atk], clamp(this.stT / this.atkDur, 0, 1)); break;
      case 'hit': pose = hitPose(this.stT / this.stDur, base, false, out); break;
      case 'stagger': pose = hitPose(this.stT / this.stDur, base, true, out); break;
      case 'dead': pose = deathPose(clamp(this.stT / 1.0, 0, 1), base, this.fwd, out); this.posed = this.stT > 1.0; break;
      case 'idle': if (this.type === 'boss' && !this.active) pose = layer(out, base, KNEEL, 1); break;
    }
    if (this.state !== 'attack' && this.rig.held.main && !this.bowM) this.rig.held.main.rotation.z = REST_ROLL;
    if (this.bowM) { const t = this.state === 'attack' && this.atk === 'fShoot' ? this.stT / this.atkDur : 0, aim = t > 0.12 && t < 0.92 ? 1 : 0; this.aimK = damp(this.aimK || 0, aim, 10, dt); this.bowM.rotation.x = 0; this.bowM.rotation.z = 0; this.bowM.userData.setDraw?.(t > 0.24 && t < 0.78 ? clamp((t - 0.24) / 0.5, 0, 1) : 0, t > 0.1 && t < 0.78); }
    // feet on the land under them, for those near enough to see it (skip while airborne in a leap or somersault!)
    plantFeet(this.rig, pose, this.pos.x, this.y, this.pos.z, drawYaw, supportAt, !this.dead && jumpY < 0.08 && fd < 45, dt);
    this.rig.apply(pose);
    if (this.weapon && (this.two || this.wstyle === 'flail')) heldTick(this.rig, this.weapon, dt, (this.dead || (this.state === 'attack' && this.atk === 'mKnife')) ? 0 : 1);
    if (this.rig.cape) capeStep(this.rig, dt, { ground: this.y, lite: fd > 12, far: fd > 32 });
    if (this.rig.hairPhys) hairStep(this.rig, dt, { far: fd > 24 });
    if (!this.dead) this.rig.mat.uniforms.uSunMul.value = this.indoor ? 0.12 : 1;
  }
}

// ---------------- foe arrows, fireballs, flames ----------------
function foeLoot(list, r) {
  if (!list) return null;
  const t = wpick(list, r), d = ITEMS[t]; if (!d) return null;
  const whole = ['food', 'med', 'map', 'drink', 'ammo', 'thrown', 'craft'].includes(d.cat);
  return mkItem(t, { cond: whole ? 100 : 30 + r() * 62, q: d.stack ? (d.cat === 'ammo' ? 2 + Math.floor(r() * 6) : 1 + Math.floor(r() * 2)) : 1 });
}
const SHOTS = [], FX = [];
let arrowG = null, waveG = null, knifeG = null;
function knifeGeo() {
  if (knifeG) return knifeG;
  const b = new Builder(1e6), bx = (x, y, z, sx, sy, sz, c) => b.box('white', x, y, z, sx, sy, sz, 0, { col: c, seg: 9, uvs: 9 });
  // Dark wrapped grip, gilded crossguard, gleaming double-edged steel throwing dagger
  bx(0, 0, -0.14, 0.032, 0.022, 0.14, [0.22, 0.16, 0.12, 1]);
  bx(0, 0, -0.05, 0.11, 0.022, 0.028, [0.88, 0.72, 0.28, 1]);
  bx(0, 0, 0.10, 0.052, 0.014, 0.27, [0.88, 0.90, 0.96, 1]);
  bx(0, 0, 0.26, 0.026, 0.010, 0.08, [0.95, 0.96, 1.0, 1]);
  return (knifeG = b.one('white'));
}
function arrowGeo() {
  if (arrowG) return arrowG;
  const b = new Builder(1e6), bx = (x, y, z, sx, sy, sz, c) => b.box('white', x, y, z, sx, sy, sz, 0, { col: c, seg: 9, uvs: 9 });
  bx(0, 0, -0.32, 0.012, 0.012, 0.72, [0.55, 0.5, 0.42, 1]); bx(0, 0, 0.05, 0.03, 0.012, 0.06, [0.25, 0.24, 0.22, 1]); bx(0, 0.02, -0.62, 0.004, 0.04, 0.1, [0.2, 0.2, 0.2, 1]); bx(0.02, 0, -0.62, 0.04, 0.004, 0.1, [0.3, 0.28, 0.25, 1]);
  return (arrowG = b.one('white'));
}
function waveGeo() {
  if (waveG) return waveG;
  const b = new Builder(1e6);
  const segs = 7, rad = 1.05;
  for (let i = 0; i < segs; i++) {
    const a = -0.78 + (i / (segs - 1)) * 1.56;
    const x = Math.sin(a) * rad, z = Math.cos(a) * rad - rad * 0.75;
    const edge = 1 - Math.abs(a) / 0.85;
    b.box('emis', x, 0, z, 0.34, 0.10 + edge * 0.10, 0.16 + edge * 0.12, -a, { col: [1.0, 0.82, 0.28, 2.2] });
  }
  return (waveG = b.one('emis'));
}
function shoot(kind, from, dir, speed, dmg, owner) {
  let mesh;
  const goldFire = owner?.type === 'marshal';
  if (kind === 'arrow') mesh = new THREE.Mesh(arrowGeo(), MATS.white);
  else if (kind === 'knife') { mesh = new THREE.Mesh(knifeGeo(), MATS.white); mesh.lookAt(from.clone().add(dir)); }
  else if (kind === 'wave') { mesh = new THREE.Mesh(waveGeo(), MATS.emis); mesh.lookAt(from.clone().add(dir)); }
  else { mesh = new THREE.Sprite(glowMat(goldFire ? 0xffd858 : 0xff9a40)); mesh.scale.setScalar(goldFire ? 0.72 : 0.6); }
  mesh.position.copy(from); scene.add(mesh);
  const s = { kind, pos: from.clone(), vel: dir.clone().multiplyScalar(speed), dmg, mesh, life: 0, owner, light: (kind === 'fire' || kind === 'wave') ? addLight(from.x, from.y, from.z, goldFire || kind === 'wave' ? 0xffc448 : 0xff7a30, 6.5, 1.35, true) : kind === 'knife' ? addLight(from.x, from.y, from.z, 0xffe4a0, 3.2, 0.65, false) : null };
  SHOTS.push(s);
}
// short-lived glowing puffs: breath, bursts, embers
function flame(at, fx, fz, sc = 1, ember = false) {
  const m = new THREE.Sprite(fxGlowMat(ember ? 0xff6020 : 0xffa050)); m.position.copy(at); m.scale.setScalar(0.25 * sc); scene.add(m);
  const sp = ember ? 0.4 : 7 + Math.random() * 3;
  FX.push({ m, vx: fx * sp + (Math.random() - 0.5) * 1.2, vy: ember ? 1.2 + Math.random() : 0.4 + Math.random() * 0.8, vz: fz * sp + (Math.random() - 0.5) * 1.2, t: 0, life: ember ? 0.9 : 0.55, s0: 0.25 * sc, s1: (ember ? 0.35 : 1.5) * sc });
}
function burst(x, y, z, sc = 1, col = 0xff8030) {
  for (let i = 0; i < 10; i++) { const a = Math.random() * 6.28, m = new THREE.Sprite(fxGlowMat(col)); m.position.set(x, y, z); scene.add(m); FX.push({ m, vx: Math.cos(a) * 3 * sc, vy: 1 + Math.random() * 2.5, vz: Math.sin(a) * 3 * sc, t: 0, life: 0.5, s0: 0.4 * sc, s1: 1.0 * sc }); }
}
function dropShot(i) { const s = SHOTS[i]; scene.remove(s.mesh); if (s.light) { const k = G.lights.indexOf(s.light); if (k >= 0) G.lights.splice(k, 1); } SHOTS.splice(i, 1); }
const SA = new THREE.Vector3(), SB = new THREE.Vector3(), SH = new THREE.Vector3();
function hitsPlayer(a, b, r2 = 0.2) {
  if (P.dead) return -1;
  const steps = Math.max(1, Math.ceil(a.distanceTo(b) / 0.15));
  for (let i = 0; i <= steps; i++) { const f = i / steps; SH.lerpVectors(a, b, f); if (SH.y > P.y + 0.05 && SH.y < P.y + 1.85 && (SH.x - P.pos.x) ** 2 + (SH.z - P.pos.z) ** 2 < r2) return f; }
  return -1;
}
function updateShots(dt) {
  for (let i = SHOTS.length - 1; i >= 0; i--) {
    const s = SHOTS[i]; s.life += dt;
    if (s.stuck) { if (s.life > 6) dropShot(i); continue; }
    if (s.life > (s.kind === 'wave' ? 1.8 : 4)) { dropShot(i); continue; }
    SA.copy(s.pos); s.vel.y -= (s.kind === 'arrow' ? GRAV : s.kind === 'knife' ? GRAV * 0.45 : s.kind === 'wave' ? 0 : 1.2) * dt; SB.copy(s.pos).addScaledVector(s.vel, dt);
    const inC = inCaveAt(SA.x, SA.z, SA.y - 0.9);
    let wf = rayCast(SA.x, SA.y, SA.z, SB.x, SB.y, SB.z);
    if (CAVES.length && (inC || SA.y < terrainH(SA.x, SA.z) - 0.5)) {
      const cf = caveRay(SA.x, SA.y, SA.z, SB.x, SB.y, SB.z, 0.05);
      if (cf < wf) wf = cf;
    }
    const gy = groundH(SB.x, SB.z, SB.y);
    const groundHit = SB.y < gy && (gy - SB.y < 3.5 || (!inC && SA.y >= gy - 0.5));
    const rockFallback = !groundHit && SB.y < gy && gy - SB.y >= 3.5;
    let gf = 1;
    if (groundHit) { const dySeg = SA.y - SB.y; gf = dySeg > 1e-4 ? clamp((SA.y - gy) / dySeg, 0, 1) : 0; }
    else if (rockFallback) gf = 0;
    const stopF = Math.min(wf, gf);
    const pf = hitsPlayer(SA, SB, s.kind === 'wave' ? 0.72 : s.kind === 'knife' ? 0.26 : 0.2);
    if (pf >= 0 && pf <= stopF) {
      SH.lerpVectors(SA, SB, pf);
      const src = s.owner ? s.owner.pos : SA;
      hurtPlayer(s.dmg, { x: src.x, z: src.z }, { heavy: s.kind === 'fire' || s.kind === 'wave', bleed: (s.kind === 'arrow' || s.kind === 'knife') ? 0.3 : 0, fire: s.kind === 'fire' || s.kind === 'wave' });
      if (s.kind === 'fire' || s.kind === 'wave') { burst(SH.x, SH.y, SH.z, s.kind === 'wave' ? 1.15 : 0.8, s.kind === 'wave' ? 0xffd452 : 0xff8030); sfx.ignite(); } else sfx.thunk();
      dropShot(i); continue;
    }
    if (wf < 1 || groundHit || rockFallback) {
      if (wf < 1 && wf <= gf) SB.lerpVectors(SA, SB, wf);
      else if (groundHit) { SB.lerpVectors(SA, SB, gf); SB.y = groundH(SB.x, SB.z, SB.y) + 0.02; }
      else SB.copy(SA);
      if (s.kind === 'fire' || s.kind === 'wave') { burst(SB.x, SB.y + 0.1, SB.z, 0.8, s.kind === 'wave' ? 0xffd452 : 0xff8030); emitNoise(SB.x, SB.z, 8, 'z', SB.y, inCaveAt(SB.x, SB.z, SB.y)); dropShot(i); }
      else { sfx.thunk(); s.pos.copy(SB); s.mesh.position.copy(SB); if (s.light) { const k = G.lights.indexOf(s.light); if (k >= 0) G.lights.splice(k, 1); s.light = null; } s.stuck = true; s.life = 0; }
      continue;
    }
    s.pos.copy(SB); s.mesh.position.copy(SB);
    if (s.kind === 'arrow' || s.kind === 'wave' || s.kind === 'knife') {
      SH.copy(SB).add(s.vel); s.mesh.lookAt(SH);
      if (s.kind === 'knife') { s.mesh.rotateX(s.life * 24); if (s.light) s.light.pos.copy(SB); }
      if (s.kind === 'wave') { if (s.light) s.light.pos.copy(SB); if (Math.random() < dt * 26) flame(SB, 0, 0, 0.55, true); }
    }
    else { s.mesh.scale.setScalar(0.55 + Math.sin(s.life * 40) * 0.08); if (s.light) s.light.pos.copy(SB); if (Math.random() < dt * 30) flame(SB, 0, 0, 0.5, true); }
  }
  for (let i = FX.length - 1; i >= 0; i--) {
    const e = FX[i]; e.t += dt; const k = e.t / e.life;
    if (k >= 1) { scene.remove(e.m); e.m.material.dispose(); FX.splice(i, 1); continue; }
    e.m.position.x += e.vx * dt; e.m.position.y += e.vy * dt; e.m.position.z += e.vz * dt; e.vx *= 1 - dt * 2; e.vz *= 1 - dt * 2;
    e.m.scale.setScalar(lerp(e.s0, e.s1, k)); e.m.material.opacity = 1 - k * k;
  }
}
function clearShots() { for (let i = SHOTS.length - 1; i >= 0; i--) dropShot(i); for (const e of FX) { scene.remove(e.m); e.m.material.dispose(); } FX.length = 0; }

// ---------------- population ----------------
const MAXZ = () => (G.light.night > 0.5 ? 30 : 26);
const ZONE = {
  cave: [['peasant', 0.55], ['guard', 0.3], ['monk', 0.15]],
  cave_deep: [['cryptreaver', 30], ['berserker', 25], ['ashfiend', 25], ['dreadknight', 20]],
  cave_boss: [['cavetroll', 50], ['barrowlord', 50]],
  basement: [['dreadknight', 35], ['cryptreaver', 35], ['plagueknight', 30]],
  basement_boss: [['castellan', 50], ['jailer', 50]],
  mine_shaft: [['miner', 32], ['skelminer', 32], ['berserker', 16], ['dreadknight', 10], ['cryptreaver', 10]],
  mine_deep: [['skelminer', 24], ['cryptreaver', 24], ['dreadknight', 20], ['ashfiend', 16], ['plagueknight', 16]],
  mine_foreman: [['foreman', 100]],
  silkwood: [['silkhusk', 55], ['silkknight', 45]],
  castle_marshal: [['marshal', 100]],
  dungeon_guard: [['dreadknight', 28], ['cryptreaver', 22], ['plagueknight', 16], ['berserker', 14], ['ashfiend', 10], ['guard', 5], ['archer', 5]],
  city: [['peasant', 0.85], ['guard', 0.15]],
  guard: [['guard', 0.7], ['peasant', 0.3]],
  blacksmith: [['blacksmith', 1]],
  church: [['monk', 0.75], ['peasant', 0.25]],
  grave: [['peasant', 0.6], ['monk', 0.4]],
  village: [['peasant', 1]],
  farm: [['peasant', 1]],
  wild: [['peasant', 1]],
};
const CHANCE = { city: 0.75, guard: 0.85, blacksmith: 1, church: 0.9, grave: 0.85, village: 0.7, farm: 0.6, wild: 0.3, cave: 0.85, cave_deep: 0.95, cave_boss: 1, basement: 0.95, basement_boss: 1, mine_shaft: 0.9, mine_deep: 0.92, mine_foreman: 1, silkwood: 0.95, castle_marshal: 1, dungeon_guard: 0.92 };
let spawnT = 0;
function pickType(zone) {
  // after dark the graveyards give up older dead than the plague's
  if (zone === 'grave' && G.light.night > 0.5 && FOE_KINDS().includes('skeleton')) { const k = Math.random(); if (k < 0.3) return 'skeleton'; if (k < 0.42) return 'archer'; }
  const L = ZONE[zone] || ZONE.city; return wpick(L, Math.random);
}
// ---------------- dens: where the living foes gather, read from the world plan ----------------
// graveyards and ruins (the barrow-dead, at night), ruins and forest camps (goblin packs), the old stones (imps at night,
// and one fiend), high ground (dwarf holds, an ogre), bridges (trolls). Each den sends out its band when the player comes
// within 45-95 m and, once the band is killed, refills some minutes later.
let DENS = null, densSeed = null;
const FOE_CAP = 16;
// dens are planned per region (the world has no end), from the region's own places and ground, and kept once made
const DENR = new Map();
function regionDens(rec) {
  const out = [], sites = rec.sites, r = rng(((W.seed | 0) ^ 0x5f3a) + rec.ri * 7919 + rec.rj * 104729), rand = (n) => Math.floor(r() * n);
  const towns = sites.filter((s) => ['city', 'town', 'village', 'abbey', 'castle', 'farm'].includes(s.kind));
  const lonely = (x, z, m) => towns.every((t) => Math.hypot(t.x - x, t.z - z) > (t.r || 30) + m);
  const ok = (x, z) => !isWater(x, z);
  const mix = (L, n) => { const o = []; for (let i = 0; i < n; i++) o.push(L[rand(L.length)]); return o; };
  const has = (k) => FOE_KINDS().includes(k);
  const den = (x, z, rr, pick, o = {}) => { if (ok(x, z)) out.push({ x, z, r: rr, pick, next: 0, members: [], lost: 0, ...o }); };
  const spaced = (x, z, m) => out.every((d) => Math.hypot(d.x - x, d.z - z) > m);
  // now and then a fiend at the old stones
  const st = sites.find((s) => s.kind === 'stones');
  const hasDemon = !!(st && has('demon') && r() < 0.4);
  if (hasDemon) den(st.x + 4, st.z + 4, 2, (n) => (n > 0.55 ? ['demon'] : null), { elite: true, tag: 'fiend' });
  for (const s of sites) {
    if (s.kind === 'graves' && has('skeleton')) {
      const reaver = r() < 0.22;
      den(s.x, s.z, s.r * 0.6, (n) => (n > 0.45 ? (reaver ? ['cryptreaver', 'skeleton', 'skeleton'] : mix(['skeleton', 'skeleton', 'archer'], 3 + rand(2))) : null), { tag: 'graves' });
    }
    if (s.kind === 'ruin') {
      const knight = r() < 0.25 ? (r() < 0.55 ? 'dreadknight' : 'plagueknight') : null;
      if (knight) den(s.x, s.z, 1, (n) => (n > 0.45 ? [knight] : null), { tag: 'ruin' });
      else den(s.x, s.z, s.r * 0.7, (n) => (n > 0.45 && has('skeleton') ? mix(['skeleton', 'archer', 'skeleton'], 2 + rand(2)) : has('goblin') ? mix(['goblin'], 3 + rand(3)) : null), { tag: 'ruin' });
    }
    if (s.kind === 'stones' && has('imp')) {
      const ash = !(hasDemon && s === st) && has('demon') && r() < 0.25;
      den(s.x, s.z, s.r * 0.8, (n) => (n > 0.4 ? (ash ? ['ashfiend', 'imp', 'imp'] : mix(['imp'], 3 + rand(3))) : null), { tag: 'stones' });
    }
    if ((s.kind === 'hunters' || s.kind === 'lodge') && has('goblin')) for (let k = 0; k < 10; k++) { const a = r() * 6.28, x = s.x + Math.cos(a) * (28 + r() * 20), z = s.z + Math.sin(a) * (28 + r() * 20); if (forestAt(x, z) > 0.5 && ok(x, z)) { den(x, z, 6, () => mix(['goblin'], 3 + rand(3)), { tag: 'camp' }); break; } }
  }
  // goblin camps deep in the woods, dwarf holds and an ogre on the high ground
  const cand = [];
  for (let i = 0; i < 300; i++) { const x = rec.x0 + 40 + r() * (REGION - 80), z = rec.z0 + 40 + r() * (REGION - 80); cand.push({ x, z, h: natural(x, z), f: forestAt(x, z) }); }
  if (has('goblin')) {
    const wood = cand.filter((c) => c.f > 0.62);
    for (let i = wood.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [wood[i], wood[j]] = [wood[j], wood[i]]; }
    for (const c of wood) { if (out.filter((d) => d.tag === 'camp').length >= 3) break; if (lonely(c.x, c.z, 90) && spaced(c.x, c.z, 140)) den(c.x, c.z, 7, () => mix(['goblin'], 3 + rand(4)), { tag: 'camp' }); }
  }
  const high = cand.filter((c) => lonely(c.x, c.z, 110) && c.h > 25).sort((a, b) => b.h - a.h);
  if (has('dwarf')) for (const c of high) {
    if (out.filter((d) => d.tag === 'hold').length >= 2) break;
    if (spaced(c.x, c.z, 180)) {
      const zerk = r() < 0.3;
      den(c.x, c.z, 6, () => (zerk ? ['berserker', 'dwarf', 'dwarf'] : mix(['dwarf'], 2 + rand(2))), { tag: 'hold' });
    }
  }
  if (has('ogre') && r() < 0.5) for (const c of high.slice(4)) { if (out.some((d) => d.tag === 'ogre')) break; if (spaced(c.x, c.z, 160)) den(c.x, c.z, 3, () => ['ogre'], { elite: true, tag: 'ogre' }); }
  // a troll under some of the bridges
  if (has('ogre')) for (const b of sites.filter((s) => s.kind === 'bridge').slice(0, 2)) { if (r() < 0.6) for (const [x, z] of [b.a, b.b]) { if (ok(x, z)) { den(x, z, 2, () => ['troll'], { elite: true, tag: 'troll' }); break; } } }
  return out;
}
function buildDens() {
  if (densSeed !== W.seed) { DENR.clear(); densSeed = W.seed; }
  const P = G.player, ri = Math.floor(P.pos.x / REGION), rj = Math.floor(P.pos.z / REGION), L = [];
  for (let j = rj - 1; j <= rj + 1; j++) for (let i = ri - 1; i <= ri + 1; i++) {
    const rec = regionRec(i, j); if (rec.roads !== true) continue;
    let d = DENR.get(rec.key); if (!d) DENR.set(rec.key, (d = regionDens(rec)));
    L.push(...d);
  }
  DENS = L; DENS.at = ri + ',' + rj;
}
function updateDens(initial) {
  if (!W.plan || !FOE_KINDS().length) return;
  if (!DENS || densSeed !== W.seed || DENS.at !== Math.floor(P.pos.x / REGION) + ',' + Math.floor(P.pos.z / REGION) || DENS.length === 0) buildDens();
  const night = G.light.night;
  let foes = 0; for (const z of G.zombies) if (z.foe && !z.dead && !z.T.elite) foes++;
  for (const d of DENS) {
    if (d.members.length) {
      d.members = d.members.filter((z) => !z.dead && G.zombies.includes(z));
      if (!d.members.length) d.next = G.t + (d.lost ? (d.elite ? 1800 : 240 + Math.random() * 200) : 15);
      continue;
    }
    if (d.next > G.t) continue;
    const dist = Math.hypot(d.x - P.pos.x, d.z - P.pos.z);
    if (dist > 95 || dist < (initial ? 30 : 45)) continue;
    const list = d.pick(night); if (!list) continue;
    if (!d.elite && foes + list.length > FOE_CAP) continue;
    d.lost = 0;
    for (const t of list) {
      for (let k = 0; k < 10; k++) {
        const a = Math.random() * 6.28, rr = Math.random() * d.r, x = d.x + Math.cos(a) * rr, z = d.z + Math.sin(a) * rr;
        if (navBlocked(x, z) || isWater(x, z)) continue;
        const zo = new Zombie(t, x, z, null); zo.den = d; d.members.push(zo); G.zombies.push(zo); foes++; break;
      }
    }
    if (!d.members.length) d.next = G.t + 60;
  }
}
export const foeDens = () => DENS;
export function spawnAround(initial) {
  if (initial) try { updateDens(true); } catch (e) { console.warn('dens', e); }
  // guaranteed boss & landmark guardian spawns (watchtower basements, deep caves, town/city blacksmith forges) bypass MAXZ cap
  for (const s of W.spawns) {
    if ((!s.boss && !s.guaranteed) || s.next > G.t) continue;
    const bossId = spawnBossId(s);
    if (bossId && slain(bossId)) continue;
    const d = Math.hypot(s.x - P.pos.x, s.z - P.pos.z);
    const mn = s.boss ? 6 : (initial ? 14 : 22);
    if (d < mn || d > 95) continue;
    if (G.zombies.some((z) => z.spawn === s)) continue;
    s.next = G.t + 25;
    G.zombies.push(new Zombie(pickType(s.zone), s.x, s.z, s));
  }
  const max = MAXZ();
  const alive = G.zombies.filter((z) => !z.dead).length;
  if (alive >= max) return;
  const cand = [];
  for (const s of W.spawns) {
    if (s.boss || s.guaranteed || s.next > G.t) continue;
    const d = Math.hypot(s.x - P.pos.x, s.z - P.pos.z);
    const mn = initial ? 22 : s.indoor ? 24 : 42;
    if (d < mn || d > 95) continue;
    if (G.zombies.some((z) => z.spawn === s)) continue;
    cand.push(s);
  }
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  let n = max - alive; if (!initial) n = Math.min(n, 2);
  for (const s of cand) {
    if (n <= 0) break;
    s.next = G.t + 25;
    if (Math.random() > (CHANCE[s.zone] ?? 0.5)) continue;
    const jx = s.y !== undefined ? 0 : (Math.random() - 0.5), jz = s.y !== undefined ? 0 : (Math.random() - 0.5);
    const z = new Zombie(pickType(s.zone), s.x + jx, s.z + jz, s);
    G.zombies.push(z); n--;
  }
}
export function updateZombies(dt) {
  frustum.setFromProjectionMatrix(projM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  if (G.mode === 'play' && !P.dead) buildFlow();
  spawnT -= dt; if (spawnT <= 0 && G.mode === 'play') { spawnT = 1.2; spawnAround(false); updateDens(false); despawn(); }
  updateShots(dt);
  for (const z of G.zombies) z.update(dt);
  if (G.boss) G.boss.update(dt);
  // tidy corpses
  for (let i = G.corpses.length - 1; i >= 0; i--) {
    const c = G.corpses[i]; if (c.player || c.persist || c.t >= 1e12) continue;
    const far = Math.hypot(c.x - P.pos.x, c.z - P.pos.z) > 45;
    if (far && G.t - c.t > 90) {
      if (c.zo) c.zo.dispose(); else c.rig.dispose();
      G.corpses.splice(i, 1);
      if (c.zo) { const zi = G.zombies.indexOf(c.zo); if (zi >= 0) G.zombies.splice(zi, 1); }
    }
  }
  for (let i = G.zombies.length - 1; i >= 0; i--) { const z = G.zombies[i]; if (z.dead && !G.corpses.some((c) => c.zo === z)) { if (z.stT > 1) { z.dispose(); G.zombies.splice(i, 1); } } }
}
function despawn() {
  for (let i = G.zombies.length - 1; i >= 0; i--) {
    const z = G.zombies[i]; if (z.dead) continue;
    const d = Math.hypot(z.pos.x - P.pos.x, z.pos.z - P.pos.z);
    if (d > 115 && !z.alert) { z.dispose(); if (z.spawn && z.spawn.next < 1e11) z.spawn.next = G.t + 20; G.zombies.splice(i, 1); }
  }
}
export function clearZombies() {
  for (const z of G.zombies) z.dispose();
  G.zombies.length = 0;
  clearShots();
  for (const L of DENR.values()) for (const d of L) { d.members = []; d.next = 0; }
  for (let i = G.corpses.length - 1; i >= 0; i--) {
    const c = G.corpses[i];
    if (c.zo) { c.zo.dispose(); G.corpses.splice(i, 1); }
  }
  for (const s of W.spawns) if (s.next < 1e11) s.next = 0;
}

// ---------------- boss ----------------
export function makeBoss() {
  if (G.bossDead) return;
  const b = new Zombie('boss', W.bossAt[0], W.bossAt[1], null); b.yaw = 0; b.active = false; b.alive = true; b.alert = false; b.state = 'idle';
  b.sense = function () { if (this.active && !P.dead) { this.alert = true; this.sees = true; this.lastSeen = { x: P.pos.x, z: P.pos.z }; } else { this.alert = false; this.sees = false; } };
  G.boss = b; b.name = W.castle?.boss || 'Ser Aldric, the Rotted Warden';
}
export function wakeBoss() { const b = G.boss; if (!b || b.dead) return; b.active = true; b.alert = true; b.state = 'chase'; b.stT = 0; b.cd = 1.2; claimBossBar(b, { music: true, prio: 3 }); sfx.bossRoar(); }
export function resetBoss() {
  const b = G.boss; if (!b || b.dead) return;
  b.hp = b.maxHp; b.pos.set(W.bossAt[0], 0, W.bossAt[1]); b.y = groundH(W.bossAt[0], W.bossAt[1]);
  b.active = false; b.alert = false; b.sees = false; b.state = 'idle';
  b.stT = 0; b.cd = 0; b.nextCd = null; b.poiseAcc = 0; b.poiseT = 0; b.after = null; b.lastSeen = null; b.lostT = 0; b.lodAcc = 0;
  b.vel.x = b.vel.z = 0; b.yaw = 0;
  releaseBossBar(b);
}
