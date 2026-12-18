// Birds: crows and ravens wheeling over steeples, gibbets and graveyards (W.crows), settling on the ground nearby and
// bursting up when you come close; bats take their place at night; mallards dabble on the meres and fly a circuit when
// startled; barn owls quarter the land after dark. Birds on the ground or the water can be shot or struck for feathers.
// Meshes: chars/animals.bin bird_* (assets/animals_build.py), skeleton root, body, head, wl, wl2, wr, wr2, tail.
import { THREE, G, clamp, damp, dampA, wrapA, WATER } from './core.js';
import { psx, TEX, scene, camera } from './gfx.js';
import { W, T, groundH, terrainH } from './world.js';
import { sfx } from './audio.js';
import { mkItem, addTo } from './items.js';

// coats (vertex colours by zone) - from reference photos of carrion crows, ravens, mallards, barn owls and pipistrelles
const COATS = {
  crow: [{ mesh: 'bird_crow', main: [0.06, 0.055, 0.065], dark: [0.035, 0.035, 0.04], name: 'Crow' }],
  raven: [{ mesh: 'bird_raven', main: [0.05, 0.05, 0.07], dark: [0.03, 0.03, 0.04], name: 'Raven' }],
  duck: [
    { mesh: 'bird_duck', main: [0.55, 0.54, 0.5], mane: [0.04, 0.28, 0.12], light: [0.4, 0.17, 0.09], bone: [0.92, 0.92, 0.9], beak: [0.85, 0.72, 0.18], dark: [0.2, 0.2, 0.22], name: 'Mallard' },
    { mesh: 'bird_duck', main: [0.46, 0.34, 0.21], mane: [0.42, 0.31, 0.2], light: [0.5, 0.38, 0.25], bone: [0.46, 0.34, 0.21], beak: [0.62, 0.42, 0.18], dark: [0.3, 0.22, 0.14], name: 'Mallard' },
  ],
  owl: [{ mesh: 'bird_owl', main: [0.78, 0.6, 0.36], light: [0.96, 0.94, 0.9], dark: [0.66, 0.6, 0.52], beak: [0.85, 0.8, 0.7], name: 'Barn Owl' }],
  bat: [{ mesh: 'bird_bat', main: [0.26, 0.19, 0.13], mane: [0.11, 0.085, 0.075], dark: [0.1, 0.08, 0.07], name: 'Bat' }],
};
const GEO = {}, BASE = {};
let MAT = null;
function base(name) {
  if (name in BASE) return BASE[name];
  const m = G.animalMeshes?.m[name]; if (!m || !m.bones) return null;   // not loaded yet: try again later
  const n = m.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { let t = 0; for (let k = 0; k < 4; k++) { si[i * 4 + k] = m.si[i * 4 + k]; t += (sw[i * 4 + k] = m.sw[i * 4 + k]); } for (let k = 0; k < 4; k++) sw[i * 4 + k] = t ? sw[i * 4 + k] / t : k ? 0 : 1; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.pos), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(m.index), 1)); g.computeVertexNormals(); g.computeBoundingSphere();
  return (BASE[name] = { g, m });
}
function geo(kind, vi) {
  const key = kind + vi; if (GEO[key]) return GEO[key];
  const C = COATS[kind][vi], b = base(C.mesh); if (!b) return null;
  const Z = G.animalMeshes.zones, m = b.m, n = m.count, col = new Float32Array(n * 4);
  const P = { eye: [0.02, 0.02, 0.02], beak: C.dark, bone: C.main, light: C.main, mane: C.main, ...C };
  for (let i = 0; i < n; i++) {
    const c = P[Z[m.zone[i]]] || C.main, v = 0.9 + 0.1 * Math.sin(m.pos[i * 3] * 90 + m.pos[i * 3 + 2] * 70) + (kind === 'crow' || kind === 'raven' ? 0.12 * Math.max(0, m.pos[i * 3 + 1] - 0.12) * 4 : 0);
    col.set([c[0] * v, c[1] * v, c[2] * v, 1], i * 4);
  }
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) g.setAttribute(k, b.g.getAttribute(k));
  g.setIndex(b.g.index); g.boundingSphere = b.g.boundingSphere; g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  return (GEO[key] = { geo: g, m });
}

