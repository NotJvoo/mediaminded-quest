# The Crown of the Beloved

`scene.js` models the two crowns (ruby for sets, sapphire for confirms), which are path traced in headless Edge, and draws the clouds and the light beams with shaders. The finished pictures go to `docs/crown/`. Everything here is made for this site.

1. Install the packages listed in `../slot/README.md` (in this folder)
2. `node render.mjs "job=sky,sets,confirms&n=150&res=1100&max=40&exp=1.3"` (a `max` under about 13 seconds gives a blank picture)
3. `python bake.py out ../../docs/crown` writes the WebP files

`render.mjs` patches the path tracer to skip broken samples, which otherwise leave black specks in the gold.
