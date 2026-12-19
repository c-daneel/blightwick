// Mining, Smelting & Anvil Weapon Forging:
// 1. Six subtle-but-visible embedded ore vein styles (A-F) placed flush on curved cave & mineshaft walls.
// 2. Mine veins with Miner's Pickaxe (or Foreman's Greatpick) via swing OR interact -> 2-3 Raw Iron Ore.
// 3. Smelt 2 Raw Iron Ore -> 1 Iron Bar at any town/village/castle blacksmith furnace.
// 4. Forge 2 Iron Bars + Blacksmith's Hammer at any anvil -> random weapon from the 39-weapon table with random durability.
import { THREE, G, clamp, lerp, msg, rng, emitNoise } from './core.js';
import { Builder, psx } from './gfx.js';
import { W, groundH, ownScene } from './world.js';
import { ITEMS, mkItem } from './items.js';
import { P, startUse, CAM, WEAPON_WEAR, bonuses } from './player.js';
import { sfx } from './audio.js';

const VEIN_STYLES = ['A', 'B', 'C', 'D', 'E', 'F'];
const PICKAXES = new Set(['pickaxe', 'foremanpick']);

// Exact 39-weapon forging probability table (weights sum to 100.0):
// Tier 1 Weaker/Utility: 15.0% | Tier 2 Blacksmith Core: 54.0% | Tier 3 Armory: 23.0% | Tier 4 Rare/Masterwork: 8.0%
export const FORGE_TABLE = [
  // Tier 1 — Weaker / Basic Utility (15.0%)
  { t: 'dagger', w: 3.0, tier: 1 },
  { t: 'knife', w: 2.5, tier: 1 },
  { t: 'cleaver', w: 3.0, tier: 1 },
  { t: 'pitchfork', w: 2.0, tier: 1 },
  { t: 'hatchet', w: 2.5, tier: 1 },
  { t: 'shovel', w: 2.0, tier: 1 },
  // Tier 2 — Core Blacksmith & Watchman (54.0%)
  { t: 'sword', w: 7.0, tier: 2 },
  { t: 'mace', w: 6.5, tier: 2 },
  { t: 'messer', w: 6.0, tier: 2 },
  { t: 'falchion', w: 6.0, tier: 2 },
  { t: 'spear', w: 5.5, tier: 2 },
  { t: 'woodaxe', w: 5.5, tier: 2 },
  { t: 'morningstar', w: 5.5, tier: 2 },
  { t: 'warpick', w: 4.5, tier: 2 },
  { t: 'boarspear', w: 4.5, tier: 2 },
  { t: 'pickaxe', w: 3.0, tier: 2 },
  // Tier 3 — Stronger Armory & Knightly Arms (23.0%)
  { t: 'hammer', w: 3.5, tier: 3 },
  { t: 'longsword', w: 3.5, tier: 3 },
  { t: 'estoc', w: 3.0, tier: 3 },
  { t: 'flail', w: 3.0, tier: 3 },
  { t: 'warscythe', w: 2.5, tier: 3 },
  { t: 'glaive', w: 2.5, tier: 3 },
  { t: 'poleaxe', w: 2.0, tier: 3 },
  { t: 'halberd', w: 1.5, tier: 3 },
  { t: 'daneaxe', w: 1.0, tier: 3 },
  { t: 'zweihander', w: 0.5, tier: 3 },
  // Tier 4 — Rare Dungeon, Spider Forest & Mineshaft Masterworks (8.0%)
  // Dungeon (5.5%)
  { t: 'knightblade', w: 1.2, tier: 4 },
  { t: 'bastardsword', w: 1.0, tier: 4 },
  { t: 'greatflail', w: 0.8, tier: 4 },
  { t: 'beccorbin', w: 0.7, tier: 4 },
  { t: 'steelhalberd', w: 0.6, tier: 4 },
  { t: 'beardedaxe', w: 0.5, tier: 4 },
  { t: 'greathammer', w: 0.4, tier: 4 },
  { t: 'executioner', w: 0.3, tier: 4 },
  // Spider Forest / Silk Wood (1.3%)
  { t: 'weaverglaive', w: 0.7, tier: 4 },
  { t: 'chitinmaul', w: 0.6, tier: 4 },
  // Mountain Mineshafts / Deep Caverns (1.2%)
  { t: 'gloomflail', w: 0.5, tier: 4 },
  { t: 'deepshalepike', w: 0.4, tier: 4 },
  { t: 'blackveinaxe', w: 0.3, tier: 4 },
];
const FORGE_TOTAL_W = FORGE_TABLE.reduce((s, e) => s + e.w, 0);

