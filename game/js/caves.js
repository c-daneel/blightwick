// Caves: a mouth in a steep hillside opens into a winding network of tunnels and caverns under the land.
//
// The cave is a signed distance field: open air is negative, rock positive. It is the union of tunnel capsules and
// cavern ellipsoids (each cut by a flat floor so it can be walked), roughened with 3D noise, with stalactites and
// stalagmites carved back into it. Its surface is meshed once with surface nets, so tunnels, forks and caverns meet
// without seams. The same field answers the walking questions: where the floor is, whether a point is inside, and how
// to push a body out of the walls.
//
//   const cave = new Cave(seed, x, z, facing, heightAt)   // facing: yaw (radians) pointing into the hill
//   cave.mesh / cave.deco        three.js meshes (add them to the scene; cave.dispose() removes and frees them)
//   cave.sdf(x, y, z)            < 0 in open air inside the cave
//   cave.floorAt(x, z, y)        cave floor height under a body whose feet are near y, or null when not in the cave there
//   cave.push(p, y, r)           moves p {x, z} out of the walls for a body of radius r with feet at y; true if inside
//   cave.mouth                   { a, b, r }: the entrance capsule, used to cut the hole in the terrain
//   cave.spots                   [{ x, y, z, kind }] loot and lair spots on cavern floors
//   cave.bounds                  { x0, y0, z0, x1, y1, z1 }
import { THREE, WATER, clamp, lerp, rng } from './core.js';
import { psx, Builder, ATL } from './gfx.js';

// ---- small 3D value noise for rough rock ----
function h3(x, y, z) { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2246822519)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vn3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const a = lerp(lerp(h3(xi, yi, zi), h3(xi + 1, yi, zi), u), lerp(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), u), v);
  const b = lerp(lerp(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), u), lerp(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), u), v);
  return lerp(a, b, w);
}
const smin = (a, b, k) => { const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return lerp(b, a, h) - k * h * (1 - h); };

let CAVE_MAT = null, DECO_MAT = null, CRY_GEO = null;
const CELL = 1.0, BIN = 8, MIN_FLOOR_Y = WATER + 3.0;
const CRY_PAL = [
  { col: [0.55, 0.90, 1.00, 2], light: 0x58c8ff }, // pale cyan-ice
  { col: [0.82, 0.55, 1.00, 2], light: 0xb870ff }, // amethyst-violet
  { col: [1.00, 0.78, 0.42, 2], light: 0xffb655 }, // warm amber-gold
];

export class Cave {
  constructor(seed, x, z, facing, heightAt, o = {}) {
    this.seed = seed >>> 0; this.heightAt = heightAt; this.surfaceAt = o.surfaceAt || heightAt;   // the land as drawn, for trimming the rock at the mouth
    this.spiderLair = !!o.spiderLair;
    const R = rng(this.seed || 1);
    this.caps = []; this.rooms = []; this.spikes = []; this.pillars = []; this.pools = []; this.spots = []; this.mushrooms = []; this.lights = [];
    const rawLen = o.length ?? 36;
    const segs = rawLen > 75 ? Math.round(rawLen / 4.5) : rawLen;
    if (this.spiderLair) this.planSpiderLair(R, x, z, facing);
    else this.plan(R, x, z, facing, segs);
    this.index(); this.R = R;
    if (!o.lazy) for (const _ of this.build()) {}
  }
  // dedicated Brood-Mother spider cave: wide walkable descent -> Egg-Clutch Antechamber (+ side larder) -> grand 29m Brood-Mother's Hollow
  planSpiderLair(R, x, z, yaw) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const r0 = 2.65;
    const ax0 = x - fx * 2.4, az0 = z - fz * 2.4;
    const bx0 = x + fx * 6.6, bz0 = z + fz * 6.6;
    const gA = Math.min(this.heightAt(ax0, az0), this.surfaceAt(ax0, az0));
    const gB = this.heightAt(bx0, bz0);
    const f0 = Math.max(MIN_FLOOR_Y + 0.6, gA - 0.22);
    const f1 = Math.max(MIN_FLOOR_Y + 0.4, Math.min(f0 - 1.35, Math.max(f0 - 1.9, gB - 4.4)));
    const a = [ax0, f0 + r0 * 0.55, az0];
    const b = [bx0, f1 + r0 * 0.55, bz0];
    this.mouth = { a, b, r: r0 + 0.35 };
    this.addCap(a, b, r0, f0, f1);

    // 4 winding descending segments from mouth to Egg-Clutch Antechamber (~18m, guaranteed dry & deep rock cover)
    let p = [bx0, f1, bz0], yw = yaw;
    for (let i = 0; i < 4; i++) {
      yw += (R() - 0.5) * 0.22;
      const len = 4.5, nx = p[0] + Math.sin(yw) * len, nz = p[2] + Math.cos(yw) * len;
      const surf = this.heightAt(nx, nz);
      const wantY = Math.max(MIN_FLOOR_Y + 0.2, Math.min(p[1] - 0.75, surf - 7.4));
      const dy = clamp(wantY - p[1], -1.15, 0.45);
      const qy = Math.max(MIN_FLOOR_Y + 0.1, p[1] + dy);
      const q = [nx, qy, nz];
      this.addCap([p[0], p[1] + 1.55, p[2]], [q[0], q[1] + 1.55, q[2]], 2.5, p[1], q[1]);
      p = q;
    }

    // Chamber 1: Egg-Clutch Antechamber (midway staging room with cocoons, Brood-Guards & side larder alcove)
    const arx = 7.6 + R() * 1.4, arz = 7.6 + R() * 1.4;
    const ax = p[0] + Math.sin(yw) * arx * 0.62, az = p[2] + Math.cos(yw) * arz * 0.62;
    const aSurf = this.heightAt(ax, az);
    const aFloor = Math.max(MIN_FLOOR_Y, Math.min(p[1] - 0.35, Math.max(p[1] - 1.1, aSurf - 9.8)));
    const ary = clamp((aSurf - aFloor - 2.6) / 1.4, 4.2, 5.8);
    this.addCap([p[0], p[1] + 1.55, p[2]], [ax, aFloor + 1.65, az], 2.55, p[1], aFloor);
    const anteRoom = { x: ax, y: aFloor + ary * 0.55, z: az, rx: arx, ry: ary, rz: arz, floor: aFloor, depth: 1, isEnd: false };
    this.rooms.push(anteRoom);
    this.anteSpot = { x: ax, y: aFloor, z: az, kind: 'ante', r: Math.min(arx, arz) };
    this.spots.push(this.anteSpot);

