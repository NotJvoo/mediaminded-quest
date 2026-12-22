# out/*.png -> docs/crown/*.webp. The crown is trimmed to its edges; a small copy is for portraits.
import sys; import numpy as np; from PIL import Image, ImageFilter
src, dst = sys.argv[1], sys.argv[2]
for k in ('sets', 'confirms'):
    im = Image.open(f'{src}/crown_{k}.png').convert('RGBA'); im = im.crop(im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox())
    # the path tracer leaves a few black ticks on the band: fill them from the gold around them
    a = np.array(im); h = a.shape[0]; bad = (a[..., :3].max(-1) < 60) & (a[..., 3] > 200); bad[:int(h * .7)] = False; fill = np.array(im.convert('RGB').filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(3))); g = np.array(Image.fromarray(bad).convert('L').filter(ImageFilter.MaxFilter(3))) > 0; a[g, :3] = (fill[g] * .82).astype('uint8'); im = Image.fromarray(a)
    for w, n in ((640, ''), (160, '_s')): im.resize((w, round(im.height * w / im.width)), Image.LANCZOS).save(f'{dst}/{k}{n}.webp', quality=88, method=6)
    print(k, im.size)
for k, n in (('cloudL', 'cloud1'), ('cloudR', 'cloud2')): Image.open(f'{src}/{k}.png').save(f'{dst}/{n}.webp', quality=80, alpha_quality=85, method=6)
for k in ('rays1', 'rays2'): Image.open(f'{src}/{k}.png').resize((420, 560), Image.LANCZOS).save(f'{dst}/{k}.webp', quality=78, alpha_quality=80, method=6)