// ---------------- Cached Cave Ore Materials ----------------
let ORE_MATS = null;
function makeSatinOreMat(specStrength, shininess) {
  const m = psx(null, { atlas: true, norm: 0.75, defines: { CAVE: '' } });
  m.uniforms.uOreSpec = { value: specStrength };
  m.uniforms.uOreShine = { value: shininess };
  const baseCompile = m.onBeforeCompile;
  m.onBeforeCompile = function (sh, r) {
    baseCompile.call(this, sh, r);
    sh.fragmentShader = 'uniform float uOreSpec;\nuniform float uOreShine;\n' + sh.fragmentShader.replace(
      'if (glowV > 0.5) { reflectedLight.directDiffuse = vec3(0.0); reflectedLight.indirectDiffuse = vec3(0.0); }',
      `if (glowV > 0.5) { reflectedLight.directDiffuse = vec3(0.0); reflectedLight.indirectDiffuse = vec3(0.0); }
      #if ( NUM_POINT_LIGHTS > 0 )
        IncidentLight oreLight;
        for ( int li = 0; li < NUM_POINT_LIGHTS; li++ ) {
          getPointLightInfo( pointLights[ li ], geometryPosition, oreLight );
          if ( oreLight.visible ) {
            vec3 oreH = normalize( oreLight.direction + geometryViewDir );
            float oreNdl = max( dot( geometryNormal, oreLight.direction ), 0.0 );
            float oreSp = pow( max( dot( geometryNormal, oreH ), 0.0 ), uOreShine ) * oreNdl;
            reflectedLight.directDiffuse += oreLight.color * oreSp * uOreSpec * ( 0.45 + 0.55 * diffuseColor.rgb );
          }
        }
      #endif`
    );
  };
  m.customProgramCacheKey = () => `psx_cave_ore_${Math.round(specStrength * 100)}_${Math.round(shininess)}`;
  return m;
}
function oreMats() {
  if (ORE_MATS) return ORE_MATS;
  ORE_MATS = {
    rock: psx(null, { atlas: true, norm: 0.8, defines: { CAVE: '' } }),
    satin: makeSatinOreMat(0.38, 14.0),
    warm: makeSatinOreMat(0.55, 20.0),
  };
  return ORE_MATS;
}

// ---------------- Organic Ore Geometry Helpers ----------------
function makeOrganicChunkGeo(seed, sx, sy, sz) {
  const r = rng(seed);
  const g = new THREE.IcosahedronGeometry(0.5, 1);
  const pos = g.attributes.position;
  const map = new Map();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
    let f = map.get(k);
    if (f === undefined) { f = 0.78 + r() * 0.40; map.set(k, f); }
    const zf = z > 0 ? 0.85 : 1.0;
    pos.setXYZ(i, x * sx * f, y * sy * f, z * sz * f * zf);
  }
  g.computeVertexNormals();
  return g;
}

// Compute outward rock surface normal (pointing into open tunnel air) from SDF gradient
function sdfNormal(site, x, y, z, out) {
  const e = 0.14;
  const gx = site.sdf(x + e, y, z) - site.sdf(x - e, y, z);
  const gy = site.sdf(x, y + e, z) - site.sdf(x, y - e, z);
  const gz = site.sdf(x, y, z + e) - site.sdf(x, y, z - e);
  out.set(-gx, -gy, -gz);
  if (out.lengthSq() < 1e-8) out.set(0, 0, 1);
  else out.normalize();
  return out;
}

// Build a single wall-conformed ore vein (both intact & depleted meshes) for any of the 6 styles A-F
const _T = new THREE.Vector3(), _B = new THREE.Vector3(), _N = new THREE.Vector3(), _UP = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3(), _matFrame = new THREE.Matrix4(), _matLocal = new THREE.Matrix4(), _matFinal = new THREE.Matrix4();
const _qL = new THREE.Quaternion(), _eL = new THREE.Euler(), _vOne = new THREE.Vector3(1, 1, 1);

