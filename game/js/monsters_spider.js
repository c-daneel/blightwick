// Spiders: small hunters that come out of the dark woods and ruins in packs, and a giant brood-mother in a webbed lair.
// Eight legs, each a two-bone IK chain planted on the terrain with an alternating-tetrapod gait (L1 R2 L3 R4 / R1 L2 R3 L4).
import { THREE, G, clamp, lerp, damp, dampA, wrapA, msg, rng, claimBossBar, releaseBossBar } from './core.js';
import { scene, addLight, MATS, psx, TEX } from './gfx.js';
import { W, groundH, terrainH, rawH, surfaceH, moveCircle, rayCast, caveRay, inCaveAt, losClear, sameRealm, forestAt, roadDist, treesNear, isWater, holeAt, addCol, removeCol, addFloor, removeFloor, addTerrainHole, removeTerrainHole, CAVES as LIVE_CAVES, terrainEvents, occMark, occAt, clearMark, addShortcutPair, dropOwner, useCtx, OWN, B, R, CY, STYLE, OWNG } from './world.js';
import { Cave } from './caves.js';
import { P, CAM, hurtPlayer, bonuses } from './player.js';
import { sfx } from './audio.js';
import { AS, makeGeo, makeRig, ik2, step, shove, flat, splash, dust, FX, webPlayer, clearWeb, orbWeb, WEBMAT, SHEETMAT, Deco, prims, lootCont, addCorpse, slain, markSlain, night, vn, addWhite } from './monsters_lib.js';
const _sref = { x: 0, z: 0 };
function spiderFloor(s, x, z, refY = s.y) {
  if (s.inCave) {
    const fy = S.cave?.floorAt(x, z, refY + 1.0);
    return fy !== null && fy !== undefined ? fy : refY;
  }
  return groundH(x, z, refY);
}
function broodmotherLoot() {
  return lootCont([
    { t: 'widowfang', q: 1 },
    { t: 'silkcloak', q: 1 },
    { t: 'ring_widow', q: 1 },
    { t: 'neck_gossamer', p: 0.7 },
    { table: 'silkwood', n: 3 },
    { t: 'poultice', q: 4 },
    { t: 'herbs', q: 5 },
    { t: 'bandage', q: 5 },
    { t: 'oil', q: 2 },
    { t: 'wine', q: 2 },
  ], (W.seed ^ 0x51d) >>> 0, 7, 7);
}

const GEO = {};
const ICHOR = [0.55, 0.6, 0.38];
// colour schemes. giant: a dark orb-weaver brood-mother with a pale folium on the abdomen
const SCHEMES = {
  giant: { cara: [0.5, 0.4, 0.32], band: [0.72, 0.6, 0.42], leg: [0.3, 0.23, 0.17], abd: [0.3, 0.22, 0.16], pat: [0.82, 0.66, 0.42], stripe: 0 },
  wolf: { cara: [0.7, 0.56, 0.42], band: [0.66, 0.56, 0.42], leg: [0.42, 0.33, 0.24], abd: [0.38, 0.29, 0.21], pat: [0.66, 0.55, 0.4], stripe: 1 },
  black: { cara: [0.2, 0.18, 0.18], band: [0.22, 0.18, 0.16], leg: [0.12, 0.11, 0.1], abd: [0.1, 0.09, 0.09], pat: [0.62, 0.12, 0.07], stripe: 0 },
  pale: { cara: [0.9, 0.86, 0.76], band: [0.4, 0.36, 0.3], leg: [0.6, 0.56, 0.48], abd: [0.66, 0.62, 0.54], pat: [0.36, 0.3, 0.24], stripe: 0 },
};
function spiderColour(S) {
  return (z, x, y, zz, nx, ny, nz, ao) => {
    const o = 0.38 + 0.62 * ao, n = 0.85 + 0.3 * vn(x * 9, y * 9, zz * 9);
    let c;
    if (z === 'eye') return [0.16, 0.19, 0.15, 2];           // eyeshine
    if (z === 'fang') c = [0.14, 0.07, 0.05];
    else if (z === 'carapace') { c = S.cara; if (S.stripe && Math.abs(x) < 0.06 && y > 0.95) c = S.band; if (ny > 0.6 && Math.abs(x) > 0.12) c = c.map((v) => v * 0.8); }
    else if (z === 'under') c = S.cara.map((v) => v * 0.7);
    else if (z === 'band') c = S.band;
    else if (z === 'leg') { const ring = Math.sin(Math.hypot(x, zz) * 26) > 0.55; c = ring ? S.leg.map((v, i) => lerp(v, S.band[i], 0.45)) : S.leg; }
    else if (z === 'abdomen') {
      // folium: a dark leaf down the back edged with pale chevrons (garden orb-weavers, wolf spiders)
      const u = -(zz + 0.85) / 0.6, w = Math.abs(x) / 0.46, top = ny > 0.15;
      const leaf = 0.42 * (1 - u * u) * (0.7 + 0.3 * Math.cos(u * 9));
      const edge = Math.abs(w - leaf) < 0.07 || (Math.abs(w - (0.05 + 0.25 * Math.abs(Math.sin(u * 5.5)))) < 0.05 && u > -0.6);
      c = top && edge ? S.pat : top && w < leaf ? S.abd.map((v) => v * 0.6) : S.abd;
      if (!top) c = S.abd.map((v) => v * 0.75);
    } else c = S.leg;
    return [c[0] * o * n, c[1] * o * n, c[2] * o * n, 1];
  };
}
function geo(kind) {
  if (!GEO[kind]) GEO[kind] = makeGeo(kind === 'giant' ? 'spider' : 'spiderS', spiderColour(SCHEMES[kind]), { 9: 29 });
  return GEO[kind];
}

let BODY = null;
const _w = new THREE.Vector3(), _l = new THREE.Vector3(), _s = new THREE.Vector3(), _inv = new THREE.Matrix4(), _pole = new THREE.Vector3();
let LEGS = null;
function legData() {
  if (LEGS) return LEGS;
  BODY = new THREE.Vector3(...AS.spider.bones.find((b) => b[0] === 'body')[2]);
  LEGS = AS.spider.extra.legs.map((L, i) => {
    const hip = new THREE.Vector3(...L.hip), knee = new THREE.Vector3(...L.knee), foot = new THREE.Vector3(...L.foot);
    const side = L.name[0] === 'L' ? 1 : -1, idx = +L.name[1];
    return { name: L.name, side, idx, h: hip.clone().sub(BODY), foot, d1: knee.clone().sub(hip).normalize(), d2: foot.clone().sub(knee).normalize(), L1: knee.distanceTo(hip), L2: foot.distanceTo(knee),
      group: (idx + (side > 0 ? 0 : 1)) % 2, out: new THREE.Vector3(hip.x, 0, hip.z - 0.18).normalize() };
  });
  return LEGS;
}

export class Spider {
  constructor(x, z, kind, scale, home, initY = null) {
    const giant = kind === 'giant';
    const silkWood = !giant && (home?.kind === 'lair' || home?.kind === 'silkwood' || home?.kind === 'cave');
    const spitter = silkWood && kind === 'pale';
    const lairGuard = silkWood && !spitter;
    this.kind = kind; this.giant = giant; this.lairGuard = lairGuard; this.silkWood = silkWood; this.spitter = spitter;
    this.inCave = !!(home?.inCave || home?.kind === 'cave');
    this.home = home; this.monster = true;
    this.rig = makeRig(giant ? 'spider' : 'spiderS', geo(kind), scale);
    this.name = giant ? 'The Brood-Mother' : spitter ? 'Silk-Spitter Weaver' : lairGuard ? 'Brood-Guard Spider' : kind === 'black' ? 'Black spider' : kind === 'pale' ? 'Pale spider' : 'Wolf spider';
    this.y = initY !== null ? initY : spiderFloor(this, x, z, home?.y ?? 0);
    this.pos = new THREE.Vector3(x, this.y, z);
    this.yaw = Math.random() * 6.28;
    this.vx = 0; this.vz = 0; this.vy = 0; this.air = false; this.ay = 0;
    this.hp = this.maxHp = giant ? 2350 : spitter ? Math.round(145 + scale * 280) : lairGuard ? Math.round(160 + scale * 320) : 14 + scale * 20;
    this.armor = giant ? 0.22 : lairGuard ? 0.18 : spitter ? 0.14 : 0;
    this.rad = giant ? 1.2 * scale : 1.45 * scale; this.numY = giant ? 1.5 * scale : 0.62 * scale / 0.3; this.lockY = giant ? 1.0 * scale : 0.4 * scale / 0.3;
    this.type = giant ? 'boss' : 'spider'; this.active = !giant; this.alert = false; this.dead = false;
    this.state = 'idle'; this.stT = 0; this.cd = 1; this.spitCd = giant ? 6 + Math.random() * 3 : 4 + Math.random() * 4; this.poiseAcc = 0; this.wt = Math.random() * 3; this.goal = null; this.phase = 0; this.p2 = false;
    this.raiseK = 0; this.rearK = 0; this.lunge = 0; this.tuck = 0; this.curl = 0; this.bodyDy = 0; this.pitch = 0; this.roll = 0;
    this.spd = giant ? 5.8 : silkWood ? 5.9 + Math.random() * 1.1 : 5.4 + Math.random() * 1.2;
    this.legs = legData().map((L) => ({ L, plant: new THREE.Vector3(), from: new THREE.Vector3(), cur: new THREE.Vector3(), t: 1, stepping: false }));
    this.placeFeet();
    this.lastHit = -1;
  }
  placeFeet() {
    const m = this.rig.mesh; m.position.set(this.pos.x, this.y, this.pos.z); m.rotation.set(0, this.yaw, 0); m.updateMatrixWorld(true);
    for (const l of this.legs) { _w.copy(l.L.foot).applyMatrix4(m.matrixWorld); _w.y = spiderFloor(this, _w.x, _w.z, this.y); l.plant.copy(_w); l.cur.copy(_w); l.stepping = false; }
  }
  get scale() { return this.rig.scale; }

