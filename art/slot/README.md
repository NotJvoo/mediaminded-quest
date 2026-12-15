# The Gilded Gamble, the loot chests and the Forge

Source of the Shop's slot machine, the seven loot chests and the Forge's anvil and hammer. `scene.js` is the 3D model; it is path traced in headless Edge and the finished pictures go to `docs/shop/`.

1. `npm i --legacy-peer-deps three@0.187.0 three-gpu-pathtracer@0.0.31 three-mesh-bvh@0.10.1 esbuild` (in this folder)
2. Copy a bold serif font here as `sign.ttf` (the sign uses Palatino Linotype Bold from Windows, `palab.ttf`; it is not in the repo because of its license)
3. `bash all.sh` renders everything into `out/` (needs a WebGPU graphics card, about 20 minutes)
4. `python bake.py` writes the WebP files and prints the CSS positions of the light layers

One picture at a time: `node render.mjs "job=base&n=60&res=1000"`.

The gear symbols in `svg/` are from https://game-icons.net, CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/): broadsword, breastplate, boots and gem-necklace by Lorc; templar-shield, black-knight-helm, gauntlet and diamond-ring by Delapouite; armored-pants by Irongamer. Changes: extruded, beveled and rendered as gold.