function buildSingleVeinMeshes(site, cx, cy, cz, normal, styleKey, seed) {
  const r = rng(seed * 97 + 13);
  const mats = oreMats();

  // Local tangent basis (T = horizontal along wall, B = up along wall, N = outward into tunnel air)
  _N.copy(normal).normalize();
  _T.crossVectors(_UP, _N);
  if (_T.lengthSq() < 1e-4) _T.set(1, 0, 0);
  else _T.normalize();
  _B.crossVectors(_N, _T).normalize();
  _matFrame.makeBasis(_T, _B, _N);

  const bHost = new Builder(4000);
  const bOre = new Builder(4000);
  const bDep = new Builder(2500);
  let hasHost = false;

  // Project local (lx, ly, zOff) cleanly onto the real curved 3D SDF surface
  const placeChunk = (b, tile, lx, ly, zOff, sx, sy, sz, rx, ry, rz, col, cSeed) => {
    _p.set(cx, cy, cz).addScaledVector(_T, lx).addScaledVector(_B, ly);
    const sd = clamp(site.sdf(_p.x, _p.y, _p.z), -0.32, 0.32);
    _p.addScaledVector(_N, sd + zOff);
    const g = makeOrganicChunkGeo(cSeed, sx, sy, sz);
    _eL.set(rx, ry, rz); _qL.setFromEuler(_eL);
    _matLocal.compose(new THREE.Vector3(0, 0, 0), _qL, _vOne);
    _matFinal.copy(_matFrame).multiply(_matLocal);
    _matFinal.setPosition(_p);
    b.geo(tile, g, _matFinal, col);
    g.dispose();
  };

  // Depleted (mined) chipped rock scar + 2 tiny spent metallic specks
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 6.28 + r() * 0.4, rad = 0.06 + r() * 0.22;
    placeChunk(bDep, 'rock', Math.cos(a) * rad, Math.sin(a) * rad * 0.85, -0.012, 0.22 + r() * 0.12, 0.16 + r() * 0.10, 0.065, r() * 2, r() * 2, r() * 2, [0.34, 0.33, 0.35, 0.05], seed + 700 + i);
  }
  for (let i = 0; i < 2; i++) {
    placeChunk(bDep, 'metal', (r() - 0.5) * 0.28, (r() - 0.5) * 0.24, 0.004, 0.075, 0.06, 0.045, r() * 3, r() * 3, r() * 3, [0.46, 0.48, 0.52, 0.05], seed + 760 + i);
  }

  // Build chosen intact variant (A-F matching approved _ore_vein_preview.html)
  if (styleKey === 'A') {
    hasHost = true;
    const pts = [[-0.46, -0.30], [-0.28, -0.17], [-0.09, -0.04], [0.09, 0.08], [0.27, 0.20], [0.45, 0.32], [-0.14, 0.12], [0.16, -0.10]];
    for (let i = 0; i < 6; i++) {
      const [px, py] = pts[i];
      placeChunk(bHost, 'rock', px + (r() - 0.5) * 0.10, py + (r() - 0.5) * 0.08, -0.015, 0.28, 0.19, 0.07, 0, 0, 0.58, [0.38, 0.36, 0.36, 0.05], seed + 10 + i);
    }
    pts.forEach(([px, py], i) => {
      const main = i < 6, v = 0.66 + r() * 0.18;
      placeChunk(bOre, 'metal', px, py, 0.010, main ? (0.24 + r() * 0.10) : 0.13, main ? (0.12 + r() * 0.05) : 0.09, main ? 0.085 : 0.065, (r() - 0.5) * 0.35, (r() - 0.5) * 0.35, 0.58 + (r() - 0.5) * 0.2, [v * 0.92, v * 0.96, v * 1.05, 0.05], seed + 100 + i);
    });
  } else if (styleKey === 'B') {
    hasHost = true;
    const nods = [[-0.24, 0.12], [-0.02, 0.05], [0.22, -0.06], [-0.10, -0.18], [0.14, 0.20], [-0.28, -0.08], [0.06, -0.05], [0.28, 0.10]];
    // Conformed earthy rust-ochre host patches hugging the curved rock
    for (let i = 0; i < 6; i++) {
      const [px, py] = nods[i];
      placeChunk(bHost, 'rock', px + (r() - 0.5) * 0.14, py + (r() - 0.5) * 0.12, -0.008, 0.30 + r() * 0.12, 0.22 + r() * 0.10, 0.065, r(), r(), r(), [0.66 + r() * 0.12, 0.36 + r() * 0.08, 0.20 + r() * 0.05, 0.05], seed + 20 + i);
    }
    nods.forEach(([px, py], i) => {
      const v = 0.58 + r() * 0.16;
      placeChunk(bOre, 'metal', px, py, 0.014, 0.19 + r() * 0.09, 0.15 + r() * 0.07, 0.095, r() * 2, r() * 2, r() * 2, [v * 1.12, v * 0.84, v * 0.78, 0.05], seed + 120 + i);
    });
  } else if (styleKey === 'C') {
    hasHost = true;
    const qPts = [[-0.50, 0.26], [-0.32, 0.16], [-0.14, 0.07], [0.04, -0.03], [0.22, -0.13], [0.40, -0.23], [0.54, -0.30], [0.04, 0.18], [-0.16, -0.15]];
    qPts.forEach(([px, py], i) => {
      const branch = i >= 7, qv = 0.84 + r() * 0.10;
      placeChunk(bHost, 'rock', px, py, 0.006, branch ? 0.18 : (0.26 + r() * 0.08), branch ? 0.09 : (0.11 + r() * 0.04), 0.07, (r() - 0.5) * 0.25, (r() - 0.5) * 0.25, -0.48 + (r() - 0.5) * 0.22, [qv, qv * 0.98, qv * 0.92, 0.05], seed + 30 + i);
    });
    const oPts = [[-0.36, 0.18], [-0.12, 0.06], [0.10, -0.05], [0.32, -0.17], [-0.02, 0.12]];
    oPts.forEach(([px, py], i) => {
      const v = 0.52 + r() * 0.14;
      placeChunk(bOre, 'metal', px, py, 0.018, 0.16 + r() * 0.07, 0.13 + r() * 0.06, 0.09, r() * 2, r() * 2, r() * 2, [v * 0.90, v * 0.94, v * 1.04, 0.05], seed + 140 + i);
    });
  } else if (styleKey === 'D') {
    // D · Natural Rock Fissure — ultra-low-profile ragged mineral splinters pressed nearly flush along a branching wall crack
    hasHost = true;
    const drawBranch = (x0, y0, x1, y1, steps, wScale, bSeed) => {
      const rr = rng(bSeed);
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const jx = (i === 0 || i === steps) ? 0 : (rr() - 0.5) * 0.055;
        const jy = (i === 0 || i === steps) ? 0 : (rr() - 0.5) * 0.055;
        const px = lerp(x0, x1, u) + jx, py = lerp(y0, y1, u) + jy;
        const ang = Math.atan2(y1 - y0, x1 - x0) + (rr() - 0.5) * 0.35;
        const endTaper = 0.55 + 0.45 * Math.sin(u * Math.PI);
        // Subtle dark rock-crack bruising flush behind the mineral vein
        placeChunk(bHost, 'rock', px, py, -0.012, 0.16 * wScale * endTaper, 0.075 * wScale * endTaper, 0.036, 0, 0, ang, [0.28, 0.27, 0.29, 0.05], bSeed + i * 7);
        // Flush splintered raw gunmetal-silver iron sliver hugging the rock face
        const v = 0.54 + rr() * 0.16;
        placeChunk(bOre, 'metal', px, py, 0.004, 0.145 * wScale * endTaper, 0.052 * wScale * endTaper, 0.032, (rr() - 0.5) * 0.2, (rr() - 0.5) * 0.2, ang, [v * 0.90, v * 0.95, v * 1.06, 0.05], bSeed + 100 + i * 11);
      }
    };
    drawBranch(-0.54, -0.26, 0.50, 0.28, 7, 1.0, seed + 310);
    drawBranch(-0.18, -0.07, 0.06, -0.34, 4, 0.78, seed + 350);
    drawBranch(0.20, 0.11, 0.44, 0.00, 3, 0.70, seed + 390);
    const nibs = [[-0.24, -0.10], [0.02, 0.02], [0.28, 0.15]];
    nibs.forEach(([px, py], i) => {
      const v = 0.62 + r() * 0.14;
      placeChunk(bOre, 'metal', px, py, 0.008, 0.11 + r() * 0.035, 0.075 + r() * 0.03, 0.052, r() * 2, r() * 2, 0.52, [v * 0.92, v * 0.96, v * 1.04, 0.05], seed + 150 + i);
    });
  } else if (styleKey === 'E') {
    const pocket = [[-0.24, 0.10], [0.00, 0.04], [0.22, -0.06], [-0.10, -0.14], [0.12, 0.18], [-0.26, -0.08]];
    pocket.forEach(([px, py], i) => {
      const v = 0.62 + r() * 0.14;
      placeChunk(bOre, 'metal', px, py, 0.008, 0.22 + r() * 0.08, 0.16 + r() * 0.07, 0.075, r() * 2, r() * 2, r() * 2, [v * 0.92, v * 0.94, v * 1.0, 0.05], seed + 160 + i);
    });
    const flecks = [[-0.20, 0.12], [0.04, 0.07], [0.20, -0.04], [-0.09, -0.13], [0.13, 0.18], [-0.24, -0.05], [0.01, -0.14], [0.26, 0.08], [-0.06, 0.01]];
    flecks.forEach(([px, py], i) => {
      const b = 0.84 + r() * 0.12;
      placeChunk(bOre, 'metal', px, py, 0.034, 0.095 + r() * 0.035, 0.075 + r() * 0.03, 0.062, r() * 3, r() * 3, r() * 3, [b, b * 0.78, b * 0.36, 0.05], seed + 260 + i);
    });
  } else {
    // F · Layered Iron Strata
    for (let i = 0; i < 6; i++) {
      const row = (i - 2.5) * 0.11;
      const lx = row * 1.1 + (r() - 0.5) * 0.16, ly = row * 0.72 + (r() - 0.5) * 0.08;
      const v = 0.58 + (i % 3) * 0.08 + r() * 0.06;
      placeChunk(bOre, 'metal', lx, ly, 0.014 + (i % 2) * 0.008, 0.34 + r() * 0.12, 0.11 + r() * 0.04, 0.085, 0.12, (r() - 0.5) * 0.25, 0.18 + (r() - 0.5) * 0.12, [v * 0.84, v * 0.95, v * 1.14, 0.05], seed + 180 + i);
    }
  }

  const intact = new THREE.Group();
  const geos = [];
  if (hasHost) {
    const gh = bHost.one(); geos.push(gh);
    const mh = new THREE.Mesh(gh, mats.rock); mh.userData.noCast = true; mh.userData.noReceive = true;
    intact.add(mh);
  }
  const go = bOre.one(); geos.push(go);
  const mo = new THREE.Mesh(go, styleKey === 'E' ? mats.warm : mats.satin); mo.userData.noCast = true; mo.userData.noReceive = true;
  intact.add(mo);

  const gd = bDep.one(); geos.push(gd);
  const mined = new THREE.Mesh(gd, mats.rock); mined.userData.noCast = true; mined.userData.noReceive = true;
  return { intact, mined, geos };
}

