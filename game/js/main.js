import { G, VERSION, clamp, damp, msg, keyText, setInputDevice, onInputDevice, clearBossBars, releaseBossBar } from './core.js';
import { initRenderer, makeTextures, loadAssets, resize, render, updateSky, updateLights, camera, U, MATS, postU, scene, renderer, renderScale, SHADOW_R, gpuMs } from './gfx.js';
import { loadStars, updateStars } from './stars.js';
import { initWorld, updateWorld, loadTrees, W, groundH, losClear, grassRange, ckeyXZ, noteTaken, cullNear, resetWorldSession } from './world.js';
import { renderIcons, ITEMS, mkItem, addTo, setUid, migrateItems } from './items.js';
import { P, CAM, initPlayer, spawnPlayer, startKit, updatePlayer, updateCamera, dressPlayer, syncEquipStats, setLook, previewTick, DEFAULT_FACE, normalizeLook, SKINS, HAIRC, lookScale } from './player.js';
import { Rig, deathPose, locomotion, flushShadows, HAIRS, BEARDS, loadChars } from './rig.js';
import { updateZombies, spawnAround, clearZombies, makeBoss, wakeBoss, resetBoss } from './zombies.js';
import { initAudio, updateAudio, setVolume, setAudioPaused, sfx } from './audio.js';
import { updateAtmos, resetWeather } from './atmos.js';
import { capeSettle } from './cape.js';
import { INV, initInvUI, openInv, closeInv, interact, useHot, dumpAll, updateGround, refresh, clearWaterCd } from './inventory.js';
import { initHud, updateHud, updateFx, resetHud, hideBig, showDeathBanner, showVictoryBanner, drawMap, updateNums, mapCursorMove, mapCursorSet, mapCursorToggle, mapRemoveNear, mapClearMarkers, syncCompassMarkers } from './hud.js';
import { initLife, updateLife, resetLife } from './life.js';
import { updateAnimals, populate, clearAnimals, loadAnimals } from './animals.js';
import './birds.js';
import './monsters.js';
import { clearSlainData, getMonsterLootMap, saveMonsterLootMap } from './monsters_lib.js';
import './mines_creatures.js';
import './treasures.js';
import { updateRanged, clearProjectiles } from './ranged.js';
import { updateCamp, clearCamp, restoreFelled, saveFires, restoreFires } from './camp.js';
import { restoreMinedVeins, clearMining } from './mining.js';
import { TOUCH, initTouch, syncTouchMode, updateTouchUI, resetTouchState, isMobileDevice } from './touch.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'blightwick.save.v2', OLDSAVE = 'blightwick.save.v1', SET = isMobileDevice() ? 'blightwick.settings.mobile.v1' : 'blightwick.settings.v1', WKEY = 'blightwick.world.v1', LKEY = 'blightwick.look.v1', AKEY = 'blightwick.autostart';
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};
G.onBossMusic = (on) => sfx.bossMusic(on);

// ---------------- input ----------------
G.input = { move: { x: 0, y: 0 }, lookX: 0, lookY: 0, pressed: new Set(), held: { sprint: false, block: false } };
const keys = new Set();
let mapOpen = false;
const canvas = $('view');
function press(a) { G.input.pressed.add(a); }
addEventListener('keydown', (e) => {
  if (e.code !== 'F3') setInputDevice(false);
  if (e.code === 'Escape') {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) e.target.blur();
    if (e.repeat) return;
    if (G.mode === 'create') { e.preventDefault(); closeCreator(); return; }
    if (G.mode !== 'play') { e.preventDefault(); panel('ctlPanel', false); panel('setPanel', false); return; }
    e.preventDefault(); escape(); return;
  }
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (e.repeat && !['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) return;
  keys.add(e.code);
  if (G.mode !== 'play') return;
  if (G.paused) return;
  if (e.code === 'Tab' || e.code === 'KeyI') { e.preventDefault(); if (INV.open) { closeInv(); journalBar(); } else if (mapOpen) toggleMap(); else if (!P.dead) journal(lastTab); return; }
  if (e.code === 'KeyM') { if (mapOpen) toggleMap(); else if (!P.dead) journal('map'); return; }
  if ((INV.open || mapOpen) && (e.code === 'KeyQ' || e.code === 'KeyE') && !e.repeat) { journalStep(e.code === 'KeyE' ? 1 : -1); return; }
  if (INV.open || mapOpen) return;
  if (!document.pointerLockElement && e.code !== 'F3') lockPointer();
  const map = { Space: 'roll', KeyX: 'jump', KeyF: 'heavy', KeyR: 'skill', KeyZ: 'swap', KeyQ: 'lock', KeyE: 'interact', KeyC: 'crouch', KeyT: 'torch', KeyG: 'throw' };
  if (map[e.code]) { press(map[e.code]); e.preventDefault(); }
  if (/^Digit[1-5]$/.test(e.code) && !G.menuOpen() && !P.dead) useHot(+e.code[5] - 1);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); G.input.held.block = false; mouseBtn.clear(); if (cr) { cr.drag = false; cr.dragId = null; cr.spin = 0; } });
const mouseBtn = new Set();
canvas.addEventListener('mousedown', (e) => {
  if (G.touch) return;
  setInputDevice(false);
  if (G.mode !== 'play' || G.menuOpen()) return;
  if (!document.pointerLockElement) { lockPointer(); if (!G.noLock) return; }
  if (e.button === 2 && e.shiftKey) { press('skill'); e.preventDefault(); return; }
  mouseBtn.add(e.button);
  if (e.button === 0) press(e.shiftKey || e.ctrlKey || e.altKey ? 'heavy' : 'light');
  if (e.button === 1) { press('lock'); e.preventDefault(); }
});
addEventListener('mouseup', (e) => mouseBtn.delete(e.button));
// right-click belongs to the game everywhere on the page (block, item menus); never show the browser's menu
document.addEventListener('contextmenu', (e) => e.preventDefault(), true);
addEventListener('mousemove', (e) => {
  if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) setInputDevice(false);
  if (document.pointerLockElement === canvas || (G.noLock && G.mode === 'play' && !INV.open && !mapOpen && !G.paused)) { G.input.lookX += e.movementX; G.input.lookY += e.movementY; }
});
function lockFailed() { G.lockFails = (G.lockFails || 0) + 1; if (G.lockFails >= 2 && !G.noLock) { G.noLock = true; if (G.mode === 'play') msg('Mouse capture is blocked here: move the mouse to look, or use the arrow keys.', '#d9963f'); } }
document.addEventListener('pointerlockerror', lockFailed);
addEventListener('wheel', (e) => { if (G.mode === 'play' && P.lock && !G.menuOpen()) press(e.deltaY > 0 ? 'lockNext' : 'lockPrev'); }, { passive: true });
function lockPointer() { if (G.pad || G.touch || G.mode !== 'play' || G.paused || G.menuOpen()) return; try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(lockFailed); } catch (e) { lockFailed(); } }
G.relock = () => { if (G.mode === 'play' && !G.paused && !G.menuOpen()) lockPointer(); };
let unlockPauseAt = 0;
document.addEventListener('pointerlockchange', () => {
  const locked = !!document.pointerLockElement;
  if (locked) { $('clickHint').classList.add('hide'); return; }
  if (G.mode === 'play' && !INV.open && !mapOpen && !G.paused && !P.dead && !G.quietUnlock && !G.touch) { unlockPauseAt = performance.now(); pause(true); }
  G.quietUnlock = false;
});
// Esc closes whatever is open, top-most first, and never re-grabs the mouse in the same keypress
// (the browser would read that Esc as "release the mouse" and the pause menu would pop open).
function escape() {
  if (!$('ctlPanel').classList.contains('hide') || !$('setPanel').classList.contains('hide')) { panel('ctlPanel', false); panel('setPanel', false); return; }
  if (INV.open && G.invPad?.moving()) { G.invPad.moveCancel(); return; }   // Esc puts a moving item back first
  if (INV.open) { closeInv(false); journalBar(); needControl(); return; }
  if (mapOpen) { toggleMap(false); needControl(); return; }
  if (G.paused) { if (performance.now() - unlockPauseAt < 180) return; pause(false, false); needControl(); return; }
  if (!P.dead) pause(true);
}
function needControl() { if (!G.pad && !G.touch && !G.noLock && !document.pointerLockElement && G.mode === 'play') $('clickHint').classList.remove('hide'); }
G.menuOpen = () => INV.open || mapOpen || G.paused;

