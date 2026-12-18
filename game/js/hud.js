import { THREE, G, clamp, damp, wrapA, keyHtml, onInputDevice } from './core.js';
import { camera, scene, psx, TEX, postU } from './gfx.js';
import { W, sameRealm } from './world.js';
import { P } from './player.js';
import { ITEMS, icon } from './items.js';
import { nearestInteract, findById } from './inventory.js';

const $ = (id) => document.getElementById(id);
let hpLag = 100, promptLast = '';
const hotKey = (i) => (G.pad ? ['\u2191', '\u2192', '\u2193', '\u2190', ''][i] : String(i + 1));
// the device changed: redraw the prompt and the quickbar labels
onInputDevice(() => { promptLast = null; for (const d of document.querySelectorAll('#hotbar .hb')) d.dataset.k = '\u0000'; });
const ICON = {
  regen: '<svg viewBox="0 0 24 24"><path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z" fill="currentColor"/></svg>',
  bleed: '<svg viewBox="0 0 24 24"><path d="M8 4c-2 4-3 6-3 8a3 3 0 0 0 6 0c0-2-1-4-3-8zm8 5c-2 4-3 6-3 8a3 3 0 0 0 6 0c0-2-1-4-3-8z" fill="currentColor"/></svg>',
  fever: '<svg viewBox="0 0 24 24"><path d="M10 3h4v10a4 4 0 1 1-4 0z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="17" r="2.5" fill="currentColor"/></svg>',
  sick: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 15c2-2 6-2 8 0" stroke="currentColor" stroke-width="2" fill="none"/></svg>',
  torch: '<svg viewBox="0 0 24 24"><path d="M12 3c2 3 3 4 3 6a3 3 0 0 1-6 0c0-2 1-3 3-6zM11 12h2v9h-2z" fill="currentColor"/></svg>',
};
const LIGHT_COL = { candle: '#e6a452', torch: '#e89040', candlelantern: '#f0be6a', oillantern: '#ffd68a' };
const HOURS = [[0, 'Matins'], [3, 'Lauds'], [6, 'Prime'], [9, 'Terce'], [12, 'Sext'], [15, 'None'], [18, 'Vespers'], [21, 'Compline']];

