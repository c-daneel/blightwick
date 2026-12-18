// Blightwick Visual Catalog — auto-discovers and renders 4-angle snapshots + 360° interactive turntable
// directly from the live game ES modules (items, enemies, bosses, animals, birds, buildings, structures, trees, flora, hair).
import { THREE, G, rng } from './js/core.js';
import { initRenderer, loadAssets as loadGfxAssets, makeTextures, updateSky, Builder, MATS, U, TEX, scene as gfxScene, renderer } from './js/gfx.js';
import './js/outfit.js';
import { capeStep } from './js/cape.js';
import { hairStep } from './js/hair.js';
import { heldMesh, heldTick, READY2, BOW_REST } from './js/arms.js';
import { bowMesh } from './js/ranged.js';
import { ITEMS, itemMesh } from './js/items.js';
import { Rig, HAIRS, BEARDS, loadChars, locomotion, layer } from './js/rig.js';
import { dressPlayer, DEFAULT_LOOK } from './js/player.js';
import { Zombie, TYPES as ZTYPES, ZCLASS, NAMES as ZNAMES } from './js/zombies.js';
import { loadAnimals, ANIMAL_SPEC, Beast } from './js/animals.js';
import { COATS as BIRD_COATS, Bird } from './js/birds.js';
import { loadAssets as loadMonsterAssets, makeRig, resetPose } from './js/monsters_lib.js';
import { SCHEMES as SPIDER_SCHEMES, spiderGeo } from './js/monsters_spider.js';
import { Ent } from './js/monsters_ent.js';
import { Dragon } from './js/monsters_dragon.js';
import { getMat as getMineMat, CaveRat, Silverfish, GiantCentipede, OSSUARY_FORMS, OssuaryBoss } from './js/mines_creatures.js';
import {
  W, loadTrees, useCtx, dropOwner, setFlatTerrain, plantGeos, buildShortcutMesh,
  church, chapel, smithy, barn, windmill, watchtower, graveyard, bridge,
  well, cookingPot, brazier, tent, campfire, shrine, cart, hayPile, logs, field,
} from './js/world.js';
import { KINDS as ARCHI_KINDS, STYLES as ARCHI_STYLES, building as archiBuilding, BUILT as ARCHI_BUILT } from './js/archi.js';
import {
  buildSite, townHall, marketHall, stables, manor, granary, mstall, fountain, maypole,
  marketCross, pillory, gibbet, noticeBoard, coop, trough, bench, woodpile, beehive,
  standingStone, bannerPole, minecart,
} from './js/gen.js';

const $ = (id) => document.getElementById(id);

// ---------------- Studio Renderer & Lighting ----------------
const glCanvas = document.createElement('canvas');
glCanvas.width = 320;
glCanvas.height = 240;

const studioScene = new THREE.Scene();
const studioCam = new THREE.PerspectiveCamera(34, 4 / 3, 0.02, 2000);
const holder = new THREE.Group();
studioScene.add(holder);

const sunKey = new THREE.DirectionalLight(0xfff4e0, 2.2);
const sunFill = new THREE.DirectionalLight(0xc2d4f0, 0.95);
const sunRim = new THREE.DirectionalLight(0xffe0b2, 0.75);
const hemi = new THREE.HemisphereLight(0xcbd8ec, 0x4b4236, 1.05);
studioScene.add(sunKey, sunFill, sunRim, hemi);

// Subtle circular turntable floor so every object sits grounded
const floorGeo = new THREE.CircleGeometry(1, 48);
floorGeo.rotateX(-Math.PI / 2);
const floorMat = new THREE.MeshStandardMaterial({ color: 0x1b1814, roughness: 0.96, metalness: 0.0 });
const floorRingGeo = new THREE.RingGeometry(0.97, 1.0, 48);
floorRingGeo.rotateX(-Math.PI / 2);
const floorRingMat = new THREE.MeshBasicMaterial({ color: 0x6b583c, transparent: true, opacity: 0.35, side: THREE.DoubleSide });
const floorGrp = new THREE.Group();
const floorDisc = new THREE.Mesh(floorGeo, floorMat);
const floorRing = new THREE.Mesh(floorRingGeo, floorRingMat);
floorRing.position.y = 0.002;
floorGrp.add(floorDisc, floorRing);
studioScene.add(floorGrp);

const LIGHT_PRESETS = {
  day: { bg: 0x22262c, hour: 10.8, keyCol: 0xfff5e4, keyInt: 2.35, keyPos: [9, 14, 11], fillCol: 0xc8daf6, fillInt: 1.35, fillPos: [-10, 8, -11], rimCol: 0xffe4c2, rimInt: 0.95, rimPos: [2, 7, -14], hemiSky: 0xd8e4f6, hemiGnd: 0x5c5244, hemiInt: 1.15 },
  studio: { bg: 0x1c1a17, hour: 12.0, keyCol: 0xffffff, keyInt: 2.05, keyPos: [10, 12, 12], fillCol: 0xe6e8ee, fillInt: 1.45, fillPos: [-11, 8, -11], rimCol: 0xfff0dc, rimInt: 1.05, rimPos: [-2, 9, -12], hemiSky: 0xebebed, hemiGnd: 0x625d55, hemiInt: 1.25 },
  dusk: { bg: 0x181312, hour: 17.7, keyCol: 0xffb36b, keyInt: 2.4, keyPos: [12, 7, 10], fillCol: 0x899ec8, fillInt: 1.15, fillPos: [-10, 9, -10], rimCol: 0xffa660, rimInt: 1.05, rimPos: [2, 5, -13], hemiSky: 0xa494b0, hemiGnd: 0x45342a, hemiInt: 0.98 },
};

const state = {
  cat: 'items',
  sub: 'all',
  search: '',
  light: 'day',
  style: 'village',
  wear: 'mannequin-m',
  hairSex: 'm',
  entries: [],
  filtered: [],
  cache: new Map(), // key -> { url, dims, tris, err }
  queue: [],
  rendering: false,
  TREES: null,
  PLANTS: null,
};

function applyStudioLight(presetName) {
  const L = LIGHT_PRESETS[presetName] || LIGHT_PRESETS.day;
  try { updateSky(L.hour, 0); } catch (e) {}
  studioScene.background = new THREE.Color(L.bg);
  studioScene.fog = null;
  sunKey.color.setHex(L.keyCol); sunKey.intensity = L.keyInt; sunKey.position.set(...L.keyPos);
  sunFill.color.setHex(L.fillCol); sunFill.intensity = L.fillInt; sunFill.position.set(...L.fillPos);
  sunRim.color.setHex(L.rimCol); sunRim.intensity = L.rimInt; sunRim.position.set(...L.rimPos);
  hemi.color.setHex(L.hemiSky); hemi.groundColor.setHex(L.hemiGnd); hemi.intensity = L.hemiInt;
  U.uSunDir.value.set(...L.keyPos).normalize();
  U.uSunCol.value.setHex(L.keyCol);
  U.uSky.value.setHex(L.hemiSky);
  U.uGround.value.setHex(L.hemiGnd);
  U.uWind.value.set(0, 0);
  if (TEX.white) U.uHMap.value = TEX.white;
  U.uHInfo.value.z = 0;
  U.uAtm.value.x = 0;
  U.uShadowOn.value = 0;
  U.uNPL.value = 0;
}

// ---------------- Helpers: Bounds, Triangle Count, Disposal ----------------
function computeMetrics(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  let tris = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.visible || !o.geometry) return;
    const g = o.geometry;
    if (g.index) tris += g.index.count / 3;
    else if (g.attributes.position) tris += g.attributes.position.count / 3;
    if (!g.boundingBox) g.computeBoundingBox();
    tmp.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
    box.union(tmp);
  });
  if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 0.5, 0), new THREE.Vector3(1, 1, 1));
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  return { box, size, center, tris: Math.round(tris) };
}

function centerOnFloor(root, opts = {}) {
  const m = computeMetrics(root);
  if (!opts.noRecenter) {
    root.position.x -= m.center.x;
    root.position.z -= m.center.z;
    if (!opts.keepY) root.position.y -= m.box.min.y;
  }
  root.updateMatrixWorld(true);
  return computeMetrics(root);
}

function positionFloor(metrics, show = true) {
  floorGrp.visible = show;
  if (!show) return;
  const maxD = Math.max(metrics.size.x, metrics.size.y, metrics.size.z);
  const r = Math.max(0.22, Math.min(maxD * 0.56, Math.hypot(metrics.size.x, metrics.size.z) * 0.52));
  floorGrp.scale.setScalar(r);
  floorGrp.position.set(metrics.center.x, metrics.box.min.y - 0.004, metrics.center.z);
}

function clearGfxStrays() {
  // Remove anything constructors may have added to gfxScene or G.lights
  for (let i = gfxScene.children.length - 1; i >= 0; i--) {
    const ch = gfxScene.children[i];
    if (ch.isLight || ch.name === 'sky' || ch.userData?.keep) continue;
    gfxScene.remove(ch);
  }
  if (G.lights) G.lights.length = 0;
}