// ---------------- gamepad: the Dark Souls 3 layout ----------------
// A jump · B roll (backstep when still) · RB light (hold to draw a bow) · RT heavy · LB block or aim · LT weapon skill
// hold L3 sprint · hold R3 crouch, tap R3 lock on (flick the right stick to switch target) · X search/pick up
// Y tap swap loadout, hold torch
// d-pad quickbar 1-4 · View journal (inventory / map) · Start pause · B closes the inventory or map
// The pad is read on its own fast timer while connected as well as each frame, and presses are kept until the next frame
// takes them, so a quick tap is never lost between two frames.
const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const PAD = { held: [], since: [], down: [], up: [], gp: null, flick: false, crouching: false, yHeld: false, warned: false, rx: 0, ry: 0 };
let padTimer = 0;
function resetPadState() {
  PAD.gp = null; PAD.held.length = 0; PAD.since.length = 0; PAD.down.length = 0; PAD.up.length = 0;
  PAD.flick = false; PAD.crouching = false; PAD.yHeld = false; PAD.rx = 0; PAD.ry = 0;
}
function hasConnectedPad() {
  try {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const q of pads) if (q && q.connected && q.buttons.length) return true;
  } catch (e) {}
  return false;
}
function startPadPoll() { if (!padTimer) padTimer = setInterval(readPad, 8); }
function stopPadPoll() { if (padTimer && !hasConnectedPad()) { clearInterval(padTimer); padTimer = 0; } }
function readPad() {
  if (document.hidden || !G.ready) { PAD.down.length = 0; PAD.up.length = 0; return null; }
  let pads; try { pads = navigator.getGamepads ? navigator.getGamepads() : []; } catch (e) { return null; }
  // the pad in use is the one touched last (some setups list a second, phantom pad)
  let gp = null; for (const q of pads) if (q && q.connected && q.buttons.length && (!gp || q.timestamp > gp.timestamp)) gp = q;
  PAD.gp = gp; if (!gp) { resetPadState(); return null; }
  if (!G.pad && gp.axes.some((v) => Math.abs(v) > 0.5)) setInputDevice(true);
  const now = performance.now();
  for (let i = 0; i < gp.buttons.length; i++) {
    const bt = gp.buttons[i], v = typeof bt.value === 'number' ? bt.value : bt.pressed ? 1 : 0, was = !!PAD.held[i];
    // triggers are analogue: a firm squeeze presses, an easing off releases
    const on = i === BTN.LT || i === BTN.RT ? (was ? v > 0.2 : v > 0.4) : bt.pressed || v > 0.5;
    if (on && !was) { PAD.down.push(i); PAD.since[i] = now; setInputDevice(true); }
    if (!on && was) PAD.up.push([i, now - (PAD.since[i] || now)]);
    PAD.held[i] = on;
  }
  return gp;
}
addEventListener('gamepadconnected', startPadPoll);
addEventListener('gamepaddisconnected', () => { stopPadPoll(); if (!hasConnectedPad()) resetPadState(); });
if (hasConnectedPad()) startPadPoll();
function pollPad(dt) {
  if (!padTimer) return null;
  if (document.hidden || !G.ready) { PAD.down.length = 0; PAD.up.length = 0; PAD.rx = 0; PAD.ry = 0; return null; }
  const gp = readPad(); if (!gp) { resetPadState(); return null; }
  if (gp.mapping !== 'standard' && !PAD.warned && G.mode === 'play') { PAD.warned = true; msg('This browser does not map the controller in the standard layout: some buttons may be swapped.', '#d9963f'); }
  const down = new Set(PAD.down), up = PAD.up.slice(); PAD.down.length = 0; PAD.up.length = 0;
  const h = (i) => !!PAD.held[i], e = (i) => down.has(i);
  const dz = (v) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
  const out = { mx: dz(gp.axes[0] || 0), my: -dz(gp.axes[1] || 0), lx: dz(gp.axes[2] || 0), ly: dz(gp.axes[3] || 0), sprint: false, block: false, fire: false };
  PAD.rx = out.lx; PAD.ry = out.ly;
  // menus, panels, the inventory and the map: a focus ring the pad moves about (see padUI)
  if (padUI(dt, e, h, out)) return out;
  if (G.mode !== 'play') return out;
  if (e(BTN.START)) { if (!P.dead) pause(true); return out; }
  if (e(BTN.VIEW)) { if (!P.dead) journal(lastTab); return out; }
  out.sprint = h(BTN.L3); out.block = h(BTN.LB); out.fire = h(BTN.RB);
  if (e(BTN.A)) press('jump');
  if (e(BTN.B)) press('dodge');
  if (e(BTN.RB)) press('light');
  if (e(BTN.RT)) press('heavy');
  if (e(BTN.LT)) press('skill');
  if (e(BTN.X)) press('interact');
  [BTN.UP, BTN.RIGHT, BTN.DOWN, BTN.LEFT].forEach((b, k) => { if (e(b) && !G.menuOpen() && !P.dead) useHot(k); });
  // Y: a tap swaps to the spare loadout, held lights or douses the torch
  if (h(BTN.Y) && !PAD.yHeld && performance.now() - (PAD.since[BTN.Y] || 0) > 350) { PAD.yHeld = true; press('torch'); }
  for (const [i, ms] of up) if (i === BTN.Y) { if (!PAD.yHeld) press(ms > 350 ? 'torch' : 'swap'); PAD.yHeld = false; }   // (a slow frame may miss the hold: judge by how long it was down)
  // R3: held is crouch, a tap is lock on
  const r3 = h(BTN.R3) && performance.now() - (PAD.since[BTN.R3] || 0) > 220;
  if (r3 && !PAD.crouching) { PAD.crouching = true; press('crouchOn'); }
  for (const [i] of up) if (i === BTN.R3) { if (PAD.crouching) { PAD.crouching = false; press('crouchOff'); } else press('lock'); }
  if (P.lock && Math.abs(out.lx) > 0.75 && !PAD.flick) { press(out.lx > 0 ? 'lockNext' : 'lockPrev'); PAD.flick = true; } else if (Math.abs(out.lx) < 0.3) PAD.flick = false;
  return out;
}
// ---------------- menus with a controller ----------------
// Whatever menu is on top (a context menu, a panel, the map, the inventory, the pause menu, the character creator, the
// title menu) gets a focus ring: the d-pad or left stick moves it to the nearest control that way, A presses it, B goes
// back. On a list (select) or slider, left and right change the value. In the inventory A opens an item's actions, X
// moves it across (takes it, or puts it back) and Y uses or equips it. View toggles the journal; Start is the pause menu.
const UIN = { el: null, key: '', layer: null, dir: null, rep: 0, mem: new Map() };
const shown = (el) => !!el && !el.classList.contains('hide') && el.getClientRects().length > 0;
function uiLayer() {
  if (INV.open && shown($('ctx'))) return $('ctx');
  for (const id of ['setPanel', 'ctlPanel']) if (shown($(id))) return $(id);
  if (mapOpen) return $('map');
  if (INV.open) return $('inv');
  if (G.paused && shown($('pause'))) return $('pause');
  if (G.mode === 'create' && shown($('creator'))) return $('creator');
  if (G.mode === 'menu' && shown($('menu'))) return $('menu');
  return null;
}
const uiItems = (root) => [...root.querySelectorAll('button, select, input, .it')].filter((x) => !x.disabled && x.getClientRects().length && !x.closest('.hide') && getComputedStyle(x).visibility !== 'hidden');
const uiKey = (x) => (x.classList.contains('it') ? 'it:' + x.dataset.id + (x.dataset.ref ? ':r' : '') : x.id ? '#' + x.id : (x.closest('[data-k]')?.dataset.k || '') + ':' + (x.dataset.v || x.dataset.d || x.textContent.trim()));
function uiSet(x) {
  if (UIN.el === x) return;
  UIN.el?.classList.remove('padFocus');
  UIN.el = x; UIN.key = x ? uiKey(x) : '';
  if (!x) { G.invPad?.hideTip(); return; }
  x.classList.add('padFocus'); x.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  if (x.classList.contains('it')) G.invPad?.tip(x); else G.invPad?.hideTip();
}
function uiMove(items, cur, dx, dy) {
  const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bs = 1e9;
  for (const x of items) {
    if (x === cur) continue;
    const q = x.getBoundingClientRect(), vx = q.left + q.width / 2 - cx, vy = q.top + q.height / 2 - cy, along = vx * dx + vy * dy;
    if (along <= 4) continue;
    const sc = along + Math.abs(vx * dy - vy * dx) * 2.5; if (sc < bs) { bs = sc; best = x; }
  }
  return best;
}
function uiNudge(x, d) {   // a select steps through its options, a slider by its step
  if (x.tagName === 'SELECT') {
    const n = x.options.length;
    x.selectedIndex = (x.selectedIndex + d + n) % n;
    x.dispatchEvent(new Event('input', { bubbles: true }));
    x.dispatchEvent(new Event('change', { bubbles: true }));
  } else {
    const st = +x.step || 1;
    x.value = String(Math.min(+x.max, Math.max(+x.min, +x.value + d * st)));
    x.dispatchEvent(new Event('input', { bubbles: true }));
  }
  sfx.ui();
}
function uiBack() {
  if (INV.open && G.invPad?.moving()) { G.invPad.moveCancel(); return; }
  if (INV.open && shown($('ctx'))) { G.invPad.hideCtx(); return; }
  for (const id of ['setPanel', 'ctlPanel']) if (shown($(id))) { panel(id, false); return; }
  if (mapOpen) { toggleMap(false); return; }
  if (INV.open) { closeInv(false); journalBar(); return; }
  if (G.paused) { pause(false, false); return; }
  if (G.mode === 'create') $('cBack').click();
}
function padUI(dt, e, h, out) {
  const layer = uiLayer();
  if (!layer) { if (UIN.el) uiSet(null); UIN.layer = null; return false; }
  if (!G.pad) { if (UIN.el) uiSet(null); return true; }   // the ring only once the controller is in use
  const items = uiItems(layer);
  // keep the ring on the same thing when the menu redraws, else on the nearest, else the first
  // (each menu remembers where the ring was, so backing out of Settings lands on Settings again)
  let fresh = false;
  if (UIN.layer !== layer || !UIN.el || !UIN.el.isConnected || !items.includes(UIN.el)) {
    if (UIN.layer && UIN.layer !== layer && UIN.el) UIN.mem.set(UIN.layer, UIN.key);
    const key = UIN.layer === layer ? UIN.key : UIN.mem.get(layer);
    const same = key && items.find((x) => uiKey(x) === key);
    const first = (layer.id === 'creator' && $('cGo')) || items[0] || null;
    fresh = !UIN.el && !!(same || first);
    UIN.el?.classList.remove('padFocus'); UIN.el = null; UIN.layer = layer; uiSet(same || first);
  }
  const x = UIN.el;
  // direction: the d-pad, or the left stick with a repeat while held
  let dir = e(BTN.UP) ? [0, -1] : e(BTN.DOWN) ? [0, 1] : e(BTN.LEFT) ? [-1, 0] : e(BTN.RIGHT) ? [1, 0] : null;
  const sx = out.mx, sy = -out.my, held = Math.abs(sx) > 0.55 || Math.abs(sy) > 0.55 ? (Math.abs(sx) > Math.abs(sy) ? [Math.sign(sx), 0] : [0, Math.sign(sy)]) : h(BTN.UP) ? [0, -1] : h(BTN.DOWN) ? [0, 1] : h(BTN.LEFT) ? [-1, 0] : h(BTN.RIGHT) ? [1, 0] : null;
  if (!dir && held) {
    if (!UIN.dir || UIN.dir[0] !== held[0] || UIN.dir[1] !== held[1]) { UIN.dir = held; UIN.rep = 0.38; if (!(h(BTN.UP) || h(BTN.DOWN) || h(BTN.LEFT) || h(BTN.RIGHT))) dir = held; }
    else if ((UIN.rep -= dt) <= 0) { UIN.rep = 0.11; dir = held; }
  } else if (!held) UIN.dir = null;
  // an item picked up with Move: the stick steps it, A sets it down, Y turns it, B puts it back (the ring waits meanwhile)
  if (layer.id === 'inv' && G.invPad.moving()) {
    UIN.el?.classList.remove('padFocus'); G.invPad.hideTip();
    if (dir) G.invPad.moveStep(dir[0], dir[1]);
    if (e(BTN.A)) G.invPad.movePlace();
    if (e(BTN.Y)) G.invPad.moveTurn();
    if (e(BTN.B)) G.invPad.moveCancel();
    if (e(BTN.START) || e(BTN.VIEW)) { closeInv(false); journalBar(); }
    return true;
  }
  // map cursor & waypoint markers on controller: left stick (or D-pad) moves cursor, A places/removes, X removes near, Y clears all
  if (layer.id === 'map' && !$('map').classList.contains('nomap')) {
    UIN.el?.classList.remove('padFocus');
    let mdx = out.mx, mdy = -out.my;
    if (!mdx && !mdy) {
      mdx = (h(BTN.RIGHT) ? 1 : 0) - (h(BTN.LEFT) ? 1 : 0);
      mdy = (h(BTN.DOWN) ? 1 : 0) - (h(BTN.UP) ? 1 : 0);
    }
    if (mdx || mdy) mapCursorMove(mdx * 440 * dt, mdy * 440 * dt);
    if (e(BTN.A)) { mapCursorToggle(); sfx.ui(); }
    if (e(BTN.X)) { if (mapRemoveNear(36)) sfx.ui(); }
    if (e(BTN.Y)) { if (mapClearMarkers()) sfx.ui(); }
    if (e(BTN.B) || e(BTN.START) || e(BTN.VIEW)) toggleMap(false);
    if (e(BTN.LB)) journalStep(-1);
    if (e(BTN.RB)) journalStep(1);
    return true;
  }
  if (fresh) return true;   // the first press after the ring appears only shows it
  if (dir && x) {
    if (dir[0] && (x.tagName === 'SELECT' || x.type === 'range')) uiNudge(x, dir[0]);
    else { const n = uiMove(items, x, dir[0], dir[1]); if (n) { uiSet(n); sfx.ui(); } }
  }
  if (e(BTN.A) && x) {
    if (x.classList.contains('it')) G.invPad.menu(x);
    else if (x.tagName === 'SELECT') uiNudge(x, 1);
    else if (x.tagName === 'INPUT' && x.type !== 'range') x.focus();
    else if (x.tagName === 'BUTTON') x.click();
  }
  if (x && x.classList.contains('it')) { if (e(BTN.X)) G.invPad.quick(x); if (e(BTN.Y)) G.invPad.use(x); }
  if (e(BTN.B)) uiBack();
  if (e(BTN.START)) {
    if (shown($('setPanel')) || shown($('ctlPanel'))) { panel('setPanel', false); panel('ctlPanel', false); }
    else if (INV.open) { closeInv(false); journalBar(); }
    else if (mapOpen) toggleMap(false);
    else if (G.paused) pause(false, false);
    else if (G.mode === 'play' && !P.dead) pause(true);
  }
  if (e(BTN.VIEW) && G.mode === 'play') {
    if (shown($('setPanel')) || shown($('ctlPanel'))) { panel('setPanel', false); panel('ctlPanel', false); }
    else if (INV.open) { closeInv(false); journalBar(); }
    else if (mapOpen) toggleMap(false);
    else if (G.paused) { pause(false, false); if (!P.dead) journal(lastTab); }
  }
  if (layer.id === 'creator') {
    if (e(BTN.LB)) { setCreatorTab('body'); sfx.ui(); }
    if (e(BTN.RB)) { setCreatorTab('face'); sfx.ui(); }
  }
  if ((INV.open || mapOpen) && !shown($('ctx'))) { if (e(BTN.LB)) journalStep(-1); if (e(BTN.RB)) journalStep(1); }
  return true;
}
function gatherInput(dt) {
  const I = G.input; const pad = pollPad(dt);
  let mx = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0), my = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  if (G.paused || mapOpen) { mx = my = 0; }
  const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
  if (pad && (pad.mx || pad.my)) { mx = pad.mx; my = pad.my; }
  if (G.touch && !G.paused && !INV.open && !mapOpen && (TOUCH.mx || TOUCH.my)) { mx = TOUCH.mx; my = TOUCH.my; }
  I.move.x = mx; I.move.y = my;
  I.held.sprint = (keys.has('ShiftLeft') || keys.has('ShiftRight') || (pad && pad.sprint) || (G.touch && TOUCH.sprint)) && !INV.open;
  I.held.block = (mouseBtn.has(2) || (pad && pad.block) || (G.touch && TOUCH.block)) && !INV.open;
  I.held.fire = (mouseBtn.has(0) || (pad && pad.fire) || (G.touch && TOUCH.fire)) && !INV.open;
  const ak = 320 * dt; if (keys.has('ArrowLeft')) I.lookX -= ak; if (keys.has('ArrowRight')) I.lookX += ak; if (keys.has('ArrowUp')) I.lookY -= ak * 0.6; if (keys.has('ArrowDown')) I.lookY += ak * 0.6;
  if (pad && !INV.open) { I.lookX += pad.lx * 900 * dt; I.lookY += pad.ly * 600 * dt; if (pad.lx || pad.ly || pad.mx || pad.my) $('clickHint').classList.add('hide'); }
  if (G.touch && !INV.open && !mapOpen && !G.paused) {
    I.lookX += TOUCH.lookX; I.lookY += TOUCH.lookY;
  }
  TOUCH.lookX = 0; TOUCH.lookY = 0;
}

