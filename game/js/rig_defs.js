// Shared leaf definitions for character rigs, clothing, hair, beards, and capes.
// Zero imports so rig.js, outfit.js, hair.js, beard.js, cape.js, and player.js can import cleanly without cycles.

export const BONES = [
  ['root', -1, [0, 0, 0]], ['hips', 0, [0, 0.95, 0]], ['spine', 1, [0, 0.1, 0]], ['chest', 2, [0, 0.25, 0]], ['head', 3, [0, 0.3, 0]],
  ['lUA', 3, [0.21, 0.22, 0]], ['lFA', 5, [0, -0.29, 0]], ['lHand', 6, [0, -0.26, 0]],
  ['rUA', 3, [-0.21, 0.22, 0]], ['rFA', 8, [0, -0.29, 0]], ['rHand', 9, [0, -0.26, 0]],
  ['lTh', 1, [0.1, -0.04, 0]], ['lSh', 11, [0, -0.43, 0]], ['rTh', 1, [-0.1, -0.04, 0]], ['rSh', 13, [0, -0.43, 0]],
  ['lFoot', 12, [0, -0.395, 0]], ['rFoot', 14, [0, -0.395, 0]],   // ankles (added after the rest: older bone lists stop at the shins)
];
export const BI = {};
BONES.forEach((b, i) => (BI[b[0]] = i));
export const NB = BONES.length;

// Cape cloth grid dimensions (NR rows by NC columns, row 0 on the shoulders) and half-thickness in metres
export const CAPE = { NC: 5, NR: 8 };
export const CAPE_T = 0.007;

// Painted body & clothing tint region indices (matching gfx.js uTint[23])
export const REG = {
  skin: 0, hair: 1, body: 2, arms: 3, fore: 4, legs: 5, legs2: 6, feet: 7,
  leather: 8, metal: 9, brass: 10, lips: 11, stubble: 12, brow: 13, iris: 14, eyewhite: 15,
  hood: 16, cuff: 17, trim: 18, rope: 19, cloak: 20, cloak2: 21, cloak3: 22,
};

// Procedural surface detail indices for clothing pieces (matching gfx.js detailF)
export const DET = { cloth: 1, quilt: 2, mail: 3, leather: 4, plate: 5, brass: 6, rope: 7, rivets: 8 };

// Natural Realistic male body proportions (Style A) + Compact Grounded vertical torso (Option D: -5.5 cm torso, 1.816 m stature)
export const MALE_SHAPE = {
  sh: 0.194, shDrop: -0.022, trapLift: 0.018, neckW: 1.07,
  chestW: 1.24, ribW: 1.15, waistW: 1.04, hipW: 1.00,
  chestD: 1.09, waistD: 1.00, hipD: 1.00, pecFwd: 0.012, backPush: 0.008,
  deltX: 0.96, deltZ: 0.90, armX: 1.06, armZ: 1.08, foreScale: 1.04,
  thx: 0.100, thighScale: 1.08, calfScale: 1.08,
};

// Cloth head gear sculpted around the head (coif, hood, leather cap, straw hat, beret, wimple): [meshName, detailId]
export const HAT_PART = {
  coif: ['coif', 1], hood: ['hood', 1], leathercap: ['cap', 4],
  straw: ['straw', 7], beret: ['beret', 1], wimple: ['wimple', 1],
};

// Cloaks worn over clothes and under any bag (eq.cloak): hem height, hem flare, collar style, clasp, optional detail/trim, hat/hair clearance
export const CLOAKS = {
  woolcloak:   { hem: 0.42, flare: 0.14, collar: 'band', clasp: 'iron',  hatPad: 0.010, hairPad: 0.015 },
  wrapcloak:   { hem: 0.34, flare: 0.24, wMul: 1.16, collar: 'wrap', clasp: 'iron', wrap: true, hatPad: 0.010, hairPad: 0.015 },
  oilcloak:    { hem: 0.40, flare: 0.08, collar: 'band', clasp: 'iron',  det: DET.leather, hatPad: 0.010, hairPad: 0.015 },
  hoodedcloak: { hem: 0.25, flare: 0.20, collar: 'cowl', clasp: 'iron',  hatPad: 0.010, hairPad: 0.022 },
  furcloak:    { hem: 0.33, flare: 0.16, collar: 'fur',  clasp: 'brass', hatPad: 0.014, hairPad: 0.022 },
  noblecloak:  { hem: 0.20, flare: 0.22, collar: 'trim', clasp: 'brass', trim: true, hatPad: 0.010, hairPad: 0.015 },
  silkcloak:   { hem: 0.22, flare: 0.24, collar: 'trim', clasp: 'iron',  trim: true, hatPad: 0.010, hairPad: 0.015 },
};

