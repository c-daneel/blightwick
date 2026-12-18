// Subterranean Mine Creatures & Progression Boss #2: The Ossuary Sovereign.
// Implements Cave Rats, Stone Silverfish, Giant Cave Centipedes (10-segment kinematic chain),
// and The Ossuary Sovereign (38-bone live-rearranging skeletal boss with 4 anatomical forms).
import { THREE, G, clamp, lerp, smooth, damp, dampA, wrapA, msg, rng, claimBossBar, releaseBossBar, syncBossBars } from './core.js';
import { scene, psx, TEX, addLight } from './gfx.js';
import { W, CAVES, moveCircle, rayCast, caveRay, sameRealm } from './world.js';
import { P, CAM, hurtPlayer, bonuses } from './player.js';
import { ITEMS, mkItem, addTo } from './items.js';
import { sfx } from './audio.js';
import { FX, addCorpse, slain, markSlain } from './monsters_lib.js';

// ---------------- underground materials & geometry helpers ----------------
let MAT = null;
function getMat() {
  if (!MAT) {
    MAT = psx(TEX.white, {});
    MAT.uniforms.uSunMul.value = 0.14;
  }
  return MAT;
}

const _m4 = new THREE.Matrix4(), _nm = new THREE.Matrix3();
const _v = new THREE.Vector3(), _n = new THREE.Vector3();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _sc = new THREE.Vector3(), _tr = new THREE.Vector3();

// Merge colored Three.js primitives into one single-drawcall BufferGeometry with 4-float vertex color.
// Alpha > 1.5 (e.g. 2) renders as emissive glow in psx shader!
function mergeParts(parts) {
  const pos = [], nrm = [], uv = [], col = [], idx = [];
  let base = 0;
  for (const p of parts) {
    const g = p.geo;
    const gp = g.attributes.position, gn = g.attributes.normal, gu = g.attributes.uv;
    const t = p.pos || [0, 0, 0], r = p.rot || [0, 0, 0], s = p.scale || [1, 1, 1];
    _m4.compose(_tr.set(t[0], t[1], t[2]), _q.setFromEuler(_e.set(r[0], r[1], r[2])), _sc.set(s[0], s[1], s[2]));
    _nm.getNormalMatrix(_m4);
    const c = p.col || [0.8, 0.8, 0.8, 1];
    const alpha = c[3] ?? 1;
    const isGlow = alpha > 1.5;
    const shAmt = p.shade ?? 0.14;
    for (let i = 0; i < gp.count; i++) {
      _v.fromBufferAttribute(gp, i).applyMatrix4(_m4);
      _n.fromBufferAttribute(gn, i).applyMatrix3(_nm).normalize();
      pos.push(_v.x, _v.y, _v.z);
      nrm.push(_n.x, _n.y, _n.z);
      uv.push(gu ? gu.getX(i) : 0, gu ? gu.getY(i) : 0);
      const k = isGlow ? 1 : (1 - shAmt * 0.45 + shAmt * clamp(_n.y * 0.5 + 0.5, 0, 1));
      col.push(c[0] * k, c[1] * k, c[2] * k, alpha);
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base);
    } else {
      for (let i = 0; i < gp.count; i++) idx.push(i + base);
    }
    base += gp.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

const PR = {};
function prim() {
  if (!PR.box) {
    PR.box = new THREE.BoxGeometry(1, 1, 1);
    PR.cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 7);
    PR.cylT = new THREE.CylinderGeometry(0.28, 0.5, 1, 7);
    PR.cone = new THREE.ConeGeometry(0.5, 1, 6);
    PR.ico = new THREE.IcosahedronGeometry(0.5, 1);
    PR.ico0 = new THREE.IcosahedronGeometry(0.5, 0);
    PR.oct = new THREE.OctahedronGeometry(0.5, 0);
  }
  return PR;
}

// ---------------- underground safety helpers ----------------
function safeFloor(mine, x, z, y) {
  if (!mine || !mine.floorAt) return y;
  const f = mine.floorAt(x, z, y + 0.6);
  return f !== null && Number.isFinite(f) ? f : y;
}

function mineLOS(mine, ax, ay, az, bx, by, bz) {
  if (rayCast(ax, ay, az, bx, by, bz) < 0.96) return false;
  if (CAVES.length && caveRay(ax, ay, az, bx, by, bz, 0.02) < 0.96) return false;
  return true;
}

function sdfClear(mine, x, y, z, rad) {
  if (!mine || typeof mine.sdf !== 'function') return true;
  return mine.sdf(x, y + 0.8, z) < -rad * 0.3;
}

// Sub-stepped underground movement (<= 0.25m steps) with moveCircle + mine.sdf validation
const _mref = { x: 0, z: 0 };
function substepMove(ent, vx, vz, dt, h = 1.4) {
  const mx = vx * dt, mz = vz * dt;
  const dist = Math.hypot(mx, mz);
  if (dist < 1e-5) {
    moveCircle(ent.pos, ent.rad, ent.y, h);
    return { moved: 0, hitWall: false };
  }
  const steps = Math.min(16, Math.max(1, Math.ceil(dist / 0.24)));
  const sx = mx / steps, sz = mz / steps;
  const startX = ent.pos.x, startZ = ent.pos.z;
  const sdfFn = ent.mine && typeof ent.mine.sdf === 'function' ? ent.mine : null;
  let hitWall = false;
  const canStep = (x, z, curSdf) => {
    if (!sdfFn) return true;
    const ns = sdfFn.sdf(x, ent.y + 0.8, z);
    return ns < -ent.rad * 0.3 || ns < curSdf - 0.005;
  };
  for (let i = 0; i < steps; i++) {
    const ox = ent.pos.x, oz = ent.pos.z;
    const curSdf = sdfFn ? sdfFn.sdf(ox, ent.y + 0.8, oz) : -99;
    const nx = ox + sx, nz = oz + sz;
    if (canStep(nx, nz, curSdf)) {
      ent.pos.x = nx; ent.pos.z = nz;
    } else if (canStep(nx, oz, curSdf)) {
      ent.pos.x = nx; hitWall = true;
    } else if (canStep(ox, nz, curSdf)) {
      ent.pos.z = nz; hitWall = true;
    } else {
      hitWall = true;
      break;
    }
    _mref.x = ox; _mref.z = oz;
    const pushed = moveCircle(ent.pos, ent.rad, ent.y, h, _mref);
    if (pushed) hitWall = true;
    if (sdfFn) {
      const newSdf = sdfFn.sdf(ent.pos.x, ent.y + 0.8, ent.pos.z);
      if (newSdf > -ent.rad * 0.15 && newSdf >= curSdf - 0.005) {
        ent.pos.x = ox; ent.pos.z = oz;
        hitWall = true;
        break;
      }
    }
  }
  return { moved: Math.hypot(ent.pos.x - startX, ent.pos.z - startZ), hitWall };
}

function shovePlayer(x, y, z, r) {
  if (P.dead || Math.abs(P.y - y) >= 2.2) return;
  const dx = P.pos.x - x, dz = P.pos.z - z, d = Math.hypot(dx, dz);
  if (d < r && d > 1e-3) {
    P.pos.x = x + (dx / d) * r;
    P.pos.z = z + (dz / d) * r;
    moveCircle(P.pos, 0.36, P.y);
  }
}

function emitBits(x, y, z, floorY, n, col, spd = 3.2, size = 0.08, life = 0.85, col2 = col) {
  if (!FX.bits) return;
  const fl = floorY + 0.02;
  for (let i = 0; i < n; i++) {
    const p = FX.bits.emit(
      x, y, z,
      (Math.random() - 0.5) * spd,
      0.5 + Math.random() * spd * 0.85,
      (Math.random() - 0.5) * spd,
      life * (0.65 + Math.random() * 0.55),
      size, size * 0.75,
      col, col2, 1
    );
    if (p) p.fl = fl;
  }
}

function emitGlow(x, y, z, n, col0, col1, spd = 3.0, s0 = 0.20, s1 = 0.04, life = 0.55) {
  if (!FX.fire) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283;
    const sp = (0.3 + Math.random() * 0.7) * spd;
    FX.fire.emit(
      x, y, z,
      Math.cos(a) * sp,
      (Math.random() - 0.15) * spd * 0.9,
      Math.sin(a) * sp,
      life * (0.6 + Math.random() * 0.6),
      s0, s1,
      col0, col1, 0.95, 1.8
    );
  }
}

function emitSmoke(x, y, z, n, col = [0.32, 0.28, 0.26], r = 0.8, s0 = 0.35, s1 = 1.4, life = 0.95) {
  if (!FX.smoke) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, d = Math.random() * r;
    FX.smoke.emit(
      x + Math.cos(a) * d, y + 0.15, z + Math.sin(a) * d,
      Math.cos(a) * 1.1, 0.4 + Math.random() * 0.7, Math.sin(a) * 1.1,
      life * (0.7 + Math.random() * 0.5),
      s0, s1, col, col, 0.42, 1.5
    );
  }
}

function shake(amt) {
  if (typeof G.camShake === 'function') G.camShake(amt);
  else CAM.shake = Math.max(CAM.shake, amt);
}

function removeLight(l) {
  if (!l) return;
  l.on = false;
  const idx = G.lights.indexOf(l);
  if (idx >= 0) G.lights.splice(idx, 1);
}

function applyArmor(dmg, armor, o = {}) {
  const eff = clamp((armor || 0) * (1 - (o.ap || 0)), 0, 0.85);
  return Math.max(1, dmg * (1 - eff));
}

function safeAddItem(cont, key, opts = {}) {
  if (!ITEMS[key]) return;
  addTo(cont, mkItem(key, opts));
}

function makeCont(w, h, entries) {
  const cont = { w, h, items: [] };
  for (const e of entries) safeAddItem(cont, e.t, { q: e.q || 1, cond: e.cond ?? 100 });
  return cont;
}

const flat = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const playerAlive = () => !P.dead && G.mode === 'play';

// ---------------- subterranean projectiles (Venom Glob & Violet Bone-Spear) ----------------
const PROJ = [];
const GEO = {};

function getVenomGeo() {
  if (!GEO.venom) {
    const p = prim();
    GEO.venom = mergeParts([
      { geo: p.ico, scale: [0.34, 0.28, 0.42], col: [0.58, 0.96, 0.18, 2] },
      { geo: p.ico0, pos: [0, 0, -0.18], scale: [0.22, 0.20, 0.30], col: [0.85, 0.78, 0.15, 2] },
    ]);
  }
  return GEO.venom;
}

function getBoneSpearGeo() {
  if (!GEO.bonespear) {
    const p = prim();
    GEO.bonespear = mergeParts([
      { geo: p.cyl, pos: [0, 0, -0.1], rot: [Math.PI / 2, 0, 0], scale: [0.09, 1.05, 0.09], col: [0.86, 0.82, 0.72, 1] },
      { geo: p.cone, pos: [0, 0, 0.56], rot: [Math.PI / 2, 0, 0], scale: [0.16, 0.44, 0.16], col: [0.76, 0.36, 1.0, 2] },
      { geo: p.oct, pos: [0, 0, 0.32], scale: [0.18, 0.18, 0.22], col: [0.88, 0.58, 1.0, 2] },
      { geo: p.cone, pos: [0, 0, -0.68], rot: [-Math.PI / 2, 0, 0], scale: [0.11, 0.22, 0.11], col: [0.74, 0.70, 0.62, 1] },
    ]);
  }
  return GEO.bonespear;
}

const _pA = new THREE.Vector3(), _pB = new THREE.Vector3(), _pL = new THREE.Vector3();

function spawnProj(kind, mine, from, dir, speed, dmg, opts = {}) {
  const geo = kind === 'venom' ? getVenomGeo() : getBoneSpearGeo();
  const mesh = new THREE.Mesh(geo, getMat());
  mesh.position.copy(from);
  _pL.copy(from).add(dir);
  mesh.lookAt(_pL);
  scene.add(mesh);
  const p = {
    kind, mine,
    pos: from.clone(),
    vel: dir.clone().normalize().multiplyScalar(speed),
    dmg,
    bleed: opts.bleed ?? 0.25,
    infect: opts.infect ?? 0,
    heavy: !!opts.heavy,
    grav: opts.grav ?? (kind === 'venom' ? 3.4 : 0.4),
    rad: kind === 'venom' ? 0.52 : 0.58,
    mesh,
    life: 0,
    maxLife: opts.maxLife ?? 3.2,
    trailT: 0,
    src: opts.src || from.clone(),
  };
  PROJ.push(p);
  return p;
}

function removeProj(i) {
  const p = PROJ[i];
  scene.remove(p.mesh);
  PROJ.splice(i, 1);
}

function updateProjectiles(dt) {
  for (let i = PROJ.length - 1; i >= 0; i--) {
    const p = PROJ[i];
    p.life += dt;
    if (p.life > p.maxLife || (p.mine && !CAVES.includes(p.mine))) {
      removeProj(i);
      continue;
    }
    _pA.copy(p.pos);
    p.vel.y -= p.grav * dt;
    _pB.copy(p.pos).addScaledVector(p.vel, dt);

    // Check cavern walls & colliders FIRST so projectiles cannot pierce rock/pillars
    let wf = rayCast(_pA.x, _pA.y, _pA.z, _pB.x, _pB.y, _pB.z);
    if (CAVES.length) {
      const cf = caveRay(_pA.x, _pA.y, _pA.z, _pB.x, _pB.y, _pB.z, 0.04);
      if (cf < wf) wf = cf;
    }
    if (wf >= 1 && p.mine?.sdf && p.mine.sdf(_pB.x, _pB.y, _pB.z) > -0.06) wf = 0.99;

    // Check player hit (stepped along segment, only BEFORE wall/rock hit wf!)
    if (playerAlive()) {
      const steps = Math.max(1, Math.ceil(_pA.distanceTo(_pB) / 0.22));
      let hitP = false;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        if (u > wf) break;
        _pL.lerpVectors(_pA, _pB, u);
        if (_pL.y >= P.y - 0.1 && _pL.y <= P.y + 1.85 && flat(_pL.x, _pL.z, P.pos.x, P.pos.z) < p.rad) {
          hitP = true;
          break;
        }
      }
      if (hitP) {
        const res = hurtPlayer(p.dmg, { x: p.src.x, z: p.src.z }, { heavy: p.heavy, bleed: p.bleed, infect: p.infect });
        if (res !== 'dodge') {
          const fl = safeFloor(p.mine, _pL.x, _pL.z, P.y);
          if (p.kind === 'venom') {
            emitBits(_pL.x, _pL.y, _pL.z, fl, 10, [0.55, 0.9, 0.18], 3.5, 0.08, 0.7);
            sfx.flesh(false);
          } else {
            emitGlow(_pL.x, _pL.y, _pL.z, 12, [0.82, 0.45, 1.0], [0.45, 0.12, 0.85], 3.6, 0.22, 0.04, 0.5);
            emitBits(_pL.x, _pL.y, _pL.z, fl, 8, [0.85, 0.80, 0.70], 3.6, 0.07, 0.65);
            sfx.flesh(true);
          }
          removeProj(i);
          continue;
        }
      }
    }

    if (wf < 1) {
      _pL.lerpVectors(_pA, _pB, wf);
      const fl = safeFloor(p.mine, _pL.x, _pL.z, _pL.y);
      if (p.kind === 'venom') {
        emitBits(_pL.x, _pL.y, _pL.z, fl, 8, [0.55, 0.9, 0.18], 2.8, 0.07, 0.65);
      } else {
        emitGlow(_pL.x, _pL.y, _pL.z, 8, [0.76, 0.36, 1.0], [0.35, 0.1, 0.7], 2.8, 0.18, 0.03, 0.4);
        emitBits(_pL.x, _pL.y, _pL.z, fl, 6, [0.84, 0.78, 0.68], 2.6, 0.06, 0.55);
        sfx.thunk();
      }
      removeProj(i);
      continue;
    }

    p.pos.copy(_pB);
    p.mesh.position.copy(_pB);
    _pL.copy(_pB).add(p.vel);
    p.mesh.lookAt(_pL);
    if (p.kind === 'bonespear') p.mesh.rotateZ(p.life * 10);

    p.trailT -= dt;
    if (p.trailT <= 0) {
      p.trailT = 0.045;
      if (p.kind === 'venom') {
        const fl = safeFloor(p.mine, _pB.x, _pB.z, _pB.y);
        emitBits(_pB.x, _pB.y, _pB.z, fl, 1, [0.55, 0.92, 0.2], 0.8, 0.05, 0.4);
      } else {
        emitGlow(_pB.x, _pB.y, _pB.z, 1, [0.78, 0.42, 1.0], [0.42, 0.15, 0.85], 0.9, 0.14, 0.02, 0.28);
      }
    }
  }
}

// =========================================================================
// 1. CAVE RAT (Pack of 2-4 per 'rat' spot)
// =========================================================================
function ratGeos() {
  if (GEO.rat) return GEO.rat;
  const p = prim();
  const fur = [0.38, 0.34, 0.30, 1], furD = [0.27, 0.24, 0.21, 1], belly = [0.46, 0.42, 0.37, 1], pink = [0.56, 0.40, 0.38, 1];
  GEO.rat = {
    body: mergeParts([
      { geo: p.ico, pos: [0, 0.16, -0.02], scale: [0.28, 0.24, 0.46], col: fur },
      { geo: p.ico, pos: [0, 0.20, -0.08], scale: [0.24, 0.20, 0.34], col: furD },
      { geo: p.ico, pos: [0, 0.11, 0.02], scale: [0.23, 0.14, 0.36], col: belly },
    ]),
    head: mergeParts([
      { geo: p.ico, pos: [0, 0.02, 0.08], scale: [0.18, 0.15, 0.22], col: fur },
      { geo: p.cone, pos: [0, -0.01, 0.22], rot: [Math.PI / 2, 0, 0], scale: [0.13, 0.18, 0.11], col: furD },
      { geo: p.ico0, pos: [0, -0.01, 0.31], scale: [0.045, 0.04, 0.045], col: pink },
      // glowing red eyes (alpha = 2)
      { geo: p.ico0, pos: [-0.068, 0.04, 0.14], scale: [0.04, 0.04, 0.04], col: [1.0, 0.16, 0.10, 2] },
      { geo: p.ico0, pos: [0.068, 0.04, 0.14], scale: [0.04, 0.04, 0.04], col: [1.0, 0.16, 0.10, 2] },
    ]),
    ear: mergeParts([
      { geo: p.cyl, rot: [Math.PI / 2, 0, 0], scale: [0.09, 0.02, 0.10], col: pink },
    ]),
    leg: mergeParts([
      { geo: p.cylT, pos: [0, -0.07, 0], scale: [0.06, 0.15, 0.06], col: furD },
      { geo: p.box, pos: [0, -0.14, 0.03], scale: [0.045, 0.025, 0.08], col: pink },
    ]),
    tail: mergeParts([
      { geo: p.cylT, pos: [0, 0, -0.10], rot: [-Math.PI / 2, 0, 0], scale: [0.048, 0.22, 0.048], col: pink },
    ]),
  };
  return GEO.rat;
}

