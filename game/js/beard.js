// Volumetric 3D procedural beards built directly onto the MakeHuman lower face & jawline.
// Reuses HairBuilder (4-sided locks, parallel-transported 3D braided tubes, brass/leather rings)
// with REG.hair + det = 10 so every beard shares the exact hair strand grain, anisotropic sheen,
// and hair-color tinting, while growing seamlessly out of the skin with zero clay-blob edges.
import { clamp, smooth } from './core.js';
import { BI, REG } from './rig_defs.js';
import { HairBuilder, computeNormals, h1 } from './hair.js';

const PI = Math.PI, TAU = PI * 2;
const CACHE = new Map();
let FACE = null;

// Build an accurate cylindrical surface lookup of the canonical male lower face & jawline from CH.m.body.pos
// (center at cx=0, cz=0.028; az=0 is front chin/lips, az=±1.45 is sideburn/jaw angle in front of ears).
function faceSurfaceFrom(bodyPos, bodySi, bodySw) {
  if (FACE) return FACE;
  const w8 = bodySw instanceof Uint8Array ? 1 / 255 : 1;
  const n = bodyPos.length / 3;
  const cx = 0, cz = 0.028;
  const Y0 = 1.616, Y1 = 1.766, NY = 24;
  const AZ_MAX = 1.62, NA = 32;
  const grid = new Float32Array(NY * NA);

  for (let v = 0; v < n; v++) {
    let hw = 0;
    for (let k = 0; k < 4; k++) if (bodySi[v * 4 + k] === BI.head) hw += bodySw[v * 4 + k] * w8;
    if (hw < 0.30) continue;
    const x = bodyPos[v * 3], y = bodyPos[v * 3 + 1], z = bodyPos[v * 3 + 2];
    if (y < Y0 || y > Y1) continue;
    const dx = x - cx, dz = z - cz;
    // Exclude ears (behind cheek/sideburn) and projecting nose tip (above philtrum)
    if (Math.abs(x) > 0.078 && z < 0.025) continue;
    if (y > 1.703 && Math.abs(x) < 0.022 && z > 0.134) continue;
    const az = Math.atan2(dx, dz);
    if (Math.abs(az) > AZ_MAX) continue;
    const r = Math.hypot(dx, dz);
    if (r < 0.032 || r > 0.132) continue;
    const ia = clamp(Math.floor(((az + AZ_MAX) / (2 * AZ_MAX)) * NA), 0, NA - 1);
    const iy = clamp(Math.floor(((y - Y0) / (Y1 - Y0)) * NY), 0, NY - 1);
    const idx = iy * NA + ia;
    if (r > grid[idx]) grid[idx] = r;
  }

  // Symmetrize left/right cleanly so beards sit evenly across both sides of the face
  for (let iy = 0; iy < NY; iy++) {
    for (let ia = 0; ia < NA / 2; ia++) {
      const m = NA - 1 - ia;
      const v0 = grid[iy * NA + ia], v1 = grid[iy * NA + m];
      const best = Math.max(v0, v1);
      if (best > 0) { grid[iy * NA + ia] = best; grid[iy * NA + m] = best; }
    }
  }
  // Fill sparse cells from neighbors
  for (let pass = 0; pass < 6; pass++) {
    for (let iy = 0; iy < NY; iy++) for (let ia = 0; ia < NA; ia++) {
      const idx = iy * NA + ia;
      if (grid[idx] > 0) continue;
      let s = 0, c = 0;
      for (const [da, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ja = ia + da, jy = iy + dy;
        if (ja < 0 || ja >= NA || jy < 0 || jy >= NY) continue;
        const val = grid[jy * NA + ja];
        if (val > 0) { s += val; c++; }
      }
      if (c) grid[idx] = s / c;
    }
  }
  // Gentle smoothing preserving outer skin clearance
  const sm = new Float32Array(grid);
  for (let iy = 1; iy < NY - 1; iy++) for (let ia = 1; ia < NA - 1; ia++) {
    const idx = iy * NA + ia, c = grid[idx];
    const avg = (grid[idx - 1] + grid[idx + 1] + grid[idx - NA] + grid[idx + NA]) * 0.25;
    sm[idx] = Math.max(c * 0.96, c * 0.62 + avg * 0.38);
  }

  const radAt = (az, y) => {
    const u = clamp((az + AZ_MAX) / (2 * AZ_MAX) * (NA - 1), 0, NA - 1.001);
    const v = clamp((y - Y0) / (Y1 - Y0) * (NY - 1), 0, NY - 1.001);
    const a0 = Math.floor(u), a1 = Math.min(NA - 1, a0 + 1), fa = u - a0;
    const y0 = Math.floor(v), y1 = Math.min(NY - 1, y0 + 1), fy = v - y0;
    const r00 = sm[y0 * NA + a0], r10 = sm[y0 * NA + a1], r01 = sm[y1 * NA + a0], r11 = sm[y1 * NA + a1];
    return (r00 * (1 - fa) + r10 * fa) * (1 - fy) + (r01 * (1 - fa) + r11 * fa) * fy;
  };
  const pt = (az, y, off = 0) => {
    const r = radAt(az, y) + off;
    return [cx + Math.sin(az) * r, y, cz + Math.cos(az) * r];
  };
  // Natural cheek top edge height as a function of |az| (rises smoothly toward sideburns, dips gently under cheekbone)
  const cheekTopY = (absAz) => {
    if (absAz < 0.34) return 1.668; // below lower lip in front
    const t = smooth(0.34, 1.44, absAz);
    return 1.674 + 0.068 * Math.pow(t, 1.25);
  };
  // Jaw bottom height along the mandible (lowest at chin, slopes gently up toward jaw angle)
  const jawBotY = (absAz) => 1.635 + 0.028 * smooth(0.28, 1.38, absAz);

  FACE = { cx, cz, Y0, Y1, radAt, pt, cheekTopY, jawBotY };
  return FACE;
}

// Create a HairBuilder whose fake skull reference points outward cleanly from the lower face center
function makeBeardBuilder(fs) {
  return new HairBuilder({ cx: fs.cx, cy: 1.675, cz: fs.cz });
}

// ---------------- Shared Sculpted Beard Primitives ----------------

// Soft skin-hugging inner under-bed that roots INSIDE the skin at the cheek line (zero hard shelf!)
// and curves cleanly underneath the jaw so bald skin never shows between sculpted beard locks.
function addJawBed(hb, fs, cfg = {}) {
  const azMax = cfg.azMax ?? 1.42;
  const azMin = cfg.azMin ?? 0; // > 0 leaves center chin bare (muttonchops)
  const thick = cfg.thick ?? 0.0085;
  const dropChin = cfg.dropChin ?? 0.018;
  const underBack = cfg.underBack ?? 0.032;
  const sides = azMin > 0.01 ? [-1, 1] : [0];

  for (const sgn of sides) {
    const NA = sgn === 0 ? 22 : 11;
    const NR = 6;
    const rows = [];
    for (let j = 0; j < NR; j++) {
      const fv = j / (NR - 1);
      const row = [];
      for (let i = 0; i <= NA; i++) {
        const u = i / NA;
        const az = sgn === 0 ? (-azMax + u * azMax * 2) : (sgn * (azMin + u * (azMax - azMin)));
        const a = Math.abs(az);
        const yTop = cfg.topY ? cfg.topY(a) : fs.cheekTopY(a);
        const yJaw = fs.jawBotY(a);
        const yBot = yJaw - dropChin * (1 - 0.58 * smooth(0.25, azMax, a));
        let p;
        // fv = 0: tucked -2.5mm inside skin at cheek edge; fv = 0.25..0.75: thick outer jaw body; fv = 1: tucked under chin
        if (fv <= 0.78) {
          const t = fv / 0.78;
          const y = yTop + (yBot - yTop) * t;
          // Smooth feather-in at top edge & outer az edge so it blends into the skin organically
          const edgeFade = sgn === 0
            ? smooth(0, 0.14, u) * smooth(1, 0.86, u)
            : smooth(0, 0.18, u) * smooth(1, 0.85, u);
          const fullness = Math.sin(t * PI * 0.72) * (0.65 + 0.35 * (1 - smooth(0.35, azMax, a)));
          const off = -0.0028 * (1 - smooth(0, 0.28, t)) + thick * fullness * (0.45 + 0.55 * edgeFade);
          p = fs.pt(az, Math.max(1.618, y), off);
          if (y < 1.618) p[1] = y;
        } else {
          // Wrap cleanly back underneath the chin/jaw toward the neck
          const v = (fv - 0.78) / 0.22;
          const base = fs.pt(az, Math.max(1.618, yBot), thick * 0.38);
          const back = underBack * (1 - 0.45 * smooth(0.35, azMax, a));
          p = [
            base[0] * (1 - 0.26 * v),
            yBot + 0.006 * v,
            base[2] - back * v,
          ];
        }
        const ao = 0.50 + 0.28 * Math.sin(fv * PI * 0.78) - 0.16 * smooth(0.75, 1.0, fv);
        row.push(hb.v(p, [u * (sgn === 0 ? 5.0 : 2.6), fv], ao, { bias: 1 }));
      }
      rows.push(row);
    }
    for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NA; i++) {
      const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1];
      if (sgn < 0) hb.i.push(a, b, c, b, d, c);
      else hb.i.push(a, c, b, b, c, d);
    }
  }
}

