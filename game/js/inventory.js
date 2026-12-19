import { G, msg, rng, clamp, keyText, onInputDevice } from './core.js';
import { ITEMS, SLOTS, slotFor, canEquipIn, defaultSlotFor, dims, fits, findSpot, addTo, condName, icon, mkItem, itemMesh, rollItem, fillContainer } from './items.js';
import { P, dressPlayer, armor, weapon, startUse, nearWater, bonuses, onMainEquipChanged } from './player.js';
import { W, groundH } from './world.js';
import { scene } from './gfx.js';
import { sfx } from './audio.js';

export const INV = { open: false, ext: null };
const isLight = (it) => !!(it && ITEMS[it.t]?.cat === 'torch');
const isJewelry = (d) => !!(d && (d.cat === 'ring' || d.cat === 'neck'));
G.inv = { findType, findLight, equip, open: () => openInv(), give, dropGround: (it, x, z, y) => dropGround(it, x, z, y), takeOne: (t) => takeOne(t), countOf: (t) => countOf(t) };
const CELL = 40;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
const SLOT_LABEL = { head: 'Head', body: 'Body', legs: 'Legs', feet: 'Feet', cloak: 'Cloak', back: 'Back', neck: 'Necklace', ring1: 'Left ring', ring2: 'Right ring', main: 'Right hand', off: 'Left hand', main2: 'Spare right', off2: 'Spare left' };
const RARITY_LABEL = { uncommon: 'Uncommon', rare: 'Rare', relic: 'Relic' };
const FX_FMT = [
  ['maxHp', (v) => `${v > 0 ? '+' : ''}${Math.round(v)} Max Health`],
  ['maxSt', (v) => `${v > 0 ? '+' : ''}${Math.round(v)} Max Stamina`],
  ['hpRegen', (v) => `+${+v.toFixed(2)} Health / sec`],
  ['stRegen', (v) => `+${Math.round(v * 100)}% Stamina Regen`],
  ['healMul', (v) => `+${Math.round(v * 100)}% Healing Received`],
  ['armor', (v) => `+${Math.round(v)} Armour`],
  ['poise', (v) => `+${Math.round(v)} Poise`],
  ['blockStab', (v) => `+${Math.round(v)} Guard Stability`],
  ['dmgMul', (v) => `+${Math.round(v * 100)}% Melee Damage`],
  ['rangedDmgMul', (v) => `+${Math.round(v * 100)}% Ranged Damage`],
  ['rangedSpdMul', (v) => `+${Math.round(v * 100)}% Bow Draw & Reload Speed`],
  ['critChance', (v) => `+${Math.round(v * 100)}% Critical Chance`],
  ['backstabMul', (v) => `+${Math.round(v * 100)}% Backstab Damage`],
  ['atkSpdMul', (v) => `+${Math.round(v * 100)}% Attack Speed`],
  ['poiseDmgMul', (v) => `+${Math.round(v * 100)}% Poise Break`],
  ['atkStamMul', (v) => `${v < 0 ? '-' : '+'}${Math.abs(Math.round(v * 100))}% Attack Stamina Cost`],
  ['dodgeStamMul', (v) => `${v < 0 ? '-' : '+'}${Math.abs(Math.round(v * 100))}% Dodge Stamina Cost`],
  ['moveSpdMul', (v) => `+${Math.round(v * 100)}% Movement Speed`],
  ['iframeBonus', (v) => `+${+v.toFixed(2)} s Dodge Invulnerability`],
  ['wearMul', (v) => `${v < 0 ? '-' : '+'}${Math.abs(Math.round(v * 100))}% Gear Wear`],
  ['stealthMul', (v) => `${v < 0 ? '-' : '+'}${Math.abs(Math.round(v * 100))}% Detection Range`],
  ['noiseMul', (v) => `${v < 0 ? '-' : '+'}${Math.abs(Math.round(v * 100))}% Footstep Noise`],
  ['lightRangeMul', (v) => `+${Math.round(v * 100)}% Light Radius`],
  ['burnMul', (v) => `+${Math.round(v * 100)}% Fuel Burn Time`],
  ['innateLight', () => 'Faint innate light aura'],
  ['bleedRes', (v) => `+${Math.round(v * 100)}% Bleed Resistance`],
  ['feverRes', (v) => `+${Math.round(v * 100)}% Rot-Fever Resistance`],
  ['fireRes', (v) => `+${Math.round(v * 100)}% Fire Resistance`],
  ['fallRes', (v) => `+${Math.round(v * 100)}% Fall Damage Resistance`],
  ['lifeSteal', (v) => `Heal ${+v.toFixed(1)} HP on melee hit`],
  ['killHeal', (v) => `Heal ${Math.round(v)} HP on kill`],
  ['lootLuck', (v) => `+${Math.round(v * 100)}% Loot Fortune`],
  ['lootCond', (v) => `+${Math.round(v * 100)}% Found Gear Condition`],
];
function formatFx(fx) {
  if (!fx) return [];
  const out = [];
  for (const [k, fn] of FX_FMT) { const v = fx[k]; if (v && Math.abs(v) > 1e-6) out.push(fn(v)); }
  return out;
}

// ---------------- where items live ----------------
export function cargos() { const out = []; for (const s of ['back', 'body', 'legs', 'cloak']) { const it = P.eq[s]; if (it && it.cargo) out.push({ key: 'cargo:' + s, label: ITEMS[it.t].name, cont: it.cargo, it }); } return out; }
let groundCont = { w: 6, h: 2, items: [] };
function contByKey(k) { if (k === 'ext') return INV.ext?.cont; if (k === 'ground') return groundCont; return cargos().find((c) => c.key === k)?.cont; }
export function locate(it) {
  for (const s of SLOTS) if (P.eq[s] === it) return { slot: s };
  for (const c of cargos()) if (c.cont.items.includes(it)) return { key: c.key, cont: c.cont };
  if (INV.ext && INV.ext.cont.items.includes(it)) return { key: 'ext', cont: INV.ext.cont };
  const g = W.ground.find((q) => q.item === it); if (g) return { ground: g };
  return null;
}
export function owned(it) { const L = locate(it); return !!(L && (L.slot || (L.key && L.key.startsWith('cargo')))); }
function stillAt(it, loc) {
  if (!loc) return null;
  if (loc.slot) return P.eq[loc.slot] === it ? loc : null;
  if (loc.cont) return loc.cont.items.includes(it) ? loc : null;
  if (loc.ground) return W.ground.includes(loc.ground) && loc.ground.item === it ? loc : null;
  return null;
}
export function detach(it, loc = null) {
  const L = stillAt(it, loc) || locate(it); if (!L) return false;
  if (L.slot) { P.eq[L.slot] = null; if (L.slot === 'off' && isLight(it)) P.torchLit = false; if (L.slot === 'main') onMainEquipChanged(); dressPlayer(); }
  else if (L.cont) { const i = L.cont.items.indexOf(it); if (i >= 0) L.cont.items.splice(i, 1); }
  else if (L.ground) removeGround(L.ground);
  return true;
}
export function give(it) {
  const d = ITEMS[it.t];
  if (d.stack) {
    for (const s of ['off', 'off2']) {
      const o = P.eq[s];
      if (o && o !== it && o.t === it.t && o.q < d.stack) {
        const m = Math.min(d.stack - o.q, it.q);
        o.q += m; it.q -= m;
        if (it.q <= 0) { G.hudDirty = true; return true; }
      }
    }
  }
  for (const c of cargos()) if (addTo(c.cont, it)) return true;
  return false;
}
export function findById(id) { if (id == null) return null; for (const s of SLOTS) if (P.eq[s]?.id === id) return P.eq[s]; for (const c of cargos()) for (const it of c.cont.items) if (it.id === id) return it; return null; }
export function findType(t) { for (const c of cargos()) for (const it of c.cont.items) if (it.t === t && (!isLight(it) || it.fuel > 0)) return it; return null; }
export function findLight() {
  let best = null, bt = -1, bf = -1;
  for (const c of cargos()) for (const it of c.cont.items) {
    if (!isLight(it) || !(it.fuel > 0)) continue;
    const t = ITEMS[it.t].tier || 1, f = it.fuel || 0;
    if (t > bt || (t === bt && f > bf)) { best = it; bt = t; bf = f; }
  }
  return best;
}
function allOwned() { const out = []; for (const s of SLOTS) if (P.eq[s]) out.push(P.eq[s]); for (const c of cargos()) out.push(...c.cont.items); return out; }
export function dumpAll() {
  const out = [];
  for (const s of SLOTS) { const it = P.eq[s]; if (!it) continue; if (it.cargo) { out.push(...it.cargo.items); it.cargo.items = []; } out.push(it); P.eq[s] = null; }
  return out;
}

