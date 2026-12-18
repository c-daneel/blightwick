// Terrain for an endless world: a quadtree of tiles, each 64 x 64 quads, 256 m across (4 m cells) round the camera and
// twice as coarse with each step out. A tile's edge is stitched to a coarser neighbour (its in-between vertices follow the
// coarse edge), so levels meet without cracks; a short skirt hides any sliver while tiles swap.
// Each tile carries its own ground maps: natural grounds (dirt, rock, litter, sand; snow, scree, mud) and made grounds
// (roads, cobbles, field soil, flagstones) painted from the roads and settlements built there.
import { THREE, clamp, lerp, smooth, vnoise } from './core.js';
import { U, TEX, scene, ATMU } from './gfx.js';
import { W, rawH, chunkHeights, hasHeights, CHUNK, roadDist, holeAt, holesIn, anyHoles, terrainEvents, frame, CAVES } from './world.js';
import { forestAt, biomeAt, REGION } from './terra.js';
import { regionRec, ensurePlan } from './gen.js';

const SZ = [256, 512, 1024, 2048, 4096], TOP = SZ.length - 1, Q = 64, V = Q + 1;
const KS = [0, 0.5, 0.75, 0.75, 0.75];   // a tile splits when the camera is nearer than this many of its own widths
export const TFAR = 1250;                 // nothing is drawn past this (the fog has it all by then)
const TILES = new Map(), SHOWN = new Set();
const tkey = (L, i, j) => L + ':' + i + ',' + j;
const GROUP = new THREE.Group(); GROUP.name = 'terrain';

// ---------------- material ----------------
// grass everywhere, other grounds height-blended over it from three splat maps (per tile)
function terrainMat(t) {
  const m = new THREE.MeshLambertMaterial();
  m.uniforms = { tMat: U.tMat, tNoise: U.tNoise, tSplatA: { value: t.texA || TEX.white }, tSplatB: { value: t.texB || BLACK }, tSplatC: { value: t.texC || BLACK }, uTile: { value: new THREE.Vector4(t.x0, t.z0, t.size, 0) } };
  m.onBeforeCompile = function (sh) {
    for (const k in this.uniforms) sh.uniforms[k] = this.uniforms[k];
    Object.assign(sh.uniforms, ATMU());   // the shared atmosphere: height fog, sun haze, cloud shadows
    let v = sh.vertexShader, f = sh.fragmentShader;
    v = 'attribute vec3 aTint; varying vec3 vTint; varying vec3 vWPos;\n' + v;
    v = v.replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vTint = aTint;');
    f = /* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray tMat; uniform sampler2D tNoise; uniform sampler2D tSplatA; uniform sampler2D tSplatB; uniform sampler2D tSplatC; uniform vec4 uTile;
varying vec3 vTint; varying vec3 vWPos;
` + f;
    f = f.replace('#include <map_fragment>', /* glsl */`
  vec2 uv = vWPos.xz / 3.5;
  float macro = texture2D(tNoise, vWPos.xz / 61.0).r, macro2 = texture2D(tNoise, vWPos.xz / 17.0 + 0.37).g, micro = texture2D(tNoise, vWPos.xz / 3.1).b;
  vec4 col = mix(texture(tMat, vec3(uv, 0.0)), texture(tMat, vec3(uv * 0.37 + 0.21, 0.0)), smoothstep(0.35, 0.65, macro) * 0.6);
  float hg = dot(col.rgb, vec3(0.33)) + 0.1, gw = 1.0;
  vec2 suv = (vWPos.xz - uTile.xy) / uTile.z;
  vec4 sa = texture2D(tSplatA, suv), sb = texture2D(tSplatB, suv), sc = texture2D(tSplatC, suv);
  // each layer is height-blended over what is below it, so edges follow stones and clods rather than a blur
  #define LAYER(w, idx, s, sharp) if (w > 0.01) { vec4 a = texture(tMat, vec3(uv * s, idx)); float ha = dot(a.rgb, vec3(0.33)) + w * 1.25 - 0.45 + (macro2 - 0.5) * 0.35 + (micro - 0.5) * 0.2; float k = smoothstep(-sharp, sharp, ha - hg) * smoothstep(0.0, 0.18, w); col = mix(col, a, k); hg = mix(hg, ha, k); gw *= 1.0 - k; }
  LAYER(sa.r, 1.0, 1.4, 0.06)
  LAYER(sc.b, 19.0, 1.3, 0.06)
  LAYER(sa.b, 22.0, 1.9, 0.06)
  LAYER(sa.a, 24.0, 1.0, 0.06)
  LAYER(sc.g, 23.0, 1.5, 0.05)
  LAYER(sa.g, 11.0, 0.45, 0.06)
  if (sc.r > 0.01) { vec4 a = texture(tMat, vec3(uv * 0.5, 12.0)) * vec4(1.08, 1.12, 1.2, 1.0); float k = smoothstep(0.0, 0.4, sc.r + (macro2 - 0.5) * 0.5 + (micro - 0.5) * 0.25); col = mix(col, a, k); gw *= 1.0 - k; }
  LAYER(sb.b, 1.0, 1.4, 0.05)
  LAYER(sb.r, 19.0, 1.7, 0.04)
  LAYER(sb.g, 2.0, 2.06, 0.03)
  LAYER(sb.a, 3.0, 1.2, 0.03)
  diffuseColor.rgb *= col.rgb * mix(vec3(1.0), pow(max(vTint, 0.0), vec3(2.2)), gw) * (0.88 + 0.24 * macro);`);
    sh.vertexShader = v; sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'terrain2';
  m.userData.cast = false;
  return m;
}
let BLACK = null;
function blackTex() { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; }