// Sculpted volumetric multi-lock moustache curving cleanly ABOVE the mouth slit and sweeping around mouth corners!
function addMoustache(hb, fs, cfg = {}) {
  const sweep = cfg.sweep ?? 0.38;     // outer angular reach in radians (0.34 neat .. 0.52 grand handlebar)
  const drop = cfg.drop ?? 0.017;      // downward droop at outer mouth corner
  const curl = cfg.curl ?? 0.0;        // upward curl at tips (handlebar / Van Dyke)
  const thick = cfg.thick ?? 0.0072;   // forward fullness over upper lip
  const layers = cfg.layers ?? 5;      // locks per side
  const full = !!cfg.full;             // extra lower overhang for walrus/Norse/wizard beards

  for (const sgn of [-1, 1]) {
    for (let i = 0; i < layers; i++) {
      const f = i / (layers - 1);
      // Stagger locks along the upper lip from philtrum (0.02 rad) outward toward cheek corner
      const azStart = sgn * (0.015 + f * 0.18);
      const azEnd = sgn * (sweep * (0.64 + 0.36 * f) + (h1(i * 7 + 3) - 0.5) * 0.025);
      const yStart = 1.6965 - f * 0.0038;
      const yEnd = yStart - drop * (0.45 + 0.55 * f) + (full ? -0.006 * (1 - f * 0.4) : 0);
      const segs = 6;
      const pts = [], ws = [];
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const az = azStart + (azEnd - azStart) * Math.pow(t, 0.92);
        // Arch smoothly over the upper lip ridge (staying cleanly above y = 1.685 at |az| < 0.22!)
        const arch = Math.sin(t * PI) * 0.0032 * (1 - f * 0.5);
        const tipUp = curl > 0 ? curl * Math.pow(Math.max(0, (t - 0.52) / 0.48), 2.1) * (0.55 + 0.45 * f) : 0;
        const y = yStart + (yEnd - yStart) * Math.pow(t, 1.18) + arch + tipUp;
        // Root tucked cleanly on upper lip skin; swells outward over the lip; tapers neatly toward cheek/tip
        const off = 0.001 + thick * (0.45 + 0.72 * Math.sin(t * PI * 0.78)) * (1 - 0.22 * f) + (curl > 0 ? 0.004 * t * t : 0);
        const p = fs.pt(az, y, off);
        // Gentle lateral flare at curled handlebar tips
        if (curl > 0 && t > 0.55) p[0] += sgn * curl * 0.65 * Math.pow((t - 0.55) / 0.45, 1.6);
        pts.push(p);
        const wBase = (full ? 0.0082 : 0.0064) * (1 - 0.22 * f);
        ws.push(s === segs ? 0.001 : wBase * (0.72 + 0.38 * Math.sin(t * PI)) * (1 - 0.45 * t * t));
      }
      hb.lock(pts, ws, {
        out: [Math.sin(azEnd * 0.65), 0.14, Math.cos(azEnd * 0.65)],
        cam: full ? 0.0058 : 0.0046,
        back: 0.55,
        ao0: 0.64 + (i % 2) * 0.06,
        ao1: 0.98,
        bias: 1,
      });
    }
  }
}

