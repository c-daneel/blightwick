// Sprawling 3-level procedurally generated stone Castle Undercroft Dungeon + The King's Chamber + Marshal's Vault.
// Built beneath the Castle Keep & Inner Bailey via a single fine terrain hole capped with solid courtyard/keep stone slabs.
import { THREE, G, WATER, rng, clamp, pick } from './core.js';
import { Builder, addLight } from './gfx.js';
import {
  W, B, OWN, frame, lbox, addCol, addFloor, ownScene, addTerrainHole, addShortcutPair,
  addContainer, groundLoot, groundItem, pChest, pCrate, pBarrel, pTable, addFire, waterPatch,
} from './world.js';
import { ITEMS, mkItem, addTo } from './items.js';

const CELL = 11;
const GX = 5;
const GZ = 4;
const H_LVL = 4.4;
const SLAB_T = 0.36;
const WALL_T = 0.56;
const INNER = CELL * 0.5 - WALL_T * 0.5;
const DOOR_W = 3.4;
const DOOR_H = 3.5;

// Underground palettes (low alpha = shielded from direct sun; lit by dungeon braziers, candelabra & player torch)
const C_STONE   = [0.50, 0.49, 0.47, 0.16];
const C_STONE_D = [0.40, 0.39, 0.38, 0.15];
const C_STONE_L = [0.60, 0.58, 0.54, 0.18];
const C_FLOOR   = [0.46, 0.45, 0.43, 0.16];
const C_CEIL    = [0.36, 0.35, 0.34, 0.14];
const C_WOOD    = [0.48, 0.36, 0.26, 0.18];
const C_DWOOD   = [0.34, 0.24, 0.17, 0.18];
const C_IRON    = [0.24, 0.25, 0.28, 0.18];
const C_GOLD    = [0.82, 0.68, 0.28, 0.22];
const C_CRIMSON = [0.54, 0.10, 0.10, 0.20];
const C_BONE    = [0.78, 0.74, 0.65, 0.18];

// Surface cap flagstone palette (matches castle courtyard daylight look on top, dark stone ceiling underneath)
const C_CAP_TOP = [0.74, 0.72, 0.68, 1.0];

// Helper: split a rectangle [x0, x1] x [z0, z1] around an optional cutout [hx0, hx1] x [hz0, hz1]
function splitRect(x0, x1, z0, z1, hole) {
  if (!hole) return [[x0, x1, z0, z1]];
  const [hx0, hx1, hz0, hz1] = hole;
  const cx0 = clamp(hx0, x0, x1), cx1 = clamp(hx1, x0, x1);
  const cz0 = clamp(hz0, z0, z1), cz1 = clamp(hz1, z0, z1);
  if (cx1 <= cx0 + 0.05 || cz1 <= cz0 + 0.05) return [[x0, x1, z0, z1]];
  const out = [];
  if (cx0 > x0 + 0.05) out.push([x0, cx0, z0, z1]);
  if (cx1 < x1 - 0.05) out.push([cx1, x1, z0, z1]);
  if (cz0 > z0 + 0.05) out.push([cx0, cx1, z0, cz0]);
  if (cz1 < z1 - 0.05) out.push([cx0, cx1, cz1, z1]);
  return out;
}

// Helper: add a solid horizontal slab + walkable floor across a rectangle, skipping an optional rectangular opening
function addDeck(x0, x1, z0, z1, topY, upper, hole, matTop, colTop, colBot) {
  const plates = splitRect(x0, x1, z0, z1, hole);
  const fcol = colBot ? { b: colBot, t: colTop } : undefined;
  for (const [a0, a1, b0, b1] of plates) {
    const sw = a1 - a0, sd = b1 - b0;
    if (sw < 0.08 || sd < 0.08) continue;
    const mx = (a0 + a1) * 0.5, mz = (b0 + b1) * 0.5;
    B.box(matTop, mx, topY - SLAB_T * 0.5, mz, sw, SLAB_T, sd, 0, { col: colTop, fcol, uvs: 3 });
    addCol(mx, mz, sw * 0.5, sd * 0.5, 0, topY - SLAB_T, topY);
    addFloor(mx, mz, sw * 0.5 + 0.05, sd * 0.5 + 0.05, 0, topY, upper);
  }
}

// Helper: build a wall along X or Z between rooms, optionally with a wide arched doorway in the center
export function buildPartition(ax, az, bx, bz, y0, h, open, doorW = DOOR_W, doorH = DOOR_H, col = C_STONE) {
  const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
  const len = Math.hypot(bx - ax, bz - az);
  const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
  if (!open) {
    const sx = alongX ? len : WALL_T, sz = alongX ? WALL_T : len;
    B.box('mossstone', mx, y0 + h * 0.5, mz, sx, h, sz, 0, { col, uvs: 3, skip: 'tb' });
    addCol(mx, mz, sx * 0.5, sz * 0.5, 0, y0, y0 + h);
    return;
  }
  const effDoorH = Math.min(doorH, Math.max(2.4, h - 0.28));
  const sideLen = (len - doorW) * 0.5;
  if (sideLen > 0.1) {
    for (const s of [-1, 1]) {
      const off = s * (doorW * 0.5 + sideLen * 0.5);
      const px = alongX ? mx + off : mx, pz = alongX ? mz : mz + off;
      const sx = alongX ? sideLen : WALL_T, sz = alongX ? WALL_T : sideLen;
      B.box('mossstone', px, y0 + h * 0.5, pz, sx, h, sz, 0, { col, uvs: 3, skip: 'tb' });
      addCol(px, pz, sx * 0.5, sz * 0.5, 0, y0, y0 + h);
      // Stone jamb pilaster flanking the archway
      const jOff = s * (doorW * 0.5 + 0.14);
      const jx = alongX ? mx + jOff : mx, jz = alongX ? mz : mz + jOff;
      B.box('stone', jx, y0 + effDoorH * 0.5, jz, alongX ? 0.32 : WALL_T + 0.18, effDoorH, alongX ? WALL_T + 0.18 : 0.32, 0, { col: C_STONE_L, skip: 'tb' });
    }
  }
  // Overhead stone lintel & arch voussoir beam
  const lh = Math.max(0.25, h - effDoorH);
  const lsx = alongX ? doorW : WALL_T, lsz = alongX ? WALL_T : doorW;
  B.box('mossstone', mx, y0 + effDoorH + lh * 0.5, mz, lsx, lh, lsz, 0, { col, uvs: 2.5, skip: 'tb' });
  addCol(mx, mz, lsx * 0.5, lsz * 0.5, 0, y0 + effDoorH, y0 + h);
  B.box('stone', mx, y0 + effDoorH + 0.12, mz, alongX ? doorW + 0.64 : WALL_T + 0.22, 0.26, alongX ? WALL_T + 0.22 : doorW + 0.64, 0, { col: C_STONE_L });
}

// Helper: underground dungeon brazier (optionally registers a flickering point light)
function dungeonBrazier(x, y, z, withLight = true, lightCol = 0xff9438, range = 14, intensity = 1.25) {
  B.cyl('metal', x, y, z, 0.14, 0.95, 6, { col: C_IRON });
  B.cyl('metal', x, y + 0.95, z, 0.26, 0.36, 6, { col: C_IRON, r2: 0.46 });
  B.box('emis', x, y + 1.34, z, 0.48, 0.24, 0.48, 0, { col: lightCol === 0xff5a28 ? [1.0, 0.36, 0.12, 2] : [1.0, 0.56, 0.16, 2] });
  addCol(x, z, 0.34, 0.34, 0, y, y + 1.5);
  addFire(x, y + 1.08, z, 'brazier');
  if (withLight) W.braziers.push(addLight(x, y + 2.25, z, lightCol, range, intensity, true));
}

// Helper: wall-mounted wrought-iron torch sconce (x, y, z on exact inner stone wall face; local +Z points into room)
export function wallSconce(x, y, z, ry = 0, withLight = false) {
  const F = frame(x, z, ry);
  // Forged iron backplate bolted flush to the stone wall + bracket arm & angled support strut
  lbox(F, 'metal', 0, y - 0.04, 0.015, 0.16, 0.34, 0.05, { col: C_IRON });
  lbox(F, 'metal', 0, y - 0.02, 0.14, 0.06, 0.06, 0.24, { col: C_IRON });
  lbox(F, 'metal', 0, y - 0.10, 0.12, 0.05, 0.05, 0.18, { col: C_IRON });
  // Torch iron cup & glowing flame ember protruding cleanly into the room
  lbox(F, 'metal', 0, y + 0.02, 0.25, 0.16, 0.34, 0.16, { col: C_IRON });
  lbox(F, 'emis', 0, y + 0.26, 0.25, 0.19, 0.21, 0.19, { col: [1.0, 0.64, 0.22, 2] });
  const [fx, fz] = F.P(0, 0.25);
  addFire(fx, y + 0.20, fz, 'brazier');
  if (withLight) W.braziers.push(addLight(fx, y + 0.45, fz, 0xff9b42, 13, 1.05, true));
}

