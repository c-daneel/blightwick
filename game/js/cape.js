// Capes as cloth. A worn cloak's panel (outfit.js capePanel) is skinned to a grid of CAPE.NR x CAPE.NC bones (rig.js): the top row
// rides the chest, the rest are particles moved here every frame. They take fixed 1/60 s Verlet steps (so 30, 60 and 144 fps behave
// alike; what is shown is interpolated between steps, and a long frame, a teleport, a respawn or a reload puts the cape back at rest
// instead of flinging it), held to their lengths, then pushed out of the body (spheres down the back, capsules round arms, legs and a
// long weapon in hand), kept under a bag or a shield slung on the back, off the ground, behind the legs below the hips and within
// reach of hanging down (so it never streams up over the head into the camera). Gravity, the air the body moves through and the
// wind make it flow: it lags as you set off, streams back at a run, swings out on a turn, lifts as you fall and settles when still.
// The bones follow the particles and the outfit mesh is skinned to them, so a cape adds no draw call.
import { THREE, G } from './core.js';
import { BI, CAPE } from './rig_defs.js';
import { setCapeHook } from './rig.js';
import { WX } from './atmos.js';

const { NC, NR } = CAPE, NP = NC * NR, MID = (NC - 1) >> 1, H = 1 / 60, MAXSUB = 5, ITER = 5;
const GRAV = -9.8, DRAG = 1.25, DAMP = 0.955, AERO = 2.2, GUST = 0.45, COS_MAX = Math.cos(66 * Math.PI / 180), SIN_MAX = Math.sin(66 * Math.PI / 180);
const idx = (j, i) => j * NC + i;
const _nrm = new Float32Array(NP * 3);
const _m2 = new THREE.Matrix4(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
G.capeStats = { ms: 0, n: 0, steps: 0 };

// the frame of the cloth at point (j, i) of a grid of positions: across it, up along it, out of it
function frame(pos, j, i, out) {
  const k = (jj, ii) => idx(Math.max(0, Math.min(NR - 1, jj)), Math.max(0, Math.min(NC - 1, ii))) * 3;
  const a = k(j, i - 1), b = k(j, i + 1), c = k(j - 1, i), d = k(j + 1, i), p = k(j, i);
  _x.set(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]);
  _y.set(pos[c] - pos[d], pos[c + 1] - pos[d + 1], pos[c + 2] - pos[d + 2]);
  if (_x.lengthSq() < 1e-10) _x.set(1, 0, 0); if (_y.lengthSq() < 1e-10) _y.set(0, 1, 0);
  _x.normalize(); _z.crossVectors(_x, _y); if (_z.lengthSq() < 1e-10) _z.set(0, 0, 1);
  _z.normalize(); _y.crossVectors(_z, _x);
  return out.makeBasis(_x, _y, _z).setPosition(pos[p], pos[p + 1], pos[p + 2]);
}

// what the cape is held to: lengths across, down and diagonally, and softer ones two apart (stiffness w)
function constraints(rest) {
  const out = [], L = (a, b) => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
  const add = (a, b, w) => { if (a < NC && b < NC) return; out.push([a, b, L(a, b), w]); };
  for (let j = 0; j < NR; j++) for (let i = 0; i < NC; i++) {
    const a = idx(j, i);
    if (i < NC - 1) add(a, idx(j, i + 1), 1);
    if (j < NR - 1) add(a, idx(j + 1, i), 1);
    if (j < NR - 1 && i < NC - 1) { add(a, idx(j + 1, i + 1), 0.6); add(idx(j, i + 1), idx(j + 1, i), 0.6); }
    if (j < NR - 2) add(a, idx(j + 2, i), 0.5);
    if (i < NC - 2) add(a, idx(j, i + 2), 0.5);
  }
  return out;
}