// Crisp layered soul-patch locks tucked in the hollow directly below the lower lip
function addSoulPatch(hb, fs, cfg = {}) {
  const drop = cfg.drop ?? 0.017;
  const wScale = cfg.wScale ?? 1.0;
  const count = cfg.count ?? 3;
  for (let i = 0; i < count; i++) {
    const f = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2;
    const az0 = f * 0.085 * wScale;
    const az1 = f * 0.045 * wScale;
    const pts = [], ws = [];
    for (let s = 0; s <= 4; s++) {
      const t = s / 4;
      const az = az0 + (az1 - az0) * t;
      const y = 1.666 - drop * t;
      const off = 0.001 + 0.0045 * Math.sin(t * PI * 0.8);
      pts.push(fs.pt(az, y, off));
      ws.push(s === 4 ? 0.001 : 0.0055 * wScale * (0.85 + 0.25 * Math.sin(t * PI)) * (1 - 0.4 * t * t));
    }
    hb.lock(pts, ws, { out: [Math.sin(az0), 0.05, 0.98], cam: 0.0038, back: 0.5, ao0: 0.60, ao1: 0.94, bias: 1 });
  }
}

// Layered cheek & sideburn locks sweeping organically from the temples diagonally down-and-forward along the jawline
function addCheekLocks(hb, fs, cfg = {}) {
  const azMin = cfg.azMin ?? 0.36;
  const azMax = cfg.azMax ?? 1.44;
  const count = cfg.count ?? 8;      // locks per side
  const drop = cfg.drop ?? 0.036;    // drop below cheek line
  const thick = cfg.thick ?? 0.009;
  const flare = cfg.flare ?? 0.004;
  const flex1 = cfg.flex1 ?? 0;

  for (const sgn of [-1, 1]) {
    for (let i = 0; i < count; i++) {
      const f = i / (count - 1);
      const a0 = azMin + f * (azMax - azMin);
      const a1 = Math.max(azMin * 0.72, a0 - (0.14 + 0.10 * f)); // sweeps forward toward chin!
      const yTop = fs.cheekTopY(a0) + (h1(i * 11 + 5) - 0.5) * 0.004;
      const yJaw = fs.jawBotY(a1);
      const yEnd = yJaw - drop * (1 - 0.42 * f) + (h1(i * 13 + 9) - 0.5) * 0.006;
      const segs = 5;
      const pts = [], ws = [];
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const a = a0 + (a1 - a0) * Math.pow(t, 1.1);
        const y = yTop + (yEnd - yTop) * t;
        // Root tucked -1.5mm inside cheek skin so sideburn/cheek line merges seamlessly without a hard seam!
        const grow = smooth(0, 0.30, t);
        const off = -0.0015 * (1 - grow) + thick * grow * (0.72 + 0.36 * Math.sin(t * PI * 0.75)) + flare * t * t;
        const p = fs.pt(sgn * a, Math.max(1.618, y), off);
        if (y < 1.618) {
          // Hang naturally below the jawbone rather than shrinking into the neck!
          const pJaw = fs.pt(sgn * a, 1.635, off);
          const below = 1.635 - y;
          p[0] = pJaw[0] * (1 - below * 0.35);
          p[1] = y;
          p[2] = pJaw[2] - below * 0.08;
        }
        pts.push(p);
        ws.push(s === segs ? 0.001 : (0.0085 + 0.0022 * (1 - f)) * (0.65 + 0.42 * Math.sin(t * PI)) * (1 - 0.42 * t * t));
      }
      hb.lock(pts, ws, {
        out: [sgn * Math.sin((a0 + a1) * 0.5), -0.08, Math.cos((a0 + a1) * 0.5)],
        cam: 0.0052,
        back: 0.52,
        ao0: 0.58 + (i % 2) * 0.07,
        ao1: 0.96,
        flex0: 0,
        flex1: flex1 * (1 - 0.5 * f),
        bias: 1,
      });
    }
  }
}

