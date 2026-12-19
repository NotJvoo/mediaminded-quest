# The Bounty Board

`scene.js` is the 3D board; it is path traced in headless Edge and the finished pictures go to `docs/bounty/`.

1. Install the packages listed in `../slot/README.md` (in this folder)
2. Render each job by itself: `T=200 LIMIT=190 node render.mjs "job=head&n=110&res=2070&grid=1300&max=170"`, then `foot` (`max=150`), `mid` (`n=90&res=1800&grid=800&max=60`), `sheets` (`n=90&res=1800&max=100`) and `seal` (`n=90&res=420`). If a picture comes out blank, the graphics card ran out of memory: lower `grid` and run it again.
3. `python bake.py` writes the WebP files
4. The X and dagger on a paid poster: `node render.mjs "job=knife&n=90&res=520&max=62"`, `python stroke.py out/stroke.png`, then `python knife.py out out`

`mid` is the planks and repeats downward without a seam, so the board grows with the number of posters. `head` and `foot` fade into it. In the page, `--u` is one unit of the scene; the board is 23 units wide.
