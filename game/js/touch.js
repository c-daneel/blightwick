// Mobile touch controls & Fullscreen management.
// Multi-touch virtual joystick, swipe camera look, combat buttons, and Android/iOS fullscreen helpers.
import { G, clamp, msg, setInputDevice } from './core.js';

const $ = (id) => document.getElementById(id);

export const TOUCH = {
  mx: 0, my: 0,
  lookX: 0, lookY: 0,
  sprint: false, block: false, fire: false,
  stickId: null, lookId: null, lastX: 0, lastY: 0,
  blkId: null, atkId: null,
};

function isIPadOS() {
  const ua = navigator.userAgent || '';
  return /Macintosh|Mac OS X/i.test(ua) && (navigator.maxTouchPoints || 0) > 1;
}

export function isMobileDevice() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (navigator.userAgentData && navigator.userAgentData.mobile === true) return true;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return true;
  if (isIPadOS()) return true;
  if (/Windows|Macintosh|X11|CrOS/i.test(ua)) return false;
  return !!(window.matchMedia?.('(pointer: coarse)').matches && !window.matchMedia?.('(any-pointer: fine)').matches);
}
export const isTouchDevice = isMobileDevice;

export function syncTouchMode() {
  const pref = G.settings?.touch ?? 'auto';
  const on = pref === 'on' ? true : pref === 'off' ? false : (!G.pad && isMobileDevice());
  if (G.touch !== on) {
    G.touch = on;
    G.hudDirty = true;
    document.body.classList.toggle('touch', on);
    if (!on) resetTouchState();
  } else {
    document.body.classList.toggle('touch', on);
  }
}

export function resetTouchState() {
  TOUCH.mx = 0; TOUCH.my = 0;
  TOUCH.lookX = 0; TOUCH.lookY = 0;
  TOUCH.sprint = false; TOUCH.block = false; TOUCH.fire = false;
  TOUCH.stickId = null; TOUCH.lookId = null;
  TOUCH.blkId = null; TOUCH.atkId = null;
  const knob = $('tKnob'); if (knob) knob.style.transform = 'translate(0px,0px)';
  for (const el of document.querySelectorAll('#touchUI .tb.down')) el.classList.remove('down');
  $('tSprint')?.classList.remove('on');
  $('tBlk')?.classList.remove('on');
}

export function isFullscreen() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement || window.matchMedia?.('(display-mode: fullscreen)').matches || window.navigator.standalone);
}

export function syncFullscreenUI() {
  const fs = isFullscreen();
  const label = fs ? 'Exit Fullscreen' : 'Fullscreen';
  for (const id of ['bFs', 'pFs']) { const b = $(id); if (b) b.textContent = label; }
  const sf = $('sFs'); if (sf) sf.textContent = fs ? 'Exit Fullscreen' : 'Enter Fullscreen';
  const tf = $('tFs'); if (tf) tf.classList.toggle('on', fs);
}

let fsNoticeTimer = 0;
function fsFeedback(text, color = '#d9963f') {
  if (G.mode === 'play') {
    msg(text, color);
    return;
  }
  for (const id of ['bFs', 'pFs', 'sFs']) { const b = $(id); if (b) b.title = text; }
  const load = $('load');
  if (load && G.mode === 'menu') {
    clearTimeout(fsNoticeTimer);
    if (load.dataset.fsPrev === undefined) load.dataset.fsPrev = load.textContent;
    load.textContent = text;
    load.style.color = color;
    fsNoticeTimer = setTimeout(() => {
      if (load.textContent === text) {
        load.textContent = load.dataset.fsPrev || '';
        load.style.color = '';
      }
      delete load.dataset.fsPrev;
    }, 4500);
  }
}