export function initHud() {
  const hb = $('hotbar'); hb.innerHTML = '';
  for (let i = 0; i < 5; i++) {
    const d = document.createElement('div'); d.className = 'hb'; d.innerHTML = `<span>${hotKey(i)}</span>`;
    d.addEventListener('pointerdown', (e) => { if (!G.touch || G.mode !== 'play' || G.menuOpen() || P.dead) return; e.preventDefault(); e.stopPropagation(); G.useHot?.(i); });
    hb.append(d);
  }
  const c = $('compass'); c.innerHTML = '';
  for (let i = 0; i < 24; i++) { const d = document.createElement('div'); d.dataset.b = i * 15; d.textContent = i % 6 === 0 ? 'NESW'[i / 6] : i % 2 === 0 ? '·' : ''; if (i % 6 === 0) d.className = 'c'; c.append(d); }
  initFx();
}
let hudT = 0;
const v = new THREE.Vector3();
const E = {}, last = {};
const el = (id) => E[id] || (E[id] = $(id));
const put = (k, v, fn) => { if (last[k] !== v) { last[k] = v; fn(v); } };
const q3 = (x) => Math.round(x * 1000) / 1000;
export function updateHud(dt) {
  // crosshair for bows, crossbows and knives
  { const it = P.eq.main, d = it && ITEMS[it.t], show = (d && d.ranged && P.aimK > 0.35) || P.state === 'throw';
    put('xh', show ? 1 : 0, (v) => el('xhair').classList.toggle('hide', !v));
    if (show) {
      const spread = d && d.ranged === 'bow' ? 1.6 - P.draw * 0.9 : d && d.ranged === 'xbow' ? (it.loaded ? 0.7 : 1.4) : 1;
      put('xs', Math.round(spread * 20), (v) => (el('xhair').querySelector('b').style.transform = `scale(${v / 20})`));
      const ammo = d && d.ranged ? (d.ranged === 'bow' ? 'Arrows ' + G.inv.countOf('arrow') : (it.loaded ? 'Loaded \u00b7 ' : 'Empty \u00b7 ') + 'Bolts ' + G.inv.countOf('bolt')) : (G.inv.countOf('javelin') && !G.inv.countOf('throwknife') ? 'Javelins ' + G.inv.countOf('javelin') : 'Knives ' + G.inv.countOf('throwknife'));
      put('xa', ammo, (v) => (el('xammo').textContent = v));
    } }
  // bars: touch the DOM only when a value moves
  put('hpw', P.maxHp, (v) => (el('hpBar').style.width = Math.min(420, v * 2.6) + 'px')); put('stw', P.maxSt, (v) => (el('stBar').style.width = Math.min(420, v * 2.3) + 'px'));
  hpLag = P.hp < hpLag ? damp(hpLag, P.hp, 1.6, dt) : P.hp;
  E.hpI = E.hpI || el('hpBar').querySelector('i'); E.hpB = E.hpB || el('hpBar').querySelector('b'); E.stI = E.stI || el('stBar').querySelector('i');
  put('hp', q3(clamp(P.hp / P.maxHp, 0, 1)), (v) => (E.hpI.style.transform = `scaleX(${v})`));
  put('hpl', q3(clamp(hpLag / P.maxHp, 0, 1)), (v) => (E.hpB.style.transform = `scaleX(${v})`));
  put('st', q3(clamp(P.st / P.maxSt, 0, 1)), (v) => (E.stI.style.transform = `scaleX(${v})`));
  // compass
  const head = wrapA(-Math.atan2(camera.matrixWorld.elements[8], camera.matrixWorld.elements[10]));
  const pxR = Math.round(P.pos.x * 2), pzR = Math.round(P.pos.z * 2);
  const cpSizeDirty = last.iw !== innerWidth || last.touch !== G.touch || !last.cw;
  if (Math.abs(wrapA(head - (last.head ?? 99))) > 0.004 || last.cpx !== pxR || last.cpz !== pzR || cpSizeDirty) {
    const cp = el('compass');
    if (cpSizeDirty) {
      const w = cp.clientWidth;
      if (w > 0) { last.iw = innerWidth; last.touch = G.touch; last.cw = w; }
    }
    const cw = last.cw || cp.clientWidth;
    if (cw > 0) {
      last.head = head; last.cpx = pxR; last.cpz = pzR;
      for (const d of cp.children) {
        const isMk = !!d.dataset.m, isBoss = !!d.dataset.boss, isNote = !!d.dataset.note, isPin = isMk || isBoss || isNote;
        const b = (d.dataset.p || isPin) ? Math.atan2(+d.dataset.x - P.pos.x, -(+d.dataset.z - P.pos.z)) : +d.dataset.b * Math.PI / 180;
        const rel = wrapA(b - head);
        if (isPin) {
          const lim = 1.18, clamped = clamp(rel, -lim, lim);
          const edge = rel < -lim ? -1 : rel > lim ? 1 : 0;
          if (d.dataset.edge !== String(edge)) {
            d.dataset.edge = String(edge);
            const isMine = d.dataset.kind === 'mine' || (isBoss && d.dataset.boss.startsWith('mine'));
            const body = isBoss
              ? ((isMine && !d.dataset.ug ? '\u26cf ' : '\u2620 ') + (d.dataset.label || 'Wyrm') + ' \u00b7 ' + (d.dataset.dist || ''))
              : isNote
                ? ((d.dataset.glyph || '\u2726 ') + (d.dataset.label || 'Clue') + ' \u00b7 ' + (d.dataset.dist || ''))
                : ('\u2605 ' + (d.dataset.dist || ''));
            d.textContent = (edge < 0 ? '\u25c0 ' : '') + body + (edge > 0 ? ' \u25b6' : '');
          }
          d.style.transform = `translateX(${(cw / 2 + clamped / 1.45 * cw / 2).toFixed(1)}px) translateX(-50%)`;
          d.style.visibility = 'visible';
        } else {
          d.style.transform = `translateX(${(cw / 2 + rel / 1.4 * cw / 2).toFixed(1)}px) translateX(-50%)`;
          d.style.visibility = Math.abs(rel) > 1.5 ? 'hidden' : 'visible';
        }
      }
    }
  }
  compassPlaces(dt);
  // lock marker
  const lk = el('lock');
  if (P.lock && !P.lock.dead && !P.dead) { v.set(P.lock.pos.x, P.lock.y + (P.lock.lockY ?? (P.lock.type === 'boss' ? 1.9 : 1.15) * P.lock.rig.scale), P.lock.pos.z).project(camera); if (v.z < 1) { put('lockv', 1, () => lk.classList.remove('hide')); lk.style.transform = `translate(${((v.x * 0.5 + 0.5) * innerWidth).toFixed(0)}px,${((-v.y * 0.5 + 0.5) * innerHeight).toFixed(0)}px)`; } else put('lockv', 0, () => lk.classList.add('hide')); }
  else put('lockv', 0, () => lk.classList.add('hide'));
  // boss
  // G.boss is the castle warden; G.bossBar is any other foe that wants the bar (set by creature mods while it fights the player)
  const bossReachable = (b) => {
    if (!b || !b.active || b.dead) return false;
    if (b === G.boss) return !!P.inBoss;
    const bx = b.pos?.x, bz = b.pos?.z, by = b.y ?? b.pos?.y ?? 0;
    if (!Number.isFinite(bx) || !Number.isFinite(bz)) return true;
    return sameRealm(bx, by, bz, P.pos.x, P.y, P.pos.z, b.alt !== undefined ? 28 : 12);
  };
  const B = [G.boss, G.bossBar].find(bossReachable), bb = el('boss');
  if (B) { put('bossv', B, () => { bb.classList.remove('hide'); $('bossName').textContent = B.name; }); B.lag = B.hp < (B.lag ?? B.hp) ? damp(B.lag, B.hp, 1.5, dt) : B.hp; put('bhp', q3(clamp(B.hp / B.maxHp, 0, 1)), (x) => (bb.querySelector('i').style.transform = `scaleX(${x})`)); put('blag', q3(clamp(B.lag / B.maxHp, 0, 1)), (x) => (bb.querySelector('b').style.transform = `scaleX(${x})`)); }
  else put('bossv', 0, () => bb.classList.add('hide'));
  // post effects
  G.hurtFlash = Math.max(0, (G.hurtFlash || 0) - dt * 2.4);
  const pu = postU(); pu.uRed.value = Math.min(0.35, G.hurtFlash * 0.4); pu.uDesat.value = P.dead ? 0.6 : clamp(1 - P.hp / 35, 0, 0.7);
  put('dmg', Math.round(Math.min(1, G.hurtFlash * 1.4 + (P.bleed ? 0.15 + 0.1 * Math.sin(G.t * 4) : 0)) * 50) / 50, (x) => (el('dmg').style.opacity = x));
  // slower things
  hudT -= dt; if (hudT > 0 && !G.hudDirty) return; hudT = 0.2; G.hudDirty = false;
  const t = nearestInteract(); const pr = $('prompt');
  const label = t ? t.label : '';
  if (label !== promptLast) { promptLast = label; if (label) { pr.innerHTML = keyHtml('interact'); pr.append(label); pr.classList.remove('hide'); } else pr.classList.add('hide'); }
  // status icons
  const st = []; const add = (k, col, txt) => st.push(`<div class="st" style="color:${col}">${ICON[k]}<em>${txt}</em></div>`);
  if (P.regen > 0.5) add('regen', '#8db36a', '+' + Math.round(P.regen));
  if (P.bleed) add('bleed', '#cc4d33', 'Bleeding' + (P.bleed > 1 ? ' ×' + P.bleed : ''));
  if (P.fever) add('fever', '#9bbf6a', 'Rot-fever');
  if (P.sick > 0) add('sick', '#9bbf6a', 'Sick');
  if (P.torchLit) {
    const t = P.eq.off?.t, col = LIGHT_COL[t] || (ITEMS[t]?.lightCol ? '#' + ITEMS[t].lightCol.toString(16).padStart(6, '0') : '#e8a050');
    add('torch', col, Math.round((P.eq.off?.fuel || 0) * 100) + '%');
  }
  $('status').innerHTML = st.join('');
  // hands cross
  const slot = (id, it) => {
    const e = $(id), d = it && ITEMS[it.t], light = !!(d?.cat === 'torch'), stack = !!(d?.stack);
    const badge = light ? Math.round((it.fuel || 0) * 100) + '%' : stack ? String(it.q ?? 1) : '';
    const k = it ? it.t + ':' + Math.round(it.cond / 10) + ':' + badge : '';
    if (e.dataset.k === k) return; e.dataset.k = k;
    e.innerHTML = it ? `<img src="${icon(it.t)}" alt="">` + (badge ? `<small>${badge}</small>` : '') : '<small>—</small>';
  };
  slot('csR', P.eq.main); slot('csL', P.eq.off);
  // hotbar
  const hb = $('hotbar').children;
  for (let i = 0; i < 5; i++) { const it = findById(P.hot[i]); const k = it ? it.t + (it.q ?? '') + (it.liq ?? '') + (it === P.eq.main || it === P.eq.off) : ''; if (hb[i].dataset.k === k) continue; hb[i].dataset.k = k; hb[i].innerHTML = `<span>${hotKey(i)}</span>` + (it ? `<img src="${icon(it.t)}" alt="">` + (it.q > 1 ? `<small style="position:absolute;right:3px;bottom:0;font:12px Cinzel">${it.q}</small>` : '') : ''); hb[i].classList.toggle('on', !!it && (it === P.eq.main || it === P.eq.off)); }
  // clock
  const h = G.dayTime; let name = HOURS[0][1]; for (const [hh, n] of HOURS) if (h >= hh) name = n;
  $('clock').textContent = `${name} · ${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor(h % 1 * 60)).padStart(2, '0')}`;
}
// ---------------- places on the compass ----------------
// the named places within a few hundred metres show on the compass strip as small marks with their names
function fmtDist(d) { return d < 30 ? Math.max(1, Math.round(d)) + 'm' : Math.round(d / 10) * 10 + 'm'; }
export function syncCompassMarkers() {
  const cp = el('compass'); if (!cp) return;
  let changed = false;
  const list = G.markers || [];
  const keep = new Set(list.map((m) => String(m.id)));
  for (const d of [...cp.children]) if (d.dataset.m && !keep.has(d.dataset.m)) { d.remove(); changed = true; }
  for (const m of list) {
    const id = String(m.id);
    let d = [...cp.children].find((e) => e.dataset.m === id);
    const dist = fmtDist(Math.hypot(m.x - P.pos.x, m.z - P.pos.z));
    if (!d) {
      d = document.createElement('div');
      d.dataset.m = id;
      d.className = 'cmk';
      cp.append(d);
      changed = true;
    }
    const sx = String(m.x), sz = String(m.z);
    if (d.dataset.x !== sx || d.dataset.z !== sz) { d.dataset.x = sx; d.dataset.z = sz; changed = true; }
    d.style.color = m.col || '#f0c659';
    if (d.dataset.dist !== dist) {
      d.dataset.dist = dist;
      const edge = +(d.dataset.edge || 0);
      d.textContent = (edge < 0 ? '\u25c0 ' : '') + '\u2605 ' + dist + (edge > 0 ? ' \u25b6' : '');
    }
  }
  // persistent boss lair compass markers (living targets only — slain bosses stay on the parchment map, off the compass)
  // When underground inside a MineDungeon with a living Ossuary Sovereign, guide directly to the Ossuary Sanctum!
  const ugBoss = G.mineCompassTarget?.();
  const bosses = (G.monsterLairs || []).filter((l) => l.seen && !l.slain && (l.kind === 'dragon' || l.kind === 'mine' || G.bossMapRead))
    .map((l) => {
      const key = l.id ? `${l.kind}:${l.id}` : l.kind;
      return (l.kind === 'mine' && ugBoss && (!l.id || l.id === ugBoss.id))
        ? { ...l, _key: key, x: ugBoss.x, z: ugBoss.z, name: ugBoss.label, _ug: true }
        : { ...l, _key: key };
    });
  if (ugBoss && !bosses.some((l) => l._ug)) {
    bosses.push({ kind: 'mine', _key: `mine:${ugBoss.id || 'ug'}`, x: ugBoss.x, z: ugBoss.z, name: ugBoss.label, seen: true, _ug: true });
  }
  const keepB = new Set(bosses.map((l) => l._key));
  for (const d of [...cp.children]) if (d.dataset.boss && !keepB.has(d.dataset.boss)) { d.remove(); changed = true; }
  for (const l of bosses) {
    let d = [...cp.children].find((e) => e.dataset.boss === l._key);
    const dist = fmtDist(Math.hypot(l.x - P.pos.x, l.z - P.pos.z));
    const label = l.kind === 'dragon' ? 'Wyrm' : (l.name || l.kind);
    if (!d) {
      d = document.createElement('div');
      d.dataset.boss = l._key;
      d.className = 'cmk';
      d.style.fontWeight = '700';
      d.style.textShadow = '0 0 6px rgba(240,198,89,0.8), 0 1px 2px #1a0604';
      cp.append(d);
      changed = true;
    }
    const sx = String(l.x), sz = String(l.z), ugStr = l._ug ? '1' : '';
    if (d.dataset.x !== sx || d.dataset.z !== sz || d.dataset.ug !== ugStr || d.dataset.kind !== l.kind) {
      d.dataset.x = sx; d.dataset.z = sz; d.dataset.ug = ugStr; d.dataset.kind = l.kind;
      changed = true;
    }
    d.dataset.label = label;
    d.style.color = l.kind === 'dragon' ? '#ff6446' : l.kind === 'mine' ? '#cfa2ff' : '#e89b4c';
    if (d.dataset.dist !== dist || d.dataset.lastLbl !== label || d.dataset.lastUg !== ugStr) {
      d.dataset.dist = dist; d.dataset.lastLbl = label; d.dataset.lastUg = ugStr;
      const edge = +(d.dataset.edge || 0);
      const glyph = l._ug ? '\u2620 ' : l.kind === 'mine' ? '\u26cf ' : '\u2620 ';
      d.textContent = (edge < 0 ? '\u25c0 ' : '') + glyph + label + ' \u00b7 ' + dist + (edge > 0 ? ' \u25b6' : '');
    }
  }
  // town note pins (active castles, active mini-bosses, and unlooted hidden stashes — slain bosses stay on the map only)
  const notes = (G.notePins || []).filter((p) => !p.slain);
  const keepN = new Set(notes.map((p) => String(p.id)));
  for (const d of [...cp.children]) if (d.dataset.note && !keepN.has(d.dataset.note)) { d.remove(); changed = true; }
  for (const p of notes) {
    const id = String(p.id);
    let d = [...cp.children].find((e) => e.dataset.note === id);
    const dist = fmtDist(Math.hypot(p.x - P.pos.x, p.z - P.pos.z));
    const glyph = p.kind === 'castle' ? '\u265c ' : p.kind === 'miniboss' ? '\u2694 ' : '\u2726 ';
    const col = p.kind === 'castle' ? '#f0a458' : p.kind === 'miniboss' ? '#f2b955' : '#7de092';
    const label = p.name || (p.kind === 'treasure' ? 'Hidden Stash' : p.kind);
    if (!d) {
      d = document.createElement('div');
      d.dataset.note = id;
      d.className = 'cmk';
      d.style.textShadow = '0 0 5px rgba(24,18,10,0.9), 0 1px 2px #140d06';
      cp.append(d);
      changed = true;
    }
    const sx = String(p.x), sz = String(p.z);
    if (d.dataset.x !== sx || d.dataset.z !== sz) { d.dataset.x = sx; d.dataset.z = sz; changed = true; }
    d.dataset.label = label; d.dataset.glyph = glyph;
    d.style.color = col;
    if (d.dataset.dist !== dist || d.dataset.lastLbl !== label) {
      d.dataset.dist = dist; d.dataset.lastLbl = label;
      const edge = +(d.dataset.edge || 0);
      d.textContent = (edge < 0 ? '\u25c0 ' : '') + glyph + label + ' \u00b7 ' + dist + (edge > 0 ? ' \u25b6' : '');
    }
  }
  if (changed) last.head = 99;
}
G.syncCompass = syncCompassMarkers;
let cpT = 0;
function compassPlaces(dt) {
  cpT -= dt; if (cpT > 0) return; cpT = 0.4;
  const cp = el('compass'), near = [];
  for (const s of W.plan?.sites || []) { if (!s.name || s.kind === 'bridge' || s.kind === 'shrine') continue; const d = Math.hypot(s.x - P.pos.x, s.z - P.pos.z); if (d < 450 && d > (s.S || s.r || 20) * 0.8) near.push([d, s]); }
  near.sort((a, b) => a[0] - b[0]);
  const keep = new Set(near.slice(0, 4).map(([, s]) => s.id));
  let changed = false;
  for (const d of [...cp.children]) if (d.dataset.p && !keep.has(d.dataset.p)) { d.remove(); changed = true; }
  for (const [dist, s] of near.slice(0, 4)) {
    let d = [...cp.children].find((e) => e.dataset.p === s.id);
    if (!d) { d = document.createElement('div'); d.dataset.p = s.id; d.dataset.x = s.x; d.dataset.z = s.z; d.className = 'cpl'; d.style.cssText = 'font:italic 11px "IM Fell English",serif;color:#e8dcc0;opacity:0.85;white-space:nowrap'; cp.append(d); changed = true; }
    const txt = '\u25c6 ' + s.name + ' \u00b7 ' + Math.round(dist / 10) * 10 + 'm';
    if (d.textContent !== txt) d.textContent = txt;
  }
  if (changed) last.head = 99;
  syncCompassMarkers();
}
// ---------------- damage numbers ----------------
const NUMS = [], numPool = [];
const nv = new THREE.Vector3();
function numEl() { const e = numPool.pop() || Object.assign(document.createElement('div'), { className: 'num' }); el('nums').append(e); return e; }
export function dmgNum(x, y, z, text, kind = 'hit') {
  const e = numEl(); e.textContent = text; e.className = 'num ' + kind;
  NUMS.push({ e, x: x + (Math.random() - 0.5) * 0.5, y, z: z + (Math.random() - 0.5) * 0.5, t: 0, life: kind === 'crit' ? 1.3 : 0.95, dx: (Math.random() - 0.5) * 30 });
  if (NUMS.length > 40) { const o = NUMS.shift(); o.e.remove(); numPool.push(o.e); }
}
G.dmgNum = dmgNum;
G.spawnDmg = (z, dmg, o = {}) => dmgNum(z.pos.x, z.y + (z.numY ?? 1.9 * (z.rig?.scale || 1)), z.pos.z, Math.max(1, Math.round(dmg)) + (o.label ? ' ' + o.label : ''), o.crit ? 'crit' : 'hit');
export function updateNums(dt) {
  const W2 = innerWidth / 2, H2 = innerHeight / 2;
  for (let i = NUMS.length - 1; i >= 0; i--) {
    const n = NUMS[i]; n.t += dt;
    if (n.t >= n.life) { n.e.remove(); numPool.push(n.e); NUMS.splice(i, 1); continue; }
    nv.set(n.x, n.y + n.t * 0.9, n.z).project(camera);
    if (nv.z > 1) { n.e.style.opacity = 0; continue; }
    const k = n.t / n.life, pop = n.t < 0.12 ? 1.35 - n.t * 2.9 : 1;
    n.e.style.transform = `translate(${(nv.x * W2 + W2 + n.dx * k).toFixed(1)}px,${(-nv.y * H2 + H2).toFixed(1)}px) translate(-50%,-50%) scale(${pop.toFixed(2)})`;
    n.e.style.opacity = k < 0.65 ? 1 : (1 - (k - 0.65) / 0.35).toFixed(2);
  }
}