// ---------------- the shared index (64 x 64 quads plus a skirt round the edge) ----------------
let INDEX = null;
const NS = 4 * V;   // skirt vertices
function makeIndex(skip) {
  const idx = [];
  for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) {
    if (skip && skip(i, j)) continue;
    const v00 = j * V + i, v10 = v00 + 1, v01 = v00 + V, v11 = v01 + 1; idx.push(v10, v00, v11, v00, v01, v11);
  }
  // skirts: edge vertex k of side s pairs with skirt vertex V*V + s*V + k
  const edge = (s, k) => (s === 0 ? k : s === 1 ? k * V + Q : s === 2 ? Q * V + (Q - k) : (Q - k) * V);
  for (let s = 0; s < 4; s++) for (let k = 0; k < Q; k++) { const a = edge(s, k), b = edge(s, k + 1), c = V * V + s * V + k, d = c + 1; idx.push(a, c, b, b, c, d); }
  return new THREE.BufferAttribute(new Uint16Array(idx), 1);
}
const edgeVert = (s, k) => (s === 0 ? k : s === 1 ? k * V + Q : s === 2 ? Q * V + (Q - k) : (Q - k) * V);

// ---------------- tile building ----------------
function tileRec(L, i, j) {
  const key = tkey(L, i, j); let t = TILES.get(key);
  if (!t) { const size = SZ[L]; t = { key, L, i, j, size, cell: size / Q, x0: i * size, z0: j * size, state: 0, stitch: [1, 1, 1, 1], use: 0, dirtyB: false, holes: false }; TILES.set(key, t); }
  return t;
}
const BIO = {};
function* buildTile(t) {
  t.state = 1;
  // heights, a few rows at a time
  const n = V + 2, H = new Float32Array(n * n), c = t.cell;
  // 4 m tiles read the chunk height cache: fill it a couple of chunks per step (with the ring round the tile)
  if (t.L === 0) { let k = 0; for (let cj = Math.floor(t.z0 / CHUNK) - 1; cj <= Math.floor(t.z0 / CHUNK) + 4; cj++) for (let ci = Math.floor(t.x0 / CHUNK) - 1; ci <= Math.floor(t.x0 / CHUNK) + 4; ci++) { if (!hasHeights(ci, cj)) { chunkHeights(ci, cj); if ((++k & 1) === 0) yield; } } }
  for (let j = -1; j <= Q + 1; j++) {
    for (let i = -1; i <= Q + 1; i++) {
      const x = t.x0 + i * c, z = t.z0 + j * c, ci = Math.floor(x / CHUNK), cj = Math.floor(z / CHUNK);
      if (t.L === 0 || hasHeights(ci, cj)) { const a = chunkHeights(ci, cj); H[(j + 1) * n + i + 1] = a[((z - cj * CHUNK) / 4) * 17 + (x - ci * CHUNK) / 4]; }
      else H[(j + 1) * n + i + 1] = rawH(x, z);
    }
    if (t.L > 0 && (j & 7) === 7) yield;
  }
  t.H = H;
  yield;
  // natural ground maps, in strips
  const S = t.L <= 1 ? 128 : 64, ts = t.size / S, A = new Uint8Array(S * S * 4), C = new Uint8Array(S * S * 4);
  const hAt = (x, z) => { const fx = (x - t.x0) / c + 1, fz = (z - t.z0) / c + 1, i = clamp(Math.floor(fx), 0, n - 2), j = clamp(Math.floor(fz), 0, n - 2), u = fx - i, v = fz - j; return lerp(lerp(H[j * n + i], H[j * n + i + 1], u), lerp(H[(j + 1) * n + i], H[(j + 1) * n + i + 1], u), v); };
  const roads = t.L <= 1;
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const x = t.x0 + (i + 0.5) * ts, z = t.z0 + (j + 0.5) * ts, h = hAt(x, z), e = Math.max(ts * 0.75, 1.5);
      const hx = hAt(x + e, z) - hAt(x - e, z), hz = hAt(x, z + e) - hAt(x, z - e), ny = 2 * e / Math.hypot(hx, 2 * e, hz);
      const b = biomeAt(x, z, BIO), f = forestAt(x, z, h, b), v = vnoise(x / 23, z / 23), v2 = vnoise(x / 41 + 7, z / 41 - 3), rd = roads ? roadDist(x, z) : 1e9, city = roads && inCity(x, z, 6);
      let dirt = Math.max(smooth(5.0, 2.6, rd) * 0.55, smooth(0.72, 0.88, v2) * 0.7 * (1 - b.mtn), city ? 0.35 : 0);
      const snowLine = 150 + vnoise(x / 90 + 3, z / 90 - 5) * 40;
      const rock = Math.max(smooth(0.84, 0.66, ny), smooth(snowLine - 30, snowLine + 30, h) * smooth(0.75, 0.6, ny) , b.mtn * smooth(0.95, 0.85, ny) * 0.6);
      const snow = smooth(snowLine - 8, snowLine + 12, h) * smooth(0.62, 0.78, ny);
      const litter = smooth(0.52, 0.68, f) * (1 - rock), sand = smooth(1.9, 0.7, h) * (1 - rock) * (1 - b.marsh * 0.6);
      const scree = b.mtn * smooth(0.95, 0.8, ny) * (1 - rock * 0.5) * smooth(0.35, 0.6, v) * (1 - snow);
      const mud = b.marsh * smooth(3.2, 1.6, h) * smooth(0.3, 0.55, v2) + smooth(1.4, 0.6, h) * b.wet * 0.5;
      dirt *= 1 - rock * 0.8;
      const k = (j * S + i) * 4;
      A[k] = dirt * 255; A[k + 1] = rock * 255; A[k + 2] = litter * 255; A[k + 3] = sand * 255;
      C[k] = snow * 255; C[k + 1] = clamp(scree, 0, 1) * 255; C[k + 2] = clamp(mud, 0, 1) * 255; C[k + 3] = 0;
    }
    if ((j & 7) === 7) yield;
  }
  t.texA?.dispose(); t.texC?.dispose();
  t.texA = dataTex(A, S); t.texC = dataTex(C, S);
  yield;
  if (t.L <= 2) yield* paintMade(t);
  // grass tint per vertex, in strips
  const tint = new Float32Array((V * V + NS) * 3);
  for (let j = 0; j <= Q; j++) { for (let i = 0; i <= Q; i++) tintAt(t.x0 + i * c, t.z0 + j * c, H[(j + 1) * n + i + 1], tint, (j * V + i) * 3); if ((j & 7) === 7) yield; }
  t.tint = tint;
  makeMesh(t);
  t.state = 2;
}
const inCity = (x, z, m = 0) => { for (const r of W.cityRects) if (x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m) return true; return false; };
function dataTex(d, S) { const t = new THREE.DataTexture(d, S, S); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t; }
// made grounds: roads (skipping stretches inside walls and over bridges), cobbles, field soil, flagstones
let CV = null, CV2 = null;
function* paintMade(t) {
  const S = t.L === 0 ? 512 : t.L === 1 ? 256 : 128, px = S / t.size, P = (x, z) => [(x - t.x0) * px, (z - t.z0) * px];
  const m = 12, bx0 = t.x0 - m, bz0 = t.z0 - m, bx1 = t.x0 + t.size + m, bz1 = t.z0 + t.size + m;
  const boxHit = (x0, z0, x1, z1) => x1 > bx0 && x0 < bx1 && z1 > bz0 && z0 < bz1;
  const hit = (pts) => {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const [x, z] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    return boxHit(x0, z0, x1, z1);
  };
  if (!CV) { CV = document.createElement('canvas'); CV2 = document.createElement('canvas'); }
  if (CV.width !== S) { CV.width = CV.height = S; CV2.width = CV2.height = S; }
  const g = CV2.getContext('2d'), gOut = CV.getContext('2d', { willReadFrequently: true });
  const poly = (pts) => { g.beginPath(); pts.forEach(([x, z], i) => { const [a, b] = P(x, z); if (i) g.lineTo(a, b); else g.moveTo(a, b); }); g.closePath(); g.fill(); };
  const out = new Uint8Array(S * S * 4); let any = false;
  const layers = [
    () => {
      g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = Math.max(4.8 * px, 1); g.strokeStyle = '#fff'; let n = 0;
      for (const road of W.roads) {
        if (road.length < 2) continue;
        let open = false;
        for (let i = 0; i < road.length - 1; i++) {
          const a = road[i], b = road[i + 1];
          if (!boxHit(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]))) { if (open) { g.stroke(); open = false; } continue; }
          const skip = (inCity(a[0], a[1], -1) && inCity(b[0], b[1], -1)) || W.bridges.some((q) => Math.hypot(q.x - a[0], q.z - a[1]) < q.len / 2 + 1 && Math.hypot(q.x - b[0], q.z - b[1]) < q.len / 2 + 1);
          if (skip) { if (open) { g.stroke(); open = false; } continue; }
          if (!open) { g.beginPath(); const [x0, z0] = P(a[0], a[1]); g.moveTo(x0, z0); open = true; }
          const [x1, z1] = P(b[0], b[1]); g.lineTo(x1, z1); n++;
        }
        if (open) g.stroke();
      }
      g.fillStyle = '#fff';
      for (const p of W.paint) if (p.k === 'dirt' && hit(p.pts)) { poly(p.pts); n++; }
      return n;
    },
    () => { g.fillStyle = '#fff'; let n = 0; for (const p of W.paint) if (p.k === 'cobble' && hit(p.pts)) { poly(p.pts); n++; } return n; },
    () => { g.fillStyle = '#fff'; let n = 0; for (const f of W.fields) { const F = frame(f.x, f.z, f.ry), pts = [F.P(-f.w / 2, -f.d / 2), F.P(f.w / 2, -f.d / 2), F.P(f.w / 2, f.d / 2), F.P(-f.w / 2, f.d / 2)]; if (hit(pts)) { poly(pts); n++; } } return n; },
    () => { g.fillStyle = '#fff'; let n = 0; for (const p of W.paint) if (p.k === 'flag' && hit(p.pts)) { poly(p.pts); n++; } return n; },
  ];
  const blurPx = (0.4 * px).toFixed(2);
  for (let ch = 0; ch < 4; ch++) {
    // Draw all vectors crisply with filter='none', then blur ONCE per non-empty channel instead of once per stroke/polygon.
    g.setTransform(1, 0, 0, 1, 0, 0); g.filter = 'none'; g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
    if (!layers[ch]()) continue;
    any = true;
    gOut.setTransform(1, 0, 0, 1, 0, 0); gOut.filter = 'none'; gOut.fillStyle = '#000'; gOut.fillRect(0, 0, S, S);
    gOut.filter = `blur(${blurPx}px)`; gOut.drawImage(CV2, 0, 0);
    gOut.filter = 'none';
    const src = gOut.getImageData(0, 0, S, S).data;
    for (let i = 0, nn = S * S; i < nn; i++) out[i * 4 + ch] = src[i * 4];
    yield;
  }
  t.texB?.dispose(); t.texB = any ? dataTex(out, S) : null;
  t.dirtyB = false;
  if (t.mat) t.mat.uniforms.tSplatB.value = t.texB || BLACK;
}
// the grass colour of the ground: moor grass goes tawny, mountain pasture pale, marsh grass sallow, deep woods darker
function tintAt(x, z, h, tint, o) {
  const b = biomeAt(x, z, BIO), f = forestAt(x, z, h, b), v = vnoise(x / 23, z / 23);
  let r = 0.92 + v * 0.16, g = 0.92 + v * 0.16, bl = 0.9 + v * 0.12;
  if (f > 0.56) { r *= 0.86; g *= 0.9; bl *= 0.84; } else if (f < 0.4) { r *= 1.04; g *= 1.02; bl *= 0.92; }
  const moor = b.hill * (1 - b.wood) * (1 - b.mtn) * smooth(0.5, 0.8, b.hill), alp = b.mtn * smooth(40, 110, h), dark = smooth(0.6, 0.75, b.wood) * 0.12;
  r *= 1 + moor * 0.14 + alp * 0.06 - dark; g *= 1 - moor * 0.02 + alp * 0.0 - dark * 0.6; bl *= 1 - moor * 0.18 + alp * 0.08 - dark;
  r = lerp(r, r * 1.02, b.marsh); g = lerp(g, g * 0.97, b.marsh); bl = lerp(bl, bl * 0.82, b.marsh);
  tint[o] = r; tint[o + 1] = g; tint[o + 2] = bl;
}
// how far a tile's edge skirt hangs (it hides slivers where levels meet); over a cave it would hang into the passages
function skirt(t, lx, lz) {
  const x = t.x0 + lx, z = t.z0 + lz;
  for (const cv of CAVES) { const b = cv.bounds; if (x > b.x0 - 4 && x < b.x1 + 4 && z > b.z0 - 4 && z < b.z1 + 4) return 0.02; }
  if (anyHoles() && holesIn(x - 4, z - 4, x + 4, z + 4).length > 0) return 0.02;
  return t.cell * 1.5;
}
function makeMesh(t) {
  const n = V + 2, H = t.H, c = t.cell, pos = new Float32Array((V * V + NS) * 3), nor = new Float32Array((V * V + NS) * 3), tint = t.tint;
  for (let j = 0; j <= Q; j++) for (let i = 0; i <= Q; i++) {
    const k = j * V + i, h = H[(j + 1) * n + i + 1];
    pos[k * 3] = i * c; pos[k * 3 + 1] = h; pos[k * 3 + 2] = j * c;
    const nx = H[(j + 1) * n + i] - H[(j + 1) * n + i + 2], nz = H[j * n + i + 1] - H[(j + 2) * n + i + 1], ny = 2 * c, l = Math.hypot(nx, ny, nz);
    nor[k * 3] = nx / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = nz / l;
  }
  for (let s = 0; s < 4; s++) for (let k = 0; k <= Q; k++) {
    const e = edgeVert(s, k), d = V * V + s * V + k;
    pos[d * 3] = pos[e * 3]; pos[d * 3 + 1] = pos[e * 3 + 1] - skirt(t, pos[e * 3], pos[e * 3 + 2]); pos[d * 3 + 2] = pos[e * 3 + 2];
    nor[d * 3] = nor[e * 3]; nor[d * 3 + 1] = nor[e * 3 + 1]; nor[d * 3 + 2] = nor[e * 3 + 2];
    tint[d * 3] = tint[e * 3]; tint[d * 3 + 1] = tint[e * 3 + 1]; tint[d * 3 + 2] = tint[e * 3 + 2];
  }
  const g = new THREE.BufferGeometry();
  const rawHL = t.L <= 1 && anyHoles() ? holesIn(t.x0, t.z0, t.x0 + t.size, t.z0 + t.size) : [];
  const HL = t.L === 0 ? rawHL : rawHL.filter((h) => !h.test);
  t.holes = HL.length > 0;
  if (!t.holes) {
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
    g.setIndex(INDEX || (INDEX = makeIndex()));
  } else holeMesh(t, g, HL, pos, nor, tint);
  g.computeBoundingSphere();
  if (t.mesh) {
    if (t.mesh.geometry.index === INDEX) t.mesh.geometry.setIndex(null);
    t.mesh.geometry.dispose(); t.mesh.geometry = g; hmDone.delete(t.key);
  }
  else {
    t.mat = terrainMat(t); t.mesh = new THREE.Mesh(g, t.mat);
    t.mesh.position.set(t.x0, 0, t.z0); t.mesh.updateMatrix(); t.mesh.matrixAutoUpdate = false; t.mesh.userData.noCast = true; t.mesh.visible = false;
    GROUP.add(t.mesh);
  }
  t.mat.uniforms.tSplatA.value = t.texA; t.mat.uniforms.tSplatC.value = t.texC; t.mat.uniforms.tSplatB.value = t.texB || BLACK;
  t.stitch = [1, 1, 1, 1];
  hmDirty = true;
}
// Holes in the ground (cave mouths). A plain hole drops whole cells. A fine hole (one with a test/val) is cut along
// its smooth zero-contour inside the nearest tiles, with a short vertical turf lip that tucks into the cave rim so
// the cut never shows stair-steps or thin floating grass edges. Far tiles leave fine holes shut.
const SUB = 12;
function holeMesh(t, g, HL, pos, nor, tint) {
  const c = t.cell, fineOK = t.L === 0, skip = new Uint8Array(Q * Q), fine = [], SV = SUB + 1;
  const fineVal = (x, z, y) => {
    let best = 1e9;
    for (const h of HL) {
      if (!h.test) continue;
      const b = h.box; if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
      const v = h.val ? h.val(x, z, y) : (h.test(x, z, y) ? -1 : 1);
      if (v < best) best = v;
    }
    return best;
  };
  for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) {
    const x0 = t.x0 + i * c, z0 = t.z0 + j * c;
    let plain = false, fh = false;
    for (const h of HL) { const b = h.box; if (x0 + c < b[0] || x0 > b[2] || z0 + c < b[1] || z0 > b[3]) continue; if (h.test) fh = true; else plain = true; }
    if (plain && holeAt(x0 + c / 2, z0 + c / 2)) { skip[j * Q + i] = 1; continue; }
    if (!fh || !fineOK) continue;
    const k00 = j * V + i, h00 = pos[k00 * 3 + 1], h10 = pos[(k00 + 1) * 3 + 1], h01 = pos[(k00 + V) * 3 + 1], h11 = pos[(k00 + V + 1) * 3 + 1];
    const fv = new Float32Array(SV * SV); let open = 0;
    for (let b = 0; b <= SUB; b++) for (let a = 0; a <= SUB; a++) {
      const u = a / SUB, w = b / SUB, y = u > w ? h00 + (h10 - h00) * u + (h11 - h10) * w : h00 + (h11 - h01) * u + (h01 - h00) * w;
      const v = fineVal(x0 + u * c, z0 + w * c, y); fv[b * SV + a] = v; if (v < 0) open++;
    }
    if (!open) continue;
    skip[j * Q + i] = 1; if (open < SV * SV) fine.push([i, j, fv]);
  }
  const NV0 = V * V + NS, exP = [], exN = [], exT = [];
  const idx = [];
  for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) {
    if (skip[j * Q + i]) continue;
    const v00 = j * V + i, v10 = v00 + 1, v01 = v00 + V, v11 = v01 + 1; idx.push(v10, v00, v11, v00, v01, v11);
  }
  for (let s = 0; s < 4; s++) for (let k = 0; k < Q; k++) {
    const a = edgeVert(s, k), b = edgeVert(s, k + 1), e = V * V + s * V + k, d = e + 1;
    if (holeAt(t.x0 + (pos[a * 3] + pos[b * 3]) * 0.5, t.z0 + (pos[a * 3 + 2] + pos[b * 3 + 2]) * 0.5, (pos[a * 3 + 1] + pos[b * 3 + 1]) * 0.5)) continue;
    idx.push(a, e, b, b, e, d);
  }
  const pushV = (px, py, pz, nx, ny, nz, tr, tg, tb) => { const id = NV0 + exP.length / 3; exP.push(px, py, pz); exN.push(nx, ny, nz); exT.push(tr, tg, tb); return id; };
  const addLip = (e0, e1) => {
    const o0 = (e0 - NV0) * 3, o1 = (e1 - NV0) * 3;
    const dx = exP[o1] - exP[o0], dz = exP[o1 + 2] - exP[o0 + 2], l = Math.hypot(dx, dz); if (l < 1e-4) return;
    const nx = -dz / l * 0.96, ny = -0.28, nz = dx / l * 0.96;
    const s0 = pushV(exP[o0], exP[o0 + 1], exP[o0 + 2], nx, ny, nz, exT[o0], exT[o0 + 1], exT[o0 + 2]);
    const s1 = pushV(exP[o1], exP[o1 + 1], exP[o1 + 2], nx, ny, nz, exT[o1], exT[o1 + 1], exT[o1 + 2]);
    const s0b = pushV(exP[o0], exP[o0 + 1] - 0.36, exP[o0 + 2], nx, ny, nz, exT[o0] * 0.7, exT[o0 + 1] * 0.7, exT[o0 + 2] * 0.7);
    const s1b = pushV(exP[o1], exP[o1 + 1] - 0.36, exP[o1 + 2], nx, ny, nz, exT[o1] * 0.7, exT[o1 + 1] * 0.7, exT[o1 + 2] * 0.7);
    idx.push(s0, s0b, s1, s1, s0b, s1b);
  };
  for (const [i, j, fv] of fine) {
    const base = NV0 + exP.length / 3, k00 = j * V + i, K = [k00, k00 + 1, k00 + V, k00 + V + 1];
    const hh = K.map((k) => pos[k * 3 + 1]);
    for (let b = 0; b <= SUB; b++) for (let a = 0; a <= SUB; a++) {
      const u = a / SUB, w = b / SUB;
      const wt = [(1 - u) * (1 - w), u * (1 - w), (1 - u) * w, u * w];
      const py = u > w ? hh[0] + (hh[1] - hh[0]) * u + (hh[3] - hh[1]) * w : hh[0] + (hh[3] - hh[2]) * u + (hh[2] - hh[0]) * w;
      let n0 = 0, n1 = 0, n2 = 0, t0 = 0, t1 = 0, t2 = 0;
      for (let q = 0; q < 4; q++) { const oq = K[q] * 3, wq = wt[q]; n0 += nor[oq] * wq; n1 += nor[oq + 1] * wq; n2 += nor[oq + 2] * wq; t0 += tint[oq] * wq; t1 += tint[oq + 1] * wq; t2 += tint[oq + 2] * wq; }
      pushV((i + u) * c, py, (j + w) * c, n0, n1, n2, t0, t1, t2);
    }
    const ec = new Map();
    const cut = (u, v, su, sv) => {
      const k = u < v ? u * 1048576 + v : v * 1048576 + u;
      let id = ec.get(k); if (id !== undefined) return id;
      const f = clamp(su / (su - sv), 0, 1), ou = (u - NV0) * 3, ov = (v - NV0) * 3;
      id = pushV(lerp(exP[ou], exP[ov], f), lerp(exP[ou + 1], exP[ov + 1], f), lerp(exP[ou + 2], exP[ov + 2], f),
        lerp(exN[ou], exN[ov], f), lerp(exN[ou + 1], exN[ov + 1], f), lerp(exN[ou + 2], exN[ov + 2], f),
        lerp(exT[ou], exT[ov], f), lerp(exT[ou + 1], exT[ov + 1], f), lerp(exT[ou + 2], exT[ov + 2], f));
      ec.set(k, id); return id;
    };
    const emitTri = (A, B, C, sA, sB, sC) => {
      const nIn = (sA >= 0 ? 1 : 0) + (sB >= 0 ? 1 : 0) + (sC >= 0 ? 1 : 0);
      if (nIn === 0) return;
      if (nIn === 3) { idx.push(A, B, C); return; }
      if (nIn === 1) {
        const [a, b, c2, sa, sb, sc] = sA >= 0 ? [A, B, C, sA, sB, sC] : sB >= 0 ? [B, C, A, sB, sC, sA] : [C, A, B, sC, sA, sB];
        const eb = cut(a, b, sa, sb), ec2 = cut(a, c2, sa, sc);
        idx.push(a, eb, ec2); addLip(eb, ec2);
      } else {
        const [a, b, c2, sa, sb, sc] = sC < 0 ? [A, B, C, sA, sB, sC] : sA < 0 ? [B, C, A, sB, sC, sA] : [C, A, B, sC, sA, sB];
        const ea = cut(a, c2, sa, sc), eb = cut(b, c2, sb, sc);
        idx.push(a, b, eb, a, eb, ea); addLip(eb, ea);
      }
    };
    for (let b = 0; b < SUB; b++) for (let a = 0; a < SUB; a++) {
      const l00 = b * SV + a, l10 = l00 + 1, l01 = l00 + SV, l11 = l01 + 1;
      const v00 = base + l00, v10 = base + l10, v01 = base + l01, v11 = base + l11;
      emitTri(v10, v00, v11, fv[l10], fv[l00], fv[l11]);
      emitTri(v00, v01, v11, fv[l00], fv[l01], fv[l11]);
    }
  }
  const nv = NV0 + exP.length / 3;
  const P2 = new Float32Array(nv * 3), N2 = new Float32Array(nv * 3), T2 = new Float32Array(nv * 3);
  P2.set(pos); N2.set(nor); T2.set(tint.subarray(0, NV0 * 3));
  P2.set(exP, NV0 * 3); N2.set(exN, NV0 * 3); T2.set(exT, NV0 * 3);
  g.setAttribute('position', new THREE.BufferAttribute(P2, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N2, 3)); g.setAttribute('aTint', new THREE.BufferAttribute(T2, 3));
  g.setIndex(new THREE.BufferAttribute(nv > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
}
function disposeTile(t) {
  if (t.mesh) {
    GROUP.remove(t.mesh);
    if (t.mesh.geometry.index === INDEX) t.mesh.geometry.setIndex(null);
    t.mesh.geometry.dispose(); t.mat.dispose(); t.mesh = null; t.mat = null;
  }
  t.texA?.dispose(); t.texB?.dispose(); t.texC?.dispose(); t.texA = t.texB = t.texC = null; t.H = null; t.state = 0; t.gen = null;
  hmDone.delete(t.key);
  SHOWN.delete(t.key); TILES.delete(t.key);
}

// ---------------- choosing tiles ----------------
let want = [], camX = 0, camZ = 0;
const rectDist = (t, x, z) => Math.hypot(Math.max(t.x0 - x, 0, x - t.x0 - t.size), Math.max(t.z0 - z, 0, z - t.z0 - t.size));
function select(x, z) {
  // out to the fog's far edge (and a little past, in case the weather lifts it), never nearer than TFAR
  const out = [], far = Math.max(TFAR, (U.uFog.value.y || 0) * 1.25);
  const visit = (L, i, j) => {
    const s = SZ[L], d = Math.hypot(Math.max(i * s - x, 0, x - (i + 1) * s), Math.max(j * s - z, 0, z - (j + 1) * s));
    if (d > far) return;
    if (L > 0 && d < s * KS[L]) { for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) visit(L - 1, i * 2 + a, j * 2 + b); }
    else out.push(tileRec(L, i, j));
  };
  const s = SZ[TOP], ri = Math.floor(x / s), rj = Math.floor(z / s);
  for (let j = rj - 1; j <= rj + 1; j++) for (let i = ri - 1; i <= ri + 1; i++) visit(TOP, i, j);
  return out;
}
// what to show: wanted tiles that are ready; where one is not, whatever ready tiles cover its ground instead
function cover() {
  const next = new Set(), wantSet = new Set(want.map((t) => t.key));
  const ready = (L, i, j) => { const t = TILES.get(tkey(L, i, j)); return t && t.state === 2 ? t : null; };
  const kids = (L, i, j) => L > 0 ? [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => ready(L - 1, i * 2 + a, j * 2 + b)) : [];
  for (const t of want) {
    if (t.state === 2) { next.add(t.key); continue; }
    // finer tiles already made?
    const k = kids(t.L, t.i, t.j); if (k.length && k.every(Boolean)) { for (const c of k) next.add(c.key); continue; }
    // a coarser ancestor that is ready covers it (and hides any wanted tiles under it)
    for (let L = t.L + 1, i = t.i >> 1, j = t.j >> 1; L <= TOP; L++, i >>= 1, j >>= 1) { const a = ready(L, i, j); if (a) { next.add(a.key); break; } }
  }
  // no tile may show under a shown ancestor
  for (const key of [...next]) { const t = TILES.get(key); for (let L = t.L + 1, i = t.i >> 1, j = t.j >> 1; L <= TOP; L++, i >>= 1, j >>= 1) if (next.has(tkey(L, i, j))) { next.delete(key); break; } }
  for (const key of SHOWN) if (!next.has(key)) { const t = TILES.get(key); if (t?.mesh) t.mesh.visible = false; }
  SHOWN.clear(); for (const key of next) { SHOWN.add(key); const t = TILES.get(key); t.mesh.visible = true; t.use = performance.now(); }
  for (const key of SHOWN) stitch(TILES.get(key));
  // forget tiles that are neither wanted nor shown and have not been for a while
  if (TILES.size > 80) { const old = [...TILES.values()].filter((t) => !SHOWN.has(t.key) && !wantSet.has(t.key) && t.state !== 1).sort((a, b) => a.use - b.use); for (const t of old.slice(0, TILES.size - 64)) disposeTile(t); }
  hmDirty = true;
}
// level of the shown tile just across each edge; a coarser one makes this tile's edge follow it
function stitch(t) {
  const H = t.H, n = V + 2, pa = t.mesh.geometry.attributes.position, p = pa.array, c = t.cell;
  let changed = false;
  for (let s = 0; s < 4; s++) {
    const ex = s === 1 ? t.x0 + t.size + 1 : s === 3 ? t.x0 - 1 : t.x0 + t.size / 2, ez = s === 2 ? t.z0 + t.size + 1 : s === 0 ? t.z0 - 1 : t.z0 + t.size / 2;
    let m = 1;
    for (let L = t.L + 1; L <= TOP; L++) { if (SHOWN.has(tkey(L, Math.floor(ex / SZ[L]), Math.floor(ez / SZ[L])))) { m = 1 << (L - t.L); break; } }
    m = Math.min(m, Q);
    if (t.stitch[s] === m) continue;
    t.stitch[s] = m; changed = true;
    for (let k = 0; k <= Q; k++) {
      // grid position of edge vertex k on side s (sides run 0: z0 west to east, 1: x1 south to north, 2: z1 east to west, 3: x0 north to south)
      const [gi, gj] = s === 0 ? [k, 0] : s === 1 ? [Q, k] : s === 2 ? [Q - k, Q] : [0, Q - k];
      const along = s === 0 || s === 2 ? gi : gj, r = along % m;
      let h;
      if (!r) h = H[(gj + 1) * n + gi + 1];
      else { const a = along - r, b = a + m; const ha = s === 0 || s === 2 ? H[(gj + 1) * n + a + 1] : H[(a + 1) * n + gi + 1], hb = s === 0 || s === 2 ? H[(gj + 1) * n + b + 1] : H[(b + 1) * n + gi + 1]; h = lerp(ha, hb, r / m); }
      const e = gj * V + gi; p[e * 3 + 1] = h;
      const d = V * V + s * V + k; p[d * 3 + 1] = h - skirt(t, gi * c, gj * c);
    }
  }
  // corners belong to two sides; the skirt pair of each side was set above, the grid vertex keeps the last write (both agree at corners)
  if (changed) pa.needsUpdate = true;
}

