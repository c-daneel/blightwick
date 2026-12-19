import { THREE, G, rng } from './core.js';
import { Builder, MATS, U, renderer } from './gfx.js';

const S = (o) => o;
// cat: weapon | shield | torch | head | body | legs | feet | cloak | back | ring | neck | food | drink | med | tool | map | key
export const ITEMS = {
  dagger: S({ name: 'Rusty Dagger', w: 1, h: 2, wt: 0.4, cat: 'weapon', dmg: 13, reach: 1.45, arc: 100, spd: 1.35, stam: 9, poise: 6, style: 'thrust', bs: 2.6, desc: 'Short and quick. Made for backstabs.' }),
  knife: S({ name: 'Hunting Knife', w: 1, h: 2, wt: 0.3, cat: 'weapon', dmg: 15, reach: 1.4, arc: 100, spd: 1.4, stam: 9, poise: 6, style: 'thrust', bs: 2.4, desc: 'A skinning blade. Better than bare hands.' }),
  club: S({ name: 'Cudgel', w: 1, h: 3, wt: 1.2, cat: 'weapon', dmg: 17, reach: 1.75, arc: 130, spd: 1.05, stam: 14, poise: 16, style: 'slash', desc: 'A knotted length of ash.' }),
  hatchet: S({ name: 'Hatchet', w: 1, h: 2, wt: 1.0, cat: 'weapon', dmg: 22, reach: 1.7, arc: 120, spd: 1.1, stam: 14, poise: 12, style: 'slash', desc: 'Splits kindling and skulls alike.' }),
  smithhammer: S({ name: "Blacksmith's Hammer", w: 1, h: 2, wt: 1.0, cat: 'weapon', dmg: 22, reach: 1.7, arc: 120, spd: 1.1, stam: 14, poise: 12, style: 'blunt', hold: -0.02, desc: 'A soot-blackened cross-peen forging hammer. Short, balanced, and built to shape iron or bone.' }),
  woodaxe: S({ name: 'Wood Axe', w: 1, h: 4, wt: 2.4, cat: 'weapon', dmg: 33, reach: 2.05, arc: 140, spd: 0.85, stam: 22, poise: 26, style: 'slash', desc: 'Heavy, slow, devastating.' }),
  pitchfork: S({ name: 'Pitchfork', w: 1, h: 5, wt: 2.0, cat: 'weapon', dmg: 20, reach: 2.7, arc: 45, spd: 0.95, stam: 15, poise: 14, style: 'pike', two: true, grip: 0.44, guard: [0.42, 22], desc: 'Keeps the dead at arm\'s length, and then some.' }),
  spear: S({ name: 'Spear', w: 1, h: 5, wt: 1.8, cat: 'weapon', dmg: 26, reach: 2.9, arc: 40, spd: 1.0, stam: 16, poise: 14, style: 'thrust', desc: 'Watchman\'s spear. Long reach, narrow strike.' }),
  sword: S({ name: 'Arming Sword', w: 1, h: 4, wt: 1.3, cat: 'weapon', dmg: 27, reach: 2.05, arc: 140, spd: 1.1, stam: 16, poise: 14, style: 'slash', desc: 'A soldier\'s sword. Balanced and true.' }),
  falchion: S({ name: 'Falchion', w: 1, h: 4, wt: 1.5, cat: 'weapon', dmg: 30, reach: 1.95, arc: 140, spd: 1.05, stam: 17, poise: 16, style: 'slash', desc: 'Single-edged, weighted toward the tip.' }),
  mace: S({ name: 'Flanged Mace', w: 1, h: 3, wt: 2.0, cat: 'weapon', dmg: 31, reach: 1.75, arc: 120, spd: 0.95, stam: 18, poise: 28, style: 'blunt', desc: 'Breaks armour and the poise of those inside it.' }),
  hammer: S({ name: 'War Hammer', w: 1, h: 4, wt: 2.6, cat: 'weapon', dmg: 37, reach: 1.95, arc: 120, spd: 0.85, stam: 22, poise: 34, style: 'blunt', desc: 'A knight\'s answer to plate.' }),
  longsword: S({ name: 'Longsword', w: 1, h: 5, wt: 2.2, cat: 'weapon', dmg: 39, reach: 2.45, arc: 150, spd: 0.95, stam: 22, poise: 22, style: 'slash', desc: 'Hand-and-a-half blade from the keep\'s armoury.' }),
  wardblade: S({ name: "Warden's Greatsword", w: 2, h: 5, wt: 5.0, cat: 'weapon', dmg: 60, reach: 3.0, arc: 170, spd: 0.72, stam: 30, poise: 48, style: 'slash', desc: 'Ser Aldric swore an oath on this blade. The rot kept him to it.' }),
  // two: held in both hands (grip = where the left hand closes on the haft, hold = where the right does; metres along the model)
  // guard = [block, stability] when parrying with it; ap = share of armour it ignores; over = reaches past a raised shield
  messer: S({ name: 'Messer', w: 1, h: 4, wt: 1.1, cat: 'weapon', dmg: 25, reach: 1.9, arc: 135, spd: 1.18, stam: 14, poise: 12, style: 'slash', desc: 'A peasant\'s long knife with a sword\'s ambitions. No law forbids carrying one.' }),
  cleaver: S({ name: 'Butcher\'s Cleaver', w: 1, h: 2, wt: 0.9, cat: 'weapon', dmg: 20, reach: 1.5, arc: 110, spd: 1.25, stam: 11, poise: 12, style: 'slash', bs: 2.2, desc: 'Heavy at the front and still greasy. It has parted bigger joints than yours.' }),
  morningstar: S({ name: 'Morning Star', w: 1, h: 4, wt: 2.3, cat: 'weapon', dmg: 34, reach: 1.85, arc: 120, spd: 0.9, stam: 20, poise: 30, style: 'blunt', desc: 'An iron-shod club bristling with spikes. The watch calls it the holy-water sprinkler.' }),
  flail: S({ name: 'Flail', w: 2, h: 3, wt: 2.1, cat: 'weapon', dmg: 37, reach: 2.05, arc: 150, spd: 0.85, stam: 21, poise: 32, style: 'flail', over: true, desc: 'A spiked ball on a chain. It swings over a raised shield; it also swings back at you.' }),
  warpick: S({ name: 'Horseman\'s Pick', w: 1, h: 3, wt: 1.6, cat: 'weapon', dmg: 30, reach: 1.8, arc: 100, spd: 1.0, stam: 17, poise: 22, style: 'blunt', ap: 0.5, desc: 'A steel beak behind a hammer face. Made to punch through mail and the bones of the barrow-dead.' }),
  zweihander: S({ name: 'Zweihänder', w: 2, h: 5, wt: 4.2, cat: 'weapon', dmg: 52, reach: 2.9, arc: 170, spd: 0.76, stam: 28, poise: 42, style: 'great', two: true, grip: -0.21, guard: [0.62, 34], desc: 'A landsknecht\'s two-hander, taller than a boy. It clears a street when it swings.' }),
  estoc: S({ name: 'Estoc', w: 1, h: 5, wt: 2.0, cat: 'weapon', dmg: 33, reach: 2.6, arc: 50, spd: 0.98, stam: 19, poise: 20, style: 'pike', two: true, grip: 0.42, ap: 0.6, guard: [0.55, 30], desc: 'No edge to speak of: a stiff steel spike with a cross, fought at the half-sword with one hand on the blade. It finds the gaps in plate.' }),
  poleaxe: S({ name: 'Poleaxe', w: 1, h: 5, wt: 3.2, cat: 'weapon', dmg: 44, reach: 2.6, arc: 125, spd: 0.8, stam: 26, poise: 40, style: 'pole', two: true, grip: 0.42, ap: 0.35, guard: [0.58, 34], desc: 'Hammer, axe and spike on a stout haft. A knight\'s tool for opening other knights.' }),
  halberd: S({ name: 'Halberd', w: 1, h: 5, wt: 3.4, cat: 'weapon', dmg: 46, reach: 3.1, arc: 130, spd: 0.78, stam: 27, poise: 38, style: 'pole', two: true, grip: 0.44, guard: [0.55, 32], desc: 'Axe blade, hook and spike on a pole. The city watch drilled with these until the city stopped.' }),
  glaive: S({ name: 'Glaive', w: 1, h: 5, wt: 2.8, cat: 'weapon', dmg: 40, reach: 3.0, arc: 155, spd: 0.86, stam: 24, poise: 28, style: 'pole', two: true, grip: 0.44, guard: [0.5, 28], desc: 'A long cleaving blade on a pole. Wide arcs, and a hook on the back for pulling riders down.' }),
  warscythe: S({ name: 'War Scythe', w: 1, h: 5, wt: 2.6, cat: 'weapon', dmg: 38, reach: 2.9, arc: 145, spd: 0.85, stam: 23, poise: 24, style: 'pole', two: true, grip: 0.44, guard: [0.45, 24], desc: 'A scythe blade forged straight and lashed upright. Every peasant rising has carried a few.' }),
  boarspear: S({ name: 'Boar Spear', w: 1, h: 5, wt: 2.2, cat: 'weapon', dmg: 32, reach: 2.85, arc: 45, spd: 0.96, stam: 18, poise: 26, style: 'pike', two: true, grip: 0.45, guard: [0.45, 26], desc: 'A broad leaf blade and a crossbar to stop a charging boar from running up the shaft.' }),
  daneaxe: S({ name: 'Dane Axe', w: 2, h: 5, wt: 3.0, cat: 'weapon', dmg: 48, reach: 2.6, arc: 160, spd: 0.78, stam: 28, poise: 40, style: 'greataxe', two: true, hold: -0.10, grip: -0.30, guard: [0.5, 30], desc: 'A thin, wide crescent on a long ash haft. Old raiders\' work, still sharp.' }),
  quarterstaff: S({ name: 'Quarterstaff', w: 1, h: 5, wt: 1.4, cat: 'weapon', dmg: 18, reach: 2.4, arc: 160, spd: 1.28, stam: 12, poise: 22, style: 'staff', two: true, grip: 0.45, guard: [0.5, 26], desc: 'Six feet of seasoned oak. Cheap, quick and good for knocking the dead off their feet.' }),
  javelin: S({ name: 'Javelins', w: 1, h: 4, wt: 0.8, cat: 'thrown', stack: 4, rdmg: 46, vel: 27, upright: true, desc: 'Light throwing spears. Press G to throw one; they hit harder than knives but fly shorter.', padDesc: 'Light throwing spears. Put them on the quickbar and press their d-pad direction to throw one; they hit harder than knives but fly shorter.' }),
  shortbow: S({ name: 'Hunting Bow', w: 1, h: 5, wt: 0.8, cat: 'weapon', ranged: 'bow', ammo: 'arrow', rdmg: 34, draw: 0.75, vel: 46, dmg: 8, reach: 1.6, arc: 90, spd: 1.0, stam: 10, poise: 6, style: 'blunt', desc: 'Yew and gut. Hold right-click to aim, hold left-click to draw and let go to loose. Needs arrows.' }),
  warbow: S({ name: 'War Bow', w: 1, h: 5, wt: 1.3, cat: 'weapon', ranged: 'bow', ammo: 'arrow', rdmg: 50, draw: 1.1, vel: 56, dmg: 9, reach: 1.7, arc: 90, spd: 0.95, stam: 12, poise: 8, style: 'blunt', desc: 'A watchman\'s longbow. Slow to draw, strikes like a hammer. Needs arrows.' }),
  crossbow: S({ name: 'Crossbow', w: 2, h: 3, wt: 3.0, cat: 'weapon', ranged: 'xbow', ammo: 'bolt', rdmg: 62, reload: 2.1, vel: 64, dmg: 11, reach: 1.6, arc: 90, spd: 0.9, stam: 14, poise: 10, style: 'blunt', desc: 'Slow to span, terrible when it looses. Hold right-click to aim, left-click to shoot. Needs bolts.' }),
  trollclub: S({ name: "River Troll's Greatclub", w: 2, h: 5, wt: 6.2, cat: 'weapon', rarity: 'relic', dmg: 64, spd: 0.68, reach: 2.95, arc: 165, stam: 32, poise: 62, style: 'greatclub', skill: 'slam', two: true, hold: -0.02, grip: -0.20, guard: [0.55, 36], desc: 'An uprooted river-oak trunk banded in rusted iron. Too heavy for a mortal shield-arm, yet one swing cracks stone.' }),
  knightblade: S({ name: "Knight's Arming Sword", w: 1, h: 4, wt: 1.4, cat: 'weapon', rarity: 'rare', dmg: 38, spd: 1.12, reach: 2.15, arc: 145, stam: 16, poise: 20, ap: 0.2, style: 'slash', hold: 0.055, desc: 'Tempered castle-forge steel with a deep fuller and gilded hilt. Cuts cleanly through mail.' }),
  bastardsword: S({ name: 'Tempered Bastard Sword', w: 1, h: 5, wt: 2.3, cat: 'weapon', rarity: 'rare', dmg: 47, spd: 0.98, reach: 2.55, arc: 155, stam: 21, poise: 28, ap: 0.25, style: 'slash', hold: 0.165, desc: 'A masterwork hand-and-a-half blade balanced for swift one-handed parries and brutal reach.' }),
  beccorbin: S({ name: 'Bec de Corbin', w: 1, h: 5, wt: 3.3, cat: 'weapon', rarity: 'rare', dmg: 54, spd: 0.82, reach: 2.85, arc: 130, stam: 26, poise: 48, ap: 0.55, style: 'pole', two: true, hold: 0, grip: 0.44, guard: [0.60, 36], desc: 'A raven-beaked war polehammer forged to punch straight through plate and helm.' }),
  executioner: S({ name: "Executioner's Greatsword", w: 2, h: 5, wt: 5.2, cat: 'weapon', rarity: 'relic', dmg: 66, spd: 0.74, reach: 3.05, arc: 175, stam: 31, poise: 54, ap: 0.2, style: 'great', two: true, hold: 0.20, grip: -0.02, guard: [0.64, 38], desc: "A broad, flat-tipped headsman's blade of darkened steel. Built for sweeping through ranks of the damned." }),
  greathammer: S({ name: 'Siege Maul', w: 2, h: 5, wt: 5.6, cat: 'weapon', rarity: 'rare', dmg: 62, spd: 0.70, reach: 2.70, arc: 150, stam: 32, poise: 66, ap: 0.45, style: 'greatclub', skill: 'slam', two: true, hold: -0.06, grip: -0.26, guard: [0.58, 38], desc: 'An octagonal iron-shod war maul. Shatters shields, bone, and stone alike.' }),
  beardedaxe: S({ name: "Reaver's Greataxe", w: 2, h: 5, wt: 3.8, cat: 'weapon', rarity: 'rare', dmg: 58, spd: 0.78, reach: 2.75, arc: 165, stam: 29, poise: 50, ap: 0.3, chop: true, style: 'greataxe', two: true, hold: -0.10, grip: -0.30, guard: [0.54, 32], desc: 'A heavy sweeping northern battle-axe with a hooked beard and hardened edge. Fells oaks and knights alike.' }),
  greatflail: S({ name: 'Dire Morning-Flail', w: 2, h: 3, wt: 2.7, cat: 'weapon', rarity: 'rare', dmg: 48, spd: 0.86, reach: 2.25, arc: 160, stam: 22, poise: 42, over: true, ap: 0.2, style: 'flail', hold: -0.03, desc: 'A heavy dark-iron spiked censer-head on forged chain links. Whips right over raised shields.' }),
  steelhalberd: S({ name: 'Royal Halberd', w: 1, h: 5, wt: 3.6, cat: 'weapon', rarity: 'rare', dmg: 56, spd: 0.80, reach: 3.25, arc: 140, stam: 28, poise: 46, ap: 0.35, style: 'pole', two: true, hold: 0, grip: 0.44, guard: [0.60, 36], desc: 'Gilded-brass and blued-steel palace guard halberd with an elongated armor-piercing spike.' }),
  recurvebow: S({ name: 'Ashwood Recurve Bow', w: 1, h: 5, wt: 1.2, cat: 'weapon', rarity: 'rare', ranged: 'bow', ammo: 'arrow', rdmg: 64, vel: 64, draw: 0.90, dmg: 10, spd: 0.98, reach: 1.7, arc: 90, stam: 11, poise: 8, style: 'blunt', desc: 'Sinew-backed ash and horn recurve bow. Draws faster and drives arrows deeper than any yew stave.' }),
  arbalest: S({ name: 'Heavy Steel Arbalest', w: 2, h: 3, wt: 3.8, cat: 'weapon', rarity: 'relic', ranged: 'xbow', ammo: 'bolt', rdmg: 84, vel: 74, reload: 2.35, dmg: 12, spd: 0.9, reach: 1.6, arc: 90, stam: 14, poise: 10, style: 'blunt', desc: 'A steel-prodded siege crossbow with a brass stirrup and windlass ratchet. Punches cleanly through heavy armour.' }),
  pickaxe: S({ name: "Miner's Pickaxe", w: 1, h: 2, wt: 2.2, cat: 'weapon', dmg: 32, spd: 0.94, reach: 1.9, arc: 115, stam: 17, poise: 26, ap: 0.55, style: 'blunt', hold: -0.04, desc: "A forged iron miner's pick. Mines ore veins in caves and shafts, and punches straight through rock, bone, and plate alike." }),
  shovel: S({ name: 'Iron-Shod Shovel', w: 1, h: 5, wt: 2.4, cat: 'weapon', dmg: 28, spd: 0.95, reach: 2.35, arc: 150, stam: 17, poise: 28, style: 'pole', two: true, hold: 0, grip: 0.42, guard: [0.46, 26], desc: 'An ash-hafted digging spade shod with riveted iron. Heavy enough to sweep tunnels clear of vermin.' }),
  foremanpick: S({ name: "Foreman's Greatpick", w: 2, h: 5, wt: 5.0, cat: 'weapon', rarity: 'relic', dmg: 80, spd: 0.74, reach: 2.9, arc: 155, stam: 31, poise: 72, ap: 0.65, style: 'greatclub', skill: 'slam', two: true, hold: -0.06, grip: -0.26, guard: [0.60, 40], desc: "The Pit Foreman's colossal brass-bound war-pick. Driven two-handed, it splits stone pillars and heavy plate in one blow." }),
  ossblade: S({ name: 'Marrow-Cleaver', w: 2, h: 5, wt: 4.8, cat: 'weapon', rarity: 'relic', dmg: 92, spd: 0.82, reach: 3.2, arc: 175, stam: 30, poise: 70, ap: 0.45, style: 'great', two: true, hold: 0.18, grip: -0.04, guard: [0.68, 44], desc: "Forged from the Ossuary Sovereign's fused spine and blackened steel. A violet soul-flame hums along its serrated edge." }),
  sovereignsword: S({ name: "Sovereign's Blade", w: 1, h: 4, wt: 1.6, cat: 'weapon', rarity: 'relic', dmg: 58, spd: 1.15, reach: 2.3, arc: 150, stam: 17, poise: 28, ap: 0.35, style: 'slash', hold: 0.06, desc: 'A royal one-handed arming sword of folded silver-steel and gilded quillons.' }),
  marshalblade: S({ name: "Marshal's Oathblade", w: 2, h: 5, wt: 5.4, cat: 'weapon', rarity: 'relic', dmg: 68, spd: 0.72, reach: 3.35, arc: 175, stam: 32, poise: 58, ap: 0.35, style: 'great', two: true, hold: 0.22, grip: 0.04, guard: [0.66, 40], desc: "The Lord Marshal's colossal blackened-steel greatsword, crowned with gilded wings and a gleaming oathfire fuller." }),
  // ---- Silk Wood endgame weapons (post-Dragon, pre-Mineshafts) ----
  widowfang: S({ name: "Widow's Fang", w: 1, h: 4, wt: 1.5, cat: 'weapon', rarity: 'relic', dmg: 66, spd: 1.22, reach: 2.35, arc: 155, stam: 16, poise: 30, ap: 0.40, style: 'slash', hold: 0.055, desc: "A curved dark-chitin sabre honed from the Brood-Mother's primary fang. Swift, serrated, and cruel against plate." }),
  weaverglaive: S({ name: "Weaver's Glaive", w: 1, h: 5, wt: 3.1, cat: 'weapon', rarity: 'rare', dmg: 68, spd: 0.88, reach: 3.30, arc: 155, stam: 25, poise: 46, ap: 0.42, style: 'pole', two: true, hold: 0, grip: 0.44, guard: [0.62, 38], desc: 'A blackened-ash polearm tipped with a sweeping chitin-edged crescent blade and silk-bound grip.' }),
  chitinmaul: S({ name: 'Chitin Husk-Crusher', w: 2, h: 5, wt: 5.2, cat: 'weapon', rarity: 'rare', dmg: 74, spd: 0.74, reach: 2.75, arc: 155, stam: 30, poise: 74, ap: 0.50, style: 'greatclub', skill: 'slam', two: true, hold: -0.06, grip: -0.26, guard: [0.60, 40], desc: 'A flanged war-maul bound in lacquered arachnid shell and dark iron. Cracks ribs and shields alike.' }),
  silkbow: S({ name: 'Silk-Strung Longbow', w: 1, h: 5, wt: 1.1, cat: 'weapon', rarity: 'relic', ranged: 'bow', ammo: 'arrow', rdmg: 78, vel: 72, draw: 0.82, dmg: 12, spd: 1.0, reach: 1.7, arc: 90, stam: 11, poise: 8, style: 'blunt', desc: 'Blackened yew stave strung with braided Brood-Mother silk. Draws fast and drives shafts with terrifying force.' }),
  // ---- Mountain Mineshafts & Deep Caverns endgame weapons (post-Silk Wood pinnacle tier) ----
  blackveinaxe: S({ name: 'Blackvein Greataxe', w: 2, h: 5, wt: 4.4, cat: 'weapon', rarity: 'relic', dmg: 86, spd: 0.78, reach: 2.90, arc: 170, stam: 30, poise: 64, ap: 0.45, chop: true, style: 'greataxe', two: true, hold: -0.10, grip: -0.30, guard: [0.62, 40], desc: 'A colossal broad-bearded cleaver smelted from deep-seam black iron and bound in brass. Splits plate and granite.' }),
  gloomflail: S({ name: 'Gloomsteel War-Flail', w: 2, h: 3, wt: 2.9, cat: 'weapon', rarity: 'rare', dmg: 68, spd: 0.94, reach: 2.30, arc: 160, stam: 21, poise: 52, over: true, ap: 0.40, style: 'flail', hold: -0.03, desc: 'A heavy spiked deep-iron ball swung from a forged chain. Whips over shields and punches through heavy mail.' }),
  deepshalepike: S({ name: 'Deepshale Halberd', w: 1, h: 5, wt: 3.9, cat: 'weapon', rarity: 'rare', dmg: 78, spd: 0.84, reach: 3.35, arc: 145, stam: 27, poise: 56, ap: 0.55, style: 'pole', two: true, hold: 0, grip: 0.44, guard: [0.66, 42], desc: 'A deep-delve war halberd with a brutal pick-fluke and hardened slate-steel spire.' }),
  arrow: S({ name: 'Arrows', w: 1, h: 3, wt: 0.04, cat: 'ammo', stack: Infinity, desc: 'Goose-fletched shafts. Equip in your off-hand or carry in your pack; most can be picked up again.' }),
  bolt: S({ name: 'Crossbow Bolts', w: 1, h: 2, wt: 0.06, cat: 'ammo', stack: Infinity, desc: 'Square-headed quarrels for a crossbow. Equip in your off-hand or carry in your pack.' }),
  throwknife: S({ name: 'Throwing Knives', w: 1, h: 2, wt: 0.15, cat: 'thrown', stack: Infinity, rdmg: 24, vel: 30, desc: 'Press G to throw one, or put them on the quickbar. Gather them up afterwards.', padDesc: 'Put them on the quickbar and press their d-pad direction to throw one. Gather them up afterwards.' }),
  buckler: S({ name: 'Buckler', w: 2, h: 2, wt: 1.0, cat: 'shield', block: 0.7, stab: 38, desc: 'Small iron fist-shield.' }),
  roundshield: S({ name: 'Round Shield', w: 3, h: 3, wt: 2.8, cat: 'shield', block: 0.88, stab: 52, desc: 'Lime-washed planks and an iron boss.' }),
  heater: S({ name: 'Heater Shield', w: 3, h: 3, wt: 3.4, cat: 'shield', block: 1.0, stab: 64, desc: 'Bears the arms of the Blightwick watch.' }),
  dragonshield: S({ name: 'Wyrmward Shield', w: 2, h: 3, wt: 3.6, cat: 'shield', rarity: 'relic', block: 0.96, stab: 72, fireBlock: true, desc: 'Forged of quenched castle steel and ward-etched brass. Hold block to turn aside even dragonfire.' }),
  chitinshield: S({ name: 'Chitin Carapace Shield', w: 3, h: 3, wt: 3.0, cat: 'shield', rarity: 'rare', block: 1.0, stab: 76, fx: { bleedRes: 0.30, feverRes: 0.30 }, desc: 'A domed shield shaped from cured Brood-Guard carapace over oak ribs. Light, tough, and venom-proof.' }),
  veinshield: S({ name: 'Veinstone Tower Shield', w: 3, h: 4, wt: 5.2, cat: 'shield', rarity: 'relic', block: 1.0, stab: 86, fx: { poise: 20, armor: 8 }, desc: 'A slab of deep-seam iron riveted over ironwood planks. Turns aside the heaviest blows in the dark.' }),
  candle: S({ name: 'Tallow Candle', w: 1, h: 1, wt: 0.15, cat: 'torch', block: 0.05, stab: 4, burn: 240, range: 6.5, int: 0.78, lightCol: 0xffb45a, flicker: true, draw: 13, tier: 1, hold: 0.0, flameZ: 0.22, flameS: 0.42, desc: 'A stub of tallow wax in a tin saucer. Dim and short-lived, but draws fewer dead. Press T to light, or use to refill a candle lantern.', padDesc: 'A stub of tallow wax in a tin saucer. Dim and short-lived, but draws fewer dead. Hold Y to light, or use to refill a candle lantern.' }),
  torch: S({ name: 'Torch', w: 1, h: 3, wt: 0.5, cat: 'torch', block: 0.2, stab: 10, burn: 720, range: 13, int: 1.35, lightCol: 0xffa050, flicker: true, draw: 24, tier: 2, hold: 0.04, flameZ: 0.72, flameS: 1.0, desc: 'Pitch-soaked rag on a stick. Press T to light. Light draws the dead.', padDesc: 'Pitch-soaked rag on a stick. Hold Y to light. Light draws the dead.' }),
  candlelantern: S({ name: 'Candle Lantern', w: 2, h: 2, wt: 0.9, cat: 'torch', block: 0.15, stab: 8, burn: 1600, range: 12.5, int: 1.22, lightCol: 0xffbb68, flicker: true, draw: 20, tier: 3, hold: 0.04, hang: true, flameZ: -0.11, flameS: 0.44, refill: 'candle', desc: 'A pierced iron lantern that shields a candle from the wind. Burns far longer than a bare candle or torch; refill with a tallow candle.', padDesc: 'A pierced iron lantern that shields a candle from the wind. Burns far longer; refill with a tallow candle. Hold Y to light.' }),
  oillantern: S({ name: 'Oil Lantern', w: 2, h: 2, wt: 1.2, cat: 'torch', block: 0.15, stab: 8, burn: 3600, range: 17.5, int: 1.65, lightCol: 0xffd28a, flicker: false, draw: 27, tier: 4, hold: 0.05, hang: true, flameZ: -0.13, flameS: 0.56, refill: 'oil', desc: 'A brass storm lantern with a glass globe. Bright, steady and long-burning; refill with lamp oil.', padDesc: 'A brass storm lantern with a glass globe. Bright, steady and long-burning; refill with lamp oil. Hold Y to light.' }),
  oil: S({ name: 'Lamp Oil', w: 1, h: 2, wt: 0.45, cat: 'tool', stack: 3, fuelFor: 'oillantern', desc: 'Pressed oil in a stoneware flask. Refills an oil lantern.' }),
  coif: S({ name: 'Linen Coif', w: 2, h: 2, wt: 0.2, cat: 'head', armor: 2, col: [0.85, 0.82, 0.72] }),
  hood: S({ name: 'Wool Hood', w: 2, h: 2, wt: 0.4, cat: 'head', armor: 3, col: [0.38, 0.3, 0.22] }),
  straw: S({ name: 'Straw Hat', w: 2, h: 2, wt: 0.2, cat: 'head', armor: 1, col: [0.82, 0.68, 0.4], desc: 'Keeps the sun off a field hand.' }),
  beret: S({ name: 'Wool Beret', w: 2, h: 1, wt: 0.15, cat: 'head', armor: 1, col: [0.36, 0.14, 0.12] }),
  wimple: S({ name: 'Wimple', w: 2, h: 2, wt: 0.2, cat: 'head', armor: 2, col: [0.9, 0.88, 0.82] }),
  leathercap: S({ name: 'Leather Cap', w: 2, h: 2, wt: 0.6, cat: 'head', armor: 6, col: [0.45, 0.3, 0.18] }),
  kettlehat: S({ name: 'Kettle Hat', w: 2, h: 2, wt: 1.6, cat: 'head', armor: 12, col: [0.62, 0.63, 0.66], metal: true }),
  greathelm: S({ name: 'Great Helm', w: 2, h: 2, wt: 3.0, cat: 'head', armor: 18, col: [0.5, 0.51, 0.54], metal: true }),
  mailcoif: S({ name: 'Chainmail Coif', w: 2, h: 2, wt: 1.8, cat: 'head', armor: 11, col: [0.52, 0.54, 0.58], desc: 'Linked steel hood shielding neck and brow.' }),
  barbute: S({ name: 'Steel Barbute', w: 2, h: 2, wt: 2.3, cat: 'head', rarity: 'uncommon', armor: 16, col: [0.64, 0.66, 0.7], desc: 'An open T-visored knightly helm prized for clear sightlines.' }),
  sallet: S({ name: 'Gothic Sallet', w: 2, h: 2, wt: 2.6, cat: 'head', rarity: 'rare', armor: 19, col: [0.6, 0.63, 0.68], desc: 'Swept-tail steel helm with a narrow brow visor.' }),
  bascinet: S({ name: 'Houndskull Bascinet', w: 2, h: 2, wt: 3.0, cat: 'head', rarity: 'rare', armor: 21, col: [0.58, 0.61, 0.66], desc: 'Pointed beaked visor helm built to turn aside lance and arrow.' }),
  marshalhelm: S({ name: "Lord Marshal's Helm", w: 2, h: 2, wt: 3.4, cat: 'head', rarity: 'relic', armor: 26, col: [0.3, 0.31, 0.36], fx: { poise: 18, dmgMul: 0.08 }, desc: "Blackened castle steel crowned with gilded wings. Worn by the realm's fallen champion." }),
  chitinhelm: S({ name: "Chitin Stalker's Helm", w: 2, h: 2, wt: 2.2, cat: 'head', rarity: 'rare', armor: 25, col: [0.24, 0.22, 0.20], fx: { bleedRes: 0.25, moveSpdMul: 0.04 }, desc: 'Overlapping arachnid carapace plates laced over dark oiled leather. Light, sharp-browed, and venom-shedding.' }),
  deephelm: S({ name: 'Deep-Iron Greathelm', w: 2, h: 2, wt: 3.8, cat: 'head', rarity: 'relic', armor: 31, col: [0.22, 0.24, 0.30], fx: { poise: 22 }, desc: 'Forged of heavy slate-dark deep-seam iron with a brass brow ridge. Built to survive falling rock and bone-cleavers.' }),
  kingcrown: S({ name: "The King's Crown", w: 2, h: 2, wt: 0.8, cat: 'head', rarity: 'relic', armor: 14, col: [0.88, 0.72, 0.24], fx: { maxHp: 25, maxSt: 25, armor: 10, dmgMul: 0.12, lootLuck: 0.25 }, desc: "Battered gold set with rubies and sapphires, recovered from the Ember Wyrm's gullet." }),
  ragtunic: S({ name: 'Ragged Tunic', w: 3, h: 3, wt: 0.4, cat: 'body', armor: 1, cargo: [3, 2], col: [0.55, 0.5, 0.42] }),
  tunic: S({ name: 'Wool Tunic', w: 3, h: 3, wt: 0.6, cat: 'body', armor: 3, cargo: [4, 2], col: [0.36, 0.42, 0.3] }),
  robe: S({ name: "Monk's Robe", w: 3, h: 3, wt: 0.9, cat: 'body', armor: 3, cargo: [4, 3], col: [0.3, 0.24, 0.18] }),
  gambeson: S({ name: 'Gambeson', w: 3, h: 3, wt: 2.5, cat: 'body', armor: 12, cargo: [4, 3], col: [0.72, 0.66, 0.5] }),
  jerkin: S({ name: 'Leather Jerkin', w: 3, h: 3, wt: 2.2, cat: 'body', armor: 10, cargo: [5, 2], col: [0.42, 0.28, 0.16] }),
  mail: S({ name: 'Mail Hauberk', w: 3, h: 4, wt: 9, cat: 'body', armor: 24, cargo: [2, 2], col: [0.55, 0.56, 0.6], metal: true }),
  brigandine: S({ name: "Warden's Brigandine", w: 3, h: 4, wt: 8, cat: 'body', armor: 30, cargo: [3, 3], col: [0.45, 0.12, 0.1] }),
  chainshirt: S({ name: 'Mail Byrnie', w: 2, h: 3, wt: 5.5, cat: 'body', armor: 16, cargo: [2, 2], col: [0.5, 0.52, 0.56], desc: 'A lighter riveted chainmail shirt suited for long delves.' }),
  lightplate: S({ name: 'Half-Plate Cuirass', w: 3, h: 3, wt: 8.2, cat: 'body', rarity: 'uncommon', armor: 26, cargo: [2, 2], col: [0.64, 0.66, 0.7], desc: 'Shaped steel breastplate strapped over padded linen and mail.' }),
  heavyplate: S({ name: 'Full Plate Harness', w: 3, h: 4, wt: 12.0, cat: 'body', rarity: 'rare', armor: 36, cargo: [2, 2], col: [0.56, 0.59, 0.65], desc: 'Masterwork fluted steel harness with pauldrons, faulds, and vambraces.' }),
  chitinplate: S({ name: 'Chitin Carapace Cuirass', w: 3, h: 4, wt: 7.4, cat: 'body', rarity: 'rare', armor: 42, cargo: [3, 2], col: [0.26, 0.23, 0.20], fx: { feverRes: 0.35, stRegen: 0.12 }, desc: 'Articulated giant-spider carapace plates bound with woven silk over dark leather. Tougher than castle steel at half the weight.' }),
  deepplate: S({ name: 'Deep-Iron Plate Harness', w: 3, h: 4, wt: 13.5, cat: 'body', rarity: 'relic', armor: 50, cargo: [3, 2], col: [0.24, 0.26, 0.32], fx: { poise: 24, maxHp: 30 }, desc: 'Thick slate-black deep-seam iron harness banded in bronze. The heaviest, stoutest armour forged beneath the mountains.' }),
  ragtrousers: S({ name: 'Ragged Trousers', w: 2, h: 3, wt: 0.4, cat: 'legs', armor: 1, cargo: [2, 2], col: [0.42, 0.38, 0.32] }),
  hose: S({ name: 'Wool Hose', w: 2, h: 3, wt: 0.5, cat: 'legs', armor: 2, cargo: [3, 2], col: [0.5, 0.2, 0.16] }),
  chausses: S({ name: 'Leather Chausses', w: 2, h: 3, wt: 1.5, cat: 'legs', armor: 5, cargo: [3, 2], col: [0.36, 0.25, 0.16] }),
  mailchausses: S({ name: 'Mail Chausses', w: 2, h: 3, wt: 4, cat: 'legs', armor: 10, cargo: [2, 1], col: [0.55, 0.56, 0.6], metal: true }),
  lightgreaves: S({ name: 'Steel Greaves', w: 2, h: 3, wt: 3.4, cat: 'legs', rarity: 'uncommon', armor: 13, col: [0.62, 0.64, 0.68], desc: 'Articulated shin and knee plates buckled over wool chausses.' }),
  heavygreaves: S({ name: 'Gothic Plate Chausses', w: 2, h: 3, wt: 5.2, cat: 'legs', rarity: 'rare', armor: 18, col: [0.54, 0.57, 0.63], desc: 'Full thigh cuisses, poleyns, and fluted greaves of castle steel.' }),
  chitingreaves: S({ name: 'Chitin Greaves', w: 2, h: 3, wt: 3.2, cat: 'legs', rarity: 'rare', armor: 22, col: [0.23, 0.20, 0.18], fx: { moveSpdMul: 0.05 }, desc: 'Sleek lacquered chitin shin and thigh guards lashed with spider-silk cord.' }),
  deepgreaves: S({ name: 'Deep-Iron Greaves', w: 2, h: 3, wt: 5.8, cat: 'legs', rarity: 'rare', armor: 26, col: [0.22, 0.24, 0.30], desc: 'Heavy fluted deep-seam iron leg-plates built for the deep caverns.' }),
  turnshoes: S({ name: 'Turnshoes', w: 2, h: 2, wt: 0.4, cat: 'feet', armor: 1, col: [0.3, 0.19, 0.11] }),
  boots: S({ name: 'Leather Boots', w: 2, h: 2, wt: 0.9, cat: 'feet', armor: 3, col: [0.22, 0.13, 0.08] }),
  ridingboots: S({ name: 'Riding Boots', w: 2, h: 2, wt: 1.1, cat: 'feet', armor: 4, col: [0.11, 0.09, 0.08] }),
  sabatons: S({ name: 'Steel Sabatons', w: 2, h: 2, wt: 2.6, cat: 'feet', rarity: 'rare', armor: 10, col: [0.54, 0.57, 0.62], desc: 'Laminated iron foot-armour riveted over heavy boots.' }),
  chitinboots: S({ name: 'Silk-Laced Boots', w: 2, h: 2, wt: 1.5, cat: 'feet', rarity: 'rare', armor: 13, col: [0.22, 0.20, 0.19], fx: { noiseMul: -0.25, dodgeStamMul: -0.10 }, desc: 'Chitin-shod stalker boots with silk-padded soles. Silent on dead leaves and tireless in a roll.' }),
  deepboots: S({ name: 'Deep-Iron Sabatons', w: 2, h: 2, wt: 3.0, cat: 'feet', rarity: 'rare', armor: 16, col: [0.20, 0.22, 0.28], desc: 'Heavy riveted deep-iron boots made to hold firm against tremors and giant blows.' }),
  satchel: S({ name: 'Satchel', w: 3, h: 3, wt: 0.5, cat: 'back', cargo: [4, 3], col: [0.5, 0.36, 0.22] }),
  pack: S({ name: 'Leather Pack', w: 4, h: 4, wt: 1.2, cat: 'back', cargo: [5, 4], col: [0.42, 0.28, 0.16] }),
  frame: S({ name: 'Pack Frame', w: 4, h: 5, wt: 2.0, cat: 'back', cargo: [6, 5], col: [0.55, 0.45, 0.3] }),
  // more bags, smallest to largest (satchel 4x3, pack 5x4 and frame 6x5 above sit in the ladder): the big ones are heavy and
  // turn up where traders and travellers were, in markets, inns and town houses
  shoulderbag: S({ name: 'Shoulder Bag', w: 2, h: 2, wt: 0.3, cat: 'back', cargo: [3, 2], col: [0.58, 0.46, 0.3], desc: 'A small bag slung across the body. Bread, a knife and not much else.' }),
  haversack: S({ name: 'Haversack', w: 3, h: 3, wt: 0.8, cat: 'back', cargo: [4, 4], col: [0.52, 0.5, 0.36], desc: 'Waxed canvas with a drawstring and a buckled flap. A soldier\'s ration bag.' }),
  knapsack: S({ name: 'Knapsack', w: 4, h: 4, wt: 1.6, cat: 'back', cargo: [5, 5], col: [0.46, 0.38, 0.26], desc: 'A deep canvas pack with a blanket roll strapped on top.' }),
  basket: S({ name: 'Wicker Back-Basket', w: 4, h: 5, wt: 2.2, cat: 'back', cargo: [6, 6], col: [0.66, 0.52, 0.32], desc: 'Willow wicker on two rope straps. Farm wives carried turnips to market in these.' }),
  pedlar: S({ name: "Pedlar's Pack", w: 5, h: 4, wt: 3.0, cat: 'back', cargo: [7, 6], col: [0.4, 0.27, 0.16], desc: 'A wooden pack-box with a bundle on top and wares tied all over it. Its pedlar will not be needing it.' }),
  porterframe: S({ name: "Porter's Frame", w: 5, h: 5, wt: 3.8, cat: 'back', cargo: [8, 7], col: [0.5, 0.4, 0.27], desc: 'A tall carrying frame piled with lashed sacks. Made for hauling a merchant\'s goods between towns.' }),
  greatpack: S({ name: 'Great Pack', w: 6, h: 4, wt: 4.4, cat: 'back', cargo: [8, 8], col: [0.36, 0.26, 0.17], desc: 'A caravan drover\'s pack, stitched from oxhide, with a bedroll, side pouches and a kettle. Holds a house\'s worth, if you can carry it.' }),
  dragonpack: S({ name: 'Dragonscale Knapsack', w: 3, h: 4, wt: 1.6, cat: 'back', rarity: 'relic', cargo: [8, 8], col: [0.46, 0.12, 0.10], fx: { armor: 6, fireRes: 0.25 }, desc: 'Stitched from fire-tempered wyrm hide and brass clasps. Matches the largest pack in the march at a fraction of the weight.' }),
  // cloaks: worn over your clothes and under any bag (eq.cloak). col: the cloth, col2: collar, fur or trim
  woolcloak: S({ name: 'Travelling Cloak', w: 3, h: 3, wt: 1.5, cat: 'cloak', armor: 2, cargo: [2, 2], col: [0.36, 0.33, 0.26], col2: [0.3, 0.27, 0.21], desc: 'Thick undyed wool to the shin, pinned at the throat, with a pocket sewn inside.' }),
  wrapcloak: S({ name: 'Travelling Wrap', w: 3, h: 4, wt: 2.1, cat: 'cloak', armor: 3, cargo: [3, 2], col: [0.34, 0.3, 0.24], col2: [0.24, 0.21, 0.17], desc: 'Broad, heavy wool that drapes wide over the shoulders with open front folds and deep pockets.' }),
  oilcloak: S({ name: 'Oiled Cloak', w: 3, h: 3, wt: 1.8, cat: 'cloak', armor: 2, cargo: [3, 2], col: [0.26, 0.25, 0.19], col2: [0.2, 0.19, 0.15], desc: 'Linen soaked in linseed and wax until it sheds rain, to the calf. Stiff, dark, and deep in the pocket.' }),
  hoodedcloak: S({ name: 'Hooded Cloak', w: 3, h: 4, wt: 2.0, cat: 'cloak', armor: 3, cargo: [2, 2], col: [0.3, 0.33, 0.25], col2: [0.25, 0.27, 0.21], desc: 'A long cloak to the ankle with its hood thrown back. Pilgrims and poachers favour them.' }),
  furcloak: S({ name: 'Fur-Collared Cloak', w: 3, h: 4, wt: 2.6, cat: 'cloak', armor: 4, cargo: [2, 2], col: [0.3, 0.2, 0.14], col2: [0.5, 0.43, 0.34], desc: 'Heavy brown wool with a collar of wolf fur. Warm, and it turns a glancing blade.' }),
  noblecloak: S({ name: "Noble's Mantle", w: 3, h: 4, wt: 2.2, cat: 'cloak', armor: 3, cargo: [2, 1], col: [0.42, 0.08, 0.09], col2: [0.78, 0.62, 0.28], desc: 'Crimson wool to the ankle, bordered in gold thread and fastened with a brass clasp. Someone important died in this.' }),
  silkcloak: S({ name: 'Brood-Silk Mantle', w: 3, h: 4, wt: 1.2, cat: 'cloak', rarity: 'relic', armor: 9, cargo: [3, 2], col: [0.78, 0.76, 0.70], col2: [0.24, 0.20, 0.17], fx: { dodgeStamMul: -0.18, iframeBonus: 0.08, bleedRes: 0.40, feverRes: 0.40 }, desc: 'Woven from glistening pale spider-silk and clasped with blackened chitin. Feather-light and turns fangs and blades alike.' }),
  apple: S({ name: 'Apple', w: 1, h: 1, wt: 0.15, cat: 'food', regen: 8 }),
  turnip: S({ name: 'Turnip', w: 1, h: 1, wt: 0.25, cat: 'food', regen: 10 }),
  bread: S({ name: 'Stale Bread', w: 1, h: 2, wt: 0.4, cat: 'food', regen: 18 }),
  cheese: S({ name: 'Cheese Wheel', w: 2, h: 2, wt: 1.0, cat: 'food', regen: 32 }),
  pork: S({ name: 'Salted Pork', w: 1, h: 2, wt: 0.5, cat: 'food', regen: 26 }),
  fish: S({ name: 'Dried Fish', w: 1, h: 2, wt: 0.3, cat: 'food', regen: 22 }),
  berries: S({ name: 'Wild Berries', w: 1, h: 1, wt: 0.1, cat: 'food', regen: 6 }),
  mushroom: S({ name: 'Pale Mushroom', w: 1, h: 1, wt: 0.05, cat: 'food', regen: 5, sick: 0.4, desc: 'Could be anything.' }),
  glowcap: S({ name: 'Cave Mushroom', w: 1, h: 1, wt: 0.05, cat: 'food', stack: 6, regen: 14, desc: 'Pale green fungus from the deep dark. Edible, faintly luminous, and strangely restorative.' }),
  shafts: S({ name: 'Arrow Shafts', w: 1, h: 3, wt: 0.02, cat: 'craft', stack: 20, desc: 'Whittled from firewood with a hunting knife. Fletch them with arrowheads and feathers.' }),
  arrowhead: S({ name: 'Antler Arrowheads', w: 1, h: 1, wt: 0.01, cat: 'craft', stack: 20, desc: 'Carved from deer antler with a hunting knife.' }),
  feather: S({ name: 'Feathers', w: 1, h: 1, wt: 0.005, cat: 'craft', stack: 30, desc: 'Plucked from hens and wild birds. Two fletch an arrow.' }),
  pelt: S({ name: 'Pelt', w: 2, h: 2, wt: 0.8, cat: 'craft', stack: 5, desc: 'A raw hide. Bears and the great elk give two. With a hunting knife, cut it into rags or craft a shoulder bag.' }),
  antler: S({ name: 'Deer Antler', w: 2, h: 2, wt: 0.6, cat: 'craft', desc: 'Carve it with a hunting knife into arrowheads.' }),
  ironore: S({ name: 'Raw Iron Ore', w: 1, h: 1, wt: 0.6, cat: 'craft', stack: 6, desc: 'Heavy ironstone chipped from cave or mine walls. Smelt two at a blacksmith furnace into an iron bar.' }),
  ironbar: S({ name: 'Iron Bar', w: 1, h: 2, wt: 1.2, cat: 'craft', stack: 4, desc: 'A heavy smelted ingot of wrought iron. Bring two bars and a blacksmith\'s hammer to an anvil to forge a weapon.' }),
  firewood: S({ name: 'Firewood', w: 2, h: 1, wt: 1.2, cat: 'tool', stack: 4, desc: 'Split logs. Two of them make a campfire: use them from your gear.' }),
  rawmeat: S({ name: 'Raw Meat', w: 1, h: 2, wt: 0.6, cat: 'food', regen: 6, sick: 0.35, stack: 3, desc: 'Cook it over a fire first, unless you like gambling.' }),
  cookedmeat: S({ name: 'Roast Meat', w: 1, h: 2, wt: 0.5, cat: 'food', regen: 40, stack: 3, desc: 'Charred, smoky, wonderful.' }),
  waterskin: S({ name: 'Waterskin', w: 1, h: 2, wt: 0.3, cat: 'drink', cap: 100, heal: 6, desc: 'Each swallow heals a little. Refill it at a well or the river.' }),
  ale: S({ name: 'Bottle of Ale', w: 1, h: 2, wt: 0.8, cat: 'drink', heal: 12 }),
  wine: S({ name: 'Communion Wine', w: 1, h: 2, wt: 0.8, cat: 'drink', heal: 16 }),
  rag: S({ name: 'Rags', w: 1, h: 1, wt: 0.05, cat: 'med', stack: 6, bandage: true, desc: 'Binds a bleeding wound.' }),
  bandage: S({ name: 'Linen Bandage', w: 1, h: 1, wt: 0.05, cat: 'med', stack: 4, bandage: true, heal: 12, desc: 'Clean linen. Stops bleeding and mends a little.' }),
  herbs: S({ name: 'Healing Herbs', w: 1, h: 1, wt: 0.05, cat: 'med', stack: 3, regen: 30, desc: 'Woundwort and yarrow. Restores health over time.' }),
  poultice: S({ name: 'Garlic Poultice', w: 1, h: 1, wt: 0.1, cat: 'med', cure: true, desc: 'Draws out the rot-fever.' }),
  whetstone: S({ name: 'Whetstone', w: 1, h: 1, wt: 0.3, cat: 'tool', fix: 'weapon', desc: 'Restores an edge. Use it on any weapon you carry.' }),
  sewkit: S({ name: 'Sewing Kit', w: 1, h: 2, wt: 0.2, cat: 'tool', fix: 'cloth', desc: 'Mends any worn or carried gear: clothing, armour, bags and shields.' }),
  map: S({ name: 'Parchment Map', w: 1, h: 1, wt: 0.1, cat: 'map', desc: 'A surveyor\'s map of the march. Press M.', padDesc: 'A surveyor\'s map of the march. Open your journal (View) and turn to the Map tab with RB.' }),
  kingkey: S({ name: "King's Chamber Key", w: 1, h: 1, wt: 0.05, cat: 'key', rarity: 'relic', desc: 'A heavy gilded iron key bearing the royal crest. Opens the sealed door at the head of the castle undercroft.' }),
  dragonmap: S({ name: "King's War-Map", w: 1, h: 1, wt: 0.1, cat: 'map', rarity: 'relic', bossMap: true, desc: "A royal campaign chart inked in crimson. Read it to mark the Two-Headed Wyrm's lair and the Silk Wood on your map and compass." }),
  minemap: S({ name: "King's Second Map", w: 1, h: 1, wt: 0.1, cat: 'map', rarity: 'relic', mineMap: true, desc: "A sealed royal delve-chart recovered from the Wyrm's hoard. Read it to mark the Mountain Mineshafts and the Ossuary Sanctum on your map and compass." }),
  note_castle: S({ name: "Scout's Dispatch", w: 1, h: 1, wt: 0.05, cat: 'map', rarity: 'uncommon', noteKind: 'castle', desc: "A wax-sealed garrison dispatch left on a tabletop. Read it to mark a nearby Castle keep on your map and compass." }),
  note_miniboss: S({ name: "Bounty Rumour", w: 1, h: 1, wt: 0.05, cat: 'map', rarity: 'uncommon', noteKind: 'miniboss', desc: "A hurried notice warning of a dangerous quarry or warded watchtower nearby. Read it to mark the site on your map and compass." }),
  note_treasure: S({ name: "Smuggler's Note", w: 1, h: 1, wt: 0.05, cat: 'map', rarity: 'uncommon', noteKind: 'treasure', desc: "A crumpled charcoal sketch pointing to a tied stash hidden in the wilds. Read it to mark the cache on your map and compass." }),
  // ---------------- rings ----------------
  ring_iron: S({ name: 'Iron Band', w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'uncommon', fx: { armor: 8, poise: 10 }, desc: 'Hammered cold from horseshoe iron. Heavy on the finger, steady in a brawl.' }),
  ring_vitality: S({ name: 'Garnet Signet', w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'uncommon', fx: { maxHp: 20, healMul: 0.2 }, desc: 'A dark blood-red garnet set in worn gold. Keeps the pulse thick and stubborn.' }),
  ring_stamina: S({ name: 'Verdant Loop', w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'uncommon', fx: { maxSt: 25, stRegen: 0.2 }, desc: 'Braided bronze inlaid with pale jade. Old woodsmen wore these on three-day marches.' }),
  ring_swift: S({ name: 'Quicksilver Band', w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'rare', fx: { moveSpdMul: 0.1, dodgeStamMul: -0.15, iframeBonus: 0.08 }, desc: 'Bright silver etched with running hounds. Makes your footing lighter when blades swing.' }),
  ring_strength: S({ name: "Brawler's Signet", w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'uncommon', fx: { dmgMul: 0.12, poiseDmgMul: 0.15 }, desc: 'A thick brass knuckle-ring stamped with an anvil. Adds weight behind every blow.' }),
  ring_keen: S({ name: 'Hawk-Eye Band', w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'rare', fx: { critChance: 0.15, rangedDmgMul: 0.15 }, desc: "Silver filigree cradling an amber cat's-eye. Finds the seam between ribs and mail." }),
  ring_haste: S({ name: "Fencer's Loop", w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'rare', fx: { atkSpdMul: 0.12, atkStamMul: -0.12 }, desc: 'Feather-light fluted steel worn by tournament duellists. Quicker back to guard, lighter on the wrist.' }),
  ring_leech: S({ name: 'Bloodstone Ring', w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'relic', fx: { lifeSteal: 2.5, dmgMul: 0.06 }, desc: 'Blackened silver clutching a weeping crimson stone. It drinks warmth from every wound you open.' }),
  ring_shadow: S({ name: 'Nightwatch Ring', w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'rare', fx: { stealthMul: -0.3, noiseMul: -0.35, backstabMul: 0.25 }, desc: 'Soot-darkened pewter set with cut onyx. Mutes the tread and sharpens a knife from behind.' }),
  ring_pack: S({ name: "Mule's Brass Ring", w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'uncommon', fx: { maxSt: 15, stRegen: 0.15, wearMul: -0.25 }, desc: "Stamped by the drovers' guild. Keeps your legs tireless on long marches and spares straps and blades alike." }),
  ring_ember: S({ name: 'Cinder Band', w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'rare', fx: { fireRes: 0.35, lightRangeMul: 0.25, burnMul: 0.3 }, desc: 'Warm copper cradling a coal-bright ruby. Feeds your lantern flame and turns aside scorching heat.' }),
  ring_ward: S({ name: "Apothecary's Seal", w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'uncommon', fx: { bleedRes: 0.5, feverRes: 0.5, hpRegen: 0.35 }, desc: 'Engraved with rue and yarrow in tarnished silver. Slows the rot-fever and clots a weeping cut.' }),
  ring_marrow: S({ name: 'Signet of the Marrow Weaver', w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'relic', fx: { maxSt: 30, atkSpdMul: 0.15, lifeSteal: 3, poise: 20 }, desc: 'Carved bone bound in dark silver with a luminous amethyst eye. Quickens the sword-arm and knits torn flesh on every strike.' }),
  ring_widow: S({ name: "Widow's Eye Signet", w: 1, h: 1, wt: 0.05, cat: 'ring', rarity: 'relic', fx: { dmgMul: 0.16, critChance: 0.16, atkSpdMul: 0.12, feverRes: 0.35 }, desc: 'Blackened chitin cradling a pale venom-green spider-eye gem. Strikes with venomous precision.' }),
  ring_deepiron: S({ name: "Deep-Delver's Signet", w: 1, h: 1, wt: 0.06, cat: 'ring', rarity: 'relic', fx: { armor: 18, poise: 28, dmgMul: 0.14, poiseDmgMul: 0.25 }, desc: 'Heavy forged deep-iron band inlaid with warm amber ore. Roots your stance and lends crushing weight to every swing.' }),
  // ---------------- necklaces ----------------
  neck_cross: S({ name: 'Silver Reliquary Cross', w: 1, h: 1, wt: 0.12, cat: 'neck', rarity: 'uncommon', fx: { hpRegen: 0.6, feverRes: 0.6, healMul: 0.15 }, desc: 'A hollow abbey cross containing a pinch of blessed ash. Quietly mends flesh and wards off the rot.' }),
  neck_oak: S({ name: 'Heartwood Talisman', w: 1, h: 1, wt: 0.12, cat: 'neck', rarity: 'uncommon', fx: { maxHp: 30, armor: 10, poise: 15 }, desc: 'Carved from lightning-struck oak bound in bronze. Roots you like an old tree against a charge.' }),
  neck_wolf: S({ name: 'Wolf-Fang Torque', w: 1, h: 1, wt: 0.12, cat: 'neck', rarity: 'rare', fx: { dmgMul: 0.14, critChance: 0.1, moveSpdMul: 0.08 }, desc: "Twisted iron hung with pale grey-wolf fangs. Stirs a hunter's ferocity in the blood." }),
  neck_vamp: S({ name: 'Crimson Chalice Amulet', w: 1, h: 1, wt: 0.12, cat: 'neck', rarity: 'relic', fx: { killHeal: 10, maxHp: 15, lifeSteal: 2 }, desc: 'A miniature silver goblet filled with hardened scarlet resin. Every fallen foe restores a draught of strength.' }),
  neck_feather: S({ name: 'Gale-Feather Pendant', w: 1, h: 1, wt: 0.12, cat: 'neck', rarity: 'rare', fx: { fallRes: 0.55, moveSpdMul: 0.12, maxSt: 20, stRegen: 0.2 }, desc: 'A silver hawk-plume on a fine chain. Softens hard landings and keeps your stride tireless.' }),
  neck_bastion: S({ name: "Templar's Medallion", w: 1, h: 1, wt: 0.12, cat: 'neck', rarity: 'rare', fx: { armor: 16, poise: 25, blockStab: 22, wearMul: -0.25 }, desc: "A heavy gilded crest struck for the keep's shield-bearers. Turns heavy blows and preserves your steel." }),
  neck_lantern: S({ name: 'Sunstone Medallion', w: 1, h: 1, wt: 0.12, cat: 'neck', rarity: 'relic', fx: { lightRangeMul: 0.4, burnMul: 0.5, fireRes: 0.4, innateLight: 5.5 }, desc: 'A golden sunburst enclosing a lambent hearth-stone. Sheds a soft halo in the dark and bolsters every flame you carry.' }),
  neck_phantom: S({ name: 'Shroud Locket', w: 1, h: 1, wt: 0.12, cat: 'neck', rarity: 'relic', fx: { stealthMul: -0.35, noiseMul: -0.4, iframeBonus: 0.1, critChance: 0.12 }, desc: 'Cold blackened silver that never quite catches the light. Lets you slip past the dead like mist.' }),
  neck_hunter: S({ name: 'Stag-Horn Amulet', w: 1, h: 1, wt: 0.12, cat: 'neck', rarity: 'uncommon', fx: { rangedDmgMul: 0.22, rangedSpdMul: 0.18, critChance: 0.1 }, desc: 'Twin carved antler tines lashed in rawhide. Steadies the bow-arm and speeds the draw.' }),
  neck_fortune: S({ name: "Merchant's Guild Chain", w: 1, h: 1, wt: 0.12, cat: 'neck', rarity: 'rare', fx: { lootLuck: 0.4, lootCond: 0.2, moveSpdMul: 0.06 }, desc: 'Heavy gold links stamped with the harbour scales. Quickens a trader\'s stride and turns up finer wares.' }),
  neck_ossuary: S({ name: 'Heart of the Ossuary', w: 1, h: 1, wt: 0.14, cat: 'neck', rarity: 'relic', fx: { maxHp: 50, dmgMul: 0.22, critChance: 0.18, killHeal: 18, bleedRes: 0.50, feverRes: 0.50 }, desc: 'A miniature obsidian ribcage cradling a pulsing violet marrow-crystal. Drinks strength from every slain foe.' }),
  neck_gossamer: S({ name: 'Gossamer Fang Pendant', w: 1, h: 1, wt: 0.10, cat: 'neck', rarity: 'relic', fx: { maxSt: 35, stRegen: 0.25, moveSpdMul: 0.10, lifeSteal: 3.5, bleedRes: 0.40 }, desc: 'A gleaming spider-fang hung on braided pale silk. Lends tireless predator speed and drinks vigour from every wound.' }),
  neck_gloomstone: S({ name: 'Gloomstone Lantern Charm', w: 1, h: 1, wt: 0.14, cat: 'neck', rarity: 'relic', fx: { innateLight: 8.5, maxHp: 40, dmgMul: 0.16, armor: 14, fireRes: 0.45 }, desc: 'A caged sliver of radiant deep-seam crystal. Bathes the darkest caverns in steady light and steels the wearer against fire and blows.' }),
};
for (const k in ITEMS) ITEMS[k].key = k;
// the Warden's greatsword is a two-hander too: right hand up under the guard, left hand at the pommel
Object.assign(ITEMS.wardblade, { style: 'great', two: true, hold: 0.21, grip: 0.0, guard: [0.65, 38] });
// hold: where the fist closes on each held thing, metres up the model from its origin (the fist is about 0.1 m wide):
// a sword's hand up under the guard, a haft's near its end, a torch's below the pitch
const HOLD = { dagger: 0.03, knife: 0.03, sword: 0.055, falchion: 0.045, longsword: 0.165, cleaver: -0.02, morningstar: -0.05, flail: -0.03, warpick: -0.04, zweihander: -0.06, estoc: -0.07, torch: 0.04 };
for (const k in HOLD) ITEMS[k].hold ??= HOLD[k];
export const SLOTS = ['head', 'body', 'legs', 'feet', 'cloak', 'back', 'neck', 'ring1', 'ring2', 'main', 'off', 'main2', 'off2'];
export const slotFor = (d) => (d.cat === 'weapon' ? 'main' : d.cat === 'shield' || d.cat === 'torch' || d.cat === 'ammo' ? 'off' : d.cat === 'ring' ? 'ring1' : d.cat === 'neck' ? 'neck' : SLOTS.includes(d.cat) ? d.cat : null);
export function canEquipIn(d, slot) {
  if (!d || !slot) return false;
  if (d.cat === 'ring') return slot === 'ring1' || slot === 'ring2';
  if (d.cat === 'neck') return slot === 'neck';
  const want = slotFor(d);
  return !!want && (want === slot || want + '2' === slot);
}
export function defaultSlotFor(d, eq) {
  if (!d) return null;
  if (d.cat === 'ring') return eq && !eq.ring1 ? 'ring1' : eq && !eq.ring2 ? 'ring2' : 'ring1';
  return slotFor(d);
}

// ---------------- instances and grid logic ----------------
let uid = 1;
export const setUid = (n) => { if (Number.isFinite(n)) uid = Math.max(uid, Math.floor(n)); };
export function mkItem(t, o = {}) {
  const d = ITEMS[t];
  const it = { id: uid++, t, cond: o.cond ?? 100, x: 0, y: 0, rot: false };
  if (d.stack) it.q = o.q ?? 1;
  if (d.cap) it.liq = o.liq ?? 0;
  if (d.cargo) it.cargo = { w: d.cargo[0], h: d.cargo[1], items: [] };
  if (d.cat === 'torch') it.fuel = o.fuel ?? 1;
  return it;
}
// items that no longer exist, worn or carried in older saves, become these
export const RENAMED = { raggedcloak: 'woolcloak' };
export function migrateItems(o) {
  if (!o || typeof o !== 'object') return o;
  if (Array.isArray(o)) { for (const x of o) migrateItems(x); return o; }
  if (typeof o.t === 'string' && RENAMED[o.t]) { o.t = RENAMED[o.t]; const d = ITEMS[o.t]; if (d.cargo && !o.cargo) o.cargo = { w: d.cargo[0], h: d.cargo[1], items: [] }; }
  for (const k in o) if (o[k] && typeof o[k] === 'object') migrateItems(o[k]);
  return o;
}
export const dims = (it) => { const d = ITEMS[it.t]; return it.rot ? [d.h, d.w] : [d.w, d.h]; };
export function fits(cont, it, x, y, rot) {
  if (cont === it.cargo) return false;
  const d = ITEMS[it.t], w = rot ? d.h : d.w, h = rot ? d.w : d.h;
  if (x < 0 || y < 0 || x + w > cont.w || y + h > cont.h) return false;
  for (const o of cont.items) { if (o === it) continue; const [ow, oh] = dims(o); if (x < o.x + ow && x + w > o.x && y < o.y + oh && y + h > o.y) return false; }
  return true;
}
export function findSpot(cont, it) {
  const d = ITEMS[it.t];
  for (const rot of d.w === d.h ? [false] : [false, true]) for (let y = 0; y < cont.h; y++) for (let x = 0; x < cont.w; x++) if (fits(cont, it, x, y, rot)) return { x, y, rot };
  return null;
}
export function addTo(cont, it) {
  const d = ITEMS[it.t];
  if (d.stack) for (const o of cont.items) if (o.t === it.t && o !== it && o.q < d.stack) { const m = Math.min(d.stack - o.q, it.q); o.q += m; it.q -= m; if (it.q <= 0) return true; }
  const s = findSpot(cont, it); if (!s) return false;
  it.x = s.x; it.y = s.y; it.rot = s.rot; cont.items.push(it); return true;
}
export function itemWeight(it) {
  const d = ITEMS[it.t]; let w = d.wt * (d.stack ? it.q : 1);
  if (it.liq) w += it.liq / 100;
  if (it.cargo) for (const o of it.cargo.items) w += itemWeight(o);
  return w;
}
export function condName(c) { return c >= 75 ? ['Pristine', '#d8d0bc'] : c >= 50 ? ['Worn', '#d9c77a'] : c >= 28 ? ['Damaged', '#d9963f'] : c > 0 ? ['Badly damaged', '#cc4d33'] : ['Ruined', '#7a2a22']; }

// ---------------- loot ----------------
const LOOT = {
  house: [['firewood', 2], ['throwknife', 1], ['apple', 8], ['turnip', 5], ['bread', 6], ['cheese', 2], ['pork', 2], ['rag', 8], ['bandage', 2], ['waterskin', 5], ['ale', 4], ['torch', 5], ['knife', 3], ['hatchet', 2], ['club', 3], ['coif', 2], ['hood', 3], ['tunic', 2], ['hose', 2], ['turnshoes', 2], ['satchel', 2], ['whetstone', 2], ['sewkit', 2], ['map', 0.4], ['note_castle', 0.18], ['note_miniboss', 0.2], ['note_treasure', 0.22], ['mushroom', 2]],
  clothes: [['tunic', 6], ['hose', 6], ['coif', 4], ['hood', 4], ['beret', 2], ['wimple', 2], ['straw', 2], ['turnshoes', 5], ['boots', 3], ['robe', 2], ['satchel', 3], ['rag', 6], ['gambeson', 1], ['jerkin', 1], ['leathercap', 2], ['sewkit', 2], ['ridingboots', 1]],
  tavern: [['ale', 10], ['bread', 6], ['cheese', 4], ['pork', 4], ['fish', 4], ['waterskin', 4], ['dagger', 2], ['knife', 2], ['satchel', 2], ['rag', 4], ['map', 0.75], ['note_castle', 0.35], ['note_miniboss', 0.45], ['note_treasure', 0.45], ['torch', 3]],
  food: [['apple', 8], ['turnip', 6], ['bread', 6], ['cheese', 4], ['pork', 4], ['fish', 4], ['berries', 3], ['ale', 3], ['waterskin', 2]],
  market: [['arrow', 2], ['satchel', 3], ['tunic', 3], ['hose', 3], ['boots', 2], ['knife', 3], ['hatchet', 2], ['waterskin', 4], ['rag', 4], ['torch', 3], ['whetstone', 2], ['sewkit', 2], ['pack', 1], ['apple', 3]],
  farm: [['straw', 3], ['feather', 2], ['firewood', 3], ['pitchfork', 5], ['woodaxe', 3], ['hatchet', 4], ['apple', 8], ['turnip', 8], ['cheese', 3], ['bread', 4], ['waterskin', 5], ['rag', 6], ['boots', 2], ['pack', 2], ['satchel', 2], ['hood', 2], ['torch', 4], ['knife', 3], ['club', 3]],
  smith: [['throwknife', 3], ['bolt', 2], ['knife', 3], ['dagger', 2], ['hatchet', 4], ['woodaxe', 2], ['sword', 3], ['falchion', 2], ['mace', 3], ['buckler', 3], ['roundshield', 1.5], ['kettlehat', 1.5], ['whetstone', 6], ['leathercap', 3.5], ['jerkin', 3], ['gambeson', 2], ['chausses', 2.5], ['boots', 2], ['smithhammer', 1.4]],
  military: [['crossbow', 2], ['bolt', 4], ['arrow', 3], ['shortbow', 1], ['spear', 5], ['sword', 4], ['mace', 3], ['roundshield', 3], ['buckler', 3], ['gambeson', 4], ['jerkin', 3], ['mail', 1], ['kettlehat', 4], ['leathercap', 3], ['chausses', 3], ['boots', 4], ['bandage', 6], ['rag', 5], ['pack', 2], ['waterskin', 3], ['bread', 3], ['torch', 3], ['whetstone', 3]],
  armory: [['warbow', 2], ['crossbow', 3], ['bolt', 4], ['arrow', 4], ['longsword', 4], ['hammer', 4], ['sword', 3], ['spear', 3], ['heater', 2], ['roundshield', 3], ['mail', 3], ['mailchausses', 3], ['greathelm', 2], ['kettlehat', 3], ['gambeson', 3], ['frame', 2], ['bandage', 4]],
  church: [['robe', 5], ['herbs', 6], ['poultice', 5], ['bandage', 6], ['wine', 4], ['bread', 4], ['torch', 4], ['rag', 4], ['hood', 3], ['wimple', 3]],
  grave: [['rag', 6], ['dagger', 3], ['herbs', 3], ['torch', 2], ['coif', 2], ['mushroom', 4], ['poultice', 2]],
  crypt: [['falchion', 3], ['longsword', 2], ['kettlehat', 2], ['herbs', 4], ['poultice', 3], ['mail', 1]],
  wood: [['shortbow', 2], ['arrow', 4], ['firewood', 4], ['woodaxe', 5], ['hatchet', 5], ['knife', 4], ['spear', 3], ['jerkin', 3], ['chausses', 2], ['pack', 3], ['fish', 4], ['pork', 3], ['waterskin', 4], ['torch', 4], ['boots', 3], ['berries', 3], ['mushroom', 3]],
  hunt: [['shortbow', 5], ['arrow', 9], ['shafts', 3], ['arrowhead', 2], ['feather', 3], ['antler', 1], ['pelt', 1], ['knife', 3], ['throwknife', 3], ['jerkin', 2], ['hood', 3], ['boots', 2], ['waterskin', 3], ['fish', 2], ['pork', 2], ['firewood', 3], ['chausses', 1]],
  shrine: [['rag', 5], ['herbs', 4], ['bread', 3], ['apple', 3], ['wine', 2]],
  zombie: [['rag', 10], ['apple', 3], ['bread', 2], ['bandage', 1], ['turnip', 2], ['knife', 1], ['mushroom', 2], ['waterskin', 1]],
  zguard: [['bolt', 1], ['arrow', 1], ['rag', 5], ['sword', 2], ['spear', 2], ['mace', 1], ['kettlehat', 2], ['gambeson', 1], ['bandage', 3], ['buckler', 1]],
  zmonk: [['herbs', 3], ['robe', 2], ['bandage', 2], ['wine', 2], ['poultice', 2], ['rag', 4]],
  mine: [['pickaxe', 3], ['shovel', 3], ['torch', 3], ['candle', 4], ['candlelantern', 2.2], ['oillantern', 1.6], ['oil', 3.5], ['whetstone', 2.5], ['herbs', 2.5], ['bandage', 2.5], ['ale', 2], ['bread', 2], ['cheese', 2], ['hammer', 1.5], ['warpick', 1.5], ['hatchet', 1.5], ['ring_pack', 1], ['ring_ember', 0.8], ['ring_iron', 1], ['neck_oak', 0.7]],
  dungeon: [
    ['chainshirt', 2.4], ['mailcoif', 2.2], ['mail', 2.0], ['mailchausses', 2.0],
    ['lightplate', 2.2], ['lightgreaves', 2.2], ['barbute', 2.0], ['sallet', 1.7], ['bascinet', 1.4],
    ['heavyplate', 1.1], ['heavygreaves', 1.2], ['sabatons', 1.4], ['heater', 1.6],
    ['knightblade', 1.5], ['bastardsword', 1.3], ['beccorbin', 1.2], ['steelhalberd', 1.2],
    ['greathammer', 1.1], ['beardedaxe', 1.0], ['greatflail', 1.0], ['recurvebow', 1.1], ['executioner', 0.7], ['arbalest', 0.75],
    ['ring_swift', 0.7], ['ring_keen', 0.7], ['ring_haste', 0.75], ['ring_shadow', 0.65], ['ring_ember', 0.75], ['ring_leech', 0.55],
    ['neck_wolf', 0.65], ['neck_feather', 0.6], ['neck_bastion', 0.85], ['neck_lantern', 0.65], ['neck_vamp', 0.55], ['neck_phantom', 0.55],
    ['oillantern', 2.0], ['oil', 2.6], ['herbs', 3.0], ['poultice', 2.4], ['bandage', 3.0], ['wine', 2.4],
    ['whetstone', 2.2], ['sewkit', 1.8], ['bolt', 2.5], ['arrow', 2.5], ['cheese', 1.8], ['pork', 1.8],
  ],
  silkwood: [
    ['chitinplate', 2.1], ['chitinhelm', 2.0], ['chitingreaves', 2.1], ['chitinboots', 2.0], ['chitinshield', 1.7], ['silkcloak', 0.9],
    ['weaverglaive', 1.8], ['chitinmaul', 1.7], ['silkbow', 1.3], ['widowfang', 0.65],
    ['ring_widow', 0.95], ['neck_gossamer', 0.90], ['ring_swift', 0.7], ['ring_keen', 0.7], ['ring_leech', 0.65], ['neck_phantom', 0.65],
    ['oillantern', 1.8], ['oil', 2.8], ['poultice', 3.6], ['herbs', 3.4], ['bandage', 3.6], ['wine', 2.4],
    ['whetstone', 2.4], ['sewkit', 2.2], ['arrow', 3.2], ['bolt', 2.4],
  ],
  mineshaft: [
    ['deepplate', 1.9], ['deephelm', 1.9], ['deepgreaves', 2.1], ['deepboots', 2.0], ['veinshield', 1.6],
    ['blackveinaxe', 1.6], ['gloomflail', 1.8], ['deepshalepike', 1.8], ['arbalest', 1.3],
    ['ring_deepiron', 1.0], ['neck_gloomstone', 0.95], ['ring_ember', 0.8], ['ring_leech', 0.75], ['neck_bastion', 0.8], ['neck_vamp', 0.75],
    ['oillantern', 2.2], ['oil', 3.6], ['poultice', 3.4], ['herbs', 3.4], ['bandage', 3.4], ['wine', 2.6],
    ['whetstone', 2.8], ['sewkit', 2.2], ['bolt', 2.8], ['arrow', 2.4],
  ],
  deepcave: [
    ['deepplate', 2.4], ['deephelm', 2.3], ['deepgreaves', 2.3], ['deepboots', 2.2], ['veinshield', 2.0],
    ['blackveinaxe', 2.1], ['gloomflail', 2.0], ['deepshalepike', 2.1], ['arbalest', 1.5], ['silkbow', 0.8],
    ['ring_deepiron', 1.25], ['neck_gloomstone', 1.2], ['ring_widow', 0.75], ['neck_gossamer', 0.75], ['ring_leech', 0.85],
    ['oillantern', 2.0], ['oil', 3.2], ['poultice', 3.6], ['herbs', 3.6], ['bandage', 3.6], ['wine', 2.8],
    ['whetstone', 2.8], ['sewkit', 2.4], ['bolt', 2.8],
  ],
  // hidden wilderness treasure stashes: blacksmith & watchtower tier gear with high durability rolls
  treasure: [
    ['sword', 3.2], ['falchion', 2.8], ['messer', 2.6], ['mace', 2.6], ['hammer', 2.2], ['longsword', 2.2],
    ['morningstar', 2.0], ['flail', 1.8], ['warpick', 1.8], ['halberd', 1.8], ['glaive', 1.6], ['boarspear', 1.6],
    ['daneaxe', 1.5], ['shortbow', 1.8], ['warbow', 1.4], ['crossbow', 1.6], ['dagger', 2.0], ['pickaxe', 1.6],
    ['buckler', 2.0], ['roundshield', 2.4], ['heater', 1.6],
    ['kettlehat', 2.4], ['leathercap', 2.2], ['mailcoif', 1.6], ['gambeson', 2.4], ['jerkin', 2.2],
    ['mail', 1.8], ['chainshirt', 1.6], ['chausses', 2.2], ['mailchausses', 1.5], ['boots', 2.0], ['ridingboots', 1.8],
    ['woolcloak', 1.2], ['oilcloak', 1.4], ['hoodedcloak', 1.4], ['furcloak', 1.0], ['haversack', 1.4], ['knapsack', 1.2],
    ['ring_iron', 1.1], ['ring_vitality', 1.1], ['ring_stamina', 1.0], ['ring_strength', 1.0], ['ring_pack', 1.1], ['ring_ward', 1.0],
    ['neck_oak', 0.9], ['neck_hunter', 0.9], ['neck_fortune', 0.8], ['neck_cross', 0.9],
    ['candlelantern', 1.8], ['oillantern', 1.5], ['oil', 2.4], ['whetstone', 3.2], ['sewkit', 2.6],
    ['herbs', 2.4], ['poultice', 1.8], ['bandage', 2.6], ['wine', 2.0], ['arrow', 2.2], ['bolt', 2.0],
  ],
};
// the newer arms, spread through the places they belong (kitchens, farms, watch-houses, armouries, crypts)
const MORE = {
  house: [['cleaver', 2], ['quarterstaff', 1]], tavern: [['cleaver', 2], ['messer', 1], ['quarterstaff', 1]], food: [['cleaver', 1]],
  market: [['cleaver', 2], ['messer', 2], ['quarterstaff', 2]], farm: [['warscythe', 3], ['quarterstaff', 2], ['cleaver', 1], ['pickaxe', 1.5], ['shovel', 1.5]],
  smith: [['messer', 3], ['cleaver', 3], ['pickaxe', 2.5], ['shovel', 2.5]],
  military: [['halberd', 3], ['glaive', 2], ['messer', 2], ['morningstar', 2], ['javelin', 3], ['boarspear', 1], ['flail', 1]],
  armory: [['zweihander', 2], ['estoc', 2], ['poleaxe', 3], ['halberd', 2], ['warpick', 2], ['flail', 2], ['morningstar', 2], ['daneaxe', 1]],
  church: [['quarterstaff', 2], ['morningstar', 1]], grave: [['messer', 1], ['cleaver', 1]],
  crypt: [['estoc', 2], ['zweihander', 1], ['morningstar', 2], ['flail', 2], ['poleaxe', 1], ['daneaxe', 1]],
  wood: [['boarspear', 3], ['quarterstaff', 2], ['javelin', 2], ['pickaxe', 1.5], ['shovel', 1.5]], hunt: [['boarspear', 4], ['javelin', 4]],
  zombie: [['cleaver', 0.6]], zguard: [['halberd', 1], ['glaive', 0.6], ['messer', 1], ['morningstar', 0.6], ['javelin', 1]],
};
for (const k in MORE) LOOT[k].push(...MORE[k]);
// bags and cloaks: small bags anywhere, the big ones where traders and travellers kept them (markets, inns, town wardrobes),
// soldiers' packs in watch-houses; plain cloaks in houses and wardrobes, the noble's mantle rarely, in the town and the castle
const GEAR = {
  house: [['shoulderbag', 2], ['haversack', 0.6], ['woolcloak', 1.4], ['wrapcloak', 0.8], ['hoodedcloak', 0.5]],
  clothes: [['shoulderbag', 2], ['haversack', 0.8], ['pedlar', 0.4], ['woolcloak', 3.4], ['wrapcloak', 2.0], ['hoodedcloak', 1.6], ['oilcloak', 1], ['furcloak', 0.8], ['noblecloak', 0.35]],
  tavern: [['shoulderbag', 2], ['haversack', 1], ['knapsack', 0.8], ['pedlar', 0.6], ['porterframe', 0.3], ['woolcloak', 1.2], ['wrapcloak', 1.0], ['oilcloak', 1], ['hoodedcloak', 0.8]],
  market: [['shoulderbag', 2], ['haversack', 1.5], ['knapsack', 1.2], ['frame', 0.8], ['basket', 1.4], ['pedlar', 1.2], ['porterframe', 0.8], ['greatpack', 0.6], ['woolcloak', 1], ['wrapcloak', 1.0], ['oilcloak', 1], ['furcloak', 0.6], ['noblecloak', 0.25]],
  food: [['basket', 1], ['shoulderbag', 0.6]],
  farm: [['shoulderbag', 1], ['haversack', 1], ['basket', 2.5], ['frame', 0.8], ['oilcloak', 1], ['woolcloak', 0.8], ['wrapcloak', 0.6]],
  military: [['haversack', 3], ['knapsack', 1.5], ['woolcloak', 1.5], ['oilcloak', 1], ['furcloak', 0.5], ['noblecloak', 0.15]],
  armory: [['knapsack', 1], ['greatpack', 0.4], ['furcloak', 0.6], ['noblecloak', 0.3]],
  church: [['shoulderbag', 1], ['hoodedcloak', 2], ['woolcloak', 0.8]],
  grave: [['woolcloak', 0.6], ['hoodedcloak', 0.5], ['shoulderbag', 0.5]],
  crypt: [['noblecloak', 0.6], ['hoodedcloak', 0.6], ['furcloak', 0.4]],
  wood: [['haversack', 1.5], ['knapsack', 1.5], ['frame', 1], ['oilcloak', 1], ['wrapcloak', 0.8], ['hoodedcloak', 0.8], ['furcloak', 0.6]],
  hunt: [['haversack', 2], ['knapsack', 1.2], ['hoodedcloak', 1], ['furcloak', 1], ['wrapcloak', 0.8], ['oilcloak', 0.8]],
  zombie: [['shoulderbag', 0.3]], zmonk: [['hoodedcloak', 1]], zguard: [['haversack', 0.6], ['woolcloak', 0.4]],
};
for (const k in GEAR) LOOT[k].push(...GEAR[k]);
// light sources and lamp oil: tallow candles in homes, churches and shrines; lanterns in inns, markets, watch-houses and smithies
const LIGHTS = {
  house: [['candle', 5], ['candlelantern', 1.2], ['oil', 0.8]],
  tavern: [['candle', 4], ['candlelantern', 1.5], ['oillantern', 0.6], ['oil', 1.2]],
  market: [['candle', 3], ['candlelantern', 1.6], ['oillantern', 1.0], ['oil', 2.0]],
  farm: [['candle', 3], ['candlelantern', 1.0], ['oil', 0.8]],
  smith: [['oillantern', 1.0], ['oil', 1.5], ['candlelantern', 0.8]],
  military: [['candlelantern', 1.4], ['oillantern', 0.8], ['oil', 1.2]],
  armory: [['oillantern', 1.2], ['oil', 1.4]],
  church: [['candle', 7], ['candlelantern', 2.0]],
  grave: [['candle', 4], ['candlelantern', 0.8]],
  crypt: [['candle', 3], ['candlelantern', 1.2], ['oillantern', 0.8], ['oil', 0.8]],
  wood: [['candle', 2], ['oil', 0.8]],
  shrine: [['candle', 6]],
  zombie: [['candle', 2]],
  zguard: [['candlelantern', 0.8], ['oil', 0.6]],
  zmonk: [['candle', 4], ['candlelantern', 0.8]],
};
for (const k in LIGHTS) LOOT[k].push(...LIGHTS[k]);
// rings and necklaces: heirlooms in homes and markets, relics in churches, shrines, graves and crypts, signets on watchmen and hunters
const JEWELRY = {
  house: [['ring_iron', 0.6], ['ring_vitality', 0.55], ['ring_stamina', 0.5], ['ring_pack', 0.55], ['ring_ward', 0.45], ['ring_shadow', 0.2], ['neck_oak', 0.35], ['neck_hunter', 0.25], ['neck_fortune', 0.18]],
  market: [['ring_pack', 0.75], ['ring_stamina', 0.45], ['ring_swift', 0.35], ['ring_ember', 0.3], ['neck_fortune', 0.55], ['neck_feather', 0.35], ['neck_hunter', 0.3]],
  tavern: [['ring_strength', 0.6], ['ring_vitality', 0.45], ['ring_pack', 0.45], ['ring_swift', 0.35], ['ring_shadow', 0.35], ['neck_fortune', 0.3]],
  church: [['ring_ward', 0.9], ['ring_vitality', 0.65], ['ring_ember', 0.45], ['neck_cross', 1.2], ['neck_lantern', 0.35]],
  shrine: [['ring_ward', 0.55], ['ring_stamina', 0.45], ['ring_ember', 0.4], ['ring_leech', 0.15], ['neck_cross', 0.7], ['neck_oak', 0.6], ['neck_feather', 0.35], ['neck_lantern', 0.3]],
  grave: [['ring_vitality', 0.5], ['ring_shadow', 0.45], ['ring_leech', 0.22], ['neck_cross', 0.5], ['neck_oak', 0.45], ['neck_wolf', 0.3], ['neck_vamp', 0.2], ['neck_phantom', 0.22]],
  crypt: [['ring_swift', 0.5], ['ring_keen', 0.5], ['ring_haste', 0.55], ['ring_shadow', 0.55], ['ring_ember', 0.5], ['ring_leech', 0.48], ['neck_wolf', 0.45], ['neck_feather', 0.4], ['neck_bastion', 0.55], ['neck_fortune', 0.35], ['neck_vamp', 0.42], ['neck_lantern', 0.42], ['neck_phantom', 0.45]],
  military: [['ring_iron', 0.8], ['ring_strength', 0.65], ['ring_keen', 0.45], ['ring_haste', 0.45], ['neck_bastion', 0.55], ['neck_wolf', 0.3]],
  armory: [['ring_iron', 0.7], ['ring_strength', 0.65], ['ring_keen', 0.55], ['ring_haste', 0.65], ['neck_bastion', 0.85]],
  hunt: [['ring_stamina', 0.65], ['ring_swift', 0.45], ['ring_keen', 0.6], ['neck_hunter', 0.85], ['neck_wolf', 0.45], ['neck_oak', 0.45], ['neck_feather', 0.4]],
  zombie: [['ring_vitality', 0.28], ['ring_pack', 0.28], ['ring_iron', 0.22]],
  zguard: [['ring_iron', 0.38], ['ring_strength', 0.32], ['ring_haste', 0.22], ['neck_bastion', 0.22]],
  zmonk: [['ring_ward', 0.48], ['neck_cross', 0.58], ['ring_ember', 0.18]],
};
for (const k in JEWELRY) LOOT[k].push(...JEWELRY[k]);
// upgraded late-game rare & relic arms (trollclub stays exclusive to Bridge Trolls; kept out of common town smithies)
const UPGRADED = {
  armory: [['knightblade', 0.9], ['bastardsword', 0.85], ['beccorbin', 0.8], ['steelhalberd', 0.85], ['greathammer', 0.75], ['beardedaxe', 0.65], ['greatflail', 0.65], ['recurvebow', 0.7], ['executioner', 0.45], ['arbalest', 0.5]],
  crypt: [['executioner', 0.55], ['bastardsword', 0.7], ['greatflail', 0.75], ['beardedaxe', 0.7], ['greathammer', 0.6], ['beccorbin', 0.55], ['knightblade', 0.5], ['arbalest', 0.35]],
  shrine: [['knightblade', 0.45], ['steelhalberd', 0.4], ['recurvebow', 0.45], ['executioner', 0.25], ['arbalest', 0.25]],
  military: [['knightblade', 0.45], ['steelhalberd', 0.45], ['beccorbin', 0.4], ['recurvebow', 0.4], ['bastardsword', 0.35], ['arbalest', 0.25]],
};
for (const k in UPGRADED) LOOT[k].push(...UPGRADED[k]);
// chainmail, light plate, heavy plate & knightly helmets across armouries, crypts & watch-houses (not common town smithies)
const ARMOR_LOOT = {
  armory: [['mailcoif', 2.0], ['chainshirt', 2.2], ['lightplate', 1.9], ['lightgreaves', 2.0], ['barbute', 1.8], ['sallet', 1.4], ['bascinet', 1.2], ['heavyplate', 0.9], ['heavygreaves', 1.0], ['sabatons', 1.2]],
  crypt: [['mailcoif', 1.5], ['chainshirt', 1.6], ['lightplate', 1.4], ['lightgreaves', 1.4], ['barbute', 1.4], ['sallet', 1.2], ['bascinet', 1.1], ['heavyplate', 0.8], ['heavygreaves', 0.9], ['sabatons', 1.0]],
  military: [['mailcoif', 2.2], ['chainshirt', 2.4], ['lightplate', 1.1], ['lightgreaves', 1.2], ['barbute', 1.3], ['sallet', 0.7], ['bascinet', 0.5], ['heavyplate', 0.3], ['heavygreaves', 0.35], ['sabatons', 0.45]],
};
for (const k in ARMOR_LOOT) LOOT[k].push(...ARMOR_LOOT[k]);
function rollCond(r, high = false) {
  let c;
  if (high) {
    c = 84 + r() * 16;
  } else {
    const k = r();
    c = k < 0.25 ? 78 + r() * 22 : k < 0.65 ? 52 + r() * 24 : k < 0.93 ? 30 + r() * 20 : 8 + r() * 20;
  }
  const b = G.bonuses ? G.bonuses() : null;
  if (b && b.lootCond) c = Math.min(100, c + Math.round(100 * b.lootCond));
  return c;
}
export function rollItem(table, r) {
  const L = LOOT[table] || LOOT.house; let tot = 0; for (const [, w] of L) tot += w;
  let k = r() * tot; let t = L[0][0]; for (const [n, w] of L) { k -= w; if (k <= 0) { t = n; break; } }
  const d = ITEMS[t];
  const noCond = ['food', 'med', 'map', 'drink', 'ammo', 'thrown', 'craft', 'ring', 'neck', 'key', 'torch'].includes(d.cat) || d.fuelFor;
  const isTreasure = table === 'treasure';
  const it = mkItem(t, { cond: noCond ? 100 : rollCond(r, isTreasure), q: d.cat === 'ammo' || (d.cat === 'craft' && d.stack) ? 4 + Math.floor(r() * 9) : t === 'oil' ? 1 + Math.floor(r() * 2) : d.stack ? 1 + Math.floor(r() * Math.min(3, d.stack)) : undefined, liq: d.cap ? (r() < 0.5 ? Math.floor(r() * 4) * 25 : 0) : undefined });
  if (d.cat === 'torch') it.fuel = isTreasure ? 0.72 + r() * 0.28 : d.refill ? 0.2 + r() * 0.8 : 0.4 + r() * 0.6;
  return it;
}
const COUNTS = { chest: [1, 4], crate: [1, 3], barrel: [0, 2], wardrobe: [1, 3], sack: [1, 2], shelf: [1, 3], rack: [1, 3], coffin: [1, 3], box: [0, 2] };
export function fillContainer(c) {
  if (c.items) return;
  const r = rng(c.seed); c.items = [];
  const [a, b] = COUNTS[c.kind] || [1, 3];
  const bn = G.bonuses ? G.bonuses() : null;
  const luck = bn ? bn.lootLuck || 0 : 0;
  const emptyP = 0.18 * Math.max(0.25, 1 - luck);
  let n = r() < emptyP ? 0 : a + Math.floor(r() * (b - a + 1));
  if (luck > 0 && r() < luck) n++;
  const cont = { w: c.w, h: c.h, items: c.items };
  for (let i = 0; i < n; i++) addTo(cont, rollItem(c.table, r));
}

// ---------------- 3D models ----------------
const ROPE_C = [0.6, 0.52, 0.36, 1], STEEL = [0.72, 0.74, 0.78, 1], RUST = [0.58, 0.48, 0.4, 1], IRON = [0.32, 0.32, 0.35, 1], WOOD = [0.5, 0.36, 0.22, 1], DWOOD = [0.32, 0.22, 0.14, 1], LEATH = [0.3, 0.2, 0.12, 1];
const geoCache = {};
function build(fn) { const b = new Builder(1e6); fn(b); return b.one('white'); }
// pick a surface from the colour: steel and iron get the metal layer, browns get wood, the rest stays plain
let CUR_CAT = '';
const CLOTH = new Set(['body', 'legs', 'feet', 'back', 'cargo', 'bag', 'head', 'cloak']);
function matFor(c) {
  const [r, g, b] = c, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx - mn < 0.09 && mx > 0.28) return 'metal';
  if (CLOTH.has(CUR_CAT)) return 'linen';
  if (r > g && g > b && r - b > 0.12 && mx < 0.6) return 'darkwood';
  return 'white';
}
const tintFor = (m, c) => { const k = m === 'metal' ? 1.35 : m === 'darkwood' ? 2.3 : m === 'linen' ? 1.15 : 1; return m === 'white' ? c : [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k), 1]; };
const bx = (b, x, y, z, sx, sy, sz, col, ry = 0) => { const m = matFor(col); b.box(m, x, y, z, sx, sy, sz, ry, { col: tintFor(m, col), seg: 9, uvs: m === 'white' ? 9 : 0.5 }); };
const cylZ = (b, x, y, z, r, len, col, sides = 8, r2) => { const m = new THREE.Matrix4().makeRotationX(Math.PI / 2); m.setPosition(x, y, z); const mt = matFor(col); b.geo(mt, new THREE.CylinderGeometry(r2 ?? r, r, len, Math.max(sides, 8)), m, tintFor(mt, col)); };
const ball = (b, x, y, z, r, col, sx = 1, sy = 1, sz = 1) => b.geo('white', new THREE.IcosahedronGeometry(r, 1), new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(x, y, z), col);
const ASH = [0.56, 0.43, 0.28, 1];
// a flat plate cut to an outline in the x-z plane ([x, z] pairs), t thick across y; blades, axe bits and beaks
function plate(b, pts, t, col, hole) {
  const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  if (hole) sh.holes.push(new THREE.Path(hole.map(([x, z]) => new THREE.Vector2(x, z))));
  const g = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false, curveSegments: 1 }); g.userData.flat = true;
  const mt = matFor(col); b.geo(mt, g, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, t / 2, 0), tintFor(mt, col));
}
// the inside of a shell: the same surface wound the other way, its normals turned in
function flipGeo(g) {
  const n = g.index ? g.toNonIndexed() : g; const P = n.attributes.position.array, N = n.attributes.normal.array, U = n.attributes.uv?.array;
  for (let i = 0; i < P.length / 3; i += 3) for (let k = 0; k < 3; k++) {
    let t = P[(i + 1) * 3 + k]; P[(i + 1) * 3 + k] = P[(i + 2) * 3 + k]; P[(i + 2) * 3 + k] = t;
    t = N[(i + 1) * 3 + k]; N[(i + 1) * 3 + k] = N[(i + 2) * 3 + k]; N[(i + 2) * 3 + k] = t;
    if (U && k < 2) { t = U[(i + 1) * 2 + k]; U[(i + 1) * 2 + k] = U[(i + 2) * 2 + k]; U[(i + 2) * 2 + k] = t; }
  }
  for (let i = 0; i < N.length; i++) N[i] = -N[i];
  return n;
}
// a tapered rod along z (a 4-sided one is a diamond-section spike)
function rod(b, z0, z1, r0, r1, col, sides = 8, x = 0, y = 0) {
  const g = new THREE.CylinderGeometry(r1, r0, z1 - z0, sides); g.rotateX(Math.PI / 2); if (sides < 6) g.userData.flat = true;
  const mt = matFor(col); b.geo(mt, g, new THREE.Matrix4().setPosition(x, y, (z0 + z1) / 2), tintFor(mt, col));
}
const _up = new THREE.Vector3(0, 1, 0);
function spike(b, x, y, z, dx, dy, dz, len, r, col) {
  const g = new THREE.ConeGeometry(r, len, 5); g.translate(0, len / 2, 0); g.userData.flat = true;
  const q = new THREE.Quaternion().setFromUnitVectors(_up, new THREE.Vector3(dx, dy, dz).normalize()), mt = matFor(col);
  b.geo(mt, g, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)), tintFor(mt, col));
}
// a spiked iron ball with a forged shackle loop at -z so it meets the chain cleanly
const SPIKES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0.6, 0.6, -0.5], [-0.6, -0.6, -0.5], [0.6, -0.6, 0.5], [-0.6, 0.6, 0.5]];
function spikedBall(b, x, y, z, r) {
  ball(b, x, y, z, r, [0.34, 0.35, 0.38, 1]);
  b.geo('metal', new THREE.TorusGeometry(r * 0.34, r * 0.1, 5, 10), new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x, y, z - r * 0.95), tintFor('metal', IRON));
  for (const a of SPIKES) spike(b, x + a[0] * r * 0.78, y + a[1] * r * 0.78, z + a[2] * r * 0.78, a[0], a[1], a[2], r * 0.95, r * 0.25, STEEL);
}
// chain links through points in the x-z plane, every other one turned edge-on
function chain(b, pts) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], d = new THREE.Vector3(x1 - x0, 0, z1 - z0), L = d.length(); d.normalize();
    const n = i % 2 ? new THREE.Vector3().crossVectors(d, _up) : _up.clone(), yv = new THREE.Vector3().crossVectors(n, d);
    const m = new THREE.Matrix4().makeBasis(d, yv, n).scale(new THREE.Vector3(L * 1.28 / 0.038, 1, 1)).setPosition((x0 + x1) / 2, 0, (z0 + z1) / 2);
    b.geo('metal', new THREE.TorusGeometry(0.019, 0.0065, 5, 8), m, tintFor('metal', [0.38, 0.39, 0.43, 1]));
  }
}
function flailHaft(b) {
  rod(b, -0.12, 0.44, 0.02, 0.023, DWOOD); rod(b, -0.12, 0.08, 0.024, 0.024, LEATH);
  rod(b, -0.15, -0.11, 0.028, 0.026, IRON); rod(b, 0.38, 0.46, 0.029, 0.025, IRON);
  b.geo('metal', new THREE.TorusGeometry(0.02, 0.006, 5, 10), new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 0, 0.472), tintFor('metal', STEEL));
}
function greatflailHaft(b) {
  const DARK = [0.24, 0.24, 0.28, 1], CRIM = [0.46, 0.1, 0.1, 1], BRASS = [0.76, 0.58, 0.26, 1];
  rod(b, -0.15, 0.48, 0.022, 0.026, DWOOD);
  rod(b, -0.13, 0.09, 0.026, 0.026, CRIM);
  for (const z of [-0.08, -0.02, 0.04]) rod(b, z - 0.008, z + 0.008, 0.028, 0.028, LEATH);
  rod(b, -0.19, -0.14, 0.032, 0.028, DARK, 8);
  spike(b, 0, 0, -0.19, 0, 0, -1, 0.045, 0.016, STEEL);
  for (const s of [-1, 1]) bx(b, s * 0.024, 0, 0.30, 0.007, 0.014, 0.30, DARK);
  rod(b, 0.41, 0.44, 0.033, 0.033, BRASS, 10);
  rod(b, 0.44, 0.505, 0.032, 0.027, DARK, 8);
  b.geo('metal', new THREE.TorusGeometry(0.024, 0.0075, 5, 10), new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 0, 0.52), tintFor('metal', STEEL));
}
function greatflailHead(b, x, y, z) {
  const DARK = [0.22, 0.23, 0.27, 1], BRASS = [0.76, 0.58, 0.26, 1], r = 0.068;
  b.geo('metal', new THREE.IcosahedronGeometry(r, 1), new THREE.Matrix4().makeScale(1, 1, 1.12).setPosition(x, y, z), tintFor('metal', DARK));
  b.geo('metal', new THREE.TorusGeometry(r * 0.96, 0.01, 5, 12), new THREE.Matrix4().setPosition(x, y, z), tintFor('metal', BRASS));
  b.geo('metal', new THREE.TorusGeometry(r * 0.36, r * 0.11, 5, 10), new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x, y, z - r * 1.05), tintFor('metal', DARK));
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    spike(b, x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82, z, Math.cos(a), Math.sin(a), 0, r * 1.05, r * 0.24, STEEL);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) / 4 * Math.PI * 2;
    for (const dz of [-0.65, 0.65]) spike(b, x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, z + dz * r * 0.68, Math.cos(a), Math.sin(a), dz, r * 0.85, r * 0.21, STEEL);
  }
  spike(b, x, y, z + r * 0.95, 0, 0, 1, r * 1.15, r * 0.25, STEEL);
}
function gloomflailHead(b, x, y, z) {
  const DARK = [0.22, 0.24, 0.30, 1], GLOW = [0.46, 0.78, 0.98, 2], r = 0.088;
  ball(b, x, y, z, r, DARK);
  b.geo('metal', new THREE.TorusGeometry(r * 0.34, r * 0.10, 5, 10), new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x, y, z - r * 0.95), tintFor('metal', DARK));
  b.geo('white', new THREE.TorusGeometry(r * 0.94, 0.012, 6, 14), new THREE.Matrix4().setPosition(x, y, z), GLOW);
  for (const [dx, dy, dz] of [[0.7, 0, 0.7], [-0.7, 0, 0.7], [0, 0.7, 0.7], [0, -0.7, 0.7], [0.7, 0, -0.7], [-0.7, 0, -0.7]]) {
    b.geo('white', new THREE.OctahedronGeometry(0.018, 0), new THREE.Matrix4().setPosition(x + dx * r * 0.96, y + dy * r * 0.96, z + dz * r * 0.96), GLOW);
  }
  for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0.7, -0.7, 0], [-0.7, -0.7, 0]]) {
    spike(b, x + dx * 0.075, y + dy * 0.075, z + dz * 0.075, dx, dy, dz, 0.068, 0.018, STEEL);
  }
}
function ovalTorus(rx, rz, tr, segT = 6, segR = 20) {
  const pos = [], nrm = [], uv = [], idx = [];
  for (let i = 0; i <= segR; i++) {
    const u = i / segR, th = u * Math.PI * 2, st = Math.sin(th), ct = Math.cos(th);
    const cx = rx * st, cz = rz * ct;
    let ox = rz * st, oz = rx * ct; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
    for (let j = 0; j <= segT; j++) {
      const v = j / segT, ph = v * Math.PI * 2, cp = Math.cos(ph), sp = Math.sin(ph);
      const nx = ox * cp, ny = sp, nz = oz * cp;
      pos.push(cx + nx * tr, ny * tr, cz + nz * tr);
      nrm.push(nx, ny, nz);
      uv.push(u * 4, v);
    }
  }
  const stride = segT + 1;
  for (let i = 0; i < segR; i++) for (let j = 0; j < segT; j++) {
    const a = i * stride + j, bb = (i + 1) * stride + j, c = bb + 1, d = a + 1;
    idx.push(a, bb, c, a, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
function javelin1(b, x = 0) {
  rod(b, -0.66, 0.6, 0.011, 0.01, ASH, 6, x); rod(b, -0.06, 0.06, 0.014, 0.014, ROPE_C, 6, x); rod(b, 0.56, 0.63, 0.013, 0.011, IRON, 6, x);
  plate(b, [[0, 0.6], [0.022, 0.66], [0.014, 0.72], [0, 0.78], [-0.014, 0.72], [-0.022, 0.66]].map(([a, z]) => [a + x, z]), 0.008, STEEL);
}
// true 4-bevel diamond-section tapered blade with sculpted point so light catches the central ridge
function blade(b, z0, z1, w, col, t = 0.014, taper = 0.66, x = 0, y = 0) {
  const L = z1 - z0, zTip = z1 - Math.min(L * 0.24, Math.max(w * 2.2, 0.07));
  const hw0 = w / 2, hw1 = hw0 * taper, ht0 = t / 2, ht1 = ht0 * 0.72;
  const mt = matFor(col), c = tintFor(mt, col);
  const cHi = [Math.min(1, c[0] * 1.07), Math.min(1, c[1] * 1.07), Math.min(1, c[2] * 1.08), c[3] ?? 1];
  const cLo = [c[0] * 0.88, c[1] * 0.88, c[2] * 0.9, c[3] ?? 1];
  const quad = (p0, p1, p2, p3, cc) => {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    b.tri(mt, p0, p1, p2, [0, 0], [1, 0], [1, 1], cc, [nx, ny, nz]);
    b.tri(mt, p0, p2, p3, [0, 0], [1, 1], [0, 1], cc, [nx, ny, nz]);
  };
  const tri = (p0, p1, p2, cc) => {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    b.tri(mt, p0, p1, p2, [0, 0], [1, 0], [0.5, 1], cc, [nx, ny, nz]);
  };
  const r0T = [x, y + ht0, z0], r0B = [x, y - ht0, z0], r0R = [x + hw0, y, z0], r0L = [x - hw0, y, z0];
  const r1T = [x, y + ht1, zTip], r1B = [x, y - ht1, zTip], r1R = [x + hw1, y, zTip], r1L = [x - hw1, y, zTip];
  const tip = [x, y, z1];
  // 4 shaft bevels
  quad(r0T, r1T, r1R, r0R, cHi);
  quad(r0L, r1L, r1T, r0T, cLo);
  quad(r0R, r1R, r1B, r0B, cLo);
  quad(r0B, r1B, r1L, r0L, cHi);
  // 4 point facets
  tri(r1T, tip, r1R, cHi);
  tri(r1L, tip, r1T, cLo);
  tri(r1R, tip, r1B, cLo);
  tri(r1B, tip, r1L, cHi);
  // base cap
  tri(r0T, r0R, r0B, cLo); tri(r0T, r0B, r0L, cLo);
}
// ---------------- bags and cloaks ----------------
// Bags are modelled standing up, bottom at y 0, the side worn against the back toward -z (on the back they turn to face away);
// worn (w true) they leave off the carrying loop their icon shows and the player's straps are added (wornBag)
const k4 = (c, k = 1) => [c[0] * k, c[1] * k, c[2] * k, 1];
// a soft box: edges rounded by r (share of the smallest half-size), faces puffed out by sag, shaded smooth
function softBox(b, mat, cx, cy, cz, w, h, d, col, r = 0.45, sag = 0, ry = 0) {
  const g = new THREE.BoxGeometry(1, 1, 1, 4, 4, 4), P = g.attributes.position.array, N = g.attributes.normal.array, Uv = g.attributes.uv.array;
  const H = [w / 2, h / 2, d / 2], rr = r * Math.min(...H), us = Math.max(w, h, d) / 0.5;
  for (let i = 0; i < P.length / 3; i++) {
    const u = [P[i * 3] * 2, P[i * 3 + 1] * 2, P[i * 3 + 2] * 2], a = u.map((x, k) => x * H[k]), inn = a.map((x, k) => Math.max(-(H[k] - rr), Math.min(H[k] - rr, x)));
    let n = a.map((x, k) => x - inn[k]); const l = Math.hypot(...n) || 1; n = n.map((x) => x / l);
    const bul = sag * (1 - u[0] * u[0]) * (1 - u[1] * u[1]) * (1 - u[2] * u[2] * 0.3);
    for (let k = 0; k < 3; k++) { P[i * 3 + k] = inn[k] + n[k] * (rr + bul); N[i * 3 + k] = n[k]; }
    Uv[i * 2] *= us; Uv[i * 2 + 1] *= us;
  }
  const m = new THREE.Matrix4().makeRotationY(ry); m.setPosition(cx, cy, cz); const mt = mat || matFor(col);
  b.geo(mt, g, m, tintFor(mt, col));
}
// an upright tube (y axis) with elliptical rings: rings [[y, rx, rz], ...]; open (no caps); seen from both sides
function vTube(b, mat, cx, cz, rings, col, sides = 12, inner = null) {
  const pos = [], nrm = [], uv = [], idx = [], W = sides + 1;
  rings.forEach(([y, rx, rz], j) => {
    for (let i = 0; i <= sides; i++) {
      const a = i / sides * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
      const [y0, rx0, rz0] = rings[Math.max(0, j - 1)], [y1, rx1, rz1] = rings[Math.min(rings.length - 1, j + 1)];
      const dr = ((rx1 + rz1) - (rx0 + rz0)) / 2 / ((y1 - y0) || 1);
      pos.push(cx + s * rx, y, cz + c * rz); const n = new THREE.Vector3(s / rx, -dr / ((rx + rz) / 2), c / rz).normalize(); nrm.push(n.x, n.y, n.z); uv.push(i / sides * 2.5, y * 2.5);
    }
  });
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < sides; i++) { const a = j * W + i, bb = a + 1, c = a + W, d = c + 1; idx.push(a, bb, d, a, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const mt = mat || matFor(col); b.geo(mt, g, new THREE.Matrix4(), tintFor(mt, col));
  if (inner) b.geo(mt, flipGeo(g.clone()), new THREE.Matrix4(), tintFor(mt, inner));
}
// a flat strap through points, w wide (across, roughly along side), t thick
function strap(b, pts, w, t, col, side = [1, 0, 0]) {
  const mt = matFor(col), c = tintFor(mt, col), sv = new THREE.Vector3(...side);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = new THREE.Vector3(...pts[i]), e = new THREE.Vector3(...pts[i + 1]), d = e.clone().sub(a), L = d.length(); if (L < 1e-4) continue; d.normalize();
    const x = sv.clone().addScaledVector(d, -sv.dot(d)).normalize(), y = new THREE.Vector3().crossVectors(d, x);
    const m = new THREE.Matrix4().makeBasis(x, y, d).scale(new THREE.Vector3(w, t, L + t)).setPosition(a.clone().add(e).multiplyScalar(0.5));
    b.geo(mt, new THREE.BoxGeometry(1, 1, 1), m, c);
  }
}
const buckle = (b, x, y, z, s = 1) => { bx(b, x, y, z, 0.034 * s, 0.03 * s, 0.008, IRON); bx(b, x, y, z + 0.003, 0.02 * s, 0.016 * s, 0.006, [0.2, 0.15, 0.1, 1]); };
// a carrying loop over the top for the icon and the ground
const loop = (b, x0, x1, y, h, z, col) => strap(b, [[x0, y, z], [x0 * 0.8, y + h * 0.75, z], [0, y + h, z], [x1 * 0.8, y + h * 0.75, z], [x1, y, z]], 0.03, 0.01, col, [0, 0, 1]);
// a rolled blanket across the top, tied at both ends
function bedroll(b, y, z, L, r, col, tie = LEATH) {
  const m = new THREE.Matrix4().makeRotationZ(Math.PI / 2); m.setPosition(0, y, z); b.geo('linen', new THREE.CylinderGeometry(r, r, L, 10), m, tintFor('linen', col));
  for (const s of [-1, 1]) { const m2 = new THREE.Matrix4().makeRotationZ(Math.PI / 2); m2.setPosition(s * L * 0.33, y, z); b.geo('linen', new THREE.CylinderGeometry(r * 1.06, r * 1.06, 0.03, 10), m2, tintFor('linen', tie)); }
  for (const s of [-1, 1]) { const m3 = new THREE.Matrix4().makeRotationZ(Math.PI / 2); m3.setPosition(s * (L / 2 + 0.004), y, z); b.geo('linen', new THREE.CircleGeometry(r * 0.96, 10).rotateY(s * Math.PI / 2), m3, tintFor('linen', k4(col, 0.8))); }
}
const SACK = [0.62, 0.56, 0.42, 1], CANVAS = [0.54, 0.52, 0.4, 1], HIDE = [0.4, 0.27, 0.16, 1], WICK = [0.72, 0.58, 0.36, 1];
const BAGS = {
  shoulderbag: (b, w) => {
    const c = [0.58, 0.46, 0.3, 1];
    softBox(b, 0, 0, 0.1, 0, 0.26, 0.2, 0.075, c, 0.5, 0.012);
    softBox(b, 0, 0, 0.15, 0.036, 0.27, 0.11, 0.018, k4(c, 0.86), 0.5);
    bx(b, 0, 0.1, 0.047, 0.03, 0.04, 0.008, LEATH); buckle(b, 0, 0.1, 0.05, 0.8);
    if (!w) loop(b, -0.12, 0.12, 0.17, 0.2, 0, LEATH);
  },
  satchel: (b, w) => {
    const c = [0.5, 0.36, 0.22, 1];
    softBox(b, 0, 0, 0.12, 0, 0.32, 0.24, 0.12, c, 0.3, 0.008);
    softBox(b, 0, 0, 0.18, 0.062, 0.33, 0.13, 0.022, k4(c, 0.88), 0.4);
    for (const x of [-0.09, 0.09]) { bx(b, x, 0.14, 0.073, 0.03, 0.1, 0.006, LEATH); buckle(b, x, 0.1, 0.076, 0.8); }
    if (!w) loop(b, -0.13, 0.13, 0.22, 0.16, -0.01, LEATH);
  },
  haversack: (b, w) => {
    const c = CANVAS;
    softBox(b, 0, 0, 0.16, 0, 0.32, 0.32, 0.15, c, 0.55, 0.018);
    vTube(b, 0, 0, 0, [[0.29, 0.13, 0.06], [0.34, 0.1, 0.045], [0.37, 0.115, 0.05]], k4(c, 0.95), 12, k4(c, 0.6));
    bx(b, 0, 0.34, 0, 0.2, 0.012, 0.09, ROPE_C);
    softBox(b, 0, 0, 0.27, 0.06, 0.3, 0.14, 0.05, k4(c, 0.85), 0.5);
    bx(b, 0, 0.19, 0.083, 0.032, 0.12, 0.006, LEATH); buckle(b, 0, 0.15, 0.087);
    if (!w) loop(b, -0.13, 0.13, 0.3, 0.14, -0.06, LEATH);
  },
  pack: (b, w) => {
    const c = [0.42, 0.28, 0.16, 1];
    softBox(b, 0, 0, 0.21, 0, 0.34, 0.42, 0.19, c, 0.35, 0.012);
    softBox(b, 0, 0, 0.37, 0.05, 0.35, 0.14, 0.12, k4(c, 0.86), 0.4);
    softBox(b, 0, 0, 0.13, 0.11, 0.2, 0.13, 0.05, k4(c, 0.92), 0.45);
    for (const x of [-0.1, 0.1]) { bx(b, x, 0.33, 0.112, 0.028, 0.09, 0.006, LEATH); buckle(b, x, 0.3, 0.115, 0.8); }
    if (!w) loop(b, -0.14, 0.14, 0.42, 0.14, -0.03, LEATH);
  },
  knapsack: (b, w) => {
    const c = [0.46, 0.38, 0.26, 1];
    softBox(b, 0, 0, 0.21, 0, 0.34, 0.42, 0.22, c, 0.45, 0.02);
    softBox(b, 0, 0, 0.36, 0.06, 0.34, 0.14, 0.13, k4(c, 0.86), 0.45);
    softBox(b, 0, 0, 0.13, 0.125, 0.22, 0.15, 0.06, k4(c, 0.92), 0.45);
    for (const x of [-0.08, 0.08]) { bx(b, x, 0.15, 0.158, 0.026, 0.08, 0.006, LEATH); buckle(b, x, 0.12, 0.16, 0.7); }
    bedroll(b, 0.47, 0.0, 0.48, 0.062, [0.52, 0.2, 0.15, 1]);
    for (const x of [-0.12, 0.12]) strap(b, [[x, 0.38, 0.07], [x, 0.5, 0.075], [x, 0.54, 0], [x, 0.5, -0.075], [x, 0.4, -0.08]], 0.025, 0.008, LEATH, [1, 0, 0]);
    if (!w) loop(b, -0.12, 0.12, 0.52, 0.1, 0, LEATH);
  },
  frame: (b, w) => {
    for (const x of [-0.15, 0.15]) bx(b, x, 0.33, -0.07, 0.035, 0.68, 0.035, WOOD);
    for (const y of [0.04, 0.3, 0.6]) bx(b, 0, y, -0.07, 0.34, 0.035, 0.035, WOOD);
    softBox(b, 0, 0, 0.3, 0.05, 0.3, 0.4, 0.2, [0.55, 0.48, 0.34, 1], 0.45, 0.02);
    softBox(b, 0, 0, 0.58, 0.035, 0.36, 0.13, 0.17, [0.4, 0.32, 0.22, 1], 0.5, 0.01);
    for (const y of [0.18, 0.42]) strap(b, [[-0.16, y, -0.05], [-0.15, y, 0.16], [0.15, y, 0.16], [0.16, y, -0.05]], 0.02, 0.008, ROPE_C, [0, 1, 0]);
  },
  basket: (b, w) => {
    const R = [[0, 0.14, 0.1], [0.05, 0.155, 0.11], [0.2, 0.17, 0.125], [0.36, 0.19, 0.14], [0.48, 0.205, 0.15]];
    vTube(b, 'hay', 0, 0.02, R, WICK, 14, k4(WICK, 0.55));
    const fl = new THREE.Matrix4(); fl.setPosition(0, 0.012, 0.02); b.geo('hay', new THREE.CylinderGeometry(0.135, 0.135, 0.02, 14).scale(1, 1, 0.72), fl, k4(WICK, 0.8));
    for (const [y, k] of [[0.1, 0.82], [0.24, 0.82], [0.38, 0.82]]) { const r = R.reduce((a, q) => (q[0] <= y ? q : a)); vTube(b, 'hay', 0, 0.02, [[y - 0.018, r[1] + 0.004, r[2] + 0.004], [y + 0.018, r[1] + 0.006, r[2] + 0.006]], k4(WICK, k), 14); }
    vTube(b, 'hay', 0, 0.02, [[0.47, 0.208, 0.153], [0.5, 0.212, 0.157]], k4(WICK, 0.75), 14);
    // what is in it: turnips and a loaf
    for (const [x, z, r, cc] of [[-0.08, 0.04, 0.06, [0.85, 0.78, 0.82, 1]], [0.06, 0.06, 0.055, [0.85, 0.78, 0.82, 1]], [0.0, -0.03, 0.07, [0.62, 0.4, 0.2, 1]]]) ball(b, x, 0.45, z, r, cc, 1, 0.8, 1.1);
    if (!w) loop(b, -0.17, 0.17, 0.48, 0.12, -0.12, ROPE_C);
  },
  pedlar: (b, w) => {
    const box = [0.4, 0.27, 0.16, 1], dk = [0.28, 0.18, 0.1, 1];
    b.box('darkwood', 0, 0.25, 0, 0.36, 0.48, 0.24, 0, { col: tintFor('darkwood', box), uvs: 0.5, seg: 9 });
    for (const y of [0.12, 0.27]) { bx(b, 0, y, 0.122, 0.3, 0.11, 0.008, dk); bx(b, 0, y, 0.128, 0.05, 0.016, 0.012, [0.7, 0.56, 0.28, 1]); }
    for (const x of [-0.18, 0.18]) for (const y of [0.02, 0.48]) bx(b, x, y, 0, 0.02, 0.03, 0.25, IRON);
    softBox(b, 0, 0, 0.56, 0.0, 0.42, 0.15, 0.22, [0.58, 0.3, 0.22, 1], 0.55, 0.01);
    strap(b, [[-0.08, 0.48, -0.12], [-0.08, 0.64, -0.11], [-0.08, 0.64, 0.11], [-0.08, 0.48, 0.125]], 0.02, 0.008, ROPE_C, [1, 0, 0]);
    strap(b, [[0.08, 0.48, -0.12], [0.08, 0.64, -0.11], [0.08, 0.64, 0.11], [0.08, 0.48, 0.125]], 0.02, 0.008, ROPE_C, [1, 0, 0]);
    // wares hung on the back: a pot, a ladle and a coil of rope
    const pm = new THREE.Matrix4(); pm.setPosition(-0.09, 0.42, 0.18); b.geo('metal', new THREE.CylinderGeometry(0.055, 0.045, 0.09, 10), pm, tintFor('metal', [0.3, 0.3, 0.32, 1]));
    bx(b, -0.09, 0.47, 0.18, 0.11, 0.006, 0.006, IRON);
    bx(b, 0.1, 0.38, 0.135, 0.016, 0.2, 0.01, WOOD); ball(b, 0.1, 0.27, 0.14, 0.03, WOOD, 1, 0.6, 1);
    const tm = new THREE.Matrix4().makeRotationX(Math.PI / 2); tm.setPosition(0.0, 0.16, 0.14); b.geo('linen', new THREE.TorusGeometry(0.06, 0.015, 6, 12), tm, tintFor('linen', ROPE_C));
    if (!w) loop(b, -0.14, 0.14, 0.62, 0.1, 0, LEATH);
  },
  porterframe: (b, w) => {
    for (const x of [-0.16, 0.16]) bx(b, x, 0.4, -0.08, 0.04, 0.84, 0.04, WOOD);
    for (const y of [0.03, 0.4, 0.8]) bx(b, 0, y, -0.08, 0.36, 0.035, 0.035, WOOD);
    bx(b, 0, 0.03, 0.08, 0.36, 0.03, 0.3, WOOD);
    softBox(b, 0, 0, 0.17, 0.08, 0.36, 0.28, 0.28, SACK, 0.55, 0.02);
    softBox(b, 0, 0, 0.43, 0.07, 0.34, 0.26, 0.26, k4(SACK, 0.9), 0.55, 0.02, 0.08);
    softBox(b, 0, 0, 0.66, 0.05, 0.44, 0.2, 0.2, [0.5, 0.42, 0.3, 1], 0.55, 0.015);
    for (const y of [0.16, 0.42, 0.66]) strap(b, [[-0.17, y, -0.06], [-0.18, y, 0.08], [-0.15, y, 0.22], [0.15, y, 0.22], [0.18, y, 0.08], [0.17, y, -0.06]], 0.022, 0.01, ROPE_C, [0, 1, 0]);
    strap(b, [[0, 0.04, 0.22], [0, 0.4, 0.215], [0, 0.78, 0.15]], 0.022, 0.01, ROPE_C, [1, 0, 0]);
  },
  greatpack: (b, w) => {
    const c = HIDE;
    softBox(b, 0, 0, 0.27, 0.02, 0.38, 0.54, 0.28, c, 0.4, 0.02);
    softBox(b, 0, 0, 0.47, 0.09, 0.39, 0.16, 0.14, k4(c, 0.85), 0.45);
    for (const s of [-1, 1]) { softBox(b, 0, s * 0.1, 0.2, 0.175, 0.13, 0.18, 0.07, k4(c, 0.92), 0.5); buckle(b, s * 0.1, 0.24, 0.212, 0.7); }
    for (const x of [-0.11, 0.11]) { bx(b, x, 0.43, 0.168, 0.028, 0.1, 0.006, LEATH); buckle(b, x, 0.4, 0.17, 0.8); }
    bedroll(b, 0.6, 0.0, 0.56, 0.075, [0.36, 0.38, 0.3, 1]);
    for (const x of [-0.15, 0.15]) strap(b, [[x, 0.5, 0.13], [x, 0.62, 0.09], [x, 0.68, 0], [x, 0.62, -0.09], [x, 0.52, -0.13]], 0.026, 0.008, LEATH, [1, 0, 0]);
    // a kettle hung under it
    const km = new THREE.Matrix4(); km.setPosition(0.0, 0.03, 0.17); b.geo('metal', new THREE.SphereGeometry(0.06, 10, 6), km.scale(new THREE.Vector3(1, 0.75, 1)), tintFor('metal', [0.32, 0.31, 0.3, 1]));
    bx(b, 0, 0.09, 0.17, 0.1, 0.006, 0.006, IRON);
    if (!w) loop(b, -0.15, 0.15, 0.62, 0.1, -0.09, LEATH);
  },
  dragonpack: (b, w) => {
    const OBS = [0.19, 0.16, 0.19, 1], SCALE = [0.46, 0.12, 0.1, 1], DSCALE = [0.3, 0.11, 0.12, 1], BRASS = [0.8, 0.62, 0.26, 1];
    softBox(b, 0, 0, 0.25, 0.02, 0.37, 0.5, 0.25, OBS, 0.4, 0.02);
    // layered ember-crimson dragonscale armored flap & dorsal plates
    softBox(b, 0, 0, 0.44, 0.085, 0.38, 0.15, 0.13, SCALE, 0.42);
    for (let row = 0; row < 3; row++) {
      for (let col = -1; col <= 1; col++) {
        const sx = col * 0.085 + (row % 2 ? 0.02 : 0), sy = 0.14 + row * 0.085;
        bx(b, sx, sy, 0.148, 0.072, 0.068, 0.018, (row + col) % 2 ? SCALE : DSCALE);
      }
    }
    for (const s of [-1, 1]) {
      softBox(b, 0, s * 0.2, 0.2, 0.04, 0.08, 0.2, 0.14, DSCALE, 0.45);
      jMetal(b, new THREE.BoxGeometry(0.032, 0.03, 0.012), new THREE.Matrix4().setPosition(s * 0.1, 0.37, 0.156), BRASS);
      bx(b, s * 0.1, 0.4, 0.15, 0.028, 0.1, 0.008, [0.22, 0.15, 0.12, 1]);
    }
    // brass corner clasps & crimson-charcoal top bedroll
    for (const s of [-1, 1]) jMetal(b, new THREE.BoxGeometry(0.04, 0.04, 0.03), new THREE.Matrix4().setPosition(s * 0.17, 0.06, 0.13), BRASS);
    bedroll(b, 0.56, 0.0, 0.5, 0.068, [0.34, 0.12, 0.1, 1], [0.2, 0.16, 0.15, 1]);
    for (const x of [-0.14, 0.14]) strap(b, [[x, 0.47, 0.12], [x, 0.58, 0.08], [x, 0.63, 0], [x, 0.58, -0.08], [x, 0.48, -0.11]], 0.024, 0.008, [0.22, 0.16, 0.14, 1], [1, 0, 0]);
    if (!w) loop(b, -0.14, 0.14, 0.59, 0.1, -0.07, [0.22, 0.16, 0.14, 1]);
  },
};
// a cape laid out flat for the icon and the ground: a wide panel from the collar (-z) to the hem (+z), as worn (outfit.js capePanel)
function cloakFlat(col, col2, o = {}) {
  return (b) => {
    const c = [...col, 1], c2 = [...col2, 1], L = o.L ?? 0.68, top = 0.24, hem = top * (1 + (o.flare ?? 0.15)), z0 = -0.36, z1 = z0 + L, N = 8, hp = [];
    for (let i = 0; i <= N; i++) { const t = i / N; hp.push([hem - 2 * hem * t, z1 - 0.025 * Math.sin(Math.PI * t)]); }
    const outline = [[-top + 0.045, z0], [top - 0.045, z0], [top, z0 + 0.05], ...hp, [-top, z0 + 0.05]];
    plate(b, outline, 0.018, c);
    // soft folds down it
    for (const x of [-0.13, -0.045, 0.045, 0.13]) strap(b, [[x * 0.9, 0.0105, z0 + 0.1], [x * 1.15, 0.0105, z1 - 0.03]], 0.02, 0.004, k4(c, 0.9), [1, 0, 0]);
    if (o.trim) { strap(b, [[-top, 0.012, z0 + 0.05], [-hem, 0.012, z1]], 0.03, 0.004, c2, [1, 0, 0]); strap(b, [[top, 0.012, z0 + 0.05], [hem, 0.012, z1]], 0.03, 0.004, c2, [1, 0, 0]); strap(b, hp.map(([x, z]) => [x, 0.012, z - 0.014]), 0.028, 0.004, c2, [0, 0, 1]); }
    if (o.collar === 'fur') softBox(b, 'linen', 0, 0.02, z0 + 0.035, 0.42, 0.05, 0.09, c2, 0.6, 0.01);
    else if (o.collar === 'cowl') softBox(b, 'linen', 0, 0.025, z0 + 0.075, 0.26, 0.045, 0.18, k4(c, 0.9), 0.6, 0.01);
    else bx(b, 0, 0.016, z0 + 0.02, 0.3, 0.012, 0.04, o.collar === 'trim' ? c2 : k4(c, 0.85));
    const cc = o.clasp === 'brass' ? [0.78, 0.6, 0.28, 1] : IRON;
    for (const sx of [-1, 1]) b.geo('metal', new THREE.CylinderGeometry(0.022, 0.022, 0.012, 10), new THREE.Matrix4().setPosition(sx * 0.07, 0.03, z0 + 0.035), tintFor('metal', cc));
  };
}
const CLOAK_MODELS = {
  woolcloak: cloakFlat([0.36, 0.33, 0.26], [0.3, 0.27, 0.21], { L: 0.66, flare: 0.14, clasp: 'iron' }),
  wrapcloak: cloakFlat([0.34, 0.3, 0.24], [0.24, 0.21, 0.17], { L: 0.72, flare: 0.24, clasp: 'iron' }),
  oilcloak: cloakFlat([0.26, 0.25, 0.19], [0.2, 0.19, 0.15], { L: 0.66, flare: 0.08, clasp: 'iron' }),
  hoodedcloak: cloakFlat([0.3, 0.33, 0.25], [0.25, 0.27, 0.21], { L: 0.76, flare: 0.2, collar: 'cowl', clasp: 'iron' }),
  furcloak: cloakFlat([0.3, 0.2, 0.14], [0.5, 0.43, 0.34], { L: 0.72, flare: 0.16, collar: 'fur', clasp: 'brass' }),
  noblecloak: cloakFlat([0.42, 0.08, 0.09], [0.78, 0.62, 0.28], { L: 0.78, flare: 0.22, collar: 'trim', trim: true, clasp: 'brass' }),
  silkcloak: cloakFlat([0.80, 0.78, 0.72], [0.24, 0.20, 0.17], { L: 0.78, flare: 0.24, collar: 'trim', trim: true, clasp: 'iron' }),
};
// ---------------- rings & necklaces (built flat in x-z, -z = top, +z = bottom, +y = front) ----------------
function jMetal(b, geo, m, col) { b.geo('metal', geo, m, tintFor('metal', col)); }
function jGem(b, geo, m, col, glow) {
  const c = glow ? [col[0], col[1], col[2], 2] : [col[0], col[1], col[2], 1];
  b.geo('white', geo, m, c);
}
function ringModel(bandCol, gemCol, style) {
  return (b) => {
    const R = 0.052, Y = 0.015;
    const flatT = (r, t, rs, ts, x = 0, y = Y, z = 0, sx = 1, sy = 1, sz = 1, col = bandCol) => {
      const m = new THREE.Matrix4().makeRotationX(Math.PI / 2).scale(new THREE.Vector3(sx, sy, sz)).setPosition(x, y, z);
      jMetal(b, new THREE.TorusGeometry(r, t, rs, ts), m, col);
    };
    const mBox = (x, y, z, sx, sy, sz, col = bandCol, ry = 0, rx = 0) => {
      const m = new THREE.Matrix4().makeRotationY(ry).multiply(new THREE.Matrix4().makeRotationX(rx)).setPosition(x, y, z);
      jMetal(b, new THREE.BoxGeometry(sx, sy, sz), m, col);
    };
    const mCyl = (x, y, z, rt, rb, h, sides = 8, col = bandCol, rx = 0) => {
      const m = new THREE.Matrix4().makeRotationX(rx).setPosition(x, y, z);
      jMetal(b, new THREE.CylinderGeometry(rt, rb, h, sides), m, col);
    };
    const accent = [Math.min(1, bandCol[0] * 1.18), Math.min(1, bandCol[1] * 1.18), Math.min(1, bandCol[2] * 1.18), 1];
    const darkB = [bandCol[0] * 0.72, bandCol[1] * 0.72, bandCol[2] * 0.72, 1];
    if (style === 'heavy') {
      flatT(R, 0.0145, 6, 12, 0, Y, 0, 1, 1, 1.15);
      mBox(0, Y + 0.004, -R - 0.004, 0.044, 0.028, 0.022, accent);
      for (const s of [-1, 1]) {
        mBox(s * 0.036, Y + 0.002, -R + 0.012, 0.016, 0.022, 0.016, darkB, s * 0.45);
        mCyl(s * 0.014, Y + 0.015, -R - 0.005, 0.0045, 0.0045, 0.008, 6, gemCol);
      }
      mBox(0, Y + 0.016, -R - 0.005, 0.016, 0.007, 0.014, darkB);
    } else if (style === 'signet') {
      flatT(R, 0.011, 8, 20);
      mCyl(0, Y + 0.006, -R - 0.005, 0.022, 0.018, 0.018, 10, accent, Math.PI / 2);
      jGem(b, new THREE.IcosahedronGeometry(0.017, 1), new THREE.Matrix4().makeScale(1.15, 0.9, 0.85).setPosition(0, Y + 0.01, -R - 0.014), gemCol);
      for (const s of [-1, 1]) jMetal(b, new THREE.SphereGeometry(0.008, 6, 5), new THREE.Matrix4().setPosition(s * 0.028, Y + 0.004, -R + 0.005), accent);
    } else if (style === 'braid') {
      flatT(R, 0.0085, 6, 18, 0, Y - 0.004, 0, 1, 1, 1, bandCol);
      flatT(R, 0.0085, 6, 18, 0, Y + 0.004, 0, 1.03, 1.03, 1, accent);
      mCyl(0, Y + 0.005, -R - 0.004, 0.021, 0.018, 0.016, 8, darkB, Math.PI / 2);
      jGem(b, new THREE.SphereGeometry(0.016, 8, 6), new THREE.Matrix4().makeScale(1.25, 0.65, 0.9).setPosition(0, Y + 0.008, -R - 0.011), gemCol);
      for (const s of [-1, 1]) mBox(s * 0.026, Y + 0.006, -R + 0.004, 0.018, 0.009, 0.01, gemCol, s * -0.5);
    } else if (style === 'wing') {
      flatT(R, 0.0095, 8, 20);
      for (const s of [-1, 1]) {
        mBox(s * 0.026, Y + 0.006, -R - 0.002, 0.028, 0.009, 0.012, accent, s * -0.55);
        mBox(s * 0.036, Y + 0.004, -R + 0.012, 0.024, 0.008, 0.009, bandCol, s * -0.85);
      }
      jGem(b, new THREE.OctahedronGeometry(0.016, 0), new THREE.Matrix4().makeScale(0.95, 0.85, 1.25).setPosition(0, Y + 0.009, -R - 0.012), gemCol);
    } else if (style === 'knuckle') {
      flatT(R, 0.0135, 6, 16, 0, Y, 0, 1, 1, 1.1);
      mBox(0, Y + 0.006, -R - 0.006, 0.048, 0.028, 0.022, accent);
      mBox(0, Y + 0.018, -R - 0.01, 0.034, 0.008, 0.014, gemCol);
      for (const s of [-1, 1]) mBox(s * 0.034, Y + 0.003, -R + 0.006, 0.014, 0.024, 0.012, darkB, s * 0.4);
    } else if (style === 'eye') {
      flatT(R, 0.0095, 8, 20);
      mCyl(0, Y + 0.005, -R - 0.004, 0.023, 0.018, 0.014, 10, accent, Math.PI / 2);
      jGem(b, new THREE.SphereGeometry(0.017, 10, 6), new THREE.Matrix4().makeScale(1.25, 0.78, 0.85).setPosition(0, Y + 0.009, -R - 0.012), gemCol);
      jGem(b, new THREE.BoxGeometry(0.005, 0.018, 0.016), new THREE.Matrix4().setPosition(0, Y + 0.014, -R - 0.016), [0.1, 0.08, 0.06, 1]);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) mBox(sx * 0.015, Y + 0.009 + sy * 0.008, -R - 0.01, 0.005, 0.005, 0.016, accent);
    } else if (style === 'fluted') {
      flatT(R, 0.01, 6, 18);
      for (const s of [-1, 1]) {
        mBox(s * 0.018, Y + 0.007, -R - 0.006, 0.024, 0.012, 0.014, accent, s * -0.45);
        jGem(b, new THREE.OctahedronGeometry(0.0105, 0), new THREE.Matrix4().setPosition(s * 0.013, Y + 0.012, -R - 0.012), gemCol);
      }
      jGem(b, new THREE.OctahedronGeometry(0.013, 0), new THREE.Matrix4().setPosition(0, Y + 0.014, -R - 0.016), accent);
    } else if (style === 'glow_blood') {
      flatT(R, 0.0115, 6, 16);
      mCyl(0, Y + 0.005, -R - 0.005, 0.021, 0.017, 0.016, 6, darkB, Math.PI / 2);
      jGem(b, new THREE.OctahedronGeometry(0.0185, 0), new THREE.Matrix4().makeScale(0.95, 0.95, 1.25).setPosition(0, Y + 0.01, -R - 0.014), gemCol, true);
      for (const s of [-1, 1]) {
        const m = new THREE.Matrix4().makeRotationZ(s * 0.35).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)).setPosition(s * 0.017, Y + 0.012, -R - 0.013);
        jMetal(b, new THREE.ConeGeometry(0.0055, 0.024, 4), m, accent);
      }
    } else if (style === 'onyx') {
      flatT(R, 0.0105, 6, 18);
      mBox(0, Y + 0.006, -R - 0.007, 0.028, 0.018, 0.026, accent, Math.PI / 4);
      jGem(b, new THREE.OctahedronGeometry(0.017, 0), new THREE.Matrix4().makeScale(1.15, 0.65, 1.2).setPosition(0, Y + 0.013, -R - 0.01), gemCol);
      for (const s of [-1, 1]) jGem(b, new THREE.SphereGeometry(0.0055, 6, 4), new THREE.Matrix4().setPosition(s * 0.025, Y + 0.008, -R + 0.002), [0.58, 0.5, 0.86, 1]);
    } else if (style === 'guild') {
      flatT(R, 0.012, 8, 18);
      mCyl(0, Y + 0.008, -R - 0.005, 0.022, 0.022, 0.014, 6, accent);
      mCyl(0, Y + 0.014, -R - 0.005, 0.014, 0.014, 0.006, 6, gemCol);
      for (const s of [-1, 1]) mBox(s * 0.032, Y + 0.002, -R + 0.008, 0.012, 0.025, 0.012, darkB, s * 0.5);
    } else if (style === 'glow_ember') {
      flatT(R, 0.011, 8, 18);
      mCyl(0, Y + 0.005, -R - 0.004, 0.023, 0.016, 0.016, 8, darkB, Math.PI / 2);
      jGem(b, new THREE.IcosahedronGeometry(0.017, 0), new THREE.Matrix4().makeScale(1.05, 0.9, 1.05).setPosition(0, Y + 0.011, -R - 0.014), gemCol, true);
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        mBox(Math.cos(a) * 0.016, Y + 0.011 + Math.sin(a) * 0.011, -R - 0.013, 0.005, 0.005, 0.016, [0.92, 0.72, 0.3, 1]);
      }
    } else if (style === 'seal') {
      flatT(R, 0.0105, 8, 18);
      mCyl(0, Y + 0.007, -R - 0.004, 0.023, 0.021, 0.014, 12, accent);
      jGem(b, new THREE.CylinderGeometry(0.016, 0.016, 0.006, 12), new THREE.Matrix4().setPosition(0, Y + 0.013, -R - 0.004), gemCol);
      mBox(0, Y + 0.017, -R - 0.004, 0.022, 0.004, 0.0045, accent);
      mBox(0, Y + 0.017, -R - 0.004, 0.0045, 0.004, 0.022, accent);
    } else if (style === 'marrow') {
      // Pale carved-bone and dark-silver band with skull bezel and luminous amethyst eye
      const bone = [0.88, 0.84, 0.75, 1], dbone = [0.72, 0.67, 0.58, 1];
      flatT(R, 0.0105, 8, 20, 0, Y, 0, 1, 1, 1, darkB);
      b.geo('white', new THREE.TorusGeometry(R + 0.003, 0.0065, 6, 18), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, Y + 0.004, 0), bone);
      for (const s of [-1, 1]) {
        mBox(s * 0.036, Y + 0.005, -R + 0.012, 0.014, 0.014, 0.012, accent, s * 0.45);
        b.geo('white', new THREE.BoxGeometry(0.012, 0.016, 0.01), new THREE.Matrix4().makeRotationY(s * 0.65).setPosition(s * 0.024, Y + 0.008, -R - 0.001), dbone);
      }
      // Sculpted dark-silver-crowned bone skull bezel
      mCyl(0, Y + 0.005, -R - 0.006, 0.024, 0.02, 0.016, 8, darkB, Math.PI / 2);
      b.geo('white', new THREE.IcosahedronGeometry(0.021, 1), new THREE.Matrix4().makeScale(1.12, 0.78, 1.15).setPosition(0, Y + 0.01, -R - 0.009), bone);
      for (const s of [-1, 1]) {
        const cm = new THREE.Matrix4().makeRotationZ(s * 0.3).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)).setPosition(s * 0.018, Y + 0.013, -R - 0.012);
        jMetal(b, new THREE.ConeGeometry(0.005, 0.022, 4), cm, accent);
      }
      jGem(b, new THREE.OctahedronGeometry(0.015, 0), new THREE.Matrix4().makeScale(1.05, 0.85, 1.25).setPosition(0, Y + 0.016, -R - 0.014), gemCol, true);
    }
  };
}
function neckModel(chainCol, pendCol, style) {
  return (b) => {
    const Y = 0.012;
    const mBox = (x, y, z, sx, sy, sz, col, ry = 0, rz = 0) => {
      const m = new THREE.Matrix4().makeRotationY(ry).multiply(new THREE.Matrix4().makeRotationZ(rz)).setPosition(x, y, z);
      jMetal(b, new THREE.BoxGeometry(sx, sy, sz), m, col);
    };
    const mCyl = (x, y, z, rt, rb, h, sides, col, rx = 0, rz = 0) => {
      const m = new THREE.Matrix4().makeRotationX(rx).multiply(new THREE.Matrix4().makeRotationZ(rz)).setPosition(x, y, z);
      jMetal(b, new THREE.CylinderGeometry(rt, rb, h, sides), m, col);
    };
    // Chain or collar around the top half (-z = top clasp, +z = bail at z ~ 0.015)
    if (style === 'wolf') {
      // Heavy twisted iron torque collar
      const N = 16;
      for (let i = 0; i < N; i++) {
        const a0 = -Math.PI * 0.82 + (i / N) * Math.PI * 1.64;
        const a1 = -Math.PI * 0.82 + ((i + 1) / N) * Math.PI * 1.64;
        const x0 = Math.sin(a0) * 0.068, z0 = -0.028 + Math.cos(a0) * 0.056;
        const x1 = Math.sin(a1) * 0.068, z1 = -0.028 + Math.cos(a1) * 0.056;
        const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
        const m = new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).setPosition((x0 + x1) / 2, Y, (z0 + z1) / 2);
        jMetal(b, new THREE.CylinderGeometry(0.008, 0.008, L * 1.15, 6), m, i % 2 ? chainCol : [chainCol[0] * 1.25, chainCol[1] * 1.25, chainCol[2] * 1.25, 1]);
      }
      for (const s of [-1, 1]) jMetal(b, new THREE.SphereGeometry(0.011, 6, 5), new THREE.Matrix4().setPosition(s * 0.036, Y, -0.075), chainCol);
    } else if (style === 'oak' || style === 'antler') {
      // Braided leather cord
      const N = 18;
      for (let i = 0; i < N; i++) {
        const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
        const x0 = Math.sin(a0) * 0.058, z0 = -0.036 + Math.cos(a0) * 0.054;
        const x1 = Math.sin(a1) * 0.058, z1 = -0.036 + Math.cos(a1) * 0.054;
        const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
        const m = new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).setPosition((x0 + x1) / 2, Y, (z0 + z1) / 2);
        b.geo('white', new THREE.CylinderGeometry(0.0055, 0.0055, L * 1.18, 5), m, chainCol);
      }
    } else {
      // Linked metal chain (chunkier for merchant's guild chain)
      const thick = style === 'scales' ? 0.0058 : 0.0038;
      const lr = style === 'scales' ? 0.0115 : 0.0085;
      const N = style === 'scales' ? 16 : 20;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const x = Math.sin(a) * 0.06, z = -0.038 + Math.cos(a) * 0.054;
        const m = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeRotationX(i % 2 ? Math.PI / 2 : 0.35)).setPosition(x, Y, z);
        jMetal(b, new THREE.TorusGeometry(lr, thick, 5, 8), m, chainCol);
      }
    }
    // Bail connector ring at bottom of chain (z = 0.018)
    if (style !== 'wolf') {
      jMetal(b, new THREE.TorusGeometry(0.009, 0.0032, 5, 10), new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, Y + 0.003, 0.022), pendCol);
    }
    // Sculpted pendant (z = 0.025 .. 0.105)
    const gold = [0.85, 0.68, 0.28, 1];
    if (style === 'cross') {
      mBox(0, Y + 0.005, 0.064, 0.018, 0.012, 0.078, pendCol);
      mBox(0, Y + 0.005, 0.052, 0.056, 0.012, 0.018, pendCol);
      // flared gothic finials
      for (const [x, z] of [[0, 0.027], [0, 0.101], [-0.028, 0.052], [0.028, 0.052]]) mBox(x, Y + 0.006, z, 0.016, 0.014, 0.016, chainCol, Math.PI / 4);
      mCyl(0, Y + 0.012, 0.052, 0.01, 0.01, 0.006, 8, gold);
      jGem(b, new THREE.OctahedronGeometry(0.007, 0), new THREE.Matrix4().setPosition(0, Y + 0.016, 0.052), [0.22, 0.52, 0.92, 1]);
    } else if (style === 'oak') {
      mCyl(0, Y + 0.005, 0.064, 0.036, 0.036, 0.01, 12, [0.64, 0.46, 0.24, 1]);
      b.geo('darkwood', new THREE.CylinderGeometry(0.03, 0.03, 0.012, 10), new THREE.Matrix4().setPosition(0, Y + 0.007, 0.064), tintFor('darkwood', pendCol));
      // stylized carved oak leaf ribs + warm amber heart
      for (const s of [-1, 1]) b.geo('white', new THREE.BoxGeometry(0.024, 0.005, 0.009), new THREE.Matrix4().makeRotationY(s * 0.6).setPosition(s * 0.011, Y + 0.014, 0.062), [0.34, 0.52, 0.24, 1]);
      jGem(b, new THREE.IcosahedronGeometry(0.013, 1), new THREE.Matrix4().makeScale(0.95, 0.65, 1.15).setPosition(0, Y + 0.014, 0.065), [0.88, 0.56, 0.16, 1]);
    } else if (style === 'wolf') {
      const bone = [0.88, 0.84, 0.72, 1], boneTip = [0.95, 0.92, 0.82, 1];
      for (const [x, z, len, r, ang] of [[0, 0.036, 0.066, 0.012, 0], [-0.032, 0.028, 0.048, 0.0095, -0.34], [0.032, 0.028, 0.048, 0.0095, 0.34]]) {
        mCyl(x, Y + 0.004, z, r * 1.15, r * 1.15, 0.014, 7, pendCol, Math.PI / 2);
        const m = new THREE.Matrix4().makeRotationY(ang).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).setPosition(x + Math.sin(ang) * len * 0.46, Y + 0.002, z + Math.cos(ang) * len * 0.46);
        b.geo('white', new THREE.ConeGeometry(r, len, 6), m, len > 0.055 ? boneTip : bone);
      }
    } else if (style === 'chalice') {
      // Miniature Gothic chalice overflowing with glowing crimson resin
      mCyl(0, Y + 0.006, 0.05, 0.024, 0.014, 0.028, 10, pendCol, Math.PI / 2);
      mCyl(0, Y + 0.006, 0.074, 0.007, 0.008, 0.022, 8, pendCol, Math.PI / 2);
      mCyl(0, Y + 0.006, 0.088, 0.018, 0.022, 0.009, 10, pendCol, Math.PI / 2);
      mBox(0, Y + 0.01, 0.072, 0.024, 0.008, 0.008, chainCol);
      jGem(b, new THREE.SphereGeometry(0.019, 8, 6), new THREE.Matrix4().makeScale(1.05, 0.72, 0.95).setPosition(0, Y + 0.012, 0.044), [0.95, 0.12, 0.16, 1], true);
    } else if (style === 'feather') {
      // Swept silver hawk-plume with turquoise quill bead
      const ang = -0.32;
      mBox(0, Y + 0.009, 0.066, 0.0055, 0.008, 0.082, chainCol, ang);
      for (let i = 0; i < 5; i++) {
        const t = i / 4, w = 0.028 * Math.sin((t * 0.8 + 0.15) * Math.PI), z = 0.038 + t * 0.056;
        mBox(-Math.sin(ang) * (z - 0.066), Y + 0.006, z, w, 0.005, 0.014, i % 2 ? pendCol : chainCol, ang);
      }
      jGem(b, new THREE.SphereGeometry(0.01, 8, 6), new THREE.Matrix4().setPosition(0.009, Y + 0.012, 0.032), [0.34, 0.76, 0.86, 1]);
    } else if (style === 'shield') {
      // Heraldic heater-shield medallion with gilded rim and crimson cross
      mBox(0, Y + 0.006, 0.054, 0.052, 0.012, 0.036, gold);
      const tri = new THREE.ConeGeometry(0.032, 0.036, 4); tri.rotateY(Math.PI / 4); tri.rotateX(Math.PI / 2);
      jMetal(b, tri, new THREE.Matrix4().makeScale(1.12, 0.38, 1).setPosition(0, Y + 0.006, 0.084), gold);
      mBox(0, Y + 0.011, 0.056, 0.042, 0.006, 0.03, pendCol);
      jGem(b, new THREE.BoxGeometry(0.011, 0.006, 0.052), new THREE.Matrix4().setPosition(0, Y + 0.014, 0.062), [0.72, 0.14, 0.12, 1]);
      jGem(b, new THREE.BoxGeometry(0.036, 0.006, 0.011), new THREE.Matrix4().setPosition(0, Y + 0.014, 0.054), [0.72, 0.14, 0.12, 1]);
    } else if (style === 'sunstone') {
      // Radiant 8-ray golden sunburst around a glowing sunstone
      mCyl(0, Y + 0.005, 0.064, 0.028, 0.028, 0.01, 12, pendCol);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4, len = i % 2 ? 0.022 : 0.032;
        const m = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).setPosition(Math.sin(a) * (0.026 + len * 0.35), Y + 0.006, 0.064 + Math.cos(a) * (0.026 + len * 0.35));
        jMetal(b, new THREE.ConeGeometry(0.007, len, 4), m, pendCol);
      }
      jGem(b, new THREE.IcosahedronGeometry(0.019, 1), new THREE.Matrix4().makeScale(1, 0.65, 1).setPosition(0, Y + 0.012, 0.064), [1.0, 0.78, 0.28, 1], true);
    } else if (style === 'locket') {
      // Gothic pointed-oval shroud locket with spectral moonstone center
      mCyl(0, Y + 0.006, 0.064, 0.026, 0.026, 0.013, 10, pendCol);
      for (const s of [-1, 1]) {
        const m = new THREE.Matrix4().makeRotationX(s * Math.PI / 2).setPosition(0, Y + 0.006, 0.064 + s * 0.032);
        jMetal(b, new THREE.ConeGeometry(0.019, 0.024, 6), m, pendCol);
      }
      jGem(b, new THREE.OctahedronGeometry(0.016, 0), new THREE.Matrix4().makeScale(0.85, 0.55, 1.35).setPosition(0, Y + 0.014, 0.064), [0.58, 0.54, 0.96, 1], true);
      mBox(0, Y + 0.017, 0.064, 0.044, 0.004, 0.005, chainCol);
    } else if (style === 'antler') {
      // Twin swept stag-antler tines bound with rawhide and an emerald bead
      const bone = [0.86, 0.8, 0.66, 1];
      for (const s of [-1, 1]) {
        const seg = (x0, z0, x1, z1, r) => {
          const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
          const m = new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).setPosition((x0 + x1) / 2, Y + 0.006, (z0 + z1) / 2);
          b.geo('white', new THREE.CylinderGeometry(r * 0.65, r, L, 5), m, bone);
        };
        seg(0, 0.032, s * 0.028, 0.056, 0.009);
        seg(s * 0.028, 0.056, s * 0.042, 0.092, 0.007);
        seg(s * 0.024, 0.058, s * 0.012, 0.088, 0.0055);
      }
      b.geo('white', new THREE.BoxGeometry(0.02, 0.015, 0.016), new THREE.Matrix4().setPosition(0, Y + 0.008, 0.034), chainCol);
      jGem(b, new THREE.SphereGeometry(0.009, 6, 5), new THREE.Matrix4().setPosition(0, Y + 0.016, 0.036), [0.22, 0.68, 0.36, 1]);
    } else if (style === 'scales') {
      // Heavy gold merchant guild medallion embossed with balance scales
      mCyl(0, Y + 0.006, 0.066, 0.036, 0.036, 0.012, 14, pendCol);
      jMetal(b, new THREE.TorusGeometry(0.035, 0.0045, 6, 16), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, Y + 0.012, 0.066), [0.95, 0.78, 0.35, 1]);
      mBox(0, Y + 0.014, 0.066, 0.005, 0.005, 0.042, [0.58, 0.42, 0.16, 1]);
      mBox(0, Y + 0.014, 0.052, 0.04, 0.005, 0.005, [0.58, 0.42, 0.16, 1]);
      for (const s of [-1, 1]) mCyl(s * 0.018, Y + 0.014, 0.072, 0.011, 0.007, 0.005, 8, [0.98, 0.84, 0.42, 1]);
    } else if (style === 'ossuary') {
      // Miniature obsidian ribcage on dark silver cradling a pulsing violet marrow-crystal
      const ribBone = [0.76, 0.72, 0.68, 1];
      mBox(0, Y + 0.004, 0.064, 0.014, 0.012, 0.072, pendCol);
      mBox(0, Y + 0.008, 0.031, 0.038, 0.01, 0.011, chainCol);
      for (let i = 0; i < 3; i++) {
        const rz = 0.044 + i * 0.018, rw = i === 1 ? 0.028 : 0.024;
        for (const s of [-1, 1]) {
          // Outer obsidian rib arch + pale marrow-bone inner rim curving around the crystal
          mBox(s * (rw * 0.62), Y + 0.008, rz, rw, 0.009, 0.008, pendCol, s * -0.28, s * 0.2);
          b.geo('white', new THREE.BoxGeometry(rw * 0.72, 0.006, 0.006), new THREE.Matrix4().makeRotationY(s * 0.36).setPosition(s * (rw * 0.72), Y + 0.015, rz + 0.004), ribBone);
        }
      }
      jGem(b, new THREE.OctahedronGeometry(0.021, 0), new THREE.Matrix4().makeScale(0.84, 0.76, 1.28).setPosition(0, Y + 0.013, 0.064), [0.72, 0.35, 1.0, 1], true);
      mCyl(0, Y + 0.006, 0.102, 0.007, 0.002, 0.018, 5, pendCol, Math.PI / 2);
    }
  };
}
const JEWEL_MODELS = {
  // Rings
  ring_iron: ringModel([0.36, 0.37, 0.4, 1], [0.62, 0.64, 0.68, 1], 'heavy'),
  ring_vitality: ringModel([0.82, 0.64, 0.26, 1], [0.76, 0.12, 0.14, 1], 'signet'),
  ring_stamina: ringModel([0.66, 0.48, 0.26, 1], [0.32, 0.74, 0.46, 1], 'braid'),
  ring_swift: ringModel([0.78, 0.82, 0.88, 1], [0.58, 0.86, 0.98, 1], 'wing'),
  ring_strength: ringModel([0.76, 0.56, 0.22, 1], [0.46, 0.32, 0.14, 1], 'knuckle'),
  ring_keen: ringModel([0.76, 0.78, 0.82, 1], [0.94, 0.68, 0.16, 1], 'eye'),
  ring_haste: ringModel([0.7, 0.74, 0.8, 1], [0.44, 0.68, 0.94, 1], 'fluted'),
  ring_leech: ringModel([0.28, 0.28, 0.32, 1], [0.96, 0.14, 0.16, 1], 'glow_blood'),
  ring_shadow: ringModel([0.3, 0.31, 0.36, 1], [0.1, 0.1, 0.14, 1], 'onyx'),
  ring_pack: ringModel([0.74, 0.58, 0.26, 1], [0.54, 0.38, 0.18, 1], 'guild'),
  ring_ember: ringModel([0.76, 0.42, 0.24, 1], [1.0, 0.46, 0.12, 1], 'glow_ember'),
  ring_ward: ringModel([0.68, 0.7, 0.68, 1], [0.28, 0.62, 0.42, 1], 'seal'),
  ring_marrow: ringModel([0.42, 0.41, 0.48, 1], [0.76, 0.34, 1.0, 1], 'marrow'),
  ring_widow: ringModel([0.24, 0.22, 0.20, 1], [0.58, 0.94, 0.28, 1], 'eye'),
  ring_deepiron: ringModel([0.26, 0.28, 0.36, 1], [0.96, 0.62, 0.18, 1], 'glow_ember'),
  // Necklaces
  neck_cross: neckModel([0.74, 0.76, 0.8, 1], [0.82, 0.84, 0.88, 1], 'cross'),
  neck_oak: neckModel([0.36, 0.24, 0.14, 1], [0.42, 0.28, 0.14, 1], 'oak'),
  neck_wolf: neckModel([0.34, 0.35, 0.38, 1], [0.54, 0.56, 0.6, 1], 'wolf'),
  neck_vamp: neckModel([0.32, 0.31, 0.36, 1], [0.68, 0.68, 0.74, 1], 'chalice'),
  neck_feather: neckModel([0.76, 0.78, 0.84, 1], [0.88, 0.9, 0.95, 1], 'feather'),
  neck_bastion: neckModel([0.78, 0.64, 0.28, 1], [0.68, 0.7, 0.76, 1], 'shield'),
  neck_lantern: neckModel([0.84, 0.68, 0.28, 1], [0.9, 0.72, 0.28, 1], 'sunstone'),
  neck_phantom: neckModel([0.32, 0.34, 0.4, 1], [0.42, 0.44, 0.52, 1], 'locket'),
  neck_hunter: neckModel([0.42, 0.28, 0.16, 1], [0.6, 0.48, 0.3, 1], 'antler'),
  neck_fortune: neckModel([0.88, 0.7, 0.26, 1], [0.86, 0.68, 0.24, 1], 'scales'),
  neck_ossuary: neckModel([0.36, 0.35, 0.42, 1], [0.22, 0.21, 0.26, 1], 'ossuary'),
  neck_gossamer: neckModel([0.82, 0.80, 0.74, 1], [0.26, 0.23, 0.20, 1], 'wolf'),
  neck_gloomstone: neckModel([0.32, 0.34, 0.42, 1], [0.46, 0.78, 0.96, 1], 'sunstone'),
};
const MODELS = {
  dagger: (b) => { rod(b, -0.05, 0.09, 0.015, 0.017, DWOOD); ball(b, 0, 0, -0.065, 0.02, IRON); bx(b, 0, 0, 0.1, 0.11, 0.02, 0.02, IRON); blade(b, 0.11, 0.39, 0.038, RUST, 0.012, 0.52); },
  knife: (b) => { rod(b, -0.05, 0.08, 0.015, 0.017, WOOD); bx(b, 0, 0, 0.085, 0.04, 0.02, 0.016, IRON); blade(b, 0.09, 0.33, 0.034, STEEL, 0.01, 0.55); },
  club: (b) => { cylZ(b, 0, 0, 0.32, 0.023, 0.8, WOOD, 6, 0.06); ball(b, 0, 0, 0.7, 0.065, DWOOD); },
  hatchet: (b) => {
    const HONE = [0.84, 0.86, 0.90, 1], DSTEEL = [0.36, 0.38, 0.42, 1], FORGE = [0.22, 0.23, 0.26, 1];
    // smooth tapered woodman's hatchet haft with flared pommel swell & leather grip wrap
    rod(b, -0.07, -0.02, 0.023, 0.019, WOOD, 8);
    rod(b, -0.02, 0.54, 0.019, 0.017, WOOD, 8);
    rod(b, -0.025, 0.12, 0.021, 0.020, LEATH, 8);
    // forged dark-iron eye socket, compact beveled hammering poll (-X) & top steel wedge
    bx(b, 0, 0, 0.485, 0.044, 0.036, 0.084, FORGE);
    bx(b, -0.030, 0, 0.485, 0.026, 0.032, 0.064, FORGE);
    bx(b, 0, 0, 0.544, 0.018, 0.010, 0.012, STEEL);
    // graceful sweeping curved hatchet blade (+X) with slight beard & honed steel edge
    plate(b, [
      [0.018, 0.448], [0.065, 0.442], [0.105, 0.422], [0.138, 0.408],
      [0.160, 0.445], [0.168, 0.490], [0.160, 0.535], [0.142, 0.562],
      [0.100, 0.545], [0.058, 0.528], [0.018, 0.522],
    ], 0.014, DSTEEL);
    plate(b, [
      [0.122, 0.415], [0.138, 0.408], [0.160, 0.445], [0.168, 0.490],
      [0.160, 0.535], [0.142, 0.562], [0.128, 0.554], [0.142, 0.525],
      [0.148, 0.490], [0.141, 0.450],
    ], 0.0155, HONE);
  },
  smithhammer: (b) => {
    const HICK = [0.54, 0.38, 0.23, 1], GRIP = [0.22, 0.15, 0.11, 1], FORGE = [0.22, 0.22, 0.25, 1], FACE = [0.76, 0.78, 0.82, 1];
    // stout hickory forging handle with soot-dark leather wrap & iron collar
    rod(b, -0.09, 0.43, 0.019, 0.022, HICK);
    rod(b, -0.07, 0.10, 0.021, 0.022, GRIP);
    rod(b, 0.30, 0.34, 0.024, 0.024, FORGE);
    // heavy forged blackened-iron head with octagonal eye, polished striking face (+X), and tapered cross-peen (-X)
    bx(b, 0, 0, 0.38, 0.11, 0.058, 0.064, FORGE);
    bx(b, 0.072, 0, 0.38, 0.044, 0.062, 0.066, FORGE);
    bx(b, 0.098, 0, 0.38, 0.018, 0.056, 0.060, FACE);
    // tapered cross-peen wedge on -X
    const pm = new THREE.Matrix4().makeScale(0.085, 0.054, 0.024); pm.setPosition(-0.082, 0, 0.38);
    b.geo('metal', new THREE.BoxGeometry(1, 1, 1), pm, tintFor('metal', FORGE));
    bx(b, -0.122, 0, 0.38, 0.014, 0.054, 0.016, FACE);
    // iron eye-wedge protruding cleanly from top of handle
    bx(b, 0, 0, 0.438, 0.022, 0.012, 0.016, FACE);
  },
  woodaxe: (b) => {
    const HONE = [0.84, 0.86, 0.90, 1], DSTEEL = [0.36, 0.38, 0.42, 1], FORGE = [0.22, 0.23, 0.26, 1];
    // smooth tapered felling haft with widened knob swell, leather grip & iron neck collar
    rod(b, -0.09, -0.02, 0.028, 0.023, WOOD, 8);
    rod(b, -0.02, 0.85, 0.023, 0.021, WOOD, 8);
    rod(b, -0.04, 0.16, 0.025, 0.024, LEATH, 8);
    rod(b, 0.68, 0.72, 0.025, 0.026, FORGE, 8);
    // heavy forged eye socket, stout beveled felling poll (-X) & top iron wedge
    bx(b, 0, 0, 0.775, 0.054, 0.042, 0.108, FORGE);
    bx(b, -0.038, 0, 0.775, 0.036, 0.036, 0.078, FORGE);
    bx(b, 0, 0, 0.855, 0.022, 0.012, 0.014, STEEL);
    // broad sweeping curved felling axe blade (+X) with convex honed steel bit
    plate(b, [
      [0.022, 0.726], [0.080, 0.716], [0.135, 0.684], [0.185, 0.654],
      [0.214, 0.706], [0.226, 0.772], [0.214, 0.838], [0.186, 0.884],
      [0.132, 0.854], [0.078, 0.830], [0.022, 0.822],
    ], 0.017, DSTEEL);
    plate(b, [
      [0.166, 0.664], [0.185, 0.654], [0.214, 0.706], [0.226, 0.772],
      [0.214, 0.838], [0.186, 0.884], [0.168, 0.874], [0.192, 0.830],
      [0.202, 0.772], [0.192, 0.712],
    ], 0.0185, HONE);
  },
  pitchfork: (b) => { rod(b, -0.52, 1.24, 0.02, 0.019, WOOD); for (const z of [0.0, 0.44]) rod(b, z - 0.06, z + 0.06, 0.023, 0.023, ROPE_C); bx(b, 0, 0, 1.25, 0.03, 0.24, 0.03, IRON); for (const y of [-0.1, 0, 0.1]) bx(b, 0, y, 1.42, 0.015, 0.015, 0.34, IRON); },
  spear: (b) => { rod(b, -0.48, 1.32, 0.021, 0.019, WOOD); rod(b, -0.06, 0.06, 0.024, 0.024, LEATH); bx(b, 0, 0, 1.34, 0.03, 0.03, 0.08, IRON); blade(b, 1.37, 1.66, 0.06, STEEL, 0.02); },
  sword: (b) => {
    rod(b, -0.06, 0.12, 0.018, 0.021, LEATH);
    b.geo('metal', new THREE.CylinderGeometry(0.03, 0.03, 0.022, 10), new THREE.Matrix4().setPosition(0, 0, -0.085), tintFor('metal', IRON));
    bx(b, 0, 0, 0.13, 0.21, 0.026, 0.024, IRON); for (const s of [-1, 1]) bx(b, s * 0.11, 0, 0.136, 0.026, 0.03, 0.028, [0.46, 0.47, 0.5, 1]);
    blade(b, 0.14, 0.92, 0.05, STEEL, 0.016, 0.62);
    for (const s of [-1, 1]) bx(b, 0, s * 0.0072, 0.46, 0.011, 0.002, 0.52, [0.54, 0.56, 0.6, 1]);
  },
  falchion: (b) => {
    rod(b, -0.05, 0.11, 0.018, 0.021, LEATH); ball(b, 0, 0, -0.075, 0.028, IRON, 1.1, 0.75, 1.1);
    bx(b, 0, 0, 0.12, 0.18, 0.026, 0.024, IRON); bx(b, 0.092, 0, 0.105, 0.02, 0.024, 0.045, IRON);
    plate(b, [[-0.016, 0.13], [0.024, 0.13], [0.03, 0.42], [0.048, 0.66], [0.052, 0.76], [0.014, 0.85], [-0.018, 0.72], [-0.017, 0.42]], 0.012, STEEL);
  },
  mace: (b) => { cylZ(b, 0, 0, 0.25, 0.02, 0.6, DWOOD); ball(b, 0, 0, 0.58, 0.05, IRON); for (let i = 0; i < 4; i++) bx(b, 0, 0, 0.58, 0.15, 0.02, 0.11, STEEL, i * Math.PI / 4); },
  hammer: (b) => { cylZ(b, 0, 0, 0.35, 0.02, 0.85, DWOOD); bx(b, 0, 0, 0.74, 0.22, 0.05, 0.06, IRON); bx(b, 0.13, 0, 0.74, 0.06, 0.06, 0.07, STEEL); bx(b, -0.14, 0, 0.74, 0.08, 0.02, 0.03, STEEL); bx(b, 0, 0, 0.82, 0.02, 0.02, 0.08, STEEL); },
  longsword: (b) => {
    rod(b, -0.07, 0.23, 0.019, 0.022, LEATH); rod(b, 0.06, 0.085, 0.025, 0.025, IRON);
    rod(b, -0.125, -0.07, 0.016, 0.032, IRON, 8); ball(b, 0, 0, -0.13, 0.02, IRON);
    bx(b, 0, 0, 0.24, 0.28, 0.026, 0.024, IRON); for (const s of [-1, 1]) { bx(b, s * 0.145, 0, 0.252, 0.028, 0.028, 0.03, [0.48, 0.49, 0.52, 1]); }
    blade(b, 0.25, 1.24, 0.056, STEEL, 0.018, 0.6);
    for (const s of [-1, 1]) bx(b, 0, s * 0.008, 0.64, 0.012, 0.002, 0.68, [0.54, 0.56, 0.6, 1]);
  },
  wardblade: (b) => {
    const GRIP = [0.24, 0.1, 0.08, 1], GUARD = [0.36, 0.37, 0.4, 1], BRASS = [0.68, 0.55, 0.3, 1], WSTEEL = [0.64, 0.67, 0.65, 1], VEIN = [0.36, 0.54, 0.34, 1];
    rod(b, -0.08, 0.29, 0.022, 0.025, GRIP); rod(b, 0.09, 0.115, 0.028, 0.028, BRASS);
    // faceted warden pommel with brass collar and finial
    rod(b, -0.145, -0.08, 0.02, 0.038, GUARD, 6); rod(b, -0.09, -0.075, 0.027, 0.027, BRASS);
    ball(b, 0, 0, -0.155, 0.02, BRASS);
    // swept iron crossguard with flared quillons and twin blade langets
    bx(b, 0, 0, 0.305, 0.4, 0.036, 0.036, GUARD); bx(b, 0, 0, 0.305, 0.09, 0.044, 0.046, BRASS);
    for (const s of [-1, 1]) {
      const qm = new THREE.Matrix4().makeRotationY(s * -0.22); qm.setPosition(s * 0.22, 0, 0.328);
      b.geo('metal', new THREE.BoxGeometry(0.08, 0.034, 0.032), qm, tintFor('metal', GUARD));
      bx(b, s * 0.042, 0, 0.365, 0.014, 0.028, 0.11, GUARD);
    }
    // forged diamond-bevel greatsword blade with weathered blight-green fuller along both faces
    blade(b, 0.32, 1.56, 0.092, WSTEEL, 0.026, 0.64);
    for (const s of [-1, 1]) {
      bx(b, 0, s * 0.012, 0.78, 0.018, 0.003, 0.78, VEIN);
      bx(b, 0, s * 0.0135, 0.48, 0.032, 0.003, 0.16, BRASS);
    }
  },
  buckler: (b) => { const m = new THREE.Matrix4().makeRotationX(Math.PI / 2); b.geo('white', new THREE.CylinderGeometry(0.17, 0.17, 0.03, 10), m, STEEL); ball(b, 0, 0, 0.02, 0.05, IRON, 1, 1, 0.6); },
  roundshield: (b) => { const m = new THREE.Matrix4().makeRotationX(Math.PI / 2); b.geo('white', new THREE.CylinderGeometry(0.38, 0.38, 0.035, 12), m, [0.78, 0.74, 0.62, 1]); bx(b, 0, 0, 0.02, 0.76, 0.12, 0.01, [0.55, 0.15, 0.1, 1]); ball(b, 0, 0, 0.03, 0.07, IRON, 1, 1, 0.6); },
  heater: (b) => { bx(b, 0, 0.1, 0, 0.5, 0.42, 0.04, [0.82, 0.8, 0.74, 1]); b.tri('white', [-0.25, -0.11, 0.021], [0.25, -0.11, 0.021], [0, -0.4, 0.021], [0, 0], [1, 0], [0.5, 1], [0.82, 0.8, 0.74, 1], [0, 0, 1]); b.tri('white', [-0.25, -0.11, -0.021], [0.25, -0.11, -0.021], [0, -0.4, -0.021], [0, 0], [1, 0], [0.5, 1], [0.5, 0.4, 0.3, 1], [0, 0, -1]); bx(b, 0, 0.0, 0.025, 0.1, 0.7, 0.005, [0.55, 0.12, 0.1, 1]); bx(b, 0, 0.16, 0.025, 0.46, 0.08, 0.005, [0.55, 0.12, 0.1, 1]); },
  dragonshield: (b) => {
    const QSTEEL = [0.34, 0.38, 0.46, 1], BACK = [0.24, 0.22, 0.2, 1], BRASS = [0.84, 0.66, 0.26, 1], AZURE = [0.26, 0.74, 1.0, 1];
    // quenched castle-steel kite/heater body matching heater footprint & thickness (z -0.02..+0.02)
    bx(b, 0, 0.11, 0, 0.5, 0.42, 0.038, QSTEEL);
    b.tri('metal', [-0.25, -0.1, 0.019], [0, -0.4, 0.019], [0.25, -0.1, 0.019], [0, 0], [0.5, 1], [1, 0], tintFor('metal', QSTEEL), [0, 0, 1]);
    b.tri('white', [-0.25, -0.1, -0.019], [0.25, -0.1, -0.019], [0, -0.4, -0.019], [0, 0], [1, 0], [0.5, 1], BACK, [0, 0, -1]);
    for (const s of [-1, 1]) {
      const m = new THREE.Matrix4().makeRotationZ(s * -0.69).setPosition(s * 0.125, -0.25, 0);
      jMetal(b, new THREE.BoxGeometry(0.036, 0.39, 0.044), m, BRASS);
      jMetal(b, new THREE.BoxGeometry(0.032, 0.44, 0.044), new THREE.Matrix4().setPosition(s * 0.244, 0.11, 0), BRASS);
    }
    jMetal(b, new THREE.BoxGeometry(0.52, 0.034, 0.044), new THREE.Matrix4().setPosition(0, 0.315, 0), BRASS);
    // ward-etched brass cross & chevron ribs on face
    jMetal(b, new THREE.BoxGeometry(0.034, 0.62, 0.012), new THREE.Matrix4().setPosition(0, -0.02, 0.024), BRASS);
    jMetal(b, new THREE.BoxGeometry(0.42, 0.034, 0.012), new THREE.Matrix4().setPosition(0, 0.13, 0.024), BRASS);
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.BoxGeometry(0.022, 0.24, 0.01), new THREE.Matrix4().makeRotationZ(s * 0.65).setPosition(s * 0.09, 0.05, 0.024), BRASS);
      jMetal(b, new THREE.BoxGeometry(0.022, 0.2, 0.01), new THREE.Matrix4().makeRotationZ(s * -0.65).setPosition(s * 0.08, 0.21, 0.024), BRASS);
    }
    // central brass ward boss & luminous azure dragonfire-ward crystal
    jMetal(b, new THREE.CylinderGeometry(0.085, 0.095, 0.022, 8), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0.12, 0.026), BRASS);
    jGem(b, new THREE.OctahedronGeometry(0.052, 0), new THREE.Matrix4().makeScale(1, 1.25, 0.55).setPosition(0, 0.12, 0.042), AZURE, true);
  },
  candle: (b) => {
    const TIN = [0.56, 0.57, 0.6, 1], DTIN = [0.44, 0.45, 0.48, 1], WAX = [0.92, 0.87, 0.72, 1];
    rod(b, -0.01, 0.005, 0.044, 0.055, TIN, 10);
    b.geo('metal', new THREE.TorusGeometry(0.053, 0.0045, 5, 12), new THREE.Matrix4().setPosition(0, 0, 0.01), tintFor('metal', TIN));
    b.geo('metal', new THREE.TorusGeometry(0.016, 0.004, 5, 10), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0.066, 0, 0.012), tintFor('metal', DTIN));
    rod(b, 0.005, 0.024, 0.028, 0.026, DTIN, 10);
    rod(b, 0.01, 0.19, 0.023, 0.021, WAX, 10);
    rod(b, 0.125, 0.185, 0.005, 0.006, [0.88, 0.82, 0.66, 1], 6, 0.019, 0.006);
    rod(b, 0.19, 0.215, 0.0035, 0.0025, [0.14, 0.12, 0.1, 1], 5);
  },
  torch: (b) => { cylZ(b, 0, 0, 0.25, 0.023, 0.62, WOOD); cylZ(b, 0, 0, 0.58, 0.055, 0.16, [0.2, 0.13, 0.08, 1]); bx(b, 0, 0, 0.62, 0.08, 0.08, 0.05, [0.35, 0.25, 0.15, 1]); },
  candlelantern: (b) => {
    const TRIM = [0.44, 0.45, 0.48, 1], WAX = [0.92, 0.87, 0.72, 1];
    rod(b, -0.25, -0.23, 0.072, 0.068, IRON, 8);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) bx(b, sx * 0.042, sy * 0.042, -0.13, 0.01, 0.01, 0.2, IRON);
    for (const z of [-0.222, -0.036]) for (const s of [-1, 1]) { bx(b, 0, s * 0.042, z, 0.084, 0.008, 0.01, TRIM); bx(b, s * 0.042, 0, z, 0.008, 0.084, 0.01, TRIM); }
    rod(b, -0.23, -0.214, 0.024, 0.022, TRIM, 8);
    rod(b, -0.23, -0.13, 0.019, 0.018, WAX, 8);
    rod(b, -0.13, -0.115, 0.003, 0.002, [0.14, 0.12, 0.1, 1], 5);
    rod(b, -0.032, -0.02, 0.078, 0.07, IRON, 8);
    rod(b, -0.02, 0.012, 0.068, 0.026, IRON, 8);
    rod(b, 0.012, 0.022, 0.028, 0.022, TRIM, 8);
    b.geo('metal', new THREE.TorusGeometry(0.021, 0.0055, 6, 12), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, 0.042), tintFor('metal', TRIM));
  },
  oillantern: (b) => {
    const BRASS = [0.76, 0.58, 0.26, 1], DBRASS = [0.58, 0.43, 0.19, 1], GLASS = [0.92, 0.86, 0.68, 1];
    const mRod = (z0, z1, r0, r1, col, sides = 12, x = 0, y = 0) => {
      const g = new THREE.CylinderGeometry(r1, r0, z1 - z0, sides); g.rotateX(Math.PI / 2);
      b.geo('metal', g, new THREE.Matrix4().setPosition(x, y, (z0 + z1) / 2), tintFor('metal', col));
    };
    mRod(-0.27, -0.258, 0.082, 0.078, DBRASS, 12);
    mRod(-0.258, -0.212, 0.078, 0.068, BRASS, 12);
    mRod(-0.212, -0.19, 0.068, 0.046, BRASS, 12);
    mRod(-0.222, -0.202, 0.011, 0.011, DBRASS, 8, 0.062, 0);
    rod(b, -0.19, -0.145, 0.042, 0.058, GLASS, 12);
    rod(b, -0.145, -0.1, 0.058, 0.056, GLASS, 12);
    rod(b, -0.1, -0.06, 0.056, 0.042, GLASS, 12);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) mRod(-0.2, -0.052, 0.005, 0.005, DBRASS, 6, sx * 0.046, sy * 0.046);
    b.geo('metal', new THREE.TorusGeometry(0.064, 0.0035, 5, 16), new THREE.Matrix4().setPosition(0, 0, -0.125), tintFor('metal', DBRASS));
    mRod(-0.06, -0.045, 0.052, 0.068, DBRASS, 12);
    mRod(-0.045, -0.032, 0.076, 0.07, BRASS, 12);
    mRod(-0.032, -0.005, 0.064, 0.038, BRASS, 12);
    mRod(-0.005, 0.016, 0.032, 0.03, DBRASS, 10);
    mRod(0.016, 0.03, 0.038, 0.024, BRASS, 10);
    b.geo('metal', new THREE.TorusGeometry(0.022, 0.0055, 6, 12), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, 0.052), tintFor('metal', BRASS));
  },
  oil: (b) => {
    const JUG = [0.55, 0.36, 0.2, 1], JUG2 = [0.46, 0.29, 0.15, 1], CORK = [0.76, 0.62, 0.42, 1];
    b.geo('white', new THREE.CylinderGeometry(0.056, 0.044, 0.035, 10), new THREE.Matrix4().setPosition(0, 0.0175, 0), JUG2);
    b.geo('white', new THREE.CylinderGeometry(0.064, 0.056, 0.07, 10), new THREE.Matrix4().setPosition(0, 0.07, 0), JUG);
    b.geo('white', new THREE.CylinderGeometry(0.026, 0.064, 0.055, 10), new THREE.Matrix4().setPosition(0, 0.1325, 0), JUG);
    b.geo('white', new THREE.CylinderGeometry(0.022, 0.026, 0.052, 8), new THREE.Matrix4().setPosition(0, 0.186, 0), JUG);
    b.geo('white', new THREE.CylinderGeometry(0.027, 0.025, 0.01, 8), new THREE.Matrix4().setPosition(0, 0.217, 0), JUG2);
    b.geo('white', new THREE.TorusGeometry(0.032, 0.007, 6, 12), new THREE.Matrix4().setPosition(0.038, 0.162, 0), JUG2);
    b.geo('white', new THREE.CylinderGeometry(0.019, 0.016, 0.025, 8), new THREE.Matrix4().setPosition(0, 0.2325, 0), CORK);
  },
  // headgear is modelled around the head bone: the head spans y 0.03..0.25, hair reaches y 0.29 and z -0.13
  coif: (b) => { const c = [0.86, 0.83, 0.74, 1], d = [0.78, 0.75, 0.66, 1]; bx(b, 0, 0.262, -0.012, 0.25, 0.065, 0.268, c); bx(b, 0, 0.302, -0.012, 0.21, 0.03, 0.228, c); for (const s of [-1, 1]) bx(b, s * 0.127, 0.155, -0.012, 0.022, 0.2, 0.268, c); bx(b, 0, 0.155, -0.145, 0.25, 0.2, 0.022, c); bx(b, 0, 0.232, 0.121, 0.25, 0.05, 0.02, d); bx(b, 0, 0.022, 0.03, 0.24, 0.016, 0.07, d); },
  hood: (b) => { const c = [0.38, 0.3, 0.22, 1], d = [0.32, 0.25, 0.18, 1]; bx(b, 0, 0.285, -0.02, 0.28, 0.06, 0.3, c); bx(b, 0, 0.325, -0.035, 0.2, 0.035, 0.22, c); for (const s of [-1, 1]) { bx(b, s * 0.139, 0.12, -0.02, 0.026, 0.32, 0.3, c); bx(b, s * 0.118, 0.13, 0.132, 0.045, 0.27, 0.03, d); } bx(b, 0, 0.12, -0.169, 0.28, 0.32, 0.026, c); bx(b, 0, 0.258, 0.132, 0.28, 0.06, 0.03, d); const m = new THREE.Matrix4().makeRotationX(0.35); m.setPosition(0, 0.0, -0.21); b.geo('white', new THREE.BoxGeometry(0.07, 0.24, 0.06), m, c); },
  straw: (b) => { const c = [0.82, 0.68, 0.4, 1], m = new THREE.Matrix4(); m.setPosition(0, 0.012, 0); b.geo('hay', new THREE.CylinderGeometry(0.2, 0.21, 0.02, 14), m, c); const m2 = new THREE.Matrix4(); m2.setPosition(0, 0.06, 0); b.geo('hay', new THREE.CylinderGeometry(0.085, 0.11, 0.09, 12), m2, [0.78, 0.64, 0.37, 1]); const m3 = new THREE.Matrix4(); m3.setPosition(0, 0.03, 0); b.geo('white', new THREE.CylinderGeometry(0.112, 0.112, 0.025, 12), m3, [0.45, 0.2, 0.15, 1]); },
  beret: (b) => { const g = new THREE.SphereGeometry(0.13, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), m = new THREE.Matrix4().makeScale(1, 0.35, 1); m.setPosition(0, 0.012, 0); b.geo('cloth', g, m, [0.36, 0.14, 0.12, 1]); const m2 = new THREE.Matrix4(); m2.setPosition(0, 0.012, 0); b.geo('cloth', new THREE.CylinderGeometry(0.1, 0.1, 0.02, 12), m2, [0.3, 0.11, 0.1, 1]); },
  wimple: (b) => { const c = [0.9, 0.86, 0.76, 1], d = [0.8, 0.76, 0.66, 1]; bx(b, 0, 0.27, -0.02, 0.26, 0.06, 0.28, c); for (const s of [-1, 1]) bx(b, s * 0.13, 0.15, -0.02, 0.024, 0.26, 0.28, c); bx(b, 0, 0.15, -0.16, 0.26, 0.26, 0.024, c); bx(b, 0, 0.02, 0.0, 0.3, 0.05, 0.32, d); bx(b, 0, 0.205, 0.12, 0.2, 0.03, 0.02, d); },
  leathercap: (b) => { const c = [0.45, 0.3, 0.18, 1], d = [0.36, 0.24, 0.14, 1]; bx(b, 0, 0.276, -0.012, 0.248, 0.058, 0.26, c); for (const s of [-1, 1]) { bx(b, s * 0.125, 0.226, -0.012, 0.02, 0.062, 0.262, d); bx(b, s * 0.127, 0.155, 0.0, 0.02, 0.1, 0.09, c); } bx(b, 0, 0.226, 0.121, 0.25, 0.062, 0.02, d); bx(b, 0, 0.226, -0.144, 0.25, 0.062, 0.02, d); bx(b, 0, 0.312, -0.012, 0.05, 0.02, 0.05, d); },
  // worn helmets are modelled on the male head (crown above the brow at y 0.18, skull top 0.26, crop hair 0.27, head centred
  // at z 0.03, ears at x ±0.09, nose at z 0.15); rig.js fits them to other heads
  kettlehat: (b) => { const c = [0.62, 0.63, 0.66, 1], d = [0.5, 0.5, 0.53, 1], Y = 0.197, Z = 0.028, M = (sx, sy, sz, y) => new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(0, y, Z);
    // the round crown, a band where it meets the brim, and the brim sloping down all round (each shell seen from both sides)
    const dome = () => new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    b.geo('white', dome(), M(0.094, 0.092, 0.12, Y), c); b.geo('white', flipGeo(dome()), M(0.09, 0.088, 0.116, Y), d);
    b.geo('white', new THREE.CylinderGeometry(1, 1, 0.016, 16, 1, true), M(0.097, 1, 0.123, Y + 0.008), d);
    const brim = () => new THREE.CylinderGeometry(1, 1.62, 0.03, 16, 1, true);
    b.geo('white', brim(), M(0.094, 1, 0.12, Y - 0.015), c); b.geo('white', flipGeo(brim()), M(0.094, 1, 0.12, Y - 0.019), d); },
  greathelm: (b) => { const c = [0.5, 0.51, 0.54, 1], k = [0.04, 0.04, 0.05, 1], br = [0.62, 0.5, 0.26, 1], RX = 0.116, RZ = 0.136, Z = 0.03, zf = Z + RZ * Math.cos(Math.PI / 8);
    const M = (sx, sy, sz, y) => new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(0, y, Z), oct = (rt, rb, h, open) => new THREE.CylinderGeometry(rt, rb, h, 8, 1, open, Math.PI / 8);
    b.geo('white', oct(1, 1, 0.32, true), M(RX, 1, RZ, 0.125), c); b.geo('white', flipGeo(oct(1, 1, 0.32, true)), M(RX - 0.004, 1, RZ - 0.004, 0.125), k);
    b.geo('white', oct(0.78, 1, 0.04, false), M(RX, 1, RZ, 0.305), c);
    b.geo('white', oct(1, 1, 0.026, true), M(RX + 0.006, 1, RZ + 0.006, -0.022), br);
    for (const s of [-1, 1]) bx(b, s * 0.04, 0.158, zf - 0.003, 0.06, 0.016, 0.012, k);
    bx(b, 0, 0.12, zf - 0.001, 0.02, 0.27, 0.012, br); bx(b, 0, 0.19, zf - 0.001, 0.15, 0.018, 0.012, br);
    for (let i = 0; i < 6; i++) bx(b, 0.032 + (i % 3) * 0.02, 0.06 + Math.floor(i / 3) * 0.026, zf - 0.003, 0.01, 0.01, 0.012, k); },
  mailcoif: (b) => {
    const c = [0.74, 0.76, 0.8, 1], d = [0.36, 0.38, 0.42, 1], Y = 0.19, Z = 0.024;
    const M = (sx, sy, sz, y) => new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(0, y, Z);
    const dome = () => new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    b.geo('metal', dome(), M(0.105, 0.102, 0.128, Y), tintFor('metal', c));
    b.geo('metal', flipGeo(dome()), M(0.101, 0.098, 0.124, Y), tintFor('metal', d));
    // open-face mail wrap covering cheeks, ears and back of neck
    const wrap = () => new THREE.CylinderGeometry(1, 1.1, 0.18, 14, 1, true, 0.62, Math.PI * 2 - 1.24);
    b.geo('metal', wrap(), M(0.105, 1, 0.128, Y - 0.09), tintFor('metal', c));
    b.geo('metal', flipGeo(wrap()), M(0.101, 1, 0.124, Y - 0.09), tintFor('metal', d));
    // chin ventail & leather brow-strap
    const chin = () => new THREE.CylinderGeometry(1.06, 1.16, 0.055, 14, 1, true);
    b.geo('metal', chin(), M(0.102, 1, 0.118, 0.025), tintFor('metal', c));
    b.geo('metal', flipGeo(chin()), M(0.098, 1, 0.114, 0.025), tintFor('metal', d));
    b.geo('white', new THREE.CylinderGeometry(1.02, 1.02, 0.018, 14, 1, true), M(0.106, 1, 0.13, Y + 0.012), LEATH);
  },
  barbute: (b) => {
    const c = [0.76, 0.79, 0.84, 1], d = [0.22, 0.24, 0.28, 1], br = [0.85, 0.68, 0.28, 1], Y = 0.192, Z = 0.026, RX = 0.106, RZ = 0.132;
    const qOut = (mat, p0, p1, p2, p3, col, inv = false) => {
      const mx = (p0[0] + p1[0] + p2[0] + p3[0]) * 0.25, my = (p0[1] + p1[1] + p2[1] + p3[1]) * 0.25 - (Y - 0.03), mz = (p0[2] + p1[2] + p2[2] + p3[2]) * 0.25 - Z;
      const l = Math.hypot(mx, my, mz) || 1, sg = inv ? -1 : 1;
      b.quad(mat, p0, p1, p2, p3, [0, 0], [1, 1], [mx / l * sg, my / l * sg, mz / l * sg], col);
    };
    // smooth continuous Italian barbute shell: rounded dome + curved nape + inward-swept cheek guards framing a classic T-opening
    const loft = (rScale, col, inv) => {
      const NA = 24, NR = 11, rows = [];
      for (let j = 0; j <= NR; j++) {
        const v = j / NR, row = [];
        for (let i = 0; i <= NA; i++) {
          const u = i / NA;
          const open = v < 0.45 ? 0 : v < 0.56 ? 0.52 * ((v - 0.45) / 0.11) : 0.52 - 0.34 * ((v - 0.56) / 0.44);
          const a = open + u * (Math.PI * 2 - open * 2);
          let py, rx, rz;
          if (v <= 0.45) {
            const phi = (v / 0.45) * (Math.PI / 2);
            py = Y + Math.cos(phi) * 0.108;
            rx = Math.sin(phi) * RX;
            rz = Math.sin(phi) * RZ;
          } else {
            const t = (v - 0.45) / 0.55;
            py = Y - t * 0.168;
            const flare = 1 + 0.08 * t * t;
            const cheekIn = Math.cos(a) > 0.3 ? (1 - 0.12 * t) : 1;
            rx = RX * flare * cheekIn;
            rz = RZ * (1 + 0.06 * t);
          }
          row.push([Math.sin(a) * rx * rScale, py, Z + Math.cos(a) * rz * rScale]);
        }
        rows.push(row);
      }
      for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) qOut('metal', rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i], col, inv);
      return rows;
    };
    const outer = loft(1.0, c, false);
    loft(0.955, d, true);
    // curved arched medial ridge hugging the dome contour
    for (let k = 0; k < 10; k++) {
      const a0 = -0.85 + (k / 10) * 1.9, a1 = -0.85 + ((k + 1) / 10) * 1.9;
      const p0 = [0, Y + Math.cos(a0) * 0.114, Z + Math.sin(a0) * 0.138];
      const p1 = [0, Y + Math.cos(a1) * 0.114, Z + Math.sin(a1) * 0.138];
      const q0 = [0, Y + Math.cos(a0) * 0.102, Z + Math.sin(a0) * 0.126];
      const q1 = [0, Y + Math.cos(a1) * 0.102, Z + Math.sin(a1) * 0.126];
      for (const s of [-1, 1]) b.quad('metal', p0, p1, [q1[0] + 0.007 * s, q1[1], q1[2]], [q0[0] + 0.007 * s, q0[1], q0[2]], [0, 0], [1, 1], [s * 0.85, 0.5, 0], c);
    }
    // curved brass border along bottom rim
    const bot = outer[outer.length - 1];
    for (let i = 0; i < bot.length - 1; i++) {
      const a = bot[i], c2 = bot[i + 1];
      qOut('metal', [a[0] * 1.015, a[1] + 0.012, a[2]], [c2[0] * 1.015, c2[1] + 0.012, c2[2]], [c2[0] * 1.02, c2[1] - 0.003, c2[2]], [a[0] * 1.02, a[1] - 0.003, a[2]], br, false);
    }
  },
  sallet: (b) => {
    const c = [0.76, 0.8, 0.86, 1], d = [0.20, 0.22, 0.26, 1], br = [0.86, 0.7, 0.3, 1], k = [0.04, 0.04, 0.05, 1];
    const Y = 0.194, Z = 0.024, RX = 0.106, RZ = 0.132;
    const qOut = (mat, p0, p1, p2, p3, col, inv = false) => {
      const mx = (p0[0] + p1[0] + p2[0] + p3[0]) * 0.25, my = (p0[1] + p1[1] + p2[1] + p3[1]) * 0.25 - (Y - 0.04), mz = (p0[2] + p1[2] + p2[2] + p3[2]) * 0.25 - Z;
      const l = Math.hypot(mx, my, mz) || 1, sg = inv ? -1 : 1;
      b.quad(mat, p0, p1, p2, p3, [0, 0], [1, 1], [mx / l * sg, my / l * sg, mz / l * sg], col);
    };
    // continuous sculpted Gothic sallet shell: smooth rounded skull sweeping seamlessly into a flared rear lobster-tail
    const loftShell = (sc, col, inv) => {
      const NA = 24, NR = 12, rows = [];
      for (let j = 0; j <= NR; j++) {
        const v = j / NR, row = [];
        for (let i = 0; i <= NA; i++) {
          const a = (i / NA) * Math.PI * 2;
          const backK = Math.max(0, -Math.cos(a)), back2 = backK * backK;
          let py, rx, rz, zOff = 0;
          if (v <= 0.48) {
            const phi = (v / 0.48) * (Math.PI / 2);
            const ridge = Math.pow(Math.abs(Math.cos(a)), 6) * 0.007 * Math.sin(phi * 1.15);
            py = Y + Math.cos(phi) * 0.108 + ridge;
            rx = Math.sin(phi) * RX;
            rz = Math.sin(phi) * RZ;
          } else {
            const t = (v - 0.48) / 0.52, t2 = t * t;
            const drop = 0.036 + 0.058 * (1 - Math.max(0, Math.cos(a))) + 0.052 * back2;
            py = Y - t * drop;
            rx = RX * (1 + 0.09 * t2 * (0.4 + 0.6 * backK));
            rz = RZ * (1 + 0.06 * t);
            zOff = -0.105 * t2 * back2;
          }
          row.push([Math.sin(a) * rx * sc, py, Z + (Math.cos(a) * rz + zOff) * sc]);
        }
        rows.push(row);
      }
      for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) qOut('metal', rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i], col, inv);
      return rows;
    };
    const outer = loftShell(1.0, c, false);
    loftShell(0.955, d, true);

    // crisp curved Gothic comb hugging the exact dome contour from brow to occiput
    for (let s = 0; s < 12; s++) {
      const a0 = -0.95 + (s / 12) * 2.1, a1 = -0.95 + ((s + 1) / 12) * 2.1;
      const h0 = 0.014 * Math.sin((s / 12) * Math.PI), h1 = 0.014 * Math.sin(((s + 1) / 12) * Math.PI);
      const p0 = [0, Y + Math.cos(a0) * (0.108 + h0), Z + Math.sin(a0) * (0.132 + h0)];
      const p1 = [0, Y + Math.cos(a1) * (0.108 + h1), Z + Math.sin(a1) * (0.132 + h1)];
      const q0 = [0, Y + Math.cos(a0) * 0.102, Z + Math.sin(a0) * 0.126];
      const q1 = [0, Y + Math.cos(a1) * 0.102, Z + Math.sin(a1) * 0.126];
      for (const sd of [-1, 1]) b.quad('metal', p0, p1, [q1[0] + 0.006 * sd, q1[1], q1[2]], [q0[0] + 0.006 * sd, q0[1], q0[2]], [0, 0], [1, 1], [sd * 0.85, 0.5, 0], c);
    }

    // curved wrap-around Gothic visor pivoted at both temples with recessed dark eye slit
    const VSEG = 14, vArc = 1.22;
    const vProfile = [
      [0.205, 1.03, 0.002],
      [0.180, 1.06, 0.018],
      [0.168, 1.03, 0.006],
      [0.155, 1.03, 0.006],
      [0.140, 1.09, 0.022],
      [0.116, 1.02, 0.004],
    ];
    const vRows = vProfile.map(([py, rMul, zProw]) => {
      const row = [];
      for (let i = 0; i <= VSEG; i++) {
        const u = i / VSEG, a = -vArc + u * vArc * 2;
        const ca = Math.cos(a), prow = Math.pow(Math.max(0, ca), 2.2);
        const yPivot = 0.172 + (py - 0.172) * (0.42 + 0.58 * Math.pow(Math.max(0, ca), 0.7));
        row.push([Math.sin(a) * RX * rMul, yPivot, Z + ca * RZ * rMul + zProw * prow]);
      }
      return row;
    });
    for (let j = 0; j < vRows.length - 1; j++) {
      const col = j === 2 ? k : c, mat = j === 2 ? 'white' : 'metal';
      for (let i = 0; i < VSEG; i++) qOut(mat, vRows[j][i], vRows[j][i + 1], vRows[j + 1][i + 1], vRows[j + 1][i], col, false);
    }
    // curved brass trim along brow & temple pivot rivets
    for (let i = 0; i < VSEG; i++) {
      const a = vRows[0][i], c2 = vRows[0][i + 1];
      qOut('metal', [a[0] * 1.01, a[1] + 0.007, a[2] + 0.002], [c2[0] * 1.01, c2[1] + 0.007, c2[2] + 0.002], [c2[0] * 1.01, c2[1] - 0.002, c2[2] + 0.002], [a[0] * 1.01, a[1] - 0.002, a[2] + 0.002], br, false);
    }
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.CylinderGeometry(0.011, 0.011, 0.012, 8), new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(s * (RX * 1.04), 0.172, Z + 0.032), br);
    }
    // brass trim along swept rear tail rim
    const tailRow = outer[outer.length - 1];
    for (let i = 0; i < tailRow.length - 1; i++) {
      const a = tailRow[i], c2 = tailRow[i + 1];
      if (a[2] > Z + 0.02 && c2[2] > Z + 0.02) continue;
      qOut('metal', [a[0] * 1.012, a[1] + 0.009, a[2] - 0.002], [c2[0] * 1.012, c2[1] + 0.009, c2[2] - 0.002], [c2[0] * 1.016, c2[1] - 0.002, c2[2] - 0.002], [a[0] * 1.016, a[1] - 0.002, a[2] - 0.002], br, false);
    }
  },
  bascinet: (b) => {
    const c = [0.75, 0.78, 0.84, 1], d = [0.18, 0.2, 0.24, 1], br = [0.85, 0.68, 0.28, 1], k = [0.04, 0.04, 0.05, 1], Y = 0.188, Z = 0.024, RX = 0.108, RZ = 0.132;
    const qOut = (mat, p0, p1, p2, p3, col, inv = false) => {
      const mx = (p0[0] + p1[0] + p2[0] + p3[0]) * 0.25, my = (p0[1] + p1[1] + p2[1] + p3[1]) * 0.25 - (Y - 0.02), mz = (p0[2] + p1[2] + p2[2] + p3[2]) * 0.25 - Z;
      const l = Math.hypot(mx, my, mz) || 1, sg = inv ? -1 : 1;
      b.quad(mat, p0, p1, p2, p3, [0, 0], [1, 1], [mx / l * sg, my / l * sg, mz / l * sg], col);
    };
    // seamless ogival (pointed-arch) bascinet skull & neck shell
    const loftOgive = (sc, col, inv) => {
      const NA = 20, NR = 11, rows = [];
      for (let j = 0; j <= NR; j++) {
        const v = j / NR, row = [];
        let py, rx, rz, zShift = 0;
        if (v <= 0.58) {
          const u = v / 0.58;
          py = Y + Math.pow(1 - u, 0.82) * 0.156;
          const r = Math.pow(Math.sin(u * Math.PI * 0.5), 0.78);
          rx = RX * r; rz = RZ * r;
          zShift = -0.012 * (1 - u);
        } else {
          const t = (v - 0.58) / 0.42;
          py = Y - t * 0.145;
          rx = RX * (1 + 0.07 * t); rz = RZ * (1 + 0.06 * t);
        }
        for (let i = 0; i <= NA; i++) {
          const a = (i / NA) * Math.PI * 2;
          row.push([Math.sin(a) * rx * sc, py, Z + zShift + Math.cos(a) * rz * sc]);
        }
        rows.push(row);
      }
      for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) qOut('metal', rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i], col, inv);
    };
    loftOgive(1.0, c, false);
    loftOgive(0.955, d, true);
    // flared mail aventail collar
    const M = (sx, sy, sz, y) => new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(0, y, Z);
    b.geo('metal', new THREE.CylinderGeometry(1.06, 1.24, 0.09, 16, 1, true), M(RX, 1, RZ * 0.97, 0.052), tintFor('metal', [0.64, 0.66, 0.72, 1]));
    // pointed houndskull beaked visor seamlessly meeting the face
    const beak = new THREE.ConeGeometry(0.096, 0.142, 4); beak.rotateY(Math.PI / 4); beak.rotateX(Math.PI / 2);
    jMetal(b, beak, new THREE.Matrix4().makeScale(0.96, 1.08, 1).setPosition(0, 0.138, Z + 0.158), c);
    // recessed eye slits, brass temple pivots & breathing vents
    for (const s of [-1, 1]) {
      bx(b, s * 0.036, 0.172, Z + 0.146, 0.054, 0.012, 0.022, k, s * -0.2);
      jMetal(b, new THREE.CylinderGeometry(0.012, 0.012, 0.014, 8), new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(s * 0.112, 0.168, Z + 0.035), br);
    }
    for (let i = 0; i < 4; i++) bx(b, 0.032 + (i % 2) * 0.018, 0.12 + Math.floor(i / 2) * 0.018, Z + 0.174 - i * 0.006, 0.008, 0.008, 0.014, k);
  },
  marshalhelm: (b) => {
    const dk = [0.34, 0.36, 0.42, 1], inner = [0.1, 0.1, 0.12, 1], gold = [0.92, 0.74, 0.26, 1], crim = [0.68, 0.1, 0.12, 1], k = [0.03, 0.03, 0.04, 1], Y = 0.188, Z = 0.026;
    const M = (sx, sy, sz, y) => new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(0, y, Z);
    const dome = () => new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    b.geo('metal', dome(), M(0.112, 0.124, 0.136, Y), tintFor('metal', dk));
    const cyl = () => new THREE.CylinderGeometry(1, 1.03, 0.18, 16, 1, true);
    b.geo('metal', cyl(), M(0.112, 1, 0.136, Y - 0.088), tintFor('metal', dk));
    b.geo('metal', flipGeo(cyl()), M(0.107, 1, 0.131, Y - 0.088), tintFor('metal', inner));
    // armored gorget collar & sculpted prow visor
    b.geo('metal', new THREE.CylinderGeometry(1.03, 1.18, 0.06, 16, 1, true), M(0.11, 1, 0.13, 0.032), tintFor('metal', dk));
    const prow = new THREE.ConeGeometry(0.095, 0.09, 4); prow.rotateY(Math.PI / 4); prow.rotateX(Math.PI / 2);
    jMetal(b, prow, new THREE.Matrix4().makeScale(0.95, 1.15, 1).setPosition(0, 0.132, Z + 0.148), dk);
    for (const s of [-1, 1]) bx(b, s * 0.038, 0.168, Z + 0.146, 0.058, 0.013, 0.022, k, s * -0.2);
    // gilded crown band & nasal ridge
    b.geo('metal', new THREE.CylinderGeometry(1.02, 1.02, 0.022, 16, 1, true), M(0.113, 1, 0.137, Y + 0.014), tintFor('metal', gold));
    jMetal(b, new THREE.BoxGeometry(0.016, 0.14, 0.026), new THREE.Matrix4().setPosition(0, 0.15, Z + 0.162), gold);
    // curved arched crimson & gold crest hugging the dome contour (zero floating plank!)
    for (let s = 0; s < 10; s++) {
      const a0 = -0.82 + (s / 10) * 1.85, a1 = -0.82 + ((s + 1) / 10) * 1.85;
      const h0 = 0.042 * Math.sin((s / 10) * Math.PI), h1 = 0.042 * Math.sin(((s + 1) / 10) * Math.PI);
      const b0 = [0, Y + Math.cos(a0) * 0.122, Z + Math.sin(a0) * 0.134], b1 = [0, Y + Math.cos(a1) * 0.122, Z + Math.sin(a1) * 0.134];
      const t0 = [0, Y + Math.cos(a0) * (0.126 + h0), Z + Math.sin(a0) * (0.138 + h0)], t1 = [0, Y + Math.cos(a1) * (0.126 + h1), Z + Math.sin(a1) * (0.138 + h1)];
      for (const sd of [-1, 1]) {
        b.quad('cloth', [t0[0] + sd * 0.008, t0[1], t0[2]], [t1[0] + sd * 0.008, t1[1], t1[2]], [b1[0] + sd * 0.012, b1[1], b1[2]], [b0[0] + sd * 0.012, b0[1], b0[2]], [0, 0], [1, 1], [sd, 0.2, 0], crim);
        b.quad('metal', [b0[0] + sd * 0.014, b0[1] + 0.004, b0[2]], [b1[0] + sd * 0.014, b1[1] + 0.004, b1[2]], [b1[0] + sd * 0.014, b1[1] - 0.006, b1[2]], [b0[0] + sd * 0.014, b0[1] - 0.006, b0[2]], [0, 0], [1, 1], [sd, 0.2, 0], gold);
      }
    }
    // dramatic gilded wings sweeping upward & back from both temples
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.CylinderGeometry(0.018, 0.018, 0.02, 8), new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(s * 0.114, 0.215, Z + 0.02), gold);
      for (let f = 0; f < 4; f++) {
        const len = 0.13 + f * 0.028, y = 0.245 + f * 0.034, z = Z - 0.01 - f * 0.028, x = s * (0.135 + f * 0.016);
        const wm = new THREE.Matrix4().makeRotationZ(s * -(0.35 + f * 0.06)).multiply(new THREE.Matrix4().makeRotationX(-0.35 - f * 0.08)).setPosition(x, y, z);
        jMetal(b, new THREE.BoxGeometry(0.012, len, 0.036), wm, gold);
      }
    }
  },
  kingcrown: (b) => {
    const gold = [0.92, 0.74, 0.24, 1], dgold = [0.76, 0.58, 0.16, 1], ruby = [0.92, 0.12, 0.16, 1], sapph = [0.16, 0.42, 0.96, 1];
    const Y = 0.236, Z = 0.028, RX = 0.104, RZ = 0.122;
    const M = (sx, sy, sz, y) => new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(0, y, Z);
    // open-top golden circlet band (seen from inside and outside so hair flows cleanly through)
    const band = () => new THREE.CylinderGeometry(1.06, 1.0, 0.048, 16, 1, true);
    b.geo('metal', band(), M(RX, 1, RZ, Y), tintFor('metal', gold));
    b.geo('metal', flipGeo(band()), M(RX - 0.004, 1, RZ - 0.004, Y), tintFor('metal', dgold));
    // beaded upper & lower gold rims (true oval rings with uniform circular tube cross-section)
    for (const [dy, sc] of [[-0.024, 1.01], [0.024, 1.065]]) {
      b.geo('metal', ovalTorus(RX * sc, RZ * sc, 0.0055, 6, 20), new THREE.Matrix4().setPosition(0, Y + dy, Z), tintFor('metal', dgold));
    }
    // 8 golden trefoil/fleur-de-lis spires + alternating rubies & sapphires around the band
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, front = i === 0;
      const sx = Math.sin(a) * RX * 1.06, sz = Z + Math.cos(a) * RZ * 1.06;
      const h = front ? 0.068 : i % 2 === 0 ? 0.052 : 0.036;
      const sp = new THREE.Matrix4().makeRotationY(a).setPosition(sx, Y + 0.024 + h * 0.5, sz);
      jMetal(b, new THREE.ConeGeometry(front ? 0.018 : 0.013, h, 4), sp, gold);
      jMetal(b, new THREE.SphereGeometry(front ? 0.011 : 0.0075, 6, 5), new THREE.Matrix4().setPosition(sx, Y + 0.024 + h + 0.005, sz), gold);
      if (front) jMetal(b, new THREE.BoxGeometry(0.032, 0.01, 0.01), new THREE.Matrix4().setPosition(sx, Y + 0.024 + h * 0.72, sz), gold);
      // inset ruby / sapphire gem on the circlet face
      const gx = Math.sin(a) * (RX * 1.03 + 0.005), gz = Z + Math.cos(a) * (RZ * 1.03 + 0.005);
      jGem(b, new THREE.OctahedronGeometry(front ? 0.014 : 0.011, 0), new THREE.Matrix4().makeRotationY(a).setPosition(gx, Y, gz), i % 2 === 0 ? ruby : sapph, front);
    }
  },
  chainshirt: (b) => {
    const c = [0.5, 0.52, 0.56, 1], d = [0.36, 0.38, 0.42, 1];
    bx(b, 0, 0.026, 0.02, 0.42, 0.048, 0.62, c);
    for (const s of [-1, 1]) bx(b, s * 0.3, 0.022, -0.15, 0.2, 0.042, 0.14, d);
    bx(b, 0, 0.054, -0.22, 0.15, 0.012, 0.055, LEATH);
    bx(b, 0, 0.052, 0.08, 0.43, 0.012, 0.045, LEATH);
    jMetal(b, new THREE.BoxGeometry(0.042, 0.016, 0.048), new THREE.Matrix4().setPosition(0, 0.056, 0.08), IRON);
  },
  lightplate: (b) => {
    const st = [0.64, 0.66, 0.7, 1], pad = [0.34, 0.3, 0.24, 1], br = [0.76, 0.58, 0.26, 1];
    // padded under-tunic & sleeves
    bx(b, 0, 0.02, 0.04, 0.42, 0.04, 0.66, pad);
    for (const s of [-1, 1]) bx(b, s * 0.31, 0.018, -0.15, 0.22, 0.036, 0.14, pad);
    // shaped steel breastplate & twin spaulders
    jMetal(b, new THREE.BoxGeometry(0.36, 0.044, 0.38), new THREE.Matrix4().setPosition(0, 0.042, -0.06), st);
    jMetal(b, new THREE.BoxGeometry(0.32, 0.028, 0.16), new THREE.Matrix4().setPosition(0, 0.048, -0.06), [0.72, 0.75, 0.8, 1]);
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.SphereGeometry(0.09, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.Matrix4().makeScale(1.1, 0.55, 1).setPosition(s * 0.24, 0.038, -0.17), st);
      bx(b, s * 0.11, 0.064, -0.22, 0.035, 0.01, 0.12, LEATH);
    }
    bx(b, 0, 0.05, 0.16, 0.43, 0.014, 0.048, LEATH);
    jMetal(b, new THREE.BoxGeometry(0.048, 0.02, 0.052), new THREE.Matrix4().setPosition(0, 0.054, 0.16), br);
  },
  heavyplate: (b) => {
    const st = [0.56, 0.59, 0.65, 1], hi = [0.72, 0.75, 0.82, 1], br = [0.8, 0.62, 0.26, 1];
    // sculpted fluted steel cuirass with raised central tapul ridge
    jMetal(b, new THREE.BoxGeometry(0.4, 0.056, 0.42), new THREE.Matrix4().setPosition(0, 0.036, -0.07), st);
    jMetal(b, new THREE.BoxGeometry(0.04, 0.026, 0.36), new THREE.Matrix4().setPosition(0, 0.064, -0.07), hi);
    // layered articulated fauld lames skirt
    for (let i = 0; i < 3; i++) jMetal(b, new THREE.BoxGeometry(0.42 + i * 0.02, 0.048, 0.08), new THREE.Matrix4().setPosition(0, 0.032, 0.18 + i * 0.085), i % 2 ? hi : st);
    // heavy pauldrons, haute-pieces & full steel vambraces
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.SphereGeometry(0.11, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.Matrix4().makeScale(1.15, 0.65, 1.05).setPosition(s * 0.25, 0.042, -0.17), st);
      jMetal(b, new THREE.BoxGeometry(0.24, 0.044, 0.13), new THREE.Matrix4().setPosition(s * 0.33, 0.028, -0.15), hi);
      jMetal(b, new THREE.BoxGeometry(0.014, 0.022, 0.38), new THREE.Matrix4().setPosition(s * 0.195, 0.06, -0.07), br);
    }
    // gorget collar & gilded waist belt buckle
    jMetal(b, new THREE.BoxGeometry(0.2, 0.028, 0.07), new THREE.Matrix4().setPosition(0, 0.064, -0.27), hi);
    bx(b, 0, 0.062, 0.13, 0.43, 0.014, 0.045, LEATH);
    jMetal(b, new THREE.BoxGeometry(0.05, 0.02, 0.05), new THREE.Matrix4().setPosition(0, 0.066, 0.13), br);
  },
  lightgreaves: (b) => {
    const wool = [0.34, 0.32, 0.28, 1], st = [0.62, 0.64, 0.68, 1];
    bx(b, 0, 0.022, -0.3, 0.36, 0.044, 0.1, wool);
    for (const s of [-1, 1]) {
      bx(b, s * 0.095, 0.022, 0.05, 0.15, 0.044, 0.62, wool);
      jMetal(b, new THREE.BoxGeometry(0.14, 0.036, 0.3), new THREE.Matrix4().setPosition(s * 0.095, 0.04, 0.2), st);
      jMetal(b, new THREE.SphereGeometry(0.068, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.Matrix4().makeScale(1, 0.55, 1.05).setPosition(s * 0.095, 0.042, 0.01), st);
      bx(b, s * 0.095, 0.056, 0.14, 0.15, 0.008, 0.026, LEATH);
    }
  },
  heavygreaves: (b) => {
    const st = [0.54, 0.57, 0.63, 1], hi = [0.7, 0.73, 0.8, 1], br = [0.78, 0.6, 0.26, 1];
    bx(b, 0, 0.024, -0.3, 0.37, 0.046, 0.1, [0.36, 0.38, 0.42, 1]);
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.BoxGeometry(0.16, 0.052, 0.26), new THREE.Matrix4().setPosition(s * 0.098, 0.032, -0.14), st);
      jMetal(b, new THREE.SphereGeometry(0.078, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.Matrix4().makeScale(1.05, 0.62, 1.1).setPosition(s * 0.098, 0.046, 0.02), hi);
      jMetal(b, new THREE.BoxGeometry(0.15, 0.048, 0.32), new THREE.Matrix4().setPosition(s * 0.098, 0.03, 0.22), st);
      jMetal(b, new THREE.BoxGeometry(0.022, 0.016, 0.28), new THREE.Matrix4().setPosition(s * 0.098, 0.056, 0.22), br);
    }
  },
  sabatons: (b) => {
    const st = [0.54, 0.57, 0.62, 1], hi = [0.7, 0.73, 0.8, 1], sole = [0.16, 0.14, 0.13, 1], br = [0.78, 0.6, 0.26, 1];
    for (const s of [-1, 1]) {
      bx(b, s * 0.084, 0.011, 0.045, 0.106, 0.022, 0.28, sole);
      // laminated overlapping steel foot-lames
      for (let i = 0; i < 4; i++) jMetal(b, new THREE.BoxGeometry(0.096 - i * 0.005, 0.048 - i * 0.005, 0.062), new THREE.Matrix4().setPosition(s * 0.084, 0.048 - i * 0.003, -0.015 + i * 0.054), i % 2 ? hi : st);
      // armored ankle shaft & brass instep buckle
      jMetal(b, new THREE.BoxGeometry(0.098, 0.24, 0.105), new THREE.Matrix4().setPosition(s * 0.084, 0.15, -0.046), st);
      jMetal(b, new THREE.BoxGeometry(0.108, 0.028, 0.114), new THREE.Matrix4().setPosition(s * 0.084, 0.27, -0.046), hi);
      jMetal(b, new THREE.BoxGeometry(0.016, 0.018, 0.024), new THREE.Matrix4().setPosition(s * 0.134, 0.072, 0.02), br);
    }
  },
  ...BAGS,
  ...CLOAK_MODELS,
  ...JEWEL_MODELS,
  apple: (b) => { ball(b, 0, 0.05, 0, 0.05, [0.7, 0.12, 0.08, 1]); bx(b, 0, 0.11, 0, 0.008, 0.025, 0.008, DWOOD); },
  turnip: (b) => { ball(b, 0, 0.05, 0, 0.055, [0.85, 0.78, 0.82, 1], 1, 0.9, 1); bx(b, 0, 0.1, 0, 0.03, 0.06, 0.012, [0.3, 0.5, 0.2, 1]); },
  bread: (b) => { ball(b, 0, 0.05, 0, 0.07, [0.62, 0.4, 0.2, 1], 1, 0.7, 2.1); },
  cheese: (b) => { b.geo('white', new THREE.CylinderGeometry(0.16, 0.16, 0.09, 10), new THREE.Matrix4().setPosition(0, 0.045, 0), [0.85, 0.7, 0.3, 1]); },
  pork: (b) => { bx(b, 0, 0.04, 0, 0.12, 0.08, 0.26, [0.72, 0.38, 0.34, 1]); bx(b, 0.061, 0.04, 0, 0.005, 0.08, 0.24, [0.9, 0.85, 0.78, 1]); },
  fish: (b) => { const tc = [0.45, 0.4, 0.32, 1]; ball(b, 0, 0.02, 0, 0.05, [0.55, 0.5, 0.42, 1], 0.6, 0.35, 3.2); b.tri('white', [0, 0.02, 0.15], [0, 0.07, 0.24], [0, -0.03, 0.24], [0, 0], [1, 0], [0, 1], tc); b.tri('white', [0, 0.02, 0.15], [0, -0.03, 0.24], [0, 0.07, 0.24], [0, 0], [0, 1], [1, 0], tc); },
  berries: (b) => { for (let i = 0; i < 6; i++) ball(b, Math.cos(i * 2) * 0.03, 0.02 + (i % 2) * 0.02, Math.sin(i * 2) * 0.03, 0.022, [0.45, 0.06, 0.12, 1]); },
  mushroom: (b) => { bx(b, 0, 0.035, 0, 0.025, 0.07, 0.025, [0.9, 0.88, 0.8, 1]); ball(b, 0, 0.075, 0, 0.05, [0.82, 0.8, 0.68, 1], 1, 0.45, 1); },
  glowcap: (b) => { b.cyl('white', 0, 0, 0, 0.03, 0.2, 6, { col: [0.85, 0.8, 0.7, 1] }); b.cone('white', 0, 0.2, 0, 0.12, 0.08, 7, { col: [0.55, 1.0, 0.45, 2] }); },
  waterskin: (b) => { ball(b, 0, 0.08, 0, 0.08, [0.45, 0.3, 0.18, 1], 0.9, 1, 1.4); cylZ(b, 0, 0.08, 0.15, 0.02, 0.06, [0.25, 0.18, 0.12, 1]); },
  ale: (b) => { b.geo('white', new THREE.CylinderGeometry(0.04, 0.045, 0.2, 7), new THREE.Matrix4().setPosition(0, 0.1, 0), [0.25, 0.3, 0.16, 1]); b.geo('white', new THREE.CylinderGeometry(0.015, 0.03, 0.08, 6), new THREE.Matrix4().setPosition(0, 0.24, 0), [0.25, 0.3, 0.16, 1]); },
  wine: (b) => { b.geo('white', new THREE.CylinderGeometry(0.04, 0.05, 0.2, 7), new THREE.Matrix4().setPosition(0, 0.1, 0), [0.35, 0.1, 0.12, 1]); b.geo('white', new THREE.CylinderGeometry(0.015, 0.03, 0.08, 6), new THREE.Matrix4().setPosition(0, 0.24, 0), [0.35, 0.1, 0.12, 1]); },
  rag: (b) => { bx(b, 0, 0.01, 0, 0.16, 0.02, 0.14, [0.72, 0.66, 0.54, 1], 0.3); bx(b, 0.02, 0.025, 0.01, 0.1, 0.015, 0.09, [0.62, 0.56, 0.46, 1], 0.9); },
  bandage: (b) => { b.geo('white', new THREE.CylinderGeometry(0.04, 0.04, 0.07, 8), new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(0, 0.04, 0), [0.92, 0.9, 0.84, 1]); },
  herbs: (b) => { for (let i = 0; i < 5; i++) bx(b, (i - 2) * 0.015, 0.015, 0, 0.012, 0.012, 0.16, [0.3 + i * 0.04, 0.5, 0.2, 1], (i - 2) * 0.15); bx(b, 0, 0.02, -0.02, 0.06, 0.02, 0.02, [0.7, 0.6, 0.4, 1]); },
  poultice: (b) => { ball(b, 0, 0.04, 0, 0.045, [0.85, 0.82, 0.7, 1], 1, 0.8, 1); bx(b, 0, 0.085, 0, 0.03, 0.02, 0.03, [0.5, 0.35, 0.2, 1]); },
  whetstone: (b) => { bx(b, 0, 0.02, 0, 0.05, 0.03, 0.15, [0.45, 0.45, 0.48, 1]); },
  sewkit: (b) => { cylZ(b, 0, 0.03, 0, 0.03, 0.16, [0.55, 0.42, 0.3, 1]); bx(b, 0, 0.065, 0, 0.004, 0.004, 0.12, STEEL); },
  shortbow: (b, unstrung) => bowModel(b, 0.68, [0.5, 0.33, 0.18, 1], unstrung),
  warbow: (b, unstrung) => bowModel(b, 0.86, [0.42, 0.28, 0.16, 1], unstrung),
  crossbow: (b) => { bx(b, 0, 0, 0.0, 0.06, 0.07, 0.66, WOOD); bx(b, 0, -0.05, -0.2, 0.05, 0.08, 0.18, DWOOD); bx(b, 0, 0.04, 0.05, 0.03, 0.01, 0.46, DWOOD); bx(b, 0, -0.045, 0.02, 0.012, 0.05, 0.02, IRON);
    for (const s of [-1, 1]) { const m = new THREE.Matrix4().makeRotationY(s * 0.25); m.setPosition(s * 0.17, 0.02, 0.29); b.geo('white', new THREE.BoxGeometry(0.34, 0.03, 0.035), m, IRON); }
    for (const s of [-1, 1]) { const m = new THREE.Matrix4().makeRotationY(s * -0.78); m.setPosition(s * 0.17, 0.045, 0.19); b.geo('white', new THREE.BoxGeometry(0.42, 0.006, 0.006), m, [0.85, 0.82, 0.72, 1]); }
    bx(b, 0, 0, 0.36, 0.08, 0.015, 0.03, IRON); },
  arrow: (b) => { for (const s of [-1, 0, 1]) { const x = s * 0.025; cylZ(b, x, 0.02, 0, 0.006, 0.72, [0.72, 0.6, 0.42, 1], 4); bx(b, x, 0.02, 0.37, 0.018, 0.01, 0.04, IRON); bx(b, x, 0.035, -0.31, 0.004, 0.035, 0.09, [0.85, 0.85, 0.8, 1]); bx(b, x, 0.005, -0.31, 0.004, 0.035, 0.09, [0.75, 0.2, 0.15, 1]); } },
  bolt: (b) => { for (const s of [-1, 0, 1]) { const x = s * 0.028; cylZ(b, x, 0.02, 0, 0.009, 0.4, [0.6, 0.48, 0.32, 1], 4); bx(b, x, 0.02, 0.215, 0.022, 0.022, 0.05, IRON); bx(b, x, 0.03, -0.17, 0.004, 0.03, 0.06, [0.75, 0.72, 0.65, 1]); } },
  throwknife: (b) => { for (const s of [-1, 1]) { const x = s * 0.03; bx(b, x, 0.01, -0.08, 0.025, 0.012, 0.1, LEATH); blade(b, -0.02, 0.17, 0.035, STEEL, 0.014, 0.66, x, 0.01); } },
  shafts: (b) => { for (let i = 0; i < 7; i++) { const top = i >= 4, x = top ? (i - 5) * 0.026 : (i - 1.5) * 0.026, y = top ? 0.036 : 0.014; cylZ(b, x, y, 0, 0.011, 0.7, i % 2 ? [0.82, 0.7, 0.5, 1] : [0.74, 0.62, 0.42, 1], 5); } bx(b, 0, 0.026, 0.12, 0.12, 0.05, 0.03, ROPE_C); bx(b, 0, 0.026, -0.16, 0.12, 0.05, 0.03, ROPE_C); },
  arrowhead: (b) => { for (const [x, z, r] of [[-0.035, 0, 0.3], [0.03, 0.02, -0.4], [0, -0.04, 1.6]]) { const m = new THREE.Matrix4().makeRotationY(r); m.setPosition(x, 0.008, z); const g = new THREE.ConeGeometry(0.018, 0.07, 4); g.rotateX(Math.PI / 2); b.geo('white', g, m, [0.88, 0.84, 0.72, 1]); } },
  feather: (b) => { for (const [x, r, c] of [[-0.03, 0.25, [0.95, 0.94, 0.9, 1]], [0, -0.1, [0.75, 0.72, 0.68, 1]], [0.03, 0.4, [0.92, 0.9, 0.86, 1]]]) { const m = new THREE.Matrix4().makeRotationY(r); m.setPosition(x, 0.006, 0); b.geo('white', new THREE.BoxGeometry(0.035, 0.004, 0.15), m, c); const q = new THREE.Matrix4().makeRotationY(r); q.setPosition(x, 0.009, 0); b.geo('white', new THREE.BoxGeometry(0.004, 0.004, 0.17), q, [0.85, 0.82, 0.7, 1]); } },
  pelt: (b) => {
    const sh = new THREE.Shape(), N = 14;
    for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2, leg = (Math.abs(Math.sin(a * 2)) > 0.92) ? 0.05 : 0, r = 0.12 + 0.025 * Math.sin(a * 3 + 1) + leg; const x = Math.cos(a) * r * 1.15, y = Math.sin(a) * r * 0.85; i ? sh.lineTo(x, y) : sh.moveTo(x, y); }
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false, curveSegments: 2 }); g.userData.flat = true;
    const m = new THREE.Matrix4().makeRotationX(-Math.PI / 2); m.setPosition(0, 0.004, 0); b.geo('white', g, m, [0.42, 0.29, 0.18, 1]);
    const m2 = new THREE.Matrix4().makeRotationX(-Math.PI / 2); m2.scale(new THREE.Vector3(0.7, 0.6, 1)); m2.setPosition(0.01, 0.017, 0.0); b.geo('white', g, m2, [0.55, 0.42, 0.3, 1]);
  },
  antler: (b) => { const c = [0.84, 0.78, 0.66, 1], seg = (x0, y0, z0, x1, y1, z1, r) => { const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz); const g = new THREE.CylinderGeometry(r * 0.75, r, L, 5); const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz / L)); const m = new THREE.Matrix4().compose(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), q, new THREE.Vector3(1, 1, 1)); b.geo('white', g, m, c); };
    seg(0, 0.02, -0.12, 0.02, 0.03, 0.1, 0.018); seg(0.02, 0.03, 0.1, -0.02, 0.04, 0.2, 0.014); seg(0.01, 0.025, -0.02, 0.09, 0.03, 0.04, 0.011); seg(0.015, 0.03, 0.06, 0.1, 0.035, 0.12, 0.01); seg(0, 0.02, -0.12, -0.05, 0.02, -0.16, 0.022); },
  firewood: (b) => { for (const [x, y] of [[-0.06, 0.06], [0.06, 0.06], [0, 0.16]]) { const m = new THREE.Matrix4().makeRotationZ(Math.PI / 2); m.setPosition(0, y, x); b.geo('white', new THREE.CylinderGeometry(0.06, 0.065, 0.5, 6), m, [0.55, 0.4, 0.28, 1]); } },
  ironore: (b) => {
    const ROCK = [0.24, 0.22, 0.23, 1], RUST = [0.40, 0.20, 0.11, 1], ORE = [0.44, 0.47, 0.52, 1], PYR = [0.74, 0.58, 0.26, 1];
    const mk = (x, y, z, sx, sy, sz, rx, ry, rz, col) => {
      const g = new THREE.IcosahedronGeometry(0.5, 0); g.userData.flat = true;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
      b.geo('white', g, m, col);
    };
    mk(0.0, 0.048, 0.0, 0.145, 0.105, 0.135, 0.3, 0.4, 0.2, ROCK);
    mk(-0.045, 0.042, 0.032, 0.095, 0.082, 0.088, 0.8, 1.1, 0.4, RUST);
    mk(0.042, 0.056, -0.022, 0.090, 0.075, 0.085, 0.2, 1.8, 0.7, ORE);
    mk(-0.014, 0.072, 0.020, 0.072, 0.055, 0.065, 1.2, 0.5, 0.9, ORE);
    mk(0.026, 0.064, 0.038, 0.036, 0.030, 0.034, 0.6, 2.1, 0.3, PYR);
  },
  ironbar: (b) => {
    const BASE = [0.44, 0.46, 0.50, 1], TOP = [0.62, 0.65, 0.70, 1], EDGE = [0.34, 0.36, 0.40, 1];
    // Trapezoidal smelted iron ingot: wider base, beveled top face & stamped forge fuller
    jMetal(b, new THREE.BoxGeometry(0.115, 0.028, 0.275), new THREE.Matrix4().setPosition(0, 0.015, 0), BASE);
    jMetal(b, new THREE.BoxGeometry(0.094, 0.024, 0.245), new THREE.Matrix4().setPosition(0, 0.039, 0), TOP);
    jMetal(b, new THREE.BoxGeometry(0.072, 0.008, 0.215), new THREE.Matrix4().setPosition(0, 0.052, 0), EDGE);
    // Subtle forged ridge bars across top
    for (const z of [-0.065, 0, 0.065]) jMetal(b, new THREE.BoxGeometry(0.068, 0.006, 0.014), new THREE.Matrix4().setPosition(0, 0.055, z), TOP);
  },
  rawmeat: (b) => { ball(b, 0, 0.05, 0.02, 0.07, [0.72, 0.18, 0.18, 1], 1, 0.7, 1.5); bx(b, 0, 0.05, -0.12, 0.03, 0.03, 0.1, [0.92, 0.88, 0.8, 1]); ball(b, 0, 0.05, -0.17, 0.025, [0.92, 0.88, 0.8, 1]); },
  cookedmeat: (b) => { ball(b, 0, 0.05, 0.02, 0.07, [0.45, 0.24, 0.12, 1], 1, 0.7, 1.5); bx(b, 0, 0.05, -0.12, 0.03, 0.03, 0.1, [0.92, 0.88, 0.8, 1]); ball(b, 0, 0.05, -0.17, 0.025, [0.92, 0.88, 0.8, 1]); },
  map: (b) => { bx(b, 0, 0.006, 0, 0.3, 0.012, 0.24, [0.85, 0.78, 0.6, 1]); bx(b, 0.05, 0.013, 0.02, 0.1, 0.002, 0.08, [0.5, 0.4, 0.28, 1]); bx(b, -0.06, 0.013, -0.04, 0.08, 0.002, 0.06, [0.55, 0.45, 0.3, 1]); },
  kingkey: (b) => {
    const gold = [0.9, 0.72, 0.24, 1], iron = [0.3, 0.31, 0.36, 1], ruby = [0.92, 0.12, 0.16, 1];
    // ornate crowned golden bow at -z
    jMetal(b, new THREE.TorusGeometry(0.042, 0.01, 6, 14), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0.014, -0.075), gold);
    jMetal(b, new THREE.BoxGeometry(0.046, 0.012, 0.016), new THREE.Matrix4().setPosition(0, 0.014, -0.124), gold);
    for (const dx of [-0.018, 0, 0.018]) jMetal(b, new THREE.ConeGeometry(0.008, dx === 0 ? 0.026 : 0.018, 4), new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(dx, 0.014, -0.14), gold);
    jGem(b, new THREE.OctahedronGeometry(0.013, 0), new THREE.Matrix4().setPosition(0, 0.018, -0.075), ruby, true);
    // forged dark iron barrel shaft + gilded collars + royal double-ward teeth at +z
    jMetal(b, new THREE.CylinderGeometry(0.01, 0.011, 0.165, 8), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0.014, 0.045), iron);
    for (const z of [-0.032, 0.02, 0.125]) jMetal(b, new THREE.CylinderGeometry(0.015, 0.015, 0.012, 8), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0.014, z), gold);
    jMetal(b, new THREE.BoxGeometry(0.048, 0.01, 0.042), new THREE.Matrix4().setPosition(0.028, 0.014, 0.095), gold);
    jMetal(b, new THREE.BoxGeometry(0.022, 0.012, 0.016), new THREE.Matrix4().setPosition(0.044, 0.014, 0.082), iron);
    jMetal(b, new THREE.BoxGeometry(0.032, 0.01, 0.024), new THREE.Matrix4().setPosition(-0.02, 0.014, 0.095), gold);
  },
  dragonmap: (b) => {
    const parch = [0.88, 0.8, 0.62, 1], ink = [0.68, 0.1, 0.1, 1], gold = [0.86, 0.68, 0.24, 1], wax = [0.76, 0.08, 0.1, 1];
    bx(b, 0, 0.008, 0, 0.3, 0.012, 0.24, parch);
    // gilded parchment scroll rollers along left & right edges
    for (const s of [-1, 1]) {
      b.geo('white', new THREE.CylinderGeometry(0.022, 0.022, 0.26, 10), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(s * 0.155, 0.018, 0), [0.8, 0.72, 0.54, 1]);
      for (const sz of [-1, 1]) jMetal(b, new THREE.SphereGeometry(0.018, 8, 6), new THREE.Matrix4().setPosition(s * 0.155, 0.018, sz * 0.138), gold);
    }
    // crimson campaign lines, border & bold dragon-lair X marker
    bx(b, 0, 0.016, -0.09, 0.24, 0.003, 0.008, ink); bx(b, 0, 0.016, 0.09, 0.24, 0.003, 0.008, ink);
    bx(b, -0.05, 0.016, -0.02, 0.09, 0.003, 0.05, [0.58, 0.44, 0.28, 1]);
    bx(b, 0.03, 0.017, 0.01, 0.09, 0.004, 0.014, ink, 0.78);
    bx(b, 0.03, 0.017, 0.01, 0.09, 0.004, 0.014, ink, -0.78);
    // crimson wax seal & ribbon
    bx(b, -0.08, 0.017, 0.05, 0.016, 0.004, 0.1, wax);
    b.geo('white', new THREE.CylinderGeometry(0.028, 0.03, 0.01, 10), new THREE.Matrix4().setPosition(-0.08, 0.02, 0.05), wax);
    jMetal(b, new THREE.CylinderGeometry(0.016, 0.016, 0.006, 8), new THREE.Matrix4().setPosition(-0.08, 0.025, 0.05), gold);
  },
  minemap: (b) => {
    const parch = [0.82, 0.78, 0.72, 1], ink = [0.36, 0.18, 0.56, 1], gold = [0.86, 0.68, 0.24, 1], wax = [0.46, 0.16, 0.68, 1];
    bx(b, 0, 0.008, 0, 0.3, 0.012, 0.24, parch);
    for (const s of [-1, 1]) {
      b.geo('white', new THREE.CylinderGeometry(0.022, 0.022, 0.26, 10), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(s * 0.155, 0.018, 0), [0.48, 0.44, 0.52, 1]);
      for (const sz of [-1, 1]) jMetal(b, new THREE.SphereGeometry(0.018, 8, 6), new THREE.Matrix4().setPosition(s * 0.155, 0.018, sz * 0.138), gold);
    }
    // royal deep-delve survey lines, mountain peaks & amethyst-violet X mark
    bx(b, 0, 0.016, -0.09, 0.24, 0.003, 0.008, ink); bx(b, 0, 0.016, 0.09, 0.24, 0.003, 0.008, ink);
    bx(b, -0.05, 0.016, -0.02, 0.08, 0.003, 0.05, [0.42, 0.38, 0.46, 1]);
    bx(b, 0.04, 0.017, 0.01, 0.095, 0.004, 0.014, ink, 0.78);
    bx(b, 0.04, 0.017, 0.01, 0.095, 0.004, 0.014, ink, -0.78);
    // violet wax seal & gilded emblem
    bx(b, -0.08, 0.017, 0.05, 0.016, 0.004, 0.1, wax);
    b.geo('white', new THREE.CylinderGeometry(0.028, 0.03, 0.01, 10), new THREE.Matrix4().setPosition(-0.08, 0.02, 0.05), wax);
    jMetal(b, new THREE.CylinderGeometry(0.016, 0.016, 0.006, 8), new THREE.Matrix4().setPosition(-0.08, 0.025, 0.05), gold);
  },
  note_castle: (b) => {
    const parch = [0.89, 0.82, 0.66, 1], ink = [0.36, 0.24, 0.16, 1], wax = [0.74, 0.12, 0.12, 1], gold = [0.84, 0.68, 0.26, 1];
    // folded cream garrison dispatch with dark ink script lines and crimson wax seal
    bx(b, 0, 0.007, 0, 0.16, 0.012, 0.24, parch);
    bx(b, 0, 0.014, -0.04, 0.145, 0.005, 0.11, [0.84, 0.77, 0.6, 1]);
    for (const z of [-0.075, -0.045, -0.015, 0.035]) bx(b, 0, 0.017, z, 0.10, 0.002, 0.009, ink);
    b.geo('white', new THREE.CylinderGeometry(0.024, 0.026, 0.009, 10), new THREE.Matrix4().setPosition(0.03, 0.019, 0.065), wax);
    jMetal(b, new THREE.CylinderGeometry(0.012, 0.012, 0.005, 6), new THREE.Matrix4().setPosition(0.03, 0.024, 0.065), gold);
  },
  note_miniboss: (b) => {
    const parch = [0.84, 0.75, 0.56, 1], ink = [0.32, 0.18, 0.12, 1], wax = [0.82, 0.44, 0.12, 1];
    // tavern bounty notice with crossed warning mark and amber wax seal
    bx(b, 0, 0.007, 0, 0.16, 0.012, 0.24, parch);
    bx(b, 0, 0.014, -0.06, 0.11, 0.003, 0.012, ink);
    bx(b, 0, 0.014, -0.025, 0.09, 0.003, 0.01, ink);
    bx(b, -0.01, 0.015, 0.04, 0.075, 0.003, 0.012, [0.68, 0.14, 0.1, 1], 0.78);
    bx(b, -0.01, 0.015, 0.04, 0.075, 0.003, 0.012, [0.68, 0.14, 0.1, 1], -0.78);
    b.geo('white', new THREE.CylinderGeometry(0.023, 0.025, 0.009, 10), new THREE.Matrix4().setPosition(0.042, 0.019, -0.085), wax);
  },
  note_treasure: (b) => {
    const parch = [0.82, 0.74, 0.54, 1], twine = [0.58, 0.48, 0.3, 1], ink = [0.22, 0.32, 0.18, 1], wax = [0.2, 0.58, 0.34, 1], gold = [0.88, 0.72, 0.28, 1];
    // twine-tied folded charcoal treasure sketch with emerald-gold seal & dotted trail
    bx(b, 0, 0.007, 0, 0.16, 0.013, 0.24, parch);
    bx(b, 0, 0.015, 0, 0.166, 0.005, 0.012, twine);
    bx(b, 0, 0.015, 0, 0.012, 0.005, 0.246, twine);
    bx(b, -0.035, 0.015, -0.055, 0.06, 0.003, 0.01, ink, 0.75);
    bx(b, -0.035, 0.015, -0.055, 0.06, 0.003, 0.01, ink, -0.75);
    b.geo('white', new THREE.CylinderGeometry(0.024, 0.026, 0.01, 10), new THREE.Matrix4().setPosition(0, 0.02, 0), wax);
    jMetal(b, new THREE.CylinderGeometry(0.013, 0.013, 0.005, 8), new THREE.Matrix4().setPosition(0, 0.025, 0), gold);
  },
  // ---- the newer arms: right hand at the origin, edges and axe bits toward +x, points toward +z
  messer: (b) => {
    bx(b, 0, 0, -0.005, 0.034, 0.026, 0.16, WOOD); for (const z of [-0.05, 0.035]) bx(b, 0, 0, z, 0.01, 0.032, 0.01, STEEL);
    bx(b, -0.008, 0, -0.095, 0.05, 0.028, 0.028, IRON); bx(b, 0, 0, 0.082, 0.13, 0.024, 0.022, IRON); bx(b, 0, 0.026, 0.082, 0.012, 0.03, 0.012, IRON);
    plate(b, [[-0.017, 0.09], [0.024, 0.09], [0.031, 0.56], [0.027, 0.67], [0.01, 0.75], [-0.017, 0.69]], 0.012, STEEL);
  },
  cleaver: (b) => {
    rod(b, -0.09, 0.05, 0.017, 0.019, DWOOD); for (const z of [-0.05, 0.02]) bx(b, 0, 0, z, 0.008, 0.042, 0.008, STEEL); bx(b, 0, 0, 0.06, 0.03, 0.024, 0.03, IRON);
    plate(b, [[-0.014, 0.065], [0.1, 0.075], [0.108, 0.29], [-0.014, 0.295]], 0.008, STEEL, [[0.0, 0.25], [0.018, 0.25], [0.018, 0.27], [0.0, 0.27]]);
  },
  morningstar: (b) => {
    rod(b, -0.14, 0.58, 0.021, 0.026, DWOOD); rod(b, -0.15, 0.05, 0.024, 0.024, LEATH);
    for (const z of [-0.155, 0.08, 0.52]) rod(b, z - 0.015, z + 0.015, 0.03, 0.03, IRON);
    ball(b, 0, 0, 0.645, 0.068, [0.34, 0.24, 0.15, 1], 1, 1, 1.15); rod(b, 0.6, 0.62, 0.072, 0.072, IRON, 10); rod(b, 0.67, 0.69, 0.07, 0.07, IRON, 10);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; spike(b, Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.645, Math.cos(a), Math.sin(a), 0, 0.075, 0.013, STEEL); }
    for (let i = 0; i < 4; i++) { const a = (i + 0.5) / 4 * Math.PI * 2; for (const dz of [-1, 1]) spike(b, Math.cos(a) * 0.045, Math.sin(a) * 0.045, 0.645 + dz * 0.05, Math.cos(a), Math.sin(a), dz * 0.9, 0.06, 0.011, STEEL); }
    spike(b, 0, 0, 0.72, 0, 0, 1, 0.08, 0.013, STEEL);
  },
  // the flail as it lies (the one in a hand swings its own head: flail_haft + flail_chain)
  flail: (b) => { flailHaft(b); const p = []; for (let i = 0; i <= 6; i++) { const a = i / 6 * 1.25; p.push([0.24 - Math.cos(a) * 0.24, 0.48 + Math.sin(a) * 0.24]); } chain(b, p); const e = p[6]; spikedBall(b, e[0] + 0.055, 0, e[1] + 0.02, 0.056); },
  flail_haft: (b) => flailHaft(b),
  flail_chain: (b) => { const p = []; for (let i = 0; i <= 6; i++) p.push([0, i * 0.046]); chain(b, p); spikedBall(b, 0, 0, 0.335, 0.056); },
  warpick: (b) => {
    rod(b, -0.12, 0.6, 0.019, 0.021, DWOOD); rod(b, -0.12, 0.06, 0.023, 0.023, LEATH); rod(b, -0.14, -0.11, 0.027, 0.025, IRON);
    for (const s of [-1, 1]) bx(b, 0, s * 0.021, 0.44, 0.014, 0.006, 0.26, IRON);
    bx(b, 0, 0, 0.6, 0.05, 0.046, 0.07, IRON);
    plate(b, [[0.022, 0.575], [0.12, 0.565], [0.2, 0.535], [0.27, 0.48], [0.205, 0.565], [0.12, 0.615], [0.022, 0.625]], 0.026, STEEL);
    bx(b, -0.06, 0, 0.6, 0.07, 0.04, 0.042, IRON); bx(b, -0.1, 0, 0.6, 0.018, 0.056, 0.056, STEEL);
    spike(b, 0, 0, 0.63, 0, 0, 1, 0.09, 0.016, STEEL);
  },
  zweihander: (b) => {
    rod(b, -0.33, 0.0, 0.021, 0.023, LEATH); rod(b, -0.18, -0.16, 0.025, 0.025, IRON); ball(b, 0, 0, -0.37, 0.034, IRON, 1, 1, 1.35);
    bx(b, 0, 0, 0.025, 0.44, 0.03, 0.03, IRON); for (const s of [-1, 1]) { bx(b, s * 0.225, 0, 0.055, 0.03, 0.03, 0.07, IRON); ball(b, s * 0.225, 0, 0.095, 0.02, IRON); }
    bx(b, 0, 0, 0.14, 0.05, 0.022, 0.19, LEATH);
    for (const s of [-1, 1]) plate(b, [[s * 0.026, 0.23], [s * 0.075, 0.215], [s * 0.06, 0.25], [s * 0.026, 0.255]], 0.016, STEEL);
    blade(b, 0.24, 1.38, 0.058, STEEL, 0.018); for (const s of [-1, 1]) bx(b, 0, s * 0.0095, 0.75, 0.016, 0.002, 0.85, [0.52, 0.54, 0.58, 1]);
  },
  estoc: (b) => {
    rod(b, -0.27, 0.0, 0.019, 0.021, LEATH); ball(b, 0, 0, -0.3, 0.03, IRON, 1, 1, 1.2);
    bx(b, 0, 0, 0.025, 0.25, 0.024, 0.024, IRON); for (const s of [-1, 1]) bx(b, s * 0.125, 0, 0.05, 0.02, 0.024, 0.06, IRON);
    rod(b, 0.035, 0.07, 0.022, 0.02, IRON); rod(b, 0.06, 1.22, 0.016, 0.003, STEEL, 4);
  },
  poleaxe: (b) => {
    rod(b, -0.58, 1.42, 0.021, 0.02, ASH); spike(b, 0, 0, -0.57, 0, 0, -1, 0.1, 0.022, IRON);
    for (const z of [0.0, 0.42]) rod(b, z - 0.06, z + 0.06, 0.024, 0.024, LEATH);
    rod(b, 0.72, 0.74, 0.065, 0.065, IRON, 10);
    for (const s of [-1, 1]) { bx(b, s * 0.021, 0, 1.18, 0.006, 0.016, 0.48, IRON); bx(b, 0, s * 0.021, 1.18, 0.016, 0.006, 0.48, IRON); }
    bx(b, 0, 0, 1.43, 0.052, 0.05, 0.1, IRON);
    plate(b, [[0.025, 1.38], [0.1, 1.35], [0.16, 1.32], [0.17, 1.43], [0.16, 1.54], [0.1, 1.49], [0.025, 1.47]], 0.016, STEEL);
    bx(b, -0.065, 0, 1.43, 0.08, 0.044, 0.044, IRON); bx(b, -0.112, 0, 1.43, 0.02, 0.064, 0.064, STEEL);
    rod(b, 1.48, 1.74, 0.02, 0.002, STEEL, 4);
  },
  halberd: (b) => {
    rod(b, -0.62, 1.66, 0.021, 0.02, ASH); rod(b, -0.66, -0.58, 0.024, 0.022, IRON);
    for (const z of [0.0, 0.44]) rod(b, z - 0.06, z + 0.06, 0.024, 0.024, LEATH);
    for (const s of [-1, 1]) { bx(b, s * 0.021, 0, 1.4, 0.006, 0.016, 0.52, IRON); bx(b, 0, s * 0.021, 1.4, 0.016, 0.006, 0.52, IRON); }
    bx(b, 0, 0, 1.62, 0.05, 0.048, 0.2, IRON);
    plate(b, [[0.024, 1.53], [0.11, 1.5], [0.2, 1.44], [0.215, 1.52], [0.205, 1.62], [0.215, 1.72], [0.11, 1.67], [0.024, 1.7]], 0.014, STEEL);
    plate(b, [[-0.024, 1.6], [-0.1, 1.62], [-0.16, 1.56], [-0.1, 1.66], [-0.024, 1.69]], 0.018, STEEL);
    rod(b, 1.71, 2.02, 0.022, 0.002, STEEL, 4);
  },
  glaive: (b) => {
    rod(b, -0.5, 1.38, 0.021, 0.02, ASH); rod(b, -0.53, -0.47, 0.024, 0.024, IRON);
    for (const z of [0.0, 0.44]) rod(b, z - 0.05, z + 0.05, 0.024, 0.024, LEATH);
    rod(b, 1.24, 1.3, 0.03, 0.042, [0.55, 0.12, 0.1, 1]); rod(b, 1.3, 1.42, 0.026, 0.024, IRON);
    plate(b, [[-0.022, 1.4], [0.04, 1.4], [0.072, 1.56], [0.08, 1.74], [0.06, 1.88], [0.015, 2.0], [-0.02, 1.9], [-0.024, 1.66]], 0.013, STEEL);
    plate(b, [[-0.022, 1.5], [-0.1, 1.47], [-0.06, 1.53], [-0.022, 1.57]], 0.014, STEEL);
  },
  warscythe: (b) => {
    rod(b, -0.46, 1.3, 0.025, 0.022, [0.48, 0.38, 0.26, 1]); bx(b, -0.06, 0, 0.5, 0.11, 0.026, 0.03, DWOOD);
    rod(b, 1.2, 1.32, 0.03, 0.03, ROPE_C); rod(b, 1.32, 1.37, 0.03, 0.028, IRON);
    plate(b, [[-0.012, 1.3], [0.03, 1.32], [0.065, 1.5], [0.088, 1.7], [0.075, 1.86], [0.025, 1.98], [0.0, 1.97], [0.03, 1.84], [0.035, 1.68], [0.012, 1.5], [-0.015, 1.36]], 0.009, [0.55, 0.55, 0.57, 1]);
  },
  boarspear: (b) => {
    rod(b, -0.56, 1.4, 0.022, 0.021, ASH); rod(b, -0.58, -0.52, 0.025, 0.025, IRON);
    for (const z of [0.0, 0.45]) rod(b, z - 0.07, z + 0.07, 0.025, 0.025, ROPE_C);
    rod(b, 1.36, 1.46, 0.026, 0.023, IRON); bx(b, 0, 0, 1.45, 0.26, 0.022, 0.024, IRON); for (const s of [-1, 1]) bx(b, s * 0.13, 0, 1.45, 0.02, 0.03, 0.034, IRON);
    plate(b, [[0, 1.47], [0.045, 1.52], [0.058, 1.6], [0.04, 1.71], [0, 1.8], [-0.04, 1.71], [-0.058, 1.6], [-0.045, 1.52]], 0.012, STEEL);
    rod(b, 1.47, 1.76, 0.012, 0.004, STEEL, 4);
  },
  daneaxe: (b) => {
    rod(b, -0.42, 1.04, 0.022, 0.02, ASH); rod(b, -0.44, -0.39, 0.025, 0.024, IRON); rod(b, -0.36, -0.04, 0.025, 0.025, LEATH);
    bx(b, 0, 0, 0.97, 0.05, 0.046, 0.13, IRON); bx(b, -0.032, 0, 0.97, 0.02, 0.04, 0.07, IRON);
    plate(b, [[0.022, 0.92], [0.07, 0.93], [0.13, 0.86], [0.2, 0.79], [0.23, 0.86], [0.248, 0.97], [0.232, 1.09], [0.2, 1.16], [0.13, 1.07], [0.07, 1.02], [0.022, 1.02]], 0.012, STEEL);
  },
  quarterstaff: (b) => { rod(b, -0.72, 1.22, 0.024, 0.024, [0.52, 0.38, 0.24, 1]); for (const [a, c] of [[-0.72, -0.64], [1.14, 1.22]]) rod(b, a, c, 0.027, 0.027, IRON); },
  javelin: (b) => { for (const x of [-0.03, 0, 0.03]) javelin1(b, x); },
  javelin_1: (b) => javelin1(b),
  // ---- upgraded late-game weapons & troll greatclub ----
  trollclub: (b) => {
    const BARK_T = [0.68, 0.56, 0.42, 1], RIRON = [0.34, 0.26, 0.22, 1], MOSS = [0.24, 0.38, 0.16, 1];
    const barkSeg = (z0, z1, r0, r1, ox = 0, oy = 0, rx = 0, ry = 0) => {
      const g = new THREE.CylinderGeometry(r1, r0, z1 - z0, 7); g.rotateX(Math.PI / 2);
      const m = new THREE.Matrix4().makeRotationY(ry).multiply(new THREE.Matrix4().makeRotationX(rx)).setPosition(ox, oy, (z0 + z1) / 2);
      b.geo('bark', g, m, BARK_T);
    };
    // tapered graspable handle & compact root-knob pommel (right hand hold: -0.02, left hand grip: -0.20)
    barkSeg(-0.32, 0.22, 0.026, 0.038);
    b.geo('bark', new THREE.IcosahedronGeometry(0.040, 1), new THREE.Matrix4().makeScale(1.06, 0.94, 1.12).setPosition(0, 0, -0.33), [0.58, 0.48, 0.36, 1]);
    for (const z of [-0.20, -0.02]) rod(b, z - 0.06, z + 0.06, 0.031, 0.033, LEATH, 7);
    // massive widening gnarled oak trunk into huge bulbous head
    barkSeg(0.20, 0.68, 0.038, 0.076, 0.006, 0.004, 0.02, -0.02);
    barkSeg(0.64, 1.16, 0.076, 0.118, -0.005, -0.004, -0.015, 0.025);
    barkSeg(1.12, 1.44, 0.118, 0.104, 0.004, 0.005);
    b.geo('bark', new THREE.IcosahedronGeometry(0.128, 1), new THREE.Matrix4().makeScale(1.06, 0.96, 1.24).setPosition(0.005, 0.004, 1.32), BARK_T);
    // natural oak knots / burls along the trunk
    for (const [x, y, z, r] of [[0.072, 0.025, 0.86, 0.036], [-0.084, -0.03, 1.10, 0.042], [0.055, -0.078, 1.24, 0.04], [-0.05, 0.088, 1.38, 0.038]]) {
      b.geo('bark', new THREE.IcosahedronGeometry(r, 1), new THREE.Matrix4().setPosition(x, y, z), [0.52, 0.42, 0.3, 1]);
    }
    // 3 thick riveted rusted-iron bands + chunky iron spikes
    for (const [z, rad, ns] of [[0.72, 0.086, 4], [1.02, 0.112, 5], [1.30, 0.132, 6]]) {
      const g = new THREE.CylinderGeometry(rad, rad * 0.98, 0.055, 9); g.rotateX(Math.PI / 2);
      b.geo('metal', g, new THREE.Matrix4().setPosition(0, 0, z), tintFor('metal', RIRON));
      for (let i = 0; i < ns; i++) {
        const a = (i / ns) * Math.PI * 2 + z;
        const cx = Math.cos(a), sy = Math.sin(a);
        ball(b, cx * (rad + 0.006), sy * (rad + 0.006), z - 0.015, 0.012, IRON);
        spike(b, cx * (rad - 0.008), sy * (rad - 0.008), z + 0.008, cx, sy, 0.14, 0.085, 0.02, RUST);
      }
    }
    spike(b, 0.01, 0.01, 1.45, 0.12, 0.08, 1, 0.095, 0.022, RUST);
    spike(b, -0.04, -0.02, 1.44, -0.35, -0.2, 1, 0.075, 0.018, IRON);
    // river-moss patches clinging to bark knots and bands
    for (const [x, y, z, sx, sy, sz] of [[0.08, 0.04, 0.90, 0.045, 0.035, 0.09], [-0.095, 0.03, 1.18, 0.04, 0.045, 0.11], [0.02, -0.105, 1.34, 0.07, 0.03, 0.08]]) {
      b.geo('mossstone', new THREE.IcosahedronGeometry(0.5, 1), new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(x, y, z), MOSS);
    }
  },
  knightblade: (b) => {
    const CRIM = [0.54, 0.1, 0.12, 1], GOLD = [0.84, 0.66, 0.28, 1], BSTEEL = [0.84, 0.87, 0.92, 1], RUBY = [0.82, 0.1, 0.16, 1];
    // crimson grip + gilded riser ring (hold: 0.055)
    rod(b, -0.065, 0.12, 0.018, 0.021, CRIM, 8);
    jMetal(b, new THREE.CylinderGeometry(0.024, 0.024, 0.02, 10).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(0, 0, 0.03), GOLD);
    // gilded wheel pommel with faceted ruby inset on both sides
    jMetal(b, new THREE.CylinderGeometry(0.034, 0.034, 0.024, 12), new THREE.Matrix4().setPosition(0, 0, -0.092), GOLD);
    for (const s of [-1, 1]) b.geo('white', new THREE.OctahedronGeometry(0.015, 0), new THREE.Matrix4().makeScale(1, 0.55, 1).setPosition(0, s * 0.013, -0.092), RUBY);
    // flared gilded-brass crossguard + rain-guard ecusson
    jMetal(b, new THREE.BoxGeometry(0.24, 0.026, 0.026), new THREE.Matrix4().setPosition(0, 0, 0.132), GOLD);
    jMetal(b, new THREE.BoxGeometry(0.062, 0.034, 0.038), new THREE.Matrix4().setPosition(0, 0, 0.138), GOLD);
    for (const s of [-1, 1]) {
      const qm = new THREE.Matrix4().makeRotationY(s * -0.25); qm.setPosition(s * 0.128, 0, 0.146);
      jMetal(b, new THREE.BoxGeometry(0.044, 0.03, 0.028), qm, GOLD);
    }
    // gleaming bright-steel diamond blade + deep fuller
    blade(b, 0.145, 0.98, 0.054, BSTEEL, 0.017, 0.56);
    for (const s of [-1, 1]) bx(b, 0, s * 0.008, 0.45, 0.012, 0.0025, 0.54, [0.48, 0.51, 0.56, 1]);
  },
  bastardsword: (b) => {
    const BLUED = [0.56, 0.60, 0.64, 1], DSTEEL = [0.34, 0.36, 0.40, 1], GRIP = [0.22, 0.15, 0.1, 1];
    // long ribbed dark-leather hand-and-a-half grip (hold: 0.165)
    rod(b, -0.10, 0.23, 0.019, 0.022, GRIP, 8);
    for (const z of [-0.04, 0.04, 0.075, 0.13]) rod(b, z - 0.008, z + 0.008, 0.024, 0.024, DSTEEL, 8);
    // faceted scent-stopper pommel
    rod(b, -0.165, -0.10, 0.015, 0.034, DSTEEL, 8);
    rod(b, -0.19, -0.165, 0.012, 0.022, BLUED, 8);
    // graceful forward-sweeping steel quillons + side guard ring (exact trig join, zero gaps)
    bx(b, 0, 0, 0.242, 0.16, 0.026, 0.026, DSTEEL);
    const qLen = 0.096, qAng = 0.28, qBase = 0.072;
    for (const s of [-1, 1]) {
      // makeRotationY(-s * qAng) tilts the outer (s*X) end forward toward +Z (the blade)
      const cx = s * (qBase + qLen * 0.5 * Math.cos(qAng));
      const cz = 0.242 + qLen * 0.5 * Math.sin(qAng);
      const m1 = new THREE.Matrix4().makeRotationY(-s * qAng); m1.setPosition(cx, 0, cz);
      jMetal(b, new THREE.BoxGeometry(qLen, 0.022, 0.02), m1, BLUED);
      const tx = s * (qBase + qLen * Math.cos(qAng));
      const tz = 0.242 + qLen * Math.sin(qAng);
      ball(b, tx, 0, tz, 0.016, BLUED);
    }
    jMetal(b, new THREE.TorusGeometry(0.034, 0.006, 6, 12), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0.024, 0.262), DSTEEL);
    // darkened unsharpened ricasso + long blued-steel diamond blade + fuller
    bx(b, 0, 0, 0.315, 0.048, 0.019, 0.13, DSTEEL);
    blade(b, 0.25, 1.28, 0.056, BLUED, 0.019, 0.56);
    for (const s of [-1, 1]) bx(b, 0, s * 0.0085, 0.68, 0.012, 0.0025, 0.64, DSTEEL);
  },
  beccorbin: (b) => {
    const BRASS = [0.78, 0.60, 0.26, 1], DSTEEL = [0.36, 0.38, 0.42, 1];
    // long iron-strapped darkwood haft (hold: 0, grip: 0.44)
    rod(b, -0.58, 1.46, 0.022, 0.021, DWOOD);
    spike(b, 0, 0, -0.57, 0, 0, -1, 0.11, 0.022, IRON);
    for (const z of [0.0, 0.44]) rod(b, z - 0.065, z + 0.065, 0.025, 0.025, LEATH);
    for (const s of [-1, 1]) {
      bx(b, s * 0.022, 0, 1.18, 0.007, 0.016, 0.52, IRON);
      bx(b, 0, s * 0.022, 1.18, 0.016, 0.007, 0.52, IRON);
    }
    // brass collar + socket head
    jMetal(b, new THREE.CylinderGeometry(0.032, 0.03, 0.055, 10).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(0, 0, 1.38), BRASS);
    bx(b, 0, 0, 1.48, 0.056, 0.052, 0.11, DSTEEL);
    // toothed 4-prong hammer face on +X
    bx(b, 0.068, 0, 1.48, 0.088, 0.046, 0.054, DSTEEL);
    for (const dy of [-0.018, 0.018]) for (const dz of [-0.02, 0.02]) spike(b, 0.11, dy, 1.48 + dz, 1, 0, 0, 0.038, 0.012, STEEL);
    // wicked curved raven-beak fluke on -X
    plate(b, [[-0.024, 1.44], [-0.11, 1.45], [-0.20, 1.42], [-0.27, 1.35], [-0.21, 1.47], [-0.12, 1.52], [-0.024, 1.53]], 0.024, STEEL);
    // tall diamond-section armor-piercing top spear spike
    rod(b, 1.53, 1.88, 0.022, 0.002, STEEL, 4);
  },
  executioner: (b) => {
    const CRIM = [0.48, 0.09, 0.1, 1], DARK = [0.28, 0.29, 0.33, 1], HONE = [0.74, 0.76, 0.80, 1];
    // crimson-wrapped two-handed grip (hold: 0.20, grip: -0.02)
    rod(b, -0.10, 0.28, 0.022, 0.025, CRIM, 8);
    rod(b, 0.075, 0.10, 0.028, 0.028, DARK, 8);
    // heavy iron disc pommel with recessed central bosses
    jMetal(b, new THREE.CylinderGeometry(0.044, 0.044, 0.032, 10), new THREE.Matrix4().setPosition(0, 0, -0.14), DARK);
    for (const s of [-1, 1]) jMetal(b, new THREE.CylinderGeometry(0.02, 0.024, 0.01, 8), new THREE.Matrix4().setPosition(0, s * 0.018, -0.14), HONE);
    // heavy blackened-iron crossguard with bulbous end finials
    bx(b, 0, 0, 0.30, 0.36, 0.034, 0.036, DARK);
    for (const s of [-1, 1]) { ball(b, s * 0.19, 0, 0.30, 0.026, DARK); bx(b, s * 0.052, 0, 0.355, 0.016, 0.026, 0.09, DARK); }
    // broad dark-steel blade with signature squared/rounded flat executioner tip (no point)
    const z0 = 0.31, z1 = 1.47, z2 = 1.55, hw0 = 0.05, hw1 = 0.054, hw2 = 0.034, ht0 = 0.013, ht1 = 0.010;
    const cHi = tintFor('metal', [0.54, 0.56, 0.60, 1]), cLo = tintFor('metal', [0.38, 0.40, 0.44, 1]), cEd = tintFor('metal', HONE);
    const q = (p0, p1, p2, p3, cc) => {
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      b.tri('metal', p0, p1, p2, [0, 0], [1, 0], [1, 1], cc, [nx, ny, nz]);
      b.tri('metal', p0, p2, p3, [0, 0], [1, 1], [0, 1], cc, [nx, ny, nz]);
    };
    const r0T = [0, ht0, z0], r0B = [0, -ht0, z0], r0R = [hw0, 0, z0], r0L = [-hw0, 0, z0];
    const r1T = [0, ht1, z1], r1B = [0, -ht1, z1], r1R = [hw1, 0, z1], r1L = [-hw1, 0, z1];
    const r2R = [hw2, 0, z2], r2L = [-hw2, 0, z2], r2T = [0, 0.004, z2], r2B = [0, -0.004, z2];
    q(r0T, r1T, r1R, r0R, cHi); q(r0L, r1L, r1T, r0T, cLo); q(r0R, r1R, r1B, r0B, cLo); q(r0B, r1B, r1L, r0L, cHi);
    // flat-rounded beveled headsman tip
    q(r1T, r2T, r2R, r1R, cEd); q(r1L, r2L, r2T, r1T, cHi); q(r1R, r2R, r2B, r1B, cHi); q(r1B, r2B, r2L, r1L, cEd);
    q(r2T, r2L, r2B, r2R, cEd);
    // central fuller & iconic triple fuller recesses near flat end
    for (const s of [-1, 1]) bx(b, 0, s * 0.011, 0.84, 0.018, 0.003, 0.88, DARK);
    for (const [x, z] of [[0, 1.38], [-0.018, 1.44], [0.018, 1.44]]) bx(b, x, 0, z, 0.012, 0.026, 0.012, [0.1, 0.1, 0.12, 1]);
  },
  greathammer: (b) => {
    const BRASS = [0.76, 0.58, 0.26, 1], HSTEEL = [0.58, 0.60, 0.65, 1];
    // heavy iron-riveted haft (hold: -0.06, grip: -0.26)
    rod(b, -0.38, 1.18, 0.024, 0.026, DWOOD);
    for (const z of [-0.26, -0.06]) rod(b, z - 0.065, z + 0.065, 0.028, 0.028, LEATH);
    rod(b, -0.42, -0.36, 0.032, 0.028, IRON);
    spike(b, 0, 0, -0.42, 0, 0, -1, 0.05, 0.02, IRON);
    for (const s of [-1, 1]) {
      bx(b, s * 0.026, 0, 0.86, 0.008, 0.018, 0.52, IRON);
      bx(b, 0, s * 0.026, 0.86, 0.018, 0.008, 0.52, IRON);
    }
    for (const z of [0.68, 0.82, 0.96]) for (const s of [-1, 1]) ball(b, s * 0.031, 0, z, 0.008, STEEL);
    // massive chamfered octagonal maul head oriented along X
    const oct = new THREE.CylinderGeometry(0.088, 0.088, 0.34, 8); oct.rotateZ(Math.PI / 2);
    jMetal(b, oct, new THREE.Matrix4().setPosition(0, 0, 1.18), HSTEEL);
    for (const s of [-1, 1]) {
      // chamfered striking faces
      const cap = new THREE.CylinderGeometry(0.07, 0.088, 0.042, 8); cap.rotateZ(s * -Math.PI / 2);
      jMetal(b, cap, new THREE.Matrix4().setPosition(s * 0.191, 0, 1.18), STEEL);
      // forged brass side bands hugging the octagonal head
      const band = new THREE.CylinderGeometry(0.094, 0.094, 0.034, 8); band.rotateZ(Math.PI / 2);
      jMetal(b, band, new THREE.Matrix4().setPosition(s * 0.095, 0, 1.18), BRASS);
    }
    // central iron collar + top crown spike
    bx(b, 0, 0, 1.18, 0.09, 0.165, 0.165, IRON);
    spike(b, 0, 0, 1.26, 0, 0, 1, 0.14, 0.026, STEEL);
  },
  beardedaxe: (b) => {
    const HONE = [0.84, 0.86, 0.90, 1], DSTEEL = [0.42, 0.44, 0.48, 1];
    // subtly curved darkwood northern shaft (hold: -0.10, grip: -0.30)
    rod(b, -0.44, 0.12, 0.023, 0.023, DWOOD);
    rod(b, 0.10, 0.62, 0.023, 0.022, DWOOD, 8, -0.008, 0);
    rod(b, 0.60, 1.12, 0.022, 0.021, DWOOD, 8, 0.004, 0);
    rod(b, -0.48, -0.41, 0.028, 0.026, IRON);
    for (const z of [-0.30, -0.10]) rod(b, z - 0.065, z + 0.065, 0.027, 0.027, LEATH);
    // iron langets & heavy socket + rear hammer-poll
    for (const s of [-1, 1]) bx(b, 0, s * 0.023, 0.88, 0.018, 0.007, 0.44, IRON);
    bx(b, 0.004, 0, 1.01, 0.056, 0.05, 0.14, IRON);
    bx(b, -0.058, 0, 1.01, 0.072, 0.044, 0.064, IRON);
    bx(b, -0.098, 0, 1.01, 0.016, 0.052, 0.072, STEEL);
    // dramatic sweeping crescent bearded steel blade (+X) with hooked lower beard
    plate(b, [[0.028, 0.96], [0.09, 0.95], [0.13, 0.85], [0.15, 0.72], [0.22, 0.76], [0.275, 0.88], [0.285, 1.02], [0.26, 1.15], [0.21, 1.21], [0.13, 1.10], [0.028, 1.07]], 0.015, DSTEEL);
    // bright honed edge overlay along the sweeping crescent
    plate(b, [[0.15, 0.72], [0.22, 0.76], [0.275, 0.88], [0.285, 1.02], [0.26, 1.15], [0.21, 1.21], [0.195, 1.17], [0.24, 1.02], [0.23, 0.89], [0.18, 0.78]], 0.017, HONE);
  },
  greatflail: (b) => {
    greatflailHaft(b);
    const p = []; for (let i = 0; i <= 6; i++) { const a = i / 6 * 1.25; p.push([0.25 - Math.cos(a) * 0.25, 0.52 + Math.sin(a) * 0.25]); }
    chain(b, p); const e = p[6]; greatflailHead(b, e[0] + 0.065, 0, e[1] + 0.025);
  },
  greatflail_haft: (b) => greatflailHaft(b),
  greatflail_chain: (b) => { const p = []; for (let i = 0; i <= 6; i++) p.push([0, i * 0.046]); chain(b, p); greatflailHead(b, 0, 0, 0.35); },
  steelhalberd: (b) => {
    const BLUED = [0.52, 0.56, 0.62, 1], GOLD = [0.84, 0.66, 0.28, 1], CRIM = [0.62, 0.1, 0.12, 1], HONE = [0.82, 0.85, 0.90, 1];
    // lacquered darkwood haft + brass ferrule (hold: 0, grip: 0.44)
    rod(b, -0.62, 1.72, 0.021, 0.02, DWOOD);
    jMetal(b, new THREE.CylinderGeometry(0.023, 0.025, 0.08, 8).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(0, 0, -0.62), GOLD);
    for (const z of [0.0, 0.44]) rod(b, z - 0.065, z + 0.065, 0.025, 0.025, LEATH);
    // brass-trimmed iron langets + crimson palace-guard tassel
    for (const s of [-1, 1]) {
      bx(b, s * 0.021, 0, 1.42, 0.006, 0.016, 0.54, BLUED);
      bx(b, 0, s * 0.021, 1.42, 0.016, 0.006, 0.54, BLUED);
    }
    rod(b, 1.43, 1.50, 0.036, 0.046, CRIM, 8);
    jMetal(b, new THREE.CylinderGeometry(0.031, 0.031, 0.024, 10).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(0, 0, 1.515), GOLD);
    // blued-steel socket + gilded trim bands
    bx(b, 0, 0, 1.64, 0.052, 0.05, 0.22, BLUED);
    for (const z of [1.55, 1.74]) jMetal(b, new THREE.BoxGeometry(0.058, 0.056, 0.02), new THREE.Matrix4().setPosition(0, 0, z), GOLD);
    // sweeping gilded-trimmed royal axe blade (+X)
    plate(b, [[0.025, 1.54], [0.11, 1.51], [0.21, 1.45], [0.24, 1.54], [0.225, 1.64], [0.24, 1.75], [0.12, 1.70], [0.025, 1.73]], 0.014, BLUED);
    plate(b, [[0.20, 1.47], [0.24, 1.54], [0.225, 1.64], [0.24, 1.75], [0.205, 1.73], [0.195, 1.64], [0.205, 1.54]], 0.016, HONE);
    jMetal(b, new THREE.BoxGeometry(0.09, 0.022, 0.018), new THREE.Matrix4().setPosition(0.075, 0, 1.64), GOLD);
    // curved armor-piercing fluke hook (-X)
    plate(b, [[-0.025, 1.61], [-0.11, 1.63], [-0.19, 1.55], [-0.12, 1.68], [-0.025, 1.71]], 0.018, BLUED);
    // elongated armor-piercing blued-steel spear spire
    rod(b, 1.75, 2.18, 0.023, 0.002, BLUED, 4);
  },
  recurvebow: (b, unstrung) => recurveBowModel(b, unstrung),
  arbalest: (b) => {
    const WALNUT = [0.28, 0.18, 0.11, 1], GOLD = [0.80, 0.62, 0.26, 1], BONE = [0.86, 0.82, 0.72, 1], ASTEEL = [0.64, 0.67, 0.72, 1];
    // dark walnut tiller, ergonomic stock, inlaid bone flight groove & brass trigger
    bx(b, 0, 0, 0.01, 0.062, 0.068, 0.70, WALNUT);
    bx(b, 0, -0.048, -0.22, 0.052, 0.088, 0.24, DWOOD);
    bx(b, 0, 0.039, 0.06, 0.028, 0.012, 0.50, BONE);
    jMetal(b, new THREE.BoxGeometry(0.014, 0.055, 0.022), new THREE.Matrix4().setPosition(0, -0.048, 0.02), GOLD);
    // windlass ratchet block & side crank wheels near rear of stock
    bx(b, 0, 0.01, -0.22, 0.082, 0.064, 0.09, IRON);
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.CylinderGeometry(0.042, 0.042, 0.014, 10).rotateZ(Math.PI / 2), new THREE.Matrix4().setPosition(s * 0.052, 0.01, -0.22), GOLD);
      bx(b, s * 0.072, 0.01, -0.25, 0.014, 0.014, 0.08, IRON);
    }
    // heavy steel bow prod with gilded prod-clamp bracket
    jMetal(b, new THREE.BoxGeometry(0.11, 0.054, 0.064), new THREE.Matrix4().setPosition(0, 0.018, 0.31), GOLD);
    for (const s of [-1, 1]) {
      const m1 = new THREE.Matrix4().makeRotationY(s * 0.18); m1.setPosition(s * 0.14, 0.022, 0.305);
      jMetal(b, new THREE.BoxGeometry(0.24, 0.034, 0.038), m1, ASTEEL);
      const m2 = new THREE.Matrix4().makeRotationY(s * 0.42); m2.setPosition(s * 0.30, 0.022, 0.26);
      jMetal(b, new THREE.BoxGeometry(0.16, 0.028, 0.03), m2, STEEL);
    }
    // taut string from steel prod tips to lock nut
    for (const s of [-1, 1]) {
      const ms = new THREE.Matrix4().makeRotationY(s * -0.58); ms.setPosition(s * 0.185, 0.046, 0.16);
      b.geo('white', new THREE.BoxGeometry(0.41, 0.007, 0.007), ms, [0.88, 0.85, 0.76, 1]);
    }
    // prominent brass front foot-stirrup loop
    jMetal(b, new THREE.TorusGeometry(0.065, 0.011, 6, 12), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, -0.004, 0.415), GOLD);
  },
  // ---- mining tools & mine/ossuary boss relics ----
  pickaxe: (b) => {
    // sturdy ash haft along +Z (hold: -0.04), leather grip, iron ferrule & eye-socket
    rod(b, -0.14, 0.80, 0.02, 0.023, ASH);
    rod(b, -0.12, 0.06, 0.023, 0.023, LEATH);
    rod(b, -0.16, -0.13, 0.025, 0.023, IRON);
    rod(b, 0.67, 0.73, 0.027, 0.029, IRON);
    for (const s of [-1, 1]) bx(b, 0, s * 0.023, 0.61, 0.014, 0.006, 0.22, IRON);
    bx(b, 0, 0, 0.77, 0.06, 0.054, 0.095, IRON);
    // long curving tapered pick-spike protruding +X with honed steel tip
    plate(b, [[0.026, 0.735], [0.14, 0.725], [0.25, 0.69], [0.34, 0.625], [0.26, 0.725], [0.15, 0.785], [0.026, 0.805]], 0.028, IRON);
    plate(b, [[0.18, 0.71], [0.25, 0.69], [0.34, 0.625], [0.26, 0.725], [0.18, 0.755]], 0.024, STEEL);
    // curving rear chisel-adze protruding -X (exact negative Y rotation curves smoothly downward like the front pick)
    const shA = -0.10, shL = 0.088, shX0 = -0.022, shZ0 = 0.772;
    const shCx = shX0 - shL * 0.5 * Math.cos(shA), shCz = shZ0 + shL * 0.5 * Math.sin(shA);
    jMetal(b, new THREE.BoxGeometry(shL, 0.044, 0.036), new THREE.Matrix4().makeRotationY(shA).setPosition(shCx, 0, shCz), IRON);
    const adA = -0.28, adL = 0.105, adX0 = shX0 - (shL - 0.012) * Math.cos(shA), adZ0 = shZ0 + (shL - 0.012) * Math.sin(shA);
    const adCx = adX0 - adL * 0.5 * Math.cos(adA), adCz = adZ0 + adL * 0.5 * Math.sin(adA);
    jMetal(b, new THREE.BoxGeometry(adL, 0.066, 0.018), new THREE.Matrix4().makeRotationY(adA).setPosition(adCx, 0, adCz), IRON);
    const lipL = 0.030, lipX0 = adX0 - (adL - 0.006) * Math.cos(adA), lipZ0 = adZ0 + (adL - 0.006) * Math.sin(adA);
    const lipCx = lipX0 - lipL * 0.5 * Math.cos(adA), lipCz = lipZ0 + lipL * 0.5 * Math.sin(adA);
    jMetal(b, new THREE.BoxGeometry(lipL, 0.068, 0.012), new THREE.Matrix4().makeRotationY(adA).setPosition(lipCx, 0, lipCz), STEEL);
  },
  shovel: (b) => {
    // long ash pole along +Z (hold: 0, grip: 0.42) with cross T-handle at -Z
    rod(b, -0.52, 1.08, 0.021, 0.021, ASH);
    for (const z of [0.0, 0.42]) rod(b, z - 0.065, z + 0.065, 0.024, 0.024, LEATH);
    rod(b, -0.54, -0.49, 0.026, 0.025, IRON);
    bx(b, 0, 0, -0.545, 0.042, 0.042, 0.042, IRON);
    b.geo('darkwood', new THREE.CylinderGeometry(0.018, 0.018, 0.18, 8).rotateZ(Math.PI / 2), new THREE.Matrix4().setPosition(0, 0, -0.555), tintFor('darkwood', ASH));
    for (const s of [-1, 1]) jMetal(b, new THREE.CylinderGeometry(0.019, 0.019, 0.018, 8).rotateZ(Math.PI / 2), new THREE.Matrix4().setPosition(s * 0.088, 0, -0.555), IRON);
    // iron socket ferrule, rivets, rolled boot-step shoulder & clean rounded-pointed iron spade blade
    rod(b, 0.96, 1.15, 0.026, 0.024, IRON);
    for (const z of [1.01, 1.09]) for (const s of [-1, 1]) ball(b, 0, s * 0.027, z, 0.006, STEEL);
    bx(b, 0, 0.008, 1.21, 0.032, 0.014, 0.15, IRON);
    bx(b, 0, 0.010, 1.138, 0.216, 0.022, 0.018, IRON);
    plate(b, [
      [-0.108, 1.135], [0.108, 1.135],
      [0.106, 1.28], [0.094, 1.36], [0.062, 1.425], [0.024, 1.468],
      [0, 1.480],
      [-0.024, 1.468], [-0.062, 1.425], [-0.094, 1.36], [-0.106, 1.28],
    ], 0.011, IRON);
    plate(b, [
      [-0.100, 1.34], [-0.094, 1.36], [-0.062, 1.425], [-0.024, 1.468],
      [0, 1.482],
      [0.024, 1.468], [0.062, 1.425], [0.094, 1.36], [0.100, 1.34],
      [0.076, 1.375], [0.044, 1.422], [0, 1.448], [-0.044, 1.422], [-0.076, 1.375],
    ], 0.012, STEEL);
  },
  foremanpick: (b) => {
    const BRASS = [0.80, 0.60, 0.24, 1], DBRASS = [0.56, 0.40, 0.16, 1], OBSID = [0.29, 0.30, 0.34, 1], HSTEEL = [0.68, 0.70, 0.75, 1], EMBER = [1.0, 0.48, 0.14, 2];
    // colossal heavy darkwood two-handed shaft wrapped in brass bands and leather grips (hold: -0.06, grip: -0.26)
    rod(b, -0.40, 1.30, 0.027, 0.030, DWOOD);
    for (const z of [-0.26, -0.06]) rod(b, z - 0.065, z + 0.065, 0.032, 0.032, LEATH);
    jMetal(b, new THREE.CylinderGeometry(0.034, 0.038, 0.075, 8).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(0, 0, -0.41), BRASS);
    spike(b, 0, 0, -0.445, 0, 0, -1, 0.06, 0.022, HSTEEL);
    for (const z of [0.32, 0.62, 0.94, 1.12]) {
      jMetal(b, new THREE.CylinderGeometry(0.034, 0.034, 0.036, 8).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(0, 0, z), BRASS);
    }
    for (const s of [-1, 1]) {
      bx(b, s * 0.030, 0, 0.94, 0.009, 0.022, 0.56, OBSID);
      bx(b, 0, s * 0.030, 0.94, 0.022, 0.009, 0.56, OBSID);
      for (const z of [0.74, 0.88, 1.04]) jMetal(b, new THREE.SphereGeometry(0.009, 6, 5), new THREE.Matrix4().setPosition(s * 0.036, 0, z), BRASS);
    }
    // massive forged double-beak war-pick socket head with brass collars & rivets
    bx(b, 0, 0, 1.24, 0.105, 0.086, 0.17, OBSID);
    for (const z of [1.155, 1.325]) jMetal(b, new THREE.BoxGeometry(0.114, 0.092, 0.024), new THREE.Matrix4().setPosition(0, 0, z), BRASS);
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.CylinderGeometry(0.026, 0.03, 0.016, 8), new THREE.Matrix4().setPosition(0, s * 0.048, 1.24), BRASS);
      b.geo('white', new THREE.BoxGeometry(0.044, 0.01, 0.02), new THREE.Matrix4().setPosition(0, s * 0.046, 1.24), EMBER);
    }
    // +X colossal curved mining war-spike with honed edge & glowing warm-ember seam
    plate(b, [[0.044, 1.175], [0.18, 1.165], [0.32, 1.115], [0.44, 1.02], [0.35, 1.16], [0.21, 1.265], [0.044, 1.315]], 0.044, OBSID);
    plate(b, [[0.14, 1.17], [0.32, 1.115], [0.44, 1.02], [0.34, 1.145], [0.20, 1.225]], 0.032, HSTEEL);
    b.geo('white', new THREE.BoxGeometry(0.24, 0.012, 0.014), new THREE.Matrix4().makeRotationY(0.32).setPosition(0.21, 0, 1.145), EMBER);
    b.geo('white', new THREE.BoxGeometry(0.14, 0.01, 0.012), new THREE.Matrix4().makeRotationY(0.58).setPosition(0.355, 0, 1.075), EMBER);
    // -X heavy splitting hammer-block, brass collar & rear back-spike
    bx(b, -0.10, 0, 1.24, 0.11, 0.072, 0.095, OBSID);
    jMetal(b, new THREE.BoxGeometry(0.024, 0.078, 0.102), new THREE.Matrix4().setPosition(-0.12, 0, 1.24), DBRASS);
    plate(b, [[-0.14, 1.19], [-0.23, 1.185], [-0.30, 1.135], [-0.24, 1.245], [-0.14, 1.295]], 0.034, HSTEEL);
    b.geo('white', new THREE.BoxGeometry(0.11, 0.01, 0.012), new THREE.Matrix4().makeRotationY(-0.28).setPosition(-0.21, 0, 1.215), EMBER);
    // tall top armor-piercing crown spike with brass base collar
    jMetal(b, new THREE.CylinderGeometry(0.026, 0.036, 0.03, 6).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(0, 0, 1.345), BRASS);
    rod(b, 1.35, 1.60, 0.028, 0.003, HSTEEL, 4);
  },
  ossblade: (b) => {
    const DSTEEL = [0.30, 0.29, 0.34, 1], OBSID = [0.20, 0.19, 0.24, 1], BONE = [0.86, 0.82, 0.72, 1], DBONE = [0.68, 0.63, 0.54, 1], WRAP = [0.18, 0.13, 0.16, 1], SOUL = [0.72, 0.35, 1.0, 2];
    // dark wrapped two-handed grip with bone rib-rings (hold: 0.18, grip: -0.04)
    rod(b, -0.14, 0.26, 0.021, 0.025, WRAP, 8);
    for (const z of [-0.08, 0.04, 0.14]) b.geo('white', new THREE.CylinderGeometry(0.027, 0.027, 0.018, 8).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(0, 0, z), DBONE);
    // horned skull pommel at -Z
    ball(b, 0, 0, -0.185, 0.042, BONE, 1.02, 0.88, 1.15);
    bx(b, 0, 0, -0.155, 0.042, 0.036, 0.032, DBONE);
    for (const s of [-1, 1]) {
      for (const sy of [-1, 1]) ball(b, s * 0.016, sy * 0.032, -0.185, 0.009, [0.06, 0.04, 0.08, 1]);
      spike(b, s * 0.034, 0, -0.18, s * 0.85, 0, -0.55, 0.085, 0.015, DBONE);
    }
    // curved rib-bone crossguard with central blackened block and glowing violet soul-core gem
    bx(b, 0, 0, 0.28, 0.115, 0.044, 0.056, DSTEEL);
    for (const s of [-1, 1]) {
      const m1 = new THREE.Matrix4().makeRotationY(s * -0.34).setPosition(s * 0.115, 0, 0.305);
      b.geo('white', new THREE.BoxGeometry(0.14, 0.03, 0.028), m1, BONE);
      const m2 = new THREE.Matrix4().makeRotationY(s * -0.68).setPosition(s * 0.205, 0, 0.358);
      b.geo('white', new THREE.BoxGeometry(0.095, 0.022, 0.022), m2, DBONE);
      spike(b, s * 0.235, 0, 0.388, s * 0.55, 0, 0.85, 0.065, 0.013, BONE);
      // lower rib spur hugging the ricasso
      b.geo('white', new THREE.BoxGeometry(0.022, 0.028, 0.10), new THREE.Matrix4().makeRotationY(s * 0.15).setPosition(s * 0.054, 0, 0.35), DBONE);
    }
    jGem(b, new THREE.OctahedronGeometry(0.03, 0), new THREE.Matrix4().makeScale(0.9, 1.15, 1.25).setPosition(0, 0, 0.286), [0.72, 0.35, 1.0, 1], true);
    // dark tapered diamond steel blade (0.30..1.62)
    blade(b, 0.30, 1.62, 0.098, DSTEEL, 0.026, 0.56);
    // serrated obsidian edge teeth along both sides of the blade
    for (let i = 0; i < 6; i++) {
      const z = 0.44 + i * 0.145, w = 0.049 - i * 0.0032;
      for (const s of [-1, 1]) {
        plate(b, [[s * (w - 0.006), z - 0.036], [s * (w + 0.026), z - 0.022], [s * (w - 0.004), z + 0.036]], 0.012, OBSID);
      }
    }
    // pale ivory fused spine-vertebrae ridges running along the blade's central spine
    for (let i = 0; i < 7; i++) {
      const z = 0.39 + i * 0.125, sc = 1 - i * 0.075;
      b.geo('white', new THREE.BoxGeometry(0.034 * sc, 0.034 * sc, 0.055), new THREE.Matrix4().setPosition(0, 0, z), i % 2 ? DBONE : BONE);
      for (const s of [-1, 1]) {
        b.geo('white', new THREE.BoxGeometry(0.048 * sc, 0.016, 0.02), new THREE.Matrix4().makeRotationY(s * -0.45).setPosition(s * 0.024 * sc, 0, z - 0.015), BONE);
      }
    }
    // humming violet soul-flame vein down both faces & along the ricasso fuller
    for (const s of [-1, 1]) {
      b.geo('white', new THREE.BoxGeometry(0.014, 0.005, 1.02), new THREE.Matrix4().setPosition(0, s * 0.014, 0.88), SOUL);
      b.geo('white', new THREE.BoxGeometry(0.008, 0.004, 0.32), new THREE.Matrix4().setPosition(0, s * 0.011, 1.38), SOUL);
    }
  },
  sovereignsword: (b) => {
    const SILVER = [0.84, 0.87, 0.93, 1], GOLD = [0.9, 0.72, 0.24, 1], CRIM = [0.52, 0.09, 0.11, 1], RUBY = [0.96, 0.14, 0.18, 1];
    // crimson-wrapped royal grip with gilded wire rings
    rod(b, -0.075, 0.13, 0.017, 0.02, CRIM);
    for (const z of [-0.04, 0.02, 0.08]) jMetal(b, new THREE.CylinderGeometry(0.021, 0.021, 0.01, 10), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, z), GOLD);
    // crown-shaped golden pommel with inset ruby
    jMetal(b, new THREE.CylinderGeometry(0.032, 0.024, 0.032, 8), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, -0.095), GOLD);
    jGem(b, new THREE.OctahedronGeometry(0.015, 0), new THREE.Matrix4().setPosition(0, 0, -0.116), RUBY, true);
    // gilded swept crossguard with flared quillons & glowing ruby centerpiece
    jMetal(b, new THREE.BoxGeometry(0.24, 0.024, 0.024), new THREE.Matrix4().setPosition(0, 0, 0.14), GOLD);
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.BoxGeometry(0.055, 0.022, 0.02), new THREE.Matrix4().makeRotationY(s * -0.35).setPosition(s * 0.135, 0, 0.155), GOLD);
      jMetal(b, new THREE.SphereGeometry(0.014, 6, 5), new THREE.Matrix4().setPosition(s * 0.16, 0, 0.166), GOLD);
      jMetal(b, new THREE.BoxGeometry(0.01, 0.02, 0.075), new THREE.Matrix4().setPosition(s * 0.028, 0, 0.185), GOLD);
    }
    jGem(b, new THREE.OctahedronGeometry(0.02, 0), new THREE.Matrix4().makeScale(0.95, 1.25, 0.95).setPosition(0, 0, 0.14), RUBY, true);
    // folded silver-steel diamond-bevel blade with golden forte fuller
    blade(b, 0.15, 0.98, 0.056, SILVER, 0.017, 0.6);
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.BoxGeometry(0.011, 0.003, 0.56), new THREE.Matrix4().setPosition(0, s * 0.0085, 0.48), GOLD);
    }
  },
  marshalblade: (b) => {
    const STEEL = [0.46, 0.49, 0.56, 1], EDGE = [0.84, 0.87, 0.94, 1], DARK = [0.20, 0.21, 0.25, 1];
    const GOLD = [0.92, 0.74, 0.26, 1], CRIM = [0.48, 0.08, 0.10, 1], RUBY = [0.98, 0.16, 0.20, 1], OATH = [1.0, 0.82, 0.32, 2];
    // long crimson-wrapped two-handed grip with gilded wire rings (z = -0.14..0.32)
    rod(b, -0.14, 0.32, 0.023, 0.026, CRIM);
    for (const z of [-0.08, 0.02, 0.12, 0.23]) jMetal(b, new THREE.CylinderGeometry(0.028, 0.028, 0.013, 10), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, z), GOLD);
    // faceted blackened-steel royal crown pommel with glowing ruby finial
    rod(b, -0.215, -0.14, 0.024, 0.042, DARK, 6);
    jMetal(b, new THREE.CylinderGeometry(0.044, 0.036, 0.022, 8), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, -0.155), GOLD);
    jGem(b, new THREE.OctahedronGeometry(0.024, 0), new THREE.Matrix4().setPosition(0, 0, -0.238), RUBY, true);
    // sweeping gilded winged crossguard (0.54 m wide) with ruby boss & twin blade-catcher langets
    bx(b, 0, 0, 0.335, 0.13, 0.052, 0.054, DARK);
    jMetal(b, new THREE.BoxGeometry(0.36, 0.034, 0.036), new THREE.Matrix4().setPosition(0, 0, 0.335), GOLD);
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.BoxGeometry(0.14, 0.032, 0.030), new THREE.Matrix4().makeRotationY(s * -0.34).setPosition(s * 0.22, 0, 0.368), GOLD);
      jMetal(b, new THREE.BoxGeometry(0.09, 0.022, 0.024), new THREE.Matrix4().makeRotationY(s * -0.58).setPosition(s * 0.295, 0, 0.415), GOLD);
      jMetal(b, new THREE.BoxGeometry(0.016, 0.032, 0.16), new THREE.Matrix4().setPosition(s * 0.054, 0, 0.425), GOLD);
      jGem(b, new THREE.OctahedronGeometry(0.024, 0), new THREE.Matrix4().makeScale(1.0, 0.9, 1.15).setPosition(0, s * 0.026, 0.335), RUBY, true);
    }
    // colossal diamond-bevel dark-silver greatsword blade (z = 0.35..1.92) with gleaming oathfire fuller
    blade(b, 0.35, 1.92, 0.116, STEEL, 0.028, 0.62);
    blade(b, 0.44, 1.94, 0.120, EDGE, 0.010, 0.62);
    for (const s of [-1, 1]) {
      b.geo('white', new THREE.BoxGeometry(0.020, 0.005, 1.06), new THREE.Matrix4().setPosition(0, s * 0.0145, 0.96), OATH);
      jMetal(b, new THREE.BoxGeometry(0.052, 0.006, 0.18), new THREE.Matrix4().setPosition(0, s * 0.015, 0.46), GOLD);
    }
  },
  // ---- Silk Wood endgame weapons, shields & chitin armour ----
  widowfang: (b) => {
    const CHIT = [0.22, 0.19, 0.17, 1], HI = [0.42, 0.36, 0.28, 1], SILK = [0.84, 0.82, 0.75, 1], VEN = [0.56, 0.92, 0.24, 2];
    rod(b, -0.07, 0.13, 0.017, 0.02, SILK);
    for (const z of [-0.03, 0.03, 0.09]) rod(b, z - 0.01, z + 0.01, 0.022, 0.022, CHIT);
    ball(b, 0, 0, -0.09, 0.028, CHIT, 1.0, 0.9, 1.25);
    // Curved spider-mandible crossguard with glowing venom-green eye gem
    for (const s of [-1, 1]) {
      plate(b, [[0, 0.125], [s * 0.08, 0.145], [s * 0.145, 0.205], [s * 0.105, 0.185], [0, 0.16]], 0.022, CHIT);
    }
    jGem(b, new THREE.OctahedronGeometry(0.019, 0), new THREE.Matrix4().setPosition(0, 0, 0.145), [0.56, 0.92, 0.24, 1], true);
    // Sweeping serrated chitin sabre blade with luminous venom fuller
    plate(b, [[-0.018, 0.16], [0.028, 0.16], [0.038, 0.44], [0.056, 0.72], [0.044, 0.92], [0.004, 1.06], [-0.022, 0.88], [-0.014, 0.54]], 0.015, CHIT);
    plate(b, [[0.022, 0.22], [0.038, 0.44], [0.056, 0.72], [0.044, 0.92], [0.004, 1.06], [0.026, 0.88], [0.036, 0.70], [0.022, 0.44]], 0.017, HI);
    for (const s of [-1, 1]) b.geo('white', new THREE.BoxGeometry(0.008, 0.004, 0.62), new THREE.Matrix4().makeRotationY(0.04).setPosition(0.012, s * 0.009, 0.52), VEN);
  },
  weaverglaive: (b) => {
    const CHIT = [0.22, 0.19, 0.17, 1], HI = [0.46, 0.40, 0.32, 1], SILK = [0.84, 0.82, 0.76, 1], VEN = [0.54, 0.88, 0.26, 2];
    rod(b, -0.54, 1.46, 0.021, 0.02, [0.20, 0.16, 0.14, 1]);
    for (const z of [0.0, 0.44, 1.32]) rod(b, z - 0.06, z + 0.06, 0.025, 0.025, SILK);
    rod(b, 1.36, 1.48, 0.028, 0.026, CHIT);
    plate(b, [[-0.022, 1.46], [0.046, 1.46], [0.086, 1.66], [0.095, 1.88], [0.065, 2.04], [0.010, 2.18], [-0.024, 2.02], [-0.026, 1.72]], 0.015, CHIT);
    plate(b, [[0.046, 1.46], [0.086, 1.66], [0.095, 1.88], [0.065, 2.04], [0.010, 2.18], [0.046, 1.98], [0.068, 1.85], [0.062, 1.65]], 0.017, HI);
    plate(b, [[-0.022, 1.56], [-0.12, 1.52], [-0.07, 1.60], [-0.022, 1.64]], 0.016, CHIT);
    for (const s of [-1, 1]) b.geo('white', new THREE.BoxGeometry(0.01, 0.004, 0.46), new THREE.Matrix4().setPosition(0.025, s * 0.009, 1.78), VEN);
  },
  chitinmaul: (b) => {
    const CHIT = [0.24, 0.20, 0.17, 1], HI = [0.48, 0.41, 0.31, 1], SILK = [0.84, 0.82, 0.75, 1];
    rod(b, -0.40, 1.26, 0.026, 0.029, [0.22, 0.17, 0.14, 1]);
    for (const z of [-0.26, -0.06]) rod(b, z - 0.065, z + 0.065, 0.032, 0.032, SILK);
    bx(b, 0, 0, 1.22, 0.26, 0.14, 0.16, CHIT);
    for (const s of [-1, 1]) {
      bx(b, s * 0.145, 0, 1.22, 0.032, 0.16, 0.18, HI);
      spike(b, s * 0.16, 0, 1.22, s, 0, 0, 0.07, 0.025, HI);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      bx(b, 0, Math.sin(a) * 0.072, 1.22 + Math.cos(a) * 0.082, 0.28, 0.022, 0.022, HI);
    }
    rod(b, 1.30, 1.48, 0.026, 0.004, HI, 4);
  },
  silkbow: (b, unstrung) => {
    const L = 0.68, EBON = [0.20, 0.17, 0.15, 1], CHIT = [0.42, 0.35, 0.26, 1], SILK = [0.92, 0.90, 0.84, 1], VEN = [0.56, 0.92, 0.26, 2];
    const half = [[0, -0.01], [0.14, 0.035], [0.28, 0.11], [0.42, 0.175], [0.54, 0.185], [0.62, 0.155], [L, 0.13]];
    const pts = [];
    for (let i = half.length - 1; i > 0; i--) pts.push([0, half[i][1], -half[i][0]]);
    for (let i = 0; i < half.length; i++) pts.push([0, half[i][1], half[i][0]]);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], c = pts[i + 1], mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2];
      const len = Math.hypot(c[1] - a[1], c[2] - a[2]);
      const m = new THREE.Matrix4().makeRotationX(-Math.atan2(c[1] - a[1], c[2] - a[2])); m.setPosition(...mid);
      const az = Math.abs(mid[2]), tip = az > 0.48;
      b.geo('white', new THREE.BoxGeometry(tip ? 0.018 : 0.024, 0.028 - (az / L) * 0.013, len + 0.012), m, tip ? CHIT : EBON);
    }
    bx(b, 0, -0.005, 0, 0.032, 0.042, 0.13, SILK);
    for (const s of [-1, 1]) b.geo('white', new THREE.BoxGeometry(0.022, 0.018, 0.022), new THREE.Matrix4().setPosition(0, 0.184, s * 0.52), VEN);
    if (!unstrung) b.geo('white', new THREE.BoxGeometry(0.0045, 0.0045, L * 2), new THREE.Matrix4().setPosition(0, 0.13, 0), SILK);
  },
  chitinshield: (b) => {
    const CHIT = [0.24, 0.21, 0.18, 1], RIB = [0.46, 0.38, 0.28, 1];
    const s = new THREE.Shape();
    s.moveTo(-0.24, 0.29); s.lineTo(0.24, 0.29); s.quadraticCurveTo(0.26, -0.04, 0, -0.35); s.quadraticCurveTo(-0.26, -0.04, -0.24, 0.29);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.032, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 });
    g.translate(0, 0, -0.016);
    b.geo('white', g, new THREE.Matrix4(), CHIT);
    for (let i = 0; i < 4; i++) bx(b, 0, 0.14 - i * 0.12, 0.022, 0.36 - i * 0.06, 0.026, 0.016, RIB);
    jGem(b, new THREE.OctahedronGeometry(0.038, 0), new THREE.Matrix4().makeScale(0.9, 1.3, 0.7).setPosition(0, 0.06, 0.03), [0.56, 0.90, 0.26, 1], true);
  },
  chitinhelm: (b) => {
    const CHIT = [0.24, 0.21, 0.18, 1], INNER = [0.10, 0.09, 0.08, 1], HI = [0.46, 0.39, 0.29, 1], Y = 0.186, Z = 0.026;
    const M = (sx, sy, sz, y) => new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(0, y, Z);
    const dome = () => new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    b.geo('white', dome(), M(0.114, 0.122, 0.136, Y), CHIT);
    b.geo('white', flipGeo(dome()), M(0.109, 0.117, 0.131, Y), INNER);
    const skirt = () => new THREE.CylinderGeometry(1.0, 1.06, 0.15, 14, 1, true);
    b.geo('white', skirt(), M(0.114, 1, 0.136, Y - 0.072), CHIT);
    b.geo('white', flipGeo(skirt()), M(0.109, 1, 0.131, Y - 0.072), INNER);
    for (const s of [-1, 1]) {
      b.geo('white', new THREE.BoxGeometry(0.024, 0.02, 0.15), new THREE.Matrix4().makeRotationY(s * 0.24).setPosition(s * 0.055, Y + 0.05, Z + 0.02), HI);
      jGem(b, new THREE.OctahedronGeometry(0.011, 0), new THREE.Matrix4().setPosition(s * 0.034, 0.175, Z + 0.134), [0.56, 0.92, 0.26, 1], true);
    }
    bx(b, 0, 0.148, Z + 0.132, 0.02, 0.095, 0.022, HI);
  },
  chitinplate: (b) => {
    const CHIT = [0.26, 0.23, 0.20, 1], HI = [0.46, 0.39, 0.30, 1], SILK = [0.80, 0.78, 0.72, 1];
    bx(b, 0, 0.036, -0.05, 0.40, 0.052, 0.42, CHIT);
    for (let i = 0; i < 3; i++) bx(b, 0, 0.048, -0.18 + i * 0.13, 0.36 - i * 0.03, 0.022, 0.06, HI);
    for (let i = 0; i < 3; i++) bx(b, 0, 0.032, 0.19 + i * 0.08, 0.41 + i * 0.02, 0.042, 0.07, i % 2 ? HI : CHIT);
    for (const s of [-1, 1]) b.geo('white', new THREE.SphereGeometry(0.105, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.Matrix4().makeScale(1.12, 0.62, 1.05).setPosition(s * 0.245, 0.04, -0.16), CHIT);
    bx(b, 0, 0.06, 0.13, 0.42, 0.014, 0.04, SILK);
  },
  chitingreaves: (b) => {
    const CHIT = [0.24, 0.21, 0.18, 1], HI = [0.46, 0.38, 0.28, 1], SILK = [0.80, 0.78, 0.72, 1];
    bx(b, 0, 0.024, -0.3, 0.36, 0.044, 0.1, CHIT);
    for (const s of [-1, 1]) {
      bx(b, s * 0.098, 0.03, 0.04, 0.15, 0.048, 0.62, CHIT);
      bx(b, s * 0.098, 0.048, 0.02, 0.12, 0.026, 0.12, HI);
      bx(b, s * 0.098, 0.056, 0.18, 0.155, 0.01, 0.024, SILK);
    }
  },
  chitinboots: (b) => {
    const CHIT = [0.22, 0.20, 0.18, 1], SILK = [0.82, 0.80, 0.74, 1];
    for (const s of [-1, 1]) {
      bx(b, s * 0.09, 0.075, -0.02, 0.10, 0.15, 0.13, CHIT);
      bx(b, s * 0.09, 0.032, 0.07, 0.10, 0.064, 0.18, CHIT);
      bx(b, s * 0.09, 0.145, -0.02, 0.108, 0.02, 0.138, SILK);
    }
  },
  // ---- Mountain Mineshafts & Deep Caverns endgame weapons, shields & Deep-Iron plate ----
  blackveinaxe: (b) => {
    const DARK = [0.22, 0.24, 0.30, 1], EDGE = [0.76, 0.80, 0.88, 1], BRASS = [0.82, 0.64, 0.26, 1];
    rod(b, -0.44, 1.24, 0.025, 0.028, DWOOD);
    for (const z of [-0.30, -0.10]) rod(b, z - 0.065, z + 0.065, 0.031, 0.031, LEATH);
    for (const z of [0.35, 0.72, 1.02]) jMetal(b, new THREE.CylinderGeometry(0.031, 0.031, 0.034, 8).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(0, 0, z), BRASS);
    bx(b, 0, 0, 1.08, 0.08, 0.065, 0.22, DARK);
    plate(b, [[0.03, 0.96], [0.11, 0.94], [0.18, 0.78], [0.27, 0.82], [0.32, 0.98], [0.325, 1.14], [0.28, 1.28], [0.18, 1.22], [0.03, 1.18]], 0.018, DARK);
    plate(b, [[0.23, 0.81], [0.27, 0.82], [0.32, 0.98], [0.325, 1.14], [0.28, 1.28], [0.24, 1.24], [0.28, 1.12], [0.27, 0.98]], 0.020, EDGE);
    plate(b, [[-0.03, 1.04], [-0.14, 1.08], [-0.20, 1.00], [-0.13, 1.16], [-0.03, 1.16]], 0.020, DARK);
    rod(b, 1.20, 1.44, 0.024, 0.003, EDGE, 4);
  },
  gloomflail: (b) => {
    greatflailHaft(b);
    const p = []; for (let i = 0; i <= 6; i++) { const a = i / 6 * 1.25; p.push([0.25 - Math.cos(a) * 0.25, 0.52 + Math.sin(a) * 0.25]); }
    chain(b, p); const e = p[6]; gloomflailHead(b, e[0] + 0.065, 0, e[1] + 0.025);
  },
  gloomflail_haft: (b) => greatflailHaft(b),
  gloomflail_chain: (b) => { const p = []; for (let i = 0; i <= 6; i++) p.push([0, i * 0.046]); chain(b, p); gloomflailHead(b, 0, 0, 0.35); },
  deepshalepike: (b) => {
    const DARK = [0.24, 0.26, 0.34, 1], BRASS = [0.80, 0.62, 0.26, 1], EDGE = [0.78, 0.82, 0.90, 1];
    rod(b, -0.64, 1.74, 0.022, 0.021, DWOOD);
    for (const z of [0.0, 0.44]) rod(b, z - 0.065, z + 0.065, 0.026, 0.026, LEATH);
    jMetal(b, new THREE.CylinderGeometry(0.028, 0.028, 0.04, 8).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(0, 0, 1.54), BRASS);
    bx(b, 0, 0, 1.66, 0.06, 0.056, 0.24, DARK);
    plate(b, [[0.028, 1.54], [0.13, 1.50], [0.25, 1.44], [0.27, 1.56], [0.25, 1.68], [0.27, 1.80], [0.13, 1.74], [0.028, 1.76]], 0.016, DARK);
    plate(b, [[0.22, 1.46], [0.27, 1.56], [0.25, 1.68], [0.27, 1.80], [0.23, 1.78], [0.21, 1.68], [0.22, 1.56]], 0.018, EDGE);
    plate(b, [[-0.028, 1.60], [-0.14, 1.64], [-0.24, 1.52], [-0.15, 1.72], [-0.028, 1.74]], 0.022, EDGE);
    rod(b, 1.78, 2.26, 0.025, 0.002, EDGE, 4);
  },
  veinshield: (b) => {
    const DARK = [0.22, 0.24, 0.30, 1], BRASS = [0.80, 0.62, 0.26, 1], HI = [0.44, 0.48, 0.56, 1];
    jMetal(b, new THREE.BoxGeometry(0.46, 0.78, 0.042), new THREE.Matrix4(), DARK);
    for (const s of [-1, 1]) jMetal(b, new THREE.BoxGeometry(0.036, 0.80, 0.05), new THREE.Matrix4().setPosition(s * 0.225, 0, 0.004), BRASS);
    for (const y of [-0.38, 0, 0.38]) jMetal(b, new THREE.BoxGeometry(0.48, 0.038, 0.05), new THREE.Matrix4().setPosition(0, y, 0.004), BRASS);
    jMetal(b, new THREE.CylinderGeometry(0.08, 0.11, 0.055, 8).rotateX(Math.PI / 2), new THREE.Matrix4().setPosition(0, 0.06, 0.036), HI);
  },
  deephelm: (b) => {
    const dk = [0.22, 0.24, 0.30, 1], inner = [0.08, 0.08, 0.10, 1], br = [0.82, 0.64, 0.26, 1], k = [0.03, 0.03, 0.04, 1], Y = 0.188, Z = 0.026;
    const M = (sx, sy, sz, y) => new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(0, y, Z);
    b.geo('metal', new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), M(0.114, 0.126, 0.138, Y), tintFor('metal', dk));
    const cyl = () => new THREE.CylinderGeometry(1, 1.04, 0.19, 16, 1, true);
    b.geo('metal', cyl(), M(0.114, 1, 0.138, Y - 0.09), tintFor('metal', dk));
    b.geo('metal', flipGeo(cyl()), M(0.109, 1, 0.133, Y - 0.09), tintFor('metal', inner));
    b.geo('metal', new THREE.CylinderGeometry(1.03, 1.03, 0.024, 16, 1, true), M(0.115, 1, 0.139, Y + 0.014), tintFor('metal', br));
    jMetal(b, new THREE.BoxGeometry(0.022, 0.18, 0.028), new THREE.Matrix4().setPosition(0, 0.15, Z + 0.145), br);
    for (const s of [-1, 1]) bx(b, s * 0.04, 0.165, Z + 0.142, 0.06, 0.012, 0.02, k, s * -0.15);
  },
  deepplate: (b) => {
    const dk = [0.24, 0.26, 0.32, 1], hi = [0.42, 0.46, 0.54, 1], br = [0.82, 0.64, 0.26, 1];
    jMetal(b, new THREE.BoxGeometry(0.42, 0.06, 0.44), new THREE.Matrix4().setPosition(0, 0.038, -0.07), dk);
    jMetal(b, new THREE.BoxGeometry(0.045, 0.028, 0.38), new THREE.Matrix4().setPosition(0, 0.066, -0.07), br);
    for (let i = 0; i < 3; i++) jMetal(b, new THREE.BoxGeometry(0.43 + i * 0.02, 0.05, 0.082), new THREE.Matrix4().setPosition(0, 0.032, 0.18 + i * 0.085), i % 2 ? hi : dk);
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.SphereGeometry(0.115, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.Matrix4().makeScale(1.18, 0.68, 1.08).setPosition(s * 0.255, 0.044, -0.17), dk);
      jMetal(b, new THREE.BoxGeometry(0.016, 0.024, 0.40), new THREE.Matrix4().setPosition(s * 0.20, 0.062, -0.07), br);
    }
    bx(b, 0, 0.064, 0.13, 0.44, 0.015, 0.046, LEATH);
    jMetal(b, new THREE.BoxGeometry(0.054, 0.022, 0.054), new THREE.Matrix4().setPosition(0, 0.068, 0.13), br);
  },
  deepgreaves: (b) => {
    const dk = [0.22, 0.24, 0.30, 1], br = [0.80, 0.62, 0.26, 1];
    bx(b, 0, 0.024, -0.3, 0.38, 0.048, 0.1, dk);
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.BoxGeometry(0.165, 0.054, 0.60), new THREE.Matrix4().setPosition(s * 0.098, 0.032, 0.04), dk);
      jMetal(b, new THREE.SphereGeometry(0.072, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.Matrix4().makeScale(1.05, 0.6, 1.1).setPosition(s * 0.098, 0.048, 0.02), br);
    }
  },
  deepboots: (b) => {
    const dk = [0.20, 0.22, 0.28, 1], br = [0.80, 0.62, 0.26, 1];
    for (const s of [-1, 1]) {
      jMetal(b, new THREE.BoxGeometry(0.105, 0.16, 0.135), new THREE.Matrix4().setPosition(s * 0.092, 0.08, -0.02), dk);
      jMetal(b, new THREE.BoxGeometry(0.105, 0.068, 0.19), new THREE.Matrix4().setPosition(s * 0.092, 0.034, 0.075), dk);
      jMetal(b, new THREE.BoxGeometry(0.112, 0.022, 0.142), new THREE.Matrix4().setPosition(s * 0.092, 0.15, -0.02), br);
    }
  },
};
// a strung bow along +z, grip at the origin, limbs bending back toward the archer (+y)
function bowModel(b, L, col, unstrung = false) {
  const pts = []; for (let i = -4; i <= 4; i++) { const z = i / 4 * L; pts.push([0, 0.13 * Math.pow(Math.abs(z) / L, 1.6) + (i === 0 ? -0.01 : 0), z]); }
  for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], c = pts[i + 1]; const mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2], len = Math.hypot(c[1] - a[1], c[2] - a[2]); const m = new THREE.Matrix4().makeRotationX(-Math.atan2(c[1] - a[1], c[2] - a[2])); m.setPosition(...mid); const th = 0.026 - Math.abs(mid[2]) / L * 0.012; b.geo('white', new THREE.BoxGeometry(0.02, th, len + 0.01), m, col); }
  bx(b, 0, 0.0, 0, 0.03, 0.04, 0.12, LEATH);
  if (!unstrung) { const m = new THREE.Matrix4(); m.setPosition(0, 0.13, 0); b.geo('white', new THREE.BoxGeometry(0.004, 0.004, L * 2), m, [0.88, 0.86, 0.8, 1]); }
}
// ashwood & horn recurve bow: double-curve siyah tips terminate exactly at (0, 0.13, ±0.68) to match ranged.js bowMesh string anchors
function recurveBowModel(b, unstrung = false) {
  const L = 0.68, ASH_C = [0.68, 0.56, 0.38, 1], HORN = [0.18, 0.16, 0.15, 1], BONE = [0.88, 0.84, 0.74, 1], GOLD = [0.8, 0.62, 0.26, 1], CRIM = [0.48, 0.11, 0.11, 1];
  const half = [[0, -0.01], [0.14, 0.035], [0.28, 0.11], [0.42, 0.175], [0.54, 0.185], [0.62, 0.155], [L, 0.13]];
  const pts = [];
  for (let i = half.length - 1; i > 0; i--) pts.push([0, half[i][1], -half[i][0]]);
  for (let i = 0; i < half.length; i++) pts.push([0, half[i][1], half[i][0]]);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], c = pts[i + 1], mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2];
    const len = Math.hypot(c[1] - a[1], c[2] - a[2]);
    const m = new THREE.Matrix4().makeRotationX(-Math.atan2(c[1] - a[1], c[2] - a[2])); m.setPosition(...mid);
    const az = Math.abs(mid[2]), tip = az > 0.50;
    const th = 0.028 - (az / L) * 0.013;
    b.geo('white', new THREE.BoxGeometry(tip ? 0.017 : 0.024, th, len + 0.012), m, tip ? HORN : ASH_C);
  }
  for (const s of [-1, 1]) {
    jMetal(b, new THREE.BoxGeometry(0.026, 0.022, 0.022), new THREE.Matrix4().setPosition(0, 0.184, s * 0.52), GOLD);
    b.geo('white', new THREE.BoxGeometry(0.018, 0.016, 0.024), new THREE.Matrix4().setPosition(0, 0.13, s * L), BONE);
  }
  bx(b, 0, -0.005, 0, 0.032, 0.042, 0.13, CRIM);
  for (const s of [-1, 1]) jMetal(b, new THREE.BoxGeometry(0.034, 0.044, 0.012), new THREE.Matrix4().setPosition(0, -0.005, s * 0.062), GOLD);
  if (!unstrung) b.geo('white', new THREE.BoxGeometry(0.004, 0.004, L * 2), new THREE.Matrix4().setPosition(0, 0.13, 0), [0.9, 0.88, 0.82, 1]);
}
function shirt(col, long) { return (b) => { const c = [...col, 1]; bx(b, 0, 0.025, 0.04, 0.42, 0.05, long ? 0.75 : 0.56, c); for (const s of [-1, 1]) bx(b, s * 0.31, 0.02, -0.15, 0.22, 0.04, 0.14, [col[0] * 0.9, col[1] * 0.9, col[2] * 0.9, 1]); bx(b, 0, 0.055, -0.21, 0.14, 0.01, 0.05, [col[0] * 0.6, col[1] * 0.6, col[2] * 0.6, 1]); }; }
function trousers(col) { return (b) => { const c = [...col, 1]; bx(b, 0, 0.025, -0.3, 0.36, 0.05, 0.1, c); for (const s of [-1, 1]) bx(b, s * 0.09, 0.025, 0.06, 0.16, 0.05, 0.64, c); }; }
// a pair standing: a dark sole a touch wider than the foot under a pale welt, the foot, a shaft as high as the boot's and the pale
// rim or cuff round its top (as outfit.js builds them worn)
function shoes(col, shaft = 0.1) {
  return (b) => {
    const c = [...col, 1], dark = [col[0] * 0.55, col[1] * 0.55, col[2] * 0.55, 1], pale = [0, 1, 2].map((i) => col[i] + ([0.8, 0.64, 0.44][i] - col[i]) * 0.62).concat(1);
    for (const s of [-1, 1]) {
      bx(b, s * 0.08, 0.011, 0.045, 0.104, 0.022, 0.27, dark); bx(b, s * 0.08, 0.026, 0.045, 0.1, 0.008, 0.264, pale);
      bx(b, s * 0.08, 0.052, 0.06, 0.09, 0.045, 0.2, c); bx(b, s * 0.08, 0.03 + shaft / 2, -0.045, 0.09, shaft, 0.1, c);
      bx(b, s * 0.08, 0.03 + shaft, -0.045, 0.1, 0.024, 0.11, pale);
    }
  };
}
for (const [k, h] of [['turnshoes', 0.1], ['boots', 0.24], ['ridingboots', 0.36]]) MODELS[k] = shoes(ITEMS[k].col, h);
for (const k in ITEMS) { const d = ITEMS[k]; if (MODELS[k]) continue; if (d.cat === 'body') MODELS[k] = shirt(d.col, k === 'robe' || k === 'mail' || k === 'brigandine'); if (d.cat === 'legs') MODELS[k] = trousers(d.col); if (d.cat === 'feet') MODELS[k] = shoes(d.col); }
const ICON_MODE = (d) => (d.cat === 'ring' ? 'ring' : d.cat === 'neck' ? 'neck' : (['weapon', 'torch'].includes(d.cat) || d.upright) && d.ranged !== 'xbow' ? 'up' : ['body', 'legs', 'feet', 'map', 'shield', 'cloak', 'key'].includes(d.cat) ? 'flat' : 'obj');
export function itemGeo(t, unstrung = false) {
  const key = unstrung ? t + ':unstrung' : t;
  if (!geoCache[key]) {
    CUR_CAT = ITEMS[t]?.cat || '';
    geoCache[key] = build((b) => (MODELS[t] || MODELS.rag)(b, unstrung));
    CUR_CAT = '';
  }
  return geoCache[key];
}
export function itemMesh(t) { const m = new THREE.Mesh(itemGeo(t), MATS.white); return m; }
// ---------------- a bag on the back ----------------
// y: where its bottom hangs below the chest bone; x: off to one side; cross: one strap across the body (else one over each
// shoulder); sc: the straps' colour
export const BAG_FIT = {
  shoulderbag: { y: -0.31, x: -0.075, cross: true }, satchel: { y: -0.27 }, haversack: { y: -0.29, sc: [0.46, 0.44, 0.33, 1] }, pack: { y: -0.3 },
  knapsack: { y: -0.31 }, frame: { y: -0.34, sc: ROPE_C }, basket: { y: -0.29, sc: ROPE_C }, pedlar: { y: -0.32 }, porterframe: { y: -0.38, sc: ROPE_C }, greatpack: { y: -0.34 }, dragonpack: { y: -0.33, sc: [0.22, 0.16, 0.15, 1] },
};
// this body's back and shoulders in the chest bone's frame: the back's surface behind the shoulder blades, the top of each
// shoulder a hand out from the neck, and the back and front of the trunk under it
function backFit(r) {
  if (r._backFit) return r._backFit;
  const P = r.body.pos, S = r.body.si, n = P.length / 3, ix = (nm) => r.bones.findIndex((b) => b.name === nm), ch = ix('chest'), sp = ix('spine'), [, cy, cz] = r.rest.chest;
  let back = 0, sh = 0, shOut = 0;
  for (let v = 0; v < n; v++) {
    const b = S[v * 4]; if (b !== ch && b !== sp) continue;
    const x = Math.abs(P[v * 3]), y = P[v * 3 + 1] - cy, z = P[v * 3 + 2] - cz;
    if (y > -0.12 && y < 0.18 && x < 0.12) back = Math.min(back, z);
    if (x > 0.095 && x < 0.13 && Math.abs(z) < 0.06) sh = Math.max(sh, y);
    if (x > 0.118 && x < 0.15 && Math.abs(z) < 0.06) shOut = Math.max(shOut, y);
  }
  if (!shOut) shOut = sh - 0.012;
  let bk = 0, fr = 0;
  for (let v = 0; v < n; v++) {
    if (S[v * 4] !== ch) continue; const x = Math.abs(P[v * 3]), y = P[v * 3 + 1] - cy, z = P[v * 3 + 2] - cz;
    if (Math.abs(x - 0.1) < 0.03 && Math.abs(y - (sh - 0.1)) < 0.02) { bk = Math.min(bk, z); fr = Math.max(fr, z); }
  }
  return (r._backFit = { back, sh, shOut, bk, fr });
}
const WORN = new Map();
// the bag t as worn on rig r: so is how far a cloak under it stands off the back (0: none), pad how far the clothes do. Its face
// goes against the cloak (or, with none, a little into the back, as ever), its straps from its top over the shoulders. Returns the
// mesh, placed for the chest bone, and where its outside is (for a shield slung over it).
export function wornBag(r, t, so = 0, pad = 0) {
  const fit = BAG_FIT[t] || { y: -0.28 }, A = backFit(r), bb = itemGeo(t).boundingBox;
  // on a cape, its face goes 4 mm into the cape's outside where the cape hangs at rest behind the chest
  let F = so ? A.back - so + 0.006 : A.back + 0.03;
  const cr = so && r.capeRest && r.capeRest.rest, NC = r.capeRest?.NC || 3, MID = (NC - 1) >> 1;
  if (cr) { const yc = r.rest.chest[1] - 0.05; for (let j = 0; j < r.capeRest.NR - 1; j++) { const a = (j * NC + MID) * 3, b = ((j + 1) * NC + MID) * 3; if (cr[a + 1] >= yc && cr[b + 1] <= yc) { const u = (cr[a + 1] - yc) / ((cr[a + 1] - cr[b + 1]) || 1); F = cr[a + 2] + (cr[b + 2] - cr[a + 2]) * u - r.rest.chest[2] - 0.007 + 0.004; break; } } }
  const px = fit.x || 0, py = fit.y, pz = F + bb.min.z;
  const M = (c) => [px - c[0], c[1] - py, pz - c[2]], hw = (bb.max.x - bb.min.x) / 2;
  // Shoulder-top clearance tracks the actual mantle/shirt thickness (not the wider back-cape standoff `so`), preventing floating strap loops
  const shY = (so ? A.shOut : A.sh) + (so ? pad + 0.018 : pad + 0.010);
  const backZ = Math.min(A.bk - (so ? so * 0.85 : pad + 0.010), F - 0.008);
  const top = Math.min(py + bb.max.y - 0.03, A.sh - 0.07), sx = so ? 0.130 : 0.1, lines = [];
  for (const s of fit.cross ? [1] : [-1, 1]) {
    const pts = [[px + s * Math.min(0.1, hw - 0.04), top, F - 0.008]];
    if (top < A.sh - 0.11) pts.push([s * sx, A.sh - 0.085, backZ]);
    pts.push([s * sx, shY - 0.010, backZ * 0.62], [s * sx, shY, -0.008], [s * (sx + 0.008), A.sh - 0.085, A.fr + pad + (so ? 0.012 : 0.004)], [s * (sx + 0.012), A.sh - 0.125, A.fr - 0.018]);
    lines.push(pts.map(M));
  }
  const key = t + ':' + lines.flat(2).map((v) => v.toFixed(3)).join(',');
  let g = WORN.get(key);
  if (g) {
    WORN.delete(key); WORN.set(key, g);
  } else {
    CUR_CAT = 'back'; g = build((b) => { (MODELS[t] || MODELS.rag)(b, true); for (const L of lines) strap(b, L, 0.038, 0.011, fit.sc || LEATH, [1, 0, 0]); }); CUR_CAT = '';
    WORN.set(key, g);
    if (WORN.size > 48) { const k = WORN.keys().next().value; WORN.get(k)?.dispose(); WORN.delete(k); }
  }
  const m = new THREE.Mesh(g, MATS.white); m.position.set(px, py, pz); m.rotation.y = Math.PI;
  m.userData.box = bb;   // the bag itself, without its straps (a cape stays under it: cape.js)
  return { mesh: m, out: pz - bb.max.z };
}
// where a back with no bag on it is: the back's surface behind the shoulder blades (chest bone frame)
export const backSurface = (r) => backFit(r).back;
// hip quiver worn on the right hip when arrows or bolts are equipped in the off-hand slot
const QUIVER_GEO = {};
function hipHalfWidth(r) {
  if (r._hipR != null) return r._hipR;
  const P = r.body.pos, n = P.length / 3, hy = r.rest?.hips?.[1] ?? 0.95;
  let rx = 0.165;
  for (let v = 0; v < n; v++) {
    const y = P[v * 3 + 1];
    if (y > hy - 0.10 && y < hy + 0.06) {
      const ax = Math.abs(P[v * 3]);
      if (ax < 0.28 && ax > rx) rx = ax;
    }
  }
  return (r._hipR = rx);
}
export function wornQuiver(r, t, eq = {}) {
  const isBolt = t === 'bolt';
  const key = isBolt ? 'bolt' : 'arrow';
  if (!QUIVER_GEO[key]) {
    QUIVER_GEO[key] = build((b) => {
      const leath = isBolt ? [0.28, 0.19, 0.12, 1] : [0.38, 0.24, 0.14, 1];
      const dark = [0.16, 0.10, 0.07, 1], rim = [0.22, 0.14, 0.09, 1], brass = [0.74, 0.58, 0.26, 1], shaft = isBolt ? [0.62, 0.49, 0.33, 1] : [0.74, 0.62, 0.43, 1];
      const H = isBolt ? 0.25 : 0.42, rTop = isBolt ? 0.056 : 0.052, rBot = isBolt ? 0.044 : 0.036;
      // main oval leather quiver body (mouth at y = 0, hanging down -y)
      const bodyM = new THREE.Matrix4().makeScale(0.78, 1, 1.12);
      bodyM.setPosition(0, -H * 0.5, 0);
      b.geo('white', new THREE.CylinderGeometry(rTop, rBot, H, 10), bodyM, leath);
      // recessed dark interior mouth so arrows/bolts visibly emerge from inside
      const inM = new THREE.Matrix4().makeScale(0.74, 1, 1.06);
      inM.setPosition(0, -0.004, 0);
      b.geo('white', new THREE.CylinderGeometry(rTop * 0.88, rTop * 0.88, 0.012, 10), inM, [0.06, 0.04, 0.03, 1]);
      // rolled leather rim collar & brass/iron reinforcement bands
      for (const [yy, h, s, col] of [[-0.02, 0.038, 1.07, rim], [-H * 0.36, 0.022, 1.02, brass], [-H + 0.025, 0.042, 0.96, dark]]) {
        const rr = rTop + (rBot - rTop) * (-yy / H);
        const bm = new THREE.Matrix4().makeScale(0.80, 1, 1.14);
        bm.setPosition(0, yy, 0);
        b.geo('white', new THREE.CylinderGeometry(rr * s, rr * s * 0.98, h, 10), bm, col);
      }
      // leather suspension strap rising up & slightly inward to meet the waist belt
      const strapM = new THREE.Matrix4().makeRotationZ(-0.28);
      strapM.setPosition(0.028, 0.035, 0);
      b.geo('white', new THREE.BoxGeometry(0.016, 0.11, 0.036), strapM, dark);
      const buckM = new THREE.Matrix4().makeRotationZ(-0.28);
      buckM.setPosition(0.024, 0.052, 0);
      b.geo('white', new THREE.BoxGeometry(0.020, 0.022, 0.044), buckM, brass);
      // fanned fletched arrows or crossbow bolts rising out of the quiver mouth
      const items = isBolt
        ? [[-0.016, -0.026, -0.10, 0.05, 0.11], [0.014, -0.020, 0.09, 0.04, 0.12], [0.0, 0.0, 0.0, 0.0, 0.13], [-0.014, 0.024, -0.08, -0.06, 0.115], [0.015, 0.022, 0.10, -0.05, 0.105]]
        : [[-0.016, -0.026, -0.11, 0.06, 0.165], [0.015, -0.020, 0.09, 0.04, 0.180], [0.0, 0.0, 0.0, 0.0, 0.192], [-0.015, 0.024, -0.08, -0.06, 0.172], [0.016, 0.022, 0.10, -0.05, 0.160]];
      const sr = isBolt ? 0.0065 : 0.005, fH = isBolt ? 0.052 : 0.078, fW = isBolt ? 0.024 : 0.030;
      const fCol1 = isBolt ? [0.76, 0.72, 0.64, 1] : [0.88, 0.87, 0.82, 1];
      const fCol2 = isBolt ? [0.58, 0.54, 0.46, 1] : [0.76, 0.19, 0.14, 1];
      for (const [ox, oz, rz, rx, topY] of items) {
        const len = topY + 0.06;
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz));
        const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
        const baseP = new THREE.Vector3(ox, -0.06, oz);
        const mid = baseP.clone().addScaledVector(dir, len * 0.5);
        const mS = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
        b.geo('white', new THREE.CylinderGeometry(sr, sr, len, 5), mS, shaft);
        // crossed feather vanes near the nock
        const fPos = baseP.clone().addScaledVector(dir, len - fH * 0.55);
        const mF1 = new THREE.Matrix4().compose(fPos, q, new THREE.Vector3(1, 1, 1));
        b.geo('white', new THREE.BoxGeometry(0.004, fH, fW), mF1, fCol1);
        const mF2 = new THREE.Matrix4().compose(fPos, q, new THREE.Vector3(1, 1, 1));
        b.geo('white', new THREE.BoxGeometry(fW, fH, 0.004), mF2, fCol2);
      }
    });
  }
  const m = new THREE.Mesh(QUIVER_GEO[key], MATS.white);
  const bt = eq?.body?.t;
  const skirtPad = !bt ? 0.012 : ['heavyplate', 'deepplate'].includes(bt) ? 0.048 : ['gambeson', 'brigandine', 'lightplate', 'chitinplate', 'robe'].includes(bt) ? 0.038 : 0.026;
  const xOff = hipHalfWidth(r) + skirtPad + 0.030;
  m.position.set(-xOff, 0.015, -0.105);
  m.rotation.set(0.14, 0.0, -0.10);
  return m;
}
// a shield's grip, in the hand's frame: a leather-wrapped bar through the fist along z at (x, y), on an iron post at each
// end standing off the boards' back at x1
export function shieldGripGeo(x, y, x1) {
  const k = [x, y, x1].map((v) => v.toFixed(3)).join(',');
  return geoCache['grip:' + k] || (geoCache['grip:' + k] = build((b) => {
    cylZ(b, x, y, 0, 0.016, 0.16, LEATH);
    for (const s of [-1, 1]) bx(b, (x + x1) / 2, y, s * 0.073, Math.abs(x1 - x) + 0.016, 0.026, 0.014, IRON);
  }));
}

// ---------------- icons rendered lazily on demand from the 3D models ----------------
const ICONS = {};
let ICON_STUDIO = null;
function iconStudio() {
  if (ICON_STUDIO) return ICON_STUDIO;
  // a small studio of its own: key light, sky fill, no fog or shadows; read back and tone-mapped here
  const sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
  // lit at half strength so nothing clips in the 8-bit target; the read-back curve doubles it again
  const key = new THREE.DirectionalLight(0xffffff, Math.PI * 0.72); key.position.set(-0.4, 0.7, 0.8); sc.add(key);
  const fill = new THREE.HemisphereLight(0xffffff, 0xffffff, Math.PI * 0.5); fill.color.setRGB(0.5, 0.52, 0.56); fill.groundColor.setRGB(0.22, 0.2, 0.18); sc.add(fill);
  // ACES-like curve then sRGB, as a lookup over the (halved) linear values
  const LUT = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) { const x = i / 255 * 2 * 1.05, y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14); LUT[i] = 255 * (y <= 0.0031308 ? y * 12.92 : 1.055 * Math.pow(Math.min(1, y), 1 / 2.4) - 0.055); }
  const cv = document.createElement('canvas');
  return (ICON_STUDIO = { sc, cam, LUT, rts: {}, bufs: {}, cv, cx: cv.getContext('2d'), oldClear: new THREE.Color(), box: new THREE.Box3(), c: new THREE.Vector3(), s: new THREE.Vector3() });
}
function renderOneIcon(t) {
  const d = ITEMS[t]; if (!d || !renderer) return '';
  const st = iconStudio(), { sc, cam, LUT, rts, bufs, cv, cx, oldClear, box, c, s } = st;
  const pw = d.w * 40, ph = d.h * 40, k2 = pw + 'x' + ph;
  const prevRT = renderer.getRenderTarget();
  const prevShadow = renderer.shadowMap.enabled;
  const hz = U.uHInfo.value.z;
  renderer.getClearColor(oldClear);
  const oldA = renderer.getClearAlpha();
  let g = null;
  try {
    U.uHInfo.value.z = 0;
    renderer.shadowMap.enabled = false;
    renderer.setClearColor(0x000000, 0);
    const mesh = itemMesh(t); g = new THREE.Group(); g.add(mesh); sc.add(g);
    const mode = ICON_MODE(d);
    if (mode === 'up') { mesh.rotation.x = -Math.PI / 2; g.rotation.set(0.25, 0.5, d.w > 1 ? 0.35 : 0); }
    else if (mode === 'flat') { mesh.rotation.x = Math.PI / 2; g.rotation.set(-0.35, 0.25, 0); if (d.cat === 'shield') mesh.rotation.x = 0; }
    else if (mode === 'ring') { mesh.rotation.x = Math.PI / 2; g.rotation.set(-0.46, 0.34, -0.18); }
    else if (mode === 'neck') { mesh.rotation.x = Math.PI / 2; g.rotation.set(-0.22, 0.16, 0); }
    else { g.rotation.set(0.45, 0.6, 0); }
    g.updateMatrixWorld(true);
    box.setFromObject(mesh); box.getCenter(c); box.getSize(s);
    const asp = pw / ph; let hw = s.x / 2 * 1.15, hh = s.y / 2 * 1.15; if (hw / hh > asp) hh = hw / asp; else hw = hh * asp;
    cam.left = c.x - hw; cam.right = c.x + hw; cam.top = c.y + hh; cam.bottom = c.y - hh; cam.position.set(0, 0, 5); cam.updateProjectionMatrix();
    const rt = rts[k2] || (rts[k2] = new THREE.WebGLRenderTarget(pw, ph, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, samples: 4 }));
    const buf = bufs[k2] || (bufs[k2] = new Uint8Array(pw * ph * 4));
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sc, cam);
    let ok = true;
    try { renderer.readRenderTargetPixels(rt, 0, 0, pw, ph, buf); } catch (e) { ok = false; }
    if (!ok) return '';
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    const img = cx.createImageData(pw, ph), id = img.data;
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
      const si = ((ph - 1 - y) * pw + x) * 4, di = (y * pw + x) * 4;
      const a = buf[si + 3] / 255, ia = a > 0.004 ? 1 / a : 0;
      // the target holds premultiplied-looking edges from MSAA over a clear background: un-premultiply before the curve
      id[di] = LUT[Math.min(255, Math.round(buf[si] * ia))];
      id[di + 1] = LUT[Math.min(255, Math.round(buf[si + 1] * ia))];
      id[di + 2] = LUT[Math.min(255, Math.round(buf[si + 2] * ia))];
      id[di + 3] = buf[si + 3];
    }
    cx.putImageData(img, 0, 0);
    return (ICONS[t] = cv.toDataURL());
  } finally {
    if (g) sc.remove(g);
    renderer.setRenderTarget(prevRT);
    renderer.setClearColor(oldClear, oldA);
    renderer.shadowMap.enabled = prevShadow;
    U.uHInfo.value.z = hz;
  }
}
export function icon(t) { return ICONS[t] || (ITEMS[t] ? renderOneIcon(t) : ''); }
export function renderIcons() {
  // Icons are now rendered lazily on first icon(t) request and cached, avoiding ~160 blocking WebGL readPixels stalls during boot.
}
