import { THREE, G, WATER, clamp, lerp, smooth, wrapA, dampA, damp, emitNoise, msg } from './core.js';
import { camera, addLight, TEX, psx } from './gfx.js';
import { W, groundH, terrainH, surfaceH, floorAt, moveCircle, rayCast, losClear, sameRealm, isIndoor, supportAt, ceilingAt, riverFlow, inCaveAt, caveRay, caveFloorAt, caveSdfAt } from './world.js';
import { Rig, HAT_PART, stepRate, locomotion, CLIPS, kf, layer, deg, strafe, rollPose, backstepPose, hitPose, deathPose, guardBreakPose, landPose, REST_ROLL, clipRoll, plantFeet } from './rig.js';
import { armorSpec } from './rig_defs.js';
import { launch, aimPoint, solveDir, bowMesh, GRAV } from './ranged.js';
import { cloakStandoff, garmentPad } from './outfit.js';
import { ITEMS, mkItem, itemMesh, addTo, itemWeight, wornBag, wornQuiver, backSurface } from './items.js';
import { sfx } from './audio.js';
import { heldMesh, seatHeld, seatShield, heldTick, STYLE_CLIPS, READY2, BOW_REST } from './arms.js';
import { capeStep, capeWake } from './cape.js';
import { hairStep, hairWake } from './hair.js';
import { clearWeb } from './monsters_lib.js';

const FISTS = { name: 'Fists', dmg: 7, reach: 1.25, arc: 90, spd: 1.25, stam: 8, poise: 5, style: 'fist', bs: 2.0 };
const v3 = new THREE.Vector3(), qTmp = new THREE.Quaternion();

export const P = {
  pos: new THREE.Vector3(), y: 0, yaw: 0, vel: { x: 0, z: 0 },
  hp: 100, maxHp: 100, st: 100, maxSt: 100, stDelay: 0,
  bleed: 0, fever: 0, regen: 0, sick: 0,
  crouch: false, crouchK: 0, blocking: false, sprinting: false,
  state: 'move', stT: 0, act: null, queue: null, lock: null, combo: 0,
  eq: { head: null, body: null, legs: null, feet: null, cloak: null, back: null, main: null, off: null, main2: null, off2: null, neck: null, ring1: null, ring2: null },   // main2/off2: the spare loadout
  hot: [null, null, null, null, null],
  torchLit: false, phase: 0, animSpeed: 0, dead: false, inBoss: false, indoor: false,
  coughT: 60, stepT: 0, noiseT: 0, vy: 0, air: false, airK: 0, airT: 0,
};
G.player = P;
export const CAM = { yaw: 0, pitch: 0.28, dist: 4.4, cd: 4.4, pivot: new THREE.Vector3(), look: new THREE.Vector3(), shake: 0 };

let bonusesCache = null, bonusesDirty = true;
export function bonuses() {
  if (!bonusesDirty && bonusesCache) return bonusesCache;
  const b = {
    maxHp: 0, maxSt: 0, hpRegen: 0, stRegen: 0, healMul: 0, armor: 0, poise: 0, blockStab: 0,
    dmgMul: 0, rangedDmgMul: 0, rangedSpdMul: 0, critChance: 0, backstabMul: 0, atkSpdMul: 0,
    poiseDmgMul: 0, atkStamMul: 0, dodgeStamMul: 0, moveSpdMul: 0, iframeBonus: 0, carryCap: 0,
    wearMul: 0, stealthMul: 0, noiseMul: 0, lightRangeMul: 0, burnMul: 0, innateLight: 0,
    bleedRes: 0, feverRes: 0, fireRes: 0, fallRes: 0, lifeSteal: 0, killHeal: 0, lootLuck: 0, lootCond: 0,
  };
  for (const slot of ['ring1', 'ring2', 'neck', 'head', 'body', 'legs', 'feet', 'cloak', 'back', 'off']) {
    const it = P.eq[slot], fx = it && ITEMS[it.t]?.fx;
    if (!fx) continue;
    for (const k in fx) {
      if (k === 'innateLight') b.innateLight = Math.max(b.innateLight, fx[k] || 0);
      else if (k in b) b[k] += fx[k] || 0;
    }
  }
  b.bleedRes = Math.min(0.85, b.bleedRes);
  b.feverRes = Math.min(0.85, b.feverRes);
  b.fireRes = Math.min(0.75, b.fireRes);
  b.fallRes = Math.min(0.85, b.fallRes);
  b.critChance = Math.min(0.65, b.critChance);
  b.atkStamMul = Math.max(-0.4, b.atkStamMul);
  b.dodgeStamMul = Math.max(-0.4, b.dodgeStamMul);
  b.wearMul = Math.max(-0.6, b.wearMul);
  b.stealthMul = Math.max(-0.65, b.stealthMul);
  b.noiseMul = Math.max(-0.7, b.noiseMul);
  b.moveSpdMul = Math.min(0.35, b.moveSpdMul);
  b.atkSpdMul = Math.min(0.35, b.atkSpdMul);
  b.iframeBonus = Math.min(0.22, b.iframeBonus);
  bonusesCache = b;
  bonusesDirty = false;
  return b;
}
G.bonuses = bonuses;
export function carryCap() { return Infinity; }
export function syncEquipStats(preserveHp = false) {
  bonusesDirty = true;
  const b = bonuses();
  P.maxHp = 100 + b.maxHp;
  P.maxSt = 100 + b.maxSt;
  if (!preserveHp) {
    P.hp = Math.min(P.hp, P.maxHp);
    P.st = Math.min(P.st, P.maxSt);
  }
  syncLight();
}
export function onMainEquipChanged() {
  P.draw = 0;
  P.aiming = false;
  if (P.state === 'attack' || P.state === 'reload') {
    P.state = P.air ? 'jump' : 'move';
    P.stT = 0;
    P.act = null;
    P.queue = null;
  }
}
const pNoise = (x, z, r, src) => emitNoise(x, z, r * (1 + bonuses().noiseMul), src, P.y, P.inCave);

let rig, torchLight, flame, flameS = 1;
export const isLight = (it) => !!(it && ITEMS[it.t]?.cat === 'torch');
function syncLight() {
  if (!flame || !torchLight) return;
  const it = P.eq.off, d = isLight(it) ? ITEMS[it.t] : null, b = bonuses();
  flame.position.set(0, 0, d?.flameZ ?? 0.72);
  flameS = d?.flameS ?? 1;
  const on = P.torchLit && !!d;
  flame.visible = on;
  if (on) {
    const col = d.lightCol ?? 0xffa050;
    torchLight.color.setHex(col);
    torchLight.lin.setHex(col);
    torchLight.range = (d.range ?? 13) * (1 + b.lightRangeMul);
    torchLight.int = d.int ?? 1.35;
    torchLight.flicker = d.flicker ?? true;
    torchLight.on = true;
    if (flame.parent) {
      flame.parent.updateWorldMatrix(true, false);
      flame.updateMatrixWorld();
      flame.getWorldPosition(v3);
      torchLight.pos.copy(v3);
      flame.children.forEach((m) => m.scale.set(flameS, flameS, flameS));
    }
  } else if (b.innateLight > 0 && !P.dead) {
    torchLight.color.setHex(0xffd27a);
    torchLight.lin.setHex(0xffd27a);
    torchLight.range = b.innateLight;
    torchLight.int = 0.72;
    torchLight.flicker = false;
    torchLight.on = true;
    torchLight.pos.set(P.pos.x, P.y + 1.35, P.pos.z);
  } else {
    torchLight.on = false;
  }
}
export function initPlayer() {
  rig = new Rig(lookScale(P.look), P.look, null, { cape: true }); P.rig = rig;
  torchLight = addLight(0, 0, 0, 0xffa050, 13, 1.35); torchLight.on = false; torchLight.flicker = true;
  const fm = psx(TEX.glow, { transparent: true, depthWrite: false, side: THREE.DoubleSide, emis: 1.6 });
  const fg = new THREE.PlaneGeometry(0.3, 0.4); fg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16).fill(1), 4));
  flame = new THREE.Group(); for (let i = 0; i < 2; i++) { const m = new THREE.Mesh(fg, fm); m.rotation.y = i * Math.PI / 2; m.position.z = 0; flame.add(m); }
  flame.position.set(0, 0, 0.72); flame.visible = false;
}
export const armor = () => { let a = bonuses().armor; for (const k of ['head', 'body', 'legs', 'feet', 'cloak']) { const it = P.eq[k]; if (it) a += (ITEMS[it.t].armor || 0) * (0.5 + 0.5 * it.cond / 100); } return a; };
export const weapon = () => (P.eq.main ? ITEMS[P.eq.main.t] : FISTS);
export function carried() { let w = 0; for (const k in P.eq) if (P.eq[k]) w += itemWeight(P.eq[k]); return w; }
export const CAP = 28;
export const WEAR = 0.55;
export const WEAPON_WEAR = WEAR / 1.5;

