// Atmosphere and weather. The sky, fog and light are set by gfx.updateSky from the time of day; this module then lays the
// weather over them: cloud cover and its drifting shadows, mist that pools in the hollows, overcast light, rain, storms with
// lightning, wind in the trees, and small life in the air (pollen by day, fireflies at dusk).
import { THREE, G, clamp, smooth } from './core.js';
import { scene, camera, renderer, U, MATS, sun, hemi } from './gfx.js';
import { sfx } from './audio.js';

// each kind of weather: cloud cover, rain, fog, wind, storm; and how likely each is to follow it
const KINDS = {
  clear: { cover: 0.12, rain: 0, fog: 0, wind: 0.35, storm: 0, next: { fair: 3, clear: 1, fog: 0.5 } },
  fair: { cover: 0.34, rain: 0, fog: 0, wind: 0.5, storm: 0, next: { clear: 2, cloudy: 2, fair: 1 } },
  cloudy: { cover: 0.58, rain: 0, fog: 0.1, wind: 0.65, storm: 0, next: { fair: 2, overcast: 2, drizzle: 1 } },
  overcast: { cover: 0.86, rain: 0, fog: 0.2, wind: 0.6, storm: 0, next: { cloudy: 1, drizzle: 2, rain: 1.5, fog: 0.6 } },
  fog: { cover: 0.62, rain: 0, fog: 1, wind: 0.12, storm: 0, next: { cloudy: 2, fair: 1, overcast: 1 } },
  drizzle: { cover: 0.9, rain: 0.35, fog: 0.35, wind: 0.55, storm: 0, next: { overcast: 2, rain: 1.2, cloudy: 1 } },
  rain: { cover: 0.97, rain: 0.8, fog: 0.3, wind: 0.9, storm: 0, next: { drizzle: 2, overcast: 1, storm: 0.8 } },
  storm: { cover: 1, rain: 1, fog: 0.25, wind: 1.35, storm: 1, next: { rain: 2, drizzle: 1 } },
};
export const WX = { kind: 'fair', cover: 0.34, rain: 0, fog: 0, wind: 0.5, storm: 0, until: 240, flash: 0, nextBolt: 8 };
let driftX = 0, driftZ = 0, rainDriftX = 0, rainDriftZ = 0, rain = null, motes = null, ready = false;
const pendingThunder = [];

function pickNext() {
  const opts = KINDS[WX.kind].next, tot = Object.values(opts).reduce((a, b) => a + b, 0);
  let r = Math.random() * tot; for (const k in opts) { r -= opts[k]; if (r <= 0) return k; } return 'fair';
}
// set the weather by name (also used by the console and tests): eases there over a minute unless `now`
export function setWeather(kind, now = false) {
  if (!KINDS[kind]) return; WX.kind = kind; WX.until = 180 + Math.random() * 360;
  if (now) Object.assign(WX, { cover: KINDS[kind].cover, rain: KINDS[kind].rain, fog: KINDS[kind].fog, wind: KINDS[kind].wind, storm: KINDS[kind].storm });
}
G.setWeather = setWeather;
export function resetWeather() {
  Object.assign(WX, { kind: 'fair', cover: 0.34, rain: 0, fog: 0, wind: 0.5, storm: 0, flash: 0, until: 240, nextBolt: 8 });
  pendingThunder.length = 0;
  rainDriftX = 0; rainDriftZ = 0;
  U.uAtm.value.set(1, 1, 0, 0);
  U.uCloudL.value.z = WX.cover;
  const wb = 0.5 + WX.wind; U.uWind.value.set(0.8 * wb, 0.3 * wb);
  if (rain) rain.visible = false;
  if (motes) motes.visible = false;
  sfx.weather && sfx.weather(0, WX.wind, false);
}

