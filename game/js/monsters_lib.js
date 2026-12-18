// Shared pieces for the big monsters: the Blender-built meshes, skinned rigs, a little 2-bone IK,
// particles (fire, ichor, bark chips), static lair dressing, webs, loot and the bits of player state we nudge.
import { THREE, G, clamp, rng, fetchBin } from './core.js';
import { psx, MATS, scene, toTex, camera, U } from './gfx.js';
import { W, groundH, moveCircle, isWater, holeAt, inCaveAt } from './world.js';
import { P } from './player.js';
import { mkItem, addTo, rollItem } from './items.js';

export const AS = {};
export let MAT = null, MAT_T = null;

// ---------------- assets ----------------
let _loadPromise = null;
export async function loadAssets() {
  if (MAT) return;
  if (_loadPromise) return _loadPromise;
  _loadPromise = (async () => {
    const [j, bin] = await Promise.all([fetch('chars/monsters.json').then((r) => r.json()), fetchBin('chars/monsters.bin')]);
    const T = { float32: Float32Array, uint8: Uint8Array, uint16: Uint16Array };
    for (const [name, e] of Object.entries(j.meshes)) {
      const a = { name, count: e.count, bones: e.bones, extra: e.extra, zones: j.zones };
      for (const k of ['pos', 'uv', 'src', 'index', 'zone', 'layer', 'ao', 'si', 'sw']) a[k] = new T[e[k][2]](bin, e[k][0], e[k][1]);
      // smooth normals across uv seams: accumulate per source vertex
      const n = a.count, P3 = a.pos, I = a.index; let ms = 0; for (let i = 0; i < n; i++) ms = Math.max(ms, a.src[i]);
      const acc = new Float32Array((ms + 1) * 3);
      for (let t = 0; t < I.length; t += 3) {
        const i0 = I[t] * 3, i1 = I[t + 1] * 3, i2 = I[t + 2] * 3;
        const ux = P3[i1] - P3[i0], uy = P3[i1 + 1] - P3[i0 + 1], uz = P3[i1 + 2] - P3[i0 + 2], vx = P3[i2] - P3[i0], vy = P3[i2 + 1] - P3[i0 + 1], vz = P3[i2 + 2] - P3[i0 + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (const k of [I[t], I[t + 1], I[t + 2]]) { const s = a.src[k] * 3; acc[s] += nx; acc[s + 1] += ny; acc[s + 2] += nz; }
      }
      const N = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { const s = a.src[i] * 3, l = Math.hypot(acc[s], acc[s + 1], acc[s + 2]) || 1; N[i * 3] = acc[s] / l; N[i * 3 + 1] = acc[s + 1] / l; N[i * 3 + 2] = acc[s + 2] / l; }
      a.nrm = N;
      AS[name] = a;
    }
    MAT = psx(null, { atlas: true, norm: 0.9 });
    MAT_T = psx(null, { atlas: true, side: THREE.DoubleSide, transl: 0.55, norm: 0.4 });
    initFx(); initWebs();
  })();
  try { await _loadPromise; } finally { if (!MAT) _loadPromise = null; }
}

// vertex colour per vertex: fn(zone, x, y, z, nx, ny, nz, ao) -> [r, g, b, a]
export function makeGeo(name, fn, remap = {}) {
  const a = AS[name], n = a.count, g = new THREE.BufferGeometry();
  const col = new Float32Array(n * 4), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), aT = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const c = fn(a.zones[a.zone[i]], a.pos[i * 3], a.pos[i * 3 + 1], a.pos[i * 3 + 2], a.nrm[i * 3], a.nrm[i * 3 + 1], a.nrm[i * 3 + 2], a.ao[i] / 255);
    col.set(c, i * 4); aT[i] = remap[a.layer[i]] ?? a.layer[i];
    for (let k = 0; k < 4; k++) { si[i * 4 + k] = a.si[i * 4 + k]; sw[i * 4 + k] = a.sw[i * 4 + k] / 255; }
  }
  g.setAttribute('position', new THREE.BufferAttribute(a.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(a.nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(a.uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setIndex(new THREE.BufferAttribute(a.index, 1));
  g.computeBoundingSphere();
  return g;
}
export const ns = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); };
export const vn = (x, y, z) => { // smooth-ish value noise
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(ns(xi, yi, zi), ns(xi + 1, yi, zi), u), L(ns(xi, yi + 1, zi), ns(xi + 1, yi + 1, zi), u), v), L(L(ns(xi, yi, zi + 1), ns(xi + 1, yi, zi + 1), u), L(ns(xi, yi + 1, zi + 1), ns(xi + 1, yi + 1, zi + 1), u), v), w);
};