// ---------------- appearance ----------------
export const SKINS = [[0.95, 0.8, 0.68], [0.88, 0.7, 0.57], [0.78, 0.58, 0.44], [0.64, 0.45, 0.32], [0.5, 0.34, 0.23], [0.36, 0.24, 0.16]];
export const HAIRC = [[0.07, 0.06, 0.05], [0.22, 0.15, 0.1], [0.38, 0.25, 0.14], [0.52, 0.24, 0.12], [0.8, 0.65, 0.4], [0.56, 0.54, 0.51], [0.86, 0.85, 0.82]];
export const DEFAULT_FACE = { jawW: 0, chinL: 0, chinZ: 0, noseL: 0, noseW: 0, browH: 0, eyeS: 0, eyeX: 0, cheek: 0, mouthW: 0, lipF: 0 };
export const DEFAULT_LOOK = { name: '', sex: 'm', build: 'average', height: 1, skin: 1, hair: 'short', hairCol: 1, beard: 'stubble', age: 'young', face: { ...DEFAULT_FACE } };
export const normalizeLook = (l) => ({ ...DEFAULT_LOOK, ...(l || {}), face: { ...DEFAULT_FACE, ...(l?.face || {}) } });
export const lookScale = (l) => (l?.height ?? 1) * (l?.sex === 'f' ? 0.955 : 1);
P.look = normalizeLook(DEFAULT_LOOK);
export function lookColors(l) {
  const skin = SKINS[l.skin ?? 1] || SKINS[1], hair = HAIRC[l.hairCol ?? 1] || HAIRC[1];
  const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  return { skin, hair, beard: l.beard === 'stubble' ? mix(skin, hair, 0.42) : hair, brow: [hair[0] * 0.85, hair[1] * 0.85, hair[2] * 0.85], eye: [0.1, 0.08, 0.06], mouth: [skin[0] * 0.9 + 0.04, skin[1] * 0.74, skin[2] * 0.72] };
}
// a new body for the player (and their future corpses)
export function setLook(look) {
  P.look = normalizeLook(look);
  if (rig) { const vis = rig.root.visible; rig.dispose(); rig = new Rig(lookScale(P.look), P.look, null, { cape: true }); rig.root.visible = vis; P.rig = rig; dressPlayer(); }
}
export function dressPlayer(r = rig, eq = P.eq) {
  const col = (it, fb) => (it ? ITEMS[it.t].col : fb);
  const L = lookColors(r.look || P.look), SKIN = L.skin, female = (r.look || P.look).sex === 'f';
  const body = col(eq.body, female ? [0.82, 0.78, 0.68] : SKIN), legs = col(eq.legs, [0.75, 0.7, 0.6]);
  const ck = eq.cloak && ITEMS[eq.cloak.t];
  r.paint({ ...L, body, arms: eq.body || female ? body : SKIN, fore: armorSpec(eq.body?.t).longSleeve ? body : SKIN, legs, legs2: legs, feet: col(eq.feet, SKIN), hood: eq.head && HAT_PART[eq.head.t] ? ITEMS[eq.head.t].col : undefined, cloak: ck?.col, cloak2: ck?.col2 });
  r.setOutfit({ eq });
  const att = (slot, it, bone, fn) => { if (!it) { r.attach(slot, null); return; } const m = itemMesh(it.t); fn(m); r.attach(slot, m, bone); };
  const md = eq.main && ITEMS[eq.main.t], rk = md?.ranged, two = !!md?.two;
  if (r === rig) { P.bowMesh = null; P.xbMesh = null; P.meleeMesh = null; }
  if (rk === 'bow') { const m = r === rig ? bowMesh(eq.main.t) : itemMesh(eq.main.t); r.seat(m, 'l'); r.attach('main', m, 'lHand'); if (r === rig) P.bowMesh = m; }
  else if (rk === 'xbow') {
    // the fist round the tiller behind the lock; it turns there from carried (tiller through the fist) to aimed
    const m = itemMesh(eq.main.t), g = r.seat(new THREE.Group(), 'r'); m.position.z = XB_HOLD; g.add(m); r.attach('main', g, 'rHand');
    if (r === rig) { P.xbMesh = g; const bolt = itemMesh('bolt'); bolt.scale.setScalar(0.9); bolt.position.set(0, 0.05, 0.12); bolt.name = 'bolt'; m.add(bolt); }
  }
  else if (eq.main) {
    const m = seatHeld(heldMesh(eq.main.t), eq.main.t, r); r.attach('main', m, 'rHand'); if (r === rig) P.meleeMesh = m;
  } else r.attach('main', null);
  // the bag on the back sits on any cloak; a shield slung on the back goes over both
  const so = cloakStandoff(eq), bag = eq.back && ITEMS[eq.back.t] ? wornBag(r, eq.back.t, so, garmentPad(eq)) : null;
  const outside = bag ? bag.out : backSurface(r) - (so || garmentPad(eq));
  // a bow or a two-hander needs the off hand: a shield goes on the back (over any pack), arrows/bolts ride in a hip quiver, a light hangs at the hip
  if (eq.off && ITEMS[eq.off.t].cat === 'ammo') r.attach('off', wornQuiver(r, eq.off.t, eq), 'hips');
  else if ((rk === 'bow' || two) && eq.off && ITEMS[eq.off.t].cat === 'shield') att('off', eq.off, 'chest', (m) => { m.position.set(0, 0.02, outside - 0.012 + (m.geometry.boundingBox?.min.z ?? -0.02)); m.rotation.set(0, Math.PI, 0.3); });
  else if ((rk === 'bow' || two) && eq.off) att('off', eq.off, 'hips', (m) => {
    if (ITEMS[eq.off.t].hang) { m.position.set(0.22, -0.02, -0.04); m.rotation.set(-Math.PI / 2, 0, 0.15); }
    else { m.position.set(0.2, -0.02, -0.06); m.rotation.set(Math.PI / 2, 0, 0.3); }
    if (r === rig && isLight(eq.off)) m.add(flame);
  });
  else if (eq.off && ITEMS[eq.off.t].cat === 'shield') r.attach('off', seatShield(r, itemMesh(eq.off.t), eq.off.t), 'lHand');
  else att('off', eq.off, 'lHand', (m) => { r.seat(m, 'l', ITEMS[eq.off.t].hold || 0); if (r === rig && isLight(eq.off)) m.add(flame); });
  if (r === rig) syncEquipStats();
  att('head', eq.head && !HAT_PART[eq.head.t] ? eq.head : null, 'head', () => {});
  r.attach('back', bag ? bag.mesh : null, 'chest');
}

// ---------------- spawn / respawn ----------------
export function startKit() {
  for (const k in P.eq) P.eq[k] = null;
  P.eq.body = mkItem('ragtunic', { cond: 60 }); P.eq.legs = mkItem('ragtrousers', { cond: 55 }); P.eq.feet = mkItem('turnshoes', { cond: 50 });
  addTo(P.eq.body.cargo, mkItem('rag', { q: 2 })); addTo(P.eq.body.cargo, mkItem('apple'));
  addTo(P.eq.legs.cargo, mkItem('map'));
  addTo(P.eq.body.cargo, mkItem('candle', { fuel: 0.85 }));
  P.hot = [null, null, null, null, null];
  const candle = P.eq.body.cargo.items.find((i) => i.t === 'candle'); const rag = P.eq.body.cargo.items.find((i) => i.t === 'rag'); const ap = P.eq.body.cargo.items.find((i) => i.t === 'apple');
  P.hot[0] = rag?.id ?? null; P.hot[1] = ap?.id ?? null; P.hot[2] = candle?.id ?? null;
  syncEquipStats();
}
export function spawnPlayer(at) {
  bonusesDirty = true;
  const sp = at || W.playerSpawns[Math.floor(Math.random() * W.playerSpawns.length)];
  P.pos.set(sp[0], 0, sp[1]);
  if (sp && sp.length >= 3 && Number.isFinite(sp[2])) {
    const gh = groundH(sp[0], sp[1], sp[2]);
    P.y = Math.abs(gh - sp[2]) > 3 ? sp[2] : gh;
  } else {
    P.y = groundH(sp[0], sp[1]);
  }
  P.pos.y = P.y;
  P.vel.x = 0; P.vel.z = 0;
  P.hp = P.maxHp; P.st = P.maxSt; P.stDelay = 0; P.bleed = 0; P.fever = 0; P.regen = 0; P.sick = 0;
  P.state = 'move'; P.stT = 0; P.act = null; P.buff = null; P.combo = 0; P.lastAtkEnd = -9; P.lastShot = 0; P.recoil = 0; P.throwT = null; P.drownT = 0;
  P.useT = 0; P.useDur = 0; P.useDone = false; P.useFn = null; P.useClip = null;
  P.dead = false; P.lock = null; P.air = false; P.vy = 0; P.airK = 0; P.airKv = 0; P.airT = 0; P.airVy = 0;
  P.queue = null; P.draw = 0; P.aiming = false; P.aimK = 0; P.torchLit = false; P.blocking = false; P.sprinting = false;
  P.crouch = false; P.crouchK = 0; P.crouchKv = 0; P.sprintK = 0; P.runK = 0; P.runKv = 0; P.animSpeed = 0; P.stepT = 0; P.noiseT = 0;
  P.gripK = P.eq.main && ITEMS[P.eq.main.t]?.two ? 1 : 0;
  P.inBoss = false; P.inCave = inCaveAt(P.pos.x, P.pos.z, P.y); G.inCave = P.inCave;
  P.indoor = P.inCave || isIndoor(P.pos.x, P.pos.z, P.y + 1); P.wading = false;
  P.yaw = Math.atan2(-sp[0], -sp[1]);
  CAM.yaw = P.yaw + Math.PI; CAM.pitch = 0.25; CAM.shake = 0; CAM.cavePitchOff = 0; CAM.yawTarget = undefined; CAM.cd = CAM.dist;
  CAM.pivot.set(P.pos.x, P.y + 1.55, P.pos.z);
  poseKey = ''; blendT = 9;
  clearWeb();
  dressPlayer();
}

