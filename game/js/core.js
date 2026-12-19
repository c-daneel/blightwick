import * as THREE from './three.module.min.js';
THREE.ColorManagement.enabled = false;
export { THREE };

// Shared game state. Modules hang their objects here so they can call each other at run time.
export const VERSION = 'Alpha 0.2';
export const G = {
  t: 0, dt: 0, mode: 'menu', paused: false,
  dayTime: 8.0,              // hours, 0..24
  daySpeed: 24 / (22 * 60),  // in-game hours per real second (a day lasts 22 minutes)
  settings: { v: 3, scale: 1, dyn: 0, shadows: 1, aa: 1, grass: 1, weather: 1, clouds: 1, atmos: 'ashen', sens: 1, inv: 0, vol: 0.7, touch: 'auto' },
  zombies: [], corpses: [], noise: [], lights: [],
  bossBar: null, onBossMusic: null,
  // creature systems plug in here: { name, load(), update(dt), populate(initial), clear(), targets() }
  mods: [],
  pad: false,                // the last thing touched was a controller (key hints show its buttons)
  touch: false,              // mobile phone / touchscreen controls active
};

// ---------------- active boss bar & boss music registry ----------------
const BOSS_REG = new Map(); // boss -> { music: boolean, prio: number }
function refreshBossBars(keep = null) {
  let best = null, bestPrio = -Infinity, hasMusic = false;
  for (const [b, info] of BOSS_REG) {
    if (!b || b.dead || (b !== keep && b.active === false)) { BOSS_REG.delete(b); continue; }
    if (info.music) hasMusic = true;
    if (b === G.boss || (best !== G.boss && info.prio >= bestPrio)) {
      best = b;
      bestPrio = b === G.boss ? Infinity : info.prio;
    }
  }
  if (G.boss && !G.boss.dead && G.boss.active) {
    best = G.boss;
    if (!BOSS_REG.has(G.boss)) hasMusic = true;
  }
  G.bossBar = best;
  G.onBossMusic?.(hasMusic);
  return best;
}
export function claimBossBar(b, opts = {}) {
  if (!b || b.dead) return;
  const music = typeof opts === 'boolean' ? opts : (opts?.music ?? true);
  const prio = (typeof opts === 'object' && opts !== null && Number.isFinite(opts.prio)) ? opts.prio : 1;
  BOSS_REG.delete(b);
  BOSS_REG.set(b, { music: !!music, prio });
  refreshBossBars(b);
}
export function releaseBossBar(b) {
  if (b) BOSS_REG.delete(b);
  refreshBossBars();
}
export function clearBossBars() {
  BOSS_REG.clear();
  G.bossBar = null;
  G.onBossMusic?.(false);
}
export function syncBossBars() {
  return refreshBossBars();
}

// ---------------- key hints: each action on the keyboard, controller (Dark Souls 3 layout), and touch ----------------
// G.pad says which the player last used; setInputDevice switches it and tells whoever listens (prompts, hotbar, help).
export const BINDS = {
  interact: ['E', 'X', 'the prompt'], jump: ['X', 'A', 'JMP'], roll: ['Space', 'B', 'ROLL'], light: ['Left click', 'RB', 'ATK'], heavy: ['F', 'RT', 'HVY'], skill: ['R', 'LT', 'SKL'],
  block: ['Right click', 'LB', 'BLK'], sprint: ['Shift', 'L3', 'RUN'], crouch: ['C', 'R3', 'CRH'], lock: ['Q', 'R3', 'LCK'], torch: ['T', 'Y', 'LGT'], swap: ['Z', 'Y', 'SWP'],
  inv: ['Tab', 'View', 'BAG'], map: ['M', 'View', 'MAP'], pause: ['Esc', 'Start'], close: ['Esc', 'B'], throw: ['G', null], hot: ['1-5', 'D-pad'],
};
const HOLD = { torch: 1, crouch: 1, sprint: 1 };   // on a pad these are held
export const keyText = (a) => {
  const b = BINDS[a]; if (!b) return a;
  if (G.pad) return b[1] ? (HOLD[a] ? 'hold ' : '') + b[1] : 'the quickbar';
  if (G.touch && b[2]) return b[2];
  return b[0];
};
export function keyHtml(a) {
  const b = BINDS[a]; if (!b) return '';
  if (!G.pad) return `<kbd>${b[0]}</kbd>`;
  const k = b[1]; if (!k) return '';
  const cls = { A: 'pa', B: 'pb', X: 'px', Y: 'py' }[k] || 'pt';
  return `<kbd class="pad ${cls}">${k}</kbd>${HOLD[a] ? '<small class="hold">hold</small>' : ''}`;
}
const devListeners = [];
export const onInputDevice = (fn) => devListeners.push(fn);
export function setInputDevice(pad) {
  if (G.pad === pad) return;
  G.pad = pad; G.hudDirty = true;
  if (typeof document !== 'undefined') document.body.classList.toggle('pad', pad);
  for (const fn of devListeners) { try { fn(pad); } catch (e) { console.error('input device', e); } }
}

export const WORLD = 512;       // half size of the playable square
export const CITY_H = 6.0;      // city plateau height
export const WATER = 0.0;

export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash2(x, z) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, z, o = 4) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < o; i++) { s += a * vnoise(x * f + i * 17.3, z * f - i * 9.1); n += a; f *= 2.03; a *= 0.5; }
  return s / n;
}
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const wrapA = (a) => {
  if (!Number.isFinite(a)) return 0;
  const T = 2 * Math.PI;
  if (a > Math.PI || a < -Math.PI) a = ((a + Math.PI) % T + T) % T - Math.PI;
  return a;
};
export const dampA = (a, b, k, dt) => a + wrapA(b - a) * (1 - Math.exp(-k * dt));
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
// world = R(ry) * local, matching three.js rotation.y
export const rotY = (lx, lz, c, s) => [lx * c + lz * s, -lx * s + lz * c];
export const invRotY = (wx, wz, c, s) => [wx * c - wz * s, wx * s + wz * c];
export const pick = (r, arr) => arr[Math.floor(r() * arr.length) % arr.length];

export function emitNoise(x, z, radius, src, y = null, inCave = null) {
  G.noise.push({ x, z, y: y ?? G.player?.y ?? 0, inCave: inCave ?? !!G.inCave, r: radius, src, t: G.t });
}

let feedEl;
export function msg(text, color) {
  if (typeof document === 'undefined') return;
  feedEl = feedEl || document.getElementById('feed');
  if (!feedEl) return;
  const d = document.createElement('div');
  d.textContent = text;
  if (color) d.style.color = color;
  feedEl.appendChild(d);
  setTimeout(() => d.remove(), 5200);
  while (feedEl.children.length > 6) feedEl.firstChild.remove();
}

// binary mesh blobs ship as base64 text (the artifact host serves no .bin files)
export async function fetchBin(path) {
  const r = await fetch(path.replace(/\.bin(?=\?|$)/, '.b64.txt'));
  if (!r.ok) throw new Error('missing ' + path);
  const s = atob((await r.text()).trim()), n = s.length, u = new Uint8Array(n);
  for (let i = 0; i < n; i++) u[i] = s.charCodeAt(i);
  return u.buffer;
}