// ---------------- rigs ----------------
export function makeRig(name, geo, scale, mat = MAT) {
  const A = AS[name], bones = [], b = {}, rest = {};
  for (const [n, par, p] of A.bones) {
    const bone = new THREE.Bone(); bone.name = n; rest[n] = new THREE.Vector3(...p);
    const pp = par ? rest[par] : new THREE.Vector3();
    bone.position.set(p[0] - pp.x, p[1] - pp.y, p[2] - pp.z); bone.userData.rest = bone.position.clone();
    if (par) b[par].add(bone); bones.push(bone); b[n] = bone;
  }
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.add(bones[0]); mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones));
  mesh.frustumCulled = false; mesh.scale.setScalar(scale);
  scene.add(mesh);
  const rig = { mesh, bones, b, rest, scale, extra: [], dispose() { scene.remove(mesh); for (const e of rig.extra) { e.parent?.remove(e); } mesh.skeleton.dispose(); } };
  return rig;
}
export function resetPose(rig) { for (const bn of rig.bones) { bn.position.copy(bn.userData.rest); bn.quaternion.identity(); } }

// 2-bone IK in the parent's frame (rest pose has identity rotations). h: hip, d1/d2 rest unit dirs, L1/L2 lengths,
// T: target, pole: bend direction. Writes the quaternions of bone A and bone B.
const _D = new THREE.Vector3(), _Pp = new THREE.Vector3(), _K = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3(), _qi = new THREE.Quaternion();
export function ik2(boneA, boneB, h, d1, d2, L1, L2, T, pole) {
  _D.subVectors(T, h); let dist = _D.length(); if (dist < 1e-4) { _D.set(0, -1, 0); dist = 1e-4; }
  _D.multiplyScalar(1 / dist); dist = clamp(dist, Math.abs(L1 - L2) + 0.01, L1 + L2 - 0.002);
  const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist), hh = Math.sqrt(Math.max(L1 * L1 - a * a, 0));
  _Pp.copy(pole).addScaledVector(_D, -pole.dot(_D)); if (_Pp.lengthSq() < 1e-6) _Pp.set(0, 1, 0).addScaledVector(_D, -_D.y); _Pp.normalize();
  _K.copy(h).addScaledVector(_D, a).addScaledVector(_Pp, hh);
  _u.subVectors(_K, h).normalize(); boneA.quaternion.setFromUnitVectors(d1, _u);
  _v.copy(h).addScaledVector(_D, dist).sub(_K).normalize();
  _qi.copy(boneA.quaternion).invert(); _v.applyQuaternion(_qi); boneB.quaternion.setFromUnitVectors(d2, _v);
  return _K;
}