  takeHit(dmg, poise, from, o = {}) {
    if (this.dead || G.t === this.lastHit) return; this.lastHit = G.t;
    const effArm = (this.armor || 0) * (1 - clamp(o.ap || 0, 0, 1));
    dmg = Math.max(1, dmg * (1 - effArm));
    this.hp -= dmg; G.spawnDmg?.(this, dmg, { crit: o.back || o.head || o.crit, label: o.crit ? 'Crit' : '' });
    splash(this.pos.x, this.y + 0.5 * this.scale / 0.3 * (this.giant ? 0.3 : 1), this.pos.z, this.giant ? 14 : 7, ICHOR, 3, this.giant ? 0.1 : 0.06);
    sfx.flesh(o.heavy);
    if (this.hp <= 0) { this.die(from); return; }
    if (this.giant && !this.active) this.wake();
    this.alert = true; if (this.grp) this.grp.alert = true;
    // Brood-Mother Phase 2 (< 55% HP): frenzy, faster combos, 3-way web volleys, and brood reinforcement
    if (this.giant && !this.p2 && this.hp < this.maxHp * 0.55) {
      this.p2 = true;
      this.spd = 6.5;
      sfx.zalert(this.pos);
      CAM.shake = Math.max(CAM.shake, 0.35);
      msg('The Brood-Mother shrieks — her brood swarms from the canopy!', '#e0a860');
      const lairNest = S.nests.find((n) => n.kind === 'cave') || S.nests.find((n) => n.kind === 'lair');
      if (lairNest) {
        const liveG = S.spiders.filter((s) => s.silkWood && !s.dead && flat(s.pos.x, s.pos.z, this.pos.x, this.pos.z) < 28).length;
        const addN = Math.max(0, 3 - liveG);
        for (let k = 0; k < addN; k++) {
          let sx = this.pos.x, sz = this.pos.z, sy = this.y, ok = false;
          for (let tr = 0; tr < 8; tr++) {
            const a = Math.random() * 6.28, dd = 4 + Math.random() * 4.5;
            const tx = this.pos.x + Math.cos(a) * dd, tz = this.pos.z + Math.sin(a) * dd;
            if (!this.inCave && isWater(tx, tz)) continue;
            const ty = this.inCave ? (S.cave?.floorAt(tx, tz, this.y + 1.2) ?? null) : groundH(tx, tz);
            if (this.inCave && (ty === null || (S.cave && S.cave.sdf(tx, ty + 0.8, tz) >= -0.5))) continue;
            sx = tx; sz = tz; sy = ty; ok = true; break;
          }
          if (!ok) continue;
          const spKind = k === 0 ? 'pale' : 'black';
          const sp = new Spider(sx, sz, spKind, 0.44 + Math.random() * 0.08, { ...lairNest, inCave: this.inCave }, sy);
          sp.grp = this.grp; sp.alert = true; lairNest.alive.push(sp); S.spiders.push(sp);
        }
      }
    }
    this.poiseAcc += poise;
    const lim = this.giant ? 210 : this.silkWood ? 38 : 6;
    if (this.poiseAcc >= lim && !this.air) {
      this.poiseAcc = 0; this.state = 'stagger'; this.stT = 0; this.stDur = this.giant ? 1.25 : this.silkWood ? 0.65 : 0.45;
      this.atkMove = false; this.launched = false; this.landed = false; this.combo = 0;
      const dx = this.pos.x - from.x, dz = this.pos.z - from.z, d = Math.hypot(dx, dz) || 1;
      const k = this.giant ? 2 : o.heavy ? 6 : 3.5; this.vx = dx / d * k; this.vz = dz / d * k;
    } else if (!this.giant && !this.silkWood && !this.air && this.state !== 'bite') {
      this.state = 'back'; this.stT = 0; this.stDur = 0.5; this.atkMove = false; this.launched = false; this.landed = false;
    } else if (this.giant && this.state === 'return') {
      // retaliate immediately if struck while returning to the lair
      this.state = 'chase'; this.stT = 0; this.atkMove = false; this.cd = Math.min(this.cd, 0.5);
    }
  }
  wake() {
    if (this.active || this.dead) return; this.active = true; this.alert = true; this.state = 'chase'; this.stT = 0; this.cd = 1.4;
    sfx.zalert(this.pos); msg('The Brood-Mother descends', '#c9b27a'); claimBossBar(this, { music: true, prio: 3 });
    if (this.grp) this.grp.alert = true;
  }
  die(from) {
    this.dead = true; this.active = false; this.alert = false; this.state = 'dead'; this.stT = 0; this.vx = this.vz = 0; this.hp = 0;
    sfx.zdie(this.pos); splash(this.pos.x, this.y + 0.3, this.pos.z, this.giant ? 30 : 10, ICHOR, 4);
    if (this.giant) {
      releaseBossBar(this); sfx.victory(); msg('The Brood-Mother is slain — her silk hoard lies open', '#e0c070'); G.showVictory?.('The Brood-Mother', 1000); markSlain('broodmother'); G.clearBossMarker?.({ kind: 'spider', x: this.pos.x, z: this.pos.z });
      const cont = broodmotherLoot();
      G.corpses = G.corpses.filter((k) => k.id !== 'boss:broodmother');
      this.corpse = addCorpse(this.pos.x, this.y, this.pos.z, "Brood-Mother's Silk Hoard", cont, this.rig, true, 'boss:broodmother');
      S.giantCont = { x: this.pos.x, y: this.y, z: this.pos.z, cont };
    } else if (this.silkWood && (this.inCave || Math.random() < 0.62)) {
      const seed = (((Math.round(this.pos.x * 13) ^ Math.round(this.pos.z * 31) ^ (G.t * 97 | 0)) >>> 0) || 1);
      const cont = lootCont([
        { table: 'silkwood', n: 1, p: this.inCave ? 0.85 : 0.65 },
        { t: 'poultice', q: 1, p: 0.45 },
        { t: 'herbs', q: 2, p: 0.55 },
        { t: 'bandage', q: 2, p: 0.55 },
        { t: 'oil', q: 1, p: 0.35 },
      ], seed, 5, 4);
      if (cont.items.length) this.corpse = addCorpse(this.pos.x, this.y, this.pos.z, this.spitter ? 'Silk-Spitter Spoils' : 'Brood-Guard Spoils', cont, null, false);
    }
    if (this.home) this.home.killed++;
  }