// ---------------- combat helpers ----------------
function attackClip(heavy) {
  const w = weapon();
  if (w.style === 'fist') return heavy ? 'punchR' : (P.combo % 2 ? 'punchL' : 'punchR');
  const sc = STYLE_CLIPS[w.style]; if (sc) return heavy ? sc[2] : sc[P.combo % 2];
  if (heavy) return w.style === 'thrust' ? 'heavyThrust' : 'heavy';
  if (w.style === 'thrust') return 'thrust';
  return P.combo % 2 ? 'slash2' : 'slash1';
}
function startAttack(heavy) {
  const w = weapon(), b = bonuses(); const cost = w.stam * (heavy ? 1.6 : 1) * (1 + b.atkStamMul);
  if (P.st <= 0) return false;
  if (P.state !== 'attack' && G.t - (P.lastAtkEnd ?? -9) > 0.5) P.combo = 0;
  const clip = CLIPS[attackClip(heavy)];
  P.state = 'attack'; P.stT = 0;
  P.act = { clip, heavy, dur: clip.dur / w.spd / (1 + b.atkSpdMul), hit: new Set(), name: attackClip(heavy), swung: false };
  P.st -= cost; P.stDelay = 0.75;
  P.combo++;
  // allow a quick turn at the start
  return true;
}
// ---------------- weapon skills (LT / R) ----------------
// Each kind of weapon has one: a costlier move built on its own swings, with something the plain attacks lack.
const SKILLS = {
  lunge: { name: 'Lunging Strike', cost: 1.7, dmg: 1.45, poise: 2, lunge: 3.4 },
  warcry: { name: 'Warcry', cost: 1.2, roar: true, buff: { dmg: 1.3, t: 20 } },
  flurry: { name: 'Flurry', cost: 1.6, dmg: 0.75, poise: 0.8, chain: 3, speed: 1.75 },
  charge: { name: 'Charge', cost: 1.9, dmg: 1.55, poise: 2.5, lunge: 5.5, heavy: true },
  slam: { name: 'Ground Slam', cost: 2, dmg: 1.25, poise: 3.2, heavy: true, aoe: 3.4 },
  whirl: { name: 'Whirlwind', cost: 2, dmg: 1.35, poise: 2.2, spin: true, arc: 360 },
  reap: { name: 'Sweeping Reap', cost: 1.8, dmg: 1.25, poise: 2.2, arc: 300, reach: 1.2, second: true },
  barge: { name: 'Shoulder Barge', cost: 1.5, dmg: 0.9, poise: 4, lunge: 3.6 },
};
function skillOf() {
  if (rangedDef()) return null;
  const w = weapon(), id = P.eq.main ? P.eq.main.t : 'fist';
  if (w.skill) return w.skill;
  if (w.style === 'fist') return 'barge';
  if (/axe|hatchet/.test(id) && w.style === 'slash') return 'warcry';
  if (w.style === 'thrust') return /dagger|knife/.test(id) ? 'flurry' : 'charge';
  return { slash: 'lunge', blunt: 'slam', great: 'whirl', greataxe: 'whirl', greatclub: 'slam', pole: 'reap', pike: 'charge', staff: 'whirl', flail: 'whirl' }[w.style] || 'lunge';
}
function startSkill() {
  const k = skillOf(); if (!k) { msg('No skill with this weapon'); return false; }
  const S = SKILLS[k], w = weapon(), b = bonuses();
  if (P.st <= 0) return false;
  const sc = STYLE_CLIPS[w.style];
  const name = S.roar ? 'fRoar' : S.spin ? ({ great: 'whirlGreat', greataxe: 'whirlGreat', greatclub: 'whirlGreat', flail: 'whirlFlail', staff: 'whirlStaff' }[w.style] || (sc ? sc[0] : attackClip(false))) : S.second && sc ? sc[1] : S.heavy || S.lunge ? attackClip(true) : attackClip(false);
  const clip = CLIPS[name];
  P.state = 'attack'; P.stT = 0; P.combo = 0;
  P.act = { clip, heavy: !!S.heavy, dur: (S.roar ? 1.4 : clip.dur / w.spd) * (S.slow || 1) / (S.speed || 1) / (1 + b.atkSpdMul), hit: new Set(), name, swung: false, skill: S, chain: S.chain || 1, spinYaw0: P.yaw };
  if (S.spin) P.act.win = clip.act || [0.24, 0.72];
  P.st -= w.stam * S.cost * (1 + b.atkStamMul); P.stDelay = 0.9;
  if (!G.skillSeen?.[k]) { (G.skillSeen || (G.skillSeen = {}))[k] = true; msg(S.name, '#e0c070'); }
  return true;
}
// ---------------- the spare loadout (Diablo II's weapon swap) ----------------
// Both hands trade places with the spare set. Not mid-swing, mid-roll or swimming; a lit torch put away goes out.
export function swapLoadout() {
  if (P.dead || !['move', 'use', 'land'].includes(P.state)) return false;
  const e = P.eq;
  if (!e.main2 && !e.off2 && !e.main && !e.off) return false;
  if (isLight(e.off) && P.torchLit) { P.torchLit = false; syncLight(); sfx.torch(false); }
  [e.main, e.main2] = [e.main2, e.main]; [e.off, e.off2] = [e.off2, e.off];
  P.blocking = false; P.aiming = false; P.draw = 0; P.combo = 0;
  dressPlayer(); sfx.pickup(); G.hudDirty = true; G.invRefresh && G.invRefresh();
  msg(e.main ? ITEMS[e.main.t].name + (e.off ? ' and ' + ITEMS[e.off.t].name : '') : e.off ? ITEMS[e.off.t].name : 'Bare hands');
  return true;
}
function startJump() {
  if (P.air || P.st <= 0) return false;
  const md = moveDir();
  P.state = 'jump'; P.stT = 0; P.act = { dur: 1 }; P.air = true; P.airT = 0;
  P.vy = 6.4; P.blocking = false; P.crouch = false;
  if (md) { const sp = Math.max(Math.hypot(P.vel.x, P.vel.z), 4.2); P.vel.x = md.x * sp; P.vel.z = md.z * sp; P.yaw = Math.atan2(md.x, md.z); }
  P.st -= 14; P.stDelay = 0.7;
  sfx.whoosh(0.45); pNoise(P.pos.x, P.pos.z, 6);
  return true;
}
function startRoll() {
  if (P.st <= 0) return false;
  const md = moveDir(), b = bonuses();
  P.blocking = false;
  if (!md) { P.state = 'backstep'; P.stT = 0; P.act = { dur: 0.48, dir: { x: -Math.sin(P.yaw), z: -Math.cos(P.yaw) } }; P.st -= 12 * (1 + b.dodgeStamMul); P.stDelay = 0.6; sfx.whoosh(0.5); pNoise(P.pos.x, P.pos.z, 6); return true; }
  P.yaw = Math.atan2(md.x, md.z);
  P.state = 'roll'; P.stT = 0; P.act = { dur: 0.74, dir: md, heavyLoad: false };
  P.st -= 20 * (1 + b.dodgeStamMul); P.stDelay = 0.65;
  sfx.whoosh(0.8); pNoise(P.pos.x, P.pos.z, 8);
  return true;
}
function moveDir() {
  const mx = G.input.move.x, my = G.input.move.y; const l = Math.hypot(mx, my); if (l < 0.15) return null;
  const fx = -Math.sin(CAM.yaw), fz = -Math.cos(CAM.yaw), rx = Math.cos(CAM.yaw), rz = -Math.sin(CAM.yaw);
  const dx = rx * mx + fx * my, dz = rz * mx + fz * my, d = Math.hypot(dx, dz) || 1;
  return { x: dx / d, z: dz / d, mag: Math.min(1, l) };
}
function iframes() {
  const ib = bonuses().iframeBonus;
  if (P.state === 'roll') { const t = P.stT / P.act.dur; return t > 0.06 && t < Math.min(0.85, (P.act.heavyLoad ? 0.42 : 0.6) + ib); }
  if (P.state === 'backstep') { const t = P.stT / P.act.dur; return t > 0.05 && t < Math.min(0.85, 0.5 + ib); }
  return P.state === 'fog' || P.state === 'dead';
}
export function hurtPlayer(dmg, src, o = {}) {
  if (P.dead || G.mode !== 'play') return 'none';
  if (iframes()) return 'dodge';
  const b = bonuses();
  const dx = src.x - P.pos.x, dz = src.z - P.pos.z; const ang = Math.abs(wrapA(Math.atan2(dx, dz) - P.yaw));
  if (P.blocking && ang < 1.35 && !o.unblockable) {
    const wd = P.eq.main && ITEMS[P.eq.main.t], offIt = P.eq.off && !wd?.two ? P.eq.off : null, off = offIt ? ITEMS[offIt.t] : null;
    const hasOffBlock = !!(off && off.block != null);
    const shCf = hasOffBlock ? 0.65 + 0.35 * (offIt.cond ?? 100) / 100 : 1;
    let block = hasOffBlock ? off.block * shCf : wd ? wd.guard?.[0] ?? 0.45 : 0.15;
    if (o.over) block *= 0.3;
    const stab = (hasOffBlock ? (off.stab ?? 5) * shCf : wd ? wd.guard?.[1] ?? 22 : 5) + b.blockStab;
    const stabMul = Math.max(0.18, 1.55 - stab / 70);
    if (o.dragonfire) {
      const fireWard = !!(off && off.fireBlock);
      if (fireWard) {
        P.st -= (dmg * stabMul + 4) * 0.35; P.stDelay = 0.9;
        sfx.clang(); CAM.shake = 0.12;
        G.sparks?.(P.pos.x, P.y + 1.2, P.pos.z, 10);
        if (hasOffBlock) offIt.cond = Math.max(0, offIt.cond - 0.25 * WEAR * (1 + b.wearMul));
        if (P.st < 0) { P.st = 0; P.state = 'guardbreak'; P.stT = 0; P.act = { dur: 1.0 }; P.blocking = false; applyDamage(dmg * 0.6, o); msg('Guard broken', '#d9963f'); return 'break'; }
        applyDamage(dmg * 0.04, o, { blocked: true });
        knock(-dx, -dz, 0.12);
        return 'block';
      }
      block = Math.min(block, 0.25);
    }
    P.st -= dmg * stabMul + 4; P.stDelay = 0.9;
    sfx.clang(); CAM.shake = 0.15;
    if (hasOffBlock) offIt.cond = Math.max(0, offIt.cond - 0.4 * WEAR * (1 + b.wearMul));
    if (P.st < 0) { P.st = 0; P.state = 'guardbreak'; P.stT = 0; P.act = { dur: 1.0 }; P.blocking = false; applyDamage(dmg * 0.6, o); msg('Guard broken', '#d9963f'); return 'break'; }
    applyDamage(dmg * (1 - block), o, { blocked: true });
    knock(-dx, -dz, 0.25);
    return 'block';
  }
  applyDamage(dmg, o);
  const poise = armor() * 0.9 + b.poise;
  const hyper = P.state === 'attack' && P.act.heavy && P.stT / P.act.dur > 0.3 && P.stT / P.act.dur < 0.65;
  // fire ticks burn without staggering; only a big blast knocks you off your feet
  if (o.fire && !o.heavy) { knock(-dx, -dz, 0.12); return 'hit'; }
  if (!P.dead && !hyper && (dmg > poise * 0.6 || o.heavy)) { P.state = 'hit'; P.stT = 0; P.act = { dur: o.heavy ? 0.75 : 0.42, heavy: o.heavy }; P.blocking = false; }
  knock(-dx, -dz, o.heavy ? 1.6 : 0.5);
  return 'hit';
}
function knock(dx, dz, amt) { const l = Math.hypot(dx, dz) || 1; P.vel.x += dx / l * amt * 6; P.vel.z += dz / l * amt * 6; }
function applyDamage(dmg, o = {}, opts = false) {
  const blocked = typeof opts === 'boolean' ? opts : !!opts?.blocked;
  const trueDmg = typeof opts === 'object' && !!opts?.trueDmg;
  const a = armor(), b = bonuses(); const red = trueDmg ? 1 : 1 - a / (a + 55);
  let d = dmg * red;
  if (o.fire && b.fireRes > 0) d *= (1 - b.fireRes);
  P.hp -= d;
  if (d >= 0.5) {
    G.hurtFlash = Math.min(1, (G.hurtFlash || 0) + d / 25);
    CAM.shake = Math.max(CAM.shake, 0.12 + d / 120);
    if (G.dmgNum) G.dmgNum(P.pos.x, P.y + 1.95, P.pos.z, String(Math.round(d)), blocked ? 'block' : 'hurt');
    sfx.hurt();
  }
  if (!blocked && !trueDmg) {
    for (const k of ['body', 'head', 'legs']) if (P.eq[k]) P.eq[k].cond = Math.max(0, P.eq[k].cond - 1.2 * WEAR * (1 + b.wearMul));
    if (o.bleed !== 0 && Math.random() < (o.bleed ?? 0.32) * (1 - Math.min(0.7, a / 45)) * (1 - b.bleedRes)) { P.bleed = Math.min(3, P.bleed + 1); msg('You are bleeding', '#cc4d33'); }
    if (o.infect && !P.fever && Math.random() < o.infect * (1 - b.feverRes)) { P.fever = 1; msg('The wound festers. Rot-fever.', '#9bbf6a'); }
  }
  if (P.hp <= 0) die();
}
function die() {
  P.hp = 0; P.dead = true; P.state = 'dead'; P.stT = 0; P.lock = null; P.blocking = false; P.torchLit = false; syncLight();
  sfx.death();
  G.onPlayerDeath && G.onPlayerDeath();
}

// ---------------- hit detection (player -> enemies) ----------------
function swingHits() {
  const w = weapon(), a = P.act, heavy = a.heavy, b = bonuses();
  const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
  const S = a.skill, arc = S && S.arc ? S.arc : w.arc;
  const reach = w.reach * (heavy ? 1.08 : 1) * (S && S.reach || 1);
  const bestByRoot = new Map();
  for (const z of G.targets()) {
    const root = z.d || z;
    if (z.dead || z.rangedOnly || root.dead || a.hit.has(root)) continue;
    const dx = z.pos.x - P.pos.x, dz = z.pos.z - P.pos.z, d = Math.hypot(dx, dz);
    if (d - z.rad > reach || Math.abs(z.y - P.y) > 2) continue;
    const ang = Math.acos(clamp((dx * fx + dz * fz) / (d || 1), -1, 1));
    if (arc < 360 && ang > (arc / 2) * Math.PI / 180 + (d < 0.9 ? 0.8 : 0.1)) continue;
    if (!losClear(P.pos.x, P.y + 1.2, P.pos.z, z.pos.x, z.y + 1.2, z.pos.z)) continue;
    const prev = bestByRoot.get(root);
    if (!prev || (z.mul ?? 1) > (prev.z.mul ?? 1)) bestByRoot.set(root, { z, dx, dz });
  }
  for (const [root, { z, dx, dz }] of bestByRoot) {
    a.hit.add(root);
    const cf = P.eq.main ? 0.55 + 0.45 * P.eq.main.cond / 100 : 1;
    let dmg = w.dmg * cf * (heavy ? 1.55 : 1) * (a.air ? 1.15 : 1) * (S ? S.dmg || 1 : 1) * (P.buff && G.t < P.buff.until ? P.buff.dmg : 1) * (1 + b.dmgMul) * (0.92 + Math.random() * 0.16);
    let poise = w.poise * (heavy ? 2.3 : 1) * (S ? S.poise || 1 : 1) * (1 + b.poiseDmgMul);
    const behind = Math.abs(wrapA(Math.atan2(-dx, -dz) - z.yaw)) > 2.0;
    const back = !z.alert && behind && z.type !== 'boss' && root.type !== 'boss';
    if (back) { dmg *= (w.bs || 2.4) * 1.25 * (1 + b.backstabMul); poise *= 3; }
    const crit = b.critChance > 0 && Math.random() < b.critChance;
    if (crit) { dmg *= 1.65; poise *= 1.3; G.sparks && G.sparks(z.pos.x, z.y + 1.2 * (z.rig?.scale || 1), z.pos.z, 10); }
    const wasDead = root.dead;
    z.takeHit(dmg, poise, P.pos, { heavy: heavy || !!(S && S.poise >= 2), back, crit, ap: w.ap, over: w.over });
    if (b.lifeSteal > 0) P.hp = Math.min(P.maxHp, P.hp + b.lifeSteal);
    if (!wasDead && root.dead && b.killHeal > 0) P.hp = Math.min(P.maxHp, P.hp + b.killHeal);
    if (P.eq.main) P.eq.main.cond = Math.max(0, P.eq.main.cond - (heavy ? 0.9 : 0.5) * WEAPON_WEAR * (1 + b.wearMul));
    const isColossal = w.style === 'great' || w.style === 'greataxe' || w.style === 'greatclub';
    CAM.shake = Math.max(CAM.shake, heavy ? (isColossal ? 0.24 : 0.18) : (isColossal ? 0.12 : 0.08)); G.hitStop = heavy ? (isColossal ? 0.095 : 0.07) : (isColossal ? 0.06 : 0.045);
    pNoise(P.pos.x, P.pos.z, 16);
  }
  if (!a.chopped) { a.chopped = true; G.chop?.(w, heavy, a); G.tryMineSwing?.(w, heavy, a); }
}

