# The Expedition's world atlas

`scene.js` is the 3D world; it is path traced in headless Edge and the finished pictures go to `docs/expedition/art/atlas/`.

1. Install the packages listed in `../slot/README.md` (in this folder)
2. `LIMIT=100 node render.mjs "job=world&n=150&res=2000&tex=3600&grid=760&max=80"`, then `job=act1,act2&n=150&cres=1400`, `job=locked&n=130&res=2000&tex=3000&grid=620` `job=world3&n=130&res=2000&tex=3000&grid=620` and `job=puff&n=40&res=1000`; the Act III close-up is `job=act3&n=150&cres=1400`. Render `world` and `locked` in separate runs: together they can run out of graphics memory and come out blank.
3. `python bake.py` writes the WebP files

`world` is the map with Act II open, `world3` has Act III open too, `locked` has only Act I open, and `act1`/`act2`/`act3` are sharper close-ups that line up with it exactly. Each run prints where things land on the picture; copy those numbers into `ATLAS` in `docs/expedition/index.html` if the camera or the lands move.
