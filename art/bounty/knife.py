# Finishes the dagger and the brush stroke on paid posters.  python knife.py <folder with knife.png> <folder with stroke.png>
# Adds polish to the blade, the cut in the paper and the shadow the dagger throws on it, then writes the WebP files.
import os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
dst = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'docs', 'bounty')
im = Image.open(os.path.join(sys.argv[1], 'knife.png')).convert('RGBA').resize((520, 520), Image.LANCZOS); a = np.asarray(im).astype('f4')
tip, hilt = np.array([133., 446.]), np.array([273., 244.]); ax = hilt - tip; L = np.hypot(*ax); ax /= L; side = np.array([-ax[1], ax[0]])   # side points down and to the right
Y, X = np.mgrid[:520, :520]; d = np.stack([X - tip[0], Y - tip[1]], -1); along, across = d @ ax, d @ side
rgb = a[..., :3]; blade = (np.ptp(rgb, -1) < 34) & (rgb.mean(-1) > 70) & (along < L) & (a[..., 3] > 0); half = 11 + 34 * np.clip(along / L, 0, 1) ** .8; u = across / half
ray = np.interp(along / L, np.linspace(0, 1, 13), [1.1, 1.0, 1.24, .92, 1.05, 1.34, 1.5, 1.1, .9, 1.06, 1.0, .82, .6])   # bands of light along the steel
k = np.where(u < 0, 1.36 + .10 * u, .66 + .10 * u) * ray + .75 * np.exp(-(u / .07) ** 2) + .28 * (np.abs(u) > .74) * (u < 0)
tint = np.array([.97, 1.0, 1.07]); a[..., :3] = np.where(blade[..., None], np.clip(rgb * k[..., None] * tint, 0, 255), rgb); im = Image.fromarray(a.astype('u1'), 'RGBA')
# the shadow swings out from the point: the further up the dagger, the further it is from the paper
t, s = np.radians(23), .93; c, sn = np.cos(t) / s, np.sin(t) / s; tx, ty = tip   # output -> input, a turn about the point
sh = im.getchannel('A').transform((520, 520), Image.AFFINE, (c, sn, tx - c * tx - sn * ty, -sn, c, ty + sn * tx - c * ty), Image.BICUBIC)
near, far = np.asarray(sh.filter(ImageFilter.GaussianBlur(3))).astype('f4'), np.asarray(sh.filter(ImageFilter.GaussianBlur(11))).astype('f4'); m = np.clip(np.hypot(d[..., 0], d[..., 1]) / 380, 0, 1); shade = (near * (1 - m) + far * m) * (.66 - .2 * m)
out = Image.new('RGBA', (520, 520)); black = Image.new('RGBA', (520, 520), (20, 8, 2, 0)); black.putalpha(Image.fromarray(shade.astype('u1'))); out.alpha_composite(black)
cut = Image.new('RGBA', (2080, 2080)); dr = ImageDraw.Draw(cut); p = lambda al, ac: tuple((tip + ax * al + side * ac) * 4)   # a torn slit with lifted paper around it
dr.polygon([p(-7, -23), p(-13, 0), p(-7, 25), p(5, 15), p(7, 0), p(5, -14)], fill=(232, 205, 150, 235)); dr.polygon([p(-1, -19), p(-7, 0), p(-1, 20), p(5, 12), p(6, 0), p(5, -12)], fill=(28, 10, 4, 255)); out.alpha_composite(cut.resize((520, 520), Image.LANCZOS).filter(ImageFilter.GaussianBlur(.5)))
out.alpha_composite(im); p1 = os.path.join(dst, 'knife.webp'); out.resize((420, 420), Image.LANCZOS).save(p1, quality=86, method=6)
p2 = os.path.join(dst, 'stroke.webp'); Image.open(os.path.join(sys.argv[2], 'stroke.png')).resize((640, 147), Image.LANCZOS).save(p2, quality=84, method=6); print([os.path.getsize(x) >> 10 for x in (p1, p2)], 'kB')