class Bird {
  constructor(kind, vi, x, y, z) {
    const gg = geo(kind, vi); this.ok = !!gg; if (!gg) return;
    if (!MAT) MAT = psx(TEX.white);
    const mesh = new THREE.SkinnedMesh(gg.geo, MAT), BN = gg.m.bones, bp = gg.m.bp, par = gg.m.parent;
    const bones = BN.map((n) => { const b = new THREE.Bone(); b.name = n; return b; });
    BN.forEach((n, i) => { const pn = par[n], a = bp[n] || [0, 0, 0], pa = pn ? bp[pn] : [0, 0, 0]; bones[i].position.set(a[0] - pa[0], a[1] - pa[1], a[2] - pa[2]); if (pn) bones[BN.indexOf(pn)].add(bones[i]); });
    mesh.add(bones[0]); mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones)); mesh.frustumCulled = false;
    this.mesh = mesh; this.B = {}; for (const b of bones) this.B[b.name] = b;
    scene.add(mesh);
    this.kind = kind; this.type = kind; this.name = COATS[kind][vi].name;
    this.pos = new THREE.Vector3(x, 0, z); this.y = y; this.vel = new THREE.Vector3(); this.yaw = Math.random() * 6.28; this.bank = 0; this.pitch = 0;
    this.flap = Math.random() * 6; this.state = 'fly'; this.stT = 0; this.dead = false; this.alert = false;
    this.hp = this.maxHp = kind === 'duck' ? 6 : 4; this.rad = kind === 'raven' ? 0.32 : 0.25; this.numY = kind === 'owl' ? 0.45 : 0.32; this.rig = { scale: 1 };
    this.seed = Math.random() * 100; this.orbit = 6 + Math.random() * 9; this.alt = Math.random() * 4; this.dir = Math.random() < 0.5 ? 1 : -1; this.spd = 4 + Math.random() * 1.5;
  }
  dispose() {
    if (this.mesh) {
      this.mesh.skeleton?.dispose();
      scene.remove(this.mesh);
      this.mesh = null;
    }
  }
  // fly toward a point with smooth steering; returns the distance left
  steer(tx, ty, tz, speed, k, dt) {
    const dx = tx - this.pos.x, dy = ty - this.y, dz = tz - this.pos.z, d = Math.hypot(dx, dy, dz) || 1;
    this.vel.x = damp(this.vel.x, dx / d * speed, k, dt); this.vel.y = damp(this.vel.y, dy / d * speed, k, dt); this.vel.z = damp(this.vel.z, dz / d * speed, k, dt);
    return d;
  }
  takeHit(dmg, poise, from) {
    if (this.dead) return;
    this.hp -= dmg; G.spawnDmg && G.spawnDmg(this, dmg, {});
    G.blood && G.blood(this.pos.x, this.y + 0.2, this.pos.z, 2); sfx.flesh(false);
    if (this.hp <= 0) this.die(); else { this.state = 'takeoff'; this.stT = 0; }
  }
  die() {
    this.dead = true; this.frozen = false; this.state = 'fall'; this.stT = 0; this.vel.set(0, Math.min(0, this.vel.y), 0);
    if ((this.kind === 'crow' || this.kind === 'raven') && !G.inCave) sfx.caw(this.pos);
  }
  settle() {   // a carcass to search
    if (this.mesh) {
      const B = this.B;
      this.foldA = 1;
      B.wl.rotation.set(0, 1.45, -0.12); B.wr.rotation.set(0, -1.45, 0.12);
      B.wl2.rotation.set(0, 0.15, 0); B.wr2.rotation.set(0, -0.15, 0);
      B.wl.scale.set(0.5, 1, 1); B.wr.scale.set(0.5, 1, 1);
      B.head.rotation.x = 0;
      B.tail.rotation.x = 0.25;
      this.mesh.position.set(this.pos.x, this.y, this.pos.z);
      this.mesh.rotation.set(0, this.yaw, 1.5);
    }
    const cont = { w: 3, h: 3, items: [] };
    if (this.kind !== 'bat') addTo(cont, mkItem('feather', { q: (this.kind === 'duck' ? 4 : 3) + Math.floor(Math.random() * 3) }));
    if (this.kind === 'duck' || this.kind === 'owl') addTo(cont, mkItem('rawmeat', { q: 1 }));
    const me = this; G.corpses.push({ x: this.pos.x, y: this.y, z: this.pos.z, cont, name: 'dead ' + this.name.toLowerCase(), rig: { root: this.mesh, scale: 1, dispose() { me.dispose(); } }, t: G.t, bird: this });
    this.corpse = true;
  }
  pose(dt) {
    const B = this.B, st = this.state, k = this.kind, flying = st !== 'ground' && st !== 'swim' && st !== 'fall' && st !== 'dead';
    // wing beat: flapping hard on take-off, gliding in long circles; bats flutter
    const climb = this.vel.y;
    const beat = k === 'bat' ? 14 : k === 'owl' ? 4.5 : k === 'duck' ? 10 : 7;
    let amp = 0;
    if (flying) { const glide = (k === 'crow' || k === 'raven' || k === 'owl') && st === 'fly' && Math.sin(G.t * 0.7 + this.seed) > 0.2 && climb < 0.5; amp = glide ? 0.08 : st === 'takeoff' ? 1.0 : 0.75; if (glide) this.flap += dt * 1.5; else this.flap += dt * beat * (st === 'takeoff' ? 1.25 : 1); }
    const f = Math.sin(this.flap) * amp + (flying ? 0.08 : 0);
    const fold = flying ? 0 : 1;
    this.foldA = damp(this.foldA ?? fold, fold, 8, dt);
    const fa = this.foldA;
    B.wl.rotation.set(0, fa * 1.45, f * (1 - fa) - fa * 0.12); B.wr.rotation.set(0, -fa * 1.45, -f * (1 - fa) + fa * 0.12);
    B.wl2.rotation.set(0, fa * 0.15, Math.sin(this.flap - 0.6) * amp * 0.6 * (1 - fa)); B.wr2.rotation.set(0, -fa * 0.15, -Math.sin(this.flap - 0.6) * amp * 0.6 * (1 - fa));
    const sc = 1 - fa * 0.5; B.wl.scale.set(sc, 1, 1); B.wr.scale.set(sc, 1, 1);
    // pecking and bobbing on the ground
    const peck = st === 'ground' && Math.sin(G.t * 2 + this.seed * 3) > 0.6 ? 0.7 : st === 'swim' && Math.sin(G.t * 0.8 + this.seed) > 0.85 ? 0.9 : 0;
    B.head.rotation.x = damp(B.head.rotation.x, peck, 10, dt);
    B.tail.rotation.x = flying ? -0.1 : 0.25;
    this.pitch = flying ? clamp(-climb * 0.12, -0.5, 0.5) : 0;
    if (st === 'fall') { this.mesh.rotation.set(0, this.yaw, Math.min(1.5, this.stT * 4)); }
    else if (st === 'dead') { this.mesh.rotation.set(0, this.yaw, 1.5); }
    else this.mesh.rotation.set(this.pitch, this.yaw, this.bank, 'YXZ');
    this.mesh.position.set(this.pos.x, this.y, this.pos.z);
  }
}