// ---------------- key hints follow the device last used ----------------
function hintTexts() {
  syncTouchMode();
  const pad = G.pad, tch = G.touch;
  const mp = document.querySelector('#map > p'); if (mp) mp.textContent = pad ? 'Left stick: move cursor \u00b7 A: place/remove marker \u00b7 X: remove \u00b7 Y: clear all \u00b7 B: close' : tch ? 'Tap map to place or remove a marker \u00b7 Tap \u2715 to close' : 'Click map to place or remove a marker \u00b7 Right-click to clear \u00b7 M or Esc to close';
  for (const k of document.querySelectorAll('#jtabs .jk')) { k.textContent = pad ? k.dataset.pad : k.dataset.kb; k.classList.toggle('hide', tch && !pad); }
  const ih = $('invHint'); if (ih) ih.textContent = pad ? 'D-pad or stick to pick an item. A: its actions. X: take it or put it back. Y: use or equip. LB/RB: journal tabs. B closes.' : tch ? 'Tap an item for actions (Use, Equip, Take, Move, Drop). Drag to rearrange. Tap \u2715 above to close.' : ih.dataset.kb || ih.textContent;
  const ch = document.querySelector('#creator .chint'); if (ch) ch.textContent = pad ? 'Right stick: turn character \u00b7 LB/RB: Body / Face \u00b7 D-pad / left stick: choose \u00b7 A: select \u00b7 B: back' : tch ? 'Drag or use turn buttons to rotate. The same seed always makes the same world.' : 'Drag to turn. The same seed always makes the same world.';
  if (pad || tch) $('clickHint').classList.add('hide');
}
onInputDevice(hintTexts);

