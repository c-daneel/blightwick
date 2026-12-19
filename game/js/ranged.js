// Bows, crossbows and throwing knives: where the crosshair points, arrows in flight, and what they strike.
import { THREE, G, lerp, emitNoise } from './core.js';
import { scene, camera, MATS, Builder } from './gfx.js';
import { groundH, surfaceH, rayCast, caveRay, inCaveAt } from './world.js';
import { mkItem, itemGeo } from './items.js';
import { sfx } from './audio.js';

export const GRAV = 7.5;
const geos = {};
function projGeo(kind) {
  if (geos[kind]) return geos[kind];
  if (kind === 'javelin') return (geos[kind] = itemGeo('javelin_1'));
  const b = new Builder(1e6), bx = (x, y, z, sx, sy, sz, c) => b.box('white', x, y, z, sx, sy, sz, 0, { col: c, seg: 9, uvs: 9 });
  if (kind === 'arrow') { bx(0, 0, -0.32, 0.012, 0.012, 0.72, [0.72, 0.6, 0.42, 1]); bx(0, 0, 0.05, 0.03, 0.012, 0.06, [0.3, 0.3, 0.33, 1]); bx(0, 0.02, -0.62, 0.004, 0.04, 0.1, [0.88, 0.88, 0.84, 1]); bx(0.02, 0, -0.62, 0.04, 0.004, 0.1, [0.75, 0.2, 0.15, 1]); }
  else if (kind === 'bolt') { bx(0, 0, -0.18, 0.018, 0.018, 0.4, [0.6, 0.48, 0.32, 1]); bx(0, 0, 0.03, 0.03, 0.03, 0.05, [0.3, 0.3, 0.33, 1]); bx(0, 0.018, -0.34, 0.004, 0.03, 0.06, [0.75, 0.72, 0.65, 1]); }
  else { bx(0, 0, -0.08, 0.025, 0.012, 0.1, [0.3, 0.2, 0.12, 1]); bx(0, 0, 0.06, 0.035, 0.008, 0.18, [0.75, 0.77, 0.8, 1]); }
  return (geos[kind] = b.one('white'));
}
const proj = [];
export function launch(kind, from, dir, speed, dmg, o = {}) {
  const mesh = new THREE.Mesh(projGeo(kind), MATS.white); mesh.position.copy(from); scene.add(mesh);
  const p = { kind, pos: from.clone(), vel: dir.clone().multiplyScalar(speed), dmg, mesh, life: 0, spin: kind === 'knife', keep: o.keep ?? 0.65, poise: o.poise ?? 12, from: o.from || from.clone() };
  proj.push(p); orient(p); return p;
}
const la = new THREE.Vector3();
function orient(p) { la.copy(p.pos).add(p.vel); p.mesh.lookAt(la); if (p.spin) p.mesh.rotateX(p.life * 22); }
function remove(i) { const p = proj[i]; scene.remove(p.mesh); proj.splice(i, 1); }
// leave the shaft lying where it came down, if it survived
function strand(p, x, y, z) {
  if (Math.random() > p.keep) return;
  const t = p.kind === 'knife' ? 'throwknife' : p.kind;   // arrows, bolts and javelins are their own items
  G.inv?.dropGround(mkItem(t, { q: 1 }), x, z, y);
}
const A = new THREE.Vector3(), Bv = new THREE.Vector3(), H = new THREE.Vector3(), SD = new THREE.Vector3();
function hitTargets(p, a, b) {
  const segLen = a.distanceTo(b);
  const steps = Math.max(1, Math.ceil(segLen / 0.2));
  SD.subVectors(b, a);
  let best = null, bestT = Infinity;
  let bestWeak = null, bestWeakT = Infinity;
  for (const z of G.targets()) {
    if (z.dead || (z === G.boss && !z.active)) continue;
    if (z.sphere) {
      // Exact 3D spherical weak spot (e.g. Vaskhar's scarred underside belly)
      if (z.normal && segLen > 1e-5 && SD.dot(z.normal) >= -0.12 * segLen) continue;
      const r = z.rad || 0.45, r2 = r * r;
      if (Math.abs(z.pos.x - a.x) > 6 + r && Math.abs(z.pos.x - b.x) > 6 + r) continue;
      if (Math.abs(z.pos.z - a.z) > 6 + r && Math.abs(z.pos.z - b.z) > 6 + r) continue;
      // Closest point on segment [a, b] to sphere center z.pos
      const t = segLen > 1e-6 ? Math.max(0, Math.min(1, ((z.pos.x - a.x) * SD.x + (z.pos.y - a.y) * SD.y + (z.pos.z - a.z) * SD.z) / (segLen * segLen))) : 0;
      H.lerpVectors(a, b, t);
      if (H.distanceToSquared(z.pos) <= r2 && t < bestWeakT) {
        bestWeakT = t;
        bestWeak = { z, at: H.clone(), t };
      }
      continue;
    }
    const zx = z.pos.x, zz = z.pos.z, top = z.numY ? z.numY - 0.05 : 1.85 * (z.rig?.scale || 1), r = (z.rad || 0.4) + 0.12;
    if (Math.abs(zx - a.x) > 6 + r && Math.abs(zx - b.x) > 6 + r) continue;
    if (Math.abs(zz - a.z) > 6 + r && Math.abs(zz - b.z) > 6 + r) continue;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (t >= bestT) break;
      H.lerpVectors(a, b, t);
      if (H.y < z.y + 0.05 || H.y > z.y + top) continue;
      if ((H.x - zx) * (H.x - zx) + (H.z - zz) * (H.z - zz) < r * r) {
        bestT = t;
        best = { z, at: H.clone(), t };
        break;
      }
    }
  }
  if (bestWeak) {
    // Allow a precise weak-spot hit to beat an overlapping coarse body/hips cylinder on the same boss
    if (!best || bestWeakT <= bestT) return bestWeak;
    const sameBoss = bestWeak.z.d && (best.z === bestWeak.z.d || best.z.d === bestWeak.z.d);
    if (sameBoss && (best.z === bestWeak.z.d || best.z.part === 'hips' || bestWeakT <= bestT + 0.35)) return bestWeak;
  }
  return best;
}
export function updateRanged(dt) {
  for (let i = proj.length - 1; i >= 0; i--) {
    const p = proj[i]; p.life += dt;
    if (p.life > 5) { remove(i); continue; }
    A.copy(p.pos);
    p.vel.y -= GRAV * dt * (p.kind === 'knife' ? 1.2 : 1);
    Bv.copy(p.pos).addScaledVector(p.vel, dt);
    // creatures first, then the world (colliders, cave rock, and ground/cave floor)
    const h = hitTargets(p, A, Bv);
    const inC = inCaveAt(A.x, A.z, A.y - 0.9);
    let f = rayCast(A.x, A.y, A.z, Bv.x, Bv.y, Bv.z);
    if (inC) {
      const cf = caveRay(A.x, A.y, A.z, Bv.x, Bv.y, Bv.z);
      if (cf < f) {
        const hx = lerp(A.x, Bv.x, cf), hy = lerp(A.y, Bv.y, cf), hz = lerp(A.z, Bv.z, cf);
        if (surfaceH(hx, hz) > hy + 0.2) f = cf;
      }
    }
    const gy = groundH(Bv.x, Bv.z, Bv.y);
    let tf = 1;
    if (Bv.y < gy && (gy - Bv.y < 3.5 || (!inC && A.y >= gy - 0.5))) {
      for (let k = 1; k <= 6; k++) {
        const t = k / 6, sy = lerp(A.y, Bv.y, t), sgy = groundH(lerp(A.x, Bv.x, t), lerp(A.z, Bv.z, t), sy);
        if (sy < sgy && (sgy - sy < 3.5 || (!inC && A.y >= sgy - 0.5))) { tf = t; break; }
      }
    }
    const wf = Math.min(f, tf);
    if (h && (wf >= 1 || h.at.distanceTo(A) <= A.distanceTo(Bv) * wf)) { strike(p, h.z, h.at); remove(i); continue; }
    if (wf < 1) {
      H.lerpVectors(A, Bv, wf);
      sfx.thunk(); emitNoise(H.x, H.z, 7, 'shot', H.y, inCaveAt(H.x, H.z, H.y - 0.9));
      strand(p, H.x - p.vel.x * 0.01, H.y, H.z - p.vel.z * 0.01);
      remove(i); continue;
    }
    p.pos.copy(Bv); p.mesh.position.copy(Bv); orient(p);
    if (p.life > 0.05 && p.life < 0.2) sfx.zip && Math.random() < 0.15 && sfx.zip(p.pos);
  }
}
function strike(p, z, at) {
  const P = G.player, sc = z.rig?.scale || 1, b = G.bonuses ? G.bonuses() : { rangedDmgMul: 0, critChance: 0, killHeal: 0 };
  const head = !z.numY && (z.type === 'boss' ? at.y > z.y + 2.25 : at.y > z.y + 1.52 * sc);
  const unaware = !z.alert && z.type !== 'boss';
  let dmg = p.dmg * (head ? 2.2 : 1) * (unaware ? 1.6 : 1) * (0.92 + Math.random() * 0.16);
  const crit = b.critChance > 0 && Math.random() < b.critChance;
  if (crit) { dmg *= 1.65; G.sparks && G.sparks(at.x, at.y, at.z, 10); }
  const wasDead = z.dead;
  z.takeHit(dmg, p.poise, { x: p.from.x, z: p.from.z }, { head, crit, ranged: true });
  if (!wasDead && z.dead && b.killHeal > 0) P.hp = Math.min(P.maxHp, P.hp + b.killHeal);
  emitNoise(z.pos.x, z.pos.z, 9, 'shot', z.y, inCaveAt(z.pos.x, z.pos.z, z.y));
  if (Math.random() < 0.5) strand(p, z.pos.x + (Math.random() - 0.5), z.y, z.pos.z + (Math.random() - 0.5));
  G.hitStop = Math.max(G.hitStop || 0, 0.03);
}
export function clearProjectiles() { for (let i = proj.length - 1; i >= 0; i--) remove(i); }