// ---------------- chronicle banners (death & boss triumphs) ----------------
// Shuffle-bag decks so every death and every fallen foe reads fresh in Blightwick's own voice.
const DEATH_LINES = [
  ['THE WICK GUTTERS', 'No spark remains in the tallow.'],
  ['CLAIMED BY THE MARCH', 'The mud keeps what it takes.'],
  ['ANOTHER NAME FOR THE LEDGER', 'Written in rain, forgotten by dusk.'],
  ['THE BELLS KEEP SILENT', 'Forty days, and still none toll for you.'],
  ['SNUFFED OUT', 'Darkness closes over the road.'],
  ['RETURNED TO THE LOAM', 'Earth asks no questions of the dead.'],
  ['GONE TO THE CROWS', 'They were waiting on the fence posts.'],
  ['LEFT IN THE DARK', 'Your lantern cools beside you.'],
  ['FOLDED INTO ASH', 'Little enough left for the wind.'],
  ['LAID LOW', 'The stones are cold beneath your cheek.'],
  ['STRUCK FROM THE ROLL', 'One more wanderer unaccounted for.'],
  ['NO BELL SHALL TOLL', 'Only the wind through the reeds.'],
  ['NIGHT FALLS EARLY', 'Long before vespers.'],
  ['HERE ENDS THE TALE', 'A short chapter, badly kept.'],
  ['TAKEN BY THE BLIGHT', 'The march does not forgive a slip.'],
  ['UNMOURNED', 'There is no one left in the parish to weep.'],
  ['THE ROAD KEEPS YOU', 'Others will step around your boots.'],
  ['A QUIET ENDING', 'Sooner than you had hoped.'],
  ['BROKEN UPON THE STONES', 'Iron holds longer than bone.'],
  ['SWALLOWED BY THE FOG', 'Your footprints fill with water.'],
  ['THE TALLOW IS SPENT', 'Only smoke curls upward now.'],
  ['ONE MORE FOR THE DITCH', 'The ditches along this road are full.'],
  ['COLD IRON, COLD GROUND', 'Neither yields for long.'],
  ['OUT OF BREATH, OUT OF LUCK', 'Mostly the latter.'],
  ['SILENCE ON THE HEATH', 'Even the ravens wait a moment.'],
  ['A BRIEF CHRONICLE', 'Ink dries fast in the open air.'],
  ['THE FLAME FAILS', 'And the damp creeps in.'],
  ['LOST TO THE BRIARS', 'The weeds will have your cloak by spring.'],
  ['LAID TO REST', 'Though nothing rests for long out here.'],
  ['THE LEDGER CLOSES', 'Until another takes the road.'],
];