  // ---------------- brains ----------------
  think(dt) {
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz);
    let tx = 0, tz = 0, spd = 0, face = null;
    const toP = Math.atan2(dx, dz), pv = !P.dead && G.mode === 'play';
    if (this.state === 'dead') return;
    // Always clear atkMove at the start of each frame so an interrupted attack can never freeze movement
    this.atkMove = false;
    // senses
    const dyP = Math.abs(P.y - this.y);
    const realmOk = sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, this.inCave ? 7.5 : 10);
    if (!this.alert && pv && realmOk) {
      const r = (this.giant ? (this.inCave ? 22 : 19) : night() ? 18 : 13) * (P.crouch ? 0.55 : 1) * (P.torchLit ? 1.3 : 1) * (1 + bonuses().stealthMul);
      const eyeH = this.giant ? 1.4 : 0.5;
      if ((d < r || d < (this.giant ? 9 : 4)) && losClear(this.pos.x, this.y + eyeH, this.pos.z, P.pos.x, P.y + 1, P.pos.z)) {
        this.alert = true; if (this.grp) this.grp.alert = true; if (!this.giant) sfx.zip && sfx.zip(this.pos);
      }
    }
    if (pv && this.grp && this.grp.alert && !this.alert && realmOk && d < 36 && dyP < 7 && this.state !== 'return' && (!this.giant || losClear(this.pos.x, this.y + 1.4, this.pos.z, P.pos.x, P.y + 1, P.pos.z))) this.alert = true;
    if (this.giant && this.alert && !this.active && pv) this.wake();
    if (!pv && (this.alert || (this.grp && this.grp.alert)) && this.state !== 'stagger') {
      this.alert = false; this.state = 'idle'; this.stT = 0; this.launched = false; this.landed = false; this.combo = 0;
      if (this.grp) this.grp.alert = false;
      if (this.giant) { this.active = false; releaseBossBar(this); }
    }
    this.stT += dt; this.cd -= dt; this.spitCd = (this.spitCd || 0) - dt;
    switch (this.state) {
      case 'idle': {
        // spiders move in bursts: dash, freeze, dash
        this.raiseK = damp(this.raiseK, 0, 6, dt); this.rearK = damp(this.rearK, 0, 6, dt); this.lunge = damp(this.lunge, 0, 6, dt);
        this.wt -= dt;
        if (this.alert) { this.state = 'chase'; this.stT = 0; break; }
        const h = this.home || this.pos;
        if (this.wt <= 0) { this.wt = 1 + Math.random() * 3.5; const a = Math.random() * 6.28, r = Math.random() * (this.giant ? 4 : 6); this.goal = [h.x + Math.cos(a) * r, h.z + Math.sin(a) * r]; this.burst = 0.4 + Math.random() * 0.9; }
        if (this.goal && this.burst > 0) { this.burst -= dt; tx = this.goal[0] - this.pos.x; tz = this.goal[1] - this.pos.z; if (Math.hypot(tx, tz) < 0.4) this.goal = null; spd = this.giant ? 1.4 : 2.6; }
        break;
      }
      case 'chase': {
        this.raiseK = damp(this.raiseK, 0, 6, dt); this.rearK = damp(this.rearK, 0, 6, dt); this.lunge = damp(this.lunge, 0, 6, dt);
        if (!this.alert) { this.state = 'idle'; this.stT = 0; break; }
        face = toP;
        if (this.giant) {
          // leash with hysteresis: keep her inside her cavern hollow (or within 46m outdoors)
          const dHome = this.home ? flat(this.pos.x, this.pos.z, this.home.x, this.home.z) : 0;
          const leash = this.inCave ? 19 : 46, hardLeash = this.inCave ? 24 : 60;
          if (this.home && ((dHome > leash && d > 12) || dHome > hardLeash || (d > 48 && dHome > 14) || !realmOk)) { this.state = 'return'; this.stT = 0; break; }
          if (this.cd <= 0) {
            if (d < 4.8) { this.attack(Math.random() < 0.55 ? 'bite' : 'stomp'); break; }
            if (d < 16 && Math.random() < dt * (this.p2 ? 2.4 : 1.8)) { this.attack('pounce'); break; }
            if (d < 28 && this.spitCd <= 0 && Math.random() < dt * 0.65) { this.spitCd = this.p2 ? 9.5 + Math.random() * 4.5 : 13 + Math.random() * 5; this.attack('spit'); break; }
          }
          tx = dx; tz = dz; spd = d > 2.8 ? this.spd : 0;
        } else {
          const dHome = this.home ? flat(this.pos.x, this.pos.z, this.home.x, this.home.z) : 0;
          if (!realmOk || d > 42 || dHome > (this.inCave ? 28 : 48)) {
            this.alert = false; if (this.grp) this.grp.alert = false;
            this.state = 'idle'; this.stT = 0; this.goal = this.home ? [this.home.x, this.home.z] : null; this.burst = 2.0;
            break;
          }
          const wary = !this.silkWood && P.torchLit && d < 6;
          const want = wary ? 3.1 : (this.spitter && this.spitCd <= 0) ? 6.5 : 0.55 + this.rad;
          if (!wary && d < 1.25 + this.rad && this.cd <= 0) { this.attack('bite'); break; }
          if (this.spitter && d >= 5.2 && d < 19 && this.cd <= 0 && this.spitCd <= 0 && dyP < 4 && Math.random() < dt * 0.5) { this.spitCd = 11 + Math.random() * 6; this.attack('spit'); break; }
          if (!wary && (!this.spitter || this.spitCd > 1.5) && d > 2.5 && d < (this.silkWood ? 6.2 : 4.2) && this.cd <= 0 && Math.random() < dt * (this.silkWood ? 1.4 : 0.8)) { this.attack('leap'); break; }
          if (wary) {
            // circle the torchlight, darting in now and then
            const ang = toP + Math.PI + (this.side ?? (this.side = Math.random() < 0.5 ? 1 : -1)) * 0.9;
            const gx = P.pos.x + Math.sin(ang) * want, gz = P.pos.z + Math.cos(ang) * want; tx = gx - this.pos.x; tz = gz - this.pos.z; spd = this.spd * 0.6;
            if (this.cd <= 0 && Math.random() < dt * 0.35) { this.attack('bite'); this.cd = 0; }
          } else { tx = dx; tz = dz; spd = d > want ? this.spd * ((this.pauseT || 0) > 0 ? 0.12 : 1) : 0; }
          this.bt = (this.bt ?? 0) - dt; this.pauseT = (this.pauseT || 0) - dt; if (this.bt <= 0) { this.bt = 0.5 + Math.random() * 0.8; if (Math.random() < 0.2 && d > 3) this.pauseT = 0.2 + Math.random() * 0.25; }
        }
        break;
      }
      case 'return': {
        this.raiseK = damp(this.raiseK, 0, 6, dt); this.rearK = damp(this.rearK, 0, 6, dt); this.lunge = damp(this.lunge, 0, 6, dt);
        const h = this.home; tx = h.x - this.pos.x; tz = h.z - this.pos.z;
        const dHome = Math.hypot(tx, tz);
        spd = this.spd * 0.78; this.hp = Math.min(this.maxHp, this.hp + dt * 15);
        // Settle cleanly at lair (wider radius so dense Silk Wood trees near home never snag her)
        if (dHome < 4.5 || (this.stT > 14 && d > 22 && dHome < 12)) {
          this.state = 'idle'; this.stT = 0; this.alert = false; this.active = false;
          if (this.hp >= this.maxHp * 0.55) { this.p2 = false; this.spd = 5.8; }
          if (this.grp) this.grp.alert = false;
          releaseBossBar(this);
          break;
        }
        // Failsafe if player fled far away and a tree/rock snags her path back to the lair
        if (this.stT > 18 && d > 45) {
          this.pos.x = h.x; this.pos.z = h.z; this.y = spiderFloor(this, h.x, h.z, h.y ?? this.y); this.pos.y = this.y; this.placeFeet();
          this.hp = this.maxHp; this.p2 = false; this.spd = 5.8;
          this.state = 'idle'; this.stT = 0; this.alert = false; this.active = false;
          if (this.grp) this.grp.alert = false;
          releaseBossBar(this);
          break;
        }
        // Re-engage cleanly once player comes back in range (only when inside leash or player walks right up to her)
        const reLeash = this.inCave ? 16 : 40;
        if (pv && realmOk && this.stT > 2.0 && ((d < 16 && dHome < reLeash) || (d < 10 && dHome < reLeash + 10)) && losClear(this.pos.x, this.y + 1.4, this.pos.z, P.pos.x, P.y + 1, P.pos.z)) {
          this.state = 'chase'; this.stT = 0; this.cd = Math.min(this.cd, 0.5);
          if (!this.active) this.wake();
        }
        break;
      }
      case 'back': {
        this.raiseK = damp(this.raiseK, 0, 6, dt); this.rearK = damp(this.rearK, 0, 6, dt); this.lunge = damp(this.lunge, 0, 6, dt);
        tx = -dx; tz = -dz; spd = this.spd * 0.8; face = toP;
        if (this.stT > (this.stDur || 0.7)) { this.state = 'chase'; this.stT = 0; this.cd = 0.6 + Math.random() * 1.2; }
        break;
      }
      case 'stagger': {
        this.raiseK = damp(this.raiseK, 0, 6, dt); this.rearK = damp(this.rearK, 0, 6, dt); this.lunge = damp(this.lunge, 0, 6, dt);
        this.vx = damp(this.vx, 0, 5, dt); this.vz = damp(this.vz, 0, 5, dt);
        if (this.stT > this.stDur) { this.state = 'chase'; this.stT = 0; this.cd = this.giant ? 0.4 : 0.5; }
        break;
      }
      default: this.doAttack(dt, d, dx, dz, toP);
    }
    if (this.state === 'stagger' || this.air) return;
    if (this.atkMove) return;
    const tl = Math.hypot(tx, tz);
    const vx = tl > 1e-3 ? tx / tl * spd : 0, vz = tl > 1e-3 ? tz / tl * spd : 0;
    this.vx = damp(this.vx, vx, this.giant ? 5 : 12, dt); this.vz = damp(this.vz, vz, this.giant ? 5 : 12, dt);
    const mv = Math.hypot(this.vx, this.vz);
    if (face === null && mv > 0.3) face = Math.atan2(this.vx, this.vz);
    if (face !== null) this.yaw = dampA(this.yaw, face, this.giant ? 3.2 : 9, dt);
  }
  attack(kind) {
    this.state = kind; this.stT = 0; this.hitDone = false; this.atkMove = false;
    this.launched = false; this.landed = false;
    this.atkYaw = Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
    this.aimPos = { x: P.pos.x, y: P.y, z: P.pos.z };
    if (kind === 'bite') sfx.zattack(this.pos, this.giant);
    if (kind === 'spit' || kind === 'pounce') sfx.zalert(this.pos);
  }
  doAttack(dt, d, dx, dz, toP) {
    const t = this.stT, g = this.giant, sc = this.scale;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.atkMove = false;
    const reach = (r) => { const ddx = P.pos.x - this.pos.x, ddz = P.pos.z - this.pos.z, dd = Math.hypot(ddx, ddz); const a = Math.abs(wrapA(Math.atan2(ddx, ddz) - this.yaw)); return dd < r && a < 1.0 && Math.abs(P.y - this.y) < 1.6; };
    switch (this.state) {
      case 'bite': {
        const wind = g ? (this.p2 ? 0.42 : 0.48) : 0.22, strike = g ? 0.18 : 0.14, end = g ? (this.p2 ? 0.88 : 0.98) : 0.6;
        this.atkMove = true;
        if (t < wind) { if (t < wind * 0.35) this.yaw = dampA(this.yaw, this.atkYaw, g ? 6 : 12, dt); this.raiseK = damp(this.raiseK, 1, 10, dt); this.lunge = damp(this.lunge, -0.15, 10, dt); this.vx = damp(this.vx, 0, 8, dt); this.vz = damp(this.vz, 0, 8, dt); }
        else if (t < wind + strike) { this.lunge = damp(this.lunge, 0.35, 25, dt); const s = g ? 5.8 : this.silkWood ? 5.2 : 4.5; this.vx = fx * s; this.vz = fz * s; this.atkMove = true;
          if (!this.hitDone && t > wind + strike * 0.5) { this.hitDone = true; if (reach(this.rad + (g ? 1.85 : this.silkWood ? 0.95 : 0.75))) { const dmg = g ? (this.p2 ? 42 : 38) : this.silkWood ? 26 : 7; const r = hurtPlayer(dmg, this.pos, { bleed: g ? 0.35 : this.silkWood ? 0.25 : 0, infect: g ? 0.14 : this.silkWood ? 0.08 : 0, heavy: g && this.combo >= 1 }); if (r === 'hit') sfx.flesh(); } }
        } else { this.raiseK = damp(this.raiseK, 0, 6, dt); this.lunge = damp(this.lunge, 0, 6, dt); this.vx = damp(this.vx, 0, 6, dt); this.vz = damp(this.vz, 0, 6, dt); this.atkMove = true; }
        if (t > end) {
          const maxCombo = this.p2 ? 2 : 1;
          if (g && (this.combo || 0) < maxCombo && d < 5.0 && Math.random() < (this.p2 ? 0.72 : 0.6)) { this.combo = (this.combo || 0) + 1; this.attack('bite'); return; }
          this.combo = 0; this.state = g ? 'chase' : 'back'; this.stT = 0; this.stDur = 0.5 + Math.random() * 0.5; this.cd = g ? (this.p2 ? 0.55 + Math.random() * 0.55 : 0.75 + Math.random() * 0.65) : this.silkWood ? 0.65 + Math.random() * 0.8 : 0.9 + Math.random() * 1.4;
        }
        break;
      }
      case 'stomp': { // both front legs reared and brought down
        this.vx = damp(this.vx, 0, 8, dt); this.vz = damp(this.vz, 0, 8, dt); this.atkMove = true;
        if (t < 0.72) { this.raiseK = damp(this.raiseK, 1.6, 6, dt); this.rearK = damp(this.rearK, 0.7, 5, dt); if (t < 0.25) this.yaw = dampA(this.yaw, this.atkYaw, 5, dt); }
        else { this.raiseK = damp(this.raiseK, -0.2, 22, dt); this.rearK = damp(this.rearK, 0, 12, dt); }
        if (!this.hitDone && t > 0.84) {
          this.hitDone = true; const px = this.pos.x + fx * 1.8 * sc, pz = this.pos.z + fz * 1.8 * sc; dust(px, this.y, pz, 12, 1.5); G.shock?.(px, this.y, pz); CAM.shake = Math.max(CAM.shake, 0.34); sfx.slam();
          if (flat(P.pos.x, P.pos.z, px, pz) < 3.2 && Math.abs(P.y - this.y) < 2.2) hurtPlayer(this.p2 ? 50 : 46, this.pos, { heavy: true, bleed: 0.28 });
        }
        if (t > 1.5) { this.state = 'chase'; this.stT = 0; this.cd = this.p2 ? 0.65 + Math.random() * 0.6 : 0.85 + Math.random() * 0.8; }
        break;
      }
      case 'pounce': case 'leap': {
        const crouch = g ? 0.52 : 0.25;
        this.atkMove = true;
        if (t < crouch) {
          if (t < crouch * 0.25) { this.atkYaw = toP; this.aimPos = { x: P.pos.x, y: P.y, z: P.pos.z }; }
          if (t < crouch * 0.35) this.yaw = dampA(this.yaw, this.atkYaw, g ? 7 : 12, dt);
          this.bodyDy = damp(this.bodyDy, -0.3, 10, dt); this.vx = damp(this.vx, 0, 10, dt); this.vz = damp(this.vz, 0, 10, dt); this.raiseK = damp(this.raiseK, 0.6, 8, dt);
        }
        else if (!this.air && !this.launched) {
          // ballistic leap aimed at the spot committed at the start of the crouch
          this.launched = true; this.air = true; const fl = g ? 0.58 : 0.42, tg = this.aimPos || { x: P.pos.x, y: P.y, z: P.pos.z };
          const lx = tg.x - this.pos.x, lz = tg.z - this.pos.z, ld = Math.hypot(lx, lz) || 1;
          const dist = Math.max(0, ld - this.rad * 0.6);
          this.vx = lx / ld * dist / fl; this.vz = lz / ld * dist / fl; this.vy = 9.8 * fl / 2 + (tg.y - this.y) / fl; this.yaw = Math.atan2(lx, lz); sfx.whoosh(1);
        }
        if (this.landed) {
          this.landed = false; this.launched = false;
          if (!this.hitDone) { this.hitDone = true; if (flat(P.pos.x, P.pos.z, this.pos.x, this.pos.z) < this.rad + (g ? 1.9 : this.silkWood ? 1.0 : 0.8) && Math.abs(P.y - this.y) < 2.2) hurtPlayer(g ? (this.p2 ? 56 : 52) : this.silkWood ? 28 : 8, this.pos, { heavy: g || this.silkWood, bleed: g ? 0.35 : this.silkWood ? 0.2 : 0 }); if (g) { dust(this.pos.x, this.y, this.pos.z, 12, 2.2); G.shock?.(this.pos.x, this.y, this.pos.z); CAM.shake = Math.max(CAM.shake, 0.36); sfx.slam(); } }
          this.state = g ? 'recover' : 'back'; this.stT = 0; this.stDur = this.p2 ? 0.45 : 0.6; this.cd = g ? (this.p2 ? 0.85 : 1.05) : 1.25;
        } else if (t > (g ? 2.4 : 1.6)) {
          // safety timeout so pounce/leap can never hang if terrain or lag interrupts landing
          this.air = false; this.ay = 0; this.vy = 0; this.launched = false; this.landed = false;
          this.state = 'chase'; this.stT = 0; this.cd = 0.7;
        }
        if (this.air) this.atkMove = true;
        break;
      }
      case 'recover': { this.raiseK = damp(this.raiseK, 0, 5, dt); this.vx = damp(this.vx, 0, 6, dt); this.vz = damp(this.vz, 0, 6, dt); this.atkMove = true; if (t > (this.p2 ? 0.78 : 0.95)) { this.state = 'chase'; this.stT = 0; } break; }
      case 'spit': {
        this.vx = damp(this.vx, 0, 8, dt); this.vz = damp(this.vz, 0, 8, dt); this.atkMove = true;
        if (t < 0.25) { this.atkYaw = toP; this.aimPos = { x: P.pos.x, y: P.y, z: P.pos.z }; }
        if (t < 0.35) this.yaw = dampA(this.yaw, this.atkYaw, 6, dt);
        this.rearK = damp(this.rearK, t < 0.85 ? 1 : 0, 6, dt); this.raiseK = damp(this.raiseK, t < 0.85 ? 0.8 : 0, 6, dt);
        if (!this.hitDone && t > 0.65) {
          this.hitDone = true;
          if (this.p2) { spitWeb(this, -0.24); spitWeb(this, 0); spitWeb(this, 0.24); }
          else spitWeb(this, 0);
        }
        if (t > 1.2) { this.state = 'chase'; this.stT = 0; this.cd = this.p2 ? 0.85 + Math.random() * 0.9 : 1.05 + Math.random() * 1.1; }
        break;
      }
    }
  }

  // ---------------- body ----------------
  update(dt) {
    const dPl = flat(this.pos.x, this.pos.z, P.pos.x, P.pos.z), far = dPl > (this.giant ? 140 : 95);
    this.rig.mesh.visible = !far;
    this.think(dt);
    if (this.dead) { this.stT += dt; this.curl = Math.min(1, this.curl + dt * 2.2); this.vx = this.vz = 0; }
    // move
    if (this.air) {
      const ox = this.pos.x, oz = this.pos.z;
      const colRad = this.giant ? 1.0 : 0.3 * this.scale / 0.3, colH = this.giant ? 2.0 : 0.8;
      this.vy -= 9.8 * dt; this.pos.x += this.vx * dt; this.pos.z += this.vz * dt; this.ay += this.vy * dt;
      _sref.x = ox; _sref.z = oz;
      moveCircle(this.pos, colRad, this.y + Math.max(0, this.ay), colH, _sref);
      if (this.inCave && S.cave) {
        if (S.cave.sdf(this.pos.x, this.y + Math.max(0.5, this.ay + 0.6), this.pos.z) > -0.25) {
          this.pos.x = ox; this.pos.z = oz; this.vx *= -0.2; this.vz *= -0.2;
        }
        if (this.ay > 0 && S.cave.sdf(this.pos.x, this.y + this.ay + colH * 0.7, this.pos.z) > -0.15) {
          this.ay = Math.max(0, this.ay - Math.max(0, this.vy * dt));
          if (this.vy > 0) this.vy = 0;
        }
      }
      this.tuck = damp(this.tuck, 1, 10, dt);
      const gy = spiderFloor(this, this.pos.x, this.pos.z, this.y);
      if (this.y + this.ay <= gy && this.vy <= 0) {
        this.air = false; this.ay = 0; this.vy = 0; this.y = gy;
        if (this.state === 'pounce' || this.state === 'leap') this.landed = true;
        this.vx *= 0.2; this.vz *= 0.2; this.placeFeetSoft();
      }
    } else {
      this.tuck = damp(this.tuck, 0, 8, dt);
      if (Math.abs(this.vx) + Math.abs(this.vz) > 0.01) {
        const ox = this.pos.x, oz = this.pos.z;
        step(this, this.vx, this.vz, dt, this.giant ? 1.0 : 0.3 * this.scale / 0.3, this.giant ? 2 : 0.8);
        if (this.inCave && S.cave && S.cave.sdf(this.pos.x, this.y + 0.8, this.pos.z) > -0.2) { this.pos.x = ox; this.pos.z = oz; }
      }
      this.y = damp(this.y, spiderFloor(this, this.pos.x, this.pos.z, this.y), 14, dt);
    }
    this.pos.y = this.y;
    if (far) return;
    this.animate(dt);
  }
  placeFeetSoft() { for (const l of this.legs) { l.stepping = true; l.t = 0; l.from.copy(l.cur); } }
  animate(dt) {
    const m = this.rig.mesh, b = this.rig.b, sc = this.scale;
    const spd = Math.hypot(this.vx, this.vz);
    m.position.set(this.pos.x, this.y + this.ay, this.pos.z); m.rotation.set(0, this.yaw, 0);
    // body: height from the planted feet, pitch and roll from the ground under them
    let fy = 0, by = 0, ly = 0, ry = 0, all = 0;
    for (const l of this.legs) { all += l.cur.y; if (l.L.idx < 2) fy += l.cur.y; else by += l.cur.y; if (l.L.side > 0) ly += l.cur.y; else ry += l.cur.y; }
    all /= 8; fy /= 4; by /= 4; ly /= 4; ry /= 4;
    const base = this.air ? 0 : (all - (this.y + this.ay)) / sc;
    this.phase += dt * (2 + spd / sc * 1.8);
    const bob = this.air ? 0 : Math.sin(this.phase * 2) * 0.025 * Math.min(1, spd / sc / 3);
    const dead = this.curl;
    b.body.position.set(0, BODY.y + base * 0.85 + bob + this.bodyDy + this.rearK * 0.35 - dead * 0.36, BODY.z + this.lunge);
    this.pitch = damp(this.pitch, this.air ? 0 : -Math.atan2(fy - by, 1.6 * sc) - this.rearK * 0.55, 8, dt);
    this.roll = damp(this.roll, this.air ? 0 : Math.atan2(ly - ry, 1.9 * sc), 8, dt);
    b.body.rotation.set(this.pitch, 0, this.roll + dead * 0.15);
    b.abd.rotation.set(0.12 * this.rearK - 0.1 * dead + Math.sin(this.phase * 0.7) * 0.03, Math.sin(this.phase) * 0.06 * Math.min(1, spd), 0);
    this.bodyDy = damp(this.bodyDy, 0, 3, dt);
    m.updateMatrixWorld(true);
    // feet
    const mw = m.matrixWorld, lead = this.giant ? 0.32 : 0.12;
    const thr = (this.giant ? 0.55 : 0.5) * sc, stepDur = clamp((this.giant ? 0.32 : 0.16) / (1 + spd / (6 * sc)), 0.07, 0.32);
    const busy = [false, false]; for (const l of this.legs) if (l.stepping) busy[l.L.group] = true;
    for (const l of this.legs) {
      _w.copy(l.L.foot).applyMatrix4(mw); _w.x += this.vx * lead; _w.z += this.vz * lead; _w.y = spiderFloor(this, _w.x, _w.z, this.y);
      if (this.air || dead > 0) { l.cur.copy(_w); continue; }
      if (!l.stepping) {
        const dd = l.plant.distanceTo(_w);
        if (dd > thr * 4) { l.plant.copy(_w); l.cur.copy(_w); }
        else if (dd > thr && !busy[1 - l.L.group]) { l.stepping = true; l.t = 0; l.from.copy(l.plant); busy[l.L.group] = true; }
      }
      if (l.stepping) {
        l.t += dt / stepDur; const k = Math.min(l.t, 1), e = k * k * (3 - 2 * k);
        l.cur.lerpVectors(l.from, _w, e); l.cur.y += Math.sin(Math.PI * k) * (this.giant ? 0.45 : 0.4) * sc;
        if (l.t >= 1) { l.stepping = false; l.plant.copy(_w); l.cur.copy(_w); if (this.giant && spd > 0.5 && Math.random() < 0.3) sfx.step && sfx.step('grass', 0.4); }
      } else l.cur.copy(l.plant);
    }
    // IK in the body's frame
    _inv.copy(b.body.matrixWorld).invert();
    for (const l of this.legs) {
      const L = l.L;
      _l.copy(l.cur).applyMatrix4(_inv);
      // special poses: front pair raised in threat, legs tucked in a leap, curled in death
      let k = 0;
      if (L.idx === 0 && this.raiseK > 0.01) { k = Math.min(1, Math.abs(this.raiseK)); _s.set(L.h.x + L.out.x * 0.5, L.h.y + 1.1 * this.raiseK, L.h.z + 1.0); }
      if (L.idx === 1 && this.raiseK > 1.01) { k = this.raiseK - 1; _s.set(L.h.x + L.out.x * 0.9, L.h.y + 0.6, L.h.z + 0.7); }
      if (this.tuck > 0.01) { const t = this.tuck; _s.set(L.h.x + L.out.x * 1.1, L.h.y - 0.55, L.h.z + L.out.z * 1.1); k = Math.max(k, t); }
      if (dead > 0) { _s.set(L.h.x * 1.2 + L.out.x * 0.35, L.h.y - 0.35, L.h.z * 0.6 + L.out.z * 0.35); k = dead; }
      if (k > 0) _l.lerp(_s, k);
      _pole.set(L.out.x * 0.25, 1, L.out.z * 0.25);
      ik2(b[L.name + 'a'], b[L.name + 'b'], L.h, L.d1, L.d2, L.L1, L.L2, _l, _pole);
    }
  }
  dispose() { this.rig.dispose(); }
}