// ---------------- rain: streaks in a box that travels with the camera (one draw call) ----------------
function makeRain() {
  const N = 4200, pos = new Float32Array(N * 2 * 3), seed = new Float32Array(N * 2 * 4);
  for (let i = 0; i < N; i++) {
    const x = Math.random(), y = Math.random(), z = Math.random(), r = Math.random();
    for (let e = 0; e < 2; e++) { pos.set([x, y, z], (i * 2 + e) * 3); seed.set([x, y, z, e === 0 ? r : -1 - r], (i * 2 + e) * 4); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.BufferAttribute(seed, 4));
  const m = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uAmt: { value: 0 }, uWindV: { value: new THREE.Vector2() }, uRainDrift: { value: new THREE.Vector2() }, uCol: { value: new THREE.Color() } },
    vertexShader: /* glsl */`
      attribute vec4 aS; uniform float uT, uAmt; uniform vec3 uC; uniform vec2 uWindV, uRainDrift; varying float vA;
      void main() {
        float r = abs(aS.w) - (aS.w < 0.0 ? 1.0 : 0.0), tail = aS.w < 0.0 ? 1.0 : 0.0;
        vec3 B = vec3(36.0, 24.0, 36.0), fall = vec3(uWindV.x, -11.0 - r * 3.0, uWindV.y);
        vec3 p = aS.xyz * B + vec3(uRainDrift.x, fall.y * uT, uRainDrift.y);
        p = mod(p - uC + B * 0.5, B) + uC - B * 0.5;      // wrap around the camera
        p -= fall * 0.032 * tail;                          // the streak's tail trails behind its head
        vA = (r < uAmt ? 1.0 : 0.0) * (1.0 - smoothstep(9.0, 18.0, length(p - uC)));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uCol; varying float vA;
      void main() {
        if (vA < 0.01) discard;
        gl_FragColor = vec4(uCol, 0.32 * vA);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false,
  });
  const ls = new THREE.LineSegments(g, m); ls.frustumCulled = false; ls.renderOrder = 5; ls.userData.noCast = true;
  scene.add(ls); return ls;
}
// ---------------- motes: pollen drifting in the sun by day, fireflies blinking at dusk (one draw call) ----------------
function makeMotes() {
  const N = 420, pos = new Float32Array(N * 3), s = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos.set([Math.random(), Math.random(), Math.random()], i * 3); s[i] = Math.random(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uFly: { value: 0 }, uDust: { value: 0 }, uScale: { value: 400 } },
    vertexShader: /* glsl */`
      attribute float aS; uniform float uT, uFly, uDust, uScale; uniform vec3 uC; varying float vA; varying float vFly;
      void main() {
        vec3 B = vec3(30.0, 5.6, 30.0);
        vec3 p = position * B + vec3(sin(uT * 0.3 + aS * 40.0) * 1.5, sin(uT * 0.5 + aS * 17.0) * 0.6, cos(uT * 0.27 + aS * 23.0) * 1.5) + vec3(uT * 0.25, 0.0, uT * 0.1);
        p.xz = mod(p.xz - uC.xz + B.xz * 0.5, B.xz) + uC.xz - B.xz * 0.5;
        float y0 = uC.y - 1.6;
        p.y = y0 + mod(p.y - y0, B.y);
        bool fly = aS > 0.55;
        vFly = fly ? 1.0 : 0.0;
        float blink = smoothstep(0.55, 1.0, sin(uT * (1.3 + aS * 2.0) + aS * 60.0));
        vA = fly ? uFly * blink : uDust * 0.5;
        vA *= 1.0 - smoothstep(8.0, 15.0, length(p - uC));
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_PointSize = (fly ? 3.2 : 1.6) * uScale / max(-mv.z, 0.5) * 0.05;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying float vA; varying float vFly;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (vA < 0.01 || d > 0.5) discard;
        vec3 c = vFly > 0.5 ? vec3(0.75, 1.0, 0.35) * 3.0 : vec3(1.0, 0.95, 0.8) * 1.4;
        gl_FragColor = vec4(c, vA * (1.0 - d * 2.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 6; pts.userData.noCast = true;
  scene.add(pts); return pts;
}

const grey = new THREE.Color();
// called each frame after updateSky has set the sky for the time of day; returns nothing, adjusts the shared lighting state
export function updateAtmos(dt, light) {
  if (!ready) { rain = makeRain(); motes = makeMotes(); ready = true; }
  const on = (G.settings.weather ?? 1) !== 0, q = G.settings.clouds ?? 1;
  const sim = G.mode === 'play' && !G.menuOpen?.();
  const animDt = (G.mode === 'play' && G.menuOpen?.()) ? 0 : dt;
  const day = light?.day ?? 1, dusk = light?.dusk ?? 0, night = light?.night ?? 0;
  // the weather changes now and then, easing over a minute or so
  if (sim) {
    WX.until -= dt;
    if (WX.until <= 0 && on) setWeather(pickNext());
    const K = on ? KINDS[WX.kind] : KINDS.fair, ease = Math.min(1, dt / 40);
    for (const k of ['cover', 'rain', 'fog', 'wind', 'storm']) WX[k] += (K[k] - WX[k]) * ease;
  }
  const cover = WX.cover, rainA = WX.rain;
  // clouds and rain drift with the wind; their shadows go with them
  driftX += animDt * (0.0035 + WX.wind * 0.006); driftZ += animDt * (0.0012 + WX.wind * 0.002);
  rainDriftX = ((rainDriftX + animDt * WX.wind * 2.5) % 36 + 36) % 36;
  rainDriftZ = ((rainDriftZ + animDt * WX.wind * 1.2) % 36 + 36) % 36;
  U.uCloudL.value.set(driftX, driftZ, cover, 1 / 1400);
  // overcast: the sun's direct light is veiled, the sky goes grey and the light becomes soft and even
  const veil = Math.pow(cover, 1.6) * 0.88;
  U.uSunCol.value.multiplyScalar(1 - veil); sun.color.copy(U.uSunCol.value);
  const lum = (c) => (c.r + c.g + c.b) / 3;
  const desat = (c, k, gain = 1) => { const l = lum(c) * gain; c.lerp(grey.setRGB(l, l, l), k); };
  desat(U.uSky.value, cover * 0.55, 1 + cover * 0.15); hemi.color.copy(U.uSky.value);
  const su = MATS.skyU; if (su) {
    desat(su.uZen.value, cover * 0.75, 1 - cover * 0.25); desat(su.uHor.value, cover * 0.6, 1 - cover * 0.15);
    // rain clouds are dark slate; fair-weather ones white
    su.uCloud.value.multiplyScalar(1 - rainA * 0.45 - WX.storm * 0.2); su.uCloudDark.value.multiplyScalar(1 - cover * 0.35 - WX.storm * 0.3);
    su.uCQ.value = q;
  }
  desat(U.uFogCol.value, cover * 0.5, 1 - cover * 0.1); if (scene.fog) scene.fog.color.copy(U.uFogCol.value);
  if (MATS.water && su) { MATS.water.uniforms.uZen.value.copy(su.uZen.value); MATS.water.uniforms.uHor.value.copy(su.uHor.value); }
  // storms: decay flash before cave early-return and before setting uAtm so sky dome, hemi, and rain stay in sync
  WX.flash = Math.max(0, WX.flash - dt * 5);
  if (sim) {
    for (let i = pendingThunder.length - 1; i >= 0; i--) {
      pendingThunder[i].t -= dt;
      if (pendingThunder[i].t <= 0) {
        const vol = pendingThunder[i].vol;
        pendingThunder.splice(i, 1);
        if (!G.inCave && on) sfx.thunder && sfx.thunder(vol);
      }
    }
    if (WX.storm > 0.6 && on && !G.inCave) {
      WX.nextBolt -= dt;
      if (WX.nextBolt <= 0) {
        WX.nextBolt = 5 + Math.random() * 16;
        WX.flash = 1;
        const d = 1 + Math.random() * 4;
        pendingThunder.push({ t: d, vol: 1.2 - d * 0.18 });
      }
    }
  }
  // underground the sky is gone: the dark closes in a few strides away, with no sky-coloured haze
  if (G.inCave) {
    if (scene.fog) {
      scene.fog.color.setRGB(0.004, 0.004, 0.005); U.uFogCol.value.copy(scene.fog.color);
      scene.fog.near = 4; scene.fog.far = 48; U.uFog.value.set(4, 48);
    }
    U.uFogH.value.set(0, 0, 0.1, 0); U.uAtm.value.set(1, 0, 0, 0); rain.visible = false; motes.visible = false; sfx.weather && sfx.weather(0, 0.15, true);
    return;
  }
  // fog: visibility falls in fog and rain; mist lies in the hollows at dawn, over water, and in foul weather
  const fogK = WX.fog;
  if (scene.fog) { const k = 1 - fogK * 0.72 - rainA * 0.25; scene.fog.near *= 1 - fogK * 0.6; scene.fog.far *= Math.max(0.2, k); U.uFog.value.set(scene.fog.near, scene.fog.far); }
  const mist = G.mist ?? 0;
  U.uFogH.value.set(2 + fogK * 10, 0.0025 + mist * 0.028 + fogK * 0.05 + rainA * 0.008, 0.075 - fogK * 0.03, clamp(mist * 0.7 + fogK * 0.6, 0, 1));
  U.uAtmSun.value.copy(U.uSunDir.value); U.uAtmSunCol.value.copy(U.uSunCol.value).multiplyScalar(0.6).lerp(U.uFogCol.value, 0.4);
  U.uAtm.value.set(1, day * (1 - cover * 0.7), on && q ? 0.42 * day * clamp(1 - Math.pow(cover, 3), 0, 1) * smooth(0.04, 0.3, cover) : 0, WX.flash);
  // wind sways the trees and grass harder in a blow
  const wb = 0.5 + WX.wind; U.uWind.value.set(0.8 * wb, 0.3 * wb);
  if (WX.flash > 0) { const f = WX.flash * (0.5 + 0.5 * Math.sin(G.t * 60)); U.uSky.value.addScalar(f * 0.5); hemi.color.copy(U.uSky.value); }
  // rain in the air around the camera; none under a roof
  const indoor = G.player?.indoor;
  rain.visible = rainA > 0.02 && !indoor && on;
  if (rain.visible) {
    const ru = rain.material.uniforms; ru.uT.value = G.t; ru.uC.value.copy(camera.position); ru.uAmt.value = rainA;
    ru.uWindV.value.set(WX.wind * 2.5, WX.wind * 1.2);
    ru.uRainDrift.value.set(rainDriftX, rainDriftZ);
    ru.uCol.value.copy(U.uSky.value).multiplyScalar(1.6).addScalar(0.08 + WX.flash * 0.6);
  }
  // pollen in clear daylight; fireflies in the warm dusk and early night, never in rain
  const mu = motes.material.uniforms; mu.uT.value = G.t; mu.uC.value.copy(camera.position); mu.uScale.value = renderer ? renderer.domElement.height : innerHeight;
  mu.uDust.value = day * (1 - cover) * (1 - rainA) * 0.35;
  mu.uFly.value = Math.max(dusk, night * 0.8) * (1 - rainA) * (1 - WX.fog * 0.5) * (1 - cover * 0.4);
  motes.visible = on && (mu.uDust.value > 0.02 || mu.uFly.value > 0.02) && !indoor;
  // sound of the weather
  sfx.weather && sfx.weather(on ? rainA : 0, on ? WX.wind : 0.4, !!indoor);
}