// a lunge stops once a foe ahead is within the weapon's reach, so the blow lands on it rather than past it
function closeAhead() {
  const w = weapon(), fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
  for (const z of G.targets()) {
    if (z.dead || z.rangedOnly || Math.abs(z.y - P.y) > 2) continue;
    const dx = z.pos.x - P.pos.x, dz = z.pos.z - P.pos.z, d = Math.hypot(dx, dz);
    if (d - z.rad < w.reach * 0.7 && (dx * fx + dz * fz) > d * 0.6) return true;
  }
  return false;
}
// a ground slam: everything close by, all the way round, is struck and thrown off its feet
function slamHits(S) {
  const w = weapon(), a = P.act, b = bonuses();
  const bestByRoot = new Map();
  for (const z of G.targets()) {
    const root = z.d || z;
    if (z.dead || z.rangedOnly || root.dead || a.hit.has(root)) continue;
    const dx = z.pos.x - P.pos.x, dz = z.pos.z - P.pos.z, d = Math.hypot(dx, dz);
    if (d - z.rad > S.aoe || Math.abs(z.y - P.y) > 2) continue;
    if (!losClear(P.pos.x, P.y + 1.2, P.pos.z, z.pos.x, z.y + 1.2, z.pos.z)) continue;
    const prev = bestByRoot.get(root);
    if (!prev || (z.mul ?? 1) > (prev.z.mul ?? 1)) bestByRoot.set(root, { z, d });
  }
  const cf = P.eq.main ? 0.55 + 0.45 * P.eq.main.cond / 100 : 1;
  for (const [root, { z, d }] of bestByRoot) {
    a.hit.add(root);
    const fall = 1 - 0.4 * clamp(d / S.aoe, 0, 1);
    let dmg = w.dmg * cf * S.dmg * fall * (P.buff && G.t < P.buff.until ? P.buff.dmg : 1) * (1 + b.dmgMul) * (0.92 + Math.random() * 0.16);
    let poise = w.poise * S.poise * 2.3 * (1 + b.poiseDmgMul);
    const crit = b.critChance > 0 && Math.random() < b.critChance;
    if (crit) { dmg *= 1.65; poise *= 1.3; G.sparks && G.sparks(z.pos.x, z.y + 1.2 * (z.rig?.scale || 1), z.pos.z, 10); }
    const wasDead = root.dead;
    z.takeHit(dmg, poise, P.pos, { heavy: true, crit, ap: w.ap, over: w.over });
    if (b.lifeSteal > 0) P.hp = Math.min(P.maxHp, P.hp + b.lifeSteal);
    if (!wasDead && root.dead && b.killHeal > 0) P.hp = Math.min(P.maxHp, P.hp + b.killHeal);
  }
  if (P.eq.main) P.eq.main.cond = Math.max(0, P.eq.main.cond - 1.2 * WEAPON_WEAR * (1 + b.wearMul));
  sfx.slam(); CAM.shake = Math.max(CAM.shake, 0.35); G.hitStop = 0.08; pNoise(P.pos.x, P.pos.z, 22);
  G.dust && G.dust(P.pos.x + Math.sin(P.yaw) * 1.2, P.y, P.pos.z + Math.cos(P.yaw) * 1.2, 1.4);
}

// ---------------- swimming ----------------
const SWIM_DEPTH = 1.25;   // water deeper than this (metres) cannot be waded
function enterSwim() {
  P.state = 'swim'; P.stT = 0; P.act = null; P.queue = null; P.blocking = false; P.aiming = false; P.draw = 0; P.lock = null; P.crouch = false;
  if (P.torchLit) { P.torchLit = false; syncLight(); sfx.torch(false); msg(`Your ${ITEMS[P.eq.off?.t]?.name.toLowerCase() || 'light'} is out`, '#7fb0d9'); }
  sfx.step('water', 1);
}