// ---------------- web spit ----------------
const shots = [];
let blobGeo = null;
function spitWeb(s, angOff = 0) {
  if (!blobGeo) blobGeo = addWhite(new THREE.SphereGeometry(0.24, 6, 4));
  const m = new THREE.Mesh(blobGeo, MAT_WEB()); scene.add(m);
  const b = s.rig.b.body; b.getWorldPosition(_w); const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
  const o = new THREE.Vector3(_w.x + fx * 0.9, _w.y - 0.1, _w.z + fz * 0.9);
  const tg = s.aimPos || { x: P.pos.x, y: P.y, z: P.pos.z };
  const dx0 = tg.x - o.x, dz0 = tg.z - o.z, dd = Math.max(2, Math.hypot(dx0, dz0));
  const ang = Math.atan2(dx0, dz0) + angOff;
  const tx = o.x + Math.sin(ang) * dd, tz = o.z + Math.cos(ang) * dd, ty = tg.y + 0.9;
  const tt = dd / 19;
  const v = new THREE.Vector3((tx - o.x) / tt, (ty - o.y) / tt + 4.9 * tt, (tz - o.z) / tt);
  shots.push({ m, p: o, v, t: 0, dmg: s.giant ? 16 : s.spitter ? 14 : 6, src: { x: s.pos.x, z: s.pos.z } });
  if (angOff === 0) sfx.whoosh(1.2);
}
let _mw = null;
function MAT_WEB() { if (!_mw) { _mw = psx(TEX.white, { emis: 0.35 }); } return _mw; }
const patches = [];
function updateShots(dt) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i]; s.t += dt;
    const ax = s.p.x, ay = s.p.y, az = s.p.z;
    s.v.y -= 9.8 * dt; s.p.addScaledVector(s.v, dt); s.m.position.copy(s.p); s.m.scale.setScalar(1 + Math.sin(s.t * 30) * 0.15);
    if (Math.random() < 0.6) FX.bits.emit(s.p.x, s.p.y, s.p.z, 0, -0.2, 0, 0.4, 0.06, 0.03, [0.9, 0.9, 0.85], null, 0.8).fl = -999;
    const inC = inCaveAt(ax, az, ay - 0.6);
    let wf = rayCast(ax, ay, az, s.p.x, s.p.y, s.p.z);
    if (LIVE_CAVES.length && (inC || ay < terrainH(ax, az) - 0.5)) {
      const cf = caveRay(ax, ay, az, s.p.x, s.p.y, s.p.z, 0.05);
      if (cf < wf) wf = cf;
    }
    let done = false;
    if (!P.dead) {
      const segD = Math.hypot(s.p.x - ax, s.p.y - ay, s.p.z - az);
      const steps = Math.max(1, Math.ceil(segD / 0.2));
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        if (u > wf) break;
        const px = lerp(ax, s.p.x, u), py = lerp(ay, s.p.y, u), pz = lerp(az, s.p.z, u);
        const dx = P.pos.x - px, dz = P.pos.z - pz, dy = P.y + 0.9 - py;
        if (dx * dx + dz * dz + dy * dy < 0.85 * 0.85) {
          s.p.set(px, py, pz);
          const r = hurtPlayer(s.dmg || 4, s.src, { bleed: 0, infect: (s.dmg || 4) >= 12 ? 0.12 : 0 });
          if (r === 'hit' || r === 'break') { webPlayer(3.2); msg('Webbed! Roll to tear free', '#d8d8c8'); }
          done = true;
          break;
        }
      }
    }
    if (!done) {
      if (wf < 1) {
        s.p.set(lerp(ax, s.p.x, wf), lerp(ay, s.p.y, wf), lerp(az, s.p.z, wf));
        done = true;
      } else {
        const gy = groundH(s.p.x, s.p.z, s.p.y);
        const groundHit = s.p.y < gy && (gy - s.p.y < 3.5 || (!inC && ay >= gy - 0.5));
        const rockFallback = !groundHit && s.p.y < gy && gy - s.p.y >= 3.5;
        if (groundHit || rockFallback || s.t > 2.5) {
          if (groundHit) addPatch(s.p.x, s.p.z, gy);
          else if (rockFallback) s.p.set(ax, ay, az);
          done = true;
        }
      }
    }
    if (done) { splash(s.p.x, s.p.y, s.p.z, 8, [0.9, 0.9, 0.86], 2.5, 0.05, 0.6); scene.remove(s.m); shots.splice(i, 1); }
  }
  // sticky silk on the ground
  for (let i = patches.length - 1; i >= 0; i--) {
    const p = patches[i]; p.t -= dt;
    if (!P.dead && flat(P.pos.x, P.pos.z, p.x, p.z) < 1.0 && Math.abs(P.y - p.y) < 1) webPlayer(1.0);
    if (p.t <= 0) { scene.remove(p.m); patches.splice(i, 1); } else if (p.t < 1) p.m.scale.setScalar(p.t * 2.2);
  }
}
let patchGeo = null;
function addPatch(x, z, refY = null) {
  if (!patchGeo) { patchGeo = addWhite(new THREE.PlaneGeometry(1, 1)); patchGeo.rotateX(-Math.PI / 2); }
  const y = (refY !== null ? refY : groundH(x, z)) + 0.06, m = new THREE.Mesh(patchGeo, WEBMAT); m.position.set(x, y, z); m.rotation.y = Math.random() * 6; m.scale.setScalar(2.2); m.userData.noCast = true; scene.add(m);
  patches.push({ x, z, y, t: 9, m });
}

// ---------------- nests, the lair, Silk Wood shacks/ruins & Spider Cave ----------------
const S = { nests: [], spiders: [], deco: [], conts: [], giant: null, lair: null, cave: null, caveHole: null, shortcut: null, lights: [], cols: [], floors: [], spawns: [], seed: -1 };
export const spiderState = S;
const KINDS = ['wolf', 'wolf', 'black', 'pale'];

