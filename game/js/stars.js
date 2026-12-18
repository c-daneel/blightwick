// Real naked-eye dark-sky starfield from the Hipparcos XHIP catalog (11,797 stars down to V = 6.75 mag).
// Renders all stars in a single additive draw call with:
//   - True J2000 equatorial positions rotated by Local Sidereal Time at medieval northern latitude (51.5° N)
//     (Polaris sits 51.5° above true North; Orion, Sirius, Big Dipper, Cassiopeia, Pleiades & Vega wheel accurately)
//   - Real Pogson magnitude-to-flux brightness scaling (F = 10^(-0.4 * V)) + optical PSF core & bright-star halo
//   - Real B-V color index -> Ballesteros Kelvin temperature -> blackbody RGB with human-eye scotopic desaturation
//   - Rozenberg horizon airmass extinction, warm horizon reddening, airmass-weighted scintillation, twilight emergence,
//     lunar glare washout, and exact cloud/cirrus occlusion matching the sky dome.
import { THREE, G, clamp, fetchBin } from './core.js';
import { scene, camera, renderer, U, MATS, ATM_PARS, ATMU } from './gfx.js';

// Observer latitude (51.5° N, medieval northern march) & initial midnight LST (~5.4h = Orion/Sirius/Taurus/Milky Way)
const LAT_RAD = 51.5 * Math.PI / 180;
const SIN_LAT = Math.sin(LAT_RAD);
const COS_LAT = Math.cos(LAT_RAD);
const LST_MIDNIGHT = (5.4 / 24) * Math.PI * 2;

// Right-handed 3x3 rotation matrix: J2000 equatorial unit vector (xe, ye, ze) -> world sky (+X=East, +Y=Up, +Z=South, -Z=North)
export function setCelestialMatrix(hours, out) {
  const lst = LST_MIDNIGHT + (hours / 24) * Math.PI * 2;
  const cL = Math.cos(lst), sL = Math.sin(lst);
  // THREE.Matrix3.set takes row-major arguments:
  //   Row 0 (East  +X): (-sin(LST),             cos(LST),             0        )
  //   Row 1 (Up    +Y): ( cos(lat)*cos(LST),    cos(lat)*sin(LST),    sin(lat) )
  //   Row 2 (South +Z): ( sin(lat)*cos(LST),    sin(lat)*sin(LST),   -cos(lat) )
  out.set(
    -sL,           cL,           0,
    COS_LAT * cL,  COS_LAT * sL, SIN_LAT,
    SIN_LAT * cL,  SIN_LAT * sL, -COS_LAT
  );
  return out;
}

// Convert Johnson B-V color index -> realistic linear RGB via Ballesteros (2012) T_eff & Planckian chromaticity,
// with physiological scotopic desaturation for faint stars (human rod cells lose color sensitivity past mag ~3.5).
export function bvToLinearRGB(bv, mag) {
  const c = clamp(bv, -0.35, 2.2);
  // Ballesteros formula: T_eff in Kelvin (~30000 K for O/B down to ~2600 K for M red giants)
  const T = 4600 * (1 / (0.92 * c + 1.7) + 1 / (0.92 * c + 0.62));
  const t = clamp(T, 2200, 35000) / 100;
  let r, g, b;
  if (t <= 66) {
    r = 1;
    g = clamp((99.4708025861 * Math.log(t) - 161.1195681661) / 255, 0, 1);
    b = t <= 19 ? 0 : clamp((138.5177312231 * Math.log(t - 10) - 305.0447927307) / 255, 0, 1);
  } else {
    r = clamp((329.698727446 * Math.pow(t - 60, -0.1332047592)) / 255, 0, 1);
    g = clamp((288.1221695283 * Math.pow(t - 60, -0.0755148492)) / 255, 0, 1);
    b = 1;
  }
  // Convert sRGB approximation to linear light and soften extreme saturation to match real naked-eye perception
  const toLin = (v) => Math.pow(clamp(v, 0, 1), 2.2);
  r = toLin(r); g = toLin(g); b = toLin(b);
  const lum = Math.max(1e-4, 0.2126 * r + 0.7152 * g + 0.0722 * b);
  r /= lum; g /= lum; b /= lum;
  // Cone-to-rod physiological desaturation: bright stars retain distinct tints (blue Rigel, amber Arcturus, copper Betelgeuse),
  // faint mag 4.5-6.7 stars shift smoothly toward cool silvery-white starlight.
  const coneFactor = 1 - clamp((mag - 1.6) / 3.8, 0, 1);
  const sat = 0.22 + 0.56 * coneFactor;
  const nr = 1 + (r - 1) * sat;
  const ng = 1 + (g - 1) * sat;
  const nb = 1 + (b - 1) * sat;
  // Normalize max channel gently so hues stay balanced
  const mx = Math.max(nr, ng, nb, 1e-4);
  return [nr / mx, ng / mx, nb / mx];
}