const VICTORY_LINES = [
  ['THE SCOURGE IS LAID LOW', 'The march breathes a little easier.'],
  ['A GRIM DEBT SETTLED', 'Written out in iron and ash.'],
  ['SILENCE IN THE RUIN', 'Nothing stirs behind the stones.'],
  ['THE ROAD STANDS OPEN', 'Pass while the dust still settles.'],
  ['WICK STILL BURNING', 'Against the dark, a stubborn flame.'],
  ['TALLY MARKED IN IRON', 'A deed worth the chronicle.'],
  ['NO MORE SHALL IT WALK', 'Rest, at last, to troubled bones.'],
  ['THE SHADOW LIFTS', 'A brief reprieve beneath grey skies.'],
  ['RECKONING DELIVERED', 'Not even this could hold the pass.'],
  ['THE NIGHT GROWS QUIETER', 'One terror fewer on the heath.'],
  ['STRUCK FROM THE MARCH', 'Only cold earth remains.'],
  ['A MONSTER UNMADE', 'Its reign ends here.'],
  ['THE BELLS MIGHT RING AGAIN', 'If any hand were left to pull the rope.'],
  ['FELL BY YOUR HAND', 'Remember the weight of that blow.'],
  ['THE DREAD PASSES', 'Take what you can carry and move on.'],
  ['BROUGHT TO EARTH', 'Heavy was the crown it wore.'],
  ['AN END TO THE HUNT', 'The trail runs cold at your feet.'],
  ['CARVED INTO THE LEDGER', 'A rare bright page in a dark book.'],
  ['THE DARK GIVES WAY', 'Even deep stone knows defeat.'],
  ['STILLED AT LAST', 'The air smells of rain and rust.'],
  ['ONE LESS HORROR', 'The march has plenty more to spare.'],
  ['THE WATCH IS BROKEN', 'Its vigil ends in dust.'],
  ['DAYLIGHT EARNED', 'Bought dear with steel and breath.'],
  ['TO ASH AND QUIET', 'Leave the rest to the crows.'],
  ['THE CURSE LOOSENS', 'A breath of clear air at last.'],
  ['WRITTEN IN VICTORY', 'Though the ink is still red.'],
  ['THE KEEP GROWS STILL', 'Only your footsteps echo now.'],
  ['STANDING IN THE RUINS', 'Still breathing. Still holding the flame.'],
];