// the body it cannot pass through, in the bones' own frames (rig units): spheres down the back, as deep as the trunk and reaching
// back to just inside the cape at rest (so whatever is worn under it is inside them too), one round the head; capsules round the
// thighs, shins, upper arms, forearms and hands
function colliders(rig, rest) {
  const P = rig.body.pos, S = rig.body.si, n = P.length / 3, R = rig.rest, sph = [], cap = [];
  const zc = (y) => {
    for (let j = 0; j < NR - 1; j++) { const a = idx(j, MID) * 3, b = idx(j + 1, MID) * 3; if (y <= rest[a + 1] && y >= rest[b + 1]) { const t = (rest[a + 1] - y) / ((rest[a + 1] - rest[b + 1]) || 1); return rest[a + 2] + (rest[b + 2] - rest[a + 2]) * t; } }
    return y > rest[idx(0, MID) * 3 + 1] ? rest[idx(0, MID) * 3 + 2] : rest[idx(NR - 1, MID) * 3 + 2];
  };
  const TB = new Set([BI.hips, BI.spine, BI.chest, BI.lTh, BI.rTh]), names = ['hips', 'spine', 'chest'];
  const yHips = R.hips[1], ySpine = R.spine[1], yChest = R.chest[1], ySh = R.lUA[1];
  const yLo = yHips - 0.03, yHi = Math.max(yLo + 0.1, ySh + 0.025);
  const ySplit1 = (yHips + ySpine) * 0.5, ySplit2 = (ySpine + yChest) * 0.5;
  for (let k = 0; k <= 8; k++) {
    const y = yLo + (yHi - yLo) * (k / 8);
    const bn = names[y < ySplit1 ? 0 : y < ySplit2 ? 1 : 2];
    for (const s of [-1, 1]) {
      let z0 = 9, z1 = -9;
      for (let v = 0; v < n; v++) if (TB.has(S[v * 4]) && Math.abs(P[v * 3 + 1] - y) < 0.03 && Math.abs(P[v * 3] - s * 0.065) < 0.04) { z0 = Math.min(z0, P[v * 3 + 2]); z1 = Math.max(z1, P[v * 3 + 2]); }
      if (z0 > z1) continue;
      const c = (z0 + z1) / 2, r = Math.max((z1 - z0) / 2 + 0.01, c - zc(y) - 0.02);
      sph.push({ b: BI[bn], o: new THREE.Vector3(s * 0.065 - R[bn][0], y - R[bn][1], c - R[bn][2]), r });
    }
  }
  const hs = rig.headFit?.s || 1, hp = rig.headFit?.pos;
  sph.push({ b: BI.head, o: new THREE.Vector3(hp ? hp.x : 0, (hp ? hp.y : 0) + 0.12 * hs, (hp ? hp.z : 0) + 0.03 * hs), r: 0.135 * hs });
  const lr = rig.mat.uniforms.uLegR.value, at = (b, x = 0, y = 0, z = 0) => ({ b: BI[b], o: new THREE.Vector3(x, y, z) });
  for (const s of ['l', 'r']) {
    cap.push({ a: at(s + 'Th'), e: at(s + 'Sh'), r: (lr.x || 0.08) + 0.03, k: BI.hips });
    cap.push({ a: at(s + 'Sh'), e: at(s + 'Foot'), r: (lr.y || 0.06) + 0.025, k: BI.hips });
    cap.push({ a: at(s + 'UA'), e: at(s + 'FA'), r: 0.068, k: BI.chest });
    cap.push({ a: at(s + 'FA'), e: at(s + 'Hand'), r: 0.058, k: BI.chest });
    cap.push({ a: at(s + 'Hand'), e: at(s + 'Hand', 0, -0.09, 0), r: 0.058, k: BI.chest });
  }
  return { sph, cap };
}