// ---------------- Placement on Cave & Mineshaft Walls ----------------
function probeWall(site, ox, oy, oz, dx, dz, maxD) {
  if (site.sdf(ox, oy, oz) > -0.35) return null;
  let prevD = 0, hitD = -1;
  for (let d = 0.2; d <= maxD; d += 0.14) {
    const sd = site.sdf(ox + dx * d, oy, oz + dz * d);
    if (sd >= 0.0) { hitD = d; break; }
    prevD = d;
  }
  if (hitD < 0) return null;
  // Refine exact sdf=0 crossing by bisection
  let lo = prevD, hi = hitD;
  for (let k = 0; k < 5; k++) {
    const mid = (lo + hi) * 0.5;
    if (site.sdf(ox + dx * mid, oy, oz + dz * mid) >= 0.0) hi = mid; else lo = mid;
  }
  const wx = ox + dx * hi, wz = oz + dz * hi, wy = oy;
  const n = sdfNormal(site, wx, wy, wz, new THREE.Vector3());
  // Steep rock wall only (not floor/ceiling)
  if (Math.abs(n.y) > 0.42) return null;
  // Stay cleanly inside the cave/mine away from entrance mouth
  if (site.mouth) {
    const mx = (site.mouth.a[0] + site.mouth.b[0]) * 0.5, mz = (site.mouth.a[2] + site.mouth.b[2]) * 0.5;
    if (Math.hypot(wx - mx, wz - mz) < 7.5) return null;
  }
  // Verify walkable floor right in front of the vein at reachable chest/eye height
  const sx = wx + n.x * 1.05, sz = wz + n.z * 1.05;
  const fy = site.floorAt(sx, sz, wy + 0.6);
  if (fy === null) return null;
  const hAbove = wy - fy;
  if (hAbove < 0.72 || hAbove > 1.85) return null;
  if (site.sdf(sx, fy + 1.0, sz) > -0.40) return null;
  // Verify neighboring rock wall patch exists so vein never hangs off a sharp corner
  const tx = -n.z, tz = n.x;
  for (const [so, yo] of [[-0.32, 0], [0.32, 0], [0, -0.22], [0, 0.22]]) {
    const sd = site.sdf(wx + tx * so, wy + yo, wz + tz * so);
    if (Math.abs(sd) > 0.32) return null;
  }
  return { x: wx, y: wy, z: wz, n, standX: sx, standY: fy, standZ: sz };
}