// Sculpted cascading chin & jaw locks fanning organically down from the chin/jawline (supports short, full, forked, long, goatee!)
function addChinLocks(hb, fs, cfg = {}) {
  const azSpan = cfg.azSpan ?? 0.95;    // angular half-width around front chin
  const count = cfg.count ?? 15;
  const lenCenter = cfg.lenCenter ?? 0.075; // drop below y=1.636 at center chin
  const lenSide = cfg.lenSide ?? 0.032;     // drop at outer azSpan
  const thick = cfg.thick ?? 0.012;
  const fwd = cfg.fwd ?? 0.008;         // forward fullness of beard mass
  const wave = cfg.wave ?? 0.004;
  const fork = cfg.fork ?? 0;           // > 0 parts center locks cleanly into twin Norse peaks!
  const taper = cfg.taper ?? 0.25;      // inward taper toward lower tips
  const flex1 = cfg.flex1 ?? 0;
  const chest = !!cfg.chest;
  const layerOff = cfg.layerOff ?? 0;   // extra outward offset for second hero layer
  const wMul = cfg.wMul ?? 1.0;

  for (let i = 0; i < count; i++) {
    const u = count === 1 ? 0.5 : i / (count - 1);
    const az0 = -azSpan + u * azSpan * 2;
    const a = Math.abs(az0);
    const edgeT = clamp(a / Math.max(azSpan, 0.01), 0, 1);
    const sgn = az0 >= 0 ? 1 : -1;

    // Starting height on chin/jaw (below lower lip at center, rising along jaw sides)
    const yStart = (a < 0.34 ? 1.662 : fs.cheekTopY(a) - 0.012) - layerOff * 0.35;
    let drop = lenCenter * (1 - edgeT * edgeT) + lenSide * edgeT * edgeT;
    if (fork > 0) {
      // Twin peak silhouette: peaks around |az| ≈ 0.28..0.48, shorter sculpted notch at center |az| < 0.16
      const peakW = Math.exp(-(((a - 0.32) / 0.30) ** 2));
      const notch = Math.exp(-((a / 0.16) ** 2));
      drop = drop * (0.72 + 0.55 * peakW) - fork * 0.042 * notch;
    }
    drop = Math.max(0.018, drop + (h1(i * 17 + layerOff * 97) - 0.5) * 0.014);
    const yEnd = 1.636 - drop;
    const segs = drop > 0.10 ? 8 : 6;
    const pts = [], ws = [];
    const baseJaw = fs.pt(az0, Math.max(1.632, fs.jawBotY(a)), thick + layerOff);

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const y = yStart + (yEnd - yStart) * Math.pow(t, 1.02);
      let p;
      if (y >= 1.634) {
        const grow = smooth(0, 0.32, t);
        const off = -0.001 + (thick + layerOff) * (0.45 + 0.65 * grow);
        p = fs.pt(az0, y, off);
      } else {
        const v = clamp((1.634 - y) / Math.max(drop, 0.015), 0, 1);
        // Sculpted full profile: gently bows outward at upper beard belly, then tapers gracefully (never a stiff cone!)
        const belly = Math.sin(v * PI * 0.72) * fwd;
        let xPull = 1 - taper * v * v;
        let xShift = 0;
        if (fork > 0) {
          // Sweep locks cleanly outward toward the two twin beard points!
          const targetX = sgn * (0.032 + 0.008 * edgeT);
          const pull = smooth(0.08, 0.85, v) * (0.72 - 0.25 * edgeT);
          xShift = (targetX - baseJaw[0] * xPull) * pull;
        }
        const wv = wave * Math.sin(v * PI * 2.4 + i * 1.37) * smooth(0.1, 0.5, v);
        // Keep chest-length beards safely clear of the front chest (z >= 0.125 at chest height)
        const zFwd = baseJaw[2] + belly * Math.cos(az0 * 0.85) - 0.014 * v * v + (y < 1.56 ? (1.56 - y) * 0.12 : 0);
        p = [
          baseJaw[0] * xPull + xShift + wv,
          y,
          zFwd + wv * 0.45,
        ];
      }
      pts.push(p);
      const w0 = (0.0108 + 0.0026 * (1 - edgeT)) * wMul;
      ws.push(s === segs ? 0.001 : w0 * (0.74 + 0.36 * Math.sin(t * PI)) * (1 - 0.48 * t * t));
    }

    hb.lock(pts, ws, {
      out: [Math.sin(az0) * 0.82, -0.06, Math.max(0.28, Math.cos(az0))],
      cam: (0.0064 + 0.0016 * (1 - edgeT)) * wMul,
      back: 0.58,
      ao0: 0.56 + (i % 2) * 0.08 + layerOff * 8,
      ao1: 0.98,
      chest,
      flex0: 0,
      flex1: flex1 * (1 - 0.45 * edgeT),
      flexPow: 1.7,
      ph: i * 0.85,
      bias: 1,
    });
  }
}