class CaveRat {
  constructor(mine, x, y, z, home, pack, r) {
    this.mine = mine;
    this.home = home;
    this.pack = pack;
    this.type = 'rat';
    this.name = 'Cave Rat';
    this.monster = true;
    this.hp = this.maxHp = 135;
    this.poise = 22;
    this.dmg = 22;
    this.armor = 0.14;
    this.rad = 0.28;
    this.run = 5.8 + (r() - 0.5) * 0.6;
    this.numY = 0.55;
    this.lockY = 0.30;
    this.y = safeFloor(mine, x, z, y);
    this.pos = new THREE.Vector3(x, this.y, z);
    this.yaw = r() * 6.283;
    this.vx = 0; this.vz = 0;
    this.dead = false; this.active = true; this.alert = false;
    this.state = 'idle'; this.stT = 0; this.cd = 0.6 + r() * 0.6;
    this.poiseAcc = 0; this.wt = r() * 2.5; this.phase = r() * 6.28;
    this.flank = r() < 0.5 ? 1 : -1;
    this.lastHit = -1;
    this.scale = 0.92 + r() * 0.22;
    this.deathT = 0;
    this.corpseOwned = false;
    this.corpse = null;
    this.buildRig();
  }

  buildRig() {
    const g = ratGeos(), mat = getMat();
    this.root = new THREE.Group();
    this.root.scale.setScalar(this.scale);
    this.body = new THREE.Mesh(g.body, mat);
    this.root.add(this.body);

    this.head = new THREE.Group();
    this.head.position.set(0, 0.17, 0.18);
    this.head.add(new THREE.Mesh(g.head, mat));
    this.earL = new THREE.Mesh(g.ear, mat); this.earL.position.set(-0.08, 0.09, 0.04); this.earL.rotation.set(0.2, 0.3, 0.45);
    this.earR = new THREE.Mesh(g.ear, mat); this.earR.position.set(0.08, 0.09, 0.04); this.earR.rotation.set(0.2, -0.3, -0.45);
    this.head.add(this.earL, this.earR);
    this.body.add(this.head);

    this.legs = [];
    const legPos = [[-0.10, 0.14, 0.12], [0.10, 0.14, 0.12], [-0.11, 0.14, -0.14], [0.11, 0.14, -0.14]];
    for (const lp of legPos) {
      const lm = new THREE.Mesh(g.leg, mat);
      lm.position.set(lp[0], lp[1], lp[2]);
      this.body.add(lm);
      this.legs.push(lm);
    }

    // 3-segment whipping tail
    this.tail = [];
    let par = this.body;
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, i === 0 ? 0.13 : 0, i === 0 ? -0.22 : -0.19);
      const m = new THREE.Mesh(g.tail, mat);
      const s = 1 - i * 0.22;
      m.scale.set(s, s, 1);
      seg.add(m);
      par.add(seg);
      this.tail.push(seg);
      par = seg;
    }

    scene.add(this.root);
    this.rig = {
      scale: this.scale,
      dispose: () => { scene.remove(this.root); },
    };
    this.root.position.set(this.pos.x, this.y, this.pos.z);
    this.root.rotation.y = this.yaw;
  }

  takeHit(dmg, poise, from, o = {}) {
    if (this.dead || G.t === this.lastHit) return;
    this.lastHit = G.t;
    const d = applyArmor(dmg, this.armor, o);
    this.hp -= d;
    G.spawnDmg?.(this, d, { crit: o.back || o.head || o.crit, label: o.crit ? 'Crit' : '' });
    emitBits(this.pos.x, this.y + 0.22, this.pos.z, this.y, 7, [0.48, 0.08, 0.07], 3.2, 0.06, 0.7);
    sfx.flesh(o.heavy);
    this.alert = true;
    if (this.pack) this.pack.alert = true;
    if (this.hp <= 0) { this.die(); return; }
    this.poiseAcc += poise;
    const dx = this.pos.x - from.x, dz = this.pos.z - from.z, len = Math.hypot(dx, dz) || 1;
    if (this.poiseAcc >= this.poise) {
      this.poiseAcc = 0;
      this.state = 'stagger'; this.stT = 0; this.stDur = 0.38;
      this.vx = (dx / len) * 5.2; this.vz = (dz / len) * 5.2;
    } else {
      // Flees briefly when hit
      this.state = 'flee'; this.stT = 0; this.stDur = 0.72 + Math.random() * 0.35;
      this.vx = (dx / len) * this.run * 0.9; this.vz = (dz / len) * this.run * 0.9;
    }
  }

  die() {
    this.dead = true; this.active = false; this.state = 'dead'; this.stT = 0; this.hp = 0;
    this.vx = this.vz = 0;
    sfx.zip?.(this.pos);
    emitBits(this.pos.x, this.y + 0.2, this.pos.z, this.y, 12, [0.46, 0.07, 0.06], 3.4, 0.06, 0.8);
    // Occasional rawmeat or rag drop via underground-safe corpse
    if (Math.random() < 0.48) {
      const key = Math.random() < 0.55 ? 'rawmeat' : 'rag';
      const cont = makeCont(3, 3, [{ t: key, q: 1, cond: 75 + Math.random() * 25 }]);
      if (cont.items.length) {
        this.corpse = addCorpse(this.pos.x, this.y, this.pos.z, 'Cave Rat', cont, this.rig, false);
        this.corpseOwned = true;
      }
    }
  }

  dispose(force = false) {
    if (force && this.corpse) {
      const ci = G.corpses.indexOf(this.corpse);
      if (ci >= 0) G.corpses.splice(ci, 1);
      this.corpse = null;
    }
    if (force || !this.corpseOwned) this.rig.dispose();
  }

  update(dt) {
    this.stT += dt;
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz), dy = Math.abs(P.y - this.y);
    const vis = d <= 75 && sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 20);
    this.root.visible = vis;
    if (this.dead) {
      if (this.deathT < 1) {
        this.deathT = Math.min(1, this.deathT + dt * 3.5);
        this.root.position.set(this.pos.x, this.y, this.pos.z);
        this.root.rotation.set(0, this.yaw, this.deathT * 1.45);
      }
      this.pos.y = this.y;
      return;
    }
    if (!vis) {
      if (this.alert) { this.alert = false; this.state = 'idle'; if (this.pack) this.pack.alert = false; }
      return;
    }
    const pv = playerAlive();
    const toP = Math.atan2(dx, dz);

    // Underground vertical-checked aggro
    if (!this.alert && pv && dy < 4.5) {
      const r = 12 * (P.crouch ? 0.55 : 1) * (P.torchLit ? 1.25 : 1) * (1 + bonuses().stealthMul);
      if (d < r && mineLOS(this.mine, this.pos.x, this.y + 0.65, this.pos.z, P.pos.x, P.y + 1.0, P.pos.z)) {
        this.alert = true;
        if (this.pack) this.pack.alert = true;
        sfx.zip?.(this.pos);
      }
    }
    if (this.pack?.alert && !this.alert && pv && dy < 4.5 && d < 16 && mineLOS(this.mine, this.pos.x, this.y + 0.65, this.pos.z, P.pos.x, P.y + 1.0, P.pos.z)) this.alert = true;
    if (!pv && this.pack) this.pack.alert = false;
    if ((!pv || dy > 8 || d > 26) && this.alert && this.state !== 'stagger') {
      this.alert = false; this.state = 'idle';
      if (this.pack) this.pack.alert = false;
    }

    this.cd -= dt;
    let tx = 0, tz = 0, spd = 0, face = null, manual = false;

    switch (this.state) {
      case 'idle': {
        if (this.alert) { this.state = 'chase'; this.stT = 0; break; }
        this.wt -= dt;
        if (this.wt <= 0) {
          this.wt = 1.2 + Math.random() * 2.4;
          const a = Math.random() * 6.283, r = Math.random() * Math.min(4.5, (this.home.r || 4) * 0.75);
          this.goal = [this.home.x + Math.cos(a) * r, this.home.z + Math.sin(a) * r];
          this.burst = 0.45 + Math.random() * 0.8;
        }
        if (this.goal && this.burst > 0) {
          this.burst -= dt;
          tx = this.goal[0] - this.pos.x; tz = this.goal[1] - this.pos.z;
          if (Math.hypot(tx, tz) < 0.35) this.goal = null;
          spd = 2.4;
        }
        break;
      }
      case 'chase': {
        if (!this.alert) { this.state = 'idle'; break; }
        face = toP;
        if (d < 1.9 && dy < 2.2 && this.cd <= 0) {
          this.state = 'bite'; this.stT = 0; this.hitDone = false;
          this.atkYaw = toP;
          sfx.zip?.(this.pos);
          break;
        }
        // Skittering flank approach
        const flankOff = d > 2.2 ? this.flank * 0.65 : 0;
        const a = toP + flankOff;
        tx = Math.sin(a); tz = Math.cos(a);
        spd = this.run * (d < 1.2 ? 0.5 : 1.0);
        if (this.stT > 1.4 && Math.random() < dt * 0.6) this.flank = -this.flank;
        break;
      }
      case 'bite': {
        manual = true;
        const wind = 0.20, leap = 0.22, end = 0.56;
        if (this.stT < wind) {
          if (this.stT < wind * 0.45) this.yaw = dampA(this.yaw, this.atkYaw, 14, dt);
          this.vx = damp(this.vx, 0, 12, dt); this.vz = damp(this.vz, 0, 12, dt);
        } else if (this.stT < wind + leap) {
          const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
          this.vx = fx * 8.4; this.vz = fz * 8.4;
          if (!this.hitDone && this.stT > wind + 0.08) {
            this.hitDone = true;
            if (d < this.rad + 1.0 && dy < 1.5 && Math.abs(wrapA(toP - this.yaw)) < 1.15) {
              const res = hurtPlayer(this.dmg, this.pos, { bleed: 0.28, infect: 0.06 });
              if (res === 'hit') sfx.flesh(false);
            }
          }
        } else {
          this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt);
        }
        if (this.stT >= end) {
          this.state = 'back'; this.stT = 0; this.stDur = 0.55 + Math.random() * 0.35;
          this.cd = 0.75 + Math.random() * 0.6;
          this.flank = Math.random() < 0.5 ? 1 : -1;
        }
        break;
      }
      case 'back':
      case 'flee': {
        const away = toP + Math.PI + this.flank * 0.45;
        tx = Math.sin(away); tz = Math.cos(away);
        spd = this.run * (this.state === 'flee' ? 1.05 : 0.85);
        face = Math.atan2(tx, tz);
        if (this.stT > (this.stDur || 0.65)) { this.state = 'chase'; this.stT = 0; }
        break;
      }
      case 'stagger': {
        manual = true;
        this.vx = damp(this.vx, 0, 7, dt); this.vz = damp(this.vz, 0, 7, dt);
        if (this.stT > (this.stDur || 0.38)) { this.state = 'flee'; this.stT = 0; this.stDur = 0.65; }
        break;
      }
    }

    if (!manual) {
      const l = Math.hypot(tx, tz);
      const tvx = l > 1e-3 ? (tx / l) * spd : 0, tvz = l > 1e-3 ? (tz / l) * spd : 0;
      this.vx = damp(this.vx, tvx, 12, dt); this.vz = damp(this.vz, tvz, 12, dt);
      if (face === null && Math.hypot(this.vx, this.vz) > 0.25) face = Math.atan2(this.vx, this.vz);
      if (face !== null) this.yaw = dampA(this.yaw, face, 12, dt);
    }

    const mv = substepMove(this, this.vx, this.vz, dt, 0.6);
    if (mv.hitWall && (this.state === 'idle' || this.state === 'back' || this.state === 'flee')) {
      this.flank = -this.flank; this.goal = null;
    }
    this.y = damp(this.y, safeFloor(this.mine, this.pos.x, this.pos.z, this.y), 16, dt);
    this.pos.y = this.y;

    // Animate rat
    const sp = Math.hypot(this.vx, this.vz);
    this.phase += dt * (4 + sp * 3.6);
    const hop = this.state === 'bite' && this.stT >= 0.20 && this.stT < 0.42
      ? Math.sin(((this.stT - 0.20) / 0.22) * Math.PI) * 0.28
      : Math.abs(Math.sin(this.phase)) * 0.04 * clamp(sp / 4, 0, 1);

    this.root.position.set(this.pos.x, this.y + hop, this.pos.z);
    this.root.rotation.set(0, this.yaw, 0);
    this.body.rotation.x = this.state === 'bite' && this.stT < 0.20 ? 0.25 : Math.sin(this.phase) * 0.08 * clamp(sp / 4, 0, 1);
    this.head.rotation.y = Math.sin(G.t * 5.2 + this.phase * 0.3) * 0.14;
    this.head.rotation.x = this.state === 'bite' && this.stT >= 0.20 ? -0.18 : 0.05;
    const earTw = Math.sin(G.t * 14 + this.pos.x) > 0.75 ? 0.25 : 0;
    this.earL.rotation.z = 0.45 + earTw;
    this.earR.rotation.z = -0.45 - earTw;

    const stride = clamp(sp / 3.5, 0, 1.2);
    this.legs[0].rotation.x = Math.sin(this.phase) * 0.75 * stride;
    this.legs[1].rotation.x = Math.sin(this.phase + 0.5) * 0.75 * stride;
    this.legs[2].rotation.x = Math.sin(this.phase + Math.PI) * 0.75 * stride;
    this.legs[3].rotation.x = Math.sin(this.phase + Math.PI + 0.5) * 0.75 * stride;

    for (let i = 0; i < 3; i++) {
      this.tail[i].rotation.y = Math.sin(this.phase * 0.9 - i * 0.95) * (0.32 + i * 0.14);
      this.tail[i].rotation.x = i === 0 ? -0.18 : 0.08;
    }
  }
}

// =========================================================================
// 2. STONE SILVERFISH (Swarm of 3-4 per 'silverfish' spot)
// =========================================================================
function silverfishGeos() {
  if (GEO.silverfish) return GEO.silverfish;
  const p = prim();
  const pale = [0.68, 0.74, 0.82, 1], mid = [0.52, 0.58, 0.66, 1], dark = [0.34, 0.39, 0.46, 1], eye = [0.74, 0.94, 1.0, 2];
  GEO.silverfish = {
    head: mergeParts([
      { geo: p.ico, pos: [0, 0.09, 0], scale: [0.26, 0.14, 0.24], col: pale },
      { geo: p.box, pos: [0, 0.12, -0.02], scale: [0.27, 0.06, 0.16], col: mid },
      { geo: p.ico0, pos: [-0.08, 0.11, 0.09], scale: [0.038, 0.035, 0.038], col: eye },
      { geo: p.ico0, pos: [0.08, 0.11, 0.09], scale: [0.038, 0.035, 0.038], col: eye },
    ]),
    seg: mergeParts([
      { geo: p.ico, pos: [0, 0.09, 0], scale: [0.28, 0.14, 0.19], col: pale },
      { geo: p.box, pos: [0, 0.13, 0], scale: [0.26, 0.05, 0.15], col: mid },
      { geo: p.box, pos: [0, 0.06, 0], scale: [0.30, 0.04, 0.13], col: dark },
    ]),
    antenna: mergeParts([
      { geo: p.cylT, pos: [0, 0, 0.22], rot: [Math.PI / 2, 0, 0], scale: [0.022, 0.44, 0.022], col: pale },
    ]),
    leg: mergeParts([
      { geo: p.cylT, pos: [0.07, -0.04, 0], rot: [0, 0, -1.1], scale: [0.024, 0.16, 0.024], col: dark },
    ]),
    bristle: mergeParts([
      { geo: p.cylT, pos: [0, 0, -0.18], rot: [-Math.PI / 2, 0, 0], scale: [0.02, 0.36, 0.02], col: pale },
    ]),
  };
  return GEO.silverfish;
}

class Silverfish {
  constructor(mine, x, y, z, home, pack, r) {
    this.mine = mine;
    this.home = home;
    this.pack = pack;
    this.type = 'silverfish';
    this.name = 'Stone Silverfish';
    this.monster = true;
    this.hp = this.maxHp = 175;
    this.poise = 30;
    this.dmg = 26;
    this.armor = 0.36;
    this.rad = 0.30;
    this.run = 6.2 + (r() - 0.5) * 0.6;
    this.numY = 0.48;
    this.lockY = 0.26;
    this.y = safeFloor(mine, x, z, y);
    this.pos = new THREE.Vector3(x, this.y, z);
    this.yaw = r() * 6.283;
    this.vx = 0; this.vz = 0;
    this.dead = false; this.active = true; this.alert = false;
    this.state = 'idle'; this.stT = 0; this.cd = 0.5 + r() * 0.6;
    this.poiseAcc = 0; this.wt = r() * 2; this.phase = r() * 6.28;
    this.zigSign = r() < 0.5 ? 1 : -1; this.zigT = 0.4 + r() * 0.4;
    this.lastHit = -1;
    this.scale = 0.94 + r() * 0.20;
    this.deathT = 0;
    this.corpseOwned = false;
    this.corpse = null;
    this.buildRig();
  }

