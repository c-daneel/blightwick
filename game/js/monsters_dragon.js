// The dragon: Vaskhar, the Twin-Headed Wyrm — final boss of Blightwick on the highest ground, asleep on its hoard.
// Four legs planted by IK (diagonal pairs), twin articulated horned heads (rigged left neck + procedural 4-segment right neck),
// a six-bone tail, bat wings with a fiery skinned membrane. Dual-head snap bites, crossing dragonfire breath,
// magma meteor volleys, wing-buffet gale, tail whip, and Phase 2 aerial twin-fire strafing.
import { THREE, G, clamp, lerp, damp, dampA, wrapA, msg, rng, claimBossBar, releaseBossBar } from './core.js';
import { scene, MATS, addLight, psx, U } from './gfx.js';
import { W, groundH, terrainH, roadDist, isWater, rayCast, losClear, sameRealm, addCol, removeCol, treesNear } from './world.js';
import { P, CAM, hurtPlayer, bonuses } from './player.js';
import { sfx } from './audio.js';
import { AS, MAT, MAT_T, makeGeo, makeRig, resetPose, ik2, step, shove, flat, dust, FX, Deco, prims, groundPatch, lootCont, addCorpse, slain, markSlain, vn } from './monsters_lib.js';

const SC = 1.12;
let GEO = null, MEM = null, LEGS = null, H2 = null, DRAGON_MAT = null;
// Local offset of the Smaug-style Battle Gash on b.body (rest mesh coord (0.17, 1.10, 0.40) minus b.body rest (0, 2.0, 0.90))
const WOUND_REST = new THREE.Vector3(0.17, 1.10, 0.40);
const WOUND_LOCAL = new THREE.Vector3(0.17, -0.90, -0.50);
function dragonMat() {
  if (DRAGON_MAT) return DRAGON_MAT;
  const m = psx(null, { atlas: true, norm: 0.9 });
  m.uniforms.uWoundPos = { value: WOUND_REST.clone() };
  m.uniforms.uNoiseTex = U.tNoise;
  const baseCompile = m.onBeforeCompile;
  m.onBeforeCompile = function (sh, r) {
    baseCompile.call(this, sh, r);
    sh.vertexShader = 'varying vec3 vRestP;\n' + sh.vertexShader.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\nvRestP = position;'
    );
    const woundFn = /* glsl */`
uniform vec3 uWoundPos;
uniform sampler2D uNoiseTex;
varying vec3 vRestP;
float wN(vec2 p) { return texture2D(uNoiseTex, p).r; }
float wFbm(vec2 p) { return wN(p) * 0.52 + wN(p * 2.13 + 0.31) * 0.30 + wN(p * 4.71 + 0.73) * 0.18; }
`;
    const woundPatch = /* glsl */`
  float wGlowSuppress = 0.0;
  if (vRestP.y < 1.38) {
    vec2 dp = vec2(vRestP.x - uWoundPos.x, vRestP.z - uWoundPos.z);
    float d0 = length(dp);
    if (d0 < 0.46) {
      wGlowSuppress = smoothstep(0.44, 0.24, d0);
      float micro = wN(dp * 28.0 + vec2(0.11, 0.67));
      float cs = cos(0.58), sn = sin(0.58);
      vec2 rp = vec2(dp.x * cs - dp.y * sn, dp.x * sn + dp.y * cs);
      float bend = (wFbm(rp * 3.5 + vec2(0.4, 0.2)) - 0.5) * 0.060 + sin(rp.y * 14.0) * 0.012;
      float halfLen = 0.225;
      float t = clamp(abs(rp.y) / halfLen, 0.0, 1.0);
      float serrate = (wFbm(rp * 10.0 + vec2(0.2, 0.9)) - 0.5) * 0.026;
      float halfW = 0.062 * pow(max(0.0, 1.0 - t * t), 0.78) + serrate;
      float sd = (abs(rp.x + bend) - halfW) + max(0.0, abs(rp.y) - halfLen) * 1.5;
      float bruise = smoothstep(0.085, -0.005, sd);
      float tear = smoothstep(0.007, -0.010, sd);
      float cleft = smoothstep(-0.014, -0.044, sd);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.028, 0.005, 0.005), bruise * 0.78);
      float fibers = wFbm(vec2(rp.x * 24.0, rp.y * 6.5) + 0.5);
      vec3 rawLip = vec3(0.26, 0.032, 0.024);
      vec3 rawMid = vec3(0.14, 0.012, 0.011);
      vec3 rawDeep = vec3(0.032, 0.004, 0.005);
      vec3 raw = mix(rawLip, rawMid, smoothstep(-0.005, -0.024, sd));
      raw = mix(raw, rawDeep, cleft * 0.85);
      raw *= (0.78 + 0.45 * fibers) * (0.90 + 0.20 * micro);
      float upperLip = smoothstep(0.016, 0.0, abs(sd + 0.006)) * smoothstep(-0.02, 0.04, rp.x + bend) * (1.0 - t * 0.7);
      raw = mix(raw, vec3(0.32, 0.095, 0.075), upperLip * 0.55);
      diffuseColor.rgb = mix(diffuseColor.rgb, raw, tear * 0.96);
    }
  }
`;
    sh.fragmentShader = woundFn + sh.fragmentShader
      .replace(
        'diffuseColor *= vec4(tx.rgb * vCol.rgb, tx.a * uAlpha);',
        'diffuseColor *= vec4(tx.rgb * vCol.rgb, tx.a * uAlpha);\n' + woundPatch
      )
      .replace(
        'float glowV = step(1.5, vCol.a); totalEmissiveRadiance += diffuseColor.rgb * (uEmis * 1.6 + glowV * 2.4);',
        'float glowV = step(1.5, vCol.a) * (1.0 - wGlowSuppress); totalEmissiveRadiance += diffuseColor.rgb * (uEmis * 1.6 + glowV * 2.4);'
      );
  };
  m.customProgramCacheKey = () => 'psx_dragon_gash';
  DRAGON_MAT = m;
  return m;
}
const BACK = [0.22, 0.16, 0.18], FLANK = [0.38, 0.18, 0.14], BELLY = [0.78, 0.36, 0.14], IVORY = [0.86, 0.78, 0.64];
const MAGMA = [1.0, 0.45, 0.12];
function dragonColour(z, x, y, zz, nx, ny, nz, ao) {
  const o = 0.44 + 0.56 * ao, n = 0.84 + 0.32 * vn(x * 2.4, y * 2.4, zz * 2.4);
  let c;
  if (z === 'eye') return [1.0, 0.75, 0.18, 2];
  if (z === 'tooth') c = IVORY;
  else if (z === 'spike' || z === 'horn') {
    const k = clamp(1 - ny * 0.7, 0, 1);
    c = [lerp(0.24, IVORY[0], 1 - k * 0.55), lerp(0.20, IVORY[1], 1 - k * 0.55), lerp(0.20, IVORY[2], 1 - k * 0.55)];
  } else if (z === 'belly') {
    if (vn(x * 4.8, y * 4.8, zz * 4.8) > 0.74) return [MAGMA[0], MAGMA[1], MAGMA[2], 2];
    c = BELLY;
  } else if (z === 'finger') c = BACK.map((v) => v * 0.75);
  else {
    const k = clamp(ny * 0.5 + 0.5, 0, 1);
    c = [lerp(FLANK[0], BACK[0], k), lerp(FLANK[1], BACK[1], k), lerp(FLANK[2], BACK[2], k)];
    if (ny < -0.32) c = c.map((v, i) => lerp(v, BELLY[i], 0.55));
    if (ny < -0.4 && zz > 0.2 && vn(x * 5.2, y * 5.2, zz * 5.2) > 0.76) return [MAGMA[0], MAGMA[1], MAGMA[2], 2];
    if (vn(x * 5.2, y * 5.2, zz * 5.2) > 0.66) c = c.map((v) => v * 0.68);
  }
  return [c[0] * o * n, c[1] * o * n, c[2] * o * n, 1];
}
function decoGeo(fn) {
  const d = new Deco();
  fn(d, prims());
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(d.N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(d.UV, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(d.C, 4));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(d.T, 1));
  g.setIndex(d.I);
  g.computeBoundingSphere();
  return g;
}
function initHead2Geos() {
  if (H2) return H2;
  const seg = [];
  const segLen = Math.hypot(0.39, 0.51), tilt = Math.atan2(0.51, 0.39);
  for (let i = 0; i < 4; i++) {
    const r0 = lerp(0.42, 0.27, i / 3);
    seg.push(decoGeo((d, pr) => {
      // muscular tapered volcanic-scaled neck cylinder
      d.add(pr.cyl, 0, 0.195, 0.255, tilt, 0, 0, r0 * 2.0, segLen * 1.24, r0 * 1.9, [0.26, 0.16, 0.17], 28, 0.9, 0.08);
      // crimson-scaled flank bolsters
      for (const sg of [-1, 1]) d.add(pr.sph, sg * r0 * 0.52, 0.17, 0.24, tilt, 0, 0, r0 * 0.85, segLen * 0.88, r0 * 0.85, FLANK, 28, 0.8, 0.06);
      // scorched belly scales + glowing molten throat crevice underneath
      d.add(pr.cyl, 0, 0.11, 0.33, tilt, 0, 0, r0 * 1.15, segLen * 1.1, r0 * 0.72, BELLY, 28, 0.8, 0.05);
      d.add(pr.box, 0, 0.05, 0.38, tilt, 0, 0, r0 * 0.32, segLen * 0.72, 0.08, MAGMA, 28, 1, 0, true);
      // dorsal obsidian ridge spines along upper neck
      for (let k = 0; k < 2; k++) {
        const u = 0.22 + k * 0.48, sy = 0.39 * u + r0 * 0.85, sz = 0.51 * u - r0 * 0.48;
        const sh = (0.34 - i * 0.03) * (k ? 0.9 : 1.08);
        d.add(pr.cone, 0, sy, sz, -0.45, 0, 0, 0.16, sh, 0.24, [0.26, 0.20, 0.20], 11, 1, 0.08);
        d.add(pr.box, 0, sy - sh * 0.34, sz + 0.04, -0.35, 0, 0, 0.08, sh * 0.45, 0.12, MAGMA, 28, 1, 0, true);
      }
    }));
  }
  const head = decoGeo((d, pr) => {
    // sculpted angular cranium & jaw hinge cheeks
    d.add(pr.boulder, 0, 0.10, 0.14, 0.08, 0, 0, 0.78, 0.62, 0.92, BACK, 28, 0.9, 0.06);
    d.add(pr.box, 0, 0.16, 0.32, 0.12, 0, 0, 0.68, 0.38, 0.66, [0.28, 0.16, 0.16], 28, 0.9, 0.05);
    // heavy angular brow ridges & cheek armor plates
    for (const sg of [-1, 1]) {
      d.add(pr.box, sg * 0.26, 0.25, 0.38, 0.18, sg * 0.18, sg * -0.22, 0.22, 0.14, 0.48, [0.20, 0.14, 0.15], 28, 1, 0.04);
      d.add(pr.cone, sg * 0.38, 0.05, -0.08, -1.15, sg * 0.45, 0, 0.16, 0.52, 0.18, [0.36, 0.28, 0.24], 12, 1, 0.05);
      d.add(pr.cone, sg * 0.34, -0.05, 0.02, -1.35, sg * 0.35, 0, 0.12, 0.36, 0.14, IVORY, 12, 1, 0.04);
    }
    // angular tapered upper snout & flared nostril ridge
    d.add(pr.box, 0, 0.06, 0.76, 0.06, 0, 0, 0.48, 0.28, 0.88, FLANK, 28, 0.9, 0.05);
    d.add(pr.box, 0, 0.02, 1.12, 0.12, 0, 0, 0.34, 0.22, 0.34, [0.32, 0.16, 0.14], 28, 0.9, 0.04);
    d.add(pr.cone, 0, 0.20, 1.14, -0.38, 0, 0, 0.11, 0.26, 0.16, IVORY, 12, 1, 0.04);
    for (const sg of [-1, 1]) d.add(pr.box, sg * 0.13, 0.10, 1.15, 0.1, sg * 0.25, 0, 0.09, 0.08, 0.16, [0.16, 0.10, 0.10], 28);
    // 2 long swept-back curved obsidian-ivory horns
    for (const sg of [-1, 1]) {
      d.add(pr.cyl, sg * 0.24, 0.34, -0.08, -0.82, sg * 0.28, sg * -0.28, 0.22, 0.46, 0.22, [0.30, 0.24, 0.22], 12, 1, 0.04);
      d.add(pr.cyl, sg * 0.38, 0.56, -0.44, -1.02, sg * 0.34, sg * -0.34, 0.16, 0.54, 0.16, [0.58, 0.50, 0.42], 12, 1, 0.04);
      d.add(pr.cone, sg * 0.54, 0.74, -0.86, -1.18, sg * 0.36, sg * -0.36, 0.13, 0.62, 0.13, IVORY, 12, 1, 0.03);
    }
    // blazing molten-gold eyes
    for (const sg of [-1, 1]) d.add(pr.sph, sg * 0.27, 0.15, 0.44, 0, 0, 0, 0.13, 0.10, 0.16, [1.0, 0.75, 0.18], 28, 1, 0, true);
    // glowing molten throat core inside the maw
    d.add(pr.sph, 0, -0.04, 0.32, 0, 0, 0, 0.34, 0.24, 0.44, [1.0, 0.48, 0.12], 28, 1, 0, true);
    // upper ivory fangs
    for (const sg of [-1, 1]) {
      d.add(pr.cone, sg * 0.13, -0.14, 1.14, Math.PI, 0, sg * 0.1, 0.075, 0.24, 0.075, IVORY, 12);
      d.add(pr.cone, sg * 0.18, -0.12, 0.88, Math.PI, 0, sg * 0.08, 0.06, 0.18, 0.06, IVORY, 12);
      d.add(pr.cone, sg * 0.20, -0.10, 0.64, Math.PI, 0, sg * 0.06, 0.055, 0.16, 0.055, IVORY, 12);
    }
  });
  const jaw = decoGeo((d, pr) => {
    // lower mandible + scorched chin + chin spikes
    d.add(pr.box, 0, -0.06, 0.42, -0.05, 0, 0, 0.42, 0.18, 0.90, [0.30, 0.15, 0.14], 28, 0.9, 0.05);
    d.add(pr.box, 0, -0.12, 0.46, -0.05, 0, 0, 0.32, 0.10, 0.78, BELLY, 28, 0.8, 0.04);
    for (const sg of [-1, 1]) d.add(pr.cone, sg * 0.12, -0.16, 0.78, -2.35, 0, sg * 0.18, 0.07, 0.22, 0.07, IVORY, 12);
    // glowing inner tongue / throat glow
    d.add(pr.box, 0, 0.03, 0.36, 0, 0, 0, 0.24, 0.07, 0.62, [1.0, 0.42, 0.10], 28, 1, 0, true);
    // lower fangs
    for (const sg of [-1, 1]) {
      d.add(pr.cone, sg * 0.11, 0.07, 0.80, 0, 0, sg * -0.1, 0.065, 0.20, 0.065, IVORY, 12);
      d.add(pr.cone, sg * 0.16, 0.06, 0.56, 0, 0, sg * -0.08, 0.055, 0.16, 0.055, IVORY, 12);
      d.add(pr.cone, sg * 0.18, 0.05, 0.34, 0, 0, sg * -0.06, 0.05, 0.14, 0.05, IVORY, 12);
    }
  });
  const spine = decoGeo((d, pr) => {
    d.add(pr.cone, 0, 0.16, 0, -0.42, 0, 0, 0.17, 0.38, 0.26, [0.26, 0.20, 0.20], 11, 1, 0.08);
    d.add(pr.box, 0, 0.04, 0.04, -0.35, 0, 0, 0.09, 0.18, 0.13, MAGMA, 28, 1, 0, true);
  });
  const meteor = decoGeo((d, pr) => {
    d.add(pr.boulder, 0, 0, 0, 0, 0, 0, 0.72, 0.72, 0.72, [1.0, 0.56, 0.14], 28, 1, 0.14, true);
    d.add(pr.boulder, 0.12, 0.08, -0.1, 0.6, 0.9, 0.3, 0.58, 0.46, 0.52, [0.22, 0.12, 0.10], 11, 1, 0.12, false);
    d.add(pr.boulder, -0.14, -0.06, 0.12, 1.1, 0.3, 0.8, 0.52, 0.44, 0.56, [0.26, 0.14, 0.11], 11, 1, 0.12, false);
  });
  H2 = { seg, head, jaw, spine, meteor };
  return H2;
}
// the wing membrane: fans of triangles between arm, fingers and flank, tessellated so skin weights blend across it
function membrane() {
  const A = AS.dragon, bi = {}; A.bones.forEach((b, i) => { bi[b[0]] = i; });
  const pos = [], si = [], sw = [], uv = [], idx = [];
  for (const s of ['l', 'r']) {
    const X = AS.dragon.extra.wings[s], sg = s === 'l' ? 1 : -1;
    const V = (p) => new THREE.Vector3(...p);
    const S = V(X.shoulder), E = V(X.elbow), Wr = V(X.wrist), T = X.tips.map(V), F = new THREE.Vector3(sg * 0.6, 2.15, -1.45);
    const pts = { S: [S, { body: 1 }], E: [E, { [s + 'W1']: 1 }], Wr: [Wr, { [s + 'W2']: 1 }], F: [F, { hips: 0.55, body: 0.45 }] };
    T.forEach((t, i) => { pts['T' + i] = [t, { [s + 'F' + i]: 1 }]; });
    // [a, b, c, sag on edge b-c]
    const tris = [['Wr', 'T0', 'T1', 0.12], ['Wr', 'T1', 'T2', 0.14], ['Wr', 'T2', 'T3', 0.14], ['Wr', 'T3', 'F', 0.16], ['Wr', 'F', 'E', 0], ['E', 'F', 'S', 0], ['S', 'E', 'Wr', 0]];
    const N = 4;
    for (const [a, b, c, sag] of tris) {
      const [pa, wa] = pts[a], [pb, wb] = pts[b], [pc, wc] = pts[c], grid = {};
      const ebc = pb.distanceTo(pc), toA = new THREE.Vector3();
      for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) {
        const la = i / N, lb = j / N, lc = 1 - la - lb;
        const p = new THREE.Vector3().addScaledVector(pa, la).addScaledVector(pb, lb).addScaledVector(pc, lc);
        if (sag && lb + lc > 1e-4) { const t = lc / (lb + lc); toA.subVectors(pa, p).normalize(); p.addScaledVector(toA, sag * ebc * Math.sin(Math.PI * t) * (1 - la)); }
        const wm = {}; for (const [W0, l] of [[wa, la], [wb, lb], [wc, lc]]) for (const k in W0) wm[k] = (wm[k] || 0) + W0[k] * l;
        const ent = Object.entries(wm).filter((e) => e[1] > 0.001).sort((x, y) => y[1] - x[1]).slice(0, 4); const tot = ent.reduce((q, e) => q + e[1], 0);
        grid[i + ',' + j] = pos.length / 3;
        pos.push(p.x, p.y, p.z); uv.push(p.x * 0.45 * sg, p.z * 0.45);
        for (let k = 0; k < 4; k++) { si.push(ent[k] ? bi[ent[k][0]] : 0); sw.push(ent[k] ? ent[k][1] / tot : 0); }
      }
      for (let i = 0; i < N; i++) for (let j = 0; j < N - i; j++) {
        const q0 = grid[i + ',' + j], q1 = grid[(i + 1) + ',' + j], q2 = grid[i + ',' + (j + 1)];
        idx.push(q0, q1, q2);
        if (j < N - i - 1) { const q3 = grid[(i + 1) + ',' + (j + 1)]; idx.push(q1, q3, q2); }
      }
    }
  }
  const g = new THREE.BufferGeometry(), n = pos.length / 3;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const col = new Float32Array(n * 4), aT = new Float32Array(n).fill(30);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], v = 0.78 + 0.34 * vn(x * 1.7, y * 1.7, z * 1.7);
    col.set([0.52 * v, 0.12 * v, 0.08 * v, 1], i * 4);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}