function disposeTemp(built) {
  if (!built) return;
  try { built.cleanup?.(); } catch (e) {}
  if (built.root && built.root.parent) built.root.parent.remove(built.root);
  if (built.disposeGeos) {
    built.root.traverse((o) => {
      if (o.isMesh && o.geometry && !o.userData?.sharedGeo) {
        try { o.geometry.dispose(); } catch (e) {}
      }
    });
  }
  clearGfxStrays();
}

// ---------------- Builders per Category ----------------
const WEAR_CATS = new Set(['head', 'body', 'legs', 'feet', 'cloak', 'back']);

function buildMannequinItem(id, d, sex = 'm', focusHead = false) {
  const eq = {
    body: d.cat === 'body' ? { t: id } : { t: 'tunic' },
    legs: d.cat === 'legs' ? { t: id } : { t: 'ragtrousers' },
    feet: d.cat === 'feet' ? { t: id } : { t: 'boots' },
    head: d.cat === 'head' ? { t: id } : null,
    cloak: d.cat === 'cloak' ? { t: id } : null,
    back: d.cat === 'back' ? { t: id } : null,
  };
  const look = { ...DEFAULT_LOOK, sex, build: 'average', hair: sex === 'f' ? 'long' : 'short', beard: 'none' };
  const rig = new Rig(1, look, { eq }, { cape: true });
  dressPlayer(rig, eq);
  rig.place(0, 0, 0, 0, 0, false);
  const pose = locomotion({ phase: 0, speed: 0, leg: rig.leg }, rig.base);
  rig.apply(pose);
  rig.root.updateMatrixWorld(true);
  for (let i = 0; i < 12; i++) {
    capeStep(rig, 0.03, { ground: 0 });
    hairStep(rig, 0.03);
  }
  const root = new THREE.Group();
  root.add(rig.root);
  return {
    root,
    showFloor: !focusHead,
    focusBox: focusHead ? new THREE.Box3(new THREE.Vector3(-0.34, 1.32, -0.34), new THREE.Vector3(0.34, 2.02, 0.34)) : null,
    cleanup: () => rig.dispose(),
  };
}

function buildSoloItem(id, d) {
  const root = new THREE.Group();
  let m;
  if (d.ranged === 'bow') m = bowMesh(id);
  else if (d.style === 'flail') m = heldMesh(id);
  else m = itemMesh(id);
  m.traverse((o) => { if (o.isMesh) o.userData.sharedGeo = true; });
  const wrap = new THREE.Group();
  wrap.add(m);
  root.add(wrap);
  wrap.updateMatrixWorld(true);
  const b0 = new THREE.Box3().setFromObject(wrap);
  const s0 = new THREE.Vector3(); b0.getSize(s0);
  // Stand elongated weapons/tools upright so Front/3/4/Side/Back show full silhouette cleanly
  if ((d.cat === 'weapon' || d.cat === 'torch' || d.cat === 'ammo' || d.cat === 'thrown') && s0.z > s0.y * 1.45 && d.ranged !== 'bow') {
    wrap.rotation.x = -Math.PI / 2;
    if (d.style === 'flail') wrap.rotation.x = -Math.PI / 2 + 0.12;
  } else if (d.cat === 'shield') {
    wrap.rotation.y = Math.PI;
  }
  return { root, showFloor: true, cleanup: () => {} };
}

function buildHairBust(hair, beard, sex = 'm') {
  const eq = { body: { t: 'tunic' }, legs: { t: 'ragtrousers' }, feet: { t: 'boots' } };
  const look = { ...DEFAULT_LOOK, sex, build: 'average', hair, beard, hairCol: 2 };
  const rig = new Rig(1, look, { eq }, { cape: false });
  dressPlayer(rig, eq);
  rig.place(0, 0, 0, 0, 0, false);
  const pose = locomotion({ phase: 0, speed: 0, leg: rig.leg }, rig.base);
  rig.apply(pose);
  rig.root.updateMatrixWorld(true);
  for (let i = 0; i < 10; i++) hairStep(rig, 0.03);
  const root = new THREE.Group();
  root.add(rig.root);
  const isBeard = beard && beard !== 'none';
  return {
    root,
    showFloor: false,
    focusBox: isBeard
      ? new THREE.Box3(new THREE.Vector3(-0.20, 1.42, -0.20), new THREE.Vector3(0.20, 1.91, 0.20))
      : new THREE.Box3(new THREE.Vector3(-0.30, 1.34, -0.30), new THREE.Vector3(0.30, 1.96, 0.30)),
    cleanup: () => rig.dispose(),
  };
}

function buildZombiePreview(type, cls = null, seed = 4242) {
  setFlatTerrain(0);
  const z = new Zombie(type, 0, 0, { y: 0, cls, seed });
  z.rig.place(0, 0, 0, 0, 0, false);
  const base = locomotion({ phase: 0, speed: 0, armed: !!z.weapon, shield: !!z.shield, leg: z.rig.leg }, z.rig.base);
  let pose = base;
  if (z.two && z.wstyle && READY2[z.wstyle]) pose = layer(new Float32Array(base.length), base, READY2[z.wstyle], 1);
  else if (z.weapon && ITEMS[z.weapon]?.ranged === 'bow') pose = layer(new Float32Array(base.length), base, BOW_REST, 1);
  z.rig.apply(pose);
  z.rig.root.updateMatrixWorld(true);
  if (z.weapon) try { heldTick(z.rig, z.weapon, 0.016, 1); } catch (e) {}
  for (let i = 0; i < 8; i++) {
    capeStep(z.rig, 0.03, { ground: 0 });
    hairStep(z.rig, 0.03);
  }
  const root = new THREE.Group();
  root.add(z.rig.root);
  return {
    root,
    showFloor: true,
    cleanup: () => {
      if (z.light) { const i = G.lights.indexOf(z.light); if (i >= 0) G.lights.splice(i, 1); }
      z.rig.dispose();
      setFlatTerrain(null);
    },
  };
}

function buildSpiderPreview(scheme) {
  const giant = scheme === 'giant';
  const sc = giant ? 1.45 : 0.44;
  const rig = makeRig(giant ? 'spider' : 'spiderS', spiderGeo(scheme), sc);
  resetPose(rig);
  rig.mesh.position.set(0, 0, 0);
  rig.mesh.rotation.set(0, 0, 0);
  const root = new THREE.Group();
  root.add(rig.mesh);
  return {
    root,
    showFloor: true,
    cleanup: () => rig.dispose(),
  };
}

function buildEntPreview() {
  setFlatTerrain(0);
  const ent = new Ent(0, 0, 0, 0);
  ent.y = 0;
  ent.wakeK = 1;
  ent.state = 'stalk';
  for (const e of ent.eyes) e.visible = true;
  ent.animate(0.016);
  const root = new THREE.Group();
  root.add(ent.rig.mesh);
  return {
    root,
    showFloor: true,
    cleanup: () => { ent.dispose(); setFlatTerrain(null); },
  };
}

function buildDragonPreview() {
  setFlatTerrain(0);
  const d = new Dragon({ sx: 0, sz: 0, syaw: 0 });
  resetPose(d.rig);
  d.rig.mesh.position.set(0, 0, 0);
  d.rig.mesh.rotation.set(0, 0, 0);
  // Splay twin necks so both horned heads read dramatically from all angles
  const b = d.rig.b;
  if (b.neck0) {
    b.neck0.position.x = (b.neck0.userData.rest?.x || 0) + 0.18;
    b.neck0.rotation.y = 0.28;
    if (b.neck1) b.neck1.rotation.y = 0.14;
  }
  if (d.neck2Segs?.[0]) {
    d.neck2Segs[0].rotation.y = -0.28;
    if (d.neck2Segs[1]) d.neck2Segs[1].rotation.y = -0.14;
  }
  d.rig.mesh.updateMatrixWorld(true);
  const root = new THREE.Group();
  root.add(d.rig.mesh);
  return {
    root,
    showFloor: true,
    angles: [
      { label: 'Front 3/4', yaw: 0.55, pitch: 0.24 },
      { label: 'Side', yaw: Math.PI / 2, pitch: 0.18 },
      { label: 'Back 3/4', yaw: Math.PI - 0.55, pitch: 0.28 },
      { label: 'Top 3/4', yaw: 0.4, pitch: 0.68 },
    ],
    cleanup: () => { d.dispose(); setFlatTerrain(null); },
  };
}

function buildMineCreaturePreview(kind, form = null) {
  try { getMineMat().uniforms.uSunMul.value = 1.0; } catch (e) {}
  let c;
  if (kind === 'rat') c = new CaveRat(null, 0, 0, 0, { x: 0, z: 0 }, null, rng(101));
  else if (kind === 'silverfish') c = new Silverfish(null, 0, 0, 0, { x: 0, z: 0 }, null, rng(102));
  else if (kind === 'centipede') {
    c = new GiantCentipede(null, 0, 0, 0, { x: 0, z: 0 }, rng(103));
    c.yaw = 0;
    c.syncVisuals?.(0.016);
  } else if (kind === 'ossuary') {
    c = new OssuaryBoss(null, { x: 0, y: 0, z: 0 });
    const f = form || 'colossus';
    c.form = f;
    c.computeFormPose(f, 0.3, {});
    for (const b of c.bones) {
      b.mesh.position.copy(b.tgtPos);
      b.mesh.rotation.copy(b.tgtRot);
    }
    if (c.light) c.light.on = false;
  }
  const root = new THREE.Group();
  root.add(c.root);
  return {
    root,
    showFloor: true,
    cleanup: () => c.dispose(),
  };
}