// Under-chin closing locks tucking back cleanly from the chin bottom to the upper neck (eliminates hollow underside!)
function addUnderChin(hb, fs, azSpan = 0.92, drop = 0.015) {
  const count = 9;
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const az = -azSpan + u * azSpan * 2;
    const a = Math.abs(az);
    const front = fs.pt(az, 1.635, 0.007);
    const pts = [], ws = [];
    for (let s = 0; s <= 4; s++) {
      const t = s / 4;
      pts.push([
        front[0] * (1 - 0.32 * t),
        1.634 - drop * Math.sin(t * PI * 0.55) - 0.005 * t,
        front[2] - (0.036 + 0.010 * (1 - a / azSpan)) * t,
      ]);
      ws.push(s === 4 ? 0.002 : 0.011 * (1 - 0.35 * t));
    }
    hb.lock(pts, ws, { out: [Math.sin(az) * 0.3, -0.95, Math.cos(az) * 0.25], cam: 0.005, back: 0.4, ao0: 0.42, ao1: 0.62, bias: 1 });
  }
}

// True 3D 3-strand Lissajous braided beard plait with brass/leather band and layered tassel!
function addBeardPlait(hb, startPos, len, radScale = 1.0, phBase = 0, sideSgn = 0) {
  const spine = (t) => [
    startPos[0] + sideSgn * (0.004 * Math.sin(t * PI * 0.7) - 0.003 * t),
    startPos[1] - len * t,
    startPos[2] + 0.008 * Math.sin(t * PI * 0.8) + (startPos[1] - len * t < 1.56 ? (1.56 - (startPos[1] - len * t)) * 0.10 : 0),
  ];
  // Solid inner core so zero gaps show between woven strands
  const cPts = [], cRx = [], cRz = [];
  for (let s = 0; s <= 8; s++) {
    const t = s / 8;
    cPts.push(spine(t));
    const r = 0.0085 * radScale * (1 - 0.35 * t);
    cRx.push(r); cRz.push(r * 0.85);
  }
  hb.tube(cPts, cRx, cRz, { sides: 5, uScale: 1.2, vScale: 2.0, ao0: 0.44, ao1: 0.64, flex0: 0, flex1: 0.22, flexPow: 1.5, ph: phBase, bias: 1, chest: true });

  // Top decorative brass ring cuff where the beard gathers into the plait
  hb.tieBand(spine(0.06), [0, -1, 0.06], 0.0145 * radScale, 0.0135 * radScale, 0.0045, { reg: REG.brass, det: 2, flex: 0.02, ph: phBase, bias: 1, chest: true });

  // 3 interlocking 3D strands
  const weaves = 3.2, steps = 22;
  for (let strand = 0; strand < 3; strand++) {
    const phS = (strand / 3) * TAU + phBase;
    const pts = [], rxs = [], rzs = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const sp = spine(t);
      const env = smooth(0, 0.10, t) * (1 - 0.38 * t);
      const ang = t * weaves * TAU + phS;
      pts.push([
        sp[0] + Math.sin(ang) * 0.0105 * radScale * env,
        sp[1],
        sp[2] + Math.cos(ang * 2) * 0.0068 * radScale * env,
      ]);
      const rad = (0.0084 - 0.0026 * t) * radScale;
      rxs.push(rad * 1.05); rzs.push(rad * 0.90);
    }
    hb.tube(pts, rxs, rzs, { sides: 5, uScale: 1.3, vScale: 3.4, ao0: 0.62, ao1: 0.96, flex0: 0, flex1: 0.24, flexPow: 1.5, ph: phBase, bias: 1, chest: true, capEnd: true });
  }

  // Bottom brass ring + leather tie + 5-lock tapered tassel
  const endP = spine(1.0);
  hb.tieBand(endP, [0, -1, 0.04], 0.0098 * radScale, 0.0092 * radScale, 0.0045, { reg: REG.brass, det: 2, flex: 0.24, ph: phBase, bias: 1, chest: true });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    const pts = [], ws = [];
    const tLen = (0.032 + h1(i * 11 + phBase * 7) * 0.010) * radScale;
    for (let s = 0; s <= 4; s++) {
      const t = s / 4;
      const flare = (0.003 + 0.0075 * Math.sin(t * PI * 0.72)) * radScale;
      pts.push([endP[0] + Math.cos(a) * flare, endP[1] - 0.002 - tLen * t, endP[2] + Math.sin(a) * flare * 0.85]);
      ws.push(s === 4 ? 0.001 : 0.007 * radScale * (0.75 + 0.3 * Math.sin(t * PI)) * (1 - 0.55 * t * t));
    }
    hb.lock(pts, ws, { out: [Math.cos(a) * 0.7, 0, Math.max(0.3, Math.sin(a) * 0.7)], cam: 0.0038, back: 0.5, ao0: 0.64, ao1: 0.98, flex0: 0.24, flex1: 0.30, ph: phBase + i * 0.3, bias: 1, chest: true });
  }
}