// ---------------- height map texture (toroidal window round the camera, 4 m texels, 2 km) ----------------
// The shared shaders read uHMap for grass, sway and contact shading; with repeat wrapping a window that scrolls
// with the camera needs no shader change.
const HM = 512, HMC = 4;
let hmTex = null, hmData = null, hmI = null, hmJ = null, hmL = null, hmDirty = false, hmT = 0;
const hmDone = new Set();   // tiles written since the window last moved on
function initHM() {
  hmData = new Uint16Array(HM * HM); hmI = new Int32Array(HM * HM).fill(-2147483648); hmJ = new Int32Array(HM * HM); hmL = new Uint8Array(HM * HM).fill(255);
  hmTex = new THREE.DataTexture(hmData, HM, HM, THREE.RedFormat, THREE.HalfFloatType);
  hmTex.magFilter = hmTex.minFilter = THREE.LinearFilter; hmTex.wrapS = hmTex.wrapT = THREE.RepeatWrapping; hmTex.needsUpdate = true;
  U.uHMap.value = hmTex; U.uHInfo.value.set(-HMC * 0.5, HM * HMC, 1, 0);
}
const toHalf = THREE.DataUtils.toHalfFloat;
function hmWrite(t, cx, cz) {
  if (!t.H) return;
  const n = V + 2, H = t.H, c = t.cell, half = HM * HMC / 2;
  const I0 = Math.max(Math.ceil(t.x0 / HMC), Math.ceil((cx - half) / HMC)), I1 = Math.min(Math.floor((t.x0 + t.size) / HMC), Math.floor((cx + half) / HMC) - 1);
  const J0 = Math.max(Math.ceil(t.z0 / HMC), Math.ceil((cz - half) / HMC)), J1 = Math.min(Math.floor((t.z0 + t.size) / HMC), Math.floor((cz + half) / HMC) - 1);
  const step = c / HMC;
  if (step === 1) {
    for (let J = J0; J <= J1; J++) {
      const j = clamp(Math.round((J * HMC - t.z0) / c), 0, Q), v8 = J & (HM - 1), row = (j + 1) * n + 1;
      for (let I = I0; I <= I1; I++) {
        const u8 = I & (HM - 1), k = v8 * HM + u8;
        if (hmI[k] === I && hmJ[k] === J && hmL[k] < t.L) continue;
        const i = clamp(Math.round((I * HMC - t.x0) / c), 0, Q);
        hmData[k] = toHalf(H[row + i]); hmI[k] = I; hmJ[k] = J; hmL[k] = t.L;
      }
    }
    return;
  }
  for (let J = J0; J <= J1; J++) {
    const fz = (J * HMC - t.z0) / c, j = clamp(Math.floor(fz), 0, Q - 1), v = fz - j, v8 = J & (HM - 1);
    for (let I = I0; I <= I1; I++) {
      const u8 = I & (HM - 1), k = v8 * HM + u8;
      if (hmI[k] === I && hmJ[k] === J && hmL[k] < t.L) continue;
      const fx = (I * HMC - t.x0) / c, i = clamp(Math.floor(fx), 0, Q - 1), u = fx - i;
      const h00 = H[(j + 1) * n + i + 1], h10 = H[(j + 1) * n + i + 2], h01 = H[(j + 2) * n + i + 1], h11 = H[(j + 2) * n + i + 2];
      // same triangle split as the mesh
      const h = u > v ? h00 + (h10 - h00) * u + (h11 - h10) * v : h00 + (h11 - h01) * u + (h01 - h00) * v;
      hmData[k] = toHalf(h); hmI[k] = I; hmJ[k] = J; hmL[k] = t.L;
    }
  }
}
let hmX = 1e9, hmZ = 1e9;
function hmRefresh(cx, cz) {
  if (Math.abs(cx - hmX) > 128 || Math.abs(cz - hmZ) > 128) { hmX = cx; hmZ = cz; hmDone.clear(); }
  // coarse tiles first so finer ones win; each tile once per window position
  const L = [...SHOWN].map((k) => TILES.get(k)).filter((t) => t && t.H && !hmDone.has(t.key)).sort((a, b) => b.L - a.L);
  if (!L.length) return;
  for (const t of L) { hmWrite(t, hmX, hmZ); hmDone.add(t.key); }
  hmTex.needsUpdate = true;
}