export function equip(it, slot) {
  const d = ITEMS[it.t]; slot = slot || defaultSlotFor(d, P.eq); if (!canEquipIn(d, slot)) return false;
  const from = locate(it); const old = P.eq[slot];
  if (old === it) return true;
  if (old && d.stack && old.t === it.t && old.q < d.stack) {
    const m = Math.min(d.stack - old.q, it.q);
    old.q += m; it.q -= m;
    if (it.q <= 0) detach(it);
    sfx.pickup(); refresh();
    return true;
  }
  const gx = it.x, gy = it.y, gpos = from?.ground ? [from.ground.x, from.ground.z, from.ground.y] : null;
  const prevMain = P.eq.main;
  detach(it); P.eq[slot] = it;
  if (old) {
    if (slot === 'off' && isLight(old)) P.torchLit = false;
    // 1) whatever the old piece held moves into the new one, then into the other bags you wear
    const stuff = old.cargo ? old.cargo.items.splice(0) : [];
    let left = moveInto(stuff, uniq([it.cargo, ...cargos().map((c) => c.cont)]));
    const kept = stuff.length - left.length;
    // 2) the old piece goes back where the new one came from
    let placed = false;
    if (from?.slot && !P.eq[from.slot] && canEquipIn(ITEMS[old.t], from.slot)) { P.eq[from.slot] = old; placed = true; }
    if (!placed && from && from.cont && fits(from.cont, old, gx, gy, old.rot)) { old.x = gx; old.y = gy; from.cont.items.push(old); placed = true; }
    if (!placed && from && from.cont) placed = addTo(from.cont, old);
    if (!placed) placed = give(old);
    if (!placed) { dropGround(old, gpos?.[0], gpos?.[1], gpos?.[2]); msg(ITEMS[old.t].name + ' dropped'); }
    // 3) anything still left goes into that same place (the chest, say), and failing that the floor
    const overflow = left.length;
    left = moveInto(left, uniq([from?.cont, INV.ext?.cont]).filter((c) => c !== old.cargo));
    for (const x of left) dropGround(x, gpos?.[0], gpos?.[1], gpos?.[2]);
    const stored = overflow - left.length, where = INV.ext && from?.cont === INV.ext.cont ? INV.ext.name : 'the container';
    if (stuff.length) {
      const parts = [];
      if (kept) parts.push(`${kept} moved to the ${ITEMS[it.t].name}`);
      if (stored) parts.push(`${stored} left in ${INV.ext && from?.cont === INV.ext.cont ? 'the ' + where : 'your other gear'}`);
      if (left.length) parts.push(`${left.length} dropped on the ground`);
      msg('Your things: ' + parts.join(', '), left.length ? '#d9963f' : undefined);
    }
  }
  if (P.eq.main !== prevMain) onMainEquipChanged();
  dressPlayer(); sfx.pickup(); refresh();
  return true;
}
const uniq = (arr) => arr.filter((c, i, a) => c && a.indexOf(c) === i);
// try each container in turn for each item; returns what did not fit (stacks may part-merge on the way)
function moveInto(items, targets) {
  const left = [];
  for (const x of items) { x.x = 0; x.y = 0; x.rot = false; if (!targets.some((c) => c !== x.cargo && addTo(c, x))) left.push(x); }
  return left;
}
// a piece that leaves your body is emptied: its contents go into the bags you still wear,
// then the container you have open, then the floor. Nothing stays inside unworn gear.
export function spill(bag) {
  if (!bag || !bag.cargo || !bag.cargo.items.length) return;
  const stuff = bag.cargo.items.splice(0);
  const left = moveInto(stuff, uniq([...cargos().map((c) => c.cont), INV.ext?.cont]).filter((c) => c !== bag.cargo));
  for (const x of left) dropGround(x);
  if (left.length) msg(`${left.length} item${left.length > 1 ? 's' : ''} from the ${ITEMS[bag.t].name} went on the ground`, '#d9963f');
}
// keep the rule true everywhere (older saves, odd paths): unworn gear never carries anything
function normalize() {
  // anything that no longer fits where it lies (an item that changed size since it was put there) is moved to a free place
  for (const cont of [...cargos().map((c) => c.cont), INV.ext?.cont]) if (cont) for (const x of [...cont.items]) if (!fits(cont, x, x.x, x.y, x.rot)) { const sp = findSpot(cont, x); if (sp) { x.x = sp.x; x.y = sp.y; x.rot = sp.rot; } }
  const loose = [];
  for (const c of cargos()) for (const x of c.cont.items) if (x.cargo?.items.length) loose.push(x);
  if (INV.ext) for (const x of INV.ext.cont.items) if (x.cargo?.items.length) loose.push(x);
  for (const x of loose) spill(x);
}
export function unequip(slot) {
  const it = P.eq[slot]; if (!it) return;
  P.eq[slot] = null; if (slot === 'off') P.torchLit = false;
  if (slot === 'main') onMainEquipChanged();
  spill(it);
  let stored = false;
  for (const c of cargos()) if (addTo(c.cont, it)) { stored = true; break; }
  if (!stored && !(INV.ext && addTo(INV.ext.cont, it))) dropGround(it);
  dressPlayer(); refresh();
}

// ---------------- ground items ----------------
export function dropGround(it, x, z, y = P.y) {
  x = x ?? P.pos.x + (Math.random() - 0.5) * 0.9; z = z ?? P.pos.z + (Math.random() - 0.5) * 0.9;
  const g = { x, y: groundH(x, z, y ?? P.y), z, ry: Math.random() * 6.28, item: it, mesh: null }; W.ground.push(g); spawnGroundMesh(g);
  for (let i = 0; i < 5; i++) if (P.hot[i] === it.id) P.hot[i] = null;
}
function removeGround(g) {
  const i = W.ground.indexOf(g); if (i >= 0) W.ground.splice(i, 1);
  if (g.mesh) { scene.remove(g.mesh); g.mesh = null; }
  const gi = groundCont.items.indexOf(g.item); if (gi >= 0) groundCont.items.splice(gi, 1);
}
function spawnGroundMesh(g) { const m = itemMesh(g.item.t), bb = m.geometry.boundingBox; m.position.set(g.x, g.y + 0.03 - (bb ? Math.max(0, bb.min.y) : 0), g.z); m.rotation.y = g.ry; m.matrixAutoUpdate = false; m.updateMatrix(); scene.add(m); g.mesh = m; }
let gTick = 0;
export function updateGround(dt) {
  gTick -= dt; if (gTick > 0) return; gTick = 0.5;
  for (const g of W.ground) {
    const d = Math.hypot(g.x - P.pos.x, g.z - P.pos.z);
    if (d < 34) {
      if (!g.item) { if (g.type) { g.item = mkItem(g.type, g.opts || {}); g.type = null; } else if (g.table) { g.item = rollItem(g.table, rng(g.seed)); g.table = null; } }
      if (!g.mesh && g.item) spawnGroundMesh(g);
    }
    else if (d > 40 && g.mesh) { scene.remove(g.mesh); g.mesh = null; }
  }
}
function buildGround() {
  const near = W.ground.filter((g) => g.item && Math.hypot(g.x - P.pos.x, g.z - P.pos.z) < 2.4 && Math.abs(g.y - P.y) < 2);
  groundCont = { w: 6, h: 40, items: [] };
  for (const g of near) { const it = g.item; const s = findSpot(groundCont, it); if (s) { it.x = s.x; it.y = s.y; it.rot = s.rot; groundCont.items.push(it); } }
  let mh = 2; for (const it of groundCont.items) mh = Math.max(mh, it.y + dims(it)[1] + 1); groundCont.h = Math.min(mh, 40);
}

// ---------------- open / close ----------------
function setInvSec(sec) {
  const inv = $('inv'), tabs = $('invTabs');
  if (inv) inv.dataset.sec = sec;
  if (tabs) for (const b of tabs.querySelectorAll('button[data-sec]')) b.classList.toggle('on', b.dataset.sec === sec);
}
export function openInv(ext) {
  P.draw = 0; P.aiming = false;
  INV.open = true; INV.ext = ext || null; $('inv').classList.remove('hide');
  setInvSec(ext ? 'vic' : 'cargo');
  if (document.pointerLockElement) { G.quietUnlock = true; document.exitPointerLock(); }
  sfx.ui(); buildGround(); render();
}
export function closeInv(relock = true) { INV.open = false; INV.ext = null; $('inv').classList.add('hide'); $('invMoveBar')?.classList.add('hide'); hideTip(); hideCtx(); cancelDrag(); if (relock) G.relock && G.relock(); }
export function refresh() { normalize(); if (INV.open) { if (!drag) buildGround(); render(); } G.hudDirty = true; }

