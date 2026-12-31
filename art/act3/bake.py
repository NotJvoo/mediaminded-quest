# Shrinks the big frames in <folder>/out into the pixel-art strips the Expedition uses, and prints their ART entries.  python bake.py [folder with out/]
import os, sys, json
import numpy as np
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__)); src = os.path.join(sys.argv[1] if len(sys.argv) > 1 else here, 'out'); dst = sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, '..', '..', 'docs', 'expedition', 'art')
if os.path.exists(os.path.join(src, 'pass.png')):   # the backdrop, its sky left clear
    im = Image.open(os.path.join(src, 'pass.png')).convert('RGBA'); f = os.path.join(dst, 'pass.webp'); im.save(f, quality=84, method=6); print('pass', im.size, os.path.getsize(f) >> 10, 'kB')
COL = {'wyrm': 56}; LINE = (16, 20, 44); PIN = [(52, 220, 255), (150, 244, 255), (214, 40, 44), (120, 16, 26), (240, 184, 64)]   # accents that must survive the small palette
for who, m in json.load(open(os.path.join(src, 'meta.json'))).items():
    fw, fh = m['fw'], m['fh']; strips = {}
    for an, n in m['anims'].items():
        im = np.asarray(Image.open(os.path.join(src, f'{who}_{an}.png')).convert('RGBA')).astype(np.float64); s = im.shape[0] // fh; a = im[..., 3:] / 255
        def box(x): return x.reshape(fh, s, fw * n, s, -1).mean((1, 3))
        al = box(a); rgb = box(im[..., :3] * a) / np.maximum(al, 1e-6); strips[an] = (np.clip(rgb, 0, 255), al[..., 0] > .5)
    px = np.concatenate([r[k] for r, k in strips.values()]); px = np.clip((px - 128) * 1.12 + 132, 0, 255).astype(np.uint8); step = max(1, len(px) // 400000)
    pal = Image.fromarray(px[::step].reshape(1, -1, 3)).quantize(COL.get(who, 36), Image.Quantize.MEDIANCUT, kmeans=3); ys, xs = [], []
    n0 = COL.get(who, 36); pv = pal.getpalette()[:n0 * 3] + [v for c in PIN for v in c]; pal = Image.new('P', (1, 1)); pal.putpalette(pv + pv[:3] * (256 - len(pv) // 3))
    for an, (rgb, k) in strips.items():
        q = np.asarray(Image.fromarray(np.clip((rgb - 128) * 1.12 + 132, 0, 255).astype(np.uint8)).quantize(palette=pal, dither=Image.Dither.NONE).convert('RGB')); out = np.zeros((*k.shape, 4), np.uint8); out[k, :3] = q[k]; out[k, 3] = 255
        n = m['anims'][an]
        for f in range(n):   # a dark line around each frame, one pixel wide
            sl = slice(f * fw, (f + 1) * fw); kk = k[:, sl]; p = np.pad(kk, 1); e = (p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]) & ~kk; o = out[:, sl]; o[e] = (*LINE, 255)
            if an == 'idle': y, x = np.nonzero(kk); ys += [y.min(), y.max() + 1]; xs += [x.min(), x.max() + 1]
        im = Image.fromarray(out).quantize(255, Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE); im.save(os.path.join(dst, f'{who}_{an}.png'), optimize=True)
    print(f'"{who}":' + json.dumps({'anims': m['anims'], 'fr': False, 'fw': fw, 'fh': fh, 'bb': [int(min(xs)), int(min(ys)), int(max(xs)), int(max(ys))]}, separators=(',', ':')) + ',', sum(os.path.getsize(os.path.join(dst, f'{who}_{a}.png')) for a in m['anims']) >> 10, 'kB', file=sys.stdout)
