// The land before anyone built on it, for an endless world: biome fields, heights, and the water network.
// Everything here is a pure function of the world seed and the coordinates, so any piece of the world can be
// made in any order and always comes out the same.
import { rng, fbm, vnoise, hash2, clamp, lerp, smooth } from './core.js';

export const REGION = 1024;   // planning unit: water, settlements, roads
// seed offsets, plus the water of the regions near the player (birds and ambient sound read these)
export const T = { seed: 0, ox: 0, oz: 0, sa: 0, sb: 0, rivers: [], lakes: [] };

export function seedTerra(seed) {
  const r = rng(seed >>> 0);
  T.seed = seed >>> 0; T.ox = (r() - 0.5) * 20000; T.oz = (r() - 0.5) * 20000;
  T.sa = Math.floor(r() * 1e6); T.sb = Math.floor(r() * 1e6);
  WR.clear(); WGRID.clear(); WREADY.clear(); EC.clear();
}
// a hash of integer coordinates and a salt, different for every world
export const hs = (i, j, k = 0) => hash2((i * 73 + k * 1013 + T.sa) | 0, (j * 151 + k * 7919 + T.sb) | 0);
export const seedOf = (i, j, k = 0) => Math.floor(hs(i, j, k) * 4294967295) >>> 0;
export const rkey = (i, j) => i + ',' + j;

// ======================= biomes =======================
// Large, slow fields: mountains (ranges a few km across), hills, wetness (lakeland, then marsh) and a woodland bias.
// Every place has a mix of them, so the country changes gently.
const BIO = { mtn: 0, hill: 0, wet: 0, marsh: 0, wood: 0 };
export function biomeAt(x, z, out = BIO) {
  const X = x + T.ox, Z = z + T.oz;
  out.mtn = smooth(0.5, 0.65, fbm(X / 3400 + 31.7, Z / 3400 - 12.3, 3));
  out.hill = smooth(0.42, 0.66, fbm(X / 1500 - 7.1, Z / 1500 + 40.2, 3));
  const w = fbm(X / 2100 + 91.3, Z / 2100 + 17.9, 3) * (1 - out.mtn * 0.9);
  out.wet = smooth(0.52, 0.66, w); out.marsh = smooth(0.64, 0.72, w) * (1 - out.hill * 0.7);
  out.wood = fbm(X / 1100 + 5.5, Z / 1100 - 66.1, 2);
  return out;
}
// the name a place goes by, for settlement styles, wildlife and the map
export function biomeName(x, z) {
  const b = biomeAt(x, z, {});
  if (b.mtn > 0.45) return 'mountain';
  if (b.marsh > 0.5) return 'marsh';
  if (b.wood > 0.6) return 'forest';
  if (b.wet > 0.55) return 'lake';
  if (b.hill > 0.6) return 'moor';
  return 'meadow';
}

// ======================= heights =======================
// ridged noise for mountain crests: sharp ridges, softer valleys, each octave weighted by the one before
function ridged(X, Z) {
  let s = 0, a = 1, f = 1 / 640, w = 1, n = 0;
  for (let i = 0; i < 5; i++) {
    let r = 1 - Math.abs(vnoise(X * f + i * 13.1, Z * f - i * 7.7) * 2 - 1);
    r *= r; r *= w; w = clamp(r * 1.7, 0, 1);
    s += r * a; n += a; a *= 0.5; f *= 2.07;
  }
  return s / n;
}
const MB = { mtn: 0, hill: 0, wet: 0, marsh: 0, wood: 0 };
export function natural(x, z) {
  const b = biomeAt(x, z, MB), X = x + T.ox, Z = z + T.oz;
  const flat = 1 - b.wet * 0.6, amp = lerp(0.6, 1.35, b.hill) * flat;
  let h = 1 + fbm(X / 240, Z / 240, 4) * 24 * amp;
  const rid = 1 - Math.abs(vnoise(X / 150 + 7, Z / 150 - 3) * 2 - 1);
  h += rid * rid * rid * 11 * smooth(0.42, 0.72, fbm(X / 420 + 20, Z / 420, 2)) * amp;
  h += fbm(X / 45, Z / 45, 2) * 2.4;
  if (b.mtn > 0.001) {
    // mountains: ridged crests, and in places the rock breaks into stepped cliffs and ledges
    const m = Math.pow(b.mtn, 1.4), R = ridged(X, Z);
    let hm = (70 + 300 * Math.pow(R, 1.6)) * m;
    // in places the rock breaks into crags: uneven steps whose height and line wander, so they read as ledges, not contours
    const cliff = smooth(0.5, 0.78, vnoise(X / 330 - 4.1, Z / 330 + 9.3)) * smooth(15, 40, hm);
    if (cliff > 0) {
      const st = 11 + vnoise(X / 140 + 2.7, Z / 140 - 6.1) * 16, t = hm / st + (vnoise(X / 90 - 1.3, Z / 90 + 4.4) - 0.5) * 1.4, f = t - Math.floor(t);
      hm = lerp(hm, (Math.floor(t) + smooth(0.35, 0.65, f) - (t - hm / st)) * st, cliff * 0.7);
    }
    h += hm;
  }
  // marshes lie low and level, a hand's breadth above the water
  if (b.marsh > 0.001) h = lerp(h, 1.55 + fbm(X / 70 - 3, Z / 70 + 8, 2) * 2.2, b.marsh);
  return h;
}
// woodland density (trees above about 0.56): small stands on a large woodland bias, thinning on high ground and in marshes
export function forestAt(x, z, h, bio) {
  const X = x + T.ox * 1.7, Z = z - T.oz * 1.3, b = bio || biomeAt(x, z, MB);
  const hh = h ?? natural(x, z);
  let f = fbm(X / 130 + 50, Z / 130 - 20, 3) + (b.wood - 0.53) * 0.8 + smooth(14, 30, hh) * 0.06;
  f -= smooth(105, 150, hh) * 0.45 + b.marsh * 0.22;
  return f;
}

