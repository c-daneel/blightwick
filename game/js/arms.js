// Two-handed weapons, the newer movesets and the flail's swinging head.
// Every weapon hangs from the right hand, which the clips pose. For a two-hander the left arm is solved each frame
// (two bones, the elbow a hinge, kept on the side the pose put it) so the left hand stays closed on the haft
// wherever the swing has carried it. The flail's chain and ball swing on their own under gravity.
import { THREE, clamp } from './core.js';
import { CLIPS, deg, legIK, BI, HY, HZ, PL, REST_ROLL, gripPoint } from './rig.js';
import { ITEMS, itemGeo, shieldGripGeo } from './items.js';
import { MATS } from './gfx.js';

// ---------------- the arm solver ----------------
// Bend arm `side` ('l' or 'r') so its hand closes on world point T around a haft along world axis A, the elbow
// toward world point pole. k blends from the pose as it was (0) to solved (1). World matrices must be current.
// GRIP: where the closed hand holds the haft, in the hand's frame (the rig's own, rig.grip[side]).
const GRIP_L = gripPoint('l');
const V = () => new THREE.Vector3();
const vS = V(), vE = V(), vW = V(), vD = V(), vN = V(), vF = V(), vT = V(), vSc = V(), uX = V(), uY = V(), uZ = V(), hX = V(), hY = V(), hZ = V();
const mB = new THREE.Matrix4(), qU = new THREE.Quaternion(), qF = new THREE.Quaternion(), qH = new THREE.Quaternion(), qP = new THREE.Quaternion(), qL = new THREE.Quaternion(), qX = new THREE.Quaternion();
const AX1 = new THREE.Vector3(1, 0, 0);
export function armIK(B, side, T, A, pole, k = 1, GRIP = GRIP_L) {
  const ua = B[side + 'UA'], fa = B[side + 'FA'], hd = B[side + 'Hand'];
  ua.getWorldPosition(vS); fa.getWorldPosition(vE); hd.getWorldPosition(vW); ua.getWorldScale(vSc);
  const a = vS.distanceTo(vE), b = vE.distanceTo(vW), sc = vSc.x;
  hZ.copy(A).normalize();
  // the elbow: on the circle the two bones allow, toward the pole; the wrist pulled in if it is out of reach
  const elbow = () => {
    vD.copy(vW).sub(vS); let d = vD.length(); vD.divideScalar(d || 1); d = clamp(d, Math.abs(a - b) + 1e-4, a + b - 1e-4);
    const ca = (a * a + d * d - b * b) / (2 * a * d), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
    vN.copy(pole).sub(vS); vN.addScaledVector(vD, -vN.dot(vD));
    if (vN.lengthSq() < 1e-10) {
      if (Math.abs(vD.y) > 0.99) vN.set(0, 0, -1).addScaledVector(vD, vD.z);
      else vN.set(0, -1, 0).addScaledVector(vD, vD.y);
    }
    vN.normalize();
    vE.copy(vS).addScaledVector(vD, a * ca).addScaledVector(vN, a * sa);
    vW.copy(vS).addScaledVector(vD, d);
  };
  // the upper arm (its -y runs down the bone, the forearm folds toward its +z) and the hand, closed round the haft
  // with no twist at the wrist: the hand turns with the forearm and only bends
  const frames = () => {
    uY.copy(vE).sub(vS).normalize().negate(); vF.copy(vW).sub(vE).normalize();
    uZ.copy(vF).addScaledVector(uY, -vF.dot(uY)); if (uZ.lengthSq() < 1e-8) uZ.copy(vN); uZ.normalize(); uX.crossVectors(uY, uZ);
    hX.copy(uX).addScaledVector(hZ, -uX.dot(hZ)); if (hX.lengthSq() < 1e-8) hX.copy(uZ).cross(hZ); hX.normalize(); hY.crossVectors(hZ, hX);
  };
  for (let it = 0; it < 4; it++) {
    elbow(); frames();
    vW.copy(T).addScaledVector(hX, -GRIP.x * sc).addScaledVector(hY, -GRIP.y * sc).addScaledVector(hZ, -GRIP.z * sc);
  }
  elbow(); frames();
  qU.setFromRotationMatrix(mB.makeBasis(uX, uY, uZ));
  qF.setFromAxisAngle(AX1, -Math.acos(clamp(-uY.dot(vF), -1, 1)));
  qH.setFromRotationMatrix(mB.makeBasis(hX, hY, hZ));
  // to local rotations, blended with the pose's own
  ua.parent.getWorldQuaternion(qP); qL.copy(qP).invert().multiply(qU); ua.quaternion.slerp(qL, k);
  fa.quaternion.slerp(qF, k);
  qX.copy(qU).multiply(qF).invert().multiply(qH); hd.quaternion.slerp(qX, k);
  ua.updateMatrixWorld(true);
  return vW;
}