let starMesh = null;
let starMat = null;
let loadProm = null;

export function loadStars() {
  if (starMesh) return Promise.resolve(starMesh);
  if (loadProm) return loadProm;
  loadProm = (async () => {
    try {
      const bin = await fetchBin('data/stars.bin');
      const dv = new DataView(bin);
      const count = Math.floor(bin.byteLength / 8);
      if (count <= 0) { loadProm = null; return null; }

      const pos = new Float32Array(count * 3);
      const colMag = new Float32Array(count * 4);
      const phase = new Float32Array(count);

      for (let i = 0; i < count; i++) {
        const o = i * 8;
        const raDeg = (dv.getUint16(o, true) / 65535) * 360;
        const decDeg = (dv.getInt16(o + 2, true) / 32767) * 90;
        const mag = dv.getInt16(o + 4, true) / 1000;
        const bv = dv.getInt16(o + 6, true) / 1000;

        const ra = raDeg * Math.PI / 180;
        const dec = decDeg * Math.PI / 180;
        const cd = Math.cos(dec);
        pos[i * 3]     = cd * Math.cos(ra);
        pos[i * 3 + 1] = cd * Math.sin(ra);
        pos[i * 3 + 2] = Math.sin(dec);

        const [r, g, b] = bvToLinearRGB(bv, mag);
        colMag[i * 4]     = r;
        colMag[i * 4 + 1] = g;
        colMag[i * 4 + 2] = b;
        colMag[i * 4 + 3] = mag;

        // Deterministic hash phase for independent per-star scintillation
        phase[i] = ((Math.imul(i + 1, 2654435761) >>> 0) / 4294967296) * 62.83185;
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aStar', new THREE.BufferAttribute(colMag, 4));
      geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2000);

      const uniforms = {
        uCelMat: { value: new THREE.Matrix3() },
        uNight: { value: 0 },
        uMist: { value: 0 },
        uSun: { value: new THREE.Vector3(0, -1, 0) },
        uTime: U.uTime,
        tNoise: U.tNoise,
        uPixScale: { value: 1 },
        ...ATMU(),
      };

      starMat = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: /* glsl */`
          attribute vec4 aStar;
          attribute float aPhase;
          uniform mat3 uCelMat;
          uniform float uNight, uMist, uTime, uPixScale;
          uniform vec3 uSun;
          uniform sampler2D tNoise;
          ${ATM_PARS}
          varying vec3 vCol;
          varying float vBright;
          varying float vHalo;

          void main() {
            // Rotate J2000 equatorial star vector into world sky frame (+X East, +Y Up, +Z South, -Z North)
            vec3 d = normalize(uCelMat * position);
            float y = d.y;
            if (y < -0.015 || uNight < 0.01) {
              gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
              gl_PointSize = 0.0;
              vBright = 0.0;
              return;
            }

            float mag = aStar.w;

            // 1. Rozenberg atmospheric airmass & visual extinction near horizon (k_V ~ 0.22 mag/airmass)
            float sh = max(y, 0.0);
            float airmass = 1.0 / (sh + 0.025 * exp(-11.0 * sh));
            float extMag = 0.22 * (airmass - 1.0) + uMist * 1.35 / max(sh + 0.10, 0.10);

            // 2. Subtle lunar glare raises sky background near the full moon disc (-uSun)
            float moonCos = max(dot(d, -uSun), 0.0);
            float moonExt = pow(moonCos, 10.0) * 2.4 + smoothstep(0.9980, 0.9994, moonCos) * 8.0;

            float effMag = mag + extMag + moonExt;

            // 3. Twilight emergence: brightest stars appear first at dusk, mag 6.7 dark-sky stars emerge in full night
            float limMag = mix(-1.8, 6.95, smoothstep(0.04, 0.96, uNight));
            float vis = 1.0 - smoothstep(limMag - 0.55, limMag + 0.45, effMag);
            vis *= smoothstep(0.004, 0.055, y);

            // 4. Cloud & high cirrus occlusion matching skyMat in gfx.js
            vec2 hp = cameraPosition.xz + d.xz * (2600.0 / max(y, 0.04));
            float ci = texture2D(tNoise, hp * vec2(0.00012, 0.0005) + uTime * 0.0004).g
                     * texture2D(tNoise, hp * 0.0004 + 0.5).r;
            float cirrusA = smoothstep(0.25, 0.6, ci) * 0.35 * smoothstep(0.0, 0.2, y) * (1.0 - uMist * 0.5);
            float tC = (700.0 - cameraPosition.y) / max(y, 0.025);
            vec2 cp = cameraPosition.xz + d.xz * tC;
            float den = atmCloud(cp);
            float cloudA = clamp(den * smoothstep(0.0, 0.08, y) * (1.0 - uMist * 0.35) * 1.05, 0.0, 1.0);
            float skyTrans = (1.0 - cirrusA * 0.75) * pow(1.0 - cloudA, 1.6);
            vis *= skyTrans;

            if (vis < 0.003) {
              gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
              gl_PointSize = 0.0;
              vBright = 0.0;
              return;
            }

            // 5. Real Pogson flux: F = 10^(-0.4 * effMag) (Sirius ~3.8, Vega ~1.0, mag 2.5 ~0.1, mag 6.5 ~0.0025)
            float flux = pow(10.0, -0.4 * effMag);

            // 6. Airmass-weighted atmospheric scintillation (gentle overhead, livelier near horizon)
            float scinAmp = clamp(0.05 + 0.13 * pow(max(airmass - 1.0, 0.0), 0.62), 0.05, 0.38);
            float scinF = 2.6 + fract(aPhase * 0.37) * 3.4;
            float tw = 1.0 + scinAmp * (0.62 * sin(uTime * scinF + aPhase) + 0.38 * sin(uTime * scinF * 1.71 + aPhase * 2.13));

            // 7. Human-eye dynamic range compression:
            //    Combine true flux intensity with subtle optical PSF radius growth for bright 0th/1st-mag stars
            float bCore = pow(flux, 0.42) * 1.38 * vis * tw;
            float sz = clamp(1.45 + pow(flux, 0.28) * 3.85, 1.35, 9.2) * uPixScale;

            // Subtle warm atmospheric reddening near the horizon
            float redK = clamp((airmass - 1.6) * 0.075, 0.0, 0.62);
            vCol = mix(aStar.rgb, aStar.rgb * vec3(1.18, 0.88, 0.62), redK);
            vBright = bCore;
            // Only bright stars (mag < 2.2) produce a soft naked-eye optical scatter halo; faint stars stay crisp pinpoints
            vHalo = 1.0 - smoothstep(-1.0, 2.6, effMag);

            vec4 p = projectionMatrix * modelViewMatrix * vec4(d * 1150.0, 1.0);
            gl_Position = p.xyww;
            gl_PointSize = sz;
          }
        `,
        fragmentShader: /* glsl */`
          varying vec3 vCol;
          varying float vBright;
          varying float vHalo;

          void main() {
            if (vBright <= 0.002) discard;
            vec2 q = gl_PointCoord - 0.5;
            float r2 = dot(q, q) * 4.0;
            if (r2 > 1.0) discard;
            float r = sqrt(r2);

            // Crisp Gaussian stellar core + delicate exponential optical scatter halo on bright stars
            float coreK = mix(5.2, 13.0, vHalo);
            float core = exp(-r2 * coreK);
            float halo = vHalo * 0.24 * exp(-r * 3.8) * (1.0 - r);
            // Bright star cores desaturate slightly toward pure white at the hot center, preserving hue in the halo
            vec3 coreCol = mix(vCol, vec3(1.0), clamp(core * vBright * 0.28, 0.0, 0.72));
            vec3 rad = coreCol * (core * vBright) + vCol * (halo * vBright);

            gl_FragColor = vec4(rad, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        fog: false,
      });

      starMesh = new THREE.Points(geo, starMat);
      starMesh.name = 'realStars';
      starMesh.frustumCulled = false;
      starMesh.renderOrder = -9;
      starMesh.userData.noCast = true;
      starMesh.visible = false;
      scene.add(starMesh);
      return starMesh;
    } catch (err) {
      console.warn('stars: catalog not loaded', err);
      loadProm = null;
      return null;
    }
  })();
  return loadProm;
}

const _cel = new THREE.Matrix3();
export function updateStars(hours, night, mist, sunDir) {
  setCelestialMatrix(hours, _cel);
  if (MATS.skyU?.uCelInv) MATS.skyU.uCelInv.value.copy(_cel).transpose();
  if (!starMesh || !starMat) return;
  const show = night > 0.01 && !G.inCave;
  starMesh.visible = show;
  if (!show) return;
  const u = starMat.uniforms;
  u.uCelMat.value.copy(_cel);
  u.uNight.value = night;
  u.uMist.value = mist;
  u.uSun.value.copy(sunDir);
  const pr = renderer ? renderer.getPixelRatio() : 1;
  u.uPixScale.value = pr * clamp((typeof innerHeight !== 'undefined' ? innerHeight : 900) / 900, 0.75, 1.85);
  starMesh.position.copy(camera.position);
}
