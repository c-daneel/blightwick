# Blightwick

*The bells have not rung in forty days. The dead walk the march.*

**Blightwick** is a 3D medieval dark-fantasy survival action RPG built for the browser with vanilla ES modules and Three.js (zero build step, zero bundler).

## Play

- **Play online (GitHub Pages):** https://c-daneel.github.io/blightwick/
- **Windows one-click:** Double-click `Play Blightwick.bat` to start the local server on `http://127.0.0.1:18765/` and open a dedicated app window.
- **Any OS:** Serve the `game/` directory over HTTP (for example, `python dev_server.py` or `python -m http.server 8765 --directory game`) and open it in Chrome, Edge, Firefox, or Safari. Opening `game/index.html` directly via `file://` will not work because browsers block ES module imports from `file://`.

## Features

### Procedural Open World & Landmarks
- **Seed-based infinite streaming terrain:** Plains, woods, marshes, rivers with branching creeks, varied lakes, and mountain ranges—share a world seed to generate the exact same march.
- **Settlements & structures:** Walled cities (with roads, alleys, markets, blacksmiths, taverns, guildhalls, clocktowers, and gatehouses), villages, abbeys, windmills, river watermills, ruins, watchtowers with fightable basements, and natural cave systems.
- **Dynamic atmosphere & real night sky:** Full day/night cycle with canonical hours, rain/fog/storms, ambient wildlife, and a night sky rendered from a real visible-star catalog.

### Combat & Equipment
- **Souls-like third-person combat:** Light and heavy attack chains, weapon-class skills, directional dodges with invincibility frames, blocking, jump attacks, crouch stealth and backstabs, target lock-on, bows, crossbows, and throwing knives.
- **Broad arsenal & gear:** One-handed weapons, flails, polearms, colossal two-handers (swords, greataxes, and greatclubs with distinct heavy movesets), pickaxes, hammers, shields, layered armor (tunics, cloaks with cloth physics, chainmail, light/heavy plate, helms), plus ring and necklace slots with special effects.
- **Two swappable loadouts** and a **dark-fantasy corpse-run loop** (dropped gear stays on your body where you fell).

### Progression, Dungeons & Bosses
- **Early & mid-world exploration:** Raid towns, watchtower basements, and wild caves guarded by undead, bears, river trolls, town blacksmiths, and mini-bosses. Follow notes found on town tables to locate bosses and hidden treasure stashes.
- **Hilltop Castle & 3-Level Dungeon:** Explore a multi-level castle and delve into a sprawling procedural underground dungeon with unlockable shortcuts, culminating in the **Lord Marshal**, the **King's Chamber**, and the **Anti-Dragonfire Shield**.
- **Late-game hunts:**
  - **Vaskhar, the Twin-Headed Wyrm** — tracked via the King's map.
  - **The Silk Wood** — spider-infested woods, ruins, and spider caves leading to the **Brood-Mother**.
  - **Mountain Mineshafts & Deep Caves** — sprawling underground mines, the **Pit Foreman**, and the shape-shifting **Ossuary** skeleton boss deep below.

### Survival, Crafting & Inventory
- **Container-based grid inventory:** Your clothing, satchels, and knapsacks provide your grid storage slots (with rotatable items and no arbitrary weight limit).
- **Tiered lighting:** Candles, torches, refillable candle lanterns, and refillable oil lanterns for caves and night exploration.
- **Foraging, hunting & campcraft:** Fell trees for firewood, build campfires, hunt beasts, roast meat (at campfires or rare town cooking pots), forage cave mushrooms, and fletch arrows from firewood, deer antlers, and feathers.
- **Interactive map & compass:** Place and clear custom map waypoints that track live on your HUD compass.

### Character Creator, Controller & Mobile Support
- Customize name, body, build, age, height, skin tone, detailed face sliders, hairstyles (with lightweight hair physics), hair colour, beard, and world seed.
- Seamless **keyboard + mouse**, **gamepad** (Dark Souls–style layout), and **mobile phone touch controls** (auto-detected on touch devices or toggleable in Settings: virtual joystick, swipe camera look, combat buttons, tappable quickbar/prompts, and fullscreen mode / PWA Home Screen support to hide the URL bar).
- Browser-side persistence via `localStorage` with multiple graphics/performance presets (render scale, auto-resolution, shadows, bloom, MSAA, clouds, grass, weather).

## Controls

| Action | Keyboard & Mouse | Controller |
| --- | --- | --- |
| Move / Camera | `W A S D` / Mouse (or Arrow keys) | Left Stick / Right Stick |
| Sprint / Crouch | `Shift` / `C` | Hold `L3` / Hold `R3` |
| Jump / Roll | `X` / `Space` | `A` / `B` |
| Light / Heavy Attack | `Left Click` / `Shift+Left Click` (or `F`) | `RB` / `RT` |
| Block or Aim / Weapon Skill | `Right Click` / `Shift+Right Click` (or `R`) | `LB` / `LT` |
| Lock On (Switch Target) | `Q` or `Middle Click` (Scroll) | Tap `R3` (Flick Right Stick) |
| Interact / Quickbar | `E` / `1`–`5` | `X` / `D-Pad` |
| Swap Loadout / Light Source | `Z` / `T` | Tap `Y` / Hold `Y` |
| Throw Knife | `G` | — |
| Inventory / Map | `Tab` or `I` / `M` (`Q`/`E` switch tabs) | `View` (`LB`/`RB` switch tabs) |
| Pause / Perf Overlay | `Esc` / `F3` | `Start` |

## Project Structure

- `game/` — Self-contained static web app deployed to GitHub Pages:
  - `index.html` — Entry point, HUD, inventory/map/creator UI, and module boot loader.
  - `js/` — Vanilla ES modules (Three.js r170, world streaming, terrain, architecture, dungeons, mineshafts, caves, player/combat/rigging, hair/cape physics, items/inventory, animals/monsters/bosses, stars/atmosphere, audio).
  - `tex/` — Shared material and alpha atlases.
  - `chars/`, `models/` — Pre-built character, animal, foe, monster, and tree mesh bundles.
  - `data/` — Visible-star catalog for the night sky.
  - `.nojekyll` — Disables Jekyll processing on GitHub Pages.
- `assets/` — Optional Blender (`bpy`) Python scripts used to build/rebuild mesh and texture assets.
- `.github/workflows/pages.yml` — GitHub Actions workflow that automatically deploys `game/` to GitHub Pages on push to `main`.
- `Play Blightwick.bat`, `Dev Server.bat`, `launcher.pyw`, `dev_server.py` — Local Windows launcher and HTTP/1.1 development server.
