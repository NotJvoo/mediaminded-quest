# Orders From the King

`scene.js` is a royal scroll with a crown and a wax seal; it is path traced in headless Edge and the finished pictures go to `docs/orders/`. Everything here is made for this site.

1. Install the packages listed in `../slot/README.md` and copy the font as `sign.ttf` (in this folder)
2. Render: `node render.mjs "job=head&n=90&res=1800&max=80"`, then `foot` (`n=80&max=50`) and `job=mid,crown&n=80&res=1440&max=30`
3. `python bake.py` writes the WebP files

`mid` is parchment that repeats downward without a seam, so the scroll grows with what's on it. `head` and `foot` fade into it. In the page, `--u` is one unit of the scene; the scroll is 20 units wide.