// ---------------- steering ----------------
const _ref = { x: 0, z: 0 };
export function step(f, vx, vz, dt, rad, h = 1.5) {
  const ox = f.pos.x, oz = f.pos.z;
  const nx = ox + vx * dt, nz = oz + vz * dt;
  if (isWater(nx, nz) && !inCaveAt(ox, oz, f.y)) return false;
  f.pos.x = nx; f.pos.z = nz;
  _ref.x = ox; _ref.z = oz;
  moveCircle(f.pos, rad, f.y, h, _ref);
  // (no clamp to a playable square: the world is endless, and lairs lie wherever the start's country puts them)
  return Math.hypot(f.pos.x - ox, f.pos.z - oz) > Math.hypot(vx, vz) * dt * 0.35;
}
// keep the player outside a big body (y/maxDy prevent surface forcefields over underground lairs)
export function shove(x, z, r, y = null, maxDy = 2.8) {
  if (y != null && Math.abs(P.y - y) > maxDy) return;
  const dx = P.pos.x - x, dz = P.pos.z - z, d = Math.hypot(dx, dz);
  if (d < r && d > 1e-3) {
    _ref.x = P.pos.x; _ref.z = P.pos.z;
    P.pos.x = x + dx / d * r; P.pos.z = z + dz / d * r;
    moveCircle(P.pos, 0.36, P.y, 1.75, _ref);
  }
}
export const flat = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

// ---------------- webbed: slows the player by pulling each frame's travel back ----------------
const web = { t: 0, lx: 0, lz: 0, mesh: null };
export function webPlayer(t) { web.t = Math.max(web.t, t); web.lx = P.pos.x; web.lz = P.pos.z; }
export function clearWeb() { web.t = 0; if (web.mesh) web.mesh.visible = false; }
export function updateWebbed(dt) {
  if (!web.mesh) {
    if (!WEBMAT) return;
    const g = addWhite(new THREE.PlaneGeometry(1.6, 1.6));
    web.mesh = new THREE.Group();
    for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(g, WEBMAT); m.rotation.y = i * Math.PI / 3; m.position.y = 0.7; m.userData.noCast = true; web.mesh.add(m); }
    web.mesh.visible = false; scene.add(web.mesh);
  }
  if (web.t > 0 && !P.dead) {
    if (flat(P.pos.x, P.pos.z, web.lx, web.lz) > 4.0) { web.t = 0; web.lx = P.pos.x; web.lz = P.pos.z; web.mesh.visible = false; return; }
    web.t -= dt * (P.state === 'roll' || P.state === 'backstep' ? 2.5 : 1);
    if (web.t <= 0) { web.t = 0; web.mesh.visible = false; return; }
    _ref.x = web.lx; _ref.z = web.lz;
    const k = 0.42; P.pos.x = web.lx + (P.pos.x - web.lx) * k; P.pos.z = web.lz + (P.pos.z - web.lz) * k;
    moveCircle(P.pos, 0.36, P.y, 1.75, _ref);
    web.lx = P.pos.x; web.lz = P.pos.z;
    web.mesh.visible = true; web.mesh.position.set(P.pos.x, P.y, P.pos.z); const s = 0.6 + 0.4 * clamp(web.t, 0, 1); web.mesh.scale.set(s, 1.2 * s, s);
  } else { web.t = 0; web.mesh.visible = false; }
}

