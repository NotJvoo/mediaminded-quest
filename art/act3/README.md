# Act III: The Dead Air Peaks

`scene.js` models and animates everything in Act III of the Expedition in 3D: the five creatures, the boss Hrimvoss, the props of the fights and the mountain pass behind them. The finished pictures go to `docs/expedition/art/`.

1. Install `three` and `esbuild` in this folder (versions in `../slot/README.md`). It draws with your graphics card in headless Edge.
2. `node render.mjs` draws every frame at full size into `out/`. One creature or one move: `node render.mjs "who=wyrm&an=idle"`.
3. `python bake.py` shrinks the frames to pixel art, writes one strip per move and `pass.webp`, and prints the `ART` entries. Paste those into `docs/expedition/act3.js` if a size changed.

The first half of an attack strip is the wind-up; the game stretches it over the cast bar.