  buildRig() {
    const g = silverfishGeos(), mat = getMat();
    this.root = new THREE.Group();
    this.root.scale.setScalar(this.scale);

    // 7-segment tapering metallic carapace
    const widths = [0.95, 1.08, 1.02, 0.90, 0.74, 0.56, 0.38];
    const zOffs = [0.34, 0.21, 0.08, -0.05, -0.18, -0.30, -0.41];
    this.segs = [];
    this.legs = [];

    for (let i = 0; i < 7; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, 0, zOffs[i]);
      const m = new THREE.Mesh(i === 0 ? g.head : g.seg, mat);
      const w = widths[i];
      m.scale.set(w, 0.75 + w * 0.25, 1);
      seg.add(m);
      this.root.add(seg);
      this.segs.push(seg);

      // Twin sweeping antennae on head segment
      if (i === 0) {
        this.antL = new THREE.Mesh(g.antenna, mat);
        this.antL.position.set(-0.07, 0.09, 0.11);
        this.antR = new THREE.Mesh(g.antenna, mat);
        this.antR.position.set(0.07, 0.09, 0.11);
        seg.add(this.antL, this.antR);
      }
      // 6 tiny legs on segments 1, 2, 3
      if (i >= 1 && i <= 3) {
        const lL = new THREE.Mesh(g.leg, mat);
        lL.position.set(-0.12 * w, 0.07, 0);
        lL.scale.x = -1;
        const lR = new THREE.Mesh(g.leg, mat);
        lR.position.set(0.12 * w, 0.07, 0);
        seg.add(lL, lR);
        this.legs.push({ l: lL, r: lR, idx: i });
      }
      // 3 rear tail bristles on segment 6
      if (i === 6) {
        this.bristles = [];
        for (const ang of [-0.42, 0, 0.42]) {
          const br = new THREE.Mesh(g.bristle, mat);
          br.position.set(0, 0.06, -0.06);
          br.rotation.y = ang;
          seg.add(br);
          this.bristles.push(br);
        }
      }
    }

    scene.add(this.root);
    this.rig = {
      scale: this.scale,
      dispose: () => { scene.remove(this.root); },
    };
    this.root.position.set(this.pos.x, this.y, this.pos.z);
    this.root.rotation.y = this.yaw;
  }

  takeHit(dmg, poise, from, o = {}) {
    if (this.dead || G.t === this.lastHit) return;
    this.lastHit = G.t;
    const d = applyArmor(dmg, this.armor, o);
    this.hp -= d;
    G.spawnDmg?.(this, d, { crit: o.back || o.head || o.crit, label: o.crit ? 'Crit' : '' });
    emitBits(this.pos.x, this.y + 0.18, this.pos.z, this.y, 8, [0.58, 0.65, 0.74], 3.5, 0.06, 0.75);
    if (Math.random() < 0.5) sfx.clang(); else sfx.flesh(o.heavy);
    this.alert = true;
    if (this.pack) this.pack.alert = true;
    if (this.hp <= 0) { this.die(); return; }
    this.poiseAcc += poise;
    if (this.poiseAcc >= this.poise) {
      this.poiseAcc = 0;
      this.state = 'stagger'; this.stT = 0; this.stDur = 0.42;
      const dx = this.pos.x - from.x, dz = this.pos.z - from.z, len = Math.hypot(dx, dz) || 1;
      this.vx = (dx / len) * 5.0; this.vz = (dz / len) * 5.0;
    }
  }

  die() {
    this.dead = true; this.active = false; this.state = 'dead'; this.stT = 0; this.hp = 0;
    this.vx = this.vz = 0;
    sfx.zip?.(this.pos);
    emitBits(this.pos.x, this.y + 0.18, this.pos.z, this.y, 14, [0.56, 0.64, 0.74], 3.8, 0.06, 0.85);
    if (Math.random() < 0.42) {
      const k = Math.random();
      const key = k < 0.24 ? 'whetstone' : k < 0.52 ? 'oil' : 'rag';
      const cont = makeCont(3, 3, [{ t: key, q: 1, cond: 80 + Math.random() * 20 }]);
      if (cont.items.length) {
        this.corpse = addCorpse(this.pos.x, this.y, this.pos.z, 'Stone Silverfish', cont, this.rig, false);
        this.corpseOwned = true;
      }
    }
  }

  dispose(force = false) {
    if (force && this.corpse) {
      const ci = G.corpses.indexOf(this.corpse);
      if (ci >= 0) G.corpses.splice(ci, 1);
      this.corpse = null;
    }
    if (force || !this.corpseOwned) this.rig.dispose();
  }

  update(dt) {
    this.stT += dt;
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz), dy = Math.abs(P.y - this.y);
    const vis = d <= 75 && sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 20);
    this.root.visible = vis;
    if (this.dead) {
      if (this.deathT < 1) {
        this.deathT = Math.min(1, this.deathT + dt * 3.2);
        this.root.position.set(this.pos.x, this.y, this.pos.z);
        this.root.rotation.set(0, this.yaw, this.deathT * Math.PI);
      }
      this.pos.y = this.y;
      return;
    }
    if (!vis) {
      if (this.alert) { this.alert = false; this.state = 'idle'; if (this.pack) this.pack.alert = false; }
      return;
    }
    const pv = playerAlive();
    const toP = Math.atan2(dx, dz);

    if (!this.alert && pv && dy < 4.5) {
      const r = 13 * (P.crouch ? 0.55 : 1) * (P.torchLit ? 1.25 : 1) * (1 + bonuses().stealthMul);
      if (d < r && mineLOS(this.mine, this.pos.x, this.y + 0.65, this.pos.z, P.pos.x, P.y + 1.0, P.pos.z)) {
        this.alert = true;
        if (this.pack) this.pack.alert = true;
        sfx.zip?.(this.pos);
      }
    }
    if (this.pack?.alert && !this.alert && pv && dy < 4.5 && d < 17 && mineLOS(this.mine, this.pos.x, this.y + 0.65, this.pos.z, P.pos.x, P.y + 1.0, P.pos.z)) this.alert = true;
    if (!pv && this.pack) this.pack.alert = false;
    if ((!pv || dy > 8 || d > 28) && this.alert && this.state !== 'stagger') {
      this.alert = false; this.state = 'idle';
      if (this.pack) this.pack.alert = false;
    }

    this.cd -= dt;
    this.zigT -= dt;
    if (this.zigT <= 0) { this.zigT = 0.48 + Math.random() * 0.42; this.zigSign = -this.zigSign; }

    let tx = 0, tz = 0, spd = 0, face = null, manual = false;

    switch (this.state) {
      case 'idle': {
        if (this.alert) { this.state = 'chase'; this.stT = 0; break; }
        this.wt -= dt;
        if (this.wt <= 0) {
          this.wt = 1.0 + Math.random() * 2.2;
          const a = Math.random() * 6.283, r = Math.random() * Math.min(5, (this.home.r || 4.5) * 0.8);
          this.goal = [this.home.x + Math.cos(a) * r, this.home.z + Math.sin(a) * r];
          this.burst = 0.55 + Math.random() * 0.9;
        }
        if (this.goal && this.burst > 0) {
          this.burst -= dt;
          tx = this.goal[0] - this.pos.x; tz = this.goal[1] - this.pos.z;
          if (Math.hypot(tx, tz) < 0.35) this.goal = null;
          spd = 3.0;
        }
        break;
      }
      case 'chase': {
        if (!this.alert) { this.state = 'idle'; break; }
        if (d < 2.25 && dy < 2.2 && this.cd <= 0) {
          this.state = 'lunge'; this.stT = 0; this.hitDone = false;
          this.atkYaw = toP;
          sfx.zip?.(this.pos);
          break;
        }
        // Fast zigzag weave toward player
        const weave = d > 2.4 ? this.zigSign * 0.72 : this.zigSign * 0.25;
        const a = toP + weave;
        tx = Math.sin(a); tz = Math.cos(a);
        spd = this.run;
        face = Math.atan2(tx, tz);
        break;
      }
      case 'lunge': {
        manual = true;
        const wind = 0.22, snap = 0.22, end = 0.58;
        if (this.stT < wind) {
          if (this.stT < wind * 0.45) this.yaw = dampA(this.yaw, this.atkYaw, 15, dt);
          this.vx = damp(this.vx, 0, 14, dt); this.vz = damp(this.vz, 0, 14, dt);
        } else if (this.stT < wind + snap) {
          const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
          this.vx = fx * 9.5; this.vz = fz * 9.5;
          if (!this.hitDone && this.stT > wind + 0.06) {
            this.hitDone = true;
            if (d < this.rad + 1.05 && dy < 1.5 && Math.abs(wrapA(toP - this.yaw)) < 1.15) {
              const res = hurtPlayer(this.dmg, this.pos, { bleed: 0.30 });
              if (res === 'hit') sfx.flesh(false);
            }
          }
        } else {
          this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt);
        }
        if (this.stT >= end) {
          this.state = 'skitter'; this.stT = 0; this.stDur = 0.55 + Math.random() * 0.35;
          this.cd = 0.7 + Math.random() * 0.65;
          this.zigSign = -this.zigSign;
        }
        break;
      }
      case 'skitter': {
        const a = toP + Math.PI + this.zigSign * 0.85;
        tx = Math.sin(a); tz = Math.cos(a);
        spd = this.run * 0.92;
        face = Math.atan2(tx, tz);
        if (this.stT > (this.stDur || 0.6)) { this.state = 'chase'; this.stT = 0; }
        break;
      }
      case 'stagger': {
        manual = true;
        this.vx = damp(this.vx, 0, 7, dt); this.vz = damp(this.vz, 0, 7, dt);
        if (this.stT > (this.stDur || 0.42)) { this.state = 'chase'; this.stT = 0; }
        break;
      }
    }

    if (!manual) {
      const l = Math.hypot(tx, tz);
      const tvx = l > 1e-3 ? (tx / l) * spd : 0, tvz = l > 1e-3 ? (tz / l) * spd : 0;
      this.vx = damp(this.vx, tvx, 14, dt); this.vz = damp(this.vz, tvz, 14, dt);
      if (face === null && Math.hypot(this.vx, this.vz) > 0.2) face = Math.atan2(this.vx, this.vz);
      if (face !== null) this.yaw = dampA(this.yaw, face, 14, dt);
    }

    const mv = substepMove(this, this.vx, this.vz, dt, 0.55);
    if (mv.hitWall) { this.zigSign = -this.zigSign; this.goal = null; }
    this.y = damp(this.y, safeFloor(this.mine, this.pos.x, this.pos.z, this.y), 16, dt);
    this.pos.y = this.y;

    // Animate 7-segment sinusoidal S-wave carapace + antennae + 6 legs + 3 bristles
    const sp = Math.hypot(this.vx, this.vz);
    const waveAmp = 0.02 + clamp(sp / 6, 0, 1) * 0.085;
    this.phase += dt * (4.5 + sp * 3.8);
    this.root.position.set(this.pos.x, this.y, this.pos.z);
    this.root.rotation.set(0, this.yaw, 0);

    for (let i = 0; i < 7; i++) {
      const ph = this.phase - i * 0.82;
      const seg = this.segs[i];
      seg.position.x = Math.sin(ph) * waveAmp * (0.4 + i * 0.16);
      seg.rotation.y = Math.cos(ph) * (0.14 + clamp(sp / 6, 0, 1) * 0.24);
    }
    const flare = this.state === 'lunge' && this.stT < 0.22 ? 0.45 : 0;
    this.antL.rotation.y = -0.35 - flare + Math.sin(this.phase * 1.4) * 0.22;
    this.antR.rotation.y = 0.35 + flare - Math.sin(this.phase * 1.4 + 0.6) * 0.22;
    this.antL.rotation.x = -0.12 + Math.cos(this.phase) * 0.1;
    this.antR.rotation.x = -0.12 - Math.cos(this.phase) * 0.1;

    const legAmp = 0.18 + clamp(sp / 5, 0, 1) * 0.65;
    for (const lg of this.legs) {
      const pL = this.phase * 1.5 - lg.idx * 1.1;
      lg.l.rotation.y = Math.sin(pL) * legAmp;
      lg.r.rotation.y = -Math.sin(pL + Math.PI) * legAmp;
    }
    for (let i = 0; i < this.bristles.length; i++) {
      this.bristles[i].rotation.y = (i - 1) * 0.42 + Math.sin(this.phase - 4.8 + i * 0.5) * 0.16;
    }
  }
}

// =========================================================================
// 3. GIANT CAVE CENTIPEDE (10-segment kinematic follow-chain, ~4.6m long!)
// =========================================================================
function centipedeGeos() {
  if (GEO.centipede) return GEO.centipede;
  const p = prim();
  const obs = [0.15, 0.11, 0.11, 1], obsH = [0.23, 0.16, 0.15, 1];
  const crim = [0.64, 0.18, 0.10, 1], ochr = [0.76, 0.34, 0.14, 1], amb = [1.0, 0.70, 0.14, 2];
  GEO.centipede = {
    head: mergeParts([
      { geo: p.ico, pos: [0, 0.34, 0.05], scale: [0.84, 0.46, 0.76], col: obs },
      { geo: p.box, pos: [0, 0.46, -0.02], scale: [0.68, 0.16, 0.52], col: obsH },
      { geo: p.box, pos: [-0.39, 0.32, 0.02], scale: [0.16, 0.22, 0.54], col: crim },
      { geo: p.box, pos: [0.39, 0.32, 0.02], scale: [0.16, 0.22, 0.54], col: crim },
      // Glowing amber eyes (alpha = 2)
      { geo: p.ico0, pos: [-0.26, 0.42, 0.30], scale: [0.12, 0.10, 0.12], col: amb },
      { geo: p.ico0, pos: [0.26, 0.42, 0.30], scale: [0.12, 0.10, 0.12], col: amb },
      { geo: p.ico0, pos: [-0.15, 0.46, 0.34], scale: [0.07, 0.07, 0.07], col: amb },
      { geo: p.ico0, pos: [0.15, 0.46, 0.34], scale: [0.07, 0.07, 0.07], col: amb },
    ]),
    mandible: mergeParts([
      { geo: p.cone, pos: [0.06, 0, 0.24], rot: [Math.PI / 2, 0, -0.35], scale: [0.13, 0.52, 0.11], col: ochr },
      { geo: p.cone, pos: [-0.04, 0, 0.48], rot: [Math.PI / 2, 0, 0.52], scale: [0.08, 0.26, 0.08], col: obsH },
    ]),
    feeler: mergeParts([
      { geo: p.cylT, pos: [0, 0, 0.45], rot: [Math.PI / 2, 0, 0], scale: [0.055, 0.92, 0.055], col: crim },
    ]),
    seg: mergeParts([
      { geo: p.ico, pos: [0, 0.34, 0], scale: [0.82, 0.46, 0.58], col: obs },
      { geo: p.box, pos: [0, 0.50, 0], scale: [0.56, 0.14, 0.46], col: obsH },
      // Crimson-ochre side plates
      { geo: p.box, pos: [-0.41, 0.31, 0], rot: [0, 0, 0.28], scale: [0.18, 0.24, 0.48], col: crim },
      { geo: p.box, pos: [0.41, 0.31, 0], rot: [0, 0, -0.28], scale: [0.18, 0.24, 0.48], col: crim },
      { geo: p.box, pos: [-0.36, 0.44, 0], scale: [0.14, 0.07, 0.38], col: ochr },
      { geo: p.box, pos: [0.36, 0.44, 0], scale: [0.14, 0.07, 0.38], col: ochr },
    ]),
    tail: mergeParts([
      { geo: p.ico, pos: [0, 0.30, 0], scale: [0.56, 0.34, 0.52], col: obs },
      { geo: p.cone, pos: [-0.18, 0.28, -0.44], rot: [-Math.PI / 2, 0, 0.25], scale: [0.12, 0.64, 0.12], col: crim },
      { geo: p.cone, pos: [0.18, 0.28, -0.44], rot: [-Math.PI / 2, 0, -0.25], scale: [0.12, 0.64, 0.12], col: crim },
    ]),
    leg: mergeParts([
      { geo: p.cylT, pos: [0.22, -0.04, 0], rot: [0, 0, -1.25], scale: [0.09, 0.48, 0.09], col: crim },
      { geo: p.cone, pos: [0.48, -0.24, 0], rot: [0, 0, -2.75], scale: [0.07, 0.44, 0.07], col: ochr },
    ]),
  };
  return GEO.centipede;
}

const CENTI_SEGS = 10;
const CENTI_STEP = 0.46; // 10 segments * 0.46m ≈ 4.6m long!

class GiantCentipede {
  constructor(mine, x, y, z, home, r) {
    this.mine = mine;
    this.home = home;
    this.type = 'centipede';
    this.name = 'Giant Cave Centipede';
    this.monster = true;
    this.hp = this.maxHp = 680;
    this.poise = 120;
    this.dmg = 44;
    this.armor = 0.36;
    this.rad = 0.65;
    this.run = 4.9;
    this.numY = 1.35;
    this.lockY = 0.85;
    this.y = safeFloor(mine, x, z, y);
    this.pos = new THREE.Vector3(x, this.y, z);
    this.yaw = r() * 6.283;
    this.vx = 0; this.vz = 0;
    this.dead = false; this.active = true; this.alert = false;
    this.state = 'idle'; this.stT = 0; this.cd = 1.0; this.spitCd = 2.0;
    this.poiseAcc = 0; this.wt = 1.5; this.phase = r() * 6.28;
    this.rearK = 0; this.sweepYaw = 0; this.deathT = 0;
    this.lastHit = -1;
    this.scale = 1.0;
    this.corpseOwned = false;
    this.corpse = null;
    this.buildRig();
  }