function legData() {
  if (LEGS) return LEGS;
  const R = {}; for (const b of AS.dragon.bones) R[b[0]] = new THREE.Vector3(...b[2]);
  LEGS = Object.entries(AS.dragon.extra.legs).map(([k, L]) => {
    const hip = new THREE.Vector3(...L.hip), knee = new THREE.Vector3(...L.knee), foot = new THREE.Vector3(...L.foot), front = k[1] === 'F', par = front ? 'body' : 'hips';
    return { k, front, side: k[0] === 'l' ? 1 : -1, par, h: hip.clone().sub(R[par]), foot, d1: knee.clone().sub(hip).normalize(), d2: foot.clone().sub(knee).normalize(), L1: knee.distanceTo(hip), L2: foot.distanceTo(knee),
      group: (front ? 0 : 1) ^ (k[0] === 'l' ? 0 : 1), pole: new THREE.Vector3(k[0] === 'l' ? 0.3 : -0.3, 0, front ? -1 : 1) };
  });
  return LEGS;
}
const _w = new THREE.Vector3(), _l = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _inv = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _f = new THREE.Vector3();
const _wE = new THREE.Vector3(), _wWr = new THREE.Vector3(), _wdH = new THREE.Vector3(), _wdF = new THREE.Vector3(), _wfH = new THREE.Vector3(), _wfF = new THREE.Vector3(), _wwH = new THREE.Vector3(), _wwF = new THREE.Vector3(), _wdT = new THREE.Vector3(), _wfT = new THREE.Vector3(), _wwT = new THREE.Vector3(), _wDead = new THREE.Vector3();
const _wfl2 = new THREE.Quaternion(), _wq1 = new THREE.Quaternion(), _wq2w = new THREE.Quaternion(), _wq2 = new THREE.Quaternion(), _wqw = new THREE.Quaternion(), _wqInv = new THREE.Quaternion();
const _wyAx = new THREE.Vector3(0, 1, 0), _wSw = new THREE.Quaternion(), _wSw2 = new THREE.Quaternion(), _wTipQ = new THREE.Quaternion();
function shapedFlap(ph, asym = 0.28) { return Math.sin(ph) + asym * Math.sin(2.0 * ph - 0.35); }
function carcassLoot() {
  return lootCont([
    { t: 'kingcrown', q: 1, cond: 100 },
    { t: 'dragonpack', q: 1, cond: 100 },
    { t: 'minemap', q: 1, cond: 100 },
    { table: 'armory', n: 3 },
    { t: 'cookedmeat', q: 4 },
  ], (W.seed ^ 0xd4a) >>> 0, 6, 6);
}

// a part of the dragon that can be struck on its own (head, tail); forwards hits to the dragon
class Part {
  constructor(d, name, rad, mul) { this.d = d; this.part = name; this.rad = rad; this.mul = mul; this.pos = new THREE.Vector3(); this.y = 0; this.yaw = 0; this.type = 'part'; this.alert = true; this.noLock = true; this.numY = 2; this.lockY = 1; this.rig = { scale: 1 }; this.name = d.name; }
  get dead() { return this.d.dead; } get hp() { return this.d.hp; } get maxHp() { return this.d.maxHp; }
  takeHit(dmg, poise, from, o = {}) {
    const mul = (this.part === 'wound' && !o.ranged) ? 0.85 : this.mul;
    this.d.takeHit(dmg * mul, poise, from, { ...o, part: this.part }, this);
  }
}