function buildAnimalPreview(kind, vi = 0) {
  const b = new Beast(kind, vi);
  b.root.position.set(0, 0, 0);
  b.root.rotation.set(0, 0, 0);
  const root = new THREE.Group();
  root.add(b.root);
  return {
    root,
    showFloor: true,
    cleanup: () => b.dispose(),
  };
}

function buildBirdPreview(kind, vi = 0) {
  const b = new Bird(kind, vi, 0, 0, 0);
  b.state = 'fly';
  b.foldA = 0.15; // wings mostly spread for clear visual inspection
  b.pose(0.016);
  b.mesh.position.set(0, 0, 0);
  b.mesh.rotation.set(0, 0, 0);
  const root = new THREE.Group();
  root.add(b.mesh);
  return {
    root,
    showFloor: true,
    cleanup: () => b.dispose(),
  };
}

function buildWorldStructure(fn, opts = {}) {
  const flatY = opts.flatY ?? 0;
  setFlatTerrain(flatY);
  const B = new Builder(1e6);
  const own = { cols: [], floors: [], ceilings: [], holes: [], inter: [], chests: [], ground: [], lights: [], zSpawns: [], aSpawns: [], dyn: [], sceneObjs: [], marks: [], fireObjs: [] };
  const grp = new THREE.Group();
  const prevCrows = W.crows ? W.crows.length : 0;
  const prevCastle = W.castle;
  const prevBossAt = W.bossAt;
  const prevBailey = W.bailey;
  const prevFog = W.fogGate;
  const prevLootKeys = new Set(Object.keys(W.loot));
  const prevLootAtKeys = new Set(Object.keys(W.lootAt));
  useCtx({ B, R: rng(opts.seed || 7777), CY: flatY, own, style: opts.style || state.style, group: grp });
  try {
    fn({ B, own, grp, flatY, style: opts.style || state.style });
    B.build(grp, MATS);
    for (const o of own.sceneObjs) grp.add(o);
  } finally {
    useCtx(null);
    dropOwner(own);
    for (const k of Object.keys(W.loot)) if (!prevLootKeys.has(k)) delete W.loot[k];
    for (const k of Object.keys(W.lootAt)) if (!prevLootAtKeys.has(k)) delete W.lootAt[k];
    ARCHI_BUILT.length = 0;
    if (W.crows) W.crows.length = prevCrows;
    W.castle = prevCastle;
    W.bossAt = prevBossAt;
    W.bailey = prevBailey;
    W.fogGate = prevFog;
    setFlatTerrain(null);
  }
  return {
    root: grp,
    showFloor: true,
    disposeGeos: true,
    angles: [
      { label: 'Front 3/4', yaw: 0.62, pitch: 0.28 },
      { label: 'Side', yaw: Math.PI / 2, pitch: 0.24 },
      { label: 'Back 3/4', yaw: Math.PI + 0.62, pitch: 0.28 },
      { label: 'Top 3/4', yaw: -0.62, pitch: 0.66 },
    ],
    cleanup: () => {},
  };
}

function buildFloraPreview(variant) {
  const parts = state.TREES.geo[variant];
  const root = new THREE.Group();
  if (parts.solid) {
    const m = new THREE.Mesh(parts.solid, MATS.TS);
    m.userData.sharedGeo = true;
    root.add(m);
  }
  if (parts.cards) {
    const m = new THREE.Mesh(parts.cards, MATS.AF);
    m.userData.sharedGeo = true;
    root.add(m);
  }
  return {
    root,
    showFloor: true,
    angles: [
      { label: 'Front', yaw: 0.2, pitch: 0.16 },
      { label: '90°', yaw: Math.PI / 2 + 0.2, pitch: 0.16 },
      { label: 'Back', yaw: Math.PI + 0.2, pitch: 0.16 },
      { label: 'Top 3/4', yaw: 0.65, pitch: 0.62 },
    ],
    cleanup: () => {},
  };
}

function buildPlantPropPreview(key) {
  const g = state.PLANTS[key];
  const root = new THREE.Group();
  const mat = key === 'flowers' ? MATS.AF : MATS.A;
  const m = new THREE.Mesh(g, mat);
  m.userData.sharedGeo = true;
  root.add(m);
  return { root, showFloor: true, cleanup: () => {} };
}

// ---------------- Catalog Registry Builder (100% Auto-Discovered!) ----------------
const ITEM_SUBMAP = {
  weapon: 'weapons', thrown: 'weapons', ammo: 'weapons',
  shield: 'shields',
  head: 'head',
  body: 'body',
  legs: 'legsfeet', feet: 'legsfeet',
  cloak: 'cloaks',
  back: 'bags',
  ring: 'jewelry', neck: 'jewelry',
  torch: 'lights',
  food: 'consumables', drink: 'consumables', med: 'consumables',
  tool: 'tools', craft: 'tools',
  map: 'maps', key: 'maps',
};

function itemStatsLine(d) {
  const P = [];
  if (d.dmg) P.push(`DMG ${d.dmg}`);
  if (d.rdmg) P.push(`RDMG ${d.rdmg}`);
  if (d.two) P.push('2H');
  if (d.style) P.push(d.style);
  if (d.ranged) P.push(d.ranged);
  if (d.armor) P.push(`ARM ${d.armor}`);
  if (d.block) P.push(`BLK ${Math.round(d.block * 100)}%`);
  if (d.fireBlock) P.push('Dragonfire Ward');
  if (d.cargo) P.push(`Bag ${d.cargo[0]}×${d.cargo[1]}`);
  if (d.burn) P.push(`${Math.round(d.burn / 60)}m burn`);
  if (d.heal) P.push(`+${d.heal} HP`);
  if (d.regen) P.push(`+${d.regen} regen`);
  if (d.w && d.h) P.push(`${d.w}×${d.h}`);
  return P.join(' · ');
}

function itemKV(d) {
  const rows = [['Category', d.cat], ['Grid Size', `${d.w || 1} × ${d.h || 1}`]];
  if (d.rarity) rows.push(['Rarity', d.rarity]);
  if (d.dmg) rows.push(['Damage', String(d.dmg)]);
  if (d.rdmg) rows.push(['Ranged Damage', String(d.rdmg)]);
  if (d.reach) rows.push(['Reach', `${d.reach} m`]);
  if (d.poise) rows.push(['Poise Damage', String(d.poise)]);
  if (d.stam) rows.push(['Stamina Cost', String(d.stam)]);
  if (d.style) rows.push(['Style', d.style + (d.two ? ' (Two-Handed)' : '')]);
  if (d.armor) rows.push(['Armour', String(d.armor)]);
  if (d.block) rows.push(['Block / Stab', `${Math.round(d.block * 100)}% / ${d.stab ?? 0}`]);
  if (d.cargo) rows.push(['Storage', `${d.cargo[0]} × ${d.cargo[1]} slots`]);
  if (d.burn) rows.push(['Burn Time', `${Math.round(d.burn / 60)} min${d.refill ? ` (refill: ${ITEMS[d.refill]?.name || d.refill})` : ''}`]);
  if (d.fx) rows.push(['Effects', Object.entries(d.fx).map(([k, v]) => `${k}: ${v}`).join(', ')]);
  return rows;
}