export function spawnCaveOreVeins(site, R, siteSeed, isMine = false) {
  const candidates = [];
  // Collect walkable interior probe origins along corridors/drifts and non-boss rooms
  if (isMine && site.mineDrifts) {
    for (const dr of site.mineDrifts) {
      const vx = dr.b[0] - dr.a[0], vz = dr.b[2] - dr.a[2], vl = Math.hypot(vx, vz) || 1;
      const px = -vz / vl, pz = vx / vl;
      for (const u of [0.28, 0.55, 0.78]) {
        const cx = lerp(dr.a[0], dr.b[0], u), cz = lerp(dr.a[2], dr.b[2], u);
        const fy = site.floorAt(cx, cz, lerp(dr.fa, dr.fb, u) + 0.8);
        if (fy === null) continue;
        const side = R() < 0.5 ? -1 : 1;
        candidates.push({ ox: cx, oy: fy + 1.05 + R() * 0.45, oz: cz, dx: px * side, dz: pz * side, maxD: (dr.r || 2.8) + 2.2 });
        candidates.push({ ox: cx, oy: fy + 1.05 + R() * 0.45, oz: cz, dx: -px * side, dz: -pz * side, maxD: (dr.r || 2.8) + 2.2 });
      }
    }
  } else if (site.caps) {
    for (let ci = 1; ci < site.caps.length; ci++) {
      const c = site.caps[ci];
      if (!c.a || !c.b) continue;
      const vx = c.b[0] - c.a[0], vz = c.b[2] - c.a[2], vl = Math.hypot(vx, vz) || 1;
      const px = -vz / vl, pz = vx / vl;
      const u = 0.35 + R() * 0.35;
      const cx = lerp(c.a[0], c.b[0], u), cz = lerp(c.a[2], c.b[2], u);
      const fy = site.floorAt(cx, cz, lerp(c.a[1], c.b[1], u) + 0.8);
      if (fy === null) continue;
      const side = R() < 0.5 ? -1 : 1;
      candidates.push({ ox: cx, oy: fy + 1.0 + R() * 0.48, oz: cz, dx: px * side, dz: pz * side, maxD: (c.r || 2.5) + 2.2 });
    }
  }
  if (site.rooms) {
    for (const rm of site.rooms) {
      if (rm.isSanctum || rm.isForeman) continue;
      const fy = site.floorAt(rm.x, rm.z, (rm.floor ?? rm.y) + 0.8);
      if (fy === null) continue;
      const nTry = isMine ? 4 : 3;
      for (let k = 0; k < nTry; k++) {
        const ang = (k / nTry) * Math.PI * 2 + R() * 1.1;
        candidates.push({ ox: rm.x, oy: fy + 1.0 + R() * 0.50, oz: rm.z, dx: Math.cos(ang), dz: Math.sin(ang), maxD: Math.max(rm.rx || 4, rm.rz || 4) + 3.0 });
      }
    }
  }

  // Deterministic Fisher-Yates shuffle
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    const tmp = candidates[i]; candidates[i] = candidates[j]; candidates[j] = tmp;
  }

  const target = isMine ? (7 + Math.floor(R() * 4)) : (3 + Math.floor(R() * 3));
  const minSpace = isMine ? 5.2 : 4.6;
  const grp = new THREE.Group();
  const allGeos = [];
  const veins = [];
  const minedSet = W.minedVeins || (W.minedVeins = new Set());
  const styleStart = Math.floor(R() * VEIN_STYLES.length);

  for (const cand of candidates) {
    if (veins.length >= target) break;
    const hit = probeWall(site, cand.ox, cand.oy, cand.oz, cand.dx, cand.dz, cand.maxD);
    if (!hit) continue;
    if (veins.some((v) => Math.hypot(v.x - hit.x, v.z - hit.z) < minSpace && Math.abs(v.y - hit.y) < 3.0)) continue;

    const idx = veins.length;
    // Rotate through ALL 6 styles A-F so every cave & mine shows natural variety!
    const styleKey = VEIN_STYLES[(styleStart + idx) % VEIN_STYLES.length];
    const id = `ore:${siteSeed >>> 0}:${idx}`;
    const alreadyMined = minedSet.has(id);
    const built = buildSingleVeinMeshes(site, hit.x, hit.y, hit.z, hit.n, styleKey, (siteSeed ^ (idx * 2654435761)) >>> 0);
    allGeos.push(...built.geos);
    built.intact.visible = !alreadyMined;
    built.mined.visible = alreadyMined;
    grp.add(built.intact, built.mined);

    const vein = {
      id, style: styleKey, isMine,
      x: hit.x, y: hit.y, z: hit.z,
      nx: hit.n.x, ny: hit.n.y, nz: hit.n.z,
      hp: 3, maxHp: 3,
      mined: alreadyMined,
      intactMesh: built.intact,
      minedMesh: built.mined,
    };
    veins.push(vein);
    W.inter.push({ x: hit.x, y: hit.y, z: hit.z, r: 2.4, kind: 'ore', vein, label: 'Mine iron ore' });
  }

  if (veins.length) {
    ownScene(grp, () => { for (const g of allGeos) g.dispose(); });
  }
  return { group: grp, veins };
}