function setup(rig) {
  if (rig.capeBase == null) return;
  const sk = rig.mesh.skeleton, base = rig.capeBase, d = rig.capeRest, old = rig.cape;
  if (!d) {
    for (let k = 0; k < NP; k++) { const bn = rig.bones[base + k]; bn.matrix.identity(); bn.matrixWorldNeedsUpdate = true; sk.boneInverses[base + k].identity(); }
    rig.cape = null; return;
  }
  const rest = d.rest, frames = [];
  for (let k = 0; k < NP; k++) {
    const M = frame(rest, Math.floor(k / NC), k % NC, new THREE.Matrix4()); frames.push(M);
    sk.boneInverses[base + k].copy(M).invert();
    const bn = rig.bones[base + k]; bn.matrix.copy(M); bn.matrixWorldNeedsUpdate = true;
  }
  // re-dressed for something else, the same cape: it keeps flowing
  if (old && old.rest.length === rest.length && old.rest.every((v, i) => Math.abs(v - rest[i]) < 1e-5)) return;
  rig.cape = {
    rest, frames, cons: constraints(rest), cols: colliders(rig, rest), Lv: new Float32Array(NP).map((_, k) => (k < NC ? 0 : Math.hypot(rest[k * 3] - rest[(k - NC) * 3], rest[k * 3 + 1] - rest[(k - NC) * 3 + 1], rest[k * 3 + 2] - rest[(k - NC) * 3 + 2]))),
    x: new Float32Array(NP * 3), xo: new Float32Array(NP * 3), r: new Float32Array(NP * 3), loc: new Float32Array(NP * 3),
    anc: new Float32Array(NC * 3), now: new Float32Array(NC * 3), init: false, acc: 0, lastT: -9, asleep: false, seed: Math.random() * 50,
    sph: [], cap: [], box: [],
  };
}
setCapeHook(setup);

// at rest, carried rigidly by the chest
function rigid(rig, C, out, out2) {
  const ch = rig.rest.chest, M = rig.bones[BI.chest].matrixWorld;
  for (let k = 0; k < NP; k++) {
    _v.set(C.rest[k * 3] - ch[0], C.rest[k * 3 + 1] - ch[1], C.rest[k * 3 + 2] - ch[2]).applyMatrix4(M);
    out[k * 3] = _v.x; out[k * 3 + 1] = _v.y; out[k * 3 + 2] = _v.z; if (out2) { out2[k * 3] = _v.x; out2[k * 3 + 1] = _v.y; out2[k * 3 + 2] = _v.z; }
  }
}
// the bones take the particles' places (in the mesh's frame)
function toBones(rig, C, pos) {
  _m2.copy(rig.mesh.matrixWorld).invert();
  for (let k = 0; k < NP; k++) { _v.set(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]).applyMatrix4(_m2); C.loc[k * 3] = _v.x; C.loc[k * 3 + 1] = _v.y; C.loc[k * 3 + 2] = _v.z; }
  const base = rig.capeBase;
  for (let k = 0; k < NP; k++) { const bn = rig.bones[base + k]; frame(C.loc, Math.floor(k / NC), k % NC, bn.matrix); bn.matrixWorldNeedsUpdate = true; }
}

// the colliders where the body is this frame (world)
const boxM = [new THREE.Matrix4(), new THREE.Matrix4()], boxMi = [new THREE.Matrix4(), new THREE.Matrix4()];
function place(rig, C) {
  const B = rig.bones, s = rig.scale;
  C.sph.length = 0; C.cap.length = 0; C.box.length = 0;
  // straight back from each bone (the way the body pushes a cape off it there)
  const bk = (b) => { _x.set(0, 0, -1).transformDirection(B[b].matrixWorld); return [_x.x, _x.y, _x.z]; }, BK = { [BI.hips]: bk(BI.hips), [BI.spine]: bk(BI.spine), [BI.chest]: bk(BI.chest) };
  for (const q of C.cols.sph) { _v.copy(q.o).applyMatrix4(B[q.b].matrixWorld); C.sph.push([_v.x, _v.y, _v.z, q.r * s, ...(BK[q.b] || BK[BI.chest])]); }
  for (const q of C.cols.cap) { _v.copy(q.a.o).applyMatrix4(B[q.a.b].matrixWorld); _w.copy(q.e.o).applyMatrix4(B[q.e.b].matrixWorld); C.cap.push([_v.x, _v.y, _v.z, _w.x, _w.y, _w.z, q.r * s, ...BK[q.k]]); }
  // a long weapon in hand (a haft or blade swung or carried behind)
  const w = rig.held.main, wm = w && (w.isMesh ? w : w.children.find((c) => c.isMesh));
  const wb = wm && wm.geometry.boundingBox;
  if (wb && wb.max.z - wb.min.z > 0.6) { _v.set(0, 0, wb.min.z).applyMatrix4(wm.matrixWorld); _w.set(0, 0, wb.max.z).applyMatrix4(wm.matrixWorld); C.cap.push([_v.x, _v.y, _v.z, _w.x, _w.y, _w.z, 0.075 * s, ...BK[BI.chest]]); }
  // a bag on the back, and a shield slung there: the cape stays on the body's side of them
  let nb = 0;
  for (const o of [rig.held.back, rig.held.off && rig.held.off.parent === B[BI.chest] ? rig.held.off : null]) {
    const bb = o && o.isMesh && (o.userData.box || o.geometry.boundingBox); if (!bb) continue;
    boxM[nb].copy(o.matrixWorld); boxMi[nb].copy(o.matrixWorld).invert(); C.box.push([boxM[nb], boxMi[nb], bb]); nb++;
  }
  C.hipsW = B[BI.hips].matrixWorld; C.hipsI = (C.hipsI || new THREE.Matrix4()).copy(C.hipsW).invert();
  C.down = (C.down || new THREE.Vector3()).set(0, -1, 0).transformDirection(C.hipsW);
  C.back = (C.back || new THREE.Vector3()).set(0, 0, -1).transformDirection(B[BI.chest].matrixWorld);
  C.side = (C.side || new THREE.Vector3()).set(1, 0, 0).transformDirection(B[BI.chest].matrixWorld);
  C.backH = (C.backH || new THREE.Vector3()).set(0, 0, -1).transformDirection(C.hipsW); C.sideH = (C.sideH || new THREE.Vector3()).set(1, 0, 0).transformDirection(C.hipsW);
}