// ---------------- rendering ----------------
const IDX = new Map();
function render() {
  IDX.clear();
  const vic = $('vic'); vic.innerHTML = '';
  $('vicHint').textContent = INV.ext ? '' : 'nothing searched';
  if (INV.ext) vic.append(section(INV.ext.name, `${INV.ext.cont.w}×${INV.ext.cont.h}`, 'ext', INV.ext.cont));
  vic.append(section('Ground', 'drag here to drop', 'ground', groundCont));
  const doll = $('doll'); doll.innerHTML = '';
  // hands either side of the head; trunk layers (clothes, cloak, bag); jewelry row; legs and feet; spare loadout
  const order = ['main', 'head', 'off', 'body', 'cloak', 'back', 'ring1', 'neck', 'ring2', 'legs', 'feet', null, 'main2', 'swap', 'off2'];
  for (const s of order) {
    if (!s) { doll.append(el('div')); continue; }
    if (s === 'swap') { const b = el('button', 'swapBtn'); b.innerHTML = `⇄<br><small>Swap (${keyText('swap')})</small>`; b.title = `Swap to the spare loadout (${keyText('swap')})`; b.onclick = () => G.swapLoadout && G.swapLoadout(); doll.append(b); continue; }
    const d = el('div', s === 'ring1' || s === 'ring2' || s === 'neck' ? 'slot jewel' : 'slot'); d.dataset.slot = s; d.innerHTML = `<em>${SLOT_LABEL[s]}</em>`;
    if (P.eq[s]) d.append(itemEl(P.eq[s], true));
    doll.append(d);
  }
  const hb = $('hbSlots'); hb.innerHTML = '';
  for (let i = 0; i < 5; i++) { const d = el('div', 'slot'); d.dataset.hot = i; d.innerHTML = `<em>${i + 1}</em>`; const it = findById(P.hot[i]); if (it) d.append(itemEl(it, true, true)); hb.append(d); }
  const cg = $('cargo'); cg.innerHTML = '';
  const cs = cargos();
  if (!cs.length) cg.innerHTML = '<p class="hint">No pockets. Wear a tunic, trousers or a pack to carry things.</p>';
  for (const c of cs) cg.append(section(c.label, `${c.cont.w}×${c.cont.h}`, c.key, c.cont));
  const bn = bonuses();
  $('wt').textContent = ''; $('wt').style.color = '';
  const w = weapon(), effDmg = w.ranged ? Math.round(w.rdmg * (1 + (bn.rangedDmgMul || 0))) : Math.round(w.dmg * (1 + (bn.dmgMul || 0)));
  $('capHint').textContent = cs.reduce((a, c) => a + c.cont.w * c.cont.h, 0) + ' slots';
  $('stats').innerHTML = [
    ['Health', Math.round(P.hp) + ' / ' + Math.round(P.maxHp)],
    ['Stamina', Math.round(P.st) + ' / ' + Math.round(P.maxSt)],
    ['Healing', P.regen > 0.5 ? '+' + Math.round(P.regen) + ' over time' : '\u2014'],
    ['Armour', Math.round(armor())],
    ['Weapon', esc(w.name) + ' · ' + effDmg + ' dmg'],
  ].map(([a, b]) => `<span>${a}</span><b>${b}</b>`).join('');
  const fxSum = $('fxSum');
  if (fxSum) {
    const lines = formatFx(bn);
    if (lines.length) {
      fxSum.innerHTML = '<h3>Gear Effects</h3><ul>' + lines.map((s) => `<li>${esc(s)}</li>`).join('') + '</ul>';
      fxSum.classList.remove('hide');
    } else {
      fxSum.innerHTML = '';
      fxSum.classList.add('hide');
    }
  }
  // a moving item's place survives the redraw (the grids are new elements)
  if (drag?.sticky) { if (drag.pad) padTarget(drag.t); else { drag.t = targetAt(drag.mx, drag.my); preview(drag.t); } }
}
function section(title, hint, key, cont) { const s = el('div', 'sec'); s.innerHTML = `<h3>${esc(title)}<span>${esc(hint)}</span></h3>`; s.append(gridEl(key, cont)); return s; }
function gridEl(key, cont) {
  const g = el('div', 'grid'); g.dataset.cont = key; g.style.width = cont.w * CELL + 2 + 'px'; g.style.height = cont.h * CELL + 2 + 'px';
  for (const it of cont.items) g.append(itemEl(it)); return g;
}
function itemEl(it, fill, ref) {
  IDX.set(it.id, it);
  const d = ITEMS[it.t]; const [w, h] = dims(it); const e = el('div', 'it'); e.dataset.id = it.id; if (ref) e.dataset.ref = '1'; if (d.rarity) e.classList.add('r-' + d.rarity); if (drag?.sticky && drag.it === it) e.classList.add('moving');
  const img = new Image(); img.src = icon(it.t); img.alt = '';
  if (!fill) { e.style.left = it.x * CELL + 'px'; e.style.top = it.y * CELL + 'px'; e.style.width = w * CELL + 'px'; e.style.height = h * CELL + 'px'; img.style.width = d.w * CELL + 'px'; img.style.height = d.h * CELL + 'px'; img.style.transform = `translate(-50%,-50%)${it.rot ? ' rotate(90deg)' : ''}`; }
  else { const bw = ref ? 40 : 68, bh = ref ? 36 : isJewelry(d) ? 44 : 56; const sc = Math.min(bw / (d.w * CELL), bh / (d.h * CELL), 1.2); img.style.width = d.w * CELL * sc + 'px'; img.style.height = d.h * CELL * sc + 'px'; img.style.transform = 'translate(-50%,-50%)'; }
  e.append(img);
  if (d.stack) { const q = el('span', 'q'); q.textContent = it.q; e.append(q); }
  if (d.cap) { const q = el('span', 'q'); q.textContent = Math.round(it.liq) + '%'; e.append(q); }
  if (isLight(it)) { const q = el('span', 'q'); q.textContent = Math.round((it.fuel || 0) * 100) + '%'; e.append(q); }
  if (!['food', 'med', 'drink', 'map', 'ring', 'neck', 'key', 'ammo', 'torch'].includes(d.cat)) { const c = el('i', 'c'); c.style.background = condName(it.cond)[1]; e.append(c); }
  return e;
}