// ---------------- Tool & Station Checks ----------------
export function findPickaxe() {
  if (PICKAXES.has(P.eq.main?.t)) return P.eq.main;
  if (PICKAXES.has(P.eq.main2?.t)) return P.eq.main2;
  for (const s of ['back', 'body', 'legs', 'cloak']) {
    const c = P.eq[s]?.cargo;
    if (c) for (const it of c.items) if (PICKAXES.has(it.t)) return it;
  }
  return null;
}
export function findSmithHammer() {
  if (P.eq.main?.t === 'smithhammer') return P.eq.main;
  if (P.eq.main2?.t === 'smithhammer') return P.eq.main2;
  for (const s of ['back', 'body', 'legs', 'cloak']) {
    const c = P.eq[s]?.cargo;
    if (c) for (const it of c.items) if (it.t === 'smithhammer') return it;
  }
  return null;
}
export const hasPickaxe = () => !!findPickaxe();
export const hasSmithHammer = () => !!findSmithHammer();

export function nearForge(x = P.pos.x, z = P.pos.z, r = 3.0, y = P.y) {
  for (const f of W.fires) {
    if (f.lit && f.kind === 'forge' && Math.hypot(f.x - x, f.z - z) < r && Math.abs((f.y ?? groundH(f.x, f.z)) - y) < 2.2) return f;
  }
  return null;
}
export function nearAnvil(x = P.pos.x, z = P.pos.z, r = 2.5, y = P.y) {
  for (const o of W.inter) {
    if (o.kind === 'anvil' && Math.hypot(o.x - x, o.z - z) < r && Math.abs(o.y - y) < 2.2) return o;
  }
  return null;
}

// ---------------- Mining Execution ----------------
function giveOrDrop(it, dropX, dropZ, dropY) {
  if (G.inv.give(it)) return true;
  G.inv.dropGround(it, dropX, dropZ, dropY);
  return false;
}