// ======================= water =======================
// Rivers cross region edges at points decided by the edge alone, so both regions agree on them. Water runs
// from the region with the higher drain potential to the lower. Inside a region each crossing runs to a
// junction; a junction that only takes water in (or only sends it out, or is the end of a single river) is a lake.
const pot = (i, j) => fbm(i * 0.43 + 3.3 + T.sa % 97, j * 0.43 - 1.7 + T.sb % 89, 2) + hs(i, j, 5) * 0.2;
// edge kinds: 'v' = the line x = i*R between regions (i-1, j) and (i, j); 'h' = the line z = j*R between (i, j-1) and (i, j)
const EC = new Map();
function edgeRiver(kind, i, j) {
  const k = kind + i + ',' + j; if (EC.has(k)) return EC.get(k);
  let out = null;
  const salt = kind === 'v' ? 11 : 17;
  if (hs(i, j, salt) < 0.36) {
    const t = 0.22 + 0.56 * hs(i, j, salt + 1), x = kind === 'v' ? i * REGION : (i + t) * REGION, z = kind === 'v' ? (j + t) * REGION : j * REGION;
    const b = biomeAt(x, z, {});
    if (b.mtn < 0.3) {
      const [ai, aj, bi, bj] = kind === 'v' ? [i - 1, j, i, j] : [i, j - 1, i, j];
      const dir = pot(ai, aj) > pot(bi, bj) ? 1 : -1; // +1: from (ai,aj) into (bi,bj)
      out = { x, z, w: 8 + hs(i, j, salt + 2) * 7 + b.wet * 5, dir, name: RIVERS[Math.floor(hs(i, j, salt + 3) * RIVERS.length)] };
    }
  }
  EC.set(k, out); return out;
}
const RIVERS = ['Wend', 'Brede', 'Lyme', 'Kell', 'Sorrow', 'Ouse', 'Dray', 'Tamsin', 'Wyre', 'Colne', 'Lethe', 'Glum', 'Isel', 'Teme', 'Frome', 'Leven', 'Ure', 'Nene', 'Calder', 'Lune', 'Swale', 'Hodder', 'Avon', 'Rye', 'Ember', 'Mardle'];
const CREEKS = ['Alder', 'Moss', 'Fern', 'Stony', 'Willow', 'Bramble', 'Ash', 'Sedge', 'Cold', 'Rush', 'Cress', 'Trout', 'Pebble', 'Hazel', 'Otter', 'Wren', 'Brier', 'Mire', 'Shale', 'Hollow'];
const CREEK_SUF = ['Brook', 'Beck', 'Creek', 'Burn'];
const LAKEN = ['Ash', 'Black', 'Cold', 'Crow', 'Dun', 'Elm', 'Grey', 'Hollow', 'Mar', 'Mor', 'Raven', 'Rook', 'Still', 'Thorn', 'Tarn', 'Wyn', 'Sorrow', 'Glum', 'Mire', 'Weeping', 'Long', 'Deep', 'Silver', 'Heron'];
// a meandering course from a to b, 14 m steps, kept inside the region [x0,z0,x1,z1]; n = direction it sets off in
function course(r, a, n, b, box) {
  const pts = [[a[0], a[1]], [a[0] + n[0] * 40, a[1] + n[1] * 40]]; let x = pts[1][0], z = pts[1][1];
  const p1 = r() * 6.28, p2 = r() * 6.28, f1 = 0.1 + r() * 0.06, f2 = 0.33 + r() * 0.12;
  for (let i = 0; i < 400; i++) {
    const dx = b[0] - x, dz = b[1] - z, dist = Math.hypot(dx, dz); if (dist < 20) break;
    const ang = Math.atan2(dz, dx) + (Math.sin(i * f1 + p1) * 0.65 + Math.sin(i * f2 + p2) * 0.3) * Math.min(1, dist / 160);
    x = clamp(x + Math.cos(ang) * 14, box[0] + 14, box[2] - 14); z = clamp(z + Math.sin(ang) * 14, box[1] + 14, box[3] - 14); pts.push([x, z]);
  }
  pts.push([b[0], b[1]]);
  return pts;
}
// winding tributary stream / creek course (8 m steps) from start toward heading/target, flowing downstream from headwater -> mouth
function creekCourse(r, start, dirAng, targetLen, box, target = null) {
  const pts = [[start[0], start[1]]];
  let x = start[0], z = start[1], ang = dirAng;
  const p1 = r() * 6.28, p2 = r() * 6.28, f1 = 0.18 + r() * 0.1, f2 = 0.48 + r() * 0.18;
  const steps = Math.max(8, target ? Math.ceil(targetLen * 1.65 / 8) : Math.round(targetLen / 8));
  const m = target ? 12 : 36;
  let reached = false;
  for (let i = 0; i < steps; i++) {
    if (target) {
      const dx = target[0] - x, dz = target[1] - z, dist = Math.hypot(dx, dz);
      if (dist <= 10) { pts.push([target[0], target[1]]); reached = true; break; }
      ang = Math.atan2(dz, dx) + (Math.sin(i * f1 + p1) * 0.55 + Math.sin(i * f2 + p2) * 0.25) * Math.min(1, dist / 90);
    } else {
      ang += (Math.sin(i * f1 + p1) * 0.22 + Math.sin(i * f2 + p2) * 0.12);
    }
    const nx = x + Math.cos(ang) * 8, nz = z + Math.sin(ang) * 8;
    if (nx < box[0] + m || nx > box[2] - m || nz < box[1] + m || nz > box[3] - m) {
      if (target && Math.hypot(target[0] - x, target[1] - z) <= 24) { pts.push([target[0], target[1]]); reached = true; }
      break;
    }
    x = nx; z = nz; pts.push([x, z]);
  }
  if (target && !reached && Math.hypot(target[0] - x, target[1] - z) <= 18) pts.push([target[0], target[1]]);
  return pts;
}
// smooth polynomial min for organic fusion of lake lobes/channels (zero sharp circle creases)
function smin(a, b, k) {
  if (k <= 0.001) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
// diverse organic lake shapes: ribbon/finger, crescent/oxbow, forked multi-arm, irregular bay mere, or small pond;
// larger lakes can also hold 1-2 wooded islands and all lakes get continuous multi-frequency coastline coves & headlands
function blobLake(r, x, z, rad, name, shape = null) {
  const kind = shape || (rad < 16 ? 'pond' : ['ribbon', 'crescent', 'forked', 'mere', 'mere'][Math.floor(r() * 5)]);
  const circles = [];
  const baseA = r() * 6.283;
  let depthR = rad;
  if (kind === 'pond') {
    const n = 2 + Math.floor(r() * 2);
    circles.push([x, z, rad]);
    for (let k = 0; k < n; k++) {
      const a = baseA + k * (6.283 / n) + (r() - 0.5) * 0.9, d = rad * (0.35 + r() * 0.55), rr = rad * (0.45 + r() * 0.4);
      circles.push([x + Math.cos(a) * d, z + Math.sin(a) * d, rr]);
    }
  } else if (kind === 'ribbon') {
    // long curved finger/valley lake (2.2x-3.5x aspect ratio)
    const span = rad * (1.8 + r() * 1.1), halfW = rad * (0.38 + r() * 0.18), bend = (r() - 0.5) * 0.85;
    depthR = halfW * 1.15;
    const lobes = 5 + Math.floor(r() * 2);
    const ca = Math.cos(baseA), sa = Math.sin(baseA);
    for (let k = 0; k < lobes; k++) {
      const u = (k / (lobes - 1)) * 2 - 1;
      const lx = u * span, lz = (1 - u * u) * span * bend * 0.45 + Math.sin(u * 2.4 + r() * 0.4) * halfW * 0.35;
      const rr = halfW * (0.68 + (1 - Math.abs(u) * 0.45) * 0.52 + r() * 0.22);
      circles.push([x + lx * ca - lz * sa, z + lx * sa + lz * ca, rr]);
    }
  } else if (kind === 'crescent') {
    // curved oxbow / horseshoe lake wrapping around a wooded headland
    const arcR = rad * (0.85 + r() * 0.45), sweep = 1.9 + r() * 1.35, tubeR = rad * (0.34 + r() * 0.16);
    depthR = tubeR * 1.2;
    const lobes = 5 + Math.floor(r() * 2);
    for (let k = 0; k < lobes; k++) {
      const u = k / (lobes - 1), a = baseA + (u - 0.5) * sweep;
      const taper = 0.62 + 0.52 * Math.sin(Math.PI * u) + r() * 0.16;
      circles.push([x + Math.cos(a) * arcR, z + Math.sin(a) * arcR, tubeR * taper]);
    }
  } else if (kind === 'forked') {
    // multi-arm lake with 3-4 radiating coves & inlets separated by peninsulas
    const arms = 3 + (r() < 0.45 ? 1 : 0);
    circles.push([x, z, rad * (0.52 + r() * 0.18)]);
    depthR = rad * 0.62;
    for (let k = 0; k < arms; k++) {
      const a = baseA + k * (6.283 / arms) + (r() - 0.5) * 0.55;
      const armLen = rad * (0.85 + r() * 0.95), w1 = rad * (0.34 + r() * 0.16);
      const bendA = a + (r() - 0.5) * 0.55;
      const mx = x + Math.cos(a) * armLen * 0.52, mz = z + Math.sin(a) * armLen * 0.52;
      circles.push([mx, mz, w1]);
      circles.push([mx + Math.cos(bendA) * armLen * 0.48, mz + Math.sin(bendA) * armLen * 0.48, w1 * (0.58 + r() * 0.3)]);
    }
  } else {
    // asymmetric multi-bay mere with varying lobe radii & off-center basins
    const n = 4 + Math.floor(r() * 4);
    circles.push([x, z, rad * (0.68 + r() * 0.22)]);
    for (let k = 0; k < n; k++) {
      const a = baseA + k * (6.283 / n) + (r() - 0.5) * 0.75;
      const d = rad * (0.42 + r() * 0.78), rr = rad * (0.32 + r() * 0.46);
      circles.push([x + Math.cos(a) * d, z + Math.sin(a) * d, rr]);
    }
  }
  // recenter x,z on the centroid of lobes and measure true outer extent
  let cx = 0, cz = 0;
  for (const c of circles) { cx += c[0]; cz += c[1]; }
  cx /= circles.length; cz /= circles.length;
  const warp = clamp(depthR * (0.2 + r() * 0.14), 1.8, 18);
  const blend = clamp(depthR * 0.34, 2.5, 16);
  let ext = 0;
  for (const c of circles) ext = Math.max(ext, Math.hypot(c[0] - cx, c[1] - cz) + c[2] + warp + 4);
  // optional 1-2 wooded islands inside large open meres
  const islands = [];
  if (depthR >= 28 && kind !== 'ribbon' && kind !== 'crescent' && r() < 0.55) {
    const ni = depthR >= 46 && r() < 0.45 ? 2 : 1;
    for (let k = 0; k < ni; k++) {
      const host = circles[Math.min(circles.length - 1, k === 0 ? 0 : 1 + Math.floor(r() * (circles.length - 1)))];
      const ir = clamp(host[2] * (0.22 + r() * 0.14), 6.5, 17);
      const ia = r() * 6.283, id = host[2] * (0.1 + r() * 0.22);
      const ix = host[0] + Math.cos(ia) * id, iz = host[1] + Math.sin(ia) * id;
      if (islands.every((q) => Math.hypot(q[0] - ix, q[1] - iz) > q[2] + ir + 12)) islands.push([ix, iz, ir]);
    }
  }
  const s1 = r() * 500, s2 = r() * 500;
  return { x: cx, z: cz, r: ext, depthR, circles, islands, warp, blend, s1, s2, kind, name };
}
const WR = new Map();      // region key -> { rivers, lakes }
const WGRID = new Map();   // 64 m cell -> [segments [a, b, w, speed], lakes]
const WREADY = new Set();  // regions whose 3 x 3 neighbourhood of water is indexed
const WG = 64, PAD = 150;
const wkey = (i, j) => i * 1048576 + j;
function wcell(i, j) { const k = wkey(i, j); let c = WGRID.get(k); if (!c) WGRID.set(k, (c = { s: [], l: [] })); return c; }
export function regionWater(ri, rj) {
  const key = rkey(ri, rj); let W = WR.get(key); if (W) return W;
  const r = rng(seedOf(ri, rj, 1)), x0 = ri * REGION, z0 = rj * REGION, box = [x0, z0, x0 + REGION, z0 + REGION];
  const rivers = [], lakes = [], ends = [];
  // the four edges: left, right, bottom, top, with the inward direction
  for (const [kind, i, j, n, sign] of [['v', ri, rj, [1, 0], 1], ['v', ri + 1, rj, [-1, 0], -1], ['h', ri, rj, [0, 1], 1], ['h', ri, rj + 1, [0, -1], -1]]) {
    const e = edgeRiver(kind, i, j); if (!e) continue;
    ends.push({ p: [e.x, e.z], n, w: e.w, inflow: e.dir === sign, name: e.name });
  }
  const B = biomeAt(x0 + REGION / 2, z0 + REGION / 2, {});
  let J = null;
  if (ends.length) {
    // the junction: the lowest of a few spots near the middle
    let jh = 1e9;
    for (let k = 0; k < 9; k++) { const x = x0 + REGION * (0.3 + r() * 0.4), z = z0 + REGION * (0.3 + r() * 0.4), h = natural(x, z); if (h < jh) { jh = h; J = [x, z]; } }
    const ins = ends.filter((e) => e.inflow), outs = ends.filter((e) => !e.inflow);
    for (const e of ins) rivers.push({ pts: course(r, e.p, e.n, J, box), w: e.w, name: 'River ' + e.name });
    for (const e of outs) rivers.push({ pts: course(r, e.p, e.n, J, box).reverse(), w: e.w, name: 'River ' + e.name });
    const wmax = Math.max(...ends.map((e) => e.w));
    if (!ins.length || !outs.length || ends.length === 1 || r() < 0.14 + B.wet * 0.5) {
      // wide size variety for river-fed lakes: from cozy coves to sprawling meres
      const bigRoll = r();
      const jRad = bigRoll < 0.2 ? 16 + r() * 10 : bigRoll > 0.78 ? 44 + wmax * 1.4 + r() * 28 : 24 + wmax * 1.1 + r() * 22;
      lakes.push(blobLake(r, J[0], J[1], jRad, pickName(r) + (jRad > 52 ? ' Great Mere' : ' Mere')));
    }
  }
  const mainRivers = rivers.slice();

  // ---- independent lakes: wide spread of sizes (small tarns, medium coves, finger lakes, grand island meres)
  const nl = Math.floor(B.wet * 3.8 * (0.45 + r() * 0.85) + (r() < 0.35 ? 1 : 0));
  const np = Math.floor(B.marsh * 8 * r() + (B.wet > 0.2 ? r() * 2 : 0));
  const clearOf = (x, z, rad) => rivers.every((rv) => rv.pts.every((p) => Math.hypot(p[0] - x, p[1] - z) > rad + rv.w + 38)) && lakes.every((l) => Math.hypot(l.x - x, l.z - z) > l.r + rad + 45);
  for (let k = 0, made = 0; k < 55 && made < nl; k++) {
    const tier = r();
    const rad = tier < 0.28 ? 13 + r() * 11 : tier < 0.76 ? 25 + r() * 25 : 48 + r() * 34;
    const margin = Math.min(REGION * 0.35, rad * 1.6 + 55);
    const x = x0 + margin + r() * (REGION - 2 * margin), z = z0 + margin + r() * (REGION - 2 * margin);
    if (natural(x, z) > 24 || !clearOf(x, z, rad * 1.35)) continue;
    const suf = rad < 20 ? ' Tarn' : rad > 55 ? (r() < 0.5 ? ' Lough' : ' Mere') : (r() < 0.5 ? ' Water' : ' Mere');
    const lk = blobLake(r, x, z, rad, pickName(r) + suf);
    if (!clearOf(lk.x, lk.z, lk.r * 0.85)) continue;
    lakes.push(lk); made++;
  }
  for (let k = 0, made = 0; k < 40 && made < np; k++) {
    const rad = 6 + r() * 11, x = x0 + 75 + r() * (REGION - 150), z = z0 + 75 + r() * (REGION - 150);
    if (natural(x, z) > 18 || !clearOf(x, z, rad * 1.2)) continue;
    lakes.push(blobLake(r, x, z, rad, null, 'pond')); made++;
  }

  // ---- tributary streams & creeks branching off main rivers (plus lake feeder brooks)
  const mouths = [];
  const pickCreekName = () => CREEKS[Math.floor(r() * CREEKS.length)] + ' ' + CREEK_SUF[Math.floor(r() * CREEK_SUF.length)];
  if (mainRivers.length) {
    const wantCreeks = 2 + Math.floor(r() * 3) + (B.wet > 0.35 ? 1 : 0);
    for (let attempt = 0, made = 0; attempt < 42 && made < wantCreeks; attempt++) {
      const rv = mainRivers[Math.floor(r() * mainRivers.length)];
      if (!rv || rv.pts.length < 8) continue;
      const idx = 3 + Math.floor(r() * (rv.pts.length - 6));
      const p = rv.pts[idx], prev = rv.pts[idx - 1], next = rv.pts[idx + 1];
      if (!prev || !next) continue;
      if (p[0] < x0 + 90 || p[0] > x0 + REGION - 90 || p[1] < z0 + 90 || p[1] > z0 + REGION - 90) continue;
      if (lakes.some((l) => Math.hypot(l.x - p[0], l.z - p[1]) < l.r + 35)) continue;
      if (mouths.some((m) => Math.hypot(m[0] - p[0], m[1] - p[1]) < 95)) continue;
      // branch off upstream at an acute angle (35-75 deg) on either bank
      const upAng = Math.atan2(prev[1] - next[1], prev[0] - next[0]);
      const side = r() < 0.5 ? 1 : -1;
      const branchAng = upAng + side * (0.62 + r() * 0.68);
      const cLen = 115 + r() * 210;
      const raw = creekCourse(r, p, branchAng, cLen, box);
      if (raw.length < 8) continue;
      // trim if creek wanders into another river or lake (leave a natural junction if it hits a lake!)
      let cut = raw.length, hitLake = false;
      for (let i = 4; i < raw.length; i++) {
        const q = raw[i];
        if (mainRivers.some((orv) => orv !== rv && orv.pts.some((op) => Math.hypot(op[0] - q[0], op[1] - q[1]) < orv.w + 18))) { cut = i; break; }
        if (lakes.some((l) => Math.hypot(l.x - q[0], l.z - q[1]) < l.r * 0.72)) { cut = i + 1; hitLake = true; break; }
      }
      if (cut < 7) continue;
      const pts = raw.slice(0, cut).reverse(); // flows downstream: headwater -> river confluence
      const wHead = 6.4 + r() * 1.0, wMouth = Math.min(Math.max(rv.w * 0.65, 7.6), 7.8 + r() * 2.0);
      const named = cLen > 170 && r() < 0.65 ? pickCreekName() : null;
      rivers.push({ pts, w: (wHead + wMouth) / 2, w0: wHead, w1: wMouth, creek: true, name: named });
      mouths.push(p);
      // ~28% chance of a tiny woodland spring pool / headwater tarn at the source
      const head = pts[0];
      if (!hitLake && r() < 0.28 && natural(head[0], head[1]) < 28 && lakes.every((l) => Math.hypot(l.x - head[0], l.z - head[1]) > l.r + 35)) {
        lakes.push(blobLake(r, head[0], head[1], 7 + r() * 5.5, null, 'pond'));
      }
      made++;
    }
    // occasional connecting stream between a nearby independent lake and a main river
    for (const lk of lakes) {
      if (lk.kind === 'pond' || (J && Math.hypot(lk.x - J[0], lk.z - J[1]) < lk.r + 30)) continue;
      if (r() > 0.45) continue;
      let bestP = null, bd = 260;
      for (const rv of mainRivers) for (let i = 2; i < rv.pts.length - 2; i += 2) {
        const q = rv.pts[i], d = Math.hypot(q[0] - lk.x, q[1] - lk.z) - lk.r;
        if (d > 45 && d < bd) { bd = d; bestP = q; }
      }
      if (!bestP) continue;
      // start inside the lake lobe closest to the river so crescent/forked lakes always connect cleanly to open water
      let bestC = lk.circles[0], cd = 1e9;
      for (const c of lk.circles) { const d = Math.hypot(c[0] - bestP[0], c[1] - bestP[1]); if (d < cd) { cd = d; bestC = c; } }
      const ang = Math.atan2(bestP[1] - bestC[1], bestP[0] - bestC[0]);
      const start = [bestC[0], bestC[1]];
      const pts = creekCourse(r, start, ang, cd, box, bestP);
      if (pts.length >= 6) {
        const w0 = 6.4 + r() * 0.9, w1 = 7.4 + r() * 1.5;
        rivers.push({ pts, w: (w0 + w1) / 2, w0, w1, creek: true, name: r() < 0.5 ? pickCreekName() : null });
      }
    }
  } else if (B.mtn < 0.35 && (B.wet > 0.22 || B.hill > 0.35) && r() < 0.55) {
    // local woodland brook in riverless regions winding into a small forest tarn
    const sx = x0 + 180 + r() * (REGION - 360), sz = z0 + 180 + r() * (REGION - 360);
    if (natural(sx, sz) < 35 && clearOf(sx, sz, 24)) {
      const pts = creekCourse(r, [sx, sz], r() * 6.283, 140 + r() * 140, box);
      if (pts.length >= 8) {
        const end = pts[pts.length - 1];
        if (lakes.every((l) => Math.hypot(l.x - end[0], l.z - end[1]) > l.r + 30)) {
          rivers.push({ pts, w: 7.2, w0: 6.4, w1: 8.0, creek: true, name: r() < 0.55 ? pickCreekName() : null });
          lakes.push(blobLake(r, end[0], end[1], 10 + r() * 8, r() < 0.5 ? pickName(r) + ' Pool' : null, 'pond'));
        }
      }
    }
  }

  W = { ri, rj, rivers, lakes };
  WR.set(key, W);
  // index: every 64 m cell within reach of a channel's banks lists that stretch (with tapered widths for creeks)
  for (const rv of rivers) {
    const nSeg = Math.max(1, rv.pts.length - 1);
    for (let i = 0; i < nSeg; i++) {
      const a = rv.pts[i], b = rv.pts[i + 1];
      const w = rv.w0 != null ? lerp(rv.w0, rv.w1, (i + 0.5) / nSeg) : rv.w;
      const spd = w >= 12 ? 1.35 : w >= 6 ? 0.95 : 0.65;
      const vPad = lerp(34, PAD, smooth(2.4, 9.0, w));
      const pad = w / 2 + vPad;
      const i0 = Math.floor((Math.min(a[0], b[0]) - pad) / WG), i1 = Math.floor((Math.max(a[0], b[0]) + pad) / WG);
      const j0 = Math.floor((Math.min(a[1], b[1]) - pad) / WG), j1 = Math.floor((Math.max(a[1], b[1]) + pad) / WG);
      for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) wcell(k, j).s.push([a, b, w, spd, vPad]);
    }
  }
  for (const l of lakes) {
    const vPad = lerp(30, PAD, smooth(10, 42, l.depthR));
    l.vPad = vPad;
    const pad = l.r + vPad, i0 = Math.floor((l.x - pad) / WG), i1 = Math.floor((l.x + pad) / WG), j0 = Math.floor((l.z - pad) / WG), j1 = Math.floor((l.z + pad) / WG);
    for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) wcell(k, j).l.push(l);
  }
  return W;
}
const pickName = (r) => LAKEN[Math.floor(r() * LAKEN.length)];
// make sure every region that could reach this one's ground has its water indexed
export function waterNear(ri, rj) {
  const k = wkey(ri, rj); if (WREADY.has(k)) return;
  for (let j = rj - 1; j <= rj + 1; j++) for (let i = ri - 1; i <= ri + 1; i++) regionWater(i, j);
  WREADY.add(k);
}
const EMPTY = { s: [], l: [] };
function cellAt(x, z) {
  waterNear(Math.floor(x / REGION), Math.floor(z / REGION));
  return WGRID.get(wkey(Math.floor(x / WG), Math.floor(z / WG))) || EMPTY;
}
export function segDist(px, pz, a, b) { const vx = b[0] - a[0], vz = b[1] - a[1], wx = px - a[0], wz = pz - a[1]; const t = clamp((wx * vx + wz * vz) / (vx * vx + vz * vz || 1), 0, 1); return Math.hypot(wx - vx * t, wz - vz * t); }
// signed distance from a lake's organic shoreline (negative inside water, positive on land & islands)
export function lakeDist(l, x, z) {
  // fast bounding reject before evaluating smooth-min & shoreline noise
  const bx = x - l.x, bz = z - l.z, maxR = l.r + (l.vPad || PAD) + 4;
  if (bx * bx + bz * bz > maxR * maxR) return Math.hypot(bx, bz) - l.r;
  let d = 1e9;
  const bl = l.blend || 0;
  for (const c of l.circles) d = smin(d, Math.hypot(x - c[0], z - c[1]) - c[2], bl);
  if (l.warp) {
    const n1 = vnoise(x / 36 + l.s1, z / 36 + l.s2) * 2 - 1;
    const n2 = vnoise(x / 15 + l.s2 * 0.7, z / 15 - l.s1 * 0.7) * 2 - 1;
    d += (n1 * 0.68 + n2 * 0.32) * l.warp;
  }
  if (l.islands && l.islands.length) {
    for (const isl of l.islands) {
      const id = isl[2] - Math.hypot(x - isl[0], z - isl[1]);
      if (id > -6) {
        const iw = (vnoise(x / 10 + l.s1, z / 10 - l.s2) * 2 - 1) * (isl[2] * 0.22);
        d = Math.max(d, id + iw);
      }
    }
  }
  return d;
}
const rdOut = { d: 1e9, w: 14 };
export function riverDist(x, z) {
  rdOut.d = 1e9; rdOut.w = 14;
  for (const [a, b, w] of cellAt(x, z).s) { const d = segDist(x, z, a, b); if (d - w / 2 < rdOut.d - rdOut.w / 2) { rdOut.d = d; rdOut.w = w; } }
  return rdOut;
}
// the current at a point (metres per second, world x/z), strongest mid-channel, nothing on the banks or in lakes
const flowOut = { x: 0, z: 0 };
export function riverFlow(x, z) {
  let best = null, bd = 1e9;
  for (const s of cellAt(x, z).s) { const d = segDist(x, z, s[0], s[1]) - s[2] / 2; if (d < bd) { bd = d; best = s; } }
  if (!best || bd > 0) return null;
  const [a, b, w, spd] = best, dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
  const t = (bd + w / 2) / (w / 2), k = clamp(1 - t * t, 0, 1) * spd;
  flowOut.x = dx / l * k; flowOut.z = dz / l * k;
  return flowOut;
}
// nearest open water (river bank or lake shore); beyond about 150 m it reports 1e9
export function exactWaterDist(x, z) {
  const c = cellAt(x, z); let best = 1e9;
  for (const [a, b, w] of c.s) best = Math.min(best, segDist(x, z, a, b) - w / 2);
  for (const l of c.l) best = Math.min(best, lakeDist(l, x, z));
  return best;
}
export function lakesNear(x, z) { return cellAt(x, z).l; }
// valley walls: they rise ever more steeply away from the water, scaled to channel/lake size so creeks carve cozy hollows
const bankFor = (e, p) => 0.12 + 0.13 * e + 0.0042 * e * e + smooth(p * 0.72, p, e) * 400;
// creeks stay shallow/wadeable (< 1.25 m swim depth) while rivers carve deep swimmable beds (up to 2.6 m)
const channelDepth = (w) => lerp(0.85, 2.6, smooth(6.4, 11.5, w));
// flat-bottomed U-shaped bed so 4 m terrain grid triangles stay continuously submerged below WATER=0 even on diagonal crossings
const channelBed = (d, hw, dep) => { const t = d / hw; return -dep + (dep + 0.12) * t * t * t; };
// the land before anything is built on it: hills, then the valleys that rivers, creeks and lakes cut
export function baseH(x, z) {
  let h = Math.max(natural(x, z), 1.3);
  const c = cellAt(x, z);
  for (const s of c.s) {
    const a = s[0], b = s[1], w = s[2], vPad = s[4] || PAD;
    const d = segDist(x, z, a, b), hw = w / 2;
    if (d < hw + vPad) {
      const dep = channelDepth(w);
      h = Math.min(h, d < hw ? channelBed(d, hw, dep) : bankFor(d - hw, vPad));
    }
  }
  for (const l of c.l) {
    const vPad = l.vPad || PAD, d = lakeDist(l, x, z);
    if (d < vPad) {
      const rr = l.depthR || l.r, t = Math.max(0, 1 + d / rr), dep = lerp(1.2, 3.2, smooth(8, 34, rr));
      h = Math.min(h, d < 0 ? -dep + (dep + 0.12) * t * t : bankFor(d, vPad));
    }
  }
  return h;
}
// the water channels cut through anything built on the land; used after levelling
export function cutWater(x, z, h) {
  const c = cellAt(x, z);
  for (const s of c.s) {
    const a = s[0], b = s[1], w = s[2];
    const d = segDist(x, z, a, b), hw = w / 2, e = d - hw;
    if (e < 14) {
      if (e < 0) {
        h = Math.min(h, channelBed(d, hw, channelDepth(w)));
      } else {
        const bH = 0.12 + e * 0.55;
        h = Math.min(h, e < 4 ? bH : lerp(bH, h, smooth(4, 14, e)));
      }
    }
  }
  for (const l of c.l) {
    const d = lakeDist(l, x, z);
    if (d < 14) {
      if (d < 0) {
        const rr = l.depthR || l.r, t = Math.max(0, 1 + d / rr), dep = lerp(1.2, 3.2, smooth(8, 34, rr));
        h = Math.min(h, -dep + (dep + 0.12) * t * t);
      } else {
        const bH = 0.12 + d * 0.55;
        h = Math.min(h, d < 4 ? bH : lerp(bH, h, smooth(4, 14, d)));
      }
    }
  }
  return h;
}
// the water of the regions around a point (for the map and ambient life)
export function waterAround(x, z, out = { rivers: [], lakes: [] }) {
  out.rivers.length = 0; out.lakes.length = 0;
  const ri = Math.floor(x / REGION), rj = Math.floor(z / REGION);
  for (let j = rj - 1; j <= rj + 1; j++) for (let i = ri - 1; i <= ri + 1; i++) { const w = regionWater(i, j); out.rivers.push(...w.rivers); out.lakes.push(...w.lakes); }
  return out;
}
