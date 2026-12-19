// Woodcraft: fell trees with an axe, build a campfire from firewood, and cook raw meat over any fire.
import { THREE, G, msg, emitNoise } from './core.js';
import { scene, addLight, MATS, Builder } from './gfx.js';
import { W, treesNear, fellTree, stumpTree, groundH, terrainH, queryCols, isIndoor, addFire } from './world.js';
import { mkItem, ITEMS } from './items.js';
import { P, startUse, dressPlayer, CAM, WEAPON_WEAR, bonuses } from './player.js';
import { sfx } from './audio.js';

const AXES = ['hatchet', 'woodaxe', 'beardedaxe', 'daneaxe', 'blackveinaxe'];
let fireGeo = null, emberGeo = null;
function geos() {
  if (fireGeo) return;
  let b = new Builder(1e6); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; b.box('rock', Math.cos(a) * 0.62, 0.1, Math.sin(a) * 0.62, 0.32, 0.22, 0.26, a, { col: [0.8, 0.8, 0.78, 1] }); }
  for (const a of [0.2, 1.3, 2.4]) { const m = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2 - 0.35)); m.setPosition(0, 0.2, 0); b.geo('bark', new THREE.CylinderGeometry(0.06, 0.07, 0.9, 5), m, [0.7, 0.6, 0.5, 1]); }
  fireGeo = b.one();
  b = new Builder(1e6); b.box('emis', 0, 0.12, 0, 0.5, 0.14, 0.5, 0.4, { col: [1, 0.45, 0.1, 1] }); b.box('emis', 0, 0.35, 0, 0.22, 0.4, 0.22, 0.9, { col: [1, 0.7, 0.2, 1] }); b.box('emis', 0.08, 0.28, -0.05, 0.16, 0.3, 0.16, 0.2, { col: [1, 0.55, 0.15, 1] }); emberGeo = b.one();
}
// the stump belongs to the tree's chunk of woodland, so it comes and goes with it
function stump(t) { stumpTree(t); }
// ---------------- felling ----------------
const falling = [];
G.felled = [];
G.chop = (w, heavy) => {
  const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
  let best = null, bd = 1e9;
  for (const t of treesNear(P.pos.x + fx, P.pos.z + fz, 2.6)) {
    const dx = t.x - P.pos.x, dz = t.z - P.pos.z, d = Math.hypot(dx, dz);
    if (d - 0.3 * t.s > (w.reach || 1.6) + 0.15 || (dx * fx + dz * fz) / (d || 1) < 0.55 || Math.abs(t.y - P.y) > 1.6) continue;
    if (d < bd) { bd = d; best = t; }
  }
  if (!best) return;
  if (!AXES.includes(P.eq.main?.t) && !ITEMS[P.eq.main?.t]?.chop) { sfx.thud(0.6); if (!G.axeHint) { G.axeHint = true; msg('You need a hatchet or an axe to fell trees'); } return; }
  const axeDmg = { blackveinaxe: 2.4, beardedaxe: 2.1, daneaxe: 1.9, woodaxe: 1.6 }[P.eq.main.t] || 1;
  best.hp -= axeDmg * (heavy ? 1.6 : 1);
  const b = bonuses();
  sfx.chop(); emitNoise(P.pos.x, P.pos.z, 12 * (1 + b.noiseMul)); CAM.shake = Math.max(CAM.shake, 0.06); G.hitStop = 0.05;
  if (P.eq.main) P.eq.main.cond = Math.max(0, P.eq.main.cond - 0.4 * WEAPON_WEAR * (1 + b.wearMul));
  if (best.hp <= 0) fall(best, Math.atan2(best.x - P.pos.x, best.z - P.pos.z));
  else if (!G.chopHint) { G.chopHint = true; msg('Keep swinging to fell it'); }
};
function fall(t, yaw) {
  fellTree(t); G.felled.push(t.id); stump(t);
  const g = new THREE.Group();
  for (const im of t.e.ims) { const m = new THREE.Mesh(im.geometry, im.material); m.rotation.y = t.ry - yaw; m.scale.setScalar(t.s); g.add(m); } g.position.set(t.x, t.y, t.z); g.rotation.y = yaw; scene.add(g);
  falling.push({ g, k: 0, t, yaw, landed: false });
  sfx.timber(); emitNoise(t.x, t.z, 30 * (1 + bonuses().noiseMul));
}
export function restoreFelled(ids) {
  // trees of chunks not scattered yet stay felled when their chunk comes (world.js reads W.felled)
  G.felled = (ids || []).slice(); W.felled = new Set(G.felled);
  for (const id of G.felled) { const t = W.trees[id]; if (t && t.alive) { fellTree(t); stump(t); } }
}
// ---------------- fires ----------------
const fires = [];
G.buildFire = () => {
  if (G.inv.countOf('firewood') < 2) { msg('A fire needs two bundles of firewood'); return; }
  if (P.state !== 'move' || P.air) { msg('Not now'); return; }
  const x = P.pos.x + Math.sin(P.yaw) * 1.4, z = P.pos.z + Math.cos(P.yaw) * 1.4, y = groundH(x, z, P.y);
  if (terrainH(x, z) < 0.3 || Math.abs(y - P.y) > 0.6) { msg('No place for a fire here'); return; }
  if (isIndoor(x, z, y + 1)) { msg('Not indoors, unless you want to smoke yourself out'); return; }
  for (const o of queryCols(x - 0.8, z - 0.8, x + 0.8, z + 0.8)) if (o.y1 > y + 0.2 && o.y0 < y + 2 && Math.abs(o.x - x) < o.ex + 0.6 && Math.abs(o.z - z) < o.ez + 0.6) { msg('Too cramped for a fire'); return; }
  if (startUse(null, () => {
    if (G.inv.countOf('firewood') < 2) return;
    if (!G.inv.takeOne('firewood') || !G.inv.takeOne('firewood')) return;
    makeFire(x, y, z, 420); sfx.ignite(); msg('The kindling catches');
  }, 'bandage')) sfx.whoosh(0.3);
};
function makeFire(x, y, z, life) {
  geos();
  const base = new THREE.Mesh(fireGeo, MATS.A), em = new THREE.Mesh(emberGeo, MATS.A);
  base.position.set(x, y, z); em.position.set(x, y, z); base.rotation.y = Math.random() * 6; scene.add(base, em);
  const light = addLight(x, y + 0.9, z, 0xff8030, 11, 1.4);
  const f = addFire(x, y, z, 'player', { until: G.t + life, base, em, light });
  fires.push(f);
  if (fires.length > 5) dropFire(fires[0]);
  emitNoise(x, z, 10);
  return f;
}
function dropFire(f) { scene.remove(f.base, f.em); f.light.on = false; f.lit = false; const i = W.fires.indexOf(f); if (i >= 0) W.fires.splice(i, 1); const j = fires.indexOf(f); if (j >= 0) fires.splice(j, 1); const k = G.lights.indexOf(f.light); if (k >= 0) G.lights.splice(k, 1); }
export function saveFires() { return fires.filter((f) => f.lit).map((f) => [+f.x.toFixed(2), +f.y.toFixed(2), +f.z.toFixed(2), Math.round(f.until - G.t)]); }
export function restoreFires(list) { for (const f of fires.slice()) dropFire(f); for (const [x, y, z, l] of list || []) if (l > 5) makeFire(x, y, z, l); }
export function clearCamp() {
  for (const f of fires.slice()) dropFire(f);
  fires.length = 0;
  for (let i = W.fires.length - 1; i >= 0; i--) {
    const f = W.fires[i];
    if (f.kind === 'player') {
      if (f.base) scene.remove(f.base);
      if (f.em) scene.remove(f.em);
      if (f.light) { f.light.on = false; const k = G.lights.indexOf(f.light); if (k >= 0) G.lights.splice(k, 1); }
      W.fires.splice(i, 1);
    }
  }
  for (const f of falling) scene.remove(f.g);
  falling.length = 0;
  if (Array.isArray(G.felled)) G.felled.length = 0;
  else if (G.felled?.clear) G.felled.clear();
  else G.felled = [];
  if (W.felled?.clear) W.felled.clear();
  warmT = 0;
}
// ---------------- cooking ----------------
export function rawMeat() { const out = []; for (const s of ['back', 'body', 'legs', 'cloak']) { const c = P.eq[s]?.cargo; if (c) for (const it of c.items) if (it.t === 'rawmeat') out.push(it); } return out; }
G.cook = (f) => {
  const isPot = f?.kind === 'pot';
  const raw = rawMeat(); if (!raw.length) { msg(isPot ? 'The cooking pot simmers over banked coals — bring raw meat to cook it' : 'You have nothing to cook'); return; }
  if (startUse(null, () => {
    if (f && (f.lit === false || Math.hypot(f.x - P.pos.x, f.z - P.pos.z) > 4.0 || Math.abs((f.y ?? groundH(f.x, f.z)) - P.y) > 2.5)) return;
    let n = 0; for (const it of rawMeat()) { it.t = 'cookedmeat'; n += it.q || 1; }
    if (!n) return;
    msg(isPot ? (n > 1 ? `You cook ${n} cuts of meat in the pot` : 'You cook the meat in the pot') : (n > 1 ? `You roast ${n} cuts of meat` : 'You roast the meat')); G.hudDirty = true; G.invRefresh && G.invRefresh();
  }, 'bandage')) { sfx.sizzle(); P.useDur = 3.2; P.act = { dur: 3.2 }; }
  else msg('Not now');
};
// ---------------- fletching: shafts from firewood, heads from antler, feathers from hens ----------------
const hasKnife = () => P.eq.main?.t === 'knife' || P.eq.main2?.t === 'knife' || G.inv.countOf('knife') > 0;
export const fletchable = () => Math.min(10, G.inv.countOf('shafts'), G.inv.countOf('arrowhead'), Math.floor(G.inv.countOf('feather') / 2));
function yieldItem(t, q) { const it = mkItem(t, { q }); if (!G.inv.give(it)) { G.inv.dropGround(it); msg('No room: it lies at your feet', '#d9963f'); } }
G.hasKnife = hasKnife; G.fletchable = fletchable;
G.craft = (what) => {
  if (P.state !== 'move' || P.air) { msg('Not now'); return; }
  if ((what === 'shafts' || what === 'heads' || what === 'strips' || what === 'pouch') && !hasKnife()) { msg('You need a hunting knife'); return; }
  let fn, dur;
  if (what === 'shafts') {
    if (!G.inv.countOf('firewood')) { msg('You need firewood'); return; }
    dur = 3; fn = () => { if (G.inv.takeOne('firewood')) { yieldItem('shafts', 6); msg('You whittle six arrow shafts'); } };
  } else if (what === 'heads') {
    if (!G.inv.countOf('antler')) { msg('You need a deer antler'); return; }
    dur = 3.5; fn = () => { if (G.inv.takeOne('antler')) { yieldItem('arrowhead', 8); msg('You carve eight arrowheads'); } };
  } else if (what === 'strips') {
    if (!G.inv.countOf('pelt')) { msg('You need a pelt'); return; }
    dur = 3; fn = () => { if (G.inv.takeOne('pelt')) { yieldItem('rag', 4); msg('You cut the hide into rags'); } };
  } else if (what === 'pouch') {
    if (!G.inv.countOf('pelt')) { msg('You need a pelt'); return; }
    dur = 3.5;
    fn = () => {
      if (G.inv.takeOne('pelt')) {
        const it = mkItem('shoulderbag');
        if (!P.eq.back) { P.eq.back = it; dressPlayer(); msg('You stitch a shoulder bag from the pelt and sling it on'); }
        else if (G.inv.give(it)) msg('You stitch a shoulder bag from the pelt');
        else { G.inv.dropGround(it); msg('You stitch a shoulder bag — no room, so it lies at your feet', '#d9963f'); }
        G.hudDirty = true; G.invRefresh && G.invRefresh();
      }
    };
  } else {
    const n = fletchable(); if (!n) { msg('Each arrow needs a shaft, an arrowhead and two feathers'); return; }
    dur = Math.min(4.5, 1.4 + n * 0.3);
    fn = () => { const k = fletchable(); if (!k) return; for (let i = 0; i < k; i++) { G.inv.takeOne('shafts'); G.inv.takeOne('arrowhead'); G.inv.takeOne('feather'); G.inv.takeOne('feather'); } yieldItem('arrow', k); msg(k > 1 ? `You fletch ${k} arrows` : 'You fletch an arrow'); };
  }
  if (startUse(null, fn, 'bandage')) { P.useDur = dur; P.act = { dur }; sfx.bandage(); }
};
export function nearFire(x, z, r = 2.4, y = P.y) { for (const f of W.fires) if (f.lit && Math.hypot(f.x - x, f.z - z) < r && Math.abs((f.y ?? groundH(f.x, f.z)) - y) < 2.2) return f; return null; }