// Helper: build a wide walkable stone staircase descending North (-Z) from zStart (topY) down to zEnd (botY)
function buildStaircase(cx, zStart, zEnd, topY, botY, width, steps, addBalustrade = true) {
  const totalZ = zStart - zEnd;
  const run = totalZ / steps;
  const stepH = (topY - botY) / steps;
  const hw = width * 0.5;
  for (let i = 0; i < steps; i++) {
    // i = 0 is bottom step near zEnd; i = steps - 1 is top step near zStart
    const sy = botY + stepH * (i + 1);
    const sz = zEnd + (i + 0.5) * run;
    const th = i < 2 ? sy - botY : 0.28;
    B.box('stone', cx, sy - th * 0.5, sz, width, th, run, 0, { col: C_STONE_L, uvs: 2, skip: i < 2 ? 'b' : '' });
    addCol(cx, sz, hw, (run + 0.06) * 0.5, 0, sy - th, sy, 'stair');
  }
  // Solid stone side walls flanking the stair run so nothing falls off sideways
  const midZ = (zStart + zEnd) * 0.5;
  const spanZ = Math.abs(totalZ) + 0.2;
  const wallBot = botY - 0.28;
  const wallTop = topY - 0.02;
  const wallH = wallTop - wallBot;
  for (const s of [-1, 1]) {
    const sx = cx + s * (hw + 0.16);
    B.box('mossstone', sx, wallBot + wallH * 0.5, midZ, 0.30, wallH, spanZ, 0, { col: C_STONE_D, uvs: 2.5 });
    addCol(sx, midZ, 0.16, spanZ * 0.5, 0, botY, topY - 0.05);
  }
  // Stone safety balustrades around the West, East, and North (bottom) edges on the upper floor
  if (addBalustrade) {
    const balZ0 = zEnd - 0.26;
    const balZ1 = zStart + 0.20;
    const balMidZ = (balZ0 + balZ1) * 0.5;
    const balLenZ = balZ1 - balZ0;
    for (const s of [-1, 1]) {
      const bx = cx + s * (hw + 0.14);
      B.box('stone', bx, topY + 0.45, balMidZ, 0.22, 0.90, balLenZ, 0, { col: C_STONE_L, skip: 'b' });
      addCol(bx, balMidZ, 0.14, balLenZ * 0.5, 0, topY, topY + 0.95);
    }
    B.box('stone', cx, topY + 0.45, zEnd - 0.14, width + 0.06, 0.90, 0.24, 0, { col: C_STONE_L, skip: 'b' });
    addCol(cx, zEnd - 0.14, hw + 0.28, 0.14, 0, topY, topY + 0.95);
  }
}

// Helper: ornate iron-and-gold sealed door mesh (returned as THREE.Group registered via ownScene)
function buildRoyalDoorMesh(x, y, z) {
  const bb = new Builder(1e6);
  // Heavy dark oak & iron double doors spanning Z (-1.65..+1.65), thickness X = 0.28, height 3.45
  bb.box('darkwood', 0, 1.72, 0, 0.24, 3.44, 3.32, 0, { col: [0.24, 0.16, 0.12, 0.35] });
  // Iron perimeter & central seam straps (vertical strap proud of horizontal straps by +0.012 m per face)
  bb.box('metal', 0, 1.72, 0, 0.304, 3.42, 0.14, 0, { col: [0.20, 0.20, 0.23, 0.35] });
  for (const hy of [0.55, 1.72, 2.88]) {
    bb.box('metal', 0, hy, 0, 0.28, 0.14, 3.34, 0, { col: [0.22, 0.22, 0.26, 0.35] });
  }
  // Gilded royal heraldic cross-frame & trim on both faces
  for (const s of [-1, 1]) {
    bb.box('white', s * 0.156, 1.72, 0, 0.052, 2.6, 0.22, 0, { col: [0.92, 0.74, 0.24, 0.55] });
    bb.box('white', s * 0.140, 2.05, 0, 0.060, 0.22, 2.1, 0, { col: [0.92, 0.74, 0.24, 0.55] });
    // Ornate golden ring pulls & glowing golden crown seal in the center
    bb.box('white', s * 0.165, 1.45, -0.38, 0.06, 0.24, 0.16, 0, { col: [0.95, 0.78, 0.28, 0.65] });
    bb.box('white', s * 0.165, 1.45, 0.38, 0.06, 0.24, 0.16, 0, { col: [0.95, 0.78, 0.28, 0.65] });
    bb.box('emis', s * 0.186, 2.05, 0, 0.052, 0.34, 0.34, 0, { col: [1.0, 0.80, 0.25, 2] });
  }
  const grp = new THREE.Group();
  bb.build(grp);
  grp.position.set(x, y, z);
  grp.updateMatrixWorld(true);
  return ownScene(grp, () => grp.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); }));
}

// Helper: carved heraldic wall banner mounted flush on a solid stone wall face (x, z on inner wall face; local +Z into room)
export function dungeonBanner(x, y, z, ry, primary = C_CRIMSON, trim = C_GOLD, h = 2.6, w = 1.05) {
  const F = frame(x, z, ry);
  // Two wrought-iron wall plates & horizontal mounting brackets anchoring the rod into the stone wall
  const bOff = Math.max(0.24, w * 0.42);
  for (const s of [-1, 1]) {
    lbox(F, 'metal', s * bOff, y + 0.05, 0.015, 0.10, 0.18, 0.04, { col: C_IRON });
    lbox(F, 'metal', s * bOff, y + 0.05, 0.055, 0.05, 0.05, 0.06, { col: C_IRON });
    // Decorative crossbar finial caps
    lbox(F, 'metal', s * (w * 0.5 + 0.14), y + 0.05, 0.075, 0.07, 0.10, 0.10, { col: C_IRON });
  }
  // Iron suspension crossbar, hanging cloth tapestry, and gilded heraldic cross
  lbox(F, 'metal', 0, y + 0.05, 0.075, w + 0.24, 0.07, 0.07, { col: C_IRON });
  lbox(F, 'cloth', 0, y - h * 0.5, 0.075, w, h, 0.04, { col: primary });
  lbox(F, 'white', 0, y - h * 0.48, 0.109, w * 0.22, h * 0.82, 0.012, { col: trim });
  lbox(F, 'white', 0, y - h * 0.34, 0.118, w * 0.74, h * 0.12, 0.012, { col: trim });
}

// Helper: hang a room banner ONLY on a guaranteed solid wall (never across an open doorway!)
function placeRoomBanner(rx, rz, fy, h, exits, prefOrder, primary = C_CRIMSON, trim = C_GOLD, bh = 2.2, bw = 0.95) {
  const walls = {
    n: { x: rx, z: rz - INNER, ry: 0 },
    s: { x: rx, z: rz + INNER, ry: Math.PI },
    w: { x: rx - INNER, z: rz, ry: Math.PI / 2 },
    e: { x: rx + INNER, z: rz, ry: -Math.PI / 2 },
  };
  const ex = exits || {};
  for (const dir of prefOrder) {
    if (!ex[dir]) {
      const p = walls[dir];
      dungeonBanner(p.x, fy + h - 0.65, p.z, p.ry, primary, trim, bh, bw);
      return;
    }
  }
  // Fallback if all 4 walls have doorways: mount flush on the solid SW corner pier (well clear of the ±2.0 m doorway jambs)
  dungeonBanner(rx - 3.55, fy + h - 0.55, rz + INNER, Math.PI, primary, trim, Math.min(bh, 1.95), Math.min(bw, 0.85));
}

