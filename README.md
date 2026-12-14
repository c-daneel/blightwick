# Blightwick

A PS1/PS2-style 3D medieval survival action RPG for the browser, built with vanilla ES modules and Three.js (zero build step).

## Play Locally
- **Windows one-click**: Double-click `Play Blightwick.bat` (starts a local server on `http://127.0.0.1:18765/` and opens an app window).
- **Any OS**: Serve the `game/` directory with any static HTTP server (e.g. `python dev_server.py` or `python -m http.server 8765 --directory game`) and open it in Chrome, Edge, Firefox, or Safari. Opening `index.html` directly via `file://` won't work because browsers block ES module imports from `file://`.

## Play Online
Once GitHub Pages is enabled (**Settings → Pages → Source: GitHub Actions**), Blightwick is live at:
https://c-daneel.github.io/blightwick/

## Deploy to GitHub Pages
This repo includes `.github/workflows/pages.yml` configured to deploy the `game/` folder automatically on every push to `main`.

## What's Where
- `game/`: Static web app (`index.html`, `js/` modules, `tex/` material atlas, `chars/` character/animal/foe/monster meshes, `models/` tree meshes, `data/` star catalog).
- `assets/`: Optional Blender (`bpy`) asset-generation scripts.
- `Play Blightwick.bat`, `launcher.pyw`, `dev_server.py`: Local Windows launcher and development server.
