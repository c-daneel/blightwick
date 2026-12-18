// Mountain Mineshafts -> Foreman's Hoist Hall -> Massive Deep Cavern System -> Ossuary Sanctum.
//
// Follows the exact signed-distance-field + Surface Nets contract of caves.js so world.js, terrain holes,
// collision, camera raycasts, and custom underground creatures treat MineDungeon identically to a Cave.
//
//   const mine = new MineDungeon(seed, x, z, facing, heightAt, { id, lazy: true, surfaceAt })
//   for (const _ of mine.build()) {}   // stepped generator build for world streaming
//   mine.sdf(x, y, z)                  // < 0 in open air inside the dungeon
//   mine.floorAt(x, z, y)              // walkable floor height near y, or null
//   mine.push(p, y, r)                 // moves p {x, z} out of rock walls
//   mine.ray(ax, ay, az, bx, by, bz)   // 0..1 ray fraction before hitting rock
//   mine.bounds                        // { x0, y0, z0, x1, y1, z1 }
//   mine.mouth                         // { a, b, r } entrance capsule for terrain hole cutting
//   mine.mineDrifts                    // [{ a, b, main, r, fa, fb }] worked timbered drifts
//   mine.mineSpots                     // [{ kind: 'shaft'|'side', x, y, z, r }]
//   mine.foremanSpot                   // { x, y, z, r } mid-boss Hoist Hall center
//   mine.caveSpots                     // [{ kind: 'loot'|'lair', x, y, z, r, deep }]
//   mine.creatureSpots                 // [{ kind: 'rat'|'silverfish'|'centipede', x, y, z, r }]
//   mine.bossSpot                      // { x, y, z, r } Ossuary Sanctum center
//   mine.mushrooms                     // [{ x, y, z }] pickable glowcap clusters
//   mine.lights                        // [{ x, y, z, color, range, int }]
import { THREE, WATER, clamp, lerp, rng } from './core.js';
import { psx, Builder, ATL } from './gfx.js';

// ---- small 3D value noise for rough rock ----
function h3(x, y, z) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vn3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const a = lerp(lerp(h3(xi, yi, zi), h3(xi + 1, yi, zi), u), lerp(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), u), v);
  const b = lerp(lerp(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), u), lerp(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), u), v);
  return lerp(a, b, w);
}
const smin = (a, b, k) => {
  const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1);
  return lerp(b, a, h) - k * h * (1 - h);
};

let MINE_MAT = null, DECO_MAT = null, CRY_GEO = null;
const CELL = 1.15, BIN = 8;
const MIN_FLOOR_Y = WATER + 3.0;

// Crystal palettes: deep cavern cyan/jade/gold (soul-violet is reserved EXCLUSIVELY for the Ossuary Sanctum & its wayfinding trail!)
const CRY_PAL = [
  { col: [0.52, 0.90, 1.00, 2], light: 0x52c8ff }, // cyan-ice
  { col: [0.42, 0.96, 0.72, 2], light: 0x48e0a4 }, // emerald-jade
  { col: [1.00, 0.78, 0.40, 2], light: 0xffb852 }, // warm amber-gold
];
const SOUL_CRY = { col: [0.72, 0.36, 1.00, 2], light: 0x9955ff };
const ORE_PALS = [
  [0.82, 0.62, 0.22, 0.42], // warm gold-pyrite mineral vein (lit naturally, subtle sheen)
  [0.74, 0.40, 0.20, 0.38], // raw copper-iron ore seam
];

export class MineDungeon {
  constructor(seed, x, z, facing, heightAt, o = {}) {
    this.isMine = true;
    this.seed = seed >>> 0;
    this.id = o.id ?? ('mine:' + this.seed);
    this.heightAt = heightAt;
    this.surfaceAt = o.surfaceAt || heightAt;
    const R = rng(this.seed || 1);
    this.caps = [];
    this.rooms = [];
    this.spikes = [];
    this.pillars = [];
    this.pools = [];
    this.mineDrifts = [];
    this.mineSpots = [];
    this.caveSpots = [];
    this.creatureSpots = [];
    this.spots = [];
    this.mushrooms = [];
    this.lights = [];
    this.foremanSpot = null;
    this.bossSpot = null;
    this.foremanRoom = null;
    this.bossRoom = null;
    this.foremanYaw = facing;
    this.bossYaw = facing;
    this.plan(R, x, z, facing);
    this.index();
    this.computeSanctumPath();
    this.validateSpots();
    this.R = R;
    if (!o.lazy) for (const _ of this.build()) {}
  }

  *build() {
    yield* this.buildMesh();
    this.buildDeco(this.R);
  }

  // ---------------- 4-Stage Mountain Dungeon Plan ----------------
  plan(R, x, z, yaw) {
    const g = this.heightAt(x, z), fx = Math.sin(yaw), fz = Math.cos(yaw);

    // Helper: probe deep mountain core ahead of the mouth so the whole dungeon coils under the tallest rock massif
    let massifX = x + fx * 80, massifZ = z + fz * 80, bestMassifH = -1e9;
    for (let dist = 55; dist <= 155; dist += 25) {
      for (let da = -1.0; da <= 1.01; da += 0.25) {
        const ang = yaw + da, tx = x + Math.sin(ang) * dist, tz = z + Math.cos(ang) * dist;
        const th = this.heightAt(tx, tz) + Math.min(this.heightAt(tx + 12, tz), this.heightAt(tx - 12, tz), this.heightAt(tx, tz + 12), this.heightAt(tx, tz - 12)) * 0.5;
        if (th > bestMassifH) { bestMassifH = th; massifX = tx; massifZ = tz; }
      }
    }

    // Helper: minimum terrain elevation over a segment or circular room footprint
    const segMinGround = (ax, az, bx, bz, rad) => {
      const vx = bx - ax, vz = bz - az, vl = Math.hypot(vx, vz) || 1, px = -vz / vl, pz = vx / vl;
      let mn = 1e9;
      for (let k = 1; k <= 4; k++) {
        const t = k / 4, sx = lerp(ax, bx, t), sz = lerp(az, bz, t);
        mn = Math.min(mn, this.heightAt(sx, sz), this.heightAt(sx + px * rad, sz + pz * rad), this.heightAt(sx - px * rad, sz - pz * rad));
      }
      return mn;
    };
    const roomMinGround = (cx, cz, rx, rz) => {
      let mn = this.heightAt(cx, cz);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const sx = cx + Math.cos(a) * rx * 0.85, sz = cz + Math.sin(a) * rz * 0.85;
        mn = Math.min(mn, this.heightAt(sx, sz));
      }
      return mn;
    };

    // Helper: steer heading strongly toward high mountain cover (checks 1x and 2x ahead across full fan)
    const steerCover = (px, pz, yw, len, minCoverY, anchorX, anchorZ, maxRadius) => {
      const score = (ang) => {
        const nx = px + Math.sin(ang) * len, nz = pz + Math.cos(ang) * len;
        const nx2 = px + Math.sin(ang) * (len * 2.1), nz2 = pz + Math.cos(ang) * (len * 2.1);
        const h1 = segMinGround(px, pz, nx, nz, 2.8);
        const h2 = this.heightAt(nx2, nz2);
        const hm = Math.min(h1, h2);
        let sc = hm;
        if (h1 < minCoverY) sc -= (minCoverY - h1) * 14.0;
        if (h2 < minCoverY - 1.5) sc -= (minCoverY - 1.5 - h2) * 6.0;
        const dA = Math.hypot(nx - anchorX, nz - anchorZ);
        if (dA > maxRadius) sc -= (dA - maxRadius) * 0.85;
        // avoid looping straight back into the mouth
        const dM = Math.hypot(nx - x, nz - z);
        if (dM < 26) sc -= (26 - dM) * 3.5;
        return sc;
      };
      const curH1 = segMinGround(px, pz, px + Math.sin(yw) * len, pz + Math.cos(yw) * len, 2.8);
      const curH2 = this.heightAt(px + Math.sin(yw) * len * 2.1, pz + Math.cos(yw) * len * 2.1);
      const curD = Math.hypot(px + Math.sin(yw) * len - anchorX, pz + Math.cos(yw) * len - anchorZ);
      if (curH1 >= minCoverY + 3.0 && curH2 >= minCoverY && curD <= maxRadius) return yw;
      let bestA = yw, bestS = score(yw);
      const towardMassif = Math.atan2(massifX - px, massifZ - pz);
      for (const ang of [
        yw - 0.28, yw + 0.28, yw - 0.56, yw + 0.56, yw - 0.90, yw + 0.90,
        yw - 1.30, yw + 1.30, yw - 1.75, yw + 1.75, yw - 2.30, yw + 2.30, towardMassif,
      ]) {
        const sc = score(ang);
        if (sc > bestS) { bestS = sc; bestA = ang; }
      }
      return bestA;
    };

    // Helper: pick the deepest-covered center for a large chamber while staying clear of overlaps
    const pickRoomCenter = (ox, oz, baseYaw, dist, rx, rz, avoidFn) => {
      const towardMassif = Math.atan2(massifX - ox, massifZ - oz);
      let best = null, bestSc = -1e9;
      for (const ang of [baseYaw, baseYaw + 0.32, baseYaw - 0.32, baseYaw + 0.65, baseYaw - 0.65, baseYaw + 1.05, baseYaw - 1.05, towardMassif]) {
        const cx = ox + Math.sin(ang) * dist, cz = oz + Math.cos(ang) * dist;
        if (avoidFn && avoidFn(cx, cz)) continue;
        const mg = roomMinGround(cx, cz, rx, rz);
        const sc = mg - Math.abs(Math.atan2(Math.sin(ang - baseYaw), Math.cos(ang - baseYaw))) * 2.5;
        if (sc > bestSc) { bestSc = sc; best = { x: cx, z: cz, yaw: ang, minG: mg }; }
      }
      return best;
    };

    // ---- Mouth Adit ----
    const r0 = 2.4;
    const f0 = Math.max(MIN_FLOOR_Y + 3.5, g - 0.15);
    const f1 = Math.max(MIN_FLOOR_Y + 2.8, g - 1.15);
    const a0 = [x - fx * 4.2, f0 + r0 * 0.52, z - fz * 4.2];
    const b0 = [x + fx * 8.0, f1 + r0 * 0.52, z + fz * 8.0];
    this.mouth = { a: a0, b: b0, r: r0 + 0.35 };
    this.addCap(a0, b0, r0, f0, f1, 1, true);

    // ---- Stage 1: Sprawling Timbered Mineshaft Workings ----
    const mainSegs = 12 + Math.floor(R() * 4); // 12..15 worked haulage segments
    let p = [b0[0], f1, b0[2]];
    let yw = yaw;
    let r = 2.6;
    const branchCandidates = [];
    const anchorX = massifX, anchorZ = massifZ;

