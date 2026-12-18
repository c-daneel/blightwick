// The tree-ent: an old gnarled oak in the deep woods. It stands with its limbs raised like branches until something
// comes too close, then lowers them, pulls its roots out of the earth and walks. Slow, heavy slams, a raking sweep, roots that burst up.
import { THREE, G, lerp, damp, dampA, wrapA, msg, rng, claimBossBar, releaseBossBar } from './core.js';
import { scene, MATS, psx, TEX } from './gfx.js';
import { W, groundH, forestAt, roadDist, treesNear, isWater, sameRealm } from './world.js';
import { P, CAM, hurtPlayer, bonuses } from './player.js';
import { sfx } from './audio.js';
import { AS, makeGeo, makeRig, resetPose, step, shove, flat, splash, dust, FX, Deco, prims, lootCont, addCorpse, slain, markSlain, vn } from './monsters_lib.js';

let GEO = null, LEAVES = null, ARMLEAF = null, EYE = null, ROOT_GEO = null;
const BARK = [0.74, 0.66, 0.54], MOSS = [0.55, 0.64, 0.36];
function entColour(z, x, y, zz, nx, ny, nz, ao) {
  const o = 0.45 + 0.55 * ao, n = 0.8 + 0.4 * vn(x * 3, y * 3, zz * 3);
  let c = BARK;
  const mossy = ny > 0.35 && vn(x * 2.3 + 5, y * 2.3, zz * 2.3) > 0.45;
  if (z === 'glow') c = [0.08, 0.06, 0.04];
  else if (z === 'twig') c = [0.6, 0.52, 0.42];
  else if (z === 'root' || y < 0.35) c = [0.55, 0.47, 0.37];
  else if (mossy) c = MOSS;
  return [c[0] * o * n, c[1] * o * n, c[2] * o * n, 1];
}
function leafGeo(centers, size, seed) {
  const d = new Deco(), pr = prims(), r = rng(seed);
  for (const [x, y, z, s] of centers) for (let k = 0; k < 3; k++) {
    const sz = size * s * (0.8 + r() * 0.4), tint = [0.78 + r() * 0.15, 0.85 + r() * 0.12, 0.72];
    d.add(pr.quad, x + (r() - 0.5) * 0.3, y + (r() - 0.5) * 0.3, z + (r() - 0.5) * 0.3, (r() - 0.5) * 0.7, k * Math.PI / 3 + r(), (r() - 0.5) * 0.4, sz, sz, 1, tint, 13, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(d.N, 3));
  // leaf cards keep their own 0..1 uvs so each shows one whole spray from the atlas
  const uv = []; for (let i = 0; i < d.P.length / 3; i++) uv.push([0, 1, 0, 1][i % 4], [1, 1, 0, 0][i % 4]);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(d.C, 4)); g.setAttribute('aT', new THREE.Float32BufferAttribute(d.T, 1)); g.setIndex(d.I);
  return g;
}
function assets() {
  if (GEO) return;
  GEO = makeGeo('ent', entColour);
  const r = rng(91), cr = [];
  // crown: clusters over the split top, relative to the crown bone (rest at y 3.9)
  for (let i = 0; i < 26; i++) { const a = r() * 6.28, u = r(), rr = Math.sqrt(u); cr.push([Math.cos(a) * 1.7 * rr, 0.6 + r() * 1.6 - rr * 0.4, -0.1 + Math.sin(a) * 1.5 * rr, 1]); }
  LEAVES = leafGeo(cr, 1.5, 5);
  const ar = []; for (let i = 0; i < 6; i++) ar.push([(r() - 0.3) * 0.5, -0.6 - r() * 0.7, (r() - 0.5) * 0.5, 0.8]);
  ARMLEAF = leafGeo(ar, 1.1, 8);
  const eg = new THREE.SphereGeometry(0.06, 6, 4); const ec = new Float32Array(eg.attributes.position.count * 4); for (let i = 0; i < ec.length; i += 4) ec.set([1, 0.66, 0.22, 2], i);
  eg.setAttribute('color', new THREE.BufferAttribute(ec, 4)); EYE = { g: eg, m: psx(TEX.white, { emis: 1.5 }) };
  // a burst of roots: five tapering spikes (cached as one shared geometry)
  const d = new Deco(), pr = prims();
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28 + r() * 0.5, rr = i ? 0.55 + r() * 0.5 : 0, h = 1.3 + r() * 1.1; d.add(pr.cone, Math.cos(a) * rr, h / 2 - 0.15, Math.sin(a) * rr, Math.cos(a) * 0.35 * (rr > 0 ? 1 : 0), 0, -Math.sin(a) * 0.35 * (rr > 0 ? 1 : 0), 0.38, h, 0.38, [0.42, 0.36, 0.28], 9, 1, 0.3); }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(d.P, 3)); rg.setAttribute('normal', new THREE.Float32BufferAttribute(d.N, 3));
  rg.setAttribute('uv', new THREE.Float32BufferAttribute(d.UV, 2)); rg.setAttribute('color', new THREE.Float32BufferAttribute(d.C, 4));
  rg.setAttribute('aT', new THREE.Float32BufferAttribute(d.T, 1)); rg.setIndex(d.I); rg.computeBoundingSphere();
  ROOT_GEO = rg;
}
function entLoot(id) {
  return lootCont([{ t: 'herbs', q: 5 }, { t: 'mushroom', q: 3 }, { t: 'poultice', q: 2 }, { t: 'firewood', q: 4 }, { table: 'crypt', n: 1 }, { table: 'wood', n: 2 }], (W.seed ^ (0xe17 + id)) >>> 0);
}