// ---------------- menus ----------------
function pause(on, relock = true) {
  if (on && (G.mode !== 'play' || P.dead)) return;
  G.paused = on; $('pause').classList.toggle('hide', !on);
  setAudioPaused(on);
  if (on) { saveGame(); if (document.pointerLockElement) { G.quietUnlock = true; document.exitPointerLock(); } }
  else { panel('ctlPanel', false); panel('setPanel', false); if (relock) lockPointer(); }
}
$('pRes').onclick = () => pause(false);
$('pQuit').onclick = () => { saveGame(); toMenu(); };
const panel = (id, on) => $(id).classList.toggle('hide', !on);
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => { panel('ctlPanel', false); panel('setPanel', false); };
for (const id of ['ctlPanel', 'setPanel']) $(id).addEventListener('click', (e) => { if (e.target === $(id)) panel(id, false); });
$('bCtl').onclick = $('pCtl').onclick = () => panel('ctlPanel', true);
$('bSet').onclick = $('pSet').onclick = () => { fillSettings(); panel('setPanel', true); };
function fillSettings() {
  const s = G.settings;
  $('sRes').value = String(s.scale ?? 1);
  $('sDyn').value = String(s.dyn ?? 0);
  $('sShadow').value = String(s.shadows ?? 1);
  $('sAA').value = String(s.aa ?? 1);
  $('sGrass').value = String(s.grass ?? 1);
  $('sAtmos').value = s.atmos || 'ashen';
  $('sWeather').value = String(s.weather ?? 1);
  $('sClouds').value = String(s.clouds ?? 1);
  $('sSens').value = s.sens;
  $('sInv').value = s.inv;
  $('sVol').value = s.vol;
  $('sTouch').value = s.touch ?? 'auto';
}
for (const id of ['sRes', 'sDyn', 'sShadow', 'sAA', 'sGrass', 'sAtmos', 'sWeather', 'sClouds', 'sSens', 'sInv', 'sVol', 'sTouch']) $(id).addEventListener('input', () => {
  const s = G.settings;
  s.scale = +$('sRes').value;
  s.dyn = +$('sDyn').value;
  s.shadows = +$('sShadow').value;
  s.aa = +$('sAA').value;
  s.grass = +$('sGrass').value;
  s.atmos = $('sAtmos').value || 'ashen';
  s.weather = +$('sWeather').value;
  s.clouds = +$('sClouds').value;
  s.sens = +$('sSens').value;
  s.inv = +$('sInv').value;
  s.vol = +$('sVol').value;
  s.touch = $('sTouch').value;
  applySettings(); store.set(SET, s);
});
let lastGfxKey = '', lastGrass = null, lastTouchPref = null;
function applySettings(force = false) {
  const s = G.settings;
  setVolume(s.vol);
  const gfxKey = `${s.scale ?? 1}|${s.dyn ?? 0}|${s.shadows ?? 1}|${s.aa ?? 1}`;
  if (force || gfxKey !== lastGfxKey) { lastGfxKey = gfxKey; resize(); }
  const gr = s.grass ?? 1;
  if (force || gr !== lastGrass) { lastGrass = gr; grassRange(gr); }
  const tp = s.touch ?? 'auto';
  if (force || tp !== lastTouchPref) { lastTouchPref = tp; hintTexts(); }
}
function toggleMap(relock = true) {
  if (!mapOpen) { const has = hasMap(); $('map').classList.toggle('nomap', !has); if (has) drawMap(true); mapOpen = true; $('map').classList.remove('hide'); if (document.pointerLockElement) { G.quietUnlock = true; document.exitPointerLock(); } }
  else { mapOpen = false; $('map').classList.add('hide'); if (relock) lockPointer(); }
  journalBar();
}
G.openMap = () => { if (INV.open) closeInv(false); if (!mapOpen) toggleMap(false); else { drawMap(false); journalBar(); } };
function mapCvPos(ev) {
  const cv = $('mapCv'), r = cv.getBoundingClientRect();
  return [(ev.clientX - r.left) * cv.width / (r.width || 1), (ev.clientY - r.top) * cv.height / (r.height || 1)];
}
$('mapCv').addEventListener('pointermove', (e) => {
  if (!mapOpen || $('map').classList.contains('nomap')) return;
  const [cx, cy] = mapCvPos(e);
  mapCursorSet(cx, cy);
});
$('mapCv').addEventListener('click', (e) => {
  e.stopPropagation();
  if (!mapOpen || $('map').classList.contains('nomap')) return;
  const [cx, cy] = mapCvPos(e);
  mapCursorSet(cx, cy);
  mapCursorToggle();
  sfx.ui();
});
$('mapCv').addEventListener('contextmenu', (e) => {
  e.preventDefault(); e.stopPropagation();
  if (!mapOpen || $('map').classList.contains('nomap')) return;
  const [cx, cy] = mapCvPos(e);
  mapCursorSet(cx, cy);
  if (mapRemoveNear(32)) sfx.ui();
});
$('map').addEventListener('click', (e) => { if (e.target.closest('#jtabs') || e.target === $('mapCv') || e.target === $('mapClear')) return; toggleMap(true); });
$('mapClear')?.addEventListener('click', (e) => { e.stopPropagation(); if (mapClearMarkers()) sfx.ui(); });
// ---------------- the journal: tabs over the inventory and the map (more can be added) ----------------
// Tab/I or M on the keyboard, View on a controller; Q/E or LB/RB move between tabs; the bar shows while any tab is open.
// It opens on whichever tab was last open (kept between sessions); M still opens straight on the map.
const JTABS = ['inv', 'map'];
const jTab = () => (INV.open ? 'inv' : mapOpen ? 'map' : null);
let lastTab = (() => { try { const t = localStorage.getItem('blightwick.jtab'); return JTABS.includes(t) ? t : 'inv'; } catch (e) { return 'inv'; } })();
function journal(tab) {
  if (P.dead) return;
  const cur = jTab(); if (cur === tab) return;
  if (cur === 'inv') closeInv(false); else if (cur === 'map') toggleMap(false);
  if (tab === 'inv') openInv(); else if (tab === 'map') toggleMap(false);
  journalBar();
  sfx.ui();
}
function journalStep(d) { const cur = jTab(); if (!cur) return; journal(JTABS[(JTABS.indexOf(cur) + d + JTABS.length) % JTABS.length]); }
let lastJBar = null;
function journalBar() {
  const cur = jTab(), bar = $('jtabs');
  lastJBar = cur;
  bar.classList.toggle('hide', !cur);
  if (cur && cur !== lastTab) { lastTab = cur; try { localStorage.setItem('blightwick.jtab', cur); } catch (e) { /* private mode */ } }
  if (cur) for (const b of bar.querySelectorAll('button[data-tab]')) b.classList.toggle('on', b.dataset.tab === cur);
}
for (const b of $('jtabs').querySelectorAll('button[data-tab]')) b.onclick = (e) => { e.stopPropagation(); journal(b.dataset.tab); };
$('jClose').onclick = (e) => { e.stopPropagation(); escape(); };
function hasMap() { if (G.bossMapRead || G.mineMapRead || (G.notePins && G.notePins.length)) return true; for (const k in P.eq) { const it = P.eq[k]; if (it?.cargo?.items.some((i) => ITEMS[i.t]?.cat === 'map')) return true; } return false; }