function pushOut(C, x, k, ground, floorFn, pad) {
  let px = x[k * 3], py = x[k * 3 + 1], pz = x[k * 3 + 2];
  // the body and limbs push it back, behind them (straight back from the body, not out to the side: a swinging arm or a leg, or the
  // two sides of the back, would otherwise fling it about); the head pushes it away
  for (let n = 0; n < C.sph.length; n++) {
    const q = C.sph[n], dx = px - q[0], dy = py - q[1], dz = pz - q[2], d2 = dx * dx + dy * dy + dz * dz, r2 = q[3] * q[3];
    if (d2 >= r2) continue;
    if (n === C.sph.length - 1) { const f = q[3] / (Math.sqrt(d2) || 1e-6); px = q[0] + dx * f; py = q[1] + dy * f; pz = q[2] + dz * f; continue; }
    const bx = q[4], by = q[5], bz = q[6], dp = dx * bx + dy * by + dz * bz, dq = d2 - dp * dp;
    if (dq < r2) { const k = Math.sqrt(r2 - dq) - dp; px += bx * k; py += by * k; pz += bz * k; }
  }
  for (const q of C.cap) {
    const ex = q[3] - q[0], ey = q[4] - q[1], ez = q[5] - q[2], L2 = ex * ex + ey * ey + ez * ez || 1e-9;
    const t = Math.max(0, Math.min(1, ((px - q[0]) * ex + (py - q[1]) * ey + (pz - q[2]) * ez) / L2)), cx = q[0] + ex * t, cy = q[1] + ey * t, cz = q[2] + ez * t;
    const dx = px - cx, dy = py - cy, dz = pz - cz, d2 = dx * dx + dy * dy + dz * dz, r2 = q[6] * q[6];
    if (d2 >= r2) continue;
    const bx = q[7], by = q[8], bz = q[9], dp = dx * bx + dy * by + dz * bz, dq = d2 - dp * dp;
    if (dq < r2) { const k = Math.sqrt(r2 - dq) - dp; px += bx * k; py += by * k; pz += bz * k; }
  }
  for (const [M, Mi, bb] of C.box) {
    _v.set(px, py, pz).applyMatrix4(Mi); const m = 0.003, e = 0.012;
    if (_v.x > bb.min.x - e && _v.x < bb.max.x + e && _v.y > bb.min.y - e && _v.y < bb.max.y + e && _v.z > bb.min.z - m && _v.z < bb.max.z + 0.25) { _v.z = bb.min.z - m; _v.applyMatrix4(M); px = _v.x; py = _v.y; pz = _v.z; }
  }
  // below the hips it stays behind the legs (the outer edges of wide wraps may swing out slightly to the sides, not round in front)
  _v.set(px, py, pz).applyMatrix4(C.hipsI);
  if (_v.y < 0.0) { const c = Math.abs((k % NC) - MID) / MID, zmax = -0.055 + 0.075 * c; if (_v.z > zmax) { _v.z = zmax; _v.applyMatrix4(C.hipsW); px = _v.x; py = _v.y; pz = _v.z; } }
  const fl = floorFn ? Math.max(ground, floorFn(px, pz, py) + pad) : ground;
  if (py < fl) py = fl;
  x[k * 3] = px; x[k * 3 + 1] = py; x[k * 3 + 2] = pz;
}
// where the cape leaves the bottom of a bag it must not cut through the bag's floor
function underBag(C, x) {
  for (const [M, Mi, bb] of C.box) for (let i = 0; i < NC; i++) for (let j = 1; j < NR - 1; j++) {
    const a = idx(j, i) * 3, b = idx(j + 1, i) * 3;
    const qa = _v.set(x[a], x[a + 1], x[a + 2]).applyMatrix4(Mi), qb = _w.set(x[b], x[b + 1], x[b + 2]).applyMatrix4(Mi);
    if (qa.y < bb.min.y || qb.y >= bb.min.y || qa.x < bb.min.x || qa.x > bb.max.x) continue;
    const t = (qa.y - bb.min.y) / (qa.y - qb.y), z = qa.z + (qb.z - qa.z) * t, lim = bb.min.z - 0.003;
    if (z > lim && t > 0.05) { qb.z = qa.z + (lim - qa.z) / t; qb.applyMatrix4(M); x[b] = qb.x; x[b + 1] = qb.y; x[b + 2] = qb.z; }
  }
}
// no segment further than 66 degrees from hanging down (along the body), worked down each column
function cone(C, x) {
  const D = C.down;
  for (let i = 0; i < NC; i++) for (let j = 1; j < NR; j++) {
    const a = idx(j - 1, i) * 3, b = idx(j, i) * 3, sx = x[b] - x[a], sy = x[b + 1] - x[a + 1], sz = x[b + 2] - x[a + 2], L = Math.hypot(sx, sy, sz) || 1e-6;
    const c = (sx * D.x + sy * D.y + sz * D.z) / L; if (c >= COS_MAX) continue;
    let px = sx / L - D.x * c, py = sy / L - D.y * c, pz = sz / L - D.z * c; const pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl;
    x[b] = x[a] + (D.x * COS_MAX + px * SIN_MAX) * L; x[b + 1] = x[a + 1] + (D.y * COS_MAX + py * SIN_MAX) * L; x[b + 2] = x[a + 2] + (D.z * COS_MAX + pz * SIN_MAX) * L;
  }
}

