import { G } from './core.js';
import { camera } from './gfx.js';

let ctx = null, master, nbuf, drone = null, wind, waterG = null, amb = { water: 0, fire: 0, indoor: false }, fireT = 0;
export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = G.settings.vol; master.connect(ctx.destination);
    nbuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = nbuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    ambient();
  } catch (e) { ctx = null; }
}
export function setVolume(v) { if (master) master.gain.value = v; }
const now = () => ctx.currentTime;
function out(pan) {
  const g = ctx.createGain(); g.gain.value = 0;
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(master); }
  else g.connect(master);
  return g;
}
function env(g, t, a, d, v) {
  const pk = Math.max(0.0002, Number.isFinite(v) ? v : 0);
  g.gain.cancelScheduledValues(t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(pk, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + Math.max(0.001, d));
}
function noise(dur, type, f0, f1, q, vol, pan = 0, delay = 0, a = 0.005) {
  if (!ctx) return; const t = now() + delay;
  const s = ctx.createBufferSource(); s.buffer = nbuf; s.loop = true; const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = out(pan); s.connect(f); f.connect(g); env(g, t, a, dur, vol); s.start(t, Math.random()); s.stop(t + dur + a + 0.05);
}
function tone(type, f0, f1, dur, vol, pan = 0, delay = 0, a = 0.005, filt) {
  if (!ctx) return; const t = now() + delay;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
  const g = out(pan); let n = o; if (filt) { const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = filt; f.Q.value = 1.4; o.connect(f); n = f; }
  n.connect(g); env(g, t, a, dur, vol); o.start(t); o.stop(t + dur + a + 0.05); return o;
}
function at(pos, base = 1, range = 40) {
  const dx = pos.x - camera.position.x, dz = pos.z - camera.position.z, d = Math.hypot(dx, dz);
  if (d >= range) return null;
  const e = camera.matrixWorld.elements;
  const pan = (dx * e[0] + dz * e[2]) / (d || 1);
  return { v: base * Math.pow(1 - d / range, 1.6), pan: pan * 0.8 };
}
function voice(pos, f0, f1, dur, vol, form, range = 38, delay = 0) {
  const p = at(pos, vol, range); if (!p || !ctx) return; const t = now() + delay;
  const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(Math.max(10, f0), t); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
  const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 6 + Math.random() * 5; lg.gain.value = f0 * 0.06; lfo.connect(lg); lg.connect(o.frequency);
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = form; f.Q.value = 2.2;
  const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = form * 2.2;
  const g = out(p.pan); o.connect(f); f.connect(f2); f2.connect(g); env(g, t, 0.08, dur, p.v);
  o.start(t); lfo.start(t); o.stop(t + dur + 0.2); lfo.stop(t + dur + 0.2);
}
let audioPaused = false;
function windTarget() { return (0.035 + (G.player?.indoor ? -0.02 : 0.02)) * (0.6 + wxWind * 1.1); }
function ambient() {
  const s = ctx.createBufferSource(); s.buffer = nbuf; s.loop = true; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; f.Q.value = 0.6;
  const g = ctx.createGain(); g.gain.value = (G.mode === 'play' && !G.paused && !audioPaused) ? 0.05 : 0; s.connect(f); f.connect(g); g.connect(master); s.start();
  const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.06; lg.gain.value = 220; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
  wind = g;
  const ws = ctx.createBufferSource(); ws.buffer = nbuf; ws.loop = true; const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 650; wf.Q.value = 0.45;
  const wf2 = ctx.createBiquadFilter(); wf2.type = 'lowpass'; wf2.frequency.value = 2400; waterG = ctx.createGain(); waterG.gain.value = 0;
  ws.connect(wf); wf.connect(wf2); wf2.connect(waterG); waterG.connect(master); ws.start(0, 0.7);
  const wl = ctx.createOscillator(), wlg = ctx.createGain(); wl.frequency.value = 0.31; wlg.gain.value = 160; wl.connect(wlg); wlg.connect(wf.frequency); wl.start();
}
let wxRain = 0, wxWind = 0.4, wxIndoor = false, rainG = null, rainF = null;
export function setAudioPaused(paused) {
  audioPaused = !!paused;
  if (!ctx) return;
  const t = now();
  if (audioPaused) {
    if (wind) wind.gain.setTargetAtTime(0, t, 0.08);
    if (waterG) waterG.gain.setTargetAtTime(0, t, 0.08);
    if (rainG) rainG.gain.setTargetAtTime(0, t, 0.08);
  } else {
    if (wind) wind.gain.setTargetAtTime(windTarget(), t, 0.15);
    if (waterG) waterG.gain.setTargetAtTime(0.1 * amb.water * (amb.indoor ? 0.35 : 1), t, 0.25);
    if (rainG) rainG.gain.setTargetAtTime(wxRain * 0.12 * (wxIndoor ? 0.45 : 1), t, 0.25);
  }
}
export function setAmbience(a) {
  amb = a;
  if (waterG && !audioPaused && G.mode === 'play' && !G.paused) waterG.gain.setTargetAtTime(0.1 * a.water * (a.indoor ? 0.35 : 1), now(), 0.5);
}
let ambT = 5;
export function updateAudio(dt) {
  if (!ctx) return;
  if (audioPaused || G.mode !== 'play' || G.paused) {
    const t = now();
    if (wind) wind.gain.setTargetAtTime(0, t, 0.08);
    if (waterG) waterG.gain.setTargetAtTime(0, t, 0.08);
    if (rainG) rainG.gain.setTargetAtTime(0, t, 0.08);
    return;
  }
  ambT -= dt;
  if (ambT <= 0) {
    ambT = 6 + Math.random() * 14;
    const night = G.light?.night ?? 0;
    if (night > 0.5) { tone('sine', 520, 480, 0.35, 0.03, -0.4); tone('sine', 400, 380, 0.5, 0.03, -0.4, 0.45); }
    else if (!amb.indoor && Math.random() < 0.75) { const f = 2400 + Math.random() * 1600, pan = Math.random() * 1.6 - 0.8; for (let i = 0; i < 2 + Math.floor(Math.random() * 4); i++) tone('sine', f * (i % 2 ? 1.2 : 1), f * (i % 2 ? 0.95 : 1.35), 0.07 + Math.random() * 0.05, 0.018, pan, i * 0.13, 0.01); }
    else if (Math.random() < 0.6) { for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) noise(0.22, 'bandpass', 1300, 900, 4, 0.025, 0.5, i * 0.32, 0.02); }
  }
  if (wind) wind.gain.setTargetAtTime(windTarget(), now(), 0.15);
  // rain: a hiss of many drops, muffled under a roof
  if (wxRain > 0.01 && !rainG) {
    const s = ctx.createBufferSource(); s.buffer = nbuf; s.loop = true; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 0.35;
    const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 6000; rainF = f2; rainG = ctx.createGain(); rainG.gain.value = 0;
    s.connect(f); f.connect(f2); f2.connect(rainG); rainG.connect(master); s.start(0, 1.3);
  }
  if (rainG) { rainG.gain.setTargetAtTime(wxRain * 0.12 * (wxIndoor ? 0.45 : 1), now(), 0.8); rainF.frequency.setTargetAtTime(wxIndoor ? 900 : 6000, now(), 0.5); }
  if (amb.fire > 0) { fireT -= dt; if (fireT <= 0) { fireT = 0.04 + Math.random() * 0.3; noise(0.025 + Math.random() * 0.03, 'highpass', 2600, 1700, 0.7, 0.06 * amb.fire); if (Math.random() < 0.2) noise(0.4, 'lowpass', 400, 200, 0.5, 0.03 * amb.fire); } }
}
export const sfx = {
  weather(rain, w, indoor) { wxRain = rain; wxWind = w; wxIndoor = indoor; },
  // thunder: a crack for a near strike, then a long rolling rumble
  thunder(v = 1) { if (!ctx) return; v = Math.max(0.2, Math.min(1, v)); if (v > 0.7) noise(0.25, 'highpass', 2400, 900, 0.7, 0.12 * v); noise(4.5 + Math.random() * 2, 'lowpass', 220, 45, 0.8, 0.5 * v, 0, 0.05, 0.3); tone('sine', 48, 32, 3.5, 0.18 * v, 0, 0.1, 0.4); },
  step(surf, v) { const j = 0.92 + Math.random() * 0.16; if (surf === 'water') noise(0.18, 'bandpass', 700 * j, 300 * j, 0.8, 0.07 * v); else if (surf === 'stone') { noise(0.05, 'bandpass', 2400 * j, 1600 * j, 1.2, 0.05 * v); tone('sine', 120 * j, 70 * j, 0.05, 0.04 * v); } else noise(0.08, 'lowpass', 900 * j, 400 * j, 0.7, 0.07 * v); },
  whoosh(v) { noise(0.28, 'bandpass', 400, 1400, 1.2, 0.07 * v); },
  swing(v, pitch = 1) { const dur = pitch < 0.8 ? 0.29 : 0.2; noise(dur, 'bandpass', 2000 * pitch, 500 * pitch, pitch < 0.8 ? 1.2 : 1.6, 0.11 * v * (pitch < 0.8 ? 1.25 : 1)); if (pitch < 0.72) tone('sine', 135 * pitch, 58 * pitch, 0.22, 0.08 * v); },
  thud(v) { tone('sine', 110, 45, 0.14, 0.12 * v); noise(0.08, 'lowpass', 500, 200, 0.7, 0.06 * v); },
  flesh(h) { noise(0.13, 'lowpass', 1100, 300, 0.8, h ? 0.24 : 0.17); tone('sine', 140, 55, 0.12, h ? 0.25 : 0.16); },
  clang() { for (const [f, v] of [[540, 0.07], [1290, 0.05], [2170, 0.035], [3300, 0.02]]) tone('triangle', f, f * 0.98, 0.55, v, 0, 0, 0.002); noise(0.06, 'highpass', 3000, 2000, 0.7, 0.08); },
  hurt() { tone('sawtooth', 150, 90, 0.18, 0.08, 0, 0, 0.01, 650); },
  death() { tone('sine', 55, 50, 3.5, 0.3, 0, 0.1, 0.01); tone('sine', 110, 104, 2.8, 0.12, 0, 0.1); tone('sine', 165, 160, 2.2, 0.06, 0, 0.1); noise(1.5, 'lowpass', 200, 60, 0.5, 0.15, 0, 0.1); },
  lock() { tone('sine', 1300, 1100, 0.05, 0.05); },
  pickup() { noise(0.09, 'bandpass', 1800, 1200, 1, 0.06); tone('sine', 700, 900, 0.05, 0.03, 0, 0.05); },
  ui() { noise(0.12, 'bandpass', 3000, 1500, 0.8, 0.035); },
  eat() { for (let i = 0; i < 3; i++) noise(0.07, 'bandpass', 2200, 1400, 1.5, 0.08, 0, 0.3 + i * 0.32); },
  drink() { for (let i = 0; i < 3; i++) tone('sine', 230, 120, 0.12, 0.08, 0, 0.25 + i * 0.3); },
  bandage() { for (let i = 0; i < 5; i++) noise(0.18, 'bandpass', 1500, 2500, 1, 0.04, 0, 0.3 + i * 0.4); },
  torch(on) { if (on) { noise(0.4, 'bandpass', 500, 1800, 0.8, 0.1); } else noise(0.3, 'lowpass', 1200, 200, 0.6, 0.08); },
  cough() { noise(0.12, 'bandpass', 900, 600, 1.2, 0.14); noise(0.14, 'bandpass', 800, 500, 1.2, 0.12, 0, 0.22); },
  slam() { tone('sine', 60, 28, 0.9, 0.4); noise(0.6, 'lowpass', 600, 80, 0.6, 0.3); },
  // idle/alert voices for the living foes (goblins, skeletons, dwarves, imps, demons, ogres, trolls, elite foes)
  foe(pos, cls, alert) {
    const v = alert ? 1.3 : 1, r = Math.random;
    if (cls === 'goblin') { const n = 2 + Math.floor(r() * 3); for (let i = 0; i < n; i++) voice(pos, 360 + r() * 160, 300 + r() * 260, 0.12 + r() * 0.1, 0.07 * v, 1300 + r() * 500, 38, i * 0.13); }
    else if (cls === 'skeleton' || cls === 'archer') { const p = at(pos, 0.12 * v, 30); if (!p) return; for (let i = 0; i < 5 + Math.floor(r() * 5); i++) noise(0.03, 'bandpass', 2600 + r() * 1400, 2000, 6, p.v * (0.6 + r() * 0.4), p.pan, i * (0.05 + r() * 0.05)); }
    else if (cls === 'skelminer') {
      const p = at(pos, 0.13 * v, 34); if (!p) return;
      for (let i = 0; i < 4 + Math.floor(r() * 4); i++) noise(0.03, 'bandpass', 2400 + r() * 1400, 1800, 6, p.v * (0.55 + r() * 0.4), p.pan, i * (0.05 + r() * 0.045));
      for (let i = 0; i < 2; i++) tone('triangle', 1750 + r() * 750, 1250 + r() * 400, 0.085, p.v * (0.45 + r() * 0.2), p.pan, 0.04 + i * (0.14 + r() * 0.09), 0.005, 3600);
    }
    else if (cls === 'miner' || cls === 'blacksmith') {
      voice(pos, 92 + r() * 26, 68 + r() * 18, 0.65 + r() * 0.35, 0.14 * v, 620, 40);
      const p = at(pos, 0.11 * v, 36);
      if (p) {
        noise(0.11 + r() * 0.05, 'bandpass', 950 + r() * 250, 580, 1.8, p.v, p.pan, 0.02);
        noise(0.13 + r() * 0.06, 'bandpass', 820 + r() * 200, 480, 1.6, p.v * 0.85, p.pan, 0.18 + r() * 0.06);
      }
    }
    else if (cls === 'foreman') {
      voice(pos, 56 + r() * 10, 38 + r() * 8, 1.35 + r() * 0.45, 0.28 * v, 310, 85);
      const p = at(pos, 0.15 * v, 70);
      if (p) {
        noise(0.75 + r() * 0.3, 'bandpass', 380 + r() * 90, 170, 3.0, p.v, p.pan, 0.05, 0.1);
        tone('triangle', 220 + r() * 35, 165, 0.55, p.v * 0.5, p.pan, 0.06, 0.05, 480);
      }
    }
    else if (cls === 'marshal') {
      voice(pos, 72 + r() * 12, 54 + r() * 8, 1.3 + r() * 0.4, 0.26 * v, 420, 80);
      const p = at(pos, 0.15 * v, 75);
      if (p) {
        noise(0.65 + r() * 0.25, 'bandpass', 540 + r() * 120, 290, 5.2, p.v * 0.9, p.pan, 0.05, 0.09);
        tone('triangle', 260 + r() * 30, 220, 0.65, p.v * 0.55, p.pan, 0.04, 0.05, 760);
        tone('sine', 520 + r() * 60, 440, 0.5, p.v * 0.3, p.pan, 0.07, 0.04, 1200);
      }
    }
    else if (cls === 'cryptreaver' || cls === 'barrowlord') {
      const p = at(pos, 0.14 * v, 42); if (!p) return;
      for (let i = 0; i < 4 + Math.floor(r() * 4); i++) noise(0.035, 'bandpass', 2200 + r() * 1100, 1500, 5.5, p.v * (0.55 + r() * 0.35), p.pan, i * (0.055 + r() * 0.045));
      noise(0.75 + r() * 0.35, 'bandpass', 1450 + r() * 350, 780, 6.5, p.v * 0.75, p.pan, 0.08, 0.12);
      voice(pos, 170 + r() * 35, 115 + r() * 20, 0.75, 0.08 * v, 980, 42);
    }
    else if (cls === 'dreadknight' || cls === 'plagueknight' || cls === 'castellan' || cls === 'jailer') {
      voice(pos, 68 + r() * 14, 52 + r() * 10, 0.95 + r() * 0.4, 0.16 * v, 340, 55);
      const p = at(pos, 0.09 * v, 42);
      if (p) {
        noise(0.55 + r() * 0.25, 'bandpass', 480 + r() * 120, 260, 4.5, p.v, p.pan, 0.06, 0.08);
        tone('triangle', 310 + r() * 40, 270, 0.45, p.v * 0.45, p.pan, 0.05, 0.04, 620);
      }
    }
    else if (cls === 'berserker') {
      voice(pos, 108 + r() * 20, 72 + r() * 12, 0.75 + r() * 0.35, 0.22 * v, 520, 65);
      const p = at(pos, 0.14 * v, 55);
      if (p) noise(0.5 + r() * 0.2, 'bandpass', 620 + r() * 140, 290, 2.2, p.v, p.pan, 0.04, 0.06);
    }
    else if (cls === 'ashfiend') {
      voice(pos, 290 + r() * 90, 175 + r() * 55, 0.45 + r() * 0.2, 0.15 * v, 1450, 58);
      const p = at(pos, 0.14 * v, 50);
      if (p) noise(0.42 + r() * 0.22, 'bandpass', 3200 + r() * 900, 1300, 3.2, p.v, p.pan, 0.02, 0.02);
    }
    else if (cls === 'dwarf') voice(pos, 120 + r() * 20, 95, 0.35 + r() * 0.3, 0.12 * v, 650);
    else if (cls === 'imp') voice(pos, 750 + r() * 200, 1100 + r() * 300, 0.25, 0.08 * v, 2200, 45);
    else if (cls === 'demon') voice(pos, 62, 44, 1.6, 0.28 * v, 380, 90);
    else voice(pos, 78 + r() * 12, 58, 1.1 + r() * 0.5, 0.22 * v, 430, 70); // ogre, troll
  },
  groan(pos, alert) { const f = 70 + Math.random() * 45; voice(pos, f, f * 0.85, 0.8 + Math.random() * 0.7, alert ? 0.16 : 0.1, 520 + Math.random() * 300); },
  zalert(pos) { voice(pos, 230, 140, 0.75, 0.24, 1100, 50); },
  zattack(pos, boss) { voice(pos, boss ? 85 : 160, boss ? 60 : 110, boss ? 0.9 : 0.45, boss ? 0.3 : 0.17, boss ? 420 : 850); },
  zdie(pos) { voice(pos, 110, 40, 0.9, 0.18, 500); },
  bossRoar() { if (!ctx) return; voice(camera.position, 90, 50, 2.0, 0.35, 380, 100); },
  caw(pos) { const p = at(pos, 0.1, 110); if (!p) return; const n = 1 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) { tone('sawtooth', 640 + Math.random() * 60, 470, 0.2, p.v, p.pan, i * 0.34, 0.012, 1250); noise(0.18, 'bandpass', 1500, 1100, 2, p.v * 0.5, p.pan, i * 0.34); } },
  bellAt(v) { for (const [m, a] of [[1, 0.09], [2, 0.05], [2.4, 0.04], [3, 0.03], [4.2, 0.02]]) tone('sine', 174 * m, 174 * m * 0.998, 5, a * v, 0.15, 0, 0.004); },
  animalKinds: ['cow', 'pig', 'sheep', 'chicken', 'horse', 'deer', 'boar', 'wolf', 'rabbit', 'bear', 'lion', 'elk', 'fox', 'goat', 'badger'],
  quack(pos) { const p = at(pos, 0.1, 80); if (!p) return; for (let i = 0; i < 3; i++) { tone('sawtooth', 520 + Math.random() * 40, 380, 0.13, p.v * 0.7, p.pan, i * 0.2, 0.01, 1100); noise(0.1, 'bandpass', 900, 700, 3, p.v * 0.3, p.pan, i * 0.2); } },
  hoot(pos) { const p = at(pos, 0.08, 120); if (!p) return; noise(0.65, 'bandpass', 2600, 2100, 4, p.v * 0.6, p.pan, 0); tone('sine', 2400, 1900, 0.6, p.v * 0.12, p.pan, 0, 0.05, 3000); },
  animal(pos, kind) {
    const S = { cow: [110, 95, 1.4, 0.16, 520], pig: [180, 140, 0.35, 0.12, 900], sheep: [330, 300, 0.7, 0.1, 1300], chicken: [700, 560, 0.12, 0.07, 1800], horse: [380, 240, 0.9, 0.12, 1100], deer: [520, 380, 0.3, 0.08, 1400], boar: [140, 110, 0.4, 0.15, 700], wolf: [430, 560, 1.6, 0.14, 900], rabbit: [1200, 900, 0.08, 0.03, 2400],
      bear: [80, 55, 1.3, 0.22, 420], lion: [420, 220, 0.9, 0.16, 1600], elk: [700, 1500, 1.6, 0.12, 2600],
      fox: [900, 650, 0.25, 0.08, 2000], goat: [420, 380, 0.5, 0.09, 1500], badger: [260, 200, 0.2, 0.06, 900] }[kind];
    if (!S) return; voice(pos, S[0], S[1], S[2], S[3], S[4], 45);
    if (kind === 'chicken') { voice(pos, 620, 700, 0.1, 0.06, 1800, 30); }
  },
  twang() { noise(0.12, 'bandpass', 900, 300, 3, 0.12); tone('triangle', 180, 120, 0.12, 0.08); },
  thunk() { noise(0.06, 'lowpass', 900, 300, 1, 0.14); tone('sine', 220, 90, 0.08, 0.1); },
  zip(pos) { const p = at(pos, 0.08, 30); if (p) noise(0.14, 'bandpass', 2600, 1200, 2, p.v, p.pan); },
  chop() { tone('sine', 160, 70, 0.1, 0.18); noise(0.09, 'bandpass', 1200, 500, 1, 0.12); },
  timber() { noise(1.2, 'lowpass', 900, 120, 0.8, 0.2, 0, 0.1); tone('sine', 70, 35, 1.2, 0.2, 0, 0.9); noise(0.5, 'lowpass', 500, 80, 0.6, 0.25, 0, 1.0); },
  ignite() { noise(0.6, 'bandpass', 400, 2400, 0.8, 0.12); },
  sizzle() { noise(1.8, 'highpass', 3500, 2500, 0.6, 0.06); },
  victory() { for (const [f, d] of [[220, 0], [277, 0.1], [330, 0.2], [440, 0.35]]) tone('triangle', f, f, 3, 0.06, 0, d, 0.2); },
  bossMusic(on) {
    if (!ctx) return;
    if (on && !drone) {
      const t = now();
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.connect(master); g.gain.linearRampToValueAtTime(0.11, t + 3);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600; f.connect(g);
      const oscs = [55, 55.4, 82.4, 110, 130.8].map((fr, i) => { const o = ctx.createOscillator(); o.type = i < 3 ? 'sawtooth' : 'triangle'; o.frequency.value = fr; o.connect(f); o.start(t); return o; });
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.12; lg.gain.value = 300; lfo.connect(lg); lg.connect(f.frequency); lfo.start(t);
      drone = { g, f, lg, oscs: [...oscs, lfo] };
    } else if (!on && drone) {
      const d = drone; drone = null;
      const t = now(), stopAt = t + 2.6;
      d.g.gain.cancelScheduledValues(t);
      d.g.gain.setValueAtTime(d.g.gain.value, t);
      d.g.gain.linearRampToValueAtTime(0, t + 2.5);
      let left = d.oscs.length;
      const done = () => { if (--left <= 0) { try { d.f.disconnect(); d.lg.disconnect(); d.g.disconnect(); } catch (e) {} } };
      for (const o of d.oscs) {
        o.onended = () => { try { o.disconnect(); } catch (e) {} done(); };
        try { o.stop(stopAt); } catch (e) { done(); }
      }
    }
  },
};
