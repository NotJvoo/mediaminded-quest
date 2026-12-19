# Paints the brush stroke that makes the large red X on a paid poster.  python stroke.py <out.png>
import sys
import numpy as np
from PIL import Image, ImageFilter
W, H, SS = 1000, 230, 2; w, h = W * SS, H * SS; rng = np.random.default_rng(11)
def noise(nx, ny, sx, sy):   # smooth noise stretched to w x h
    a = rng.random((ny, nx)).astype('f4'); return np.asarray(Image.fromarray(a).resize((sx, sy), Image.BICUBIC))
x = np.linspace(0, 1, w)[None, :]; y = np.linspace(-1, 1, h)[:, None]
bow = .10 * np.sin(x * 3.0 + .2) - .04; wid = .60 + .10 * np.sin(x * 2.4 + .9) - .16 * x ** 3 + .05 * (noise(26, 1, w, 1) - .5)   # the path bends a little and the brush lifts at the end
u = (y - bow) / wid   # -1..1 across the brush
hair = .6 * noise(5, 150, w, h) + .4 * noise(14, 320, w, h)                 # long streaks left by the bristles
rag = noise(1, 90, 1, h)[:, :1]; start = .035 + .05 * rag + .03 * u ** 2; stop = .965 - .13 * noise(1, 120, 1, h)[:, :1] - .05 * u ** 2
load = 1.25 - 1.0 * np.clip((x - .25) / .75, 0, 1) ** 1.6 - .28 * np.abs(u) ** 5    # paint runs out along the stroke
a = np.clip((load - hair) * 5.5, 0, 1) * np.clip((1 - np.abs(u) + .10 * (noise(60, 3, w, h) - .5)) * 26, 0, 1) * np.clip((x - start) * 70, 0, 1) * np.clip((stop - x) * 45, 0, 1)
spl = np.zeros((h, w), 'f4')   # a few flicked drops
for _ in range(26):
    cx, cy, r = rng.uniform(.5, .99) * w, (rng.normal(0, .55) * .5 + .5) * h, rng.uniform(1.5, 8) * SS * .8; Y, X = np.ogrid[:h, :w]; spl = np.maximum(spl, np.clip(r - np.hypot((X - cx) * .7, Y - cy), 0, 1))
a = np.maximum(a, spl); tone = .72 + .42 * (noise(7, 170, w, h) - .5) + .20 * np.exp(-((np.abs(u) - .86) / .12) ** 2) * -1 + .10 * (1 - x)
wet = np.clip((hair < .28) * (load > .6) * (noise(9, 60, w, h) - .45) * 2.2, 0, 1)   # thin light along the wet ridges
rgb = np.stack([np.clip(198 * tone + 60 * wet, 0, 255), np.clip(20 * tone + 46 * wet, 0, 255), np.clip(14 * tone + 34 * wet, 0, 255), a * 246], -1).astype('u1')
Image.fromarray(rgb, 'RGBA').resize((W, H), Image.LANCZOS).save(sys.argv[1]); print('stroke ok')