// ---------------- per-frame update ----------------
export function updatePlayer(dt) {
  const I = G.input, w = weapon();
  P.stT += dt;
  if (P.state !== 'move') { P.draw = 0; P.aiming = false; }
  if (I.pressed.has('lock')) toggleLock();
  if (I.pressed.has('lockNext')) switchLock(1); if (I.pressed.has('lockPrev')) switchLock(-1);
  if (P.lock && (P.lock.dead || (P.lock.type === 'boss' && !P.lock.active)
    || Math.hypot(P.lock.pos.x - P.pos.x, P.lock.pos.z - P.pos.z) > 24
    || !sameRealm(P.pos.x, P.y, P.pos.z, P.lock.pos.x, P.lock.y, P.lock.pos.z, P.lock.alt !== undefined ? 28 : 14))) P.lock = null;
  if (I.pressed.has('crouch') && !P.dead) P.crouch = !P.crouch;
  if (I.pressed.has('crouchOn') && !P.dead) P.crouch = true; if (I.pressed.has('crouchOff')) P.crouch = false;   // held on a pad
  if (I.pressed.has('torch')) toggleTorch();
  if (I.pressed.has('swap')) swapLoadout();

  // buffer the latest action press
  for (const a of ['light', 'heavy', 'skill', 'roll', 'dodge', 'interact', 'jump', 'throw']) if (I.pressed.has(a)) P.queue = { a: a === 'roll' && I.held.sprint && moveDir() ? 'jump' : a === 'dodge' ? 'roll' : a, t: G.t };   // (a pad's B always rolls: A jumps)
  // a buffered press lasts 0.42 s; a roll pressed during a swing waits for the swing's recovery instead of being lost
  if (P.queue && G.t - P.queue.t > 0.42 && !(P.queue.a === 'roll' && P.state === 'attack' && G.t - P.queue.t < 1.6)) P.queue = null;

  // deep water: swim; once you can stand again, walk out
  const wd = WATER - groundH(P.pos.x, P.pos.z, P.y);
  if (!P.dead && P.state !== 'swim' && P.state !== 'fog' && !P.air && wd > SWIM_DEPTH) enterSwim();
  else if (P.state === 'swim' && wd < SWIM_DEPTH - 0.2) { P.state = 'move'; P.stT = 0; }

  const md = moveDir();
  let speed = 0, face = null;
  P.blocking = false; P.sprinting = false;
  const st = P.state, T = P.act ? P.stT / P.act.dur : 0;

  if (st === 'move' || st === 'use') {
    const using = st === 'use';
    const rd = rangedDef();
    if (!rd || rd.ranged !== 'bow') P.draw = 0;
    P.aiming = !!rd && !using && I.held.block && !P.dead && !P.air;
    P.blocking = !using && I.held.block && !P.dead && !rd;
    if (rd) rangedInput(rd, I, dt, using);
    const canSprint = !using && I.held.sprint && md && P.st > 0 && !P.blocking && !P.aiming && P.draw <= 0 && P.crouchK < 0.5;
    P.sprinting = !!canSprint;
    if (P.sprinting) P.crouch = false;
    const b = bonuses();
    speed = md ? (using ? 1.3 : P.sprinting ? 6.7 : P.blocking ? 2.0 : P.aiming || P.draw > 0 ? 2.1 : P.crouch ? 1.7 : P.lock ? 3.9 : 4.6) * md.mag * (1 + b.moveSpdMul) : 0;
    if (P.sprinting) { P.st -= 13 * dt; P.stDelay = 0.5; }
    face = P.aiming || P.draw > 0 ? CAM.yaw + Math.PI : P.lock && !P.sprinting ? Math.atan2(P.lock.pos.x - P.pos.x, P.lock.pos.z - P.pos.z) : md ? Math.atan2(md.x, md.z) : null;
    const tv = md ? { x: md.x * speed, z: md.z * speed } : { x: 0, z: 0 };
    P.vel.x = damp(P.vel.x, tv.x, 11, dt); P.vel.z = damp(P.vel.z, tv.z, 11, dt);
    if (face !== null) P.yaw = dampA(P.yaw, face, P.aiming ? 22 : P.lock ? 12 : 13, dt);
    if (!using && P.queue) {
      const q = P.queue.a;
      if (P.air) { /* wait for the ground */ }
      else if (q === 'jump') { if (startJump()) P.queue = null; }
      else if (q === 'roll' && startRoll()) P.queue = null;
      else if ((q === 'heavy' || (q === 'light' && !rd)) && P.st > 0) { if (startAttack(q === 'heavy')) P.queue = null; }
      else if (q === 'skill' && P.st > 0) { if (startSkill() || !skillOf()) P.queue = null; }
      else if (q === 'interact') { P.queue = null; G.interact && G.interact(); }
      else if (q === 'throw') { P.queue = null; startThrow(); }
    }
    if (using) { P.useT += dt; if (P.useT >= P.useDur * 0.8 && !P.useDone) { P.useDone = true; P.useFn && P.useFn(); } if (P.useT >= P.useDur) { P.state = 'move'; } }
  } else if (st === 'attack') {
    const a = P.act, clip = a.clip;
    const S = a.skill, win = a.win || clip.act;
    if (T < 0.2) { const tgt = P.lock ? Math.atan2(P.lock.pos.x - P.pos.x, P.lock.pos.z - P.pos.z) : md ? Math.atan2(md.x, md.z) : null; if (tgt !== null) P.yaw = dampA(P.yaw, tgt, 16, dt); a.spinYaw0 = P.yaw; }
    const relT = clip.releaseT ?? 0.2;
    const mvSpan = clip.releaseT ? 0.26 : 0.45;
    let mv = clip.move / a.dur * Math.max(0, Math.sin(Math.PI * clamp((T - relT) / mvSpan, 0, 1))) * (clip.releaseT ? 2.15 : 1.6);
    // a skill's lunge carries the body forward through the wind-up and the blow
    if (S && S.lunge && T > 0.08 && T < win[1]) mv = a.reached || (a.reached = closeAhead()) ? 0 : S.lunge / ((win[1] - 0.08) * a.dur) * (0.6 + 0.8 * Math.sin(Math.PI * (T - 0.08) / (win[1] - 0.08)));
    const moveYaw = S && S.spin ? (a.spinYaw0 ?? P.yaw) : P.yaw;
    if (!P.air) { P.vel.x = damp(P.vel.x, Math.sin(moveYaw) * mv, 14, dt); P.vel.z = damp(P.vel.z, Math.cos(moveYaw) * mv, 14, dt); }
    // a whirl snaps the whole body through an eased 360° whip-cleave instead of a slow flat turntable
    if (S && S.spin && T >= 0.22 && T <= 0.76) {
      const u = clamp((T - 0.22) / 0.52, 0, 1);
      const ease = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      P.yaw = wrapA((a.spinYaw0 ?? P.yaw) + Math.PI * 2 * ease);
      if (!a.swung2 && T > 0.46) { a.swung2 = true; sfx.swing(0.8, 0.65); }
    }
    if (!a.swung && T > win[0] - 0.06) {
      a.swung = true;
      if (!(S && S.roar)) {
        const big2H = w.style === 'great' || w.style === 'greataxe' || w.style === 'greatclub';
        sfx.swing(a.heavy ? (big2H ? 1.05 : 0.75) : (big2H ? 0.95 : 1), big2H ? (a.heavy ? 0.50 : 0.64) : (a.heavy ? 0.75 : 1));
        pNoise(P.pos.x, P.pos.z, big2H ? 10 : 7);
      }
    }
    if (S && S.roar && !a.roared && T > 0.3) { a.roared = true; P.buff = { dmg: S.buff.dmg, until: G.t + S.buff.t }; sfx.slam(); pNoise(P.pos.x, P.pos.z, 24); CAM.shake = Math.max(CAM.shake, 0.12); msg('Your blows land harder', '#e0a060'); }
    if (S && S.aoe && !a.slammed && T >= win[0]) { a.slammed = true; slamHits(S); }
    // heavy two-handed overhead / crush smashes impact the ground with dust, a low thud and weight shake
    if (clip.groundSlam && !(S && S.aoe) && !a.groundSlammed && !P.air && T >= clip.groundSlam) {
      a.groundSlammed = true;
      const amt = clip.groundSlamAmt || 0.12;
      sfx.thud(amt * 7.5);
      CAM.shake = Math.max(CAM.shake, amt);
      pNoise(P.pos.x, P.pos.z, 15);
      const gx = P.pos.x + Math.sin(P.yaw) * 1.55, gz = P.pos.z + Math.cos(P.yaw) * 1.55;
      G.dust && G.dust(gx, P.y, gz, 0.7 + amt * 4.2);
    }
    if (T >= win[0] && T <= win[1] && !(S && (S.roar || S.aoe))) swingHits();
    // a roll cuts a swing off the moment it is pressed: a blow that has not landed yet never lands; the next swing waits
    const cancel = a.heavy ? 0.78 : 0.64;
    if (P.queue && P.queue.a === 'roll' && !P.air) { if (startRoll()) P.queue = null; }
    if (P.state === 'attack' && T > cancel && P.queue) {
      const q = P.queue.a;
      if (P.air) { /* no cancels mid-air */ }
      else if (q === 'jump') { if (startJump()) P.queue = null; }
      else if (q === 'heavy' || (q === 'light' && !rangedDef())) { if (P.st > 0 && startAttack(q === 'heavy')) P.queue = null; }
      else if (q === 'skill' && !S) { if (P.st > 0 && (startSkill() || !skillOf())) P.queue = null; }
    }
    if (P.state === 'attack' && P.stT >= a.dur && a.chain > 1 && !P.air) { P.stT = 0; a.chain--; a.hit = new Set(); a.swung = false; P.combo++; a.name = attackClip(false); a.clip = CLIPS[a.name]; a.dur = a.clip.dur / weapon().spd / (S.speed || 1) / (1 + bonuses().atkSpdMul); }
    else if (P.state === 'attack' && P.stT >= a.dur) { P.state = P.air ? 'jump' : 'move'; P.lastAtkEnd = G.t; }
  } else if (st === 'roll') {
    const a = P.act; const t = T;
    const sp = (a.heavyLoad ? 5.2 : 7.6) * Math.pow(Math.max(0, 1 - t), 0.7) * smooth(0, 0.08, t);
    P.vel.x = a.dir.x * sp; P.vel.z = a.dir.z * sp;
    if (!a.thudded && P.stT >= 0.25) { a.thudded = true; sfx.thud(0.5); }
    if (t > 0.72 && P.queue && P.queue.a !== 'roll') {
      const q = P.queue.a;
      if (q === 'heavy' || (q === 'light' && !rangedDef())) { if (startAttack(q === 'heavy')) P.queue = null; }
      else if (q === 'skill') { if (startSkill() || !skillOf()) P.queue = null; }
    }
    if (P.state === 'roll' && t > 0.84 && P.queue && P.queue.a === 'roll') { if (startRoll()) P.queue = null; }
    else if (P.state === 'roll' && P.stT >= a.dur) P.state = 'move';
  } else if (st === 'backstep') {
    const a = P.act, sp = 5.2 * Math.max(0, 1 - T);
    P.vel.x = a.dir.x * sp; P.vel.z = a.dir.z * sp;
    if (P.stT >= a.dur) P.state = 'move';
  } else if (st === 'hit' || st === 'guardbreak') {
    P.vel.x = damp(P.vel.x, 0, 6, dt); P.vel.z = damp(P.vel.z, 0, 6, dt);
    if (P.stT >= P.act.dur) P.state = 'move';
  } else if (st === 'jump') {
    // limited air control; a press of attack in the air becomes a jump attack
    if (md) { P.vel.x = damp(P.vel.x, md.x * Math.max(3.2, Math.hypot(P.vel.x, P.vel.z)), 2.2, dt); P.vel.z = damp(P.vel.z, md.z * Math.max(3.2, Math.hypot(P.vel.x, P.vel.z)), 2.2, dt); P.yaw = dampA(P.yaw, Math.atan2(md.x, md.z), 5, dt); }
    if (P.queue && (P.queue.a === 'heavy' || (P.queue.a === 'light' && !rangedDef())) && P.stT > 0.08 && P.st > 0) { if (startAttack(true)) { P.act.air = true; P.queue = null; } }
    if (!P.air && P.stT > 0.05) { P.state = 'land'; P.stT = 0; P.act = { dur: 0.2 }; }
  } else if (st === 'land') {
    P.vel.x = damp(P.vel.x, 0, 7, dt); P.vel.z = damp(P.vel.z, 0, 7, dt);
    if (P.stT >= P.act.dur || (P.queue && P.stT > 0.08 && P.queue.a === 'roll')) P.state = 'move';
  } else if (st === 'reload') {
    const sp = md ? 1.3 * md.mag : 0; P.vel.x = damp(P.vel.x, md ? md.x * sp : 0, 10, dt); P.vel.z = damp(P.vel.z, md ? md.z * sp : 0, 10, dt);
    if (md) P.yaw = dampA(P.yaw, Math.atan2(md.x, md.z), 8, dt);
    if (P.queue && P.queue.a === 'roll' && startRoll()) P.queue = null;
    else if (P.stT >= P.act.dur) { if (P.eq.main && ITEMS[P.eq.main.t]?.ranged === 'xbow' && !P.eq.main.loaded && G.inv.takeOne('bolt')) { P.eq.main.loaded = true; sfx.thunk(); } P.state = 'move'; }
  } else if (st === 'throw') {
    P.vel.x = damp(P.vel.x, 0, 8, dt); P.vel.z = damp(P.vel.z, 0, 8, dt);
    P.yaw = dampA(P.yaw, P.lock ? Math.atan2(P.lock.pos.x - P.pos.x, P.lock.pos.z - P.pos.z) : CAM.yaw + Math.PI, 14, dt);
    if (!P.act.thrown && P.stT >= P.act.dur * 0.55) { P.act.thrown = true; const t = P.act.t || 'throwknife'; if (G.inv.takeOne(t)) shoot(t === 'javelin' ? 'javelin' : 'knife', ITEMS[t], 1); }
    if (P.stT >= P.act.dur) P.state = 'move';
  } else if (st === 'pickup') {
    P.vel.x = damp(P.vel.x, 0, 12, dt); P.vel.z = damp(P.vel.z, 0, 12, dt);
    if (P.stT >= 0.6) P.state = 'move';
  } else if (st === 'fog') {
    P.yaw = Math.PI; P.vel.x = 0; P.vel.z = -3.3;
    P.pos.z += P.vel.z * dt; P.pos.x = damp(P.pos.x, W.bailey ? W.bailey.gx : P.pos.x, 6, dt);
    if (P.stT > 2.3) { P.state = 'move'; P.vel.z = 0; G.onFogPassed && G.onFogPassed(); }
  } else if (st === 'dead') {
    P.vel.x = damp(P.vel.x, 0, 4, dt); P.vel.z = damp(P.vel.z, 0, 4, dt);
  } else if (st === 'swim') {
    // slow strokes, faster with sprint; every stroke costs breath; spent, you start to go under
    const fast = I.held.sprint && md && P.st > 0;
    speed = md ? (fast ? 2.6 : 1.7) * md.mag : 0;
    P.vel.x = damp(P.vel.x, md ? md.x * speed : 0, 2.5, dt); P.vel.z = damp(P.vel.z, md ? md.z * speed : 0, 2.5, dt);
    if (md) P.yaw = dampA(P.yaw, Math.atan2(md.x, md.z), 4, dt);
    P.st -= (fast ? 14 : md ? 4.5 : 2) * dt; P.stDelay = 0.8; P.sprinting = !!fast;
    if (P.st <= 0) { P.drownT = (P.drownT || 0) + dt; if (P.drownT > 1) { P.drownT = 0; applyDamage(6, { bleed: 0 }, { trueDmg: true }); msg('You are going under', '#7fb0d9'); } }
    else P.drownT = 0;
    P.queue = null;
  }

  const ox0 = P.pos.x, oz0 = P.pos.z;
  // integrate + collide; a river carries you downstream (fully when swimming, a little when wading)
  if (st !== 'fog') {
    const ox = P.pos.x, oz = P.pos.z;
    const fl = (st === 'swim' || P.wading) ? riverFlow(P.pos.x, P.pos.z) : null, k = fl ? (st === 'swim' ? 1 : 0.3) : 0;
    const mx = (P.vel.x + (fl ? fl.x * k : 0)) * dt, mz = (P.vel.z + (fl ? fl.z * k : 0)) * dt;
    // in short steps, each pushed out of what it meets: a roll, a charge, a heavy knock or a slow frame would otherwise
    // carry the body clean across a fence rail or a gravestone (0.36 m of body plus a few cm of collider) in one stride
    const n = Math.min(8, Math.ceil(Math.hypot(mx, mz) / 0.15));
    const ref = { x: ox, z: oz };
    // when grounded on stairs/slopes, collide against the actual tread elevation under our feet so visual damp lag during a sprint/roll never snags on the next step
    const footY = () => P.air ? P.y : Math.max(P.y, Math.min(supportAt(P.pos.x, P.pos.z, P.y), P.y + 0.45));
    for (let i = 0; i < n; i++) { const fyStep = footY(); P.pos.x += mx / n; P.pos.z += mz / n; moveCircle(P.pos, 0.36, fyStep, 1.75, ref); }
    if (!n) moveCircle(P.pos, 0.36, footY(), 1.75, ref);
    const g = supportAt(P.pos.x, P.pos.z, P.y);
    // a swimmer can haul out onto a bank about level with the water, not up a wall
    const yref = st === 'swim' ? Math.max(P.y, WATER - 0.3) : P.y;
    if (g - yref > 1.2) { P.pos.x = ox; P.pos.z = oz; }
  }
  const gy = groundH(P.pos.x, P.pos.z, P.y);
  const sup = supportAt(P.pos.x, P.pos.z, P.y);
  if (P.state === 'swim') {
    // float with the head out, lifting horizontally-pitched hips near the surface while stroking
    P.air = false; P.vy = 0;
    P.y = damp(P.y, Math.max(sup, WATER - 1.38 + 0.42 * clamp(P.animSpeed * 3.2, 0, 1) + Math.sin(G.t * 2.4) * 0.025), 5, dt);
  } else if (P.air) {
    const prevY = P.y;
    P.vy -= 19 * dt; P.y += P.vy * dt; P.airT += dt;
    const ceil = ceilingAt(P.pos.x, P.pos.z, Math.min(prevY, P.y));
    if (P.y + 1.75 > ceil - 0.03) { P.y = Math.max(sup, ceil - 1.78); if (P.vy > 0) P.vy = 0; }
    // re-check horizontal wall colliders at the new airborne height anchored to pre-frame position
    moveCircle(P.pos, 0.36, P.y, 1.75, { x: ox0, z: oz0 });
    if (P.y <= sup && P.vy <= 0) {
      const impact = -P.vy; P.y = sup; P.vy = 0; P.air = false;
      sfx.thud(clamp(impact / 8, 0.3, 1)); pNoise(P.pos.x, P.pos.z, 6);
      if (impact > 13 && !P.dead) { applyDamage((impact - 13) * 9 * (1 - bonuses().fallRes), { bleed: 0 }, { trueDmg: true }); msg('You land badly', '#d9963f'); }
      if (P.state === 'move' && impact > 5) { P.state = 'land'; P.stT = 0; P.act = { dur: 0.16 }; }
    }
  } else if (sup < P.y - 0.55 && P.state !== 'fog') { P.air = true; P.vy = 0; P.airT = 0; }
  else P.y = sup > P.y ? Math.max(damp(P.y, sup, 20, dt), sup - 0.12) : damp(P.y, sup, 13, dt);
  P.pos.y = P.y;
  P.wading = !P.air && gy < WATER - 0.15;
  if (P.wading && (st === 'move')) { P.vel.x *= 1 - 2.5 * dt; P.vel.z *= 1 - 2.5 * dt; }

  // stamina
  const bTick = bonuses();
  if (P.stDelay > 0) P.stDelay -= dt;
  else if (!P.sprinting) P.st = Math.min(P.maxSt, P.st + (P.blocking ? 14 : 34) * dt * (1 + bTick.stRegen));
  if (P.st < -10) P.st = -10;

  // crouch blend
  // (critically damped, so the legs neither jerk into the crouch nor out of it)
  { const on = P.crouch && st === 'move' && !P.sprinting, W = 17, x = P.crouchK - (on ? 1 : 0), v = P.crouchKv || 0, e = Math.exp(-W * dt), b = v + W * x;
    P.crouchK = clamp((on ? 1 : 0) + (x + b * dt) * e, 0, 1); P.crouchKv = (v - W * b * dt) * e;
    if (P.crouchK < 1e-3 && !on) { P.crouchK = 0; P.crouchKv = 0; } }

  // footsteps and noise — phase-locked to locomotion heel strikes (P.phase = pi/2 + k*pi)
  const hs = Math.hypot(P.vel.x, P.vel.z);
  const prevStep = Math.floor((P.phase - Math.PI / 2) / Math.PI);
  if (!P.air) P.phase += dt * (P.state === 'swim' ? 1.8 + hs * 1.45 : hs < 0.2 ? 0 : (P.crouchK > 0.5 ? Math.PI * hs / (0.5 * (P.rig?.scale || 1)) : stepRate(hs / (P.rig?.scale || 1))));
  const curStep = Math.floor((P.phase - Math.PI / 2) / Math.PI);
  P.animSpeed = damp(P.animSpeed, (P.state === 'move' || P.state === 'use' || P.state === 'swim') ? hs / 4.6 : 0, 10, dt);
  if (P.state === 'swim' && hs > 0.3) { P.stepT -= dt * 0.9; if (P.stepT <= 0) { P.stepT = 0.75; sfx.step('water', 0.8); pNoise(P.pos.x, P.pos.z, 7); } }
  if (!P.air && hs > 0.35 && (P.state === 'move' || P.state === 'use')) {
    if (curStep !== prevStep) {
      const inCity = W.cityRects && W.cityRects.some((r) => P.pos.x >= r.x0 && P.pos.x <= r.x1 && P.pos.z >= r.z0 && P.pos.z <= r.z1);
      const surf = P.wading ? 'water' : (P.indoor || inCity) ? 'stone' : 'grass';
      sfx.step(surf, P.crouchK > 0.5 ? 0.32 : P.sprinting ? 0.95 : 0.65);
    }
    P.noiseT -= dt; if (P.noiseT <= 0) { P.noiseT = 0.5; pNoise(P.pos.x, P.pos.z, P.crouchK > 0.5 ? 2.5 : P.sprinting ? 20 : 9); }
  }

  survival(dt);
  // light source
  if (P.torchLit) {
    const tit = P.eq.off;
    if (!isLight(tit)) P.torchLit = false;
    else {
      const burn = ITEMS[tit.t].burn || 720;
      tit.fuel = Math.max(0, tit.fuel - dt / (burn * (1 + bTick.burnMul)));
      if (tit.fuel <= 0) { P.torchLit = false; sfx.torch(false); msg('Your ' + ITEMS[tit.t].name.toLowerCase() + ' gutters out'); }
    }
  }
  syncLight();
  if (P.torchLit && flame.parent) {
    if (rig && !rig.root.visible) rig.root.updateMatrixWorld(true);
    flame.getWorldPosition(v3); torchLight.pos.copy(v3);
    const d = isLight(P.eq.off) ? ITEMS[P.eq.off.t] : null;
    const baseS = d?.flameS ?? 1, steady = !!(d?.hang || d?.flicker === false);
    const ax = steady ? 0.05 : 0.15, ay = steady ? 0.07 : 0.2;
    flame.children.forEach((m, i) => { m.scale.set(baseS * (1 + Math.sin(G.t * 17 + i) * ax), baseS * (1 + Math.sin(G.t * 11 + i * 2) * ay), baseS); });
    flame.parent.getWorldQuaternion(qTmp); flame.quaternion.copy(qTmp).invert();
  } else if (bTick.innateLight > 0 && !P.dead) {
    torchLight.pos.set(P.pos.x, P.y + 1.35, P.pos.z);
  }
  P.inCave = inCaveAt(P.pos.x, P.pos.z, P.y); G.inCave = P.inCave;
  P.indoor = P.inCave || isIndoor(P.pos.x, P.pos.z, P.y + 1);
  animate(dt, w);
}