// ---------------- tooltip / context menu ----------------
function tipFor(it) {
  const d = ITEMS[it.t]; const L = [];
  if (d.rarity) {
    const kind = d.cat === 'ring' ? 'Ring' : d.cat === 'neck' ? 'Necklace' : '';
    L.push(`<p class="r-sub r-${d.rarity}">${RARITY_LABEL[d.rarity] || ''}${kind ? ' ' + kind : ''}</p>`);
  }
  if (!['food', 'med', 'drink', 'map', 'ring', 'neck', 'key', 'ammo', 'torch'].includes(d.cat)) { const [cn, cc] = condName(it.cond); L.push(`<p style="color:${cc}">${cn}</p>`); }
  if (d.fx) for (const line of formatFx(d.fx)) L.push(`<p class="fx-line">${esc(line)}</p>`);
  if (d.ranged) L.push(`<p>Shot damage ${d.rdmg} \u00b7 ${d.ranged === 'bow' ? 'Draw ' + d.draw + ' s' : 'Reload ' + d.reload + ' s'} \u00b7 Uses ${ITEMS[d.ammo].name.toLowerCase()}</p><p>Headshots \u00d72.2 \u00b7 unaware targets \u00d71.6</p>${d.ranged === 'xbow' ? `<p>${it.loaded ? 'Loaded' : 'Not loaded'}</p>` : ''}`);
  else if (d.cat === 'thrown') L.push(`<p>Damage ${d.rdmg} each \u00b7 ${G.pad ? 'throw from the quickbar' : 'press G to throw'}</p>`);
  else if (d.cat === 'weapon') L.push(`<p>Damage ${d.dmg} · Reach ${d.reach} m · ${{ thrust: 'Thrust', pike: 'Thrust', blunt: 'Strike', flail: 'Strike', staff: 'Strike', pole: 'Cleave', great: 'Cleave', greataxe: 'Slash', greatclub: 'Blunt' }[d.style] || 'Slash'}${d.two ? ' · Two-handed' : ''}</p><p>Stamina ${d.stam} · Poise ${d.poise}${d.ap ? ' · Pierces armour' : ''}${d.over ? ' · Beats shields' : ''}</p>`);
  if (isLight(it)) {
    const pct = Math.round((it.fuel || 0) * 100), secs = (it.fuel || 0) * (d.burn || 720) * (1 + (bonuses().burnMul || 0));
    const rem = secs <= 0 ? 'empty' : secs < 60 ? '< 1 min remaining' : `~${Math.ceil(secs / 60)} min remaining`;
    L.push(`<p style="color:#e8b86a">Fuel ${pct}% \u00b7 ${rem}</p>`);
    if (d.refill && ITEMS[d.refill]) L.push(`<p>Refills with ${esc(ITEMS[d.refill].name)}</p>`);
  }
  if (d.block) L.push(`<p>Blocks ${Math.round(d.block * 100)}% · Stability ${d.stab}</p>`);
  if (d.fireBlock) L.push('<p style="color:#e8c66a">Blocks dragonfire</p>');
  if (d.armor) L.push(`<p>Armour ${d.armor}</p>`);
  if (d.cargo) L.push(`<p>Holds ${d.cargo[0]}×${d.cargo[1]}</p>`);
  if (d.regen && d.cat === 'food') L.push(`<p style="color:#8db36a">Heals ${d.regen} over time${d.sick ? ' \u00b7 may sicken you' : ''}</p>`);
  if (d.heal) L.push(`<p style="color:#8db36a">Heals ${d.heal}${d.cap ? ' per swallow' : ''} at once</p>`);
  const desc = G.pad && d.padDesc ? d.padDesc : d.desc; if (desc) L.push(`<p><i>${esc(desc)}</i></p>`);
  return `<h4${d.rarity ? ` class="r-${d.rarity}"` : ''}>${esc(d.name)}</h4>` + L.join('');
}
const tip = () => $('tip');
function showTip(it, x, y) { const t = tip(); t.innerHTML = tipFor(it); t.classList.remove('hide'); const r = t.getBoundingClientRect(); t.style.left = Math.min(x + 16, innerWidth - r.width - 8) + 'px'; t.style.top = Math.min(y + 12, innerHeight - r.height - 8) + 'px'; }
function hideTip() { tip().classList.add('hide'); }
function hideCtx() { $('ctx').classList.add('hide'); }
function actions(it) {
  const d = ITEMS[it.t], A = [], L = locate(it), mine = owned(it);
  if (d.cat === 'food') A.push(['Eat', () => consume(it)]);
  if (d.cat === 'drink') { if (d.cap) { if (it.liq > 0) A.push(['Drink', () => consume(it)]); if (nearWater() && it.liq < 100) A.push(['Fill', () => { it.liq = 100; sfx.drink(); msg('Waterskin filled'); refresh(); }]); } else A.push(['Drink', () => consume(it)]); }
  if (d.cat === 'med') A.push([d.bandage ? 'Bind wound' : 'Use', () => consume(it)]);
  // a whetstone sharpens any weapon you carry, a sewing kit mends any other gear: worn or packed, most worn first (works from chest/ground too)
  if (d.fix) for (const x of allOwned().filter((x) => x !== it && fixable(d.fix, x)).sort((a, b) => a.cond - b.cond).slice(0, 8)) A.push([(d.fix === 'weapon' ? 'Sharpen ' : 'Mend ') + ITEMS[x.t].name + ` (${Math.round(x.cond)}%)`, () => repair(it, x)]);
  if (mine && !d.fix && it.cond < 100 && slotFor(d) && !isJewelry(d) && d.cat !== 'ammo' && d.cat !== 'torch') { const k = d.cat === 'weapon' ? 'weapon' : 'cloth', tool = allOwned().find((x) => ITEMS[x.t].fix === k); if (tool) A.push([k === 'weapon' ? 'Sharpen with the whetstone' : 'Mend with the sewing kit', () => repair(tool, it)]); }
  if (d.cat === 'map' && mine) A.push(['Read', () => { closeInv(false); if (d.bossMap) G.readBossMap?.(); else if (d.mineMap) G.readMineMap?.(); else if (d.noteKind) G.readNote?.(it); else G.openMap && G.openMap(); }]);
  if (it.t === 'firewood' && mine) A.push(['Build a fire', () => { closeInv(); G.buildFire && G.buildFire(); }]);
  if (it.t === 'firewood' && mine && G.hasKnife && G.hasKnife()) A.push(['Whittle arrow shafts', () => { closeInv(); G.craft?.('shafts'); }]);
  if (it.t === 'antler' && mine) A.push([G.hasKnife && G.hasKnife() ? 'Carve arrowheads' : 'Carve arrowheads (needs a hunting knife)', () => { closeInv(); G.craft?.('heads'); }]);
  if (it.t === 'pelt' && mine) {
    const hk = G.hasKnife && G.hasKnife();
    A.push([hk ? 'Cut into rags' : 'Cut into rags (needs a hunting knife)', () => { closeInv(); G.craft?.('strips'); }]);
    A.push([hk ? 'Craft Shoulder Bag' : 'Craft Shoulder Bag (needs a hunting knife)', () => { closeInv(); G.craft?.('pouch'); }]);
  }
  if (['shafts', 'arrowhead', 'feather'].includes(it.t) && mine) { const n = G.fletchable ? G.fletchable() : 0; A.push([n ? `Fletch ${n} arrow${n > 1 ? 's' : ''}` : 'Fletch arrows (need shaft, head, 2 feathers)', () => { closeInv(); G.craft?.('arrows'); }]); }
  if (it.t === 'rawmeat' && mine) {
    const nearF = W.fires.find((f) => f.lit && Math.hypot(f.x - P.pos.x, f.z - P.pos.z) < 2.6 && Math.abs((f.y ?? groundH(f.x, f.z)) - P.y) < 2.2);
    if (nearF) A.push([nearF.kind === 'pot' ? 'Cook in the pot' : 'Cook over the fire', () => { closeInv(); G.cook && G.cook(nearF); }]);
  }
  if (it.t === 'ironore' && mine) {
    const nf = G.nearForge?.();
    if (nf) A.push([countOf('ironore') >= 2 ? 'Smelt into Iron Bar' : 'Smelt (need 2 Raw Iron Ore)', () => { closeInv(); G.smeltOre?.(nf); }]);
  }
  if (it.t === 'ironbar' && mine) {
    const na = G.nearAnvil?.();
    if (na) A.push([G.hasSmithHammer?.() && countOf('ironbar') >= 2 ? 'Forge weapon at anvil' : 'Forge weapon (need Hammer & 2 Bars)', () => { closeInv(); G.forgeWeapon?.(na); }]);
  }
  if (d.cat === 'thrown' && mine) A.push(['Throw one', () => { closeInv(); G.throwKnife && G.throwKnife(d.key); }]);
  const sl = defaultSlotFor(d, P.eq);
  if (sl) {
    if (L?.slot) A.push(['Unequip', () => unequip(L.slot)]);
    else if (d.cat === 'ring' && P.eq.ring1) {
      if (!P.eq.ring2) { A.push(['Equip (Right ring)', () => equip(it, 'ring2')]); A.push(['Equip (Left ring)', () => equip(it, 'ring1')]); }
      else { A.push(['Equip (Left ring)', () => equip(it, 'ring1')]); A.push(['Equip (Right ring)', () => equip(it, 'ring2')]); }
    } else A.push(['Equip', () => equip(it, sl)]);
  }
  if (isLight(it) && L?.slot === 'off') A.push([P.torchLit ? 'Douse' : 'Light', () => { G.toggleTorch(); refresh(); }]);
  else if (isLight(it) && mine && it.fuel > 0) A.push(['Light', () => { if (P.state === 'swim') { msg('Not while swimming'); return; } equip(it, 'off'); if (P.eq.off === it && !P.torchLit) G.toggleTorch(); refresh(); }]);
  if (mine && d.refill && (it.fuel || 0) < 0.99) {
    const src = allOwned()
      .filter((x) => x !== it && x.t === d.refill && (!isLight(x) || x.fuel > 0))
      .sort((a, b) => (locate(a)?.slot === 'off' ? 1 : 0) - (locate(b)?.slot === 'off' ? 1 : 0) || (b.fuel ?? 1) - (a.fuel ?? 1))[0];
    if (src && ITEMS[d.refill]) A.push(['Refill with ' + ITEMS[d.refill].name, () => refillLight(it, src)]);
  }
  if ((it.t === 'candle' || it.t === 'oil') && (!isLight(it) || it.fuel > 0)) {
    for (const x of allOwned().filter((x) => x !== it && ITEMS[x.t]?.refill === it.t && (x.fuel || 0) < 0.99).sort((a, b) => (a.fuel || 0) - (b.fuel || 0))) {
      A.push(['Refill ' + ITEMS[x.t].name + ' (' + Math.round((x.fuel || 0) * 100) + '%)', () => refillLight(x, it)]);
    }
  }
  A.push(['Move', () => startMove(it)]);
  if (d.stack && it.q > 1) A.push(['Split stack', () => split(it)]);
  if (mine && !P.hot.includes(it.id)) A.push(['Add to quickbar', () => { const i = P.hot.indexOf(null); if (i >= 0) { P.hot[i] = it.id; refresh(); } else msg('Quickbar is full'); }]);
  if (mine && INV.ext) A.push(['Store in ' + INV.ext.name, () => quickMove(it)]);
  if (!mine) A.push(['Take', () => quickMove(it)]); else A.push(['Drop', () => { const worn = !!locate(it)?.slot; detach(it); dropGround(it); if (worn) spill(it); refresh(); }]);
  return A;
}
function ctxMenu(it, x, y) {
  const c = $('ctx'); c.innerHTML = '';
  if (G.touch) {
    const info = el('div', 'ctx-info');
    info.innerHTML = tipFor(it);
    c.append(info);
  }
  for (const [label, fn] of actions(it)) { const b = el('button'); b.textContent = label; b.onclick = () => { hideCtx(); fn(); }; c.append(b); }
  c.classList.remove('hide'); const r = c.getBoundingClientRect();
  c.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  c.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
}
function split(it) {
  const h = Math.floor(it.q / 2); if (h < 1) return;
  const L = locate(it); if (!L) return;
  const mine = owned(it);
  const probe = { t: it.t, rot: false };
  let dest = null, spot = null;
  if (L.cont) {
    spot = findSpot(L.cont, probe);
    if (spot) dest = L.cont;
  }
  if (!dest && mine) {
    for (const c of cargos()) {
      if (c.cont === L.cont) continue;
      const sp = findSpot(c.cont, probe);
      if (sp) { dest = c.cont; spot = sp; break; }
    }
  }
  if (!dest || !spot) { msg('No room to split'); return; }
  const n = mkItem(it.t, { q: h, cond: it.cond });
  it.q -= h; n.x = spot.x; n.y = spot.y; n.rot = spot.rot; dest.items.push(n);
  refresh();
}
const fixable = (kind, x) => { const d = ITEMS[x.t]; return x.cond < 100 && !!slotFor(d) && !isJewelry(d) && d.cat !== 'key' && d.cat !== 'ammo' && d.cat !== 'torch' && (kind === 'weapon') === (d.cat === 'weapon'); };
function repair(tool, target) {
  const toolLoc = locate(tool), tgtLoc = locate(target);
  if (!toolLoc || !tgtLoc) return;
  if (INV.open) closeInv();
  if (startUse(tool, () => {
    const cTool = stillAt(tool, toolLoc) || locate(tool), cTgt = stillAt(target, tgtLoc) || locate(target);
    if (!cTool || !cTgt) return;
    target.cond = Math.min(100, target.cond + 30); spend(tool, cTool); msg(ITEMS[target.t].name + ' restored'); refresh();
  }, 'bandage')) sfx.bandage();
  else msg('Not now');
}
function refillLight(lantern, fuelItem) {
  const lanLoc = locate(lantern), fuelLoc = locate(fuelItem);
  if (!lanLoc || !fuelLoc) return;
  if (INV.open) closeInv();
  const ok = startUse(fuelItem, () => {
    const cLan = stillAt(lantern, lanLoc) || locate(lantern), cFuel = stillAt(fuelItem, fuelLoc) || locate(fuelItem);
    if (!cLan || !cFuel) return;
    if (fuelItem.t === 'candle') {
      lantern.fuel = Math.min(1, (lantern.fuel || 0) + Math.max(0.3, fuelItem.fuel ?? 1));
      spend(fuelItem, cFuel);
      msg('Candle lantern refilled');
    } else if (fuelItem.t === 'oil') {
      lantern.fuel = 1;
      spend(fuelItem, cFuel);
      msg('Oil lantern refilled');
    }
    refresh();
  }, 'use');
  if (ok) sfx.pickup();
  else msg('Not now');
}