function makeBag(list) {
  let bag = [], last = -1;
  return () => {
    if (!bag.length) {
      bag = list.map((_, i) => i);
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
      if (bag.length > 1 && bag[bag.length - 1] === last) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
    }
    last = bag.pop();
    return list[last];
  };
}
const nextDeathLine = makeBag(DEATH_LINES);
const nextVictoryLine = makeBag(VICTORY_LINES);
let bigShowTimer = 0, bigHideTimer = 0;

export function bigText(text, gold, sub = '', kicker = '') {
  clearTimeout(bigShowTimer); clearTimeout(bigHideTimer);
  const c = $('bigCard'), h = $('bigText'), s = $('bigSub'), k = $('bigKicker');
  if (!c || !h) return;
  h.textContent = text || '';
  if (s) s.textContent = sub || '';
  if (k) k.textContent = kicker || '';
  c.classList.toggle('gold', !!gold);
  c.classList.toggle('on', !!text);
}
export function hideBig() {
  clearTimeout(bigShowTimer); clearTimeout(bigHideTimer);
  const c = $('bigCard'); if (c) c.classList.remove('on');
}
export function showDeathBanner(delayMs = 1500) {
  clearTimeout(bigShowTimer); clearTimeout(bigHideTimer);
  const [title, sub] = nextDeathLine();
  bigShowTimer = setTimeout(() => bigText(title, false, sub, ''), delayMs);
}
export function showVictoryBanner(foeName = '', delayMs = 1100, holdMs = 4600) {
  clearTimeout(bigShowTimer); clearTimeout(bigHideTimer);
  const [title, sub] = nextVictoryLine();
  bigShowTimer = setTimeout(() => {
    bigText(title, true, sub, foeName || '');
    bigHideTimer = setTimeout(hideBig, holdMs);
  }, delayMs);
}
G.showVictory = showVictoryBanner;