// ---------------- flocks ----------------
// roost flocks: crows by day (ravens over the big places), bats by night
let flocks = [], ponds = [], owls = [], chk = 0, cawT = 3;
const allBirds = () => { const L = []; for (const f of flocks) L.push(...f.birds); for (const p of ponds) L.push(...p.birds); L.push(...owls); return L; };
function landSpot(cx, cz, r) {
  for (let k = 0; k < 8; k++) {
    const a = Math.random() * 6.28, d = 3 + Math.random() * r, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (terrainH(x, z) > WATER + 0.3) return { x, z, y: groundH(x, z) };
  }
  return null;
}
function makeFlock(s, night) {
  const [x, y, z] = s, big = y - groundH(x, z) > 24, kind = night ? 'bat' : big && Math.random() < 0.5 ? 'raven' : 'crow';
  const n = kind === 'bat' ? 6 + Math.floor(Math.random() * 4) : 4 + Math.floor(Math.random() * 4);
  const f = { s, kind, night, birds: [] };
  for (let i = 0; i < n; i++) {
    const b = new Bird(kind, 0, x + (Math.random() - 0.5) * 10, y + (Math.random() - 0.5) * 3, z + (Math.random() - 0.5) * 10); if (!b.ok) return null;
    if (kind === 'bat') { b.orbit = 4 + Math.random() * 6; b.spd = 5 + Math.random() * 2; }
    else if (Math.random() < 0.45) { const p = landSpot(x, z, 14); if (p) { b.pos.set(p.x, 0, p.z); b.y = p.y; b.state = 'ground'; b.stT = Math.random() * 10; b.foldA = 1; } }
    b.flock = f; f.birds.push(b);
  }
  return f;
}
function makePond(l) {
  const p = { l, birds: [] }, n = 3 + Math.floor(Math.random() * 4);
  for (let i = 0; i < n; i++) {
    const s = waterSpot(l); if (!s) continue;
    const b = new Bird('duck', i % 2, s.x, WATER - 0.03, s.z); if (!b.ok) return null;
    b.state = 'swim'; b.foldA = 1; b.pond = p; b.home = s; p.birds.push(b);
  }
  return p;
}
function waterSpot(l) {
  for (let k = 0; k < 12; k++) { const a = Math.random() * 6.28, d = Math.random() * l.r * 0.7, x = l.x + Math.cos(a) * d, z = l.z + Math.sin(a) * d; if (terrainH(x, z) < WATER - 0.25) return { x, z }; }
  return null;
}
function update(dt) {
  const P = G.player; if (!P || !G.animalMeshes) return;
  const cp = camera.position, night = (G.light?.night ?? 0) > 0.5;
  chk -= dt;
  if (chk <= 0) {
    chk = 1.5;
    // keep flocks at the nearest roosts, and swap crows for bats as night falls
    const near = (W.crows || []).map((s) => ({ s, d: Math.hypot(s[0] - cp.x, s[2] - cp.z) })).filter((n) => n.d < 170).sort((a, b) => a.d - b.d).slice(0, 4).map((n) => n.s);
    for (let i = flocks.length - 1; i >= 0; i--) { const f = flocks[i]; if (!near.includes(f.s) || f.night !== night && f.birds.every((b) => b.state !== 'ground' || b.dead)) { for (const b of f.birds) if (!b.corpse) b.dispose(); flocks.splice(i, 1); } }
    for (const s of near) if (!flocks.some((f) => f.s === s)) { const f = makeFlock(s, night); if (f) flocks.push(f); }
    const lakes = (T.lakes || [])
      .map((l) => ({ l, d: Math.hypot(l.x - cp.x, l.z - cp.z) - l.r }))
      .filter((e) => e.d < 140)
      .sort((a, b) => a.d - b.d)
      .slice(0, 2)
      .map((e) => e.l);
    for (let i = ponds.length - 1; i >= 0; i--) if (!lakes.includes(ponds[i].l)) { for (const b of ponds[i].birds) if (!b.corpse) b.dispose(); ponds.splice(i, 1); }
    for (const l of lakes) if (!ponds.some((p) => p.l === l)) { const p = makePond(l); if (p) ponds.push(p); }
    // owls quarter the land at night (prune settled corpses already owned by G.corpses; count only live non-frozen owls)
    for (let i = owls.length - 1; i >= 0; i--) if (owls[i].corpse) owls.splice(i, 1);
    const liveOwls = () => owls.filter((o) => !o.dead && !o.frozen).length;
    const want = night ? 2 : 0;
    for (let i = owls.length - 1; i >= 0; i--) { const o = owls[i]; if (!o.dead && !o.frozen && (liveOwls() > want || Math.hypot(o.pos.x - P.pos.x, o.pos.z - P.pos.z) > 140)) { o.dispose(); owls.splice(i, 1); } }
    while (liveOwls() < want) { const a = Math.random() * 6.28, x = P.pos.x + Math.cos(a) * 60, z = P.pos.z + Math.sin(a) * 60, o = new Bird('owl', 0, x, groundH(x, z) + 12, z); if (!o.ok) break; o.centre = { x, z }; o.orbit = 18 + Math.random() * 14; o.spd = 5; owls.push(o); }
  }
  const pdx = (b) => Math.hypot(b.pos.x - P.pos.x, b.pos.z - P.pos.z);
  const scared = (b, r) => (!P.dead && !G.inCave && pdx(b) < r * (P.crouch ? 0.5 : P.sprinting ? 1.6 : 1))
    || G.noise.some((n) => !n.inCave && Math.hypot(n.x - b.pos.x, n.z - b.pos.z) < n.r);
  for (const f of flocks) {
    const [rx, ry, rz] = f.s;
    let burst = false;
    for (const b of f.birds) {
      if (b.corpse) continue;
      b.stT += dt;
      switch (b.state) {
        case 'fly': {   // wheel round the roost
          const a = Math.atan2(b.pos.z - rz, b.pos.x - rx) + b.dir * 0.6, r = b.orbit;
          const ty = ry + b.alt + Math.sin(G.t * 0.4 + b.seed) * 2.5;
          const tx = rx + Math.cos(a) * r, tz = rz + Math.sin(a) * r;
          if (f.kind === 'bat') { b.steer(tx + Math.sin(G.t * 5 + b.seed) * 2, ty - 6 + Math.sin(G.t * 3.7 + b.seed) * 1.5, tz + Math.cos(G.t * 4.3 + b.seed) * 2, b.spd, 6, dt); }
          else b.steer(tx, ty, tz, b.spd, 2.2, dt);
          if (f.kind !== 'bat' && b.stT > 18 + b.seed % 20 && Math.random() < dt * 0.15 && !scared(b, 28)) { const p = landSpot(rx, rz, 14); if (p) { b.state = 'land'; b.stT = 0; b.to = p; } }
          break;
        }
        case 'land': {
          const d = b.steer(b.to.x, b.to.y + Math.min(2, Math.hypot(b.to.x - b.pos.x, b.to.z - b.pos.z) * 0.3), b.to.z, Math.max(1.2, Math.min(b.spd, Math.hypot(b.to.x - b.pos.x, b.to.z - b.pos.z))), 3, dt);
          if (d < 0.5 || b.stT > 20) { b.state = 'ground'; b.stT = 0; b.vel.set(0, 0, 0); b.pos.x = b.to.x; b.pos.z = b.to.z; b.y = groundH(b.pos.x, b.pos.z); }
          if (scared(b, 10)) { b.state = 'takeoff'; b.stT = 0; }
          break;
        }
        case 'ground': {   // strut, hop and peck
          b.vel.set(0, 0, 0);
          if (Math.sin(G.t * 1.3 + b.seed * 7) > 0.97) { b.yaw += (Math.random() - 0.5) * 0.5; const s = dt * 0.6; b.pos.x += Math.sin(b.yaw) * s; b.pos.z += Math.cos(b.yaw) * s; }
          b.y = groundH(b.pos.x, b.pos.z);
          if (scared(b, 11)) burst = true;
          if (b.stT > 30 + b.seed % 30 && Math.random() < dt * 0.1) { b.state = 'takeoff'; b.stT = 0; }
          break;
        }
        case 'takeoff': {   // straight up and away from you, then back to the wheel
          const ax = b.pos.x - P.pos.x, az = b.pos.z - P.pos.z, ad = Math.hypot(ax, az) || 1;
          b.steer(b.pos.x + ax / ad * 6, b.y + 5, b.pos.z + az / ad * 6, b.spd * 1.1, 5, dt);
          if (b.stT > 1.6) { b.state = 'fly'; b.stT = 0; }
          break;
        }
      }
    }
    if (burst) {
      let lead = null;
      for (const b of f.birds) if (!b.dead && (b.state === 'ground' || b.state === 'land')) { b.state = 'takeoff'; b.stT = -Math.random() * 0.3; if (!lead) lead = b; }
      if (lead && f.kind !== 'bat' && !G.inCave) sfx.caw(lead.pos);
    }
    const liveBird = f.birds.find((b) => !b.dead);
    if (f.kind !== 'bat' && liveBird) {
      cawT -= dt / Math.max(1, flocks.length);
      if (cawT <= 0) {
        cawT = 4 + Math.random() * 9;
        if (!G.inCave && Math.hypot(liveBird.pos.x - cp.x, liveBird.pos.z - cp.z) < 90) sfx.caw(liveBird.pos);
      }
    }
  }
  for (const p of ponds) for (const b of p.birds) {
    if (b.corpse) continue;
    b.stT += dt; const l = p.l;
    switch (b.state) {
      case 'swim': {   // dabbling about the mere
        if (!b.to || Math.hypot(b.to.x - b.pos.x, b.to.z - b.pos.z) < 0.4 || b.stT > 25) { b.to = waterSpot(l) || b.home; b.stT = 0; }
        const dx = b.to.x - b.pos.x, dz = b.to.z - b.pos.z, d = Math.hypot(dx, dz) || 1, s = Math.sin(G.t * 0.5 + b.seed) > 0.3 ? 0.35 : 0;
        b.vel.set(damp(b.vel.x, dx / d * s, 2, dt), 0, damp(b.vel.z, dz / d * s, 2, dt));
        b.y = WATER - 0.03 + Math.sin(G.t * 2 + b.seed) * 0.01;
        if (scared(b, 13)) { for (const o of p.birds) if (!o.dead && o.state === 'swim') { o.state = 'takeoff'; o.stT = -Math.random() * 0.4; } if (!G.inCave) sfx.quack?.(b.pos); }
        break;
      }
      case 'takeoff': b.steer(b.pos.x + b.vel.x + Math.sin(b.yaw), b.y + 3, b.pos.z + b.vel.z + Math.cos(b.yaw), 7, 3, dt); if (b.stT > 1.8) { b.state = 'fly'; b.stT = 0; } break;
      case 'fly': {   // a wide circuit, then back down on the far side
        const a = Math.atan2(b.pos.z - l.z, b.pos.x - l.x) + 0.5, r = l.r + 12;
        b.steer(l.x + Math.cos(a) * r, WATER + 12 + Math.sin(b.seed) * 2, l.z + Math.sin(a) * r, 9, 2, dt);
        if (b.stT > 10 && !scared(b, 30)) { const s = waterSpot(l); if (s) { b.state = 'land'; b.stT = 0; b.to = s; } }
        break;
      }
      case 'land': {
        const d = b.steer(b.to.x, WATER + Math.min(4, Math.hypot(b.to.x - b.pos.x, b.to.z - b.pos.z) * 0.25), b.to.z, 6, 3, dt);
        if (d < 1 || b.stT > 15) { b.state = 'swim'; b.stT = 0; b.vel.y = 0; b.y = WATER - 0.03; }
        break;
      }
    }
  }
  for (const o of owls) {
    if (o.corpse || o.frozen) continue;
    o.stT += dt;
    if (o.state === 'takeoff') { o.state = 'fly'; o.stT = 0; }
    if (!o.dead && !G.inCave && Math.random() < dt * 0.06 && Math.hypot(o.pos.x - cp.x, o.pos.z - cp.z) < 70) sfx.hoot?.(o.pos);
    if (o.state === 'fly') { const c = o.centre, a = Math.atan2(o.pos.z - c.z, o.pos.x - c.x) + 0.35, gy = groundH(o.pos.x, o.pos.z); o.steer(c.x + Math.cos(a) * o.orbit, Math.max(gy + 5, groundH(c.x, c.z) + 9) + Math.sin(G.t * 0.3 + o.seed) * 2, c.z + Math.sin(a) * o.orbit, o.spd, 1.5, dt); }
  }
  // move, face the way they fly, fall when shot, and draw
  for (const b of allBirds()) {
    if (!b.mesh) continue;
    const d = Math.hypot(b.pos.x - cp.x, b.pos.z - cp.z);
    if (b.corpse) { b.mesh.visible = d < 160; continue; }
    if (b.state === 'fall') {
      b.vel.y -= 14 * dt; b.y += b.vel.y * dt;
      const g = Math.max(groundH(b.pos.x, b.pos.z), WATER - 0.05);
      if (b.y <= g) { b.y = g; b.state = 'dead'; b.settle(); b.mesh.visible = d < 160; continue; }
    } else if (b.state !== 'ground' && b.state !== 'dead' && !b.frozen) {
      b.pos.x += b.vel.x * dt; b.pos.z += b.vel.z * dt; b.y += b.vel.y * dt;
      if (b.state !== 'swim') { const g = groundH(b.pos.x, b.pos.z) + 0.3; if (b.y < g && b.state !== 'land') b.y = g; }
      const sp = Math.hypot(b.vel.x, b.vel.z);
      if (sp > 0.05) { const ny = Math.atan2(b.vel.x, b.vel.z), turn = wrapA(ny - b.yaw); b.bank = damp(b.bank, b.state === 'swim' ? 0 : clamp(-turn * 2.5, -0.7, 0.7), 4, dt); b.yaw = dampA(b.yaw, ny, b.state === 'swim' ? 2 : 6, dt); }
    }
    b.mesh.visible = d < 160; if (b.mesh.visible) b.pose(dt);
  }
  for (let i = owls.length - 1; i >= 0; i--) if (owls[i].corpse) owls.splice(i, 1);
  for (const c of G.corpses) {
    const b = c.bird;
    if (b && b.mesh) b.mesh.visible = Math.hypot(b.pos.x - cp.x, b.pos.z - cp.z) < 160;
  }
}
function clear() {
  for (const b of allBirds()) if (!b.corpse) b.dispose();
  flocks = []; ponds = []; owls = []; chk = 0;
}
// only birds you can reach count as targets: on the ground, on the water, or flying low
function targets() {
  const P = G.player; if (!P) return [];
  const L = [];
  for (const b of allBirds()) if (!b.dead && !b.corpse && (b.state === 'ground' || b.state === 'swim' || b.y - groundH(b.pos.x, b.pos.z) < 3) && Math.abs(b.pos.x - P.pos.x) < 60 && Math.abs(b.pos.z - P.pos.z) < 60) L.push(b);
  return L;
}

// for tests: put a bird somewhere, in a given state ('fly', 'ground', 'swim')
function debugSpawn(kind, vi, x, y, z, state = 'ground') {
  const b = new Bird(kind, vi, x, y, z); if (!b.ok) return null;
  b.state = state; b.foldA = state === 'ground' || state === 'swim' ? 1 : 0; b.frozen = true; owls.push(b); return b;
}
const mod = { name: 'birds', load: async () => {}, update, populate: () => { chk = 0; }, clear, targets, debugSpawn };
G.mods.push(mod);
export default mod;
export { COATS, Bird };