// ---------------- using items ----------------
function spend(it, loc = null) { const d = ITEMS[it.t]; if (d.stack && it.q > 1) { it.q--; return; } detach(it, loc); for (let i = 0; i < 5; i++) if (P.hot[i] === it.id) P.hot[i] = null; }
export function countOf(t) {
  let n = 0;
  for (const s of ['off', 'off2']) if (P.eq[s]?.t === t) n += P.eq[s].q ?? 1;
  for (const c of cargos()) for (const it of c.cont.items) if (it.t === t) n += it.q ?? 1;
  return n;
}
export function takeOne(t) {
  if (P.eq.off?.t === t) { spend(P.eq.off, { slot: 'off' }); G.hudDirty = true; if (INV.open) refresh(); return true; }
  for (const c of cargos()) for (const it of c.cont.items) if (it.t === t) { spend(it); G.hudDirty = true; if (INV.open) refresh(); return true; }
  if (P.eq.off2?.t === t) { spend(P.eq.off2, { slot: 'off2' }); G.hudDirty = true; if (INV.open) refresh(); return true; }
  return false;
}
export function healNow(n) { if (n <= 0) return; const before = P.hp; P.hp = Math.min(P.maxHp, P.hp + n * (1 + (bonuses().healMul || 0))); const g = P.hp - before; if (g >= 1) G.dmgNum && G.dmgNum(P.pos.x, P.y + 2.0, P.pos.z, '+' + Math.round(g), 'heal'); }
export function consume(it) {
  const d = ITEMS[it.t];
  if (d.bandage && !P.bleed && !d.heal) { msg('You are not bleeding'); return; }
  if (d.cure && !P.fever) { msg('You have no fever'); return; }
  if (d.cap && !it.liq) { msg('The waterskin is empty'); return; }
  // capture source location BEFORE closeInv() clears INV.ext so items in chests, corpses, or on the ground still work
  const srcLoc = locate(it);
  if (!srcLoc) return;
  const kind = d.cat === 'drink' ? 'drink' : d.bandage ? 'bandage' : 'eat';
  if (INV.open) closeInv();
  const ok = startUse(it, () => {
    const curLoc = stillAt(it, srcLoc) || locate(it);
    if (!curLoc) return;
    const hm = 1 + (bonuses().healMul || 0);
    if (d.cat === 'food') {
      P.regen += (d.regen || 0) * hm;
      if (d.sick && Math.random() < d.sick) { P.sick = 45; msg('Your stomach turns', '#9bbf6a'); }
      else msg('Ate ' + d.name);
      spend(it, curLoc);
    } else if (d.cat === 'drink' && !d.cap) { healNow(d.heal || 0); msg('Drank ' + d.name); spend(it, curLoc); }
    else if (d.cap) { const sip = Math.min(it.liq, 25); it.liq -= sip; healNow(d.heal * sip / 25); }
    else if (d.bandage) { P.bleed = Math.max(0, P.bleed - 1); if (d.heal) healNow(d.heal); msg(P.bleed ? 'One wound bound' : 'The bleeding stops'); spend(it, curLoc); }
    else if (d.regen) { P.regen += d.regen * hm; spend(it, curLoc); msg('Warmth spreads through you'); }
    else if (d.cure) { P.fever = 0; P.sick = 0; spend(it, curLoc); msg('The fever breaks'); }
    refresh();
  }, kind);
  if (ok) (kind === 'drink' ? sfx.drink : kind === 'bandage' ? sfx.bandage : sfx.eat)();
  else msg('Not now');
}
export function useHot(i) {
  if (G.mode !== 'play' || G.menuOpen?.() || P.dead) return;
  const it = findById(P.hot[i]); if (!it) { if (P.hot[i] != null) P.hot[i] = null; return; }
  const d = ITEMS[it.t]; const sl = defaultSlotFor(d, P.eq);
  if (isLight(it)) {
    if (P.state === 'swim') { msg('Not while swimming'); return; }
    if (P.eq.off === it) { G.toggleTorch(); }
    else { equip(it, 'off'); if (P.eq.off === it && !P.torchLit) G.toggleTorch(); }
    return;
  }
  if (sl) {
    const cur = SLOTS.find((s) => P.eq[s] === it);
    if ((cur === 'main' || sl === 'main') && P.state === 'attack') { msg('Not now'); return; }
    if (cur) unequip(cur); else equip(it, sl);
    return;
  }
  if (['food', 'drink', 'med'].includes(d.cat)) consume(it);
  else if (d.cat === 'thrown') G.throwKnife && G.throwKnife(d.key);
  else if (it.t === 'firewood') G.buildFire && G.buildFire();
  else if (d.cat === 'map') { if (d.bossMap) G.readBossMap?.(); else if (d.mineMap) G.readMineMap?.(); else if (d.noteKind) G.readNote?.(it); else G.openMap && G.openMap(); }
}
function quickMove(it) {
  const L = locate(it);
  if (owned(it)) { if (L.slot) { unequip(L.slot); return; } if (INV.ext) { const cont = INV.ext.cont; detach(it); if (!addTo(cont, it)) { give(it); msg('No room there'); } } else { detach(it); dropGround(it); } }
  else {
    const gpos = L?.ground ? [L.ground.x, L.ground.z, L.ground.y] : null;
    detach(it);
    if (!give(it)) {
      const sl = defaultSlotFor(ITEMS[it.t], P.eq);
      if (sl && !P.eq[sl]) { P.eq[sl] = it; if (sl === 'main') onMainEquipChanged(); dressPlayer(); }
      else { if (L?.cont) addTo(L.cont, it); else dropGround(it, gpos?.[0], gpos?.[1], gpos?.[2]); msg('No room'); }
    } else sfx.pickup();
  }
  refresh();
}
function defaultAction(it) {
  const d = ITEMS[it.t], L = locate(it);
  if (['food', 'drink', 'med'].includes(d.cat) && owned(it)) return consume(it);
  if (d.cat === 'map' && owned(it)) { closeInv(false); if (d.bossMap) G.readBossMap?.(); else if (d.mineMap) G.readMineMap?.(); else if (d.noteKind) G.readNote?.(it); else G.openMap && G.openMap(); return; }
  const sl = defaultSlotFor(d, P.eq); if (sl) { if (L?.slot) unequip(L.slot); else equip(it, sl); return; }
  quickMove(it);
}