function survival(dt) {
  if (P.dead) return;
  const b = bonuses();
  if (P.bleed > 0) { P.hp -= 0.5 * P.bleed * dt; if (Math.random() < dt * 2 * P.bleed) G.blood && G.blood(P.pos.x, P.y + 0.9, P.pos.z, 1); }
  if (P.fever) { P.hp -= 0.05 * dt; P.coughT -= dt; if (P.coughT <= 0) { P.coughT = 28 + Math.random() * 30; sfx.cough(); pNoise(P.pos.x, P.pos.z, 18); msg('You cough', '#9bbf6a'); } }
  if (P.sick > 0) { P.sick -= dt; P.hp -= 0.15 * dt; }
  // food heals slowly: the pool drains into health at a steady trickle (wasted only past full health)
  if (P.regen > 0) { const r = Math.min(P.regen, 1.6 * dt); P.regen -= r; P.hp += r; }
  if (b.hpRegen > 0 && P.hp < P.maxHp) P.hp = Math.min(P.maxHp, P.hp + b.hpRegen * dt);
  P.hp = Math.min(P.hp, P.maxHp);
  if (P.hp <= 0) die();
}

// ---------------- animation ----------------
function animate(dt, w) {
  const armed = !!P.eq.main, md = armed && ITEMS[P.eq.main.t], two = !!md?.two, off = P.eq.off && !two ? ITEMS[P.eq.off.t].cat : null;
  // the airborne pose comes in quickly (the take-off's pose blend hides the start) and goes out critically damped, so it does not jerk
  // out at touchdown, where nothing else eases it
  if (P.air) { const k0 = P.airK; P.airK = damp(P.airK, 1, 14, dt); P.airKv = dt > 0 ? (P.airK - k0) / dt : 0; }
  else if (P.airK > 0) { const W = 20, x = P.airK, v = P.airKv || 0, e = Math.exp(-W * dt), b = v + W * x; P.airK = clamp((x + b * dt) * e, 0, 1); P.airKv = (v - W * b * dt) * e; }
  if (!P.air && P.airK < 1e-3) { P.airK = 0; P.airKv = 0; }
  // the sprint comes on (and off) over a few frames: switched at once it would jerk the stride wider, and starting from a stop it would
  // hurry the walk-to-run blend through in a frame or two
  P.sprintK = damp(P.sprintK ?? 0, P.sprinting ? 1 : 0, 6, dt); if (!P.sprinting && P.sprintK < 1e-3) P.sprintK = 0;
  // the airborne pose fades out after landing as it was at touchdown (vy is zeroed on landing, and the pose leans on it)
  if (P.air) P.airVy = P.vy;
  // the walk-to-run blend follows the speed critically damped, so starting and stopping morph the stride over a few frames
  const gsp = P.animSpeed * (1 + 0.45 * P.sprintK) * (1 - P.airK);
  { const W = 16, tg = smooth(0.42, 0.72, gsp), x = (P.runK ?? tg) - tg, v = P.runKv || 0, e = Math.exp(-W * dt), b = v + W * x; P.runK = clamp(tg + (x + b * dt) * e, 0, 1); P.runKv = (v - W * b * dt) * e; }
  const base = locomotion({ swim: P.state === 'swim', phase: P.phase, v: P.animSpeed * 4.6 / (P.rig?.scale || 1) * (1 - P.airK), speed: gsp, runK: P.runK, sprint: P.sprintK, crouch: P.crouchK, crouchW: smooth(0, 0.35, P.crouchK), armed, carry: md?.ranged === 'bow' ? 'bow' : md && !two && md.reach >= 2.5 ? 'long' : null, shield: off === 'shield', torch: off === 'torch', block: P.blocking, air: P.airK, vy: P.airVy ?? 0, leg: rig.leg }, rig.base);
  if (P.lock && P.state === 'move' && !P.sprinting) {
    const vd = Math.atan2(P.vel.x, P.vel.z), rel = wrapA(vd - P.yaw); const hs = Math.hypot(P.vel.x, P.vel.z);
    if (hs > 0.5) strafe(base, clamp(Math.abs(rel) > Math.PI / 2 ? wrapA(rel + Math.PI) : rel, -1.1, 1.1));
  }
  const rd = rangedDef();
  const wantAim = (P.aiming || P.draw > 0 || (rd && P.state === 'move' && P.lastShot && G.t - P.lastShot < 0.5)) && P.state === 'move' ? 1 : 0;
  P.aimK = damp(P.aimK, wantAim, 12, dt);
  if (!wantAim && P.aimK < 0.002) P.aimK = 0;
  // a two-hander's guard over the walk and as the start/end base of attacks (so swings return cleanly to guard, not 1H hip carry)
  if (two && !rd && READY2[md.style] && (P.state === 'move' || P.state === 'attack') && !P.blocking) layer(base, base, READY2[md.style], 0.85);
  if (rd?.ranged === 'bow' && P.state === 'move' && P.aimK < 0.99) layer(base, base, BOW_REST, 1 - P.aimK);
  if (rd && P.state === 'move' && P.aimK > 0.01) {
    if (rd.ranged === 'bow') { layer(base, base, BOW_AIM, P.aimK); if (P.draw > 0) layer(base, base, BOW_DRAWN, Math.min(1, P.draw * 1.25) * P.aimK); }
    else layer(base, base, XB_AIM, P.aimK);
  }
  if (P.bowMesh) { P.bowMesh.rotation.x = 0; P.bowMesh.userData.setDraw(P.draw * P.aimK, P.aimK > 0.5 && (P.draw > 0 || G.inv.countOf('arrow') > 0)); }
  if (P.meleeMesh) P.meleeMesh.rotation.z = P.state === 'attack' && P.act?.clip ? clipRoll(P.act.clip, P.stT / P.act.dur) : REST_ROLL;
  if (P.xbMesh) { P.xbMesh.rotation.x = lerp(XB_REST, 2.27, P.aimK); const b = P.xbMesh.getObjectByName('bolt'); if (b) b.visible = !!P.eq.main?.loaded; }
  let pose = base; const out = rig.out;
  const T = P.act ? P.stT / P.act.dur : 0;
  switch (P.state) {
    case 'attack': pose = kf(P.act.clip.keys, T, base, out); break;
    case 'roll': pose = rollPose(T, base, out); break;
    case 'backstep': pose = backstepPose(T, base, out); break;
    case 'hit': pose = hitPose(T, base, P.act.heavy, out); break;
    case 'guardbreak': pose = guardBreakPose(T, base, out); break;
    case 'land': pose = landPose(T, base, out); break;
    case 'use': pose = kf(CLIPS[P.useClip || 'use'].keys, clamp(P.useT / P.useDur, 0, 1), base, out); break;
    case 'pickup': pose = kf(CLIPS.pickup.keys, clamp(P.stT / 0.6, 0, 1), base, out); break;
    case 'reload': pose = layer(out, base, XB_RELOAD, clamp(Math.min(P.stT, P.act.dur - P.stT) * 5, 0, 1)); break;
    case 'throw': pose = kf(THROW, T, base, out); break;
    case 'dead': pose = deathPose(clamp(P.stT / 1.1, 0, 1), base, false, out); break;
  }
  pose = blendPose(pose, dt);
  // the feet stand on the land under them (slopes, steps, floors), whenever the body is standing on it
  const footed = !P.air && GROUNDED.has(P.state) && !(P.state === 'attack' && P.act?.air);
  plantFeet(rig, pose, P.pos.x, P.y, P.pos.z, P.yaw, supportAt, footed, dt, !footed && (P.air || P.state === 'jump' || P.state === 'attack') && !P.dead);
  rig.apply(pose);
  rig.place(P.pos.x, P.y, P.pos.z, P.yaw, supportAt(P.pos.x, P.pos.z, P.y + 0.05));
  // both hands on a two-hander, except while the left one is busy (eating, picking up, throwing) or limp
  P.gripK = damp(P.gripK ?? 1, two && !['use', 'pickup', 'throw', 'reload', 'dead', 'swim'].includes(P.state) ? 1 : 0, 12, dt);
  if (armed) heldTick(rig, P.eq.main.t, dt, P.gripK);
  // a cape flows after all that (cape.js); indoors/on stairs clamp each particle above the floor/treads under it
  capeStep(rig, dt, { ground: P.air ? P.y - 4 : P.y, floorFn: P.air ? null : supportAt, water: P.state === 'swim' });
  hairStep(rig, dt, { water: P.state === 'swim' });
  rig.mat.uniforms.uSunMul.value = damp(rig.mat.uniforms.uSunMul.value, P.indoor ? 0.12 : 1, 4, dt);
}

