# Turns the renders in <folder>/out into the WebP files the King's Orders board uses.  python bake.py [folder with out/]
import os, sys
import numpy as np
from PIL import Image, ImageChops
here = os.path.dirname(os.path.abspath(__file__)); src = os.path.join(sys.argv[1] if len(sys.argv) > 1 else here, 'out'); dst = os.path.join(here, '..', '..', 'docs', 'orders'); os.makedirs(dst, exist_ok=True)
load = lambda n: Image.open(os.path.join(src, n + '.png')).convert('RGBA')
def save(im, name, q): p = os.path.join(dst, name + '.webp'); im.save(p, quality=q, method=6); print(name, im.size, os.path.getsize(p) >> 10, 'kB')
def fade(im, y0, y1):   # alpha goes from full at y0 to nothing at y1, so the piece melts into the repeating parchment
    m = Image.new('L', (1, im.height)); [m.putpixel((0, y), int(255 * min(1, max(0, (y - y1) / (y0 - y1))))) for y in range(im.height)]
    im.putalpha(ImageChops.multiply(im.getchannel('A'), m.resize(im.size))); return im
U = 90   # pixels per unit
head = load('head'); save(fade(head, head.height - 1.2 * U, head.height - 2), 'head', 84)
save(load('mid'), 'mid', 78)
foot = load('foot'); save(fade(foot, 1.1 * U, 2), 'foot', 84)
save(load('crown').resize((160, 160), Image.LANCZOS), 'crown', 88)