function completeVeinMine(vein, pick) {
  if (vein.mined) return;
  vein.mined = true;
  vein.hp = 0;
  if (vein.intactMesh) vein.intactMesh.visible = false;
  if (vein.minedMesh) vein.minedMesh.visible = true;
  W.minedVeins = W.minedVeins || new Set();
  W.minedVeins.add(vein.id);
  G.minedVeins = G.minedVeins || [];
  if (!G.minedVeins.includes(vein.id)) G.minedVeins.push(vein.id);

  // 2-3 Raw Iron Ore per vein (slightly higher chance of 3 in mineshafts or with Foreman's Greatpick)
  const bonus3 = (vein.isMine ? 0.55 : 0.38) + (pick?.t === 'foremanpick' ? 0.25 : 0);
  const qty = Math.random() < bonus3 ? 3 : 2;
  const ore = mkItem('ironore', { q: qty });
  const dx = vein.x + vein.nx * 0.7, dz = vein.z + vein.nz * 0.7;
  const packed = giveOrDrop(ore, dx, dz, P.y);

  const b = bonuses();
  if (pick) pick.cond = Math.max(0, pick.cond - 1.2 * WEAPON_WEAR * (1 + (b.wearMul || 0)));
  G.sparks?.(vein.x, vein.y, vein.z, 12);
  sfx.clang(); sfx.thud(0.9);
  CAM.shake = Math.max(CAM.shake, 0.08);
  emitNoise(vein.x, vein.z, 14 * (1 + (b.noiseMul || 0)), 'mine', vein.y, true);
  msg(packed ? `Mined ${qty} Raw Iron Ore` : `Mined ${qty} Raw Iron Ore — pack full, it lies at your feet`, packed ? '#d8d0bc' : '#d9963f');
  G.hudDirty = true; G.invRefresh?.();
}

// Interact-based mining (E / Gamepad X / Mobile button)
G.mineVein = (vein) => {
  if (!vein || vein.mined) return;
  if (P.state !== 'move' || P.air) { msg('Not now'); return; }
  const pick = findPickaxe();
  if (!pick) { msg("You need a Miner's Pickaxe to mine ore veins", '#d9963f'); return; }
  const dur = pick.t === 'foremanpick' ? 1.6 : 2.2;
  if (startUse(null, () => {
    if (vein.mined || Math.hypot(vein.x - P.pos.x, vein.z - P.pos.z) > 3.5) return;
    completeVeinMine(vein, findPickaxe() || pick);
  }, 'bandage')) {
    P.useDur = dur; P.act = { dur };
    sfx.clang(); G.sparks?.(vein.x, vein.y, vein.z, 6);
    setTimeout(() => { if (P.state === 'use' && !vein.mined) { sfx.clang(); G.sparks?.(vein.x, vein.y, vein.z, 6); } }, 850);
  }
};

// Direct pickaxe swing mining (mirrors axe tree-chopping in camp.js!)
G.tryMineSwing = (w, heavy) => {
  const eq = P.eq.main;
  if (!eq || !PICKAXES.has(eq.t)) return;
  const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
  let best = null, bd = 1e9;
  for (const o of W.inter) {
    if (o.kind !== 'ore' || !o.vein || o.vein.mined) continue;
    const v = o.vein;
    const dx = v.x - P.pos.x, dz = v.z - P.pos.z, d = Math.hypot(dx, dz);
    if (d > (w.reach || 1.9) + 0.85 || Math.abs(v.y - (P.y + 1.0)) > 1.8) continue;
    if ((dx * fx + dz * fz) / (d || 1) < 0.45) continue;
    if (d < bd) { bd = d; best = v; }
  }
  if (!best) return;
  const dmg = (eq.t === 'foremanpick' ? 1.7 : 1.0) * (heavy ? 1.6 : 1.0);
  best.hp -= dmg;
  const b = bonuses();
  sfx.clang(); G.sparks?.(best.x, best.y, best.z, 9);
  CAM.shake = Math.max(CAM.shake, 0.06); G.hitStop = 0.045;
  emitNoise(best.x, best.z, 12 * (1 + (b.noiseMul || 0)), 'mine', best.y, true);
  eq.cond = Math.max(0, eq.cond - 0.35 * WEAPON_WEAR * (1 + (b.wearMul || 0)));
  if (best.hp <= 0) completeVeinMine(best, eq);
  else if (!G.mineHint) { G.mineHint = true; msg('Strike again to break the ore free'); }
};

// ---------------- Smelting at Town Blacksmith Furnaces ----------------
G.smeltOre = (forge) => {
  if (P.state !== 'move' || P.air) { msg('Not now'); return; }
  const f = forge || nearForge();
  if (!f || !f.lit) { msg('You need a lit blacksmith furnace to smelt iron ore', '#d9963f'); return; }
  const oreCount = G.inv.countOf('ironore');
  const barsMake = Math.floor(oreCount / 2);
  if (barsMake < 1) { msg('Smelting an Iron Bar requires 2 Raw Iron Ore', '#d9963f'); return; }
  const dur = Math.min(3.8, 2.0 + barsMake * 0.45);
  if (startUse(null, () => {
    if (!f.lit || Math.hypot(f.x - P.pos.x, f.z - P.pos.z) > 4.0) return;
    const can = Math.floor(G.inv.countOf('ironore') / 2);
    if (can < 1) return;
    let made = 0;
    for (let i = 0; i < can; i++) {
      if (G.inv.takeOne('ironore') && G.inv.takeOne('ironore')) made++;
      else break;
    }
    if (!made) return;
    let dropped = 0;
    let rem = made;
    while (rem > 0) {
      const q = Math.min(4, rem);
      rem -= q;
      if (!giveOrDrop(mkItem('ironbar', { q }), P.pos.x, P.pos.z, P.y)) dropped += q;
    }
    sfx.sizzle(); G.sparks?.(f.x, f.y + 0.3, f.z, 14);
    msg(dropped
      ? `Smelted ${made} Iron Bar${made > 1 ? 's' : ''} (some left at your feet — pack full)`
      : `Smelted ${made} Iron Bar${made > 1 ? 's' : ''} in the furnace`, '#f0c659');
    G.hudDirty = true; G.invRefresh?.();
  }, 'bandage')) {
    P.useDur = dur; P.act = { dur };
    sfx.sizzle(); sfx.ignite?.();
    G.sparks?.(f.x, f.y + 0.3, f.z, 10);
  }
};

