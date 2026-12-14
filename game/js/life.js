// Ambient life: chimney and campfire smoke, crows wheeling over steeples and gibbets,
// church bells on the hour, the river's rush and the crackle of fires.
import { THREE, G, clamp } from './core.js';
import { scene, camera, U, MATS, Builder, renderer } from './gfx.js';
import { W, T, riverDist } from './world.js';
import { sfx, setAmbience } from './audio.js';

// ---------------- smoke ----------------
const NS = 320;
let smoke, sGeo, pos, alpha, size, parts = [];
let chim = [], chimT = 0;
function initSmoke() {
  sGeo = new THREE.BufferGeometry();
  pos = new Float32Array(NS * 3); alpha = new Float32Array(NS); size = new Float32Array(NS);
  sGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  sGeo.setAttribute('aA', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  sGeo.setAttribute('aS', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uFog: U.uFog, uFogCol: U.uFogCol, uScale: { value: 400 }, uCol: { value: new THREE.Color(0.6, 0.6, 0.6) } },
    vertexShader: `attribute float aA; attribute float aS; uniform float uScale; uniform vec2 uFog; varying float vA; varying float vFog;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aS * uScale / max(0.5, -mv.z); vA = aA; vFog = clamp((length(mv.xyz) - uFog.x) / (uFog.y - uFog.x), 0.0, 1.0); }`,
    fragmentShader: `uniform vec3 uFogCol; uniform vec3 uCol; varying float vA; varying float vFog;
      void main() { vec2 c = gl_PointCoord - 0.5; float r = dot(c, c) * 4.0; if (r > 1.0) discard; float n = fract(sin(dot(floor(gl_PointCoord * 6.0), vec2(12.9, 78.2))) * 43758.5); float a = vA * (1.0 - r) * (0.75 + 0.25 * n); gl_FragColor = vec4(mix(uCol, uFogCol, vFog * vFog), a * (1.0 - vFog * 0.6));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false,
  });
  smoke = new THREE.Points(sGeo, mat); smoke.frustumCulled = false; smoke.renderOrder = 3; scene.add(smoke);
  for (let i = 0; i < NS; i++) parts.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, t: 0, life: 0, s0: 1, s1: 3, a: 0.3 });
}
let pi = 0;
function puff(x, y, z, big) {
  const p = parts[pi]; pi = (pi + 1) % NS;
  p.x = x + (Math.random() - 0.5) * 0.3; p.y = y; p.z = z + (Math.random() - 0.5) * 0.3;
  p.vx = 0.35 + (Math.random() - 0.5) * 0.3; p.vy = 0.8 + Math.random() * 0.4; p.vz = 0.15 + (Math.random() - 0.5) * 0.3;
  p.t = 0; p.life = big ? 4 : 5.5; p.s0 = big ? 0.6 : 0.7; p.s1 = big ? 2.4 : 3.4; p.a = big ? 0.42 : 0.32;
}
function updateSmoke(dt) {
  const cp = camera.position;
  chimT -= dt;
  if (chimT <= 0) {
    chimT = 1;
    const c = [];
    for (const k of W.chimneys) { const d = Math.hypot(k[0] - cp.x, k[2] - cp.z); if (d < 110) c.push({ x: k[0], y: k[1], z: k[2], d, t: Math.random() * 0.5, big: false }); }
    for (const f of W.fires) if (f.lit && (f.kind === 'camp' || f.kind === 'player')) { const d = Math.hypot(f.x - cp.x, f.z - cp.z); if (d < 90) c.push({ x: f.x, y: f.y + 0.4, z: f.z, d, t: 0, big: true }); }
    c.sort((a, b) => a.d - b.d); chim = c.slice(0, 18);
  }
  for (const c of chim) { c.t -= dt; if (c.t <= 0) { c.t = c.big ? 0.22 : 0.42; puff(c.x, c.y, c.z, c.big); } }
  for (let i = 0; i < NS; i++) {
    const p = parts[i];
    if (p.t >= p.life) { pos[i * 3 + 1] = -999; alpha[i] = 0; continue; }
    p.t += dt; const k = p.t / p.life;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy *= 1 - dt * 0.15;
    pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
    alpha[i] = p.a * Math.min(1, k * 6) * (1 - k); size[i] = p.s0 + (p.s1 - p.s0) * k;
  }
  sGeo.attributes.position.needsUpdate = true; sGeo.attributes.aA.needsUpdate = true; sGeo.attributes.aS.needsUpdate = true;
  const day = G.light?.day ?? 1, l = 0.22 + 0.5 * day;
  smoke.material.uniforms.uCol.value.setRGB(l, l * 0.98, l * 0.96);
  smoke.material.uniforms.uScale.value = renderer.domElement.height * 0.5 / Math.tan(camera.fov * Math.PI / 360);
}

// ---------------- crows ----------------
const NB = 48;
let crows, cm = new THREE.Matrix4(), cq = new THREE.Quaternion(), cs = new THREE.Vector3(), cpv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
let flocks = [], flockT = 0;
function initCrows() {
  const b = new Builder(1e6); const k = [0.06, 0.055, 0.06, 1];
  b.box('white', 0, 0, 0, 0.12, 0.1, 0.42, 0, { col: k });
  b.box('white', 0, 0.04, -0.24, 0.08, 0.08, 0.12, 0, { col: k });
  for (const s of [-1, 1]) { b.tri('white', [0, 0.02, 0.12], [s * 0.55, 0.22, 0.02], [0, 0.02, -0.14], [0, 0], [1, 0], [0, 1], k, null); b.tri('white', [0, 0.02, 0.12], [0, 0.02, -0.14], [s * 0.55, 0.22, 0.02], [0, 0], [0, 1], [1, 0], k, null); }
  b.tri('white', [0, 0, 0.2], [-0.12, 0, 0.36], [0.12, 0, 0.36], [0, 0], [1, 0], [0, 1], k, null); b.tri('white', [0, 0, 0.2], [0.12, 0, 0.36], [-0.12, 0, 0.36], [0, 0], [1, 0], [0, 1], k, null);
  crows = new THREE.InstancedMesh(b.one(), MATS.A, NB); crows.count = 0; crows.frustumCulled = false; scene.add(crows);
}
let cawT = 3;
function updateCrows(dt) {
  const cp = camera.position;
  flockT -= dt;
  if (flockT <= 0) {
    flockT = 1.5;
    const near = []; for (const s of W.crows) { const d = Math.hypot(s[0] - cp.x, s[2] - cp.z); if (d < 170) near.push({ s, d }); }
    near.sort((a, b) => a.d - b.d); flocks = near.slice(0, 8).map((n) => n.s);
  }
  let n = 0; const t = G.t;
  for (let f = 0; f < flocks.length; f++) {
    const [fx, fy, fz] = flocks[f], seed = fx * 0.13 + fz * 0.07;
    const nb = 4 + (Math.abs(Math.floor(seed * 10)) % 3);
    for (let i = 0; i < nb && n < NB; i++) {
      const r = 7 + ((i * 37 + Math.floor(seed)) % 9), sp = (0.32 + (i % 3) * 0.06) * (i % 2 ? 1 : -1), a = t * sp + i * 1.7 + seed;
      const y = fy + Math.sin(t * 0.4 + i) * 2.5 + (i % 3);
      cpv.set(fx + Math.cos(a) * r, y, fz + Math.sin(a) * r);
      const sg = Math.sign(sp), vx = -Math.sin(a) * sg, vz = Math.cos(a) * sg;
      cq.setFromAxisAngle(up, Math.atan2(-vx, -vz)); const flap = Math.sin(t * 9 + i * 2.1); cs.set(1.3, flap * 1.3, 1.3);
      cm.compose(cpv, cq, cs); crows.setMatrixAt(n++, cm);
    }
    if (f === 0) { cawT -= dt; if (cawT <= 0) { cawT = 4 + Math.random() * 9; const d = Math.hypot(fx - cp.x, fz - cp.z); if (d < 90) sfx.caw({ x: fx, z: fz }); } }
  }
  crows.count = n; crows.instanceMatrix.needsUpdate = true;
}

// ---------------- sounds of the place ----------------
let lastHour = -1, sndT = 0, bellsLeft = 0, bellT = 0, bellVol = 0;
function updateSounds(dt) {
  const p = G.player?.pos; if (!p) return;
  sndT -= dt;
  if (sndT <= 0) {
    sndT = 0.5;
    const rd = riverDist(p.x, p.z), wd = rd.d < 1e8 ? Math.max(0, rd.d - rd.w / 2) : 1e9;
    let lake = 1e9; for (const l of T.lakes) lake = Math.min(lake, Math.hypot(l.x - p.x, l.z - p.z) - l.r);
    let fire = 1e9; for (const f of W.fires) if (f.lit) fire = Math.min(fire, Math.hypot(f.x - p.x, f.z - p.z));
    setAmbience({ water: clamp(1 - Math.min(wd, lake * 1.6) / 45, 0, 1), fire: clamp(1 - fire / 9, 0, 1), indoor: !!G.player.indoor });
  }
  // the bells ring the hours from every steeple within earshot
  const h = Math.floor(G.dayTime);
  if (lastHour >= 0 && h !== lastHour && h % 3 === 0) {
    let best = 1e9; for (const b of W.bells) best = Math.min(best, Math.hypot(b[0] - p.x, b[1] - p.z));
    if (best < 420) { bellsLeft = 3; bellT = 0; bellVol = clamp(1 - best / 420, 0.08, 1); }
  }
  lastHour = h;
  if (bellsLeft > 0) { bellT -= dt; if (bellT <= 0) { bellT = 2.2; bellsLeft--; sfx.bellAt(bellVol); } }
}

export function initLife() { initSmoke(); } // crows now live in birds.js
export function updateLife(dt) {
  if (!smoke) return;
  updateSmoke(dt);
  if (G.mode === 'play') updateSounds(dt);
}