export function planSpiders() {
  // forest nests in the deep woods, ruin nests, and The Silk Wood (sub-biome + Spider Cave boss cavern)
  const r = rng((W.seed ^ 0x5b1de4) >>> 0);
  S.nests.length = 0;
  const sites = W.plan?.sites || [];
  const farFromSettle = (x, z, m) => sites.every((s) => ['ruin', 'stones', 'graves'].includes(s.kind) || Math.hypot(s.x - x, s.z - z) > s.r + m);
  for (const s of sites) if (s.kind === 'ruin') S.nests.push({ x: s.x + (r() - 0.5) * s.r, z: s.z + (r() - 0.5) * s.r, kind: 'ruin', n: 4 + Math.floor(r() * 3), alive: [], next: 0, killed: 0, sp: 0 });
  // the Silk Wood heart: elevated dry woodland hillside far from settlements so the entire Spider Cave stays well above WATER
  const searchLair = (span, minElev, samples) => {
    let found = null, bestScore = -1e9;
    for (let i = 0; i < samples; i++) {
      const x = (W.home?.[0] || 0) + (r() * 2 - 1) * span, z = (W.home?.[1] || 0) + (r() * 2 - 1) * span;
      if (isWater(x, z)) continue;
      const h = rawH(x, z); if (h < minElev) continue;
      let pen = 0;
      for (const s of sites) { if (['ruin', 'stones', 'graves'].includes(s.kind)) continue; const m = s.r + 95, dd = Math.hypot(s.x - x, s.z - z); if (dd < m) pen += (m - dd) * 0.025; }
      const rd = roadDist(x, z); if (rd < 34) pen += (34 - rd) * 0.02;
      const gx = (rawH(x + 3, z) - rawH(x - 3, z)) / 6, gz = (rawH(x, z + 3) - rawH(x, z - 3)) / 6, sl = Math.hypot(gx, gz);
      const upYaw = sl > 0.06 ? Math.atan2(gx, gz) : r() * 6.283;
      // Test 8 compass angles around uphill gradient to find a dry ridge path (65m deep into the hill, never dipping toward water!)
      let bestYaw = upYaw, bestMinH = -1e9, bestEndH = -1e9;
      for (let k = 0; k < 8; k++) {
        const yw = upYaw + (k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.52);
        const sx = Math.sin(yw), sz = Math.cos(yw), px = -sz, pz = sx;
        let minH = h, wet = false;
        for (const [df, dp] of [[10, 0], [22, 0], [34, 0], [46, 0], [58, 0], [54, -12], [54, 12], [66, 0]]) {
          const tx = x + sx * df + px * dp, tz = z + sz * df + pz * dp;
          if (isWater(tx, tz)) { wet = true; break; }
          const th = rawH(tx, tz);
          if (th < minH) minH = th;
        }
        if (wet) continue;
        const endH = rawH(x + sx * 54, z + sz * 54);
        if (minH > bestMinH || (Math.abs(minH - bestMinH) < 0.5 && endH > bestEndH)) { bestMinH = minH; bestEndH = endH; bestYaw = yw; }
      }
      if (bestMinH < minElev) continue;
      const f = forestAt(x, z), tn = treesNear(x, z, 14).length;
      const elevBonus = clamp((bestMinH - 12) / 14, -1.5, 1.4) * 1.4 + (bestEndH >= h + 1.5 ? 0.55 : 0);
      const slopeBonus = clamp(sl, 0, 0.45) * 1.2 - Math.max(0, sl - 0.55) * 1.2;
      const sc = f * 1.2 + Math.min(tn, 25) * 0.04 + elevBonus + slopeBonus - pen;
      if (sc > bestScore) { bestScore = sc; found = { x, z, caveYaw: bestYaw }; }
    }
    return found;
  };
  let best = searchLair(420, 10, 1200) || searchLair(720, 5.5, 1200) || searchLair(900, 3.0, 900);
  if (!best) {
    // Guaranteed fallback so even an ultra-flat world always gets a dry Silk Wood
    let bh = -1e9;
    for (let i = 0; i < 600; i++) {
      const x = (W.home?.[0] || 0) + (r() * 2 - 1) * 700, z = (W.home?.[1] || 0) + (r() * 2 - 1) * 700;
      if (isWater(x, z)) continue;
      const h = rawH(x, z);
      if (h > bh) { bh = h; best = { x, z, caveYaw: r() * 6.283 }; }
    }
  }
  S.lair = best;
  let tries = 0;
  while (S.nests.filter((n) => n.kind === 'forest').length < 9 && tries++ < 900) {
    const x = (W.home?.[0] || 0) + (r() * 2 - 1) * 420, z = (W.home?.[1] || 0) + (r() * 2 - 1) * 420;
    if (isWater(x, z) || forestAt(x, z) < 0.56 || roadDist(x, z) < 14 || !farFromSettle(x, z, 45)) continue;
    if (S.nests.some((n) => Math.hypot(n.x - x, n.z - z) < 70) || (best && Math.hypot(best.x - x, best.z - z) < 88)) continue;
    S.nests.push({ x, z, kind: 'forest', n: 3 + Math.floor(r() * 4), alive: [], next: 0, killed: 0, sp: 0 });
  }
  if (best) {
    // Heart nest guarding the Spider Cave entrance
    S.nests.push({ x: best.x, z: best.z, kind: 'lair', n: 4, alive: [], next: 0, killed: 0, sp: 0 });
    // 3 outer Silk Wood nests patrolling the dilapidated shacks & ruins perimeter
    for (let k = 0; k < 3; k++) {
      const a = best.caveYaw + Math.PI + (k - 1) * 1.65 + (r() - 0.5) * 0.45;
      const dist = 28 + r() * 18;
      const nx = best.x + Math.sin(a) * dist, nz = best.z + Math.cos(a) * dist;
      if (!isWater(nx, nz)) S.nests.push({ x: nx, z: nz, kind: 'silkwood', n: 4, alive: [], next: 0, killed: 0, sp: 0 });
    }
  }
}

function markOcc(x0, z0, x1, z1) {
  if (!S.occOwner) S.occOwner = {};
  const prev = { B, R, CY, own: OWN, style: STYLE, group: OWNG };
  useCtx({ B, R, CY, own: S.occOwner, style: STYLE, group: OWNG });
  occMark(x0, z0, x1, z1);
  useCtx(prev);
}

function cleanupLairAssets() {
  for (const m of S.deco) {
    scene.remove(m);
    m.traverse((o) => { if (o.isMesh && !o.userData.sharedGeo) o.geometry?.dispose?.(); });
  }
  S.deco.length = 0;
  if (S.conts.length) {
    const ids = new Set(S.conts.map((c) => c.id).filter(Boolean));
    const conts = new Set(S.conts.map((c) => c.cont));
    G.corpses = G.corpses.filter((k) => !conts.has(k.cont) && (!k.id || !ids.has(k.id)));
    S.conts.length = 0;
  }
  if (S.occOwner) { dropOwner(S.occOwner); S.occOwner = null; }
  if (S.caveHole) { removeTerrainHole(S.caveHole); S.caveHole = null; }
  if (S.cave) {
    const i = LIVE_CAVES.indexOf(S.cave); if (i >= 0) LIVE_CAVES.splice(i, 1);
    const b = S.cave.bounds; if (b) terrainEvents.changed?.(b.x0 - 4, b.z0 - 4, b.x1 + 4, b.z1 + 4);
    S.cave.dispose(); S.cave = null;
  }
  for (const l of S.lights) { const i = G.lights.indexOf(l); if (i >= 0) G.lights.splice(i, 1); }
  S.lights.length = 0;
  for (const c of S.cols) removeCol(c);
  S.cols.length = 0;
  for (const f of S.floors) removeFloor(f);
  S.floors.length = 0;
  for (const sp of S.spawns) { const i = W.spawns.indexOf(sp); if (i >= 0) W.spawns.splice(i, 1); }
  S.spawns.length = 0;
  if (S.shortcut) { S.shortcut.dispose(); S.shortcut = null; }
}

// Physical 3D iron-bound loot chest placed in shacks, ruins & Spider Cave larder
function addSilkChest(dec, x, y, z, ry, name, seed, bonusGear = false, id = null) {
  const pr = prims();
  const c = Math.cos(ry), s = Math.sin(ry);
  const put = (geo, lx, ly, lz, sx, sy, sz, col, tile) => {
    dec.add(geo, x + lx * c + lz * s, y + ly, z - lx * s + lz * c, 0, ry, 0, sx, sy, sz, col, tile);
  };
  put(pr.box, 0, 0.24, 0, 0.96, 0.48, 0.56, [0.34, 0.24, 0.16], 29);
  put(pr.box, 0, 0.50, 0, 1.0, 0.12, 0.60, [0.28, 0.20, 0.14], 29);
  for (const sx of [-0.36, 0.36]) put(pr.box, sx, 0.28, 0, 0.08, 0.56, 0.62, [0.26, 0.27, 0.30], 20);
  put(pr.box, 0, 0.42, 0.31, 0.14, 0.16, 0.06, [0.76, 0.62, 0.28], 20);
  const spec = bonusGear
    ? [{ table: 'silkwood', n: 4 }, { t: 'poultice', q: 2 }, { t: 'oil', q: 2 }]
    : [{ table: 'silkwood', n: 2 }, { table: 'silkwood', n: 1, p: 0.7 }, { t: 'herbs', q: 2, p: 0.6 }];
  const cont = lootCont(spec, seed >>> 0, 6, 5);
  S.conts.push({ x, y, z, cont, name, id });
}

// Egg-sac cluster (luminous pale-olive pulsing silk pods)
function eggCluster(dec, x, y, z, r, n = 4) {
  const pr = prims();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + r() * 0.8, rr = i === 0 ? 0 : 0.28 + r() * 0.42;
    const sc = 0.28 + r() * 0.22;
    dec.add(pr.sph, x + Math.cos(a) * rr, y + sc * 0.62, z + Math.sin(a) * rr, 0, r() * 6.28, (r() - 0.5) * 0.2, sc * 0.85, sc * 1.25, sc * 0.85, [0.84, 0.88, 0.74], 30, 1, 0.25);
  }
}

// Dilapidated woodcutter/trapper shack draped in spider-silk with an open walkable doorway & Silk Wood chest inside
function buildDilapidatedShack(dec, grp, x, z, ry, r, seed, idx = 0) {
  const pr = prims();
  const cs = Math.cos(ry), sn = Math.sin(ry);
  const W2 = 2.5, D2 = 2.1, H = 2.65;
  let y = -1e9, lo = 1e9;
  for (const [lx, lz] of [[0, 0], [-W2, -D2], [W2, -D2], [W2, D2], [-W2, D2]]) {
    const th = groundH(x + lx * cs + lz * sn, z - lx * sn + lz * cs);
    if (th > y) y = th;
    if (th < lo) lo = th;
  }
  const pt = (lx, ly, lz) => [x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs];
  const box = (lx, ly, lz, sx, sy, sz, col, tile, rx = 0, rz = 0, colW = false) => {
    const p = pt(lx, ly, lz);
    dec.add(pr.box, p[0], p[1], p[2], rx, ry, rz, sx, sy, sz, col, tile);
    if (colW) S.cols.push(addCol(p[0], p[2], sx * 0.5, sz * 0.5, ry, y - 1, y + sy + 1));
  };
  const timber = [0.36, 0.28, 0.20], plank = [0.44, 0.36, 0.28], darkRoof = [0.28, 0.24, 0.20];
  // Solid mossy stone/timber foundation skirt buried below lowest corner so shacks never float on Silk Wood slopes
  const fH = Math.max(0.8, (y + 0.04) - (lo - 0.8));
  box(0, 0.04 - fH * 0.5, 0, W2 * 2 + 0.28, fH, D2 * 2 + 0.28, [0.32, 0.31, 0.28], 1);
  // Weathered timber floor slab & walkway floor
  box(0, 0.05, 0, W2 * 2 + 0.2, 0.14, D2 * 2 + 0.2, [0.38, 0.32, 0.25], 6);
  S.floors.push(addFloor(x, z, W2, D2, ry, y + 0.12));
  // 4 corner posts
  for (const sx of [-W2, W2]) for (const sz of [-D2, D2]) box(sx, H * 0.5, sz, 0.24, H + 0.4, 0.24, timber, 5, 0, 0, true);
  // Back wall, left wall, right wall (partially crumbled/gapped for dilapidated silhouette!)
  box(0, H * 0.48, -D2, W2 * 2, H * 0.96, 0.22, plank, 6, 0, 0, true);
  box(-W2, H * 0.46, 0, 0.22, H * 0.92, D2 * 2, plank, 6, 0, 0, true);
  box(W2, H * 0.38, -0.35, 0.22, H * 0.76, D2 * 1.4, plank, 6, 0, 0, true);
  // Front wall with wide 1.8m open doorway (clean side jambs, zero doorway obstruction!)
  box(-1.7, H * 0.48, D2, 1.6, H * 0.96, 0.22, plank, 6, 0, 0, true);
  box(1.7, H * 0.48, D2, 1.6, H * 0.96, 0.22, plank, 6, 0, 0, true);
  box(0, H - 0.18, D2, 2.0, 0.34, 0.24, timber, 5);
  // Broken sagging pitched roof planks + crooked collapsed ridge beam
  box(-1.15, H + 0.48, -0.2, 2.7, 0.14, D2 * 2.1, darkRoof, 6, 0, 0.34);
  box(1.25, H + 0.36, 0.45, 2.2, 0.14, D2 * 1.35, darkRoof, 6, 0.08, -0.42);
  box(0, H + 0.86, 0, 0.22, 0.22, D2 * 2.3, timber, 5, 0.06, 0.05);
  // Hanging cobweb curtains across eaves, broken roof gap, and doorway upper corners
  const c1 = pt(-0.9, H - 0.1, D2 + 0.05), c2 = pt(0.85, H - 0.85, D2 + 0.05);
  orbWeb(grp, c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]);
  const r1 = pt(-W2, H + 0.1, -D2), r2 = pt(W2, H - 0.3, D2);
  orbWeb(grp, r1[0], r1[1], r1[2], r2[0], r2[1], r2[2], SHEETMAT);
  const w1 = pt(W2 + 0.1, H * 0.8, 0.8), w2 = pt(W2 + 2.2, 0.05, 1.8);
  orbWeb(grp, w1[0], w1[1], w1[2], w2[0], w2[1], w2[2], SHEETMAT);
  // Loot chest tucked against the back wall + egg sacs & bone scraps
  const ch = pt(-0.6, 0.12, -D2 + 0.65);
  addSilkChest(dec, ch[0], ch[1], ch[2], ry, 'Abandoned Trapper Chest', seed, false, 'silk:shack:' + idx);
  const eg = pt(1.5, 0.12, -D2 + 0.7);
  eggCluster(dec, eg[0], eg[1], eg[2], r, 4);
  // Eerie faint pale-green/amber porch lantern light so shacks beckon through the dark Silk Wood
  const lt = pt(0, H - 0.4, D2 + 0.35);
  S.lights.push(addLight(lt[0], lt[1], lt[2], 0x9ed872, 11, 0.55, true));
  // Guarding Silk Wood undead spawn outside the shack
  const sp = pt(0.5, 0, D2 + 2.8);
  const spObj = { x: sp[0], z: sp[2], y: groundH(sp[0], sp[2]), zone: 'silkwood', next: 0, indoor: false };
  W.spawns.push(spObj); S.spawns.push(spObj);
  markOcc(x - 4.2, z - 4.2, x + 4.2, z + 4.2);
  clearMark(x, z, 5.5);
}