let warmT = 0;
export function updateCamp(dt) {
  for (let i = falling.length - 1; i >= 0; i--) {
    const f = falling[i]; f.k += dt;
    const k = Math.min(1, Math.pow(f.k / 1.6, 2.2));
    f.g.rotation.x = k * Math.PI / 2 * 0.96;
    if (k >= 1 && !f.landed) {
      f.landed = true; sfx.thud(1.2); if (Math.hypot(f.t.x - P.pos.x, f.t.z - P.pos.z) < 18) CAM.shake = Math.max(CAM.shake, 0.25);
      const tk = f.t.kind;
      const n = (tk === 'oak' || tk === 'autumn' || tk === 'willow') ? 3 + Math.floor(Math.random() * 2)
        : (tk === 'pine' || tk === 'cypress' || tk === 'birch') ? 2 + Math.floor(Math.random() * 2) : 2;
      const dx = Math.sin(f.yaw), dz = Math.cos(f.yaw), L = 2.2 * f.t.s;
      G.inv.dropGround(mkItem('firewood', { q: Math.min(4, n) }), f.t.x + dx * L, f.t.z + dz * L, f.t.y);
      // anything standing where the trunk came down gets a nasty surprise
      for (const z of G.targets()) if (!z.dead && !z.rangedOnly && z.type !== 'boss' && Math.abs(z.y - f.t.y) < 2.5) { const px = z.pos.x - f.t.x, pz = z.pos.z - f.t.z, along = px * dx + pz * dz, side = Math.abs(px * dz - pz * dx); if (along > 0.5 && along < 5 * f.t.s && side < 1) z.takeHit(60, 80, { x: f.t.x, z: f.t.z }, { heavy: true }); }
    }
    if (f.k > 3.2) f.g.position.y -= dt * 1.2;
    if (f.k > 4.6) { scene.remove(f.g); falling.splice(i, 1); }
  }
  for (const f of fires.slice()) {
    if (G.t > f.until) { dropFire(f); continue; }
    const left = f.until - G.t, s = 0.85 + Math.sin(G.t * 13 + f.x) * 0.08 + Math.sin(G.t * 7.3) * 0.05;
    f.em.scale.set(1, s * Math.min(1, left / 40 + 0.25), 1); f.light.int = 1.4 * Math.min(1, left / 40 + 0.3);
  }
  // resting by a fire mends a little
  warmT -= dt;
  if (warmT <= 0) {
    warmT = 1;
    const f = nearFire(P.pos.x, P.pos.z, 3.2, P.y);
    if (f && !P.dead && P.hp < P.maxHp && !G.targets().some((z) => !z.dead && z.type !== 'part' && (z.S ? (z.aggro || (z.alert && z.S.dmg)) : z.alert))) {
      P.hp = Math.min(P.maxHp, P.hp + 0.6);
    }
  }
}