export class Dragon {
  constructor(L) {
    if (!GEO) { GEO = makeGeo('dragon', dragonColour, { 18: 28 }); MEM = membrane(); initHead2Geos(); }
    this.lair = L; this.monster = true;
    this.rig = makeRig('dragon', GEO, SC, dragonMat());
    // membrane shares the skeleton
    const mm = new THREE.SkinnedMesh(MEM, MAT_T); mm.frustumCulled = false; this.rig.mesh.add(mm); mm.bind(this.rig.mesh.skeleton, new THREE.Matrix4());
    this.mem = mm; this.rig.extra.push(mm);
    this.buildSecondHead();
    this.name = 'Vaskhar, the Twin-Headed Wyrm'; this.type = 'boss'; this.active = false; this.alert = false; this.dead = false;
    this.y = groundH(L.sx, L.sz); this.pos = new THREE.Vector3(L.sx, this.y, L.sz); this.yaw = L.syaw; this.vx = 0; this.vz = 0; this.alt = 0; this.vy = 0;
    this.hp = this.maxHp = 2500; this.rad = 2.2; this.numY = 3.8; this.lockY = 2.9;
    this.state = 'sleep'; this.stT = 0; this.cd = 1; this.breathCd = 2; this.flyCd = 8; this.volleyCd = 4; this.buffetCd = 4; this.poiseAcc = 0; this.lastHit = -1;
    this.lie = 1; this.fold = 1; this.airK = 0; this.flapPh = 0; this.jaw = 0; this.gait = 0; this.neckPitch = 0; this.neckYaw = 0;
    this.neck2Pitch = 0; this.neck2Yaw = 0; this.jaw2Open = 0; this.strafeDir = 1;
    this.tailCurl = 0; this.rear = 0; this.claw = 0; this.clawSide = 1; this.bodyDy = 0;
    this.flyPitch = 0; this.flyBank = 0; this.hoverK = 0; this.prevYaw = this.yaw;
    this.legs = legData().map((L) => ({ L, plant: new THREE.Vector3(), from: new THREE.Vector3(), cur: new THREE.Vector3(), t: 1, stepping: false }));
    this.parts = [new Part(this, 'head', 1.1, 1.5), new Part(this, 'head2', 1.1, 1.5), new Part(this, 'tail', 1.3, 0.75), new Part(this, 'hips', 1.25, 0.9)];
    // Small, hard-to-hit Smaug belly weak spot: exposed in flight/rearing, 4x ranged crit only
    this.woundPart = new Part(this, 'wound', 0.46, 4.0);
    this.woundPart.rangedOnly = true;
    this.woundPart.sphere = true;
    this.woundPart.weakSpot = true;
    this.woundPart.numY = 0.25;
    this.woundPart.normal = new THREE.Vector3(0, -1, 0);
    this.mouth = new THREE.Vector3(); this.fdir = new THREE.Vector3(0, 0, 1);
    this.mouth2 = new THREE.Vector3(); this.fdir2 = new THREE.Vector3(0, 0, 1);
    this.light = addLight(0, -50, 0, 0xff7a2a, 18, 0, true); this.light.on = false;
    this.placeFeet();
  }
  buildSecondHead() {
    const b = this.rig.b;
    const mk = (geo) => { const m = new THREE.Mesh(geo, MAT); m.frustumCulled = false; return m; };
    // 4-segment articulated Right Neck anchored symmetrically to the right on b.body
    this.neck2Segs = [];
    let par = b.body;
    for (let i = 0; i < 4; i++) {
      const grp = new THREE.Group();
      if (i === 0) grp.position.set(-0.36, 0.45, 0.70);
      else grp.position.set(0, 0.39, 0.51);
      grp.add(mk(H2.seg[i]));
      par.add(grp);
      if (i === 0) this.rig.extra.push(grp);
      this.neck2Segs.push(grp);
      par = grp;
    }
    this.head2Grp = new THREE.Group();
    this.head2Grp.position.set(0, 0.39, 0.51);
    this.head2Grp.add(mk(H2.head));
    par.add(this.head2Grp);
    this.jaw2 = new THREE.Group();
    this.jaw2.position.set(0, -0.11, 0.18);
    this.jaw2.add(mk(H2.jaw));
    this.head2Grp.add(this.jaw2);
    // matching molten-rimmed obsidian dorsal ridge spines along primary neck & back
    for (let i = 0; i < 5; i++) {
      const sp = mk(H2.spine);
      const s = 1.05 - i * 0.1;
      sp.position.set(0, 0.34 - i * 0.02, -0.16);
      sp.scale.set(s, s, s);
      b['neck' + i].add(sp);
      this.rig.extra.push(sp);
    }
    for (const [bn, y, z, s] of [['body', 0.62, 0.25, 1.3], ['body', 0.58, -0.35, 1.25], ['hips', 0.52, -0.15, 1.1]]) {
      const sp = mk(H2.spine);
      sp.position.set(0, y, z);
      sp.scale.set(s, s, s);
      b[bn].add(sp);
      this.rig.extra.push(sp);
    }
  }
  get scale() { return SC; }
  placeFeet() { const m = this.rig.mesh; m.position.set(this.pos.x, this.y, this.pos.z); m.rotation.set(0, this.yaw, 0); m.updateMatrixWorld(true); for (const l of this.legs) { _w.copy(l.L.foot).applyMatrix4(m.matrixWorld); _w.y = groundH(_w.x, _w.z); l.plant.copy(_w); l.cur.copy(_w); l.stepping = false; } }

  wake() {
    if (this.active || this.dead) return;
    this.active = true; this.alert = true;
    // struck on the wing (flying home after giving up): come down and fight rather than rear up in mid-air
    if (this.alt > 0.05) { claimBossBar(this, { music: true, prio: 3 }); this.goal = { x: this.pos.x, z: this.pos.z, breath: false, home: false }; this.go('land'); return; }
    claimBossBar(this, { music: false, prio: 3 });
    this.alt = 0; this.vy = 0; this.state = 'rise'; this.stT = 0;
    msg('Two horned heads rise from the scorched hoard!', '#e09050');
  }
  // the lair's sleeping spot, and how far the wyrm is from it
  homeDist() { return flat(this.pos.x, this.pos.z, this.lair.sx, this.lair.sz); }
  // break off the fight: the bar and the music go at once, and it flies back to its own lair to sleep (and heal)
  giveUp() {
    this.active = false; this.alert = false; this.roared = false; this.stopBreath();
    releaseBossBar(this);
    this.goFly(this.lair.sx, this.lair.sz, false, true);
  }
  // put it back asleep on the hoard at once (nobody near to see), whatever it was doing
  sendHome() {
    const L = this.lair; this.stopBreath();
    this.y = groundH(L.sx, L.sz); this.pos.set(L.sx, this.y, L.sz); this.yaw = L.syaw; this.prevYaw = L.syaw; this.vx = this.vz = this.vy = 0; this.alt = 0; this.airK = 0; this.lie = 1; this.fold = 1; this.flyPitch = 0; this.flyBank = 0; this.hoverK = 0;
    this.active = false; this.alert = false; this.roared = false; this.hp = this.maxHp; this.goal = null; this.go('sleep');
    releaseBossBar(this);
    this.placeFeet();
  }
  woundExposed() { return this.alt > 1.35 || this.rear > 0.28; }
  takeHit(dmg, poise, from, o = {}) {
    if (this.dead || G.t === this.lastHit) return; this.lastHit = G.t;
    dmg *= o.part ? 1 : 0.85;
    this.hp -= dmg;
    const isWound = o.part === 'wound' && o.ranged;
    const isHead = o.part === 'head' || o.part === 'head2';
    const at = isWound ? this.woundPart : o.part === 'head' ? this.parts[0] : o.part === 'head2' ? this.parts[1] : o.part === 'tail' ? this.parts[2] : this;
    G.spawnDmg?.(at, dmg, { crit: isWound || isHead || o.crit, label: isWound ? 'Weak Spot! 4×' : (isHead || o.crit) ? 'Crit' : '' });
    if (isWound) {
      G.sparks?.(at.pos.x, at.pos.y, at.pos.z, 18);
      G.blood?.(at.pos.x, at.pos.y, at.pos.z, 12);
      sfx.flesh(true); sfx.zalert(this.pos);
      CAM.shake = Math.max(CAM.shake, 0.26);
      msg("Direct hit to the wyrm's scarred belly! (4× Crit)", '#ffcf66');
      poise *= 2.5;
    } else {
      G.blood?.(at.pos.x, at.y + 1.4, at.pos.z, 4); sfx.flesh(o.heavy);
    }
    if (this.hp <= 0) { this.die(); return; }
    if (!this.active) this.wake();
    this.poiseAcc += poise;
    if (this.poiseAcc > 220 && this.alt < 0.5 && !['rise', 'stagger'].includes(this.state)) { this.poiseAcc = 0; this.go('stagger'); sfx.zalert(this.pos); this.stopBreath(); }
  }
  die() {
    this.dead = true; this.active = false; this.alert = false; this.hp = 0; this.vx = this.vz = 0; this.go('dead'); this.stopBreath(); this.light.on = false;
    releaseBossBar(this); sfx.zdie(this.pos); markSlain('dragon'); G.clearBossMarker?.({ kind: 'dragon', x: this.pos.x, z: this.pos.z });
    msg("Vaskhar, the Twin-Headed Wyrm is slain — you recover the King's Crown and Second Map!", '#ffd27a'); G.showVictory?.('Vaskhar, the Twin-Headed Wyrm', 1400); setTimeout(() => sfx.victory(), 1500);
    const cont = carcassLoot();
    G.corpses = G.corpses.filter((c) => c.id !== 'boss:dragon_carcass');
    this.corpse = addCorpse(this.pos.x, this.y, this.pos.z, 'Carcass of the Twin-Headed Wyrm', cont, this.rig, true, 'boss:dragon_carcass');
    dState.carcassCont = { x: this.pos.x, y: this.y, z: this.pos.z, cont };
    dState.hoardOpen = true; addHoard();
  }
  go(s) {
    this.state = s; this.stT = 0; this.hitDone = false; this.hit2Done = false; this.ignited = false; this.shotsFired = 0; this.airShots = 0;
    if (s === 'claw') this.clawSide = -(this.clawSide || 1);
    this.atkYaw = Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
    this.atkDist = Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
  }