// ---------------- aiming: whatever sits under the crosshair ----------------
const cdir = new THREE.Vector3(), cpos = new THREE.Vector3(), tmp = new THREE.Vector3();
export function aimPoint(maxD = 170) {
  camera.getWorldDirection(cdir); cpos.copy(camera.position);
  let best = maxD;
  const startInCave = !!(G.inCave || inCaveAt(cpos.x, cpos.z, cpos.y - 0.9));
  // the world (colliders + underground cave rock)
  for (let d = 0; d < maxD; d += 20) {
    const e = Math.min(maxD, d + 20);
    const ax = cpos.x + cdir.x * d, ay = cpos.y + cdir.y * d, az = cpos.z + cdir.z * d;
    const bx = cpos.x + cdir.x * e, by = cpos.y + cdir.y * e, bz = cpos.z + cdir.z * e;
    const f = rayCast(ax, ay, az, bx, by, bz);
    let hitD = f < 1 ? d + (e - d) * f : maxD;
    const d0 = d === 0 ? Math.min(1.5, e) : d;
    if (d0 < e) {
      const cx0 = cpos.x + cdir.x * d0, cy0 = cpos.y + cdir.y * d0, cz0 = cpos.z + cdir.z * d0;
      if (startInCave || inCaveAt(cx0, cz0, cy0 - 0.9)) {
        const cf = caveRay(cx0, cy0, cz0, bx, by, bz);
        if (cf < 1) {
          const cd = d0 + (e - d0) * cf;
          const hx = cpos.x + cdir.x * cd, hy = cpos.y + cdir.y * cd, hz = cpos.z + cdir.z * cd;
          if (surfaceH(hx, hz) > hy + 0.2) hitD = Math.min(hitD, cd);
        }
      }
    }
    if (hitD < maxD) { best = hitD; break; }
  }
  for (let d = 1; d < best; d += 1.5) {
    tmp.copy(cpos).addScaledVector(cdir, d);
    const gy = groundH(tmp.x, tmp.z, tmp.y);
    if (tmp.y < gy && gy - tmp.y < 3.5) { best = d; break; }
  }
  // creatures along the line
  const hl2 = cdir.x * cdir.x + cdir.z * cdir.z;
  for (const z of G.targets()) {
    if (z.dead || (z === G.boss && !z.active)) continue;
    if (z.sphere) {
      if (z.normal && cdir.dot(z.normal) >= -0.12) continue;
      const vx = z.pos.x - cpos.x, vy = z.pos.y - cpos.y, vz = z.pos.z - cpos.z;
      const tt = vx * cdir.x + vy * cdir.y + vz * cdir.z;
      if (tt < 1 || tt > best) continue;
      tmp.copy(cpos).addScaledVector(cdir, tt);
      const r = (z.rad || 0.45) + 0.08;
      if (tmp.distanceToSquared(z.pos) < r * r) best = Math.min(best, tt);
      continue;
    }
    const top = z.numY ? z.numY : 1.85 * (z.rig?.scale || 1), r = (z.rad || 0.4) + 0.15;
    const vx = z.pos.x - cpos.x, vz = z.pos.z - cpos.z;
    const tt = hl2 > 1e-6 ? (vx * cdir.x + vz * cdir.z) / hl2 : (cdir.y !== 0 ? (z.y + top * 0.5 - cpos.y) / cdir.y : -1);
    if (tt < 1 || tt > best) continue;
    tmp.copy(cpos).addScaledVector(cdir, tt);
    if (Math.hypot(tmp.x - z.pos.x, tmp.z - z.pos.z) < r && tmp.y > z.y && tmp.y < z.y + top) best = Math.min(best, tt);
  }
  return cpos.clone().addScaledVector(cdir, best);
}
// launch direction from 'from' that drops onto 'to' (aim high to make up for the arc)
export function solveDir(from, to, speed, g = GRAV) {
  const dx = to.x - from.x, dz = to.z - from.z, dh = Math.hypot(dx, dz), t = speed > 0 ? dh / speed : 0;
  const dy = to.y - from.y + 0.5 * g * t * t;
  const v = new THREE.Vector3(dx, dy, dz);
  if (v.lengthSq() < 1e-10) v.set(0, 0, 1);
  return v.normalize();
}