function titleCase(s) {
  return String(s).replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function discoverAllEntries() {
  const all = [];

  // 1. ITEMS (auto-discovered from ITEMS)
  for (const [id, d] of Object.entries(ITEMS)) {
    const sub = ITEM_SUBMAP[d.cat] || 'tools';
    const wearable = WEAR_CATS.has(d.cat);
    all.push({
      uid: 'item:' + id,
      cat: 'items',
      sub,
      id,
      name: d.name || titleCase(id),
      rarity: d.rarity || '',
      wearable,
      badge: d.cat,
      stats: itemStatsLine(d),
      desc: d.desc || '',
      kv: itemKV(d),
      build: (opts = {}) => {
        const wearMode = opts.wear || state.wear;
        if (wearable && wearMode !== 'mesh') {
          const sex = opts.sex || (wearMode === 'mannequin-f' ? 'f' : 'm');
          return buildMannequinItem(id, d, sex, d.cat === 'head');
        }
        return buildSoloItem(id, d);
      },
    });
  }

  // 2. ENEMIES & BOSSES (auto-discovered from ZTYPES, ZCLASS, SPIDER_SCHEMES, Ent, Dragon, mines_creatures)
  for (const [type, T] of Object.entries(ZTYPES)) {
    if (ZCLASS[type]) {
      for (const [cls] of ZCLASS[type]) {
        const label = ZNAMES[cls] || titleCase(cls);
        all.push({
          uid: `enemy:${type}:${cls}`,
          cat: 'enemies',
          sub: 'undead',
          id: `${type}/${cls}`,
          name: label,
          badge: type,
          stats: `HP ${T.hp} · DMG ${T.dmg} · Poise ${T.poise}`,
          desc: `Human undead class (${type})`,
          kv: [['Type', type], ['Class', cls], ['HP', T.hp], ['Damage', T.dmg], ['Poise', T.poise], ['Armour', Math.round((T.armor || 0) * 100) + '%']],
          build: () => buildZombiePreview(type, cls, 1000 + cls.charCodeAt(0) * 31 + cls.length * 7),
        });
      }
      continue;
    }
    const isBoss = type === 'boss' || type === 'marshal' || type === 'foreman' || !!T.elite;
    const sub = isBoss ? 'bosses' : T.kind ? 'foes' : 'undead';
    all.push({
      uid: `enemy:${type}`,
      cat: 'enemies',
      sub,
      id: type,
      name: T.name || (type === 'boss' ? 'Ser Aldric, the Rotted Warden' : titleCase(type)),
      rarity: isBoss ? 'relic' : '',
      badge: isBoss ? 'boss/elite' : (T.kind || 'human'),
      stats: `HP ${T.hp} · DMG ${T.dmg} · Poise ${T.poise}${T.sc ? ` · Scale ${T.sc[0]}–${T.sc[1]}` : ''}`,
      desc: T.corpse ? `Corpse: ${T.corpse}` : '',
      kv: [
        ['Type', type],
        ['Skeleton', T.kind || 'human'],
        ['HP', T.hp], ['Damage', T.dmg], ['Poise', T.poise],
        ['Armour', Math.round((T.armor || 0) * 100) + '%'],
        ['Elite / Boss', isBoss ? 'Yes' : 'No'],
        ...(T.arms ? [['Weapons', T.arms.join(', ')]] : []),
      ],
      build: () => buildZombiePreview(type, null, 2000 + type.charCodeAt(0) * 17 + type.length * 13),
    });
  }

  // Spiders (auto-discovered from SCHEMES)
  for (const scheme of Object.keys(SPIDER_SCHEMES)) {
    const giant = scheme === 'giant';
    all.push({
      uid: `enemy:spider:${scheme}`,
      cat: 'enemies',
      sub: giant ? 'bosses' : 'monsters',
      id: `spider/${scheme}`,
      name: giant ? 'The Brood-Mother (Giant Spider)' : `Spider (${titleCase(scheme)})`,
      rarity: giant ? 'relic' : '',
      badge: giant ? 'boss' : 'spider',
      stats: giant ? 'Boss · Silk Wood · Scale ~1.45' : 'Arachnid · Scale 0.24–0.54',
      desc: giant ? 'Matriarch of the Silk Wood.' : `Wild / Silk Wood ${scheme} spider variant.`,
      kv: [['Scheme', scheme], ['Rig', giant ? 'spider (giant)' : 'spiderS']],
      build: () => buildSpiderPreview(scheme),
    });
  }

  // Walking Oak (Ent) & Vaskhar (Twin-Headed Dragon)
  all.push({
    uid: 'enemy:ent',
    cat: 'enemies',
    sub: 'bosses',
    id: 'ent',
    name: 'The Walking Oak (Tree-Ent)',
    rarity: 'relic',
    badge: 'boss',
    stats: 'Forest Colossus · Scale 1.32 · Awake pose',
    desc: 'Ancient tree-ent guarding deep forest glades.',
    kv: [['Species', 'Ent'], ['Scale', '1.32']],
    build: () => buildEntPreview(),
  });
  all.push({
    uid: 'enemy:dragon',
    cat: 'enemies',
    sub: 'bosses',
    id: 'dragon',
    name: 'Vaskhar, the Twin-Headed Wyrm',
    rarity: 'relic',
    badge: 'boss',
    stats: 'Two-Headed Dragon · Scale 1.12 · Wings spread',
    desc: 'Final overworld boss guarding the King\'s Crown and Second Map.',
    kv: [['Species', 'Twin-Headed Wyrm'], ['Scale', '1.12']],
    build: () => buildDragonPreview(),
  });

  // Mine Creatures & Ossuary Sovereign (all 4 forms auto-discovered from OSSUARY_FORMS!)
  all.push({
    uid: 'enemy:mine:rat', cat: 'enemies', sub: 'mines', id: 'caverat',
    name: 'Cave Rat', badge: 'mine', stats: 'Subterranean swarm creature', desc: 'Procedural deep-mine rodent.',
    kv: [['Zone', 'Mineshafts & Deep Caves']],
    build: () => buildMineCreaturePreview('rat'),
  });
  all.push({
    uid: 'enemy:mine:silverfish', cat: 'enemies', sub: 'mines', id: 'silverfish',
    name: 'Mine Silverfish', badge: 'mine', stats: '7-segment metallic carapace', desc: 'Skittering deep-mine insect.',
    kv: [['Zone', 'Mineshafts & Deep Caves']],
    build: () => buildMineCreaturePreview('silverfish'),
  });
  all.push({
    uid: 'enemy:mine:centipede', cat: 'enemies', sub: 'mines', id: 'centipede',
    name: 'Giant Centipede', badge: 'mine', stats: '10 segments · ~4.6m long', desc: 'Armoured deep-cave centipede.',
    kv: [['Zone', 'Deep Caves'], ['Segments', '10']],
    build: () => buildMineCreaturePreview('centipede'),
  });
  for (const form of OSSUARY_FORMS) {
    all.push({
      uid: `enemy:mine:ossuary:${form}`, cat: 'enemies', sub: 'bosses', id: `ossuary/${form}`,
      name: `Ossuary Sovereign (${titleCase(form)} Form)`, rarity: 'relic', badge: 'boss',
      stats: `38 bones · Rearranging form: ${form}`,
      desc: 'Endgame mineshaft boss that rearranges its skeletal anatomy mid-fight.',
      kv: [['Boss', 'The Ossuary Sovereign'], ['Form', titleCase(form)], ['Bones', '38']],
      build: () => buildMineCreaturePreview('ossuary', form),
    });
  }

  // 3. ANIMALS & BIRDS (auto-discovered from ANIMAL_SPEC & BIRD_COATS)
  for (const [kind, spec] of Object.entries(ANIMAL_SPEC)) {
    const vars = spec.variants || [{ name: titleCase(kind), scale: 1 }];
    // Deduplicate identical visual coats if there are >3 variants with same mesh, or show all distinct named variants
    const seen = new Set();
    vars.forEach((v, vi) => {
      const key = `${v.mesh || kind}:${v.name || vi}`;
      if (seen.has(key)) return;
      seen.add(key);
      const isDemi = !!spec.demi;
      all.push({
        uid: `animal:${kind}:${vi}`,
        cat: 'animals',
        sub: isDemi ? 'demi' : (spec.hostile || spec.pred ? 'predators' : spec.farm ? 'farm' : 'wildlife'),
        id: `${kind}[${vi}]`,
        name: v.name ? `${titleCase(kind)} — ${v.name}` : titleCase(kind),
        rarity: isDemi ? 'rare' : '',
        badge: isDemi ? 'mini-boss' : (spec.farm ? 'livestock' : 'wild'),
        stats: `HP ${spec.hp} · Scale ${v.scale ?? 1}${spec.dmg ? ` · DMG ${spec.dmg}` : ''}`,
        desc: isDemi ? 'Wilderness mini-boss beast.' : '',
        kv: [['Species', titleCase(kind)], ['Variant', v.name || `#${vi}`], ['HP', spec.hp], ['Scale', v.scale ?? 1], ...(spec.dmg ? [['Damage', spec.dmg]] : [])],
        build: () => buildAnimalPreview(kind, vi),
      });
    });
  }
  for (const [kind, coats] of Object.entries(BIRD_COATS)) {
    coats.forEach((c, vi) => {
      all.push({
        uid: `bird:${kind}:${vi}`,
        cat: 'animals',
        sub: 'birds',
        id: `bird/${kind}[${vi}]`,
        name: coats.length > 1 ? `${titleCase(kind)} (Variant ${vi + 1})` : titleCase(kind),
        badge: 'bird',
        stats: `Scale ${c.scale ?? 1} · Wings spread`,
        desc: 'Ambient flying/perching bird.',
        kv: [['Species', titleCase(kind)], ['Variant', String(vi + 1)]],
        build: () => buildBirdPreview(kind, vi),
      });
    });
  }

  // 4. BUILDINGS & STRUCTURES (auto-discovered from ARCHI_KINDS + world.js / gen.js structures)
  for (const [kind, cfg] of Object.entries(ARCHI_KINDS)) {
    const isWater = kind === 'watermill' || kind === 'stilthouse' || kind === 'boathouse';
    all.push({
      uid: `bldg:archi:${kind}`,
      cat: 'buildings',
      sub: 'archi',
      id: `archi/${kind}`,
      name: titleCase(kind),
      archi: true,
      badge: cfg.enter ? 'enterable' : 'exterior',
      stats: `${cfg.size[0]}–${cfg.size[1]}m × ${cfg.size[2]}–${cfg.size[3]}m`,
      desc: 'Procedural architectural building (switch Biome Style above to inspect variants).',
      kv: [['Kind', kind], ['Width', `${cfg.size[0]}–${cfg.size[1]} m`], ['Depth', `${cfg.size[2]}–${cfg.size[3]} m`], ['Enterable', cfg.enter ? 'Yes' : 'No']],
      build: (opts = {}) => buildWorldStructure(({ style }) => {
        archiBuilding(kind, 0, 0, 0, isWater ? 0.8 : 0, { style, r: rng(404 + kind.charCodeAt(0) * 19), enter: true });
      }, { flatY: isWater ? 0.8 : 0, style: opts.style || state.style }),
    });
  }

  const HERALD = [[0.58, 0.12, 0.1], [0.85, 0.72, 0.25]];
  const STANDALONE = [
    ['windmill', 'Windmill Tower', 'landmarks', '3-level hollow tower + rotating sails', () => buildWorldStructure(() => windmill(0, 0))],
    ['watchtower', 'Watchtower & Camp', 'landmarks', '12-sided stone tower + tents + campfire', () => buildWorldStructure(() => watchtower(0, 0, 'Watchtower'), { flatY: 0 })],
    ['church', 'Parish Church', 'landmarks', '12×26m stone nave + 20m bell tower', () => buildWorldStructure(() => church(0, 0, { ry: 0, w: 12, d: 26, H: 9, tw: 7, th: 20, y: 0 }))],
    ['chapel_legacy', 'Stone Chapel', 'landmarks', 'Wayside stone chapel with belfry', () => buildWorldStructure(() => chapel(0, 0, 0))],
    ['abbey', 'Walled Abbey', 'landmarks', 'Full cloistered abbey complex', () => buildWorldStructure(() => { for (const _ of buildSite({ kind: 'abbey', id: 'cat:abbey', x: 0, z: 0, h: 0, name: 'Abbey' })); })],
    ['castle', 'Hilltop Castle', 'landmarks', 'Full outer wall, gatehouse, inner ward & keep', () => buildWorldStructure(() => { for (const _ of buildSite({ kind: 'castle', id: 'cat:castle', x: 0, z: 0, h: 20, name: 'Castle', boss: 'Warden' })); }, { flatY: 20 })],
    ['townHall', 'Town Hall', 'landmarks', 'Grand civic hall with banners', () => buildWorldStructure(() => townHall(0, 0, 0, HERALD))],
    ['marketHall', 'Covered Market Hall', 'landmarks', 'Open timber-framed market hall', () => buildWorldStructure(() => marketHall(0, 0, 0))],
    ['manor', 'Lord\'s Manor', 'landmarks', 'Stone & timber manor house', () => buildWorldStructure(() => manor(0, 0, 0, HERALD))],
    ['townGranary', 'Stone Granary', 'landmarks', 'Large fortified town granary', () => buildWorldStructure(() => granary(0, 0, 0))],
    ['stables', 'Timber Stables', 'landmarks', 'Open-stall livery stables', () => buildWorldStructure(() => stables(0, 0, 0, 0))],
    ['smithy', 'Open Smithy Forge', 'landmarks', 'Timber forge with hearth & anvil', () => buildWorldStructure(() => smithy(0, 0))],
    ['barn', 'Timber Barn', 'landmarks', '16×10m farm barn', () => buildWorldStructure(() => barn(0, 0, 0))],
    ['bridge', 'Stone River Bridge', 'landmarks', 'Arched bridge with timber railings', () => buildWorldStructure(() => bridge(-9, 0, 9, 0), { flatY: -1.2 })],
    ['graveyard', 'Walled Graveyard', 'landmarks', '40×32m cemetery, ruined chapel & mausoleum', () => buildWorldStructure(() => graveyard(0, 0, 'Graveyard'))],
    ['ruin', 'Stone Ruins', 'landmarks', 'Collapsed medieval masonry walls', () => buildWorldStructure(() => { for (const _ of buildSite({ kind: 'ruin', id: 'cat:ruin', x: 0, z: 0, h: 0, name: 'Ruin' })); })],
    ['stones', 'Standing Stone Circle', 'landmarks', 'Ancient megalith ring', () => buildWorldStructure(() => { for (const _ of buildSite({ kind: 'stones', id: 'cat:stones', x: 0, z: 0, h: 0, name: 'Stones' })); })],
    ['mstall', 'Market Stall', 'props', 'Striped awning market stall', () => buildWorldStructure(() => mstall(0, 0, 0, 0, false, HERALD[0], 0))],
    ['fountain', 'Town Fountain', 'props', 'Carved stone plaza fountain', () => buildWorldStructure(() => fountain(0, 0, 0))],
    ['maypole', 'Village Maypole', 'props', 'Ribboned timber pole', () => buildWorldStructure(() => maypole(0, 0, 0))],
    ['marketCross', 'Market Cross', 'props', 'Stepped stone plaza cross', () => buildWorldStructure(() => marketCross(0, 0, 0))],
    ['well', 'Stone Well', 'props', 'Roofed village water well', () => buildWorldStructure(() => well(0, 0, 0))],
    ['cookingPot', 'Town Cooking Pot', 'props', 'Cauldron over stone firepit', () => buildWorldStructure(() => cookingPot(0, 0, 0))],
    ['brazier', 'Iron Brazier', 'props', 'Standing fire brazier', () => buildWorldStructure(() => brazier(0, 0, 0))],
    ['tent', 'Traveller\'s Tent', 'props', 'Canvas A-frame camp tent', () => buildWorldStructure(() => tent(0, 0, 0, false))],
    ['campfire', 'Campfire Ring', 'props', 'Stone-ringed campfire', () => buildWorldStructure(() => campfire(0, 0))],
    ['shrine', 'Wayside Shrine', 'props', 'Roadside stone shrine', () => buildWorldStructure(() => shrine(0, 0))],
    ['cart', 'Wooden Cart', 'props', 'Two-wheeled farm cart', () => buildWorldStructure(() => cart(0, 0, 0, 0))],
    ['minecart', 'Ore Minecart', 'props', 'Iron-banded minecart loaded with ore', () => buildWorldStructure(() => minecart(0, 0, 0, 0, true, 1))],
    ['pillory', 'Wooden Pillory', 'props', 'Town square stocks', () => buildWorldStructure(() => pillory(0, 0, 0, 0))],
    ['gibbet', 'Iron Gibbet', 'props', 'Crossroads hanging cage', () => buildWorldStructure(() => gibbet(0, 0, 0))],
    ['noticeBoard', 'Notice Board', 'props', 'Posted town notice board', () => buildWorldStructure(() => noticeBoard(0, 0, 0, 0))],
    ['coop', 'Chicken Coop', 'props', 'Timber hen coop', () => buildWorldStructure(() => coop(0, 0, 0, 0))],
    ['trough', 'Water Trough', 'props', 'Timber livestock trough', () => buildWorldStructure(() => trough(0, 0, 0, 0))],
    ['bench', 'Wooden Bench', 'props', 'Plank plaza bench', () => buildWorldStructure(() => bench(0, 0, 0, 0))],
    ['woodpile', 'Stacked Woodpile', 'props', 'Split firewood stack', () => buildWorldStructure(() => woodpile(0, 0, 0, 0))],
    ['beehive', 'Woven Beehive', 'props', 'Straw skep beehive', () => buildWorldStructure(() => beehive(0, 0, 0))],
    ['hayPile', 'Haystack', 'props', 'Conical harvest haystack', () => buildWorldStructure(() => hayPile(0, 0, 0))],
    ['logs', 'Felled Logs', 'props', 'Timber log pile', () => buildWorldStructure(() => logs(0, 0, 0, 0))],
    ['standingStone', 'Standing Stone', 'props', 'Carved solitary monolith', () => buildWorldStructure(() => standingStone(0, 0, 0, 1.2))],
    ['bannerPole', 'Heraldic Banner', 'props', 'City banner standard', () => buildWorldStructure(() => bannerPole(0, 0, 0, 0, HERALD))],
    ['field_wheat', 'Wheat Crop Field', 'props', '8×6m swaying wheat patch', () => buildWorldStructure(() => field(0, 0, 8, 6, 0, 'wheat'))],
    ['shortcut_lift', 'Dungeon Shortcut Lift', 'props', 'Unlockable iron counterweighted lift', () => { const s = buildShortcutMesh('lift', true); return { root: s.grp, showFloor: true, disposeGeos: true, cleanup: () => s.lampMat?.dispose() }; }],
    ['shortcut_hoist', 'Mine Shortcut Hoist', 'props', 'Unlockable timber mine-shaft hoist', () => { const s = buildShortcutMesh('hoist', true); return { root: s.grp, showFloor: true, disposeGeos: true, cleanup: () => s.lampMat?.dispose() }; }],
    ['shortcut_rope', 'Cave Rope Hoist', 'props', 'Unlockable cave pulley hoist', () => { const s = buildShortcutMesh('rope', true); return { root: s.grp, showFloor: true, disposeGeos: true, cleanup: () => s.lampMat?.dispose() }; }],
  ];
  for (const [id, name, sub, desc, build] of STANDALONE) {
    all.push({
      uid: `bldg:world:${id}`, cat: 'buildings', sub, id, name,
      badge: sub === 'landmarks' ? 'landmark' : 'structure',
      stats: desc, desc, kv: [['Type', sub], ['ID', id]], build,
    });
  }

  // 5. TREES, SHRUBS & FLORA (auto-discovered from TREES.kinds + plantGeos)
  const SHRUB_SPECIES = new Set(['bush', 'berry', 'gorse', 'heather', 'bramble', 'ferncluster', 'cattail', 'hedgerow', 'mosslog']);
  for (const [species, variants] of Object.entries(state.TREES.kinds)) {
    const isShrub = SHRUB_SPECIES.has(species);
    variants.forEach((v, idx) => {
      const parts = state.TREES.geo[v];
      if (!parts) return;
      all.push({
        uid: `flora:${v}`,
        cat: 'flora',
        sub: isShrub ? 'shrubs' : 'trees',
        id: v,
        name: variants.length > 1 ? `${titleCase(species)} (Variant ${idx + 1})` : titleCase(species),
        badge: isShrub ? 'shrub/flora' : 'tree',
        stats: `${parts.solid ? 'Solid mesh' : ''}${parts.solid && parts.cards ? ' + ' : ''}${parts.cards ? 'Foliage cards' : ''}`,
        desc: isShrub ? 'Ground shrub / undergrowth flora.' : `${titleCase(species)} tree species.`,
        kv: [['Species', titleCase(species)], ['Variant ID', v], ['Layers', `${parts.solid ? 'Wood/Solid' : ''}${parts.solid && parts.cards ? ' + ' : ''}${parts.cards ? 'Leaf Cards' : ''}`]],
        build: () => buildFloraPreview(v),
      });
    });
  }
  for (const [key, label] of [['rock', 'Field Boulder'], ['flowers', 'Wildflower Clump'], ['stump', 'Felled Tree Stump']]) {
    if (!state.PLANTS[key]) continue;
    all.push({
      uid: `flora:prop:${key}`, cat: 'flora', sub: 'props', id: key, name: label,
      badge: 'prop', stats: 'World natural prop', desc: 'Procedural natural ground prop.',
      kv: [['Prop', key]], build: () => buildPlantPropPreview(key),
    });
  }

  // 6. HAIRSTYLES & BEARDS (auto-discovered from HAIRS & BEARDS)
  const PRETTY_HAIR = {
    slickback: 'Swept Back', pageboy: "Knight's Page", halfup: 'Half-Up', highponytail: 'High Ponytail',
    topknot: 'Topknot', twinbuns: 'Twin Buns', twinbraids: 'Twin Braids', sidebraid: 'Side Braid',
    crownedbraid: 'Crown Braid', vikingbraid: 'Warrior Braid', dreadlocks: 'Locs',
  };
  const PRETTY_BEARD = {
    none: 'Clean-Shaven', vandyke: 'Van Dyke', muttonchops: 'Mutton Chops',
    short: 'Short Beard', full: 'Full Beard', forked: 'Forked Beard', braided: 'Braided Beard', long: 'Long Beard',
  };
  for (const h of HAIRS) {
    const label = PRETTY_HAIR[h] || titleCase(h);
    all.push({
      uid: `hair:${h}`, cat: 'hair', sub: 'hairstyles', id: `hair/${h}`,
      name: `Hair — ${label}`, badge: 'hair', stats: '4-angle bust preview',
      desc: 'Character hairstyle with lightweight strand physics.',
      kv: [['Style', label]], hairModel: true,
      build: (opts = {}) => buildHairBust(h, 'none', opts.sex || state.hairSex),
    });
  }
  for (const b of BEARDS) {
    const label = PRETTY_BEARD[b] || titleCase(b);
    all.push({
      uid: `beard:${b}`, cat: 'hair', sub: 'beards', id: `beard/${b}`,
      name: `Beard — ${label}`, badge: 'beard', stats: '4-angle bust preview',
      desc: 'Character facial hair style.',
      kv: [['Beard', label]],
      build: () => buildHairBust('short', b, 'm'),
    });
  }

  return all;
}

// ---------------- 4-Angle Snapshot Renderer ----------------
const DEFAULT_ANGLES = [
  { label: 'Front', yaw: 0.0, pitch: 0.14 },
  { label: '3/4', yaw: 0.68, pitch: 0.18 },
  { label: 'Side', yaw: Math.PI / 2, pitch: 0.14 },
  { label: 'Back', yaw: Math.PI, pitch: 0.16 },
];

const sheetCanvas = document.createElement('canvas');
const sheetCtx = sheetCanvas.getContext('2d');

function frameCamera(cam, targetBox, yaw, pitch, zoomMul = 1.0) {
  const size = new THREE.Vector3(), center = new THREE.Vector3();
  targetBox.getSize(size);
  targetBox.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z, 0.05);
  const sphereR = Math.max(0.04, size.length() * 0.5);
  const fov = THREE.MathUtils.degToRad(cam.fov);
  const hFov = 2 * Math.atan(Math.tan(fov / 2) * cam.aspect);
  const minFov = Math.min(fov, hFov);
  const dist = (sphereR / Math.sin(minFov / 2)) * 0.92 * zoomMul;
  cam.near = Math.max(0.01, dist * 0.015);
  cam.far = Math.max(100, dist * 10 + maxDim * 4);
  cam.updateProjectionMatrix();
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  cam.position.set(
    center.x + Math.sin(yaw) * cp * dist,
    center.y + sp * dist,
    center.z + Math.cos(yaw) * cp * dist,
  );
  cam.lookAt(center);
  return { center, dist };
}