// ---------------- Anvil Weapon Forging ----------------
export function rollForgedWeapon(rand = Math.random) {
  let roll = rand() * FORGE_TOTAL_W;
  let picked = FORGE_TABLE[0];
  for (const e of FORGE_TABLE) {
    roll -= e.w;
    if (roll <= 0) { picked = e; break; }
  }
  // Bell-curved random durability between 40% and 95% (centered around ~68-72%), gently boosted by lootCond
  const bell = (rand() + rand()) * 0.5; // triangular bell in [0..1]
  let cond = Math.round(40 + bell * 55);
  const b = bonuses?.() || {};
  if (b.lootCond) cond = Math.min(100, cond + Math.round(100 * b.lootCond));
  return { t: picked.t, tier: picked.tier, cond: clamp(cond, 40, 100) };
}

G.forgeWeapon = (anvil) => {
  if (P.state !== 'move' || P.air) { msg('Not now'); return; }
  const a = anvil || nearAnvil();
  if (!a) { msg('Stand beside a blacksmith anvil to forge weapons', '#d9963f'); return; }
  const hammer = findSmithHammer();
  if (!hammer) { msg("You need a Blacksmith's Hammer to forge at the anvil", '#d9963f'); return; }
  if (G.inv.countOf('ironbar') < 2) { msg('Forging a weapon requires 2 Iron Bars', '#d9963f'); return; }
  const dur = 2.8;
  if (startUse(null, () => {
    if (Math.hypot(a.x - P.pos.x, a.z - P.pos.z) > 3.6) return;
    const hm = findSmithHammer() || hammer;
    if (!hm || G.inv.countOf('ironbar') < 2) return;
    if (!G.inv.takeOne('ironbar') || !G.inv.takeOne('ironbar')) return;

    const rolled = rollForgedWeapon();
    const it = mkItem(rolled.t, { cond: rolled.cond });
    const d = ITEMS[rolled.t];
    const packed = giveOrDrop(it, a.x, a.z, P.y);
    const b = bonuses();
    hm.cond = Math.max(0, hm.cond - 2.0 * WEAPON_WEAR * (1 + (b.wearMul || 0)));

    sfx.clang(); G.sparks?.(a.x, a.y + 0.15, a.z, 20);
    CAM.shake = Math.max(CAM.shake, 0.10);
    const col = rolled.tier >= 4 ? '#ffd470' : rolled.tier === 3 ? '#e8c66a' : '#d8d0bc';
    const tag = rolled.tier >= 4 ? 'Masterwork forged! ' : rolled.tier === 3 ? 'Fine steel forged! ' : 'Forged ';
    msg(`${tag}${d.name} (${rolled.cond}%)${packed ? '' : ' — pack full, laid by the anvil'}`, col);
    G.hudDirty = true; G.invRefresh?.();
  }, 'bandage')) {
    P.useDur = dur; P.act = { dur };
    sfx.clang(); G.sparks?.(a.x, a.y + 0.15, a.z, 10);
    setTimeout(() => { if (P.state === 'use') { sfx.clang(); G.sparks?.(a.x, a.y + 0.15, a.z, 12); } }, 900);
    setTimeout(() => { if (P.state === 'use') { sfx.clang(); G.sparks?.(a.x, a.y + 0.15, a.z, 14); } }, 1800);
  }
};

// ---------------- Save / Load Persistence ----------------
export function restoreMinedVeins(ids) {
  G.minedVeins = (ids || []).slice();
  W.minedVeins = new Set(G.minedVeins);
  for (const o of W.inter) {
    if (o.kind === 'ore' && o.vein && W.minedVeins.has(o.vein.id)) {
      o.vein.mined = true;
      if (o.vein.intactMesh) o.vein.intactMesh.visible = false;
      if (o.vein.minedMesh) o.vein.minedMesh.visible = true;
    }
  }
}
export function clearMining() {
  G.minedVeins = [];
  if (W.minedVeins?.clear) W.minedVeins.clear();
  else W.minedVeins = new Set();
}
G.hasPickaxe = hasPickaxe;
G.hasSmithHammer = hasSmithHammer;
G.nearForge = nearForge;
G.nearAnvil = nearAnvil;
