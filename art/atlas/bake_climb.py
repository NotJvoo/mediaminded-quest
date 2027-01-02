# Finishes the climb and event renders: soft grain removal, haze by distance, each act's own sky, glow around the lights, and WebP.  python bake_climb.py [folder with out/] [only names starting with this]
import os, sys
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as nd
here = os.path.dirname(os.path.abspath(__file__)); src = os.path.join(sys.argv[1] if len(sys.argv) > 1 else here, 'out'); dst = os.path.join(here, '..', '..', 'docs', 'expedition', 'art', 'climb'); os.makedirs(dst, exist_ok=True)
rng = np.random.default_rng(7)
def noise(h, w, cells, octaves=5, stretch=1):   # soft cloud noise, 0 to 1
    out = np.zeros((h, w)); amp = 1; tot = 0
    for o in range(octaves):
        gh, gw = max(2, int(cells * 2 ** o * h / w * stretch)) + 3, int(cells * 2 ** o) + 3
        out += amp * nd.zoom(rng.random((gh, gw)), (h / (gh - 3), w / (gw - 3)), order=3)[:h, :w]; tot += amp; amp *= .5
    return np.clip((out / tot - .25) * 2, 0, 1)
col = lambda s: np.array([int(s[i:i + 2], 16) / 255 for i in (1, 3, 5)])
def grad(h, w, stops):
    t = np.linspace(0, 1, h); ys = [s[0] for s in stops]; return np.repeat(np.stack([np.interp(t, ys, [col(s[1])[c] for s in stops]) for c in range(3)], -1)[:, None], w, 1)
blob = lambda yy, xx, x, y, r: np.exp(-(((xx - x) / r) ** 2 + ((yy - y) / r) ** 2))
def stars(img, yy, n, top):
    h, w = img.shape[:2]
    for _ in range(n):
        x, y, s = rng.integers(2, w - 2), int(rng.random() ** 1.3 * h * top) + 1, rng.random(); img[y, x] += .35 + .6 * s
        if s > .8: img[y, x - 1:x + 2] += .22; img[y - 1:y + 2, x] += .22
def sky(act, h, w):
    yy, xx = np.mgrid[0:h, 0:w] / w
    if act == 1:   # a red dusk, smoke rising from the crater
        s = grad(h, w, [(0, '#1c1230'), (.16, '#4a1f3d'), (.3, '#a8442f'), (.42, '#f0903c'), (1, '#f0903c')]); n = noise(h, w, 5, 6, 2.2); s = s * (1 - .55 * (n[..., None] * np.clip(1 - yy / .30, 0, 1)[..., None]))
        pl = np.clip(1 - np.abs(xx - .5 - .10 * np.clip(.13 - yy, 0, 1) * 5) / (.05 + 1.1 * np.clip(.15 - yy, 0, 1)), 0, 1) * noise(h, w, 9, 5); s = s * (1 - pl[..., None] * .8) + col('#2a1a24') * pl[..., None] * .8
        return s + blob(yy, xx, .5, .13, .17)[..., None] * col('#ff5a14') * .75
    if act == 2:   # deep water light: shafts falling through a green gloom
        s = grad(h, w, [(0, '#0d5f6c'), (.2, '#0a4657'), (.45, '#0e6a6a'), (1, '#0e6a6a')]); s *= (.72 + .5 * noise(h, w, 4, 5))[..., None]; a = (xx - .5) / (yy + .32); r = nd.gaussian_filter1d(rng.random(900), 6); r = (r - r.min()) / (r.max() - r.min())
        return s + (np.interp(a, np.linspace(-2.2, 2.2, 900), r) ** 2.4 * np.clip(1 - yy / .42, 0, 1))[..., None] * col('#8fffe4') * .5
    s = grad(h, w, [(0, '#050920'), (.2, '#10245a'), (.38, '#2f5f9e'), (1, '#2f5f9e')]); stars(s, yy, 420, .32)   # clear and cold, with the northern lights
    for k, (c, y0, a) in enumerate([('#3dffae', .115, .62), ('#37d6ff', .07, .42), ('#a06bff', .035, .38)]):
        x = xx[0]; base = y0 + .032 * np.sin(x * 7 + k * 2) + .015 * np.sin(x * 17 + k); rays = nd.gaussian_filter1d(rng.random(w), 5); rays = (rays - rays.min()) / (rays.max() - rays.min()); ln = .055 + .07 * rays; d = base - yy
        s += (np.where(d > 0, np.exp(-d / ln), np.exp(d / .006)) * (.35 + .65 * rays) * (.5 + .5 * np.sin(x * 5 + k * 1.7)) * a)[..., None] * col(c)
    mx, my = .865, .062; m = np.hypot(xx - mx, yy - my); s += blob(yy, xx, mx, my, .07)[..., None] * col('#9fc4ff') * .35; disc = np.clip((.027 - m) * 900, 0, 1)[..., None]; return s * (1 - disc) + disc * (col('#eaf3ff') * (.86 + .14 * noise(h, w, 30, 3))[..., None])