    for (let i = 0; i < mainSegs; i++) {
      // Worked mineshafts run in straighter stretches with crisp deliberate heading bends every 2-3 segments
      if (i > 0 && i % 3 === 0) yw += (R() < 0.5 ? -1 : 1) * (0.22 + R() * 0.24);
      else yw += (R() - 0.5) * 0.08;
      const len = 6.5 + R() * 1.5; // 6.5..8.0 m
      yw = steerCover(p[0], p[2], yw, len, p[1] + 10.5, anchorX, anchorZ, 95);
      const nx = p[0] + Math.sin(yw) * len, nz = p[2] + Math.cos(yw) * len;
      const nr = clamp(2.5 + R() * 0.3, 2.5, 2.8);
      const minG = segMinGround(p[0], p[2], nx, nz, nr + 0.6);
      const maxSafeY = minG - (nr * 1.58 + 4.8);
      let dy = -(0.35 + R() * 0.30); // gentle downward haulage slope -0.35..-0.65
      if (p[1] + dy > maxSafeY) dy = Math.max(-1.25, maxSafeY - p[1]);
      dy = clamp(dy, -1.25, 0.25);
      const ny = Math.max(MIN_FLOOR_Y + 2.0, p[1] + dy);
      const q = [nx, ny, nz];
      const ca = [p[0], p[1] + r * 0.55, p[2]];
      const cb = [q[0], q[1] + nr * 0.55, q[2]];
      const rm = (r + nr) * 0.5;
      const capIdx = this.caps.length;
      this.addCap(ca, cb, rm, p[1], q[1], 1, true);
      this.mineDrifts.push({ capIdx, a: [p[0], p[1], p[2]], b: [q[0], q[1], q[2]], main: true, r: rm, fa: p[1], fb: q[1] });

      // Record shaft work-spots & side-drift junction candidates
      if (i >= 2 && i <= mainSegs - 2) {
        if (i % 3 === 2) {
          this.mineSpots.push({ kind: 'shaft', x: (p[0] + q[0]) * 0.5, y: (p[1] + q[1]) * 0.5, z: (p[2] + q[2]) * 0.5, r: rm });
        }
        branchCandidates.push({ i, p: q.slice(), yw, side: (branchCandidates.length % 2 === 0 ? 1 : -1) });
      }
      p = q; r = nr;
    }

    // 3-4 worked side-drifts / ore galleries branching off the main haulage shaft
    const nSide = 3 + (R() < 0.55 ? 1 : 0);
    const chosenBranches = [];
    for (let k = 0; k < nSide && branchCandidates.length; k++) {
      const idx = clamp(Math.floor(((k + 0.5) / nSide) * branchCandidates.length), 0, branchCandidates.length - 1);
      const bc = branchCandidates[idx];
      if (chosenBranches.some((u) => Math.abs(u.i - bc.i) < 2)) continue;
      chosenBranches.push(bc);
    }

    for (let bi = 0; bi < chosenBranches.length; bi++) {
      const bc = chosenBranches[bi];
      let sp = bc.p.slice();
      // Prefer branching toward the higher-cover side of the ridge
      const sywPos = bc.yw + (1.15 + R() * 0.40), sywNeg = bc.yw - (1.15 + R() * 0.40);
      const hPos = this.heightAt(sp[0] + Math.sin(sywPos) * 26, sp[2] + Math.cos(sywPos) * 26);
      const hNeg = this.heightAt(sp[0] + Math.sin(sywNeg) * 26, sp[2] + Math.cos(sywNeg) * 26);
      let syw = (bc.side > 0 ? hPos >= hNeg - 6 : hNeg < hPos - 6) ? sywPos : sywNeg;
      const sSegs = 4 + Math.floor(R() * 3); // 4..6 segments
      let sr = 2.25, builtSide = 0;
      for (let j = 0; j < sSegs; j++) {
        if (j > 0 && j % 2 === 0) syw += (R() - 0.5) * 0.34;
        const slen = 5.4 + R() * 1.4;
        syw = steerCover(sp[0], sp[2], syw, slen, sp[1] + 9.0, anchorX, anchorZ, 110);
        const nx = sp[0] + Math.sin(syw) * slen, nz = sp[2] + Math.cos(syw) * slen;
        const nsr = clamp(2.1 + R() * 0.3, 2.1, 2.4);
        const minG = segMinGround(sp[0], sp[2], nx, nz, nsr + 0.6);
        const maxSafeY = minG - (nsr * 1.58 + 5.0);
        if (maxSafeY < MIN_FLOOR_Y + 0.8 || sp[1] - maxSafeY > 2.2) break;
        let dy = (R() - 0.65) * 0.38;
        if (sp[1] + dy > maxSafeY) dy = maxSafeY - sp[1];
        const ny = Math.max(MIN_FLOOR_Y + 1.2, sp[1] + clamp(dy, -1.15, 0.25));
        const sq = [nx, ny, nz];
        const srm = (sr + nsr) * 0.5;
        const capIdx = this.caps.length;
        this.addCap([sp[0], sp[1] + sr * 0.55, sp[2]], [sq[0], sq[1] + nsr * 0.55, sq[2]], srm, sp[1], sq[1], 1, true);
        this.mineDrifts.push({ capIdx, a: [sp[0], sp[1], sp[2]], b: [sq[0], sq[1], sq[2]], main: false, r: srm, fa: sp[1], fb: sq[1] });
        sp = sq; sr = nsr; builtSide++;
      }
      if (!builtSide) continue;
      // End each side-drift with an ore-vein alcove / supply chamber safely buried under rock
      const arx = 4.6 + R() * 1.4, arz = 4.6 + R() * 1.4;
      const alcPick = pickRoomCenter(sp[0], sp[2], syw, arx * 0.55, arx, arz, null) || { x: sp[0] + Math.sin(syw) * arx * 0.55, z: sp[2] + Math.cos(syw) * arz * 0.55, minG: roomMinGround(sp[0], sp[2], arx, arz) };
      const acx = alcPick.x, acz = alcPick.z;
      const aFloor = Math.max(MIN_FLOOR_Y + 0.8, sp[1] + clamp((alcPick.minG - 9.8) - sp[1], -0.65, 0.0));
      const ary = clamp((alcPick.minG - aFloor - 4.8) / 1.52, 3.0, 4.4);
      if (aFloor + ary * 1.52 + 3.8 <= alcPick.minG) {
        const alc = { x: acx, y: aFloor + ary * 0.52, z: acz, rx: arx, ry: ary, rz: arz, floor: aFloor, stage: 1, worked: true };
        this.rooms.push(alc);
        this.mineSpots.push({ kind: 'side', x: acx, y: aFloor, z: acz, r: Math.min(arx, arz) });
        // Damp side-drifts host rats or silverfish
        this.creatureSpots.push({ kind: bi % 2 === 0 ? 'rat' : 'silverfish', x: acx, y: aFloor, z: acz, r: Math.min(arx, arz) * 0.75 });
      }
    }
    // Add 2-3 rat packs along the main haulage shaft
    for (let k = 0; k < Math.min(3, this.mineSpots.length); k++) {
      const ms = this.mineSpots[k];
      if (ms.kind === 'shaft') this.creatureSpots.push({ kind: 'rat', x: ms.x, y: ms.y, z: ms.z, r: ms.r });
    }

    // ---- Stage 2: Foreman's Hoist Hall (Mid-Boss Arena) ----
    const frx = 11.5 + R() * 2.0, frz = 11.5 + R() * 2.0;
    const fPick = pickRoomCenter(p[0], p[2], yw, frx * 0.76, frx, frz, null) || { x: p[0] + Math.sin(yw) * frx * 0.74, z: p[2] + Math.cos(yw) * frz * 0.74, yaw: yw, minG: roomMinGround(p[0], p[2], frx, frz) };
    const fcx = fPick.x, fcz = fPick.z;
    yw = fPick.yaw;
    const fFloor = Math.max(MIN_FLOOR_Y + 1.2, p[1] + clamp((fPick.minG - 13.8) - p[1], -1.15, 0.0));
    const fry = clamp((fPick.minG - fFloor - 5.2) / 1.52, 4.6, 7.2);
    // Wide entry haulage arch into Hoist Hall
    this.addCap([p[0], p[1] + 1.5, p[2]], [fcx, fFloor + 1.8, fcz], 2.9, p[1], fFloor, 1, true);
    const foremanRoom = { x: fcx, y: fFloor + fry * 0.52, z: fcz, rx: frx, ry: fry, rz: frz, floor: fFloor, stage: 2, worked: true, isForeman: true };
    this.rooms.push(foremanRoom);
    this.foremanRoom = foremanRoom;
    this.foremanYaw = yw;
    this.foremanSpot = { x: fcx, y: fFloor, z: fcz, r: Math.min(frx, frz) };

    // ---- Stage 3: Massive Deep Cavern System (Breaking Through Behind the Foreman!) ----
    let exitYaw = steerCover(fcx, fcz, yw + (R() - 0.5) * 0.4, frx * 0.9 + 6, fFloor + 11.5, massifX, massifZ, 115);
    this.foremanExitYaw = exitYaw;
    const breachX = fcx + Math.sin(exitYaw) * (frx * 0.78);
    const breachZ = fcz + Math.cos(exitYaw) * (frz * 0.78);
    const csX = breachX + Math.sin(exitYaw) * 5.0, csZ = breachZ + Math.cos(exitYaw) * 5.0;
    const csMinG = segMinGround(fcx, fcz, csX, csZ, 3.0);
    const cavernStart = [csX, Math.max(MIN_FLOOR_Y + 0.6, fFloor + clamp((csMinG - 10.5) - fFloor, -1.1, -0.35)), csZ];
    // Breached rock passage linking Hoist Hall back wall into the wild cavern network
    this.addCap([fcx + Math.sin(exitYaw) * (frx * 0.45), fFloor + 1.6, fcz + Math.cos(exitYaw) * (frz * 0.45)],
      [cavernStart[0], cavernStart[1] + 1.5, cavernStart[2]], 2.75, fFloor, cavernStart[1], 3, false);

    // Helper: dress a natural deep cavern grotto with stalactites, stalagmites, pillars, and pools
    const addGrottoFeatures = (room, entryP, exitP, roomIdx) => {
      const { x: cx, y: cy, z: cz, rx, ry, rz, floor } = room;
      const nSp = 9 + Math.floor(R() * 7);
      for (let i = 0; i < nSp; i++) {
        const a2 = R() * 6.28, d = 0.34 + Math.sqrt(R()) * 0.52;
        const sx = cx + Math.cos(a2) * rx * d, sz = cz + Math.sin(a2) * rz * d, down = R() < 0.62;
        if (!down && entryP && Math.hypot(sx - entryP[0], sz - entryP[2]) < 3.2) continue;
        const radD = down ? Math.sqrt(Math.max(0.05, 1 - d * d)) : 0;
        this.spikes.push({
          x: sx, z: sz,
          y: down ? cy + ry * 0.88 * radD : floor,
          h: (down ? 1.4 : 0.9) + R() * 2.5,
          r: 0.38 + R() * 0.58,
          down,
          roomIdx,
          radD,
        });
      }
      // Natural floor-to-ceiling rock pillars in wide grottos (kept off entry/exit corridors)
      if (Math.min(rx, rz) >= 8.2) {
        const nP = Math.min(rx, rz) >= 10.6 ? 2 : 1;
        const baseA = R() * 6.28;
        for (let k = 0; k < nP; k++) {
          const pa = baseA + (k / nP) * Math.PI * 2 + (R() - 0.5) * 0.55;
          const d = 0.42 + R() * 0.18;
          const px = cx + Math.cos(pa) * rx * d, pz = cz + Math.sin(pa) * rz * d;
          if (entryP && Math.hypot(px - entryP[0], pz - entryP[2]) < 3.8) continue;
          if (exitP && Math.hypot(px - exitP[0], pz - exitP[2]) < 3.8) continue;
          const rBot = 1.0 + R() * 0.65;
          this.pillars.push({ x: px, z: pz, y0: floor - 0.45, y1: cy + ry * 0.96, r0: rBot, rm: rBot * (0.54 + R() * 0.2), r1: rBot * (0.88 + R() * 0.32), roomIdx });
        }
      }
      // Underground luminous crystal pools (2-4 across the deep cavern system)
      if (this.pools.length < 4 && Math.min(rx, rz) >= 8.2 && R() < 0.68) {
        const pr = clamp(Math.min(rx, rz) * (0.28 + R() * 0.14), 2.7, 4.6);
        const pa0 = R() * 6.28;
        for (let tr = 0; tr < 6; tr++) {
          const pa = pa0 + tr * 1.05;
          const px = cx + Math.cos(pa) * rx * 0.34, pz = cz + Math.sin(pa) * rz * 0.34;
          if (entryP && Math.hypot(px - entryP[0], pz - entryP[2]) < pr + 2.2) continue;
          if (!this.pillars.some((pl) => Math.hypot(pl.x - px, pl.z - pz) < pr + pl.r0 + 0.5)) {
            this.pools.push({ x: px, y: floor - 0.06, z: pz, r: pr, floor, roomIdx });
            break;
          }
        }
      }
    };