// ---------------- drag and drop ----------------
let drag = null, lastClick = { id: -1, t: 0 }, prevEl = null;
function cancelDrag() { const was = drag?.sticky; if (drag?.ghost) drag.ghost.innerHTML = ''; drag = null; prevEl?.remove(); prevEl = null; document.querySelectorAll('.slot.drop').forEach((s) => s.classList.remove('drop')); if (was) moveHint(false); }
function ghostDraw() {
  const g = $('ghost'); const d = ITEMS[drag.it.t]; const w = drag.rot ? d.h : d.w, h = drag.rot ? d.w : d.h;
  g.innerHTML = ''; const box = el('div', 'it'); box.style.position = 'relative'; box.style.width = w * CELL + 'px'; box.style.height = h * CELL + 'px';
  const img = new Image(); img.src = icon(drag.it.t); img.style.width = d.w * CELL + 'px'; img.style.height = d.h * CELL + 'px'; img.style.transform = `translate(-50%,-50%)${drag.rot ? ' rotate(90deg)' : ''}`;
  box.append(img); g.append(box); drag.ghost = g;
}
function targetAt(x, y, cur = drag) {
  const e = document.elementFromPoint(x, y); if (!e) return null;
  const slot = e.closest('.slot[data-slot]'); if (slot) return { type: 'slot', slot: slot.dataset.slot, el: slot };
  const hot = e.closest('.slot[data-hot]'); if (hot) return { type: 'hot', i: +hot.dataset.hot, el: hot };
  const grid = e.closest('.grid'); if (grid) {
    const r = grid.getBoundingClientRect(); const gx = Math.floor((x - cur.ox + CELL / 2 - r.left) / CELL), gy = Math.floor((y - cur.oy + CELL / 2 - r.top) / CELL);
    return { type: 'grid', key: grid.dataset.cont, gx, gy, el: grid };
  }
  return null;
}
function preview(t) {
  prevEl?.remove(); prevEl = null; document.querySelectorAll('.slot.drop').forEach((s) => s.classList.remove('drop'));
  if (!t) return;
  if (t.type === 'slot') { if (canEquipIn(ITEMS[drag.it.t], t.slot)) t.el.classList.add('drop'); return; }
  if (t.type === 'hot') { t.el.classList.add('drop'); return; }
  const cont = contByKey(t.key); if (!cont) return;
  const d = ITEMS[drag.it.t], w = drag.rot ? d.h : d.w, h = drag.rot ? d.w : d.h;
  const ok = t.key === 'ground' || fits(cont, drag.it, t.gx, t.gy, drag.rot) || stackTarget(cont, t.gx, t.gy, drag.it, drag.rot);
  prevEl = el('div', 'prev' + (ok ? '' : ' bad'));
  if (t.key === 'ground') Object.assign(prevEl.style, { left: '0px', top: '0px', width: '100%', height: '100%' });
  else Object.assign(prevEl.style, { left: t.gx * CELL + 'px', top: t.gy * CELL + 'px', width: w * CELL + 'px', height: h * CELL + 'px' });
  t.el.append(prevEl);
}
function stackTarget(cont, gx, gy, it = drag?.it, rot = drag?.rot ?? !!it?.rot) {
  if (!it) return null;
  const d = ITEMS[it.t]; if (!d.stack) return null;
  const iw = rot ? d.h : d.w, ih = rot ? d.w : d.h;
  return cont.items.find((o) => {
    if (o === it || o.t !== it.t || o.q >= d.stack) return false;
    const [ow, oh] = dims(o);
    return gx < o.x + ow && gx + iw > o.x && gy < o.y + oh && gy + ih > o.y;
  }) || null;
}
function dropOn(t, cur = drag) {
  if (!t || !cur) return;
  const it = cur.it;
  if (t.type === 'slot') { equip(it, t.slot); return; }
  if (t.type === 'hot') {
    let bind = it;
    if (!owned(it)) {
      const L = locate(it), ox = it.x, oy = it.y, orot = it.rot;
      const gpos = L?.ground ? [L.ground.x, L.ground.z, L.ground.y] : null;
      const beforeQ = new Map();
      if (ITEMS[it.t].stack) for (const x of allOwned()) if (x.t === it.t) beforeQ.set(x, x.q);
      detach(it);
      if (!give(it)) {
        if (L?.cont && fits(L.cont, it, ox, oy, orot)) { it.x = ox; it.y = oy; it.rot = orot; L.cont.items.push(it); }
        else if (L?.cont && addTo(L.cont, it)) { /* restored to container */ }
        else dropGround(it, gpos?.[0], gpos?.[1], gpos?.[2]);
        msg('No room'); refresh(); return;
      }
      if (ITEMS[it.t].stack && it.q <= 0) {
        bind = allOwned().find((x) => x.t === it.t && x.q > (beforeQ.get(x) || 0)) || allOwned().find((x) => x.t === it.t) || null;
      }
      sfx.pickup();
    }
    if (bind) {
      for (let i = 0; i < 5; i++) if (P.hot[i] === bind.id) P.hot[i] = null;
      P.hot[t.i] = bind.id;
    }
    refresh(); return;
  }
  const L = locate(it);
  const worn = !!L?.slot;
  if (t.key === 'ground') { if (L?.ground) return; detach(it); if (worn) spill(it); dropGround(it); refresh(); sfx.pickup(); return; }
  const cont = contByKey(t.key); if (!cont) return;
  const st = stackTarget(cont, t.gx, t.gy, it, cur.rot);
  if (st) { const m = Math.min(ITEMS[it.t].stack - st.q, it.q); st.q += m; it.q -= m; if (it.q <= 0) detach(it); refresh(); return; }
  if (!fits(cont, it, t.gx, t.gy, cur.rot)) return;
  if (L?.cont !== cont) detach(it);
  if (worn) spill(it);
  if (L?.cont !== cont) {
    if (fits(cont, it, t.gx, t.gy, cur.rot)) { it.x = t.gx; it.y = t.gy; it.rot = cur.rot; cont.items.push(it); }
    else {
      const sp = findSpot(cont, it);
      if (sp) { it.x = sp.x; it.y = sp.y; it.rot = sp.rot; cont.items.push(it); }
      else if (!give(it)) { dropGround(it); msg(ITEMS[it.t].name + ' dropped'); }
    }
  } else {
    it.x = t.gx; it.y = t.gy; it.rot = cur.rot;
  }
  sfx.pickup(); refresh();
}
// ---------------- Move (from the actions menu): pick an item up and set it down elsewhere, without holding a button ----------------
// With the mouse the item follows the pointer: a click sets it down, R turns it, right-click or Esc puts it back. With a controller
// it steps cell by cell through the grids, onto the equipment slots that take it, the quickbar and the ground: A sets it down,
// Y turns it, B puts it back. Nothing moves until it is set down.
let lastPX = innerWidth / 2, lastPY = innerHeight / 2, hintWas = null;
function moveHint(on) {
  const h = $('invHint');
  if (h) {
    if (on) { if (hintWas == null) hintWas = h.textContent; h.textContent = G.pad ? 'Moving: d-pad or stick to choose where, A to set it down, Y to turn it, B to put it back.' : G.touch ? 'Moving: tap a grid cell or slot to place it. Use Rotate or Cancel below.' : 'Moving: click where it goes. R turns it. Right-click or Esc puts it back.'; h.classList.add('moveHint'); }
    else { if (hintWas != null) h.textContent = hintWas; hintWas = null; h.classList.remove('moveHint'); }
  }
  const bar = $('invMoveBar');
  if (bar) {
    const show = !!(on && G.touch && drag?.sticky);
    bar.classList.toggle('hide', !show);
    if (show) {
      const d = ITEMS[drag.it.t];
      const nm = $('invMoveName'); if (nm) nm.textContent = 'Move: ' + d.name;
      const rt = $('invRot'); if (rt) rt.classList.toggle('hide', d.w === d.h);
    }
  }
}
function centre() { const d = ITEMS[drag.it.t]; drag.ox = (drag.rot ? d.h : d.w) * CELL / 2; drag.oy = (drag.rot ? d.w : d.h) * CELL / 2; }
function startMove(it) {
  if (!locate(it)) return;
  cancelDrag(); hideTip(); hideCtx();
  drag = { it, rot: !!it.rot, sx: lastPX, sy: lastPY, mx: lastPX, my: lastPY, started: true, sticky: true, t: null };
  centre(); ghostDraw(); moveHint(true); refresh();
  if (G.pad) padTarget(homeTarget()); else pointTo(lastPX, lastPY);
}
function pointTo(x, y) { const g = $('ghost'); g.style.left = x - drag.ox + 'px'; g.style.top = y - drag.oy + 'px'; drag.mx = x; drag.my = y; drag.t = targetAt(x, y); preview(drag.t); }
function canDrop(t) {
  if (!t || !drag) return false;
  const it = drag.it, d = ITEMS[it.t];
  if (t.type === 'slot') return canEquipIn(d, t.slot);
  if (t.type === 'hot') return true;
  if (t.key === 'ground') return true;
  const cont = contByKey(t.key); return !!cont && (fits(cont, it, t.gx, t.gy, drag.rot) || !!stackTarget(cont, t.gx, t.gy, it, drag.rot));
}
function endMove() { cancelDrag(); refresh(); }
function placeMove(t) {
  if (!drag?.sticky) return;
  if (!locate(drag.it)) { endMove(); return; }
  if (!canDrop(t)) { msg(t ? 'It does not fit there' : 'Choose a place for it'); sfx.ui && sfx.ui(); return; }
  const cur = drag;
  cancelDrag();
  dropOn(t, cur);
  refresh();
}
function turnMove() {
  const d = ITEMS[drag.it.t]; if (d.w === d.h) return;
  drag.rot = !drag.rot; centre(); ghostDraw();
  if (drag.pad) padTarget(drag.t); else pointTo(drag.mx, drag.my);
}
// ---- the controller's cursor: a target and where it is on screen
function gridOf(key) { return document.querySelector(`#inv .grid[data-cont="${key}"]`); }
function homeTarget() {
  const it = drag.it, L = locate(it);
  if (L?.slot) return { type: 'slot', slot: L.slot };
  if (L?.ground) return { type: 'grid', key: 'ground', gx: 0, gy: 0 };
  const key = L?.cont === INV.ext?.cont ? 'ext' : cargos().find((c) => c.cont === L?.cont)?.key;
  return key ? { type: 'grid', key, gx: it.x, gy: it.y } : { type: 'grid', key: 'ground', gx: 0, gy: 0 };
}
function size() { const d = ITEMS[drag.it.t]; return drag.rot ? [d.h, d.w] : [d.w, d.h]; }
function targetRect(t) {
  if (!t) return null;
  if (t.type === 'slot' || t.type === 'hot') { const e = document.querySelector(t.type === 'slot' ? `#inv .slot[data-slot="${t.slot}"]` : `#inv .slot[data-hot="${t.i}"]`); return e && { el: e, r: e.getBoundingClientRect() }; }
  const g = gridOf(t.key); if (!g) return null; const r = g.getBoundingClientRect();
  if (t.key === 'ground') return { el: g, r };
  const [w, h] = size(); const x = r.left + 1 + t.gx * CELL, y = r.top + 1 + t.gy * CELL;
  return { el: g, r: { left: x, top: y, right: x + w * CELL, bottom: y + h * CELL, width: w * CELL, height: h * CELL } };
}
function padTarget(t) {
  drag.pad = true; if (!t || !targetRect(t)) t = homeTarget();
  const tr = targetRect(t); if (!tr) return;
  // keep a grid position inside its grid (an item too big for it sits at the corner)
  if (t.type === 'grid' && t.key !== 'ground') { const c = contByKey(t.key), [w, h] = size(); t.gx = clamp(t.gx, 0, Math.max(0, c.w - w)); t.gy = clamp(t.gy, 0, Math.max(0, c.h - h)); }
  t.el = targetRect(t).el; drag.t = t; preview(t);
  const r = targetRect(t).r, g = $('ghost'), [w, h] = size();
  const gx = t.type === 'grid' && t.key !== 'ground' ? r.left : r.left + r.width / 2 - w * CELL / 2, gy = t.type === 'grid' && t.key !== 'ground' ? r.top : r.top + r.height / 2 - h * CELL / 2;
  g.style.left = gx + 'px'; g.style.top = gy + 'px';
  (prevEl || targetRect(t).el).scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}