// Procedural connected room-graph builder on a GX x GZ grid
function buildLevelGraph(r, startC, startR, endC, endR, blockedFn, targetRooms) {
  const key = (c, row) => c + ',' + row;
  const active = new Set();
  const edges = new Set();
  const edgeKey = (c1, r1, c2, r2) => (c1 < c2 || (c1 === c2 && r1 < r2)) ? `${c1},${r1}-${c2},${r2}` : `${c2},${r2}-${c1},${r1}`;
  const inBounds = (c, row) => c >= 0 && c < GX && row >= 0 && row < GZ && !blockedFn(c, row);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  // 1. Carve a winding procedural path from start to end using randomized BFS / greedy-jittered walk
  const visited = new Set([key(startC, startR)]);
  const parent = new Map();
  const stack = [[startC, startR]];
  let found = false;
  while (stack.length) {
    // Pick with 70% DFS bias (winding corridors) and 30% random frontier
    const idx = r() < 0.72 ? stack.length - 1 : Math.floor(r() * stack.length);
    const [cc, cr] = stack.splice(idx, 1)[0];
    if (cc === endC && cr === endR) { found = true; break; }
    const nd = dirs.slice();
    for (let i = nd.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [nd[i], nd[j]] = [nd[j], nd[i]]; }
    for (const [dc, dr] of nd) {
      const nc = cc + dc, nr = cr + dr, nk = key(nc, nr);
      if (!inBounds(nc, nr) || visited.has(nk)) continue;
      visited.add(nk);
      parent.set(nk, [cc, cr]);
      stack.push([nc, nr]);
    }
  }
  active.add(key(startC, startR));
  if (found) {
    let cur = [endC, endR];
    while (cur) {
      const [cc, cr] = cur;
      active.add(key(cc, cr));
      const p = parent.get(key(cc, cr));
      if (p) edges.add(edgeKey(cc, cr, p[0], p[1]));
      cur = p;
    }
  } else {
    // Fallback Manhattan bridge
    let cc = startC, cr = startR;
    while (cc !== endC || cr !== endR) {
      const nc = cc !== endC ? cc + Math.sign(endC - cc) : cc;
      const nr = nc === cc && cr !== endR ? cr + Math.sign(endR - cr) : cr;
      active.add(key(nc, nr));
      edges.add(edgeKey(cc, cr, nc, nr));
      cc = nc; cr = nr;
    }
  }

  // 2. Grow 2-3+ branching discovery rooms off the spine until targetRooms is reached
  let guard = 0;
  while (active.size < targetRooms && guard++ < 80) {
    const list = [...active];
    const [cc, cr] = pick(r, list).split(',').map(Number);
    const nd = dirs.slice();
    for (let i = nd.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [nd[i], nd[j]] = [nd[j], nd[i]]; }
    for (const [dc, dr] of nd) {
      const nc = cc + dc, nr = cr + dr, nk = key(nc, nr);
      if (!inBounds(nc, nr) || active.has(nk)) continue;
      active.add(nk);
      edges.add(edgeKey(cc, cr, nc, nr));
      break;
    }
  }

  // 3. Add 1-2 extra loop connections between adjacent active rooms for richer dungeon exploration
  let loops = 0;
  for (const k of active) {
    if (loops >= 2) break;
    const [cc, cr] = k.split(',').map(Number);
    for (const [dc, dr] of [[1, 0], [0, 1]]) {
      const nc = cc + dc, nr = cr + dr;
      const ek = edgeKey(cc, cr, nc, nr);
      if (active.has(key(nc, nr)) && !edges.has(ek) && r() < 0.25) {
        edges.add(ek);
        loops++;
        break;
      }
    }
  }

  return { active, edges, key, edgeKey };
}