HAZE = {1: ('#c0562f', .62, 1.16), 2: ('#12716f', .66, 1.0), 3: ('#5e8cc6', .50, 1.0)}
def finish(name, act, size, to, gain=1, q=84):
    global rng; rng = np.random.default_rng(7)   # the same sky behind every state of a scene
    im = Image.open(os.path.join(src, name + '.png')).convert('RGBA'); a = np.asarray(im, float) / 255; rgb, al = a[..., :3], a[..., 3:]; z = np.asarray(Image.open(os.path.join(src, name + '_z.png')).convert('RGB').resize(im.size), float)[..., :2] / 255
    med = nd.median_filter(rgb, (3, 3, 1)); off = np.abs(rgb - med).max(-1, keepdims=True); rgb = np.where(off > .16, med, rgb)   # stray sparks from the lamps
    g = nd.gaussian_filter(rgb, (1.1, 1.1, 0)); flat = np.exp(-(np.abs(rgb - g).max(-1, keepdims=True) / .05) ** 2); rgb = rgb * (1 - .75 * flat) + g * .75 * flat
    if name[:2] == 'ev':   # close-ups show their grain: smooth what has no edge at a wider scale, keep what has
        a1, a2, a3 = (nd.gaussian_filter(rgb, (v, v, 0)) for v in (1.3, 2.3, 4.5)); e = nd.gaussian_filter(np.abs(a1 - a3).max(-1, keepdims=True), (1.5, 1.5, 0)); k = np.exp(-(e / .028) ** 2); rgb = rgb * (1 - k) + a2 * k; k = np.exp(-(e / .09) ** 2) * .6; rgb = rgb * (1 - k) + nd.gaussian_filter(rgb, (.9, .9, 0)) * k
    h, w = rgb.shape[:2]; c, top, g0 = HAZE[act]; rgb = np.clip(rgb * g0 * gain, 0, 1) ** (.86 if act == 1 else .94)
    far = np.clip((z[..., :1] - .36) / .6, 0, 1) ** 1.35 * top * (1 - .45 * np.clip(z[..., 1:] * 1.3, 0, 1)); lit = rgb.max(-1, keepdims=True); far = far * np.clip(1.5 - lit * .75, .3, 1); rgb = rgb * (1 - far) + col(c) * far
    out = sky(act, h, w) * (1 - al) + rgb * al
    hot = np.clip(out - .78, 0, 1) * np.clip((out.max(-1, keepdims=True) - out.min(-1, keepdims=True)) * 3, 0, 1); k = w / 1700; out = out + nd.gaussian_filter(hot, (9 * k, 9 * k, 0)) * 1.5 + nd.gaussian_filter(hot, (34 * k, 34 * k, 0)) * 1.7
    yy, xx = np.mgrid[-1:1:h * 1j, -1:1:w * 1j]; out *= (1 - .42 * np.clip(np.hypot(xx * .86, yy * .9) - .62, 0, 1) ** 1.3)[..., None]; l = out.mean(-1, keepdims=True); out = l + (out - l) * 1.1
    im = Image.fromarray((np.clip(out, 0, 1) * 255).astype('uint8')).resize(size, Image.LANCZOS).filter(ImageFilter.UnsharpMask(1.2, 55, 2)); os.makedirs(to, exist_ok=True); f = os.path.join(to, name + '.webp'); im.save(f, quality=q, method=6); return f'{name} {os.path.getsize(f) >> 10} kB'
def token(k):
    im = Image.open(os.path.join(src, f'tok_{k}.png')).convert('RGBA'); a = np.asarray(im, float); m = nd.median_filter(a[..., :3], (3, 3, 1)); off = np.abs(a[..., :3] - m).max(-1, keepdims=True); a[..., :3] = np.where(off > 40, m, a[..., :3]); im = Image.fromarray(a.astype('uint8')); im = im.crop(im.getchannel('A').point(lambda v: 255 if v > 20 else 0).getbbox()); s = 260 if k == 'boss' else 200; im.thumbnail((s, s), Image.LANCZOS)
    f = os.path.join(dst, k + '.webp'); im.save(f, quality=88, method=6); print(k, im.size, os.path.getsize(f) >> 10, 'kB')
def job(a): return finish(*a)
if __name__ == '__main__':
    only = sys.argv[2] if len(sys.argv) > 2 else ''; have = sorted(f[:-4] for f in os.listdir(src) if f.endswith('.png') and not f.endswith('_z.png') and f.startswith(only)); jobs = []
    for n in have:
        if n[:5] == 'climb' and len(n) == 6: jobs.append((n, int(n[5]), (1500, 1050), dst))
        elif n[:2] == 'ev': jobs.append((n, int(n[2]), (1280, 720), os.path.join(dst, '..', 'events'), {'1': .84, '2': .98, '3': .96}[n[2]] * (.8 if n.endswith(('_boss', '_fell')) and n[2] != '1' else 1), 80))
        elif n.startswith('tok_'): token(n[4:])
    from multiprocessing import Pool
    with Pool(min(4, max(1, len(jobs)))) as p:
        for line in p.imap(job, jobs): print(line)