function renderEntrySheet(entry, opts = {}) {
  const tileW = opts.tileW || 280;
  const tileH = opts.tileH || 210;
  const isHiRes = !!opts.hiRes;
  renderer.setPixelRatio(1);
  renderer.setSize(tileW, tileH, false);
  studioCam.aspect = tileW / tileH;
  studioCam.updateProjectionMatrix();
  applyStudioLight(opts.light || state.light);

  holder.clear();
  const built = entry.build(opts);
  holder.add(built.root);
  const metrics = centerOnFloor(built.root, { keepY: !!built.focusBox });
  const targetBox = built.focusBox || metrics.box;
  positionFloor(metrics, built.showFloor !== false);

  const angles = built.angles || DEFAULT_ANGLES;
  sheetCanvas.width = tileW * 2;
  sheetCanvas.height = tileH * 2 + (isHiRes ? 56 : 0);
  const topOff = isHiRes ? 56 : 0;

  sheetCtx.fillStyle = '#12100d';
  sheetCtx.fillRect(0, 0, sheetCanvas.width, sheetCanvas.height);

  if (isHiRes) {
    sheetCtx.fillStyle = '#191510';
    sheetCtx.fillRect(0, 0, sheetCanvas.width, topOff);
    sheetCtx.fillStyle = '#d4ae62';
    sheetCtx.font = '600 22px Cinzel, Georgia, serif';
    sheetCtx.fillText(entry.name, 18, 28);
    sheetCtx.fillStyle = '#9c917e';
    sheetCtx.font = '13px ui-monospace, Consolas, monospace';
    sheetCtx.fillText(`${entry.id}  ·  ${metrics.size.x.toFixed(2)}×${metrics.size.y.toFixed(2)}×${metrics.size.z.toFixed(2)} m  ·  ${metrics.tris.toLocaleString()} tris`, 18, 46);
  }

  angles.forEach((a, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    frameCamera(studioCam, targetBox, a.yaw, a.pitch, 1.0);
    renderer.render(studioScene, studioCam);
    const dx = col * tileW, dy = topOff + row * tileH;
    sheetCtx.drawImage(glCanvas, dx, dy, tileW, tileH);

    // Subtle angle tag
    sheetCtx.fillStyle = 'rgba(10,8,6,0.68)';
    sheetCtx.fillRect(dx + 6, dy + tileH - 22, 62, 16);
    sheetCtx.fillStyle = '#d8ccb0';
    sheetCtx.font = '600 10px ui-monospace, Consolas, monospace';
    sheetCtx.fillText(a.label, dx + 11, dy + tileH - 10);
  });

  // Hairline cross divider
  sheetCtx.strokeStyle = 'rgba(107,90,66,0.55)';
  sheetCtx.lineWidth = 1;
  sheetCtx.beginPath();
  sheetCtx.moveTo(tileW + 0.5, topOff); sheetCtx.lineTo(tileW + 0.5, topOff + tileH * 2);
  sheetCtx.moveTo(0, topOff + tileH + 0.5); sheetCtx.lineTo(tileW * 2, topOff + tileH + 0.5);
  sheetCtx.stroke();

  const url = sheetCanvas.toDataURL(isHiRes ? 'image/png' : 'image/webp', 0.9);
  const dims = `${metrics.size.x.toFixed(2)}×${metrics.size.y.toFixed(2)}×${metrics.size.z.toFixed(2)}m`;
  const tris = metrics.tris;

  holder.clear();
  disposeTemp(built);
  return { url, dims, tris };
}