export class Ent {
  constructor(x, z, id, yaw) {
    assets();
    this.id = id; this.home = { x, z }; this.monster = true;
    this.rig = makeRig('ent', GEO, 1.32);
    const b = this.rig.b;
    const addTo = (bone, g, mat, px, py, pz) => { const m = new THREE.Mesh(g, mat); m.position.set(px, py, pz); bone.add(m); this.rig.extra.push(m); return m; };
    addTo(b.crown, LEAVES, MATS.AF, 0, 0, 0);
    for (const s of ['l', 'r']) { const w = AS.ent.extra.arms[s], el = w.elbow, wr = w.wrist; addTo(b[s + 'Fore'], ARMLEAF, MATS.AF, wr[0] - el[0], wr[1] - el[1], wr[2] - el[2]); }
    this.eyes = [-1, 1].map((s) => { const m = addTo(b.trunk, EYE.g, EYE.m, s * 0.17, 0.6, 0.4); m.visible = false; return m; });
    this.name = 'The Walking Oak'; this.type = 'boss'; this.active = false; this.alert = false; this.dead = false;
    this.y = groundH(x, z); this.pos = new THREE.Vector3(x, this.y, z); this.yaw = yaw; this.vx = 0; this.vz = 0;
    this.hp = this.maxHp = 575; this.rad = 1.05; this.numY = 5.2; this.lockY = 3.2;
    this.state = 'dormant'; this.stT = 0; this.cd = 2; this.poiseAcc = 0; this.wakeK = 0; this.ph = 0; this.lastHit = -1; this.rustle = 0;
    this.roots = [];
  }
  get scale() { return this.rig.scale; }
  wake() {
    if (this.active || this.dead) return;
    this.active = true; this.alert = true; this.state = 'waking'; this.stT = 0;
    claimBossBar(this, { music: true, prio: 2 });
    sfx.timber(); msg('The old oak stirs and pulls its roots from the earth', '#9fb07a');
    for (const e of this.eyes) e.visible = true;
    this.leafFall(60);
  }
  leafFall(n) {
    const s = this.scale;
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = Math.random() * 2.2 * s; const p = FX.bits.emit(this.pos.x + Math.cos(a) * r, this.y + (4.6 + Math.random() * 1.6) * s, this.pos.z + Math.sin(a) * r, (Math.random() - 0.5) * 1.2, -0.2, (Math.random() - 0.5) * 1.2, 2.5 + Math.random() * 2, 0.12, 0.1, [0.34, 0.42, 0.16], [0.4, 0.34, 0.14], 1, 2.2); p.fl = groundH(p.x, p.z) + 0.03; }
  }
  takeHit(dmg, poise, from, o = {}) {
    if (this.dead || G.t === this.lastHit) return; this.lastHit = G.t;
    const axe = ['woodaxe', 'hatchet'].includes(P.eq.main?.t) && !o.ranged;
    dmg *= axe ? 1.7 : o.ranged ? 0.45 : 0.9;
    this.hp -= dmg; G.spawnDmg?.(this, dmg, { crit: axe || o.crit, label: axe ? 'hewn' : o.crit ? 'Crit' : '' });
    splash(this.pos.x, this.y + 1.6 * this.scale, this.pos.z, 10, [0.42, 0.33, 0.22], 3.5, 0.09); if (Math.random() < 0.5) this.leafFall(8);
    sfx.chop();
    if (this.hp <= 0) { this.die(); return; }
    if (!this.active) this.wake();
    else if (this.state === 'settle' || this.state === 'return') {
      this.state = 'chase'; this.stT = 0; this.wakeK = 1; this.cd = Math.min(this.cd, 0.5);
      claimBossBar(this, { music: true, prio: 2 });
    }
    this.poiseAcc += poise * (axe ? 1.5 : 1);
    if (this.poiseAcc > 170 && this.state !== 'waking') { this.poiseAcc = 0; this.state = 'stagger'; this.stT = 0; sfx.groan && sfx.groan(this.pos, true); }
  }
  die() {
    this.dead = true; this.active = false; this.alert = false; this.state = 'dead'; this.stT = 0; this.hp = 0; this.vx = this.vz = 0;
    for (const e of this.eyes) e.visible = false;
    sfx.timber(); releaseBossBar(this); markSlain('ent' + this.id); G.clearBossMarker?.({ pinId: 'mb:ent:' + this.id, x: this.pos.x, z: this.pos.z });
    msg('The Walking Oak falls', '#c8d09a'); G.showVictory?.('The Walking Oak', 1600); setTimeout(() => sfx.victory(), 1800);
    const cont = entLoot(this.id);
    this.corpseAt = () => { const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw); return [this.pos.x + fx * 2.4 * this.scale, this.pos.z + fz * 2.4 * this.scale]; };
    const [cx, cz] = this.corpseAt();
    const cid = 'boss:ent:' + this.id;
    G.corpses = G.corpses.filter((k) => k.id !== cid);
    this.corpse = addCorpse(cx, groundH(cx, cz), cz, 'Heartwood of the Walking Oak', cont, this.rig, true, cid);
    this.cont = cont;
    E.conts[this.id] = { x: cx, y: this.corpse.y, z: cz, cont };
  }

  // ---------------- brains ----------------
  think(dt) {
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz), toP = Math.atan2(dx, dz);
    const pv = !P.dead && G.mode === 'play';
    this.stT += dt; this.cd -= dt;
    if (!pv && this.active) releaseBossBar(this);
    let spd = 0, face = null;
    switch (this.state) {
      case 'dormant': {
        const realmOk = sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 9);
        if (pv && realmOk && d < 16) { this.rustle -= dt; if (this.rustle <= 0) { this.rustle = 2 + Math.random() * 4; this.leafFall(3); if (d < 11) sfx.groan && sfx.groan(this.pos, false); } }
        const sm = 1 + bonuses().stealthMul;
        if (pv && realmOk && (d < 3.5 * sm || (d < 6.5 * sm && !P.crouch))) this.wake();
        for (const n of G.noise) if (G.t - n.t < 0.2 && flat(n.x, n.z, this.pos.x, this.pos.z) < n.r * 0.3 && d < 14 && sameRealm(this.pos.x, this.y, this.pos.z, n.x, n.y ?? P.y, n.z, 8)) this.wake();
        return;
      }
      case 'waking': { this.wakeK = Math.min(1, this.stT / 2.6); face = toP; if (this.stT > 2.8) { this.state = 'chase'; this.stT = 0; this.cd = 0.5; } break; }
      case 'stagger': if (this.stT > 1.3) { this.state = 'chase'; this.stT = 0; this.cd = 0.4; } break;
      case 'chase': {
        if (!pv) { this.state = 'return'; this.stT = 0; break; }
        this.wakeK = damp(this.wakeK, 1, 6, dt);
        face = toP;
        if (flat(this.pos.x, this.pos.z, this.home.x, this.home.z) > 38 || d > 40 || !sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 12)) { this.state = 'return'; this.stT = 0; break; }
        const ang = Math.abs(wrapA(toP - this.yaw));
        if (this.cd <= 0 && ang < 0.6) {
          if (d < 4.6) { this.attack(Math.random() < 0.55 ? 'slam' : 'sweep'); break; }
          if (d > 6 && d < 18 && Math.random() < 0.7) { this.attack('roots'); break; }
        }
        spd = d > 3.3 ? 1.75 : 0;
        break;
      }
      case 'return': {
        const hx = this.home.x - this.pos.x, hz = this.home.z - this.pos.z, hd = Math.hypot(hx, hz);
        face = Math.atan2(hx, hz); spd = 1.6; this.hp = Math.min(this.maxHp, this.hp + dt * 12);
        if (this.stT > 16 && d > 35) {
          this.pos.x = this.home.x; this.pos.z = this.home.z;
          this.y = groundH(this.home.x, this.home.z); this.pos.y = this.y;
          this.vx = this.vz = 0; this.hp = this.maxHp;
          this.state = 'settle'; this.stT = 0; releaseBossBar(this);
          break;
        }
        if (pv && d < 12 && this.stT > 4 && sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 10)) { this.state = 'chase'; this.stT = 0; this.wakeK = 1; claimBossBar(this, { music: true, prio: 2 }); }
        if (hd < 1.5) { this.state = 'settle'; this.stT = 0; releaseBossBar(this); }
        break;
      }
      case 'settle': {
        this.wakeK = Math.max(0, 1 - this.stT / 2.5);
        if (this.stT > 2.6) { this.state = 'dormant'; this.active = false; this.alert = false; for (const e of this.eyes) e.visible = false; releaseBossBar(this); }
        if (pv && d < 6 && sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 9)) { this.state = 'chase'; this.stT = 0; this.wakeK = 1; claimBossBar(this, { music: true, prio: 2 }); }
        break;
      }
      case 'slam': case 'sweep': case 'roots': this.doAttack(dt, d, toP); break;
    }
    if (face !== null) this.yaw = dampA(this.yaw, face, this.state === 'chase' ? 1.1 : 1.6, dt);
    if (spd > 0) { this.vx = Math.sin(this.yaw) * spd; this.vz = Math.cos(this.yaw) * spd; } else { this.vx = damp(this.vx, 0, 6, dt); this.vz = damp(this.vz, 0, 6, dt); }
  }
  attack(k) { this.state = k; this.stT = 0; this.hitDone = false; this.whooshDone = false; this.atkYaw = Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z); sfx.groan && sfx.groan(this.pos, true); }
  doAttack(dt, d, toP) {
    const t = this.stT, s = this.scale, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.vx = damp(this.vx, 0, 6, dt); this.vz = damp(this.vz, 0, 6, dt);
    if (this.state === 'slam') {
      if (t < 0.38) this.yaw = dampA(this.yaw, this.atkYaw, 2.6, dt);
      if (!this.hitDone && t > 1.35) {
        this.hitDone = true; const px = this.pos.x + fx * 2.7 * s, pz = this.pos.z + fz * 2.7 * s, py = groundH(px, pz);
        G.shock?.(px, py, pz); dust(px, py, pz, 14, 2.2); splash(px, py + 0.2, pz, 12, [0.36, 0.3, 0.22], 4); sfx.slam(); CAM.shake = Math.max(CAM.shake, flat(P.pos.x, P.pos.z, px, pz) < 12 ? 0.45 : 0.15);
        if (flat(P.pos.x, P.pos.z, px, pz) < 3.0 && Math.abs(P.y - py) < 1.8) hurtPlayer(44, { x: this.pos.x, z: this.pos.z }, { heavy: true, bleed: 0 });
      }
      if (t > 2.6) this.endAttack(1.4);
    } else if (this.state === 'sweep') {
      if (t < 0.3) this.yaw = dampA(this.yaw, this.atkYaw + 0.4, 2.8, dt);
      if (!this.hitDone && t > 0.95 && t < 1.25) {
        const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, dd = Math.hypot(dx, dz), a = Math.abs(wrapA(Math.atan2(dx, dz) - this.yaw));
        if (dd < 5.2 * s / 1.32 && a < 1.5 && Math.abs(P.y - this.y) < 2) { this.hitDone = true; hurtPlayer(28, { x: this.pos.x, z: this.pos.z }, { heavy: true, bleed: 0 }); sfx.thud(1); }
      }
      if (!this.whooshDone && t > 0.98) { this.whooshDone = true; sfx.whoosh(1.5); }
      if (t > 2.0) this.endAttack(1.0);
    } else if (this.state === 'roots') {
      if (t < 0.3) this.yaw = dampA(this.yaw, this.atkYaw, 2.4, dt);
      if (!this.hitDone && t > 0.85) {
        this.hitDone = true; sfx.slam(); CAM.shake = Math.max(CAM.shake, 0.2);
        // roots break the surface where the player stands, a beat later
        const n = 1 + (this.hp < this.maxHp * 0.5 ? 2 : 1);
        for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = i ? 2.5 + Math.random() * 1.5 : 0; this.roots.push({ x: P.pos.x + P.vel.x * 0.15 + Math.cos(a) * r, z: P.pos.z + P.vel.z * 0.15 + Math.sin(a) * r, t: -1.05 - i * 0.25, hit: false, m: null }); }
      }
      if (t > 2.2) this.endAttack(1.6);
    }
  }
  endAttack(cd) { this.state = 'chase'; this.stT = 0; this.cd = cd + Math.random() * 1.2; }
  updateRoots(dt) {
    for (let i = this.roots.length - 1; i >= 0; i--) {
      const R = this.roots[i]; R.t += dt; const y = groundH(R.x, R.z);
      if (R.t < 0) { if (Math.random() < 0.5) dust(R.x, y, R.z, 1, 1.0, [0.38, 0.32, 0.25]); if (Math.random() < 0.3) splash(R.x, y, R.z, 1, [0.3, 0.25, 0.18], 2, 0.06); continue; }
      if (!R.m) { R.m = new THREE.Mesh(ROOT_GEO, MATS.A); scene.add(R.m); R.m.position.set(R.x, y, R.z); R.m.rotation.y = Math.random() * 6; sfx.chop(); dust(R.x, y, R.z, 8, 1.6); splash(R.x, y + 0.2, R.z, 10, [0.34, 0.28, 0.2], 4.5); }
      const k = R.t < 0.15 ? R.t / 0.15 : R.t < 1.6 ? 1 : Math.max(0, 1 - (R.t - 1.6) / 0.5);
      R.m.scale.set(1, Math.max(0.01, k), 1);
      if (!R.hit && R.t < 0.25 && flat(P.pos.x, P.pos.z, R.x, R.z) < 1.5 && Math.abs(P.y - y) < 1.5) { R.hit = true; hurtPlayer(32, { x: R.x + 0.01, z: R.z }, { heavy: true, unblockable: true, bleed: 0 }); }
      if (R.t > 2.1) { scene.remove(R.m); this.roots.splice(i, 1); }
    }
  }

  // ---------------- body ----------------
  update(dt) {
    const dPl = flat(this.pos.x, this.pos.z, P.pos.x, P.pos.z), far = dPl > 150;
    if (dPl > 140 && this.active && !this.dead) {
      this.pos.x = this.home.x; this.pos.z = this.home.z;
      this.y = groundH(this.home.x, this.home.z); this.pos.y = this.y;
      this.vx = this.vz = 0; this.hp = this.maxHp;
      this.state = 'dormant'; this.stT = 0; this.wakeK = 0; this.active = false; this.alert = false;
      for (const e of this.eyes) e.visible = false;
      releaseBossBar(this);
    }
    this.rig.mesh.visible = !far;
    if (!this.dead) this.think(dt); else this.stT += dt;
    if (!this.dead && Math.abs(this.vx) + Math.abs(this.vz) > 0.01) step(this, this.vx, this.vz, dt, 0.9, 3);
    this.y = damp(this.y, groundH(this.pos.x, this.pos.z), 8, dt);
    this.pos.y = this.y;
    this.updateRoots(dt);
    if (far) return;
    this.animate(dt);
  }
  animate(dt) {
    const b = this.rig.b, m = this.rig.mesh, t = this.stT, s = this.scale;
    resetPose(this.rig);
    const spd = Math.hypot(this.vx, this.vz);
    this.ph += dt * spd / 0.75 * Math.PI * 0.55;
    const w = this.wakeK, sw = Math.sin(this.ph), walk = Math.min(1, spd / 1.5);
    // dormant: limbs up and out like branches, swaying a little in the wind
    const wind = Math.sin(G.t * 0.7 + this.id) * 0.04;
    const up = 1 - w;
    let lz = lerp(0.25, 2.0, up) + wind, rz = lerp(-0.25, -1.75, up) - wind, lx = lerp(0, -0.25, up), rx = lerp(0, 0.2, up), lf = lerp(-0.15, 0.55, up), rf = lerp(0.15, -0.4, up);
    let tx = 0, ty = 0, hy = 0, lfx = 0, rfx = 0;
    // walking: heavy alternating strides, hips rolling, arms swinging
    if (walk > 0.01) {
      b.lLeg.rotation.x = sw * 0.42 * walk; b.rLeg.rotation.x = -sw * 0.42 * walk;
      b.lFoot.rotation.x = Math.max(0, -sw) * 0.55 * walk; b.rFoot.rotation.x = Math.max(0, sw) * 0.55 * walk;
      hy = Math.abs(Math.cos(this.ph)) * 0.08 * walk; b.hips.rotation.z = sw * 0.07 * walk; ty = sw * 0.1 * walk;
      lx -= sw * 0.3 * walk; rx += sw * 0.3 * walk;
      if (Math.sign(sw) !== Math.sign(this.lastSw) && spd > 0.5) { const d = flat(P.pos.x, P.pos.z, this.pos.x, this.pos.z); if (d < 25) { sfx.thud(1.2 - d / 25); CAM.shake = Math.max(CAM.shake, 0.08 * (1 - d / 25)); } }
      this.lastSw = sw;
    }
    // attacks
    if (this.state === 'slam') {
      // both limbs hauled overhead, then brought down together
      let a;
      if (t < 1.1) a = -2.7 * Math.min(1, t / 0.9);
      else if (t < 1.35) a = lerp(-2.7, -0.95, (t - 1.1) / 0.25);
      else if (t < 1.9) a = -0.95;
      else a = lerp(-0.95, 0, Math.min(1, (t - 1.9) / 0.7));
      lx = rx = a; lz = 0.3; rz = -0.3; lf = rf = 0; lfx = rfx = t < 1.1 ? -0.4 * Math.min(1, t / 0.9) : 0;
      tx = t < 1.1 ? -0.2 * Math.min(1, t / 0.9) : t < 1.9 ? 0.42 : lerp(0.42, 0, Math.min(1, (t - 1.9) / 0.7));
    } else if (this.state === 'sweep') {
      // the right limb drawn back, then raked across the front
      let a;
      if (t < 0.85) a = -1.2 * (t / 0.85);
      else if (t < 1.25) a = lerp(-1.2, 2.0, (t - 0.85) / 0.4);
      else a = lerp(2.0, 0, Math.min(1, (t - 1.25) / 0.75));
      rz = -1.5; rx = 0; rf = -0.3; b.rArm.rotation.y = a; ty = a * 0.25;
    } else if (this.state === 'roots') {
      const k = t < 0.85 ? t / 0.85 : Math.max(0, 1 - (t - 0.85) / 1.2);
      lx = rx = -0.8 * k; lz = 0.2; rz = -0.2; tx = 0.35 * k; hy -= 0.18 * k;
    } else if (this.state === 'stagger') { tx = -0.25 * Math.sin(Math.min(t, 1.2) / 1.2 * Math.PI); }
    else if (this.state === 'waking') { tx = Math.sin(t * 7) * 0.03 * (1 - w); }
    b.lArm.rotation.set(lx, 0, lz); b.rArm.rotation.set(rx, b.rArm.rotation.y, rz);
    b.lFore.rotation.set(lfx, 0, lf); b.rFore.rotation.set(rfx, 0, rf);
    b.trunk.rotation.set(tx, ty, wind * 0.3); b.crown.rotation.set(-tx * 0.3 + wind * 0.5, -ty * 0.4, wind);
    b.hips.position.y += hy;
    // death: the whole tree goes over backwards
    let fall = 0;
    if (this.dead) { const k = Math.min(1, t / 1.9); fall = k * k * (Math.PI / 2 - 0.08); if (k >= 1 && !this.landed) { this.landed = true; const [cx, cz] = this.corpseAt(); dust(cx, groundH(cx, cz), cz, 30, 4); sfx.slam(); CAM.shake = Math.max(CAM.shake, 0.4); } }
    m.position.set(this.pos.x, this.y, this.pos.z); m.rotation.set(-fall, this.yaw, 0, 'YXZ');
  }
  dispose() { releaseBossBar(this); this.rig.dispose(); for (const R of this.roots) if (R.m) scene.remove(R.m); this.roots.length = 0; }
}