    // Side Larder Alcove off the Antechamber (pick the higher-ground side so it stays deeply buried and dry)
    const sYawPos = yw + (1.28 + R() * 0.22), sYawNeg = yw - (1.28 + R() * 0.22);
    const lxPos = ax + Math.sin(sYawPos) * (arx + 5.6), lzPos = az + Math.cos(sYawPos) * (arz + 5.6);
    const lxNeg = ax + Math.sin(sYawNeg) * (arx + 5.6), lzNeg = az + Math.cos(sYawNeg) * (arz + 5.6);
    const usePos = this.heightAt(lxPos, lzPos) >= this.heightAt(lxNeg, lzNeg);
    const sYaw = usePos ? sYawPos : sYawNeg, lx = usePos ? lxPos : lxNeg, lz = usePos ? lzPos : lzNeg;
    const lSurf = this.heightAt(lx, lz);
    const lFloor = Math.max(MIN_FLOOR_Y, Math.min(aFloor - 0.15, Math.max(aFloor - 0.9, lSurf - 8.4)));
    const lry = clamp((lSurf - lFloor - 2.4) / 1.4, 3.8, 4.8);
    this.addCap([ax + Math.sin(sYaw) * arx * 0.5, aFloor + 1.4, az + Math.cos(sYaw) * arz * 0.5], [lx, lFloor + 1.4, lz], 2.15, aFloor, lFloor);
    this.rooms.push({ x: lx, y: lFloor + lry * 0.55, z: lz, rx: 5.4, ry: lry, rz: 5.4, floor: lFloor, depth: 2, isEnd: false });
    this.spots.push({ x: lx, y: lFloor, z: lz, kind: 'loot', r: 4.8 });

    // Wide Grand Approach Tunnel (~13m) into The Brood-Mother's Hollow
    p = [ax + Math.sin(yw) * arx * 0.6, aFloor, az + Math.cos(yw) * arz * 0.6];
    let byw = yw + (R() - 0.5) * 0.30;
    for (let i = 0; i < 3; i++) {
      byw += (R() - 0.5) * 0.18;
      const len = 4.4, nx = p[0] + Math.sin(byw) * len, nz = p[2] + Math.cos(byw) * len;
      const surf = this.heightAt(nx, nz);
      const wantY = Math.max(MIN_FLOOR_Y, Math.min(p[1] - 0.5, surf - 11.4));
      const dy = clamp(wantY - p[1], -1.05, 0.45);
      const qy = Math.max(MIN_FLOOR_Y, p[1] + dy);
      const q = [nx, qy, nz];
      this.addCap([p[0], p[1] + 1.7, p[2]], [q[0], q[1] + 1.7, q[2]], 2.8, p[1], q[1]);
      p = q;
    }

    // Chamber 2: The Brood-Mother's Hollow — spacious 29m x 29m dry vaulted boss arena with clean open center!
    const brx = 14.5, brz = 14.5;
    const bx = p[0] + Math.sin(byw) * (brx * 0.72), bz = p[2] + Math.cos(byw) * (brz * 0.72);
    let bMinG = Math.min(this.heightAt(bx, bz), this.surfaceAt(bx, bz));
    for (let k = 0; k < 8; k++) {
      const a2 = (k / 8) * Math.PI * 2;
      const sx = bx + Math.cos(a2) * brx * 0.85, sz = bz + Math.sin(a2) * brz * 0.85;
      bMinG = Math.min(bMinG, this.heightAt(sx, sz), this.surfaceAt(sx, sz));
    }
    const bSurf = this.heightAt(bx, bz);
    const bFloor = Math.max(MIN_FLOOR_Y, Math.min(p[1] - 0.25, Math.max(p[1] - 0.95, bMinG - 12.6)));
    const maxBry = Math.max(3.4, (bMinG - bFloor - 2.6) / 1.55);
    const bry = Math.min(clamp((bSurf - bFloor - 2.6) / 1.45, 5.4, 7.6), maxBry);
    this.addCap([p[0], p[1] + 1.85, p[2]], [bx - Math.sin(byw) * 6.5, bFloor + 2.0, bz - Math.cos(byw) * 6.5], 3.15, p[1], bFloor);
    const bossRoom = { x: bx, y: bFloor + bry * 0.55, z: bz, rx: brx, ry: bry, rz: brz, floor: bFloor, depth: 2, isEnd: true };
    this.rooms.push(bossRoom);
    this.bossSpot = { x: bx, y: bFloor, z: bz, kind: 'boss', r: 13.0, yaw: byw };
    this.spots.push(this.bossSpot);