// ---------------- particles ----------------
class Parts {
  constructor(n, additive, gravity) {
    this.n = n; this.i = 0; this.grav = gravity; this.p = []; this.hasActive = false;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3).fill(-999); this.col = new Float32Array(n * 3); this.sz = new Float32Array(n); this.al = new Float32Array(n);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aC', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aS', new THREE.BufferAttribute(this.sz, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(this.al, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uFog: U.uFog, uFogCol: U.uFogCol, uScale: { value: 420 } },
      vertexShader: `attribute vec3 aC; attribute float aS; attribute float aA; uniform float uScale; uniform vec2 uFog; varying vec3 vC; varying float vA; varying float vFog;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aS * uScale / max(0.3, -mv.z); vC = aC; vA = aA; vFog = clamp((length(mv.xyz) - uFog.x) / (uFog.y - uFog.x), 0.0, 1.0); }`,
      fragmentShader: `uniform vec3 uFogCol; varying vec3 vC; varying float vA; varying float vFog;
        void main(){ vec2 c = gl_PointCoord - 0.5; float r = dot(c, c) * 4.0; if (r > 1.0 || vA < 0.003) discard;
          float n = fract(sin(dot(floor(gl_PointCoord * 5.0), vec2(12.9, 78.2))) * 43758.5);
          float a = vA * (1.0 - r) * (0.7 + 0.3 * n);
          ${additive ? 'gl_FragColor = vec4(vC * a * (1.0 - vFog), 1.0);' : 'gl_FragColor = vec4(mix(vC, uFogCol, vFog * vFog), a);'}
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.pts = new THREE.Points(g, mat); this.pts.frustumCulled = false; this.pts.renderOrder = additive ? 5 : 4; this.pts.userData.noCast = true; this.pts.visible = false; scene.add(this.pts);
    for (let i = 0; i < n; i++) this.p.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, t: 0, life: 0, s0: 1, s1: 1, c0: [1, 1, 1], c1: [1, 1, 1], a: 1, drag: 0, fl: -999 });
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, c0, c1, a = 1, drag = 0) {
    const p = this.p[this.i]; this.i = (this.i + 1) % this.n;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.t = 0; p.life = life; p.s0 = s0; p.s1 = s1; p.c0 = c0; p.c1 = c1 || c0; p.a = a; p.drag = drag; p.fl = -999;
    if (life > 0) this.hasActive = true;
    return p;
  }
  clear() {
    for (let i = 0; i < this.n; i++) {
      this.p[i].t = 0; this.p[i].life = 0;
      this.al[i] = 0; this.pos[i * 3 + 1] = -999;
    }
    this.hasActive = false;
    this.pts.visible = false;
    const g = this.pts.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aA.needsUpdate = true;
  }
  update(dt) {
    if (!this.hasActive) return;
    const cx = camera.position.x, cz = camera.position.z;
    let alive = 0, changed = false;
    for (let i = 0; i < this.n; i++) {
      const p = this.p[i];
      if (p.t >= p.life) { if (this.al[i] !== 0) { this.al[i] = 0; this.pos[i * 3 + 1] = -999; changed = true; } continue; }
      p.t += dt;
      if (p.t >= p.life) { this.al[i] = 0; this.pos[i * 3 + 1] = -999; changed = true; continue; }
      alive++; changed = true;
      const k = p.t / p.life;
      if (this.grav) p.vy -= this.grav * dt;
      if (p.drag) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy *= d; p.vz *= d; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (this.grav && p.y < p.fl) { p.y = p.fl; p.vy = 0; p.vx *= 0.6; p.vz *= 0.6; }
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      for (let c = 0; c < 3; c++) this.col[i * 3 + c] = p.c0[c] + (p.c1[c] - p.c0[c]) * k;
      this.sz[i] = p.s0 + (p.s1 - p.s0) * k;
      this.al[i] = p.a * (k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88) * (Math.abs(p.x - cx) + Math.abs(p.z - cz) > 140 ? 0 : 1);
    }
    this.hasActive = alive > 0;
    this.pts.visible = alive > 0;
    if (changed) {
      const g = this.pts.geometry;
      for (const k of ['position', 'aC', 'aS', 'aA']) g.attributes[k].needsUpdate = true;
    }
  }
}
export const FX = {};
function initFx() {
  if (FX.fire) return;
  FX.fire = new Parts(700, true, 0); FX.bits = new Parts(500, false, 9); FX.smoke = new Parts(300, false, 0);
  G.dust = (x, y, z, scale = 1) => dust(x, y, z, Math.max(5, Math.round(6 + scale * 4)), Math.max(0.7, scale));
}
export function updateFx(dt) { if (!FX.fire) return; FX.fire.update(dt); FX.bits.update(dt); FX.smoke.update(dt); }
export function clearFx() { FX.fire?.clear(); FX.bits?.clear(); FX.smoke?.clear(); }
export function splash(x, y, z, n, col, spd = 3, size = 0.07, life = 0.9) {
  if (!FX.bits) return;
  const fl = groundH(x, z, y) + 0.02;
  for (let i = 0; i < n; i++) { const p = FX.bits.emit(x, y, z, (Math.random() - 0.5) * spd, Math.random() * spd * 0.9, (Math.random() - 0.5) * spd, life * (0.6 + Math.random() * 0.6), size, size * 0.8, col, col, 1); p.fl = fl; }
}
export function dust(x, y, z, n, r = 1, col = [0.42, 0.37, 0.3]) {
  if (!FX.smoke) return;
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, d = Math.random() * r; FX.smoke.emit(x + Math.cos(a) * d, y + 0.1, z + Math.sin(a) * d, Math.cos(a) * 1.2, 0.5 + Math.random() * 0.8, Math.sin(a) * 1.2, 1.2 + Math.random(), 0.5, 1.8, col, col, 0.45, 1.5); }
}

// ---------------- static dressing: merges primitives into one atlas mesh ----------------
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
export class Deco {
  constructor() { this.P = []; this.N = []; this.UV = []; this.C = []; this.T = []; this.I = []; this.n = 0; }
  add(geo, x, y, z, rx, ry, rz, sx, sy, sz, col, layer, uvs = 1, jit = 0, emis = false) {
    const pos = geo.attributes.position, nrm = geo.attributes.normal, uv = geo.attributes.uv;
    _m4.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    const nm = new THREE.Matrix3().getNormalMatrix(_m4), v = new THREE.Vector3(), nn = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (jit) { const k = (ns(v.x * 3.1 + x, v.y * 2.7, v.z * 3.3 + z) - 0.5) * jit; v.multiplyScalar(1 + k); }
      v.applyMatrix4(_m4); nn.fromBufferAttribute(nrm, i).applyMatrix3(nm).normalize();
      this.P.push(v.x, v.y, v.z); this.N.push(nn.x, nn.y, nn.z);
      this.UV.push(uv ? uv.getX(i) * uvs * Math.max(sx, sz) : 0, uv ? uv.getY(i) * uvs * sy : 0);
      const sh = 0.88 + 0.24 * ns(v.x, v.y, v.z);
      this.C.push(col[0] * sh, col[1] * sh, col[2] * sh, emis ? 2 : 1); this.T.push(layer);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) this.I.push(geo.index.getX(i) + this.n);
    else for (let i = 0; i < pos.count; i++) this.I.push(i + this.n);
    this.n += pos.count; return this;
  }
  build(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.UV, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 4));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(this.T, 1)); g.setIndex(this.I); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat || MATS.A); scene.add(m); return m;
  }
}
const PRIM = {};
export function prims() {
  if (PRIM.box) return PRIM;
  PRIM.box = new THREE.BoxGeometry(1, 1, 1); PRIM.sph = new THREE.SphereGeometry(0.5, 8, 6); PRIM.sphL = new THREE.SphereGeometry(0.5, 6, 4);
  PRIM.cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 7, 1); PRIM.cone = new THREE.ConeGeometry(0.5, 1, 6, 3); PRIM.spire = new THREE.CylinderGeometry(0.26, 0.5, 1, 5, 4); PRIM.boulder = new THREE.IcosahedronGeometry(0.5, 0);
  PRIM.rib = new THREE.TorusGeometry(0.5, 0.06, 4, 9, Math.PI); PRIM.dome = new THREE.SphereGeometry(0.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  PRIM.quad = new THREE.PlaneGeometry(1, 1);
  return PRIM;
}
// a ground-hugging patch (scorch, trampled earth) — never spans across open cave/mine holes
export function groundPatch(x, z, r, col, layer, seed = 1) {
  const g = new THREE.BufferGeometry(), segs = 20, rings = 5, Pp = [], N = [], UV = [], C = [], T = [], I = [], inH = [];
  Pp.push(x, groundH(x, z) + 0.05, z); N.push(0, 1, 0); UV.push(x / 3, z / 3); C.push(...col, 1); T.push(layer);
  inH.push(!!holeAt(x, z));
  for (let j = 1; j <= rings; j++) for (let i = 0; i < segs; i++) {
    const a = i / segs * 6.283, rr = r * j / rings * (j === rings ? 0.8 + 0.4 * ns(i, seed, 3) : 1), px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
    Pp.push(px, groundH(px, pz) + 0.05, pz); N.push(0, 1, 0); UV.push(px / 3, pz / 3); const f = j === rings ? 0.75 : 1; C.push(col[0] / f, col[1] / f, col[2] / f, 1); T.push(layer);
    inH.push(!!holeAt(px, pz));
  }
  const emit = (a, b, c) => { if (!inH[a] && !inH[b] && !inH[c]) I.push(a, b, c); };
  for (let i = 0; i < segs; i++) emit(0, 1 + (i + 1) % segs, 1 + i);
  for (let j = 1; j < rings; j++) for (let i = 0; i < segs; i++) { const a = 1 + (j - 1) * segs + i, b = 1 + (j - 1) * segs + (i + 1) % segs, c = a + segs, d = b + segs; emit(a, b, d); emit(a, d, c); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(Pp, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 4)); g.setAttribute('aT', new THREE.Float32BufferAttribute(T, 1)); g.setIndex(I);
  const m = new THREE.Mesh(g, MATS.AO); m.userData.noCast = true; scene.add(m); return m;
}

// ---------------- webs: an orb web painted on a canvas (radials, a sticky spiral, frame threads) ----------------
export let WEBMAT = null, SHEETMAT = null;
function initWebs() {
  if (WEBMAT) return;
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d');
  g.clearRect(0, 0, 256, 256); g.strokeStyle = 'rgba(235,235,225,0.9)'; g.lineWidth = 1.1;
  const R = rng(7), cx = 128, cy = 128, nR = 26, ang = [];
  for (let i = 0; i < nR; i++) ang.push(i / nR * Math.PI * 2 + (R() - 0.5) * 0.12);
  for (const a of ang) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 126, cy + Math.sin(a) * 126); g.stroke(); }
  g.lineWidth = 0.9;
  for (let r = 16; r < 120; r += 4.2) { g.beginPath(); for (let i = 0; i <= nR; i++) { const a = ang[i % nR], rr = r + i / nR * 4.2 + (R() - 0.5) * 1.5; const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
  g.lineWidth = 1.6; g.beginPath(); for (let i = 0; i <= 7; i++) { const a = i / 7 * Math.PI * 2; const x = cx + Math.cos(a) * 124, y = cy + Math.sin(a) * 124; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
  g.fillStyle = 'rgba(240,240,230,0.85)'; g.beginPath(); g.arc(cx, cy, 6, 0, 7); g.fill();
  const webTex = toTex(cv); webTex.wrapS = webTex.wrapT = THREE.ClampToEdgeWrapping;
  WEBMAT = psx(webTex, { transparent: true, depthWrite: false, side: THREE.DoubleSide, emis: 0.12 }); WEBMAT.uniforms.uAlpha.value = 0.85;
  // sheet / tangle web: a messy cross-hatch of threads
  const cv2 = document.createElement('canvas'); cv2.width = cv2.height = 128; const h = cv2.getContext('2d'); h.strokeStyle = 'rgba(230,230,220,0.55)'; h.lineWidth = 0.8;
  for (let i = 0; i < 140; i++) { h.beginPath(); h.moveTo(R() * 128, R() * 128); h.lineTo(R() * 128, R() * 128); h.stroke(); }
  h.fillStyle = 'rgba(230,230,220,0.05)'; h.fillRect(0, 0, 128, 128);
  const t2 = toTex(cv2); SHEETMAT = psx(t2, { transparent: true, depthWrite: false, side: THREE.DoubleSide, emis: 0.1 }); SHEETMAT.uniforms.uAlpha.value = 0.42;
}
export function addWhite(g) { g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4).fill(1), 4)); return g; }
let _orbGeo = null;
// an orb web between two anchor points (a and b are opposite rim points), facing roughly across them
export function orbWeb(group, ax, ay, az, bx, by, bz, mat = WEBMAT) {
  if (!_orbGeo) _orbGeo = addWhite(new THREE.PlaneGeometry(1, 1));
  const m = new THREE.Mesh(_orbGeo, mat);
  const cx = (ax + bx) / 2, cy = (ay + by) / 2, cz = (az + bz) / 2, d = Math.hypot(bx - ax, by - ay, bz - az);
  m.position.set(cx, cy, cz); m.scale.set(d, d, 1);
  m.lookAt(cx + (bz - az), cy, cz - (bx - ax)); m.rotateZ(Math.atan2(by - ay, Math.hypot(bx - ax, bz - az)));
  m.userData.noCast = true; m.userData.sharedGeo = true; group.add(m); return m;
}

// ---------------- loot ----------------
export function lootCont(list, seed, w = 6, h = 5) {
  const r = rng(seed >>> 0), cont = { w, h, items: [] };
  for (const e of list) {
    if (typeof e === 'string') { addTo(cont, mkItem(e, { q: 1, cond: 60 + r() * 40 })); continue; }
    if (e.table) { for (let i = 0; i < (e.n || 1); i++) if (r() < (e.p ?? 1)) addTo(cont, rollItem(e.table, r)); continue; }
    if (r() < (e.p ?? 1)) addTo(cont, mkItem(e.t, { q: e.q || 1, cond: e.cond ?? 60 + r() * 40 }));
  }
  return cont;
}
export function addCorpse(x, y, z, name, cont, rig = null, keep = false, id = null) {
  const c = { x, y, z, cont, name, rig: rig || { dispose() {} }, t: keep ? 1e12 : G.t, monster: true, persist: !!keep, id: id || null };
  G.corpses.push(c); return c;
}

// ---------------- persistence of slain bosses & hoard loot (per world seed, cached in memory) ----------------
const MKEY = 'blightwick_monsters';
let slainCache = null;
export function readSlainStore() {
  if (slainCache && slainCache.seed === W.seed) return slainCache;
  let parsed = null;
  try {
    const raw = localStorage.getItem(MKEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s && typeof s === 'object' && W.seed !== undefined && s.seed === W.seed) parsed = s;
    }
  } catch (e) { /* storage unavailable */ }
  slainCache = parsed
    ? { seed: W.seed, dead: parsed.dead && typeof parsed.dead === 'object' ? parsed.dead : {}, loot: parsed.loot && typeof parsed.loot === 'object' ? parsed.loot : {} }
    : { seed: W.seed, dead: {}, loot: {} };
  return slainCache;
}
export function writeSlainStore(store = slainCache) {
  const s = store && typeof store === 'object'
    ? { seed: W.seed, dead: store.dead && typeof store.dead === 'object' ? store.dead : {}, loot: store.loot && typeof store.loot === 'object' ? store.loot : {} }
    : readSlainStore();
  slainCache = s;
  try { localStorage.setItem(MKEY, JSON.stringify(s)); } catch (e) { /* storage unavailable */ }
  return s;
}
export function slain(id) { return !!readSlainStore().dead[id]; }
export function markSlain(id) { const s = readSlainStore(); s.dead[id] = 1; writeSlainStore(s); }
export function clearSlainData() {
  slainCache = { seed: W.seed, dead: {}, loot: {} };
  try { localStorage.removeItem(MKEY); } catch (e) { /* storage unavailable */ }
}
export function getMonsterLootMap() { return readSlainStore().loot; }
export function saveMonsterLootMap(lootObj, merge = true) {
  if (!lootObj || typeof lootObj !== 'object') return;
  const s = readSlainStore();
  s.loot = merge ? Object.assign({}, s.loot, lootObj) : { ...lootObj };
  writeSlainStore(s);
}

export const night = () => G.dayTime < 5.5 || G.dayTime > 20.5;