  // ---------------- brains ----------------
  think(dt) {
    const L = this.lair, dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz), toP = Math.atan2(dx, dz), ang = wrapA(toP - this.yaw);
    const pv = !P.dead && G.mode === 'play', t = this.stT;
    this.stT += dt; this.cd -= dt; this.breathCd -= dt; this.flyCd -= dt; this.volleyCd -= dt; this.buffetCd -= dt;
    if (!pv && this.active) { this.giveUp(); return; }
    let spd = 0, face = null, turn = 1.1;
    const p2 = this.hp < this.maxHp * 0.55;
    switch (this.state) {
      case 'sleep': {
        this.lie = damp(this.lie, 1, 2, dt); this.fold = damp(this.fold, 1, 2, dt);
        this.vx = this.vz = this.vy = 0; this.alt = 0;
        if (this.homeDist() > 4) { if (d < 160) { this.goFly(L.sx, L.sz, false, true); return; } this.sendHome(); return; }
        if (Math.random() < dt * 0.6) this.puff(false);
        const sm = 1 + bonuses().stealthMul;
        const realmOk = sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 24);
        if (pv && realmOk && (d < (P.crouch ? 15 : 30) * sm || (P.torchLit && d < 38 * sm))) this.wake();
        for (const n of G.noise) if (G.t - n.t < 0.2 && flat(n.x, n.z, this.pos.x, this.pos.z) < n.r + 10 && sameRealm(this.pos.x, this.y, this.pos.z, n.x, n.y ?? P.y, n.z, 18)) this.wake();
        return;
      }
      case 'rise': {
        this.lie = damp(this.lie, 0, 1.6, dt); face = toP; turn = 0.6;
        this.fold = t > 1.3 && t < 3.0 ? damp(this.fold, 0, 4, dt) : damp(this.fold, 1, 3, dt);
        this.neckPitch = t > 1.3 && t < 3.0 ? damp(this.neckPitch, -0.38, 3, dt) : damp(this.neckPitch, 0, 3, dt);
        this.neck2Pitch = t > 1.4 && t < 3.1 ? damp(this.neck2Pitch, -0.44, 3, dt) : damp(this.neck2Pitch, 0, 3, dt);
        this.jaw = t > 1.5 && t < 3.0 ? damp(this.jaw, 0.8, 6, dt) : damp(this.jaw, 0, 6, dt);
        this.jaw2Open = t > 1.6 && t < 3.1 ? damp(this.jaw2Open, 0.85, 6, dt) : damp(this.jaw2Open, 0, 6, dt);
        if (t > 1.55 && !this.roared) { this.roared = true; sfx.bossRoar(); claimBossBar(this, { music: true, prio: 3 }); CAM.shake = Math.max(CAM.shake, 0.4); }
        if (t > 3.4) { this.go('stalk'); this.cd = 0.6; }
        break;
      }
      case 'stalk': {
        if (!pv || flat(P.pos.x, P.pos.z, L.x, L.z) > 95 || (P.inCave && !sameRealm(this.pos.x, this.y, this.pos.z, P.pos.x, P.y, P.pos.z, 24))) { this.giveUp(); break; }
        face = toP; this.fold = damp(this.fold, 1, 3, dt);
        this.jaw = damp(this.jaw, 0.08, 3, dt); this.jaw2Open = damp(this.jaw2Open, 0.08, 3, dt);
        this.neckPitch = damp(this.neckPitch, 0, 3, dt); this.neck2Pitch = damp(this.neck2Pitch, 0, 3, dt);
        this.neckYaw = damp(this.neckYaw, 0, 3, dt); this.neck2Yaw = damp(this.neck2Yaw, 0, 3, dt);
        if (this.cd <= 0) {
          const a = Math.abs(ang);
          if (d < 5.2 && this.buffetCd <= 0) { this.go('buffet'); break; }
          if (d < 7.8 && a < 0.6) { this.go(Math.random() < 0.65 ? 'bite' : 'claw'); break; }
          if (d < 9.5 && a > 1.45) { this.go('tail'); this.spinDir = ang > 0 ? 1 : -1; this.spin0 = this.yaw; sfx.whoosh(1.5); break; }
          if (d > 6.5 && d < 18 && a < 0.65 && this.breathCd <= 0) { this.go('breath'); break; }
          if (d >= 13 && d <= 36 && a < 0.8 && this.volleyCd <= 0) { this.go('volley'); break; }
          if (this.flyCd <= 0 && (d > 24 || (p2 && Math.random() < dt * 0.65) || Math.random() < dt * 0.14)) {
            this.strafeDir = Math.random() < 0.5 ? 1 : -1;
            this.goFly(P.pos.x, P.pos.z, Math.random() < (p2 ? 0.82 : 0.55));
            break;
          }
        }
        spd = d > 7 ? (d > 16 ? (p2 ? 7.0 : 6.2) : 3.4) : 0; turn = d < 8 ? 0.95 : 1.3;
        break;
      }
      case 'stagger': {
        this.lie = damp(this.lie, t < 1.0 ? 0.45 : 0, 4, dt);
        this.neckPitch = damp(this.neckPitch, t < 1.0 ? 0.5 : 0, 4, dt);
        this.neck2Pitch = damp(this.neck2Pitch, t < 1.0 ? 0.48 : 0, 4, dt);
        this.jaw = damp(this.jaw, 0.25, 4, dt); this.jaw2Open = damp(this.jaw2Open, 0.25, 4, dt);
        if (t > 1.7) { this.go('stalk'); this.cd = 0.35; }
        break;
      }
      case 'bite': {
        // Alternating Dual-Head Snapping Bites: Left head snaps at t=0.65 (44 dmg), Right head whips at t=1.25 (46 dmg)
        face = t < 0.32 ? this.atkYaw : (t > 0.72 && t < 1.0 ? toP : null); turn = 3.0;
        const strikeP = clamp(1.45 - (this.atkDist ?? d) * 0.09, 0.55, 1.25);
        // Left (primary) head
        this.neckPitch = t < 0.52 ? damp(this.neckPitch, -0.52, 7, dt) : t < 0.78 ? damp(this.neckPitch, strikeP, 18, dt) : damp(this.neckPitch, 0, 4.5, dt);
        this.neckYaw = t < 0.78 ? damp(this.neckYaw, -0.14, 6, dt) : damp(this.neckYaw, 0, 4, dt);
        this.jaw = t < 0.56 ? damp(this.jaw, 0.85, 8, dt) : t < 0.68 ? damp(this.jaw, 0.92, 10, dt) : damp(this.jaw, 0.05, 14, dt);
        if (!this.hitDone && t > 0.65) {
          this.hitDone = true; _w.copy(this.mouth).addScaledVector(this.fdir, -0.5);
          if (Math.hypot(P.pos.x - _w.x, P.pos.z - _w.z) < 2.65 && Math.abs(P.y + 0.9 - _w.y) < 2.3) { hurtPlayer(44, this.pos, { heavy: true, bleed: 0.5 }); sfx.flesh(true); }
          sfx.zattack(this.pos, true);
        }
        // Right (second) head follow-up snap
        this.neck2Pitch = t < 0.55 ? damp(this.neck2Pitch, -0.22, 4, dt) : t < 1.12 ? damp(this.neck2Pitch, -0.56, 7, dt) : t < 1.38 ? damp(this.neck2Pitch, strikeP, 18, dt) : damp(this.neck2Pitch, 0, 4.5, dt);
        this.neck2Yaw = t > 0.55 && t < 1.38 ? damp(this.neck2Yaw, 0.16, 6, dt) : damp(this.neck2Yaw, 0, 4, dt);
        this.jaw2Open = t < 0.55 ? damp(this.jaw2Open, 0.25, 4, dt) : t < 1.16 ? damp(this.jaw2Open, 0.9, 8, dt) : t < 1.28 ? damp(this.jaw2Open, 0.95, 10, dt) : damp(this.jaw2Open, 0.05, 14, dt);
        if (!this.hit2Done && t > 1.25) {
          this.hit2Done = true; _w.copy(this.mouth2).addScaledVector(this.fdir2, -0.5);
          if (Math.hypot(P.pos.x - _w.x, P.pos.z - _w.z) < 2.75 && Math.abs(P.y + 0.9 - _w.y) < 2.3) { hurtPlayer(46, this.pos, { heavy: true, bleed: 0.6 }); sfx.flesh(true); }
          sfx.zattack(this.pos, true);
        }
        if (t > 1.85) { this.go('stalk'); this.cd = (p2 ? 0.55 : 0.75) + Math.random() * 0.85; }
        break;
      }
      case 'claw': {
        face = t < 0.3 ? this.atkYaw : null; turn = 2.8;
        this.claw = t < 0.75 ? damp(this.claw, 1, 6, dt) : damp(this.claw, 0, 16, dt); this.rear = t < 0.75 ? damp(this.rear, 0.4, 5, dt) : damp(this.rear, 0, 10, dt);
        if (!this.hitDone && t > 0.9) {
          this.hitDone = true; const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), px = this.pos.x + fx * 3.3, pz = this.pos.z + fz * 3.3, py = groundH(px, pz);
          dust(px, py, pz, 12, 1.8); G.shock?.(px, py, pz); sfx.slam(); CAM.shake = Math.max(CAM.shake, 0.3);
          if (flat(P.pos.x, P.pos.z, px, pz) < 2.8 && Math.abs(P.y - this.y) < 2.6) hurtPlayer(38, this.pos, { heavy: true });
        }
        if (t > 1.7) { this.go('stalk'); this.cd = (p2 ? 0.6 : 0.8) + Math.random() * 0.8; }
        break;
      }
      case 'buffet': {
        // Wing-Buffet Gale: clears players hugging underneath the belly
        face = t < 0.35 ? toP : null; turn = 1.6;
        this.rear = t < 0.68 ? damp(this.rear, 0.48, 5, dt) : damp(this.rear, 0, 7, dt);
        this.fold = t < 0.95 ? damp(this.fold, 0, 7, dt) : damp(this.fold, 1, 4, dt);
        this.neckPitch = t < 0.68 ? damp(this.neckPitch, -0.35, 5, dt) : damp(this.neckPitch, 0.1, 6, dt);
        this.neck2Pitch = t < 0.68 ? damp(this.neck2Pitch, -0.35, 5, dt) : damp(this.neck2Pitch, 0.1, 6, dt);
        if (t > 0.65 && t < 1.05) this.flapPh += dt * 4.5 * Math.PI * 2;
        if (!this.hitDone && t > 0.72) {
          this.hitDone = true;
          const gy = groundH(this.pos.x, this.pos.z);
          dust(this.pos.x, gy, this.pos.z, 26, 6.0); G.shock?.(this.pos.x, gy, this.pos.z);
          sfx.whoosh(2.2); CAM.shake = Math.max(CAM.shake, 0.38);
          if (flat(P.pos.x, P.pos.z, this.pos.x, this.pos.z) < 7.5 && Math.abs(P.y - gy) < 3.0) {
            hurtPlayer(22, this.pos, { heavy: true });
          }
        }
        if (t > 0.72 && t < 0.98) {
          const pd = flat(P.pos.x, P.pos.z, this.pos.x, this.pos.z);
          if (pd < 8.5) shove(this.pos.x, this.pos.z, Math.min(8.5, pd + 14 * dt), this.y, 4.0);
        }
        if (t > 1.45) { this.buffetCd = 7 + Math.random() * 4; this.go('stalk'); this.cd = 0.65; }
        break;
      }
      case 'tail': {
        // a whole-body spin with the tail swung out like a flail
        const k = clamp(t / 1.3, 0, 1), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        this.yaw = this.spin0 + this.spinDir * e * Math.PI * 1.7; this.tailCurl = Math.sin(k * Math.PI) * this.spinDir * -0.9;
        if (!this.hitDone && t > 0.25 && t < 1.15) for (const bn of ['tail2', 'tail4', 'tail5']) { this.rig.b[bn].getWorldPosition(_w); if (Math.hypot(P.pos.x - _w.x, P.pos.z - _w.z) < 2.0 && Math.abs(P.y + 0.8 - _w.y) < 2.2) { this.hitDone = true; hurtPlayer(40, { x: _w.x, z: _w.z }, { heavy: true }); sfx.thud(1.4); break; } }
        if (t > 1.6) { this.go('stalk'); this.cd = 0.6 + Math.random() * 0.8; this.tailCurl = 0; }
        break;
      }
      case 'volley': {
        // Dual Magma Meteor Volley: 4 arcing fireballs (2 from each mouth) with early aim-lock
        face = t < 0.55 ? toP : null; turn = 2.4;
        if (t < 0.58) { this.vtx = P.pos.x; this.vtz = P.pos.z; }
        this.rear = t < 1.85 ? damp(this.rear, 0.25, 3, dt) : damp(this.rear, 0, 5, dt);
        this.neckPitch = t < 1.85 ? damp(this.neckPitch, -0.58, 5, dt) : damp(this.neckPitch, 0, 4, dt);
        this.neck2Pitch = t < 1.85 ? damp(this.neck2Pitch, -0.58, 5, dt) : damp(this.neck2Pitch, 0, 4, dt);
        this.jaw = t < 1.85 ? damp(this.jaw, 0.82, 7, dt) : damp(this.jaw, 0, 6, dt);
        this.jaw2Open = t < 1.85 ? damp(this.jaw2Open, 0.82, 7, dt) : damp(this.jaw2Open, 0, 6, dt);
        this.light.on = t < 1.9; this.light.int = t < 0.8 ? t * 1.8 : 1.5 + Math.sin(G.t * 28) * 0.35;
        this.light.pos.copy(this.mouth).lerp(this.mouth2, 0.5);
        if (!this.ignited) { this.ignited = true; sfx.ignite(); }
        const times = [0.85, 1.10, 1.38, 1.63];
        const spreads = [[-2.0, -1.2], [2.0, 1.2], [1.4, -2.1], [-1.4, 2.1]];
        while (this.shotsFired < times.length && t >= times[this.shotsFired]) {
          const i = this.shotsFired++;
          const m = (i % 2 === 0) ? this.mouth : this.mouth2;
          const sp = spreads[i];
          const tx = (this.vtx ?? P.pos.x) + sp[0], tz = (this.vtz ?? P.pos.z) + sp[1];
          this.launchMeteor(m, tx, tz);
        }
        if (t > 2.25) {
          this.light.on = false; this.light.int = 0;
          this.volleyCd = (p2 ? 6.0 : 8.5) + Math.random() * 3.5;
          this.go('stalk'); this.cd = 0.7;
        }
        break;
      }
      case 'breath': this.doBreath(dt, t, d, toP); face = this.state === 'breath' && t < 0.35 ? this.atkYaw : null; turn = 1.8; break;
      case 'takeoff': case 'fly': case 'hover': case 'land': this.doFly(dt, d, toP); return;
      case 'dead': return;
    }
    if (face !== null) this.yaw = dampA(this.yaw, face, turn, dt);
    if (spd > 0 && Math.abs(ang) < 1.2) { this.vx = damp(this.vx, Math.sin(this.yaw) * spd, 3, dt); this.vz = damp(this.vz, Math.cos(this.yaw) * spd, 3, dt); }
    else { this.vx = damp(this.vx, 0, 4, dt); this.vz = damp(this.vz, 0, 4, dt); }
  }
  launchMeteor(from, tx, tz) {
    const ty = groundH(tx, tz) + 0.3;
    const dx = tx - from.x, dz = tz - from.z, dist = Math.hypot(dx, dz);
    const flight = clamp(dist / 21, 0.75, 1.65), grav = 13;
    const vx = dx / flight, vz = dz / flight, vy = (ty - from.y + 0.5 * grav * flight * flight) / flight;
    const mesh = new THREE.Mesh(H2.meteor, MAT);
    mesh.position.copy(from);
    mesh.frustumCulled = false;
    scene.add(mesh);
    dState.shots.push({ x: from.x, y: from.y, z: from.z, vx, vy, vz, grav, t: 0, mesh });
    sfx.ignite();
    for (let k = 0; k < 10; k++) {
      FX.fire.emit(from.x, from.y, from.z, vx * 0.25 + (Math.random() - 0.5) * 4, vy * 0.25 + (Math.random() - 0.5) * 4, vz * 0.25 + (Math.random() - 0.5) * 4, 0.45, 0.35, 1.2, [1.9, 1.0, 0.25], [0.8, 0.12, 0.02], 0.7, 1.4);
    }
  }
  doBreath(dt, t, d, toP) {
    const air = this.state === 'hover';
    // windup: BOTH heads rear back, jaws widen, throats flare bright orange-gold
    if (t < 0.9) {
      this.neckPitch = damp(this.neckPitch, -0.52, 4, dt);
      this.neck2Pitch = damp(this.neck2Pitch, -0.52, 4, dt);
      this.jaw = damp(this.jaw, 0.42, 4, dt);
      this.jaw2Open = damp(this.jaw2Open, 0.42, 4, dt);
      this.light.on = true; this.light.int = t * 1.5;
      this.light.pos.copy(this.mouth).lerp(this.mouth2, 0.5);
      if (!this.ignited) { this.ignited = true; sfx.ignite(); }
    } else if (t < 3.4) {
      if (!this.breathing) { this.breathing = true; sfx.sizzle(); sfx.ignite(); }
      this.jaw = damp(this.jaw, 0.88, 8, dt);
      this.jaw2Open = damp(this.jaw2Open, 0.88, 8, dt);
      // crossing sweeping streams: left & right heads sweep with opposing yaw arcs around player bearing
      const want = clamp(wrapA(toP - this.yaw), -0.75, 0.75);
      const cross = Math.sin((t - 0.9) * 2.5) * 0.26;
      this.neckYaw = damp(this.neckYaw, clamp(want + cross, -0.85, 0.85), 1.4, dt);
      this.neck2Yaw = damp(this.neck2Yaw, clamp(want - cross, -0.85, 0.85), 1.4, dt);
      const hd = Math.max(4, d), wantP = Math.atan2((this.y + this.alt + 3.6 * SC) - (P.y + 0.6), hd) / 0.75;
      const clampedP = clamp(wantP, -0.2, air ? 1.55 : 0.72);
      this.neckPitch = damp(this.neckPitch, clampedP, 2.5, dt);
      this.neck2Pitch = damp(this.neck2Pitch, clampedP, 2.5, dt);
      this.light.int = 1.9 + Math.sin(G.t * 31) * 0.35;
      this.emitFire(dt);
      this.burnT = (this.burnT || 0) - dt;
      if (this.burnT <= 0) { this.burnT = 0.38; this.burnCheck(); }
    } else {
      this.stopBreath();
      this.jaw = damp(this.jaw, 0, 5, dt); this.jaw2Open = damp(this.jaw2Open, 0, 5, dt);
      this.neckYaw = damp(this.neckYaw, 0, 3, dt); this.neck2Yaw = damp(this.neck2Yaw, 0, 3, dt);
    }
    if (t > 4.0) { this.stopBreath(); this.breathCd = 5.5 + Math.random() * 4; if (air) { this.go('land'); } else { this.go('stalk'); this.cd = 0.75; } }
  }
  stopBreath() { this.breathing = false; this.light.on = false; this.light.int = 0; }
  emitFireFrom(m, f, dt, ignite) {
    const n = Math.ceil(64 * dt);
    for (let i = 0; i < n; i++) {
      const sp = 16 + Math.random() * 5, jx = (Math.random() - 0.5) * 0.2, jy = (Math.random() - 0.5) * 0.16, jz = (Math.random() - 0.5) * 0.2;
      FX.fire.emit(m.x + f.x * 0.3, m.y + f.y * 0.3, m.z + f.z * 0.3, (f.x + jx) * sp, (f.y + jy) * sp + 0.55, (f.z + jz) * sp, 0.65 + Math.random() * 0.35, 0.32, 1.6 + Math.random() * 0.8, i % 3 ? [1.75, 0.62, 0.12] : [2.0, 1.15, 0.35], [0.75, 0.1, 0.02], 0.62, 1.55);
    }
    if (Math.random() < 0.38) FX.smoke.emit(m.x + f.x * 9, m.y + f.y * 9 + 1, m.z + f.z * 9, f.x * 3, 1.2, f.z * 3, 2, 1.2, 4, [0.16, 0.14, 0.13], [0.3, 0.29, 0.28], 0.45, 0.8);
    if (ignite) {
      for (let s = 2; s < 22; s += 0.8) {
        const x = m.x + f.x * s, y = m.y + f.y * s, z = m.z + f.z * s;
        if (y < groundH(x, z) + 0.25) { dState.fires.push({ x, z, y: groundH(x, z), t: 4.0 }); break; }
      }
    }
  }
  emitFire(dt) {
    this.patchT = (this.patchT || 0) - dt;
    const ignite = this.patchT <= 0;
    if (ignite) this.patchT = 0.28;
    this.emitFireFrom(this.mouth, this.fdir, dt, ignite);
    this.emitFireFrom(this.mouth2, this.fdir2, dt, ignite);
    this.light.pos.set(
      (this.mouth.x + this.mouth2.x) * 0.5 + (this.fdir.x + this.fdir2.x) * 1.5,
      (this.mouth.y + this.mouth2.y) * 0.5 + (this.fdir.y + this.fdir2.y) * 1.5,
      (this.mouth.z + this.mouth2.z) * 0.5 + (this.fdir.z + this.fdir2.z) * 1.5,
    );
  }
  burnCheck() {
    if (P.dead) return;
    const maxR = this.alt > 1 ? 22 : 17;
    for (const [m, f] of [[this.mouth, this.fdir], [this.mouth2, this.fdir2]]) {
      const px = P.pos.x - m.x, py = P.y + 0.9 - m.y, pz = P.pos.z - m.z, pd = Math.hypot(px, py, pz);
      if (pd > maxR) continue;
      const cos = (px * f.x + py * f.y + pz * f.z) / (pd || 1);
      if (cos > Math.cos(0.35) || pd < 2.5) {
        if (losClear(m.x, m.y, m.z, P.pos.x, P.y + 1, P.pos.z)) {
          const r = hurtPlayer(18, { x: m.x, z: m.z }, { bleed: 0, fire: true, dragonfire: true });
          if (r === 'hit') msg('Scorched by dragonfire!', '#ff9a40');
          return;
        }
      }
    }
  }
  goFly(x, z, breath, home) { this.go('takeoff'); this.goal = { x, z, breath, home }; this.flyCd = 13 + Math.random() * 7; sfx.whoosh(2); }
  doFly(dt, d, toP) {
    const t = this.stT, g = this.goal, gy = groundH(this.pos.x, this.pos.z), p2 = this.hp < this.maxHp * 0.55;
    this.fold = damp(this.fold, 0, 5, dt);
    if (this.state === 'takeoff') {
      this.lie = t < 0.55 ? damp(this.lie, 0.35, 6, dt) : damp(this.lie, 0, 6, dt);
      if (t > 0.55) { this.vy = damp(this.vy, 6.5, 4, dt); this.alt += this.vy * dt; this.airK = damp(this.airK, 1, 3, dt); if (!this.liftDust) { this.liftDust = true; dust(this.pos.x, gy, this.pos.z, 24, 5); if (d < 45) CAM.shake = Math.max(CAM.shake, 0.22 * (1 - d / 45)); } }
      if (this.alt > 6) { this.liftDust = false; this.go('fly'); }
      this.yaw = dampA(this.yaw, Math.atan2(g.x - this.pos.x, g.z - this.pos.z), 1.5, dt);
    } else if (this.state === 'fly') {
      if (!g.home) { g.x = damp(g.x, P.pos.x, 1, dt); g.z = damp(g.z, P.pos.z, 1, dt); }
      const gx = g.x - this.pos.x, gz = g.z - this.pos.z, gd = Math.hypot(gx, gz), want = Math.atan2(gx, gz);
      this.yaw = dampA(this.yaw, want, g.home && gd < 25 ? 4 : 1.6, dt);
      const sp = clamp(gd * 0.9, g.home ? 1.5 : 3.5, 13.5);
      this.vx = damp(this.vx, Math.sin(this.yaw) * sp, 2, dt); this.vz = damp(this.vz, Math.cos(this.yaw) * sp, 2, dt);
      this.alt = damp(this.alt, 8.0, 2.0, dt);
      if (g.breath && gd < 11 && !g.home) { this.go('hover'); this.breathCd = 0; }
      else if (g.home ? gd < 3 : (gd < 7 || t > 9)) this.go('land');
      else if (g.home && t > 90) { this.sendHome(); return; }
    } else if (this.state === 'hover') {
      if (p2) {
        // Phase 2 Aerial Twin-Fire Strafe: circles sideways while unleashing twin crossfire + magma meteors
        const sx = Math.cos(toP) * this.strafeDir * 4.2, sz = -Math.sin(toP) * this.strafeDir * 4.2;
        this.vx = damp(this.vx, sx, 2.2, dt); this.vz = damp(this.vz, sz, 2.2, dt);
        if (this.airShots === 0 && t > 1.65) { this.airShots = 1; this.launchMeteor(this.mouth, P.pos.x + (Math.random() - 0.5) * 2, P.pos.z + (Math.random() - 0.5) * 2); }
        if (this.airShots === 1 && t > 2.55) { this.airShots = 2; this.launchMeteor(this.mouth2, P.pos.x + (Math.random() - 0.5) * 2, P.pos.z + (Math.random() - 0.5) * 2); }
      } else {
        this.vx = damp(this.vx, 0, 2.5, dt); this.vz = damp(this.vz, 0, 2.5, dt);
      }
      this.alt = damp(this.alt, 7.6, 2, dt);
      if (t < 0.35) this.yaw = dampA(this.yaw, this.atkYaw, 2.0, dt);
      else if (t >= 0.9) this.yaw = dampA(this.yaw, toP, 0.55, dt);
      this.doBreath(dt, t, d, toP);
    } else if (this.state === 'land') {
      this.vx = damp(this.vx, 0, 1.6, dt); this.vz = damp(this.vz, 0, 1.6, dt);
      this.vy = Math.min(this.vy - 14.5 * dt, -2); this.alt += this.vy * dt;
      if (!g.home) this.yaw = dampA(this.yaw, toP, 1.5, dt);
      else { this.pos.x = damp(this.pos.x, g.x, 2.5, dt); this.pos.z = damp(this.pos.z, g.z, 2.5, dt); this.yaw = dampA(this.yaw, this.lair.syaw, 1.2, dt); }
      if (this.alt <= 0) {
        if (g.home) { this.pos.x = g.x; this.pos.z = g.z; this.y = groundH(g.x, g.z); this.vx = this.vz = 0; }
        this.alt = 0; this.vy = 0; this.airK = 0; this.placeFeet();
        dust(this.pos.x, gy, this.pos.z, 34, 6); G.shock?.(this.pos.x, gy, this.pos.z); if (d < 45) { sfx.slam(); CAM.shake = Math.max(CAM.shake, 0.52 * (1 - d / 45)); }
        if (!g.home) {
          // fiery 6m shockwave crash slam
          for (let k = 0; k < 6; k++) {
            const a = k / 6 * Math.PI * 2 + Math.random() * 0.4, fx = this.pos.x + Math.cos(a) * 4.2, fz = this.pos.z + Math.sin(a) * 4.2;
            dState.fires.push({ x: fx, z: fz, y: groundH(fx, fz), t: 3.5 });
          }
          if (flat(P.pos.x, P.pos.z, this.pos.x, this.pos.z) < 6.0 && Math.abs(P.y - gy) < 2.8) {
            hurtPlayer(36, this.pos, { heavy: true, fire: true, dragonfire: true });
          }
        }
        if (g.home) { this.go('sleep'); this.active = false; this.alert = false; this.roared = false; this.hp = this.maxHp; this.yaw = this.lair.syaw; releaseBossBar(this); }
        else { this.go('stalk'); this.cd = 0.85; }
      }
    }
    this.airK = this.state === 'land' && this.alt < 2.5 ? damp(this.airK, 0, 4, dt) : this.state === 'takeoff' && t < 0.55 ? this.airK : damp(this.airK, 1, 3, dt);
    const flapRate = this.state === 'takeoff' ? 1.45 : this.state === 'hover' ? 1.28 : this.state === 'land' ? 1.18 : 1.04;
    const prev = Math.sin(this.flapPh); this.flapPh += dt * flapRate * Math.PI * 2;
    if (prev > 0 && Math.sin(this.flapPh) <= 0) { const dd = flat(P.pos.x, P.pos.z, this.pos.x, this.pos.z); if (dd < 50) sfx.whoosh(1.6 - dd / 40); if (this.alt < 4) dust(this.pos.x, gy, this.pos.z, 6, 4); }
  }
  puff(big) { // smoke curling from both sets of nostrils
    const b = this.rig.b.head; b.getWorldPosition(_w); _f.set(0, 0, 1).applyQuaternion(b.getWorldQuaternion(_q));
    for (let i = 0; i < (big ? 5 : 2); i++) FX.smoke.emit(_w.x + _f.x * 1.3, _w.y + 0.1, _w.z + _f.z * 1.3, _f.x * 0.3, 0.4, _f.z * 0.3, 2.5, 0.3, 1.4, [0.3, 0.29, 0.28], [0.5, 0.5, 0.5], 0.35, 0.3);
    if (this.head2Grp) {
      this.head2Grp.getWorldPosition(_w); _f.set(0, 0, 1).applyQuaternion(this.head2Grp.getWorldQuaternion(_q));
      for (let i = 0; i < (big ? 5 : 2); i++) FX.smoke.emit(_w.x + _f.x * 1.2, _w.y + 0.1, _w.z + _f.z * 1.2, _f.x * 0.3, 0.4, _f.z * 0.3, 2.5, 0.3, 1.4, [0.3, 0.29, 0.28], [0.5, 0.5, 0.5], 0.35, 0.3);
    }
  }

  // ---------------- body ----------------
  update(dt) {
    if (!this.dead && !(Number.isFinite(this.pos.x) && Number.isFinite(this.pos.z) && Number.isFinite(this.y) && Number.isFinite(this.alt))) this.sendHome();
    const far = flat(this.pos.x, this.pos.z, P.pos.x, P.pos.z) > 220;
    if (far && this.active && !this.dead) this.giveUp();
    this.rig.mesh.visible = !far;
    if (!this.dead) this.think(dt); else { this.stT += dt; this.vx = damp(this.vx, 0, 4, dt); this.vz = damp(this.vz, 0, 4, dt); if (this.alt > 0) { this.vy -= 14 * dt; this.alt = Math.max(0, this.alt + this.vy * dt); } }
    const air = this.alt > 0.05;
    if (Math.abs(this.vx) + Math.abs(this.vz) > 0.01) { if (air) { this.pos.x += this.vx * dt; this.pos.z += this.vz * dt; } else step(this, this.vx, this.vz, dt, 1.7, 3); }
    this.y = damp(this.y, groundH(this.pos.x, this.pos.z), 6, dt);
    this.pos.y = this.y + this.alt;
    if (far) return;
    this.animate(dt);
    // hit parts follow the bones + second articulated head
    const b = this.rig.b;
    b.head.getWorldPosition(_w); this.parts[0].y = _w.y - 1.0; this.parts[0].pos.set(_w.x, this.parts[0].y, _w.z);
    if (this.head2Grp) { this.head2Grp.getWorldPosition(_w); this.parts[1].y = _w.y - 1.0; this.parts[1].pos.set(_w.x, this.parts[1].y, _w.z); }
    b.tail3.getWorldPosition(_w); this.parts[2].y = _w.y - 1.0; this.parts[2].pos.set(_w.x, this.parts[2].y, _w.z);
    b.hips.getWorldPosition(_w); this.parts[3].y = this.alt > 1.0 ? _w.y - 0.95 : this.y + this.alt; this.parts[3].pos.set(_w.x, this.parts[3].y, _w.z);
    // Keep the small underside belly weak spot locked tightly to Vaskhar's left breast in world space
    _w.copy(WOUND_LOCAL).applyMatrix4(b.body.matrixWorld);
    this.woundPart.pos.copy(_w); this.woundPart.y = _w.y;
    this.woundPart.normal.set(0, -1, 0).applyQuaternion(b.body.getWorldQuaternion(_q)).normalize();
  }
  animate(dt) {
    const m = this.rig.mesh, b = this.rig.b, air = this.airK, groundK = 1 - air, dead = this.dead ? Math.min(1, this.stT / 1.6) : 0;
    resetPose(this.rig);
    const spd = Math.hypot(this.vx, this.vz);
    m.position.set(this.pos.x, this.y + this.alt, this.pos.z); m.rotation.set(0, this.yaw, 0);
    // Advance walk gait only while grounded so airborne cruising never triggers side-to-side rocking
    this.gait += dt * (0.8 + spd * 0.45) * groundK;
    const breathe = Math.sin(G.t * (this.state === 'sleep' ? 0.9 : 1.6)) * 0.04;
    // Raptor Power-Hover aerial posture, turn-banking roll, and aerodynamic lift heave
    const wantHover = (this.state === 'hover' || this.state === 'takeoff' || (this.state === 'land' && this.alt < 4.5)) ? 1 : 0;
    this.hoverK = damp(this.hoverK, air > 0.05 && !this.dead ? wantHover : 0, 3.5, dt);
    const hK = this.hoverK;
    const yawVel = dt > 1e-4 ? wrapA(this.yaw - this.prevYaw) / dt : 0;
    this.prevYaw = this.yaw;
    const wantBank = air * (1 - hK * 0.72) * clamp(-yawVel * 0.36, -0.38, 0.38);
    this.flyBank = damp(this.flyBank, this.dead ? 0 : wantBank, 4.5, dt);
    const wantAirPitch = this.state === 'hover' ? -0.48 : this.state === 'takeoff' ? -0.42 : this.state === 'land' ? -0.34 : -0.10;
    this.flyPitch = damp(this.flyPitch, air > 0.05 && !this.dead ? wantAirPitch : 0, 4.2, dt);
    const liftWave = -Math.sin(this.flapPh - 0.95);
    const heave = air * (1 - dead) * liftWave * lerp(0.18, 0.24, hK);
    // body height from the feet, lying down, rearing, and smooth aerial lift buoyancy
    let fy = 0, by = 0; for (const l of this.legs) { if (l.L.front) fy += l.cur.y; else by += l.cur.y; } fy /= 2; by /= 2;
    const base = ((fy + by) / 2 - this.y) / SC;
    const lie = Math.max(this.lie, dead);
    b.body.position.y += base * groundK - lie * 1.25 + breathe * (1 - air * 0.4) + this.rear * 0.45 + heave / SC;
    const groundPitch = -Math.atan2(fy - by, 2.3 * SC) * (1 - lie);
    const bodyPitch = lerp(groundPitch, this.flyPitch + liftWave * 0.042 * (1 - dead), air);
    const walkWig = Math.sin(this.gait * Math.PI) * Math.min(1, spd / 3) * groundK;
    b.body.rotation.set(bodyPitch - this.rear * 0.45, walkWig * 0.05 - this.flyBank * 0.12, this.flyBank + dead * 0.5 * (this.deadSide || 1));
    b.hips.rotation.set(this.rear * 0.4 + air * (1 - dead) * (-bodyPitch * 0.22 + lerp(0.04, 0.18, hK)), -walkWig * 0.06 + this.flyBank * 0.22, this.flyBank * 0.15);
    // primary (left) neck: splayed outward left at base (+0.28 yaw), vestibular-stabilized in flight
    const sl = this.state === 'sleep' ? this.lie : 0;
    const stabPitch = -bodyPitch * 0.85 * air * (1 - dead);
    b.neck0.position.x += 0.16;
    for (let i = 0; i < 5; i++) {
      const nb = b['neck' + i];
      const splayY = i === 0 ? 0.28 : -0.055;
      const hoverCurve = air * hK * (1 - dead) * (i < 2 ? -0.05 : 0.07);
      nb.rotation.set(
        (this.neckPitch + stabPitch * 0.75) * 0.2 + hoverCurve + sl * 0.28 + dead * 0.3 + Math.sin(G.t * 0.9 + i * 0.8) * 0.018,
        this.neckYaw * 0.2 + splayY - this.flyBank * 0.15 + sl * 0.36 + Math.sin(G.t * 0.75 + i * 0.6) * 0.016 * (1 - sl),
        -this.flyBank * 0.10,
      );
    }
    b.head.rotation.set(-this.neckPitch * 0.25 + stabPitch * 0.25 + sl * 0.2 + dead * 0.2, this.neckYaw * 0.1 - this.flyBank * 0.18, -this.flyBank * 0.35 + dead * 0.6);
    b.jaw.rotation.x = Math.max(this.jaw, dead * 0.5) * 0.7;
    // second (right) neck + sculpted horned head + hinged jaw: independent swaying, rearing & aerial gaze stabilization
    if (this.neck2Segs) {
      for (let i = 0; i < 4; i++) {
        const sg = this.neck2Segs[i];
        const splayY = i === 0 ? -0.28 : 0.072;
        const hoverCurve = air * hK * (1 - dead) * (i < 2 ? -0.06 : 0.08);
        const swayP = Math.sin(G.t * 1.15 + 1.9 + i * 0.85) * 0.022 * (1 - dead);
        const swayY = Math.cos(G.t * 0.88 + 1.1 + i * 0.65) * 0.020 * (1 - sl) * (1 - dead);
        sg.rotation.set(
          (this.neck2Pitch + stabPitch * 0.75) * 0.25 + hoverCurve + sl * 0.32 + dead * 0.34 + swayP,
          this.neck2Yaw * 0.25 + splayY - this.flyBank * 0.15 - sl * 0.34 + swayY,
          -this.flyBank * 0.10,
        );
      }
      this.head2Grp.rotation.set(
        -this.neck2Pitch * 0.22 + stabPitch * 0.25 + sl * 0.18 + dead * 0.22 + Math.sin(G.t * 1.3 + 0.7) * 0.02 * (1 - dead),
        this.neck2Yaw * 0.12 - this.flyBank * 0.18 + Math.cos(G.t * 0.95) * 0.03 * (1 - sl),
        -this.flyBank * 0.35 - dead * 0.55,
      );
      this.jaw2.rotation.x = Math.max(this.jaw2Open, dead * 0.5) * 0.68;
    }
    // tail: smooth aerodynamic rudder wave in flight, lazy ground sway & spin curl on foot
    for (let i = 0; i < 6; i++) {
      const tb = b['tail' + i];
      const airPitch = air * (1 - dead) * (lerp(0.01, 0.06, hK) + Math.sin(this.flapPh - 1.4 - i * 0.45) * (0.025 + i * 0.008));
      const gndPitch = (-0.04 + sl * 0.05) * groundK;
      const airYaw = air * (1 - dead) * (Math.sin(G.t * 1.9 - i * 0.55) * 0.052 * (0.6 + i * 0.25) + this.flyBank * (0.24 + i * 0.05));
      const gndYaw = groundK * (Math.sin(G.t * 1.1 - i * 0.7) * 0.05 * (1 + i * 0.3) * (1 - sl) + Math.sin(this.gait * Math.PI - i * 0.8) * 0.05 * Math.min(1, spd / 3));
      tb.rotation.set(gndPitch + airPitch, gndYaw + airYaw + this.tailCurl * 0.35 - sl * 0.4, 0);
    }
    // wings (Raptor Power-Hover: 3-axis figure-8 rowing sweep + tucked upstroke + wingtip whip)
    this.wings(air, dead, hK);
    m.updateMatrixWorld(true);
    // legs
    const mw = m.matrixWorld, thr = 0.75 * SC, stepDur = clamp(0.55 / (1 + spd * 0.25), 0.25, 0.55);
    const busy = [false, false]; for (const l of this.legs) if (l.stepping) busy[l.L.group] = true;
    for (const l of this.legs) {
      _w.copy(l.L.foot).applyMatrix4(mw); _w.x += this.vx * 0.3; _w.z += this.vz * 0.3; _w.y = groundH(_w.x, _w.z);
      if (air > 0.5 || dead) { l.cur.copy(_w); l.plant.copy(_w); l.stepping = false; continue; }
      if (!l.stepping) { const dd = l.plant.distanceTo(_w); if (dd > thr * 4) { l.plant.copy(_w); } else if ((dd > thr || (this.state === 'tail' && dd > 0.3)) && !busy[1 - l.L.group]) { l.stepping = true; l.t = 0; l.from.copy(l.plant); busy[l.L.group] = true; } }
      if (l.stepping) { l.t += dt / (this.state === 'tail' ? 0.18 : stepDur); const k = Math.min(l.t, 1), e = k * k * (3 - 2 * k); l.cur.lerpVectors(l.from, _w, e); l.cur.y += Math.sin(Math.PI * k) * 0.5 * SC; if (l.t >= 1) { l.stepping = false; l.plant.copy(_w); l.cur.copy(_w); if (spd > 1) { const dd = flat(P.pos.x, P.pos.z, this.pos.x, this.pos.z); if (dd < 30) { sfx.thud(1 - dd / 30); CAM.shake = Math.max(CAM.shake, 0.05 * (1 - dd / 30)); } } } }
      else l.cur.copy(l.plant);
    }
    for (const l of this.legs) {
      const Ld = l.L, par = b[Ld.par];
      _inv.copy(par.matrixWorld).invert(); _l.copy(l.cur).applyMatrix4(_inv);
      // tucked sleekly in cruise / ready-to-pounce in hover / folded in sleep & death / raised claw
      let k = 0;
      if (air > 0.01) {
        const drop = lerp(Ld.front ? 0.92 : 0.72, Ld.front ? 1.15 : 1.05, hK);
        const sweep = lerp(Ld.front ? 0.45 : -1.42, Ld.front ? 0.68 : -0.85, hK);
        _a.set(Ld.h.x * 1.08, Ld.h.y - drop + liftWave * 0.05, Ld.h.z + sweep);
        k = air;
      }
      if (lie > 0.01) { _b.set(Ld.h.x * 1.4, Ld.h.y - 0.7, Ld.h.z + (Ld.front ? 0.9 : -0.2)); if (k) _a.lerp(_b, lie); else _a.copy(_b); k = Math.max(k, lie * 0.8); }
      if (this.claw > 0.01 && Ld.front && Ld.side === (this.clawSide || 1)) { _a.set(Ld.h.x, Ld.h.y + 0.2, Ld.h.z + 1.6); k = Math.max(k, this.claw); }
      if (k > 0) _l.lerp(_a, Math.min(1, k));
      ik2(b[Ld.k + 'u'], b[Ld.k + 'l'], Ld.h, Ld.d1, Ld.d2, Ld.L1, Ld.L2, _l, Ld.pole);
    }
    m.updateMatrixWorld(true);
    // both mouths, for twin dragonfire breath & magma meteors
    b.head.getWorldPosition(_w); b.head.getWorldQuaternion(_q);
    this.mouth.set(0, -0.05, 1.2 * SC).applyQuaternion(_q).add(_w); this.fdir.set(0, -0.12, 1).normalize().applyQuaternion(_q);
    if (this.head2Grp) {
      this.head2Grp.getWorldPosition(_w); this.head2Grp.getWorldQuaternion(_q);
      this.mouth2.set(0, -0.05, 1.15 * SC).applyQuaternion(_q).add(_w); this.fdir2.set(0, -0.12, 1).normalize().applyQuaternion(_q);
    }
    if (this.state !== 'breath' && this.state !== 'hover' && this.state !== 'volley' && !this.dead && Math.random() < dt * 0.3) this.puff(false);
  }
  wings(air, dead, hoverK = 0) {
    const b = this.rig.b, X = AS.dragon.extra.wings, fold = Math.max(this.fold * (1 - air), dead ? 0.4 : 0);
    const ph = this.flapPh, liveAir = air * (1 - dead);
    const sMain = shapedFlap(ph, 0.28), sLag = shapedFlap(ph - 0.85, 0.20), sTip = shapedFlap(ph - 1.25, 0.14);
    const upVel = Math.max(0, Math.cos(ph)), downVel = Math.max(0, -Math.cos(ph));
    const ampH = lerp(0.64, 0.74, hoverK), sweepAmp = lerp(0.22, 0.34, hoverK);
    const flapH = liveAir * (sMain * ampH + lerp(0.05, 0.10, hoverK));
    const flapF = flapH + liveAir * (sLag * 0.34 - upVel * 0.22);
    const flapTip = liveAir * (sTip * 0.32 - upVel * 0.16);
    const sweepH = liveAir * ((downVel - upVel * 0.65) * sweepAmp + lerp(-0.06, 0.12, hoverK));
    const sweepF = sweepH * 0.85 - liveAir * downVel * 0.08;
    const tuckF = liveAir * upVel * upVel * 0.32;
    const tuckT = liveAir * upVel * 0.40;
    for (const s of ['l', 'r']) {
      const sg = s === 'l' ? 1 : -1, w = X[s];
      const S = _a.fromArray(w.shoulder), E = _wE.fromArray(w.elbow), Wr = _wWr.fromArray(w.wrist);
      const dH = _wdH.subVectors(E, S).normalize(), dF = _wdF.subVectors(Wr, E).normalize();
      // spread (as modelled) and folded directions, in the body's frame
      const fH = _wfH.set(sg * 0.32, 0.55, -0.77).normalize(), fF = _wfF.set(sg * 0.18, -0.42, 0.89).normalize();
      const fl = _q2.setFromAxisAngle(_f.set(0, 0, 1), sg * flapH), fl2 = _wfl2.setFromAxisAngle(_f, sg * flapF);
      _wSw.setFromAxisAngle(_wyAx, -sg * sweepH); _wSw2.setFromAxisAngle(_wyAx, -sg * sweepF);
      const wantH = _wwH.copy(dH).lerp(fH, Math.max(fold, tuckF * 0.25)).normalize().applyQuaternion(fl).applyQuaternion(_wSw);
      const wantF = _wwF.copy(dF).lerp(fF, Math.max(fold, tuckF)).normalize().applyQuaternion(fl2).applyQuaternion(_wSw2);
      if (dead) wantH.lerp(_wDead.set(sg, -0.25, -0.2).normalize(), dead * 0.6).normalize();
      const q1 = _wq1.setFromUnitVectors(dH, wantH); b[s + 'W1'].quaternion.copy(q1);
      const q2w = _wq2w.setFromUnitVectors(dF, wantF);
      const q2 = _wq2.copy(q1).invert().multiply(q2w); b[s + 'W2'].quaternion.copy(q2);
      _wqInv.copy(q2w).invert(); // W3 follows W2
      for (let i = 0; i < 4; i++) {
        const dT = _wdT.fromArray(w.tips[i]).sub(Wr).normalize();
        const fT = _wfT.set(sg * (0.12 + i * 0.02), 0.22 - i * 0.16, -1).normalize();
        _wTipQ.setFromAxisAngle(_f.set(0, 0, 1), sg * (flapF + flapTip * (0.45 + i * 0.22)));
        const wantT = _wwT.copy(dT).lerp(fT, Math.max(fold, tuckT * (0.75 + i * 0.08))).normalize().applyQuaternion(_wTipQ).applyQuaternion(_wSw2);
        const qw = _wqw.setFromUnitVectors(dT, wantT);
        b[s + 'F' + i].quaternion.copy(_wqInv).multiply(qw);
      }
    }
  }
  targets(out) {
    if (this.dead || !this.rig.mesh.visible) return;
    if (this.active) for (const p of this.parts) out.push(p);
    if ((this.active || this.alt > 1.35) && this.woundExposed()) out.push(this.woundPart);
    if (this.alt <= 2.5) out.push(this);
  }
  shoveP() {
    if (this.dead || this.alt > 1.5) return;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    shove(this.pos.x + fx * 0.8, this.pos.z + fz * 0.8, 1.7, this.y, 4.0); shove(this.pos.x - fx * 1.4, this.pos.z - fz * 1.4, 1.5, this.y, 4.0);
  }
  dispose() { releaseBossBar(this); this.rig.dispose(); const i = G.lights.indexOf(this.light); if (i >= 0) G.lights.splice(i, 1); }
}