// ---------------- particles: blood and shockwaves ----------------
const parts = []; let pGeo, pMat, sGeo, sMat;
function initFx() {
  pGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06); pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(24 * 4).fill(1), 4));
  pMat = psx(TEX.white, { emis: 0.25 }); pMat.uniforms.uSunMul.value = 0.6;
  const cg = pGeo.attributes.color; for (let i = 0; i < cg.count; i++) cg.setXYZW(i, 0.45, 0.04, 0.03, 1);
  sGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05); sGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(24 * 4).fill(1), 4));
  sMat = psx(TEX.white, { emis: 1.4 }); sMat.uniforms.uSunMul.value = 0.2;
  const sg = sGeo.attributes.color; for (let i = 0; i < sg.count; i++) sg.setXYZW(i, 1.0, 0.84, 0.28, 1);
  G.blood = (x, y, z, n) => { for (let i = 0; i < n; i++) { const m = new THREE.Mesh(pGeo, pMat); m.position.set(x, y, z); scene.add(m); parts.push({ m, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 3, life: 0.9 + Math.random() * 0.5 }); } };
  G.sparks = (x, y, z, n = 8) => { for (let i = 0; i < n; i++) { const m = new THREE.Mesh(sGeo, sMat); m.position.set(x, y, z); scene.add(m); parts.push({ m, vx: (Math.random() - 0.5) * 5, vy: 1.5 + Math.random() * 3.5, vz: (Math.random() - 0.5) * 5, life: 0.35 + Math.random() * 0.25 }); } };
  G.shock = (x, y, z) => {
    const g = new THREE.RingGeometry(0.5, 0.9, 24); g.rotateX(-Math.PI / 2); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4).fill(1), 4));
    const cg2 = g.attributes.color; for (let i = 0; i < cg2.count; i++) cg2.setXYZW(i, 0.7, 0.68, 0.55, 1);
    const mat = psx(TEX.white, { transparent: true, depthWrite: false, side: THREE.DoubleSide, emis: 0.6 });
    const m = new THREE.Mesh(g, mat); m.position.set(x, y + 0.1, z); scene.add(m); parts.push({ m, mat, ring: true, life: 0.6, t: 0 });
  };
}
export function updateFx(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.life -= dt;
    if (p.ring) { p.t += dt; const s = 1 + p.t * 7; p.m.scale.set(s, 1, s); p.mat.uniforms.uAlpha.value = Math.max(0, p.life / 0.6); }
    else { p.vy -= 9 * dt; p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt; if (p.vy < 0 && p.m.position.y < (p.floor ?? -99)) p.vy = 0; }
    if (p.life <= 0) { scene.remove(p.m); if (p.ring) { p.m.geometry.dispose(); p.mat.dispose(); } parts.splice(i, 1); }
  }
}
export function resetHud() {
  hpLag = P.hp;
  promptLast = '';
  hudT = 0;
  cpT = 0;
  for (const k in last) delete last[k];
  for (const p of parts) {
    scene.remove(p.m);
    if (p.ring) { p.m.geometry.dispose(); p.mat?.dispose(); }
  }
  parts.length = 0;
  for (const n of NUMS) { n.e.remove(); numPool.push(n.e); }
  NUMS.length = 0;
  $('prompt')?.classList.add('hide');
  $('lock')?.classList.add('hide');
  $('xhair')?.classList.add('hide');
  $('boss')?.classList.add('hide');
  const dmgEl = $('dmg'); if (dmgEl) dmgEl.style.opacity = '0';
  const feed = $('feed'); if (feed) feed.innerHTML = '';
  for (const d of document.querySelectorAll('#hotbar .hb')) d.dataset.k = '\u0000';
  for (const id of ['csR', 'csL']) { const c = $(id); if (c) c.dataset.k = '\u0000'; }
  const cp = el('compass');
  if (cp) for (const d of [...cp.children]) if (d.dataset.p) d.remove();
  syncCompassMarkers();
  G.hudDirty = true;
}

