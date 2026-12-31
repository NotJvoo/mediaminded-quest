# Turns the renders in <folder>/out into the WebP files the Expedition uses.  python bake.py [folder with out/]
import os, sys
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__)); src = os.path.join(sys.argv[1] if len(sys.argv) > 1 else here, 'out'); dst = os.path.join(here, '..', '..', 'docs', 'expedition', 'art', 'atlas'); os.makedirs(dst, exist_ok=True)
for name, w, quality in (('world', 1800, 80), ('locked', 1800, 80), ('world3', 1800, 80), ('act1', 1200, 80), ('act2', 1200, 80), ('act3', 1200, 80), ('puff', 420, 80)):
    if not os.path.exists(os.path.join(src, name + '.png')): continue   # bakes what was rendered
    im = Image.open(os.path.join(src, name + '.png')).convert('RGBA')
    if name == 'puff': im = im.crop(im.getbbox())
    else: im = im.convert('RGB')
    im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS); out = os.path.join(dst, name + '.webp'); im.save(out, quality=quality, method=6); print(name, im.size, os.path.getsize(out) >> 10, 'kB')