const GROUNDED = new Set(['move', 'attack', 'use', 'pickup', 'throw', 'reload', 'land', 'hit', 'guardbreak', 'fog']);
// when one action gives way to another the body eases from where it was over a few frames, instead of snapping
const BLEND = { roll: 0.07, backstep: 0.07, attack: 0.1, hit: 0.05, guardbreak: 0.06, dead: 0.14, move: 0.16, jump: 0.1, land: 0.08, use: 0.12, pickup: 0.12, throw: 0.1, reload: 0.12, swim: 0.28 };
let prevPose = null, fromPose = null, blendT = 9, blendDur = 0.1, poseKey = '';
function blendPose(pose, dt) {
  const n = pose.length, NR = (n - 2) - ((n - 2) % 3);   // rotation channels; the last two are hip offsets
  if (!prevPose || prevPose.length !== n) { prevPose = new Float32Array(n); fromPose = new Float32Array(n); prevPose.set(pose); }
  const key = P.state + (P.state === 'attack' ? ':' + P.act?.name + ':' + P.combo : '');
  if (key !== poseKey) {
    if (poseKey) {
      fromPose.set(prevPose);
      for (let i = 0; i < NR; i++) fromPose[i] = Math.atan2(Math.sin(fromPose[i]), Math.cos(fromPose[i]));   // a finished roll's full turn is no turn
      blendT = 0; blendDur = BLEND[P.state] ?? 0.1;
    }
    poseKey = key;
  }
  let res = pose;
  if (blendT < blendDur) {
    blendT += dt; const k = smooth(0, 1, Math.min(1, blendT / blendDur)), o = blendBuf.length === n ? blendBuf : (blendBuf = new Float32Array(n));
    for (let i = 0; i < n; i++) {
      let a = fromPose[i], b = pose[i];
      if (i < NR) { const d = Math.atan2(Math.sin(b - a), Math.cos(b - a)); o[i] = b - d * (1 - k); } else o[i] = a + (b - a) * k;
    }
    res = o;
  }
  prevPose.set(res);
  return res;
}
let blendBuf = new Float32Array(0);

// ---------------- ranged weapons ----------------
const XB_HOLD = 0.15, XB_REST = 0.35;   // crossbow: where the fist closes on the tiller (behind its origin), its pitch when carried
export const BOW_AIM = deg({ spine: [0, -12, 0], chest: [0, -22, 0], head: [0, 32, 0], lUA: [-90, 0, 32], lFA: [0, 0, 0], lHand: [0, 0, -8], rUA: [-86, 0, 16], rFA: [-14, 0, 0], rHand: [0, 0, 0] });
const BOW_DRAWN = deg({ rUA: [0, 102, 90], rFA: [-140, 0, 0], rHand: [0, 0, 0] });
export const XB_AIM = deg({ spine: [0, -6, 0], chest: [0, -10, 0], head: [8, 14, 0], rUA: [-80, 0, 5], rFA: [-50, 0, 0], rHand: [0, 0, 0], lUA: [-70, 0, -25], lFA: [-35, 0, 0] });
const XB_RELOAD = deg({ spine: [28, 0, 0], chest: [10, 0, 0], head: [20, 0, 0], rUA: [-20, 0, -10], rFA: [-80, 0, 0], lUA: [-35, 0, 10], lFA: [-70, 0, 0], hipY: -0.12 });
const THROW = [[0, 'base'], [0.4, deg({ chest: [0, -35, 0], rUA: [-160, 0, -25], rFA: [-70, 0, 0], rHand: [20, 0, 0], lUA: [-60, 0, 20] })], [0.62, deg({ chest: [8, 25, 0], spine: [10, 8, 0], rUA: [-75, 10, -10], rFA: [-8, 0, 0], rHand: [60, 0, 0], lUA: [-10, 0, 20], hipZ: 0.08 })], [1, 'base']];
P.draw = 0; P.aimK = 0; P.aiming = false;
export function rangedDef() { const it = P.eq.main, d = it && ITEMS[it.t]; return d && d.ranged ? d : null; }
function rangedInput(rd, I, dt, using) {
  if (using || P.air) { P.draw = 0; return; }
  const it = P.eq.main;
  if (rd.ranged === 'bow') {
    const press = P.queue && P.queue.a === 'light'; if (press) P.queue = null;
    if (I.held.fire && (P.draw > 0 || press)) {
      if (P.st <= 0) {
        if (P.draw > 0) { P.draw = 0; msg('Your arms shake and the arrow slips'); }
        return;
      }
      if (P.draw === 0) { if (!G.inv.countOf(rd.ammo)) { msg('No arrows'); return; } P.draw = 0.001; sfx.whoosh(0.25); }
      P.draw = Math.min(1, P.draw + (dt / rd.draw) * (1 + bonuses().rangedSpdMul));
      if (P.draw >= 1) { P.st -= 7 * dt; P.stDelay = 0.4; if (P.st <= 0) { P.draw = 0; msg('Your arms shake and the arrow slips'); } }
    } else if (P.draw > 0) { if (P.draw >= 0.3 && G.inv.takeOne(rd.ammo)) shoot('arrow', rd, P.draw); P.draw = 0; }
  } else {
    P.recoil = Math.max(0, (P.recoil || 0) - dt);
    if (P.queue && P.queue.a === 'light') { P.queue = null; if (it.loaded) { shoot('bolt', rd, 1); it.loaded = false; P.recoil = 0.45; } else startReload(rd); }
    else if (!it.loaded && P.recoil <= 0 && P.lastShot && G.t - P.lastShot < 1 && G.inv.countOf('bolt')) startReload(rd);
  }
}
function startReload(rd) {
  if (P.eq.main.loaded) return;
  if (!G.inv.countOf('bolt')) { msg('No bolts'); return; }
  P.state = 'reload'; P.stT = 0; P.act = { dur: rd.reload / (1 + bonuses().rangedSpdMul) }; P.lastShot = 0; sfx.whoosh(0.3);
}
function startThrow() {
  const req = P.throwT; P.throwT = null;
  if (P.air || P.st <= 0) return false;
  // what to throw: the kind asked for, else knives, else javelins
  const t = [req, 'throwknife', 'javelin'].find((k) => k && G.inv.countOf(k));
  if (!t) { msg('Nothing to throw'); return false; }
  const jav = t === 'javelin';
  P.state = 'throw'; P.stT = 0; P.act = { dur: jav ? 0.7 : 0.55, thrown: false, t }; P.st -= jav ? 12 : 8; P.stDelay = 0.6; P.draw = 0;
  return true;
}
G.throwKnife = (t) => { P.throwT = t; P.queue = { a: 'throw', t: G.t }; };
const fromV = new THREE.Vector3();
function shoot(kind, d, power) {
  const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw), rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
  const th = kind === 'knife' || kind === 'javelin';
  fromV.set(P.pos.x + fx * 0.45 - rx * (th ? 0.2 : 0.05), P.y + (th ? 1.7 : 1.5), P.pos.z + fz * 0.45 - rz * (th ? 0.2 : 0.05));
  let to;
  if (P.lock && !P.aiming && !P.lock.dead) { const T = P.lock; to = new THREE.Vector3(T.pos.x, T.y + (T.numY ? T.numY * 0.6 : 1.25 * (T.rig?.scale || 1)), T.pos.z); }
  else to = aimPoint();
  const speed = d.vel * (0.5 + 0.5 * power), dir = solveDir(fromV, to, speed, GRAV * (kind === 'knife' ? 1.2 : 1));
  if (!P.aiming && !P.lock) { dir.x += (Math.random() - 0.5) * 0.06; dir.y += (Math.random() - 0.5) * 0.05; dir.z += (Math.random() - 0.5) * 0.06; dir.normalize(); }
  const b = bonuses();
  const cf = !th && P.eq.main ? 0.65 + 0.35 * (P.eq.main.cond ?? 100) / 100 : 1;
  launch(kind, fromV, dir, speed, d.rdmg * cf * (kind === 'arrow' ? 0.35 + 0.65 * power : 1) * (1 + b.rangedDmgMul), { keep: kind === 'knife' ? 0.92 : kind === 'javelin' ? 0.85 : kind === 'bolt' ? 0.75 : 0.7, poise: kind === 'bolt' ? 34 : kind === 'javelin' ? 28 : kind === 'knife' ? 8 : 16 * power, from: P.pos.clone() });
  if (th) sfx.swing(kind === 'javelin' ? 0.8 : 0.6); else sfx.twang();
  pNoise(P.pos.x, P.pos.z, kind === 'bolt' ? 6 : 4);
  if (!th && P.eq.main) P.eq.main.cond = Math.max(0, P.eq.main.cond - 0.15 * WEAPON_WEAR * (1 + b.wearMul));
  CAM.shake = Math.max(CAM.shake, kind === 'bolt' ? 0.07 : 0.03);
  P.lastShot = G.t; G.hudDirty = true;
}

// ---------------- lock-on ----------------
function candidates() {
  const fx = -Math.sin(CAM.yaw), fz = -Math.cos(CAM.yaw);
  const list = G.targets().filter((z) => (z.type !== 'boss' || z.active) && !z.noLock);
  const out = [];
  for (const z of list) {
    if (z.dead) continue; const dx = z.pos.x - P.pos.x, dz = z.pos.z - P.pos.z, d = Math.hypot(dx, dz);
    if (d > 20) continue;
    const a = Math.atan2(dx, dz) - Math.atan2(fx, fz);
    const ang = wrapA(a);
    if (Math.abs(ang) > 1.1 && d > 4) continue;
    if (!sameRealm(P.pos.x, P.y, P.pos.z, z.pos.x, z.y, z.pos.z, z.alt !== undefined ? 28 : 12)) continue;
    if (!losClear(P.pos.x, P.y + 1.5, P.pos.z, z.pos.x, z.y + 1.3, z.pos.z)) continue;
    out.push({ z, d, ang, score: d * 0.15 + Math.abs(ang) * 3 + (z.numY && !z.S?.dmg ? 5 : 0) });
  }
  return out;
}
function toggleLock() {
  if (P.dead) return;
  if (P.lock) { P.lock = null; return; }
  const c = candidates().sort((a, b) => a.score - b.score);
  if (c.length) { P.lock = c[0].z; sfx.lock(); }
  else { CAM.yawTarget = P.yaw + Math.PI; }
}
function switchLock(dir) {
  if (P.dead || !P.lock) return;
  const c = candidates().filter((e) => e.z !== P.lock).filter((e) => Math.sign(e.ang) === -dir || Math.abs(e.ang) < 0.05).sort((a, b) => Math.abs(a.ang) - Math.abs(b.ang));
  if (c.length) { P.lock = c[0].z; sfx.lock(); }
}
G.toggleTorch = () => toggleTorch();
G.swapLoadout = () => swapLoadout();
let scBusy = false;
G.useShortcut = (node) => {
  if (scBusy || P.dead || P.state === 'fog' || !node?.dst) return;
  scBusy = true;
  const dst = node.dst;
  const fade = document.getElementById('scFade');
  sfx.clang(); sfx.whoosh(0.55);
  if (fade) fade.style.opacity = '1';
  setTimeout(() => {
    if (G.mode !== 'play' || P.dead) {
      if (fade) fade.style.opacity = '0';
      scBusy = false;
      return;
    }
    P.pos.set(dst.x, dst.y, dst.z);
    P.y = dst.y; P.vel.x = P.vel.z = 0; P.vy = 0; P.air = false; P.airT = 0;
    P.lock = null; P.state = 'move'; P.stT = 0; P.blocking = false; P.aiming = false; P.draw = 0; P.queue = null; P.act = null;
    clearWeb();
    P.yaw = dst.yaw;
    CAM.yaw = dst.yaw + Math.PI;
    CAM.pivot.set(dst.x, dst.y + 1.55, dst.z);
    if (rig) { capeWake(rig); hairWake(rig); }
    if (dst.destName) msg(dst.destName, '#e8c66a');
    setTimeout(() => { if (fade) fade.style.opacity = '0'; scBusy = false; }, 90);
  }, 170);
};
function toggleTorch() {
  if (P.dead) return;
  if (P.state === 'swim') { msg('Not while swimming'); return; }
  const it = P.eq.off;
  if (!isLight(it)) {
    // grab the best fueled light source from cargo into the off hand
    const t = G.inv.findLight(); if (!t) { msg('No light source'); return; }
    G.inv.equip(t, 'off');
  }
  const tt = P.eq.off; if (!isLight(tt)) return;
  if (tt.fuel <= 0) {
    const d = ITEMS[tt.t];
    msg(d.refill ? `This ${d.name.toLowerCase()} is empty \u2014 refill with ${ITEMS[d.refill].name.toLowerCase()}` : `This ${d.name.toLowerCase()} is spent`);
    return;
  }
  P.torchLit = !P.torchLit; syncLight(); sfx.torch(P.torchLit); G.hudDirty = true;
}