// ---------------- All 9 Sculpted 3D Beard Styles ----------------
function buildBeard(style, fs) {
  const hb = makeBeardBuilder(fs);

  switch (style) {
    // 1) MOUSTACHE — sculpted sweeping medieval cavalry / handlebar moustache, clean cheeks & chin
    case 'moustache': {
      addMoustache(hb, fs, { sweep: 0.50, drop: 0.014, curl: 0.012, thick: 0.0078, layers: 6, full: false });
      break;
    }

    // 2) VAN DYKE — aristocratic duelist's upturned handlebar moustache + sculpted crisp pointed chin beard & soul patch
    case 'vandyke': {
      addMoustache(hb, fs, { sweep: 0.48, drop: 0.012, curl: 0.014, thick: 0.0072, layers: 6, full: false });
      addSoulPatch(hb, fs, { drop: 0.022, wScale: 0.95, count: 3 });
      addJawBed(hb, fs, { azMax: 0.30, thick: 0.007, dropChin: 0.020, underBack: 0.024, topY: () => 1.662 });
      addChinLocks(hb, fs, { azSpan: 0.30, count: 7, lenCenter: 0.042, lenSide: 0.014, thick: 0.0085, fwd: 0.006, wave: 0.002, taper: 0.55, wMul: 0.82 });
      addUnderChin(hb, fs, 0.28, 0.012);
      break;
    }

    // 3) GOATEE — clean-cheeked full sculpted chin beard + soul patch + connected neat sweeping moustache
    case 'goatee': {
      addMoustache(hb, fs, { sweep: 0.40, drop: 0.024, curl: 0.0, thick: 0.0068, layers: 5, full: false });
      addSoulPatch(hb, fs, { drop: 0.019, wScale: 1.15, count: 3 });
      addJawBed(hb, fs, { azMax: 0.38, thick: 0.0085, dropChin: 0.020, underBack: 0.028, topY: (a) => 1.664 + 0.014 * smooth(0.22, 0.38, a) });
      // Corner connector locks bridging moustache wings smoothly down into chin beard
      for (const sgn of [-1, 1]) {
        for (let k = 0; k < 2; k++) {
          const az0 = sgn * (0.31 + k * 0.045);
          const pts = [], ws = [];
          for (let s = 0; s <= 4; s++) {
            const t = s / 4;
            pts.push(fs.pt(az0, 1.682 - 0.046 * t, 0.004 + 0.004 * Math.sin(t * PI)));
            ws.push(s === 4 ? 0.001 : 0.0065 * (0.8 + 0.25 * Math.sin(t * PI)));
          }
          hb.lock(pts, ws, { out: [sgn * 0.45, 0, 0.88], cam: 0.0042, back: 0.5, ao0: 0.60, ao1: 0.94, bias: 1 });
        }
      }
      addChinLocks(hb, fs, { azSpan: 0.40, count: 9, lenCenter: 0.038, lenSide: 0.018, thick: 0.0095, fwd: 0.005, wave: 0.002, taper: 0.32, wMul: 0.88 });
      addUnderChin(hb, fs, 0.38, 0.014);
      break;
    }

    // 4) MUTTON CHOPS — bold sweeping Victorian/medieval cheek sideburns flaring into a thick connected moustache, bare chin!
    case 'muttonchops': {
      addMoustache(hb, fs, { sweep: 0.54, drop: 0.019, curl: 0.0, thick: 0.0085, layers: 6, full: true });
      addJawBed(hb, fs, { azMin: 0.52, azMax: 1.46, thick: 0.0115, dropChin: 0.018, underBack: 0.024 });
      addCheekLocks(hb, fs, { azMin: 0.52, azMax: 1.46, count: 9, drop: 0.030, thick: 0.0135, flare: 0.012 });
      // Extra bushy lower-jaw chop flare locks
      addCheekLocks(hb, fs, { azMin: 0.56, azMax: 1.28, count: 7, drop: 0.036, thick: 0.0175, flare: 0.016 });
      break;
    }

    // 5) SHORT BEARD — crisp tailored warrior/knight beard hugging jaw, cheeks & chin with layered hair grain
    case 'short': {
      addJawBed(hb, fs, { azMax: 1.42, thick: 0.0085, dropChin: 0.018, underBack: 0.032 });
      addMoustache(hb, fs, { sweep: 0.42, drop: 0.020, curl: 0.0, thick: 0.0072, layers: 5, full: false });
      addSoulPatch(hb, fs, { drop: 0.018, wScale: 1.15, count: 3 });
      addCheekLocks(hb, fs, { azMin: 0.36, azMax: 1.44, count: 9, drop: 0.022, thick: 0.0095, flare: 0.003 });
      addChinLocks(hb, fs, { azSpan: 0.96, count: 15, lenCenter: 0.032, lenSide: 0.016, thick: 0.0105, fwd: 0.005, wave: 0.002, taper: 0.22, wMul: 0.92 });
      addUnderChin(hb, fs, 0.95, 0.015);
      break;
    }

    // 6) FULL BEARD — lush, broad, thick multi-layered medieval woodsman/king's beard (rounded majestic volume, zero narrow cone!)
    case 'full': {
      addJawBed(hb, fs, { azMax: 1.46, thick: 0.013, dropChin: 0.034, underBack: 0.038 });
      addMoustache(hb, fs, { sweep: 0.50, drop: 0.028, curl: 0.0, thick: 0.010, layers: 6, full: true });
      addSoulPatch(hb, fs, { drop: 0.024, wScale: 1.28, count: 3 });
      addCheekLocks(hb, fs, { azMin: 0.38, azMax: 1.46, count: 11, drop: 0.056, thick: 0.0135, flare: 0.010, flex1: 0.06 });
      // Broad, rounded inner fullness tier carrying width cleanly down past the jaw corners
      addChinLocks(hb, fs, { azSpan: 1.22, count: 19, lenCenter: 0.088, lenSide: 0.056, thick: 0.0145, fwd: 0.015, wave: 0.004, taper: 0.05, flex1: 0.14, chest: true, wMul: 1.12 });
      // Textured sculpted outer hero locks catching specular hair sheen
      addChinLocks(hb, fs, { azSpan: 1.06, count: 13, lenCenter: 0.096, lenSide: 0.060, thick: 0.0155, fwd: 0.018, wave: 0.0055, taper: 0.10, flex1: 0.18, chest: true, layerOff: 0.007, wMul: 0.98 });
      addUnderChin(hb, fs, 1.08, 0.024);
      break;
    }

    // 7) FORKED BEARD — bold Norse twin-peaked beard parting naturally down the center into two weighted sculpted points
    case 'forked': {
      addJawBed(hb, fs, { azMax: 1.46, thick: 0.0125, dropChin: 0.028, underBack: 0.036 });
      addMoustache(hb, fs, { sweep: 0.50, drop: 0.027, curl: 0.004, thick: 0.0096, layers: 6, full: true });
      addSoulPatch(hb, fs, { drop: 0.020, wScale: 1.15, count: 3 });
      addCheekLocks(hb, fs, { azMin: 0.40, azMax: 1.46, count: 11, drop: 0.050, thick: 0.013, flare: 0.009, flex1: 0.06 });
      // Inner parted twin-fork body with broader jaw shoulders
      addChinLocks(hb, fs, { azSpan: 1.16, count: 18, lenCenter: 0.092, lenSide: 0.048, thick: 0.0135, fwd: 0.014, wave: 0.0045, fork: 1.0, taper: 0.06, flex1: 0.18, chest: true, wMul: 1.08 });
      // Outer sculpted peak locks defining crisp twin points
      addChinLocks(hb, fs, { azSpan: 0.96, count: 12, lenCenter: 0.104, lenSide: 0.052, thick: 0.0145, fwd: 0.016, wave: 0.006, fork: 1.15, taper: 0.10, flex1: 0.22, chest: true, layerOff: 0.0065, wMul: 0.94 });
      addUnderChin(hb, fs, 1.02, 0.022);
      break;
    }

    // 8) BRAIDED BEARD — Norse/dwarven warrior beard with twin 3D 3-strand chin plaits & brass rings!
    case 'braided': {
      addJawBed(hb, fs, { azMax: 1.46, thick: 0.0125, dropChin: 0.030, underBack: 0.036 });
      addMoustache(hb, fs, { sweep: 0.50, drop: 0.028, curl: 0.005, thick: 0.0098, layers: 6, full: true });
      addSoulPatch(hb, fs, { drop: 0.024, wScale: 1.2, count: 3 });
      addCheekLocks(hb, fs, { azMin: 0.38, azMax: 1.46, count: 11, drop: 0.048, thick: 0.013, flare: 0.008 });
      // Full upper beard mane wrapping cleanly around & into the twin chin plaits
      addChinLocks(hb, fs, { azSpan: 1.16, count: 17, lenCenter: 0.056, lenSide: 0.042, thick: 0.0135, fwd: 0.012, wave: 0.003, fork: 0.50, taper: 0.10, wMul: 1.06 });
      addUnderChin(hb, fs, 1.02, 0.022);
      // Twin 3D braided chin plaits emerging smoothly from the lower beard mane with brass rings & tassels
      const pL = fs.pt(0.28, 1.622, 0.015);
      const pR = fs.pt(-0.28, 1.622, 0.015);
      addBeardPlait(hb, [pL[0], 1.608, pL[2] + 0.004], 0.115, 1.04, 0.2, 1);
      addBeardPlait(hb, [pR[0], 1.608, pR[2] + 0.004], 0.115, 1.04, 2.3, -1);
      break;
    }

    // 9) LONG WIZARD / HERMIT BEARD — majestic broad flowing chest-length beard with layered waves & gentle sway
    case 'long': {
      addJawBed(hb, fs, { azMax: 1.46, thick: 0.0135, dropChin: 0.036, underBack: 0.038 });
      addMoustache(hb, fs, { sweep: 0.54, drop: 0.036, curl: 0.0, thick: 0.011, layers: 6, full: true });
      addSoulPatch(hb, fs, { drop: 0.028, wScale: 1.32, count: 3 });
      addCheekLocks(hb, fs, { azMin: 0.38, azMax: 1.46, count: 11, drop: 0.072, thick: 0.0145, flare: 0.012, flex1: 0.10 });
      // Broad deep flowing inner layer carrying full sage width down across the upper chest
      addChinLocks(hb, fs, { azSpan: 1.24, count: 21, lenCenter: 0.180, lenSide: 0.105, thick: 0.0155, fwd: 0.019, wave: 0.007, taper: 0.14, flex1: 0.28, chest: true, wMul: 1.18 });
      // Outer hero wavy locks
      addChinLocks(hb, fs, { azSpan: 1.08, count: 15, lenCenter: 0.198, lenSide: 0.115, thick: 0.0165, fwd: 0.022, wave: 0.0095, taper: 0.20, flex1: 0.34, chest: true, layerOff: 0.008, wMul: 1.02 });
      addUnderChin(hb, fs, 1.08, 0.026);
      break;
    }

    default:
      return null;
  }

  const part = hb.out();
  part.style = style;
  return part;
}

export function beardPart(style, baseBody) {
  if (!style || style === 'none' || style === 'stubble') return null;
  if (CACHE.has(style)) return CACHE.get(style);
  if (!baseBody) return null;
  const fs = faceSurfaceFrom(baseBody.pos, baseBody.si, baseBody.sw);
  const part = buildBeard(style, fs);
  if (part) CACHE.set(style, part);
  return part;
}

export function recomputePartNormals(part) {
  if (!part || !part.pos || !part.index) return part;
  return { ...part, nrm: computeNormals(part.pos, part.index) };
}