export async function toggleFullscreen() {
  const doc = document, el = doc.documentElement;
  if (doc.fullscreenElement || doc.webkitFullscreenElement) {
    try { await (doc.exitFullscreen?.() || doc.webkitExitFullscreen?.()); } catch (e) {}
    syncFullscreenUI();
    return;
  }
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req) {
    try {
      await req.call(el, { navigationUI: 'hide' });
      if (isTouchDevice()) { try { await screen.orientation?.lock?.('landscape'); } catch (e) {} }
      syncFullscreenUI();
      return;
    } catch (e) {}
  }
  const ios = /iPad|iPhone|iPod/i.test(navigator.userAgent || '') || isIPadOS();
  if (ios && !window.navigator.standalone) {
    fsFeedback('On iPhone/iPad: tap Share \u2192 Add to Home Screen for true fullscreen without the URL bar.', '#e8c47a');
  } else {
    fsFeedback('Fullscreen is not available in this browser.', '#d9963f');
  }
  syncFullscreenUI();
}

export function initTouch(cb) {
  const press = (a) => G.input.pressed.add(a);

  // Virtual joystick (left thumb)
  const stick = $('tStick'), knob = $('tKnob');
  let stickCx = 0, stickCy = 0, stickR = 50;
  function updateStick(clientX, clientY) {
    const dx = clientX - stickCx, dy = clientY - stickCy;
    const dist = Math.hypot(dx, dy);
    const cl = Math.min(dist, stickR);
    const nx = dist > 0.001 ? dx / dist : 0, ny = dist > 0.001 ? dy / dist : 0;
    if (knob) knob.style.transform = `translate(${(nx * cl).toFixed(1)}px,${(ny * cl).toFixed(1)}px)`;
    const mag = clamp((dist / stickR - 0.12) / 0.88, 0, 1);
    TOUCH.mx = nx * mag;
    TOUCH.my = -ny * mag;
  }
  if (stick) {
    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (TOUCH.stickId !== null) return;
      TOUCH.stickId = e.pointerId;
      stick.setPointerCapture?.(e.pointerId);
      const r = stick.getBoundingClientRect();
      stickCx = r.left + r.width / 2; stickCy = r.top + r.height / 2; stickR = r.width * 0.42;
      updateStick(e.clientX, e.clientY);
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId !== TOUCH.stickId) return;
      e.preventDefault();
      updateStick(e.clientX, e.clientY);
    });
    const endStick = (e) => {
      if (e.pointerId !== TOUCH.stickId) return;
      TOUCH.stickId = null; TOUCH.mx = 0; TOUCH.my = 0;
      if (knob) knob.style.transform = 'translate(0px,0px)';
    };
    stick.addEventListener('pointerup', endStick);
    stick.addEventListener('pointercancel', endStick);
    stick.addEventListener('lostpointercapture', endStick);
  }

  // Camera drag surface (anywhere outside buttons)
  const look = $('tLook');
  if (look) {
    look.addEventListener('pointerdown', (e) => {
      if (TOUCH.lookId !== null) return;
      e.preventDefault();
      TOUCH.lookId = e.pointerId;
      TOUCH.lastX = e.clientX; TOUCH.lastY = e.clientY;
      look.setPointerCapture?.(e.pointerId);
    });
    look.addEventListener('pointermove', (e) => {
      if (e.pointerId !== TOUCH.lookId) return;
      e.preventDefault();
      const dx = e.clientX - TOUCH.lastX, dy = e.clientY - TOUCH.lastY;
      TOUCH.lastX = e.clientX; TOUCH.lastY = e.clientY;
      TOUCH.lookX += dx * 1.45;
      TOUCH.lookY += dy * 1.35;
    });
    const endLook = (e) => { if (e.pointerId === TOUCH.lookId) TOUCH.lookId = null; };
    look.addEventListener('pointerup', endLook);
    look.addEventListener('pointercancel', endLook);
    look.addEventListener('lostpointercapture', endLook);
  }

  // Tap action helper
  const bindTap = (id, fn) => {
    const b = $(id); if (!b) return;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      b.classList.add('down');
      fn();
    });
    const up = () => b.classList.remove('down');
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
  };

  // Attack (tap = light attack; hold = draw bow when aiming)
  const atk = $('tAtk');
  if (atk) {
    atk.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (TOUCH.atkId !== null) return;
      TOUCH.atkId = e.pointerId; TOUCH.fire = true;
      atk.setPointerCapture?.(e.pointerId);
      atk.classList.add('down');
      press('light');
    });
    const endAtk = (e) => {
      if (e.pointerId !== TOUCH.atkId) return;
      TOUCH.atkId = null; TOUCH.fire = false; atk.classList.remove('down');
    };
    atk.addEventListener('pointerup', endAtk);
    atk.addEventListener('pointercancel', endAtk);
    atk.addEventListener('lostpointercapture', endAtk);
  }

  // Block / Aim (hold button)
  const blk = $('tBlk');
  if (blk) {
    blk.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (TOUCH.blkId !== null) return;
      TOUCH.blkId = e.pointerId; TOUCH.block = true;
      blk.setPointerCapture?.(e.pointerId);
      blk.classList.add('down');
    });
    const endBlk = (e) => {
      if (e.pointerId !== TOUCH.blkId) return;
      TOUCH.blkId = null; TOUCH.block = false; blk.classList.remove('down');
    };
    blk.addEventListener('pointerup', endBlk);
    blk.addEventListener('pointercancel', endBlk);
    blk.addEventListener('lostpointercapture', endBlk);
  }

  bindTap('tHvy', () => press('heavy'));
  bindTap('tSkl', () => press('skill'));
  bindTap('tRoll', () => press('dodge'));
  bindTap('tJump', () => press('jump'));
  bindTap('tLock', () => press('lock'));
  bindTap('tSwap', () => press('swap'));
  bindTap('tCrouch', () => press('crouch'));
  bindTap('tLight', () => press('torch'));
  bindTap('tSprint', () => { TOUCH.sprint = !TOUCH.sprint; });
  bindTap('tBag', () => cb.openBag());
  bindTap('tMap', () => cb.openMap());
  bindTap('tPause', () => cb.openPause());
  bindTap('tFs', () => toggleFullscreen());

  // Make the world interaction prompt directly tappable on touch
  const pr = $('prompt');
  if (pr) {
    pr.addEventListener('pointerdown', (e) => {
      if (!G.touch || pr.classList.contains('hide')) return;
      e.preventDefault(); e.stopPropagation();
      press('interact');
    });
  }

  // Menu & settings fullscreen buttons
  for (const id of ['bFs', 'pFs', 'sFs']) {
    const b = $(id);
    if (b) b.addEventListener('click', (e) => { e.preventDefault(); toggleFullscreen(); });
  }

  // Tapping anywhere on screen exits gamepad mode cleanly (including menus)
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' && G.pad) setInputDevice(false);
  }, { capture: true });

  addEventListener('blur', resetTouchState);
  document.addEventListener('fullscreenchange', () => { syncFullscreenUI(); cb.onResize?.(); });
  document.addEventListener('webkitfullscreenchange', () => { syncFullscreenUI(); cb.onResize?.(); });

  syncTouchMode();
  syncFullscreenUI();
}

export function updateTouchUI(P, menuOpen) {
  const ui = $('touchUI'); if (!ui) return;
  const isMenuOpen = menuOpen ?? !!G.menuOpen?.();
  const show = !!(G.touch && !G.pad && G.mode === 'play' && !isMenuOpen && !P?.dead);
  const hide = !show;
  const wasHidden = ui.classList.contains('hide');
  if (hide !== wasHidden) {
    ui.classList.toggle('hide', hide);
    if (hide) resetTouchState();
  }
  if (hide) return;
  $('tSprint')?.classList.toggle('on', TOUCH.sprint);
  $('tCrouch')?.classList.toggle('on', !!P.crouch);
  $('tLight')?.classList.toggle('on', !!P.torchLit);
  $('tLock')?.classList.toggle('on', !!P.lock);
  $('tBlk')?.classList.toggle('on', !!TOUCH.block);
}