// ---------------- map & waypoint markers ----------------
const MARKER_COLS = ['#f0c659', '#e25b4f', '#6fd07c', '#69b0f0', '#c88af0', '#f09454'];
const MAX_MARKERS = 6;
let mapBase = null, mkSeq = 1;
const mapCur = { x: 384, y: 384, on: false };
const mapToWorld = (cx, cy) => [W.mapX0 + cx / (W.mapS || 0.75), W.mapZ0 + cy / (W.mapS || 0.75)];
const worldToMap = (wx, wz) => [(wx - W.mapX0) * (W.mapS || 0.75), (wz - W.mapZ0) * (W.mapS || 0.75)];
const bearingText = (dx, dz) => {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const a = (Math.atan2(dx, -dz) + Math.PI * 2) % (Math.PI * 2);
  return dirs[Math.round(a / (Math.PI / 4)) % 8];
};
function nearestMarkerPx(cx, cy, maxPx) {
  let best = -1, bd = maxPx;
  const list = G.markers || [];
  for (let i = 0; i < list.length; i++) {
    const [mx, my] = worldToMap(list[i].x, list[i].z);
    const d = Math.hypot(mx - cx, my - cy);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
export function drawMap(resetCur = false) {
  mapBase = W.renderMap(P.pos.x, P.pos.z);
  if (resetCur) {
    const [px, pz] = worldToMap(P.pos.x, P.pos.z);
    mapCur.x = clamp(px, 24, 744);
    mapCur.y = clamp(pz, 24, 744);
    mapCur.on = true;
  }
  drawMapOverlay();
}
function drawMapLandmark(g, mx, my, cfg) {
  const { r, fill, rim, glyph, glyphSize, label, labelFont, labelY, labelCol, dist, distCol, arrowFill, arrowSize = 12, arrowTag, tagFont = '700 11px Cinzel, serif', horns = false, slain = false } = cfg;
  const effFill = slain ? '#473c2e' : fill;
  const effRim = slain ? '#b8a888' : rim;
  const effGlyph = slain ? '\u2713' : glyph;
  const effLabelCol = slain ? '#cfc2a6' : labelCol;
  const effDistCol = slain ? '#b0a285' : distCol;
  const effArrowFill = slain ? '#524536' : (arrowFill || fill);
  if (mx >= 18 && mx <= 750 && my >= 18 && my <= 750) {
    g.save();
    g.translate(mx, my);
    if (horns) {
      g.strokeStyle = '#241008'; g.lineWidth = 4.5;
      g.beginPath(); g.moveTo(-6, -7); g.quadraticCurveTo(-15, -16, -9, -22); g.moveTo(6, -7); g.quadraticCurveTo(15, -16, 9, -22); g.stroke();
      g.strokeStyle = slain ? '#a89a7d' : '#f0c659'; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(-6, -7); g.quadraticCurveTo(-15, -16, -9, -22); g.moveTo(6, -7); g.quadraticCurveTo(15, -16, 9, -22); g.stroke();
    }
    g.fillStyle = effFill; g.strokeStyle = '#241008'; g.lineWidth = r >= 11 ? 3.2 : 2.8;
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = effRim; g.lineWidth = 1.5;
    g.beginPath(); g.arc(0, 0, r - 1.4, 0, Math.PI * 2); g.stroke();
    g.fillStyle = slain ? '#ddd2b8' : '#fff5dc'; g.font = `700 ${glyphSize}px serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(effGlyph, 0, 0.8);
    g.textBaseline = 'alphabetic';
    g.font = labelFont;
    g.strokeStyle = 'rgba(22,12,6,0.88)'; g.lineWidth = 3.2;
    g.strokeText(label, 0, labelY);
    g.fillStyle = effLabelCol;
    g.fillText(label, 0, labelY);
    g.font = r >= 11 ? '600 11px Cinzel, serif' : '600 10px Cinzel, serif';
    g.strokeText(dist, 0, r + 12);
    g.fillStyle = effDistCol;
    g.fillText(dist, 0, r + 12);
    g.restore();
  } else {
    const dxm = mx - 384, dym = my - 384;
    const sc = Math.min(356 / Math.max(1e-4, Math.abs(dxm)), 356 / Math.max(1e-4, Math.abs(dym)));
    const cx = clamp(384 + dxm * sc, 28, 740), cy = clamp(384 + dym * sc, 28, 740);
    const ang = Math.atan2(dym, dxm);
    g.save();
    g.translate(cx, cy);
    g.save();
    g.rotate(ang);
    g.fillStyle = effArrowFill; g.strokeStyle = effRim; g.lineWidth = 1.9;
    const tip = arrowSize, wing = Math.round(arrowSize * 0.65), notch = Math.round(arrowSize * 0.28);
    g.beginPath(); g.moveTo(tip, 0); g.lineTo(-wing, -wing); g.lineTo(-notch, 0); g.lineTo(-wing, wing); g.closePath();
    g.fill(); g.stroke();
    g.restore();
    const tag = `${effGlyph} ${arrowTag || label} \u00b7 ${dist}`;
    g.font = tagFont; g.textAlign = 'center';
    const tw = g.measureText(tag).width + 13;
    const ox = clamp(-Math.cos(ang) * (tw * 0.45 + 15), 12 + tw / 2 - cx, 756 - tw / 2 - cx);
    const oy = clamp(-Math.sin(ang) * 23, 21 - cy, 752 - cy);
    g.fillStyle = 'rgba(24,12,8,0.9)'; g.strokeStyle = effRim; g.lineWidth = 1.15;
    g.fillRect(ox - tw / 2, oy - 10.5, tw, 17); g.strokeRect(ox - tw / 2, oy - 10.5, tw, 17);
    g.fillStyle = effLabelCol;
    g.fillText(tag, ox, oy + 2);
    g.restore();
  }
}
function drawMapOverlay() {
  const cv = $('mapCv'); if (!cv || !mapBase) return;
  const g = cv.getContext('2d');
  g.drawImage(mapBase, 0, 0);
  const S = W.mapS, X = (x) => (x - W.mapX0) * S, Z = (z) => (z - W.mapZ0) * S;
  // All major boss lairs & dungeons (dragon, spider forest, mineshafts) — unified active & cleared rendering
  for (const l of G.monsterLairs || []) {
    if (!l.seen) continue;
    const isDragon = l.kind === 'dragon', isMine = l.kind === 'mine', isSlain = !!l.slain;
    const mapLabel = isSlain ? (isDragon ? "Vaskhar's Lair (Slain)" : `${l.name} (Cleared)`) : l.name;
    drawMapLandmark(g, X(l.x), Z(l.z), {
      r: isDragon ? 12 : isMine ? 11 : 9,
      fill: isMine ? '#4c1d70' : '#8b1410',
      arrowFill: isMine ? '#5e248a' : '#a81812',
      rim: isMine ? '#d9a6ff' : '#f0c659',
      glyph: isMine ? '\u26cf' : '\u2620',
      glyphSize: isDragon ? 15 : isMine ? 14 : 12,
      label: mapLabel,
      labelFont: (isDragon || isMine) ? '700 13px Cinzel, serif' : 'italic 12px "IM Fell English", serif',
      labelY: isDragon ? -25 : isMine ? -17 : -14,
      labelCol: isDragon ? '#ffd478' : isMine ? '#e4c2ff' : '#e8b698',
      dist: fmtDist(Math.hypot(l.x - P.pos.x, l.z - P.pos.z)),
      distCol: isMine ? '#cfa2ff' : '#ff7b59',
      arrowSize: 14,
      horns: isDragon,
      slain: isSlain,
    });
  }
  // All town-note landmarks (castles, mini-bosses, and hidden stashes) — same unified active & cleared rendering
  for (const p of G.notePins || []) {
    const isCastle = p.kind === 'castle', isTreasure = p.kind === 'treasure', isSlain = !!p.slain && !isTreasure;
    const baseName = p.name || (isTreasure ? 'Hidden Stash' : p.kind);
    const label = isSlain ? `${baseName} (Cleared)` : baseName;
    drawMapLandmark(g, X(p.x), Z(p.z), {
      r: 9,
      fill: isCastle ? '#7c2418' : isTreasure ? '#1c5430' : '#6b3b10',
      rim: isCastle ? '#f0c659' : isTreasure ? '#8ae89c' : '#f2b955',
      glyph: isCastle ? '\u265c' : isTreasure ? '\u2726' : '\u2694',
      glyphSize: 11,
      label,
      labelFont: '700 11px Cinzel, serif',
      labelY: -13,
      labelCol: isCastle ? '#f0c659' : isTreasure ? '#8ae89c' : '#f2b955',
      dist: fmtDist(Math.hypot(p.x - P.pos.x, p.z - P.pos.z)),
      distCol: '#f2e8cc',
      arrowSize: 12,
      tagFont: '700 10px Cinzel, serif',
      slain: isSlain,
    });
  }
  for (const c of G.corpses) if (c.player && !c.boss) { g.strokeStyle = '#7a1a12'; g.lineWidth = 3; const x = X(c.x), y = Z(c.z); g.beginPath(); g.moveTo(x - 6, y - 6); g.lineTo(x + 6, y + 6); g.moveTo(x + 6, y - 6); g.lineTo(x - 6, y + 6); g.stroke(); g.font = 'italic 12px "IM Fell English"'; g.fillStyle = '#7a1a12'; g.fillText('your remains', x, y - 10); }
  // player waypoint markers
  const hovIdx = mapCur.on ? nearestMarkerPx(mapCur.x, mapCur.y, 18) : -1;
  const list = G.markers || [];
  for (let i = 0; i < list.length; i++) {
    const m = list[i], mx = X(m.x), my = Z(m.z);
    if (mx < -20 || mx > 788 || my < -20 || my > 788) continue;
    const hov = i === hovIdx;
    g.save();
    g.translate(mx, my);
    if (hov) {
      g.strokeStyle = '#2b2118'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(0, 0, 14, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = m.col || '#f0c659'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(0, 0, 14, 0, Math.PI * 2); g.stroke();
    }
    // wax-seal diamond waypoint pin
    g.fillStyle = m.col || '#f0c659';
    g.strokeStyle = '#22180f';
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(0, -11); g.lineTo(9, 0); g.lineTo(0, 11); g.lineTo(-9, 0); g.closePath();
    g.fill(); g.stroke();
    g.fillStyle = '#fff5d6';
    g.beginPath(); g.arc(0, 0, 2.6, 0, Math.PI * 2); g.fill();
    // distance tag under pin
    const dist = fmtDist(Math.hypot(m.x - P.pos.x, m.z - P.pos.z));
    g.font = '600 11px Cinzel, serif'; g.textAlign = 'center';
    g.strokeStyle = 'rgba(20,14,8,0.8)'; g.lineWidth = 3;
    g.strokeText(dist, 0, 23);
    g.fillStyle = m.col || '#f0c659';
    g.fillText(dist, 0, 23);
    g.restore();
  }
  // player arrow
  const px = X(P.pos.x), pz = Z(P.pos.z);
  g.save(); g.translate(px, pz); g.rotate(-P.yaw + Math.PI); g.fillStyle = '#8f1d14'; g.strokeStyle = '#2b2118'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, -10); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.stroke(); g.restore();
  // map cursor reticle (mouse or left joystick)
  if (mapCur.on) {
    const cx = mapCur.x, cy = mapCur.y;
    const [wx, wz] = mapToWorld(cx, cy);
    const dx = wx - P.pos.x, dz = wz - P.pos.z, dist = Math.hypot(dx, dz);
    g.save();
    g.translate(cx, cy);
    g.strokeStyle = 'rgba(28,20,12,0.85)'; g.lineWidth = 3.5;
    g.beginPath();
    g.arc(0, 0, 10, 0, Math.PI * 2);
    g.moveTo(-16, 0); g.lineTo(-6, 0); g.moveTo(6, 0); g.lineTo(16, 0);
    g.moveTo(0, -16); g.lineTo(0, -6); g.moveTo(0, 6); g.lineTo(0, 16);
    g.stroke();
    g.strokeStyle = hovIdx >= 0 ? '#ff8b7a' : '#f7de9c'; g.lineWidth = 1.6;
    g.beginPath();
    g.arc(0, 0, 10, 0, Math.PI * 2);
    g.moveTo(-16, 0); g.lineTo(-6, 0); g.moveTo(6, 0); g.lineTo(16, 0);
    g.moveTo(0, -16); g.lineTo(0, -6); g.moveTo(0, 6); g.lineTo(0, 16);
    g.stroke();
    const tag = hovIdx >= 0 ? 'Remove marker' : (dist < 12 ? 'Here' : fmtDist(dist) + ' · ' + bearingText(dx, dz));
    const ty = cy < 50 ? 28 : -18;
    g.font = '600 12px Cinzel, serif'; g.textAlign = 'center';
    const tw = g.measureText(tag).width + 14;
    const tx = clamp(0, -cx + tw / 2 + 8, 768 - cx - tw / 2 - 8);
    g.fillStyle = 'rgba(20,15,10,0.84)'; g.strokeStyle = '#c9a45c'; g.lineWidth = 1;
    g.fillRect(tx - tw / 2, ty - 12, tw, 18); g.strokeRect(tx - tw / 2, ty - 12, tw, 18);
    g.fillStyle = hovIdx >= 0 ? '#ff9b8c' : '#f1e4c0';
    g.fillText(tag, tx, ty + 1);
    g.restore();
  }
}
export function mapCursorSet(cx, cy) {
  mapCur.x = clamp(cx, 12, 756);
  mapCur.y = clamp(cy, 12, 756);
  mapCur.on = true;
  drawMapOverlay();
}
export function mapCursorMove(dx, dy) {
  if (!dx && !dy) return;
  mapCur.x = clamp(mapCur.x + dx, 12, 756);
  mapCur.y = clamp(mapCur.y + dy, 12, 756);
  mapCur.on = true;
  drawMapOverlay();
}
export function mapCursorToggle() {
  if (!G.markers) G.markers = [];
  const idx = nearestMarkerPx(mapCur.x, mapCur.y, 18);
  if (idx >= 0) {
    G.markers.splice(idx, 1);
  } else {
    const [wx, wz] = mapToWorld(mapCur.x, mapCur.y);
    const used = new Set(G.markers.map((m) => m.col));
    const col = MARKER_COLS.find((c) => !used.has(c)) || MARKER_COLS[G.markers.length % MARKER_COLS.length];
    if (G.markers.length >= MAX_MARKERS) G.markers.shift();
    while (G.markers.some((q) => q.id === 'mk' + mkSeq)) mkSeq++;
    G.markers.push({ id: 'mk' + (mkSeq++), x: Math.round(wx * 10) / 10, z: Math.round(wz * 10) / 10, col });
  }
  syncCompassMarkers();
  drawMapOverlay();
  return true;
}
export function mapRemoveNear(maxPx = 36) {
  if (!G.markers || !G.markers.length) return false;
  const idx = nearestMarkerPx(mapCur.x, mapCur.y, maxPx);
  if (idx >= 0) G.markers.splice(idx, 1);
  else G.markers.pop();
  syncCompassMarkers();
  drawMapOverlay();
  return true;
}
export function mapClearMarkers() {
  if (!G.markers || !G.markers.length) return false;
  G.markers.length = 0;
  syncCompassMarkers();
  drawMapOverlay();
  return true;
}