    const targetCavernSegs = 28 + Math.floor(R() * 8); // 28..35 organic segments (within 26-36)
    const targetGrottos = 6 + Math.floor(R() * 3); // 6..8 large grottos
    const cavAnchorX = massifX, cavAnchorZ = massifZ;
    const queue = [{ p: cavernStart.slice(), yaw: exitYaw, r: 2.5, segsLeft: Math.ceil(targetCavernSegs * 0.52), depth: 0, mainSpine: true }];
    const ends = [];
    let cavSegs = 0, grottos = 0;
    const grottosList = [];

    while (queue.length && cavSegs < targetCavernSegs + 4) {
      const branch = queue.shift();
      let cp = branch.p.slice(), cyw = branch.yaw, cr = branch.r;
      let left = branch.segsLeft, sinceGrotto = 1, turn = 0, branched = false;
      while (left > 0 && cavSegs < targetCavernSegs + 4) {
        turn = turn * 0.62 + (R() - 0.5) * 0.58;
        cyw += turn * 0.55;
        const len = 5.0 + R() * 1.5; // 5.0..6.5 m
        cyw = steerCover(cp[0], cp[2], cyw, len, cp[1] + 11.0, cavAnchorX, cavAnchorZ, 115);
        const nx = cp[0] + Math.sin(cyw) * len, nz = cp[2] + Math.cos(cyw) * len;
        const ncr = clamp(cr + (R() - 0.5) * 0.6, 2.0, 3.0);
        const minG = segMinGround(cp[0], cp[2], nx, nz, ncr + 0.6);
        const maxSafeY = minG - (ncr * 1.58 + 5.2);
        if (!branch.mainSpine && (maxSafeY < MIN_FLOOR_Y + 0.2 || cp[1] - maxSafeY > 2.8)) break;
        const cover = minG - (cp[1] + ncr * 1.6);
        let dy;
        if (cover < 9.5) dy = -(0.65 + R() * 0.45);
        else if (cover > 26) dy = (R() - 0.42) * 0.75;
        else dy = (R() - 0.54) * 0.80;
        if (cp[1] + dy > maxSafeY) dy = maxSafeY - cp[1];
        dy = clamp(dy, -1.15, 0.65);
        const ny = Math.max(MIN_FLOOR_Y, cp[1] + dy);
        const cq = [nx, ny, nz];
        this.addCap([cp[0], cp[1] + cr * 0.58, cp[2]], [cq[0], cq[1] + ncr * 0.58, cq[2]], (cr + ncr) * 0.5, cp[1], cq[1], 3, false);
        cp = cq; cr = ncr; left--; cavSegs++; sinceGrotto++;

        // Open into dramatic branching cavern grottos (6..8 total)
        const wantGrotto = grottos < targetGrottos && sinceGrotto >= 3 && (left <= 2 || R() < 0.46);
        if (wantGrotto) {
          const rx = 8.0 + R() * 5.0, rz = 8.0 + R() * 5.0;
          const gPick = pickRoomCenter(cp[0], cp[2], cyw, rx * 0.62, rx, rz, (gx, gz) =>
            Math.hypot(gx - fcx, gz - fcz) < frx + rx * 0.68
            || grottosList.some((m) => Math.hypot(gx - m.x, gz - m.z) < (Math.min(rx, rz) + Math.min(m.rx, m.rz)) * 0.74)
          );
          if (gPick && gPick.minG - MIN_FLOOR_Y >= 12.0) {
            sinceGrotto = 0; grottos++;
            const gcx = gPick.x, gcz = gPick.z;
            cyw = gPick.yaw;
            const gFloor = Math.max(MIN_FLOOR_Y, cp[1] + clamp((gPick.minG - 12.2) - cp[1], -0.95, 0.0));
            const ry = clamp((gPick.minG - gFloor - 5.2) / 1.55, 4.2, 7.6);
            this.addCap([cp[0], cp[1] + cr * 0.58, cp[2]], [gcx, gFloor + 1.8, gcz], 2.55, cp[1], gFloor, 3, false);
            const room = { x: gcx, y: gFloor + ry * 0.55, z: gcz, rx, ry, rz, floor: gFloor, stage: 3, worked: false };
            const outYaw = steerCover(gcx, gcz, cyw, rx * 0.6 + 6, gFloor + 10.5, cavAnchorX, cavAnchorZ, 115);
            const outP = [gcx + Math.sin(outYaw) * rx * 0.54, gFloor, gcz + Math.cos(outYaw) * rz * 0.54];
            this.rooms.push(room);
            grottosList.push(room);
            addGrottoFeatures(room, cp, outP, this.rooms.length - 1);
            const spKind = grottos % 2 === 1 ? 'lair' : 'loot';
            this.caveSpots.push({ kind: spKind, x: gcx, y: gFloor, z: gcz, r: Math.min(rx, rz), deep: true });
            // Fork branching cavern arms off grottos
            if (queue.length < 4 && cavSegs < targetCavernSegs - 4) {
              const sgn = (grottos % 2 === 0 ? 1 : -1);
              queue.push({ p: [gcx, gFloor, gcz], yaw: cyw + sgn * (0.95 + R() * 0.75), r: 2.3, segsLeft: 5 + Math.floor(R() * 4), depth: branch.depth + 1, mainSpine: false });
              if (grottos <= 2 && R() < 0.6 && queue.length < 4) {
                queue.push({ p: [gcx, gFloor, gcz], yaw: cyw - sgn * (1.0 + R() * 0.65), r: 2.2, segsLeft: 4 + Math.floor(R() * 4), depth: branch.depth + 1, mainSpine: false });
              }
            }
            cp = outP; cyw = outYaw;
          }
        } else if (!branched && sinceGrotto >= 2 && queue.length < 4 && cavSegs < targetCavernSegs - 5 && R() < 0.35) {
          branched = true;
          queue.push({ p: cp.slice(), yaw: cyw + (R() < 0.5 ? 1 : -1) * (0.85 + R() * 0.65), r: 2.2, segsLeft: 5 + Math.floor(R() * 4), depth: branch.depth + 1, mainSpine: false });
        }
      }
      ends.push({
        p: cp.slice(), yaw: cyw, depth: branch.depth, mainSpine: branch.mainSpine,
        distMouth: Math.hypot(cp[0] - x, cp[2] - z),
        distForeman: Math.hypot(cp[0] - fcx, cp[2] - fcz),
      });
    }

    // Ensure at least 6 grottos even on unlucky RNG rolls by expanding remaining non-boss endpoints
    ends.sort((u, v) => (v.distForeman + (v.mainSpine ? 25 : 0)) - (u.distForeman + (u.mainSpine ? 25 : 0)));
    for (let i = 1; i < ends.length && grottos < 6; i++) {
      const e = ends[i];
      if (grottosList.some((m) => Math.hypot(e.p[0] - m.x, e.p[2] - m.z) < 16)) continue;
      const rx = 8.0 + R() * 3.5, rz = 8.0 + R() * 3.5;
      const gPick = pickRoomCenter(e.p[0], e.p[2], e.yaw, rx * 0.55, rx, rz, null);
      if (!gPick || gPick.minG - MIN_FLOOR_Y < 12.0) continue;
      const gcx = gPick.x, gcz = gPick.z;
      const gFloor = Math.max(MIN_FLOOR_Y, e.p[1] + clamp((gPick.minG - 12.2) - e.p[1], -0.95, 0.0));
      const ry = clamp((gPick.minG - gFloor - 5.2) / 1.55, 4.2, 7.2);
      this.addCap([e.p[0], e.p[1] + 1.4, e.p[2]], [gcx, gFloor + 1.6, gcz], 2.4, e.p[1], gFloor, 3, false);
      const room = { x: gcx, y: gFloor + ry * 0.55, z: gcz, rx, ry, rz, floor: gFloor, stage: 3, worked: false };
      this.rooms.push(room);
      grottosList.push(room);
      grottos++;
      addGrottoFeatures(room, e.p, null, this.rooms.length - 1);
      this.caveSpots.push({ kind: grottos % 2 === 1 ? 'lair' : 'loot', x: gcx, y: gFloor, z: gcz, r: Math.min(rx, rz), deep: true });
    }

    // Populate deep cavern creatures across grottos:
    // ~4-6 total rats (2-3 in shaft + 2-3 in upper caverns), ~3-4 total silverfish (1-2 side drifts + 2 damp grottos), 2-3 centipedes in big deep grottos!
    let rats = this.creatureSpots.filter((s) => s.kind === 'rat').length;
    let silver = this.creatureSpots.filter((s) => s.kind === 'silverfish').length;
    let centis = 0;
    for (let gi = 0; gi < grottosList.length; gi++) {
      const gr = grottosList[gi];
      const rad = Math.min(gr.rx, gr.rz);
      if (gi < 2 && rats < 5) {
        this.creatureSpots.push({ kind: 'rat', x: gr.x, y: gr.floor, z: gr.z, r: rad * 0.75 });
        rats++;
      } else if (silver < 4 && (gi % 2 === 0 || rad < 9.2)) {
        this.creatureSpots.push({ kind: 'silverfish', x: gr.x, y: gr.floor, z: gr.z, r: rad * 0.75 });
        silver++;
      } else if (centis < 3) {
        this.creatureSpots.push({ kind: 'centipede', x: gr.x, y: gr.floor, z: gr.z, r: rad * 0.8 });
        centis++;
      } else if (rats < 6) {
        this.creatureSpots.push({ kind: 'rat', x: gr.x, y: gr.floor, z: gr.z, r: rad * 0.75 });
        rats++;
      }
    }
    // Guarantee at least 2 giant centipedes in the largest deep grottos
    if (centis < 2 && grottosList.length) {
      const bigs = [...grottosList].sort((a, b) => Math.min(b.rx, b.rz) - Math.min(a.rx, a.rz));
      for (const gr of bigs) {
        if (centis >= 2) break;
        if (this.creatureSpots.some((s) => s.kind === 'centipede' && Math.hypot(s.x - gr.x, s.z - gr.z) < 6)) continue;
        this.creatureSpots.push({ kind: 'centipede', x: gr.x, y: gr.floor, z: gr.z, r: Math.min(gr.rx, gr.rz) * 0.8 });
        centis++;
      }
    }