// ---------------- movesets ----------------
// Each key was solved from where the weapon should be (right-hand grip and the line of the haft) by bending both arms
// with armIK above, so the angles are consistent with a left hand on the haft; the runtime grip only corrects the drift
// that interpolating angles between keys brings.
const NEW = {
  // -------- Greatswords (Zweihänder, Executioner, Wardblade, Marrow-Cleaver, Oathblade) --------
  // Heavy 2-stage anticipation coil -> explosive extended-arm sweeping cleave -> momentum drag follow-through
  great1: {
    roll: -42, dur: 1.04, act: [0.43, 0.56], move: 0.92, releaseT: 0.36, keys: [
      [0, 'base'],
      [0.24, deg({ chest: [-6, -42, -4], spine: [-4, -14, 0], hipY: -0.08, hipZ: -0.05, rUA: [-64, -16, 34], rFA: [-88, 0, 0], rHand: [18, -12, 0], lUA: [-48, -42, 20], lFA: [-78, 0, 0], lHand: [22, 2, 0] }), -58],
      [0.37, deg({ chest: [-10, -60, -6], spine: [-6, -22, 0], hipY: -0.12, hipZ: -0.09, rUA: [-76, -22, 40], rFA: [-86, 0, 0], rHand: [16, -14, 0], lUA: [-54, -52, 24], lFA: [-74, 0, 0], lHand: [20, 0, 0] }), -50],
      [0.50, deg({ chest: [14, 28, 4], spine: [12, 12, 0], hipY: -0.20, hipZ: 0.24, rUA: [-70, 20, -14], rFA: [-24, 0, 0], rHand: [78, -6, 0], lUA: [-52, -28, 12], lFA: [-56, 0, 0], lHand: [56, 12, 0] }), -28],
      [0.68, deg({ chest: [16, 54, 6], spine: [14, 22, 0], hipY: -0.18, hipZ: 0.22, rUA: [-42, 48, -4], rFA: [-42, 0, 0], rHand: [86, -8, 0], lUA: [-28, -8, -16], lFA: [-82, 0, 0], lHand: [70, 16, 0] }), -44],
      [1, 'base'],
    ] },
  great2: {
    roll: -148, dur: 1.02, act: [0.42, 0.56], move: 0.85, releaseT: 0.35, keys: [
      [0, 'base'],
      [0.24, deg({ chest: [8, 46, 5], spine: [6, 18, 0], hipY: -0.11, hipZ: -0.04, rUA: [-46, 52, -8], rFA: [-74, 0, 0], rHand: [56, 8, 0], lUA: [-34, -8, 18], lFA: [-76, 0, 0], lHand: [48, 12, 0] }), -140],
      [0.36, deg({ chest: [10, 60, 6], spine: [8, 24, 0], hipY: -0.14, hipZ: -0.06, rUA: [-50, 60, -10], rFA: [-68, 0, 0], rHand: [62, 10, 0], lUA: [-36, -4, 20], lFA: [-74, 0, 0], lHand: [52, 14, 0] }), -154],
      [0.50, deg({ chest: [10, -24, -4], spine: [10, -10, 0], hipY: -0.20, hipZ: 0.22, rUA: [-66, -10, 4], rFA: [-34, 0, 0], rHand: [78, -6, 0], lUA: [-38, -22, 22], lFA: [-68, 0, 0], lHand: [58, 10, 0] }), 18],
      [0.69, deg({ chest: [-4, -50, -6], spine: [2, -20, 0], hipY: -0.14, hipZ: 0.16, rUA: [-64, -28, 8], rFA: [-48, 0, 0], rHand: [66, -10, 0], lUA: [-42, -36, 20], lFA: [-74, 0, 0], lHand: [56, 8, 0] }), 30],
      [1, 'base'],
    ] },
  greatHeavy: {
    roll: -90, dur: 1.52, act: [0.52, 0.62], move: 1.35, releaseT: 0.46, groundSlam: 0.56, groundSlamAmt: 0.12, keys: [
      [0, 'base'],
      [0.30, deg({ chest: [-12, -10, 0], spine: [-6, -4, 0], hipY: -0.06, hipZ: -0.06, rUA: [-112, 10, -10], rFA: [-68, 0, 0], rHand: [14, 0, 0], lUA: [-114, -18, 16], lFA: [-58, 0, 0], lHand: [-6, -2, 0] }), -90],
      [0.45, deg({ chest: [-18, -10, 0], spine: [-10, -4, 0], hipY: -0.02, hipZ: -0.09, rUA: [-126, 8, -8], rFA: [-62, 0, 0], rHand: [20, 0, 0], lUA: [-126, -16, 16], lFA: [-54, 0, 0], lHand: [-4, -2, 0] }), -90],
      [0.56, deg({ chest: [24, 4, 0], spine: [16, 2, 0], hipY: -0.24, hipZ: 0.30, rUA: [-82, 10, -8], rFA: [-26, 0, 0], rHand: [66, -4, 0], lUA: [-76, -20, 16], lFA: [-44, 0, 0], lHand: [54, 8, 0] }), -90],
      [0.78, deg({ chest: [26, 4, 0], spine: [18, 2, 0], hipY: -0.26, hipZ: 0.28, rUA: [-74, 8, -8], rFA: [-34, 0, 0], rHand: [66, -6, 0], lUA: [-68, -22, 16], lFA: [-52, 0, 0], lHand: [58, 10, 0] }), -90],
      [1, 'base'],
    ] },
  // -------- Greataxes (Dane Axe, Reaver's Greataxe, Blackvein Greataxe) --------
  // High-shoulder diagonal executioner chop -> low-left rising cleave -> towering guillotine overhead
  axe1: {
    roll: -56, dur: 1.08, act: [0.44, 0.57], move: 0.96, releaseT: 0.38, keys: [
      [0, 'base'],
      [0.25, deg({ chest: [-10, -44, -4], spine: [-6, -16, 0], hipY: -0.08, hipZ: -0.06, rUA: [-92, -12, 30], rFA: [-86, 0, 0], rHand: [24, -10, 0], lUA: [-76, -38, 22], lFA: [-74, 0, 0], lHand: [18, 0, 0] }), -68],
      [0.39, deg({ chest: [-16, -58, -6], spine: [-8, -22, 0], hipY: -0.10, hipZ: -0.10, rUA: [-112, -18, 34], rFA: [-78, 0, 0], rHand: [28, -12, 0], lUA: [-94, -46, 24], lFA: [-66, 0, 0], lHand: [20, -2, 0] }), -62],
      [0.52, deg({ chest: [18, 32, 4], spine: [12, 14, 0], hipY: -0.22, hipZ: 0.26, rUA: [-74, 22, -12], rFA: [-24, 0, 0], rHand: [72, -6, 0], lUA: [-64, -24, 12], lFA: [-48, 0, 0], lHand: [56, 10, 0] }), -46],
      [0.72, deg({ chest: [22, 52, 6], spine: [14, 22, 0], hipY: -0.20, hipZ: 0.22, rUA: [-48, 44, -4], rFA: [-38, 0, 0], rHand: [80, -8, 0], lUA: [-36, -10, -12], lFA: [-72, 0, 0], lHand: [68, 14, 0] }), -56],
      [1, 'base'],
    ] },
  axe2: {
    roll: 24, dur: 1.06, act: [0.43, 0.57], move: 0.88, releaseT: 0.36, keys: [
      [0, 'base'],
      [0.24, deg({ chest: [14, 44, 5], spine: [10, 16, 0], hipY: -0.15, hipZ: -0.04, rUA: [-50, 44, -10], rFA: [-36, 0, 0], rHand: [94, 8, 0], lUA: [-36, -10, 16], lFA: [-64, 0, 0], lHand: [62, 12, 0] }), 12],
      [0.37, deg({ chest: [18, 56, 6], spine: [12, 22, 0], hipY: -0.18, hipZ: -0.06, rUA: [-54, 52, -12], rFA: [-30, 0, 0], rHand: [102, 10, 0], lUA: [-38, -6, 18], lFA: [-62, 0, 0], lHand: [68, 14, 0] }), 22],
      [0.52, deg({ chest: [2, -24, -5], spine: [4, -10, 0], hipY: -0.14, hipZ: 0.24, rUA: [-82, -12, 2], rFA: [-28, 0, 0], rHand: [74, -6, 0], lUA: [-54, -24, 22], lFA: [-62, 0, 0], lHand: [52, 8, 0] }), 28],
      [0.72, deg({ chest: [-12, -50, -6], spine: [-4, -20, 0], hipY: -0.10, hipZ: 0.16, rUA: [-92, -26, 8], rFA: [-46, 0, 0], rHand: [58, -8, 0], lUA: [-66, -38, 22], lFA: [-68, 0, 0], lHand: [44, 6, 0] }), 34],
      [1, 'base'],
    ] },
  axeHeavy: {
    roll: -90, dur: 1.58, act: [0.53, 0.63], move: 1.42, releaseT: 0.47, groundSlam: 0.58, groundSlamAmt: 0.15, keys: [
      [0, 'base'],
      [0.30, deg({ chest: [-12, -10, 0], spine: [-6, -4, 0], hipY: -0.08, hipZ: -0.06, rUA: [-116, 10, -10], rFA: [-66, 0, 0], rHand: [14, 0, 0], lUA: [-118, -18, 16], lFA: [-56, 0, 0], lHand: [-6, -2, 0] }), -90],
      [0.47, deg({ chest: [-20, -10, 0], spine: [-10, -4, 0], hipY: -0.02, hipZ: -0.10, rUA: [-132, 8, -8], rFA: [-58, 0, 0], rHand: [22, 0, 0], lUA: [-132, -16, 16], lFA: [-50, 0, 0], lHand: [-4, -2, 0] }), -90],
      [0.58, deg({ chest: [26, 4, 0], spine: [18, 2, 0], hipY: -0.26, hipZ: 0.32, rUA: [-84, 10, -8], rFA: [-24, 0, 0], rHand: [64, -4, 0], lUA: [-78, -20, 16], lFA: [-42, 0, 0], lHand: [54, 8, 0] }), -90],
      [0.80, deg({ chest: [28, 4, 0], spine: [18, 2, 0], hipY: -0.28, hipZ: 0.28, rUA: [-76, 8, -8], rFA: [-34, 0, 0], rHand: [64, -6, 0], lUA: [-70, -22, 16], lFA: [-50, 0, 0], lHand: [58, 10, 0] }), -90],
      [1, 'base'],
    ] },
  // -------- Greatclubs, Mauls & Greatpicks (River Troll's Greatclub, Siege Maul, Foreman's Greatpick, Chitin Husk-Crusher) --------
  // Colossal shoulder-heave downward crush -> low earth-ripper uppercut -> earth-shattering two-handed pancake slam
  club1: {
    roll: -82, dur: 1.18, act: [0.46, 0.59], move: 1.05, releaseT: 0.40, groundSlam: 0.55, groundSlamAmt: 0.08, keys: [
      [0, 'base'],
      [0.26, deg({ chest: [-12, -36, -4], spine: [-8, -14, 0], hipY: -0.10, hipZ: -0.07, rUA: [-112, -8, 24], rFA: [-84, 0, 0], rHand: [18, -8, 0], lUA: [-98, -32, 20], lFA: [-72, 0, 0], lHand: [12, 0, 0] }), -88],
      [0.41, deg({ chest: [-20, -52, -6], spine: [-10, -20, 0], hipY: -0.08, hipZ: -0.11, rUA: [-132, -14, 26], rFA: [-70, 0, 0], rHand: [26, -10, 0], lUA: [-118, -40, 22], lFA: [-60, 0, 0], lHand: [14, -2, 0] }), -86],
      [0.54, deg({ chest: [24, 26, 4], spine: [16, 12, 0], hipY: -0.24, hipZ: 0.28, rUA: [-76, 18, -10], rFA: [-24, 0, 0], rHand: [68, -6, 0], lUA: [-68, -22, 14], lFA: [-44, 0, 0], lHand: [56, 10, 0] }), -76],
      [0.76, deg({ chest: [26, 44, 6], spine: [18, 18, 0], hipY: -0.24, hipZ: 0.24, rUA: [-54, 38, -4], rFA: [-40, 0, 0], rHand: [74, -8, 0], lUA: [-44, -12, -8], lFA: [-68, 0, 0], lHand: [66, 14, 0] }), -82],
      [1, 'base'],
    ] },
  club2: {
    roll: -120, dur: 1.16, act: [0.45, 0.58], move: 0.95, releaseT: 0.38, keys: [
      [0, 'base'],
      [0.25, deg({ chest: [16, 44, 6], spine: [12, 16, 0], hipY: -0.18, hipZ: -0.04, rUA: [-48, 44, -10], rFA: [-34, 0, 0], rHand: [96, 8, 0], lUA: [-34, -10, 16], lFA: [-64, 0, 0], lHand: [64, 12, 0] }), -116],
      [0.39, deg({ chest: [20, 54, 7], spine: [14, 22, 0], hipY: -0.22, hipZ: -0.06, rUA: [-52, 50, -12], rFA: [-28, 0, 0], rHand: [104, 10, 0], lUA: [-36, -6, 18], lFA: [-60, 0, 0], lHand: [70, 14, 0] }), -126],
      [0.54, deg({ chest: [-4, -24, -5], spine: [2, -10, 0], hipY: -0.14, hipZ: 0.24, rUA: [-88, -10, 2], rFA: [-28, 0, 0], rHand: [72, -6, 0], lUA: [-60, -24, 22], lFA: [-58, 0, 0], lHand: [48, 8, 0] }), -124],
      [0.76, deg({ chest: [-16, -46, -6], spine: [-8, -18, 0], hipY: -0.08, hipZ: 0.16, rUA: [-110, -22, 10], rFA: [-50, 0, 0], rHand: [46, -8, 0], lUA: [-84, -36, 22], lFA: [-64, 0, 0], lHand: [34, 6, 0] }), -96],
      [1, 'base'],
    ] },
  clubHeavy: {
    roll: -90, dur: 1.66, act: [0.54, 0.64], move: 1.48, releaseT: 0.48, groundSlam: 0.58, groundSlamAmt: 0.18, keys: [
      [0, 'base'],
      [0.24, deg({ chest: [-8, -10, 0], spine: [-4, -4, 0], hipY: -0.14, hipZ: -0.06, rUA: [-106, 12, -10], rFA: [-74, 0, 0], rHand: [10, 0, 0], lUA: [-110, -20, 16], lFA: [-62, 0, 0], lHand: [-10, -2, 0] }), -90],
      [0.48, deg({ chest: [-20, -10, 0], spine: [-10, -4, 0], hipY: 0.0, hipZ: -0.10, rUA: [-134, 8, -8], rFA: [-56, 0, 0], rHand: [20, 0, 0], lUA: [-134, -16, 16], lFA: [-48, 0, 0], lHand: [-4, -2, 0] }), -90],
      [0.58, deg({ chest: [28, 2, 0], spine: [18, 0, 0], hipY: -0.28, hipZ: 0.34, rUA: [-86, 10, -8], rFA: [-24, 0, 0], rHand: [62, -4, 0], lUA: [-80, -20, 16], lFA: [-42, 0, 0], lHand: [54, 8, 0] }), -90],
      [0.82, deg({ chest: [30, 2, 0], spine: [20, 0, 0], hipY: -0.28, hipZ: 0.30, rUA: [-78, 8, -8], rFA: [-34, 0, 0], rHand: [62, -6, 0], lUA: [-72, -22, 16], lFA: [-50, 0, 0], lHand: [58, 10, 0] }), -90],
      [1, 'base'],
    ] },
  pole1: {
    roll: -170, dur: 1, act: [0.42, 0.6], move: 0.5, keys: [
      [0, 'base'],
      [0.3, deg({ chest: [-4, 35, 0], spine: [-2, 15, 0], hipY: -0.05, rUA: [19, 30, -14], rFA: [-98, 0, 0], rHand: [57, 13, 0], lUA: [-31, -23, 15], lFA: [-78, 0, 0], lHand: [107, 63, 0] })],
      [0.42, deg({ chest: [3, 12, 0], spine: [3, 6, 0], hipY: -0.08, hipZ: 0.06, rUA: [36, 28, -24], rFA: [-103, 0, 0], rHand: [61, 1, 0], lUA: [-37, -29, 1], lFA: [-53, 0, 0], lHand: [97, 62, 0] })],
      [0.5, deg({ chest: [8, -15, 0], spine: [6, -8, 0], hipY: -0.12, hipZ: 0.12, rUA: [49, 15, -29], rFA: [-93, 0, 0], rHand: [28, -8, 0], lUA: [-42, -39, -16], lFA: [-56, 0, 0], lHand: [68, 65, 0] })],
      [0.6, deg({ chest: [8, -35, 0], spine: [6, -15, 0], hipY: -0.12, hipZ: 0.12, rUA: [41, 13, -26], rFA: [-92, 0, 0], rHand: [35, -6, 0], lUA: [-67, -28, -29], lFA: [-11, 0, 0], lHand: [52, 62, 0] })],
      [0.68, deg({ chest: [6, -48, 0], spine: [5, -20, 0], hipY: -0.1, hipZ: 0.1, rUA: [34, 18, -24], rFA: [-96, 0, 0], rHand: [53, -8, 0], lUA: [-73, -27, -27], lFA: [-2, 0, 0], lHand: [66, 57, 0] })],
      [1, 'base'],
    ] },
  pole2: {
    roll: -213, dur: 0.85, act: [0.4, 0.56], move: 0.8, keys: [
      [0, 'base'],
      [0.3, deg({ chest: [8, 32, 0], spine: [6, 13, 0], hipY: -0.1, rUA: [24, 36, -29], rFA: [-126, 0, 0], rHand: [118, 2, 0], lUA: [-61, -24, -9], lFA: [-2, 0, 0], lHand: [103, 51, 0] })],
      [0.4, deg({ chest: [7, 16, 0], spine: [6, 7, 0], hipY: -0.11, hipZ: 0.08, rUA: [41, 29, -29], rFA: [-123, 0, 0], rHand: [91, -2, 0], lUA: [-47, -30, -6], lFA: [-33, 0, 0], lHand: [110, 57, 0] })],
      [0.48, deg({ chest: [5, 0, 0], spine: [6, 0, 0], hipY: -0.12, hipZ: 0.18, rUA: [60, 14, -24], rFA: [-104, 0, 0], rHand: [40, -7, 0], lUA: [-37, -33, -17], lFA: [-54, 0, 0], lHand: [77, 57, 0] })],
      [0.66, deg({ chest: [-5, -25, 0], spine: [0, -10, 0], hipY: -0.1, hipZ: 0.14, rUA: [59, -7, -27], rFA: [-133, 0, 0], rHand: [38, -18, 0], lUA: [-69, -16, -38], lFA: [-55, 0, 0], lHand: [70, 41, 0] })],
      [1, 'base'],
    ] },
  poleHeavy: {
    roll: -86, dur: 1.4, act: [0.52, 0.64], move: 0.9, keys: [
      [0, 'base'],
      [0.4, deg({ chest: [-14, -10, 0], spine: [-6, -4, 0], hipY: -0.04, rUA: [24, 29, -60], rFA: [-102, 0, 0], rHand: [-33, -34, 0], lUA: [-147, -42, -49], lFA: [-88, 0, 0], lHand: [100, 52, 0] })],
      [0.52, deg({ chest: [10, -4, 0], spine: [6, -2, 0], hipY: -0.12, hipZ: 0.12, rUA: [23, 5, -21], rFA: [-164, 0, 0], rHand: [65, -13, 0], lUA: [-109, 22, -56], lFA: [-27, 0, 0], lHand: [56, 18, 0] })],
      [0.58, deg({ chest: [26, 0, 0], spine: [16, 0, 0], hipY: -0.2, hipZ: 0.24, rUA: [57, -6, -17], rFA: [-130, 0, 0], rHand: [23, -11, 0], lUA: [-75, -19, -41], lFA: [-68, 0, 0], lHand: [72, 36, 0] })],
      [0.76, deg({ chest: [30, 0, 0], spine: [20, 0, 0], hipY: -0.22, hipZ: 0.22, rUA: [48, -15, -11], rFA: [-118, 0, 0], rHand: [35, 0, 0], lUA: [-85, -14, -43], lFA: [-13, 0, 0], lHand: [48, 49, 0] })],
      [1, 'base'],
    ] },
  pike1: {
    roll: -90, dur: 0.8, act: [0.4, 0.56], move: 0.8, keys: [
      [0, 'base'],
      [0.3, deg({ chest: [0, -35, 0], spine: [0, -12, 0], hipY: -0.06, rUA: [67, 14, -59], rFA: [-105, 0, 0], rHand: [34, 2, 0], lUA: [28, 16, -51], lFA: [-95, 0, 0], lHand: [43, 14, 0] })],
      [0.48, deg({ chest: [12, -15, 0], spine: [14, -5, 0], hipY: -0.14, hipZ: 0.24, rUA: [54, 32, -27], rFA: [-159, 0, 0], rHand: [88, -6, 0], lUA: [-41, 17, -48], lFA: [-100, 0, 0], lHand: [99, 14, 0] })],
      [0.66, deg({ chest: [10, -15, 0], spine: [12, -5, 0], hipY: -0.12, hipZ: 0.2, rUA: [54, 28, -24], rFA: [-151, 0, 0], rHand: [82, -3, 0], lUA: [-36, 15, -42], lFA: [-96, 0, 0], lHand: [93, 15, 0] })],
      [1, 'base'],
    ] },
  pike2: {
    roll: -90, dur: 0.85, act: [0.4, 0.56], move: 0.8, keys: [
      [0, 'base'],
      [0.3, deg({ chest: [-4, -28, 0], spine: [0, -10, 0], hipY: -0.05, rUA: [22, 24, -36], rFA: [-102, 0, 0], rHand: [48, 8, 0], lUA: [-10, 24, -32], lFA: [-92, 0, 0], lHand: [66, 12, 0] })],
      [0.48, deg({ chest: [10, -10, 0], spine: [12, -4, 0], hipY: -0.14, hipZ: 0.22, rUA: [-14, 28, -28], rFA: [-126, 0, 0], rHand: [66, -4, 0], lUA: [-44, 18, -32], lFA: [-86, 0, 0], lHand: [86, 12, 0] })],
      [0.66, deg({ chest: [8, -12, 0], spine: [10, -4, 0], hipY: -0.12, hipZ: 0.18, rUA: [-4, 26, -26], rFA: [-118, 0, 0], rHand: [62, -2, 0], lUA: [-38, 16, -28], lFA: [-84, 0, 0], lHand: [80, 12, 0] })],
      [1, 'base'],
    ] },
  pikeHeavy: {
    roll: -90, dur: 1.2, act: [0.5, 0.64], move: 1.6, keys: [
      [0, 'base'],
      [0.42, deg({ chest: [-4, -40, 0], spine: [0, -14, 0], hipY: -0.18, lTh: [-30, 0, 0], lSh: [40, 0, 0], rTh: [20, 0, 0], rUA: [67, -9, -63], rFA: [-120, 0, 0], rHand: [26, 7, 0], lUA: [34, -2, -59], lFA: [-115, 0, 0], lHand: [38, 16, 0] })],
      [0.58, deg({ chest: [14, -15, 0], spine: [24, -5, 0], hipY: -0.22, hipZ: 0.34, lTh: [-45, 0, 0], lSh: [40, 0, 0], rTh: [30, 0, 0], rUA: [46, 38, -22], rFA: [-163, 0, 0], rHand: [90, -5, 0], lUA: [-54, 21, -56], lFA: [-101, 0, 0], lHand: [105, 11, 0] })],
      [0.78, deg({ chest: [10, -15, 0], spine: [18, -5, 0], hipY: -0.15, hipZ: 0.2, rUA: [29, 35, -12], rFA: [-148, 0, 0], rHand: [95, -4, 0], lUA: [-49, 22, -38], lFA: [-83, 0, 0], lHand: [92, 13, 0] })],
      [1, 'base'],
    ] },
  staff1: {
    roll: -90, dur: 0.75, act: [0.4, 0.56], move: 0.5, keys: [
      [0, 'base'],
      [0.3, deg({ chest: [-5, -35, 0], spine: [0, -12, 0], hipY: -0.05, rUA: [17, 54, 10], rFA: [-113, 0, 0], rHand: [-6, -11, 0], lUA: [-88, -3, -65], lFA: [-63, 0, 0], lHand: [98, -3, 0] })],
      [0.5, deg({ chest: [8, -10, 0], spine: [8, -2, 0], hipY: -0.1, hipZ: 0.12, rUA: [59, 28, -26], rFA: [-147, 0, 0], rHand: [88, -3, 0], lUA: [-19, 19, -39], lFA: [-93, 0, 0], lHand: [90, 15, 0] })],
      [0.68, deg({ chest: [10, 25, 0], spine: [8, 10, 0], hipY: -0.1, hipZ: 0.1, rUA: [53, 15, -12], rFA: [-120, 0, 0], rHand: [83, -7, 0], lUA: [-34, 26, -28], lFA: [-2, 0, 0], lHand: [48, 14, 0] })],
      [1, 'base'],
    ] },
  staff2: {
    roll: -90, dur: 0.75, act: [0.4, 0.56], move: 0.45, keys: [
      [0, 'base'],
      [0.3, deg({ chest: [0, 15, 0], spine: [0, 5, 0], hipY: -0.06, rUA: [62, 10, -8], rFA: [-94, 0, 0], rHand: [-1, -6, 0], lUA: [-32, -14, -48], lFA: [-69, 0, 0], lHand: [56, 9, 0] })],
      [0.5, deg({ chest: [8, -25, 0], spine: [8, -10, 0], hipY: -0.12, hipZ: 0.15, rUA: [23, 47, -9], rFA: [-123, 0, 0], rHand: [-65, 5, 0], lUA: [-104, 4, -111], lFA: [-2, 0, 0], lHand: [76, -21, 0] })],
      [0.68, deg({ chest: [5, -35, 0], spine: [5, -12, 0], hipY: -0.1, hipZ: 0.12, rUA: [-44, 50, 38], rFA: [-130, 0, 0], rHand: [-25, 1, 0], lUA: [-84, 8, -101], lFA: [-2, 0, 0], lHand: [104, -20, 0] })],
      [1, 'base'],
    ] },
  staffHeavy: {
    roll: -90, dur: 1.2, act: [0.5, 0.62], move: 0.9, keys: [
      [0, 'base'],
      [0.42, deg({ chest: [-15, -15, 0], spine: [-8, -5, 0], hipY: -0.04, rUA: [-18, 40, 5], rFA: [-131, 0, 0], rHand: [42, 0, 0], lUA: [-114, 14, -51], lFA: [-75, 0, 0], lHand: [95, -2, 0] })],
      [0.57, deg({ chest: [28, 0, 0], spine: [16, 0, 0], hipY: -0.2, hipZ: 0.25, rUA: [69, 30, -17], rFA: [-123, 0, 0], rHand: [28, -9, 0], lUA: [-37, -4, -42], lFA: [-86, 0, 0], lHand: [85, 11, 0] })],
      [0.76, deg({ chest: [30, 0, 0], spine: [20, 0, 0], hipY: -0.22, hipZ: 0.22, rUA: [48, 26, -3], rFA: [-105, 0, 0], rHand: [34, -6, 0], lUA: [-37, 1, -32], lFA: [-60, 0, 0], lHand: [70, 10, 0] })],
      [1, 'base'],
    ] },
  flail1: {
    roll: -90, dur: 1, act: [0.48, 0.62], move: 0.6, keys: [
      [0, 'base'],
      [0.25, deg({ chest: [-10, -35, 0], spine: [-5, -10, 0], hipY: -0.04, rUA: [-100, -27, 1], rFA: [-102, 0, 0], rHand: [100, -12, 0], lUA: [-25, 0, 20], lFA: [-40, 0, 0] })],
      [0.42, deg({ chest: [0, -10, 0], spine: [0, -4, 0], hipY: -0.06, rUA: [-115, 57, -40], rFA: [-39, 0, 0], rHand: [96, 0, 0], lUA: [-25, 0, 20], lFA: [-40, 0, 0] })],
      [0.55, deg({ chest: [15, 30, 0], spine: [12, 10, 0], hipY: -0.12, hipZ: 0.15, rUA: [-22, -31, 42], rFA: [-138, 0, 0], rHand: [159, -5, 0], lUA: [10, 0, 25], lFA: [-20, 0, 0] })],
      [0.72, deg({ chest: [15, 40, 0], spine: [12, 14, 0], hipY: -0.1, hipZ: 0.12, rUA: [-7, -20, 21], rFA: [-83, 0, 0], rHand: [110, -10, 0], lUA: [10, 0, 25], lFA: [-20, 0, 0] })],
      [1, 'base'],
    ] },
  flail2: {
    roll: -90, dur: 0.9, act: [0.42, 0.58], move: 0.5, keys: [
      [0, 'base'],
      [0.3, deg({ chest: [0, 40, 0], spine: [5, 12, 0], hipY: -0.06, rUA: [-30, 59, -18], rFA: [-103, 0, 0], rHand: [92, 11, 0], lUA: [-10, 0, 30], lFA: [-50, 0, 0] })],
      [0.5, deg({ chest: [5, 0, 0], spine: [8, 0, 0], hipY: -0.1, hipZ: 0.12, rUA: [-41, -25, 44], rFA: [-95, 0, 0], rHand: [114, -10, 0], lUA: [-25, 0, 20], lFA: [-40, 0, 0] })],
      [0.68, deg({ chest: [5, -40, 0], spine: [8, -12, 0], hipY: -0.1, hipZ: 0.1, rUA: [-19, -50, 57], rFA: [-80, 0, 0], rHand: [81, -15, 0], lUA: [-25, 0, 20], lFA: [-40, 0, 0] })],
      [1, 'base'],
    ] },
  flailHeavy: {
    roll: -90, dur: 1.5, act: [0.56, 0.68], move: 1, keys: [
      [0, 'base'],
      [0.25, deg({ chest: [-8, -25, 0], spine: [-4, -8, 0], hipY: -0.04, rUA: [-126, -16, -26], rFA: [-78, 0, 0], rHand: [74, -4, 0], lUA: [-25, 0, 20], lFA: [-40, 0, 0] })],
      [0.45, deg({ chest: [-15, -15, 0], spine: [-8, -5, 0], hipY: -0.04, rUA: [-148, 0, -14], rFA: [-24, 0, 0], rHand: [56, -5, 0], lUA: [-40, 0, 30], lFA: [-50, 0, 0] })],
      [0.6, deg({ chest: [26, 0, 0], spine: [16, 0, 0], hipY: -0.18, hipZ: 0.22, rUA: [-34, -12, -16], rFA: [-64, 0, 0], rHand: [96, -4, 0], lUA: [-10, 0, 25], lFA: [-30, 0, 0] })],
      [0.78, deg({ chest: [26, 0, 0], spine: [18, 0, 0], hipY: -0.2, hipZ: 0.2, rUA: [-18, -6, -12], rFA: [-72, 0, 0], rHand: [92, -4, 0], lUA: [-10, 0, 25], lFA: [-30, 0, 0] })],
      [1, 'base'],
    ] },
  // dedicated whirlwind spin clips: low coiled windup -> horizontal full-reach whip spin -> grounded follow-through
  whirlGreat: {
    roll: -92, dur: 0.92, act: [0.24, 0.72], move: 1.25, keys: [
      [0, 'base'],
      [0.2, deg({ chest: [6, -46, -6], spine: [4, -22, 0], hipY: -0.14, hipZ: -0.06, rUA: [-32, -24, 34], rFA: [-76, 0, 0], rHand: [70, -14, 0], lUA: [-28, -54, 18], lFA: [-72, 0, 0], lHand: [48, 8, 0] })],
      [0.36, deg({ chest: [14, 16, 4], spine: [10, 8, 0], hipY: -0.16, hipZ: 0.14, rUA: [-66, 22, -42], rFA: [-24, 0, 0], rHand: [82, -6, 0], lUA: [-52, -36, 18], lFA: [-62, 0, 0], lHand: [56, 6, 0] })],
      [0.56, deg({ chest: [16, 26, 6], spine: [10, 12, 0], hipY: -0.16, hipZ: 0.16, rUA: [-68, 32, -46], rFA: [-20, 0, 0], rHand: [86, -4, 0], lUA: [-48, -32, 22], lFA: [-58, 0, 0], lHand: [58, 8, 0] })],
      [0.74, deg({ chest: [12, 42, 0], spine: [8, 18, 0], hipY: -0.12, hipZ: 0.12, rUA: [-42, 46, -24], rFA: [-56, 0, 0], rHand: [68, 8, 0], lUA: [-32, -18, 24], lFA: [-78, 0, 0], lHand: [46, 12, 0] })],
      [1, 'base'],
    ] },
  whirlFlail: {
    roll: -90, dur: 0.9, act: [0.24, 0.72], move: 1.15, keys: [
      [0, 'base'],
      [0.2, deg({ chest: [4, -44, -6], spine: [4, -18, 0], hipY: -0.12, hipZ: -0.04, rUA: [-42, -38, 42], rFA: [-78, 0, 0], rHand: [84, -12, 0], lUA: [-22, 0, 26], lFA: [-55, 0, 0] })],
      [0.38, deg({ chest: [14, 18, 6], spine: [10, 8, 0], hipY: -0.15, hipZ: 0.14, rUA: [-76, 14, -66], rFA: [-16, 0, 0], rHand: [84, 0, 0], lUA: [-18, -16, 48], lFA: [-50, 0, 0] })],
      [0.58, deg({ chest: [14, 26, 6], spine: [10, 12, 0], hipY: -0.15, hipZ: 0.16, rUA: [-78, 20, -68], rFA: [-14, 0, 0], rHand: [86, 0, 0], lUA: [-14, -18, 52], lFA: [-45, 0, 0] })],
      [0.76, deg({ chest: [10, 42, 0], spine: [8, 16, 0], hipY: -0.1, hipZ: 0.1, rUA: [-38, 38, -24], rFA: [-62, 0, 0], rHand: [88, 10, 0], lUA: [-20, 0, 24], lFA: [-45, 0, 0] })],
      [1, 'base'],
    ] },
  whirlStaff: {
    roll: -90, dur: 0.86, act: [0.24, 0.72], move: 1.15, keys: [
      [0, 'base'],
      [0.2, deg({ chest: [4, -42, 0], spine: [4, -18, 0], hipY: -0.12, hipZ: -0.05, rUA: [14, 48, 8], rFA: [-102, 0, 0], rHand: [12, -10, 0], lUA: [-74, -8, -56], lFA: [-64, 0, 0], lHand: [88, 0, 0] })],
      [0.38, deg({ chest: [14, 14, 4], spine: [10, 6, 0], hipY: -0.15, hipZ: 0.14, rUA: [-34, 34, -32], rFA: [-58, 0, 0], rHand: [72, -6, 0], lUA: [-44, 12, -40], lFA: [-66, 0, 0], lHand: [82, 12, 0] })],
      [0.58, deg({ chest: [14, 24, 4], spine: [10, 10, 0], hipY: -0.15, hipZ: 0.16, rUA: [-32, 38, -34], rFA: [-54, 0, 0], rHand: [74, -4, 0], lUA: [-42, 16, -38], lFA: [-62, 0, 0], lHand: [84, 12, 0] })],
      [0.76, deg({ chest: [10, 38, 0], spine: [8, 14, 0], hipY: -0.1, hipZ: 0.1, rUA: [32, 22, -16], rFA: [-96, 0, 0], rHand: [68, -6, 0], lUA: [-32, 20, -28], lFA: [-44, 0, 0], lHand: [62, 14, 0] })],
      [1, 'base'],
    ] },
  // -------- The Lord Marshal: Artorias-inspired slow, weighty, heavily telegraphed greatsword moveset --------
  mSweep1: {
    roll: -66, dur: 1.55, act: [0.47, 0.56], move: 1.15, lockT: 0.24, keys: [
      [0, 'base'],
      [0.32, deg({ chest: [-8, -54, -4], spine: [-4, -20, 0], hipY: -0.10, hipZ: -0.06, rUA: [-54, -18, 42], rFA: [-98, 0, 0], rHand: [36, -12, 0], lUA: [-36, -52, 22], lFA: [-86, 0, 0], lHand: [28, -4, 0] })],
      [0.42, deg({ chest: [-10, -60, -6], spine: [-6, -24, 0], hipY: -0.12, hipZ: -0.08, rUA: [-58, -24, 46], rFA: [-92, 0, 0], rHand: [40, -14, 0], lUA: [-38, -56, 24], lFA: [-82, 0, 0], lHand: [30, -4, 0] })],
      [0.53, deg({ chest: [14, 42, 4], spine: [12, 16, 0], hipY: -0.16, hipZ: 0.22, rUA: [-44, 24, -16], rFA: [-78, 0, 0], rHand: [128, -6, 0], lUA: [-18, -32, -48], lFA: [-92, 0, 0], lHand: [56, 12, 0] })],
      [0.74, deg({ chest: [16, 52, 4], spine: [12, 20, 0], hipY: -0.14, hipZ: 0.18, rUA: [-26, 18, 8], rFA: [-72, 0, 0], rHand: [112, -8, 0], lUA: [-6, -16, -34], lFA: [-96, 0, 0], lHand: [76, 14, 0] })],
      [1, 'base'],
    ] },
  mSweep2: {
    roll: -104, dur: 1.48, act: [0.45, 0.55], move: 1.05, lockT: 0.22, keys: [
      [0, 'base'],
      [0.30, deg({ chest: [4, 52, 4], spine: [6, 20, 0], hipY: -0.10, hipZ: -0.04, rUA: [-56, 52, -18], rFA: [-88, 0, 0], rHand: [44, 10, 0], lUA: [-46, -18, 22], lFA: [-78, 0, 0], lHand: [36, 12, 0] })],
      [0.40, deg({ chest: [6, 58, 6], spine: [6, 22, 0], hipY: -0.12, hipZ: -0.06, rUA: [-60, 58, -20], rFA: [-84, 0, 0], rHand: [48, 12, 0], lUA: [-48, -14, 24], lFA: [-74, 0, 0], lHand: [38, 12, 0] })],
      [0.52, deg({ chest: [10, -24, -4], spine: [10, -10, 0], hipY: -0.15, hipZ: 0.20, rUA: [-56, -8, -28], rFA: [-58, 0, 0], rHand: [62, -10, 0], lUA: [-34, -38, 6], lFA: [-84, 0, 0], lHand: [60, 6, 0] })],
      [0.74, deg({ chest: [4, -46, -4], spine: [6, -18, 0], hipY: -0.12, hipZ: 0.14, rUA: [-48, -26, -30], rFA: [-68, 0, 0], rHand: [52, -12, 0], lUA: [-38, -46, 2], lFA: [-88, 0, 0], lHand: [62, 4, 0] })],
      [1, 'base'],
    ] },
  mOverhead: {
    roll: -116, dur: 1.95, act: [0.54, 0.61], move: 1.35, lockT: 0.30, slam: true, slamR: 2.05, keys: [
      [0, 'base'],
      [0.30, deg({ chest: [-12, -10, 0], spine: [-6, 0, 0], hipY: -0.02, rUA: [-102, 12, -16], rFA: [-44, 0, 0], rHand: [18, 0, 0], lUA: [-104, -20, 14], lFA: [-34, 0, 0], lHand: [-10, -2, 0] })],
      [0.48, deg({ chest: [-16, -12, 0], spine: [-8, 0, 0], hipY: 0.0, rUA: [-110, 10, -14], rFA: [-36, 0, 0], rHand: [26, 0, 0], lUA: [-112, -18, 14], lFA: [-28, 0, 0], lHand: [-6, -2, 0] })],
      [0.58, deg({ chest: [32, 0, 0], spine: [20, 0, 0], hipY: -0.26, hipZ: 0.28, rUA: [-42, 10, -16], rFA: [-62, 0, 0], rHand: [74, -6, 0], lUA: [-38, -24, 12], lFA: [-74, 0, 0], lHand: [58, 8, 0] })],
      [0.82, deg({ chest: [34, 0, 0], spine: [22, 0, 0], hipY: -0.28, hipZ: 0.26, rUA: [-34, 8, -14], rFA: [-58, 0, 0], rHand: [76, -8, 0], lUA: [-28, -26, 10], lFA: [-70, 0, 0], lHand: [62, 10, 0] })],
      [1, 'base'],
    ] },
  mThrust: {
    roll: -84, dur: 1.78, act: [0.46, 0.55], move: 5.4, lockT: 0.28, lunge: [0.38, 0.58], keys: [
      [0, 'base'],
      [0.26, deg({ chest: [4, -44, 0], spine: [10, -18, 0], hipY: -0.26, hipZ: -0.10, lTh: [-44, 0, 0], lSh: [66, 0, 0], rTh: [18, 0, 0], rSh: [38, 0, 0], rUA: [24, 18, -24], rFA: [-88, 0, 0], rHand: [78, -6, 0], lUA: [-18, -32, 14], lFA: [-86, 0, 0], lHand: [54, 10, 0] })],
      [0.40, deg({ chest: [8, -48, 0], spine: [14, -20, 0], hipY: -0.30, hipZ: -0.12, lTh: [-48, 0, 0], lSh: [72, 0, 0], rTh: [20, 0, 0], rSh: [42, 0, 0], rUA: [28, 20, -26], rFA: [-92, 0, 0], rHand: [82, -6, 0], lUA: [-16, -34, 16], lFA: [-88, 0, 0], lHand: [56, 10, 0] })],
      [0.52, deg({ chest: [18, 22, 0], spine: [24, 8, 0], hipY: -0.24, hipZ: 0.36, lTh: [-52, 0, 0], lSh: [46, 0, 0], rTh: [36, 0, 0], rSh: [18, 0, 0], rUA: [-72, 6, -12], rFA: [-14, 0, 0], rHand: [42, -4, 0], lUA: [-54, -24, 10], lFA: [-44, 0, 0], lHand: [56, 8, 0] })],
      [0.78, deg({ chest: [16, 18, 0], spine: [20, 8, 0], hipY: -0.22, hipZ: 0.28, lTh: [-46, 0, 0], lSh: [48, 0, 0], rTh: [28, 0, 0], rSh: [24, 0, 0], rUA: [-64, 4, -14], rFA: [-24, 0, 0], rHand: [46, -4, 0], lUA: [-48, -26, 12], lFA: [-56, 0, 0], lHand: [58, 8, 0] })],
      [1, 'base'],
    ] },
  mKnife: {
    roll: -24, dur: 1.52, act: [0.58, 0.65], move: 0.2, lockT: 0.44, shot: 'knife', keys: [
      [0, 'base'],
      // Reach left hand down across hip to draw a steel throwing dagger while lowering greatsword to right side
      [0.22, deg({ chest: [-4, -32, -4], spine: [-2, -14, 0], hipY: -0.06, hipZ: -0.04, rUA: [14, 14, -22], rFA: [-38, 0, 0], rHand: [26, 0, 0], lUA: [16, 26, -12], lFA: [-92, 0, 0], lHand: [10, 14, 0] })],
      // High, unmistakable over-the-shoulder cock-back telegraph (held ~0.38s with steel glint & audio cue before release!)
      [0.38, deg({ chest: [-12, -48, -6], spine: [-6, -20, 0], hipY: -0.08, hipZ: -0.08, rUA: [22, 18, -28], rFA: [-32, 0, 0], rHand: [20, 0, 0], lUA: [-132, -26, 28], lFA: [-86, 0, 0], lHand: [-18, -12, 0] })],
      [0.50, deg({ chest: [-14, -54, -8], spine: [-8, -22, 0], hipY: -0.10, hipZ: -0.10, rUA: [24, 20, -30], rFA: [-30, 0, 0], rHand: [20, 0, 0], lUA: [-138, -32, 32], lFA: [-92, 0, 0], lHand: [-22, -14, 0] })],
      // Crisp forward whip release
      [0.62, deg({ chest: [16, 36, 6], spine: [10, 16, 0], hipY: -0.12, hipZ: 0.14, rUA: [26, 12, -26], rFA: [-42, 0, 0], rHand: [24, 0, 0], lUA: [-52, 22, -12], lFA: [-12, 0, 0], lHand: [24, 8, 0] })],
      [0.78, deg({ chest: [12, 28, 4], spine: [8, 12, 0], hipY: -0.08, hipZ: 0.10, rUA: [20, 8, -20], rFA: [-48, 0, 0], rHand: [24, 0, 0], lUA: [-34, 16, -8], lFA: [-24, 0, 0], lHand: [18, 6, 0] })],
      [1, 'base'],
    ] },
  mLeap: {
    roll: -112, dur: 2.15, act: [0.58, 0.65], move: 7.4, lockT: 0.24, jump: [0.24, 0.60, 3.25], slam: true, slamR: 2.8, keys: [
      [0, 'base'],
      [0.24, deg({ chest: [18, -10, 0], spine: [20, 0, 0], hipY: -0.34, hipZ: -0.08, lTh: [-62, 0, 0], lSh: [94, 0, 0], rTh: [-44, 0, 0], rSh: [86, 0, 0], rUA: [-110, 14, -22], rFA: [-76, 0, 0], rHand: [20, 0, 0], lUA: [-114, -22, 16], lFA: [-56, 0, 0], lHand: [-10, 0, 0] })],
      [0.42, deg({ chest: [-20, 0, 0], spine: [-8, 0, 0], hipY: 0.0, hipZ: 0.0, lTh: [-42, 0, 0], lSh: [64, 0, 0], rTh: [18, 0, 0], rSh: [42, 0, 0], rUA: [-164, 8, -10], rFA: [-34, 0, 0], rHand: [26, 0, 0], lUA: [-162, -14, 10], lFA: [-30, 0, 0], lHand: [4, 0, 0] })],
      [0.60, deg({ chest: [36, 0, 0], spine: [24, 0, 0], hipY: -0.32, hipZ: 0.28, lTh: [-58, 0, 0], lSh: [88, 0, 0], rTh: [-28, 0, 0], rSh: [78, 0, 0], rUA: [-38, 10, -16], rFA: [-54, 0, 0], rHand: [78, -6, 0], lUA: [-34, -24, 12], lFA: [-66, 0, 0], lHand: [62, 8, 0] })],
      [0.84, deg({ chest: [34, 0, 0], spine: [22, 0, 0], hipY: -0.30, hipZ: 0.24, lTh: [-54, 0, 0], lSh: [82, 0, 0], rTh: [-24, 0, 0], rSh: [72, 0, 0], rUA: [-34, 8, -14], rFA: [-60, 0, 0], rHand: [76, -6, 0], lUA: [-30, -24, 10], lFA: [-70, 0, 0], lHand: [62, 8, 0] })],
      [1, 'base'],
    ] },
  mSpin: {
    roll: -92, dur: 1.68, act: [0.46, 0.56], move: 1.45, lockT: 0.26, spin: [0.40, 0.64], keys: [
      [0, 'base'],
      [0.34, deg({ chest: [10, -52, -8], spine: [8, -24, 0], hipY: -0.22, hipZ: -0.08, rUA: [-34, -26, 38], rFA: [-78, 0, 0], rHand: [68, -14, 0], lUA: [-28, -56, 20], lFA: [-72, 0, 0], lHand: [46, 8, 0] })],
      [0.42, deg({ chest: [12, -56, -8], spine: [10, -26, 0], hipY: -0.24, hipZ: -0.08, rUA: [-36, -28, 40], rFA: [-74, 0, 0], rHand: [72, -14, 0], lUA: [-30, -58, 22], lFA: [-70, 0, 0], lHand: [48, 8, 0] })],
      [0.52, deg({ chest: [16, 24, 6], spine: [10, 12, 0], hipY: -0.18, hipZ: 0.18, rUA: [-68, 30, -44], rFA: [-18, 0, 0], rHand: [86, -4, 0], lUA: [-48, -32, 22], lFA: [-56, 0, 0], lHand: [58, 8, 0] })],
      [0.74, deg({ chest: [12, 42, 0], spine: [8, 18, 0], hipY: -0.14, hipZ: 0.14, rUA: [-42, 46, -24], rFA: [-56, 0, 0], rHand: [68, 8, 0], lUA: [-32, -18, 24], lFA: [-78, 0, 0], lHand: [46, 12, 0] })],
      [1, 'base'],
    ] },
  mWave: {
    roll: -74, dur: 1.75, act: [0.52, 0.57], move: 0.75, lockT: 0.34, shot: 'wave', keys: [
      [0, 'base'],
      [0.36, deg({ chest: [-10, -52, -4], spine: [-6, -20, 0], hipY: -0.10, hipZ: -0.06, rUA: [-56, -18, 42], rFA: [-92, 0, 0], rHand: [36, -12, 0], lUA: [-38, -52, 22], lFA: [-82, 0, 0], lHand: [30, -4, 0] })],
      [0.46, deg({ chest: [-12, -56, -6], spine: [-6, -22, 0], hipY: -0.12, hipZ: -0.08, rUA: [-60, -22, 46], rFA: [-88, 0, 0], rHand: [40, -14, 0], lUA: [-40, -54, 24], lFA: [-78, 0, 0], lHand: [32, -4, 0] })],
      [0.56, deg({ chest: [14, 42, 4], spine: [12, 16, 0], hipY: -0.16, hipZ: 0.22, rUA: [-44, 24, -16], rFA: [-74, 0, 0], rHand: [128, -6, 0], lUA: [-18, -32, -48], lFA: [-88, 0, 0], lHand: [56, 12, 0] })],
      [0.78, deg({ chest: [14, 48, 4], spine: [10, 18, 0], hipY: -0.14, hipZ: 0.16, rUA: [-28, 20, 6], rFA: [-70, 0, 0], rHand: [112, -8, 0], lUA: [-8, -18, -34], lFA: [-94, 0, 0], lHand: [74, 14, 0] })],
      [1, 'base'],
    ] },
};
// hips that drop or push forward get planted feet (left foot leading), as rig.js does for its own clips
const FEET = ['lTh', 'rTh', 'lSh', 'rSh'];
for (const [name, clip] of Object.entries(NEW)) {
  for (const [, key] of clip.keys) {
    if (key === 'base' || !(key.m[HY] || key.m[HZ]) || FEET.some((b) => key.m[BI[b] * 3])) continue;
    const tmp = new Float32Array(PL); tmp[HY] = key.m[HY] ? key.v[HY] : 0; tmp[HZ] = key.m[HZ] ? key.v[HZ] : 0;
    legIK(tmp, 'l', 0.24); legIK(tmp, 'r', -0.2);
    for (const b of FEET) { const i = BI[b] * 3; key.v[i] = tmp[i]; key.m[i] = 1; }
  }
  CLIPS[name] = clip;
}
// light, light, heavy for each style (rig.js CLIPS names)
export const STYLE_CLIPS = { great: ['great1', 'great2', 'greatHeavy'], greataxe: ['axe1', 'axe2', 'axeHeavy'], greatclub: ['club1', 'club2', 'clubHeavy'], pole: ['pole1', 'pole2', 'poleHeavy'], pike: ['pike1', 'pike2', 'pikeHeavy'], staff: ['staff1', 'staff2', 'staffHeavy'], flail: ['flail1', 'flail2', 'flailHeavy'] };
// a foe's generic attack (slash1, slash2, heavy, thrust, heavyThrust) in its weapon's moveset
export function styleClip(style, name) {
  const s = STYLE_CLIPS[style]; if (!s) return name;
  return name === 'heavy' || name === 'heavyThrust' ? s[2] : name === 'slash2' ? s[1] : name === 'slash1' || name === 'thrust' ? s[0] : name;
}
// guards: how each kind of two-hander is held at rest (layered over walking like rig.js READY)
export const READY2 = {
  great: deg({ rUA: [-24, 14, 12], rFA: [-82, 0, 0], rHand: [50, -18, 0], lUA: [-20, -24, 10], lFA: [-74, 0, 0], lHand: [10, 20, 0] }),
  greataxe: deg({ rUA: [-30, 10, 18], rFA: [-88, 0, 0], rHand: [44, -14, 0], lUA: [-24, -28, 12], lFA: [-76, 0, 0], lHand: [14, 18, 0] }),
  greatclub: deg({ rUA: [-44, 6, 22], rFA: [-102, 0, 0], rHand: [26, -10, 0], lUA: [-32, -32, 14], lFA: [-82, 0, 0], lHand: [16, 14, 0] }),
  pole: deg({ rUA: [29, 23, -23], rFA: [-70, 0, 0], rHand: [5, -12, 0], lUA: [-47, -43, -12], lFA: [-62, 0, 0], lHand: [53, 60, 0] }),
  pike: deg({ chest: [0, -25, 0], spine: [0, -10, 0], rUA: [41, 35, -32], rFA: [-113, 0, 0], rHand: [74, 2, 0], lUA: [-12, 34, -28], lFA: [-73, 0, 0], lHand: [68, 13, 0] }),
  staff: deg({ chest: [0, -15, 0], spine: [0, -5, 0], rUA: [31, 39, -28], rFA: [-103, 0, 0], rHand: [58, 0, 0], lUA: [-21, 26, -23], lFA: [-83, 0, 0], lHand: [70, 15, 0] }),
};
// a bow carried at rest: held low at the side, the arm hanging easy, the upper limb slanting forward and up
export const BOW_REST = deg({ lUA: [-6, 0, 8], lFA: [-26, 0, 0], lHand: [-30, 0, 0] });
// ---------------- end movesets ----------------