// ---------------- the bow in the hand: the string pulls back as it is drawn ----------------
let _strGeo = null;
function strGeo() {
  if (_strGeo) return _strGeo;
  const sb = new Builder(1e6);
  sb.box('white', 0, 0, 0.5, 0.005, 0.005, 1, 0, { col: [0.88, 0.86, 0.8, 1], seg: 9, uvs: 9 });
  return (_strGeo = sb.one('white'));
}
export function bowMesh(t) {
  const L = t === 'warbow' ? 0.86 : 0.68;
  const g = new THREE.Group(), wood = new THREE.Mesh(itemGeo(t, true), MATS.white); g.add(wood);
  const sg = strGeo(), s1 = new THREE.Mesh(sg, MATS.white), s2 = new THREE.Mesh(sg, MATS.white); g.add(s1, s2);
  const arrow = new THREE.Mesh(projGeo('arrow'), MATS.white); g.add(arrow); arrow.visible = false;
  const tipA = new THREE.Vector3(0, 0.13, L), tipB = new THREE.Vector3(0, 0.13, -L), nock = new THREE.Vector3(), nockW = new THREE.Vector3();
  g.userData.setDraw = (k, nocked) => {
    nock.set(0, 0.13 + 0.5 * k, 0);
    nockW.copy(nock).applyMatrix4(g.matrixWorld);
    for (const [s, tip] of [[s1, tipA], [s2, tipB]]) { s.position.copy(tip); s.lookAt(nockW); s.scale.set(1, 1, tip.distanceTo(nock)); }
    arrow.visible = nocked; arrow.position.set(0.012, nock.y - 0.66, 0); arrow.rotation.set(Math.PI / 2, 0, 0);
  };
  // the strings aim in world space, so the group needs a world matrix before the first draw
  g.userData.setDraw(0, false);
  return g;
}