    // ---- Stage 4: The Ossuary Sanctum (Progression Boss #2 Arena) ----
    const ep = ends[0] || { p: cavernStart.slice(), yaw: exitYaw };
    const brx = 14.5 + R() * 2.0, brz = 14.5 + R() * 2.0; // 14.5..16.5 m
    const bPick = pickRoomCenter(ep.p[0], ep.p[2], ep.yaw, brx * 0.85, brx, brz, null) || {
      x: ep.p[0] + Math.sin(ep.yaw) * brx * 0.82, z: ep.p[2] + Math.cos(ep.yaw) * brz * 0.82,
      yaw: ep.yaw, minG: roomMinGround(ep.p[0], ep.p[2], brx, brz),
    };
    const byw = bPick.yaw;
    const bcx = bPick.x, bcz = bPick.z;
    const bFloor = Math.max(MIN_FLOOR_Y, ep.p[1] + clamp((bPick.minG - 17.5) - ep.p[1], -1.2, -0.35));
    const bry = clamp((bPick.minG - bFloor - 5.4) / 1.52, 6.4, 11.2);
    // Grand cathedral entry gallery connecting final cavern corridor cleanly into the Sanctum
    this.addCap([ep.p[0], ep.p[1] + 1.8, ep.p[2]], [bcx, bFloor + 2.2, bcz], 3.2, ep.p[1], bFloor, 4, false);
    const bossRoom = { x: bcx, y: bFloor + bry * 0.52, z: bcz, rx: brx, ry: bry, rz: brz, floor: bFloor, stage: 4, worked: false, isBoss: true, isEnd: true };
    this.rooms.push(bossRoom);
    this.bossRoom = bossRoom;
    this.bossYaw = byw;
    this.bossSpot = { x: bcx, y: bFloor, z: bcz, r: Math.min(brx, brz) };