// Overgrown crumbling stone archway ruin draped in webs with a mossy relic coffer
function buildSilkRuin(dec, grp, x, z, ry, r, seed, idx = 0) {
  const pr = prims();
  const cs = Math.cos(ry), sn = Math.sin(ry);
  let y = -1e9, lo = 1e9;
  for (const [lx, lz] of [[0, 0], [-2.7, -2.4], [2.7, -2.4], [2.7, 2.4], [-2.7, 2.4]]) {
    const th = groundH(x + lx * cs + lz * sn, z - lx * sn + lz * cs);
    if (th > y) y = th;
    if (th < lo) lo = th;
  }
  const pt = (lx, ly, lz) => [x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs];
  const box = (lx, ly, lz, sx, sy, sz, col, tile, rx = 0, rz = 0, colW = false) => {
    const p = pt(lx, ly, lz);
    dec.add(pr.box, p[0], p[1], p[2], rx, ry, rz, sx, sy, sz, col, tile);
    if (colW) S.cols.push(addCol(p[0], p[2], sx * 0.5, sz * 0.5, ry, y - 1, y + sy + 1));
  };
  const st = [0.50, 0.54, 0.48], dk = [0.42, 0.45, 0.40];
  // Solid stone foundation skirt buried below lowest corner so ruins never float on slopes
  const fH = Math.max(0.8, (y + 0.02) - (lo - 0.8));
  box(0, 0.02 - fH * 0.5, 0, 5.6, fH, 5.0, dk, 21);
  // Mossy flagstone plinth
  box(0, 0.08, 0, 5.4, 0.22, 4.8, dk, 21);
  S.floors.push(addFloor(x, z, 2.7, 2.4, ry, y + 0.18));
  // 4 broken stone pillars + lintel arch spanning back two pillars
  const ph = [3.6, 3.5, 2.2, 2.7];
  const pp = [[-2.1, -1.8], [2.1, -1.8], [-2.1, 1.8], [2.1, 1.8]];
  for (let i = 0; i < 4; i++) box(pp[i][0], ph[i] * 0.5, pp[i][1], 0.65, ph[i], 0.65, st, 21, 0, 0, true);
  box(0, 3.65, -1.8, 5.0, 0.45, 0.7, st, 21);
  // Broken flanking half-walls
  box(-2.1, 0.85, 0, 0.5, 1.7, 3.0, dk, 21, 0, 0, true);
  box(2.1, 0.55, -0.5, 0.5, 1.1, 2.0, dk, 21, 0, 0, true);
  // Fallen stone blocks
  box(1.4, 0.28, 1.2, 0.9, 0.42, 0.65, st, 21, 0.15, 0.22);
  // Sheet webs slung between the crumbling pillars
  const a1 = pt(-2.0, 3.2, -1.8), a2 = pt(2.0, 2.1, 1.8);
  orbWeb(grp, a1[0], a1[1], a1[2], a2[0], a2[1], a2[2], SHEETMAT);
  const b1 = pt(-2.0, 2.0, 1.8), b2 = pt(2.0, 3.1, -1.8);
  orbWeb(grp, b1[0], b1[1], b1[2], b2[0], b2[1], b2[2]);
  // Central mossy stone coffer with Silk Wood loot + egg sacs
  const ch = pt(0, 0.18, -0.4);
  addSilkChest(dec, ch[0], ch[1], ch[2], ry, 'Web-Choked Ruin Coffer', seed, false, 'silk:ruin:' + idx);
  const eg = pt(-1.2, 0.18, -1.0);
  eggCluster(dec, eg[0], eg[1], eg[2], r, 4);
  const sp = pt(0, 0, 3.0);
  const spObj = { x: sp[0], z: sp[2], y: groundH(sp[0], sp[2]), zone: 'silkwood', next: 0, indoor: false };
  W.spawns.push(spObj); S.spawns.push(spObj);
  markOcc(x - 3.8, z - 3.8, x + 3.8, z + 3.8);
  clearMark(x, z, 5.0);
}