// ---------------- weapons in the hand ----------------
// the mesh for a held weapon: the flail's head hangs from a pivot of its own
export function heldMesh(t) {
  if (t !== 'flail' && t !== 'greatflail' && t !== 'gloomflail') return new THREE.Mesh(itemGeo(t), MATS.white);
  const g = new THREE.Group(), pv = new THREE.Group(); pv.position.z = (t === 'greatflail' || t === 'gloomflail') ? 0.52 : 0.47;
  pv.add(new THREE.Mesh(itemGeo(t + '_chain'), MATS.white)); g.add(new THREE.Mesh(itemGeo(t + '_haft'), MATS.white), pv); g.userData.pivot = pv;
  return g;
}
// seat it in the right hand's fist (the rig's, or a standard hand's), which closes d.hold metres up it from its origin
const GRIP_R = gripPoint('r');
export function seatHeld(m, t, rig = null) { m.position.copy(rig ? rig.grip.r : GRIP_R); m.position.z -= ITEMS[t]?.hold || 0; m.rotation.z = REST_ROLL; return m; }
// a shield rides the left hand, its boards out past the back of the hand along the forearm (a buckler's over the fist),
// the fist closed on a grip bar across its back. Returns the group to attach to 'lHand': [centre (hand frame), half thickness]
const SHIELD_AT = { buckler: [[0.068, -0.085, 0], 0.015], roundshield: [[0.09, 0.11, 0.02], 0.0175], heater: [[0.09, 0.11, 0.02], 0.02], dragonshield: [[0.09, 0.11, 0.02], 0.02], chitinshield: [[0.09, 0.11, 0.02], 0.02], veinshield: [[0.092, 0.115, 0.02], 0.024] };
export function seatShield(rig, m, t) {
  const [c, half] = SHIELD_AT[t] || SHIELD_AT.roundshield, g = new THREE.Group(), gp = rig.grip.l;
  m.position.set(c[0], c[1], c[2]); m.rotation.set(0, Math.PI / 2, 0); g.add(m);
  g.add(new THREE.Mesh(shieldGripGeo(gp.x, gp.y, c[0] - half), MATS.white));
  return g;
}