// Decorate one procedural dungeon room cell (all furniture stays clear of doorway lanes & cell edges!)
export function decorateRoom(kind, rx, rz, fy, h, r, withLight, exits = null) {
  const F = frame(rx, rz, 0);
  B.detail = true;
  if (kind === 'armory') {
    // Wall weapon racks & armor stands tucked safely into corners
    for (const sx of [-3.6, 3.6]) {
      lbox(F, 'timber', sx, fy + 1.05, -3.9, 2.2, 2.1, 0.24, { col: C_WOOD }, true);
      addContainer(F, sx, fy + 1.0, -3.55, 'rack', 'dungeon');
    }
    pChest(F, -3.4, 3.3, fy, 0.2, 'dungeon');
    pCrate(F, 3.5, 3.2, fy, 'armory', true);
    pCrate(F, 2.6, 3.6, fy, 'military', false);
    pBarrel(F, -3.8, -2.5, fy, 'military', false);
    // Decorative steel-banded shield racks on corners (kept clear of East doorway lane)
    lbox(F, 'metal', 3.9, fy + 0.9, -2.6, 0.16, 1.5, 1.0, { col: C_IRON }, true);
    groundLoot(rx + (r() - 0.5) * 2.2, fy + 0.05, rz + (r() - 0.5) * 2.2, 'armory', 0.72);
    placeRoomBanner(rx, rz, fy, h, exits, ['n', 's', 'e', 'w'], C_CRIMSON, C_GOLD, 2.2, 0.95);
    if (withLight) dungeonBrazier(rx - 2.3, fy, rz - 2.2, true, 0xff9840, 14, 1.15);
  } else if (kind === 'gaol') {
    // Iron-barred prison cells in the NW & NE corners (leaving central cross-corridors wide open!)
    const barH = h - 0.25;
    for (const s of [-1, 1]) {
      // Stone divider wall spanning cleanly to the outer room wall (±5.22)
      lbox(F, 'mossstone', s * 3.65, fy + barH * 0.5, -2.15, 3.14, barH, 0.26, { col: C_STONE_D, skip: 'b' }, true);
      // Vertical iron bars & crossbars spanning cleanly from the North wall (-5.22) to the divider wall (-2.15)
      for (let k = 0; k < 7; k++) {
        const bz = -5.02 + k * 0.42;
        lbox(F, 'metal', s * 2.15, fy + barH * 0.5, bz, 0.07, barH, 0.07, { col: C_IRON });
      }
      lbox(F, 'metal', s * 2.15, fy + 1.0, -3.685, 0.09, 0.07, 3.07, { col: C_IRON });
      lbox(F, 'metal', s * 2.15, fy + 2.4, -3.685, 0.09, 0.07, 3.07, { col: C_IRON });
      // Stone prisoner bench + scattered bones inside each cell
      lbox(F, 'stone', s * 4.1, fy + 0.28, -3.5, 0.85, 0.56, 1.9, { col: C_STONE }, true);
      lbox(F, 'white', s * 3.1, fy + 0.05, -3.9, 0.52, 0.06, 0.08, { rot: 0.4 * s, col: C_BONE });
      lbox(F, 'white', s * 2.9, fy + 0.08, -3.6, 0.17, 0.15, 0.16, { rot: 0.9, col: C_BONE });
    }
    // Hanging iron gibbet cage in the SE corner (chain reaches all the way down to cage top fy + 1.985)
    const chainBot = fy + 1.985;
    const chainH = Math.max(0.2, (fy + h) - chainBot);
    lbox(F, 'metal', 3.4, chainBot + chainH * 0.5, 3.4, 0.06, chainH, 0.06, { col: C_IRON });
    lbox(F, 'metal', 3.4, fy + 1.95, 3.4, 0.95, 0.07, 0.95, { col: C_IRON });
    lbox(F, 'metal', 3.4, fy + 0.95, 3.4, 0.95, 0.07, 0.95, { col: C_IRON });
    for (const [ox, oz] of [[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]]) {
      lbox(F, 'metal', 3.4 + ox, fy + 1.45, 3.4 + oz, 0.06, 0.93, 0.06, { col: C_IRON, skip: 'tb' });
    }
    pChest(F, -3.5, 3.4, fy, 0.4, 'crypt');
    pCrate(F, -2.5, 3.7, fy, 'dungeon', true);
    if (withLight) dungeonBrazier(rx + 2.2, fy, rz + 2.2, true, 0xff8232, 13, 1.1);
  } else if (kind === 'warroom') {
    // Long oak war/banquet table off-center + benches, wine barrels, crates, wall banner
    lbox(F, 'planks', -2.6, fy + 0.78, -2.6, 3.2, 0.10, 1.3, { col: C_WOOD });
    for (const [lx, lz] of [[-4.0, -3.1], [-1.2, -3.1], [-4.0, -2.1], [-1.2, -2.1]]) {
      lbox(F, 'timber', lx, fy + 0.38, lz, 0.12, 0.76, 0.12, { col: C_DWOOD });
    }
    addCol(rx - 2.6, rz - 2.6, 1.6, 0.65, 0, fy, fy + 0.85);
    // Parchment war maps & mugs on the table
    lbox(F, 'white', -2.8, fy + 0.85, -2.55, 0.85, 0.02, 0.62, { rot: 0.12, col: [0.82, 0.76, 0.60, 0.24] });
    groundLoot(rx - 2.2, fy + 0.85, rz - 2.6, 'military', 0.75);
    pBarrel(F, 3.8, -3.8, fy, 'tavern', true);
    pBarrel(F, 3.0, -3.9, fy, 'food', false);
    pCrate(F, 3.6, 3.4, fy, 'dungeon', true);
    pChest(F, -3.4, 3.4, fy, 0, 'military');
    placeRoomBanner(rx, rz, fy, h, exits, ['w', 'e', 's', 'n'], C_CRIMSON, C_GOLD, 2.2, 0.95);
    if (withLight) dungeonBrazier(rx + 2.4, fy, rz - 2.2, true, 0xff9e44, 14, 1.2);
  } else if (kind === 'crypt') {
    // 4 stone crypt pillars + 2 carved stone sarcophagi in opposite quadrants
    const shaftH = h - 0.44;
    for (const [px, pz] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) {
      lbox(F, 'stone', px, fy + 0.44 + shaftH * 0.5, pz, 0.72, shaftH, 0.72, { col: C_STONE_D, skip: 'b' }, true);
      lbox(F, 'stone', px, fy + 0.22, pz, 0.92, 0.44, 0.92, { col: C_STONE_L, skip: 'b' }, true);
    }
    for (const [sx, sz, rot] of [[-3.7, -3.5, 0], [3.7, 3.5, Math.PI]]) {
      lbox(F, 'stone', sx, fy + 0.45, sz, 1.15, 0.90, 2.25, { rot, col: C_STONE_L }, true);
      lbox(F, 'stone', sx, fy + 0.96, sz, 1.24, 0.14, 2.34, { rot, col: C_STONE });
      addContainer(F, sx, fy + 0.65, sz, 'coffin', 'dungeon');
    }
    // Scattered skull/bones & crypt loot
    lbox(F, 'white', -3.4, fy + 0.07, 3.4, 0.18, 0.16, 0.18, { rot: 0.5, col: C_BONE });
    groundLoot(rx + 3.4, fy + 0.05, rz - 3.4, 'crypt', 0.68);
    if (withLight) dungeonBrazier(rx, fy, rz, true, 0x88b4ff, 14, 1.05);
  } else if (kind === 'alchemist') {
    // Apothecary tables, shelves & glowing emerald/amber/violet alchemical phials + bubbling cauldron
    pTable(F, -3.2, -3.2, fy, 0, 'church');
    lbox(F, 'planks', 3.7, fy + 0.9, -3.6, 1.9, 1.8, 0.42, { col: C_WOOD }, true);
    addContainer(F, 3.7, fy + 1.0, -3.25, 'shelf', 'church');
    // Glowing alchemical phials on workbench & shelf
    const phials = [
      [-3.5, 0.88, -3.2, [0.22, 1.0, 0.48, 2]],
      [-3.1, 0.86, -3.0, [0.85, 0.32, 1.0, 2]],
      [-2.8, 0.90, -3.3, [1.0, 0.72, 0.22, 2]],
      [3.3, 1.45, -3.55, [0.25, 0.95, 0.75, 2]],
      [4.0, 1.45, -3.55, [1.0, 0.42, 0.20, 2]],
    ];
    for (const [px, py, pz, pc] of phials) {
      lbox(F, 'emis', px, fy + py, pz, 0.14, 0.24, 0.14, { col: pc });
    }
    // Iron alchemist cauldron over embers in the SE corner
    B.cyl('metal', rx + 3.1, fy + 0.22, rz + 3.1, 0.58, 0.72, 8, { col: C_IRON });
    B.cyl('emis', rx + 3.1, fy + 0.88, rz + 3.1, 0.46, 0.08, 8, { col: [0.25, 0.95, 0.55, 2], top: true });
    B.box('emis', rx + 3.1, fy + 0.10, rz + 3.1, 0.7, 0.16, 0.7, 0, { col: [1.0, 0.42, 0.12, 2] });
    addCol(rx + 3.1, rz + 3.1, 0.6, 0.6, 0, fy, fy + 0.95);
    pCrate(F, -3.5, 3.4, fy, 'church', true);
    pChest(F, -2.3, 3.5, fy, 0.15, 'dungeon');
    groundLoot(rx + 3.0, fy + 0.05, rz - 2.6, 'church', 0.75);
    if (withLight) W.braziers.push(addLight(rx + 2.8, fy + 1.9, rz + 2.8, 0x56e0a0, 13, 1.15, true));
  } else if (kind === 'cistern') {
    // Sunken water basin in the room center (4.2 x 4.2 m) bordered by low stone curb + wide 3.1 m dry perimeter walkways!
    lbox(F, 'stone', 0, fy + 0.17, -2.15, 3.78, 0.34, 0.30, { col: C_STONE_L, skip: 'b' }, true);
    lbox(F, 'stone', 0, fy + 0.17, 2.15, 3.78, 0.34, 0.30, { col: C_STONE_L, skip: 'b' }, true);
    lbox(F, 'stone', -2.15, fy + 0.17, 0, 0.30, 0.34, 3.78, { col: C_STONE_L, skip: 'b' }, true);
    lbox(F, 'stone', 2.15, fy + 0.17, 0, 0.30, 0.34, 3.78, { col: C_STONE_L, skip: 'b' }, true);
    lbox(F, 'white', 0, fy + 0.04, 0, 3.9, 0.06, 3.9, { col: [0.05, 0.08, 0.10, 0.18] });
    waterPatch(rx, fy + 0.24, rz, new THREE.PlaneGeometry(3.92, 3.92), 0);
    // 4 corner stone arches framing the cistern pool
    for (const [px, pz] of [[-2.15, -2.15], [2.15, -2.15], [-2.15, 2.15], [2.15, 2.15]]) {
      lbox(F, 'mossstone', px, fy + h * 0.5, pz, 0.52, h, 0.52, { col: C_STONE_D, skip: 'b' }, true);
    }
    // Dry alcove loot & chest
    pChest(F, -3.7, -3.7, fy, 0.4, 'dungeon');
    pBarrel(F, 3.8, -3.6, fy, 'food', true);
    pCrate(F, 3.6, 3.6, fy, 'military', true);
    if (withLight) wallSconce(rx - INNER, fy + 2.35, rz - 3.3, Math.PI / 2, true);
  }
  B.detail = false;
}