// ---------------- save / load ----------------
// The world itself is remade from the seed; a save keeps only what the player changed, grouped by 64 m chunk:
// felled trees, opened containers, picked-up placed loot. Plus dropped items, fires, slain wardens and the explored map.
function worldDeltas() {
  const D = {}, at = (k) => D[k] || (D[k] = {});
  for (const c of W.containers) if (c.items) { W.loot[c.id] = c.items; W.lootAt[c.id] = ckeyXZ(c.x, c.z); }
  for (const [id, items] of Object.entries(W.loot)) (at(W.lootAt[id] ?? 0).loot || (at(W.lootAt[id] ?? 0).loot = {}))[id] = items;
  for (const s of W.plan.sites) if (s.state === 'built') noteTaken(s);
  for (const id of W.taken) { const k = W.takenAt[id] ?? 0; (at(k).taken || (at(k).taken = [])).push(id); }
  for (const id of G.felled) { const k = +String(id).split(':')[0]; (at(k).felled || (at(k).felled = [])).push(id); }
  return D;
}
function applyDeltas(D) {
  W.loot = {}; W.lootAt = {}; W.taken = new Set(); W.takenAt = {}; const felled = [];
  for (const [k, d] of Object.entries(D || {})) {
    for (const [id, items] of Object.entries(d.loot || {})) { W.loot[id] = items; W.lootAt[id] = +k; }
    for (const id of d.taken || []) { W.taken.add(id); W.takenAt[id] = +k; }
    for (const id of d.felled || []) felled.push(id);
  }
  G.felled = felled; W.felled = new Set(felled);
}
function saveGame() {
  if (G.mode !== 'play' || P.dead) return;
  const corpses = G.corpses.filter((c) => c.player && !c.boss).map((c) => ({ x: c.x, y: c.y, z: c.z, items: c.cont.items, eq: c.eq, look: c.look }));
  const bossCorpses = G.corpses.filter((c) => c.boss && c.cont?.items?.length).map((c) => ({ x: c.x, y: c.y, z: c.z, items: c.cont.items, name: c.name, id: c.id }));
  saveMonsterLoot();
  const dropped = W.ground.filter((g) => g.item && !g.gid && !g.own).map((g) => ({ x: g.x, y: g.y, z: g.z, ry: g.ry, item: g.item }));
  const ok = store.set(SAVE, { v: 2, seed: W.seed, pos: [P.pos.x, P.pos.z, P.y], yaw: P.yaw, hp: P.hp, regen: P.regen, bleed: P.bleed, fever: P.fever, sick: P.sick || 0, eq: P.eq, hot: P.hot, day: G.dayTime, t: G.t, look: P.look, corpses, bossCorpses, uid: maxId(),
    deltas: worldDeltas(), dropped, fires: saveFires(), minedVeins: [...(G.minedVeins || [])], castles: [...G.deadCastles], doors: [...G.unlockedDoors], bossMapRead: !!G.bossMapRead, mineMapRead: !!G.mineMapRead, explored: [...W.explored], markers: G.markers || [], notePins: G.notePins || [], lootedStashes: [...(G.lootedStashes || [])] });
  if (!ok) msg('Could not save progress (storage full)', '#d9963f');
}
G.saveGame = saveGame;
// boss hoards and remains are regenerated from the seed by monsters.js; keep what is left in them per world
function saveMonsterLoot() {
  const loot = {};
  for (const c of G.corpses) {
    if (c.monster && (c.persist || c.t >= 1e12) && c.cont) {
      const key = c.id || c.name;
      if (key) loot[key] = c.cont.items;
    }
  }
  if (Object.keys(loot).length) saveMonsterLootMap(loot, true);
}
function restoreMonsterLoot() {
  const saved = getMonsterLootMap();
  if (!saved || typeof saved !== 'object') return;
  migrateItems(saved);
  let id = maxId();
  const reid = (it) => { if (!it) return; it.id = id++; if (it.cargo?.items) it.cargo.items.forEach(reid); };
  for (const c of G.corpses) {
    if (!c.monster || !c.cont || c._lootRestored) continue;
    const items = (c.id && Array.isArray(saved[c.id])) ? saved[c.id] : saved[c.name];
    if (!Array.isArray(items)) continue;
    c._lootRestored = true;
    c.cont.items = items.map((it) => JSON.parse(JSON.stringify(it)));
    c.cont.items.forEach(reid);
  }
  setUid(id);
}
G.restoreMonsterLoot = restoreMonsterLoot;
function maxId() {
  let m = 0;
  const walk = (it) => {
    if (!it) return;
    if (Number.isFinite(it.id)) m = Math.max(m, it.id);
    if (it.cargo?.items) it.cargo.items.forEach(walk);
  };
  for (const k in P.eq) walk(P.eq[k]);
  for (const c of G.corpses) if (c.cont?.items) c.cont.items.forEach(walk);
  for (const g of W.ground) if (g?.item) walk(g.item);
  for (const c of W.containers) if (c?.items) c.items.forEach(walk);
  for (const list of Object.values(W.loot || {})) if (Array.isArray(list)) list.forEach(walk);
  return m + 1;
}
function loadGame(s) {
  migrateItems(s);   // things since renamed (an old ragged cloak is a travelling cloak now)
  setUid(s.uid || 1);
  if (s.look) setLook(s.look);
  for (const k in P.eq) P.eq[k] = s.eq[k] || null;
  syncEquipStats(true);
  P.hot = s.hot || [null, null, null, null, null];
  G.dayTime = s.day ?? 8;
  G.deadCastles = new Set(s.castles || []); G.bossDead = !!(W.castle && G.deadCastles.has(W.castle.id));
  G.unlockedDoors = new Set(s.doors || []);
  G.bossMapRead = !!s.bossMapRead;
  G.mineMapRead = !!s.mineMapRead;
  W.explored = new Set(s.explored || []);
  G.markers = Array.isArray(s.markers) ? s.markers.map((m, i) => ({ ...m, id: m.id || 'mk' + (i + 1), x: +m.x || 0, z: +m.z || 0, col: m.col || '#f0c659' })) : [];
  G.notePins = Array.isArray(s.notePins) ? s.notePins.map((p) => ({ ...p, x: +p.x || 0, z: +p.z || 0 })) : [];
  G.lootedStashes = new Set(s.lootedStashes || []);
  if (G.bossMapRead) G.revealDragonLair?.();
  if (G.mineMapRead) G.revealMineDungeon?.();
  else G.syncMineLairs?.();
  syncCompassMarkers();
  applyDeltas(s.deltas);
  for (const g of W.ground.filter((q) => !q.gid && !q.own && q.item)) { const i = W.ground.indexOf(g); if (i >= 0) W.ground.splice(i, 1); if (g.mesh) scene.remove(g.mesh); }
  for (const d of s.dropped || []) W.ground.push({ x: d.x, y: d.y, z: d.z, ry: d.ry || 0, item: d.item, mesh: null });
  let [x, z] = s.pos, sy = s.pos[2]; if (W.bailey && x > W.bailey.x0 && x < W.bailey.x1 && z > W.bailey.z0 && z < W.bailey.z1 + 1 && !G.bossDead) { x = W.bailey.gx; z = W.bailey.gateZ + 4; sy = undefined; }
  spawnPlayer(Number.isFinite(sy) ? [x, z, sy] : [x, z]); P.regen = s.regen || 0;
  P.hp = clamp(Number.isFinite(s.hp) ? s.hp : P.maxHp, 1, P.maxHp);
  P.bleed = s.bleed || 0; P.fever = s.fever || 0; P.sick = s.sick || 0; P.yaw = s.yaw || 0; CAM.yaw = P.yaw + Math.PI;
  for (const c of s.corpses || []) addPlayerCorpse(c.x, c.y, c.z, c.items, c.eq, c.look);
  for (const c of s.bossCorpses || []) if (c.items?.length) addBossCorpse(c.x, c.y, c.z, c.items, c.name, c.id);
  if (s.felled && !s.deltas) restoreFelled(s.felled);
  else restoreFelled(G.felled);
  restoreFires(s.fires);
  restoreMinedVeins(s.minedVeins);
  dressPlayer(); refresh();   // (anything that changed size since it was packed is moved to a free place)
}

// ---------------- death, corpses, boss ----------------
let deathT = -1, deathPos = null, deathEq = null, deathInBoss = false;
function cancelDeath() { deathT = -1; deathPos = null; deathEq = null; deathInBoss = false; }
function addPlayerCorpse(x, y, z, items, eq, look) {
  const L = normalizeLook(look || P.look), r = new Rig(lookScale(L), L, null, { cape: !!eq?.cloak }); dressPlayer(r, eq || {});
  r.apply(deathPose(1, locomotion({ phase: 0, speed: 0 }, r.base), false, r.out)); r.place(x, y, z, Math.random() * 6, y, false);
  capeSettle(r, y);   // the cape lies where the body fell
  const cont = { w: 8, h: 10, items: [] }; for (const it of items) { it.x = 0; it.y = 0; it.rot = false; if (!addTo(cont, it)) { cont.h += 4; addTo(cont, it); } }
  G.corpses.push({ x, y, z, cont, name: 'Your remains', rig: r, t: G.t, player: true, eq, look: L });
}
function addBossCorpse(x, y, z, items, name, id) {
  const L = normalizeLook({ sex: 'm', build: 'stout', hair: 'crop', beard: 'none' });
  const eq = { body: { t: 'brigandine' }, legs: { t: 'mailchausses' }, feet: { t: 'boots' }, head: { t: 'greathelm' } };
  const r = new Rig(1.38, L, null, { cape: false });
  dressPlayer(r, eq);
  r.apply(deathPose(1, locomotion({ phase: 0, speed: 0 }, r.base), false, r.out));
  r.place(x, y, z, Math.random() * 6, y, false);
  const cont = { w: 8, h: 8, items: [] };
  for (const it of items) { it.x = 0; it.y = 0; it.rot = false; if (!addTo(cont, it)) { cont.h += 4; addTo(cont, it); } }
  G.corpses.push({ x, y, z, cont, name: name || 'Ser Aldric', rig: r, t: G.t, persist: true, boss: true, id: id || null });
}
function finishDeathRespawn() {
  const at = deathPos || { x: P.pos.x, y: P.y, z: P.pos.z }, eqLook = deathEq || {}, inBoss = deathInBoss;
  cancelDeath();
  const items = dumpAll();
  if (items.length) addPlayerCorpse(at.x, at.y, at.z, items, eqLook);
  const pCorpses = G.corpses.filter((c) => c.player && !c.boss);
  if (pCorpses.length > 3) {
    const old = pCorpses[0];
    old.rig?.dispose?.();
    const idx = G.corpses.indexOf(old);
    if (idx >= 0) G.corpses.splice(idx, 1);
  }
  hideBig();
  if (inBoss) resetBoss();
  clearBossBars();
  sfx.bossMusic(false);
  if (INV.open) closeInv(false);
  if (mapOpen) toggleMap(false);
  journalBar();
  saveMonsterLoot();
  clearZombies(); clearAnimals(); modsDo('clear'); clearProjectiles();
  startKit(); spawnPlayer(W.respawnNear(at.x, at.z));
  resetHud();
  spawnAround(true); populate(true); modsDo('populate', true); restoreMonsterLoot();
  saveGame();
  msg('You wake on the road, with nothing.', '#d8d0bc');
}
G.onPlayerDeath = () => {
  if (deathT >= 0) return;
  if (INV.open) closeInv(false);
  if (mapOpen) toggleMap(false);
  if (G.paused) pause(false, false);
  journalBar();
  showDeathBanner(1500);
  deathEq = {}; for (const k in P.eq) deathEq[k] = P.eq[k] ? { t: P.eq[k].t } : null;
  deathPos = { x: P.pos.x, y: P.y, z: P.pos.z };
  deathInBoss = !!P.inBoss;
  deathT = 6.5;
};
G.enterFog = () => { if (G.bossDead || P.inBoss || !W.bailey) return; P.state = 'fog'; P.stT = 0; P.pos.x = W.bailey.gx; P.pos.z = W.bailey.gateZ + 1.0; P.lock = null; sfx.whoosh(1); };
G.onFogPassed = () => { P.inBoss = true; wakeBoss(); hideBig(); };
G.onBossDead = (b) => {
  G.bossDead = true; if (W.castle) G.deadCastles.add(W.castle.id); releaseBossBar(b); sfx.bossMusic(false); sfx.victory();
  G.clearBossMarker?.({ castleId: W.castle?.id, name: W.castle?.name, x: b.pos.x, z: b.pos.z });
  showVictoryBanner(b.name || 'Ser Aldric', 1100);
  const cont = { w: 8, h: 8, items: [] };
  for (const [t, o] of [['wardblade', { cond: 70 }], ['brigandine', { cond: 65 }], ['heater', { cond: 80 }], ['herbs', { q: 3 }], ['bandage', { q: 4 }]]) addTo(cont, mkItem(t, o));
  G.corpses.push({ x: b.pos.x, y: b.y, z: b.pos.z, cont, name: (b.name || 'Ser Aldric').split(',')[0], rig: b.rig, t: G.t, persist: true, boss: true, id: 'castle_warden:' + (W.castle?.id || '0') });
  if (W.fogGate) { W.fogGate.mesh.visible = false; W.fogGate.col.on = false; } P.inBoss = false;
  saveGame();
};
G.interact = interact;
G.useHot = useHot;
// every castle has its warden; the nearest built castle is the one that matters (stream.js picks it)
G.deadCastles = new Set();
G.unlockedDoors = new Set();
G.bossMapRead = false;
G.mineMapRead = false;
G.notePins = [];
G.lootedStashes = new Set();
G.onDoorUnlocked = () => { saveGame(); };
G.readBossMap = () => {
  const res = G.revealDragonLair?.() || {};
  saveGame();
  if (!res.dragonSlain && !res.spiderSlain) msg("The King's War-Map marks Vaskhar's lair and the Silk Wood!", '#f0c659');
  else if (res.dragonSlain && !res.spiderSlain) msg("Vaskhar lies slain — his lair and the Silk Wood are marked on your map!", '#f0c659');
  else if (!res.dragonSlain && res.spiderSlain) msg("The Brood-Mother lies slain — Vaskhar's lair and the Silk Wood are marked on your map!", '#f0c659');
  else msg("Both Vaskhar and the Brood-Mother lie slain — their lairs remain marked on your map.", '#c8b89a');
  if (INV.open) closeInv(false);
  if (!mapOpen) toggleMap(false);
  else drawMap(true);
};
G.readMineMap = () => {
  const m = G.revealMineDungeon?.();
  saveGame();
  if (m?.slain) msg(`The Ossuary Sovereign lies slain — ${m.name} remains marked on your map.`, '#c8b89a');
  else msg(m ? `The King's Second Map marks the mountain delve: ${m.name}!` : "The King's Second Map marks the Mountain Mineshafts!", '#d9a6ff');
  if (INV.open) closeInv(false);
  if (!mapOpen) toggleMap(false);
  else drawMap(true);
};
function wardenFor(c) {
  if (G.boss && !G.boss.dead) { G.boss.rig.dispose(); G.boss = null; }
  G.bossDead = !!(c && G.deadCastles.has(c.id));
  if (!c) return;
  c.fogGate.mesh.visible = !G.bossDead; c.fogGate.col.on = !G.bossDead;
  if (!G.bossDead && G.mode === 'play') makeBoss();
}
G.onCastle = (c) => { if (G.mode === 'play' && !P.inBoss) wardenFor(c); };
G.camShake = (a) => { CAM.shake = Math.max(CAM.shake, a); };
// set by player.js: lighting acts at once, even from the inventory, where the game loop is paused