// after a rig is posed and placed: the left hand onto a two-hander's haft, the flail's head swinging.
// k fades the grip in and out (0 = leave the left arm as posed)
const vP = new THREE.Vector3(), vA = new THREE.Vector3(), vL = new THREE.Vector3();
export function heldTick(rig, t, dt, k = 1) {
  const w = rig.held.main, d = ITEMS[t]; if (!w || !d) return;
  // the left hand closes as it takes the haft, and opens as it lets go
  if (d.two && rig.grips.off !== 'l') rig.setFist('l', k);
  const pv = w.userData.pivot; if (!(d.two && k > 0.01) && !pv) return;
  rig.root.updateMatrixWorld(true);
  if (d.two && k > 0.01) {
    vL.set(0, 0, d.grip || 0).applyMatrix4(w.matrixWorld); vA.set(0, 0, 1).transformDirection(w.matrixWorld);
    // keep the elbow where the pose bent it, nudged out and down so a straight arm still has a side to bend to
    rig.B.lFA.getWorldPosition(vP); vT.set(0.3, -0.5, -0.2).applyQuaternion(rig.B.chest.getWorldQuaternion(qP)); vP.addScaledVector(vT, 0.1);
    armIK(rig.B, 'l', vL, vA, vP, k, rig.grip.l);
  }
  if (pv) swingHead(w, pv, dt, rig.root.scale.x);
}
// the flail's chain: carrier-damped pendulum (hangs naturally under gravity while running, whips wide on swings,
// never clips back into the haft, and uses singularity-free quaternion alignment instead of lookAt)
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const vB = new THREE.Vector3(), vV = new THREE.Vector3(), vDir = new THREE.Vector3(), mInv = new THREE.Matrix4();
function swingHead(w, pv, dt, sc) {
  const L = 0.32 * sc, h = Math.min(dt || 0.016, 0.04);
  const s = w.userData.sw || (w.userData.sw = { p: new THREE.Vector3(), v: new THREE.Vector3(), prevB: new THREE.Vector3(), on: false });
  pv.getWorldPosition(vB);
  if (!s.on || s.p.distanceToSquared(vB) > 4) {
    s.p.copy(vB); s.p.y -= L; s.v.set(0, 0, 0); s.prevB.copy(vB); s.on = true;
  }
  vV.copy(vB).sub(s.prevB).divideScalar(Math.max(h, 1e-4));
  s.prevB.copy(vB);
  // damp velocity relative to the moving haft pivot so steady sprinting hangs downward naturally instead of streaming flat back
  const dampK = Math.exp(-5.5 * h);
  s.v.sub(vV).multiplyScalar(dampK).add(vV);
  s.v.x -= vV.x * 0.22 * h; s.v.z -= vV.z * 0.22 * h;
  s.v.y -= 13.5 * h;
  s.p.addScaledVector(s.v, h);
  vDir.copy(s.p).sub(vB);
  const len = vDir.length() || 1e-4;
  vDir.divideScalar(len);
  // keep the chain clear of the wooden haft (-Z in weapon local space)
  mInv.copy(w.matrixWorld).invert();
  const lDir = vV.copy(vDir).transformDirection(mInv);
  if (lDir.z < -0.45) {
    lDir.z = -0.45;
    if (lDir.x * lDir.x + lDir.y * lDir.y < 0.04) lDir.y -= 0.4;
    lDir.normalize();
    vDir.copy(lDir).transformDirection(w.matrixWorld).normalize();
  }
  s.p.copy(vB).addScaledVector(vDir, L);
  const rad = s.v.dot(vDir);
  if (rad > 0) s.v.addScaledVector(vDir, -rad);
  const sp2 = s.v.lengthSq();
  if (sp2 > 225) s.v.multiplyScalar(15 / Math.sqrt(sp2));
  lDir.copy(vDir).transformDirection(mInv).normalize();
  pv.quaternion.setFromUnitVectors(AXIS_Z, lDir);
}