// each row may turn only so far from square across the back (25 degrees): a twist the stride keeps pumping cannot build up
const TW = Math.tan(25 * Math.PI / 180);
function twist(C, x) {
  for (let j = 1; j < NR; j++) {
    // square to the chest at the top, to the hips from half way down
    const lo = j >= NR >> 1, X = lo ? C.sideH : C.side, Z = lo ? C.backH : C.back;
    const a = idx(j, 0) * 3, b = idx(j, NC - 1) * 3, ax = x[b] - x[a], ay = x[b + 1] - x[a + 1], az = x[b + 2] - x[a + 2];
    const u = ax * X.x + ay * X.y + az * X.z, w = ax * Z.x + ay * Z.y + az * Z.z;
    if (u <= 0 || Math.abs(w) <= u * TW) continue;
    const dw = (Math.abs(w) - u * TW) * Math.sign(w) / 2;
    for (let i = 0; i < NC; i++) { const k = idx(j, i) * 3, f = (i / (NC - 1)) * 2 - 1; x[k] -= Z.x * dw * f; x[k + 1] -= Z.y * dw * f; x[k + 2] -= Z.z * dw * f; }
  }
}
// one fixed step: the top row where the shoulders are now (f of the way through the frame), the rest moved by what pulls on it
function step(rig, C, f, ground, wx, wz, water, iters, t, floorFn, pad) {
  const x = C.x, xo = C.xo, s = rig.scale, dr = DRAG * (water ? 3 : 1), g = GRAV * (water ? 0.25 : 1);
  // precompute per-particle cloth normals before integrating so aerodynamic pressure acts along the true surface normal
  for (let j = 1; j < NR; j++) for (let i = 0; i < NC; i++) {
    const a = idx(j, Math.max(0, i - 1)) * 3, b = idx(j, Math.min(NC - 1, i + 1)) * 3;
    const c = idx(j - 1, i) * 3, d = idx(Math.min(NR - 1, j + 1), i) * 3, o = idx(j, i) * 3;
    const ex = x[b] - x[a], ey = x[b + 1] - x[a + 1], ez = x[b + 2] - x[a + 2];
    const fx = x[c] - x[d], fy = x[c + 1] - x[d + 1], fz = x[c + 2] - x[d + 2];
    let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    _nrm[o] = nx / nl; _nrm[o + 1] = ny / nl; _nrm[o + 2] = nz / nl;
  }
  for (let i = 0; i < NC; i++) for (let c = 0; c < 3; c++) { const k = i * 3 + c; xo[k] = x[k]; x[k] = C.anc[k] + (C.now[k] - C.anc[k]) * f; }
  // the body's own motion this step (the middle of the top row): the cloth's motion against it is damped, its motion through the air
  // dragged and pushed along the surface normal (AERO), with rolling wind gusts (GUST) travelling down the panel
  const m3 = MID * 3, bvx = x[m3] - xo[m3], bvy = x[m3 + 1] - xo[m3 + 1], bvz = x[m3 + 2] - xo[m3 + 2], kd = 1 - DAMP, ka = H * H, kh = dr * H;
  const aeroK = AERO * (water ? 0.35 : 1) * ka, wmag = Math.hypot(wx, wz);
  for (let k = NC; k < NP; k++) {
    const a = k * 3, j = (k / NC) | 0, i = k % NC;
    const vx = x[a] - xo[a], vy = x[a + 1] - xo[a + 1], vz = x[a + 2] - xo[a + 2];
    xo[a] = x[a]; xo[a + 1] = x[a + 1]; xo[a + 2] = x[a + 2];
    // travelling gust wave from shoulders toward hem + subtle crosswind flutter
    const ph = t * 5.2 - j * 0.72 + i * 0.42 + C.seed;
    const gw = 1 + GUST * (Math.sin(ph) * 0.65 + Math.sin(ph * 1.9 + 1.3) * 0.35);
    const cw = GUST * 0.55 * Math.sin(t * 3.8 - j * 0.9 + i * 0.7 + C.seed * 1.7);
    const lwx = wx * gw - wz * cw, lwz = wz * gw + wx * cw, lwy = 0.15 * wmag * GUST * Math.sin(ph);
    // aerodynamic normal force: air pushes the cloth along its normal so running billows the cape
    const nx = _nrm[a], ny = _nrm[a + 1], nz = _nrm[a + 2];
    const rvx = vx / H - lwx, rvy = vy / H - lwy, rvz = vz / H - lwz;
    const vn = Math.max(-7, Math.min(7, rvx * nx + rvy * ny + rvz * nz));
    const ap = -aeroK * vn * (0.4 + 0.15 * Math.abs(vn));
    x[a] += vx - kd * (vx - bvx) - kh * (vx - lwx * H) + nx * ap;
    x[a + 1] += vy - kd * (vy - bvy) - kh * (vy - lwy * H) + g * ka + ny * ap;
    x[a + 2] += vz - kd * (vz - bvz) - kh * (vz - lwz * H) + nz * ap;
  }
  for (let it = 0; it < iters; it++) {
    for (const [a, b, L, w] of C.cons) {
      const A = a * 3, Bk = b * 3, dx = x[Bk] - x[A], dy = x[Bk + 1] - x[A + 1], dz = x[Bk + 2] - x[A + 2], d = Math.hypot(dx, dy, dz) || 1e-6;
      const ma = a < NC ? 0 : 1, mb = b < NC ? 0 : 1, k = (d - L * s) / d * w / (ma + mb);
      x[A] += dx * k * ma; x[A + 1] += dy * k * ma; x[A + 2] += dz * k * ma; x[Bk] -= dx * k * mb; x[Bk + 1] -= dy * k * mb; x[Bk + 2] -= dz * k * mb;
    }
    if (it === iters - 1) { cone(C, x); twist(C, x); }
    const fn = it === iters - 1 ? floorFn : null;
    for (let k = NC; k < NP; k++) pushOut(C, x, k, ground, fn, pad);
    if (C.box.length) underBag(C, x);
  }
  // never stretched more than a tenth, worked down from the shoulders
  for (let i = 0; i < NC; i++) for (let j = 1; j < NR; j++) {
    const A = idx(j - 1, i) * 3, Bk = idx(j, i) * 3, L = C.Lv[idx(j, i)];
    const dx = x[Bk] - x[A], dy = x[Bk + 1] - x[A + 1], dz = x[Bk + 2] - x[A + 2], d = Math.hypot(dx, dy, dz), m = L * s * 1.1;
    if (d > m) { const k = m / d; x[Bk] = x[A] + dx * k; x[Bk + 1] = x[A + 1] + dy * k; x[Bk + 2] = x[A + 2] + dz * k; }
  }
}