// ---------------- modes ----------------
let menuA = 0;
let introTimers = [];
function clearIntroTimers() { for (const id of introTimers) clearTimeout(id); introTimers.length = 0; }
function toMenu() {
  cancelDeath();
  clearIntroTimers();
  G.mode = 'menu';
  G.paused = false;
  G.noise.length = 0;
  if (mapOpen) toggleMap(false);
  if (INV.open) closeInv(false);
  journalBar();
  $('pause').classList.add('hide');
  panel('setPanel', false);
  panel('ctlPanel', false);
  $('clickHint').classList.add('hide');
  $('menu').classList.remove('hide');
  $('hud').classList.add('hide');
  if (document.pointerLockElement) { G.quietUnlock = true; document.exitPointerLock(); }
  G.hurtFlash = 0; postU().uRed.value = 0; postU().uDesat.value = 0; G.hitStop = 0;
  hideBig();
  clearBossBars();
  sfx.bossMusic(false);
  setAudioPaused(true);
  resetLife();
  resetWeather();
  resetTouchState();
  P.torchLit = false;
  syncEquipStats(true);
  if (P.rig) P.rig.root.visible = false;
  $('bCont').disabled = !store.get(SAVE);
}
function startGame(cont) {
  cancelDeath();
  clearIntroTimers();
  initAudio();
  const s = cont ? store.get(SAVE) : null;
  G.paused = false;
  $('pause').classList.add('hide');
  panel('setPanel', false);
  panel('ctlPanel', false);
  if (mapOpen) toggleMap(false);
  if (INV.open) closeInv(false);
  G.noise.length = 0;
  G.hurtFlash = 0; postU().uRed.value = 0; postU().uDesat.value = 0; G.hitStop = 0;
  hideBig();
  clearBossBars();
  resetTouchState();
  clearProjectiles();
  clearZombies(); clearAnimals(); modsDo('clear');
  for (const c of G.corpses) c.rig?.dispose?.();
  G.corpses = [];
  if (G.boss) { G.boss.rig?.dispose?.(); G.boss = null; }
  G.bossDead = false;
  clearCamp();
  clearMining();
  clearWaterCd();
  resetLife();
  resetWeather();
  if (s) {
    loadGame(s);
  } else {
    clearSlainData();
    G.deadCastles.clear();
    resetWorldSession();
    for (const sp of W.spawns) sp.next = 0;
    for (const b of W.inter) if (b.kind === 'berry') { b.ready = true; b.regrow = 0; }
    G.dayTime = 7.5; G.markers = []; G.notePins = []; G.lootedStashes = new Set(); G.unlockedDoors = new Set(); G.bossMapRead = false; G.mineMapRead = false;
    syncCompassMarkers();
    startKit();
    spawnPlayer();
  }
  resetHud();
  G.mode = 'play';
  setAudioPaused(false);
  wardenFor(W.castle);
  $('menu').classList.add('hide');
  $('creator').classList.add('hide');
  $('hud').classList.remove('hide');
  P.rig.root.visible = true;
  journalBar();
  spawnAround(true); populate(true); modsDo('populate', true); restoreMonsterLoot(); lockPointer(); G.hudDirty = true;
  if (!s) {
    if (P.look.name) introTimers.push(setTimeout(() => { if (G.mode === 'play') msg(P.look.name + ' wakes on the road.', '#d8d0bc'); }, 600));
    introTimers.push(setTimeout(() => { if (G.mode === 'play') msg(`${keyText('inv')} opens your gear. Search houses with ${keyText('interact')}. Keep to the shadows.`, '#d8d0bc'); }, 1700));
  }
  saveGame();
}
$('bNew').onclick = () => openCreator('life');
let worldArm = 0;
$('bWorld').onclick = () => {
  if (store.get(SAVE) && Date.now() - worldArm > 3500) { worldArm = Date.now(); $('bWorld').textContent = 'Abandon this world?'; setTimeout(() => { $('bWorld').textContent = 'New World'; }, 3500); return; }
  openCreator('world');
};