export function dressSpiders() {
  cleanupLairAssets();
  const pr = prims(), r = rng((W.seed ^ 0x77e3b) >>> 0);
  const grp = new THREE.Group(); scene.add(grp); S.deco.push(grp);
  const dec = new Deco();
  const webAround = (x, z, rad, nOrb, nSheet, high) => {
    const trees = treesNear(x, z, rad);
    let made = 0;
    for (let i = 0; i < trees.length && made < nOrb; i++) for (let j = i + 1; j < trees.length && made < nOrb; j++) {
      const a = trees[i], b = trees[j], d = Math.hypot(a.x - b.x, a.z - b.z); if (d < 2.2 || d > 8.5 || r() < 0.35) continue;
      const ya = a.y + 1 + r() * (high ? 3.5 : 1.6), yb = b.y + 1 + r() * (high ? 3.5 : 1.6);
      orbWeb(grp, a.x + (b.x - a.x) * 0.06, ya, a.z + (b.z - a.z) * 0.06, b.x + (a.x - b.x) * 0.06, yb, b.z + (a.z - b.z) * 0.06); made++;
    }
    // sheet webs from trunks down to the ground, and tangles where there are no trees
    for (let i = 0; i < nSheet; i++) {
      const t = trees[Math.floor(r() * trees.length)], a = r() * 6.28, L = 2 + r() * 3.5;
      const ax = t ? t.x : x + Math.cos(a) * 2, az = t ? t.z : z + Math.sin(a) * 2, ay = (t ? t.y : groundH(ax, az)) + 1.5 + r() * 2.2;
      const bx = ax + Math.cos(a) * L, bz = az + Math.sin(a) * L, by = groundH(bx, bz) + 0.05;
      orbWeb(grp, ax, ay, az, bx, by, bz, SHEETMAT);
    }
    return trees;
  };
  // small forest/ruin nests: a few webs and a cocoon or two
  for (const n of S.nests) {
    if (n.kind === 'lair' || n.kind === 'silkwood' || n.kind === 'cave') continue;
    webAround(n.x, n.z, 9, n.kind === 'ruin' ? 1 : 2, 3, false);
    for (let i = 0; i < 2; i++) { const a = r() * 6.28, d = 1 + r() * 3, x = n.x + Math.cos(a) * d, z = n.z + Math.sin(a) * d; cocoon(dec, x, groundH(x, z), z, r, false); }
    for (let i = 0; i < 3; i++) { const a = r() * 6.28, d = r() * 4; bone(dec, n.x + Math.cos(a) * d, n.z + Math.sin(a) * d, r); }
  }

  // ================ THE SILK WOOD SUB-BIOME & SPIDER CAVE BOSS CAVERN ================
  if (S.lair) {
    const L = S.lair;
    // 1. Carve The Brood-Mother's Spider Cave right into the heart of the Silk Wood!
    const caveYaw = L.caveYaw ?? 0;
    const cave = new Cave((W.seed ^ 0x5b1d0) >>> 0, L.x, L.z, caveYaw, (x, z) => rawH(x, z), { surfaceAt: surfaceH, spiderLair: true });
    S.cave = cave;
    if (cave.mesh) { scene.add(cave.mesh); }
    if (cave.deco) { scene.add(cave.deco); }
    LIVE_CAVES.push(cave);
    { const b = cave.bounds; terrainEvents.changed?.(b.x0 - 4, b.z0 - 4, b.x1 + 4, b.z1 + 4); }
    const m = cave.mouth, ax = m.b[0] - m.a[0], az = m.b[2] - m.a[2], al = Math.hypot(ax, az) || 1, dx = ax / al, dz = az / al, px = -dz, pz = dx;
    // Cover the entire open descending mouth trench (caps[0..2]) so even on gentle/flat hills the terrain cut never blocks the opening
    const pad = m.r + 6.0;
    let hx0 = Math.min(m.a[0], m.b[0]), hx1 = Math.max(m.a[0], m.b[0]);
    let hz0 = Math.min(m.a[2], m.b[2]), hz1 = Math.max(m.a[2], m.b[2]);
    for (let ci = 0; ci < Math.min(3, cave.caps.length); ci++) {
      const cc = cave.caps[ci];
      hx0 = Math.min(hx0, cc.a[0], cc.b[0]); hx1 = Math.max(hx1, cc.a[0], cc.b[0]);
      hz0 = Math.min(hz0, cc.a[2], cc.b[2]); hz1 = Math.max(hz1, cc.a[2], cc.b[2]);
    }
    S.caveHole = addTerrainHole({
      bbox: [hx0 - pad, hz0 - pad, hx1 + pad, hz1 + pad],
      val: (x, z, y) => cave.sdf(x, y, z) + 0.03,
      test: (x, z, y) => cave.sdf(x, y, z) < -0.03,
      floor: (x, z) => {
        const y = surfaceH(x, z);
        return cave.floorAt(x, z, y + 0.5) ?? cave.floorAt(x, z, y - 1.2) ?? cave.floorAt(x, z, y - 2.6) ?? y;
      },
    });
    markOcc(hx0 - 5, hz0 - 5, hx1 + 5, hz1 + 5);
    for (const l of cave.lights) S.lights.push(addLight(l.x, l.y, l.z, l.color, l.range, l.int, false));

    // Seamless mossy-boulder outcrop arch + left/right cut-lip boulders + slope scree following the actual descending approach spine
    const r0 = m.r - 0.35;
    const spine = [];
    for (let ci = 0; ci < Math.min(3, cave.caps.length); ci++) {
      const cc = cave.caps[ci];
      const vx = cc.b[0] - cc.a[0], vz = cc.b[2] - cc.a[2], vl = Math.hypot(vx, vz) || 1;
      for (let s = 0; s < 10; s++) {
        const u = s / 10;
        const sx = lerp(cc.a[0], cc.b[0], u), sy = lerp(cc.a[1], cc.b[1], u), sz = lerp(cc.a[2], cc.b[2], u);
        spine.push({ x: sx, y: sy, z: sz, r: cc.r, roof: sy + cc.r / 1.15, dx: vx / vl, dz: vz / vl, px: -vz / vl, pz: vx / vl });
      }
    }
    let pi = Math.max(1, spine.length - 1);
    for (let i = 1; i < spine.length; i++) {
      if (surfaceH(spine[i].x, spine[i].z) > spine[i].roof - 0.25) { pi = i; break; }
    }
    const archP = spine[pi] || { x: m.b[0], y: m.b[1], z: m.b[2], r: r0, roof: m.b[1] + r0 / 1.15, dx, dz, px, pz };
    const Px = archP.x, Pz = archP.z;
    const addRock = (rx, ry, rz, sx, sy, sz, rotY = r() * 6.28, solid = false) => {
      const col = [0.36 + r() * 0.08, 0.42 + r() * 0.08, 0.36 + r() * 0.06];
      dec.add(pr.sph, rx, ry, rz, (r() - 0.5) * 0.6, rotY, (r() - 0.5) * 0.5, sx, sy, sz, col, 11, 1, 0.3);
      if (solid) S.cols.push(addCol(rx, rz, sx * 0.72, sz * 0.72, rotY, ry - sy * 0.8, ry + sy * 0.8));
    };
    // 1) Heavy mossy stone arch right where the hillside closes over the tunnel roof (guaranteed clear of the doorway bore!)
    for (let k = 0; k < 9; k++) {
      const th = (k / 8 - 0.5) * Math.PI * 1.18, sc = 1.25 + r() * 0.55;
      const sx = sc * (1.30 + r() * 0.28), sy = sc * (0.90 + r() * 0.22), sz = sc * (1.10 + r() * 0.28);
      const sn = Math.sin(th), side = Math.abs(th) > 0.55, inn = 0.20 + r() * 0.55;
      const bx = Px + archP.px * sn * (archP.r + 0.45 + sx * 0.55) + archP.dx * inn, bz = Pz + archP.pz * sn * (archP.r + 0.45 + sx * 0.55) + archP.dz * inn;
      const gy = surfaceH(bx, bz);
      let by = archP.y + Math.cos(th) * (archP.r / 1.15 + 0.35 + sy * 0.55);
      by = side ? clamp(by, gy - sy * 0.45, gy + sy * 0.45) : Math.max(by, archP.roof + sy * 0.65, gy - sy * 0.15);
      if (cave.sdf(bx, by - sy * 0.4, bz) < 0.15) continue;
      addRock(bx, by, bz, sx, sy, sz, Math.atan2(archP.dx, archP.dz) + (r() - 0.5) * 0.5, side);
    }
    // 2) Seal both raw 4m terrain cut lips cleanly along the open approach trench up to the arch
    for (let i = 0; i < pi; i += 2) {
      const pt = spine[i], ys = surfaceH(pt.x, pt.z), q = (ys - pt.y) * 1.15;
      const w = Math.abs(q) < pt.r ? Math.sqrt(pt.r * pt.r - q * q) : pt.r * 0.85;
      for (const sd of [-1, 1]) {
        const sc = 1.0 + r() * 0.55, sx = sc * (1.20 + r() * 0.32), sy = sc * (0.80 + r() * 0.26), sz = sc * (1.10 + r() * 0.28);
        const off = w + 0.42 + Math.max(sx, sz) * 0.52;
        const bx = pt.x + pt.px * sd * off, bz = pt.z + pt.pz * sd * off, gy = surfaceH(bx, bz);
        if (cave.sdf(bx, gy + 0.25, bz) < 0.15) continue;
        addRock(bx, gy - sy * 0.24, bz, sx, sy, sz, r() * 6.28, false);
      }
    }
    // 3) Slope scree rocks above the arch
    for (let k = 0; k < 7; k++) {
      const fw = 1.4 + r() * 5.5, ac = (r() - 0.5) * (6 + fw), sc = 0.45 + r() * 0.55;
      const bx = Px + archP.dx * fw + archP.px * ac, bz = Pz + archP.dz * fw + archP.pz * ac;
      if (cave.sdf(bx, rawH(bx, bz), bz) < 0.6) continue;
      addRock(bx, rawH(bx, bz) - sc * 0.22, bz, sc * 1.25, sc * 0.72, sc, r() * 6.28, false);
    }
    const om = m.r + 4.0;
    markOcc(Math.min(hx0, Px) - om, Math.min(hz0, Pz) - om, Math.max(hx1, Px) + om, Math.max(hz1, Pz) + om);
    clearMark(Px, Pz, om);
    // Hanging silk cobwebs framing the upper arch lintel (keeping the cavern doorway clearly visible) + eerie emerald entry glow
    const mlX = Px, mlZ = Pz, mlY = archP.y - archP.r * 0.55;
    orbWeb(grp, mlX - archP.px * 2.8, mlY + 3.6, mlZ - archP.pz * 2.8, mlX + archP.px * 2.8, mlY + 2.8, mlZ + archP.pz * 2.8, SHEETMAT);
    orbWeb(grp, mlX - archP.px * 2.4, mlY + 2.9, mlZ - archP.pz * 2.4, mlX + archP.px * 2.4, mlY + 3.5, mlZ + archP.pz * 2.4);
    eggCluster(dec, m.a[0] - px * 3.1, surfaceH(m.a[0] - px * 3.1, m.a[2] - pz * 3.1), m.a[2] - pz * 3.1, r, 4);
    eggCluster(dec, m.a[0] + px * 3.1, surfaceH(m.a[0] + px * 3.1, m.a[2] + pz * 3.1), m.a[2] + pz * 3.1, r, 4);
    S.lights.push(addLight(mlX + archP.dx * 2.0, mlY + 2.2, mlZ + archP.dz * 2.0, 0x76d67a, 16, 0.85, true));

    // Dress inside the Spider Cave: Antechamber, Side Larder Treasure Room & Brood-Mother's Hollow!
    if (cave.anteSpot) {
      const a = cave.anteSpot;
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * 6.283 + r();
        const x1 = a.x + Math.cos(ang) * (a.r * 0.72), z1 = a.z + Math.sin(ang) * (a.r * 0.72);
        const x2 = a.x + Math.cos(ang + 2.1) * (a.r * 0.72), z2 = a.z + Math.sin(ang + 2.1) * (a.r * 0.72);
        orbWeb(grp, x1, a.y + 3.4, z1, x2, a.y + 2.8, z2, SHEETMAT);
        const ex1 = a.x + Math.cos(ang + 0.6) * (a.r * 0.62), ez1 = a.z + Math.sin(ang + 0.6) * (a.r * 0.62);
        const ey1 = cave.floorAt(ex1, ez1, a.y + 0.8) ?? a.y;
        eggCluster(dec, ex1, ey1, ez1, r, 4);
      }
      // Hanging lootable silk cocoon in the antechamber
      const cx = a.x + 2.8, cz = a.z - 2.2, cy = cave.floorAt(cx, cz, a.y + 0.8) ?? a.y;
      cocoon(dec, cx, cy + 2.3, cz, r, true);
      const cc = lootCont([{ table: 'silkwood', n: 2 }, { t: 'poultice', q: 2 }], (W.seed ^ 0x4a7e) >>> 0, 5, 4);
      S.conts.push({ x: cx, y: cy, z: cz, cont: cc, name: 'Cavern Silk Cocoon', id: 'silk:cocoon:ante' });
      // Register subterranean cave guard nest
      S.nests = S.nests.filter((n) => n.kind !== 'cave');
      S.nests.push({ x: a.x, y: a.y, z: a.z, kind: 'cave', inCave: true, n: 4, alive: [], next: 0, killed: 0, sp: 0 });
    }
    let larderIdx = 0;
    for (const sp of cave.spots) {
      if (sp.kind !== 'loot') continue;
      const cy = cave.floorAt(sp.x, sp.z, sp.y + 0.8) ?? sp.y;
      addSilkChest(dec, sp.x, cy, sp.z, r() * 6.28, 'Silk-Bound Larder Chest', (W.seed ^ (0x1a4d + larderIdx * 313)) >>> 0, true, 'silk:larder:' + larderIdx);
      larderIdx++;
      eggCluster(dec, sp.x + 1.8, cy, sp.z + 1.2, r, 4);
      S.lights.push(addLight(sp.x, cy + 2.0, sp.z, 0xb8e07c, 11, 0.55, true));
    }
    if (cave.bossSpot) {
      const b = cave.bossSpot;
      // Dramatic overhead silk canopy spanning the Brood-Mother's 29m vaulted hollow
      for (let i = 0; i < 6; i++) {
        const a1 = (i / 6) * 6.283, a2 = a1 + 1.9 + r() * 0.5;
        orbWeb(grp, b.x + Math.cos(a1) * 11.5, b.y + 4.8 + r(), b.z + Math.sin(a1) * 11.5,
          b.x + Math.cos(a2) * 11.5, b.y + 4.4 + r(), b.z + Math.sin(a2) * 11.5, SHEETMAT);
      }
      // Perimeter egg-sac clutches, bone drifts & 3 hanging Silk Wood victim cocoons
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * 6.283 + r() * 0.4;
        const ex1 = b.x + Math.cos(ang) * 10.6, ez1 = b.z + Math.sin(ang) * 10.6;
        const ey1 = cave.floorAt(ex1, ez1, b.y + 1.0) ?? b.y;
        eggCluster(dec, ex1, ey1, ez1, r, 5);
        if (i < 3) {
          const hx = b.x + Math.cos(ang + 0.35) * 9.8, hz = b.z + Math.sin(ang + 0.35) * 9.8;
          const hy = cave.floorAt(hx, hz, b.y + 1.0) ?? b.y;
          cocoon(dec, hx, hy + 2.6, hz, r, true);
          const cc = lootCont([{ table: 'silkwood', n: 2 }, { t: 'poultice', q: 1, p: 0.7 }], (W.seed ^ (i * 1337 + 71)) >>> 0, 5, 4);
          S.conts.push({ x: hx, y: hy, z: hz, cont: cc, name: 'Hollow Silk Cocoon', id: 'silk:cocoon:' + i });
        }
      }
      for (let i = 0; i < 16; i++) {
        const ang = r() * 6.283, dd = 4 + r() * 8.5;
        const bx = b.x + Math.cos(ang) * dd, bz = b.z + Math.sin(ang) * dd;
        const by = cave.floorAt(bx, bz, b.y + 1.0) ?? b.y;
        boneAt(dec, bx, by, bz, r);
      }
      // Guaranteed Rope-Hoist Shortcut from The Brood-Mother's Hollow back to the Spider Cave Entrance
      const spOpen = (px2, pz2, ry0, clr = 0.55) => {
        const fy = cave.floorAt(px2, pz2, ry0 + 0.9);
        return fy !== null && cave.sdf(px2, fy + 0.85, pz2) <= -clr ? fy : null;
      };
      let botSc = null;
      const bYaw = b.yaw ?? 0;
      for (const rr of [9.0, 7.6, 10.2, 6.2]) {
        for (let k = 0; k < 12; k++) {
          const a = bYaw + 0.45 + (k / 12) * Math.PI * 2;
          const sx = b.x + Math.sin(a) * rr, sz = b.z + Math.cos(a) * rr;
          const sy = spOpen(sx, sz, b.y, 0.55);
          if (sy === null) continue;
          const ry = Math.atan2(b.x - sx, b.z - sz);
          const lx = sx + Math.sin(ry) * 1.55, lz = sz + Math.cos(ry) * 1.55;
          const ly = spOpen(lx, lz, sy, 0.45);
          if (ly !== null) {
            botSc = { x: sx, y: sy, z: sz, ry, landX: lx, landY: ly, landZ: lz, landYaw: ry, destName: "The Brood-Mother's Hollow" };
            break;
          }
        }
        if (botSc) break;
      }
      if (!botSc) {
        const sx = b.x + Math.sin(bYaw + 0.5) * 7.5, sz = b.z + Math.cos(bYaw + 0.5) * 7.5;
        const sy = cave.floorAt(sx, sz, b.y + 0.9) ?? b.y;
        const ry = Math.atan2(b.x - sx, b.z - sz);
        botSc = { x: sx, y: sy, z: sz, ry, landX: sx + Math.sin(ry) * 1.5, landY: b.y, landZ: sz + Math.cos(ry) * 1.5, landYaw: ry, destName: "The Brood-Mother's Hollow" };
      }
      const cap1 = cave.caps[Math.min(1, cave.caps.length - 1)];
      const tmx = (cap1.a[0] + cap1.b[0]) * 0.5, tmz = (cap1.a[2] + cap1.b[2]) * 0.5, tmy = (cap1.fa + cap1.fb) * 0.5;
      const tvx = cap1.b[0] - cap1.a[0], tvz = cap1.b[2] - cap1.a[2], tvl = Math.hypot(tvx, tvz) || 1;
      const tpx = -tvz / tvl, tpz = tvx / tvl, offS = Math.min(1.6, cap1.r * 0.48);
      let topX = tmx + tpx * offS, topZ = tmz + tpz * offS, topY = spOpen(topX, topZ, tmy, 0.45);
      if (topY === null) { topX = tmx - tpx * offS; topZ = tmz - tpz * offS; topY = spOpen(topX, topZ, tmy, 0.45); }
      if (topY === null) { topX = tmx; topZ = tmz; topY = cave.floorAt(tmx, tmz, tmy + 0.9) ?? tmy; }
      const topRy = Math.atan2(tmx - topX, tmz - topZ);
      const landY = spOpen(tmx, tmz, tmy, 0.4) ?? topY;
      S.shortcut = addShortcutPair({
        id: 'spider_cave:' + W.seed + ':rope_shortcut',
        style: 'rope',
        name: 'Hollow Rope-Hoist',
        lockedLabel: 'Rope-Hoist (drop rope from the Hollow)',
        unlockLabel: 'Drop rope hoist — unlock shortcut to Spider Cave Entrance',
        toBotLabel: "Descend Rope-Hoist to Brood-Mother's Hollow",
        toTopLabel: 'Climb Rope-Hoist to Spider Cave Entrance',
        top: { x: topX, y: topY, z: topZ, ry: topRy, landX: tmx, landY, landZ: tmz, landYaw: Math.atan2(-tvx, -tvz), destName: 'Spider Cave Entrance' },
        bot: botSc,
      });
    }

    // 2. Wide Spider-Woods Canopy & Ground Dressing across the entire 56m Silk Wood territory!
    const trees = webAround(L.x, L.z, 54, 24, 22, true);
    for (let i = 0; i < Math.min(trees.length, 18); i++) {
      const a = trees[i], b = trees[(i + 1 + (i % 3)) % trees.length];
      if (!b || a === b) continue;
      const d = Math.hypot(a.x - b.x, a.z - b.z); if (d > 12 || d < 3) continue;
      orbWeb(grp, a.x, a.y + 4.0 + r() * 1.4, a.z, b.x, b.y + 3.2 + r() * 1.4, b.z, SHEETMAT);
    }
    // 6 hanging silk-wrapped victims scattered through the Silk Wood with Silk Wood tier loot!
    for (let i = 0; i < 6; i++) {
      const t = trees[Math.floor(r() * trees.length)]; if (!t) break;
      const a = r() * 6.28, x = t.x + Math.cos(a) * 0.95, z = t.z + Math.sin(a) * 0.95;
      cocoon(dec, x, t.y + 1.7 + r() * 1.5, z, r, true);
      const c = lootCont([{ table: 'silkwood', n: 2 }, { t: 'poultice', p: 0.6 }, { t: 'oil', p: 0.45 }], (W.seed ^ (i * 977)) >>> 0, 5, 4);
      S.conts.push({ x, y: groundH(x, z), z, cont: c, name: 'Silk-wrapped body', id: 'silk:body:' + i });
    }
    // Ground cocoons, egg clusters & bone piles scattered around the Silk Wood (never inside the cave entrance hole!)
    for (let i = 0; i < 6; i++) { const a = r() * 6.28, d = 6 + r() * 24, x = L.x + Math.cos(a) * d, z = L.z + Math.sin(a) * d; if (!isWater(x, z) && !holeAt(x, z)) cocoon(dec, x, groundH(x, z), z, r, false); }
    for (let i = 0; i < 20; i++) { const a = r() * 6.28, d = 5 + r() * 28, x = L.x + Math.cos(a) * d, z = L.z + Math.sin(a) * d; if (!isWater(x, z) && !holeAt(x, z)) bone(dec, x, z, r); }

    // 3. Place 3 Dilapidated Woodcutter/Trapper Shacks & 2 Webbed Stone Ruins around the Silk Wood!
    const placed = [{ x: L.x, z: L.z, r: 16 }];
    const trySpot = (minD, maxD) => {
      for (let tr = 0; tr < 40; tr++) {
        const a = r() * 6.283, d = minD + r() * (maxD - minD);
        const sx = L.x + Math.cos(a) * d, sz = L.z + Math.sin(a) * d;
        if (isWater(sx, sz) || occAt(sx, sz) || roadDist(sx, sz) < 10) continue;
        // avoid directly over the cave entrance hole
        if (Math.hypot(sx - mlX, sz - mlZ) < 15) continue;
        if (placed.some((q) => Math.hypot(q.x - sx, q.z - sz) < q.r + 12)) continue;
        const sl = Math.hypot(rawH(sx + 2, sz) - rawH(sx - 2, sz), rawH(sx, sz + 2) - rawH(sx, sz - 2)) / 4;
        if (sl > 0.42) continue;
        placed.push({ x: sx, z: sz, r: 8 });
        return [sx, sz];
      }
      return null;
    };
    for (let i = 0; i < 3; i++) {
      const pt2 = trySpot(22, 52);
      if (pt2) buildDilapidatedShack(dec, grp, pt2[0], pt2[1], r() * 6.283, r, (W.seed ^ (0x3a10 + i * 211)) >>> 0, i);
    }
    for (let i = 0; i < 2; i++) {
      const pt2 = trySpot(20, 48);
      if (pt2) buildSilkRuin(dec, grp, pt2[0], pt2[1], r() * 6.283, r, (W.seed ^ (0x5c20 + i * 317)) >>> 0, i);
    }
  }
  const mesh = dec.build(MATS.A); S.deco.push(mesh);
  S.seed = W.seed;
}
function cocoon(dec, x, y, z, r, hang) {
  const pr = prims(), len = 1.5 + r() * 0.4, ry = r() * 6.28;
  if (hang) {
    dec.add(pr.sph, x, y - len * 0.5, z, 0, ry, (r() - 0.5) * 0.2, 0.55, len, 0.5, [0.86, 0.85, 0.8], 30, 1, 0.25);
    dec.add(pr.cyl, x, y + 0.6, z, 0, 0, 0, 0.02, 1.4, 0.02, [0.9, 0.9, 0.86], 12);
  } else dec.add(pr.sph, x, y + 0.25, z, Math.PI / 2, ry, 0, 0.5, len, 0.45, [0.82, 0.8, 0.74], 30, 1, 0.25);
}
function boneAt(dec, x, y, z, r) {
  const pr = prims(), c = [0.82, 0.78, 0.66], k = r();
  if (k < 0.3) { dec.add(pr.sph, x, y + 0.1, z, 0, r() * 6, 0, 0.22, 0.18, 0.26, c, 12); dec.add(pr.box, x, y + 0.04, z + 0.08, 0, 0, 0, 0.14, 0.05, 0.12, c.map((v) => v * 0.9), 12); }
  else if (k < 0.55) { const a = r() * 6; for (let i = 0; i < 5; i++) dec.add(pr.rib, x + Math.sin(a) * i * 0.14, y + 0.02, z + Math.cos(a) * i * 0.14, 0, a + Math.PI / 2, 0, 0.5 - i * 0.04, 0.5 - i * 0.04, 0.5, c, 12); }
  else dec.add(pr.cyl, x, y + 0.04, z, Math.PI / 2, r() * 6, 0, 0.05, 0.5 + r() * 0.3, 0.05, c, 12);
}
function bone(dec, x, z, r) { boneAt(dec, x, groundH(x, z), z, r); }