// ---------------- the lair ----------------
const dState = { lair: null, deco: [], cols: [], dragon: null, fires: [], shots: [], hoardOpen: false, hoardCont: null, seed: -1, fireLight: null };
export const dragonState = dState;
export function planDragon(avoid) {
  const sites = (W.plan?.sites || []).filter((s) => !['ruin', 'stones'].includes(s.kind));
  // highest, flattest ground, as far from people and roads as it can be: penalties rather than hard rules so every world gets a lair
  let best = null, bh = -1e9;
  // the lairs belong to the country round the start (W.home); the world goes on past them
  const [hx0, hz0] = W.home || [0, 0];
  for (let x = hx0 - 372; x <= hx0 + 372; x += 12) for (let z = hz0 - 372; z <= hz0 + 372; z += 12) {
    const h = terrainH(x, z); if (isWater(x, z)) continue;
    let pen = 0;
    for (const s of sites) { const m = s.r + (['city', 'town', 'castle'].includes(s.kind) ? 190 : 110), dd = Math.hypot(s.x - x, s.z - z); if (dd < m) pen += (m - dd) * 0.5; }
    const rd = roadDist(x, z); if (rd < 45) pen += (45 - rd) * 0.4;
    for (const a of avoid) { const dd = Math.hypot(a.x - x, a.z - z); if (dd < 80) pen += (80 - dd); }
    let lo = h, hi = h; for (let a = 0; a < 8; a++) { const v = terrainH(x + Math.cos(a * 0.785) * 11, z + Math.sin(a * 0.785) * 11); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (h - (hi - lo) * 1.6 - pen < bh) continue;
    const score = h - (hi - lo) * 1.6 - pen - Math.min(treesNear(x, z, 16).length, 30) * 0.6; // bare rock, not woodland
    if (score > bh) { bh = score; best = { x, z, h }; }
  }
  if (!best) best = { x: hx0 + 300, z: hz0 + 300, h: terrainH(hx0 + 300, hz0 + 300) };
  const r = rng((W.seed ^ 0xd7a90) >>> 0), syaw = r() * 6.28;
  best.syaw = syaw; best.sx = best.x - Math.sin(syaw) * 1.5; best.sz = best.z - Math.cos(syaw) * 1.5;
  best.hx = best.x - Math.sin(syaw) * 7.5; best.hz = best.z - Math.cos(syaw) * 7.5; // hoard behind the sleeper
  dState.lair = best;
}
export function dressDragon() {
  for (const m of dState.deco) { scene.remove(m); m.geometry?.dispose?.(); } dState.deco.length = 0;
  for (const c of dState.cols) { c.on = false; removeCol(c); } dState.cols.length = 0;
  const L = dState.lair; if (!L) return;
  const pr = prims(), r = rng((W.seed ^ 0x1a17) >>> 0), dec = new Deco(), gold = new Deco();
  dState.deco.push(groundPatch(L.x, L.z, 17, [0.3, 0.26, 0.22], 1, 7));
  // a crown of jagged spires, split and leaning outward
  for (let i = 0; i < 11; i++) {
    const a = i / 11 * 6.28 + (r() - 0.5) * 0.3; if (Math.abs(wrapA(a - (L.syaw + Math.PI * 0.0))) < 0.35) continue; // a gap facing the way the wyrm looks
    const rr = 17 + r() * 4, x = L.x + Math.sin(a) * rr, z = L.z + Math.cos(a) * rr, y = groundH(x, z) - 0.6, h = 4 + r() * 6, w = 1.2 + r() * 1.3;
    dec.add(pr.spire, x, y + h / 2, z, Math.cos(a) * 0.12, r() * 6, -Math.sin(a) * 0.12, w * 2, h, w * 2, [0.46, 0.43, 0.4], 11, 0.5, 0.55);
    for (let k = 0; k < 3; k++) { const bx = x + (r() - 0.5) * w * 3, bz = z + (r() - 0.5) * w * 3, bs = 0.6 + r() * 1.2; const by = groundH(bx, bz); dec.add(pr.boulder, bx, by + bs * 0.2, bz, r() * 3, r() * 3, r() * 3, bs * 1.3, bs, bs * 1.1, [0.42, 0.4, 0.37], 11, 0.6, 0.3); dState.cols.push(addCol(bx, bz, bs * 0.5, bs * 0.5, 0, by - 0.3 * bs, by + 0.7 * bs, 'dragonlair')); }
    if (r() < 0.6) { const x2 = x + (r() - 0.5) * 3, z2 = z + (r() - 0.5) * 3, h2 = h * 0.5; const y2 = groundH(x2, z2) - 0.4; dec.add(pr.spire, x2, y2 + h2 / 2, z2, (r() - 0.5) * 0.3, r() * 6, (r() - 0.5) * 0.3, w * 1.3, h2, w * 1.3, [0.38, 0.35, 0.33], 11, 0.5, 0.35); dState.cols.push(addCol(x2, z2, w * 0.5, w * 0.5, 0, y2 - 0.6, y2 + h2, 'dragonlair')); }
    dState.cols.push(addCol(x, z, w * 0.75, w * 0.75, 0, y - 1, y + h, 'dragonlair'));
  }
  // bones of everything it has eaten: ribcages, skulls, long bones
  const bc = [0.8, 0.75, 0.62];
  for (let i = 0; i < 9; i++) {
    const a = r() * 6.28, d = 6 + r() * 9, x = L.x + Math.sin(a) * d, z = L.z + Math.cos(a) * d, y = groundH(x, z), yaw = r() * 6.28, big = 0.8 + r() * 0.9;
    if (i % 3 === 0) { for (let k = 0; k < 7; k++) dec.add(pr.rib, x + Math.sin(yaw) * k * 0.28 * big, y + 0.05, z + Math.cos(yaw) * k * 0.28 * big, 0, yaw + Math.PI / 2, 0, (0.9 - Math.abs(k - 3) * 0.08) * big, (0.9 - Math.abs(k - 3) * 0.08) * big, 0.6, bc, 12); dec.add(pr.cyl, x + Math.sin(yaw) * 0.9 * big, y + 0.08, z + Math.cos(yaw) * 0.9 * big, Math.PI / 2, yaw, 0, 0.12, 2.2 * big, 0.12, bc, 12); }
    else if (i % 3 === 1) { dec.add(pr.sph, x, y + 0.2 * big, z, 0, yaw, 0, 0.45 * big, 0.38 * big, 0.65 * big, bc, 12); for (const sg of [-1, 1]) dec.add(pr.cone, x + Math.cos(yaw) * sg * 0.3 * big, y + 0.45 * big, z - Math.sin(yaw) * sg * 0.3 * big, 0, 0, sg * 1.0, 0.12 * big, 0.6 * big, 0.12 * big, [0.7, 0.66, 0.55], 12); }
    else for (let k = 0; k < 3; k++) dec.add(pr.cyl, x + (r() - 0.5), y + 0.06, z + (r() - 0.5), Math.PI / 2, r() * 6, 0, 0.08, 0.9 + r() * 0.6, 0.08, bc, 12);
  }
  // burnt stumps (these, the boulders, the lesser spires and the hoard's chests are solid like the great spires)
  for (let i = 0; i < 5; i++) { const a = r() * 6.28, d = 12 + r() * 10, x = L.x + Math.sin(a) * d, z = L.z + Math.cos(a) * d, y = groundH(x, z), h = 0.8 + r() * 2.2; dec.add(pr.cyl, x, y + h / 2 - 0.2, z, (r() - 0.5) * 0.2, r() * 6, (r() - 0.5) * 0.2, 0.7, h, 0.7, [0.12, 0.1, 0.09], 9, 1, 0.3); dState.cols.push(addCol(x, z, 0.3, 0.3, 0, y - 0.2, y + h - 0.2, 'dragonlair')); }
  // the hoard: a heaped mound of coin, chests, goblets, blades and shields
  const hx = L.hx, hz = L.hz, hy = groundH(hx, hz);
  gold.add(pr.dome, hx, hy - 0.15, hz, 0, L.syaw, 0, 6.5, 2.0, 5.0, [1.0, 0.74, 0.3], 20, 0.6, 0.12);
  for (let i = 0; i < 10; i++) { const a = r() * 6.28, d = r() * 2.4, x = hx + Math.cos(a) * d * 1.2, z = hz + Math.sin(a) * d, y = groundH(x, z) + (1 - d / 2.6) * 0.9; gold.add(pr.cyl, x, y + 0.15, z, (r() - 0.5) * 0.6, 0, (r() - 0.5) * 0.6, 0.18, 0.3, 0.18, [1, 0.78, 0.35], 20); }
  for (let i = 0; i < 4; i++) { const a = r() * 6.28, x = hx + Math.cos(a) * 3, z = hz + Math.sin(a) * 2.4, y = groundH(x, z); const cry = r() * 6, tilt = (r() - 0.5) * 0.3; dec.add(pr.box, x, y + 0.3, z, 0, cry, tilt, 1.0, 0.6, 0.65, [0.5, 0.36, 0.24], 6); gold.add(pr.box, x, y + 0.3, z, 0, cry, tilt, 1.02, 0.08, 0.67, [0.9, 0.7, 0.3], 20); dState.cols.push(addCol(x, z, 0.5, 0.33, cry, y, y + 0.6, 'dragonlair')); }
  for (let i = 0; i < 6; i++) { const a = r() * 6.28, d = r() * 2, x = hx + Math.cos(a) * d * 1.3, z = hz + Math.sin(a) * d, y = groundH(x, z) + (1 - d / 2.6) * 0.9; dec.add(pr.box, x, y + 0.5, z, (r() - 0.5) * 0.5, r() * 6, (r() - 0.5) * 0.5, 0.08, 1.3, 0.03, [0.75, 0.76, 0.78], 20); dec.add(pr.cyl, x + 0.6, y + 0.15, z, Math.PI / 2 + (r() - 0.5) * 0.6, r() * 6, 0, 0.6, 0.05, 0.6, [0.5, 0.2, 0.15], 6); }
  for (let i = 0; i < 40; i++) { const a = r() * 6.28, d = r() * 2.6, x = hx + Math.cos(a) * d * 1.3, z = hz + Math.sin(a) * d, y = groundH(x, z) + Math.max(0, 1 - d / 2.6) * 1.0 + 0.1; gold.add(pr.box, x, y, z, r() * 3, r() * 3, 0, 0.07, 0.07, 0.07, [1, 0.85, 0.5], 12, 1, 0, true); }
  dState.deco.push(dec.build(MATS.A), gold.build(MATS.A));
  dState.seed = W.seed;
}
function addHoard() {
  const L = dState.lair; if (!L) return;
  if (!dState.hoardCont) dState.hoardCont = lootCont([
    'heavyplate', 'heavygreaves', 'sabatons', 'sallet', 'bascinet', 'dragonshield',
    'wardblade', 'greathelm', { t: 'longsword', cond: 95 },
    { table: 'armory', n: 4 }, { table: 'crypt', n: 3 },
    { t: 'whetstone', q: 3 }, { t: 'poultice', q: 3 }, { t: 'bolt', q: 12 }, { t: 'arrow', q: 16 },
  ], (W.seed ^ 0x40a2d) >>> 0, 8, 8);
  G.corpses = G.corpses.filter((c) => c.id !== 'boss:dragon_hoard' && c.cont !== dState.hoardCont);
  addCorpse(L.hx, groundH(L.hx, L.hz) + 0.6, L.hz, "The wyrm's hoard", dState.hoardCont, null, true, 'boss:dragon_hoard');
}
export function populateDragon() {
  if (!dState.lair) return;
  if (slain('dragon')) {
    addHoard();
    const L = dState.lair;
    const cx = dState.carcassCont ? dState.carcassCont.x : L.sx;
    const cz = dState.carcassCont ? dState.carcassCont.z : L.sz;
    const cy = dState.carcassCont ? dState.carcassCont.y : groundH(cx, cz);
    const cont = dState.carcassCont ? dState.carcassCont.cont : carcassLoot();
    dState.carcassCont = { x: cx, y: cy, z: cz, cont };
    G.corpses = G.corpses.filter((c) => c.id !== 'boss:dragon_carcass' && c.cont !== cont);
    addCorpse(cx, cy, cz, 'Carcass of the Twin-Headed Wyrm', cont, null, true, 'boss:dragon_carcass');
    return;
  }
  if (dState.dragon) clearDragon();   // never two: an old one left behind would keep the boss bar on a wyrm nobody updates
  dState.dragon = new Dragon(dState.lair);
}
export function clearDragon() {
  const d = dState.dragon;
  if (d) { releaseBossBar(d); if (!d.corpse) d.dispose(); else { const i = G.lights.indexOf(d.light); if (i >= 0) G.lights.splice(i, 1); } }
  for (const s of dState.shots) if (s.mesh) scene.remove(s.mesh);
  if (dState.fireLight) dState.fireLight.on = false;
  dState.dragon = null; dState.fires.length = 0; dState.shots.length = 0;
}
export function updateDragon(dt) {
  const d = dState.dragon;
  if (d) { d.update(dt); d.shoveP(); }
  // arcing magma meteors launched by the twin heads
  for (let i = dState.shots.length - 1; i >= 0; i--) {
    const s = dState.shots[i];
    s.t += dt;
    const ax = s.x, ay = s.y, az = s.z;
    s.vy -= s.grav * dt;
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    if (s.mesh) { s.mesh.position.set(s.x, s.y, s.z); s.mesh.rotation.x += dt * 7; s.mesh.rotation.y += dt * 5; }
    for (let k = 0; k < 2; k++) {
      FX.fire.emit(s.x + (Math.random() - 0.5) * 0.35, s.y + (Math.random() - 0.5) * 0.35, s.z + (Math.random() - 0.5) * 0.35, -s.vx * 0.12, 0.8 + Math.random(), -s.vz * 0.12, 0.42, 0.45, 1.35, [2.0, 1.05, 0.28], [0.85, 0.14, 0.02], 0.78, 1.2);
    }
    if (Math.random() < dt * 16) FX.smoke.emit(s.x, s.y, s.z, 0, 1.1, 0, 1.4, 0.55, 2.2, [0.22, 0.17, 0.15], [0.35, 0.32, 0.3], 0.45, 0.6);
    const rf = rayCast(ax, ay, az, s.x, s.y, s.z);
    if (rf < 1) { s.x = lerp(ax, s.x, rf); s.y = lerp(ay, s.y, rf); s.z = lerp(az, s.z, rf); }
    const gy = groundH(s.x, s.z);
    const hitP = rf >= 1 && !P.dead && Math.hypot(P.pos.x - s.x, P.pos.z - s.z) < 1.4 && Math.abs((P.y + 0.9) - s.y) < 1.5;
    if (rf < 1 || s.y <= gy + 0.25 || hitP || s.t > 4.5) {
      if (s.mesh) scene.remove(s.mesh);
      const ey = Math.max(gy, s.y);
      for (let k = 0; k < 24; k++) {
        const a = Math.random() * 6.283, sp = 3 + Math.random() * 7;
        FX.fire.emit(s.x, ey + 0.2, s.z, Math.cos(a) * sp, 1.5 + Math.random() * 5, Math.sin(a) * sp, 0.55 + Math.random() * 0.3, 0.45, 1.9, [2.0, 1.05, 0.28], [0.8, 0.12, 0.02], 0.85, 1.6);
      }
      dust(s.x, gy, s.z, 10, 3.2); G.shock?.(s.x, gy, s.z); sfx.slam();
      const dd = flat(P.pos.x, P.pos.z, s.x, s.z);
      if (dd < 28) CAM.shake = Math.max(CAM.shake, 0.38 * (1 - dd / 32));
      if (!P.dead && dd < 4.2 && Math.abs(P.y - gy) < 2.6) {
        const r = hurtPlayer(34, { x: s.x, z: s.z }, { heavy: true, fire: true, dragonfire: true });
        if (r === 'hit') msg('Blasted by dragonfire magma!', '#ff8438');
      }
      dState.fires.push({ x: s.x, z: s.z, y: gy, t: 5.0 });
      for (let k = 0; k < 2; k++) {
        const a = Math.random() * 6.283, fx = s.x + Math.cos(a) * 1.7, fz = s.z + Math.sin(a) * 1.7;
        dState.fires.push({ x: fx, z: fz, y: groundH(fx, fz), t: 4.0 });
      }
      dState.shots.splice(i, 1);
    }
  }
  // ground fires left by the breath & magma meteors
  let lx = 0, lz = 0, ln = 0;
  for (let i = dState.fires.length - 1; i >= 0; i--) {
    const f = dState.fires[i]; f.t -= dt;
    if (Math.random() < dt * 14) FX.fire.emit(f.x + (Math.random() - 0.5) * 1.6, f.y + 0.1, f.z + (Math.random() - 0.5) * 1.6, 0, 1.6 + Math.random(), 0, 0.5 + Math.random() * 0.4, 0.5, 1.1, [1.4, 0.8, 0.25], [0.8, 0.2, 0.04], 0.55 * Math.min(1, f.t), 0.5);
    if (Math.random() < dt * 2) FX.smoke.emit(f.x, f.y + 1, f.z, 0, 1.2, 0, 2.5, 0.8, 3, [0.18, 0.16, 0.15], [0.35, 0.34, 0.33], 0.35, 0.3);
    f.dmgT = (f.dmgT || 0) - dt;
    if (f.dmgT <= 0 && flat(P.pos.x, P.pos.z, f.x, f.z) < 1.35 && Math.abs(P.y - f.y) < 1.5) { f.dmgT = 0.6; hurtPlayer(8, { x: f.x + 0.01, z: f.z }, { bleed: 0, fire: true, dragonfire: true }); }
    lx += f.x; lz += f.z; ln++;
    if (f.t <= 0) dState.fires.splice(i, 1);
  }
  if (!dState.fireLight) { dState.fireLight = addLight(0, -50, 0, 0xff6a20, 9, 0.9, true); dState.fireLight.on = false; }
  dState.fireLight.on = ln > 0; if (ln) dState.fireLight.pos.set(lx / ln, groundH(lx / ln, lz / ln) + 1, lz / ln);
}
export function dragonTargets(out) { if (dState.dragon) dState.dragon.targets(out); }