function cacheKeyFor(entry) {
  const extra = entry.archi ? `:${state.style}` : entry.hairModel ? `:${state.hairSex}` : entry.wearable ? `:${state.wear}` : '';
  return `${entry.uid}:${state.light}${extra}`;
}

// ---------------- UI Tabs, Filtering & Render Queue ----------------
const CATS = [
  { id: 'items', label: 'Items', subs: [
    ['all', 'All'], ['weapons', 'Weapons'], ['shields', 'Shields'], ['head', 'Headgear'],
    ['body', 'Body / Armor'], ['legsfeet', 'Legs & Feet'], ['cloaks', 'Cloaks'],
    ['bags', 'Bags'], ['jewelry', 'Jewelry'], ['lights', 'Lights'],
    ['consumables', 'Food & Meds'], ['tools', 'Tools & Craft'], ['maps', 'Maps & Keys'],
  ] },
  { id: 'enemies', label: 'Enemies & Bosses', subs: [
    ['all', 'All'], ['bosses', 'Bosses & Elites'], ['undead', 'Human Undead'],
    ['foes', 'Foes'], ['monsters', 'Spiders & Monsters'], ['mines', 'Mine Creatures'],
  ] },
  { id: 'animals', label: 'Animals & Birds', subs: [
    ['all', 'All'], ['wildlife', 'Wildlife'], ['predators', 'Predators'],
    ['farm', 'Livestock'], ['demi', 'Mini-Bosses'], ['birds', 'Birds'],
  ] },
  { id: 'buildings', label: 'Buildings & Structures', subs: [
    ['all', 'All'], ['archi', 'Archi Buildings (24)'], ['landmarks', 'Landmarks'], ['props', 'Village & Dungeon Props'],
  ] },
  { id: 'flora', label: 'Trees & Flora', subs: [
    ['all', 'All'], ['trees', 'Trees'], ['shrubs', 'Shrubs & Undergrowth'], ['props', 'Natural Props'],
  ] },
  { id: 'hair', label: 'Hair & Beards', subs: [
    ['all', 'All'], ['hairstyles', 'Hairstyles'], ['beards', 'Beards'],
  ] },
];