  buildRig() {
    const g = centipedeGeos(), mat = getMat();
    this.root = new THREE.Group();
    this.segs = [];
    this.segPos = [];
    this.segYaw = [];
    this.legs = [];

    const bx = -Math.sin(this.yaw), bz = -Math.cos(this.yaw);
    for (let i = 0; i < CENTI_SEGS; i++) {
      const sx = this.pos.x + bx * i * CENTI_STEP;
      const sz = this.pos.z + bz * i * CENTI_STEP;
      const sy = safeFloor(this.mine, sx, sz, this.y);
      this.segPos.push(new THREE.Vector3(sx, sy, sz));
      this.segYaw.push(this.yaw);

      const grp = new THREE.Group();
      const bodyGeo = i === 0 ? g.head : i === CENTI_SEGS - 1 ? g.tail : g.seg;
      const mesh = new THREE.Mesh(bodyGeo, mat);
      const taper = i === 0 ? 1.02 : 1.04 - (i / CENTI_SEGS) * 0.24;
      mesh.scale.set(taper, taper, 1);
      grp.add(mesh);

      if (i === 0) {
        this.mandL = new THREE.Mesh(g.mandible, mat);
        this.mandL.position.set(-0.24, 0.28, 0.34); this.mandL.scale.x = -1;
        this.mandR = new THREE.Mesh(g.mandible, mat);
        this.mandR.position.set(0.24, 0.28, 0.34);
        this.feelL = new THREE.Mesh(g.feeler, mat);
        this.feelL.position.set(-0.18, 0.38, 0.32); this.feelL.rotation.set(-0.25, -0.45, 0);
        this.feelR = new THREE.Mesh(g.feeler, mat);
        this.feelR.position.set(0.18, 0.38, 0.32); this.feelR.rotation.set(-0.25, 0.45, 0);
        grp.add(this.mandL, this.mandR, this.feelL, this.feelR);
      }

      // 20 animated scuttling legs (1 pair per segment, all 10 segments!)
      const lL = new THREE.Mesh(g.leg, mat);
      lL.position.set(-0.34 * taper, 0.26, 0); lL.scale.set(-taper, taper, taper);
      const lR = new THREE.Mesh(g.leg, mat);
      lR.position.set(0.34 * taper, 0.26, 0); lR.scale.set(taper, taper, taper);
      grp.add(lL, lR);
      this.legs.push({ l: lL, r: lR, idx: i });

      grp.position.copy(this.segPos[i]);
      grp.rotation.y = this.yaw;
      this.root.add(grp);
      this.segs.push(grp);
    }

    scene.add(this.root);
    this.rig = {
      scale: this.scale,
      dispose: () => { scene.remove(this.root); },
    };
  }

  takeHit(dmg, poise, from, o = {}) {
    if (this.dead || G.t === this.lastHit) return;
    this.lastHit = G.t;
    const d = applyArmor(dmg, this.armor, o);
    this.hp -= d;
    G.spawnDmg?.(this, d, { crit: o.back || o.head || o.crit, label: o.crit ? 'Crit' : '' });
    emitBits(this.pos.x, this.y + 0.55, this.pos.z, this.y, 10, [0.42, 0.68, 0.16], 3.8, 0.08, 0.85);
    sfx.flesh(o.heavy);
    this.alert = true;
    if (this.hp <= 0) { this.die(); return; }
    this.poiseAcc += poise;
    if (this.poiseAcc >= this.poise) {
      this.poiseAcc = 0;
      this.state = 'stagger'; this.stT = 0; this.stDur = 0.85;
      const dx = this.pos.x - from.x, dz = this.pos.z - from.z, len = Math.hypot(dx, dz) || 1;
      this.vx = (dx / len) * 3.2; this.vz = (dz / len) * 3.2;
    }
  }

  die() {
    this.dead = true; this.active = false; this.state = 'dead'; this.stT = 0; this.hp = 0;
    this.vx = this.vz = 0;
    sfx.zdie(this.pos);
    emitBits(this.pos.x, this.y + 0.5, this.pos.z, this.y, 24, [0.42, 0.72, 0.18], 4.5, 0.09, 0.95);
    emitSmoke(this.pos.x, this.y + 0.3, this.pos.z, 6, [0.28, 0.34, 0.22], 1.2);
    // Lootable corpse: herbs, poultice, glowcap, oil, rare ring_ward / ring_swift
    const entries = [
      { t: 'herbs', q: 1 + (Math.random() < 0.5 ? 1 : 0) },
      { t: 'glowcap', q: 2 + (Math.random() < 0.5 ? 1 : 0) },
    ];
    if (Math.random() < 0.72) entries.push({ t: 'poultice', q: 1 });
    if (Math.random() < 0.58) entries.push({ t: 'oil', q: 1 });
    if (Math.random() < 0.20) entries.push({ t: Math.random() < 0.5 ? 'ring_ward' : 'ring_swift', q: 1 });
    const cont = makeCont(5, 4, entries);
    this.corpse = addCorpse(this.pos.x, this.y, this.pos.z, 'Giant Cave Centipede', cont, this.rig, false);
    this.corpseOwned = true;
  }

  dispose(force = false) {
    if (force && this.corpse) {
      const ci = G.corpses.indexOf(this.corpse);
      if (ci >= 0) G.corpses.splice(ci, 1);
      this.corpse = null;
    }
    if (force || !this.corpseOwned) this.rig.dispose();
  }

  update(dt) {
    this.stT += dt;
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz), dy = Math.abs(P.y - this.y);
    const vis = d <= 75 && sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 22);
    this.root.visible = vis;
    if (this.dead) {
      if (this.deathT < 1 || this.rearK > 0.01) {
        this.deathT = Math.min(1, this.deathT + dt * 2.2);
        this.rearK = damp(this.rearK, 0, 6, dt);
        for (let i = 0; i < CENTI_SEGS; i++) {
          this.segs[i].position.y = damp(this.segs[i].position.y, this.segPos[i].y, 8, dt);
          this.segs[i].rotation.z = lerp(0, (i % 2 ? 1 : -1) * 0.45 + 1.15, this.deathT);
          this.segs[i].rotation.x = damp(this.segs[i].rotation.x, 0, 8, dt);
        }
      }
      this.pos.y = this.y;
      return;
    }
    if (!vis) {
      if (this.alert) { this.alert = false; this.state = 'idle'; }
      return;
    }

    const pv = playerAlive();
    const toP = Math.atan2(dx, dz);

    if (!this.alert && pv && dy < 4.5) {
      const r = 16 * (P.crouch ? 0.55 : 1) * (P.torchLit ? 1.25 : 1) * (1 + bonuses().stealthMul);
      if (d < r && mineLOS(this.mine, this.pos.x, this.y + 0.75, this.pos.z, P.pos.x, P.y + 1.0, P.pos.z)) {
        this.alert = true;
        sfx.zalert(this.pos);
      }
    }
    if ((!pv || dy > 8.5 || d > 32) && this.alert && this.state !== 'stagger') {
      this.alert = false; this.state = 'idle';
    }

    this.cd -= dt; this.spitCd -= dt;
    let tx = 0, tz = 0, spd = 0, face = null, manual = false;
    let targetRear = 0;

    switch (this.state) {
      case 'idle': {
        if (this.alert) { this.state = 'chase'; this.stT = 0; break; }
        this.wt -= dt;
        if (this.wt <= 0) {
          this.wt = 2.0 + Math.random() * 2.5;
          const a = Math.random() * 6.283, r = Math.random() * Math.min(6, (this.home.r || 6) * 0.7);
          this.goal = [this.home.x + Math.cos(a) * r, this.home.z + Math.sin(a) * r];
        }
        if (this.goal) {
          tx = this.goal[0] - this.pos.x; tz = this.goal[1] - this.pos.z;
          if (Math.hypot(tx, tz) < 0.8) this.goal = null;
          spd = 1.9;
        }
        break;
      }
      case 'chase': {
        if (!this.alert) { this.state = 'idle'; break; }
        face = toP;
        if (this.cd <= 0 && dy < 2.8) {
          if (d < 3.4) {
            const angOff = Math.abs(wrapA(toP - this.yaw));
            this.state = angOff > 0.9 || Math.random() < 0.42 ? 'sweep' : 'rear';
            this.stT = 0; this.hitDone = false; this.atkYaw = toP;
            sfx.zattack(this.pos, false);
            break;
          }
          if (d >= 5.0 && d <= 14.0 && this.spitCd <= 0 && mineLOS(this.mine, this.pos.x, this.y + 1.0, this.pos.z, P.pos.x, P.y + 1.1, P.pos.z)) {
            this.state = 'venom'; this.stT = 0; this.hitDone = false;
            this.atkYaw = toP; this.aimPos = new THREE.Vector3(P.pos.x, P.y + 1.0, P.pos.z);
            sfx.zalert(this.pos);
            break;
          }
        }
        // Subtle sinusoidal slither approach
        const slither = Math.sin(G.t * 2.6 + this.phase) * 0.28;
        tx = Math.sin(toP + slither); tz = Math.cos(toP + slither);
        spd = d > 2.2 ? this.run : 0;
        break;
      }
      case 'rear': {
        // Rearing Fang Strike: front 3 segments rear dramatically upward (~1.8m!), lock aim early, slam down!
        manual = true;
        const wind = 0.68, slam = 0.20, end = 1.32;
        if (this.stT < wind) {
          if (this.stT < 0.24) this.yaw = dampA(this.yaw, this.atkYaw, 7, dt);
          targetRear = 1.0;
          this.vx = damp(this.vx, 0, 9, dt); this.vz = damp(this.vz, 0, 9, dt);
        } else if (this.stT < wind + slam) {
          targetRear = -0.1;
          const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
          this.vx = fx * 7.8; this.vz = fz * 7.8;
          if (!this.hitDone && this.stT > wind + 0.08) {
            this.hitDone = true;
            const ix = this.pos.x + fx * 1.35, iz = this.pos.z + fz * 1.35;
            emitSmoke(ix, this.y, iz, 7, [0.36, 0.30, 0.25], 1.1);
            emitBits(ix, this.y + 0.2, iz, this.y, 10, [0.42, 0.36, 0.30], 3.8, 0.08, 0.7);
            G.shock?.(ix, this.y, iz);
            sfx.slam(); shake(0.22);
            if (flat(P.pos.x, P.pos.z, ix, iz) < 2.2 && dy < 2.0) {
              const res = hurtPlayer(46, this.pos, { heavy: true, bleed: 0.42, infect: 0.12 });
              if (res === 'hit') sfx.flesh(true);
            }
          }
        } else {
          targetRear = 0;
          this.vx = damp(this.vx, 0, 8, dt); this.vz = damp(this.vz, 0, 8, dt);
        }
        if (this.stT >= end) { this.state = 'chase'; this.stT = 0; this.cd = 1.1 + Math.random() * 0.6; }
        break;
      }
      case 'sweep': {
        // Coiled Tail Sweep: wide 2.4 rad armored knockback sweep
        manual = true;
        const wind = 0.56, act = 0.30, end = 1.25;
        this.vx = damp(this.vx, 0, 9, dt); this.vz = damp(this.vz, 0, 9, dt);
        if (this.stT < wind) {
          if (this.stT < 0.22) this.yaw = dampA(this.yaw, this.atkYaw, 7, dt);
          this.sweepYaw = damp(this.sweepYaw, -1.0, 8, dt);
          targetRear = 0.35;
        } else if (this.stT < wind + act) {
          this.sweepYaw = damp(this.sweepYaw, 1.35, 20, dt);
          if (!this.hitDone && this.stT > wind + 0.09) {
            this.hitDone = true;
            sfx.whoosh(1.2);
            emitSmoke(this.pos.x, this.y, this.pos.z, 6, [0.38, 0.32, 0.28], 1.8);
            if (d < 3.6 && dy < 2.0 && Math.abs(wrapA(toP - this.yaw)) < 1.25) {
              const res = hurtPlayer(this.dmg, this.pos, { heavy: true, bleed: 0.22 });
              if (res === 'hit') sfx.flesh(true);
            }
          }
        } else {
          this.sweepYaw = damp(this.sweepYaw, 0, 6, dt);
        }
        if (this.stT >= end) { this.sweepYaw = 0; this.state = 'chase'; this.stT = 0; this.cd = 1.15 + Math.random() * 0.65; }
        break;
      }
      case 'venom': {
        // Venom Glob: mid-range glowing green-amber bolt (bleed: 0.25)
        manual = true;
        const wind = 0.58, end = 1.15;
        this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt);
        if (this.stT < 0.24) {
          this.atkYaw = toP;
          this.aimPos = new THREE.Vector3(P.pos.x, P.y + 1.0, P.pos.z);
        }
        if (this.stT < 0.35) this.yaw = dampA(this.yaw, this.atkYaw, 8, dt);
        targetRear = this.stT < wind + 0.15 ? 0.72 : 0;
        if (!this.hitDone && this.stT >= wind) {
          this.hitDone = true;
          const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
          const origin = new THREE.Vector3(this.pos.x + fx * 0.65, this.y + 1.35, this.pos.z + fz * 0.65);
          const tg = this.aimPos || new THREE.Vector3(P.pos.x, P.y + 1.0, P.pos.z);
          const spdV = 14.5;
          const dh = Math.hypot(tg.x - origin.x, tg.z - origin.z);
          const flt = dh / spdV;
          const dir = new THREE.Vector3(tg.x - origin.x, (tg.y - origin.y) + 0.5 * 3.4 * flt * flt, tg.z - origin.z).normalize();
          spawnProj('venom', this.mine, origin, dir, spdV, 32, { bleed: 0.32, infect: 0.22, grav: 3.4, src: this.pos });
          emitBits(origin.x, origin.y, origin.z, this.y, 7, [0.55, 0.94, 0.18], 2.5, 0.06, 0.5);
          sfx.zip?.(this.pos);
        }
        if (this.stT >= end) { this.state = 'chase'; this.stT = 0; this.cd = 0.85; this.spitCd = 4.2 + Math.random() * 2.0; }
        break;
      }
      case 'stagger': {
        manual = true;
        this.vx = damp(this.vx, 0, 6, dt); this.vz = damp(this.vz, 0, 6, dt);
        this.sweepYaw = damp(this.sweepYaw, 0, 8, dt);
        if (this.stT > (this.stDur || 0.85)) { this.state = 'chase'; this.stT = 0; this.cd = 0.5; }
        break;
      }
    }

    if (!manual) {
      const l = Math.hypot(tx, tz);
      const tvx = l > 1e-3 ? (tx / l) * spd : 0, tvz = l > 1e-3 ? (tz / l) * spd : 0;
      this.vx = damp(this.vx, tvx, 8, dt); this.vz = damp(this.vz, tvz, 8, dt);
      if (face === null && Math.hypot(this.vx, this.vz) > 0.2) face = Math.atan2(this.vx, this.vz);
      if (face !== null) this.yaw = dampA(this.yaw, face, 6.5, dt);
    }

    substepMove(this, this.vx, this.vz, dt, 1.3);
    shovePlayer(this.pos.x, this.y, this.pos.z, this.rad + 0.35);
    this.y = damp(this.y, safeFloor(this.mine, this.pos.x, this.pos.z, this.y), 14, dt);
    this.pos.y = this.y;

    // Update 10-segment kinematic follow-chain
    this.rearK = damp(this.rearK, targetRear, targetRear < this.rearK ? 16 : 6, dt);
    const sp = Math.hypot(this.vx, this.vz);
    this.phase += dt * (4.0 + sp * 3.1);

    this.segPos[0].set(this.pos.x, this.y, this.pos.z);
    this.segYaw[0] = this.yaw + this.sweepYaw * 0.45;
    for (let i = 1; i < CENTI_SEGS; i++) {
      const prev = this.segPos[i - 1], cur = this.segPos[i];
      let ddx = prev.x - cur.x, ddz = prev.z - cur.z;
      let dl = Math.hypot(ddx, ddz);
      if (dl < 1e-4) { ddx = Math.sin(this.segYaw[i - 1]); ddz = Math.cos(this.segYaw[i - 1]); dl = 1; }
      const targetX = prev.x - (ddx / dl) * CENTI_STEP;
      const targetZ = prev.z - (ddz / dl) * CENTI_STEP;
      cur.x = targetX;
      cur.z = targetZ;
      cur.y = damp(cur.y, safeFloor(this.mine, cur.x, cur.z, prev.y), 14, dt);
      this.segYaw[i] = Math.atan2(ddx, ddz);
    }

    // Apply rearing lift to front 3 segments (head reaches ~1.8m high!) + traveling wave on 20 legs
    const rearLifts = [1.45, 0.95, 0.42];
    const rearPitch = [-0.55, -0.78, -0.45];
    for (let i = 0; i < CENTI_SEGS; i++) {
      const grp = this.segs[i];
      const lift = i < 3 ? rearLifts[i] * Math.max(0, this.rearK) : 0;
      const sway = this.sweepYaw * (i > 3 ? (i - 3) * 0.14 : 0);
      const sx = this.segPos[i].x + (i > 0 ? Math.cos(this.segYaw[i]) * Math.sin(this.phase - i * 0.6) * 0.04 : 0);
      const sz = this.segPos[i].z - (i > 0 ? Math.sin(this.segYaw[i]) * Math.sin(this.phase - i * 0.6) * 0.04 : 0);
      grp.position.set(sx, this.segPos[i].y + lift, sz);
      grp.rotation.set(i < 3 ? rearPitch[i] * Math.max(0, this.rearK) : 0, this.segYaw[i] + sway, 0);

      // Metachronal traveling wave on all 20 legs
      const lg = this.legs[i];
      const wv = this.phase - i * 0.72;
      const amp = 0.25 + clamp(sp / 4.5, 0, 1) * 0.55 + (i < 3 && this.rearK > 0.2 ? 0.45 : 0);
      lg.l.rotation.y = Math.sin(wv) * amp;
      lg.l.rotation.z = Math.cos(wv) * 0.24 * amp;
      lg.r.rotation.y = -Math.sin(wv + Math.PI * 0.5) * amp;
      lg.r.rotation.z = -Math.cos(wv + Math.PI * 0.5) * 0.24 * amp;
    }

    // Mandibles & feelers
    const jawOpen = Math.max(0, this.rearK) * 0.48 + Math.sin(G.t * 4.5) * 0.08;
    this.mandL.rotation.y = -jawOpen;
    this.mandR.rotation.y = jawOpen;
    this.feelL.rotation.y = -0.45 + Math.sin(this.phase * 0.8) * 0.22;
    this.feelR.rotation.y = 0.45 - Math.sin(this.phase * 0.8 + 0.5) * 0.22;
  }
}

