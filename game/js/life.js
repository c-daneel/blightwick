// Ambient life: chimney and campfire smoke, church bells on the hour,
// the river's rush and the crackle of fires.
import { THREE, G, clamp } from './core.js';
import { scene, camera, U, renderer } from './gfx.js';
import { W, T, riverDist, groundH } from './world.js';
import { sfx, setAmbience } from './audio.js';

// ---------------- smoke ----------------
const NS = 320;
let smokePts, sGeo, pos, alpha, size, parts = [];
let chim = [], chimT = 0;
function initSmoke() {
  if (smokePts) return;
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
  smokePts = new THREE.Points(sGeo, mat); smokePts.frustumCulled = false; smokePts.renderOrder = 3; scene.add(smokePts);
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
  if (G.inCave) { smokePts.visible = false; return; }
  smokePts.visible = true;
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
    alpha[i] = Math.max(0, p.a * Math.min(1, k * 6) * (1 - k)); size[i] = p.s0 + (p.s1 - p.s0) * k;
  }
  sGeo.attributes.position.needsUpdate = true; sGeo.attributes.aA.needsUpdate = true; sGeo.attributes.aS.needsUpdate = true;
  const day = G.light?.day ?? 1, l = 0.22 + 0.5 * day;
  smokePts.material.uniforms.uCol.value.setRGB(l, l * 0.98, l * 0.96);
  smokePts.material.uniforms.uScale.value = renderer.domElement.height * 0.5 / Math.tan(camera.fov * Math.PI / 360);
}

// ---------------- sounds of the place ----------------
let lastHour = -1, sndT = 0, bellsLeft = 0, bellT = 0, bellVol = 0, wasPlay = false, lastCave = false;
function updateSounds(dt) {
  const P = G.player, p = P?.pos; if (!p) return;
  const inCave = !!G.inCave;
  if (inCave !== lastCave) { lastCave = inCave; sndT = 0; }
  sndT -= dt;
  if (sndT <= 0) {
    sndT = 0.5;
    let water = 0;
    if (!inCave) {
      const rd = riverDist(p.x, p.z), wd = rd.d < 1e8 ? Math.max(0, rd.d - rd.w / 2) : 1e9;
      let lake = 1e9; for (const l of T.lakes) lake = Math.min(lake, Math.hypot(l.x - p.x, l.z - p.z) - l.r);
      water = clamp(1 - Math.min(wd, lake * 1.6) / 45, 0, 1);
    }
    const py = P.y ?? groundH(p.x, p.z);
    let fire = 1e9;
    for (const f of W.fires) {
      if (!f.lit) continue;
      if (Math.abs((f.y ?? groundH(f.x, f.z)) - py) >= 3.0) continue;
      fire = Math.min(fire, Math.hypot(f.x - p.x, f.z - p.z));
    }
    setAmbience({ water, fire: clamp(1 - fire / 9, 0, 1), indoor: !!P.indoor });
  }
  // the bells ring the hours from every steeple within earshot (muted underground)
  const h = Math.floor(G.dayTime);
  if (!inCave && lastHour >= 0 && h !== lastHour && h % 3 === 0) {
    let best = 1e9; for (const b of W.bells) best = Math.min(best, Math.hypot(b[0] - p.x, b[1] - p.z));
    if (best < 420) { bellsLeft = 3; bellT = 0; bellVol = clamp(1 - best / 420, 0.08, 1); }
  }
  lastHour = h;
  if (inCave) { bellsLeft = 0; bellT = 0; return; }
  if (bellsLeft > 0) { bellT -= dt; if (bellT <= 0) { bellT = 2.2; bellsLeft--; sfx.bellAt(bellVol); } }
}

export function resetLife() {
  setAmbience({ water: 0, fire: 0, rain: 0, indoor: false });
  for (let i = 0; i < parts.length; i++) {
    parts[i].t = 0; parts[i].life = 0;
    if (pos) pos[i * 3 + 1] = -999;
    if (alpha) alpha[i] = 0;
  }
  if (sGeo) {
    sGeo.attributes.position.needsUpdate = true;
    sGeo.attributes.aA.needsUpdate = true;
  }
  chim = []; chimT = 0; pi = 0;
  lastHour = -1; sndT = 0; bellsLeft = 0; bellT = 0; bellVol = 0; wasPlay = false; lastCave = false;
}

export function initLife() { initSmoke(); } // crows now live in birds.js
export function updateLife(dt) {
  if (!smokePts) return;
  updateSmoke(dt);
  if (G.mode === 'play') {
    if (!wasPlay) { wasPlay = true; sndT = 0; }
    updateSounds(dt);
  } else if (wasPlay) {
    wasPlay = false;
    lastHour = -1; sndT = 0; bellsLeft = 0; bellT = 0; bellVol = 0; lastCave = false;
    setAmbience({ water: 0, fire: 0, rain: 0, indoor: false });
  }
}