const cardEls = new Map();
let observer = null;

function buildTabsUI() {
  const ct = $('catTabs'); ct.innerHTML = '';
  for (const c of CATS) {
    const cnt = state.entries.filter((e) => e.cat === c.id).length;
    const b = document.createElement('button');
    b.className = 'tab' + (state.cat === c.id ? ' on' : '');
    b.innerHTML = `${c.label}<em>${cnt}</em>`;
    b.onclick = () => { state.cat = c.id; state.sub = 'all'; syncControls(); renderGrid(); };
    ct.append(b);
  }
  const st = $('selStyle'), ms = $('mStyle');
  if (!st.options.length) {
    for (const k of Object.keys(ARCHI_STYLES)) {
      const o1 = new Option('Style: ' + titleCase(k), k);
      const o2 = new Option(titleCase(k), k);
      st.add(o1); ms.add(o2);
    }
    st.value = state.style; ms.value = state.style;
  }
}

function syncControls() {
  for (const [i, b] of [...$('catTabs').children].entries()) b.classList.toggle('on', CATS[i].id === state.cat);
  const catDef = CATS.find((c) => c.id === state.cat);
  const st = $('subTabs'); st.innerHTML = '';
  for (const [sid, slabel] of catDef.subs) {
    const b = document.createElement('button');
    b.className = 'subtab' + (state.sub === sid ? ' on' : '');
    b.textContent = slabel;
    b.onclick = () => { state.sub = sid; syncControls(); renderGrid(); };
    st.append(b);
  }
  $('selStyle').classList.toggle('hide', state.cat !== 'buildings');
  $('selWear').classList.toggle('hide', state.cat !== 'items');
  $('selSex').classList.toggle('hide', state.cat !== 'hair' || state.sub === 'beards');
}

function updateProgress() {
  const total = state.filtered.length;
  let done = 0;
  for (const e of state.filtered) if (state.cache.has(cacheKeyFor(e))) done++;
  $('statCount').innerHTML = `Showing <b>${total}</b> / ${state.entries.length} total assets`;
  $('statRender').textContent = total ? `Rendered ${done}/${total}` : '';
  $('progBar').style.width = total ? `${Math.round(done / total * 100)}%` : '0%';
}

function paintCard(entry, card) {
  const hit = state.cache.get(cacheKeyFor(entry));
  const box = card.querySelector('.shot-box');
  if (!hit) return;
  if (hit.err) {
    box.innerHTML = `<div class="shot-err">Render error:<br>${hit.err}</div>`;
    return;
  }
  box.innerHTML = `<img src="${hit.url}" alt="${entry.name}" loading="lazy"><span class="badge-tl">${entry.badge}</span><span class="badge-tr">${hit.dims} · ${hit.tris.toLocaleString()}t</span>`;
}

function enqueue(entry, front = false) {
  const key = cacheKeyFor(entry);
  if (state.cache.has(key)) return;
  if (state.queue.some((q) => q.uid === entry.uid)) return;
  if (front) state.queue.unshift(entry); else state.queue.push(entry);
  if (!state.rendering) pumpQueue();
}

function pumpQueue() {
  if (modalState.open) { state.rendering = false; return; } // pause background batch while 360° modal is active
  if (!state.queue.length) { state.rendering = false; updateProgress(); return; }
  state.rendering = true;
  requestAnimationFrame(() => {
    if (modalState.open) { state.rendering = false; return; }
    const entry = state.queue.shift();
    if (entry) {
      const key = cacheKeyFor(entry);
      if (!state.cache.has(key)) {
        try {
          const res = renderEntrySheet(entry);
          state.cache.set(key, res);
        } catch (err) {
          console.error('Catalog render failed for', entry.uid, err);
          state.cache.set(key, { err: err?.message || String(err) });
        }
        const card = cardEls.get(entry.uid);
        if (card) paintCard(entry, card);
      }
    }
    updateProgress();
    pumpQueue();
  });
}