function stepMove(dx, dy) {
  let t = drag.t || homeTarget();
  if (t.type === 'grid' && t.key !== 'ground') {
    const c = contByKey(t.key), [w, h] = size(), nx = t.gx + dx, ny = t.gy + dy;
    if (c && nx >= 0 && ny >= 0 && nx + w <= c.w && ny + h <= c.h) { padTarget({ ...t, gx: nx, gy: ny }); sfx.ui && sfx.ui(); return; }
  }
  // off the edge: the nearest place that way, in another grid, a slot that takes the item, the quickbar or the ground
  const cur = targetRect(t); if (!cur) return;
  const cx = cur.r.left + cur.r.width / 2, cy = cur.r.top + cur.r.height / 2, [w, h] = size(), d = ITEMS[drag.it.t];
  let best = null, bs = 1e9;
  const consider = (cand, px, py) => {
    const vx = px - cx, vy = py - cy, along = vx * dx + vy * dy, perp = Math.abs(vx * dy - vy * dx);
    if (along < 6) return; const sc = along + 2.2 * perp; if (sc < bs) { bs = sc; best = cand; }
  };
  for (const g of document.querySelectorAll('#inv .grid[data-cont]')) {
    const key = g.dataset.cont; if (key === t.key) continue;
    const r = g.getBoundingClientRect();
    if (key === 'ground') { consider({ type: 'grid', key, gx: 0, gy: 0 }, clamp(cx, r.left, r.right), clamp(cy, r.top, r.bottom)); continue; }
    const c = contByKey(key); if (!c) continue;
    // the cell of that grid nearest to the step
    const gx = clamp(Math.round((cx - r.left) / CELL - w / 2), 0, Math.max(0, c.w - w)), gy = clamp(Math.round((cy - r.top) / CELL - h / 2), 0, Math.max(0, c.h - h));
    const ex = dx > 0 ? 0 : dx < 0 ? Math.max(0, c.w - w) : gx, ey = dy > 0 ? 0 : dy < 0 ? Math.max(0, c.h - h) : gy;
    consider({ type: 'grid', key, gx: ex, gy: ey }, r.left + (ex + w / 2) * CELL, r.top + (ey + h / 2) * CELL);
  }
  for (const e of document.querySelectorAll('#inv .slot[data-slot]')) { const s2 = e.dataset.slot; if (!canEquipIn(d, s2) || (t.type === 'slot' && t.slot === s2)) continue; const r = e.getBoundingClientRect(); consider({ type: 'slot', slot: s2 }, r.left + r.width / 2, r.top + r.height / 2); }
  for (const e of document.querySelectorAll('#inv .slot[data-hot]')) { const i = +e.dataset.hot; if (t.type === 'hot' && t.i === i) continue; const r = e.getBoundingClientRect(); consider({ type: 'hot', i }, r.left + r.width / 2, r.top + r.height / 2); }
  if (best) { padTarget(best); sfx.ui && sfx.ui(); }
}
G.invRefresh = () => refresh();
// a controller works the inventory through its buttons (main.js moves a focus ring over the items)
const padIt = (el) => (el && el.dataset.id ? IDX.get(+el.dataset.id) : null);
G.invPad = {
  menu(el) {
    if (el.dataset.ref) { const hot = el.closest('.slot[data-hot]'); if (hot) { P.hot[+hot.dataset.hot] = null; refresh(); } return; }
    const it = padIt(el); if (!it) return; hideTip(); const r = el.getBoundingClientRect(); ctxMenu(it, r.right + 4, r.top);
  },
  quick(el) { const it = padIt(el); if (it && !el.dataset.ref) { hideTip(); quickMove(it); } },
  use(el) { const it = padIt(el); if (it) { hideTip(); defaultAction(it); } },
  tip(el) { const it = padIt(el); if (it && $('ctx').classList.contains('hide')) { const r = el.getBoundingClientRect(); showTip(it, r.right + 4, r.top); } else hideTip(); },
  hideTip: () => hideTip(), hideCtx: () => hideCtx(), ctxOpen: () => !$('ctx').classList.contains('hide'),
  moving: () => !!drag?.sticky,
  moveStep(dx, dy) { if (!drag?.sticky) return; if (!drag.pad) padTarget(drag.t?.type ? drag.t : homeTarget()); else stepMove(dx, dy); },
  movePlace() { if (!drag?.sticky) return; if (!drag.pad) padTarget(drag.t?.type ? drag.t : homeTarget()); else placeMove(drag.t); },
  moveTurn() { if (drag?.sticky) turnMove(); },
  moveCancel() { if (drag?.sticky) endMove(); },
};
onInputDevice(() => { if (INV.open) refresh(); });
export function initInvUI() {
  const inv = $('inv');
  const tabs = $('invTabs');
  if (tabs) {
    for (const b of tabs.querySelectorAll('button[data-sec]')) b.addEventListener('click', (e) => { e.stopPropagation(); setInvSec(b.dataset.sec); sfx.ui(); });
  }
  $('invRot')?.addEventListener('click', (e) => { e.stopPropagation(); if (drag?.sticky) { turnMove(); sfx.ui(); } });
  $('invCancel')?.addEventListener('click', (e) => { e.stopPropagation(); if (drag?.sticky) { endMove(); sfx.ui(); } });
  inv.addEventListener('contextmenu', (e) => e.preventDefault());
  inv.addEventListener('pointerdown', (e) => {
    if (drag?.sticky) { e.preventDefault(); if (e.target.closest('#ctx') || e.target.closest('#invTabs') || e.target.closest('#invMoveBar')) return; if (e.button === 2) endMove(); else if (e.button === 0) { drag.pad = false; placeMove(targetAt(e.clientX, e.clientY)); } return; }
    const ie = e.target.closest('.it'); const hot = e.target.closest('.slot[data-hot]');
    if (!e.target.closest('#ctx')) hideCtx();
    if (e.button === 2) { if (hot && !ie) { P.hot[+hot.dataset.hot] = null; refresh(); } else if (ie && ie.dataset.ref) { P.hot[+hot.dataset.hot] = null; refresh(); } else if (ie) { const it = IDX.get(+ie.dataset.id); if (it) ctxMenu(it, e.clientX, e.clientY); } e.preventDefault(); return; }
    if (e.button !== 0 || !ie) return;
    const it = IDX.get(+ie.dataset.id); if (!it) return;
    if (e.shiftKey) { quickMove(it); return; }
    const t = performance.now();
    if (lastClick.id === it.id && t - lastClick.t < 330) { lastClick = { id: -1, t: 0 }; defaultAction(it); return; }
    lastClick = { id: it.id, t };
    const r = ie.getBoundingClientRect();
    drag = { it, rot: it.rot, ox: ie.dataset.ref ? 20 : clamp(e.clientX - r.left, 0, r.width), oy: ie.dataset.ref ? 20 : clamp(e.clientY - r.top, 0, r.height), sx: e.clientX, sy: e.clientY, started: false, touch: e.pointerType === 'touch', hot: ie.dataset.ref ? +hot?.dataset.hot : -1 };
    if (e.target.closest('.slot')) { drag.ox = 20; drag.oy = 20; }
    e.preventDefault();
  });
  addEventListener('pointermove', (e) => {
    lastPX = e.clientX; lastPY = e.clientY;
    if (!INV.open) return;
    if (drag?.sticky) { if (G.pad && drag.pad) return; drag.pad = false; pointTo(e.clientX, e.clientY); return; }
    if (drag) {
      if (!drag.started && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > (drag.touch ? 10 : 5)) { drag.started = true; ghostDraw(); hideTip(); }
      if (drag.started) { const g = $('ghost'); g.style.left = e.clientX - drag.ox + 'px'; g.style.top = e.clientY - drag.oy + 'px'; drag.mx = e.clientX; drag.my = e.clientY; preview(targetAt(e.clientX, e.clientY)); }
      return;
    }
    const ie = e.target.closest?.('.it'); const it = ie && IDX.get(+ie.dataset.id);
    if (it && $('ctx').classList.contains('hide')) showTip(it, e.clientX, e.clientY); else hideTip();
  });
  addEventListener('pointerup', (e) => {
    if (!drag || drag.sticky) return;
    const cur = drag;
    drag = null;
    if (cur.started) { const t = targetAt(e.clientX, e.clientY, cur); prevEl?.remove(); prevEl = null; document.querySelectorAll('.slot.drop').forEach((s) => s.classList.remove('drop')); $('ghost').innerHTML = ''; dropOn(t, cur); }
    else if (cur.touch) {
      if (cur.hot >= 0) { P.hot[cur.hot] = null; refresh(); }
      else ctxMenu(cur.it, e.clientX, e.clientY);
    }
  });
  addEventListener('pointercancel', () => { if (drag && !drag.sticky) cancelDrag(); });
  addEventListener('blur', () => { const was = drag?.sticky; if (drag) cancelDrag(); hideTip(); hideCtx(); if (was && INV.open) render(); });
  addEventListener('keydown', (e) => {
    if (e.code !== 'KeyR' || e.repeat) return;
    if (drag?.sticky) { turnMove(); return; }
    if (drag?.started) {
      const d = ITEMS[drag.it.t]; if (d.w === d.h) return;
      drag.rot = !drag.rot; centre(); ghostDraw();
      const g = $('ghost'); g.style.left = drag.mx - drag.ox + 'px'; g.style.top = drag.my - drag.oy + 'px';
      preview(targetAt(drag.mx, drag.my));
    }
  });
}

