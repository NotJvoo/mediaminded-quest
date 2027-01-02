# The Expedition's world atlas

`scene.js` is the 3D world; it is path traced in headless Edge and the finished pictures go to `docs/expedition/art/atlas/`.

1. Install the packages listed in `../slot/README.md` (in this folder)
2. `LIMIT=100 node render.mjs "job=world&n=150&res=2000&tex=3600&grid=760&max=80"`, then `job=act1,act2&n=150&cres=1400`, `job=locked&n=130&res=2000&tex=3000&grid=620` `job=world3&n=130&res=2000&tex=3000&grid=620` and `job=puff&n=40&res=1000`; the Act III close-up is `job=act3&n=150&cres=1400`. Render `world` and `locked` in separate runs: together they can run out of graphics memory and come out blank.
3. `python bake.py` writes the WebP files

`world` is the map with Act II open, `world3` has Act III open too, `locked` has only Act I open, and `act1`/`act2`/`act3` are sharper close-ups that line up with it exactly. Each run prints where things land on the picture; copy those numbers into `ATLAS` in `docs/expedition/index.html` if the camera or the lands move.

## The climb (the screen where you pick your path)

`climb.js` is the picture behind each act's path and the five 3D markers on it (fight, elite, treasure, event, boss). The stops are always in the same places, so the ledges, trails and lanterns are part of the land.

1. `LIMIT=200 node render.mjs "job=tok_chest,climb3,climb1,climb2,tok_fight,tok_elite,tok_event,tok_boss&n=130&res=1500&grid=560&max=55&tres=600&tn=200"`
   Bigger than that and Act I is too large for an 8 GB card and comes out blank. The first job also warms the card up, so put a small one first.
2. `python bake_climb.py` adds the sky, haze and glow and writes `docs/expedition/art/climb/`
3. Each run prints where the stops land. If the layout or the camera changed, copy those lines into `CLIMB` in `docs/expedition/index.html`.

## The moments on the path (events and treasure)

`events.js` builds each event in each act's land, once per state. The three bosses are in `bosses.js`, each up or knocked out, for the `end` scenes. All states of a scene share one camera, so the page can fade from one to the next.

1. `LIMIT=290 node render.mjs "job=tok_chest,ev1_clerk_pinned,ev1_clerk_free,...&tres=100&tn=3&eres=1280&en=90&eg=420&max=25"` with about 14 scenes per run, roughly 10 seconds each (`SCENES` lists them all)
2. `python bake_climb.py . ev` writes `docs/expedition/art/events/`