function renderGrid() {
  const q = state.search.trim().toLowerCase();
  state.filtered = state.entries.filter((e) => {
    if (e.cat !== state.cat) return false;
    if (state.sub !== 'all' && e.sub !== state.sub) return false;
    if (q) {
      const hay = `${e.name} ${e.id} ${e.badge} ${e.stats} ${e.desc}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  state.queue.length = 0;
  cardEls.clear();
  if (observer) observer.disconnect();

  const grid = $('grid');
  grid.innerHTML = '';
  $('emptyMsg').classList.toggle('hide', state.filtered.length > 0);

  observer = new IntersectionObserver((entries) => {
    for (const io of entries) {
      if (!io.isIntersecting) continue;
      const uid = io.target.dataset.uid;
      const entry = state.filtered.find((e) => e.uid === uid);
      if (entry) enqueue(entry, true);
    }
  }, { rootMargin: '240px 0px' });

  const frag = document.createDocumentFragment();
  for (const entry of state.filtered) {
    const card = document.createElement('article');
    card.className = 'card' + (entry.rarity ? ` r-${entry.rarity}` : '');
    card.dataset.uid = entry.uid;
    card.innerHTML = `
      <div class="shot-box"><div class="shot-placeholder">Rendering 4 angles&hellip;</div><span class="badge-tl">${entry.badge}</span></div>
      <div class="meta">
        <div class="meta-head">
          <h3 class="${entry.rarity ? `r-${entry.rarity}` : ''}">${entry.name}</h3>
          <code>${entry.id}</code>
        </div>
        ${entry.stats ? `<div class="stats">${entry.stats}</div>` : ''}
        ${entry.desc ? `<div class="desc">${entry.desc}</div>` : ''}
      </div>
    `;
    card.onclick = () => openModal(entry);
    cardEls.set(entry.uid, card);
    if (state.cache.has(cacheKeyFor(entry))) paintCard(entry, card);
    else observer.observe(card);
    frag.append(card);
  }
  grid.append(frag);
  updateProgress();
}

// ---------------- Interactive 360° Turntable Modal ----------------
const modalState = {
  open: false,
  entry: null,
  built: null,
  metrics: null,
  targetBox: null,
  yaw: 0.68,
  pitch: 0.22,
  zoom: 1.0,
  spin: false,
  wire: false,
  floor: true,
  drag: false,
  lastX: 0,
  lastY: 0,
  raf: 0,
  light: 'day',
  wear: 'mannequin-m',
  style: 'village',
};

function setWireframe(root, on) {
  if (!root) return;
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) m.wireframe = !!on;
  });
}

function rebuildModalMesh() {
  if (!modalState.entry) return;
  if (modalState.built) {
    setWireframe(modalState.built.root, false);
    holder.clear();
    disposeTemp(modalState.built);
    modalState.built = null;
  }
  applyStudioLight(modalState.light);
  const opts = { light: modalState.light, sex: modalState.wear === 'mannequin-f' ? 'f' : 'm', style: modalState.style, wear: modalState.wear };
  const built = modalState.entry.build(opts);
  holder.add(built.root);
  const metrics = centerOnFloor(built.root, { keepY: !!built.focusBox });
  modalState.built = built;
  modalState.metrics = metrics;
  modalState.targetBox = built.focusBox || metrics.box;
  positionFloor(metrics, modalState.floor && built.showFloor !== false);
  setWireframe(built.root, modalState.wire);

  // Fill inspector stats
  const kv = [
    ...modalState.entry.kv,
    ['Dimensions', `${metrics.size.x.toFixed(2)} × ${metrics.size.y.toFixed(2)} × ${metrics.size.z.toFixed(2)} m`],
    ['Triangles', metrics.tris.toLocaleString()],
  ];
  $('mStats').innerHTML = kv.map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('');
}

function modalLoop() {
  if (!modalState.open) return;
  modalState.raf = requestAnimationFrame(modalLoop);
  if (modalState.spin && !modalState.drag) modalState.yaw += 0.012;
  const view = $('mView');
  const w = Math.max(100, view.clientWidth), h = Math.max(100, view.clientHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (glCanvas.width !== Math.round(w * dpr) || glCanvas.height !== Math.round(h * dpr)) {
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
  }
  studioCam.aspect = w / h;
  frameCamera(studioCam, modalState.targetBox, modalState.yaw, modalState.pitch, modalState.zoom);
  renderer.render(studioScene, studioCam);
}

function openModal(entry) {
  modalState.open = true;
  modalState.entry = entry;
  modalState.yaw = 0.68;
  modalState.pitch = 0.22;
  modalState.zoom = 1.0;
  modalState.spin = false;
  modalState.wire = false;
  modalState.floor = true;
  modalState.light = state.light;
  modalState.wear = entry.hairModel ? (state.hairSex === 'f' ? 'mannequin-f' : 'mannequin-m') : state.wear;
  modalState.style = state.style;

  $('mTitle').textContent = entry.name;
  $('mCode').textContent = `${entry.cat} · ${entry.id}`;
  $('mDesc').textContent = entry.desc || '';
  $('mDesc').classList.toggle('hide', !entry.desc);
  $('mLight').value = modalState.light;
  const meshOpt = $('mSex').querySelector('option[value="mesh"]');
  if (meshOpt) { meshOpt.hidden = !entry.wearable; meshOpt.disabled = !entry.wearable; }
  $('mSex').value = modalState.wear;
  $('mStyle').value = modalState.style;
  $('mSexRow').classList.toggle('hide', !entry.wearable && !entry.hairModel);
  $('mStyleRow').classList.toggle('hide', !entry.archi);
  $('mSpin').textContent = 'Auto-Spin: Off';
  $('mWire').textContent = 'Wireframe: Off';
  $('mGrid').textContent = 'Floor: On';

  const view = $('mView');
  if (glCanvas.parentElement !== view) view.prepend(glCanvas);
  $('modal').classList.remove('hide');
  rebuildModalMesh();
  cancelAnimationFrame(modalState.raf);
  modalLoop();
}

function closeModal() {
  if (!modalState.open) return;
  modalState.open = false;
  cancelAnimationFrame(modalState.raf);
  if (modalState.built) {
    setWireframe(modalState.built.root, false);
    holder.clear();
    disposeTemp(modalState.built);
    modalState.built = null;
  }
  if (glCanvas.parentElement) glCanvas.parentElement.removeChild(glCanvas);
  $('modal').classList.add('hide');
  if (state.queue.length) pumpQueue();
}

function downloadDataUrl(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}

// ---------------- Wire Modal & Global Controls ----------------
function wireEvents() {
  $('searchBox').addEventListener('input', (e) => { state.search = e.target.value; renderGrid(); });
  $('selLight').addEventListener('change', (e) => { state.light = e.target.value; renderGrid(); });
  $('selStyle').addEventListener('change', (e) => { state.style = e.target.value; renderGrid(); });
  $('selWear').addEventListener('change', (e) => { state.wear = e.target.value; renderGrid(); });
  $('selSex').addEventListener('change', (e) => { state.hairSex = e.target.value; renderGrid(); });
  $('btnRenderAll').addEventListener('click', () => { for (const e of state.filtered) enqueue(e, false); });
  $('btnRerender').addEventListener('click', () => {
    for (const e of state.filtered) state.cache.delete(cacheKeyFor(e));
    renderGrid();
  });

  // Modal controls
  $('mClose').onclick = closeModal;
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeModal(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && modalState.open) closeModal(); });

  const view = $('mView');
  view.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.mbar')) return;
    modalState.drag = true; modalState.lastX = e.clientX; modalState.lastY = e.clientY;
    view.setPointerCapture?.(e.pointerId);
  });
  view.addEventListener('pointermove', (e) => {
    if (!modalState.drag) return;
    const dx = e.clientX - modalState.lastX, dy = e.clientY - modalState.lastY;
    modalState.lastX = e.clientX; modalState.lastY = e.clientY;
    modalState.yaw -= dx * 0.011;
    modalState.pitch = THREE.MathUtils.clamp(modalState.pitch + dy * 0.009, -0.75, 1.35);
  });
  const endDrag = () => { modalState.drag = false; };
  view.addEventListener('pointerup', endDrag);
  view.addEventListener('pointercancel', endDrag);
  view.addEventListener('wheel', (e) => {
    e.preventDefault();
    modalState.zoom = THREE.MathUtils.clamp(modalState.zoom * (e.deltaY > 0 ? 1.08 : 0.92), 0.35, 3.0);
  }, { passive: false });

  for (const b of document.querySelectorAll('.mbar [data-ang]')) {
    b.onclick = () => { modalState.yaw = parseFloat(b.dataset.ang); modalState.pitch = 0.18; modalState.zoom = 1.0; };
  }
  const topB = document.querySelector('.mbar [data-top]');
  if (topB) topB.onclick = () => { modalState.yaw = 0.65; modalState.pitch = 0.72; modalState.zoom = 1.05; };
  $('mSpin').onclick = () => { modalState.spin = !modalState.spin; $('mSpin').textContent = 'Auto-Spin: ' + (modalState.spin ? 'On' : 'Off'); };
  $('mWire').onclick = () => { modalState.wire = !modalState.wire; $('mWire').textContent = 'Wireframe: ' + (modalState.wire ? 'On' : 'Off'); setWireframe(modalState.built?.root, modalState.wire); };
  $('mGrid').onclick = () => { modalState.floor = !modalState.floor; $('mGrid').textContent = 'Floor: ' + (modalState.floor ? 'On' : 'Off'); if (modalState.metrics) positionFloor(modalState.metrics, modalState.floor && modalState.built?.showFloor !== false); };
  $('mLight').onchange = (e) => { modalState.light = e.target.value; applyStudioLight(modalState.light); };
  $('mSex').onchange = (e) => { modalState.wear = e.target.value; rebuildModalMesh(); };
  $('mStyle').onchange = (e) => { modalState.style = e.target.value; rebuildModalMesh(); };

  $('mDlStrip').onclick = () => {
    if (!modalState.entry) return;
    const wasOpen = modalState.open;
    const entry = modalState.entry;
    // Temporarily render hi-res 4-angle sheet, then restore turntable mesh
    setWireframe(modalState.built?.root, false);
    holder.clear();
    disposeTemp(modalState.built);
    modalState.built = null;
    const res = renderEntrySheet(entry, { tileW: 600, tileH: 450, hiRes: true, light: modalState.light, sex: modalState.wear === 'mannequin-f' ? 'f' : 'm', style: modalState.style, wear: modalState.wear });
    downloadDataUrl(res.url, `blightwick_${entry.id.replace(/[^\w-]+/g, '_')}_4angle.png`);
    if (wasOpen) rebuildModalMesh();
  };
  $('mDlShot').onclick = () => {
    if (!modalState.entry) return;
    renderer.render(studioScene, studioCam);
    downloadDataUrl(glCanvas.toDataURL('image/png'), `blightwick_${modalState.entry.id.replace(/[^\w-]+/g, '_')}.png`);
  };
}

// ---------------- Boot ----------------
async function boot() {
  const msg = (t) => { $('bootMsg').textContent = t; };
  try {
    // Initialize shared renderer (with preserveDrawingBuffer so PNG exports & drawImage always capture crisp frames)
    initRenderer(glCanvas);
    renderer.shadowMap.enabled = false;

    msg('Loading textures, character rigs, animals, and trees…');
    const [, , , trees] = await Promise.all([
      loadGfxAssets(),
      loadChars(),
      loadAnimals(),
      loadTrees(),
    ]);
    state.TREES = trees;
    makeTextures();
    state.PLANTS = plantGeos();

    msg('Loading monster skeletons and shaders…');
    await loadMonsterAssets();
    try { getMineMat().uniforms.uSunMul.value = 1.0; } catch (e) {}

    applyStudioLight(state.light);

    msg('Discovering all items, enemies, structures, and flora…');
    state.entries = discoverAllEntries();

    buildTabsUI();
    syncControls();
    wireEvents();
    renderGrid();

    $('bootOverlay').classList.add('hide');
  } catch (err) {
    console.error('Visual Catalog boot error:', err);
    $('bootMsg').textContent = 'Boot error: ' + (err?.message || String(err));
    $('bootMsg').style.color = '#e88b72';
  }
}

boot();