// =========================================================================
// 4. PROGRESSION BOSS #2: THE OSSUARY SOVEREIGN (38-Bone Morphing Boss)
// =========================================================================
function ossuaryGeos() {
  if (GEO.ossuary) return GEO.ossuary;
  const p = prim();
  const bone = [0.87, 0.82, 0.71, 1], boneD = [0.68, 0.62, 0.52, 1], dark = [0.16, 0.14, 0.16, 1];
  const crown = [0.34, 0.28, 0.36, 1], vio = [0.76, 0.36, 1.0, 2], vioH = [0.96, 0.82, 1.0, 2];
  GEO.ossuary = {
    skull: mergeParts([
      // Cranium
      { geo: p.ico, pos: [0, 0.08, 0], scale: [0.54, 0.56, 0.62], col: bone },
      { geo: p.box, pos: [0, -0.06, 0.18], scale: [0.36, 0.24, 0.30], col: bone },
      // Deep sockets + glowing violet eyes (alpha = 2)
      { geo: p.box, pos: [-0.12, 0.04, 0.28], scale: [0.14, 0.13, 0.08], col: dark },
      { geo: p.box, pos: [0.12, 0.04, 0.28], scale: [0.14, 0.13, 0.08], col: dark },
      { geo: p.ico0, pos: [-0.12, 0.04, 0.31], scale: [0.09, 0.08, 0.08], col: vio },
      { geo: p.ico0, pos: [0.12, 0.04, 0.31], scale: [0.09, 0.08, 0.08], col: vio },
      // Nasal cavity
      { geo: p.cone, pos: [0, -0.05, 0.32], scale: [0.07, 0.12, 0.06], col: dark },
      // Jagged sovereign crown + swept horns
      { geo: p.cyl, pos: [0, 0.30, 0], scale: [0.52, 0.11, 0.52], col: crown },
      { geo: p.cone, pos: [0, 0.46, 0.21], scale: [0.10, 0.28, 0.08], col: crown },
      { geo: p.cone, pos: [-0.18, 0.42, 0.14], rot: [0, 0, 0.25], scale: [0.09, 0.24, 0.08], col: crown },
      { geo: p.cone, pos: [0.18, 0.42, 0.14], rot: [0, 0, -0.25], scale: [0.09, 0.24, 0.08], col: crown },
      { geo: p.cone, pos: [-0.30, 0.42, -0.04], rot: [-0.25, 0, 0.65], scale: [0.14, 0.58, 0.14], col: boneD },
      { geo: p.cone, pos: [0.30, 0.42, -0.04], rot: [-0.25, 0, -0.65], scale: [0.14, 0.58, 0.14], col: boneD },
      { geo: p.oct, pos: [0, 0.34, 0.25], scale: [0.11, 0.15, 0.09], col: vio },
    ]),
    jaw: mergeParts([
      { geo: p.box, pos: [0, -0.06, 0.10], scale: [0.30, 0.12, 0.30], col: boneD },
      { geo: p.box, pos: [0, 0.01, 0.22], scale: [0.24, 0.07, 0.05], col: bone },
    ]),
    core: mergeParts([
      { geo: p.oct, scale: [0.52, 0.78, 0.52], col: vio },
      { geo: p.ico0, scale: [0.30, 0.42, 0.30], col: vioH },
    ]),
    vertebra: mergeParts([
      { geo: p.cyl, scale: [0.34, 0.24, 0.34], col: bone },
      { geo: p.box, pos: [0, 0, -0.18], scale: [0.12, 0.18, 0.24], col: boneD },
      { geo: p.box, pos: [0, 0, 0], scale: [0.46, 0.10, 0.12], col: boneD },
    ]),
    rib: mergeParts([
      { geo: p.box, pos: [0.22, 0, 0.08], rot: [0, -0.35, 0], scale: [0.48, 0.11, 0.09], col: bone },
      { geo: p.box, pos: [0.46, -0.04, 0.32], rot: [0.15, -1.15, 0], scale: [0.44, 0.09, 0.08], col: boneD },
    ]),
    limb: mergeParts([
      { geo: p.cyl, scale: [0.17, 0.96, 0.17], col: bone },
      { geo: p.ico0, pos: [0, 0.46, 0], scale: [0.28, 0.22, 0.24], col: boneD },
      { geo: p.ico0, pos: [0, -0.46, 0], scale: [0.26, 0.20, 0.24], col: boneD },
    ]),
    scythe: mergeParts([
      // Long bone haft + massive curved serrated bone-scythe blade with glowing violet edge
      { geo: p.cyl, pos: [0, 0.1, 0], scale: [0.12, 2.25, 0.12], col: boneD },
      { geo: p.ico0, pos: [0, 1.18, 0], scale: [0.24, 0.24, 0.24], col: bone },
      { geo: p.box, pos: [0.42, 1.18, 0.14], rot: [0, -0.2, -0.22], scale: [0.95, 0.26, 0.09], col: bone },
      { geo: p.cone, pos: [1.02, 0.88, 0.24], rot: [0, 0, -2.25], scale: [0.24, 0.85, 0.08], col: bone },
      { geo: p.box, pos: [0.55, 1.04, 0.17], rot: [0, -0.2, -0.28], scale: [0.88, 0.07, 0.06], col: vio },
      { geo: p.cone, pos: [1.02, 0.83, 0.25], rot: [0, 0, -2.25], scale: [0.10, 0.72, 0.06], col: vio },
    ]),
    shard: mergeParts([
      { geo: p.cylT, pos: [0, -0.15, 0], scale: [0.10, 0.72, 0.10], col: bone },
      { geo: p.cone, pos: [0, 0.42, 0], scale: [0.15, 0.48, 0.15], col: vio },
      { geo: p.oct, pos: [0, 0.18, 0], scale: [0.18, 0.18, 0.18], col: vioH },
    ]),
  };
  return GEO.ossuary;
}

const OSSUARY_FORMS = ['colossus', 'spider', 'wheel', 'wyrm'];
function ossuaryLoot() {
  return makeCont(6, 6, [
    { t: 'ossblade', q: 1, cond: 100 },
    { t: 'neck_ossuary', q: 1, cond: 100 },
    { t: 'ring_marrow', q: 1, cond: 100 },
    { t: 'poultice', q: 4, cond: 100 },
    { t: 'herbs', q: 5, cond: 100 },
    { t: 'bandage', q: 5, cond: 100 },
    { t: 'wine', q: 3, cond: 100 },
  ]);
}
const RELIQUARY_CONTS = new Map();
let reliquarySeed = -1;

class OssuaryBoss {
  constructor(mine, spot) {
    this.mine = mine;
    this.home = { x: spot.x, y: spot.y, z: spot.z, r: spot.r || 15.5 };
    this.bossKey = 'ossuary:' + (mine?.id || '0');
    this.type = 'boss';
    this.name = 'The Ossuary Sovereign';
    this.monster = true;
    this.hp = this.maxHp = 3400;
    this.poise = 260;
    this.dmg = 56;
    this.armor = 0.40;
    this.rad = 0.95;
    this.numY = 3.1;
    this.lockY = 1.75;
    this.y = safeFloor(mine, spot.x, spot.z, spot.y);
    this.pos = new THREE.Vector3(spot.x, this.y, spot.z);
    this.yaw = 0;
    this.vx = 0; this.vz = 0; this.vy = 0; this.air = false; this.ay = 0;
    this.dead = false; this.active = false; this.alert = false;
    this.form = 'colossus';
    this.nextForm = 'colossus';
    this.state = 'dormant';
    this.stT = 0;
    this.cd = 1.1;
    this.morphCd = 11.5;
    this.thresholds = [0.80, 0.60, 0.40, 0.20];
    this.poiseAcc = 0;
    this.phase = 0;
    this.wheelSpin = 0;
    this.wheelPasses = 0;
    this.wheelHitCd = 0;
    this.jawOpen = 0;
    this.lastHit = -1;
    this.scale = 1.0;
    this.corpseOwned = false;
    this.corpse = null;
    this.pendingMorph = false;
    this.revTurnEnd = 0.45;
    this.scatterT = 0;
    this.buildRig();
  }

  buildRig() {
    const g = ossuaryGeos(), mat = getMat();
    this.root = new THREE.Group();
    this.bones = [];

    const addBone = (kind, mesh, idx = 0) => {
      this.root.add(mesh);
      const b = {
        kind, idx, mesh,
        pos: new THREE.Vector3(),
        rot: new THREE.Euler(),
        tgtPos: new THREE.Vector3(),
        tgtRot: new THREE.Euler(),
        srcPos: new THREE.Vector3(),
        srcRot: new THREE.Euler(),
        orbitR: 1.55 + (this.bones.length % 7) * 0.28,
        orbitH: 0.75 + ((this.bones.length * 0.37) % 2.4),
        orbitSpd: (this.bones.length % 2 ? 1 : -1) * (6.5 + (this.bones.length % 5) * 1.15),
        orbitPh: this.bones.length * 0.85,
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
      };
      this.bones.push(b);
      return b;
    };

    // 1. skull (1 bone) + hinged jaw child
    const skullMesh = new THREE.Mesh(g.skull, mat);
    this.jaw = new THREE.Mesh(g.jaw, mat);
    this.jaw.position.set(0, -0.14, 0.04);
    skullMesh.add(this.jaw);
    this.bSkull = addBone('skull', skullMesh, 0);

    // 2. core (1 bone) + dynamic violet point light
    this.bCore = addBone('core', new THREE.Mesh(g.core, mat), 0);
    this.light = addLight(this.pos.x, this.y + 2.0, this.pos.z, 0x8844ff, 12, 0.55, true);

    // 3. spine[0..7] (8 bones)
    this.bSpine = [];
    for (let i = 0; i < 8; i++) this.bSpine.push(addBone('spine', new THREE.Mesh(g.vertebra, mat), i));

    // 4. ribs[0..9] (10 bones: 5L / 5R)
    this.bRibs = [];
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(g.rib, mat);
      if (i % 2 === 0) m.scale.x = -1; // left ribs mirrored
      this.bRibs.push(addBone('rib', m, i));
    }