// Canonical torso garment / armor dimensions & traits shared by rig.js, outfit.js, hair.js, and player.js:
// - pad:        cloth hat / hood neck-and-shoulder standoff (metres)
// - hairPad:    hair-over-garment clearance (metres)
// - shirtT:     garment shell standoff for cloakMantle & hoodCapelet (metres)
// - cloakTorso: extra cloak radial clearance over upper torso (metres)
// - cloakNeck:  extra cloak radial clearance around collar band (metres)
// - skirt:      [hem, flare, offset] for cloak skirt clearance, or null
// - pauldron:   0 = none, 1 = medium (brigandine / lightplate / chitinplate), 2 = heavy (heavyplate / deepplate)
// - collar:     true if the torso garment builds a raised neck collar
// - longSleeve: true if the torso garment covers forearms (player.js forearm tint)
export const ARMOR_SPEC = {
  shirt:       { pad: 0.007, hairPad: 0.009, shirtT: 0.004, cloakTorso: 0,     cloakNeck: 0,     skirt: null,                  pauldron: 0, collar: false, longSleeve: false },
  dress:       { pad: 0.009, hairPad: 0.011, shirtT: 0.004, cloakTorso: 0,     cloakNeck: 0,     skirt: null,                  pauldron: 0, collar: false, longSleeve: false },
  ragtunic:    { pad: 0.008, hairPad: 0.010, shirtT: 0.004, cloakTorso: 0,     cloakNeck: 0,     skirt: [0.78, 0.020, 0.012],  pauldron: 0, collar: false, longSleeve: false },
  tunic:       { pad: 0.010, hairPad: 0.012, shirtT: 0.004, cloakTorso: 0,     cloakNeck: 0,     skirt: [0.72, 0.030, 0.012],  pauldron: 0, collar: false, longSleeve: false },
  robe:        { pad: 0.011, hairPad: 0.014, shirtT: 0.005, cloakTorso: 0.004, cloakNeck: 0.004, skirt: [0.14, 0.115, 0.020],  pauldron: 0, collar: true,  longSleeve: true  },
  jerkin:      { pad: 0.011, hairPad: 0.014, shirtT: 0.010, cloakTorso: 0.010, cloakNeck: 0.004, skirt: [0.82, 0.030, 0.013],  pauldron: 0, collar: true,  longSleeve: false },
  chainshirt:  { pad: 0.012, hairPad: 0.015, shirtT: 0.010, cloakTorso: 0.011, cloakNeck: 0.005, skirt: [0.74, 0.030, 0.013],  pauldron: 0, collar: true,  longSleeve: true  },
  mail:        { pad: 0.013, hairPad: 0.016, shirtT: 0.011, cloakTorso: 0.012, cloakNeck: 0.005, skirt: [0.62, 0.030, 0.014],  pauldron: 0, collar: true,  longSleeve: true  },
  gambeson:    { pad: 0.017, hairPad: 0.019, shirtT: 0.015, cloakTorso: 0.016, cloakNeck: 0.006, skirt: [0.60, 0.030, 0.017],  pauldron: 0, collar: true,  longSleeve: true  },
  brigandine:  { pad: 0.020, hairPad: 0.022, shirtT: 0.018, cloakTorso: 0.018, cloakNeck: 0.004, skirt: [0.66, 0.030, 0.018],  pauldron: 1, collar: false, longSleeve: true  },
  lightplate:  { pad: 0.021, hairPad: 0.024, shirtT: 0.018, cloakTorso: 0.018, cloakNeck: 0.005, skirt: [0.72, 0.030, 0.018],  pauldron: 1, collar: true,  longSleeve: true  },
  chitinplate: { pad: 0.022, hairPad: 0.025, shirtT: 0.018, cloakTorso: 0.019, cloakNeck: 0.006, skirt: [0.68, 0.032, 0.018],  pauldron: 1, collar: true,  longSleeve: true  },
  heavyplate:  { pad: 0.026, hairPad: 0.030, shirtT: 0.022, cloakTorso: 0.023, cloakNeck: 0.007, skirt: [0.64, 0.035, 0.022],  pauldron: 2, collar: true,  longSleeve: true  },
  deepplate:   { pad: 0.027, hairPad: 0.031, shirtT: 0.023, cloakTorso: 0.024, cloakNeck: 0.008, skirt: [0.62, 0.036, 0.023],  pauldron: 2, collar: true,  longSleeve: true  },
};

const NO_ARMOR = Object.freeze({
  pad: 0, hairPad: 0, shirtT: 0.004, cloakTorso: 0, cloakNeck: 0,
  skirt: null, pauldron: 0, collar: false, longSleeve: false,
});

export const armorSpec = (t) => (t && ARMOR_SPEC[t]) || NO_ARMOR;