    // Perimeter rock pillars & ceiling stalactites (keeping central 18m fighting ring AND tunnel entrance completely open!)
    const entryPtX = bx - Math.sin(byw) * 6.5, entryPtZ = bz - Math.cos(byw) * 6.5;
    const clearEntry = (qx, qz, rad) => Math.hypot(qx - p[0], qz - p[2]) >= rad && Math.hypot(qx - entryPtX, qz - entryPtZ) >= rad;
    const baseA = byw + Math.PI + 0.55;
    for (let k = 0; k < 3; k++) {
      const pa = baseA + (k / 3) * Math.PI * 2 + (R() - 0.5) * 0.3;
      const px = bx + Math.cos(pa) * brx * 0.68, pz = bz + Math.sin(pa) * brz * 0.68;
      if (!clearEntry(px, pz, 6.2)) continue;
      this.pillars.push({ x: px, z: pz, y0: bFloor - 0.4, y1: bossRoom.y + bry * 0.96, r0: 1.25, rm: 0.78, r1: 1.35 });
    }
    for (let i = 0; i < 14; i++) {
      const a2 = R() * 6.28, d = 0.68 + R() * 0.22, down = i < 10;
      const sx = bx + Math.cos(a2) * brx * d, sz = bz + Math.sin(a2) * brz * d;
      if (!down && !clearEntry(sx, sz, 6.5)) continue;
      this.spikes.push({ x: sx, z: sz, y: down ? bossRoom.y + bry * 0.9 * Math.sqrt(Math.max(0.08, 1 - d * d)) : bFloor, h: (down ? 1.5 : 0.9) + R() * 2.0, r: 0.38 + R() * 0.5, down });
    }
    // Keep every hanging stalactite >= 2.35 m above bossRoom floor so it never snags player/camera
    this.spikes = this.spikes.filter((sp) => {
      if (!sp.down) return true;
      const maxH = sp.y - (bFloor + 2.35);
      if (maxH < 0.35) return false;
      if (sp.h > maxH) sp.h = maxH;
      return true;
    });
    // Eerie pale-emerald fungal ambient glow in Antechamber + Brood-Mother's Hollow
    this.lights.push({ x: ax, y: aFloor + 3.2, z: az, color: 0x72c87e, range: 16, int: 0.65 });
    this.lights.push({ x: bx, y: bFloor + 4.4, z: bz, color: 0x86d87e, range: 26, int: 0.90 });
  }
  // the heavy part, a step at a time (a streamed world builds caves between frames): the rock field, its surface, the props
  *build() { yield* this.buildMesh(); this.buildDeco(this.R); }
  // ---------------- the network ----------------
  plan(R, x, z, yaw, segs) {
    const g = this.heightAt(x, z), fx = Math.sin(yaw), fz = Math.cos(yaw);
    // the mouth: starts a little outside the slope, floor at the ground, and runs into the hill dropping gently
    const r0 = 2.15;
    const a = [x - fx * 2.5, g - 0.15 + r0 * 0.55, z - fz * 2.5], b = [x + fx * 7, g - 1.4 + r0 * 0.55, z + fz * 7];
    this.mouth = { a, b, r: r0 + 0.3 };
    this.addCap(a, b, r0, g - 0.15, g - 1.4);
    const budget = clamp(segs, 24, 60) * 4.5;
    const maxRooms = clamp(Math.round(segs / 6.5), 4, 6);   // +1 grand deep end grotto + side alcove => 6..8 chambers
    const queue = [{ p: [b[0], g - 1.4, b[2]], yaw, r: r0, left: budget, depth: 0 }];
    const ends = [];
    let rooms = 0, total = 0;
    const addRoomFeatures = (room, entryP, isEnd, roomIdx) => {
      const { x: cx, y: cy, z: cz, rx, ry, rz, floor } = room;
      const nSp = isEnd ? 12 + Math.floor(R() * 6) : 7 + Math.floor(R() * 8);
      for (let i = 0; i < nSp; i++) {   // stalactites and stalagmites
        const a2 = R() * 6.28, d = (isEnd ? 0.48 : 0.28) + Math.sqrt(R()) * (isEnd ? 0.38 : 0.56);
        const sx = cx + Math.cos(a2) * rx * d, sz = cz + Math.sin(a2) * rz * d, down = R() < 0.62;
        const radD = down ? Math.sqrt(Math.max(0.05, 1 - d * d)) : 0;
        this.spikes.push({ x: sx, z: sz, y: down ? cy + ry * 0.9 * radD : floor, h: (down ? 1.3 : 0.85) + R() * 2.4, r: 0.36 + R() * 0.58, down, roomIdx, radD });
      }
      // thick natural floor-to-ceiling rock pillars inside wide chambers
      if (isEnd || Math.max(rx, rz) >= 9.0) {
        const nP = isEnd ? 2 + (R() < 0.55 ? 1 : 0) : (Math.min(rx, rz) >= 10.2 ? 2 : 1);
        const baseA = R() * 6.28;
        for (let k = 0; k < nP; k++) {
          const pa = baseA + (k / nP) * Math.PI * 2 + (R() - 0.5) * 0.55;
          const d = isEnd ? 0.48 + R() * 0.14 : 0.36 + R() * 0.2;
          const px = cx + Math.cos(pa) * rx * d, pz = cz + Math.sin(pa) * rz * d;
          if (entryP && Math.hypot(px - entryP[0], pz - entryP[2]) < 3.4) continue;
          const rBot = (isEnd ? 1.15 : 0.95) + R() * 0.65;
          this.pillars.push({ x: px, z: pz, y0: floor - 0.4, y1: cy + ry * 0.96, r0: rBot, rm: rBot * (0.52 + R() * 0.2), r1: rBot * (0.88 + R() * 0.32), roomIdx });
        }
      }
      // shallow underground grotto pool in 1-2 deep wide chambers
      if (this.pools.length < 2 && Math.min(rx, rz) >= 8.2 && (isEnd || (rooms >= 2 && R() < 0.72))) {
        const pr = clamp(Math.min(rx, rz) * (0.30 + R() * 0.14), 2.6, 4.6), d = isEnd ? 0.42 : 0.24;
        const pa0 = R() * 6.28;
        for (let tr = 0; tr < 6; tr++) {
          const pa = pa0 + tr * 1.05;
          const px = cx + Math.cos(pa) * rx * d, pz = cz + Math.sin(pa) * rz * d;
          if (!this.pillars.some((pl) => Math.hypot(pl.x - px, pl.z - pz) < pr + pl.r0 + 0.4)) {
            this.pools.push({ x: px, y: floor - 0.06, z: pz, r: pr, floor, roomIdx });
            break;
          }
        }
      }
    };
    while (queue.length && total < budget * 1.9) {
      const c = queue.shift(); let { p, yaw: yw, r } = c, left = c.left, since = 0, turn = 0, branched = false;
      while (left > 0 && total < budget * 1.9) {
        turn = turn * 0.68 + (R() - 0.5) * 0.55; yw += turn * 0.58;
        const len = 3.8 + R() * 1.4;
        // Steer cave passages toward higher hillside cover so they never burst out the side of a steep ridge
        const curH = this.heightAt(p[0] + Math.sin(yw) * len, p[2] + Math.cos(yw) * len);
        if (curH < p[1] + r * 2.2 + 5.0) {
          let bestA = yw, bestH = curH;
          for (const da of [-0.45, 0.45, -0.9, 0.9, -1.45, 1.45, -2.1, 2.1]) {
            const ang = yw + da, th = this.heightAt(p[0] + Math.sin(ang) * len * 1.5, p[2] + Math.cos(ang) * len * 1.5);
            if (th > bestH) { bestH = th; bestA = ang; }
          }
          yw = bestA;
        }
        const nx = p[0] + Math.sin(yw) * len, nz = p[2] + Math.cos(yw) * len;
        // keep safe rock cover overhead while maintaining smooth walkable slopes (|dy| <= 0.85 per step)
        const ground = this.heightAt(nx, nz), cover = ground - (p[1] + r * 2.2);
        let dy = cover < 7.5 ? -len * (0.20 + R() * 0.06) : cover > 20 ? len * 0.13 * (R() - 0.35) : len * 0.15 * (R() - 0.52);
        dy = cover < 5.5 ? clamp(dy, -0.95, -0.35) : clamp(dy, -0.85, 0.72);
        const nr = clamp(r + (R() - 0.5) * 0.5, 2.05, 3.0);
        const q = [nx, Math.max(MIN_FLOOR_Y, p[1] + dy), nz];
        this.addCap([p[0], p[1] + r * 0.6, p[2]], [q[0], q[1] + nr * 0.6, q[2]], (r + nr) / 2, p[1], q[1]);
        p = q; r = nr; left -= len; total += len; since += len;
        // open into dramatic cavern rooms and fork side galleries
        if (rooms < maxRooms && since > 18 + R() * 16 && R() < 0.45) {
          since = 0; rooms++;
          const rx = 6.5 + R() * 6.0, rz = 6.5 + R() * 6.0;
          const cx = p[0] + Math.sin(yw) * rx * 0.62, cz = p[2] + Math.cos(yw) * rz * 0.62;
          const rc = this.heightAt(cx, cz), maxRy = clamp((rc - p[1] - 3.5) / 1.5, 3.6, 7.0);
          const ry = Math.min(4.0 + R() * 3.0, maxRy);
          const room = { x: cx, y: p[1] + ry * 0.55, z: cz, rx, ry, rz, floor: p[1], depth: c.depth, isEnd: false };
          this.rooms.push(room);
          addRoomFeatures(room, p, false, this.rooms.length - 1);
          const distMouth = Math.hypot(cx - x, cz - z);
          const kind = rooms === 1 ? 'mid' : (rooms % 2 === 0 ? 'loot' : 'lair');
          this.spots.push({ x: cx, y: room.floor, z: cz, kind, r: Math.min(rx, rz), deep: distMouth > 52 || c.depth > 0 || rooms >= 4 });
          if (R() < 0.78 && queue.length < 6) {
            const sgn = R() < 0.5 ? 1 : -1;
            queue.push({ p: [cx, room.floor, cz], yaw: yw + sgn * (1.05 + R() * 0.95), r: 1.9, left: Math.max(38, left * 0.68), depth: c.depth + 1 });
            if (rooms <= 3 && R() < 0.38 && queue.length < 6) {
              queue.push({ p: [cx, room.floor, cz], yaw: yw - sgn * (1.1 + R() * 0.8), r: 1.75, left: Math.max(32, left * 0.52), depth: c.depth + 1 });
            }
          }
          p = [cx + Math.sin(yw) * rx * 0.55, room.floor, cz + Math.cos(yw) * rz * 0.55];
        } else if (!branched && since > 11 && R() < 0.38 && queue.length < 6) {
          branched = true;
          queue.push({ p: p.slice(), yaw: yw + (R() < 0.5 ? 1 : -1) * (0.85 + R() * 0.65), r: 1.7, left: Math.min(left, 34 + R() * 44), depth: c.depth + 1 });
        }
      }
      ends.push({ p: p.slice(), yaw: yw, depth: c.depth, dist: Math.hypot(p[0] - x, p[2] - z) });
    }
    // carve the Grand Deep Grotto / Boss Hall at the deepest farthest branch endpoint
    if (ends.length) {
      ends.sort((u, v) => v.dist - u.dist);
      const ep = ends[0];
      const rx = 10.0 + R() * 5.5, rz = 10.0 + R() * 5.5;
      const cx = ep.p[0] + Math.sin(ep.yaw) * rx * 0.55, cz = ep.p[2] + Math.cos(ep.yaw) * rz * 0.55;
      const rc = this.heightAt(cx, cz), maxRy = clamp((rc - ep.p[1] - 3.5) / 1.5, 4.6, 8.5);
      const ry = Math.min(5.5 + R() * 3.0, maxRy);
      // wide entrance arch capsule tying the final tunnel cleanly into the boss hall
      this.addCap([ep.p[0], ep.p[1] + 1.4, ep.p[2]], [cx, ep.p[1] + 1.8, cz], 2.5, ep.p[1], ep.p[1]);
      const bossRoom = { x: cx, y: ep.p[1] + ry * 0.55, z: cz, rx, ry, rz, floor: ep.p[1], depth: ep.depth + 1, isEnd: true };
      this.rooms.push(bossRoom);
      addRoomFeatures(bossRoom, ep.p, true, this.rooms.length - 1);
      this.spots.push({ x: cx, y: ep.p[1], z: cz, kind: 'end', r: Math.min(rx, rz), deep: true });
      // turn up to 1-2 distant dead-end tips into rewarding side alcoves (keeping total chambers <= 8)
      for (let i = 1; i < ends.length && this.rooms.length < 8; i++) {
        const e = ends[i];
        if (this.spots.some((sp) => Math.hypot(sp.x - e.p[0], sp.z - e.p[2]) < 15)) continue;
        const arx = 4.6 + R() * 2.4, arz = 4.6 + R() * 2.4;
        const acx = e.p[0] + Math.sin(e.yaw) * arx * 0.45, acz = e.p[2] + Math.cos(e.yaw) * arz * 0.45;
        const arc = this.heightAt(acx, acz), ary = Math.min(3.8 + R() * 1.4, clamp((arc - e.p[1] - 3.2) / 1.5, 3.4, 5.2));
        const alc = { x: acx, y: e.p[1] + ary * 0.55, z: acz, rx: arx, ry: ary, rz: arz, floor: e.p[1], depth: e.depth, isEnd: false };
        this.rooms.push(alc);
        this.spots.push({ x: acx, y: e.p[1], z: acz, kind: R() < 0.55 ? 'loot' : 'lair', r: Math.min(arx, arz), deep: e.dist > 52 || e.depth > 0 });
      }
    }
    // Connected max-slope elevation relaxation + crossing-tunnel smoothing + corridor obstacle pruning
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
    const edges = [], capNodes = [], capOffA = [], capOffB = [];
    const reqCovAt = (px, pz) => clamp((Math.hypot(px - x, pz - z) - 5.0) * 0.28, 0.35, 3.4);
    for (let ci = 0; ci < this.caps.length; ci++) {
      const c = this.caps[ci];
      const u = getNode(c.a[0], c.a[2], c.fa, ci === 0);
      const v = getNode(c.b[0], c.b[2], c.fb, false);
      capNodes.push([u, v]); capOffA.push(c.a[1] - c.fa); capOffB.push(c.b[1] - c.fb);
      const segLen = Math.hypot(c.b[0] - c.a[0], c.b[2] - c.a[2]);
      edges.push({ u, v, maxD: clamp(segLen * 0.20, 0.40, 1.15) });
      if (ci >= 1) {
        const minG = Math.min(this.heightAt(c.a[0], c.a[2]), this.heightAt(c.b[0], c.b[2]), this.heightAt((c.a[0] + c.b[0]) * 0.5, (c.a[2] + c.b[2]) * 0.5),
          this.surfaceAt(c.a[0], c.a[2]), this.surfaceAt(c.b[0], c.b[2]));
        nodes[u].maxY = Math.min(nodes[u].maxY, minG - (capOffA[ci] + c.r / 1.15 + 0.5 + reqCovAt(c.a[0], c.a[2])));
        nodes[v].maxY = Math.min(nodes[v].maxY, minG - (capOffB[ci] + c.r / 1.15 + 0.5 + reqCovAt(c.b[0], c.b[2])));
      }
    }
    const roomNodes = [];
    for (const rm of this.rooms) {
      const rn = getNode(rm.x, rm.z, rm.floor, false);
      roomNodes.push(rn);
      let minG = Math.min(this.heightAt(rm.x, rm.z), this.surfaceAt(rm.x, rm.z));
      for (let k = 0; k < 8; k++) {
        const a2 = (k / 8) * Math.PI * 2, sx = rm.x + Math.cos(a2) * rm.rx * 0.8, sz = rm.z + Math.sin(a2) * rm.rz * 0.8;
        minG = Math.min(minG, this.heightAt(sx, sz), this.surfaceAt(sx, sz));
      }
      rm._minG = minG;
      nodes[rn].maxY = Math.min(nodes[rn].maxY, minG - (4.8 + 3.2));
      for (let ni = 0; ni < nodes.length; ni++) {
        if (ni === rn) continue;
        if (Math.hypot((nodes[ni].x - rm.x) / (rm.rx + 1.8), (nodes[ni].z - rm.z) / (rm.rz + 1.8)) <= 1.0) {
          const dist = Math.hypot(nodes[ni].x - rm.x, nodes[ni].z - rm.z);
          edges.push({ u: rn, v: ni, maxD: clamp(dist * 0.14, 0.0, 0.70) });
        }
      }
    }
    for (let i = 0; i < this.caps.length; i++) {
      const a = this.caps[i], maX = (a.a[0] + a.b[0]) * 0.5, maZ = (a.a[2] + a.b[2]) * 0.5;
      for (let j = i + 1; j < this.caps.length; j++) {
        const b = this.caps[j], [ui, vi] = capNodes[i], [uj, vj] = capNodes[j];
        if (ui === uj || ui === vj || vi === uj || vi === vj) continue;
        const reach = (Math.hypot(a.b[0] - a.a[0], a.b[2] - a.a[2]) + Math.hypot(b.b[0] - b.a[0], b.b[2] - b.a[2])) * 0.5 + a.r + b.r + 1.0;
        if (Math.hypot(maX - (b.a[0] + b.b[0]) * 0.5, maZ - (b.a[2] + b.b[2]) * 0.5) > reach) continue;
        if (Math.abs(Math.min(a.fa, a.fb) - Math.min(b.fa, b.fb)) > 6.5) continue;
        for (const nu of [ui, vi]) for (const nv of [uj, vj]) {
          const d = Math.hypot(nodes[nu].x - nodes[nv].x, nodes[nu].z - nodes[nv].z);
          if (d < a.r + b.r + 0.8) edges.push({ u: nu, v: nv, maxD: clamp(d * 0.18, 0.25, 0.80) });
        }
      }
    }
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
    for (let ci = 0; ci < this.caps.length; ci++) {
      const c = this.caps[ci], [u, v] = capNodes[ci];
      c.fa = nodes[u].y; c.fb = nodes[v].y; c.a[1] = c.fa + capOffA[ci]; c.b[1] = c.fb + capOffB[ci];
    }
    for (let ri = 0; ri < this.rooms.length; ri++) {
      const rm = this.rooms[ri];
      rm.floor = nodes[roomNodes[ri]].y;
      const avail = (rm._minG ?? (rm.floor + 20)) - 3.2 - rm.floor;
      const maxRy = Math.max(3.0, (avail - 0.5) / 1.55);
      if (rm.ry > maxRy) rm.ry = maxRy;
      rm.y = rm.floor + rm.ry * 0.55;
    }
    // Recompute every pool, pillar & spike cleanly once from its owning room's post-relaxation floor/ry (zero double-shifting or ceiling detachment)
    for (const po of this.pools) {
      const rm = this.rooms[po.roomIdx]; if (!rm) continue;
      po.floor = rm.floor; po.y = rm.floor - 0.06;
    }
    for (const pl of this.pillars) {
      const rm = this.rooms[pl.roomIdx]; if (!rm) continue;
      pl.y0 = rm.floor - 0.4; pl.y1 = rm.y + rm.ry * 0.96;
    }
    for (const sp of this.spikes) {
      const rm = this.rooms[sp.roomIdx]; if (!rm) continue;
      sp.y = sp.down ? rm.y + rm.ry * 0.9 * sp.radD : rm.floor;
    }
    for (const sp of this.spots) {
      let bd = 1e9, by = sp.y;
      for (const n of nodes) { const d = Math.hypot(n.x - sp.x, n.z - sp.z); if (d < bd) { bd = d; by = n.y; } }
      sp.y = by;
    }
    // Keep all tunnel walkways and doorways 100% free of rock pillars, floor stalagmites & low hanging stalactites
    const capClear = (px, pz, rad) => {
      for (const c of this.caps) {
        const vx = c.b[0] - c.a[0], vz = c.b[2] - c.a[2], l2 = vx * vx + vz * vz || 1e-6;
        const t = clamp(((px - c.a[0]) * vx + (pz - c.a[2]) * vz) / l2, 0, 1);
        const dx = px - (c.a[0] + vx * t), dz = pz - (c.a[2] + vz * t);
        if (dx * dx + dz * dz < (rad + 1.65) * (rad + 1.65)) return false;
      }
      return true;
    };
    this.pillars = this.pillars.filter((pl) => capClear(pl.x, pl.z, Math.max(pl.r0, pl.r1)));
    this.spikes = this.spikes.filter((sp) => sp.down || capClear(sp.x, sp.z, sp.r));
    this.pools = this.pools.filter((po) => capClear(po.x, po.z, po.r * 0.5));
    for (const sp of this.spikes) {
      if (!sp.down) continue;
      let refF = sp.y - sp.h - 4;
      for (const rm of this.rooms) if (Math.hypot(sp.x - rm.x, sp.z - rm.z) < Math.max(rm.rx, rm.rz) + 2) refF = Math.max(refF, rm.floor);
      const maxH = sp.y - (refF + 2.35);
      if (sp.h > maxH) sp.h = Math.max(0.4, maxH);
    }
  }
  addCap(a, b, r, fa, fb) { this.caps.push({ a, b, r, fa, fb }); }
  // primitives binned on the ground plane so each sample only looks at its neighbours
  index() {
    const items = [...this.caps.map((c) => ({ c, x0: Math.min(c.a[0], c.b[0]) - c.r - 2, x1: Math.max(c.a[0], c.b[0]) + c.r + 2, z0: Math.min(c.a[2], c.b[2]) - c.r - 2, z1: Math.max(c.a[2], c.b[2]) + c.r + 2, y0: Math.min(c.fa, c.fb) - 1.5, y1: Math.max(c.a[1], c.b[1]) + c.r + 2 })),
      ...this.rooms.map((m) => ({ m, x0: m.x - m.rx - 2, x1: m.x + m.rx + 2, z0: m.z - m.rz - 2, z1: m.z + m.rz + 2, y0: m.floor - 1.5, y1: m.y + m.ry + 2 }))];
    const B = { x0: 1e9, y0: 1e9, z0: 1e9, x1: -1e9, y1: -1e9, z1: -1e9 };
    for (const it of items) for (const k of ['x0', 'y0', 'z0']) B[k] = Math.min(B[k], it[k]); for (const it of items) for (const k of ['x1', 'y1', 'z1']) B[k] = Math.max(B[k], it[k]);
    this.bounds = B; this.bins = new Map();
    const binAdd = (map, x0, z0, x1, z1, val) => {
      for (let i = Math.floor(x0 / BIN); i <= Math.floor(x1 / BIN); i++) for (let k = Math.floor(z0 / BIN); k <= Math.floor(z1 / BIN); k++) {
        const key = i * 100003 + k; let L = map.get(key); if (!L) map.set(key, (L = [])); L.push(val);
      }
    };
    for (const it of items) binAdd(this.bins, it.x0, it.z0, it.x1, it.z1, it);
    this.spikeBins = new Map();
    for (const s of this.spikes) binAdd(this.spikeBins, s.x - s.r - 1, s.z - s.r - 1, s.x + s.r + 1, s.z + s.r + 1, s);
    this.pillarBins = new Map();
    for (const pl of this.pillars) { const rm = Math.max(pl.r0, pl.r1) + 1.5; binAdd(this.pillarBins, pl.x - rm, pl.z - rm, pl.x + rm, pl.z + rm, pl); }
    this.poolBins = new Map();
    for (const po of this.pools) binAdd(this.poolBins, po.x - po.r - 1, po.z - po.r - 1, po.x + po.r + 1, po.z + po.r + 1, po);
  }
  // ---------------- the field ----------------
  sdf(x, y, z) {
    const key = Math.floor(x / BIN) * 100003 + Math.floor(z / BIN);
    const L = this.bins.get(key); if (!L) return 4;
    let d = 4, near = false, bestE = 1e9, refFloor = -1e9;
    for (const it of L) {
      if (y < it.y0 - 2 || y > it.y1 + 2) continue;
      let e, fl;
      if (it.c) {
        const { a, b, r, fa, fb } = it.c, bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
        const t = clamp(((x - a[0]) * bx + (y - a[1]) * by + (z - a[2]) * bz) / (bx * bx + by * by + bz * bz), 0, 1);
        const dx = x - a[0] - bx * t, dy = (y - a[1] - by * t) * 1.15, dz = z - a[2] - bz * t;
        fl = lerp(fa, fb, t);
        e = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz) - r, fl - y);
      } else {
        const m = it.m, qx = (x - m.x) / m.rx, qy = (y - m.y) / m.ry, qz = (z - m.z) / m.rz;
        fl = m.floor;
        e = Math.max((Math.sqrt(qx * qx + qy * qy + qz * qz) - 1) * Math.min(m.rx, m.ry, m.rz), fl - y);
      }
      if (e < bestE) { bestE = e; refFloor = fl; }
      if (e < 3) near = true;
      d = smin(d, e, 1.2);
    }
    if (!near) return d;
    // gently depress shallow rock basins for underground grotto pools
    const PO = this.poolBins.get(key);
    if (PO) for (const po of PO) {
      if (y > po.floor + 1.2 || y < po.floor - 1.2) continue;
      const dist = Math.hypot(x - po.x, z - po.z);
      if (dist < po.r + 1.0) {
        const basin = Math.max(dist - po.r, (po.floor - 0.36) - y);
        d = smin(d, basin, 0.45);
      }
    }
    // thick natural floor-to-ceiling rock pillars carved back into wide chambers
    const PL = this.pillarBins.get(key);
    if (PL) for (const pl of PL) {
      if (y < pl.y0 - 0.5 || y > pl.y1 + 0.5) continue;
      const u = clamp((y - pl.y0) / Math.max(0.1, pl.y1 - pl.y0), 0, 1);
      const pr = u < 0.5 ? lerp(pl.r0, pl.rm, u * 2) : lerp(pl.rm, pl.r1, (u - 0.5) * 2);
      const pd = Math.hypot(x - pl.x, z - pl.z) - pr;
      d = Math.max(d, -pd);
    }
    // rough rock on walls & ceilings; walkable floor (within 0.75 m of the floor plane) stays smooth & snag-free
    const roughAmp = Math.abs(y - refFloor) < 0.75 ? 0.14 : 1.0;
    d += ((vn3(x * 0.32, y * 0.45, z * 0.32) - 0.5) * 1.1 + (vn3(x * 1.05 + 7, y * 1.05, z * 1.05) - 0.5) * 0.35) * roughAmp;
    const S = this.spikeBins.get(key);
    if (S) for (const s of S) {
      const k = s.down ? (s.y - y) / s.h : (y - s.y) / s.h; if (k < 0 || k > 1) continue;
      const cd = Math.hypot(x - s.x, z - s.z) - s.r * (1 - k);
      d = Math.max(d, -cd);
    }
    return d;
  }
  // feet near y: the floor under them, found by stepping down through open air until rock
  floorAt(x, z, y) {
    const b = this.bounds; if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || y < b.y0 - 2 || y > b.y1 + 3) return null;
    let yy = null;
    for (const oy of [0.9, 0.35, 1.45, 0.08]) { if (this.sdf(x, y + oy, z) <= 0) { yy = y + oy; break; } }
    if (yy === null) return null;
    for (let i = 0; i < 48; i++) {
      const n = yy - 0.25; if (this.sdf(x, n, z) > 0) { let lo = n, hi = yy; for (let k = 0; k < 5; k++) { const m = (lo + hi) / 2; if (this.sdf(x, m, z) > 0) lo = m; else hi = m; } return lo; }
      yy = n;
    }
    return null;
  }
  // push a body (radius r, feet at y) out of steep rock walls; never pushes off walkable floor slopes/ramps
  push(p, y, r) {
    const yc = y + 1.05, d = this.sdf(p.x, yc, p.z); if (d <= -r) return false;
    if (d >= 0 && (d > 1.8 || this.surfaceAt(p.x, p.z) < y + 1.2)) return false;
    const e = 0.22;
    const gx = this.sdf(p.x + e, yc, p.z) - this.sdf(p.x - e, yc, p.z);
    const gy = this.sdf(p.x, yc + e, p.z) - this.sdf(p.x, yc - e, p.z);
    const gz = this.sdf(p.x, yc, p.z + e) - this.sdf(p.x, yc, p.z - e);
    const l2 = Math.hypot(gx, gz), l3 = Math.hypot(l2, gy);
    if (l3 < 1e-4 || l2 < l3 * 0.18 || -gy / l3 > 0.48) return false;
    // check whether real hillside rock actually exists at the wall point we would push away from near the mouth
    const wx = p.x + gx / l2 * r, wz = p.z + gz / l2 * r;
    const m = this.mouth;
    if (m && Math.hypot(p.x - m.a[0], p.z - m.a[2]) < m.r + 3.2 && this.surfaceAt(wx, wz) < y + 0.65) return false;
    const k = Math.min(0.85, d + r + (d >= 0 ? 0.04 : 0)); p.x -= gx / l2 * k; p.z -= gz / l2 * k;
    return true;
  }
  // ---------------- the rock surface (surface nets) ----------------
  *buildMesh() {
    const B = this.bounds, nx = Math.ceil((B.x1 - B.x0) / CELL) + 1, ny = Math.ceil((B.y1 - B.y0) / CELL) + 1, nz = Math.ceil((B.z1 - B.z0) / CELL) + 1;
    const F = new Float32Array(nx * ny * nz), idx = (i, j, k) => (k * ny + j) * nx + i;
    for (let k = 0; k < nz; k++) {
      for (let i = 0; i < nx; i++) {
        const x = B.x0 + i * CELL, z = B.z0 + k * CELL;
        if (!this.bins.get(Math.floor(x / BIN) * 100003 + Math.floor(z / BIN))) { for (let j = 0; j < ny; j++) F[idx(i, j, k)] = 4; continue; }
        for (let j = 0; j < ny; j++) F[idx(i, j, k)] = this.sdf(x, B.y0 + j * CELL, z);
      }
      if ((k & 1) === 1) yield;
    }
    const V = new Int32Array(nx * ny * nz).fill(-1), P = [], N = [];
    for (let k = 0; k < nz - 1; k++) {
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
        let mask = 0, sx = 0, sy = 0, sz = 0, n = 0;
        const c = []; for (let q = 0; q < 8; q++) { const v = F[idx(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]; c.push(v); if (v < 0) mask |= 1 << q; }
        if (mask === 0 || mask === 255) continue;
        for (const [q0, q1] of EDGES) { const a = c[q0], b = c[q1]; if ((a < 0) === (b < 0)) continue; const t = a / (a - b);
          sx += (q0 & 1) + (((q1 & 1) - (q0 & 1)) * t); sy += ((q0 >> 1) & 1) + ((((q1 >> 1) & 1) - ((q0 >> 1) & 1)) * t); sz += (q0 >> 2) + (((q1 >> 2) - (q0 >> 2)) * t); n++; }
        const px = B.x0 + (i + sx / n) * CELL, py = B.y0 + (j + sy / n) * CELL, pz = B.z0 + (k + sz / n) * CELL;
        // the gradient of the field across the cell points into the rock; the surface faces the other way, into the air
        const gx = (c[1] + c[3] + c[5] + c[7]) - (c[0] + c[2] + c[4] + c[6]), gy = (c[2] + c[3] + c[6] + c[7]) - (c[0] + c[1] + c[4] + c[5]), gz = (c[4] + c[5] + c[6] + c[7]) - (c[0] + c[1] + c[2] + c[3]);
        const l = Math.hypot(gx, gy, gz) || 1;
        V[idx(i, j, k)] = P.length / 3; P.push(px, py, pz); N.push(-gx / l, -gy / l, -gz / l);
      }
      if ((k & 15) === 15) yield;
    }
    yield;
    const I = [];
    const quad = (a, b, c2, d, flip) => { if (a < 0 || b < 0 || c2 < 0 || d < 0) return; if (flip) I.push(a, c2, b, a, d, c2); else I.push(a, b, c2, a, c2, d); };
    for (let k = 1; k < nz - 1; k++) {
      for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
        const s0 = F[idx(i, j, k)] < 0;
        if (s0 !== (F[idx(i + 1, j, k)] < 0)) quad(V[idx(i, j, k)], V[idx(i, j - 1, k)], V[idx(i, j - 1, k - 1)], V[idx(i, j, k - 1)], s0);
        if (s0 !== (F[idx(i, j + 1, k)] < 0)) quad(V[idx(i, j, k)], V[idx(i, j, k - 1)], V[idx(i - 1, j, k - 1)], V[idx(i - 1, j, k)], s0);
        if (s0 !== (F[idx(i, j, k + 1)] < 0)) quad(V[idx(i, j, k)], V[idx(i - 1, j, k)], V[idx(i - 1, j - 1, k)], V[idx(i, j - 1, k)], s0);
      }
      if ((k & 15) === 15) yield;
    }
    // winding follows the surface normal, so lighting is right from inside whatever the quad order was
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c2 = I[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c2] - P[a], vy = P[c2 + 1] - P[a + 1], vz = P[c2 + 2] - P[a + 2];
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      if (fx * N[a] + fy * N[a + 1] + fz * N[a + 2] < 0) { const s = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = s; }
    }
    // Clip rock triangles ONLY within the entrance mouth collar so deep tunnels/chambers can never have deleted walls/ceilings
    // (Spider caves can spawn on gentler slopes so include the first 3 descending approach capsules in the surface-trim collar)
    const m0 = this.mouth, mPad = m0.r + 5.0;
    let mx0 = Math.min(m0.a[0], m0.b[0]), mx1 = Math.max(m0.a[0], m0.b[0]);
    let mz0 = Math.min(m0.a[2], m0.b[2]), mz1 = Math.max(m0.a[2], m0.b[2]);
    if (this.spiderLair) {
      for (let ci = 0; ci < Math.min(3, this.caps.length); ci++) {
        const cc = this.caps[ci];
        mx0 = Math.min(mx0, cc.a[0], cc.b[0]); mx1 = Math.max(mx1, cc.a[0], cc.b[0]);
        mz0 = Math.min(mz0, cc.a[2], cc.b[2]); mz1 = Math.max(mz1, cc.a[2], cc.b[2]);
      }
    }
    mx0 -= mPad; mx1 += mPad; mz0 -= mPad; mz1 += mPad;
    const CLIP = -0.06, keep = [], nv0 = P.length / 3, h = new Float32Array(nv0);
    for (let v = 0; v < nv0; v++) {
      const vx = P[v * 3], vy = P[v * 3 + 1], vz = P[v * 3 + 2];
      h[v] = (vx >= mx0 && vx <= mx1 && vz >= mz0 && vz <= mz1) ? (vy - (this.surfaceAt(vx, vz) - CLIP)) : -1;
    }
    const cutCache = new Map();
    const cutEdge = (a, b) => {
      const k = a < b ? a * 4194304 + b : b * 4194304 + a;
      let id = cutCache.get(k); if (id !== undefined) return id;
      const denom = h[b] - h[a];
      const t = Math.abs(denom) > 1e-6 ? clamp(-h[a] / denom, 0, 1) : 0.5;
      const px = lerp(P[a * 3], P[b * 3], t), pz = lerp(P[a * 3 + 2], P[b * 3 + 2], t);
      const py = this.surfaceAt(px, pz) - CLIP;
      const nx2 = lerp(N[a * 3], N[b * 3], t), ny2 = lerp(N[a * 3 + 1], N[b * 3 + 1], t), nz2 = lerp(N[a * 3 + 2], N[b * 3 + 2], t);
      const nl = Math.hypot(nx2, ny2, nz2) || 1;
      id = P.length / 3; P.push(px, py, pz); N.push(nx2 / nl, ny2 / nl, nz2 / nl);
      cutCache.set(k, id); return id;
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
    // colour: rock tint, darker in crevices; alpha is how much daylight reaches here (only near the mouth)
    const g = { p: P, n: N, u: [], c: [], t: [], b: [], i: keep }, rock = ATL.indexOf('rock');
    const m = this.mouth, mx = (m.a[0] + m.b[0]) / 2, my = (m.a[1] + m.b[1]) / 2, mz = (m.a[2] + m.b[2]) / 2;
    for (let v = 0; v < P.length / 3; v++) {
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], ax = Math.abs(N[v * 3]), ay = Math.abs(N[v * 3 + 1]), az = Math.abs(N[v * 3 + 2]);
      g.u.push(ay > ax && ay > az ? x / 3 : ax > az ? z / 3 : x / 3, ay > ax && ay > az ? z / 3 : y / 3);
      const n = vn3(x * 0.2, y * 0.3, z * 0.2), wet = N[v * 3 + 1] > 0.6 ? 0.85 : 1, tone = (0.55 + n * 0.35) * wet;
      const day = clamp(1 - Math.hypot(x - mx, y - my, z - mz) / 16, 0, 1);
      g.c.push(tone * 0.92, tone * 0.9, tone * 0.95, day); g.t.push(rock); g.b.push(0);
    }
    if (!CAVE_MAT) CAVE_MAT = psx(null, { atlas: true, side: THREE.DoubleSide, defines: { CAVE: '' } });
    this.mesh = new THREE.Mesh(Builder.toGeometry(g), CAVE_MAT);
    this.mesh.matrixAutoUpdate = false; this.mesh.userData.noCast = true; this.mesh.userData.noReceive = true; this.mesh.receiveShadow = false;
    this.tris = keep.length / 3;
  }
  // multi-hue crystal veins, grotto pools, glowing mushrooms, mossy boulders and bone piles across cavern floors & pillars
  buildDeco(R) {
    const b = new Builder(1e6);
    if (!CRY_GEO) { CRY_GEO = new THREE.ConeGeometry(1, 1, 5); CRY_GEO.translate(0, 0.5, 0); CRY_GEO.userData.flat = true; }
    const addCrystalCluster = (cx, cy, cz, pal, scale = 1) => {
      const n = 3 + Math.floor(R() * 3);
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), Vp = new THREE.Vector3(), Vs = new THREE.Vector3();
      for (let c = 0; c < n; c++) {
        const ang = (c / n) * Math.PI * 2 + (R() - 0.5) * 0.6, tilt = c === 0 ? (R() - 0.5) * 0.2 : 0.25 + R() * 0.45;
        const rad = (0.09 + R() * 0.11) * scale, h = (0.48 + R() * 0.85) * scale;
        E.set(Math.sin(ang) * tilt, R() * 6.28, Math.cos(ang) * tilt);
        Q.setFromEuler(E);
        Vp.set(cx + (R() - 0.5) * 0.42 * scale, cy - 0.06, cz + (R() - 0.5) * 0.42 * scale);
        Vs.set(rad, h, rad);
        M.compose(Vp, Q, Vs);
        b.geo('white', CRY_GEO, M, pal.col);
      }
    };
    let mushClusters = 0;
    const mushTarget = 4 + Math.floor(R() * 4); // 4..7 lush patches per cave
    for (let ri = 0; ri < this.rooms.length; ri++) {
      const room = this.rooms[ri];
      const pal = CRY_PAL[(ri + (this.seed & 3)) % CRY_PAL.length];
      const nDeco = this.spiderLair ? (room.isEnd ? 14 : 9) : (room.isEnd ? 18 : 12);
      for (let i = 0; i < nDeco; i++) {
        const a = R() * 6.28, d = this.spiderLair && room.isEnd ? (0.64 + R() * 0.22) : ((room.isEnd ? 0.32 : 0.15) + Math.sqrt(R()) * (room.isEnd ? 0.52 : 0.68));
        const x = room.x + Math.cos(a) * room.rx * d, z = room.z + Math.sin(a) * room.rz * d;
        const y = this.floorAt(x, z, room.floor + 0.5); if (y === null) continue;
        if (this.pools.some((po) => Math.hypot(x - po.x, z - po.z) < po.r * 0.9)) continue;
        const k = R();
        if (k < 0.36) {
          addCrystalCluster(x, y, z, R() < 0.8 ? pal : CRY_PAL[Math.floor(R() * CRY_PAL.length)], room.isEnd ? 1.25 : 0.95);
        } else if (k < 0.62 && mushClusters < mushTarget) {
          mushClusters++;
          for (let c = 0; c < 3 + Math.floor(R() * 3); c++) {
            const mx = x + (R() - 0.5) * 1.1, mz = z + (R() - 0.5) * 1.1, my = this.floorAt(mx, mz, y + 0.5);
            if (my !== null) this.mushrooms.push({ x: mx, y: my, z: mz });
          }
        } else if (k < 0.85) {
          const mat = R() < 0.55 ? 'mossstone' : 'rock';
          for (let c = 0; c < 2 + Math.floor(R() * 2); c++) {
            b.box(mat, x + (R() - 0.5) * 1.1, y + 0.18, z + (R() - 0.5) * 1.1, 0.45 + R() * 0.65, 0.35 + R() * 0.45, 0.45 + R() * 0.65, R() * 3, { col: [0.55, 0.58, 0.54, 0.3] });
          }
        } else {
          b.box('white', x, y + 0.05, z, 0.62, 0.06, 0.08, R() * 3, { col: [0.84, 0.8, 0.72, 0.3] });
          b.box('white', x + 0.18, y + 0.06, z + 0.12, 0.18, 0.14, 0.16, R(), { col: [0.84, 0.8, 0.72, 0.3] });
          b.box('white', x - 0.15, y + 0.04, z - 0.1, 0.45, 0.05, 0.06, R() * 3, { col: [0.8, 0.76, 0.68, 0.3] });
        }
      }
      // soft ambient crystal/grotto glow point in key chambers (1-2 per cave)
      if ((room.isEnd || (ri === 1 && this.lights.length < 1)) && this.lights.length < 2) {
        this.lights.push({ x: room.x, y: room.floor + 2.6, z: room.z, color: pal.light, range: room.isEnd ? 18 : 14, int: room.isEnd ? 0.75 : 0.55 });
      }
    }
    // crystal clusters hugging natural rock pillar bases
    for (let pi = 0; pi < this.pillars.length; pi++) {
      const pl = this.pillars[pi], pal = CRY_PAL[pi % CRY_PAL.length];
      for (let k = 0; k < 2; k++) {
        const a = R() * 6.28, cx = pl.x + Math.cos(a) * (pl.r0 + 0.35), cz = pl.z + Math.sin(a) * (pl.r0 + 0.35);
        const cy = this.floorAt(cx, cz, pl.y0 + 1.0);
        if (cy !== null) addCrystalCluster(cx, cy, cz, pal, 0.9 + R() * 0.4);
      }
    }
    // underground grotto pools: dark luminous blue-teal water surface disc + mossy rim rocks + edge mushrooms
    for (const po of this.pools) {
      b.cyl('white', po.x, po.y - 0.06, po.z, po.r * 0.96, 0.06, 16, { top: true, col: [0.16, 0.46, 0.56, 2] });
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + (R() - 0.5) * 0.35, rx = po.x + Math.cos(a) * (po.r + 0.15), rz = po.z + Math.sin(a) * (po.r + 0.15);
        const ry = this.floorAt(rx, rz, po.floor + 0.6); if (ry === null) continue;
        b.box(k % 2 ? 'mossstone' : 'rock', rx, ry + 0.16, rz, 0.5 + R() * 0.55, 0.32 + R() * 0.3, 0.45 + R() * 0.5, R() * 3, { col: [0.46, 0.52, 0.48, 0.3] });
        if (k % 3 === 0) addCrystalCluster(rx, ry, rz, CRY_PAL[0], 0.72);
      }
      if (this.lights.length < 3) this.lights.push({ x: po.x, y: po.y + 1.6, z: po.z, color: 0x3eb8cc, range: 13, int: 0.5 });
    }
    if (!DECO_MAT) DECO_MAT = psx(null, { atlas: true, defines: { CAVE: '' } });
    const geo = b.one('white');
    this.deco = geo.attributes.position ? new THREE.Mesh(geo, DECO_MAT) : null;
    if (this.deco) { this.deco.matrixAutoUpdate = false; this.deco.userData.noCast = true; }
  }
  dispose() { for (const m of [this.mesh, this.deco]) if (m) { m.parent?.remove(m); m.geometry.dispose(); } }
}
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