    // 5. limbs[0..11] (12 bones: 10 articulated limb bones + 2 massive bone-scythe blades)
    this.bLimbs = [];
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(i >= 10 ? g.scythe : g.limb, mat);
      if (i === 10) m.scale.x = -1; // left scythe mirrored
      this.bLimbs.push(addBone('limb', m, i));
    }

    // 6. shards[0..5] (6 orbiting bone-spears)
    this.bShards = [];
    for (let i = 0; i < 6; i++) this.bShards.push(addBone('shard', new THREE.Mesh(g.shard, mat), i));

    // Snap initial bone positions to colossus pose
    this.computeFormPose('colossus', 0, {});
    for (const b of this.bones) {
      b.pos.copy(b.tgtPos);
      b.rot.copy(b.tgtRot);
      b.mesh.position.copy(b.pos);
      b.mesh.rotation.copy(b.rot);
    }

    scene.add(this.root);
    this.rig = {
      scale: this.scale,
      dispose: () => {
        scene.remove(this.root);
        removeLight(this.light);
      },
    };
    this.root.position.set(this.pos.x, this.y, this.pos.z);
    this.root.rotation.y = this.yaw;
  }

  wake() {
    if (this.active || this.dead) return;
    this.active = true;
    this.alert = true;
    this.state = 'chase';
    this.stT = 0;
    this.cd = 1.2;
    this.morphCd = 14 + Math.random() * 4;
    if (this.light) this.light.int = 1.35;
    claimBossBar(this, { music: true, prio: 3 });
    sfx.bossRoar();
    shake(0.28);
    msg('The Ossuary Sovereign rises from the marrow', '#d9a6ff');
    emitGlow(this.pos.x, this.y + 2.1, this.pos.z, 24, [0.82, 0.42, 1.0], [0.42, 0.10, 0.85], 4.5, 0.28, 0.04, 0.85);
  }

  pickNextForm() {
    const ratio = this.hp / this.maxHp;
    const pool = ratio <= 0.55 ? OSSUARY_FORMS : ['colossus', 'spider', 'wheel'];
    // Guarantee Wyrm makes a dramatic debut right when crossing 50% HP!
    if (ratio <= 0.55 && !this.wyrmSeen && this.form !== 'wyrm') {
      this.wyrmSeen = true;
      return 'wyrm';
    }
    const choices = pool.filter((f) => f !== this.form);
    return choices[Math.floor(Math.random() * choices.length)] || 'colossus';
  }

  startMorph(targetForm) {
    this.nextForm = targetForm || this.pickNextForm();
    this.state = 'morphing';
    this.stT = 0;
    this.air = false; this.ay = 0; this.vy = 0;
    this.vx = 0; this.vz = 0;
    this.morphCd = 14 + Math.random() * 4;
    this.poiseAcc = 0;
    for (const b of this.bones) {
      b.srcPos.copy(b.pos);
      b.srcRot.copy(b.rot);
    }
    sfx.bossRoar();
    shake(0.32);
    emitGlow(this.pos.x, this.y + 2.0, this.pos.z, 34, [0.86, 0.48, 1.0], [0.40, 0.08, 0.85], 5.6, 0.30, 0.05, 0.9);
    emitBits(this.pos.x, this.y + 1.8, this.pos.z, this.y, 18, [0.86, 0.80, 0.68], 4.8, 0.09, 0.8);
    const labels = {
      colossus: 'The Sovereign knits into a Bone Colossus',
      spider: 'The Sovereign splays into an Arachnid Horror',
      wheel: 'The Sovereign locks into a Spinning Bone-Wheel',
      wyrm: 'The Sovereign uncoils into a Towering Bone-Wyrm',
    };
    msg(labels[this.nextForm] || 'The Ossuary Sovereign shifts form', '#d9a6ff');
  }

  takeHit(dmg, poise, from, o = {}) {
    if (this.dead || G.t === this.lastHit) return;
    this.lastHit = G.t;
    const morphRed = this.state === 'morphing' ? 0.65 : 1.0;
    const d = applyArmor(dmg * morphRed, this.armor, o);
    this.hp -= d;
    G.spawnDmg?.(this, d, { crit: o.back || o.head || o.crit, label: o.crit ? 'Crit' : '' });
    emitBits(this.pos.x, this.y + 1.4, this.pos.z, this.y, 10, [0.86, 0.80, 0.68], 4.0, 0.08, 0.8);
    emitGlow(this.pos.x, this.y + 1.5, this.pos.z, 6, [0.78, 0.38, 1.0], [0.4, 0.1, 0.8], 2.8, 0.18, 0.03, 0.45);
    sfx.flesh(o.heavy);
    if (this.hp <= 0) { this.die(); return; }
    if (!this.active) this.wake();

    // Immediate morph on crossing 80%, 60%, 40%, 20% HP! (Never swallow thresholds during an active morph)
    const ratio = this.hp / this.maxHp;
    if (this.thresholds.length && ratio <= this.thresholds[0]) {
      if (this.state !== 'morphing') {
        while (this.thresholds.length && ratio <= this.thresholds[0]) this.thresholds.shift();
        this.pendingMorph = false;
        this.startMorph();
        return;
      }
      this.pendingMorph = true;
    }

    // Brief super-armor during morphing
    if (this.state === 'morphing') return;
    this.poiseAcc += poise;
    if (this.poiseAcc >= this.poise) {
      this.poiseAcc = 0;
      this.state = 'stagger'; this.stT = 0; this.stDur = 1.15;
      this.air = false; this.ay = 0; this.vy = 0;
      const dx = this.pos.x - from.x, dz = this.pos.z - from.z, len = Math.hypot(dx, dz) || 1;
      this.vx = (dx / len) * 2.5; this.vz = (dz / len) * 2.5;
      sfx.clang();
    }
  }

  die() {
    this.dead = true; this.active = false; this.state = 'dead'; this.stT = 0; this.hp = 0;
    this.vx = this.vz = this.vy = 0; this.air = false; this.ay = 0;
    releaseBossBar(this);
    sfx.victory();
    shake(0.35);
    msg('The Ossuary Sovereign is slain', '#d9a6ff');
    G.showVictory?.('The Ossuary Sovereign', 1100);
    markSlain(this.bossKey);
    markSlain('mine_boss_cleared');
    G.clearBossMarker?.({ kind: 'mine', mineId: this.mine?.id, x: this.pos.x, z: this.pos.z });

    // Huge violet burst & bone scatter outward onto sanctum floor
    emitGlow(this.pos.x, this.y + 1.8, this.pos.z, 46, [0.90, 0.56, 1.0], [0.42, 0.08, 0.85], 6.8, 0.34, 0.05, 1.1);
    emitBits(this.pos.x, this.y + 1.5, this.pos.z, this.y, 32, [0.88, 0.82, 0.70], 6.0, 0.10, 1.1);
    G.shock?.(this.pos.x, this.y, this.pos.z);

    for (const b of this.bones) {
      const a = Math.random() * 6.283;
      const sp = 2.0 + Math.random() * 4.2;
      b.vel.set(Math.cos(a) * sp, 2.2 + Math.random() * 3.8, Math.sin(a) * sp);
      b.angVel.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
    }

    // Permanent lootable Reliquary of the Ossuary with guaranteed pinnacle endgame relics
    const cont = ossuaryLoot();
    const cid = 'boss:' + this.bossKey;
    G.corpses = G.corpses.filter((c) => c.id !== cid);
    this.corpse = addCorpse(this.pos.x, this.y, this.pos.z, 'Reliquary of the Ossuary', cont, this.rig, true, cid);
    this.corpseOwned = true;
    RELIQUARY_CONTS.set(this.bossKey, { x: this.pos.x, y: this.y, z: this.pos.z, cont });
  }

  dispose(force = false) {
    releaseBossBar(this);
    if (force && this.corpse) {
      if (this.corpse.cont) RELIQUARY_CONTS.set(this.bossKey, { x: this.corpse.x, y: this.corpse.y, z: this.corpse.z, cont: this.corpse.cont });
      const ci = G.corpses.indexOf(this.corpse);
      if (ci >= 0) G.corpses.splice(ci, 1);
      this.corpse = null;
    }
    if (force || !this.corpseOwned) this.rig.dispose();
    else removeLight(this.light);
  }

  fireSpearFan(count, spreadRad, speed = 19, yOff = 1.65) {
    const origin = new THREE.Vector3(this.pos.x, this.y + yOff, this.pos.z);
    const tgY = (P.y + 1.05) - origin.y;
    const dh = Math.max(2, flat(P.pos.x, P.pos.z, origin.x, origin.z));
    const baseYaw = this.atkYaw ?? Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
    for (let i = 0; i < count; i++) {
      const frac = count > 1 ? (i / (count - 1)) - 0.5 : 0;
      const a = baseYaw + frac * spreadRad;
      const dir = new THREE.Vector3(Math.sin(a) * dh, tgY + 0.15, Math.cos(a) * dh).normalize();
      const spOrigin = origin.clone().addScaledVector(dir, 0.9);
      spawnProj('bonespear', this.mine, spOrigin, dir, speed, 42, { bleed: 0.30, grav: 0.35, src: this.pos });
    }
    sfx.whoosh(1.2);
    emitGlow(origin.x, origin.y, origin.z, 16, [0.85, 0.48, 1.0], [0.42, 0.10, 0.85], 3.8, 0.22, 0.03, 0.45);
  }

  fireRadialNova(count = 10, speed = 17.5) {
    const origin = new THREE.Vector3(this.pos.x, this.y + 1.25, this.pos.z);
    for (let i = 0; i < count; i++) {
      const a = this.yaw + (i / count) * Math.PI * 2;
      const dir = new THREE.Vector3(Math.sin(a), 0.03, Math.cos(a)).normalize();
      const spOrigin = origin.clone().addScaledVector(dir, 0.9);
      spawnProj('bonespear', this.mine, spOrigin, dir, speed, 38, { bleed: 0.28, grav: 0.35, src: this.pos });
    }
  }

  // Computes exact target local { pos, rot } for all 38 bones in any of the 4 anatomical forms!
  computeFormPose(form, t, anim = {}) {
    const stride = anim.stride || 0;
    const swing = anim.swing || 0;       // -1..+1 attack arm/tail motion
    const raise = anim.raise || 0;       // 0..1 overhead windup / rear-up
    const crouch = anim.crouch || 0;     // 0..1 spider pounce crouch
    const spin = anim.spin || 0;         // wheel rotation angle
    const set = (b, x, y, z, rx = 0, ry = 0, rz = 0) => {
      b.tgtPos.set(x, y, z);
      b.tgtRot.set(rx, ry, rz);
    };

    if (form === 'colossus') {
      // Standing Bone Titan Warlord (~3.6m tall)
      const bob = Math.sin(t * 2.2) * 0.06 + Math.abs(Math.sin(this.phase)) * 0.08 * stride;
      const lean = raise * -0.25 + swing * 0.18;
      set(this.bSkull, 0, 3.28 + bob, 0.16 + lean * 0.3, lean * 0.4, Math.sin(t * 1.4) * 0.08, 0);
      set(this.bCore, 0, 2.28 + bob, 0.08, t * 0.7, t * 1.6, 0);

      for (let i = 0; i < 8; i++) {
        const y = 1.25 + i * 0.24 + bob;
        const z = -0.10 + Math.sin(i * 0.4) * 0.06 + lean * (i * 0.03);
        set(this.bSpine[i], 0, y, z, lean * 0.2, 0, 0);
      }
      for (let i = 0; i < 10; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const row = Math.floor(i / 2);
        const y = 1.85 + row * 0.21 + bob;
        const sc = 0.85 + Math.sin((row / 4) * Math.PI) * 0.3;
        set(this.bRibs[i], side * 0.14 * sc, y, -0.05 + lean * 0.1, 0.08, side * 0.12, side * -0.08);
      }
      // Legs (limbs 0..3)
      const legL = Math.sin(this.phase) * 0.52 * stride;
      const legR = Math.sin(this.phase + Math.PI) * 0.52 * stride;
      set(this.bLimbs[0], -0.36, 0.92, legL * 0.28, legL, 0, 0.05);
      set(this.bLimbs[1], 0.36, 0.92, legR * 0.28, legR, 0, -0.05);
      set(this.bLimbs[2], -0.38, 0.38, legL * 0.42 - 0.05, -legL * 0.4, 0, 0.03);
      set(this.bLimbs[3], 0.38, 0.38, legR * 0.42 - 0.05, -legR * 0.4, 0, -0.03);

      // Shoulders/Pauldrons (limbs 8..9)
      set(this.bLimbs[8], -0.78, 2.86 + bob, 0, 0, 0, 1.22);
      set(this.bLimbs[9], 0.78, 2.86 + bob, 0, 0, 0, -1.22);

      // Arms (limbs 4..7) & Twin Scythes (limbs 10..11)
      const armPitch = -0.35 - raise * 2.15 + swing * 1.45;
      const armSpread = 0.22 + (anim.cleave ? Math.abs(swing) * 0.65 : 0);
      const swL = anim.cleave ? swing * 1.35 : 0;
      const swR = anim.cleave ? -swing * 1.35 : 0;

      set(this.bLimbs[4], -0.96, 2.38 + bob + raise * 0.45, 0.14 + Math.sin(armPitch) * -0.25, armPitch, swL * 0.4, armSpread);
      set(this.bLimbs[5], 0.96, 2.38 + bob + raise * 0.45, 0.14 + Math.sin(armPitch) * -0.25, armPitch, swR * 0.4, -armSpread);
      const handY = 1.65 + bob + raise * 1.65 - Math.max(0, swing) * 0.75;
      const handZ = 0.45 + Math.max(0, swing) * 0.85 - raise * 0.25;
      set(this.bLimbs[6], -1.08 - swL * 0.25, handY + 0.25, handZ * 0.7, armPitch - 0.4, swL * 0.6, 0.2);
      set(this.bLimbs[7], 1.08 - swR * 0.25, handY + 0.25, handZ * 0.7, armPitch - 0.4, swR * 0.6, -0.2);
      set(this.bLimbs[10], -1.16 - swL * 0.35, handY, handZ + 0.22, 0.65 - raise * 2.0 + swing * 1.7, -0.35 + swL, 0.25);
      set(this.bLimbs[11], 1.16 - swR * 0.35, handY, handZ + 0.22, 0.65 - raise * 2.0 + swing * 1.7, 0.35 + swR, -0.25);

      // Orbiting halo of 6 bone-spears
      for (let i = 0; i < 6; i++) {
        const a = t * 1.35 + (i / 6) * Math.PI * 2;
        set(this.bShards[i], Math.cos(a) * 1.55, 2.45 + Math.sin(a * 2) * 0.25 + bob, -0.35 + Math.sin(a) * 0.95, 0.25, -a, Math.cos(a) * 0.2);
      }
    } else if (form === 'spider') {
      // Arachnid Bone-Horror (~3.4m wide, low)
      const h = 0.96 - crouch * 0.34 + raise * 0.45 + Math.sin(t * 3.5) * 0.04;
      set(this.bSkull, 0, h - 0.06 + raise * 0.35, 1.38, 0.22 - raise * 0.55, Math.sin(t * 3) * 0.12, 0);
      set(this.bCore, 0, h + 0.12, -0.05, t * 1.1, t * 2.2, 0);

      // Horizontal spine
      for (let i = 0; i < 8; i++) {
        const z = 1.02 - i * 0.34;
        const y = h + (i > 4 ? (i - 4) * 0.08 : 0);
        set(this.bSpine[i], 0, y, z, Math.PI / 2, 0, 0);
      }
      // Splayed wide rib carapace
      for (let i = 0; i < 10; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const row = Math.floor(i / 2);
        const z = 0.82 - row * 0.40;
        set(this.bRibs[i], side * 0.36, h + 0.10, z, 0.25, side * -0.45, side * -0.55);
      }
      // 6 jointed wide-splayed bone legs (limbs 0..5 femurs, limbs 6..11 lower legs/scythe tips)
      const zAnchors = [0.68, 0.02, -0.68];
      for (let i = 0; i < 6; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const pair = Math.floor(i / 2);
        const zA = zAnchors[pair];
        const ph = this.phase * 1.7 + (pair + (side > 0 ? 0 : 1)) * Math.PI;
        const step = Math.sin(ph) * 0.32 * stride;
        const lift = Math.max(0, Math.cos(ph)) * 0.22 * stride;
        const frontRaise = pair === 0 ? (raise * 0.75 + Math.max(0, swing) * 0.5) : 0;

        // Upper femur (limbs 0..5)
        set(
          this.bLimbs[i],
          side * 0.92, h + 0.24 + lift * 0.5 + frontRaise, zA + step * 0.5,
          0.1 + step * 0.4, side * (pair === 0 ? -0.35 : pair === 2 ? 0.35 : 0), side * (1.15 - crouch * 0.3)
        );
        // Lower shin / front scythe-claws (limbs 6..11; pairs 0 gets scythes 10..11!)
        const lowIdx = pair === 0 ? (side < 0 ? 10 : 11) : (pair === 1 ? (side < 0 ? 6 : 7) : (side < 0 ? 8 : 9));
        set(
          this.bLimbs[lowIdx],
          side * 1.58, 0.48 + lift + frontRaise * 0.85, zA + (pair === 0 ? 0.48 + swing * 0.5 : step * 0.85),
          pair === 0 ? (0.45 + swing * 1.1) : 0.08,
          side * (pair === 0 ? 0.4 : 0),
          side * -0.32
        );
      }
      // Poised dorsal bone-spears fanned above carapace
      for (let i = 0; i < 6; i++) {
        const fan = (i - 2.5) * 0.26;
        set(this.bShards[i], Math.sin(fan) * 1.1, h + 0.65 + raise * 0.35 + Math.sin(t * 4 + i) * 0.08, -0.25 + Math.cos(fan) * 0.35, 1.25 - raise * 0.25, fan, 0);
      }
    } else if (form === 'wheel') {
      // Spinning Bone-Wheel Juggernaut (~2.5m vertical wheel)
      const cy = 1.32, R = 1.18;
      const th = spin;
      set(this.bCore, 0, cy, 0, th, t * 2.5, 0);
      set(this.bSkull, 0, cy, 0.34, Math.sin(t * 4) * 0.1, 0, Math.sin(t * 3) * 0.08);

      // 8 spine + 10 ribs = 18 bones forming a giant vertical spiked ring around X axis!
      const ringBones = [...this.bSpine, ...this.bRibs];
      for (let i = 0; i < 18; i++) {
        const a = th + (i / 18) * Math.PI * 2;
        const y = cy + Math.cos(a) * R;
        const z = Math.sin(a) * R;
        const isRib = i >= 8;
        set(ringBones[i], isRib ? (i % 2 ? 0.14 : -0.14) : 0, y, z, a + (isRib ? 0.35 : Math.PI / 2), 0, isRib ? (i % 2 ? -0.45 : 0.45) : 0);
      }
      // 10 radial spoke limbs (limbs 0..9)
      for (let i = 0; i < 10; i++) {
        const a = th + (i / 10) * Math.PI * 2;
        set(this.bLimbs[i], (i % 2 ? 0.10 : -0.10), cy + Math.cos(a) * (R * 0.52), Math.sin(a) * (R * 0.52), a, 0, 0);
      }
      // Twin axle scythes jutting left & right (limbs 10..11)
      set(this.bLimbs[10], -0.92, cy, 0, th * 1.5, 0, Math.PI / 2);
      set(this.bLimbs[11], 0.92, cy, 0, -th * 1.5, 0, -Math.PI / 2);

      // 6 bone-spears spinning tight around the rim
      for (let i = 0; i < 6; i++) {
        const a = -th * 1.3 + (i / 6) * Math.PI * 2;
        set(this.bShards[i], Math.sin(a * 2) * 0.38, cy + Math.cos(a) * (R + 0.42), Math.sin(a) * (R + 0.42), a + Math.PI / 2, 0, 0);
      }
    } else {
      // 'wyrm': Coiled Bone-Serpent Sovereign (~4.5m tall!)
      const sway = Math.sin(t * 2.1) * 0.35 + swing * 0.95;
      const rear = raise * 0.65;
      const lung = Math.max(0, swing) * (anim.jawStrike ? 1.85 : 0);
      const headY = 4.25 + rear - lung * 1.45;
      const headZ = 0.72 + lung * 1.15 - rear * 0.4;
      set(this.bSkull, sway * 0.7, headY, headZ, 0.25 - rear * 0.55 + lung * 0.55, sway * 0.4, 0);
      set(this.bCore, sway * 0.35, 2.75 + rear * 0.3 - lung * 0.45, 0.32 + lung * 0.4, t * 0.8, t * 2.0, 0);

      // Towering S-curved vertebral neck & torso (spine 0..7)
      for (let i = 0; i < 8; i++) {
        const f = i / 7; // 0 = base, 1 = top of neck
        const y = 0.62 + f * (3.25 + rear - lung * 1.25);
        const z = -0.35 + Math.sin(f * Math.PI * 1.35) * 0.58 + f * lung * 0.95;
        const x = sway * f * 0.65 + Math.sin(t * 2.6 - f * 3.0) * 0.14;
        set(this.bSpine[i], x, y, z, -0.25 + f * 0.55 + lung * 0.3, sway * 0.3, 0);
      }
      // Flaring cobra-hood ribs along upper neck/chest (ribs 0..9)
      for (let i = 0; i < 10; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const row = Math.floor(i / 2);
        const f = 0.42 + row * 0.13;
        const y = 1.95 + row * 0.42 + rear * 0.45 - lung * 0.65;
        const flare = 0.35 + Math.sin((row / 4) * Math.PI) * 0.55;
        set(this.bRibs[i], sway * f * 0.6 + side * flare * 0.55, y, 0.15 + lung * 0.5, 0.15, side * -0.55, side * -0.35);
      }
      // Massive coiled & whipping skeletal tail (limbs 0..9)
      for (let i = 0; i < 10; i++) {
        const f = i / 9;
        const tailAng = -Math.PI * 0.6 + f * 2.8 + swing * (anim.tailSweep ? 1.85 : 0.25);
        const rad = 0.95 + f * 1.65;
        const x = Math.sin(tailAng) * rad;
        const z = -0.45 - Math.cos(tailAng) * rad * 0.75;
        const y = 0.32 + (1 - f) * 0.45 + Math.sin(t * 3 - i * 0.6) * 0.08;
        set(this.bLimbs[i], x, y, z, Math.PI / 2, tailAng, 0.3);
      }
      // Twin crest bone-scythe wings framing the hood (limbs 10..11)
      set(this.bLimbs[10], sway * 0.5 - 1.05, 3.15 + rear * 0.4 - lung * 0.7, -0.05 + lung * 0.4, -0.25 + lung * 0.8, -0.55, 0.72);
      set(this.bLimbs[11], sway * 0.5 + 1.05, 3.15 + rear * 0.4 - lung * 0.7, -0.05 + lung * 0.4, -0.25 + lung * 0.8, 0.55, -0.72);

      // Spiraling violet bone-spears along the serpent column
      for (let i = 0; i < 6; i++) {
        const a = t * 1.9 + i * 1.05;
        const y = 1.2 + i * 0.52 + Math.sin(t * 3 + i) * 0.18;
        set(this.bShards[i], Math.cos(a) * 1.45, y, Math.sin(a) * 1.25, 0.35, -a, 0.15);
      }
    }
  }

  chooseAttack(d) {
    this.stT = 0;
    this.hitDone = false;
    this.hitDone2 = false;
    this.atkYaw = Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
    this.aimPos = new THREE.Vector3(P.pos.x, P.y, P.pos.z);

    if (this.form === 'colossus') {
      if (d < 4.2) {
        this.state = Math.random() < 0.55 ? 'c_cleave' : 'c_slam';
      } else {
        this.state = Math.random() < 0.68 ? 'c_lunge' : 'c_slam';
      }
      sfx.zattack(this.pos, true);
    } else if (this.form === 'spider') {
      if (d < 3.5) {
        this.state = Math.random() < 0.65 ? 's_swipe' : 's_volley';
      } else if (d < 8.5) {
        this.state = Math.random() < 0.58 ? 's_pounce' : 's_volley';
      } else {
        this.state = Math.random() < 0.45 ? 's_pounce' : 's_volley';
      }
      sfx.zattack(this.pos, true);
    } else if (this.form === 'wheel') {
      if (d < 4.2 && Math.random() < 0.48) {
        this.state = 'w_nova';
      } else {
        this.state = 'w_charge';
        this.wheelPasses = this.hp < this.maxHp * 0.5 ? 2 : 1;
        this.wheelHitCd = 0;
        this.revTurnEnd = 0.45;
      }
      sfx.zalert(this.pos);
    } else {
      // wyrm
      if (d < 4.6) {
        this.state = Math.random() < 0.52 ? 'y_sweep' : 'y_jaw';
      } else if (d < 7.5 && Math.random() < 0.45) {
        this.state = 'y_jaw';
      } else {
        this.state = 'y_barrage';
      }
      sfx.zattack(this.pos, true);
    }
  }

  update(dt) {
    this.stT += dt;

    // Dead: scatter bones onto sanctum floor and fade light
    if (this.dead) {
      const dd = flat(P.pos.x, P.pos.z, this.pos.x, this.pos.z);
      this.root.visible = dd <= 75 && sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 24);
      this.scatterT += dt;
      if (this.scatterT < 2.2) {
        for (const b of this.bones) {
          b.vel.y -= 14 * dt;
          b.pos.addScaledVector(b.vel, dt);
          if (b.pos.y < 0.14) {
            b.pos.y = 0.14;
            b.vel.y = Math.abs(b.vel.y) * 0.25;
            b.vel.x *= 0.62; b.vel.z *= 0.62;
            b.angVel.multiplyScalar(0.55);
          }
          b.rot.x += b.angVel.x * dt;
          b.rot.y += b.angVel.y * dt;
          b.rot.z += b.angVel.z * dt;
          b.mesh.position.copy(b.pos);
          b.mesh.rotation.copy(b.rot);
        }
      }
      if (this.light) {
        this.light.int = Math.max(0, this.light.int - dt * 1.1);
        if (this.light.int <= 0.01) { removeLight(this.light); this.light = null; }
      }
      this.pos.y = this.y;
      return;
    }

    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz), dy = Math.abs(P.y - this.y);
    const pv = playerAlive();
    const toP = Math.atan2(dx, dz);
    const nearRealm = d <= 75 && sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 24);

    // Dormant wait until player enters Ossuary Sanctum at same vertical level & realm
    if (!this.active) {
      this.root.visible = nearRealm;
      if (this.light) this.light.on = nearRealm;
      if (!nearRealm) return;
      if (pv && dy < 5.5 && d < 17.5 && sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 5.5) && mineLOS(this.mine, this.pos.x, this.y + 1.8, this.pos.z, P.pos.x, P.y + 1.2, P.pos.z)) {
        this.wake();
      } else {
        this.computeFormPose('colossus', G.t * 0.4, {});
        for (const b of this.bones) {
          b.pos.lerp(b.tgtPos, clamp(dt * 4, 0, 1));
          b.mesh.position.copy(b.pos);
          b.mesh.rotation.copy(b.tgtRot);
        }
        if (this.light) {
          this.light.pos.set(this.pos.x, this.y + 2.2, this.pos.z);
          this.light.int = 0.95 + 0.22 * Math.sin(G.t * 2.0);
          this.light.range = 18;
        }
        this.pos.y = this.y;
        return;
      }
    }
    this.root.visible = nearRealm;
    if (this.light) this.light.on = nearRealm;

    // Reset cleanly if player dies or leaves sanctum far behind (or exits underground)
    if (!pv || dy > 10 || !sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 10) || flat(P.pos.x, P.pos.z, this.home.x, this.home.z) > 34) {
      releaseBossBar(this);
      this.active = false; this.alert = false; this.state = 'dormant'; this.stT = 0;
      this.form = 'colossus'; this.nextForm = 'colossus';
      this.numY = 3.1; this.lockY = 1.75;
      this.vx = 0; this.vz = 0; this.vy = 0; this.ay = 0; this.air = false;
      this.poiseAcc = 0; this.jawOpen = 0; this.wyrmSeen = false; this.pendingMorph = false;
      this.thresholds = [0.80, 0.60, 0.40, 0.20];
      this.hp = this.maxHp;
      this.pos.set(this.home.x, this.home.y, this.home.z);
      this.y = safeFloor(this.mine, this.pos.x, this.pos.z, this.home.y);
      this.pos.y = this.y;
      this.root.position.set(this.pos.x, this.y, this.pos.z);
      return;
    }

    this.cd -= dt;
    if (this.state !== 'morphing') this.morphCd -= dt;
    this.jawOpen = damp(this.jawOpen, 0, 6, dt);

    let tx = 0, tz = 0, spd = 0, face = null, manual = false;
    const anim = { stride: 0, swing: 0, raise: 0, crouch: 0, spin: this.wheelSpin };

    // ---------------- state machine ----------------
    switch (this.state) {
      case 'chase': {
        if (this.pendingMorph && this.stT > 0.6) {
          this.pendingMorph = false;
          const ratio = this.hp / this.maxHp;
          while (this.thresholds.length && ratio <= this.thresholds[0]) this.thresholds.shift();
          this.startMorph();
          break;
        }
        if (this.morphCd <= 0) {
          this.startMorph();
          break;
        }
        face = toP;
        const aggroRange = this.form === 'colossus' ? 6.8 : this.form === 'wyrm' ? 11.5 : 13.0;
        if (this.cd <= 0 && d < aggroRange && dy < 4.5) {
          this.chooseAttack(d);
          break;
        }
        const moveSpd = this.form === 'spider' ? 5.6 : this.form === 'wheel' ? 5.2 : this.form === 'wyrm' ? 3.5 : 3.9;
        const stopD = this.form === 'colossus' ? 2.8 : this.form === 'wyrm' ? 3.4 : 2.6;
        tx = dx; tz = dz;
        spd = d > stopD ? moveSpd : 0;
        break;
      }

      case 'morphing': {
        // LIVE 38-BONE CYCLONE REARRANGEMENT (1.35s)
        manual = true;
        this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt);
        this.jawOpen = 0.65;
        const dur = 1.35;
        const u = clamp(this.stT / dur, 0, 1);
        this.computeFormPose(this.nextForm, G.t, { spin: this.wheelSpin });

        if (u < 0.45) {
          // Detach outward into fast-spinning violet vortex
          const k = smooth(0, 0.45, u);
          for (const b of this.bones) {
            const ang = b.orbitPh + this.stT * b.orbitSpd;
            const ox = Math.cos(ang) * b.orbitR;
            const oy = b.orbitH + Math.sin(this.stT * 6 + b.orbitPh) * 0.35;
            const oz = Math.sin(ang) * b.orbitR;
            b.pos.set(lerp(b.srcPos.x, ox, k), lerp(b.srcPos.y, oy, k), lerp(b.srcPos.z, oz, k));
            b.rot.set(
              b.srcRot.x + this.stT * 6.5 * k,
              b.srcRot.y + this.stT * 8.0 * k,
              b.srcRot.z + this.stT * 5.0 * k
            );
          }
          if (Math.random() < dt * 24) {
            emitGlow(this.pos.x, this.y + 1.8, this.pos.z, 2, [0.85, 0.45, 1.0], [0.45, 0.1, 0.85], 4.5, 0.22, 0.04, 0.45);
          }
        } else {
          // Snap smoothly into the exact anatomical arrangement of nextForm!
          const k = smooth(0.45, 1.0, u);
          const snap = 1 - Math.pow(1 - k, 3);
          for (const b of this.bones) {
            const ang = b.orbitPh + this.stT * b.orbitSpd * (1 - k * 0.6);
            const ox = Math.cos(ang) * b.orbitR;
            const oy = b.orbitH + Math.sin(this.stT * 6 + b.orbitPh) * 0.25;
            const oz = Math.sin(ang) * b.orbitR;
            b.pos.set(lerp(ox, b.tgtPos.x, snap), lerp(oy, b.tgtPos.y, snap), lerp(oz, b.tgtPos.z, snap));
            b.rot.set(
              dampA(b.rot.x, b.tgtRot.x, 14, dt),
              dampA(b.rot.y, b.tgtRot.y, 14, dt),
              dampA(b.rot.z, b.tgtRot.z, 14, dt)
            );
          }
        }

        if (u >= 1.0) {
          this.form = this.nextForm;
          this.state = 'chase';
          this.stT = 0;
          this.cd = 0.65;
          // Update lock/UI heights per silhouette
          this.numY = this.form === 'wyrm' ? 4.3 : this.form === 'colossus' ? 3.4 : this.form === 'wheel' ? 2.6 : 1.7;
          this.lockY = this.form === 'wyrm' ? 2.5 : this.form === 'colossus' ? 1.85 : this.form === 'wheel' ? 1.35 : 0.95;
          // Impact bone-clatter shockwave!
          G.shock?.(this.pos.x, this.y, this.pos.z);
          sfx.slam(); shake(0.28);
          emitGlow(this.pos.x, this.y + 1.6, this.pos.z, 26, [0.9, 0.55, 1.0], [0.4, 0.1, 0.85], 5.2, 0.26, 0.04, 0.7);
          emitBits(this.pos.x, this.y + 1.2, this.pos.z, this.y, 16, [0.86, 0.80, 0.68], 4.5, 0.09, 0.75);
          if (d < 2.8 && dy < 2.4) hurtPlayer(32, this.pos, { heavy: true, bleed: 0 });
        }
        break;
      }

      // ---- FORM 1: COLOSSUS ATTACKS ----
      case 'c_cleave': {
        manual = true; anim.cleave = true;
        const wind = 0.56, act = 0.26, end = 1.18;
        this.vx = damp(this.vx, 0, 8, dt); this.vz = damp(this.vz, 0, 8, dt);
        if (this.stT < wind) {
          if (this.stT < 0.22) this.yaw = dampA(this.yaw, this.atkYaw, 7, dt);
          anim.swing = -smooth(0, wind, this.stT);
        } else if (this.stT < wind + act) {
          const k = (this.stT - wind) / act;
          anim.swing = lerp(-1, 1.25, k);
          if (!this.hitDone && k > 0.35) {
            this.hitDone = true;
            sfx.whoosh(1.4);
            if (d < 3.9 && dy < 2.4 && Math.abs(wrapA(toP - this.yaw)) < 1.1) {
              const res = hurtPlayer(52, this.pos, { heavy: false, bleed: 0.30 });
              if (res === 'hit') sfx.flesh(true);
            }
          }
        } else {
          anim.swing = lerp(1.25, 0, smooth(wind + act, end, this.stT));
        }
        if (this.stT >= end) { this.state = 'chase'; this.stT = 0; this.cd = 0.95 + Math.random() * 0.45; }
        break;
      }

      case 'c_slam': {
        // Titan Bone-Crusher Slam: 1.1s overhead windup -> 3.8m shockwave + 48 dmg!
        manual = true;
        const wind = 1.10, act = 0.22, end = 1.80;
        this.vx = damp(this.vx, 0, 9, dt); this.vz = damp(this.vz, 0, 9, dt);
        if (this.stT < wind) {
          if (this.stT < 0.36) this.yaw = dampA(this.yaw, this.atkYaw, 6, dt);
          anim.raise = smooth(0, wind * 0.85, this.stT);
          this.jawOpen = 0.55;
          if (Math.random() < dt * 12) emitGlow(this.pos.x, this.y + 3.4, this.pos.z, 1, [0.85, 0.45, 1.0], [0.4, 0.1, 0.8], 2.0, 0.18, 0.03, 0.35);
        } else if (this.stT < wind + act) {
          const k = (this.stT - wind) / act;
          anim.raise = lerp(1, 0, k);
          anim.swing = lerp(0, 1.35, k);
          if (!this.hitDone && k > 0.45) {
            this.hitDone = true;
            const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
            const ix = this.pos.x + fx * 1.9, iz = this.pos.z + fz * 1.9;
            G.shock?.(ix, this.y, iz);
            sfx.slam(); shake(0.36);
            emitGlow(ix, this.y + 0.4, iz, 24, [0.86, 0.48, 1.0], [0.42, 0.08, 0.85], 5.4, 0.28, 0.04, 0.7);
            emitSmoke(ix, this.y, iz, 10, [0.35, 0.30, 0.38], 2.0);
            if (flat(P.pos.x, P.pos.z, ix, iz) < 3.8 && dy < 2.6) {
              const res = hurtPlayer(66, this.pos, { heavy: true, bleed: 0.32 });
              if (res === 'hit') sfx.flesh(true);
            }
          }
        } else {
          anim.swing = lerp(1.35, 0, smooth(wind + act, end, this.stT));
        }
        if (this.stT >= end) { this.state = 'chase'; this.stT = 0; this.cd = 1.15 + Math.random() * 0.5; }
        break;
      }

      case 'c_lunge': {
        // Scythe Cross-Lunge: fast gap-closer
        manual = true; anim.cleave = true;
        const wind = 0.48, dash = 0.34, end = 1.20;
        if (this.stT < wind) {
          if (this.stT < 0.22) this.yaw = dampA(this.yaw, this.atkYaw, 8, dt);
          anim.swing = -0.85;
          this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt);
        } else if (this.stT < wind + dash) {
          const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
          this.vx = fx * 10.5; this.vz = fz * 10.5;
          anim.swing = lerp(-0.85, 1.3, (this.stT - wind) / dash);
          if (!this.hitDone && this.stT > wind + 0.12) {
            this.hitDone = true;
            sfx.whoosh(1.3);
            if (d < 3.4 && dy < 2.2 && Math.abs(wrapA(toP - this.yaw)) < 1.1) {
              const res = hurtPlayer(54, this.pos, { heavy: true, bleed: 0.34 });
              if (res === 'hit') sfx.flesh(true);
            }
          }
        } else {
          this.vx = damp(this.vx, 0, 8, dt); this.vz = damp(this.vz, 0, 8, dt);
          anim.swing = lerp(1.3, 0, smooth(wind + dash, end, this.stT));
        }
        if (this.stT >= end) { this.state = 'chase'; this.stT = 0; this.cd = 0.9 + Math.random() * 0.5; }
        break;
      }

      // ---- FORM 2: SPIDER ATTACKS ----
      case 's_pounce': {
        // Leaping Pounce: crouch, lock aim, vault ~6m forward!
        manual = true;
        const crouchT = 0.54, flt = 0.55, end = 1.45;
        if (this.stT < crouchT) {
          if (this.stT < 0.22) { this.atkYaw = toP; this.aimPos.set(P.pos.x, P.y, P.pos.z); }
          if (this.stT < 0.30) this.yaw = dampA(this.yaw, this.atkYaw, 8, dt);
          anim.crouch = smooth(0, crouchT, this.stT);
          this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt);
        } else if (this.stT < crouchT + flt) {
          if (!this.air) {
            this.air = true;
            const lx = this.aimPos.x - this.pos.x, lz = this.aimPos.z - this.pos.z;
            const ld = Math.hypot(lx, lz) || 1;
            const leapD = clamp(ld, 2.5, 6.8);
            this.vx = (lx / ld) * (leapD / flt);
            this.vz = (lz / ld) * (leapD / flt);
            this.vy = 9.8 * flt * 0.5;
            this.yaw = Math.atan2(lx, lz);
            sfx.whoosh(1.3);
          }
          anim.raise = 0.7;
        } else {
          if (this.air) {
            this.air = false; this.ay = 0; this.vy = 0;
            this.vx *= 0.2; this.vz *= 0.2;
            if (!this.hitDone) {
              this.hitDone = true;
              G.shock?.(this.pos.x, this.y, this.pos.z);
              sfx.slam(); shake(0.28);
              emitSmoke(this.pos.x, this.y, this.pos.z, 9, [0.34, 0.30, 0.36], 1.8);
              if (d < 3.0 && dy < 2.2) {
                const res = hurtPlayer(56, this.pos, { heavy: true, bleed: 0.32 });
                if (res === 'hit') sfx.flesh(true);
              }
            }
          }
          this.vx = damp(this.vx, 0, 8, dt); this.vz = damp(this.vz, 0, 8, dt);
        }
        if (this.stT >= end) { this.air = false; this.ay = 0; this.state = 'chase'; this.stT = 0; this.cd = 0.9 + Math.random() * 0.5; }
        break;
      }

      case 's_swipe': {
        manual = true;
        const wind = 0.36, act = 0.24, end = 0.95;
        if (this.stT < wind) {
          if (this.stT < 0.16) this.yaw = dampA(this.yaw, this.atkYaw, 10, dt);
          anim.raise = smooth(0, wind, this.stT);
          this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt);
        } else if (this.stT < wind + act) {
          const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
          this.vx = fx * 6.5; this.vz = fz * 6.5;
          anim.swing = lerp(0, 1.2, (this.stT - wind) / act);
          if (!this.hitDone && this.stT > wind + 0.08) {
            this.hitDone = true;
            sfx.whoosh(1.1);
            if (d < 3.3 && dy < 2.0 && Math.abs(wrapA(toP - this.yaw)) < 1.2) {
              const res = hurtPlayer(46, this.pos, { bleed: 0.30 });
              if (res === 'hit') sfx.flesh(false);
            }
          }
        } else {
          this.vx = damp(this.vx, 0, 9, dt); this.vz = damp(this.vz, 0, 9, dt);
        }
        if (this.stT >= end) { this.state = 'chase'; this.stT = 0; this.cd = 0.75 + Math.random() * 0.45; }
        break;
      }

      case 's_volley': {
        // 5-Spear Bone Volley in a fan across the sanctum!
        manual = true;
        const wind = 0.65, end = 1.25;
        this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt);
        if (this.stT < 0.26) this.atkYaw = toP;
        if (this.stT < 0.38) this.yaw = dampA(this.yaw, this.atkYaw, 8, dt);
        anim.raise = this.stT < wind + 0.15 ? smooth(0, wind, this.stT) : lerp(1, 0, smooth(wind + 0.15, end, this.stT));
        this.jawOpen = 0.45;
        if (!this.hitDone && this.stT >= wind) {
          this.hitDone = true;
          this.fireSpearFan(6, 0.96, 20.5, 1.45);
        }
        if (this.stT >= end) { this.state = 'chase'; this.stT = 0; this.cd = 1.05 + Math.random() * 0.55; }
        break;
      }

      // ---- FORM 3: WHEEL ATTACKS ----
      case 'w_charge': {
        // Bone-Wheel Charge: rev in place 0.85s -> barrel at 13 m/s for 1.1s, bouncing cleanly off walls!
        // Chains 2 passes below 50% HP!
        manual = true;
        const rev = 0.85, rollDur = 1.10, brake = 0.45, turnEnd = this.revTurnEnd ?? 0.45;
        this.wheelHitCd -= dt;
        if (this.stT < rev) {
          if (this.stT < turnEnd - 0.10) this.atkYaw = toP;
          if (this.stT < turnEnd) this.yaw = dampA(this.yaw, this.atkYaw, 11, dt);
          this.vx = damp(this.vx, 0, 12, dt); this.vz = damp(this.vz, 0, 12, dt);
          this.wheelSpin = wrapA(this.wheelSpin + dt * (8 + (this.stT / rev) * 16));
          if (Math.random() < dt * 26) {
            emitGlow(this.pos.x, this.y + 0.25, this.pos.z, 1, [0.85, 0.48, 1.0], [0.42, 0.08, 0.85], 3.4, 0.18, 0.03, 0.35);
            emitBits(this.pos.x, this.y + 0.15, this.pos.z, this.y, 1, [0.45, 0.42, 0.40], 3.2, 0.07, 0.45);
          }
        } else if (this.stT < rev + rollDur) {
          const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
          this.vx = fx * 13.0; this.vz = fz * 13.0;
          this.wheelSpin = wrapA(this.wheelSpin + dt * 15.5);
          if (Math.random() < dt * 18) emitGlow(this.pos.x, this.y + 0.8, this.pos.z, 1, [0.82, 0.44, 1.0], [0.4, 0.1, 0.85], 2.4, 0.18, 0.03, 0.32);
          if (this.wheelHitCd <= 0 && d < 2.25 && dy < 2.4) {
            this.wheelHitCd = 0.55;
            const res = hurtPlayer(60, this.pos, { heavy: true, bleed: 0.28 });
            if (res === 'hit') { sfx.slam(); shake(0.28); }
          }
        } else if (this.stT < rev + rollDur + brake) {
          this.vx = damp(this.vx, 0, 7, dt); this.vz = damp(this.vz, 0, 7, dt);
          this.wheelSpin = wrapA(this.wheelSpin + dt * 5);
        } else {
          this.wheelPasses--;
          if (this.wheelPasses > 0) {
            // Chain second pass below 50% HP with full turn window!
            this.stT = 0.32;
            this.revTurnEnd = 0.72;
            this.atkYaw = toP;
            this.wheelHitCd = 0;
            sfx.zalert(this.pos);
          } else {
            this.revTurnEnd = 0.45;
            this.state = 'chase'; this.stT = 0; this.cd = 1.05 + Math.random() * 0.5;
          }
        }
        anim.spin = this.wheelSpin;
        break;
      }

      case 'w_nova': {
        // Radial Bone-Nova: shockwave + 8 radial bone shards!
        manual = true;
        const wind = 0.72, end = 1.35;
        this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt);
        this.wheelSpin = wrapA(this.wheelSpin + dt * (this.stT < wind ? 18 : 3));
        anim.spin = this.wheelSpin;
        if (this.stT < wind && Math.random() < dt * 16) {
          emitGlow(this.pos.x, this.y + 1.3, this.pos.z, 1, [0.88, 0.52, 1.0], [0.45, 0.1, 0.85], 3.8, 0.22, 0.03, 0.35);
        }
        if (!this.hitDone && this.stT >= wind) {
          this.hitDone = true;
          G.shock?.(this.pos.x, this.y, this.pos.z);
          sfx.slam(); shake(0.32);
          emitGlow(this.pos.x, this.y + 1.3, this.pos.z, 30, [0.90, 0.54, 1.0], [0.42, 0.08, 0.85], 6.0, 0.28, 0.04, 0.75);
          this.fireRadialNova(10, 17.5);
          if (d < 3.6 && dy < 2.5) {
            const res = hurtPlayer(52, this.pos, { heavy: true, bleed: 0.28 });
            if (res === 'hit') sfx.flesh(true);
          }
        }
        if (this.stT >= end) { this.state = 'chase'; this.stT = 0; this.cd = 1.15 + Math.random() * 0.5; }
        break;
      }

      // ---- FORM 4: WYRM ATTACKS (unlocked below 55% HP) ----
      case 'y_sweep': {
        // Serpent Coil Sweep: huge 2.5 rad tail lash!
        manual = true; anim.tailSweep = true;
        const wind = 0.65, act = 0.30, end = 1.35;
        this.vx = damp(this.vx, 0, 8, dt); this.vz = damp(this.vz, 0, 8, dt);
        if (this.stT < wind) {
          if (this.stT < 0.25) this.yaw = dampA(this.yaw, this.atkYaw, 6, dt);
          anim.swing = -smooth(0, wind, this.stT);
        } else if (this.stT < wind + act) {
          const k = (this.stT - wind) / act;
          anim.swing = lerp(-1, 1.35, k);
          if (!this.hitDone && k > 0.35) {
            this.hitDone = true;
            sfx.whoosh(1.5); shake(0.22);
            emitSmoke(this.pos.x, this.y, this.pos.z, 8, [0.34, 0.28, 0.38], 2.6);
            if (d < 4.5 && dy < 2.5 && Math.abs(wrapA(toP - this.yaw)) < 1.30) {
              const res = hurtPlayer(56, this.pos, { heavy: true, bleed: 0.30 });
              if (res === 'hit') sfx.flesh(true);
            }
          }
        } else {
          anim.swing = lerp(1.35, 0, smooth(wind + act, end, this.stT));
        }
        if (this.stT >= end) { this.state = 'chase'; this.stT = 0; this.cd = 1.0 + Math.random() * 0.5; }
        break;
      }

      case 'y_jaw': {
        // Towering Jaw Strike: 1.0s high rear-up telegraph -> devastating downward lunge + shockwave!
        manual = true; anim.jawStrike = true;
        const wind = 1.00, strike = 0.24, end = 1.75;
        if (this.stT < wind) {
          if (this.stT < 0.35) this.yaw = dampA(this.yaw, this.atkYaw, 6, dt);
          anim.raise = smooth(0, wind * 0.85, this.stT);
          this.jawOpen = 0.78;
          this.vx = damp(this.vx, 0, 9, dt); this.vz = damp(this.vz, 0, 9, dt);
          if (Math.random() < dt * 14) emitGlow(this.pos.x, this.y + 4.4, this.pos.z, 1, [0.88, 0.48, 1.0], [0.42, 0.1, 0.85], 2.4, 0.20, 0.03, 0.4);
        } else if (this.stT < wind + strike) {
          const k = (this.stT - wind) / strike;
          anim.raise = lerp(1, 0, k);
          anim.swing = lerp(0, 1.4, k);
          const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
          this.vx = fx * 8.5; this.vz = fz * 8.5;
          if (!this.hitDone && k > 0.45) {
            this.hitDone = true;
            const ix = this.pos.x + fx * 2.4, iz = this.pos.z + fz * 2.4;
            G.shock?.(ix, this.y, iz);
            sfx.slam(); shake(0.36);
            emitGlow(ix, this.y + 0.5, iz, 28, [0.90, 0.52, 1.0], [0.42, 0.08, 0.85], 5.6, 0.30, 0.04, 0.75);
            emitBits(ix, this.y + 0.3, iz, this.y, 16, [0.86, 0.80, 0.68], 4.8, 0.09, 0.8);
            if (flat(P.pos.x, P.pos.z, ix, iz) < 3.6 && dy < 2.6) {
              const res = hurtPlayer(68, this.pos, { heavy: true, bleed: 0.42 });
              if (res === 'hit') sfx.flesh(true);
            }
          }
        } else {
          this.vx = damp(this.vx, 0, 8, dt); this.vz = damp(this.vz, 0, 8, dt);
          anim.swing = lerp(1.4, 0, smooth(wind + strike, end, this.stT));
        }
        if (this.stT >= end) { this.state = 'chase'; this.stT = 0; this.cd = 1.15 + Math.random() * 0.5; }
        break;
      }

      case 'y_barrage': {
        // Necromantic Soul-Barrage: two staggered waves of violet bone-spears!
        manual = true;
        const w1 = 0.65, w2 = 1.15, end = 1.65;
        this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt);
        if (this.stT < 0.28 || (this.stT > w1 + 0.1 && this.stT < w1 + 0.28)) this.atkYaw = toP;
        this.yaw = dampA(this.yaw, this.atkYaw, 6, dt);
        anim.raise = this.stT < w2 + 0.15 ? 0.65 : lerp(0.65, 0, smooth(w2 + 0.15, end, this.stT));
        this.jawOpen = 0.60;
        if (!this.hitDone && this.stT >= w1) {
          this.hitDone = true;
          this.fireSpearFan(5, 0.80, 21.0, 3.2);
        }
        if (!this.hitDone2 && this.stT >= w2) {
          this.hitDone2 = true;
          this.fireSpearFan(6, 1.02, 22.0, 3.2);
        }
        if (this.stT >= end) { this.state = 'chase'; this.stT = 0; this.cd = 1.1 + Math.random() * 0.5; }
        break;
      }

      case 'stagger': {
        manual = true;
        this.vx = damp(this.vx, 0, 6, dt); this.vz = damp(this.vz, 0, 6, dt);
        if (this.stT > (this.stDur || 1.15)) { this.state = 'chase'; this.stT = 0; this.cd = 0.5; }
        break;
      }
    }

    if (!manual) {
      const l = Math.hypot(tx, tz);
      const tvx = l > 1e-3 ? (tx / l) * spd : 0, tvz = l > 1e-3 ? (tz / l) * spd : 0;
      this.vx = damp(this.vx, tvx, 6.5, dt); this.vz = damp(this.vz, tvz, 6.5, dt);
      if (face === null && Math.hypot(this.vx, this.vz) > 0.25) face = Math.atan2(this.vx, this.vz);
      if (face !== null) this.yaw = dampA(this.yaw, face, this.form === 'spider' ? 7 : 5, dt);
    }

    // Sub-stepped underground movement + sanctum wall bounce during wheel charge!
    const mv = substepMove(this, this.vx, this.vz, dt, 2.2);
    const distHome = flat(this.pos.x, this.pos.z, this.home.x, this.home.z);
    const maxSanctumR = Math.max(8, (this.home.r || 15.5) - 1.6);
    if (this.state === 'w_charge' && this.stT >= 0.85 && this.stT < 1.95 && (mv.hitWall || distHome > maxSanctumR)) {
      // Bounce cleanly off sanctum wall / arena boundary back toward center/player
      const toC = Math.atan2(this.home.x - this.pos.x, this.home.z - this.pos.z);
      this.yaw = toC + (Math.random() - 0.5) * 0.6;
      sfx.slam(); shake(0.24);
      emitBits(this.pos.x, this.y + 1.1, this.pos.z, this.y, 12, [0.55, 0.52, 0.50], 4.5, 0.08, 0.65);
    }
    if (distHome > maxSanctumR + 2.5) {
      // Soft clamp inside sanctum so boss never wanders out into narrow mine tunnels
      const a = Math.atan2(this.pos.x - this.home.x, this.pos.z - this.home.z);
      const nx = this.home.x + Math.sin(a) * (maxSanctumR + 2.5);
      const nz = this.home.z + Math.cos(a) * (maxSanctumR + 2.5);
      if (sdfClear(this.mine, nx, this.y, nz, this.rad)) { this.pos.x = nx; this.pos.z = nz; }
    }

    // Ballistic vertical arc for spider pounce
    if (this.air) {
      this.vy -= 9.8 * dt;
      this.ay = Math.max(0, this.ay + this.vy * dt);
    } else {
      this.ay = 0;
    }

    shovePlayer(this.pos.x, this.y, this.pos.z, this.rad + 0.45);
    this.y = damp(this.y, safeFloor(this.mine, this.pos.x, this.pos.z, this.y), 14, dt);
    this.pos.y = this.y;

    // Animate all 38 bones
    const sp = Math.hypot(this.vx, this.vz);
    anim.stride = clamp(sp / 4.2, 0, 1.3);
    this.phase += dt * (2.5 + sp * 1.45);
    if (this.form === 'wheel' && this.state !== 'w_charge' && this.state !== 'w_nova') {
      this.wheelSpin = wrapA(this.wheelSpin + dt * (2.4 + sp * 1.35));
      anim.spin = this.wheelSpin;
    }
    this.wheelSpin = wrapA(this.wheelSpin);

    if (this.state !== 'morphing') {
      this.computeFormPose(this.form, G.t, anim);
      const k = clamp(dt * 12, 0, 1);
      for (const b of this.bones) {
        b.pos.lerp(b.tgtPos, k);
        b.rot.x = dampA(b.rot.x, b.tgtRot.x, 12, dt);
        b.rot.y = dampA(b.rot.y, b.tgtRot.y, 12, dt);
        b.rot.z = dampA(b.rot.z, b.tgtRot.z, 12, dt);
      }
    }

    for (const b of this.bones) {
      b.mesh.position.copy(b.pos);
      b.mesh.rotation.copy(b.rot);
    }
    this.jaw.rotation.x = this.jawOpen;
    this.root.position.set(this.pos.x, this.y + this.ay, this.pos.z);
    this.root.rotation.set(0, this.yaw, 0);

    // Sync pulsing violet soul-crystal light
    if (this.light) {
      const cy = this.y + this.ay + this.bCore.pos.y;
      this.light.pos.set(this.pos.x, cy, this.pos.z);
      this.light.int = (this.state === 'morphing' ? 2.1 : 1.35) + Math.sin(G.t * 5.2) * 0.22;
    }
  }
}