// ---------------- public ----------------
export function initTerrain() {
  BLACK = blackTex(); initHM(); scene.add(GROUP);
  terrainEvents.changed = (x0, z0, x1, z1) => markMade(x0, z0, x1, z1, true);
}
// made ground changed (a settlement was built, roads were planned): those tiles repaint; holes also rebuild the mesh
export function markMade(x0, z0, x1, z1, mesh = false) {
  for (const t of TILES.values()) if (t.state >= 1 && t.x0 < x1 && t.x0 + t.size > x0 && t.z0 < z1 && t.z0 + t.size > z0) { if (t.L <= 2) t.dirtyB = true; if (mesh && t.L <= 1) t.dirtyMesh = true; }
}
// called a few times a second by the streamer: pick the tiles for this camera position and hand back the work to do
export function terrainWork(x, z, maxDist = Infinity) {
  camX = x; camZ = z;
  want = select(x, z);
  cover();
  if (Math.abs(x - hmX) > 128 || Math.abs(z - hmZ) > 128) hmDirty = true;
  const jobs = [];
  for (const t of want) {
    if (t.state >= 1) continue;
    const d = rectDist(t, x, z);
    if (d > maxDist) continue;
    jobs.push({ key: 'T' + t.key, pri: d * (t.L ? 1 : 0.5), run: () => tileJob(t) });
  }
  for (const key of SHOWN) {
    const t = TILES.get(key);
    const d = rectDist(t, x, z);
    if (d > maxDist) continue;
    if (t.dirtyMesh) jobs.push({ key: 'H' + t.key, pri: d, run: () => remesh(t) });
    else if (t.dirtyB) jobs.push({ key: 'B' + t.key, pri: d + 50, run: () => repaint(t) });
  }
  return jobs;
}
function* tileJob(t) {
  if (t.state === 2) return;
  try {
    // the regions under the tile plan their places first, a slice at a time (their plateaus shape the ground)
    const m = Math.max(CHUNK, t.cell);
    for (let j = Math.floor((t.z0 - m) / REGION); j <= Math.floor((t.z0 + t.size + m) / REGION); j++) for (let i = Math.floor((t.x0 - m) / REGION); i <= Math.floor((t.x0 + t.size + m) / REGION); i++) yield* ensurePlan(regionRec(i, j));
    if (!t.gen) t.gen = buildTile(t); yield* t.gen; t.gen = null; cover();
  } finally {
    if (t.state === 1) { disposeTile(t); t.state = 0; }
  }
}
function* remesh(t) { t.dirtyMesh = false; yield; makeMesh(t); t.mesh.visible = SHOWN.has(t.key); hmDone.delete(t.key); cover(); }
function* repaint(t) { if (!t.dirtyB || t.state !== 2) return; yield* paintMade(t); }
export function updateTerrain(dt) {
  hmT -= dt;
  if (hmDirty && hmT <= 0) { hmDirty = false; hmT = 0.5; hmRefresh(camX, camZ); }
}
export function flushTerrainHM(x, z) { hmDirty = false; hmT = 0.5; hmRefresh(x, z); }
export const terrainStats = () => ({ tiles: TILES.size, shown: SHOWN.size, levels: [...SHOWN].map((k) => +k[0]) });
export const terrainReady = (x, z, maxDist = 320) => select(x, z).every((t) => t.state === 2 || rectDist(t, x, z) > maxDist);