// ---------------- camera ----------------
const camTmp = new THREE.Vector3();
export function updateCamera(dt) {
  const I = G.input;
  const sens = G.settings.sens;
  CAM.yaw -= I.lookX * 0.0024 * sens; CAM.pitch += I.lookY * 0.0021 * sens * (G.settings.inv ? -1 : 1);
  if (CAM.yawTarget !== undefined) { CAM.yaw = dampA(CAM.yaw, CAM.yawTarget, 10, dt); if (Math.abs(wrapA(CAM.yaw - CAM.yawTarget)) < 0.02 || Math.abs(I.lookX) > 2) CAM.yawTarget = undefined; }
  const head = P.dead ? 0.5 : P.crouchK > 0.5 ? 1.15 : 1.55;
  const ak = P.aimK || 0;
  let sx = Math.cos(CAM.yaw) * 0.8 * ak, sz = -Math.sin(CAM.yaw) * 0.8 * ak;
  const pivotY = P.y + head + 0.22 * ak;
  // Keep over-the-shoulder aim pivot from entering solid walls or cave rock
  if (ak > 0.01) {
    const sf = Math.min(
      rayCast(P.pos.x, pivotY, P.pos.z, P.pos.x + sx, pivotY, P.pos.z + sz, true),
      P.inCave ? caveRay(P.pos.x, pivotY, P.pos.z, P.pos.x + sx, pivotY, P.pos.z + sz, 0.24) : 1
    );
    if (sf < 1) { const k = Math.max(0, sf * 0.85); sx *= k; sz *= k; }
  }
  CAM.pivot.x = damp(CAM.pivot.x, P.pos.x + sx, 14, dt); CAM.pivot.z = damp(CAM.pivot.z, P.pos.z + sz, 14, dt); CAM.pivot.y = damp(CAM.pivot.y, pivotY, 10, dt);
  if (camera.fov !== 60 - 12 * ak) { camera.fov = 60 - 12 * ak; camera.updateProjectionMatrix(); }
  if (P.lock && !P.dead && !P.aiming) {
    const T = P.lock; const dx = P.pos.x - T.pos.x, dz = P.pos.z - T.pos.z;
    CAM.yaw = dampA(CAM.yaw, Math.atan2(dx, dz), 7, dt);
    const d = Math.hypot(dx, dz), th = T.lockY ?? (T.type === 'boss' ? 2.2 : 1.2);
    CAM.pitch = damp(CAM.pitch, clamp(0.22 + (P.y + 1.5 - (T.y + th)) / Math.max(d, 2) * 0.6, -0.1, 0.7), 5, dt);
  }
  CAM.pitch = clamp(CAM.pitch, -0.45, 1.2);
  const want = G.camDist ?? lerp(4.4 + (P.lock && P.lock.type === 'boss' ? 1.2 : 0), 2.25, ak);
  const camInCave = P.inCave || inCaveAt(CAM.pivot.x, CAM.pivot.z, CAM.pivot.y - 0.9);
  const probeCam = (pitch, dist) => {
    const c = Math.cos(pitch), s = Math.sin(pitch);
    const ex = CAM.pivot.x + Math.sin(CAM.yaw) * c * dist;
    const ey = CAM.pivot.y + s * dist;
    const ez = CAM.pivot.z + Math.cos(CAM.yaw) * c * dist;
    const tb = rayCast(CAM.pivot.x, CAM.pivot.y, CAM.pivot.z, ex, ey, ez, true);
    let d = tb < 1 ? Math.max(0.18, tb * dist - 0.22) : dist;
    if (camInCave) {
      const tc = caveRay(CAM.pivot.x, CAM.pivot.y, CAM.pivot.z, ex, ey, ez, 0.30);
      if (tc < 1) d = Math.min(d, Math.max(0.04, tc * dist));
    }
    return d;
  };
  // Inside caves, gently duck camera elevation under low tunnel roofs / stalactites instead of slamming into the player's head
  let wantOff = 0;
  if (camInCave && CAM.pitch > 0.04) {
    const baseD = probeCam(CAM.pitch, want);
    if (baseD < want * 0.72) {
      let bestD = baseD, bestP = CAM.pitch;
      for (const drop of [0.16, 0.32, 0.48]) {
        const candP = Math.max(-0.08, CAM.pitch - drop);
        const candD = probeCam(candP, want);
        if (candD > bestD + 0.42) { bestD = candD; bestP = candP; if (candD >= want * 0.88) break; }
      }
      wantOff = bestP - CAM.pitch;
    }
  }
  CAM.cavePitchOff = damp(CAM.cavePitchOff || 0, wantOff, 7, dt);
  const effPitch = clamp(CAM.pitch + CAM.cavePitchOff, -0.45, 1.2);
  const cp = Math.cos(effPitch), sp = Math.sin(effPitch);
  const allowed = probeCam(effPitch, want);
  CAM.cd = allowed < CAM.cd ? allowed : damp(CAM.cd, allowed, 6, dt);
  camera.position.set(CAM.pivot.x + Math.sin(CAM.yaw) * cp * CAM.cd, CAM.pivot.y + sp * CAM.cd, CAM.pivot.z + Math.cos(CAM.yaw) * cp * CAM.cd);
  // Keep camera above floor — underground, NEVER fall back to overhead mountain terrainH!
  let gmin;
  if (camInCave) {
    const cf = caveFloorAt(camera.position.x, camera.position.z, Math.min(camera.position.y - 0.2, P.y + 0.5))
      ?? caveFloorAt(camera.position.x, camera.position.z, P.y + 0.2);
    const fl = floorAt(camera.position.x, camera.position.z, P.y);
    if (cf !== null) gmin = Math.max(cf, fl) + 0.30;
    else if (!inCaveAt(camera.position.x, camera.position.z, camera.position.y - 0.6) && terrainH(camera.position.x, camera.position.z) < P.y + 1.8) {
      gmin = Math.max(terrainH(camera.position.x, camera.position.z), fl) + 0.35;
    } else {
      gmin = Math.max(P.y - 0.15, fl) + 0.30;
    }
  } else {
    gmin = groundH(camera.position.x, camera.position.z, P.y) + 0.35;
  }
  if (camera.position.y < gmin) {
    if (!camInCave || caveSdfAt(camera.position.x, gmin, camera.position.z) < -0.18) {
      camera.position.y = gmin;
    } else {
      // Wedged under a very low overhang: nudge gently toward pivot instead of lifting into rock ceiling
      camera.position.lerp(CAM.pivot, 0.35);
    }
  }
  if (P.lock && !P.dead && !P.aiming) { camTmp.set(P.lock.pos.x, P.lock.y + (P.lock.lockY ?? (P.lock.type === 'boss' ? 1.8 : 1.1)), P.lock.pos.z); CAM.look.lerpVectors(CAM.pivot, camTmp, 0.35); }
  else CAM.look.copy(CAM.pivot);
  if (CAM.shake > 0) {
    CAM.shake = Math.max(0, CAM.shake - dt * 1.2);
    const s = CAM.shake * 0.25 * Math.min(1, CAM.cd / 1.5);
    const nx = camera.position.x + (Math.random() - 0.5) * s, ny = camera.position.y + (Math.random() - 0.5) * s;
    if (!camInCave || caveSdfAt(nx, ny, camera.position.z) < -0.18) { camera.position.x = nx; camera.position.y = ny; }
  }
  // Final underground safety guard: never allow camera lens inside cave rock after floor lift / damping / shake
  if (camInCave && surfaceH(camera.position.x, camera.position.z) > camera.position.y + 0.05 && caveSdfAt(camera.position.x, camera.position.y, camera.position.z) > -0.16) {
    const px0 = P.pos.x, py0 = P.y + head, pz0 = P.pos.z;
    const vx = camera.position.x - px0, vy = camera.position.y - py0, vz = camera.position.z - pz0;
    let lo = 0, hi = 1;
    for (let k = 0; k < 6; k++) {
      const m = (lo + hi) * 0.5;
      if (caveSdfAt(px0 + vx * m, py0 + vy * m, pz0 + vz * m) > -0.16) hi = m; else lo = m;
    }
    camera.position.set(px0 + vx * lo, py0 + vy * lo, pz0 + vz * lo);
  }
  // When forced close against a tight wall/corner, hide player mesh so backpack frame & hair never blind the lens
  if (rig) {
    const bodyD = Math.hypot(camera.position.x - P.pos.x, (camera.position.y - (P.y + head)) * 0.7, camera.position.z - P.pos.z);
    const hideR = P.eq.back ? 1.32 : 1.05;
    if (P.dead) rig.root.visible = true;
    else if (rig.root.visible && bodyD < hideR) rig.root.visible = false;
    else if (!rig.root.visible && bodyD > hideR + 0.14) rig.root.visible = true;
  }
  // Guard against degenerate lookAt when camera is pulled right onto CAM.pivot in a tight corner
  if (camera.position.distanceToSquared(CAM.look) < 0.0225) {
    CAM.look.set(camera.position.x - Math.sin(CAM.yaw) * cp, camera.position.y - sp, camera.position.z - Math.cos(CAM.yaw) * cp);
  }
  camera.lookAt(CAM.look);
}

// ---------------- item use ----------------
// the character creator shows the body standing still, breathing, gently turning
export function previewTick(dt, x, y, z, yaw) {
  P.pos.x = x; P.pos.z = z; P.y = y; P.yaw = yaw; P.state = 'move'; P.animSpeed = 0; P.vel.x = P.vel.z = 0; P.air = false; P.airK = 0; P.blocking = false; P.aimK = 0; P.draw = 0;
  rig.root.visible = true; animate(dt, weapon());
}
export function startUse(it, fn, kind = 'use') {
  if (P.dead || P.air || P.state !== 'move') return false;
  P.state = 'use'; P.stT = 0; P.useT = 0; P.useDone = false; P.useFn = fn; P.useClip = kind === 'bandage' ? 'bandage' : 'use';
  P.useDur = kind === 'bandage' ? 2.6 : kind === 'drink' ? 1.4 : 1.6; P.act = { dur: P.useDur };
  return true;
}
export function nearWater() {
  const g = groundH(P.pos.x, P.pos.z, P.y);
  if (g < WATER - 0.05 && Math.abs(P.y - WATER) < 1.3) return 'river';
  for (const o of W.inter) if (o.kind === 'well' && Math.hypot(o.x - P.pos.x, o.z - P.pos.z) < 2.6 && Math.abs((o.y ?? groundH(o.x, o.z)) - P.y) < 2.2) return 'well';
  return null;
}