// ---------------- placement ----------------
const E = { list: [], spots: [], conts: {} };
export const entState = E;
export function planEnts(avoid) {
  const r = rng((W.seed ^ 0xe47) >>> 0), sites = W.plan?.sites || [];
  E.spots.length = 0;
  // three passes, each less fussy, so every world gets its walking oaks
  for (let pass = 0; pass < 3 && E.spots.length < 2; pass++) for (let i = 0; i < 1500 && E.spots.length < 2; i++) {
    const x = (W.home?.[0] || 0) + (r() * 2 - 1) * 380, z = (W.home?.[1] || 0) + (r() * 2 - 1) * 380;
    if (isWater(x, z) || forestAt(x, z) < 0.6 - pass * 0.08 || roadDist(x, z) < 25 - pass * 8) continue;
    if (sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 60 - pass * 20)) continue;
    if (avoid.some((a) => Math.hypot(a.x - x, a.z - z) < 90 - pass * 30) || E.spots.some((a) => Math.hypot(a.x - x, a.z - z) < 160)) continue;
    if (treesNear(x, z, 9).length < 3 - pass || treesNear(x, z, 2.5).length) continue;
    E.spots.push({ x, z, yaw: r() * 6.28 });
  }
}
export function populateEnts() {
  if (E.list.length) clearEnts();
  E.spots.forEach((s, i) => {
    const cid = 'boss:ent:' + i;
    if (slain('ent' + i)) {
      const prev = E.conts[i];
      const x = prev ? prev.x : s.x, z = prev ? prev.z : s.z, y = prev ? prev.y : groundH(s.x, s.z);
      const cont = prev ? prev.cont : entLoot(i);
      E.conts[i] = { x, y, z, cont };
      G.corpses = G.corpses.filter((k) => k.id !== cid && k.cont !== cont);
      addCorpse(x, y, z, 'Heartwood of the Walking Oak', cont, null, true, cid);
      return;
    }
    E.list.push(new Ent(s.x, s.z, i, s.yaw));
  });
}
export function clearEnts() {
  for (const e of E.list) {
    releaseBossBar(e);
    if (e.dead && e.cont && e.corpse) E.conts[e.id] = { x: e.corpse.x, y: e.corpse.y, z: e.corpse.z, cont: e.cont };
    if (!e.corpse) e.dispose();
    else { for (const R of e.roots) if (R.m) scene.remove(R.m); e.roots.length = 0; }
  }
  E.list.length = 0;
}
export function updateEnts(dt) { for (const e of E.list) { e.update(dt); if (!e.dead) shove(e.pos.x, e.pos.z, (e.active ? 1.0 : 0.75) * e.scale, e.y, 4.0); } }
export function entTargets(out) { for (const e of E.list) if (!e.dead && e.rig.mesh.visible) out.push(e); }