    // Connected max-slope elevation relaxation:
    // Guarantees ZERO vertical ledges/steps anywhere in the dungeon (every joint shares one exact elevation, every ramp <= 11.5 deg)
    // while keeping all tunnels & rooms buried safely beneath the mountain surface!
    const nodes = [];
    const getNode = (nx, nz, initY, pin = false) => {
      for (let i = 0; i < nodes.length; i++) {
        if (Math.hypot(nodes[i].x - nx, nodes[i].z - nz) < 0.85) {
          if (pin) { nodes[i].y = initY; nodes[i].pin = true; }
          return i;
        }
      }
      nodes.push({ x: nx, z: nz, y: initY, maxY: 1e9, pin });
      return nodes.length - 1;
    };
    const edges = [];
    const walkEdges = [];
    const capNodes = [];
    const capOffA = [], capOffB = [];
    const reqCovAt = (px, pz) => clamp((Math.hypot(px - x, pz - z) - 5.0) * 0.30, 0.35, 3.8);
    for (let ci = 0; ci < this.caps.length; ci++) {
      const c = this.caps[ci];
      const u = getNode(c.a[0], c.a[2], c.fa, ci === 0);
      const v = getNode(c.b[0], c.b[2], c.fb, false);
      capNodes.push([u, v]);
      capOffA.push(c.a[1] - c.fa);
      capOffB.push(c.b[1] - c.fb);
      const segLen = Math.hypot(c.b[0] - c.a[0], c.b[2] - c.a[2]);
      const maxD = clamp(segLen * 0.20, 0.45, 1.30);
      edges.push({ u, v, maxD });
      walkEdges.push({ u, v });
      if (ci >= 1) {
        const div = c.worked ? 1.04 : 1.14;
        const minG = Math.min(
          segMinGround(c.a[0], c.a[2], c.b[0], c.b[2], c.r + 0.5),
          this.surfaceAt(c.a[0], c.a[2]), this.surfaceAt(c.b[0], c.b[2]),
          this.surfaceAt((c.a[0] + c.b[0]) * 0.5, (c.a[2] + c.b[2]) * 0.5)
        );
        const covA = reqCovAt(c.a[0], c.a[2]), covB = reqCovAt(c.b[0], c.b[2]);
        nodes[u].maxY = Math.min(nodes[u].maxY, minG - (capOffA[ci] + c.r / div + 0.5 + covA));
        nodes[v].maxY = Math.min(nodes[v].maxY, minG - (capOffB[ci] + c.r / div + 0.5 + covB));
      }
    }
    const roomNodes = [];
    for (const rm of this.rooms) {
      const rn = getNode(rm.x, rm.z, rm.floor, false);
      roomNodes.push(rn);
      let minG = roomMinGround(rm.x, rm.z, rm.rx, rm.rz);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        minG = Math.min(minG, this.surfaceAt(rm.x + Math.cos(a) * rm.rx * 0.85, rm.z + Math.sin(a) * rm.rz * 0.85));
      }
      rm._minG = minG;
      const minHeadroom = rm.isBoss ? 7.4 : rm.isForeman ? 6.4 : rm.stage === 1 ? 4.8 : 6.0;
      nodes[rn].maxY = Math.min(nodes[rn].maxY, minG - (minHeadroom + 3.8));
      // Link every tunnel endpoint inside or touching this room seamlessly to the room floor
      for (let ni = 0; ni < nodes.length; ni++) {
        if (ni === rn) continue;
        const qd = Math.hypot((nodes[ni].x - rm.x) / (rm.rx + 1.8), (nodes[ni].z - rm.z) / (rm.rz + 1.8));
        if (qd <= 1.0) {
          const dist = Math.hypot(nodes[ni].x - rm.x, nodes[ni].z - rm.z);
          edges.push({ u: rn, v: ni, maxD: clamp(dist * 0.14, 0.0, 0.75) });
          // Only add to walkEdges if the node is strictly inside the carved room footprint (never through rock wall!)
          const qIn = Math.hypot((nodes[ni].x - rm.x) / rm.rx, (nodes[ni].z - rm.z) / rm.rz);
          if (qIn <= 0.80) walkEdges.push({ u: rn, v: ni, room: rm, qIn });
        }
      }
    }
    // Link any intersecting/crossing tunnels (within r1+r2+0.5 in XZ and 6m vertically) so crossings meet smoothly without carving a vertical pit
    for (let i = 0; i < this.caps.length; i++) {
      const a = this.caps[i], maX = (a.a[0] + a.b[0]) * 0.5, maZ = (a.a[2] + a.b[2]) * 0.5;
      for (let j = i + 1; j < this.caps.length; j++) {
        const b = this.caps[j];
        const [ui, vi] = capNodes[i], [uj, vj] = capNodes[j];
        if (ui === uj || ui === vj || vi === uj || vi === vj) continue;
        const mbX = (b.a[0] + b.b[0]) * 0.5, mbZ = (b.a[2] + b.b[2]) * 0.5;
        const reach = (Math.hypot(a.b[0] - a.a[0], a.b[2] - a.a[2]) + Math.hypot(b.b[0] - b.a[0], b.b[2] - b.a[2])) * 0.5 + a.r + b.r + 1.0;
        if (Math.hypot(maX - mbX, maZ - mbZ) > reach) continue;
        if (Math.abs(Math.min(a.fa, a.fb) - Math.min(b.fa, b.fb)) > 6.5) continue;
        // Check closest endpoint pair
        for (const nu of [ui, vi]) for (const nv of [uj, vj]) {
          const d = Math.hypot(nodes[nu].x - nodes[nv].x, nodes[nu].z - nodes[nv].z);
          if (d < a.r + b.r + 0.8) edges.push({ u: nu, v: nv, maxD: clamp(d * 0.18, 0.25, 0.85) });
        }
      }
    }
    // Compute exact reachable lower bound from pinned mouth node so no deep terrain dip can ever create a cliff at the mouth!
    const minFromMouth = new Float64Array(nodes.length).fill(-1e9);
    const maxFromMouth = new Float64Array(nodes.length).fill(1e9);
    for (let i = 0; i < nodes.length; i++) if (nodes[i].pin) { minFromMouth[i] = nodes[i].y; maxFromMouth[i] = nodes[i].y; }
    for (let iter = 0; iter < nodes.length; iter++) {
      let ch = false;
      for (const e of edges) {
        if (minFromMouth[e.u] - e.maxD > minFromMouth[e.v] + 1e-4) { minFromMouth[e.v] = minFromMouth[e.u] - e.maxD; ch = true; }
        if (minFromMouth[e.v] - e.maxD > minFromMouth[e.u] + 1e-4) { minFromMouth[e.u] = minFromMouth[e.v] - e.maxD; ch = true; }
        if (maxFromMouth[e.u] + e.maxD < maxFromMouth[e.v] - 1e-4) { maxFromMouth[e.v] = maxFromMouth[e.u] + e.maxD; ch = true; }
        if (maxFromMouth[e.v] + e.maxD < maxFromMouth[e.u] - 1e-4) { maxFromMouth[e.u] = maxFromMouth[e.v] + e.maxD; ch = true; }
      }
      if (!ch) break;
    }
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n.pin) n.y = clamp(Math.min(n.y, n.maxY), Math.max(WATER + 1.8, minFromMouth[i]), maxFromMouth[i]);
    }
    for (let iter = 0; iter < 56; iter++) {
      let moved = false;
      for (const e of edges) {
        const a = nodes[e.u], b = nodes[e.v];
        if (a.y - b.y > e.maxD + 1e-4) {
          const lo = Math.max(WATER + 1.8, minFromMouth[e.u]);
          if (!a.pin && b.y + e.maxD >= lo - 1e-4) { a.y = b.y + e.maxD; moved = true; }
          else if (!b.pin) { const ny = Math.min(b.maxY, a.y - e.maxD); if (ny > b.y + 1e-4) { b.y = ny; moved = true; } }
        } else if (b.y - a.y > e.maxD + 1e-4) {
          const lo = Math.max(WATER + 1.8, minFromMouth[e.v]);
          if (!b.pin && a.y + e.maxD >= lo - 1e-4) { b.y = a.y + e.maxD; moved = true; }
          else if (!a.pin) { const ny = Math.min(a.maxY, b.y - e.maxD); if (ny > a.y + 1e-4) { a.y = ny; moved = true; } }
        }
      }
      if (!moved) break;
    }
    // Write relaxed elevations back to every cap, drift, room, pool, pillar, spike, and spot
    for (let ci = 0; ci < this.caps.length; ci++) {
      const c = this.caps[ci], [u, v] = capNodes[ci];
      c.fa = nodes[u].y; c.fb = nodes[v].y;
      c.a[1] = c.fa + capOffA[ci]; c.b[1] = c.fb + capOffB[ci];
    }
    for (const dr of this.mineDrifts) {
      const c = this.caps[dr.capIdx];
      if (!c) continue;
      dr.fa = c.fa; dr.fb = c.fb; dr.a[1] = c.fa; dr.b[1] = c.fb;
    }
    for (let ri = 0; ri < this.rooms.length; ri++) {
      const rm = this.rooms[ri];
      rm.floor = nodes[roomNodes[ri]].y;
      const avail = (rm._minG ?? (rm.floor + 20)) - 3.8 - rm.floor;
      const maxRy = Math.max(3.0, (avail - 0.5) / 1.52);
      if (rm.ry > maxRy) rm.ry = maxRy;
      rm.y = rm.floor + rm.ry * (rm.worked || rm.isBoss ? 0.52 : 0.55);
      if (rm.isForeman && this.foremanSpot) this.foremanSpot.y = rm.floor;
      if (rm.isBoss && this.bossSpot) this.bossSpot.y = rm.floor;
    }
    // Recompute every pool, pillar & spike cleanly once from its owning room's post-relaxation floor/ry (zero double-shifting or ceiling detachment)
    for (const po of this.pools) {
      const rm = this.rooms[po.roomIdx]; if (!rm) continue;
      po.floor = rm.floor; po.y = rm.floor - 0.06;
    }
    for (const pl of this.pillars) {
      const rm = this.rooms[pl.roomIdx]; if (!rm) continue;
      pl.y0 = rm.floor - 0.45; pl.y1 = rm.y + rm.ry * 0.96;
    }
    for (const sp of this.spikes) {
      const rm = this.rooms[sp.roomIdx]; if (!rm) continue;
      sp.y = sp.down ? rm.y + rm.ry * 0.88 * sp.radD : rm.floor;
    }
    // Keep pre-validation spot ref heights aligned to relaxed floors
    for (const sp of [...this.mineSpots, ...this.caveSpots, ...this.creatureSpots]) {
      let bestD = 1e9, bestY = sp.y;
      for (const n of nodes) { const d = Math.hypot(n.x - sp.x, n.z - sp.z); if (d < bestD) { bestD = d; bestY = n.y; } }
      sp.y = bestY;
    }

    // Save walk graph for exact SDF-verified BFS after index() builds spatial bins (0 solid-rock shortcuts guaranteed!)
    this._walkGraph = {
      nodes,
      walkEdges,
      startN: this.rooms.indexOf(foremanRoom) >= 0 ? roomNodes[this.rooms.indexOf(foremanRoom)] : -1,
      goalN: this.rooms.indexOf(bossRoom) >= 0 ? roomNodes[this.rooms.indexOf(bossRoom)] : -1,
    };
    this.sanctumPath = [];
    const lastCap = this.caps[this.caps.length - 1];
    this.bossEntry = lastCap ? {
      a: [lastCap.a[0], lastCap.fa, lastCap.a[2]],
      b: [lastCap.b[0], lastCap.fb, lastCap.b[2]],
      r: lastCap.r,
    } : null;

    // 4 dramatic ring-spaced rock pillars around the outer perimeter (keeping central 10 m radius completely open!)
    // Also prune any Stage 3 pillars/spikes/pools that accidentally intrude into the Sanctum or Foreman arenas
    // Prune any floor stalagmites or pillars that obstruct ANY tunnel corridor centerline (keep walkways & doorways 100% open!)
    const capClear = (px, pz, rad) => {
      for (const c of this.caps) {
        const vx = c.b[0] - c.a[0], vz = c.b[2] - c.a[2], l2 = vx * vx + vz * vz || 1e-6;
        const t = clamp(((px - c.a[0]) * vx + (pz - c.a[2]) * vz) / l2, 0, 1);
        const dx = px - (c.a[0] + vx * t), dz = pz - (c.a[2] + vz * t);
        if (dx * dx + dz * dz < (rad + 1.65) * (rad + 1.65)) return false;
      }
      return true;
    };
    this.pillars = this.pillars.filter((pl) => Math.hypot(pl.x - bcx, pl.z - bcz) > 10.8 && Math.hypot(pl.x - fcx, pl.z - fcz) > 8.5 && capClear(pl.x, pl.z, Math.max(pl.r0, pl.r1)));
    this.spikes = this.spikes.filter((sp) => Math.hypot(sp.x - bcx, sp.z - bcz) > 10.5 && Math.hypot(sp.x - fcx, sp.z - fcz) > 8.0 && (sp.down || capClear(sp.x, sp.z, sp.r)));
    this.pools = this.pools.filter((po) => Math.hypot(po.x - bcx, po.z - bcz) > po.r + 10.2 && Math.hypot(po.x - fcx, po.z - fcz) > po.r + 8.0 && capClear(po.x, po.z, po.r * 0.5));
    const entryAng = Math.atan2(ep.p[2] - bcz, ep.p[0] - bcx);
    const bossRoomIdx = this.rooms.indexOf(bossRoom);
    for (let k = 0; k < 4; k++) {
      const pa = entryAng + Math.PI * 0.25 + k * (Math.PI * 0.5);
      const px = bcx + Math.cos(pa) * Math.max(11.6, brx * 0.76);
      const pz = bcz + Math.sin(pa) * Math.max(11.6, brz * 0.76);
      const rBot = 1.15 + R() * 0.25;
      this.pillars.push({ x: px, z: pz, y0: bossRoom.floor - 0.5, y1: bossRoom.y + bossRoom.ry * 0.96, r0: rBot, rm: rBot * 0.65, r1: rBot * 1.05, sanctum: true, roomIdx: bossRoomIdx });
    }
    // High ceiling stalactites ringing the outer vault (outside central 10 m)
    for (let i = 0; i < 14; i++) {
      const a2 = (i / 14) * Math.PI * 2 + (R() - 0.5) * 0.25, d = 0.70 + R() * 0.18;
      const sx = bcx + Math.cos(a2) * brx * d, sz = bcz + Math.sin(a2) * brz * d;
      const radD = Math.sqrt(Math.max(0.08, 1 - d * d));
      this.spikes.push({ x: sx, z: sz, y: bossRoom.y + bossRoom.ry * 0.88 * radD, h: 1.8 + R() * 2.8, r: 0.45 + R() * 0.55, down: true, roomIdx: bossRoomIdx, radD });
    }

    // Keep every hanging stalactite high enough overhead (>= 2.3 m above floor) so it never snags movement or camera
    for (const sp of this.spikes) {
      if (!sp.down) continue;
      let refF = sp.y - sp.h - 4;
      for (const rm of this.rooms) if (Math.hypot(sp.x - rm.x, sp.z - rm.z) < Math.max(rm.rx, rm.rz) + 2) { refF = Math.max(refF, rm.floor); }
      const maxH = sp.y - (refF + 2.35);
      if (sp.h > maxH) sp.h = Math.max(0.4, maxH);
    }

    // Mirror key spots for generic cave inspectors
    this.spots = [
      ...this.mineSpots,
      { ...this.foremanSpot, kind: 'foreman' },
      ...this.caveSpots,
      { ...this.bossSpot, kind: 'end', deep: true },
    ];
  }

  addCap(a, b, r, fa, fb, stage = 1, worked = false) {
    this.caps.push({ a, b, r, fa, fb, stage, worked });
  }

  // ---------------- spatial binning ----------------
  index() {
    const items = [
      ...this.caps.map((c) => ({
        c,
        x0: Math.min(c.a[0], c.b[0]) - c.r - 2.2,
        x1: Math.max(c.a[0], c.b[0]) + c.r + 2.2,
        z0: Math.min(c.a[2], c.b[2]) - c.r - 2.2,
        z1: Math.max(c.a[2], c.b[2]) + c.r + 2.2,
        y0: Math.min(c.fa, c.fb) - 1.6,
        y1: Math.max(c.a[1], c.b[1]) + c.r + 2.2,
      })),
      ...this.rooms.map((m) => ({
        m,
        x0: m.x - m.rx - 2.2,
        x1: m.x + m.rx + 2.2,
        z0: m.z - m.rz - 2.2,
        z1: m.z + m.rz + 2.2,
        y0: m.floor - 1.6,
        y1: m.y + m.ry + 2.2,
      })),
    ];
    const B = { x0: 1e9, y0: 1e9, z0: 1e9, x1: -1e9, y1: -1e9, z1: -1e9 };
    for (const it of items) {
      B.x0 = Math.min(B.x0, it.x0); B.y0 = Math.min(B.y0, it.y0); B.z0 = Math.min(B.z0, it.z0);
      B.x1 = Math.max(B.x1, it.x1); B.y1 = Math.max(B.y1, it.y1); B.z1 = Math.max(B.z1, it.z1);
    }
    this.bounds = B;
    this.bins = new Map();
    const binAdd = (map, x0, z0, x1, z1, val) => {
      for (let i = Math.floor(x0 / BIN); i <= Math.floor(x1 / BIN); i++) {
        for (let k = Math.floor(z0 / BIN); k <= Math.floor(z1 / BIN); k++) {
          const key = i * 100003 + k;
          let L = map.get(key);
          if (!L) map.set(key, (L = []));
          L.push(val);
        }
      }
    };
    for (const it of items) binAdd(this.bins, it.x0, it.z0, it.x1, it.z1, it);
    this.spikeBins = new Map();
    for (const s of this.spikes) binAdd(this.spikeBins, s.x - s.r - 1.2, s.z - s.r - 1.2, s.x + s.r + 1.2, s.z + s.r + 1.2, s);
    this.pillarBins = new Map();
    for (const pl of this.pillars) {
      const rm = Math.max(pl.r0, pl.r1) + 1.6;
      binAdd(this.pillarBins, pl.x - rm, pl.z - rm, pl.x + rm, pl.z + rm, pl);
    }
    this.poolBins = new Map();
    for (const po of this.pools) binAdd(this.poolBins, po.x - po.r - 1.2, po.z - po.r - 1.2, po.x + po.r + 1.2, po.z + po.r + 1.2, po);
  }

  // Exact SDF-verified BFS from Foreman's Hoist Hall -> Ossuary Sanctum (zero solid-rock or pillar-clipping shortcuts!)
  computeSanctumPath() {
    const wg = this._walkGraph;
    this._walkGraph = null;
    this.sanctumPath = [];
    if (!wg || wg.startN < 0 || wg.goalN < 0) return;
    const { nodes, walkEdges, startN, goalN } = wg;
    const clearSeg = (a, b) => {
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(4, Math.ceil(dist / 0.9));
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t), z = lerp(a.z, b.z, t);
        if (this.sdf(x, y + 1.05, z) > -0.32) return false;
      }
      return true;
    };
    const adj = Array.from({ length: nodes.length }, () => []);
    for (const e of walkEdges) {
      if (e.room && Math.abs(nodes[e.u].y - nodes[e.v].y) > 1.8) continue;
      if (e.room && e.qIn > 0.65 && !clearSeg(nodes[e.u], nodes[e.v])) continue;
      adj[e.u].push(e.v); adj[e.v].push(e.u);
    }
    const prev = new Int32Array(nodes.length).fill(-1);
    const vis = new Uint8Array(nodes.length);
    const q = [startN]; vis[startN] = 1;
    for (let h = 0; h < q.length; h++) {
      const cur = q[h];
      if (cur === goalN) break;
      for (const nxt of adj[cur]) if (!vis[nxt]) { vis[nxt] = 1; prev[nxt] = cur; q.push(nxt); }
    }
    if (vis[goalN]) {
      const rev = [];
      for (let cur = goalN; cur !== -1; cur = prev[cur]) rev.push(nodes[cur]);
      rev.reverse();
      this.sanctumPath = rev.map((n) => ({ x: n.x, y: n.y, z: n.z }));
    }
  }

  // Ensure every spawn/creature/boss spot sits on real open floor away from pillars or walls
  validateSpots() {
    const snapOpen = (sp, clr = 0.65) => {
      if (!sp) return false;
      const probeH = Math.max(1.0, clr + 0.35);
      const fy0 = this.floorAt(sp.x, sp.z, sp.y + 0.9);
      if (fy0 !== null && this.sdf(sp.x, fy0 + probeH, sp.z) < -clr) { sp.y = fy0; return true; }
      for (let rad = 1.0; rad <= Math.min(5.0, (sp.r || 3) * 0.7); rad += 1.0) {
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2, nx = sp.x + Math.cos(a) * rad, nz = sp.z + Math.sin(a) * rad;
          const fy = this.floorAt(nx, nz, sp.y + 0.9);
          if (fy !== null && this.sdf(nx, fy + probeH, nz) < -clr) { sp.x = nx; sp.y = fy; sp.z = nz; return true; }
        }
      }
      return false;
    };
    snapOpen(this.foremanSpot, 1.0);
    snapOpen(this.bossSpot, 1.0);
    this.mineSpots = this.mineSpots.filter((s) => snapOpen(s, 0.55));
    this.caveSpots = this.caveSpots.filter((s) => snapOpen(s, 0.65));
    this.creatureSpots = this.creatureSpots.filter((s) => snapOpen(s, 0.55));
    this.spots = [
      ...this.mineSpots,
      ...(this.foremanSpot ? [{ ...this.foremanSpot, kind: 'foreman' }] : []),
      ...this.caveSpots,
      ...(this.bossSpot ? [{ ...this.bossSpot, kind: 'end', deep: true }] : []),
    ];
  }

  // ---------------- the signed distance field ----------------
  sdf(x, y, z) {
    const key = Math.floor(x / BIN) * 100003 + Math.floor(z / BIN);
    const L = this.bins.get(key);
    if (!L) return 4;
    let d = 4, near = false, bestE = 1e9, worked = false, flatFloor = false, refFloor = -1e9;
    for (const it of L) {
      if (y < it.y0 - 2 || y > it.y1 + 2) continue;
      let e, fl;
      if (it.c) {
        const { a, b, r, fa, fb, worked: wk } = it.c;
        const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
        const denom = bx * bx + by * by + bz * bz || 1e-6;
        const t = clamp(((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / denom, 0, 1);
        const dx = x - a[0] - bx * t, dy = (y - a[1] - by * t) * (wk ? 1.04 : 1.14), dz = z - a[2] - bz * t;
        fl = lerp(fa, fb, t);
        e = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz) - r, fl - y);
        if (e < bestE) { bestE = e; worked = wk; flatFloor = wk; refFloor = fl; }
      } else {
        const m = it.m;
        const qx = (x - m.x) / m.rx, qy = (y - m.y) / m.ry, qz = (z - m.z) / m.rz;
        fl = m.floor;
        e = Math.max((Math.sqrt(qx * qx + qy * qy + qz * qz) - 1) * Math.min(m.rx, m.ry, m.rz), fl - y);
        if (e < bestE) { bestE = e; worked = !!m.worked; flatFloor = !!(m.worked || m.isBoss); refFloor = fl; }
      }
      if (e < 3) near = true;
      d = smin(d, e, 1.15);
    }
    if (!near) return d;

    // Shallow rock basins for underground grotto pools
    const PO = this.poolBins.get(key);
    if (PO) for (const po of PO) {
      if (y > po.floor + 1.2 || y < po.floor - 1.2) continue;
      const dist = Math.hypot(x - po.x, z - po.z);
      if (dist < po.r + 1.0) {
        const basin = Math.max(dist - po.r, (po.floor - 0.36) - y);
        d = smin(d, basin, 0.45);
      }
    }

    // Thick natural & Sanctum floor-to-ceiling rock pillars
    const PL = this.pillarBins.get(key);
    if (PL) for (const pl of PL) {
      if (y < pl.y0 - 0.5 || y > pl.y1 + 0.5) continue;
      const u = clamp((y - pl.y0) / Math.max(0.1, pl.y1 - pl.y0), 0, 1);
      const pr = u < 0.5 ? lerp(pl.r0, pl.rm, u * 2) : lerp(pl.rm, pl.r1, (u - 0.5) * 2);
      const pd = Math.hypot(x - pl.x, z - pl.z) - pr;
      d = Math.max(d, -pd);
    }

    // Rock roughness: walls & ceilings of wild caverns stay jagged, while all walkable floors stay smooth and ledge-free
    let roughAmp = worked ? 0.42 : 1.0;
    if (Math.abs(y - refFloor) < 0.75) roughAmp = flatFloor ? 0.10 : 0.14;
    d += ((vn3(x * 0.32, y * 0.45, z * 0.32) - 0.5) * 1.05 + (vn3(x * 1.05 + 7, y * 1.05, z * 1.05) - 0.5) * 0.32) * roughAmp;

    // Stalactites & stalagmites
    const S = this.spikeBins.get(key);
    if (S) for (const s of S) {
      const k = s.down ? (s.y - y) / s.h : (y - s.y) / s.h;
      if (k < 0 || k > 1) continue;
      const cd = Math.hypot(x - s.x, z - s.z) - s.r * (1 - k);
      d = Math.max(d, -cd);
    }
    return d;
  }

  // Dominant dungeon stage (1-2: mineshaft/hoist hall, 3: deep caverns, 4: Ossuary Sanctum) for vertex tinting
  stageAt(x, y, z) {
    if (this.bossRoom) {
      const m = this.bossRoom;
      const d = Math.hypot((x - m.x) / (m.rx + 4), (z - m.z) / (m.rz + 4));
      if (d < 1.15 && y >= m.floor - 2 && y <= m.y + m.ry + 3) return 4;
    }
    const key = Math.floor(x / BIN) * 100003 + Math.floor(z / BIN);
    const L = this.bins.get(key);
    if (!L) return 3;
    let bestE = 1e9, st = 3;
    for (const it of L) {
      if (y < it.y0 - 3 || y > it.y1 + 3) continue;
      let e, s;
      if (it.c) {
        const { a, b, r, stage } = it.c;
        const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
        const t = clamp(((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / (bx * bx + by * by + bz * bz || 1e-6), 0, 1);
        e = Math.hypot(x - a[0] - bx * t, y - a[1] - by * t, z - a[2] - bz * t) - r;
        s = stage;
      } else {
        const m = it.m;
        e = (Math.hypot((x - m.x) / m.rx, (y - m.y) / m.ry, (z - m.z) / m.rz) - 1) * Math.min(m.rx, m.ry, m.rz);
        s = m.stage;
      }
      if (e < bestE) { bestE = e; st = s; }
    }
    return st;
  }

  floorAt(x, z, y) {
    const b = this.bounds;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || y < b.y0 - 2 || y > b.y1 + 3) return null;
    let yy = null;
    for (const oy of [0.9, 0.35, 1.45, 0.08]) {
      if (this.sdf(x, y + oy, z) <= 0) { yy = y + oy; break; }
    }
    if (yy === null) return null;
    for (let i = 0; i < 48; i++) {
      const n = yy - 0.25;
      if (this.sdf(x, n, z) > 0) {
        let lo = n, hi = yy;
        for (let k = 0; k < 5; k++) {
          const m = (lo + hi) * 0.5;
          if (this.sdf(x, m, z) > 0) lo = m;
          else hi = m;
        }
        return lo;
      }
      yy = n;
    }
    return null;
  }

  push(p, y, r) {
    // Probe at torso height (y + 1.05) so gentle floor ramps/ripples never falsely trigger horizontal wall pushback
    const yc = y + 1.05, d = this.sdf(p.x, yc, p.z);
    if (d <= -r) return false;
    const surfHere = this.surfaceAt(p.x, p.z);
    // If embedded in solid rock (d >= 0), only rescue bodies genuinely underground inside the mine
    if (d >= 0) {
      if (d > 1.8 || surfHere < y + 1.2) return false;
    }
    const e = 0.22;
    const gx = this.sdf(p.x + e, yc, p.z) - this.sdf(p.x - e, yc, p.z);
    const gy = this.sdf(p.x, yc + e, p.z) - this.sdf(p.x, yc - e, p.z);
    const gz = this.sdf(p.x, yc, p.z + e) - this.sdf(p.x, yc, p.z - e);
    const l2 = Math.hypot(gx, gz), l3 = Math.hypot(l2, gy);
    if (l3 < 1e-4 || l2 < l3 * 0.18) return false;
    // Never push horizontally off a walkable floor or ramp (outward normal ny = -gy/l3 pointing upward > 0.48)
    if (-gy / l3 > 0.48) return false;
    const wx = p.x + gx / l2 * r, wz = p.z + gz / l2 * r;
    const m = this.mouth;
    const nearMouthAir = m && Math.hypot(p.x - m.a[0], p.z - m.a[2]) < m.r + 3.2;
    if (nearMouthAir && this.surfaceAt(wx, wz) < y + 0.65) return false;
    const k = Math.min(0.85, d + r + (d >= 0 ? 0.04 : 0));
    p.x -= gx / l2 * k;
    p.z -= gz / l2 * k;
    return true;
  }

  ray(ax, ay, az, bx, by, bz) {
    const B = this.bounds;
    const minX = Math.min(ax, bx), maxX = Math.max(ax, bx);
    const minZ = Math.min(az, bz), maxZ = Math.max(az, bz);
    if (maxX < B.x0 || minX > B.x1 || maxZ < B.z0 || minZ > B.z1) return 1;
    const dist = Math.hypot(bx - ax, by - ay, bz - az);
    if (dist < 1e-4) return 1;
    const steps = clamp(Math.ceil(dist / 0.55), 8, 60);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (this.sdf(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t) > -0.35) {
        return (i - 1) / steps;
      }
    }
    return 1;
  }

  // ---------------- Surface Nets Rock Mesh (CELL = 1.15) ----------------
  *buildMesh() {
    const B = this.bounds;
    const nx = Math.ceil((B.x1 - B.x0) / CELL) + 1;
    const ny = Math.ceil((B.y1 - B.y0) / CELL) + 1;
    const nz = Math.ceil((B.z1 - B.z0) / CELL) + 1;
    const F = new Float32Array(nx * ny * nz);
    const idx = (i, j, k) => (k * ny + j) * nx + i;

    for (let k = 0; k < nz; k++) {
      for (let i = 0; i < nx; i++) {
        const x = B.x0 + i * CELL, z = B.z0 + k * CELL;
        if (!this.bins.get(Math.floor(x / BIN) * 100003 + Math.floor(z / BIN))) {
          for (let j = 0; j < ny; j++) F[idx(i, j, k)] = 4;
          continue;
        }
        for (let j = 0; j < ny; j++) F[idx(i, j, k)] = this.sdf(x, B.y0 + j * CELL, z);
      }
      if ((k & 1) === 1) yield;
    }

    const V = new Int32Array(nx * ny * nz).fill(-1), P = [], N = [];
    for (let k = 0; k < nz - 1; k++) {
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
        let mask = 0, sx = 0, sy = 0, sz = 0, n = 0;
        const c = [];
        for (let q = 0; q < 8; q++) {
          const v = F[idx(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))];
          c.push(v);
          if (v < 0) mask |= 1 << q;
        }
        if (mask === 0 || mask === 255) continue;
        for (const [q0, q1] of EDGES) {
          const a = c[q0], b = c[q1];
          if ((a < 0) === (b < 0)) continue;
          const t = a / (a - b);
          sx += (q0 & 1) + (((q1 & 1) - (q0 & 1)) * t);
          sy += ((q0 >> 1) & 1) + ((((q1 >> 1) & 1) - ((q0 >> 1) & 1)) * t);
          sz += (q0 >> 2) + (((q1 >> 2) - (q0 >> 2)) * t);
          n++;
        }
        const px = B.x0 + (i + sx / n) * CELL, py = B.y0 + (j + sy / n) * CELL, pz = B.z0 + (k + sz / n) * CELL;
        const gx = (c[1] + c[3] + c[5] + c[7]) - (c[0] + c[2] + c[4] + c[6]);
        const gy = (c[2] + c[3] + c[6] + c[7]) - (c[0] + c[1] + c[4] + c[5]);
        const gz = (c[4] + c[5] + c[6] + c[7]) - (c[0] + c[1] + c[2] + c[3]);
        const l = Math.hypot(gx, gy, gz) || 1;
        V[idx(i, j, k)] = P.length / 3;
        P.push(px, py, pz);
        N.push(-gx / l, -gy / l, -gz / l);
      }
      if ((k & 15) === 15) yield;
    }
    yield;

    const I = [];
    const quad = (a, b, c2, d, flip) => {
      if (a < 0 || b < 0 || c2 < 0 || d < 0) return;
      if (flip) I.push(a, c2, b, a, d, c2);
      else I.push(a, b, c2, a, c2, d);
    };
    for (let k = 1; k < nz - 1; k++) {
      for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
        const s0 = F[idx(i, j, k)] < 0;
        if (s0 !== (F[idx(i + 1, j, k)] < 0)) quad(V[idx(i, j, k)], V[idx(i, j - 1, k)], V[idx(i, j - 1, k - 1)], V[idx(i, j, k - 1)], s0);
        if (s0 !== (F[idx(i, j + 1, k)] < 0)) quad(V[idx(i, j, k)], V[idx(i, j, k - 1)], V[idx(i - 1, j, k - 1)], V[idx(i - 1, j, k)], s0);
        if (s0 !== (F[idx(i, j, k + 1)] < 0)) quad(V[idx(i, j, k)], V[idx(i - 1, j, k)], V[idx(i - 1, j - 1, k)], V[idx(i, j - 1, k)], s0);
      }
      if ((k & 15) === 15) yield;
    }

    // Align triangle winding to inward-facing surface normal
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c2 = I[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c2] - P[a], vy = P[c2 + 1] - P[a + 1], vz = P[c2 + 2] - P[a + 2];
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      if (fx * N[a] + fy * N[a + 1] + fz * N[a + 2] < 0) {
        const s = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = s;
      }
    }

    // Exact surface clipping ONLY within the entrance mouth collar so deep tunnels/chambers can NEVER have deleted walls/roofs,
    // and let the mouth rock lip tuck +0.06 m into the terrain/boulder rim to prevent any see-through slivers.
    const m0 = this.mouth, mPad = m0.r + 5.5;
    const mx0 = Math.min(m0.a[0], m0.b[0]) - mPad, mx1 = Math.max(m0.a[0], m0.b[0]) + mPad;
    const mz0 = Math.min(m0.a[2], m0.b[2]) - mPad, mz1 = Math.max(m0.a[2], m0.b[2]) + mPad;
    const CLIP = -0.06, keep = [], nv0 = P.length / 3, h = new Float32Array(nv0);
    for (let v = 0; v < nv0; v++) {
      const vx = P[v * 3], vy = P[v * 3 + 1], vz = P[v * 3 + 2];
      h[v] = (vx >= mx0 && vx <= mx1 && vz >= mz0 && vz <= mz1) ? (vy - (this.surfaceAt(vx, vz) - CLIP)) : -1;
    }
    const cutCache = new Map();
    const cutEdge = (a, b) => {
      const k = a < b ? a * 4194304 + b : b * 4194304 + a;
      let id = cutCache.get(k);
      if (id !== undefined) return id;
      const denom = h[b] - h[a];
      const t = Math.abs(denom) > 1e-6 ? clamp(-h[a] / denom, 0, 1) : 0.5;
      const px = lerp(P[a * 3], P[b * 3], t), pz = lerp(P[a * 3 + 2], P[b * 3 + 2], t);
      const py = this.surfaceAt(px, pz) - CLIP;
      const nx2 = lerp(N[a * 3], N[b * 3], t), ny2 = lerp(N[a * 3 + 1], N[b * 3 + 1], t), nz2 = lerp(N[a * 3 + 2], N[b * 3 + 2], t);
      const nl = Math.hypot(nx2, ny2, nz2) || 1;
      id = P.length / 3;
      P.push(px, py, pz);
      N.push(nx2 / nl, ny2 / nl, nz2 / nl);
      cutCache.set(k, id);
      return id;
    };
    for (let t = 0; t < I.length; t += 3) {
      const i0 = I[t], i1 = I[t + 1], i2 = I[t + 2];
      const o0 = h[i0] > 0, o1 = h[i1] > 0, o2 = h[i2] > 0, nOut = (o0 ? 1 : 0) + (o1 ? 1 : 0) + (o2 ? 1 : 0);
      if (nOut === 3) continue;
      if (nOut === 0) { keep.push(i0, i1, i2); continue; }
      if (nOut === 2) {
        const [a, b, c2] = !o0 ? [i0, i1, i2] : !o1 ? [i1, i2, i0] : [i2, i0, i1];
        keep.push(a, cutEdge(a, b), cutEdge(a, c2));
      } else {
        const [a, b, c2] = o2 ? [i0, i1, i2] : o0 ? [i1, i2, i0] : [i2, i0, i1];
        const ea = cutEdge(a, c2), eb = cutEdge(b, c2);
        keep.push(a, b, eb, a, eb, ea);
      }
    }
    yield;

    // Distinct stage rock tinting:
    //  - Stage 1-2 Mineshafts & Hoist Hall: warm soot-and-slate (#5a5248)
    //  - Stage 3 Deep Caverns: cool damp basalt-blue-grey (#444852)
    //  - Stage 4 Ossuary Sanctum: eerie dark violet-slate (#3e3848)
    const g = { p: P, n: N, u: [], c: [], t: [], b: [], i: keep }, rock = ATL.indexOf('rock');
    const m = this.mouth, mx = (m.a[0] + m.b[0]) * 0.5, my = (m.a[1] + m.b[1]) * 0.5, mz = (m.a[2] + m.b[2]) * 0.5;
    for (let v = 0; v < P.length / 3; v++) {
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      const ax = Math.abs(N[v * 3]), ay = Math.abs(N[v * 3 + 1]), az = Math.abs(N[v * 3 + 2]);
      g.u.push(ay > ax && ay > az ? x / 3 : ax > az ? z / 3 : x / 3, ay > ax && ay > az ? z / 3 : y / 3);
      const n = vn3(x * 0.2, y * 0.3, z * 0.2), wet = N[v * 3 + 1] > 0.6 ? 0.86 : 1;
      const tone = (0.56 + n * 0.34) * wet;
      const day = clamp(1 - Math.hypot(x - mx, y - my, z - mz) / 18, 0, 1);
      const st = this.stageAt(x, y, z);
      let cr, cg, cb;
      if (st <= 2) {
        // warm soot-and-slate (#5a5248)
        cr = tone * 1.00; cg = tone * 0.91; cb = tone * 0.80;
      } else if (st === 4) {
        // dark violet-slate (#3e3848)
        cr = tone * 0.78; cg = tone * 0.70; cb = tone * 0.92;
      } else {
        // cool damp basalt-blue-grey (#444852)
        cr = tone * 0.80; cg = tone * 0.85; cb = tone * 0.97;
      }
      g.c.push(cr, cg, cb, day);
      g.t.push(rock);
      g.b.push(0);
    }

    if (!MINE_MAT) MINE_MAT = psx(null, { atlas: true, side: THREE.DoubleSide, defines: { CAVE: '' } });
    this.mesh = new THREE.Mesh(Builder.toGeometry(g), MINE_MAT);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.userData.noCast = true;
    this.mesh.userData.noReceive = true;
    this.mesh.receiveShadow = false;
    this.tris = keep.length / 3;
  }

  // ---------------- Glowing Ore Veins, Crystals, Pools, Ossuary Bone-Piles & Glowcaps ----------------
  buildDeco(R) {
    const b = new Builder(1e6);
    if (!CRY_GEO) {
      CRY_GEO = new THREE.ConeGeometry(1, 1, 5);
      CRY_GEO.translate(0, 0.5, 0);
      CRY_GEO.userData.flat = true;
    }
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), Vp = new THREE.Vector3(), Vs = new THREE.Vector3();

    const addCrystalCluster = (cx, cy, cz, pal, scale = 1, spires = null) => {
      const n = spires ?? (3 + Math.floor(R() * 3));
      for (let c = 0; c < n; c++) {
        const ang = (c / n) * Math.PI * 2 + (R() - 0.5) * 0.55;
        const tilt = c === 0 ? (R() - 0.5) * 0.18 : 0.24 + R() * 0.44;
        const rad = (0.09 + R() * 0.11) * scale, h = (0.50 + R() * 0.92) * scale;
        E.set(Math.sin(ang) * tilt, R() * 6.28, Math.cos(ang) * tilt);
        Q.setFromEuler(E);
        Vp.set(cx + (R() - 0.5) * 0.42 * scale, cy - 0.06, cz + (R() - 0.5) * 0.42 * scale);
        Vs.set(rad, h, rad);
        M.compose(Vp, Q, Vs);
        b.geo('white', CRY_GEO, M, pal.col);
      }
    };

    const addBonePile = (x, y, z, scale = 1) => {
      const nBones = 4 + Math.floor(R() * 4);
      for (let k = 0; k < nBones; k++) {
        const ox = (R() - 0.5) * 0.9 * scale, oz = (R() - 0.5) * 0.9 * scale, oy = 0.05 + R() * 0.22 * scale;
        b.box('white', x + ox, y + oy, z + oz, (0.48 + R() * 0.35) * scale, 0.065 * scale, 0.075 * scale, R() * 3.14, { col: [0.86, 0.82, 0.74, 0.25] });
      }
      // 1-2 skulls perched atop the pile
      const nSkulls = scale > 1.1 ? 2 : 1;
      for (let s = 0; s < nSkulls; s++) {
        const ox = (R() - 0.5) * 0.45 * scale, oz = (R() - 0.5) * 0.45 * scale;
        b.box('white', x + ox, y + (0.14 + s * 0.12) * scale, z + oz, 0.20 * scale, 0.17 * scale, 0.21 * scale, R() * 6.28, { col: [0.90, 0.86, 0.78, 0.28] });
      }
    };

    // 1. Metallic ore veins (gold-pyrite & copper-iron seams) embedded flush inside solid mineshaft rock walls
    for (let di = 0; di < this.mineDrifts.length; di++) {
      const dr = this.mineDrifts[di];
      const vx = dr.b[0] - dr.a[0], vz = dr.b[2] - dr.a[2], vl = Math.hypot(vx, vz) || 1;
      const tx = vx / vl, tz = vz / vl, px = -tz, pz = tx;
      const nVeins = dr.main ? (R() < 0.7 ? 2 : 1) : 2;
      for (let k = 0; k < nVeins; k++) {
        const t = 0.2 + R() * 0.6, side = R() < 0.5 ? -1 : 1;
        const cx = lerp(dr.a[0], dr.b[0], t), cz = lerp(dr.a[2], dr.b[2], t);
        const fy = lerp(dr.fa, dr.fb, t), wy = fy + 0.9 + R() * 1.4;
        // Walk laterally out until genuinely hitting solid rock (skip open junctions/side-drifts completely!)
        let dist = dr.r * 0.55, hit = false;
        for (let step = 0; step < 26; step++) {
          const sx = cx + px * side * dist, sz = cz + pz * side * dist;
          if (this.sdf(sx, wy, sz) >= 0.06) { hit = true; break; }
          dist += 0.12;
        }
        if (!hit) continue;
        const ox = cx + px * side * dist, oz = cz + pz * side * dist;
        const col = ORE_PALS[(di + k) % ORE_PALS.length];
        for (let g2 = 0; g2 < 3; g2++) {
          // Spread along the tunnel wall face (tangent + vertical), verifying every nugget is embedded in rock!
          const along = (R() - 0.5) * 0.55, dy = (R() - 0.5) * 0.36;
          let nx = ox + tx * along, ny = wy + dy, nz = oz + tz * along;
          let sd = this.sdf(nx, ny, nz);
          if (sd < 0.02) {
            // Nudge slightly deeper into the rock wall until flush
            nx += px * side * 0.14; nz += pz * side * 0.14;
            sd = this.sdf(nx, ny, nz);
          }
          if (sd < 0.0 || sd > 0.38) continue;
          b.box('rock', nx, ny, nz, 0.20 + R() * 0.16, 0.14 + R() * 0.14, 0.18 + R() * 0.16, R() * 3, { col });
        }
      }
    }

    // 2. Room decorations: Stage 1 ore alcoves, Stage 3 deep caverns, Stage 4 Ossuary Sanctum
    let mushClusters = 0;
    const mushTarget = 9 + Math.floor(R() * 6); // 9..14 lush glowcap clusters!
    for (let ri = 0; ri < this.rooms.length; ri++) {
      const room = this.rooms[ri];
      if (room.isForeman) {
        // Keep Foreman arena clean; scatter rock rubble along outer rim only
        for (let i = 0; i < 8; i++) {
          const a = R() * 6.28, d = 0.72 + R() * 0.2;
          const x = room.x + Math.cos(a) * room.rx * d, z = room.z + Math.sin(a) * room.rz * d;
          const y = this.floorAt(x, z, room.floor + 0.5);
          if (y !== null) b.box('rock', x, y + 0.2, z, 0.55 + R() * 0.6, 0.35 + R() * 0.35, 0.55 + R() * 0.6, R() * 3, { col: [0.56, 0.52, 0.48, 0.28] });
        }
        continue;
      }

      if (room.isBoss) {
        // Stage 4 Ossuary Sanctum: towering violet soul-crystals + dense ossuary bone-piles ringing the outer perimeter!
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2 + (R() - 0.5) * 0.18, d = 0.76 + R() * 0.14;
          const x = room.x + Math.cos(a) * room.rx * d, z = room.z + Math.sin(a) * room.rz * d;
          const y = this.floorAt(x, z, room.floor + 0.6);
          if (y === null) continue;
          addCrystalCluster(x, y, z, SOUL_CRY, 1.5 + R() * 0.85, 4 + Math.floor(R() * 3));
        }
        // Dense ossuary bone-piles ringing the outer edge (strictly outside central 10 m radius!)
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2 + (R() - 0.5) * 0.22;
          const rad = Math.max(10.6, Math.min(room.rx, room.rz) * (0.72 + R() * 0.16));
          const x = room.x + Math.cos(a) * rad, z = room.z + Math.sin(a) * rad;
          const y = this.floorAt(x, z, room.floor + 0.6);
          if (y !== null) addBonePile(x, y, z, 1.15 + R() * 0.55);
        }
        this.lights.push({ x: room.x, y: room.floor + 4.2, z: room.z, color: 0x8e52ff, range: 22, int: 0.75 });
        continue;
      }

      if (room.stage === 1) {
        // Worked side-drift ore-vein alcoves: ore glints, rubble & occasional glowcaps
        for (let i = 0; i < 6; i++) {
          const a = R() * 6.28, d = 0.65 + R() * 0.25;
          const x = room.x + Math.cos(a) * room.rx * d, z = room.z + Math.sin(a) * room.rz * d;
          const y = this.floorAt(x, z, room.floor + 0.5);
          if (y === null) continue;
          if (i < 3) {
            const rh = 0.22 + R() * 0.10;
            const oh = 0.20 + R() * 0.14;
            b.box('rock', x, y + rh * 0.35, z, 0.42 + R() * 0.24, rh, 0.42 + R() * 0.24, R() * 3, { col: [0.52, 0.48, 0.44, 0.28] });
            b.box('white', x + (R() - 0.5) * 0.10, y + 0.85 * rh + 0.02, z + (R() - 0.5) * 0.10, 0.22 + R() * 0.14, oh, 0.22 + R() * 0.14, R() * 3, { col: ORE_PALS[i % 2] });
          } else {
            b.box('rock', x, y + 0.18, z, 0.5 + R() * 0.5, 0.35 + R() * 0.3, 0.5 + R() * 0.5, R() * 3, { col: [0.55, 0.5, 0.46, 0.28] });
          }
        }
        if (mushClusters < mushTarget && R() < 0.65) {
          mushClusters++;
          for (let c = 0; c < 2 + Math.floor(R() * 2); c++) {
            const mx = room.x + (R() - 0.5) * 3.0, mz = room.z + (R() - 0.5) * 3.0;
            const my = this.floorAt(mx, mz, room.floor + 0.5);
            if (my !== null) this.mushrooms.push({ x: mx, y: my, z: mz });
          }
        }
        continue;
      }

      // Stage 3 Deep Cavern Grottos: multi-hue crystals, glowcaps, mossy boulders, bone piles
      const pal = CRY_PAL[(ri + (this.seed & 3)) % CRY_PAL.length];
      for (let i = 0; i < 14; i++) {
        const a = R() * 6.28, d = 0.22 + Math.sqrt(R()) * 0.65;
        const x = room.x + Math.cos(a) * room.rx * d, z = room.z + Math.sin(a) * room.rz * d;
        const y = this.floorAt(x, z, room.floor + 0.5);
        if (y === null) continue;
        if (this.pools.some((po) => Math.hypot(x - po.x, z - po.z) < po.r * 0.9)) continue;
        const k = R();
        if (k < 0.38) {
          addCrystalCluster(x, y, z, R() < 0.78 ? pal : CRY_PAL[Math.floor(R() * CRY_PAL.length)], 1.0 + R() * 0.35);
        } else if (k < 0.64 && mushClusters < mushTarget) {
          mushClusters++;
          for (let c = 0; c < 3 + Math.floor(R() * 3); c++) {
            const mx = x + (R() - 0.5) * 1.3, mz = z + (R() - 0.5) * 1.3;
            const my = this.floorAt(mx, mz, y + 0.5);
            if (my !== null) this.mushrooms.push({ x: mx, y: my, z: mz });
          }
        } else if (k < 0.84) {
          const mat = R() < 0.55 ? 'mossstone' : 'rock';
          for (let c = 0; c < 2; c++) {
            b.box(mat, x + (R() - 0.5) * 1.0, y + 0.18, z + (R() - 0.5) * 1.0, 0.48 + R() * 0.62, 0.34 + R() * 0.42, 0.48 + R() * 0.62, R() * 3, { col: [0.50, 0.54, 0.56, 0.28] });
          }
        } else {
          addBonePile(x, y, z, 0.85 + R() * 0.3);
        }
      }
      if (this.lights.length < 4 && (ri % 2 === 0)) {
        this.lights.push({ x: room.x, y: room.floor + 2.8, z: room.z, color: pal.light, range: 16, int: 0.62 });
      }
    }

    // 3. Crystals hugging pillar bases (towering soul-crystals in Sanctum, multi-hue in grottos)
    for (let pi = 0; pi < this.pillars.length; pi++) {
      const pl = this.pillars[pi];
      const pal = pl.sanctum ? SOUL_CRY : CRY_PAL[pi % CRY_PAL.length];
      for (let k = 0; k < 2; k++) {
        const a = R() * 6.28, cx = pl.x + Math.cos(a) * (pl.r0 + 0.35), cz = pl.z + Math.sin(a) * (pl.r0 + 0.35);
        const cy = this.floorAt(cx, cz, pl.y0 + 1.0);
        if (cy !== null) addCrystalCluster(cx, cy, cz, pal, pl.sanctum ? 1.45 : (0.9 + R() * 0.4));
      }
    }

    // 4. Subterranean grotto pools (luminous teal water discs + mossy rim rocks + edge glowcaps)
    for (const po of this.pools) {
      b.cyl('white', po.x, po.y - 0.06, po.z, po.r * 0.96, 0.06, 16, { top: true, col: [0.16, 0.50, 0.62, 2] });
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + (R() - 0.5) * 0.35;
        const rx = po.x + Math.cos(a) * (po.r + 0.15), rz = po.z + Math.sin(a) * (po.r + 0.15);
        const ry = this.floorAt(rx, rz, po.floor + 0.6);
        if (ry === null) continue;
        b.box(k % 2 ? 'mossstone' : 'rock', rx, ry + 0.16, rz, 0.5 + R() * 0.55, 0.32 + R() * 0.3, 0.45 + R() * 0.5, R() * 3, { col: [0.44, 0.52, 0.50, 0.28] });
        if (k % 3 === 0) addCrystalCluster(rx, ry, rz, CRY_PAL[0], 0.78);
        else if (k === 1 && mushClusters < mushTarget) {
          mushClusters++;
          this.mushrooms.push({ x: rx + (R() - 0.5) * 0.4, y: ry, z: rz + (R() - 0.5) * 0.4 });
        }
      }
      if (this.lights.length < 6) this.lights.push({ x: po.x, y: po.y + 1.6, z: po.z, color: 0x3ec4d8, range: 14, int: 0.55 });
    }

    // 5. Exclusive soul-violet wayfinding trail from Foreman's Hoist Hall -> Ossuary Sanctum
    // Since Stage 3 grottos use cyan/jade/amber crystals, glowing soul-violet crystals + violet lights EXCLUSIVELY mark the true route to the Ossuary Sovereign!
    if (this.sanctumPath && this.sanctumPath.length >= 2) {
      let accum = 0, lightAccum = 99;
      for (let i = 1; i < this.sanctumPath.length - 1; i++) {
        const prev = this.sanctumPath[i - 1], cur = this.sanctumPath[i], next = this.sanctumPath[i + 1];
        const segD = Math.hypot(cur.x - prev.x, cur.z - prev.z);
        accum += segD;
        lightAccum += segD;
        const isFirst = i <= 2;
        const isFinalApproach = i >= this.sanctumPath.length - 3;
        if (!isFirst && !isFinalApproach && accum < 11) continue;
        accum = 0;
        const vx = next.x - prev.x, vz = next.z - prev.z, vl = Math.hypot(vx, vz) || 1;
        const px = -vz / vl, pz = vx / vl;
        // Tuck soul-violet crystal cluster + bone cairn neatly beside tunnel walls (both sides on approach & start!)
        const sides = (isFirst || isFinalApproach) ? [-1, 1] : [i % 2 === 0 ? 1 : -1];
        for (const side of sides) {
          let wx = cur.x, wz = cur.z, placed = false;
          for (let d = 1.4; d <= 3.6; d += 0.3) {
            const tx = cur.x + px * side * d, tz = cur.z + pz * side * d;
            if (this.sdf(tx, cur.y + 0.9, tz) > -0.35) {
              wx = cur.x + px * side * Math.max(1.25, d - 0.35);
              wz = cur.z + pz * side * Math.max(1.25, d - 0.35);
              placed = true;
              break;
            }
          }
          if (!placed) { wx = cur.x + px * side * 2.1; wz = cur.z + pz * side * 2.1; }
          const wy = this.floorAt(wx, wz, cur.y + 0.8);
          if (wy === null) continue;
          addCrystalCluster(wx, wy, wz, SOUL_CRY, isFinalApproach ? 1.15 : 0.88, isFinalApproach ? 4 : 3);
          if (isFinalApproach || (i % 2 === 0)) addBonePile(wx - px * side * 0.35, wy, wz - pz * side * 0.35, 0.65);
        }
        if (isFirst || isFinalApproach || lightAccum >= 18) {
          lightAccum = 0;
          this.lights.push({ x: cur.x, y: cur.y + 2.4, z: cur.z, color: 0x9955ff, range: isFinalApproach ? 17 : 14, int: isFinalApproach ? 0.85 : 0.58 });
        }
      }
    }

    // Ensure at least 8 mushroom spots even on sparse rolls
    for (const cs of this.caveSpots) {
      if (this.mushrooms.length >= 16) break;
      const a = R() * 6.28, mx = cs.x + Math.cos(a) * 2.4, mz = cs.z + Math.sin(a) * 2.4;
      const my = this.floorAt(mx, mz, cs.y + 0.6);
      if (my !== null) this.mushrooms.push({ x: mx, y: my, z: mz });
    }

    if (!DECO_MAT) DECO_MAT = psx(null, { atlas: true, defines: { CAVE: '' } });
    const geo = b.one('white');
    this.deco = geo.attributes.position ? new THREE.Mesh(geo, DECO_MAT) : null;
    if (this.deco) {
      this.deco.matrixAutoUpdate = false;
      this.deco.userData.noCast = true;
    }
  }

  dispose() {
    for (const m of [this.mesh, this.deco]) {
      if (m) {
        m.parent?.remove(m);
        m.geometry.dispose();
      }
    }
  }
}

const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