// Build The King's Chamber (sealed behind the Locked Royal Door on Level 1!)
function buildKingsChamber(rx, rz, fy, h, r) {
  const F = frame(rx, rz, 0);
  // Crimson royal runner carpet leading from West doorway to the East royal dais (gold borders strictly outside cloth)
  lbox(F, 'cloth', -1.455, fy + 0.03, 0, 5.49, 0.04, 2.16, { col: C_CRIMSON });
  lbox(F, 'white', -1.455, fy + 0.028, -1.155, 5.49, 0.036, 0.13, { col: C_GOLD });
  lbox(F, 'white', -1.455, fy + 0.028, 1.155, 5.49, 0.036, 0.13, { col: C_GOLD });

  // Raised gilded stone royal dais on the East side
  lbox(F, 'stone', 3.1, fy + 0.16, 0, 3.6, 0.32, 6.2, { col: C_STONE_L }, true);
  addFloor(rx + 3.1, rz, 1.85, 3.15, 0, fy + 0.32, true);

  // The King's High Throne behind the desk
  lbox(F, 'darkwood', 4.25, fy + 1.32, 0, 0.85, 2.0, 1.35, { col: C_DWOOD }, true);
  lbox(F, 'white', 3.87, fy + 1.95, 0, 0.12, 1.2, 1.1, { col: C_GOLD });
  lbox(F, 'cloth', 4.02, fy + 0.72, 0, 0.65, 0.18, 1.1, { col: C_CRIMSON });

  // The King's Royal Desk (with the King's War-Map placed visibly on top!)
  const deskLx = 1.95, deskLz = 0.0;
  lbox(F, 'darkwood', deskLx, fy + 0.74, deskLz, 1.35, 0.14, 2.45, { col: C_WOOD });
  lbox(F, 'white', deskLx, fy + 0.75, deskLz, 1.38, 0.06, 2.48, { col: C_GOLD });
  for (const [lx, lz] of [[-0.55, -1.05], [0.55, -1.05], [-0.55, 1.05], [0.55, 1.05]]) {
    lbox(F, 'darkwood', deskLx + lx, fy + 0.50, deskLz + lz, 0.14, 0.36, 0.14, { col: C_DWOOD, skip: 'b' });
  }
  addCol(rx + deskLx, rz + deskLz, 0.72, 1.25, 0, fy, fy + 0.90);
  // Decorative parchment scroll beside the interactable dragonmap
  lbox(F, 'white', deskLx + 0.1, fy + 0.83, deskLz - 0.65, 0.62, 0.03, 0.48, { rot: 0.18, col: [0.86, 0.80, 0.64, 0.3] });
  // Guaranteed King's War-Map (`dragonmap`) visibly seated flush on the royal desk!
  groundItem(rx + deskLx - 0.1, fy + 0.82, rz + deskLz + 0.1, 'dragonmap');

  // The King's Royal Chest — ornate gilded iron-bound chest pre-populated with Anti-Dragonfire Shield & royal plate!
  const chestLx = 2.9, chestLz = -3.65;
  lbox(F, 'darkwood', chestLx, fy + 0.36, chestLz, 1.22, 0.72, 0.74, { col: [0.32, 0.14, 0.12, 0.28] }, true);
  lbox(F, 'white', chestLx, fy + 0.74, chestLz, 1.26, 0.08, 0.76, { col: C_GOLD });
  for (const sx of [-0.48, 0, 0.48]) {
    lbox(F, 'white', chestLx + sx, fy + 0.38, chestLz, 0.09, 0.74, 0.79, { col: C_GOLD });
  }
  const kingChest = addContainer(F, chestLx, fy + 0.4, chestLz, 'chest', 'dungeon', { name: "King's Royal Chest", w: 8, h: 5 });
  if (!kingChest.items) {
    kingChest.items = [];
    const put = (key, opts = {}) => {
      if (!ITEMS[key]) return;
      const it = mkItem(key, { cond: 100, ...opts });
      if (!addTo(kingChest, it)) kingChest.items.push(it);
    };
    put('dragonshield');
    const plateKey = r() < 0.5 ? (ITEMS.heavyplate ? 'heavyplate' : 'lightplate') : (ITEMS.lightplate ? 'lightplate' : 'heavyplate');
    if (plateKey && ITEMS[plateKey]) put(plateKey);
    const helmKey = r() < 0.5 ? (ITEMS.sallet ? 'sallet' : 'barbute') : (ITEMS.barbute ? 'barbute' : 'sallet');
    if (helmKey && ITEMS[helmKey]) put(helmKey);
    put('herbs', { q: 2 });
    put('wine', { q: 1 });
  }

  // Secondary royal armor rack & bookshelves
  B.detail = true;
  lbox(F, 'darkwood', 2.9, fy + 1.05, 3.85, 2.2, 2.1, 0.32, { col: C_DWOOD }, true);
  addContainer(F, 2.9, fy + 1.0, 3.45, 'rack', 'armory');
  pBarrel(F, -3.6, 3.8, fy, 'tavern', true);
  pCrate(F, -3.5, -3.7, fy, 'dungeon', true);

  // 2 tall gilded royal candelabra with warm golden light
  for (const sz of [-2.45, 2.45]) {
    const cx2 = rx + 0.65, cz2 = rz + sz;
    B.cyl('white', cx2, fy, cz2, 0.18, 0.14, 8, { col: C_GOLD, top: true });
    B.cyl('white', cx2, fy + 0.14, cz2, 0.06, 1.55, 6, { col: C_GOLD });
    B.box('white', cx2, fy + 1.65, cz2, 0.55, 0.06, 0.06, 0, { col: C_GOLD });
    for (const ox of [-0.24, 0, 0.24]) {
      B.cyl('white', cx2 + ox, fy + 1.68, cz2, 0.04, 0.24, 6, { col: [0.95, 0.92, 0.82, 0.3] });
      B.box('emis', cx2 + ox, fy + 1.98, cz2, 0.08, 0.14, 0.08, 0, { col: [1.0, 0.82, 0.35, 2] });
    }
    addCol(cx2, cz2, 0.22, 0.22, 0, fy, fy + 1.9);
    W.braziers.push(addLight(cx2, fy + 2.25, cz2, 0xffcf7a, 12, 1.3, true));
  }

  // Royal crimson & gold banners hanging flush along all 3 solid walls (West wall holds the Royal Door)
  dungeonBanner(rx + INNER, fy + h - 0.55, rz, -Math.PI / 2, C_CRIMSON, C_GOLD, 2.9, 1.35);
  dungeonBanner(rx, fy + h - 0.65, rz - INNER, 0, C_CRIMSON, C_GOLD, 2.5, 1.1);
  dungeonBanner(rx, fy + h - 0.65, rz + INNER, Math.PI, C_CRIMSON, C_GOLD, 2.5, 1.1);
  B.detail = false;
}

// Build Level 3 Sovereign's Crypt / Marshal's Vault (22 x 22 m, 6.8 m vaulted boss arena!)
function buildMarshalsVault(ax0, az0, y3, vaultH, entryEastSide, r, castleId = null) {
  const S = CELL * 2; // 22 m
  const cx = ax0 + S * 0.5;
  const cz = az0 + S * 0.5;
  const F = frame(cx, cz, 0);

  // Vault floor & soaring ceiling slab (exact S + WALL_T footprint so it never pokes into Level 2 walls)
  addDeck(ax0, ax0 + S, az0, az0 + S, y3, false, null, 'stone', C_FLOOR, C_CEIL);
  B.box('mossstone', cx, y3 + vaultH + 0.25, cz, S + WALL_T, 0.5, S + WALL_T, 0, { col: C_CEIL, uvs: 3 });
  addCol(cx, cz, (S + WALL_T) * 0.5, (S + WALL_T) * 0.5, 0, y3 + vaultH, y3 + vaultH + 0.5);

  // Vaulted stone ceiling rib arches crisscrossing the 6.8 m tall hall (staggered in Y so intersections never Z-fight)
  for (const off of [-5.5, 0, 5.5]) {
    B.box('stone', cx + off, y3 + vaultH - 0.40, cz, 0.65, 0.76, S - 0.4, 0, { col: C_STONE_D });
    B.box('stone', cx, y3 + vaultH - 0.36, cz + off, S - 0.4, 0.70, 0.65, 0, { col: C_STONE_D });
  }

  // Outer perimeter walls of the 22 x 22 m Vault (leaving a grand 4.4 m-wide arched entrance on the approach side!)
  // North wall (z = az0)
  buildPartition(ax0, az0, ax0 + S, az0, y3, vaultH, false);
  // South wall (z = az0 + S)
  buildPartition(ax0, az0 + S, ax0 + S, az0 + S, y3, vaultH, false);
  // West wall (x = ax0): open if entryEastSide === false? Wait: entryEastSide = true means gallery is on the EAST (+X) of the vault!
  if (entryEastSide) {
    // Vault is on West side (c = 0..1), Approach Gallery is on East (c = 2)
    buildPartition(ax0, az0, ax0, az0 + S, y3, vaultH, false);
    // East wall split into 2 segments: north cell (az0..az0+11) has grand 4.4 m portal, south cell (az0+11..az0+22) solid
    buildPartition(ax0 + S, az0, ax0 + S, az0 + CELL, y3, vaultH, true, 4.4, 4.0);
    buildPartition(ax0 + S, az0 + CELL, ax0 + S, az0 + S, y3, vaultH, false);
  } else {
    // Vault is on East side (c = 3..4), Approach Gallery is on West (c = 2)
    buildPartition(ax0 + S, az0, ax0 + S, az0 + S, y3, vaultH, false);
    buildPartition(ax0, az0, ax0, az0 + CELL, y3, vaultH, true, 4.4, 4.0);
    buildPartition(ax0, az0 + CELL, ax0, az0 + S, y3, vaultH, false);
  }

  // 4 monumental colonnade stone pillars framing the arena
  const colShaftH = vaultH - 1.40;
  for (const [px, pz] of [[-5.6, -5.6], [5.6, -5.6], [-5.6, 5.6], [5.6, 5.6]]) {
    lbox(F, 'stone', px, y3 + 0.70 + colShaftH * 0.5, pz, 1.15, colShaftH, 1.15, { col: C_STONE_L, skip: 'tb' }, true);
    lbox(F, 'stone', px, y3 + 0.35, pz, 1.55, 0.70, 1.55, { col: C_STONE, skip: 'b' }, true);
    lbox(F, 'stone', px, y3 + vaultH - 0.35, pz, 1.55, 0.70, 1.55, { col: C_STONE, skip: 't' });
  }

  // 6 blazing crimson-gold braziers (3 register dramatic warm point lights)
  const brazPts = [
    [-7.6, -3.5, true], [7.6, -3.5, true],
    [-7.6, 3.5, false], [7.6, 3.5, false],
    [-3.2, 7.6, true], [3.2, 7.6, false],
  ];
  for (const [bx, bz, lit] of brazPts) {
    dungeonBrazier(cx + bx, y3, cz + bz, lit, 0xff5a28, 17, 1.4);
  }

  // Crimson carpet L-runner + grand center runner connecting the portal (z = -5.5) cleanly to the Royal Dais (z = 0)
  const daisDir = entryEastSide ? -1 : 1; // far X side
  const pDir = -daisDir;                  // portal X side
  lbox(F, 'cloth', pDir * 9.55, y3 + 0.03, -5.5, 2.9, 0.04, 2.8, { col: C_CRIMSON });
  lbox(F, 'cloth', pDir * 9.3, y3 + 0.03, -1.35, 2.4, 0.04, 5.5, { col: C_CRIMSON });
  lbox(F, 'cloth', pDir * 0.9, y3 + 0.03, 0, 14.4, 0.04, 2.8, { col: C_CRIMSON });
  lbox(F, 'cloth', daisDir * 7.11, y3 + 0.50, 0, 1.62, 0.04, 2.8, { col: C_CRIMSON });
  const daisX = daisDir * 8.2;
  lbox(F, 'stone', daisX, y3 + 0.24, 0, 3.8, 0.48, 9.6, { col: C_STONE_L }, true);
  addFloor(cx + daisX, cz, 1.95, 4.85, 0, y3 + 0.48, true);

  // Sovereign Sarcophagus / War-Altar & Reliquary Chest on the Royal Dais
  B.detail = true;
  lbox(F, 'stone', daisX + daisDir * 0.5, y3 + 0.98, 0, 1.55, 1.0, 3.2, { col: C_STONE }, true);
  lbox(F, 'white', daisX + daisDir * 0.5, y3 + 1.52, 0, 1.64, 0.12, 3.3, { col: C_GOLD });
  // Ornate Marshal's Reliquary Chest tucked on the dais
  const rcLx = daisX - daisDir * 0.35, rcLz = 3.2;
  lbox(F, 'darkwood', rcLx, y3 + 0.82, rcLz, 1.15, 0.68, 0.72, { col: [0.30, 0.14, 0.14, 0.28] }, true);
  lbox(F, 'white', rcLx, y3 + 1.18, rcLz, 1.2, 0.08, 0.76, { col: C_GOLD });
  addContainer(F, rcLx, y3 + 0.86, rcLz, 'chest', 'dungeon', { name: "Marshal's Reliquary", w: 7, h: 4 });
  pChest(F, daisX - daisDir * 0.35, -3.2, y3 + 0.48, 0, 'armory');

  // Tall tattered crimson-gold heraldic banners mounted flush around the Sovereign's Crypt
  const farWallX = cx + daisDir * (S * 0.5 - WALL_T * 0.5);
  const farRy = daisDir < 0 ? Math.PI / 2 : -Math.PI / 2;
  for (const bz of [-5.8, 0, 5.8]) {
    dungeonBanner(farWallX, y3 + vaultH - 1.0, cz + bz, farRy, C_CRIMSON, C_GOLD, 3.8, 1.45);
  }
  dungeonBanner(cx - 4.5, y3 + vaultH - 1.1, az0 + WALL_T * 0.5, 0, C_CRIMSON, C_GOLD, 3.4, 1.25);
  dungeonBanner(cx + 4.5, y3 + vaultH - 1.1, az0 + WALL_T * 0.5, 0, C_CRIMSON, C_GOLD, 3.4, 1.25);
  B.detail = false;

  // Progression Boss #3: The Lord Marshal!
  const cid = castleId || OWN?.id || '0';
  W.spawns.push({ x: cx + daisDir * 2.2, z: cz, y: y3, zone: 'castle_marshal', castleId: cid, bossId: 'mb:marshal:' + cid, next: 0, indoor: true, boss: true });
}