// ---------------- character creator ----------------
const HAIR_NAMES = {
  short: 'Short', crop: 'Cropped', pixie: 'Pixie', undercut: 'Undercut', slickback: 'Swept back',
  pageboy: "Knight's page", shaggy: 'Shaggy', bob: 'Bobbed', curly: 'Curled', wild: 'Unkempt',
  long: 'Long', flowing: 'Flowing', halfup: 'Half-up', ponytail: 'Tied back', highponytail: 'High ponytail',
  topknot: 'Topknot', bun: 'Bound up', twinbuns: 'Twin buns', braid: 'Braided', twinbraids: 'Twin braids',
  sidebraid: 'Side braid', crownedbraid: 'Crown braid', vikingbraid: 'Warrior braid', dreadlocks: 'Locs',
  tonsure: 'Tonsure', bald: 'Shaven',
};
const BEARD_NAMES = {
  none: 'Clean-shaven', stubble: 'Stubble', moustache: 'Moustache', vandyke: 'Van Dyke', goatee: 'Goatee',
  muttonchops: 'Mutton chops', short: 'Short beard', full: 'Full beard', forked: 'Forked beard',
  braided: 'Braided beard', long: 'Long beard',
};
const FACE_SPEC = [
  ['jawW', 'Jaw width'], ['chinL', 'Chin length'], ['chinZ', 'Chin depth'],
  ['noseL', 'Nose length'], ['noseW', 'Nose width'], ['browH', 'Brow height'],
  ['eyeS', 'Eye size'], ['eyeX', 'Eye spacing'], ['cheek', 'Cheek fullness'],
  ['mouthW', 'Mouth width'], ['lipF', 'Lip fullness'],
];
let cr = null, faceRaf = 0;
const hex = (c) => '#' + c.map((v) => Math.round(Math.min(1, v) * 255).toString(16).padStart(2, '0')).join('');
function buildFaceUI() {
  const box = $('cFaceList'); if (box.children.length) return;
  for (const [k, label] of FACE_SPEC) {
    const row = document.createElement('div'); row.className = 'frow';
    row.innerHTML = `<label for="f_${k}">${label}</label><input id="f_${k}" data-fk="${k}" type="range" min="-1" max="1" step="0.05" value="0"><span>0</span>`;
    box.append(row);
  }
  box.addEventListener('input', (e) => {
    const inp = e.target; if (!cr || !inp.dataset.fk) return;
    const v = +inp.value;
    cr.look.face[inp.dataset.fk] = v;
    inp.nextElementSibling.textContent = v > 0 ? '+' + Math.round(v * 100) : String(Math.round(v * 100));
    store.set(LKEY, cr.look);
    if (!faceRaf) faceRaf = requestAnimationFrame(() => { faceRaf = 0; if (cr) setLook(cr.look); });
  });
}
function syncAutoRot() {
  const b = $('cAutoRot'); if (!b || !cr) return;
  b.classList.toggle('on', !!cr.autoRotate);
  b.setAttribute('aria-pressed', cr.autoRotate ? 'true' : 'false');
}
function setCreatorTab(tab) {
  if (!cr) return;
  cr.tab = tab;
  $('cBodyPane').classList.toggle('hide', tab !== 'body');
  $('cFacePane').classList.toggle('hide', tab !== 'face');
  for (const b of $('cTabs').querySelectorAll('button[data-ctab]')) b.classList.toggle('on', b.dataset.ctab === tab);
  if (tab === 'face') { cr.yaw = cr.cam; cr.autoRotate = false; syncAutoRot(); }
}
$('cTabs').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || !cr) return;
  if (b.id === 'cAutoRot') { cr.autoRotate = !cr.autoRotate; syncAutoRot(); sfx.ui(); return; }
  if (b.dataset.ctab) { setCreatorTab(b.dataset.ctab); sfx.ui(); }
});
$('cFaceReset').onclick = () => { if (!cr) return; cr.look.face = { ...DEFAULT_FACE }; lookChanged(); sfx.ui(); };
function openCreator(mode) {
  cancelDeath();
  clearIntroTimers();
  if (faceRaf) { cancelAnimationFrame(faceRaf); faceRaf = 0; }
  buildFaceUI();
  cr = { mode, look: normalizeLook(store.get(LKEY) || P.look), yaw: 0.5, drag: false, dragId: null, tab: 'body', zoom: 0, autoRotate: true };
  const sp = W.playerSpawns[0]; cr.spot = { x: sp[0], z: sp[1], y: groundH(sp[0], sp[1]) };
  // stand where the camera can see: try directions until nothing is in the way
  cr.cam = 0; for (let a = 0; a < 6.28; a += 0.4) { const cx = cr.spot.x + Math.sin(a) * 3, cz = cr.spot.z + Math.cos(a) * 3; if (Math.abs(groundH(cx, cz) - cr.spot.y) < 1.2 && losClear(cr.spot.x, cr.spot.y + 1.3, cr.spot.z, cx, cr.spot.y + 1.4, cz)) { cr.cam = a; break; } }
  cr.yaw = cr.cam + 0.45;
  for (const k in P.eq) P.eq[k] = null; startKit(); setLook(cr.look);
  G.mode = 'create'; $('menu').classList.add('hide'); $('creator').classList.remove('hide');
  $('cSeedRow').classList.toggle('hide', mode !== 'world'); $('cSeed').value = '';
  $('cTitle').textContent = mode === 'world' ? 'A new world, a new soul' : 'Who walks the march?';
  setCreatorTab('body');
  syncAutoRot();
  fillCreator();
}
function closeCreator() {
  if (faceRaf) { cancelAnimationFrame(faceRaf); faceRaf = 0; }
  cr = null;
  $('creator').classList.add('hide');
  toMenu();
}
function fillCreator() {
  if (!cr) return;
  const L = cr.look;
  for (const g of document.querySelectorAll('#creator .seg')) for (const b of g.children) b.classList.toggle('on', String(L[g.dataset.k] ?? (g.dataset.k === 'age' ? 'young' : '')) === b.dataset.v);
  for (const g of document.querySelectorAll('#creator .sw')) { const pal = g.dataset.k === 'skin' ? SKINS : HAIRC; if (g.children.length !== pal.length) { g.innerHTML = ''; pal.forEach((c, i) => { const b = document.createElement('button'); b.style.background = hex(c); b.dataset.v = i; b.setAttribute('aria-label', (g.dataset.k === 'skin' ? 'Skin tone ' : 'Hair colour ') + (i + 1)); g.append(b); }); } for (const b of g.children) b.classList.toggle('on', +b.dataset.v === L[g.dataset.k]); }
  document.querySelector('#creator .cyc[data-k=hair] span').textContent = HAIR_NAMES[L.hair] || L.hair;
  document.querySelector('#creator .cyc[data-k=beard] span').textContent = BEARD_NAMES[L.beard] || L.beard;
  $('cBeardRow').classList.toggle('hide', L.sex === 'f');
  $('cHeight').value = L.height; if (document.activeElement !== $('cName')) $('cName').value = L.name || '';
  for (const inp of $('cFaceList').querySelectorAll('input[data-fk]')) {
    const v = L.face?.[inp.dataset.fk] ?? 0;
    inp.value = v; inp.nextElementSibling.textContent = v > 0 ? '+' + Math.round(v * 100) : String(Math.round(v * 100));
  }
}
function lookChanged(rebuild = true) { if (!cr) return; store.set(LKEY, cr.look); if (rebuild) setLook(cr.look); fillCreator(); }
$('creator').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || !cr) return;
  const g = b.parentElement, k = g.dataset.k, L = cr.look;
  if (g.classList.contains('seg')) { L[k] = b.dataset.v; if (k === 'sex') { L.hair = L.sex === 'f' ? 'long' : 'short'; L.beard = L.sex === 'f' ? 'none' : L.beard; } lookChanged(); sfx.ui(); }
  else if (g.classList.contains('sw')) { L[k] = +b.dataset.v; lookChanged(); sfx.ui(); }
  else if (g.classList.contains('cyc')) { const list = k === 'hair' ? HAIRS : BEARDS, i = list.indexOf(L[k]); L[k] = list[(i + +b.dataset.d + list.length) % list.length]; lookChanged(); sfx.ui(); }
});
$('cHeight').addEventListener('input', () => { if (!cr) return; cr.look.height = +$('cHeight').value; P.rig.root.scale.setScalar(lookScale(cr.look)); P.rig.scale = lookScale(cr.look); store.set(LKEY, cr.look); });
$('cHeight').addEventListener('change', () => { if (!cr) return; lookChanged(); });
$('cName').addEventListener('input', () => { if (!cr) return; cr.look.name = $('cName').value.trim().slice(0, 18); store.set(LKEY, cr.look); P.look.name = cr.look.name; });
$('cRand').onclick = () => {
  if (!cr) return;
  const r = Math.random, f = r() < 0.5, pick = (a) => a[Math.floor(r() * a.length)];
  const face = {}; for (const [k] of FACE_SPEC) face[k] = +((r() - 0.5) * 0.9).toFixed(2);
  const fHairs = ['long', 'flowing', 'halfup', 'braid', 'twinbraids', 'sidebraid', 'crownedbraid', 'bun', 'twinbuns', 'ponytail', 'highponytail', 'bob', 'curly', 'shaggy', 'pixie', 'wild', 'dreadlocks', 'pageboy', 'short', 'crop', 'undercut', 'slickback'];
  Object.assign(cr.look, { sex: f ? 'f' : 'm', build: pick(['slim', 'average', 'average', 'stout']), height: +(0.93 + r() * 0.14).toFixed(2), skin: Math.floor(r() * SKINS.length), hairCol: Math.floor(r() * HAIRC.length), hair: f ? pick(fHairs) : pick(HAIRS), beard: f ? 'none' : pick(BEARDS), age: r() < 0.2 ? 'old' : 'young', face });
  lookChanged(); sfx.ui();
};
$('cBack').onclick = closeCreator;
$('cGo').onclick = () => {
  if (!cr) return;
  if (faceRaf) { cancelAnimationFrame(faceRaf); faceRaf = 0; }
  store.set(LKEY, cr.look); store.del(SAVE); $('creator').classList.add('hide');
  if (cr.mode === 'life') { setLook(cr.look); cr = null; startGame(false); return; }
  clearSlainData();
  const typed = $('cSeed').value.trim();
  const seed = typed ? (/^\d+$/.test(typed) ? Number(typed) >>> 0 : [...typed].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7)) : (Math.random() * 4294967295) >>> 0;
  store.set(WKEY, seed); store.set(AKEY, 1); cr = null; G.ready = false; G.mode = 'menu'; $('menu').classList.remove('hide'); $('load').textContent = 'Forging a new world\u2026'; setTimeout(() => location.reload(), 30);
};
$('bCont').onclick = () => startGame(true);
addEventListener('beforeunload', () => saveGame());
setInterval(() => saveGame(), 20000);