// =========================================================================
// SPAWNING, LIFECYCLE & G.mods PLUGIN
// =========================================================================
const ALL = [];
const POPULATED_MINES = new Set();

function spawnMineCreatures(mine, site) {
  if (!mine || !mine.isMine || mine.spiderLair) return;
  if (reliquarySeed !== W.seed) { RELIQUARY_CONTS.clear(); reliquarySeed = W.seed; }
  mine.ready = true;
  // Prevent duplicate spawns for the same mine instance
  clearMineCreatures(mine);
  POPULATED_MINES.add(mine);

  const seed = (mine.seed ?? ((mine.id ? [...String(mine.id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7) : 1337))) ^ (W.seed || 0);
  const r = rng(seed >>> 0);

  // 1. Spawn subterranean packs & centipedes from mine.creatureSpots
  const spots = mine.creatureSpots || [];
  for (const sp of spots) {
    if (!sp) continue;
    const rad = Math.min(sp.r || 4.0, 5.0) * 0.6;
    if (sp.kind === 'rat') {
      const n = 2 + Math.floor(r() * 3); // 2-4 Cave Rats
      const pack = { alert: false };
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r() * 0.6;
        const d = 0.5 + r() * Math.max(0.8, rad);
        let sx = sp.x + Math.cos(a) * d, sz = sp.z + Math.sin(a) * d;
        if (!sdfClear(mine, sx, sp.y, sz, 0.35)) { sx = sp.x; sz = sp.z; }
        ALL.push(new CaveRat(mine, sx, sp.y, sz, sp, pack, r));
      }
    } else if (sp.kind === 'silverfish') {
      const n = 3 + Math.floor(r() * 2); // 3-4 Stone Silverfish
      const pack = { alert: false };
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r() * 0.6;
        const d = 0.5 + r() * Math.max(0.8, rad);
        let sx = sp.x + Math.cos(a) * d, sz = sp.z + Math.sin(a) * d;
        if (!sdfClear(mine, sx, sp.y, sz, 0.35)) { sx = sp.x; sz = sp.z; }
        ALL.push(new Silverfish(mine, sx, sp.y, sz, sp, pack, r));
      }
    } else if (sp.kind === 'centipede') {
      ALL.push(new GiantCentipede(mine, sp.x, sp.y, sp.z, sp, r));
    }
  }

  // 2. Spawn Progression Boss #2: The Ossuary Sovereign in mine.bossSpot (unless already slain)
  if (mine.bossSpot) {
    const bossKey = 'ossuary:' + (mine.id || '0');
    const cid = 'boss:' + bossKey;
    if (!slain(bossKey)) {
      ALL.push(new OssuaryBoss(mine, mine.bossSpot));
    } else {
      const bs = mine.bossSpot;
      const saved = RELIQUARY_CONTS.get(bossKey);
      const x = saved ? saved.x : bs.x, z = saved ? saved.z : bs.z;
      const y = saved ? saved.y : safeFloor(mine, bs.x, bs.z, bs.y);
      const cont = saved ? saved.cont : ossuaryLoot();
      RELIQUARY_CONTS.set(bossKey, { x, y, z, cont });
      G.corpses = G.corpses.filter((c) => c.id !== cid && c.cont !== cont);
      addCorpse(x, y, z, 'Reliquary of the Ossuary', cont, null, true, cid);
      G.restoreMonsterLoot?.();
    }
  }
}