export function buildCastleDungeon(cx, cz, baseY, seed, castleId) {
  const r = rng(seed ^ 0x4b1d9c3f);

  // Exact grid bounding box: 5 x 4 cells of 11 m = 55 x 44 m, cleanly inside castle footprint (cx +/- 42, cz +/- 46)
  const gx0 = cx - (GX * CELL) * 0.5; // cx - 27.5
  const gx1 = gx0 + GX * CELL;        // cx + 27.5
  const gz0 = cz - 33.5;              // cell (3, 0) spans [cx + 5.5..16.5] x [cz - 33.5..-22.5] right under Keep!
  const gz1 = gz0 + GZ * CELL;        // cz + 10.5

  const cellCenter = (c, row) => [gx0 + (c + 0.5) * CELL, gz0 + (row + 0.5) * CELL];

  // Vertical floor elevations (strict ordering baseY > y1 > y2 > y3, staying dry above WATER = 0.0 when baseY >= 12.6!)
  const stepH = Math.min(H_LVL, Math.max(3.6, (baseY - (WATER + 1.8)) / 3));
  const y1 = baseY - stepH;
  const y2 = baseY - stepH * 2;
  const y3 = baseY - stepH * 3;
  const vaultH = clamp(Math.min(6.8, y1 - SLAB_T - 0.55 - y3), 4.6, 6.8);

  // 1. Register a single fine terrain hole over [gx0, gz0, gx1, gz1] (auto-owned by OWN!)
  addTerrainHole({
    bbox: [gx0 - 1, gz0 - 1, gx1 + 1, gz1 + 1],
    val: (px, pz) => Math.max(gx0 - px, px - gx1, gz0 - pz, pz - gz1),
    test: (px, pz) => px > gx0 && px < gx1 && pz > gz0 && pz < gz1,
    floor: () => y3 - 0.5,
  });

  // 2. Solid sunlit flagstone surface cap over the ENTIRE terrain hole + 4.5 m overlap margin (covering every 4 m terrain cell cleanly!)
  // Keep stairwell opening: x in [cx + 7.2, cx + 10.0], z in [cz - 30.8, cz - 24.0]
  const keepHole = [cx + 7.2, cx + 10.0, cz - 30.8, cz - 24.0];
  const CAP_PAD = 4.5;
  // Main flagstone deck at baseY + 0.015 (upper = false so surface spawns & Castle Warden groundH(x,z) stay on the courtyard!)
  addDeck(gx0 - CAP_PAD, gx1 + CAP_PAD, gz0 - CAP_PAD, gz1 + CAP_PAD, baseY + 0.015, false, keepHole, 'stone', C_CAP_TOP, C_CEIL);

  // Register underground indoor lighting/weather volume covering Levels 1-3 (stops at baseY + 0.15 so sunlit bailey stays outdoor!)
  W.indoor.push({
    x: (gx0 + gx1) * 0.5,
    z: (gz0 + gz1) * 0.5,
    hx: (gx1 - gx0) * 0.5 + 0.5,
    hz: (gz1 - gz0) * 0.5 + 0.5,
    c: 1, s: 0,
    y1: baseY + 0.15,
  });

  // 3. Choose procedural layout anchors for all 3 levels
  // Boss Vault occupies 2x2 cells on Level 3: either SW (c=0..1, r=2..3) or SE (c=3..4, r=2..3)
  const arenaEast = r() < 0.5;
  const isVaultCell = (c, row) => row >= 2 && (arenaEast ? c >= 3 : c <= 1);
  // Level 1 -> Level 2 stairwell in NW quadrant (c=0..1, r=0..1), guaranteed clear of Entry (3,0), King (4,0), and Vault!
  const st1c = r() < 0.5 ? 0 : 1;
  const st1r = r() < 0.5 ? 0 : 1;
  // Level 2 -> Level 3 stairwell on opposite south quadrant from the Vault
  const st2c = arenaEast ? (r() < 0.5 ? 0 : 1) : (r() < 0.5 ? 3 : 4);
  const st2r = r() < 0.5 ? 2 : 3;

  // Build procedural connected graphs for Level 1 and Level 2
  const g1 = buildLevelGraph(r, 3, 0, st1c, st1r, (c, row) => c === 4 && row === 0, 7 + Math.floor(r() * 2));
  const g2 = buildLevelGraph(r, st1c, st1r, st2c, st2r, isVaultCell, 7 + Math.floor(r() * 2));

  // Stairwell openings on Level 1 (to Level 2) and Level 2 (to Level 3)
  const [st1x, st1z] = cellCenter(st1c, st1r);
  const st1Hole = [st1x - 1.4, st1x + 1.4, st1z - 3.4, st1z + 3.4];
  const [st2x, st2z] = cellCenter(st2c, st2r);
  const st2Hole = [st2x - 1.4, st2x + 1.4, st2z - 3.4, st2z + 3.4];

  // Helper to assemble all floors, ceilings, walls & doors for a single grid level
  const buildGridLevel = (graph, yL, yAbove, upperFloor, extraCells, stairOutKey, stairOutHole, extraEdgeList = [], vaultMinY = null) => {
    const allCells = new Set(graph.active);
    for (const ek of extraCells) allCells.add(ek);
    const allEdges = new Set(graph.edges);
    for (const ed of extraEdgeList) allEdges.add(ed);
    const roomH = (yAbove - SLAB_T) - yL;

    for (const k of allCells) {
      const [c, row] = k.split(',').map(Number);
      const x0 = gx0 + c * CELL, x1 = x0 + CELL;
      const z0 = gz0 + row * CELL, z1 = z0 + CELL;
      // Floor deck (skipping outgoing stairwell opening if this cell holds the stairs down!)
      const hole = k === stairOutKey ? stairOutHole : null;
      addDeck(x0, x1, z0, z1, yL, upperFloor, hole, 'stone', C_FLOOR, C_CEIL);

      // Build N & W walls for every cell, plus S & E walls if outside neighbor is empty
      const checkWall = (nc, nr, ax, az, bx, bz, isPrimary) => {
        const nk = graph.key(nc, nr);
        const hasNb = allCells.has(nk);
        if (hasNb && !isPrimary) return; // avoid duplicating shared interior walls
        const ek = graph.edgeKey(c, row, nc, nr);
        const open = hasNb && allEdges.has(ek);
        // If neighboring cell is the 6.8 m tall Marshal's Vault, only emit the portion ABOVE the Vault wall so the two walls never overlap
        if (vaultMinY !== null && isVaultCell(nc, nr)) {
          const topY = yL + roomH;
          if (topY > vaultMinY + 0.05) buildPartition(ax, az, bx, bz, vaultMinY, topY - vaultMinY, false);
          return;
        }
        buildPartition(ax, az, bx, bz, yL, roomH, open);
      };
      checkWall(c, row - 1, x0, z0, x1, z0, true);   // North
      checkWall(c - 1, row, x0, z0, x0, z1, true);   // West
      checkWall(c, row + 1, x0, z1, x1, z1, false);  // South (boundary only)
      checkWall(c + 1, row, x1, z0, x1, z1, false);  // East (boundary only)
    }
    return roomH;
  };

  // ==================== LEVEL 1 (y1 = baseY - 4.4) ====================
  const kingKey = '4,0';
  const entryKey = '3,0';
  const st1Key = `${st1c},${st1r}`;
  const h1 = buildGridLevel(g1, y1, baseY, true, [kingKey], st1Key, st1Hole, ['3,0-4,0']);

  // Keep -> Level 1 descending crypt staircase (20 steps from baseY + 0.3 down to y1, flush with keepHole!)
  buildStaircase(cx + 8.6, cz - 24.0, cz - 30.7, baseY + 0.3, y1, 2.68, 20, false);

  // Entry Antechamber (3, 0) dressing + flickering welcome braziers & banners flanking King's Door
  const [entX, entZ] = cellCenter(3, 0);
  dungeonBrazier(entX + 3.1, y1, entZ - 3.3, true, 0xff9a40, 14, 1.25);
  dungeonBrazier(entX + 3.1, y1, entZ + 3.3, false, 0xff9a40);
  dungeonBanner(entX + INNER, y1 + h1 - 0.55, entZ - 3.15, -Math.PI / 2, C_CRIMSON, C_GOLD, 2.2, 0.85);
  dungeonBanner(entX + INNER, y1 + h1 - 0.55, entZ + 3.15, -Math.PI / 2, C_CRIMSON, C_GOLD, 2.2, 0.85);

  // The Locked Royal Door sealing The King's Chamber (4, 0) right off Entry Antechamber (3, 0)!
  const doorX = gx0 + 4 * CELL; // cx + 16.5 (exact shared wall between c=3 and c=4)
  const doorZ = entZ;           // cz - 28.0
  const doorId = castleId + ':kings_door';
  const doorMesh = buildRoyalDoorMesh(doorX, y1, doorZ);
  const doorCol = addCol(doorX, doorZ, 0.25, 1.65, 0, y1, y1 + 3.6, 'door');
  const alreadyOpen = !!(G.unlockedDoors && G.unlockedDoors.has(doorId));
  if (alreadyOpen) {
    doorMesh.visible = false;
    doorCol.on = false;
  } else {
    W.inter.push({
      x: doorX - 0.85,
      y: y1 + 1.2,
      z: doorZ,
      r: 2.4,
      kind: 'locked_door',
      doorId,
      key: 'kingkey',
      name: "King's Chamber",
      unlocked: false,
      open: () => { doorMesh.visible = false; doorCol.on = false; },
    });
  }

  // Build The King's Chamber (4, 0)
  const [kingX, kingZ] = cellCenter(4, 0);
  buildKingsChamber(kingX, kingZ, y1, h1, r);

  // Helper: compute exact open-doorway mask { n, s, w, e } for any cell so wall decor never spans an open doorway
  const roomExits = (c, row, activeSet, edgeSet, ekFn, extraOpenFn = null) => {
    const isOpen = (nc, nr) => (extraOpenFn && extraOpenFn(nc, nr))
      || (activeSet.has(`${nc},${nr}`) && edgeSet.has(ekFn(c, row, nc, nr)));
    return {
      n: isOpen(c, row - 1),
      s: isOpen(c, row + 1),
      w: isOpen(c - 1, row),
      e: isOpen(c + 1, row),
    };
  };

  // Decorate Level 1 procedural rooms & spawn dungeon guards
  const l1Themes = ['armory', 'gaol', 'warroom', 'crypt', 'alchemist'];
  let l1Idx = 0;
  for (const k of g1.active) {
    if (k === entryKey || k === st1Key) continue;
    const [c, row] = k.split(',').map(Number);
    const [rx, rz] = cellCenter(c, row);
    const theme = l1Themes[l1Idx % l1Themes.length];
    const lit = (l1Idx % 2 === 0);
    const exits = roomExits(c, row, g1.active, g1.edges, g1.edgeKey);
    decorateRoom(theme, rx, rz, y1, h1, r, lit, exits);
    W.spawns.push({ x: rx + (r() - 0.5) * 2.4, z: rz + (r() - 0.5) * 2.4, y: y1, zone: 'dungeon_guard', next: 0, indoor: true });
    l1Idx++;
  }
  // Level 1 -> Level 2 stairwell room dressing & 18-step stone stairs (flush with st1Hole)
  buildStaircase(st1x, st1z + 3.4, st1z - 3.3, y1, y2, 2.68, 18, true);
  wallSconce(st1x - INNER, y1 + 2.4, st1z + 3.6, Math.PI / 2, true);

  // ==================== LEVEL 2 (y2 = baseY - 8.8) ====================
  const st2Key = `${st2c},${st2r}`;
  const h2 = buildGridLevel(g2, y2, y1, true, [], st2Key, st2Hole, [], y3 + vaultH);
  // Ensure Level 2 ceiling under unused Level 1 cells is solid stone so nothing looks open from below!
  for (const k of g2.active) {
    if (g1.active.has(k) || k === kingKey) continue;
    const [c, row] = k.split(',').map(Number);
    const x0 = gx0 + c * CELL, z0 = gz0 + row * CELL;
    B.box('mossstone', x0 + CELL * 0.5, y1 - SLAB_T * 0.5, z0 + CELL * 0.5, CELL, SLAB_T, CELL, 0, { col: C_CEIL, uvs: 3 });
    addCol(x0 + CELL * 0.5, z0 + CELL * 0.5, CELL * 0.5, CELL * 0.5, 0, y1 - SLAB_T, y1);
  }

  // Decorate Level 2 procedural rooms & spawn dungeon guards
  const l2Themes = ['crypt', 'alchemist', 'cistern', 'gaol', 'armory', 'warroom'];
  let l2Idx = 0;
  for (const k of g2.active) {
    if (k === st1Key || k === st2Key) continue;
    const [c, row] = k.split(',').map(Number);
    const [rx, rz] = cellCenter(c, row);
    const theme = l2Themes[l2Idx % l2Themes.length];
    const lit = (l2Idx % 2 === 0);
    const exits = roomExits(c, row, g2.active, g2.edges, g2.edgeKey);
    decorateRoom(theme, rx, rz, y2, h2, r, lit, exits);
    W.spawns.push({ x: rx + (r() - 0.5) * 2.4, z: rz + (r() - 0.5) * 2.4, y: y2, zone: 'dungeon_guard', next: 0, indoor: true });
    if (l2Idx % 3 === 1) {
      W.spawns.push({ x: rx + (r() - 0.5) * 3.0, z: rz + (r() - 0.5) * 3.0, y: y2, zone: 'dungeon_guard', next: 0, indoor: true });
    }
    l2Idx++;
  }
  // Level 2 entry landing sconce & Level 2 -> Level 3 descending grand staircase (flush with st2Hole)
  wallSconce(st1x + INNER, y2 + 2.4, st1z - 3.6, -Math.PI / 2, true);
  buildStaircase(st2x, st2z + 3.4, st2z - 3.3, y2, y3, 2.68, 18, true);
  dungeonBrazier(st2x - 3.2, y2, st2z + 3.2, true, 0xff7a30, 14, 1.2);

  // ==================== LEVEL 3 (y3 = baseY - 13.2) ====================
  // Build Approach Gallery + 2 Flank Chambers leading into the 22 x 22 m Sovereign's Crypt / Marshal's Vault!
  const l3Cells = new Set();
  const l3Edges = new Set();
  const ek3 = (c1, r1, c2, r2) => (c1 < c2 || (c1 === c2 && r1 < r2)) ? `${c1},${r1}-${c2},${r2}` : `${c2},${r2}-${c1},${r1}`;

  // Stairwell landing cell (st2c, st2r) -> connect smoothly across to Approach Gallery (2, 2)
  const addL3 = (c, row) => l3Cells.add(`${c},${row}`);
  const linkL3 = (c1, r1, c2, r2) => { addL3(c1, r1); addL3(c2, r2); l3Edges.add(ek3(c1, r1, c2, r2)); };

  // Connect landing cell horizontally toward c = 2, then into Approach Gallery (2, 2)
  let cc = st2c, cr = st2r;
  while (cc !== 2) {
    const nc = cc + Math.sign(2 - cc);
    linkL3(cc, cr, nc, cr);
    cc = nc;
  }
  if (cr === 3) linkL3(2, 3, 2, 2);
  // 2 Flank Chambers off the Approach Gallery:
  // Flank 1: (2, 1) — Royal Guard Armory Antechamber (north of Approach Gallery)
  linkL3(2, 2, 2, 1);
  // Flank 2: opposite row beside landing (st2c, st2r === 2 ? 3 : 2) — Crypt / Alchemist Preparation Room
  const flank2r = st2r === 2 ? 3 : 2;
  linkL3(st2c, st2r, st2c, flank2r);

  // Build Level 3 approach & flank chambers (leaving the portal wall into the Vault open!)
  const h3 = (y2 - SLAB_T) - y3;
  for (const k of l3Cells) {
    const [c, row] = k.split(',').map(Number);
    const x0 = gx0 + c * CELL, x1 = x0 + CELL;
    const z0 = gz0 + row * CELL, z1 = z0 + CELL;
    // Floor at y3 (upper = false)
    addDeck(x0, x1, z0, z1, y3, false, null, 'stone', C_FLOOR, C_CEIL);
    // Solid ceiling slab for any Level 3 room that doesn't have a Level 2 room above it
    if (!g2.active.has(k)) {
      B.box('mossstone', (x0 + x1) * 0.5, y2 - SLAB_T * 0.5, (z0 + z1) * 0.5, CELL, SLAB_T, CELL, 0, { col: C_CEIL, uvs: 3 });
      addCol((x0 + x1) * 0.5, (z0 + z1) * 0.5, CELL * 0.5, CELL * 0.5, 0, y2 - SLAB_T, y2);
    }
    const buildL3Wall = (nc, nr, ax, az, bx, bz, isPrimary) => {
      // Skip the shared wall between Approach Gallery (2, 2) and the Vault (buildMarshalsVault builds that monumental 4.4 m portal!)
      if (isVaultCell(nc, nr)) return;
      const nk = `${nc},${nr}`;
      const hasNb = l3Cells.has(nk);
      if (hasNb && !isPrimary) return;
      const open = hasNb && l3Edges.has(ek3(c, row, nc, nr));
      buildPartition(ax, az, bx, bz, y3, h3, open);
    };
    buildL3Wall(c, row - 1, x0, z0, x1, z0, true);
    buildL3Wall(c - 1, row, x0, z0, x0, z1, true);
    buildL3Wall(c, row + 1, x0, z1, x1, z1, false);
    buildL3Wall(c + 1, row, x1, z0, x1, z1, false);
  }

  // Decorate Level 3 Approach Gallery & 2 Flank Chambers
  const [galX, galZ] = cellCenter(2, 2);
  dungeonBrazier(galX - 2.8, y3, galZ - 2.8, true, 0xff6e28, 15, 1.3);
  dungeonBrazier(galX + 2.8, y3, galZ + 2.8, false, 0xff6e28);
  const portalDir = arenaEast ? 1 : -1;
  B.box('cloth', galX, y3 + 0.03, galZ, 10.2, 0.04, 2.8, 0, { col: C_CRIMSON });
  dungeonBanner(galX + portalDir * INNER, y3 + h3 - 0.45, galZ - 3.45, portalDir > 0 ? -Math.PI / 2 : Math.PI / 2, C_CRIMSON, C_GOLD, 2.4, 0.95);
  dungeonBanner(galX + portalDir * INNER, y3 + h3 - 0.45, galZ + 3.45, portalDir > 0 ? -Math.PI / 2 : Math.PI / 2, C_CRIMSON, C_GOLD, 2.4, 0.95);

  // Flank 1: Armory / Pre-Boss Supply Room (2, 1)
  const [f1x, f1z] = cellCenter(2, 1);
  decorateRoom('armory', f1x, f1z, y3, h3, r, true, roomExits(2, 1, l3Cells, l3Edges, ek3, isVaultCell));
  W.spawns.push({ x: f1x, z: f1z, y: y3, zone: 'dungeon_guard', next: 0, indoor: true });

  // Flank 2: Crypt / Alchemist Sanctuary (st2c, flank2r)
  const [f2x, f2z] = cellCenter(st2c, flank2r);
  decorateRoom(r() < 0.5 ? 'crypt' : 'alchemist', f2x, f2z, y3, h3, r, true, roomExits(st2c, flank2r, l3Cells, l3Edges, ek3, isVaultCell));
  W.spawns.push({ x: f2x, z: f2z, y: y3, zone: 'dungeon_guard', next: 0, indoor: true });

  // Landing room sconce on Level 3
  wallSconce(st2x - INNER, y3 + 2.4, st2z - 3.6, Math.PI / 2, true);

  // Build The Sovereign's Crypt / Marshal's Vault (22 x 22 m, 6.8 m vaulted Boss #3 arena!)
  const vaultX0 = gx0 + (arenaEast ? 3 : 0) * CELL;
  const vaultZ0 = gz0 + 2 * CELL;
  buildMarshalsVault(vaultX0, vaultZ0, y3, vaultH, !arenaEast, r, castleId);

  // Souls-style Deep Counterweight Lift Shortcut: Level 1 Entry Antechamber (3,0) <-> Level 3 Approach Gallery (2,2) outside Marshal's Vault
  addShortcutPair({
    id: castleId + ':lift_shortcut',
    style: 'lift',
    name: 'Undercroft Lift',
    lockedLabel: 'Undercroft Lift (locked from Level 3)',
    unlockLabel: 'Pull winch — unlock Lift Shortcut to Level 1',
    toBotLabel: "Ride Lift to Marshal's Vault (Level 3)",
    toTopLabel: 'Ride Lift to Dungeon Entrance (Level 1)',
    top: {
      x: entX + 1.8, y: y1, z: entZ - 4.45, ry: 0,
      landX: entX + 1.8, landY: y1, landZ: entZ - 2.65, landYaw: 0,
      destName: 'Dungeon Entrance (Level 1)',
    },
    bot: {
      x: galX - 3.3, y: y3, z: galZ + 4.35, ry: Math.PI,
      landX: galX - 3.3, landY: y3, landZ: galZ + 2.55, landYaw: Math.PI,
      destName: "Marshal's Vault Approach (Level 3)",
    },
  });

  // Seal outer perimeter bedrock curtain around [gx0..gx1] x [gz0..gz1] so no stray camera angle ever sees void
  const fullH = baseY - (y3 - 0.5);
  const midY = (baseY + (y3 - 0.5)) * 0.5;
  B.box('rock', (gx0 + gx1) * 0.5, midY, gz0 - 0.35, (gx1 - gx0) + 1.2, fullH, 0.5, 0, { col: C_CEIL });
  B.box('rock', (gx0 + gx1) * 0.5, midY, gz1 + 0.35, (gx1 - gx0) + 1.2, fullH, 0.5, 0, { col: C_CEIL });
  B.box('rock', gx0 - 0.35, midY, (gz0 + gz1) * 0.5, 0.5, fullH, (gz1 - gz0) + 0.2, 0, { col: C_CEIL });
  B.box('rock', gx1 + 0.35, midY, (gz0 + gz1) * 0.5, 0.5, fullH, (gz1 - gz0) + 0.2, 0, { col: C_CEIL });

  return { y1, y2, y3, vaultX0, vaultZ0, doorId, keepHole };
}