export function populateSpiders() {
  if (S.spiders.length) clearSpiders();
  for (const n of S.nests) { n.alive.length = 0; n.next = 0; n.killed = 0; n.grp = null; }
  if (S.lair && !slain('broodmother')) {
    const bs = S.cave?.bossSpot;
    const gx = bs ? bs.x : S.lair.x, gz = bs ? bs.z : S.lair.z, gy = bs ? bs.y : null;
    const home = { x: gx, z: gz, y: gy ?? groundH(gx, gz), killed: 0, inCave: !!bs };
    const g = new Spider(gx, gz, 'giant', 1.55, home, gy);
    g.grp = { alert: false }; S.giant = g; S.spiders.push(g);
    const caveNest = S.nests.find((n) => n.kind === 'cave'); if (caveNest) caveNest.grp = g.grp;
  }
  const conts = [...S.conts];
  if (S.lair && slain('broodmother')) {
    const bs = S.cave?.bossSpot;
    const hx = S.giantCont ? S.giantCont.x : (bs ? bs.x : S.lair.x);
    const hz = S.giantCont ? S.giantCont.z : (bs ? bs.z : S.lair.z);
    const hy = S.giantCont ? S.giantCont.y : (bs ? bs.y : groundH(hx, hz));
    const cont = S.giantCont ? S.giantCont.cont : broodmotherLoot();
    S.giantCont = { x: hx, y: hy, z: hz, cont };
    conts.push({ x: hx, y: hy, z: hz, cont, name: "Brood-Mother's Silk Hoard", id: 'boss:broodmother' });
  }
  for (const c of conts) {
    G.corpses = G.corpses.filter((k) => k.cont !== c.cont && (!c.id || k.id !== c.id));
    addCorpse(c.x, c.y, c.z, c.name, c.cont, null, true, c.id || null);
  }
}
export function clearSpiders() {
  for (const s of S.spiders) {
    if (s.giant) releaseBossBar(s);
    if (!s.corpse || s.corpse.rig !== s.rig) s.dispose();
  }
  if (S.giant) releaseBossBar(S.giant);
  S.spiders.length = 0; S.giant = null;
  for (const s of shots) scene.remove(s.m); shots.length = 0;
  for (const p of patches) scene.remove(p.m); patches.length = 0;
  clearWeb();
}

let thinkT = 0;
export function updateSpiders(dt) {
  thinkT -= dt;
  if (thinkT <= 0) {
    thinkT = 0.5;
    let small = S.spiders.filter((s) => !s.giant && !s.dead).length;
    for (const n of S.nests) {
      const d = flat(P.pos.x, P.pos.z, n.x, n.z);
      n.alive = n.alive.filter((s) => S.spiders.includes(s));
      const active = n.kind !== 'forest' || night() || forestAt(n.x, n.z) > 0.7;
      const minSpawnD = n.kind === 'cave' ? 6 : 18;
      if (n.alive.length === 0 && d < 65 && d > minSpawnD && active && G.t > n.next && small < 28 && !P.dead) {
        const r = rng(((n.x * 13 + n.z * 7) ^ (n.sp++ * 7919)) >>> 0);
        const isSW = n.kind === 'lair' || n.kind === 'silkwood' || n.kind === 'cave';
        const grp = n.grp || { alert: false };
        for (let i = 0; i < n.n && small < 28; i++) {
          const a = r() * 6.28, dd = 1 + r() * (n.kind === 'cave' ? 4 : 5), x = n.x + Math.cos(a) * dd, z = n.z + Math.sin(a) * dd;
          if (!n.inCave && isWater(x, z)) continue;
          const kind = isSW ? (i % 3 === 0 ? 'pale' : 'black') : n.kind === 'ruin' ? 'pale' : KINDS[Math.floor(r() * KINDS.length)];
          const sc = isSW ? (0.42 + r() * 0.12) : (0.24 + r() * 0.1);
          const initY = n.inCave ? (S.cave?.floorAt(x, z, (n.y ?? 0) + 1.0) ?? n.y) : null;
          if (n.inCave && S.cave && S.cave.sdf(x, (initY ?? n.y ?? 0) + 0.6, z) >= -0.35) continue;
          const s = new Spider(x, z, kind, sc, n, initY); s.grp = grp; n.alive.push(s); S.spiders.push(s); small++;
        }
        n.killed = 0;
      }
      // all of them dead: the nest is quiet for a while
      if (n.alive.length && n.alive.every((s) => s.dead)) { n.next = G.t + 480; }
      // drift away by day or when the player has gone
      if (n.alive.length && (d > 120 || (!active && d > 45))) for (const s of n.alive) if (!s.dead && !s.alert) s.gone = true;
    }
  }
  for (let i = S.spiders.length - 1; i >= 0; i--) {
    const s = S.spiders[i];
    if (s.gone || (s.dead && !s.giant && s.stT > 25)) { s.dispose(); S.spiders.splice(i, 1); continue; }
    s.update(dt);
  }
  // little ones keep a little apart (staying inside colliders and cave walls)
  const sm = S.spiders;
  const nudge = (e, dx, dz) => {
    const ox = e.pos.x, oz = e.pos.z;
    e.pos.x += dx; e.pos.z += dz;
    _sref.x = ox; _sref.z = oz;
    moveCircle(e.pos, 0.3 * e.scale / 0.3, e.y, 0.8, _sref);
    if (e.inCave && S.cave && S.cave.sdf(e.pos.x, e.y + 0.6, e.pos.z) > -0.2) { e.pos.x = ox; e.pos.z = oz; }
  };
  for (let i = 0; i < sm.length; i++) for (let j = i + 1; j < sm.length; j++) {
    const a = sm[i], b = sm[j]; if (a.dead || b.dead || a.inCave !== b.inCave || Math.abs(a.y - b.y) > 2.2) continue;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), m = (a.rad + b.rad) * 0.6;
    if (d < m && d > 1e-3) { const k = (m - d) / d * 0.5; if (!a.giant) nudge(a, -dx * k, -dz * k); if (!b.giant) nudge(b, dx * k, dz * k); }
  }
  const g = S.giant; if (g && !g.dead && !g.air) shove(g.pos.x, g.pos.z, 0.8 * g.scale, g.y);
  updateShots(dt);
}
export function spiderTargets(out) { for (const s of S.spiders) if (!s.dead && s.rig.mesh.visible) out.push(s); }
export { SCHEMES, geo as spiderGeo };