// a frame of the cape: o.ground (the land's height under the body), o.floorFn (optional per-particle floor query for stairs/upstairs),
// o.water (swimming), o.lite (further off: fewer passes), o.far (too far to see it move: it hangs at rest)
export function capeStep(rig, dt, o = {}) {
  const C = rig.cape; if (!C || C.asleep) return;
  const t0 = performance.now();
  rig.root.updateMatrixWorld(true);
  const M = rig.bones[BI.chest].matrixWorld, ch = rig.rest.chest, s = rig.scale;
  for (let i = 0; i < NC; i++) { const k = idx(0, i) * 3; _v.set(C.rest[k] - ch[0], C.rest[k + 1] - ch[1], C.rest[k + 2] - ch[2]).applyMatrix4(M); C.now[i * 3] = _v.x; C.now[i * 3 + 1] = _v.y; C.now[i * 3 + 2] = _v.z; }
  const m3 = MID * 3, jump = Math.hypot(C.now[m3] - C.anc[m3], C.now[m3 + 1] - C.anc[m3 + 1], C.now[m3 + 2] - C.anc[m3 + 2]);
  if (o.far || !C.init || dt > 0.25 || G.t - C.lastT > 0.5 || jump > 1.5) {
    rigid(rig, C, C.x, C.xo); C.r.set(C.x); C.anc.set(C.now); C.acc = 0; C.init = true; C.lastT = G.t;
    if (o.far) { toBones(rig, C, C.r); return; }
  }
  place(rig, C);
  const pad = 0.02 * s, ground = (o.ground ?? -1e9) + pad, t = G.t, wv = WX.wind * 2.6 * (0.75 + 0.25 * Math.sin(t * 0.7 + C.seed) + 0.15 * Math.sin(t * 2.9 + C.seed * 3));
  const floorFn = o.floorFn || null;
  C.acc = Math.min(C.acc + dt, MAXSUB * H);
  const n = Math.floor(C.acc / H); C.acc -= n * H;
  for (let k = 0; k < n; k++) step(rig, C, (k + 1) / n, ground, 0.92 * wv, 0.38 * wv, o.water, o.lite ? 2 : ITER, t - (n - 1 - k) * H, floorFn, pad);
  C.anc.set(C.now);
  // shown between the last two steps, and kept out of the body as it is now
  const al = C.acc / H, x = C.x, xo = C.xo, r = C.r;
  for (let i = 0; i < NC * 3; i++) r[i] = C.now[i];
  for (let k = NC * 3; k < NP * 3; k++) r[k] = xo[k] + (x[k] - xo[k]) * al;
  for (let k = NC; k < NP; k++) pushOut(C, r, k, ground, floorFn, pad);
  toBones(rig, C, r);
  C.lastT = G.t;
  const st = G.capeStats; st.ms += performance.now() - t0; st.n++; st.steps += n;
}
// let a cape that has stopped moving (a body on the ground) fall still where it lies, then stop working on it
export function capeSettle(rig, ground, steps = 60) {
  const C = rig.cape; if (!C || C.asleep) return;
  for (let k = 0; k < steps; k++) capeStep(rig, H, { ground });
  C.asleep = true;
}
// wake it again (a body that gets up, or is dressed again)
export function capeWake(rig) { if (rig.cape) { rig.cape.asleep = false; rig.cape.init = false; } }