// ---------------- loop ----------------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const fT0 = performance.now();
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (G.hitStop > 0) { G.hitStop -= dt; dt *= 0.12; }
  gatherInput(dt);
  const mist = clamp(1 - Math.abs(G.dayTime - 6.5) / 2.5, 0, 1) * 0.75 + 0.12 + 0.1 * Math.sin(G.t / 230);
  G.mist = clamp(mist, 0, 1);
  if (G.mode === 'play' && !G.menuOpen()) {
    G.t += dt; G.dayTime = (G.dayTime + dt * G.daySpeed) % 24;
    let pt = performance.now(); const PR = G.prof;
    const mark = (k) => { const n = performance.now(); PR[k] = (PR[k] || 0) + n - pt; pt = n; };
    updatePlayer(dt); mark('player'); updateZombies(dt); updateAnimals(dt); modsDo('update', dt); updateRanged(dt); updateCamp(dt);
    for (let i = G.noise.length - 1; i >= 0; i--) if (G.t - G.noise[i].t > 0.3) G.noise.splice(i, 1);
    mark('zombies'); updateCamera(dt); mark('camera'); updateWorld(dt); updateLife(dt); updateGround(dt); updateFx(dt); mark('world'); updateHud(dt); updateNums(dt); mark('hud'); updateAudio(dt); mark('audio');
    if (P.dead && deathT >= 0) {
      deathT -= dt;
      if (deathT <= 0) finishDeathRespawn();
    }
  } else if (G.mode === 'menu') {
    G.t += dt; menuA += dt * 0.03;
    const mf = G.menuFocus || [0, 6, 0];
    camera.position.set(mf[0] + Math.sin(menuA) * 120, mf[1] + 40, mf[2] + Math.cos(menuA) * 120); camera.lookAt(mf[0], mf[1] + 6, mf[2]);
    G.dayTime = 17.25; updateWorld(dt); updateLife(dt);
  } else if (G.mode === 'create' && cr) {
    G.t += dt; G.dayTime = 10.5; updateWorld(dt); updateLife(dt);
    if (cr.spin) cr.yaw += cr.spin * dt * 2.2;
    else if (Math.abs(PAD.rx) > 0.01) {
      cr.yaw += PAD.rx * dt * 2.6;
      if (cr.autoRotate) { cr.autoRotate = false; syncAutoRot(); }
    }
    else if (!cr.drag && cr.autoRotate) cr.yaw += dt * 0.22;
    cr.zoom = damp(cr.zoom || 0, cr.tab === 'face' ? 1 : 0, 8, dt);
    const s = cr.spot; previewTick(dt, s.x, s.y, s.z, cr.yaw);
    const a = cr.cam, wide = innerWidth > 700, h = lookScale(cr.look), z = cr.zoom;
    const side = wide ? (0.62 * (1 - z) + 0.18 * z) : 0;
    const dist = (wide ? 2.9 : 3.4) * (1 - z) + 0.88 * z;
    const camY = (1.25 * (1 - z) + 1.71 * z) * h;
    const lookY = ((wide ? 0.98 : 0.75) * (1 - z) + 1.70 * z) * h;
    const rx = Math.cos(a), rz = -Math.sin(a);
    camera.position.set(s.x + Math.sin(a) * dist + rx * side, s.y + camY, s.z + Math.cos(a) * dist + rz * side);
    camera.lookAt(s.x + rx * side, s.y + lookY, s.z + rz * side);
  } else if (G.mode === 'play') { updateHud(0); updateNums(0); }
  let rt = performance.now();
  G.light = updateSky(G.dayTime, G.mist); updateAtmos(dt, G.light); updateStars(G.dayTime, G.light.night, G.mist, MATS.skyU.uSun.value); U.uTime.value = G.t; updateLights();
  flushShadows();
  cullNear(camera, SHADOW_R);
  render();
  G.prof.render = (G.prof.render || 0) + performance.now() - rt; G.prof.frames = (G.prof.frames || 0) + 1;
  G.prof.calls = (G.prof.calls || 0) + renderer.info.render.calls; G.prof.tris = (G.prof.tris || 0) + renderer.info.render.triangles;
  if (G.showPerf) pfCpu += performance.now() - fT0;
  if (jTab() !== lastJBar) journalBar();
  updateTouchUI(P, G.menuOpen());
  perfOverlay(now);
  G.input.pressed.clear(); G.input.lookX = 0; G.input.lookY = 0;
}

// ---------------- performance overlay (F3) ----------------
let pfT = 0, pfN = 0, pfAcc = 0, pfLast = 0, pfCpu = 0;
addEventListener('keydown', (e) => {
  if (e.code === 'F3' && !e.repeat && e.target?.tagName !== 'INPUT' && e.target?.tagName !== 'TEXTAREA') {
    e.preventDefault();
    G.showPerf = !G.showPerf;
    $('perf').classList.toggle('hide', !G.showPerf);
    pfT = 0; pfN = 0; pfAcc = 0; pfLast = 0; pfCpu = 0;
  }
});
function perfOverlay(now) {
  if (!G.showPerf) { pfT = 0; pfN = 0; pfAcc = 0; pfLast = 0; pfCpu = 0; return; }
  if (!pfLast) { pfLast = now; pfT = now; pfN = 0; pfAcc = 0; pfCpu = 0; return; }
  pfN++; pfAcc += now - pfLast; pfLast = now;
  if (now - pfT < 500 || pfAcc <= 0) return;
  const ms = pfAcc / pfN, info = renderer.info.render;
  const gm = gpuMs();
  $('perf').textContent = `${(1000 / ms).toFixed(0)} fps \u00b7 ${ms.toFixed(1)} ms \u00b7 cpu ${(pfCpu / pfN).toFixed(1)} \u00b7 gpu ${gm < 0 ? 'n/a' : gm.toFixed(1)} \u00b7 res ${Math.round(renderScale() * 100)}% \u00b7 ${info.calls} draws \u00b7 ${(info.triangles / 1000).toFixed(0)}k tris \u00b7 ${G.zombies.length} dead\n${G.gpuSoft ? 'SOFTWARE RENDERING (no graphics card in use): ' : ''}${G.gpu}`;
  pfT = now; pfN = 0; pfAcc = 0; pfCpu = 0;
}

const modsDo = (fn, arg) => { for (const m of G.mods) { try { m[fn]?.(arg); } catch (e) { console.error(m.name, fn, e); } } };
// ---------------- boot ----------------
async function boot() {
  const verEl = $('version'); if (verEl) verEl.textContent = VERSION;
  // frame-rate readout on by default on desktop while tuning performance (F3 toggles it); off on phones to keep HUD clear
  const mobile = isMobileDevice();
  G.showPerf = !mobile; $('perf').classList.toggle('hide', !G.showPerf);
  $('perf').style.whiteSpace = 'pre';
  const s = store.get(SET);
  if (s && s.v >= 3) Object.assign(G.settings, s);
  else {
    if (s) { for (const k of ['sens', 'inv', 'vol', 'atmos']) if (k in s) G.settings[k] = s[k]; }
    if (mobile) Object.assign(G.settings, { scale: 0.75, dyn: 1, shadows: 0, aa: 0, clouds: 0, grass: 1, weather: 1 });
  }
  if (!['ashen', 'moor', 'dusk', 'soot', 'classic'].includes(G.settings.atmos)) G.settings.atmos = 'ashen';
  initTouch({ openBag: () => journal('inv'), openMap: () => journal('map'), openPause: () => pause(true), onResize: resize });
  initRenderer(canvas);
  // which graphics device the browser is drawing with: remote desktops and some laptops fall back to software
  try { const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); G.gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); } catch (e) { G.gpu = 'unknown'; }
  G.gpuSoft = /swiftshader|basic render|llvmpipe|software|warp|microsoft basic/i.test(G.gpu);
  $('load').textContent = 'Painting the world\u2026';
  await Promise.all([
    loadAssets(),
    loadChars(),
    loadTrees(),
    loadStars(),
    loadAnimals().catch((e) => console.error('animals', e)),
    ...G.mods.map((m) => Promise.resolve().then(() => m.load?.()).catch((e) => console.error(m.name, e))),
  ]);
  makeTextures();
  G.light = { night: 0, day: 1 };
  addEventListener('resize', resize);
  let seed = store.get(WKEY); if (typeof seed !== 'number') { seed = (Math.random() * 4294967295) >>> 0; store.set(WKEY, seed); }
  // saves from before the endless world describe a different land: let them go
  store.del(OLDSAVE);
  let sv = store.get(SAVE); if (sv && (sv.seed !== seed || sv.v !== 2)) { store.del(SAVE); sv = null; }
  // what this world remembers has to be known before its places are built
  if (sv) {
    applyDeltas(sv.deltas);
    if (sv.felled && !sv.deltas) { G.felled = sv.felled.slice(); W.felled = new Set(G.felled); }
    G.deadCastles = new Set(sv.castles || []); G.unlockedDoors = new Set(sv.doors || []); G.bossMapRead = !!sv.bossMapRead; G.mineMapRead = !!sv.mineMapRead; W.explored = new Set(sv.explored || []);
  }
  { const lk = store.get(LKEY); if (lk) P.look = normalizeLook(lk); }
  await initWorld((t) => { $('load').textContent = t + '\u2026'; }, seed, sv ? sv.pos : null);
  applySettings(true);
  $('worldInfo').innerHTML = `World <b>${seed}</b>`;
  initLife();
  renderIcons(); initPlayer(); initHud(); initInvUI();
  P.rig.root.visible = true; startKit(); spawnPlayer();
  $('load').textContent = ''; $('bNew').disabled = false; $('bWorld').disabled = false; $('bCont').disabled = !store.get(SAVE);
  P.rig.root.visible = false;
  last = performance.now();
  requestAnimationFrame(frame);
  if (store.get(AKEY)) { store.del(AKEY); startGame(false); }
  G.ready = true;
}
window.__G = G; window.__W = W; G.prof = {};
// browsers start sound only after a gesture; the first click or key wakes it
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { if (G.mode === 'play') initAudio(); }, { capture: true });
// turn the figure in the character creator (tracks clientX delta so touch dragging works on mobile)
canvas.addEventListener('pointerdown', (e) => {
  if (G.mode === 'create' && cr && cr.dragId == null) {
    cr.drag = true; cr.dragId = e.pointerId; cr.lastX = e.clientX;
    canvas.setPointerCapture?.(e.pointerId);
  }
});
const endCreatorDrag = (e) => {
  if (!cr) return;
  if (e && cr.dragId != null && e.pointerId !== cr.dragId) return;
  cr.drag = false; cr.dragId = null;
};
addEventListener('pointerup', endCreatorDrag);
addEventListener('pointercancel', endCreatorDrag);
canvas.addEventListener('lostpointercapture', endCreatorDrag);
addEventListener('pointermove', (e) => {
  if (G.mode === 'create' && cr && cr.drag && (cr.dragId == null || e.pointerId === cr.dragId)) {
    const dx = Number.isFinite(cr.lastX) ? e.clientX - cr.lastX : e.movementX;
    cr.lastX = e.clientX;
    cr.yaw += dx * 0.012;
  }
});
for (const [id, dir] of [['cTurnL', -1], ['cTurnR', 1]]) {
  const b = $(id); if (!b) continue;
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (!cr) return; cr.spin = dir; cr.autoRotate = false; syncAutoRot(); });
  const stop = () => { if (cr) cr.spin = 0; };
  b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop); b.addEventListener('pointerleave', stop);
}
boot().catch((e) => { console.error(e); $('load').textContent = 'Something went wrong: ' + e.message; });
