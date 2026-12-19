# Turns the renders in <folder>/out into the WebP files the Bounty Board uses.  python bake.py [folder with out/]
import os, sys
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__)); src = os.path.join(sys.argv[1] if len(sys.argv) > 1 else here, 'out'); dst = os.path.join(here, '..', '..', 'docs', 'bounty'); os.makedirs(dst, exist_ok=True)
load = lambda n: Image.open(os.path.join(src, n + '.png')).convert('RGBA')
def save(im, name, q): p = os.path.join(dst, name + '.webp'); im.save(p, quality=q, method=6); print(name, im.size, os.path.getsize(p) >> 10, 'kB')
def fade(im, y0, y1):   # alpha goes from full at y0 to nothing at y1, so the piece melts into the repeating planks
    m = Image.new('L', (1, im.height)); [m.putpixel((0, y), int(255 * min(1, max(0, (y - y1) / (y0 - y1))))) for y in range(im.height)]
    from PIL import ImageChops; a = ImageChops.multiply(im.getchannel('A'), m.resize(im.size)); im.putalpha(a); return im
U = 90   # pixels per plank unit in head and foot
head = load('head'); save(fade(head, head.height - 1.3 * U, head.height - 2), 'head', 82)
mid = load('mid').convert('RGB'); save(mid, 'mid', 78)
foot = load('foot'); foot = foot.crop((0, 0, foot.width, round(6.33 * U))); save(fade(foot, 1.3 * U, 2), 'foot', 82)
sheets = load('sheets'); w = sheets.width // 3
for i in range(3): save(sheets.crop((i * w, 0, (i + 1) * w, sheets.height)).resize((540, 680), Image.LANCZOS), 'sheet%d' % (i + 1), 80)
seal = load('seal'); save(seal.crop(seal.getbbox()).resize((260, 260), Image.LANCZOS), 'seal', 82)