// ---------------- interaction in the world ----------------
export function nearestInteract() {
  if (P.dead || P.state === 'fog') return null;
  let best = null, bs = 1e9;
  const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
  const consider = (x, y, z, r, obj) => {
    const dx = x - P.pos.x, dz = z - P.pos.z, d = Math.hypot(dx, dz);
    if (d > r || Math.abs(y - (P.y + 0.8)) > 2.0) return;
    const s = d - (dx * fx + dz * fz) / (d || 1) * 0.7; if (s < bs) { bs = s; best = obj; }
  };
  for (const o of W.inter) {
    if (o.kind === 'berry' && !o.ready) continue;
    if (o.kind === 'fog' && (!G.boss || G.boss.dead || G.bossDead || P.inBoss)) continue;
    if (o.kind === 'locked_door') {
      if (o.unlocked) continue;
      const label = o.name ? (countOf(o.key) ? 'Unlock ' + o.name : o.name + ' (Locked)') : 'Locked Door';
      consider(o.x, o.y, o.z, o.r, { kind: o.kind, o, label });
      continue;
    }
    if (o.kind === 'shortcut') {
      const label = o.unlocked ? o.label : (o.isUnlockSide ? o.unlockLabel : o.lockedLabel);
      consider(o.x, o.y, o.z, o.r, { kind: o.kind, o, label });
      continue;
    }
    if (o.kind === 'pot') {
      const label = countOf('rawmeat') ? 'Cook raw meat in the pot' : 'Cooking pot (need raw meat)';
      consider(o.x, o.y, o.z, o.r, { kind: 'pot', o, label });
      continue;
    }
    if (o.kind === 'ore') {
      if (!o.vein || o.vein.mined) continue;
      const label = G.hasPickaxe?.() ? 'Mine iron ore' : 'Iron ore vein (need a pickaxe)';
      consider(o.x, o.y, o.z, o.r, { kind: 'ore', o, label });
      continue;
    }
    if (o.kind === 'anvil') {
      const hasH = G.hasSmithHammer?.(), bars = countOf('ironbar');
      const label = !hasH ? "Blacksmith anvil (need Blacksmith's Hammer)"
        : bars >= 2 ? 'Forge weapon (2 Iron Bars)' : 'Blacksmith anvil (need 2 Iron Bars)';
      consider(o.x, o.y, o.z, o.r, { kind: 'anvil', o, label });
      continue;
    }
    consider(o.x, o.y, o.z, o.r, { kind: o.kind, o, label: o.kind === 'container' && o.ref.items && !o.ref.items.length ? o.label + ' (empty)' : o.label });
  }
  for (const g of W.ground) if (g.item) consider(g.x, g.y + 0.5, g.z, 1.9, { kind: 'ground', g, label: 'Take ' + ITEMS[g.item.t].name });
  for (const c of G.corpses) if (c.zo ? c.zo.stT > 0.9 : true) consider(c.x, c.y + 0.6, c.z, 2.1, { kind: 'corpse', c, label: 'Search ' + c.name + (c.cont.items.length ? '' : ' (empty)') });
  const oreQty = countOf('ironore'), rawQty = countOf('rawmeat');
  for (const f of W.fires) {
    if (!f.lit || f.kind === 'pot') continue;
    if (f.kind === 'forge' && oreQty >= 2) {
      const n = Math.floor(oreQty / 2);
      consider(f.x, f.y + 0.6, f.z, 3.0, { kind: 'smelt', f, label: `Smelt iron ore (${n} bar${n > 1 ? 's' : ''})` });
    } else if (rawQty) {
      consider(f.x, f.y + 0.6, f.z, 2.4, { kind: 'fire', f, label: 'Cook raw meat' });
    } else if (f.kind === 'forge' && oreQty === 1) {
      consider(f.x, f.y + 0.6, f.z, 3.0, { kind: 'smelt', f, label: 'Blacksmith furnace (need 2 Raw Iron Ore)' });
    }
  }
  if (!best && nearWater() === 'river') best = { kind: 'river', label: 'Drink from the river' };
  return best;
}
export function interact() {
  const t = nearestInteract(); if (!t) return;
  switch (t.kind) {
    case 'container': { const c = t.o.ref; fillContainer(c); openInv({ name: c.name, cont: { w: c.w, h: c.h, items: c.items }, x: t.o.x, z: t.o.z }); break; }
    case 'corpse': openInv({ name: t.c.name, cont: t.c.cont, x: t.c.x, z: t.c.z }); break;
    case 'ground': {
      const it = t.g.item, d = ITEMS[it.t], sl = defaultSlotFor(d, P.eq);
      const wantAuto = sl && !P.eq[sl] && d.cat !== 'torch' && (d.cat !== 'ammo' || ITEMS[P.eq.main?.t]?.ammo === it.t);
      const ammoFallback = !wantAuto && sl && !P.eq[sl] && d.cat === 'ammo';
      if (wantAuto) {
        detach(it, { ground: t.g });
        P.eq[sl] = it;
        if (sl === 'main') onMainEquipChanged();
        dressPlayer(); msg('Equipped ' + d.name);
      } else {
        const q0 = it.q;
        if (give(it)) {
          detach(it, { ground: t.g });
          msg('Took ' + d.name);
        } else if (ammoFallback) {
          detach(it, { ground: t.g });
          P.eq[sl] = it;
          dressPlayer(); msg('Equipped ' + d.name);
        } else if (d.stack && it.q < q0) {
          msg(`Took ${q0 - it.q} ${d.name} — no room for the rest`, '#d9963f');
          P.state = 'pickup'; P.stT = 0; sfx.pickup(); refresh(); return;
        } else {
          msg(`No room. ${keyText('inv')} to sort your gear.`, '#d9963f'); return;
        }
      }
      P.state = 'pickup'; P.stT = 0; sfx.pickup(); refresh(); break;
    }
    case 'well': case 'river': drinkWater(t.kind, t.o); break;
    case 'berry': { t.o.ready = false; t.o.regrow = G.t + 600; const b = mkItem('berries', {}); if (give(b)) msg('Picked wild berries'); else { P.regen += 6 * (1 + (bonuses().healMul || 0)); msg('You eat the berries'); } P.state = 'pickup'; P.stT = 0; sfx.pickup(); refresh(); break; }
    case 'fog': G.enterFog && G.enterFog(); break;
    case 'fire': G.cook && G.cook(t.f); break;
    case 'pot': G.cook && G.cook(t.o); break;
    case 'ore': G.mineVein && G.mineVein(t.o.vein); break;
    case 'smelt': G.smeltOre && G.smeltOre(t.f); break;
    case 'anvil': G.forgeWeapon && G.forgeWeapon(t.o); break;
    case 'locked_door': {
      const d = t.o;
      if (countOf(d.key) > 0) {
        d.unlocked = true;
        d.open?.();
        G.unlockedDoors = G.unlockedDoors || new Set();
        if (d.doorId != null) G.unlockedDoors.add(d.doorId);
        sfx.clang();
        msg('Unlocked ' + (d.name || 'Door'), '#e8c66a');
        G.onDoorUnlocked?.(d.doorId);
      } else {
        msg('Locked — requires ' + (ITEMS[d.key]?.name || 'a key'), '#d9963f');
      }
      break;
    }
    case 'shortcut': {
      const sc = t.o;
      if (!sc.unlocked) {
        if (sc.isUnlockSide) {
          sc.unlock?.();
          sfx.clang(); sfx.pickup();
          msg('Shortcut unlocked — ' + (sc.name || 'Lift'), '#e8c66a');
        } else {
          sfx.clang();
          msg('Locked from the other side — release the winch deep within', '#d9963f');
        }
      } else {
        G.useShortcut?.(sc);
      }
      break;
    }
  }
}
// fresh water heals a little, once a minute per well or stretch of river; waterskins are always topped up
const waterCd = new Map();
export function clearWaterCd() { waterCd.clear(); }
function drinkWater(kind, src) {
  const skins = allOwned().filter((i) => i.t === 'waterskin' && i.liq < 100);
  const key = src ? 'well:' + Math.round(src.x) + ',' + Math.round(src.z) : kind + Math.round(P.pos.x / 40) + ',' + Math.round(P.pos.z / 40);
  if (startUse(null, () => {
    if ((waterCd.get(key) || -1e9) < G.t) { waterCd.set(key, G.t + 60); healNow(5); }
    if (skins.length) { skins.forEach((s) => (s.liq = 100)); msg(`You drink, and fill ${skins.length > 1 ? 'your waterskins' : 'your waterskin'}`); } else msg('You drink deep');
    if (kind === 'river' && Math.random() < 0.06) { P.sick = 40; msg('The water tasted foul', '#9bbf6a'); }
    refresh();
  }, 'drink')) sfx.drink();
}