function clearMineCreatures(mine) {
  if (!mine) return;
  POPULATED_MINES.delete(mine);
  for (let i = ALL.length - 1; i >= 0; i--) {
    if (ALL[i].mine === mine) {
      ALL[i].dispose(true);
      ALL.splice(i, 1);
    }
  }
  const bossKey = 'ossuary:' + (mine.id || '0');
  const cid = 'boss:' + bossKey;
  for (let i = G.corpses.length - 1; i >= 0; i--) {
    const c = G.corpses[i];
    if (c.id === cid) {
      if (c.cont) RELIQUARY_CONTS.set(bossKey, { x: c.x, y: c.y, z: c.z, cont: c.cont });
      c.rig?.dispose?.();
      G.corpses.splice(i, 1);
    }
  }
  for (let i = PROJ.length - 1; i >= 0; i--) {
    if (PROJ[i].mine === mine) removeProj(i);
  }
}

function ensureLoadedMinesPopulated() {
  for (const c of CAVES) {
    if (!c || !c.ready || !c.isMine || c.spiderLair || !c.bossSpot || POPULATED_MINES.has(c)) continue;
    spawnMineCreatures(c);
  }
}

// Underground compass target: when the player is physically inside a MineDungeon whose Ossuary Sovereign is still alive,
// guide the compass toward the Ossuary Sanctum instead of only pointing backwards to the surface entrance.
G.mineCompassTarget = () => {
  if (!P || !CAVES.length) return null;
  const px = P.pos.x, py = P.y, pz = P.pos.z;
  for (const c of CAVES) {
    if (!c || !c.isMine || c.spiderLair || !c.bossSpot || !c.bounds) continue;
    const b = c.bounds;
    if (px < b.x0 || px > b.x1 || pz < b.z0 || pz > b.z1 || py < b.y0 - 2 || py > b.y1 + 2) continue;
    if (c.sdf(px, py + 0.9, pz) >= 0.35) continue;
    const bossKey = 'ossuary:' + (c.id || '0');
    if (slain(bossKey)) return null;
    return { x: c.bossSpot.x, z: c.bossSpot.z, label: 'Ossuary Sanctum', id: c.id };
  }
  return null;
};

G.spawnMineCreatures = spawnMineCreatures;
G.clearMineCreatures = clearMineCreatures;

const mod = {
  name: 'mines_creatures',
  load: async () => {},
  update: (dt) => {
    if (G.mode === 'play') ensureLoadedMinesPopulated();
    if (!ALL.length && !PROJ.length) return;
    // Remove & dispose creatures whose mine was unloaded from CAVES, and prune dead non-boss mobs
    let unloaded = null;
    for (const e of ALL) if (e.mine && !CAVES.includes(e.mine)) (unloaded || (unloaded = new Set())).add(e.mine);
    if (unloaded) for (const m of unloaded) clearMineCreatures(m);
    for (let i = ALL.length - 1; i >= 0; i--) {
      const e = ALL[i];
      if (e.dead && e.type !== 'boss') {
        if ((!e.corpseOwned && e.stT > 25) || (e.corpseOwned && e.corpse && !G.corpses.includes(e.corpse))) {
          e.dispose(true);
          ALL.splice(i, 1);
          continue;
        }
      }
      try {
        e.update(dt);
      } catch (err) {
        console.error('mines_creatures update', e.name, err);
      }
    }
    updateProjectiles(dt);
    syncBossBars();
  },
  populate: () => {
    // Critical: re-populate every loaded MineDungeon after startGame/Continue or death-respawn clears ALL!
    ensureLoadedMinesPopulated();
  },
  clear: () => {
    for (const e of ALL) e.dispose(true);
    ALL.length = 0;
    POPULATED_MINES.clear();
    for (let i = PROJ.length - 1; i >= 0; i--) removeProj(i);
    syncBossBars();
  },
  targets: () => ALL.filter((e) => !e.dead && e.root.visible),
};

G.mods.push(mod);
export default mod;
export { getMat, CaveRat, Silverfish, GiantCentipede, OSSUARY_FORMS, OssuaryBoss };
